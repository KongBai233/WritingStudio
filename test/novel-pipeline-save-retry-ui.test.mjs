import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { advanceSerialChapterContext, recoverSerialExecutionStateFromPipeline } from '../public/novel-execution-state.mjs';
import * as executionState from '../public/novel-execution-state.mjs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function sourceBetween(start, end) {
  const startIndex = app.indexOf(start);
  const endIndex = app.indexOf(end, startIndex);
  assert.ok(startIndex >= 0 && endIndex > startIndex);
  return app.slice(startIndex, endIndex);
}

test('retry sends the corrected save root entered by the author', async () => {
  const calls = [];
  const retrySource = sourceBetween('async function retryRealNovelPipelineStage(', 'async function stopAutomaticRealNovelPipeline(');
  await runInNewContext(`
    let currentNovelPipeline = { id: 'pipeline-a', status: 'failed', chapterSaveRoot: '/old/book' };
    let novelProjectSessionEpoch = 1;
    let realNovelPipelineBusy = false;
    const $ = id => id === 'chapterSaveRoot' ? { value: '/correct/book' } : null;
    const renderRealNovelPipeline = () => {};
    const scheduleRealNovelPipelineRefresh = () => {};
    const stopRealNovelPipelineRefresh = () => {};
    const setStatus = () => {};
    const requestRealNovelPipeline = async (...args) => {
      calls.push(args);
      return { accepted: true, pipeline: currentNovelPipeline };
    };
    ${retrySource}
    retryRealNovelPipelineStage();
  `, { calls });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/novel-pipelines/pipeline-a/retry');
  assert.equal(calls[0][1].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0][1].body || '{}'), { chapterSaveRoot: '/correct/book' });
});

for (const [name, end] of [
  ['restoreNovelPipelineInputs', 'function novelPipelineNeedsManualSave('],
  ['restoreNovelPipelineSaveInputs', 'async function restoreAutomaticNovelCreation(']
]) {
  test(`${name} restores the saved root override without mutating the original inputs`, () => {
    const restoreSource = sourceBetween(`function ${name}(`, end);
    const element = { value: '' };
    const pipeline = {
      projectPath: '/project/book', chapterSaveRoot: '/correct/book',
      inputSnapshot: { chapterSaveRoot: '/old/book' }
    };
    const restore = runInNewContext(`
      const $ = id => id === 'chapterSaveRoot' ? element : null;
      ${restoreSource}
      ${name};
    `, { element });
    restore(pipeline);
    assert.equal(element.value, '/correct/book');
    assert.equal(pipeline.inputSnapshot.chapterSaveRoot, '/old/book');
    restore({ ...pipeline, chapterSaveRoot: '' });
    assert.equal(element.value, '/old/book');
    restore({ projectPath: pipeline.projectPath });
    assert.equal(element.value, '/project/book');
  });
}

test('recovered serial context keeps the corrected save root when applied and advanced to the next chapter', () => {
  const pipeline = {
    id: 'pipeline-recovered', executionMode: 'automatic', status: 'failed',
    projectPath: '/project/book', chapterSaveRoot: '/correct/book', chapterNumber: 1,
    inputSnapshot: { projectPath: '/project/book', chapterSaveRoot: '/old/book', chapterNumber: 1 },
    serialBatch: { id: 'batch-recovered', total: 3, remaining: 3, nextChapter: 1 }
  };
  const recovered = recoverSerialExecutionStateFromPipeline(pipeline);
  const element = { value: '' };
  const restoreInputs = sourceBetween('function restoreNovelPipelineInputs(', 'function novelPipelineNeedsManualSave(');
  const applyContext = sourceBetween('function applySerialExecutionContext(', 'function restorePendingSerialResult(');
  const form = runInNewContext(`
    const $ = id => id === 'chapterSaveRoot' ? element : null;
    const serialExecutionContextFields = ['chapterSaveRoot'];
    ${restoreInputs}
    ${applyContext}
    ({ restoreNovelPipelineInputs, applySerialExecutionContext });
  `, { element });

  form.restoreNovelPipelineInputs(pipeline);
  form.applySerialExecutionContext(recovered.context);
  assert.equal(element.value, '/correct/book');
  const nextContext = advanceSerialChapterContext(recovered.context, {
    nextChapter: 2, previousOutput: '上一章正文', saved: true
  });
  form.applySerialExecutionContext(nextContext);
  assert.equal(element.value, '/correct/book');
  assert.equal(nextContext.chapterNumber, '2');
  assert.equal(pipeline.inputSnapshot.chapterSaveRoot, '/old/book');
});

for (const unsavedRoot of ['', '/authors-new-unsaved-choice']) {
  test(`same-batch reload refreshes stale serial save context${unsavedRoot ? ' while retaining a new unsaved form choice' : ''}`, async () => {
    const pipeline = {
      id: 'pipeline-recovered', executionMode: 'automatic', status: 'failed',
      projectPath: '/project/book', projectId: '11111111-1111-4111-8111-111111111111',
      chapterSaveRoot: '/correct/book', chapterNumber: 1,
      inputSnapshot: {
        projectPath: '/project/book', projectId: '11111111-1111-4111-8111-111111111111',
        chapterSaveRoot: '/old/book', chapterNumber: 1
      },
      serialBatch: { id: 'batch-recovered', total: 3, remaining: 3, nextChapter: 1 }
    };
    const initialState = recoverSerialExecutionStateFromPipeline(pipeline);
    initialState.context.chapterSaveRoot = '/old/book';
    const result = await runInNewContext(`
      let serialState = initialState;
      let novelProjectSessionEpoch = 1;
      let currentNovelPipeline = pipeline;
      let selectedNovelEngine = 'automatic';
      let selectedNovelRunMode = 'serial';
      const serialExecutionContextFields = ['chapterSaveRoot', 'localPath'];
      const element = { value: '/old/book' };
      const $ = id => id === 'chapterSaveRoot' ? element : null;
      const currentNovelProjectIdentity = () => pipeline.projectPath;
      const setCurrentNovelPipeline = value => { currentNovelPipeline = value; };
      const stopRealNovelPipelineRefresh = () => {};
      const renderNovelExecutionRouter = () => {};
      const setStatus = () => {};
      const sessionStorage = { getItem: () => pipeline.id, setItem: () => {}, removeItem: () => {} };
      const requestRealNovelPipeline = async path => path.includes('/recoverable?')
        ? { pipelines: [pipeline] } : { pipeline };
      ${sourceBetween('function restoreNovelPipelineInputs(', 'async function restoreAutomaticNovelCreation(')}
      ${sourceBetween('function captureSerialExecutionContext(', 'function restorePendingSerialResult(')}
      ${sourceBetween('function saveSerialState(', 'function restoreSerialState(')}
      ${sourceBetween('async function restoreRealNovelPipeline(', 'async function handleRealNovelPipelinePrimaryAction(')}
      (async () => {
        const restored = await restoreRealNovelPipeline(pipeline.projectPath, pipeline.projectId, pipeline.id);
        if (unsavedRoot) element.value = unsavedRoot;
        await restoreRecoverableSerialPipeline(pipeline.projectPath, pipeline.projectId, restored);
        applySerialExecutionContext(serialState.context);
        return { root: element.value, contextRoot: serialState.context.chapterSaveRoot };
      })();
    `, { ...executionState, pipeline, initialState, unsavedRoot, URLSearchParams });
    assert.equal(result.root, unsavedRoot || '/correct/book');
    assert.equal(result.contextRoot, unsavedRoot || '/correct/book');
  });
}
