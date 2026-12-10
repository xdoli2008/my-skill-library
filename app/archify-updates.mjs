import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';

const repository = 'https://github.com/tt-a1i/archify';
const manifestUrl = 'https://archify.si/skill-updates/archify/stable.json';
const stableVersion = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const maxDownload = 32 * 1024 * 1024;
const maxExtract = 128 * 1024 * 1024;
const missing = (error) => error.code === 'ENOENT' || error.code === 'ENOTDIR';

class UpdateError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function optionalJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (missing(error)) return undefined;
    throw error;
  }
}

function versionCompare(a, b) {
  const old = b.split('.').map(Number);
  return a.split('.').map(Number).map((part, index) => part - old[index]).find(Boolean) ?? 0;
}

function isArchifyRelease(meta) {
  return meta?.skillId === 'archify' && meta.channel === 'stable'
    && typeof meta.version === 'string' && stableVersion.test(meta.version)
    && meta.source?.repository === repository;
}

export async function resolveArchifyFolder(entry) {
  const lock = await optionalJson(join(entry, 'source.lock.json'));
  if (lock === undefined) return join(entry, 'source');
  if (typeof lock?.version !== 'string' || !stableVersion.test(lock.version)) {
    throw new Error('Archify 的 source.lock.json 版本无效。');
  }
  const installed = join(await realpath(entry), '.installed', `v${lock.version}`);
  const resolved = await realpath(installed);
  if (resolved !== installed) throw new Error('Archify 的本机版本目录指向了其它位置。');
  return installed;
}

export async function installedArchify(entry, sourceFolder) {
  let folder;
  try {
    folder = sourceFolder ?? await resolveArchifyFolder(entry);
    if (!(await stat(join(folder, 'SKILL.md'))).isFile()) {
      return { localVersion: null, installed: true };
    }
  } catch (error) {
    if (missing(error)) return { localVersion: null, installed: false };
    throw error;
  }
  const meta = await optionalJson(join(folder, 'skill-release.json'));
  return { localVersion: isArchifyRelease(meta) ? meta.version : null, installed: true };
}

async function getBytes(fetcher, url, limit, label) {
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(25000) });
    if (!response.ok) {
      await response.body?.cancel();
      throw new UpdateError(502, `${label}返回 HTTP ${response.status}。`);
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of response.body) {
      total += chunk.byteLength;
      if (total > limit) throw new UpdateError(502, `${label}超过大小限制。`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, total);
  } catch (error) {
    if (error instanceof UpdateError) throw error;
    throw new UpdateError(502, `${label}失败：${error.cause?.message ?? error.message}`);
  }
}

async function latestArchify(fetcher) {
  const bytes = await getBytes(fetcher, manifestUrl, 64 * 1024, 'Archify 官方版本检查');
  let meta;
  try {
    meta = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new UpdateError(502, 'Archify 官方版本清单无法解析。');
  }
  if (!isArchifyRelease(meta) || meta.source.ref !== `v${meta.version}`
    || typeof meta.publishedAt !== 'string' || !Number.isFinite(Date.parse(meta.publishedAt))
    || typeof meta.artifact?.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(meta.artifact.sha256)) {
    throw new UpdateError(502, 'Archify 官方版本清单缺少有效的版本、日期或校验值。');
  }
  const releaseUrl = `${repository}/releases/tag/${meta.source.ref}`;
  return { version: meta.version, publishedAt: meta.publishedAt, releaseUrl, sha256: meta.artifact.sha256,
    archiveUrl: `${repository}/releases/download/${meta.source.ref}/archify.zip` };
}

function zipFiles(bytes) {
  const seen = new Set();
  let total = 0;
  const files = unzipSync(bytes, {
    filter({ name, originalSize }) {
      const parts = name.replace(/\/$/, '').split('/');
      if (parts[0] !== 'archify' || parts.some((part) =>
        !part || part === '.' || part === '..' || /[\\:*?"<>|\p{Cc}]|[. ]$/u.test(part)
        || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))) {
        throw new UpdateError(502, `官方压缩包包含无效路径：${name}`);
      }
      if (name.endsWith('/')) return false;
      const key = name.normalize('NFC').toLowerCase();
      if (parts.length < 2 || seen.has(key) || key === 'archify/.release-sha256') {
        throw new UpdateError(502, `官方压缩包包含冲突路径：${name}`);
      }
      seen.add(key);
      total += originalSize;
      if (total > maxExtract || seen.size > 5000) throw new UpdateError(502, 'Archify 解压内容超过大小限制。');
      return true;
    },
  });
  return files;
}

