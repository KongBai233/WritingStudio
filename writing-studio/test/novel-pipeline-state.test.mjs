import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  PIPELINE_STAGES,
  NovelPipelineStore,
  completeNovelPipelineStage,
  confirmNovelPipelineStage,
  createNovelPipeline,
  failNovelPipelineStage,
  findActiveNovelPipeline,
  findLatestCompletedSerialPipeline,
  findRecoverableNovelPipelines,
  novelPipelineMatchesProjectPath,
  nextExecutableStage,
  persistNovelPipelineStageOutput,
  requestNovelPipelineStop,
  recoverInterruptedNovelPipelines,
  resumeAutomaticNovelPipeline,
  retryNovelPipelineStage,
  startNovelPipelineStage,
  updateNovelPipelineSerialBatch
} from '../novel-pipeline.mjs';

test('pipeline identity matching requires the same normalized project path', () => {
  const pipeline = {
    projectPath: 'C:\\Novels\\Wushen\\',
    inputSnapshot: { projectPath: 'C:\\Novels\\Wushen\\' }
  };

  assert.equal(novelPipelineMatchesProjectPath(pipeline, 'c:/novels/wushen'), true);
  assert.equal(novelPipelineMatchesProjectPath(pipeline, 'C:/Novels/Wentian'), false);
  assert.equal(novelPipelineMatchesProjectPath(pipeline, ''), false);
});

test('pipeline identity matching preserves POSIX path case', () => {
  const pipeline = {
    projectPath: '/srv/Novels/Wushen',
    inputSnapshot: { projectPath: '/srv/Novels/Wushen' }
  };

  assert.equal(novelPipelineMatchesProjectPath(pipeline, '/srv/Novels/Wushen'), true);
  assert.equal(novelPipelineMatchesProjectPath(pipeline, '/srv/novels/wushen'), false);
});

test('automatic pipeline completes planning stages without confirmation gates', () => {
  let pipeline = createNovelPipeline(
    { title: '自动长篇', executionMode: 'automatic' },
    { id: 'pipeline-auto', now: '2026-07-17T00:00:00.000Z' }
  );
  pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), 'init', { output: '立项校验' });

  assert.equal(pipeline.executionMode, 'automatic');
  assert.equal(pipeline.awaitingConfirmation, '');
  assert.equal(pipeline.stages.init.status, 'completed');
  assert.equal(nextExecutableStage(pipeline), 'architecture');
});

test('blocking issues stop automatic pipeline before the next stage', () => {
  let pipeline = createNovelPipeline(
    { executionMode: 'automatic' },
    { id: 'pipeline-blocked', now: '2026-07-17T00:00:00.000Z' }
  );
  pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), 'init', {
    output: '发现冲突',
    blockingIssues: ['人物状态与既有事实冲突']
  });

  assert.equal(pipeline.status, 'blocked');
  assert.equal(pipeline.nextStage, 'init');
  assert.deepEqual(pipeline.blockingIssues, ['人物状态与既有事实冲突']);
  const retrying = retryNovelPipelineStage(pipeline);
  assert.equal(retrying.status, 'running');
  assert.equal(retrying.currentStage, 'init');
  assert.deepEqual(retrying.blockingIssues, []);
});

test('automatic pipeline stop preserves the next stage and can resume', () => {
  const created = createNovelPipeline(
    { executionMode: 'automatic' },
    { id: 'pipeline-stopped', now: '2026-07-17T00:00:00.000Z' }
  );
  const stopped = requestNovelPipelineStop(created);

  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.nextStage, 'init');
  assert.equal(stopped.stopRequested, true);
  const resumed = resumeAutomaticNovelPipeline(stopped);
  assert.equal(resumed.status, 'pending');
  assert.equal(resumed.nextStage, 'init');
  assert.equal(resumed.stopRequested, false);
});

test('a stage failure after a stop request remains stopped', () => {
  let pipeline = createNovelPipeline(
    { executionMode: 'automatic' },
    { id: 'pipeline-stop-during-failure', now: '2026-07-28T00:00:00.000Z' }
  );
  pipeline = startNovelPipelineStage(pipeline);
  pipeline = requestNovelPipelineStop(pipeline);
  pipeline = failNovelPipelineStage(pipeline, 'init', new Error('model failed while stopping'));

  assert.equal(pipeline.status, 'stopped');
  assert.equal(pipeline.stopRequested, true);
  assert.equal(pipeline.nextStage, 'init');
  assert.match(pipeline.stages.init.error, /model failed while stopping/);
});

