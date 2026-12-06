import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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

test('project reset removes every project-owned input, preview, and score', () => {
  const resetSource = sourceBetween('function resetProjectSessionState', 'function buildLocalImportBlock');
  const elements = Object.fromEntries([
    'sourceText',
    'output',
    'chapterSaveRoot',
    'brief',
    'title',
    'chapterNumber',
    'chapterGoal',
    'chapterLength',
    'targetLength',
    'audience',
    'tone',
    'continueInstruction',
    'optimizeFromChapter',
    'optimizeToChapter',
    'optimizeTargetLength',
    'chapterOptimizeInstruction',
    'webnovelQueryInput'
  ].map(id => [id, { value: `project A ${id}` }]));
  elements.rubric = { value: 'project A rubric', defaultValue: 'generic rubric' };
  elements.scoreBox = { className: 'scoreBox', innerHTML: '<p>project A score</p>' };
  elements.localImportPreview = { className: 'localImportPreview', textContent: 'project A preview', innerHTML: 'project A preview' };
  elements.chapterSaveStatus = { textContent: 'project A save' };
  elements.chapterOptimizeStatus = { textContent: 'project A optimization' };
  elements.projectMemoryStatus = { className: 'statusText ok', textContent: 'project A memory' };
  elements.historyStatus = { textContent: 'project A history count' };
  elements.historyList = { innerHTML: 'project A history' };
  elements.historyPreview = {
    classList: { add() {} },
    innerHTML: 'project A history preview'
  };
  elements.run = { disabled: true };
  elements.runChapterOptimization = { disabled: true };

  const factory = new Function('deps', `
    let localImportResult = { path: 'C:\\\\novels\\\\A' };
    let lastDetectedLocalPath = 'c:/novels/a';
    let lastRunResult = { output: 'project A output' };
    let lastExecutionError = 'project A error';
    let selectedHistoryId = 'history-a';
    let historyTasks = [{ id: 'history-a' }];
    let currentNovelPipeline = { id: 'pipeline-a' };
    let novelExecutionRouterBusy = true;
    let realNovelPipelineBusy = true;
    let serialState = {};
    const novelWorkflowRuntimeState = { legacy: { artifacts: { init: {} } } };
    const $ = id => deps.elements[id] || null;
    const document = { querySelectorAll: () => [] };
    const sessionStorage = { removeItem() {} };
    const clearSerialExecutionState = () => {};
    const stopRealNovelPipelineRefresh = () => {};
    const resetNovelStructureGate = () => {};
    const updateNovelWorkflowHub = () => {};
    const renderRealNovelPipeline = () => {};
    ${resetSource}
    return {
      resetProjectSessionState,
      getState: () => ({ lastExecutionError })
    };
  `);
  const harness = factory({ elements });

  harness.resetProjectSessionState();

  for (const id of [
    'sourceText',
    'output',
    'chapterSaveRoot',
    'brief',
    'title',
    'chapterNumber',
    'chapterGoal',
    'chapterLength',
    'targetLength',
    'audience',
    'tone',
    'continueInstruction',
    'optimizeFromChapter',
    'optimizeToChapter',
    'optimizeTargetLength',
    'chapterOptimizeInstruction',
    'webnovelQueryInput'
  ]) {
    assert.equal(elements[id].value, '', `${id} must not survive a project switch`);
  }
  assert.equal(elements.rubric.value, '', 'a project rubric must not survive a project switch');
  assert.match(elements.scoreBox.className, /\bempty\b/);
  assert.doesNotMatch(elements.scoreBox.innerHTML, /project A/);
  assert.match(elements.localImportPreview.className, /\bempty\b/);
  assert.doesNotMatch(`${elements.localImportPreview.textContent} ${elements.localImportPreview.innerHTML}`, /project A/);
  assert.equal(elements.chapterOptimizeStatus.textContent.includes('project A'), false);
  assert.equal(elements.projectMemoryStatus.textContent, '');
  assert.equal(elements.historyStatus.textContent, '');
  assert.equal(harness.getState().lastExecutionError, '');
});

