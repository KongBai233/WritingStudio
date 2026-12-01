import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { callConfiguredApis } from '../lib.mjs';
import {
  buildBenchmarkPrompt, runWritingBenchmark, renderBlindReview, writeBenchmarkArtifacts,
  freezeBenchmarkConfig, loadBenchmarkCases
} from '../novel-writing-benchmark.mjs';

const cases = [{ id: 'quiet', title: '夜归', genre: '都市', minCharacters: 600, maxCharacters: 1000,
  outline: '女儿夜归，父亲留灯。', constraints: ['不要突然和解。'] }];

test('checklist comparison preserves common history and records selected variants blindly', async () => {
  const variants = ['scene-guidance-v1', 'context-checklist-v1'];
  const fixtures = [{ ...cases[0], chapter: 2, reviewCriteria: ['不得将沉默写成不知道'], history: [
    { sourceChapter: 1, data: { chapter: 1, knowledgeStates: [{ character: '许宁', fact: '父亲去向', status: 'unknown', evidence: '许宁没有追问。' }] } },
    { sourceChapter: 1, data: { chapter: 8, summary: 'FUTURE_POISON' } }
  ] }];
  const result = await runWritingBenchmark({ cases: fixtures, variants, model: 'fixed', modelCall: async () => '她放下了杯子。' });
  assert.deepEqual(result.records.map(r => r.variant), variants);
  assert.equal(result.records[0].caseHash, result.records[1].caseHash);
  assert.doesNotMatch(result.records[0].prompt, /本章上下文清单/);
  assert.match(result.records[1].prompt, /本章上下文清单/);
  assert.ok(result.records.every(r => !r.prompt.includes('FUTURE_POISON')));
  assert.ok(result.records.every(r => r.prompt.includes('未采用不代表已知')));
  const html = renderBlindReview(result);
  assert.match(html, /不得将沉默写成不知道/);
  assert.doesNotMatch(html, /context-checklist-v1|scene-guidance-v1|FUTURE_POISON/);
});

test('continuity corpus can plan one bounded case without model credentials', () => {
  const command = spawnSync(process.execPath, ['scripts/novel-writing-benchmark.mjs', '--dry-run', '--suite', 'continuity', '--case', 'silence-knowledge-v1'], { cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8' });
  assert.equal(command.status, 0, command.stderr);
  const plan = JSON.parse(command.stdout);
  assert.equal(plan.plannedCalls, 2);
  assert.equal(plan.actualCalls, 0);
  assert.deepEqual(plan.requests.map(r => r.variant), ['scene-guidance-v1', 'context-checklist-v1']);
});

test('benchmark uses identical cases and parameters with explicit prompt versions and no hidden retries', async () => {
  const calls = [];
  const result = await runWritingBenchmark({ cases, model: 'fixed-model', parameters: { temperature: 0.6, maxTokens: 2200 }, seed: 'fixed',
    modelCall: async (prompt, options) => { calls.push({ prompt, options }); return '女儿把灯调暗了一格。'; } });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].options, calls[1].options);
  assert.equal(result.callCount, 2);
  assert.equal(result.revisionCount, 0);
  assert.deepEqual(result.records.map(r => r.variant).sort(), ['baseline-v1', 'scene-guidance-v1']);
  assert.equal(result.records[0].caseHash, result.records[1].caseHash);
  assert.notEqual(result.records[0].promptHash, result.records[1].promptHash);
  for (const record of result.records) {
    assert.equal(record.model, 'fixed-model');
    assert.equal(record.tokens.input, null);
    assert.equal(record.cost, null);
    assert.equal(record.revisionCount, 0);
    assert.ok(record.durationMs >= 0);
    assert.deepEqual(record.parameters, calls[0].options.parameters);
  }
  assert.match(buildBenchmarkPrompt(cases[0], 'scene-guidance-v1'), /目标.*动机.*阻力.*选择.*结果/);
  assert.doesNotMatch(buildBenchmarkPrompt(cases[0], 'baseline-v1'), /场景验收/);
});

