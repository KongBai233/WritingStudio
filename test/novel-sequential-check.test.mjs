import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { discoverWritingSkills } from '../lib.mjs';

const moduleUrl = new URL('../novel-sequential-check.mjs', import.meta.url);
async function runner() {
  assert.ok(fs.existsSync(moduleUrl), 'sequential checker must use actual pipeline and settlement');
  return (await import(moduleUrl)).runSequentialNovelCheck;
}
const skills = discoverWritingSkills('', { projectRoot: path.resolve('.') });
function destination(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-sequential-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return path.join(root, 'run');
}
const evidence = '林禾把铜钥匙交给周叔保管，自己留在桌边核对登记页上的旧地址。';
const prose = `${evidence}她沿着那行褪色的字迹逐个核对门牌，直到窗外的灯光落在纸面上，才把遮住末尾的手指慢慢移开。`;
function response(prompt) {
  const chapter = Number(prompt.match(/(?:当前章节|章节)：(\d+)/u)?.[1] || 1);
  if (prompt.startsWith('# 正文盲读')) return JSON.stringify({ summary: '读来连贯', issues: [] });
  if (prompt.startsWith('你是独立')) return JSON.stringify({ chapter, summary: '已核对', issueResults: [], newIssues: [], scores: { editorialQuality: 85, retentionPotential: 85 }, nextActions: [], sceneResults: [{ id: 'S001', status: 'fulfilled', evidence, change: '钥匙交给周叔，林禾核对地址。', remainingProblem: '' }] });
  const stage = prompt.match(/阶段：([^\r\n]+)/u)?.[1];
  if (stage === '章纲') return JSON.stringify({ chapter, summary: '保管钥匙', scenes: [{ goal: '核对地址', motivation: '确认旧地址', conflict: '字迹褪色', choice: '逐字核对', outcome: '确认地址' }] });
  if (stage === '审查') return JSON.stringify({ chapter, summary: '未发现冲突', issues: [], blockingIssues: [] });
  if (stage === '沉淀') return JSON.stringify({ chapter, summary: '钥匙已交给周叔。', facts: ['铜钥匙交给周叔保管'], characterChanges: [], plantedClues: [], resolvedClues: [], nextConstraints: ['钥匙由周叔保管'], characterStates: [{ character: '周叔', aspect: '铜钥匙持有人', value: '周叔保管铜钥匙', evidence }] });
  if (stage === '写章') return prose.replace('慢慢移开', '轻轻移开');
  if (stage === '返修') return prose;
  return `${stage}的当前章约束：林禾与周叔核对地址。`;
}

test('sequential chapters persist real settlement and retrieve it into following prompts', async t => {
  const run = await runner();
  const report = await run({ destination: destination(t), chapters: [{ brief: '核对旧地址' }, { brief: '继续核对地址' }], targetLength: 80, sourceText: '人物：林禾、周叔。物件：铜钥匙、登记页。', discoveredSkills: skills, modelCall: async prompt => response(prompt) });
  assert.equal(report.status, 'completed');
  assert.equal(report.chapters.length, 2);
  assert.equal(report.calls.length, 18, JSON.stringify(report.calls.map(call => ({ chapter: call.chapter, stage: call.stage, kind: call.kind, start: call.prompt.slice(0, 45) }))));
  assert.ok(report.calls.every(call => Number.isFinite(Date.parse(call.startedAt)) && Date.parse(call.finishedAt) >= Date.parse(call.startedAt)));
  const second = report.stages.find(stage => stage.chapter === 2 && stage.stage === 'draft');
  assert.match(second.memoryContext.promptBlock, /周叔保管铜钥匙/);
  assert.ok(second.memoryContext.characterState.records.every(row => row.chapter < 2));
  assert.ok(fs.existsSync(report.chapters[0].stages.settle.settlement.filePath));
  assert.ok(report.calls.filter(call => call.kind === 'reader').every(call => !call.prompt.includes('人物状态与知情范围')));
});

