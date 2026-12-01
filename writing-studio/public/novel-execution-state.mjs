const SERIAL_STATUSES = new Set([
  'idle',
  'running',
  'awaiting_structure',
  'awaiting_save',
  'failed',
  'stopped'
]);

function boundedInteger(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(value, 10);
  return Math.max(minimum, Math.min(maximum, Number.isFinite(parsed) ? parsed : fallback));
}

function cleanContext(context = {}) {
  if (!context || typeof context !== 'object') return {};
  return Object.fromEntries(Object.entries(context)
    .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
    .map(([key, value]) => [key, value]));
}

const SERIAL_HANDOFF_SEPARATOR = '\n\n---\n\n';
const SERIAL_HANDOFF_HEADER = /^【上一章(?:(?:已保存|未保存)输出，用于连续创作承接|输出，用于下一章承接)】\r?\n/;
const MARKED_LOCAL_IMPORT_BLOCK = /(?:\r?\n){0,2}【从本地路径读取的当前项目资料】[\s\S]*?【本地项目资料结束】/g;

export function mountLocalImportContext(currentSource = '', importBlock = '', mode = 'read') {
  const source = String(currentSource || '').trim();
  const block = String(importBlock || '').trim();
  if (mode !== 'append') return block;
  if (!block || !source) return block || source;
  const normalizedSource = source.replace(/\r\n/g, '\n');
  const normalizedBlock = block.replace(/\r\n/g, '\n');
  const sourceWithoutOldImport = normalizedBlock.includes('【本地项目资料结束】')
    ? normalizedSource.replace(MARKED_LOCAL_IMPORT_BLOCK, '').trim()
    : normalizedSource;
  if (sourceWithoutOldImport.includes(normalizedBlock)) return sourceWithoutOldImport;
  return [sourceWithoutOldImport, normalizedBlock].filter(Boolean).join('\n\n');
}

export function selectLocalImportContent(result = {}, options = {}) {
  return !options.includeAll && result.planningContent
    ? result.planningContent
    : result.content;
}

export function advanceSerialChapterContext(context = {}, options = {}) {
  const nextChapter = boundedInteger(options.nextChapter, 1, 1, 999999);
  const chapterLabel = String(nextChapter).padStart(3, '0');
  const previousOutput = String(options.previousOutput || '').trim();
  const currentSource = String(context.sourceText || '').trim();
  const baseSource = previousOutput
    ? currentSource
      .split(SERIAL_HANDOFF_SEPARATOR)
      .filter(part => !SERIAL_HANDOFF_HEADER.test(part.trimStart()))
      .join(SERIAL_HANDOFF_SEPARATOR)
      .trim()
    : currentSource;
  const handoff = previousOutput
    ? `【上一章${options.saved ? '已保存' : '未保存'}输出，用于连续创作承接】\n${previousOutput}`
    : '';
  const projectName = String(options.projectName || '').trim();
  const projectLabel = projectName ? `《${projectName}》` : '当前小说项目';
  return {
    ...context,
    sourceText: [baseSource, handoff].filter(Boolean).join(SERIAL_HANDOFF_SEPARATOR),
    chapterNumber: String(nextChapter),
    title: `第${chapterLabel}章`,
    brief: `你正在续写${projectLabel}第${chapterLabel}章。请严格承接当前项目中的设定、大纲、人物状态与上一章正文，保持伏笔和剧情连续。`,
    chapterGoal: `承接上一章推进第${chapterLabel}章主线，强化当前章冲突、人物动机和章末钩子。`
  };
}

export function normalizeNovelProjectPath(value = '') {
  const normalized = String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
  const isWindowsPath = /^[A-Za-z]:(?:\/|$)/.test(normalized) || normalized.startsWith('//');
  return isWindowsPath ? normalized.toLowerCase() : normalized;
}

export function serialExecutionPersistenceKey(projectPath = '', projectId = '') {
  const normalizedPath = normalizeNovelProjectPath(projectPath);
  const normalizedProjectId = String(projectId || '').trim().toLowerCase();
  if (!normalizedPath || !normalizedProjectId) return '';
  return `writingStudio.serialState:${encodeURIComponent(normalizedPath)}:${encodeURIComponent(normalizedProjectId)}`;
}

