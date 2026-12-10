import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';

const showMe = { name: 'show-me', owner: 'humanlayer', repo: 'skills', skillPath: 'plugins/show-me/skills/show-me' };
const unslop = { name: 'unslop', owner: 'heydamir', repo: 'unslop', skillPath: 'skills/unslop' };
const ponytail = { name: 'ponytail', owner: 'DietrichGebert', repo: 'ponytail', skillPath: 'skills/ponytail', release: true };
// 官方安装器会把仓库根的说明与许可证一并放进技能目录，这里按同样的文件结构比对。
const websiteRebuild = {
  name: 'website-rebuild', owner: 'boyang-hu', repo: 'website-rebuild-skill', skillPath: 'skills/website-rebuild',
  docs: ['README.md', 'README.en.md', 'LICENSE'], release: true,
};
const commitPattern = /^[a-f0-9]{40}$/;
const releasePattern = /^v\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const missing = (error) => error.code === 'ENOENT' || error.code === 'ENOTDIR';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

class UpdateError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function optionalLock(entry, spec) {
  try {
    const lock = JSON.parse(await readFile(join(entry, 'source.lock.json'), 'utf8'));
    if (!commitPattern.test(lock?.commit ?? '')) throw new Error(`${spec.name} 的活动提交标识无效。`);
    if (lock.tag !== undefined && !releasePattern.test(lock.tag ?? '')) throw new Error(`${spec.name} 的活动发布标签无效。`);
    return lock;
  } catch (error) {
    if (missing(error)) return undefined;
    throw error;
  }
}

async function resolveSkillFolder(entry, spec) {
  const lock = await optionalLock(entry, spec);
  if (!lock) return join(entry, 'source');
  const installed = join(await realpath(entry), '.installed', lock.commit);
  if (await realpath(installed) !== installed) throw new Error(`${spec.name} 的本机版本目录指向了其他位置。`);
  return installed;
}

async function installedSkill(entry, spec) {
  const kind = spec.release ? 'tag' : 'commit';
  const repository = `https://github.com/${spec.owner}/${spec.repo}`;
  const lock = await optionalLock(entry, spec);
  try {
    const folder = await resolveSkillFolder(entry, spec);
    if (!(await stat(join(folder, 'SKILL.md'))).isFile()) throw new Error(`${spec.name} 的 SKILL.md 不是文件。`);
    const verified = lock ? { commit: lock.commit, tag: lock.tag } : await verifiedLocalCommit(entry, folder, spec);
    return { kind, repository, installed: true, localVersion: verified?.commit ?? null,
      ...(verified?.tag ? { packageVersion: verified.tag } : {}) };
  } catch (error) {
    if (missing(error)) return { kind, repository, installed: false, localVersion: null };
    throw error;
  }
}

