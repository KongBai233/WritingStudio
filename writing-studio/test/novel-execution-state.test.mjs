import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const moduleUrl = new URL('../public/novel-execution-state.mjs', import.meta.url);

test('project identity preserves case for case-sensitive paths', async () => {
  const { normalizeNovelProjectPath } = await import(moduleUrl);

  assert.equal(
    normalizeNovelProjectPath('C:\\Novels\\Book-A\\'),
    normalizeNovelProjectPath('c:/novels/book-a'),
    'Windows drive paths should remain case-insensitive'
  );
  assert.notEqual(
    normalizeNovelProjectPath('/srv/Novels/Book-A'),
    normalizeNovelProjectPath('/srv/novels/book-a'),
    'POSIX paths that differ by case must remain different projects'
  );
});

test('the same path with a different project generation resets the session', async () => {
  const { shouldResetNovelProjectSession } = await import(moduleUrl);

  assert.equal(shouldResetNovelProjectSession({
    requestedProjectPath: 'C:\\Novels\\Book',
    requestedProjectId: '22222222-2222-4222-8222-222222222222',
    loadedProjectPath: 'C:\\Novels\\Book',
    loadedProjectId: '11111111-1111-4111-8111-111111111111'
  }), true);
});

test('a pipeline with contradictory project owners is never accepted or restored', async () => {
  const {
    novelPipelineMatchesProject,
    recoverSerialExecutionStateFromPipeline
  } = await import(moduleUrl);
  const pipeline = {
    id: 'pipeline-cross-project',
    executionMode: 'automatic',
    status: 'failed',
    projectPath: 'C:\\Novels\\A',
    projectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    inputSnapshot: {
      projectPath: 'C:\\Novels\\B',
      projectId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      sourceText: 'PROJECT_B_ONLY'
    },
    serialBatch: { id: 'serial-cross-project', total: 3, remaining: 2, nextChapter: 2 }
  };

  assert.equal(
    novelPipelineMatchesProject(
      pipeline,
      'C:\\Novels\\A',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    ),
    false
  );
  assert.equal(recoverSerialExecutionStateFromPipeline(pipeline), null);
});

test('project operations and serial snapshots retain the project generation id', async () => {
  const {
    createNovelProjectOperation,
    createSerialExecutionState,
    novelProjectOperationMatches,
    restoreSerialExecutionSnapshot,
    serializeSerialExecution
  } = await import(moduleUrl);
  const projectPath = 'C:\\Novels\\Book';
  const projectId = '11111111-1111-4111-8111-111111111111';
  const owner = createNovelProjectOperation({ projectPath, projectId, projectEpoch: 9 });

  assert.equal(novelProjectOperationMatches(owner, { projectPath, projectId, projectEpoch: 9 }), true);
  assert.equal(novelProjectOperationMatches(owner, {
    projectPath,
    projectId: '22222222-2222-4222-8222-222222222222',
    projectEpoch: 9
  }), false);

  const restored = restoreSerialExecutionSnapshot(serializeSerialExecution(createSerialExecutionState({
    count: 3,
    projectPath,
    projectId
  })));
  assert.equal(restored.projectId, projectId);
});

test('same-project reread replaces stale mounted source context', async () => {
  const { mountLocalImportContext } = await import(moduleUrl);
  const latest = 'LOCAL PROJECT BLOCK v2';

  assert.equal(
    mountLocalImportContext('LOCAL PROJECT BLOCK v1\n\nSTALE GENERATED CONTENT', latest, 'read'),
    latest
  );
});

test('manual local append is idempotent for the same import block', async () => {
  const { mountLocalImportContext } = await import(moduleUrl);
  const block = 'LOCAL PROJECT BLOCK';
  const once = mountLocalImportContext('MANUAL NOTES', block, 'append');
  const twice = mountLocalImportContext(once, block, 'append');

  assert.equal(twice.split(block).length - 1, 1);
  assert.equal(twice, once);
});

