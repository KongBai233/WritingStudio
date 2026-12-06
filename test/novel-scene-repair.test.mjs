import assert from 'node:assert/strict';
import test from 'node:test';
import * as quality from '../novel-quality-verification.mjs';
import { novelTargetStatus } from '../lib.mjs';

test('local repair budget counts Unicode and untouched CRLF separators across disjoint windows', () => {
  const text = '第1章\r\n\r\n林禾🔑接过钥匙。\r\n\r\n周叔守着柜台。\r\n\r\n林禾等他翻簿。';
  const originals = ['林禾🔑接过钥匙。', '林禾等他翻簿。'];
  const scenes = originals.map((original, i) => ({ id: `S00${i + 1}`, issueIds: ['R001'], original,
    start: text.indexOf(original), end: text.indexOf(original) + original.length }));
  const length = novelTargetStatus(text, 50);
  const editable = originals.reduce((n, s) => n + [...s].length, 0);
  const fixed = length.characters - editable;
  const prompt = quality.buildTargetedNovelRevisionPrompt({ revision: text, targetLength: 50,
    lengthStatus: length, scenePlan: { source: text, scenes } });
  assert.match(prompt, new RegExp(`片段外固定 ${fixed} 字符`));
  assert.match(prompt, new RegExp(`替换正文合计应为 ${Math.max(0, length.minimum - fixed)}—${length.maximum - fixed} 字符`));
  assert.match(prompt, /审稿修法是建议/);
  assert.match(prompt, /不得.*违背.*已知信息/);
  assert.doesNotMatch(prompt, /尽量接近/);
  assert.match(prompt, /允许范围内无需补齐/);
});

const paragraphs = Array.from({ length: 9 }, (_, i) => `林逸在第${i + 1}处廊柱旁停下脚步，仔细听着院墙外传来的声音，直到确定来人的方向才继续向前。`);
const revision = paragraphs.join('\r\n\r\n');
const issue = (index, id = 'R001') => ({ id, status: 'unresolved', revisedEvidence: paragraphs[index], evidence: '旧稿证据不应覆盖新稿定位', fix: '补足人物判断依据' });
const planFor = (issues = [issue(3)], extra = {}) => quality.buildNovelSceneRepairPlan({ revision, unresolvedIssues: issues, assessmentReasons: ['unresolved_major_issues'], ...extra });

test('precise scene edits preserve untouched sentences and apply in original coordinates', () => {
  const plan = planFor();
  const response = { sceneEdits: [{ sceneId: 'S001', edits: [
    { original: paragraphs[4], replacement: paragraphs[4].replace('仔细听着', '凝神辨认') },
    { original: paragraphs[2], replacement: '' }
  ] }] };
  const output = quality.applyNovelSceneRepairs(revision, JSON.stringify(response), plan);
  assert.equal(output, revision.replace(paragraphs[2], '').replace(paragraphs[4], response.sceneEdits[0].edits[0].replacement));
  assert.equal(quality.applyNovelSceneRepairs(revision, JSON.stringify({ sceneEdits: [{ sceneId: 'S001', edits: [] }] }), plan), revision);
  const prompt = quality.buildTargetedNovelRevisionPrompt({ revision, scenePlan: plan });
  assert.match(prompt, /"edits"/);
  assert.match(prompt, /不要重写未改动/);
  assert.match(prompt, /不要.*拆成.*短句/);
});

test('precise edits reject ambiguous, stale, overlapping and mixed-schema anchors atomically', () => {
  const plan = planFor();
  for (const edits of [
    [{ original: '林逸', replacement: '他' }],
    [{ original: '不存在', replacement: '他' }],
    [{ original: '', replacement: '他' }],
    [{ original: paragraphs[2], replacement: '改写' }, { original: '第3处廊柱', replacement: '院门' }],
    [{ original: paragraphs[2], replacement: 3 }]
  ]) assert.throws(() => quality.applyNovelSceneRepairs(revision, JSON.stringify({ sceneEdits: [{ sceneId: 'S001', edits }] }), plan), /片段/);
  assert.throws(() => quality.applyNovelSceneRepairs(revision, JSON.stringify({ sceneEdits: [{ sceneId: 'S001', edits: [], replacement: '混用' }] }), plan), /片段/);
});

