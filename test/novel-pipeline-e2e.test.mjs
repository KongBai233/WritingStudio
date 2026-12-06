import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { discoverWritingSkills } from '../lib.mjs';
import {
  NovelPipelineStore,
  completeNovelPipelineStage,
  confirmNovelPipelineStage,
  createNovelPipeline,
  executeNovelPipelineStage,
  nextExecutableStage,
  startNovelPipelineStage
} from '../novel-pipeline.mjs';
import { runAutomaticNovelPipeline } from '../novel-pipeline-runner.mjs';

function validProse(minimum = 120) {
  let output = '';
  let step = 1;
  while ([...output].length < minimum) {
    output += `林逸沿墙走了${step}步，剑鞘贴着袖口，目光停在门缝的灯影上。`;
    step += 1;
  }
  return output;
}

function validRevisionProse(minimum = 120) {
  let output = '';
  let step = 1;
  while ([...output].length < minimum) {
    output += `林逸贴着砖墙挪过${step}块青砖，剑尖始终压住门缝里那道晃动的光。`;
    step += 1;
  }
  return output;
}

function validReview(chapter = 1) {
  return JSON.stringify({ chapter, summary: '未发现阻断性冲突。', issues: [], blockingIssues: [] });
}

function validOutline(chapter = 1) {
  return JSON.stringify({
    chapter,
    summary: '林逸沿墙接近院门，控制门缝以观察动静。',
    scenes: [{
      goal: '接近院门并观察动静。', motivation: '在不暴露位置的前提下确认门内情况。',
      conflict: '门缝里晃动的灯光可能暴露他的身影。', choice: '贴着砖墙移动，保持剑尖对准门缝。',
      outcome: '林逸控制了门缝处的光线，保持戒备。'
    }]
  });
}

function validVerification(chapter = 1) {
  return JSON.stringify({
    chapter, summary: '已核对正文与场景计划。', issueResults: [], newIssues: [],
    scores: { editorialQuality: 85, retentionPotential: 85 }, nextActions: [],
    sceneResults: [{
      id: 'S001', status: 'fulfilled', evidence: '剑尖始终压住门缝里那道晃动的光',
      change: '林逸在贴墙移动中保持对门缝的控制。', remainingProblem: ''
    }]
  });
}

function validSettlement(chapter = 1) {
  return JSON.stringify({
    chapter,
    summary: '林逸守住院门。',
    facts: ['追兵已经离开院外。'],
    characterChanges: [],
    plantedClues: [],
    resolvedClues: [],
    nextConstraints: ['林逸仍需确认追兵身份。']
  });
}

function validStageOutput(stage, chapter = 1, targetLength = 120) {
  if (stage === 'outline') return validOutline(chapter);
  if (stage === 'draft') return validProse(targetLength);
  if (stage === 'revision') return validRevisionProse(targetLength);
  if (stage === 'review') return validReview(chapter);
  if (stage === 'settle') return validSettlement(chapter);
  return `${stage} artifact`;
}

