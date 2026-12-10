// Optional network smoke test. It imports the real local skills into a temporary library.
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLarkCollection } from '../app/lark-collection.mjs';

const temp = await mkdtemp(join(tmpdir(), 'lark-official-test-'));
try {
  await mkdir(join(temp, 'collections', 'lark'), { recursive: true });
  const manager = createLarkCollection(temp);
  const library = fileURLToPath(new URL('../', import.meta.url));
  const current = await createLarkCollection(library).active();
  await manager.importLocal(process.argv[2] ?? join(current.folder, 'skills'));
  const before = await manager.active();
  const check = await manager.checkRelease();
  const result = await manager.updateRelease(check.latest.commit);
  const after = await manager.active();
  console.log(JSON.stringify({ before: before.skills.length, tag: result.latest.tag, commit: result.latest.commit,
    after: after.skills.length, retained: result.retained }, null, 2));
} finally {
  await rm(temp, { recursive: true, force: true });
}