test('manual local append replaces an older marked project block after files change', async () => {
  const { mountLocalImportContext } = await import(moduleUrl);
  const oldBlock = '【从本地路径读取的当前项目资料】\n路径：C:\\Novels\\Book\nOLD CANON\n【本地项目资料结束】';
  const newBlock = '【从本地路径读取的当前项目资料】\n路径：C:\\Novels\\Book\nNEW CANON\n【本地项目资料结束】';

  assert.equal(
    mountLocalImportContext(`MANUAL NOTES\n\n${oldBlock}`, newBlock, 'append'),
    `MANUAL NOTES\n\n${newBlock}`
  );
});

test('automatic novel import prefers planning context even when project metadata exists', async () => {
  const { selectLocalImportContent } = await import(moduleUrl);
  const result = {
    projectInfo: { kind: 'writing-studio-novel' },
    planningContent: 'WUSHEN CANON ONLY',
    content: 'WUSHEN CANON ONLY\nWENTIAN CONTAMINATED CHAPTER'
  };

  assert.equal(selectLocalImportContent(result), 'WUSHEN CANON ONLY');
  assert.equal(selectLocalImportContent(result, { includeAll: true }), result.content);
});

test('serial context keeps only the latest previous-chapter handoff', async () => {
  const { advanceSerialChapterContext } = await import(moduleUrl);
  let context = { sourceText: 'CANON CONTEXT' };
  context = advanceSerialChapterContext(context, {
    nextChapter: 2,
    previousOutput: 'CHAPTER ONE BODY',
    saved: true,
    projectName: 'Demo'
  });
  context = advanceSerialChapterContext(context, {
    nextChapter: 3,
    previousOutput: 'CHAPTER TWO BODY',
    saved: true,
    projectName: 'Demo'
  });

  assert.equal((context.sourceText.match(/用于连续创作承接/g) || []).length, 1);
  assert.doesNotMatch(context.sourceText, /CHAPTER ONE BODY/);
  assert.match(context.sourceText, /CHAPTER TWO BODY/);
  assert.match(context.sourceText, /CANON CONTEXT/);
});

test('serial context refreshes chapter metadata on every advance', async () => {
  const { advanceSerialChapterContext } = await import(moduleUrl);
  const next = advanceSerialChapterContext({
    sourceText: 'CANON CONTEXT',
    chapterNumber: '5',
    title: '第005章',
    brief: '你正在续写兼容小说项目《九州武神》第005章。',
    chapterGoal: '继续第005章'
  }, {
    nextChapter: 6,
    previousOutput: 'CHAPTER FIVE BODY',
    saved: false,
    projectName: '九州武神'
  });

  assert.equal(next.chapterNumber, '6');
  assert.equal(next.title, '第006章');
  assert.match(next.brief, /《九州武神》第006章/);
  assert.doesNotMatch(next.brief, /第005章/);
  assert.match(next.chapterGoal, /第006章/);
  assert.doesNotMatch(next.chapterGoal, /第005章/);
});

test('serial context retains the last valid handoff when no replacement output exists', async () => {
  const { advanceSerialChapterContext } = await import(moduleUrl);
  const sourceText = 'CANON CONTEXT\n\n---\n\n【上一章已保存输出，用于连续创作承接】\nLAST VALID CHAPTER';
  const next = advanceSerialChapterContext({ sourceText }, {
    nextChapter: 7,
    previousOutput: '',
    projectName: 'Demo'
  });

  assert.equal(next.sourceText, sourceText);
});

test('serial context replaces the legacy next-chapter handoff marker', async () => {
  const { advanceSerialChapterContext } = await import(moduleUrl);
  const next = advanceSerialChapterContext({
    sourceText: 'CANON CONTEXT\n\n---\n\n【上一章输出，用于下一章承接】\nLEGACY CHAPTER'
  }, {
    nextChapter: 3,
    previousOutput: 'LATEST CHAPTER',
    saved: true,
    projectName: 'Demo'
  });

  assert.doesNotMatch(next.sourceText, /LEGACY CHAPTER|用于下一章承接/);
  assert.match(next.sourceText, /LATEST CHAPTER/);
});

