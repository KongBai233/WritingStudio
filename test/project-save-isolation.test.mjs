import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import * as novelExecutionState from '../public/novel-execution-state.mjs';

const {
  advanceSerialChapterContext,
  createNovelProjectOperation,
  novelProjectOperationMatches,
  normalizeNovelProjectPath
} = novelExecutionState;

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function functionSource(start, end) {
  const startIndex = app.indexOf(start);
  const endIndex = app.indexOf(end, startIndex);
  assert.ok(startIndex >= 0 && endIndex > startIndex, `missing source between ${start} and ${end}`);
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

function createElements() {
  const elements = {
    output: { value: 'A chapter body' },
    genre: { value: 'novel' },
    chapterNumber: { value: '1' },
    title: { value: '第001章' },
    brief: { value: '你正在续写《A》第001章。' },
    chapterGoal: { value: '推进第001章' },
    chapterSaveRoot: { value: 'C:\\novels\\A' },
    chapterSaveStatus: { textContent: 'A save pending' },
    sourceText: { value: 'A previous chapter' }
  };
  return { elements, $: id => elements[id] || null };
}

const confirmSaveChapterSource = functionSource(
  'async function confirmSaveChapter',
  'async function skipSaveChapter'
);

function createConfirmSaveHarness() {
  const saveResponse = deferred();
  const statusCalls = [];
  const continuationCalls = [];
  const apiCalls = [];
  const { elements, $ } = createElements();
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 0;
    let serialState = {
      active: true,
      status: 'awaiting_save',
      remaining: 2,
      nextChapter: 1,
      batchId: 'batch-a',
      projectPath: 'C:\\\\novels\\\\A',
      projectId: '11111111-1111-4111-8111-111111111111',
      pendingResult: { output: 'A chapter body' },
      pendingReady: true
    };
    let lastRunResult = {
      input: { novelAction: 'serialChapters', projectPath: 'C:\\\\novels\\\\A', projectId: '11111111-1111-4111-8111-111111111111' },
      history: { id: 'task-a' },
      score: { total: 90 }
    };
    const $ = deps.$;
    const normalizeNovelProjectPath = deps.normalizeNovelProjectPath;
    const currentNovelProjectIdentity = () => serialState.projectPath || lastRunResult?.input?.projectPath || '';
    const currentNovelProjectId = () => serialState.projectId || lastRunResult?.input?.projectId || '';
    const currentNovelProjectOperation = operation => deps.createNovelProjectOperation({
      operation,
      projectPath: currentNovelProjectIdentity(),
      projectId: currentNovelProjectId(),
      projectEpoch: novelProjectSessionEpoch
    });
    const currentNovelProjectOperationMatches = owner => deps.novelProjectOperationMatches(owner, {
      projectPath: currentNovelProjectIdentity(),
      projectId: currentNovelProjectId(),
      projectEpoch: novelProjectSessionEpoch
    });
    const isChapterSaveEligible = () => true;
    const currentChapterTitle = () => 'A chapter';
    const api = (...args) => {
      deps.apiCalls.push(args);
      return deps.saveResponse.promise;
    };
    const setStatus = (...args) => deps.statusCalls.push(args);
    const continueSerialAfterDecision = async saved => {
      deps.continuationCalls.push(saved);
      serialState.remaining -= 1;
    };
    ${confirmSaveChapterSource}
    return {
      confirmSaveChapter,
      switchToProjectB() {
        novelProjectSessionEpoch += 1;
        serialState = { active: true, remaining: 3, projectPath: 'C:\\\\novels\\\\B', projectId: '22222222-2222-4222-8222-222222222222' };
      },
      getSerialState: () => serialState
    };
  `);
  const harness = factory({
    $, saveResponse, statusCalls, continuationCalls, apiCalls,
    createNovelProjectOperation, novelProjectOperationMatches, normalizeNovelProjectPath
  });
  return { ...harness, saveResponse, statusCalls, continuationCalls, apiCalls, elements };
}

test('a chapter save response from project A cannot update or advance project B', async () => {
  const harness = createConfirmSaveHarness();
  const save = harness.confirmSaveChapter({ novelAction: 'serialChapters' });

  assert.equal(harness.apiCalls.length, 1, 'the project A save request should be pending');
  harness.switchToProjectB();
  harness.elements.output.value = 'B chapter body';
  harness.elements.chapterSaveStatus.textContent = 'B is ready';

  const chapter = { title: 'A chapter', filePath: 'C:\\novels\\A\\001.md' };
  harness.saveResponse.resolve({ chapter });
  assert.equal(await save, chapter, 'the completed disk save should still be returned to its caller');
  assert.deepEqual({
    remaining: harness.getSerialState().remaining,
    continuationCalls: harness.continuationCalls,
    saveStatus: harness.elements.chapterSaveStatus.textContent,
    globalStatusCalls: harness.statusCalls,
    output: harness.elements.output.value
  }, {
    remaining: 3,
    continuationCalls: [],
    saveStatus: 'B is ready',
    globalStatusCalls: [],
    output: 'B chapter body'
  });
});

const skipSaveChapterSource = functionSource(
  'async function skipSaveChapter',
  'const serialExecutionContextFields'
);
const continueSerialAfterDecisionSource = functionSource(
  'async function continueSerialAfterDecision',
  'function buildExistingChapterOptimizationInput'
);

const resetProjectSessionStateSource = functionSource(
  'function resetProjectSessionState',
  'function buildLocalImportBlock'
);

function createProjectResetHarness() {
  const elements = {
    sourceText: { value: 'A source' },
    output: { value: 'A output' },
    chapterSaveRoot: { value: 'C:\\novels\\A' },
    brief: { value: 'A brief' },
    title: { value: 'A title' },
    chapterNumber: { value: '7' },
    chapterGoal: { value: 'A goal' },
    audience: { value: 'A audience' },
    tone: { value: 'A tone' },
    chapterSaveStatus: { textContent: 'A saved' },
    historyList: { innerHTML: 'A history' },
    historyPreview: {
      innerHTML: 'A preview',
      classList: { add() {} }
    },
    run: { disabled: true },
    runChapterOptimization: { disabled: true }
  };
  const factory = new Function('deps', `
    let localImportResult = { path: 'C:\\\\novels\\\\A' };
    let lastDetectedLocalPath = 'c:/novels/a';
    let lastRunResult = { output: 'A output' };
    let selectedHistoryId = 'history-a';
    let historyTasks = [{ id: 'history-a' }];
    let currentNovelPipeline = { id: 'pipeline-a' };
    let novelExecutionRouterBusy = true;
    let realNovelPipelineBusy = true;
    const novelWorkflowRuntimeState = {};
    const serialState = {};
    const $ = id => deps.elements[id] || null;
    const document = { querySelectorAll: () => [] };
    const sessionStorage = { removeItem() {} };
    const clearSerialExecutionState = () => {};
    const stopRealNovelPipelineRefresh = () => {};
    const resetNovelStructureGate = () => {};
    const updateNovelWorkflowHub = () => {};
    const renderRealNovelPipeline = () => {};
    ${resetProjectSessionStateSource}
    return { resetProjectSessionState };
  `);
  return { ...factory({ elements }), elements };
}

test('switching projects clears project-specific audience and tone', () => {
  const harness = createProjectResetHarness();

  harness.resetProjectSessionState();

  assert.deepEqual({
    audience: harness.elements.audience.value,
    tone: harness.elements.tone.value
  }, {
    audience: '',
    tone: ''
  });
});

function createConcurrentDecisionHarness() {
  const saveResponse = deferred();
  const statusCalls = [];
  const runCalls = [];
  const apiCalls = [];
  const batchUpdates = [];
  const { elements, $ } = createElements();
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 0;
    let serialState = {
      active: true,
      status: 'awaiting_save',
      remaining: 3,
      nextChapter: 1,
      batchId: 'batch-a',
      projectPath: 'C:\\\\novels\\\\A',
      projectId: '11111111-1111-4111-8111-111111111111',
      engineKey: 'automatic',
      pendingResult: { output: 'chapter 1 body' },
      pendingReady: true
    };
    let lastRunResult = {
      input: { novelAction: 'serialChapters', projectPath: 'C:\\\\novels\\\\A', projectId: '11111111-1111-4111-8111-111111111111' },
      history: { id: 'task-a' },
      score: { total: 90 }
    };
    const $ = deps.$;
    const normalizeNovelProjectPath = deps.normalizeNovelProjectPath;
    const currentNovelProjectIdentity = () => serialState.projectPath || lastRunResult?.input?.projectPath || '';
    const currentNovelProjectId = () => serialState.projectId || lastRunResult?.input?.projectId || '';
    const currentNovelProjectOperation = operation => deps.createNovelProjectOperation({
      operation,
      projectPath: currentNovelProjectIdentity(),
      projectId: currentNovelProjectId(),
      projectEpoch: novelProjectSessionEpoch
    });
    const currentNovelProjectOperationMatches = owner => deps.novelProjectOperationMatches(owner, {
      projectPath: currentNovelProjectIdentity(),
      projectId: currentNovelProjectId(),
      projectEpoch: novelProjectSessionEpoch
    });
    const isChapterSaveEligible = () => true;
    const currentChapterTitle = () => 'A chapter';
    const api = (...args) => {
      deps.apiCalls.push(args);
      return deps.saveResponse.promise;
    };
    const setStatus = (...args) => deps.statusCalls.push(args);
    const saveSerialState = () => {};
    const persistAutomaticSerialBatchProgress = async state => {
      deps.batchUpdates.push({
        batchId: state.batchId,
        remaining: state.remaining,
        nextChapter: state.nextChapter
      });
      return true;
    };
    const clearSerialExecutionState = () => { serialState = { active: false, remaining: 0, nextChapter: 0 }; };
    const getWorkflowRuntimeState = () => ({ recommendedStage: 'chapter' });
    const advanceSerialChapterContext = deps.advanceSerialChapterContext;
    const runSerialChapters = async () => { deps.runCalls.push(serialState.nextChapter); };
    ${confirmSaveChapterSource}
    ${skipSaveChapterSource}
    ${continueSerialAfterDecisionSource}
    return {
      confirmSaveChapter,
      skipSaveChapter,
      getSerialState: () => serialState
    };
  `);
  const harness = factory({
    $, saveResponse, statusCalls, runCalls, apiCalls, batchUpdates,
    advanceSerialChapterContext, createNovelProjectOperation, novelProjectOperationMatches, normalizeNovelProjectPath
  });
  return { ...harness, saveResponse, statusCalls, runCalls, apiCalls, batchUpdates, elements };
}

