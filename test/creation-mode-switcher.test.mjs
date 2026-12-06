import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

test('creation and serial workspaces share one creation mode switcher', () => {
  const modeSwitcher = html.match(/<div class="creationModeSwitcher"[\s\S]*?<\/div>/)?.[0] || '';
  assert.match(modeSwitcher, /role="group" aria-label="创作模式"/);
  assert.match(modeSwitcher, /data-workspace-tab="create"[\s\S]*单次创作/);
  assert.match(modeSwitcher, /data-workspace-tab="serial"[\s\S]*长篇连载/);
  assert.equal((modeSwitcher.match(/data-workspace-tab=/g) || []).length, 2);
  assert.doesNotMatch(html, /共用模型、技能与输出/, 'mode switcher should stay concise instead of explaining shared internals');
  assert.match(app, /document\.querySelectorAll\('\[data-workspace-tab\]'\)/, 'shared workspace binding should own both creation modes');
});

test('secondary workspace navigation no longer duplicates creation modes', () => {
  const workspaceNav = html.match(/<nav class="workspaceTabs"[\s\S]*?<\/nav>/)?.[0] || '';
  assert.doesNotMatch(workspaceNav, /data-workspace-tab="(?:create|serial)"/);
  for (const workspace of ['project', 'graph', 'history', 'settings']) {
    assert.match(workspaceNav, new RegExp(`data-workspace-tab="${workspace}"`));
  }
});

test('creation mode switcher has compact responsive styling', () => {
  assert.match(css, /\.creationModeSwitcher\{/);
  assert.match(css, /\.creationModeOption\.active\{/);
  assert.match(css, /@media \(max-width:720px\)[\s\S]*\.creationModeSwitcher\{/);
});