test('serial execution state survives failure, stop, resume and reload', async () => {
  assert.equal(existsSync(fileURLToPath(moduleUrl)), true, 'execution state module should exist');
  const {
    createSerialExecutionState,
    failSerialExecution,
    restoreSerialExecutionSnapshot,
    resumeSerialExecution,
    serializeSerialExecution,
    stopSerialExecution
  } = await import(moduleUrl);

  const started = createSerialExecutionState({
    count: 3,
    nextChapter: 7,
    engineKey: 'long-novel-writer',
    autoSave: false,
    context: { localPath: 'C:\\Novels\\demo', sourceText: '故事设定' }
  });
  const failed = failSerialExecution(started, '模型超时');
  assert.deepEqual(
    { active: failed.active, status: failed.status, remaining: failed.remaining, nextChapter: failed.nextChapter, error: failed.error },
    { active: false, status: 'failed', remaining: 3, nextChapter: 7, error: '模型超时' }
  );

  const resumed = resumeSerialExecution(restoreSerialExecutionSnapshot(serializeSerialExecution(failed)));
  assert.equal(resumed.active, true);
  assert.equal(resumed.status, 'running');
  assert.equal(resumed.engineKey, 'long-novel-writer');
  assert.equal(resumed.context.localPath, 'C:\\Novels\\demo');

  const stopped = stopSerialExecution(resumed);
  assert.equal(stopped.active, false);
  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.remaining, 3);
});

test('serial execution snapshot retains a compact pending chapter', async () => {
  assert.equal(existsSync(fileURLToPath(moduleUrl)), true, 'execution state module should exist');
  const { compactNovelRunResult, restoreSerialExecutionSnapshot, serializeSerialExecution } = await import(moduleUrl);
  const pendingResult = compactNovelRunResult({
    output: '第七章正文',
    score: { total: 88 },
    review: { suggestions: ['增强冲突'] },
    input: {
      novelAction: 'workflow:long-novel-writer:chapter',
      projectPath: 'C:\\Novels\\demo',
      projectId: '11111111-1111-4111-8111-111111111111',
      apiKey: 'must-not-persist',
      sourceText: 'large input'
    },
    projectSourceReference: { version: 1, kind: 'history-output', id: 'task-7' },
    history: { id: 'task-7', prompt: 'must-not-persist' }
  });
  const restored = restoreSerialExecutionSnapshot(serializeSerialExecution({
    active: true,
    status: 'awaiting_save',
    remaining: 2,
    nextChapter: 7,
    engineKey: 'long-novel-writer',
    stageKey: 'maintenance',
    autoPolishSave: false,
    context: {},
    pendingResult,
    pendingReady: true
  }));

  assert.equal(restored.pendingResult.output, '第七章正文');
  assert.equal(restored.pendingResult.input.novelAction, 'workflow:long-novel-writer:chapter');
  assert.equal(restored.pendingResult.input.apiKey, undefined);
  assert.equal(restored.pendingResult.history.id, 'task-7');
  assert.equal(restored.pendingResult.history.prompt, undefined);
  assert.deepEqual(restored.pendingResult.projectSourceReference, {
    version: 1,
    kind: 'history-output',
    id: 'task-7'
  });
  assert.equal(restored.pendingReady, true);
});

test('automatic pending chapters retain a trusted pipeline handoff across reload', async () => {
  const { compactNovelRunResult, restoreSerialExecutionSnapshot, serializeSerialExecution } = await import(moduleUrl);
  const projectPath = 'C:\\Novels\\demo';
  const projectId = '11111111-1111-4111-8111-111111111111';
  const projectIdentity = `c:/novels/demo#${projectId}`;
  const pendingResult = compactNovelRunResult({
    output: '第八章自动流水线正文',
    input: { projectPath, projectId, novelAction: 'serialChapters' },
    pipeline: {
      id: 'pipeline-automatic-8',
      status: 'completed',
      projectPath,
      projectId,
      projectIdentity,
      inputFingerprint: 'automatic-input-fingerprint',
      inputSnapshot: { projectPath, projectId, projectIdentity },
      stages: {
        revision: {
          status: 'completed',
          output: '第八章自动流水线正文',
          artifactProvenance: {
            version: 1,
            pipelineId: 'pipeline-automatic-8',
            projectIdentity,
            inputFingerprint: 'automatic-input-fingerprint',
            stage: 'revision'
          }
        }
      }
    }
  });
  const restored = restoreSerialExecutionSnapshot(serializeSerialExecution({
    active: true,
    status: 'awaiting_save',
    remaining: 2,
    nextChapter: 8,
    engineKey: 'automatic',
    projectPath,
    projectId,
    context: { localPath: projectPath },
    pendingResult,
    pendingReady: true
  }));

  assert.deepEqual(restored.pendingResult.projectSourceReference, {
    version: 1,
    kind: 'pipeline-revision',
    id: 'pipeline-automatic-8'
  });
});