test('a pending confirm followed by skip advances the same batch chapter only once', async () => {
  const harness = createConcurrentDecisionHarness();
  const confirm = harness.confirmSaveChapter({ novelAction: 'serialChapters' });

  await harness.skipSaveChapter();
  assert.deepEqual(
    { remaining: harness.getSerialState().remaining, nextChapter: harness.getSerialState().nextChapter, runCalls: harness.runCalls },
    { remaining: 2, nextChapter: 2, runCalls: [2] },
    'skip should claim chapter 1 and start chapter 2 once'
  );
  assert.match(harness.elements.sourceText.value, /chapter 1 body/);
  assert.doesNotMatch(harness.elements.sourceText.value, /A chapter body/);
  assert.deepEqual({
    chapterNumber: harness.elements.chapterNumber.value,
    title: harness.elements.title.value,
    brief: harness.elements.brief.value,
    chapterGoal: harness.elements.chapterGoal.value,
    handoffCount: (harness.elements.sourceText.value.match(/用于连续创作承接/g) || []).length
  }, {
    chapterNumber: '2',
    title: '第002章',
    brief: '你正在续写《A》第002章。请严格承接当前项目中的设定、大纲、人物状态与上一章正文，保持伏笔和剧情连续。',
    chapterGoal: '承接上一章推进第002章主线，强化当前章冲突、人物动机和章末钩子。',
    handoffCount: 1
  });
  harness.elements.output.value = 'chapter 2 in progress';
  harness.elements.chapterSaveStatus.textContent = 'chapter 2 is running';

  const chapter = { title: 'A chapter', filePath: 'C:\\novels\\A\\001.md' };
  harness.saveResponse.resolve({ chapter });
  assert.equal(await confirm, chapter, 'the late chapter 1 disk save should still complete');
  assert.deepEqual({
    batchId: harness.getSerialState().batchId,
    remaining: harness.getSerialState().remaining,
    nextChapter: harness.getSerialState().nextChapter,
    runCalls: harness.runCalls
  }, {
    batchId: 'batch-a',
    remaining: 2,
    nextChapter: 2,
    runCalls: [2]
  });
});

