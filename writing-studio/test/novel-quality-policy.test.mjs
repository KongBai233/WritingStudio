import assert from 'node:assert/strict';
import test from 'node:test';
import { novelTargetStatus } from '../lib.mjs';
import * as proseQuality from '../novel-prose-quality.mjs';

const verification = await import('../novel-quality-verification.mjs').catch(() => ({}));

function exported(module, name) {
  assert.equal(typeof module[name], 'function', `${name} must be exported`);
  return module[name];
}

function majorIssue(overrides = {}) {
  return {
    severity: 'major',
    category: 'continuity',
    evidence: '林逸已经进入学院并完成训练。',
    fix: '删除提前发生的学院剧情，只保留前往学院的目标。',
    ...overrides
  };
}

function verifierOutput(overrides = {}) {
  return JSON.stringify({
    chapter: 2,
    summary: '返修结果复审。',
    issueResults: [{
      issueId: 'R001',
      status: 'resolved',
      revisedEvidence: '林逸沿着山道继续前行，学院仍在五里之外。',
      remainingProblem: ''
    }],
    newIssues: [],
    scores: {
      editorialQuality: 82,
      retentionPotential: 76
    },
    nextActions: [],
    ...overrides
  });
}

test('review issues receive server-owned stable identifiers', () => {
  const normalizeReviewIssueLedger = exported(verification, 'normalizeReviewIssueLedger');
  const ledger = normalizeReviewIssueLedger({
    issues: [
      { id: 'model-id', ...majorIssue() },
      majorIssue({ severity: 'minor', category: 'style', evidence: '重复句式。' }),
      majorIssue({ id: 'model-id', category: 'pacing', evidence: '一章跨越多个阶段。' })
    ]
  });

  assert.deepEqual(ledger.map(issue => issue.id), ['R001', 'R002', 'R003']);
  assert.deepEqual(ledger.map(issue => issue.status), ['unresolved', 'unresolved', 'unresolved']);
  assert.equal(ledger[0].source, 'review');
});

test('semantic verification requires every reviewed issue and validates revised evidence', () => {
  const normalizeReviewIssueLedger = exported(verification, 'normalizeReviewIssueLedger');
  const parseNovelRevisionVerification = exported(verification, 'parseNovelRevisionVerification');
  const ledger = normalizeReviewIssueLedger({ issues: [majorIssue()] });
  const revisionText = '林逸沿着山道继续前行，学院仍在五里之外。天黑之前，他必须找到落脚处。';
  const result = parseNovelRevisionVerification(verifierOutput(), {
    chapter: 2,
    issueLedger: ledger,
    draftText: '林逸已经进入学院并完成训练。',
    revisionText
  });

  assert.equal(result.valid, true);
  assert.equal(result.verification.issues[0].status, 'resolved');
  assert.equal(result.verification.issues[0].revisedEvidence, '林逸沿着山道继续前行，学院仍在五里之外。');
});

test('semantic verifier prompt maps repeated descriptions to a category accepted by the parser', () => {
  const prompt = verification.buildNovelRevisionVerificationPrompt();
  assert.match(prompt, /重复描写、重复解释归入 style/);
  const text = '她重复讲述了这一点。';
  const makeOutput = category => verifierOutput({
    issueResults: [], newIssues: [{ category, severity: 'minor', evidence: text, fix: '删去重复解释。' }]
  });
  const options = { chapter: 2, issueLedger: [], revisionText: text };
  assert.equal(verification.parseNovelRevisionVerification(makeOutput('style'), options).valid, true);
  assert.match(verification.parseNovelRevisionVerification(makeOutput('redundancy'), options).problems.join('\n'), /category 无效/);
});

