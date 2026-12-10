import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { resolveShowMeFolder, showMeUpdates, resolveUnslopFolder, installedUnslop, unslopUpdates } from '../app/github-skill-updates.mjs';

function remote(commit, options = {}) {
  const files = { 'SKILL.md': `official ${commit}\n`, 'agents/openai.yaml': 'policy: explicit\n' };
  const repository = options.repository ?? 'humanlayer/skills';
  const skillPath = options.skillPath ?? 'plugins/show-me/skills/show-me';
  const prefix = `${repository.split('/')[1]}-${commit}/${skillPath}/`;
  const archive = Object.fromEntries(Object.entries(files).map(([name, value]) => [prefix + name, strToU8(value)]));
  if (options.invalidPath) archive[prefix + '../escape'] = strToU8('bad');
  const zip = zipSync(archive);
  return {
    files,
    fetcher: async (url) => {
      if (options.offline) throw new Error('network unavailable');
      if (url.endsWith('.atom')) return new Response(`<feed><entry><id>tag:github.com,2008:Grit::Commit/${commit}</id><updated>2026-09-12T22:46:30Z</updated></entry></feed>`);
      if (url.endsWith('/zip/' + commit)) return new Response(zip);
      const name = url.split('/' + skillPath + '/')[1];
      if (Object.hasOwn(files, name)) return new Response(options.tamper === name ? 'tampered' : files[name]);
      throw new Error('意外请求：' + url);
    },
  };
}

