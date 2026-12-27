import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { attachNovelSettlementLedger, normalizeNovelStateReferences, validateNovelCharacterStates } from './novel-character-state.mjs';
import { buildNovelChapterContext } from './novel-chapter-context.mjs';
import {
  assertNovelProjectContentOwner,
  assertNovelProjectOwner,
  assertSafeContainedPath,
  buildNovelContinuationPrompt,
  canonicalProjectPathIdentity,
  ensureNovelProjectOwner,
  inspectProjectChapterMemoryCoverage,
  loadSelectedWritingSkillInstructions,
  mergeNovelContinuation,
  normalizeLocalPath,
  normalizeProjectPathIdentity,
  novelTargetStatus,
  retrieveNovelProjectMemories,
  resolveChapterSaveDirectory,
  saveChapterDraft
} from './lib.mjs';
import { buildNovelQualityRepairPrompt, buildNovelRhythmInstructions, inspectNovelProse, normalizeNovelRhythmProfile } from './novel-prose-quality.mjs';
import {
  applyNovelSceneRepairs,
  buildNovelSceneRepairPlan,
  buildNovelRevisionVerificationPrompt,
  buildSceneLevelExpansionGuidance,
  buildTargetedNovelRevisionPrompt,
  mergeNovelReaderReview,
  reviewNovelAsReader,
  computeNovelPublicationAssessment,
  normalizeReviewIssueLedger,
  novelRevisionFingerprint,
  parseNovelRevisionVerification,
  validateNovelRelatedEvidence,
  unassessedNovelPublicationAssessment
} from './novel-quality-verification.mjs';
import { loadNovelApiSkillAdapters } from './novel-skill-adapters.mjs';
import { buildNovelSceneOutlineContract, parseNovelScenePlan } from './novel-scene-acceptance.mjs';
import { formatChapterNumberLabel, parseChapterNumber } from './public/chapter-number.mjs';

export const PIPELINE_STAGES = ['init', 'architecture', 'outline', 'draft', 'review', 'revision', 'settle'];
export const CONFIRMATION_STAGES = new Set(['init', 'architecture', 'outline']);
export const STAGE_SKILLS = Object.freeze({
  init: Object.freeze(['webnovel-init']),
  architecture: Object.freeze(['long-novel-architect', 'long-novel-master-outline']),
  outline: Object.freeze(['webnovel-plan', 'webnovel-query']),
  draft: Object.freeze(['continuity-guardian', 'chapter-writer-cinematic', 'webnovel-pacing-doctor', 'style-humanizer-fiction']),
  review: Object.freeze(['continuity-guardian', 'webnovel-pacing-doctor', 'webnovel-review']),
  revision: Object.freeze(['chapter-revision-editor', 'story-deslop', 'style-humanizer-fiction']),
  settle: Object.freeze(['webnovel-learn'])
});

export const API_STAGE_PROTOCOLS = Object.freeze({
  init: [
    '使用 webnovel-init 的立项判断能力，但只做当前项目的文本校验。',
    '提炼作品定位、核心冲突、主角目标、世界规则、长线约束、缺失信息和不可违背项。',
    '已有立项和已发生事实是只读基线；不要重新初始化项目，不要输出命令或文件操作过程。'
  ].join('\n'),
  architecture: [
    '结合 long-novel-architect 与 long-novel-master-outline，核对已确认总纲并只输出当前章节需要继承的整书结构约束。',
    '说明本章功能、人物弧线位置、力量边界、伏笔操作和不可改变的角色状态。',
    '不要另写一套总纲，不要生成正文。'
  ].join('\n'),
  outline: [
    '使用 webnovel-plan 与 webnovel-query 的规划方法，生成且只生成当前章节蓝图。',
    '每个场景写明目标、阻力、局面变化、信息释放、人物选择和字数预算，最后给出章末钩子。',
    '不得复述立项报告，不得规划后续多章，不得执行查询命令。'
  ].join('\n'),
  draft: [
    '综合连续性、场景写作和节奏能力，按当前章纲写完整正文。',
    '保持单一叙事视角；具体细节必须经过视角人物筛选；对白同时承载立场、关系或隐瞒。',
    '信任读者，重要情绪用角色特有的动作、选择和注意力呈现，不在后一句解释台词含义。'
  ].join('\n'),
  review: [
    '独立审查完整初稿，不改写正文。',
    '检查连续性、章纲覆盖、人物动机、节奏、视角、项目文风、AI 模板痕迹和字数。',
    '只返回输出契约指定的 JSON，不执行 reviewer、Bash、Agent 或文件写入。'
  ].join('\n'),
  revision: [
    '依据初稿、结构化审查和确定性扫描证据做局部返修。',
    '篇幅以程序给出的实际计数、允许区间和结构化篇幅问题为准，不依据审查摘要里的估算。',
    '保留章节核心事实、角色关系、信息释放顺序和章末功能；有效段落不装饰性重写。',
    '只输出完整最终正文；不得输出检测报告、改动列表或解释。',
    '直接输出正文，不要先写分析、字数核对、问题定位或修复策略，也不要逐条复述审查意见。'
  ].join('\n'),
  settle: [
    '从最终正文提取本章新增事实、角色状态、关系变化、伏笔变化和下一章约束。',
    '只记录正文中已经发生的内容，不推测、不补写、不沿用其他章节的沉淀。',
    '只返回输出契约指定的 JSON，不执行学习脚本或写入记忆。'
  ].join('\n')
});

const STAGE_LABELS = {
  init: '立项',
  architecture: '架构',
  outline: '章纲',
  draft: '写章',
  review: '审查',
  revision: '返修',
  settle: '沉淀'
};

const PIPELINE_ARTIFACT_PROVENANCE_VERSION = 1;
const NON_RECOVERABLE_PIPELINE_ERROR_CODES = new Set(['NOVEL_PIPELINE_ARTIFACT_INVALID']);

const STAGE_CONTRACTS = {
  init: '输出作品定位、核心冲突、主角目标、世界规则、长线约束、缺失信息与不可违背项。不得生成章节正文。',
  architecture: '输出整书主线、分卷目标、角色弧光、力量成长边界、主要伏笔及回收区间。不得生成章节正文。',
  outline: '输出当前章场景顺序、场景目标、冲突升级点、人物选择、信息揭示、伏笔操作、章末钩子和目标字符数。不得生成后续多章正文。',
  draft: '严格依据已确认规划输出当前章节完整初稿。只输出正文，不附解释、评分或写作说明。',
  revision: '依据完整初稿和审查意见输出完整最终正文。只输出正文，不附审查说明。',
  review: '',
  settle: ''
};

function stageOutputContract(stage = '', pipeline = {}) {
  const chapter = parseChapterNumber(pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1, 1);
  if (stage === 'outline') return buildNovelSceneOutlineContract(chapter);
  if (stage === 'review') {
    const example = {
      chapter,
      summary: '审查摘要',
      issues: [{
        severity: 'major',
        category: 'continuity',
        evidence: '原文证据',
        relatedEvidence: [],
        fix: '可执行修法'
      }],
      blockingIssues: []
    };
    return [
      '只输出单个 JSON 对象，不得输出代码块或 JSON 之外的文字。',
      `JSON 示例：${JSON.stringify(example)}`,
      'issues[].severity 只能是 major 或 minor；issues[].category 只能是 continuity、coverage、character、pacing、pov、style、anti_ai 或 length。',
      'issues[].evidence 必须是初稿中可逐字找到的连续原文，保留原有标点和换行，逐字复制，不要转述、概括或拼接两处；找不到能支持该结论的原文就删掉这条问题。',
      '需要前后对照的问题用 relatedEvidence 补充最多3条不同的初稿原文，每条1—500字符，与 evidence 及其他引文不同；单点问题用空数组。用上下文区分重复措辞，并说明保留哪一处、删改哪一处。',
      '硬冲突必须写入 JSON 的 blockingIssues 数组；没有不可局部修复的硬冲突时必须使用空数组。'
    ].join('\n');
  }
  if (stage === 'settle') {
    const example = {
      chapter,
      summary: '本章摘要',
      facts: ['新增事实'],
      characterChanges: ['角色或关系变化'],
      worldStates: [{ subject: '具体物件或事项', aspect: '持有人', value: '本章结束时的持有人', occurredChapter: chapter, evidence: '最终正文原文' }],
      characterStates: [{ character: '角色名', aspect: '伤势', value: '本章结束时的状态', occurredChapter: chapter, evidence: '最终正文原文' }],
      knowledgeStates: [{ character: '角色名或读者', fact: '具体秘密或信息', status: 'known', learnedChapter: chapter, evidence: '最终正文原文' }],
      plantedClues: ['新埋伏笔'],
      resolvedClues: ['已回收伏笔'],
      nextConstraints: ['下一章必须继承的事实']
    };
    return [
      '只输出单个 JSON 对象，不得输出代码块或 JSON 之外的文字。',
      `JSON 示例：${JSON.stringify(example)}`,
      'worldStates、characterStates 与 knowledgeStates 各至多32条，仅记录本章最终正文证实的变化，evidence 必须逐字引用最终正文；没有变化用空数组。不得照抄示例或推测未来。worldStates.subject 是物件或事项，characterStates.character 是人物自身状态，两者均不等于任何角色已经知道。',
      'occurredChapter 记录世界或人物状态的发生章节；known 的 learnedChapter 记录该角色获知章节。两者可不同，必须是1至本章的整数；无回溯证据时填本章，明确回溯时才填较早章节。knowledgeStates 里只有 known 才填 learnedChapter；unknown 和 uncertain 两个章节字段都不填，不要写 occurredChapter 也不要写 learnedChapter。不要输出 stateLedger、事件编号或替代关系，程序负责生成。',
      'knowledgeStates.status 只能是 known（明确获知）、unknown（明确尚未知）或 uncertain（猜测、尚未证实）；没提到某角色不能推断为 unknown。角色与读者分别记录，同一角色同一事实使用稳定名称；仅记本章结束时状态。',
      'unknown 的 evidence 必须是人物明确表示不知情的原句（例如人物说“我不知道”或“还没告诉我”）。叙述者说“某个数字尚未揭晓”不等于人物不知道，沉默、没追问、动作和未拆封都不能证明不知道；找不到这样的原句就省略这条记录，不要用旁白句子代替。',
      'evidence 必须逐字引用最终正文中的连续片段，保留原有标点，不能截短或改写。人物说“我报不出编号，钥匙交给你了”时，evidence 就写“我报不出编号，钥匙交给你了”，不能只写前半句；程序会逐条核对引文是否真在正文里。',
      '历史状态只用于对齐名称，不是本章证据。同一人物的同一属性或事实变化时，沿用历史 aspect/fact；若用了新名称，必须填写 previousKey 为同人物同类型的已载入历史名称，程序会归一回旧名称。全新事项省略 previousKey；不要照抄未变化的记录。'
    ].join('\n');
  }
  return STAGE_CONTRACTS[stage];
}

const AUTOMATIC_STAGE_GUARDS = {
  init: '把已有设定、立项、已发生事实和历史沉淀视为只读基线。只校验和补缺，不得覆盖、重置或重新立项。',
  architecture: '把既有世界规则、总纲、分卷、人物弧光和伏笔计划视为只读基线。只检查当前章一致性并输出本章约束，不得生成替代版总纲。',
  outline: '只生成当前章节蓝图，不得重写全书总纲、分卷结构、人物初始状态或已发生事实。',
  draft: '严格服从本次立项校验、架构约束和当前章章纲，不得擅自改写只读基线。',
  review: '区分可自动返修问题与不可解决的硬冲突；普通质量问题不得阻塞后续返修。',
  revision: '只修复审查指出的问题，不得借返修改写只读基线或改变章节核心事实。',
  settle: '只记录本章新增事实和后续约束，不得回写或覆盖已有设定、总纲和正文。'
};

const AUTOMATIC_CONFLICT_CONTRACT = '只有发现与已发生事实、不可变世界规则或人物确定状态直接矛盾且无法局部修复时，才另起一行输出 `BLOCKING_CONFLICT: 冲突摘要`。没有硬冲突时不要输出该标记。';

function automaticConflictContract(stage = '') {
  if (stage === 'review') {
    return '若发现无法局部修复的硬冲突，只能写入 JSON 的 blockingIssues 数组，不得在 JSON 外输出 BLOCKING_CONFLICT 标记。';
  }
  return ['init', 'architecture', 'outline'].includes(stage) ? AUTOMATIC_CONFLICT_CONTRACT : '';
}

const STYLE_DIRECTORIES = Object.freeze(['设定', '设定集', '故事设定', '']);
const STYLE_FILES = Object.freeze(['文风.md']);
const ANCHOR_FILES = Object.freeze(['样章锚点.md', '文风样章.md', '原文锚点.md']);
const MAX_STYLE_CHARACTERS = 16_000;
const SAMPLE_CALIBRATION_INSTRUCTIONS = `## 样章校准 v1
写作或返修前，先在内部从下方项目文风与样章提取五项约束：叙事距离、动作与感知的衔接、心理嵌入方式、对白潜台词、段落停顿；不要把分析过程写进正文。
逐个场景落实目标、阻力、人物选择及其后果。连续动作围绕视角人物的注意力展开，让观察引出判断、判断引出行动；同一因果链不要拆成一串孤立短句。
教学示例，不是本书事实：
碎片原句：“门响了。他回头。灯灭了。他停住。”
连贯改写：“门响时他回过头去，灯却在这一刻灭了，原本要迈出去的脚便停在原地。”
示例只展示已有动作、感知、因果如何衔接，不是强制句式，不得搬入本书或据此新增事实。不要机械拼接标点、拖长对白或给每个动作补一段解释。
有认可样章时，以项目文风和样章中的写法为准，不复刻样章原句、人物或事件；只有文风文件时按明确规则写，不假称存在认可样章。显式节奏档位仍约束碎句密度。
审查与复审须对照上述五项指出正文中的具体偏差及最小修法；不能仅因句长达标就认定文风合格。`;

function readProjectStyleFile(projectRoot, directories, fileNames) {
  for (const directory of directories) {
    for (const fileName of fileNames) {
      const filePath = path.join(projectRoot, directory, fileName);
      assertSafeContainedPath(projectRoot, filePath, '项目文风文件路径');
      if (!fs.existsSync(filePath)) continue;
      const stat = fs.lstatSync(filePath);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      const text = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n').trim();
      if (text) return { filePath, text: [...text].slice(0, MAX_STYLE_CHARACTERS).join('') };
    }
  }
  return null;
}

export function loadNovelProjectStyleContext(pipeline = {}, stage = '') {
  if (!['draft', 'review', 'revision'].includes(stage)) return null;
  const requestedRoot = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  if (!requestedRoot) return null;
  const projectRoot = normalizeLocalPath(requestedRoot);
  if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) return null;
  const projectId = String(pipeline.projectId || pipeline.inputSnapshot?.projectId || '').trim();
  if (projectId) assertNovelProjectOwner(projectRoot, { projectId });
  const style = readProjectStyleFile(projectRoot, STYLE_DIRECTORIES, STYLE_FILES);
  const anchors = readProjectStyleFile(projectRoot, STYLE_DIRECTORIES, ANCHOR_FILES);
  if (!style && !anchors) return null;
  const promptBlock = [
    SAMPLE_CALIBRATION_INSTRUCTIONS,
    style ? `## 项目权威文风（${path.relative(projectRoot, style.filePath)}）\n${style.text}` : '',
    anchors ? `## 用户认可的样章锚点（${path.relative(projectRoot, anchors.filePath)}）\n只模仿叙事距离、句长、停顿和潜台词方法，不复刻原句。\n${anchors.text}` : ''
  ].filter(Boolean).join('\n\n');
  return {
    projectRoot,
    stylePath: style?.filePath || '',
    anchorPath: anchors?.filePath || '',
    promptBlock
  };
}

