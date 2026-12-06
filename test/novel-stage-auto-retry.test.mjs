import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_NOVEL_STAGE_MAX_ATTEMPTS,
  NovelPipelineStore,
  completeNovelPipelineStage,
  createNovelPipeline,
  effectiveNovelPipelineStageMaxAttempts,
  failNovelPipelineStage,
  normalizeNovelStageMaxAttempts,
  retryNovelPipelineStage,
  startNovelPipelineStage,
  updateNovelPipelineStageMaxAttempts
} from '../novel-pipeline.mjs';
import { runAutomaticNovelPipeline } from '../novel-pipeline-runner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

async function withTempStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-stage-auto-retry-'));
  try {
    return await fn(new NovelPipelineStore(dir));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('normalizeNovelStageMaxAttempts defaults to 2 and clamps to 1..5 without affecting provenance', () => {
  assert.equal(DEFAULT_NOVEL_STAGE_MAX_ATTEMPTS, 2);
  assert.equal(normalizeNovelStageMaxAttempts(undefined), 2);
  assert.equal(normalizeNovelStageMaxAttempts(''), 2);
  assert.equal(normalizeNovelStageMaxAttempts(0), 1);
  assert.equal(normalizeNovelStageMaxAttempts(1), 1);
  assert.equal(normalizeNovelStageMaxAttempts('3'), 3);
  assert.equal(normalizeNovelStageMaxAttempts(99), 5);

  const created = createNovelPipeline({ title: '重试配置测试', executionMode: 'automatic' });
  assert.equal(created.stageMaxAttempts, 2);
  assert.equal(effectiveNovelPipelineStageMaxAttempts(created), 2);

  const updated = updateNovelPipelineStageMaxAttempts(created, 4);
  assert.equal(updated.stageMaxAttempts, 4);
  assert.equal(updated.inputFingerprint, created.inputFingerprint);
});

test('automatic runner retries a transient stage failure once by default (2 attempts) and finishes the pipeline', async () => {
  await withTempStore(async store => {
    const created = createNovelPipeline({ title: '单次失败自动恢复', executionMode: 'automatic' });
    store.write(created);

    const calls = [];
    const outcome = await runAutomaticNovelPipeline(created, {
      store,
      retryDelayMs: 0,
      executeStage: async (pipeline, { retry }) => {
        const running = retry ? retryNovelPipelineStage(pipeline) : startNovelPipelineStage(pipeline);
        store.write(running);
        const stage = running.currentStage;
        calls.push({ stage, retry, attempts: running.stages[stage].attempts });

        if ((stage === 'outline' || stage === 'draft') && running.stages[stage].attempts === 1) {
          const err = new Error(`${stage} 临时网络波动`);
          const failed = failNovelPipelineStage(running, stage, err);
          store.write(failed);
          return { pipeline: failed, error: err };
        }
        const completed = completeNovelPipelineStage(running, stage, { output: `${stage}产物` });
        store.write(completed);
        return { pipeline: completed, error: null };
      }
    });

    assert.equal(outcome.error, null);
    assert.equal(outcome.pipeline.status, 'completed');
    assert.deepEqual(
      calls.map(c => `${c.stage}#${c.attempts}:${c.retry ? 'retry' : 'start'}`),
      [
        'init#1:start',
        'architecture#1:start',
        'outline#1:start',
        'outline#2:retry',
        'draft#1:start',
        'draft#2:retry',
        'review#1:start',
        'revision#1:start',
        'settle#1:start'
      ]
    );
  });
});

test('automatic runner stops after 2 failed attempts by default and surfaces the final error clearly', async () => {
  await withTempStore(async store => {
    const created = createNovelPipeline({ title: '两次皆失败终止', executionMode: 'automatic' });
    store.write(created);

    const calls = [];
    const outcome = await runAutomaticNovelPipeline(created, {
      store,
      retryDelayMs: 0,
      executeStage: async (pipeline, { retry }) => {
        const running = retry ? retryNovelPipelineStage(pipeline) : startNovelPipelineStage(pipeline);
        store.write(running);
        const stage = running.currentStage;
        calls.push(`${stage}#${running.stages[stage].attempts}`);

        if (stage === 'architecture') {
          const err = new Error('上游模型返回 524 网关超时');
          const failed = failNovelPipelineStage(running, stage, err);
          store.write(failed);
          return { pipeline: failed, error: err };
        }
        const completed = completeNovelPipelineStage(running, stage, { output: `${stage}产物` });
        store.write(completed);
        return { pipeline: completed, error: null };
      }
    });

    assert.deepEqual(calls, ['init#1', 'architecture#1', 'architecture#2']);
    assert.equal(outcome.pipeline.status, 'failed');
    assert.equal(outcome.attempts, 2);
    assert.equal(outcome.maxAttempts, 2);
    assert.match(outcome.error.message, /524 网关超时/);
    assert.match(outcome.error.message, /已自动重试 1 次/);
    assert.match(store.read(created.id).stages.architecture.error, /已自动重试 1 次/);
  });
});

test('stageMaxAttempts=1 disables automatic retry and stageMaxAttempts=3 retries twice before failing', async () => {
  await withTempStore(async store => {
    const noRetry = createNovelPipeline({ title: '关闭自动重试', executionMode: 'automatic', stageMaxAttempts: 1 });
    store.write(noRetry);
    let noRetryCalls = 0;
    const res1 = await runAutomaticNovelPipeline(noRetry, {
      store,
      retryDelayMs: 0,
      executeStage: async (pipeline, { retry }) => {
        noRetryCalls += 1;
        const running = retry ? retryNovelPipelineStage(pipeline) : startNovelPipelineStage(pipeline);
        const err = new Error('首次即失败');
        const failed = failNovelPipelineStage(running, running.currentStage, err);
        store.write(failed);
        return { pipeline: failed, error: err };
      }
    });
    assert.equal(noRetryCalls, 1);
    assert.equal(res1.pipeline.status, 'failed');
    assert.doesNotMatch(res1.error.message, /已自动重试/);

    const threeTries = createNovelPipeline({ title: '允许三次尝试', executionMode: 'automatic', stageMaxAttempts: 3 });
    store.write(threeTries);
    let threeCalls = 0;
    const res3 = await runAutomaticNovelPipeline(threeTries, {
      store,
      retryDelayMs: 0,
      executeStage: async (pipeline, { retry }) => {
        threeCalls += 1;
        const running = retry ? retryNovelPipelineStage(pipeline) : startNovelPipelineStage(pipeline);
        if (threeCalls < 3) {
          const err = new Error(`第 ${threeCalls} 次失败`);
          const failed = failNovelPipelineStage(running, running.currentStage, err);
          store.write(failed);
          return { pipeline: failed, error: err };
        }
        const completed = completeNovelPipelineStage(running, running.currentStage, { output: `${running.currentStage}产物` });
        store.write(completed);
        return { pipeline: completed, error: null };
      }
    });
    assert.equal(res3.error, null);
    assert.equal(res3.pipeline.status, 'completed');
    assert.equal(res3.pipeline.stages.init.attempts, 3);
  });
});

test('non-retryable errors (provenance invalid, structure gate, 409, stopRequested) fail immediately without retrying', async () => {
  await withTempStore(async store => {
    const p1 = createNovelPipeline({ title: '不可重试错误码', executionMode: 'automatic', stageMaxAttempts: 3 });
    store.write(p1);
    let calls1 = 0;
    const out1 = await runAutomaticNovelPipeline(p1, {
      store,
      retryDelayMs: 0,
      executeStage: async pipeline => {
        calls1 += 1;
        const running = startNovelPipelineStage(pipeline);
        const err = Object.assign(new Error('来源校验失败'), { code: 'NOVEL_PIPELINE_ARTIFACT_INVALID', statusCode: 409 });
        const failed = failNovelPipelineStage(running, running.currentStage, err);
        store.write(failed);
        return { pipeline: failed, error: err };
      }
    });
    assert.equal(calls1, 1);
    assert.equal(out1.error.code, 'NOVEL_PIPELINE_ARTIFACT_INVALID');

    const p2 = createNovelPipeline({ title: '用户中途停止', executionMode: 'automatic', stageMaxAttempts: 3 });
    store.write(p2);
    let calls2 = 0;
    const out2 = await runAutomaticNovelPipeline(p2, {
      store,
      retryDelayMs: 0,
      executeStage: async pipeline => {
        calls2 += 1;
        const running = startNovelPipelineStage(pipeline);
        const err = new Error('连接中断');
        const failed = failNovelPipelineStage({ ...running, stopRequested: true }, running.currentStage, err);
        store.write(failed);
        return { pipeline: failed, error: err };
      }
    });
    assert.equal(calls2, 1);
    assert.equal(out2.pipeline.status, 'stopped');
    assert.equal(out2.error, null);
  });
});

test('UI exposes stageMaxAttempts selector defaulting to 2 and forwards overrides to server routes', () => {
  const html = fs.readFileSync(path.join(projectRoot, 'public', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(projectRoot, 'public', 'app.js'), 'utf8');
  const server = fs.readFileSync(path.join(projectRoot, 'server.mjs'), 'utf8');

  assert.match(html, /id="stageMaxAttempts"[\s\S]*value="2" selected/);
  assert.match(app, /stageMaxAttempts:\s*Number\.parseInt\(\$\('stageMaxAttempts'\)\?\.value \|\| '2', 10\) \|\| 2/);
  assert.match(app, /syncCustomSelect\(\$\('stageMaxAttempts'\)\)/);
  assert.match(app, /'stageMaxAttempts'/);
  assert.match(server, /updateNovelPipelineStageMaxAttempts/);
});
