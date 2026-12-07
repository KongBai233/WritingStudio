import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectNovelRhythm, buildNovelQualityRepairPrompt } from '../novel-prose-quality.mjs';
import { parseNovelRevisionVerification, computeNovelPublicationAssessment } from '../novel-quality-verification.mjs';
import { parseNovelScenePlan, validateNovelSceneResults } from '../novel-scene-acceptance.mjs';
import { validateNovelCharacterStates } from '../novel-character-state.mjs';
import { callOpenAICompatible } from '../llm-client.mjs';
import {
  buildNovelPipelineStagePrompt,
  completeNovelPipelineStage,
  createNovelPipeline,
  effectiveNovelPipelineRhythmProfile,
  executeNovelPipelineStage,
  retryNovelPipelineStage,
  startNovelPipelineStage,
  updateNovelPipelineRhythmProfile,
  validateNovelPipelineStageOutput,
  verifyNovelRevisionQuality
} from '../novel-pipeline.mjs';
import { buildTargetedNovelRevisionPrompt } from '../novel-quality-verification.mjs';
import { discoverWritingSkills } from '../lib.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

function makeBlockedRevisionPipeline({ draftText, revisionText, targetLength = '5000', rhythmProfile = 'connected', assessment = null } = {}) {
  let pipeline = createNovelPipeline({
    title: '返修回归测试',
    chapterNumber: '2',
    targetLength,
    rhythmProfile,
    executionMode: 'automatic',
    brief: '完成第二章返修'
  });
  for (const [stage, output] of [
    ['init', '立项设定产物'],
    ['architecture', '架构产物'],
    ['outline', JSON.stringify({
      chapter: 2,
      summary: '第二章章纲',
      scenes: [{ id: 'S001', goal: '拿到凭证', resistance: '长老阻拦', choice: '展示实力', outcome: '拿到学院特招凭证' }]
    })],
    ['draft', draftText],
    ['review', JSON.stringify({ chapter: 2, summary: '初审', issues: [], blockingIssues: [] })]
  ]) {
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output });
  }
  pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), 'revision', {
    output: revisionText,
    publicationAssessment: assessment || {
      status: 'needs_work',
      reasonCodes: ['scene_coverage_incomplete', 'rhythm_fragmentation'],
      scores: { formatHealth: 65, editorialQuality: 84, retentionPotential: 80 },
      rhythm: {
        profile: rhythmProfile,
        passes: false,
        findings: [{ line: 12, message: '叙述节奏不符合 connected 档位：计入拦截的短叙述句占比 32% > 25%' }]
      },
      sceneAssessment: {
        valid: true,
        results: [{ id: 'S001', status: 'partial', evidence: '口头放行', change: '未拦人', remainingProblem: '缺少正式特招凭证交接' }]
      },
      issues: [{
        id: 'V001',
        severity: 'minor',
        category: 'coverage',
        status: 'unresolved',
        evidence: '口头放行',
        fix: '补足正式凭证交接动作',
        remainingProblem: '只有口头表态'
      }]
    }
  });
  return pipeline;
}

test('dialogue-bearing paragraphs do not create false consecutive short-paragraph runs or inflate connected ratio with 19-29 char speaker beats', () => {
  const longNarration = '大殿内的空气安静下来，众人彼此对视却没有人再敢轻笑出声，那道斜切青砖的剑痕已经替少年划出了新的界线。';
  const prose = [
    longNarration,
    '“你说这东西是谁留下的？”三长老盯着他胸口的龙形印记，指尖魂力向前探了一寸，“说清楚。”',
    '“不用查，我承认。”林逸看着他手里的断纸，手指因虚弱而微微发白，“那张纸，是我自己撕的。”',
    '“那就把我交给学院。”林逸盯着对方面前的青砖，声音稳得没有一丝起伏，“从今天起，我以特招魂师的身份接受学院考核。”',
    longNarration,
    longNarration,
    longNarration,
    longNarration,
    longNarration
  ].join('\n\n');

  const report = inspectNovelRhythm(prose, { profile: 'connected' });
  assert.equal(report.eligible, true);
  assert.equal(report.maxConsecutiveShortParagraphs, 0);
  assert.equal(report.fragmentedSentenceRatio, 0);
  assert.equal(report.passes, true);
});

