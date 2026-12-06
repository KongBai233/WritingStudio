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

function capturedProjectEpoch(source, beforeIndex, label) {
  const capture = source.slice(0, beforeIndex).match(/const\s+([A-Za-z_$][\w$]*ProjectEpoch)\s*=\s*novelProjectSessionEpoch\s*;/);
  assert.ok(capture, `${label} must capture the project epoch before starting async work`);
  return capture[1];
}

function assertStaleGuardBefore(source, afterIndex, mutationIndex, epochName, label) {
  const guardedRegion = source.slice(afterIndex, mutationIndex);
  const staleGuard = new RegExp(
    `if\\s*\\([\\s\\S]{0,600}\\b${epochName}\\s*!==\\s*novelProjectSessionEpoch[\\s\\S]{0,600}\\)\\s*(?:\\{\\s*)?return null`,
  );
  assert.match(guardedRegion, staleGuard, `${label} must discard a late response before mutating the current project`);
}

test('late legacy model responses cannot write into or advance a newly selected project', () => {
  const runWithPayload = sourceBetween('async function runWithPayload', 'function advanceChapterForNextAction');
  const runRequest = runWithPayload.indexOf("await api('/api/run'");
  const runMutation = runWithPayload.indexOf('lastRunResult =', runRequest);
  assert.ok(runRequest >= 0 && runMutation > runRequest);
  const runProjectEpoch = capturedProjectEpoch(runWithPayload, runRequest, 'runWithPayload');
  assertStaleGuardBefore(runWithPayload, runRequest, runMutation, runProjectEpoch, 'runWithPayload');
  assert.ok(runWithPayload.indexOf("$('output').value", runRequest) > runMutation, 'output writes must remain behind the stale-response guard');

  const runStage = sourceBetween('async function runNovelWorkflowStage', 'function bindNovelWorkflowStageButtons');
  const stageRequest = runStage.indexOf('const result = await run(');
  const stageMutation = runStage.indexOf('if (!isSuccessfulNovelResult(result))', stageRequest);
  assert.ok(stageRequest >= 0 && stageMutation > stageRequest);
  const stageProjectEpoch = capturedProjectEpoch(runStage, stageRequest, 'runNovelWorkflowStage');
  assertStaleGuardBefore(runStage, stageRequest, stageMutation, stageProjectEpoch, 'runNovelWorkflowStage');
  assert.ok(runStage.indexOf('applyNovelWorkflowAutoMount', stageRequest) > stageMutation, 'sourceText/brief auto-mounting must remain behind the stale-response guard');

  const runSerial = sourceBetween('async function runSerialChapters', 'async function runChapterAutoPolishAndSave');
  const serialRequest = runSerial.indexOf("await runNovelAction('serialChapters')");
  const serialMutation = runSerial.indexOf('if (!canContinueSerialExecution(serialState))', serialRequest);
  assert.ok(serialRequest >= 0 && serialMutation > serialRequest);
  const serialProjectEpoch = capturedProjectEpoch(runSerial, serialRequest, 'runSerialChapters');
  assertStaleGuardBefore(runSerial, serialRequest, serialMutation, serialProjectEpoch, 'runSerialChapters');
});

test('late structure generation cannot save its output into the next project', () => {
  const generate = sourceBetween('async function generateNovelStructure', 'function mountNovelStructureContext');
  const generationRequest = generate.indexOf('const result = await run(');
  const saveRequest = generate.indexOf("await api('/api/novel-structure/save'", generationRequest);
  assert.ok(generationRequest >= 0 && saveRequest > generationRequest);

  const targetCapture = generate.indexOf('const target = currentNovelStructureTarget()');
  assert.ok(targetCapture >= 0 && targetCapture < generationRequest, 'structure generation must freeze project A before model generation starts');
  const generationProjectEpoch = capturedProjectEpoch(generate, generationRequest, 'generateNovelStructure');
  assertStaleGuardBefore(generate, generationRequest, saveRequest, generationProjectEpoch, 'generateNovelStructure');
  assert.doesNotMatch(
    generate.slice(generationRequest, saveRequest),
    /currentNovelStructureTarget\(\)/,
    'a late model response must not resolve its save target from the newly selected project',
  );
});