test('semantic verification rejects raw scores outside the declared 0-100 range', () => {
  const normalizeReviewIssueLedger = exported(verification, 'normalizeReviewIssueLedger');
  const parseNovelRevisionVerification = exported(verification, 'parseNovelRevisionVerification');
  const ledger = normalizeReviewIssueLedger({ issues: [majorIssue()] });
  const options = {
    chapter: 2,
    issueLedger: ledger,
    draftText: '林逸已经进入学院并完成训练。',
    revisionText: '林逸沿着山道继续前行，学院仍在五里之外。'
  };

  for (const scores of [
    { editorialQuality: 999, retentionPotential: 76 },
    { editorialQuality: 82, retentionPotential: -1 },
    { editorialQuality: '82', retentionPotential: 76 }
  ]) {
    const result = parseNovelRevisionVerification(verifierOutput({ scores }), options);
    assert.equal(result.valid, false, JSON.stringify(scores));
    assert.match(result.problems.join('\n'), /0-100/);
  }
});

test('semantic verification accepts the exact 0 and 100 score boundaries', () => {
  const normalizeReviewIssueLedger = exported(verification, 'normalizeReviewIssueLedger');
  const parseNovelRevisionVerification = exported(verification, 'parseNovelRevisionVerification');
  const ledger = normalizeReviewIssueLedger({ issues: [majorIssue()] });
  const result = parseNovelRevisionVerification(verifierOutput({
    scores: { editorialQuality: 0, retentionPotential: 100 }
  }), {
    chapter: 2,
    issueLedger: ledger,
    draftText: '林逸已经进入学院并完成训练。',
    revisionText: '林逸沿着山道继续前行，学院仍在五里之外。'
  });

  assert.equal(result.valid, true);
  assert.deepEqual(result.verification.scores, { editorialQuality: 0, retentionPotential: 100 });
});

test('a resolved claim without evidence in revised prose is downgraded to unresolved', () => {
  const normalizeReviewIssueLedger = exported(verification, 'normalizeReviewIssueLedger');
  const parseNovelRevisionVerification = exported(verification, 'parseNovelRevisionVerification');
  const ledger = normalizeReviewIssueLedger({ issues: [majorIssue()] });
  const result = parseNovelRevisionVerification(verifierOutput({
    issueResults: [{
      issueId: 'R001',
      status: 'resolved',
      revisedEvidence: '这句证据并不存在。',
      remainingProblem: ''
    }]
  }), {
    chapter: 2,
    issueLedger: ledger,
    draftText: '林逸已经进入学院并完成训练。',
    revisionText: '林逸沿着山道前行。'
  });

  assert.equal(result.valid, true);
  assert.equal(result.verification.issues[0].status, 'unresolved');
  assert.match(result.verification.issues[0].remainingProblem, /证据/);
});

test('unchanged prose cannot self-certify a major semantic issue as resolved', () => {
  const normalizeReviewIssueLedger = exported(verification, 'normalizeReviewIssueLedger');
  const parseNovelRevisionVerification = exported(verification, 'parseNovelRevisionVerification');
  const ledger = normalizeReviewIssueLedger({ issues: [majorIssue()] });
  const draftText = '林逸已经进入学院——并完成训练。导师告诉他，武魂之路很长。';
  const revisionText = '林逸已经进入学院，并完成训练。导师告诉他，武魂之路很长。';
  const result = parseNovelRevisionVerification(verifierOutput({
    issueResults: [{
      issueId: 'R001',
      status: 'resolved',
      revisedEvidence: '林逸已经进入学院，并完成训练。',
      remainingProblem: ''
    }]
  }), { chapter: 2, issueLedger: ledger, draftText, revisionText });

  assert.equal(result.valid, true);
  assert.equal(result.verification.meaningfulRevision, false);
  assert.equal(result.verification.issues[0].status, 'unresolved');
});

test('new semantic defects receive server-owned verifier identifiers', () => {
  const normalizeReviewIssueLedger = exported(verification, 'normalizeReviewIssueLedger');
  const parseNovelRevisionVerification = exported(verification, 'parseNovelRevisionVerification');
  const ledger = normalizeReviewIssueLedger({ issues: [majorIssue()] });
  const result = parseNovelRevisionVerification(verifierOutput({
    newIssues: [{
      id: 'invented',
      severity: 'major',
      category: 'character',
      evidence: '追兵没有理由便主动离开。',
      fix: '补充可见且可信的撤退原因。'
    }]
  }), {
    chapter: 2,
    issueLedger: ledger,
    draftText: '林逸已经进入学院并完成训练。',
    revisionText: '林逸沿着山道继续前行，学院仍在五里之外。追兵没有理由便主动离开。'
  });

  assert.equal(result.valid, true);
  assert.equal(result.verification.issues.at(-1).id, 'V001');
  assert.equal(result.verification.issues.at(-1).status, 'unresolved');
});