test('two skip decisions cannot consume one pending serial chapter twice', async () => {
  const harness = createConcurrentDecisionHarness();

  const firstSkip = harness.skipSaveChapter();
  const secondSkip = harness.skipSaveChapter();
  await Promise.all([firstSkip, secondSkip]);

  assert.deepEqual({
    status: harness.getSerialState().status,
    remaining: harness.getSerialState().remaining,
    nextChapter: harness.getSerialState().nextChapter,
    pendingResult: harness.getSerialState().pendingResult,
    pendingReady: harness.getSerialState().pendingReady,
    runCalls: harness.runCalls
  }, {
    status: 'running',
    remaining: 2,
    nextChapter: 2,
    pendingResult: null,
    pendingReady: false,
    runCalls: [2]
  });
});

test('advancing an automatic serial chapter persists the new batch position before starting the next chapter', async () => {
  const harness = createConcurrentDecisionHarness();

  await harness.skipSaveChapter();

  assert.deepEqual(harness.batchUpdates, [{
    batchId: 'batch-a',
    remaining: 2,
    nextChapter: 2
  }]);
  assert.deepEqual(harness.runCalls, [2]);
});

test('confirm cannot save stale output after the pending chapter was already consumed', async () => {
  const harness = createConcurrentDecisionHarness();
  await harness.skipSaveChapter();

  const staleConfirm = harness.confirmSaveChapter({ novelAction: 'serialChapters' });
  assert.equal(harness.apiCalls.length, 0, 'no disk request may start while the next chapter is already running');
  assert.equal(await staleConfirm, null);
});

