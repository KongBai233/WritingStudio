import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { ensureNovelProjectOwner, inspectNovelProjectStructure } from '../lib.mjs';

const WORKSPACE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TEST_TEMP_DIRECTORY = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'Temp')
  : tmpdir();

function chapterSpec(chapterNumber, event = '林逸在家族危机中召唤英魂并付出记忆代价') {
  const label = String(chapterNumber).padStart(3, '0');
  return [
    `章节号: "${label}"`,
    '章节名: "英魂初醒"',
    '字数目标: 5000',
    '时间线: "受辱当日黄昏"',
    '地点: "林家前院"',
    '核心事件:',
    `  - ${event}`,
    '章节卖点: "主角以明确代价完成反击"',
    '节奏: "压迫升级后短促反击"',
    '伏笔回收: []',
    '新出场角色: []',
    '实质进展: "主角确认力量代价并失去退路"'
  ].join('\n');
}

function writeStructure(projectPath) {
  mkdirSync(join(projectPath, '故事设定'), { recursive: true });
  mkdirSync(join(projectPath, '大纲'), { recursive: true });
  mkdirSync(join(projectPath, '规格'), { recursive: true });
  writeFileSync(join(projectPath, '故事设定', '世界观.md'), '主角林逸生活在武魂大陆，召唤英魂必须支付记忆代价。');
  writeFileSync(join(projectPath, '大纲', '故事大纲.md'), '# 故事大纲\n林逸从家族受辱走向学院立足，并追查英魂代价的根源。');
  writeFileSync(join(projectPath, '大纲', '卷规划.md'), '# 卷规划\n第一卷在学院危机中完成立足，卷末主角主动放弃退路。');
  writeFileSync(join(projectPath, '大纲', '高潮点.md'), '# 高潮点\n主角公开英魂秘密，以失去重要记忆为代价扭转危机。');
  writeFileSync(join(projectPath, '规格', '第001章.yaml'), chapterSpec(1));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(error => error ? reject(error) : resolve(address.port));
    });
  });
}

async function listen(server, port) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
}

async function close(server) {
  if (!server.listening) return;
  await new Promise(resolve => server.close(resolve));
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

test('ready structure still requires a server-bound confirmation and edits revoke it', async () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-structure-confirmation-'));
  const home = join(root, 'home');
  const projectPath = join(root, 'project');
  mkdirSync(home, { recursive: true });
  mkdirSync(projectPath, { recursive: true });
  writeStructure(projectPath);
  const owner = ensureNovelProjectOwner(projectPath);
  const firstInspection = inspectNovelProjectStructure(projectPath, 1);
  assert.equal(firstInspection.ready, true);
  assert.match(firstInspection.structureFingerprint || '', /^[a-f0-9]{64}$/);

  const llmPort = await getFreePort();
  const studioPort = await getFreePort();
  let modelCalls = 0;
  const llmServer = createHttpServer(async (request, response) => {
    for await (const _chunk of request) {}
    modelCalls += 1;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content: '可信章节正文'.repeat(1000) } }] }));
  });
  await listen(llmServer, llmPort);

  const configDirectory = join(home, '.hermes', 'writing-studio');
  mkdirSync(configDirectory, { recursive: true });
  writeFileSync(join(configDirectory, 'config.json'), JSON.stringify({
    engine: 'api',
    provider: 'openai',
    model: 'test-model',
    baseUrl: `http://127.0.0.1:${llmPort}/v1`,
    apiKey: 'test-key',
    temperature: 0
  }));

  const baseUrl = `http://127.0.0.1:${studioPort}`;
  let stdout = '';
  let stderr = '';
  const studio = spawn(process.execPath, ['server.mjs'], {
    cwd: WORKSPACE_ROOT,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      WRITING_STUDIO_HOST: '127.0.0.1',
      WRITING_STUDIO_PORT: String(studioPort)
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  studio.stdout.on('data', chunk => { stdout += chunk; });
  studio.stderr.on('data', chunk => { stderr += chunk; });

  const target = {
    path: owner.projectPath,
    projectPath: owner.projectPath,
    projectId: owner.projectId,
    chapterNumber: 1
  };
  const runPayload = {
    genre: 'novel',
    taskType: 'create',
    novelAction: 'writeCurrentChapter',
    autoReview: false,
    selectedSkills: [],
    targetLength: '1',
    title: '第001章',
    ...target
  };

  try {
    await waitForServer(baseUrl, studio, () => `${stdout}\n${stderr}`);

    const unconfirmed = await postJson(baseUrl, '/api/run', runPayload);
    assert.equal(unconfirmed.status, 409, JSON.stringify(unconfirmed.body));
    assert.equal(unconfirmed.body.structureGate?.code, 'NOVEL_STRUCTURE_CONFIRMATION_REQUIRED');
    assert.equal(modelCalls, 0);

    const confirmation = await postJson(baseUrl, '/api/novel-structure/confirm', target);
    assert.equal(confirmation.status, 200, JSON.stringify(confirmation.body));
    assert.equal(confirmation.body.inspection?.confirmed, true);

    const allowed = await postJson(baseUrl, '/api/run', runPayload);
    assert.equal(allowed.status, 200, JSON.stringify(allowed.body));
    assert.equal(modelCalls, 1);
    assert.equal(allowed.body.lengthControl?.target, 5000);
    assert.equal(allowed.body.lengthControl?.minimum, 4500);

    writeFileSync(
      join(projectPath, '规格', '第001章.yaml'),
      chapterSpec(1, '林逸拒绝按旧计划出手，并主动暴露英魂代价')
    );
    const changedInspection = inspectNovelProjectStructure(projectPath, 1);
    assert.notEqual(changedInspection.structureFingerprint, firstInspection.structureFingerprint);

    const stale = await postJson(baseUrl, '/api/run', runPayload);
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    assert.equal(stale.body.structureGate?.code, 'NOVEL_STRUCTURE_CONFIRMATION_REQUIRED');
    assert.equal(modelCalls, 1);
  } finally {
    await stopServer(studio);
    await close(llmServer);
    rmSync(root, { recursive: true, force: true });
  }
});

