import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const serialCss = readFileSync(new URL('../public/serial-polish.css', import.meta.url), 'utf8');
const runStageSource = js.slice(
  js.indexOf('async function runNovelWorkflowStage'),
  js.indexOf('function bindNovelWorkflowStageButtons')
);

assert.match(html, /id="novelWorkflowProgress-long-novel-writer">待开始</, 'writer engine should expose progress copy');
assert.match(html, /id="novelWorkflowCheckpoint-long-novel-writer">等待执行后生成阶段里程碑</, 'writer engine should expose checkpoint copy');
assert.match(html, /data-novel-workflow-timeline="long-novel-writer"[\s\S]*data-stage-chip="init"[\s\S]*data-stage-chip="architecture"[\s\S]*data-stage-chip="chapter"[\s\S]*data-stage-chip="maintenance"/m, 'writer engine should expose a stage timeline');
assert.match(html, /class="serialWorkflowSidebar"[\s\S]*章节控制台[\s\S]*当前章节[\s\S]*章节目标[\s\S]*章节字数/m, 'chapter controls should live inside the dedicated sidebar execution panel');
assert.match(html, /id="novelWorkflowRecommendation-long-novel-generator" class="novelWorkflowRecommendation">推荐下一步：创意发酵/, 'generator engine should expose recommended next step copy');
assert.match(js, /const novelWorkflowRuntimeState = \{\};/, 'frontend should keep workflow runtime state');
assert.match(js, /function getWorkflowRuntimeState\(/, 'frontend should centralize workflow runtime state access');
assert.match(js, /function updateNovelWorkflowTimeline\(/, 'frontend should refresh workflow progress UI');
assert.match(js, /chip\.classList\.toggle\('active', isActive\);/, 'timeline chips should mark active state');
assert.match(js, /chip\.classList\.toggle\('done', isDone\);/, 'timeline chips should mark completed state');
assert.match(js, /chip\.classList\.toggle\('next', isNext\);/, 'timeline chips should mark recommended next state');
assert.match(runStageSource, /setNovelWorkflowState\(workflowKey, \{[\s\S]*activeStage: stageKey,[\s\S]*recommendedStage: stageKey,[\s\S]*\}\);/m, 'running a stage should keep the current stage active until it succeeds');
assert.match(runStageSource, /setNovelWorkflowState\(workflowKey, \{[\s\S]*lastCompletedStage: stageKey,[\s\S]*recommendedStage: nextStage \|\| stageKey,[\s\S]*\}\);/m, 'after execution workflow state should advance to the next recommendation');
assert.match(css, /\.novelWorkflowRuntime\{display:grid;gap:10px;padding:12px 14px;border:1px solid rgba\(155,233,255,.12\);border-radius:16px;background:rgba\(1,10,23,.42\)\}/, 'workflow cards should expose a dedicated runtime panel');
assert.match(serialCss, /\.serialExecutionPanel \.novelMeta\{\r?\n  grid-template-columns:1fr;/, 'chapter meta controls should be stacked inside the sidebar execution panel');
assert.match(css, /\.stageChip\.active\{border-color:rgba\(0,245,255,.34\);background:rgba\(0,245,255,.13\);color:#ebfdff;box-shadow:0 0 18px rgba\(0,245,255,.12\)\}/, 'timeline chips should have a strong active style');
assert.match(css, /\.stageChip\.next\{border-color:rgba\(255,207,102,.28\);background:rgba\(255,207,102,.12\);color:#fff0c8\}/, 'timeline chips should highlight the next recommended stage');
