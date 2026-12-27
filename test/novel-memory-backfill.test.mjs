import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ensureNovelProjectOwner, inspectProjectChapterMemoryCoverage } from '../lib.mjs';
import { backfillProjectChapterMemories } from '../novel-pipeline.mjs';

test('inspectProjectChapterMemoryCoverage deduplicates saved versions and identifies missing chapters', () => {
  const root = mkdtempSync(join(tmpdir(), 'novel-memory-coverage-'));
  try {
    const owner = ensureNovelProjectOwner(root);
    mkdirSync(join(root, '.writing-studio', 'memory'), { recursive: true });
    mkdirSync(join(root, '小说_故事', '第001章'), { recursive: true });
    mkdirSync(join(root, '小说_故事', '第002章'), { recursive: true });
    mkdirSync(join(root, '小说_故事', '第003章'), { recursive: true });

    writeFileSync(join(root, '小说_故事', '第001章', '第001章.md'), '# 第001章 初醒\n林逸在家族大殿激活武神躯。');
    const oldCh2 = join(root, '小说_故事', '第002章', '第002章.md');
    const newCh2 = join(root, '小说_故事', '第002章', 'chapter-2026-12-06T12-00-00-000Z-latest.md');
    writeFileSync(oldCh2, '# 第002章 旧稿\n旧稿内容。');
    writeFileSync(newCh2, '# 第002章 诗剑双绝\n林逸击退韩越，离开林家前往青云宗。');
    utimesSync(oldCh2, new Date('2026-12-06T11:00:00Z'), new Date('2026-12-06T11:00:00Z'));
    utimesSync(newCh2, new Date('2026-12-06T12:00:00Z'), new Date('2026-12-06T12:00:00Z'));
    writeFileSync(join(root, '小说_故事', '第003章', '第003章.md'), '# 第003章 青云引路\n陈默指点林逸震碎意境石。');

    // Only chapter 3 has a valid settlement memory
    writeFileSync(join(root, '.writing-studio', 'memory', '第003章-沉淀-pipeline-demo.md'), [
      '# 第003章沉淀',
      '',
      JSON.stringify({ chapter: 3, summary: '林逸通过考核。', facts: ['林逸震碎意境石。'] })
    ].join('\n'));

    const coverage = inspectProjectChapterMemoryCoverage(root, { projectId: owner.projectId });
    assert.equal(coverage.totalChapters, 3);
    assert.deepEqual(coverage.settledChapters, [3]);
    assert.equal(coverage.missingCount, 2);
    assert.deepEqual(coverage.missingChapters.map(item => item.chapter), [1, 2]);
    assert.match(coverage.missingChapters[1].relativePath, /chapter-2026-12-06T12-00-00-000Z-latest\.md$/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('backfillProjectChapterMemories settles missing chapters in ascending order with strict evidence validation and alignment', async () => {
  const root = mkdtempSync(join(tmpdir(), 'novel-memory-backfill-'));
  try {
    const owner = ensureNovelProjectOwner(root);
    mkdirSync(join(root, '.writing-studio', 'memory'), { recursive: true });
    mkdirSync(join(root, '小说_故事', '第001章'), { recursive: true });
    mkdirSync(join(root, '小说_故事', '第002章'), { recursive: true });
    mkdirSync(join(root, '小说_故事', '第003章'), { recursive: true });

    const ch1Prose = '# 第001章 初醒\n林逸在演武堂激活龙形胎记，击碎了韩越递来的退婚书。';
    const ch2Prose = '# 第002章 离开\n林逸收拾包裹离开林家，发誓三日内抵达青云宗山门。';
    writeFileSync(join(root, '小说_故事', '第001章', '第001章.md'), ch1Prose);
    writeFileSync(join(root, '小说_故事', '第002章', '第002章.md'), ch2Prose);
    writeFileSync(join(root, '小说_故事', '第003章', '第003章.md'), '# 第003章 已沉淀\n陈默赠与旧书。');
    writeFileSync(join(root, '.writing-studio', 'memory', '第003章-沉淀-pipeline-existing.md'), [
      '# 第003章沉淀',
      '',
      JSON.stringify({ chapter: 3, summary: '第3章已沉淀。', facts: ['陈默赠与旧书。'] })
    ].join('\n'));

    const calls = [];
    const result = await backfillProjectChapterMemories(root, {
      projectId: owner.projectId,
      modelCall: async (prompt, meta) => {
        calls.push({ chapter: meta.chapter, retry: Boolean(meta.retry), hasCh1Alignment: prompt.includes('龙形胎记') });
        if (meta.chapter === 1 && !meta.retry) {
          // Force one format-correction retry to prove repair loop works
          return 'not-json';
        }
        if (meta.chapter === 1) {
          return JSON.stringify({
            chapter: 1,
            summary: '林逸激活龙形胎记并击碎退婚书。',
            facts: ['林逸在演武堂激活龙形胎记。'],
            characterChanges: ['林逸：激活龙形胎记。'],
            worldStates: [],
            characterStates: [{
              character: '林逸',
              aspect: '武魂状态',
              value: '激活龙形胎记',
              occurredChapter: 1,
              evidence: '林逸在演武堂激活龙形胎记'
            }],
            knowledgeStates: [],
            plantedClues: ['龙形胎记的来历'],
            resolvedClues: [],
            nextConstraints: ['退婚书已被击碎']
          });
        }
        return JSON.stringify({
          chapter: 2,
          summary: '林逸离开林家前往青云宗。',
          facts: ['林逸收拾包裹离开林家。'],
          characterChanges: ['林逸：离开林家前往青云宗。'],
          worldStates: [],
          characterStates: [{
            character: '林逸',
            aspect: '位置',
            value: '前往青云宗山门途中',
            occurredChapter: 2,
            evidence: '林逸收拾包裹离开林家，发誓三日内抵达青云宗山门'
          }],
          knowledgeStates: [],
          plantedClues: [],
          resolvedClues: [],
          nextConstraints: ['三日内抵达青云宗']
        });
      }
    });

    assert.equal(result.attemptedCount, 2);
    assert.equal(result.failed.length, 0);
    assert.deepEqual(result.backfilled.map(item => item.chapter), [1, 2]);
    assert.equal(result.remainingMissingCount, 0);
    assert.deepEqual(result.coverageAfter.settledChapters, [1, 2, 3]);

    // Chapter 1 retried once, and Chapter 2 prompt received Chapter 1's freshly backfilled memory for alignment!
    assert.equal(calls.length, 3);
    assert.equal(calls[0].chapter, 1);
    assert.equal(calls[1].chapter, 1);
    assert.equal(calls[1].retry, true);
    assert.equal(calls[2].chapter, 2);
    assert.equal(calls[2].hasCh1Alignment, true);

    for (const item of result.backfilled) {
      assert.ok(existsSync(item.memoryPath));
      const written = readFileSync(item.memoryPath, 'utf8');
      assert.match(written, /"stateLedger"/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('server and frontend expose project memory status and backfill controls safely', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/project-polish.css', import.meta.url), 'utf8');

  assert.match(server, /\/api\/project-memory\/status/);
  assert.match(server, /\/api\/project-memory\/backfill/);
  assert.match(server, /backfillProjectChapterMemories/);
  assert.match(html, /id="backfillProjectMemory"/);
  assert.match(app, /\/api\/project-memory\/status/);
  assert.match(app, /\/api\/project-memory\/backfill/);
  assert.match(css, /#backfillProjectMemory/);
});
