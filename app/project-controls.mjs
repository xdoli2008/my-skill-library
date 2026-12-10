import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, parse as parsePath, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { parse as parseToml } from 'smol-toml';
import { parse as parseYaml } from 'yaml';
import { withCodexServer } from './codex-bridge.mjs';

const missing = (error) => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
const serverName = /^[A-Za-z0-9_-]+$/;

export class ProjectControlError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function norm(path) {
  const value = resolve(path);
  return process.platform === 'win32' ? value.toLowerCase() : value;
}

function inside(parent, path) {
  const suffix = relative(parent, path);
  return suffix !== '' && suffix !== '..' && !suffix.startsWith('..' + sep) && !isAbsolute(suffix);
}

async function projectPath(input) {
  if (typeof input !== 'string' || !isAbsolute(input)) throw new ProjectControlError('请输入现有项目的绝对路径。');
  let project;
  try { project = await realpath(input); }
  catch (error) { if (missing(error)) throw new ProjectControlError('项目目录不存在：' + input, 404); throw error; }
  if (!(await stat(project)).isDirectory()) throw new ProjectControlError('项目路径不是目录：' + input);
  if (norm(project) === norm(parsePath(project).root) || norm(project) === norm(homedir())) {
    throw new ProjectControlError('请选择具体项目目录，而不是磁盘根目录或用户目录。');
  }
  return project;
}

function dependencies(text, name) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!header) throw new ProjectControlError('技能缺少有效的头信息：' + name, 409);
  let meta;
  try { meta = parseYaml(header[1]); }
  catch { throw new ProjectControlError('无法解析技能依赖：' + name + '。请检查 SKILL.md。', 409); }
  const declared = meta?.metadata?.requires?.skills ?? [];
  if (!Array.isArray(declared) || declared.some((entry) => typeof entry !== 'string' || !entry.trim())) {
    throw new ProjectControlError('技能依赖声明无效：' + name, 409);
  }
  return [...new Set([...declared, ...(/^lark-/.test(name) && name !== 'lark-shared' ? ['lark-shared'] : [])])];
}

function parseProjectToml(text) {
  try { return parseToml(text.replace(/^\uFEFF/, '')); }
  catch { throw new ProjectControlError('项目 .codex/config.toml 格式无效；请先修复后重试。', 409); }
}

