import {
  effectiveNovelPipelineStageMaxAttempts,
  markNovelPipelineStopped,
  normalizeNovelStageMaxAttempts,
  resumeAutomaticNovelPipeline
} from './novel-pipeline.mjs';

const AUTOMATIC_TERMINAL_STATES = new Set(['completed', 'failed', 'blocked', 'stopped']);
const NON_RETRYABLE_ERROR_CODES = new Set([
  'NOVEL_PIPELINE_ARTIFACT_INVALID',
  'NOVEL_STRUCTURE_REQUIRED',
  'NOVEL_STRUCTURE_CONFIRMATION_REQUIRED',
  'NOVEL_PIPELINE_BUSY'
]);
const NON_RETRYABLE_HTTP_STATUSES = new Set([400, 401, 403, 404, 409]);
const DEFAULT_RETRY_DELAY_MS = 800;

function isRetryableStageFailure(outcome = {}, latest = {}) {
  if (!latest || latest.stopRequested || latest.status !== 'failed') return false;
  if (outcome.structureGate) return false;
  const error = outcome.error;
  const code = String(error?.code || latest.stages?.[latest.currentStage || latest.nextStage]?.errorCode || '').trim();
  if (code && NON_RETRYABLE_ERROR_CODES.has(code)) return false;
  if (Number.isInteger(error?.statusCode) && NON_RETRYABLE_HTTP_STATUSES.has(error.statusCode)) return false;
  return true;
}

function formatExhaustedStageError(error, attemptCount, maxAttempts) {
  const baseMessage = String(error?.message || error || '阶段执行失败').trim() || '阶段执行失败';
  const suffix = `（已自动重试 ${attemptCount - 1} 次，共尝试 ${attemptCount}/${maxAttempts} 次仍失败）`;
  const message = baseMessage.includes('已自动重试') ? baseMessage : `${baseMessage}${suffix}`;
  const wrapped = new Error(message, error instanceof Error ? { cause: error } : undefined);
  if (error?.code) wrapped.code = error.code;
  if (error?.statusCode) wrapped.statusCode = error.statusCode;
  return wrapped;
}

function waitMs(duration) {
  return duration > 0 ? new Promise(resolve => setTimeout(resolve, duration)) : Promise.resolve();
}

export async function runAutomaticNovelPipeline(initialPipeline, options = {}) {
  const { store, executeStage } = options;
  if (!store || typeof store.read !== 'function' || typeof store.write !== 'function') {
    throw new Error('自动流水线缺少持久化存储');
  }
  if (typeof executeStage !== 'function') throw new Error('自动流水线缺少阶段执行器');
  if (initialPipeline?.executionMode !== 'automatic') throw new Error('只能自动执行 automatic 流水线');

  const explicitMaxAttempts = options.stageMaxAttempts !== undefined && options.stageMaxAttempts !== null
    ? normalizeNovelStageMaxAttempts(options.stageMaxAttempts)
    : null;
  const retryDelayMs = Number.isFinite(Number(options.retryDelayMs)) && Number(options.retryDelayMs) >= 0
    ? Number(options.retryDelayMs)
    : DEFAULT_RETRY_DELAY_MS;
  const stageRunAttempts = new Map();

  let pipeline = initialPipeline;
  let retry = options.retry === true;
  if (pipeline.status === 'stopped') {
    pipeline = resumeAutomaticNovelPipeline(pipeline);
    store.write(pipeline);
  }

  while (true) {
    pipeline = store.read(pipeline.id);
    // A stage that finishes after a stop was requested must keep its terminal
    // status: demoting a completed pipeline to "stopped" leaves it with no
    // executable stage, so every later resume attempt fails permanently.
    if (pipeline.stopRequested && pipeline.status !== 'completed') {
      pipeline = markNovelPipelineStopped(pipeline);
      store.write(pipeline);
      break;
    }
    if (AUTOMATIC_TERMINAL_STATES.has(pipeline.status) && !retry) break;

    const stage = retry
      ? (pipeline.currentStage || pipeline.nextStage || '')
      : (pipeline.nextStage || pipeline.currentStage || '');
    const attemptCount = (stageRunAttempts.get(stage) || 0) + 1;
    stageRunAttempts.set(stage, attemptCount);
    const maxAttempts = explicitMaxAttempts ?? effectiveNovelPipelineStageMaxAttempts(pipeline);

    const outcome = await executeStage(pipeline, { retry, attempt: attemptCount, maxAttempts });
    pipeline = outcome.pipeline;
    retry = false;

    const latest = store.read(pipeline.id);
    if (latest.stopRequested && latest.status !== 'completed') {
      pipeline = markNovelPipelineStopped(latest);
      store.write(pipeline);
      return { ...outcome, pipeline, error: null };
    }

    if (outcome.error || latest.status === 'failed') {
      if (attemptCount < maxAttempts && isRetryableStageFailure(outcome, latest)) {
        await waitMs(retryDelayMs);
        const afterDelay = store.read(pipeline.id);
        if (afterDelay.stopRequested && afterDelay.status !== 'completed') {
          pipeline = markNovelPipelineStopped(afterDelay);
          store.write(pipeline);
          return { ...outcome, pipeline, error: null };
        }
        pipeline = afterDelay;
        retry = true;
        continue;
      }

      const finalError = attemptCount > 1 && outcome.error
        ? formatExhaustedStageError(outcome.error, attemptCount, maxAttempts)
        : (outcome.error || new Error(latest.stages?.[stage]?.error || '阶段执行失败'));
      let finalPipeline = latest;
      if (attemptCount > 1 && stage && latest.stages?.[stage] && latest.status === 'failed') {
        finalPipeline = {
          ...latest,
          stages: {
            ...latest.stages,
            [stage]: {
              ...latest.stages[stage],
              error: finalError.message
            }
          }
        };
        store.write(finalPipeline);
      }
      return {
        ...outcome,
        pipeline: finalPipeline,
        error: finalError,
        attempts: attemptCount,
        maxAttempts
      };
    }
  }

  return { pipeline, error: null };
}