function loadNovelPipelineMemoryContext(pipeline, stage, artifacts = []) {
  if (!['outline', 'draft', 'review', 'revision', 'settle'].includes(stage)) return null;
  const root = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  if (!root || !fs.existsSync(root)) return null;
  assertCurrentPipelineProjectIdentity(pipeline, root);
  const outline = artifacts.find(artifact => artifact.stage === 'outline')?.output
    || artifacts.find(artifact => artifact.stage === 'architecture')?.output || '';
  const context = retrieveNovelProjectMemories(root, {
    projectId: pipeline.projectId || pipeline.inputSnapshot?.projectId || '',
    projectIdentity: storedPipelineProjectIdentity(pipeline),
    chapter: parseChapterNumber(pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1, 1),
    query: `${outline}\n${pipeline.inputSnapshot?.brief || ''}`
  });
  if (stage !== 'settle') return context;
  const identityHints = context.characterState?.identityHints || [];
  const identityBlock = identityHints.length ? `\n# 仅供复用的历史名称\n以下仅用于保持同一人物的事实名一致，可通过 previousKey 引用；不包含有效知情状态，不能据此断言过去或现在已知、未知或猜测。本章状态仍须有最终正文证据。\n${identityHints.map(hint => JSON.stringify(hint)).join('\n')}` : '';
  return { ...context, passages: [], promptBlock: context.characterState?.promptBlock
    ? `# 沉淀名称对齐参照 v2\n仅用于沿用历史名称、识别本章变化；本章所有 evidence 仍必须引用最终返修正文，不得抄录历史事实。\n${context.characterState.promptBlock}${identityBlock}` : identityBlock };
}

function normalizeSkillName(value = '') {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/_/g, '-');
}

function currentStageArtifactProvenance(pipeline, stage) {
  const pipelineId = String(pipeline?.id || '').trim();
  if (!pipelineId || !PIPELINE_STAGES.includes(stage)) return null;
  const projectPath = canonicalProjectPathIdentity(
    pipeline?.projectPath || pipeline?.inputSnapshot?.projectPath || ''
  );
  const projectId = String(pipeline?.projectId || pipeline?.inputSnapshot?.projectId || '').trim();
  const projectIdentity = storedPipelineProjectIdentity(pipeline);
  if ((projectPath || projectId) && !projectIdentity) return null;
  const inputFingerprint = novelPipelineInputFingerprint(pipeline?.inputSnapshot || pipeline);
  const storedFingerprint = String(pipeline?.inputFingerprint || '').trim();
  if (storedFingerprint && storedFingerprint !== inputFingerprint) return null;
  return {
    version: PIPELINE_ARTIFACT_PROVENANCE_VERSION,
    pipelineId,
    projectIdentity,
    inputFingerprint,
    stage
  };
}

function hasCurrentStageArtifactProvenance(pipeline, stage, state) {
  const expected = currentStageArtifactProvenance(pipeline, stage);
  const actual = state?.artifactProvenance;
  return Boolean(expected && actual
    && actual.version === expected.version
    && actual.pipelineId === expected.pipelineId
    && actual.projectIdentity === expected.projectIdentity
    && actual.inputFingerprint === expected.inputFingerprint
    && actual.stage === expected.stage);
}

export function hasCurrentNovelPipelineStageArtifactProvenance(pipeline = {}, stage = '') {
  return hasCurrentStageArtifactProvenance(pipeline, stage, pipeline.stages?.[stage]);
}

function hasNonRecoverablePipelineFailure(pipeline = {}) {
  return PIPELINE_STAGES.some(stage => NON_RECOVERABLE_PIPELINE_ERROR_CODES.has(
    String(pipeline.stages?.[stage]?.errorCode || '')
  ));
}

function eligiblePredecessorArtifacts(pipeline, stage) {
  const currentIndex = PIPELINE_STAGES.indexOf(stage);
  return PIPELINE_STAGES.slice(0, currentIndex).flatMap(predecessor => {
    const state = pipeline.stages?.[predecessor] || {};
    const eligible = CONFIRMATION_STAGES.has(predecessor) && pipeline.executionMode !== 'automatic'
      ? state.status === 'confirmed'
      : state.status === 'completed';
    if (!eligible
      || !String(state.output || '').trim()
      || !hasCurrentStageArtifactProvenance(pipeline, predecessor, state)) return [];
    return [{ stage: predecessor, label: STAGE_LABELS[predecessor], output: String(state.output).trim() }];
  });
}

function assertCompletePredecessorArtifactChain(stage, artifacts) {
  const currentIndex = PIPELINE_STAGES.indexOf(stage);
  const availableStages = new Set(artifacts.map(artifact => artifact.stage));
  const missingStages = PIPELINE_STAGES.slice(0, currentIndex)
    .filter(predecessor => !availableStages.has(predecessor));
  if (!missingStages.length) return;
  const error = new Error(
    `流水线前置产物不完整或来源校验失败：${missingStages.map(stageName => STAGE_LABELS[stageName]).join('、')}。`
    + '为防止跨项目内容污染，请重新创建流水线'
  );
  error.code = 'NOVEL_PIPELINE_ARTIFACT_INVALID';
  error.statusCode = 409;
  throw error;
}

export function buildNovelPipelineStagePrompt(pipeline = {}, options = {}) {
  const stage = pipeline.currentStage || nextExecutableStage(pipeline);
  if (!PIPELINE_STAGES.includes(stage)) throw new Error('没有可构建提示词的流水线阶段');
  const requiredSkills = STAGE_SKILLS[stage];
  const bundle = loadSelectedWritingSkillInstructions(requiredSkills, options.discoveredSkills || [], {
    allowedNames: requiredSkills
  });
  const loaded = new Set(bundle.names.map(normalizeSkillName));
  const missing = requiredSkills.filter(name => !loaded.has(normalizeSkillName(name)));
  if (missing.length) throw new Error(`缺少当前阶段所需的真实写作技能：${missing.join('、')}`);
  const apiBundle = loadNovelApiSkillAdapters(requiredSkills, {
    adapterDir: options.apiSkillAdapterDir
  });
  if (apiBundle.missing.length) {
    throw new Error(`缺少当前阶段所需的 API-safe 技能适配规则：${apiBundle.missing.join('、')}`);
  }

  const snapshot = pipeline.inputSnapshot || {};
  const baseSourceText = options.sourceText === undefined
    ? String(snapshot.sourceText || '')
    : String(options.sourceText || '');
  const artifacts = eligiblePredecessorArtifacts(pipeline, stage);
  assertCompletePredecessorArtifactChain(stage, artifacts);
  const memoryContext = loadNovelPipelineMemoryContext(pipeline, stage, artifacts);
  const memoryBlock = memoryContext?.promptBlock || '';
  const previousRevision = stage === 'revision' && hasCurrentNovelPipelineStageArtifactProvenance(pipeline, 'revision')
    ? pipeline.stages.revision : null;
  const previousRevisionProse = previousRevision?.output
    ? stripProseEditorialPreamble(stripProseCodeFences(previousRevision.output))
    : '';
  const seenPromptOpen = new Set();
  const previousUnresolvedIssues = (previousRevision?.publicationAssessment?.issues || [])
    .filter(issue => {
      if (issue?.status === 'resolved') return false;
      const evKey = String(issue?.evidence || '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();
      const dedupeKey = evKey ? `${issue.source || ''}\u0000${issue.category || ''}\u0000${evKey}` : '';
      if (dedupeKey && seenPromptOpen.has(dedupeKey)) return false;
      if (dedupeKey) seenPromptOpen.add(dedupeKey);
      return true;
    });
  const previousIncompleteScenes = (previousRevision?.publicationAssessment?.sceneAssessment?.results || [])
    .filter(scene => scene?.status && scene.status !== 'fulfilled');
  const previousRhythmFindings = previousRevision?.publicationAssessment?.rhythm?.passes === false
    ? (previousRevision.publicationAssessment.rhythm.findings || []) : [];
  const retryBlock = previousRevisionProse
    ? [
      '# 上轮返修待修复重点（必须优先逐条落实）',
      '在上轮正文基础上修复，保留已完成的有效修改。以下待修项、未落实场景与节奏问题必须逐条处理，不得忽略或重编号。',
      '若上轮为凑字数在章纲之外擅自新增了场景、人物、时间跳跃或后续剧情并引发连续性/人物/因果冲突，必须整段删除这些章纲外越界内容，严禁在错误段落上继续打补丁；删除后若字数低于下限，须把篇幅补回当前章纲既有场景的对抗过程、判断依据、选择代价与直接后果中，确保全文落在允许字数区间内且停在本章既定章末。',
      previousIncompleteScenes.length
        ? `## 未完全落实的场景\n${previousIncompleteScenes.map(scene => `- ${scene.id}（${scene.status}）：${scene.remainingProblem || '请按章纲补足动作、选择与明确结果'}`).join('\n')}`
        : '',
      previousRhythmFindings.length
        ? `## 叙述节奏待修问题\n${previousRhythmFindings.map(finding => `- 第${finding.line || '?'}行：${finding.message}`).join('\n')}`
        : '',
      previousUnresolvedIssues.length
        ? `## 尚未解决的问题\n${previousUnresolvedIssues.map(issue => `- ${issue.id}（${issue.severity}/${issue.category}）：${issue.remainingProblem || issue.fix || ''}｜证据：${issue.revisedEvidence || issue.evidence || ''}`).join('\n')}`
        : '',
      '# 上轮返修正文与未解决账本',
      previousRevisionProse,
      JSON.stringify(previousUnresolvedIssues),
      previousRevision.publicationAssessment?.sceneAssessment
        ? `# 上轮场景验收\n${JSON.stringify(previousRevision.publicationAssessment.sceneAssessment)}`
        : ''
    ].filter(Boolean).join('\n') : '';
  const sourceText = [baseSourceText, memoryBlock, retryBlock].filter(Boolean).join('\n\n');
  const artifactText = artifacts.length
    ? artifacts.map(item => `### 已确认/已完成${item.label}产物\n${item.output}`).join('\n\n')
    : '无前置阶段产物。';
  const automaticGuard = pipeline.executionMode === 'automatic'
    ? `\n\n# 自动模式边界\n${[AUTOMATIC_STAGE_GUARDS[stage], automaticConflictContract(stage)].filter(Boolean).join('\n')}`
    : '';
  const styleContext = loadNovelProjectStyleContext(pipeline, stage);
  const contextManifest = buildNovelChapterContext({ chapter: parseChapterNumber(pipeline.chapterNumber || snapshot.chapterNumber || 1, 1),
    stage, brief: snapshot.brief || '', sourceText: baseSourceText, artifacts, memoryContext, styleContext });
  const styleBlock = styleContext?.promptBlock
    ? `\n\n# 当前项目专属文风\n${styleContext.promptBlock}`
    : '';
  const draftQuality = stage === 'review' ? pipeline.stages?.draft?.qualityGate?.after : null;
  const draftLength = ['review', 'revision'].includes(stage) ? novelTargetStatus(pipeline.stages?.draft?.output, pipeline.targetLength) : null;
  const draftLengthBlock = draftLength?.target > 0
    ? `\n\n# 程序实测篇幅\n初稿 ${draftLength.characters} 字符，允许 ${draftLength.minimum}—${draftLength.maximum} 字符。全文篇幅以此为准，场景分配问题归入节奏。`
    : '';
  const qualityBlock = draftQuality
    ? `\n\n# 初稿确定性扫描\n硬阻断：${draftQuality.blockingCount}\n高风险模板：${draftQuality.highRiskHitsPer1000}/千字\n请把证据转成 issues，不要声称执行了扫描工具。`
    : '';
  const revisionBaseText = previousRevisionProse || pipeline.stages?.draft?.output;
  const revisionBaseLabel = previousRevisionProse ? '上轮返修稿' : '初稿';
  const revisionLength = stage === 'revision' ? novelTargetStatus(revisionBaseText, pipeline.targetLength) : null;
  const revisionSceneExpansion = stage === 'revision' && revisionLength?.characters < revisionLength?.minimum
    ? buildSceneLevelExpansionGuidance(
      pipeline.stages?.outline?.output || '',
      revisionLength,
      previousRevision?.publicationAssessment?.sceneAssessment || null
    )
    : '';
  const revisionLengthBlock = revisionLength?.target > 0
    ? `\n\n# 本次返修的篇幅要求\n你改写的最终正文必须落在 ${revisionLength.minimum}—${revisionLength.maximum} 字符之间，目标 ${revisionLength.target} 字符。`
      + (revisionLength.characters < revisionLength.minimum
        ? `${revisionBaseLabel}只有 ${revisionLength.characters} 字符，低于下限 ${revisionLength.minimum - revisionLength.characters} 字符：删掉的内容必须在保留的既有场景里补上同样有功能的判断依据、选择代价或可见后果，不能让正文比${revisionBaseLabel}更短。`
        : revisionLength.characters > revisionLength.maximum
          ? `${revisionBaseLabel} ${revisionLength.characters} 字符，超出上限 ${revisionLength.characters - revisionLength.maximum} 字符：删到 ${revisionLength.maximum} 字符以内，且不删章末钩子与必要交接。`
          : `${revisionBaseLabel} ${revisionLength.characters} 字符已在区间内：改动后的删减不得超过 ${revisionLength.characters - revisionLength.minimum} 字符，补写不得超过 ${revisionLength.maximum - revisionLength.characters} 字符。`)
      + (revisionSceneExpansion ? `\n\n${revisionSceneExpansion}` : '')
    : '';
  const skillInstructions = [
    API_STAGE_PROTOCOLS[stage],
    apiBundle.instructions,
    styleContext?.promptBlock || ''
  ].filter(Boolean).join('\n\n');
  const prompt = `# 执行能力边界
你只有纯文本生成能力，不能调用工具、Bash、Agent、脚本或读写文件，也不得声称已经创建、更新、写回或保存任何文件。只根据本提示中明确提供的材料完成当前阶段。

# API 技能适配协议
本阶段登记技能：${bundle.names.join('、')}
${API_STAGE_PROTOCOLS[stage]}

# API-safe 技能核心规则
${apiBundle.instructions}${styleBlock}

# 当前流水线任务
阶段：${STAGE_LABELS[stage]}
作品标题：${pipeline.title || snapshot.title || ''}
当前章节：${pipeline.chapterNumber || snapshot.chapterNumber || '1'}
目标总字符数：${pipeline.targetLength || snapshot.targetLength || ''}
叙述节奏档位：${effectiveNovelPipelineRhythmProfile(pipeline)}
${buildNovelRhythmInstructions(effectiveNovelPipelineRhythmProfile(pipeline))}
用户要求：${snapshot.brief || ''}
故事设定：${baseSourceText}

# 可用前置产物
${artifactText}${automaticGuard}${qualityBlock}${draftLengthBlock}${revisionLengthBlock}

${memoryBlock}
${retryBlock}
${contextManifest?.promptBlock || ''}

# 输出契约
${stageOutputContract(stage, pipeline)}`.trim();
  return {
    prompt,
    skillNames: bundle.names,
    skillAdapterNames: apiBundle.names,
    skillAdapters: apiBundle.adapters,
    skillInstructions,
    artifacts,
    styleContext,
    memoryContext,
    contextManifest,
    sourceText
  };
}

export function extractPipelineBlockingIssues(output = '') {
  const text = String(output || '');
  const markerIssues = text
    .split(/\r?\n/)
    .map(line => line.match(/^BLOCKING_CONFLICT:\s*(.+)$/i)?.[1]?.trim())
    .filter(Boolean);
  let jsonIssues = [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed?.blockingIssues)) jsonIssues = parsed.blockingIssues;
  } catch {}
  // Some models emit an explicit empty marker despite the contract. Only drop
  // whole empty values, never a longer conflict description that starts with 无.
  return [...new Set([...markerIssues, ...jsonIssues].map(item => String(item || '').trim())
    .filter(item => item && !/^(?:无|none)[。.!！]?$/iu.test(item)))];
}