test('late structure checks cannot replace the gate for the newly selected project', () => {
  const check = sourceBetween('async function checkNovelStructure', 'function novelStructureGenerationBrief');
  const checkRequest = check.indexOf("await api('/api/novel-structure/check'");
  const successMutation = check.indexOf('novelStructureGateState = { ...target, status:', checkRequest);
  assert.ok(checkRequest >= 0 && successMutation > checkRequest);

  const checkProjectEpoch = capturedProjectEpoch(check, checkRequest, 'checkNovelStructure');
  assertStaleGuardBefore(check, checkRequest, successMutation, checkProjectEpoch, 'checkNovelStructure success handling');

  const catchIndex = check.indexOf('} catch (error) {', successMutation);
  const errorMutation = check.indexOf('novelStructureGateState = { ...target, status:', catchIndex);
  assert.ok(catchIndex > successMutation && errorMutation > catchIndex);
  assertStaleGuardBefore(check, catchIndex, errorMutation, checkProjectEpoch, 'checkNovelStructure error handling');
});

test('bridge preflight cannot continue with context from a newly selected project', () => {
  const loadBridge = sourceBetween('async function loadWebnovelBridge', 'async function runWebnovelQueryAction');
  const preflightRequest = loadBridge.indexOf("await api('/api/webnovel/preflight'");
  const contextRequest = loadBridge.indexOf("await api('/api/webnovel/context'", preflightRequest);
  assert.ok(preflightRequest >= 0 && contextRequest > preflightRequest);

  const rootCapture = loadBridge.slice(0, preflightRequest).match(
    /const\s+([A-Za-z_$][\w$]*ProjectRoot)\s*=\s*(?:(?:String|normalizeNovelProjectPath)\()?currentWebnovelProjectInfo(?:\?\.|\.)projectRoot/,
  );
  assert.ok(rootCapture, 'loadWebnovelBridge must freeze project A root before preflight starts');
  const bridgeProjectRoot = rootCapture[1];
  assert.equal(
    (loadBridge.match(new RegExp(`projectRoot:\\s*${bridgeProjectRoot}\\b`, 'g')) || []).length,
    2,
    'preflight and context must use the same frozen project root',
  );

  const bridgeProjectEpoch = capturedProjectEpoch(loadBridge, preflightRequest, 'loadWebnovelBridge');
  assertStaleGuardBefore(loadBridge, preflightRequest, contextRequest, bridgeProjectEpoch, 'loadWebnovelBridge preflight handling');

  const contextMutation = loadBridge.indexOf("$('webnovelContextInfo').innerHTML = renderContextCard", contextRequest);
  assert.ok(contextMutation > contextRequest);
  assertStaleGuardBefore(loadBridge, contextRequest, contextMutation, bridgeProjectEpoch, 'loadWebnovelBridge context handling');
});

test('bridge load failures update both panels only for the captured project owner', () => {
  const loadBridge = sourceBetween('async function loadWebnovelBridge', 'async function runWebnovelQueryAction');
  const catchIndex = loadBridge.indexOf('} catch (e) {');
  const preflightErrorMutation = loadBridge.indexOf(
    "$('webnovelPreflightInfo').innerHTML = renderBridgePlaceholder(e.message)",
    catchIndex,
  );
  const contextErrorMutation = loadBridge.indexOf(
    "$('webnovelContextInfo').innerHTML = renderBridgePlaceholder(e.message)",
    catchIndex,
  );
  assert.ok(catchIndex >= 0, 'loadWebnovelBridge must handle bridge failures');
  assert.ok(preflightErrorMutation > catchIndex, 'bridge failures must replace the pending preflight state');
  assert.ok(contextErrorMutation > catchIndex, 'bridge failures must replace the pending context state');

  const firstErrorMutation = Math.min(preflightErrorMutation, contextErrorMutation);
  const bridgeProjectEpoch = capturedProjectEpoch(loadBridge, catchIndex, 'loadWebnovelBridge');
  assertStaleGuardBefore(
    loadBridge,
    catchIndex,
    firstErrorMutation,
    bridgeProjectEpoch,
    'loadWebnovelBridge error handling',
  );
  assert.match(
    loadBridge.slice(catchIndex, firstErrorMutation),
    /bridgeProjectId\s*!==\s*String\(currentWebnovelProjectInfo\?\.projectId\s*\|\|\s*''\)\.trim\(\)\.toLowerCase\(\)/,
    'loadWebnovelBridge error handling must discard a failure from a stale project UUID',
  );
});

test('late query review and Obsidian responses cannot overwrite the next project bridge UI', () => {
  const actions = [
    {
      label: 'runWebnovelQueryAction',
      source: sourceBetween('async function runWebnovelQueryAction', 'async function runWebnovelReviewAction'),
      request: "await api('/api/webnovel/query'",
      mutation: 'lastWebnovelQueryResult =',
      errorMutation: "$('webnovelQueryInfo').innerHTML = renderBridgePlaceholder",
    },
    {
      label: 'runWebnovelReviewAction',
      source: sourceBetween('async function runWebnovelReviewAction', 'function renderObsidianPageCard'),
      request: "await api('/api/webnovel/review'",
      mutation: 'setBridgeChapter(result.chapter || chapter)',
      errorMutation: "$('webnovelReviewInfo').innerHTML = renderBridgePlaceholder",
    },
    {
      label: 'buildWebnovelObsidianPageAction',
      source: sourceBetween('async function buildWebnovelObsidianPageAction', 'async function buildWebnovelObsidianOverviewAction'),
      request: "await api('/api/webnovel/obsidian-relationship-page'",
      mutation: 'lastWebnovelObsidianPageResult =',
      errorMutation: "$('webnovelObsidianInfo').innerHTML = renderBridgePlaceholder",
    },
    {
      label: 'buildWebnovelObsidianOverviewAction',
      source: sourceBetween('async function buildWebnovelObsidianOverviewAction', 'function renderProjectInfoBadge'),
      request: "await api('/api/webnovel/obsidian-relationship-overview'",
      mutation: 'lastWebnovelObsidianOverviewResult =',
      errorMutation: "$('webnovelObsidianOverviewInfo').innerHTML = renderBridgePlaceholder",
    },
  ];

  for (const action of actions) {
    const requestIndex = action.source.indexOf(action.request);
    const mutationIndex = action.source.indexOf(action.mutation, requestIndex);
    assert.ok(requestIndex >= 0 && mutationIndex > requestIndex, `${action.label} source markers must exist`);
    const projectEpoch = capturedProjectEpoch(action.source, requestIndex, action.label);
    assertStaleGuardBefore(action.source, requestIndex, mutationIndex, projectEpoch, `${action.label} success handling`);

    const catchIndex = action.source.indexOf('} catch (e) {', mutationIndex);
    const errorMutationIndex = action.source.indexOf(action.errorMutation, catchIndex);
    assert.ok(catchIndex > mutationIndex && errorMutationIndex > catchIndex, `${action.label} error source markers must exist`);
    assertStaleGuardBefore(action.source, catchIndex, errorMutationIndex, projectEpoch, `${action.label} error handling`);
  }
});

test('an old automatic pipeline finalizer cannot clear the next project busy state or refresh timer', () => {
  for (const [start, end] of [
    ['async function runAutomaticRealNovelPipeline', 'async function retryRealNovelPipelineStage'],
    ['async function retryRealNovelPipelineStage', 'async function stopAutomaticRealNovelPipeline'],
  ]) {
    const source = sourceBetween(start, end);
    const requestIndex = source.indexOf('await requestRealNovelPipeline(');
    const finallyIndex = source.indexOf('} finally {', requestIndex);
    const busyResetIndex = source.indexOf('realNovelPipelineBusy = false', finallyIndex);
    assert.ok(requestIndex >= 0 && finallyIndex > requestIndex && busyResetIndex > finallyIndex);
    const projectEpoch = capturedProjectEpoch(source, requestIndex, start);
    assert.match(
      source.slice(finallyIndex, busyResetIndex),
      new RegExp(`if\\s*\\([\\s\\S]{0,200}\\b${projectEpoch}\\s*===\\s*novelProjectSessionEpoch`),
      `${start} must only release controls owned by its original project`,
    );
    assert.ok(source.indexOf('stopRealNovelPipelineRefresh()', finallyIndex) > busyResetIndex);
  }
});

test('a scheduled pipeline refresh keeps the project ownership captured when scheduled', async () => {
  const refreshSource = sourceBetween('function scheduleRealNovelPipelineRefresh', 'function realNovelPipelineArtifactStage');
  const requestCalls = [];
  let scheduledCallback = null;
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 11;
    let projectPath = 'C:\\\\novels\\\\A';
    let projectId = '11111111-1111-4111-8111-111111111111';
    let currentNovelPipeline = { id: 'pipeline-a', projectPath, projectId };
    let realNovelPipelineRefreshTimer = null;
    let realNovelPipelineBusy = false;
    let serialState = { active: false };
    let lastRunResult = null;
    const currentNovelProjectIdentity = () => projectPath;
    const currentNovelProjectId = () => projectId;
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const stopRealNovelPipelineRefresh = () => { realNovelPipelineRefreshTimer = null; };
    const setTimeout = callback => { deps.setScheduledCallback(callback); return 1; };
    const novelPipelineMatchesProject = () => true;
    const setCurrentNovelPipeline = pipeline => { currentNovelPipeline = pipeline; };
    const requestRealNovelPipeline = async (...args) => {
      deps.requestCalls.push(args);
      return { pipeline: { id: 'pipeline-a', status: 'running', projectPath: 'C:\\\\novels\\\\A' } };
    };
    const handoffRealNovelPipelineResult = async () => null;
    const serialExecutionMatchesPipeline = () => false;
    const prepareSerialResultForSave = state => state;
    const saveSerialState = () => {};
    const $ = () => null;
    const setStatus = () => {};
    ${refreshSource}
    return {
      scheduleRealNovelPipelineRefresh,
      switchProject() {
        novelProjectSessionEpoch += 1;
        projectPath = 'C:\\\\novels\\\\B';
        projectId = '22222222-2222-4222-8222-222222222222';
        currentNovelPipeline = { id: 'pipeline-b', projectPath, projectId };
      }
    };
  `);
  const harness = factory({
    requestCalls,
    setScheduledCallback: callback => { scheduledCallback = callback; }
  });

  harness.scheduleRealNovelPipelineRefresh();
  const refreshing = scheduledCallback();
  harness.switchProject();
  await refreshing;

  assert.equal(requestCalls.length, 1);
  assert.equal(requestCalls[0][1]?.expectedProjectPath, 'C:\\novels\\A');
  assert.equal(requestCalls[0][1]?.expectedProjectId, '11111111-1111-4111-8111-111111111111');
  assert.equal(requestCalls[0][1]?.expectedProjectEpoch, 11);
});

test('a failed handoff from project A cannot report an error in project B', async () => {
  const refreshSource = sourceBetween('function scheduleRealNovelPipelineRefresh', 'function realNovelPipelineArtifactStage');
  const handoff = deferred();
  const statusCalls = [];
  let scheduledCallback = null;
  let handoffStarted = false;
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 5;
    let projectPath = 'C:\\\\novels\\\\A';
    let projectId = '11111111-1111-4111-8111-111111111111';
    let currentNovelPipeline = { id: 'pipeline-a', projectPath, projectId };
    let realNovelPipelineRefreshTimer = null;
    let realNovelPipelineBusy = false;
    let serialState = { active: false };
    let lastRunResult = null;
    const currentNovelProjectIdentity = () => projectPath;
    const currentNovelProjectId = () => projectId;
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const stopRealNovelPipelineRefresh = () => { realNovelPipelineRefreshTimer = null; };
    const setTimeout = callback => { deps.setScheduledCallback(callback); return 1; };
    const novelPipelineMatchesProject = () => true;
    const setCurrentNovelPipeline = pipeline => { currentNovelPipeline = pipeline; };
    const renderRealNovelPipeline = () => {};
    const requestRealNovelPipeline = async () => ({
      pipeline: { id: 'pipeline-a', status: 'completed', projectPath: 'C:\\\\novels\\\\A' }
    });
    const handoffRealNovelPipelineResult = async () => {
      deps.markHandoffStarted();
      return await deps.handoff.promise;
    };
    const serialExecutionMatchesPipeline = () => false;
    const prepareSerialResultForSave = state => state;
    const saveSerialState = () => {};
    const $ = () => null;
    const setStatus = (...args) => deps.statusCalls.push(args);
    ${refreshSource}
    return {
      scheduleRealNovelPipelineRefresh,
      switchProject() {
        novelProjectSessionEpoch += 1;
        projectPath = 'C:\\\\novels\\\\B';
        projectId = '22222222-2222-4222-8222-222222222222';
        currentNovelPipeline = { id: 'pipeline-b', projectPath, projectId };
      }
    };
  `);
  const harness = factory({
    handoff,
    statusCalls,
    markHandoffStarted: () => { handoffStarted = true; },
    setScheduledCallback: callback => { scheduledCallback = callback; }
  });

  harness.scheduleRealNovelPipelineRefresh();
  const refreshing = scheduledCallback();
  while (!handoffStarted) await Promise.resolve();
  harness.switchProject();
  handoff.reject(new Error('project A handoff failed'));
  await refreshing;

  assert.deepEqual(statusCalls, []);
});

