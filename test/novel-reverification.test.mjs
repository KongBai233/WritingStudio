import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completeNovelPipelineStage,
  createNovelPipeline,
  reverifyNovelPipelineRevision,
  startNovelPipelineStage
} from '../novel-pipeline.mjs';

function completedRevisionPipeline({ legacy = false, reviewIssues = [] } = {}) {
  let pipeline = createNovelPipeline({
    executionMode: 'automatic',
    title: '复审测试',
    chapterNumber: 1,
    targetLength: 20,
    rhythmProfile: 'connected',
    sourceText: '林逸守卫故乡。'
  }, { id: `pipeline-reverify-${legacy ? 'legacy' : 'current'}` });
  const outputs = {
    init: '立项约束',
    architecture: '整书架构',
    outline: '本章结尾要守住院门。',
    draft: '林逸守在门前。',
    review: JSON.stringify({ chapter: 1, summary: '完成独立审查。', issues: reviewIssues, blockingIssues: [] })
  };
  for (const stage of ['init', 'architecture', 'outline', 'draft', 'review']) {
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output: outputs[stage] });
  }
  const revisionResult = {
    output: '林逸握紧剑柄守在门前，听见石阶外的脚步声。'
  };
  if (!legacy) {
    revisionResult.publicationAssessment = {
      version: 1,
      status: 'needs_work',
      reasonCodes: ['verification_unavailable'],
      retryable: true,
      revisionPasses: 1
    };
  }
  return completeNovelPipelineStage(startNovelPipelineStage(pipeline), 'revision', revisionResult);
}

function validVerification() {
  return JSON.stringify({
    chapter: 1,
    summary: '复审通过。',
    issueResults: [],
    newIssues: [],
    scores: { editorialQuality: 86, retentionPotential: 80 },
    nextActions: []
  });
}

test('semantic re-verification reassesses the stored final prose without rewriting it', async () => {
  const pipeline = completedRevisionPipeline();
  const original = structuredClone(pipeline);
  let calls = 0;

  const result = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => {
      calls += 1;
      return validVerification();
    }
  });

  assert.equal(calls, 1);
  assert.equal(result.output, pipeline.stages.revision.output);
  assert.equal(result.publicationAssessment.status, 'publish_ready');
  assert.equal(result.publicationAssessment.revisionPasses, 1);
  assert.deepEqual(pipeline, original, 'the verifier must not mutate or rewrite the stored pipeline');
});

test('manual re-verification also performs isolated reader review without changing saved prose', async () => {
  const pipeline = completedRevisionPipeline();
  const original = structuredClone(pipeline);
  const prompts = [];
  const result = await reverifyNovelPipelineRevision(pipeline, { readerReview: true, modelCall: async prompt => {
    prompts.push(prompt);
    return prompt.includes('正文盲读') ? JSON.stringify({ summary: '正文衔接自然', issues: [] }) : validVerification();
  } });
  assert.equal(prompts.length, 2);
  assert.doesNotMatch(prompts[1], /本章结尾要守住院门|审查问题账本/);
  assert.equal(result.publicationAssessment.readerReview.valid, true);
  assert.equal(result.output, pipeline.stages.revision.output);
  assert.deepEqual(pipeline, original);
});

test('invalid verifier output remains retryable needs_work and preserves prose', async () => {
  const pipeline = completedRevisionPipeline();
  const replies = ['已经很好了', '{"chapter":1}'];
  const result = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => replies.shift()
  });

  assert.equal(replies.length, 0);
  assert.equal(result.output, pipeline.stages.revision.output);
  assert.equal(result.publicationAssessment.status, 'needs_work');
  assert.equal(result.publicationAssessment.retryable, true);
  assert.deepEqual(result.publicationAssessment.reasonCodes, ['verification_invalid']);
});

test('malformed new issues trigger format correction and cannot silently certify prose', async () => {
  const pipeline = completedRevisionPipeline();
  const issue = { severity: 'major', category: 'continuity', evidence: '林逸握紧剑柄守在门前' };
  const invalid = { ...JSON.parse(validVerification()), newIssues: [issue] };
  const corrected = { ...invalid, newIssues: [{ ...issue, fix: '补足当前场景与上一章的衔接。' }] };
  const replies = [JSON.stringify(invalid), JSON.stringify(corrected)];
  const result = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => replies.shift()
  });
  assert.equal(replies.length, 0);
  assert.equal(result.output, pipeline.stages.revision.output);
  assert.equal(result.publicationAssessment.status, 'needs_work');
  assert.deepEqual(result.publicationAssessment.reasonCodes, ['unresolved_major_issues']);
  assert.equal(result.publicationAssessment.issues[0].id, 'V001');
});