const TOOL_TRANSCRIPT_PATTERN = /Allowed Tools\s*:|```(?:bash|shell|powershell|sh)|\$\{CLAUDE_PLUGIN_ROOT\}|Use the Agent tool|Agent\s*\(|review-pipeline|webnovel\.py/iu;
const SIMULATED_WRITE_PATTERN = /(?:已生成|已写入|已创建|已更新|写回|落库).{0,48}?(?:文件|目录|\.json|\.md|数据库|index\.db)/gu;
const PROSE_REPORT_PATTERN = /(?:AI味检测报告|审查报告|修改说明|改动说明|总状态：已完成|产生的文件与完成情况|以下是针对[^\r\n]{0,40}(?:修改|返修|调整))/u;
const ENGLISH_PROSE_REPORT_PATTERN = /^[\t ]{0,3}(?:(?:#{1,6}[\t ]+)?(?:revision notes|writing plan|continuation plan|editorial notes)[\t ]*[:：]|(?:we need to|i will) (?:continue|revise|rewrite) (?:the|this) (?:story|chapter|scene)\b)/imu;
// Models often answer a prose request with a labelled judgement instead of prose.
// Such a reply leads with the label, so only the opening of the text is checked;
// a chapter may legitimately contain "结论：" or "【说明】" further down.
const STRUCTURED_REFUSAL_PATTERN = /^[\t ]{0,3}(?:【\s*(?:分析|判定|依据|结论|理由|说明|限制|约束|规则|修复策略|问题定位|字数与区间核对)\s*】|(?:#{1,6}[\t ]+)?(?:分析|判定|依据|结论|理由|说明|限制|约束|修复策略|问题定位)[\t ]*[:：]|\d+[\t ]*[.、][\t ]*(?:章纲边界限制|当前状态核对|字数与约束冲突|审查问题定位与修复策略|\*{0,2}[RVB]\d{3}))/imu;

function containsStructuredRefusal(text = '') {
  return STRUCTURED_REFUSAL_PATTERN.test(String(text || '').slice(0, 600));
}

// Placeholder answers such as "空" or "（略）" are not prose and must never be
// merged into a chapter. Compared as a whole trimmed value so that a genuine
// sentence is never mistaken for a placeholder.
const CONTINUATION_PLACEHOLDER_WORDS = new Set([
  '空', '无', '没有', '略', '省略', '无内容', '空内容', '无正文', '待补', '暂缺', '暂无', '没有正文',
  'none', 'n/a', 'null', 'nil', 'empty', 'nothing'
]);

export function hasProseBody(text = '') {
  const value = String(text || '').trim();
  if (!value) return false;
  const normalized = value.replace(/[（(【\[]/gu, '').replace(/[）)】\]]/gu, '')
    .replace(/[。.，,、；;：:！!？?…—\-\s]/gu, '').toLowerCase();
  if (!normalized) return false;
  if (CONTINUATION_PLACEHOLDER_WORDS.has(normalized)) return false;
  // Chinese prose carries Han characters or digits. Anything else ("()", "{}", "...")
  // is a structural placeholder, not prose.
  if (!/[\p{Script=Han}\p{N}]/u.test(normalized)) return false;
  return /[\p{L}\p{N}]/u.test(value);
}

function containsSimulatedWriteClaim(text) {
  for (const match of text.matchAll(SIMULATED_WRITE_PATTERN)) {
    // Ignore only the directly prohibited claim; later positive claims still count.
    if (!/(?:不得|不要|不能|禁止|不应)\s*(?:声称|宣称)\s*$/u.test(text.slice(0, match.index))) return true;
  }
  return false;
}

function parseStrictJsonObject(text = '') {
  let candidate = String(text || '').replace(/^\uFEFF/u, '').trim();
  if (candidate.startsWith('<think>')) {
    const reasoning = candidate.match(/^<think>[\s\S]*?<\/think>\s*([\s\S]+)$/iu);
    if (!reasoning) return null;
    candidate = reasoning[1].trim();
  }
  const fence = candidate.match(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/iu);
  if (fence) candidate = fence[1].trim();
  try {
    const parsed = JSON.parse(candidate);
    return parsed && !Array.isArray(parsed) && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// Review evidence is copied prose. Compare without whitespace so that a copied
// span still locates when the model reflowed line breaks, but keep punctuation
// significant so paraphrases do not pass as quotations.
function proseContainsQuote(prose = '', quote = '') {
  const source = String(prose || '');
  const text = String(quote || '').trim();
  if (!text) return false;
  if (source.includes(text)) return true;
  if (!/[\p{L}\p{N}]/u.test(text)) return false;
  const collapse = value => value.replace(/\s+/gu, '');
  return collapse(source).includes(collapse(text));
}

function buildDraftLengthIssue(length) {
  if (length.needsContinuation) {
    return {
      severity: 'major',
      category: 'length',
      evidence: `初稿当前 ${length.characters} 字符，最低要求 ${length.minimum} 字符。`,
      fix: '在已有场景中补足人物判断依据、选择代价或后果，保留既定事件顺序、信息边界和章末落点。'
    };
  }
  if (length.exceedsMaximum) {
    return {
      severity: 'major',
      category: 'length',
      evidence: `初稿当前 ${length.characters} 字符，最高允许 ${length.maximum} 字符。`,
      fix: `压缩重复解释和无效铺垫，将正文控制在 ${length.minimum}—${length.maximum} 字符内，保留必要交接、知情变化及既定章末。`
    };
  }
  return null;
}

function buildLocalReviewFallback(pipeline = {}, built = {}) {
  const chapter = parseChapterNumber(pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1, 1);
  const draft = built.artifacts?.find(artifact => artifact.stage === 'draft')?.output || pipeline.stages?.draft?.output || '';
  const lengthIssue = buildDraftLengthIssue(novelTargetStatus(draft, pipeline.targetLength));
  const findings = Array.isArray(pipeline.stages?.draft?.qualityGate?.after?.blockingFindings)
    ? pipeline.stages.draft.qualityGate.after.blockingFindings
    : [];
  const issues = lengthIssue ? [lengthIssue] : [];
  for (const finding of findings.slice(0, 6)) {
    issues.push({
      severity: 'major',
      category: 'anti_ai',
      evidence: String(finding.excerpt || finding.message || '本地质量扫描发现高风险表达。'),
      fix: String(finding.message || '按本地质量扫描建议重写对应句子。')
    });
  }
  return JSON.stringify({
    chapter,
    summary: '模型审查输出未能解析为约定 JSON，已生成本地基础审查；返修阶段仍需依据初稿、章纲和确定性质量检查完成修改。',
    issues,
    blockingIssues: []
  }, null, 2);
}

function isExplicitUnrepairableReviewConflict(issue = '') {
  const text = String(issue || '').trim();
  const mentionsConflict = /(?:冲突|矛盾|conflict|contradic)/iu.test(text);
  const mentionsImmutableBaseline = /(?:已确认|不可变|基线|世界规则|人物确定状态|confirmed|immutable|canon)/iu.test(text);
  const cannotBeLocallyRepaired = /(?:无法|不可).{0,12}(?:局部|自动).{0,12}修复|(?:cannot|unresolvable|impossible).{0,40}(?:local|automatic|fix)/iu.test(text);
  return mentionsConflict && mentionsImmutableBaseline && cannotBeLocallyRepaired;
}

function pipelineBlockingIssuesForStage(stage = '', output = '') {
  const issues = extractPipelineBlockingIssues(output);
  return stage === 'review'
    ? issues.filter(isExplicitUnrepairableReviewConflict)
    : issues;
}

function containsSerializedModelApiResponse(text = '') {
  const source = String(text || '');
  const marker = /\{\s*"id"\s*:/gu;
  for (const match of source.matchAll(marker)) {
    try {
      const parsed = JSON.parse(source.slice(match.index).trim());
      if (Array.isArray(parsed?.choices)
        && parsed.choices.some(choice => choice?.message && typeof choice.message === 'object')) {
        return true;
      }
    } catch {}
  }
  return false;
}

function comparableOutput(text = '') {
  return String(text || '').replace(/\s+/gu, '').trim();
}

function stripProseCodeFences(output = '') {
  let text = String(output || '').trim();
  if (!text) return '';
  const wrapped = text.match(/^```(?:markdown|md|txt|text)?[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?```[ \t]*$/iu);
  if (wrapped) return String(wrapped[1] || '').trim();
  const leading = text.match(/^```(?:markdown|md|txt|text)?[ \t]*\r?\n([\s\S]*)$/iu);
  if (leading && !leading[1].includes('```')) text = leading[1].trim();
  const trailing = text.match(/^([\s\S]*?)\r?\n```[ \t]*$/u);
  if (trailing && !trailing[1].includes('```')) text = trailing[1].trim();
  if (/^```(?:markdown|md|txt|text)?[ \t]*$/iu.test(text)) return '';
  return text;
}

function stripProseEditorialPreamble(output = '') {
  const text = String(output || '').trim();
  if (!text) return '';
  // Some models prepend a brief bulleted revision changelog ("以下是针对...主要修复了：1. **V007**...")
  // followed by an explicit prose delimiter ("**改后的正文：**") before the actual chapter body.
  // Recover the clean prose body only when an explicit editorial header separates a short preamble
  // from real story prose; standalone reports without a body delimiter remain rejected.
  const delimiter = /^[\t ]*(?:\*{1,2}|#{1,6}[\t ]*|【)?(?:改后|修改后|返修后|修正后|最终|完整)(?:的)?(?:完整)?(?:返修)?正文[\t ]*[:：]?[\t ]*(?:\*{1,2}|】)?[\t ]*[:：]?[\t ]*$/imu;
  const lines = text.split(/\r?\n/u);
  const scanLimit = Math.min(lines.length, 40);
  let markerLine = -1;
  for (let i = 0; i < scanLimit; i += 1) {
    if (delimiter.test(lines[i])) {
      markerLine = i;
      break;
    }
  }
  if (markerLine < 0) return text;
  const preamble = lines.slice(0, markerLine).join('\n').trim();
  const body = lines.slice(markerLine + 1).join('\n').trim();
  if (!body) return text;
  const looksLikeChangelog = !preamble || /(?:以下是|主要修复|局部修改|本次修改|修改说明|改动说明|问题清单|[RVB]\d{3})/u.test(preamble);
  if (!looksLikeChangelog) return text;
  return stripProseCodeFences(body);
}

export function validateNovelPipelineStageOutput(stage = '', output = '', pipeline = {}, artifacts = [], priorStates = [], priorLedger = null) {
  const rawText = String(output || '').trim();
  const text = ['draft', 'revision'].includes(stage)
    ? stripProseEditorialPreamble(stripProseCodeFences(rawText))
    : rawText;
  const problems = [];
  let normalizedOutput = text;
  if (!text) problems.push('输出为空');
  if (TOOL_TRANSCRIPT_PATTERN.test(text)) problems.push('输出包含工具调用或命令模拟');
  if (!['draft', 'revision'].includes(stage) && containsSimulatedWriteClaim(text)) {
    problems.push('输出声称执行了实际文件写入');
  }
  if (['draft', 'revision'].includes(stage) && (TOOL_TRANSCRIPT_PATTERN.test(text)
    || PROSE_REPORT_PATTERN.test(text) || ENGLISH_PROSE_REPORT_PATTERN.test(text)
    || containsStructuredRefusal(text))) {
    problems.push('正文混入报告、命令或执行说明');
  }
  if (containsSerializedModelApiResponse(text)) problems.push('输出混入模型 API 响应数据');
  const comparable = comparableOutput(text);
  if (comparable && artifacts.some(artifact => comparable === comparableOutput(artifact.output))) {
    problems.push('输出重复了前置阶段产物，没有完成当前阶段');
  }

  if (stage === 'outline') {
    const chapter = parseChapterNumber(pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1, 1);
    const plan = parseNovelScenePlan(text, chapter);
    problems.push(...plan.problems);
    if (!problems.length) normalizedOutput = JSON.stringify({ chapter, summary: plan.summary, scenes: plan.scenes }, null, 2);
  }

  if (stage === 'review') {
    const parsed = parseStrictJsonObject(text);
    if (!parsed) {
      problems.push('审查输出不是单个合法 JSON 对象');
    } else {
      const expectedChapter = parseChapterNumber(pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1, 1);
      if (Number(parsed.chapter) !== expectedChapter) problems.push(`审查章节号必须是 ${expectedChapter}`);
      if (typeof parsed.summary !== 'string' || !parsed.summary.trim()) problems.push('审查缺少 summary');
      if (!Array.isArray(parsed.issues)) problems.push('审查 issues 必须是数组');
      if (!Array.isArray(parsed.blockingIssues)) problems.push('审查 blockingIssues 必须是数组');
      const draft = artifacts.find(artifact => artifact.stage === 'draft')?.output || pipeline.stages?.draft?.output || '';
      const draftLength = novelTargetStatus(draft, pipeline.targetLength);
      if (Array.isArray(parsed.issues)) {
        const severities = new Set(['major', 'minor']);
        const categories = new Set(['continuity', 'coverage', 'character', 'pacing', 'pov', 'style', 'anti_ai', 'length']);
        parsed.issues.forEach((issue, index) => {
          if (!issue || typeof issue !== 'object' || Array.isArray(issue)) {
            problems.push(`审查 issues[${index}] 必须是对象`);
            return;
          }
          if (!severities.has(issue.severity)) problems.push(`审查 issues[${index}].severity 无效`);
          if (!categories.has(issue.category)) problems.push(`审查 issues[${index}].category 无效`);
          if (typeof issue.evidence !== 'string' || !issue.evidence.trim()) problems.push(`审查 issues[${index}] 缺少 evidence`);
          if (typeof issue.fix !== 'string' || !issue.fix.trim()) problems.push(`审查 issues[${index}] 缺少 fix`);
          // Length findings quote the program's own count, so only prose findings
          // must cite a span that can actually be found in the draft.
          if (draft && issue.category !== 'length' && typeof issue.evidence === 'string' && issue.evidence.trim()
            && !proseContainsQuote(draft, issue.evidence)) {
            problems.push(`审查 issues[${index}].evidence 必须是初稿中可逐字定位的连续原文`);
          }
          problems.push(...validateNovelRelatedEvidence(issue, draft, `审查 issues[${index}]`));
        });
      }
      if (!problems.length) {
        if (draft && draftLength.target > 0 && parsed.issues.some(issue => issue.category === 'length')) {
          parsed.issues = parsed.issues.filter(issue => issue.category !== 'length');
          const lengthIssue = buildDraftLengthIssue(draftLength);
          if (lengthIssue) parsed.issues.push(lengthIssue);
        }
        normalizedOutput = JSON.stringify(parsed, null, 2);
      }
    }
  }

  if (stage === 'settle') {
    const parsed = parseStrictJsonObject(text);
    const arrays = ['facts', 'characterChanges', 'plantedClues', 'resolvedClues', 'nextConstraints'];
    if (!parsed) {
      problems.push('沉淀输出不是单个合法 JSON 对象');
    } else {
      const expectedChapter = parseChapterNumber(pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1, 1);
      if (Number(parsed.chapter) !== expectedChapter) problems.push(`沉淀章节号必须是 ${expectedChapter}`);
      if (typeof parsed.summary !== 'string' || !parsed.summary.trim()) problems.push('沉淀缺少 summary');
      if (typeof parsed.summary === 'string') {
        for (const match of parsed.summary.matchAll(/第\s*([0-9０-９]+|[零〇一二三四五六七八九十百千万两]+)\s*章/gu)) {
          if (parseChapterNumber(match[0], expectedChapter) !== expectedChapter) {
            problems.push('沉淀摘要引用了其他章节号，疑似章节内容串位');
            break;
          }
        }
      }
      for (const key of arrays) if (!Array.isArray(parsed[key])) problems.push(`沉淀 ${key} 必须是数组`);
      problems.push(...validateNovelCharacterStates(parsed, artifacts.find(artifact => artifact.stage === 'revision')?.output || '', expectedChapter));
      if (!problems.length) problems.push(...normalizeNovelStateReferences(parsed, priorStates, expectedChapter));
      if (!problems.length) {
        attachNovelSettlementLedger(parsed, priorStates, expectedChapter,
          /^pipeline-[A-Za-z0-9._-]+$/.test(pipeline.id || '')
            ? `.writing-studio/memory/第${pipelineChapterLabel(pipeline)}章-沉淀-${safePipelineId(pipeline.id)}.md` : '本章沉淀（未关联保存路径）', priorLedger);
        normalizedOutput = JSON.stringify(parsed, null, 2);
      }
    }
  }

  return { valid: problems.length === 0, problems, normalizedOutput };
}

function buildStageOutputCorrectionPrompt(built, stage, output, validation) {
  return `${built.prompt}

# 格式纠正
上次输出未通过当前阶段校验：
${validation.problems.map(problem => `- ${problem}`).join('\n')}

请重新完成“${STAGE_LABELS[stage]}”阶段。不要解释错误，不要复述命令，只输出符合输出契约的完整新结果。

# 上次无效输出
${String(output || '').slice(0, 12_000)}`.trim();
}

async function generateValidatedStageOutput(pipeline, stage, built, modelCall) {
  let output = String(await modelCall(built.prompt) || '').trim();
  const priorStates = [...(built.memoryContext?.characterState?.records || []), ...(built.memoryContext?.characterState?.identityHints || [])];
  const priorLedger = built.memoryContext?.characterState?.ledger;
  let validation = validateNovelPipelineStageOutput(stage, output, pipeline, built.artifacts, priorStates, priorLedger);
  let repairAttempts = 0;
  if (!validation.valid) {
    output = String(await modelCall(buildStageOutputCorrectionPrompt(built, stage, output, validation)) || '').trim();
    repairAttempts = 1;
    validation = validateNovelPipelineStageOutput(stage, output, pipeline, built.artifacts, priorStates, priorLedger);
  }
  if (!validation.valid && stage === 'review') {
    output = buildLocalReviewFallback(pipeline, built);
    validation = validateNovelPipelineStageOutput(stage, output, pipeline, built.artifacts);
    if (validation.valid) {
      return {
        output: validation.normalizedOutput,
        outputValidation: {
          valid: true,
          repairAttempts,
          problems: [],
          fallback: true
        }
      };
    }
  }
  if (!validation.valid) {
    throw new Error(`${STAGE_LABELS[stage]}阶段输出连续两次不符合契约：${validation.problems.join('；')}`);
  }
  return {
    output: validation.normalizedOutput,
    outputValidation: { valid: true, repairAttempts, problems: [] }
  };
}

function unavailableRevisionVerification(error, attempts = 1, issueLedger = []) {
  return {
    valid: false,
    errorCode: 'verification_unavailable',
    attempts,
    issues: Array.isArray(issueLedger) ? issueLedger.map(issue => ({ ...issue })) : [],
    scores: { editorialQuality: 0, retentionPotential: 0 },
    summary: error?.message || String(error || '复审服务不可用'),
    nextActions: [],
    meaningfulRevision: false
  };
}

function buildRevisionVerificationCorrectionPrompt(prompt, output, problems = []) {
  return `${prompt}

# 复审格式纠正
上次复审未通过 JSON 契约：
${problems.map(problem => `- ${problem}`).join('\n')}

请重新做独立复审。每条引文都从对应版本的正文复制一段连续原文，保留原标点和换行，不沿用上次无效引文。引文必须是正文里真实存在的原句，不能写你自己在 fix 里示范的改写文字，不能改写、缩写或拼接。若某条 newIssues 为单点问题或关联引文难以逐字定位，直接将该条 relatedEvidence 设为空数组 []。找不到支持结论的证据时，按契约报告未解决或未落实，不判定为通过。不得改写正文，不得解释错误，只输出一个符合契约的 JSON 对象。

# 上次无效输出
${String(output || '').slice(0, 12_000)}`.trim();
}

export async function verifyNovelRevisionQuality(options = {}) {
  if (typeof options.modelCall !== 'function') throw new Error('缺少复审模型调用器');
  const chapter = parseChapterNumber(options.chapter || 1, 1);
  const scenePlan = parseNovelScenePlan(options.outline || '', chapter);
  const scenesRequired = scenePlan.valid || Object.hasOwn(parseStrictJsonObject(options.outline || '') || {}, 'scenes')
    || /^\s*(?:```(?:json)?\s*)?\{[\s\S]*"scenes"\s*:/iu.test(options.outline || '');
  const previousList = Array.isArray(options.previousIssues) ? options.previousIssues : [];
  const minVerifierIndex = Math.max(0, ...previousList.map(issue => /^V\d+$/.test(issue?.id || '') ? Number(issue.id.slice(1)) : 0));
  const minReaderIndex = Math.max(0, ...previousList.map(issue => /^B\d+$/.test(issue?.id || '') ? Number(issue.id.slice(1)) : 0));
  let readerPromise;
  const finish = async result => {
    if (scenesRequired && !result.verification.sceneAssessment) {
      result = { ...result, verification: { ...result.verification, sceneAssessment: {
        valid: false, results: [], problems: scenePlan.valid ? result.problems || ['场景验收未完成'] : scenePlan.problems
      } } };
    }
    if (options.readerReview) {
      const reader = await (readerPromise || reviewNovelAsReader(options.revision, options.modelCall));
      result = { ...result, verification: mergeNovelReaderReview(result.verification, reader, { minReaderIndex }) };
    }
    const revisionFingerprint = novelRevisionFingerprint(options.revision);
    return { ...result, verification: { ...result.verification, issues: result.verification.issues.map(issue =>
      /^[VB]\d+$/.test(issue.id) && issue.status !== 'resolved'
        && (result.verification.valid || !issue.revisionFingerprint)
        ? { ...issue, revisionFingerprint } : issue
    ) } };
  };
  const issueLedger = normalizeReviewIssueLedger(options.review || '');
  const seenOpenCarried = new Map();
  const comparableEvidenceKey = value => String(value || '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();
  for (const issue of previousList) {
    // Only carry open V/B issues forward; already-resolved historical items must not
    // reopen or bloat the verifier ledger across retries, while ID counters stay monotonic.
    if (/^[VB]\d+$/.test(issue?.id || '') && issue.status !== 'resolved'
      && !issueLedger.some(entry => entry.id === issue.id)) {
      const evKey = comparableEvidenceKey(issue.evidence);
      const dedupeKey = evKey ? `${issue.source || ''}\u0000${issue.category || ''}\u0000${evKey}` : '';
      if (dedupeKey && seenOpenCarried.has(dedupeKey)) {
        const existing = seenOpenCarried.get(dedupeKey);
        if (issue.severity === 'major') existing.severity = 'major';
        continue;
      }
      const carried = { ...issue, status: 'unresolved', revisedEvidence: '', remainingProblem: '' };
      issueLedger.push(carried);
      if (dedupeKey) seenOpenCarried.set(dedupeKey, carried);
    }
  }
  if (scenesRequired && !scenePlan.valid) {
    const invalid = parseNovelRevisionVerification('', { issueLedger });
    return finish({ ...invalid, issueLedger, problems: scenePlan.problems });
  }
  const prompt = buildNovelRevisionVerificationPrompt({
    scenes: scenePlan.scenes,
    chapter,
    outline: options.outline,
    draft: options.draft,
    reviewIssues: issueLedger,
    revision: options.revision,
    styleContext: options.styleContext,
    memoryContext: options.memoryContext,
    rhythmProfile: normalizeNovelRhythmProfile(options.rhythmProfile)
  });
  let output = '';
  try {
    const semanticPromise = options.modelCall(prompt);
    // Both reviewers see the same prose; neither consumes the other's findings.
    if (options.readerReview) readerPromise = reviewNovelAsReader(options.revision, options.modelCall);
    output = String(await semanticPromise || '').trim();
  } catch (error) {
    return finish({ issueLedger, prompt, output, problems: [error?.message || String(error)], verification: unavailableRevisionVerification(error, 1, issueLedger) });
  }
  let parsed = parseNovelRevisionVerification(output, {
    scenes: scenePlan.scenes,
    attempts: 1,
    chapter,
    issueLedger,
    minVerifierIndex,
    draftText: options.draft,
    revisionText: options.revision
  });
  if (!parsed.valid) {
    try {
      output = String(await options.modelCall(buildRevisionVerificationCorrectionPrompt(prompt, output, parsed.problems)) || '').trim();
    } catch (error) {
      return finish({ issueLedger, prompt, output, problems: [error?.message || String(error)], verification: unavailableRevisionVerification(error, 2, issueLedger) });
    }
    parsed = parseNovelRevisionVerification(output, {
      scenes: scenePlan.scenes,
      attempts: 2,
      chapter,
      issueLedger,
      minVerifierIndex,
      draftText: options.draft,
      revisionText: options.revision
    });
  }
  return finish({ issueLedger, prompt, output, problems: parsed.problems, verification: parsed.verification });
}

async function assessPipelineRevision(pipeline, built, output, modelCall, revisionPasses, previousIssues = [], readerReview = false) {
  const rhythmProfile = effectiveNovelPipelineRhythmProfile(pipeline);
  const outline = String(pipeline.stages?.outline?.output || '');
  const draft = String(pipeline.stages?.draft?.output || '');
  const review = String(pipeline.stages?.review?.output || '');
  const allowedText = [
    built.sourceText,
    ...built.artifacts.map(artifact => artifact.output)
  ].filter(Boolean).join('\n\n');
  const proseReport = inspectNovelProse(output, { allowedText, rhythmProfile });
  const lengthStatus = novelTargetStatus(output, pipeline.targetLength);
  const verified = await verifyNovelRevisionQuality({
    modelCall,
    readerReview,
    chapter: pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1,
    outline,
    draft,
    review,
    previousIssues,
    revision: output,
    styleContext: built.styleContext?.promptBlock || '',
    memoryContext: built.memoryContext?.promptBlock || '',
    rhythmProfile
  });
  const publicationAssessment = computeNovelPublicationAssessment({
    verification: verified.verification,
    proseReport,
    lengthStatus,
    revisionPasses
  });
  return { ...verified, proseReport, lengthStatus, publicationAssessment };
}

export async function reverifyNovelPipelineRevision(pipeline = {}, options = {}) {
  if (!hasCurrentNovelPipelineStageArtifactProvenance(pipeline, 'revision')) {
    const error = new Error('返修产物来源已过期或不属于当前流水线，拒绝复审');
    error.code = 'NOVEL_REVISION_PROVENANCE_STALE';
    error.statusCode = 409;
    throw error;
  }
  if (pipeline.stages?.revision?.persistencePending) {
    throw Object.assign(new Error('返修正文尚未保存，请先重试保存，再重新复审'), {
      code: 'NOVEL_REVISION_PERSISTENCE_PENDING', statusCode: 409
    });
  }
  if (typeof options.modelCall !== 'function') throw new Error('缺少复审模型调用器');
  const revision = String(pipeline.stages?.revision?.output || '').trim();
  if (!revision) throw new Error('当前流水线没有可复审的最终返修正文');
  const artifacts = eligiblePredecessorArtifacts(pipeline, 'revision');
  assertCompletePredecessorArtifactChain('revision', artifacts);
  const rhythmProfile = effectiveNovelPipelineRhythmProfile(pipeline);
  const memoryContext = loadNovelPipelineMemoryContext(pipeline, 'revision', artifacts);
  const allowedText = [
    options.sourceText === undefined ? pipeline.inputSnapshot?.sourceText : options.sourceText,
    memoryContext?.promptBlock || '',
    ...artifacts.map(artifact => artifact.output)
  ].filter(Boolean).join('\n\n');
  const proseReport = inspectNovelProse(revision, { allowedText, rhythmProfile });
  const lengthStatus = novelTargetStatus(revision, pipeline.targetLength || pipeline.inputSnapshot?.targetLength);
  const styleContext = loadNovelProjectStyleContext(pipeline, 'revision');
  const verified = await verifyNovelRevisionQuality({
    modelCall: options.modelCall,
    readerReview: options.readerReview === true,
    chapter: pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1,
    outline: pipeline.stages?.outline?.output || '',
    draft: pipeline.stages?.draft?.output || '',
    review: pipeline.stages?.review?.output || '',
    previousIssues: pipeline.stages?.revision?.publicationAssessment?.issues || [],
    revision,
    styleContext: styleContext?.promptBlock || '',
    memoryContext: memoryContext?.promptBlock || '',
    rhythmProfile
  });
  const revisionPasses = Math.max(1, Number(pipeline.stages?.revision?.publicationAssessment?.revisionPasses || 1));
  return {
    output: revision,
    issueLedger: verified.issueLedger,
    verification: verified.verification,
    proseReport,
    lengthControl: lengthStatus,
    publicationAssessment: computeNovelPublicationAssessment({
      verification: verified.verification,
      proseReport,
      lengthStatus,
      revisionPasses
    })
  };
}

export function applyNovelPipelineRevisionReverification(pipeline = {}, result = {}) {
  if (!hasCurrentNovelPipelineStageArtifactProvenance(pipeline, 'revision')) {
    throw new Error('返修产物来源已过期，拒绝更新复审结果');
  }
  if (pipeline.stages?.revision?.persistencePending) {
    throw Object.assign(new Error('返修正文尚未保存，请先重试保存，再重新复审'), {
      code: 'NOVEL_REVISION_PERSISTENCE_PENDING', statusCode: 409
    });
  }
  if (String(result.output || '') !== String(pipeline.stages?.revision?.output || '')) {
    throw new Error('语义复审不得改写已保存的返修正文');
  }
  const next = clone(pipeline);
  next.stages.revision.publicationAssessment = clone(result.publicationAssessment);
  next.stages.revision.qualityGate = {
    ...(next.stages.revision.qualityGate || {}),
    after: clone(result.proseReport),
    issueLedger: clone(result.issueLedger),
    verification: clone(result.verification)
  };
  const activeStage = pipeline.currentStage || pipeline.nextStage;
  if (['revision', 'settle'].includes(activeStage) && pipeline.status !== 'running'
    && pipeline.status !== 'completed' && pipeline.stages.settle?.status !== 'completed') {
    const previousQuality = revisionQualityBlockingIssues(pipeline.stages.revision.publicationAssessment);
    const otherBlocks = (activeStage === 'revision' ? pipeline.blockingIssues || [] : pipeline.stages.revision.blockingIssues || [])
      .filter(message => !previousQuality.includes(message));
    const blocks = [...otherBlocks, ...revisionQualityBlockingIssues(result.publicationAssessment)];
    if (blocks.length) {
      next.stages.revision.status = 'blocked';
      next.blocked = true;
      next.blockingIssues = blocks;
      next.nextStage = 'revision';
      next.currentStage = pipeline.status === 'stopped' ? '' : 'revision';
      next.status = pipeline.status === 'stopped' ? 'stopped' : 'blocked';
    } else if (activeStage === 'revision' && pipeline.stages.revision.status === 'blocked' && previousQuality.length) {
      next.stages.revision.status = 'completed';
      next.blocked = false;
      next.blockingIssues = [];
      next.currentStage = '';
      next.nextStage = 'settle';
      next.status = pipeline.status === 'stopped' ? 'stopped' : 'pending';
    }
  }
  next.updatedAt = nowIso();
  return next;
}

export async function executeNovelPipelineStage(pipeline = {}, options = {}) {
  if (pipeline.status !== 'running' || !PIPELINE_STAGES.includes(pipeline.currentStage)) {
    throw new Error('只能执行处于 running 状态的当前阶段');
  }
  if (typeof options.modelCall !== 'function') throw new Error('缺少模型调用器');
  const stage = pipeline.currentStage;
  const built = buildNovelPipelineStagePrompt(pipeline, options);
  const generated = await generateValidatedStageOutput(pipeline, stage, built, options.modelCall);
  let output = generated.output;
  let continuationAttempts = 0;
  let rejectedContinuation = null;
  let warning = '';
  let qualityGate = null;
  let publicationAssessment = null;
  let continuationInput = null;

  // Only draft uses tail-append continuation when the initial generation stops early.
  // Revision operates on a complete chapter with an existing ending; gluing a tail
  // continuation after the ending duplicates closing paragraphs. Short revisions instead
  // fall through to assessPipelineRevision -> buildTargetedNovelRevisionPrompt, which
  // expands inside existing scenes while preserving the chapter ending.
  if (stage === 'draft') {
    continuationInput = {
      ...(pipeline.inputSnapshot || {}),
      title: pipeline.title,
      chapterNumber: pipeline.chapterNumber,
      sourceText: [
        built.sourceText,
        built.artifacts.map(item => `${item.label}：\n${item.output}`).join('\n\n')
      ].filter(Boolean).join('\n\n'),
      skillInstructions: `${built.skillInstructions}\n\n${buildNovelRhythmInstructions(effectiveNovelPipelineRhythmProfile(pipeline))}`
    };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const status = novelTargetStatus(output, pipeline.targetLength);
      if (!status.needsContinuation) break;
      const continuationPrompt = buildNovelContinuationPrompt({
        input: continuationInput,
        output,
        targetLength: pipeline.targetLength
      });
      let continuation = '';
      try {
        continuation = String(await options.modelCall(continuationPrompt) || '').trim();
      } catch (error) {
        warning = error?.message || String(error);
        break;
      }
      if (!continuation) break;
      // A model that cannot continue may answer with a placeholder word instead
      // of an empty body. Merging that would put the placeholder into the prose.
      if (!hasProseBody(continuation)) {
        rejectedContinuation = { output: continuation, reason: 'empty_continuation', characters: status.characters };
        warning = '补写返回占位内容而非正文，已保留原稿。';
        break;
      }
      const previousLength = status.characters;
      continuationAttempts = attempt + 1;
      const candidate = mergeNovelContinuation(output, continuation);
      const candidateLength = novelTargetStatus(candidate, pipeline.targetLength);
      const validation = validateNovelPipelineStageOutput(stage, candidate, pipeline, built.artifacts);
      if (!validation.valid) {
        rejectedContinuation = { output: continuation, reason: 'invalid_prose', characters: candidateLength.characters };
        warning = `补写未通过正文校验（${validation.problems.join('；')}），已保留原稿与补写候选。`;
        break;
      }
      if (candidateLength.exceedsMaximum) {
        rejectedContinuation = { output: continuation, reason: 'length_above_maximum', characters: candidateLength.characters };
        warning = `补写后篇幅 ${candidateLength.characters} 超过上限 ${candidateLength.maximum}，已保留原稿与补写候选；不足部分仍需返修。`;
        break;
      }
      output = validation.normalizedOutput;
      if (candidateLength.characters <= previousLength) break;
    }
  }

  if (stage === 'draft' || stage === 'revision') {
    const finalValidation = validateNovelPipelineStageOutput(stage, output, pipeline, built.artifacts);
    if (!finalValidation.valid) {
      throw new Error(`${STAGE_LABELS[stage]}正文续写后不符合契约：${finalValidation.problems.join('；')}`);
    }
    output = finalValidation.normalizedOutput;
    const allowedText = [
      built.sourceText,
      ...built.artifacts.map(artifact => artifact.output)
    ].filter(Boolean).join('\n\n');
    const rhythmProfile = effectiveNovelPipelineRhythmProfile(pipeline);
    if (stage === 'draft') {
      const before = inspectNovelProse(output, { allowedText, rhythmProfile });
      let after = before;
      let repairAttempts = 0;
      if (before.blockingFindings.some(finding => finding.type === 'unapproved-introduction')) {
        const repairPrompt = buildNovelQualityRepairPrompt({
          text: output,
          report: before,
          pipeline,
          styleContext: built.styleContext,
          skillInstructions: built.skillInstructions,
          stage: 'draft',
          lengthStatus: novelTargetStatus(output, pipeline.targetLength)
        });
        try {
          const repaired = String(await options.modelCall(repairPrompt) || '').trim();
          const validation = validateNovelPipelineStageOutput(stage, repaired, pipeline, built.artifacts);
          if (validation.valid) {
            output = validation.normalizedOutput;
            after = inspectNovelProse(output, { allowedText, rhythmProfile });
            repairAttempts = 1;
          }
        } catch {}
      }
      qualityGate = { before, after, repairAttempts };
    } else {
      let revisionPasses = 1;
      let rejectedRepair = null;
      const verifyModelCall = typeof options.reviewModelCall === 'function' ? options.reviewModelCall : options.modelCall;
      const previousIssues = hasCurrentNovelPipelineStageArtifactProvenance(pipeline, 'revision')
        ? pipeline.stages.revision.publicationAssessment?.issues || [] : [];
      let assessment = await assessPipelineRevision(pipeline, built, output, verifyModelCall, revisionPasses, previousIssues, options.readerReview === true);
      const before = assessment.proseReport;
      const { length, reasonCodes } = assessment.publicationAssessment;
      const hasMeasuredDefect = length.needsContinuation || length.exceedsMaximum || before.rhythm?.passes === false;

      if (assessment.publicationAssessment.status === 'needs_work'
        && reasonCodes.some(reason => !reason.startsWith('reader_review_'))
        && (assessment.verification.valid || hasMeasuredDefect)) {
        const unresolvedIssues = assessment.verification.issues
          .filter(issue => issue.status !== 'resolved');
        const scenePlan = buildNovelSceneRepairPlan({
          revision: output,
          unresolvedIssues,
          deterministicFindings: assessment.proseReport.blockingFindings,
          assessmentReasons: assessment.publicationAssessment.reasonCodes
        });
        const targetedPrompt = buildTargetedNovelRevisionPrompt({
          lengthStatus: assessment.publicationAssessment.length,
          sceneAssessment: assessment.publicationAssessment.sceneAssessment,
          revision: output,
          scenePlan,
          outline: built.artifacts.find(artifact => artifact.stage === 'outline')?.output || '',
          unresolvedIssues,
          deterministicFindings: assessment.proseReport.blockingFindings,
          assessmentReasons: assessment.publicationAssessment.reasonCodes,
          styleContext: built.styleContext?.promptBlock || '',
          memoryContext: built.memoryContext?.promptBlock || '',
          rhythmProfile,
          targetLength: pipeline.targetLength
        });
        try {
          const response = String(await options.modelCall(targetedPrompt) || '').trim();
          const targetedOutput = scenePlan ? applyNovelSceneRepairs(output, response, scenePlan) : response;
          const targetedValidation = validateNovelPipelineStageOutput(stage, targetedOutput, pipeline, built.artifacts);
          if (targetedValidation.valid) {
            const previousLength = novelTargetStatus(output, pipeline.targetLength);
            const candidateLength = novelTargetStatus(targetedValidation.normalizedOutput, pipeline.targetLength);
            const lengthRegressed = previousLength.target > 0
              && (candidateLength.characters < Math.min(previousLength.characters, previousLength.minimum)
                || candidateLength.characters > Math.max(previousLength.characters, previousLength.maximum));
            if (lengthRegressed) {
              rejectedRepair = { reason: 'length_regression', output: targetedValidation.normalizedOutput, length: candidateLength };
              warning = [warning, `最后一次定向返修篇幅退步（${previousLength.characters}→${candidateLength.characters} 字符，要求 ${previousLength.minimum}—${previousLength.maximum}），已保留上一版及其问题报告；候选稿另存供核查`].filter(Boolean).join('；');
            } else {
              output = targetedValidation.normalizedOutput;
              revisionPasses = 2;
              assessment = await assessPipelineRevision(pipeline, built, output, verifyModelCall, revisionPasses, assessment.verification.issues, options.readerReview === true);
            }
          } else {
            warning = [warning, `最后一次定向返修输出无效：${targetedValidation.problems.join('；')}`]
              .filter(Boolean).join('；');
          }
        } catch (error) {
          warning = [warning, `最后一次定向返修失败：${error?.message || String(error)}`]
            .filter(Boolean).join('；');
        }
      }

      publicationAssessment = assessment.publicationAssessment;
      qualityGate = {
        before,
        after: assessment.proseReport,
        repairAttempts: Math.max(0, revisionPasses - 1),
        ...(rejectedRepair ? { rejectedRepair } : {}),
        issueLedger: assessment.issueLedger,
        verification: assessment.verification
      };
    }
  }

  const lengthControl = stage === 'draft' || stage === 'revision'
    ? { ...novelTargetStatus(output, pipeline.targetLength), continuationAttempts, warning,
      ...(rejectedContinuation ? { rejectedContinuation } : {}) }
    : null;
  const qualityBlockingIssues = [];
  if (qualityGate) {
    const relevantFindings = stage === 'draft'
      ? qualityGate.after.blockingFindings.filter(finding => finding.type === 'unapproved-introduction')
      : [];
    qualityBlockingIssues.push(...relevantFindings.map(finding => finding.message));
    if (stage === 'revision' && qualityGate.after.highRiskHitsPer1000 > 3) {
      warning = [warning, `返修后高风险模板词为 ${qualityGate.after.highRiskHitsPer1000}/千字，未达到 3/千字目标`]
        .filter(Boolean).join('；');
      if (lengthControl) lengthControl.warning = warning;
    }
  }
  return {
    output,
    prompt: built.prompt,
    skillNames: built.skillNames,
    skillAdapters: built.skillAdapters,
    contextManifest: built.contextManifest,
    stateLedger: ['draft', 'review', 'revision', 'settle'].includes(stage) ? {
      ...(built.memoryContext?.characterState?.ledger || { version: 1, scope: 'loaded-history', events: [], totalEvents: 0, omittedEvents: 0 }),
      scanNotices: built.memoryContext?.notices || [],
      ...(stage === 'settle' ? { currentEvents: JSON.parse(output).stateLedger?.events || [],
        currentOmittedEvents: JSON.parse(output).stateLedger?.omittedEvents || 0 } : {})
    } : null,
    outputValidation: generated.outputValidation,
    lengthControl,
    qualityGate,
    publicationAssessment,
    blockingIssues: [...new Set([...pipelineBlockingIssuesForStage(stage, output), ...qualityBlockingIssues])]
  };
}

function nowIso() {
  return new Date().toISOString();
}

function clone(value) {
  return structuredClone(value);
}

function pipelineExecutionMode(value = '') {
  return value === 'automatic' ? 'automatic' : 'manual';
}

function nextStageAfter(stage) {
  const index = PIPELINE_STAGES.indexOf(stage);
  return index >= 0 ? PIPELINE_STAGES[index + 1] || '' : PIPELINE_STAGES[0];
}

function initialStageState() {
  return { status: 'pending', attempts: 0, output: '', error: '', createdAt: '', confirmedAt: '' };
}

const PIPELINE_INPUT_LIMITS = {
  projectPath: ['项目路径', 4096],
  projectId: ['项目 UUID', 64],
  chapterSaveRoot: ['章节保存目录', 4096],
  title: ['作品标题', 500],
  chapterNumber: ['章节号', 100],
  targetLength: ['目标字符数', 32],
  chapterGoal: ['章节目标', 100_000],
  audience: ['目标读者', 10_000],
  tone: ['语气风格', 10_000],
  brief: ['创作要求', 500_000],
  sourceText: ['故事设定', 2_000_000],
  sourceContextProjectIdentity: ['来源项目身份', 8192]
};

function sanitizePipelineInput(input = {}) {
  const snapshot = {};
  for (const [key, [label, maximum]] of Object.entries(PIPELINE_INPUT_LIMITS)) {
    const value = String(input[key] || '').trim();
    if (value.length > maximum) throw new Error(`${label}过长，最多 ${maximum} 个字符`);
    snapshot[key] = value;
  }
  const targetMatch = snapshot.targetLength.match(/\d+/);
  const target = targetMatch ? Number.parseInt(targetMatch[0], 10) : 8000;
  if (target < 1 || target > 200_000) throw new Error('目标字符数必须在 1 到 200000 之间');
  snapshot.targetLength = String(target);
  snapshot.rhythmProfile = normalizeNovelRhythmProfile(input.rhythmProfile);
  snapshot.autoSaveChapter = input.autoSaveChapter === true;
  return snapshot;
}

function boundedSerialInteger(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(value, 10);
  return Math.max(minimum, Math.min(maximum, Number.isFinite(parsed) ? parsed : fallback));
}

function sanitizeSerialBatch(input = {}, pipeline = {}) {
  const batch = input?.serialBatch ?? input;
  if (!batch || typeof batch !== 'object' || Array.isArray(batch)) return null;
  const id = String(batch.id || '').trim().slice(0, 200);
  if (!id) return null;
  const fallbackChapter = boundedSerialInteger(
    pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber,
    1,
    1,
    999999
  );
  const total = boundedSerialInteger(batch.total, 1, 1, 50);
  return {
    id,
    total,
    remaining: boundedSerialInteger(batch.remaining, total, 0, 50),
    nextChapter: boundedSerialInteger(batch.nextChapter, fallbackChapter, 1, 999999),
    autoSave: batch.autoSave !== false
  };
}

export function novelPipelineInputFingerprint(input = {}) {
  const snapshot = sanitizePipelineInput(input);
  const { autoSaveChapter: _autoSaveChapter, ...writingInput } = snapshot;
  const identity = {
    ...writingInput,
    projectPath: normalizePath(snapshot.projectPath),
    title: snapshot.title.toLowerCase()
  };
  return crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

export function persistNovelPipelineSettlement(pipeline = {}, result = {}, options = {}) {
  const requestedProjectRoot = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  if (!requestedProjectRoot) {
    return { written: false, filePath: '', warning: '没有有效的小说项目目录，沉淀产物仅保存在流水线记录中' };
  }
  const projectRoot = normalizeLocalPath(requestedProjectRoot);
  if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    return { written: false, filePath: '', warning: '没有有效的小说项目目录，沉淀产物仅保存在流水线记录中' };
  }
  assertCurrentPipelineProjectIdentity(pipeline, requestedProjectRoot);
  const output = String(result.output || '').trim();
  if (!output) return { written: false, filePath: '', warning: '沉淀产物为空，未写入项目记忆' };
  const memoryDir = path.join(projectRoot, '.writing-studio', 'memory');
  const chapterLabel = pipelineChapterLabel(pipeline);
  const pipelineId = safePipelineId(pipeline.id);
  const filePath = path.join(memoryDir, `第${chapterLabel}章-沉淀-${pipelineId}.md`);
  const createdAt = options.now || new Date().toISOString();
  const markdown = `# 第${chapterLabel}章沉淀\n\n- 流水线：${pipelineId}\n- 生成时间：${createdAt}\n\n${output}\n`;
  assertSafeContainedPath(projectRoot, filePath, '项目记忆写入路径');
  fs.mkdirSync(memoryDir, { recursive: true });
  assertSafeContainedPath(projectRoot, filePath, '项目记忆写入路径');
  try {
    fs.writeFileSync(filePath, markdown, { encoding: 'utf8', flag: 'wx' });
    return { written: true, filePath, warning: '' };
  } catch (error) {
    if (error?.code === 'EEXIST') return { written: false, filePath, warning: '沉淀文件已存在，未覆盖原文件' };
    throw error;
  }
}

const PERSISTED_STAGE_ARTIFACTS = Object.freeze({
  init: Object.freeze({ directory: '立项', label: '立项' }),
  architecture: Object.freeze({ directory: '大纲', label: '架构' }),
  outline: Object.freeze({ directory: '规格', label: '章纲' }),
  review: Object.freeze({ directory: '评审', label: '审查' })
});

const LEGACY_WORKFLOW_ARTIFACT_FILES = Object.freeze({
  'long-novel-writer': Object.freeze({
    init: Object.freeze({ directory: '立项', label: '作品初始化' }),
    architecture: Object.freeze({ directory: '大纲', label: '百万字架构' }),
    chapter: Object.freeze({ directory: '.writing-studio/legacy-workflows/chapters', label: '章节生成记录' }),
    maintenance: Object.freeze({ directory: '.writing-studio/memory', label: '定稿记忆更新' })
  }),
  'long-novel-generator': Object.freeze({
    idea: Object.freeze({ directory: '立项', label: '创意发酵' }),
    setup: Object.freeze({ directory: '设定', label: '世界观角色' }),
    planning: Object.freeze({ directory: '大纲', label: '3-5章蓝图' }),
    chapter: Object.freeze({ directory: '.writing-studio/legacy-workflows/chapters', label: '章节生成记录' }),
    maintenance: Object.freeze({ directory: '.writing-studio/memory', label: '状态更新' })
  })
});

function legacyWorkflowProjectRoot(projectPath = '') {
  const projectRoot = path.resolve(String(projectPath || '').trim());
  if (!String(projectPath || '').trim() || !fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    throw new Error('旧引擎阶段产物必须绑定有效的小说项目目录');
  }
  return projectRoot;
}

function legacyWorkflowProjectOwner(projectPath = '', expectedOwner = {}) {
  const projectRoot = legacyWorkflowProjectRoot(projectPath);
  const requestedProjectId = String(expectedOwner?.projectId || '').trim();
  if (requestedProjectId) {
    return assertNovelProjectOwner(projectRoot, {
      projectId: requestedProjectId,
      projectIdentity: String(expectedOwner?.projectIdentity || '').trim()
    });
  }
  const ownerFile = path.join(projectRoot, '.writing-studio', 'project.json');
  if (fs.existsSync(ownerFile)) return ensureNovelProjectOwner(projectRoot);
  return {
    projectPath: projectRoot,
    projectId: '',
    projectIdentity: canonicalProjectPathIdentity(projectRoot)
  };
}

function legacyWorkflowDefinition(workflowKey = '') {
  const definition = LEGACY_WORKFLOW_ARTIFACT_FILES[workflowKey];
  if (!definition) throw new Error('不支持的旧小说引擎');
  return definition;
}

function sanitizeLegacyWorkflowArtifacts(workflowKey = '', artifacts = {}) {
  const definition = legacyWorkflowDefinition(workflowKey);
  const sanitized = {};
  for (const stageKey of Object.keys(definition)) {
    const source = artifacts?.[stageKey];
    const content = String(source?.content || '').trim();
    if (!content) continue;
    const chapterNumber = String(source.chapterNumber || '').trim();
    sanitized[stageKey] = {
      content,
      summary: String(source.summary || ''),
      createdAt: String(source.createdAt || ''),
      targetLength: String(source.targetLength || ''),
      chapterGoal: String(source.chapterGoal || ''),
      taskType: String(source.taskType || '')
    };
    if (chapterNumber) sanitized[stageKey].chapterNumber = chapterNumber;
  }
  return sanitized;
}

function legacyWorkflowStatePath(projectRoot, workflowKey) {
  return path.join(projectRoot, '.writing-studio', 'legacy-workflows', `${workflowKey}.json`);
}

export function readLegacyWorkflowArtifacts(projectPath = '', workflowKey = '', expectedOwner = {}) {
  const owner = legacyWorkflowProjectOwner(projectPath, expectedOwner);
  const projectRoot = owner.projectPath;
  const filePath = legacyWorkflowStatePath(projectRoot, workflowKey);
  legacyWorkflowDefinition(workflowKey);
  if (!fs.existsSync(filePath)) return {};
  assertSafeContainedPath(projectRoot, filePath, '旧引擎状态读取路径');
  try {
    const record = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (record?.workflowKey !== workflowKey) return {};
    if (owner.projectId && (
      String(record?.projectId || '').trim().toLowerCase() !== owner.projectId
      || normalizeProjectPathIdentity(record?.projectIdentity || '') !== normalizeProjectPathIdentity(owner.projectIdentity)
    )) return {};
    return sanitizeLegacyWorkflowArtifacts(workflowKey, record.artifacts || {});
  } catch {
    return {};
  }
}

export function persistLegacyWorkflowArtifacts(projectPath = '', workflowKey = '', artifacts = {}, expectedOwner = {}) {
  const owner = legacyWorkflowProjectOwner(projectPath, expectedOwner);
  const projectRoot = owner.projectPath;
  const definition = legacyWorkflowDefinition(workflowKey);
  const mergedArtifacts = {
    ...readLegacyWorkflowArtifacts(projectRoot, workflowKey, owner),
    ...sanitizeLegacyWorkflowArtifacts(workflowKey, artifacts)
  };
  const filePath = legacyWorkflowStatePath(projectRoot, workflowKey);
  const artifactWrites = Object.entries(mergedArtifacts).flatMap(([stageKey, artifact]) => {
    const target = definition[stageKey];
    if (!target) return [];
    const directory = path.join(projectRoot, ...target.directory.split('/'));
    const chapterLabel = stageKey === 'chapter' ? formatChapterNumberLabel(artifact.chapterNumber, '') : '';
    // The chapter-stage record rotates every chapter; without a chapter tag each
    // new chapter would overwrite the previous generation record.
    const chapterTag = chapterLabel ? `-第${chapterLabel}章` : '';
    return [{
      stageKey,
      artifact,
      directory,
      artifactPath: path.join(directory, `${workflowKey}-${target.label}${chapterTag}.md`),
      target
    }];
  });
  assertSafeContainedPath(projectRoot, filePath, '旧引擎状态写入路径');
  for (const write of artifactWrites) {
    assertSafeContainedPath(projectRoot, write.artifactPath, '旧引擎产物写入路径');
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (owner.projectId) assertNovelProjectOwner(projectRoot, owner);
  assertSafeContainedPath(projectRoot, filePath, '旧引擎状态写入路径');
  fs.writeFileSync(filePath, JSON.stringify({
    version: 1,
    workflowKey,
    projectId: owner.projectId,
    projectIdentity: owner.projectIdentity,
    updatedAt: new Date().toISOString(),
    artifacts: mergedArtifacts
  }, null, 2), 'utf8');

  const artifactFiles = {};
  for (const { stageKey, artifact, directory, artifactPath, target } of artifactWrites) {
    if (owner.projectId) assertNovelProjectOwner(projectRoot, owner);
    fs.mkdirSync(directory, { recursive: true });
    assertSafeContainedPath(projectRoot, artifactPath, '旧引擎产物写入路径');
    fs.writeFileSync(artifactPath, [
      `# ${target.label}`,
      '',
      `- 引擎：${workflowKey}`,
      `- 阶段：${stageKey}`,
      `- 生成时间：${artifact.createdAt || new Date().toISOString()}`,
      '',
      artifact.content,
      ''
    ].join('\n'), 'utf8');
    artifactFiles[stageKey] = artifactPath;
  }

  return { written: true, filePath, artifactFiles, artifacts: mergedArtifacts };
}

function pipelineChapterLabel(pipeline = {}) {
  const rawChapter = String(pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || '1');
  return formatChapterNumberLabel(rawChapter, rawChapter.replace(/[^\p{L}\p{N}._-]/gu, '_'));
}

function persistStageArtifact(pipeline = {}, stage = '', output = '', options = {}) {
  const artifact = PERSISTED_STAGE_ARTIFACTS[stage];
  if (!artifact) return null;
  const requestedProjectRoot = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  if (!requestedProjectRoot) {
    return { written: false, filePath: '', warning: '没有有效的小说项目目录，阶段产物仅保存在流水线记录中' };
  }
  const projectRoot = normalizeLocalPath(requestedProjectRoot);
  if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    return { written: false, filePath: '', warning: '没有有效的小说项目目录，阶段产物仅保存在流水线记录中' };
  }
  const content = String(output || '').trim();
  if (!content) return { written: false, filePath: '', warning: '阶段产物为空，未写入项目目录' };
  const chapterLabel = pipelineChapterLabel(pipeline);
  const pipelineId = safePipelineId(pipeline.id);
  const directory = path.join(projectRoot, artifact.directory);
  const filePath = path.join(directory, `第${chapterLabel}章-${artifact.label}-${pipelineId}.md`);
  const createdAt = options.now || new Date().toISOString();
  const markdown = `# 第${chapterLabel}章${artifact.label}\n\n- 流水线：${pipelineId}\n- 生成时间：${createdAt}\n\n${content}\n`;
  assertSafeContainedPath(projectRoot, filePath, '流水线阶段产物路径');
  fs.mkdirSync(directory, { recursive: true });
  assertSafeContainedPath(projectRoot, filePath, '流水线阶段产物路径');
  try {
    fs.writeFileSync(filePath, markdown, { encoding: 'utf8', flag: 'wx' });
    return { written: true, filePath, warning: '' };
  } catch (error) {
    if (error?.code === 'EEXIST') return { written: false, filePath, warning: '阶段产物已存在，未覆盖原文件' };
    throw error;
  }
}

export function validateNovelPipelineChapterSaveRoot(pipeline = {}, options = {}) {
  if (pipeline.inputSnapshot?.autoSaveChapter !== true && pipeline.serialBatch?.autoSave !== true) return '';
  return resolveChapterSaveDirectory(options.defaultChapterDir || '', {
    projectPath: pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '',
    projectId: pipeline.projectId || pipeline.inputSnapshot?.projectId || '',
    saveRootDir: pipeline.chapterSaveRoot || pipeline.inputSnapshot?.chapterSaveRoot || pipeline.projectPath || '',
    genre: 'novel', title: `第${pipelineChapterLabel(pipeline)}章`
  });
}

export const DEFAULT_NOVEL_STAGE_MAX_ATTEMPTS = 2;
export const MIN_NOVEL_STAGE_MAX_ATTEMPTS = 1;
export const MAX_NOVEL_STAGE_MAX_ATTEMPTS = 5;

export function normalizeNovelStageMaxAttempts(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return DEFAULT_NOVEL_STAGE_MAX_ATTEMPTS;
  return Math.max(MIN_NOVEL_STAGE_MAX_ATTEMPTS, Math.min(MAX_NOVEL_STAGE_MAX_ATTEMPTS, parsed));
}

export function effectiveNovelPipelineStageMaxAttempts(pipeline = {}) {
  return normalizeNovelStageMaxAttempts(pipeline?.stageMaxAttempts ?? DEFAULT_NOVEL_STAGE_MAX_ATTEMPTS);
}

export function updateNovelPipelineStageMaxAttempts(pipeline = {}, maxAttempts = DEFAULT_NOVEL_STAGE_MAX_ATTEMPTS) {
  if (['running', 'completed'].includes(pipeline.status)) throw new Error('执行中或已完成的流水线不能修改自动重试次数');
  const projectPath = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  if (projectPath) assertCurrentPipelineProjectIdentity(pipeline, projectPath);
  const next = clone(pipeline);
  // Stage retry count is an operational override; creative inputs and provenance stay intact.
  next.stageMaxAttempts = normalizeNovelStageMaxAttempts(maxAttempts);
  next.updatedAt = nowIso();
  return next;
}

export function effectiveNovelPipelineRhythmProfile(pipeline = {}) {
  return normalizeNovelRhythmProfile(pipeline?.rhythmProfile || pipeline?.inputSnapshot?.rhythmProfile);
}

export function updateNovelPipelineRhythmProfile(pipeline = {}, rhythmProfile = '') {
  if (['running', 'completed'].includes(pipeline.status)) throw new Error('执行中或已完成的流水线不能修改叙述节奏');
  const projectPath = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  if (projectPath) assertCurrentPipelineProjectIdentity(pipeline, projectPath);
  const next = clone(pipeline);
  // Rhythm profile override is an operational adjustment; creative inputs and provenance stay intact.
  next.rhythmProfile = normalizeNovelRhythmProfile(rhythmProfile);
  next.updatedAt = nowIso();
  return next;
}

export function updateNovelPipelineRevisionOutput(pipeline = {}, rawOutput = '', options = {}) {
  if (['running', 'completed'].includes(pipeline.status) || pipeline.stages?.settle?.status === 'completed') {
    throw Object.assign(new Error('执行中或已完成沉淀的流水线不能微调返修正文'), {
      statusCode: 409,
      code: 'NOVEL_PIPELINE_BUSY'
    });
  }
  if (!hasCurrentNovelPipelineStageArtifactProvenance(pipeline, 'revision')) {
    throw Object.assign(new Error('返修产物来源已过期或尚未生成，无法微调返修正文'), {
      statusCode: 409,
      code: 'NOVEL_REVISION_PROVENANCE_STALE'
    });
  }
  if (pipeline.stages?.revision?.persistencePending) {
    throw Object.assign(new Error('返修正文尚未保存，请先重试保存后再编辑'), {
      statusCode: 409,
      code: 'NOVEL_REVISION_PERSISTENCE_PENDING'
    });
  }
  const projectPath = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  if (projectPath) assertCurrentPipelineProjectIdentity(pipeline, projectPath);
  const output = String(rawOutput ?? '').replace(/\r\n?/g, '\n').trim();
  if (!output) {
    throw Object.assign(new Error('微调后的返修正文不能为空'), { statusCode: 400 });
  }
  if ([...output].length > 200_000) {
    throw Object.assign(new Error('微调后的返修正文超过 200,000 字上限'), { statusCode: 400 });
  }
  const previousOutput = String(pipeline.stages?.revision?.output || '');
  const changed = output !== previousOutput;
  const next = clone(pipeline);
  const editedAt = nowIso();
  next.stages.revision.output = output;
  next.stages.revision.manualEdit = {
    editedAt,
    previousCharacters: [...previousOutput].length,
    characters: [...output].length,
    editCount: Number(pipeline.stages?.revision?.manualEdit?.editCount || 0) + (changed ? 1 : 0),
    note: String(options.note || '').trim().slice(0, 200)
  };
  if (changed) {
    next.stages.revision.chapterSave = null;
    next.stages.revision.chapterSaves = [];
    delete next.stages.revision.manualAdoption;
    const previousAssessment = pipeline.stages?.revision?.publicationAssessment;
    const previousQuality = revisionQualityBlockingIssues(previousAssessment);
    const otherBlocks = (pipeline.blockingIssues || []).filter(message => !previousQuality.includes(message));
    const editedAssessment = {
      ...unassessedNovelPublicationAssessment(),
      retryable: true,
      reasonCodes: ['manual_edit_unverified'],
      revisionPasses: Math.max(1, Number(previousAssessment?.revisionPasses || 1)),
      issues: clone(Array.isArray(previousAssessment?.issues) ? previousAssessment.issues : []),
      length: novelTargetStatus(output, pipeline.targetLength || pipeline.inputSnapshot?.targetLength),
      verification: {
        valid: false,
        attempts: 0,
        summary: '正文已人工微调，请点击「重新语义复审」核验修改效果，或点击「人工采纳并继续沉淀」。',
        nextActions: ['点击「重新语义复审」验证人工修改', '或点击「人工采纳并继续沉淀」直接执行第 7 步沉淀']
      }
    };
    next.stages.revision.publicationAssessment = editedAssessment;
    const blocks = [...otherBlocks, ...revisionQualityBlockingIssues(editedAssessment)];
    next.stages.revision.status = 'blocked';
    next.blocked = true;
    next.blockingIssues = blocks;
    next.currentStage = pipeline.status === 'stopped' ? '' : 'revision';
    next.nextStage = 'revision';
    next.status = pipeline.status === 'stopped' ? 'stopped' : 'blocked';
  }
  next.updatedAt = editedAt;
  return next;
}

export function adoptNovelPipelineRevision(pipeline = {}, options = {}) {
  if (['running', 'completed'].includes(pipeline.status) || pipeline.stages?.settle?.status === 'completed') {
    throw Object.assign(new Error('执行中或已完成沉淀的流水线不能重复采纳'), {
      statusCode: 409,
      code: 'NOVEL_PIPELINE_BUSY'
    });
  }
  if (!hasCurrentNovelPipelineStageArtifactProvenance(pipeline, 'revision')) {
    throw Object.assign(new Error('返修产物来源已过期或尚未生成，无法采纳'), {
      statusCode: 409,
      code: 'NOVEL_REVISION_PROVENANCE_STALE'
    });
  }
  if (pipeline.stages?.revision?.persistencePending) {
    throw Object.assign(new Error('返修正文尚未保存，请先重试保存后再采纳'), {
      statusCode: 409,
      code: 'NOVEL_REVISION_PERSISTENCE_PENDING'
    });
  }
  const projectPath = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  if (projectPath) assertCurrentPipelineProjectIdentity(pipeline, projectPath);
  const artifacts = eligiblePredecessorArtifacts(pipeline, 'revision');
  assertCompletePredecessorArtifactChain('revision', artifacts);

  let working = pipeline;
  if (typeof options.output === 'string') {
    const normalizedIncoming = options.output.replace(/\r\n?/g, '\n').trim();
    if (!normalizedIncoming) {
      throw Object.assign(new Error('采纳的返修正文不能为空'), { statusCode: 400 });
    }
    if (normalizedIncoming !== String(pipeline.stages?.revision?.output || '')) {
      working = updateNovelPipelineRevisionOutput(pipeline, normalizedIncoming, { note: options.reason });
    }
  }
  const revisionOutput = String(working.stages?.revision?.output || '').trim();
  if (!revisionOutput) {
    throw Object.assign(new Error('当前流水线没有可采纳的返修正文'), { statusCode: 400 });
  }

  const next = clone(working);
  const adoptedAt = nowIso();
  const reason = String(options.reason || '作者人工确认采纳当前返修稿并继续沉淀').trim().slice(0, 200);
  const overriddenBlockingIssues = [...(working.blockingIssues || [])];
  const baseAssessment = next.stages.revision.publicationAssessment && typeof next.stages.revision.publicationAssessment === 'object'
    ? clone(next.stages.revision.publicationAssessment)
    : unassessedNovelPublicationAssessment();
  baseAssessment.manualOverride = {
    adopted: true,
    adoptedAt,
    reason,
    overriddenBlockingIssues
  };
  next.stages.revision.publicationAssessment = baseAssessment;
  next.stages.revision.manualAdoption = {
    adoptedAt,
    reason,
    overriddenBlockingIssues,
    assessmentStatusAtAdoption: String(baseAssessment.status || 'unassessed')
  };
  next.stages.revision.status = 'completed';
  next.stages.revision.error = '';
  next.stages.revision.errorCode = '';
  next.blocked = false;
  next.blockingIssues = [];
  next.currentStage = '';
  next.nextStage = 'settle';
  next.status = 'pending';
  next.stopRequested = false;
  next.updatedAt = adoptedAt;

  const autoSave = next.inputSnapshot?.autoSaveChapter === true || next.serialBatch?.autoSave === true;
  const existingSavePath = String(next.stages.revision.chapterSave?.filePath || '').trim();
  const alreadySavedSameProse = Boolean(existingSavePath)
    && fs.existsSync(existingSavePath)
    && fs.readFileSync(existingSavePath, 'utf8') === revisionOutput;
  if (autoSave && !alreadySavedSameProse && options.persistChapter !== false) {
    const chapterSave = saveChapterDraft(options.defaultChapterDir || '', {
      title: `第${pipelineChapterLabel(next)}章`,
      chapterNumber: next.chapterNumber || next.inputSnapshot?.chapterNumber || '',
      genre: 'novel',
      saveRootDir: next.chapterSaveRoot || next.inputSnapshot?.chapterSaveRoot || next.projectPath || next.inputSnapshot?.projectPath || '',
      projectPath: next.projectPath || next.inputSnapshot?.projectPath || '',
      projectId: next.projectId || next.inputSnapshot?.projectId || '',
      sourceProjectId: next.projectId || next.inputSnapshot?.projectId || '',
      content: revisionOutput,
      publicationAssessment: next.stages.revision.publicationAssessment
    });
    next.stages.revision.chapterSave = chapterSave;
    next.stages.revision.chapterSaves = [
      ...(next.stages.revision.chapterSaves || []),
      chapterSave
    ];
  }
  return next;
}

export function updateNovelPipelineChapterSaveRoot(pipeline = {}, root = '', options = {}) {
  if (['running', 'completed'].includes(pipeline.status)) throw new Error('执行中或已完成的流水线不能修改保存目录');
  assertCurrentPipelineProjectIdentity(pipeline, pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '');
  const value = String(root || '').trim();
  if (value.length > 4096) throw new Error('章节保存目录过长');
  const next = clone(pipeline);
  // Saving is an operational override; creative inputs and their provenance stay intact.
  next.chapterSaveRoot = value || next.projectPath || next.inputSnapshot?.projectPath || '';
  validateNovelPipelineChapterSaveRoot({ ...next, inputSnapshot: { ...next.inputSnapshot, autoSaveChapter: true } }, options);
  next.updatedAt = nowIso();
  return next;
}

export function retainNovelPipelineStageResult(pipeline = {}, stage = '', result = {}) {
  if (pipeline.status !== 'running' || pipeline.currentStage !== stage) throw new Error('只能保留当前执行阶段的生成结果');
  const artifactProvenance = currentStageArtifactProvenance(pipeline, stage);
  if (!artifactProvenance) throw new Error('流水线产物来源失效，拒绝保留待保存结果');
  const next = clone(pipeline);
  next.stages[stage] = { ...next.stages[stage], ...clone(result), artifactProvenance,
    persistencePending: true, status: 'running', createdAt: nowIso() };
  next.updatedAt = nowIso();
  return next;
}

export function pendingNovelPipelineStageResult(pipeline = {}, stage = '') {
  const state = pipeline.stages?.[stage];
  if (!state?.persistencePending) return null;
  if (!hasCurrentNovelPipelineStageArtifactProvenance(pipeline, stage)) {
    throw Object.assign(new Error('待保存产物来源失效，拒绝复用'), { code: 'NOVEL_PIPELINE_ARTIFACT_INVALID' });
  }
  const result = clone(state);
  for (const key of ['status', 'attempts', 'error', 'errorCode', 'createdAt', 'confirmedAt', 'artifactProvenance',
    'persistencePending', 'chapterSave', 'chapterSaves', 'artifactPersistence', 'settlement']) delete result[key];
  return result;
}

export function persistNovelPipelineStageOutput(pipeline = {}, stage = '', result = {}, options = {}) {
  const currentProjectPath = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  if (currentProjectPath) assertCurrentPipelineProjectIdentity(pipeline, currentProjectPath);
  const persisted = { ...result };
  const artifactPersistence = persistStageArtifact(pipeline, stage, result.output, options);
  if (artifactPersistence) persisted.artifactPersistence = artifactPersistence;
  if (stage === 'revision' && !result.publicationAssessment) {
    persisted.publicationAssessment = unassessedNovelPublicationAssessment();
  }
  const hasBlockingIssues = Array.isArray(result.blockingIssues)
    && result.blockingIssues.some(issue => String(issue || '').trim());
  if (stage === 'revision'
    && !hasBlockingIssues
    && (pipeline.inputSnapshot?.autoSaveChapter === true || pipeline.serialBatch?.autoSave === true)) {
    persisted.chapterSave = saveChapterDraft(options.defaultChapterDir || '', {
      title: `第${pipelineChapterLabel(pipeline)}章`,
      chapterNumber: pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || '',
      genre: 'novel',
      saveRootDir: pipeline.chapterSaveRoot || pipeline.inputSnapshot?.chapterSaveRoot || pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '',
      projectPath: pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '',
      projectId: pipeline.projectId || pipeline.inputSnapshot?.projectId || '',
      sourceProjectId: pipeline.projectId || pipeline.inputSnapshot?.projectId || '',
      content: result.output || '',
      publicationAssessment: persisted.publicationAssessment
    });
  }
  if (stage === 'settle') persisted.settlement = persistNovelPipelineSettlement(pipeline, result, options);
  return persisted;
}

function countProjectMemoryEntries(directory) {
  let files = 0;
  let directories = 0;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      directories += 1;
      const nested = countProjectMemoryEntries(entryPath);
      files += nested.files;
      directories += nested.directories;
    } else {
      files += 1;
    }
  }
  return { files, directories };
}

