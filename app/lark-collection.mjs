import { createHash, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { unzipSync } from 'fflate';
import { parse as parseYaml } from 'yaml';

const idPattern = /^lark-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const shaPattern = /^[a-f0-9]{40}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const repository = 'https://github.com/larksuite/cli';
const api = 'https://api.github.com/repos/larksuite/cli';
const missing = (error) => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
const labels = {
  'lark-im': ['即时通讯', '消息与协作'], 'lark-mail': ['邮箱', '消息与协作'],
  'lark-contact': ['通讯录', '消息与协作'], 'lark-calendar': ['日历', '消息与协作'],
  'lark-task': ['任务', '消息与协作'], 'lark-approval': ['审批', '消息与协作'],
  'lark-attendance': ['考勤', '消息与协作'], 'lark-okr': ['OKR', '消息与协作'],
  'lark-doc': ['云文档', '文档与数据'], 'lark-drive': ['云空间', '文档与数据'],
  'lark-base': ['多维表格', '文档与数据'], 'lark-sheets': ['电子表格', '文档与数据'],
  'lark-slides': ['幻灯片', '文档与数据'], 'lark-wiki': ['知识库', '文档与数据'],
  'lark-markdown': ['Markdown 文件', '文档与数据'], 'lark-whiteboard': ['画板', '文档与数据'],
  'lark-meeting': ['会议与妙记', '会议与工作流'],
  'lark-workflow-meeting-summary': ['会议纪要汇总', '会议与工作流'],
  'lark-workflow-standup-report': ['日程与待办摘要', '会议与工作流'],
  'lark-apps': ['妙搭应用', '开发与基础'],
  'lark-event': ['实时事件', '开发与基础'], 'lark-openapi-explorer': ['原生 API 探索', '开发与基础'],
  'lark-skill-maker': ['创建飞书技能', '开发与基础'], 'lark-shared': ['认证与共享规则', '开发与基础'],
};

export class CollectionError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function validId(value) {
  if (typeof value !== 'string' || !idPattern.test(value)) throw new CollectionError('无效的技能标识：' + value);
  return value;
}

function inside(parent, child) {
  const path = relative(parent, child);
  return path !== '' && path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

async function optionalJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (missing(error)) return null; throw error; }
}

async function atomicJson(path, value) {
  const temp = path + '.' + randomUUID() + '.tmp';
  await writeFile(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  try { await rename(temp, path); }
  catch (error) { await unlink(temp).catch(() => {}); throw error; }
}

function safePart(part) {
  return part && part !== '.' && part !== '..' && !/[\\:*?"<>|\p{Cc}]|[. ]$/u.test(part)
    && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part);
}

// Include directories in the digest so deleted or added empty directories are also detected.
export async function directoryDigest(folder) {
  const rootInfo = await lstat(folder);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
    throw new CollectionError('技能必须是普通目录：' + folder, 409);
  }
  const hash = createHash('sha256');
  let count = 0;
  let bytes = 0;
  async function visit(path, prefix) {
    const entries = await readdir(path, { withFileTypes: true });
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    const names = new Set();
    for (const entry of entries) {
      if (!safePart(entry.name)) throw new CollectionError('技能包含无效文件名：' + join(path, entry.name));
      const key = entry.name.normalize('NFC').toLowerCase();
      if (names.has(key)) throw new CollectionError('技能包含大小写冲突的文件名：' + join(path, entry.name));
      names.add(key);
      const name = prefix ? prefix + '/' + entry.name : entry.name;
      const full = join(path, entry.name);
      if (++count > 10000) throw new CollectionError('技能文件数量超过限制：' + folder);
      if (entry.isSymbolicLink()) throw new CollectionError('技能目录不能包含符号链接：' + full);
      if (entry.isDirectory()) {
        hash.update('D\0' + name + '\0');
        await visit(full, name);
      } else if (entry.isFile()) {
        const info = await stat(full);
        if (bytes + info.size > 128 * 1024 * 1024) throw new CollectionError('技能目录超过大小限制：' + folder);
        const data = await readFile(full);
        bytes += data.length;
        if (bytes > 128 * 1024 * 1024) throw new CollectionError('技能目录超过大小限制：' + folder);
        hash.update('F\0' + name + '\0' + data.length + '\0');
        hash.update(data);
      } else throw new CollectionError('不支持的技能目录项：' + full);
    }
  }
  await visit(folder, '');
  return hash.digest('hex');
}

