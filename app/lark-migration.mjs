import { lstat, mkdir, readdir, realpath, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { directoryDigest } from './lark-collection.mjs';

const prefix = /^lark-[a-z0-9]+(?:-[a-z0-9]+)*$/;

// The caller supplies a verified global source and an archive outside the discovery directory.
export async function migrateLark(manager, sourcePath, archivePath) {
  const source = await realpath(sourcePath);
  const archiveParent = resolve(archivePath);
  const suffix = relative(source, archiveParent);
  if (!suffix || (suffix !== '..' && !suffix.startsWith('..' + sep) && !isAbsolute(suffix))) {
    throw new Error('备份目录不能位于全局技能发现目录中。');
  }
  const entries = (await readdir(source, { withFileTypes: true })).filter((entry) => prefix.test(entry.name));
  if (!entries.length) throw new Error('全局技能目录中没有找到飞书技能。');
  const hashes = {};
  for (const entry of entries) {
    const path = join(source, entry.name);
    const info = await lstat(path);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('飞书技能不是普通目录：' + path);
    hashes[entry.name] = await directoryDigest(path);
  }
  let snapshot;
  try { snapshot = await manager.active(); }
  catch (error) {
    if (error.status !== 404) throw error;
    await manager.importLocal(source);
    snapshot = await manager.active();
  }
  const actual = Object.fromEntries(snapshot.skills.map((item) => [item.id, item.digest]));
  const changed = Object.keys(hashes).filter((id) => actual[id] !== hashes[id]);
  if (changed.length) throw new Error('技能库快照和全局目录不一致，未移动全局技能：' + changed.join('、'));

  await mkdir(archiveParent, { recursive: true });
  const parentInfo = await lstat(archiveParent);
  if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink()
    || (await realpath(archiveParent)).toLowerCase() !== archiveParent.toLowerCase()) {
    throw new Error('备份目录不是普通目录：' + archiveParent);
  }
  const backup = join(archiveParent, 'lark-' + new Date().toISOString().replace(/[:.]/g, '-'));
  await mkdir(backup);
  await writeFile(join(backup, 'migration.json'), JSON.stringify({ source, snapshot: snapshot.id, skills: hashes }, null, 2) + '\n', { flag: 'wx' });
  const moved = [];
  try {
    for (const [id, digest] of Object.entries(hashes)) {
      const from = join(source, id);
      if (await directoryDigest(from) !== digest) throw new Error('技能迁移时发生变化：' + from);
      await rename(from, join(backup, id));
      moved.push(id);
    }
    const remaining = (await readdir(source)).filter((name) => prefix.test(name));
    if (remaining.length) throw new Error('全局目录中出现新的飞书技能：' + remaining.join('、'));
    for (const [id, digest] of Object.entries(hashes)) {
      if (await directoryDigest(join(backup, id)) !== digest) throw new Error('迁移备份校验失败：' + id);
    }
    return { snapshot: snapshot.id, skills: moved.length, backup, source };
  } catch (error) {
    const failures = [];
    for (const id of moved.reverse()) {
      try { await rename(join(backup, id), join(source, id)); }
      catch (cause) { failures.push(id + '：' + cause.message); }
    }
    if (failures.length) error.message += '；部分目录恢复失败，请从 ' + backup + ' 恢复：' + failures.join('；');
    throw error;
  }
}