// 主文档 frontmatter 里的版本号是与发布标签对账的本地凭据，不猜也不外推。
async function declaredVersion(folder) {
  const text = await readFile(join(folder, 'SKILL.md'), 'utf8');
  const front = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  return /^\s*version:\s*["']?(\d{1,6}\.\d{1,6}\.\d{1,6})["']?\s*$/m.exec(front)?.[1] ?? null;
}

async function verifiedLocalCommit(entry, folder, spec) {
  let reference;
  try { reference = JSON.parse(await readFile(join(entry, 'source.verified.json'), 'utf8')); }
  catch (error) { if (missing(error)) return null; throw error; }
  if (reference?.repository !== `https://github.com/${spec.owner}/${spec.repo}`
    || reference.directory !== spec.skillPath || !commitPattern.test(reference.commit ?? '')
    || (reference.tag !== undefined && !releasePattern.test(reference.tag ?? ''))
    || !reference.files || typeof reference.files !== 'object' || Array.isArray(reference.files)) {
    throw new Error(`${spec.name} 的已核验文件清单无效。`);
  }
  const entries = Object.entries(reference.files);
  if (!entries.length || entries.some(([name, sha]) => !/^[a-f0-9]{40}$/.test(sha)
    || name.split('/').some((part) => !part || part === '.' || part === '..' || /[\\:\0]/.test(part)))) {
    throw new Error(`${spec.name} 的已核验文件哈希无效。`);
  }
  const actual = await listFiles(folder);
  if (actual.length !== entries.length || actual.some((name) => !Object.hasOwn(reference.files, name))) return null;
  for (const [name, expected] of entries) {
    const bytes = await readFile(join(folder, ...name.split('/')));
    const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    if (sha !== expected) return null;
  }
  if (reference.tag) {
    // 主文档声明的版本（若声明了）必须与记录的发布标签一致；没有声明版本时以记录的标签为准。
    const declared = await declaredVersion(folder);
    return declared === null || declared === reference.tag.slice(1)
      ? { commit: reference.commit, tag: reference.tag } : { commit: reference.commit };
  }
  return { commit: reference.commit };
}

async function readBytes(fetcher, url, limit, label, timeout) {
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
}

async function getBytes(fetcher, url, limit, label, timeout = 25000) {
  try {
    return await readBytes(fetcher, url, limit, label, timeout);
  } catch (error) {
    if (error instanceof UpdateError) throw error;
    // 大归档在抖动网络上会断在半途，重试一次；HTTP 错误与大小超限不重试。
    try {
      return await readBytes(fetcher, url, limit, label, timeout);
    } catch (retry) {
      if (retry instanceof UpdateError) throw retry;
      throw new UpdateError(502, `${label}失败：${retry.cause?.message ?? retry.message}`);
    }
  }
}

function packageFiles(bytes, commit, spec) {
  const archive = `${spec.repo}-${commit}/`;
  const prefix = `${archive}${spec.skillPath}/`;
  const docs = new Set(spec.docs ?? []);
  // 技能目录内的文件按相对路径命名，仓库根的说明与许可证平铺到同一层。
  const relativeName = (name) => {
    if (name.startsWith(prefix)) return name.slice(prefix.length);
    const root = name.startsWith(archive) ? name.slice(archive.length) : '';
    return root && docs.has(root) ? root : null;
  };
  const seen = new Set();
  let total = 0;
  let extracted;
  try {
    extracted = unzipSync(bytes, {
      filter({ name, originalSize }) {
        if (name.endsWith('/')) return false;
        const relative = relativeName(name);
        if (relative === null) return false;
        const parts = relative.split('/');
        if (parts.some((part) => !part || part === '.' || part === '..'
          || /[\\:*?"<>|\p{Cc}]|[. ]$/u.test(part)
          || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))) {
          throw new UpdateError(502, `官方技能包包含无效路径：${relative}`);
        }
        const key = relative.normalize('NFC').toLowerCase();
        if (seen.has(key)) throw new UpdateError(502, `官方技能包包含重复路径：${relative}`);
        seen.add(key);
        total += originalSize;
        if (total > 8 * 1024 * 1024 || seen.size > 200) throw new UpdateError(502, '官方技能包解压内容超过大小限制。');
        return true;
      },
    });
  } catch (error) {
    if (error instanceof UpdateError) throw error;
    throw new UpdateError(502, `官方技能包无法解压：${error.message}`);
  }
  const files = Object.entries(extracted).map(([name, data]) => ({ name: relativeName(name), data: Buffer.from(data) }));
  if (!files.some((file) => file.name === 'SKILL.md')) throw new UpdateError(502, '官方技能包缺少 SKILL.md。');
  return files;
}

async function latestCommit(fetcher, spec) {
  const repository = `https://github.com/${spec.owner}/${spec.repo}`;
  const feedUrl = `${repository}/commits/main/${spec.skillPath}.atom`;
  const feed = (await getBytes(fetcher, feedUrl, 256 * 1024, `${spec.name} 官方提交检查`)).toString('utf8');
  const first = /<entry>([\s\S]*?)<\/entry>/.exec(feed)?.[1] ?? '';
  const commit = /<id>tag:github\.com,2008:Grit::Commit\/([a-f0-9]{40})<\/id>/.exec(first)?.[1];
  const publishedAt = /<updated>([^<]+)<\/updated>/.exec(first)?.[1];
  if (!commit || !publishedAt || !Number.isFinite(Date.parse(publishedAt))) {
    throw new UpdateError(502, `${spec.name} 官方提交记录缺少有效的提交标识或日期。`);
  }
  return { version: commit, publishedAt, releaseUrl: `${repository}/commit/${commit}` };
}

// 有发布标签的上游按最新 Release 核对，再把标签解析回固定提交作为比对基准。
async function latestRelease(fetcher, spec) {
  const repository = `https://github.com/${spec.owner}/${spec.repo}`;
  const feed = (await getBytes(fetcher, `${repository}/releases.atom`, 512 * 1024, `${spec.name} 官方发布检查`)).toString('utf8');
  const first = /<entry>([\s\S]*?)<\/entry>/.exec(feed)?.[1] ?? '';
  const tag = /<id>tag:github\.com,2008:Repository\/\d+\/([^<]+)<\/id>/.exec(first)?.[1];
  const publishedAt = /<updated>([^<]+)<\/updated>/.exec(first)?.[1];
  if (!tag || !releasePattern.test(tag) || !publishedAt || !Number.isFinite(Date.parse(publishedAt))) {
    throw new UpdateError(502, `${spec.name} 官方发布记录缺少有效的发布标签或日期。`);
  }
  const commits = (await getBytes(fetcher, `${repository}/commits/${tag}.atom`, 256 * 1024, `${spec.name} 发布标签检查`)).toString('utf8');
  const tagged = /<entry>([\s\S]*?)<\/entry>/.exec(commits)?.[1] ?? '';
  const commit = /<id>tag:github\.com,2008:Grit::Commit\/([a-f0-9]{40})<\/id>/.exec(tagged)?.[1];
  if (!commit) throw new UpdateError(502, `${spec.name} 的 ${tag} 无法解析到固定提交。`);
  return { version: commit, tag, publishedAt, releaseUrl: `${repository}/releases/tag/${tag}` };
}

async function verifyReleaseVersion(fetcher, spec, commit, tag) {
  const raw = await getBytes(fetcher, `https://raw.githubusercontent.com/${spec.owner}/${spec.repo}/${commit}/package.json`,
    512 * 1024, `${spec.name} 发布版本`);
  let version;
  try { version = JSON.parse(raw.toString('utf8'))?.version; } catch { version = undefined; }
  if (typeof version !== 'string' || `v${version}` !== tag) {
    throw new UpdateError(502, `${spec.name} 的发布标签 ${tag} 与固定提交中的版本不一致。`);
  }
}

async function latestSnapshot(fetcher, spec, release) {
  const { version: commit } = release;
  const bytes = await getBytes(fetcher, `https://codeload.github.com/${spec.owner}/${spec.repo}/zip/${commit}`, 32 * 1024 * 1024, 'GitHub 技能包下载', 60000);
  const files = packageFiles(bytes, commit, spec);
  if (release.tag) await verifyReleaseVersion(fetcher, spec, commit, release.tag);
  // 归档和固定提交的官方原始文件分别下载，逐个核对内容，避免仅凭压缩包声称版本一致。
  await Promise.all(files.map(async (file) => {
    const name = file.name.split('/').map(encodeURIComponent).join('/');
    const path = (spec.docs ?? []).includes(file.name) ? name
      : spec.skillPath.split('/').map(encodeURIComponent).join('/') + '/' + name;
    const raw = await getBytes(fetcher, `https://raw.githubusercontent.com/${spec.owner}/${spec.repo}/${commit}/${path}`, 8 * 1024 * 1024, `官方文件 ${file.name}`);
    if (digest(raw) !== digest(file.data)) throw new UpdateError(502, `官方文件 ${file.name} 与归档内容不一致。`);
  }));
  return { ...release, files };
}

async function listFiles(folder, prefix = '') {
  const entries = await readdir(join(folder, prefix), { withFileTypes: true });
  const found = [];
  for (const entry of entries) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...await listFiles(folder, name));
    else if (entry.isFile()) found.push(name);
    else found.push(`!${name}`);
  }
  return found;
}