test('stop request cannot roll a completed automatic pipeline back to stopped', () => {
  let pipeline = createNovelPipeline({ executionMode: 'automatic' }, { id: 'pipeline-complete-stop', now: '2026-07-17T00:00:00.000Z' });
  for (const stage of PIPELINE_STAGES) {
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output: `${stage} output` });
  }

  const unchanged = requestNovelPipelineStop(pipeline);
  assert.equal(unchanged.status, 'completed');
  assert.equal(unchanged.stopRequested, false);
  assert.equal(unchanged.nextStage, '');
});

test('novel pipeline enforces confirmation gates before architecture and outline', () => {
  const created = createNovelPipeline({ title: '九州武神', chapterNumber: 1 }, { id: 'pipeline-one', now: '2026-07-12T00:00:00.000Z' });
  assert.deepEqual(PIPELINE_STAGES, ['init', 'architecture', 'outline', 'draft', 'review', 'revision', 'settle']);
  assert.equal(nextExecutableStage(created), 'init');

  const running = startNovelPipelineStage(created);
  assert.equal(running.currentStage, 'init');
  assert.equal(running.stages.init.attempts, 1);

  const waiting = completeNovelPipelineStage(running, 'init', { output: '立项产物' });
  assert.equal(waiting.awaitingConfirmation, 'init');
  assert.equal(waiting.stages.init.status, 'awaiting_confirmation');
  assert.throws(() => startNovelPipelineStage(waiting), /请先确认立项阶段/);

  const confirmed = confirmNovelPipelineStage(waiting);
  assert.equal(confirmed.stages.init.status, 'confirmed');
  assert.equal(nextExecutableStage(confirmed), 'architecture');
});

test('novel pipeline automatically advances tail stages and completes after settle', () => {
  let pipeline = createNovelPipeline({}, { id: 'pipeline-tail', now: '2026-07-12T00:00:00.000Z' });
  for (const stage of ['init', 'architecture', 'outline']) {
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output: `${stage} output` });
    pipeline = confirmNovelPipelineStage(pipeline);
  }
  for (const stage of ['draft', 'review', 'revision', 'settle']) {
    assert.equal(nextExecutableStage(pipeline), stage);
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output: `${stage} output` });
  }
  assert.equal(pipeline.status, 'completed');
  assert.equal(pipeline.nextStage, '');
  assert.equal(pipeline.stages.revision.output, 'revision output');
});

test('failed stage can retry without losing confirmed outputs', () => {
  let pipeline = createNovelPipeline({}, { id: 'pipeline-retry', now: '2026-07-12T00:00:00.000Z' });
  pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), 'init', { output: 'keep this' });
  pipeline = confirmNovelPipelineStage(pipeline);
  pipeline = startNovelPipelineStage(pipeline);
  pipeline = failNovelPipelineStage(pipeline, 'architecture', new Error('temporary failure'));

  assert.equal(pipeline.status, 'failed');
  assert.equal(pipeline.stages.init.output, 'keep this');
  const retrying = retryNovelPipelineStage(pipeline);
  assert.equal(retrying.currentStage, 'architecture');
  assert.equal(retrying.stages.architecture.status, 'running');
  assert.equal(retrying.stages.architecture.attempts, 2);
  assert.equal(retrying.stages.init.output, 'keep this');
});

test('invalid artifact-chain failures are neither reused nor offered for recovery', () => {
  const input = {
    executionMode: 'automatic',
    projectPath: 'C:/novels/book',
    projectId: '11111111-1111-4111-8111-111111111111',
    title: '第002章',
    chapterNumber: 2,
    serialBatch: { id: 'serial-invalid-chain', total: 3, remaining: 2, nextChapter: 2, autoSave: true }
  };
  let pipeline = startNovelPipelineStage(createNovelPipeline(input, {
    id: 'pipeline-invalid-chain',
    now: '2026-08-02T00:00:00.000Z'
  }));
  const failure = Object.assign(new Error('流水线前置产物来源校验失败'), {
    code: 'NOVEL_PIPELINE_ARTIFACT_INVALID',
    statusCode: 409
  });
  pipeline = failNovelPipelineStage(pipeline, 'init', failure);

  assert.equal(pipeline.stages.init.errorCode, 'NOVEL_PIPELINE_ARTIFACT_INVALID');
  assert.equal(findActiveNovelPipeline([pipeline], input), null);
  assert.deepEqual(findRecoverableNovelPipelines([pipeline], {
    executionMode: 'automatic',
    projectPath: input.projectPath,
    projectId: input.projectId
  }), []);
});

