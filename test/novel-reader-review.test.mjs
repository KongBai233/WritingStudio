import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as quality from '../novel-quality-verification.mjs';
import { verifyNovelRevisionQuality } from '../novel-pipeline.mjs';

const prose = '他推开院门，又把刚才的话解释了一遍，直到对方移开目光才停下来。';
const readerOutput = (issues = []) => JSON.stringify({ summary: '这段解释重复，打断了人物之间的张力。', issues });
const defect = { severity: 'major', category: 'anti_ai', evidence: '又把刚才的话解释了一遍', fix: '删去重复解释，通过对方的动作呈现反应。' };
const semantic = JSON.stringify({ chapter: 1, summary: '语义复审通过', issueResults: [], newIssues: [], scores: { editorialQuality: 85, retentionPotential: 80 }, nextActions: [] });

test('independent reviews start together and assessment waits for both', async () => {
  const semanticGate = Promise.withResolvers();
  const readerGate = Promise.withResolvers();
  const calls = [];
  let completed = false;
  const pending = verifyNovelRevisionQuality({ revision: prose, readerReview: true, modelCall: prompt => {
    calls.push(prompt);
    return prompt.startsWith('# 正文盲读') ? readerGate.promise : semanticGate.promise;
  } }).then(result => { completed = true; return result; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 2, 'reader must start before semantic finishes');
    readerGate.resolve(readerOutput([defect]));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(completed, false);
  } finally {
    readerGate.resolve(readerOutput([defect]));
    semanticGate.resolve(semantic);
  }
  const result = await pending;
  assert.equal(calls.length, 2);
  assert.equal(result.verification.readerReview.valid, true);
  assert.equal(quality.computeNovelPublicationAssessment({ verification: result.verification }).status, 'needs_work');
});