test('draft and revision validation strips stray outer, leading, and trailing markdown code fences', () => {
  const body = '林逸沿着山道缓缓前行，晨雾在石阶旁轻轻散开，远处的钟声一寸寸落进耳朵里。';
  for (const wrapped of [
    `\`\`\`\n${body}\n\`\`\``,
    `\`\`\`markdown\n${body}\n\`\`\``,
    `\`\`\`\n${body}`,
    `${body}\n\`\`\``
  ]) {
    const result = validateNovelPipelineStageOutput('revision', wrapped, {}, []);
    assert.equal(result.valid, true, wrapped);
    assert.equal(result.normalizedOutput, body);
  }
  const emptyFence = validateNovelPipelineStageOutput('draft', '```markdown\n```', {}, []);
  assert.equal(emptyFence.valid, false);
});

test('updateNovelPipelineRhythmProfile updates runtime rhythm without invalidating provenance and propagates to retry prompt', () => {
  const draftText = '甲'.repeat(3000);
  const revisionText = '乙'.repeat(5100);
  const blocked = makeBlockedRevisionPipeline({ draftText, revisionText, targetLength: '5000', rhythmProfile: 'connected' });
  assert.equal(blocked.status, 'blocked');
  assert.equal(effectiveNovelPipelineRhythmProfile(blocked), 'connected');

  const updated = updateNovelPipelineRhythmProfile(blocked, 'balanced');
  assert.equal(updated.rhythmProfile, 'balanced');
  assert.equal(updated.inputSnapshot.rhythmProfile, 'connected');
  assert.equal(updated.inputFingerprint, blocked.inputFingerprint);
  assert.equal(effectiveNovelPipelineRhythmProfile(updated), 'balanced');

  const running = retryNovelPipelineStage(updated);
  assert.throws(() => updateNovelPipelineRhythmProfile(running, 'punchy'), /执行中或已完成/);

  const built = buildNovelPipelineStagePrompt(running, {
    discoveredSkills: discoverWritingSkills(os.homedir(), { projectRoot })
  });
  assert.match(built.prompt, /叙述节奏档位：balanced/);
  assert.match(built.prompt, /上轮返修稿 5100 字符已在区间内/);
  assert.doesNotMatch(built.prompt, /初稿只有 3000 字符/);

  const sceneSummaryIndex = built.prompt.indexOf('## 未完全落实的场景');
  const rhythmSummaryIndex = built.prompt.indexOf('## 叙述节奏待修问题');
  const proseIndex = built.prompt.indexOf(revisionText);
  assert.ok(sceneSummaryIndex > 0 && sceneSummaryIndex < proseIndex, 'incomplete scene summary should appear before full prose');
  assert.ok(rhythmSummaryIndex > 0 && rhythmSummaryIndex < proseIndex, 'rhythm findings should appear before full prose');
});

