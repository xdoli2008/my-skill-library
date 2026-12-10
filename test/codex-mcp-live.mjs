// Optional live test: briefly trusts a newly created temporary project and removes the rule afterward.
import { mkdtemp, mkdir, open, readFile, realpath, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, join, relative, sep } from 'node:path';
import { parse } from 'smol-toml';
import { createProjectControls } from '../app/project-controls.mjs';
import { withCodexServer } from '../app/codex-bridge.mjs';

const tempRoot = await realpath(tmpdir());
const project = await mkdtemp(join(tempRoot, 'codex-mcp-test-'));
const config = join(homedir(), '.codex', 'config.toml');
const original = await readFile(config);
const entry = project.toLowerCase();
if (entry.includes("'")) throw new Error('临时路径不适合 TOML 字面字符串。');
const prefix = original.length && original.at(-1) !== 10 ? '\n' : '';
const marker = '# temporary skill-library MCP test';
const block = Buffer.from(prefix + marker + '\n[projects.\'' + entry + '\']\ntrust_level = "trusted"\n');
parse(Buffer.concat([original, block]).toString('utf8').replace(/^\uFEFF/, ''));
let appended = false;
let restored = false;
try {
  await mkdir(join(project, '.codex'));
  const local = join(project, '.codex', 'config.toml');
  await writeFile(local, '# temporary test\n[mcp_servers.skill_library_probe]\ncommand = "node"\nargs = ["--version"]\nenabled = true\n', { flag: 'wx' });
  if (!(await readFile(config)).equals(original)) throw new Error('Codex 配置在测试前发生变化。');
  const handle = await open(config, 'a');
  try { await handle.write(block); } finally { await handle.close(); }
  appended = true;
  const controls = createProjectControls();
  const first = await controls.inspect(project);
  const probe = first.mcps.find((item) => item.name === 'skill_library_probe');
  if (!first.projectTrusted || !probe?.canToggle || !probe.enabled) throw new Error('临时项目未被 Codex 识别为可信或 MCP 不可用。');
  const disabled = await controls.toggleMcp(project, 'skill_library_probe', false);
  const enabled = await controls.toggleMcp(project, 'skill_library_probe', true);
  const final = await readFile(local, 'utf8');
  if (disabled.mcps.find((item) => item.name === 'skill_library_probe')?.enabled !== false
    || enabled.mcps.find((item) => item.name === 'skill_library_probe')?.enabled !== true
    || !final.includes('command = "node"')) throw new Error('MCP 实际开关验证失败。');
  console.log('真实 Codex 可信项目：MCP 关闭、重新开启和原有连接配置保留均通过。');
  await unlink(local);
  await rmdir(join(project, '.codex'));
  const inherited = await controls.inspect(project);
  const candidate = inherited.mcps.find((item) => item.name === 'pencil' && item.canToggle)
    ?? inherited.mcps.find((item) => item.canToggle && item.enabled !== null);
  if (candidate) {
    const globalState = () => withCodexServer(process.cwd(), async (call) => {
      const response = await call('config/read', { cwd: process.cwd(), includeLayers: false });
      return response.config?.mcp_servers?.[candidate.name]?.enabled !== false;
    });
    const beforeGlobal = await globalState();
    const changed = await controls.toggleMcp(project, candidate.name, !candidate.enabled);
    const reverted = await controls.toggleMcp(project, candidate.name, candidate.enabled);
    if (changed.mcps.find((item) => item.name === candidate.name)?.enabled !== !candidate.enabled
      || reverted.mcps.find((item) => item.name === candidate.name)?.enabled !== candidate.enabled
      || await globalState() !== beforeGlobal) throw new Error('用户级 MCP 的项目开关验证失败。');
    console.log('真实 Codex：可信项目首次创建 MCP 开关通过，用户级 MCP 状态保持不变。');
  } else console.log('未发现可用于隔离测试的用户级普通 MCP；首次创建场景仅执行了单元测试。');
} finally {
  if (appended) {
    const current = await readFile(config);
    const expected = Buffer.concat([original, block]);
    if (!current.equals(expected)) {
      throw new Error('Codex 用户配置在测试期间被其他程序修改；未自动截断。请检查临时测试项目的信任记录：' + project);
    }
    const handle = await open(config, 'r+');
    try { await handle.truncate(original.length); } finally { await handle.close(); }
    restored = true;
  } else restored = true;
  const suffix = relative(tempRoot, await realpath(project));
  if (restored && suffix && !suffix.startsWith('..' + sep) && !suffix.includes(sep)
    && basename(project).startsWith('codex-mcp-test-')) await rm(project, { recursive: true });
}
