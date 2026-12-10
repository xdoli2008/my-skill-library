import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('工作流和独立工具各自归档，且不会混入技能目录', async (t) => {
  const child = spawn(process.execPath, ['app/server.mjs'], {
    cwd: new URL('../', import.meta.url), env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('技能库启动超时')), 10000);
    const done = (error, value) => { clearTimeout(timer); error ? reject(error) : resolve(value); };
    child.once('error', done);
    child.once('exit', (code) => done(new Error('技能库提前退出：' + code)));
    let output = '';
    child.stdout.on('data', chunk => {
      output += chunk;
      const address = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
      if (address) done(null, address[0]);
    });
  });
  const response = await fetch(url + '/api/catalog');
  assert.equal(response.status, 200);
  const catalog = await response.json();
  const id = 'self-evolving-workflow';
  const toolId = 'open-code-review';
  assert.ok(!catalog.skills.some(entry => entry.id === toolId));
  assert.ok(!catalog.workflows.some(entry => entry.id === toolId));
  assert.ok(!catalog.tools.some(entry => entry.id === id));
  assert.equal(catalog.archiveFormat, 1);
  const tool = catalog.tools.find(entry => entry.id === toolId);
  assert.ok(tool);
  assert.equal(tool.repository, 'https://github.com/alibaba/open-code-review');
  assert.match(tool.commands, /@alibaba-group\/open-code-review@1\.14\.10/);
  assert.match(tool.guideHtml, /源码边界/);
  assert.deepEqual(tool.examples.map(example => example.id), ['01-preview-review', '02-review-one-commit']);
  assert.match(tool.examples[0].html, /预期结果/);
  assert.equal((await fetch(url + '/api/tools/' + toolId, { method: 'POST' })).status, 405);
  assert.ok(!catalog.skills.some(entry => entry.id === id));
  const workflow = catalog.workflows.find(entry => entry.id === id);
  assert.ok(workflow);
  assert.match(workflow.commands, /--scope project --host codex/);
  assert.deepEqual(workflow.examples.map(example => example.id), ['01-first-run', '02-resume-run']);
  assert.match(workflow.examples[1].body, /evolve session list/);
  assert.match(workflow.guideHtml, /<h2>新 Codex 项目怎么开始<\/h2>/);
  assert.match(workflow.installGuide, /^https:\/\/github\.com\/catlog22\/self-evolving-workflow\/blob\/[a-f0-9]{40}\//);
  assert.equal((await fetch(url + '/api/workflows/' + id, { method: 'POST' })).status, 405);
  assert.equal((await fetch(url + '/workflows/' + id + '/workflow.json')).status, 404);
  const homeResponse = await fetch(url + '/api/catalog?mode=home');
  assert.equal(homeResponse.status, 200);
  const home = await homeResponse.json();
  assert.equal(home.homeOnly, true);
  assert.equal(home.tools, undefined);
  assert.deepEqual(home.pinned, catalog.pinned);
  assert.equal(home.skills.length, catalog.skills.length);
  const compact = home.skills.find(entry => entry.id === 'diagram-design-cn');
  const original = catalog.skills.find(entry => entry.id === compact.id);
  assert.equal(compact.caseCount, original.cases.length);
  assert.ok(compact.cases.length <= 1);
  assert.equal(compact.guideHtml, undefined);
  assert.equal(compact.cases[0]?.prompt, undefined);
  assert.deepEqual(compact.source, original.source);
  child.kill();
  await once(child, 'exit');
});