test('project source references follow only results owned by the current project', async () => {
  const { novelProjectSourceReferenceFromResult } = await import(moduleUrl);
  const owner = {
    projectPath: 'C:\\Novels\\demo',
    projectId: '11111111-1111-4111-8111-111111111111'
  };
  const historyResult = {
    input: { ...owner },
    projectSourceReference: { version: 1, kind: 'history-output', id: 'task-7' }
  };
  const pipelineResult = {
    input: { ...owner },
    pipeline: {
      id: 'pipeline-7',
      status: 'completed',
      projectPath: owner.projectPath,
      projectId: owner.projectId,
      projectIdentity: 'c:/novels/demo#11111111-1111-4111-8111-111111111111',
      inputFingerprint: 'current-input-fingerprint',
      inputSnapshot: {
        ...owner,
        projectIdentity: 'c:/novels/demo#11111111-1111-4111-8111-111111111111'
      },
      stages: {
        revision: {
          status: 'completed',
          output: '当前流水线返修正文',
          artifactProvenance: {
            version: 1,
            pipelineId: 'pipeline-7',
            projectIdentity: 'c:/novels/demo#11111111-1111-4111-8111-111111111111',
            inputFingerprint: 'current-input-fingerprint',
            stage: 'revision'
          }
        }
      }
    }
  };

  assert.deepEqual(novelProjectSourceReferenceFromResult(historyResult, owner), historyResult.projectSourceReference);
  assert.deepEqual(novelProjectSourceReferenceFromResult(pipelineResult, owner), {
    version: 1,
    kind: 'pipeline-revision',
    id: 'pipeline-7'
  });
  for (const mutate of [
    candidate => { delete candidate.pipeline.stages.revision.artifactProvenance; },
    candidate => { candidate.pipeline.stages.revision.artifactProvenance.pipelineId = 'pipeline-foreign'; },
    candidate => { candidate.pipeline.stages.revision.artifactProvenance.inputFingerprint = 'foreign-input'; },
    candidate => { candidate.pipeline.stages.revision.output = ''; }
  ]) {
    const candidate = structuredClone(pipelineResult);
    mutate(candidate);
    assert.equal(novelProjectSourceReferenceFromResult(candidate, owner), null);
  }
  assert.equal(novelProjectSourceReferenceFromResult(historyResult, {
    ...owner,
    projectId: '22222222-2222-4222-8222-222222222222'
  }), null);
});

test('only non-empty model output can complete a workflow stage', async () => {
  assert.equal(existsSync(fileURLToPath(moduleUrl)), true, 'execution state module should exist');
  const { isSuccessfulNovelResult } = await import(moduleUrl);
  assert.equal(isSuccessfulNovelResult(null), false);
  assert.equal(isSuccessfulNovelResult({ output: '   ' }), false);
  assert.equal(isSuccessfulNovelResult({ output: '正文' }), true);
});

test('a failed automatic pipeline marks the restored serial batch as failed', async () => {
  const { createSerialExecutionState, reconcileSerialExecutionWithPipeline } = await import(moduleUrl);
  const running = createSerialExecutionState({ count: 3, nextChapter: 7, engineKey: 'automatic' });
  const failed = reconcileSerialExecutionWithPipeline(running, {
    status: 'failed',
    currentStage: 'draft',
    stages: { draft: { error: '模型超时' } }
  });

  assert.equal(failed.active, false);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.remaining, 3);
  assert.equal(failed.nextChapter, 7);
  assert.equal(failed.error, '模型超时');
});

