import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createNovelPipelineJobController,
  startAutomaticNovelPipelineJob
} from '../novel-pipeline-jobs.mjs';

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

test('overlapping exclusive jobs on the same pipeline are rejected instead of queued', async () => {
  const jobs = createNovelPipelineJobController();
  let concurrent = 0;
  let maxConcurrent = 0;
  const work = async () => {
    concurrent += 1;
    maxConcurrent = Math.max(maxConcurrent, concurrent);
    await delay(40);
    concurrent -= 1;
    return 'ok';
  };

  const first = jobs.runExclusive('pipeline-a', work);
  await assert.rejects(
    () => jobs.runExclusive('pipeline-a', work),
    error => error.code === 'NOVEL_PIPELINE_BUSY' && error.statusCode === 409
  );
  assert.equal(await first, 'ok');
  assert.equal(maxConcurrent, 1);
  assert.equal(jobs.isRunning('pipeline-a'), false);
  assert.equal(await jobs.runExclusive('pipeline-a', work), 'ok');
});

test('different pipelines can execute at the same time', async () => {
  const jobs = createNovelPipelineJobController();
  let concurrent = 0;
  let maxConcurrent = 0;
  const work = async () => {
    concurrent += 1;
    maxConcurrent = Math.max(maxConcurrent, concurrent);
    await delay(40);
    concurrent -= 1;
  };

  await Promise.all([
    jobs.runExclusive('pipeline-a', work),
    jobs.runExclusive('pipeline-b', work)
  ]);
  assert.equal(maxConcurrent, 2);
});

test('a background automatic job rejects a second start and still releases the lock', async () => {
  const jobs = createNovelPipelineJobController();
  const started = [];
  const first = startAutomaticNovelPipelineJob({ id: 'pipeline-auto' }, {
    jobs,
    run: async () => {
      started.push('first');
      await delay(40);
      return { pipeline: { id: 'pipeline-auto', status: 'completed' }, error: null };
    }
  });

  assert.equal(first.accepted, true);
  assert.equal(jobs.isRunning('pipeline-auto'), true);
  assert.throws(
    () => startAutomaticNovelPipelineJob({ id: 'pipeline-auto' }, {
      jobs,
      run: async () => {
        started.push('second');
      }
    }),
    error => error.code === 'NOVEL_PIPELINE_BUSY' && error.statusCode === 409
  );

  const outcome = await first.promise;
  assert.equal(outcome.pipeline.status, 'completed');
  assert.deepEqual(started, ['first']);
  assert.equal(jobs.isRunning('pipeline-auto'), false);
});

test('lastOutcome remembers the finished job after the lock is released', async () => {
  const jobs = createNovelPipelineJobController();
  const started = startAutomaticNovelPipelineJob({ id: 'pipeline-outcome' }, {
    jobs,
    run: async () => ({ pipeline: { id: 'pipeline-outcome', status: 'completed' }, error: null })
  });
  await started.promise;
  assert.equal(jobs.isRunning('pipeline-outcome'), false);
  assert.equal(jobs.lastOutcome('pipeline-outcome').pipeline.status, 'completed');
});

test('a rejected background job still releases the lock for a later start', async () => {
  const jobs = createNovelPipelineJobController();
  const failed = startAutomaticNovelPipelineJob({ id: 'pipeline-fail' }, {
    jobs,
    run: async () => {
      throw new Error('stage exploded');
    }
  });
  const outcome = await failed.promise;
  assert.match(outcome.error.message, /stage exploded/);
  assert.equal(jobs.isRunning('pipeline-fail'), false);

  const recovered = startAutomaticNovelPipelineJob({ id: 'pipeline-fail' }, {
    jobs,
    run: async () => ({ ok: true })
  });
  assert.deepEqual(await recovered.promise, { ok: true });
});
