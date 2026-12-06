import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  createNovelProjectOperation,
  novelPipelineMatchesProject,
  novelProjectOperationMatches,
  shouldResetNovelProjectSession
} from '../public/novel-execution-state.mjs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = app.indexOf(startMarker);
  const end = app.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return app.slice(start, end);
}

const OLD_PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const NEW_PROJECT_ID = '22222222-2222-4222-8222-222222222222';

test('same path with a different persistent projectId is a project switch', () => {
  assert.equal(shouldResetNovelProjectSession({
    requestedProjectPath: 'C:\\novels\\Book',
    requestedProjectId: NEW_PROJECT_ID,
    loadedProjectPath: 'c:/novels/book',
    loadedProjectId: OLD_PROJECT_ID
  }), true);
});

test('any conflicting loaded, serial or pipeline owner resets the project session', () => {
  assert.equal(shouldResetNovelProjectSession({
    requestedProjectPath: 'C:\\novels\\Book',
    requestedProjectId: OLD_PROJECT_ID,
    loadedProjectPath: 'C:\\novels\\Book',
    loadedProjectId: OLD_PROJECT_ID,
    serialProjectPath: 'C:\\novels\\Other',
    serialProjectId: NEW_PROJECT_ID,
    pipelineProjectPath: 'C:\\novels\\Book',
    pipelineProjectId: OLD_PROJECT_ID
  }), true);
});

test('pipeline ownership requires the current projectId as well as the path', () => {
  const pipeline = {
    projectPath: 'C:\\novels\\Book',
    projectId: OLD_PROJECT_ID,
    inputSnapshot: {
      projectPath: 'C:\\novels\\Book',
      projectId: OLD_PROJECT_ID
    }
  };
  assert.equal(novelPipelineMatchesProject(pipeline, 'c:/novels/book', OLD_PROJECT_ID), true);
  assert.equal(novelPipelineMatchesProject(pipeline, 'c:/novels/book', NEW_PROJECT_ID), false);
  assert.equal(novelPipelineMatchesProject(pipeline, 'c:/novels/book'), false);
  assert.equal(novelPipelineMatchesProject({
    ...pipeline,
    inputSnapshot: { projectPath: 'C:\\novels\\Book' }
  }, 'c:/novels/book', OLD_PROJECT_ID), false);
});

test('a legacy path-only operation cannot match a project that now has an id', () => {
  const operation = createNovelProjectOperation({
    projectPath: 'C:\\novels\\Book',
    projectEpoch: 3
  });
  assert.equal(novelProjectOperationMatches(operation, {
    projectPath: 'C:\\novels\\Book',
    projectId: OLD_PROJECT_ID,
    projectEpoch: 3
  }), false);
});

test('the active project helpers and generic novel input include projectId', () => {
  const idHelper = sourceBetween('function currentNovelProjectId()', 'function currentNovelProjectOperation');
  assert.match(idHelper, /localImportResult\?\.projectInfo\?\.projectId/);
  assert.match(idHelper, /serialState\.projectId/);
  assert.match(idHelper, /currentNovelPipeline\?\.projectId/);

  const payload = sourceBetween('function getPayload', 'function getConfig');
  assert.match(payload, /const projectPath = currentNovelProjectIdentity\(\)/);
  assert.match(payload, /const projectId = currentNovelProjectId\(\)/);
  assert.match(payload, /projectPath && projectId \? \{ projectPath, projectId \} : \{\}/);
  assert.match(payload, /\.\.\.projectOwner/);

  const operation = sourceBetween('function currentNovelProjectOperation', 'function realNovelPipelinePayload');
  assert.match(operation, /projectId:\s*currentNovelProjectId\(\)/);
  assert.match(operation, /novelProjectOperationMatches\([\s\S]*projectId:\s*currentNovelProjectId\(\)/);
});

test('pipeline payloads, matching and recovery pointers carry projectId', () => {
  const payload = sourceBetween('function realNovelPipelinePayload', 'function setCurrentNovelPipeline');
  assert.match(payload, /projectId/);

  const setter = sourceBetween('function setCurrentNovelPipeline', 'async function requestRealNovelPipeline');
  assert.match(setter, /writingStudio\.realNovelProjectId/);
  assert.match(setter, /novelPipelineMatchesProject\(pipeline,\s*serialState\.projectPath,\s*serialState\.projectId\)/);

  const request = sourceBetween('async function requestRealNovelPipeline', 'function stopRealNovelPipelineRefresh');
  assert.match(request, /expectedProjectId\s*=\s*currentNovelProjectId\(\)/);
  assert.match(request, /projectId=\$\{encodeURIComponent\(expectedProjectId\)\}/);
  assert.match(request, /novelPipelineMatchesProject\(data\.pipeline,\s*expectedProjectPath,\s*expectedProjectId\)/);

  const recovery = sourceBetween('async function restoreRealNovelPipeline', 'const automaticNovelActions');
  assert.match(recovery, /writingStudio\.realNovelProjectId/);
  assert.match(recovery, /query\.set\('projectId',\s*expectedProjectId\)/);
  assert.match(recovery, /novelPipelineMatchesProject\([^)]*,\s*expectedProjectPath,\s*expectedProjectId\)/);
});

