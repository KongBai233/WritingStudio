import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateNovelPipelineStageOutput } from '../novel-pipeline.mjs';
import { buildNovelQualityRepairPrompt, buildNovelRhythmInstructions } from '../novel-prose-quality.mjs';
import { buildTargetedNovelRevisionPrompt } from '../novel-quality-verification.mjs';
import { loadNovelApiSkillAdapters } from '../novel-skill-adapters.mjs';

const draft = [
  '值班室门轴发出沉闷的响声，林禾推门而入，周叔正伏在桌前，笔尖点在登记簿上，并未抬头。',
  '',
  '“车站要封了。”林禾将手里的铜钥匙放在桌面上，金属碰撞木面的声音在寂静中格外清晰。“我来取东西，父亲的包。”',
  '',
  '周叔终于抬起眼皮，目光越过老花镜审视着她，手指摩挲过粗糙的登记簿封面，最终停留在扉页处。'
].join('\n');

const reviewOutput = issue => JSON.stringify({
  chapter: 1,
  summary: '初稿存在超出章纲边界的问题。',
  issues: [issue],
  blockingIssues: []
});

const artifacts = [{ stage: 'draft', output: draft }];

test('review evidence must be a span that can be located in the draft', () => {
  const quoted = {
    severity: 'major', category: 'coverage',
    evidence: '周叔终于抬起眼皮，目光越过老花镜审视着她，手指摩挲过粗糙的登记簿封面，最终停留在扉页处。',
    relatedEvidence: [], fix: '删除翻阅登记簿的情节。'
  };
  assert.equal(validateNovelPipelineStageOutput('review', reviewOutput(quoted), { chapterNumber: 1 }, artifacts).valid, true);

  const invented = { ...quoted, evidence: '林禾凑近，目光扫过日期与签名栏，柜号赫然在目。' };
  const result = validateNovelPipelineStageOutput('review', reviewOutput(invented), { chapterNumber: 1 }, artifacts);
  assert.equal(result.valid, false);
  assert.ok(result.problems.some(problem => /evidence 必须是初稿中可逐字定位的连续原文/.test(problem)), result.problems.join('；'));
});

test('review evidence still locates when the model reflowed the whitespace', () => {
  const reflowed = {
    severity: 'minor', category: 'style',
    evidence: '周叔终于抬起眼皮，\n目光越过老花镜审视着她，手指摩挲过粗糙的登记簿封面，最终停留在扉页处。',
    relatedEvidence: [], fix: '改为具体动作。'
  };
  assert.equal(validateNovelPipelineStageOutput('review', reviewOutput(reflowed), { chapterNumber: 1 }, artifacts).valid, true);
});

test('a structured refusal report cannot be accepted as chapter prose', () => {
  const refusal = [
    '【判定】：已到达章末且无合规后续正文。',
    '',
    '【依据】：',
    '1. **章纲边界限制**：用户明确要求以周叔将登记簿推到两人之间结束。'
  ].join('\n');
  const result = validateNovelPipelineStageOutput('revision', refusal, { chapterNumber: 1 }, artifacts);
  assert.equal(result.valid, false);
  assert.ok(result.problems.some(problem => /混入报告、命令或执行说明/.test(problem)), result.problems.join('；'));
});

test('ordinary prose that merely mentions a decision is not treated as a report', () => {
  const prose = '林禾做了决定，把钥匙递了过去，他的手停在半空，最终还是接了下来。';
  assert.equal(validateNovelPipelineStageOutput('revision', prose, { chapterNumber: 1 }, artifacts).valid, true);
});

test('a placeholder continuation is never merged into the chapter body', () => {
  const source = readFileSync(new URL('../novel-pipeline.mjs', import.meta.url), 'utf8');
  assert.match(source, /CONTINUATION_PLACEHOLDER_WORDS/);
  assert.match(source, /if \(!hasProseBody\(continuation\)\)/);
  assert.match(source, /reason: 'empty_continuation'/);
});

test('placeholder detection accepts real prose and rejects placeholder replies', async () => {
  const { hasProseBody } = await import('../novel-pipeline.mjs');
  for (const placeholder of ['空', '无', '（略）', '暂无', '空内容', 'none', '——', 'N/A']) {
    assert.equal(hasProseBody(placeholder), false, placeholder);
  }
  for (const prose of ['周叔把登记簿推到桌子中央', '空房间里只剩下钟摆的声音。', '他推开门。']) {
    assert.equal(hasProseBody(prose), true, prose);
  }
});

test('a repair analysis report cannot be accepted as the revised chapter', () => {
  const analysis = [
    '【分析】',
    '1. **字数与区间核对**：',
    '   - 目标总字符数：800',
    '   - 允许区间下限：685（需补足至800，缺口约115字）',
    '   - 结论：需要补充约115-275字的内容。'
  ].join('\n');
  const result = validateNovelPipelineStageOutput('revision', analysis, { chapterNumber: 1 }, artifacts);
  assert.equal(result.valid, false);
  assert.ok(result.problems.some(problem => /混入报告、命令或执行说明/.test(problem)), result.problems.join('；'));
});

test('a labelled judgement later in the chapter is left alone', () => {
  const prose = [
    '周叔把登记簿推到桌子中间，指着某一行念出了领取条件，纸条上写着结论：本人不来，由林禾领取。',
    '',
    '林禾把这句话在心里过了两遍，才开口问那个柜号。'
  ].join('\n');
  assert.equal(validateNovelPipelineStageOutput('revision', prose, { chapterNumber: 1 }, artifacts).valid, true);
});

