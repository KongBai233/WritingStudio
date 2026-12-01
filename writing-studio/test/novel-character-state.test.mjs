import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { retrieveNovelProjectMemories } from '../lib.mjs';
import { validateNovelPipelineStageOutput } from '../novel-pipeline.mjs';
import { buildNovelCharacterStateContext } from '../novel-character-state.mjs';

test('knowledge constraints survive many unrelated descriptive states', () => {
  const entries = Array.from({ length: 70 }, (_, i) => ({ chapter: 1, relativePath: `${i}.md`, text: JSON.stringify({ chapter: 1, characterStates: [{ character: `人物${i}`, aspect: '外貌', value: '黑发', evidence: '他长着黑发。' }] }) }));
  entries.push({ chapter: 1, relativePath: 'secret.md', text: JSON.stringify({ chapter: 1, knowledgeStates: [{ character: '沈砚', fact: '密道', status: 'unknown', evidence: '沈砚不知密道。' }] }) });
  const result = buildNovelCharacterStateContext(entries, 2);
  assert.ok(result.records.some(r => r.type === 'knowledgeStates' && r.character === '沈砚'));
});

test('an oversized conflict group does not starve later usable state groups', () => {
  const entries = Array.from({ length: 70 }, (_, i) => ({ chapter: 1, relativePath: `${i}.md`, text: JSON.stringify({ chapter: 1, characterStates: [{ character: 'A', aspect: '位置', value: `位置${i}`, evidence: '他来到这里。' }] }) }));
  entries.push({ chapter: 1, relativePath: 'z.md', text: JSON.stringify({ chapter: 1, characterStates: [{ character: 'Z', aspect: '伤势', value: '受伤', evidence: '他受伤了。' }] }) });
  const result = buildNovelCharacterStateContext(entries, 2);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].character, 'Z');
  assert.match(result.notices.join(''), /预算/);
});

const record = { character: '沈砚', fact: '密道入口', status: 'unknown', evidence: '沈砚还不知道密道入口。' };
const settlement = updates => ({ chapter: 1, summary: '本章结束', facts: [], characterChanges: [], plantedClues: [], resolvedClues: [], nextConstraints: [], ...updates });

test('malformed historical rows preserve valid siblings without weakening new settlement validation', () => {
  const data = settlement({
    characterStates: [{ character: '沈砚', aspect: '伤势', value: '受伤', evidence: '他的手臂受伤。' }],
    knowledgeStates: [null, { ...record, status: 'maybe' }, { ...record, fact: '坏记录', evidence: null }, record]
  });
  const entry = { chapter: 1, relativePath: 'mixed.md', text: JSON.stringify(data) };
  const original = entry.text;
  const context = buildNovelCharacterStateContext([entry], 2);
  assert.equal(context.records.length, 2);
  assert.ok(context.records.some(r => r.fact === record.fact && r.status === 'unknown'));
  assert.ok(context.records.some(r => r.aspect === '伤势'));
  assert.deepEqual(context.identityHints, []);
  assert.match(context.notices.join('\n'), /knowledgeStates\[0\]/);
  assert.equal(entry.text, original);
  assert.equal(validateNovelPipelineStageOutput('settle', entry.text, { chapterNumber: 1 }, [{ stage: 'revision', output: record.evidence }]).valid, false);
});

test('invalid or oversized historical arrays preserve the other collection without truncation', () => {
  for (const characterStates of [null, {}, Array(33).fill({ character: '沈砚', aspect: '伤势', value: '受伤', evidence: '受伤了。' })]) {
    const result = buildNovelCharacterStateContext([{ chapter: 1, relativePath: 'array.md', text: JSON.stringify(settlement({ characterStates, knowledgeStates: [record] })) }], 2);
    assert.equal(result.records.length, 1);
    assert.equal(result.records[0].fact, record.fact);
    assert.match(result.notices.join(''), /characterStates/);
  }
});

