import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assertAllowedOrigin, DEFAULT_STUDIO_HOST, hardenPrivateFilePermissions, isPathInside, readJsonBody as readJson, resolveApiTestProfile, staticContentType, studioSecurityHeaders } from './server-security.mjs';
import { isNovelProseRequest, isNovelProsePipelineStage, validateNovelRunAction } from './public/novel-structure-policy.js';
import { assertNovelProjectContentOwner, assertNovelProjectOwner, assertSafeContainedPath, buildPrompt, buildReviewPrompt, buildNovelContinuationPrompt, mergeNovelContinuation, novelTargetStatus, callConfiguredApis, testOpenAICompatibleConnection, discoverOpenAICompatibleModels, discoverWritingSkills, resolveRunSkillInstructions, scoreText, saveHistoryTask, listHistoryTasks, readHistoryTask, historyTaskMatchesProject, buildContinuationInput, readLocalContent, inspectNovelProjectStructure, inspectProjectChapterMemoryCoverage, saveNovelProjectStructure, saveChapterDraft, updateChapterDraftPublicationAssessment, listChapterDrafts, listProjectChapterVersions, restoreProjectChapterVersion, pruneSupersededChapterVersions, exportProjectBook, normalizeModelProfilesConfig, normalizeNovelWorkflowPreferencesConfig, upsertModelProfile, selectModelProfile, removeModelProfile, reorderModelProfiles, updateStageModelRoutes, resolveStageModelConfig, buildExistingChapterOptimizationInput, readExistingChapterRange, overwriteExistingChapterFile, runWebnovelPreflight, runWebnovelContext, runWebnovelQuery, runWebnovelReview, buildWebnovelObsidianRelationshipPage, buildWebnovelObsidianRelationshipOverview, buildWebnovelRelationshipGraphData, extractStructuredReviewFromOutput } from './lib.mjs';
import {
  NovelPipelineStore,
  adoptNovelPipelineRevision,
  applyNovelPipelineRevisionReverification,
  backfillProjectChapterMemories,
  clearProjectMemory,
  completeNovelPipelineStage,
  confirmNovelPipelineStage,
  createNovelPipeline,
  executeNovelPipelineStage,
  failNovelPipelineStage,
  findActiveNovelPipeline,
  findLatestCompletedSerialPipeline,
  findRecoverableNovelPipelines,
  hasCurrentNovelPipelineStageArtifactProvenance,
  markNovelPipelineStopped,
  nextExecutableStage,
  novelPipelineMatchesProjectPath,
  pendingNovelPipelineStageResult,
  persistLegacyWorkflowArtifacts,
  persistNovelPipelineStageOutput,
  readLegacyWorkflowArtifacts,
  recoverInterruptedNovelPipelines,
  reverifyNovelPipelineRevision,
  requestNovelPipelineStop,
  retryNovelPipelineStage,
  retainNovelPipelineStageResult,
  startNovelPipelineStage,
  updateNovelPipelineChapterSaveRoot,
  updateNovelPipelineRevisionOutput,
  updateNovelPipelineRhythmProfile,
  updateNovelPipelineStageMaxAttempts,
  validateNovelPipelineChapterSaveRoot,
  updateNovelPipelineSerialBatch
} from './novel-pipeline.mjs';
import { runAutomaticNovelPipeline } from './novel-pipeline-runner.mjs';
import { createNovelPipelineJobController, startAutomaticNovelPipelineJob } from './novel-pipeline-jobs.mjs';
import { unassessedNovelPublicationAssessment } from './novel-quality-verification.mjs';
import { ALLOWED_OBSIDIAN_SYNC_KINDS, assertValidVaultPath, normalizeObsidianConfigFields, obsidianStatus, ensureObsidianVault, syncChapterToObsidian, syncMemoryToObsidian, syncSettingToObsidian, syncScoreToObsidian, syncProjectToObsidian } from './obsidian-sync.mjs';
import { createDirectoryEntry, listDirectoryEntries } from './fs-browser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');
const port = Number(process.env.WRITING_STUDIO_PORT || 8664);
const host = process.env.WRITING_STUDIO_HOST || DEFAULT_STUDIO_HOST;
const configDir = path.join(os.homedir(), '.hermes', 'writing-studio');
const configPath = path.join(configDir, 'config.json');
if (fs.existsSync(configPath)) hardenPrivateFilePermissions(configPath);
const historyDir = path.join(configDir, 'history');
const chapterDir = path.join(configDir, 'chapters');
const pipelineDir = path.join(configDir, 'pipelines');
const pipelineStore = new NovelPipelineStore(pipelineDir);
recoverInterruptedNovelPipelines(pipelineStore);
const pipelineJobs = createNovelPipelineJobController();
const NOVEL_STRUCTURE_CONFIRMATION_CHAPTER_COUNT = 5;
const NOVEL_STRUCTURE_CONFIRMATION_FILE = 'structure-confirmations.json';
const STRUCTURE_FINGERPRINT_PATTERN = /^[a-f0-9]{64}$/i;
const CHAPTER_PROSE_SKILLS = [
  'continuity-guardian',
  'chapter-writer-cinematic',
  'webnovel-pacing-doctor',
  'style-humanizer-fiction'
];
const DIRECT_NOVEL_ACTION_SKILLS = Object.freeze({
  startNovel: Object.freeze([...CHAPTER_PROSE_SKILLS]),
  writeCurrentChapter: Object.freeze([...CHAPTER_PROSE_SKILLS]),
  nextChapter: Object.freeze([...CHAPTER_PROSE_SKILLS]),
  serialChapters: Object.freeze([...CHAPTER_PROSE_SKILLS]),
  polishChapter: Object.freeze([
    'chapter-revision-editor',
    'story-deslop',
    'style-humanizer-fiction'
  ]),
  expandChapter: Object.freeze([
    'chapter-revision-editor',
    'continuity-guardian',
    'chapter-writer-cinematic',
    'style-humanizer-fiction'
  ]),
  scoreReview: Object.freeze([
    'continuity-guardian',
    'webnovel-pacing-doctor',
    'webnovel-review'
  ])
});

function requiredNovelRunSkills(action = '', rawTaskType = '', isNovelRun = false) {
  if (!isNovelRun) return [];
  const taskType = String(rawTaskType || '').trim().toLowerCase();
  if (DIRECT_NOVEL_ACTION_SKILLS[action]) return [...DIRECT_NOVEL_ACTION_SKILLS[action]];
  if (!action && ['create', 'expand'].includes(taskType)) return [...CHAPTER_PROSE_SKILLS];
  if (!action && taskType === 'polish') return [...DIRECT_NOVEL_ACTION_SKILLS.polishChapter];
  if (!action && ['review', 'score'].includes(taskType)) return [...DIRECT_NOVEL_ACTION_SKILLS.scoreReview];
  return [];
}
const NOVEL_PIPELINE_MODEL_TIMEOUT_MS = 600_000;
const NOVEL_PIPELINE_MODEL_MAX_TOKENS = 16_000;

