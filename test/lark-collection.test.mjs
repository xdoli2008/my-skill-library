import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { createLarkCollection, directoryDigest } from '../app/lark-collection.mjs';
import { migrateLark } from '../app/lark-migration.mjs';

function skill(id, options = {}) {
  return '---\nname: ' + id + '\nversion: 1.0.0\ndescription: "测试 ' + id + '"\nmetadata:\n'
    + '  requires:\n    bins: ["lark-cli"]\n'
    + (options.requires ? '    skills: [' + options.requires.map((item) => '"' + item + '"').join(', ') + ']\n' : '')
    + '---\n\n# ' + id + '\n' + (options.body ?? '初始版本\n');
}

async function writeSkill(root, id, options = {}) {
  const folder = join(root, id);
  await mkdir(join(folder, 'references'), { recursive: true });
  await writeFile(join(folder, 'SKILL.md'), skill(id, options));
  await writeFile(join(folder, 'references', 'help.md'), options.reference ?? '参考内容\n');
}

function fakeGithub(files, options = {}) {
  const commit = options.commit ?? 'a'.repeat(40);
  const tag = options.tag ?? 'v1.0.2';
  const treeId = 'b'.repeat(40);
  const tree = [];
  const archive = {};
  for (const [path, text] of Object.entries(files)) {
    const bytes = Buffer.from(text);
    const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    tree.push({ path, type: 'blob', mode: '100644', size: bytes.length, sha });
    archive['cli-' + commit + '/' + path] = strToU8(options.tamper === path ? text + 'altered' : text);
  }
  const zip = zipSync(archive);
  return {
    commit,
    fetcher: async (url) => {
      if (url.endsWith('/releases/latest')) return Response.json({ tag_name: tag, published_at: '2026-01-01T00:00:00Z', draft: false, prerelease: false });
      if (url.endsWith('/git/ref/tags/' + tag)) return Response.json({ object: { type: 'commit', sha: commit } });
      if (url.endsWith('/git/commits/' + commit)) return Response.json({ tree: { sha: treeId } });
      if (url.includes('/git/trees/' + treeId)) return Response.json({ tree, truncated: false });
      if (url.endsWith('/zip/' + commit)) return new Response(zip);
      throw new Error('意外请求：' + url);
    },
  };
}