async function copyVerified(source, destination, expected) {
  const actual = await directoryDigest(source);
  if (expected && actual !== expected) throw new CollectionError('技能文件已变化，请重新检查：' + source, 409);
  await cp(source, destination, { recursive: true, errorOnExist: true, force: false });
  if (await directoryDigest(destination) !== actual) throw new CollectionError('复制校验失败：' + destination);
  return actual;
}

async function exists(path) {
  try { await lstat(path); return true; } catch (error) { if (missing(error)) return false; throw error; }
}

function checkLock(lock) {
  if (!lock || lock.schema !== 1 || lock.collection !== 'lark' || !Array.isArray(lock.selected)
    || !lock.skills || typeof lock.skills !== 'object' || Array.isArray(lock.skills)) {
    throw new CollectionError('项目的飞书技能记录格式无效，请检查 .agents/skills/.lark-library.json。', 409);
  }
  for (const id of lock.selected) validId(id);
  for (const [id, record] of Object.entries(lock.skills)) {
    validId(id);
    if (!record || !digestPattern.test(record.digest) || typeof record.snapshot !== 'string') {
      throw new CollectionError('项目的飞书技能记录无效：' + id, 409);
    }
  }
  if (lock.selected.some((id) => !Object.hasOwn(lock.skills, id))) {
    throw new CollectionError('项目的飞书技能记录缺少已选技能。', 409);
  }
  return lock;
}

async function projectDirectory(input, libraryRoot) {
  if (typeof input !== 'string' || !isAbsolute(input)) throw new CollectionError('请输入现有项目的绝对路径。');
  let project;
  try { project = await realpath(input); }
  catch (error) { if (missing(error)) throw new CollectionError('项目目录不存在：' + input, 404); throw error; }
  if (!(await stat(project)).isDirectory()) throw new CollectionError('项目路径不是目录：' + input);
  if (project === libraryRoot || inside(libraryRoot, project) || inside(project, libraryRoot)) {
    throw new CollectionError('不能将技能安装到技能库或其父目录。');
  }
  let path = project;
  for (const part of ['.agents', 'skills']) {
    path = join(path, part);
    if (await exists(path)) {
      const info = await lstat(path);
      if (!info.isDirectory() || info.isSymbolicLink() || !inside(project, await realpath(path))) {
        throw new CollectionError('项目技能目录必须是项目内的真实目录：' + path, 409);
      }
    }
  }
  return project;
}

async function readProjectLock(project) {
  const path = join(project, '.agents', 'skills', '.lark-library.json');
  if (await exists(path)) {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink()) throw new CollectionError('项目技能记录不是普通文件：' + path, 409);
  }
  const lock = await optionalJson(path);
  return lock ? checkLock(lock) : null;
}

function parseSkill(text, id) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) throw new CollectionError(id + ' 缺少有效的 SKILL.md 头信息。');
  let meta;
  try { meta = parseYaml(match[1]); } catch (error) { throw new CollectionError(id + ' 的头信息无法解析：' + error.message); }
  if (meta?.name !== id || typeof meta.description !== 'string' || !meta.description.trim()) {
    throw new CollectionError(id + ' 的技能名称或描述无效。');
  }
  const declared = meta.metadata?.requires?.skills ?? [];
  if (!Array.isArray(declared) || declared.some((value) => !idPattern.test(value))) {
    throw new CollectionError(id + ' 的依赖声明无效。');
  }
  const requires = [...new Set([...declared, ...(id === 'lark-shared' ? [] : ['lark-shared'])])];
  const compatibility = /#\s+Compatibility entry/i.test(text);
  return { id, name: labels[id]?.[0] ?? id, group: compatibility ? '兼容入口' : labels[id]?.[1] ?? '其他技能',
    description: meta.description.trim(), version: typeof meta.version === 'string' ? meta.version : null,
    requires, compatibility };
}

async function relatedSkills(folder, id) {
  const related = new Set();
  async function scan(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) await scan(full);
      else if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) {
        const text = await readFile(full, 'utf8');
        for (const match of text.matchAll(/\.\.\/(lark-[a-z0-9-]+)\//g)) {
          if (match[1] !== id && idPattern.test(match[1])) related.add(match[1]);
        }
      }
    }
  }
  await scan(folder);
  return [...related].sort();
}

