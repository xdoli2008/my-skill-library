import { showCollection, hideCollection } from './collection.js';
import { showProjectControls, hideProjectControls } from './project-controls.js';

const get = (id) => document.getElementById(id);
const search = get('search');
const categoryList = get('categories');
const skillList = get('skills');
const caseList = get('cases');
const caseTypePicker = get('case-type');
const ownCasesFilter = ':own';
const copySkill = get('copy-skill');
const copyCase = get('copy-case');
const tokenFormat = new Intl.NumberFormat('zh-CN');
const demoDialog = get('demo-dialog');
const clipboardDialog = get('clipboard-dialog');
const allSkills = [];
const archives = {
  workflows: {
    entries: [], key: 'workflow', title: '工作流系统',
    detail: '查看初始化', copy: '复制项目初始化', copyHint: '请在目标项目 Git 根目录核对后执行',
  },
  tools: {
    entries: [], key: 'tool', title: '工具', other: '其他工具', all: '全部工具',
    detail: '查看详情', copy: '复制安装命令', copyHint: '请核对目标环境后手动执行',
  },
  services: {
    entries: [], key: 'service', title: '服务与资源', other: '其他服务与资源', all: '全部服务与资源',
    detail: '查看详情',
  },
};
let resourceId = null;
let resourceGroup = null;
let resourcePanel = 'guide';
let resourceIntroAvailable = false;
let archiveCurrent = false;
let fullCatalogReady = false;
let fullCatalogRequest;
let navigationTicket = 0;
const releaseDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
let category = null;
let skill;
let example;
let explicitCase = false;
let demo;
let caseType = '';
let panel = 'cases';
let toastTimer;
let originalFile = 'SKILL.md';
let originalRequest = 0;
let originalDocument;
let originalLanguage = 'zh-CN';
let originalHash = '';
const releases = new Map();
let pinnedIds = [];
const pinnedCategory = Symbol('pinned');
const pinningIds = new Set();

function releaseState(id) {
  if (!releases.has(id)) releases.set(id, { checked: false, busy: false, data: undefined, message: '' });
  return releases.get(id);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function isPinned(id) {
  return pinnedIds.includes(id);
}

function createPinIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon pin-icon');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const stem = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  stem.setAttribute('d', 'M12 17v5');
  const head = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  head.setAttribute('class', 'pin-head');
  head.setAttribute('d', 'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z');
  svg.append(stem, head);
  return svg;
}

function option(label, current, select, subtitle, badge) {
  const button = element('button', '', 'list-option');
  button.type = 'button';
  button.setAttribute('aria-pressed', String(current));
  if (badge) {
    const row = element('span', '', 'option-row option-row-between');
    row.append(element('span', label, 'option-label'), element('span', badge, 'nav-count'));
    button.append(row);
  } else {
    button.append(element('span', label, 'option-label'));
  }
  if (subtitle) button.append(element('span', subtitle, 'option-subtitle'));
  button.addEventListener('click', () => {
    const siblings = button.parentElement;
    select();
    siblings.querySelector('[aria-pressed="true"]')?.focus();
  });
  return button;
}

function normalize(text) {
  return String(text ?? '').normalize('NFKC').toLocaleLowerCase('zh-CN');
}

const queryAliases = new Map([
  ['中文架构图', [['中文', '简体'], ['架构图', '架构设计', '结构图']]],
  ['解释代码', [['可视化解释', '代码结构', '调用流程', '解释代码', '代码解释', '阅读代码']]],
  ['看懂代码', [['可视化解释', '代码结构', '调用流程', '解释代码', '代码解释', '阅读代码']]],
  ['改网站', [['界面优化', '界面设计优化', '网站优化', '前端改版', '页面改版']]],
  ['复刻现有网页', [['网站复刻', '网站逐行复刻', '复刻网页', '网页复刻']]],
  ['复刻网站', [['网站复刻', '网站逐行复刻', '复刻网页', '网页复刻']]],
  ['画流程图', [['流程图', '流程可视化']]],
  ['飞书文档', [['飞书'], ['文档', 'docx']]],
]);

function queryTerms(query) {
  return normalize(query).trim().split(/[\s，、；,;]+/).filter(Boolean)
    .flatMap(word => queryAliases.get(word) ?? [[word]]);
}

const searchable = new WeakMap();

function searchRecord(entry) {
  let record = searchable.get(entry);
  if (!record) {
    const label = normalize([entry.id, entry.name].join(' '));
    const about = normalize([entry.summary, entry.category, ...entry.tags].join(' '));
    const guide = normalize(entry.guide);
    const cases = entry.cases.map((item, order) => ({ item, order, heading: normalize(item.title + ' ' + (item.type ?? '')), content: normalize(item.prompt) }));
    record = { label, about, guide, cases };
    searchable.set(entry, record);
  }
  return record;
}

const hasTerm = (text, term) => term.some(word => text.includes(word));

function score(terms, ranked) {
  let weight = 0;
  for (const term of terms) {
    const match = ranked.find(([text]) => hasTerm(text, term));
    if (!match) return -1;
    weight += match[1];
  }
  return weight;
}

function findSkills(terms = queryTerms(search.value)) {
  const pinnedOrder = new Map(pinnedIds.map((id, index) => [id, index]));
  return allSkills.flatMap(entry => {
    if (category === pinnedCategory && !pinnedOrder.has(entry.id)) return [];
    if (category !== null && category !== pinnedCategory && entry.category !== category) return [];
    if (!terms.length) return [{ entry, weight: 0 }];
    const { label, about, guide, cases } = searchRecord(entry);
    const fields = [[label, 12], [about, 8], [guide, 3]];
    let weight = score(terms, fields);
    if (weight < 0) {
      for (const {heading, content} of cases) {
        weight = Math.max(weight, score(terms, [...fields, [heading, 2], [content, 1]]));
      }
    }
    return weight >= 0 ? [{ entry, weight }] : [];
  }).sort((a, b) => b.weight - a.weight ||
    (pinnedOrder.get(a.entry.id) ?? Infinity) - (pinnedOrder.get(b.entry.id) ?? Infinity));
}

function renderCategories() {
  const counts = new Map();
  for (const entry of allSkills) counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
  const active = view === 'directory';
  const pinnedCount = allSkills.filter(entry => isPinned(entry.id)).length;
  categoryList.replaceChildren(
    option('全部技能', active && category === null, () => openDirectory(null), '', String(allSkills.length)),
    option('常用置顶', active && category === pinnedCategory, () => openDirectory(pinnedCategory), '', String(pinnedCount)),
    ...[...counts].map(([name, count]) => option(name, active && category === name, () => openDirectory(name), '', String(count))),
  );
}

const galleryPageSize = 18;
let view = 'home';
let shownCases = galleryPageSize;

function showView(next) {
  if (view === 'skill' && next !== 'skill') get('demo').replaceChildren();
  view = next;
  document.body.dataset.view = next;
  get('browse-open').setAttribute('aria-pressed', String(next === 'home'));
  get('directory-open').setAttribute('aria-pressed', String(next === 'directory'));
  get('showcase').hidden = next !== 'home';
  get('gallery').hidden = next !== 'gallery';
  get('skill-directory').hidden = next !== 'directory';
  get('skill').hidden = next !== 'skill';
  const archive = Object.hasOwn(archives, next);
  document.body.classList.toggle('archive-view', archive);
  get('skill-views').hidden = archive;
  get('sidebar').hidden = archive;
  get('nav-toggle').hidden = archive;
  get('catalog-count').hidden = archive || !allSkills.length;
  get('resource-library').hidden = !archive;
  get('skills-section-open').setAttribute('aria-pressed', String(!archive));
  for (const kind of Object.keys(archives)) get(kind + '-open').setAttribute('aria-pressed', String(next === kind));
  get('page-state').hidden = true;
  if (next !== 'collection') hideCollection();
  if (next !== 'project') hideProjectControls();
  get('gallery-open').setAttribute('aria-pressed', String(next === 'gallery'));
  get('project-controls-open').setAttribute('aria-pressed', String(next === 'project'));
  get('collection-open').setAttribute('aria-pressed', String(next === 'collection'));
}