async function comparePackage(folder, files) {
  const expected = new Set(files.map((file) => file.name));
  const actual = await listFiles(folder);
  let changed = actual.some((name) => !expected.has(name));
  let absent = false;
  let mainMatches = false;
  for (const file of files) {
    try {
      const actualBytes = await readFile(join(folder, ...file.name.split('/')));
      const matches = digest(actualBytes) === digest(file.data);
      if (file.name === 'SKILL.md') mainMatches = matches;
      if (!matches) changed = true;
    } catch (error) {
      if (!missing(error)) throw error;
      absent = true;
    }
  }
  return { matches: !changed && !absent, changed, absent, mainMatches };
}

async function statusFor(entry, latest, spec) {
  const local = await installedSkill(entry, spec);
  let state = 'missing';
  let mainMatches = false;
  if (local.installed) {
    if (local.localVersion && local.localVersion !== latest.version) state = 'different';
    else {
      const compared = await comparePackage(await resolveSkillFolder(entry, spec), latest.files);
      mainMatches = compared.mainMatches;
      state = compared.matches ? 'current' : compared.changed ? 'modified' : 'incomplete';
      if (compared.matches) {
        local.localVersion = latest.version;
        if (latest.tag) local.packageVersion = latest.tag;
      }
    }
  }
  const { files, tag, ...release } = latest;
  return { ...local, latest: tag ? { ...release, packageVersion: tag } : release, state, mainMatches };
}