function normalizeStudioConfig(config) {
  return normalizeObsidianConfigFields(
    normalizeNovelWorkflowPreferencesConfig(normalizeModelProfilesConfig(config))
  );
}
function readConfig() {
  try { return normalizeStudioConfig(JSON.parse(fs.readFileSync(configPath, 'utf8'))); }
  catch { return normalizeStudioConfig({ engine: 'api', provider: 'auto', model: '', baseUrl: '', apiKey: '', temperature: 0.7 }); }
}
function writeFullConfig(config) {
  fs.mkdirSync(configDir, { recursive: true });
  const normalized = normalizeStudioConfig(config);
  fs.writeFileSync(configPath, JSON.stringify(normalized, null, 2), { mode: 0o600 });
  hardenPrivateFilePermissions(configPath);
  return readConfig();
}
function writeConfig(config) {
  return writeFullConfig({ ...readConfig(), ...config });
}
function maskProfile(profile) {
  return { ...profile, apiKey: profile.apiKey ? '********' : '' };
}
function publicConfig(config) {
  const normalized = normalizeStudioConfig(config);
  return {
    ...normalized,
    apiKey: normalized.apiKey ? '********' : '',
    modelProfiles: normalized.modelProfiles.map(maskProfile)
  };
}
function mergeMaskedProfileSecrets(existingConfig, incomingProfile) {
  if (!incomingProfile) return incomingProfile;
  if (incomingProfile.apiKey && !String(incomingProfile.apiKey).includes('*')) return incomingProfile;
  const existing = existingConfig.modelProfiles.find(p => p.id === incomingProfile.id);
  return { ...incomingProfile, apiKey: existing?.apiKey || '' };
}
function send(res, status, data, type = 'application/json') {
  res.writeHead(status, { ...studioSecurityHeaders(), 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
}

function novelStructureConfirmationFile(owner) {
  const directory = path.join(owner.projectPath, '.writing-studio');
  const file = path.join(directory, NOVEL_STRUCTURE_CONFIRMATION_FILE);
  assertSafeContainedPath(owner.projectPath, directory, '小说结构确认目录');
  assertSafeContainedPath(owner.projectPath, file, '小说结构确认文件');
  return { directory, file };
}

function readNovelStructureConfirmations(owner) {
  const { file } = novelStructureConfirmationFile(owner);
  if (!fs.existsSync(file)) return new Map();
  let stored;
  try { stored = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return new Map(); }
  if (stored?.version !== 1
    || String(stored?.projectId || '').trim().toLowerCase() !== owner.projectId
    || String(stored?.projectIdentity || '').trim() !== owner.projectIdentity
    || !stored.chapters
    || Array.isArray(stored.chapters)
    || typeof stored.chapters !== 'object') return new Map();
  return new Map(Object.entries(stored.chapters).flatMap(([chapterNumber, fingerprint]) => {
    const chapter = Number.parseInt(chapterNumber, 10);
    const value = String(fingerprint || '').trim().toLowerCase();
    return Number.isInteger(chapter) && chapter > 0 && STRUCTURE_FINGERPRINT_PATTERN.test(value)
      ? [[String(chapter), value]]
      : [];
  }));
}

function writeNovelStructureConfirmations(owner, confirmations) {
  const { directory, file } = novelStructureConfirmationFile(owner);
  const chapters = Object.fromEntries([...confirmations.entries()].flatMap(([chapterNumber, fingerprint]) => {
    const chapter = Number.parseInt(chapterNumber, 10);
    const value = String(fingerprint || '').trim().toLowerCase();
    return Number.isInteger(chapter) && chapter > 0 && STRUCTURE_FINGERPRINT_PATTERN.test(value)
      ? [[String(chapter), value]]
      : [];
  }));
  fs.mkdirSync(directory, { recursive: true });
  assertSafeContainedPath(owner.projectPath, file, '小说结构确认文件');
  fs.writeFileSync(file, `${JSON.stringify({
    version: 1,
    projectId: owner.projectId,
    projectIdentity: owner.projectIdentity,
    chapters
  }, null, 2)}\n`, 'utf8');
}

function inspectConfirmedNovelProjectStructure(owner, chapterNumber = 1) {
  const inspection = inspectNovelProjectStructure(owner.projectPath, chapterNumber);
  const confirmedFingerprint = readNovelStructureConfirmations(owner).get(String(inspection.chapterNumber));
  return {
    ...inspection,
    confirmed: inspection.ready
      && Boolean(inspection.structureFingerprint)
      && confirmedFingerprint === inspection.structureFingerprint
  };
}

function confirmNovelProjectStructure(owner, chapterNumber = 1) {
  const current = inspectNovelProjectStructure(owner.projectPath, chapterNumber);
  if (!current.ready) {
    throw Object.assign(new Error('创作结构不完整，不能确认'), {
      statusCode: 409,
      code: 'NOVEL_STRUCTURE_REQUIRED',
      inspection: current
    });
  }
  const confirmations = readNovelStructureConfirmations(owner);
  const confirmedChapters = [];
  for (let offset = 0; offset < NOVEL_STRUCTURE_CONFIRMATION_CHAPTER_COUNT; offset += 1) {
    const inspection = inspectNovelProjectStructure(owner.projectPath, current.chapterNumber + offset);
    if (!inspection.ready || !inspection.structureFingerprint) break;
    confirmations.set(String(inspection.chapterNumber), inspection.structureFingerprint);
    confirmedChapters.push(inspection.chapterNumber);
  }
  writeNovelStructureConfirmations(owner, confirmations);
  return {
    inspection: inspectConfirmedNovelProjectStructure(owner, current.chapterNumber),
    confirmedChapters
  };
}

function novelStructureGateFailure(inspection) {
  if (!inspection.ready) {
    return {
      code: 'NOVEL_STRUCTURE_REQUIRED',
      message: '创作结构不完整，拒绝生成章节正文'
    };
  }
  if (!inspection.confirmed) {
    return {
      code: 'NOVEL_STRUCTURE_CONFIRMATION_REQUIRED',
      message: '创作结构尚未由用户确认，拒绝生成章节正文'
    };
  }
  return null;
}

function confirmedStructureTargetLength(inspection, fallback = '') {
  const targetLength = Number.parseInt(inspection?.targetLength, 10);
  return Number.isFinite(targetLength) && targetLength > 0
    ? String(targetLength)
    : String(fallback || '');
}

async function executePersistedNovelPipelineStage(initialPipeline, retry = false) {
  let pipeline = initialPipeline;
  const pipelineProjectPath = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
  const pipelineProjectId = String(pipeline.projectId || pipeline.inputSnapshot?.projectId || '').trim();
  const pipelineOwner = requireNovelProjectOwner(pipelineProjectPath, pipelineProjectId);
  if (!novelPipelineMatchesProjectPath(pipeline, pipelineOwner.projectPath, pipelineOwner.projectId)) {
    throw new Error('小说流水线不属于当前项目');
  }
  const stage = retry ? (pipeline.currentStage || pipeline.nextStage) : nextExecutableStage(pipeline);
  if (!stage) throw new Error('当前没有可执行的流水线阶段');

  const chapterNumber = pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1;
  const inspection = inspectConfirmedNovelProjectStructure(pipelineOwner, chapterNumber);
  // Structure gate: draft and revision require confirmed project structure.
  // Return a preflight outcome without mutating pipeline state so the caller
  // can surface the gate to the user without marking the stage as failed.
  if (isNovelProsePipelineStage(stage)) {
    const structureGateFailure = novelStructureGateFailure(inspection);
    if (structureGateFailure) {
      const err = Object.assign(new Error(structureGateFailure.message), {
        statusCode: 409,
        code: structureGateFailure.code,
        inspection
      });
      return {
        pipeline,
        error: err,
        structureGate: { code: structureGateFailure.code, inspection }
      };
    }
  }
  const structureTargetLength = isNovelProsePipelineStage(stage)
    ? confirmedStructureTargetLength(inspection, pipeline.targetLength)
    : '';
  if (structureTargetLength && structureTargetLength !== String(pipeline.targetLength || '')) {
    pipeline = { ...pipeline, targetLength: structureTargetLength };
  }
  const snapshot = pipeline.inputSnapshot || {};
  const boundSourceContext = snapshot.sourceContextProjectIdentity === pipelineOwner.projectIdentity
    ? snapshot.sourceText
    : '';
  const stageSourceText = composeProjectSourceText(inspection.context, boundSourceContext);

  pipeline = retry ? retryNovelPipelineStage(pipeline) : startNovelPipelineStage(pipeline);
  pipelineStore.write(pipeline);
  try {
    validateNovelPipelineChapterSaveRoot(pipeline, { defaultChapterDir: chapterDir });
    const rawConfig = readConfig();
    const config = typeof resolveStageModelConfig === 'function' ? resolveStageModelConfig(rawConfig, stage) : rawConfig;
    const reviewConfig = typeof resolveStageModelConfig === 'function' ? resolveStageModelConfig(rawConfig, 'review') : rawConfig;
    let result = pendingNovelPipelineStageResult(pipeline, stage) || await executeNovelPipelineStage(pipeline, {
      readerReview: true,
      discoveredSkills: discoverWritingSkills(os.homedir(), { projectRoot: __dirname }),
      sourceText: stageSourceText,
      reviewModelCall: stage === 'revision'
        ? (prompt => {
            requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
            const reviewModelOptions = {
              timeoutMs: NOVEL_PIPELINE_MODEL_TIMEOUT_MS,
              maxTokens: NOVEL_PIPELINE_MODEL_MAX_TOKENS,
              stream: true
            };
            return callConfiguredApis(reviewConfig, prompt, null, reviewModelOptions).then(res => {
              requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
              return res;
            });
          })
        : undefined,
      modelCall: prompt => {
        // Re-validate both project.json and content-owner.json around every
        // model call so a swap during the longest async window is caught.
        requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
        return callConfiguredApis(config, prompt, null, {
          timeoutMs: NOVEL_PIPELINE_MODEL_TIMEOUT_MS,
          maxTokens: NOVEL_PIPELINE_MODEL_MAX_TOKENS,
          stream: true
        }).then(res => {
          requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
          return res;
        });
      }
    });
    // Final content-owner revalidation before persisting artifacts.
    requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
    const latest = pipelineStore.read(pipeline.id);
    if (latest.stopRequested) {
      pipeline = markNovelPipelineStopped(latest);
      pipelineStore.write(pipeline);
      return { pipeline, error: null };
    }
    pipeline = latest;
    pipeline = retainNovelPipelineStageResult(pipeline, stage, result);
    pipelineStore.write(pipeline);
    result = persistNovelPipelineStageOutput(pipeline, stage, result, { defaultChapterDir: chapterDir });
    pipeline = completeNovelPipelineStage(pipeline, stage, result);
    try {
      if (stage === 'settle' && result?.settlement?.written && result.settlement.filePath) {
        const memoryText = fs.readFileSync(result.settlement.filePath, 'utf8');
        syncMemoryToObsidian(readConfig(), {
          chapterNumber: String(pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || '').trim(),
          projectPath: pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '',
          content: memoryText,
          savedAt: new Date().toISOString()
        });
      }
    } catch (obsidianError) {
      console.warn('[obsidian-sync] 沉淀同步到 vault 失败：', obsidianError?.message || obsidianError);
    }
    pipelineStore.write(pipeline);
    return { pipeline, error: null };
  } catch (error) {
    const latest = pipelineStore.read(pipeline.id);
    if (latest.stages?.[stage]?.persistencePending && !error.code) error.code = 'NOVEL_PIPELINE_PERSISTENCE_FAILED';
    pipeline = failNovelPipelineStage(latest, stage, error);
    try {
      pipelineStore.write(pipeline);
    } catch (persistenceError) {
      throw new Error(`${error.message}; 失败状态写盘也失败：${persistenceError.message}`, { cause: error });
    }
    return { pipeline, error: pipeline.status === 'stopped' ? null : error };
  }
}

async function executePersistedNovelPipelineReverification(pipeline, pipelineOwner) {
  const originalProse = String(pipeline.stages?.revision?.output || '');
  try {
    if (!hasCurrentNovelPipelineStageArtifactProvenance(pipeline, 'revision')) {
      const error = new Error('返修产物来源已过期，拒绝重新复审');
      error.statusCode = 409;
      error.code = 'NOVEL_REVISION_PROVENANCE_STALE';
      throw error;
    }
    requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
    const config = typeof resolveStageModelConfig === 'function' ? resolveStageModelConfig(readConfig(), 'reverify') : readConfig();
    const snapshot = pipeline.inputSnapshot || {};
    const boundSourceContext = snapshot.sourceContextProjectIdentity === pipelineOwner.projectIdentity
      ? snapshot.sourceText
      : '';
    const chapterNumber = pipeline.chapterNumber || snapshot.chapterNumber || 1;
    const structureContext = typeof inspectNovelProjectStructure === 'function'
      ? inspectNovelProjectStructure(pipelineOwner.projectPath, chapterNumber)?.context || ''
      : '';
    const stageSourceText = typeof composeProjectSourceText === 'function'
      ? composeProjectSourceText(structureContext, boundSourceContext)
      : boundSourceContext;
    const result = await reverifyNovelPipelineRevision(pipeline, {
      readerReview: true,
      sourceText: stageSourceText,
      modelCall: prompt => {
        requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
        return callConfiguredApis(config, prompt, null, {
          timeoutMs: NOVEL_PIPELINE_MODEL_TIMEOUT_MS,
          maxTokens: NOVEL_PIPELINE_MODEL_MAX_TOKENS,
          stream: true
        }).then(output => {
          requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
          return output;
        });
      }
    });
    requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
    const latest = pipelineStore.read(pipeline.id);
    if (!novelPipelineMatchesProjectPath(latest, pipelineOwner.projectPath, pipelineOwner.projectId)
      || !hasCurrentNovelPipelineStageArtifactProvenance(latest, 'revision')
      || String(latest.stages?.revision?.output || '') !== originalProse) {
      const error = new Error('复审期间返修产物已变更，本次结果作废');
      error.statusCode = 409;
      error.code = 'NOVEL_REVISION_CHANGED_DURING_REVERIFY';
      throw error;
    }
    const updated = applyNovelPipelineRevisionReverification(latest, result);
    if (updated.stages.revision.output !== originalProse) {
      throw new Error('语义复审不得改写已保存的返修正文');
    }
    const chapterSave = updated.stages.revision.chapterSave;
    const chapterSaves = [...new Map([
      ...(updated.stages.revision.chapterSaves || []), chapterSave
    ].filter(saved => saved?.metaPath).map(saved => [saved.metaPath, saved])).values()];
    const refreshedSaves = [];
    for (const saved of chapterSaves) {
      const metadataUpdate = updateChapterDraftPublicationAssessment(
        chapterDir,
        saved,
        result.publicationAssessment,
        {
          projectPath: pipelineOwner.projectPath,
          projectId: pipelineOwner.projectId,
          saveRootDir: saved.saveRootDir || updated.chapterSaveRoot || updated.inputSnapshot?.chapterSaveRoot || updated.projectPath,
          expectedContent: originalProse
        }
      );
      refreshedSaves.push({
        ...saved,
        publicationAssessment: result.publicationAssessment,
        publicationStatus: result.publicationAssessment.status,
        qualityMetadataUpdate: metadataUpdate
      });
    }
    if (refreshedSaves.length) {
      updated.stages.revision.chapterSaves = refreshedSaves;
      updated.stages.revision.chapterSave = refreshedSaves.find(saved => saved.metaPath === chapterSave?.metaPath)
        || refreshedSaves.at(-1);
    }
    pipelineStore.write(updated);
    return { pipeline: updated, error: null };
  } catch (error) {
    return { pipeline, error };
  }
}

async function executeAutomaticNovelPipeline(initialPipeline, options = {}) {
  return runAutomaticNovelPipeline(initialPipeline, {
    store: pipelineStore,
    retry: options.retry === true,
    executeStage: (pipeline, state) => executePersistedNovelPipelineStage(pipeline, state.retry === true)
  });
}

  function pipelineJobConflict(pipeline) {
    return {
      pipeline,
      error: Object.assign(new Error('当前流水线正在执行，请勿重复提交'), {
        statusCode: 409,
        code: 'NOVEL_PIPELINE_BUSY'
      })
    };
  }

  function sendPipelineOutcome(res, outcome, options = {}) {
    const accepted = options.accepted === true && !outcome.error;
    const statusCode = outcome.error?.statusCode || (outcome.error ? 500 : (accepted ? 202 : 200));
    return send(res, statusCode, {
      pipeline: outcome.pipeline,
      error: outcome.error?.message || '',
      code: outcome.error?.code || '',
      ...(accepted ? { accepted: true, running: true } : {}),
      ...(outcome.structureGate ? { structureGate: outcome.structureGate } : {})
    });
  }

  async function executeExclusivePersistedNovelPipelineStage(pipeline, retry = false) {
    if (pipelineJobs.isRunning(pipeline.id)) return pipelineJobConflict(pipeline);
    return pipelineJobs.runExclusive(pipeline.id, () => executePersistedNovelPipelineStage(pipeline, retry));
  }

  async function executeExclusiveNovelPipelineReverification(pipeline, pipelineOwner) {
    if (pipelineJobs.isRunning(pipeline.id)) return pipelineJobConflict(pipeline);
    return pipelineJobs.runExclusive(
      pipeline.id,
      () => executePersistedNovelPipelineReverification(pipeline, pipelineOwner)
    );
  }

  async function executeExclusiveNovelPipelineRevisionEdit(pipeline, pipelineOwner, body = {}) {
    if (pipelineJobs.isRunning(pipeline.id)) return pipelineJobConflict(pipeline);
    return pipelineJobs.runExclusive(pipeline.id, async () => {
      try {
        requireNovelProjectOwner(pipelineOwner.projectPath, pipelineOwner.projectId);
        let current = pipelineStore.read(pipeline.id);
        if (!novelPipelineMatchesProjectPath(current, pipelineOwner.projectPath, pipelineOwner.projectId)) {
          const error = new Error('小说流水线不属于当前项目');
          error.statusCode = 404;
          return { pipeline: current, error };
        }
        if (Object.hasOwn(body, 'rhythmProfile') && String(body.rhythmProfile || '').trim()) {
          current = updateNovelPipelineRhythmProfile(current, body.rhythmProfile);
        }
        const edited = updateNovelPipelineRevisionOutput(current, body.output, { note: body.note });
        pipelineStore.write(edited);
        if (body.reverify === true) {
          return await executePersistedNovelPipelineReverification(edited, pipelineOwner);
        }
        return { pipeline: edited, error: null };
      } catch (error) {
        let latest = pipeline;
        try { latest = pipelineStore.read(pipeline.id); } catch {}
        return { pipeline: latest, error };
      }
    });
  }

  function inspectAutomaticPipelineStructureGate(pipeline, retry = false) {
    const stage = retry ? (pipeline.currentStage || pipeline.nextStage) : nextExecutableStage(pipeline);
    if (!isNovelProsePipelineStage(stage)) return null;
    const chapterNumber = pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || 1;
    const pipelineProjectPath = String(pipeline.projectPath || pipeline.inputSnapshot?.projectPath || '').trim();
    const pipelineProjectId = String(pipeline.projectId || pipeline.inputSnapshot?.projectId || '').trim();
    const pipelineOwner = requireNovelProjectOwner(pipelineProjectPath, pipelineProjectId);
    const inspection = inspectConfirmedNovelProjectStructure(pipelineOwner, chapterNumber);
    const structureGateFailure = novelStructureGateFailure(inspection);
    if (!structureGateFailure) return null;
    const err = Object.assign(new Error(structureGateFailure.message), {
      statusCode: 409,
      code: structureGateFailure.code,
      inspection
    });
    return {
      pipeline,
      error: err,
      structureGate: { code: structureGateFailure.code, inspection }
    };
  }

  function startExclusiveAutomaticNovelPipeline(pipeline, options = {}) {
    if (pipelineJobs.isRunning(pipeline.id)) return pipelineJobConflict(pipeline);
    const retry = options.retry === true;
    const gated = inspectAutomaticPipelineStructureGate(pipeline, retry);
    if (gated) return gated;
    startAutomaticNovelPipelineJob(pipeline, {
      jobs: pipelineJobs,
      run: current => executeAutomaticNovelPipeline(current, options)
    });
    const latest = pipelineStore.read(pipeline.id);
    return {
      pipeline: latest,
      error: null,
      accepted: true
    };
  }

function resolveWindowsPowerShellPath() {
  if (process.platform === 'win32') {
    const windowsRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
    return path.win32.join(windowsRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  }
  return '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
}
function pickWindowsPath(kind = 'directory') {
  const powershellPath = resolveWindowsPowerShellPath();
  if (!fs.existsSync(powershellPath)) {
    return Promise.reject(new Error('当前环境缺少 Windows PowerShell，无法打开原生路径选择器'));
  }
  const dialogScript = kind === 'file'
    ? [
        '$dialog = New-Object System.Windows.Forms.OpenFileDialog',
        '$dialog.Multiselect = $false',
        "$dialog.RestoreDirectory = $true",
        'try { if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.FileName } } finally { $owner.Close(); $owner.Dispose(); $dialog.Dispose(); }'
      ]
    : [
        '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
        '$dialog.UseDescriptionForTitle = $true',
        "$dialog.Description = '请选择文件夹'",
        'try { if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.SelectedPath } } finally { $owner.Close(); $owner.Dispose(); $dialog.Dispose(); }'
      ];
  const pickerScript = [
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$owner = New-Object System.Windows.Forms.Form',
    "$owner.StartPosition = 'CenterScreen'",
    '$owner.Size = New-Object System.Drawing.Size(1,1)',
    '$owner.ShowInTaskbar = $false',
    '$owner.TopMost = $true',
    '$owner.Opacity = 0',
    '$owner.Show()',
    '$owner.Activate()',
    ...dialogScript
  ].join('; ');
  return new Promise((resolve, reject) => {
    const child = spawn(powershellPath, ['-NoProfile', '-STA', '-Command', pickerScript], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (err, value = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finish(new Error('打开原生路径选择器超时，请重试或直接粘贴路径'));
    }, 300000);
    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
    child.on('error', err => finish(err));
    child.on('close', code => {
      const picked = stdout.trim();
      if (code && code !== 0 && !picked) {
        return finish(new Error((stderr || stdout || '打开原生路径选择器失败').trim()));
      }
      finish(null, picked);
    });
  });
}
function serveStatic(req, res) {
  const requested = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const safe = requested === '/' ? '/index.html' : requested;
  const filePath = path.normalize(path.join(publicDir, safe));
  if (!isPathInside(publicDir, filePath)) return send(res, 403, 'Forbidden', 'text/plain');
  if (!fs.existsSync(filePath)) return send(res, 404, 'Not Found', 'text/plain');
  const ext = path.extname(filePath);
  send(res, 200, fs.readFileSync(filePath), staticContentType(ext));
}

function assertHistoryProjectScope(task, requestedProjectPath = '', requestedProjectId = '') {
  const taskProjectPath = String(task?.input?.projectPath || '').trim();
  const taskProjectId = String(task?.input?.projectId || '').trim();
  const requested = String(requestedProjectPath || '').trim();
  const taskGenre = String(task?.input?.genre || task?.genre || '').trim().toLowerCase();
  const taskNovelAction = String(task?.input?.novelAction || '').trim();
  const taskIsNovel = taskGenre === 'novel' || Boolean(taskNovelAction);
  if (taskIsNovel && !taskProjectPath) {
    const error = new Error('旧小说历史缺少项目归属，已隔离');
    error.statusCode = 404;
    throw error;
  }
  if (taskIsNovel && !taskProjectId) {
    const error = new Error('旧小说历史缺少项目 UUID，已隔离');
    error.statusCode = 404;
    throw error;
  }
  if ((taskProjectPath || requested)
    && !historyTaskMatchesProject(task, requested, requestedProjectId)) {
    const error = new Error('历史任务不属于当前小说项目');
    error.statusCode = 404;
    throw error;
  }
  return task;
}

function requireNovelProjectOwner(projectPath = '', projectId = '') {
  const requestedPath = String(projectPath || '').trim();
  const requestedProjectId = String(projectId || '').trim();
  if (!requestedPath || !requestedProjectId) {
    const error = new Error('小说项目操作必须提供已读取项目的路径和 UUID');
    error.statusCode = 400;
    throw error;
  }
  try {
    return assertNovelProjectContentOwner(requestedPath, { projectId: requestedProjectId });
  } catch (error) {
    error.statusCode ||= 409;
    throw error;
  }
}

function projectSourceReferenceError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function rejectClientAuthoredProjectSource(body = {}) {
  if (body.projectSourceContext !== undefined && body.projectSourceContext !== null) {
    throw projectSourceReferenceError('小说项目上下文必须使用服务端签发的来源引用，已拒绝客户端文本');
  }
}

function resolveProjectSourceReference(reference = null, expectedOwner = null) {
  if (reference === undefined || reference === null) return '';
  if (!expectedOwner) throw projectSourceReferenceError('项目上下文缺少当前小说项目身份');
  if (typeof reference !== 'object' || Array.isArray(reference) || reference.version !== 1) {
    throw projectSourceReferenceError('小说项目上下文来源引用无效或版本不受支持');
  }
  const kind = String(reference.kind || '').trim();
  const id = String(reference.id || '').trim();
  if (kind === 'history-output') {
    if (!id) throw projectSourceReferenceError('历史输出来源引用缺少任务 ID');
    const task = assertHistoryProjectScope(
      readHistoryTask(historyDir, id),
      expectedOwner.projectPath,
      expectedOwner.projectId
    );
    const output = String(task.output || '').trim();
    if (!output) throw projectSourceReferenceError('历史输出来源为空，已拒绝接力', 409);
    return output;
  }
  if (kind === 'pipeline-revision') {
    if (!id) throw projectSourceReferenceError('流水线来源引用缺少流水线 ID');
    const pipeline = pipelineStore.read(id);
    if (!novelPipelineMatchesProjectPath(pipeline, expectedOwner.projectPath, expectedOwner.projectId)) {
      throw projectSourceReferenceError('流水线来源不属于当前小说项目，已拒绝接力', 409);
    }
    const revision = pipeline.stages?.revision;
    if (pipeline.status !== 'completed' || revision?.status !== 'completed' || !String(revision.output || '').trim()) {
      throw projectSourceReferenceError('流水线尚未完成，不能作为章节接力来源', 409);
    }
    if (!hasCurrentNovelPipelineStageArtifactProvenance(pipeline, 'revision')) {
      throw projectSourceReferenceError('流水线返修产物缺少当前项目来源校验，已拒绝接力', 409);
    }
    return String(revision.output).trim();
  }
  if (kind === 'legacy-artifacts') {
    const workflowKey = String(reference.workflowKey || '').trim();
    if (!['long-novel-writer', 'long-novel-generator'].includes(workflowKey)) {
      throw projectSourceReferenceError('旧引擎产物来源引用缺少有效工作流');
    }
    const artifacts = readLegacyWorkflowArtifacts(
      expectedOwner.projectPath,
      workflowKey,
      expectedOwner
    );
    return Object.entries(artifacts)
      .filter(([, artifact]) => String(artifact?.content || '').trim())
      .sort((a, b) => String(a[1].createdAt || '').localeCompare(String(b[1].createdAt || '')))
      .map(([stageKey, artifact]) => `【旧引擎阶段产物 [${stageKey}]】\n${String(artifact.content).trim()}`)
      .join('\n\n');
  }
  if (kind === 'existing-chapter') {
    const rootPath = String(reference.rootPath || '').trim();
    const filePath = String(reference.filePath || '').trim();
    const chapterNumber = Number.parseInt(reference.chapterNumber, 10);
    if (!rootPath || !filePath || !Number.isFinite(chapterNumber) || chapterNumber < 1) {
      throw projectSourceReferenceError('现有章节来源引用不完整');
    }
    const range = readExistingChapterRange(rootPath, {
      fromChapter: chapterNumber,
      toChapter: chapterNumber,
      projectPath: expectedOwner.projectPath,
      projectId: expectedOwner.projectId
    });
    const normalizedRequestedPath = path.resolve(filePath).toLowerCase();
    const file = range.files.find(item => path.resolve(item.filePath).toLowerCase() === normalizedRequestedPath);
    if (!file) throw projectSourceReferenceError('现有章节来源不属于当前项目章节目录', 409);
    if (reference.revision && reference.revision !== file.revision) {
      throw projectSourceReferenceError('章节正文已修改，请重新读取最新版后再优化。', 409);
    }
    return `【当前待优化章节正文】\n${String(file.content || '').trim()}`;
  }
  throw projectSourceReferenceError('小说项目上下文来源类型不受支持');
}

function resolveLegacyWorkflowArtifactRecord(reference, owner, workflowKey = '', stageKey = '') {
  if (typeof reference !== 'object' || Array.isArray(reference)
    || reference?.version !== 1 || reference?.kind !== 'history-output') {
    throw projectSourceReferenceError('旧引擎产物必须引用服务端生成的历史输出');
  }
  const historyId = String(reference.id || '').trim();
  if (!historyId) throw projectSourceReferenceError('旧引擎产物来源引用缺少任务 ID');
  const expectedAction = `workflow:${String(workflowKey || '').trim()}:${String(stageKey || '').trim()}`;
  const task = assertHistoryProjectScope(
    readHistoryTask(historyDir, historyId),
    owner.projectPath,
    owner.projectId
  );
  const actionContract = validateNovelRunAction({
    genre: task.input?.genre,
    taskType: task.input?.taskType,
    novelAction: expectedAction
  });
  if (!actionContract.valid || String(task.input?.novelAction || '').trim() !== expectedAction) {
    throw projectSourceReferenceError('历史输出不属于当前旧引擎阶段，已拒绝保存', 409);
  }
  const content = String(task.output || '').trim();
  if (!content) throw projectSourceReferenceError('旧引擎历史输出为空，已拒绝保存', 409);
  return {
    content,
    summary: '',
    createdAt: String(task.createdAt || new Date().toISOString()),
    targetLength: String(task.input?.targetLength || ''),
    chapterGoal: String(task.input?.chapterGoal || ''),
    taskType: String(task.input?.taskType || ''),
    chapterNumber: String(task.input?.chapterNumber || '')
  };
}

function composeProjectSourceText(authorityContext = '', boundContext = '') {
  return [String(authorityContext || '').trim(), String(boundContext || '').trim()]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) assertAllowedOrigin(req.headers);
    if (req.method === 'OPTIONS') return send(res, 204, {});
    if (url.pathname === '/api/health') return send(res, 200, { ok: true, name: 'Hermes Writing Studio' });
    if (url.pathname === '/api/skills') return send(res, 200, { skills: discoverWritingSkills(os.homedir(), { projectRoot: __dirname }) });
    if (url.pathname === '/api/novel-project/verify' && req.method === 'POST') {
      const body = await readJson(req);
      return send(res, 200, { owner: requireNovelProjectOwner(body.projectPath, body.projectId) });
    }
    if (url.pathname === '/api/novel-pipelines/recoverable' && req.method === 'GET') {
      const query = {
        executionMode: url.searchParams.get('executionMode') || 'automatic',
        projectPath: String(url.searchParams.get('projectPath') || '').trim(),
        projectId: String(url.searchParams.get('projectId') || '').trim()
      };
      const owner = requireNovelProjectOwner(query.projectPath, query.projectId);
      query.projectPath = owner.projectPath;
      query.projectId = owner.projectId;
      const storedPipelines = pipelineStore.list();
      const pipelines = findRecoverableNovelPipelines(storedPipelines, query);
      const latestCompletedPipeline = findLatestCompletedSerialPipeline(storedPipelines, query);
      return send(res, 200, { pipelines, latestCompletedPipeline });
    }
    if (url.pathname === '/api/novel-pipelines' && req.method === 'POST') {
      const body = await readJson(req);
      const projectPath = String(body.projectPath || '').trim();
      const projectId = String(body.projectId || '').trim();
      const owner = requireNovelProjectOwner(projectPath, projectId);
      rejectClientAuthoredProjectSource(body);
      const boundSourceContext = resolveProjectSourceReference(body.projectSourceReference, owner);
      const scopedBody = {
        ...body,
        projectPath: owner.projectPath,
        projectId: owner.projectId,
        projectIdentity: owner.projectIdentity,
        sourceText: boundSourceContext,
        sourceContextProjectIdentity: owner.projectIdentity
      };
      const active = findActiveNovelPipeline(pipelineStore.list(), scopedBody);
      if (active) {
        const reusedPipeline = scopedBody.serialBatch?.id
          ? updateNovelPipelineSerialBatch(active, scopedBody.serialBatch)
          : active;
        if (reusedPipeline !== active) pipelineStore.write(reusedPipeline);
        return send(res, 200, { pipeline: reusedPipeline, reused: true });
      }
      const pipeline = createNovelPipeline(scopedBody);
      pipelineStore.write(pipeline);
      return send(res, 201, { pipeline, reused: false });
    }
    const pipelineRoute = url.pathname.match(/^\/api\/novel-pipelines\/([^/]+)(?:\/(execute|confirm|retry|reverify|revision-edit|adopt-revision|auto-run|stop|serial-batch))?$/);
    if (pipelineRoute) {
      const pipelineId = decodeURIComponent(pipelineRoute[1]);
      const pipelineAction = pipelineRoute[2] || '';
      const requestedProjectPath = String(url.searchParams.get('projectPath') || '').trim();
      const requestedProjectId = String(url.searchParams.get('projectId') || '').trim();
      const owner = requireNovelProjectOwner(requestedProjectPath, requestedProjectId);
      let pipeline = pipelineStore.read(pipelineId);
      if (!novelPipelineMatchesProjectPath(pipeline, owner.projectPath, owner.projectId)) return send(res, 404, { error: '小说流水线不属于当前项目' });
      if (req.method === 'GET' && !pipelineAction) {
        const outcome = pipelineJobs.lastOutcome(pipeline.id);
        const running = pipelineJobs.isRunning(pipeline.id);
        return send(res, 200, {
          pipeline,
          running,
          ...(outcome?.error ? {
            error: outcome.error.message || '',
            code: outcome.error.code || ''
          } : {}),
          ...(outcome?.structureGate ? { structureGate: outcome.structureGate } : {})
        });
      }
      if (req.method === 'POST' && pipelineAction === 'execute') {
        return sendPipelineOutcome(res, await executeExclusivePersistedNovelPipelineStage(pipeline));
      }
      if (req.method === 'POST' && pipelineAction === 'auto-run') {
        const body = await readJson(req);
        const hasAttemptsOverride = Object.hasOwn(body, 'stageMaxAttempts') && String(body.stageMaxAttempts ?? '').trim() !== '';
        const hasRhythmOverride = Object.hasOwn(body, 'rhythmProfile') && String(body.rhythmProfile || '').trim();
        if (hasAttemptsOverride || hasRhythmOverride) {
          if (pipelineJobs.isRunning(pipeline.id)) return send(res, 409, { error: '当前流水线仍在执行，请稍后重试', code: 'NOVEL_PIPELINE_BUSY' });
          pipeline = pipelineStore.read(pipelineId);
          if (!novelPipelineMatchesProjectPath(pipeline, owner.projectPath, owner.projectId)) return send(res, 404, { error: '小说流水线不属于当前项目' });
          if (hasRhythmOverride) {
            pipeline = updateNovelPipelineRhythmProfile(pipeline, body.rhythmProfile);
          }
          if (hasAttemptsOverride) {
            pipeline = updateNovelPipelineStageMaxAttempts(pipeline, body.stageMaxAttempts);
          }
          pipelineStore.write(pipeline);
        }
        return sendPipelineOutcome(res, startExclusiveAutomaticNovelPipeline(pipeline), { accepted: true });
      }
      if (req.method === 'POST' && pipelineAction === 'stop') {
        const stoppedPipeline = requestNovelPipelineStop(pipeline);
        pipelineStore.write(stoppedPipeline);
        return send(res, 200, { pipeline: stoppedPipeline });
      }
      if (req.method === 'POST' && pipelineAction === 'serial-batch') {
        const body = await readJson(req);
        const updatedPipeline = updateNovelPipelineSerialBatch(pipeline, body.serialBatch || body);
        pipelineStore.write(updatedPipeline);
        return send(res, 200, { pipeline: updatedPipeline });
      }
      if (req.method === 'POST' && pipelineAction === 'confirm') {
        const confirmedPipeline = confirmNovelPipelineStage(pipeline);
        pipelineStore.write(confirmedPipeline);
        return send(res, 200, { pipeline: confirmedPipeline });
      }
      if (req.method === 'POST' && pipelineAction === 'reverify') {
        const body = await readJson(req);
        if (Object.hasOwn(body, 'rhythmProfile') && String(body.rhythmProfile || '').trim()) {
          if (pipelineJobs.isRunning(pipeline.id)) return send(res, 409, { error: '当前流水线仍在执行，请稍后重试', code: 'NOVEL_PIPELINE_BUSY' });
          pipeline = pipelineStore.read(pipelineId);
          if (!novelPipelineMatchesProjectPath(pipeline, owner.projectPath, owner.projectId)) return send(res, 404, { error: '小说流水线不属于当前项目' });
          pipeline = updateNovelPipelineRhythmProfile(pipeline, body.rhythmProfile);
          pipelineStore.write(pipeline);
        }
        return sendPipelineOutcome(
          res,
          await executeExclusiveNovelPipelineReverification(pipeline, owner)
        );
      }
      if (req.method === 'POST' && pipelineAction === 'revision-edit') {
        const body = await readJson(req);
        return sendPipelineOutcome(
          res,
          await executeExclusiveNovelPipelineRevisionEdit(pipeline, owner, body)
        );
      }
      if (req.method === 'POST' && pipelineAction === 'adopt-revision') {
        const body = await readJson(req);
        if (pipelineJobs.isRunning(pipeline.id)) return send(res, 409, { error: '当前流水线仍在执行，请稍后重试', code: 'NOVEL_PIPELINE_BUSY' });
        pipeline = pipelineStore.read(pipelineId);
        if (!novelPipelineMatchesProjectPath(pipeline, owner.projectPath, owner.projectId)) return send(res, 404, { error: '小说流水线不属于当前项目' });
        if (Object.hasOwn(body, 'chapterSaveRoot')) {
          pipeline = updateNovelPipelineChapterSaveRoot(pipeline, body.chapterSaveRoot, { defaultChapterDir: chapterDir });
        }
        const adopted = adoptNovelPipelineRevision(pipeline, {
          ...(Object.hasOwn(body, 'output') ? { output: body.output } : {}),
          reason: body.reason || '',
          defaultChapterDir: chapterDir
        });
        pipelineStore.write(adopted);
        if (body.runSettle === false) {
          return send(res, 200, { pipeline: adopted });
        }
        const settleOutcome = adopted.executionMode === 'automatic'
          ? startExclusiveAutomaticNovelPipeline(adopted, { retry: false })
          : await executeExclusivePersistedNovelPipelineStage(adopted, false);
        return sendPipelineOutcome(res, settleOutcome, { accepted: adopted.executionMode === 'automatic' });
      }
      if (req.method === 'POST' && pipelineAction === 'retry') {
        const body = await readJson(req);
        const hasSaveRootOverride = Object.hasOwn(body, 'chapterSaveRoot');
        const hasRhythmOverride = Object.hasOwn(body, 'rhythmProfile') && String(body.rhythmProfile || '').trim();
        const hasAttemptsOverride = Object.hasOwn(body, 'stageMaxAttempts') && String(body.stageMaxAttempts ?? '').trim() !== '';
        if (hasSaveRootOverride || hasRhythmOverride || hasAttemptsOverride) {
          if (pipelineJobs.isRunning(pipeline.id)) return send(res, 409, { error: '当前流水线仍在执行，请稍后重试', code: 'NOVEL_PIPELINE_BUSY' });
          pipeline = pipelineStore.read(pipelineId);
          if (!novelPipelineMatchesProjectPath(pipeline, owner.projectPath, owner.projectId)) return send(res, 404, { error: '小说流水线不属于当前项目' });
          if (hasSaveRootOverride) {
            pipeline = updateNovelPipelineChapterSaveRoot(pipeline, body.chapterSaveRoot, { defaultChapterDir: chapterDir });
          }
          if (hasRhythmOverride) {
            pipeline = updateNovelPipelineRhythmProfile(pipeline, body.rhythmProfile);
          }
          if (hasAttemptsOverride) {
            pipeline = updateNovelPipelineStageMaxAttempts(pipeline, body.stageMaxAttempts);
          }
          pipelineStore.write(pipeline);
        }
        const retryOutcome = pipeline.executionMode === 'automatic'
          ? startExclusiveAutomaticNovelPipeline(pipeline, { retry: true })
          : await executeExclusivePersistedNovelPipelineStage(pipeline, true);
        return sendPipelineOutcome(res, retryOutcome, { accepted: pipeline.executionMode === 'automatic' });
      }
    }
    if (url.pathname === '/api/obsidian/status' && req.method === 'GET') {
      return send(res, 200, { obsidian: obsidianStatus(readConfig()) });
    }
    if (url.pathname === '/api/obsidian/status' && req.method === 'POST') {
      const body = await readJson(req);
      const current = readConfig();
      const probeConfig = {
        ...current,
        ...(body.vault !== undefined || body.obsidianVault !== undefined
          ? { obsidianVault: String(body.vault ?? body.obsidianVault ?? '').trim() }
          : {}),
        ...(body.obsidianSyncEnabled !== undefined
          ? { obsidianSyncEnabled: body.obsidianSyncEnabled !== false }
          : {})
      };
      return send(res, 200, { obsidian: obsidianStatus(probeConfig) });
    }
    if (url.pathname === '/api/obsidian/ensure' && req.method === 'POST') {
      const body = await readJson(req);
      const current = readConfig();
      const status = obsidianStatus(current);
      const rawTarget = String(body.vault ?? body.obsidianVault ?? status.vault ?? '').trim();
      const ensured = ensureObsidianVault(rawTarget);
      let nextConfig = { ...current, obsidianVault: ensured };
      if (body.saveToConfig === true) {
        nextConfig = writeConfig({
          obsidianVault: ensured,
          ...(body.obsidianSyncEnabled !== undefined ? { obsidianSyncEnabled: body.obsidianSyncEnabled !== false } : {})
        });
      }
      return send(res, 200, {
        obsidian: obsidianStatus(nextConfig),
        ensured,
        ...(body.saveToConfig === true ? { config: publicConfig(nextConfig) } : {})
      });
    }
    if (url.pathname === '/api/obsidian/sync' && req.method === 'POST') {
      const body = await readJson(req);
      const config = readConfig();
      const kind = String(body.kind || 'chapter').trim();
      if (!ALLOWED_OBSIDIAN_SYNC_KINDS.includes(kind)) {
        return send(res, 400, { error: `不支持的同步类型：${kind}（仅允许 ${ALLOWED_OBSIDIAN_SYNC_KINDS.join(' / ')}）` });
      }
      let result;
      if (kind === 'memory') result = syncMemoryToObsidian(config, body);
      else if (kind === 'setting') result = syncSettingToObsidian(config, body);
      else if (kind === 'score') result = syncScoreToObsidian(config, body);
      else result = syncChapterToObsidian(config, body);
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/obsidian/sync-project' && req.method === 'POST') {
      const body = await readJson(req);
      const projectPath = String(body.projectPath || '').trim();
      const projectId = String(body.projectId || '').trim();
      if (!projectPath || !projectId) return send(res, 400, { error: '需要 projectPath 与 projectId' });
      const owner = requireNovelProjectOwner(projectPath, projectId);
      const config = readConfig();
      const result = syncProjectToObsidian(config, owner.projectPath);
      return send(res, 200, { projectPath: owner.projectPath, result });
    }
    if (url.pathname === '/api/config' && req.method === 'GET') return send(res, 200, { config: publicConfig(readConfig()) });
    if (url.pathname === '/api/config' && req.method === 'POST') {
      const incoming = await readJson(req);
      const current = readConfig();
      let nextConfig;
      if (incoming.action === 'upsertProfile') {
        const profile = mergeMaskedProfileSecrets(current, incoming.profile || {});
        nextConfig = upsertModelProfile(current, profile);
      } else if (incoming.action === 'selectProfile') {
        nextConfig = selectModelProfile(current, incoming.profileId || '');
      } else if (incoming.action === 'removeProfile') {
        nextConfig = removeModelProfile(current, incoming.profileId || '');
      } else if (incoming.action === 'reorderProfile') {
        nextConfig = reorderModelProfiles(current, incoming.profileId || '', incoming.direction || 'up');
      } else if (incoming.action === 'updateStageRoutes') {
        nextConfig = updateStageModelRoutes(current, incoming.stageModelRoutes || {});
      } else if (incoming.action === 'updateObsidian') {
        const rawVault = String(incoming.obsidianVault ?? '').trim();
        const obsidianVault = rawVault ? assertValidVaultPath(rawVault) : '';
        const obsidianSyncEnabled = incoming.obsidianSyncEnabled !== false;
        const saved = writeConfig({ obsidianVault, obsidianSyncEnabled });
        return send(res, 200, { config: publicConfig(saved), obsidian: obsidianStatus(saved) });
      } else {
        const next = { ...incoming };
        if (!next.apiKey || String(next.apiKey).includes('*')) delete next.apiKey;
        if (next.obsidianVault !== undefined) {
          const rawVault = String(next.obsidianVault || '').trim();
          next.obsidianVault = rawVault ? assertValidVaultPath(rawVault) : '';
        }
        nextConfig = writeConfig(next);
        return send(res, 200, { config: publicConfig(nextConfig) });
      }
      return send(res, 200, { config: publicConfig(writeFullConfig(nextConfig)) });
    }
    if (url.pathname === '/api/test-api' && req.method === 'POST') {
      const body = await readJson(req);
      const profile = resolveApiTestProfile(readConfig(), body.profile || body || {});
      return send(res, 200, { result: await testOpenAICompatibleConnection(profile) });
    }
    if (url.pathname === '/api/models/discover' && req.method === 'POST') {
      const body = await readJson(req);
      const profile = resolveApiTestProfile(readConfig(), body.profile || body || {});
      return send(res, 200, { models: await discoverOpenAICompatibleModels(profile) });
    }
    if (url.pathname === '/api/score' && req.method === 'POST') {
      const body = await readJson(req);
      return send(res, 200, { score: scoreText(body.text || '', body.genre || 'article', body.targetLength) });
    }
    if (url.pathname === '/api/read-local' && req.method === 'POST') {
      const body = await readJson(req);
      return send(res, 200, { result: readLocalContent(body.path || '', { maxBytes: body.maxBytes, maxFiles: body.maxFiles }) });
    }
    if (url.pathname === '/api/project-memory/clear' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.path || body.projectPath || '', body.projectId || '');
      return send(res, 200, { result: clearProjectMemory(owner.projectPath) });
    }
    if (url.pathname === '/api/project-memory/status' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.path || body.projectPath || '', body.projectId || '');
      const coverage = inspectProjectChapterMemoryCoverage(owner.projectPath, {
        projectId: owner.projectId,
        projectIdentity: owner.projectIdentity
      });
      return send(res, 200, { coverage });
    }
    if (url.pathname === '/api/project-memory/backfill' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.path || body.projectPath || '', body.projectId || '');
      const rawConfig = readConfig();
      const backfillConfig = resolveStageModelConfig(rawConfig, 'backfill');
      const backfillModelOptions = {
        timeoutMs: NOVEL_PIPELINE_MODEL_TIMEOUT_MS,
        maxTokens: NOVEL_PIPELINE_MODEL_MAX_TOKENS,
        stream: true
      };
      const result = await backfillProjectChapterMemories(owner.projectPath, {
        projectId: owner.projectId,
        projectIdentity: owner.projectIdentity,
        chapters: Array.isArray(body.chapters) ? body.chapters : undefined,
        maxChapters: body.maxChapters,
        discoveredSkills: discoverWritingSkills(),
        modelCall: prompt => {
          requireNovelProjectOwner(owner.projectPath, owner.projectId);
          return callConfiguredApis(backfillConfig, prompt, null, backfillModelOptions).then(output => {
            requireNovelProjectOwner(owner.projectPath, owner.projectId);
            return output;
          });
        }
      });
      for (const item of result.backfilled || []) {
        try {
          if (!item.memoryPath) continue;
          const memoryText = fs.readFileSync(item.memoryPath, 'utf8');
          syncMemoryToObsidian(rawConfig, {
            chapterNumber: String(item.chapter),
            projectPath: owner.projectPath,
            content: memoryText,
            savedAt: new Date().toISOString()
          });
        } catch (obsidianError) {
          console.warn('[obsidian-sync] 回填沉淀同步到 vault 失败：', obsidianError?.message || obsidianError);
        }
      }
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/novel-structure/check' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.path || body.projectPath || '', body.projectId || '');
      return send(res, 200, { inspection: inspectConfirmedNovelProjectStructure(owner, body.chapterNumber) });
    }
    if (url.pathname === '/api/novel-structure/save' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.path || body.projectPath || '', body.projectId || '');
      const result = saveNovelProjectStructure(owner.projectPath, body.output, {
        chapterNumber: body.chapterNumber,
        requiredChapterCount: 5,
        requireMasterOutline: true
      });
      return send(res, 200, {
        result,
        inspection: inspectConfirmedNovelProjectStructure(owner, body.chapterNumber)
      });
    }
    if (url.pathname === '/api/novel-structure/confirm' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.path || body.projectPath || '', body.projectId || '');
      return send(res, 200, confirmNovelProjectStructure(owner, body.chapterNumber));
    }
    if (url.pathname === '/api/pick-path' && req.method === 'POST') {
      const body = await readJson(req);
      return send(res, 200, { path: await pickWindowsPath(body.kind === 'file' ? 'file' : 'directory') });
    }
    if (url.pathname === '/api/fs/list' && req.method === 'POST') {
      const body = await readJson(req);
      return send(res, 200, listDirectoryEntries({
        path: body.path || '',
        kind: body.kind === 'file' ? 'file' : 'directory',
        showHidden: body.showHidden === true
      }));
    }
    if (url.pathname === '/api/fs/mkdir' && req.method === 'POST') {
      const body = await readJson(req);
      return send(res, 200, createDirectoryEntry({
        parentPath: body.parentPath || '',
        name: body.name || ''
      }));
    }
    if (url.pathname === '/api/webnovel/preflight' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectRoot || body.path || '', body.projectId || '');
      const result = await runWebnovelPreflight(owner.projectPath, owner);
      assertNovelProjectOwner(owner.projectPath, owner);
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/webnovel/context' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectRoot || body.path || '', body.projectId || '');
      const result = await runWebnovelContext(owner.projectPath, body.chapter || 0, owner);
      assertNovelProjectOwner(owner.projectPath, owner);
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/webnovel/query' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectRoot || body.path || '', body.projectId || '');
      const result = await runWebnovelQuery(owner.projectPath, body.query || '', {
          chapter: body.chapter || 0,
          entity: body.entity || '',
          type: body.type || '',
          projectId: owner.projectId,
          projectIdentity: owner.projectIdentity
        });
      assertNovelProjectOwner(owner.projectPath, owner);
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/webnovel/review' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectRoot || body.path || '', body.projectId || '');
      const result = await runWebnovelReview(owner.projectPath, body.chapter || 0, owner);
      assertNovelProjectOwner(owner.projectPath, owner);
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/webnovel/obsidian-relationship-page' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectRoot || body.path || '', body.projectId || '');
      const result = await buildWebnovelObsidianRelationshipPage(owner.projectPath, {
          chapter: body.chapter || 0,
          query: body.query || '',
          entity: body.entity || '',
          vaultPath: body.vaultPath || '',
          notePath: body.notePath || '',
          exportToVault: body.exportToVault === true,
          projectId: owner.projectId,
          projectIdentity: owner.projectIdentity
        });
      assertNovelProjectOwner(owner.projectPath, owner);
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/webnovel/obsidian-relationship-overview' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectRoot || body.path || '', body.projectId || '');
      const result = await buildWebnovelObsidianRelationshipOverview(owner.projectPath, {
          chapter: body.chapter || 0,
          entity: body.entity || '',
          vaultPath: body.vaultPath || '',
          notePath: body.notePath || '',
          exportToVault: body.exportToVault === true,
          projectId: owner.projectId,
          projectIdentity: owner.projectIdentity
        });
      assertNovelProjectOwner(owner.projectPath, owner);
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/project/export-book' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectPath || body.projectRoot || '', body.projectId || '');
      const result = exportProjectBook(owner.projectPath, {
        projectId: owner.projectId,
        projectIdentity: owner.projectIdentity,
        chapterDir,
        format: body.format || 'txt',
        fromChapter: body.fromChapter || 0,
        toChapter: body.toChapter || 0,
        title: body.title || '',
        author: body.author || '',
        preview: body.preview === true,
        saveToProject: body.saveToProject === true
      });
      assertNovelProjectOwner(owner.projectPath, owner);
      if (body.preview === true || body.responseMode === 'json') {
        const { buffer, ...metadata } = result;
        return send(res, 200, { result: metadata });
      }
      const asciiFallback = `novel-export.${result.ext}`;
      const encodedName = encodeURIComponent(result.filename);
      const headers = {
        ...studioSecurityHeaders(req),
        'Content-Type': result.mime,
        'Content-Length': String(result.buffer.length),
        'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`,
        'X-Export-Filename': encodedName,
        'X-Export-Chapters': String(result.chapterCount),
        'X-Export-Chars': String(result.totalChars)
      };
      if (result.savedRelativePath) {
        headers['X-Export-Saved-Path'] = encodeURIComponent(result.savedRelativePath);
      }
      res.writeHead(200, headers);
      return res.end(result.buffer);
    }
    if (url.pathname === '/api/webnovel/relationship-graph' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectRoot || body.path || '', body.projectId || '');
      const result = await buildWebnovelRelationshipGraphData(owner.projectPath, {
        chapter: body.chapter || 0,
        entity: body.entity || '',
        projectId: owner.projectId,
        projectIdentity: owner.projectIdentity
      });
      assertNovelProjectOwner(owner.projectPath, owner);
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/history' && req.method === 'GET') {
      const projectPath = String(url.searchParams.get('projectPath') || '').trim();
      const projectId = String(url.searchParams.get('projectId') || '').trim();
      const owner = projectPath || projectId ? requireNovelProjectOwner(projectPath, projectId) : null;
      return send(res, 200, { tasks: listHistoryTasks(historyDir, 50, {
        projectPath: owner?.projectPath || '',
        projectId: owner?.projectId || ''
      }) });
    }
    if (url.pathname === '/api/novel-workflows' && req.method === 'GET') {
      const projectPath = String(url.searchParams.get('projectPath') || '').trim();
      const projectId = String(url.searchParams.get('projectId') || '').trim();
      const owner = requireNovelProjectOwner(projectPath, projectId);
      return send(res, 200, {
        workflows: Object.fromEntries(['long-novel-writer', 'long-novel-generator'].map(workflowKey => [
          workflowKey,
          readLegacyWorkflowArtifacts(owner.projectPath, workflowKey, owner)
        ]))
      });
    }
    if (url.pathname === '/api/novel-workflows' && req.method === 'POST') {
      const body = await readJson(req);
      const projectPath = String(body.projectPath || '').trim();
      const projectId = String(body.projectId || '').trim();
      const workflowKey = String(body.workflowKey || '').trim();
      const stageKey = String(body.stageKey || '').trim();
      const owner = requireNovelProjectOwner(projectPath, projectId);
      if (body.artifacts !== undefined) {
        throw projectSourceReferenceError('旧引擎产物正文不能由客户端直接提交');
      }
      const artifact = resolveLegacyWorkflowArtifactRecord(
        body.projectSourceReference,
        owner,
        workflowKey,
        stageKey
      );
      return send(res, 200, {
        result: persistLegacyWorkflowArtifacts(owner.projectPath, workflowKey, { [stageKey]: artifact }, owner),
        projectSourceReference: { version: 1, kind: 'legacy-artifacts', workflowKey }
      });
    }
    if (url.pathname === '/api/chapters' && req.method === 'GET') {
      const projectPath = String(url.searchParams.get('projectPath') || '').trim();
      const projectId = String(url.searchParams.get('projectId') || '').trim();
      const owner = requireNovelProjectOwner(projectPath, projectId);
      const saveRootDir = String(url.searchParams.get('saveRootDir') || url.searchParams.get('rootPath') || '').trim();
      return send(res, 200, { chapters: listChapterDrafts(chapterDir, 100, {
        projectPath: owner.projectPath,
        projectId: owner.projectId,
        saveRootDir
      }) });
    }
    if (url.pathname === '/api/chapters' && req.method === 'POST') {
      const body = await readJson(req);
      const hasNovelProjectScope = String(body.genre || '').trim().toLowerCase() === 'novel'
        || Boolean(String(body.projectPath || body.projectId || body.sourceProjectId || body.sourcePipelineId || '').trim());
      let owner = null;
      if (hasNovelProjectScope) {
        owner = requireNovelProjectOwner(body.projectPath || '', body.projectId || '');
        const sourceProjectId = String(body.sourceProjectId || '').trim().toLowerCase();
        if (!sourceProjectId || sourceProjectId !== owner.projectId) {
          return send(res, 409, { error: '章节输出不属于当前项目，已拒绝保存' });
        }
        body.projectPath = owner.projectPath;
        body.projectId = owner.projectId;
      }
      const sourcePipelineId = String(body.sourcePipelineId || '').trim();
      let serverPublicationAssessment = null;
      let sourcePipeline = null;
      if (sourcePipelineId) {
        if (!owner) throw projectSourceReferenceError('章节流水线来源缺少当前项目身份', 409);
        sourcePipeline = pipelineStore.read(sourcePipelineId);
        if (!novelPipelineMatchesProjectPath(sourcePipeline, owner.projectPath, owner.projectId)) {
          throw projectSourceReferenceError('章节流水线来源不属于当前项目', 409);
        }
        if (!hasCurrentNovelPipelineStageArtifactProvenance(sourcePipeline, 'revision')) {
          throw projectSourceReferenceError('章节流水线返修来源已过期', 409);
        }
        if (String(sourcePipeline.stages?.revision?.output || '').trim() !== String(body.content || '').trim()) {
          throw projectSourceReferenceError('待保存正文与流水线最终返修稿不一致', 409);
        }
        serverPublicationAssessment = sourcePipeline.stages?.revision?.publicationAssessment
          || unassessedNovelPublicationAssessment();
      }
      const {
        publicationAssessment: _clientPublicationAssessment,
        publicationStatus: _clientPublicationStatus,
        sourcePipelineId: _sourcePipelineId,
        ...chapterBody
      } = body;
      const chapter = saveChapterDraft(chapterDir, {
        ...chapterBody,
        ...(serverPublicationAssessment ? { publicationAssessment: serverPublicationAssessment } : {}),
        requireProjectOwner: true
      });
      if (sourcePipeline) {
        const saved = {
          ...chapter,
          saveRootDir: chapterBody.saveRootDir || chapterBody.chapterSaveRoot || chapterBody.saveDir || chapterDir
        };
        const revision = sourcePipeline.stages.revision;
        revision.chapterSaves = [...new Map([
          ...(revision.chapterSaves || []), revision.chapterSave, saved
        ].filter(copy => copy?.metaPath).map(copy => [copy.metaPath, copy])).values()];
        revision.chapterSave = saved;
        pipelineStore.write(sourcePipeline);
      }
      try {
        const obsidianResult = syncChapterToObsidian(readConfig(), {
          title: chapter.title,
          chapterNumber: chapter.chapterNumber,
          genre: chapter.genre,
          content: String(chapterBody.content || ''),
          savedAt: chapter.savedAt,
          projectPath: chapter.projectPath
        });
        if (obsidianResult.synced) chapter.obsidianSync = obsidianResult;
      } catch (obsidianError) {
        console.warn('[obsidian-sync] 章节同步到 vault 失败：', obsidianError?.message || obsidianError);
      }
      try {
        if (chapter.score && typeof chapter.score === 'object') {
          const scoreResult = syncScoreToObsidian(readConfig(), {
            chapterNumber: chapter.chapterNumber,
            projectPath: chapter.projectPath,
            total: chapter.score.total ?? chapter.score.score ?? chapter.score.overall ?? '',
            content: '```json\n' + JSON.stringify(chapter.score, null, 2) + '\n```',
            savedAt: chapter.savedAt
          });
          if (scoreResult.synced) chapter.obsidianScoreSync = scoreResult;
        }
      } catch (scoreError) {
        console.warn('[obsidian-sync] 评分同步到 vault 失败：', scoreError?.message || scoreError);
      }
      return send(res, 200, { chapter });
    }
    if (url.pathname === '/api/chapter-polish-input' && req.method === 'POST') {
      const body = await readJson(req);
      const { buildChapterAutoPolishInput } = await import('./lib.mjs');
      return send(res, 200, { input: buildChapterAutoPolishInput(body.input || {}, body.output || '', body.score || {}) });
    }
    if (url.pathname === '/api/existing-chapter-optimization-input' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectPath || '', body.projectId || '');
      const chapterNumber = Number.parseInt(body.chapterNumber || body.fromChapter, 10);
      if (!Number.isFinite(chapterNumber) || chapterNumber < 1) {
        return send(res, 400, { error: '优化现有章节前必须提供有效章节号' });
      }
      const range = readExistingChapterRange(body.rootPath || '', {
        fromChapter: chapterNumber,
        toChapter: chapterNumber,
        projectPath: owner.projectPath,
        projectId: owner.projectId
      });
      const requestedFilePath = path.resolve(String(body.filePath || '')).toLowerCase();
      const chapterFile = range.files.find(file => path.resolve(file.filePath).toLowerCase() === requestedFilePath);
      if (!chapterFile) return send(res, 409, { error: '待优化章节不属于当前项目章节目录' });
      const input = buildExistingChapterOptimizationInput({
        ...body,
        projectPath: owner.projectPath,
        projectId: owner.projectId,
        fromChapter: chapterNumber,
        toChapter: chapterNumber,
        sourceText: '',
        chapterContent: chapterFile.content
      });
      input.projectSourceReference = {
        version: 1,
        kind: 'existing-chapter',
        rootPath: range.root,
        filePath: chapterFile.filePath,
        chapterNumber,
        revision: chapterFile.revision
      };
      return send(res, 200, { input });
    }
    if (url.pathname === '/api/chapters/read-range' && req.method === 'POST') {
      const body = await readJson(req);
      const projectPath = String(body.projectPath || '').trim();
      const owner = requireNovelProjectOwner(projectPath, body.projectId || '');
      return send(res, 200, readExistingChapterRange(body.rootPath || body.saveRootDir || '', {
        ...body,
        projectPath: owner.projectPath,
        projectId: owner.projectId
      }));
    }
    if (url.pathname === '/api/chapters/versions' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectPath || '', body.projectId || '');
      const data = listProjectChapterVersions(chapterDir, {
        projectPath: owner.projectPath,
        projectId: owner.projectId,
        saveRootDir: String(body.saveRootDir || body.rootPath || owner.projectPath || '').trim()
      });
      return send(res, 200, data);
    }
    if (url.pathname === '/api/chapters/versions/restore' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectPath || '', body.projectId || '');
      const result = restoreProjectChapterVersion(chapterDir, {
        projectPath: owner.projectPath,
        projectId: owner.projectId,
        saveRootDir: String(body.saveRootDir || body.rootPath || owner.projectPath || '').trim(),
        filePath: String(body.filePath || '').trim()
      });
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/chapters/versions/prune' && req.method === 'POST') {
      const body = await readJson(req);
      const owner = requireNovelProjectOwner(body.projectPath || '', body.projectId || '');
      const result = pruneSupersededChapterVersions(chapterDir, {
        projectPath: owner.projectPath,
        projectId: owner.projectId,
        saveRootDir: String(body.saveRootDir || body.rootPath || owner.projectPath || '').trim(),
        chapterNumber: body.chapterNumber
      });
      return send(res, 200, { result });
    }
    if (url.pathname === '/api/chapters/write-file' && req.method === 'POST') {
      const body = await readJson(req);
      const projectPath = String(body.projectPath || '').trim();
      const rootPath = String(body.rootPath || body.saveRootDir || '').trim();
      const owner = requireNovelProjectOwner(projectPath, body.projectId || '');
      const sourceProjectId = String(body.sourceProjectId || '').trim().toLowerCase();
      if (!rootPath) return send(res, 400, { error: '覆盖章节前必须提供章节根目录' });
      if (!sourceProjectId || sourceProjectId !== owner.projectId) {
        return send(res, 409, { error: '章节覆盖内容来源不属于当前项目，已拒绝写入' });
      }
      const expectedRevision = body.expectedRevision;
      if (typeof expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(expectedRevision)) {
        return send(res, 400, { error: '缺少有效的正文版本，请重新读取章节后再优化。' });
      }
      const expectedChapterNumber = body.chapterNumber;
      if (!Number.isSafeInteger(expectedChapterNumber) || expectedChapterNumber < 1) {
        return send(res, 400, { error: '缺少有效的章节号，请重新读取章节后再优化。' });
      }
      return send(res, 200, {
        file: overwriteExistingChapterFile(body.filePath || '', body.content || '', {
          projectPath: owner.projectPath,
          projectId: owner.projectId,
          sourceProjectId,
          rootPath,
          expectedRevision,
          expectedChapterNumber
        })
      });
    }
    if (url.pathname.startsWith('/api/history/') && req.method === 'GET') {
      const id = decodeURIComponent(url.pathname.split('/').pop() || '');
      const projectPath = String(url.searchParams.get('projectPath') || '').trim();
      const projectId = String(url.searchParams.get('projectId') || '').trim();
      const owner = projectPath || projectId ? requireNovelProjectOwner(projectPath, projectId) : null;
      const task = assertHistoryProjectScope(
        readHistoryTask(historyDir, id),
        owner?.projectPath || '',
        owner?.projectId || ''
      );
      return send(res, 200, { task });
    }
    if (url.pathname.startsWith('/api/history/') && url.pathname.endsWith('/continue') && req.method === 'POST') {
      const parts = url.pathname.split('/');
      const id = decodeURIComponent(parts[3] || '');
      const body = await readJson(req);
      const requestedProjectPath = body.projectPath || url.searchParams.get('projectPath') || '';
      const requestedProjectId = body.projectId || url.searchParams.get('projectId') || '';
      const owner = requestedProjectPath || requestedProjectId
        ? requireNovelProjectOwner(requestedProjectPath, requestedProjectId)
        : null;
      const task = assertHistoryProjectScope(
        readHistoryTask(historyDir, id),
        owner?.projectPath || '',
        owner?.projectId || ''
      );
      const input = buildContinuationInput(task, body.instruction || '', body.taskType || 'polish');
      if (owner) {
        delete input.sourceText;
        input.projectSourceReference = { version: 1, kind: 'history-output', id };
      }
      return send(res, 200, { input });
    }
    if (url.pathname === '/api/run' && req.method === 'POST') {
      const body = await readJson(req);
      const runGenre = String(body.genre || '').trim().toLowerCase();
      const novelAction = String(body.novelAction || '').trim();
      const projectPath = String(body.projectPath || '').trim();
      const projectId = String(body.projectId || '').trim();
      const isNovelRun = runGenre === 'novel'
        || Boolean(novelAction)
        || Boolean(projectPath)
        || Boolean(projectId);
      const legacyWorkflowMatch = novelAction.match(/^workflow:(long-novel-writer|long-novel-generator):[^:]+$/);
      const isGenerateStructure = novelAction === 'generateNovelStructure';
      const isScoreReview = novelAction === 'scoreReview';
      const requiredActionSkills = requiredNovelRunSkills(novelAction, body.taskType, isNovelRun);
      const modelRequestOptions = isGenerateStructure
        ? { maxTokens: 16000, timeoutMs: 300000 }
        : {};
      if (isNovelRun && !projectPath) {
        return send(res, 400, { error: '运行小说任务前必须先读取项目目录' });
      }
      const runOwner = isNovelRun
        ? requireNovelProjectOwner(projectPath, projectId)
        : null;
      if (runOwner) rejectClientAuthoredProjectSource(body);
      const actionContract = validateNovelRunAction({
        genre: runGenre,
        taskType: body.taskType,
        novelAction
      });
      if (isNovelRun && !actionContract.valid) {
        return send(res, 400, { error: actionContract.error });
      }
      const config = readConfig();
      const discoveredSkills = discoverWritingSkills(os.homedir(), { projectRoot: __dirname });

      // generateNovelStructure: server enforces long-novel-master-outline — the
      // client skill selection is ignored and the skill is hard-required.
      let uniqueSelectedSkills;
      if (isGenerateStructure) {
        const STRUCTURE_REQUIRED_SKILLS = ['long-novel-master-outline', 'long-novel-architect'];
        const structureBundle = resolveRunSkillInstructions(
          STRUCTURE_REQUIRED_SKILLS,
          discoveredSkills,
          {}
        );
        if (structureBundle.missing.length) {
          return send(res, 409, {
            error: `缺少结构生成所需技能：${structureBundle.missing.join('、')}，已拒绝在缺少总纲技能的情况下生成创作结构`
          });
        }
        uniqueSelectedSkills = STRUCTURE_REQUIRED_SKILLS;
      } else if (legacyWorkflowMatch) {
        uniqueSelectedSkills = [legacyWorkflowMatch[1]];
      } else if (requiredActionSkills.length) {
        uniqueSelectedSkills = [...requiredActionSkills];
      } else {
        uniqueSelectedSkills = [...new Set((body.selectedSkills || []).filter(Boolean))];
      }

      const isChapterProse = isNovelProseRequest({ genre: runGenre, taskType: body.taskType, novelAction });

      // Server-side structure gate: all prose-generating novel requests must have
      // confirmed project structure regardless of client-side gate state.
      let authorityStructureContext = '';
      let authorityTargetLength = '';
      if (runOwner) {
        const chapterNumber = body.chapterNumber || 1;
        const inspection = inspectConfirmedNovelProjectStructure(runOwner, chapterNumber);
        const structureGateFailure = isChapterProse ? novelStructureGateFailure(inspection) : null;
        if (structureGateFailure) {
          return send(res, 409, {
            error: structureGateFailure.message,
            structureGate: { code: structureGateFailure.code, inspection }
          });
        }
        // Use the freshly-read structure context as the authoritative source.
        authorityStructureContext = inspection.context;
        if (isChapterProse) authorityTargetLength = confirmedStructureTargetLength(inspection, body.targetLength);
      }
      const boundSourceContext = runOwner
        ? resolveProjectSourceReference(body.projectSourceReference, runOwner)
        : '';
      if (isScoreReview && !String(boundSourceContext || '').trim()) {
        return send(res, 409, { error: '自动打分必须引用当前项目中已生成或已读取的章节正文' });
      }

      const skillBundle = resolveRunSkillInstructions(
        uniqueSelectedSkills,
        discoveredSkills,
        {
          isChapterProse,
          chapterSkills: CHAPTER_PROSE_SKILLS,
          requiredSkills: requiredActionSkills
        }
      );
      if (skillBundle.requiredMissing.length) {
        return send(res, 409, {
          error: `缺少当前小说动作所需的写作技能：${skillBundle.requiredMissing.join('、')}，已拒绝在技能链不完整时执行任务`
        });
      }
      if (legacyWorkflowMatch && skillBundle.missing.length) {
        return send(res, 409, { error: `缺少当前引擎所需的写作技能：${skillBundle.missing.join('、')}，已拒绝在无技能协议下执行该阶段` });
      }
      const skillWarning = skillBundle.missing.length
        ? `以下选中技能未找到，已在缺少其指令的情况下执行：${skillBundle.missing.join('、')}`
        : '';
      const runInput = {
        ...body,
        ...(authorityTargetLength ? { targetLength: authorityTargetLength } : {}),
        ...(runOwner ? {
          projectPath: runOwner.projectPath,
          projectId: runOwner.projectId,
          projectIdentity: runOwner.projectIdentity
        } : {}),
        ...(runOwner ? {
          sourceText: composeProjectSourceText(authorityStructureContext, boundSourceContext)
        } : {}),
        selectedSkills: skillBundle.names
      };
      const promptInput = { ...runInput, skillInstructions: skillBundle.instructions };
      const prompt = isScoreReview
        ? buildReviewPrompt({ input: promptInput, output: boundSourceContext })
        : buildPrompt(promptInput);
      const modelCall = async (textPrompt) => {
        if (runOwner) requireNovelProjectOwner(runOwner.projectPath, runOwner.projectId);
        const result = await callConfiguredApis(config, textPrompt, null, modelRequestOptions);
        if (runOwner) requireNovelProjectOwner(runOwner.projectPath, runOwner.projectId);
        return result;
      };
      let structured = { output: '', review: null, raw: '' };
      let reviewPrompt = '';
      let reviewRawOutput = '';
      let output;
      if (isScoreReview) {
        reviewPrompt = prompt;
        reviewRawOutput = await modelCall(reviewPrompt);
        structured = extractStructuredReviewFromOutput(reviewRawOutput);
        output = String(boundSourceContext).trim();
      } else {
        output = await modelCall(prompt);
      }
      let continuationAttempts = 0;
      let lengthWarning = '';
      if (isChapterProse) {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const targetStatus = novelTargetStatus(output, runInput.targetLength);
          if (!targetStatus.needsContinuation) break;
          const continuationPrompt = buildNovelContinuationPrompt({
            input: promptInput,
            output,
            targetLength: runInput.targetLength
          });
          let continuation = '';
          try {
            continuation = await modelCall(continuationPrompt);
          } catch (error) {
            lengthWarning = error.message;
            break;
          }
          if (!String(continuation || '').trim()) break;
          const previousLength = targetStatus.characters;
          output = mergeNovelContinuation(output, continuation);
          continuationAttempts = attempt + 1;
          if (novelTargetStatus(output, runInput.targetLength).characters <= previousLength) break;
        }
      }
      const lengthControl = isChapterProse
        ? { ...novelTargetStatus(output, runInput.targetLength), continuationAttempts, warning: lengthWarning }
        : null;
      if (!isScoreReview && body.autoReview !== false) {
        reviewPrompt = buildReviewPrompt({ input: runInput, output });
        reviewRawOutput = await modelCall(reviewPrompt);
        structured = extractStructuredReviewFromOutput(reviewRawOutput);
      }
      const score = scoreText(output, runInput.genre || 'article', runInput.targetLength);
      if (runOwner) requireNovelProjectOwner(runOwner.projectPath, runOwner.projectId);
      const history = saveHistoryTask(historyDir, {
        input: runInput,
        output,
        rawOutput: output,
        review: structured.review,
        reviewRawOutput,
        score,
        prompt,
        reviewPrompt
      });
      return send(res, 200, {
        output,
        rawOutput: output,
        review: structured.review,
        reviewRawOutput,
        score,
        prompt,
        reviewPrompt,
        lengthControl,
        history,
        skillWarning,
        ...(runOwner ? {
          projectSourceReference: { version: 1, kind: 'history-output', id: history.id }
        } : {})
      });
    }
    return serveStatic(req, res);
  } catch (err) {
    send(res, err.statusCode || 500, { error: err.message || String(err) });
  }
});

server.listen(port, host, () => {
  console.log(`Hermes Writing Studio running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
});
