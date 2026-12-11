import { createReadStream } from 'node:fs';
import { execFile } from 'node:child_process';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { countTokens } from 'gpt-tokenizer/encoding/o200k_base';
import MarkdownIt from 'markdown-it';
import { parse as parseToml } from 'smol-toml';
import { archifyUpdates, installedArchify, resolveArchifyFolder } from './archify-updates.mjs';
import { showMeUpdates, installedShowMe, resolveShowMeFolder, unslopUpdates, installedUnslop, resolveUnslopFolder, websiteRebuildUpdates, installedWebsiteRebuild, resolveWebsiteRebuildFolder, ponytailUpdates, installedPonytail, resolvePonytailFolder } from './github-skill-updates.mjs';
import { diagramUpdates, installedDiagram, resolveDiagramFolder } from './diagram-updates.mjs';
import { createLarkCollection } from './lark-collection.mjs';
import { migrateLark } from './lark-migration.mjs';
import { createProjectControls } from './project-controls.mjs';
import { createPreferences } from './preferences.mjs';
import { instanceInfo } from './instance-info.mjs';
import { createScreenshotCache } from './local-screenshots.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const identity = await instanceInfo(root);
const screenshotCache = createScreenshotCache(identity.root);
const skillRoot = join(root, 'skills');
const archifyEntry = join(skillRoot, 'archify');
const showMeEntry = join(skillRoot, 'show-me');
const unslopEntry = join(skillRoot, 'unslop');
const diagramEntry = join(skillRoot, 'diagram-design-cn');
const websiteRebuildEntry = join(skillRoot, 'website-rebuild');
const ponytailEntry = join(skillRoot, 'ponytail');
const updates = new Map([
  ['archify', archifyUpdates(archifyEntry)],
  ['show-me', showMeUpdates(showMeEntry)],
  ['unslop', unslopUpdates(unslopEntry)],
  ['diagram-design-cn', diagramUpdates(diagramEntry)],
  ['website-rebuild', websiteRebuildUpdates(websiteRebuildEntry)],
  ['ponytail', ponytailUpdates(ponytailEntry)],
]);
const lark = createLarkCollection(root);
const projectControls = createProjectControls();
const preferences = createPreferences(root);
let globalMigrationBusy = false;
const webRoot = join(root, 'app', 'web');
const markdown = new MarkdownIt({ html: false });
const introMarkdown = new MarkdownIt({ html: false }).disable('image');
const order = new Intl.Collator('zh-CN', { numeric: true });
const tokenOptions = { disallowedSpecial: new Set() };
const execFileAsync = promisify(execFile);
const missing = (error) => error.code === 'ENOENT' || error.code === 'ENOTDIR';
const sourceTypes = new Set(['.md', '.json', '.txt', '.yaml', '.yml', '.js', '.mjs', '.ts', '.py', '.sh', '.ps1', '.html', '.css', '.drawio', '.mmd', '.puml', '.excalidraw']);
const sourceImages = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
const demoKinds = new Map([
  ['.html', 'html'], ['.png', 'image'], ['.jpg', 'image'], ['.jpeg', 'image'],
  ['.webp', 'image'], ['.gif', 'image'], ['.svg', 'image'],
  ['.mp4', 'video'], ['.webm', 'video'],
]);
const mediaTypes = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'], ['.gif', 'image/gif'], ['.svg', 'image/svg+xml'], ['.ico', 'image/x-icon'],
  ['.mp4', 'video/mp4'], ['.webm', 'video/webm'], ['.woff2', 'font/woff2'],
]);