function action(label, handler, className) {
  const button = element('button', label, className);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

function currentURL() {
  const params = new URLSearchParams();
  if (view === 'directory') {
    params.set('view', 'skills');
    if (category === pinnedCategory) params.set('pinned', '1');
    else if (category !== null) params.set('group', category);
  } else if (view === 'gallery') {
    params.set('view', 'cases');
    if (search.value.trim()) params.set('q', search.value.trim());
    for (const key of ['skill', 'origin', 'format']) {
      const value = get('gallery-' + key).value;
      if (value) params.set(key, value);
    }
  } else if (view === 'skill' || view === 'collection') {
    params.set('skill', skill.id);
    if (view === 'skill') {
      if (explicitCase && example) params.set('case', example.id);
      if (panel !== 'cases') params.set('tab', panel);
      if (panel === 'cases' && demo && demo !== example?.demos[0]) params.set('demo', demo.filename);
      if (panel === 'original' && originalFile !== 'SKILL.md') params.set('file', originalFile);
    }
  } else if (Object.hasOwn(archives, view)) {
    params.set('view', view);
    if (resourceGroup) params.set('group', resourceGroup);
    if (resourceId !== null) {
      params.set(archives[view].key, resourceId);
      if (resourcePanel === 'examples' || (resourcePanel === 'guide' && resourceIntroAvailable)) params.set('tab', resourcePanel);
    }
  } else if (view === 'project') {
    params.set('view', 'project');
  }
  return '/' + (params.size ? '?' + params.toString() : '');
}

let restoring = false;
let scrollRequest;
let routeReady = false;

function routeState(typing = false) {
  return { shownCases, scroll: window.scrollY, typing };
}

function saveScroll() {
  if (routeReady && !restoring) history.replaceState(routeState(history.state?.typing), '');
}

function navigate(render, { replace = false, typing = false } = {}) {
  navigationTicket++;
  get('catalog-pending').hidden = true;
  if (scrollRequest !== undefined) {
    cancelAnimationFrame(scrollRequest);
    scrollRequest = undefined;
  }
  saveScroll();
  render();
  if (!restoring) {
    const url = currentURL();
    const state = routeState(typing);
    if (replace || url === location.pathname + location.search + location.hash) history.replaceState(state, '', url);
    else history.pushState(state, '', url);
  }
}

function restoreLocation(state = history.state) {
  const params = new URLSearchParams(location.search);
  restoring = true;
  try {
    const route = params.get('view');
    const entry = allSkills.find(item => item.id === params.get('skill'));
    if (route === 'cases') {
      openGallery(params.get('q') ?? '', {
        skillId: params.get('skill') ?? '',
        origin: params.get('origin') ?? '',
        format: params.get('format') ?? '',
        limit: state?.shownCases,
      });
    } else if (Object.hasOwn(archives, route)) {
      openResources(route, params.get(archives[route].key), params.get('tab'), params.get('group'));
    } else if (entry) {
      openSkill(entry, entry.cases.find(item => item.id === params.get('case')), {
        tab: params.get('tab'), file: params.get('file') || 'SKILL.md', variant: params.get('demo'),
      });
    } else if (params.get('view') === 'skills') {
      const group = params.get('group');
      openDirectory(params.has('pinned') ? pinnedCategory : allSkills.some(item => item.category === group) ? group : null);
    } else if (params.get('view') === 'project') {
      openProjectControls();
    } else {
      openHome();
    }
  } finally {
    restoring = false;
  }
  // Save the entry being left before the next click, and restore its exact scroll on Back.
  scrollRequest = requestAnimationFrame(() => {
    scrollRequest = undefined;
    window.scrollTo(0, Number.isFinite(state?.scroll) ? Math.max(0, state.scroll) : 0);
  });
}

function resetGalleryFilters() {
  for (const id of ['gallery-skill', 'gallery-origin', 'gallery-format']) get(id).value = '';
}

function focusPage(id) {
  setNavOpen(false);
  window.scrollTo(0, 0);
  get(id).focus({ preventScroll: true });
}

function openHome() {
  navigate(() => {
    search.value = '';
    category = null;
    resetGalleryFilters();
    showView('home');
    renderHome();
    renderCategories();
    renderSkillList(findSkills());
    focusPage('showcase-title');
  });
}

function openDirectory(group) {
  navigate(() => {
    search.value = '';
    category = group;
    showView('directory');
    renderDirectory();
    renderCategories();
    renderSkillList(findSkills());
    focusPage('directory-heading');
  });
}

function openGallery(query = '', { skillId = '', origin = '', format = '', limit } = {}) {
  if (!fullCatalogReady) return waitForCatalog(() => openGallery(query, { skillId, origin, format, limit }));
  navigate(() => {
    search.value = query;
    category = null;
    resetGalleryFilters();
    get('gallery-origin').value = origin;
    get('gallery-format').value = format;
    renderResults(Number.isSafeInteger(limit) ? Math.max(galleryPageSize, limit) : galleryPageSize, skillId);
    focusPage('gallery-heading');
  });
}

function openSkill(entry, chosen, { tab = 'cases', file = 'SKILL.md', variant = null } = {}) {
  if (!fullCatalogReady) return waitForCatalog(() => openSkill(entry, chosen, { tab, file, variant }));
  const active = allSkills.find(item => item.id === entry.id);
  if (!active) {
    toast('这个技能已不可用', '刷新可重新读取目录');
    return;
  }
  entry = active;
  chosen = chosen && entry.cases.find(item => item.id === chosen.id);
  navigate(() => {
    const changed = skill !== entry || view !== 'skill' || restoring;
    category = null;
    search.value = '';
    skill = entry;
    if (entry.kind === 'collection') {
      showView('collection');
      void showCollection();
    } else {
      if (changed) {
        caseType = '';
        get('github-update').open = false;
        setCaseDirectory(false);
      }
      if (changed || chosen) {
        caseType = '';
        selectExample(chosen ?? skill.cases[0]);
        explicitCase = Boolean(chosen);
      }
      const nextPanel = tab === 'guide' || tab === 'original' || (tab === 'guide-tool' && entry.guideTool) ? tab : 'cases';
      if (nextPanel === 'cases' && variant) demo = example?.demos.find(item => item.filename === variant) ?? demo;
      showView('skill');
      showPanel(nextPanel);
      renderDetail();
      if (nextPanel === 'original') {
        originalLanguage = 'zh-CN';
        void loadOriginal(file);
      }
    }
    renderCategories();
    renderSkillList(findSkills());
    syncPinButtons();
    setNavOpen(false);
    window.scrollTo(0, 0);
    const heading = entry.kind === 'collection' ? get('collection').querySelector('h1') : get('skill-name');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  });
}

function renderResults(limit = galleryPageSize, skillId) {
  shownCases = limit;
  showView('gallery');
  renderCategories();
  renderSkillList(findSkills());
  renderGallery(skillId);
}

function mediaLabel(asset) {
  if (!asset) return '仅提示词';
  return asset.kind === 'html' ? '交互演示' : asset.kind === 'image' ? '图片' : '视频';
}

function applyOfficialIcon(mark, url) {
  const old = mark.querySelector('.official-icon-image');
  if (old?.getAttribute('src') === url) return;
  old?.remove();
  mark.classList.remove('has-official-icon');
  if (typeof url !== 'string' || !url.startsWith('/icons/')) return;
  const icon = element('img', '', 'official-icon-image');
  icon.alt = '';
  icon.decoding = 'async';
  icon.hidden = true;
  icon.addEventListener('load', () => {
    if (!mark.contains(icon)) return;
    icon.hidden = false;
    mark.classList.add('has-official-icon');
  }, { once: true });
  icon.addEventListener('error', () => icon.remove(), { once: true });
  mark.prepend(icon);
  icon.src = url;
}

function skillGlyph(entry, className = 'skill-icon-tile') {
  const mark = element('span', '', className);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const shape = document.createElementNS(svg.namespaceURI, 'path');
  const glyph = entry.kind === 'collection' ? 'M3 7h6l2 2h10v11H3z M5 7V4h14v5'
    : entry.kind === 'workflow' ? 'M4 5h5v4H4z M15 15h5v4h-5z M9 7h8v8 M11 12h6'
    : entry.kind === 'tool' ? 'M3 5h18v14H3z M7 9l3 3-3 3 M13 15h4'
    : entry.kind === 'service' ? 'M5 18a4 4 0 0 1-1-7.9A6 6 0 0 1 15.5 8 5 5 0 0 1 18 18H5Z'
    : entry.category.includes('图表') ? 'M4 4v16h16 M8 15l4-5 3 2 5-6'
    : entry.category.includes('设计') ? 'M3 4h18v16H3z M3 8h18 M8 8v12'
    : 'M8 6l-5 6 5 6m8-12 5 6-5 6m-2-14-4 16';
  for (const [key, value] of Object.entries({viewBox:'0 0 24 24', width:'16', height:'16', fill:'none', stroke:'currentColor', 'stroke-width':'1.5', 'stroke-linecap':'round', 'stroke-linejoin':'round'})) svg.setAttribute(key, value);
  mark.setAttribute('aria-hidden', 'true');
  shape.setAttribute('d', glyph);
  svg.append(shape);
  mark.append(svg);
  applyOfficialIcon(mark, entry.iconUrl);
  return mark;
}

function projectCard(entry, item, index) {
  const card = action('', () => openSkill(entry, item), 'gallery-card');
  card.dataset.skill = entry.id;
  card.dataset.case = item.id;
  const art = element('span', '', 'exhibit-art');
  const poster = item.demos.find(d => d.preview)?.preview ?? item.demos.find(d => d.kind === 'image')?.url;
  function noPoster() {
    art.classList.add('exhibit-art-fallback');
    art.replaceChildren(element('span', mediaLabel(item.demos[0]), 'fallback-format'),
      element('span', item.type ?? entry.category, 'fallback-kind'));
  }
  if (poster) {
    const image = element('img');
    image.alt = '';
    image.loading = index < 3 ? 'eager' : 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', noPoster, { once: true });
    image.src = poster;
    art.append(image, element('span', item.officialUrl ? '官方' : '自建', 'thumb-tag'));
  } else noPoster();
  const body = element('span', '', 'exhibit-info');
  body.append(element('span', item.title.replace(/\s*（官方演示）$/, ''), 'exhibit-title'),
    element('span', entry.name, 'exhibit-source'),
    element('span', mediaLabel(item.demos[0]) + (item.type ? ' · ' + item.type : ''), 'exhibit-foot'));

  card.append(art, body);
  return card;
}


const caseCount = entry => entry.caseCount ?? entry.cases.length;

function homeSkillCard(entry, index) {
  const card = element('article', '', 'home-skill-card');
  card.dataset.skill = entry.id;
  const pinned = isPinned(entry.id);
  card.dataset.pinned = String(pinned);
  // Use the first available cover in catalogue order, never a ranking.
  let cover;
  let coverCase;
  for (const item of entry.cases) {
    cover = item.demos.find(asset => asset.preview)?.preview ?? item.demos.find(asset => asset.kind === 'image')?.url;
    if (cover) { coverCase = item; break; }
  }
  const open = action('', () => openSkill(entry, coverCase), 'home-skill-open');
  const art = element('span', '', 'home-skill-art');
  function noCover() {
    art.classList.add('home-skill-art-text');
    art.replaceChildren(skillGlyph(entry, 'folio-emblem'));
    if (entry.kind === 'collection') art.append(element('span', '技能集合'));
  }
  if (cover) {
    const img = element('img');
    img.alt = '';
    img.loading = index < 3 ? 'eager' : 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', noCover, { once: true });
    img.src = cover;
    art.append(img);
  } else noCover();
  const text = element('span', '', 'home-skill-text');
  const heading = element('span', '', 'home-card-heading');
  heading.append(element('span', entry.name, 'home-skill-name'), interfaceIcon('arrow'));
  text.append(heading, element('span', entry.summary, 'home-skill-use'));
  open.append(art, text);
  const footer = element('div', '', 'home-skill-footer');
  const pin = action('', event => {
    event.currentTarget.disabled = true;
    void togglePin(entry, { restoreHomeFocus: true });
  }, 'button small home-skill-pin');
  pin.setAttribute('aria-label', (pinned ? '取消置顶 ' : '置顶 ') + entry.name);
  pin.setAttribute('aria-pressed', String(pinned));
  pin.disabled = pinningIds.has(entry.id);
  pin.title = pinned ? '取消置顶' : '置顶';
  pin.append(createPinIcon());
  const controls = element('div', '', 'home-card-controls');
  controls.append(pin);
  if (entry.kind !== 'collection') controls.append(skillCopyButton(entry, 'button home-card-copy'));
  const caption = entry.kind === 'collection' ? '项目安装' : entry.category + ' · ' + caseCount(entry) + ' 个案例';
  footer.append(element('span', caption, 'folio-meta home-card-meta'), controls);
  card.append(open, footer);
  return card;
}

function renderHome() {
  const collections = allSkills.filter(entry => entry.kind === 'collection').length;
  const order = new Map(pinnedIds.map((id, index) => [id, index]));
  const sorted = [...allSkills].sort((a, b) =>
    (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
  const pinnedCount = sorted.filter(entry => isPinned(entry.id)).length;
  get('home-skill-count').textContent = (sorted.length - collections) + ' 项'
    + (collections ? ' + ' + collections + ' 个集合' : '');
  get('home-pinned-open').classList.toggle('has-pins', pinnedCount > 0);
  const list = get('home-skill-list');
  list.replaceChildren(...sorted.map(homeSkillCard));
  if (!sorted.length) list.append(element('p', '本机还没有可展示的技能。', 'muted'));
  const count = allSkills.reduce((sum, entry) => sum + caseCount(entry), 0);
  get('home-case-badge').textContent = tokenFormat.format(count);
}

function skillRow(entry) {
  const row = element('li', '', 'skill-index-row');
  row.dataset.skill = entry.id;
  const open = action('', () => openSkill(entry), 'skill-index-open');
  open.append(element('strong', entry.name), element('span', entry.summary, 'skill-index-summary'),
    element('span', entry.kind === 'collection' ? '技能集合' : entry.category + ' · ' + caseCount(entry) + ' 个案例', 'skill-index-meta'));
  const control = entry.kind === 'collection'
    ? action('打开集合', () => openSkill(entry), 'button small skill-index-action')
    : skillCopyButton(entry, 'button small skill-index-action');
  if (entry.kind === 'collection') control.setAttribute('aria-label', '打开集合 · ' + entry.name);
  row.append(skillGlyph(entry), open, control);
  return row;
}

function renderDirectory() {
  const pinned = category === pinnedCategory;
  const entries = findSkills([]).map(({ entry }) => entry);
  get('directory-heading').textContent = pinned ? '常用置顶' : (category ?? '全部技能');
  get('directory-count').textContent = entries.length + ' 项';
  get('directory-list').replaceChildren(...entries.map(skillRow));
  get('directory-empty').hidden = entries.length > 0;
  get('directory-empty-text').textContent = pinned ? '还没有置顶技能。到首页找到你常用的技能，点「置顶」。' : '这个分类暂时没有技能。';
}

function renderGallery(skillId) {
  const terms = queryTerms(search.value);
  const origin = get('gallery-origin').value;
  const format = get('gallery-format').value;
  const pick = get('gallery-skill');
  const selected = skillId ?? pick.value;
  const candidates = allSkills.filter(entry => entry.cases.length);
  const optionsKey = candidates.map(entry => entry.id + ':' + entry.name).join('|');
  if (pick.dataset.options !== optionsKey) {
    pick.replaceChildren(new Option('全部技能', ''), ...candidates.map(e => new Option(e.name, e.id)));
    pick.dataset.options = optionsKey;
  }
  pick.value = candidates.some(e => e.id === selected) ? selected : '';
  const browseAcrossSkills = !terms.length && !pick.value;
  const matches = candidates.filter(e => !pick.value || e.id === pick.value).flatMap(entry => {
    const indexed = terms.length ? searchRecord(entry) : null;
    const cases = indexed?.cases ?? entry.cases.map((item, order) => ({ item, order }));
    return cases.flatMap(({ item, order, heading, content }) => {
      if (origin && Boolean(item.officialUrl) !== (origin === 'official')) return [];
      if (format && !item.demos.some(asset => asset.kind === format)) return [];
      // A shared skill tag must not make every case look relevant to a specific search.
      if (terms.length && !terms.some(term => hasTerm(heading, term) || hasTerm(content, term))) return [];
      const weight = indexed ? score(terms, [[heading, 9], [content, 4], [indexed.label, 2], [indexed.about, 1]]) : 0;
      return weight >= 0 ? [{ entry, item, weight, order }] : [];
    });
  }).sort((a, b) => browseAcrossSkills ? a.order - b.order : b.weight - a.weight);
  const searching = Boolean(terms.length);
  const skills = searching ? findSkills(terms).map(({ entry }) => entry) : [];
  get('gallery-heading').textContent = searching ? '搜索结果' : '案例画廊';
  get('gallery-skills').hidden = !searching;
  get('gallery-skills-count').textContent = skills.length + ' 项';
  get('gallery-skills-list').replaceChildren(...skills.map(skillRow));
  get('gallery-skills-empty').hidden = skills.length > 0;
  for (const [kind, archive] of Object.entries(archives)) {
    const related = searching && !pick.value && !origin && !format ? archive.entries.filter(item =>
      score(terms, [[normalize([item.id, item.name, item.summary, item.repository, item.website, item.type === 'service' ? '在线服务' : '', archive.title, archive.other ? resourceCategory(item, archive) : '', ...item.tags, ...(item.examples ?? []).map(example => example.title)].join(' ')), 1]]) >= 0) : [];
    get('gallery-' + kind).hidden = !related.length;
    get('gallery-' + kind + '-list').replaceChildren(...related.map(item => resourceRow(item, kind)));
  }
  get('gallery-cases-heading').hidden = !searching;
  const cards = matches.slice(0, shownCases).map(({ entry, item }, index) => projectCard(entry, item, index));
  const grid = get('gallery-grid');
  grid.replaceChildren(...cards);
  if (!cards.length) grid.append(element('p', '没有匹配的案例', 'gallery-empty'));
  get('gallery-count').textContent = matches.length + ' 个案例' + (matches.length > shownCases ? ' · 已显示 ' + shownCases + ' 个' : '');
  get('gallery-more').hidden = matches.length <= shownCases;
}

const navToggle = get('nav-toggle');
const navToggleLabel = get('nav-toggle-label');
const catalogCount = get('catalog-count');

function setNavOpen(open) {
  document.body.classList.toggle('nav-open', open);
  if (navToggle) navToggle.setAttribute('aria-expanded', String(open));
  get('nav-dismiss').hidden = !open;
  get('main').inert = open;
  document.querySelector('.top').inert = open;
  if (navToggleLabel) navToggleLabel.textContent = open ? '收起目录' : '浏览目录';
}

function setLinkLabel(node, text) {
  const target = node?.querySelector('.ext-link-text') ?? node;
  if (target) target.textContent = text;
}

if (navToggle) {
  navToggle.addEventListener('click', () => {
    const open = navToggle.getAttribute('aria-expanded') !== 'true';
    setNavOpen(open);
    if (open) get('sidebar-close').focus();
  });
}
window.matchMedia('(max-width: 768px)').addEventListener('change', event => {
  if (!event.matches) setNavOpen(false);
});
for (const id of ['nav-dismiss', 'sidebar-close']) get(id).addEventListener('click', () => {
  setNavOpen(false);
  navToggle.focus();
});

function syncPinButtons() {
  const pinned = Boolean(skill && isPinned(skill.id));
  const busy = Boolean(skill && pinningIds.has(skill.id));
  const pinSkill = get('pin-skill');
  if (pinSkill) {
    pinSkill.setAttribute('aria-pressed', String(pinned));
    pinSkill.disabled = !skill || skill.kind === 'collection' || busy;
    pinSkill.title = pinned ? '取消置顶常用' : '置顶到常用列表顶部';
    get('pin-skill-label').textContent = pinned ? '已置顶' : '置顶常用';
  }
  const pinCollection = get('pin-collection');
  if (pinCollection) {
    pinCollection.setAttribute('aria-pressed', String(pinned));
    pinCollection.disabled = !skill || skill.kind !== 'collection' || busy;
    pinCollection.title = pinned ? '取消置顶常用' : '置顶到常用列表顶部';
    get('pin-collection-label').textContent = pinned ? '已置顶' : '置顶常用';
  }
}

async function togglePin(targetSkill, { restoreSidebarFocus = false, restoreHomeFocus = false } = {}) {
  if (!targetSkill || pinningIds.has(targetSkill.id)) return;
  const nextPinned = !isPinned(targetSkill.id);
  pinningIds.add(targetSkill.id);
  syncPinButtons();
  const sidebarPin = [...skillList.querySelectorAll('.skill-nav-item')]
    .find((node) => node.dataset.skillId === targetSkill.id)
    ?.querySelector('.pin-icon-button');
  if (sidebarPin) sidebarPin.disabled = true;
  try {
    const data = await readJson('/api/preferences/pinned', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: targetSkill.id, pinned: nextPinned }),
    });
    pinnedIds = Array.isArray(data.pinned) ? data.pinned : [];
    const controlsActive = get('project-controls-open').getAttribute('aria-pressed') === 'true';
    renderCategories();
    renderSkillList(findSkills());
    syncPinButtons();
    if (!controlsActive && view === 'directory') renderDirectory();
    if (!controlsActive && view === 'gallery' && search.value.trim()) renderGallery();
    toast(
      nextPinned ? '已置顶到常用' : '已取消置顶',
      nextPinned ? `${targetSkill.name} 将显示在技能列表最前` : targetSkill.name,
    );
    if (restoreSidebarFocus) {
      const targetItem = [...skillList.querySelectorAll('.skill-nav-item')]
        .find((node) => node.dataset.skillId === targetSkill.id);
      targetItem?.querySelector('.pin-icon-button')?.focus();
    }
  } catch (error) {
    toast('保存置顶失败', error.message);
  } finally {
    pinningIds.delete(targetSkill.id);
    syncPinButtons();
    if (view === 'home') {
      renderHome();
      if (restoreHomeFocus) {
        const tile = [...get('home-skill-list').children].find(node => node.dataset.skill === targetSkill.id);
        tile?.querySelector('.home-skill-pin')?.focus({ preventScroll: true });
      }
    }
    const targetItem = [...skillList.querySelectorAll('.skill-nav-item')]
      .find((node) => node.dataset.skillId === targetSkill.id);
    const button = targetItem?.querySelector('.pin-icon-button');
    if (button) button.disabled = false;
  }
}

