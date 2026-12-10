import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse as parseToml } from 'smol-toml';
import { createProjectControls, editMcpEnabled } from '../app/project-controls.mjs';

async function fixture(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'project-switches-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const projects = [join(root, 'first'), join(root, 'second')];
  const states = new Map();
  for (const project of projects) {
    const skills = [];
    for (const name of ['lark-shared', 'lark-doc']) {
      const folder = join(project, '.agents', 'skills', name);
      await mkdir(folder, { recursive: true });
      const path = join(folder, 'SKILL.md');
      await writeFile(path, '---\nname: ' + name + '\ndescription: 测试\n---\n');
      skills.push({ name, path, scope: 'repo', enabled: true, description: '测试' });
    }
    await mkdir(join(project, '.codex'));
    await writeFile(join(project, '.codex', 'config.toml'),
      '# Keep this comment\n[mcp_servers.design]\ncommand = "node"\nenabled = true # current\n');
    states.set(project, skills);
  }
  const bridge = async (project, action) => action(async (method, params) => {
    if (method === 'skills/list') return { data: [{ cwd: project, skills: states.get(project), errors: [] }] };
    if (method === 'config/read') {
      let local;
      try { local = parseToml(await readFile(join(project, '.codex', 'config.toml'), 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const mcp = { command: 'node', enabled: true, ...local?.mcp_servers?.design };
      if (options.ignoreMcpChange) mcp.enabled = true;
      return { config: { projects: { [project]: { trust_level: options.untrusted ? 'untrusted' : 'trusted' } },
        mcp_servers: { design: { ...mcp, env: { PRIVATE: 'sensitive-test-value' } } } }, origins: {
        'mcp_servers.design.command': { name: { type: 'project' } },
      }, layers: local ? [{ name: { type: 'project', dotCodexFolder: join(project, '.codex') },
        disabledReason: options.untrusted ? 'untrusted' : null }] : [] };
    }
    if (method === 'skills/config/write') {
      const target = states.get(project).find((item) => item.path === params.path);
      target.enabled = params.enabled;
      return {};
    }
    throw new Error('unexpected method');
  });
  return { root, projects, states, controls: createProjectControls(bridge) };
}

test('项目技能开关只改变指定项目的精确路径，保留技能文件', async (t) => {
  const { projects, controls } = await fixture(t);
  const [first, second] = projects;
  const path = join(first, '.agents', 'skills', 'lark-doc', 'SKILL.md');
  const before = await readFile(path, 'utf8');
  assert.doesNotMatch(JSON.stringify(await controls.inspect(first)), /sensitive-test-value/);
  await controls.toggleSkill(first, path, false);
  assert.equal((await controls.inspect(first)).skills.find((item) => item.name === 'lark-doc').enabled, false);
  assert.equal((await controls.inspect(second)).skills.find((item) => item.name === 'lark-doc').enabled, true);
  assert.equal(await readFile(path, 'utf8'), before);
  await controls.toggleSkill(first, path, true);
  assert.equal((await controls.inspect(first)).skills.find((item) => item.name === 'lark-doc').enabled, true);
});

test('关闭项目技能时提示其他作用域仍启用的同名技能', async (t) => {
  const { projects, controls, states } = await fixture(t);
  const project = projects[0];
  const path = join(project, '.agents', 'skills', 'lark-doc', 'SKILL.md');
  const sharedPath = join(projects[1], '.agents', 'skills', 'lark-doc', 'SKILL.md');
  states.get(project).push({ name: 'lark-doc', path: sharedPath, scope: 'user', enabled: true, description: '其他作用域' });
  const result = await controls.toggleSkill(project, path, false);
  assert.deepEqual(result.duplicateVisible, [sharedPath]);
  assert.equal(states.get(project).find((item) => item.path === sharedPath).enabled, true);
});

test('必要依赖被使用时不可关闭，依赖关闭时不能启用技能', async (t) => {
  const { projects, controls } = await fixture(t);
  const [project] = projects;
  const shared = join(project, '.agents', 'skills', 'lark-shared', 'SKILL.md');
  const doc = join(project, '.agents', 'skills', 'lark-doc', 'SKILL.md');
  await assert.rejects(controls.toggleSkill(project, shared, false), /仍被 lark-doc 依赖/);
  await controls.toggleSkill(project, doc, false);
  await controls.toggleSkill(project, shared, false);
  await assert.rejects(controls.toggleSkill(project, doc, true), /先安装或启用依赖 lark-shared/);
  await controls.toggleSkill(project, shared, true);
  await controls.toggleSkill(project, doc, true);
});

test('可信项目的 MCP 开关只调整 enabled 并保留其他配置', async (t) => {
  const { projects, controls } = await fixture(t);
  const [project, other] = projects;
  const file = join(project, '.codex', 'config.toml');
  const otherBefore = await readFile(join(other, '.codex', 'config.toml'), 'utf8');
  await controls.toggleMcp(project, 'design', false);
  const output = await readFile(file, 'utf8');
  assert.match(output, /# Keep this comment/);
  assert.match(output, /command = "node"/);
  assert.match(output, /enabled = false # current/);
  assert.equal(await readFile(join(other, '.codex', 'config.toml'), 'utf8'), otherBefore);
  await controls.toggleMcp(project, 'design', true);
  assert.match(await readFile(file, 'utf8'), /enabled = true # current/);
});

test('未信任项目和未生效的 MCP 开关都不会留下更改', async (t) => {
  const untrusted = await fixture(t, { untrusted: true });
  const file = join(untrusted.projects[0], '.codex', 'config.toml');
  const original = await readFile(file, 'utf8');
  await assert.rejects(untrusted.controls.toggleMcp(untrusted.projects[0], 'design', false), /尚未被 Codex 信任/);
  assert.equal(await readFile(file, 'utf8'), original);
  const ineffective = await fixture(t, { ignoreMcpChange: true });
  const secondFile = join(ineffective.projects[0], '.codex', 'config.toml');
  const secondBefore = await readFile(secondFile, 'utf8');
  await assert.rejects(ineffective.controls.toggleMcp(ineffective.projects[0], 'design', false), /Codex 未应用/);
  assert.equal(await readFile(secondFile, 'utf8'), secondBefore);
});

test('可信项目没有本地配置时可创建 MCP 项目开关', async (t) => {
  const { projects, controls } = await fixture(t);
  const project = projects[0];
  const folder = join(project, '.codex');
  await unlink(join(folder, 'config.toml'));
  await rmdir(folder);
  const before = await controls.inspect(project);
  assert.equal(before.projectConfig, false);
  assert.equal(before.mcps.find((item) => item.name === 'design').canToggle, true);
  await controls.toggleMcp(project, 'design', false);
  assert.equal(parseToml(await readFile(join(folder, 'config.toml'), 'utf8')).mcp_servers.design.enabled, false);
});

test('新建的 MCP 项目配置未生效时会自动移除', async (t) => {
  const { projects, controls } = await fixture(t, { ignoreMcpChange: true });
  const project = projects[0];
  const folder = join(project, '.codex');
  await unlink(join(folder, 'config.toml'));
  await rmdir(folder);
  await assert.rejects(controls.toggleMcp(project, 'design', false), /Codex 未应用/);
  await assert.rejects(readFile(join(folder, 'config.toml'), 'utf8'), { code: 'ENOENT' });
});

test('不支持的 TOML 格式和缺少项目配置时明确失败', async (t) => {
  assert.throws(() => editMcpEnabled('[mcp_servers]\ndesign = {command = "node"}\n', 'design', false), /无法安全修改/);
  assert.throws(() => editMcpEnabled('[mcp_servers.design]\nenabled = "yes"\n', 'design', false), /无法安全修改/);
  const { projects, controls } = await fixture(t);
  await assert.rejects(controls.toggleSkill(projects[0], join(projects[1], '.agents', 'skills', 'lark-doc', 'SKILL.md'), false), /不属于当前项目/);
});
