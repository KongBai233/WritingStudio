import test from 'node:test';
import assert from 'node:assert/strict';
import { validateNovelCharacterStates } from '../novel-character-state.mjs';

const prose = [
  '林禾盯着桌面，把那枚铜钥匙放了下去。',
  '“我报不出编号，钥匙交给你了。”她说。',
  '“我不知道。”周叔摇头。',
  '“编号我还不知道。”她低声说。',
  '“我没能弄清。”她承认。',
  '“我还没能问出编号。”她答道。',
  '“我没找到柜号。”她摇头。',
  '那个决定生死的数字，依然隐匿在密密麻麻的档案记录中，尚未揭晓。',
  '她没有再追问。他移开目光。信封仍未拆开。',
  '也许她不知道。',
  '她假装不知道。'
].join('\n');

const record = (evidence, status = 'unknown') => ({
  chapter: 1,
  knowledgeStates: [{ character: '林禾', fact: '寄存柜编号', status, evidence }]
});

const problems = (evidence, status) =>
  validateNovelCharacterStates(record(evidence, status), prose, 1);

test('a character stating ignorance in plain words counts as direct evidence', () => {
  for (const evidence of [
    '我报不出编号，钥匙交给你了。',
    '我不知道',
    '编号我还不知道',
    '我没能弄清',
    '我还没能问出编号',
    '我没找到柜号'
  ]) {
    assert.deepEqual(problems(evidence), [], evidence);
  }
});

test('silence, withheld questions and narration still cannot prove ignorance', () => {
  for (const evidence of [
    '那个决定生死的数字，依然隐匿在密密麻麻的档案记录中，尚未揭晓。',
    '她没有再追问',
    '他移开目光',
    '信封仍未拆开',
    '也许她不知道',
    '她假装不知道'
  ]) {
    const found = problems(evidence);
    assert.ok(found.length > 0, evidence);
    assert.ok(found.some(problem => /直接未知证据/.test(problem)), `${evidence} -> ${found.join('；')}`);
  }
});

test('unknown records must not carry chapter fields', () => {
  const data = {
    chapter: 1,
    knowledgeStates: [{
      character: '林禾', fact: '寄存柜编号', status: 'unknown',
      evidence: '我报不出编号，钥匙交给你了。', occurredChapter: 1
    }]
  };
  const found = validateNovelCharacterStates(data, prose, 1);
  assert.ok(found.some(problem => /occurredChapter 必须符合状态类型/.test(problem)), found.join('；'));
});
