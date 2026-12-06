import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { ensureNovelProjectOwner } from '../lib.mjs';
import {
  assertValidVaultPath,
  ensureObsidianVault,
  normalizeObsidianConfigFields,
  obsidianStatus,
  resolveObsidianConfig,
  resolveProjectNamespace,
  syncChapterToObsidian,
  syncMemoryToObsidian,
  syncProjectToObsidian,
  syncScoreToObsidian,
  syncSettingToObsidian,
  toFrontmatter
} from '../obsidian-sync.mjs';

const WORKSPACE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TEST_TEMP_DIRECTORY = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'Temp')
  : tmpdir();

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(error => (error ? reject(error) : resolve(address.port)));
    });
  });
}

async function waitForServer(baseUrl, child, readLogs) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`test server exited early: ${readLogs()}`);
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`test server did not start: ${readLogs()}`);
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill();
  await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2000))]);
}

async function requestJson(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: options.method || 'GET',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  return { status: response.status, body: await response.json() };
}

test('resolveObsidianConfig prioritizes config over env and rejects filesystem roots', () => {
  const prevEnv = process.env.WRITING_STUDIO_OBSIDIAN_VAULT;
  const fsRoot = parse(WORKSPACE_ROOT).root;
  try {
    process.env.WRITING_STUDIO_OBSIDIAN_VAULT = join(TEST_TEMP_DIRECTORY, 'env-vault');
    const fromEnv = resolveObsidianConfig({});
    assert.equal(fromEnv.source, 'env');
    assert.equal(fromEnv.enabled, true);
    assert.equal(fromEnv.configured, true);

    const fromConfig = resolveObsidianConfig({
      obsidianVault: `"${join(TEST_TEMP_DIRECTORY, 'cfg-vault')}"`,
      obsidianSyncEnabled: true
    });
    assert.equal(fromConfig.source, 'config');
    assert.match(fromConfig.vault, /cfg-vault$/);
    assert.equal(fromConfig.enabled, true);

    const disabled = resolveObsidianConfig({
      obsidianVault: join(TEST_TEMP_DIRECTORY, 'cfg-vault'),
      obsidianSyncEnabled: false
    });
    assert.equal(disabled.configured, true);
    assert.equal(disabled.enabled, false);
    assert.equal(disabled.obsidianSyncEnabled, false);

    assert.throws(() => assertValidVaultPath(''), err => err.statusCode === 400);
    assert.throws(() => assertValidVaultPath(fsRoot), err => err.statusCode === 400);
    assert.throws(() => assertValidVaultPath('bad\0path'), err => err.statusCode === 400);

    const normalized = normalizeObsidianConfigFields({ obsidianVault: '  "D:/Vault"  ', obsidianSyncEnabled: false });
    assert.equal(normalized.obsidianVault, 'D:/Vault');
    assert.equal(normalized.obsidianSyncEnabled, false);
  } finally {
    if (prevEnv === undefined) delete process.env.WRITING_STUDIO_OBSIDIAN_VAULT;
    else process.env.WRITING_STUDIO_OBSIDIAN_VAULT = prevEnv;
  }
});