function expandSelection(selected, skills) {
  if (!Array.isArray(selected) || selected.some((id) => typeof id !== 'string')) {
    throw new CollectionError('请选择要安装的技能。');
  }
  const map = new Map(skills.map((skill) => [skill.id, skill]));
  const explicit = [...new Set(selected.map(validId))].sort();
  const installed = new Set();
  const reasons = {};
  function add(id, parent) {
    const skill = map.get(id);
    if (!skill) throw new CollectionError('技能包中缺少必要依赖：' + id, 409);
    if (parent) (reasons[id] ??= []).push(parent);
    if (installed.has(id)) return;
    installed.add(id);
    for (const dependency of skill.requires) add(dependency, id);
  }
  for (const id of explicit) add(id);
  return { explicit, ids: [...installed].sort(), reasons };
}

async function fetchBytes(fetcher, url, limit, label) {
  let response;
  try {
    response = await fetcher(url, { headers: { 'User-Agent': 'local-skill-library', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > limit) throw new Error('响应超过大小限制');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, length);
  } catch (error) {
    await response?.body?.cancel().catch(() => {});
    throw new CollectionError(label + '失败：' + (error.cause?.message ?? error.message), 502);
  }
}

async function githubJson(fetcher, url, label) {
  const bytes = await fetchBytes(fetcher, url, 24 * 1024 * 1024, label);
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { throw new CollectionError(label + '返回的 JSON 无法解析。', 502); }
}

async function latestRelease(fetcher) {
  const release = await githubJson(fetcher, api + '/releases/latest', '获取飞书官方发布');
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name ?? '')
    || !Number.isFinite(Date.parse(release.published_at))) {
    throw new CollectionError('官方发布缺少有效的稳定标签或发布时间。', 502);
  }
  const ref = await githubJson(fetcher, api + '/git/ref/tags/' + release.tag_name, '读取官方标签');
  let object = ref.object;
  for (let n = 0; object?.type === 'tag' && n < 4; n++) {
    if (!shaPattern.test(object.sha)) throw new CollectionError('官方标签标识无效。', 502);
    object = (await githubJson(fetcher, api + '/git/tags/' + object.sha, '读取官方标签对象')).object;
  }
  if (object?.type !== 'commit' || !shaPattern.test(object.sha)) throw new CollectionError('官方标签未指向有效提交。', 502);
  return { tag: release.tag_name, commit: object.sha, publishedAt: release.published_at,
    url: repository + '/releases/tag/' + release.tag_name };
}