test('a stopped automatic pipeline keeps the restored serial batch resumable', async () => {
  const { createSerialExecutionState, reconcileSerialExecutionWithPipeline } = await import(moduleUrl);
  const running = createSerialExecutionState({ count: 2, nextChapter: 4, engineKey: 'automatic' });
  const stopped = reconcileSerialExecutionWithPipeline(running, { status: 'stopped' });

  assert.equal(stopped.active, false);
  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.remaining, 2);
  assert.equal(stopped.nextChapter, 4);
});

test('a stopped legacy batch records its completed stage without restarting', async () => {
  const {
    canContinueSerialExecution,
    createSerialExecutionState,
    recordSerialStageCompletion,
    resumeSerialExecution,
    stopSerialExecution
  } = await import(moduleUrl);
  const stopped = stopSerialExecution(createSerialExecutionState({
    count: 2,
    nextChapter: 4,
    engineKey: 'long-novel-writer'
  }));
  const recorded = recordSerialStageCompletion(stopped, {
    stageKey: 'chapter',
    nextStage: 'maintenance',
    result: { output: '第四章正文', input: { novelAction: 'workflow:long-novel-writer:chapter' } }
  });

  assert.equal(recorded.active, false);
  assert.equal(recorded.status, 'stopped');
  assert.equal(recorded.stageKey, 'maintenance');
  assert.equal(recorded.pendingResult.output, '第四章正文');
  assert.equal(canContinueSerialExecution(recorded), false);
  assert.equal(canContinueSerialExecution(resumeSerialExecution(recorded)), true);
});

test('a completed chapter becomes a persisted pending save before autosave starts', async () => {
  const {
    createSerialExecutionState,
    prepareSerialResultForSave,
    restoreSerialExecutionSnapshot,
    serializeSerialExecution
  } = await import(moduleUrl);
  const running = createSerialExecutionState({ count: 2, nextChapter: 4, engineKey: 'automatic' });
  const pending = prepareSerialResultForSave(running, {
    output: '第四章正文',
    input: { novelAction: 'serialChapters' }
  });
  const restored = restoreSerialExecutionSnapshot(serializeSerialExecution(pending));

  assert.equal(restored.active, true);
  assert.equal(restored.status, 'awaiting_save');
  assert.equal(restored.pendingReady, true);
  assert.equal(restored.pendingResult.output, '第四章正文');
  assert.equal(restored.remaining, 2);
  assert.equal(restored.nextChapter, 4);
});

test('service-restart interruptions remain failed until the user explicitly resumes', async () => {
  const { createSerialExecutionState, reconcileSerialExecutionWithPipeline, resumeSerialExecution } = await import(moduleUrl);
  const state = createSerialExecutionState({ count: 3, nextChapter: 2, engineKey: 'automatic' });
  const interrupted = {
    status: 'failed',
    stopRequested: false,
    currentStage: 'outline',
    nextStage: 'outline',
    stages: { outline: { error: '服务重启导致阶段执行中断，可重试当前阶段' } }
  };

  const restored = reconcileSerialExecutionWithPipeline(state, interrupted);
  assert.equal(restored.active, false);
  assert.equal(restored.status, 'failed');
  assert.match(restored.error, /服务重启/);

  const resumed = resumeSerialExecution(restored);
  assert.equal(resumed.active, true);
  assert.equal(resumed.status, 'running');
});

test('automatic serial snapshots retain their pipeline id for reload recovery', async () => {
  const { createSerialExecutionState, restoreSerialExecutionSnapshot, serializeSerialExecution } = await import(moduleUrl);
  const started = createSerialExecutionState({
    count: 3,
    nextChapter: 2,
    engineKey: 'automatic',
    pipelineId: 'pipeline-chapter-2',
    projectPath: 'C:\\Novels\\Book'
  });

  const restored = restoreSerialExecutionSnapshot(serializeSerialExecution(started));

  assert.equal(restored.pipelineId, 'pipeline-chapter-2');
  assert.equal(restored.projectPath, 'C:\\Novels\\Book');
});