const runChapterAutoPolishAndSaveSource = functionSource(
  'async function runChapterAutoPolishAndSave',
  'async function handleSingleChapterAutoSave'
);

function createAutoSaveHarness(options = {}) {
  const saveResponse = deferred();
  const continuationCalls = [];
  const confirmCalls = [];
  const { elements, $ } = createElements();
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 0;
    let serialState = { active: true, remaining: 2, nextChapter: 1, projectPath: 'C:\\\\novels\\\\A' };
    let lastRunResult = null;
    let currentNovelPipeline = deps.currentNovelPipeline;
    const $ = deps.$;
    const confirmSaveChapter = (...args) => {
      deps.confirmCalls.push(args);
      return deps.saveResponse.promise;
    };
    const continueSerialAfterDecision = async saved => {
      deps.continuationCalls.push(saved);
      serialState.remaining -= 1;
    };
    const failSerialExecution = state => state;
    const saveSerialState = () => {};
    const renderNovelExecutionRouter = () => {};
    ${runChapterAutoPolishAndSaveSource}
    return {
      runChapterAutoPolishAndSave,
      switchToProjectB() {
        novelProjectSessionEpoch += 1;
        serialState = { active: true, remaining: 3, nextChapter: 8, projectPath: 'C:\\\\novels\\\\B' };
        lastRunResult = { output: 'B chapter body' };
      },
      getSerialState: () => serialState
    };
  `);
  const harness = factory({
    $,
    saveResponse,
    continuationCalls,
    confirmCalls,
    currentNovelPipeline: options.currentNovelPipeline || null
  });
  return { ...harness, saveResponse, continuationCalls, confirmCalls, elements };
}

test('project A automatic save completion cannot update or advance project B', async () => {
  const harness = createAutoSaveHarness();
  const autoSave = harness.runChapterAutoPolishAndSave({ output: 'A chapter body' });

  harness.switchToProjectB();
  harness.elements.output.value = 'B chapter body';
  harness.elements.chapterSaveStatus.textContent = 'B is ready';

  const chapter = { title: 'A chapter', filePath: 'C:\\novels\\A\\001.md' };
  harness.saveResponse.resolve(chapter);
  assert.equal(await autoSave, chapter, 'the completed disk save should still be returned to its caller');
  assert.deepEqual({
    remaining: harness.getSerialState().remaining,
    continuationCalls: harness.continuationCalls,
    saveStatus: harness.elements.chapterSaveStatus.textContent,
    output: harness.elements.output.value
  }, {
    remaining: 3,
    continuationCalls: [],
    saveStatus: 'B is ready',
    output: 'B chapter body'
  });
});

test('legacy serial generation cannot reuse an old automatic pipeline chapter save', async () => {
  const staleChapter = { title: 'old automatic chapter', filePath: 'C:\\novels\\A\\old.md' };
  const harness = createAutoSaveHarness({
    currentNovelPipeline: {
      id: 'completed-automatic-pipeline',
      projectPath: 'C:\\novels\\A',
      stages: { revision: { chapterSave: staleChapter } }
    }
  });

  const autoSave = harness.runChapterAutoPolishAndSave({ output: 'new legacy chapter body' });
  assert.equal(
    harness.confirmCalls.length,
    1,
    'a legacy result has no pipeline-owned save receipt, so the new chapter must still be written'
  );

  const savedChapter = { title: 'new legacy chapter', filePath: 'C:\\novels\\A\\new.md' };
  harness.saveResponse.resolve(savedChapter);
  assert.equal(await autoSave, savedChapter);
  assert.deepEqual(harness.continuationCalls, [true], 'the batch advances only after the new chapter save completes');
});

const runExistingChapterOptimizationSource = functionSource(
  'function buildExistingChapterOptimizationInput',
  'function escapeHtml'
);

function createExistingChapterOptimizationHarness() {
  const rangeResponse = deferred();
  const apiCalls = [];
  const runCalls = [];
  const statusCalls = [];
  const elements = {
    chapterSaveRoot: { value: 'C:\\novels\\A' },
    localPath: { value: 'C:\\novels\\A' },
    optimizeFromChapter: { value: '1' },
    optimizeToChapter: { value: '1' },
    optimizeTargetLength: { value: '8000' },
    chapterOptimizeInstruction: { value: 'polish project A' },
    chapterOptimizeStatus: { textContent: '' },
    runChapterOptimization: { disabled: false },
    chapterNumber: { value: '1' },
    chapterLength: { value: '8000' },
    targetLength: { value: '8000' },
    title: { value: 'project A' },
    audience: { value: 'A readers' },
    tone: { value: 'A tone' },
    sourceText: { value: 'A context' }
  };
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 0;
    let projectId = '11111111-1111-4111-8111-111111111111';
    const $ = id => deps.elements[id] || null;
    const document = { querySelectorAll: () => [] };
    const normalizeNovelProjectPath = value => String(value || '').toLowerCase();
    const currentNovelProjectIdentity = () => $('localPath')?.value || '';
    const currentNovelProjectId = () => $('localPath')?.value ? projectId : '';
    const setStatus = (...args) => deps.statusCalls.push(args);
    const api = async (path, options) => {
      deps.apiCalls.push({ path, options });
      if (path === '/api/chapters/read-range') return await deps.rangeResponse.promise;
      if (path === '/api/existing-chapter-optimization-input') {
        return { input: JSON.parse(options.body) };
      }
      if (path === '/api/chapters/write-file') {
        return { file: { backupPath: 'C:\\\\novels\\\\A\\\\001.md.bak' } };
      }
      throw new Error('unexpected API call: ' + path);
    };
    const runWithPayload = async payload => {
      deps.runCalls.push(payload);
      return { output: 'optimized with ' + payload.sourceText };
    };
    ${runExistingChapterOptimizationSource}
    return {
      runExistingChapterOptimization,
      switchToProjectB() {
        novelProjectSessionEpoch += 1;
        projectId = '22222222-2222-4222-8222-222222222222';
        $('chapterSaveRoot').value = 'C:\\\\novels\\\\B';
        $('localPath').value = 'C:\\\\novels\\\\B';
        $('chapterOptimizeInstruction').value = 'polish project B';
        $('title').value = 'project B';
        $('audience').value = 'B readers';
        $('tone').value = 'B tone';
        $('sourceText').value = 'B context';
      }
    };
  `);
  const harness = factory({ elements, rangeResponse, apiCalls, runCalls, statusCalls });
  return { ...harness, elements, rangeResponse, apiCalls, runCalls, statusCalls };
}