test('a stale missing-pipeline response cannot delete the next project recovery pointer', async () => {
  const restoreSource = sourceBetween('async function restoreRealNovelPipeline', 'async function restoreRecoverableSerialPipeline');
  const response = deferred();
  const removedKeys = [];
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 4;
    const stopRealNovelPipelineRefresh = () => {};
    const sessionStorage = {
      getItem: () => 'pipeline-a',
      removeItem: key => deps.removedKeys.push(key)
    };
    const requestRealNovelPipeline = async () => await deps.response.promise;
    const novelPipelineMatchesProject = () => true;
    const setCurrentNovelPipeline = () => {};
    const novelPipelineNeedsManualSave = () => false;
    const restoreNovelPipelineSaveInputs = () => {};
    const restoreNovelPipelineInputs = () => {};
    ${restoreSource}
    return {
      restoreRealNovelPipeline,
      switchProject() { novelProjectSessionEpoch += 1; }
    };
  `);
  const harness = factory({ response, removedKeys });

  const restoring = harness.restoreRealNovelPipeline('C:\\novels\\A', 'pipeline-a', 4);
  harness.switchProject();
  response.reject(new Error('pipeline not found'));
  const result = await restoring;

  assert.equal(result, null);
  assert.deepEqual(removedKeys, []);
});

test('a mismatched serial batch cannot restore its pending output into the current project', async () => {
  const runSerialSource = sourceBetween('async function runSerialChapters', 'async function runChapterAutoPolishAndSave');
  let restoreCalls = 0;
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 8;
    let serialState = {
      active: true,
      status: 'running',
      remaining: 2,
      nextChapter: 1,
      autoPolishSave: false,
      batchId: 'batch-a',
      projectPath: 'C:\\\\novels\\\\A',
      pendingReady: true,
      pendingResult: { output: 'project A chapter' }
    };
    const currentNovelProjectIdentity = () => 'C:\\\\novels\\\\B';
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const isSuccessfulNovelResult = result => Boolean(result?.output);
    const saveSerialState = () => {};
    const restorePendingSerialResult = () => {
      deps.incrementRestoreCalls();
      return serialState.pendingResult;
    };
    const runChapterAutoPolishAndSave = async result => result;
    const $ = () => ({ textContent: '' });
    const renderNovelExecutionRouter = () => {};
    ${runSerialSource}
    return runSerialChapters;
  `);
  const runSerialChapters = factory({ incrementRestoreCalls: () => { restoreCalls += 1; } });

  const result = await runSerialChapters();

  assert.equal(result, null);
  assert.equal(restoreCalls, 0);
});