test('parseNovelRevisionVerification deduplicates identical-evidence newIssues instead of inflating minor issue count', () => {
  const revisionText = [
    '他不能让任何人看见那片魂海里浮出的金色裂隙，只能把胸口的灼痛死死压回喉咙深处。',
    '三长老收回指尖的魂力，冷冷盯着地上的青砖裂痕。',
    '韩越把断纸折进袖口，退后半步让开了大殿正门。'
  ].join('\n\n');
  const verifierJson = JSON.stringify({
    chapter: 2,
    summary: '复审完成',
    issueResults: [],
    newIssues: [
      {
        severity: 'minor',
        category: 'style',
        evidence: '他不能让任何人看见那片魂海里浮出的金色裂隙，只能把胸口的灼痛死死压回喉咙深处。',
        relatedEvidence: [],
        fix: '删去重复的心理强调，用呼吸停顿带出压抑感。'
      },
      {
        severity: 'minor',
        category: 'anti_ai',
        evidence: '他不能让任何人看见那片魂海里浮出的金色裂隙，只能把胸口的灼痛死死压回喉咙深处。',
        relatedEvidence: [],
        fix: '同上一处。'
      },
      {
        severity: 'minor',
        category: 'pacing',
        evidence: '三长老收回指尖的魂力，冷冷盯着地上的青砖裂痕。',
        relatedEvidence: [],
        fix: '补充三长老权衡利弊的停顿细节。'
      },
      {
        severity: 'minor',
        category: 'character',
        evidence: '韩越把断纸折进袖口，退后半步让开了大殿正门。',
        relatedEvidence: [],
        fix: '交代韩越眼神中的忌惮变化。'
      }
    ],
    scores: { editorialQuality: 84, retentionPotential: 80 },
    nextActions: []
  });

  const parsed = parseNovelRevisionVerification(verifierJson, {
    chapter: 2,
    issueLedger: [],
    draftText: '旧稿内容',
    revisionText
  });
  assert.equal(parsed.valid, true);
  assert.equal(parsed.verification.issues.length, 3);
  assert.equal(parsed.verification.issues[0].fix, '删去重复的心理强调，用呼吸停顿带出压抑感。');

  const assessment = computeNovelPublicationAssessment({
    verification: parsed.verification,
    proseReport: { blockingCount: 0, advisoryCount: 0, rhythm: { eligible: true, passes: true } },
    lengthStatus: { target: 5000, minimum: 4500, maximum: 6000, characters: 5000, withinRange: true }
  });
  assert.equal(assessment.status, 'publish_ready');
  assert.ok(!assessment.reasonCodes.includes('too_many_minor_issues'));
});

test('blocked rhythm messaging uses consistent settlement wording and frontend retry/reverify forward rhythmProfile without duplicating rhythm banner', () => {
  const blocked = makeBlockedRevisionPipeline({ draftText: '初稿', revisionText: '返修稿' });
  assert.ok(blocked.blockingIssues.some(item => item.includes('暂不进入沉淀或下一章')));
  assert.ok(!blocked.blockingIssues.some(item => item.includes('暂不进入结算或下一章')));

  const appJs = fs.readFileSync(path.join(projectRoot, 'public', 'app.js'), 'utf8');
  assert.match(appJs, /hasRhythmIssueText\s*=\s*issues\.includes\('叙述节奏未达标'\)/);
  assert.match(appJs, /retryRhythmProfile\s*=\s*\$\('rhythmProfile'\)\?\.value \|\| ''[\s\S]{0,260}\/retry[\s\S]{0,260}rhythmProfile:\s*retryRhythmProfile/);
  assert.match(appJs, /reverifyRhythmProfile\s*=\s*\$\('rhythmProfile'\)\?\.value \|\| ''[\s\S]{0,260}\/reverify[\s\S]{0,260}rhythmProfile:\s*reverifyRhythmProfile/);
  assert.match(appJs, /pipeline\.rhythmProfile \|\| snapshot\.rhythmProfile \|\| 'connected'/);
});

