import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPreferences } from '../app/preferences.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('本地常用置顶偏好可持久化、去重、保序并安全校验输入', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'skill-prefs-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const prefs = createPreferences(dir);

  assert.deepEqual(await prefs.read(), { pinned: [] });

  await Promise.all([
    prefs.setPinned('show-me', true),
    prefs.setPinned('lark', true),
    prefs.setPinned('archify', true),
  ]);
  assert.deepEqual(await prefs.read(), { pinned: ['show-me', 'lark', 'archify'] });

  // 重复置顶不产生重复项且保持原有顺序
  assert.deepEqual(await prefs.setPinned('show-me', true), { pinned: ['show-me', 'lark', 'archify'] });

  // 取消置顶仅移除目标项
  assert.deepEqual(await prefs.setPinned('lark', false), { pinned: ['show-me', 'archify'] });

  // 新实例可读取已持久化的列表
  const reloaded = createPreferences(dir);
  assert.deepEqual(await reloaded.read(), { pinned: ['show-me', 'archify'] });

  await assert.rejects(prefs.setPinned('../bad', true), /格式无效/);
  await assert.rejects(prefs.setPinned('', true), /格式无效/);
  await assert.rejects(prefs.setPinned('archify', 'yes'), /布尔值/);
});

test('服务接口暴露并持久化常用置顶偏好，且校验来源', async (t) => {
  const prefFile = join(root, 'preferences.local.json');
  let originalBytes = null;
  try {
    originalBytes = await readFile(prefFile);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  t.after(async () => {
    if (originalBytes === null) await rm(prefFile, { force: true });
    else await writeFile(prefFile, originalBytes);
  });

  const child = spawn(process.execPath, ['app/server.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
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

  const catalogRes = await fetch(`${url}/api/catalog`);
  assert.equal(catalogRes.status, 200);
  const catalogData = await catalogRes.json();
  assert.ok(Array.isArray(catalogData.pinned));

  // 跨源 POST 应被拒绝
  const crossOrigin = await fetch(`${url}/api/preferences/pinned`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' },
    body: JSON.stringify({ id: 'show-me', pinned: true }),
  });
  assert.equal(crossOrigin.status, 403);

  // 同源置顶与取消置顶
  const pinRes = await fetch(`${url}/api/preferences/pinned`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: url },
    body: JSON.stringify({ id: 'show-me', pinned: true }),
  });
  assert.equal(pinRes.status, 200);
  const pinnedData = await pinRes.json();
  assert.ok(pinnedData.pinned.includes('show-me'));

  const getRes = await fetch(`${url}/api/preferences/pinned`);
  assert.equal(getRes.status, 200);
  assert.deepEqual(await getRes.json(), pinnedData);

  const unpinRes = await fetch(`${url}/api/preferences/pinned`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: url },
    body: JSON.stringify({ id: 'show-me', pinned: false }),
  });
  assert.equal(unpinRes.status, 200);
  const unpinnedData = await unpinRes.json();
  assert.equal(unpinnedData.pinned.includes('show-me'), false);
});