function createSkillNavItem(result) {
  const { entry } = result;
  const pinned = isPinned(entry.id);
  const current = view === 'skill' && skill === entry;
  const wrapper = element('div', '', 'skill-nav-item');
  wrapper.dataset.skillId = entry.id;
  wrapper.dataset.pinned = String(pinned);

  const button = element('button', '', 'list-option');
  button.type = 'button';
  button.setAttribute('aria-pressed', String(current));
  button.append(element('span', entry.name, 'option-label'));
  if (entry.summary) button.append(element('span', entry.summary, 'option-subtitle'));
  button.addEventListener('click', () => openSkill(entry));

  const pinButton = element('button', '', 'pin-icon-button');
  pinButton.type = 'button';
  pinButton.setAttribute('aria-pressed', String(pinned));
  pinButton.setAttribute('aria-label', pinned ? `取消置顶 ${entry.name}` : `置顶 ${entry.name} 到常用`);
  pinButton.title = pinned ? '取消置顶' : '置顶到常用';
  pinButton.disabled = pinningIds.has(entry.id);
  pinButton.append(createPinIcon());
  pinButton.addEventListener('click', () => {
    void togglePin(entry, { restoreSidebarFocus: true });
  });

  wrapper.append(button, pinButton);
  return wrapper;
}