export function novelPipelineRefreshDelay(failureCount = 0) {
  const failures = Math.max(0, Number.parseInt(failureCount, 10) || 0);
  if (failures >= 6) return null;
  return Math.min(12_000, 1_500 * (2 ** failures));
}

export function createNovelProjectOperation(options = {}) {
  const projectPath = String(options.projectPath || '').trim();
  const projectId = String(options.projectId || '').trim();
  const normalizedProjectPath = normalizeNovelProjectPath(projectPath);
  if (!normalizedProjectPath) throw new Error('小说项目操作必须绑定已读取的项目目录');
  return Object.freeze({
    operation: String(options.operation || 'novel-project-operation'),
    projectPath,
    projectId,
    normalizedProjectPath,
    projectEpoch: Number(options.projectEpoch || 0)
  });
}

export function novelProjectOperationMatches(owner = null, current = {}) {
  if (!owner?.normalizedProjectPath) return false;
  const ownerProjectId = String(owner.projectId || '').trim().toLowerCase();
  const currentProjectId = String(current.projectId || '').trim().toLowerCase();
  const projectIdMatches = (!ownerProjectId && !currentProjectId)
    || (Boolean(ownerProjectId) && Boolean(currentProjectId) && ownerProjectId === currentProjectId);
  return owner.projectEpoch === Number(current.projectEpoch || 0)
    && owner.normalizedProjectPath === normalizeNovelProjectPath(current.projectPath)
    && projectIdMatches;
}

export function shouldResetNovelProjectSession(options = {}) {
  const requested = normalizeNovelProjectPath(options.requestedProjectPath);
  const requestedProjectId = String(options.requestedProjectId || '').trim().toLowerCase();
  const activeOwners = [
    [options.loadedProjectPath, options.loadedProjectId],
    [options.serialProjectPath, options.serialProjectId],
    [options.pipelineProjectPath, options.pipelineProjectId]
  ].map(([projectPath, projectId]) => ({
    projectPath: normalizeNovelProjectPath(projectPath),
    projectId: String(projectId || '').trim().toLowerCase()
  }));
  return activeOwners.some(owner => {
    if (!owner.projectPath && !owner.projectId) return false;
    if (requested && owner.projectPath && requested !== owner.projectPath) return true;
    if (requestedProjectId && owner.projectId && requestedProjectId !== owner.projectId) return true;
    return Boolean(requested && requestedProjectId && (!owner.projectPath || !owner.projectId));
  });
}

export function buildLegacyWorkflowArtifactContext(artifacts = {}) {
  return Object.entries(artifacts || {})
    .filter(([, artifact]) => String(artifact?.content || '').trim())
    .sort((a, b) => String(a[1].createdAt || '').localeCompare(String(b[1].createdAt || '')))
    .map(([stageKey, artifact]) => `【旧引擎阶段产物 [${stageKey}]】\n${String(artifact.content).trim()}`)
    .join('\n\n');
}

function novelPipelineOwnerIsConsistent(pipeline = null) {
  if (!pipeline) return false;
  const topPath = normalizeNovelProjectPath(pipeline.projectPath || '');
  const snapshotPath = normalizeNovelProjectPath(pipeline.inputSnapshot?.projectPath || '');
  if (topPath && snapshotPath && topPath !== snapshotPath) return false;
  const topProjectId = String(pipeline.projectId || '').trim().toLowerCase();
  const snapshotProjectId = String(pipeline.inputSnapshot?.projectId || '').trim().toLowerCase();
  return !(topProjectId && snapshotProjectId && topProjectId !== snapshotProjectId);
}

export function novelPipelineMatchesProject(pipeline = null, expectedProjectPath = '', expectedProjectId = '') {
  if (!novelPipelineOwnerIsConsistent(pipeline)) return false;
  const expected = normalizeNovelProjectPath(expectedProjectPath);
  const actual = normalizeNovelProjectPath(pipeline?.projectPath || pipeline?.inputSnapshot?.projectPath || '');
  const expectedId = String(expectedProjectId || '').trim().toLowerCase();
  const topProjectId = String(pipeline?.projectId || '').trim().toLowerCase();
  const snapshotProjectId = String(pipeline?.inputSnapshot?.projectId || '').trim().toLowerCase();
  if ((expectedId || topProjectId || snapshotProjectId)
    && (!expectedId || topProjectId !== expectedId || snapshotProjectId !== expectedId)) return false;
  return Boolean(expected) && actual === expected;
}