async function fixture(t, sourceText) {
  const root = await mkdtemp(join(tmpdir(), 'show-me-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const entry = join(root, 'show-me');
  await mkdir(join(entry, 'source'), { recursive: true });
  await mkdir(join(entry, 'examples'));
  await writeFile(join(entry, 'source', 'SKILL.md'), sourceText);
  await writeFile(join(entry, 'GUIDE.md'), 'personal guide');
  await writeFile(join(entry, 'examples', 'case.md'), 'personal case');
  return { entry };
}

test('核对完整包并启用官方文件，保留原安装和个人资料', async (t) => {
  const commit = 'a'.repeat(40);
  let official = remote(commit);
  const { entry } = await fixture(t, official.files['SKILL.md']);
  const manager = showMeUpdates(entry, (...args) => official.fetcher(...args));
  const before = await manager.check();
  assert.equal(before.state, 'incomplete');
  assert.equal(before.mainMatches, true);
  assert.equal(before.localVersion, null);
  const after = await manager.update(commit);
  assert.equal(after.state, 'current');
  assert.equal(after.localVersion, commit);
  assert.equal(await readFile(join(await resolveShowMeFolder(entry), 'agents', 'openai.yaml'), 'utf8'), official.files['agents/openai.yaml']);
  assert.equal(await readFile(join(entry, 'source', 'SKILL.md'), 'utf8'), official.files['SKILL.md']);
  assert.equal(await readFile(join(entry, 'GUIDE.md'), 'utf8'), 'personal guide');
  assert.equal(await readFile(join(entry, 'examples', 'case.md'), 'utf8'), 'personal case');
  const previousFolder = await resolveShowMeFolder(entry);
  const newerCommit = 'b'.repeat(40);
  official = remote(newerCommit);
  assert.equal((await manager.check()).state, 'different');
  assert.equal((await manager.update(newerCommit)).state, 'current');
  assert.equal(await readFile(join(previousFolder, 'SKILL.md'), 'utf8'), `official ${commit}\n`);
  assert.equal(await readFile(join(await resolveShowMeFolder(entry), 'SKILL.md'), 'utf8'), official.files['SKILL.md']);
  assert.equal(await readFile(join(entry, 'GUIDE.md'), 'utf8'), 'personal guide');
});

test('unslop 使用自己的上游目录并保留原始安装', async (t) => {
  const commit = 'f'.repeat(40);
  const official = remote(commit, { repository: 'heydamir/unslop', skillPath: 'skills/unslop' });
  const { entry } = await fixture(t, 'unslop local original');
  const requests = [];
  const manager = unslopUpdates(entry, (url, options) => { requests.push(url); return official.fetcher(url, options); });
  assert.equal((await manager.check()).state, 'modified');
  const installed = await manager.update(commit);
  assert.equal(installed.state, 'current');
  assert.equal(installed.repository, 'https://github.com/heydamir/unslop');
  assert.ok(requests.some((url) => url.includes('/heydamir/unslop/zip/')));
  assert.ok(requests.some((url) => url.includes('/heydamir/unslop/' + commit + '/skills/unslop/')));
  assert.equal(requests.filter((url) => url.endsWith('/zip/' + commit)).length, 1);
  assert.equal(requests.filter((url) => url.endsWith('.atom')).length, 2);
  assert.equal(await readFile(join(await resolveUnslopFolder(entry), 'SKILL.md'), 'utf8'), official.files['SKILL.md']);
  assert.equal(await readFile(join(entry, 'source', 'SKILL.md'), 'utf8'), 'unslop local original');
  assert.equal(await readFile(join(entry, 'GUIDE.md'), 'utf8'), 'personal guide');
});

test('离线版本只在本地文件与已核实的 Git 哈希完全一致时显示', async (t) => {
  const commit = 'f'.repeat(40);
  const { entry } = await fixture(t, 'local original');
  const bytes = Buffer.from('local original');
  const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  await writeFile(join(entry, 'source.verified.json'), JSON.stringify({ repository: 'https://github.com/heydamir/unslop',
    directory: 'skills/unslop', commit, files: { 'SKILL.md': sha } }));
  assert.equal((await installedUnslop(entry)).localVersion, commit);
  await writeFile(join(entry, 'source', 'SKILL.md'), 'changed');
  assert.equal((await installedUnslop(entry)).localVersion, null);
  await writeFile(join(entry, 'source', 'SKILL.md'), 'local original');
  await writeFile(join(entry, 'source', 'extra.txt'), 'extra');
  assert.equal((await installedUnslop(entry)).localVersion, null);
});

test('官方文件不一致或网络失败时保留上一个活动版本', async (t) => {
  const first = 'a'.repeat(40);
  const second = 'b'.repeat(40);
  let official = remote(first);
  const { entry } = await fixture(t, 'local original');
  const manager = showMeUpdates(entry, (...args) => official.fetcher(...args));
  await manager.update(first);
  const oldPath = await resolveShowMeFolder(entry);
  const oldPointer = await readFile(join(entry, 'source.lock.json'), 'utf8');
  official = remote(second, { tamper: 'agents/openai.yaml' });
  await assert.rejects(manager.update(second), /官方文件.*不一致/);
  assert.equal(await resolveShowMeFolder(entry), oldPath);
  assert.equal(await readFile(join(entry, 'source.lock.json'), 'utf8'), oldPointer);
  assert.equal(await readFile(join(oldPath, 'SKILL.md'), 'utf8'), `official ${first}\n`);
  official = remote(second, { offline: true });
  await assert.rejects(manager.update(second), /network unavailable/);
  assert.equal(await resolveShowMeFolder(entry), oldPath);
});

test('拒绝不安全的归档路径和已经变化的提交', async (t) => {
  const commit = 'c'.repeat(40);
  const { entry } = await fixture(t, 'local original');
  const invalid = remote(commit, { invalidPath: true });
  await assert.rejects(showMeUpdates(entry, invalid.fetcher).update(commit), /无效路径/);
  await assert.rejects(showMeUpdates(entry, remote(commit).fetcher).update('d'.repeat(40)), /上游提交已变化/);
  assert.equal(await readFile(join(entry, 'source', 'SKILL.md'), 'utf8'), 'local original');
  await assert.rejects(readFile(join(entry, 'source.lock.json')), { code: 'ENOENT' });
});

test('检查之后上游提交变化时不使用缓存切换', async (t) => {
  const first = '1'.repeat(40);
  let official = remote(first);
  const { entry } = await fixture(t, 'local original');
  const manager = showMeUpdates(entry, (...args) => official.fetcher(...args));
  await manager.check();
  official = remote('2'.repeat(40));
  await assert.rejects(manager.update(first), /上游提交已变化/);
  assert.equal(await readFile(join(entry, 'source', 'SKILL.md'), 'utf8'), 'local original');
  await assert.rejects(readFile(join(entry, 'source.lock.json')), { code: 'ENOENT' });
});

test('同提交的已有目录被修改时不会覆盖或启用', async (t) => {
  const commit = 'e'.repeat(40);
  const official = remote(commit);
  const { entry } = await fixture(t, 'local original');
  const old = join(entry, '.installed', commit);
  await mkdir(old, { recursive: true });
  await writeFile(join(old, 'SKILL.md'), 'personal modification');
  await assert.rejects(showMeUpdates(entry, official.fetcher).update(commit), /已存在且内容不同/);
  assert.equal(await readFile(join(old, 'SKILL.md'), 'utf8'), 'personal modification');
  await assert.rejects(readFile(join(entry, 'source.lock.json')), { code: 'ENOENT' });
});
