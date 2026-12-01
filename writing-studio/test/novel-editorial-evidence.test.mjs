import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as quality from '../novel-quality-verification.mjs';
import { validateNovelPipelineStageOutput, verifyNovelRevisionQuality } from '../novel-pipeline.mjs';

const earlier = '父亲把单子折好放进抽屉，转身去烧水。';
const later = '面条盛好后，父亲又把那张单子压进抽屉。';
const prose = `${earlier}\n\n许宁把外套挂在椅背，坐下来等他端面。\n\n${later}`;
const issue = { severity: 'minor', category: 'style', evidence: later, relatedEvidence: [earlier], fix: '保留前面收好单子的动作，删除结尾重复收单据，保留留下吃饭的落点。' };
const readerOutput = issues => JSON.stringify({ summary: '单据收好后又被收了一次，结尾动作重复。', issues });
const semanticOutput = (issues = [], issueResults = []) => JSON.stringify({ chapter: 1, summary: '核对重复动作。', issueResults, newIssues: issues, scores: { editorialQuality: 82, retentionPotential: 80 }, nextActions: [] });
const parseSemantic = value => quality.parseNovelRevisionVerification(semanticOutput([value]), { chapter: 1, revisionText: prose, draftText: '旧稿' });

test('semantic and reader ledgers preserve paired quotations, including when a B issue reopens', () => {
  const semantic = parseSemantic(issue);
  assert.equal(semantic.valid, true);
  assert.deepEqual(semantic.verification.issues[0].relatedEvidence, [earlier]);
  const reader = quality.parseNovelReaderReview(readerOutput([issue]), prose);
  assert.equal(reader.valid, true);
  const merged = quality.mergeNovelReaderReview({ valid: true, issues: [] }, reader);
  assert.deepEqual(merged.issues[0].relatedEvidence, [earlier]);
  const replacement = '许宁把外套挂在椅背，坐下来等他端面。';
  const reopened = quality.mergeNovelReaderReview({ issues: [{ ...merged.issues[0], status: 'resolved' }] }, { valid: true, issues: [{ ...issue, relatedEvidence: [replacement] }] });
  assert.equal(reopened.issues[0].id, 'B001');
  assert.equal(reopened.issues[0].status, 'unresolved');
  assert.deepEqual(reopened.issues[0].relatedEvidence, [replacement]);
});

test('both review parsers reject invented, excessive, duplicate and malformed related quotations', () => {
  const invalid = [null, '不是数组', ['不存在的动作'], [''], [3], [later], [earlier, earlier], Array(4).fill(earlier), ['字'.repeat(501)]];
  for (const relatedEvidence of invalid) {
    const candidate = { ...issue, relatedEvidence };
    assert.equal(parseSemantic(candidate).valid, false, JSON.stringify(relatedEvidence));
    assert.equal(quality.parseNovelReaderReview(readerOutput([candidate]), prose).valid, false);
  }
});

test('legacy single-quote issues and empty related lists remain compatible', () => {
  const { relatedEvidence, ...legacy } = issue;
  assert.equal(parseSemantic(legacy).valid, true);
  assert.equal(quality.parseNovelReaderReview(readerOutput([legacy]), prose).valid, true);
  assert.equal(parseSemantic({ ...issue, relatedEvidence: [] }).valid, true);
  assert.equal(quality.parseNovelReaderReview(readerOutput([{ ...issue, relatedEvidence: [] }]), prose).valid, true);
});

test('initial review validates supplied paired evidence against the actual draft before it becomes an R issue', () => {
  const review = candidate => JSON.stringify({ chapter: 1, summary: '动作重复。', issues: [candidate], blockingIssues: [] });
  const artifacts = [{ stage: 'draft', output: prose }];
  assert.equal(validateNovelPipelineStageOutput('review', review(issue), { chapterNumber: 1 }, artifacts).valid, true);
  assert.equal(validateNovelPipelineStageOutput('review', review({ ...issue, relatedEvidence: ['未出现的前文'] }), { chapterNumber: 1 }, artifacts).valid, false);
  const ledger = quality.normalizeReviewIssueLedger(review(issue));
  assert.deepEqual(ledger[0].relatedEvidence, [earlier]);
  assert.equal(ledger[0].id, 'R001');
});