test('publication policy fails closed for unresolved issues, scores and length', () => {
  const computeNovelPublicationAssessment = exported(verification, 'computeNovelPublicationAssessment');
  const base = {
    verification: {
      valid: true,
      issues: [],
      scores: { editorialQuality: 80, retentionPotential: 75 },
      attempts: 1,
      summary: '通过'
    },
    proseReport: { blockingCount: 0, advisoryCount: 0, rhythm: { passes: true } },
    lengthStatus: { target: 5000, minimum: 4500, maximum: 6000, characters: 5000, withinRange: true },
    revisionPasses: 1,
    now: '2026-08-30T00:00:00.000Z'
  };

  assert.equal(computeNovelPublicationAssessment(base).status, 'publish_ready');
  assert.equal(computeNovelPublicationAssessment({
    ...base,
    verification: { ...base.verification, issues: [{ ...majorIssue(), id: 'R001', status: 'unresolved' }] }
  }).status, 'needs_work');
  assert.equal(computeNovelPublicationAssessment({
    ...base,
    verification: { ...base.verification, scores: { editorialQuality: 74, retentionPotential: 90 } }
  }).status, 'needs_work');
  assert.equal(computeNovelPublicationAssessment({
    ...base,
    verification: { ...base.verification, scores: { editorialQuality: 90, retentionPotential: 69 } }
  }).status, 'needs_work');
  assert.equal(computeNovelPublicationAssessment({
    ...base,
    lengthStatus: { ...base.lengthStatus, characters: 7957, withinRange: false, exceedsMaximum: true }
  }).status, 'needs_work');
  assert.equal(computeNovelPublicationAssessment({
    ...base,
    verification: { ...base.verification, scores: { editorialQuality: 999, retentionPotential: 90 } }
  }).status, 'needs_work');
});

test('malformed new verifier issues invalidate the response instead of disappearing', () => {
  const ledger = verification.normalizeReviewIssueLedger({ issues: [majorIssue()] });
  for (const candidate of [
    null, '严重问题', [],
    majorIssue({ severity: 'critical' }),
    majorIssue({ category: 'unknown' }),
    majorIssue({ evidence: '' }),
    majorIssue({ evidence: { text: '证据' } }),
    majorIssue({ fix: undefined }),
    majorIssue({ fix: '  ' }),
    majorIssue({ fix: ['修复'] })
  ]) {
    const result = verification.parseNovelRevisionVerification(verifierOutput({ newIssues: [candidate] }), {
      chapter: 2, issueLedger: ledger,
      draftText: '林逸已经进入学院并完成训练。',
      revisionText: '林逸沿着山道继续前行，学院仍在五里之外。'
    });
    assert.equal(result.valid, false, JSON.stringify(candidate));
    assert.match(result.problems.join('\n'), /newIssues\[0\]/);
    assert.equal(result.verification.errorCode, 'verification_invalid');
    assert.deepEqual(result.verification.issues, ledger);
  }
});

test('fractional verifier scores remain exact through parsing and publication assessment', () => {
  for (const [scores, reasons] of [
    [{ editorialQuality: 74.9, retentionPotential: 80 }, ['editorial_quality_below_75']],
    [{ editorialQuality: 80, retentionPotential: 69.9 }, ['retention_potential_below_70']],
    [{ editorialQuality: 75, retentionPotential: 70 }, []]
  ]) {
    const result = verification.parseNovelRevisionVerification(verifierOutput({ scores, issueResults: [] }), {
      chapter: 2, issueLedger: [], draftText: '旧稿', revisionText: '新稿'
    });
    assert.equal(result.valid, true);
    assert.deepEqual(result.verification.scores, scores);
    const assessment = verification.computeNovelPublicationAssessment({ verification: result.verification });
    assert.deepEqual(assessment.reasonCodes, reasons);
    assert.equal(assessment.status, reasons.length ? 'needs_work' : 'publish_ready');
    assert.equal(assessment.scores.editorialQuality, scores.editorialQuality);
    assert.equal(assessment.scores.retentionPotential, scores.retentionPotential);
  }
});

