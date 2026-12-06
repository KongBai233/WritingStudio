import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const WORKSPACE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const APP_SOURCE = readFileSync(join(WORKSPACE_ROOT, 'public', 'app.js'), 'utf8');
const OLD_PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const NEW_PROJECT_ID = '22222222-2222-4222-8222-222222222222';
const TEST_TEMP_DIRECTORY = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'Temp')
  : tmpdir();

function sourceBetween(startMarker, endMarker) {
  const start = APP_SOURCE.indexOf(startMarker);
  const end = APP_SOURCE.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return APP_SOURCE.slice(start, end);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test('getPayload sends projectPath and projectId only as a complete owner pair', () => {
  const getPayloadSource = sourceBetween('function getPayload', 'function getConfig');
  const elements = Object.fromEntries([
    'taskType',
    'genre',
    'title',
    'audience',
    'tone',
    'targetLength',
    'chapterLength',
    'brief',
    'sourceText',
    'rubric',
    'chapterSaveRoot',
    'chapterNumber',
    'chapterGoal',
    'reviewMode'
  ].map(id => [id, { value: '' }]));
  elements.genre.value = 'article';
  elements.taskType.value = 'create';
  elements.targetLength.value = '1200';
  elements.reviewMode.value = 'off';
  const factory = new Function('deps', `
    let projectPath = '';
    let projectId = '';
    const lastRunResult = null;
    const $ = id => deps.elements[id] || null;
    const document = { querySelectorAll: () => [] };
    const currentNovelProjectIdentity = () => projectPath;
    const currentNovelProjectId = () => projectId;
    const novelProjectSourceReferenceFromResult = () => null;
    ${getPayloadSource}
    return {
      setOwner(path, id) {
        projectPath = path;
        projectId = id;
      },
      transmittedPayload() {
        return JSON.parse(JSON.stringify(getPayload()));
      }
    };
  `);
  const harness = factory({ elements });

  harness.setOwner('C:\\articles\\ordinary-notes', '');
  const pathOnly = harness.transmittedPayload();
  harness.setOwner('', OLD_PROJECT_ID);
  const idOnly = harness.transmittedPayload();
  harness.setOwner('C:\\novels\\A', OLD_PROJECT_ID);
  const completeOwner = harness.transmittedPayload();

  assert.deepEqual({
    pathOnly: {
      hasProjectPath: Object.hasOwn(pathOnly, 'projectPath'),
      hasProjectId: Object.hasOwn(pathOnly, 'projectId')
    },
    idOnly: {
      hasProjectPath: Object.hasOwn(idOnly, 'projectPath'),
      hasProjectId: Object.hasOwn(idOnly, 'projectId')
    },
    completeOwner: {
      projectPath: completeOwner.projectPath,
      projectId: completeOwner.projectId
    }
  }, {
    pathOnly: { hasProjectPath: false, hasProjectId: false },
    idOnly: { hasProjectPath: false, hasProjectId: false },
    completeOwner: {
      projectPath: 'C:\\novels\\A',
      projectId: OLD_PROJECT_ID
    }
  });
});

test('an article-shaped payload with project identity discards a late response after project switch', async () => {
  const runSource = sourceBetween(
    'async function runWithPayload',
    'function advanceChapterForNextAction'
  );
  const response = deferred();
  const elements = {
    run: { disabled: false },
    output: { value: '' }
  };
  const observations = {
    renderCalls: [],
    saveDockCalls: [],
    historyLoads: 0,
    statusCalls: []
  };
  const factory = new Function('deps', `
    let novelProjectSessionEpoch = 10;
    let projectPath = 'C:\\\\novels\\\\A';
    let projectId = '${OLD_PROJECT_ID}';
    let lastRunResult = null;
    let lastExecutionError = '';
    const $ = id => deps.elements[id] || null;
    const document = { querySelectorAll: () => [] };
    const normalizeNovelProjectPath = value => String(value || '').replace(/\\\\/g, '/').toLowerCase();
    const currentNovelProjectIdentity = () => projectPath;
    const currentNovelProjectId = () => projectId;
    const setStatus = (...args) => deps.observations.statusCalls.push(args);
    const api = () => deps.response.promise;
    const renderScore = value => deps.observations.renderCalls.push(value);
    const updateChapterSaveDock = value => deps.observations.saveDockCalls.push(value);
    const loadHistory = async () => { deps.observations.historyLoads += 1; };
    ${runSource}
    return {
      runWithPayload,
      switchProject() {
        novelProjectSessionEpoch += 1;
        projectPath = 'C:\\\\novels\\\\B';
        projectId = '${NEW_PROJECT_ID}';
        deps.elements.output.value = 'PROJECT_B_CURRENT_OUTPUT';
        deps.elements.run.disabled = false;
      },
      state: () => ({ lastRunResult, lastExecutionError })
    };
  `);
  const harness = factory({ elements, observations, response });

  const pending = harness.runWithPayload({
    genre: 'article',
    novelAction: '',
    projectPath: 'C:\\novels\\A',
    projectId: OLD_PROJECT_ID,
    autoReview: false
  });
  harness.switchProject();
  response.resolve({
    output: 'PROJECT_A_LATE_OUTPUT',
    score: { total: 95 },
    history: { id: 'history-project-a' }
  });
  const result = await pending;

  assert.deepEqual({
    discarded: result === null,
    output: elements.output.value,
    renderedScores: observations.renderCalls.length,
    updatedSaveDocks: observations.saveDockCalls.length,
    historyLoads: observations.historyLoads,
    retainedOldResult: harness.state().lastRunResult !== null
  }, {
    discarded: true,
    output: 'PROJECT_B_CURRENT_OUTPUT',
    renderedScores: 0,
    updatedSaveDocks: 0,
    historyLoads: 0,
    retainedOldResult: false
  });
});

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(error => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

async function waitForServer(baseUrl, child, readLogs) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) {
      throw new Error(`test server exited early: ${readLogs()}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {
      // The isolated server is still starting.
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`test server did not start: ${readLogs()}`);
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  let timeout;
  child.kill();
  try {
    await Promise.race([
      exited,
      new Promise(resolve => { timeout = setTimeout(resolve, 2000); })
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

test('/api/run requires project ownership whenever projectPath or projectId is present', async () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-scoped-run-'));
  const home = join(root, 'home');
  const projectPath = join(root, 'project');
  mkdirSync(home, { recursive: true });
  mkdirSync(projectPath, { recursive: true });
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let stdout = '';
  let stderr = '';
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: WORKSPACE_ROOT,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      WRITING_STUDIO_HOST: '127.0.0.1',
      WRITING_STUDIO_PORT: String(port)
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });

  try {
    await waitForServer(baseUrl, child, () => `${stdout}\n${stderr}`);
    const requests = [
      { projectPath },
      { projectId: OLD_PROJECT_ID }
    ];
    const results = [];
    for (const projectFields of requests) {
      const response = await fetch(`${baseUrl}/api/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          genre: 'article',
          novelAction: '',
          autoReview: false,
          selectedSkills: [],
          title: 'Scoped article-shaped request',
          ...projectFields
        })
      });
      const body = await response.json();
      results.push({ status: response.status, error: String(body.error || '') });
    }

    assert.deepEqual(results.map(result => ({
      status: result.status,
      ownerError: /project|owner|uuid|\u9879\u76ee|\u8def\u5f84|\u8eab\u4efd/i.test(result.error),
      reachedModelConfig: /api/i.test(result.error)
    })), [
      { status: 400, ownerError: true, reachedModelConfig: false },
      { status: 400, ownerError: true, reachedModelConfig: false }
    ]);
  } finally {
    await stopServer(child);
    rmSync(root, { recursive: true, force: true });
  }
});
