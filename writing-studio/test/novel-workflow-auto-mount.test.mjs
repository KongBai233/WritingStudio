import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

assert.match(html, /data-workflow-auto-mount="long-novel-writer" data-auto-mount-mode="handoff"/, 'writer engine should expose automatic handoff mode');
assert.match(html, /data-workflow-auto-mount="long-novel-generator" data-auto-mount-mode="manual"/, 'generator engine should expose manual mode');
assert.match(html, /id="novelWorkflowAutoMountState-long-novel-writer" class="novelWorkflowAutoMountState">当前：自动接力/, 'writer engine should display auto-mount status copy');
assert.match(js, /const novelWorkflowAutoMountPresets = \{[\s\S]*manual:[\s\S]*handoff:/m, 'frontend should define auto-mount presets');
assert.match(js, /function getNovelWorkflowAutoMountPlan\(/, 'frontend should define per-stage auto-mount plans');
assert.match(js, /function applyNovelWorkflowAutoMount\(/, 'frontend should apply auto-mount logic after stage completion');
assert.match(js, /if \(mode !== 'handoff'\) return \[\];/, 'manual mode should skip auto-mount actions');
assert.match(js, /setNovelWorkflowAutoMountMode\(workflowKey = '', mode = 'handoff'\)/, 'frontend should support switching auto-mount mode');
assert.match(js, /document\.querySelectorAll\('\[data-workflow-auto-mount\]\[data-auto-mount-mode\]'\)/, 'startup should bind auto-mount mode buttons');
assert.match(js, /const autoMounted = applyNovelWorkflowAutoMount\(workflowKey, stageKey\);/, 'stage completion should trigger auto-handoff');
assert.match(js, /已完成，并已自动接力到 \$\{autoMounted\.map\(/, 'status text should explain automatic handoff results');
assert.match(css, /\.novelWorkflowAutoMountBar\{display:flex;flex-wrap:wrap;gap:10px\}/, 'auto-mount mode controls should use a compact product bar');
assert.match(css, /\.workflowAutoMountMode\.active\{border-color:rgba\(64,255,178,.42\);background:rgba\(64,255,178,.14\);box-shadow:0 0 18px rgba\(64,255,178,.12\)\}/, 'active auto-mount mode should be strongly highlighted');