test('pipeline store persists, finds active work and recovers interrupted running stages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'novel-pipeline-store-'));
  try {
    const store = new NovelPipelineStore(dir);
    const first = createNovelPipeline({ projectPath: 'C:/Novels/Book', title: 'Book', chapterNumber: 2 }, { id: 'pipeline-store', now: '2026-07-12T00:00:00.000Z' });
    store.write(first);
    assert.equal(store.read(first.id).title, 'Book');
    assert.equal(findActiveNovelPipeline(store.list(), { projectPath: 'c:\\novels\\book', title: 'Book', chapterNumber: '2' })?.id, first.id);

    store.write(startNovelPipelineStage(first));
    const recovered = recoverInterruptedNovelPipelines(store);
    assert.equal(recovered.length, 1);
    assert.equal(store.read(first.id).status, 'failed');
    assert.match(store.read(first.id).stages.init.error, /执行中断/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pipeline snapshots only allowed input fields and rejects unreasonable model context', () => {
  const pipeline = createNovelPipeline({
    title: '安全快照',
    targetLength: '8000',
    brief: '创作要求',
    runtime: { apiKey: 'must-not-persist' },
    apiKey: 'must-not-persist'
  }, { id: 'pipeline-safe-snapshot', now: '2026-07-12T00:00:00.000Z' });
  assert.equal(pipeline.inputSnapshot.brief, '创作要求');
  assert.equal(pipeline.inputSnapshot.rhythmProfile, 'connected');
  assert.equal('runtime' in pipeline.inputSnapshot, false);
  assert.equal('apiKey' in pipeline.inputSnapshot, false);
  assert.throws(() => createNovelPipeline({ sourceText: '字'.repeat(2_000_001) }), /故事设定过长/);
  assert.throws(() => createNovelPipeline({ targetLength: '200001' }), /目标字符数/);
});

test('rhythm profile is normalized, persisted, and participates in active-pipeline identity', () => {
  const balanced = createNovelPipeline({
    projectPath: 'C:/Novels/Rhythm',
    title: '节奏测试',
    rhythmProfile: 'balanced'
  }, { id: 'pipeline-rhythm-balanced' });

  assert.equal(balanced.inputSnapshot.rhythmProfile, 'balanced');
  assert.equal(createNovelPipeline({ rhythmProfile: 'unknown' }).inputSnapshot.rhythmProfile, 'connected');
  assert.equal(findActiveNovelPipeline([balanced], balanced.inputSnapshot)?.id, balanced.id);
  assert.equal(findActiveNovelPipeline([balanced], {
    ...balanced.inputSnapshot,
    rhythmProfile: 'connected'
  }), null);
});

test('publication assessment survives store recovery and later settlement unchanged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'novel-publication-assessment-'));
  try {
    const store = new NovelPipelineStore(dir);
    let pipeline = createNovelPipeline({
      executionMode: 'automatic',
      projectPath: 'C:/Novels/Assessment',
      rhythmProfile: 'connected'
    }, { id: 'pipeline-assessment', now: '2026-08-31T00:00:00.000Z' });
    for (const stage of ['init', 'architecture', 'outline', 'draft', 'review']) {
      pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output: `${stage} output` });
    }
    const publicationAssessment = {
      version: 1,
      status: 'needs_work',
      reasonCodes: ['unresolved_major_issues'],
      retryable: false,
      scores: { formatHealth: 92, editorialQuality: 71, retentionPotential: 76 },
      issues: [{ id: 'R001', severity: 'major', status: 'unresolved' }],
      revisionPasses: 2
    };
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), 'revision', {
      output: '最终返修正文',
      publicationAssessment
    });
    store.write(pipeline);

    const recovered = store.read(pipeline.id);
    assert.deepEqual(recovered.stages.revision.publicationAssessment, publicationAssessment);
    assert.equal(recovered.inputSnapshot.rhythmProfile, 'connected');

    const settled = completeNovelPipelineStage(startNovelPipelineStage(recovered), 'settle', { output: '{"summary":"沉淀"}' });
    assert.equal(settled.stages.revision.output, '最终返修正文');
    assert.deepEqual(settled.stages.revision.publicationAssessment, publicationAssessment);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pipeline store rejects the same id when it belongs to another project', () => {
  const dir = mkdtempSync(join(tmpdir(), 'novel-pipeline-id-isolation-'));
  try {
    const store = new NovelPipelineStore(dir);
    const pipelineA = createNovelPipeline({ projectPath: 'C:/Novels/Book-A' }, {
      id: 'pipeline-shared-id',
      now: '2026-07-25T00:00:00.000Z'
    });
    const pipelineB = createNovelPipeline({ projectPath: 'C:/Novels/Book-B' }, {
      id: 'pipeline-shared-id',
      now: '2026-07-25T00:00:01.000Z'
    });
    store.write(pipelineA);

    assert.throws(
      () => store.write(pipelineB),
      /pipeline|project|流水线|项目/i
    );
    assert.equal(store.read(pipelineA.id).projectPath, pipelineA.projectPath);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pipeline store does not reuse a stale fixed temporary path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'novel-pipeline-stale-temp-'));
  try {
    const store = new NovelPipelineStore(dir);
    const pipeline = createNovelPipeline({}, {
      id: 'pipeline-stale-temp',
      now: '2026-07-28T00:00:00.000Z'
    });
    mkdirSync(`${store.filePath(pipeline.id)}.tmp`);

    assert.doesNotThrow(() => store.write(pipeline));
    assert.equal(store.read(pipeline.id).id, pipeline.id);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pipeline snapshots preserve chapterSaveRoot without replacing projectPath', () => {
  const pipeline = createNovelPipeline({
    projectPath: 'C:/Novels/Wushen',
    chapterSaveRoot: 'D:/Writing/Exports',
    title: '九州武神'
  }, { id: 'pipeline-independent-save-root' });

  assert.equal(pipeline.projectPath, 'C:/Novels/Wushen');
  assert.equal(pipeline.inputSnapshot.projectPath, 'C:/Novels/Wushen');
  assert.equal(pipeline.inputSnapshot.chapterSaveRoot, 'D:/Writing/Exports');
});