test('semantic failure still waits for reader evidence and keeps readiness closed', async () => {
  const gate = Promise.withResolvers();
  let completed = false;
  const pending = verifyNovelRevisionQuality({ revision: prose, readerReview: true, modelCall: async prompt => {
    if (prompt.startsWith('# 正文盲读')) return gate.promise;
    throw new Error('offline');
  } }).then(result => { completed = true; return result; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(completed, false);
  gate.resolve(readerOutput([defect]));
  const { verification } = await pending;
  assert.equal(verification.valid, false);
  assert.equal(verification.readerReview.valid, true);
  assert.equal(verification.issues[0].source, 'reader');
});

test('each overlapping branch keeps its own single correction and isolated context', async () => {
  let semanticCalls = 0, readerCalls = 0;
  const result = await verifyNovelRevisionQuality({ revision: prose, memoryContext: 'MEMORY_SECRET', readerReview: true,
    modelCall: async prompt => {
      if (prompt.startsWith('# 正文盲读')) {
        assert.doesNotMatch(prompt, /MEMORY_SECRET|issueResults/);
        return ++readerCalls === 1 ? '{}' : readerOutput();
      }
      return ++semanticCalls === 1 ? '{}' : semantic;
    } });
  assert.equal(semanticCalls, 2);
  assert.equal(readerCalls, 2);
  assert.equal(result.verification.valid, true);
  assert.equal(result.verification.readerReview.valid, true);
});

test('reader prompt contains only prose and fixed criteria, never editorial context', () => {
  const prompt = quality.buildNovelReaderReviewPrompt(prose);
  assert.ok(prompt.includes(prose));
  assert.match(prompt, /盲读|读者/);
  assert.match(prompt, /重复解释/);
  assert.doesNotMatch(prompt, /# 当前章纲|# 初稿|# 项目风格契约|scores/);
  assert.match(prompt, /正文盲读 v4/);
  assert.ok(prompt.indexOf('先逐句核对') < prompt.indexOf('描写或解释重复'));
});

test('reader accepts located evidence and rejects invented quotations or invalid severity', () => {
  assert.equal(quality.parseNovelReaderReview(readerOutput([defect]), prose).valid, true);
  assert.equal(quality.parseNovelReaderReview(readerOutput([{ ...defect, evidence: '原文没有这句话' }]), prose).valid, false);
  assert.equal(quality.parseNovelReaderReview(readerOutput([{ ...defect, severity: 'whatever' }]), prose).valid, false);
});

test('valid semantic assessment cannot hide a major blind reader issue and its source persists', async () => {
  const prompts = [];
  const replies = [semantic, readerOutput([defect])];
  const result = await verifyNovelRevisionQuality({ chapter: 1, revision: prose, draft: 'DRAFT_SECRET', outline: 'OUTLINE_SECRET', memoryContext: 'MEMORY_SECRET', styleContext: 'STYLE_SECRET', readerReview: true,
    modelCall: async prompt => { prompts.push(prompt); return replies.shift(); } });
  assert.equal(prompts.length, 2);
  assert.doesNotMatch(prompts[1], /DRAFT_SECRET|OUTLINE_SECRET|MEMORY_SECRET|STYLE_SECRET|85/);
  assert.equal(result.verification.issues[0].id, 'B001');
  assert.equal(result.verification.issues[0].source, 'reader');
  const assessment = quality.computeNovelPublicationAssessment({ verification: result.verification });
  assert.equal(assessment.status, 'needs_work');
  assert.equal(assessment.readerReview.valid, true);
});

test('invalid reader responses retry once and remain retryable with prose unchanged', async () => {
  let calls = 0;
  const result = await verifyNovelRevisionQuality({ chapter: 1, revision: prose, readerReview: true, modelCall: async () => ++calls === 1 ? semantic : readerOutput([{ ...defect, evidence: '不存在的句子' }]) });
  assert.equal(calls, 3);
  const assessment = quality.computeNovelPublicationAssessment({ verification: result.verification });
  assert.equal(assessment.status, 'needs_work');
  assert.equal(assessment.retryable, true);
  assert.ok(assessment.reasonCodes.includes('reader_review_invalid'));
});

test('unavailable reader fails closed without discarding semantic findings', async () => {
  let calls = 0;
  const result = await verifyNovelRevisionQuality({ chapter: 1, revision: prose, readerReview: true, modelCall: async () => { if (++calls === 1) return semantic; throw new Error('offline'); } });
  assert.equal(calls, 2);
  assert.ok(quality.computeNovelPublicationAssessment({ verification: result.verification }).reasonCodes.includes('reader_review_unavailable'));
});

test('reader B issues must survive into the next semantic ledger even when fresh blind reading is quiet', async () => {
  const previousIssues = [{ id: 'B001', ...defect, source: 'reader', status: 'unresolved' }];
  const prompts = [];
  const result = await verifyNovelRevisionQuality({ chapter: 1, revision: prose, previousIssues, readerReview: true,
    modelCall: async prompt => { prompts.push(prompt); return prompt.includes('正文盲读') ? readerOutput() : semantic; } });
  assert.match(prompts[0], /B001/);
  assert.equal(result.verification.valid, false);
  assert.equal(result.verification.issues[0].id, 'B001');
});

test('fresh blind findings reopen the same B issue without ID collisions', () => {
  const previous = { valid: true, issues: [{ id: 'B001', ...defect, source: 'reader', status: 'resolved', revisedEvidence: defect.evidence }] };
  const result = quality.mergeNovelReaderReview(previous, { valid: true, issues: [defect, { ...defect, evidence: '对方移开目光' }] });
  assert.deepEqual(result.issues.map(issue => issue.id), ['B001', 'B002']);
  assert.equal(result.issues[0].status, 'unresolved');
  const unresolved = quality.mergeNovelReaderReview({ valid: true, issues: [{ ...previous.issues[0], status: 'unresolved' }] }, { valid: true, issues: [{ ...defect, severity: 'minor' }] });
  assert.equal(unresolved.issues[0].severity, 'major');
});

test('desktop server enables blind reading for generation and re-verification', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(server, /executeNovelPipelineStage\(pipeline,\s*\{\s*readerReview: true/);
  assert.match(server, /reverifyNovelPipelineRevision\(pipeline,\s*\{\s*readerReview: true/);
});

test('quality card shows reader state and escaped summary while legacy remains unassessed', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const source = app.slice(app.indexOf('const novelPublicationStatusLabels ='), app.indexOf('async function reverifyCurrentNovelQuality'));
  const box = { classList: { remove() {} }, innerHTML: '' };
  const render = new Function('$', 'escapeHtml', 'assessment', `${source};renderNovelPublicationAssessment(assessment);`);
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  render(id => id === 'scoreBox' ? box : null, escape, { status: 'needs_work', retryable: true, readerReview: { valid: false, attempts: 2, summary: '<img src=x onerror=alert(1)>' } });
  assert.match(box.innerHTML, /读者盲读/);
  assert.match(box.innerHTML, /未完成/);
  assert.match(box.innerHTML, /&lt;img/);
  assert.doesNotMatch(box.innerHTML, /<img/);
  assert.match(box.innerHTML, /reverifyNovelQuality/);
  render(id => id === 'scoreBox' ? box : null, escape, null);
  assert.match(box.innerHTML, /未记录/);
});


test('reader recovers canonical prose spans across CRLF and reflowed whitespace while still rejecting paraphrases', () => {
  const crlfProse = [
    '第一段铺陈值班室的灯光与桌面细节，交代人物处境。',
    '',
    '周叔把登记簿推到桌心，',
    '又把刚才的话解释了一遍。',
    '',
    '第三段记录窗外的风声与站台铁门的晃动，气氛保持克制。',
    '',
    '第四段描写桌上茶杯凉透后的水雾与墙上老式挂钟的走动。',
    '',
    '第五段写林禾把手指从桌沿收回，静静看着登记簿边角。',
    '',
    '临走前，他再次叮嘱了一遍登记流程，',
    '直到对方移开目光才停下来。'
  ].join('\r\n');
  const reflowedFinding = {
    severity: 'minor',
    category: 'style',
    evidence: '临走前，他再次叮嘱了一遍登记流程，\n直到对方移开目光才停下来。',
    relatedEvidence: ['周叔把登记簿推到桌心，又把刚才的话解释了一遍。'],
    fix: '保留前文一次说明，删去结尾重复叮嘱。'
  };
  const parsed = quality.parseNovelReaderReview(readerOutput([reflowedFinding]), crlfProse);
  assert.equal(parsed.valid, true, parsed.problems.join('；'));
  assert.equal(parsed.issues[0].evidence, '临走前，他再次叮嘱了一遍登记流程，\r\n直到对方移开目光才停下来。');
  assert.equal(parsed.issues[0].relatedEvidence[0], '周叔把登记簿推到桌心，\r\n又把刚才的话解释了一遍。');

  // Primary evidence dropping an internal line break must still be rejected
  const droppedNewline = quality.parseNovelReaderReview(readerOutput([{
    ...reflowedFinding,
    evidence: '临走前，他再次叮嘱了一遍登记流程，直到对方移开目光才停下来。'
  }]), crlfProse);
  assert.equal(droppedNewline.valid, false);

  // Recovered canonical spans must work directly with buildNovelSceneRepairPlan
  const plan = quality.buildNovelSceneRepairPlan({
    revision: crlfProse,
    unresolvedIssues: [{ ...parsed.issues[0], id: 'B001', status: 'unresolved', revisedEvidence: parsed.issues[0].evidence }]
  });
  assert.ok(plan && plan.scenes.length >= 1, 'canonicalized reader evidence should open scene repair windows');

  // Paraphrase or changed punctuation must still be rejected
  const paraphrased = quality.parseNovelReaderReview(readerOutput([{
    ...reflowedFinding,
    evidence: '临走前，他再次叮嘱了一遍登记流程；直到对方移开目光才停下来。'
  }]), crlfProse);
  assert.equal(paraphrased.valid, false);

  // Whitespace-only duplicate between evidence and relatedEvidence must be rejected
  const dupRelated = quality.parseNovelReaderReview(readerOutput([{
    ...reflowedFinding,
    relatedEvidence: ['临走前，他再次叮嘱了一遍登记流程，\n直到对方移开目光才停下来。']
  }]), crlfProse);
  assert.equal(dupRelated.valid, false);
});

test('reader prompt and parser give actionable category diagnostics for format correction', async () => {
  const prompt = quality.buildNovelReaderReviewPrompt(prose);
  assert.match(prompt, /重复描写、重复解释归入 style/);

  const badCategory = quality.parseNovelReaderReview(readerOutput([{
    ...defect,
    category: 'repetition'
  }]), prose);
  assert.equal(badCategory.valid, false);
  assert.ok(badCategory.problems.some(p => p.includes('repetition') && p.includes('style')), badCategory.problems.join('；'));

  const seenPrompts = [];
  const retried = await quality.reviewNovelAsReader(prose, async p => {
    seenPrompts.push(p);
    return seenPrompts.length === 1
      ? readerOutput([{ ...defect, category: 'repetition' }])
      : readerOutput([{ ...defect, category: 'style' }]);
  });
  assert.equal(retried.valid, true);
  assert.equal(retried.attempts, 2);
  assert.match(seenPrompts[1], /repetition/);
  assert.match(seenPrompts[1], /归入 style/);
});
