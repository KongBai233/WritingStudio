import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

assert.match(html, /id="novelWorkflowHandoffLog-long-novel-writer" class="novelWorkflowHandoffLog"/, 'writer workflow should expose a visible handoff log mount');
assert.match(html, /id="novelWorkflowHandoffLog-long-novel-generator" class="novelWorkflowHandoffLog"/, 'generator workflow should expose a visible handoff log mount');
assert.match(html, /撤销入口/, 'handoff log empty state should explain undo affordance');
assert.match(js, /function renderNovelWorkflowHandoffLog\(/, 'frontend should render visible handoff logs');
assert.match(js, /function undoNovelWorkflowAutoMount\(/, 'frontend should support undoing the latest auto handoff');
assert.match(js, /applied\.push\(\{ target: item\.target, mode: item\.mode, before, after \}\);/, 'auto handoff should capture before\/after field state');
assert.match(js, /lastAutoMountRecord: autoMountRecord/, 'workflow state should store the latest auto handoff record');
assert.match(js, /renderNovelWorkflowHandoffLog\(workflowKey\);/, 'workflow state refresh should re-render handoff log');
assert.match(js, /data-workflow-undo-auto-mount/, 'handoff log should render an explicit undo trigger');
assert.match(js, /field\.value = item\.before \|\| '';/, 'undo should restore previous field values');
assert.match(js, /autoMounted\.map\(item => item\.target\)/, 'status text should report which fields were auto-mounted');
assert.match(css, /\.novelWorkflowHandoffLog\{display:grid;gap:10px;padding:12px/, 'handoff log should have dedicated product styling');
assert.match(css, /\.novelWorkflowHandoffDiff\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\);gap:10px\}/, 'handoff preview should compare before and after state side-by-side');