test('a paired issue opens both distant repair windows, preserving unrelated paragraphs', () => {
  const paragraphs = Array.from({ length: 11 }, (_, index) => `第${index + 1}段描写厨房中的独立细节，人物在这里作出不同的动作。`);
  paragraphs[1] = earlier;
  paragraphs[9] = later;
  const revision = paragraphs.join('\r\n\r\n');
  const defect = { ...issue, id: 'B001', status: 'unresolved', revisedEvidence: later };
  const plan = quality.buildNovelSceneRepairPlan({ revision, unresolvedIssues: [defect] });
  assert.equal(plan.scenes.length, 2);
  assert.ok(plan.scenes[0].original.includes(earlier));
  assert.ok(plan.scenes[1].original.includes(later));
  assert.deepEqual(plan.scenes.map(scene => scene.issueIds), [['B001'], ['B001']]);
  const edited = quality.applyNovelSceneRepairs(revision, JSON.stringify({ sceneEdits: plan.scenes.map((scene, i) => ({ sceneId: scene.id, replacement: i === 0 ? scene.original : scene.original.replace(later, '父亲把面端到桌上，在她对面坐下。') })) }), plan);
  assert.ok(edited.includes(paragraphs.slice(3, 8).join('\r\n\r\n')));
  assert.ok(edited.includes(earlier));
  assert.ok(!edited.includes(later));
  for (const relatedEvidence of [['不存在'], ['人物'], null]) {
    assert.equal(quality.buildNovelSceneRepairPlan({ revision, unresolvedIssues: [{ ...defect, relatedEvidence }] }), null);
  }
});

test('invalid paired reader evidence uses the existing single correction rather than entering the ledger', async () => {
  let calls = 0;
  const result = await quality.reviewNovelAsReader(prose, async () => {
    calls++;
    return readerOutput([{ ...issue, relatedEvidence: ['编造的前文'] }]);
  });
  assert.equal(calls, 2);
  assert.equal(result.valid, false);
  assert.equal(result.errorCode, 'reader_review_invalid');
  assert.deepEqual(result.issues, []);
});

test('paired evidence survives pipeline review and retry without extra model calls', async () => {
  let calls = 0;
  const initial = await verifyNovelRevisionQuality({ chapter: 1, revision: prose, draft: '初稿', readerReview: true,
    modelCall: async () => ++calls === 1 ? semanticOutput() : readerOutput([issue]) });
  assert.equal(calls, 2);
  const carried = initial.verification.issues[0];
  assert.deepEqual(carried.relatedEvidence, [earlier]);
  const prompts = [];
  await verifyNovelRevisionQuality({ chapter: 1, revision: prose, draft: '初稿', previousIssues: [carried], readerReview: true,
    modelCall: async prompt => {
      prompts.push(prompt);
      return prompts.length === 1 ? semanticOutput([], [{ issueId: 'B001', status: 'unresolved', revisedEvidence: later, remainingProblem: issue.fix }]) : readerOutput([]);
    } });
  assert.equal(prompts.length, 2);
  assert.ok(prompts[0].includes('relatedEvidence'));
  assert.ok(prompts[0].includes(earlier));
});

