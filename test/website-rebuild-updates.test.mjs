import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { resolveWebsiteRebuildFolder, installedWebsiteRebuild, websiteRebuildUpdates } from '../app/github-skill-updates.mjs';

const repository = 'boyang-hu/website-rebuild-skill';
const skillPath = 'skills/website-rebuild';
const docs = ['README.md', 'README.en.md', 'LICENSE'];

function remote(tag, commit, options = {}) {
  const version = tag.slice(1);
  const files = {
    'SKILL.md': `---\nname: website-rebuild\ndescription: 1:1 rebuild\nmetadata:\n  version: "${version}"\n---\n\nofficial ${commit}\n`,
    'references/scope.md': `scope ${commit}\n`,
    'README.md': 'site inventory\n',
    'README.en.md': 'site inventory en\n',
    'LICENSE': 'MIT\n',
  };
  const prefix = `website-rebuild-skill-${commit}/`;
  const archive = Object.fromEntries(Object.entries(files).map(([name, value]) => [
    docs.includes(name) ? prefix + name : `${prefix}${skillPath}/${name}`, strToU8(value),
  ]));
  const zip = zipSync(archive);
  const createdAt = '2026-11-22T11:50:17Z';
  const requests = [];
  return {
    files,
    requests,
    fetcher: async (url) => {
      requests.push(url);
      if (url.endsWith('/releases.atom')) {
        return new Response(`<feed><entry><id>tag:github.com,2008:Repository/1330468709/${tag}</id>`
          + `<updated>${createdAt}</updated><link rel="alternate" href="https://github.com/${repository}/releases/tag/${tag}"/>`
          + '</entry></feed>');
      }
      if (url.endsWith(`/commits/${tag}.atom`)) {
        return new Response(`<feed><entry><id>tag:github.com,2008:Grit::Commit/${commit}</id>`
          + `<updated>${createdAt}</updated></entry></feed>`);
      }
      if (url.endsWith(`/zip/${commit}`)) return new Response(zip);
      if (url.endsWith(`/${commit}/package.json`)) {
        return new Response(JSON.stringify({ name: 'website-rebuild-skill', version: options.packageVersion ?? version }));
      }
      const skillRaw = `/${commit}/${skillPath}/`;
      const name = url.includes(skillRaw) ? url.slice(url.indexOf(skillRaw) + skillRaw.length)
        : url.slice(url.lastIndexOf(`/${commit}/`) + commit.length + 2);
      if (Object.hasOwn(files, name)) return new Response(options.tamper === name ? 'tampered' : files[name]);
      throw new Error('意外请求：' + url);
    },
  };
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'website-rebuild-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const entry = join(root, 'website-rebuild');
  await mkdir(join(entry, 'source'), { recursive: true });
  await mkdir(join(entry, 'examples'));
  await mkdir(join(entry, 'demos'));
  await writeFile(join(entry, 'source', 'SKILL.md'), '---\nmetadata:\n  version: "0.3.25"\n---\n\nlocal original\n');
  await writeFile(join(entry, 'GUIDE.md'), 'personal guide');
  await writeFile(join(entry, 'examples', 'case.md'), 'personal case');
  await writeFile(join(entry, 'demos', 'case.jpg'), 'personal demo');
  return { entry };
}