test('revision auto-save uses chapterSaveRoot when configured', () => {
  const root = mkdtempSync(join(tmpdir(), 'novel-pipeline-save-scope-'));
  try {
    const projectPath = join(root, 'project');
    const chapterSaveRoot = join(root, 'chapter-output');
    mkdirSync(projectPath, { recursive: true });
    mkdirSync(chapterSaveRoot, { recursive: true });

    const customRootPipeline = createNovelPipeline({
      projectPath,
      chapterSaveRoot,
      title: '第001章',
      chapterNumber: 1,
      autoSaveChapter: true
    }, { id: 'pipeline-custom-save-root' });
    customRootPipeline.inputSnapshot.chapterSaveRoot = chapterSaveRoot;
    const customSaved = persistNovelPipelineStageOutput(customRootPipeline, 'revision', { output: '自定义目录正文' });
    assert.ok(customSaved.chapterSave.filePath.startsWith(chapterSaveRoot));
    assert.equal(existsSync(customSaved.chapterSave.filePath), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('revision auto-save falls back to projectPath without chapterSaveRoot', () => {
  const projectPath = mkdtempSync(join(tmpdir(), 'novel-pipeline-project-save-'));
  try {
    const pipeline = createNovelPipeline({
      projectPath,
      title: '第002章',
      chapterNumber: 2,
      autoSaveChapter: true
    }, { id: 'pipeline-project-save-root' });
    const saved = persistNovelPipelineStageOutput(pipeline, 'revision', { output: '项目目录正文' });
    assert.ok(saved.chapterSave.filePath.startsWith(projectPath));
    assert.equal(existsSync(saved.chapterSave.filePath), true);
  } finally {
    rmSync(projectPath, { recursive: true, force: true });
  }
});

test('recoverable lookup scopes by projectPath when projects share chapterSaveRoot', () => {
  const sharedSaveRoot = 'D:/Writing/Shared';
  const wushen = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/Novels/Wushen',
    chapterSaveRoot: sharedSaveRoot,
    serialBatch: { id: 'serial-wushen', total: 3, remaining: 2, nextChapter: 2 }
  }, { id: 'pipeline-wushen', now: '2026-07-24T10:00:00.000Z' });
  const wentian = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/Novels/Wentian',
    chapterSaveRoot: sharedSaveRoot,
    serialBatch: { id: 'serial-wentian', total: 3, remaining: 2, nextChapter: 2 }
  }, { id: 'pipeline-wentian', now: '2026-07-24T11:00:00.000Z' });
  wushen.status = 'failed';
  wentian.status = 'failed';

  assert.deepEqual(
    findRecoverableNovelPipelines([wushen, wentian], {
      executionMode: 'automatic',
      projectPath: 'C:/Novels/Wushen'
    }).map(pipeline => pipeline.id),
    ['pipeline-wushen']
  );
  assert.deepEqual(
    findRecoverableNovelPipelines([wushen, wentian], {
      executionMode: 'automatic',
      projectPath: sharedSaveRoot
    }),
    []
  );
});