function novelPipelineRevisionArtifactIsCurrent(pipeline = null) {
  const pipelineId = String(pipeline?.id || '').trim();
  const projectPath = normalizeNovelProjectPath(pipeline?.projectPath || pipeline?.inputSnapshot?.projectPath || '');
  const projectId = String(pipeline?.projectId || pipeline?.inputSnapshot?.projectId || '').trim().toLowerCase();
  const projectIdentity = projectPath && projectId ? `${projectPath}#${projectId}` : '';
  const inputFingerprint = String(pipeline?.inputFingerprint || '').trim();
  const revision = pipeline?.stages?.revision;
  const provenance = revision?.artifactProvenance;
  return Boolean(pipelineId && projectIdentity && inputFingerprint
    && pipeline.projectIdentity === projectIdentity
    && pipeline.inputSnapshot?.projectIdentity === projectIdentity
    && revision?.status === 'completed'
    && String(revision.output || '').trim()
    && provenance?.version === 1
    && provenance.pipelineId === pipelineId
    && provenance.projectIdentity === projectIdentity
    && provenance.inputFingerprint === inputFingerprint
    && provenance.stage === 'revision');
}

export function novelProjectSourceReferenceFromResult(result = null, owner = {}) {
  const projectPath = String(owner.projectPath || '').trim();
  const projectId = String(owner.projectId || '').trim().toLowerCase();
  const resultPath = String(result?.input?.projectPath || result?.pipeline?.projectPath || '').trim();
  const resultProjectId = String(result?.input?.projectId || result?.pipeline?.projectId || '').trim().toLowerCase();
  if (!projectPath || !projectId
    || normalizeNovelProjectPath(resultPath) !== normalizeNovelProjectPath(projectPath)
    || resultProjectId !== projectId) return null;
  const reference = result?.projectSourceReference;
  if (reference?.version === 1
    && ['history-output', 'pipeline-revision', 'existing-chapter', 'legacy-artifacts'].includes(String(reference.kind || ''))) {
    return { ...reference };
  }
  if (result?.pipeline?.status === 'completed'
    && novelPipelineMatchesProject(result.pipeline, projectPath, projectId)
    && novelPipelineRevisionArtifactIsCurrent(result.pipeline)
    && String(result.pipeline.id || '').trim()) {
    return { version: 1, kind: 'pipeline-revision', id: String(result.pipeline.id).trim() };
  }
  return null;
}

export function isSuccessfulNovelResult(result) {
  return Boolean(String(result?.output || '').trim());
}

export function compactNovelRunResult(result = null) {
  if (!isSuccessfulNovelResult(result)) return null;
  const projectPath = String(result.input?.projectPath || result.pipeline?.projectPath || result.pipeline?.inputSnapshot?.projectPath || '');
  const projectId = String(result.input?.projectId || result.pipeline?.projectId || result.pipeline?.inputSnapshot?.projectId || '');
  const projectSourceReference = novelProjectSourceReferenceFromResult(result, { projectPath, projectId });
  const publicationAssessment = result.publicationAssessment
    || result.pipeline?.stages?.revision?.publicationAssessment
    || null;
  return {
    output: String(result.output),
    score: result.score || null,
    review: result.review || null,
    reviewRawOutput: String(result.reviewRawOutput || ''),
    publicationAssessment,
    sourcePipelineId: String(result.sourcePipelineId || result.pipeline?.id || ''),
    input: {
      novelAction: String(result.input?.novelAction || ''),
      projectPath,
      projectId
    },
    ...(projectSourceReference ? { projectSourceReference } : {}),
    history: result.history?.id ? { id: String(result.history.id) } : null
  };
}

