import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as lib from '../lib.mjs';
import * as pipelineApi from '../novel-pipeline.mjs';

const server = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const saveStart = server.indexOf("    if (url.pathname === '/api/chapters' && req.method === 'POST')");
const saveCode = server.slice(saveStart, server.indexOf("    if (url.pathname === '/api/chapter-polish-input'", saveStart));
const reverifyStart = server.indexOf('async function executePersistedNovelPipelineReverification(');
const reverifyCode = server.slice(reverifyStart, server.indexOf('async function executeAutomaticNovelPipeline(', reverifyStart));
// Exercise the real route and persistence orchestration without starting a server
// against the user's home or making paid model requests.
const save = new Function('deps', `with(deps){return (async()=>{${saveCode}})()}`);
const reverify = new Function('deps', 'pipeline', `with(deps){${reverifyCode}; return executePersistedNovelPipelineReverification(pipeline,pipelineOwner);}`);

test('manual saves retain their destinations and re-verification updates each saved copy', async () => {
  const root = fs.mkdtempSync(path.join(process.cwd(), '.tmp-manual-reverification-'));
  try {
    const project = path.join(root, 'project');
    fs.mkdirSync(project);
    const owner = lib.ensureNovelProjectOwner(project);
    let pipeline = pipelineApi.createNovelPipeline({
      executionMode: 'automatic', projectPath: project, projectId: owner.projectId,
      chapterNumber: 1, autoSaveChapter: false
    });
    for (const stage of ['init', 'architecture', 'outline', 'draft', 'review', 'revision']) {
      pipeline = pipelineApi.completeNovelPipelineStage(pipelineApi.startNovelPipelineStage(pipeline), stage, {
        output: stage === 'revision' ? '待复审的正文' : stage,
        publicationAssessment: { version: 1, status: 'needs_work', retryable: true }
      });
    }
    const storePath = path.join(root, 'pipelines');
    const pipelineStore = new pipelineApi.NovelPipelineStore(storePath);
    pipelineStore.write(pipeline);
    let body;
    let saved;
    const deps = {
      ...lib, ...pipelineApi, pipelineStore,
      req: { method: 'POST' }, res: {}, url: { pathname: '/api/chapters' }, chapterDir: project,
      readJson: async () => body,
      requireNovelProjectOwner: (projectPath, projectId) => lib.assertNovelProjectOwner(projectPath, { projectId }),
      send: (res, status, payload) => { assert.equal(status, 200); saved = payload.chapter; },
      projectSourceReferenceError: message => new Error(message),
      readConfig: () => ({}), pipelineOwner: owner,
      reverifyNovelPipelineRevision: async () => ({
        output: '待复审的正文', publicationAssessment: { version: 1, status: 'publish_ready', readerReview: { valid: true, attempts: 1, summary: '盲读完成' } },
        issueLedger: [], verification: { valid: true }, proseReport: {}
      })
    };
    const copies = [];
    for (const saveRootDir of [project, path.join(root, 'external')]) {
      body = {
        genre: 'novel', projectPath: project, projectId: owner.projectId, sourceProjectId: owner.projectId,
        sourcePipelineId: pipeline.id, saveRootDir, title: '第001章', content: '待复审的正文'
      };
      await save(deps);
      copies.push(saved);
    }
    // Reload from disk, as a service restart would do.
    pipeline = new pipelineApi.NovelPipelineStore(storePath).read(pipeline.id);
    const result = await reverify(deps, pipeline);
    assert.equal(result.error, null);
    assert.equal(result.pipeline.stages.revision.publicationAssessment.status, 'publish_ready');
    for (const copy of copies) {
      assert.equal(fs.readFileSync(copy.filePath, 'utf8'), '待复审的正文');
      assert.equal(JSON.parse(fs.readFileSync(copy.metaPath, 'utf8')).publicationStatus, 'publish_ready');
      assert.equal(JSON.parse(fs.readFileSync(copy.metaPath, 'utf8')).publicationAssessment.readerReview.summary, '盲读完成');
    }
    assert.equal(pipelineStore.read(pipeline.id).stages.revision.chapterSave.metaPath, copies.at(-1).metaPath);
  } finally {
    assert.ok(path.resolve(root).startsWith(`${process.cwd()}${path.sep}.tmp-manual-reverification-`));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('re-verification of an automatic save uses the corrected destination instead of the original snapshot', async () => {
  const root = fs.mkdtempSync(path.join(process.cwd(), '.tmp-manual-reverification-'));
  try {
    const project = path.join(root, 'project');
    const other = path.join(root, 'other-project');
    fs.mkdirSync(project);
    fs.mkdirSync(other);
    const owner = lib.ensureNovelProjectOwner(project);
    lib.ensureNovelProjectOwner(other);
    fs.mkdirSync(path.join(other, '故事设定'));
    fs.writeFileSync(path.join(other, '故事设定', '故事设定.md'), '另一个项目的设定');
    let pipeline = pipelineApi.createNovelPipeline({
      executionMode: 'automatic', projectPath: project, projectId: owner.projectId,
      chapterNumber: 1, autoSaveChapter: true, chapterSaveRoot: other
    });
    for (const stage of ['init', 'architecture', 'outline', 'draft', 'review']) {
      pipeline = pipelineApi.completeNovelPipelineStage(pipelineApi.startNovelPipelineStage(pipeline), stage, { output: stage });
    }
    pipeline = pipelineApi.updateNovelPipelineChapterSaveRoot(pipeline, project);
    pipeline = pipelineApi.startNovelPipelineStage(pipeline);
    const result = pipelineApi.persistNovelPipelineStageOutput(pipeline, 'revision', {
      output: '纠正保存目录后保存的正文',
      publicationAssessment: { version: 1, status: 'needs_work', reasonCodes: ['verification_unavailable'], issues: [] }
    });
    pipeline = pipelineApi.completeNovelPipelineStage(pipeline, 'revision', result);
    const pipelineStore = new pipelineApi.NovelPipelineStore(path.join(root, 'pipelines'));
    pipelineStore.write(pipeline);
    const outcome = await reverify({
      ...lib, ...pipelineApi, pipelineStore, pipelineOwner: owner, chapterDir: project,
      requireNovelProjectOwner: (projectPath, projectId) => lib.assertNovelProjectContentOwner(projectPath, { projectId }),
      readConfig: () => ({}),
      reverifyNovelPipelineRevision: async () => ({
        output: result.output,
        publicationAssessment: { version: 1, status: 'publish_ready', reasonCodes: [], issues: [] },
        issueLedger: [], verification: { valid: true }, proseReport: {}
      })
    }, pipeline);
    assert.equal(outcome.error, null);
    assert.equal(JSON.parse(fs.readFileSync(result.chapterSave.metaPath, 'utf8')).publicationStatus, 'publish_ready');
    assert.equal(fs.readFileSync(result.chapterSave.filePath, 'utf8'), result.output);
    assert.equal(outcome.pipeline.inputSnapshot.chapterSaveRoot, other);
    assert.equal(outcome.pipeline.chapterSaveRoot, project);
  } finally {
    assert.ok(path.resolve(root).startsWith(`${process.cwd()}${path.sep}.tmp-manual-reverification-`));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