test('malformed-history notices share a bounded budget with evidence notices', () => {
  const entries = Array.from({ length: 100 }, (_, i) => ({ chapter: 1, relativePath: `${'长路径'.repeat(100)}-${i}.md`, text: JSON.stringify(settlement({ knowledgeStates: [null, { ...record, evidence: '他没有追问。' }] })) }));
  const result = buildNovelCharacterStateContext(entries, 2);
  assert.ok(result.notices.length <= 6);
  assert.ok(result.promptBlock.length < 3000);
  assert.match(result.notices.at(-1), /195/);
});

test('historical chapter mismatch rejects the entire entry with bounded provenance notices', () => {
  const entries = Array.from({ length: 100 }, (_, i) => ({ chapter: 1, relativePath: `${'长路径'.repeat(100)}-${i}.md`, text: JSON.stringify(settlement({ chapter: 2, knowledgeStates: [record] })) }));
  const result = buildNovelCharacterStateContext(entries, 3);
  assert.deepEqual(result.records, []);
  assert.deepEqual(result.identityHints, []);
  assert.ok(result.notices.length <= 6);
  assert.ok(result.promptBlock.length < 3000);
  assert.match(result.notices.at(-1), /95/);
});

test('unknown requires direct ignorance evidence rather than behavior or negated ignorance', () => {
  for (const evidence of ['张了张嘴，把目光从那四个字上挪开，又落回十七号。', '她没有追问父亲为何离开。', '她保持沉默。', '信封未拆，她没有读信。', '她不知不觉移开了目光。', '她不是不知道父亲为何离开。', '她不再不清楚事情的经过。', '她可能还不知道父亲为何离开。', '她假装不知道父亲为何离开。']) {
    const result = validateNovelPipelineStageOutput('settle', JSON.stringify(settlement({ knowledgeStates: [{ ...record, evidence }] })), { chapterNumber: 1 }, [{ stage: 'revision', output: evidence }]);
    assert.equal(result.valid, false, evidence);
  }
  for (const evidence of ['沈砚不知道密道入口。', '沈砚仍未得知密道入口。', '沈砚对此一无所知。', '沈砚没有追问，但仍不清楚入口在哪。']) {
    const result = validateNovelPipelineStageOutput('settle', JSON.stringify(settlement({ knowledgeStates: [{ ...record, evidence }] })), { chapterNumber: 1 }, [{ stage: 'revision', output: evidence }]);
    assert.equal(result.valid, true, evidence);
  }
});

test('unsupported legacy unknown does not erase valid knowledge or alter historical input', () => {
  const entries = [
    { chapter: 1, relativePath: 'one.md', text: JSON.stringify(settlement({ knowledgeStates: [{ ...record, status: 'known', evidence: '沈砚亲眼看见入口。' }] })) },
    { chapter: 2, relativePath: 'two.md', text: JSON.stringify(settlement({ chapter: 2, knowledgeStates: [{ ...record, evidence: '沈砚没有追问。' }, { ...record, character: '他人', evidence: '他人不知道密道入口。' }] })) }
  ];
  const original = JSON.stringify(entries);
  const context = buildNovelCharacterStateContext(entries, 3);
  assert.equal(context.records.find(r => r.character === '沈砚').status, 'known');
  assert.equal(context.records.find(r => r.character === '他人').status, 'unknown');
  assert.match(context.notices.join(''), /未知.*证据|unknown.*证据/);
  assert.equal(JSON.stringify(entries), original);
});

test('unsupported unknown notices are bounded and absence does not assert knowledge', () => {
  const entries = Array.from({ length: 100 }, (_, i) => ({ chapter: 1, relativePath: `${'长路径'.repeat(100)}-${i}.md`, text: JSON.stringify(settlement({ knowledgeStates: [{ ...record, character: `人${i}`, evidence: '他没有开口。' }] })) }));
  const context = buildNovelCharacterStateContext(entries, 2);
  assert.deepEqual(context.records, []);
  assert.ok(context.notices.length <= 6);
  assert.ok(context.promptBlock.length < 3000);
  assert.match(context.promptBlock, /不代表已知/);
});