export async function backfillProjectChapterMemories(projectPath = '', options = {}) {
  const root = normalizeLocalPath(projectPath || '');
  if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`项目目录不存在：${root || projectPath}`);
  }
  if (typeof options.modelCall !== 'function') {
    throw new Error('缺少沉淀回填模型调用器');
  }
  const projectId = String(options.projectId || '').trim().toLowerCase();
  const projectIdentity = String(options.projectIdentity || '').trim()
    || (projectId ? `${canonicalProjectPathIdentity(root)}#${projectId}` : '');
  if (projectId) assertNovelProjectContentOwner(root, { projectId, projectIdentity });

  const initialCoverage = inspectProjectChapterMemoryCoverage(root, { projectId, projectIdentity });
  const requestedSet = Array.isArray(options.chapters) && options.chapters.length
    ? new Set(options.chapters.map(value => Number.parseInt(value, 10)).filter(n => Number.isInteger(n) && n > 0))
    : null;
  const maxChapters = Math.max(1, Math.min(20, Number.parseInt(options.maxChapters ?? '10', 10) || 10));
  const targets = initialCoverage.missingChapters
    .filter(item => !requestedSet || requestedSet.has(item.chapter))
    .slice(0, maxChapters);

  const memoryDir = path.join(root, '.writing-studio', 'memory');
  const studioDir = path.join(root, '.writing-studio');
  assertSafeContainedPath(root, studioDir, '项目记忆容器路径');
  assertSafeContainedPath(root, memoryDir, '项目记忆目录路径');
  if (fs.existsSync(memoryDir)) {
    const stat = fs.lstatSync(memoryDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error('项目历史记忆目录不是安全的本地目录');
    }
  }

  const requiredSkills = STAGE_SKILLS.settle;
  const skillBundle = loadSelectedWritingSkillInstructions(requiredSkills, options.discoveredSkills || [], {
    allowedNames: requiredSkills
  });
  const apiBundle = loadNovelApiSkillAdapters(requiredSkills, {
    adapterDir: options.apiSkillAdapterDir
  });

  const backfilled = [];
  const failed = [];
  for (const item of targets) {
    try {
      if (projectId) assertNovelProjectContentOwner(root, { projectId, projectIdentity });
      assertSafeContainedPath(root, item.filePath, '历史章节读取路径');
      const prose = fs.readFileSync(item.filePath, 'utf8').replace(/\r\n?/g, '\n').trim();
      if (!prose) {
        failed.push({ chapter: item.chapter, title: item.title, relativePath: item.relativePath, error: '章节正文为空' });
        continue;
      }
      const chapterLabel = formatChapterNumberLabel(item.chapter, String(item.chapter));
      const now = options.now || nowIso();
      const backfillId = `pipeline-backfill-ch${chapterLabel}-${now.replace(/[:.]/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
      const syntheticPipeline = {
        id: backfillId,
        projectPath: root,
        projectId,
        projectIdentity,
        chapterNumber: String(item.chapter),
        inputSnapshot: {
          projectPath: root,
          projectId,
          projectIdentity,
          chapterNumber: String(item.chapter)
        }
      };

      const retrieved = retrieveNovelProjectMemories(root, {
        projectId,
        projectIdentity,
        chapter: item.chapter,
        query: prose.slice(0, 1200)
      });
      const identityHints = retrieved.characterState?.identityHints || [];
      const identityBlock = identityHints.length
        ? `\n# 仅供复用的历史名称\n以下仅用于保持同一人物的事实名一致，可通过 previousKey 引用；不包含有效知情状态。本章状态仍须有最终正文证据。\n${identityHints.map(hint => JSON.stringify(hint)).join('\n')}`
        : '';
      const alignmentBlock = retrieved.characterState?.promptBlock
        ? `# 沉淀名称对齐参照 v2\n仅用于沿用历史名称、识别本章变化；本章所有 evidence 仍必须引用本章最终正文，不得抄录历史事实。\n${retrieved.characterState.promptBlock}${identityBlock}`
        : identityBlock;

      const prompt = [
        '你正在执行长篇小说历史章节记忆回填（沉淀阶段）。',
        `当前回填章节：第${chapterLabel}章（${item.title || `第${chapterLabel}章`}）`,
        '',
        '# API 阶段协议',
        API_STAGE_PROTOCOLS.settle,
        '',
        '# 输出契约',
        stageOutputContract('settle', syntheticPipeline),
        skillBundle?.instructions ? `\n# 阶段技能规则\n${skillBundle.instructions}` : '',
        apiBundle?.instructions ? `\n# API-safe 技能适配\n${apiBundle.instructions}` : '',
        alignmentBlock ? `\n${alignmentBlock}` : '',
        '',
        `# 第${chapterLabel}章最终正文（所有 evidence 必须逐字引自以下正文）`,
        prose
      ].filter(Boolean).join('\n');

      const priorStates = [...(retrieved.characterState?.records || []), ...identityHints];
      const priorLedger = retrieved.characterState?.ledger;
      const built = { prompt, artifacts: [{ stage: 'revision', label: '返修', output: prose }], memoryContext: retrieved };

      let rawOutput = String(await options.modelCall(prompt, { chapter: item.chapter }) || '').trim();
      let validation = validateNovelPipelineStageOutput('settle', rawOutput, syntheticPipeline, built.artifacts, priorStates, priorLedger);
      if (!validation.valid) {
        const repairPrompt = buildStageOutputCorrectionPrompt(built, 'settle', rawOutput, validation);
        rawOutput = String(await options.modelCall(repairPrompt, { chapter: item.chapter, retry: true }) || '').trim();
        validation = validateNovelPipelineStageOutput('settle', rawOutput, syntheticPipeline, built.artifacts, priorStates, priorLedger);
      }
      if (!validation.valid) {
        failed.push({
          chapter: item.chapter,
          title: item.title,
          relativePath: item.relativePath,
          error: `沉淀格式或证据校验未通过：${validation.problems.slice(0, 3).join('；')}`
        });
        continue;
      }

      const finalOutput = validation.normalizedOutput || rawOutput;
      const settlement = persistNovelPipelineSettlement(syntheticPipeline, { output: finalOutput }, { now });
      if (!settlement.written) {
        failed.push({
          chapter: item.chapter,
          title: item.title,
          relativePath: item.relativePath,
          error: settlement.warning || '沉淀文件写入失败'
        });
        continue;
      }
      const parsed = JSON.parse(finalOutput);
      backfilled.push({
        chapter: item.chapter,
        title: item.title,
        relativePath: item.relativePath,
        memoryPath: settlement.filePath,
        summary: String(parsed.summary || '').trim(),
        factCount: Array.isArray(parsed.facts) ? parsed.facts.length : 0,
        characterStateCount: Array.isArray(parsed.characterStates) ? parsed.characterStates.length : 0
      });
    } catch (error) {
      failed.push({
        chapter: item.chapter,
        title: item.title,
        relativePath: item.relativePath,
        error: error?.message || String(error)
      });
    }
  }

  const coverageAfter = inspectProjectChapterMemoryCoverage(root, { projectId, projectIdentity });
  return {
    projectPath: root,
    attemptedCount: targets.length,
    backfilled,
    failed,
    remainingMissingCount: coverageAfter.missingCount,
    coverageAfter
  };
}