test('active pipeline reuse requires the complete normalized writing input', () => {
  const existing = createNovelPipeline({
    projectPath: 'C:/novels/book',
    title: 'Book',
    chapterNumber: '1',
    sourceText: '旧故事设定',
    brief: '旧要求',
    chapterGoal: '旧章节目标',
    targetLength: '8000'
  }, { id: 'pipeline-input-fingerprint', now: '2026-07-12T00:00:00.000Z' });

  assert.equal(findActiveNovelPipeline([existing], {
    projectPath: 'C:/novels/book',
    title: 'Book',
    chapterNumber: '1',
    sourceText: '完全不同的新故事设定',
    brief: '新要求',
    chapterGoal: '新章节目标',
    targetLength: '3000'
  }), null);
  assert.equal(findActiveNovelPipeline([existing], existing.inputSnapshot)?.id, existing.id);
});

test('active pipeline reuse ignores the save-only preference', () => {
  const existing = createNovelPipeline({
    projectPath: 'C:/novels/book',
    title: 'Book',
    chapterNumber: '2',
    chapterGoal: '继续主线',
    autoSaveChapter: false,
    executionMode: 'automatic'
  }, { id: 'pipeline-save-preference', now: '2026-07-20T00:00:00.000Z' });
  existing.inputFingerprint = 'legacy-save-aware-fingerprint';

  assert.equal(findActiveNovelPipeline([existing], {
    ...existing.inputSnapshot,
    autoSaveChapter: true,
    executionMode: 'automatic'
  })?.id, existing.id);
});

test('active pipeline reuse requires the same serial batch identity', () => {
  const baseInput = {
    projectPath: 'C:/novels/book',
    projectId: '11111111-1111-4111-8111-111111111111',
    title: '第001章',
    chapterNumber: '1',
    targetLength: '8000',
    executionMode: 'automatic'
  };
  const single = createNovelPipeline(baseInput, {
    id: 'pipeline-single-active',
    now: '2026-07-28T00:00:00.000Z'
  });
  const serial = createNovelPipeline({
    ...baseInput,
    serialBatch: { id: 'serial-a', total: 3, remaining: 3, nextChapter: 1, autoSave: true }
  }, {
    id: 'pipeline-serial-active',
    now: '2026-07-28T00:00:01.000Z'
  });

  assert.equal(findActiveNovelPipeline([single], {
    ...baseInput,
    autoSaveChapter: true,
    serialBatch: { id: 'serial-a', total: 3, remaining: 3, nextChapter: 1, autoSave: true }
  }), null, 'a single-chapter pipeline must not absorb a serial batch');
  assert.equal(findActiveNovelPipeline([serial], {
    ...baseInput,
    serialBatch: { id: 'serial-b', total: 3, remaining: 3, nextChapter: 1, autoSave: true }
  }), null, 'one serial batch must not absorb another batch');
  assert.equal(findActiveNovelPipeline([serial], {
    ...baseInput,
    serialBatch: { id: 'serial-a', total: 3, remaining: 2, nextChapter: 1, autoSave: true }
  })?.id, serial.id, 'the same batch may reuse its active chapter pipeline');
});

test('automatic requests never reuse legacy manual pipelines', () => {
  const manual = createNovelPipeline({
    projectPath: 'C:/novels/book',
    title: 'Book',
    chapterNumber: '1'
  }, { id: 'pipeline-manual-mode', now: '2026-07-17T00:00:00.000Z' });

  assert.equal(findActiveNovelPipeline([manual], {
    ...manual.inputSnapshot,
    executionMode: 'automatic'
  }), null);
});

