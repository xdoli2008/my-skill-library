import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { diagramUpdates, installedDiagram, resolveDiagramFolder } from '../app/diagram-updates.mjs';

const repository = 'https://github.com/Inupedia/diagram-design-cn';
const directory = 'skills/diagram-design-cn';
const blob = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

function remote(commit, options = {}) {
  const contents = {
    'SKILL.md': `---\nname: diagram-design-cn\nmetadata:\n  version: "${options.version ?? '2.6.210-cn.1'}"\n---\n# 图表\n`,
    'references/type-flowchart.md': '流程图参考',
    'scripts/catalog.py': 'print("catalog")\n',
    'fonts/example.woff2': 'binary font sample',
  };
  const files = Object.fromEntries(Object.entries(contents).map(([name, data]) => [name, blob(Buffer.from(data))]));
  const manifest = { repository, directory, commit, files };
  const prefix = `diagram-design-cn-${commit}/${directory}/`;
  const archive = Object.fromEntries(Object.entries(contents).map(([name, data]) => [prefix + name, strToU8(options.tamper === name ? data + 'changed' : data)]));
  if (options.invalidPath) archive[prefix + '../escape'] = strToU8('bad');
  const zip = zipSync(archive);
  return {
    manifest,
    treeReader: async () => manifest,
    fetcher: async (url) => {
      if (options.offline) throw new Error('network unavailable');
      if (url.endsWith('.atom')) return new Response(`<feed><entry><id>tag:github.com,2008:Grit::Commit/${commit}</id><updated>2026-12-09T09:10:20Z</updated></entry></feed>`);
      if (url.endsWith('/SKILL.md')) return new Response(contents['SKILL.md']);
      if (url.endsWith('/zip/' + commit)) return new Response(zip);
      throw new Error('意外请求：' + url);
    },
  };
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'diagram-updates-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const entry = join(root, 'diagram-design-cn');
  await mkdir(join(entry, 'examples'), { recursive: true });
  await writeFile(join(entry, 'GUIDE.md'), 'personal guide');
  await writeFile(join(entry, 'examples', 'case.md'), 'personal case');
  return entry;
}

test('官方 Git 文件树逐项校验后安装完整包，并保留个人资料', async (t) => {
  const commit = 'a'.repeat(40);
  const official = remote(commit);
  const entry = await fixture(t);
  const requests = [];
  const manager = diagramUpdates(entry, (url, options) => { requests.push(url); return official.fetcher(url, options); }, official.treeReader);
  assert.equal((await manager.check()).state, 'missing');
  assert.equal(requests.some((url) => url.includes('/zip/')), false);
  const status = await manager.update(commit);
  assert.equal(status.state, 'current');
  assert.equal(status.localVersion, commit);
  assert.equal(status.packageVersion, '2.6.210-cn.1');
  const active = await resolveDiagramFolder(entry);
  assert.equal(await readFile(join(active, 'references', 'type-flowchart.md'), 'utf8'), '流程图参考');
  assert.equal(await readFile(join(active, 'fonts', 'example.woff2'), 'utf8'), 'binary font sample');
  assert.equal(await readFile(join(entry, 'GUIDE.md'), 'utf8'), 'personal guide');
  assert.equal(await readFile(join(entry, 'examples', 'case.md'), 'utf8'), 'personal case');
  await mkdir(join(active, 'scripts', '__pycache__'));
  await writeFile(join(active, 'scripts', '__pycache__', 'catalog.cpython-312.pyc'), 'generated cache');
  const withExtra = await manager.check();
  assert.equal(withExtra.state, 'current-extra');
  assert.equal(withExtra.localVersion, commit);
  assert.deepEqual(withExtra.extraFiles, ['scripts/__pycache__/catalog.cpython-312.pyc']);
  await writeFile(join(active, 'scripts', 'catalog.py'), 'changed by user');
  assert.equal((await installedDiagram(entry)).localVersion, null);
});

test('下载内容与 Git 哈希不符时，旧版本仍可读', async (t) => {
  const first = 'a'.repeat(40);
  let official = remote(first);
  const entry = await fixture(t);
  const manager = diagramUpdates(entry, (...args) => official.fetcher(...args), (...args) => official.treeReader(...args));
  await manager.update(first);
  const oldFolder = await resolveDiagramFolder(entry);
  const oldPointer = await readFile(join(entry, 'source.lock.json'), 'utf8');
  official = remote('b'.repeat(40), { tamper: 'scripts/catalog.py' });
  await assert.rejects(manager.update('b'.repeat(40)), /Git 文件哈希不一致/);
  assert.equal(await resolveDiagramFolder(entry), oldFolder);
  assert.equal(await readFile(join(entry, 'source.lock.json'), 'utf8'), oldPointer);
  assert.match(await readFile(join(oldFolder, 'SKILL.md'), 'utf8'), /diagram-design-cn/);
  assert.equal(await readFile(join(entry, 'examples', 'case.md'), 'utf8'), 'personal case');
});

test('拒绝不安全的归档路径及检查后改变的上游提交', async (t) => {
  const commit = 'c'.repeat(40);
  const entry = await fixture(t);
  let official = remote(commit, { invalidPath: true });
  const manager = diagramUpdates(entry, (...args) => official.fetcher(...args), (...args) => official.treeReader(...args));
  await assert.rejects(manager.update(commit), /无效或重复路径/);
  official = remote('d'.repeat(40));
  await assert.rejects(manager.update(commit), /上游提交已变化/);
  await assert.rejects(readFile(join(entry, 'source.lock.json')), { code: 'ENOENT' });
});