async function directoryEntries(path) {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

async function sourceFile(folder) {
  try {
    const source = folder === archifyEntry ? await resolveArchifyFolder(folder)
      : folder === showMeEntry ? await resolveShowMeFolder(folder)
        : folder === unslopEntry ? await resolveUnslopFolder(folder)
          : folder === diagramEntry ? await resolveDiagramFolder(folder)
            : folder === websiteRebuildEntry ? await resolveWebsiteRebuildFolder(folder)
              : folder === ponytailEntry ? await resolvePonytailFolder(folder) : join(folder, 'source');
    const path = await realpath(join(source, 'SKILL.md'));
    if (!(await stat(path)).isFile()) throw new Error('source/SKILL.md 应为文件。');
    return { path };
  } catch (error) {
    if (missing(error)) return { issue: '缺少 source/SKILL.md，请先放入技能文件。' };
    throw error;
  }
}

async function readCases(folder, skillId, homeOnly) {
  const [entries, demoEntries] = await Promise.all([
    directoryEntries(join(folder, 'examples')), directoryEntries(join(folder, 'demos')),
  ]);
  const files = entries.filter((entry) => entry.isFile() && extname(entry.name) === '.md');
  const demos = demoEntries.filter((entry) => entry.isFile() && demoKinds.has(extname(entry.name).toLowerCase()));
  const demoFiles = new Set(demos.map(({ name }) => name));
  const demoUrl = (name) => `/demos/${encodeURIComponent(skillId)}/${encodeURIComponent(name)}`;
  const demosByCase = new Map();
  for (const { name: filename } of demos.sort((a, b) => order.compare(a.name, b.name))) {
    const ext = extname(filename);
    const id = filename.slice(0, -ext.length);
    const kind = demoKinds.get(ext.toLowerCase());
    const poster = id + '.preview.png';
    const assets = demosByCase.get(id) ?? [];
    assets.push({ filename, kind, format: ext.slice(1).toUpperCase(), url: demoUrl(filename),
      preview: kind === 'html' && demoFiles.has(poster) ? demoUrl(poster) : undefined });
    demosByCase.set(id, assets);
  }
  return Promise.all(files.sort((a, b) => order.compare(a.name, b.name)).map(async ({ name }) => {
    const id = name.slice(0, -3);
    const assets = demosByCase.get(id) ?? [];
    if (homeOnly) return { id, demos: assets };
    const text = (await readFile(join(folder, 'examples', name), 'utf8')).trim();
    const heading = /^#\s+([^\r\n]+)(?:\r?\n|$)/.exec(text);
    if (!heading || !text.slice(heading[0].length).trim()) {
      throw new Error(`examples/${name} 需要一级标题和案例提示词。`);
    }
    return {
      id,
      title: heading[1].trim(),
      prompt: text.slice(heading[0].length).trim(),
      demos: assets,
    };
  }));
}

async function readSkill(id, homeOnly = false) {
  const folder = join(skillRoot, id);
  const [raw, guide, source, cases] = await Promise.all([
    readFile(join(folder, 'skill.json'), 'utf8'),
    homeOnly ? null : readFile(join(folder, 'GUIDE.md'), 'utf8'),
    sourceFile(folder),
    readCases(folder, id, homeOnly),
  ]);
  const { name, summary, category, tags = [], officialCases = {}, officialGuide, caseTypes = {}, caseInputs = {}, caseDemos = {}, demoLabels = {}, attribution } = JSON.parse(raw.replace(/^\uFEFF/, ''));
  if (![name, summary, category].every((value) => typeof value === 'string' && value.trim())
    || !Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string' || !tag.trim())) {
    throw new Error('skill.json 需要 name、summary、category 和有效的 tags。');
  }
  if (homeOnly) {
    const cover = cases.find(item => item.demos.some(asset => asset.preview || asset.kind === 'image'));
    const asset = cover?.demos.find(item => item.preview) ?? cover?.demos.find(item => item.kind === 'image');
    const cards = asset ? [{ id: cover.id, demos: [{ kind: asset.kind, url: asset.url, preview: asset.preview }] }] : [];
    return { id, name, summary, category, tags, source, cases: cards, caseCount: cases.length };
  }
  let credit;
  if (attribution) {
    if (![attribution.name, attribution.license].every((value) => typeof value === 'string' && value.trim())) {
      throw new Error('作品署名需要作者和许可名称。');
    }
    credit = { name: attribution.name, url: officialLink(attribution.url), license: attribution.license, licenseUrl: officialLink(attribution.licenseUrl) };
  }
  // 按原文件全文估算，译文和按需读取的资源不属于这项读数。
  const inputTokens = source.path ? countTokens(await readFile(source.path, 'utf8'), tokenOptions) : null;
  let update;
  if (id === 'archify') {
    update = source.path ? await installedArchify(folder, dirname(source.path)) : { localVersion: null, installed: false };
  } else if (id === 'show-me') {
    update = await installedShowMe(folder);
  } else if (id === 'unslop') {
    update = await installedUnslop(folder);
  } else if (id === 'diagram-design-cn') {
    update = await installedDiagram(folder);
  } else if (id === 'website-rebuild') {
    update = await installedWebsiteRebuild(folder);
  } else if (id === 'ponytail') {
    update = await installedPonytail(folder);
  }
  let guideTool;
  if (officialGuide) {
    const files = officialGuide.file.split('/');
    const file = await localDemo([id, ...files]);
    if (!file || extname(file).toLowerCase() !== '.html') {
      throw new Error('官方选图指南需要有效的本地 HTML 文件。');
    }
    guideTool = {
      officialUrl: officialLink(officialGuide.url),
      url: '/demos/' + [id, ...files].map(encodeURIComponent).join('/'),
      label: officialGuide.label, heading: officialGuide.heading, linkLabel: officialGuide.linkLabel,
    };
  }
  for (const example of cases) {
    if (Object.hasOwn(officialCases, example.id)) {
      const official = officialCases[example.id];
      example.officialUrl = officialLink(typeof official === 'string' ? official : official.url);
      if (typeof official.type === 'string' && official.type.trim()) example.type = official.type;
    }
    if (Object.hasOwn(caseTypes, example.id) && typeof caseTypes[example.id] === 'string' && caseTypes[example.id].trim()) {
      example.type = caseTypes[example.id];
    }
    if (Object.hasOwn(caseInputs, example.id)) {
      const input = caseInputs[example.id];
      if (typeof input !== 'string') throw new Error(`案例 ${example.id} 的输入路径无效。`);
      const inputPath = await localDemo([id, ...input.split('/')]);
      if (!inputPath || !(await stat(inputPath)).isFile()) throw new Error(`案例 ${example.id} 的输入文件不存在。`);
      example.inputPath = inputPath;
    }
    if (Object.hasOwn(caseDemos, example.id)) {
      if (!Array.isArray(caseDemos[example.id])) throw new Error(`案例 ${example.id} 的演示配置无效。`);
      for (const extra of caseDemos[example.id]) {
        if (typeof extra?.file !== 'string' || typeof extra.label !== 'string' || !extra.label.trim()) {
          throw new Error(`案例 ${example.id} 的演示路径或名称无效。`);
        }
        const parts = extra.file.split('/');
        const path = await localDemo([id, ...parts]);
        const kind = path && demoKinds.get(extname(path).toLowerCase());
        if (!kind || !(await stat(path)).isFile()) throw new Error(`案例 ${example.id} 的演示文件不存在。`);
        example.demos.push({ filename: extra.file, kind, format: extname(path).slice(1).toUpperCase(),
          url: '/demos/' + [id, ...parts].map(encodeURIComponent).join('/'), label: extra.label });
      }
    }
    for (const demo of example.demos) {
      if (typeof demoLabels[demo.filename] === 'string' && demoLabels[demo.filename].trim()) demo.label = demoLabels[demo.filename];
    }
  }
  return { id, name, summary, category, tags, guide, guideHtml: markdown.render(guide), cases, source, inputTokens, update, guideTool, credit };
}

function officialLink(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error('官方资料地址必须使用 HTTPS。');
  return url.href;
}



async function resourceExamples(folder, errors, label) {
  const base = await realpath(join(folder, 'examples')).catch(error => { if (missing(error)) return null; throw error; });
  if (!base) return [];
  if (!inside(folder, base)) throw new Error('用例目录必须在该条目内。');
  const entries = (await directoryEntries(base)).filter(entry => entry.isFile() && /^[a-z0-9][a-z0-9-]*\.md$/.test(entry.name))
    .sort((a, b) => order.compare(a.name, b.name));
  const records = await Promise.allSettled(entries.map(async ({ name }) => {
    const file = await realpath(join(base, name));
    if (!inside(base, file)) throw new Error('用例必须在该用例目录内。');
    const raw = (await readFile(file, 'utf8')).trim();
    const heading = /^#\s+([^\r\n]+)(?:\r?\n|$)/.exec(raw);
    const body = heading ? raw.slice(heading[0].length).trim() : '';
    if (!body) throw new Error('用例需要一级标题和正文。');
    return { id: name.slice(0, -3), title: heading[1], body, html: renderMarkdown(body) };
  }));
  return records.flatMap((record, index) => {
    if (record.status === 'fulfilled') return [record.value];
    errors.push(label + ' / ' + entries[index].name + '：' + record.reason.message);
    return [];
  });
}

async function resourceRecords(kind, errors) {
  const config = {
    workflows: { file: 'workflow.json', label: '工作流' },
    tools: { file: 'tool.json', label: '工具', other: '其他工具' },
    services: { file: 'service.json', label: '服务与资源', other: '其他服务与资源' },
  }[kind];
  const directory = join(root, kind);
  const base = await realpath(directory).catch((error) => { if (missing(error)) return null; throw error; });
  if (!base) return [];
  if (!inside(await realpath(root), base)) throw new Error('档案目录必须在技能库中。');
  const entries = (await directoryEntries(base)).filter((entry) => entry.isDirectory() && /^[a-z0-9][a-z0-9-]*$/.test(entry.name))
    .sort((a, b) => order.compare(a.name, b.name));
  const records = await Promise.allSettled(entries.map(async ({ name: id }) => {
    const folder = join(base, id);
    const read = async (file) => {
      const path = await realpath(join(folder, file));
      if (!inside(folder, path)) throw new Error('文件必须在该条目的目录内。');
      return (await readFile(path, 'utf8')).replace(/^\uFEFF/, '');
    };
    const [raw, guide, intro] = await Promise.all([
      read(config.file), read('GUIDE.md'),
      config.other ? read('INTRO.md').catch(error => {
        if (!missing(error)) errors.push(config.label + ' ' + id + ' 的介绍：' + error.message);
        return '';
      }) : '',
    ]);
    const { name, summary, category, tags, repository, installGuide, website, documentation, version = '', checkedAt, commands = '' } = JSON.parse(raw);
    const service = kind === 'services';
    if (![name, summary, checkedAt, guide].every(value => typeof value === 'string' && value.trim()) ||
        typeof version !== 'string' || typeof commands !== 'string' ||
        !Array.isArray(tags) || tags.some(tag => typeof tag !== 'string')) throw new Error('档案缺少有效说明或版本。');
    const examples = await resourceExamples(folder, errors, config.label + ' ' + id).catch(error => {
      errors.push(config.label + ' ' + id + ' 的用例：' + error.message);
      return [];
    });
    const links = service ? {
      type: 'service', website: officialLink(website),
      ...(documentation ? { documentation: officialLink(documentation) } : {}),
    } : { repository: officialLink(repository), installGuide: officialLink(installGuide) };
    const screenshots = kind === 'tools' ? await screenshotCache.list(id) : [];
    return { id, name, summary, tags, ...links,
      ...(screenshots.length ? { screenshots } : {}),
      ...(config.other ? { category: (typeof category === 'string' && category.trim()) || config.other } : {}),
      version, checkedAt, commands: service ? '' : commands, guideHtml: renderMarkdown(guide), examples,
      ...(intro.trim() ? { introHtml: introMarkdown.render(intro) } : {}) };
  }));
  return records.flatMap((record, index) => {
    if (record.status === 'fulfilled') return [record.value];
    errors.push(config.label + ' ' + entries[index].name + '：' + record.reason.message);
    return [];
  });
}

const localIconDir = join(identity.root, '.local-icons');
const validIconName = /^(skills|tools|workflows|services|manuals)--([a-z0-9][a-z0-9-]*)\.(png|ico|svg|webp)$/;

async function readIconCatalog() {
  try {
    if (await realpath(localIconDir) !== localIconDir) return new Map();
    const list = await readdir(localIconDir, { withFileTypes: true });
    const icons = new Map();
    for (const item of list.sort((a, b) => a.name.localeCompare(b.name))) {
      const match = item.isFile() && validIconName.exec(item.name);
      if (match) icons.set(match[1] + '--' + match[2], '/icons/' + item.name);
    }
    return icons;
  } catch (error) {
    if (!missing(error) && error.code !== 'EACCES' && error.code !== 'EPERM') throw error;
    return new Map();
  }
}

async function catalog(homeOnly = false) {
  const icons = await readIconCatalog();
  const attachIcons = (kind, records) => {
    for (const entry of records) {
      const url = icons.get(kind + '--' + entry.id);
      if (url) entry.iconUrl = url;
    }
  };
  const manualIcons = Object.fromEntries([...icons].filter(([key]) => key.startsWith('manuals--'))
    .map(([key, url]) => [key.slice('manuals--'.length), url]));
  const folders = (await readdir(skillRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .sort((a, b) => order.compare(a.name, b.name));
  const records = await Promise.allSettled(folders.map(({ name }) => readSkill(name, homeOnly)));
  const skills = [];
  const errors = [];
  records.forEach((record, index) => {
    if (record.status === 'fulfilled') skills.push(record.value);
    else errors.push(`${folders[index].name}：${record.reason.message}`);
  });
  try {
    const meta = JSON.parse(await readFile(join(root, 'collections', 'lark', 'collection.json'), 'utf8'));
    const collection = homeOnly ? null : await lark.active().catch((error) => { if (error.status === 404) return null; throw error; });
    skills.push({ id: meta.id, kind: 'collection', name: meta.name, summary: meta.summary, category: meta.category,
      tags: meta.tags, guide: (collection?.skills ?? []).map((item) => [item.id, item.name, item.description].join(' ')).join('\n'),
      cases: [], source: {}, count: collection?.skills.length ?? 0 });
  } catch (error) {
    errors.push('飞书全家桶：' + error.message);
  }
  attachIcons('skills', skills);
  if (homeOnly) return { skills, manualIcons, errors, pinned: (await preferences.read()).pinned, homeOnly: true };
  const readResources = (kind, label) => resourceRecords(kind, errors).catch(error => {
    errors.push(label + '目录：' + error.message);
    return [];
  });
  const [workflows, tools, services, prefs] = await Promise.all([
    readResources('workflows', '工作流'), readResources('tools', '工具'), readResources('services', '服务与资源'), preferences.read(),
  ]);
  attachIcons('workflows', workflows);
  attachIcons('tools', tools);
  attachIcons('services', services);
  return { skills, workflows, tools, services, manualIcons, errors, pinned: prefs.pinned, archiveFormat: 1 };
}

function inside(folder, path) {
  const suffix = relative(folder, path);
  return suffix !== '' && suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix);
}

function renderMarkdown(text) {
  const body = text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
  return markdown.render(body);
}

async function readTranslation(entry, filename) {
  const translations = join(entry, 'translations', 'zh-CN');
  const translationPath = join(translations, filename);
  try {
    const path = await realpath(translationPath);
    if (!inside(await realpath(translations), path) || !inside(await realpath(entry), path)) {
      throw new Error('中文译文必须位于该技能的 translations/zh-CN 目录中。');
    }
    const text = await readFile(path, 'utf8');
    return { translationPath, translation: { path, html: renderMarkdown(text) } };
  } catch (error) {
    if (missing(error)) {
      const meta = JSON.parse((await readFile(join(entry, 'skill.json'), 'utf8')).replace(/^\uFEFF/, ''));
      const nativeChinese = filename === 'SKILL.md' && meta.sourceLanguage === 'zh-CN';
      return { translationPath: nativeChinese ? null : translationPath, translation: null };
    }
    throw error;
  }
}

async function originalPath(id, filename) {
  if (!id || id.startsWith('.') || /[\\/:\0]/.test(id)) return;
  const entry = join(skillRoot, id);
  const registered = await stat(join(entry, 'skill.json'));
  if (!registered.isFile()) return;
  const source = await sourceFile(entry);
  if (!source.path) return;
  const folder = dirname(source.path);
  const requested = resolve(folder, filename);
  if (!inside(folder, requested)) return;
  const extension = extname(requested).toLowerCase();
  if (!sourceTypes.has(extension) && !sourceImages.has(extension)) return;
  const path = await realpath(requested);
  if (!inside(folder, path) || !(await stat(path)).isFile()) return;
  return { entry, folder, requested, path };
}

async function readOriginal(id, filename) {
  const file = await originalPath(id, filename);
  if (!file) return;
  const { entry, folder, requested, path } = file;
  if (sourceImages.has(extname(path).toLowerCase())) {
    const params = new URLSearchParams({ skill: id, file: filename });
    return { path, image: `/api/source-asset?${params}` };
  }
  const text = await readFile(path, 'utf8');
  if (extname(path).toLowerCase() !== '.md') return { path, text, html: null };
  return { path, text, html: renderMarkdown(text), ...await readTranslation(entry, relative(folder, requested)) };
}

async function localDemo(parts) {
  if (parts.length < 2 || parts.some((part) => !part || part.startsWith('.') || /[\\/:\0]/.test(part))) return;
  const [id, ...files] = parts;
  const folder = join(skillRoot, id, 'demos');
  const requested = resolve(folder, ...files);
  const path = await realpath(requested);
  if (inside(await realpath(folder), path) && inside(await realpath(skillRoot), path)) return path;
}

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const appPolicy = "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'";
const demoPolicy = "default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'none'; object-src 'none'; form-action 'none'; sandbox allow-scripts";
const guidePolicy = demoPolicy + ' allow-popups allow-popups-to-escape-sandbox';

function reply(response, status, body, type = 'text/plain; charset=utf-8') {
  response.writeHead(status, { ...headers, 'Content-Type': type });
  response.end(body);
}

async function handleUpdate(request, response, version, updater) {
  if (request.method === 'POST') {
    if (request.headers.origin !== `http://${request.headers.host}`) {
      return reply(response, 403, '请在技能库页面发起更新。');
    }
  } else if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET, POST');
    return reply(response, 405, '此接口仅接受检查或更新请求。');
  }
  try {
    const data = request.method === 'POST' ? await updater.update(version) : await updater.check();
    return reply(response, 200, JSON.stringify(data), 'application/json; charset=utf-8');
  } catch (error) {
    return reply(response, error.status ?? 500, error.message);
  }
}

async function readJsonBody(request) {
  if (request.headers.origin !== 'http://' + request.headers.host) throw Object.assign(new Error('请在技能库页面发起操作。'), { status: 403 });
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw Object.assign(new Error('请求必须使用 JSON。'), { status: 415 });
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 128 * 1024) throw Object.assign(new Error('请求内容过大。'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('请求 JSON 无法解析。'), { status: 400 }); }
}