export function createSerialExecutionState(options = {}) {
  const count = boundedInteger(options.count, 1, 1, 50);
  return {
    active: true,
    status: 'running',
    total: boundedInteger(options.total, count, 1, 50),
    remaining: boundedInteger(options.remaining, count, 0, 50),
    nextChapter: boundedInteger(options.nextChapter, 1, 1, 999999),
    autoPolishSave: options.autoSave !== false,
    engineKey: String(options.engineKey || 'automatic'),
    batchId: String(options.batchId || ''),
    pipelineId: String(options.pipelineId || ''),
    projectPath: String(options.projectPath || '').trim(),
    projectId: String(options.projectId || '').trim(),
    stageKey: String(options.stageKey || ''),
    context: cleanContext(options.context),
    pendingResult: compactNovelRunResult(options.pendingResult),
    pendingReady: options.pendingReady === true,
    error: ''
  };
}

export function serializeSerialExecution(state = null) {
  if (!state || typeof state !== 'object') return '';
  return JSON.stringify({
    active: state.active === true,
    status: SERIAL_STATUSES.has(state.status) ? state.status : (state.active ? 'running' : 'stopped'),
    total: boundedInteger(state.total, Math.max(1, Number(state.remaining || 1)), 1, 50),
    remaining: boundedInteger(state.remaining, 0, 0, 50),
    nextChapter: boundedInteger(state.nextChapter, 1, 1, 999999),
    autoPolishSave: state.autoPolishSave !== false,
    engineKey: String(state.engineKey || 'automatic'),
    batchId: String(state.batchId || ''),
    pipelineId: String(state.pipelineId || ''),
    projectPath: String(state.projectPath || '').trim(),
    projectId: String(state.projectId || '').trim(),
    stageKey: String(state.stageKey || ''),
    context: cleanContext(state.context),
    pendingResult: compactNovelRunResult(state.pendingResult),
    pendingReady: state.pendingReady === true,
    error: String(state.error || '')
  });
}

export function restoreSerialExecutionSnapshot(serialized = '') {
  try {
    const parsed = typeof serialized === 'string' ? JSON.parse(serialized) : serialized;
    if (!parsed || typeof parsed !== 'object') return null;
    const status = SERIAL_STATUSES.has(parsed.status) ? parsed.status : (parsed.active ? 'running' : 'stopped');
    return {
      active: parsed.active === true,
      status,
      total: boundedInteger(parsed.total, Math.max(1, Number(parsed.remaining || 1)), 1, 50),
      remaining: boundedInteger(parsed.remaining, 0, 0, 50),
      nextChapter: boundedInteger(parsed.nextChapter, 1, 1, 999999),
      autoPolishSave: parsed.autoPolishSave !== false,
      engineKey: String(parsed.engineKey || 'automatic'),
      batchId: String(parsed.batchId || ''),
      pipelineId: String(parsed.pipelineId || ''),
      projectPath: String(parsed.projectPath || '').trim(),
      projectId: String(parsed.projectId || '').trim(),
      stageKey: String(parsed.stageKey || ''),
      context: cleanContext(parsed.context),
      pendingResult: compactNovelRunResult(parsed.pendingResult),
      pendingReady: parsed.pendingReady === true,
      error: String(parsed.error || '')
    };
  } catch {
    return null;
  }
}