function renderSkillList(results) {
  results = results.filter(({ entry }) => entry.kind !== 'collection');
  const pinnedResults = results.filter(({ entry }) => isPinned(entry.id));
  const unpinnedResults = results.filter(({ entry }) => !isPinned(entry.id));
  const nodes = pinnedResults.length && unpinnedResults.length
    ? [
        element('p', '常用置顶', 'side-section-label'),
        ...pinnedResults.map((result) => createSkillNavItem(result)),
        element('p', category ? '其他匹配' : '全部技能', 'side-section-label'),
        ...unpinnedResults.map((result) => createSkillNavItem(result)),
      ]
    : results.map((result) => createSkillNavItem(result));
  skillList.replaceChildren(...nodes);
}


function resourceGlyph(entry, kind, size = 'skill-icon-tile') {
  return skillGlyph({ kind: archives[kind].key, category: '', iconUrl: entry.iconUrl }, size);
}

function resourceRow(entry, kind, card = false) {
  const archive = archives[kind];
  const open = action('', () => openResources(kind, entry.id, null, card ? resourceGroup : null), card ? 'resource-card' : 'skill-index-open');
  const name = element('strong', entry.name);
  const summary = element('span', entry.summary, 'skill-index-summary');
  const meta = element('span', [archive.other ? resourceCategory(entry, archive) : archive.title,
    entry.type === 'service' ? '在线服务' : null, entry.version].filter(Boolean).join(' · '), 'skill-index-meta');
  const row = element('li', '', card ? '' : 'skill-index-row');
  if (card) {
    const heading = element('span', '', 'resource-card-heading');
    const labels = element('span', '', 'resource-card-labels');
    labels.append(meta, name);
    heading.append(resourceGlyph(entry, kind, 'resource-art-mark'), labels);
    const text = element('span', '', 'resource-card-body');
    text.append(heading, summary);
    if (entry.examples?.length) text.append(element('span', entry.examples.length + ' 个用例', 'skill-index-meta'));
    const foot = element('span', '', 'resource-card-foot');
    foot.append(element('span', entry.tags.slice(0, 2).join(' · ')), element('span', archive.detail + ' →'));
    const cover = entry.screenshots?.[0];
    if (cover) {
      const frame = element('span', '', 'resource-card-cover');
      const image = screenshotPreview(cover, '');
      image.addEventListener('error', () => frame.remove(), { once: true });
      frame.append(image);
      open.append(frame);
    }
    open.append(text, foot);
    row.append(open);
  } else {
    open.append(name, summary, meta);
    row.append(resourceGlyph(entry, kind), open);
  }
  return row;
}


function screenshotPreview(shot, alt) {
  const image = element('img');
  image.alt = alt;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.src = shot.preview;
  return image;
}

const resourceScreenshotDialog = get('resource-screenshot-dialog');
const screenshotImage = get('resource-screenshot-image');
const screenshotPager = get('resource-screenshot-pager');
const previousScreenshot = get('resource-screenshot-prev');
const nextScreenshot = get('resource-screenshot-next');
let openScreenshots = [];
let screenshotIndex = -1;

function showScreenshot(index) {
  const shot = openScreenshots[index];
  if (!shot) return;
  screenshotIndex = index;
  get('resource-screenshot-title').textContent = shot.title;
  screenshotImage.alt = shot.title;
  screenshotImage.src = shot.url;
  get('resource-screenshot-source').href = shot.source;
  get('resource-screenshot-position').textContent = (index + 1) + ' / ' + openScreenshots.length;
  previousScreenshot.setAttribute('aria-disabled', String(index === 0));
  nextScreenshot.setAttribute('aria-disabled', String(index === openScreenshots.length - 1));
}

previousScreenshot.addEventListener('click', () => showScreenshot(screenshotIndex - 1));
nextScreenshot.addEventListener('click', () => showScreenshot(screenshotIndex + 1));
resourceScreenshotDialog.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  showScreenshot(screenshotIndex + (event.key === 'ArrowLeft' ? -1 : 1));
});
resourceScreenshotDialog.addEventListener('close', () => {
  screenshotImage.removeAttribute('src');
  openScreenshots = [];
  screenshotIndex = -1;
});

function renderResourceScreenshots(entry) {
  const shots = entry.screenshots ?? [];
  get('resource-screenshot-section').hidden = !shots.length;
  get('resource-screenshot-count').textContent = shots.length + ' 张';
  get('resource-screenshot-list').replaceChildren(...shots.map((shot, index) => {
    const item = element('li');
    const open = action('', () => {
      openScreenshots = shots;
      screenshotPager.hidden = shots.length < 2;
      showScreenshot(index);
      resourceScreenshotDialog.showModal();
    }, 'resource-screenshot-button');
    const image = screenshotPreview(shot, '');
    const frame = element('span', '', 'resource-screenshot-thumb');
    frame.append(image);
    image.addEventListener('error', () => frame.remove(), { once: true });
    open.append(frame, element('span', shot.title, 'resource-screenshot-label'));
    item.append(open);
    return item;
  }));
}

function showResourcePanel(panel) {
  resourcePanel = panel === 'examples' || panel === 'guide' ? panel : (resourceIntroAvailable ? 'intro' : 'guide');
  for (const key of ['intro', 'guide', 'examples']) {
    const active = resourcePanel === key;
    get('resource-' + key + '-tab').setAttribute('aria-pressed', String(active));
    get('resource-' + key).hidden = !active;
  }
}

function renderResourceExamples(entry) {
  const items = entry.examples ?? [];
  const list = get('resource-example-list');
  list.replaceChildren(...items.map(item => {
    const disclosure = element('details', '', 'resource-example');
    const summary = element('summary', item.title);
    const body = element('div', '', 'resource-example-body guide reader-body');
    const content = element('div');
    content.innerHTML = item.html;
    const copy = action('复制此用例', () => {
      void copyText('# ' + item.title + '\n\n' + item.body, '已复制此用例', '可粘贴给 Agent，按实际项目替换示例');
    }, 'button small');
    body.append(content, copy);
    disclosure.append(summary, body);
    return disclosure;
  }));
  get('resource-examples-tab').textContent = '用例与示例' + (items.length ? ' · ' + items.length : '');
  get('resource-example-empty').hidden = Boolean(items.length);
  get('resource-example-empty').textContent = archiveCurrent ? '这个条目还没有收录用例。' : '旧版服务无法读取这些用例，请打开新版技能库。';
}

function resourceCategory(entry, archive) {
  return (typeof entry.category === 'string' && entry.category.trim()) || archive.other;
}