async function handleCollection(request, response, pathname, searchParams) {
  let data;
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (pathname === '/api/collections/lark') {
      const snapshot = await lark.active().catch((error) => { if (error.status === 404) return null; throw error; });
      const guide = await readFile(join(root, 'collections', 'lark', 'GUIDE.md'), 'utf8');
      data = { id: snapshot?.id ?? null, source: snapshot?.source ?? { kind: 'missing' }, skills: snapshot?.skills ?? [],
        projects: snapshot ? await lark.projects() : [], cli: await larkCliStatus(), globalSkills: await globalLarkSkills(),
        codexGuard: await codexGuardStatus(snapshot?.skills ?? []), guideHtml: renderMarkdown(guide) };
    } else if (pathname === '/api/collections/lark/projects') data = await lark.projects();
    else if (pathname === '/api/collections/lark/document') {
      data = await lark.document(searchParams.get('skill'), searchParams.get('file') || 'SKILL.md');
      data.html = /\.md$/i.test(data.filename) ? renderMarkdown(data.text) : null;
      if (data.translation) data.translation.html = renderMarkdown(data.translation.text);
      data.inputTokens = data.filename === 'SKILL.md' ? countTokens(data.text, tokenOptions) : null;
    } else if (pathname === '/api/collections/lark/release') data = await lark.checkRelease();
    else return reply(response, 404, '接口不存在。');
  } else if (request.method === 'POST') {
    const body = await readJsonBody(request);
    if (pathname === '/api/collections/lark/preview') data = await lark.plan(body.project, body.selected);
    else if (pathname === '/api/collections/lark/apply') data = await lark.apply(body.project, body.selected, body.token);
    else if (pathname === '/api/collections/lark/forget') data = await lark.forgetProject(body.project);
    else if (pathname === '/api/collections/lark/upgrade') data = await lark.upgradeProjects(body.projects);
    else if (pathname === '/api/collections/lark/rollback') data = await lark.rollback(body.project);
    else if (pathname === '/api/collections/lark/global-migrate') {
      if (globalMigrationBusy) throw Object.assign(new Error('用户级技能迁移正在进行。'), { status: 409 });
      globalMigrationBusy = true;
      try {
        const expected = resolve(homedir(), '.agents', 'skills');
        const source = await realpath(expected);
        if (source.toLowerCase() !== expected.toLowerCase()) throw Object.assign(new Error('用户级技能目录指向其他位置。'), { status: 409 });
        data = await migrateLark(lark, source, join(dirname(source), 'skill-library-backups'));
      } finally { globalMigrationBusy = false; }
    }
    else if (pathname === '/api/collections/lark/release') data = await lark.updateRelease(body.commit);
    else return reply(response, 404, '接口不存在。');
  } else {
    response.setHeader('Allow', 'GET, HEAD, POST');
    return reply(response, 405, '不支持此请求方法。');
  }
  return reply(response, 200, request.method === 'HEAD' ? undefined : JSON.stringify(data), 'application/json; charset=utf-8');
}

