import { execFile, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { instanceInfo } from './instance-info.mjs';

const execFileAsync = promisify(execFile);
const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
const chromiumBrowsers = new Set(['msedge.exe', 'chrome.exe', 'chromium.exe', 'brave.exe', 'vivaldi.exe', 'opera.exe']);

async function portFree(port) {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', (error) => {
      if (error.code === 'EADDRINUSE') resolvePort(false);
      else reject(new Error(`检查本机端口 ${port} 失败：${error.message}`));
    });
    server.listen(port, '127.0.0.1', () => server.close((error) => error ? reject(error) : resolvePort(true)));
  });
}

async function serviceIdentity(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    // 被其他程序占用、未启动或不是本服务时，继续检查端口状态。
    return null;
  }
}

function matches(actual, expected) {
  return actual?.application === expected.application && typeof actual.root === 'string'
    && samePath(actual.root, expected.root) && actual.signature === expected.signature;
}

export async function choosePort(identity, ports) {
  let available;
  const occupied = [];
  for (const port of ports) {
    if (await portFree(port)) {
      available ??= port;
      continue;
    }
    if (matches(await serviceIdentity(port), identity)) return { port, existing: true, occupied };
    occupied.push(port);
  }
  if (available !== undefined) return { port: available, existing: false, occupied };
  throw new Error(`本机端口 ${ports.join('、')} 已被占用，无法启动。请关闭占用程序或设置 PORT 后重试。`);
}

async function waitForService(child, port, identity) {
  let result;
  const finished = new Promise((resolveFinished) => {
    child.once('error', (error) => resolveFinished({ error }));
    child.once('exit', (code, signal) => resolveFinished({ code, signal }));
  });
  void finished.then((value) => { result = value; });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (result) throw new Error(`服务启动失败：${result.error?.message ?? `退出码 ${result.code ?? result.signal}`}。`);
    if (matches(await serviceIdentity(port), identity)) return { finished };
    await delay(250);
  }
  child.kill();
  throw new Error(`服务在 20 秒内未就绪（端口 ${port}）。请查看上方错误后重试。`);
}

export function parseCommandExecutable(command) {
  if (typeof command !== 'string') return null;
  const trimmed = command.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('"')) {
    const end = trimmed.indexOf('"', 1);
    return end > 1 ? trimmed.slice(1, end).trim() || null : null;
  }
  const match = /^(\S+\.exe)(?=\s|$)/i.exec(trimmed);
  return match ? match[1] : null;
}

export function isChromiumBrowser(executablePath) {
  if (typeof executablePath !== 'string' || !executablePath.trim()) return false;
  return chromiumBrowsers.has(basename(executablePath.replace(/\\/g, '/')).toLowerCase());
}

export function buildBrowserLaunch(url, command) {
  const executable = parseCommandExecutable(command);
  if (executable && isChromiumBrowser(executable)) {
    return { mode: 'chromium', executable, args: ['--new-window', '--start-maximized', url] };
  }
  return { mode: 'default', url };
}

async function detectWindowsHttpCommand() {
  const script = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "$progId = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoiceLatest\\ProgId').ProgId",
    "if (-not $progId) { $progId = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice').ProgId }",
    "if ($progId) { (Get-ItemProperty \"Registry::HKEY_CLASSES_ROOT\\$progId\\shell\\open\\command\").'(default)' }",
  ].join('; ');
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 5000 });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

function spawnDetached(executable, args) {
  return new Promise((resolveSpawn, rejectSpawn) => {
    const browser = spawn(executable, args, { detached: true, stdio: 'ignore' });
    browser.once('error', rejectSpawn);
    browser.once('spawn', () => {
      browser.unref();
      resolveSpawn();
    });
  });
}

async function openBrowser(url) {
  const launch = buildBrowserLaunch(url, await detectWindowsHttpCommand());
  if (launch.mode === 'chromium') {
    try {
      await spawnDetached(launch.executable, launch.args);
      return;
    } catch {
      // 若识别到的浏览器路径无法直接启动，则回退到系统默认方式。
    }
  }
  try {
    // URL 由本机地址和经过验证的端口生成，PowerShell 只负责以最大化方式打开用户的默认浏览器。
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; Start-Process -FilePath '${url}' -WindowStyle Maximized`],
      { windowsHide: true, timeout: 10000 });
  } catch (error) {
    throw new Error(`无法打开默认浏览器：${error.message}。请手动访问 ${url}`);
  }
}

async function main() {
  if (process.platform !== 'win32') throw new Error('双击启动脚本仅支持 Windows；其他系统请运行 npm start。');
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error(`需要 Node.js 22 或更新版本，当前为 ${process.versions.node}。`);
  const root = fileURLToPath(new URL('../', import.meta.url));
  for (const dependency of ['fflate', 'gpt-tokenizer/encoding/o200k_base', 'markdown-it', 'smol-toml', 'yaml']) {
    try { import.meta.resolve(dependency); }
    catch { throw new Error(`缺少依赖 ${dependency}。请在项目目录运行 npm install，然后重新双击。`); }
  }
  const configured = process.env.PORT;
  if (configured !== undefined && (!/^\d+$/.test(configured) || Number(configured) < 1 || Number(configured) > 65535)) {
    throw new Error(`PORT 的值无效：${configured}。请使用 1 到 65535 的端口。`);
  }
  const ports = configured === undefined ? Array.from({ length: 20 }, (_, index) => 4318 + index) : [Number(configured)];
  const identity = await instanceInfo(root);
  const selected = await choosePort(identity, ports);
  const url = `http://127.0.0.1:${selected.port}/`;
  if (selected.existing) {
    console.log(`已找到当前项目正在运行的服务：${url}`);
    await openBrowser(url);
    return;
  }
  if (selected.port !== ports[0]) console.log(`端口 ${ports[0]} 已被其他程序或旧版本占用，将使用端口 ${selected.port}。`);
  console.log('正在启动技能库，请稍候…');
  const child = spawn(process.execPath, [join(root, 'app', 'server.mjs')], {
    cwd: root, env: { ...process.env, PORT: String(selected.port) }, stdio: 'inherit', windowsHide: true,
  });
  const { finished } = await waitForService(child, selected.port, identity);
  console.log('服务已启动，关闭此窗口或按 Ctrl+C 可以停止服务。');
  try { await openBrowser(url); }
  catch (error) { console.error(error.message); }
  const result = await finished;
  if (result.error || (result.code !== 0 && result.signal !== 'SIGINT')) {
    throw new Error(`服务已停止：${result.error?.message ?? `退出码 ${result.code ?? result.signal}`}。`);
  }
}

let direct = false;
try { direct = Boolean(process.argv[1]) && samePath(realpathSync(process.argv[1]), realpathSync(fileURLToPath(import.meta.url))); }
catch { /* 作为模块导入时不自动启动。 */ }
if (direct) {
  main().catch((error) => { console.error(`启动失败：${error.message}`); process.exitCode = 1; });
}
