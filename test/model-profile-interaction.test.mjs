import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const appJs = fs.readFileSync(path.resolve('public/app.js'), 'utf8');
const html = fs.readFileSync(path.resolve('public/index.html'), 'utf8');
const css = fs.readFileSync(path.resolve('public/style.css'), 'utf8');

test('model profile list uses delegated click binding', () => {
  assert.match(appJs, /function bindModelProfileList\(\) \{/);
  assert.match(appJs, /modelProfiles'\)\.addEventListener\('click', \(event\) => \{/);
  assert.match(appJs, /const btn = event\.target\.closest\('\[data-profile-id\]'\)/);
  assert.match(appJs, /editModelProfile\(btn\.dataset\.profileId \|\| ''\);/);
});

test('model profile buttons expose selected state for CSS and accessibility', () => {
  assert.match(appJs, /aria-pressed="\$\{isSelected \? 'true' : 'false'\}"/);
});

test('model profile editor state exposes primary and fallback API markers', () => {
  assert.match(appJs, /<em>\$\{isCurrent \? '主 API' : `备用 \$\{index\}`\}<\/em>/);
  assert.match(appJs, /class="modelProfileMoveGroup"/);
  assert.match(appJs, /data-profile-move="up"/);
  assert.match(appJs, /data-profile-move="down"/);
  assert.match(appJs, /\$\('useModelProfile'\)\.disabled = !selectedProfileId \|\| selectedProfileId === currentModelProfileId;/);
  assert.match(appJs, /\$\('deleteModelProfile'\)\.disabled = !selectedProfileId;/);
  assert.match(appJs, /\$\('modelEditorTitle'\)\) \$\('modelEditorTitle'\)\.textContent = creatingModelProfile \? '正在新增 API' : \(selected \? `正在编辑：\$\{selected\.name\}` : '当前配置表单'\);/);
});

test('model profile editor can start a new API profile from a button', () => {
  assert.match(appJs, /function addModelProfile\(\) \{/);
  assert.match(appJs, /\$\('addModelProfile'\)\.onclick = addModelProfile;/);
});

test('each saved API exposes an isolated keyboard-accessible delete action', () => {
  assert.match(appJs, /class="modelProfileRow"/);
  assert.match(appJs, /<button type="button" class="modelProfileDelete" data-profile-delete="\$\{escapeHtml\(p\.id\)\}" aria-label="删除 API 配置：\$\{escapeHtml\(p\.name \|\| '未命名 API'\)\}" title="删除此 API 配置">×<\/button>/);
  const clickBinding = appJs.match(/\$\('modelProfiles'\)\.addEventListener\('click', \(event\) => \{[\s\S]*?\n  \}\);/)?.[0] || '';
  assert.match(clickBinding, /const remove = event\.target\.closest\('\[data-profile-delete\]'\);/);
  assert.match(clickBinding, /deleteModelProfile\(remove\.dataset\.profileDelete \|\| ''\);/);
  assert.ok(clickBinding.indexOf('[data-profile-delete]') < clickBinding.indexOf('[data-profile-id]'), 'delete should be handled before profile selection');
  assert.match(css, /\.modelProfileRow\{[^}]*grid-template-columns:minmax\(0,1fr\) 34px/);
  assert.match(css, /\.modelProfileDelete\{[^}]*width:34px;[^}]*height:34px/);
});

test('saved API delete actions are reachable without first expanding the API pool', () => {
  assert.match(appJs, /<details class="modelProfilePicker" open>/);
});

test('direct API deletion identifies the target and clears a deleted selection', () => {
  const deleteBody = appJs.match(/function deleteModelProfile\(profileId = selectedProfileId\) \{[\s\S]*?\n\}/)?.[0] || '';
  const confirmBody = appJs.match(/async function confirmModelProfileDeletion\(\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(deleteBody, /const profile = modelProfiles\.find\(p => p\.id === profileId\);/);
  assert.match(deleteBody, /modelProfiles\.length === 1/);
  assert.match(deleteBody, /profileId === currentModelProfileId/);
  assert.doesNotMatch(deleteBody, /\b(?:window\.)?confirm\(/);
  assert.match(deleteBody, /pendingModelProfileDeleteId = profileId;/);
  assert.match(deleteBody, /dialog\.showModal\(\);/);
  assert.match(confirmBody, /if \(profileId === selectedProfileId\) selectedProfileId = '';/);
  assert.match(confirmBody, /profileId: profileId/);
  assert.match(confirmBody, /if \(deletingModelProfileId\) return;/);
  assert.match(confirmBody, /profileId === \(selectedProfileId \|\| currentModelProfileId\)/);
  assert.ok(
    confirmBody.indexOf('const shouldLoadCurrent') > confirmBody.indexOf("await api('/api/config'"),
    'the live editor state should be checked after the delete response returns'
  );
  assert.match(confirmBody, /finally \{\s*deletingModelProfileId = '';\s*\}/);
});

test('API deletion uses an in-page confirmation dialog without blocking the browser', () => {
  assert.match(html, /<dialog id="modelProfileDeleteDialog"[^>]*aria-labelledby="modelProfileDeleteTitle"[^>]*aria-describedby="modelProfileDeleteMessage"/);
  for (const id of ['modelProfileDeleteTitle', 'modelProfileDeleteMessage', 'cancelModelProfileDelete', 'confirmModelProfileDelete']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(appJs, /\$\('cancelModelProfileDelete'\)\.onclick = closeModelProfileDeleteDialog;/);
  assert.match(appJs, /\$\('confirmModelProfileDelete'\)\.onclick = confirmModelProfileDeletion;/);
  assert.match(appJs, /\$\('deleteModelProfile'\)\.onclick = \(\) => deleteModelProfile\(\);/);
  assert.match(css, /\.confirmDialog::backdrop\{/);
});

test('model profile editor can test the current API connection', () => {
  assert.match(appJs, /function testModelProfile\(\) \{/);
  assert.match(appJs, /api\('\/api\/test-api'/);
  assert.match(appJs, /返回：Success/);
  assert.doesNotMatch(appJs, /result\?\.output \? `，返回：\$\{result\.output\}` : ''/);
  assert.match(appJs, /\$\('testModelProfile'\)\.onclick = testModelProfile;/);
});

test('model profile delegated binding is initialized during startup', () => {
  assert.match(appJs, /initSkillsPanelToggle\(\);\s*bindModelProfileList\(\);\s*initGraphTabs\(\);/s);
});

test('skill cards render status metadata beyond the skill name', () => {
  assert.match(appJs, /skillStatus/);
  assert.match(appJs, /skillPath/);
  assert.match(appJs, /s\.status/);
  assert.match(appJs, /s\.path/);
});