test('reload verifies the persisted owner before applying serial or pipeline context', () => {
  const restore = sourceBetween('async function restoreAutomaticNovelCreation', 'const automaticNovelActions');
  const verifyIndex = restore.indexOf("await api('/api/novel-project/verify'");
  const serialRestoreIndex = restore.indexOf('restoreSerialState(');
  const pipelineRestoreIndex = restore.indexOf('restoreRealNovelPipeline(');
  assert.ok(verifyIndex >= 0, 'reload recovery must verify the project marker with the server');
  assert.ok(serialRestoreIndex > verifyIndex, 'serial context must not be applied before owner verification');
  assert.ok(pipelineRestoreIndex > verifyIndex, 'pipeline context must not be applied before owner verification');
  assert.match(restore.slice(0, verifyIndex), /writingStudio\.realNovelProjectId/);
  assert.match(restore.slice(verifyIndex, serialRestoreIndex), /owner\.projectId/);
});

test('rereading the same text path resets old state when the returned projectId changed', () => {
  const read = sourceBetween('async function readLocalPath', 'function supportsNovelCapability');
  const responseIndex = read.indexOf("await api('/api/read-local'");
  const resetIndex = read.indexOf('resetProjectSessionState()', responseIndex);
  const assignIndex = read.indexOf('localImportResult = result', responseIndex);
  assert.ok(responseIndex >= 0 && resetIndex > responseIndex, 'the returned owner must be compared after reading');
  assert.ok(assignIndex > resetIndex, 'old project state must be cleared before applying the new result');
  assert.match(read.slice(responseIndex, assignIndex), /requestedProjectId:\s*result\?\.projectInfo\?\.projectId/);
  assert.match(read.slice(responseIndex, assignIndex), /loadedProjectId/);
});

test('all project-scoped API families send projectId', () => {
  const cases = [
    ['legacy workflow save', 'async function saveNovelWorkflowArtifact', 'async function restoreNovelWorkflowArtifacts'],
    ['legacy workflow restore', 'async function restoreNovelWorkflowArtifacts', 'async function pickLocalPath'],
    ['structure', 'function currentNovelStructureTarget', 'function mountNovelStructureContext'],
    ['project memory', 'async function clearProjectMemory', 'async function readLocalPath'],
    ['webnovel bridge', 'async function loadWebnovelBridge', 'function renderProjectInfoBadge'],
    ['history', 'function historyApiPath', 'function formatTime'],
    ['chapter save', 'async function confirmSaveChapter', 'async function skipSaveChapter'],
    ['chapter optimization', 'function buildExistingChapterOptimizationInput', 'function escapeHtml']
  ];
  for (const [label, start, end] of cases) {
    assert.match(sourceBetween(start, end), /projectId/, `${label} must carry projectId`);
  }
});

test('history is not requested until both current owner fields are available', () => {
  const history = sourceBetween('function historyApiPath', 'function formatTime');
  assert.match(history, /currentNovelProjectId\(\)/);
  assert.match(history, /if \(!historyProjectPath \|\| !historyProjectId\)/);
  assert.match(history, /projectId=\$\{encodeURIComponent\(scopedProjectId\)\}/);
});

test('startup history errors are guarded by projectId as well as path and epoch', () => {
  const startupIndex = app.indexOf('const initialHistoryProjectEpoch');
  assert.ok(startupIndex >= 0, 'missing startup history recovery block');
  const startup = app.slice(startupIndex);
  assert.match(startup, /const initialHistoryProjectId\s*=\s*currentNovelProjectId\(\)/);
  assert.match(startup, /initialHistoryProjectId\s*!==\s*currentNovelProjectId\(\)/);
});

test('chapter save rejects foreign output provenance and sends sourceProjectId', () => {
  const save = sourceBetween('async function confirmSaveChapter', 'async function skipSaveChapter');
  assert.match(save, /saveProvenanceProjectIds/);
  assert.match(save, /serialState\.projectId/);
  assert.match(save, /lastRunResult\?\.input\?\.projectId/);
  assert.match(save, /saveOwner\.projectId/);
  assert.match(save, /sourceProjectId/);
  assert.match(save, /projectId:\s*saveOwner\.projectId/);
});

test('serial creation and pending decisions bind both project path and projectId', () => {
  const serial = sourceBetween('async function startSerialChapters', 'function buildExistingChapterOptimizationInput');
  assert.match(serial, /projectId:\s*currentNovelProjectId\(\)/);
  assert.match(serial, /serialState\.projectId/);
  assert.match(serial, /decision\.projectId/);
  assert.match(serial, /autoSaveProjectId/);
});

test('chapter optimization binds reads, model input and writes to one projectId', () => {
  const optimization = sourceBetween('function buildExistingChapterOptimizationInput', 'function escapeHtml');
  assert.match(optimization, /optimizationProjectId/);
  assert.match(optimization, /projectId:\s*optimizationProjectId/);
  assert.match(optimization, /sourceProjectId:\s*optimizationProjectId/);
  assert.match(optimization, /optimizationProjectId\s*!==\s*currentNovelProjectId\(\)/);
});