export function clearProjectMemory(projectPath = '') {
  const root = normalizeLocalPath(projectPath);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`项目目录不存在：${root}`);
  }

  const studioDirectory = path.join(root, '.writing-studio');
  const memoryDirectory = path.join(studioDirectory, 'memory');
  assertSafeContainedPath(root, studioDirectory, '项目记忆容器路径');
  assertSafeContainedPath(root, memoryDirectory, '项目记忆目录路径');
  const relativeMemoryPath = path.relative(root, memoryDirectory);
  if (!relativeMemoryPath || relativeMemoryPath.startsWith(`..${path.sep}`) || path.isAbsolute(relativeMemoryPath)) {
    throw new Error('项目记忆路径无效');
  }
  if (fs.existsSync(studioDirectory)) {
    const studioStat = fs.lstatSync(studioDirectory);
    if (studioStat.isSymbolicLink() || !studioStat.isDirectory()) {
      throw new Error('项目记忆容器不是安全的本地目录');
    }
  }
  if (!fs.existsSync(memoryDirectory)) {
    return {
      projectPath: root,
      memoryPath: memoryDirectory,
      cleared: false,
      removedFiles: 0,
      removedDirectories: 0,
      warning: '没有项目历史记忆'
    };
  }

  const memoryStat = fs.lstatSync(memoryDirectory);
  if (memoryStat.isSymbolicLink() || !memoryStat.isDirectory()) {
    throw new Error('项目历史记忆目录不是安全的本地目录');
  }
  assertSafeContainedPath(root, memoryDirectory, '项目记忆目录路径');
  const counts = countProjectMemoryEntries(memoryDirectory);
  fs.rmSync(memoryDirectory, { recursive: true, force: true });
  return {
    projectPath: root,
    memoryPath: memoryDirectory,
    cleared: true,
    removedFiles: counts.files,
    removedDirectories: counts.directories + 1,
    warning: ''
  };
}

