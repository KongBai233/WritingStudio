import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyNovelRevisionQuality } from '../novel-pipeline.mjs';
import { parseNovelRevisionVerification, computeNovelPublicationAssessment } from '../novel-quality-verification.mjs';

const prose = '他推开院门，又把刚才的话解释了一遍，直到对方移开目光才停下来。';
const defect = { severity: 'major', category: 'anti_ai', evidence: '又把刚才的话解释了一遍', fix: '删去重复解释' };
const semantic = (issueResults = [], newIssues = []) => JSON.stringify({ chapter: 1, summary: '复审完成', issueResults, newIssues, scores: { editorialQuality: 85, retentionPotential: 80 }, nextActions: [] });
async function assess(revision, previousIssues = [], findings = []) {
  const replies = [semantic(previousIssues.map(issue => ({ issueId: issue.id, status: 'resolved', revisedEvidence: revision, remainingProblem: '' }))), JSON.stringify({ summary: '盲读完成', issues: findings })];
  return (await verifyNovelRevisionQuality({ chapter: 1, draft: '他走到门口。', revision, previousIssues, readerReview: true, modelCall: async () => replies.shift() })).verification;
}

test('unchanged or punctuation-only prose cannot clear a carried reader major issue, including after persistence', async () => {
  const first = await assess(prose, [], [defect]);
  for (const revision of [prose, prose.replace('，', '；')]) {
    const next = await assess(revision, JSON.parse(JSON.stringify(first.issues)));
    assert.equal(next.issues[0].status, 'unresolved');
    assert.equal(computeNovelPublicationAssessment({ verification: next }).status, 'needs_work');
  }
  const repaired = await assess('他推开院门，见对方移开目光，便把解释咽了回去。', first.issues);
  assert.equal(repaired.issues[0].status, 'resolved');
  assert.equal(computeNovelPublicationAssessment({ verification: repaired }).status, 'publish_ready');
});

test('legacy carried major issues without a revision baseline fail closed', async () => {
  const result = await assess(prose, [{ ...defect, id: 'V001', source: 'verification', status: 'unresolved' }]);
  assert.equal(result.issues[0].status, 'unresolved');
});

test('new verifier issues require evidence in revised prose', () => {
  const parse = evidence => parseNovelRevisionVerification(semantic([], [{ ...defect, evidence }]), { chapter: 1, draftText: '他走到门口。', revisionText: prose });
  assert.equal(parse('张三登上了月球飞船。').valid, false);
  assert.equal(parse('……').valid, false);
  assert.equal(parse(defect.evidence).valid, true);
});

test('semantic review preserves verbatim evidence across Windows line endings and rejects changed punctuation', () => {
  const draftText = '她握着钥匙。';
  const revisionText = '她把钥匙递给周叔，\r\n他翻开登记簿。';
  const parse = evidence => parseNovelRevisionVerification(semantic([], [{ ...defect, evidence }]), {
    chapter: 1, draftText, revisionText
  });
  const valid = parse('她把钥匙递给周叔，\n他翻开登记簿');
  assert.equal(valid.valid, true);
  assert.equal(valid.verification.issues[0].evidence, '她把钥匙递给周叔，\r\n他翻开登记簿');
  assert.equal(parse('她把钥匙递给周叔。他翻开登记簿').valid, false);
  assert.equal(parse('她把钥匙递给周叔，他翻开登记簿').valid, false);
});

test('a made-up quote cannot mark a previous defect resolved', () => {
  const issueLedger = [{ ...defect, id: 'R001' }];
  const revisionText = '她问：“你敢开门？”';
  const output = semantic([{ issueId: 'R001', status: 'resolved', revisedEvidence: '你敢开门！', remainingProblem: '' }]);
  const parsed = parseNovelRevisionVerification(output, { chapter: 1, draftText: '她敲门。', revisionText, issueLedger });
  assert.equal(parsed.valid, true);
  assert.equal(parsed.verification.issues[0].status, 'unresolved');
  assert.equal(parsed.verification.issues[0].revisedEvidence, '');
});

test('semantic issues retain their baseline through a failed verification and can resolve after repair', async () => {
  const first = (await verifyNovelRevisionQuality({ chapter: 1, draft: '初稿', revision: prose,
    modelCall: async () => semantic([], [defect]) })).verification;
  const repaired = '他推开院门，见对方移开目光，便把解释咽了回去。';
  const failed = (await verifyNovelRevisionQuality({ chapter: 1, draft: '初稿', revision: repaired, previousIssues: first.issues,
    modelCall: async () => { throw new Error('offline'); } })).verification;
  assert.equal(failed.issues[0].revisionFingerprint, first.issues[0].revisionFingerprint);
  const result = await assess(repaired, failed.issues);
  assert.equal(result.issues[0].status, 'resolved');
  assert.equal(computeNovelPublicationAssessment({ verification: result }).status, 'publish_ready');
});

test('invented evidence retries once and fails closed without discarding prose', async () => {
  let calls = 0;
  const result = await verifyNovelRevisionQuality({ chapter: 1, draft: '初稿', revision: prose,
    modelCall: async () => { calls++; return semantic([], [{ ...defect, evidence: '不存在的飞船' }]); } });
  assert.equal(calls, 2);
  assert.equal(result.verification.valid, false);
  assert.equal(computeNovelPublicationAssessment({ verification: result.verification }).status, 'needs_work');
});