function renderResourceFilters(kind, hidden) {
  const archive = archives[kind];
  const entries = archive.entries;
  const filters = get('resource-filters');
  filters.setAttribute('aria-label', archive.title + '分类');
  filters.hidden = hidden || !entries.length;
  if (filters.hidden) return;
  const counts = new Map();
  for (const entry of entries) {
    const name = resourceCategory(entry, archive);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names = [...counts.keys()].filter(name => name !== archive.other).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  if (counts.has(archive.other)) names.push(archive.other);
  filters.replaceChildren(...[null, ...names].map(name => {
    const label = name ?? archive.all;
    const button = action('', () => {
      if (name !== resourceGroup) {
        openResources(kind, null, 'guide', name);
        filters.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      }
    }, 'button resource-filter');
    button.setAttribute('aria-pressed', String(resourceGroup === name));
    button.setAttribute('aria-controls', 'resource-list');
    const count = element('span', String(name === null ? entries.length : counts.get(name)), 'resource-filter-count');
    count.setAttribute('aria-hidden', 'true');
    button.append(element('span', label), count);
    return button;
  }));
}

function openResources(kind, id = null, tab = null, group = null) {
  if (!fullCatalogReady) return waitForCatalog(() => openResources(kind, id, tab, group));
  navigate(() => {
    const archive = archives[kind];
    const entry = archive.entries.find(item => item.id === id);
    resourceGroup = archive.other && group && (!entry || resourceCategory(entry, archive) === group) &&
      archive.entries.some(item => resourceCategory(item, archive) === group) ? group : null;
    const visible = resourceGroup ? archive.entries.filter(item => resourceCategory(item, archive) === resourceGroup) : archive.entries;
    resourceId = id;
    search.value = '';
    category = null;
    showView(kind);
    const library = get('resource-library');
    library.dataset.kind = kind;
    get('resource-heading').textContent = archive.title;
    get('resource-count').textContent = visible.length + ' 项';
    get('resource-count').hidden = !archiveCurrent && archive.entries.length === 0;
    get('resource-stale').hidden = archiveCurrent;
    const list = get('resource-list');
    list.hidden = Boolean(entry);
    renderResourceFilters(kind, !archive.other || Boolean(entry));
    list.replaceChildren(...(entry ? [] : visible.map(item => resourceRow(item, kind, true))));
    const message = get('resource-message');
    message.hidden = !archiveCurrent || Boolean(entry) || (id === null && archive.entries.length > 0);
    message.textContent = id !== null ? '找不到这条记录，可以从列表重新选择。' : '这里还没有收录条目。';
    get('resource-detail').hidden = !entry;
    resourceIntroAvailable = Boolean(archive.other && (entry?.introHtml || entry?.screenshots?.length));
    const introLabel = kind === 'services' ? '服务介绍' : '工具介绍';
    get('resource-intro-tab').textContent = introLabel;
    get('resource-intro-tab').hidden = !resourceIntroAvailable;
    get('resource-intro').setAttribute('aria-label', introLabel);
    if (entry) {
      get('resource-back').textContent = '返回' + (resourceGroup ?? archive.title);
      get('resource-name').textContent = entry.name;
      get('resource-summary').textContent = entry.summary;
      get('resource-glyph').replaceChildren(resourceGlyph(entry, kind, 'detail-icon-tile'));
      const service = entry.type === 'service';
      const checked = entry.version ? '核对版本 ' + entry.version + ' · ' + entry.checkedAt : '核对日期 ' + entry.checkedAt;
      get('resource-version').textContent = service ? '在线服务 · ' + checked : checked;
      const primaryLink = get('resource-repo');
      primaryLink.href = service ? entry.website : entry.repository;
      primaryLink.textContent = service ? '打开官网' : '官方仓库';
      const secondaryLink = get('resource-install');
      const secondaryHref = service ? entry.documentation : entry.installGuide;
      secondaryLink.hidden = !secondaryHref;
      if (secondaryHref) secondaryLink.href = secondaryHref;
      else secondaryLink.removeAttribute('href');
      secondaryLink.textContent = service ? '官方文档' : (entry.commands ? '安装指南' : '在线资料');
      get('resource-copy').textContent = archive.copy;
      get('resource-copy').hidden = !entry.commands;
      const intro = get('resource-intro-body');
      intro.innerHTML = resourceIntroAvailable ? (entry.introHtml ?? '') : '';
      renderResourceScreenshots(entry);
      for (const link of intro.querySelectorAll('a[href^="https://"]')) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      get('resource-guide').innerHTML = entry.guideHtml;
      renderResourceExamples(entry);
    }
    showResourcePanel(entry ? tab : 'guide');
    focusPage(entry ? 'resource-name' : 'resource-heading');
  });
}

function openProjectControls(path) {
  navigate(() => {
    search.value = '';
    category = null;
    showView('project');
    renderCategories();
    renderSkillList(findSkills());
    showProjectControls(path);
    setNavOpen(false);
    window.scrollTo(0, 0);
  });
}

get('home-open').addEventListener('click', openHome);
get('browse-open').addEventListener('click', openHome);
get('skills-section-open').addEventListener('click', openHome);
get('directory-open').addEventListener('click', () => openDirectory(null));
get('home-pinned-open').addEventListener('click', () => openDirectory(pinnedCategory));
get('skip-main').addEventListener('click', event => {
  event.preventDefault();
  get('main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
});
get('directory-home').addEventListener('click', openHome);
get('gallery-open').addEventListener('click', () => openGallery());
get('explore-cases').addEventListener('click', () => openGallery());
get('collection-open').addEventListener('click', () => {
  const entry = allSkills.find(item => item.kind === 'collection');
  if (entry) openSkill(entry);
});
get('project-controls-open').addEventListener('click', () => openProjectControls());
for (const kind of Object.keys(archives)) get(kind + '-open').addEventListener('click', () => openResources(kind));
get('resource-back').addEventListener('click', () => openResources(view, null, 'guide', resourceGroup));
get('resource-intro-tab').addEventListener('click', () => navigate(() => showResourcePanel('intro')));
get('resource-guide-tab').addEventListener('click', () => navigate(() => showResourcePanel('guide')));
get('resource-examples-tab').addEventListener('click', () => navigate(() => showResourcePanel('examples')));
get('resource-copy').addEventListener('click', () => {
  const archive = archives[view];
  const entry = archive?.entries.find(item => item.id === resourceId);
  if (entry?.commands) void copyText(entry.commands, archive.copy.replace('复制', '已复制'), archive.copyHint);
});
window.addEventListener('open-project-controls', event => openProjectControls(event.detail));
for (const id of ['gallery-skill', 'gallery-origin', 'gallery-format']) {
  get(id).addEventListener('change', () => navigate(() => {
    shownCases = galleryPageSize;
    renderGallery();
  }, { replace: true }));
}
get('gallery-more').addEventListener('click', () => {
  const firstNew = shownCases;
  navigate(() => {
    shownCases += galleryPageSize;
    renderGallery();
  }, { replace: true });
  get('gallery-grid').children[firstNew]?.focus({ preventScroll: true });
});

function showPanel(name) {
  panel = name;
  if (panel !== 'cases') get('demo').replaceChildren();
  get('guide').hidden = panel !== 'guide';
  get('case-demo').hidden = panel !== 'cases';
  get('original').hidden = panel !== 'original';
  get('guide-tool').hidden = panel !== 'guide-tool';
  get('show-guide').setAttribute('aria-pressed', String(panel === 'guide'));
  get('show-cases').setAttribute('aria-pressed', String(panel === 'cases'));
  get('show-original').setAttribute('aria-pressed', String(panel === 'original'));
  get('show-guide-tool').setAttribute('aria-pressed', String(panel === 'guide-tool'));
  if (panel === 'guide-tool' && skill?.guideTool) {
    const frame = get('guide-tool-frame');
    if (frame.getAttribute('src') !== skill.guideTool.url) frame.src = skill.guideTool.url;
    frame.title = skill.guideTool.label ?? '官方中文选图指南';
    get('guide-tool-origin').href = skill.guideTool.officialUrl;
  }
}


function readerTools(id) {
  const body = get(id);
  const tools = get('reader-tools-template').content.firstElementChild.cloneNode(true);
  body.before(tools);
  const outline = tools.querySelector('.reader-outline');
  const nav = tools.querySelector('.reader-toc');
  outline.addEventListener('keydown', event => {
    if (event.key === 'Escape' && outline.open) {
      outline.open = false;
      outline.querySelector('summary').focus();
    }
  });
  const input = tools.querySelector('input');
  const status = tools.querySelector('.reader-status');
  const previous = tools.querySelector('.reader-prev');
  const next = tools.querySelector('.reader-next');
  const allKey = id + '-results';
  const currentKey = id + '-current';
  let ranges = [];
  let cursor = -1;

  function scrollToMatch() {
    const range = ranges[cursor];
    const target = range?.startContainer.parentElement;
    target?.scrollIntoView({ block: 'center' });
    if (range && globalThis.Highlight) CSS.highlights?.set(currentKey, new Highlight(range));
    status.textContent = ranges.length ? (cursor + 1) + ' / ' + ranges.length + (ranges.length === 150 ? '+' : '') : '';
  }

  function find(scroll = false) {
    const needle = input.value.trim().toLocaleLowerCase('zh-CN');
    ranges = [];
    cursor = -1;
    if (needle) {
      const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let node;
      while (ranges.length < 150 && (node = walk.nextNode())) {
        if (node.parentElement.closest('button')) continue;
        const original = node.data;
        const haystack = original.toLocaleLowerCase('zh-CN');
        let at = haystack.indexOf(needle);
        while (at >= 0 && at + needle.length <= original.length && ranges.length < 150) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + needle.length);
          ranges.push(range);
          at = haystack.indexOf(needle, at + needle.length);
        }
      }
    }
    CSS.highlights?.delete(allKey);
    CSS.highlights?.delete(currentKey);
    if (ranges.length && globalThis.Highlight) CSS.highlights?.set(allKey, new Highlight(...ranges));
    previous.disabled = next.disabled = !ranges.length;
    status.textContent = needle ? ranges.length ? ranges.length + ' 处匹配' : '未找到' : '';
    if (scroll && ranges.length) {
      cursor = 0;
      scrollToMatch();
    }
  }

  function step(delta) {
    if (!ranges.length) return;
    if (cursor < 0) cursor = delta > 0 ? 0 : ranges.length - 1;
    else cursor = (cursor + delta + ranges.length) % ranges.length;
    scrollToMatch();
  }

  input.addEventListener('input', () => find());
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
  });
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));

  function update() {
    const headings = body.querySelectorAll('h1,h2,h3,h4,h5,h6');
    nav.replaceChildren(...[...headings].map(heading =>
      action(heading.textContent.trim(), () => {
        outline.open = false;
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: 'start' });
      },
        'reader-heading reader-level-' + heading.tagName.slice(1))));
    outline.open = false;
    outline.hidden = !headings.length;
    tools.hidden = !body.textContent.trim();
    for (const pre of body.querySelectorAll('pre')) {
      if (pre.parentElement.classList.contains('code-sample')) continue;
      const sample = element('div', '', 'code-sample');
      pre.before(sample);
      const copy = action('复制代码', () => copyText(pre.textContent, '已复制代码'), 'button small copy-code');
      sample.append(copy, pre);
    }
    input.value = '';
    find();
  }
  return { update, tools };
}

