import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildNovelChapterContext } from '../novel-chapter-context.mjs';

test('checklist treats outline as a plan, retains conflicts and excludes future states', () => {
  const manifest = buildNovelChapterContext({ chapter: 3, brief: '先核对柜号。', artifacts: [{ stage: 'outline', output: '计划交还钥匙。' }], memoryContext: {
    characterState: { records: [
      { type: 'knowledgeStates', character: '甲', fact: '柜号', status: 'known', chapter: 2, relativePath: 'two.md', conflict: true },
      { type: 'knowledgeStates', character: '甲', fact: '柜号', status: 'unknown', chapter: 2, relativePath: 'two-b.md', conflict: true },
      { type: 'knowledgeStates', character: '甲', fact: 'FUTURE', status: 'known', chapter: 3 }
    ] }, passages: [{ chapter: 5, text: 'FUTURE', relativePath: 'future.md' }]
  } });
  assert.match(manifest.promptBlock, /不代表事件已经发生/);
  assert.match(manifest.promptBlock, /同章状态冲突/);
  assert.equal(manifest.items.filter(item => item.kind === 'knowledge').length, 2);
  assert.doesNotMatch(JSON.stringify(manifest), /FUTURE/);
  assert.equal(buildNovelChapterContext({ chapter: 3, stage: 'settle' }), null);
});

test('checklist budgets only its preview while retaining the source inventory', () => {
  const records = Array.from({ length: 64 }, (_, i) => ({ type: 'knowledgeStates', character: `人物${i}`, fact: '线索'.repeat(80), status: 'unknown', chapter: 1, relativePath: `${i}.md` }));
  const manifest = buildNovelChapterContext({ chapter: 2, memoryContext: { characterState: { records } } });
  assert.equal(manifest.items.length, 64);
  assert.ok(manifest.promptBlock.length <= 6000);
  assert.ok(manifest.omittedPreviewItems > 0);
  assert.match(manifest.promptBlock, /不能据此忽略/);
});

test('checklist UI clears legacy state and renders story-controlled text as text', () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = app.indexOf('function renderNovelContextChecklist(');
  assert.ok(start >= 0, 'checklist renderer must exist');
  const source = app.slice(start, app.indexOf('\nfunction renderRealNovelPipeline()', start));
  const nodes = { novelContextChecklist: {}, novelContextChecklistText: {} };
  const render = new Function('$', 'pipeline', 'stage', `${source}; renderNovelContextChecklist(pipeline, stage);`);
  render(id => nodes[id], { stages: { revision: { contextManifest: { promptBlock: '<img src=x onerror=alert(1)>' } } } }, 'settle');
  assert.equal(nodes.novelContextChecklistText.textContent.includes('<img'), true);
  assert.equal(nodes.novelContextChecklistText.innerHTML, undefined);
  render(id => nodes[id], { stages: {} }, 'outline');
  assert.match(nodes.novelContextChecklistText.textContent, /未记录/);
  render(id => nodes[id], null, null);
  assert.equal(nodes.novelContextChecklist.hidden, true);
});
