import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { ensureNovelProjectOwner } from '../lib.mjs';
import {
  NovelPipelineStore,
  adoptNovelPipelineRevision,
  applyNovelPipelineRevisionReverification,
  completeNovelPipelineStage,
  createNovelPipeline,
  nextExecutableStage,
  persistNovelPipelineStageOutput,
  startNovelPipelineStage,
  updateNovelPipelineRevisionOutput
} from '../novel-pipeline.mjs';
import { runAutomaticNovelPipeline } from '../novel-pipeline-runner.mjs';

function buildBlockedRevisionPipeline(projectDir, options = {}) {
  const owner = ensureNovelProjectOwner(projectDir);
  let pipeline = createNovelPipeline({
    title: '人工接管测试',
    chapterNumber: '5',
    targetLength: '5000',
    executionMode: 'automatic',
    projectPath: projectDir,
    projectId: owner.projectId,
    chapterSaveRoot: projectDir,
    autoSaveChapter: options.autoSaveChapter !== false
  });
  for (const stage of ['init', 'architecture', 'outline', 'draft', 'review']) {
    pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), stage, { output: `${stage}阶段产物` });
  }
  const running = startNovelPipelineStage(pipeline);
  const revisionResult = {
    output: '林逸站在梅林外停住脚步，掌心还留着上一战的余震。',
    publicationAssessment: {
      version: 1,
      status: 'needs_work',
      reasonCodes: ['unresolved_major_issues', 'length_below_minimum'],
      retryable: true,
      issues: [{
        id: 'V001',
        category: 'continuity',
        severity: 'major',
        status: 'unresolved',
        evidence: '掌心还留着上一战的余震',
        fix: '明确衔接上一章结尾时间线'
      }]
    },
    ...(options.extraBlockingIssues ? { blockingIssues: options.extraBlockingIssues } : {})
  };
  const persisted = persistNovelPipelineStageOutput(running, 'revision', revisionResult, { defaultChapterDir: projectDir });
  return {
    owner,
    pipeline: completeNovelPipelineStage(running, 'revision', persisted)
  };
}

