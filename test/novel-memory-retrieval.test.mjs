import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import * as lib from '../lib.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'novel-memory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, 'book');
  const memory = join(project, '.writing-studio', 'memory');
  mkdirSync(memory, { recursive: true });
  const owner = lib.ensureNovelProjectOwner(project);
  return { root, project, memory, owner };
}

test('relevant old settlement is retrieved with exact source lines instead of recent unrelated files', t => {
  const { project, memory, owner } = fixture(t);
  writeFileSync(join(memory, '第1章-沉淀.md'), '# 第1章沉淀\n\n青铜钥匙藏在北塔，只有沈砚知道暗门的位置。\n');
  for (let i = 2; i < 12; i++) writeFileSync(join(memory, `第${i}章-沉淀.md`), `# 第${i}章沉淀\n集市上来了新的商贩，村民忙着采购粮食。`);
  const result = lib.retrieveNovelProjectMemories(project, { ...owner, chapter: 12, query: '沈砚带着青铜钥匙回到北塔寻找暗门。' });
  assert.ok(result.passages.some(p => p.chapter === 1 && p.text.includes('只有沈砚')));
  const hit = result.passages.find(p => p.chapter === 1);
  assert.match(hit.relativePath, /第1章-沉淀.md$/);
  assert.ok(hit.startLine <= 3 && hit.endLine >= 3);
  assert.match(result.promptBlock, /原文依据|历史证据/);
  assert.match(result.promptBlock, /冲突/);
  assert.deepEqual(lib.retrieveNovelProjectMemories(project, { ...owner, chapter: 12, query: '沈砚带着青铜钥匙回到北塔寻找暗门。' }), result);
});

test('current, future and unknown chapter memories cannot leak into earlier chapter context', t => {
  const { project, memory } = fixture(t);
  for (const name of ['第5章-沉淀.md', '第6章-沉淀.md', '未知.md']) writeFileSync(join(memory, name), '青铜钥匙被毁，北塔坍塌。');
  assert.deepEqual(lib.retrieveNovelProjectMemories(project, { chapter: 5, query: '青铜钥匙 北塔' }).passages, []);
});

test('an internally mismatched chapter cannot enter raw passages or structured state context', t => {
  const { project, memory } = fixture(t);
  for (const [index, chapter] of [8, 2, 0, null, 'invalid', true, [1]].entries()) {
    writeFileSync(join(memory, `第1章-错误${index}.md`), `# 第1章沉淀\n\n${JSON.stringify({ chapter, summary: '青铜钥匙 INTERNAL_CHAPTER_LEAK', knowledgeStates: [{ character: '沈砚', fact: '青铜钥匙位置', status: 'known', evidence: '青铜钥匙 INTERNAL_CHAPTER_LEAK' }] })}`);
  }
  writeFileSync(join(memory, '第1章-正确.md'), JSON.stringify({ chapter: '1', summary: '青铜钥匙 SAFE_MATCH' }));
  writeFileSync(join(memory, '第1章-旧式.md'), '青铜钥匙 LEGACY_TEXT');
  writeFileSync(join(memory, '第1章-旧JSON.md'), JSON.stringify({ summary: '青铜钥匙 LEGACY_JSON' }));
  const result = lib.retrieveNovelProjectMemories(project, { chapter: 3, query: '青铜钥匙' });
  assert.doesNotMatch(JSON.stringify(result.passages), /INTERNAL_CHAPTER_LEAK/);
  assert.doesNotMatch(result.promptBlock, /INTERNAL_CHAPTER_LEAK/);
  assert.ok(result.passages.some(p => p.text.includes('SAFE_MATCH')));
  assert.ok(result.passages.some(p => p.text.includes('LEGACY_TEXT')));
  assert.ok(result.passages.some(p => p.text.includes('LEGACY_JSON')));
  assert.deepEqual(result.characterState.records, []);
  assert.match(result.notices.join(''), /章节/);
});

test('rejected recent memory does not consume the five compatible highlight slots', async t => {
  const { project, memory } = fixture(t);
  for (let chapter = 1; chapter <= 8; chapter++) {
    writeFileSync(join(memory, `第${chapter}章-沉淀.md`), JSON.stringify({ chapter: chapter > 6 ? 99 : chapter, summary: `青铜钥匙 MARKER${chapter}` }));
  }
  const result = await lib.runWebnovelContext(project, 9);
  const highlights = result.context.memoryHighlights;
  assert.equal(highlights.length, 5);
  assert.doesNotMatch(JSON.stringify(highlights), /MARKER[178]/);
  for (let chapter = 2; chapter <= 6; chapter++) assert.match(highlights[chapter - 2], new RegExp(`MARKER${chapter}`));
});