test('valid verification never offers failure retry, even when quality gates fail', () => {
  const base = { valid: true, issues: [], scores: { editorialQuality: 85, retentionPotential: 80 } };
  for (const value of [
    base,
    { ...base, scores: { editorialQuality: 74, retentionPotential: 80 } },
    { ...base, issues: [{ ...majorIssue(), status: 'unresolved' }] },
    { ...base, errorCode: 'verification_invalid' }
  ]) {
    assert.equal(verification.computeNovelPublicationAssessment({ verification: value }).retryable, false);
  }
});

test('unavailable verification preserves its retry reason even without scores', () => {
  const assessment = verification.computeNovelPublicationAssessment({
    verification: { valid: false, errorCode: 'verification_unavailable' }
  });
  assert.equal(assessment.status, 'needs_work');
  assert.equal(assessment.retryable, true);
  assert.deepEqual(assessment.reasonCodes, ['verification_unavailable']);
});

test('unavailable or invalid semantic verification is retryable and never publish ready', () => {
  const computeNovelPublicationAssessment = exported(verification, 'computeNovelPublicationAssessment');
  const assessment = computeNovelPublicationAssessment({
    verification: { valid: false, errorCode: 'verification_invalid', issues: [], attempts: 2 },
    proseReport: { blockingCount: 0, advisoryCount: 0, rhythm: { passes: true } },
    lengthStatus: { target: 5000, minimum: 4500, maximum: 6000, characters: 5000, withinRange: true },
    revisionPasses: 1,
    now: '2026-08-30T00:00:00.000Z'
  });

  assert.equal(assessment.status, 'needs_work');
  assert.deepEqual(assessment.reasonCodes, ['verification_invalid']);
  assert.equal(assessment.retryable, true);
});

test('novel target status exposes the 120 percent publication maximum', () => {
  const status = novelTargetStatus('甲'.repeat(121), 100);
  assert.equal(status.maximum, 120);
  assert.equal(status.exceedsMaximum, true);
  assert.equal(status.withinRange, false);
});

test('connected prose passes deterministic rhythm analysis', () => {
  const inspectNovelRhythm = exported(proseQuality, 'inspectNovelRhythm');
  const text = [
    '林逸沿着潮湿山道往前走，鞋底每一次落下都会带起细碎泥水，沿路留下了无法掩盖的痕迹。',
    '远处的院墙仍藏在晨雾里，他只能凭钟声判断自己没有走偏，随即把步子放慢以免错过岔路。',
    '胸口的旧伤随着呼吸发紧，却也提醒他不能在林家追兵赶来前停步，只得扶着湿冷的石壁继续向前。',
    '他把玉佩塞进贴身衣袋，又用布条重新缠住仍在渗血的手掌，免得血迹把追兵直接引到藏身处。',
    '山风穿过松林时带来马匹的气味，让他立刻离开了无遮无挡的石路，借着树干遮住自己弯腰的身影。',
    '灌木后的土坡不算安全，但至少能让经过的人先暴露在他的视线里，而不至于先发现他的脚印。',
    '林逸伏低身体耐心等了片刻，直到两名护卫的谈话被风送到近处，才辨认出他们要去的方向。',
    '他们并不知道他已经醒来，这一点微小的信息差成了眼下唯一的筹码。'
  ].join('\n\n');
  const report = inspectNovelRhythm(text, { profile: 'connected' });

  assert.equal(report.profile, 'connected');
  assert.equal(report.eligible, true);
  assert.equal(report.passes, true);
  assert.equal(report.shortSentenceRatio <= 25, true);
});

