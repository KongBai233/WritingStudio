import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildNovelPipelineStagePrompt, createNovelPipeline, startNovelPipelineStage, executeNovelPipelineStage,
  persistNovelPipelineStageOutput, completeNovelPipelineStage, failNovelPipelineStage, retryNovelPipelineStage,
  hasCurrentNovelPipelineStageArtifactProvenance, novelPipelineInputFingerprint, NovelPipelineStore } from './novel-pipeline.mjs';
import { assertSafeContainedPath } from './lib.mjs';
import { runAutomaticNovelPipeline } from './novel-pipeline-runner.mjs';
import { classifyBenchmarkFailure } from './novel-writing-benchmark.mjs';

const stages = ['init', 'architecture', 'outline', 'draft', 'review', 'revision', 'settle'];
const artifactLabels = { init: '立项', architecture: '架构', outline: '章纲', review: '审查', settle: '沉淀' };

export function readSequentialNovelCheckpoint(destination) {
  const directory = path.resolve(destination);
  const reportPath = path.join(directory, 'report.json');
  assertSafeContainedPath(directory, reportPath, '续验记录');
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  if (!['failed', 'budget_exhausted'].includes(report.status)) throw new Error(`不能续验运行中、阻断或已完成的记录：${report.status}`);
  if (!Array.isArray(report.chapterTasks) || !report.chapterTasks.length || report.chapterTasks.length > 3
    || !Array.isArray(report.chapters) || !Array.isArray(report.calls) || !Array.isArray(report.stages)) throw new Error('续验记录不完整');
  const projectPath = path.join(directory, 'project');
  const saved = [];
  let unfinished = false;
  for (let index = 0; index < report.chapterTasks.length; index++) {
    const id = `pipeline-sequential-chapter-${index + 1}`;
    const file = path.join(directory, 'pipelines', `${id}.json`);
    assertSafeContainedPath(directory, file, '续验流水线');
    if (!fs.existsSync(file)) {
      if (report.chapters[index]) throw new Error('续验记录缺失');
      unfinished = true;
      continue;
    }
    const pipeline = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (unfinished || JSON.stringify(pipeline) !== JSON.stringify(report.chapters[index])
      || pipeline.id !== id || path.resolve(pipeline.projectPath) !== projectPath
      || path.resolve(pipeline.inputSnapshot.projectPath) !== projectPath
      || Number(pipeline.chapterNumber) !== index + 1 || pipeline.executionMode !== 'automatic'
      || pipeline.inputSnapshot.sourceText !== report.sourceText
      || pipeline.inputSnapshot.brief !== report.chapterTasks[index].brief
      || Number(pipeline.targetLength) !== report.targetLength
      || pipeline.inputFingerprint !== novelPipelineInputFingerprint(pipeline.inputSnapshot)
      || !['completed', 'failed'].includes(pipeline.status)) throw new Error('续验记录或来源不一致');
    const end = pipeline.status === 'completed' ? stages.length : stages.indexOf(pipeline.currentStage);
    if (end < 0 || (pipeline.status === 'failed' && (pipeline.nextStage !== pipeline.currentStage || pipeline.stages[pipeline.currentStage]?.status !== 'failed'))) throw new Error('续验失败阶段不一致');
    for (const stage of stages.slice(0, end)) {
      const state = pipeline.stages[stage];
      if (state?.status !== 'completed' || !state.output || !hasCurrentNovelPipelineStageArtifactProvenance(pipeline, stage)) throw new Error('续验产物来源无效');
      const artifact = stage === 'settle' ? state.settlement : stage === 'revision' ? state.chapterSave : state.artifactPersistence;
      if (stage !== 'draft') {
        if (!artifact?.filePath || (stage !== 'revision' && !artifact.written)) throw new Error('续验产物未保存');
        assertSafeContainedPath(projectPath, artifact.filePath, '续验产物');
        const text = fs.readFileSync(artifact.filePath, 'utf8').replace(/\r\n/g, '\n').trim();
        const lines = text.split('\n');
        if (stage !== 'revision' && (lines[0] !== `# 第${String(index + 1).padStart(3, '0')}章${artifactLabels[stage]}`
          || lines[1] !== '' || lines[2] !== `- 流水线：${id}` || lines[4] !== ''
          || !/^- 生成时间：\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(lines[3]))) throw new Error('续验产物头部已变化');
        const content = stage === 'revision' ? text : lines.slice(5).join('\n');
        if (content !== state.output.replace(/\r\n/g, '\n').trim()) throw new Error('续验产物内容已变化');
      }
    }
    // Partial persistence must not be mistaken for a retryable empty stage.
    if (pipeline.status === 'failed' && pipeline.currentStage === 'settle') {
      const memory = path.join(projectPath, '.writing-studio', 'memory', `第${String(index + 1).padStart(3, '0')}章-沉淀-${id}.md`);
      if (fs.existsSync(memory)) throw new Error('失败阶段已有沉淀，请先核对记录');
    }
    saved.push(pipeline);
    unfinished = pipeline.status !== 'completed';
  }
  if (saved.length !== report.chapters.length || !unfinished) throw new Error('续验记录没有可恢复阶段');
  return { report, pipelines: saved };
}

