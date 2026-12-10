const get = (id) => document.getElementById(id);
const selected = new Set();
const selectedProjects = new Set();
let data;
let preview;
let latest;
let busy = false;
let currentDocument;
let documentLanguage = 'source';
let documentRequest = 0;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, action) {
  const result = node('button', text, 'collection-text-button');
  result.type = 'button';
  result.addEventListener('click', action);
  return result;
}

async function json(url, body) {
  const response = await fetch(url, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

function clearPreview() {
  preview = undefined;
  get('collection-preview-result').hidden = true;
  get('collection-apply').hidden = true;
  get('collection-action-message').textContent = '';
}

function expanded() {
  const map = new Map((data?.skills ?? []).map((skill) => [skill.id, skill]));
  const included = new Set();
  const reasons = new Map();
  function add(id, parent) {
    if (parent) {
      if (!reasons.has(id)) reasons.set(id, []);
      reasons.get(id).push(parent);
    }
    if (included.has(id)) return;
    included.add(id);
    for (const dependency of map.get(id)?.requires ?? []) add(dependency, id);
  }
  for (const id of selected) add(id);
  return { included, reasons };
}

function renderSkills() {
  if (!data) return;
  const filter = get('collection-filter').value.trim().toLocaleLowerCase('zh-CN');
  const matches = data.skills.filter((item) => [item.id, item.name, item.description, item.group]
    .some((value) => value.toLocaleLowerCase('zh-CN').includes(filter)));
  const { included, reasons } = expanded();
  get('collection-selection-count').textContent = '已选 ' + selected.size + ' 项 · 共安装 ' + included.size + ' 项';
  const output = get('collection-skills');
  output.replaceChildren();
  if (!data.skills.length) {
    output.append(node('p', '还没有技能包。请先检查并安装官方版本。', 'muted'));
    return;
  }
  const groups = [...new Set(matches.map((item) => item.group))];
  for (const group of groups) {
    const items = matches.filter((item) => item.group === group);
    const target = group === '兼容入口' ? node('details', '', 'collection-aliases') : output;
    if (group === '兼容入口') {
      target.append(node('summary', '兼容入口（' + items.length + '）'));
      if (filter) target.open = true;
    } else target.append(node('h3', group, 'collection-group'));
    for (const item of items) {
      const row = node('div', '', 'collection-skill');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.id = 'choose-' + item.id;
      checkbox.checked = included.has(item.id);
      checkbox.disabled = included.has(item.id) && !selected.has(item.id);
      checkbox.setAttribute('aria-label', item.name + ' ' + item.id);
      checkbox.addEventListener('change', () => {
        const aliasGroupOpen = checkbox.closest('.collection-aliases')?.open;
        if (checkbox.checked) selected.add(item.id); else selected.delete(item.id);
        clearPreview();
        renderSkills();
        const replacement = get(checkbox.id);
        const aliases = replacement?.closest('.collection-aliases');
        if (aliases && aliasGroupOpen) aliases.open = true;
        replacement?.focus({ preventScroll: true });
      });
      const label = node('label', '', 'collection-skill-label');
      label.htmlFor = checkbox.id;
      label.append(node('span', item.name, 'collection-skill-title'), node('span', item.id, 'collection-skill-id'));
      if (reasons.has(item.id) && !selected.has(item.id)) {
        label.append(node('span', '必要依赖：由 ' + [...new Set(reasons.get(item.id))].join('、') + ' 使用', 'collection-skill-reason'));
      }
      row.append(checkbox, label, button('查看说明', () => void openDocument(item.id)));
      target.append(row);
    }
    if (group === '兼容入口') output.append(target);
  }
  if (!matches.length) output.append(node('p', '没有找到匹配的飞书技能。', 'muted'));
}

function renderVersion() {
  if (!data) return;
  const origin = data.source;
  get('collection-version').textContent = origin.kind === 'missing' ? '尚未安装技能包' : origin.kind === 'release'
    ? origin.tag + ' · ' + origin.commit.slice(0, 8)
    : '本机快照 · ' + data.id.slice(-8);
  const cli = data.cli;
  get('collection-cli').textContent = cli?.available ? 'lark-cli ' + (cli.version ?? '已找到，版本未知')
    : (cli?.reason ?? 'lark-cli 未检查') + '；请检查安装后重试。';
  const global = data.globalSkills;
  get('collection-global-summary').textContent = !global?.checked ? '未完成检查'
    : global.found.length ? '发现 ' + global.found.length + ' 个路径' : '无全局副本';
  get('collection-global-status').textContent = !global?.checked ? '用户级技能检查失败：' + (global?.error ?? '未检查')
    : global.found.length ? '用户级目录仍有飞书技能，请核对下列路径和发现规则。'
      : '用户级 .agents 和 .codex 技能目录中未发现飞书技能。';
  const paths = get('collection-global-paths');
  paths.hidden = !global?.checked || !global.found.length;
  paths.replaceChildren(...(global?.checked ? global.found : []).map(location => {
    const item = node('li');
    item.append(node('code', location));
    return item;
  }));
  get('collection-migrate-global').hidden = !global?.agentFound;
  const guard = data.codexGuard;
  get('collection-codex-status').textContent = guard?.state === 'active'
    ? 'Codex 已配置 ' + guard.count + ' 条用户级路径禁用规则；项目内同名技能不受这些规则影响。'
    : guard?.state === 'missing' ? '尚未配置 Codex 用户级路径禁用规则。'
      : 'Codex 用户级规则需检查：' + (guard?.error ?? (guard?.count ?? 0) + ' / ' + (guard?.expected ?? 0));
}

function setBusy(value) {
  busy = value;
  for (const id of ['collection-check-release', 'collection-apply-release', 'collection-preview', 'collection-apply', 'collection-migrate-global']) {
    get(id).disabled = value;
  }
  renderUpgradeButton();
}

async function load() {
  data = await json('/api/collections/lark');
  get('collection-guide-body').innerHTML = data.guideHtml;
  renderVersion();
  renderSkills();
  renderProjects();
}

export async function showCollection() {
  get('collection').hidden = false;
  if (data) return;
  try { await load(); }
  catch (error) { get('collection-release-message').textContent = '无法读取飞书技能集合：' + error.message; }
}

export function hideCollection() { get('collection').hidden = true; }

async function checkRelease() {
  setBusy(true);
  get('collection-release-message').textContent = '正在核对官方稳定版…';
  get('collection-apply-release').hidden = true;
  try {
    latest = await json('/api/collections/lark/release');
    const date = new Date(latest.latest.publishedAt).toLocaleDateString('zh-CN');
    get('collection-release-link').href = latest.latest.url;
    get('collection-release-link').hidden = false;
    const official = '官方稳定版 ' + latest.latest.tag + '（' + date + '），提交 ' + latest.latest.commit.slice(0, 8) + '。';
    get('collection-release-message').textContent = {
      current: '技能库已经使用官方 ' + latest.latest.tag + '。',
      missing: official + ' 可以安装到技能库。',
      unknown: official + ' 本机快照的官方版本未知，切换可能引入较旧内容；原快照和本机独有入口会保留。',
      available: official + ' 更新只切换技能库，项目需在下方单独升级；本机独有的技能入口会保留。',
      ahead: official + ' 当前技能库版本更高，不自动切换。',
      'tag-changed': official + ' 官方标签指向了不同提交，请先核实。',
    }[latest.state];
    get('collection-apply-release').textContent = latest.state === 'missing' ? '安装官方技能包'
      : latest.state === 'unknown' ? '切换到官方版本' : '更新技能库';
    get('collection-apply-release').hidden = !['missing', 'unknown', 'available'].includes(latest.state);
  } catch (error) {
    latest = undefined;
    get('collection-release-message').textContent = '检查失败：' + error.message + ' 可以稍后重试。';
  } finally { setBusy(false); }
}

async function migrateGlobal() {
  if (busy) return;
  setBusy(true);
  get('collection-release-message').textContent = '正在核对并迁出用户级副本…';
  try {
    const result = await json('/api/collections/lark/global-migrate', {});
    await load();
    get('collection-release-message').textContent = '已迁出 ' + result.skills + ' 个已核对副本。原件备份：' + result.backup;
  } catch (error) {
    get('collection-release-message').textContent = '迁出失败：' + error.message;
  } finally { setBusy(false); }
}

async function applyRelease() {
  if (!latest || busy) return;
  setBusy(true);
  get('collection-release-message').textContent = '正在下载并校验官方技能包，请稍候…';
  try {
    const result = await json('/api/collections/lark/release', { commit: latest.latest.commit });
    await load();
    clearPreview();
    get('collection-apply-release').hidden = true;
    get('collection-release-message').textContent = '技能库已启用 ' + result.latest.tag
      + (result.retained.length ? '；保留本地入口：' + result.retained.join('、') : '')
      + '。项目尚未自动更新。';
  } catch (error) {
    get('collection-release-message').textContent = '更新失败，原有版本继续使用：' + error.message;
  } finally { setBusy(false); }
}

function paragraph(parent, title, value, className) {
  const p = node('p', '', className);
  p.append(node('strong', title), document.createTextNode(value));
  parent.append(p);
}

async function previewProject() {
  if (busy) return;
  setBusy(true);
  clearPreview();
  const result = get('collection-preview-result');
  get('collection-action-message').textContent = '正在检查项目和技能依赖…';
  try {
    preview = await json('/api/collections/lark/preview', {
      project: get('collection-project').value.trim(), selected: [...selected],
    });
    result.replaceChildren();
    paragraph(result, '目标项目：', preview.project);
    paragraph(result, '实际安装：', preview.installed.join('、') || '无');
    if (preview.addedDependencies.length) {
      paragraph(result, '自动补充：', preview.addedDependencies.map((dep) => dep.id + '（' + dep.requiredBy.join('、') + '）').join('；'));
    }
    const names = { add: '新增', update: '升级', remove: '移除', unchanged: '未变化' };
    const changes = preview.operations.filter((item) => item.action !== 'unchanged');
    paragraph(result, '文件变化：', changes.length ? changes.map((item) => names[item.action] + ' ' + item.id).join('；') : '文件内容无需变化');
    if (preview.optional.length) paragraph(result, '按场景可能还需要：', preview.optional.join('、') + '。可按需补装。');
    if (preview.conflicts.length) paragraph(result, '无法操作：', preview.conflicts.join('；'), 'issue');
    result.hidden = false;
    const apply = get('collection-apply');
    apply.hidden = Boolean(preview.conflicts.length);
    apply.textContent = preview.previous ? '更新项目技能' : '安装到项目';
    get('collection-action-message').textContent = preview.conflicts.length ? '请处理冲突后重新预览。' : '请核对上面的安装内容。';
  } catch (error) {
    get('collection-action-message').textContent = '预览失败：' + error.message;
  } finally { setBusy(false); }
}

async function applyProject() {
  if (!preview || busy) return;
  const request = preview;
  setBusy(true);
  get('collection-action-message').textContent = '正在复制和校验技能…';
  try {
    const result = await json('/api/collections/lark/apply', {
      project: request.project, selected: request.selected, token: request.token,
    });
    clearPreview();
    get('collection-action-message').textContent = '项目技能已更新。备份位置：' + result.backup;
    await refreshProjects();
  } catch (error) {
    get('collection-action-message').textContent = '安装失败：' + error.message + ' 请重新预览后重试。';
  } finally { setBusy(false); }
}

function renderUpgradeButton() {
  get('collection-upgrade').disabled = busy || !selectedProjects.size;
  get('collection-upgrade').textContent = selectedProjects.size
    ? '升级所选项目（' + selectedProjects.size + '）' : '升级所选项目';
}

function renderProjects() {
  if (!data) return;
  const list = get('collection-project-list');
  list.replaceChildren();
  if (!data.projects.length) {
    list.append(node('p', '尚未安装到项目。安装后可在这里查看和升级。', 'muted'));
    renderUpgradeButton();
    return;
  }
  const available = data.projects.filter((project) => project.status === 'available');
  if (available.length) {
    const selectAll = node('label', '', 'collection-project-details');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = available.every((project) => selectedProjects.has(project.path));
    input.addEventListener('change', () => {
      for (const project of available) input.checked ? selectedProjects.add(project.path) : selectedProjects.delete(project.path);
      renderProjects();
    });
    selectAll.append(input, document.createTextNode(' 选择全部可升级项目'));
    list.append(selectAll);
  }
  for (const project of data.projects) {
    const row = node('div', '', 'collection-project');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.disabled = project.status !== 'available';
    checkbox.checked = selectedProjects.has(project.path) && !checkbox.disabled;
    checkbox.setAttribute('aria-label', '选择项目 ' + project.path);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selectedProjects.add(project.path); else selectedProjects.delete(project.path);
      renderUpgradeButton();
    });
    const details = node('div');
    details.append(node('span', project.path, 'collection-project-path'));
    const states = { current: '已同步', available: '可升级', conflict: '项目内有修改或冲突', unavailable: '路径或记录不可用' };
    details.append(node('span', states[project.status] + (project.selected?.length
      ? ' · 已选择 ' + project.selected.length + ' 项，实际安装 ' + project.installed.length + ' 项' : ''), 'collection-project-details'));
    if (project.conflicts?.length) details.append(node('span', project.conflicts.join('；'), 'collection-project-details'));
    if (project.error) details.append(node('span', project.error, 'collection-project-details'));
    const actions = node('div', '', 'collection-project-actions');
    if (project.selected) actions.append(button('编辑技能', () => {
      selected.clear();
      project.selected.forEach((id) => selected.add(id));
      get('collection-project').value = project.path;
      clearPreview();
      renderSkills();
      get('collection-install-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
      get('collection-project').focus({ preventScroll: true });
    }));
    if (project.selected) actions.append(button('项目开关', () => window.dispatchEvent(new CustomEvent('open-project-controls', { detail: project.path }))));
    if (project.canRollback) actions.append(button('回退上次操作', () => void rollbackProject(project.path)));
    actions.append(button('移除登记', () => void forgetProject(project.path)));
    row.append(checkbox, details, actions);
    list.append(row);
  }
  renderUpgradeButton();
}

async function refreshProjects() {
  data.projects = await json('/api/collections/lark/projects');
  const available = new Set(data.projects.filter((item) => item.status === 'available').map((item) => item.path));
  for (const path of selectedProjects) if (!available.has(path)) selectedProjects.delete(path);
  renderProjects();
}

async function upgradeProjects() {
  if (busy || !selectedProjects.size) return;
  setBusy(true);
  get('collection-project-message').textContent = '正在逐个检查并升级项目…';
  try {
    const results = await json('/api/collections/lark/upgrade', { projects: [...selectedProjects] });
    get('collection-project-message').textContent = results.map((result) => result.project + '：'
      + (result.status === 'updated' ? '已升级；备份：' + result.backup
        : result.status === 'current' ? '已是最新' : '未升级：' + result.error)).join('\n');
    selectedProjects.clear();
    await refreshProjects();
  } catch (error) {
    get('collection-project-message').textContent = '升级失败：' + error.message;
  } finally { setBusy(false); }
}

async function rollbackProject(project) {
  if (busy) return;
  setBusy(true);
  get('collection-project-message').textContent = '正在检查项目并回退…';
  try {
    const result = await json('/api/collections/lark/rollback', { project });
    get('collection-project-message').textContent = project + ' 已回退。回退前的版本备份：' + result.backup;
    await refreshProjects();
  } catch (error) {
    get('collection-project-message').textContent = '回退失败：' + error.message;
  } finally { setBusy(false); }
}

async function forgetProject(project) {
  if (busy) return;
  setBusy(true);
  try {
    await json('/api/collections/lark/forget', { project });
    selectedProjects.delete(project);
    await refreshProjects();
    get('collection-project-message').textContent = project + ' 已从列表移除；项目文件保留。';
  } catch (error) {
    get('collection-project-message').textContent = '移除登记失败：' + error.message;
  } finally { setBusy(false); }
}

function renderDocument() {
  const original = currentDocument;
  const chinese = Boolean(original.translation) && documentLanguage === 'zh-CN';
  get('collection-document-path').textContent = '原文：' + original.path;
  get('collection-document-tokens').textContent = Number.isInteger(original.inputTokens)
    ? '上下文估算：约 ' + new Intl.NumberFormat('zh-CN').format(original.inputTokens)
      + ' tokens，按原始 SKILL.md 全文使用 o200k_base 计算；引用资料和译文另计。' : '';
  get('collection-document-languages').hidden = !original.translation;
  get('collection-document-zh').setAttribute('aria-pressed', String(chinese));
  get('collection-document-source').setAttribute('aria-pressed', String(!chinese));
  get('collection-document-translation-status').textContent = original.translation?.stale
    ? '原文已更新，现有译文可能过期；请对照原文。' : chinese ? '译文：' + original.translation.path : '';
  get('collection-document-text').textContent = original.text;
  const body = get('collection-document-body');
  body.replaceChildren();
  const html = chinese ? original.translation.html : original.html;
  if (html === null) body.append(node('pre', original.text)); else body.innerHTML = html;
}

async function openDocument(id, filename = 'SKILL.md') {
  const dialog = get('collection-document-dialog');
  if (!dialog.open) dialog.showModal();
  const request = ++documentRequest;
  get('collection-document-title').textContent = id;
  get('collection-document-status').textContent = '正在读取技能原文…';
  get('collection-document-body').replaceChildren();
  get('collection-document-languages').hidden = true;
  get('collection-document-tokens').textContent = '';
  get('collection-document-translation-status').textContent = '';
  try {
    const params = new URLSearchParams({ skill: id, file: filename });
    const document = await json('/api/collections/lark/document?' + params);
    if (request !== documentRequest) return;
    currentDocument = document;
    documentLanguage = document.translation && !document.translation.stale ? 'zh-CN' : 'source';
    renderDocument();
    get('collection-document-status').textContent = '';
  } catch (error) {
    if (request === documentRequest) get('collection-document-status').textContent = '无法读取文件：' + error.message;
  }
}

get('collection-document-body').addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (!link || !currentDocument) return;
  const base = new URL(currentDocument.id + '/' + currentDocument.filename, 'https://skill.local/');
  const destination = new URL(link.getAttribute('href'), base);
  if (destination.origin !== base.origin) { link.target = '_blank'; link.rel = 'noopener noreferrer'; return; }
  event.preventDefault();
  const parts = decodeURIComponent(destination.pathname.slice(1)).split('/');
  const id = parts.shift();
  if (/^lark-[a-z0-9-]+$/.test(id) && parts.length) void openDocument(id, parts.join('/'));
});

get('collection-filter').addEventListener('input', renderSkills);
get('collection-document-zh').addEventListener('click', () => { documentLanguage = 'zh-CN'; renderDocument(); });
get('collection-document-source').addEventListener('click', () => { documentLanguage = 'source'; renderDocument(); });
get('collection-document-dialog').addEventListener('close', () => { documentRequest++; });
get('collection-project').addEventListener('input', clearPreview);
get('collection-preview').addEventListener('click', previewProject);
get('collection-apply').addEventListener('click', applyProject);
get('collection-check-release').addEventListener('click', checkRelease);
get('collection-migrate-global').addEventListener('click', migrateGlobal);
get('collection-apply-release').addEventListener('click', applyRelease);
get('collection-upgrade').addEventListener('click', upgradeProjects);