async function install(entry, latest, spec) {
  const folder = await realpath(entry);
  const managed = join(folder, '.installed');
  await mkdir(managed, { recursive: true });
  if (await realpath(managed) !== managed) throw new Error(`${spec.name} 的安装目录指向了其他位置。`);
  const staged = await mkdtemp(join(managed, '.update-'));
  const packagePath = join(staged, 'package');
  const destination = join(managed, latest.version);
  try {
    for (const file of latest.files) {
      const target = join(packagePath, ...file.name.split('/'));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.data, { flag: 'wx' });
    }
    if (!(await comparePackage(packagePath, latest.files)).matches) throw new UpdateError(502, `暂存的 ${spec.name} 技能包校验失败。`);
    try {
      await rename(packagePath, destination);
    } catch (error) {
      const resolved = await realpath(destination).catch((cause) => { if (missing(cause)) return null; throw cause; });
      if (resolved !== destination || !(await comparePackage(destination, latest.files)).matches) {
        throw new UpdateError(409, '相同提交的本机目录已存在且内容不同，未切换版本。');
      }
    }
    const pointer = join(staged, 'source.lock.json');
    await writeFile(pointer, JSON.stringify(latest.tag ? { commit: latest.version, tag: latest.tag } : { commit: latest.version }) + '\n', { flag: 'wx' });
    await rename(pointer, join(folder, 'source.lock.json'));
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

function githubSkillUpdates(entry, spec, fetcher) {
  const latest = (source) => spec.release ? latestRelease(source, spec) : latestCommit(source, spec);
  let busy = false;
  let cached;
  return {
    async check() {
      const release = await latest(fetcher);
      const snapshot = await latestSnapshot(fetcher, spec, release);
      cached = { snapshot, at: Date.now() };
      return statusFor(entry, snapshot, spec);
    },
    async update(version) {
      if (busy) throw new UpdateError(409, `${spec.name} 正在更新，请稍后重试。`);
      if (!commitPattern.test(version ?? '')) throw new UpdateError(400, '请选择有效的官方提交。');
      busy = true;
      try {
        const release = await latest(fetcher);
        if (release.version !== version) throw new UpdateError(409, '上游提交已变化，请重新检查更新。');
        // 提交未变化时复用最近核验过的归档，仍重新检查官方引用，避免重复下载大文件。
        const checked = cached?.snapshot.version === version && Date.now() - cached.at < 5 * 60 * 1000
          ? { ...cached.snapshot, ...release } : await latestSnapshot(fetcher, spec, release);
        cached = { snapshot: checked, at: Date.now() };
        const status = await statusFor(entry, checked, spec);
        if (status.state === 'current') return status;
        await install(entry, checked, spec);
        return statusFor(entry, checked, spec);
      } finally {
        busy = false;
      }
    },
  };
}

export const resolveShowMeFolder = (entry) => resolveSkillFolder(entry, showMe);
export const installedShowMe = (entry) => installedSkill(entry, showMe);
export const showMeUpdates = (entry, fetcher = fetch) => githubSkillUpdates(entry, showMe, fetcher);
export const resolveUnslopFolder = (entry) => resolveSkillFolder(entry, unslop);
export const installedUnslop = (entry) => installedSkill(entry, unslop);
export const unslopUpdates = (entry, fetcher = fetch) => githubSkillUpdates(entry, unslop, fetcher);
export const resolveWebsiteRebuildFolder = (entry) => resolveSkillFolder(entry, websiteRebuild);
export const installedWebsiteRebuild = (entry) => installedSkill(entry, websiteRebuild);
export const websiteRebuildUpdates = (entry, fetcher = fetch) => githubSkillUpdates(entry, websiteRebuild, fetcher);
export const resolvePonytailFolder = (entry) => resolveSkillFolder(entry, ponytail);
export const installedPonytail = (entry) => installedSkill(entry, ponytail);
export const ponytailUpdates = (entry, fetcher = fetch) => githubSkillUpdates(entry, ponytail, fetcher);