async function larkCliStatus() {
  try {
    const command = process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : 'lark-cli';
    const args = process.platform === 'win32' ? ['/d', '/s', '/c', 'lark-cli --version'] : ['--version'];
    const { stdout } = await execFileAsync(command, args, { timeout: 5000, maxBuffer: 8192, windowsHide: true });
    const version = /\b(?:v)?(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)/.exec(stdout)?.[1] ?? null;
    return { available: true, version };
  } catch (error) {
    return { available: false, reason: error.code === 'ENOENT' ? '未找到 lark-cli' : '版本检查失败：' + (error.code ?? error.message) };
  }
}

async function globalLarkSkills() {
  try {
    const found = [];
    let agentFound = false;
    for (const folder of [join(homedir(), '.agents', 'skills'), join(homedir(), '.codex', 'skills')]) {
      for (const entry of await directoryEntries(folder)) {
        if (!/^lark-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.name)) continue;
        try {
          if ((await stat(join(folder, entry.name, 'SKILL.md'))).isFile()) {
            found.push(join(folder, entry.name));
            if (folder === join(homedir(), '.agents', 'skills')) agentFound = true;
          }
        } catch (error) { if (!missing(error)) throw error; }
      }
    }
    return { checked: true, found, agentFound };
  } catch (error) { return { checked: false, error: error.message }; }
}

