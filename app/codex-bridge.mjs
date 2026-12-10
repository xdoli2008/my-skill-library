import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

// Use the supported Codex app-server interface; never expose raw config or credentials.
export async function withCodexServer(cwd, action) {
  const windows = process.platform === 'win32';
  const command = windows ? (process.env.ComSpec || 'cmd.exe') : 'codex';
  const args = windows ? ['/d', '/s', '/c', 'codex app-server --listen stdio://'] : ['app-server', '--listen', 'stdio://'];
  const child = spawn(command, args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const closed = new Promise((resolve) => child.once('close', resolve));
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let next = 0;
  let failed;
  const rejectAll = (error) => {
    failed = error;
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(error); }
    pending.clear();
  };
  child.on('error', (error) => rejectAll(new Error('无法启动 Codex 服务：' + error.code)));
  child.on('exit', (code) => {
    if (pending.size) rejectAll(new Error('Codex 服务已退出，退出码：' + code));
  });
  lines.on('line', (line) => {
    let message;
    try { message = JSON.parse(line); } catch { rejectAll(new Error('Codex 服务返回了无法解析的数据。')); return; }
    const item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id);
    clearTimeout(item.timer);
    if (message.error) item.reject(new Error('Codex 服务拒绝 ' + item.method + '（代码 ' + message.error.code + '），请检查配置和权限后重试。'));
    else item.resolve(message.result);
  });
  const notify = (method, params) => child.stdin.write(JSON.stringify({ method, params }) + '\n');
  const request = (method, params) => new Promise((resolve, reject) => {
    if (failed) return reject(failed);
    const id = ++next;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Codex 服务响应超时：' + method));
    }, 30000);
    pending.set(id, { resolve, reject, timer, method });
    child.stdin.write(JSON.stringify({ id, method, params }) + '\n', (error) => {
      if (error && pending.has(id)) {
        clearTimeout(timer);
        pending.delete(id);
        reject(new Error('无法向 Codex 服务发送请求。'));
      }
    });
  });
  child.stdin.on('error', () => rejectAll(new Error('无法向 Codex 服务发送请求，请检查 Codex 是否可用。')));
  try {
    await request('initialize', { clientInfo: { name: 'local_skill_library', title: 'Local Skill Library', version: '0.1.0' } });
    notify('initialized', {});
    return await action(request);
  } finally {
    lines.close();
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 3000);
    await closed;
    clearTimeout(timer);
  }
}
