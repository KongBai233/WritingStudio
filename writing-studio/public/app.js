import {
  advanceSerialChapterContext,
  canContinueSerialExecution,
  compactNovelRunResult,
  createNovelProjectOperation,
  createSerialExecutionState,
  failSerialExecution,
  isSuccessfulNovelResult,
  mountLocalImportContext,
  novelPipelineRefreshDelay,
  novelPipelineMatchesProject,
  novelProjectOperationMatches,
  novelProjectSourceReferenceFromResult,
  normalizeNovelProjectPath,
  prepareSerialResultForSave,
  reconcileSerialExecutionWithPipeline,
  recordSerialStageCompletion,
  recoverSerialExecutionStateFromPipeline,
  restoreSerialExecutionSnapshot,
  resumeSerialExecution,
  selectSerialPipelineForRestore,
  serialExecutionMatchesPipeline,
  serialExecutionPersistenceKey,
  selectLocalImportContent,
  serializeSerialExecution,
  shouldResetNovelProjectSession,
  stopSerialExecution
} from './novel-execution-state.mjs?v=context-isolation-4';
import { parseChapterNumber } from './chapter-number.mjs?v=chapter-number-1';

const $ = (id) => document.getElementById(id);
let allSkills = [];
let historyTasks = [];
let selectedHistoryId = '';
let localImportResult = null;
let lastRunResult = null;
let lastExecutionError = '';
let currentWebnovelProjectInfo = null;
let lastWebnovelQueryResult = null;
let lastWebnovelObsidianPageResult = null;
let lastWebnovelObsidianOverviewResult = null;
let localPathAutoReadTimer = null;
let lastDetectedLocalPath = '';
let lastAutoBridgeProjectRoot = '';
let serialState = { active: false, status: 'idle', total: 0, remaining: 0, nextChapter: 0, engineKey: 'automatic', batchId: '', pipelineId: '', projectPath: '', projectId: '', stageKey: '', context: {}, pendingResult: null, pendingReady: false, error: '' };
let novelProjectSessionEpoch = 0;
let novelStructureGateState = { status: 'unchecked', inspection: null, projectPath: '', projectId: '', chapterNumber: 1, continuation: null };
let modelProfiles = [];
let discoveredModels = [];
let discoveredModelQuery = '';
let selectedProfileId = '';
let currentModelProfileId = '';
let creatingModelProfile = false;
let pendingModelProfileDeleteId = '';
let deletingModelProfileId = '';
let currentNovelPipeline = null;
let realNovelPipelineBusy = false;
let realNovelPipelineRefreshTimer = null;
const novelExecutionEngines = {
  automatic: {
    label: '七阶段创作引擎（API 技能适配）'
  },
  'long-novel-writer': {
    label: 'long-novel-writer'
  },
  'long-novel-generator': {
    label: 'long-novel-generator'
  }
};
let selectedNovelEngine = 'automatic';
let selectedNovelRunMode = 'single';
let novelExecutionRouterBusy = false;
let runControlsLockToken = null;
const novelWorkflowRuntimeState = {};
const novelWorkflowAutoMountPresets = {
  manual: { label: '手动挂载', summary: '只沉淀阶段产物，不自动改表单。' },
  handoff: { label: '自动接力', summary: '按阶段默认策略自动挂载到下一步所需字段。' }
};
const novelWorkflowStageStrategyPresets = {
  default: { label: '默认接力', summary: '使用该阶段推荐的默认接力规则。' },
  source: { label: '前文优先', summary: '优先维护小说前文，并补充章节目标。' },
  brief: { label: 'Brief 优先', summary: '优先维护核心 Brief，并补充章节目标。' },
  off: { label: '本阶段关闭', summary: '跳过该阶段的自动接力，只保留阶段产物。' }
};
const novelWorkflowStrategyTemplatePresets = {
  foundation: {
    label: '从零开书模式',
    summary: '前期更重 Brief，正文阶段再切回前文承接，适合新开长篇。',
    overrides: {
      init: 'brief',
      idea: 'brief',
      architecture: 'brief',
      setup: 'brief',
      planning: 'brief',
      chapter: 'source',
      maintenance: 'brief'
    }
  },
  import: {
    label: '导入旧书模式',
    summary: '更重已有前文，减少 Brief 夺权，适合桥接既有作品。',
    overrides: {
      init: 'source',
      idea: 'source',
      architecture: 'source',
      setup: 'source',
      planning: 'source',
      chapter: 'source',
      maintenance: 'brief'
    }
  },
  sprint: {
    label: '正文冲刺模式',
    summary: '尽量把章节结果持续接到前文，适合连续赶稿。',
    overrides: {
      init: 'brief',
      idea: 'brief',
      architecture: 'brief',
      setup: 'brief',
      planning: 'source',
      chapter: 'source',
      maintenance: 'source'
    }
  },
  cautious: {
    label: '强控 Brief 模式',
    summary: '让 Brief 持续掌控方向，降低自动接力把上下文越带越偏的风险。',
    overrides: {
      init: 'brief',
      idea: 'brief',
      architecture: 'brief',
      setup: 'brief',
      planning: 'brief',
      chapter: 'brief',
      maintenance: 'brief'
    }
  }
};