test('ensureObsidianVault creates .obsidian structure and obsidianStatus reports readiness without creating directories', () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-obsidian-status-'));
  const vault = join(root, 'MyVault');
  try {
    const before = obsidianStatus({ obsidianVault: vault, obsidianSyncEnabled: true });
    assert.equal(before.configured, true);
    assert.equal(before.exists, false);
    assert.equal(before.isVault, false);
    assert.equal(before.writable, false);
    assert.equal(existsSync(vault), false);

    const ensured = ensureObsidianVault(vault);
    assert.equal(ensured, vault);
    assert.equal(existsSync(join(vault, '.obsidian', 'app.json')), true);
    assert.equal(existsSync(join(vault, 'WritingStudio')), true);

    const after = obsidianStatus({ obsidianVault: vault, obsidianSyncEnabled: true });
    assert.equal(after.enabled, true);
    assert.equal(after.exists, true);
    assert.equal(after.isVault, true);
    assert.equal(after.writable, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Obsidian sync isolates different novel projects into separate namespaces while preserving standalone fallback', () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-obsidian-isolation-'));
  const vault = ensureObsidianVault(join(root, 'Vault'));
  const projectA = join(root, '旧站寄存单');
  const projectB = join(root, '星海纪元');
  const config = { obsidianVault: vault, obsidianSyncEnabled: true };

  try {
    const chA = syncChapterToObsidian(config, {
      chapterNumber: '1',
      title: '第一章 雾夜交接',
      projectPath: projectA,
      content: '项目A的正文内容'
    });
    const chB = syncChapterToObsidian(config, {
      chapterNumber: '1',
      title: '第一章 雾夜交接',
      projectPath: projectB,
      content: '项目B的正文内容'
    });
    assert.equal(chA.synced, true);
    assert.equal(chB.synced, true);
    assert.equal(chA.projectNamespace, '旧站寄存单');
    assert.equal(chB.projectNamespace, '星海纪元');
    assert.notEqual(chA.filePath, chB.filePath);
    assert.match(readFileSync(chA.filePath, 'utf8'), /项目A的正文内容/);
    assert.match(readFileSync(chB.filePath, 'utf8'), /项目B的正文内容/);

    const memA = syncMemoryToObsidian(config, { chapterNumber: '1', projectPath: projectA, content: 'A沉淀' });
    const memB = syncMemoryToObsidian(config, { chapterNumber: '1', projectPath: projectB, content: 'B沉淀' });
    assert.notEqual(memA.filePath, memB.filePath);
    assert.match(readFileSync(memA.filePath, 'utf8'), /A沉淀/);
    assert.match(readFileSync(memB.filePath, 'utf8'), /B沉淀/);

    const scoreA = syncScoreToObsidian(config, { chapterNumber: '1', projectPath: projectA, total: 88, content: 'A评分' });
    const scoreB = syncScoreToObsidian(config, { chapterNumber: '1', projectPath: projectB, total: 92, content: 'B评分' });
    assert.notEqual(scoreA.filePath, scoreB.filePath);

    const setA = syncSettingToObsidian(config, { name: '世界观', projectPath: projectA, content: 'A设定' });
    const setB = syncSettingToObsidian(config, { name: '世界观', projectPath: projectB, content: 'B设定' });
    assert.notEqual(setA.filePath, setB.filePath);

    const standalone = syncChapterToObsidian(config, {
      chapterNumber: '2',
      title: '独立文章',
      content: '无项目正文'
    });
    assert.equal(standalone.synced, true);
    assert.equal(standalone.projectNamespace, '');
    assert.equal(standalone.relPath, join('WritingStudio', '正文', '第002章-独立文章.md'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('toFrontmatter safely escapes YAML special characters and reserved scalars', () => {
  const fm = toFrontmatter({
    title: '第一卷: 暗影 #01 [终章]',
    chapter: '001',
    genre: 'true',
    project: '星海 "新纪元"\n第二部',
    total: 91,
    tags: ['a: b', 'normal']
  });
  assert.match(fm, /^---\n/);
  assert.match(fm, /title: "第一卷: 暗影 #01 \[终章\]"/);
  assert.match(fm, /chapter: "001"/);
  assert.match(fm, /genre: "true"/);
  assert.match(fm, /project: "星海 \\"新纪元\\" 第二部"/);
  assert.match(fm, /total: 91/);
  assert.match(fm, /  - "a: b"/);
  assert.match(fm, /  - normal/);
});

test('Obsidian sync blocks traversal names and symlink/junction escapes in both project and vault', () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-obsidian-security-'));
  const vault = ensureObsidianVault(join(root, 'Vault'));
  const outside = join(root, 'Outside');
  const project = join(root, '安全测试项目');
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, 'secret.md'), 'SECRET_OUTSIDE_DATA', 'utf8');
  mkdirSync(join(project, '正文'), { recursive: true });
  mkdirSync(join(project, '设定'), { recursive: true });
  writeFileSync(join(project, '正文', '第001章.md'), '合法章节正文', 'utf8');
  const config = { obsidianVault: vault, obsidianSyncEnabled: true };

  try {
    assert.equal(resolveProjectNamespace({ projectName: '..' }), '');
    const safeSetting = syncSettingToObsidian(config, {
      name: '../../evil',
      projectName: '../escape',
      content: 'safe'
    });
    assert.equal(safeSetting.synced, true);
    assert.equal(safeSetting.filePath.startsWith(join(vault, 'WritingStudio')), true);
    assert.equal(existsSync(join(root, 'evil.md')), false);

    // Link a directory inside project/设定 pointing to Outside (junction works without admin on Windows)
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    symlinkSync(outside, join(project, '设定', 'linked-outside'), linkType);

    const projectResult = syncProjectToObsidian(config, project);
    assert.equal(projectResult.synced, true);
    assert.equal(projectResult.projectNamespace, '安全测试项目');
    assert.equal(projectResult.count, 1);
    assert.equal(projectResult.skipped.length >= 1, true);
    assert.equal(
      existsSync(join(vault, 'WritingStudio', '安全测试项目', '设定', 'linked-outside', 'secret.md')),
      false
    );

    // Link a directory inside Vault pointing outside Vault and verify write is rejected
    const vaultEscapeParent = join(vault, 'WritingStudio', '逃逸项目');
    mkdirSync(vaultEscapeParent, { recursive: true });
    symlinkSync(outside, join(vaultEscapeParent, '正文'), linkType);
    assert.throws(
      () => syncChapterToObsidian(config, { chapterNumber: '1', title: '越界', projectName: '逃逸项目', content: 'x' }),
      /越过允许的根目录/
    );
    assert.equal(existsSync(join(outside, '第001章-越界.md')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Obsidian HTTP routes preserve model profiles, validate kind/vault, and isolate synced project files', async () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-obsidian-api-'));
  const home = join(root, 'home');
  const vault = join(root, 'StudioVault');
  const project = join(root, '烟雨孤舟');
  mkdirSync(home, { recursive: true });
  mkdirSync(join(project, '正文'), { recursive: true });
  mkdirSync(join(project, '设定'), { recursive: true });
  writeFileSync(join(project, '正文', '第001章.md'), '烟雨正文', 'utf8');
  writeFileSync(join(project, '设定', '文风.md'), '克制白描', 'utf8');
  const owner = ensureNovelProjectOwner(project);

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let logs = '';
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: WORKSPACE_ROOT,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      WRITING_STUDIO_PORT: String(port),
      WRITING_STUDIO_OBSIDIAN_VAULT: ''
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', chunk => { logs += chunk.toString(); });
  child.stderr.on('data', chunk => { logs += chunk.toString(); });

  try {
    await waitForServer(baseUrl, child, () => logs);

    // 1. Save a model profile first so we verify updateObsidian never wipes it
    const savedProfile = await requestJson(baseUrl, '/api/config', {
      method: 'POST',
      body: {
        action: 'upsertProfile',
        profile: {
          name: '主测试 API',
          provider: 'openai',
          model: 'gpt-test',
          baseUrl: 'https://api.example.test/v1',
          apiKey: 'sk-test-secret-key'
        }
      }
    });
    assert.equal(savedProfile.status, 200);
    assert.equal(savedProfile.body.config.modelProfiles.length, 1);

    // 2. Initial status is unconfigured
    const initialStatus = await requestJson(baseUrl, '/api/obsidian/status');
    assert.equal(initialStatus.status, 200);
    assert.equal(initialStatus.body.obsidian.configured, false);

    // 3. POST /api/obsidian/status probes unsaved path without creating directory
    const probeStatus = await requestJson(baseUrl, '/api/obsidian/status', {
      method: 'POST',
      body: { obsidianVault: vault, obsidianSyncEnabled: true }
    });
    assert.equal(probeStatus.status, 200);
    assert.equal(probeStatus.body.obsidian.configured, true);
    assert.equal(probeStatus.body.obsidian.exists, false);
    assert.equal(existsSync(vault), false);

    // 4. Reject filesystem root on ensure and updateObsidian
    const fsRoot = parse(WORKSPACE_ROOT).root;
    const badEnsure = await requestJson(baseUrl, '/api/obsidian/ensure', {
      method: 'POST',
      body: { vault: fsRoot }
    });
    assert.equal(badEnsure.status, 400);

    // 5. Ensure vault and persist to config
    const ensured = await requestJson(baseUrl, '/api/obsidian/ensure', {
      method: 'POST',
      body: { vault, obsidianSyncEnabled: true, saveToConfig: true }
    });
    assert.equal(ensured.status, 200);
    assert.equal(ensured.body.obsidian.exists, true);
    assert.equal(ensured.body.obsidian.isVault, true);
    assert.equal(ensured.body.obsidian.writable, true);
    assert.equal(ensured.body.config.modelProfiles.length, 1);
    assert.equal(ensured.body.config.apiKey, '********');

    // 6. Toggle updateObsidian and verify modelProfiles stay intact
    const toggledOff = await requestJson(baseUrl, '/api/config', {
      method: 'POST',
      body: { action: 'updateObsidian', obsidianVault: vault, obsidianSyncEnabled: false }
    });
    assert.equal(toggledOff.status, 200);
    assert.equal(toggledOff.body.config.obsidianSyncEnabled, false);
    assert.equal(toggledOff.body.config.modelProfiles.length, 1);

    const toggledOn = await requestJson(baseUrl, '/api/config', {
      method: 'POST',
      body: { action: 'updateObsidian', obsidianVault: vault, obsidianSyncEnabled: true }
    });
    assert.equal(toggledOn.status, 200);
    assert.equal(toggledOn.body.obsidian.enabled, true);

    // 7. Reject unknown sync kind
    const badKind = await requestJson(baseUrl, '/api/obsidian/sync', {
      method: 'POST',
      body: { kind: 'arbitrary-evil', content: 'x' }
    });
    assert.equal(badKind.status, 400);

    // 8. Project sync enforces project ownership and writes under project namespace
    const badOwner = await requestJson(baseUrl, '/api/obsidian/sync-project', {
      method: 'POST',
      body: { projectPath: project, projectId: '00000000-0000-4000-8000-000000000000' }
    });
    assert.notEqual(badOwner.status, 200);

    const syncedProject = await requestJson(baseUrl, '/api/obsidian/sync-project', {
      method: 'POST',
      body: { projectPath: owner.projectPath, projectId: owner.projectId }
    });
    assert.equal(syncedProject.status, 200);
    assert.equal(syncedProject.body.result.synced, true);
    assert.equal(syncedProject.body.result.projectNamespace, '烟雨孤舟');
    assert.equal(syncedProject.body.result.count, 2);
    assert.equal(existsSync(join(vault, 'WritingStudio', '烟雨孤舟', '正文', '第001章.md')), true);
    assert.equal(existsSync(join(vault, 'WritingStudio', '烟雨孤舟', '设定', '文风.md')), true);
  } finally {
    await stopServer(child);
    rmSync(root, { recursive: true, force: true });
  }
});

test('Settings and serial UI expose Obsidian Vault controls with dark-theme classes and safe status handling', async () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const obsidianUi = readFileSync(new URL('../public/obsidian-ui.mjs', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/serial-polish.css', import.meta.url), 'utf8');
  const { describeObsidianStatus, normalizeObsidianLevel } = await import('../public/obsidian-ui.mjs');

  assert.equal(normalizeObsidianLevel('warn'), 'warn');
  assert.equal(normalizeObsidianLevel('error'), 'error');
  assert.equal(normalizeObsidianLevel('unknown'), 'ok');
  assert.equal(describeObsidianStatus({ configured: false }).level, 'warn');
  assert.equal(describeObsidianStatus({ configured: true, obsidianSyncEnabled: true, exists: true, writable: true, isVault: true, syncDir: '/v/WritingStudio' }).level, 'ok');
  assert.equal(describeObsidianStatus({ configured: true, obsidianSyncEnabled: true, exists: true, writable: false, vault: '/v' }).level, 'error');

  for (const id of [
    'obsidianSettingsCard',
    'obsidianSettingsBadge',
    'obsidianSyncEnabled',
    'obsidianVault',
    'pickObsidianVault',
    'saveObsidianConfig',
    'checkObsidianStatus',
    'ensureObsidianVault',
    'obsidianConfigStatus',
    'obsidianSyncBadge',
    'obsidianHistoryPanel',
    'obsidianHistoryList',
    'clearObsidianHistory'
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `HTML should render #${id}`);
  }

  assert.doesNotMatch(html, /id="obsidianHistoryPanel"[^>]*style=/, 'Obsidian history panel should not use inline styles');
  assert.doesNotMatch(html, /id="obsidianHistoryList"[^>]*style=/, 'Obsidian history list should not use inline styles');
  assert.doesNotMatch(app, /border-bottom:1px dashed #ddd/, 'app.js should not contain legacy inline Obsidian history styles');
  assert.doesNotMatch(obsidianUi, /border-bottom:1px dashed #ddd/, 'obsidian-ui.mjs should use dark-theme CSS classes');
  assert.match(app, /if \(el\.type === 'checkbox'\) el\.checked = Boolean\(v\)/, 'applyConfig should restore checkbox state');
  assert.match(app, /createObsidianUiController/, 'app.js should delegate Obsidian UI to public/obsidian-ui.mjs');
  assert.match(obsidianUi, /action:\s*'updateObsidian'/, 'settings should persist Obsidian config via updateObsidian');
  assert.match(css, /\.obsidianSettingsCard\{/, 'CSS should style the Obsidian settings card');
  assert.match(css, /\.obsidianHistoryPanel\{/, 'CSS should style the Obsidian history panel');
});
