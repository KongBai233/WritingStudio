import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNovelPipeline, startNovelPipelineStage, completeNovelPipelineStage, retryNovelPipelineStage, nextExecutableStage, persistNovelPipelineStageOutput, applyNovelPipelineRevisionReverification, NovelPipelineStore } from '../novel-pipeline.mjs';
import { runAutomaticNovelPipeline } from '../novel-pipeline-runner.mjs';

function ready(input = {}) {
  let pipeline = createNovelPipeline({ title: '门槛测试', executionMode: 'automatic', ...input });
  for (const stage of ['init', 'architecture', 'outline', 'draft', 'review']) {
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output: `${stage}产物` });
  }
  return pipeline;
}
function result(category, severity = 'major', status = 'unresolved') {
  return { output: '他在院门前停下，仍然不知道密道的位置。', publicationAssessment: {
    status: status === 'resolved' ? 'publish_ready' : 'needs_work', reasonCodes: ['unresolved_major_issues'],
    issues: [{ id: 'V001', category, severity, status, fix: '核对角色的知情范围' }]
  } };
}

test('manual verification blocks new critical findings and releases only resolved quality blocks', () => {
  const pending = completeNovelPipelineStage(startNovelPipelineStage(ready()), 'revision', result('style'));
  const blocked = applyNovelPipelineRevisionReverification(pending, result('continuity'));
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.currentStage, 'revision');
  assert.equal(nextExecutableStage(blocked), '');
  const released = applyNovelPipelineRevisionReverification(blocked, result('continuity', 'major', 'resolved'));
  assert.equal(released.status, 'pending');
  assert.equal(nextExecutableStage(released), 'settle');
  assert.deepEqual(released.blockingIssues, []);
  assert.equal(released.stages.revision.output, pending.stages.revision.output);
});

test('verification preserves unrelated conflicts, stop requests and completed history', () => {
  const blocked = completeNovelPipelineStage(startNovelPipelineStage(ready()), 'revision', { ...result('continuity'), blockingIssues: ['世界规则冲突'] });
  const updated = applyNovelPipelineRevisionReverification(blocked, result('continuity', 'major', 'resolved'));
  assert.equal(updated.status, 'blocked');
  assert.deepEqual(updated.blockingIssues, ['世界规则冲突']);
  const stopped = { ...blocked, status: 'stopped', stopRequested: true };
  const checked = applyNovelPipelineRevisionReverification(stopped, result('continuity', 'major', 'resolved'));
  assert.equal(checked.status, 'stopped');
  assert.equal(checked.stopRequested, true);
  const done = completeNovelPipelineStage(startNovelPipelineStage(completeNovelPipelineStage(startNovelPipelineStage(ready()), 'revision', result('style'))), 'settle', { output: '历史沉淀' });
  assert.equal(applyNovelPipelineRevisionReverification(done, result('continuity')).status, 'completed');
});

test('manual rhythm block survives persistence and does not resume a stopped pipeline', t => {
  const root = mkdtempSync(join(tmpdir(), 'novel-reverify-gate-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new NovelPipelineStore(root);
  const pending = completeNovelPipelineStage(startNovelPipelineStage(ready()), 'revision', result('style'));
  const rhythm = result('style');
  rhythm.publicationAssessment.reasonCodes = ['rhythm_fragmentation'];
  const blocked = applyNovelPipelineRevisionReverification(pending, rhythm);
  store.write(blocked);
  const loaded = store.read(blocked.id);
  assert.equal(nextExecutableStage(loaded), '');
  assert.match(loaded.blockingIssues.join(''), /叙述节奏/);
  const stopped = { ...loaded, status: 'stopped', currentStage: '', stopRequested: true };
  const cleared = applyNovelPipelineRevisionReverification(stopped, result('style'));
  assert.equal(cleared.status, 'stopped');
  assert.equal(cleared.stopRequested, true);
  assert.equal(cleared.nextStage, 'settle');
  assert.deepEqual(cleared.blockingIssues, []);
});

test('unresolved major factual categories block revision while preserving prose and assessment', () => {
  for (const category of ['continuity', 'character', 'causality']) {
    for (const status of ['unresolved', 'partially_resolved']) {
      const output = result(category, 'major', status);
      const completed = completeNovelPipelineStage(startNovelPipelineStage(ready()), 'revision', output);
      assert.equal(completed.status, 'blocked');
      assert.equal(completed.nextStage, 'revision');
      assert.equal(nextExecutableStage(completed), '');
      assert.equal(completed.stages.revision.output, output.output);
      assert.deepEqual(completed.stages.revision.publicationAssessment, output.publicationAssessment);
      assert.match(completed.blockingIssues.join(''), /V001/);
    }
  }
});

test('style concerns, minor facts and resolved facts retain normal progression', () => {
  for (const output of [result('style'), result('pacing'), result('continuity', 'minor'), result('character', 'major', 'resolved')]) {
    const completed = completeNovelPipelineStage(startNovelPipelineStage(ready()), 'revision', output);
    assert.equal(completed.status, 'pending');
    assert.equal(nextExecutableStage(completed), 'settle');
  }
});

test('automatic runner saves blocked prose, survives reload and retries repair before settlement', async t => {
  const root = mkdtempSync(join(tmpdir(), 'novel-critical-gate-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new NovelPipelineStore(join(root, 'pipelines'));
  const pipeline = ready({ projectPath: root, chapterSaveRoot: root, autoSaveChapter: true });
  store.write(pipeline);
  const calls = [];
  const outcome = await runAutomaticNovelPipeline(pipeline, { store, executeStage: async current => {
    const running = startNovelPipelineStage(current);
    calls.push(running.currentStage);
    assert.equal(running.currentStage, 'revision', 'must never request settlement');
    const persisted = persistNovelPipelineStageOutput(running, 'revision', result('continuity'));
    const completed = completeNovelPipelineStage(running, 'revision', persisted);
    store.write(completed);
    return { pipeline: completed };
  } });
  assert.deepEqual(calls, ['revision']);
  assert.equal(outcome.pipeline.status, 'blocked');
  const loaded = new NovelPipelineStore(join(root, 'pipelines')).read(pipeline.id);
  assert.ok(loaded.stages.revision.chapterSave);
  assert.equal(existsSync(join(root, '.writing-studio', 'memory')), false);
  assert.ok(readFileSync(loaded.stages.revision.chapterSave.path || loaded.stages.revision.chapterSave.filePath, 'utf8').includes(result('continuity').output));
  const repaired = completeNovelPipelineStage(retryNovelPipelineStage(loaded), 'revision', result('continuity', 'major', 'resolved'));
  assert.equal(nextExecutableStage(repaired), 'settle');
  assert.deepEqual(repaired.blockingIssues, []);
});
