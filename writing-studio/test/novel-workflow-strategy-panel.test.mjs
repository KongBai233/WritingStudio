import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

assert.match(html, /id="novelWorkflowStrategyPanel-long-novel-writer"/, 'writer engine should expose per-stage strategy panel');
assert.match(html, /id="novelWorkflowStrategyPanel-long-novel-generator"/, 'generator engine should expose per-stage strategy panel');
assert.match(html, /id="novelWorkflowStrategyTemplates-long-novel-writer"/, 'writer engine should expose reusable strategy templates');
assert.match(html, /id="novelWorkflowStrategyTemplates-long-novel-generator"/, 'generator engine should expose reusable strategy templates');
assert.match(html, /接力与策略/, 'strategy area should be promoted to a dedicated workflow section');
assert.match(html, /每阶段自动接力策略/, 'strategy panel should be clearly labeled as a product control');
assert.match(html, /策略模板/, 'template area should be clearly labeled as a reusable product control');
assert.match(js, /const novelWorkflowStageStrategyPresets = \{[\s\S]*default:[\s\S]*source:[\s\S]*brief:[\s\S]*off:/m, 'frontend should define per-stage handoff strategy presets');
assert.match(js, /function getDefaultNovelWorkflowAutoMountPlan\(/, 'frontend should preserve a dedicated default auto-mount plan');
assert.match(js, /function getNovelWorkflowAutoMountPlan\(workflowKey = '', stageKey = ''\)/, 'frontend should resolve effective auto-mount plan per workflow and stage');
assert.match(js, /state\.stageStrategyOverrides\?\.\[stageKey\] \|\| 'default'/, 'runtime state should support per-stage strategy overrides');
assert.match(js, /function renderNovelWorkflowStrategyPanel\(/, 'frontend should render a visible strategy panel');
assert.match(js, /function setNovelWorkflowStageStrategy\(/, 'frontend should allow updating per-stage strategy');
assert.match(js, /data-workflow-stage-strategy/, 'strategy buttons should carry workflow routing metadata');
assert.match(js, /renderNovelWorkflowStrategyPanel\(workflowKey\);/, 'workflow state refresh should re-render strategy panel');
assert.match(js, /document\.querySelectorAll\('\[id\^="novelWorkflowStrategyPanel-"\]'\)/, 'startup should bind strategy panel click handling');
assert.match(css, /\.novelWorkflowStrategyGrid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\);gap:12px\}/, 'strategy area should split templates and per-stage overrides into two columns');
assert.match(css, /\.novelWorkflowStrategyBlock\{display:grid;gap:10px\}/, 'strategy area should have a dedicated product block layout');
assert.match(css, /\.workflowStrategyRow\{display:grid;gap:10px;padding:12px/, 'each stage strategy row should render as a product card');
assert.match(css, /\.workflowStrategyOption\.active\{border-color:rgba\(64,255,178,.4\);background:rgba\(64,255,178,.14\);box-shadow:0 0 18px rgba\(64,255,178,.12\)\}/, 'active stage strategy should be strongly highlighted');