test('automatic runner persists all stages without confirmation calls', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'novel-pipeline-auto-e2e-'));
  try {
    const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
    const discoveredSkills = discoverWritingSkills('', { projectRoot });
    const store = new NovelPipelineStore(dir);
    const calledStages = [];
    const created = createNovelPipeline({
      title: '自动长篇',
      chapterNumber: 1,
      targetLength: 20,
      executionMode: 'automatic'
    }, { id: 'pipeline-auto-e2e', now: '2026-07-17T00:00:00.000Z' });
    store.write(created);

    const executeStage = async pipeline => {
      const running = startNovelPipelineStage(pipeline);
      store.write(running);
      const stage = running.currentStage;
      calledStages.push(stage);
      const result = await executeNovelPipelineStage(running, {
        discoveredSkills,
        modelCall: async prompt => prompt.includes('你是独立的中文网文章节终审编辑') ? validVerification(1) : validStageOutput(stage, 1, 20)
      });
      const completed = completeNovelPipelineStage(running, stage, result);
      store.write(completed);
      return { pipeline: completed, error: null };
    };

    const outcome = await runAutomaticNovelPipeline(created, { store, executeStage });
    assert.equal(outcome.pipeline.status, 'completed');
    assert.deepEqual(calledStages, ['init', 'architecture', 'outline', 'draft', 'review', 'revision', 'settle']);
    assert.equal(store.read(created.id).awaitingConfirmation, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a stop landing after the final stage completes cannot demote the finished pipeline', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'novel-pipeline-stop-race-'));
  try {
    const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
    const discoveredSkills = discoverWritingSkills('', { projectRoot });
    const store = new NovelPipelineStore(dir);
    const created = createNovelPipeline({
      title: '停止竞态',
      chapterNumber: 1,
      targetLength: 20,
      executionMode: 'automatic'
    }, { id: 'pipeline-stop-race', now: '2026-07-17T00:00:00.000Z' });
    store.write(created);

    const executeStage = async pipeline => {
      const running = startNovelPipelineStage(pipeline);
      store.write(running);
      const stage = running.currentStage;
      const result = await executeNovelPipelineStage(running, {
        discoveredSkills,
        modelCall: async prompt => prompt.includes('你是独立的中文网文章节终审编辑') ? validVerification(1) : validStageOutput(stage, 1, 20)
      });
      const completed = completeNovelPipelineStage(running, stage, result);
      // Simulate the user's stop request landing right after the final stage
      // finishes but before the runner loop re-reads the pipeline.
      store.write(stage === 'settle' ? { ...completed, stopRequested: true } : completed);
      return { pipeline: completed, error: null };
    };

    const outcome = await runAutomaticNovelPipeline(created, { store, executeStage });
    assert.equal(outcome.pipeline.status, 'completed');
    assert.equal(store.read(created.id).status, 'completed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a stop requested mid-run still halts the automatic pipeline', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'novel-pipeline-stop-midrun-'));
  try {
    const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
    const discoveredSkills = discoverWritingSkills('', { projectRoot });
    const store = new NovelPipelineStore(dir);
    const calledStages = [];
    const created = createNovelPipeline({
      title: '中途停止',
      chapterNumber: 1,
      targetLength: 20,
      executionMode: 'automatic'
    }, { id: 'pipeline-stop-midrun', now: '2026-07-17T00:00:00.000Z' });
    store.write(created);

    const executeStage = async pipeline => {
      const running = startNovelPipelineStage(pipeline);
      store.write(running);
      const stage = running.currentStage;
      calledStages.push(stage);
      const result = await executeNovelPipelineStage(running, {
        discoveredSkills,
        modelCall: async () => validStageOutput(stage, 1, 20)
      });
      const completed = completeNovelPipelineStage(running, stage, result);
      store.write(stage === 'outline' ? { ...completed, stopRequested: true } : completed);
      return { pipeline: completed, error: null };
    };

    const outcome = await runAutomaticNovelPipeline(created, { store, executeStage });
    assert.equal(outcome.pipeline.status, 'stopped');
    assert.equal(store.read(created.id).status, 'stopped');
    assert.deepEqual(calledStages, ['init', 'architecture', 'outline']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a stop requested while a stage becomes blocked still leaves the pipeline stopped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'novel-pipeline-stop-blocked-'));
  try {
    const store = new NovelPipelineStore(dir);
    const created = createNovelPipeline({
      title: '停止阻塞竞态',
      chapterNumber: 1,
      executionMode: 'automatic'
    }, { id: 'pipeline-stop-blocked' });
    store.write(created);

    const outcome = await runAutomaticNovelPipeline(created, {
      store,
      executeStage: async pipeline => {
        const running = startNovelPipelineStage(pipeline);
        const requested = { ...running, stopRequested: true };
        store.write(requested);
        const blocked = completeNovelPipelineStage(requested, running.currentStage, {
          output: '阶段输出',
          blockingIssues: ['缺少必要上下文']
        });
        store.write(blocked);
        return { pipeline: blocked, error: null };
      }
    });

    assert.equal(outcome.pipeline.status, 'stopped');
    assert.equal(outcome.pipeline.stopRequested, true);
    assert.equal(outcome.pipeline.currentStage, '');
    assert.equal(outcome.pipeline.nextStage, 'init');
    assert.equal(store.read(created.id).status, 'stopped');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('persisted pipeline survives reloads through three gates and the automatic tail', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'novel-pipeline-e2e-'));
  try {
    const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
    const discoveredSkills = discoverWritingSkills('', { projectRoot });
    const store = new NovelPipelineStore(dir);
    let pipeline = createNovelPipeline({
      projectPath: 'C:/Novels/Test',
      title: '测试长篇',
      chapterNumber: 1,
      targetLength: 100,
      brief: '严格按阶段推进。',
      sourceText: '世界规则：力量需要付出代价。'
    }, { id: 'pipeline-e2e', now: '2026-07-12T00:00:00.000Z' });
    store.write(pipeline);

    const modelCall = async prompt => {
      if (prompt.includes('你是独立的中文网文章节终审编辑')) return validVerification(1);
      if (prompt.includes('阶段：立项')) return '立项产物';
      if (prompt.includes('阶段：架构')) return '架构产物';
      if (prompt.includes('阶段：章纲')) return validOutline(1);
      if (prompt.includes('阶段：写章')) return validProse(100);
      if (prompt.includes('阶段：审查')) return validReview(1);
      if (prompt.includes('阶段：返修')) return validRevisionProse(100);
      if (prompt.includes('阶段：沉淀')) return validSettlement(1);
      throw new Error('unexpected prompt');
    };

    for (const expectedStage of ['init', 'architecture', 'outline', 'draft', 'review', 'revision', 'settle']) {
      pipeline = store.read(pipeline.id);
      assert.equal(nextExecutableStage(pipeline), expectedStage);
      pipeline = startNovelPipelineStage(pipeline);
      store.write(pipeline);
      const result = await executeNovelPipelineStage(store.read(pipeline.id), { discoveredSkills, modelCall });
      pipeline = completeNovelPipelineStage(store.read(pipeline.id), expectedStage, result);
      store.write(pipeline);
      if (['init', 'architecture', 'outline'].includes(expectedStage)) {
        assert.equal(store.read(pipeline.id).awaitingConfirmation, expectedStage);
        pipeline = confirmNovelPipelineStage(store.read(pipeline.id));
        store.write(pipeline);
      }
    }

    const completed = store.read(pipeline.id);
    assert.equal(completed.status, 'completed');
    assert.ok(completed.stages.revision.output.length >= 90);
    assert.equal(JSON.parse(completed.stages.settle.output).chapter, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