test('confirmed structure survives a service restart and a changed fingerprint revokes it', async () => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-structure-confirmation-restart-'));
  const home = join(root, 'home');
  const projectPath = join(root, 'project');
  mkdirSync(home, { recursive: true });
  mkdirSync(projectPath, { recursive: true });
  writeStructure(projectPath);
  const owner = ensureNovelProjectOwner(projectPath);
  const studioPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${studioPort}`;
  const target = {
    path: owner.projectPath,
    projectPath: owner.projectPath,
    projectId: owner.projectId,
    chapterNumber: 1
  };
  let studio = null;
  let stdout = '';
  let stderr = '';
  const startStudio = async () => {
    stdout = '';
    stderr = '';
    studio = spawn(process.execPath, ['server.mjs'], {
      cwd: WORKSPACE_ROOT,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        WRITING_STUDIO_HOST: '127.0.0.1',
        WRITING_STUDIO_PORT: String(studioPort)
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    studio.stdout.on('data', chunk => { stdout += chunk; });
    studio.stderr.on('data', chunk => { stderr += chunk; });
    await waitForServer(baseUrl, studio, () => `${stdout}\n${stderr}`);
  };

  try {
    await startStudio();
    const confirmation = await postJson(baseUrl, '/api/novel-structure/confirm', target);
    assert.equal(confirmation.status, 200, JSON.stringify(confirmation.body));
    assert.equal(confirmation.body.inspection?.confirmed, true);

    await stopServer(studio);
    await startStudio();

    const afterRestart = await postJson(baseUrl, '/api/novel-structure/check', target);
    assert.equal(afterRestart.status, 200, JSON.stringify(afterRestart.body));
    assert.equal(afterRestart.body.inspection?.confirmed, true);

    writeFileSync(
      join(projectPath, '规格', '第001章.yaml'),
      chapterSpec(1, '林逸在暴雨中放弃旧约，并以记忆为代价救下妹妹')
    );
    const afterEdit = await postJson(baseUrl, '/api/novel-structure/check', target);
    assert.equal(afterEdit.status, 200, JSON.stringify(afterEdit.body));
    assert.equal(afterEdit.body.inspection?.confirmed, false);
  } finally {
    await stopServer(studio);
    rmSync(root, { recursive: true, force: true });
  }
});