test('connected prose rejects dense micro-sentence fragmentation', () => {
  const inspectNovelRhythm = exported(proseQuality, 'inspectNovelRhythm');
  const text = ['雨停了。', '门开了。', '没人。', '风又起。', '林逸抬头。', '钟响了。', '他没动。', '脚步近了。', '刀出鞘。', '血落下。'].join('\n\n');
  const report = inspectNovelRhythm(text, { profile: 'connected' });

  assert.equal(report.eligible, true);
  assert.equal(report.passes, false);
  assert.equal(report.microSentenceRatio > 8, true);
  assert.equal(report.maxConsecutiveShortParagraphs >= 3, true);
  assert.equal(report.findings[0].type, 'rhythm-fragmentation');
});

test('connected rhythm detects repeated 19-to-29 character narrative sentences', () => {
  const sentence = '他沿着院墙慢慢往前走，听见门外传来脚步声。';
  const report = proseQuality.inspectNovelRhythm(Array(10).fill(sentence).join('\n\n'), { profile: 'connected' });
  assert.equal(report.shortSentenceCount, 10);
  assert.equal(report.fragmentedSentenceRatio, 100);
  assert.equal(report.passes, false);
});

test('very short narration can still block rhythm inside full-length paragraphs', () => {
  const report = proseQuality.inspectNovelRhythm(Array(3).fill(
    '他把那封旧信递了过去。她把发凉的手收回袖里。周叔望着窗台沉默了半晌。门房听见脚步停在窗下，便推开小窗请他们把东西拿到灯下说清楚。'
  ).join('\n\n'));
  assert.equal(report.maxConsecutiveShortParagraphs, 0);
  assert.ok(report.fragmentedSentenceRatio > 25);
  assert.ok(report.microSentenceRatio <= 8);
  assert.equal(report.passes, false);
});

test('short-paragraph evidence points to the offending run when ratios pass', () => {
  const short = '他沿着院墙慢慢往前走，听见门外传来脚步声。';
  const long = '灯笼照亮了廊下的石阶，他瞥见门口已经聚了不少人，便把信藏进衣襟，沿原路往后退。';
  const body = [short, ...Array(6).fill(long), short, short, short, ...Array(6).fill(long)];
  const report = proseQuality.inspectNovelRhythm(body.join('\n\n'));
  assert.equal(report.fragmentedSentenceRatio, 25);
  assert.equal(report.maxConsecutiveShortParagraphs, 3);
  assert.equal(report.passes, false);
  assert.deepEqual(report.findings[0].examples.map(example => example.line), [15, 17, 19]);
});

test('repeated pairs of short paragraphs cannot all claim a climax exception', () => {
  const long = '他顺着院墙慢慢走到后门，把手里的信纸藏进墙缝，直到外面的脚步彻底消失才敢松开一直攥紧的手。';
  const text = Array(8).fill([long, '门开了。', '他没动。'].join('\n\n')).join('\n\n') + '\n\n' + long;
  const report = proseQuality.inspectNovelRhythm(text, { profile: 'connected' });
  assert.equal(report.passes, false);
  assert.ok(report.purposefulShortSentenceCount <= 2);
});

test('single-newline narrative micro-sentences remain eligible for rhythm checks', () => {
  const inspectNovelRhythm = exported(proseQuality, 'inspectNovelRhythm');
  const text = ['雨停了。', '门开了。', '没人。', '风又起。', '林逸抬头。', '钟响了。', '他没动。', '脚步近了。', '刀出鞘。', '血落下。'].join('\n');
  const report = inspectNovelRhythm(text, { profile: 'connected' });

  assert.equal(report.narrativeSentenceCount, 10);
  assert.equal(report.excludedLineCount, 0);
  assert.equal(report.eligible, true);
  assert.equal(report.passes, false);
});

test('dialogue, system messages and explicitly marked verse do not inflate narrative short-sentence ratios', () => {
  const inspectNovelRhythm = exported(proseQuality, 'inspectNovelRhythm');
  const text = [
    '“走？”',
    '“不走。”',
    '“他们来了。”',
    '【系统提示：共鸣结束】',
    '【诗歌】',
    '十步杀一人，',
    '千里不留行。'
  ].join('\n');
  const report = inspectNovelRhythm(text, { profile: 'connected' });

  assert.equal(report.narrativeSentenceCount, 0);
  assert.equal(report.excludedLineCount, 7);
  assert.equal(report.eligible, false);
  assert.equal(report.passes, true);
});