test('compatible context excludes internally mismatched memory from both highlights and retrieval', async t => {
  const { project, memory } = fixture(t);
  mkdirSync(join(project, '大纲'));
  writeFileSync(join(project, '大纲', '总纲.md'), '沈砚寻找青铜钥匙。');
  writeFileSync(join(memory, '第1章-错误.md'), JSON.stringify({ chapter: 8, summary: '青铜钥匙 INTERNAL_CHAPTER_LEAK' }));
  writeFileSync(join(memory, '第1章-正确.md'), JSON.stringify({ chapter: 1, summary: '青铜钥匙 SAFE_MATCH' }));
  const result = await lib.runWebnovelContext(project, 3);
  assert.doesNotMatch(JSON.stringify(result.context), /INTERNAL[_ ]CHAPTER[_ ]LEAK/);
  assert.match(JSON.stringify(result.context.memoryHighlights), /SAFE[_ ]MATCH/);
});

test('conflicting historical evidence stays separate while duplicate content is bounded', t => {
  const { project, memory } = fixture(t);
  for (let i = 1; i <= 10; i++) writeFileSync(join(memory, `第${i}章-沉淀.md`), i === 2 ? '青铜钥匙后来由沈砚交给守塔人保管。' : '青铜钥匙最初由沈砚保管。');
  const result = lib.retrieveNovelProjectMemories(project, { chapter: 12, query: '沈砚寻找青铜钥匙' });
  assert.equal(result.passages.length, 2);
  assert.ok(result.passages.some(p => p.text.includes('守塔人')));
  assert.ok(result.passages.some(p => p.text.includes('最初')));
});

test('empty query and missing memory stay empty, oversized files produce a limit notice', t => {
  const { project, memory } = fixture(t);
  assert.equal(lib.retrieveNovelProjectMemories(project, { chapter: 4, query: '' }).promptBlock, '');
  assert.equal(lib.retrieveNovelProjectMemories(project, { chapter: 4, query: '北塔' }).promptBlock, '');
  writeFileSync(join(memory, '第1章-沉淀.md'), '北塔'.repeat(70000));
  const result = lib.retrieveNovelProjectMemories(project, { chapter: 4, query: '北塔' });
  assert.equal(result.passages.length, 0);
  assert.ok(result.notices.length);
});

test('foreign project ownership and symlink escape reject retrieval', t => {
  const { root, project, memory } = fixture(t);
  const foreign = join(root, 'foreign');
  mkdirSync(foreign);
  const foreignOwner = lib.ensureNovelProjectOwner(foreign);
  assert.throws(() => lib.retrieveNovelProjectMemories(project, { ...foreignOwner, chapter: 5, query: '北塔' }));
  writeFileSync(join(foreign, '第1章-沉淀.md'), '北塔中的 FOREIGN_SECRET');
  symlinkSync(foreign, join(memory, 'escape'), 'junction');
  assert.throws(() => lib.retrieveNovelProjectMemories(project, { chapter: 5, query: '北塔' }), /路径|越界|范围/);
});

test('retrieval reaches deep passages and caps excerpt count and character size', t => {
  const { project, memory } = fixture(t);
  for (let i = 1; i <= 10; i++) writeFileSync(join(memory, `第${i}章-沉淀.md`), `# 第${i}章\n${'村民在集市采购粮食。'.repeat(200)}\n北塔的青铜钥匙留下了第${i}道刻痕。`);
  const result = lib.retrieveNovelProjectMemories(project, { chapter: 11, query: '青铜钥匙 北塔 刻痕' });
  assert.equal(result.passages.length, 6);
  for (const hit of result.passages) {
    assert.ok(hit.text.includes('刻痕'));
    assert.ok([...hit.text].length <= 700);
    assert.ok(hit.startLine <= 3 && hit.endLine === 3);
  }
});

test('compatible context supplements recent memories with relevant old evidence and excludes future summaries', async t => {
  const { project, memory } = fixture(t);
  mkdirSync(join(project, '大纲'));
  writeFileSync(join(project, '大纲', '总纲.md'), '沈砚携青铜钥匙返回北塔。');
  writeFileSync(join(memory, '第1章-沉淀.md'), '青铜钥匙藏在北塔的暗门里。');
  for (let i = 2; i <= 10; i++) writeFileSync(join(memory, `第${i}章-沉淀.md`), `集市里的第${i}批货物已到。`);
  writeFileSync(join(memory, '第12章-沉淀.md'), '青铜钥匙 FUTURE_SUMMARY');
  const result = await lib.runWebnovelContext(project, 12);
  assert.ok(result.context.relatedMemories.some(p => p.chapter === 1));
  assert.doesNotMatch(JSON.stringify(result.context.memoryHighlights), /FUTURE_SUMMARY/);
});
