import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = [
  readFileSync(new URL('../public/style.css', import.meta.url), 'utf8'),
  readFileSync(new URL('../public/workspace.css', import.meta.url), 'utf8'),
].join('\n');

assert.match(html, /<div class="modelWorkspace">[\s\S]*<aside class="modelManager holoShell modelWorkspaceSidebar">[\s\S]*<div id="modelProfiles" class="modelProfiles">[\s\S]*<details class="modelEditor holoShell modelEditorAdvanced">[\s\S]*<summary class="modelEditorSummary">[\s\S]*API 连接配置[\s\S]*<div class="modelActionBar">/m, 'model access area should keep the API router primary and collapse editor details into advanced config');
assert.match(html, /<button id="saveModelProfile" class="primary">保存 API 配置<\/button>[\s\S]*<button id="useModelProfile">设为主 API<\/button>/m, 'primary actions should prioritize saving API profiles then setting the primary API');
assert.match(css, /\.modelCurrentCard\{[\s\S]*grid-template-columns:minmax\(0,1fr\) auto !important;/, 'model router should expose a compact current model card');
assert.match(css, /\.modelProfilePicker summary\{[\s\S]*justify-content:space-between !important;/, 'model profile picker should collapse switchable profiles behind a summary row');
assert.match(html, /<div class="textGrid composerCore composerBriefGrid">[\s\S]*id="brief"[\s\S]*id="sourceText"[\s\S]*<details class="composerAdvanced composerCore">[\s\S]*创作参数[\s\S]*id="taskType"[\s\S]*id="tone"/m, 'composer should lead with brief/source text and collapse secondary parameters');
assert.match(css, /\.composerBriefGrid\{[\s\S]*grid-template-columns:minmax\(0,1\.08fr\) minmax\(0,\.92fr\) !important;/, 'composer brief grid should receive primary two-column layout');
assert.match(css, /\.composerAdvanced summary\{[\s\S]*justify-content:space-between !important;/, 'composer advanced parameters should use a compact disclosure summary');
assert.match(html, /<section id="projectMemoryPanel" class="panel projectMemoryPanel holoShell ws-project">[\s\S]*<div class="localImport holoShell">[\s\S]*id="localPath"[\s\S]*id="readLocalPath"[\s\S]*id="localImportPreview"/m, 'local import should live on the project memory page without losing controls');
assert.doesNotMatch(html, /localImportDisclosure composerOptional/, 'local import should no longer be hidden inside the create composer');
assert.match(css, /\.projectMemoryPanel,\.graphPanel\{display:grid;gap:16px\}/, 'project memory and graph pages should use focused page layouts');
assert.doesNotMatch(appJs, /create:\s*\{[\s\S]*hideInside:\s*\[[^\]]*'\.localImport'/m, 'create workspace should not hide local import with JS because project memory owns it');
assert.match(html, /<div class="modelEditorHint">建议：先保存一个主 API，再保存 1-2 个备用 API。<\/div>/, 'editor should include explicit primary and fallback API setup hint');
assert.match(html, /id="autoReview" type="hidden" value="true"/, 'workspace actions should keep autoReview hidden state');
assert.match(html, /id="reviewMode" type="hidden" value="deep"/, 'workspace actions should keep reviewMode hidden state');
assert.match(html, /class="reviewModeCards" id="reviewModeCards" role="radiogroup"/, 'workspace actions should expose review mode cards');
assert.match(html, /<section id="composer" class="panel composer ws-create">[\s\S]*<div class="composerRunBar">[\s\S]*id="run"[\s\S]*id="scoreOnly"[\s\S]*id="copyOutput"[\s\S]*id="status"/m, 'composer should own the primary run controls instead of a global sticky bar');
assert.doesNotMatch(html, /<section class="actions glass ws-create/m, 'global sticky actions should not participate in the create workspace');
assert.match(css, /\.composerRunBar\{[\s\S]*grid-template-columns:minmax\(0,1fr\) auto !important;/, 'composer run bar should keep one primary execution row inside task setup');
assert.match(css, /\.composerRunBar\{grid-template-columns:1fr !important;\}/, 'mobile composer run bar should stack its copy above the buttons instead of collapsing the copy to zero width');
assert.match(css, /\.composerRunButtons\{[\s\S]*justify-content:flex-end !important;/, 'secondary run actions should be visually demoted beside the primary button');
assert.match(css, /\.actions\{[\s\S]*position:relative !important;/, 'global actions should no longer stick to the first viewport');
assert.match(html, /<section class="workspace resultWorkbench ws-create ws-serial">[\s\S]*<div class="panel result resultPrimary">[\s\S]*id="output"[\s\S]*<details id="scorePanel" class="panel score scoreDisclosure">[\s\S]*<summary class="scoreSummary">[\s\S]*自动评分[\s\S]*<div id="scoreBox" class="scoreBox empty"[^>]*>/m, 'result area should be shared by creation and serial workflows with scoring collapsed behind diagnostics');
assert.match(css, /\.resultWorkbench\{[\s\S]*grid-template-columns:minmax\(0,1fr\) !important;/, 'result workbench should prioritize one focused writing surface');
assert.match(css, /\.scoreDisclosure:not\(\[open\]\) \.scoreBox\{display:none !important;\}/, 'empty scoring diagnostics should not reserve a full viewport before scoring');
assert.match(css, /\.resultPrimary textarea#output\{[\s\S]*min-height:clamp\(360px,48vh,680px\) !important;/, 'output editor should be large enough for writing without forcing a second blank screen');
assert.match(css, /\.scoreDisclosure\{[\s\S]*min-height:0 !important;/, 'collapsed scoring disclosure should be a compact diagnostic rail');
assert.match(css, /\.modelWorkspace\{display:grid;grid-template-columns:minmax\(300px,.72fr\) minmax\(560px,1.28fr\);gap:16px;align-items:start\}/, 'model workspace should use a two-pane layout');
assert.match(css, /\.modelProfile\.active\{border-color:rgba\(0,245,255,.62\);background:linear-gradient\(135deg,rgba\(0,245,255,.18\),rgba\(139,92,246,.1\)\);box-shadow:0 0 30px rgba\(0,245,255,.18\),inset 0 0 24px rgba\(0,245,255,.07\);transform:translateY\(-1px\)\}/, 'selected model profile should have a clear active highlight');
assert.match(css, /\.modelActionBar\{display:grid;grid-template-columns:auto auto minmax\(0,1fr\);gap:12px;align-items:center;margin-top:16px;padding-top:14px;border-top:1px solid rgba\(155,233,255,.12\)\}/, 'action bar should separate primary actions from status text');
assert.match(css, /\.actionToggle\{display:inline-flex;align-items:center;gap:10px;padding:10px 14px;border:1px solid rgba\(155,233,255,.14\);border-radius:14px;background:rgba\(255,255,255,.03\);color:#d7eefb;font-size:12px;line-height:1.5\}/, 'workspace actions should style the autoReview toggle as a first-class control');
assert.match(css, /\.actionToggle input\{width:16px;height:16px;margin:0;accent-color:var\(--neon-cyan\)\}/, 'autoReview checkbox should use the neon accent and compact sizing');
assert.match(css, /\.reviewModeCards\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\);gap:12px;min-width:min\(720px,100%\)\}/, 'workspace actions should lay out review mode cards in three columns');
assert.match(css, /\.reviewModeCard\.active\{border-color:rgba\(64,255,178,.52\);background:linear-gradient\(135deg,rgba\(64,255,178,.18\),rgba\(0,245,255,.09\),rgba\(139,92,246,.08\)\);box-shadow:0 0 24px rgba\(64,255,178,.14\),inset 0 0 18px rgba\(64,255,178,.06\);transform:translateY\(-1px\)\}/, 'active review mode card should receive a strong highlight');