test('a delayed score response from project A cannot render after switching to B', async () => {
  const scoreOnlySource = sourceBetween('async function scoreOnly', 'function resetProjectSessionState');
  const response = deferred();
  const renderCalls = [];
  const elements = {
    genre: { value: 'novel' },
    chapterLength: { value: '8000' },
    targetLength: { value: '8000' },
    output: { value: 'project A output' },
    sourceText: { value: 'project A context' }
  };
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 4;
    let projectPath = 'C:\\\\novels\\\\A';
    const $ = id => deps.elements[id] || null;
    const api = () => deps.response.promise;
    const renderScore = value => deps.renderCalls.push(value);
    const currentNovelProjectIdentity = () => projectPath;
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    ${scoreOnlySource}
    return {
      scoreOnly,
      switchProject() {
        novelProjectSessionEpoch += 1;
        projectPath = 'C:\\\\novels\\\\B';
      }
    };
  `);
  const harness = factory({ elements, response, renderCalls });

  const scoring = harness.scoreOnly();
  harness.switchProject();
  response.resolve({ score: { total: 91, suggestions: ['project A suggestion'] } });
  await scoring;

  assert.deepEqual(renderCalls, []);
});

test('a delayed project A memory clear cannot update project B UI', async () => {
  const clearMemorySource = sourceBetween('async function clearProjectMemory', 'async function readLocalPath');
  const response = deferred();
  const statusCalls = [];
  let actionStateUpdates = 0;
  const elements = { clearProjectMemory: { disabled: false } };
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 7;
    let projectPath = 'C:\\\\novels\\\\A';
    let projectId = '11111111-1111-4111-8111-111111111111';
    let currentNovelPipeline = null;
    let serialState = { active: false };
    const $ = id => deps.elements[id] || null;
    const window = { confirm: () => true };
    const currentProjectMemoryPath = () => projectPath;
    const currentProjectMemoryId = () => projectId;
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const setProjectMemoryStatus = (...args) => deps.statusCalls.push(args);
    const api = () => deps.response.promise;
    const updateProjectMemoryActionState = () => { deps.incrementActionUpdates(); };
    ${clearMemorySource}
    return {
      clearProjectMemory,
      switchProject() {
        novelProjectSessionEpoch += 1;
        projectPath = 'C:\\\\novels\\\\B';
        projectId = '22222222-2222-4222-8222-222222222222';
      }
    };
  `);
  const harness = factory({
    elements,
    response,
    statusCalls,
    incrementActionUpdates: () => { actionStateUpdates += 1; }
  });

  const clearing = harness.clearProjectMemory();
  const statusCountBeforeSwitch = statusCalls.length;
  harness.switchProject();
  response.resolve({ result: { cleared: true, removedFiles: 3 } });
  await clearing;

  assert.equal(statusCalls.length, statusCountBeforeSwitch, 'project A completion status must be ignored');
  assert.equal(actionStateUpdates, 0, 'project A finally block must not mutate project B controls');
});

test('chapter save refuses stale project ownership before the disk request', async () => {
  const saveSource = sourceBetween('async function confirmSaveChapter', 'async function skipSaveChapter');
  const apiCalls = [];
  const statusCalls = [];
  const elements = {
    output: { value: 'project A chapter' },
    genre: { value: 'novel' },
    chapterNumber: { value: '1' },
    chapterSaveRoot: { value: 'C:\\shared' },
    chapterSaveStatus: { textContent: '' }
  };
  const factory = new Function('deps', `
    let serialState = {
      active: true,
      status: 'awaiting_save',
      pendingReady: true,
      pendingResult: { output: 'project A chapter' },
      projectPath: 'C:\\\\novels\\\\A',
      batchId: 'batch-a',
      nextChapter: 1
    };
    let lastRunResult = {
      input: { novelAction: 'serialChapters', projectPath: 'C:\\\\novels\\\\A' },
      pipeline: { projectPath: 'C:\\\\novels\\\\A' },
      history: { id: 'history-a' },
      score: { total: 90 }
    };
    const $ = id => deps.elements[id] || null;
    const isChapterSaveEligible = () => true;
    const currentChapterTitle = () => 'project A chapter';
    const currentNovelProjectOperation = () => ({
      projectPath: 'C:\\\\novels\\\\B',
      normalizedProjectPath: 'c:/novels/b',
      projectEpoch: 2
    });
    const currentNovelProjectOperationMatches = () => true;
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const api = async (...args) => {
      deps.apiCalls.push(args);
      return { chapter: { filePath: 'C:\\\\novels\\\\A\\\\001.md' } };
    };
    const setStatus = (...args) => deps.statusCalls.push(args);
    const continueSerialAfterDecision = async () => {};
    ${saveSource}
    return { confirmSaveChapter };
  `);
  const harness = factory({ elements, apiCalls, statusCalls });

  const result = await harness.confirmSaveChapter({ novelAction: 'serialChapters', silent: true });

  assert.equal(result, null);
  assert.deepEqual(apiCalls, []);
  assert.match(statusCalls[0]?.[0] || '', /项目|切换|不属于/);
});