test('serial recovery retains prose rhythm and server publication assessment', async () => {
  const {
    compactNovelRunResult,
    recoverSerialExecutionStateFromPipeline
  } = await import(moduleUrl);
  const publicationAssessment = {
    version: 1,
    status: 'needs_work',
    reasonCodes: ['verification_unavailable'],
    retryable: true
  };
  const pipeline = {
    id: 'pipeline-quality-recovery',
    status: 'failed',
    executionMode: 'automatic',
    projectPath: 'C:\\Novels\\Quality',
    projectId: '11111111-1111-4111-8111-111111111111',
    projectIdentity: 'c:/novels/quality#11111111-1111-4111-8111-111111111111',
    currentStage: 'settle',
    nextStage: 'settle',
    inputSnapshot: {
      projectPath: 'C:\\Novels\\Quality',
      projectId: '11111111-1111-4111-8111-111111111111',
      projectIdentity: 'c:/novels/quality#11111111-1111-4111-8111-111111111111',
      rhythmProfile: 'balanced',
      targetLength: '5000'
    },
    serialBatch: { id: 'serial-quality', total: 2, remaining: 1, nextChapter: 2, autoSave: true },
    stages: { settle: { error: '沉淀失败' }, revision: { output: '最终正文', publicationAssessment } }
  };
  const compact = compactNovelRunResult({ output: '最终正文', pipeline });
  const recovered = recoverSerialExecutionStateFromPipeline(pipeline);

  assert.deepEqual(compact.publicationAssessment, publicationAssessment);
  assert.equal(compact.sourcePipelineId, pipeline.id);
  assert.equal(recovered.context.rhythmProfile, 'balanced');
});

test('serial state can be reconstructed from a persisted pipeline when browser state is gone', async () => {
  const { recoverSerialExecutionStateFromPipeline } = await import(moduleUrl);
  const recovered = recoverSerialExecutionStateFromPipeline({
    id: 'pipeline-recover',
    executionMode: 'automatic',
    status: 'failed',
    chapterNumber: 2,
    projectPath: 'C:\\Novels\\Book',
    inputSnapshot: {
      projectPath: 'C:\\Novels\\Book',
      chapterSaveRoot: 'D:\\Exports\\Book',
      title: '第002章'
    },
    serialBatch: { id: 'serial-recover', total: 3, remaining: 2, nextChapter: 2, autoSave: true }
  });

  assert.equal(recovered.active, false);
  assert.equal(recovered.status, 'failed');
  assert.equal(recovered.remaining, 2);
  assert.equal(recovered.nextChapter, 2);
  assert.equal(recovered.total, 3);
  assert.equal(recovered.pipelineId, 'pipeline-recover');
  assert.equal(recovered.batchId, 'serial-recover');
  assert.equal(recovered.projectPath, 'C:\\Novels\\Book');
  assert.equal(recovered.context.chapterSaveRoot, 'D:\\Exports\\Book');
  assert.equal(recovered.autoPolishSave, true);
});

test('stale pipeline pointers fall back to the latest completed serial chapter', async () => {
  const { selectSerialPipelineForRestore } = await import(moduleUrl);
  const selected = selectSerialPipelineForRestore({
    fallbackPipeline: { id: 'pipeline-old-blocked', status: 'blocked' },
    recoverablePipelines: [],
    latestCompletedPipeline: { id: 'pipeline-completed-3', status: 'completed' }
  });

  assert.equal(selected.id, 'pipeline-completed-3');
});

test('an interrupted chapter created after completion stays ahead of the completed chapter', async () => {
  const { selectSerialPipelineForRestore } = await import(moduleUrl);
  const interrupted = { id: 'pipeline-interrupted-4', status: 'failed' };
  const selected = selectSerialPipelineForRestore({
    fallbackPipeline: { id: 'pipeline-completed-3', status: 'completed' },
    recoverablePipelines: [interrupted],
    latestCompletedPipeline: { id: 'pipeline-completed-3', status: 'completed' }
  });

  assert.equal(selected, interrupted);
});