export function editMcpEnabled(text, name, enabled) {
  if (!serverName.test(name) || typeof enabled !== 'boolean') throw new ProjectControlError('无效的 MCP 名称或开关状态。');
  const before = parseProjectToml(text);
  const existing = before.mcp_servers?.[name];
  if (existing !== undefined && (typeof existing !== 'object' || existing === null || Array.isArray(existing))) {
    throw new ProjectControlError('该 MCP 配置不是可编辑的表：' + name, 409);
  }
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const header = new RegExp('^\\s*\\[\\s*mcp_servers\\s*\\.\\s*(?:' + name + '|"' + name + '"|\\x27' + name + '\\x27)\\s*\\]\\s*(?:#.*)?$');
  const index = lines.findIndex((line) => header.test(line));
  if (index < 0) {
    if (existing !== undefined) throw new ProjectControlError('该 MCP 使用了无法安全修改的配置格式，请手动修改项目配置：' + name, 409);
    if (lines.at(-1) === '') lines.pop();
    if (lines.length && lines.at(-1) !== '') lines.push('');
    lines.push('[mcp_servers.' + name + ']', 'enabled = ' + enabled, '');
  } else {
    let end = index + 1;
    while (end < lines.length && !/^\s*\[/.test(lines[end])) end++;
    const candidates = [];
    for (let i = index + 1; i < end; i++) {
      if (/^\s*enabled\s*=/.test(lines[i])) candidates.push(i);
    }
    if (candidates.length > 1) throw new ProjectControlError('该 MCP 有多个 enabled 配置：' + name, 409);
    if (candidates.length) {
      const i = candidates[0];
      if (!/^(\s*enabled\s*=\s*)(true|false)(\s*(?:#.*)?)$/.test(lines[i])) {
        throw new ProjectControlError('该 MCP 的 enabled 配置格式无法安全修改：' + name, 409);
      }
      lines[i] = lines[i].replace(/^(\s*enabled\s*=\s*)(true|false)(\s*(?:#.*)?)$/, '$1' + enabled + '$3');
    } else {
      if (existing && Object.hasOwn(existing, 'enabled')) {
        throw new ProjectControlError('该 MCP 的 enabled 配置无法定位，请手动修改：' + name, 409);
      }
      lines.splice(index + 1, 0, 'enabled = ' + enabled);
    }
  }
  const result = lines.join(newline);
  const expected = parseProjectToml(text);
  expected.mcp_servers ??= Object.create(null);
  expected.mcp_servers[name] ??= Object.create(null);
  expected.mcp_servers[name].enabled = enabled;
  if (!isDeepStrictEqual(parseProjectToml(result), expected)) {
    throw new ProjectControlError('修改会影响其他项目配置，已停止：' + name, 409);
  }
  return result;
}

async function projectConfig(project) {
  const directory = join(project, '.codex');
  const file = join(directory, 'config.toml');
  try {
    const folder = await lstat(directory);
    const info = await lstat(file);
    if (!folder.isDirectory() || folder.isSymbolicLink() || !info.isFile() || info.isSymbolicLink()
      || !inside(project, await realpath(file))) {
      throw new ProjectControlError('项目 Codex 配置必须是项目内的普通文件：' + file, 409);
    }
    const bytes = await readFile(file);
    return { file, bytes, parsed: parseProjectToml(bytes.toString('utf8')), mode: info.mode };
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

function projectLayer(config, project) {
  const expected = norm(join(project, '.codex'));
  return (config.layers ?? []).find((layer) =>
    layer.name?.type === 'project' && typeof layer.name.dotCodexFolder === 'string'
      && norm(layer.name.dotCodexFolder) === expected);
}

function userTrust(config, project) {
  const entries = Object.entries(config.config?.projects ?? {}).filter(([path]) => {
    if (!isAbsolute(path)) return false;
    return norm(path) === norm(project) || inside(path, project);
  });
  entries.sort(([a], [b]) => b.length - a.length);
  return entries[0]?.[1]?.trust_level === 'trusted';
}

async function snapshot(project, bridge) {
  return bridge(project, async (call) => {
    const [listed, config, local] = await Promise.all([
      call('skills/list', { cwds: [project], forceReload: true }),
      call('config/read', { cwd: project, includeLayers: true }),
      projectConfig(project),
    ]);
    const record = (listed.data ?? []).find((entry) => norm(entry.cwd) === norm(project));
    if (!record || !Array.isArray(record.skills)) throw new ProjectControlError('Codex 未返回项目技能列表，请检查 Codex 后重试。', 502);
    if (record.errors?.length) throw new ProjectControlError('Codex 读取项目技能时出错；请检查项目技能文件后重试。', 409);
    const all = [];
    for (const item of record.skills) {
      if (typeof item.name !== 'string' || typeof item.path !== 'string' || !isAbsolute(item.path)) continue;
      const location = resolve(item.path);
      const localPath = item.scope === 'repo' && inside(project, location);
      let canToggle = false;
      let reason = '';
      let requires = [];
      if (localPath) {
        try {
          const resolved = await realpath(location);
          if (!inside(project, resolved)) reason = '技能链接指向项目外，开关可能影响其他项目。';
          else {
            requires = dependencies(await readFile(resolved, 'utf8'), item.name);
            canToggle = true;
          }
        } catch (error) {
          reason = error.message;
        }
      } else if (item.scope === 'repo') reason = '该技能来自上级项目，修改会影响其他目录。';
      all.push({ name: item.name, path: location, enabled: item.enabled !== false,
        scope: item.scope, localPath, canToggle, reason, requires });
    }
    const skills = all.filter((item) => item.scope === 'repo');
    const layer = local ? projectLayer(config, project) : null;
    const localTrusted = local ? Boolean(layer && !layer.disabledReason) : userTrust(config, project);
    const effective = config.config?.mcp_servers ?? {};
    const localServers = local?.parsed?.mcp_servers ?? {};
    const names = [...new Set([...Object.keys(effective), ...Object.keys(localServers)])].sort();
    const mcps = names.map((name) => {
      const value = effective[name];
      const configuredLocally = Object.hasOwn(localServers, name);
      const available = value && typeof value === 'object';
      const originInfo = config.origins?.['mcp_servers.' + name + '.enabled']
        ?? Object.entries(config.origins ?? {}).find(([key]) => key.startsWith('mcp_servers.' + name + '.'))?.[1];
      const origin = originInfo?.name?.type ?? 'unknown';
      const canToggle = Boolean(localTrusted && available && serverName.test(name));
      return { name, enabled: available ? value.enabled !== false : null, scope: origin,
        configuredLocally, localIgnored: configuredLocally && !localTrusted,
        canToggle, reason: !localTrusted ? '项目尚未被 Codex 信任，需先在 Codex 中信任该项目。'
            : !available ? 'MCP 没有可用的 command 或 URL；请检查项目配置。'
              : !serverName.test(name) ? '该 MCP 名称暂不支持自动编辑。' : '' };
    });
    return { project, skills, all, mcps, projectConfig: Boolean(local), projectTrusted: localTrusted };
  });
}

async function writeAtomic(file, bytes, mode) {
  const temp = file + '.skill-library-' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, bytes, { flag: 'wx', mode: mode & 0o777 });
    await rename(temp, file);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

async function ensureProjectConfigDirectory(project) {
  const folder = join(project, '.codex');
  let created = false;
  try {
    const info = await lstat(folder);
    if (!info.isDirectory() || info.isSymbolicLink() || !inside(project, await realpath(folder))) {
      throw new ProjectControlError('项目 .codex 必须是项目内的普通目录。', 409);
    }
  } catch (error) {
    if (!missing(error)) throw error;
    await mkdir(folder, { mode: 0o700 });
    created = true;
  }
  return { folder, created };
}

export function createProjectControls(bridge = withCodexServer) {
  let busy = false;
  async function exclusive(fn) {
    if (busy) throw new ProjectControlError('项目控制正在进行，请稍后重试。', 409);
    busy = true;
    try { return await fn(); } finally { busy = false; }
  }

  async function inspect(input) {
    const project = await projectPath(input);
    const result = await snapshot(project, bridge);
    return { project, skills: result.skills, mcps: result.mcps,
      projectConfig: result.projectConfig, projectTrusted: result.projectTrusted };
  }

  async function toggleSkill(input, path, enabled) {
    return exclusive(async () => {
      if (typeof path !== 'string' || !isAbsolute(path) || typeof enabled !== 'boolean') {
        throw new ProjectControlError('无效的技能路径或开关状态。');
      }
      const project = await projectPath(input);
      const before = await snapshot(project, bridge);
      const target = before.skills.find((item) => norm(item.path) === norm(path));
      if (!target || !target.canToggle) throw new ProjectControlError(target?.reason || '该技能不属于当前项目，无法切换。', 409);
      if (target.enabled === enabled) return inspect(project);
      if (!enabled) {
        const usedBy = before.skills.filter((item) => item.enabled && item.path !== target.path && item.requires.includes(target.name)
          && (!/^lark-/.test(item.name) || norm(dirname(dirname(item.path))) === norm(dirname(dirname(target.path)))));
        if (usedBy.length) throw new ProjectControlError('无法关闭 ' + target.name + '：仍被 ' + usedBy.map((item) => item.name).join('、') + ' 依赖，请先关闭这些技能。', 409);
      } else {
        const unavailable = target.requires.filter((name) => !before.all.some((item) => item.name === name && item.enabled
          && (!/^lark-/.test(target.name) || norm(dirname(dirname(item.path))) === norm(dirname(dirname(target.path))))));
        if (unavailable.length) throw new ProjectControlError('无法启用 ' + target.name + '：请先安装或启用依赖 ' + unavailable.join('、') + '。', 409);
      }
      await bridge(project, (call) => call('skills/config/write', { path: target.path, enabled }));
      let after;
      try { after = await snapshot(project, bridge); }
      catch (error) { throw new ProjectControlError('开关请求已发送，但无法确认实际状态：' + error.message + ' 请重新读取项目。', 502); }
      const actual = after.skills.find((item) => norm(item.path) === norm(target.path));
      if (!actual || actual.enabled !== enabled) {
        throw new ProjectControlError('Codex 已接收开关请求，但实际状态未变化；请检查其他技能规则后重试。', 409);
      }
      const duplicates = !enabled ? after.all.filter((item) => item.enabled && item.name === target.name && norm(item.path) !== norm(target.path)) : [];
      return { project, skills: after.skills, mcps: after.mcps, projectConfig: after.projectConfig,
        projectTrusted: after.projectTrusted, duplicateVisible: duplicates.map((item) => item.path) };
    });
  }

  async function toggleMcp(input, name, enabled) {
    return exclusive(async () => {
      if (typeof name !== 'string' || !serverName.test(name) || typeof enabled !== 'boolean') {
        throw new ProjectControlError('无效的 MCP 名称或开关状态。');
      }
      const project = await projectPath(input);
      const before = await snapshot(project, bridge);
      const target = before.mcps.find((item) => item.name === name);
      if (!target || !target.canToggle) throw new ProjectControlError(target?.reason || '该 MCP 未在当前项目中可用。', 409);
      if (target.enabled === enabled) return inspect(project);
      const original = await projectConfig(project);
      const next = Buffer.from(editMcpEnabled(original?.bytes.toString('utf8') ?? '', name, enabled), 'utf8');
      const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
      const directory = await ensureProjectConfigDirectory(project);
      const file = original?.file ?? join(directory.folder, 'config.toml');
      try {
        if (original) {
          if (digest(await readFile(file)) !== digest(original.bytes)) throw new ProjectControlError('项目配置在操作期间发生变化，请重新加载。', 409);
          await writeAtomic(file, next, original.mode);
        } else await writeFile(file, next, { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if (directory.created) await rmdir(directory.folder).catch(() => {});
        throw error;
      }
      try {
        const after = await snapshot(project, bridge);
        const actual = after.mcps.find((item) => item.name === name);
        if (!after.projectTrusted || !actual || actual.enabled !== enabled) {
          throw new ProjectControlError('Codex 未应用此 MCP 开关，请检查项目是否可信和是否存在更高优先级配置。', 409);
        }
        return { project, skills: after.skills, mcps: after.mcps, projectConfig: after.projectConfig, projectTrusted: after.projectTrusted };
      } catch (error) {
        try {
          if (digest(await readFile(file)) !== digest(next)) {
            throw new Error('项目配置在操作后被其他程序修改，无法安全自动恢复。');
          }
          if (original) await writeAtomic(file, original.bytes, original.mode);
          else {
            await unlink(file);
            if (directory.created) await rmdir(directory.folder);
          }
        } catch (cause) {
          error.message += '；自动恢复失败：' + cause.message + ' 请检查 ' + file;
        }
        throw error;
      }
    });
  }

  return { inspect, toggleSkill, toggleMcp };
}
