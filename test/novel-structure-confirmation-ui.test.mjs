import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('the confirmation button obtains server confirmation before marking the gate confirmed', () => {
  const start = app.indexOf('async function confirmNovelStructureAndWrite');
  const end = app.indexOf('function mountPreviousChapterForNextAction', start);
  assert.ok(start >= 0 && end > start);
  const source = app.slice(start, end);

  assert.match(source, /api\('\/api\/novel-structure\/confirm'/);
  assert.match(source, /projectId:\s*target\.projectId/);
  assert.match(source, /chapterNumber:\s*target\.chapterNumber/);
  assert.match(source, /if \(!confirmedInspection\?\.confirmed\) return null/);
  assert.ok(
    source.indexOf("api('/api/novel-structure/confirm'") < source.indexOf("status: 'confirmed'"),
    'client state must not become confirmed before the server accepts the structure fingerprint'
  );
});

test('server confirmation rejections restore a ready gate instead of a missing-structure gate', () => {
  const start = app.indexOf('function restoreNovelStructureGateFromServerResponse');
  const end = app.indexOf('function stopRealNovelPipelineRefresh', start);
  assert.ok(start >= 0 && end > start);
  const source = app.slice(start, end);

  assert.match(source, /NOVEL_STRUCTURE_CONFIRMATION_REQUIRED/);
  assert.match(source, /status:\s*structureGate\.code === 'NOVEL_STRUCTURE_CONFIRMATION_REQUIRED'\s*\? 'ready'\s*:\s*'missing'/);
});

test('direct polish and expansion freeze their action while waiting for structure confirmation', () => {
  const start = app.indexOf('async function runNovelAction');
  const end = app.indexOf('function updateChapterSaveDock', start);
  assert.ok(start >= 0 && end > start);
  const source = app.slice(start, end);

  assert.match(source, /\['polishChapter', 'expandChapter'\]\.includes\(action\)/);
  assert.match(source, /checkNovelStructure\(\{ kind: 'direct-action', action \}\)/);
  const confirmStart = app.indexOf('async function confirmNovelStructureAndWrite');
  const confirmEnd = app.indexOf('function mountPreviousChapterForNextAction', confirmStart);
  const confirmSource = app.slice(confirmStart, confirmEnd);
  assert.match(confirmSource, /frozen\?\.kind === 'direct-action'/);
  assert.match(confirmSource, /runNovelAction\(frozen\.action\)/);
});

test('serial recovery trusts only the server-confirmed structure inspection', () => {
  const automaticStart = app.indexOf('async function runAutomaticNovelPipelineForAction');
  const automaticEnd = app.indexOf('function closeCustomSelects', automaticStart);
  const automaticSource = app.slice(automaticStart, automaticEnd);
  const legacyStart = app.indexOf('async function runNovelWorkflowStage');
  const legacyEnd = app.indexOf('function bindNovelWorkflowStageButtons', legacyStart);
  const legacySource = app.slice(legacyStart, legacyEnd);
  const checkStart = app.indexOf('async function checkNovelStructure');
  const checkEnd = app.indexOf('function novelStructureGenerationBrief', checkStart);
  const checkSource = app.slice(checkStart, checkEnd);

  assert.match(automaticSource, /if \(inspection\?\.confirmed\)/);
  assert.doesNotMatch(automaticSource, /serialState\.context\?\.structureConfirmed/);
  assert.match(legacySource, /if \(inspection\?\.confirmed\)/);
  assert.doesNotMatch(legacySource, /serialState\.context\?\.structureConfirmed/);
  assert.match(checkSource, /inspection\.confirmed\s*\?\s*'confirmed'/);
});

test('a server structure rejection pauses serial execution instead of failing the batch', () => {
  const start = app.indexOf('async function runSerialChapters');
  const end = app.indexOf('async function runChapterAutoPolishAndSave', start);
  const source = app.slice(start, end);
  const gateBranch = source.indexOf('NOVEL_STRUCTURE_CONFIRMATION_REQUIRED');
  const failureBranch = source.indexOf('failSerialExecution');

  assert.ok(gateBranch >= 0, 'serial catch must recognize the server structure gate code');
  assert.match(source, /status:\s*'awaiting_structure'/);
  assert.ok(gateBranch < failureBranch, 'the structure gate must pause before generic failure handling');
});
