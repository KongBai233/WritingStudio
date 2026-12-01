import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import * as pipelineApi from '../novel-pipeline.mjs';
import { assertNovelProjectContentOwner, ensureNovelProjectOwner } from '../lib.mjs';

const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const executeSource = server.slice(server.indexOf('async function executePersistedNovelPipelineStage('),
  server.indexOf('async function executePersistedNovelPipelineReverification('));

function setup(t, { badRoot = false, duringGeneration = null, assessment = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'pipeline-save-recovery-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, 'book-a'), other = join(root, 'book-b'), exportRoot = join(root, 'exports');
  for (const dir of [project, other, exportRoot]) mkdirSync(dir);
  const owner = ensureNovelProjectOwner(project);
  ensureNovelProjectOwner(other);
  mkdirSync(join(other, '故事设定'));
  writeFileSync(join(other, '故事设定', '故事设定.md'), '另一本小说的正典');
  const store = new pipelineApi.NovelPipelineStore(join(root, 'pipelines'));
  let initial = pipelineApi.createNovelPipeline({ projectPath: project, projectId: owner.projectId,
    autoSaveChapter: true, chapterSaveRoot: badRoot ? other : exportRoot, executionMode: 'automatic', targetLength: 800 }, { id: 'pipeline-save-test' });
  for (const stage of ['init', 'architecture', 'outline', 'draft', 'review']) {
    initial = pipelineApi.completeNovelPipelineStage(pipelineApi.startNovelPipelineStage(initial), stage, { output: `${stage} output` });
  }
  store.write(initial);
  let modelCalls = 0;
  const result = { output: '林禾接过周叔交还的铜钥匙。',
    publicationAssessment: assessment || { status: 'publish_ready', reasonCodes: [], issues: [] },
    stateLedger: { version: 1, events: [] }, qualityGate: { preserved: true } };
  const context = vm.createContext({ ...pipelineApi, chapterDir: join(root, 'default'), pipelineStore: store,
    requireNovelProjectOwner: (path, id) => assertNovelProjectContentOwner(path, { projectId: id }),
    inspectConfirmedNovelProjectStructure: () => ({ context: '', targetLength: '800' }),
    isNovelProsePipelineStage: stage => ['draft', 'revision'].includes(stage),
    novelStructureGateFailure: () => null, confirmedStructureTargetLength: () => '800',
    composeProjectSourceText: () => '', readConfig: () => ({}),
    discoverWritingSkills: () => [], os: { homedir: () => root }, __dirname: root,
    executeNovelPipelineStage: async () => { modelCalls++; duringGeneration?.({ exportRoot }); return result; }
  });
  vm.runInContext(`${executeSource}\nglobalThis.runStage = executePersistedNovelPipelineStage;`, context);
  return { root, project: owner.projectPath, other, exportRoot, store, initial, result, run: context.runStage, calls: () => modelCalls };
}

test('invalid chapter save root is rejected before generating a revision', async t => {
  const fixture = setup(t, { badRoot: true });
  await fixture.run(fixture.initial);
  assert.equal(fixture.calls(), 0, 'a known invalid destination must not consume a model call');
  const failed = fixture.store.read(fixture.initial.id);
  assert.equal(failed.status, 'failed');
  assert.match(failed.stages.revision.error, /另一个小说项目/);
  assert.equal(failed.stages.settle.status, 'pending');
});

for (const blocked of [false, true]) {
  test(`saving failure retains generated evidence and retry only saves, blocked=${blocked}`, async t => {
    const fixture = setup(t, {
      duringGeneration: ({ exportRoot }) => { ensureNovelProjectOwner(exportRoot); mkdirSync(join(exportRoot, '故事设定')); writeFileSync(join(exportRoot, '故事设定', '故事设定.md'), '另一项目'); },
      assessment: blocked ? { status: 'needs_work', reasonCodes: ['rhythm_fragmentation'], issues: [] } : null
    });
    await fixture.run(fixture.initial);
    const failed = fixture.store.read(fixture.initial.id);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.stages.revision.output, fixture.result.output, 'generated prose must survive a destination changing during generation');
    assert.deepEqual(failed.stages.revision.publicationAssessment, fixture.result.publicationAssessment);
    assert.equal(failed.stages.revision.persistencePending, true);
    assert.equal(failed.stages.settle.status, 'pending');
    const updated = pipelineApi.updateNovelPipelineChapterSaveRoot(failed, fixture.project);
    assert.deepEqual(updated.inputSnapshot, failed.inputSnapshot);
    assert.equal(updated.inputFingerprint, failed.inputFingerprint);
    for (const stage of ['init', 'architecture', 'outline', 'draft', 'review']) assert.deepEqual(updated.stages[stage], failed.stages[stage]);
    fixture.store.write(updated);
    await fixture.run(updated, true);
    assert.equal(fixture.calls(), 1, 'save-only retry must not regenerate or re-review prose');
    const saved = fixture.store.read(updated.id);
    assert.equal(saved.status, blocked ? 'blocked' : 'pending', saved.stages.revision.error);
    assert.equal(saved.stages.revision.persistencePending, false);
    assert.equal(readFileSync(saved.stages.revision.chapterSave.filePath, 'utf8'), fixture.result.output);
    assert.deepEqual(saved.stages.revision.publicationAssessment, fixture.result.publicationAssessment);
    assert.equal(saved.stages.settle.status, 'pending');
  });
}

test('save root updates reject other projects and running jobs without changing provenance', t => {
  const fixture = setup(t);
  assert.equal(typeof pipelineApi.updateNovelPipelineChapterSaveRoot, 'function');
  assert.throws(() => pipelineApi.updateNovelPipelineChapterSaveRoot(fixture.initial, fixture.other), /另一个小说项目/);
  assert.throws(() => pipelineApi.updateNovelPipelineChapterSaveRoot(pipelineApi.startNovelPipelineStage(fixture.initial), fixture.project), /执行/);
});

test('pending persistence with changed provenance is rejected without regeneration', async t => {
  const fixture = setup(t);
  const running = pipelineApi.startNovelPipelineStage(fixture.initial);
  const retained = pipelineApi.retainNovelPipelineStageResult(running, 'revision', fixture.result);
  const failed = pipelineApi.failNovelPipelineStage(retained, 'revision', new Error('保存中断'));
  failed.stages.revision.artifactProvenance.inputFingerprint = 'different-input';
  fixture.store.write(failed);
  await fixture.run(failed, true);
  assert.equal(fixture.calls(), 0);
  const result = fixture.store.read(failed.id);
  assert.equal(result.status, 'failed');
  assert.equal(result.stages.revision.errorCode, 'NOVEL_PIPELINE_ARTIFACT_INVALID');
  assert.equal(result.stages.settle.status, 'pending');
});