test('project A range optimization stops before model or disk writes after switching to B', async () => {
  const harness = createExistingChapterOptimizationHarness();
  const optimization = harness.runExistingChapterOptimization();

  assert.deepEqual(harness.apiCalls.map(call => call.path), ['/api/chapters/read-range']);
  harness.switchToProjectB();
  harness.rangeResponse.resolve({
    files: [{
      chapterNumber: 1,
      relativePath: '001.md',
      filePath: 'C:\\novels\\A\\001.md',
      content: 'A original chapter'
    }]
  });
  await optimization;

  assert.deepEqual(
    { apiPaths: harness.apiCalls.map(call => call.path), runCalls: harness.runCalls },
    { apiPaths: ['/api/chapters/read-range'], runCalls: [] },
    'a stale A range must stop before B context reaches the model or A reaches write-file'
  );
});

const clearProjectMemorySource = functionSource(
  'async function clearProjectMemory',
  'async function readLocalPath'
);

function createProjectMemoryClearHarness() {
  const response = deferred();
  const elements = {
    clearProjectMemory: { disabled: false },
    projectMemoryStatus: { className: '', textContent: 'A memory ready' }
  };
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 1;
    let projectPath = 'C:\\\\novels\\\\A';
    let projectId = '11111111-1111-4111-8111-111111111111';
    let currentNovelPipeline = null;
    let serialState = { active: false };
    const $ = id => deps.elements[id] || null;
    const window = { confirm: () => true };
    const currentProjectMemoryPath = () => projectPath;
    const currentProjectMemoryId = () => projectId;
    const normalizeNovelProjectPath = deps.normalizeNovelProjectPath;
    const setProjectMemoryStatus = (message = '', tone = '') => {
      $('projectMemoryStatus').className = tone;
      $('projectMemoryStatus').textContent = message;
    };
    const api = async () => await deps.response.promise;
    const updateProjectMemoryActionState = () => {};
    ${clearProjectMemorySource}
    return {
      clearProjectMemory,
      switchToProjectB() {
        novelProjectSessionEpoch += 1;
        projectPath = 'C:\\\\novels\\\\B';
        projectId = '22222222-2222-4222-8222-222222222222';
        $('projectMemoryStatus').className = '';
        $('projectMemoryStatus').textContent = 'B memory ready';
      }
    };
  `);
  return { ...factory({ elements, response, normalizeNovelProjectPath }), elements, response };
}

test('a late project A memory-clear response cannot update project B status', async () => {
  const harness = createProjectMemoryClearHarness();
  const clearing = harness.clearProjectMemory();

  harness.switchToProjectB();
  harness.response.resolve({ result: { cleared: true, removedFiles: 2 } });
  await clearing;

  assert.equal(harness.elements.projectMemoryStatus.textContent, 'B memory ready');
});

test('range optimization refuses a shared save root without a loaded project identity', async () => {
  const harness = createExistingChapterOptimizationHarness();
  harness.elements.localPath.value = '';
  harness.elements.chapterSaveRoot.value = 'C:\\novels\\shared';
  harness.rangeResponse.resolve({ files: [] });

  await harness.runExistingChapterOptimization();

  assert.deepEqual(harness.apiCalls, [], 'an unscoped optimization must not scan the shared save root');
  assert.match(harness.statusCalls[0]?.[0] || '', /先.*读取.*项目/);
  assert.equal(harness.statusCalls[0]?.[1], 'error');
});

test('only a reload may restore cloned tab serial and pipeline session pointers', () => {
  const navigationRead = app.search(/performance\.getEntriesByType\(['"]navigation['"]\)/);
  assert.ok(navigationRead >= 0, 'startup must distinguish reload from a new or cloned tab navigation');
  const recoveryStart = app.lastIndexOf('const restoreProjectEpoch = novelProjectSessionEpoch;');
  assert.ok(navigationRead < recoveryStart, 'navigation ownership must be checked before automatic recovery');
  const navigationGuard = app.slice(navigationRead, recoveryStart);
  assert.match(navigationGuard, /reload/, 'reload should retain the current tab recovery state');
  for (const key of ['writingStudio.serialState', 'writingStudio.realNovelPipelineId']) {
    assert.match(
      navigationGuard,
      new RegExp(`sessionStorage\\.removeItem\\('${key.replace('.', '\\.')}'\\)`),
      `a non-reload navigation must discard a cloned ${key} pointer`
    );
  }
});

test('projects sharing a chapter save root still receive isolated final chapter paths', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-project-save-isolation-'));
  try {
    const defaultRoot = join(root, 'default');
    const sharedRoot = join(root, 'shared');
    const projectA = join(root, 'projects', 'wushen');
    const projectB = join(root, 'projects', 'wentian');
    for (const directory of [defaultRoot, sharedRoot, projectA, projectB]) {
      mkdirSync(directory, { recursive: true });
    }

    const { saveChapterDraft } = await import('../lib.mjs');
    const chapterA = saveChapterDraft(defaultRoot, {
      projectPath: projectA,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: '武神项目第一章'
    });
    const chapterB = saveChapterDraft(defaultRoot, {
      projectPath: projectB,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: '问天项目第一章'
    });

    assert.notEqual(chapterA.filePath, chapterB.filePath, 'project identity must namespace a shared save root');
    assert.equal(readFileSync(chapterA.filePath, 'utf8'), '武神项目第一章');
    assert.equal(readFileSync(chapterB.filePath, 'utf8'), '问天项目第一章');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('long same-name projects keep the chapter namespace key at the end of the folder', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-long-project-save-isolation-'));
  try {
    const defaultRoot = join(root, 'default');
    const sharedRoot = join(root, 'shared');
    const longName = '同名超长小说项目'.repeat(16);
    const projectA = join(root, 'projects-a', longName);
    const projectB = join(root, 'projects-b', longName);
    for (const directory of [defaultRoot, sharedRoot, projectA, projectB]) {
      mkdirSync(directory, { recursive: true });
    }

    const { saveChapterDraft } = await import('../lib.mjs');
    const chapterA = saveChapterDraft(defaultRoot, {
      projectPath: projectA,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: 'LONG_PROJECT_A_ONLY'
    });
    const chapterB = saveChapterDraft(defaultRoot, {
      projectPath: projectB,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: 'LONG_PROJECT_B_ONLY'
    });
    const namespaceA = chapterA.filePath.slice(sharedRoot.length + 1).split(/[\\/]/)[0];
    const namespaceB = chapterB.filePath.slice(sharedRoot.length + 1).split(/[\\/]/)[0];

    assert.match(namespaceA, /-[a-f0-9]{16}$/);
    assert.match(namespaceB, /-[a-f0-9]{16}$/);
    assert.ok(namespaceA.length <= 80);
    assert.notEqual(namespaceA, namespaceB);
    assert.equal(readFileSync(chapterA.filePath, 'utf8'), 'LONG_PROJECT_A_ONLY');
    assert.equal(readFileSync(chapterB.filePath, 'utf8'), 'LONG_PROJECT_B_ONLY');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a save root inside project A rejects writes owned by project B', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-project-nested-save-isolation-'));
  try {
    const defaultRoot = join(root, 'default');
    const projectA = join(root, 'projects', 'wushen');
    const projectB = join(root, 'projects', 'wentian');
    for (const directory of [defaultRoot, projectA, projectB]) {
      mkdirSync(directory, { recursive: true });
    }

    const { readExistingChapterRange, readLocalContent, saveChapterDraft } = await import('../lib.mjs');
    saveChapterDraft(defaultRoot, {
      projectPath: projectA,
      saveRootDir: projectA,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: 'PROJECT_A_ONLY'
    });
    assert.throws(() => saveChapterDraft(defaultRoot, {
      projectPath: projectB,
      saveRootDir: projectA,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: 'PROJECT_B_ONLY'
    }), /另一个|其他|different|project/i);

    const range = readExistingChapterRange(projectA, {
      projectPath: projectA,
      fromChapter: 1,
      toChapter: 1
    });
    const local = readLocalContent(projectA);

    assert.deepEqual({
      rangeContents: range.files.map(file => file.content),
      localReadContainsProjectB: local.content.includes('PROJECT_B_ONLY'),
      projectBWasWritten: existsSync(join(projectB, '小说_故事'))
    }, {
      rangeContents: ['PROJECT_A_ONLY'],
      localReadContainsProjectB: false,
      projectBWasWritten: false
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('range optimization scans only the current project namespace under a shared save root', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-project-range-isolation-'));
  try {
    const defaultRoot = join(root, 'default');
    const sharedRoot = join(root, 'shared');
    const projectA = join(root, 'projects', 'wushen');
    const projectB = join(root, 'projects', 'wentian');
    for (const directory of [defaultRoot, sharedRoot, projectA, projectB]) {
      mkdirSync(directory, { recursive: true });
    }

    const { readExistingChapterRange, saveChapterDraft } = await import('../lib.mjs');
    saveChapterDraft(defaultRoot, {
      projectPath: projectA,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: '武神项目第一章'
    });
    saveChapterDraft(defaultRoot, {
      projectPath: projectB,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: '问天项目第一章'
    });

    const range = readExistingChapterRange(sharedRoot, {
      projectPath: projectA,
      fromChapter: 1,
      toChapter: 1
    });
    assert.equal(range.files.length, 1);
    assert.equal(range.files[0].content, '武神项目第一章');

    const optimization = functionSource('async function runExistingChapterOptimization', 'function escapeHtml');
    assert.match(optimization, /projectPath:\s*optimizationProjectIdentity/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('chapter listing and overwrite stay inside the requested project namespace', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-project-write-isolation-'));
  try {
    const defaultRoot = join(root, 'default');
    const sharedRoot = join(root, 'shared');
    const projectA = join(root, 'projects-a', 'same-name');
    const projectB = join(root, 'projects-b', 'same-name');
    for (const directory of [defaultRoot, sharedRoot, projectA, projectB]) {
      mkdirSync(directory, { recursive: true });
    }

    const { listChapterDrafts, overwriteExistingChapterFile, saveChapterDraft } = await import('../lib.mjs');
    const chapterA = saveChapterDraft(defaultRoot, {
      projectPath: projectA,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: 'PROJECT A BODY'
    });
    const chapterB = saveChapterDraft(defaultRoot, {
      projectPath: projectB,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: 'PROJECT B BODY'
    });

    const projectAChapters = listChapterDrafts(sharedRoot, 100, {
      projectPath: projectA,
      saveRootDir: sharedRoot
    });
    assert.deepEqual(projectAChapters.map(chapter => chapter.filePath), [chapterA.filePath]);
    assert.throws(
      () => overwriteExistingChapterFile(chapterB.filePath, 'A OVERWROTE B', {
        projectPath: projectA,
        rootPath: sharedRoot
      }),
      /当前项目|project/i
    );
    assert.equal(readFileSync(chapterB.filePath, 'utf8'), 'PROJECT B BODY');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('range optimization carries project identity and source revision through model and disk writes', () => {
  const optimization = functionSource('async function runExistingChapterOptimization', 'function escapeHtml');
  assert.match(
    optimization,
    /runWithPayload\(\{\s*\.\.\.input,\s*projectPath:\s*optimizationProjectIdentity,/,
    'the optimized chapter history must remain owned by the project that supplied its context'
  );
  assert.match(
    optimization,
    /filePath:\s*file\.filePath,[\s\S]{0,180}projectPath:\s*optimizationProjectIdentity,[\s\S]{0,180}rootPath/,
    'the overwrite request must let the server verify both project identity and scoped root'
  );
  assert.match(optimization, /expectedRevision:\s*input\.projectSourceReference\?\.revision/);
});

test('chapter save rejects a stale pipeline project before starting a disk write', () => {
  const save = functionSource('async function confirmSaveChapter', 'async function skipSaveChapter');
  const request = save.indexOf("await api('/api/chapters'");
  assert.ok(request > 0);
  assert.match(
    save.slice(0, request),
    /normalizeNovelProjectPath\([\s\S]{0,160}saveOwner\.normalizedProjectPath[\s\S]{0,120}return null/,
    'a stale lastRunResult or serial state must be rejected before content reaches the save API'
  );
});

test('a same-tab reload restores a single pipeline with its persisted project identity', () => {
  const setPipeline = functionSource('function setCurrentNovelPipeline', 'async function requestRealNovelPipeline');
  assert.match(setPipeline, /sessionStorage\.setItem\('writingStudio\.realNovelProjectPath',\s*pipeline\.projectPath/);

  const restore = functionSource('async function restoreAutomaticNovelCreation', 'const automaticNovelActions');
  assert.match(restore, /sessionStorage\.getItem\('writingStudio\.realNovelProjectPath'\)/);
  assert.ok(
    restore.indexOf("sessionStorage.getItem('writingStudio.realNovelProjectPath')") < restore.indexOf('restoreRealNovelPipeline('),
    'the persisted path must establish the expected identity before the pipeline id is loaded'
  );

  const navigationRead = app.search(/performance\.getEntriesByType\(['"]navigation['"]\)/);
  const recoveryStart = app.lastIndexOf('const restoreProjectEpoch = novelProjectSessionEpoch;');
  const navigationGuard = app.slice(navigationRead, recoveryStart);
  assert.match(navigationGuard, /sessionStorage\.removeItem\('writingStudio\.realNovelProjectPath'\)/);

  const reset = functionSource('function resetProjectSessionState', 'function buildLocalImportBlock');
  assert.match(reset, /sessionStorage\.removeItem\('writingStudio\.realNovelProjectPath'\)/);
});