test('automatic serial pipeline persists batch metadata and can adopt a legacy pipeline', () => {
  const created = createNovelPipeline({
    executionMode: 'automatic',
    title: '第002章',
    chapterNumber: 2,
    serialBatch: {
      id: 'serial-demo',
      total: 3,
      remaining: 2,
      nextChapter: 2,
      autoSave: true
    }
  }, { id: 'pipeline-serial-metadata', now: '2026-07-20T00:00:00.000Z' });

  assert.deepEqual(created.serialBatch, {
    id: 'serial-demo',
    total: 3,
    remaining: 2,
    nextChapter: 2,
    autoSave: true
  });

  const legacy = createNovelPipeline({ executionMode: 'automatic', chapterNumber: 2 }, { id: 'pipeline-legacy-serial' });
  const adopted = updateNovelPipelineSerialBatch(legacy, {
    id: 'serial-migrated',
    total: 3,
    remaining: 2,
    nextChapter: 2,
    autoSave: true
  });
  assert.deepEqual(adopted.serialBatch, {
    id: 'serial-migrated',
    total: 3,
    remaining: 2,
    nextChapter: 2,
    autoSave: true
  });
  assert.equal(adopted.inputSnapshot.autoSaveChapter, true);
});

test('serial batch progress cannot move backward within the same batch', () => {
  const pipeline = createNovelPipeline({
    executionMode: 'automatic',
    chapterNumber: 3,
    serialBatch: {
      id: 'serial-monotonic',
      total: 5,
      remaining: 3,
      nextChapter: 3,
      autoSave: true
    }
  }, { id: 'pipeline-serial-monotonic' });

  assert.throws(() => updateNovelPipelineSerialBatch(pipeline, {
    id: 'serial-monotonic',
    total: 5,
    remaining: 4,
    nextChapter: 2,
    autoSave: true
  }), /\u8fde\u8f7d\u8fdb\u5ea6.*\u56de\u9000/);
  assert.throws(() => updateNovelPipelineSerialBatch(pipeline, {
    id: 'another-batch',
    total: 5,
    remaining: 2,
    nextChapter: 4,
    autoSave: true
  }), /\u6279\u6b21/);

  const advanced = updateNovelPipelineSerialBatch(pipeline, {
    id: 'serial-monotonic',
    total: 5,
    remaining: 2,
    nextChapter: 4,
    autoSave: false
  });
  assert.equal(advanced.serialBatch.remaining, 2);
  assert.equal(advanced.serialBatch.nextChapter, 4);
  assert.equal(advanced.serialBatch.autoSave, false);
});

test('a pipeline without a batch id is not persisted as a serial batch', () => {
  const singleChapter = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/book',
    chapterNumber: 1
  }, { id: 'pipeline-single-chapter' });

  assert.equal(singleChapter.serialBatch, null);
});

test('recoverable pipeline listing returns the newest unfinished automatic chapter', () => {
  const older = createNovelPipeline({ executionMode: 'automatic', title: '旧章节' }, {
    id: 'pipeline-recoverable-old',
    now: '2026-07-19T00:00:00.000Z'
  });
  const newest = createNovelPipeline({
    executionMode: 'automatic',
    title: '第002章',
    chapterNumber: 2,
    serialBatch: { id: 'serial-demo', total: 3, remaining: 2, nextChapter: 2, autoSave: true }
  }, {
    id: 'pipeline-recoverable-new',
    now: '2026-07-20T00:00:00.000Z'
  });
  newest.status = 'failed';
  newest.currentStage = 'draft';
  newest.nextStage = 'draft';

  assert.deepEqual(
    findRecoverableNovelPipelines([older, newest], { executionMode: 'automatic' }).map(item => item.id),
    ['pipeline-recoverable-new']
  );
  assert.deepEqual(
    findRecoverableNovelPipelines([newest], { executionMode: 'manual' }),
    []
  );
});

