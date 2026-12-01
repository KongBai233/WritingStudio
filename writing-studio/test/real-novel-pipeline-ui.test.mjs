import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/serial-polish.css', import.meta.url), 'utf8');

test('quality score display preserves fractional values used by publication thresholds', () => {
  const source = app.slice(app.indexOf('function qualityScoreValue('), app.indexOf('function renderNovelPublicationAssessment('));
  const format = runInNewContext(`${source}\nqualityScoreValue`);
  for (const value of [74.9, 69.9, 74.999, 25.01, 75, 0, 100]) {
    assert.equal(format(value), String(value));
  }
  for (const value of [null, undefined, '', NaN]) assert.equal(format(value), '--');
});

test('rhythm panel uses the relevant gate ratio for new reports and still renders historical reports', () => {
  const source = app.slice(app.indexOf('const novelPublicationStatusLabels ='), app.indexOf('async function reverifyCurrentNovelQuality('));
  const scoreBox = { classList: { remove() {} }, innerHTML: '' };
  const render = runInNewContext(`${source}\nrenderNovelPublicationAssessment`, {
    $: id => id === 'scoreBox' ? scoreBox : null,
    escapeHtml: value => String(value)
  });
  const rhythm = { profile: 'connected', eligible: true, shortSentenceRatio: 54.55, thresholds: { shortSentenceRatio: 25 } };
  render({ status: 'publish_ready', rhythm: { ...rhythm, passes: true, fragmentedSentenceRatio: 13.64 } });
  assert.match(scoreBox.innerHTML, /计入拦截的短句占比<\/small><strong>13\.64%<\/strong><span>上限 25% · 全部短叙述句 54\.55%/);
  render({ status: 'needs_work', rhythm: { ...rhythm, passes: false } });
  assert.match(scoreBox.innerHTML, /短叙述句占比<\/small><strong>54\.55%<\/strong><span>上限 25%/);
});

test('serial page exposes the real six-stage pipeline and artifact controls', () => {
  assert.match(html, /id="realNovelPipelinePanel"/);
  for (const stage of ['init', 'architecture', 'outline', 'draft', 'review', 'settle']) {
    assert.match(html, new RegExp(`data-real-pipeline-stage="${stage}"`));
  }
  assert.match(html, /id="realNovelPipelinePrimaryAction"/);
  assert.match(html, /id="realNovelPipelineStopAction"/);
  assert.match(html, /id="realNovelPipelineArtifact"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /id="applyNovelSkillStackSerial"[^>]*>选中主链技能</);
});

