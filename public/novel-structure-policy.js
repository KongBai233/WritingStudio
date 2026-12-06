/**
 * novel-structure-policy.js
 * Shared, side-effect-free classification of novel actions and pipeline stages
 * that require a confirmed project structure before prose generation.
 *
 * Imported by both public/app.js (browser ESM) and server.mjs (Node ESM).
 * No DOM, no Node APIs, no project state.
 */

/**
 * Actions that produce current-chapter prose and therefore require a confirmed
 * novel structure (setting + master outlines + current chapter spec).
 *
 * Deliberately NOT included:
 *   generateNovelStructure — structure generation, not prose
 *   scoreReview / workflow:*:score — review/scoring actions
 *   workflow:*:init / architecture / idea / setup / planning / maintenance — planning
 *   taskType outline / review / score — planning or review
 */
const NOVEL_PROSE_ACTIONS = new Set([
  'startNovel',
  'writeCurrentChapter',
  'nextChapter',
  'serialChapters',
  'polishChapter',
  'expandChapter'
]);

const NOVEL_PROSE_TASK_TYPES = new Set(['create', 'expand', 'polish']);

const NOVEL_ACTION_CONTRACTS = Object.freeze({
  startNovel: Object.freeze({ taskType: 'create', prose: true }),
  writeCurrentChapter: Object.freeze({ taskType: 'create', prose: true }),
  nextChapter: Object.freeze({ taskType: 'expand', prose: true }),
  serialChapters: Object.freeze({ taskType: 'expand', prose: true }),
  polishChapter: Object.freeze({ taskType: 'polish', prose: true }),
  expandChapter: Object.freeze({ taskType: 'expand', prose: true }),
  scoreReview: Object.freeze({ taskType: 'review', prose: false }),
  generateNovelStructure: Object.freeze({ taskType: 'outline', prose: false })
});

const NOVEL_WORKFLOW_STAGE_CONTRACTS = Object.freeze({
  'long-novel-writer': Object.freeze({
    init: 'outline',
    architecture: 'outline',
    chapter: 'expand',
    maintenance: 'review'
  }),
  'long-novel-generator': Object.freeze({
    idea: 'outline',
    setup: 'outline',
    planning: 'outline',
    chapter: 'expand',
    maintenance: 'review'
  })
});

export function validateNovelRunAction(input = {}) {
  const action = String(input.novelAction || '').trim();
  const taskType = String(input.taskType || '').trim().toLowerCase();
  const genre = String(input.genre || '').trim().toLowerCase();
  if (!action) {
    return {
      valid: true,
      prose: genre === 'novel' && NOVEL_PROSE_TASK_TYPES.has(taskType),
      error: ''
    };
  }

  let contract = NOVEL_ACTION_CONTRACTS[action] || null;
  const workflow = action.match(/^workflow:([^:]+):([^:]+)$/);
  if (!contract && workflow) {
    const expectedTaskType = NOVEL_WORKFLOW_STAGE_CONTRACTS[workflow[1]]?.[workflow[2]] || '';
    if (expectedTaskType) contract = { taskType: expectedTaskType, prose: workflow[2] === 'chapter' };
  }
  if (!contract) {
    return { valid: false, prose: false, error: `不支持的小说动作：${action}` };
  }
  if (taskType !== contract.taskType) {
    return {
      valid: false,
      prose: contract.prose,
      error: `小说动作 ${action} 只允许 taskType=${contract.taskType}`
    };
  }
  return { valid: true, prose: contract.prose, error: '' };
}

/**
 * Returns true when the request will produce current-chapter novel prose and
 * therefore requires the structure gate to be confirmed first.
 *
 * @param {{ genre?: string, taskType?: string, novelAction?: string }} input
 */
export function isNovelProseRequest(input = {}) {
  const genre = String(input.genre || '').trim().toLowerCase();
  const action = String(input.novelAction || '').trim();

  // Explicit non-prose / planning exemptions first.  These are safe even when
  // the request is project-scoped.
  if (action === 'generateNovelStructure') return false;
  if (action === 'scoreReview') return false;
  if (/^workflow:[^:]+:(init|architecture|idea|setup|planning|maintenance|outline|review|score|settle)$/.test(action)) return false;

  // Explicit novel prose actions must be gated even if a caller spoofs or omits
  // genre — /api/run treats novelAction/projectPath as a novel project run.
  if (NOVEL_PROSE_ACTIONS.has(action)) return true;

  // Legacy workflow chapter stage
  if (/^workflow:[^:]+:chapter$/.test(action)) return true;

  // Generic manual run with no novelAction but a prose taskType is prose only
  // when genre is explicitly novel.
  if (genre === 'novel' && !action && NOVEL_PROSE_TASK_TYPES.has(String(input.taskType || '').trim().toLowerCase())) return true;

  return false;
}

/**
 * Returns true when the given automatic pipeline stage produces prose and
 * requires a confirmed structure.  init / architecture / outline / review /
 * settle are planning or review stages and must never be blocked.
 *
 * @param {string} stage
 */
export function isNovelProsePipelineStage(stage) {
  return stage === 'draft' || stage === 'revision';
}
