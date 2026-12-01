import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { retrieveNovelProjectMemories } from '../lib.mjs';
import { buildNovelCharacterStateContext } from '../novel-character-state.mjs';
import { validateNovelPipelineStageOutput, createNovelPipeline, persistNovelPipelineSettlement } from '../novel-pipeline.mjs';

const world = { subject: '铜钥匙', aspect: '持有人', value: '周叔', evidence: '铜钥匙仍在周叔手里。' };
const knowledge = { character: '林禾', fact: '钥匙已转交', status: 'known', evidence: '林禾这才得知，钥匙在上一章已交给陈师傅。' };
const entry = (chapter, fields, suffix = 'a') => ({ chapter, relativePath: `第${chapter}章-${suffix}.md`, text: JSON.stringify({ chapter, ...fields }) });
const base = { chapter: 3, summary: '核对钥匙', facts: [], characterChanges: [], plantedClues: [], resolvedClues: [], nextConstraints: [] };

test('ledger separates world change from later knowledge and preserves dated supersession', () => {
  const entries = [entry(1, { worldStates: [{ ...world, occurredChapter: 1 }] }),
    entry(2, { worldStates: [{ ...world, value: '陈师傅', evidence: '周叔把钥匙交给陈师傅。', occurredChapter: 2 }] }),
    entry(3, { knowledgeStates: [{ ...knowledge, learnedChapter: 3 }] })];
  const before = JSON.stringify(entries);
  const context = buildNovelCharacterStateContext(entries, 4);
  assert.equal(context.ledger?.events.length, 3);
  const [first, transfer, learned] = context.ledger.events;
  assert.equal(transfer.occurredChapter, 2);
  assert.equal(learned.learnedChapter, 3);
  assert.equal(learned.recordedChapter, 3);
  assert.equal(learned.kind, 'knowledge');
  assert.equal(transfer.kind, 'world');
  assert.deepEqual(transfer.supersedes, [first.id]);
  assert.deepEqual(learned.supersedes, []);
  assert.ok(transfer.sources.some(s => s.relativePath === '第2章-a.md'));
  assert.deepEqual(buildNovelCharacterStateContext([...entries].reverse(), 4).ledger, context.ledger);
  assert.equal(JSON.stringify(entries), before);
  const earlier = buildNovelCharacterStateContext(entries, 3);
  assert.equal(earlier.ledger.events.length, 2);
  assert.ok(earlier.records.some(r => r.subject === '铜钥匙' && r.value === '陈师傅'));
  assert.doesNotMatch(earlier.promptBlock, /林禾这才得知/);
});

test('same-chapter alternatives are retained and superseded together without cross-actor links', () => {
  const entries = [entry(1, { worldStates: [world] }), entry(1, { worldStates: [{ ...world, value: '陈师傅' }] }, 'b'),
    entry(2, { worldStates: [{ ...world, value: '林禾' }] }), entry(2, { knowledgeStates: [knowledge, { ...knowledge, character: '周叔' }] })];
  const { ledger } = buildNovelCharacterStateContext(entries, 3);
  assert.ok(ledger, 'history ledger must exist');
  const old = ledger.events.filter(e => e.recordedChapter === 1);
  assert.equal(old.length, 2);
  assert.ok(old.every(e => e.conflict && e.occurredChapter === null));
  const current = ledger.events.find(e => e.kind === 'world' && e.recordedChapter === 2);
  assert.deepEqual([...current.supersedes].sort(), old.map(e => e.id).sort());
  assert.ok(ledger.events.filter(e => e.kind === 'knowledge').every(e => e.supersedes.length === 0 && e.learnedChapter === null));
});