const guideReader = readerTools('guide-body');
const sourceReader = readerTools('original-body');
get('original-raw').addEventListener('toggle', () => {
  const raw = get('original-raw');
  sourceReader.tools.hidden = raw.open || !get('original-body').textContent.trim();
  get('original-body').hidden = raw.open;
});
get('copy-original-raw').addEventListener('click', () => {
  if (originalDocument) void copyText(originalDocument.text, '已复制纯文本');
});

function scrollOriginal(hash) {
  if (!hash) return;
  const anchor = decodeURIComponent(hash.slice(1));
  const headings = get('original-body').querySelectorAll('h1, h2, h3, h4, h5, h6');
  const target = [...headings].find((heading) => heading.textContent.trim().toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s_-]/gu, '').replace(/\s+/g, '-') === anchor);
  target?.scrollIntoView({ block: 'start' });
}

function renderOriginal() {
  const { translation, translationPath, path, text, html, image } = originalDocument;
  const chinese = Boolean(translation) && originalLanguage === 'zh-CN';
  const body = get('original-body');
  const raw = get('original-raw');
  get('original-path').textContent = path;
  get('document-languages').hidden = !translation;
  get('translation-missing').hidden = Boolean(translation) || !translationPath;
  get('show-translation').setAttribute('aria-pressed', String(chinese));
  get('show-source-text').setAttribute('aria-pressed', String(!chinese));
  body.lang = chinese ? 'zh-CN' : '';
  raw.hidden = chinese || html === null || Boolean(image);
  raw.open = false;
  body.replaceChildren();
  if (image) {
    const picture = element('img');
    picture.src = image;
    picture.alt = originalFile.split('/').at(-1);
    body.append(picture);
  } else if (chinese) body.innerHTML = translation.html;
  else if (html === null) body.append(element('pre', text));
  else {
    body.innerHTML = html;
    get('original-text').textContent = text;
  }
  body.hidden = false;
  sourceReader.update();
  if (panel === 'original') scrollOriginal(originalHash);
}

async function loadOriginal(filename = 'SKILL.md', hash = '') {
  const selected = skill;
  const request = ++originalRequest;
  const status = get('original-status');
  originalDocument = undefined;
  originalFile = filename;
  originalHash = hash;
  get('original-back').hidden = filename === 'SKILL.md';
  get('original-path').textContent = filename === 'SKILL.md' ? selected.source.path ?? '' : '';
  get('original-body').replaceChildren();
  sourceReader.update();
  get('original-raw').hidden = true;
  get('document-languages').hidden = true;
  get('translation-missing').hidden = true;
  if (!selected.source.path) {
    status.textContent = selected.source.issue;
    return;
  }
  status.textContent = '正在读取原始文件…';
  const params = new URLSearchParams({ skill: selected.id, file: filename });
  try {
    const response = await fetch(`/api/source?${params}`);
    if (!response.ok) throw new Error(await response.text());
    const original = await response.json();
    if (skill !== selected || request !== originalRequest) return;
    originalDocument = original;
    status.textContent = '';
    renderOriginal();
  } catch (error) {
    if (skill === selected && request === originalRequest) {
      status.textContent = `无法读取 ${filename}：${error.message}`;
    }
  }
}

function renderDetail() {
  get('skill-name').textContent = skill.name;
  get('skill-category').textContent = skill.category;
  get('skill-glyph').replaceChildren(skillGlyph(skill, 'detail-icon-tile'));
  get('skill-summary').textContent = skill.summary;
  const tokenMeter = get('skill-tokens');
  tokenMeter.hidden = !Number.isInteger(skill.inputTokens);
  get('skill-token-count').textContent = tokenMeter.hidden ? '' : `≈ ${tokenFormat.format(skill.inputTokens)}`;
  const tags = get('skill-tags');
  tags.hidden = !skill.tags.length;
  tags.replaceChildren(...skill.tags.map((tag) => element('span', tag, 'tag')));
  get('guide-body').innerHTML = skill.guideHtml;
  guideReader.update();
  const sourceIssue = get('source-issue');
  sourceIssue.hidden = !skill.source.issue;
  sourceIssue.textContent = skill.source.issue ?? '';
  copySkill.disabled = !skill.source.path;
  copySkill.title = skill.source.path ?? '';
  get('show-guide-tool').hidden = !skill.guideTool;
  get('show-guide-tool').textContent = skill.guideTool?.label ?? '官方选图指南';
  get('guide-tool-title').textContent = skill.guideTool?.heading ?? '按需求选图';
  setLinkLabel(get('guide-tool-origin'), skill.guideTool?.linkLabel ?? '官网场景指南');
  renderRelease();
  if (view === 'skill') renderCases();
}

function renderRelease() {
  get('github-update').hidden = !skill?.update;
  if (!skill?.update) return;
  const state = releaseState(skill.id);
  const local = state.data ?? skill.update;
  const newest = state.data?.latest;
  const commit = skill.update.kind === 'commit';
  const tag = skill.update.kind === 'tag';
  const versionLabel = (version, packageVersion) => commit
    ? `${packageVersion ? `${packageVersion} · ` : ''}${version.slice(0, 8)}`
    : tag ? `${packageVersion ?? `提交 ${version.slice(0, 8)}`}` : `v${version}`;
  get('latest-label').textContent = commit ? '上游最新提交' : tag ? '上游发布版' : '上游稳定版';
  get('release-date-label').textContent = commit ? '上游最近修改' : '上游最近发布';
  get('installed-version').textContent = local.localVersion ? versionLabel(local.localVersion, local.packageVersion)
    : local.mainMatches ? (local.state === 'incomplete' ? '主文档一致，包不完整' : '主文档一致，包有差异') : local.installed ? '版本未知' : '未安装';
  get('latest-version').textContent = newest ? versionLabel(newest.version, newest.packageVersion) : '—';
  get('release-date').textContent = newest ? releaseDate.format(new Date(newest.publishedAt)) : '—';
  get('release-link').href = newest?.releaseUrl ?? (commit ? skill.update.repository : 'https://github.com/tt-a1i/archify/releases');
  setLinkLabel(get('release-link'), commit ? '官方提交' : 'GitHub 发布');
  const check = get('check-release');
  const apply = get('apply-release');
  check.disabled = state.busy;
  apply.disabled = state.busy;
  apply.hidden = !((commit || tag) ? ['different', 'modified', 'incomplete', 'missing'] : ['available', 'missing']).includes(state.data?.state);
  if (newest) apply.textContent = (commit || tag) ? `启用官方版 ${versionLabel(newest.version, newest.packageVersion)}`
    : `${local.installed ? '更新到' : '安装'} ${versionLabel(newest.version)}`;
  get('release-status').textContent = state.message;
  get('release-label').textContent = '版本 · ' + get('installed-version').textContent;
  const notice = get('release-notice');
  notice.hidden = apply.hidden && !state.busy;
  notice.textContent = state.busy ? '检查中' : '有可处理版本';
}

async function readJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