export function createLarkCollection(root, fetcher = fetch) {
  const libraryRoot = resolve(root);
  const base = join(libraryRoot, 'collections', 'lark');
  const versions = join(base, 'versions');
  const activeFile = join(base, 'active.json');
  const registryFile = join(base, 'projects.local.json');
  const backupRoot = join(base, 'backups');
  let busy = false;

  async function exclusive(fn) {
    if (busy) throw new CollectionError('飞书技能管理正在进行，请稍后重试。', 409);
    busy = true;
    try { return await fn(); } finally { busy = false; }
  }

  async function active() {
    const pointer = await optionalJson(activeFile);
    if (!pointer) throw new CollectionError('飞书技能尚未收录。', 404);
    if (!/^(?:local|release)-[a-f0-9]{20}$/.test(pointer.id ?? '')) throw new CollectionError('飞书技能活动版本记录无效。', 409);
    const folder = join(versions, pointer.id);
    if (await realpath(folder) !== folder) throw new CollectionError('技能包目录不能指向其他位置。', 409);
    const manifest = await optionalJson(join(folder, 'manifest.json'));
    if (!manifest || manifest.id !== pointer.id || !manifest.skills || typeof manifest.skills !== 'object') {
      throw new CollectionError('飞书技能包清单无效：' + pointer.id, 409);
    }
    const kind = manifest.source?.kind;
    if (!['local', 'release'].includes(kind) || (kind === 'release' && !shaPattern.test(manifest.source.commit ?? ''))) {
      throw new CollectionError('飞书技能包来源记录无效：' + pointer.id, 409);
    }
    const identity = createHash('sha256').update(JSON.stringify({ hashes: manifest.skills, commit: manifest.source.commit ?? null })).digest('hex').slice(0, 20);
    if (pointer.id !== (kind === 'release' ? 'release-' : 'local-') + identity) {
      throw new CollectionError('飞书技能包清单与快照标识不符：' + pointer.id, 409);
    }
    const skills = [];
    for (const [id, digest] of Object.entries(manifest.skills).sort(([a], [b]) => a.localeCompare(b))) {
      validId(id);
      if (!digestPattern.test(digest)) throw new CollectionError('技能校验记录无效：' + id);
      const source = join(folder, 'skills', id);
      const actual = await directoryDigest(source);
      if (actual !== digest) throw new CollectionError('技能库文件已发生变化：' + id + '。请恢复快照后重试。', 409);
      const text = await readFile(join(source, 'SKILL.md'), 'utf8');
      const skill = parseSkill(text, id);
      skill.related = await relatedSkills(source, id);
      skill.digest = digest;
      skills.push(skill);
    }
    return { id: pointer.id, folder, source: manifest.source, skills };
  }

  async function saveSnapshot(source, origin) {
    const entries = await readdir(source, { withFileTypes: true });
    const ids = entries.filter((entry) => entry.isDirectory() && idPattern.test(entry.name)).map((entry) => entry.name).sort();
    if (!ids.length || !ids.includes('lark-shared')) throw new CollectionError('技能包缺少飞书共享技能。');
    const hashes = {};
    const metadata = [];
    for (const id of ids) {
      const folder = join(source, id);
      hashes[id] = await directoryDigest(folder);
      metadata.push(parseSkill(await readFile(join(folder, 'SKILL.md'), 'utf8'), id));
    }
    expandSelection(ids, metadata);
    const identity = createHash('sha256').update(JSON.stringify({ hashes, commit: origin.commit ?? null })).digest('hex').slice(0, 20);
    const id = (origin.kind === 'release' ? 'release-' : 'local-') + identity;
    await mkdir(versions, { recursive: true });
    const stage = await mkdtemp(join(versions, '.stage-'));
    try {
      await mkdir(join(stage, 'skills'));
      for (const name of ids) await copyVerified(join(source, name), join(stage, 'skills', name), hashes[name]);
      await writeFile(join(stage, 'manifest.json'), JSON.stringify({ id, source: origin, skills: hashes }, null, 2) + '\n');
      const target = join(versions, id);
      if (await exists(target)) {
        const manifest = await optionalJson(join(target, 'manifest.json'));
        if (manifest?.id !== id || JSON.stringify(manifest.skills) !== JSON.stringify(hashes)) {
          throw new CollectionError('已有技能快照与新内容冲突：' + id, 409);
        }
        for (const [name, hash] of Object.entries(hashes)) {
          if (await directoryDigest(join(target, 'skills', name)) !== hash) throw new CollectionError('已有技能快照校验失败：' + name, 409);
        }
      } else await rename(stage, target);
      await atomicJson(activeFile, { id });
      return id;
    } finally { await rm(stage, { recursive: true, force: true }); }
  }

  async function importLocal(source) {
    return exclusive(async () => {
      if (await exists(activeFile)) throw new CollectionError('飞书技能库已有活动版本，不能重复导入。', 409);
      return saveSnapshot(source, { kind: 'local', repository, importedAt: new Date().toISOString() });
    });
  }

  async function registry() {
    const data = await optionalJson(registryFile);
    if (data === null) return [];
    if (data.schema !== 1 || !Array.isArray(data.projects) || data.projects.some((path) => typeof path !== 'string' || !isAbsolute(path))) {
      throw new CollectionError('项目登记文件格式无效，请检查 ' + registryFile, 409);
    }
    return [...new Set(data.projects)];
  }

  async function register(project) {
    const projects = await registry();
    if (!projects.includes(project)) {
      projects.push(project);
      await atomicJson(registryFile, { schema: 1, projects });
    }
  }

  async function forgetProject(project) {
    return exclusive(async () => {
      const projects = await registry();
      if (typeof project !== 'string' || !projects.includes(project)) throw new CollectionError('该项目尚未登记。', 404);
      await atomicJson(registryFile, { schema: 1, projects: projects.filter((item) => item !== project) });
      return { project };
    });
  }

  async function plan(input, selected, snapshot) {
    snapshot ??= await active();
    const project = await projectDirectory(input, libraryRoot);
    const previous = await readProjectLock(project);
    if (!Array.isArray(selected)) throw new CollectionError('请选择要安装的技能。');
    if (!selected.length && !previous) throw new CollectionError('请至少选择一个技能。');
    const expanded = expandSelection(selected, snapshot.skills);
    const map = new Map(snapshot.skills.map((skill) => [skill.id, skill]));
    const current = previous?.skills ?? {};
    const target = {};
    for (const id of expanded.ids) target[id] = { digest: map.get(id).digest, snapshot: snapshot.id };
    const ids = [...new Set([...Object.keys(current), ...expanded.ids])].sort();
    const operations = [];
    const conflicts = [];
    const skillDir = join(project, '.agents', 'skills');
    for (const id of ids) {
      const path = join(skillDir, id);
      let actual = null;
      if (await exists(path)) {
        const info = await lstat(path);
        if (!info.isDirectory() || info.isSymbolicLink()) {
          conflicts.push(id + ' 不是项目内的普通目录：' + path);
          continue;
        }
        actual = await directoryDigest(path);
      }
      if (!current[id] && actual) conflicts.push(id + ' 已存在但不由技能库管理，不能覆盖。');
      else if (current[id] && !actual) conflicts.push(id + ' 的项目目录缺失，请先恢复。');
      else if (current[id] && actual !== current[id].digest) conflicts.push(id + ' 已在项目中修改，不能自动覆盖或移除。');
      const action = !current[id] ? 'add' : !target[id] ? 'remove'
        : current[id].digest !== target[id].digest ? 'update' : 'unchanged';
      operations.push({ id, action, actual });
    }
    const optional = [...new Set(expanded.ids.flatMap((id) => map.get(id).related)
      .filter((id) => !expanded.ids.includes(id)))].sort();
    const next = { schema: 1, collection: 'lark', selected: expanded.explicit, skills: target };
    const token = createHash('sha256').update(JSON.stringify({ project, snapshot: snapshot.id, previous, next, operations, conflicts })).digest('hex');
    return { project, snapshot: snapshot.id, selected: expanded.explicit, installed: expanded.ids,
      addedDependencies: expanded.ids.filter((id) => !expanded.explicit.includes(id)).map((id) => ({ id, requiredBy: expanded.reasons[id] ?? [] })),
      optional, operations, conflicts, token, previous, next };
  }

  async function commitPlan(preview, sourceFor, remember = true) {
    if (preview.conflicts.length) throw new CollectionError(preview.conflicts.join('；'), 409);
    const project = preview.project;
    const agents = join(project, '.agents');
    const skillsDir = join(agents, 'skills');
    await mkdir(skillsDir, { recursive: true });
    // Recheck after creating directories: a junction must never redirect writes.
    await projectDirectory(project, libraryRoot);
    const stage = await mkdtemp(join(agents, '.lark-stage-'));
    const old = join(stage, 'old');
    const incoming = join(stage, 'incoming');
    await mkdir(old);
    await mkdir(incoming);
    const changed = preview.operations.filter((item) => item.action !== 'unchanged');
    const projectKey = createHash('sha256').update(project.toLowerCase()).digest('hex').slice(0, 20);
    const backup = join(backupRoot, projectKey, new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8));
    let mutated = false;
    let lockWritten = false;
    let keepStage = false;
    const movedOld = [];
    const movedNew = [];
    try {
      for (const item of changed.filter((op) => op.action !== 'remove')) {
        await copyVerified(sourceFor(item.id), join(incoming, item.id), preview.next.skills[item.id].digest);
      }
      await mkdir(backup, { recursive: true });
      const backupSkills = join(backup, 'skills');
      await mkdir(backupSkills);
      // Save all previous managed skills, so the recorded state can be restored as a unit.
      for (const [id, record] of Object.entries(preview.previous?.skills ?? {})) {
        await copyVerified(join(skillsDir, id), join(backupSkills, id), record.digest);
      }
      await writeFile(join(backup, 'backup.json'), JSON.stringify({ schema: 1, project, previous: preview.previous,
        after: preview.next, createdAt: new Date().toISOString() }, null, 2) + '\n', { flag: 'wx' });
      for (const item of changed) {
        if (item.actual) {
          if (await directoryDigest(join(skillsDir, item.id)) !== item.actual) throw new CollectionError(item.id + ' 在安装时发生变化。', 409);
          await rename(join(skillsDir, item.id), join(old, item.id));
          movedOld.push(item.id);
          mutated = true;
        } else if (await exists(join(skillsDir, item.id))) throw new CollectionError(item.id + ' 在安装时出现同名目录。', 409);
        if (item.action !== 'remove') {
          await rename(join(incoming, item.id), join(skillsDir, item.id));
          movedNew.push(item.id);
          mutated = true;
        }
      }
      const lockPath = join(skillsDir, '.lark-library.json');
      if (preview.next) await atomicJson(lockPath, preview.next);
      else if (await exists(lockPath)) await unlink(lockPath);
      lockWritten = true;
      if (remember) await register(project);
      return { project, backup, operations: preview.operations };
    } catch (error) {
      if (mutated || lockWritten) {
        const failures = [];
        for (const id of movedNew.reverse()) {
          try { await rename(join(skillsDir, id), join(incoming, id)); } catch (cause) { failures.push(id + '：' + cause.message); }
        }
        for (const id of movedOld.reverse()) {
          try { await rename(join(old, id), join(skillsDir, id)); } catch (cause) { failures.push(id + '：' + cause.message); }
        }
        try {
          const lockPath = join(skillsDir, '.lark-library.json');
          if (preview.previous) await atomicJson(lockPath, preview.previous);
          else if (await exists(lockPath)) await unlink(lockPath);
        } catch (cause) { failures.push('技能记录：' + cause.message); }
        if (failures.length) {
          error.message += '；自动恢复未完成：' + failures.join('；') + '。临时目录：' + stage + '；备份：' + backup;
          keepStage = true;
        }
      }
      throw error;
    } finally {
      // The old files have a verified backup; a failed rollback must remain inspectable.
      if (!keepStage) await rm(stage, { recursive: true, force: true });
    }
  }

  async function apply(input, selected, token) {
    return exclusive(async () => {
      const snapshot = await active();
      const preview = await plan(input, selected, snapshot);
      if (preview.token !== token) throw new CollectionError('预览后项目或技能包已变化，请重新预览。', 409);
      return commitPlan(preview, (id) => join(snapshot.folder, 'skills', id));
    });
  }

  async function projects() {
    const snapshot = await active();
    const results = [];
    for (const path of await registry()) {
      try {
        const project = await projectDirectory(path, libraryRoot);
        const lock = await readProjectLock(project);
        if (!lock) throw new CollectionError('项目技能记录不存在。');
        const preview = await plan(project, lock.selected, snapshot);
        const backup = await lastBackup(project, lock);
        results.push({ path: project, selected: lock.selected, installed: Object.keys(lock.skills), canRollback: Boolean(backup),
          status: preview.conflicts.length ? 'conflict' : preview.operations.some((item) => item.action !== 'unchanged') ? 'available' : 'current',
          conflicts: preview.conflicts, operations: preview.operations, addedDependencies: preview.addedDependencies, token: preview.token });
      } catch (error) { results.push({ path, status: 'unavailable', error: error.message }); }
    }
    return results;
  }

  async function lastBackup(project, current) {
    const projectKey = createHash('sha256').update(project.toLowerCase()).digest('hex').slice(0, 20);
    const folder = join(backupRoot, projectKey);
    let entries;
    try { entries = await readdir(folder, { withFileTypes: true }); }
    catch (error) { if (missing(error)) return null; throw error; }
    for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => b.name.localeCompare(a.name))) {
      const path = join(folder, entry.name);
      const data = await optionalJson(join(path, 'backup.json'));
      if (data?.schema === 1 && data.project === project && JSON.stringify(data.after) === JSON.stringify(current)) {
        if (data.previous) checkLock(data.previous);
        return { path, data };
      }
    }
    return null;
  }

  async function rollback(input) {
    return exclusive(async () => {
      const project = await projectDirectory(input, libraryRoot);
      const current = await readProjectLock(project);
      if (!current) throw new CollectionError('项目没有可回退的技能记录。', 409);
      const backup = await lastBackup(project, current);
      if (!backup) throw new CollectionError('没有匹配当前版本的备份。', 409);
      const previous = backup.data.previous;
      const target = previous?.skills ?? {};
      const ids = [...new Set([...Object.keys(current.skills), ...Object.keys(target)])].sort();
      const operations = [];
      const conflicts = [];
      for (const id of ids) {
        const path = join(project, '.agents', 'skills', id);
        let actual = null;
        if (await exists(path)) actual = await directoryDigest(path);
        if (!current.skills[id] && actual) conflicts.push(id + ' 存在未管理的同名目录。');
        else if (current.skills[id] && actual !== current.skills[id].digest) conflicts.push(id + ' 已修改或缺失，不能自动回退。');
        const action = !current.skills[id] ? 'add' : !target[id] ? 'remove'
          : current.skills[id].digest !== target[id].digest ? 'update' : 'unchanged';
        operations.push({ id, action, actual });
      }
      return commitPlan({ project, previous: current, next: previous, operations, conflicts },
        (id) => join(backup.path, 'skills', id));
    });
  }

  async function upgradeProjects(paths) {
    return exclusive(async () => {
      if (!Array.isArray(paths) || !paths.length || paths.some((path) => typeof path !== 'string')) {
        throw new CollectionError('请选择要升级的项目。');
      }
      const registered = await registry();
      const snapshot = await active();
      const results = [];
      for (const input of [...new Set(paths)]) {
        try {
          if (!registered.includes(input)) throw new CollectionError('项目未登记：' + input);
          const lock = await readProjectLock(await projectDirectory(input, libraryRoot));
          if (!lock) throw new CollectionError('项目技能记录不存在。');
          const preview = await plan(input, lock.selected, snapshot);
          if (preview.conflicts.length) throw new CollectionError(preview.conflicts.join('；'), 409);
          const newDependencies = preview.installed.filter((id) => !Object.hasOwn(lock.skills, id));
          if (newDependencies.length) throw new CollectionError('新版本需要补装依赖：' + newDependencies.join('、') + '。请在该项目中预览后安装。', 409);
          if (!preview.operations.some((item) => item.action !== 'unchanged')) {
            results.push({ project: input, status: 'current' });
            continue;
          }
          const result = await commitPlan(preview, (id) => join(snapshot.folder, 'skills', id));
          results.push({ ...result, status: 'updated' });
        } catch (error) { results.push({ project: input, status: 'failed', error: error.message }); }
      }
      return results;
    });
  }

  async function document(id, filename = 'SKILL.md') {
    const snapshot = await active();
    validId(id);
    if (!snapshot.skills.some((skill) => skill.id === id)) throw new CollectionError('技能不存在：' + id, 404);
    if (typeof filename !== 'string' || isAbsolute(filename) || !/\.(md|txt|json|ya?ml|js|mjs|ts|py|sh|ps1)$/i.test(filename)) {
      throw new CollectionError('不支持的技能文件。');
    }
    const folder = join(snapshot.folder, 'skills', id);
    const file = resolve(folder, filename);
    if (!inside(folder, file) || !inside(folder, await realpath(file)) || !(await stat(file)).isFile()) {
      throw new CollectionError('技能文件不在该技能目录中。');
    }
    const raw = await readFile(file);
    const text = raw.toString('utf8');
    const translations = join(base, 'translations', 'zh-CN');
    const translated = resolve(translations, id, filename);
    let translation = null;
    if (inside(translations, translated) && await exists(translated)) {
      const info = await lstat(translated);
      if (!info.isFile() || info.isSymbolicLink() || !inside(await realpath(translations), await realpath(translated))) {
        throw new CollectionError('译文必须是集合译文目录内的普通文件：' + translated, 409);
      }
      const index = await optionalJson(join(translations, 'index.json'));
      const key = id + '/' + filename.split(sep).join('/');
      const expected = index?.[key];
      if (!digestPattern.test(expected ?? '')) throw new CollectionError('译文缺少原文校验记录：' + key, 409);
      translation = { path: translated, text: await readFile(translated, 'utf8'),
        stale: createHash('sha256').update(raw).digest('hex') !== expected };
    }
    return { id, filename, path: file, text, translation };
  }

  async function checkRelease() {
    const [snapshot, latest] = await Promise.all([
      active().catch((error) => { if (error.status === 404) return null; throw error; }), latestRelease(fetcher),
    ]);
    let state = 'missing';
    if (snapshot?.source.kind === 'local') state = 'unknown';
    else if (snapshot) {
      const localTag = snapshot.source.tag;
      if (!/^v\d+\.\d+\.\d+$/.test(localTag ?? '')) throw new CollectionError('本机官方版本标签无效。', 409);
      const local = localTag.slice(1).split('.').map(Number);
      const remote = latest.tag.slice(1).split('.').map(Number);
      const order = remote.map((part, index) => part - local[index]).find(Boolean) ?? 0;
      state = order > 0 ? 'available' : order < 0 ? 'ahead'
        : snapshot.source.commit === latest.commit ? 'current' : 'tag-changed';
    }
    return { local: snapshot?.source ?? null, snapshot: snapshot?.id ?? null, latest, state };
  }

  async function updateRelease(expectedCommit) {
    return exclusive(async () => {
      const snapshot = await active().catch((error) => { if (error.status === 404) return null; throw error; });
      const latest = await latestRelease(fetcher);
      if (expectedCommit !== latest.commit) throw new CollectionError('官方版本已变化，请重新检查。', 409);
      if (snapshot?.source?.commit === latest.commit) return { snapshot: snapshot.id, latest, retained: snapshot.source.retained ?? [] };
      if (snapshot?.source?.kind === 'release') {
        const localTag = snapshot.source.tag;
        if (!/^v\d+\.\d+\.\d+$/.test(localTag ?? '')) throw new CollectionError('本机官方版本标签无效。', 409);
        const local = localTag.slice(1).split('.').map(Number);
        const remote = latest.tag.slice(1).split('.').map(Number);
        const order = remote.map((part, index) => part - local[index]).find(Boolean) ?? 0;
        if (order <= 0) throw new CollectionError(order < 0 ? '官方稳定版低于当前版本，未自动切换。' : '官方标签指向了不同提交，请核实后处理。', 409);
      }
      const commit = await githubJson(fetcher, api + '/git/commits/' + latest.commit, '读取官方提交');
      if (!shaPattern.test(commit.tree?.sha ?? '')) throw new CollectionError('官方提交缺少有效文件树。', 502);
      const tree = await githubJson(fetcher, api + '/git/trees/' + commit.tree.sha + '?recursive=1', '读取官方文件清单');
      if (tree.truncated || !Array.isArray(tree.tree)) throw new CollectionError('官方文件清单不完整。', 502);
      const expected = new Map();
      for (const entry of tree.tree) {
        if (!/^skills\/lark-[^/]+\//.test(entry.path)) continue;
        if (entry.type === 'tree') continue;
        const parts = entry.path.split('/');
        validId(parts[1]);
        if (entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode) || !shaPattern.test(entry.sha)
          || parts.slice(2).some((part) => !safePart(part)) || !Number.isSafeInteger(entry.size)) {
          throw new CollectionError('官方技能包含不支持的文件：' + entry.path, 502);
        }
        expected.set(entry.path, entry);
      }
      if (!expected.size) throw new CollectionError('官方版本没有飞书技能文件。', 502);
      const archive = await fetchBytes(fetcher, 'https://codeload.github.com/larksuite/cli/zip/' + latest.commit,
        64 * 1024 * 1024, '下载官方技能包');
      const selected = new Map();
      let total = 0;
      const files = unzipSync(archive, { filter({ name, originalSize }) {
        const slash = name.indexOf('/');
        const path = slash < 0 ? '' : name.slice(slash + 1);
        if (!expected.has(path)) return false;
        const key = path.normalize('NFC').toLowerCase();
        if (selected.has(key)) throw new CollectionError('官方压缩包存在重复路径：' + path, 502);
        selected.set(key, name);
        total += originalSize;
        if (total > 128 * 1024 * 1024 || selected.size > 10000) throw new CollectionError('官方技能包超过大小限制。', 502);
        return true;
      } });
      const stage = await mkdtemp(join(base, '.download-'));
      try {
        for (const [path, entry] of expected) {
          const archiveName = selected.get(path.normalize('NFC').toLowerCase());
          const bytes = files[archiveName];
          if (!bytes || bytes.length !== entry.size) throw new CollectionError('官方技能文件缺失或长度不符：' + path, 502);
          const gitHash = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
          if (gitHash !== entry.sha) throw new CollectionError('官方技能文件校验失败：' + path, 502);
          const dest = join(stage, ...path.split('/').slice(1));
          await mkdir(dirname(dest), { recursive: true });
          await writeFile(dest, bytes, { flag: 'wx', mode: entry.mode === '100755' ? 0o755 : 0o644 });
        }
        const official = new Set([...expected.keys()].map((path) => path.split('/')[1]));
        const retained = (snapshot?.skills ?? []).map((skill) => skill.id).filter((id) => !official.has(id));
        for (const id of retained) await copyVerified(join(snapshot.folder, 'skills', id), join(stage, id),
          snapshot.skills.find((skill) => skill.id === id).digest);
        const id = await saveSnapshot(stage, { kind: 'release', repository, ...latest, retained, installedAt: new Date().toISOString() });
        return { snapshot: id, latest, retained };
      } finally { await rm(stage, { recursive: true, force: true }); }
    });
  }

  return { active, importLocal, plan, apply, projects, forgetProject, upgradeProjects, rollback, document, checkRelease, updateRelease };
}