test('parseNovelScenePlan handles leading <think> blocks and validateNovelSceneResults matches CRLF verbatim evidence', () => {
  const scene = {
    title: '交接凭证',
    goal: '拿到特招凭证',
    motivation: '脱离林家搜魂威胁',
    conflict: '三长老不愿放行',
    choice: '当殿亮剑立威',
    outcome: '拿到学院特招令'
  };
  const json = JSON.stringify({ chapter: 2, summary: '林逸迫使林家放行。', scenes: [scene] });
  const withThink = `<think>\n先梳理这一章的冲突和结果。\n</think>\n\`\`\`json\n${json}\n\`\`\``;
  const plan = parseNovelScenePlan(withThink, 2);
  assert.equal(plan.valid, true);
  assert.equal(plan.scenes.length, 1);
  assert.equal(parseNovelScenePlan('<think>未闭合思考' + json, 2).valid, false);

  const crlfProse = '三长老看着青砖裂痕，缓缓收回手。\r\n\r\n韩越将特招铜牌递到林逸掌心。';
  const matched = validateNovelSceneResults([{
    id: 'S001',
    status: 'fulfilled',
    evidence: '三长老看着青砖裂痕，缓缓收回手。\n\n韩越将特招铜牌递到林逸掌心。',
    change: '林逸正式拿到特招铜牌。',
    remainingProblem: ''
  }], plan.scenes, crlfProse);
  assert.equal(matched.valid, true);
  assert.equal(matched.results[0].evidence, crlfProse);

  const reflowedAdjacent = validateNovelSceneResults([{
    id: 'S001',
    status: 'fulfilled',
    evidence: '三长老看着青砖裂痕，缓缓收回手。韩越将特招铜牌递到林逸掌心。',
    change: '林逸正式拿到特招铜牌。',
    remainingProblem: ''
  }], plan.scenes, crlfProse);
  assert.equal(reflowedAdjacent.valid, true);
  assert.equal(reflowedAdjacent.results[0].evidence, crlfProse);

  const splicedNonAdjacent = validateNovelSceneResults([{
    id: 'S001',
    status: 'fulfilled',
    evidence: '三长老看着青砖裂痕。韩越将特招铜牌递到林逸掌心。',
    change: '林逸正式拿到特招铜牌。',
    remainingProblem: ''
  }], plan.scenes, crlfProse);
  assert.equal(splicedNonAdjacent.valid, false);
});

test('validateNovelCharacterStates matches multi-line CRLF verbatim evidence and rejects dropped newlines', () => {
  const crlfProse = '韩越解下腰间铜牌，放进林逸掌心。\r\n“凭此牌入学院。”';
  const data = {
    chapter: 2,
    worldStates: [{
      subject: '学院特招铜牌',
      aspect: '持有人',
      value: '林逸',
      occurredChapter: 2,
      evidence: '韩越解下腰间铜牌，放进林逸掌心。\n“凭此牌入学院。”'
    }]
  };
  assert.deepEqual(validateNovelCharacterStates(data, crlfProse, 2), []);
  assert.equal(data.worldStates[0].evidence, crlfProse);

  const broken = {
    chapter: 2,
    worldStates: [{
      subject: '学院特招铜牌',
      aspect: '持有人',
      value: '林逸',
      occurredChapter: 2,
      evidence: '韩越解下腰间铜牌，放进林逸掌心。“凭此牌入学院。”'
    }]
  };
  assert.ok(validateNovelCharacterStates(broken, crlfProse, 2).some(p => p.includes('evidence')));
});

test('buildNovelQualityRepairPrompt prefers exact lengthStatus over whitespace-stripped report.characters', () => {
  const text = `${'甲'.repeat(450)}\n\n${'乙'.repeat(460)}`; // 912 chars trimmed, 910 visible chars
  const prompt = buildNovelQualityRepairPrompt({
    text,
    report: { characters: 890, blockingFindings: [], highRiskTerms: [], highRiskHitsPer1000: 1 },
    pipeline: { title: '测试', chapterNumber: '1', targetLength: '1000' },
    lengthStatus: { target: 1000, minimum: 900, maximum: 1200, characters: 912 }
  });
  assert.match(prompt, /当前篇幅已在区间内/);
  assert.doesNotMatch(prompt, /低于下限/);
});