test('verse exclusion ends when ordinary long narration resumes without a blank line', () => {
  const report = proseQuality.inspectNovelRhythm([
    '【诗歌】', '十步杀一人，', '千里不留行。',
    '他念完诗，收起纸卷，然后转过身去查看院子外面发生了什么。',
    '雨停了。', '门开了。', '没人。', '风又起。', '林逸抬头。',
    '钟响了。', '他没动。', '脚步近了。', '刀出鞘。', '血落下。'
  ].join('\n'), { profile: 'connected' });
  assert.equal(report.excludedLineCount, 3);
  assert.equal(report.narrativeSentenceCount, 11);
  assert.equal(report.eligible, true);
  assert.equal(report.passes, false);
});

test('dialogue, headings and system lines terminate a preceding short-verse run', () => {
  for (const boundary of ['“诗念完了。”', '## 院外', '【系统提示：吟诵结束】', '【诗歌结束】']) {
    const report = proseQuality.inspectNovelRhythm([
      '【诗歌】', '十步杀一人，', '千里不留行。', boundary,
      '雨停了。', '门开了。', '没人。', '风又起。', '林逸抬头。',
      '钟响了。', '他没动。', '脚步近了。'
    ].join('\n'), { profile: 'connected' });
    assert.equal(report.narrativeSentenceCount, 8, boundary);
    assert.equal(report.excludedLineCount, 4, boundary);
    assert.equal(report.passes, false, boundary);
  }
});

test('balanced profile permits prose that intentionally exceeds connected limits', () => {
  const inspectNovelRhythm = exported(proseQuality, 'inspectNovelRhythm');
  const sentences = [
    '林逸把信纸压在灯下，逐行核对那些被雨水晕开的名字。',
    '门外忽然传来敲击声。',
    '他没有立刻回头，只把最关键的一页折进袖口深处。',
    '寒风顺着窗缝钻进来。',
    '窗外的人影停在原地，显然也在等待屋里先露出破绽。',
    '林逸吹灭油灯。',
    '黑暗遮住了桌上的地图，也让双方暂时失去了判断距离的依据。',
    '院门外的脚步重新移动，却没有像他预想的那样直接逼近。',
    '他借着墙壁掩护换到门侧，手掌始终没有离开藏着短刃的腰带。',
    '下一声鸟鸣从屋后传来，终于暴露了对方真正准备进入的位置。'
  ].join('\n\n');

  assert.equal(inspectNovelRhythm(sentences, { profile: 'connected' }).passes, false);
  assert.equal(inspectNovelRhythm(sentences, { profile: 'balanced' }).passes, true);
  assert.equal(inspectNovelRhythm(sentences, { profile: 'punchy' }).passes, true);
});

test('a localized two-beat climax does not fragment otherwise connected narration', () => {
  const inspectNovelRhythm = exported(proseQuality, 'inspectNovelRhythm');
  const text = [
    '林逸沿着潮湿山道往前走，鞋底每一次落下都会带起细碎泥水，沿路留下了无法掩盖的痕迹。',
    '远处的院墙仍藏在晨雾里，他只能凭钟声判断自己没有走偏，随即把步子放慢以免错过岔路。',
    '刀光骤起。',
    '近在眼前。',
    '他借下坡的冲势错开半步，让刀锋擦着肩头劈进身后的树干，趁对方尚未收手便压住刀背。',
    '追兵来不及拔刀，林逸已经扣住他的手腕，将两个人的位置彻底调换。',
    '山风穿过松林时带来第二匹马的气味，提醒他真正的危险仍在后面。',
    '林逸没有恋战，夺下对方腰牌后立刻翻过土坡，重新藏进更深的林影。'
  ].join('\n\n');
  const report = inspectNovelRhythm(text, { profile: 'connected' });

  assert.equal(report.eligible, true);
  assert.equal(report.maxConsecutiveShortParagraphs, 2);
  assert.equal(report.passes, true);
});
