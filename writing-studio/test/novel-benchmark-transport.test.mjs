import test from 'node:test';
import assert from 'node:assert/strict';
import * as benchmark from '../novel-writing-benchmark.mjs';

const config = { modelProfiles: [{ id: 'one', engine: 'api', model: 'fixed', apiKey: 'test-only', baseUrl: 'https://example.invalid/v1' }], currentProfileId: 'one' };
const cases = [{ id: 'one', outline: '夜归', constraints: [], minCharacters: 1, maxCharacters: 100 }];
const frame = value => `data: ${JSON.stringify(value)}\n\n`;
const textFrame = frame({ choices: [{ index: 0, delta: { content: '她关上门。' }, finish_reason: null }] });
const finish = frame({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n';

test('live benchmark requests streaming and persists completion timings without changing paired inputs', async t => {
  assert.equal(typeof benchmark.callBenchmarkModel, 'function');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return new Response(textFrame + finish, { headers: { 'content-type': 'text/event-stream' } });
  });
  const result = await benchmark.runWritingBenchmark({ cases, model: 'fixed', requestPolicy: benchmark.BENCHMARK_REQUEST_POLICY,
    modelCall: prompt => benchmark.callBenchmarkModel(config, prompt) });
  assert.equal(requests.length, 2);
  assert.ok(requests.every(r => r.stream === true && r.max_tokens === 4096));
  assert.equal(result.requestPolicy.timeoutMs, 600000);
  for (const record of result.records) {
    assert.equal(record.status, 'generated');
    assert.equal(record.telemetry.transport, 'sse');
    assert.equal(record.telemetry.completed, true);
    assert.ok(record.telemetry.firstTextMs >= 0);
  }
  assert.doesNotMatch(JSON.stringify(result), /test-only|example.invalid/);
});

test('benchmark fails incomplete streams once per variant and retains safe failure telemetry', async t => {
  assert.equal(typeof benchmark.callBenchmarkModel, 'function');
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response(textFrame, { headers: { 'content-type': 'text/event-stream' } });
  });
  const result = await benchmark.runWritingBenchmark({ cases, model: 'fixed',
    modelCall: prompt => benchmark.callBenchmarkModel(config, prompt) });
  assert.equal(calls, 2);
  assert.ok(result.records.every(r => r.status === 'failed' && r.output === '' && r.telemetry.completed === false && r.telemetry.textCharacters > 0));
});