async function codexGuardStatus(skills) {
  try {
    const file = join(homedir(), '.codex', 'config.toml');
    const raw = await readFile(file, 'utf8');
    let parsed;
    try { parsed = parseToml(raw.replace(/^\uFEFF/, '')); }
    catch { return { state: 'error', error: 'Codex 用户配置格式无效。' }; }
    const rules = parsed.skills?.config ?? [];
    if (!Array.isArray(rules)) return { state: 'error', error: 'Codex 技能规则格式无效。' };
    const normalize = (value) => process.platform === 'win32' ? resolve(value).toLowerCase() : resolve(value);
    let count = 0;
    for (const skill of skills) {
      for (const scope of ['.agents', '.codex']) {
        const path = normalize(join(homedir(), scope, 'skills', skill.id, 'SKILL.md'));
        let matching;
        for (const rule of rules) {
          if ((typeof rule.path === 'string' && isAbsolute(rule.path) && normalize(rule.path) === path) || rule.name === skill.id) matching = rule;
        }
        if (matching?.enabled === false && typeof matching.path === 'string' && normalize(matching.path) === path) count++;
      }
    }
    const expected = skills.length * 2;
    return { state: !count ? 'missing' : count === expected && expected ? 'active' : 'partial', count, expected };
  } catch (error) {
    if (missing(error)) return { state: 'missing' };
    return { state: 'error', error: error.message };
  }
}

