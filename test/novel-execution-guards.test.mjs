import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  canContinueSerialExecution,
  isSuccessfulNovelResult,
  recordSerialStageCompletion,
  stopSerialExecution
} from '../public/novel-execution-state.mjs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = app.indexOf(start);
  const endIndex = app.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0, `missing source marker: ${start}`);
  assert.ok(endIndex > startIndex, `missing source marker: ${end}`);
  return app.slice(startIndex, endIndex);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createExclusiveGuardHarness() {
  const guardSource = sourceBetween('async function runExclusiveNovelExecution', 'async function executeSelectedNovelEngine');
  const factory = new Function('deps', `
    let novelExecutionRouterBusy = false;
    const renderNovelExecutionRouter = () => {};
    ${guardSource}
    return {
      runExclusiveNovelExecution,
      isBusy: () => Boolean(novelExecutionRouterBusy),
      resetBusy: () => { novelExecutionRouterBusy = false; }
    };
  `);
  return factory({});
}

test('the exclusive execution guard rejects concurrent entry points and always releases', async () => {
  const harness = createExclusiveGuardHarness();
  const gate = deferred();

  const running = harness.runExclusiveNovelExecution(() => gate.promise);
  assert.equal(harness.isBusy(), true);
  assert.equal(await harness.runExclusiveNovelExecution(async () => 'second'), null, 'a concurrent entry point must be rejected while a run is in flight');
  gate.resolve('done');
  assert.equal(await running, 'done');
  assert.equal(harness.isBusy(), false, 'the guard must be released without any project-epoch condition');
});

test('a stale finally cannot release the guard owned by a newer run after a project switch', async () => {
  const harness = createExclusiveGuardHarness();
  const staleGate = deferred();
  const freshGate = deferred();

  const staleRun = harness.runExclusiveNovelExecution(() => staleGate.promise);
  harness.resetBusy();
  const freshRun = harness.runExclusiveNovelExecution(() => freshGate.promise);
  assert.equal(harness.isBusy(), true);

  staleGate.resolve('stale');
  assert.equal(await staleRun, 'stale');
  assert.equal(harness.isBusy(), true, 'the stale run must not unlock the newer run');

  freshGate.resolve('fresh');
  assert.equal(await freshRun, 'fresh');
  assert.equal(harness.isBusy(), false);
});