test('only the same persisted serial pipeline can continue a restored browser batch', async () => {
  const { serialExecutionMatchesPipeline } = await import(moduleUrl);
  const state = {
    engineKey: 'automatic',
    pipelineId: 'pipeline-old-blocked',
    batchId: 'serial-old',
    projectPath: 'C:/Novels/Book'
  };

  assert.equal(serialExecutionMatchesPipeline(state, {
    id: 'pipeline-completed-3',
    projectPath: 'C:/Novels/Book',
    serialBatch: { id: 'serial-current' }
  }), false);
  assert.equal(serialExecutionMatchesPipeline({
    ...state,
    pipelineId: 'pipeline-completed-3',
    batchId: 'serial-current'
  }, {
    id: 'pipeline-completed-3',
    projectPath: 'c:\\novels\\book\\',
    serialBatch: { id: 'serial-current' }
  }), true);
  assert.equal(serialExecutionMatchesPipeline({
    ...state,
    pipelineId: 'pipeline-completed-3',
    batchId: 'serial-current'
  }, {
    id: 'pipeline-completed-3',
    projectPath: 'C:/Novels/Other-Book',
    serialBatch: { id: 'serial-current' }
  }), false);
  assert.equal(serialExecutionMatchesPipeline({
    ...state,
    pipelineId: 'pipeline-completed-3',
    batchId: ''
  }, {
    id: 'pipeline-completed-3',
    projectPath: 'C:/Novels/Book',
    serialBatch: { id: 'serial-current' }
  }), false);
  assert.equal(serialExecutionMatchesPipeline(state, {
    id: 'pipeline-old-blocked',
    projectPath: 'C:/Novels/Book',
    serialBatch: null
  }), false);
});

test('a completed serial pipeline recovers its generated chapter when browser state is gone', async () => {
  const { recoverSerialExecutionStateFromPipeline } = await import(moduleUrl);
  const recovered = recoverSerialExecutionStateFromPipeline({
    id: 'pipeline-completed-chapter-1',
    executionMode: 'automatic',
    status: 'completed',
    chapterNumber: 1,
    projectPath: 'C:\\Novels\\Book',
    projectId: '11111111-1111-4111-8111-111111111111',
    inputSnapshot: {
      projectPath: 'C:\\Novels\\Book',
      projectId: '11111111-1111-4111-8111-111111111111',
      chapterNumber: 1,
      chapterSaveRoot: 'D:\\Exports\\Book'
    },
    serialBatch: {
      id: 'serial-current',
      total: 3,
      remaining: 3,
      nextChapter: 1,
      autoSave: true
    }
  });

  assert.ok(recovered, 'the completed current chapter must remain recoverable');
  assert.equal(recovered.active, true);
  assert.equal(recovered.status, 'running');
  assert.equal(recovered.remaining, 3);
  assert.equal(recovered.nextChapter, 1);
  assert.equal(recovered.pipelineId, 'pipeline-completed-chapter-1');
  assert.equal(recovered.batchId, 'serial-current');
});

test('legacy serial persistence keys are isolated by project path and generation', async () => {
  const { serialExecutionPersistenceKey } = await import(moduleUrl);
  const projectA = serialExecutionPersistenceKey(
    'C:\\Novels\\Book',
    '11111111-1111-4111-8111-111111111111'
  );
  const sameProject = serialExecutionPersistenceKey(
    'c:/novels/book/',
    '11111111-1111-4111-8111-111111111111'
  );
  const recreatedProject = serialExecutionPersistenceKey(
    'C:\\Novels\\Book',
    '22222222-2222-4222-8222-222222222222'
  );

  assert.equal(projectA, sameProject);
  assert.notEqual(projectA, recreatedProject);
  assert.equal(serialExecutionPersistenceKey('', '11111111-1111-4111-8111-111111111111'), '');
  assert.equal(serialExecutionPersistenceKey('C:\\Novels\\Book', ''), '');
});

test('pipeline refresh uses bounded exponential backoff after transient failures', async () => {
  const { novelPipelineRefreshDelay } = await import(moduleUrl);

  assert.equal(novelPipelineRefreshDelay(0), 1500);
  assert.equal(novelPipelineRefreshDelay(1), 3000);
  assert.equal(novelPipelineRefreshDelay(2), 6000);
  assert.equal(novelPipelineRefreshDelay(3), 12000);
  assert.equal(novelPipelineRefreshDelay(5), 12000);
  assert.equal(novelPipelineRefreshDelay(6), null);
});