export async function runSequentialNovelCheck(options = {}) {
  const { destination, resume = false } = options;
  if (typeof destination !== 'string' || !destination.trim()) throw new Error('必须指定输出目录');
  const directory = path.resolve(destination);
  if (!resume && fs.existsSync(directory)) throw new Error('输出目录已存在，禁止覆盖');
  if (!resume) fs.mkdirSync(directory);
  const lock = path.join(directory, '.sequential-check.lock');
  assertSafeContainedPath(directory, lock, '续验锁');
  const fd = fs.openSync(lock, 'wx');
  try {
    return await executeSequentialNovelCheck(options);
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

async function executeSequentialNovelCheck(options) {
  let { destination, resume = false, chapters, sourceText = '', targetLength = 800,
  discoveredSkills = [], modelCall, model = 'injected', temperature = null, maxCalls = 48, budgetMs = 3600000,
  onProgress = () => {} } = options;
  const checkpoint = resume ? readSequentialNovelCheckpoint(destination) : null;
  if (checkpoint) {
    const prior = checkpoint.report;
    if (model !== prior.model || temperature !== (prior.calls[0]?.parameters.temperature ?? null)) throw new Error('续验模型或温度与原记录不一致');
    if ((Object.hasOwn(options, 'chapters') && JSON.stringify(chapters) !== JSON.stringify(prior.chapterTasks))
      || (Object.hasOwn(options, 'sourceText') && sourceText !== prior.sourceText)
      || (Object.hasOwn(options, 'targetLength') && targetLength !== prior.targetLength)) throw new Error('续验任务或设定不能改变');
    chapters = prior.chapterTasks;
    sourceText = prior.sourceText;
    targetLength = prior.targetLength;
  }
  if (!Array.isArray(chapters) || !chapters.length || chapters.length > 3 || typeof modelCall !== 'function') throw new Error('需要1—3章任务和模型调用器');
  if (!Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > 48 || !Number.isFinite(budgetMs) || budgetMs <= 0 || budgetMs > 3600000) throw new Error('请求预算无效');
  if (typeof destination !== 'string' || !destination.trim()) throw new Error('必须指定新输出目录');
  const directory = path.resolve(destination);
  const projectPath = path.join(directory, 'project');
  if (!resume) fs.mkdirSync(projectPath);
  const store = new NovelPipelineStore(path.join(directory, 'pipelines'));
  const report = checkpoint?.report || { version: 1, startedAt: new Date().toISOString(), status: 'running', model, plannedChapters: chapters.length,
    targetLength, sourceText, chapterTasks: chapters, limits: { maxCalls, budgetMs }, failover: false,
    tokens: null, cost: null, calls: [], stages: [], chapters: [] };
  const previousDuration = report.durationMs || 0;
  const initialCalls = report.calls.length;
  let previousReport = null;
  if (resume) {
    const archive = path.join(directory, 'attempts', crypto.randomUUID());
    assertSafeContainedPath(directory, archive, '续验历史');
    fs.mkdirSync(archive, { recursive: true });
    previousReport = path.join(archive, 'report.json');
    fs.copyFileSync(path.join(directory, 'report.json'), previousReport, fs.constants.COPYFILE_EXCL);
    for (const pipeline of checkpoint.pipelines) fs.copyFileSync(store.filePath(pipeline.id), path.join(archive, `${pipeline.id}.json`), fs.constants.COPYFILE_EXCL);
    report.attempts ||= [{ startedAt: report.startedAt, finishedAt: report.finishedAt, status: report.status,
      calls: initialCalls, durationMs: previousDuration, limits: report.limits }];
  }
  report.attempts ||= [];
  const attempt = { startedAt: new Date().toISOString(), status: 'running', callOffset: initialCalls,
    limits: { maxCalls, budgetMs }, previousReport };
  report.attempts.push(attempt);
  report.status = 'running';
  const started = performance.now();
  let budgetHit = false;
  const save = () => fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
  save();
  for (let index = 0; index < chapters.length; index++) {
    const chapter = index + 1;
    if (report.chapters[index]?.status === 'completed') continue;
    if (budgetHit || performance.now() - started >= budgetMs || report.calls.length - initialCalls >= maxCalls) { report.status = 'budget_exhausted'; break; }
    const created = checkpoint?.pipelines[index] || createNovelPipeline({ projectPath, title: '旧站寄存单', chapterNumber: chapter, targetLength, sourceText,
      brief: chapters[index].brief, executionMode: 'automatic', autoSaveChapter: true, rhythmProfile: 'connected', stageMaxAttempts: 1 }, { id: `pipeline-sequential-chapter-${chapter}` });
    store.write(created);
    const outcome = await runAutomaticNovelPipeline(created, { store, stageMaxAttempts: 1, retry: created.status === 'failed', executeStage: async (pipeline, { retry }) => {
      const running = retry ? retryNovelPipelineStage(pipeline) : startNovelPipelineStage(pipeline);
      store.write(running);
      const stage = running.currentStage;
      onProgress({ event: 'stage_started', chapter, stage, calls: report.calls.length });
      try {
        const built = buildNovelPipelineStagePrompt(running, { discoveredSkills });
        report.stages.push({ chapter, stage, memoryContext: built.memoryContext });
        save();
        const result = await executeNovelPipelineStage(running, { discoveredSkills, readerReview: true, modelCall: async prompt => {
          const remainingMs = budgetMs - (performance.now() - started);
          if (remainingMs <= 0 || report.calls.length - initialCalls >= maxCalls) { budgetHit = true; throw new Error('实验预算已用完'); }
          const kind = prompt.startsWith('# 正文盲读') ? 'reader' : prompt.startsWith('你是独立') ? 'semantic' : stage;
          const call = { number: report.calls.length + 1, chapter, stage, kind, status: 'started',
            startedAt: new Date().toISOString(),
            prompt, promptHash: crypto.createHash('sha256').update(prompt).digest('hex'),
            parameters: { stream: true, maxTokens: 16000, timeoutMs: Math.min(600000, Math.floor(remainingMs)), temperature }, output: '', failure: null };
          report.calls.push(call);
          save();
          const callStarted = performance.now();
          try {
            call.output = String(await modelCall(prompt, { ...call.parameters, onTelemetry: telemetry => {
              const numericFields = ['headersMs', 'firstByteMs', 'firstTextMs', 'totalMs', 'receivedBytes', 'textCharacters'];
              call.telemetry = {
                transport: ['sse', 'json'].includes(telemetry?.transport) ? telemetry.transport : null,
                completed: telemetry?.completed === true,
                ...Object.fromEntries(numericFields.map(key => [key, Number.isFinite(telemetry?.[key]) && telemetry[key] >= 0 ? telemetry[key] : null]))
              };
              save();
            } }));
            call.status = 'generated';
            return call.output;
          } catch (error) {
            call.status = 'failed';
            call.failure = classifyBenchmarkFailure(error);
            throw new Error(`模型请求失败：${call.failure.category}`);
          } finally {
            call.durationMs = Math.round(performance.now() - callStarted);
            call.finishedAt = new Date().toISOString();
            save();
            onProgress({ event: 'call_finished', chapter, stage, kind, number: call.number, status: call.status, durationMs: call.durationMs, failure: call.failure });
          }
        } });
        if (budgetHit || performance.now() - started >= budgetMs) { budgetHit = true; throw new Error('实验预算已用完'); }
        const persisted = persistNovelPipelineStageOutput(running, stage, result);
        if (stage === 'settle' && !persisted.settlement?.written) throw new Error('沉淀未成功写入');
        const completed = completeNovelPipelineStage(running, stage, persisted);
        store.write(completed);
        onProgress({ event: 'stage_finished', chapter, stage, status: completed.status });
        return { pipeline: completed, error: null };
      } catch {
        budgetHit ||= performance.now() - started >= budgetMs;
        const failed = failNovelPipelineStage(running, stage, new Error(budgetHit ? '实验预算已用完' : '阶段执行、校验或持久化失败；查看本章请求记录'));
        store.write(failed);
        return { pipeline: failed, error: 'stage_failed' };
      }
    } });
    report.chapters[index] = outcome.pipeline;
    save();
    if (outcome.pipeline.status !== 'completed') { report.status = budgetHit ? 'budget_exhausted' : outcome.pipeline.status; break; }
  }
  if (report.status === 'running') report.status = 'completed';
  attempt.durationMs = Math.round(performance.now() - started);
  attempt.calls = report.calls.length - initialCalls;
  attempt.status = report.status;
  attempt.finishedAt = new Date().toISOString();
  report.durationMs = previousDuration + attempt.durationMs;
  report.finishedAt = new Date().toISOString();
  save();
  return report;
}
