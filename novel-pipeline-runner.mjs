import {
  markNovelPipelineStopped,
  resumeAutomaticNovelPipeline
} from './novel-pipeline.mjs';

const AUTOMATIC_TERMINAL_STATES = new Set(['completed', 'failed', 'blocked', 'stopped']);

export async function runAutomaticNovelPipeline(initialPipeline, options = {}) {
  const { store, executeStage } = options;
  if (!store || typeof store.read !== 'function' || typeof store.write !== 'function') {
    throw new Error('自动流水线缺少持久化存储');
  }
  if (typeof executeStage !== 'function') throw new Error('自动流水线缺少阶段执行器');
  if (initialPipeline?.executionMode !== 'automatic') throw new Error('只能自动执行 automatic 流水线');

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

    const outcome = await executeStage(pipeline, { retry });
    pipeline = outcome.pipeline;
    retry = false;
    if (outcome.error) return outcome;
  }

  return { pipeline, error: null };
}