test('every serial entry point routes through the exclusive execution guard', () => {
  assert.match(app, /async function executeSelectedNovelEngine\(\) \{[\s\S]{0,200}?runExclusiveNovelExecution\(/);
  assert.match(app, /async function confirmNovelStructureAndWrite\(\) \{[\s\S]{0,120}?runExclusiveNovelExecution\(/);
  assert.match(app, /\$\('confirmSaveChapter'\)\.onclick = \(\) => runExclusiveNovelExecution\(\(\) => confirmSaveChapter\(\)\)/);
  assert.match(app, /\$\('skipSaveChapter'\)\.onclick = \(\) => runExclusiveNovelExecution\(\(\) => skipSaveChapter\(\)\)/);
  assert.match(app, /return runExclusiveNovelExecution\(\(\) => runNovelWorkflowStage\(btn\.dataset\.novelWorkflow \|\| '', btn\.dataset\.stage \|\| ''\)\)/);
  assert.match(app, /\[data-novel-action\][\s\S]{0,120}?runExclusiveNovelExecution\(\(\) => runNovelAction\(btn\.dataset\.novelAction\)\)/);
  assert.match(app, /\$\('loadHistoryToEditor'\)\.onclick = \(\) => runExclusiveNovelExecution\(\(\) => loadSelectedHistoryToEditor\(\)\)/);
  assert.match(app, /\[data-continue-type\][\s\S]{0,160}?runExclusiveNovelExecution\(\(\) => continueHistoryTask\(btn\.dataset\.continueType\)\)/);
});

test('re-reading the same project mid-run no longer leaves the run controls locked', async () => {
  const runSource = sourceBetween('async function runWithPayload', 'function advanceChapterForNextAction');
  const response = deferred();
  const elements = { run: { disabled: false }, output: { value: '' } };
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 3;
    let runControlsLockToken = null;
    let lastRunResult = null;
    let lastExecutionError = '';
    const $ = id => deps.elements[id] || null;
    const document = { querySelectorAll: () => [] };
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const currentNovelProjectIdentity = () => 'C:\\\\novels\\\\A';
    const currentNovelProjectId = () => '11111111-1111-4111-8111-111111111111';
    const setStatus = () => {};
    const api = () => deps.response.promise;
    const renderScore = () => {};
    const updateChapterSaveDock = () => {};
    const loadHistory = async () => {};
    ${runSource}
    return {
      runWithPayload,
      rereadSameProject() { novelProjectSessionEpoch += 1; }
    };
  `);
  const harness = factory({ elements, response });

  const pending = harness.runWithPayload({
    genre: 'novel',
    novelAction: 'writeCurrentChapter',
    projectPath: 'C:\\novels\\A',
    projectId: '11111111-1111-4111-8111-111111111111'
  });
  assert.equal(elements.run.disabled, true);
  harness.rereadSameProject();
  response.resolve({ output: '正文', history: { id: 'h1' } });
  await pending;
  assert.equal(elements.run.disabled, false, 'an epoch bump without a project switch must not leave the run button locked');
});

function createLegacyCycleHarness(options = {}) {
  const cycleSource = sourceBetween('async function runLegacyNovelEngineChapterCycle', 'async function runExclusiveNovelExecution');
  const stagesRun = [];
  const elements = { output: { value: '' } };
  const factory = new Function('deps', `
    let serialState = deps.initialSerialState;
    let lastRunResult = null;
    const novelWorkflowDefinitions = {
      'long-novel-writer': { stages: { chapter: {}, maintenance: {} } }
    };
    const workflowRuntime = { recommendedStage: 'chapter' };
    const getWorkflowRuntimeState = () => workflowRuntime;
    const currentNovelProjectOperation = () => ({ projectPath: 'C:\\\\novels\\\\A' });
    const currentNovelProjectOperationMatches = () => true;
    const isSuccessfulNovelResult = deps.isSuccessfulNovelResult;
    const recordSerialStageCompletion = deps.recordSerialStageCompletion;
    const canContinueSerialExecution = deps.canContinueSerialExecution;
    const saveSerialState = () => {};
    const $ = id => deps.elements[id] || null;
    const renderScore = () => {};
    const updateChapterSaveDock = () => {};
    const runNovelWorkflowStage = async (engineKey, stageKey) => {
      deps.stagesRun.push(stageKey);
      workflowRuntime.recommendedStage = stageKey === 'chapter' ? 'maintenance' : 'chapter';
      if (deps.stopDuringStage === stageKey) serialState = deps.stopSerialExecution(serialState);
      return { output: '第五章正文', input: { novelAction: 'workflow:long-novel-writer:chapter' } };
    };
    ${cycleSource}
    return {
      runLegacyNovelEngineChapterCycle,
      getSerialState: () => serialState
    };
  `);
  const harness = factory({
    elements,
    stagesRun,
    initialSerialState: options.initialSerialState,
    stopDuringStage: options.stopDuringStage || '',
    isSuccessfulNovelResult,
    recordSerialStageCompletion,
    canContinueSerialExecution,
    stopSerialExecution
  });
  return { ...harness, stagesRun, elements };
}

test('a stop landing during a legacy serial stage halts the cycle and keeps the finished chapter', async () => {
  const harness = createLegacyCycleHarness({
    stopDuringStage: 'chapter',
    initialSerialState: {
      active: true,
      status: 'running',
      engineKey: 'long-novel-writer',
      batchId: 'batch-stop',
      remaining: 2,
      nextChapter: 5,
      stageKey: 'chapter',
      pendingResult: null
    }
  });

  const result = await harness.runLegacyNovelEngineChapterCycle('long-novel-writer');
  assert.equal(result, null);
  assert.deepEqual(harness.stagesRun, ['chapter'], 'no further stage may run after the stop');
  assert.equal(harness.getSerialState().status, 'stopped');
  assert.match(harness.getSerialState().pendingResult?.output || '', /第五章正文/, 'the finished chapter must be recorded for resume');
  assert.equal(harness.getSerialState().stageKey, 'maintenance', 'the resume point must advance past the finished stage');
});

test('a stale stopped batch cannot hijack a single-mode legacy cycle', async () => {
  const harness = createLegacyCycleHarness({
    initialSerialState: {
      active: false,
      status: 'stopped',
      engineKey: 'long-novel-writer',
      batchId: 'batch-old',
      remaining: 2,
      nextChapter: 9,
      stageKey: 'chapter',
      pendingResult: null
    }
  });

  const result = await harness.runLegacyNovelEngineChapterCycle('long-novel-writer');
  assert.deepEqual(harness.stagesRun, ['chapter', 'maintenance'], 'a single-mode run must complete its full stage cycle');
  assert.match(result?.output || '', /第五章正文/);
  assert.equal(harness.getSerialState().pendingResult, null, 'the stopped batch must not absorb single-mode output');
  assert.equal(harness.getSerialState().status, 'stopped');
});

test('a single-mode save without any chapter identity is blocked instead of collapsing files', async () => {
  const titleSource = sourceBetween('function currentChapterTitle', 'function isChapterSaveEligible');
  const saveSource = sourceBetween('async function confirmSaveChapter', 'async function skipSaveChapter');
  const apiCalls = [];
  const statusCalls = [];
  const elements = {
    output: { value: '第九章正文内容' },
    genre: { value: 'novel' },
    chapterNumber: { value: '' },
    title: { value: '武神传说' },
    chapterSaveRoot: { value: 'C:\\novels\\A' },
    chapterSaveStatus: { textContent: '' }
  };
  const factory = new Function('deps', `
    let serialState = { active: false, projectPath: '', projectId: '', batchId: '', nextChapter: 0 };
    let lastRunResult = {
      input: { novelAction: 'writeCurrentChapter', projectPath: 'C:\\\\novels\\\\A', projectId: '11111111-1111-4111-8111-111111111111' },
      history: { id: 'history-a' },
      score: { total: 88 }
    };
    const $ = id => deps.elements[id] || null;
    const isChapterSaveEligible = () => true;
    const currentNovelProjectOperation = () => ({
      projectPath: 'C:\\\\novels\\\\A',
      normalizedProjectPath: 'c:/novels/a',
      projectId: '11111111-1111-4111-8111-111111111111',
      projectEpoch: 1
    });
    const currentNovelProjectOperationMatches = () => true;
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const api = async (...args) => {
      deps.apiCalls.push(args);
      return { chapter: { title: '第009章 武神传说', filePath: 'C:\\\\novels\\\\A\\\\第009章.md' } };
    };
    const setStatus = (...args) => deps.statusCalls.push(args);
    const continueSerialAfterDecision = async () => {};
    ${titleSource}
    ${saveSource}
    return { confirmSaveChapter };
  `);
  const harness = factory({ elements, apiCalls, statusCalls });

  const blocked = await harness.confirmSaveChapter({ novelAction: 'writeCurrentChapter', silent: true });
  assert.equal(blocked, null);
  assert.deepEqual(apiCalls, [], 'no disk request may start without a chapter identity');
  assert.match(statusCalls[0]?.[0] || '', /章节号/);

  elements.chapterNumber.value = '9';
  await harness.confirmSaveChapter({ novelAction: 'writeCurrentChapter', silent: true });
  assert.equal(apiCalls.length, 1, 'a save with a chapter number must proceed');
  const payload = JSON.parse(apiCalls[0][1].body);
  assert.equal(payload.title, '第009章 武神传说', 'the saved title must carry the chapter number');
});
