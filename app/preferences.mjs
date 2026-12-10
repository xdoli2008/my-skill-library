import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const missing = (error) => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';

function normalizeId(value) {
  if (typeof value !== 'string') throw Object.assign(new Error('技能标识必须是字符串。'), { status: 400 });
  const id = value.trim();
  if (!id || id.startsWith('.') || /[\\/:\0]/.test(id)) {
    throw Object.assign(new Error('技能标识格式无效。'), { status: 400 });
  }
  return id;
}

function sanitizePinned(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || id.startsWith('.') || /[\\/:\0]/.test(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

async function atomicJson(path, value) {
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  try {
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

/**
 * Manage local skill library user preferences such as pinned skills.
 */
export function createPreferences(root) {
  const file = join(root, 'preferences.local.json');
  let queue = Promise.resolve();

  async function readRaw() {
    try {
      const text = await readFile(file, 'utf8');
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
      return { pinned: sanitizePinned(parsed?.pinned) };
    } catch (error) {
      if (missing(error)) return { pinned: [] };
      throw error;
    }
  }

  function serialized(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  return {
    read: () => serialized(() => readRaw()),
    setPinned: (id, pinned) => serialized(async () => {
      const target = normalizeId(id);
      if (typeof pinned !== 'boolean') {
        throw Object.assign(new Error('置顶状态必须是布尔值。'), { status: 400 });
      }
      const current = await readRaw();
      const next = pinned
        ? (current.pinned.includes(target) ? current.pinned : [...current.pinned, target])
        : current.pinned.filter((item) => item !== target);
      const data = { pinned: next };
      await atomicJson(file, data);
      return data;
    }),
  };
}