test('blind allocation is repeatable and HTML contains no identity map or unsafe generated markup', async () => {
  const options = { cases, model: 'secret-model', seed: 'private-seed', modelCall: async () => '</script><img src=x onerror=alert(1)>' };
  const first = await runWritingBenchmark(options);
  const second = await runWritingBenchmark(options);
  assert.deepEqual(first.mapping.cases, second.mapping.cases);
  const html = renderBlindReview(first);
  assert.match(html, /&lt;\/script&gt;&lt;img/);
  for (const secret of ['baseline-v1', 'scene-guidance-v1', 'secret-model', 'private-seed', first.records[0].promptHash]) assert.ok(!html.includes(secret));
  assert.match(html, /人类评价/);
  assert.match(html, /导出评价 JSON/);
  assert.match(html, /createObjectURL/);
  assert.doesNotMatch(html, /<img src=x|fetch\(|XMLHttpRequest/);
});

test('failure is recorded once without leaking diagnostics and exports inapplicable scores', async () => {
  let attempts = 0;
  const result = await runWritingBenchmark({ cases, model: 'fixed', modelCall: async () => { attempts++; throw new Error('Bearer secret-key'); } });
  assert.equal(attempts, 2);
  assert.equal(result.callCount, 2);
  assert.ok(result.records.every(record => record.status === 'failed' && record.output === ''));
  assert.ok(!JSON.stringify(result).includes('secret-key'));
  assert.match(renderBlindReview(result), /生成失败/);
  assert.match(renderBlindReview(result), /fieldset disabled/);
  assert.match(renderBlindReview(result), /生成不完整，不计分/);
  let submit, download;
  const form = { dataset: { reviewId: result.reviewId }, addEventListener: (_event, handler) => { submit = handler; },
    querySelectorAll: () => [{ dataset: { caseId: 'quiet' } }] };
  vm.runInNewContext(renderBlindReview(result).match(/<script>([\s\S]*?)<\/script>/)[1], {
    document: { getElementById: id => id === 'review' ? form : {}, createElement: () => ({ click() {} }) },
    FormData: class { get(name) { return name === '0-preference' ? 'invalid' : name === '0-reason' ? '调用失败' : null; } },
    Blob, URL: { createObjectURL: blob => { download = blob; return 'blob:test'; }, revokeObjectURL() {} }, setTimeout() {}
  });
  submit({ preventDefault() {}, currentTarget: form });
  const review = JSON.parse(await download.text());
  assert.equal(review.cases[0].preference, 'invalid');
  assert.ok(Object.values(review.cases[0].scores).every(scores => Object.values(scores).every(score => score === null)));
});

test('artifact directory must be new and fixed API config cannot fail over', async t => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-benchmark-'));
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const result = await runWritingBenchmark({ cases, model: 'fixed', modelCall: async () => ({ output: '灯亮了。', usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 30 } } }) });
  const target = path.join(temporary, 'run');
  writeBenchmarkArtifacts(target, result);
  assert.throws(() => writeBenchmarkArtifacts(target, result), /exist|存在/i);
  assert.ok(fs.existsSync(path.join(target, 'blind-review.html')));
  assert.ok(fs.existsSync(path.join(target, 'private-mapping.json')));
  assert.equal(result.records[0].tokens.cachedInput, 30);
  const profiles = [{ id: 'a', model: 'first', apiKey: 'secret', baseUrl: 'https://a.invalid' }, { id: 'b', model: 'second', apiKey: 'secret2', baseUrl: 'https://b.invalid' }];
  const frozen = freezeBenchmarkConfig({ modelProfiles: profiles, currentProfileId: 'b' });
  assert.equal(frozen.modelProfiles.length, 1);
  assert.equal(frozen.currentProfileId, 'b');
  assert.equal(frozen.model, 'second');
  assert.throws(() => freezeBenchmarkConfig({ modelProfiles: profiles, currentProfileId: 'unknown' }), /配置/);
  const attempts = [];
  await assert.rejects(callConfiguredApis(frozen, 'test', async profile => {
    attempts.push(profile.model);
    throw new Error('expected offline failure');
  }));
  assert.deepEqual(attempts, ['second']);
});

test('original fixtures are bounded and dry-run does not need credentials or call APIs', () => {
  const fixtures = loadBenchmarkCases();
  assert.equal(fixtures.length, 2);
  assert.equal(new Set(fixtures.map(item => item.id)).size, 2);
  assert.ok(fixtures.every(item => item.minCharacters === 600 && item.maxCharacters === 1000));
  const command = spawnSync(process.execPath, ['scripts/novel-writing-benchmark.mjs', '--dry-run'], { cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8' });
  assert.equal(command.status, 0, command.stderr);
  const plan = JSON.parse(command.stdout);
  assert.equal(plan.mode, 'dry-run');
  assert.equal(plan.plannedCalls, 4);
  assert.equal(plan.actualCalls, 0);
  assert.equal(plan.model, null);
  assert.equal(plan.requests.length, 4);
});

test('failed calls retain only safe categories and numeric HTTP status', async () => {
  const errors = [
    [new Error('主 API：LLM API 504：private.example Gateway timeout Bearer secret-key'), { category: 'http_error', httpStatus: 504 }],
    [new Error('LLM API 请求超时（180000ms）private.example'), { category: 'timeout', httpStatus: null }],
    [new Error('fetch failed ECONNRESET private.example Bearer secret-key'), { category: 'network_error', httpStatus: null }],
    [new Error('LLM API 响应不是有效 JSON secret-key'), { category: 'invalid_response', httpStatus: null }],
    [new Error('unknown secret-key'), { category: 'unknown', httpStatus: null }]
  ];
  for (const [error, expected] of errors) {
    const result = await runWritingBenchmark({ cases, model: 'fixed', modelCall: async () => { throw error; } });
    assert.equal(result.callCount, 2);
    assert.deepEqual(result.records[0].failure, expected);
    assert.doesNotMatch(JSON.stringify(result), /secret-key|private\.example/);
  }
});

test('empty responses are classified separately from generated prose', async () => {
  const failed = await runWritingBenchmark({ cases, model: 'fixed', modelCall: async () => '  ' });
  assert.deepEqual(failed.records[0].failure, { category: 'empty_output', httpStatus: null });
  const success = await runWritingBenchmark({ cases, model: 'fixed', modelCall: async () => '她把灯调暗了一格。' });
  assert.equal(success.records[0].failure, null);
});