test('exhausted malformed-new-issue correction keeps the saved revision unpublishable', async () => {
  const pipeline = completedRevisionPipeline();
  const reply = JSON.stringify({ ...JSON.parse(validVerification()), newIssues: [null] });
  let calls = 0;
  const result = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => { calls += 1; return reply; }
  });
  assert.equal(calls, 2);
  assert.equal(result.output, pipeline.stages.revision.output);
  assert.equal(result.publicationAssessment.status, 'needs_work');
  assert.deepEqual(result.publicationAssessment.reasonCodes, ['verification_invalid']);
  assert.equal(result.publicationAssessment.retryable, true);
});

test('re-verification does not round subthreshold scores into publication readiness', async () => {
  const pipeline = completedRevisionPipeline();
  const result = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => JSON.stringify({
      ...JSON.parse(validVerification()), scores: { editorialQuality: 74.9, retentionPotential: 69.9 }
    })
  });
  assert.equal(result.publicationAssessment.status, 'needs_work');
  assert.deepEqual(result.publicationAssessment.reasonCodes, ['editorial_quality_below_75', 'retention_potential_below_70']);
  assert.equal(result.output, pipeline.stages.revision.output);
});

test('unavailable verifier fails closed and keeps a retryable reason', async () => {
  const pipeline = completedRevisionPipeline();
  const result = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => { throw new Error('复审服务暂时不可用'); }
  });

  assert.equal(result.output, pipeline.stages.revision.output);
  assert.equal(result.publicationAssessment.status, 'needs_work');
  assert.equal(result.publicationAssessment.retryable, true);
  assert.deepEqual(result.publicationAssessment.reasonCodes, ['verification_unavailable']);
});

test('failed semantic re-verification preserves the unresolved review evidence ledger', async () => {
  const pipeline = completedRevisionPipeline({
    reviewIssues: [{
      severity: 'major',
      category: 'causality',
      evidence: '林逸守在门前。',
      fix: '补足林逸决定留下的直接原因。'
    }]
  });

  const unavailable = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => { throw new Error('复审服务暂时不可用'); }
  });
  assert.equal(unavailable.publicationAssessment.issues.length, 1);
  assert.equal(unavailable.publicationAssessment.issues[0].id, 'R001');
  assert.equal(unavailable.publicationAssessment.issues[0].status, 'unresolved');
  assert.deepEqual(
    unavailable.publicationAssessment.reasonCodes,
    ['verification_unavailable', 'unresolved_major_issues']
  );

  const invalid = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => '不是有效的复审 JSON'
  });
  assert.equal(invalid.publicationAssessment.issues.length, 1);
  assert.equal(invalid.publicationAssessment.issues[0].evidence, '林逸守在门前。');
  assert.deepEqual(
    invalid.publicationAssessment.reasonCodes,
    ['verification_invalid', 'unresolved_major_issues']
  );
});

test('re-verification keeps previously discovered verifier issues', async () => {
  const pipeline = completedRevisionPipeline();
  pipeline.stages.revision.publicationAssessment.issues = [{
    id: 'V001', severity: 'major', category: 'causality', evidence: '林逸握紧剑柄',
    fix: '补足守门原因', status: 'unresolved', source: 'verification'
  }];
  const result = await reverifyNovelPipelineRevision(pipeline, { modelCall: async () => validVerification() });
  assert.equal(result.publicationAssessment.status, 'needs_work');
  assert.equal(result.publicationAssessment.issues[0]?.id, 'V001');
  const resolved = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => JSON.stringify({
      ...JSON.parse(validVerification()),
      issueResults: [{ issueId: 'V001', status: 'resolved', revisedEvidence: '林逸握紧剑柄', remainingProblem: '' }],
      newIssues: [{ severity: 'minor', category: 'style', evidence: '林逸握紧剑柄', fix: '调整措辞' }]
    })
  });
  assert.equal(resolved.publicationAssessment.status, 'needs_work');
  assert.equal(resolved.publicationAssessment.issues[0].status, 'unresolved');
  assert.deepEqual(resolved.publicationAssessment.issues.map(issue => issue.id), ['V001', 'V002']);
});

test('legacy revision without an assessment can be semantically assessed', async () => {
  const pipeline = completedRevisionPipeline({ legacy: true });
  const result = await reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => validVerification()
  });

  assert.equal(pipeline.stages.revision.publicationAssessment, undefined);
  assert.equal(result.publicationAssessment.status, 'publish_ready');
});

test('semantic re-verification rejects stale revision provenance before calling the model', async () => {
  const pipeline = completedRevisionPipeline();
  pipeline.stages.revision.artifactProvenance.inputFingerprint = 'stale-fingerprint';
  let calls = 0;

  await assert.rejects(
    reverifyNovelPipelineRevision(pipeline, {
      modelCall: async () => { calls += 1; return validVerification(); }
    }),
    /来源|身份|过期|流水线/
  );
  assert.equal(calls, 0);
});
