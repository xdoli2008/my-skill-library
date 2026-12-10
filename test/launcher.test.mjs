import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { instanceInfo } from '../app/instance-info.mjs';
import { buildBrowserLaunch, choosePort, isChromiumBrowser, parseCommandExecutable } from '../app/launcher.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}

async function freePort() {
  const server = createTcpServer();
  const port = await listen(server);
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

test('优先复用同项目同版本服务，其他进程占用时选择空闲端口', async (t) => {
  const expected = { application: 'my-skill-library', root: root, signature: 'current' };
  const foreign = createHttpServer((request, response) => { response.writeHead(200); response.end('other'); });
  const same = createHttpServer((request, response) => { response.writeHead(200); response.end(JSON.stringify(expected)); });
  const foreignPort = await listen(foreign);
  const samePort = await listen(same);
  t.after(() => Promise.all([foreign, same].map((server) => new Promise((resolve) => server.close(resolve)))));
  const free = await freePort();
  assert.deepEqual(await choosePort(expected, [foreignPort, free, samePort]), { port: samePort, existing: true, occupied: [foreignPort] });
  assert.deepEqual(await choosePort(expected, [foreignPort, free]), { port: free, existing: false, occupied: [foreignPort] });
  await assert.rejects(choosePort(expected, [foreignPort]), /端口.*已被占用/);
});

test('真实服务报告项目路径和启动时的后端指纹', async (t) => {
  const child = spawn(process.execPath, ['app/server.mjs'], { cwd: root, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { child.kill(); });
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('服务未在 10 秒内启动。')), 10000);
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const match = /http:\/\/127\.0\.0\.1:(\d+)/.exec(output);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    child.once('error', (error) => { clearTimeout(timer); reject(error); });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`服务提前退出：${code}`)); });
  });
  const response = await fetch(`${url}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), await instanceInfo(root));
});

test('Windows 启动浏览器优先为 Chromium 系默认浏览器构造独立最大化窗口参数并保留安全回退', () => {
  const edgeCmd = '"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --single-argument %1';
  const chromeCmd = '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" -- "%1"';
  const firefoxCmd = '"C:\\Program Files\\Mozilla Firefox\\firefox.exe" -osint -url "%1"';

  assert.equal(parseCommandExecutable(edgeCmd), 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
  assert.equal(parseCommandExecutable('C:\\Tools\\chrome.exe %1'), 'C:\\Tools\\chrome.exe');
  assert.equal(parseCommandExecutable(''), null);

  assert.equal(isChromiumBrowser('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'), true);
  assert.equal(isChromiumBrowser('C:\\Program Files\\Mozilla Firefox\\firefox.exe'), false);

  assert.deepEqual(buildBrowserLaunch('http://127.0.0.1:4318/', edgeCmd), {
    mode: 'chromium',
    executable: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    args: ['--new-window', '--start-maximized', 'http://127.0.0.1:4318/'],
  });
  assert.deepEqual(buildBrowserLaunch('http://127.0.0.1:4318/', chromeCmd), {
    mode: 'chromium',
    executable: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--new-window', '--start-maximized', 'http://127.0.0.1:4318/'],
  });
  assert.deepEqual(buildBrowserLaunch('http://127.0.0.1:4318/', firefoxCmd), {
    mode: 'default',
    url: 'http://127.0.0.1:4318/',
  });
  assert.deepEqual(buildBrowserLaunch('http://127.0.0.1:4318/', null), {
    mode: 'default',
    url: 'http://127.0.0.1:4318/',
  });
});
