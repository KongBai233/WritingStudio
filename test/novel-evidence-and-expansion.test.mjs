import assert from 'node:assert/strict';
import test from 'node:test';
import {
  locateContiguousReflowedEvidence,
  locateLinePreservingEvidence
} from '../novel-evidence-match.mjs';
import {
  buildSceneLevelExpansionGuidance,
  buildTargetedNovelRevisionPrompt,
  parseNovelRevisionVerification
} from '../novel-quality-verification.mjs';
import { validateNovelSceneResults } from '../novel-scene-acceptance.mjs';
import { validateNovelCharacterStates } from '../novel-character-state.mjs';

test('evidence locators recover typographic quote, ellipsis, dash, and outer-wrapper variants while rejecting paraphrases and dropped breaks', () => {
  const prose = [
    '林逸嘴角勾起一丝弧度，轻声说道：“天赋异禀……”',
    '',
    '苏清歌抬起冰杖——蓝光微闪，‘寒梅’虚影悄然绽放。'
  ].join('\n');

  // Straight quotes + ASCII ellipsis -> returns exact original prose substring
  const lineHit = locateLinePreservingEvidence(prose, '林逸嘴角勾起一丝弧度，轻声说道："天赋异禀..."');
  assert.equal(lineHit, '林逸嘴角勾起一丝弧度，轻声说道：“天赋异禀……”');

  // Corner quotes + ASCII dash + straight single quotes
  const lineHit2 = locateLinePreservingEvidence(prose, '「苏清歌抬起冰杖--蓝光微闪，\'寒梅\'虚影悄然绽放。」');
  assert.equal(lineHit2, '苏清歌抬起冰杖——蓝光微闪，‘寒梅’虚影悄然绽放。');

  // Contiguous reflow across paragraph break with straight quotes
  const sceneHit = locateContiguousReflowedEvidence(
    prose,
    '轻声说道："天赋异禀..." 苏清歌抬起冰杖--蓝光微闪'
  );
  assert.equal(sceneHit, '轻声说道：“天赋异禀……”\n\n苏清歌抬起冰杖——蓝光微闪');

  // Still strictly rejects paraphrasing, altered commas/periods, or dropped newlines in line-preserving mode
  assert.equal(locateLinePreservingEvidence(prose, '林逸笑着说：“天赋异禀……”'), '');
  assert.equal(locateLinePreservingEvidence(prose, '林逸嘴角勾起一丝弧度。轻声说道：“天赋异禀……”'), '');
  assert.equal(locateLinePreservingEvidence(prose, '轻声说道：“天赋异禀……”苏清歌抬起冰杖——蓝光微闪'), '');
});

test('scene acceptance, revision verification, and character state validation canonicalize typographic quote variants to exact prose', () => {
  const prose = '林逸收起旧书，平静道：“我还不知道玉佩的来历。”\n\n苏清歌颔首，冰晶长杖轻点青石。';

  // Scene acceptance with straight quotes
  const sceneCheck = validateNovelSceneResults(
    [{
      id: 'S001',
      status: 'fulfilled',
      evidence: '林逸收起旧书，平静道："我还不知道玉佩的来历。"',
      change: '两人建立初步试探与信任。',
      remainingProblem: ''
    }],
    [{ id: 'S001', goal: '试探', motivation: '确认异常', conflict: '戒备', choice: '坦白部分信息', outcome: '初步信任' }],
    prose
  );
  assert.equal(sceneCheck.valid, true);
  assert.equal(sceneCheck.results[0].evidence, '林逸收起旧书，平静道：“我还不知道玉佩的来历。”');

  // Character state with corner-wrapped straight quotes
  const stateData = {
    chapter: 5,
    knowledgeStates: [{
      character: '林逸',
      fact: '玉佩来历',
      status: 'unknown',
      evidence: '「林逸收起旧书，平静道："我还不知道玉佩的来历。"」'
    }]
  };
  assert.deepEqual(validateNovelCharacterStates(stateData, prose, 5), []);
  assert.equal(stateData.knowledgeStates[0].evidence, '林逸收起旧书，平静道：“我还不知道玉佩的来历。”');

  // Revision verification newIssue with straight quotes
  const verification = parseNovelRevisionVerification(JSON.stringify({
    chapter: 5,
    summary: '复审完成',
    issueResults: [],
    newIssues: [{
      severity: 'minor',
      category: 'style',
      evidence: '林逸收起旧书，平静道："我还不知道玉佩的来历。"',
      relatedEvidence: [],
      fix: '可压缩动作过渡'
    }],
    scores: { editorialQuality: 84, retentionPotential: 82 },
    nextActions: []
  }), {
    chapter: 5,
    issueLedger: [],
    draftText: '旧初稿内容。',
    revisionText: prose
  });
  assert.equal(verification.valid, true);
  assert.equal(verification.verification.issues[0].evidence, '林逸收起旧书，平静道：“我还不知道玉佩的来历。”');
});

test('targeted revision prompt generates concrete scene-level expansion allocation when prose is below minimum length', () => {
  const outline = JSON.stringify({
    chapter: 5,
    summary: '林逸与苏清歌在后山梅林切磋并初步建立信任。',
    scenes: [
      { title: '梅林夜访', goal: '确认异常', motivation: '好奇', conflict: '双方戒备试探', choice: '林逸承认双武魂潜力', outcome: '苏清歌放下部分防备' },
      { title: '寒梅试剑', goal: '切磋验证', motivation: '验证意境', conflict: '冰晶压制与精神力消耗', choice: '林逸以诗画点拨', outcome: '冰晶形态产生松动' },
      { title: '月下约定', goal: '确立盟友', motivation: '应对宗门压力', conflict: '家族束缚', choice: '约定互通消息', outcome: '核心小队雏形确立' }
    ]
  });
  const lengthStatus = { target: 5000, minimum: 4500, maximum: 6000, characters: 3662, needsContinuation: true };
  const sceneAssessment = {
    valid: true,
    results: [
      { id: 'S001', status: 'fulfilled', evidence: 'x', change: 'ok', remainingProblem: '' },
      { id: 'S002', status: 'partial', evidence: 'y', change: 'partial', remainingProblem: '缺少点拨过程细节' },
      { id: 'S003', status: 'fulfilled', evidence: 'z', change: 'ok', remainingProblem: '' }
    ]
  };

  const guidance = buildSceneLevelExpansionGuidance(outline, lengthStatus, sceneAssessment);
  assert.match(guidance, /场景级字数补足分配/);
  assert.match(guidance, /当前低于下限 838 字符/);
  assert.match(guidance, /S002（寒梅试剑）/);
  // Incomplete scene S002 must be prioritized before fulfilled scenes
  assert.ok(guidance.indexOf('S002（寒梅试剑）') < guidance.indexOf('S001（梅林夜访）'));

  const prompt = buildTargetedNovelRevisionPrompt({
    revision: '当前短正文。',
    outline,
    targetLength: 5000,
    lengthStatus,
    sceneAssessment
  });
  assert.match(prompt, /场景级字数补足分配/);
  assert.match(prompt, /严禁在章末落点之后擅自续写新场景/);

  // No expansion allocation when prose is already within allowed length range
  const okPrompt = buildTargetedNovelRevisionPrompt({
    revision: '当前达标正文。',
    outline,
    targetLength: 5000,
    lengthStatus: { target: 5000, minimum: 4500, maximum: 6000, characters: 4900, withinRange: true }
  });
  assert.doesNotMatch(okPrompt, /场景级字数补足分配/);
});