test('excluded unknown retains bounded identity hints without a knowledge status', () => {
  const entries = Array.from({ length: 100 }, (_, i) => ({ chapter: 1, relativePath: `${i}.md`, text: JSON.stringify(settlement({ knowledgeStates: [{ ...record, character: `人${i}`, evidence: '他没有追问。' }] })) }));
  const context = buildNovelCharacterStateContext(entries, 2);
  assert.equal(context.records.length, 0);
  assert.ok(context.identityHints.length > 0 && context.identityHints.length <= 16);
  assert.ok(JSON.stringify(context.identityHints).length <= 2000);
  assert.ok(context.identityHints.every(r => r.fact === record.fact && r.chapter === 1 && !Object.hasOwn(r, 'status') && !Object.hasOwn(r, 'evidence')));
});

test('conjectural evidence cannot become known and can be retained as uncertain', () => {
  const row = { character: '林禾', fact: '父亲曾在车站等候她', status: 'known', evidence: '父亲望着进站方向，像是在等她。' };
  const validate = item => validateNovelPipelineStageOutput('settle', JSON.stringify(settlement({ knowledgeStates: [item] })), { chapterNumber: 1 }, [{ stage: 'revision', output: item.evidence }]);
  assert.equal(validate(row).valid, false);
  assert.equal(validate({ ...row, status: 'uncertain' }).valid, true);
  assert.equal(validate({ ...row, evidence: '父亲在照片背面写着：我在这里等林禾。' }).valid, true);
});

test('legacy conjectural knowledge is projected conservatively without dropping other records', () => {
  const entry = { chapter: 1, relativePath: 'old.md', text: JSON.stringify(settlement({ knowledgeStates: [
    { character: '林禾', fact: '父亲等候', status: 'known', evidence: '像是在等她。' }, record
  ] })) };
  const original = entry.text;
  const result = buildNovelCharacterStateContext([entry], 2);
  assert.equal(result.records.find(r => r.character === '林禾').status, 'uncertain');
  assert.equal(result.records.find(r => r.character === '沈砚').status, 'unknown');
  assert.match(result.notices.join(''), /推测/);
  assert.equal(entry.text, original);
});

test('legacy conjecture notices remain bounded alongside the state context budget', () => {
  const entries = Array.from({ length: 100 }, (_, i) => ({ chapter: 1, relativePath: `${'路径'.repeat(100)}-${i}.md`, text: JSON.stringify({ chapter: 1, knowledgeStates: [
    { character: `人物${i}`, fact: '父亲的去向', status: 'known', evidence: `似乎${'等'.repeat(998)}` }
  ] }) }));
  const result = buildNovelCharacterStateContext(entries, 2);
  assert.ok(result.notices.length <= 8);
  assert.ok(result.promptBlock.length < 18000);
  assert.match(result.notices.join(''), /另有/);
});

test('explicit references preserve prior names and update the same knowledge record', () => {
  const prior = { ...record, type: 'knowledgeStates', chapter: 1 };
  const updated = { ...record, fact: '密道位于井下', status: 'known', evidence: '沈砚看见井下的密道。', previousKey: record.fact };
  const parsed = settlement({ chapter: 2, knowledgeStates: [updated] });
  const result = validateNovelPipelineStageOutput('settle', JSON.stringify(parsed), { chapterNumber: 2 }, [{ stage: 'revision', output: updated.evidence }], [prior]);
  assert.equal(result.valid, true, result.problems.join('\n'));
  const output = JSON.parse(result.normalizedOutput);
  assert.equal(output.knowledgeStates[0].fact, record.fact);
  assert.equal(Object.hasOwn(output.knowledgeStates[0], 'previousKey'), false);
  const context = buildNovelCharacterStateContext([
    { chapter: 1, relativePath: 'one.md', text: JSON.stringify(settlement({ knowledgeStates: [record] })) },
    { chapter: 2, relativePath: 'two.md', text: result.normalizedOutput }
  ], 3);
  assert.equal(context.records.length, 1);
  assert.equal(context.records[0].status, 'known');
});

