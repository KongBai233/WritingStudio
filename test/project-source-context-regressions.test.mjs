import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  buildNovelPipelineStagePrompt,
  createNovelPipeline,
  startNovelPipelineStage
} from '../novel-pipeline.mjs';

const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return source.slice(start, end);
}

test('the run endpoint uses the shared prose classifier', () => {
  const route = server.slice(server.indexOf("url.pathname === '/api/run'"));
  assert.match(route, /const isChapterProse = isNovelProseRequest\(\{ genre: runGenre, taskType: body\.taskType, novelAction \}\)/);
  assert.doesNotMatch(route, /\['writeCurrentChapter', 'nextChapter', 'serialChapters'\]\.includes/);
});

test('a server-provided source override replaces a persisted pipeline snapshot', () => {
  const discoveredSkills = [{
    name: 'webnovel-init',
    runName: 'webnovel-init',
    path: fileURLToPath(new URL('../.hermes/skills/webnovel-init/SKILL.md', import.meta.url)),
    installed: true
  }];
  const pipeline = startNovelPipelineStage(createNovelPipeline({
    executionMode: 'automatic',
    sourceText: 'FOREIGN_STALE_CONTEXT'
  }, { id: 'pipeline-source-override' }));

  const built = buildNovelPipelineStagePrompt(pipeline, {
    discoveredSkills,
    sourceText: 'CURRENT_PROJECT_AUTHORITY\nCURRENT_PROJECT_HANDOFF'
  });

  assert.match(built.prompt, /CURRENT_PROJECT_AUTHORITY/);
  assert.match(built.prompt, /CURRENT_PROJECT_HANDOFF/);
  assert.doesNotMatch(built.prompt, /FOREIGN_STALE_CONTEXT/);
});

test('pipeline creation and execution use a server-resolved reference plus fresh structure', () => {
  const createRoute = server.slice(
    server.indexOf("url.pathname === '/api/novel-pipelines' && req.method === 'POST'"),
    server.indexOf('const pipelineRoute = url.pathname.match')
  );
  const execution = sourceBetween(
    server,
    'async function executePersistedNovelPipelineStage',
    'async function executeAutomaticNovelPipeline'
  );

  assert.match(createRoute, /rejectClientAuthoredProjectSource\(body\)/);
  assert.match(createRoute, /resolveProjectSourceReference\(body\.projectSourceReference, owner\)/);
  assert.match(createRoute, /sourceText: boundSourceContext/);
  assert.match(createRoute, /sourceContextProjectIdentity: owner\.projectIdentity/);
  assert.match(execution, /inspectConfirmedNovelProjectStructure\(pipelineOwner, chapterNumber\)/);
  assert.match(execution, /novelStructureGateFailure\(inspection\)/);
  assert.match(execution, /sourceContextProjectIdentity.*pipelineOwner\.projectIdentity/);
  assert.match(execution, /sourceText: stageSourceText/);
});

test('direct project runs ignore raw sourceText and accept only server-resolved references', () => {
  const route = server.slice(server.indexOf("url.pathname === '/api/run'"));
  assert.match(route, /rejectClientAuthoredProjectSource\(body\)/);
  assert.match(route, /resolveProjectSourceReference\(body\.projectSourceReference, runOwner\)/);
  assert.match(route, /sourceText: composeProjectSourceText\(authorityStructureContext, boundSourceContext\)/);
});
