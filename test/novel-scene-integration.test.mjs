import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseNovelScenePlan } from '../novel-scene-acceptance.mjs';
import { parseNovelRevisionVerification, computeNovelPublicationAssessment, buildTargetedNovelRevisionPrompt } from '../novel-quality-verification.mjs';
import { STAGE_SKILLS, buildNovelPipelineStagePrompt, retryNovelPipelineStage, executeNovelPipelineStage, reverifyNovelPipelineRevision, NovelPipelineStore, validateNovelPipelineStageOutput, verifyNovelRevisionQuality, createNovelPipeline, startNovelPipelineStage, completeNovelPipelineStage, applyNovelPipelineRevisionReverification, nextExecutableStage } from '../novel-pipeline.mjs';

const outline = JSON.stringify({ chapter: 1, summary: '姐妹在旧书铺重新建立信任。', scenes: [{
  id: 'model-id', goal: '确认母亲是否来过', motivation: '姐姐担心失联的母亲', conflict: '妹妹怕承认自己隐瞒过来信',
  choice: '妹妹交出留存的信封', outcome: '姐姐决定先听解释，姐妹愿意共同寻找母亲'
}] });
const prose = '妹妹把信封放在柜台上，坦承自己害怕姐姐独自离开才没有及时转交；姐姐压住追问的念头，答应先听完信里的缘由，再和她一起寻找母亲。';
const scenes = parseNovelScenePlan(outline, 1).scenes;
const fulfilled = { id: 'S001', status: 'fulfilled', evidence: prose, change: '姐姐决定先听妹妹的解释，两人开始合作。', remainingProblem: '' };
const missing = { id: 'S001', status: 'missing', evidence: '', change: '', remainingProblem: '妹妹未交信，信任关系没有变化。' };
const response = extra => JSON.stringify({ chapter: 1, summary: '已核对', issueResults: [], newIssues: [], scores: { editorialQuality: 96, retentionPotential: 95 }, nextActions: [], ...extra });
const parse = extra => parseNovelRevisionVerification(response(extra), { chapter: 1, draftText: '', revisionText: prose, scenes });
function ready(input = {}) {
  let pipeline = createNovelPipeline({ title: '场景测试', executionMode: 'automatic', ...input });
  for (const stage of ['init', 'architecture', 'outline', 'draft', 'review']) {
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output: stage === 'outline' ? outline : `${stage}产物` });
  }
  return pipeline;
}

test('new outline generation requires structured plans and normalizes model scene IDs', () => {
  const invalid = validateNovelPipelineStageOutput('outline', '场景一：姐妹交谈。', { chapterNumber: 1 });
  assert.equal(invalid.valid, false);
  const valid = validateNovelPipelineStageOutput('outline', outline, { chapterNumber: 1 });
  assert.equal(valid.valid, true);
  assert.equal(JSON.parse(valid.normalizedOutput).scenes[0].id, 'S001');
});

test('scene verification rejects omissions and invented evidence and accepts quiet changes', () => {
  assert.equal(parse({}).valid, false);
  assert.equal(parse({ sceneResults: [{ ...fulfilled, evidence: '正文中没有这句话' }] }).valid, false);
  const result = parse({ sceneResults: [fulfilled] });
  assert.equal(result.valid, true);
  assert.deepEqual(result.verification.sceneAssessment.results, [fulfilled]);
});

test('high scores cannot bypass incomplete scenes and manual re-verification releases their gate', () => {
  const verification = parse({ sceneResults: [missing] }).verification;
  const assessment = computeNovelPublicationAssessment({ verification });
  assert.equal(assessment.status, 'needs_work');
  assert.ok(assessment.reasonCodes.includes('scene_coverage_incomplete'));
  const blocked = completeNovelPipelineStage(startNovelPipelineStage(ready()), 'revision', { output: prose, publicationAssessment: assessment });
  assert.equal(blocked.status, 'blocked');
  assert.equal(nextExecutableStage(blocked), '');
  assert.equal(blocked.stages.revision.output, prose);
  const cleared = computeNovelPublicationAssessment({ verification: parse({ sceneResults: [fulfilled] }).verification });
  const released = applyNovelPipelineRevisionReverification(blocked, { output: prose, publicationAssessment: cleared });
  assert.equal(nextExecutableStage(released), 'settle');
  assert.deepEqual(released.blockingIssues, []);
});

test('scene checks share the existing correction budget and fail closed on unavailability', async () => {
  let calls = 0;
  const prompts = [];
  const result = await verifyNovelRevisionQuality({ chapter: 1, outline, draft: '', revision: prose, modelCall: async prompt => {
    calls++;
    prompts.push(prompt);
    assert.match(prompt, /sceneResults/);
    return response({});
  } });
  assert.equal(calls, 2);
  assert.match(prompts[0], /同一段内.*连续原文/);
  assert.match(prompts[0], /不得拼接.*换行/);
  assert.equal(result.verification.sceneAssessment.valid, false);
  const assessment = computeNovelPublicationAssessment(result);
  assert.ok(assessment.reasonCodes.includes('scene_verification_invalid'));
  assert.equal(assessment.retryable, true);
  assert.equal(completeNovelPipelineStage(startNovelPipelineStage(ready()), 'revision', { output: prose, publicationAssessment: assessment }).status, 'blocked');
  const unavailable = await verifyNovelRevisionQuality({ chapter: 1, outline, revision: prose, modelCall: async () => { throw new Error('offline'); } });
  assert.equal(unavailable.verification.sceneAssessment.valid, false);
});