async function fixture(t, fetcher) {
  const root = await mkdtemp(join(tmpdir(), 'skill-library-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const library = join(root, 'library');
  const source = join(root, 'source');
  const projectA = join(root, 'project-a');
  const projectB = join(root, 'project-b');
  await mkdir(join(library, 'collections', 'lark'), { recursive: true });
  await mkdir(source);
  await mkdir(projectA);
  await mkdir(projectB);
  await writeSkill(source, 'lark-shared');
  await writeSkill(source, 'lark-im', { body: '请先读 ../lark-shared/SKILL.md\n' });
  await writeSkill(source, 'lark-doc', { requires: ['lark-shared'], body: '画板参见 ../lark-whiteboard/SKILL.md\n' });
  await writeSkill(source, 'lark-base');
  await writeSkill(source, 'lark-whiteboard');
  const manager = createLarkCollection(library, fetcher);
  await manager.importLocal(source);
  return { root, library, source, projectA, projectB, manager };
}

async function install(manager, project, selected) {
  const preview = await manager.plan(project, selected);
  assert.deepEqual(preview.conflicts, []);
  await manager.apply(project, selected, preview.token);
  return preview;
}

test('按项目多选安装完整目录，自动添加共享依赖，提示可选关联', async (t) => {
  const { manager, projectA, projectB } = await fixture(t);
  const preview = await install(manager, projectA, ['lark-im', 'lark-doc']);
  assert.deepEqual(preview.installed, ['lark-doc', 'lark-im', 'lark-shared']);
  assert.deepEqual(preview.addedDependencies.map((item) => item.id), ['lark-shared']);
  assert.ok(preview.optional.includes('lark-whiteboard'));
  assert.equal(await readFile(join(projectA, '.agents', 'skills', 'lark-im', 'references', 'help.md'), 'utf8'), '参考内容\n');
  assert.deepEqual((await readdir(join(projectA, '.agents', 'skills'))).sort(), ['.lark-library.json', 'lark-doc', 'lark-im', 'lark-shared']);
  assert.deepEqual(await readdir(projectB), []);
  assert.equal((await manager.projects())[0].status, 'current');
});

test('禁止覆盖项目改动和未登记的同名技能，旧预览不能使用', async (t) => {
  const { manager, projectA, projectB } = await fixture(t);
  await install(manager, projectA, ['lark-im']);
  const file = join(projectA, '.agents', 'skills', 'lark-im', 'SKILL.md');
  await writeFile(file, '用户自己的内容');
  const preview = await manager.plan(projectA, ['lark-im', 'lark-doc']);
  assert.match(preview.conflicts.join(), /lark-im.*已在项目中修改/);
  await assert.rejects(manager.apply(projectA, preview.selected, preview.token), /已在项目中修改/);
  assert.equal(await readFile(file, 'utf8'), '用户自己的内容');

  await mkdir(join(projectB, '.agents', 'skills', 'lark-im'), { recursive: true });
  const collision = await manager.plan(projectB, ['lark-im']);
  assert.match(collision.conflicts.join(), /不由技能库管理/);
  const original = await manager.plan(projectB, ['lark-doc']);
  await writeFile(join(projectB, '.agents', 'skills', 'lark-im', 'SKILL.md'), '其他技能');
  await assert.rejects(manager.apply(projectB, ['lark-doc', 'lark-im'], original.token), /重新预览/);
});

test('官方文件校验后启用，批量升级保留各项目选择并可回退', async (t) => {
  const files = {
    'skills/lark-shared/SKILL.md': skill('lark-shared', { body: '官方共享\n' }),
    'skills/lark-im/SKILL.md': skill('lark-im', { body: '官方消息\n' }),
    'skills/lark-base/SKILL.md': skill('lark-base', { body: '官方多维表\n' }),
  };
  const remote = fakeGithub(files);
  const { manager, projectA, projectB } = await fixture(t, remote.fetcher);
  await install(manager, projectA, ['lark-im']);
  await install(manager, projectB, ['lark-base']);
  const oldIm = await directoryDigest(join(projectA, '.agents', 'skills', 'lark-im'));
  const release = await manager.checkRelease();
  assert.equal(release.latest.commit, remote.commit);
  assert.equal(release.state, 'unknown');
  const update = await manager.updateRelease(remote.commit);
  assert.ok(update.retained.includes('lark-doc'));
  assert.ok((await manager.active()).skills.some((item) => item.id === 'lark-doc'));
  const projects = await manager.projects();
  assert.deepEqual(projects.map((item) => item.status), ['available', 'available']);
  const results = await manager.upgradeProjects([projectA, projectB]);
  assert.deepEqual(results.map((item) => item.status), ['updated', 'updated']);
  assert.deepEqual((await readdir(join(projectA, '.agents', 'skills'))).sort(), ['.lark-library.json', 'lark-im', 'lark-shared']);
  assert.deepEqual((await readdir(join(projectB, '.agents', 'skills'))).sort(), ['.lark-library.json', 'lark-base', 'lark-shared']);
  assert.match(await readFile(join(projectA, '.agents', 'skills', 'lark-im', 'SKILL.md'), 'utf8'), /官方消息/);
  await manager.rollback(projectA);
  assert.equal(await directoryDigest(join(projectA, '.agents', 'skills', 'lark-im')), oldIm);
  assert.match(await readFile(join(projectB, '.agents', 'skills', 'lark-base', 'SKILL.md'), 'utf8'), /官方多维表/);
});

test('官方校验失败不切换版本', async (t) => {
  const path = 'skills/lark-shared/SKILL.md';
  const remote = fakeGithub({ [path]: skill('lark-shared') }, { tamper: path });
  const { manager } = await fixture(t, remote.fetcher);
  const before = await manager.active();
  await assert.rejects(manager.updateRelease(remote.commit), /校验失败|长度不符/);
  assert.equal((await manager.active()).id, before.id);
});

test('官方版本倒退或标签改指时不自动切换', async (t) => {
  const files = { 'skills/lark-shared/SKILL.md': skill('lark-shared'), 'skills/lark-im/SKILL.md': skill('lark-im') };
  let remote = fakeGithub(files);
  const { manager } = await fixture(t, (...args) => remote.fetcher(...args));
  await manager.updateRelease(remote.commit);
  const snapshot = (await manager.active()).id;
  remote = fakeGithub(files, { tag: 'v1.0.1', commit: 'c'.repeat(40) });
  assert.equal((await manager.checkRelease()).state, 'ahead');
  await assert.rejects(manager.updateRelease(remote.commit), /低于当前版本/);
  remote = fakeGithub(files, { tag: 'v1.0.2', commit: 'd'.repeat(40) });
  assert.equal((await manager.checkRelease()).state, 'tag-changed');
  await assert.rejects(manager.updateRelease(remote.commit), /标签指向了不同提交/);
  assert.equal((await manager.active()).id, snapshot);
});

test('批量升级遇到新必要依赖时暂停该项目，预览后可安装', async (t) => {
  const remote = fakeGithub({
    'skills/lark-shared/SKILL.md': skill('lark-shared'),
    'skills/lark-im/SKILL.md': skill('lark-im', { requires: ['lark-base'], body: '增加必要依赖\n' }),
    'skills/lark-base/SKILL.md': skill('lark-base'),
  });
  const { manager, projectA } = await fixture(t, remote.fetcher);
  await install(manager, projectA, ['lark-im']);
  await manager.updateRelease(remote.commit);
  const [result] = await manager.upgradeProjects([projectA]);
  assert.equal(result.status, 'failed');
  assert.match(result.error, /补装依赖.*lark-base/);
  const preview = await manager.plan(projectA, ['lark-im']);
  assert.ok(preview.addedDependencies.some((item) => item.id === 'lark-base'));
  await manager.apply(projectA, ['lark-im'], preview.token);
  assert.match(await readFile(join(projectA, '.agents', 'skills', 'lark-im', 'SKILL.md'), 'utf8'), /增加必要依赖/);
});

test('编辑项目技能只移除不再选择的目录，可回退且保留项目其他内容', async (t) => {
  const { manager, projectA } = await fixture(t);
  await install(manager, projectA, ['lark-im', 'lark-doc']);
  await writeFile(join(projectA, 'keep.txt'), '项目文件');
  const preview = await manager.plan(projectA, ['lark-doc']);
  assert.equal(preview.operations.find((item) => item.id === 'lark-im').action, 'remove');
  assert.ok(preview.installed.includes('lark-shared'));
  await manager.apply(projectA, ['lark-doc'], preview.token);
  assert.deepEqual((await readdir(join(projectA, '.agents', 'skills'))).sort(), ['.lark-library.json', 'lark-doc', 'lark-shared']);
  await manager.rollback(projectA);
  assert.deepEqual((await readdir(join(projectA, '.agents', 'skills'))).sort(), ['.lark-library.json', 'lark-doc', 'lark-im', 'lark-shared']);
  assert.equal(await readFile(join(projectA, 'keep.txt'), 'utf8'), '项目文件');
});

test('移除项目登记不会删除项目技能', async (t) => {
  const { manager, projectA } = await fixture(t);
  await install(manager, projectA, ['lark-im']);
  await manager.forgetProject(projectA);
  assert.deepEqual(await manager.projects(), []);
  assert.match(await readFile(join(projectA, '.agents', 'skills', 'lark-im', 'SKILL.md'), 'utf8'), /lark-im/);
});

test('译文与原文指纹关联，原文变化时标记过期且不影响原始文件', async (t) => {
  const { manager, library } = await fixture(t);
  const source = await manager.document('lark-im');
  const digest = createHash('sha256').update(source.text).digest('hex');
  const translations = join(library, 'collections', 'lark', 'translations', 'zh-CN');
  await mkdir(join(translations, 'lark-im'), { recursive: true });
  await writeFile(join(translations, 'lark-im', 'SKILL.md'), '# 中文译文\n');
  await writeFile(join(translations, 'index.json'), JSON.stringify({ 'lark-im/SKILL.md': digest }));
  const translated = await manager.document('lark-im');
  assert.equal(translated.translation.stale, false);
  assert.equal(translated.translation.text, '# 中文译文\n');
  assert.equal(translated.text, source.text);
  await writeFile(join(translations, 'index.json'), JSON.stringify({ 'lark-im/SKILL.md': '0'.repeat(64) }));
  assert.equal((await manager.document('lark-im')).translation.stale, true);
  await assert.rejects(manager.document('lark-im', '../lark-doc/SKILL.md'), /不在该技能目录/);
});

test('批量升级分别处理项目：有用户修改的跳过，其他项目照常升级', async (t) => {
  const remote = fakeGithub({
    'skills/lark-shared/SKILL.md': skill('lark-shared', { body: '新共享规则\n' }),
    'skills/lark-im/SKILL.md': skill('lark-im', { body: '新消息技能\n' }),
    'skills/lark-base/SKILL.md': skill('lark-base', { body: '新多维表技能\n' }),
  });
  const { manager, projectA, projectB } = await fixture(t, remote.fetcher);
  await install(manager, projectA, ['lark-im']);
  await install(manager, projectB, ['lark-base']);
  const modified = join(projectA, '.agents', 'skills', 'lark-im', 'SKILL.md');
  await writeFile(modified, '我修改的内容');
  await manager.updateRelease(remote.commit);
  const results = await manager.upgradeProjects([projectA, projectB]);
  assert.equal(results[0].status, 'failed');
  assert.match(results[0].error, /已在项目中修改/);
  assert.equal(results[1].status, 'updated');
  assert.equal(await readFile(modified, 'utf8'), '我修改的内容');
  assert.match(await readFile(join(projectB, '.agents', 'skills', 'lark-base', 'SKILL.md'), 'utf8'), /新多维表技能/);
});

test('迁移前校验快照，成功后全局目录为空且原件保存在发现范围之外', async (t) => {
  const { manager, source, root } = await fixture(t);
  const archive = join(root, 'archive');
  const expected = await manager.active();
  const result = await migrateLark(manager, source, archive);
  assert.equal(result.skills, expected.skills.length);
  assert.deepEqual(await readdir(source), []);
  for (const item of expected.skills) {
    assert.equal(await directoryDigest(join(result.backup, item.id)), item.digest);
  }
  assert.equal((await manager.active()).id, expected.id);
});

test('全局目录与快照不一致时不迁移或覆盖', async (t) => {
  const { manager, source, root } = await fixture(t);
  await writeFile(join(source, 'lark-im', 'references', 'help.md'), '用户的新修改');
  await assert.rejects(migrateLark(manager, source, join(root, 'archive')), /不一致/);
  assert.equal(await readFile(join(source, 'lark-im', 'references', 'help.md'), 'utf8'), '用户的新修改');
  assert.equal((await readdir(source)).length, 5);
});

test('重新出现的已核验技能可单独迁出，保留已有完整快照', async (t) => {
  const { manager, source, root } = await fixture(t);
  const snapshot = await manager.active();
  const aside = join(root, 'aside');
  await mkdir(aside);
  for (const id of ['lark-doc', 'lark-base', 'lark-whiteboard']) await rename(join(source, id), join(aside, id));
  const result = await migrateLark(manager, source, join(root, 'archive'));
  assert.equal(result.skills, 2);
  assert.deepEqual(await readdir(source), []);
  assert.equal((await manager.active()).skills.length, snapshot.skills.length);
});

test('没有本地快照的新技能库可安装官方版本', async (t) => {
  const remote = fakeGithub({
    'skills/lark-shared/SKILL.md': skill('lark-shared'),
    'skills/lark-im/SKILL.md': skill('lark-im'),
  });
  const root = await mkdtemp(join(tmpdir(), 'skill-library-empty-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'collections', 'lark'), { recursive: true });
  const manager = createLarkCollection(root, remote.fetcher);
  assert.equal((await manager.checkRelease()).state, 'missing');
  await manager.updateRelease(remote.commit);
  assert.deepEqual((await manager.active()).skills.map((item) => item.id), ['lark-im', 'lark-shared']);
  assert.equal((await manager.checkRelease()).state, 'current');
});
