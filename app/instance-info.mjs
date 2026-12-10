import { createHash } from 'node:crypto';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';

// 记录服务启动时实际加载的后端版本，避免把旧进程当作当前项目的新服务。
export async function instanceInfo(root) {
  const resolvedRoot = await realpath(root);
  const appFiles = (await readdir(join(resolvedRoot, 'app'), { withFileTypes: true }))
    .filter((entry) => entry.isFile() && /\.(?:mjs|py)$/.test(entry.name))
    .map((entry) => `app/${entry.name}`);
  const files = [...appFiles, 'package.json', 'package-lock.json'].sort();
  const hash = createHash('sha256');
  for (const filename of files) {
    const bytes = await readFile(join(resolvedRoot, ...filename.split('/')));
    hash.update(`${filename}\0${bytes.length}\0`).update(bytes);
  }
  return { application: 'my-skill-library', root: resolvedRoot, signature: hash.digest('hex') };
}
