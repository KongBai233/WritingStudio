import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/serial-polish.css', import.meta.url), 'utf8');

test('serial workspace has one engine and run-mode router', () => {
  assert.match(html, /id="novelExecutionRouter"/);
  for (const engine of ['automatic', 'long-novel-writer', 'long-novel-generator']) {
    assert.match(html, new RegExp(`data-novel-engine="${engine}"`));
  }
  assert.match(html, /data-novel-run-mode="single"/);
  assert.match(html, /data-novel-run-mode="serial"/);
  assert.match(html, /id="novelExecutionRouter"[\s\S]*id="realNovelPipelinePrimaryAction"/);
  assert.doesNotMatch(html, /id="startSerialChapters"/, 'serial should start from the shared router instead of a second button');
  assert.match(html, /引擎阶段与高级控制/);
});

test('selected engine routes both single and serial execution', () => {
  assert.match(html, /<script type="module" src="\/app\.js/);
  assert.match(app, /from '\.\/novel-execution-state\.mjs\?v=context-isolation-4'/);
  assert.match(app, /const novelExecutionEngines = \{/);
  assert.match(app, /let selectedNovelEngine = 'automatic'/);
  assert.match(app, /let selectedNovelRunMode = 'single'/);
  assert.match(app, /function setNovelExecutionEngine\(/);
  assert.match(app, /function setNovelExecutionMode\(/);
  assert.match(app, /async function executeSelectedNovelEngine\(/);
  assert.match(app, /async function runLegacyNovelEngineChapterCycle\(/);
  assert.match(app, /selectedNovelRunMode === 'serial'[\s\S]*startSerialChapters\(selectedNovelEngine\)/);
  assert.match(app, /selectedNovelEngine === 'automatic'[\s\S]*runAutomaticNovelPipelineForAction\('writeCurrentChapter'\)/);
  assert.match(app, /runLegacyNovelEngineChapterCycle\(selectedNovelEngine\)/);
  assert.match(app, /await runNovelWorkflowStage\(engineKey, stageKey\)/);
  assert.match(app, /if \(!isSuccessfulNovelResult\(result\)\)[\s\S]*recommendedStage: stageKey[\s\S]*return null;[\s\S]*saveNovelWorkflowArtifact\(/, 'a failed legacy stage must not advance or mount artifacts');
});

test('serial recovery preserves the chosen engine', () => {
  assert.match(app, /serializeSerialExecution\(serialState\)/);
  assert.match(app, /restoreSerialExecutionSnapshot\(stored\)/);
  assert.match(app, /context:\s*captureSerialExecutionContext\(\)/);
  assert.match(app, /pendingResult:\s*serialState\.pendingResult/);
  assert.match(app, /getWorkflowRuntimeState\(engineKey\)\.recommendedStage = serialState\.stageKey/);
  assert.match(app, /serialState\.stageKey = stageKey[\s\S]*saveSerialState\(\)/);
  assert.match(app, /serialState\.engineKey === 'automatic'[\s\S]*runNovelAction\('serialChapters'\)[\s\S]*runLegacyNovelEngineChapterCycle\(serialState\.engineKey\)/);
  assert.match(
    app,
    /loadSkills\(\)[\s\S]*\.finally\(\(\) => \{[\s\S]*const restoreProjectEpoch = novelProjectSessionEpoch;[\s\S]*restoreAutomaticNovelCreation\(\)[\s\S]*restoreProjectEpoch !== novelProjectSessionEpoch/,
    'serial recovery must wait until installed engines are known and ignore errors after a project switch'
  );
  assert.match(app, /serialState = reconcileSerialExecutionWithPipeline\(serialState, pipeline\)/, 'refresh recovery must synchronize a failed or stopped automatic pipeline into the serial snapshot');
  assert.match(app, /currentNovelPipeline\?\.status === 'completed'[\s\S]*serialState = prepareSerialResultForSave\(serialState, lastRunResult\)/, 'a restored completed chapter must remain available for an explicit save or continue action');
});

test('structure confirmation resumes the selected legacy engine', () => {
  // Confirmation now routes based on the frozen continuation recorded at gate
  // entry, not the current selectedNovelEngine global, so a legacy workflow that
  // triggered the gate is resumed exactly even if the UI engine changed.
  assert.match(app, /confirmNovelStructureAndWrite\([\s\S]*const frozen = novelStructureGateState\.continuation[\s\S]*serialState = resumeSerialExecution\(serialState\)[\s\S]*structureConfirmed: true/, 'confirmation should capture the gate continuation and mark serial as structure-confirmed');
  assert.match(app, /confirmNovelStructureAndWrite\([\s\S]*frozen\?\.kind === 'legacy-stage'[\s\S]*runLegacyNovelEngineChapterCycle\(frozen\.workflowKey[\s\S]*runNovelAction\('writeCurrentChapter'\)/, 'confirmation should route legacy stages back to the originating workflow, not global engine');
});

test('serial execution can stop, retry and resume without resetting the batch', () => {
  assert.match(app, /async function stopSelectedNovelExecution\(/);
  assert.match(app, /stopSerialExecution\(serialState\)/);
  assert.match(app, /resumeSerialExecution\(serialState\)[\s\S]*runSerialChapters\(\)/);
  assert.match(app, /if \(!isSuccessfulNovelResult\(data\)\)[\s\S]*failSerialExecution\(serialState/);
  assert.match(app, /serialState\.status === 'awaiting_structure'/);
  assert.match(app, /serialState = recordSerialStageCompletion\(serialState, \{[\s\S]*stageKey,[\s\S]*nextStage(?::\s*nextStage)?,[\s\S]*result[\s\S]*\}\)/, 'legacy stages must be recorded without reactivating a stopped batch');
  assert.match(app, /if \(!canContinueSerialExecution\(serialState\)\) return null;/, 'legacy execution must stop at the next completed stage boundary');
});

test('retry restores the captured chapter inputs and reports progress immediately', () => {
  assert.match(app, /\['failed', 'stopped'\]\.includes\(serialState\.status\)[\s\S]*applySerialExecutionContext\(serialState\.context\)[\s\S]*resumeSerialExecution\(serialState\)/);
  assert.match(app, /正在恢复第 \$\{serialState\.nextChapter\} 章并重试/);
});

test('automatic single chapter route honors auto save', () => {
  assert.match(app, /selectedNovelEngine === 'automatic'[\s\S]*runAutomaticNovelPipelineForAction\('writeCurrentChapter'\)[\s\S]*handleSingleChapterAutoSave\(result, 'writeCurrentChapter'\)/);
});

test('engine router bridges both workspace columns and stacks on mobile', () => {
  assert.match(css, /\.novelExecutionRouter\{[\s\S]*grid-column:1\/-1/);
  assert.match(css, /\.novelEngineOptions\{[\s\S]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css, /\.novelRunModeOptions/);
  assert.match(css, /#realNovelPipelinePrimaryAction\{[\s\S]*clip-path:none/);
  assert.match(css, /@media \(max-width:720px\)[\s\S]*\.novelEngineOptions\{[\s\S]*grid-template-columns:1fr/);
});

test('automatic engine is presented as the API-safe seven-stage engine', () => {
  assert.match(html, /七阶段创作引擎（API 技能适配）/);
  assert.match(html, /加载精炼技能规则/);
  assert.match(app, /label: '七阶段创作引擎（API 技能适配）'/);
  assert.doesNotMatch(html, /默认固定七阶段引擎|真实小说流水线阶段|真实长篇流水线操作/);
  assert.doesNotMatch(app, /已创建真实小说流水线|尚未创建真实流水线/);
});

test('engine router keeps the primary action concise', () => {
  assert.match(app, /let actionText = isSerial \? '开始连载' : '写单章'/);
  assert.doesNotMatch(app, /`用 \$\{engine\.label\}/);
});