test('callOpenAICompatible timeout suppresses delayed AbortError unhandled rejections', async () => {
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    await assert.rejects(
      callOpenAICompatible({
        baseUrl: 'https://example.invalid/v1',
        apiKey: 'sk-test-key',
        model: 'test-model',
        prompt: 'hello'
      }, {
        timeoutMs: 20,
        requester: (_url, { signal }) => new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            setTimeout(() => reject(Object.assign(new Error('aborted late'), { name: 'AbortError' })), 10);
          });
        })
      }),
      /LLM API 请求超时/
    );
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('reverify route composes project structure context and router preserves rhythm retry label and custom select sync', () => {
  const serverJs = fs.readFileSync(path.join(projectRoot, 'server.mjs'), 'utf8');
  const reverifySection = serverJs.slice(
    serverJs.indexOf('async function executePersistedNovelPipelineReverification'),
    serverJs.indexOf('async function executeAutomaticNovelPipeline')
  );
  assert.match(reverifySection, /inspectNovelProjectStructure/);
  assert.match(reverifySection, /composeProjectSourceText/);

  const appJs = fs.readFileSync(path.join(projectRoot, 'public', 'app.js'), 'utf8');
  const routerSection = appJs.slice(
    appJs.indexOf('function renderNovelExecutionRouter()'),
    appJs.indexOf('function setNovelExecutionEngine(')
  );
  assert.match(routerSection, /rhythm_fragmentation[\s\S]{0,120}重试节奏返修/);
  assert.match(appJs, /syncCustomSelect\(\$\('rhythmProfile'\)\)/);
  assert.match(appJs, /function syncCustomSelect\(select\)\s*\{\s*select\?\._customSelectSync\?\.\(\);/);
});

test('resolved V/B issues do not reopen or bloat subsequent verification ledgers while keeping IDs monotonic', async () => {
  const revision = '林逸沿着演武场石阶稳住呼吸，目光停在赵凌云收起的魂印上。';
  const previousIssues = [
    { id: 'V001', severity: 'major', category: 'continuity', status: 'resolved', evidence: '旧已修问题一', fix: '已修' },
    { id: 'V005', severity: 'minor', category: 'style', status: 'resolved', evidence: '旧已修问题二', fix: '已修' },
    { id: 'V006', severity: 'major', category: 'causality', status: 'unresolved', evidence: '仍在的因果问题', fix: '补足原因', revisionFingerprint: 'old-fp' },
    { id: 'B004', severity: 'minor', category: 'pacing', status: 'resolved', evidence: '旧盲读问题', fix: '已修' }
  ];
  const prompts = [];
  const verified = await verifyNovelRevisionQuality({
    chapter: 4,
    draft: '初稿正文。',
    revision,
    previousIssues,
    readerReview: true,
    modelCall: async prompt => {
      prompts.push(prompt);
      if (prompt.startsWith('# 正文盲读')) {
        return JSON.stringify({
          summary: '盲读发现一处新问题',
          issues: [{ severity: 'minor', category: 'style', evidence: '目光停在赵凌云收起的魂印上', relatedEvidence: [], fix: '精简视线描写' }]
        });
      }
      return JSON.stringify({
        chapter: 4,
        summary: '复审完成',
        issueResults: [{ issueId: 'V006', status: 'resolved', revisedEvidence: '林逸沿着演武场石阶稳住呼吸', remainingProblem: '' }],
        newIssues: [{ severity: 'minor', category: 'style', evidence: '林逸沿着演武场石阶稳住呼吸', relatedEvidence: [], fix: '微调措辞' }],
        scores: { editorialQuality: 84, retentionPotential: 80 },
        nextActions: []
      });
    }
  });

  assert.equal(verified.verification.valid, true);
  assert.doesNotMatch(prompts[0], /V001|V005|B004/, 'resolved historical V/B issues must not be re-injected into verifier prompt');
  assert.match(prompts[0], /V006/);
  assert.deepEqual(verified.verification.issues.map(i => i.id), ['V006', 'V007', 'B005']);
});

test('retry and targeted revision prompts instruct removing out-of-outline added scenes instead of patching broken tails', () => {
  const blocked = makeBlockedRevisionPipeline({
    draftText: '甲'.repeat(3200),
    revisionText: '乙'.repeat(5100),
    targetLength: '5000',
    rhythmProfile: 'balanced',
    assessment: {
      status: 'needs_work',
      reasonCodes: ['unresolved_major_issues'],
      issues: [
        { id: 'V001', severity: 'major', category: 'continuity', status: 'resolved', evidence: '已解决的旧证据', fix: '已解决' },
        { id: 'V007', severity: 'major', category: 'continuity', status: 'unresolved', evidence: '静心院越界段落', fix: '删掉章纲外静心院情节' }
      ]
    }
  });
  const running = retryNovelPipelineStage(blocked);
  const built = buildNovelPipelineStagePrompt(running, {
    discoveredSkills: discoverWritingSkills(os.homedir(), { projectRoot })
  });
  assert.match(built.prompt, /必须整段删除这些章纲外越界内容/);
  assert.doesNotMatch(built.prompt, /已解决的旧证据/, 'resolved issues should not clutter retry prompt');
  assert.match(built.prompt, /静心院越界段落/);

  const targeted = buildTargetedNovelRevisionPrompt({ revision: '正文', unresolvedIssues: [] });
  assert.match(targeted, /必须整段删除这些章纲外越界段落/);
});

test('revision validation strips explicit changelog preamble before body marker and rejects standalone changelogs', () => {
  const body = '青云宗演武场的青石台面在午后的阳光下泛着冷硬的白光。林逸站在擂台边缘，稳住呼吸。';
  const wrapped = [
    '以下是针对您提供的未解决问题进行的局部修改。主要修复了：',
    '1. **V007/V011/V014**：删除了越界人物“青色劲装女子”。',
    '2. **B011**：合并了重复的战术推演。',
    '',
    '**改后的正文：**',
    '',
    body
  ].join('\n');
  const recovered = validateNovelPipelineStageOutput('revision', wrapped, {}, []);
  assert.equal(recovered.valid, true, recovered.problems.join('；'));
  assert.equal(recovered.normalizedOutput, body);

  const standaloneChangelog = [
    '以下是针对您提供的未解决问题进行的局部修改。主要修复了：',
    '1. **V007/V011/V014**：删除了越界人物。'
  ].join('\n');
  const rejected = validateNovelPipelineStageOutput('revision', standaloneChangelog, {}, []);
  assert.equal(rejected.valid, false);
  assert.ok(rejected.problems.some(p => /混入报告、命令或执行说明/.test(p)));
});

test('verifier diagnostics pinpoint exact failing relatedEvidence index/reason and scene evidence snippet', () => {
  const prose = '青云宗演武场的青石台面泛着白光。林逸稳住呼吸，看向高台上的赵凌云。';
  const badRelated = parseNovelRevisionVerification(JSON.stringify({
    chapter: 4,
    summary: '复审',
    issueResults: [],
    newIssues: [{
      severity: 'minor',
      category: 'style',
      evidence: '林逸稳住呼吸，看向高台上的赵凌云。',
      relatedEvidence: ['林逸稳住呼吸，看向高台上的赵凌云。', '原文里根本不存在的改写句'],
      fix: '调整措辞。'
    }],
    scores: { editorialQuality: 80, retentionPotential: 78 },
    nextActions: []
  }), { chapter: 4, issueLedger: [], draftText: '旧稿', revisionText: prose });
  assert.equal(badRelated.valid, false);
  assert.ok(badRelated.problems.some(p => p.includes('newIssues[0].relatedEvidence[0]') && p.includes('重复')));
  assert.ok(badRelated.problems.some(p => p.includes('newIssues[0].relatedEvidence[1]') && p.includes('原文里根本不存在的改写句')));

  const plan = parseNovelScenePlan(JSON.stringify({
    chapter: 4,
    summary: '演武场对峙',
    scenes: [{ goal: '站稳', motivation: '自保', conflict: '威压', choice: '稳住呼吸', outcome: '直面赵凌云' }]
  }), 4);
  const badScene = validateNovelSceneResults([{
    id: 'S001',
    status: 'fulfilled',
    evidence: '一段改写后的错误引文',
    change: '林逸站稳了',
    remainingProblem: ''
  }], plan.scenes, prose);
  assert.equal(badScene.valid, false);
  assert.ok(badScene.problems[0].includes('S001 evidence（「一段改写后的错误引文」）'));
});

test('cross-round duplicate same-category V issues collapse in ledger and verification_invalid does not blame stale unverified V items', async () => {
  const prose = '青云宗演武场的青石台面泛着白光。林逸稳住呼吸，看向高台上的赵凌云。';
  const dupEv = '来人穿着一身青色劲装，面容清冷。';
  const previousIssues = [
    { id: 'V007', severity: 'major', category: 'continuity', status: 'unresolved', source: 'verification', evidence: dupEv, fix: '删除越界人物', revisionFingerprint: 'fp-old' },
    { id: 'V011', severity: 'major', category: 'continuity', status: 'unresolved', source: 'verification', evidence: dupEv, fix: '删除越界人物（重复）', revisionFingerprint: 'fp-old' }
  ];
  const prompts = [];
  const res = await verifyNovelRevisionQuality({
    chapter: 4,
    draft: '初稿',
    revision: prose,
    previousIssues,
    modelCall: async prompt => {
      prompts.push(prompt);
      return JSON.stringify({
        chapter: 4,
        summary: '复审完成',
        issueResults: [{ issueId: 'V007', status: 'resolved', revisedEvidence: '林逸稳住呼吸，看向高台上的赵凌云。', remainingProblem: '' }],
        newIssues: [],
        scores: { editorialQuality: 85, retentionPotential: 80 },
        nextActions: []
      });
    }
  });
  assert.equal(res.verification.valid, true);
  assert.match(prompts[0], /V007/);
  assert.doesNotMatch(prompts[0], /V011/);

  const blockedOnInvalid = makeBlockedRevisionPipeline({
    draftText: '初稿',
    revisionText: prose,
    assessment: {
      status: 'needs_work',
      reasonCodes: ['scene_verification_invalid', 'verification_invalid', 'unresolved_major_issues'],
      readerReview: { valid: true, summary: '盲读通过' },
      issues: [
        { id: 'V007', severity: 'major', category: 'continuity', status: 'unresolved', source: 'verification', evidence: dupEv, fix: '旧问题' },
        { id: 'B029', severity: 'major', category: 'causality', status: 'unresolved', source: 'reader', evidence: '看向高台上的赵凌云', fix: '新鲜盲读问题' }
      ]
    }
  });
  const msg = blockedOnInvalid.blockingIssues.join('\n');
  assert.match(msg, /重新语义复审/);
  assert.match(msg, /B029/);
  assert.doesNotMatch(msg, /V007/);
});

test('verbatim evidence locators match single newline against blank-line paragraph break while rejecting dropped newlines', () => {
  const prose = '“三天，静心院，陈默。”\n\n他在心中将这几个字默念了一遍，声音沙哑，语调平稳。';
  const singleNewlineQuote = '“三天，静心院，陈默。”\n他在心中将这几个字默念了一遍，声音沙哑，语调平稳。';
  const droppedNewlineQuote = '“三天，静心院，陈默。”他在心中将这几个字默念了一遍，声音沙哑，语调平稳。';

  const verOk = parseNovelRevisionVerification(JSON.stringify({
    chapter: 4,
    summary: '复审',
    issueResults: [],
    newIssues: [{ severity: 'minor', category: 'style', evidence: singleNewlineQuote, relatedEvidence: [], fix: '精简重复' }],
    scores: { editorialQuality: 82, retentionPotential: 80 },
    nextActions: []
  }), { chapter: 4, issueLedger: [], draftText: '旧稿', revisionText: prose });
  assert.equal(verOk.valid, true);
  assert.equal(verOk.verification.issues[0].evidence, prose);

  const verDropped = parseNovelRevisionVerification(JSON.stringify({
    chapter: 4,
    summary: '复审',
    issueResults: [],
    newIssues: [{ severity: 'minor', category: 'style', evidence: droppedNewlineQuote, relatedEvidence: [], fix: '精简重复' }],
    scores: { editorialQuality: 82, retentionPotential: 80 },
    nextActions: []
  }), { chapter: 4, issueLedger: [], draftText: '旧稿', revisionText: prose });
  assert.equal(verDropped.valid, false);

  const plan = parseNovelScenePlan(JSON.stringify({
    chapter: 4,
    summary: '立誓',
    scenes: [{ goal: '记住期限', motivation: '生存', conflict: '威压', choice: '默念期限', outcome: '定下目标' }]
  }), 4);
  const sceneOk = validateNovelSceneResults([{
    id: 'S001', status: 'fulfilled', evidence: singleNewlineQuote, change: '定下三天期限', remainingProblem: ''
  }], plan.scenes, prose);
  assert.equal(sceneOk.valid, true);
  assert.equal(sceneOk.results[0].evidence, prose);

  const stateData = {
    chapter: 4,
    characterStates: [{ character: '林逸', aspect: '决定', value: '三天后赴静心院', occurredChapter: 4, evidence: singleNewlineQuote }]
  };
  assert.deepEqual(validateNovelCharacterStates(stateData, prose, 4), []);
  assert.equal(stateData.characterStates[0].evidence, prose);
});

test('short revision output skips tail-append continuation and expands via targeted revision instead of duplicating endings', async () => {
  let pipeline = createNovelPipeline({
    title: '返修不拼尾巴',
    chapterNumber: '4',
    targetLength: '100',
    rhythmProfile: 'balanced',
    executionMode: 'automatic',
    brief: '完成第四章'
  });
  for (const [stage, output] of [
    ['init', '立项产物'],
    ['architecture', '架构产物'],
    ['outline', JSON.stringify({ chapter: 4, summary: '演武场对峙', scenes: [{ goal: '立住阵脚', motivation: '自保', conflict: '威压', choice: '稳住呼吸', outcome: '直面赵凌云' }] })],
    ['draft', '林逸站在演武场青石台上稳住呼吸，面对赵凌云的威压始终没有后退半步，周围目光齐齐汇聚到他身上。'],
    ['review', JSON.stringify({ chapter: 4, summary: '初审', issues: [], blockingIssues: [] })]
  ]) {
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output });
  }
  const running = startNovelPipelineStage(pipeline);
  const shortRev = '林逸站在演武场青石台上稳住呼吸，目光落在高台的赵凌云身上，胸口钝痛却一步未退。'; // 39 chars < 90 min
  const expandedRev = '林逸站在青云宗演武场的青石台面上稳住呼吸，指尖压住腰间那卷泛黄的线装书页，任由白虎魂力的沉重威压顺着肩背一层层压下，目光却始终锁定高台上的赵凌云，胸口虽有钝痛却未后退半步，引得场边众人一时失声。'; // 97 chars within 90-120
  const prompts = [];
  const result = await executeNovelPipelineStage(running, {
    discoveredSkills: discoverWritingSkills(os.homedir(), { projectRoot }),
    modelCall: async prompt => {
      prompts.push(prompt);
      if (prompt.startsWith('你是独立的中文网文章节终审编辑')) {
        return JSON.stringify({
          chapter: 4,
          summary: '复审完成',
          issueResults: [],
          newIssues: [],
          scores: { editorialQuality: 85, retentionPotential: 82 },
          nextActions: [],
          sceneResults: [{ id: 'S001', status: 'fulfilled', evidence: '目光落在高台的赵凌云身上', change: '稳住呼吸并直面威压', remainingProblem: '' }]
        }).replace('目光落在高台的赵凌云身上', prompt.includes(expandedRev) ? '目光却始终锁定高台上的赵凌云' : '目光落在高台的赵凌云身上');
      }
      if (prompt.includes('最后一次定向返修')) return expandedRev;
      return shortRev;
    }
  });
  assert.equal(result.lengthControl.continuationAttempts, 0, 'revision must not run tail-append continuation');
  assert.ok(!prompts.some(p => p.includes('只续写缺少的正文')), 'must never call buildNovelContinuationPrompt during revision');
  assert.ok(prompts.some(p => p.includes('最后一次定向返修')), 'must expand short revision via targeted revision prompt');
  assert.equal(result.output, expandedRev);
  assert.equal(result.publicationAssessment.status, 'publish_ready');
});