test('chapter save refuses output with no project provenance before the disk request', async () => {
  const saveSource = sourceBetween('async function confirmSaveChapter', 'async function skipSaveChapter');
  const apiCalls = [];
  const statusCalls = [];
  const elements = {
    output: { value: 'unowned chapter output' },
    genre: { value: 'novel' },
    chapterNumber: { value: '1' },
    chapterSaveRoot: { value: 'C:\\novels\\A' },
    chapterSaveStatus: { textContent: '' }
  };
  const factory = new Function('deps', `
    let serialState = { active: false, projectPath: '', batchId: '', nextChapter: 0 };
    let lastRunResult = {
      input: { novelAction: 'writeCurrentChapter' },
      history: { id: 'history-without-project' },
      score: { total: 90 }
    };
    const $ = id => deps.elements[id] || null;
    const isChapterSaveEligible = () => true;
    const currentChapterTitle = () => 'unowned chapter';
    const currentNovelProjectOperation = () => ({
      projectPath: 'C:\\\\novels\\\\A',
      normalizedProjectPath: 'c:/novels/a',
      projectEpoch: 3
    });
    const currentNovelProjectOperationMatches = () => true;
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const api = async (...args) => {
      deps.apiCalls.push(args);
      return { chapter: { title: 'unowned chapter', filePath: 'C:\\\\novels\\\\A\\\\001.md' } };
    };
    const setStatus = (...args) => deps.statusCalls.push(args);
    const continueSerialAfterDecision = async () => {};
    ${saveSource}
    return { confirmSaveChapter };
  `);
  const harness = factory({ elements, apiCalls, statusCalls });

  const result = await harness.confirmSaveChapter({ novelAction: 'writeCurrentChapter', silent: true });

  assert.equal(result, null);
  assert.deepEqual(apiCalls, []);
  assert.match(statusCalls[0]?.[0] || '', /项目|来源|归属/);
});

test('single chapter auto save refuses a result with no project provenance', async () => {
  const autoSaveSource = sourceBetween('async function handleSingleChapterAutoSave', 'async function continueSerialAfterDecision');
  const confirmCalls = [];
  const elements = {
    singleChapterAutoSave: { checked: true },
    chapterSaveStatus: { textContent: '' }
  };
  const factory = new Function('deps', `
    let serialState = { active: false };
    const $ = id => deps.elements[id] || null;
    const isChapterSaveEligible = () => true;
    const currentNovelProjectOperation = () => ({
      projectPath: 'C:\\\\novels\\\\A',
      normalizedProjectPath: 'c:/novels/a',
      projectEpoch: 3
    });
    const currentNovelProjectOperationMatches = () => true;
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const currentChapterTitle = () => 'unowned chapter';
    const confirmSaveChapter = async (...args) => {
      deps.confirmCalls.push(args);
      return { filePath: 'C:\\\\novels\\\\A\\\\001.md' };
    };
    ${autoSaveSource}
    return handleSingleChapterAutoSave;
  `);
  const handleSingleChapterAutoSave = factory({ elements, confirmCalls });

  const saved = await handleSingleChapterAutoSave({
    output: 'unowned chapter output',
    input: { novelAction: 'writeCurrentChapter' }
  }, 'writeCurrentChapter');

  assert.equal(saved, false);
  assert.deepEqual(confirmCalls, []);
});

