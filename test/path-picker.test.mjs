import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { createDirectoryEntry, listDirectoryEntries } from '../fs-browser.mjs';
import { formatEntrySize } from '../public/path-picker-ui.mjs';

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

async function postJson(baseUrl, route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

test('listDirectoryEntries filters files/hidden items, sorts directories first, and handles missing or file paths', () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-fs-browser-'));
  try {
    mkdirSync(join(root, '章节B'));
    mkdirSync(join(root, '章节A'));
    mkdirSync(join(root, '.hidden-dir'));
    writeFileSync(join(root, '正文.md'), 'hello', 'utf8');
    writeFileSync(join(root, '.secret'), 'hidden', 'utf8');

    const dirOnly = listDirectoryEntries({ path: root, kind: 'directory', showHidden: false });
    assert.equal(dirOnly.currentPath, root);
    assert.deepEqual(dirOnly.entries.map(e => e.name), ['章节A', '章节B']);
    assert.ok(dirOnly.roots.length > 0);

    const fileMode = listDirectoryEntries({ path: root, kind: 'file', showHidden: false });
    assert.deepEqual(fileMode.entries.map(e => [e.kind, e.name]), [
      ['directory', '章节A'],
      ['directory', '章节B'],
      ['file', '正文.md']
    ]);

    const withHidden = listDirectoryEntries({ path: root, kind: 'file', showHidden: true });
    assert.ok(withHidden.entries.some(e => e.name === '.hidden-dir'));
    assert.ok(withHidden.entries.some(e => e.name === '.secret'));

    const fromFile = listDirectoryEntries({ path: join(root, '正文.md'), kind: 'file' });
    assert.equal(fromFile.currentPath, root);
    assert.equal(fromFile.selectedFile, join(root, '正文.md'));

    const fromMissing = listDirectoryEntries({ path: join(root, 'not-yet-created', 'nested'), kind: 'directory' });
    assert.equal(fromMissing.currentPath, root);
    assert.match(fromMissing.notice, /上级目录/);

    assert.throws(() => listDirectoryEntries({ path: 'bad\0path' }), err => err.statusCode === 400);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createDirectoryEntry creates clean subfolders and blocks traversal, invalid characters, and duplicates', () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-fs-mkdir-'));
  try {
    const created = createDirectoryEntry({ parentPath: root, name: '新小说项目' });
    assert.equal(created.created, true);
    assert.equal(created.path, join(root, '新小说项目'));
    assert.equal(existsSync(created.path), true);

    assert.throws(() => createDirectoryEntry({ parentPath: root, name: '新小说项目' }), err => err.statusCode === 409);
    for (const badName of ['', '.', '..', '../escape', 'a/b', 'a\\b', 'bad:name', 'bad*name', 'trailing.']) {
      assert.throws(
        () => createDirectoryEntry({ parentPath: root, name: badName }),
        err => err.statusCode === 400,
        `expected 400 for "${badName}"`
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('HTTP /api/fs/list and /api/fs/mkdir browse and create directories safely', async () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-fs-api-'));
  const home = join(root, 'home');
  const workspace = join(root, 'books');
  mkdirSync(home, { recursive: true });
  mkdirSync(workspace, { recursive: true });
  writeFileSync(join(workspace, '大纲.md'), '# outline', 'utf8');

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let logs = '';
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: WORKSPACE_ROOT,
    env: { ...process.env, HOME: home, USERPROFILE: home, WRITING_STUDIO_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', chunk => { logs += chunk.toString(); });
  child.stderr.on('data', chunk => { logs += chunk.toString(); });

  try {
    await waitForServer(baseUrl, child, () => logs);

    const created = await postJson(baseUrl, '/api/fs/mkdir', { parentPath: workspace, name: '烟雨楼' });
    assert.equal(created.status, 200);
    assert.equal(created.body.created, true);
    assert.equal(existsSync(join(workspace, '烟雨楼')), true);

    const listed = await postJson(baseUrl, '/api/fs/list', { path: workspace, kind: 'file' });
    assert.equal(listed.status, 200);
    assert.deepEqual(listed.body.entries.map(e => e.name), ['烟雨楼', '大纲.md']);

    const bad = await postJson(baseUrl, '/api/fs/mkdir', { parentPath: workspace, name: '../outside' });
    assert.equal(bad.status, 400);
  } finally {
    await stopServer(child);
    rmSync(root, { recursive: true, force: true });
  }
});

test('Web path picker UI, async native picker, and fixed brand title are wired cleanly', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/serial-polish.css', import.meta.url), 'utf8');

  assert.doesNotMatch(html, /Herness Writing Studio/, 'brand typo Herness should be fixed');
  assert.match(html, /<title>Hermes Writing Studio<\/title>/);
  assert.match(html, /<span>Hermes Writing Studio<\/span>/);

  for (const id of [
    'pathPickerDialog',
    'pathPickerRoots',
    'pathPickerAddress',
    'pathPickerList',
    'pathPickerConfirm',
    'pathPickerNewFolderToggle',
    'pathPickerNativeBtn'
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `HTML should include #${id}`);
  }
  assert.match(app, /createPathPickerController/);
  assert.match(app, /pathPickerUi\.openPathPicker/);
  assert.match(css, /\.pathPickerDialog\{/);

  const pickFn = server.slice(
    server.indexOf('function pickWindowsPath'),
    server.indexOf('function serveStatic')
  );
  assert.match(pickFn, /spawn\(powershellPath/);
  assert.doesNotMatch(pickFn, /spawnSync\(/, 'native path picker should not synchronously block the server');
  assert.doesNotMatch(pickFn, /-32000/, 'native path picker should not position off-screen');

  assert.equal(formatEntrySize(0), '');
  assert.equal(formatEntrySize(512), '512 B');
  assert.equal(formatEntrySize(2048), '2.0 KB');
});