test('review and repair criteria preserve intentional echoes, actions and character-specific short dialogue', () => {
  const reader = quality.buildNovelReaderReviewPrompt(prose);
  assert.match(reader, /正文盲读 v4/);
  assert.match(reader, /relatedEvidence/);
  assert.match(reader, /动作.*状态|状态.*动作/);
  assert.match(reader, /必要.*重复|重复.*必要/);
  assert.match(reader, /说话.*方式|人物.*表达/);
  const semantic = quality.buildNovelRevisionVerificationPrompt({ revision: prose, styleContext: '父亲的关心藏在具体操作中。' });
  assert.match(semantic, /relatedEvidence/);
  assert.match(semantic, /项目.*声音|声音.*项目/);
  const repair = quality.buildTargetedNovelRevisionPrompt({ revision: prose, unresolvedIssues: [{ ...issue, id: 'B001' }] });
  assert.match(repair, /返修协议 v6/);
  assert.match(repair, /近义词|同义词/);
  assert.match(repair, /短对白/);
  assert.ok(reader.indexOf('relatedEvidence') < reader.indexOf('# 唯一阅读材料'));
  assert.ok(repair.indexOf('返修协议 v6') < repair.indexOf('# 当前章纲'));
});

test('review and repair check state inventories and new syntax defects without padding in-range prose', async () => {
  const { loadNovelApiSkillAdapters } = await import('../novel-skill-adapters.mjs');
  const writer = loadNovelApiSkillAdapters(['chapter-writer-cinematic']).instructions;
  const initial = loadNovelApiSkillAdapters(['chapter-revision-editor']).instructions;
  const review = loadNovelApiSkillAdapters(['webnovel-review']).instructions;
  const semantic = quality.buildNovelRevisionVerificationPrompt({ revision: '测试正文' });
  const reader = quality.buildNovelReaderReviewPrompt('测试正文');
  const repair = quality.buildTargetedNovelRevisionPrompt({ revision: '测试正文' });
  assert.match(writer, /记忆.*约束.*状态清单/);
  for (const prompt of [initial, repair]) assert.match(prompt, /允许.*范围.*不必补回目标/);
  for (const prompt of [review, semantic, reader]) assert.match(prompt, /主语.*动作顺序/);
  assert.match(semantic, /旧问题.*新.*问题/);
  assert.match(reader, /短句.*不是.*越低越好/);
  assert.ok(reader.indexOf('主语') < reader.indexOf('# 唯一阅读材料'));
  assert.ok(repair.indexOf('不必补回目标') < repair.indexOf('# 当前章纲'));
});

test('semantic scoring specifies the percentage scale before any project prose', () => {
  const prompt = quality.buildNovelRevisionVerificationPrompt({ revision: '唯一测试正文' });
  assert.match(prompt, /editorialQuality.*retentionPotential.*0—100分制/);
  assert.match(prompt, /80.*八十分/);
  assert.ok(prompt.indexOf('0—100分制') < prompt.indexOf('# 当前章纲'));
  const raw = JSON.parse(semanticOutput());
  raw.scores = { editorialQuality: 8, retentionPotential: 8 };
  const parsed = quality.parseNovelRevisionVerification(JSON.stringify(raw), { chapter: 1, revisionText: prose });
  assert.equal(parsed.verification.scores.editorialQuality, 8, 'never silently multiply an actual returned score');
});

test('the quality card shows escaped related quotations and leaves legacy issues readable', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const code = app.slice(app.indexOf('const novelPublicationStatusLabels ='), app.indexOf('async function reverifyCurrentNovelQuality'));
  const box = { classList: { remove() {} }, innerHTML: '' };
  const render = new Function('$', 'escapeHtml', 'assessment', `${code};renderNovelPublicationAssessment(assessment);`);
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  render(() => box, escape, { status: 'needs_work', issues: [{ ...issue, id: 'B001', relatedEvidence: ['<img src=x onerror=alert(1)>'] }] });
  assert.match(box.innerHTML, /关联证据/);
  assert.match(box.innerHTML, /&lt;img/);
  assert.doesNotMatch(box.innerHTML, /<img/);
  render(() => box, escape, { status: 'needs_work', issues: [{ id: 'R001', evidence: earlier, fix: '保留有效段落' }] });
  assert.match(box.innerHTML, /原始证据/);
  assert.doesNotMatch(box.innerHTML, /关联证据/);
});