export function recoverSerialExecutionStateFromPipeline(pipeline = null, options = {}) {
  if (!pipeline || !novelPipelineOwnerIsConsistent(pipeline)
    || pipeline.executionMode !== 'automatic') return null;
  const batch = pipeline.serialBatch && typeof pipeline.serialBatch === 'object' ? pipeline.serialBatch : null;
  if (pipeline.status === 'completed' && (!batch || Number(batch.remaining) <= 0)) return null;
  const snapshot = pipeline.inputSnapshot || {};
  const nextChapter = boundedInteger(batch?.nextChapter ?? pipeline.chapterNumber ?? snapshot.chapterNumber, 1, 1, 999999);
  const fallbackTotal = boundedInteger(options.total, 3, 1, 50);
  const total = boundedInteger(batch?.total, fallbackTotal, 1, 50);
  const inferredRemaining = Math.max(1, total - Math.max(0, nextChapter - 1));
  const remaining = boundedInteger(batch?.remaining, inferredRemaining, 1, 50);
  const stageKey = pipeline.currentStage || pipeline.nextStage || '';
  const error = String(pipeline.stages?.[stageKey]?.error || pipeline.blockingIssues?.join('；') || '');
  const status = ['failed', 'blocked'].includes(pipeline.status)
    ? 'failed'
    : (pipeline.status === 'stopped' ? 'stopped' : 'running');
  const projectPath = String(pipeline.projectPath || snapshot.projectPath || '');
  const projectId = String(pipeline.projectId || snapshot.projectId || '');
  const state = createSerialExecutionState({
    count: remaining,
    total,
    remaining,
    nextChapter,
    autoSave: batch ? batch.autoSave !== false : options.autoSave !== false,
    engineKey: 'automatic',
    batchId: String(batch?.id || `serial-${pipeline.id || nextChapter}`),
    pipelineId: String(pipeline.id || ''),
    projectPath,
    projectId,
    context: {
      localPath: projectPath,
      chapterSaveRoot: pipeline.chapterSaveRoot || snapshot.chapterSaveRoot || projectPath,
      title: snapshot.title || pipeline.title || '',
      chapterNumber: snapshot.chapterNumber || pipeline.chapterNumber || nextChapter,
      chapterGoal: snapshot.chapterGoal || '',
      chapterLength: snapshot.targetLength || pipeline.targetLength || '',
      targetLength: snapshot.targetLength || pipeline.targetLength || '',
      audience: snapshot.audience || '',
      tone: snapshot.tone || '',
      brief: snapshot.brief || '',
      sourceText: snapshot.sourceText || '',
      rhythmProfile: snapshot.rhythmProfile || 'connected'
    }
  });
  return {
    ...state,
    active: status === 'running',
    status,
    error
  };
}

export function selectSerialPipelineForRestore(options = {}) {
  const recoverable = Array.isArray(options.recoverablePipelines) ? options.recoverablePipelines[0] : null;
  if (recoverable) return recoverable;
  return options.latestCompletedPipeline || options.fallbackPipeline || null;
}

export function serialExecutionMatchesPipeline(state = {}, pipeline = null) {
  const pipelineId = String(pipeline?.id || '');
  const pipelineBatchId = String(pipeline?.serialBatch?.id || '').trim();
  if (state.engineKey !== 'automatic' || !pipelineId || !pipelineBatchId) return false;
  if (String(state.pipelineId || '') !== pipelineId) return false;
  if (!novelPipelineMatchesProject(pipeline, state.projectPath, state.projectId)) return false;
  const stateBatchId = String(state.batchId || '').trim();
  return Boolean(stateBatchId) && stateBatchId === pipelineBatchId;
}

export function failSerialExecution(state = {}, error = '') {
  return { ...state, active: false, status: 'failed', error: String(error || '执行失败') };
}

export function stopSerialExecution(state = {}) {
  return { ...state, active: false, status: 'stopped', error: '' };
}

export function resumeSerialExecution(state = {}) {
  return { ...state, active: true, status: 'running', error: '' };
}

export function canContinueSerialExecution(state = {}) {
  return state.active === true && state.status === 'running';
}

export function recordSerialStageCompletion(state = {}, options = {}) {
  if (!isSuccessfulNovelResult(options.result)) return state;
  const nextState = {
    ...state,
    stageKey: String(options.nextStage || options.stageKey || state.stageKey || '')
  };
  if (options.stageKey === 'chapter') {
    nextState.pendingResult = compactNovelRunResult(options.result);
  }
  return nextState;
}

export function prepareSerialResultForSave(state = {}, result = null) {
  const pendingResult = compactNovelRunResult(result);
  if (!canContinueSerialExecution(state) || !pendingResult) return state;
  return {
    ...state,
    active: true,
    status: 'awaiting_save',
    pendingResult,
    pendingReady: true,
    error: ''
  };
}

export function reconcileSerialExecutionWithPipeline(state = {}, pipeline = null) {
  if (state.engineKey !== 'automatic' || !canContinueSerialExecution(state) || !pipeline) return state;
  if (pipeline.status === 'stopped') return stopSerialExecution(state);
  if (!['failed', 'blocked'].includes(pipeline.status)) return state;
  const stageKey = pipeline.currentStage || pipeline.nextStage || '';
  const stageError = pipeline.stages?.[stageKey]?.error;
  const blockingError = Array.isArray(pipeline.blockingIssues) ? pipeline.blockingIssues.join('；') : '';
  return failSerialExecution(state, stageError || blockingError || '自动技能链执行失败');
}
