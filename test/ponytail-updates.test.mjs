import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { resolvePonytailFolder, installedPonytail, ponytailUpdates } from '../app/github-skill-updates.mjs';

const repository = 'DietrichGebert/ponytail';
const skillPath = 'skills/ponytail';

function remote(tag, commit, options = {}) {
  const version = tag.slice(1);
  const files = { 'SKILL.md': `---\nname: ponytail\nlicense: MIT\n---\n\n# Ponytail\n\nofficial ${commit}\n` };
  const prefix = `ponytail-${commit}/${skillPath}/`;
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([name, value]) => [prefix + name, strToU8(value)])));
  const createdAt = '2026-10-29T03:04:54Z';
  return {
    files,
    fetcher: async (url) => {
      if (url.endsWith('/releases.atom')) {
        return new Response(`<feed><entry><id>tag:github.com,2008:Repository/1266797999/${tag}</id><updated>${createdAt}</updated>`
          + `<link rel="alternate" href="https://github.com/${repository}/releases/tag/${tag}"/></entry></feed>`);
      }
      if (url.endsWith(`/commits/${tag}.atom`)) {
        return new Response(`<feed><entry><id>tag:github.com,2008:Grit::Commit/${commit}</id><updated>${createdAt}</updated></entry></feed>`);
      }
      if (url.endsWith(`/zip/${commit}`)) return new Response(zip);
      if (url.endsWith(`/${commit}/package.json`)) {
        return new Response(JSON.stringify({ name: '@dietrichgebert/ponytail', version: options.packageVersion ?? version }));
      }
      if (url.includes(`/${commit}/${skillPath}/SKILL.md`)) return new Response(files['SKILL.md']);
      throw new Error('意外请求：' + url);
    },
  };
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'ponytail-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const entry = join(root, 'ponytail');
  await mkdir(join(entry, 'source'), { recursive: true });
  await mkdir(join(entry, 'examples'));
  await mkdir(join(entry, 'translations', 'zh-CN'), { recursive: true });
  await writeFile(join(entry, 'source', 'SKILL.md'), '---\nname: ponytail\nlicense: MIT\n---\n\n# Ponytail\n\n本机正在用的版本\n');
  await writeFile(join(entry, 'GUIDE.md'), 'personal guide');
  await writeFile(join(entry, 'examples', 'case.md'), 'personal case');
  await writeFile(join(entry, 'translations', 'zh-CN', 'SKILL.md'), '中文译文');
  return { entry };
}

test('按发布标签核对固定提交并启用官方包', async (t) => {
  const commit = 'e'.repeat(40);
  const tag = 'v5.3.4';
  const official = remote(tag, commit);
  const { entry } = await fixture(t);
  const manager = ponytailUpdates(entry, (...args) => official.fetcher(...args));
  const before = await manager.check();
  assert.equal(before.kind, 'tag');
  assert.equal(before.state, 'modified');
  assert.equal(before.latest.version, commit);
  assert.equal(before.latest.packageVersion, tag);
  assert.equal(before.latest.releaseUrl, `https://github.com/${repository}/releases/tag/${tag}`);

  const after = await manager.update(commit);
  assert.equal(after.state, 'current');
  assert.equal(after.localVersion, commit);
  assert.equal(after.packageVersion, tag);
  const folder = await resolvePonytailFolder(entry);
  assert.equal(folder, join(entry, '.installed', commit));
  assert.equal(await readFile(join(folder, 'SKILL.md'), 'utf8'), official.files['SKILL.md']);
  assert.equal(JSON.parse(await readFile(join(entry, 'source.lock.json'), 'utf8')).tag, tag);
  assert.equal(await readFile(join(entry, 'source', 'SKILL.md'), 'utf8'), '---\nname: ponytail\nlicense: MIT\n---\n\n# Ponytail\n\n本机正在用的版本\n');
  assert.equal(await readFile(join(entry, 'GUIDE.md'), 'utf8'), 'personal guide');
  assert.equal(await readFile(join(entry, 'translations', 'zh-CN', 'SKILL.md'), 'utf8'), '中文译文');
});

test('主文档没有版本字段时按已核验的发布标签显示版本', async (t) => {
  const commit = 'f'.repeat(40);
  const tag = 'v5.3.4';
  const official = remote(tag, commit);
  const { entry } = await fixture(t);
  await writeFile(join(entry, 'source', 'SKILL.md'), official.files['SKILL.md']);
  const bytes = await readFile(join(entry, 'source', 'SKILL.md'));
  const files = { 'SKILL.md': createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') };
  await writeFile(join(entry, 'source.verified.json'), JSON.stringify({
    repository: `https://github.com/${repository}`, directory: skillPath, commit, tag, files,
  }));
  const verified = await installedPonytail(entry);
  assert.equal(verified.localVersion, commit);
  assert.equal(verified.packageVersion, tag);
});

test('主文档声明的版本与记录的发布标签冲突时不显示发布版本', async (t) => {
  const commit = '9'.repeat(40);
  const official = remote('v5.3.4', commit);
  const { entry } = await fixture(t);
  const text = `---\nname: ponytail\nmetadata:\n  version: "5.3.2"\n---\n\n# Ponytail\n`;
  await writeFile(join(entry, 'source', 'SKILL.md'), text);
  const bytes = await readFile(join(entry, 'source', 'SKILL.md'));
  const files = { 'SKILL.md': createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') };
  await writeFile(join(entry, 'source.verified.json'), JSON.stringify({
    repository: `https://github.com/${repository}`, directory: skillPath, commit, tag: 'v5.3.4', files,
  }));
  const verified = await installedPonytail(entry);
  assert.equal(verified.localVersion, commit);
  assert.equal(verified.packageVersion, undefined);
  assert.equal(official.files['SKILL.md'].includes('official'), true);
});

test('发布标签与归档中的包版本不一致时拒绝启用', async (t) => {
  const commit = '7'.repeat(40);
  const official = remote('v5.3.4', commit, { packageVersion: '5.3.5' });
  const { entry } = await fixture(t);
  const manager = ponytailUpdates(entry, (...args) => official.fetcher(...args));
  await assert.rejects(manager.check(), /发布标签 v5\.3\.4 与固定提交中的版本不一致/);
  await assert.rejects(manager.update(commit), /版本不一致/);
  assert.equal(await resolvePonytailFolder(entry), join(entry, 'source'));
});