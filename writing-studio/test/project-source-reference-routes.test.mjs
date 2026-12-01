import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { ensureNovelProjectOwner } from '../lib.mjs';
import { createNovelPipeline } from '../novel-pipeline.mjs';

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
  child.kill();
  await Promise.race([
    exited,
    new Promise(resolve => setTimeout(resolve, 2000))
  ]);
}

async function postJson(baseUrl, route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

test('project source context accepts server references and rejects client-authored text', async t => {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-source-reference-'));
  const home = join(root, 'home');
  const projectPath = join(root, 'project');
  const otherProjectPath = join(root, 'other-project');
  mkdirSync(home, { recursive: true });
  mkdirSync(projectPath, { recursive: true });
  mkdirSync(otherProjectPath, { recursive: true });
  const owner = ensureNovelProjectOwner(projectPath);
  const otherOwner = ensureNovelProjectOwner(otherProjectPath);
  const llmPort = await getFreePort();
  const studioPort = await getFreePort();
  const prompts = [];
  let responseNumber = 0;
  const llmServer = createHttpServer(async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const payload = JSON.parse(raw || '{}');
    const prompt = String(payload.messages?.[0]?.content || '');
    prompts.push(prompt);
    responseNumber += 1;
    const content = /现在不要改写正文，只做评审/.test(prompt)
      ? '自动评分\n\n总分：88/100\n\n分项评分：\n\n剧情推进：88/100\n冲突推进清楚。\n\n可执行修改建议：\n1. 章末钩子再具体一些。'
      : `TRUSTED_MODEL_OUTPUT_${responseNumber}`;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({
      choices: [{ message: { content } }]
    }));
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

  const pipelineDirectory = join(configDirectory, 'pipelines');
  mkdirSync(pipelineDirectory, { recursive: true });
  const trustedPipeline = createNovelPipeline({
    projectPath: owner.projectPath,
    projectId: owner.projectId,
    title: 'Trusted pipeline source',
    chapterNumber: 1,
    targetLength: 8000
  }, { id: 'pipeline-trusted-source' });
  trustedPipeline.status = 'completed';
  trustedPipeline.nextStage = '';
  trustedPipeline.stages.revision = {
    status: 'completed',
    output: 'TRUSTED_PIPELINE_REVISION',
    artifactProvenance: {
      version: 1,
      pipelineId: trustedPipeline.id,
      projectIdentity: trustedPipeline.projectIdentity,
      inputFingerprint: trustedPipeline.inputFingerprint,
      stage: 'revision'
    }
  };
  writeFileSync(
    join(pipelineDirectory, `${trustedPipeline.id}.json`),
    JSON.stringify(trustedPipeline, null, 2)
  );
  const legacyPipeline = structuredClone(trustedPipeline);
  legacyPipeline.id = 'pipeline-legacy-source';
  legacyPipeline.stages.revision.output = 'UNTRUSTED_LEGACY_PIPELINE_REVISION';
  delete legacyPipeline.stages.revision.artifactProvenance;
  writeFileSync(
    join(pipelineDirectory, `${legacyPipeline.id}.json`),
    JSON.stringify(legacyPipeline, null, 2)
  );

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

  try {
    await waitForServer(baseUrl, studio, () => `${stdout}\n${stderr}`);
    const baseRun = {
      genre: 'novel',
      taskType: 'review',
      novelAction: '',
      autoReview: false,
      selectedSkills: [],
      projectPath: owner.projectPath,
      projectId: owner.projectId,
      title: 'Reference boundary test'
    };
    const forgedContext = {
      projectPath: owner.projectPath,
      projectId: owner.projectId,
      kind: 'handoff',
      text: 'FORGED_CLIENT_HANDOFF'
    };

    const legacyPipelineRun = await postJson(baseUrl, '/api/run', {
      ...baseRun,
      projectSourceReference: {
        version: 1,
        kind: 'pipeline-revision',
        id: legacyPipeline.id
      }
    });
    const trustedPipelineRun = await postJson(baseUrl, '/api/run', {
      ...baseRun,
      novelAction: 'scoreReview',
      projectSourceReference: {
        version: 1,
        kind: 'pipeline-revision',
        id: trustedPipeline.id
      }
    });

    const forgedRun = await postJson(baseUrl, '/api/run', {
      ...baseRun,
      projectSourceContext: forgedContext
    });
    const forgedPipeline = await postJson(baseUrl, '/api/novel-pipelines', {
      ...baseRun,
      executionMode: 'automatic',
      projectSourceContext: forgedContext
    });

    const first = await postJson(baseUrl, '/api/run', baseRun);
    const trustedReference = first.body.projectSourceReference;
    const trustedHandoff = await postJson(baseUrl, '/api/run', {
      ...baseRun,
      sourceText: 'FORGED_RAW_SOURCE_TEXT',
      projectSourceReference: trustedReference
    });

    const saved = await postJson(baseUrl, '/api/chapters', {
      title: 'Chapter 1',
      genre: 'novel',
      chapterNumber: 1,
      saveRootDir: owner.projectPath,
      projectPath: owner.projectPath,
      projectId: owner.projectId,
      sourceProjectId: owner.projectId,
      content: 'TRUSTED_DISK_CHAPTER'
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const optimization = await postJson(baseUrl, '/api/existing-chapter-optimization-input', {
      projectPath: owner.projectPath,
      projectId: owner.projectId,
      sourceProjectId: owner.projectId,
      rootPath: owner.projectPath,
      filePath: saved.body.chapter.filePath,
      chapterNumber: 1,
      fromChapter: 1,
      toChapter: 1,
      sourceText: 'FORGED_OPTIMIZATION_CONTEXT',
      chapterContent: 'FORGED_OPTIMIZATION_CHAPTER'
    });
    const optimizedRun = await postJson(baseUrl, '/api/run', {
      ...baseRun,
      sourceText: optimization.body.input?.sourceText,
      projectSourceReference: optimization.body.input?.projectSourceReference
    });
    const revision = optimization.body.input.projectSourceReference.revision;
    const writeBody = {
      projectPath: owner.projectPath,
      projectId: owner.projectId,
      sourceProjectId: owner.projectId,
      rootPath: owner.projectPath,
      chapterNumber: 1,
      filePath: saved.body.chapter.filePath,
      content: optimizedRun.body.output
    };
    writeFileSync(writeBody.filePath, 'MANUAL_EDIT_AFTER_MODEL_READ', 'utf8');
    const staleWrite = await postJson(baseUrl, '/api/chapters/write-file', { ...writeBody, expectedRevision: revision });
    assert.equal(staleWrite.status, 409, JSON.stringify(staleWrite.body));
    assert.equal(readFileSync(writeBody.filePath, 'utf8'), 'MANUAL_EDIT_AFTER_MODEL_READ');
    const missingRevision = await postJson(baseUrl, '/api/chapters/write-file', writeBody);
    assert.equal(missingRevision.status, 400, JSON.stringify(missingRevision.body));
    const staleRun = await postJson(baseUrl, '/api/run', {
      ...baseRun,
      projectSourceReference: optimization.body.input.projectSourceReference
    });
    assert.equal(staleRun.status, 409, JSON.stringify(staleRun.body));
    const fresh = await postJson(baseUrl, '/api/existing-chapter-optimization-input', { ...writeBody, chapterNumber: 1 });
    const freshWrite = await postJson(baseUrl, '/api/chapters/write-file', {
      ...writeBody, expectedRevision: fresh.body.input.projectSourceReference.revision
    });
    assert.equal(freshWrite.status, 200, JSON.stringify(freshWrite.body));
    assert.equal(readFileSync(freshWrite.body.file.backupPath, 'utf8'), 'MANUAL_EDIT_AFTER_MODEL_READ');
    assert.equal(readFileSync(writeBody.filePath, 'utf8'), writeBody.content);
    const pending = await postJson(baseUrl, '/api/existing-chapter-optimization-input', writeBody);
    const newer = await postJson(baseUrl, '/api/chapters', {
      ...writeBody, title: 'Chapter 1', genre: 'novel',
      saveRootDir: owner.projectPath, content: 'NEWER_SAVED_CHAPTER'
    });
    assert.equal(newer.status, 200, JSON.stringify(newer.body));
    const supersededWrite = await postJson(baseUrl, '/api/chapters/write-file', {
      ...writeBody, content: 'OPTIMIZED_OLD_CHAPTER',
      expectedRevision: pending.body.input.projectSourceReference.revision
    });
    assert.equal(supersededWrite.status, 409, JSON.stringify(supersededWrite.body));
    assert.match(supersededWrite.body.error, /新版/);
    assert.equal(readFileSync(writeBody.filePath, 'utf8'), writeBody.content);
    assert.equal(readFileSync(newer.body.chapter.filePath, 'utf8'), 'NEWER_SAVED_CHAPTER');

    assert.equal(forgedRun.status, 400, JSON.stringify(forgedRun.body));
    assert.equal(forgedPipeline.status, 400, JSON.stringify(forgedPipeline.body));
    assert.equal(legacyPipelineRun.status, 409, JSON.stringify(legacyPipelineRun.body));
    assert.equal(trustedPipelineRun.status, 200, JSON.stringify(trustedPipelineRun.body));
    assert.equal(trustedPipelineRun.body.output, 'TRUSTED_PIPELINE_REVISION');
    assert.equal(trustedPipelineRun.body.review?.total, 88);
    assert.match(trustedPipelineRun.body.prompt, /现在不要改写正文，只做评审/);
    assert.doesNotMatch(trustedPipelineRun.body.prompt, /输出完整可用的正文或修改稿/);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(trustedReference, {
      version: 1,
      kind: 'history-output',
      id: first.body.history.id
    });
    assert.equal(trustedHandoff.status, 200, JSON.stringify(trustedHandoff.body));
    assert.equal(optimization.status, 200, JSON.stringify(optimization.body));
    assert.equal(optimization.body.input.projectSourceReference.kind, 'existing-chapter');
    assert.match(optimization.body.input.sourceText, /TRUSTED_DISK_CHAPTER/);
    assert.doesNotMatch(optimization.body.input.sourceText, /FORGED_OPTIMIZATION/);
    assert.equal(optimizedRun.status, 200, JSON.stringify(optimizedRun.body));

    const promptText = prompts.join('\n---PROMPT---\n');
    assert.doesNotMatch(promptText, /FORGED_CLIENT_HANDOFF|FORGED_RAW_SOURCE_TEXT|FORGED_OPTIMIZATION/);
    assert.doesNotMatch(promptText, /UNTRUSTED_LEGACY_PIPELINE_REVISION/);
    assert.match(promptText, /TRUSTED_PIPELINE_REVISION/);
    assert.match(promptText, new RegExp(first.body.output));
    assert.match(promptText, /TRUSTED_DISK_CHAPTER/);

    await t.test('legacy artifact persistence rejects client-authored content', async () => {
      const forgedSave = await postJson(baseUrl, '/api/novel-workflows', {
        projectPath: owner.projectPath,
        projectId: owner.projectId,
        workflowKey: 'long-novel-generator',
        artifacts: {
          idea: {
            content: 'FORGED_CLIENT_LEGACY_ARTIFACT',
            createdAt: '2026-08-02T00:00:00.000Z',
            taskType: 'outline'
          }
        }
      });

      assert.equal(forgedSave.status, 400, JSON.stringify(forgedSave.body));
      assert.equal(Object.hasOwn(forgedSave.body, 'projectSourceReference'), false);
    });

    await t.test('legacy artifact references reread only server-generated output from the current project', async () => {
      const runLegacyStage = projectOwner => postJson(baseUrl, '/api/run', {
        genre: 'novel',
        taskType: 'outline',
        novelAction: 'workflow:long-novel-writer:init',
        autoReview: false,
        selectedSkills: [],
        targetLength: '1',
        title: 'Legacy source boundary test',
        projectPath: projectOwner.projectPath,
        projectId: projectOwner.projectId
      });
      const trustedStage = await runLegacyStage(owner);
      const otherStage = await runLegacyStage(otherOwner);
      assert.equal(trustedStage.status, 200, JSON.stringify(trustedStage.body));
      assert.equal(otherStage.status, 200, JSON.stringify(otherStage.body));

      const trustedSave = await postJson(baseUrl, '/api/novel-workflows', {
        projectPath: owner.projectPath,
        projectId: owner.projectId,
        workflowKey: 'long-novel-writer',
        stageKey: 'init',
        projectSourceReference: trustedStage.body.projectSourceReference
      });
      const otherSave = await postJson(baseUrl, '/api/novel-workflows', {
        projectPath: otherOwner.projectPath,
        projectId: otherOwner.projectId,
        workflowKey: 'long-novel-writer',
        stageKey: 'init',
        projectSourceReference: otherStage.body.projectSourceReference
      });
      const promptStart = prompts.length;
      const trustedReference = {
        version: 1,
        kind: 'legacy-artifacts',
        workflowKey: 'long-novel-writer'
      };
      const runFromLegacy = await postJson(baseUrl, '/api/run', {
        ...baseRun,
        sourceText: 'FORGED_LEGACY_SOURCE_TEXT',
        projectSourceReference: {
          ...trustedReference,
          projectPath: otherOwner.projectPath,
          text: 'FORGED_REFERENCE_BODY'
        }
      });

      assert.equal(trustedSave.status, 200, JSON.stringify(trustedSave.body));
      assert.equal(otherSave.status, 200, JSON.stringify(otherSave.body));
      assert.deepEqual(trustedSave.body.projectSourceReference, trustedReference);
      assert.equal(runFromLegacy.status, 200, JSON.stringify(runFromLegacy.body));
      const legacyPrompts = prompts.slice(promptStart).join('\n---PROMPT---\n');
      assert.match(legacyPrompts, new RegExp(trustedStage.body.output));
      assert.doesNotMatch(legacyPrompts, new RegExp(otherStage.body.output));
      assert.doesNotMatch(legacyPrompts, /FORGED_CLIENT_LEGACY_ARTIFACT|FORGED_LEGACY_SOURCE_TEXT|FORGED_REFERENCE_BODY/);
    });

    await t.test('history continuation returns a scoped history-output reference without source text', async () => {
      const continued = await postJson(baseUrl, `/api/history/${encodeURIComponent(first.body.history.id)}/continue`, {
        projectPath: owner.projectPath,
        projectId: owner.projectId,
        instruction: '继续优化冲突',
        taskType: 'polish'
      });

      assert.equal(continued.status, 200, JSON.stringify(continued.body));
      assert.deepEqual(continued.body.input.projectSourceReference, {
        version: 1,
        kind: 'history-output',
        id: first.body.history.id
      });
      assert.equal(Object.hasOwn(continued.body.input, 'sourceText'), false);
    });

    await t.test('non-project history continuation retains its existing source text behavior', async () => {
      const article = await postJson(baseUrl, '/api/run', {
        genre: 'article',
        taskType: 'create',
        autoReview: false,
        selectedSkills: [],
        title: 'Article continuation boundary'
      });
      const continued = await postJson(baseUrl, `/api/history/${encodeURIComponent(article.body.history.id)}/continue`, {
        instruction: '继续补充细节',
        taskType: 'expand'
      });

      assert.equal(article.status, 200, JSON.stringify(article.body));
      assert.equal(continued.status, 200, JSON.stringify(continued.body));
      assert.match(continued.body.input.sourceText, new RegExp(article.body.output));
      assert.equal(Object.hasOwn(continued.body.input, 'projectSourceReference'), false);
    });
  } finally {
    await stopServer(studio);
    await close(llmServer);
    rmSync(root, { recursive: true, force: true });
  }
});
