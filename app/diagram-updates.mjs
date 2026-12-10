import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { unzipSync } from 'fflate';
import { parse as parseYaml } from 'yaml';

const repository = 'https://github.com/Inupedia/diagram-design-cn';
const skillPath = 'skills/diagram-design-cn';
const shaPattern = /^[a-f0-9]{40}$/;
const missing = (error) => error.code === 'ENOENT' || error.code === 'ENOTDIR';
const gitBlob = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const execFileAsync = promisify(execFile);

class UpdateError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function safeName(name) {
  return typeof name === 'string' && name.split('/').every((part) => part && part !== '.' && part !== '..'
    && !/[\\:*?"<>|\p{Cc}]|[. ]$/u.test(part)
    && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part));
}

function validateManifest(manifest) {
  if (!manifest || manifest.repository !== repository || manifest.directory !== skillPath
    || !shaPattern.test(manifest.commit ?? '') || !manifest.files || typeof manifest.files !== 'object'
    || Array.isArray(manifest.files)) throw new Error('diagram-design-cn 的版本清单无效。');
  const entries = Object.entries(manifest.files);
  const names = new Set();
  if (!entries.length || entries.length > 2000 || !Object.hasOwn(manifest.files, 'SKILL.md')) {
    throw new Error('diagram-design-cn 的文件清单不完整。');
  }
  for (const [name, sha] of entries) {
    const key = name.normalize('NFC').toLowerCase();
    if (!safeName(name) || !shaPattern.test(sha) || names.has(key)) throw new Error(`diagram-design-cn 的文件清单无效：${name}`);
    names.add(key);
  }
  return manifest;
}

async function optionalJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (missing(error)) return undefined; throw error; }
}

export async function resolveDiagramFolder(entry) {
  const lock = await optionalJson(join(entry, 'source.lock.json'));
  if (!lock) return join(entry, 'source');
  validateManifest(lock);
  const installed = join(await realpath(entry), '.installed', lock.commit);
  if (await realpath(installed) !== installed) throw new Error('diagram-design-cn 的版本目录指向了其他位置。');
  return installed;
}

async function listFiles(folder, prefix = '') {
  const result = [];
  for (const item of await readdir(join(folder, prefix), { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory()) result.push(...await listFiles(folder, name));
    else if (item.isFile()) result.push(name);
    else result.push(`!${name}`);
  }
  return result;
}

async function comparePackage(folder, manifest) {
  const actual = await listFiles(folder);
  const expected = Object.entries(manifest.files);
  const extras = actual.filter((name) => !Object.hasOwn(manifest.files, name));
  const actualSet = new Set(actual);
  if (expected.some(([name]) => !actualSet.has(name))) return { matches: false, extras };
  for (const [name, sha] of expected) {
    if (gitBlob(await readFile(join(folder, ...name.split('/')))) !== sha) return { matches: false, extras };
  }
  return { matches: true, extras };
}

function skillVersion(bytes) {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(bytes.toString('utf8'))?.[1];
  if (!frontmatter) throw new UpdateError(502, '官方 SKILL.md 缺少元数据。');
  let meta;
  try { meta = parseYaml(frontmatter); }
  catch (error) { throw new UpdateError(502, `官方 SKILL.md 元数据无效：${error.message}`); }
  if (meta?.name !== 'diagram-design-cn' || typeof meta.metadata?.version !== 'string' || !meta.metadata.version.trim()) {
    throw new UpdateError(502, '官方 SKILL.md 缺少技能名称或版本。');
  }
  return meta.metadata.version;
}

export async function installedDiagram(entry) {
  const lock = await optionalJson(join(entry, 'source.lock.json'));
  const manifest = lock ? validateManifest(lock) : await optionalJson(join(entry, 'source.verified.json'));
  if (manifest) validateManifest(manifest);
  try {
    const folder = await resolveDiagramFolder(entry);
    if (!(await stat(join(folder, 'SKILL.md'))).isFile()) throw new Error('diagram-design-cn 的 SKILL.md 不是文件。');
    const compared = manifest ? await comparePackage(folder, manifest) : { matches: false, extras: [] };
    return { kind: 'commit', repository, installed: true, localVersion: compared.matches ? manifest.commit : null,
      packageVersion: compared.matches ? skillVersion(await readFile(join(folder, 'SKILL.md'))) : null,
      extraFileCount: compared.extras.length, extraFiles: compared.extras.slice(0, 5) };
  } catch (error) {
    if (missing(error)) return { kind: 'commit', repository, installed: false, localVersion: null };
    throw error;
  }
}

async function getBytes(fetcher, url, limit, label, timeout = 25000) {
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(timeout), redirect: 'error' });
    if (!response.ok) {
      await response.body?.cancel();
      throw new UpdateError(502, `${label}返回 HTTP ${response.status}。`);
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > limit) throw new UpdateError(502, `${label}超过大小限制。`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, size);
  } catch (error) {
    if (error instanceof UpdateError) throw error;
    throw new UpdateError(502, `${label}失败：${error.cause?.message ?? error.message}`);
  }
}