test('parallel reviewers still share the sequential check request cap', async t => {
  const run = await runner();
  let calls = 0;
  const report = await run({ destination: destination(t), chapters: [{ brief: '一' }], targetLength: 80,
    maxCalls: 7, discoveredSkills: skills, modelCall: async prompt => { calls++; return response(prompt); } });
  assert.equal(calls, 7);
  assert.equal(report.calls.length, 7);
  assert.equal(report.calls.at(-1).kind, 'semantic');
  assert.equal(report.status, 'budget_exhausted');
  assert.equal(report.chapters[0].stages.settle.status, 'pending');
});

test('blocked first chapter cannot settle or start a later chapter', async t => {
  const run = await runner();
  const report = await run({ destination: destination(t), chapters: [{ brief: '一' }, { brief: '二' }], discoveredSkills: skills, modelCall: async () => 'BLOCKING_CONFLICT: 既有身份互相矛盾' });
  assert.equal(report.status, 'blocked');
  assert.equal(report.chapters.length, 1);
  assert.equal(report.chapters[0].stages.settle.status, 'pending');
  assert.equal(report.calls.length, 1);
});

test('request cap stops before another paid call and existing output directories cannot be reused', async t => {
  const run = await runner();
  const out = destination(t);
  let calls = 0;
  const options = { destination: out, chapters: [{ brief: '一' }], discoveredSkills: skills, maxCalls: 1, modelCall: async prompt => { calls++; return response(prompt); } };
  const report = await run(options);
  assert.equal(calls, 1);
  assert.equal(report.status, 'budget_exhausted');
  await assert.rejects(run(options), /已存在/);
  assert.equal(calls, 1);
});

test('transport errors are recorded without raw provider diagnostics or starting another chapter', async t => {
  const run = await runner();
  const report = await run({ destination: destination(t), chapters: [{ brief: '一' }, { brief: '二' }], discoveredSkills: skills, modelCall: async (_prompt, parameters) => {
    parameters.onTelemetry?.({ transport: 'sse', headersMs: 10, firstByteMs: 20, firstTextMs: null,
      totalMs: 100, receivedBytes: 30, textCharacters: 0, completed: false, rawError: 'private-endpoint secret-key' });
    throw new Error('HTTP 524 private-endpoint secret-key');
  } });
  assert.equal(report.status, 'failed');
  assert.equal(report.calls.length, 1);
  assert.equal(report.calls[0].telemetry.headersMs, 10);
  assert.equal(report.calls[0].telemetry.firstTextMs, null);
  assert.doesNotMatch(JSON.stringify(report), /private-endpoint|secret-key/);
});

test('CLI defaults to a three-chapter dry-run without creating output', t => {
  const cli = new URL('../scripts/novel-sequential-check.mjs', import.meta.url);
  assert.ok(fs.existsSync(cli), 'dry-run CLI must exist');
  const out = destination(t);
  const child = spawnSync(process.execPath, [cli.pathname.replace(/^\/([A-Za-z]:)/u, '$1'), '--out', out], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(JSON.parse(child.stdout).plannedChapters, 3);
  assert.match(JSON.parse(child.stdout).sourceText, /林禾为女性.*她/);
  assert.equal(fs.existsSync(out), false);
});

test('resume starts at failed settlement, preserves earlier evidence and applies a fresh call budget', async t => {
  const run = await runner();
  const out = destination(t);
  const first = await run({ destination: out, chapters: [{ brief: '一' }, { brief: '二' }], targetLength: 80,
    discoveredSkills: skills, maxCalls: 17, modelCall: async prompt => response(prompt) });
  assert.equal(first.status, 'budget_exhausted');
  assert.equal(first.chapters[1].currentStage, 'settle');
  const before = fs.readFileSync(path.join(out, 'report.json'), 'utf8');
  const memory = first.chapters[0].stages.settle.settlement.filePath;
  const savedMemory = fs.readFileSync(memory, 'utf8');
  const prompts = [];
  const resumed = await run({ destination: out, resume: true, discoveredSkills: skills, maxCalls: 1,
    modelCall: async prompt => { prompts.push(prompt); return response(prompt); } });
  assert.equal(resumed.status, 'completed');
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /阶段：沉淀/);
  assert.match(prompts[0], /当前章节：2/);
  assert.equal(resumed.calls.length, 18);
  assert.deepEqual(resumed.calls.slice(0, 17), first.calls);
  assert.deepEqual(resumed.chapters[0], first.chapters[0]);
  assert.deepEqual(resumed.chapters[1].stages.revision, first.chapters[1].stages.revision);
  assert.equal(fs.readFileSync(memory, 'utf8'), savedMemory);
  assert.equal(resumed.attempts.at(-1).calls, 1);
  assert.equal(fs.readFileSync(resumed.attempts.at(-1).previousReport, 'utf8'), before);
});