test('serial recovery frontend cache-busts the entry script and execution-state module', () => {
  assert.match(html, /app\.js\?v=[^"]*context-isolation-4/);
  assert.match(app, /from '\.\/novel-execution-state\.mjs\?v=context-isolation-4'/);
});

test('author controls expose and persist the three prose rhythm profiles with connected prose as default', () => {
  assert.match(html, /id="rhythmProfile"[^>]*>[\s\S]*value="connected" selected[^>]*>\s*连贯叙事/);
  assert.match(html, /value="balanced"[^>]*>\s*均衡节奏/);
  assert.match(html, /value="punchy"[^>]*>\s*快节奏/);
  assert.match(app, /rhythmProfile:\s*\$\('rhythmProfile'\)\?\.value \|\| 'connected'/);
  assert.match(app, /snapshot\.rhythmProfile \|\| 'connected'/);
  assert.match(app, /'rhythmProfile'/);
  assert.match(css, /\.novelRhythmControl/);
  assert.match(css, /\.novelRhythmControl\{\s*width:100%;\s*min-width:0;\s*flex:none;/, 'the column layout must not turn the desktop flex basis into 220px of mobile height');
});

test('novel pipeline renders server publication readiness, three separate results, rhythm evidence, and issue ledger', () => {
  assert.match(app, /function renderNovelPublicationAssessment\(/);
  assert.match(app, /publish_ready:\s*'自动检查通过'/);
  assert.match(app, /needs_work:\s*'未通过自动检查'/);
  assert.match(app, /unassessed:\s*'尚未评估'/);
  for (const label of ['格式健康', '编辑质量', '追读潜力']) assert.match(app, new RegExp(label));
  assert.match(app, /短叙述句占比/);
  assert.match(app, /微短句占比/);
  assert.match(app, /连续短段/);
  assert.match(app, /原始证据/);
  assert.match(app, /返修证据/);
  assert.match(app, /剩余问题/);
  assert.doesNotMatch(
    app.slice(app.indexOf('function renderNovelPublicationAssessment'), app.indexOf('function renderScore')),
    /章节评分总览|scoreRing/,
    'authoritative novel quality must not collapse to one total'
  );
});

test('semantic re-verification is shown only for retryable assessment failures and cannot replace prose', () => {
  const renderer = app.slice(
    app.indexOf('function renderNovelPublicationAssessment'),
    app.indexOf('function renderScore')
  );
  assert.match(renderer, /assessment\.retryable/);
  assert.match(renderer, /id="reverifyNovelQuality"/);
  assert.match(app, /async function reverifyCurrentNovelQuality\(/);
  assert.match(app, /\/reverify/);
  assert.match(app, /const originalProse = [^;]+stages\?\.revision\?\.output/);
  assert.match(app, /if \(String\([^)]*stages\?\.revision\?\.output[^)]*\) !== originalProse\)/);
});

test('chapter save status reports file success separately from publication readiness', () => {
  assert.match(app, /已保存/);
  assert.match(app, /未通过自动检查/);
  assert.match(app, /sourcePipelineId/);
  assert.match(app, /publicationAssessment/);
});

test('frontend implements one automatic pipeline path for all chapter creation actions', () => {
  for (const name of [
    'createRealNovelPipeline',
    'runAutomaticRealNovelPipeline',
    'retryRealNovelPipelineStage',
    'restoreRealNovelPipeline',
    'runAutomaticNovelPipelineForAction',
    'stopAutomaticRealNovelPipeline'
  ]) {
    assert.match(app, new RegExp(`async function ${name}\\(`));
  }
  assert.match(app, /executionMode:\s*'automatic'/);
  assert.match(app, /\['startNovel', 'writeCurrentChapter', 'nextChapter', 'serialChapters'\]/);
  assert.match(app, /\/auto-run/);
    assert.match(app, /data\.accepted \|\| data\.running/);
    assert.match(app, /response\.status === 202/);
  assert.match(app, /\/stop/);
  assert.doesNotMatch(app, /async function confirmRealNovelPipelineStage\(/);
  assert.match(app, /\/api\/novel-pipelines/);
  assert.match(app, /stages\.revision\.output/);
});

test('pipeline stage cards keep review and revision states separate', () => {
  const stageState = app.slice(
    app.indexOf('function realNovelPipelineStageState'),
    app.indexOf('function renderRealNovelPipelineMount')
  );

  assert.match(stageState, /return currentNovelPipeline\.stages\?\.\[stageKey\]/);
  assert.doesNotMatch(stageState, /stageKey !== 'review'/);
  assert.doesNotMatch(stageState, /return revision\.status !== 'pending' \? revision : review/);
});

test('final revised prose enters manual save confirmation with server publication assessment', () => {
  assert.match(html, /class="workspace resultWorkbench ws-create ws-serial"/);
  assert.match(app, /novelAction:\s*'writeCurrentChapter'/);
  assert.match(app, /pipeline\.stages\.revision\.publicationAssessment/);
  assert.match(app, /renderNovelPublicationAssessment\(publicationAssessment\)/);
  assert.match(app, /chapterSaveStatus[\s\S]*待确认保存/);
  assert.doesNotMatch(app, /runAutomaticRealNovelPipeline[\s\S]{0,3000}confirmSaveChapter\(/);
});

test('completed pipeline status reports an automatic chapter save', () => {
  assert.match(
    app,
    /else if \(pipeline\.status === 'completed'\) \{[\s\S]{0,500}const savedChapter = pipeline\.stages\?\.revision\?\.chapterSave;[\s\S]{0,500}savedChapter\?\.filePath/
  );
});

test('refresh restores serial progress around the persisted automatic pipeline', () => {
  assert.match(app, /writingStudio\.serialState/);
  assert.match(app, /function saveSerialState\(/);
  assert.match(app, /function restoreSerialState\(/);
  assert.match(app, /async function restoreAutomaticNovelCreation\(/);
  assert.match(app, /serialState\.active && action !== 'serialChapters'[\s\S]*runChapterAutoPolishAndSave/, 'a successful manual retry should resume serial save and advance');
});

test('browser pipeline recovery is isolated by tab and project path', () => {
  for (const key of ['writingStudio.realNovelPipelineId', 'writingStudio.serialState']) {
    const escapedKey = key.replace('.', '\\.');
    assert.match(app, new RegExp(`sessionStorage\\.(?:getItem|setItem|removeItem)\\('${escapedKey}'`));
    assert.doesNotMatch(app, new RegExp(`localStorage\\.(?:getItem|setItem)\\('${escapedKey}'`));
  }

  const persistedRecovery = app.slice(
    app.indexOf('async function restoreRealNovelPipeline'),
    app.indexOf('async function restoreRecoverableSerialPipeline')
  );
  assert.match(persistedRecovery, /expectedProjectPath/);
  assert.ok(
    persistedRecovery.indexOf('novelPipelineMatchesProject') < persistedRecovery.indexOf('restoreNovelPipelineInputs'),
    'a persisted pipeline must match the current project before its inputs are restored'
  );

  const serialRecovery = app.slice(
    app.indexOf('async function restoreRecoverableSerialPipeline'),
    app.indexOf('async function handleRealNovelPipelinePrimaryAction')
  );
  assert.match(serialRecovery, /if \(!expectedProjectPath \|\| !expectedProjectId\) return null/);
  assert.match(serialRecovery, /query\.set\('projectPath', expectedProjectPath\)/);
  assert.match(serialRecovery, /query\.set\('projectId', expectedProjectId\)/);
  assert.doesNotMatch(serialRecovery, /chapterSaveRoot/, 'the chapter output directory must not select a project to recover');
  assert.ok(
    serialRecovery.indexOf('novelPipelineMatchesProject') < serialRecovery.indexOf('restoreNovelPipelineInputs'),
    'a recoverable pipeline must match the requested project before its inputs are restored'
  );
  const requester = app.slice(
    app.indexOf('async function requestRealNovelPipeline'),
    app.indexOf('function stopRealNovelPipelineRefresh')
  );
  assert.match(requester, /pipelineIdRequest/);
  assert.match(requester, /projectPath=\$\{encodeURIComponent\(expectedProjectPath\)\}/);
  assert.ok(
    requester.indexOf('projectPath=${encodeURIComponent(expectedProjectPath)}') < requester.indexOf('await fetch('),
    'pipeline id requests must carry the expected project identity before reaching the server'
  );
});

test('the browser retires a pipeline whose artifact chain cannot be trusted', () => {
  const requester = app.slice(
    app.indexOf('async function requestRealNovelPipeline'),
    app.indexOf('function restoreNovelStructureGateFromServerResponse')
  );
  assert.match(requester, /error\.code = data\.code \|\| ''/);
  assert.match(
    requester,
    /error\.code === 'NOVEL_PIPELINE_ARTIFACT_INVALID'[\s\S]*clearCurrentNovelPipeline\(\)/
  );
});

test('project identity comes only from a detected project, loaded directory, or validated serial snapshot', () => {
  const identity = app.slice(
    app.indexOf('function currentNovelProjectIdentity'),
    app.indexOf('function realNovelPipelinePayload')
  );
  assert.match(identity, /localImportResult\?\.projectInfo\?\.projectRoot/);
  assert.match(identity, /localImportResult\?\.kind === 'directory'/);
  assert.doesNotMatch(identity, /currentNovelStructureTarget|\$\('localPath'\)|chapterSaveRoot/);
});

test('pipeline creation rejects an empty project identity and sends chapterSaveRoot separately', () => {
  const payload = app.slice(
    app.indexOf('function realNovelPipelinePayload'),
    app.indexOf('function setCurrentNovelPipeline')
  );
  assert.match(payload, /const projectPath = currentNovelProjectIdentity\(\)/);
  assert.match(payload, /if \(!projectPath \|\| !projectId\) throw new Error\([^)]*项目/);
  assert.match(payload, /projectPath[,\s]/);
  assert.match(payload, /chapterSaveRoot:\s*\$\('chapterSaveRoot'\)\?\.value \|\| ''/);
  assert.doesNotMatch(
    payload,
    /projectPath:[^\n]*chapterSaveRoot/,
    'an output directory must never become the project identity'
  );
});

test('serial startup rejects an empty project identity instead of using chapterSaveRoot', () => {
  const serialStart = app.slice(
    app.indexOf('async function startSerialChapters'),
    app.indexOf('async function runSerialChapters')
  );
  assert.match(serialStart, /const projectPath = currentNovelProjectIdentity\(\)/);
  assert.match(serialStart, /if \(!projectPath \|\| !projectId\)[\s\S]*return null/);
  assert.match(serialStart, /projectPath[,\s]/);
  assert.doesNotMatch(serialStart, /projectPath:[^\n]*chapterSaveRoot/);
});

test('a completed pipeline handoff validates project ownership before exposing server-assessed prose', () => {
  const handoff = app.slice(
    app.indexOf('async function handoffRealNovelPipelineResult'),
    app.indexOf('async function restoreRealNovelPipeline')
  );
  const staleGuard = handoff.indexOf('handoffProjectEpoch !== novelProjectSessionEpoch');
  const outputWrite = handoff.indexOf("$('output').value = output");
  assert.match(handoff, /novelPipelineMatchesProject\(pipeline, handoffProjectPath, handoffProjectId\)/);
  assert.doesNotMatch(handoff, /\/api\/score/, 'the browser must not replace the server publication assessment with a generic total');
  assert.ok(staleGuard >= 0 && outputWrite > staleGuard, 'stale prose must not enter another project before the ownership guard');
  assert.match(handoff, /pipeline\.stages\.revision\.publicationAssessment/);
});

test('serial recovery relinks its pipeline id and migrates older snapshots', () => {
  assert.match(app, /pipelineId:\s*pipeline\.id[\s\S]*saveSerialState\(\)/, 'server pipeline responses must update the serial snapshot');
  assert.match(app, /restoreRealNovelPipeline\(expectedProjectPath,\s*expectedProjectId,\s*restoredSerial\?\.pipelineId/, 'reload should load the pipeline id stored with the serial batch only for its project');
});

test('serial recovery can rebuild state from the server when browser snapshots are missing', () => {
  assert.match(app, /recoverable/);
  assert.match(app, /selectSerialPipelineForRestore\(/);
  assert.match(app, /latestCompletedPipeline:\s*data\.latestCompletedPipeline/);
  assert.match(app, /setCurrentNovelPipeline\(pipeline\)[\s\S]*pipeline\.status === 'completed'[\s\S]*handoffRealNovelPipelineResult\(expectedProjectPath, expectedProjectId, expectedProjectEpoch\)/);
  assert.match(app, /recoverSerialExecutionStateFromPipeline\(/);
  assert.match(app, /selectedNovelRunMode = 'serial'/);
  const serialRecovery = app.slice(
    app.indexOf('async function restoreRecoverableSerialPipeline'),
    app.indexOf('async function handleRealNovelPipelinePrimaryAction')
  );
  assert.doesNotMatch(serialRecovery, /\/serial-batch/, 'recovery must not adopt an ordinary pipeline as a serial batch');
  assert.match(
    app,
    /restoreRealNovelPipeline\(expectedProjectPath,\s*expectedProjectId,\s*restoredSerial\?\.pipelineId,\s*expectedProjectEpoch\)[\s\S]{0,400}restoreRecoverableSerialPipeline\(expectedProjectPath,\s*expectedProjectId,\s*pipeline,\s*expectedProjectEpoch\)/,
    'the persisted pointer must be loaded without side effects and checked against the server on every automatic restore'
  );
  assert.doesNotMatch(
    app,
    /if \(!restoredSerial\)\s*\{[\s\S]{0,300}restoreRecoverableSerialPipeline\(/,
    'a stale browser snapshot must not bypass the server recovery selection'
  );
  assert.match(
    app,
    /serialExecutionMatchesPipeline\(serialState, pipeline\)[\s\S]{0,500}clearSerialExecutionState\(\)[\s\S]{0,200}return pipeline/,
    'a newer completed server pipeline must retire a stale local batch instead of advancing it'
  );
  const batchMarker = serialRecovery.indexOf('const hasPersistedSerialBatch');
  const noBatchGuard = serialRecovery.indexOf('if (!hasPersistedSerialBatch)', batchMarker);
  const serialRebuild = serialRecovery.indexOf('recoverSerialExecutionStateFromPipeline(', noBatchGuard);
  assert.ok(
    batchMarker >= 0 && noBatchGuard > batchMarker && serialRebuild > noBatchGuard,
    'an ordinary automatic pipeline must not be reconstructed or adopted as a serial batch'
  );
});

test('completed serial recovery restores the router options without starting another chapter', () => {
  const persistedRecovery = app.slice(
    app.indexOf('async function restoreRealNovelPipeline'),
    app.indexOf('async function restoreRecoverableSerialPipeline')
  );
  const serialRecovery = app.slice(
    app.indexOf('async function restoreRecoverableSerialPipeline'),
    app.indexOf('async function handleRealNovelPipelinePrimaryAction')
  );
  assert.match(
    serialRecovery,
    /const hasPersistedSerialBatch[\s\S]{0,500}if \(hasPersistedSerialBatch\)[\s\S]{0,500}selectedNovelRunMode = 'serial'[\s\S]{0,500}serialBatch\.total[\s\S]{0,500}serialAutoPolishSave[\s\S]{0,500}if \(pipeline\.status === 'completed'\)/,
    'a completed serial pipeline should restore its serial controls before the completed handoff returns'
  );

  const bootstrapRecovery = app.slice(
    app.indexOf('async function restoreAutomaticNovelCreation'),
    app.indexOf('const automaticNovelActions')
  );
  assert.doesNotMatch(
    bootstrapRecovery,
    /\b(?:createRealNovelPipeline|runSerialChapters|runChapterAutoPolishAndSave)\(/,
    'opening or refreshing the page must not create, execute, save, or advance serial work'
  );
  assert.match(
    serialRecovery,
    /if \(pipelineChanged && pipeline\.status !== 'completed'\) \{[\s\S]{0,300}restoreNovelPipelineInputs\(pipeline\)/,
    'a completed pipeline must not overwrite freshly read project context with its stale input snapshot'
  );
  assert.match(
    persistedRecovery,
    /if \(data\.pipeline\.status !== 'completed'\) restoreNovelPipelineInputs\(data\.pipeline\)/,
    'a persisted completed pipeline id must not restore a stale input snapshot either'
  );
  assert.match(
    app,
    /function restoreNovelPipelineSaveInputs\([\s\S]*\['title', 'chapterNumber'\][\s\S]*chapterSaveRoot/,
    'completed pipeline recovery should restore only the metadata needed to save the recovered chapter'
  );
  assert.match(
    app,
    /function novelPipelineNeedsManualSave\([\s\S]*status === 'completed'[\s\S]*revision\.output[\s\S]*!revision\.chapterSave\?\.filePath/,
    'only an unsaved completed pipeline should restore chapter save metadata'
  );
  assert.match(
    persistedRecovery,
    /novelPipelineNeedsManualSave\(data\.pipeline\)[\s\S]*restoreNovelPipelineSaveInputs\(data\.pipeline\)/,
    'an unsaved persisted pipeline should restore safe save metadata without restoring stale context'
  );
  assert.match(
    serialRecovery,
    /pipeline\.status === 'completed'[\s\S]*novelPipelineNeedsManualSave\(pipeline\)[\s\S]*restoreNovelPipelineSaveInputs\(pipeline\)[\s\S]*handoffRealNovelPipelineResult/,
    'an unsaved completed serial handoff should restore safe save metadata before exposing the recovered prose'
  );
  assert.doesNotMatch(
    persistedRecovery,
    /runAutomaticRealNovelPipeline\(/,
    'loading a persisted pipeline must be read-only'
  );
  assert.doesNotMatch(
    serialRecovery,
    /runAutomaticRealNovelPipeline\(/,
    'recovering a pending server pipeline must wait for an explicit user action'
  );

  const refresh = app.slice(
    app.indexOf('function scheduleRealNovelPipelineRefresh'),
    app.indexOf('function realNovelPipelineArtifactStage')
  );
  assert.match(refresh, /prepareSerialResultForSave\(serialState, lastRunResult\)/);
  assert.doesNotMatch(
    refresh,
    /runChapterAutoPolishAndSave\(/,
    'a page-load observer may detect completion but must not advance the batch'
  );
});

test('completed serial recovery rebuilds pending state before returning', () => {
  const serialRecovery = app.slice(
    app.indexOf('async function restoreRecoverableSerialPipeline'),
    app.indexOf('async function handleRealNovelPipelinePrimaryAction')
  );
  const rebuild = serialRecovery.indexOf('recoverSerialExecutionStateFromPipeline(');
  const completedBranch = serialRecovery.indexOf("if (pipeline.status === 'completed')", rebuild);
  assert.ok(rebuild >= 0 && completedBranch > rebuild, 'completed batches must be rebuilt before the completed branch returns');
  assert.match(
    serialRecovery.slice(completedBranch),
    /prepareSerialResultForSave\(serialState, lastRunResult\)[\s\S]*saveSerialState\(\)/,
    'the recovered completed chapter must become a persisted pending save'
  );
});

test('pipeline polling retries restored running work after transient fetch failures', () => {
  const refresh = app.slice(
    app.indexOf('function scheduleRealNovelPipelineRefresh'),
    app.indexOf('function realNovelPipelineArtifactStage')
  );
  assert.match(refresh, /function scheduleRealNovelPipelineRefresh\(failureCount = 0\)/);
  assert.match(refresh, /novelPipelineRefreshDelay\(failureCount\)/);
  assert.match(
    refresh,
    /catch[\s\S]*\['running', 'pending'\]\.includes\(currentNovelPipeline\?\.status\)[\s\S]*scheduleRealNovelPipelineRefresh\(failureCount \+ 1\)/,
    'restored running pipelines must retry even when realNovelPipelineBusy is false'
  );
});

test('legacy serial state survives a new tab under a project-scoped persistent key', () => {
  const persistence = app.slice(
    app.indexOf('function clearSerialExecutionState'),
    app.indexOf('async function startSerialChapters')
  );
  assert.match(persistence, /serialExecutionPersistenceKey\(/);
  assert.match(persistence, /localStorage\.setItem\(/);
  assert.match(persistence, /localStorage\.getItem\(/);
  const navigationReset = app.slice(
    app.indexOf('function prepareNovelSessionRecoveryOwnership'),
    app.indexOf("$('addModelProfile').onclick")
  );
  assert.doesNotMatch(navigationReset, /localStorage\.removeItem/, 'opening a new tab must not erase project-scoped legacy recovery state');
});

test('the final automatic serial position is persisted before local state is cleared', () => {
  const advance = app.slice(
    app.indexOf('async function continueSerialAfterDecision'),
    app.indexOf('function buildExistingChapterOptimizationInput')
  );
  const persist = advance.indexOf('await persistAutomaticSerialBatchProgress(serialState)');
  const completion = advance.indexOf('if (serialState.remaining <= 0)');
  const clear = advance.indexOf('clearSerialExecutionState({ forgetPersistent: true })', completion);
  assert.ok(persist >= 0 && completion > persist && clear > completion);
});

test('pipeline status and artifact states have scoped responsive styling', () => {
  assert.match(app, /blocked:\s*'硬冲突'/);
  assert.match(css, /\.realNovelPipelinePanel/);
  assert.match(css, /\.skillStage\[data-pipeline-status="running"\]/);
  assert.match(css, /\.skillStage\[data-pipeline-status="failed"\]/);
  assert.match(css, /\.skillStage\[data-pipeline-status="blocked"\]/);
  assert.match(css, /\.realNovelPipelineArtifact/);
  assert.match(css, /@media \(max-width:720px\)[\s\S]*\.realNovelPipelineActions/);
});
