import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { novelProjectSourceReferenceFromResult } from '../public/novel-execution-state.mjs';

const APP_SOURCE = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const PROJECT_PATH = 'C:\\Novels\\Trusted';
const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_IDENTITY = `c:/novels/trusted#${PROJECT_ID}`;

function sourceBetween(startMarker, endMarker) {
  const start = APP_SOURCE.indexOf(startMarker);
  const end = APP_SOURCE.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return APP_SOURCE.slice(start, end);
}

function formElements() {
  return Object.fromEntries([
    'taskType',
    'genre',
    'title',
    'audience',
    'tone',
    'targetLength',
    'chapterLength',
    'brief',
    'sourceText',
    'rubric',
    'chapterSaveRoot',
    'chapterNumber',
    'chapterGoal',
    'reviewMode'
  ].map(id => [id, { value: '' }]));
}

test('ordinary novel payload carries the current project server reference instead of client-authored context', () => {
  const getPayloadSource = sourceBetween('function getPayload', 'function getConfig');
  const elements = formElements();
  elements.taskType.value = 'create';
  elements.genre.value = 'novel';
  elements.targetLength.value = '8000';
  elements.reviewMode.value = 'off';
  elements.sourceText.value = 'FORGED_CLIENT_HANDOFF';
  const trustedReference = { version: 1, kind: 'history-output', id: 'history-trusted-1' };
  const lastRunResult = {
    input: { projectPath: PROJECT_PATH, projectId: PROJECT_ID },
    projectSourceReference: trustedReference
  };
  const factory = new Function('deps', `
    const lastRunResult = deps.lastRunResult;
    const $ = id => deps.elements[id] || null;
    const document = { querySelectorAll: () => [] };
    const currentNovelProjectIdentity = () => deps.projectPath;
    const currentNovelProjectId = () => deps.projectId;
    const novelProjectSourceReferenceFromResult = deps.referenceFromResult;
    ${getPayloadSource}
    return getPayload();
  `);

  const payload = factory({
    elements,
    projectPath: PROJECT_PATH,
    projectId: PROJECT_ID,
    lastRunResult,
    referenceFromResult: novelProjectSourceReferenceFromResult
  });

  assert.deepEqual(payload.projectSourceReference, trustedReference);
  assert.equal(Object.hasOwn(payload, 'projectSourceContext'), false);
  assert.match(
    APP_SOURCE.slice(0, APP_SOURCE.indexOf("from './novel-execution-state.mjs")),
    /\bnovelProjectSourceReferenceFromResult\b/,
    'the browser entry point must import the reference validator it calls'
  );
});

test('automatic pipeline payload carries the latest completed pipeline reference', () => {
  const payloadSource = sourceBetween('function realNovelPipelinePayload', 'function setCurrentNovelPipeline');
  const elements = formElements();
  elements.title.value = 'Trusted Novel';
  elements.chapterNumber.value = '2';
  elements.chapterLength.value = '8000';
  elements.sourceText.value = 'FORGED_PIPELINE_HANDOFF';
  elements.singleChapterAutoSave = { checked: false };
  const lastRunResult = {
    input: { projectPath: PROJECT_PATH, projectId: PROJECT_ID },
    pipeline: {
      id: 'pipeline-trusted-1',
      status: 'completed',
      projectPath: PROJECT_PATH,
      projectId: PROJECT_ID,
      projectIdentity: PROJECT_IDENTITY,
      inputFingerprint: 'trusted-input-fingerprint',
      inputSnapshot: {
        projectPath: PROJECT_PATH,
        projectId: PROJECT_ID,
        projectIdentity: PROJECT_IDENTITY
      },
      stages: {
        revision: {
          status: 'completed',
          output: 'TRUSTED_PIPELINE_REVISION',
          artifactProvenance: {
            version: 1,
            pipelineId: 'pipeline-trusted-1',
            projectIdentity: PROJECT_IDENTITY,
            inputFingerprint: 'trusted-input-fingerprint',
            stage: 'revision'
          }
        }
      }
    }
  };
  const factory = new Function('deps', `
    const lastRunResult = deps.lastRunResult;
    const selectedNovelRunMode = 'single';
    const serialState = { remaining: 0 };
    const $ = id => deps.elements[id] || null;
    const currentNovelProjectIdentity = () => deps.projectPath;
    const currentNovelProjectId = () => deps.projectId;
    const novelProjectSourceReferenceFromResult = deps.referenceFromResult;
    ${payloadSource}
    return realNovelPipelinePayload();
  `);

  const payload = factory({
    elements,
    projectPath: PROJECT_PATH,
    projectId: PROJECT_ID,
    lastRunResult,
    referenceFromResult: novelProjectSourceReferenceFromResult
  });

  assert.deepEqual(payload.projectSourceReference, {
    version: 1,
    kind: 'pipeline-revision',
    id: 'pipeline-trusted-1'
  });
  assert.equal(Object.hasOwn(payload, 'projectSourceContext'), false);
});

