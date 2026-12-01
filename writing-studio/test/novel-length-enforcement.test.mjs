import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildNovelContinuationPrompt,
  mergeNovelContinuation,
  novelTargetStatus
} from '../lib.mjs';

const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');

test('novelTargetStatus requires at least ninety percent of the requested characters', () => {
  const short = novelTargetStatus('正文', 8000);
  assert.equal(short.target, 8000);
  assert.equal(short.minimum, 7200);
  assert.equal(short.needsContinuation, true);
  assert.equal(novelTargetStatus('字'.repeat(7199), 8000).needsContinuation, true);
  assert.equal(novelTargetStatus('字'.repeat(7200), 8000).needsContinuation, false);
});

test('mergeNovelContinuation removes repeated boundary text', () => {
  assert.equal(mergeNovelContinuation('甲乙丙丁', '丙丁戊己'), '甲乙丙丁戊己');
  assert.equal(mergeNovelContinuation('第一段。', '第二段。'), '第一段。\n\n第二段。');
});

test('buildNovelContinuationPrompt requests only the missing prose with exact length context', () => {
  const prompt = buildNovelContinuationPrompt({
    input: {
      title: '第001章',
      chapterNumber: '1',
      chapterGoal: '主角发现真相',
      brief: '只写正文',
      sourceText: '世界观约束',
      skillInstructions: '# Continuity Guardian\nKeep canon stable.'
    },
    output: '现有正文结尾。',
    targetLength: 8000
  });

  assert.match(prompt, /只续写缺少的正文/);
  assert.match(prompt, /目标总字符数：8000/);
  assert.match(prompt, /不得重复已有正文/);
  assert.match(prompt, /# Continuity Guardian/);
  assert.match(prompt, /现有正文结尾/);
});

test('run endpoint performs at most three continuation calls for eligible novel prose', () => {
  assert.match(server, /for \(let attempt = 0; attempt < 3; attempt \+= 1\)/);
  assert.match(server, /novelTargetStatus\(output, runInput\.targetLength\)/);
  assert.match(server, /buildNovelContinuationPrompt\(\{/);
  assert.match(server, /output = mergeNovelContinuation\(output, continuation\)/);
  assert.match(server, /try \{[\s\S]*continuation = await modelCall\(continuationPrompt\);[\s\S]*\} catch \(error\) \{[\s\S]*lengthWarning = error\.message;/, 'a continuation failure should preserve the initial draft');
});