test('按发布标签核对固定提交，并连同仓库根文档一起启用', async (t) => {
  const commit = 'a'.repeat(40);
  const tag = 'v0.3.27';
  const official = remote(tag, commit);
  const { entry } = await fixture(t);
  const manager = websiteRebuildUpdates(entry, (...args) => official.fetcher(...args));
  const before = await manager.check();
  assert.equal(before.kind, 'tag');
  assert.equal(before.state, 'modified');
  assert.equal(before.latest.packageVersion, tag);
  assert.equal(before.latest.releaseUrl, `https://github.com/${repository}/releases/tag/${tag}`);
  assert.equal(before.latest.version, commit);
  assert.equal(before.latest.files, undefined);
  assert.ok(official.requests.some((url) => url.endsWith('/releases.atom')));
  assert.ok(official.requests.some((url) => url.endsWith(`/commits/${tag}.atom`)));
  assert.ok(official.requests.some((url) => url.includes(`/${commit}/package.json`)));
  assert.ok(official.requests.some((url) => url.includes(`/${commit}/README.md`)));
  assert.ok(official.requests.some((url) => url.includes(`/${commit}/${skillPath}/references/scope.md`)));

  const after = await manager.update(commit);
  assert.equal(after.state, 'current');
  assert.equal(after.localVersion, commit);
  assert.equal(after.packageVersion, tag);
  const folder = await resolveWebsiteRebuildFolder(entry);
  assert.equal(folder, join(entry, '.installed', commit));
  assert.equal(await readFile(join(folder, 'references', 'scope.md'), 'utf8'), official.files['references/scope.md']);
  assert.equal(await readFile(join(folder, 'README.md'), 'utf8'), 'site inventory\n');
  assert.equal(await readFile(join(folder, 'LICENSE'), 'utf8'), 'MIT\n');
  assert.equal(JSON.parse(await readFile(join(entry, 'source.lock.json'), 'utf8')).tag, tag);
  assert.equal(await readFile(join(entry, 'source', 'SKILL.md'), 'utf8'), '---\nmetadata:\n  version: "0.3.25"\n---\n\nlocal original\n');
  assert.equal(await readFile(join(entry, 'GUIDE.md'), 'utf8'), 'personal guide');
  assert.equal(await readFile(join(entry, 'examples', 'case.md'), 'utf8'), 'personal case');
  assert.equal(await readFile(join(entry, 'demos', 'case.jpg'), 'utf8'), 'personal demo');
  assert.equal((await installedWebsiteRebuild(entry)).packageVersion, tag);
});

test('发布标签与固定提交里的包版本不一致时拒绝启用', async (t) => {
  const commit = 'b'.repeat(40);
  const official = remote('v0.3.27', commit, { packageVersion: '0.3.28' });
  const { entry } = await fixture(t);
  const manager = websiteRebuildUpdates(entry, (...args) => official.fetcher(...args));
  await assert.rejects(manager.check(), /发布标签 v0\.3\.27 与固定提交中的版本不一致/);
  await assert.rejects(manager.update(commit), /版本不一致/);
  await assert.rejects(readdir(join(entry, '.installed')), (error) => error.code === 'ENOENT');
});

test('官方原始文件被篡改时不启用新版本', async (t) => {
  const commit = 'c'.repeat(40);
  const official = remote('v0.3.27', commit, { tamper: 'references/scope.md' });
  const { entry } = await fixture(t);
  const manager = websiteRebuildUpdates(entry, (...args) => official.fetcher(...args));
  await assert.rejects(manager.update(commit), /与归档内容不一致/);
  assert.equal(await resolveWebsiteRebuildFolder(entry), join(entry, 'source'));
  assert.deepEqual(await readdir(entry).then((names) => names.includes('source.lock.json')), false);
});

test('本机已核验文件与发布标签一致时才显示版本', async (t) => {
  const commit = 'd'.repeat(40);
  const tag = 'v0.3.27';
  const official = remote(tag, commit);
  const { entry } = await fixture(t);
  const source = join(entry, 'source');
  await writeFile(join(source, 'SKILL.md'), official.files['SKILL.md']);
  await writeFile(join(source, 'README.md'), official.files['README.md']);
  const files = {};
  for (const name of ['README.md', 'SKILL.md']) {
    const bytes = await readFile(join(source, name));
    files[name] = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  }
  const reference = { repository: `https://github.com/${repository}`, directory: skillPath, commit, tag, files };
  await writeFile(join(entry, 'source.verified.json'), JSON.stringify(reference));
  const verified = await installedWebsiteRebuild(entry);
  assert.equal(verified.localVersion, commit);
  assert.equal(verified.packageVersion, tag);

  await writeFile(join(source, 'SKILL.md'), official.files['SKILL.md'].replace('0.3.27', '0.3.26'));
  const drifted = await installedWebsiteRebuild(entry);
  assert.equal(drifted.localVersion, null);
  assert.equal(drifted.packageVersion, undefined);
});

test('离线时检查失败并保留本机技能包', async (t) => {
  const { entry } = await fixture(t);
  const manager = websiteRebuildUpdates(entry, async () => { throw new Error('network unavailable'); });
  await assert.rejects(manager.check(), /network unavailable/);
  const local = await installedWebsiteRebuild(entry);
  assert.equal(local.installed, true);
  assert.equal(await readFile(join(entry, 'source', 'SKILL.md'), 'utf8').then((text) => text.includes('local original')), true);
});