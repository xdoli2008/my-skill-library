import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';

const ids = /^[a-z0-9][a-z0-9-]*$/;
const images = /^\d{2}(?:-preview)?\.(?:png|jpg|webp)$/;
const maxImageBytes = 8 * 1024 * 1024;

export function createScreenshotCache(root) {
  const cache = join(root, '.local-screenshots');

  async function directory(id) {
    if (!ids.test(id)) return null;
    const dir = join(cache, 'tools--' + id);
    return await realpath(dir) === dir ? dir : null;
  }

  async function list(id) {
    try {
      const dir = await directory(id);
      if (!dir) return [];
      const index = join(dir, 'index.json');
      if (await realpath(index) !== index || (await stat(index)).size > 65536) return [];
      const rows = JSON.parse(await readFile(index, 'utf8'));
      if (!Array.isArray(rows)) return [];
      const available = new Set((await readdir(dir, { withFileTypes: true }))
        .filter(entry => entry.isFile()).map(entry => entry.name));
      const prefix = '/screenshots/' + id + '/';
      return rows.slice(0, 80).flatMap(row => {
        if (!row || !images.test(row.file) || !images.test(row.preview) ||
            !available.has(row.file) || !available.has(row.preview) ||
            typeof row.title !== 'string' || !row.title.trim() || typeof row.source !== 'string') return [];
        try {
          const source = new URL(row.source);
          return source.protocol === 'https:' && !source.username && !source.password
            ? [{ title: row.title.trim().slice(0, 150), source: source.href, url: prefix + row.file, preview: prefix + row.preview }]
            : [];
        } catch { return []; }
      });
    } catch { return []; }
  }

  async function file(id, name) {
    if (!images.test(name)) return null;
    try {
      const dir = await directory(id);
      if (!dir) return null;
      const expected = join(dir, name);
      if (await realpath(expected) !== expected) return null;
      const info = await stat(expected);
      return info.isFile() && info.size > 0 && info.size <= maxImageBytes ? expected : null;
    } catch { return null; }
  }

  return { list, file };
}
