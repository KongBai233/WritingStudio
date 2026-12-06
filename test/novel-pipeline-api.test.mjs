import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');

test('every project-owned novel API validates the persistent project generation', () => {
  assert.match(server, /function requireNovelProjectOwner\(/);
  const ownerGuard = server.slice(
    server.indexOf('function requireNovelProjectOwner'),
    server.indexOf('const server = http.createServer')
  );
  assert.match(ownerGuard, /assertNovelProjectContentOwner\(requestedPath, \{ projectId: requestedProjectId \}\)/);
  for (const route of [
    '/api/novel-pipelines/recoverable',
    '/api/novel-pipelines',
    '/api/project-memory/clear',
    '/api/novel-structure/check',
    '/api/novel-structure/save',
    '/api/webnovel/preflight',
    '/api/webnovel/context',
    '/api/webnovel/query',
    '/api/webnovel/review',
    '/api/history',
    '/api/novel-workflows',
    '/api/chapters',
    '/api/run'
  ]) {
    const start = server.indexOf(`url.pathname === '${route}'`);
    assert.ok(start >= 0, `missing route ${route}`);
    const nextRoute = server.indexOf("url.pathname === '/api/", start + 20);
    const source = server.slice(start, nextRoute > start ? nextRoute : undefined);
    assert.match(source, /requireNovelProjectOwner\(/, `${route} must validate projectPath + projectId`);
  }
  const runRoute = server.slice(server.indexOf("url.pathname === '/api/run'"));
  assert.ok(
    [...runRoute.matchAll(/requireNovelProjectOwner\(/g)].length >= 2,
    '/api/run must revalidate the owner after the model call before persistence'
  );
});

test('server initializes and recovers the persisted novel pipeline store', () => {
  assert.match(server, /const pipelineDir = path\.join\(configDir, 'pipelines'\)/);
  assert.match(server, /const pipelineStore = new NovelPipelineStore\(pipelineDir\)/);
  assert.match(server, /recoverInterruptedNovelPipelines\(pipelineStore\)/);
});

test('server exposes create, read, execute, confirm and retry pipeline routes', () => {
  assert.match(server, /url\.pathname === '\/api\/novel-pipelines'/);
  assert.match(server, /pipelineAction === 'execute'/);
  assert.match(server, /pipelineAction === 'confirm'/);
  assert.match(server, /pipelineAction === 'retry'/);
  assert.match(server, /pipelineAction === 'reverify'/);
  assert.match(server, /req\.method === 'GET'[\s\S]*pipelineStore\.read\(pipelineId\)/);
});

test('server exposes automatic run and stop routes', () => {
  assert.match(server, /auto-run/);
  assert.match(server, /pipelineAction === 'stop'/);
  assert.match(server, /runAutomaticNovelPipeline/);
  assert.match(server, /requestNovelPipelineStop/);
});

test('semantic re-verification is project-scoped, provenance-checked, and updates assessment without rewriting prose', () => {
  const route = server.slice(
    server.indexOf('const pipelineRoute = url.pathname.match'),
    server.indexOf("if (url.pathname === '/api/config'")
  );
  const actionStart = route.indexOf("pipelineAction === 'reverify'");
  assert.ok(actionStart >= 0, 'missing reverify action');
  const actionSource = route.slice(actionStart, route.indexOf("pipelineAction === '", actionStart + 30));
  assert.match(actionSource, /executeExclusiveNovelPipelineReverification/);
  assert.ok(route.indexOf('novelPipelineMatchesProjectPath') < actionStart);

  assert.match(server, /reverifyNovelPipelineRevision/);
  assert.match(server, /applyNovelPipelineRevisionReverification/);
  assert.match(server, /updateChapterDraftPublicationAssessment/);
  const execution = server.slice(
    server.indexOf('async function executePersistedNovelPipelineReverification'),
    server.indexOf('async function executeAutomaticNovelPipeline')
  );
  assert.match(execution, /hasCurrentNovelPipelineStageArtifactProvenance\([^,]+, 'revision'\)/);
  assert.match(execution, /requireNovelProjectOwner\([^;]+\);[\s\S]*reverifyNovelPipelineRevision/);
  assert.match(execution, /modelCall:[\s\S]*requireNovelProjectOwner[\s\S]*callConfiguredApis[\s\S]*requireNovelProjectOwner/);
  assert.match(execution, /const originalProse = [^;]+stages\?\.revision\?\.output/);
  assert.match(execution, /if \(updated\.stages\.revision\.output !== originalProse\)/);
  assert.match(execution, /pipelineStore\.write\(updated\)/);
});

test('automatic pipeline routes start exclusive background jobs instead of blocking the HTTP request', () => {
  assert.match(server, /createNovelPipelineJobController/);
  assert.match(server, /startExclusiveAutomaticNovelPipeline/);
  assert.match(server, /executeExclusivePersistedNovelPipelineStage/);
  assert.match(server, /accepted: true/);
  assert.match(server, /pipelineJobs\.isRunning/);
  assert.match(server, /NOVEL_PIPELINE_BUSY/);
  const route = server.slice(
    server.indexOf('const pipelineRoute = url.pathname.match'),
    server.indexOf("if (url.pathname === '/api/config'")
  );
  const actionStart = route.indexOf("pipelineAction === 'auto-run'");
  const nextAction = route.indexOf("pipelineAction === '", actionStart + 30);
  const autoRun = route.slice(actionStart, nextAction > actionStart ? nextAction : undefined);
  assert.match(autoRun, /sendPipelineOutcome\(res, startExclusiveAutomaticNovelPipeline\(pipeline\)/);
  assert.doesNotMatch(autoRun, /await executeAutomaticNovelPipeline/);
});


test('server exposes serial recovery and batch adoption routes', () => {
  assert.match(server, /novel-pipelines\/recoverable/);
  assert.match(server, /findRecoverableNovelPipelines\(storedPipelines, query\)/);
  assert.match(server, /findLatestCompletedSerialPipeline\(/);
  assert.match(server, /latestCompletedPipeline/);
  assert.match(server, /pipelineAction === 'serial-batch'/);
  assert.match(server, /updateNovelPipelineSerialBatch\(pipeline,/);
});

test('every pipeline id route requires and validates the current project owner', () => {
  const route = server.slice(
    server.indexOf('const pipelineRoute = url.pathname.match'),
    server.indexOf("if (url.pathname === '/api/config'")
  );
  assert.match(route, /const requestedProjectPath = String\(url\.searchParams\.get\('projectPath'\) \|\| ''\)\.trim\(\)/);
  assert.match(route, /const requestedProjectId = String\(url\.searchParams\.get\('projectId'\) \|\| ''\)\.trim\(\)/);
  assert.match(route, /const owner = requireNovelProjectOwner\(requestedProjectPath, requestedProjectId\)/);
  assert.match(route, /(?:const|let) pipeline = pipelineStore\.read\(pipelineId\)/);
  assert.match(route, /if \(!novelPipelineMatchesProjectPath\(pipeline, owner\.projectPath, owner\.projectId\)\) return send\(res, 404,/);
  assert.ok(
    route.indexOf('requireNovelProjectOwner') < route.indexOf('pipelineStore.read')
      && route.indexOf('novelPipelineMatchesProjectPath') < route.indexOf("pipelineAction === 'execute'"),
    'the current path + projectId owner must be validated before any pipeline is read or executed'
  );
});

test('server refuses an unscoped recoverable pipeline lookup', () => {
  const route = server.slice(
    server.indexOf("url.pathname === '/api/novel-pipelines/recoverable'"),
    server.indexOf("url.pathname === '/api/novel-pipelines' && req.method === 'POST'")
  );
  assert.match(route, /projectId: String\(url\.searchParams\.get\('projectId'\) \|\| ''\)\.trim\(\)/);
  assert.match(route, /const owner = requireNovelProjectOwner\(query\.projectPath, query\.projectId\)/);
  assert.match(route, /query\.projectPath = owner\.projectPath/);
  assert.match(route, /query\.projectId = owner\.projectId/);
  assert.ok(
    route.indexOf('requireNovelProjectOwner') < route.indexOf('pipelineStore.list()'),
    'an unverified path + projectId pair must be rejected before all persisted projects are listed'
  );
});

test('server refuses to create a pipeline without a loaded project identity', () => {
  const route = server.slice(
    server.indexOf("url.pathname === '/api/novel-pipelines' && req.method === 'POST'"),
    server.indexOf('const pipelineRoute = url.pathname.match')
  );
  assert.match(route, /const projectPath = String\(body\.projectPath \|\| ''\)\.trim\(\)/);
  assert.match(route, /const projectId = String\(body\.projectId \|\| ''\)\.trim\(\)/);
  assert.match(route, /const owner = requireNovelProjectOwner\(projectPath, projectId\)/);
  assert.match(route, /const scopedBody = \{[\s\S]*projectPath: owner\.projectPath,[\s\S]*projectId: owner\.projectId,[\s\S]*projectIdentity: owner\.projectIdentity/);
  assert.match(route, /findActiveNovelPipeline\(pipelineStore\.list\(\), scopedBody\)/);
  assert.match(route, /updateNovelPipelineSerialBatch\(active, scopedBody\.serialBatch\)/);
  assert.match(route, /pipelineStore\.write\(reusedPipeline\)/);
  assert.match(route, /createNovelPipeline\(scopedBody\)/);
  assert.ok(
    route.indexOf('requireNovelProjectOwner') < route.indexOf('findActiveNovelPipeline'),
    'invalid or stale project ownership must be rejected before persisted pipelines are searched or created'
  );
});

test('server refuses an unscoped existing chapter range scan', () => {
  const route = server.slice(
    server.indexOf("url.pathname === '/api/chapters/read-range'"),
    server.indexOf("url.pathname === '/api/chapters/write-file'")
  );
  assert.match(route, /const projectPath = String\(body\.projectPath \|\| ''\)\.trim\(\)/);
  assert.match(route, /const owner = requireNovelProjectOwner\(projectPath, body\.projectId \|\| ''\)/);
  assert.match(route, /readExistingChapterRange\([\s\S]*projectPath: owner\.projectPath,[\s\S]*projectId: owner\.projectId/);
  assert.ok(
    route.indexOf('requireNovelProjectOwner') < route.indexOf('readExistingChapterRange'),
    'an unverified path + projectId pair must be rejected before the save root is scanned'
  );
});

test('server scopes chapter listing and overwrite to the current project', () => {
  const listRoute = server.slice(
    server.indexOf("url.pathname === '/api/chapters' && req.method === 'GET'"),
    server.indexOf("url.pathname === '/api/chapters' && req.method === 'POST'")
  );
  assert.match(listRoute, /const projectId = String\(url\.searchParams\.get\('projectId'\) \|\| ''\)\.trim\(\)/);
  assert.match(listRoute, /const owner = requireNovelProjectOwner\(projectPath, projectId\)/);
  assert.match(listRoute, /listChapterDrafts\([\s\S]*projectPath: owner\.projectPath,[\s\S]*projectId: owner\.projectId/);

  const writeRoute = server.slice(
    server.indexOf("url.pathname === '/api/chapters/write-file'"),
    server.indexOf("url.pathname.startsWith('/api/history/')")
  );
  assert.match(writeRoute, /const projectPath = String\(body\.projectPath \|\| ''\)\.trim\(\)/);
  assert.match(writeRoute, /const owner = requireNovelProjectOwner\(projectPath, body\.projectId \|\| ''\)/);
  assert.match(writeRoute, /const sourceProjectId = String\(body\.sourceProjectId \|\| ''\)\.trim\(\)\.toLowerCase\(\)/);
  assert.match(writeRoute, /if \(!sourceProjectId \|\| sourceProjectId !== owner\.projectId\)/);
  assert.match(writeRoute, /overwriteExistingChapterFile\([\s\S]*projectPath: owner\.projectPath,[\s\S]*projectId: owner\.projectId,[\s\S]*sourceProjectId/);
  assert.ok(
    writeRoute.indexOf('sourceProjectId !== owner.projectId') < writeRoute.indexOf('overwriteExistingChapterFile'),
    'foreign chapter content must be rejected before the current project file is overwritten'
  );
});

test('manual chapter save derives publication assessment from the current pipeline revision', () => {
  const route = server.slice(
    server.indexOf("url.pathname === '/api/chapters' && req.method === 'POST'"),
    server.indexOf("url.pathname === '/api/chapter-polish-input'")
  );
  assert.match(route, /publicationAssessment: _clientPublicationAssessment/);
  assert.match(route, /const sourcePipelineId = String\(body\.sourcePipelineId \|\| ''\)\.trim\(\)/);
  assert.match(route, /sourcePipeline = pipelineStore\.read\(sourcePipelineId\)/);
  assert.match(route, /novelPipelineMatchesProjectPath\(sourcePipeline, owner\.projectPath, owner\.projectId\)/);
  assert.match(route, /hasCurrentNovelPipelineStageArtifactProvenance\(sourcePipeline, 'revision'\)/);
  assert.match(route, /String\(sourcePipeline\.stages\?\.revision\?\.output \|\| ''\)\.trim\(\) !== String\(body\.content \|\| ''\)\.trim\(\)/);
  assert.match(route, /serverPublicationAssessment = sourcePipeline\.stages\?\.revision\?\.publicationAssessment/);
  assert.match(route, /publicationAssessment: serverPublicationAssessment/);
  assert.ok(
    route.indexOf('hasCurrentNovelPipelineStageArtifactProvenance') < route.indexOf('saveChapterDraft'),
    'the server must validate current revision provenance before it persists the derived assessment'
  );
});

test('server owns stage selection and persists running state before model execution', () => {
  assert.match(server, /const stage = retry \? \(pipeline\.currentStage \|\| pipeline\.nextStage\) : nextExecutableStage\(pipeline\)/);
  assert.match(server, /const structureTargetLength = isNovelProsePipelineStage\(stage\)[\s\S]*confirmedStructureTargetLength\(inspection, pipeline\.targetLength\)/);
  assert.ok(
    server.indexOf('const structureTargetLength') < server.indexOf('pipeline = retry ? retryNovelPipelineStage'),
    'the confirmed chapter specification target must bind before a prose stage starts'
  );
  assert.match(server, /pipeline = retry \? retryNovelPipelineStage\(pipeline\) : startNovelPipelineStage\(pipeline\);[\s\S]*pipelineStore\.write\(pipeline\);[\s\S]*executeNovelPipelineStage\(pipeline/);
  assert.doesNotMatch(server, /executeNovelPipelineStage\(pipeline,\s*body\.stage/);
  assert.doesNotMatch(server, /startNovelPipelineStage\(pipeline,\s*body\.stage/);
});

test('novel pipeline and re-verification stream within their existing long-stage budgets', () => {
  assert.match(server, /const NOVEL_PIPELINE_MODEL_TIMEOUT_MS = 600_000/);
  assert.match(server, /const NOVEL_PIPELINE_MODEL_MAX_TOKENS = 16_000/);
  const requests = server.match(/callConfiguredApis\(config, prompt, null, \{\s*timeoutMs: NOVEL_PIPELINE_MODEL_TIMEOUT_MS,\s*maxTokens: NOVEL_PIPELINE_MODEL_MAX_TOKENS,\s*stream: true\s*\}\)/g);
  assert.equal(requests?.length, 2);
});

test('server persists stage success and failure, and reuses matching active pipelines', () => {
  assert.match(server, /findActiveNovelPipeline\(pipelineStore\.list\(\), scopedBody\)/);
  assert.match(server, /createNovelPipeline\(scopedBody\)/);
  assert.match(server, /completeNovelPipelineStage\(pipeline, stage, result\)/);
  assert.match(server, /failNovelPipelineStage\(latest, stage, error\)/);
  assert.match(server, /retryNovelPipelineStage\(pipeline\)/);
});

test('pipeline action errors expose their stable error code to the browser', () => {
  const outcomeSender = server.slice(
    server.indexOf('function sendPipelineOutcome'),
    server.indexOf('async function executeExclusivePersistedNovelPipelineStage')
  );
  assert.match(outcomeSender, /code:\s*outcome\.error\?\.code \|\| ''/);
  const route = server.slice(
    server.indexOf('const pipelineRoute = url.pathname.match'),
    server.indexOf("if (url.pathname === '/api/config'")
  );
  for (const action of ['execute', 'auto-run', 'retry']) {
    const actionStart = route.indexOf(`pipelineAction === '${action}'`);
    assert.ok(actionStart >= 0, `missing ${action} action`);
    const nextAction = route.indexOf("pipelineAction === '", actionStart + 30);
    const actionSource = route.slice(actionStart, nextAction > actionStart ? nextAction : undefined);
    assert.match(actionSource, /sendPipelineOutcome\(/);
  }
});

test('server preserves a stop request that arrives before a stage failure is persisted', () => {
  const execution = server.slice(
    server.indexOf('async function executePersistedNovelPipelineStage'),
    server.indexOf('async function executeAutomaticNovelPipeline')
  );
  const failurePath = execution.slice(execution.indexOf('catch (error)'));
  assert.match(failurePath, /const latest = pipelineStore\.read\(pipeline\.id\)/);
  assert.ok(
    failurePath.indexOf('pipelineStore.read') < failurePath.indexOf('failNovelPipelineStage'),
    'the latest persisted running state must be read before the failure state is calculated'
  );
  assert.match(failurePath, /pipeline = failNovelPipelineStage\(latest, stage, error\)/);
  assert.doesNotMatch(failurePath, /failNovelPipelineStage\(pipeline, stage, error\)/);
});

test('server checks a pending stop before saving a completed prose stage', () => {
  const execution = server.slice(
    server.indexOf('async function executePersistedNovelPipelineStage'),
    server.indexOf('async function executeAutomaticNovelPipeline')
  );
  const persistence = execution.slice(execution.indexOf('// Final content-owner revalidation before persisting artifacts.'));
  assert.match(persistence, /const latest = pipelineStore\.read\(pipeline\.id\)/);
  assert.match(persistence, /if \(latest\.stopRequested\)/);
  assert.match(persistence, /pipeline = markNovelPipelineStopped\(latest\)/);
  assert.match(persistence, /result = persistNovelPipelineStageOutput\(pipeline, stage, result/);
  assert.ok(
    persistence.indexOf('if (latest.stopRequested)') < persistence.indexOf('persistNovelPipelineStageOutput'),
    'a request accepted before persistence must discard the stage result before it can write a chapter'
  );
});