test('shared rhythm guidance teaches connected narration instead of only stating limits', () => {
  const guidance = buildNovelRhythmInstructions('connected');
  assert.match(guidance, /连贯写法示范/);
  assert.match(guidance, /观察、判断、动作和结果放进同一条叙述链/);
  assert.ok(guidance.indexOf('连贯写法示范') > guidance.indexOf('叙述节奏要求'));
});

test('writing stage skills carry the budget, knowledge and location rules', () => {
  const writer = loadNovelApiSkillAdapters(['chapter-writer-cinematic']).instructions;
  const revision = loadNovelApiSkillAdapters(['chapter-revision-editor']).instructions;
  const review = loadNovelApiSkillAdapters(['webnovel-review']).instructions;
  const continuity = loadNovelApiSkillAdapters(['continuity-guardian']).instructions;

  assert.match(writer, /目标字符数按场景数分摊/);
  assert.match(writer, /没打开、没交付、没被告知/);
  assert.match(writer, /相邻空间不能互换/);
  assert.match(revision, /允许区间定位差距/);
  assert.match(revision, /不新增会妨碍后续章节任务的限制/);
  assert.match(review, /引文必须逐字复制初稿中的连续原文/);
  assert.match(review, /核对人物知情边界/);
  assert.match(review, /核对本章是否新增了妨碍后续任务的规则/);
  assert.match(continuity, /知情边界按“来源”核对/);
  assert.match(continuity, /临时状态不升级为长期规则/);
});

test('repair prompts state the exact length gap instead of only the bounds', () => {
  const short = buildTargetedNovelRevisionPrompt({
    revision: '正文'.repeat(50),
    targetLength: 800,
    lengthStatus: { target: 800, characters: 699, minimum: 720, maximum: 960, needsContinuation: true }
  });
  assert.match(short, /当前正文 699 字符/);
  assert.match(short, /比下限少 21 字符/);
  assert.match(short, /至少 720 字符/);

  const long = buildTargetedNovelRevisionPrompt({
    revision: '正文'.repeat(200),
    targetLength: 800,
    lengthStatus: { target: 800, characters: 1100, minimum: 720, maximum: 960, exceedsMaximum: true }
  });
  assert.match(long, /比上限多 140 字符/);

  const inRange = buildTargetedNovelRevisionPrompt({
    revision: '正文'.repeat(100),
    targetLength: 800,
    lengthStatus: { target: 800, characters: 800, minimum: 720, maximum: 960, withinRange: true }
  });
  assert.match(inRange, /已在 720—960 区间内/);
  assert.match(inRange, /删减不得超过 80 字符/);

  const quality = buildNovelQualityRepairPrompt({
    text: '正文'.repeat(600),
    report: { characters: 1100, blockingFindings: [], highRiskTerms: [], highRiskHitsPer1000: 0 },
    pipeline: { targetLength: 800 }
  });
  assert.match(quality, /720—960/);
  assert.match(quality, /超出上限 140 字符/);
});

test('length limits are stated before the prose instructions, not only at the end', () => {
  const targeted = buildTargetedNovelRevisionPrompt({
    revision: '正文'.repeat(50),
    targetLength: 800,
    lengthStatus: { target: 800, characters: 695, minimum: 720, maximum: 960, needsContinuation: true }
  });
  const gapAt = targeted.indexOf('低于下限 25 字符');
  const protocolAt = targeted.indexOf('# 返修协议');
  assert.ok(gapAt > 0, 'the shortfall must be stated');
  assert.ok(gapAt < protocolAt, 'the shortfall must appear before the long protocol block');

  const quality = buildNovelQualityRepairPrompt({
    text: '正文'.repeat(600),
    report: { characters: 1100, blockingFindings: [], highRiskTerms: [], highRiskHitsPer1000: 0 },
    pipeline: { targetLength: 800 }
  });
  assert.ok(quality.indexOf('超出上限 140 字符') < quality.indexOf('# 必须修复的确定性证据'));
});

test('the first revision pass is told the length window and the exact gap', () => {
  const source = readFileSync(new URL('../novel-pipeline.mjs', import.meta.url), 'utf8');
  assert.match(source, /本次返修的篇幅要求/);
  assert.match(source, /revisionLengthBlock/);
  assert.match(source, /低于下限 \$\{revisionLength\.minimum - revisionLength\.characters\} 字符/);
  assert.match(source, /\$\{draftLengthBlock\}\$\{revisionLengthBlock\}/);
});

test('structural placeholders are not treated as prose', async () => {
  const { hasProseBody } = await import('../novel-pipeline.mjs');
  for (const placeholder of ['()', '{}', '[]', '()', '……', '--', '()']) {
    assert.equal(hasProseBody(placeholder), false, placeholder);
  }
  assert.equal(hasProseBody('周叔把登记簿推到桌子中央'), true);
});

test('the shipped adapters stay free of tool instructions after the rewrite', () => {
  const adapterDir = fileURLToPath(new URL('../novel-skill-adapters/', import.meta.url));
  for (const name of ['chapter-writer-cinematic', 'chapter-revision-editor', 'webnovel-review',
    'continuity-guardian', 'style-humanizer-fiction', 'story-deslop', 'webnovel-pacing-doctor']) {
    const content = readFileSync(`${adapterDir}${name}.md`, 'utf8');
    assert.doesNotMatch(content, /Allowed Tools|Use the Agent tool|```(?:bash|sh|powershell)|webnovel\.py/iu, name);
    assert.ok(content.length >= 200, name);
  }
});


test('anti-AI adapters guard against summary explanation tone and forced pause metaphors', () => {
  const humanizer = loadNovelApiSkillAdapters(['style-humanizer-fiction']).instructions;
  const deslop = loadNovelApiSkillAdapters(['story-deslop']).instructions;
  assert.match(humanizer, /权衡之下|解释腔/);
  assert.match(deslop, /抒情\/哲理标签|仿佛.*才是/);
});