test('a retried older batch cannot replace a newer completed serial batch', () => {
  const older = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/book',
    chapterNumber: 1,
    serialBatch: { id: 'serial-old', total: 3, remaining: 3, nextChapter: 1, autoSave: true }
  }, {
    id: 'pipeline-old-blocked',
    now: '2026-07-20T13:00:00.000Z'
  });
  older.status = 'blocked';
  older.updatedAt = '2026-07-21T17:00:00.000Z';

  const completed = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/book',
    chapterNumber: 3,
    serialBatch: { id: 'serial-new', total: 3, remaining: 1, nextChapter: 3, autoSave: true }
  }, {
    id: 'pipeline-new-completed',
    now: '2026-07-21T16:00:00.000Z'
  });
  completed.status = 'completed';

  assert.deepEqual(
    findRecoverableNovelPipelines([older, completed], {
      executionMode: 'automatic',
      projectPath: 'C:/novels/book'
    }),
    []
  );
});

test('a completed batch only suppresses stale work from the same project', () => {
  const interrupted = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/other-book',
    chapterNumber: 2,
    serialBatch: { id: 'serial-other', total: 3, remaining: 2, nextChapter: 2, autoSave: true }
  }, {
    id: 'pipeline-other-interrupted',
    now: '2026-07-21T15:00:00.000Z'
  });
  interrupted.status = 'failed';

  const completed = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/book',
    chapterNumber: 3,
    serialBatch: { id: 'serial-book', total: 3, remaining: 1, nextChapter: 3, autoSave: true }
  }, {
    id: 'pipeline-book-completed',
    now: '2026-07-21T16:00:00.000Z'
  });
  completed.status = 'completed';

  assert.deepEqual(
    findRecoverableNovelPipelines([interrupted, completed], { executionMode: 'automatic' }).map(item => item.id),
    ['pipeline-other-interrupted']
  );
});

test('server-side serial recovery ignores unfinished pipelines without batch metadata', () => {
  const legacy = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/legacy-book',
    chapterNumber: 1
  }, {
    id: 'pipeline-legacy-unbatched',
    now: '2026-07-21T17:00:00.000Z'
  });
  legacy.status = 'blocked';

  assert.deepEqual(
    findRecoverableNovelPipelines([legacy], { executionMode: 'automatic' }),
    []
  );
});

test('a newer interrupted chapter remains recoverable after an earlier completed chapter', () => {
  const completed = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/book',
    chapterNumber: 1,
    serialBatch: { id: 'serial-current', total: 3, remaining: 3, nextChapter: 1, autoSave: true }
  }, {
    id: 'pipeline-completed-chapter-1',
    now: '2026-07-21T15:00:00.000Z'
  });
  completed.status = 'completed';

  const interrupted = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/book',
    chapterNumber: 2,
    serialBatch: { id: 'serial-current', total: 3, remaining: 2, nextChapter: 2, autoSave: true }
  }, {
    id: 'pipeline-interrupted-chapter-2',
    now: '2026-07-21T16:00:00.000Z'
  });
  interrupted.status = 'failed';

  assert.deepEqual(
    findRecoverableNovelPipelines([completed, interrupted], { executionMode: 'automatic' }).map(item => item.id),
    ['pipeline-interrupted-chapter-2']
  );
});

test('latest completed serial lookup follows creation order and project scope', () => {
  const older = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/book',
    chapterNumber: 2,
    serialBatch: { id: 'serial-book', total: 3, remaining: 2, nextChapter: 2, autoSave: true }
  }, {
    id: 'pipeline-completed-2',
    now: '2026-07-21T15:00:00.000Z'
  });
  older.status = 'completed';
  older.updatedAt = '2026-07-21T18:00:00.000Z';

  const newest = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/book',
    chapterNumber: 3,
    serialBatch: { id: 'serial-book', total: 3, remaining: 1, nextChapter: 3, autoSave: true }
  }, {
    id: 'pipeline-completed-3',
    now: '2026-07-21T16:00:00.000Z'
  });
  newest.status = 'completed';

  const otherProject = createNovelPipeline({
    executionMode: 'automatic',
    projectPath: 'C:/novels/other-book',
    chapterNumber: 9,
    serialBatch: { id: 'serial-other', total: 9, remaining: 1, nextChapter: 9, autoSave: true }
  }, {
    id: 'pipeline-other-completed',
    now: '2026-07-21T17:00:00.000Z'
  });
  otherProject.status = 'completed';

  assert.equal(findLatestCompletedSerialPipeline([older, newest, otherProject], {
    executionMode: 'automatic',
    projectPath: 'C:/novels/book'
  })?.id, 'pipeline-completed-3');
});
