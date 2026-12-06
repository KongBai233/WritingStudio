import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

assert.match(html, /id="novelWorkflowArtifacts-long-novel-writer" class="novelWorkflowArtifacts"/, 'writer engine should expose an artifact mount area');
assert.match(html, /id="novelWorkflowArtifacts-long-novel-generator" class="novelWorkflowArtifacts"/, 'generator engine should expose an artifact mount area');
assert.match(html, /接力与策略/, 'workflow cards should explain how artifacts feed downstream strategy and context handoff');
assert.match(js, /function saveNovelWorkflowArtifact\(/, 'frontend should persist workflow outputs as reusable artifacts');
assert.match(js, /state\.artifacts = \{[\s\S]*\[stageKey\]: \{/m, 'workflow state should keep artifacts by stage');
assert.match(js, /function renderNovelWorkflowArtifactPanel\(/, 'frontend should render workflow artifacts');
assert.match(js, /data-artifact-workflow=\"\$\{escapeHtml\(workflowKey\)\}\"/, 'artifact cards should expose reuse buttons');
assert.match(js, /function applyNovelWorkflowArtifact\(/, 'frontend should support reusing an artifact into editor fields');
assert.match(js, /field\.value = mode === 'replace'[\s\S]*filter\(Boolean\)\.join\('\\n\\n'\)/m, 'artifact application should support replace and append modes');
assert.match(js, /bindNovelWorkflowArtifactButtons\(\);/, 'artifact buttons should be bound during startup');
assert.match(css, /\.novelWorkflowArtifactsBlock\{display:grid;gap:12px;padding:16px;border:1px solid rgba\(155,233,255,.12\);border-radius:18px;background:linear-gradient\(180deg,rgba\(1,10,23,.42\),rgba\(255,255,255,.02\)\)\}/, 'artifact block should have a dedicated product panel');
assert.match(css, /\.novelArtifactCard\{display:grid;gap:10px;padding:12px 14px;border:1px solid rgba\(155,233,255,.12\);border-radius:16px;background:rgba\(255,255,255,.025\)\}/, 'artifact cards should be visually distinct');