test('an automatic action from project A cannot continue through project B after an await', async () => {
  const actionSource = sourceBetween('async function runAutomaticNovelPipelineForAction', 'function closeCustomSelects');
  const creation = deferred();
  let automaticRunCalls = 0;
  const elements = {
    genre: { value: 'novel' },
    taskType: { value: 'create' },
    chapterLength: { value: '' },
    targetLength: { value: '' }
  };
  const factory = new Function('deps', `
    const automaticNovelActions = ['startNovel', 'writeCurrentChapter', 'nextChapter', 'serialChapters'];
    let novelProjectSessionEpoch = 2;
    let projectPath = 'C:\\\\novels\\\\A';
    let currentNovelPipeline = null;
    let serialState = { active: false };
    let lastRunResult = null;
    const $ = id => deps.elements[id] || null;
    const syncCustomSelect = () => {};
    const selectPreset = () => {};
    const mountPreviousChapterForNextAction = () => {};
    const advanceChapterForNextAction = () => {};
    const clearCurrentNovelPipeline = () => { currentNovelPipeline = null; };
    const isNovelStructureConfirmedForCurrentTarget = () => true;
    const currentNovelProjectOperation = () => ({
      projectPath,
      normalizedProjectPath: String(projectPath).replace(/\\\\/g, '/').toLowerCase(),
      projectEpoch: novelProjectSessionEpoch
    });
    const currentNovelProjectOperationMatches = owner => owner.projectEpoch === novelProjectSessionEpoch
      && owner.normalizedProjectPath === String(projectPath).replace(/\\\\/g, '/').toLowerCase();
    const createRealNovelPipeline = async () => await deps.creation.promise;
    const runAutomaticRealNovelPipeline = async () => {
      deps.incrementAutomaticRunCalls();
      return currentNovelPipeline;
    };
    const retryRealNovelPipelineStage = async () => currentNovelPipeline;
    const handoffRealNovelPipelineResult = async () => null;
    const prepareSerialResultForSave = state => state;
    const saveSerialState = () => {};
    const runChapterAutoPolishAndSave = async () => null;
    ${actionSource}
    return {
      runAutomaticNovelPipelineForAction,
      switchProject() {
        novelProjectSessionEpoch += 1;
        projectPath = 'C:\\\\novels\\\\B';
        currentNovelPipeline = { id: 'pipeline-b', status: 'pending', projectPath };
      }
    };
  `);
  const harness = factory({
    elements,
    creation,
    incrementAutomaticRunCalls: () => { automaticRunCalls += 1; }
  });

  const running = harness.runAutomaticNovelPipelineForAction('writeCurrentChapter');
  harness.switchProject();
  creation.resolve({ id: 'pipeline-a', status: 'pending', projectPath: 'C:\\novels\\A' });
  const result = await running;

  assert.equal(result, null);
  assert.equal(automaticRunCalls, 0);
});