test('resume rejects changed model, case, snapshot or saved memory before calls or report mutation', async t => {
  const run = await runner();
  const out = destination(t);
  const first = await run({ destination: out, chapters: [{ brief: '一' }, { brief: '二' }], targetLength: 80,
    discoveredSkills: skills, maxCalls: 10, modelCall: async prompt => response(prompt) });
  const reportPath = path.join(out, 'report.json');
  const before = fs.readFileSync(reportPath, 'utf8');
  let calls = 0;
  const resume = extra => run({ destination: out, resume: true, discoveredSkills: skills,
    modelCall: async prompt => { calls++; return response(prompt); }, ...extra });
  await assert.rejects(resume({ model: 'different' }), /模型/);
  await assert.rejects(resume({ sourceText: '改过的设定' }), /设定|任务/);
  const file = path.join(out, 'pipelines', first.chapters[1].id + '.json');
  const saved = fs.readFileSync(file, 'utf8');
  const changed = JSON.parse(saved);
  changed.inputSnapshot.brief = '换一个故事';
  fs.writeFileSync(file, JSON.stringify(changed));
  await assert.rejects(resume({}), /记录|来源/);
  fs.writeFileSync(file, saved);
  const memory = first.chapters[0].stages.settle.settlement.filePath;
  const original = fs.readFileSync(memory, 'utf8');
  fs.writeFileSync(memory, '林禾已经知道17号。\n' + original);
  await assert.rejects(resume({}), /产物|沉淀/);
  fs.writeFileSync(memory, original + '\n改过的记忆');
  await assert.rejects(resume({}), /产物|沉淀/);
  assert.equal(calls, 0);
  assert.equal(fs.readFileSync(reportPath, 'utf8'), before);
  assert.equal(fs.existsSync(path.join(out, 'attempts')), false);
});

test('an exclusive check lock prevents concurrent paid resume calls', async t => {
  const run = await runner();
  const out = destination(t);
  let release;
  let entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  const active = run({ destination: out, chapters: [{ brief: '一' }], maxCalls: 1, discoveredSkills: skills,
    modelCall: async prompt => { entered(); await pending; return response(prompt); } });
  await ready;
  try {
    await assert.rejects(run({ destination: out, resume: true, modelCall: async () => assert.fail('duplicate call') }), { code: 'EEXIST' });
  } finally { release(); }
  await active;
  assert.equal(fs.existsSync(path.join(out, '.sequential-check.lock')), false);
});

test('resume never restarts a blocked or active check', async t => {
  const run = await runner();
  const out = destination(t);
  const report = await run({ destination: out, chapters: [{ brief: '一' }], discoveredSkills: skills,
    modelCall: async () => 'BLOCKING_CONFLICT: 不一致' });
  assert.equal(report.status, 'blocked');
  const options = { destination: out, resume: true, modelCall: async () => assert.fail('must not call') };
  await assert.rejects(run(options), /阻断|blocked/);
  report.status = 'running';
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report));
  await assert.rejects(run(options), /运行|running/);
});

test('elapsed budget includes response time and prevents subsequent stages', async t => {
  const run = await runner();
  let calls = 0;
  const report = await run({ destination: destination(t), chapters: [{ brief: '一' }], discoveredSkills: skills, budgetMs: 150,
    modelCall: async (prompt, parameters) => {
      calls++;
      assert.ok(parameters.timeoutMs <= 150);
      await new Promise(resolve => setTimeout(resolve, 180));
      throw new Error('timeout');
    } });
  assert.ok(calls <= 1);
  assert.equal(report.status, 'budget_exhausted');
  assert.ok(report.chapters.every(chapter => chapter.stages.architecture.status === 'pending'));
});