test('settlement validates dates and evidence and replaces model-authored ledger metadata', () => {
  const validate = fields => validateNovelPipelineStageOutput('settle', JSON.stringify({ ...base, ...fields }), { id: 'ledger-test', chapterNumber: 3 },
    [{ stage: 'revision', output: `${world.evidence}${knowledge.evidence}` }]);
  for (const occurredChapter of [4, 0, '2', -1, 1.5, null]) {
    assert.equal(validate({ worldStates: [{ ...world, occurredChapter }] }).valid, false, `invalid occurrence ${occurredChapter}`);
  }
  assert.equal(validate({ worldStates: [{ ...world, evidence: '并不存在。' }] }).valid, false);
  assert.equal(validate({ knowledgeStates: [{ ...knowledge, learnedChapter: 4 }] }).valid, false);
  const result = validate({ worldStates: [world], knowledgeStates: [knowledge], stateLedger: { events: [{ id: 'FORGED' }] } });
  assert.equal(result.valid, true, result.problems.join('\n'));
  const parsed = JSON.parse(result.normalizedOutput);
  assert.equal(parsed.worldStates[0].occurredChapter, 3);
  assert.equal(parsed.knowledgeStates[0].learnedChapter, 3);
  assert.equal(parsed.stateLedger.events.length, 2);
  assert.doesNotMatch(JSON.stringify(parsed.stateLedger), /FORGED/);
});

test('ledger history is bounded and excludes invalid provenance and unsupported unknown', () => {
  const entries = Array.from({ length: 300 }, (_, i) => entry(i + 1, { worldStates: [{ ...world, value: `人${i}` }] }));
  entries.push(entry(2, { chapter: 900, worldStates: [{ ...world, value: 'POISON' }] }));
  entries.push(entry(301, { knowledgeStates: [{ ...knowledge, status: 'unknown', evidence: '林禾保持沉默。' }] }));
  const { ledger } = buildNovelCharacterStateContext(entries, 302);
  assert.ok(ledger, 'history ledger must exist');
  assert.ok(ledger.events.length <= 256 && JSON.stringify(ledger.events).length <= 64000);
  assert.ok(ledger.omittedEvents > 0);
  assert.equal(ledger.totalEvents, 300);
  assert.doesNotMatch(JSON.stringify(ledger), /POISON|林禾保持沉默/);
});

test('persisted transitions retain IDs, citations and replacement links after reload without editing old files', t => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-roundtrip-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const firstPipeline = createNovelPipeline({ projectPath: root, chapterNumber: 1 }, { id: 'pipeline-ledger-one' });
  const first = validateNovelPipelineStageOutput('settle', JSON.stringify({ ...base, chapter: 1, worldStates: [world] }), firstPipeline, [{ stage: 'revision', output: world.evidence }]);
  assert.equal(first.valid, true);
  const file = persistNovelPipelineSettlement(firstPipeline, { output: first.normalizedOutput });
  const original = readFileSync(file.filePath, 'utf8');
  const prior = retrieveNovelProjectMemories(root, { chapter: 2 }).characterState;
  const event = JSON.parse(first.normalizedOutput).stateLedger.events[0];
  assert.equal(prior.ledger.events[0].id, event.id);
  assert.deepEqual(prior.ledger.events[0].sources, event.sources);
  const secondPipeline = createNovelPipeline({ projectPath: root, chapterNumber: 2 }, { id: 'pipeline-ledger-two' });
  const changed = { ...world, value: '林禾', evidence: '周叔将钥匙交给林禾。' };
  const second = validateNovelPipelineStageOutput('settle', JSON.stringify({ ...base, chapter: 2, worldStates: [changed] }), secondPipeline,
    [{ stage: 'revision', output: changed.evidence }], prior.records);
  assert.equal(second.valid, true);
  persistNovelPipelineSettlement(secondPipeline, { output: second.normalizedOutput });
  const after = retrieveNovelProjectMemories(root, { chapter: 3 }).characterState;
  const saved = JSON.parse(second.normalizedOutput).stateLedger.events[0];
  assert.deepEqual(saved.supersedes, [event.id]);
  assert.equal(after.ledger.events[1].id, saved.id);
  assert.deepEqual(after.ledger.events[1].supersedes, saved.supersedes);
  assert.equal(after.records[0].value, '林禾');
  assert.equal(readFileSync(file.filePath, 'utf8'), original);
});
