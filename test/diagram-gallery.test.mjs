import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('画廊在沙箱无法读取预览文档时结束加载状态', async () => {
  const html = await readFile(new URL('../skills/diagram-design-cn/demos/official-guide/index.html', import.meta.url), 'utf8');
  const code = /function blendIframe\(\) \{[\s\S]*?\n  \}(?=\n  function fit)/.exec(html)?.[0];
  assert.ok(code, '找不到画廊的预览加载逻辑。');
  for (const iframe of [
    { contentDocument: null },
    { get contentDocument() { throw new Error('跨源文档不可读取'); } },
    { contentDocument: { head: {}, body: { scrollHeight: 100 }, getElementById: () => ({}) } },
  ]) {
    const classes = new Set(['loading']);
    const stage = { classList: { remove: (name) => classes.delete(name) } };
    const run = new Function('iframe', 'stage', 'document', 'fit', 'variant', `return (${code});`);
    run(iframe, stage, {}, () => {}, 'std')();
    assert.equal(classes.has('loading'), false);
  }
});