async function verifyPackage(folder, latest) {
  const meta = await optionalJson(join(folder, 'skill-release.json'));
  const digest = (await readFile(join(folder, '.release-sha256'), 'utf8')).trim();
  if (!isArchifyRelease(meta) || meta.version !== latest.version || digest !== latest.sha256
    || !(await stat(join(folder, 'SKILL.md'))).isFile()
    || !(await stat(join(folder, 'bin', 'archify.mjs'))).isFile()) {
    throw new UpdateError(502, '下载的技能包与官方版本清单不符。');
  }
}

async function installRelease(entry, latest, fetcher) {
  const folder = await realpath(entry);
  const managed = join(folder, '.installed');
  await mkdir(managed, { recursive: true });
  if (await realpath(managed) !== managed) throw new Error('Archify 的安装目录指向了其它位置。');
  const staged = await mkdtemp(join(managed, '.update-'));
  const packagePath = join(staged, 'archify');
  const destination = join(managed, `v${latest.version}`);
  try {
    const bytes = await getBytes(fetcher, latest.archiveUrl, maxDownload, 'GitHub 发布包下载');
    if (createHash('sha256').update(bytes).digest('hex') !== latest.sha256) {
      throw new UpdateError(502, 'GitHub 发布包的 SHA-256 与官方清单不符。');
    }
    const files = zipFiles(bytes);
    for (const [name, data] of Object.entries(files)) {
      const filename = join(staged, ...name.split('/'));
      await mkdir(dirname(filename), { recursive: true });
      await writeFile(filename, data, { flag: 'wx' });
    }
    await writeFile(join(packagePath, '.release-sha256'), latest.sha256, { flag: 'wx' });
    await verifyPackage(packagePath, latest);
    try {
      await rename(packagePath, destination);
    } catch (error) {
      if (await realpath(destination).catch((cause) => {
        if (missing(cause)) return null;
        throw cause;
      }) !== destination) throw error;
      // 中断后的重试可以交接已验明的同版本包。
      await verifyPackage(destination, latest);
    }
    const pointer = join(staged, 'source.lock.json');
    await writeFile(pointer, JSON.stringify({ version: latest.version }) + '\n', { flag: 'wx' });
    // 只切换技能库的活动版本，原 source/ 与目录里的个人资料均不参与写入。
    await rename(pointer, join(folder, 'source.lock.json'));
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

export function archifyUpdates(entry, fetcher = fetch) {
  let busy = false;
  async function check() {
    const [local, latest] = await Promise.all([installedArchify(entry), latestArchify(fetcher)]);
    const order = local.localVersion ? versionCompare(latest.version, local.localVersion) : 0;
    const state = !local.installed ? 'missing' : !local.localVersion ? 'unknown'
      : order > 0 ? 'available' : order < 0 ? 'ahead' : 'current';
    return { ...local, latest, state };
  }
  return {
    check,
    async update(version) {
      if (busy) throw new UpdateError(409, 'Archify 正在更新，请稍后检查。');
      if (!stableVersion.test(version ?? '')) throw new UpdateError(400, '请选择有效的稳定版本。');
      busy = true;
      try {
        const status = await check();
        if (status.latest.version !== version) {
          throw new UpdateError(409, '上游版本已变化，请重新检查更新。');
        }
        if (status.state === 'current') return status;
        if (!['available', 'missing'].includes(status.state)) {
          throw new UpdateError(409, '本机来源的版本无法确认，或已高于上游稳定版。');
        }
        await installRelease(entry, status.latest, fetcher);
        return { ...status, installed: true, localVersion: version, state: 'current' };
      } finally {
        busy = false;
      }
    },
  };
}