export function createNovelPipeline(input = {}, options = {}) {
  const createdAt = options.now || nowIso();
  const id = options.id || `pipeline-${createdAt.replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  const stages = Object.fromEntries(PIPELINE_STAGES.map(stage => [stage, initialStageState()]));
  const inputSnapshot = sanitizePipelineInput(input);
  const projectId = String(inputSnapshot.projectId || '').trim().toLowerCase();
  const canonicalProjectPath = canonicalProjectPathIdentity(inputSnapshot.projectPath);
  const projectIdentity = canonicalProjectPath
    ? `${canonicalProjectPath}${projectId ? `#${projectId}` : ''}`
    : '';
  if (projectIdentity) inputSnapshot.projectIdentity = projectIdentity;
  return {
    id,
    createdAt,
    updatedAt: createdAt,
    projectPath: inputSnapshot.projectPath,
    projectId,
    projectIdentity,
    title: inputSnapshot.title || '未命名小说',
    chapterNumber: inputSnapshot.chapterNumber || '1',
    targetLength: inputSnapshot.targetLength,
    status: 'pending',
    executionMode: pipelineExecutionMode(input.executionMode),
    stageMaxAttempts: normalizeNovelStageMaxAttempts(input.stageMaxAttempts),
    stopRequested: false,
    blocked: false,
    blockingIssues: [],
    currentStage: '',
    nextStage: 'init',
    awaitingConfirmation: '',
    inputFingerprint: novelPipelineInputFingerprint(inputSnapshot),
    inputSnapshot,
    serialBatch: sanitizeSerialBatch(input, { chapterNumber: inputSnapshot.chapterNumber }),
    stages
  };
}

export function updateNovelPipelineSerialBatch(pipeline = {}, serialBatch = {}) {
  const previous = pipeline.serialBatch && typeof pipeline.serialBatch === 'object'
    ? pipeline.serialBatch
    : null;
  const normalized = sanitizeSerialBatch({
    serialBatch: previous ? { ...previous, ...serialBatch } : serialBatch
  }, pipeline);
  if (!normalized) throw new Error('连载批次信息无效');
  if (previous) {
    if (normalized.id !== previous.id) throw new Error('连载批次不一致，拒绝更新进度');
    if (normalized.total !== previous.total) throw new Error('连载批次总章数不能在执行中修改');
    if (normalized.remaining > previous.remaining || normalized.nextChapter < previous.nextChapter) {
      throw new Error('连载进度不能回退');
    }
  }
  const next = clone(pipeline);
  next.serialBatch = normalized;
  next.inputSnapshot = {
    ...(next.inputSnapshot || {}),
    autoSaveChapter: normalized.autoSave
  };
  next.updatedAt = nowIso();
  return next;
}

export function nextExecutableStage(pipeline = {}) {
  if (['completed', 'blocked', 'stopped'].includes(pipeline.status) || pipeline.awaitingConfirmation) return '';
  return pipeline.nextStage || pipeline.currentStage || '';
}

export function startNovelPipelineStage(pipeline = {}) {
  if (pipeline.awaitingConfirmation) {
    throw new Error(`请先确认${STAGE_LABELS[pipeline.awaitingConfirmation] || pipeline.awaitingConfirmation}阶段`);
  }
  if (pipeline.status === 'completed') throw new Error('流水线已经完成');
  if (pipeline.status === 'running') throw new Error('当前阶段正在执行');
  if (pipeline.status === 'failed') throw new Error('当前阶段失败，请使用重试');
  const stage = nextExecutableStage(pipeline);
  if (!PIPELINE_STAGES.includes(stage)) throw new Error('没有可执行的流水线阶段');
  const next = clone(pipeline);
  next.status = 'running';
  next.currentStage = stage;
  next.updatedAt = nowIso();
  next.stages[stage] = {
    ...next.stages[stage],
    status: 'running',
    attempts: Number(next.stages[stage]?.attempts || 0) + 1,
    error: ''
  };
  return next;
}

function revisionQualityBlockingIssues(assessment) {
  const blockingIssues = [];
  const reasons = Array.isArray(assessment?.reasonCodes) ? assessment.reasonCodes : [];
  if (reasons.includes('manual_edit_unverified')) {
    blockingIssues.push('正文已人工微调，尚未重新复审：可点击「重新语义复审」核验，或点击「人工采纳并继续沉淀」。');
    return blockingIssues;
  }
  const verificationFailed = reasons.includes('verification_invalid') || reasons.includes('verification_unavailable');
  if (reasons.includes('scene_verification_invalid')) {
    blockingIssues.push(
      verificationFailed
        ? '语义复审与场景验收未通过格式校验：正文已保留，可先点评分区的「重新语义复审」（不改写正文）或重试返修，暂不进入沉淀或下一章。'
        : '场景验收未完成：正文已保留，请核对场景章纲并重新复审，暂不进入沉淀或下一章。'
    );
  } else if (reasons.includes('scene_coverage_incomplete')) {
    blockingIssues.push('场景尚未全部落实：正文已保留，请补足缺失的选择与结果后重试返修，暂不进入沉淀或下一章。');
  } else if (verificationFailed) {
    blockingIssues.push('语义复审未通过格式校验：正文已保留，可先点评分区的「重新语义复审」（不改写正文）或重试返修，暂不进入沉淀或下一章。');
  }
  if (reasons.includes('rhythm_fragmentation')) {
    blockingIssues.push('叙述节奏未达标：正文已保留，请修复碎句与短段后重试返修，暂不进入沉淀或下一章。');
  }
  {
    const issues = assessment?.issues;
    const critical = (Array.isArray(issues) ? issues : []).filter(issue =>
      issue?.severity === 'major' && issue.status !== 'resolved'
      && ['continuity', 'character', 'causality'].includes(issue.category)
      // When semantic verification itself failed JSON validation, only freshly confirmed reader findings
      // belong to this prose; carried V/R items were not evaluated yet.
      && (!verificationFailed || (assessment?.readerReview?.valid === true && issue.source === 'reader'))
    );
    if (critical.length) {
      const ids = critical.map(issue => String(issue.id || '未编号问题')).join('、');
      blockingIssues.push(`严重连续性、人物或因果问题尚未解决（${ids}）：正文已保留，请修复后重试返修，暂不进入沉淀或下一章。`);
    }
  }
  return blockingIssues;
}

export function completeNovelPipelineStage(pipeline = {}, stage = '', result = {}) {
  if (pipeline.status !== 'running' || pipeline.currentStage !== stage) {
    throw new Error(`不能完成非执行中的阶段：${stage}`);
  }
  const artifactProvenance = currentStageArtifactProvenance(pipeline, stage);
  if (!artifactProvenance) throw new Error('流水线或项目身份不一致，拒绝登记阶段产物');
  const next = clone(pipeline);
  const completedAt = nowIso();
  const blockingIssues = Array.isArray(result.blockingIssues)
    ? result.blockingIssues.map(item => String(item || '').trim()).filter(Boolean)
    : [];
  if (stage === 'revision') blockingIssues.push(...revisionQualityBlockingIssues(result.publicationAssessment));
  const automatic = next.executionMode === 'automatic';
  const previousRevisionOutput = stage === 'revision'
    && String(pipeline.stages?.revision?.output || '').trim()
    && String(pipeline.stages?.revision?.output || '').trim() !== String(result.output || '').trim()
    ? String(pipeline.stages.revision.output)
    : (stage === 'revision' ? String(pipeline.stages?.revision?.previousOutput || '') : '');
  next.stages[stage] = {
    ...next.stages[stage],
    ...clone(result),
    output: String(result.output || ''),
    ...(previousRevisionOutput ? { previousOutput: previousRevisionOutput } : {}),
    artifactProvenance,
    persistencePending: false,
    status: blockingIssues.length
      ? 'blocked'
      : (CONFIRMATION_STAGES.has(stage) && !automatic ? 'awaiting_confirmation' : 'completed'),
    error: '',
    errorCode: '',
    createdAt: completedAt
  };
  next.currentStage = '';
  next.nextStage = nextStageAfter(stage);
  next.updatedAt = completedAt;
  next.blocked = false;
  next.blockingIssues = [];
  if (blockingIssues.length) {
    next.status = 'blocked';
    next.blocked = true;
    next.blockingIssues = blockingIssues;
    next.currentStage = stage;
    next.nextStage = stage;
  } else if (CONFIRMATION_STAGES.has(stage) && !automatic) {
    next.status = 'awaiting_confirmation';
    next.awaitingConfirmation = stage;
  } else if (stage === 'settle') {
    next.status = 'completed';
    next.nextStage = '';
  } else {
    next.status = 'pending';
  }
  return next;
}

export function confirmNovelPipelineStage(pipeline = {}) {
  const stage = pipeline.awaitingConfirmation;
  if (!stage || pipeline.stages?.[stage]?.status !== 'awaiting_confirmation') {
    throw new Error('当前没有待确认的阶段');
  }
  const next = clone(pipeline);
  next.stages[stage].status = 'confirmed';
  next.stages[stage].confirmedAt = nowIso();
  next.awaitingConfirmation = '';
  next.status = 'pending';
  next.currentStage = '';
  next.nextStage = nextStageAfter(stage);
  next.updatedAt = nowIso();
  return next;
}

export function failNovelPipelineStage(pipeline = {}, stage = '', error = new Error('阶段执行失败')) {
  if (pipeline.currentStage !== stage) throw new Error(`不能标记非当前阶段失败：${stage}`);
  const next = clone(pipeline);
  next.status = 'failed';
  next.currentStage = stage;
  next.nextStage = stage;
  next.awaitingConfirmation = '';
  next.blocked = false;
  next.blockingIssues = [];
  next.updatedAt = nowIso();
  next.stages[stage] = {
    ...next.stages[stage],
    status: 'failed',
    error: error?.message || String(error || '阶段执行失败'),
    errorCode: String(error?.code || '')
  };
  return next.stopRequested ? markNovelPipelineStopped(next) : next;
}

export function retryNovelPipelineStage(pipeline = {}) {
  if (!['failed', 'blocked'].includes(pipeline.status)) throw new Error('只有失败或阻塞阶段可以重试');
  const stage = pipeline.currentStage || pipeline.nextStage;
  if (!PIPELINE_STAGES.includes(stage)) throw new Error('没有可重试的阶段');
  const next = clone(pipeline);
  next.status = 'running';
  next.currentStage = stage;
  next.nextStage = stage;
  next.updatedAt = nowIso();
  next.blocked = false;
  next.blockingIssues = [];
  next.stopRequested = false;
  next.stages[stage] = {
    ...next.stages[stage],
    status: 'running',
    attempts: Number(next.stages[stage]?.attempts || 0) + 1,
    error: ''
  };
  return next;
}

export function markNovelPipelineStopped(pipeline = {}) {
  const next = clone(pipeline);
  next.status = 'stopped';
  next.currentStage = '';
  next.awaitingConfirmation = '';
  next.stopRequested = true;
  next.updatedAt = nowIso();
  return next;
}

export function requestNovelPipelineStop(pipeline = {}) {
  const next = clone(pipeline);
  if (next.status === 'completed') return next;
  next.stopRequested = true;
  next.updatedAt = nowIso();
  return next.status === 'running' ? next : markNovelPipelineStopped(next);
}

export function resumeAutomaticNovelPipeline(pipeline = {}) {
  if (pipeline.executionMode !== 'automatic') throw new Error('只有自动流水线可以自动继续');
  const next = clone(pipeline);
  if (next.status === 'stopped') next.status = 'pending';
  next.stopRequested = false;
  next.updatedAt = nowIso();
  return next;
}

function safePipelineId(id = '') {
  const value = String(id || '');
  if (!/^pipeline-[A-Za-z0-9._-]+$/.test(value)) throw new Error('无效的流水线 ID');
  return value;
}

export class NovelPipelineStore {
  constructor(dir) {
    this.dir = path.resolve(dir);
    fs.mkdirSync(this.dir, { recursive: true });
    assertSafeContainedPath(this.dir, this.dir, '流水线存储目录');
  }

  filePath(id) {
    return path.join(this.dir, `${safePipelineId(id)}.json`);
  }

  write(pipeline) {
    const target = this.filePath(pipeline.id);
    const temporary = `${target}.${process.pid}-${crypto.randomUUID()}.tmp`;
    assertSafeContainedPath(this.dir, target, '流水线记录路径');
    assertSafeContainedPath(this.dir, temporary, '流水线临时记录路径');
    if (fs.existsSync(target)) {
      const existing = JSON.parse(fs.readFileSync(target, 'utf8'));
      const existingProject = storedPipelineProjectIdentity(existing);
      const incomingProject = storedPipelineProjectIdentity(pipeline);
      if ((existingProject || incomingProject) && existingProject !== incomingProject) {
        throw new Error('流水线 ID 已属于另一个项目，拒绝覆盖');
      }
    }
    let renamed = false;
    try {
      fs.writeFileSync(temporary, JSON.stringify(pipeline, null, 2), { flag: 'wx' });
      assertSafeContainedPath(this.dir, temporary, '流水线临时记录路径');
      assertSafeContainedPath(this.dir, target, '流水线记录路径');
      fs.renameSync(temporary, target);
      renamed = true;
    } finally {
      if (!renamed) {
        try { fs.rmSync(temporary, { force: true }); }
        catch {}
      }
    }
    return pipeline;
  }

  read(id) {
    const file = this.filePath(id);
    if (!fs.existsSync(file)) throw new Error('流水线不存在');
    assertSafeContainedPath(this.dir, file, '流水线记录路径');
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }

  list() {
    return fs.readdirSync(this.dir)
      .filter(name => /^pipeline-[A-Za-z0-9._-]+\.json$/.test(name))
      .map(name => {
        try {
          const file = path.join(this.dir, name);
          assertSafeContainedPath(this.dir, file, '流水线记录路径');
          return JSON.parse(fs.readFileSync(file, 'utf8'));
        }
        catch { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }
}

function normalizePath(value = '') {
  return normalizeProjectPathIdentity(value);
}

function storedPipelineProjectIdentity(pipeline = null) {
  const topPath = canonicalProjectPathIdentity(pipeline?.projectPath || '');
  const snapshotPath = canonicalProjectPathIdentity(pipeline?.inputSnapshot?.projectPath || '');
  if (topPath && snapshotPath && topPath !== snapshotPath) return '';
  const topProjectId = String(pipeline?.projectId || '').trim().toLowerCase();
  const snapshotProjectId = String(pipeline?.inputSnapshot?.projectId || '').trim().toLowerCase();
  if (topProjectId && snapshotProjectId && topProjectId !== snapshotProjectId) return '';
  const projectPath = topPath || snapshotPath;
  const projectId = topProjectId || snapshotProjectId;
  const computed = projectPath ? `${projectPath}${projectId ? `#${projectId}` : ''}` : '';
  const storedIdentities = [pipeline?.projectIdentity, pipeline?.inputSnapshot?.projectIdentity]
    .map(normalizePath)
    .filter(Boolean);
  if (storedIdentities.some(identity => identity !== computed)) return '';
  return computed;
}

function assertCurrentPipelineProjectIdentity(pipeline = null, projectPath = '') {
  const projectId = String(pipeline?.projectId || pipeline?.inputSnapshot?.projectId || '').trim();
  if (projectId) {
    // Use the composite content-owner check (project.json + content-owner.json)
    // so that a stale content-owner.json swap during a long async model call is
    // caught at persistence time, not only at ingress.
    assertNovelProjectContentOwner(projectPath, {
      projectId,
      projectIdentity: storedPipelineProjectIdentity(pipeline)
    });
  }
  if (!novelPipelineMatchesProjectPath(pipeline, projectPath, projectId)) {
    throw new Error('流水线项目身份已变化，拒绝继续读写项目数据');
  }
}

export function novelPipelineMatchesProjectPath(pipeline = null, projectPath = '', projectId = '') {
  const expectedProjectId = String(projectId || '').trim().toLowerCase();
  const canonicalPath = canonicalProjectPathIdentity(projectPath);
  const expected = canonicalPath
    ? `${canonicalPath}${expectedProjectId ? `#${expectedProjectId}` : ''}`
    : '';
  const actual = storedPipelineProjectIdentity(pipeline);
  if (expectedProjectId) {
    const topProjectId = String(pipeline?.projectId || '').trim().toLowerCase();
    const snapshotProjectId = String(pipeline?.inputSnapshot?.projectId || '').trim().toLowerCase();
    if (topProjectId !== expectedProjectId || snapshotProjectId !== expectedProjectId) return false;
  }
  return Boolean(expected && actual && expected === actual);
}

export function findActiveNovelPipeline(pipelines = [], input = {}) {
  const inputFingerprint = novelPipelineInputFingerprint(input);
  const requestedMode = pipelineExecutionMode(input.executionMode);
  const requestedBatchId = String(input.serialBatch?.id || '').trim();
  return (pipelines || []).find(pipeline =>
    pipeline.status !== 'completed'
    && !hasNonRecoverablePipelineFailure(pipeline)
    && pipelineExecutionMode(pipeline.executionMode) === requestedMode
    && String(pipeline.serialBatch?.id || '').trim() === requestedBatchId
    && (!String(input.projectPath || '').trim()
      || novelPipelineMatchesProjectPath(pipeline, input.projectPath, input.projectId || ''))
    && (
      pipeline.inputFingerprint === inputFingerprint
      || novelPipelineInputFingerprint(pipeline.inputSnapshot || pipeline) === inputFingerprint
    )
  ) || null;
}

export function findRecoverableNovelPipelines(pipelines = [], options = {}) {
  const requestedMode = pipelineExecutionMode(options.executionMode || 'automatic');
  const requestedProjectPath = String(options.projectPath || '').trim();
  const requestedProjectId = String(options.projectId || '').trim();
  const matchingPipelines = (pipelines || [])
    .filter(pipeline => !hasNonRecoverablePipelineFailure(pipeline))
    .filter(pipeline => pipelineExecutionMode(pipeline.executionMode) === requestedMode)
    .filter(pipeline => !requestedProjectPath
      || novelPipelineMatchesProjectPath(pipeline, requestedProjectPath, requestedProjectId));
  const latestCompletedSerialByProject = new Map();
  for (const pipeline of matchingPipelines) {
    if (pipeline?.status !== 'completed' || !String(pipeline.serialBatch?.id || '').trim()) continue;
    const projectPath = storedPipelineProjectIdentity(pipeline);
    const createdAt = String(pipeline.createdAt || '');
    if (createdAt > (latestCompletedSerialByProject.get(projectPath) || '')) {
      latestCompletedSerialByProject.set(projectPath, createdAt);
    }
  }
  return matchingPipelines
    .filter(pipeline => pipeline?.status !== 'completed')
    .filter(pipeline => String(pipeline.serialBatch?.id || '').trim())
    .filter(pipeline => {
      const projectPath = storedPipelineProjectIdentity(pipeline);
      const completedAt = latestCompletedSerialByProject.get(projectPath) || '';
      return !completedAt || String(pipeline.createdAt || '') > completedAt;
    })
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

export function findLatestCompletedSerialPipeline(pipelines = [], options = {}) {
  const requestedMode = pipelineExecutionMode(options.executionMode || 'automatic');
  const requestedProjectPath = String(options.projectPath || '').trim();
  const requestedProjectId = String(options.projectId || '').trim();
  return (pipelines || [])
    .filter(pipeline => pipeline?.status === 'completed')
    .filter(pipeline => pipelineExecutionMode(pipeline.executionMode) === requestedMode)
    .filter(pipeline => String(pipeline.serialBatch?.id || '').trim())
    .filter(pipeline => !requestedProjectPath
      || novelPipelineMatchesProjectPath(pipeline, requestedProjectPath, requestedProjectId))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null;
}

export function recoverInterruptedNovelPipelines(store) {
  const recovered = [];
  for (const pipeline of store.list()) {
    if (pipeline.status !== 'running' || !pipeline.currentStage) continue;
    const next = failNovelPipelineStage(pipeline, pipeline.currentStage, new Error('服务重启导致阶段执行中断，可重试当前阶段'));
    store.write(next);
    recovered.push(next);
  }
  return recovered;
}
