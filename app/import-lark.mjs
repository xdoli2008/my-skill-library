import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLarkCollection } from './lark-collection.mjs';
import { migrateLark } from './lark-migration.mjs';

if (process.argv[2] !== '--move-global-to-backup' || process.argv.length !== 3) {
  throw new Error('此命令会将用户级飞书技能迁入技能库并移出全局发现目录。请使用 --move-global-to-backup。');
}
const root = fileURLToPath(new URL('../', import.meta.url));
const expected = resolve(homedir(), '.agents', 'skills');
const source = await realpath(expected);
if (source.toLowerCase() !== expected.toLowerCase()) throw new Error('全局技能目录指向其他位置，已停止：' + source);
const backup = join(dirname(source), 'skill-library-backups');
const result = await migrateLark(createLarkCollection(root), source, backup);
console.log(JSON.stringify(result, null, 2));
