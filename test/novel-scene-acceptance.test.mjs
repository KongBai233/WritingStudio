import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNovelSceneOutlineContract, parseNovelScenePlan, validateNovelSceneResults
} from '../novel-scene-acceptance.mjs';

const scene = {
  title: '门边的停顿', goal: '沈砚想确认对方是否愿意同行。', motivation: '他不愿再次独自承担风险。',
  conflict: '对方仍不信任他。', choice: '他决定坦白自己的顾虑。', outcome: '两人同意先一起走到渡口。'
};
const outline = (overrides = {}) => JSON.stringify({ chapter: 3, summary: '一次坦白使关系发生变化。', scenes: [scene], ...overrides });
const prose = '沈砚停在门边，说出了自己一直藏着的顾虑。对方沉默片刻，答应先陪他走到渡口。';
const result = (overrides = {}) => ({ id: 'S001', status: 'fulfilled', evidence: '答应先陪他走到渡口', change: '对方由犹疑转为同意同行。', remainingProblem: '', ...overrides });

test('scene plan parses one JSON object or fenced JSON and assigns stable server IDs', () => {
  for (const input of [outline({ scenes: [{ ...scene, id: 'arbitrary' }, { ...scene, id: 'arbitrary' }] }), `\uFEFF\x60\x60\x60json\n${outline()}\n\x60\x60\x60`]) {
    const parsed = parseNovelScenePlan(input, 3);
    assert.equal(parsed.valid, true);
    assert.equal(parsed.summary, '一次坦白使关系发生变化。');
    assert.deepEqual(parsed.scenes.map(item => item.id), parsed.scenes.map((_, index) => `S00${index + 1}`));
    assert.equal(parsed.scenes[0].outcome, scene.outcome);
  }
});

test('scene plan rejects legacy prose, extra objects, mismatched chapters, and empty plans without partial acceptance', () => {
  for (const input of ['第三章：沈砚来到渡口。', `${outline()}\n${outline()}`, `说明：${outline()}`, outline({ chapter: 4 }), outline({ chapter: '3' }), outline({ summary: '' }), outline({ scenes: [] }), outline({ scenes: Array(13).fill(scene) })]) {
    const parsed = parseNovelScenePlan(input, 3);
    assert.equal(parsed.valid, false, input);
    assert.ok(parsed.problems.length);
    assert.deepEqual(parsed.scenes, []);
  }
});

test('each scene needs bounded goal, motivation, conflict, choice, and outcome strings', () => {
  for (const field of ['goal', 'motivation', 'conflict', 'choice', 'outcome']) {
    for (const value of [null, {}, '  ', '字'.repeat(501)]) {
      assert.equal(parseNovelScenePlan(outline({ scenes: [{ ...scene, [field]: value }] }), 3).valid, false, field);
    }
  }
  assert.equal(parseNovelScenePlan(outline({ scenes: [{ ...scene, title: '字'.repeat(121) }] }), 3).valid, false);
  assert.equal(parseNovelScenePlan(outline({ summary: '字'.repeat(1001) }), 3).valid, false);
  const { title, ...untitled } = scene;
  assert.equal(parseNovelScenePlan(outline({ scenes: [untitled] }), 3).valid, true);
});

test('scene outline contract preserves quiet relational or cognitive changes and explicit output fields', () => {
  const prompt = buildNovelSceneOutlineContract(3);
  for (const key of ['chapter', 'summary', 'scenes', 'goal', 'motivation', 'conflict', 'choice', 'outcome']) assert.ok(prompt.includes(key), key);
  assert.match(prompt, /安静/);
  assert.match(prompt, /关系|认知/);
  assert.match(prompt, /"chapter":3/);
});

test('scene results require exact coverage and return results in canonical scene order', () => {
  const plan = parseNovelScenePlan(outline({ scenes: [scene, scene] }), 3);
  const parsed = validateNovelSceneResults([result({ id: 'S002' }), result()], plan.scenes, prose);
  assert.equal(parsed.valid, true);
  assert.deepEqual(parsed.results.map(item => item.id), ['S001', 'S002']);
  for (const entries of [[], [result()], [result(), result()], [result(), result({ id: 'S003' })], [result(), result({ id: 'S002' }), result({ id: 'S003' })], null, {}]) {
    const invalid = validateNovelSceneResults(entries, plan.scenes, prose);
    assert.equal(invalid.valid, false);
    assert.deepEqual(invalid.results, []);
  }
});

test('fulfilled and partial scenes require located verbatim evidence, never normalized or invented quotes', () => {
  const plan = parseNovelScenePlan(outline(), 3);
  for (const status of ['fulfilled', 'partial']) {
    for (const evidence of ['', null, '答应先陪他，走到渡口', '正文中不存在的证据']) {
      assert.equal(validateNovelSceneResults([result({ status, evidence, remainingProblem: '仍缺少阻力。' })], plan.scenes, prose).valid, false);
    }
    assert.equal(validateNovelSceneResults([result({ status, evidence: '  答应先陪他走到渡口  ', remainingProblem: '仍缺少阻力。' })], plan.scenes, prose).valid, true);
  }
});

test('missing scenes allow empty evidence but require an actionable remaining problem and reject invented evidence', () => {
  const plan = parseNovelScenePlan(outline(), 3);
  const missing = result({ status: 'missing', evidence: '', change: '', remainingProblem: '未呈现坦白之后的关系变化。' });
  assert.equal(validateNovelSceneResults([missing], plan.scenes, prose).valid, true);
  for (const changes of [{ evidence: '不存在' }, { evidence: null }, { remainingProblem: '' }, { remainingProblem: {} }]) {
    assert.equal(validateNovelSceneResults([{ ...missing, ...changes }], plan.scenes, prose).valid, false);
  }
});

test('results reject invalid statuses, non-string or excessive fields, and missing change descriptions', () => {
  const plan = parseNovelScenePlan(outline(), 3);
  for (const changes of [{ status: 'done' }, { change: '' }, { change: 1 }, { remainingProblem: null }, { change: '字'.repeat(1001) }, { remainingProblem: '字'.repeat(1001) }, { evidence: '字'.repeat(2001) }, { status: 'partial', remainingProblem: '' }]) {
    assert.equal(validateNovelSceneResults([result(changes)], plan.scenes, prose).valid, false);
  }
});