async function checkRelease() {
  const selected = skill;
  const state = releaseState(selected.id);
  if (state.busy) return;
  state.checked = true;
  state.busy = true;
  state.message = selected.update.kind === 'commit' ? '正在检查官方提交与技能包…'
    : selected.update.kind === 'tag' ? '正在检查官方发布与技能包…' : '正在检查官方稳定版…';
  renderRelease();
  try {
    state.data = await readJson(`/api/github-update/${selected.id}`);
    state.message = {
      available: '有新版本。升级会在技能库内启用新版本，保留现有说明、案例、演示和译文。',
      current: selected.update.kind === 'commit' ? '本机技能包与官方最新提交一致。'
        : selected.update.kind === 'tag' ? '本机技能包与官方最新发布一致。' : '本机已是最新稳定版。',
      'current-extra': '本机官方文件与最新提交一致。',
      missing: selected.update.kind === 'commit' || selected.update.kind === 'tag'
        ? '可以在技能库中启用完整官方包。' : '可以从 GitHub 安装 Archify。',
      ahead: '本机版本高于官方最新稳定版。',
      unknown: '本机版本无法确认，请检查技能目录中的 skill-release.json。',
      incomplete: '主文档已核对，但本机安装缺少官方包中的其他文件。可在技能库中启用完整官方版，原安装会保留。',
      modified: '本机内容与最新官方包不同。可在技能库中启用官方版，原安装会保留。',
      different: '本机和官方提交不同。可在技能库中启用官方版，原版本会保留。',
    }[state.data.state];
    if (state.data.extraFileCount) {
      state.message += ` 技能目录还有 ${state.data.extraFileCount} 个额外文件（如 ${state.data.extraFiles.join('、')}），它们未由技能库校验。`;
    }
  } catch (error) {
    state.data = undefined;
    state.message = `检查失败：${error.message} 可以再次点击「检查更新」。`;
  } finally {
    state.busy = false;
    if (skill?.id === selected.id) renderRelease();
  }
}

async function applyRelease() {
  const selected = skill;
  const state = releaseState(selected.id);
  const version = state.data?.latest.version;
  if (!version || state.busy) return;
  const kind = selected.update.kind;
  const label = kind === 'commit' ? version.slice(0, 8)
    : kind === 'tag' ? `${state.data.latest.packageVersion ?? `提交 ${version.slice(0, 8)}`}` : `v${version}`;
  state.busy = true;
  state.message = `正在从 GitHub 下载并校验 ${label}…`;
  renderRelease();
  try {
    state.data = await readJson(`/api/github-update/${selected.id}?version=${encodeURIComponent(version)}`, { method: 'POST' });
    const data = await readJson('/api/catalog');
    if (Array.isArray(data.pinned)) pinnedIds = data.pinned;
    const active = data.skills.find((entry) => entry.id === selected.id);
    if (!active?.source.path) throw new Error(`更新已完成。请刷新页面，重新读取 ${selected.name} 文件。`);
    const index = allSkills.findIndex((entry) => entry.id === active.id);
    allSkills[index] = active;
    state.message = `已启用 ${label}。说明、案例、演示和译文均保留。`;
    if (skill?.id === active.id) {
      const caseId = example?.id;
      const filename = originalFile;
      skill = active;
      example = active.cases.find((item) => item.id === caseId) ?? active.cases[0];
      demo = example?.demos[0];
      renderSkillList(findSkills());
      renderDetail();
      if (view === 'skill' && panel === 'original') void loadOriginal(filename);
      if (view === 'home') renderHome();
      if (view === 'gallery') renderGallery();
      if (view === 'directory') renderDirectory();
    }
  } catch (error) {
    state.message = `更新状态：${error.message}`;
  } finally {
    state.busy = false;
    if (skill?.id === selected.id) renderRelease();
  }
}


function setCaseDirectory(open) {
  get('case-directory').hidden = !open;
  get('case-demo').classList.toggle('directory-open', open);
  get('case-directory-toggle').setAttribute('aria-expanded', String(open));
}

function variantLabel(asset, index) {
  if (asset.label) return asset.label;
  const name = asset.filename.toLowerCase();
  if (/dark/.test(name)) return '深色版';
  if (/light/.test(name)) return '浅色版';
  if (/animat|motion/.test(name)) return '动效版';
  if (/explain|comment|annotat/.test(name)) return '讲解版';
  if (!index && asset.kind === 'html') return example.demos.some(item => /深色|dark/i.test(item.label ?? item.filename)) ? '浅色' : '默认版';
  return mediaLabel(asset) + ' ' + (index + 1);
}

function selectExample(item) {
  if (example !== item) get('case-details').open = false;
  example = item;
  demo = item?.demos[0];
}

function renderCases() {
  const cases = skill.cases;
  const grouped = cases.some((item) => item.type);
  const types = grouped ? [...new Set(cases.map((item) => item.type ?? '其他'))] : [];
  const canFilterOwn = grouped && cases.some((item) => !item.officialUrl);
  const values = ['', ...types, ...(canFilterOwn ? [ownCasesFilter] : [])];
  if (!values.includes(caseType)) caseType = '';
  get('case-filter').hidden = !grouped;
  caseList.classList.toggle('case-list-grouped', grouped);
  caseTypePicker.replaceChildren(...values.map((value) => new Option(
    value === ownCasesFilter ? '我的案例' : value || '全部图型', value,
  )));
  caseTypePicker.value = caseType;
  const visible = cases.filter((item) => {
    if (caseType === ownCasesFilter) return !item.officialUrl;
    return !caseType || (item.type ?? '其他') === caseType;
  });
  const count = get('case-count');
  count.hidden = !grouped;
  count.textContent = caseType ? `${visible.length} / ${cases.length} 条` : `${cases.length} 条`;
  if (!visible.includes(example)) selectExample(visible[0]);
  const makeOption = (item) => option(item.title, example === item, () => navigate(() => {
    selectExample(item);
    explicitCase = true;
    renderCases();
    caseList.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }), grouped && !item.officialUrl && caseType !== ownCasesFilter ? '我的案例' : '');
  const nodes = grouped && !caseType ? types.flatMap((type) => [
    element('h3', type, 'case-group'),
    ...visible.filter((item) => (item.type ?? '其他') === type).map(makeOption),
  ]) : visible.map(makeOption);
  const scroll = caseList.scrollTop;
  caseList.replaceChildren(...nodes);
  if (!visible.length) caseList.append(element('p', '还没有使用案例。', 'muted'));
  caseList.scrollTop = scroll;
  if (grouped && example && !get('case-directory').hidden) {
    const selected = caseList.querySelector('[aria-pressed="true"]');
    const position = selected.getBoundingClientRect();
    const viewport = caseList.getBoundingClientRect();
    if (position.top < viewport.top || position.bottom > viewport.bottom) {
      caseList.scrollTop += position.top - viewport.top - 10;
    }
  }
  const detail = get('case-details');
  detail.hidden = !example;
  get('case-position').textContent = example ? String(cases.indexOf(example)+1).padStart(2,'0') + ' / ' + cases.length + ' · 本地案例' : '暂无案例';
  copyCase.hidden = !example;
  get('case-prompt').textContent = example?.prompt ?? '';
  copyCase.disabled = !skill.source.path;
  if (panel === 'cases') renderDemo();
}

function preview(asset, title) {
  if (!asset) {
    return element('p', example ? '此案例还没有演示。' : '选择案例后查看演示。', 'empty-demo');
  }
  if (asset.kind === 'html') {
    const frame = element('iframe');
    frame.title = `${title}演示`;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = asset.url;
    return frame;
  }
  if (asset.kind === 'video') {
    const video = element('video');
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.setAttribute('aria-label', title);
    video.src = asset.url;
    return video;
  }
  const image = element('img');
  image.alt = title;
  image.src = asset.url;
  return image;
}

function renderDemo() {
  get('demo-title').textContent = example?.title ?? '本地演示';
  const stage = get('demo');
  if (stage.dataset.asset === (demo?.url ?? '') && stage.childElementCount) {
    // An unchanged stage can keep a running demo instead of starting over.
  } else if (demo?.kind === 'html') {
    const poster = element('div', '', 'demo-poster');
    if (demo.preview) {
      const thumbnail = element('img');
      thumbnail.alt = '';
      thumbnail.decoding = 'async';
      thumbnail.addEventListener('error', () => thumbnail.remove(), { once: true });
      thumbnail.src = demo.preview;
      poster.append(thumbnail);
    }
    const launch = action('', () => {
      const frame = preview(demo, example.title);
      stage.replaceChildren(frame);
      frame.focus();
    }, 'button demo-launch');
    launch.append(interfaceIcon('play'), element('span', '运行演示'));
    poster.append(launch);
    stage.replaceChildren(poster);
  } else {
    stage.replaceChildren(preview(demo, example?.title));
  }
  stage.dataset.asset = demo?.url ?? '';
  stage.dataset.kind = demo?.kind ?? 'empty';
  get('demo-format').textContent = demo?.format ?? '';
  const source = get('demo-origin');
  source.hidden = !example?.officialUrl;
  if (example?.officialUrl) source.href = example.officialUrl;
  const credit = get('demo-credit');
  credit.hidden = !example?.officialUrl || !skill.credit;
  credit.replaceChildren();
  if (!credit.hidden) {
    const author = element('a', skill.credit.name);
    author.href = skill.credit.url;
    author.target = '_blank';
    author.rel = 'noopener noreferrer';
    const license = element('a', skill.credit.license);
    license.href = skill.credit.licenseUrl;
    license.target = '_blank';
    license.rel = 'noopener noreferrer';
    credit.append('作品：', author, ' · ', license);
  }
  const assets = example?.demos ?? [];
  const picker = get('demo-picker');
  picker.hidden = assets.length < 2;
  picker.replaceChildren(...assets.map((asset,index) => {
    const button = action(variantLabel(asset,index), () => navigate(() => {
      demo = asset;
      explicitCase = true;
      renderDemo();
      picker.children[index]?.focus({ preventScroll: true });
    }), 'workbench-chip');
    button.setAttribute('aria-pressed', String(asset === demo));
    return button;
  }));
  get('expand-demo').hidden = !demo;
}

function expandDemo() {
  get('expanded-title').textContent = example.title;
  get('expanded-demo').replaceChildren(preview(demo, example.title));
  demoDialog.showModal();
}

