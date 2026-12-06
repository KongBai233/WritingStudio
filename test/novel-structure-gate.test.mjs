import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/serial-polish.css', import.meta.url), 'utf8');

assert.match(server, /inspectNovelProjectStructure/, 'server should import the structure inspector');
assert.match(server, /validateNovelRunAction/, 'server should import the shared novel action contract');
assert.match(server, /saveNovelProjectStructure/, 'server should import the safe structure writer');
assert.match(server, /url\.pathname === '\/api\/novel-structure\/check'/, 'server should expose structure check endpoint');
assert.match(server, /requireNovelProjectOwner\(body\.path \|\| body\.projectPath \|\| '', body\.projectId \|\| ''\)/, 'structure endpoints should verify the requested project UUID');
assert.match(server, /inspectConfirmedNovelProjectStructure\(owner, body\.chapterNumber\)/, 'check endpoint should inspect the verified project, chapter, and server confirmation');
assert.match(server, /url\.pathname === '\/api\/novel-structure\/save'/, 'server should expose structure save endpoint');
assert.match(server, /saveNovelProjectStructure\(owner\.projectPath, body\.output, \{[\s\S]*chapterNumber: body\.chapterNumber[\s\S]*requiredChapterCount: 5[\s\S]*requireMasterOutline: true[\s\S]*\}\)/, 'save endpoint should require the complete generated structure before writing');
assert.match(server, /inspection: inspectConfirmedNovelProjectStructure\(owner, body\.chapterNumber\)/, 'save endpoint should return a fresh confirmed-state inspection for the verified project');
assert.match(server, /url\.pathname === '\/api\/novel-structure\/confirm'/, 'server should expose an explicit structure confirmation endpoint');
assert.match(server, /function novelStructureGateFailure\([\s\S]*NOVEL_STRUCTURE_CONFIRMATION_REQUIRED/, 'ready structure should remain gated until its current fingerprint is confirmed');
assert.match(server, /novelAction === 'generateNovelStructure'[\s\S]*maxTokens: 16000[\s\S]*callConfiguredApis\(config, textPrompt, null, modelRequestOptions\)/, 'master-outline generation should request enough output tokens from compatible APIs');
assert.match(server, /const actionContract = validateNovelRunAction\(\{[\s\S]*taskType: body\.taskType[\s\S]*novelAction[\s\S]*\}\)[\s\S]*if \(isNovelRun && !actionContract\.valid\)[\s\S]*return send\(res, 400, \{ error: actionContract\.error \}\)/, 'server should reject unknown or task-spoofed novel actions before model execution');

assert.match(html, /id="realNovelPipelinePanel"[\s\S]*id="novelStructureGate"[\s\S]*id="serialSkillOrchestrationFlow"/m, 'the primary pipeline should expose its structure gate before stage execution');
assert.doesNotMatch(html, /class="novelWorkflowLegacyDisclosure"[\s\S]*id="novelStructureGate"[\s\S]*class="novelWorkflowCards"/m, 'the structure gate should not remain hidden in the compatibility area');
assert.match(html, /id="generateNovelStructure"/, 'structure gate should expose generation only when needed');
assert.match(html, /id="confirmNovelStructure"/, 'structure gate should expose explicit confirmation before prose');
assert.match(css, /\.novelStructureGate\{/, 'serial stylesheet should integrate the gate into the existing workspace');
assert.match(app, /async function checkNovelStructure\(/, 'start should have a dedicated structure check');
assert.match(app, /automaticNovelActions = \['startNovel', 'writeCurrentChapter', 'nextChapter', 'serialChapters'\]/, 'start and chapter actions should enter the automatic real skill pipeline');
assert.match(app, /if \(action === 'nextChapter'\)[\s\S]*advanceChapterForNextAction\(action\)[\s\S]*createRealNovelPipeline\(/, 'next chapter should create the next automatic real skill pipeline');
assert.match(app, /async function generateNovelStructure\(/, 'missing structure should have an explicit generation action');
assert.match(app, /const novelStructureSkills = \[[\s\S]*'long-novel-master-outline'[\s\S]*\]/, 'structure generation should use a focused skill allowlist');
assert.match(app, /novelAction: 'generateNovelStructure'[\s\S]*selectedSkills: novelStructureSkills[\s\S]*targetLength: '12000'/, 'structure generation should send the focused skills and a sufficient output target');
assert.match(app, /===FILE:大纲\/故事大纲\.md===/, 'generation prompt should require parseable outline output');
assert.match(app, /===FILE:大纲\/卷规划\.md===/, 'generation prompt should require a parseable volume roadmap');
assert.match(app, /===FILE:大纲\/高潮点\.md===/, 'generation prompt should require a parseable climax map');
assert.match(app, /===FILE:规格\/第NNN章\.yaml===/, 'generation prompt should require parseable chapter specifications');
assert.match(app, /api\('\/api\/novel-structure\/save'/, 'generated structure should persist through the safe endpoint');
assert.match(app, /status: saved\.inspection\.ready \? 'awaiting-confirmation' : 'missing'/, 'successful generation should stop for user confirmation');
assert.match(app, /async function confirmNovelStructureAndWrite\(/, 'confirmed writing should have a dedicated action');
assert.match(app, /api\('\/api\/novel-structure\/confirm'/, 'the confirmation button should register the current structure fingerprint with the server');
assert.match(app, /mountNovelStructureContext\(inspection\.context\)/, 'confirmation should mount the freshly inspected strict context');
assert.match(app, /return await runNovelAction\('writeCurrentChapter'\);/, 'confirmation should write prose only after mounting context');
assert.match(app, /async function runAutomaticNovelPipelineForAction[\s\S]*isNovelStructureConfirmedForCurrentTarget\(\)[\s\S]*checkNovelStructure\(\)/, 'the primary automatic pipeline should stop at the structure gate until the current target is confirmed');
assert.match(app, /confirmNovelStructureAndWrite[\s\S]*structureConfirmed: true/, 'confirming structure should persist batch-level approval for serial continuation');
assert.match(app, /async function runAutomaticNovelPipelineForAction[\s\S]*if \(inspection\?\.confirmed\)[\s\S]*mountNovelStructureContext\(inspection\.context\)[\s\S]*status = 'confirmed'/, 'later serial chapters should continue only when the server confirms the current structure fingerprint');
assert.match(app, /resetNovelStructureGate\(/, 'project and chapter changes should invalidate stale structure state');
assert.match(app, /async function runNovelWorkflowStage[\s\S]*if \(stageKey === 'chapter' && !isNovelStructureConfirmedForCurrentTarget\(\)\)[\s\S]*checkNovelStructure\(continuation\)/, 'workflow chapter buttons should obey the same structure gate and preserve continuation');
assert.match(html, /app\.js\?v=model-discovery-1/, 'page should cache-bust the structure gate behavior');

assert.match(app, /const nextContinuation = continuation \|\| novelStructureGateState\.continuation \|\| null[\s\S]*status: 'checking'[\s\S]*continuation: nextContinuation/, 'structure re-checks should preserve the existing frozen continuation when confirmation revalidates');
assert.match(app, /status: saved\.inspection\.ready \? 'awaiting-confirmation' : 'missing',[\s\S]*inspection: saved\.inspection,[\s\S]*continuation: novelStructureGateState\.continuation \|\| null/, 'generated structure save should preserve the pending continuation');
assert.match(app, /async function runNovelWorkflowStage[\s\S]*if \(inspection\?\.confirmed\)[\s\S]*mountNovelStructureContext\(inspection\.context\)[\s\S]*status: 'confirmed'/, 'legacy serial chapters should continue only when the server confirms the current structure fingerprint');

assert.match(app, /function isChapterSaveEligible\(novelAction = ''\)/, 'chapter save eligibility should be centralized');
assert.match(app, /\['writeCurrentChapter', 'nextChapter', 'serialChapters'\]\.includes\(novelAction\)/, 'only explicit prose actions should be directly saveable');
assert.match(app, /\^workflow:\[\^:\]\+:chapter\$/, 'workflow chapter stage should remain saveable');
assert.match(app, /lastRunResult = \{ \.\.\.data, input: payload \}/, 'run result should retain its originating action for save checks');
assert.match(app, /if \(!isChapterSaveEligible\(data\?\.input\?\.novelAction \|\| ''\)\)/, 'save dock should reject planning output');
assert.match(app, /if \(!isChapterSaveEligible\(options\.novelAction \|\| lastRunResult\?\.input\?\.novelAction \|\| ''\)\)/, 'manual save should reject planning output');
assert.match(app, /if \(!isChapterSaveEligible\(novelAction\)\) return false;/, 'automatic save should reject planning output');

test('mounting confirmed structure preserves the latest unsaved serial handoff', () => {
  const start = app.indexOf('function mountNovelStructureContext');
  const end = app.indexOf('async function confirmNovelStructureAndWrite', start);
  assert.ok(start >= 0 && end > start, 'structure context mount function should exist');
  const source = app.slice(start, end);
  const elements = {
    sourceText: {
      value: 'OLD STRUCTURE\n\n---\n\n【上一章已保存输出，用于连续创作承接】\nSTALE CHAPTER\n\n---\n\n【上一章未保存输出，用于连续创作承接】\nLATEST UNSAVED CHAPTER'
    },
    brief: { value: '' }
  };
  const mount = new Function('elements', `
    const $ = id => elements[id] || null;
    ${source}
    return mountNovelStructureContext;
  `)(elements);

  mount('CURRENT CHAPTER STRUCTURE');

  assert.match(elements.sourceText.value, /CURRENT CHAPTER STRUCTURE/);
  assert.match(elements.sourceText.value, /【上一章未保存输出，用于连续创作承接】\nLATEST UNSAVED CHAPTER/);
  assert.doesNotMatch(elements.sourceText.value, /OLD STRUCTURE|STALE CHAPTER/);
});

test('saving serial state preserves batch structure confirmation', () => {
  const start = app.indexOf('function saveSerialState');
  const end = app.indexOf('function restoreSerialState', start);
  assert.ok(start >= 0 && end > start, 'serial state save function should exist');
  const source = app.slice(start, end);
  const stored = {};
  const save = new Function('stored', `
    let serialState = {
      active: true,
      status: 'running',
      remaining: 2,
      projectPath: 'C:/novels/demo',
      projectId: '11111111-1111-4111-8111-111111111111',
      context: { structureConfirmed: true }
    };
    const captureSerialExecutionContext = () => ({ sourceText: 'CURRENT FORM CONTEXT' });
    const serializeSerialExecution = state => JSON.stringify(state);
    const sessionStorage = {
      removeItem() {},
      setItem(key, value) { stored[key] = value; }
    };
    ${source}
    saveSerialState();
    return serialState;
  `)(stored);

  assert.equal(save.context.structureConfirmed, true);
  assert.equal(JSON.parse(stored['writingStudio.serialState']).context.structureConfirmed, true);
});

test('a server structure-gate rejection returns a confirmed pipeline UI to missing', async () => {
  const start = app.indexOf('async function requestRealNovelPipeline');
  const end = app.indexOf('function stopRealNovelPipelineRefresh', start);
  assert.ok(start >= 0 && end > start, 'pipeline request source should exist');
  const source = app.slice(start, end);
  const inspection = {
    ready: false,
    missing: ['chapterSpec'],
    projectPath: 'C:\\novels\\A',
    chapterNumber: 1
  };
  let renderCalls = 0;
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 4;
    let novelStructureGateState = {
      status: 'confirmed',
      inspection: { ready: true, missing: [] },
      projectPath: 'C:\\\\novels\\\\A',
      projectId: '11111111-1111-4111-8111-111111111111',
      chapterNumber: 1,
      continuation: { kind: 'automatic' }
    };
    const currentNovelProjectIdentity = () => 'C:\\\\novels\\\\A';
    const currentNovelProjectId = () => '11111111-1111-4111-8111-111111111111';
    const currentNovelStructureTarget = () => ({
      projectPath: currentNovelProjectIdentity(),
      projectId: currentNovelProjectId(),
      chapterNumber: 1
    });
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const novelPipelineMatchesProject = () => true;
    const setCurrentNovelPipeline = () => {};
    const renderNovelStructureGate = () => { deps.incrementRenderCalls(); };
    const setWorkspace = () => {};
    const fetch = deps.fetch;
    ${source}
    return {
      requestRealNovelPipeline,
      getGateState: () => novelStructureGateState
    };
  `);
  const harness = factory({
    incrementRenderCalls: () => { renderCalls += 1; },
    fetch: async () => ({
      ok: false,
      statusText: 'Conflict',
      json: async () => ({
        error: '创作结构不完整，拒绝执行正文阶段',
        structureGate: { code: 'NOVEL_STRUCTURE_REQUIRED', inspection }
      })
    })
  });

  await assert.rejects(
    () => harness.requestRealNovelPipeline('/api/novel-pipelines/pipeline-a/auto-run', {
      method: 'POST',
      expectedProjectPath: 'C:\\novels\\A',
      expectedProjectId: '11111111-1111-4111-8111-111111111111',
      expectedProjectEpoch: 4
    }),
    /创作结构不完整/
  );

  assert.equal(harness.getGateState().status, 'missing');
  assert.deepEqual(harness.getGateState().inspection, inspection);
  assert.deepEqual(harness.getGateState().continuation, { kind: 'automatic' });
  assert.equal(renderCalls, 1);
});

test('a direct novel run restores the gate when the server rejects missing structure', async () => {
  const apiStart = app.indexOf('async function api');
  const apiEnd = app.indexOf('function getPayload', apiStart);
  const restoreStart = app.indexOf('function restoreNovelStructureGateFromServerResponse');
  const restoreEnd = app.indexOf('function stopRealNovelPipelineRefresh', restoreStart);
  const runStart = app.indexOf('async function runWithPayload');
  const runEnd = app.indexOf('function advanceChapterForNextAction', runStart);
  assert.ok(apiStart >= 0 && apiEnd > apiStart);
  assert.ok(restoreStart >= 0 && restoreEnd > restoreStart);
  assert.ok(runStart >= 0 && runEnd > runStart);
  const inspection = {
    ready: false,
    missing: ['chapterSpec'],
    projectPath: 'C:\\novels\\A',
    chapterNumber: 1
  };
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 4;
    let novelStructureGateState = {
      status: 'confirmed',
      inspection: { ready: true, missing: [] },
      projectPath: 'C:\\\\novels\\\\A',
      projectId: '11111111-1111-4111-8111-111111111111',
      chapterNumber: 1,
      continuation: { kind: 'legacy-stage' }
    };
    let lastExecutionError = '';
    let lastRunResult = null;
    let runControlsLockToken = null;
    const elements = { run: { disabled: false } };
    const $ = id => elements[id] || null;
    const document = { querySelectorAll: () => [] };
    const currentNovelProjectIdentity = () => 'C:\\\\novels\\\\A';
    const currentNovelProjectId = () => '11111111-1111-4111-8111-111111111111';
    const currentNovelStructureTarget = () => ({
      projectPath: currentNovelProjectIdentity(),
      projectId: currentNovelProjectId(),
      chapterNumber: 1
    });
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const setStatus = () => {};
    const renderNovelStructureGate = () => {};
    const setWorkspace = () => {};
    const fetch = deps.fetch;
    ${app.slice(apiStart, apiEnd)}
    ${app.slice(restoreStart, restoreEnd)}
    ${app.slice(runStart, runEnd)}
    return {
      runWithPayload,
      getGateState: () => novelStructureGateState
    };
  `);
  const harness = factory({
    fetch: async () => ({
      ok: false,
      statusText: 'Conflict',
      json: async () => ({
        error: '创作结构不完整，拒绝生成章节正文',
        structureGate: { code: 'NOVEL_STRUCTURE_REQUIRED', inspection }
      })
    })
  });

  const result = await harness.runWithPayload({
    genre: 'novel',
    taskType: 'create',
    novelAction: 'writeCurrentChapter',
    projectPath: 'C:\\novels\\A',
    projectId: '11111111-1111-4111-8111-111111111111',
    chapterNumber: '1',
    autoReview: false
  });

  assert.equal(result, null);
  assert.equal(harness.getGateState().status, 'missing');
  assert.deepEqual(harness.getGateState().inspection, inspection);
});
