import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyNovelPipelineRevisionReverification,
  completeNovelPipelineStage,
  createNovelPipeline,
  failNovelPipelineStage,
  retainNovelPipelineStageResult,
  reverifyNovelPipelineRevision,
  startNovelPipelineStage
} from '../novel-pipeline.mjs';

function failedPendingRevision() {
  let pipeline = createNovelPipeline({ executionMode: 'automatic', autoSaveChapter: true }, {
    id: 'pipeline-pending-save-reverification'
  });
  for (const stage of ['init', 'architecture', 'outline', 'draft', 'review']) {
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output: `${stage} output` });
  }
  pipeline = retainNovelPipelineStageResult(startNovelPipelineStage(pipeline), 'revision', {
    output: '林禾接过周叔交还的铜钥匙。',
    publicationAssessment: { status: 'needs_work', reasonCodes: ['rhythm_fragmentation'], issues: [] }
  });
  return failNovelPipelineStage(pipeline, 'revision', new Error('章节保存失败'));
}

function reviewResult(pipeline, reasonCodes) {
  return {
    output: pipeline.stages.revision.output,
    publicationAssessment: { status: reasonCodes.length ? 'needs_work' : 'publish_ready', reasonCodes, issues: [] },
    proseReport: {}, issueLedger: [], verification: {}
  };
}

function isPendingSaveError(error) {
  assert.equal(error.code, 'NOVEL_REVISION_PERSISTENCE_PENDING');
  assert.equal(error.statusCode, 409);
  assert.match(error.message, /重试保存/);
  return true;
}

test('pending chapter save rejects reverification before calling the model', async () => {
  const pipeline = failedPendingRevision();
  const before = structuredClone(pipeline);
  let calls = 0;
  await assert.rejects(reverifyNovelPipelineRevision(pipeline, {
    modelCall: async () => { calls++; return '{}'; }
  }), isPendingSaveError);
  assert.equal(calls, 0);
  assert.deepEqual(pipeline, before);
});

test('applying a review cannot replace a pending save failure with a quality block', () => {
  const pipeline = failedPendingRevision();
  const before = structuredClone(pipeline);
  assert.throws(() => applyNovelPipelineRevisionReverification(pipeline,
    reviewResult(pipeline, ['rhythm_fragmentation'])), isPendingSaveError);
  assert.deepEqual(pipeline, before);
});

test('passing reverification cannot advance a pending save to settlement', () => {
  const pipeline = failedPendingRevision();
  // This represents a record whose earlier review already changed failed to blocked.
  pipeline.status = 'blocked';
  pipeline.stages.revision.status = 'blocked';
  const before = structuredClone(pipeline);
  assert.throws(() => applyNovelPipelineRevisionReverification(pipeline,
    reviewResult(pipeline, [])), isPendingSaveError);
  assert.deepEqual(pipeline, before);
  assert.equal(pipeline.stages.revision.chapterSave, undefined);
  assert.equal(pipeline.stages.settle.status, 'pending');
});