test('late score responses cannot repaint the next project score panel', () => {
  const score = sourceBetween('async function scoreOnly', 'function resetProjectSessionState');
  const request = score.indexOf("await api('/api/score'");
  const mutation = score.indexOf('renderScore(', request);
  assert.ok(request >= 0 && mutation > request);
  const projectEpoch = capturedProjectEpoch(score, request, 'scoreOnly');
  assertStaleGuardBefore(score, request, mutation, projectEpoch, 'scoreOnly');
});

test('project reset clears every project-authored prompt and rendered result surface', () => {
  const reset = sourceBetween('function resetProjectSessionState', 'function buildLocalImportBlock');
  for (const id of [
    'rubric',
    'continueInstruction',
    'chapterLength',
    'targetLength',
    'chapterOptimizeInstruction',
    'webnovelQueryInput'
  ]) {
    assert.match(reset, new RegExp(`['"]${id}['"]`), `${id} must be included in the project reset field set`);
  }
  assert.match(reset, /if \(\$\(fieldId\)\) \$\(fieldId\)\.value = ''/);
  for (const id of ['scoreBox', 'localImportPreview']) {
    assert.match(reset, new RegExp(`\\$\\('${id}'\\)[\\s\\S]{0,120}(?:innerHTML|textContent)\\s*=`), `${id} must not display the previous project after reset`);
  }
});