test('scene fragments localize revised evidence and preserve surrounding CRLF text exactly', () => {
  const plan = planFor();
  assert.equal(plan.scenes.length, 1);
  assert.equal(plan.scenes[0].original, paragraphs.slice(2, 5).join('\r\n\r\n'));
  const repaired = quality.applyNovelSceneRepairs(revision, JSON.stringify({ sceneEdits: [{ sceneId: 'S001', replacement: '林逸辨清脚步的方向，扶着廊柱退到了来人看不见的地方。' }] }), plan);
  assert.equal(repaired, `${paragraphs.slice(0, 2).join('\r\n\r\n')}\r\n\r\n林逸辨清脚步的方向，扶着廊柱退到了来人看不见的地方。\r\n\r\n${paragraphs.slice(5).join('\r\n\r\n')}`);
});

test('overlapping evidence windows merge but separated windows retain prose order', () => {
  const merged = planFor([issue(4, 'R002'), issue(3)]);
  assert.equal(merged.scenes.length, 1);
  assert.deepEqual(merged.scenes[0].issueIds, ['R001', 'R002']);
  const separate = planFor([issue(7, 'R002'), issue(1)]);
  assert.equal(separate.scenes.length, 2);
  const output = quality.applyNovelSceneRepairs(revision, JSON.stringify({ sceneEdits: [
    { sceneId: 'S002', replacement: '后段的新正文。' }, { sceneId: 'S001', replacement: '前段的新正文。' }
  ] }), separate);
  assert.equal(output, `前段的新正文。\r\n\r\n${paragraphs.slice(3, 6).join('\r\n\r\n')}\r\n\r\n后段的新正文。`);
});

test('ambiguous, missing or global evidence keeps the complete revision path', () => {
  assert.equal(planFor([issue(3)], { assessmentReasons: ['rhythm_fragmentation'] }), null);
  assert.equal(planFor([issue(3)], { assessmentReasons: ['length_below_minimum'] }), null);
  assert.equal(planFor([issue(3)], { deterministicFindings: [{ type: 'unapproved-introduction' }] }), null);
  assert.equal(planFor([{ ...issue(3), revisedEvidence: '不存在的证据' }]), null);
  assert.equal(planFor([{ ...issue(3), revisedEvidence: '林逸' }]), null);
  assert.equal(planFor([]), null);
  assert.equal(planFor([issue(0)], { revision: paragraphs[0] }), null);
});

test('invalid edits and stale anchors fail atomically without accepting a whole chapter response', () => {
  const plan = planFor();
  for (const response of [
    revision,
    '{}',
    JSON.stringify({ sceneEdits: [] }),
    JSON.stringify({ sceneEdits: [{ sceneId: 'S999', replacement: '改写' }] }),
    JSON.stringify({ sceneEdits: [{ sceneId: 'S001', replacement: ' ' }] }),
    JSON.stringify({ sceneEdits: [{ sceneId: 'S001', replacement: '改写' }, { sceneId: 'S001', replacement: '重复' }] })
  ]) assert.throws(() => quality.applyNovelSceneRepairs(revision, response, plan), /片段/);
  assert.throws(() => quality.applyNovelSceneRepairs(`改${revision}`, JSON.stringify({ sceneEdits: [{ sceneId: 'S001', replacement: '改写' }] }), plan), /原文/);
});

test('localized repair prompt requests bounded JSON edits and includes sample guidance and outline', () => {
  const prompt = quality.buildTargetedNovelRevisionPrompt({ revision, scenePlan: planFor(), styleContext: '项目样章校准', outline: '场景目标：守住院门，不泄露秘密' });
  assert.match(prompt, /sceneEdits/);
  assert.match(prompt, /S001/);
  assert.match(prompt, /项目样章校准/);
  assert.match(prompt, /守住院门/);
  assert.doesNotMatch(prompt, /只输出完整返修正文/);
});

test('scene evidence windows do not consume headings or explicit scene separators', () => {
  const text = `# 第一章 门外\n\n${paragraphs[0]}\n\n***\n\n${paragraphs.slice(1).join('\n\n')}`;
  const plan = quality.buildNovelSceneRepairPlan({ revision: text, unresolvedIssues: [issue(0)] });
  assert.equal(plan.scenes[0].original, paragraphs[0]);
  assert.equal(quality.buildNovelSceneRepairPlan({ revision: text, unresolvedIssues: [{ id: 'R001', evidence: '# 第一章 门外' }] }), null);
});
