import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const closeCustomSelectsSource = app.slice(app.indexOf('function closeCustomSelects'), app.indexOf('function syncCustomSelect'));

assert.doesNotMatch(css, /\[truncated\]/, 'stylesheet should not contain truncated source that stops later rules from parsing');
assert.match(css, /select,select option,select optgroup\{color:#dff7ff;background:#08101e\}/, 'select dropdown options should use the same dark surface as the workspace');
assert.match(css, /select\{[\s\S]*-webkit-appearance:menulist;[\s\S]*color:var\(--text\)!important;[\s\S]*color-scheme:dark;[\s\S]*border:1px solid rgba\(0,245,255,.22\)!important;[\s\S]*transition:border-color \.18s ease,box-shadow \.18s ease,background \.18s ease;[\s\S]*\}/, 'closed select should keep dark themed control styling and native dropdown behavior');
assert.match(css, /select:focus,select:focus-visible\{[\s\S]*border-color:rgba\(64,255,178,.55\)!important;[\s\S]*box-shadow:0 0 0 3px rgba\(64,255,178,.12\),0 0 24px rgba\(0,245,255,.12\);[\s\S]*\}/, 'focused select should show a readable high-contrast focus ring');
assert.match(css, /select option:checked,select option:hover\{color:#eaffff;background:#0c4751\}/, 'selected and hovered options should use a restrained dark-cyan highlight');
assert.match(css, /input,textarea,select\{[\s\S]*border-radius:12px;[\s\S]*padding:9px 11px;[\s\S]*\}/, 'form controls should share a consistent density');
assert.match(app, /function initCustomSelects\(\)/, 'app should replace native select popups with application-owned menus');
assert.match(app, /select\.classList\.add\('customSelectNative'\)/, 'native select should be hidden once its accessible custom control is ready');
assert.match(app, /select\.dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/, 'custom option choices should preserve existing select change handlers');
assert.match(closeCustomSelectsSource, /menu\.hidden = true/, 'closing a custom select should actually hide its menu');
assert.match(app, /control\.classList\.toggle\('opensUp', opensUp\)/, 'custom select should open upward when the viewport has more room above');
assert.match(app, /function moveCustomSelectFocus[\s\S]*scrollIntoView\(\{ block: 'nearest' \}\)/, 'arrow-key navigation should keep the focused option in view');
assert.match(app, /function customSelectAccessibleLabel\(select\)/, 'custom selects should derive a stable field name before hiding the native control');
assert.match(app, /trigger\.setAttribute\('aria-label', `\$\{label\}：\$\{selectedText\}`\)/, 'the custom trigger accessible name should include both the field and selected value');
assert.match(app, /function setCustomSelectLayerState[\s\S]*customSelectLayerOpen/, 'custom select should temporarily release clipping ancestors while open');
assert.match(css, /\.customSelectMenu\{[\s\S]*background:#08101e/, 'custom select menu should use a dark workspace surface');
assert.match(css, /\.customSelect\.opensUp \.customSelectMenu\{top:auto;bottom:calc\(100% \+ 6px\)\}/, 'upward-opening menus should anchor above their trigger');
assert.match(css, /\.composerAdvanced\.customSelectLayerOpen,\.panel\.customSelectLayerOpen\{overflow:visible!important\}/, 'open custom menus should not be clipped by advanced or panel containers');
assert.match(css, /\.composerAdvanced\.customSelectLayerOpen\{z-index:120\}/, 'open custom menu layer should render above the following action panel');
assert.match(css, /\.customSelectOption\.active\{[\s\S]*background:#0c4751/, 'current custom select option should have a clear dark-cyan state');