function toast(title, subtitle = '已写入剪贴板') {
  const status = get('toast');
  clearTimeout(toastTimer);
  const badge = element('span', '', 'toast-icon');
  badge.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M20 6 9 17l-5-5');
  svg.append(path);
  badge.append(svg);
  const copyBlock = element('div', '', 'toast-copy');
  copyBlock.append(element('strong', title), element('span', subtitle));
  status.replaceChildren(badge, copyBlock);
  status.classList.add('visible');
  toastTimer = setTimeout(() => {
    status.classList.remove('visible');
    status.replaceChildren();
  }, 3600);
}

function interfaceIcon(name) {
  const icons = {
    copy: 'M9 5H6a2 2 0 0 0-2 2v11m7-12h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z',
    check: 'm5 12 4 4L19 6',
    arrow: 'm9 6 6 6-6 6',
    play: 'm9 5 11 7-11 7z',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  for (const [key, value] of Object.entries({ class: 'icon', viewBox: '0 0 24 24', width: '16', height: '16',
    fill: 'none', stroke: 'currentColor', 'stroke-width': '1.65', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
    svg.setAttribute(key, value);
  }
  path.setAttribute('d', icons[name]);
  svg.append(path);
  return svg;
}

function skillCopyButton(entry, className) {
  let timer;
  const button = action('', async () => {
    const active = allSkills.find(item => item.id === entry.id) ?? entry;
    if (!await copySkillInstruction(active, false)) return;
    get('copy-announcement').textContent = '已复制技能指令：' + active.name;
    clearTimeout(timer);
    button.dataset.copied = 'true';
    button.replaceChildren(interfaceIcon('check'), element('span', '已复制'));
    timer = setTimeout(() => {
      delete button.dataset.copied;
      button.replaceChildren(interfaceIcon('copy'), element('span', '复制'));
    }, 1600);
  }, className);
  button.setAttribute('aria-label', '复制技能指令 · ' + entry.name);
  button.disabled = !entry.source.path;
  button.title = entry.source.path ? '复制技能指令' : (entry.source.issue ?? '技能原件不可用');
  button.append(interfaceIcon('copy'), element('span', '复制'));
  return button;
}

function skillInstruction(entry) {
  const path = entry?.source.path;
  if (!path) return '';
  return `请先读取本机文件“${path}”，按该技能的说明完成本次任务。需要配套脚本或参考资料时，从 SKILL.md 所在目录读取。`;
}

function copySkillInstruction(entry, showToast = true) {
  const instruction = skillInstruction(entry);
  if (instruction) return copyText(instruction, '已复制技能指令', '可粘贴到本机 Agent 对话', showToast);
}

function copyCurrentCase() {
  const instruction = skillInstruction(skill);
  if (!instruction || !example) return;
  const input = example.inputPath ? `\n\n案例输入文件：${example.inputPath}\n请保留原件，在工作目录中使用副本。` : '';
  return copyText(`${instruction}${input}\n\n${example.prompt}`, '已复制此案例', '可粘贴到本机 Agent 对话');
}

async function copyText(text, title, subtitle, showToast = true) {
  try {
    if (!navigator.clipboard) throw new Error('当前浏览器未提供剪贴板接口。');
    await navigator.clipboard.writeText(text);
    if (showToast) toast(title, subtitle);
    return true;
  } catch (error) {
    get('clipboard-issue').textContent = `浏览器未能写入剪贴板（${error.message}）。下方指令已选中，可按 Ctrl+C 复制。`;
    const field = get('clipboard-text');
    field.value = text;
    clipboardDialog.showModal();
    field.select();
  }
}

function updateSearch() {
  if (!fullCatalogReady) return waitForCatalog(updateSearch);
  const replace = view === 'gallery' && history.state?.typing === true;
  navigate(() => {
    if (!replace) resetGalleryFilters();
    category = null;
    renderResults();
    window.scrollTo(0, 0);
  }, { replace, typing: true });
}
search.addEventListener('input', event => { if (!event.isComposing) updateSearch(); });
search.addEventListener('compositionend', updateSearch);
get('case-directory-toggle').addEventListener('click', () => {
  const open = get('case-directory').hidden;
  setCaseDirectory(open);
  if (open) get('cases').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
});
caseTypePicker.addEventListener('change', () => navigate(() => {
  caseType = caseTypePicker.value;
  caseList.scrollTop = 0;
  renderCases();
  explicitCase = Boolean(example);
}, { replace: true }));
get('check-release').addEventListener('click', checkRelease);
get('apply-release').addEventListener('click', applyRelease);
get('show-guide').addEventListener('click', () => navigate(() => showPanel('guide')));
get('show-cases').addEventListener('click', () => navigate(() => { showPanel('cases'); renderDemo(); }));
get('show-guide-tool').addEventListener('click', () => navigate(() => showPanel('guide-tool')));
get('show-original').addEventListener('click', () => navigate(() => {
  originalLanguage = 'zh-CN';
  showPanel('original');
  void loadOriginal();
}));
get('original-back').addEventListener('click', () => navigate(() => { void loadOriginal(); }));
get('show-translation').addEventListener('click', () => {
  originalLanguage = 'zh-CN';
  renderOriginal();
});
get('show-source-text').addEventListener('click', () => {
  originalLanguage = 'source';
  renderOriginal();
});
get('copy-translation').addEventListener('click', () => {
  if (!originalDocument?.translationPath) return;
  const { path, translationPath } = originalDocument;
  const instruction = `请读取“${path}”，将整份文档翻译为简体中文，保存到“${translationPath}”。保留 Markdown 结构、链接地址、命令、代码和路径，只翻译说明文字。请保留原文件。目标目录不存在时请先创建目录。完成后核对标题、代码块和链接是否齐全。`;
  void copyText(instruction, '已复制翻译指令');
});
get('original-body').addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (!link) return;
  const base = new URL(originalFile.split('/').map(encodeURIComponent).join('/'), 'https://skill.local/');
  const destination = new URL(link.getAttribute('href'), base);
  if (destination.origin !== base.origin) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return;
  }
  event.preventDefault();
  const filename = decodeURIComponent(destination.pathname.slice(1));
  if (filename === originalFile && destination.hash) scrollOriginal(destination.hash);
  else navigate(() => { void loadOriginal(filename, destination.hash); });
});
get('pin-skill').addEventListener('click', () => {
  if (skill && skill.kind !== 'collection') void togglePin(skill);
});
get('pin-collection').addEventListener('click', () => {
  if (skill?.kind === 'collection') void togglePin(skill);
});
copySkill.addEventListener('click', () => copySkillInstruction(skill));
copyCase.addEventListener('click', copyCurrentCase);
get('expand-demo').addEventListener('click', expandDemo);
demoDialog.addEventListener('close', () => get('expanded-demo').replaceChildren());

document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const active = document.activeElement;
    const typing = active && (active.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName));
    if (!typing) {
      event.preventDefault();
      search.focus();
      search.select();
    }
  } else if (event.key === 'Escape' && navToggle?.getAttribute('aria-expanded') === 'true' && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    setNavOpen(false);
    navToggle.focus();
  } else if (event.key === 'Escape' && view === 'skill' && panel === 'cases'
    && !get('case-directory').hidden && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    setCaseDirectory(false);
    get('case-directory-toggle').focus();
  } else if (event.key === 'Escape' && document.activeElement === search) {
    if (search.value) {
      search.value = '';
      updateSearch();
    } else {
      search.blur();
    }
  }
});

function acceptCatalog(data) {
  if (!data.homeOnly) {
    archiveCurrent = data.archiveFormat === 1;
    for (const [kind, archive] of Object.entries(archives)) archive.entries = data[kind] ?? [];
    fullCatalogReady = true;
  }
  allSkills.splice(0, allSkills.length, ...data.skills);
  if (!routeReady && Array.isArray(data.pinned)) pinnedIds = data.pinned;
  for (const id of ['ui-notes', 'style-atlas', 'awwwards', 'vllm-recipes']) {
    applyOfficialIcon(get(id + '-bookmark').querySelector('.option-row'), data.manualIcons?.[id]);
  }
  if (catalogCount) {
    catalogCount.textContent = allSkills.length + ' 项';
    catalogCount.hidden = !allSkills.length || Object.hasOwn(archives, view);
  }
  const issues = get('catalog-issues');
  issues.hidden = !data.errors.length;
  issues.querySelector('ul').replaceChildren(...data.errors.map(error => element('li', error)));
  get('collection-open').hidden = !allSkills.some(entry => entry.kind === 'collection');
}

function loadFullCatalog() {
  if (fullCatalogReady) return Promise.resolve();
  fullCatalogRequest ??= readJson('/api/catalog').then(acceptCatalog).finally(() => { fullCatalogRequest = undefined; });
  return fullCatalogRequest;
}

function waitForCatalog(open) {
  const ticket = ++navigationTicket;
  const status = get('catalog-pending');
  status.textContent = '载入中…';
  status.hidden = false;
  void loadFullCatalog().then(() => {
    if (ticket !== navigationTicket) return;
    status.hidden = true;
    open();
  }).catch(() => {
    if (ticket === navigationTicket) status.textContent = '载入失败，请重试';
  });
}

try {
  // A deep link needs complete data; the default view can paint and copy from the index.
  const url = location.search ? '/api/catalog' : '/api/catalog?mode=home';
  acceptCatalog(await readJson(url));
  history.scrollRestoration = 'manual';
  routeReady = true;
  restoreLocation();
  if (!fullCatalogReady) requestAnimationFrame(() => requestAnimationFrame(() => {
    const warm = () => void loadFullCatalog().catch(() => {});
    if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 550 });
    else setTimeout(warm, 150);
  }));
  window.addEventListener('popstate', event => restoreLocation(event.state));
  window.addEventListener('scrollend', saveScroll);
  window.addEventListener('pagehide', saveScroll);
} catch (error) {
  get('page-state').textContent = '无法读取技能库：' + error.message;
}