test('correction can restore scene validation; legacy outlines keep their prior contract', async () => {
  let calls = 0;
  const result = await verifyNovelRevisionQuality({ chapter: 1, outline, revision: prose, modelCall: async () => response(++calls === 1 ? {} : { sceneResults: [fulfilled] }) });
  assert.equal(calls, 2);
  assert.equal(result.verification.sceneAssessment.valid, true);
  const legacy = await verifyNovelRevisionQuality({ chapter: 1, outline: '旧的纯文字章纲', revision: prose, modelCall: async () => response({}) });
  assert.equal(legacy.verification.valid, true);
  assert.equal(legacy.verification.sceneAssessment, undefined);
});

test('scene review uses the same normalized Chinese chapter number as outline generation', async () => {
  const chapterOutline = JSON.stringify({ ...JSON.parse(outline), chapter: 15 });
  assert.equal(validateNovelPipelineStageOutput('outline', chapterOutline, { chapterNumber: '第十五章' }).valid, true);
  const result = await verifyNovelRevisionQuality({ chapter: '第十五章', outline: chapterOutline, revision: prose, modelCall: async prompt => {
    assert.match(prompt, /"chapter":15/);
    return response({ chapter: 15, sceneResults: [fulfilled] });
  } });
  assert.equal(result.verification.valid, true);
  assert.equal(result.verification.sceneAssessment.valid, true);
});

test('malformed structured scene plans cannot silently become legacy outlines', async () => {
  for (const malformed of [JSON.stringify({ chapter: 1, summary: '坏章纲', scenes: [{}] }), '{"chapter":1,"summary":"坏章纲","scenes":[', '```json\n{"chapter":1,"scenes":[']) {
    const result = await verifyNovelRevisionQuality({ chapter: 1, outline: malformed, revision: prose, modelCall: async () => response({}) });
    assert.equal(result.verification.sceneAssessment?.valid, false);
  }
});

test('targeted repair includes the missing scene and its specific unfinished change', () => {
  const prompt = buildTargetedNovelRevisionPrompt({ revision: prose, outline, sceneAssessment: { valid: true, results: [missing] }, assessmentReasons: ['scene_coverage_incomplete'] });
  assert.ok(prompt.includes(missing.remainingProblem));
  assert.match(prompt, /S001/);
});

for (const repairSucceeds of [true, false]) test(`scene-aware execution repairs once, re-verifies, and persists its final gate: ${repairSucceeds}`, async t => {
  const root = mkdtempSync(join(tmpdir(), 'scene-execution-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const discoveredSkills = STAGE_SKILLS.revision.map(name => {
    const dir = join(root, name);
    mkdirSync(dir);
    const path = join(dir, 'SKILL.md');
    writeFileSync(path, `---\nname: ${name}\ndescription: Test skill\n---\n# ${name}\nWrite fiction.\n`);
    return { name, runName: name, path, installed: true };
  });
  const pipeline = startNovelPipelineStage(ready({ targetLength: [...prose].length }));
  const outputs = [prose, response({ sceneResults: [missing] }), prose, response({ sceneResults: [repairSucceeds ? fulfilled : missing] })];
  const prompts = [];
  const result = await executeNovelPipelineStage(pipeline, { discoveredSkills, modelCall: async prompt => { prompts.push(prompt); return outputs.shift(); } });
  assert.equal(prompts.length, 4, 'generation, verification, one repair, and final verification only');
  assert.ok(prompts[2].includes(missing.remainingProblem));
  assert.match(prompts[3], /sceneResults/);
  assert.equal(result.publicationAssessment.revisionPasses, 2);
  const store = new NovelPipelineStore(join(root, 'store'));
  const completed = completeNovelPipelineStage(pipeline, 'revision', result);
  store.write(completed);
  const loaded = store.read(completed.id);
  assert.equal(loaded.stages.revision.publicationAssessment.sceneAssessment.results[0].status, repairSucceeds ? 'fulfilled' : 'missing');
  assert.equal(nextExecutableStage(loaded), repairSucceeds ? 'settle' : '');
  if (!repairSucceeds) {
    const retry = retryNovelPipelineStage(loaded);
    const built = buildNovelPipelineStagePrompt(retry, { discoveredSkills });
    assert.ok(built.prompt.includes(missing.remainingProblem), 'retry carries the previously identified scene problem');
  }
  const verified = await reverifyNovelPipelineRevision(loaded, { modelCall: async prompt => {
    assert.match(prompt, /sceneResults/);
    return response({ sceneResults: [fulfilled] });
  } });
  assert.equal(verified.output, prose);
  assert.equal(nextExecutableStage(applyNovelPipelineRevisionReverification(loaded, verified)), 'settle');
});