test('run request boundary preserves an existing-chapter reference and strips legacy client context', async () => {
  const runSource = sourceBetween('async function runWithPayload', 'function advanceChapterForNextAction');
  const elements = {
    run: { disabled: false },
    output: { value: '' }
  };
  const existingChapterReference = {
    version: 1,
    kind: 'existing-chapter',
    rootPath: 'C:\\Novels\\Trusted\\chapters',
    filePath: 'C:\\Novels\\Trusted\\chapters\\chapter-2.md',
    chapterNumber: 2
  };
  let transmittedPayload = null;
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 1;
    let lastRunResult = null;
    let lastExecutionError = '';
    let runControlsLockToken = null;
    const $ = id => deps.elements[id] || null;
    const document = { querySelectorAll: () => [] };
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const currentNovelProjectIdentity = () => deps.projectPath;
    const currentNovelProjectId = () => deps.projectId.toLowerCase();
    const setStatus = () => {};
    const renderScore = () => {};
    const updateChapterSaveDock = () => {};
    const loadHistory = async () => {};
    const restoreNovelStructureGateFromServerResponse = () => false;
    const api = async (_path, options) => {
      deps.capture(JSON.parse(options.body));
      return { output: 'optimized chapter', history: { id: 'history-optimized-2' } };
    };
    ${runSource}
    return runWithPayload;
  `);
  const runWithPayload = factory({
    elements,
    projectPath: PROJECT_PATH,
    projectId: PROJECT_ID,
    capture(payload) { transmittedPayload = payload; }
  });

  const result = await runWithPayload({
    genre: 'novel',
    novelAction: 'optimizeExistingChapter',
    projectPath: PROJECT_PATH,
    projectId: PROJECT_ID,
    autoReview: false,
    sourceText: 'FORGED_RAW_SOURCE_TEXT',
    projectSourceContext: {
      projectPath: PROJECT_PATH,
      projectId: PROJECT_ID,
      kind: 'full',
      text: 'FORGED_CLIENT_CHAPTER'
    },
    projectSourceReference: existingChapterReference
  });

  assert.equal(result?.output, 'optimized chapter');
  assert.deepEqual(transmittedPayload.projectSourceReference, existingChapterReference);
  assert.equal(Object.hasOwn(transmittedPayload, 'projectSourceContext'), false);
});

test('legacy workflow persistence returns the server-issued artifact reference', async () => {
  const saveSource = sourceBetween(
    'async function saveNovelWorkflowArtifact',
    'async function restoreNovelWorkflowArtifacts'
  );
  const trustedReference = {
    version: 1,
    kind: 'legacy-artifacts',
    workflowKey: 'long-novel-writer'
  };
  const historyReference = { version: 1, kind: 'history-output', id: 'history-legacy-init-1' };
  const response = {
    result: { artifacts: { init: { content: 'TRUSTED_ARTIFACT', taskType: 'outline' } } },
    projectSourceReference: trustedReference
  };
  const state = { artifacts: {} };
  let requestBody = null;
  const factory = new Function('deps', `
    const novelWorkflowDefinitions = {
      'long-novel-writer': {
        stages: { init: { taskType: 'outline', targetLength: '1200', chapterGoal: '' } }
      }
    };
    const currentNovelProjectOperation = () => deps.owner;
    const currentNovelProjectOperationMatches = () => true;
    const getWorkflowRuntimeState = () => deps.state;
    const summarizeNovelArtifact = content => content;
    const renderNovelWorkflowArtifactPanel = () => {};
    const $ = () => ({ value: '' });
    const api = async (_path, options) => {
      deps.capture(JSON.parse(options.body));
      return deps.response;
    };
    ${saveSource}
    return saveNovelWorkflowArtifact;
  `);
  const saveArtifact = factory({
    owner: { projectPath: PROJECT_PATH, projectId: PROJECT_ID },
    response,
    state,
    capture(body) { requestBody = body; }
  });

  const saved = await saveArtifact('long-novel-writer', 'init', {
    output: 'TRUSTED_ARTIFACT',
    projectSourceReference: historyReference
  });

  assert.deepEqual(saved.projectSourceReference, trustedReference);
  assert.equal(requestBody.stageKey, 'init');
  assert.deepEqual(requestBody.projectSourceReference, historyReference);
  assert.equal(Object.hasOwn(requestBody, 'artifacts'), false);
  assert.equal(state.artifacts.init.content, 'TRUSTED_ARTIFACT');
});

test('legacy workflow stages keep the server reference and never append browser-built artifact text', () => {
  const stageSource = sourceBetween('async function runNovelWorkflowStage', 'function bindNovelWorkflowStageButtons');

  assert.match(
    stageSource,
    /result\.projectSourceReference\s*=\s*\{\s*\.\.\.persistedArtifact\.projectSourceReference\s*\}/
  );
  assert.doesNotMatch(stageSource, /manualArtifactContext|buildLegacyWorkflowArtifactContext/);
});

test('restored legacy workflow stages rebuild a scoped artifact reference for the next stage', () => {
  const stageSource = sourceBetween('async function runNovelWorkflowStage', 'function bindNovelWorkflowStageButtons');

  assert.match(stageSource, /const workflowState = getWorkflowRuntimeState\(workflowKey\)/);
  assert.match(
    stageSource,
    /workflowSourceReference\s*=\s*hasPersistedArtifacts\s*\?[\s\S]*kind:\s*'legacy-artifacts'[\s\S]*workflowKey/
  );
  assert.match(
    stageSource,
    /const result = await run\(\{[\s\S]*workflowSourceReference\s*\?\s*\{ projectSourceReference: workflowSourceReference \}/
  );
});

test('history continuation forwards only its scoped server reference', async () => {
  const continueSource = sourceBetween('async function continueHistoryTask', 'function formatTime');
  const trustedReference = { version: 1, kind: 'history-output', id: 'history-trusted-2' };
  let runPayload = null;
  const factory = new Function('deps', `
    const selectedHistoryId = 'history-trusted-2';
    const novelProjectSessionEpoch = 4;
    const $ = () => ({ value: '继续润色' });
    const currentNovelProjectIdentity = () => deps.projectPath;
    const currentNovelProjectId = () => deps.projectId;
    const historyApiPath = path => path;
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const api = async () => ({ input: deps.input });
    const applyInput = () => {};
    const setStatus = () => {};
    const run = async payload => { deps.capture(payload); return {}; };
    ${continueSource}
    return continueHistoryTask;
  `);
  const continueHistory = factory({
    projectPath: PROJECT_PATH,
    projectId: PROJECT_ID,
    input: { taskType: 'polish', brief: '继续要求', projectSourceReference: trustedReference },
    capture(payload) { runPayload = payload; }
  });

  await continueHistory('polish');

  assert.deepEqual(runPayload.projectSourceReference, trustedReference);
  assert.equal(Object.hasOwn(runPayload, 'sourceText'), false);
});
