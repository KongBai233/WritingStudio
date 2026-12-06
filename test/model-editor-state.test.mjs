import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

assert.match(html, /id="modelEditorTitle"/, 'model editor should expose a dynamic title target');
assert.match(html, /id="modelEditorMeta"/, 'model editor should expose a dynamic meta target');
assert.match(html, /id="engine" type="hidden" value="api"/, 'model editor should force API-only engine mode');
assert.match(html, /仅接入 OpenAI 兼容 API/, 'model editor should explain API-only routing');
assert.match(css, /\.modelActionBar button:disabled\{opacity:\.4;filter:saturate\(\.65\);box-shadow:none\}/, 'disabled action buttons should be visibly disabled');
assert.match(appJs, /\$\('useModelProfile'\)\.disabled = !selectedProfileId \|\| selectedProfileId === currentModelProfileId;/, 'set-current button should disable when nothing is selected or already current');
assert.match(appJs, /\$\('deleteModelProfile'\)\.disabled = !selectedProfileId;/, 'delete button should only disable when nothing is selected');
assert.doesNotMatch(appJs, /已载入默认模型（只读）/, 'API-only editor should not expose a locked Hermes default state');

assert.match(html, /<div class="modelManagerActions">[\s\S]*?id="addModelProfile"[^>]*>新增 API<\/button>/, 'new API should be a standalone manager action');
assert.match(appJs, /let creatingModelProfile = false;/, 'model editor should track create mode explicitly');

const profileFromFormBody = appJs.match(/function currentProfileFromForm\(\) \{[\s\S]*?\n\}/)?.[0] || '';
assert.match(profileFromFormBody, /id: creatingModelProfile \? undefined : \(selectedProfileId \|\| currentModelProfileId \|\| undefined\)/, 'new API requests must not inherit an existing profile id');

const addProfileBody = appJs.match(/function addModelProfile\(\) \{[\s\S]*?\n\}/)?.[0] || '';
assert.match(addProfileBody, /creatingModelProfile = true;/, 'new API action should enter create mode');
assert.match(addProfileBody, /selectedProfileId = '';/, 'new API action should clear the edited profile id');

const editProfileBody = appJs.match(/function editModelProfile\(id\) \{[\s\S]*?\n\}/)?.[0] || '';
assert.match(editProfileBody, /creatingModelProfile = false;/, 'selecting an API should leave create mode');

const saveProfileBody = appJs.match(/async function saveModelProfile\(\) \{[\s\S]*?\n\}/)?.[0] || '';
assert.match(saveProfileBody, /creatingModelProfile = false;/, 'a successful save should leave create mode');
