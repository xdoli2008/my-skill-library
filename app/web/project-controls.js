const get = (id) => document.getElementById(id);
let current;
let busy = false;
let requestId = 0;

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text) result.textContent = text;
  if (className) result.className = className;
  return result;
}

async function json(url, body) {
  const response = await fetch(url, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

function setBusy(value) {
  busy = value;
  get('project-controls-load').disabled = value;
  get('project-controls-path').disabled = value;
  for (const input of get('project-controls-content').querySelectorAll('input[type=checkbox]')) input.disabled = value || input.dataset.allowed !== 'true';
}

function renderRow(item, kind) {
  const row = node('div', '', 'project-switch-row');
  const info = node('div');
  info.append(node('strong', item.name));
  if (kind === 'skill') {
    info.append(node('small', item.path));
    if (item.requires.length) info.append(node('small', '声明的必要依赖：' + item.requires.join('、')));
  } else {
    const scope = { user: '用户级配置', project: '项目配置', system: '系统配置' }[item.scope] ?? '配置来源待确认';
    info.append(node('small', scope + (item.localIgnored ? '；项目配置未被信任，当前未应用' : '')));
    if (item.scope === 'user' && !item.configuredLocally) {
      info.append(node('small', '项目级开关依赖现有用户级连接，不会复制连接信息。'));
    }
  }
  if (item.reason) info.append(node('small', item.reason));
  const label = node('label', '', 'project-switch-control');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.setAttribute('aria-label', '启用 ' + item.name);
  input.checked = item.enabled === true;
  input.disabled = busy || !item.canToggle || item.enabled === null;
  input.dataset.allowed = String(item.canToggle && item.enabled !== null);
  input.addEventListener('change', () => void toggle(item, kind, input.checked));
  label.append(input, node('span', item.enabled === null ? '未生效' : item.enabled ? '已启用' : '已停用'));
  row.append(info, label);
  return row;
}

function render() {
  if (!current) return;
  const skills = get('project-switch-skills');
  skills.replaceChildren(...current.skills.map((item) => renderRow(item, 'skill')));
  if (!current.skills.length) skills.append(node('p', '此项目没有被 Codex 发现的项目技能。', 'muted'));
  const mcps = get('project-switch-mcps');
  mcps.replaceChildren(...current.mcps.map((item) => renderRow(item, 'mcp')));
  if (!current.mcps.length) mcps.append(node('p', '没有发现普通 MCP 配置。', 'muted'));
  get('project-controls-content').hidden = false;
}

async function load() {
  if (busy) return;
  const id = ++requestId;
  const input = get('project-controls-path').value.trim();
  setBusy(true);
  get('project-controls-status').textContent = '正在读取 Codex 中的项目技能与 MCP 配置…';
  try {
    const params = new URLSearchParams({ project: input });
    const result = await json('/api/project-controls?' + params);
    if (id !== requestId) return;
    current = result;
    get('project-controls-path').value = result.project;
    render();
    get('project-controls-status').textContent = '已读取 ' + result.project + '。更改后请重新打开 Codex 项目会话。';
  } catch (error) {
    if (id !== requestId) return;
    current = undefined;
    get('project-controls-content').hidden = true;
    get('project-controls-status').textContent = '读取失败：' + error.message;
  } finally { if (id === requestId) setBusy(false); }
}

async function toggle(item, kind, enabled) {
  if (busy || !current) return;
  setBusy(true);
  get('project-controls-status').textContent = '正在切换 ' + item.name + '…';
  try {
    current = await json('/api/project-controls/' + kind, kind === 'skill'
      ? { project: current.project, path: item.path, enabled }
      : { project: current.project, name: item.name, enabled });
    render();
    const duplicate = current.duplicateVisible?.length
      ? ' 注意：其他作用域仍有同名技能启用：' + current.duplicateVisible.join('、') : '';
    get('project-controls-status').textContent = item.name + (enabled ? ' 已启用。' : ' 已停用。')
      + ' 请重新打开 Codex 项目会话。' + duplicate;
  } catch (error) {
    render();
    get('project-controls-status').textContent = '切换失败：' + error.message;
  } finally { setBusy(false); }
}

export function showProjectControls(path) {
  get('project-controls').hidden = false;
  if (path) {
    if (busy) return;
    get('project-controls-path').value = path;
    void load();
  }
}

export function hideProjectControls() { get('project-controls').hidden = true; }

get('project-controls-load').addEventListener('click', load);
get('project-controls-path').addEventListener('input', () => {
  requestId++;
  current = undefined;
  get('project-controls-content').hidden = true;
  get('project-controls-status').textContent = '';
});