test('references cannot borrow another actor, state type, future state or missing name', () => {
  const updated = { ...record, status: 'known', previousKey: '位置' };
  for (const prior of [[], [{ character: '他人', fact: '位置', type: 'knowledgeStates', chapter: 1 }], [{ ...record, aspect: '位置', type: 'characterStates', chapter: 1 }], [{ ...record, fact: '位置', type: 'knowledgeStates', chapter: 2 }]]) {
    const result = validateNovelPipelineStageOutput('settle', JSON.stringify(settlement({ chapter: 2, knowledgeStates: [updated] })), { chapterNumber: 2 }, [{ stage: 'revision', output: updated.evidence }], prior);
    assert.equal(result.valid, false);
  }
});
test('settlement requires located evidence and valid bounded state records', () => {
  const validate = updates => validateNovelPipelineStageOutput('settle', JSON.stringify(settlement(updates)), { chapterNumber: 1 }, [{ stage: 'revision', output: record.evidence }]);
  assert.equal(validate({ knowledgeStates: [record] }).valid, true);
  assert.equal(validate({ knowledgeStates: [{ ...record, evidence: '不存在的句子' }] }).valid, false);
  assert.equal(validate({ knowledgeStates: [{ ...record, status: 'maybe' }] }).valid, false);
  assert.equal(validate({ knowledgeStates: Array(33).fill(record) }).valid, false);
  assert.equal(validate({ characterStates: [{ character: '沈砚', aspect: '伤势', value: '痊愈', evidence: '不存在' }] }).valid, false);
  assert.equal(validate({}).valid, true);
});

test('state context limits preserve complete conflict groups and report omitted entries', () => {
  const entries = Array.from({ length: 100 }, (_, i) => ({ chapter: 1, relativePath: `第1章-${i}.md`, text: JSON.stringify({ chapter: 1, characterStates: [{ character: `人物${i}`, aspect: '伤势', value: '受伤', evidence: '伤'.repeat(1000) }] }) }));
  const result = buildNovelCharacterStateContext(entries, 2);
  assert.ok(result.records.length < 64);
  assert.ok(result.promptBlock.length < 18000);
  assert.match(result.notices.join(''), /预算/);
});

test('memory state is temporal, independent of lexical ranking, actor-specific and conflict-preserving', t => {
  const root = mkdtempSync(join(tmpdir(), 'novel-state-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, '.writing-studio', 'memory');
  mkdirSync(dir, { recursive: true });
  const save = (chapter, suffix, fields) => writeFileSync(join(dir, `第${chapter}章-沉淀-${suffix}.md`), `# 第${chapter}章沉淀\n\n${JSON.stringify(settlement({ chapter, ...fields }))}`);
  save(1, 'a', { knowledgeStates: [record], characterStates: [{ character: '沈砚', aspect: '伤势', value: '受伤', evidence: '他的手臂受伤。' }] });
  save(2, 'a', { characterStates: [{ character: '沈砚', aspect: '伤势', value: '痊愈', evidence: '伤口已经愈合。' }], knowledgeStates: [{ ...record, character: '读者', status: 'known' }] });
  save(2, 'b', { characterStates: [{ character: '沈砚', aspect: '伤势', value: '恶化', evidence: '伤口继续恶化。' }] });
  save(18, 'a', { knowledgeStates: [{ ...record, status: 'known', evidence: 'FUTURE_SECRET' }] });
  const context = retrieveNovelProjectMemories(root, { chapter: 15, query: '市场买菜' });
  assert.match(context.promptBlock, /人物状态与知情范围/);
  assert.match(context.promptBlock, /unknown/);
  assert.match(context.promptBlock, /读者/);
  assert.match(context.promptBlock, /痊愈/);
  assert.match(context.promptBlock, /恶化/);
  assert.match(context.promptBlock, /冲突/);
  assert.doesNotMatch(context.promptBlock, /FUTURE_SECRET|他的手臂受伤/);
  assert.ok(context.characterState.records.every(r => r.chapter < 15 && r.relativePath));
});