async function latest(fetcher) {
  const feed = (await getBytes(fetcher, `${repository}/commits/main/${skillPath}.atom`, 256 * 1024, '官方提交检查')).toString('utf8');
  const first = /<entry>([\s\S]*?)<\/entry>/.exec(feed)?.[1] ?? '';
  const version = /<id>tag:github\.com,2008:Grit::Commit\/([a-f0-9]{40})<\/id>/.exec(first)?.[1];
  const publishedAt = /<updated>([^<]+)<\/updated>/.exec(first)?.[1];
  if (!version || !publishedAt || !Number.isFinite(Date.parse(publishedAt))) throw new UpdateError(502, '官方提交记录缺少有效的提交标识或日期。');
  const raw = await getBytes(fetcher, `https://raw.githubusercontent.com/Inupedia/diagram-design-cn/${version}/${skillPath}/SKILL.md`, 512 * 1024, '官方技能文档');
  return { version, packageVersion: skillVersion(raw), publishedAt, releaseUrl: `${repository}/commit/${version}` };
}

export async function readOfficialTree(commit) {
  const base = await realpath(tmpdir());
  const staging = await mkdtemp(join(base, 'diagram-design-cn-tree-'));
  if (dirname(await realpath(staging)) !== base) throw new Error('Git 校验暂存目录不在系统临时目录中。');
  const gitDir = join(staging, 'objects.git');
  const options = { windowsHide: true, timeout: 120000, maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } };
  try {
    await execFileAsync('git', ['init', '--bare', '--quiet', gitDir], options);
    await execFileAsync('git', ['--git-dir', gitDir, 'fetch', '--quiet', '--depth=1', '--filter=blob:none', '--no-tags', `${repository}.git`, commit], options);
    const { stdout } = await execFileAsync('git', ['--git-dir', gitDir, 'ls-tree', '-r', '-z', '--full-tree', commit, '--', skillPath], options);
    const prefix = `${skillPath}/`;
    const files = {};
    for (const record of stdout.split('\0').filter(Boolean)) {
      const match = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(record);
      if (!match || !match[3].startsWith(prefix)) throw new UpdateError(502, '官方 Git 文件树包含不支持的路径或类型。');
      files[match[3].slice(prefix.length)] = match[2];
    }
    return validateManifest({ repository, directory: skillPath, commit, files });
  } catch (error) {
    if (error instanceof UpdateError) throw error;
    const message = error.code === 'ENOENT' ? '未找到 Git，请安装 Git 后重试。' : `${error.stderr?.trim() || error.message}；请检查 Git 和网络后重试。`;
    throw new UpdateError(502, `获取官方 Git 文件树失败：${message}`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

function archiveFiles(bytes, manifest) {
  const prefix = `diagram-design-cn-${manifest.commit}/${skillPath}/`;
  const seen = new Set();
  let total = 0;
  let result;
  try {
    result = unzipSync(bytes, { filter({ name, originalSize }) {
      if (!name.startsWith(prefix) || name.endsWith('/')) return false;
      const relative = name.slice(prefix.length);
      const key = relative.normalize('NFC').toLowerCase();
      if (!safeName(relative) || seen.has(key)) throw new UpdateError(502, `官方压缩包包含无效或重复路径：${relative}`);
      seen.add(key);
      total += originalSize;
      if (total > 64 * 1024 * 1024 || seen.size > 2000) throw new UpdateError(502, '官方技能包解压内容超过大小限制。');
      return true;
    } });
  } catch (error) {
    if (error instanceof UpdateError) throw error;
    throw new UpdateError(502, `官方技能包无法解压：${error.message}`);
  }
  const files = Object.entries(result).map(([name, data]) => ({ name: name.slice(prefix.length), data: Buffer.from(data) }));
  if (files.length !== Object.keys(manifest.files).length) throw new UpdateError(502, '官方归档与 Git 文件树的文件数量不一致。');
  for (const file of files) {
    if (!Object.hasOwn(manifest.files, file.name) || gitBlob(file.data) !== manifest.files[file.name]) {
      throw new UpdateError(502, `官方文件 ${file.name} 与 Git 文件哈希不一致。`);
    }
  }
  return files;
}

async function install(entry, manifest, files) {
  const folder = await realpath(entry);
  const managed = join(folder, '.installed');
  await mkdir(managed, { recursive: true });
  if (await realpath(managed) !== managed) throw new Error('diagram-design-cn 的安装目录指向了其他位置。');
  const staged = await mkdtemp(join(managed, '.update-'));
  const packagePath = join(staged, 'package');
  const destination = join(managed, manifest.commit);
  try {
    for (const file of files) {
      const target = join(packagePath, ...file.name.split('/'));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.data, { flag: 'wx' });
    }
    const stagedCheck = await comparePackage(packagePath, manifest);
    if (!stagedCheck.matches || stagedCheck.extras.length) throw new UpdateError(502, '暂存的技能包与官方 Git 文件树不符。');
    try { await rename(packagePath, destination); }
    catch (error) {
      const resolved = await realpath(destination).catch((cause) => { if (missing(cause)) return null; throw cause; });
      const existing = resolved === destination ? await comparePackage(destination, manifest) : null;
      if (!existing?.matches || existing.extras.length) {
        throw new UpdateError(409, '相同提交的本机目录已存在且内容不同，未切换版本。');
      }
    }
    const pointer = join(staged, 'source.lock.json');
    await writeFile(pointer, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    await rename(pointer, join(folder, 'source.lock.json'));
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

export function diagramUpdates(entry, fetcher = fetch, treeReader = readOfficialTree) {
  let busy = false;
  async function status(release) {
    const local = await installedDiagram(entry);
    const state = !local.installed ? 'missing' : !local.localVersion ? 'modified'
      : local.localVersion === release.version ? (local.extraFileCount ? 'current-extra' : 'current') : 'different';
    return { ...local, latest: release, state };
  }
  return {
    async check() { return status(await latest(fetcher)); },
    async update(version) {
      if (busy) throw new UpdateError(409, 'diagram-design-cn 正在更新，请稍后重试。');
      if (!shaPattern.test(version ?? '')) throw new UpdateError(400, '请选择有效的官方提交。');
      busy = true;
      try {
        const release = await latest(fetcher);
        if (release.version !== version) throw new UpdateError(409, '上游提交已变化，请重新检查更新。');
        const before = await status(release);
        if (before.state === 'current' || before.state === 'current-extra') return before;
        const manifest = validateManifest(await treeReader(version));
        if (manifest.commit !== version) throw new UpdateError(502, '官方 Git 文件树的提交标识不一致。');
        const bytes = await getBytes(fetcher, `https://codeload.github.com/Inupedia/diagram-design-cn/zip/${version}`,
          48 * 1024 * 1024, 'GitHub 技能包下载', 120000);
        const files = archiveFiles(bytes, manifest);
        if (skillVersion(files.find((file) => file.name === 'SKILL.md').data) !== release.packageVersion) {
          throw new UpdateError(502, '归档内的技能版本与官方文档不一致。');
        }
        await install(entry, manifest, files);
        return status(release);
      } finally { busy = false; }
    },
  };
}
