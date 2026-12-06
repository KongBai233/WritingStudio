import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createNovelPipeline,
  hasCurrentNovelPipelineStageArtifactProvenance
} from '../novel-pipeline.mjs';

function completedPipelineWithRevision() {
  const pipeline = createNovelPipeline({
    projectPath: 'C:/Novels/Wushen',
    projectId: '11111111-1111-4111-8111-111111111111',
    title: 'Wushen',
    chapterNumber: 3,
    targetLength: 8000
  }, { id: 'pipeline-source-provenance' });
  pipeline.status = 'completed';
  pipeline.nextStage = '';
  pipeline.stages.revision = {
    status: 'completed',
    output: 'TRUSTED_REVISION',
    artifactProvenance: {
      version: 1,
      pipelineId: pipeline.id,
      projectIdentity: pipeline.projectIdentity,
      inputFingerprint: pipeline.inputFingerprint,
      stage: 'revision'
    }
  };
  return pipeline;
}

test('only a revision artifact with current pipeline provenance can become a chapter source', () => {
  const pipeline = completedPipelineWithRevision();
  assert.equal(hasCurrentNovelPipelineStageArtifactProvenance(pipeline, 'revision'), true);

  for (const mutate of [
    candidate => { delete candidate.stages.revision.artifactProvenance; },
    candidate => { candidate.stages.revision.artifactProvenance.version = 0; },
    candidate => { candidate.stages.revision.artifactProvenance.pipelineId = 'pipeline-foreign'; },
    candidate => { candidate.stages.revision.artifactProvenance.projectIdentity = 'c:/novels/wentian#22222222-2222-4222-8222-222222222222'; },
    candidate => { candidate.stages.revision.artifactProvenance.inputFingerprint = 'foreign-input'; },
    candidate => { candidate.stages.revision.artifactProvenance.stage = 'draft'; }
  ]) {
    const candidate = structuredClone(pipeline);
    mutate(candidate);
    assert.equal(hasCurrentNovelPipelineStageArtifactProvenance(candidate, 'revision'), false);
  }
});