async function serve(request, response, path, policy) {
  const type = path && mediaTypes.get(extname(path).toLowerCase());
  if (!type) return reply(response, 404, '文件不存在。');
  const info = await stat(path);
  if (!info.isFile()) return reply(response, 404, '文件不存在。');
  response.writeHead(200, {
    ...headers,
    'Content-Type': type,
    'Content-Length': info.size,
    'Content-Security-Policy': policy,
  });
  if (request.method === 'HEAD') return response.end();
  await pipeline(createReadStream(path), response);
}

const appFiles = new Map([['/', 'index.html'], ['/app.js', 'app.js'], ['/collection.js', 'collection.js'],
  ['/project-controls.js', 'project-controls.js'], ['/styles.css', 'styles.css']]);

async function handle(request, response) {
  const address = server.address();
  if (![`127.0.0.1:${address.port}`, `localhost:${address.port}`].includes(request.headers.host)) {
    return reply(response, 403, '请使用本机服务地址访问技能库。');
  }
  const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1');
  const updateId = /^\/api\/github-update\/(archify|show-me|unslop|diagram-design-cn|website-rebuild|ponytail)$/.exec(pathname)?.[1];
  if (updateId) {
    return handleUpdate(request, response, searchParams.get('version'), updates.get(updateId));
  }
  if (pathname.startsWith('/api/collections/lark')) {
    return handleCollection(request, response, pathname, searchParams);
  }
  if (pathname.startsWith('/api/project-controls')) {
    let data;
    if ((request.method === 'GET' || request.method === 'HEAD') && pathname === '/api/project-controls') {
      data = await projectControls.inspect(searchParams.get('project'));
    } else if (request.method === 'POST') {
      const body = await readJsonBody(request);
      if (pathname === '/api/project-controls/skill') data = await projectControls.toggleSkill(body.project, body.path, body.enabled);
      else if (pathname === '/api/project-controls/mcp') data = await projectControls.toggleMcp(body.project, body.name, body.enabled);
      else return reply(response, 404, '接口不存在。');
    } else return reply(response, 405, '不支持此请求方法。');
    return reply(response, 200, request.method === 'HEAD' ? undefined : JSON.stringify(data), 'application/json; charset=utf-8');
  }
  if (pathname === '/api/preferences/pinned') {
    let data;
    if (request.method === 'GET' || request.method === 'HEAD') {
      data = await preferences.read();
    } else if (request.method === 'POST') {
      const body = await readJsonBody(request);
      data = await preferences.setPinned(body?.id, body?.pinned);
    } else {
      response.setHeader('Allow', 'GET, HEAD, POST');
      return reply(response, 405, '不支持此请求方法。');
    }
    return reply(response, 200, request.method === 'HEAD' ? undefined : JSON.stringify(data), 'application/json; charset=utf-8');
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    return reply(response, 405, '当前页面只接受读取请求。');
  }
  if (pathname === '/favicon.ico') return reply(response, 204);
  if (pathname === '/api/health') {
    return reply(response, 200, request.method === 'HEAD' ? undefined : JSON.stringify(identity), 'application/json; charset=utf-8');
  }
  if (pathname === '/api/catalog') {
    const data = JSON.stringify(await catalog(searchParams.get('mode') === 'home'));
    return reply(response, 200, request.method === 'HEAD' ? undefined : data, 'application/json; charset=utf-8');
  }
  if (pathname === '/api/source') {
    const original = await readOriginal(searchParams.get('skill'), searchParams.get('file') || 'SKILL.md');
    if (!original) return reply(response, 404, '找不到此技能的原始文件。');
    const data = request.method === 'HEAD' ? undefined : JSON.stringify(original);
    return reply(response, 200, data, 'application/json; charset=utf-8');
  }
  if (pathname === '/api/source-asset') {
    const original = await originalPath(searchParams.get('skill'), searchParams.get('file') || 'SKILL.md');
    if (!original || !sourceImages.has(extname(original.path).toLowerCase())) return reply(response, 404, '找不到此技能的图片。');
    return serve(request, response, original.path, "default-src 'none'; sandbox");
  }
  if (pathname.startsWith('/screenshots/')) {
    const match = /^\/screenshots\/([a-z0-9][a-z0-9-]*)\/([^/]+)$/.exec(pathname);
    const file = match && await screenshotCache.file(match[1], match[2]);
    return serve(request, response, file, "default-src 'none'; base-uri 'none'; sandbox");
  }
  if (pathname.startsWith('/icons/')) {
    const name = pathname.slice('/icons/'.length);
    if (!validIconName.test(name)) return reply(response, 404, '图标不存在。');
    const expected = join(localIconDir, name);
    const path = await realpath(expected);
    if (path !== expected || (await stat(path)).size > 640000) return reply(response, 404, '图标不存在。');
    return serve(request, response, path, "default-src 'none'; base-uri 'none'; sandbox");
  }
  if (appFiles.has(pathname)) return serve(request, response, join(webRoot, appFiles.get(pathname)), appPolicy);
  if (pathname.startsWith('/demos/')) {
    const parts = pathname.slice('/demos/'.length).split('/').map(decodeURIComponent);
    const guidePage = parts.length === 3 && parts[1] === 'official-guide' && parts[2] === 'index.html';
    return serve(request, response, await localDemo(parts), guidePage ? guidePolicy : demoPolicy);
  }
  return reply(response, 404, '文件不存在。');
}

const port = Number(process.env.PORT ?? 4318);
const server = createServer((request, response) => {
  handle(request, response).catch((error) => {
    if (response.headersSent) {
      response.destroy(error);
    } else if (missing(error)) {
      reply(response, 404, '文件不存在。');
    } else if (error instanceof URIError) {
      reply(response, 400, '路径格式无效。');
    } else {
      console.error(error);
      reply(response, error.status ?? 500, `技能库操作失败：${error.message}`);
    }
  });
});
server.listen(port, '127.0.0.1', () => {
  console.log(`技能库已启动：http://127.0.0.1:${server.address().port}`);
});