test('updateNovelPipelineRevisionOutput preserves provenance/issues, clears stale save, and releases block once reverified', () => {
  const root = mkdtempSync(join(tmpdir(), 'novel-manual-edit-'));
  try {
    const { pipeline } = buildBlockedRevisionPipeline(root, { autoSaveChapter: true });
    assert.equal(pipeline.status, 'blocked');
    assert.equal(pipeline.nextStage, 'revision');

    const editedText = '林逸在入夜后走入后山梅林，按住胸口仍未散尽的余痛，抬眼望向等候在雪树下的苏清歌。';
    const edited = updateNovelPipelineRevisionOutput(pipeline, editedText, { note: '补足时间衔接' });

    assert.equal(edited.stages.revision.output, editedText);
    assert.equal(edited.stages.revision.manualEdit.editCount, 1);
    assert.equal(edited.stages.revision.manualEdit.characters, [...editedText].length);
    assert.equal(edited.stages.revision.chapterSave, null);
    assert.deepEqual(edited.stages.revision.chapterSaves, []);
    assert.equal(edited.stages.revision.publicationAssessment.status, 'unassessed');
    assert.equal(edited.stages.revision.publicationAssessment.retryable, true);
    assert.deepEqual(edited.stages.revision.publicationAssessment.reasonCodes, ['manual_edit_unverified']);
    assert.equal(edited.stages.revision.publicationAssessment.issues.length, 1);
    assert.equal(edited.stages.revision.publicationAssessment.issues[0].id, 'V001');
    assert.equal(edited.status, 'blocked');
    assert.match(edited.blockingIssues.join(''), /人工微调/);

    // Passing reverification releases the manual_edit_unverified block and unlocks settle
    const verified = applyNovelPipelineRevisionReverification(edited, {
      output: editedText,
      issueLedger: [],
      verification: { valid: true, attempts: 1, summary: '人工修改已解决全部阻断问题' },
      proseReport: {},
      publicationAssessment: {
        version: 1,
        status: 'publish_ready',
        reasonCodes: [],
        retryable: false,
        issues: [{ id: 'V001', category: 'continuity', severity: 'major', status: 'resolved' }]
      }
    });
    assert.equal(verified.status, 'pending');
    assert.equal(verified.nextStage, 'settle');
    assert.equal(verified.stages.revision.status, 'completed');
    assert.deepEqual(verified.blockingIssues, []);
    assert.equal(verified.stages.revision.output, editedText);

    // Rejects empty text and invalid states
    assert.throws(() => updateNovelPipelineRevisionOutput(pipeline, '   '), /不能为空/);
    const runningPipeline = { ...pipeline, status: 'running' };
    assert.throws(() => updateNovelPipelineRevisionOutput(runningPipeline, editedText), /执行中或已完成沉淀/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('adoptNovelPipelineRevision honestly preserves assessment status, saves chapter, and advances directly into settle', async () => {
  const root = mkdtempSync(join(tmpdir(), 'novel-manual-adopt-'));
  try {
    const projectDir = join(root, 'project');
    mkdirSync(projectDir, { recursive: true });
    const { pipeline } = buildBlockedRevisionPipeline(projectDir, { autoSaveChapter: true });
    const editedAndAdoptedText = '入夜后，林逸踏雪步入青云宗后山梅林。苏清歌早已立于寒梅树下，目光冷静地审视他腰间的泛黄旧书。';

    const adopted = adoptNovelPipelineRevision(pipeline, {
      output: editedAndAdoptedText,
      reason: '作者确认当前节奏与篇幅满足要求',
      defaultChapterDir: projectDir
    });

    // Must keep automated publication status honest (never fake publish_ready!)
    assert.equal(adopted.stages.revision.publicationAssessment.status, 'unassessed');
    assert.equal(adopted.stages.revision.publicationAssessment.manualOverride?.adopted, true);
    assert.equal(adopted.stages.revision.manualAdoption?.reason, '作者确认当前节奏与篇幅满足要求');
    assert.equal(adopted.stages.revision.status, 'completed');
    assert.equal(adopted.status, 'pending');
    assert.equal(adopted.nextStage, 'settle');
    assert.equal(nextExecutableStage(adopted), 'settle');
    assert.deepEqual(adopted.blockingIssues, []);

    // Auto-save writes the adopted prose to disk
    const savedPath = adopted.stages.revision.chapterSave?.filePath || '';
    assert.ok(savedPath && existsSync(savedPath), 'adopted chapter must be persisted when autoSaveChapter is enabled');
    assert.equal(readFileSync(savedPath, 'utf8'), editedAndAdoptedText);

    // Running automatic pipeline now executes settle directly on the adopted prose
    const store = new NovelPipelineStore(join(root, 'pipelines'));
    store.write(adopted);
    const executedStages = [];
    const outcome = await runAutomaticNovelPipeline(adopted, {
      store,
      executeStage: async current => {
        const running = startNovelPipelineStage(current);
        executedStages.push(running.currentStage);
        assert.equal(running.stages.revision.output, editedAndAdoptedText);
        const settleResult = persistNovelPipelineStageOutput(running, 'settle', {
          output: JSON.stringify({
            chapter: 5,
            summary: '林逸与苏清歌在后山梅林会面。',
            facts: ['林逸在入夜后踏雪进入青云宗后山梅林。'],
            characterChanges: ['苏清歌：审视林逸腰间的旧书。']
          })
        }, { defaultChapterDir: projectDir });
        const completed = completeNovelPipelineStage(running, 'settle', settleResult);
        store.write(completed);
        return { pipeline: completed, error: null };
      }
    });

    assert.equal(outcome.error, null);
    assert.deepEqual(executedStages, ['settle']);
    assert.equal(outcome.pipeline.status, 'completed');
    assert.ok(existsSync(join(projectDir, '.writing-studio', 'memory')), 'settlement must write project memory');

    // Adopting an already completed pipeline must fail
    assert.throws(() => adoptNovelPipelineRevision(outcome.pipeline), /执行中或已完成沉淀/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('server routes and frontend UI expose manual revision editing, adopt-to-settle, and honest override badge', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  // Server routes & exclusive handlers
  assert.match(server, /revision-edit\|adopt-revision/);
  assert.match(server, /pipelineAction === 'revision-edit'/);
  assert.match(server, /pipelineAction === 'adopt-revision'/);
  assert.match(server, /adoptNovelPipelineRevision\(/);
  assert.match(server, /updateNovelPipelineRevisionOutput\(/);

  // Frontend controls & project isolation coverage
  for (const id of [
    'realNovelRevisionControls',
    'toggleRevisionManualEdit',
    'adoptRevisionAndSettle',
    'realNovelPipelineRevisionEditorWrap',
    'realNovelPipelineRevisionEditor',
    'realNovelRevisionCharCount',
    'saveRevisionEditAndReverify',
    'saveRevisionEditOnly',
    'adoptEditedRevisionAndSettle',
    'cancelRevisionManualEdit'
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(app, /reverify\|revision-edit\|adopt-revision/);
  assert.match(app, /\/revision-edit/);
  assert.match(app, /\/adopt-revision/);

  // Honest override badge rendering in renderNovelPublicationAssessment
  const source = app.slice(
    app.indexOf('const novelPublicationStatusLabels ='),
    app.indexOf('async function reverifyCurrentNovelQuality(')
  );
  const scoreBox = { classList: { remove() {} }, innerHTML: '' };
  const render = runInNewContext(`${source}\nrenderNovelPublicationAssessment`, {
    $: id => (id === 'scoreBox' ? scoreBox : null),
    escapeHtml: value => String(value)
  });
  render({
    status: 'needs_work',
    retryable: true,
    manualOverride: { adopted: true, adoptedAt: '2026-12-27T09:00:00Z', reason: '作者确认放行' }
  });
  assert.match(scoreBox.innerHTML, /data-publication-status="needs_work"/);
  assert.match(scoreBox.innerHTML, /已人工采纳并放行沉淀/);
  assert.match(scoreBox.innerHTML, /如实记录未通过项/);
});
