const BUSY_MESSAGE = '当前流水线正在执行，请勿重复提交';

export function createNovelPipelineBusyError(pipelineId = '') {
  const error = new Error(BUSY_MESSAGE);
  error.statusCode = 409;
  error.code = 'NOVEL_PIPELINE_BUSY';
  error.pipelineId = String(pipelineId || '');
  return error;
}

export function createNovelPipelineJobController() {
  const running = new Map();
  const outcomes = new Map();

  function normalizeId(id = '') {
    const key = String(id || '').trim();
    if (!key) throw new Error('缺少流水线 ID');
    return key;
  }

  function isRunning(id = '') {
    const key = String(id || '').trim();
    return Boolean(key) && running.has(key);
  }

  function lastOutcome(id = '') {
    const key = String(id || '').trim();
    return key ? outcomes.get(key) || null : null;
  }

  function begin(id = '') {
    const key = normalizeId(id);
    if (running.has(key)) throw createNovelPipelineBusyError(key);
    let settle;
    const done = new Promise(resolve => {
      settle = resolve;
    });
    outcomes.delete(key);
    running.set(key, { done, settle, startedAt: Date.now() });
    return key;
  }

  function end(id = '') {
    const key = String(id || '').trim();
    const job = running.get(key);
    if (!job) return;
    running.delete(key);
    job.settle?.();
  }

  async function runExclusive(id, work) {
    const key = begin(id);
    try {
      const result = await work();
      outcomes.set(key, result);
      return result;
    } catch (error) {
      outcomes.set(key, { error });
      throw error;
    } finally {
      end(key);
    }
  }

  function startBackground(id, work) {
    const key = begin(id);
    const promise = Promise.resolve()
      .then(work)
      .then(result => {
        outcomes.set(key, result);
        return result;
      })
      .catch(error => {
        const result = { error };
        outcomes.set(key, result);
        return result;
      })
      .finally(() => end(key));
    const job = running.get(key);
    if (job) job.promise = promise;
    return promise;
  }

  return {
    isRunning,
    lastOutcome,
    begin,
    end,
    runExclusive,
    startBackground
  };
}

export function startAutomaticNovelPipelineJob(pipeline = {}, options = {}) {
  const { jobs, run } = options;
  if (!jobs || typeof jobs.startBackground !== 'function' || typeof jobs.isRunning !== 'function') {
    throw new Error('缺少流水线任务控制器');
  }
  if (typeof run !== 'function') throw new Error('缺少自动流水线执行器');
  const pipelineId = String(pipeline?.id || '').trim();
  if (!pipelineId) throw new Error('缺少流水线 ID');
  const promise = jobs.startBackground(pipelineId, () => run(pipeline));
  return {
    accepted: true,
    running: true,
    pipelineId,
    promise
  };
}