test('every existing-chapter optimization request carries the project identity and root', () => {
  const optimizationSource = sourceBetween('function buildExistingChapterOptimizationInput', 'function escapeHtml');

  assert.match(optimizationSource, /projectPath:\s*snapshot\.projectPath/);
  assert.match(optimizationSource, /rootPath:\s*snapshot\.rootPath/);
  assert.match(optimizationSource, /const optimizationSnapshot = \{[\s\S]*projectPath:\s*optimizationProjectIdentity[\s\S]*rootPath/m);
  assert.match(
    optimizationSource,
    /\/api\/chapters\/write-file'[\s\S]*JSON\.stringify\(\{[\s\S]*projectPath:\s*optimizationProjectIdentity[\s\S]*rootPath/m
  );
});

test('loaded project identity prefers the detected project root over a selected subdirectory', () => {
  const identitySource = sourceBetween('function currentNovelProjectIdentity', 'function currentNovelProjectOperation');
  const factory = new Function(`
    const localImportResult = {
      kind: 'directory',
      path: 'C:\\\\novels\\\\Book\\\\正文',
      projectInfo: { projectRoot: 'C:\\\\novels\\\\Book' }
    };
    const serialState = { projectPath: 'C:\\\\novels\\\\OldSerial' };
    const currentNovelPipeline = { projectPath: 'C:\\\\novels\\\\OldPipeline' };
    ${identitySource}
    return currentNovelProjectIdentity;
  `);

  assert.equal(factory()(), 'C:\\novels\\Book');
});

test('a loaded file inside a detected project uses the detected project root', () => {
  const identitySource = sourceBetween('function currentNovelProjectIdentity', 'function currentNovelProjectOperation');
  const factory = new Function(`
    const localImportResult = {
      kind: 'file',
      path: 'C:\\\\novels\\\\Book\\\\正文\\\\第001章.md',
      projectInfo: { projectRoot: 'C:\\\\novels\\\\Book' }
    };
    const serialState = { projectPath: 'C:\\\\novels\\\\OldSerial' };
    const currentNovelPipeline = { projectPath: 'C:\\\\novels\\\\OldPipeline' };
    ${identitySource}
    return currentNovelProjectIdentity;
  `);

  assert.equal(factory()(), 'C:\\novels\\Book');
});

test('novel structure operations use the detected project root instead of a selected child path', () => {
  const targetSource = sourceBetween('function currentNovelStructureTarget', 'function isNovelStructureConfirmedForCurrentTarget');
  const factory = new Function(`
    const localImportResult = {
      kind: 'directory',
      path: 'C:\\\\novels\\\\Book\\\\正文',
      projectInfo: { projectRoot: 'C:\\\\novels\\\\Book' }
    };
    const $ = id => ({
      localPath: { value: 'C:\\\\novels\\\\Book\\\\正文' },
      chapterNumber: { value: '7' },
      title: { value: '第007章' }
    }[id] || null);
    const currentNovelProjectIdentity = () => localImportResult.projectInfo.projectRoot;
    const currentNovelProjectId = () => '11111111-1111-4111-8111-111111111111';
    const parseChapterNumber = value => Number(String(value || '').match(/\\d+/)?.[0] || 1);
    ${targetSource}
    return currentNovelStructureTarget;
  `);

  assert.deepEqual(factory()(), {
    projectPath: 'C:\\novels\\Book',
    projectId: '11111111-1111-4111-8111-111111111111',
    chapterNumber: 7
  });
});

test('novel structure operations reject an unread bare path', () => {
  const targetSource = sourceBetween('function currentNovelStructureTarget', 'function isNovelStructureConfirmedForCurrentTarget');
  const factory = new Function(`
    const localImportResult = null;
    const $ = id => ({
      localPath: { value: 'C:\\\\novels\\\\OldProject' },
      chapterNumber: { value: '2' },
      title: { value: '第002章' }
    }[id] || null);
    const currentNovelProjectIdentity = () => '';
    const currentNovelProjectId = () => '';
    const parseChapterNumber = value => Number(String(value || '').match(/\\d+/)?.[0] || 1);
    ${targetSource}
    return currentNovelStructureTarget;
  `);

  assert.equal(factory()().projectPath, '');
});

test('local project recovery uses the detected canonical project identity', () => {
  const readSource = sourceBetween('async function readLocalPath', 'function supportsNovelCapability');

  assert.match(readSource, /localImportResult = result;[\s\S]*const loadedProjectIdentity = currentNovelProjectIdentity\(\)/);
  assert.match(readSource, /restoreNovelWorkflowArtifacts\(loadedProjectIdentity, loadedProjectId, readEpoch\)/);
  assert.match(readSource, /restoreAutomaticNovelCreation\(loadedProjectIdentity, loadedProjectId, readEpoch\)/);
});

test('local read follow-up errors cannot update a newly selected project', () => {
  const readSource = sourceBetween('async function readLocalPath', 'function supportsNovelCapability');
  for (const [requestMarker, mutationMarker] of [
    ['await loadHistory().catch', "$('historyStatus').textContent"],
    ['autoLoadWebnovelBridge(result.projectInfo).catch', 'setStatus(`已识别项目，但自动桥接失败']
  ]) {
    const requestIndex = readSource.indexOf(requestMarker);
    const mutationIndex = readSource.indexOf(mutationMarker, requestIndex);
    const guardedSource = readSource.slice(requestIndex, mutationIndex);
    assert.ok(requestIndex >= 0 && mutationIndex > requestIndex);
    assert.match(guardedSource, /readEpoch !== novelProjectSessionEpoch/);
    assert.match(guardedSource, /normalizeNovelProjectPath\(loadedProjectIdentity\)[\s\S]*normalizeNovelProjectPath\(currentNovelProjectIdentity\(\)\)/);
  }
});

test('direct legacy action errors cannot update a newly selected project', () => {
  const bindSource = sourceBetween('function bindNovelWorkflowStageButtons', 'async function saveNovelWorkflowArtifact');
  const mutationIndex = bindSource.indexOf("setStatus(error.message, 'error')");
  assert.ok(mutationIndex > 0);
  const guardedSource = bindSource.slice(0, mutationIndex);
  assert.match(guardedSource, /actionProjectEpoch !== novelProjectSessionEpoch/);
  assert.match(guardedSource, /actionProjectPath !== normalizeNovelProjectPath\(currentNovelProjectIdentity\(\)\)/);
});

test('startup recovery and history errors cannot update a project selected during startup', () => {
  const startupSource = app.slice(app.lastIndexOf("loadConfig().catch"));
  assert.match(startupSource, /restoreProjectEpoch !== novelProjectSessionEpoch[\s\S]*恢复真实流水线失败/);
  assert.match(startupSource, /initialHistoryProjectEpoch !== novelProjectSessionEpoch/);
  assert.match(startupSource, /initialHistoryProjectPath !== normalizeNovelProjectPath\(currentNovelProjectIdentity\(\)\)[\s\S]*historyStatus/);
});

test('serial context stores the canonical project identity instead of the selected subdirectory', () => {
  const captureSource = sourceBetween('function captureSerialExecutionContext', 'function applySerialExecutionContext');
  const elements = {
    localPath: { value: 'C:\\novels\\Book\\正文' },
    sourceText: { value: 'book context' }
  };
  const factory = new Function('deps', `
    const serialExecutionContextFields = ['localPath', 'sourceText'];
    const $ = id => deps.elements[id] || null;
    const currentNovelProjectIdentity = () => 'C:\\\\novels\\\\Book';
    ${captureSource}
    return captureSerialExecutionContext;
  `);

  assert.deepEqual(factory({ elements })(), {
    localPath: 'C:\\novels\\Book',
    sourceText: 'book context'
  });
});

test('serial restore rejects context whose project provenance is missing or mismatched', () => {
  const restoreSource = sourceBetween('function restoreSerialState', 'async function startSerialChapters');

  for (const context of [
    { localPath: 'C:\\novels\\B', sourceText: 'project B context' },
    { sourceText: 'unowned legacy context' }
  ]) {
    const removedKeys = [];
    const appliedContexts = [];
    const restored = {
      active: false,
      status: 'stopped',
      remaining: 2,
      projectPath: 'C:\\novels\\A',
      engineKey: 'automatic',
      stageKey: '',
      context
    };
    const factory = new Function('deps', `
      let serialState = {};
      let selectedNovelEngine = 'automatic';
      let selectedNovelRunMode = 'single';
      const sessionStorage = {
        getItem: () => 'serialized',
        removeItem: key => deps.removedKeys.push(key)
      };
      const restoreSerialExecutionSnapshot = () => deps.restored;
      const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
      const novelExecutionEngines = { automatic: {} };
      const novelWorkflowDefinitions = {};
      const applySerialExecutionContext = value => deps.appliedContexts.push(value);
      const getWorkflowRuntimeState = () => ({});
      const $ = () => null;
      const renderNovelExecutionRouter = () => {};
      ${restoreSource}
      return restoreSerialState;
    `);

    const result = factory({ restored, removedKeys, appliedContexts })('C:\\novels\\A');
    assert.equal(result, null);
    assert.deepEqual(appliedContexts, []);
    assert.deepEqual(removedKeys, ['writingStudio.serialState']);
  }
});