const workspaceViewRules = {
  create: {
    showSections: ['.ws-create'],
    hideInside: []
  },
  project: {
    showSections: ['.ws-project'],
    hideInside: []
  },
  graph: {
    showSections: ['.ws-graph'],
    hideInside: []
  },
  serial: {
    showSections: ['.ws-serial'],
    hideInside: []
  },
  history: {
    showSections: ['.ws-history'],
    hideInside: []
  },
  settings: {
    showSections: ['.ws-settings'],
    hideInside: []
  }
};
let activeWorkspace = 'create';
let activeGraphTab = 'query';
const novelWorkflowDefinitions = {
  'long-novel-writer': {
    label: 'long-novel-writer',
    installName: 'long-novel-writer',
    projectNeedle: /导入既有作品 checklist|memory-protocol\.md|file-contract\.md/i,
    stages: {
      init: {
        taskType: 'outline',
        label: '作品初始化',
        nextStage: 'architecture',
        nextLabel: '百万字架构',
        checkpoint: '立项清单 / 设定正典 / 目录骨架',
        chapterGoal: '建立作品目录、设定正典、实体档案与导入/立项清单',
        status: '正在按 long-novel-writer 执行作品初始化...',
        brief: '请严格按 long-novel-writer 的“作品初始化”流程推进：先判定是全新立项、已有设定，还是已有正文导入；然后给出本阶段应创建/补齐的文件、目录、清单和下一步。',
        targetLength: '3200'
      },
      architecture: {
        taskType: 'outline',
        label: '百万字架构',
        nextStage: 'chapter',
        nextLabel: '写当前章节',
        checkpoint: '主线 / 分卷 / 角色弧光 / 伏笔回收表',
        chapterGoal: '建立整书主线、分卷结构、阶段目标与伏笔回收表',
        status: '正在按 long-novel-writer 规划百万字架构...',
        brief: '请严格按 long-novel-writer 的“百万字架构”流程输出：整书主线、分卷目标、阶段反派/阻力、角色状态变化、伏笔回收表，并指出当前最需要补齐的记忆层。',
        targetLength: '4200'
      },
      chapter: {
        taskType: 'expand',
        label: '写当前章节',
        nextStage: 'maintenance',
        nextLabel: '定稿/记忆更新',
        checkpoint: '当前章节正文 / 连续性 / 伏笔埋点',
        chapterGoal: '按记忆协议写当前章节，承接上一章并保留伏笔',
        status: '正在按 long-novel-writer 写当前章节...',
        brief: '请严格按 long-novel-writer 的“章节生成”协议写作：先基于已有前文、设定、最近章节摘要和当前目标组装上下文，再输出当前章节正文，不要附带解释。',
        targetLength: '8000'
      },
      maintenance: {
        taskType: 'review',
        label: '定稿/记忆更新',
        nextStage: 'chapter',
        nextLabel: '写下一章',
        checkpoint: '状态更新 / 摘要沉淀 / 下一章接力点',
        chapterGoal: '对本章定稿并更新角色状态、摘要、索引与待回收伏笔',
        status: '正在按 long-novel-writer 执行定稿与记忆更新...',
        brief: '请严格按 long-novel-writer 的“章节落盘与记忆更新”流程：检查字数、连续性、设定一致性，给出角色状态变化、摘要更新、索引更新和下一章所需上下文。',
        targetLength: '2600'
      }
    }
  },
  'long-novel-generator': {
    label: 'long-novel-generator',
    installName: 'long-novel-generator',
    projectNeedle: /创意发酵|五阶段工作流|character_state\.yaml|world_state\.yaml/i,
    stages: {
      idea: {
        taskType: 'outline',
        label: '创意发酵',
        nextStage: 'setup',
        nextLabel: '世界观/角色',
        checkpoint: 'Core Seed / 题材张力 / 卖点公式',
        chapterGoal: '把一句话创意扩成可连载的核心种子',
        status: '正在按 long-novel-generator 执行创意发酵...',
        brief: '请严格按 long-novel-generator 的“阶段一：创意发酵”执行：把当前创意扩写成全景压缩故事，并提炼核心公式（Core Seed）。',
        targetLength: '3000'
      },
      setup: {
        taskType: 'outline',
        label: '世界观/角色',
        nextStage: 'planning',
        nextLabel: '3-5章蓝图',
        checkpoint: '角色动力 / 世界规则 / 初始状态文件',
        chapterGoal: '建立世界观、角色动力与状态文件骨架',
        status: '正在按 long-novel-generator 搭建世界观与角色...',
        brief: '请严格按 long-novel-generator 的“阶段二：架构与世界观搭建”执行：产出核心角色动力图谱、三维世界观，并明确 character_state.yaml 和 world_state.yaml 的初始骨架。',
        targetLength: '3600'
      },
      planning: {
        taskType: 'outline',
        label: '3-5章蓝图',
        nextStage: 'chapter',
        nextLabel: '写当前章节',
        checkpoint: '3-5章节奏 / 钩子 / 伏笔推进',
        chapterGoal: '只规划接下来 3-5 章，保证钩子和节奏',
        status: '正在按 long-novel-generator 生成 3-5 章蓝图...',
        brief: '请严格按 long-novel-generator 的“阶段三：局部蓝图生成”执行：只规划接下来的 3-5 章，输出悬念密度、伏笔操作和节奏安排。',
        targetLength: '2400'
      },
      chapter: {
        taskType: 'expand',
        label: '写当前章节',
        nextStage: 'maintenance',
        nextLabel: '状态更新',
        checkpoint: '章节正文 / 角色推进 / 悬念留钩',
        chapterGoal: '根据蓝图和状态文件写当前章节正文',
        status: '正在按 long-novel-generator 写当前章节...',
        brief: '请严格按 long-novel-generator 的“阶段四：单章正文写作”执行：先基于 global_summary 与角色状态，再输出当前章节正文，不要附带说明。',
        targetLength: '8000'
      },
      maintenance: {
        taskType: 'review',
        label: '状态更新',
        nextStage: 'chapter',
        nextLabel: '写下一章',
        checkpoint: '状态文件 / global summary / 下一章起点',
        chapterGoal: '更新角色状态、世界状态与 global summary',
        status: '正在按 long-novel-generator 更新状态...',
        brief: '请严格按 long-novel-generator 的“阶段五：定稿与状态更新”执行：总结本章关键变化，更新角色、世界与 global summary，供下一章继续使用。',
        targetLength: '2200'
      }
    }
  }
};
function setGraphTab(tab = 'query') {
  const key = tab === 'obsidian' ? 'obsidian' : 'query';
  activeGraphTab = key;
  document.querySelectorAll('[data-graph-tab]').forEach(btn => {
    const active = btn.dataset.graphTab === key;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  document.querySelectorAll('.graphPane').forEach(pane => {
    pane.hidden = !pane.classList.contains(`graph-${key}`);
  });
}
function initGraphTabs() {
  document.querySelectorAll('[data-graph-tab]').forEach(btn => {
    btn.onclick = () => setGraphTab(btn.dataset.graphTab || 'query');
  });
  setGraphTab(activeGraphTab);
}
function setWorkspace(workspace = 'create', options = {}) {
  const key = workspaceViewRules[workspace] ? workspace : 'create';
  activeWorkspace = key;
  document.body.dataset.workspace = key;
  const allPanels = document.querySelectorAll('.ws-create,.ws-project,.ws-graph,.ws-serial,.ws-history,.ws-settings');
  allPanels.forEach(el => { el.hidden = true; el.classList.remove('workspaceVisible'); });
  for (const selector of workspaceViewRules[key].showSections) {
    document.querySelectorAll(selector).forEach(el => { el.hidden = false; el.classList.add('workspaceVisible'); });
  }
  document.querySelectorAll('.composerCore,.localImport,#projectInfoCard,#localImportPreview,.workspaceActionOnly').forEach(el => { el.hidden = false; });
  for (const selector of workspaceViewRules[key].hideInside) {
    document.querySelectorAll(selector).forEach(el => { el.hidden = true; });
  }
  if (key === 'graph') setGraphTab(activeGraphTab);
  document.querySelectorAll('[data-workspace-tab]').forEach(btn => {
    const active = btn.dataset.workspaceTab === key;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  if (!options.silent) history.replaceState(null, '', `#${key}`);
}
function initWorkspaceTabs() {
  document.querySelectorAll('[data-workspace-tab]').forEach(btn => {
    btn.onclick = () => setWorkspace(btn.dataset.workspaceTab || 'create');
  });
  const initial = (location.hash || '').replace('#', '');
  setWorkspace(workspaceViewRules[initial] ? initial : 'create', { silent: true });
  window.addEventListener('hashchange', () => {
    const next = (location.hash || '').replace('#', '');
    if (workspaceViewRules[next]) setWorkspace(next, { silent: true });
  });
}

const novelDefaultSkills = [
  'webnovel-init',
  'long-novel-architect',
  'long-novel-master-outline',
  'webnovel-plan',
  'webnovel-query',
  'continuity-guardian',
  'chapter-writer-cinematic',
  'webnovel-pacing-doctor',
  'webnovel-review',
  'story-deslop',
  'chapter-revision-editor',
  'style-humanizer-fiction',
  'webnovel-learn'
];

const novelStructureSkills = [
  'long-novel-architect',
  'long-novel-master-outline'
];

const novelSkillPipelineStages = [
  {
    key: 'init',
    label: '立项',
    summary: '建项目骨架和初始约束',
    skills: ['webnovel-init']
  },
  {
    key: 'architecture',
    label: '架构',
    summary: '整书主线、分卷和伏笔表',
    skills: ['long-novel-architect','long-novel-master-outline']
  },
  {
    key: 'outline',
    label: '章纲',
    summary: '卷纲、时间线、章节蓝图',
    skills: ['webnovel-plan','webnovel-query']
  },
  {
    key: 'draft',
    label: '写章',
    summary: '组装上下文并生成正文',
    skills: ['continuity-guardian','chapter-writer-cinematic','webnovel-pacing-doctor','style-humanizer-fiction']
  },
  {
    key: 'review',
    label: '审查',
    summary: '连续性、节奏和问题清单',
    skills: ['continuity-guardian','webnovel-pacing-doctor','webnovel-review']
  },
  {
    key: 'revision',
    label: '返修',
    summary: '根据审查结果做章节返修',
    skills: ['story-deslop','chapter-revision-editor','style-humanizer-fiction']
  },
  {
    key: 'settle',
    label: '沉淀',
    summary: '把有效写法写回记忆',
    skills: ['webnovel-learn']
  }
];

const skillLayoutGroups = [
  {
    label: '默认长篇网文',
    hint: '默认小说预设：立项、架构、规划、查记忆、写章、审查、返修、记忆沉淀。',
    skills: novelDefaultSkills
  },
  {
    label: '长篇工程',
    hint: '管理 webnovel-writer 项目骨架、章纲、查询、写作、审查、体检与看板。',
    skills: ['webnovel-init','webnovel-plan','webnovel-query','webnovel-write','webnovel-review','webnovel-learn','webnovel-doctor','webnovel-dashboard']
  },
  {
    label: '网文工艺',
    hint: '来自 oh-story 的中文网文方法：长篇写作、拆文、扫榜、导入、审稿、去 AI 味。',
    skills: ['story','story-long-write','story-review','story-deslop','story-import','story-long-analyze','story-long-scan','story-cover']
  },
  {
    label: '章节质量',
    hint: '补足单章场景、连续性、节奏、文风自然度与返修能力。',
    skills: ['long-novel-architect','chapter-writer-cinematic','continuity-guardian','webnovel-pacing-doctor','style-humanizer-fiction','chapter-revision-editor','story-cog']
  },
  {
    label: '短篇/拆文',
    hint: '短篇网文、短篇扫榜和短篇拆解，不默认参与长篇连载生成。',
    skills: ['story-short-write','story-short-analyze','story-short-scan','novel-generator','open-novel-writing','novel-writer-structure']
  },
  {
    label: '通用写作',
    hint: '文章、SEO、公众号、小红书、研究和通用润色能力。',
    skills: ['article-writing','blog-writer-cn','book-writing','human-writing','humanizer-zh','humanizer','copywriting','seo-content-writer','wechat-article-pro','xiaohongshu-hotspot-writer','xiaohongshu-cn','xiaohongshu-deep-research','linkedin-content','newsletter-creation-curation','newsletter-digest','content-creator','deep-research-pro','academic-deep-research']
  }
];

const presets = {
  wechat: ['wechat-article-pro','humanizer-zh','human-writing','deep-research-pro','copywriting','copywriting-pro'],
  novel: novelDefaultSkills,
  seo: ['seo-content-writer','article-writing','deep-research-pro','humanizer'],
  polish: ['humanizer-zh','humanizer','human-writing','blog-writer-cn'],
  research: ['deep-research-pro','academic-deep-research','newsletter-digest','article-writing']
};

async function api(path, opts={}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(json.error || res.statusText);
    error.data = json;
    throw error;
  }
  return json;
}
function getPayload(extra={}) {
  const selectedSkills = [...new Set([...document.querySelectorAll('.skillCheck:checked')].map(x => x.value))];
  const genre = $('genre').value;
  const chapterLength = $('chapterLength')?.value;
  const effectiveTargetLength = genre === 'novel' ? (chapterLength || $('targetLength').value) : $('targetLength').value;
  const reviewMode = $('reviewMode')?.value || 'deep';
  const projectPath = currentNovelProjectIdentity();
  const projectId = currentNovelProjectId();
  const projectOwner = projectPath && projectId ? { projectPath, projectId } : {};
  const projectSourceReference = projectPath && projectId
    ? novelProjectSourceReferenceFromResult(lastRunResult, { projectPath, projectId })
    : null;
  return {
    taskType: $('taskType').value, genre, title: $('title').value,
    audience: $('audience').value, tone: $('tone').value, targetLength: effectiveTargetLength,
    brief: $('brief').value, sourceText: $('sourceText').value,
    rubric: $('rubric').value, selectedSkills,
    ...projectOwner,
    ...(projectSourceReference ? { projectSourceReference } : {}),
    chapterSaveRoot: $('chapterSaveRoot')?.value || '',
    chapterNumber: $('chapterNumber')?.value || '', chapterGoal: $('chapterGoal')?.value || '',
    autoReview: reviewMode !== 'off',
    reviewMode: reviewMode === 'quick' ? 'quick' : 'deep',
    ...extra
  };
}
function getConfig(includeMasked=true) {
  const cfg = {
    engine: 'api', provider: $('provider').value || 'auto', model: $('model').value,
    baseUrl: $('baseUrl').value, apiKey: $('apiKey').value, temperature: Number($('temperature').value || 0.7)
  };
  if (!includeMasked && cfg.apiKey.includes('*')) delete cfg.apiKey;
  return cfg;
}
function setStatus(msg, cls='') { $('status').className = cls; $('status').textContent = msg; }
function setConfigStatus(msg, cls='') { $('configStatus').className = cls; $('configStatus').textContent = ' ' + msg; }
function getNovelWorkflowPreferencePatch() {
  const preferences = {};
  Object.keys(novelWorkflowDefinitions).forEach(workflowKey => {
    const state = getWorkflowRuntimeState(workflowKey);
    preferences[workflowKey] = {
      autoMountMode: state.autoMountMode === 'manual' ? 'manual' : 'handoff',
      strategyTemplateKey: state.strategyTemplateKey || 'custom',
      stageStrategyOverrides: { ...(state.stageStrategyOverrides || {}) },
      strategyTemplateSnapshot: state.strategyTemplateSnapshot || null
    };
  });
  return { novelWorkflowPreferences: preferences };
}

async function persistNovelWorkflowPreferences(statusMessage = '长篇工作流策略已保存') {
  const { config } = await api('/api/config', { method: 'POST', body: JSON.stringify(getNovelWorkflowPreferencePatch()) });
  applyConfig(config);
  renderModelProfiles(config);
  setStatus(statusMessage, 'ok');
  return config;
}

function applyNovelWorkflowPreferences(preferences = {}) {
  Object.keys(novelWorkflowDefinitions).forEach(workflowKey => {
    const saved = preferences?.[workflowKey] || {};
    setNovelWorkflowState(workflowKey, {
      autoMountMode: saved.autoMountMode === 'manual' ? 'manual' : 'handoff',
      strategyTemplateKey: saved.strategyTemplateKey || 'custom',
      stageStrategyOverrides: { ...(saved.stageStrategyOverrides || {}) },
      strategyTemplateSnapshot: saved.strategyTemplateSnapshot || null
    });
  });
}

function setReviewMode(mode = 'deep') {
  const normalized = mode === 'off' ? 'off' : (mode === 'quick' ? 'quick' : 'deep');
  if ($('reviewMode')) $('reviewMode').value = normalized;
  if ($('autoReview')) $('autoReview').value = normalized === 'off' ? 'false' : 'true';
  document.querySelectorAll('[data-review-mode]').forEach(btn => {
    const active = btn.dataset.reviewMode === normalized;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  if ($('reviewModeSummary')) {
    $('reviewModeSummary').textContent = normalized === 'off'
      ? '当前：关闭评审，只生成正文，适合快速出稿。'
      : normalized === 'quick'
        ? '当前：快速评审，会额外调用一次模型返回总分和 3 条建议。'
        : '当前：深度评审，会额外调用一次模型换取完整评语。';
  }
}
function initReviewModeCards() {
  document.querySelectorAll('[data-review-mode]').forEach(btn => {
    btn.onclick = () => setReviewMode(btn.dataset.reviewMode || 'deep');
  });
  setReviewMode($('reviewMode')?.value || 'deep');
}
function resolveNovelWorkflowSkillName(workflowKey = '') {
  const workflow = novelWorkflowDefinitions[workflowKey];
  if (!workflow) return '';
  const exact = allSkills.find(skill => skill.installed && (skill.name === workflow.installName || skill.runName === workflow.installName));
  if (exact) return exact.runName || exact.name;
  const fuzzy = allSkills.find(skill => skill.installed && workflow.projectNeedle.test(`${skill.name || ''} ${skill.description || ''} ${skill.path || ''}`));
  return fuzzy ? (fuzzy.runName || fuzzy.name) : workflow.installName;
}
function findInstalledNovelWorkflowSkill(workflowKey = '') {
  const workflow = novelWorkflowDefinitions[workflowKey];
  if (!workflow) return null;
  const skillName = resolveNovelWorkflowSkillName(workflowKey);
  return allSkills.find(skill => skill.installed && (
    (skill.runName || skill.name) === skillName
    || skill.name === workflow.installName
    || workflow.projectNeedle.test(`${skill.name || ''} ${skill.description || ''} ${skill.path || ''}`)
  )) || null;
}
function getWorkflowRuntimeState(workflowKey = '') {
  if (!novelWorkflowRuntimeState[workflowKey]) {
    novelWorkflowRuntimeState[workflowKey] = {
      activeStage: '',
      lastCompletedStage: '',
      recommendedStage: '',
      updatedAt: '',
      autoMountMode: 'handoff'
    };
  }
  return novelWorkflowRuntimeState[workflowKey];
}
function workflowBadgeId(workflowKey = '') {
  return workflowKey === 'long-novel-writer' ? 'novelWorkflowBadgeWriter' : 'novelWorkflowBadgeGenerator';
}
function workflowProgressLabel(workflow, state) {
  if (!workflow) return '未配置';
  if (state.activeStage && workflow.stages[state.activeStage]) return `执行中：${workflow.stages[state.activeStage].label}`;
  if (state.lastCompletedStage && workflow.stages[state.lastCompletedStage]) return `最近完成：${workflow.stages[state.lastCompletedStage].label}`;
  return '待开始';
}
function workflowRecommendationText(workflow, state) {
  if (!workflow) return '未找到工作流定义';
  const stageKey = state.recommendedStage || Object.keys(workflow.stages || {})[0] || '';
  const stage = workflow.stages?.[stageKey];
  if (!stage) return '当前没有可推荐的下一步';
  return `推荐下一步：${stage.label} · 目标：${stage.chapterGoal || stage.checkpoint || '继续推进当前主线'}`;
}
function workflowCheckpointText(workflow, state) {
  if (!workflow) return '';
  const completed = workflow.stages?.[state.lastCompletedStage];
  const active = workflow.stages?.[state.activeStage];
  const source = completed || active;
  return source?.checkpoint || '等待执行后生成阶段里程碑';
}
function workflowAutoMountText(state = {}) {
  const mode = state.autoMountMode === 'manual' ? 'manual' : 'handoff';
  const preset = novelWorkflowAutoMountPresets[mode] || novelWorkflowAutoMountPresets.handoff;
  return `当前：${preset.label} · ${preset.summary}`;
}
function workflowStageStrategySummary(workflowKey = '', stageKey = '') {
  const state = getWorkflowRuntimeState(workflowKey);
  const presetKey = state.stageStrategyOverrides?.[stageKey] || 'default';
  const preset = novelWorkflowStageStrategyPresets[presetKey] || novelWorkflowStageStrategyPresets.default;
  return `${preset.label} · ${preset.summary}`;
}
function workflowStrategyTemplateSummary(workflowKey = '') {
  const state = getWorkflowRuntimeState(workflowKey);
  const templateKey = state.strategyTemplateKey || 'custom';
  if (templateKey === 'custom') {
    const active = Object.values(state.stageStrategyOverrides || {}).filter(Boolean).length;
    return active ? `当前：自定义策略 · 已单独覆盖 ${active} 个阶段` : '当前：默认策略 · 尚未套用模板';
  }
  const preset = state.strategyTemplateSnapshot && templateKey === 'snapshot'
    ? state.strategyTemplateSnapshot
    : novelWorkflowStrategyTemplatePresets[templateKey];
  return preset ? `当前模板：${preset.label} · ${preset.summary}` : '当前：自定义策略';
}
function getNovelWorkflowStrategyTemplateCatalog(workflowKey = '') {
  const state = getWorkflowRuntimeState(workflowKey);
  const catalog = { ...novelWorkflowStrategyTemplatePresets };
  if (state.strategyTemplateSnapshot?.overrides) {
    catalog.snapshot = state.strategyTemplateSnapshot;
  }
  return catalog;
}
function workflowTargetLabel(target = 'sourceText') {
  if (target === 'brief') return '核心 Brief';
  if (target === 'chapterGoal') return '章节目标';
  return '小说前文';
}
function workflowFieldPreview(value = '', maxLength = 110) {
  return summarizeNovelArtifact(String(value || '').replace(/^【阶段产物】[^\n]*\n?/gm, ''), maxLength);
}
function renderNovelWorkflowHandoffLog(workflowKey = '') {
  const mount = $(`novelWorkflowHandoffLog-${workflowKey}`);
  const state = getWorkflowRuntimeState(workflowKey);
  if (!mount) return;
  const record = state.lastAutoMountRecord;
  if (!record?.entries?.length) {
    mount.innerHTML = '<div class="novelWorkflowHandoffEmpty">自动接力后，这里会显示写入了哪些字段、写入前后摘要，以及一键撤销入口。</div>';
    return;
  }
  mount.innerHTML = `
    <div class="novelWorkflowHandoffHead">
      <div>
        <strong>${escapeHtml(record.stageLabel || '最近一次自动接力')}</strong>
        <span>${escapeHtml(formatTime(record.createdAt || ''))} · 已写入 ${record.entries.map(item => workflowTargetLabel(item.target)).join(' / ')}</span>
      </div>
      <button type="button" class="ghost small" data-workflow-undo-auto-mount="${escapeHtml(workflowKey)}">撤销本次接力</button>
    </div>
    <div class="novelWorkflowHandoffEntries">${record.entries.map(item => `
      <article class="novelWorkflowHandoffEntry">
        <div class="novelWorkflowHandoffEntryHead">
          <strong>${escapeHtml(workflowTargetLabel(item.target))}</strong>
          <span>${escapeHtml(item.mode === 'replace' ? '覆盖写入' : '追加写入')}</span>
        </div>
        <div class="novelWorkflowHandoffDiff">
          <div>
            <small>写入前</small>
            <p>${escapeHtml(workflowFieldPreview(item.before))}</p>
          </div>
          <div>
            <small>写入后</small>
            <p>${escapeHtml(workflowFieldPreview(item.after))}</p>
          </div>
        </div>
      </article>`).join('')}</div>`;
}
function undoNovelWorkflowAutoMount(workflowKey = '') {
  const state = getWorkflowRuntimeState(workflowKey);
  const record = state.lastAutoMountRecord;
  if (!record?.entries?.length) return setStatus('当前没有可撤销的自动接力记录', 'error');
  record.entries.forEach(item => {
    const field = $(item.target);
    if (field) field.value = item.before || '';
  });
  setNovelWorkflowState(workflowKey, {
    lastAutoMounted: [],
    lastAutoMountRecord: null,
    updatedAt: new Date().toISOString()
  });
  setStatus(`已撤销 ${record.stageLabel || '最近阶段'} 的自动接力`, 'ok');
}
function updateNovelWorkflowTimeline(workflowKey = '') {
  const workflow = novelWorkflowDefinitions[workflowKey];
  const state = getWorkflowRuntimeState(workflowKey);
  const progressNode = $(`novelWorkflowProgress-${workflowKey}`);
  const recommendationNode = $(`novelWorkflowRecommendation-${workflowKey}`);
  const checkpointNode = $(`novelWorkflowCheckpoint-${workflowKey}`);
  const autoMountNode = $(`novelWorkflowAutoMountState-${workflowKey}`);
  const timelineNode = document.querySelector(`[data-novel-workflow-timeline="${workflowKey}"]`);
  if (progressNode) progressNode.textContent = workflowProgressLabel(workflow, state);
  if (recommendationNode) recommendationNode.textContent = workflowRecommendationText(workflow, state);
  if (checkpointNode) checkpointNode.textContent = workflowCheckpointText(workflow, state);
  if (autoMountNode) autoMountNode.textContent = workflowAutoMountText(state);
  if (timelineNode) {
    timelineNode.querySelectorAll('[data-stage-chip]').forEach(chip => {
      const chipStage = chip.dataset.stageChip || '';
      const isActive = chipStage && chipStage === state.activeStage;
      const isDone = chipStage && chipStage === state.lastCompletedStage;
      const isNext = chipStage && chipStage === state.recommendedStage;
      chip.classList.toggle('active', isActive);
      chip.classList.toggle('done', isDone);
      chip.classList.toggle('next', isNext);
      chip.setAttribute('aria-current', isActive ? 'step' : 'false');
    });
  }
}
function summarizeNovelArtifact(text = '', maxLength = 120) {
  const clean = String(text || '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^[-*]\s+/gm, '')
    .replace(/`{3}[\s\S]*?`{3}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '暂无摘要';
  return clean.length > maxLength ? `${clean.slice(0, maxLength).trim()}…` : clean;
}
function getNovelWorkflowArtifactActions(workflowKey = '', stageKey = '') {
  const common = [
    { target: 'sourceText', mode: 'append', label: '追加到小说前文' },
    { target: 'brief', mode: 'append', label: '追加到 Brief' }
  ];
  if (stageKey === 'chapter') {
    return [
      { target: 'sourceText', mode: 'replace', label: '设为最新前文' },
      { target: 'brief', mode: 'append', label: '追加到 Brief' },
      { target: 'chapterGoal', mode: 'replace', label: '设为章节目标' }
    ];
  }
  if (stageKey === 'maintenance') {
    return [
      { target: 'sourceText', mode: 'append', label: '追加到小说前文' },
      { target: 'brief', mode: 'replace', label: '设为下一步摘要' },
      { target: 'chapterGoal', mode: 'replace', label: '更新章节目标' }
    ];
  }
  if (stageKey === 'init' || stageKey === 'idea') {
    return [
      { target: 'brief', mode: 'replace', label: '设为核心 Brief' },
      { target: 'sourceText', mode: 'append', label: '追加到小说前文' },
      { target: 'chapterGoal', mode: 'replace', label: '设为章节目标' }
    ];
  }
  return common.concat({ target: 'chapterGoal', mode: 'replace', label: '设为章节目标' });
}
function getDefaultNovelWorkflowAutoMountPlan(stageKey = '') {
  if (stageKey === 'chapter') {
    return [
      { target: 'sourceText', mode: 'replace' },
      { target: 'chapterGoal', mode: 'replace' }
    ];
  }
  if (stageKey === 'maintenance') {
    return [
      { target: 'brief', mode: 'replace' },
      { target: 'chapterGoal', mode: 'replace' }
    ];
  }
  if (stageKey === 'init' || stageKey === 'idea') {
    return [
      { target: 'brief', mode: 'replace' },
      { target: 'sourceText', mode: 'append' }
    ];
  }
  return [
    { target: 'brief', mode: 'append' },
    { target: 'chapterGoal', mode: 'replace' }
  ];
}
function getNovelWorkflowAutoMountPlan(workflowKey = '', stageKey = '') {
  const state = getWorkflowRuntimeState(workflowKey);
  const strategy = state.stageStrategyOverrides?.[stageKey] || 'default';
  if (strategy === 'off') return [];
  if (strategy === 'source') {
    return [
      { target: 'sourceText', mode: stageKey === 'chapter' ? 'replace' : 'append' },
      { target: 'chapterGoal', mode: 'replace' }
    ];
  }
  if (strategy === 'brief') {
    return [
      { target: 'brief', mode: 'replace' },
      { target: 'chapterGoal', mode: 'replace' }
    ];
  }
  return getDefaultNovelWorkflowAutoMountPlan(stageKey);
}
function applyNovelWorkflowAutoMount(workflowKey = '', stageKey = '') {
  const state = getWorkflowRuntimeState(workflowKey);
  const mode = state.autoMountMode === 'manual' ? 'manual' : 'handoff';
  if (mode !== 'handoff') return [];
  const plan = getNovelWorkflowAutoMountPlan(workflowKey, stageKey);
  const applied = [];
  plan.forEach(item => {
    const field = $(item.target);
    if (!field) return;
    const before = field.value || '';
    applyNovelWorkflowArtifact(workflowKey, stageKey, item.target, item.mode, { silent: true });
    const after = field.value || '';
    applied.push({ target: item.target, mode: item.mode, before, after });
  });
  return applied;
}
function setNovelWorkflowAutoMountMode(workflowKey = '', mode = 'handoff') {
  const state = getWorkflowRuntimeState(workflowKey);
  state.autoMountMode = mode === 'manual' ? 'manual' : 'handoff';
  document.querySelectorAll(`[data-workflow-auto-mount="${workflowKey}"]`).forEach(btn => {
    const active = (btn.dataset.autoMountMode || 'handoff') === state.autoMountMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  updateNovelWorkflowTimeline(workflowKey);
  persistNovelWorkflowPreferences('已保存自动接力模式').catch(e => setStatus(e.message, 'error'));
}
function applyNovelWorkflowStrategyTemplate(workflowKey = '', templateKey = 'foundation') {
  const catalog = getNovelWorkflowStrategyTemplateCatalog(workflowKey);
  const preset = catalog[templateKey];
  const workflow = novelWorkflowDefinitions[workflowKey];
  if (!preset || !workflow) return;
  const overrides = {};
  Object.keys(workflow.stages || {}).forEach(stageKey => {
    overrides[stageKey] = preset.overrides?.[stageKey] || 'default';
  });
  setNovelWorkflowState(workflowKey, {
    stageStrategyOverrides: overrides,
    strategyTemplateKey: templateKey,
    updatedAt: new Date().toISOString()
  });
  persistNovelWorkflowPreferences(`已套用${preset.label}`).catch(e => setStatus(e.message, 'error'));
}
function captureNovelWorkflowStrategyTemplate(workflowKey = '') {
  const workflow = novelWorkflowDefinitions[workflowKey];
  const state = getWorkflowRuntimeState(workflowKey);
  if (!workflow) return;
  const overrides = {};
  Object.keys(workflow.stages || {}).forEach(stageKey => {
    overrides[stageKey] = state.stageStrategyOverrides?.[stageKey] || 'default';
  });
  const label = `${workflow.label} 当前配置快照`;
  const summary = `把你现在的阶段策略冻结成一套可回放模板，避免微调后又忘了原配置。`;
  setNovelWorkflowState(workflowKey, {
    strategyTemplateKey: 'snapshot',
    strategyTemplateSnapshot: { label, summary, overrides },
    updatedAt: new Date().toISOString()
  });
  persistNovelWorkflowPreferences(`已保存${workflow.label}的当前策略快照`).catch(e => setStatus(e.message, 'error'));
}
function resetNovelWorkflowStrategyTemplate(workflowKey = '') {
  setNovelWorkflowState(workflowKey, {
    stageStrategyOverrides: {},
    strategyTemplateKey: 'custom',
    strategyTemplateSnapshot: null,
    updatedAt: new Date().toISOString()
  });
  persistNovelWorkflowPreferences('已恢复默认阶段策略').catch(e => setStatus(e.message, 'error'));
}
function renderNovelWorkflowStrategyTemplatePanel(workflowKey = '') {
  const mount = $(`novelWorkflowStrategyTemplates-${workflowKey}`);
  const summary = $(`novelWorkflowStrategyTemplateSummary-${workflowKey}`);
  const state = getWorkflowRuntimeState(workflowKey);
  if (!mount) return;
  const activeKey = state.strategyTemplateKey || 'custom';
  const catalog = getNovelWorkflowStrategyTemplateCatalog(workflowKey);
  mount.innerHTML = Object.entries(catalog).map(([templateKey, preset]) => `
    <article class="workflowTemplateCard ${activeKey === templateKey ? 'active' : ''}">
      <div class="workflowTemplateMeta">
        <strong>${escapeHtml(preset.label)}</strong>
        <span>${escapeHtml(preset.summary)}</span>
      </div>
      <button type="button" class="workflowTemplateApply ${activeKey === templateKey ? 'active' : ''}" data-workflow-strategy-template="${escapeHtml(workflowKey)}" data-strategy-template-key="${escapeHtml(templateKey)}" aria-pressed="${activeKey === templateKey ? 'true' : 'false'}">${activeKey === templateKey ? '已套用' : '一键套用'}</button>
    </article>`).join('') + `
    <div class="workflowTemplateActions">
      <button type="button" class="workflowTemplateCapture" data-workflow-strategy-capture="${escapeHtml(workflowKey)}">保存当前配置为快照模板</button>
      <button type="button" class="workflowTemplateReset" data-workflow-strategy-reset="${escapeHtml(workflowKey)}">恢复默认策略</button>
    </div>`;
  if (summary) summary.textContent = workflowStrategyTemplateSummary(workflowKey);
}
function renderNovelWorkflowStrategyPanel(workflowKey = '') {
  const workflow = novelWorkflowDefinitions[workflowKey];
  const mount = $(`novelWorkflowStrategyPanel-${workflowKey}`);
  const state = getWorkflowRuntimeState(workflowKey);
  if (!workflow || !mount) return;
  mount.innerHTML = Object.entries(workflow.stages || {}).map(([stageKey, stage]) => {
    const activePreset = state.stageStrategyOverrides?.[stageKey] || 'default';
    return `
      <article class="workflowStrategyRow">
        <div class="workflowStrategyMeta">
          <strong>${escapeHtml(stage.label)}</strong>
          <span>${escapeHtml(workflowStageStrategySummary(workflowKey, stageKey))}</span>
        </div>
        <div class="workflowStrategyOptions">${Object.entries(novelWorkflowStageStrategyPresets).map(([presetKey, preset]) => `
          <button type="button" class="workflowStrategyOption ${activePreset === presetKey ? 'active' : ''}" data-workflow-stage-strategy="${escapeHtml(workflowKey)}" data-stage-strategy-stage="${escapeHtml(stageKey)}" data-stage-strategy-preset="${escapeHtml(presetKey)}" aria-pressed="${activePreset === presetKey ? 'true' : 'false'}">${escapeHtml(preset.label)}</button>`).join('')}</div>
      </article>`;
  }).join('');
}
function setNovelWorkflowStageStrategy(workflowKey = '', stageKey = '', presetKey = 'default') {
  const state = getWorkflowRuntimeState(workflowKey);
  state.stageStrategyOverrides = {
    ...(state.stageStrategyOverrides || {}),
    [stageKey]: novelWorkflowStageStrategyPresets[presetKey] ? presetKey : 'default'
  };
  state.strategyTemplateKey = 'custom';
  renderNovelWorkflowStrategyTemplatePanel(workflowKey);
  renderNovelWorkflowStrategyPanel(workflowKey);
  persistNovelWorkflowPreferences(`已更新 ${novelWorkflowDefinitions[workflowKey]?.stages?.[stageKey]?.label || '该阶段'} 的自动接力策略`).catch(e => setStatus(e.message, 'error'));
}
function renderNovelWorkflowArtifactPanel(workflowKey = '') {
  const workflow = novelWorkflowDefinitions[workflowKey];
  const state = getWorkflowRuntimeState(workflowKey);
  const mount = $(`novelWorkflowArtifacts-${workflowKey}`);
  if (!mount || !workflow) return;
  const artifacts = Object.entries(state.artifacts || {})
    .map(([stageKey, artifact]) => ({ stageKey, artifact, stage: workflow.stages?.[stageKey] }))
    .filter(item => item.artifact?.content && item.stage)
    .sort((a, b) => new Date(b.artifact.createdAt || 0) - new Date(a.artifact.createdAt || 0));
  if (!artifacts.length) {
    mount.innerHTML = '<div class="novelArtifactEmpty">阶段产物会在你执行工作流后沉淀到这里，后续可一键回填到 Brief / 小说前文 / 章节目标。</div>';
    return;
  }
  mount.innerHTML = artifacts.slice(0, 3).map(({ stageKey, artifact, stage }) => {
    const actions = getNovelWorkflowArtifactActions(workflowKey, stageKey);
    return `
      <article class="novelArtifactCard">
        <div class="novelArtifactHead">
          <strong>${escapeHtml(stage.label)}</strong>
          <span>${escapeHtml(formatTime(artifact.createdAt || ''))}</span>
        </div>
        <p>${escapeHtml(artifact.summary || summarizeNovelArtifact(artifact.content))}</p>
        <div class="novelArtifactActions">${actions.map(action => `
          <button type="button" class="ghost small" data-artifact-workflow="${escapeHtml(workflowKey)}" data-artifact-stage="${escapeHtml(stageKey)}" data-artifact-target="${escapeHtml(action.target)}" data-artifact-mode="${escapeHtml(action.mode)}">${escapeHtml(action.label)}</button>`).join('')}
        </div>
      </article>`;
  }).join('');
}
function applyNovelWorkflowArtifact(workflowKey = '', stageKey = '', target = 'sourceText', mode = 'append', options = {}) {
  const workflow = novelWorkflowDefinitions[workflowKey];
  const artifact = getWorkflowRuntimeState(workflowKey)?.artifacts?.[stageKey];
  const stage = workflow?.stages?.[stageKey];
  if (!workflow || !artifact || !stage) return setStatus('阶段产物不存在，请先执行对应工作流阶段', 'error');
  const payload = target === 'chapterGoal'
    ? (artifact.summary || stage.chapterGoal || stage.checkpoint || '')
    : `【阶段产物】引擎：${workflow.label}｜阶段：${stage.label}\n${artifact.content}`;
  const field = $(target);
  if (!field) return setStatus(`未找到目标字段：${target}`, 'error');
  field.value = mode === 'replace'
    ? payload
    : [field.value.trim(), payload].filter(Boolean).join('\n\n');
  if (!options.silent) {
    setStatus(`已将 ${stage.label} 产物${mode === 'replace' ? '回填到' : '追加到'}${target === 'sourceText' ? '小说前文' : target === 'brief' ? 'Brief' : '章节目标'}`, 'ok');
  }
}
function bindNovelWorkflowArtifactButtons() {
  document.querySelectorAll('[id^="novelWorkflowArtifacts-"]').forEach(panel => {
    panel.onclick = (event) => {
      const btn = event.target.closest('[data-artifact-workflow][data-artifact-stage][data-artifact-target]');
      if (!btn) return;
      applyNovelWorkflowArtifact(btn.dataset.artifactWorkflow || '', btn.dataset.artifactStage || '', btn.dataset.artifactTarget || 'sourceText', btn.dataset.artifactMode || 'append');
    };
  });
  document.querySelectorAll('[data-workflow-auto-mount][data-auto-mount-mode]').forEach(btn => {
    btn.onclick = () => setNovelWorkflowAutoMountMode(btn.dataset.workflowAutoMount || '', btn.dataset.autoMountMode || 'handoff');
  });
  document.querySelectorAll('[id^="novelWorkflowHandoffLog-"]').forEach(panel => {
    panel.onclick = (event) => {
      const btn = event.target.closest('[data-workflow-undo-auto-mount]');
      if (!btn) return;
      undoNovelWorkflowAutoMount(btn.dataset.workflowUndoAutoMount || '');
    };
  });
  document.querySelectorAll('[id^="novelWorkflowStrategyTemplates-"]').forEach(panel => {
    panel.onclick = (event) => {
      const applyBtn = event.target.closest('[data-workflow-strategy-template][data-strategy-template-key]');
      if (applyBtn) {
        applyNovelWorkflowStrategyTemplate(applyBtn.dataset.workflowStrategyTemplate || '', applyBtn.dataset.strategyTemplateKey || 'foundation');
        return;
      }
      const captureBtn = event.target.closest('[data-workflow-strategy-capture]');
      if (captureBtn) {
        captureNovelWorkflowStrategyTemplate(captureBtn.dataset.workflowStrategyCapture || '');
        return;
      }
      const resetBtn = event.target.closest('[data-workflow-strategy-reset]');
      if (!resetBtn) return;
      resetNovelWorkflowStrategyTemplate(resetBtn.dataset.workflowStrategyReset || '');
    };
  });
  document.querySelectorAll('[id^="novelWorkflowStrategyPanel-"]').forEach(panel => {
    panel.onclick = (event) => {
      const btn = event.target.closest('[data-workflow-stage-strategy][data-stage-strategy-stage][data-stage-strategy-preset]');
      if (!btn) return;
      setNovelWorkflowStageStrategy(btn.dataset.workflowStageStrategy || '', btn.dataset.stageStrategyStage || '', btn.dataset.stageStrategyPreset || 'default');
    };
  });
}
function setNovelWorkflowState(workflowKey = '', patch = {}) {
  const state = getWorkflowRuntimeState(workflowKey);
  Object.assign(state, patch);
  updateNovelWorkflowTimeline(workflowKey);
  renderNovelWorkflowArtifactPanel(workflowKey);
  renderNovelWorkflowHandoffLog(workflowKey);
  renderNovelWorkflowStrategyTemplatePanel(workflowKey);
  renderNovelWorkflowStrategyPanel(workflowKey);
}
function renderNovelExecutionRouter() {
  const engine = novelExecutionEngines[selectedNovelEngine] || novelExecutionEngines.automatic;
  const isSerial = selectedNovelRunMode === 'serial';
  document.querySelectorAll('[data-novel-engine]').forEach(button => {
    const selected = button.dataset.novelEngine === selectedNovelEngine;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  document.querySelectorAll('[data-novel-run-mode]').forEach(button => {
    const selected = button.dataset.novelRunMode === selectedNovelRunMode;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  document.querySelectorAll('[data-novel-workflow-card]').forEach(card => {
    card.classList.toggle('selected', card.dataset.novelWorkflowCard === selectedNovelEngine);
  });
  if ($('novelSerialOptions')) $('novelSerialOptions').hidden = !isSerial;
  if ($('novelExecutionSummary')) $('novelExecutionSummary').textContent = `${engine.label} · ${isSerial ? '连载' : '单章'}`;

  const action = $('realNovelPipelinePrimaryAction');
  if (!action) return;
  const stopAction = $('realNovelPipelineStopAction');
  const pipelineCanStop = selectedNovelEngine === 'automatic' && currentNovelPipeline && ['pending', 'running'].includes(currentNovelPipeline.status);
  const serialCanStop = selectedNovelRunMode === 'serial' && serialState.active;
  if (stopAction) {
    stopAction.hidden = !pipelineCanStop && !serialCanStop;
    stopAction.textContent = currentNovelPipeline?.stopRequested ? '正在停止...' : (serialCanStop ? '停止连载' : '停止自动编排');
  }
  let actionText = isSerial ? '开始连载' : '写单章';
  const resumableSerial = isSerial && serialState.engineKey === selectedNovelEngine && serialState.remaining > 0;
  if (resumableSerial && serialState.status === 'failed') actionText = '重试当前章节';
  else if (resumableSerial && serialState.status === 'stopped') actionText = '继续连载';
  else if (resumableSerial && serialState.status === 'awaiting_structure') actionText = '等待确认创作结构';
  else if (resumableSerial && serialState.status === 'awaiting_save') actionText = '等待保存当前章节';
  else if (selectedNovelEngine === 'automatic') {
    if (realNovelPipelineBusy || currentNovelPipeline?.status === 'running') actionText = '自动技能链执行中';
    else if (currentNovelPipeline?.status === 'failed') actionText = '重试失败阶段';
    else if (currentNovelPipeline?.status === 'blocked') actionText = '检查冲突并重试';
    else if (currentNovelPipeline?.status === 'stopped') actionText = '继续自动技能链';
  }
  action.textContent = actionText;
  action.setAttribute('aria-label', `${engine.label}：${actionText}`);
  action.disabled = novelExecutionRouterBusy
    || realNovelPipelineBusy
    || currentNovelPipeline?.status === 'running'
    || ['awaiting_structure', 'awaiting_save'].includes(serialState.status);
}
function setNovelExecutionEngine(engineKey = 'automatic') {
  if (!novelExecutionEngines[engineKey]) return;
  if ((serialState.active || ['pending', 'running'].includes(currentNovelPipeline?.status)) && engineKey !== selectedNovelEngine) {
    setStatus('当前创作任务尚未结束，不能切换执行引擎', 'error');
    return;
  }
  selectedNovelEngine = engineKey;
  if (engineKey !== 'automatic') {
    const disclosure = document.querySelector('.novelWorkflowLegacyDisclosure');
    if (disclosure) disclosure.open = true;
  }
  renderNovelExecutionRouter();
}
function setNovelExecutionMode(mode = 'single') {
  const nextMode = mode === 'serial' ? 'serial' : 'single';
  if (serialState.active && nextMode !== selectedNovelRunMode) {
    setStatus('连续章节仍在执行，不能切换单章模式', 'error');
    return;
  }
  selectedNovelRunMode = nextMode;
  renderNovelExecutionRouter();
}
async function runLegacyNovelEngineChapterCycle(engineKey = '') {
  const workflow = novelWorkflowDefinitions[engineKey];
  if (!workflow) return null;
  const cycleOwner = currentNovelProjectOperation('legacy-single');
  if (!cycleOwner) return null;
  const cycleBatchId = String(serialState.batchId || '');
  // Bind serial bookkeeping to the batch that launched this cycle: a stop
  // flips `active` off mid-stage, but the finished stage still belongs to
  // that batch and must be recorded before the cycle halts.
  const cycleServesSerialBatch = serialState.active && serialState.engineKey === engineKey && Boolean(cycleBatchId);
  const cycleBatchMatches = () => cycleBatchId === String(serialState.batchId || '')
    && serialState.engineKey === engineKey;
  let stageKey = getWorkflowRuntimeState(engineKey).recommendedStage || Object.keys(workflow.stages)[0];
  let chapterResult = stageKey === 'maintenance' ? serialState.pendingResult : null;
  let chapterCompleted = isSuccessfulNovelResult(chapterResult);
  const maxStages = Object.keys(workflow.stages).length + 1;

  for (let guard = 0; guard < maxStages && stageKey; guard += 1) {
    if (cycleServesSerialBatch && cycleBatchMatches() && serialState.active) {
      serialState.stageKey = stageKey;
      saveSerialState();
    }
    const result = await runNovelWorkflowStage(engineKey, stageKey);
    if (!currentNovelProjectOperationMatches(cycleOwner)
      || (cycleBatchId && cycleBatchId !== String(serialState.batchId || ''))) return null;
    if (!isSuccessfulNovelResult(result)) return null;
    if (stageKey === 'chapter') {
      chapterResult = result;
      chapterCompleted = true;
    }
    const nextStage = getWorkflowRuntimeState(engineKey).recommendedStage;
    if (cycleServesSerialBatch && cycleBatchMatches() && serialState.remaining > 0) {
      serialState = recordSerialStageCompletion(serialState, {
        stageKey,
        nextStage,
        result
      });
      saveSerialState();
      if (!canContinueSerialExecution(serialState)) return null;
    }
    if (stageKey === 'maintenance' && chapterCompleted) break;
    stageKey = nextStage;
  }

  if (chapterResult) {
    $('output').value = chapterResult.output;
    lastRunResult = chapterResult;
    renderScore(chapterResult.review || chapterResult.score, chapterResult.reviewRawOutput || '', chapterResult.score?.stats);
    updateChapterSaveDock(chapterResult);
  }
  return chapterResult;
}
async function runExclusiveNovelExecution(task) {
  if (novelExecutionRouterBusy) return null;
  const busyToken = {};
  novelExecutionRouterBusy = busyToken;
  renderNovelExecutionRouter();
  try {
    return await task();
  } finally {
    // Only the token owner may release the guard: a project switch resets it
    // to false and a newer run holds its own token, so an epoch bump without
    // a project change can no longer leave the router locked forever.
    if (novelExecutionRouterBusy === busyToken) {
      novelExecutionRouterBusy = false;
      renderNovelExecutionRouter();
    }
  }
}
async function executeSelectedNovelEngine() {
  const executionProjectEpoch = novelProjectSessionEpoch;
  return await runExclusiveNovelExecution(async () => {
    try {
      if (selectedNovelRunMode === 'serial') {
        if (serialState.engineKey === selectedNovelEngine && serialState.remaining > 0 && ['failed', 'stopped'].includes(serialState.status)) {
          const retryingFailedChapter = serialState.status === 'failed';
          applySerialExecutionContext(serialState.context);
          serialState = resumeSerialExecution(serialState);
          saveSerialState();
          setStatus(retryingFailedChapter
            ? `正在恢复第 ${serialState.nextChapter} 章并重试，请稍候...`
            : `正在继续第 ${serialState.nextChapter} 章，请稍候...`);
          renderNovelExecutionRouter();
          return await runSerialChapters();
        }
        return await startSerialChapters(selectedNovelEngine);
      }
      if (selectedNovelEngine === 'automatic') {
        const result = await runAutomaticNovelPipelineForAction('writeCurrentChapter');
        await handleSingleChapterAutoSave(result, 'writeCurrentChapter');
        return result;
      }
      const result = await runLegacyNovelEngineChapterCycle(selectedNovelEngine);
      await handleSingleChapterAutoSave(result, result?.input?.novelAction || '');
      return result;
    } catch (error) {
      if (executionProjectEpoch !== novelProjectSessionEpoch) return null;
      setStatus(error.message, 'error');
      return null;
    }
  });
}
async function stopSelectedNovelExecution() {
  if (selectedNovelEngine === 'automatic' && currentNovelPipeline && ['pending', 'running'].includes(currentNovelPipeline.status)) {
    await stopAutomaticRealNovelPipeline();
  }
  if (serialState.active) {
    serialState = stopSerialExecution(serialState);
    saveSerialState();
    setStatus('连载已停止，可继续当前批次或切换引擎', 'ok');
  }
  renderNovelExecutionRouter();
}
function updateNovelWorkflowHub() {
  const installed = [];
  Object.entries(novelWorkflowDefinitions).forEach(([key, workflow]) => {
    const matched = findInstalledNovelWorkflowSkill(key);
    const isInstalled = Boolean(matched);
    const state = getWorkflowRuntimeState(key);
    if (!state.recommendedStage) state.recommendedStage = Object.keys(workflow.stages || {})[0] || '';
    if (isInstalled) installed.push(workflow.label);
    const card = document.querySelector(`[data-novel-workflow-card="${key}"]`);
    if (card) {
      card.classList.toggle('installed', isInstalled);
      card.classList.toggle('notInstalled', !isInstalled);
    }
    const badgeId = workflowBadgeId(key);
    if ($(badgeId)) $(badgeId).textContent = isInstalled ? '已安装' : '未安装';
    document.querySelectorAll(`[data-novel-workflow="${key}"]`).forEach(btn => {
      btn.disabled = !isInstalled;
      btn.title = isInstalled ? `按 ${workflow.label} 的当前阶段流程执行` : `${workflow.label} 尚未安装`;
    });
    updateNovelWorkflowTimeline(key);
  });
  if ($('novelWorkflowStatus')) {
    $('novelWorkflowStatus').textContent = installed.length
      ? `已接入 ${installed.join(' / ')}。现在不只是能点按钮，还会显示阶段进度、阶段里程碑和推荐下一步。`
      : '未安装 legacy long-novel 工作流。当前可直接使用项目内小说技能完成单章、续写、节奏诊断和返修。';
  }
  renderRealNovelPipeline();
}
async function runNovelWorkflowStage(workflowKey = '', stageKey = '') {
  const workflow = novelWorkflowDefinitions[workflowKey];
  const stage = workflow?.stages?.[stageKey];
  if (!workflow || !stage) return setStatus('未找到对应的长篇工作流阶段', 'error');
  const stageOwner = currentNovelProjectOperation('legacy-stage');
  if (!stageOwner) return null;
  if (stageKey === 'chapter' && !isNovelStructureConfirmedForCurrentTarget()) {
    const continuation = { kind: 'legacy-stage', workflowKey, stageKey: 'chapter' };
    const inspection = await checkNovelStructure(continuation);
    if (!currentNovelProjectOperationMatches(stageOwner)) return null;
    if (inspection?.confirmed) {
      mountNovelStructureContext(inspection.context);
      novelStructureGateState = {
        ...novelStructureGateState,
        status: 'confirmed',
        continuation
      };
      renderNovelStructureGate();
    } else {
      return inspection;
    }
  }
  const skillName = resolveNovelWorkflowSkillName(workflowKey);
  const matched = findInstalledNovelWorkflowSkill(workflowKey);
  if (!matched?.installed) return setStatus(`${workflow.label} 尚未安装，当前阶段无法执行`, 'error');
  const stageProjectEpoch = novelProjectSessionEpoch;
  const stageProjectPath = normalizeNovelProjectPath(stageOwner.projectPath);
  const nextStage = stage.nextStage || '';
  const workflowState = getWorkflowRuntimeState(workflowKey);
  const hasPersistedArtifacts = Object.values(workflowState.artifacts || {})
    .some(artifact => String(artifact?.content || '').trim());
  const workflowSourceReference = hasPersistedArtifacts
    ? { version: 1, kind: 'legacy-artifacts', workflowKey }
    : null;
  setNovelWorkflowState(workflowKey, {
    activeStage: stageKey,
    recommendedStage: stageKey,
    updatedAt: new Date().toISOString()
  });
  $('genre').value = 'novel';
  $('taskType').value = stage.taskType;
  syncCustomSelect($('genre'));
  syncCustomSelect($('taskType'));
  if ($('chapterGoal') && (!$('chapterGoal').value || stageKey !== 'chapter')) $('chapterGoal').value = stage.chapterGoal;
  if ($('targetLength')) $('targetLength').value = stage.targetLength;
  if ($('chapterLength') && stage.taskType === 'expand') $('chapterLength').value = stage.targetLength;
  if ($('brief')) {
    const baseBrief = $('brief').value.trim();
    const workflowHeader = `【长篇工作流】引擎：${workflow.label}｜阶段：${stage.label}`;
    const detail = `${workflowHeader}\n${stage.brief}`;
    $('brief').value = baseBrief && !baseBrief.includes(workflowHeader)
      ? `${detail}\n\n【用户补充要求】\n${baseBrief}`
      : detail;
  }
  selectPreset('novel');
  document.querySelectorAll('.skillCheck').forEach(cb => {
    cb.checked = !cb.disabled && cb.value === skillName;
  });
  updateSkillsSummary();
  setWorkspace('serial');
  setStatus(stage.status);
  const result = await run({
    taskType: stage.taskType,
    genre: 'novel',
    novelAction: `workflow:${workflowKey}:${stageKey}`,
    selectedSkills: [skillName],
    chapterGoal: $('chapterGoal')?.value || stage.chapterGoal,
    targetLength: stage.targetLength,
    ...(workflowSourceReference ? { projectSourceReference: workflowSourceReference } : {})
  });
  if (stageProjectEpoch !== novelProjectSessionEpoch
    || stageProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
    || !currentNovelProjectOperationMatches(stageOwner)) return null;
  if (!isSuccessfulNovelResult(result)) {
    setNovelWorkflowState(workflowKey, {
      activeStage: '',
      recommendedStage: stageKey,
      updatedAt: new Date().toISOString()
    });
    return null;
  }
  const persistedArtifact = await saveNovelWorkflowArtifact(workflowKey, stageKey, result, stageOwner);
  if (!persistedArtifact || !currentNovelProjectOperationMatches(stageOwner)) return null;
  if (persistedArtifact.projectSourceReference) {
    result.projectSourceReference = { ...persistedArtifact.projectSourceReference };
  }
  const autoMounted = applyNovelWorkflowAutoMount(workflowKey, stageKey);
  const autoMountRecord = autoMounted.length ? {
    workflowKey,
    stageKey,
    stageLabel: stage.label,
    createdAt: new Date().toISOString(),
    entries: autoMounted
  } : null;
  setNovelWorkflowState(workflowKey, {
    activeStage: '',
    lastCompletedStage: stageKey,
    recommendedStage: nextStage || stageKey,
    updatedAt: new Date().toISOString(),
    lastAutoMounted: autoMounted,
    lastAutoMountRecord: autoMountRecord
  });
  if (autoMounted.length) {
    setStatus(`${stage.label} 已完成，并已自动接力到 ${autoMounted.map(item => item.target).join(' / ')}`, 'ok');
  }
  return result;
}
function bindNovelWorkflowStageButtons() {
  document.querySelectorAll('[data-novel-workflow][data-stage]').forEach(btn => {
    btn.onclick = () => {
      const actionProjectEpoch = novelProjectSessionEpoch;
      const actionProjectPath = normalizeNovelProjectPath(currentNovelProjectIdentity());
      return runExclusiveNovelExecution(() => runNovelWorkflowStage(btn.dataset.novelWorkflow || '', btn.dataset.stage || ''))
        .catch(error => {
          if (actionProjectEpoch !== novelProjectSessionEpoch
            || actionProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())) return null;
          setStatus(error.message, 'error');
          return null;
        });
    };
  });
}
async function saveNovelWorkflowArtifact(workflowKey = '', stageKey = '', result = null, owner = null) {
  const workflow = novelWorkflowDefinitions[workflowKey];
  const stage = workflow?.stages?.[stageKey];
  const content = String(result?.output || '').trim();
  if (!workflow || !stage || !content) return null;
  const sourceReference = result?.projectSourceReference;
  if (sourceReference?.version !== 1 || sourceReference?.kind !== 'history-output' || !sourceReference?.id) {
    throw new Error('旧引擎阶段结果缺少服务端历史引用，已拒绝保存产物');
  }
  const artifactOwner = owner || currentNovelProjectOperation('legacy-artifact');
  if (!artifactOwner) return null;
  const state = getWorkflowRuntimeState(workflowKey);
  const persistence = await api('/api/novel-workflows', {
    method: 'POST',
    body: JSON.stringify({
      projectPath: artifactOwner.projectPath,
      projectId: artifactOwner.projectId,
      workflowKey,
      stageKey,
      projectSourceReference: sourceReference
    })
  });
  if (!currentNovelProjectOperationMatches(artifactOwner)) return null;
  const persistedArtifact = persistence.result?.artifacts?.[stageKey];
  if (!String(persistedArtifact?.content || '').trim()) {
    throw new Error('服务端未返回已保存的旧引擎阶段产物');
  }
  state.artifacts = {
    ...(state.artifacts || {}),
    [stageKey]: { ...persistedArtifact }
  };
  renderNovelWorkflowArtifactPanel(workflowKey);
  return persistence;
}
async function restoreNovelWorkflowArtifacts(projectPath = '', projectId = '', expectedProjectEpoch = novelProjectSessionEpoch) {
  const owner = createNovelProjectOperation({
    operation: 'legacy-artifact-restore',
    projectPath,
    projectId,
    projectEpoch: expectedProjectEpoch
  });
  const query = new URLSearchParams({ projectPath, projectId });
  const data = await api(`/api/novel-workflows?${query.toString()}`);
  if (!currentNovelProjectOperationMatches(owner)) return null;
  for (const [workflowKey, workflow] of Object.entries(novelWorkflowDefinitions)) {
    const state = getWorkflowRuntimeState(workflowKey);
    const artifacts = data.workflows?.[workflowKey] || {};
    const latest = Object.entries(artifacts)
      .filter(([stageKey, artifact]) => workflow.stages?.[stageKey] && artifact?.content)
      .sort((a, b) => String(b[1].createdAt || '').localeCompare(String(a[1].createdAt || '')))[0];
    state.activeStage = '';
    state.artifacts = artifacts;
    state.lastCompletedStage = latest?.[0] || '';
    state.recommendedStage = latest
      ? (workflow.stages[latest[0]]?.nextStage || latest[0])
      : (Object.keys(workflow.stages || {})[0] || '');
    state.updatedAt = latest?.[1]?.createdAt || '';
  }
  updateNovelWorkflowHub();
  return data.workflows || {};
}
async function requestNativePathPick(kind = 'directory') {
  const { path } = await api('/api/pick-path', { method:'POST', body: JSON.stringify({ kind }) });
  if (!path) {
    const error = new Error('已取消选择');
    error.name = 'AbortError';
    throw error;
  }
  return path;
}
function setPathInputValue(inputId, value = '') {
  if (!$(inputId)) return;
  $(inputId).value = value;
  $(inputId).dispatchEvent(new Event('change', { bubbles: true }));
}
async function pickLocalPath(kind = 'directory') {
  try {
    const selected = await requestNativePathPick(kind);
    if (!selected) return;
    setPathInputValue('localPath', selected);
    await readLocalPath({ autoBridge: true, silent: false });
  } catch (e) {
    if (/AbortError/i.test(e.name || e.message || '')) return;
    setStatus(e.message, 'error');
  }
}
async function pickChapterSaveRoot() {
  try {
    const selected = await requestNativePathPick('directory');
    if (!selected) return;
    setPathInputValue('chapterSaveRoot', selected);
    setStatus(`已选择保存目录：${selected}`, 'ok');
  } catch (e) {
    if (/AbortError/i.test(e.name || e.message || '')) return;
    setStatus(e.message, 'error');
  }
}
async function loadConfig() {
  const { config } = await api('/api/config');
  applyConfig(config);
  renderModelProfiles(config);
  loadObsidianSettingsStatus().catch(() => {});
}
function applyConfig(config = {}) {
  for (const [k, v] of Object.entries(config)) {
    const el = $(k);
    if (!el || k === 'modelProfiles') continue;
    if (el.type === 'checkbox') el.checked = Boolean(v);
    else el.value = v ?? '';
  }
  if ($('obsidianSyncEnabled')) $('obsidianSyncEnabled').checked = config.obsidianSyncEnabled !== false;
  const current = (config.modelProfiles || []).find(p => p.id === config.currentProfileId);
  if ($('profileName')) $('profileName').value = current?.name || config.profileName || config.model || '';
  currentModelProfileId = config.currentProfileId || current?.id || '';
  if (!modelProfiles.some(p => p.id === selectedProfileId)) selectedProfileId = '';
  applyNovelWorkflowPreferences(config.novelWorkflowPreferences || {});
}
function currentProfileFromForm() {
  return {
    id: creatingModelProfile ? undefined : (selectedProfileId || currentModelProfileId || undefined),
    name: $('profileName')?.value || $('model').value || '未命名 API',
    ...getConfig(true)
  };
}
function clearDiscoveredModels() {
  discoveredModels = [];
  discoveredModelQuery = '';
  if ($('modelDiscoveryPanel')) $('modelDiscoveryPanel').hidden = true;
  if ($('modelDiscoveryList')) $('modelDiscoveryList').innerHTML = '';
  if ($('modelDiscoveryCount')) $('modelDiscoveryCount').textContent = '尚未检测';
  if ($('modelSearch')) {
    $('modelSearch').value = '';
    $('modelSearch').hidden = false;
  }
}
function renderDiscoveredModels() {
  if (!$('modelDiscoveryPanel') || !$('modelDiscoveryList')) return;
  const filtered = discoveredModels.filter(model => model.toLowerCase().includes(discoveredModelQuery));
  const selectedModel = $('model')?.value || '';
  $('modelDiscoveryPanel').hidden = false;
  $('modelDiscoveryCount').textContent = discoveredModelQuery
    ? '找到 ' + filtered.length + ' / ' + discoveredModels.length + ' 个模型'
    : '检测到 ' + discoveredModels.length + ' 个模型';
  $('modelDiscoveryList').innerHTML = filtered.length
    ? filtered.map(model => '<button type="button" class="modelDiscoveryOption ' + (model === selectedModel ? 'active' : '') + '" data-discovered-model="' + escapeHtml(model) + '" role="option" aria-selected="' + (model === selectedModel ? 'true' : 'false') + '">' + escapeHtml(model) + '</button>').join('')
    : '<span class="modelDiscoveryEmpty">没有匹配的模型，可继续手动填写 Model。</span>';
}
function selectDiscoveredModel(model = '') {
  if (!model || !$('model')) return;
  $('model').value = model;
  renderDiscoveredModels();
  setConfigStatus('已选择 ' + model + '，点击“保存 API 配置”后生效', 'ok');
}
async function discoverModels() {
  const btn = $('discoverModels');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '检测中...';
  }
  clearDiscoveredModels();
  try {
    setConfigStatus('正在读取 API 可用模型...');
    const { models } = await api('/api/models/discover', {
      method: 'POST',
      body: JSON.stringify({ profile: currentProfileFromForm() })
    });
    discoveredModels = Array.isArray(models) ? models : [];
    renderDiscoveredModels();
    setConfigStatus('检测到 ' + discoveredModels.length + ' 个模型，选择后请保存配置', 'ok');
  } catch (error) {
    if ($('modelDiscoveryPanel')) $('modelDiscoveryPanel').hidden = false;
    if ($('modelDiscoveryCount')) $('modelDiscoveryCount').textContent = error.message;
    if ($('modelSearch')) $('modelSearch').hidden = true;
    if ($('modelDiscoveryList')) $('modelDiscoveryList').innerHTML = '<span class="modelDiscoveryEmpty">仍可在上方手动填写 Model。</span>';
    setConfigStatus(error.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '检测模型';
    }
  }
}
function renderModelProfiles(config = {}) {
  modelProfiles = config.modelProfiles || [];
  currentModelProfileId = config.currentProfileId || '';
  const current = modelProfiles.find(p => p.id === currentModelProfileId) || modelProfiles[0];
  const backupCount = Math.max(modelProfiles.length - 1, 0);
  if ($('currentModelBadge')) $('currentModelBadge').textContent = current ? `主 API：${current.name}${current.model ? ` · ${current.model}` : ''}` : '主 API：未配置';
  if ($('sidebarApiStatus')) $('sidebarApiStatus').textContent = current ? `${current.name || 'API'}${backupCount ? ` / 备用 ${backupCount}` : ''}` : '未配置';
  if (!$('modelProfiles')) return;
  if (!modelProfiles.length) {
    $('modelProfiles').innerHTML = '<p>还没有 API 配置。填写 Model、Base URL、API Key 后保存为主 API。</p>';
    updateModelEditorState();
    return;
  }
  const profileButtons = modelProfiles.map((p, index) => {
    const isSelected = p.id === selectedProfileId;
    const isCurrent = p.id === currentModelProfileId;
    return `
    <div class="modelProfileRow">
      <button type="button" class="modelProfile ${isSelected ? 'active' : ''} ${isCurrent ? 'current' : ''}" data-profile-id="${escapeHtml(p.id)}" aria-pressed="${isSelected ? 'true' : 'false'}">
        <span><b>${escapeHtml(p.name || '未命名 API')}</b><small>OpenAI 兼容 API${p.provider ? ` · ${escapeHtml(p.provider)}` : ''}${p.model ? ` · ${escapeHtml(p.model)}` : ''}</small></span>
        <span class="modelProfileTools">
          <em>${isCurrent ? '主 API' : `备用 ${index}`}</em>
          <span class="modelProfileMoveGroup" aria-label="调整 API 顺序">
            <span role="button" tabindex="0" class="modelProfileMove ${index === 0 ? 'disabled' : ''}" data-profile-move="up" data-profile-id="${escapeHtml(p.id)}" aria-disabled="${index === 0 ? 'true' : 'false'}">↑</span>
            <span role="button" tabindex="0" class="modelProfileMove ${index === modelProfiles.length - 1 ? 'disabled' : ''}" data-profile-move="down" data-profile-id="${escapeHtml(p.id)}" aria-disabled="${index === modelProfiles.length - 1 ? 'true' : 'false'}">↓</span>
          </span>
        </span>
      </button>
      <button type="button" class="modelProfileDelete" data-profile-delete="${escapeHtml(p.id)}" aria-label="删除 API 配置：${escapeHtml(p.name || '未命名 API')}" title="删除此 API 配置">×</button>
    </div>`;
  }).join('');
  const currentLabel = current
    ? `OpenAI 兼容 API · ${escapeHtml(current.model || current.provider || '未填写模型')}`
    : '未配置主 API';
  $('modelProfiles').innerHTML = `
    <div class="modelCurrentCard">
      <p class="cardLabel">Primary API</p>
      <strong>${escapeHtml(current?.name || '未配置主 API')}</strong>
      <span>${currentLabel}</span>
    </div>
    <details class="modelProfilePicker" open>
      <summary><b>备用 API 池</b><span>${Math.max(modelProfiles.length - 1, 0)} 个备用 / ${modelProfiles.length} 个配置</span></summary>
      <div class="modelProfileList">${profileButtons}</div>
    </details>`;
  updateModelEditorState();
}
function updateModelEditorState() {
  const selected = modelProfiles.find(p => p.id === selectedProfileId) || null;
  if ($('modelEditorTitle')) $('modelEditorTitle').textContent = creatingModelProfile ? '正在新增 API' : (selected ? `正在编辑：${selected.name}` : '当前配置表单');
  if ($('modelEditorMeta')) $('modelEditorMeta').textContent = creatingModelProfile
    ? '新 API 配置 · 尚未保存'
    : (selected
      ? `OpenAI 兼容 API · ${selected.model || selected.provider || '未填写模型信息'}`
      : '仅接入 OpenAI 兼容 API。当前配置会作为主 API，其它配置作为备用 API。');
  if ($('saveModelProfile')) $('saveModelProfile').textContent = creatingModelProfile ? '保存新 API' : '保存 API 配置';
  if ($('useModelProfile')) {
    $('useModelProfile').disabled = !selectedProfileId || selectedProfileId === currentModelProfileId;
    $('useModelProfile').title = !selectedProfileId ? '请先从左侧选择一个配置' : (selectedProfileId === currentModelProfileId ? '该配置已经是主 API' : '将左侧选中的配置设为主 API');
  }
  if ($('deleteModelProfile')) {
    $('deleteModelProfile').disabled = !selectedProfileId;
    $('deleteModelProfile').title = !selectedProfileId ? '请先从左侧选择一个配置' : '删除左侧选中的配置';
  }
}
function editModelProfile(id) {
  const profile = modelProfiles.find(p => p.id === id);
  if (!profile) return;
  clearDiscoveredModels();
  creatingModelProfile = false;
  selectedProfileId = id;
  if ($('profileName')) $('profileName').value = profile.name || '';
  for (const key of ['engine','provider','model','baseUrl','apiKey','temperature']) if ($(key)) $(key).value = profile[key] ?? '';
  renderModelProfiles({ modelProfiles, currentProfileId: currentModelProfileId });
  setConfigStatus(`已载入 API 配置：${profile.name}`, 'ok');
}
function addModelProfile() {
  clearDiscoveredModels();
  creatingModelProfile = true;
  selectedProfileId = '';
  for (const key of ['profileName','provider','model','baseUrl','apiKey']) if ($(key)) $(key).value = '';
  if ($('engine')) $('engine').value = 'api';
  if ($('temperature')) $('temperature').value = '0.7';
  renderModelProfiles({ modelProfiles, currentProfileId: currentModelProfileId });
  const editor = document.querySelector('.modelEditorAdvanced');
  if (editor) editor.open = true;
  if ($('profileName')) $('profileName').focus();
  setConfigStatus('已准备添加新的 API 配置', 'ok');
}
function bindModelProfileList() {
  if (!$('modelProfiles') || $('modelProfiles').dataset.bound === 'true') return;
  $('modelProfiles').dataset.bound = 'true';
  $('modelProfiles').addEventListener('click', (event) => {
    const remove = event.target.closest('[data-profile-delete]');
    if (remove) {
      event.preventDefault();
      event.stopPropagation();
      deleteModelProfile(remove.dataset.profileDelete || '');
      return;
    }
    const move = event.target.closest('[data-profile-move]');
    if (move) {
      event.preventDefault();
      event.stopPropagation();
      if (move.getAttribute('aria-disabled') === 'true') return;
      reorderModelProfile(move.dataset.profileId || '', move.dataset.profileMove || 'up');
      return;
    }
    const btn = event.target.closest('[data-profile-id]');
    if (!btn) return;
    editModelProfile(btn.dataset.profileId || '');
  });
  $('modelProfiles').addEventListener('keydown', (event) => {
    const move = event.target.closest('[data-profile-move]');
    if (!move || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    if (move.getAttribute('aria-disabled') === 'true') return;
    reorderModelProfile(move.dataset.profileId || '', move.dataset.profileMove || 'up');
  });
}
async function saveModelProfile() {
  setConfigStatus('保存模型配置中...');
  const { config } = await api('/api/config', { method: 'POST', body: JSON.stringify({ action: 'upsertProfile', profile: currentProfileFromForm() }) });
  creatingModelProfile = false;
  applyConfig(config);
  renderModelProfiles(config);
  setConfigStatus('API 配置已保存并设为主 API', 'ok');
}
async function testModelProfile() {
  const btn = $('testModelProfile');
  if (btn) btn.disabled = true;
  try {
    setConfigStatus('正在测试 API 连通性...');
    const { result } = await api('/api/test-api', { method: 'POST', body: JSON.stringify({ profile: currentProfileFromForm() }) });
    setConfigStatus(`API 连通正常：${result?.model || $('model')?.value || '当前模型'}，返回：Success`, 'ok');
  } catch (e) {
    setConfigStatus(e.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}
async function useModelProfile() {
  if (!selectedProfileId) return setConfigStatus('请先从列表选择一个模型配置', 'error');
  const { config } = await api('/api/config', { method: 'POST', body: JSON.stringify({ action: 'selectProfile', profileId: selectedProfileId }) });
  applyConfig(config);
  renderModelProfiles(config);
  setConfigStatus('已设为主 API', 'ok');
}
async function reorderModelProfile(profileId, direction) {
  if (!profileId) return;
  setConfigStatus('调整 API 顺序中...');
  const { config } = await api('/api/config', { method: 'POST', body: JSON.stringify({ action: 'reorderProfile', profileId, direction }) });
  applyConfig(config);
  selectedProfileId = profileId;
  renderModelProfiles(config);
  setConfigStatus(direction === 'down' ? '已下移 API' : '已上移 API', 'ok');
}
function closeModelProfileDeleteDialog() {
  const dialog = $('modelProfileDeleteDialog');
  if (dialog?.open) dialog.close();
  pendingModelProfileDeleteId = '';
}
function deleteModelProfile(profileId = selectedProfileId) {
  if (deletingModelProfileId) return setConfigStatus('正在删除 API，请稍候...', 'error');
  if (!profileId) return setConfigStatus('请先从列表选择一个模型配置', 'error');
  const profile = modelProfiles.find(p => p.id === profileId);
  if (!profile) return setConfigStatus('未找到要删除的 API 配置', 'error');
  const profileName = profile.name || '未命名 API';
  const dialog = $('modelProfileDeleteDialog');
  if (!dialog || typeof dialog.showModal !== 'function') {
    return setConfigStatus('当前浏览器无法打开删除确认框，请刷新页面后重试', 'error');
  }
  const deleteTitle = modelProfiles.length === 1
    ? `删除唯一 API“${profileName}”？`
    : (profileId === currentModelProfileId
      ? `删除主 API“${profileName}”？`
      : `删除 API“${profileName}”？`);
  const deleteMessage = modelProfiles.length === 1
    ? '删除后将没有可用 API，模型调用会停止。此操作无法撤销。'
    : (profileId === currentModelProfileId
      ? '删除后将自动使用下一个备用 API。此操作无法撤销。'
      : '此操作无法撤销。');
  pendingModelProfileDeleteId = profileId;
  $('modelProfileDeleteTitle').textContent = deleteTitle;
  $('modelProfileDeleteMessage').textContent = deleteMessage;
  if (!dialog.open) dialog.showModal();
  $('cancelModelProfileDelete')?.focus();
}
async function confirmModelProfileDeletion() {
  if (deletingModelProfileId) return;
  const profileId = pendingModelProfileDeleteId;
  const profile = modelProfiles.find(p => p.id === profileId);
  closeModelProfileDeleteDialog();
  if (!profileId || !profile) return setConfigStatus('未找到要删除的 API 配置', 'error');
  const profileName = profile.name || '未命名 API';
  deletingModelProfileId = profileId;
  setConfigStatus(`正在删除 API：${profileName}...`);
  try {
    const { config } = await api('/api/config', { method: 'POST', body: JSON.stringify({ action: 'removeProfile', profileId: profileId }) });
    const shouldLoadCurrent = !creatingModelProfile && profileId === (selectedProfileId || currentModelProfileId);
    if (profileId === selectedProfileId) selectedProfileId = '';
    if (shouldLoadCurrent) {
      clearDiscoveredModels();
      applyConfig(config);
    }
    renderModelProfiles(config);
    setConfigStatus(`已删除 API：${profileName}`, 'ok');
  } catch (error) {
    setConfigStatus(error.message, 'error');
  } finally {
    deletingModelProfileId = '';
  }
}
function updateSkillsSummary() {
  const summary = $('skillsSummary');
  if (!summary) return;
  const checked = [...document.querySelectorAll('.skillCheck:checked')];
  const installed = allSkills.filter(s => s.installed).length;
  if ($('sidebarSkillsStatus')) $('sidebarSkillsStatus').textContent = `${installed}/${allSkills.length || installed} 已安装`;
  const labels = checked.map(cb => cb.dataset.name || cb.value).slice(0, 6);
  const extra = checked.length > labels.length ? ` +${checked.length - labels.length}` : '';
  const selectedText = labels.length ? labels.map(escapeHtml).join(' / ') + extra : '未选择技能，系统会按任务类型自动选择默认能力';
  summary.innerHTML = `
    <span><b>${checked.length}</b><small>已选技能</small></span>
    <span><b>${installed}</b><small>可用技能</small></span>
    <em>${selectedText}</em>`;
}
function setSkillsCollapsed(collapsed = true) {
  const panel = $('skillsPanel');
  const toggle = $('toggleSkillsPanel');
  if (!panel) return;
  panel.classList.toggle('collapsed', collapsed);
  if (toggle) {
    toggle.textContent = collapsed ? '展开技能库' : '收起技能库';
    toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
}
function initSkillsPanelToggle() {
  const toggle = $('toggleSkillsPanel');
  if (!toggle) return;
  toggle.onclick = () => setSkillsCollapsed(!$('skillsPanel')?.classList.contains('collapsed'));
  setSkillsCollapsed(true);
}
function renderSkillCard(s) {
  return `
    <div class="skill ${s.installed ? 'installed' : 'missing'}">
      <label><input class="skillCheck" type="checkbox" value="${escapeHtml(s.runName || s.name)}" data-name="${escapeHtml(s.name)}" ${s.installed ? '' : 'disabled'} /> <span>${escapeHtml(s.name)}${s.runName && s.runName !== s.name ? ` <small>(${escapeHtml(s.runName)})</small>` : ''}</span></label>
      <div class="skillMeta">
        <span class="skillStatus">${escapeHtml(s.status || (s.installed ? '可用' : '未导入'))}</span>
        <span class="skillPath">${escapeHtml(s.path || '推荐项：尚未在 .hermes/skills 中导入')}</span>
      </div>
      <p>${escapeHtml(s.description || '')}</p>
    </div>`;
}
const realNovelPipelineStatusLabels = {
  pending: '未开始',
  running: '执行中',
  awaiting_confirmation: '待确认',
  confirmed: '已确认',
  failed: '失败',
  blocked: '硬冲突',
  completed: '已完成'
};
function realNovelPipelineStageState(stageKey) {
  if (!currentNovelPipeline) return { status: 'pending', output: '', error: '' };
  return currentNovelPipeline.stages?.[stageKey] || { status: 'pending', output: '', error: '' };
}
function renderRealNovelPipelineMount(mount) {
  const byName = new Map();
  allSkills.forEach(skill => {
    byName.set(skill.name, skill);
    byName.set(skill.runName || skill.name, skill);
  });
  mount.innerHTML = novelSkillPipelineStages.map(stage => {
    const stageState = realNovelPipelineStageState(stage.key);
    const visibleSkills = stage.skills.slice(0, 2);
    const hiddenSkills = stage.skills.slice(visibleSkills.length);
    const chips = visibleSkills.map(name => {
      const installed = byName.get(name)?.installed;
      return `<span class="skillStageChip ${installed ? 'ready' : 'missing'}" data-fiction-skill="${escapeHtml(name)}">${escapeHtml(name)}</span>`;
    }).join('');
    const moreChip = hiddenSkills.length
      ? `<span class="skillStageChip skillStageChipMore" title="${escapeHtml(hiddenSkills.join(' / '))}">+${hiddenSkills.length}</span>`
      : '';
    return `
      <article class="skillStage" data-real-pipeline-stage="${stage.key}" data-pipeline-status="${escapeHtml(stageState.status || 'pending')}">
        <div class="skillStageTitle">
          <strong>${escapeHtml(stage.label)}</strong>
          <small data-real-pipeline-status>${escapeHtml(realNovelPipelineStatusLabels[stageState.status] || stageState.status || '未开始')}</small>
        </div>
        <p>${escapeHtml(stage.summary)}</p>
        <div class="skillStageChips">${chips}${moreChip}</div>
      </article>`;
  }).join('');
}
function renderSkillOrchestrationMount(mount) {
  const compact = mount.id === 'serialSkillOrchestrationFlow';
  if (compact) return renderRealNovelPipelineMount(mount);
  const byName = new Map();
  allSkills.forEach(skill => {
    byName.set(skill.name, skill);
    byName.set(skill.runName || skill.name, skill);
  });
  mount.innerHTML = novelSkillPipelineStages.map(stage => {
    const visibleSkills = compact ? stage.skills.slice(0, 2) : stage.skills;
    const hiddenSkills = compact ? stage.skills.slice(visibleSkills.length) : [];
    const chips = visibleSkills.map(name => {
      const skill = byName.get(name);
      const installed = skill?.installed;
      return `<span class="skillStageChip ${installed ? 'ready' : 'missing'}" data-fiction-skill="${escapeHtml(name)}">${escapeHtml(name)}</span>`;
    }).join('');
    const moreChip = hiddenSkills.length
      ? `<span class="skillStageChip skillStageChipMore" title="${escapeHtml(hiddenSkills.join(' / '))}">+${hiddenSkills.length}</span>`
      : '';
    const ready = stage.skills.filter(name => byName.get(name)?.installed).length;
    return `
      <article class="skillStage ${ready === stage.skills.length ? 'ready' : 'partial'}">
        <div class="skillStageTitle">
          <strong>${escapeHtml(stage.label)}</strong>
          <small>${ready}/${stage.skills.length}</small>
        </div>
        <p>${escapeHtml(stage.summary)}</p>
        <div class="skillStageChips">${chips}${moreChip}</div>
      </article>`;
  }).join('');
}
function renderSkillOrchestration() {
  ['skillOrchestrationFlow', 'serialSkillOrchestrationFlow'].forEach(id => {
    const mount = $(id);
    if (mount) renderSkillOrchestrationMount(mount);
  });
}

function currentNovelProjectIdentity() {
  return String(
    localImportResult?.projectInfo?.projectRoot
      || (localImportResult?.kind === 'directory' ? localImportResult.path : '')
      || serialState.projectPath
      || currentNovelPipeline?.projectPath
      || currentNovelPipeline?.inputSnapshot?.projectPath
      || ''
  ).trim();
}
function currentNovelProjectId() {
  return String(
    localImportResult?.projectInfo?.projectId
      || currentWebnovelProjectInfo?.projectId
      || serialState.projectId
      || currentNovelPipeline?.projectId
      || currentNovelPipeline?.inputSnapshot?.projectId
      || ''
  ).trim().toLowerCase();
}
function currentNovelProjectOperation(operation = 'novel-project-operation') {
  const projectId = currentNovelProjectId();
  if (!projectId) {
    setStatus('请重新读取小说项目目录以确认项目身份', 'error');
    return null;
  }
  try {
    return createNovelProjectOperation({
      operation,
      projectPath: currentNovelProjectIdentity(),
      projectId,
      projectEpoch: novelProjectSessionEpoch
    });
  } catch (error) {
    setStatus('请先在项目记忆中读取小说项目目录', 'error');
    return null;
  }
}
function currentNovelProjectOperationMatches(owner = null) {
  return novelProjectOperationMatches(owner, {
    projectPath: currentNovelProjectIdentity(),
    projectId: currentNovelProjectId(),
    projectEpoch: novelProjectSessionEpoch
  });
}
function realNovelPipelinePayload() {
  const projectPath = currentNovelProjectIdentity();
  const projectId = currentNovelProjectId();
  if (!projectPath || !projectId) throw new Error('请先在项目记忆中重新读取小说项目目录');
  const projectSourceReference = novelProjectSourceReferenceFromResult(lastRunResult, { projectPath, projectId });
  const serialBatch = selectedNovelRunMode === 'serial' && serialState.remaining > 0
    ? {
        id: serialState.batchId || '',
        total: serialState.total || serialState.remaining,
        remaining: serialState.remaining,
        nextChapter: serialState.nextChapter,
        autoSave: serialState.autoPolishSave !== false
      }
    : null;
  return {
    executionMode: 'automatic',
    projectPath,
    projectId,
    chapterSaveRoot: $('chapterSaveRoot')?.value || '',
    title: $('title')?.value || '未命名小说',
    chapterNumber: $('chapterNumber')?.value || '1',
    targetLength: $('chapterLength')?.value || $('targetLength')?.value || '8000',
    rhythmProfile: $('rhythmProfile')?.value || 'connected',
    chapterGoal: $('chapterGoal')?.value || '',
    audience: $('audience')?.value || '',
    tone: $('tone')?.value || '',
    brief: $('brief')?.value || '',
    sourceText: $('sourceText')?.value || '',
    ...(projectSourceReference ? { projectSourceReference } : {}),
    serialBatch,
    autoSaveChapter: selectedNovelRunMode === 'serial'
      ? serialState.autoPolishSave !== false
      : $('singleChapterAutoSave')?.checked === true
  };
}
function setCurrentNovelPipeline(pipeline) {
  currentNovelPipeline = pipeline || null;
  if (pipeline?.id) {
    sessionStorage.setItem('writingStudio.realNovelPipelineId', pipeline.id);
    if (pipeline.projectPath) {
      sessionStorage.setItem('writingStudio.realNovelProjectPath', pipeline.projectPath);
    }
    const pipelineProjectId = String(pipeline.projectId || pipeline.inputSnapshot?.projectId || '').trim();
    if (pipelineProjectId) {
      sessionStorage.setItem('writingStudio.realNovelProjectId', pipelineProjectId);
    }
    if (serialState.engineKey === 'automatic'
      && serialState.remaining > 0
      && serialState.pipelineId !== pipeline.id
      && novelPipelineMatchesProject(pipeline, serialState.projectPath, serialState.projectId)) {
      serialState = { ...serialState, pipelineId: pipeline.id };
      saveSerialState();
    }
  }
  renderRealNovelPipeline();
  return currentNovelPipeline;
}
async function requestRealNovelPipeline(path, options = {}) {
  const {
    adoptPipeline = true,
    expectedProjectPath = currentNovelProjectIdentity(),
    expectedProjectId = currentNovelProjectId(),
    expectedProjectEpoch = novelProjectSessionEpoch,
    ...fetchOptions
  } = options;
  const pipelineIdRequest = /^\/api\/novel-pipelines\/[^/?]+(?:\/(?:execute|confirm|retry|reverify|auto-run|stop|serial-batch))?(?:\?|$)/.test(path)
    && !/^\/api\/novel-pipelines\/recoverable(?:[/?]|$)/.test(path);
  if (pipelineIdRequest && (!String(expectedProjectPath || '').trim() || !String(expectedProjectId || '').trim())) {
    throw new Error('访问小说流水线前必须先读取当前项目目录并确认项目身份');
  }
  const separator = path.includes('?') ? '&' : '?';
  const requestPath = pipelineIdRequest
    ? `${path}${separator}projectPath=${encodeURIComponent(expectedProjectPath)}&projectId=${encodeURIComponent(expectedProjectId)}`
    : path;
  const response = await fetch(requestPath, { headers: { 'Content-Type': 'application/json' }, ...fetchOptions });
  const data = await response.json().catch(() => ({}));
  if (data.pipeline && adoptPipeline) {
    const expected = normalizeNovelProjectPath(expectedProjectPath);
    const current = normalizeNovelProjectPath(currentNovelProjectIdentity());
    if (expectedProjectEpoch !== novelProjectSessionEpoch
      || expected !== current
      || String(expectedProjectId || '') !== currentNovelProjectId()
      || (expected && !novelPipelineMatchesProject(data.pipeline, expectedProjectPath, expectedProjectId))) {
      const error = new Error('项目已切换，已忽略上一项目的任务响应');
      error.code = 'STALE_NOVEL_PROJECT_RESPONSE';
      throw error;
    }
    setCurrentNovelPipeline(data.pipeline);
  }
    if (response.status === 202) return data;
  if (!response.ok) {
    restoreNovelStructureGateFromServerResponse(data, {
      projectPath: expectedProjectPath,
      projectId: expectedProjectId,
      projectEpoch: expectedProjectEpoch
    });
    const error = new Error(data.error || response.statusText);
    error.code = data.code || '';
    error.data = data;
    if (error.code === 'NOVEL_PIPELINE_ARTIFACT_INVALID'
      && (!data.pipeline?.id || data.pipeline.id === currentNovelPipeline?.id)) {
      clearCurrentNovelPipeline();
    }
    throw error;
  }
  return data;
}
function restoreNovelStructureGateFromServerResponse(data = {}, expectedTarget = {}) {
  const structureGate = data?.structureGate;
  if (!['NOVEL_STRUCTURE_REQUIRED', 'NOVEL_STRUCTURE_CONFIRMATION_REQUIRED'].includes(structureGate?.code)) return false;
  const currentTarget = currentNovelStructureTarget();
  const expectedProjectPath = String(expectedTarget.projectPath || currentTarget.projectPath || '').trim();
  const expectedProjectId = String(expectedTarget.projectId || currentTarget.projectId || '').trim();
  const expectedChapterNumber = Number(
    structureGate.inspection?.chapterNumber
      || expectedTarget.chapterNumber
      || currentTarget.chapterNumber
      || 1
  );
  if ((expectedTarget.projectEpoch !== undefined && expectedTarget.projectEpoch !== novelProjectSessionEpoch)
    || normalizeNovelProjectPath(expectedProjectPath) !== normalizeNovelProjectPath(currentTarget.projectPath)
    || expectedProjectId !== currentTarget.projectId
    || expectedChapterNumber !== currentTarget.chapterNumber) return false;
  novelStructureGateState = {
    ...currentTarget,
    status: structureGate.code === 'NOVEL_STRUCTURE_CONFIRMATION_REQUIRED' ? 'ready' : 'missing',
    inspection: structureGate.inspection || null,
    error: data.error || '',
    continuation: novelStructureGateState.continuation || null
  };
  renderNovelStructureGate();
  setWorkspace('serial');
  return true;
}
function stopRealNovelPipelineRefresh() {
  if (realNovelPipelineRefreshTimer) clearTimeout(realNovelPipelineRefreshTimer);
  realNovelPipelineRefreshTimer = null;
}
function scheduleRealNovelPipelineRefresh(failureCount = 0) {
  stopRealNovelPipelineRefresh();
  const refreshDelay = typeof novelPipelineRefreshDelay === 'function'
    ? novelPipelineRefreshDelay(failureCount)
    : Math.min(12_000, 1_500 * (2 ** failureCount));
  if (refreshDelay === null) return;
  const pipelineId = currentNovelPipeline?.id;
  const refreshProjectPath = currentNovelProjectIdentity();
  const refreshProjectId = currentNovelProjectId();
  const refreshProjectEpoch = novelProjectSessionEpoch;
  if (!pipelineId || !refreshProjectPath || !refreshProjectId) return;
  const refreshStillCurrent = () => refreshProjectEpoch === novelProjectSessionEpoch
    && normalizeNovelProjectPath(refreshProjectPath) === normalizeNovelProjectPath(currentNovelProjectIdentity())
    && refreshProjectId === currentNovelProjectId()
    && currentNovelPipeline?.id === pipelineId;
  realNovelPipelineRefreshTimer = setTimeout(async () => {
    realNovelPipelineRefreshTimer = null;
    if (!refreshStillCurrent()) return;
    try {
      const data = await requestRealNovelPipeline(`/api/novel-pipelines/${encodeURIComponent(pipelineId)}`, {
        adoptPipeline: false,
        expectedProjectPath: refreshProjectPath,
        expectedProjectId: refreshProjectId,
        expectedProjectEpoch: refreshProjectEpoch
      });
      if (!refreshStillCurrent()) return;
      if (data.pipeline) {
        if (data.pipeline.id !== pipelineId || !novelPipelineMatchesProject(data.pipeline, refreshProjectPath, refreshProjectId)) {
          throw new Error('流水线状态响应与当前项目不匹配');
        }
        setCurrentNovelPipeline(data.pipeline);
      }
      const status = data.pipeline?.status || '';
        if (data.structureGate) {
          restoreNovelStructureGateFromServerResponse(data, {
            projectPath: refreshProjectPath,
            projectId: refreshProjectId,
            projectEpoch: refreshProjectEpoch
          });
          if (refreshStillCurrent()) {
            realNovelPipelineBusy = false;
            renderRealNovelPipeline();
          }
          return;
        }
        if (data.error && ['failed', 'blocked', 'stopped'].includes(status) && refreshStillCurrent()) {
          setStatus(data.error, 'error');
        }
        if (['completed', 'failed', 'blocked', 'stopped'].includes(status) && refreshStillCurrent()) {
          realNovelPipelineBusy = false;
          renderRealNovelPipeline();
        }
      if (!refreshStillCurrent()) return;
      // A reload can observe completion before the original auto-run request returns.
      if (status === 'completed' && !realNovelPipelineBusy) {
        try {
          await handoffRealNovelPipelineResult(refreshProjectPath, refreshProjectId, refreshProjectEpoch);
          if (!refreshStillCurrent()) return;
          if (serialState.active
            && serialExecutionMatchesPipeline(serialState, currentNovelPipeline)
            && lastRunResult?.output) {
            serialState = prepareSerialResultForSave(serialState, lastRunResult);
            saveSerialState();
            if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `第 ${serialState.nextChapter} 章已恢复，请确认保存或跳过后继续下一章`;
          }
        } catch (error) {
          if (!refreshStillCurrent()) return;
          setStatus(error.message, 'error');
        }
        return;
      }
      if (['completed', 'failed', 'blocked', 'stopped'].includes(status)) return;
      if (realNovelPipelineBusy || status === 'running' || status === 'pending') {
        scheduleRealNovelPipelineRefresh();
      }
    } catch (error) {
      if (!refreshStillCurrent()) return;
      const pipelineStillRunning = ['running', 'pending'].includes(currentNovelPipeline?.status);
      if (!realNovelPipelineBusy && !pipelineStillRunning) return;
      const nextRefreshDelay = typeof novelPipelineRefreshDelay === 'function'
        ? novelPipelineRefreshDelay(failureCount + 1)
        : (failureCount + 1 >= 6 ? null : Math.min(12_000, 1_500 * (2 ** (failureCount + 1))));
      if (nextRefreshDelay === null) {
        setStatus(`流水线状态刷新失败：${error?.message || '网络连接失败'}。请检查服务后手动重试。`, 'error');
        return;
      }
      scheduleRealNovelPipelineRefresh(failureCount + 1);
    }
  }, refreshDelay);
}
function realNovelPipelineArtifactStage() {
  if (!currentNovelPipeline) return null;
  if (currentNovelPipeline.awaitingConfirmation) return currentNovelPipeline.awaitingConfirmation;
  if (['failed', 'blocked'].includes(currentNovelPipeline.status)) return currentNovelPipeline.currentStage || currentNovelPipeline.nextStage;
  return ['settle', 'revision', 'review', 'draft', 'outline', 'architecture', 'init']
    .find(stage => currentNovelPipeline.stages?.[stage]?.output) || null;
}
function renderNovelStateLedger(pipeline, stage) {
  const panel = $('novelStateLedger');
  const content = $('novelStateLedgerText');
  if (!panel || !content) return;
  panel.hidden = !pipeline;
  const selected = [stage, 'settle', 'revision', 'review', 'draft'].find(key => pipeline?.stages?.[key]?.stateLedger);
  const ledger = pipeline?.stages?.[selected]?.stateLedger;
  if (!ledger) { content.textContent = '此结果未记录状态变化账本；新执行的写章、审查、返修或沉淀会保存。'; return; }
  const labels = { draft: '写章', review: '审查', revision: '返修', settle: '沉淀' };
  const lines = [`${labels[selected] || ''}阶段记录。历史只覆盖本次已扫描的记忆；未注明的日期不推断，事件证据不等于所有角色都知道。`];
  const omitted = (ledger.omittedEvents || 0) + (ledger.currentOmittedEvents || 0);
  if (omitted) lines.push(`${omitted} 条事件因展示预算未展示，原始记录仍在来源文件；替代编号可能指向未展示事件。`);
  lines.push(...(ledger.scanNotices || []));
  const date = value => Number.isInteger(value) ? `第${value}章` : '未注明';
  for (const [label, events] of [['写作前历史', ledger.events || []], ['本次沉淀', ledger.currentEvents || []]]) {
    if (!events.length) continue;
    lines.push(`\n${label}`);
    for (const event of events) {
      lines.push(`${event.kind === 'knowledge' ? '角色知情' : '世界状态'} · ${event.subject} · ${event.aspect} → ${event.value}${event.conflict ? '【同章来源冲突】' : ''}`,
        `记录 ${date(event.recordedChapter)}；发生 ${date(event.occurredChapter)}；获知 ${date(event.learnedChapter)}`,
        `证据：${event.evidence}`, `来源：${(event.sources || []).map(source => source.relativePath).join('；')}`,
        `编号：${event.id}；替代：${event.supersedes?.join('、') || '无已载入前序记录'}`, '');
    }
  }
  if (!(ledger.events?.length || ledger.currentEvents?.length)) lines.push('本次没有可用的结构化状态事件；不代表故事中没有发生变化。');
  content.textContent = lines.join('\n');
}

function renderNovelContextChecklist(pipeline, stage) {
  const panel = $('novelContextChecklist');
  const content = $('novelContextChecklistText');
  if (!panel || !content) return;
  panel.hidden = !pipeline;
  const selected = [stage, 'revision', 'review', 'draft'].find(key => pipeline?.stages?.[key]?.contextManifest?.promptBlock);
  const manifest = pipeline?.stages?.[selected]?.contextManifest;
  const label = { draft: '写章', review: '审查', revision: '返修' }[selected] || '';
  content.textContent = manifest
    ? `${label}阶段首次请求的写作依据；后续续写或纠错可能补充材料。\n\n${manifest.promptBlock}`
    : '此记录尚未记录本章上下文清单；新执行的写章、审查或返修阶段会生成。';
}

function renderRealNovelPipeline() {
  const mount = $('serialSkillOrchestrationFlow');
  if (mount) renderRealNovelPipelineMount(mount);
  const action = $('realNovelPipelinePrimaryAction');
  const stopAction = $('realNovelPipelineStopAction');
  const status = $('novelWorkflowStatus');
  const artifact = $('realNovelPipelineArtifact');
  const artifactTitle = $('realNovelPipelineArtifactTitle');
  const artifactMeta = $('realNovelPipelineArtifactMeta');
  if (!action || !status || !artifact) return;
  action.disabled = realNovelPipelineBusy || currentNovelPipeline?.status === 'running' || currentNovelPipeline?.status === 'completed';
  if (stopAction) {
    stopAction.hidden = !currentNovelPipeline || !['pending', 'running'].includes(currentNovelPipeline.status);
    stopAction.disabled = Boolean(currentNovelPipeline?.stopRequested);
    stopAction.textContent = currentNovelPipeline?.stopRequested ? '正在停止...' : '停止自动编排';
  }
  if (!currentNovelPipeline) {
    renderNovelStateLedger(null, null);
    renderNovelContextChecklist(null, null);
    action.textContent = '开始自动技能链';
    status.textContent = '尚未启动。开始后将自动完成立项校验、架构检查、当前章纲、写章、审查、返修和沉淀。';
    artifact.textContent = '尚未创建服务端七阶段流水线。';
    artifactTitle.textContent = '阶段产物';
    artifactMeta.textContent = '开始后，这里显示当前阶段产物。';
    renderNovelExecutionRouter();
    return;
  }
  const pipeline = currentNovelPipeline;
  const stageLabels = { init: '立项', architecture: '架构', outline: '章纲', draft: '写章', review: '审查', revision: '返修', settle: '沉淀' };
  const artifactStage = realNovelPipelineArtifactStage();
  const artifactState = artifactStage ? pipeline.stages?.[artifactStage] : null;
  renderNovelContextChecklist(pipeline, artifactStage);
  renderNovelStateLedger(pipeline, artifactStage);
  const publicationAssessment = pipeline.stages?.revision?.publicationAssessment;
  if (publicationAssessment) renderNovelPublicationAssessment(publicationAssessment);
  artifactTitle.textContent = artifactStage ? `${stageLabels[artifactStage]}产物` : '阶段产物';
  artifactMeta.textContent = artifactState?.error
    ? artifactState.error
    : `流水线 ${pipeline.id} · 第 ${pipeline.chapterNumber} 章`;
  artifact.textContent = artifactState?.output || artifactState?.error || '当前阶段尚未生成产物。';
  if (realNovelPipelineBusy || pipeline.status === 'running') {
    action.textContent = '自动技能链执行中';
    status.textContent = `正在执行${stageLabels[pipeline.currentStage || pipeline.nextStage] || '当前'}阶段，请勿重复提交。`;
  } else if (pipeline.status === 'failed') {
    action.textContent = '重试失败阶段';
    status.textContent = `${stageLabels[pipeline.currentStage || pipeline.nextStage] || '当前'}阶段失败，可从本阶段重试，已完成产物不会重做。`;
  } else if (pipeline.status === 'blocked') {
    const rhythmNeedsWork = publicationAssessment?.reasonCodes?.includes('rhythm_fragmentation');
    action.textContent = rhythmNeedsWork ? '重试节奏返修' : '检查冲突并重试';
    const issues = pipeline.blockingIssues?.join('；') || '检测到需要人工处理的硬冲突';
    status.textContent = rhythmNeedsWork
      ? `本章待修：叙述节奏未达标，正文已保留，未进入下一章。${issues}`
      : `${stageLabels[pipeline.currentStage || pipeline.nextStage] || '当前'}阶段已阻塞：${issues}`;
  } else if (pipeline.status === 'stopped') {
    action.textContent = '继续自动技能链';
    status.textContent = `已停止在${stageLabels[pipeline.nextStage] || '当前'}阶段，继续后从这里恢复。`;
  } else if (pipeline.status === 'completed') {
    action.textContent = '本章技能链已完成';
    const savedChapter = pipeline.stages?.revision?.chapterSave;
    const publicationLabel = novelPublicationStatusLabels[publicationAssessment?.status] || '尚未评估';
    status.textContent = savedChapter?.filePath
      ? `本章已自动保存：${savedChapter.filePath}；发布状态：${publicationLabel}。`
      : `返修正文已进入输出区，等待你确认保存；发布状态：${publicationLabel}。`;
  } else {
    action.textContent = '继续自动技能链';
    status.textContent = `下一阶段：${stageLabels[pipeline.nextStage] || pipeline.nextStage}`;
  }
  renderNovelExecutionRouter();
}
async function createRealNovelPipeline() {
  const data = await requestRealNovelPipeline('/api/novel-pipelines', {
    method: 'POST',
    body: JSON.stringify(realNovelPipelinePayload())
  });
  setStatus(data.reused ? '已恢复当前项目的未完成流水线' : '已创建服务端七阶段流水线', 'ok');
  return data.pipeline;
}
  async function runAutomaticRealNovelPipeline() {
    if (!currentNovelPipeline?.id) throw new Error('请先创建真实小说流水线');
    const automaticRunProjectEpoch = novelProjectSessionEpoch;
    const automaticRunPipelineId = currentNovelPipeline.id;
    let accepted = false;
    realNovelPipelineBusy = true;
    renderRealNovelPipeline();
    scheduleRealNovelPipelineRefresh();
    try {
      const data = await requestRealNovelPipeline(`/api/novel-pipelines/${encodeURIComponent(currentNovelPipeline.id)}/auto-run`, { method: 'POST' });
      accepted = Boolean(data.accepted || data.running);
      if (accepted) {
        setStatus('自动技能链已在服务端启动，可关闭页面后稍后回来查看进度', 'ok');
        return data.pipeline;
      }
      if (data.pipeline.status === 'completed') await handoffRealNovelPipelineResult();
      return data.pipeline;
    } finally {
      if (!accepted
        && automaticRunProjectEpoch === novelProjectSessionEpoch
        && currentNovelPipeline?.id === automaticRunPipelineId) {
        realNovelPipelineBusy = false;
        stopRealNovelPipelineRefresh();
        renderRealNovelPipeline();
      }
    }
  }
  async function retryRealNovelPipelineStage() {
    if (!currentNovelPipeline?.id || !['failed', 'blocked'].includes(currentNovelPipeline.status)) throw new Error('当前没有可重试阶段');
    const automaticRetryProjectEpoch = novelProjectSessionEpoch;
    const automaticRetryPipelineId = currentNovelPipeline.id;
    let accepted = false;
    realNovelPipelineBusy = true;
    renderRealNovelPipeline();
    scheduleRealNovelPipelineRefresh();
    try {
      const data = await requestRealNovelPipeline(`/api/novel-pipelines/${encodeURIComponent(currentNovelPipeline.id)}/retry`, {
        method: 'POST',
        body: JSON.stringify({ chapterSaveRoot: $('chapterSaveRoot')?.value || '' })
      });
      accepted = Boolean(data.accepted || data.running);
      if (accepted) {
        setStatus('已在服务端重试当前阶段，进度会持续刷新', 'ok');
        return data.pipeline;
      }
      if (data.pipeline.status === 'completed') await handoffRealNovelPipelineResult();
      return data.pipeline;
    } finally {
      if (!accepted
        && automaticRetryProjectEpoch === novelProjectSessionEpoch
        && currentNovelPipeline?.id === automaticRetryPipelineId) {
        realNovelPipelineBusy = false;
        stopRealNovelPipelineRefresh();
        renderRealNovelPipeline();
      }
    }
  }
async function stopAutomaticRealNovelPipeline() {
  if (!currentNovelPipeline?.id || !['pending', 'running'].includes(currentNovelPipeline.status)) return null;
  const data = await requestRealNovelPipeline(`/api/novel-pipelines/${encodeURIComponent(currentNovelPipeline.id)}/stop`, { method: 'POST' });
  setStatus('已请求停止，当前模型调用结束后不会进入下一阶段', 'ok');
  return data.pipeline;
}
async function handoffRealNovelPipelineResult(
  handoffProjectPath = currentNovelProjectIdentity(),
  handoffProjectId = currentNovelProjectId(),
  handoffProjectEpoch = novelProjectSessionEpoch
) {
  const pipeline = currentNovelPipeline;
  const output = pipeline?.stages ? pipeline.stages.revision.output : '';
  if (!output || (handoffProjectPath && !novelPipelineMatchesProject(pipeline, handoffProjectPath, handoffProjectId))) return null;
  if (handoffProjectEpoch !== novelProjectSessionEpoch
    || currentNovelPipeline?.id !== pipeline.id
    || handoffProjectId !== currentNovelProjectId()
    || (handoffProjectPath && !novelPipelineMatchesProject(pipeline, handoffProjectPath, handoffProjectId))) return null;
  $('output').value = output;
  const singleChapterInput = { ...realNovelPipelinePayload(), novelAction: 'writeCurrentChapter' };
  const input = serialState.active ? { ...singleChapterInput, novelAction: 'serialChapters' } : singleChapterInput;
  const publicationAssessment = normalizeNovelPublicationAssessment(pipeline.stages.revision.publicationAssessment);
  lastRunResult = { output, input, pipeline, publicationAssessment, sourcePipelineId: pipeline.id };
  renderNovelPublicationAssessment(publicationAssessment);
  if ($('confirmSaveChapter')) $('confirmSaveChapter').disabled = false;
  const saved = pipeline.stages.revision.chapterSave;
  const publicationLabel = novelPublicationStatusLabels[publicationAssessment.status];
  if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = saved?.filePath
    ? `已保存：${saved.filePath} · ${publicationLabel}`
    : `待确认保存：${currentChapterTitle()} · ${publicationLabel}`;
  setStatus(saved?.filePath ? `真实小说流水线已完成并自动保存：${saved.filePath}` : '真实小说流水线已完成，最终正文等待确认保存', 'ok');
}
async function restoreRealNovelPipeline(expectedProjectPath = '', expectedProjectId = '', fallbackId = '', expectedProjectEpoch = novelProjectSessionEpoch) {
  stopRealNovelPipelineRefresh();
  expectedProjectPath = String(expectedProjectPath || '').trim();
  expectedProjectId = String(expectedProjectId || '').trim().toLowerCase();
  if (!expectedProjectPath || !expectedProjectId || expectedProjectEpoch !== novelProjectSessionEpoch) return null;
  const id = String(fallbackId || '') || sessionStorage.getItem('writingStudio.realNovelPipelineId');
  if (!id) return null;
  try {
    const data = await requestRealNovelPipeline(`/api/novel-pipelines/${encodeURIComponent(id)}`, {
      adoptPipeline: false,
      expectedProjectPath,
      expectedProjectId,
      expectedProjectEpoch
    });
    if (expectedProjectEpoch !== novelProjectSessionEpoch) return null;
    if (!novelPipelineMatchesProject(data.pipeline, expectedProjectPath, expectedProjectId)) {
      sessionStorage.removeItem('writingStudio.realNovelPipelineId');
      return null;
    }
    setCurrentNovelPipeline(data.pipeline);
    if (novelPipelineNeedsManualSave(data.pipeline)) restoreNovelPipelineSaveInputs(data.pipeline);
    if (data.pipeline.status !== 'completed') restoreNovelPipelineInputs(data.pipeline);
    return currentNovelPipeline;
  } catch (error) {
    if (expectedProjectEpoch !== novelProjectSessionEpoch) return null;
    if (/不存在|not found/i.test(error.message)) {
      sessionStorage.removeItem('writingStudio.realNovelPipelineId');
      return null;
    }
    throw error;
  }
}

async function restoreRecoverableSerialPipeline(expectedProjectPath = '', expectedProjectId = '', fallbackPipeline = null, expectedProjectEpoch = novelProjectSessionEpoch) {
  expectedProjectPath = String(expectedProjectPath || '').trim();
  expectedProjectId = String(expectedProjectId || '').trim().toLowerCase();
  if (!expectedProjectPath || !expectedProjectId) return null;
  if (expectedProjectEpoch !== novelProjectSessionEpoch) return null;
  const scopedFallbackPipeline = novelPipelineMatchesProject(fallbackPipeline, expectedProjectPath, expectedProjectId)
    ? fallbackPipeline
    : null;
  const query = new URLSearchParams({ executionMode: 'automatic' });
  query.set('projectPath', expectedProjectPath);
  query.set('projectId', expectedProjectId);
  const data = await requestRealNovelPipeline(`/api/novel-pipelines/recoverable?${query.toString()}`, {
    adoptPipeline: false,
    expectedProjectPath,
    expectedProjectId,
    expectedProjectEpoch
  });
  if (expectedProjectEpoch !== novelProjectSessionEpoch) return null;
  let pipeline = selectSerialPipelineForRestore({
    fallbackPipeline: scopedFallbackPipeline,
    recoverablePipelines: data.pipelines,
    latestCompletedPipeline: data.latestCompletedPipeline
  });
  if (!pipeline || !novelPipelineMatchesProject(pipeline, expectedProjectPath, expectedProjectId)) return null;
  const pipelineChanged = currentNovelPipeline?.id !== pipeline.id;
  if (pipelineChanged) setCurrentNovelPipeline(pipeline);
  if (pipelineChanged && pipeline.status !== 'completed') {
    restoreNovelPipelineInputs(pipeline);
  }
  const hasPersistedSerialBatch = Boolean(String(pipeline.serialBatch?.id || '').trim());
  if (hasPersistedSerialBatch) {
    selectedNovelEngine = 'automatic';
    selectedNovelRunMode = 'serial';
    if ($('serialChapterCount') && pipeline.serialBatch.total) {
      $('serialChapterCount').value = String(pipeline.serialBatch.total);
    }
    if ($('serialAutoPolishSave')) $('serialAutoPolishSave').checked = pipeline.serialBatch.autoSave !== false;
    renderNovelExecutionRouter();
  }
  if (!hasPersistedSerialBatch) {
    if (pipeline.status === 'completed') {
      if (novelPipelineNeedsManualSave(pipeline)) restoreNovelPipelineSaveInputs(pipeline);
      if (pipelineChanged || !lastRunResult?.output) {
        await handoffRealNovelPipelineResult(expectedProjectPath, expectedProjectId, expectedProjectEpoch);
      }
    }
    if (pipeline.status === 'running') scheduleRealNovelPipelineRefresh();
    return pipeline;
  }

  if (!serialExecutionMatchesPipeline(serialState, pipeline)) {
    const fallbackTotal = Math.max(1, Math.min(50, Number.parseInt($('serialChapterCount')?.value || '3', 10) || 3));
    const recovered = recoverSerialExecutionStateFromPipeline(pipeline, {
      total: fallbackTotal,
      autoSave: $('serialAutoPolishSave')?.checked !== false
    });
    if (recovered) {
      serialState = recovered;
      selectedNovelEngine = 'automatic';
      selectedNovelRunMode = 'serial';
      if (pipeline.status !== 'completed') {
        restoreNovelPipelineInputs(pipeline);
        applySerialExecutionContext(serialState.context);
      }
      setCurrentNovelPipeline(pipeline);
    }
  }

  if (pipeline.status === 'completed') {
    if (novelPipelineNeedsManualSave(pipeline)) restoreNovelPipelineSaveInputs(pipeline);
    if (pipelineChanged || !lastRunResult?.output) {
      await handoffRealNovelPipelineResult(expectedProjectPath, expectedProjectId, expectedProjectEpoch);
    }
    if (serialExecutionMatchesPipeline(serialState, pipeline) && lastRunResult?.output) {
      serialState = prepareSerialResultForSave(serialState, lastRunResult);
      saveSerialState();
      renderNovelExecutionRouter();
      if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `第 ${serialState.nextChapter} 章已恢复，请确认保存或跳过后继续下一章`;
    }
    return pipeline;
  }

  if ($('serialChapterCount')) $('serialChapterCount').value = String(serialState.remaining);
  if ($('serialAutoPolishSave')) $('serialAutoPolishSave').checked = serialState.autoPolishSave;
  saveSerialState();
  renderNovelExecutionRouter();
  setStatus(`已从服务端恢复第 ${serialState.nextChapter} 章，当前批次还剩 ${serialState.remaining} 章`, 'ok');
  if (pipeline.status === 'running') scheduleRealNovelPipelineRefresh();
  return pipeline;
}
async function handleRealNovelPipelinePrimaryAction() {
  try {
    return await runAutomaticNovelPipelineForAction('startNovel');
  } catch (error) {
    setStatus(error.message, 'error');
    renderRealNovelPipeline();
  }
}
async function startNextRealNovelPipeline() {
  return await runAutomaticNovelPipelineForAction('nextChapter');
}
function restoreNovelPipelineInputs(pipeline = {}) {
  const snapshot = pipeline.inputSnapshot || {};
  const fields = ['title', 'chapterNumber', 'chapterGoal', 'audience', 'tone', 'brief', 'sourceText'];
  for (const field of fields) {
    if ($(field) && snapshot[field] != null) $(field).value = String(snapshot[field]);
  }
  if ($('chapterLength') && pipeline.targetLength) $('chapterLength').value = String(pipeline.targetLength);
  if ($('targetLength') && pipeline.targetLength) $('targetLength').value = String(pipeline.targetLength);
  if ($('rhythmProfile')) $('rhythmProfile').value = snapshot.rhythmProfile || 'connected';
  if ($('chapterSaveRoot')) {
    $('chapterSaveRoot').value = pipeline.chapterSaveRoot || snapshot.chapterSaveRoot || pipeline.projectPath || '';
  }
}
function novelPipelineNeedsManualSave(pipeline = {}) {
  const revision = pipeline.stages?.revision || {};
  return pipeline.status === 'completed'
    && Boolean(String(revision.output || '').trim())
    && !revision.chapterSave?.filePath;
}
function restoreNovelPipelineSaveInputs(pipeline = {}) {
  const snapshot = pipeline.inputSnapshot || {};
  for (const field of ['title', 'chapterNumber']) {
    if ($(field) && snapshot[field] != null) $(field).value = String(snapshot[field]);
  }
  if ($('chapterLength') && pipeline.targetLength) $('chapterLength').value = String(pipeline.targetLength);
  if ($('targetLength') && pipeline.targetLength) $('targetLength').value = String(pipeline.targetLength);
  if ($('rhythmProfile')) $('rhythmProfile').value = snapshot.rhythmProfile || 'connected';
  if ($('chapterSaveRoot')) {
    $('chapterSaveRoot').value = pipeline.chapterSaveRoot || snapshot.chapterSaveRoot || pipeline.projectPath || '';
  }
}
async function restoreAutomaticNovelCreation(requestedProjectPath = '', requestedProjectId = '', expectedProjectEpoch = novelProjectSessionEpoch) {
  // Restore mutates serialState across multiple awaits, so it must hold the same
  // exclusive guard as the engine entry points: otherwise a serial batch started
  // while the restore is still in flight gets clobbered by the recovered
  // snapshot and is left as a running batch that no driver loop advances.
  return await runExclusiveNovelExecution(() => restoreAutomaticNovelCreationUnlocked(requestedProjectPath, requestedProjectId, expectedProjectEpoch));
}
async function restoreAutomaticNovelCreationUnlocked(requestedProjectPath = '', requestedProjectId = '', expectedProjectEpoch = novelProjectSessionEpoch) {
  if (expectedProjectEpoch !== novelProjectSessionEpoch) return null;
  const persistedProjectPath = sessionStorage.getItem('writingStudio.realNovelProjectPath') || '';
  const persistedProjectId = sessionStorage.getItem('writingStudio.realNovelProjectId') || '';
  const persistedLegacyProjectPath = localStorage.getItem(legacySerialProjectPathKey) || '';
  const persistedLegacyProjectId = localStorage.getItem(legacySerialProjectIdKey) || '';
  const persistedLegacySerialKey = serialExecutionPersistenceKey(
    persistedLegacyProjectPath,
    persistedLegacyProjectId
  );
  const storedSerial = restoreSerialExecutionSnapshot(
    sessionStorage.getItem('writingStudio.serialState')
      || (persistedLegacySerialKey ? localStorage.getItem(persistedLegacySerialKey) : '')
      || ''
  );
  const currentTarget = currentNovelStructureTarget();
  const initialProjectPath = String(requestedProjectPath || currentTarget.projectPath || storedSerial?.projectPath || persistedProjectPath || persistedLegacyProjectPath).trim();
  const initialProjectId = String(requestedProjectId || currentTarget.projectId || storedSerial?.projectId || persistedProjectId || persistedLegacyProjectId).trim().toLowerCase();
  if (!initialProjectPath || !initialProjectId) return null;
  let owner;
  try {
    ({ owner } = await api('/api/novel-project/verify', {
      method: 'POST',
      body: JSON.stringify({ projectPath: initialProjectPath, projectId: initialProjectId })
    }));
  } catch (error) {
    if (expectedProjectEpoch === novelProjectSessionEpoch) {
      sessionStorage.removeItem('writingStudio.serialState');
      sessionStorage.removeItem('writingStudio.realNovelPipelineId');
      sessionStorage.removeItem('writingStudio.realNovelProjectPath');
      sessionStorage.removeItem('writingStudio.realNovelProjectId');
    }
    throw error;
  }
  if (expectedProjectEpoch !== novelProjectSessionEpoch) return null;
  if (normalizeNovelProjectPath(owner?.projectPath) !== normalizeNovelProjectPath(initialProjectPath)
    || String(owner?.projectId || '').trim().toLowerCase() !== initialProjectId) return null;
  const expectedProjectPath = String(owner.projectPath).trim();
  const expectedProjectId = String(owner.projectId).trim().toLowerCase();
  const restoredSerial = restoreSerialState(expectedProjectPath, expectedProjectId);
  if (restoredSerial && !restoredSerial.active && restoredSerial.engineKey !== 'automatic') return restoredSerial;
  if (serialState.active && serialState.engineKey !== 'automatic') {
    serialState = stopSerialExecution(serialState);
    saveSerialState();
    renderNovelExecutionRouter();
    return serialState;
  }
  if (expectedProjectEpoch !== novelProjectSessionEpoch) return restoredSerial;
  let pipeline = await restoreRealNovelPipeline(expectedProjectPath, expectedProjectId, restoredSerial?.pipelineId, expectedProjectEpoch);
  if (expectedProjectEpoch !== novelProjectSessionEpoch) return null;
  pipeline = await restoreRecoverableSerialPipeline(expectedProjectPath, expectedProjectId, pipeline, expectedProjectEpoch);
  if (expectedProjectEpoch !== novelProjectSessionEpoch) return null;
  const restoredPipelineMatchesBatch = serialExecutionMatchesPipeline(serialState, pipeline);
  if (pipeline?.status === 'completed' && serialState.remaining > 0 && !restoredPipelineMatchesBatch) {
    clearSerialExecutionState();
    return pipeline;
  }
  if (serialState.status === 'awaiting_save' && serialState.pendingReady && serialState.pendingResult) {
    restorePendingSerialResult();
    if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `第 ${serialState.nextChapter} 章已恢复，请确认保存或跳过后继续下一章`;
    return serialState;
  }
  if (serialState.status === 'awaiting_structure') return serialState;
  serialState = reconcileSerialExecutionWithPipeline(serialState, pipeline);
  if (serialState.active && (!pipeline || pipeline.status === 'pending')) {
    serialState = stopSerialExecution(serialState);
  }
  saveSerialState();
  renderNovelExecutionRouter();
  if (!serialState.active) return pipeline;
  if (currentNovelPipeline?.status === 'completed' && lastRunResult?.output) {
    serialState = prepareSerialResultForSave(serialState, lastRunResult);
    saveSerialState();
    if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `第 ${serialState.nextChapter} 章已恢复，请确认保存或跳过后继续下一章`;
  }
  return currentNovelPipeline;
}

const automaticNovelActions = ['startNovel', 'writeCurrentChapter', 'nextChapter', 'serialChapters'];
function clearCurrentNovelPipeline() {
  currentNovelPipeline = null;
  stopRealNovelPipelineRefresh();
  sessionStorage.removeItem('writingStudio.realNovelPipelineId');
  if (serialState.pipelineId) {
    serialState = { ...serialState, pipelineId: '' };
    saveSerialState();
  }
  renderRealNovelPipeline();
}
async function runAutomaticNovelPipelineForAction(action) {
  if (!automaticNovelActions.includes(action)) return null;
  const automaticActionOwner = currentNovelProjectOperation('automatic-action');
  if (!automaticActionOwner) return null;
  if (action === 'nextChapter' && currentNovelPipeline && currentNovelPipeline.status !== 'completed') {
    setStatus('当前章节技能链尚未完成，请先完成、停止或重试当前阶段', 'error');
    return null;
  }

  $('genre').value = 'novel';
  $('taskType').value = action === 'nextChapter' || action === 'serialChapters' ? 'expand' : 'create';
  syncCustomSelect($('genre'));
  syncCustomSelect($('taskType'));
  if ($('chapterLength')?.value) $('targetLength').value = $('chapterLength').value;
  selectPreset('novel');

  if (action === 'nextChapter') {
    mountPreviousChapterForNextAction(action);
    advanceChapterForNextAction(action);
    clearCurrentNovelPipeline();
  } else if (currentNovelPipeline?.status === 'completed') {
    clearCurrentNovelPipeline();
  }

  if (!isNovelStructureConfirmedForCurrentTarget()) {
    const inspection = await checkNovelStructure();
    if (!currentNovelProjectOperationMatches(automaticActionOwner)) return null;
    if (inspection?.confirmed) {
      mountNovelStructureContext(inspection.context);
      novelStructureGateState.status = 'confirmed';
      renderNovelStructureGate();
    } else {
      if (inspection?.ready) setStatus('创作结构检查通过，请确认后启动主流水线', 'ok');
      return null;
    }
  }

  if (!currentNovelPipeline) {
    await createRealNovelPipeline();
    if (!currentNovelProjectOperationMatches(automaticActionOwner)) return null;
  }
  if (['failed', 'blocked'].includes(currentNovelPipeline.status)) {
    await retryRealNovelPipelineStage();
    if (!currentNovelProjectOperationMatches(automaticActionOwner)) return null;
  } else if (['pending', 'stopped'].includes(currentNovelPipeline.status)) {
    await runAutomaticRealNovelPipeline();
    if (!currentNovelProjectOperationMatches(automaticActionOwner)) return null;
  } else if (currentNovelPipeline.status === 'completed') {
    await handoffRealNovelPipelineResult();
    if (!currentNovelProjectOperationMatches(automaticActionOwner)) return null;
  }
  if (serialState.active && action !== 'serialChapters' && currentNovelPipeline?.status === 'completed' && lastRunResult?.output) {
    serialState = prepareSerialResultForSave(serialState, lastRunResult);
    saveSerialState();
    if (serialState.autoPolishSave) await runChapterAutoPolishAndSave(lastRunResult);
    else if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `第 ${serialState.nextChapter} 章已恢复，请确认保存或跳过后继续下一章`;
  }
  return currentNovelPipeline?.status === 'completed' ? lastRunResult : null;
}

function closeCustomSelects(except = null) {
  document.querySelectorAll('.customSelect.isOpen').forEach(control => {
    if (control !== except) {
      const menu = control.querySelector('.customSelectMenu');
      if (menu) menu.hidden = true;
      control.classList.remove('isOpen', 'opensUp');
      setCustomSelectLayerState(control, false);
      control.querySelector('.customSelectTrigger')?.setAttribute('aria-expanded', 'false');
    }
  });
}

function syncCustomSelect(select) {
  select._customSelectSync?.();
}

function setCustomSelectLayerState(control, open) {
  [control.closest('.composerAdvanced'), control.closest('.panel')].forEach(layer => {
    layer?.classList.toggle('customSelectLayerOpen', open);
  });
}

function moveCustomSelectFocus(optionButtons, currentButton, key) {
  const enabled = optionButtons.filter(button => !button.disabled);
  if (!enabled.length) return;
  const currentIndex = Math.max(0, enabled.indexOf(currentButton));
  const nextIndex = key === 'Home'
    ? 0
    : key === 'End'
      ? enabled.length - 1
      : key === 'ArrowUp'
        ? (currentIndex - 1 + enabled.length) % enabled.length
        : (currentIndex + 1) % enabled.length;
  enabled[nextIndex].focus();
  enabled[nextIndex].scrollIntoView({ block: 'nearest' });
}

function customSelectAccessibleLabel(select) {
  const explicitLabel = select.getAttribute('aria-label')?.trim();
  if (explicitLabel) return explicitLabel;
  const labelledText = String(select.getAttribute('aria-labelledby') || '')
    .split(/\s+/)
    .map(id => document.getElementById(id)?.textContent?.trim() || '')
    .filter(Boolean)
    .join(' ');
  if (labelledText) return labelledText;
  const sourceLabel = select.labels?.[0];
  if (!sourceLabel) return '选择选项';
  const labelClone = sourceLabel.cloneNode(true);
  labelClone.querySelectorAll('select, small').forEach(element => element.remove());
  return labelClone.textContent?.trim() || '选择选项';
}

function initCustomSelects() {
  document.querySelectorAll('select').forEach(select => {
    if (select.dataset.customSelectReady === 'true') return;

    const label = customSelectAccessibleLabel(select);
    select.dataset.customSelectReady = 'true';
    select.classList.add('customSelectNative');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const control = document.createElement('div');
    control.className = 'customSelect';
    select.parentNode.insertBefore(control, select);
    control.append(select);

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'customSelectTrigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');

    const menu = document.createElement('div');
    menu.className = 'customSelectMenu';
    menu.id = `custom-select-${select.id}`;
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', label);
    menu.hidden = true;
    trigger.setAttribute('aria-controls', menu.id);

    const optionButtons = [...select.options].map(option => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'customSelectOption';
      button.setAttribute('role', 'option');
      button.textContent = option.textContent;
      button.disabled = option.disabled;
      button.dataset.value = option.value;
      button.addEventListener('click', () => {
        if (option.disabled) return;
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        setOpen(false);
        trigger.focus();
      });
      button.addEventListener('keydown', event => {
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          moveCustomSelectFocus(optionButtons, button, event.key);
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          setOpen(false);
          trigger.focus();
        }
        if (event.key === 'Tab') setOpen(false);
      });
      menu.append(button);
      return button;
    });

    const setOpen = open => {
      closeCustomSelects(open ? control : null);
      control.classList.toggle('isOpen', open);
      setCustomSelectLayerState(control, open);
      trigger.setAttribute('aria-expanded', String(open));
      menu.hidden = !open;
      if (!open) {
        control.classList.remove('opensUp');
        return;
      }

      const triggerRect = trigger.getBoundingClientRect();
      const availableBelow = window.innerHeight - triggerRect.bottom - 12;
      const availableAbove = triggerRect.top - 12;
      const desiredHeight = Math.min(menu.scrollHeight, 320);
      const opensUp = availableBelow < Math.min(desiredHeight, 180) && availableAbove > availableBelow;
      const availableHeight = Math.max(120, Math.min(320, (opensUp ? availableAbove : availableBelow) - 8));
      control.classList.toggle('opensUp', opensUp);
      menu.style.setProperty('--custom-select-max-height', `${availableHeight}px`);

      const activeButton = optionButtons.find(button => button.dataset.value === select.value) || optionButtons.find(button => !button.disabled);
      activeButton?.focus();
      activeButton?.scrollIntoView({ block: 'nearest' });
    };

    trigger.addEventListener('click', () => setOpen(!control.classList.contains('isOpen')));
    trigger.addEventListener('keydown', event => {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        setOpen(true);
      }
      if (event.key === 'Escape') setOpen(false);
    });

    select._customSelectSync = () => {
      const selected = select.selectedOptions[0];
      const selectedText = selected?.textContent || '选择选项';
      trigger.textContent = selectedText;
      trigger.setAttribute('aria-label', `${label}：${selectedText}`);
      optionButtons.forEach(button => {
        const active = button.dataset.value === select.value;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
      });
    };
    select.addEventListener('change', () => syncCustomSelect(select));
    control.append(trigger, menu);
    syncCustomSelect(select);
  });

  if (!document.body.dataset.customSelectCloseBound) {
    document.body.dataset.customSelectCloseBound = 'true';
    document.addEventListener('pointerdown', event => {
      if (!event.target.closest('.customSelect')) closeCustomSelects();
    });
  }
}
function renderSkillGroups(skills = []) {
  const byName = new Map();
  skills.forEach(skill => {
    byName.set(skill.name, skill);
    byName.set(skill.runName || skill.name, skill);
  });
  const used = new Set();
  const markUsed = (skill) => {
    if (!skill) return;
    used.add(skill.name);
    used.add(skill.runName || skill.name);
  };
  const sections = skillLayoutGroups.map(group => {
    const cards = group.skills.map(name => {
      const skill = byName.get(name);
      if (!skill) return '';
      markUsed(skill);
      return renderSkillCard(skill);
    }).filter(Boolean).join('');
    if (!cards) return '';
    return `
      <section class="skillGroup">
        <div class="skillGroupHead">
          <h3>${escapeHtml(group.label)}</h3>
          <p>${escapeHtml(group.hint)}</p>
        </div>
        <div class="skillGroupGrid">${cards}</div>
      </section>`;
  }).filter(Boolean);
  const otherCards = skills
    .filter(skill => !used.has(skill.name) && !used.has(skill.runName || skill.name))
    .map(renderSkillCard)
    .join('');
  if (otherCards) {
    sections.push(`
      <section class="skillGroup">
        <div class="skillGroupHead">
          <h3>其他可用</h3>
          <p>已安装但未归入默认排版的补充技能。</p>
        </div>
        <div class="skillGroupGrid">${otherCards}</div>
      </section>`);
  }
  return sections.join('') || '<p>未发现可用技能。</p>';
}
async function loadSkills() {
  $('skills').innerHTML = '<p>正在加载技能...</p>';
  const data = await api('/api/skills');
  allSkills = data.skills;
  $('skills').innerHTML = allSkills.map(s => `
    <div class="skill ${s.installed ? 'installed' : 'missing'}">
      <label><input class="skillCheck" type="checkbox" value="${escapeHtml(s.runName || s.name)}" data-name="${escapeHtml(s.name)}" ${s.installed ? '' : 'disabled'} /> <span>${escapeHtml(s.name)}${s.runName && s.runName !== s.name ? ` <small>(${escapeHtml(s.runName)})</small>` : ''}</span></label>
      <div class="skillMeta">
        <span class="skillStatus">${escapeHtml(s.status || (s.installed ? '可用' : '未导入'))}</span>
        <span class="skillPath">${escapeHtml(s.path || '推荐项：尚未在 .hermes/skills 中导入')}</span>
      </div>
      <p>${escapeHtml(s.description || '')}</p>
    </div>`).join('');
  $('skills').innerHTML = renderSkillGroups(allSkills);
  renderSkillOrchestration();
  document.querySelectorAll('.skillCheck').forEach(cb => cb.addEventListener('change', updateSkillsSummary));
  updateNovelWorkflowHub();
  autoSelectForGenre();
  updateSkillsSummary();
}
function autoSelectForGenre() {
  const g = $('genre').value;
  const key = g === 'novel' ? 'novel' : g === 'seo' ? 'seo' : g === 'wechat' ? 'wechat' : null;
  if (key) selectPreset(key);
  toggleNovelDock();
}
function toggleNovelDock() {
  const dock = $('novelDock');
  if (!dock) return;
  dock.classList.toggle('isActive', $('genre').value === 'novel');
  if ($('genre').value === 'novel' && activeWorkspace === 'create') setWorkspace('serial');
}
function selectPreset(name) {
  const wanted = new Set(presets[name] || []);
  document.querySelectorAll('.skillCheck').forEach(cb => cb.checked = (wanted.has(cb.value) || wanted.has(cb.dataset.name)) && !cb.disabled);
  updateSkillsSummary();
}
async function run(extra={}) {
  return await runWithPayload(getPayload(extra));
}
async function runWithPayload(payload) {
  const runProjectEpoch = novelProjectSessionEpoch;
  const runProjectPath = normalizeNovelProjectPath(payload.projectPath || currentNovelProjectIdentity());
  const runProjectId = String(payload.projectId || currentNovelProjectId()).trim().toLowerCase();
  const hasExplicitProjectScope = Boolean(String(payload.projectPath || payload.projectId || '').trim());
  const runUsesNovelProject = payload.genre === 'novel'
    || Boolean(String(payload.novelAction || '').trim())
    || hasExplicitProjectScope
    || Boolean(runProjectId);
  if (runUsesNovelProject && (!runProjectPath || !runProjectId)) {
    setStatus('运行小说任务前必须重新读取当前项目目录', 'error');
    return null;
  }
  if (runUsesNovelProject) {
    const scopedPayload = { ...payload };
    delete scopedPayload.projectSourceContext;
    payload = {
      ...scopedPayload,
      projectPath: payload.projectPath || currentNovelProjectIdentity(),
      projectId: runProjectId
    };
  }
  const willAutoReview = payload.autoReview !== false;
  const reviewMode = payload.reviewMode === 'quick' ? 'quick' : 'deep';
  const reviewModeLabel = reviewMode === 'quick' ? '快速评审' : '深度评审';
  setStatus(willAutoReview ? `正在调用模型并执行${reviewModeLabel}，请稍候...` : '正在调用模型生成正文，请稍候...', '');
  lastExecutionError = '';
  runControlsLockToken = {};
  const runControlsToken = runControlsLockToken;
  $('run').disabled = true;
  document.querySelectorAll('[data-novel-action]').forEach(btn => btn.disabled = true);
  try {
    const data = await api('/api/run', { method:'POST', body: JSON.stringify(payload) });
    if (runUsesNovelProject && (runProjectEpoch !== novelProjectSessionEpoch
      || runProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
      || runProjectId !== currentNovelProjectId())) return null;
    lastRunResult = { ...data, input: payload };
    $('output').value = lastRunResult.output || '';
    renderScore(data.review || data.score, data.reviewRawOutput || '', data.score?.stats);
    updateChapterSaveDock(lastRunResult);
    await loadHistory();
    if (runUsesNovelProject && (runProjectEpoch !== novelProjectSessionEpoch
      || runProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
      || runProjectId !== currentNovelProjectId())) return null;
    const doneLabel = willAutoReview ? `完成，正文与${reviewModeLabel}已分别生成` : '完成，仅生成正文（未自动评审）';
    const baseStatus = data.history?.id ? `${doneLabel}，已保存历史任务 ${data.history.id}` : doneLabel;
    setStatus(data.skillWarning ? `${baseStatus}。${data.skillWarning}` : baseStatus, data.skillWarning ? 'error' : 'ok');
    return lastRunResult;
  } catch (e) {
    if (runUsesNovelProject && (runProjectEpoch !== novelProjectSessionEpoch
      || runProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
      || runProjectId !== currentNovelProjectId())) return null;
    if (runUsesNovelProject) {
      restoreNovelStructureGateFromServerResponse(e.data, {
        projectPath: payload.projectPath,
        projectId: runProjectId,
        chapterNumber: payload.chapterNumber,
        projectEpoch: runProjectEpoch
      });
    }
    lastExecutionError = e.message;
    setStatus(e.message, 'error');
    return null;
  }
  finally {
    // Token ownership instead of an epoch guard: re-reading the same project
    // bumps the epoch without resetting the session, which used to leave the
    // run controls disabled forever. Only a newer run may keep them locked.
    if (runControlsLockToken === runControlsToken) {
      runControlsLockToken = null;
      $('run').disabled = false;
      document.querySelectorAll('[data-novel-action]').forEach(btn => btn.disabled = false);
    }
  }
}
function advanceChapterForNextAction(action) {
  if (action !== 'nextChapter') return;
  const current = parseChapterNumber($('chapterNumber')?.value || $('title')?.value || '1');
  const next = current + 1;
  if ($('chapterNumber')) $('chapterNumber').value = String(next);
  if ($('title')) $('title').value = `第${String(next).padStart(3, '0')}章`;
  if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `准备生成：第${String(next).padStart(3, '0')}章`;
}
function currentNovelStructureTarget() {
  return {
    projectPath: currentNovelProjectIdentity(),
    projectId: currentNovelProjectId(),
    chapterNumber: parseChapterNumber($('chapterNumber')?.value || $('title')?.value || '1')
  };
}
function isNovelStructureConfirmedForCurrentTarget() {
  const target = currentNovelStructureTarget();
  return novelStructureGateState.status === 'confirmed'
    && novelStructureGateState.projectPath === target.projectPath
    && novelStructureGateState.projectId === target.projectId
    && novelStructureGateState.chapterNumber === target.chapterNumber;
}
function renderNovelStructureGate() {
  const gate = $('novelStructureGate');
  if (!gate) return;
  const state = novelStructureGateState;
  const inspection = state.inspection;
  const missingLabels = {
    setting: '故事设定',
    outline: '故事大纲',
    volumePlan: '卷规划',
    climaxMap: '高潮点',
    chapterSpec: '当前章规格'
  };
  const missing = (inspection?.missing || []).map(key => missingLabels[key] || key);
  const view = {
    unchecked: ['创作结构未检查', '点击“开始创作”检查故事设定、故事大纲和当前章规格。'],
    checking: ['正在检查创作结构', '正在读取当前项目目录，请稍候。'],
    missing: ['创作结构不完整', missing.length ? '缺少：' + missing.join('、') : '当前项目缺少创作所需文件。'],
    generating: ['正在生成创作结构', '只生成大纲和章节规格，完成后不会自动写正文。'],
    ready: ['创作结构完整', '检查通过。确认后将重新读取三层资料并写当前章节。'],
    'awaiting-confirmation': ['结构已生成，等待确认', '已保存大纲和章节规格；请检查后再开始写正文。'],
    confirmed: ['创作结构已确认', '正文将严格使用当前设定、大纲和章节规格。'],
    error: ['创作结构处理失败', state.error || '请检查项目路径和结构文件。']
  }[state.status] || ['创作结构未检查', '点击“开始创作”进行检查。'];
  gate.dataset.status = state.status;
  $('novelStructureTitle').textContent = view[0];
  $('novelStructureDetail').textContent = view[1];
  const canGenerate = state.status === 'missing' && inspection && !inspection.missing.includes('setting');
  $('generateNovelStructure').hidden = !canGenerate;
  $('generateNovelStructure').disabled = state.status === 'generating';
  $('confirmNovelStructure').hidden = !['ready', 'awaiting-confirmation'].includes(state.status);
}
function resetNovelStructureGate() {
  novelStructureGateState = { status: 'unchecked', inspection: null, projectPath: '', projectId: '', chapterNumber: 1, continuation: null };
  renderNovelStructureGate();
}
async function checkNovelStructure(continuation = null) {
  const target = currentNovelStructureTarget();
  const structureCheckProjectEpoch = novelProjectSessionEpoch;
  if (!target.projectPath || !target.projectId) {
    setStatus('请先在项目记忆中选择并读取小说项目文件夹', 'error');
    novelStructureGateState = { ...target, status: 'error', inspection: null, error: '尚未选择小说项目文件夹。', continuation: null };
    renderNovelStructureGate();
    return null;
  }
  // Freeze the continuation intent with the target so it is invalidated if the
  // project, UUID, or chapter changes before the user confirms.
  const nextContinuation = continuation || novelStructureGateState.continuation || null;
  novelStructureGateState = { ...target, status: 'checking', inspection: null, continuation: nextContinuation };
  renderNovelStructureGate();
  try {
    const { inspection } = await api('/api/novel-structure/check', {
      method: 'POST',
      body: JSON.stringify({ path: target.projectPath, projectId: target.projectId, chapterNumber: target.chapterNumber })
    });
    if (structureCheckProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(target.projectPath) !== normalizeNovelProjectPath(currentNovelStructureTarget().projectPath)
      || target.projectId !== currentNovelStructureTarget().projectId) return null;
    const inspectionStatus = inspection.confirmed
      ? 'confirmed'
      : (inspection.ready ? 'ready' : 'missing');
    novelStructureGateState = { ...target, status: inspectionStatus, inspection, continuation: novelStructureGateState.continuation };
    renderNovelStructureGate();
    setWorkspace('serial');
    setStatus(
      inspection.confirmed
        ? '创作结构已由服务端确认'
        : (inspection.ready ? '创作结构检查通过，请确认后写当前章节' : '创作结构不完整，请先补齐缺失项'),
      inspection.ready ? 'ok' : 'error'
    );
    return inspection;
  } catch (error) {
    if (structureCheckProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(target.projectPath) !== normalizeNovelProjectPath(currentNovelStructureTarget().projectPath)
      || target.projectId !== currentNovelStructureTarget().projectId) return null;
    novelStructureGateState = { ...target, status: 'error', inspection: null, error: error.message, continuation: novelStructureGateState.continuation || null };
    renderNovelStructureGate();
    setStatus(error.message, 'error');
    return null;
  }
}
function novelStructureGenerationBrief(inspection = {}) {
  const start = Number(inspection.chapterNumber || 1);
  // Build fully-formed FILE/END_FILE blocks for each of the five chapter specs.
  // A template that only emits opening markers produces malformed model output.
  const specBlocks = Array.from({ length: 5 }, (_, index) => {
    const number = String(start + index).padStart(3, '0');
    return [
      `===FILE:规格/第${number}章.yaml===`,
      `章节号: "${number}"`,
      `章节名: "章节名"`,
      `字数目标: 5000`,
      `时间线: "时间节点"`,
      `地点: "地点"`,
      `核心事件:`,
      `  - 事件1`,
      `  - 事件2`,
      `章节卖点: "卖点说明"`,
      `节奏: "节奏说明"`,
      `伏笔回收: []`,
      `新出场角色: []`,
      `实质进展: "本章推进说明"`,
      `===END_FILE===`
    ].join('\n');
  }).join('\n');
  return [
    '请基于现有故事设定补齐可执行的长篇创作结构，只输出缺失文件，不写任何章节正文。',
    '大纲必须包含全书主线、分卷目标、角色弧光、关键转折与伏笔回收计划。',
    '从当前章开始生成连续 5 章规格；每章必须包含章节号、章节名、字数目标、时间线、地点、核心事件、章节卖点、节奏、伏笔回收、新出场角色和实质进展。',
    '每个文件严格使用以下边界，边界外不要输出解释。',
    '章节规格文件名格式（第NNN章，三位补零）：',
    '===FILE:规格/第NNN章.yaml===',
    '章节 YAML 内容',
    '===END_FILE===',
    '本次需要输出的完整文件如下：',
    '===FILE:大纲/故事大纲.md===',
    '大纲 Markdown 内容',
    '===END_FILE===',
    '===FILE:大纲/卷规划.md===',
    '分卷路线、卷级问题、中段转向、危机选择与不可逆变化',
    '===END_FILE===',
    '===FILE:大纲/高潮点.md===',
    '高潮层级、铺垫链、主角选择、代价、余波与伏笔回收窗口',
    '===END_FILE===',
    specBlocks
  ].join('\n');
}
async function generateNovelStructure() {
  const target = currentNovelStructureTarget();
  const structureGenerationProjectEpoch = novelProjectSessionEpoch;
  const inspection = novelStructureGateState.inspection || await checkNovelStructure();
  if (structureGenerationProjectEpoch !== novelProjectSessionEpoch
    || normalizeNovelProjectPath(target.projectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
    || target.projectId !== currentNovelProjectId()) return null;
  if (!inspection || inspection.missing.includes('setting')) return setStatus('缺少故事设定，不能生成大纲和章节规格', 'error');
  novelStructureGateState.status = 'generating';
  renderNovelStructureGate();
  const result = await run({
    novelAction: 'generateNovelStructure',
    taskType: 'outline',
    genre: 'novel',
    autoReview: false,
    selectedSkills: novelStructureSkills,
    targetLength: '12000',
    brief: novelStructureGenerationBrief(inspection),
    sourceText: inspection.context || localImportResult?.planningContent || $('sourceText')?.value || ''
  });
  if (structureGenerationProjectEpoch !== novelProjectSessionEpoch
    || normalizeNovelProjectPath(target.projectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
    || target.projectId !== currentNovelProjectId()) return null;
  if (!result?.output) {
    novelStructureGateState.status = 'missing';
    renderNovelStructureGate();
    return null;
  }
  try {
    const saved = await api('/api/novel-structure/save', {
      method: 'POST',
      body: JSON.stringify({ path: target.projectPath, projectId: target.projectId, chapterNumber: target.chapterNumber, output: result.output })
    });
    if (structureGenerationProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(target.projectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
      || target.projectId !== currentNovelProjectId()) return null;
    novelStructureGateState = {
      ...target,
      status: saved.inspection.ready ? 'awaiting-confirmation' : 'missing',
      inspection: saved.inspection,
      continuation: novelStructureGateState.continuation || null
    };
    renderNovelStructureGate();
    const written = (saved.result?.written || []).map(file => file.relativePath).join('、');
    setStatus(saved.inspection.ready ? '创作结构已保存，请检查后点击确认' : '结构已保存，但当前章仍有缺失项', saved.inspection.ready ? 'ok' : 'error');
    if (written && $('novelStructureDetail')) $('novelStructureDetail').textContent += ' 已写入：' + written;
    return saved;
  } catch (error) {
    if (structureGenerationProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(target.projectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
      || target.projectId !== currentNovelProjectId()) return null;
    novelStructureGateState.status = 'error';
    novelStructureGateState.error = error.message;
    renderNovelStructureGate();
    setStatus(error.message, 'error');
    return null;
  }
}
function mountNovelStructureContext(context = '') {
  if (!$('sourceText')) return;
  const source = String($('sourceText').value || '');
  const handoffHeaders = [
    '【上一章已保存输出，用于连续创作承接】',
    '【上一章未保存输出，用于连续创作承接】',
    '【上一章输出，用于下一章承接】'
  ];
  const handoffStart = Math.max(...handoffHeaders.map(header => source.lastIndexOf(header)));
  const latestHandoff = handoffStart >= 0 ? source.slice(handoffStart).trim() : '';
  const structure = '【已确认的当前章创作约束】\n' + String(context || '').trim();
  $('sourceText').value = [structure, latestHandoff].filter(Boolean).join('\n\n---\n\n');
  if ($('brief')) $('brief').value = '只写当前章节正文。严格覆盖当前章规格中的事件、节奏和伏笔；不得提前概括后续剧情，不得输出大纲、解释、评审或状态文件。';
}
async function confirmNovelStructureAndWrite() {
  return await runExclusiveNovelExecution(async () => {
    const target = currentNovelStructureTarget();
    const confirmationProjectEpoch = novelProjectSessionEpoch;
    const inspection = await checkNovelStructure();
    if (!inspection?.ready) return null;
    // Capture the continuation BEFORE marking confirmed, in case a concurrent
    // gate reset cleared it while we were awaiting checkNovelStructure.
    const frozen = novelStructureGateState.continuation;
    const confirmation = await api('/api/novel-structure/confirm', {
      method: 'POST',
      body: JSON.stringify({
        path: target.projectPath,
        projectId: target.projectId,
        chapterNumber: target.chapterNumber
      })
    });
    if (confirmationProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(target.projectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
      || target.projectId !== currentNovelProjectId()) return null;
    const confirmedInspection = confirmation.inspection;
    if (!confirmedInspection?.confirmed) return null;
    mountNovelStructureContext(confirmedInspection.context);
    novelStructureGateState = {
      ...target,
      status: 'confirmed',
      inspection: confirmedInspection,
      continuation: frozen
    };
    renderNovelStructureGate();
    if (serialState.active) {
      serialState = resumeSerialExecution(serialState);
      serialState = {
        ...serialState,
        context: { ...serialState.context, structureConfirmed: true }
      };
      saveSerialState();
    }
    // Route back to the exact engine / action that triggered the gate check,
    // instead of re-reading the possibly-changed selectedNovelEngine global.
    if (frozen?.kind === 'legacy-stage') {
      if (serialState.active) return await runSerialChapters();
      const result = await runLegacyNovelEngineChapterCycle(frozen.workflowKey || selectedNovelEngine);
      await handleSingleChapterAutoSave(result, result?.input?.novelAction || '');
      return result;
    }
    if (frozen?.kind === 'direct-action') return await runNovelAction(frozen.action);
    // automatic (default) and direct-run both proceed through runNovelAction.
    return await runNovelAction('writeCurrentChapter');
  });
}
function mountPreviousChapterForNextAction(action) {
  if (action !== 'nextChapter') return;
  const previous = String(lastRunResult?.output || $('output')?.value || '').trim();
  if (!previous || !$('sourceText')) return;
  const source = $('sourceText').value.trim();
  const signature = previous.slice(0, 160);
  if (signature && source.includes(signature)) return;
  $('sourceText').value = [source, `【上一章输出，用于下一章承接】\n${previous}`].filter(Boolean).join('\n\n---\n\n');
}
async function runNovelAction(action) {
  if (automaticNovelActions.includes(action)) return await runAutomaticNovelPipelineForAction(action);
  if (['polishChapter', 'expandChapter'].includes(action)
    && !isNovelStructureConfirmedForCurrentTarget()) {
    const inspection = await checkNovelStructure({ kind: 'direct-action', action });
    if (inspection?.ready) setStatus('创作结构检查通过，请确认后继续当前章节操作', 'ok');
    return null;
  }
  const map = {
    writeCurrentChapter: { taskType: 'create', status: '正在生成当前章节...' },
    nextChapter: { taskType: 'expand', status: '正在生成下一章...' },
    polishChapter: { taskType: 'polish', status: '正在润色本章...' },
    expandChapter: { taskType: 'expand', status: '正在扩充本章字数...' },
    scoreReview: { taskType: 'review', status: '正在进行小说章节打分评价...' },
    serialChapters: { taskType: 'expand', status: '正在启动连续章节撰写...' }
  };
  const cfg = map[action] || map.writeCurrentChapter;
  $('genre').value = 'novel';
  $('taskType').value = cfg.taskType;
  syncCustomSelect($('genre'));
  syncCustomSelect($('taskType'));
  mountPreviousChapterForNextAction(action);
  if ($('chapterLength')?.value) $('targetLength').value = $('chapterLength').value;
  selectPreset('novel');
  setStatus(cfg.status);
  const result = await run({ novelAction: action, taskType: cfg.taskType, genre: 'novel', serialChapterCount: $('serialChapterCount')?.value || '1' });
  await handleSingleChapterAutoSave(result, action);
  return result;
}
async function scoreOnly() {
  const scoreProjectEpoch = novelProjectSessionEpoch;
  const scoreProjectPath = normalizeNovelProjectPath(currentNovelProjectIdentity());
  const scoreTargetLength = $('genre').value === 'novel' ? ($('chapterLength')?.value || $('targetLength').value) : $('targetLength').value;
  const data = await api('/api/score', { method:'POST', body: JSON.stringify({ text: $('output').value || $('sourceText').value, genre: $('genre').value, targetLength: scoreTargetLength }) });
  if (scoreProjectEpoch !== novelProjectSessionEpoch
    || scoreProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())) return null;
  renderScore(data.score);
  return data.score;
}
function resetProjectSessionState() {
  clearSerialExecutionState();
  localImportResult = null;
  lastDetectedLocalPath = '';
  lastRunResult = null;
  lastExecutionError = '';
  selectedHistoryId = '';
  historyTasks = [];
  currentNovelPipeline = null;
  novelExecutionRouterBusy = false;
  realNovelPipelineBusy = false;
  stopRealNovelPipelineRefresh();
  sessionStorage.removeItem('writingStudio.realNovelPipelineId');
  sessionStorage.removeItem('writingStudio.realNovelProjectPath');
  sessionStorage.removeItem('writingStudio.realNovelProjectId');
  for (const fieldId of [
    'sourceText',
    'output',
    'chapterSaveRoot',
    'brief',
    'rubric',
    'title',
    'chapterNumber',
    'chapterGoal',
    'chapterLength',
    'targetLength',
    'audience',
    'tone',
    'continueInstruction',
    'optimizeFromChapter',
    'optimizeToChapter',
    'optimizeTargetLength',
    'chapterOptimizeInstruction',
    'webnovelQueryInput'
  ]) {
    if ($(fieldId)) $(fieldId).value = '';
  }
  Object.values(novelWorkflowRuntimeState).forEach(state => {
    state.activeStage = '';
    state.lastCompletedStage = '';
    state.recommendedStage = '';
    state.updatedAt = '';
    state.artifacts = {};
    state.lastAutoMounted = [];
    state.lastAutoMountRecord = null;
  });
  if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = '';
  if ($('chapterOptimizeStatus')) $('chapterOptimizeStatus').textContent = '等待优化任务';
  if ($('projectMemoryStatus')) {
    $('projectMemoryStatus').className = 'statusText';
    $('projectMemoryStatus').textContent = '';
  }
  if ($('historyStatus')) $('historyStatus').textContent = '';
  if ($('localImportPreview')) {
    $('localImportPreview').className = 'localImportPreview empty';
    $('localImportPreview').innerHTML = '';
    $('localImportPreview').textContent = '尚未读取本地内容';
  }
  if ($('scoreBox')) {
    $('scoreBox').className = 'scoreBox empty';
    $('scoreBox').innerHTML = '<div class="scoreEmptyState"><strong>暂无评分</strong><p>生成内容后，这里会自动显示总分、分项图表和修改建议。</p></div>';
  }
  if ($('historyList')) $('historyList').innerHTML = '<p>读取项目后显示该项目的历史任务。</p>';
  if ($('historyPreview')) {
    $('historyPreview').classList.add('empty');
    $('historyPreview').innerHTML = '<p>选择一条历史任务查看详情。</p>';
  }
  if ($('run')) $('run').disabled = false;
  if ($('runChapterOptimization')) $('runChapterOptimization').disabled = false;
  document.querySelectorAll('[data-novel-action]').forEach(btn => btn.disabled = false);
  resetNovelStructureGate();
  updateNovelWorkflowHub();
  renderRealNovelPipeline();
}
function buildLocalImportBlock(result = {}, options = {}) {
  const content = selectLocalImportContent(result, options);
  return `【从本地路径读取的当前项目资料】\n路径：${result.path || ''}\n文件数：${result.files?.length || 0}\n\n${content || ''}\n【本地项目资料结束】`;
}
function currentProjectMemoryPath() {
  return String(
    currentWebnovelProjectInfo?.projectRoot
      || localImportResult?.projectInfo?.projectRoot
      || (localImportResult?.kind === 'directory' ? localImportResult.path : '')
      || ''
  ).trim();
}
function currentProjectMemoryId() {
  return String(
    currentWebnovelProjectInfo?.projectId
      || localImportResult?.projectInfo?.projectId
      || ''
  ).trim().toLowerCase();
}
function updateProjectMemoryActionState() {
  const button = $('clearProjectMemory');
  if (!button) return;
  const inputPath = ($('localPath')?.value || '').trim().replace(/[\\/]+$/, '');
  const loadedPath = String(localImportResult?.path || '').trim().replace(/[\\/]+$/, '');
  const pathMatchesLoadedProject = Boolean(inputPath) && (!loadedPath || inputPath === loadedPath);
  button.disabled = !currentProjectMemoryPath() || !pathMatchesLoadedProject;
}
function handleLocalPathIdentityChange() {
  const nextProjectPath = normalizeNovelProjectPath($('localPath')?.value || '');
  const activeProjectPath = normalizeNovelProjectPath(
    localImportResult?.path
      || serialState.projectPath
      || currentNovelPipeline?.projectPath
      || currentNovelPipeline?.inputSnapshot?.projectPath
      || lastDetectedLocalPath
      || ''
  );
  if (activeProjectPath && nextProjectPath !== activeProjectPath) {
    novelProjectSessionEpoch += 1;
    resetProjectSessionState();
    renderProjectInfo(null);
    resetWebnovelBridge(null);
  }
  updateProjectMemoryActionState();
}
function setProjectMemoryStatus(message = '', tone = '') {
  const status = $('projectMemoryStatus');
  if (!status) return;
  status.className = `statusText${tone ? ` ${tone}` : ''}`;
  status.textContent = message;
}
async function clearProjectMemory() {
  const projectPath = currentProjectMemoryPath();
  const projectId = currentProjectMemoryId();
  if (!projectPath || !projectId) {
    setProjectMemoryStatus('请先读取一个项目文件夹', 'error');
    return null;
  }
  if (currentNovelPipeline?.status === 'running' || serialState.active) {
    setProjectMemoryStatus('当前创作流水线仍在执行，请完成或停止后再清除', 'error');
    return null;
  }
  const memoryProjectEpoch = novelProjectSessionEpoch;
  const memoryProjectPath = normalizeNovelProjectPath(projectPath);
  const memoryProjectId = projectId;
  const memoryProjectMatches = () => memoryProjectEpoch === novelProjectSessionEpoch
    && memoryProjectPath === normalizeNovelProjectPath(currentProjectMemoryPath())
    && memoryProjectId === currentProjectMemoryId();
  if (!window.confirm('确认清除当前项目的历史记忆？\n只会删除 .writing-studio/memory/ 中的沉淀文件。')) return null;
  const button = $('clearProjectMemory');
  if (button) button.disabled = true;
  setProjectMemoryStatus('正在清除项目历史记忆…');
  try {
    const { result } = await api('/api/project-memory/clear', {
      method: 'POST',
      body: JSON.stringify({ path: projectPath, projectId })
    });
    if (!memoryProjectMatches()) return result;
    const removed = Number(result?.removedFiles || 0);
    setProjectMemoryStatus(
      result?.cleared ? `已清除 ${removed} 个项目记忆文件` : '当前项目没有历史记忆',
      'ok'
    );
    return result;
  } catch (error) {
    if (!memoryProjectMatches()) return null;
    setProjectMemoryStatus(error.message, 'error');
    return null;
  } finally {
    if (memoryProjectMatches()) updateProjectMemoryActionState();
  }
}
async function readLocalPath(options = {}) {
  const { autoBridge = true, silent = false } = options;
  const inputPath = $('localPath').value.trim();
  if (!inputPath) return setStatus('请先填写本地文件或文件夹路径', 'error');
  const normalizedInputPath = normalizeNovelProjectPath(inputPath);
  const previousLoadedProjectPath = localImportResult?.projectInfo?.projectRoot
    || (localImportResult?.kind === 'directory' ? localImportResult.path : '');
  const previousLoadedProjectId = localImportResult?.projectInfo?.projectId || '';
  const storedSerialSnapshot = restoreSerialExecutionSnapshot(
    sessionStorage.getItem('writingStudio.serialState') || ''
  );
  const previousPipelineProjectPath = currentNovelPipeline?.projectPath
    || currentNovelPipeline?.inputSnapshot?.projectPath
    || sessionStorage.getItem('writingStudio.realNovelProjectPath')
    || '';
  const previousPipelineProjectId = currentNovelPipeline?.projectId
    || currentNovelPipeline?.inputSnapshot?.projectId
    || sessionStorage.getItem('writingStudio.realNovelProjectId')
    || '';
  const shouldResetSession = shouldResetNovelProjectSession({
    requestedProjectPath: inputPath,
    loadedProjectPath: previousLoadedProjectPath,
    loadedProjectId: previousLoadedProjectId,
    serialProjectPath: serialState.projectPath || storedSerialSnapshot?.projectPath || '',
    serialProjectId: serialState.projectId || storedSerialSnapshot?.projectId || '',
    pipelineProjectPath: previousPipelineProjectPath,
    pipelineProjectId: previousPipelineProjectId
  });
  if (shouldResetSession) resetProjectSessionState();
  const readEpoch = ++novelProjectSessionEpoch;
  let workflowRestoreWarning = '';
  if (!silent) {
    $('localImportPreview').className = 'localImportPreview';
    $('localImportPreview').textContent = '正在读取本地内容...';
  }
  renderProjectInfo(null);
  resetWebnovelBridge(null);
  try {
    const { result } = await api('/api/read-local', { method:'POST', body: JSON.stringify({ path: inputPath, maxBytes: 240000, maxFiles: 80 }) });
    if (readEpoch !== novelProjectSessionEpoch
      || normalizedInputPath !== normalizeNovelProjectPath($('localPath')?.value || '')) return null;
    const loadedProjectPath = String(
      result?.projectInfo?.projectRoot
        || (result?.kind === 'directory' ? result.path : '')
        || ''
    ).trim();
    const loadedProjectId = String(result?.projectInfo?.projectId || '').trim().toLowerCase();
    const returnedOwnerChanged = shouldResetNovelProjectSession({
      requestedProjectPath: loadedProjectPath,
      requestedProjectId: result?.projectInfo?.projectId,
      loadedProjectPath: previousLoadedProjectPath,
      loadedProjectId: previousLoadedProjectId,
      serialProjectPath: serialState.projectPath || storedSerialSnapshot?.projectPath || '',
      serialProjectId: serialState.projectId || storedSerialSnapshot?.projectId || '',
      pipelineProjectPath: previousPipelineProjectPath,
      pipelineProjectId: previousPipelineProjectId
    });
    if (returnedOwnerChanged) resetProjectSessionState();
    const projectChanged = normalizedInputPath !== lastDetectedLocalPath || returnedOwnerChanged;
    localImportResult = result;
    const loadedProjectIdentity = currentNovelProjectIdentity();
    if (loadedProjectIdentity && loadedProjectId) {
      sessionStorage.setItem('writingStudio.realNovelProjectPath', loadedProjectIdentity);
      sessionStorage.setItem('writingStudio.realNovelProjectId', loadedProjectId);
    }
    lastDetectedLocalPath = normalizedInputPath;
    updateProjectMemoryActionState();
    applyLocalSuggestedInput(result.suggestedInput || {});
    $('sourceText').value = mountLocalImportContext($('sourceText').value, buildLocalImportBlock(result), 'read');
    renderProjectInfo(result.projectInfo || null);
    resetWebnovelBridge(result.projectInfo || null);
    if (result.kind === 'directory') {
      try {
        await restoreNovelWorkflowArtifacts(loadedProjectIdentity, loadedProjectId, readEpoch);
      } catch (error) {
        workflowRestoreWarning = error.message;
      }
      if (readEpoch !== novelProjectSessionEpoch) return null;
    }
    await loadHistory().catch(error => {
      if (readEpoch !== novelProjectSessionEpoch
        || normalizeNovelProjectPath(loadedProjectIdentity) !== normalizeNovelProjectPath(currentNovelProjectIdentity())) return;
      if ($('historyStatus')) $('historyStatus').textContent = ` ${error.message}`;
    });
    if (readEpoch !== novelProjectSessionEpoch) return null;
    const fileList = result.files.slice(0, 8).map(f => `• ${escapeHtml(f.relativePath)} (${Math.ceil(f.bytes / 1024)} KB${f.truncated ? '，已截断' : ''})`).join('<br>');
    const suggested = result.suggestedInput || {};
    const suggestedLine = Object.keys(suggested).length
      ? `<div class="autoFillHint"><b>已自动识别并更新表单：</b>${escapeHtml(suggested.taskType || '')} · ${escapeHtml(suggested.genre || '')} · ${escapeHtml(suggested.title || '')} · ${escapeHtml(suggested.targetLength || '')}字</div>`
      : '';
    $('localImportPreview').className = 'localImportPreview';
    $('localImportPreview').innerHTML = `
      <b>${result.kind === 'directory' ? '文件夹' : '文件'}读取成功：</b>${escapeHtml(result.path)}<br>
      <b>已读取 ${result.files.length} 个文本文件${result.truncated ? '（部分内容已按上限截断）' : ''}</b><br>
      ${suggestedLine}
      ${fileList}${result.files.length > 8 ? '<br>• ...' : ''}
      <pre>${escapeHtml(result.content.slice(0, 900))}${result.content.length > 900 ? '…' : ''}</pre>`;
    if (supportsNovelCapability(result.projectInfo, 'context') && autoBridge) {
      setWorkspace('project');
      autoLoadWebnovelBridge(result.projectInfo).catch(e => {
        if (readEpoch !== novelProjectSessionEpoch
          || normalizeNovelProjectPath(loadedProjectIdentity) !== normalizeNovelProjectPath(currentNovelProjectIdentity())) return;
        setStatus(`已识别项目，但自动桥接失败：${e.message}`, 'error');
      });
    }
    if (!silent) {
      setStatus(workflowRestoreWarning
        ? `项目已读取，但旧引擎产物恢复失败：${workflowRestoreWarning}`
        : (result.projectInfo?.kind
          ? (autoBridge ? '本地内容已读取，已自动识别项目并开始桥接' : '本地内容已读取，已识别项目类型并自动更新任务表单')
          : '本地内容已读取，并已根据预览自动更新任务类型、内容类型、标题、读者、风格等栏目'), workflowRestoreWarning ? 'error' : 'ok');
    }
    if (projectChanged) {
      try {
        await restoreAutomaticNovelCreation(loadedProjectIdentity, loadedProjectId, readEpoch);
      } catch (recoveryError) {
        if (readEpoch !== novelProjectSessionEpoch) return null;
        setStatus(`项目已读取，但任务恢复失败：${recoveryError.message}`, 'error');
      }
      if (readEpoch !== novelProjectSessionEpoch) return null;
    }
    return result;
  } catch (e) {
    if (readEpoch !== novelProjectSessionEpoch) return null;
    localImportResult = null;
    updateProjectMemoryActionState();
    if (!silent) {
      renderProjectInfo(null);
      resetWebnovelBridge(null);
      $('localImportPreview').className = 'localImportPreview empty';
      $('localImportPreview').textContent = e.message;
      setStatus(e.message, 'error');
    }
    throw e;
  }
}
function supportsNovelCapability(projectInfo = null, capability = '') {
  if (!projectInfo?.projectRoot) return false;
  if (projectInfo?.capabilities == null) return true;
  return projectInfo.capabilities?.[capability] === true;
}
function capabilityUnavailableMessage(projectInfo = null, capability = '', fallback = '当前小说项目不支持此操作。') {
  return projectInfo?.capabilityReasons?.[capability] || fallback;
}
function applyLocalSuggestedInput(suggestedInput = {}) {
  const fields = ['taskType','genre','targetLength','title','audience','tone','brief','chapterNumber','chapterGoal','chapterLength'];
  for (const key of fields) {
    if (!$(key) || suggestedInput[key] == null || suggestedInput[key] === '') continue;
    $(key).value = suggestedInput[key];
  }
  autoSelectForGenre();
}
function scheduleAutoReadLocalPath() {
  if (localPathAutoReadTimer) clearTimeout(localPathAutoReadTimer);
  localPathAutoReadTimer = setTimeout(async () => {
    const inputPath = $('localPath')?.value?.trim() || '';
    const normalizedInputPath = normalizeNovelProjectPath(inputPath);
    if (!normalizedInputPath || normalizedInputPath === lastDetectedLocalPath) return;
    try {
      await readLocalPath({ autoBridge: true, silent: false });
    } catch {}
  }, 450);
}
async function autoLoadWebnovelBridge(projectInfo = currentWebnovelProjectInfo) {
  const projectRoot = projectInfo?.projectRoot || currentWebnovelProjectInfo?.projectRoot || '';
  const projectId = String(projectInfo?.projectId || currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase();
  if (!projectRoot || !projectId || !supportsNovelCapability(projectInfo || currentWebnovelProjectInfo, 'context')) return;
  const projectOwnerKey = `${normalizeNovelProjectPath(projectRoot)}#${projectId}`;
  if (lastAutoBridgeProjectRoot === projectOwnerKey && $('webnovelPreflightInfo')?.textContent?.includes('运行时预检')) return;
  lastAutoBridgeProjectRoot = projectOwnerKey;
  setStatus('已识别小说项目，正在自动加载只读桥接...', '');
  await loadWebnovelBridge(projectInfo);
}
function resetWebnovelBridge(projectInfo = null) {
  currentWebnovelProjectInfo = projectInfo?.projectRoot ? projectInfo : null;
  lastWebnovelQueryResult = null;
  lastWebnovelObsidianPageResult = null;
  lastWebnovelObsidianOverviewResult = null;
  if (!currentWebnovelProjectInfo) lastAutoBridgeProjectRoot = '';
  if (!$('webnovelBridgeCard') || !$('webnovelPreflightInfo') || !$('webnovelContextInfo')) return;
  const isReady = Boolean(currentWebnovelProjectInfo);
  const canContext = supportsNovelCapability(currentWebnovelProjectInfo, 'context');
  const canQuery = supportsNovelCapability(currentWebnovelProjectInfo, 'query');
  const canReview = supportsNovelCapability(currentWebnovelProjectInfo, 'review');
  const canObsidian = supportsNovelCapability(currentWebnovelProjectInfo, 'obsidian');
  const bridgeChapter = Math.max(1, Number(currentWebnovelProjectInfo?.latestChapter || 0) || 1);
  $('webnovelBridgeCard').className = `webnovelBridgeCard${isReady ? '' : ' empty'}`;
  if ($('webnovelBridgeChapter')) {
    $('webnovelBridgeChapter').disabled = !isReady;
    $('webnovelBridgeChapter').value = isReady ? String(bridgeChapter) : '';
  }
  $('webnovelPreflightInfo').className = 'bridgeInfo';
  $('webnovelPreflightInfo').innerHTML = renderBridgePlaceholder(isReady
    ? (canContext
      ? `等待加载项目检查：默认读取已存在的第 ${bridgeChapter} 章状态。`
      : capabilityUnavailableMessage(currentWebnovelProjectInfo, 'context'))
    : '读取到小说项目后，这里会显示项目检查结果。');
  $('webnovelContextInfo').className = 'bridgeInfo';
  $('webnovelContextInfo').innerHTML = renderBridgePlaceholder(isReady
    ? (canContext
      ? `等待加载上下文：默认读取已存在的第 ${bridgeChapter} 章上下文包。`
      : capabilityUnavailableMessage(currentWebnovelProjectInfo, 'context'))
    : '随后会显示小说项目上下文包摘要；资源不足时会说明原因。');
  if ($('webnovelQueryInfo')) {
    $('webnovelQueryInfo').className = 'bridgeInfo';
    $('webnovelQueryInfo').innerHTML = renderBridgePlaceholder(isReady
      ? (canQuery
        ? `等待知识查询：默认按桥接章节 ${bridgeChapter} 查询，可手动改章号。`
        : capabilityUnavailableMessage(currentWebnovelProjectInfo, 'query'))
      : '读取到小说项目后，这里会显示人物与关系查询结果。');
  }
  if ($('webnovelReviewInfo')) {
    $('webnovelReviewInfo').className = 'bridgeInfo';
    $('webnovelReviewInfo').innerHTML = renderBridgePlaceholder(isReady
      ? (canReview
        ? `等待审查报告：默认按桥接章节 ${bridgeChapter} 汇总审查结果。`
        : capabilityUnavailableMessage(currentWebnovelProjectInfo, 'review'))
      : '这里会显示小说章节审查报告；没有正文时会说明原因。');
  }
  if ($('webnovelObsidianInfo')) {
    $('webnovelObsidianInfo').className = 'bridgeInfo';
    $('webnovelObsidianInfo').innerHTML = renderBridgePlaceholder(isReady
      ? (canObsidian
        ? '等待关系页预览：建议先输入“人物 + 第N章 + 关系”，再生成 Obsidian 关系页。'
        : capabilityUnavailableMessage(currentWebnovelProjectInfo, 'obsidian'))
      : '这里可基于“知识查询”生成 Obsidian 人物关系页预览；只有点击“导出到 Obsidian”才会写文件。');
  }
  if ($('webnovelObsidianOverviewInfo')) {
    $('webnovelObsidianOverviewInfo').className = 'bridgeInfo';
    $('webnovelObsidianOverviewInfo').innerHTML = renderBridgePlaceholder(isReady
      ? (canObsidian
        ? '等待全书总览预览：会基于当前桥接章节扫描人物网络并生成 Obsidian 总览。'
        : capabilityUnavailableMessage(currentWebnovelProjectInfo, 'obsidian'))
      : '这里会基于当前项目生成 Obsidian 全书人物关系总览；只有点击“导出全书总览”才会写文件。');
  }
  if ($('loadWebnovelBridge')) $('loadWebnovelBridge').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'context');
  if ($('runWebnovelQuery')) $('runWebnovelQuery').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'query');
  if ($('runWebnovelReview')) $('runWebnovelReview').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'review');
  if ($('buildWebnovelObsidianPage')) $('buildWebnovelObsidianPage').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'obsidian');
  if ($('exportWebnovelObsidianPage')) $('exportWebnovelObsidianPage').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'obsidian');
  if ($('buildWebnovelObsidianOverview')) $('buildWebnovelObsidianOverview').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'obsidian');
  if ($('exportWebnovelObsidianOverview')) $('exportWebnovelObsidianOverview').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'obsidian');
}
function renderBridgePlaceholder(message = '') {
  return `<div class="bridgePlaceholder">${escapeHtml(message)}</div>`;
}
function parseBridgeChapter(defaultValue = 1) {
  return parseChapterNumber($('webnovelBridgeChapter')?.value || defaultValue || '1');
}
function setBridgeChapter(value) {
  if ($('webnovelBridgeChapter')) $('webnovelBridgeChapter').value = String(parseChapterNumber(value || '1'));
}
function formatBridgeValue(value) {
  if (value == null || value === '') return '—';
  if (Array.isArray(value)) return value.length ? value.slice(0, 4).map(item => formatBridgeValue(item)).join(' / ') : '[]';
  if (typeof value === 'object') return `${Object.keys(value).length} 项`;
  return String(value);
}
function renderBridgeMetricGrid(items = []) {
  const valid = items.filter(item => item && item.label);
  if (!valid.length) return '';
  return `<div class="bridgeMetricGrid">${valid.map(item => `
    <div>
      <small>${escapeHtml(item.label)}</small>
      <strong>${escapeHtml(formatBridgeValue(item.value))}</strong>
    </div>`).join('')}</div>`;
}
function renderBridgeBadge(label, value, tone = 'default') {
  const safeLabel = escapeHtml(label);
  const safeValue = escapeHtml(formatBridgeValue(value));
  if (tone === 'ok') return `<span class="bridgeInfoBadge bridgeInfoBadge--ok"><small>${safeLabel}</small><b>${safeValue}</b></span>`;
  if (tone === 'warn') return `<span class="bridgeInfoBadge bridgeInfoBadge--warn"><small>${safeLabel}</small><b>${safeValue}</b></span>`;
  if (tone === 'muted') return `<span class="bridgeInfoBadge bridgeInfoBadge--muted"><small>${safeLabel}</small><b>${safeValue}</b></span>`;
  if (tone === 'danger') return `<span class="bridgeInfoBadge bridgeInfoBadge--danger"><small>${safeLabel}</small><b>${safeValue}</b></span>`;
  return `<span class="bridgeInfoBadge"><small>${safeLabel}</small><b>${safeValue}</b></span>`;
}
function renderBridgeBadgeGroup(items = [], tone = 'default', extraClass = '') {
  const valid = items.filter(item => item && item.label);
  if (!valid.length) return '';
  const klass = ['bridgeInfoGroup', extraClass].filter(Boolean).join(' ');
  return `<div class="${klass}">${valid.map(item => renderBridgeBadge(item.label, item.value, item.tone || tone)).join('')}</div>`;
}
function renderBridgeTagRow(items = []) {
  const valid = items
    .map(item => String(item ?? '').trim())
    .filter(Boolean)
    .slice(0, 10);
  if (!valid.length) return '';
  return `<div class="bridgeTagRow">${valid.map(item => `<span class="bridgeTag">${escapeHtml(item)}</span>`).join('')}</div>`;
}
function renderBridgeRaw(data, summary = '查看原始结构化结果') {
  if (data == null) return '';
  return `<details class="bridgeRaw"><summary>${escapeHtml(summary)}</summary><pre>${escapeHtml(JSON.stringify(data, null, 2))}</pre></details>`;
}
function renderBridgeSection({ title = '', stateLabel = '', stateTone = 'ok', primary = [], secondary = [], tags = [], body = '', raw = '' } = {}) {
  return `
    <div class="bridgeInfoCard${stateTone === 'danger' ? ' danger' : ''}">
      <div class="bridgeInfoHead"><strong>${escapeHtml(title)}</strong><span class="bridgeStateBadge ${escapeHtml(stateTone)}">${escapeHtml(stateLabel || 'info')}</span></div>
      ${renderBridgeBadgeGroup(primary, 'default', 'bridgeInfoGroup--primary')}
      ${renderBridgeBadgeGroup(secondary, 'muted', 'bridgeInfoGroup--secondary')}
      ${renderBridgeTagRow(tags)}
      ${body || ''}
      ${raw || ''}
    </div>`;
}
function truncateBridgeText(value = '', maxLength = 220) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > maxLength ? `${text.slice(0, maxLength).trim()}…` : text;
}
function renderRelationshipList(items = []) {
  const valid = items.filter(item => item && (item.target || item.relation || item.evidence));
  if (!valid.length) return '';
  return `<div class="bridgeRelationList">${valid.slice(0, 8).map(item => {
    const primarySource = Array.isArray(item.sources)
      ? (item.sources.find(source => source && (source.title || source.relativePath || source.chapter != null)) || item.sources[0])
      : null;
    const sourceMeta = [
      primarySource?.chapter != null ? `第${primarySource.chapter}章` : '',
      primarySource?.title || '',
      primarySource?.relativePath || ''
    ].filter(Boolean).join(' · ');
    const evidence = truncateBridgeText(item.evidence || primarySource?.snippet || '', 240);
    return `
      <article class="bridgeRelationCard">
        <div class="bridgeRelationHead">
          <strong>${escapeHtml(item.target || '未命名对象')}</strong>
          <span class="bridgeRelationType">${escapeHtml(item.relation || '关联')}</span>
        </div>
        ${sourceMeta ? `<div class="bridgeRelationMeta">${escapeHtml(sourceMeta)}</div>` : ''}
        ${evidence ? `<p class="bridgeRelationEvidence">${escapeHtml(evidence)}</p>` : ''}
      </article>`;
  }).join('')}</div>`;
}
function renderKnowledgeBody(result = {}) {
  const data = result.result?.data || {};
  const relationships = Array.isArray(data.relationships) ? data.relationships.filter(Boolean) : [];
  if (relationships.length) {
    const relationTypes = [...new Set(relationships.map(item => String(item?.relation || '关联').trim()).filter(Boolean))];
    return [
      `<div class="bridgeMetricGrid">`,
      `  <div><small>关系总数</small><strong>${relationships.length}</strong></div>`,
      `  <div><small>关系类型</small><strong>${escapeHtml(relationTypes.slice(0, 3).join(' / ') || '关联')}</strong></div>`,
      `</div>`,
      renderRelationshipList(relationships),
      relationships.length > 8 ? `<p class="bridgeBody">仅展示前 8 条关系，完整数据请展开原始结果。</p>` : ''
    ].join('');
  }
  const state = data.state_at_chapter;
  if (state && typeof state === 'object' && !Array.isArray(state)) {
    return renderBridgeMetricGrid(Object.entries(state).slice(0, 8).map(([label, value]) => ({ label, value })));
  }
  return '';
}
function renderPreflightCard(result = {}) {
  if (result.fallback) {
    return renderBridgeSection({
      title: 'Preflight 降级',
      stateLabel: 'fallback',
      stateTone: 'danger',
      primary: [
        { label: '章节', value: result.storyRuntime?.chapter || result.chapter || 0, tone: 'danger' },
        { label: '状态', value: 'preflight unavailable', tone: 'danger' }
      ],
      body: `<p class="bridgeBody">${escapeHtml(result.error || 'preflight unavailable')}</p>`
    });
  }
  const runtime = result.storyRuntime || {};
  const projectInfo = result.projectInfo || {};
  return renderBridgeSection({
    title: '运行时预检',
    stateLabel: projectInfo.compatibilityMode ? 'compatible' : (result.ok ? 'ok' : 'partial'),
    stateTone: projectInfo.compatibilityMode ? 'warn' : 'ok',
    primary: [
      { label: '章节', value: runtime.chapter || 0, tone: 'ok' },
      { label: '主线状态', value: runtime.mainlineReady ? 'ready' : 'fallback', tone: runtime.mainlineReady ? 'ok' : 'warn' },
      { label: '最近提交', value: runtime.latestCommitStatus || 'unknown' },
      { label: '写作源', value: runtime.primaryWriteSource || 'unknown' }
    ],
    secondary: [
      runtime.fallbackSources?.length ? { label: 'fallback', value: runtime.fallbackSources.join(' / '), tone: 'warn' } : null,
      projectInfo.compatibilityMode ? { label: '模式', value: projectInfo.compatibilityMode, tone: 'warn' } : null,
      projectInfo.specCount != null ? { label: '规格', value: projectInfo.specCount, tone: 'muted' } : null
    ],
    raw: renderBridgeRaw(result, '查看 preflight 原始结果')
  });
}
function renderContextCard(result = {}) {
  if (result.fallback) {
    return renderBridgeSection({
      title: '上下文桥接降级',
      stateLabel: 'fallback',
      stateTone: 'danger',
      primary: [
        { label: '章节', value: result.chapter || 0, tone: 'danger' },
        { label: '项目', value: result.projectInfo?.projectName || result.projectInfo?.kind || 'webnovel-writer' },
        { label: '最近提交', value: result.projectInfo?.latestCommitStatus || 'unknown' },
        { label: '主线状态', value: result.projectInfo?.mainlineReady ? 'ready' : '待补全', tone: result.projectInfo?.mainlineReady ? 'ok' : 'warn' }
      ],
      secondary: [
        { label: '正文', value: result.projectInfo?.chapterCount ?? 0, tone: 'muted' },
        { label: '大纲', value: result.projectInfo?.outlineCount ?? 0, tone: 'muted' },
        { label: '设定', value: result.projectInfo?.settingCount ?? 0, tone: 'muted' },
        { label: 'commit', value: result.projectInfo?.commitCount ?? 0, tone: 'muted' },
        { label: 'review', value: result.projectInfo?.reviewCount ?? 0, tone: 'muted' },
        { label: 'event', value: result.projectInfo?.eventCount ?? 0, tone: 'muted' }
      ],
      body: `<p class="bridgeBody">${escapeHtml(result.error || 'extract-context unavailable')}</p>`,
      raw: renderBridgeRaw(result.context || result, '查看 context/fallback 原始结果')
    });
  }
  const ctx = result.context || {};
  const keys = Object.keys(ctx).slice(0, 12);
  return renderBridgeSection({
    title: '上下文桥接',
    stateLabel: `chapter ${result.chapter || 0}`,
    stateTone: result.source === 'local-compatible' ? 'warn' : 'ok',
    primary: [
      { label: '章节', value: result.chapter || 0, tone: 'ok' },
      { label: '来源', value: result.source || 'extract-context', tone: result.source === 'local-compatible' ? 'warn' : 'default' },
      { label: '字段数', value: keys.length, tone: 'muted' },
      { label: '项目', value: result.projectInfo?.projectName || result.projectInfo?.kind || 'webnovel-writer' }
    ],
    secondary: [
      result.projectInfo?.compatibilityMode ? { label: '模式', value: result.projectInfo.compatibilityMode, tone: 'warn' } : null,
      result.projectInfo?.latestCommitStatus ? { label: '最近提交', value: result.projectInfo.latestCommitStatus } : null,
      result.projectInfo?.chapterCount != null ? { label: '正文', value: result.projectInfo.chapterCount, tone: 'muted' } : null,
      result.projectInfo?.outlineCount != null ? { label: '大纲', value: result.projectInfo.outlineCount, tone: 'muted' } : null,
      result.projectInfo?.settingCount != null ? { label: '设定', value: result.projectInfo.settingCount, tone: 'muted' } : null
    ],
    tags: keys,
    raw: renderBridgeRaw(ctx, '查看 context 原始结果')
  });
}
function renderBridgeSummary(result = {}) {
  const runtime = result.storyRuntime || {};
  return [
    `chapter ${runtime.chapter || 0}`,
    `mainline ${runtime.mainlineReady ? 'ready' : 'fallback'}`,
    `commit ${runtime.latestCommitStatus || 'unknown'}`,
    `source ${runtime.primaryWriteSource || 'unknown'}`
  ].join(' · ');
}
function renderContextSummary(result = {}) {
  if (result.fallback) {
    return `fallback · chapter ${result.chapter || 0} · ${result.error || 'extract-context unavailable'}`;
  }
  const ctx = result.context || {};
  const keys = Object.keys(ctx).slice(0, 8);
  return `ok · chapter ${result.chapter || 0} · keys: ${keys.join(', ') || 'none'}`;
}
function renderKnowledgeSummary(result = {}) {
  if (result.fallback) {
    return `fallback · ${result.queryType || 'query'} · ${result.error || 'query unavailable'}`;
  }
  const data = result.result?.data || {};
  const summary = [
    result.queryType || 'entity-state',
    `entity ${result.entity || 'unknown'}`,
    `chapter ${result.chapter || 0}`
  ];
  if (data.at_chapter != null) summary.push(`at ${data.at_chapter}`);
  const payload = data.state_at_chapter || data.relationships || data;
  const keys = payload && typeof payload === 'object' ? Object.keys(payload).slice(0, 6) : [];
  if (keys.length) summary.push(`keys ${keys.join(', ')}`);
  return summary.join(' · ');
}
function renderKnowledgeCard(result = {}) {
  if (result.fallback) {
    return renderBridgeSection({
      title: '知识查询降级',
      stateLabel: 'fallback',
      stateTone: 'danger',
      primary: [
        { label: '查询类型', value: result.queryType || 'query', tone: 'danger' },
        { label: '实体', value: result.entity || '—' },
        { label: '章节', value: result.chapter || 0, tone: 'danger' }
      ],
      body: `<p class="bridgeBody">${escapeHtml(result.error || 'query unavailable')}</p>`
    });
  }
  const data = result.result?.data || {};
  const payload = data.state_at_chapter ?? data.relationships ?? data;
  const relationships = Array.isArray(data.relationships) ? data.relationships.filter(Boolean) : [];
  const tags = relationships.length
    ? [`共 ${relationships.length} 条关系`, ...relationships.slice(0, 4).map(item => [item?.target, item?.relation].filter(Boolean).join(' · '))]
    : (Array.isArray(payload)
      ? payload.slice(0, 6).map(item => typeof item === 'object' ? formatBridgeValue(item) : String(item))
      : Object.entries(payload || {}).slice(0, 8).map(([key, value]) => `${key}: ${formatBridgeValue(value)}`));
  return renderBridgeSection({
    title: '知识查询结果',
    stateLabel: result.queryType || 'entity-state',
    stateTone: 'ok',
    primary: [
      { label: '实体', value: result.entity || '—' },
      { label: '章节', value: result.chapter || 0, tone: 'ok' },
      { label: '查询状态', value: result.result?.status || 'success', tone: 'ok' },
      { label: '定位章节', value: data.at_chapter ?? result.chapter ?? 0, tone: 'muted' }
    ],
    secondary: [
      result.source ? { label: '来源', value: result.source, tone: result.source === 'local-compatible' ? 'warn' : 'default' } : null,
      result.projectInfo?.compatibilityMode ? { label: '模式', value: result.projectInfo.compatibilityMode, tone: 'warn' } : null
    ],
    tags,
    body: renderKnowledgeBody(result),
    raw: renderBridgeRaw(payload, '查看知识查询原始结果')
  });
}
function renderReviewSummary(result = {}) {
  if (result.fallback) {
    return `fallback · chapter ${result.chapter || 0} · ${result.error || 'review unavailable'}`;
  }
  const metrics = result.result?.metrics || {};
  const review = result.result?.reviewContract || {};
  return [
    `ok · chapter ${result.chapter || 0}`,
    `score ${metrics.overall_score ?? '--'}`,
    `issues ${metrics.issues_count ?? review.issues_count ?? 0}`,
    `blocking ${metrics.blocking_count ?? review.blocking_count ?? 0}`
  ].join(' · ');
}
function splitBridgeReportSections(report = '') {
  const sections = [];
  let current = null;
  for (const rawLine of String(report || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const headingMatch = line.match(/^##\s+(.+)$/);
    if (headingMatch) {
      current = { title: headingMatch[1].trim(), items: [], paragraphs: [] };
      sections.push(current);
      continue;
    }
    if (!current) continue;
    const itemMatch = line.match(/^[-*]\s+(.+)$/);
    if (itemMatch) {
      current.items.push(itemMatch[1].trim());
      continue;
    }
    if (!/^#\s+/.test(line)) current.paragraphs.push(line);
  }
  return sections;
}
function renderReviewSectionCards(sections = []) {
  const valid = sections.filter(section => section && section.title);
  if (!valid.length) return '';
  return `<div class="bridgeReviewSectionList">${valid.map(section => {
    const summary = truncateBridgeText(section.paragraphs.join(' '), 320);
    return `
      <article class="bridgeReviewSection">
        <strong>${escapeHtml(section.title)}</strong>
        ${summary ? `<p>${escapeHtml(summary)}</p>` : ''}
        ${section.items.length ? `<ul>${section.items.slice(0, 5).map(item => `<li>${escapeHtml(truncateBridgeText(item, 180))}</li>`).join('')}</ul>` : ''}
      </article>`;
  }).join('')}</div>`;
}
function renderReviewBody(result = {}) {
  const reviewResult = result.result || {};
  const metrics = reviewResult.metrics || {};
  const dimensionScores = metrics.dimension_scores || {};
  const severityCounts = metrics.severity_counts || {};
  const reviewContract = reviewResult.reviewContract || {};
  const report = String(reviewResult.report || '').trim();
  const sections = splitBridgeReportSections(report);
  const conclusion = sections.find(section => /结论/.test(section.title));
  const remainingSections = sections.filter(section => !/结论/.test(section.title));
  const reviewFiles = Array.isArray(reviewContract.review_files) ? reviewContract.review_files.filter(Boolean) : [];
  const dimensionLabels = { consistency: '一致性', plot: '剧情推进', characterization: '人物塑造', pacing: '叙事节奏' };
  const severityLabels = { blocking: '阻断', warning: '警告', suggestion: '建议' };
  return [
    conclusion
      ? `<div class="bridgeReviewSummary">${escapeHtml(truncateBridgeText([...conclusion.paragraphs, ...conclusion.items].join(' '), 240) || '审查已完成')}</div>`
      : '',
    Object.keys(dimensionScores).length
      ? `<div class="bridgeReviewPanel"><div class="bridgeReviewPanelTitle">维度评分</div>${renderBridgeMetricGrid(Object.entries(dimensionScores).map(([label, value]) => ({ label: dimensionLabels[label] || label, value })))}</div>`
      : '',
    Object.keys(severityCounts).length
      ? `<div class="bridgeReviewPanel"><div class="bridgeReviewPanelTitle">问题分布</div>${renderBridgeMetricGrid(Object.entries(severityCounts).map(([label, value]) => ({ label: severityLabels[label] || label, value })))}</div>`
      : '',
    reviewFiles.length
      ? `<div class="bridgeReviewMeta">评审文件：${escapeHtml(reviewFiles.slice(0, 4).join(' · '))}</div>`
      : '',
    renderReviewSectionCards(remainingSections),
    report && !sections.length ? `<details class="bridgeRaw" open><summary>查看审查报告正文</summary><pre>${escapeHtml(report)}</pre></details>` : ''
  ].filter(Boolean).join('');
}
function renderReviewCard(result = {}) {
  if (result.fallback) {
    return renderBridgeSection({
      title: '审查报告降级',
      stateLabel: 'fallback',
      stateTone: 'danger',
      primary: [
        { label: '章节', value: result.chapter || 0, tone: 'danger' },
        { label: '状态', value: 'review unavailable', tone: 'danger' }
      ],
      body: `<p class="bridgeBody">${escapeHtml(result.error || 'review unavailable')}</p>`
    });
  }
  const reviewResult = result.result || {};
  const metrics = reviewResult.metrics || {};
  const reviewContract = reviewResult.reviewContract || {};
  const reviewFiles = Array.isArray(reviewContract.review_files) ? reviewContract.review_files.filter(Boolean) : [];
  return renderBridgeSection({
    title: '审查报告',
    stateLabel: `score ${metrics.overall_score ?? '--'}`,
    stateTone: metrics.blocking_count > 0 || reviewContract.ok === false ? 'warn' : 'ok',
    primary: [
      { label: '章节', value: result.chapter || 0, tone: 'ok' },
      { label: '问题数', value: metrics.issues_count ?? 0, tone: (metrics.issues_count ?? 0) > 0 ? 'warn' : 'muted' },
      { label: '阻断数', value: metrics.blocking_count ?? 0, tone: (metrics.blocking_count ?? 0) > 0 ? 'danger' : 'ok' },
      { label: '审查结论', value: reviewContract.ok ? '通过' : '待修复', tone: reviewContract.ok ? 'ok' : 'warn' }
    ],
    secondary: [
      result.source ? { label: '来源', value: result.source, tone: result.source === 'local-compatible' ? 'warn' : 'default' } : null,
      reviewContract.source ? { label: '审查源', value: reviewContract.source, tone: reviewContract.source === 'local-compatible' ? 'warn' : 'default' } : null,
      result.projectInfo?.compatibilityMode ? { label: '模式', value: result.projectInfo.compatibilityMode, tone: 'warn' } : null
    ],
    tags: reviewFiles.slice(0, 4),
    body: renderReviewBody(result),
    raw: renderBridgeRaw({ metrics, reviewContract }, '查看 metrics / contract 原始结果')
  });
}
async function loadWebnovelBridge(projectInfo = currentWebnovelProjectInfo) {
  const bridgeProjectRoot = String(currentWebnovelProjectInfo?.projectRoot || projectInfo?.projectRoot || '');
  const bridgeProjectId = String(currentWebnovelProjectInfo?.projectId || projectInfo?.projectId || '').trim().toLowerCase();
  const bridgeProjectEpoch = novelProjectSessionEpoch;
  if (!bridgeProjectRoot || !bridgeProjectId || !supportsNovelCapability(currentWebnovelProjectInfo, 'context')) {
    return setStatus(capabilityUnavailableMessage(currentWebnovelProjectInfo, 'context', '请先读取并识别具有上下文资源的小说项目。'), 'error');
  }
  $('loadWebnovelBridge').disabled = true;
  $('webnovelPreflightInfo').innerHTML = renderBridgePlaceholder('正在加载 /api/webnovel/preflight ...');
  $('webnovelContextInfo').innerHTML = renderBridgePlaceholder('等待 preflight 完成后继续加载 context ...');
  try {
    const { result: preflight } = await api('/api/webnovel/preflight', {
      method:'POST',
      body: JSON.stringify({ projectRoot: bridgeProjectRoot, projectId: bridgeProjectId })
    });
    if (bridgeProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(bridgeProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || bridgeProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    $('webnovelPreflightInfo').innerHTML = renderPreflightCard(preflight);
    const chapter = parseBridgeChapter(preflight.storyRuntime?.chapter || projectInfo?.latestChapter || 1);
    setBridgeChapter(chapter);
    $('webnovelContextInfo').innerHTML = renderBridgePlaceholder('正在加载 /api/webnovel/context ...');
    const { result: context } = await api('/api/webnovel/context', {
      method:'POST',
      body: JSON.stringify({ projectRoot: bridgeProjectRoot, projectId: bridgeProjectId, chapter })
    });
    if (bridgeProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(bridgeProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || bridgeProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    $('webnovelContextInfo').innerHTML = renderContextCard(context);
    setStatus(context.fallback
      ? '只读桥接已返回降级上下文；当前可继续做只读接入验证'
      : '只读桥接已加载 preflight 与 context', context.fallback ? '' : 'ok');
  } catch (e) {
    if (bridgeProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(bridgeProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || bridgeProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    $('webnovelPreflightInfo').innerHTML = renderBridgePlaceholder(e.message);
    $('webnovelContextInfo').innerHTML = renderBridgePlaceholder(e.message);
    setStatus(e.message, 'error');
  } finally {
    if (bridgeProjectEpoch === novelProjectSessionEpoch
      && normalizeNovelProjectPath(bridgeProjectRoot) === normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      && bridgeProjectId === String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) {
      $('loadWebnovelBridge').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'context');
    }
  }
}
async function runWebnovelQueryAction() {
  const queryProjectRoot = String(currentWebnovelProjectInfo?.projectRoot || '');
  const queryProjectId = String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase();
  const queryProjectEpoch = novelProjectSessionEpoch;
  if (!queryProjectRoot || !queryProjectId || !supportsNovelCapability(currentWebnovelProjectInfo, 'query')) {
    return setStatus(capabilityUnavailableMessage(currentWebnovelProjectInfo, 'query', '请先读取并识别具有可查询资源的小说项目。'), 'error');
  }
  const query = $('webnovelQueryInput')?.value?.trim() || '';
  if (!query) return setStatus('请先输入知识查询，例如“主角 第12章 状态”', 'error');
  $('runWebnovelQuery').disabled = true;
  $('webnovelQueryInfo').innerHTML = renderBridgePlaceholder('正在加载 /api/webnovel/query ...');
  try {
    const chapter = parseBridgeChapter(currentWebnovelProjectInfo.latestChapter || '1');
    const { result } = await api('/api/webnovel/query', {
      method:'POST',
      body: JSON.stringify({ projectRoot: queryProjectRoot, projectId: queryProjectId, query, chapter })
    });
    if (queryProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(queryProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || queryProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    lastWebnovelQueryResult = { ...result, query };
    setBridgeChapter(result.chapter || chapter);
    $('webnovelQueryInfo').innerHTML = renderKnowledgeCard(result);
    setStatus(result.fallback ? '知识查询返回 fallback' : '知识查询完成', result.fallback ? '' : 'ok');
  } catch (e) {
    if (queryProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(queryProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || queryProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    $('webnovelQueryInfo').innerHTML = renderBridgePlaceholder(e.message);
    setStatus(e.message, 'error');
  } finally {
    if (queryProjectEpoch === novelProjectSessionEpoch
      && normalizeNovelProjectPath(queryProjectRoot) === normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      && queryProjectId === String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) {
      $('runWebnovelQuery').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'query');
    }
  }
}
async function runWebnovelReviewAction() {
  const reviewProjectRoot = String(currentWebnovelProjectInfo?.projectRoot || '');
  const reviewProjectId = String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase();
  const reviewProjectEpoch = novelProjectSessionEpoch;
  if (!reviewProjectRoot || !reviewProjectId || !supportsNovelCapability(currentWebnovelProjectInfo, 'review')) {
    return setStatus(capabilityUnavailableMessage(currentWebnovelProjectInfo, 'review', '请先读取并识别包含正文的小说项目。'), 'error');
  }
  $('runWebnovelReview').disabled = true;
  $('webnovelReviewInfo').innerHTML = renderBridgePlaceholder('正在加载 /api/webnovel/review ...');
  try {
    const chapter = parseBridgeChapter(currentWebnovelProjectInfo.latestChapter || '1');
    const { result } = await api('/api/webnovel/review', {
      method:'POST',
      body: JSON.stringify({ projectRoot: reviewProjectRoot, projectId: reviewProjectId, chapter })
    });
    if (reviewProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(reviewProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || reviewProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    setBridgeChapter(result.chapter || chapter);
    $('webnovelReviewInfo').innerHTML = renderReviewCard(result);
    setStatus(result.fallback ? '审查报告返回 fallback' : '审查报告已生成', result.fallback ? '' : 'ok');
  } catch (e) {
    if (reviewProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(reviewProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || reviewProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    $('webnovelReviewInfo').innerHTML = renderBridgePlaceholder(e.message);
    setStatus(e.message, 'error');
  } finally {
    if (reviewProjectEpoch === novelProjectSessionEpoch
      && normalizeNovelProjectPath(reviewProjectRoot) === normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      && reviewProjectId === String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) {
      $('runWebnovelReview').disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'review');
    }
  }
}
function renderObsidianPageCard(result = {}) {
  if (result.fallback) {
    return renderBridgeSection({
      title: 'Obsidian 关系页',
      stateLabel: 'fallback',
      stateTone: 'danger',
      primary: [
        { label: '实体', value: result.entity || '—', tone: 'danger' },
        { label: '章节', value: result.chapter || 0, tone: 'danger' },
        { label: '状态', value: '未生成', tone: 'danger' }
      ],
      body: `<p class="bridgeBody">${escapeHtml(result.error || '关系页生成失败')}</p>`,
      raw: result.queryResult ? renderBridgeRaw(result.queryResult, '查看底层 query 返回') : ''
    });
  }
  const relationTypes = [...new Set((result.relationships || []).map(item => String(item?.relation || '关联').trim()).filter(Boolean))];
  const preview = String(result.markdown || '').trim();
  const previewLines = preview ? preview.split(/\r?\n/).slice(0, 24).join('\n') : '';
  return renderBridgeSection({
    title: 'Obsidian 关系页',
    stateLabel: result.exportToVault ? '已导出' : '预览',
    stateTone: result.exportToVault ? 'ok' : 'warn',
    primary: [
      { label: '实体', value: result.entity || '—', tone: 'ok' },
      { label: '章节', value: result.chapter || 0, tone: 'ok' },
      { label: '关系数', value: (result.relationships || []).length, tone: 'muted' },
      { label: '标题', value: result.noteTitle || '关系页', tone: 'default' }
    ],
    secondary: [
      result.noteRelativePath ? { label: '相对路径', value: result.noteRelativePath, tone: result.exportToVault ? 'ok' : 'warn' } : null,
      result.vaultPath ? { label: 'Vault', value: result.vaultPath, tone: 'muted' } : null,
      result.notePath ? { label: '导出文件', value: result.notePath, tone: 'ok' } : null,
      result.source ? { label: '来源', value: result.source, tone: result.source === 'local-compatible' ? 'warn' : 'default' } : null
    ],
    tags: relationTypes.length ? relationTypes : ['关系链路'],
    body: [
      `<div class="bridgeReviewSummary">${escapeHtml(result.exportToVault ? '已生成并写入 Obsidian 关系页，可直接在 Vault 中打开。' : '当前为只读预览；点击“导出到 Obsidian”后才会真正写入文件。')}</div>`,
      result.noteUrl ? `<div class="bridgeReviewMeta">Obsidian URI：${escapeHtml(result.noteUrl)}</div>` : '',
      `<details class="bridgeRaw" open><summary>查看关系页 Markdown 预览</summary><pre>${escapeHtml(previewLines)}${preview.split(/\r?\n/).length > 24 ? '\n…' : ''}</pre></details>`
    ].filter(Boolean).join(''),
    raw: renderBridgeRaw({ noteRelativePath: result.noteRelativePath, notePath: result.notePath, noteUrl: result.noteUrl }, '查看导出元数据')
  });
}
function renderObsidianNoteCards(items = [], emptyText = '暂无派生页面。') {
  const valid = items.filter(item => item && (item.noteRelativePath || item.notePath || item.entity || item.noteTitle));
  if (!valid.length) return `<p class="bridgeBody">${escapeHtml(emptyText)}</p>`;
  return `<div class="bridgeNoteList">${valid.slice(0, 12).map(item => `
    <article class="bridgeNoteCard">
      <strong>${escapeHtml(item.entity || item.noteTitle || '未命名页面')}</strong>
      <div class="bridgeNoteMeta">${escapeHtml([item.noteRelativePath || '', item.notePath || ''].filter(Boolean).join(' · ') || '预览未写入')}</div>
      <div class="bridgeNoteMeta">${escapeHtml([
        item.firstAppearanceChapter ? `首次出现 第${String(item.firstAppearanceChapter).padStart(3, '0')}章` : '',
        item.outgoingCount != null ? `出站 ${item.outgoingCount}` : '',
        item.incomingCount != null ? `入站 ${item.incomingCount}` : ''
      ].filter(Boolean).join(' / '))}</div>
    </article>`).join('')}</div>`;
}

function renderObsidianOverviewCard(result = {}) {
  if (result.fallback) {
    return renderBridgeSection({
      title: 'Obsidian 全书总览',
      stateLabel: 'fallback',
      stateTone: 'danger',
      primary: [
        { label: '章节', value: result.chapter || 0, tone: 'danger' },
        { label: '状态', value: '未生成', tone: 'danger' }
      ],
      body: `<p class="bridgeBody">${escapeHtml(result.error || '全书总览生成失败')}</p>`
    });
  }
  const overview = result.overviewPage || {};
  const preview = String(result.markdown || overview.markdown || '').trim();
  const previewLines = preview ? preview.split(/\r?\n/).slice(0, 24).join('\n') : '';
  return renderBridgeSection({
    title: 'Obsidian 全书总览',
    stateLabel: result.exportToVault ? '已导出' : '预览',
    stateTone: result.exportToVault ? 'ok' : 'warn',
    primary: [
      { label: '人物数', value: result.characterCount || overview.characterCount || 0, tone: 'ok' },
      { label: '关系边', value: result.relationshipCount || overview.relationshipCount || 0, tone: 'ok' },
      { label: '章节覆盖', value: overview.chapterCount || 0, tone: 'muted' },
      { label: '标题', value: overview.noteTitle || '全书人物关系总览' }
    ],
    secondary: [
      result.noteRelativePath ? { label: '相对路径', value: result.noteRelativePath, tone: result.exportToVault ? 'ok' : 'warn' } : null,
      result.vaultPath ? { label: 'Vault', value: result.vaultPath, tone: 'muted' } : null,
      result.notePath ? { label: '导出文件', value: result.notePath, tone: 'ok' } : null,
      result.source ? { label: '来源', value: result.source, tone: result.source === 'local-compatible' ? 'warn' : 'default' } : null
    ],
    tags: (overview.relationTypes || []).length ? overview.relationTypes : ['人物总览'],
    body: [
      `<div class="bridgeReviewSummary">${escapeHtml(result.exportToVault ? '已导出全书人物关系总览，并同步写入人物页。' : '当前为全书人物关系总览预览；点击“导出全书总览”后才会真正写入文件。')}</div>`,
      renderObsidianNoteCards(result.characterPages || [], '暂无人物页。'),
      `<details class="bridgeRaw" open><summary>查看全书总览 Markdown 预览</summary><pre>${escapeHtml(previewLines)}${preview.split(/\r?\n/).length > 24 ? '\n…' : ''}</pre></details>`
    ].filter(Boolean).join(''),
    raw: renderBridgeRaw({ noteRelativePath: result.noteRelativePath, notePath: result.notePath, noteUrl: result.noteUrl }, '查看总览导出元数据')
  });
}

async function buildWebnovelObsidianPageAction(exportToVault = false) {
  const obsidianPageProjectRoot = String(currentWebnovelProjectInfo?.projectRoot || '');
  const obsidianPageProjectId = String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase();
  const obsidianPageProjectEpoch = novelProjectSessionEpoch;
  if (!obsidianPageProjectRoot || !obsidianPageProjectId || !supportsNovelCapability(currentWebnovelProjectInfo, 'obsidian')) {
    return setStatus(capabilityUnavailableMessage(currentWebnovelProjectInfo, 'obsidian', '请先读取并识别具有关系数据来源的小说项目。'), 'error');
  }
  const query = $('webnovelQueryInput')?.value?.trim() || lastWebnovelQueryResult?.query || '';
  if (!query) return setStatus('请先输入人物关系查询，例如“陆照夜 第25章 关系”', 'error');
  const actionButton = exportToVault ? $('exportWebnovelObsidianPage') : $('buildWebnovelObsidianPage');
  if (actionButton) actionButton.disabled = true;
  if ($('webnovelObsidianInfo')) $('webnovelObsidianInfo').innerHTML = renderBridgePlaceholder(exportToVault ? '正在导出 Obsidian 关系页 ...' : '正在生成 Obsidian 关系页预览 ...');
  try {
    const chapter = parseBridgeChapter(currentWebnovelProjectInfo.latestChapter || '1');
    const vaultPath = $('webnovelObsidianVaultPath')?.value?.trim() || '';
    const { result } = await api('/api/webnovel/obsidian-relationship-page', {
      method: 'POST',
      body: JSON.stringify({ projectRoot: obsidianPageProjectRoot, projectId: obsidianPageProjectId, chapter, query, vaultPath, exportToVault })
    });
    if (obsidianPageProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(obsidianPageProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || obsidianPageProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    lastWebnovelObsidianPageResult = result;
    $('webnovelObsidianInfo').innerHTML = renderObsidianPageCard(result);
    setStatus(result.fallback
      ? 'Obsidian 关系页生成失败'
      : (exportToVault ? 'Obsidian 关系页、人物页与总览已导出' : 'Obsidian 关系页预览已生成'), result.fallback ? 'error' : 'ok');
  } catch (e) {
    if (obsidianPageProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(obsidianPageProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || obsidianPageProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    if ($('webnovelObsidianInfo')) $('webnovelObsidianInfo').innerHTML = renderBridgePlaceholder(e.message);
    setStatus(e.message, 'error');
  } finally {
    if (actionButton && obsidianPageProjectEpoch === novelProjectSessionEpoch
      && normalizeNovelProjectPath(obsidianPageProjectRoot) === normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      && obsidianPageProjectId === String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) {
      actionButton.disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'obsidian');
    }
  }
}

async function buildWebnovelObsidianOverviewAction(exportToVault = false) {
  const obsidianOverviewProjectRoot = String(currentWebnovelProjectInfo?.projectRoot || '');
  const obsidianOverviewProjectId = String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase();
  const obsidianOverviewProjectEpoch = novelProjectSessionEpoch;
  if (!obsidianOverviewProjectRoot || !obsidianOverviewProjectId || !supportsNovelCapability(currentWebnovelProjectInfo, 'obsidian')) {
    return setStatus(capabilityUnavailableMessage(currentWebnovelProjectInfo, 'obsidian', '请先读取并识别具有关系数据来源的小说项目。'), 'error');
  }
  const actionButton = exportToVault ? $('exportWebnovelObsidianOverview') : $('buildWebnovelObsidianOverview');
  if (actionButton) actionButton.disabled = true;
  if ($('webnovelObsidianOverviewInfo')) $('webnovelObsidianOverviewInfo').innerHTML = renderBridgePlaceholder(exportToVault ? '正在导出全书人物关系总览 ...' : '正在生成全书人物关系总览预览 ...');
  try {
    const chapter = parseBridgeChapter(currentWebnovelProjectInfo.latestChapter || '1');
    const vaultPath = $('webnovelObsidianVaultPath')?.value?.trim() || '';
    const entity = $('webnovelQueryInput')?.value?.trim() || lastWebnovelQueryResult?.entity || '';
    const { result } = await api('/api/webnovel/obsidian-relationship-overview', {
      method: 'POST',
      body: JSON.stringify({ projectRoot: obsidianOverviewProjectRoot, projectId: obsidianOverviewProjectId, chapter, entity, vaultPath, exportToVault })
    });
    if (obsidianOverviewProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(obsidianOverviewProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || obsidianOverviewProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    lastWebnovelObsidianOverviewResult = result;
    $('webnovelObsidianOverviewInfo').innerHTML = renderObsidianOverviewCard(result);
    setStatus(result.fallback
      ? 'Obsidian 全书总览生成失败'
      : (exportToVault ? 'Obsidian 全书总览与人物页已导出' : 'Obsidian 全书总览预览已生成'), result.fallback ? 'error' : 'ok');
  } catch (e) {
    if (obsidianOverviewProjectEpoch !== novelProjectSessionEpoch
      || normalizeNovelProjectPath(obsidianOverviewProjectRoot) !== normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      || obsidianOverviewProjectId !== String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) return null;
    if ($('webnovelObsidianOverviewInfo')) $('webnovelObsidianOverviewInfo').innerHTML = renderBridgePlaceholder(e.message);
    setStatus(e.message, 'error');
  } finally {
    if (actionButton && obsidianOverviewProjectEpoch === novelProjectSessionEpoch
      && normalizeNovelProjectPath(obsidianOverviewProjectRoot) === normalizeNovelProjectPath(currentWebnovelProjectInfo?.projectRoot)
      && obsidianOverviewProjectId === String(currentWebnovelProjectInfo?.projectId || '').trim().toLowerCase()) {
      actionButton.disabled = !supportsNovelCapability(currentWebnovelProjectInfo, 'obsidian');
    }
  }
}

function renderProjectInfoBadge(label, value, tone = 'default') {
  const safeLabel = escapeHtml(label);
  const safeValue = escapeHtml(formatBridgeValue(value));
  if (tone === 'warn') return `<span class="projectInfoBadge projectInfoBadge--warn"><small>${safeLabel}</small><b>${safeValue}</b></span>`;
  if (tone === 'ok') return `<span class="projectInfoBadge projectInfoBadge--ok"><small>${safeLabel}</small><b>${safeValue}</b></span>`;
  if (tone === 'muted') return `<span class="projectInfoBadge projectInfoBadge--muted"><small>${safeLabel}</small><b>${safeValue}</b></span>`;
  return `<span class="projectInfoBadge"><small>${safeLabel}</small><b>${safeValue}</b></span>`;
}
function projectReadinessText(projectInfo = {}) {
  if (!projectInfo?.projectRoot) return '等待读取';
  if (projectInfo.compatibilityMode) return '只读兼容';
  if (projectInfo.mainlineReady) return '标准就绪';
  return '部分就绪';
}
function renderProjectDashboardCard({ label, value, meta = '', tone = 'default' }) {
  return `<article class="projectDashboardCard projectDashboardCard--${escapeHtml(tone)}"><small>${escapeHtml(label)}</small><strong>${escapeHtml(formatBridgeValue(value))}</strong>${meta ? `<span>${escapeHtml(meta)}</span>` : ''}</article>`;
}
function renderProjectInfo(projectInfo = null) {
  if (!$('projectInfoCard') || !$('projectInfoTitle') || !$('projectInfoMeta')) return;
  if (!projectInfo?.projectRoot) {
    $('projectInfoCard').className = 'projectInfoCard empty';
    $('projectInfoTitle').textContent = '项目识别';
    $('projectInfoMeta').innerHTML = '读取本地小说项目后，这里会展示项目布局、当前章节、资源数量和可用的桥接能力。';
    if ($('sidebarProjectStatus')) $('sidebarProjectStatus').textContent = '未导入';
    return;
  }
  const resourceTotal = ['chapterCount','outlineCount','settingCount','projectCount','specCount','memoryCount','commitCount','reviewCount','eventCount']
    .reduce((sum, key) => sum + (Number(projectInfo[key]) || 0), 0);
  const dashboardCards = [
    { label: '当前章节', value: projectInfo.latestChapter || 0, meta: `${projectInfo.chapterCount || 0} 章正文`, tone: 'ok' },
    { label: '桥接模式', value: projectReadinessText(projectInfo), meta: projectInfo.adapter || projectInfo.compatibilityMode || '', tone: projectInfo.compatibilityMode ? 'warn' : 'ok' },
    { label: '主线状态', value: projectInfo.mainlineReady ? 'READY' : 'FALLBACK', meta: projectInfo.latestCommitStatus || '提交状态未知', tone: projectInfo.mainlineReady ? 'ok' : 'warn' },
    { label: '资源总量', value: resourceTotal, meta: `设定 ${projectInfo.settingCount || 0} · 大纲 ${projectInfo.outlineCount || 0} · review ${projectInfo.reviewCount || 0}`, tone: 'default' }
  ];
  const capabilityLabels = { context: '上下文', query: '查询', review: '审查', obsidian: 'Obsidian' };
  const capabilityBadges = Object.entries(capabilityLabels).map(([key, label]) => ({
    label,
    value: supportsNovelCapability(projectInfo, key) ? '可用' : '不可用',
    tone: supportsNovelCapability(projectInfo, key) ? 'ok' : 'warn'
  }));
  const statusBadges = [
    { label: '类型', value: projectInfo.kind === 'novel' ? '小说项目' : projectInfo.kind, tone: 'default' },
    { label: '最近提交', value: projectInfo.latestCommitStatus || '未知', tone: 'default' },
    projectInfo.adapter ? { label: '适配器', value: projectInfo.adapter, tone: 'default' } : null,
    projectInfo.sourceLayout ? { label: '来源', value: projectInfo.sourceLayout, tone: 'default' } : null,
    projectInfo.compatibilityMode ? { label: '兼容模式', value: projectInfo.compatibilityMode, tone: 'warn' } : null,
    { label: '只读安全', value: projectInfo.compatibilityMode ? 'enabled' : 'n/a', tone: projectInfo.compatibilityMode ? 'ok' : 'muted' },
    ...capabilityBadges
  ].filter(Boolean);
  const countBadges = [
    { label: '正文', value: projectInfo.chapterCount || 0 },
    { label: '大纲', value: projectInfo.outlineCount || 0 },
    { label: '设定', value: projectInfo.settingCount || 0 },
    { label: '立项', value: projectInfo.projectCount || 0 },
    projectInfo.specCount != null ? { label: '规格', value: projectInfo.specCount } : null,
    { label: '记忆', value: projectInfo.memoryCount || 0 },
    { label: 'commit', value: projectInfo.commitCount || 0 },
    { label: 'review', value: projectInfo.reviewCount || 0 },
    { label: 'event', value: projectInfo.eventCount || 0 }
  ].filter(Boolean);
  $('projectInfoCard').className = 'projectInfoCard projectDashboard';
  if ($('sidebarProjectStatus')) $('sidebarProjectStatus').textContent = `${projectInfo.projectName || '项目'}${projectInfo.latestChapter ? ` / 第 ${projectInfo.latestChapter} 章` : ''}`;
  $('projectInfoTitle').textContent = `${projectInfo.projectName || '未命名项目'} · 项目仪表盘`;
  $('projectInfoMeta').innerHTML = `
    <div class="projectDashboardGrid">${dashboardCards.map(renderProjectDashboardCard).join('')}</div>
    <div class="projectInfoGroup projectInfoGroup--status">${statusBadges.map(item => renderProjectInfoBadge(item.label, item.value, item.tone)).join('')}</div>
    <div class="projectInfoGroup projectInfoGroup--counts">${countBadges.map(item => renderProjectInfoBadge(item.label, item.value, 'muted')).join('')}</div>
    <div class="projectInfoPath">${escapeHtml(projectInfo.projectRoot || '')}</div>`;
}
function extractEmbeddedReviewBlock(text = '') {
  const parsed = parseEmbeddedReviewBlock(text);
  if (!parsed) return null;
  return {
    beforeText: parsed.beforeText,
    blockText: parsed.raw
  };
}
function normalizeReviewLine(value = '') {
  return String(value || '').replace(/^[-•\s]+/, '').trim();
}
function parseEmbeddedReviewBlock(text = '') {
  const source = String(text || '').trim();
  if (!source) return null;
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex(line => /^自动评分\s*$/.test(String(line).trim()));
  if (start < 0) return null;
  const blockText = lines.slice(start).join('\n').trim();
  const totalMatch = blockText.match(/总分[:：]\s*(\d{1,3})\s*\/\s*100/);
  if (!totalMatch) return null;
  const sectionMatch = blockText.match(/分项评分[:：]\s*([\s\S]*?)(?:可执行修改建议[:：]|$)/);
  const suggestionMatch = blockText.match(/可执行修改建议[:：]\s*([\s\S]*)$/);
  const dimensionLines = sectionMatch?.[1]
    ? sectionMatch[1].split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    : [];
  const dimensions = [];
  for (let i = 0; i < dimensionLines.length; i += 1) {
    const line = dimensionLines[i];
    const match = line.match(/^([^：:]+)[:：]\s*(\d{1,3})\s*\/\s*100\s*$/);
    if (!match) continue;
    const label = match[1].trim();
    const score = Number(match[2]);
    let comment = '';
    let j = i + 1;
    while (j < dimensionLines.length && !/^([^：:]+)[:：]\s*\d{1,3}\s*\/\s*100\s*$/.test(dimensionLines[j])) {
      comment = `${comment}${comment ? ' ' : ''}${normalizeReviewLine(dimensionLines[j])}`;
      j += 1;
    }
    i = j - 1;
    dimensions.push({ label, score, comment });
  }
  const suggestions = suggestionMatch?.[1]
    ? suggestionMatch[1]
        .split(/\r?\n/)
        .map(line => normalizeReviewLine(line).replace(/^\d+[.)、]\s*/, ''))
        .filter(Boolean)
    : [];
  return {
    total: Number(totalMatch[1]),
    dimensions,
    suggestions,
    beforeText: lines.slice(0, start).join('\n').replace(/\n{3,}/g, '\n\n').trimEnd(),
    raw: blockText
  };
}
function getDisplayOutput(text = '') {
  return String(text || '');
}
function scoreToneClass(score = 0) {
  const value = Number(score) || 0;
  if (value >= 90) return 'excellent';
  if (value >= 80) return 'good';
  if (value >= 70) return 'medium';
  return 'warn';
}
function scoreSummaryText(score = 0) {
  const value = Number(score) || 0;
  if (value >= 90) return '可直接进入下一轮创作';
  if (value >= 80) return '主体稳定，适合按建议微调';
  if (value >= 70) return '结构可用，但还需要重点修订';
  return '建议先做大修，再继续推进';
}
function buildFallbackDimensions(score = {}) {
  const dims = { length:'长度', structure:'结构', substance:'内容', expression:'表达', platformFit:'适配' };
  return Object.entries(score.dimensions || {}).map(([k, v]) => ({ label: dims[k] || k, score: Number(v) || 0, comment: '' }));
}
const novelPublicationStatusLabels = {
  publish_ready: '自动检查通过',
  needs_work: '未通过自动检查',
  unassessed: '尚未评估'
};
const novelIssueStatusLabels = {
  resolved: '已解决',
  partially_resolved: '部分解决',
  unresolved: '未解决'
};
const novelRhythmProfileLabels = {
  connected: '连贯叙事',
  balanced: '均衡节奏',
  punchy: '快节奏'
};
function normalizeNovelPublicationAssessment(assessment = null) {
  if (!assessment || typeof assessment !== 'object') {
    return {
      version: 1,
      status: 'unassessed',
      reasonCodes: ['legacy_unassessed'],
      retryable: false,
      scores: { formatHealth: null, editorialQuality: null, retentionPotential: null },
      rhythm: null,
      issues: [],
      verification: { valid: false, attempts: 0, summary: '', nextActions: [] }
    };
  }
  return assessment;
}
function qualityScoreValue(value) {
  if (value === null || value === undefined || value === '') return '--';
  const number = Number(value);
  return Number.isFinite(number) ? String(Math.max(0, Math.min(100, number))) : '--';
}
function renderNovelPublicationAssessment(rawAssessment = null) {
  const assessment = normalizeNovelPublicationAssessment(rawAssessment);
  const status = novelPublicationStatusLabels[assessment.status] ? assessment.status : 'unassessed';
  const scores = assessment.scores || {};
  const rhythm = assessment.rhythm;
  const issues = Array.isArray(assessment.issues) ? assessment.issues : [];
  const verification = assessment.verification || {};
  const reader = assessment.readerReview;
  const readerHtml = `<section class="novelQualitySection">
    <div class="scoreSectionHead"><h3>读者盲读</h3><p>${reader ? (reader.valid ? '已完成 · 仅阅读正文' : '未完成 · 可重新复审') : '未记录'}</p></div>
    <p>${escapeHtml(reader?.summary || (reader ? '盲读结果未通过校验，请重新复审。' : '此记录尚未包含独立读者检查。'))}</p>
  </section>`;
  const sceneAssessment = assessment.sceneAssessment;
  const sceneResults = Array.isArray(sceneAssessment?.results) ? sceneAssessment.results.filter(scene => scene && typeof scene === 'object') : [];
  const sceneComplete = sceneAssessment?.valid === true && sceneResults.length > 0;
  const sceneLabels = { fulfilled: ['已落实', 'resolved'], partial: ['部分落实', 'partially_resolved'], missing: ['未落实', 'unresolved'] };
  const sceneSummary = !sceneAssessment ? '未记录' : !sceneComplete ? '未完成' : sceneResults.every(scene => scene.status === 'fulfilled') ? '已完成 · 全部落实' : '已完成 · 仍有场景待完善';
  const sceneProblems = Array.isArray(sceneAssessment?.problems) ? sceneAssessment.problems : [];
  const sceneHtml = `<section class="novelQualitySection">
    <div class="scoreSectionHead"><h3>场景验收</h3><p>${escapeHtml(sceneSummary)}</p></div>
    ${!sceneAssessment ? '<p>此记录尚未包含逐场景验收。</p>' : !sceneComplete ? '<p>场景验收结果尚未通过校验，请重新复审。</p>' : ''}
    ${sceneProblems.length ? `<ul>${sceneProblems.map(problem => `<li>${escapeHtml(problem)}</li>`).join('')}</ul>` : ''}
    ${sceneResults.length ? `<ol class="novelIssueLedger">${sceneResults.map(scene => {
      const [label, issueStatus] = sceneComplete && Object.hasOwn(sceneLabels, scene.status) ? sceneLabels[scene.status] : ['未确认', 'unresolved'];
      return `<li>
        <div class="novelIssueHead"><strong>${escapeHtml(scene.id || '--')}</strong><span data-issue-status="${issueStatus}">${escapeHtml(label)}</span></div>
        <dl>
          <div><dt>正文证据</dt><dd>${escapeHtml(scene.evidence || '暂无')}</dd></div>
          <div><dt>实际变化</dt><dd>${escapeHtml(scene.change || '尚未体现')}</dd></div>
          <div><dt>剩余问题</dt><dd>${escapeHtml(scene.remainingProblem || (sceneComplete && scene.status === 'fulfilled' ? '无' : '待复审'))}</dd></div>
        </dl>
      </li>`;
    }).join('')}</ol>` : ''}
  </section>`;
  const remainingSuggestions = issues.filter(issue => issue.status !== 'resolved').length;
  const statusDetail = status === 'publish_ready'
    ? `${remainingSuggestions ? `自动检查通过，仍有 ${remainingSuggestions} 项建议。` : '自动检查通过，本次检查未发现未解决问题。'}此结果不代表人工审稿认可，具体意见见下方证据。`
    : (status === 'needs_work'
      ? '正文已保留且可以保存，但不应标记为可发布成稿。'
      : '该章节没有可用的语义复审记录。');
  const usesContextualRhythm = rhythm?.profile === 'connected' && Number.isFinite(rhythm.fragmentedSentenceRatio);
  const rhythmHtml = rhythm ? `
    <section class="novelQualitySection">
      <div class="scoreSectionHead"><h3>叙述节奏</h3><p>${escapeHtml(novelRhythmProfileLabels[rhythm.profile] || rhythm.profile || '连贯叙事')} · ${rhythm.eligible ? (rhythm.passes ? '通过' : '需要调整') : '样本句数不足，仅展示数据'}</p></div>
      <div class="novelRhythmMetrics">
        <article><small>${usesContextualRhythm ? '计入拦截的短句占比' : '短叙述句占比'}</small><strong>${qualityScoreValue(usesContextualRhythm ? rhythm.fragmentedSentenceRatio : rhythm.shortSentenceRatio)}%</strong><span>上限 ${qualityScoreValue(rhythm.thresholds?.shortSentenceRatio)}%${usesContextualRhythm ? ` · 全部短叙述句 ${qualityScoreValue(rhythm.shortSentenceRatio)}%` : ''}</span></article>
        <article><small>微短句占比</small><strong>${qualityScoreValue(rhythm.microSentenceRatio)}%</strong><span>上限 ${qualityScoreValue(rhythm.thresholds?.microSentenceRatio)}%</span></article>
        <article><small>连续短段</small><strong>${qualityScoreValue(rhythm.maxConsecutiveShortParagraphs)}</strong><span>上限 ${qualityScoreValue(rhythm.thresholds?.maxConsecutiveShortParagraphs)}</span></article>
      </div>
    </section>` : '';
  const issuesHtml = issues.length ? `
    <section class="novelQualitySection">
      <div class="scoreSectionHead"><h3>问题证据</h3><p>按服务器问题编号排序，可直接对照原稿与返修稿。</p></div>
      <ol class="novelIssueLedger">${issues.map(issue => `
        <li>
          <div class="novelIssueHead"><strong>${escapeHtml(issue.id || '--')} · ${issue.severity === 'major' ? '主要问题' : '次要问题'}</strong><span data-issue-status="${escapeHtml(issue.status || 'unresolved')}">${escapeHtml(novelIssueStatusLabels[issue.status] || '未解决')}</span></div>
          <dl>
            ${issue.source === 'reader' ? '<div><dt>问题来源</dt><dd>读者盲读</dd></div>' : ''}
            <div><dt>原始证据</dt><dd>${escapeHtml(issue.evidence || '未提供')}</dd></div>
            ${Array.isArray(issue.relatedEvidence) ? issue.relatedEvidence.filter(quote => typeof quote === 'string' && quote.trim()).slice(0, 3).map((quote, index) => `<div><dt>关联证据 ${index + 1}</dt><dd>${escapeHtml(quote)}</dd></div>`).join('') : ''}
            <div><dt>返修证据</dt><dd>${escapeHtml(issue.revisedEvidence || '暂无')}</dd></div>
            <div><dt>剩余问题</dt><dd>${escapeHtml(issue.remainingProblem || (issue.status === 'resolved' ? '无' : issue.fix || '待复审'))}</dd></div>
          </dl>
        </li>`).join('')}</ol>
    </section>` : `
    <section class="novelQualityEmpty" role="status">
      <strong>${status === 'publish_ready' ? '本次检查未发现未解决问题' : '暂无可展示的问题证据'}</strong>
      <p>${escapeHtml(verification.summary || '完成语义复审后，这里会显示逐条证据。')}</p>
    </section>`;
  const retryAction = assessment.retryable
    ? '<button id="reverifyNovelQuality" type="button" class="ghost">重新语义复审</button>'
    : '';
  $('scoreBox').classList.remove('empty');
  $('scoreBox').className = `scoreBox novelQualityBox novelQualityBox--${status}`;
  $('scoreBox').innerHTML = `
    <section class="novelQualityHero">
      <div>
        <p class="scoreKicker">Publication Readiness</p>
        <h3><span class="novelPublicationBadge" data-publication-status="${status}">${novelPublicationStatusLabels[status]}</span></h3>
        <p>${statusDetail}</p>
      </div>
      ${retryAction}
    </section>
    <section class="novelQualityScores" aria-label="章节三项质量结果">
      <article><small>格式健康</small><strong>${qualityScoreValue(scores.formatHealth)}</strong><span>确定性格式与长度</span></article>
      <article><small>编辑质量</small><strong>${qualityScoreValue(scores.editorialQuality)}</strong><span>语义、人物与连续性</span></article>
      <article><small>追读潜力</small><strong>${qualityScoreValue(scores.retentionPotential)}</strong><span>节奏、钩子与回报</span></article>
    </section>
    ${rhythmHtml}
    ${readerHtml}
    ${sceneHtml}
    ${issuesHtml}`;
  if ($('scorePanel')) $('scorePanel').open = true;
  if ($('reverifyNovelQuality')) $('reverifyNovelQuality').onclick = () => reverifyCurrentNovelQuality();
}
async function reverifyCurrentNovelQuality() {
  if (!currentNovelPipeline?.id || !currentNovelPipeline?.stages?.revision?.output) {
    return setStatus('当前没有可重新复审的最终返修稿', 'error');
  }
  const originalProse = String(currentNovelPipeline?.stages?.revision?.output || '');
  const button = $('reverifyNovelQuality');
  if (button) button.disabled = true;
  try {
    setStatus('正在重新进行语义复审，不会改写正文...', '');
    const data = await requestRealNovelPipeline(
      `/api/novel-pipelines/${encodeURIComponent(currentNovelPipeline.id)}/reverify`,
      { method: 'POST' }
    );
    if (String(data.pipeline?.stages?.revision?.output || '') !== originalProse) {
      throw new Error('重新复审返回的正文与已保存返修稿不一致');
    }
    const publicationAssessment = data.pipeline.stages.revision.publicationAssessment;
    lastRunResult = { ...(lastRunResult || {}), pipeline: data.pipeline, publicationAssessment };
    renderNovelPublicationAssessment(publicationAssessment);
    updateChapterSaveDock(lastRunResult);
    setStatus(`语义复审完成：${novelPublicationStatusLabels[publicationAssessment?.status] || '尚未评估'}`, 'ok');
    return data.pipeline;
  } catch (error) {
    setStatus(error.message, 'error');
    if (button) button.disabled = false;
    return null;
  }
}
function renderScore(score = {}, rawOutput = '', fallbackStats = null) {
  const review = Array.isArray(score?.dimensions)
    ? score
    : (rawOutput ? parseEmbeddedReviewBlock(rawOutput) : null);
  const hasStructuredReview = Array.isArray(score?.dimensions);
  const reviewMode = score?.mode || (review?.dimensions?.length ? 'deep' : 'quick');
  const dimensions = review?.dimensions?.length ? review.dimensions : buildFallbackDimensions(score);
  const suggestions = review?.suggestions?.length ? review.suggestions : (score.suggestions || []);
  const total = review?.total ?? score.total ?? 0;
  const stats = fallbackStats || score.stats || { characters: 0, paragraphs: 0, sentences: 0, aiSmellMarkers: 0 };
  const tone = scoreToneClass(total);
  $('scoreBox').classList.remove('empty');
  $('scoreBox').className = `scoreBox scoreBox--${tone}`;
  $('scoreBox').innerHTML = `
    <section class="scoreHero scoreHero--${tone}">
      <div class="scoreHeroMain">
        <div class="scoreRing" style="--score:${Math.max(0, Math.min(100, Number(total) || 0))}">
          <div class="scoreRingInner"><strong>${total}</strong><small>/100</small></div>
        </div>
        <div class="scoreHeroCopy">
          <p class="scoreKicker">章节评分总览</p>
          <h3>${scoreSummaryText(total)}</h3>
          <p>${hasStructuredReview
            ? (reviewMode === 'quick'
              ? '现在评分结果已由后端独立二次评审生成，当前为快速评审：只给总分和建议。'
              : '现在评分结果已由后端独立二次评审生成，正文输出与评审输出彻底分离。')
            : (review?.dimensions?.length
              ? '当前评分结果来自兼容模式解析，建议继续迁移为后端结构化评审。'
              : '当前仍使用系统基础评分或手动打分；如果想看更细的评语，请打开“生成后自动评审”。')}</p>
        </div>
      </div>
      <div class="scoreStatsGrid">
        <article><small>字符</small><strong>${stats.characters || 0}</strong></article>
        <article><small>段落</small><strong>${stats.paragraphs || 0}</strong></article>
        <article><small>句子</small><strong>${stats.sentences || 0}</strong></article>
        <article><small>模板词</small><strong>${stats.aiSmellMarkers || 0}</strong></article>
      </div>
    </section>
    <section class="scoreDimensionBoard">
      <div class="scoreSectionHead"><h3>${hasStructuredReview && reviewMode === 'quick' ? '基础维度估算' : '分项评分'}</h3><p>${hasStructuredReview && reviewMode === 'quick' ? '快速评审不返回详细分项，这里保留系统基础维度估算，方便你先看短板。' : '图表 + 解释，先看短板，再看建议。'}</p></div>
      <div class="scoreDimensionList">${dimensions.map(item => `
        <article class="scoreDimensionCard scoreDimensionCard--${scoreToneClass(item.score)}">
          <div class="scoreDimensionTop">
            <div>
              <strong>${escapeHtml(item.label)}</strong>
              <span>${escapeHtml(item.comment || '当前分项暂无展开说明。')}</span>
            </div>
            <b>${item.score}</b>
          </div>
          <div class="scoreBar"><span style="width:${Math.max(0, Math.min(100, Number(item.score) || 0))}%"></span></div>
        </article>`).join('')}</div>
    </section>
    <section class="scoreAdvicePanel">
      <div class="scoreSectionHead"><h3>修改建议</h3><p>默认只保留可执行项，避免空泛评价。</p></div>
      <ol class="scoreAdviceList">${suggestions.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
    </section>`;
}
function applyLocalImport(mode='append') {
  if (!localImportResult) return setStatus('请先点击“读取预览”', 'error');
  const block = buildLocalImportBlock(localImportResult, { includeAll: true });
  $('sourceText').value = mountLocalImportContext($('sourceText').value, block, mode);
  setStatus(mode === 'replace' ? '已用本地内容替换参考资料' : '已追加本地内容到参考资料', 'ok');
}
function historyApiPath(pathname = '/api/history', projectPath = currentNovelProjectIdentity(), projectId = currentNovelProjectId()) {
  const scopedProjectPath = String(projectPath || '').trim();
  const scopedProjectId = String(projectId || '').trim().toLowerCase();
  if (!scopedProjectPath || !scopedProjectId) return '';
  return `${pathname}${pathname.includes('?') ? '&' : '?'}projectPath=${encodeURIComponent(scopedProjectPath)}&projectId=${encodeURIComponent(scopedProjectId)}`;
}
async function loadHistory() {
  if (!$('historyList')) return;
  const historyProjectEpoch = novelProjectSessionEpoch;
  const historyProjectPath = currentNovelProjectIdentity();
  const historyProjectId = currentNovelProjectId();
  if (!historyProjectPath || !historyProjectId) {
    historyTasks = [];
    selectedHistoryId = '';
    $('historyStatus').textContent = '';
    $('historyList').innerHTML = '<p>读取项目后显示该项目的历史任务。</p>';
    return [];
  }
  const data = await api(historyApiPath('/api/history', historyProjectPath, historyProjectId));
  if (historyProjectEpoch !== novelProjectSessionEpoch
    || normalizeNovelProjectPath(historyProjectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
    || historyProjectId !== currentNovelProjectId()) return null;
  historyTasks = data.tasks || [];
  $('historyStatus').textContent = ` ${historyTasks.length} 条历史`;
  if (!historyTasks.length) {
    $('historyList').innerHTML = '<p>暂无历史任务。完成一次创作后会自动保存。</p>';
    return;
  }
  $('historyList').innerHTML = historyTasks.map(t => `
    <button class="historyItem ${t.id === selectedHistoryId ? 'active' : ''}" data-history-id="${escapeHtml(t.id)}">
      <span><b>${escapeHtml(t.title)}</b><small>${escapeHtml(t.genre)} · ${escapeHtml(t.taskType)} · ${formatTime(t.createdAt)}</small></span>
      <em>${t.scoreTotal == null ? '--' : t.scoreTotal}</em>
      <p>${escapeHtml(t.outputPreview || t.sourcePreview || '')}</p>
    </button>`).join('');
  document.querySelectorAll('[data-history-id]').forEach(btn => btn.onclick = () => selectHistoryTask(btn.dataset.historyId));
}
async function selectHistoryTask(id) {
  const historyProjectEpoch = novelProjectSessionEpoch;
  const historyProjectPath = currentNovelProjectIdentity();
  const historyProjectId = currentNovelProjectId();
  if (!historyProjectPath || !historyProjectId) return setStatus('请先读取当前小说项目', 'error');
  selectedHistoryId = id;
  const { task } = await api(historyApiPath(`/api/history/${encodeURIComponent(id)}`, historyProjectPath, historyProjectId));
  if (historyProjectEpoch !== novelProjectSessionEpoch
    || normalizeNovelProjectPath(historyProjectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
    || historyProjectId !== currentNovelProjectId()) return null;
  $('historyPreview').classList.remove('empty');
  $('historyPreview').innerHTML = `
    <p class="cardLabel">History Preview</p>
    <h3>${escapeHtml(task.title || task.input?.title || '未命名任务')}</h3>
    <div class="historyMeta"><span>${escapeHtml(task.genre || '')}</span><span>${escapeHtml(task.taskType || '')}</span><span>评分 ${task.review?.total ?? task.score?.total ?? '--'}</span></div>
    <p><b>时间</b> ${formatTime(task.createdAt)}</p>
    <p><b>需求</b> ${escapeHtml(task.input?.brief || '无')}</p>
    <p><b>输出预览</b> ${escapeHtml((task.output || '').replace(/\s+/g, ' ').slice(0, 520))}${(task.output || '').length > 520 ? '…' : ''}</p>`;
  await loadHistory();
}
function applyInput(input = {}) {
  for (const key of ['taskType','genre','targetLength','title','audience','tone','brief','sourceText','rubric','chapterNumber','chapterGoal','chapterLength']) {
    if ($(key) && input[key] != null) $(key).value = input[key];
  }
  const nextMode = input.autoReview === false ? 'off' : (input.reviewMode === 'quick' ? 'quick' : 'deep');
  setReviewMode(nextMode);
  autoSelectForGenre();
}
async function loadSelectedHistoryToEditor() {
  if (!selectedHistoryId) return setStatus('请先选择一个历史任务', 'error');
  const historyProjectEpoch = novelProjectSessionEpoch;
  const historyProjectPath = currentNovelProjectIdentity();
  const historyProjectId = currentNovelProjectId();
  if (!historyProjectPath || !historyProjectId) return setStatus('请先读取当前小说项目', 'error');
  const { task } = await api(historyApiPath(`/api/history/${encodeURIComponent(selectedHistoryId)}`, historyProjectPath, historyProjectId));
  if (historyProjectEpoch !== novelProjectSessionEpoch
    || normalizeNovelProjectPath(historyProjectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
    || historyProjectId !== currentNovelProjectId()) return null;
  applyInput(task.input || {});
  $('output').value = task.output || '';
  if (task.review || task.score) renderScore(task.review || task.score, task.rawOutput || task.output || '', task.score?.stats);
  setStatus('已载入历史任务，可继续编辑或处理', 'ok');
}
async function continueHistoryTask(taskType) {
  if (!selectedHistoryId) return setStatus('请先选择一个历史任务', 'error');
  const historyProjectEpoch = novelProjectSessionEpoch;
  const historyProjectPath = currentNovelProjectIdentity();
  const historyProjectId = currentNovelProjectId();
  if (!historyProjectPath || !historyProjectId) return setStatus('请先读取当前小说项目', 'error');
  const instruction = $('continueInstruction').value || `请基于历史任务继续${taskType === 'expand' ? '扩写' : taskType === 'review' ? '评审打分' : '润色优化'}。`;
  const { input } = await api(historyApiPath(`/api/history/${encodeURIComponent(selectedHistoryId)}/continue`, historyProjectPath, historyProjectId), {
    method:'POST',
    body: JSON.stringify({ instruction, taskType, projectPath: historyProjectPath, projectId: historyProjectId })
  });
  if (historyProjectEpoch !== novelProjectSessionEpoch
    || normalizeNovelProjectPath(historyProjectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
    || historyProjectId !== currentNovelProjectId()) return null;
  applyInput(input);
  setStatus('已生成继续优化上下文，正在调用模型...', '');
  await run({
    taskType,
    brief: input.brief,
    ...(input.projectSourceReference ? { projectSourceReference: input.projectSourceReference } : {})
  });
}
function formatTime(iso='') {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}
function currentChapterTitle() {
  const raw = $('chapterNumber')?.value || '';
  const title = $('title')?.value || '';
  if (/第\s*\d+\s*章|第[一二三四五六七八九十百千零〇两]+章/.test(title)) return title;
  if (raw) return /^第/.test(String(raw)) ? String(raw) : `第${String(raw).padStart(3, '0')}章 ${title || ''}`.trim();
  return title || '未命名章节';
}
function isChapterSaveEligible(novelAction = '') {
  return ['writeCurrentChapter', 'nextChapter', 'serialChapters'].includes(novelAction)
    || /^workflow:[^:]+:chapter$/.test(novelAction);
}
function updateChapterSaveDock(data = lastRunResult) {
  if (!$('chapterSaveStatus')) return;
  if ($('genre').value !== 'novel' || !$('output').value.trim()) {
    $('chapterSaveStatus').textContent = '等待章节输出';
    return;
  }
  if (!isChapterSaveEligible(data?.input?.novelAction || '')) {
    $('chapterSaveStatus').textContent = '当前输出是规划或评审资料，不能保存为章节';
    if ($('confirmSaveChapter')) $('confirmSaveChapter').disabled = true;
    return;
  }
  if ($('confirmSaveChapter')) $('confirmSaveChapter').disabled = false;
  const assessment = normalizeNovelPublicationAssessment(data?.publicationAssessment);
  const publicationLabel = novelPublicationStatusLabels[assessment.status] || novelPublicationStatusLabels.unassessed;
  const autoSaveEnabled = $('singleChapterAutoSave')?.checked;
  $('chapterSaveStatus').textContent = autoSaveEnabled
    ? `本章已生成，将自动保存：${currentChapterTitle()} · 发布状态：${publicationLabel}`
    : `待确认保存：${currentChapterTitle()} · 发布状态：${publicationLabel}`;
}
async function confirmSaveChapter(options = {}) {
  if (!isChapterSaveEligible(options.novelAction || lastRunResult?.input?.novelAction || '')) {
    return setStatus('当前输出不是章节正文，禁止保存到章节目录', 'error');
  }
  if (serialState.active
    && (serialState.status !== 'awaiting_save' || !serialState.pendingReady || !serialState.pendingResult?.output)) return null;
  const content = $('output').value.trim();
  if (!content) return setStatus('当前没有可保存的章节输出', 'error');
  const saveChapterTitle = currentChapterTitle();
  // saveChapterDraft derives the chapter folder and file name from the title,
  // so a bare book title would make every chapter overwrite the same file.
  if (!String($('chapterNumber')?.value || '').trim()
    && !/第\s*\d+\s*章|第[一二三四五六七八九十百千零〇两]+章/.test(saveChapterTitle)) {
    setStatus('请先填写章节号（或在标题中标明“第N章”），避免不同章节覆盖同一个文件', 'error');
    return null;
  }
  const saveOwner = currentNovelProjectOperation('chapter-save');
  if (!saveOwner) return null;
  const saveProvenancePaths = [
    options.projectPath,
    serialState.active ? serialState.projectPath : '',
    lastRunResult?.input?.projectPath,
    lastRunResult?.pipeline?.projectPath,
    lastRunResult?.pipeline?.inputSnapshot?.projectPath
  ].map(value => String(value || '').trim()).filter(Boolean);
  if (!saveProvenancePaths.length) {
    setStatus('当前章节输出缺少项目归属，已阻止保存', 'error');
    return null;
  }
  if (saveProvenancePaths.some(value => normalizeNovelProjectPath(value) !== saveOwner.normalizedProjectPath)) {
    setStatus('当前章节输出不属于已读取的项目，已阻止跨项目保存', 'error');
    return null;
  }
  const saveProvenanceProjectIds = [
    options.projectId,
    serialState.active ? serialState.projectId : '',
    lastRunResult?.input?.projectId,
    lastRunResult?.pipeline?.projectId,
    lastRunResult?.pipeline?.inputSnapshot?.projectId
  ].map(value => String(value || '').trim().toLowerCase()).filter(Boolean);
  if (!saveProvenanceProjectIds.length) {
    setStatus('当前章节输出缺少项目身份，已阻止保存', 'error');
    return null;
  }
  if (saveProvenanceProjectIds.some(value => value !== saveOwner.projectId)) {
    setStatus('当前章节输出不属于已读取的项目身份，已阻止跨项目保存', 'error');
    return null;
  }
  const sourceProjectId = saveProvenanceProjectIds[0];
  const saveSerialProjectPath = String(serialState.projectPath || '');
  const saveSerialProjectId = String(serialState.projectId || '');
  const saveBatchId = String(serialState.batchId || '');
  const saveChapterNumber = Number(serialState.nextChapter || 0);
  const saveTarget = {
    title: saveChapterTitle,
    genre: $('genre')?.value || 'novel',
    chapterNumber: $('chapterNumber')?.value || '',
    saveRootDir: $('chapterSaveRoot')?.value || '',
    projectPath: saveOwner.projectPath,
    projectId: saveOwner.projectId,
    sourceProjectId,
    content,
    sourcePipelineId: lastRunResult?.sourcePipelineId || lastRunResult?.pipeline?.id || '',
    sourceTaskId: lastRunResult?.history?.id || '',
    score: lastRunResult?.score || null
  };
  const { chapter } = await api('/api/chapters', { method:'POST', body: JSON.stringify({
    ...saveTarget
  }) });
  if (!currentNovelProjectOperationMatches(saveOwner)
    || (saveSerialProjectPath && saveSerialProjectPath !== String(serialState.projectPath || ''))
    || (saveSerialProjectId && saveSerialProjectId !== String(serialState.projectId || ''))
    || (saveBatchId && (saveBatchId !== String(serialState.batchId || '')
      || saveChapterNumber !== Number(serialState.nextChapter || 0)))) return chapter;
  const obsidianNote = chapter.obsidianSync?.synced
    ? ` · 已同步到 Obsidian：${chapter.obsidianSync.relPath || chapter.obsidianSync.filePath}`
    : '';
  const obsidianBadgeParts = [];
  if (chapter.obsidianSync?.synced) obsidianBadgeParts.push('章节已同步');
  if (chapter.obsidianScoreSync?.synced) obsidianBadgeParts.push('评分已同步');
  if (obsidianBadgeParts.length) updateObsidianBadge({ text: obsidianBadgeParts.join(' · '), level: 'ok' });
  $('chapterSaveStatus').textContent = `已保存：${chapter.title} → ${chapter.filePath}${obsidianNote}`;
  setStatus(`本章已保存：${chapter.filePath}${obsidianNote}`, 'ok');
  if (serialState.active && !options.silent) {
    await continueSerialAfterDecision(true, {
      projectEpoch: saveOwner.projectEpoch,
      projectPath: saveSerialProjectPath,
      projectId: saveSerialProjectId,
      batchId: saveBatchId,
      chapterNumber: saveChapterNumber
    });
  }
  return chapter;
}
async function skipSaveChapter() {
  if (serialState.active
    && (serialState.status !== 'awaiting_save' || !serialState.pendingReady || !serialState.pendingResult?.output)) return null;
  const decision = {
    projectEpoch: novelProjectSessionEpoch,
    projectPath: String(serialState.projectPath || ''),
    projectId: String(serialState.projectId || ''),
    batchId: String(serialState.batchId || ''),
    chapterNumber: Number(serialState.nextChapter || 0)
  };
  $('chapterSaveStatus').textContent = '已跳过保存，可继续修改或进入下一章';
  setStatus('已跳过保存本章', 'ok');
  if (serialState.active) await continueSerialAfterDecision(false, decision);
}
const serialExecutionContextFields = [
  'localPath',
  'chapterSaveRoot',
  'brief',
  'sourceText',
  'title',
  'chapterNumber',
  'chapterGoal',
  'chapterLength',
  'targetLength',
  'rhythmProfile',
  'audience',
  'tone'
];
function captureSerialExecutionContext() {
  const context = Object.fromEntries(serialExecutionContextFields.map(id => [id, $(id)?.value || '']));
  context.localPath = currentNovelProjectIdentity();
  return context;
}
function applySerialExecutionContext(context = {}) {
  for (const id of serialExecutionContextFields) {
    if ($(id) && context[id] != null) $(id).value = String(context[id]);
  }
}
function restorePendingSerialResult() {
  const result = serialState.pendingResult;
  if (!isSuccessfulNovelResult(result)) return null;
  $('output').value = result.output;
  lastRunResult = result;
  if (result.publicationAssessment) renderNovelPublicationAssessment(result.publicationAssessment);
  else renderScore(result.review || result.score, result.reviewRawOutput || '', result.score?.stats);
  updateChapterSaveDock(result);
  return result;
}
const legacySerialProjectPathKey = 'writingStudio.legacySerialProjectPath';
const legacySerialProjectIdKey = 'writingStudio.legacySerialProjectId';
function isPersistentLegacySerialState(state = serialState) {
  return ['long-novel-writer', 'long-novel-generator'].includes(state?.engineKey);
}
function clearSerialExecutionState(options = {}) {
  const persistentKey = isPersistentLegacySerialState(serialState)
    ? serialExecutionPersistenceKey(serialState.projectPath, serialState.projectId)
    : '';
  if (options.forgetPersistent === true && persistentKey) {
    localStorage.removeItem(persistentKey);
    if (localStorage.getItem(legacySerialProjectPathKey) === serialState.projectPath
      && localStorage.getItem(legacySerialProjectIdKey) === serialState.projectId) {
      localStorage.removeItem(legacySerialProjectPathKey);
      localStorage.removeItem(legacySerialProjectIdKey);
    }
  }
  serialState = { active: false, status: 'idle', total: 0, remaining: 0, nextChapter: 0, engineKey: 'automatic', batchId: '', pipelineId: '', projectPath: '', projectId: '', stageKey: '', context: {}, pendingResult: null, pendingReady: false, error: '' };
  sessionStorage.removeItem('writingStudio.serialState');
  renderNovelExecutionRouter();
}
function saveSerialState() {
  if (!serialState || serialState.status === 'idle' || serialState.remaining <= 0) {
    sessionStorage.removeItem('writingStudio.serialState');
    return;
  }
  const context = captureSerialExecutionContext();
  if (serialState.context?.structureConfirmed === true) context.structureConfirmed = true;
  serialState = {
    ...serialState,
    context,
    pendingResult: serialState.pendingResult
  };
  if (serialState.projectPath && serialState.projectId) {
    sessionStorage.setItem('writingStudio.realNovelProjectPath', serialState.projectPath);
    sessionStorage.setItem('writingStudio.realNovelProjectId', serialState.projectId);
  }
  const serialized = serializeSerialExecution(serialState);
  sessionStorage.setItem('writingStudio.serialState', serialized);
  if (['long-novel-writer', 'long-novel-generator'].includes(serialState.engineKey)) {
    const persistentKey = serialExecutionPersistenceKey(serialState.projectPath, serialState.projectId);
    if (persistentKey) {
      localStorage.setItem(persistentKey, serialized);
      localStorage.setItem(legacySerialProjectPathKey, serialState.projectPath);
      localStorage.setItem(legacySerialProjectIdKey, serialState.projectId);
    }
  }
}
function restoreSerialState(expectedProjectPath = '', expectedProjectId = '') {
  const persistentKey = expectedProjectPath && expectedProjectId
    ? serialExecutionPersistenceKey(expectedProjectPath, expectedProjectId)
    : '';
  const stored = sessionStorage.getItem('writingStudio.serialState')
    || (persistentKey ? localStorage.getItem(persistentKey) : '');
  if (!stored) return null;
  const restored = restoreSerialExecutionSnapshot(stored);
  const restoredProjectPath = normalizeNovelProjectPath(restored?.projectPath);
  const restoredContextProjectPath = normalizeNovelProjectPath(restored?.context?.localPath);
  const expected = normalizeNovelProjectPath(expectedProjectPath);
  const restoredProjectId = String(restored?.projectId || '').trim().toLowerCase();
  const expectedId = String(expectedProjectId || '').trim().toLowerCase();
  const pendingProjectId = String(restored?.pendingResult?.input?.projectId || '').trim().toLowerCase();
  const pendingProjectPath = normalizeNovelProjectPath(restored?.pendingResult?.input?.projectPath);
  if (!restored
    || restored.remaining <= 0
    || !restoredProjectPath
    || !restoredProjectId
    || restoredContextProjectPath !== restoredProjectPath
    || (expected && restoredProjectPath !== expected)
    || (expectedId && restoredProjectId !== expectedId)
    || (restored.pendingReady && (!pendingProjectId
      || pendingProjectId !== restoredProjectId
      || pendingProjectPath !== restoredProjectPath))) {
    sessionStorage.removeItem('writingStudio.serialState');
    if (persistentKey) localStorage.removeItem(persistentKey);
    return null;
  }
  const engineKey = novelExecutionEngines[restored.engineKey] ? restored.engineKey : 'automatic';
  restored.engineKey = engineKey;
  restored.stageKey = novelWorkflowDefinitions[engineKey]?.stages?.[restored.stageKey] ? restored.stageKey : '';
  serialState = restored;
  applySerialExecutionContext(serialState.context);
  if (serialState.stageKey) getWorkflowRuntimeState(engineKey).recommendedStage = serialState.stageKey;
  selectedNovelEngine = engineKey;
  selectedNovelRunMode = 'serial';
  if ($('serialChapterCount')) $('serialChapterCount').value = String(serialState.remaining);
  if ($('serialAutoPolishSave')) $('serialAutoPolishSave').checked = serialState.autoPolishSave;
  renderNovelExecutionRouter();
  return serialState;
}
async function startSerialChapters(engineKey = selectedNovelEngine) {
  const count = Math.max(1, Math.min(50, Number.parseInt($('serialChapterCount')?.value || '1', 10) || 1));
  const autoPolishSave = $('serialAutoPolishSave')?.checked !== false;
  const resolvedEngineKey = novelExecutionEngines[engineKey] ? engineKey : 'automatic';
  if (resolvedEngineKey !== 'automatic' && !findInstalledNovelWorkflowSkill(resolvedEngineKey)) {
    setStatus(`${novelExecutionEngines[resolvedEngineKey].label} 尚未安装，无法开始连载`, 'error');
    return null;
  }
  const projectPath = currentNovelProjectIdentity();
  const projectId = currentNovelProjectId();
  if (!projectPath || !projectId) {
    setStatus('请先在项目记忆中读取小说项目目录，再开始连载', 'error');
    return null;
  }
  serialState = createSerialExecutionState({
    count,
    total: count,
    nextChapter: parseChapterNumber($('chapterNumber')?.value),
    autoSave: autoPolishSave,
    engineKey: resolvedEngineKey,
    batchId: `serial-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    projectPath,
    projectId: currentNovelProjectId(),
    context: captureSerialExecutionContext()
  });
  saveSerialState();
  setStatus(autoPolishSave
    ? `${novelExecutionEngines[resolvedEngineKey].label} 连载启动：共 ${count} 章。每章完成后自动保存为 .md。`
    : `${novelExecutionEngines[resolvedEngineKey].label} 连载启动：共 ${count} 章。每章完成后请确认保存或跳过。`, '');
  await runSerialChapters();
}
async function runSerialChapters() {
  if (!serialState.active || serialState.remaining <= 0) return null;
  const serialProjectEpoch = novelProjectSessionEpoch;
  const serialProjectPath = String(serialState.projectPath || '');
  const serialProjectId = String(serialState.projectId || '');
  const serialBatchId = String(serialState.batchId || '');
  const serialChapterNumber = Number(serialState.nextChapter || 0);
  if (!serialProjectPath
    || !serialProjectId
    || normalizeNovelProjectPath(serialProjectPath) !== normalizeNovelProjectPath(currentNovelProjectIdentity())
    || serialProjectId !== currentNovelProjectId()) return null;
  if (serialState.pendingReady && isSuccessfulNovelResult(serialState.pendingResult)) {
    serialState.status = 'awaiting_save';
    saveSerialState();
    const pending = restorePendingSerialResult();
    if (serialState.autoPolishSave) return await runChapterAutoPolishAndSave(pending);
    if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `第 ${serialState.nextChapter} 章已恢复，请确认保存或跳过后继续下一章`;
    renderNovelExecutionRouter();
    return pending;
  }
  serialState.status = 'running';
  serialState.error = '';
  saveSerialState();
  $('chapterNumber').value = String(serialState.nextChapter);
  $('title').value = `第${String(serialState.nextChapter).padStart(3, '0')}章`;
  $('chapterGoal').value ||= '承接上一章推进主线，强化冲突和章末钩子';
  let data = null;
  try {
    data = serialState.engineKey === 'automatic'
      ? await runNovelAction('serialChapters')
      : await runLegacyNovelEngineChapterCycle(serialState.engineKey);
  } catch (error) {
    if (serialProjectEpoch !== novelProjectSessionEpoch
      || serialProjectPath !== String(serialState.projectPath || '')
      || serialProjectId !== String(serialState.projectId || '')
      || serialBatchId !== String(serialState.batchId || '')
      || serialChapterNumber !== Number(serialState.nextChapter || 0)) return null;
    if (serialState.status === 'stopped') {
      saveSerialState();
      renderNovelExecutionRouter();
      return null;
    }
    const structureGateCode = error?.data?.structureGate?.code || error?.code || '';
    if (['NOVEL_STRUCTURE_REQUIRED', 'NOVEL_STRUCTURE_CONFIRMATION_REQUIRED'].includes(structureGateCode)) {
      serialState = {
        ...serialState,
        active: true,
        status: 'awaiting_structure',
        context: { ...serialState.context, structureConfirmed: false },
        error: ''
      };
      saveSerialState();
      renderNovelExecutionRouter();
      return null;
    }
    serialState = failSerialExecution(serialState, error.message);
    saveSerialState();
    renderNovelExecutionRouter();
    throw error;
  }
  if (serialProjectEpoch !== novelProjectSessionEpoch
    || serialProjectPath !== String(serialState.projectPath || '')
    || serialProjectId !== String(serialState.projectId || '')
    || serialBatchId !== String(serialState.batchId || '')
    || serialChapterNumber !== Number(serialState.nextChapter || 0)) return null;
  if (!canContinueSerialExecution(serialState)) return null;
  if (!isSuccessfulNovelResult(data)) {
    if (['checking', 'missing', 'ready', 'generating', 'awaiting-confirmation'].includes(novelStructureGateState.status)) {
      serialState = {
        ...serialState,
        active: true,
        status: 'awaiting_structure',
        context: { ...serialState.context, structureConfirmed: false },
        error: ''
      };
      saveSerialState();
      renderNovelExecutionRouter();
      return null;
    }
    const message = lastExecutionError || currentNovelPipeline?.stages?.[currentNovelPipeline.currentStage || currentNovelPipeline.nextStage]?.error || '当前章节执行失败';
    serialState = failSerialExecution(serialState, message);
    saveSerialState();
    renderNovelExecutionRouter();
    setStatus(`${message}。可点击“重试当前章节”继续。`, 'error');
    return null;
  }
  serialState = prepareSerialResultForSave(serialState, data);
  saveSerialState();
  if (serialState.autoPolishSave) {
    await runChapterAutoPolishAndSave(data);
  } else if ($('chapterSaveStatus')) {
    $('chapterSaveStatus').textContent = `第 ${serialState.nextChapter} 章已生成，请确认保存或跳过后继续下一章（剩余 ${serialState.remaining - 1} 章）`;
  }
  renderNovelExecutionRouter();
  return data;
}
async function runChapterAutoPolishAndSave(generationData) {
  if (!generationData?.output) return;
  const autoSaveProjectEpoch = novelProjectSessionEpoch;
  const autoSaveProjectPath = String(serialState.projectPath || '');
  const autoSaveProjectId = String(serialState.projectId || '');
  const autoSaveBatchId = String(serialState.batchId || '');
  const autoSaveChapterNumber = Number(serialState.nextChapter || 0);
  const chapter = serialState.nextChapter;
  $('output').value = generationData.output;
  lastRunResult = generationData;
  const persistedChapter = generationData?.pipeline?.stages?.revision?.chapterSave
    || null;
  if (persistedChapter?.filePath) {
    if (autoSaveProjectEpoch !== novelProjectSessionEpoch
      || autoSaveProjectPath !== String(serialState.projectPath || '')
      || autoSaveProjectId !== String(serialState.projectId || '')
      || autoSaveBatchId !== String(serialState.batchId || '')
      || autoSaveChapterNumber !== Number(serialState.nextChapter || 0)) return persistedChapter;
    if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `第 ${chapter} 章自动保存完成：${persistedChapter.filePath}`;
    await continueSerialAfterDecision(true, {
      projectEpoch: autoSaveProjectEpoch,
      projectPath: autoSaveProjectPath,
      projectId: autoSaveProjectId,
      batchId: autoSaveBatchId,
      chapterNumber: autoSaveChapterNumber
    });
    return persistedChapter;
  }
  if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `第 ${chapter} 章已完成技能链，正在保存为 .md...`;
  try {
    const saved = await confirmSaveChapter({ silent: true, novelAction: 'serialChapters' });
    if (!saved) throw new Error('章节自动保存失败');
    if (autoSaveProjectEpoch !== novelProjectSessionEpoch
      || autoSaveProjectPath !== String(serialState.projectPath || '')
      || autoSaveProjectId !== String(serialState.projectId || '')
      || autoSaveBatchId !== String(serialState.batchId || '')
      || autoSaveChapterNumber !== Number(serialState.nextChapter || 0)) return saved;
    if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `第 ${chapter} 章自动保存完成：${saved.filePath}`;
    await continueSerialAfterDecision(true, {
      projectEpoch: autoSaveProjectEpoch,
      projectPath: autoSaveProjectPath,
      projectId: autoSaveProjectId,
      batchId: autoSaveBatchId,
      chapterNumber: autoSaveChapterNumber
    });
    return saved;
  } catch (error) {
    if (autoSaveProjectEpoch !== novelProjectSessionEpoch
      || autoSaveProjectPath !== String(serialState.projectPath || '')
      || autoSaveProjectId !== String(serialState.projectId || '')
      || autoSaveBatchId !== String(serialState.batchId || '')
      || autoSaveChapterNumber !== Number(serialState.nextChapter || 0)) return null;
    serialState = failSerialExecution(serialState, error.message);
    saveSerialState();
    renderNovelExecutionRouter();
    throw error;
  }
}
async function handleSingleChapterAutoSave(result, novelAction = '') {
  const autoSaveEnabled = $('singleChapterAutoSave')?.checked;
  if (!autoSaveEnabled || serialState.active || !result?.output) return false;
  if (!isChapterSaveEligible(novelAction)) return false;
  const autoSaveOwner = currentNovelProjectOperation('legacy-single-auto-save');
  if (!autoSaveOwner) return false;
  const resultProjectPath = result?.input?.projectPath || result?.pipeline?.projectPath || result?.pipeline?.inputSnapshot?.projectPath || '';
  const resultProjectId = result?.input?.projectId || result?.pipeline?.projectId || result?.pipeline?.inputSnapshot?.projectId || '';
  if (!resultProjectPath
    || normalizeNovelProjectPath(resultProjectPath) !== autoSaveOwner.normalizedProjectPath
    || String(resultProjectId || '').trim().toLowerCase() !== autoSaveOwner.projectId) return false;
  const persistedChapter = result?.pipeline?.stages?.revision?.chapterSave;
  if (persistedChapter?.filePath) {
    if (!currentNovelProjectOperationMatches(autoSaveOwner)) return false;
    if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `本章自动保存完成：${persistedChapter.filePath}`;
    return true;
  }
  if ($('chapterSaveStatus')) $('chapterSaveStatus').textContent = `本章已生成，正在自动保存：${currentChapterTitle()}`;
  const saved = await confirmSaveChapter({
    silent: true,
    novelAction,
    projectPath: autoSaveOwner.projectPath,
    projectId: autoSaveOwner.projectId
  });
  if (!currentNovelProjectOperationMatches(autoSaveOwner)) return false;
  if (saved && $('chapterSaveStatus')) $('chapterSaveStatus').textContent = `本章自动保存完成：${saved.filePath}`;
  return Boolean(saved);
}
async function persistAutomaticSerialBatchProgress(state = serialState) {
  if (state?.engineKey !== 'automatic') return true;
  const pipelineId = String(state.pipelineId || currentNovelPipeline?.id || '').trim();
  const batchId = String(state.batchId || '').trim();
  const projectPath = String(state.projectPath || '').trim();
  const projectId = String(state.projectId || '').trim().toLowerCase();
  const projectEpoch = novelProjectSessionEpoch;
  const failProgressUpdate = error => {
    if (projectEpoch !== novelProjectSessionEpoch
      || batchId !== String(serialState.batchId || '').trim()
      || normalizeNovelProjectPath(projectPath) !== normalizeNovelProjectPath(serialState.projectPath)
      || projectId !== String(serialState.projectId || '').trim().toLowerCase()) return false;
    const message = `连载进度同步失败：${error?.message || String(error || '未知错误')}`;
    serialState = failSerialExecution(serialState, message);
    saveSerialState();
    renderNovelExecutionRouter();
    setStatus(`${message}。已停止进入下一章，可重试当前连载任务。`, 'error');
    return false;
  };
  if (!pipelineId || !batchId || !projectPath || !projectId) {
    return failProgressUpdate(new Error('缺少流水线或项目身份'));
  }
  try {
    const data = await requestRealNovelPipeline(`/api/novel-pipelines/${encodeURIComponent(pipelineId)}/serial-batch`, {
      method: 'POST',
      body: JSON.stringify({
        id: batchId,
        total: state.total,
        remaining: state.remaining,
        nextChapter: state.nextChapter,
        autoSave: state.autoPolishSave !== false
      }),
      expectedProjectPath: projectPath,
      expectedProjectId: projectId,
      expectedProjectEpoch: projectEpoch
    });
    const persistedBatch = data.pipeline?.serialBatch;
    if (String(persistedBatch?.id || '') !== batchId
      || Number(persistedBatch?.remaining) !== Number(state.remaining)
      || Number(persistedBatch?.nextChapter) !== Number(state.nextChapter)) {
      throw new Error('服务端返回的批次位置不一致');
    }
    return true;
  } catch (error) {
    return failProgressUpdate(error);
  }
}
async function continueSerialAfterDecision(saved, decision = null) {
  if (!serialState.active) return;
  if (decision && (!decision.projectId
    || decision.projectEpoch !== novelProjectSessionEpoch
    || (decision.projectPath && decision.projectPath !== String(serialState.projectPath || ''))
    || (decision.projectId && decision.projectId !== String(serialState.projectId || ''))
    || (decision.batchId && decision.batchId !== String(serialState.batchId || ''))
    || (decision.chapterNumber && decision.chapterNumber !== Number(serialState.nextChapter || 0)))) return;
  if (serialState.status !== 'awaiting_save' || !serialState.pendingReady || !serialState.pendingResult?.output) return;
  const previous = String(serialState.pendingResult?.output || $('output')?.value || '').trim();
  serialState.status = 'advancing';
  serialState.pendingReady = false;
  serialState.pendingResult = null;
  serialState.remaining -= 1;
  serialState.nextChapter += 1;
  serialState.status = 'running';
  serialState.error = '';
  if (serialState.engineKey !== 'automatic') {
    serialState.stageKey = getWorkflowRuntimeState(serialState.engineKey).recommendedStage || 'chapter';
  }
  const advancedContext = advanceSerialChapterContext({
    sourceText: $('sourceText')?.value || '',
    chapterNumber: $('chapterNumber')?.value || '',
    title: $('title')?.value || '',
    brief: $('brief')?.value || '',
    chapterGoal: $('chapterGoal')?.value || ''
  }, {
    nextChapter: serialState.nextChapter,
    previousOutput: previous,
    saved,
    projectName: String(serialState.projectPath || '').split(/[\\/]/).filter(Boolean).pop() || ''
  });
  for (const field of ['sourceText', 'chapterNumber', 'title', 'brief', 'chapterGoal']) {
    if ($(field)) $(field).value = advancedContext[field];
  }
  if (!await persistAutomaticSerialBatchProgress(serialState)) return null;
  if (serialState.remaining <= 0) {
    clearSerialExecutionState({ forgetPersistent: true });
    return setStatus('连续章节撰写全部完成。若发现字数不达标，可在“现有章节优化要求”中填写章节范围和直白要求继续返修。', 'ok');
  }
  saveSerialState();
  await runSerialChapters();
}
function buildExistingChapterOptimizationInput(file, snapshot = {}) {
  return {
    projectPath: snapshot.projectPath,
    projectId: snapshot.projectId,
    sourceProjectId: snapshot.projectId,
    rootPath: snapshot.rootPath,
    fromChapter: snapshot.fromChapter || $('optimizeFromChapter')?.value || $('chapterNumber')?.value || '1',
    toChapter: snapshot.toChapter || $('optimizeToChapter')?.value || $('optimizeFromChapter')?.value || $('chapterNumber')?.value || '1',
    targetLength: snapshot.targetLength || $('optimizeTargetLength')?.value || $('chapterLength')?.value || $('targetLength')?.value || '',
    instruction: snapshot.instruction || $('chapterOptimizeInstruction')?.value || '增加字数、补充情节、润色语言，保持设定和原剧情不乱。',
    title: file?.relativePath || snapshot.title || $('title')?.value || '',
    genre: 'novel',
    audience: snapshot.audience || $('audience')?.value || '长篇小说/网文读者',
    tone: snapshot.tone || $('tone')?.value || '直白清晰、有画面感、节奏紧凑',
    sourceText: snapshot.sourceText || $('sourceText')?.value || '',
    chapterContent: file?.content || ''
  };
}
async function runExistingChapterOptimization() {
  const rootPath = $('chapterSaveRoot')?.value || $('localPath')?.value || '';
  const fromChapter = $('optimizeFromChapter')?.value || $('chapterNumber')?.value || '1';
  const toChapter = $('optimizeToChapter')?.value || fromChapter;
  if (!rootPath.trim()) return setStatus('请先填写保存根目录或本地路径，用于读取已保存章节', 'error');
  if (!$('chapterOptimizeInstruction')?.value.trim()) return setStatus('请填写直白优化要求，例如“第9章到第14章扩写到10000字并补充情节”', 'error');
  const optimizationProjectIdentity = currentNovelProjectIdentity();
  const optimizationProjectId = currentNovelProjectId();
  if (!optimizationProjectIdentity.trim() || !optimizationProjectId) return setStatus('请先读取或导入当前小说项目，再优化已保存章节', 'error');
  const optimizationProjectEpoch = novelProjectSessionEpoch;
  const optimizationProjectPath = normalizeNovelProjectPath(optimizationProjectIdentity);
  const optimizationSnapshot = {
    projectPath: optimizationProjectIdentity,
    projectId: optimizationProjectId,
    rootPath,
    fromChapter,
    toChapter,
    targetLength: $('optimizeTargetLength')?.value || $('chapterLength')?.value || $('targetLength')?.value || '',
    instruction: $('chapterOptimizeInstruction')?.value || '',
    title: $('title')?.value || '',
    audience: $('audience')?.value || '',
    tone: $('tone')?.value || '',
    sourceText: $('sourceText')?.value || '',
    selectedSkills: [...document.querySelectorAll('.skillCheck:checked')].map(x => x.value)
  };
  $('runChapterOptimization').disabled = true;
  try {
    const range = await api('/api/chapters/read-range', {
      method:'POST',
      body: JSON.stringify({ rootPath, fromChapter, toChapter, projectPath: optimizationProjectIdentity, projectId: optimizationProjectId })
    });
    if (optimizationProjectEpoch !== novelProjectSessionEpoch
      || optimizationProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
      || optimizationProjectId !== currentNovelProjectId()) return null;
    const files = range.files || [];
    $('chapterOptimizeStatus').textContent = `找到 ${files.length} 个章节文件，开始逐章优化...`;
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      $('chapterOptimizeStatus').textContent = `正在优化第 ${file.chapterNumber} 章（${i + 1}/${files.length}）：${file.relativePath}`;
      const { input } = await api('/api/existing-chapter-optimization-input', { method:'POST', body: JSON.stringify(buildExistingChapterOptimizationInput(file, optimizationSnapshot)) });
      if (optimizationProjectEpoch !== novelProjectSessionEpoch
        || optimizationProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
        || optimizationProjectId !== currentNovelProjectId()) return null;
      const result = await runWithPayload({
        ...input,
        projectPath: optimizationProjectIdentity,
        projectId: optimizationProjectId,
        rootPath,
        chapterSaveRoot: rootPath,
        selectedSkills: optimizationSnapshot.selectedSkills
      });
      if (optimizationProjectEpoch !== novelProjectSessionEpoch
        || optimizationProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
        || optimizationProjectId !== currentNovelProjectId()) return null;
      if (!result?.output) throw new Error(`第 ${file.chapterNumber} 章优化失败`);
      const saved = await api('/api/chapters/write-file', {
        method:'POST',
        body: JSON.stringify({
          filePath: file.filePath,
          content: result.output,
          projectPath: optimizationProjectIdentity,
          projectId: optimizationProjectId,
          sourceProjectId: optimizationProjectId,
          rootPath,
          chapterNumber: file.chapterNumber,
          expectedRevision: input.projectSourceReference?.revision
        })
      });
      if (optimizationProjectEpoch !== novelProjectSessionEpoch
        || optimizationProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
        || optimizationProjectId !== currentNovelProjectId()) return null;
      $('chapterOptimizeStatus').textContent = `已覆盖保存第 ${file.chapterNumber} 章，备份：${saved.file.backupPath}`;
    }
    setStatus(`现有章节优化完成：第${fromChapter}章到第${toChapter}章已按要求覆盖保存，并自动生成 .bak 备份`, 'ok');
  } catch (e) {
    if (optimizationProjectEpoch !== novelProjectSessionEpoch
      || optimizationProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
      || optimizationProjectId !== currentNovelProjectId()) return null;
    setStatus(e.message, 'error');
    if ($('chapterOptimizeStatus')) $('chapterOptimizeStatus').textContent = e.message;
  } finally {
    if (optimizationProjectEpoch === novelProjectSessionEpoch
      && optimizationProjectPath === normalizeNovelProjectPath(currentNovelProjectIdentity())
      && optimizationProjectId === currentNovelProjectId()) {
      $('runChapterOptimization').disabled = false;
    }
  }
}
function escapeHtml(s='') { return String(s).replace(/[&<>\"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c])); }

function prepareNovelSessionRecoveryOwnership() {
  const navigation = performance.getEntriesByType('navigation')?.[0];
  if (navigation?.type === 'reload') return;
  sessionStorage.removeItem('writingStudio.serialState');
  sessionStorage.removeItem('writingStudio.realNovelPipelineId');
  sessionStorage.removeItem('writingStudio.realNovelProjectPath');
  sessionStorage.removeItem('writingStudio.realNovelProjectId');
}

$('addModelProfile').onclick = addModelProfile;
$('testModelProfile').onclick = testModelProfile;
$('discoverModels').onclick = discoverModels;
$('modelSearch').addEventListener('input', event => {
  discoveredModelQuery = String(event.target.value || '').trim().toLowerCase();
  renderDiscoveredModels();
});
$('modelDiscoveryList').addEventListener('click', event => {
  const option = event.target.closest('[data-discovered-model]');
  if (option) selectDiscoveredModel(option.dataset.discoveredModel || '');
});
$('model').addEventListener('input', () => {
  if (discoveredModels.length) renderDiscoveredModels();
});
['baseUrl', 'apiKey'].forEach(id => {
  if ($(id)) $(id).addEventListener('input', clearDiscoveredModels);
});
$('saveModelProfile').onclick = saveModelProfile;
$('useModelProfile').onclick = useModelProfile;
$('deleteModelProfile').onclick = () => deleteModelProfile();
$('cancelModelProfileDelete').onclick = closeModelProfileDeleteDialog;
$('confirmModelProfileDelete').onclick = confirmModelProfileDeletion;
$('modelProfileDeleteDialog').addEventListener('close', () => { pendingModelProfileDeleteId = ''; });
$('refreshSkills').onclick = loadSkills;
$('run').onclick = () => $('genre')?.value === 'novel'
  ? runExclusiveNovelExecution(() => run())
  : run();
$('scoreOnly').onclick = scoreOnly;
$('readLocalPath').onclick = () => readLocalPath({ autoBridge: true, silent: false }).catch(() => {});
if ($('clearProjectMemory')) $('clearProjectMemory').onclick = () => clearProjectMemory();
if ($('pickLocalDirectory')) $('pickLocalDirectory').onclick = () => pickLocalPath('directory');
if ($('pickLocalFile')) $('pickLocalFile').onclick = () => pickLocalPath('file');
if ($('pickChapterSaveRoot')) $('pickChapterSaveRoot').onclick = pickChapterSaveRoot;
if ($('singleChapterAutoSave')) $('singleChapterAutoSave').addEventListener('change', () => updateChapterSaveDock());
if ($('generateNovelStructure')) $('generateNovelStructure').onclick = () => runExclusiveNovelExecution(() => generateNovelStructure());
if ($('confirmNovelStructure')) $('confirmNovelStructure').onclick = confirmNovelStructureAndWrite;
if ($('chapterNumber')) $('chapterNumber').addEventListener('change', resetNovelStructureGate);
if ($('localPath')) {
  $('localPath').addEventListener('input', handleLocalPathIdentityChange);
  $('localPath').addEventListener('change', scheduleAutoReadLocalPath);
  $('localPath').addEventListener('blur', scheduleAutoReadLocalPath);
  $('localPath').addEventListener('paste', () => setTimeout(scheduleAutoReadLocalPath, 0));
}
$('appendLocalContent').onclick = () => applyLocalImport('append');
$('replaceLocalContent').onclick = () => applyLocalImport('replace');
$('confirmSaveChapter').onclick = () => runExclusiveNovelExecution(() => confirmSaveChapter());
$('skipSaveChapter').onclick = () => runExclusiveNovelExecution(() => skipSaveChapter());
$('runChapterOptimization').onclick = () => runExclusiveNovelExecution(() => runExistingChapterOptimization());
$('loadWebnovelBridge').onclick = loadWebnovelBridge;
$('runWebnovelQuery').onclick = runWebnovelQueryAction;
$('runWebnovelReview').onclick = runWebnovelReviewAction;
if ($('buildWebnovelObsidianPage')) $('buildWebnovelObsidianPage').onclick = () => buildWebnovelObsidianPageAction(false);
if ($('exportWebnovelObsidianPage')) $('exportWebnovelObsidianPage').onclick = () => buildWebnovelObsidianPageAction(true);
if ($('buildWebnovelObsidianOverview')) $('buildWebnovelObsidianOverview').onclick = () => buildWebnovelObsidianOverviewAction(false);
if ($('exportWebnovelObsidianOverview')) $('exportWebnovelObsidianOverview').onclick = () => buildWebnovelObsidianOverviewAction(true);
const OBSIDIAN_BADGE_KEY = 'writingStudio.obsidianSyncBadge';
const OBSIDIAN_HISTORY_KEY = 'writingStudio.obsidianSyncHistory';
const OBSIDIAN_HISTORY_LIMIT = 50;
function normalizeObsidianLevel(level = 'ok') {
  return level === 'warn' || level === 'error' ? level : 'ok';
}
function setObsidianConfigStatus(message = '', level = '') {
  const el = $('obsidianConfigStatus');
  if (!el) return;
  el.textContent = message;
  el.className = level ? `statusText ${level}` : 'statusText';
}
function renderObsidianSettingsStatus(obsidian = null) {
  const badge = $('obsidianSettingsBadge');
  if (!badge) return;
  badge.classList.remove('is-ok', 'is-warn', 'is-error');
  if (!obsidian) {
    badge.textContent = '未检测';
    return;
  }
  if (!obsidian.configured) {
    badge.textContent = '未配置';
    badge.classList.add('is-warn');
    return;
  }
  if (!obsidian.obsidianSyncEnabled) {
    badge.textContent = '已关闭';
    badge.classList.add('is-warn');
    return;
  }
  if (!obsidian.exists) {
    badge.textContent = '目录不存在';
    badge.classList.add('is-warn');
    return;
  }
  if (!obsidian.writable) {
    badge.textContent = '目录不可写';
    badge.classList.add('is-error');
    return;
  }
  badge.textContent = obsidian.isVault ? '已启用 · Vault 可写' : '已启用 · 目录可写';
  badge.classList.add('is-ok');
}
function describeObsidianStatus(obsidian = {}) {
  if (!obsidian.configured) return { text: '尚未配置 Obsidian Vault 路径', level: 'warn' };
  const sourceLabel = obsidian.source === 'env' ? '（来自环境变量）' : '';
  if (!obsidian.obsidianSyncEnabled) return { text: `已关闭自动同步${sourceLabel}：${obsidian.vault}`, level: 'warn' };
  if (!obsidian.exists) return { text: `目录不存在，可点击“初始化 Vault”创建：${obsidian.vault}`, level: 'warn' };
  if (!obsidian.writable) return { text: `目录不可写，请检查权限：${obsidian.vault}`, level: 'error' };
  if (!obsidian.isVault) return { text: `目录可写，但尚未包含 .obsidian 配置夹（可点击“初始化 Vault”）：${obsidian.vault}`, level: 'warn' };
  return { text: `Vault 就绪${sourceLabel}：${obsidian.syncDir}`, level: 'ok' };
}
async function loadObsidianSettingsStatus({ probeForm = false, showMessage = false } = {}) {
  const data = probeForm
    ? await api('/api/obsidian/status', {
        method: 'POST',
        body: JSON.stringify({
          obsidianVault: $('obsidianVault')?.value || '',
          obsidianSyncEnabled: $('obsidianSyncEnabled') ? $('obsidianSyncEnabled').checked : true
        })
      })
    : await api('/api/obsidian/status');
  const obsidian = data?.obsidian || null;
  renderObsidianSettingsStatus(obsidian);
  if (showMessage && obsidian) {
    const summary = describeObsidianStatus(obsidian);
    setObsidianConfigStatus(summary.text, summary.level);
  }
  return obsidian;
}
async function pickObsidianVault() {
  try {
    const selected = await requestNativePathPick('directory');
    if (!selected) return;
    setPathInputValue('obsidianVault', selected);
    await loadObsidianSettingsStatus({ probeForm: true, showMessage: true });
  } catch (e) {
    if (/AbortError/i.test(e.name || e.message || '')) return;
    setObsidianConfigStatus(`选择文件夹失败：${e.message || String(e)}`, 'error');
  }
}
async function saveObsidianConfig() {
  const btn = $('saveObsidianConfig');
  const oldDisabled = btn ? btn.disabled : false;
  if (btn) btn.disabled = true;
  try {
    const obsidianVault = String($('obsidianVault')?.value || '').trim();
    const obsidianSyncEnabled = $('obsidianSyncEnabled') ? $('obsidianSyncEnabled').checked : true;
    const { config, obsidian } = await api('/api/config', {
      method: 'POST',
      body: JSON.stringify({ action: 'updateObsidian', obsidianVault, obsidianSyncEnabled })
    });
    if (config) applyConfig(config);
    renderObsidianSettingsStatus(obsidian);
    const summary = describeObsidianStatus(obsidian || {});
    setObsidianConfigStatus(`已保存同步配置 · ${summary.text}`, summary.level === 'error' ? 'error' : 'ok');
  } catch (e) {
    setObsidianConfigStatus(`保存失败：${e?.message || String(e)}`, 'error');
  } finally {
    if (btn) btn.disabled = oldDisabled;
  }
}
async function ensureObsidianVaultAction() {
  const btn = $('ensureObsidianVault');
  const oldDisabled = btn ? btn.disabled : false;
  if (btn) btn.disabled = true;
  try {
    const vault = String($('obsidianVault')?.value || '').trim();
    const obsidianSyncEnabled = $('obsidianSyncEnabled') ? $('obsidianSyncEnabled').checked : true;
    const { config, obsidian, ensured } = await api('/api/obsidian/ensure', {
      method: 'POST',
      body: JSON.stringify({ vault, obsidianSyncEnabled, saveToConfig: true })
    });
    if (config) applyConfig(config);
    renderObsidianSettingsStatus(obsidian);
    setObsidianConfigStatus(`Vault 已初始化并保存：${ensured}`, 'ok');
  } catch (e) {
    setObsidianConfigStatus(`初始化失败：${e?.message || String(e)}`, 'error');
  } finally {
    if (btn) btn.disabled = oldDisabled;
  }
}
function renderObsidianBadgeRec(rec) {
  const badge = $('obsidianSyncBadge');
  if (!badge) return;
  if (!rec || !rec.text) { badge.hidden = true; return; }
  const level = normalizeObsidianLevel(rec.level);
  badge.hidden = false;
  badge.className = `obsidianSyncBadge is-${level}`;
  const time = rec.at ? new Date(rec.at).toLocaleTimeString() : '';
  badge.textContent = `● Obsidian：${rec.text}${time ? ` · ${time}` : ''}`;
  badge.title = `最近一次 Obsidian 同步：${rec.text}${rec.at ? ` @ ${new Date(rec.at).toLocaleString()}` : ''}`;
}
function readObsidianHistory() {
  try {
    const raw = localStorage.getItem(OBSIDIAN_HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}
function renderObsidianHistory() {
  const list = $('obsidianHistoryList');
  if (!list) return;
  const arr = readObsidianHistory();
  list.textContent = '';
  if (!arr.length) {
    const li = document.createElement('li');
    li.className = 'obsidianHistoryEmpty';
    li.textContent = '暂无同步记录';
    list.appendChild(li);
    return;
  }
  for (const item of arr) {
    const level = normalizeObsidianLevel(item.level);
    const li = document.createElement('li');
    li.className = 'obsidianHistoryItem';
    const t = document.createElement('span');
    t.className = 'obsidianHistoryTime';
    t.textContent = item.at ? new Date(item.at).toLocaleString() : '';
    const dot = document.createElement('span');
    dot.className = `obsidianHistoryDot is-${level}`;
    dot.textContent = '●';
    const txt = document.createElement('span');
    txt.className = 'obsidianHistoryText';
    txt.textContent = item.text || '';
    li.appendChild(t);
    li.appendChild(dot);
    li.appendChild(txt);
    list.appendChild(li);
  }
}
function pushObsidianHistory(rec) {
  const arr = readObsidianHistory();
  arr.unshift({ ...rec, id: 'h-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) });
  if (arr.length > OBSIDIAN_HISTORY_LIMIT) arr.length = OBSIDIAN_HISTORY_LIMIT;
  try { localStorage.setItem(OBSIDIAN_HISTORY_KEY, JSON.stringify(arr)); } catch {}
  renderObsidianHistory();
}
function clearObsidianHistory() {
  try { localStorage.removeItem(OBSIDIAN_HISTORY_KEY); } catch {}
  renderObsidianHistory();
}
function updateObsidianBadge({ text, level = 'ok', at = Date.now() } = {}) {
  const rec = { text, level: normalizeObsidianLevel(level), at };
  try { localStorage.setItem(OBSIDIAN_BADGE_KEY, JSON.stringify(rec)); } catch {}
  renderObsidianBadgeRec(rec);
  pushObsidianHistory(rec);
}
function loadObsidianBadge() {
  try {
    const raw = localStorage.getItem(OBSIDIAN_BADGE_KEY);
    if (raw) renderObsidianBadgeRec(JSON.parse(raw));
  } catch {}
}
loadObsidianBadge();
renderObsidianHistory();
if ($('clearObsidianHistory')) $('clearObsidianHistory').onclick = () => clearObsidianHistory();
if ($('pickObsidianVault')) $('pickObsidianVault').onclick = () => pickObsidianVault();
if ($('saveObsidianConfig')) $('saveObsidianConfig').onclick = () => saveObsidianConfig();
if ($('checkObsidianStatus')) $('checkObsidianStatus').onclick = () => loadObsidianSettingsStatus({ probeForm: true, showMessage: true }).catch(e => setObsidianConfigStatus(`检测失败：${e?.message || String(e)}`, 'error'));
if ($('ensureObsidianVault')) $('ensureObsidianVault').onclick = () => ensureObsidianVaultAction();
if ($('syncProjectToObsidian')) {
  $('syncProjectToObsidian').onclick = async () => {
    const owner = currentNovelProjectOperation('sync-obsidian');
    if (!owner) {
      setStatus('请先读取并识别小说项目，再同步到 Obsidian Vault', 'error');
      return;
    }
    const btn = $('syncProjectToObsidian');
    const oldDisabled = btn.disabled;
    btn.disabled = true;
    try {
      const { projectPath, result } = await api('/api/obsidian/sync-project', {
        method: 'POST',
        body: JSON.stringify({ projectPath: owner.projectPath, projectId: owner.projectId })
      });
      if (result?.synced) {
        const count = Number(result.count || 0);
        const skippedCount = Array.isArray(result.skipped) ? result.skipped.length : 0;
        const scopeLabel = result.projectNamespace ? `（${result.projectNamespace}）` : '';
        const skippedNote = skippedCount ? `，跳过 ${skippedCount} 个` : '';
        setStatus(`已将 ${count} 个文件同步到 Obsidian Vault${scopeLabel}${skippedNote}：${projectPath}`, skippedCount ? 'warn' : 'ok');
        updateObsidianBadge({
          text: `项目${scopeLabel}已同步 ${count} 个文件${skippedNote}`,
          level: skippedCount ? 'warn' : 'ok'
        });
      } else if (result?.reason === 'obsidian-disabled') {
        setStatus('Obsidian 同步未启用。请在「设置 → Obsidian Vault 自动同步」中配置 Vault 路径并开启同步', 'warn');
        updateObsidianBadge({ text: '同步未启用（请在设置中配置 Vault）', level: 'warn' });
      } else if (result?.reason === 'vault-unavailable') {
        setStatus('Obsidian Vault 不可用，请在「设置 → Obsidian Vault 自动同步」中检测或初始化 Vault', 'error');
        updateObsidianBadge({ text: 'Vault 不可用，请检查路径权限', level: 'error' });
      } else {
        const reasonMap = {
          'no-project': '未提供有效小说项目路径',
          'project-unavailable': '小说项目目录不存在或无法访问',
          'project-not-directory': '小说项目路径不是目录'
        };
        const detail = reasonMap[result?.reason] || result?.reason || '未知原因';
        setStatus(`未能同步到 Obsidian Vault：${detail}`, 'error');
        updateObsidianBadge({ text: `同步未执行：${detail}`, level: 'error' });
      }
    } catch (e) {
      setStatus(`同步失败：${e?.message || String(e)}`, 'error');
      updateObsidianBadge({ text: `同步失败：${e?.message || String(e)}`, level: 'error' });
    } finally {
      btn.disabled = oldDisabled;
    }
  };
}
$('copyOutput').onclick = async () => {
  await navigator.clipboard.writeText($('output').value);
  setStatus('已复制输出到剪贴板', 'ok');
};
$('selectInstalled').onclick = () => {
  document.querySelectorAll('.skillCheck:not(:disabled)').forEach(cb => cb.checked = true);
  updateSkillsSummary();
};
$('clearSkills').onclick = () => {
  document.querySelectorAll('.skillCheck').forEach(cb => cb.checked = false);
  updateSkillsSummary();
};
$('refreshHistory').onclick = loadHistory;
$('loadHistoryToEditor').onclick = () => runExclusiveNovelExecution(() => loadSelectedHistoryToEditor());
document.querySelectorAll('[data-continue-type]').forEach(
  btn => btn.onclick = () => runExclusiveNovelExecution(() => continueHistoryTask(btn.dataset.continueType))
);
document.querySelectorAll('[data-preset]').forEach(btn => btn.onclick = () => selectPreset(btn.dataset.preset));
if ($('applyNovelSkillStack')) $('applyNovelSkillStack').onclick = () => {
  if ($('genre')) $('genre').value = 'novel';
  syncCustomSelect($('genre'));
  selectPreset('novel');
  toggleNovelDock();
  setStatus('已选中默认小说技能，尚未执行真实流水线', 'ok');
};
if ($('applyNovelSkillStackSerial')) $('applyNovelSkillStackSerial').onclick = () => {
  if ($('genre')) $('genre').value = 'novel';
  syncCustomSelect($('genre'));
  selectPreset('novel');
  toggleNovelDock();
  setWorkspace('serial');
  setStatus('已选中默认小说技能，尚未执行真实流水线', 'ok');
};
document.querySelectorAll('[data-novel-engine]').forEach(button => {
  button.onclick = () => setNovelExecutionEngine(button.dataset.novelEngine || 'automatic');
});
document.querySelectorAll('[data-novel-run-mode]').forEach(button => {
  button.onclick = () => setNovelExecutionMode(button.dataset.novelRunMode || 'single');
});
if ($('realNovelPipelinePrimaryAction')) $('realNovelPipelinePrimaryAction').onclick = executeSelectedNovelEngine;
if ($('realNovelPipelineStopAction')) $('realNovelPipelineStopAction').onclick = stopSelectedNovelExecution;
$('genre').onchange = autoSelectForGenre;
initCustomSelects();
bindNovelWorkflowStageButtons();
bindNovelWorkflowArtifactButtons();
document.querySelectorAll('[data-novel-action]').forEach(
  btn => btn.onclick = () => runExclusiveNovelExecution(() => runNovelAction(btn.dataset.novelAction))
);
toggleNovelDock();
initSkillsPanelToggle();
bindModelProfileList();
initGraphTabs();
initWorkspaceTabs();
initReviewModeCards();
renderNovelExecutionRouter();
updateProjectMemoryActionState();
prepareNovelSessionRecoveryOwnership();

loadConfig().catch(e => setConfigStatus(e.message, 'error'));
loadSkills()
  .catch(e => $('skills').innerHTML = `<p class="error">${escapeHtml(e.message)}</p>`)
  .finally(() => {
    const restoreProjectEpoch = novelProjectSessionEpoch;
    return restoreAutomaticNovelCreation().catch(e => {
      if (restoreProjectEpoch !== novelProjectSessionEpoch) return null;
      setStatus(`恢复真实流水线失败：${e.message}`, 'error');
      return null;
    });
  });
const initialHistoryProjectEpoch = novelProjectSessionEpoch;
const initialHistoryProjectPath = normalizeNovelProjectPath(currentNovelProjectIdentity());
const initialHistoryProjectId = currentNovelProjectId();
loadHistory().catch(e => {
  if (initialHistoryProjectEpoch !== novelProjectSessionEpoch
    || initialHistoryProjectPath !== normalizeNovelProjectPath(currentNovelProjectIdentity())
    || initialHistoryProjectId !== currentNovelProjectId()) return null;
  $('historyStatus').textContent = ` ${e.message}`;
  return null;
});
