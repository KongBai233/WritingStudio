import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('settlement writes project memory once without overwriting it', async () => {
  const { createNovelPipeline, persistNovelPipelineSettlement } = await import('../novel-pipeline.mjs');
  assert.equal(typeof persistNovelPipelineSettlement, 'function');
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-settlement-'));
  try {
    const pipeline = createNovelPipeline({ projectPath: project, title: 'Book', chapterNumber: '7' }, {
      id: 'pipeline-settlement-test',
      now: '2026-07-12T00:00:00.000Z'
    });
    const first = persistNovelPipelineSettlement(pipeline, { output: '角色关系变化与伏笔状态' }, {
      now: '2026-07-12T01:00:00.000Z'
    });
    assert.equal(first.written, true);
    assert.equal(existsSync(first.filePath), true);
    assert.match(first.filePath, /\.writing-studio[\\/]memory[\\/]/);
    assert.match(readFileSync(first.filePath, 'utf8'), /角色关系变化与伏笔状态/);

    const second = persistNovelPipelineSettlement(pipeline, { output: '不应覆盖' }, {
      now: '2026-07-12T02:00:00.000Z'
    });
    assert.equal(second.written, false);
    assert.match(second.warning, /已存在/);
    assert.doesNotMatch(readFileSync(first.filePath, 'utf8'), /不应覆盖/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('settlement reports a warning when no project directory is available', async () => {
  const { persistNovelPipelineSettlement } = await import('../novel-pipeline.mjs');
  const result = persistNovelPipelineSettlement({ id: 'pipeline-no-project', chapterNumber: '1', projectPath: '' }, { output: 'memory' });
  assert.equal(result.written, false);
  assert.match(result.warning, /项目目录/);
});

test('pipeline stage outputs and opted-in final chapter are persisted under the selected project', async () => {
  const { createNovelPipeline, persistNovelPipelineStageOutput } = await import('../novel-pipeline.mjs');
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-artifacts-'));
  const fallbackChapters = mkdtempSync(join(tmpdir(), 'writing-studio-chapters-'));
  try {
    const pipeline = createNovelPipeline({
      projectPath: project,
      title: '第007章',
      chapterNumber: '7',
      autoSaveChapter: true
    }, { id: 'pipeline-artifact-test', now: '2026-07-20T00:00:00.000Z' });

    const outline = persistNovelPipelineStageOutput(pipeline, 'outline', { output: '第七章场景蓝图' }, {
      defaultChapterDir: fallbackChapters,
      now: '2026-07-20T00:10:00.000Z'
    });
    assert.equal(outline.artifactPersistence.written, true);
    assert.match(outline.artifactPersistence.filePath, /规格[\\/]第007章-章纲-pipeline-artifact-test\.md$/);
    assert.match(readFileSync(outline.artifactPersistence.filePath, 'utf8'), /第七章场景蓝图/);

    const publicationAssessment = {
      version: 1,
      status: 'publish_ready',
      reasonCodes: [],
      scores: { formatHealth: 96, editorialQuality: 84, retentionPotential: 79 },
      issues: []
    };
    const revision = persistNovelPipelineStageOutput(pipeline, 'revision', {
      output: '第七章最终正文',
      publicationAssessment
    }, {
      defaultChapterDir: fallbackChapters,
      now: '2026-07-20T00:20:00.000Z'
    });
    assert.equal(Boolean(revision.chapterSave?.filePath), true);
    assert.match(revision.chapterSave.filePath, /小说_故事[\\/]第007章[\\/]第007章\.md$/);
    assert.equal(readFileSync(revision.chapterSave.filePath, 'utf8'), '第七章最终正文');
    assert.equal(revision.chapterSave.saveDir.startsWith(project), true);
    assert.deepEqual(JSON.parse(readFileSync(revision.chapterSave.metaPath, 'utf8')).publicationAssessment, publicationAssessment);
    assert.equal(revision.chapterSave.publicationStatus, 'publish_ready');
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(fallbackChapters, { recursive: true, force: true });
  }
});

test('a needs-work revision is still saved and keeps file success separate from publication status', async () => {
  const { createNovelPipeline, persistNovelPipelineStageOutput } = await import('../novel-pipeline.mjs');
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-blocked-revision-'));
  try {
    const pipeline = createNovelPipeline({
      projectPath: project,
      title: '第008章',
      chapterNumber: '8',
      autoSaveChapter: true
    }, { id: 'pipeline-blocked-revision' });

    const revision = persistNovelPipelineStageOutput(pipeline, 'revision', {
      output: '仍未通过质量门禁的正文',
      publicationAssessment: {
        version: 1,
        status: 'needs_work',
        reasonCodes: ['unresolved_major_issues'],
        scores: { formatHealth: 91, editorialQuality: 72, retentionPotential: 76 },
        issues: [{ id: 'R001', severity: 'major', status: 'unresolved' }]
      }
    });

    assert.equal(existsSync(revision.chapterSave.filePath), true);
    assert.equal(readFileSync(revision.chapterSave.filePath, 'utf8'), '仍未通过质量门禁的正文');
    assert.equal(revision.chapterSave.publicationStatus, 'needs_work');
    assert.equal(JSON.parse(readFileSync(revision.chapterSave.metaPath, 'utf8')).publicationAssessment.status, 'needs_work');
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('re-verification updates only saved assessment metadata and leaves prose bytes unchanged', async () => {
  const {
    createNovelPipeline,
    persistNovelPipelineStageOutput
  } = await import('../novel-pipeline.mjs');
  const { updateChapterDraftPublicationAssessment } = await import('../lib.mjs');
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-reverify-save-'));
  try {
    const pipeline = createNovelPipeline({
      projectPath: project,
      title: '第009章',
      chapterNumber: '9',
      autoSaveChapter: true
    }, { id: 'pipeline-reverify-save' });
    const saved = persistNovelPipelineStageOutput(pipeline, 'revision', {
      output: '复审前后都不得改变的正文',
      publicationAssessment: { version: 1, status: 'needs_work', reasonCodes: ['verification_unavailable'] }
    });
    const before = readFileSync(saved.chapterSave.filePath);
    const assessment = {
      version: 1,
      status: 'publish_ready',
      reasonCodes: [],
      scores: { formatHealth: 95, editorialQuality: 83, retentionPotential: 77 }
    };

    const updated = updateChapterDraftPublicationAssessment('', saved.chapterSave, assessment, {
      projectPath: pipeline.projectPath,
      projectId: pipeline.projectId,
      saveRootDir: pipeline.inputSnapshot.chapterSaveRoot || pipeline.projectPath,
      expectedContent: before.toString('utf8')
    });

    assert.equal(updated.updated, true);
    assert.deepEqual(readFileSync(saved.chapterSave.filePath), before);
    assert.deepEqual(JSON.parse(readFileSync(saved.chapterSave.metaPath, 'utf8')).publicationAssessment, assessment);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(saved.chapterSave.filePath, '未经复审的新正文');
    const metadataBefore = readFileSync(saved.chapterSave.metaPath);
    assert.throws(() => updateChapterDraftPublicationAssessment('', saved.chapterSave, assessment, {
      projectPath: pipeline.projectPath,
      projectId: pipeline.projectId,
      saveRootDir: pipeline.inputSnapshot.chapterSaveRoot || pipeline.projectPath,
      expectedContent: before.toString('utf8')
    }), /正文.*变更/);
    assert.deepEqual(readFileSync(saved.chapterSave.metaPath), metadataBefore);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('overwriting a chapter invalidates every matching assessment and refreshes previews', async () => {
  const { ensureNovelProjectOwner, saveChapterDraft, overwriteExistingChapterFile } = await import('../lib.mjs');
  const project = mkdtempSync(join(process.cwd(), '.tmp-overwrite-quality-'));
  try {
    const owner = ensureNovelProjectOwner(project);
    const input = {
      projectPath: project, projectId: owner.projectId, sourceProjectId: owner.projectId,
      saveRootDir: project, title: '第001章', genre: 'novel', content: '原正文',
      score: { total: 95 }, publicationAssessment: { version: 1, status: 'publish_ready' }
    };
    const first = saveChapterDraft(project, input);
    const second = saveChapterDraft(project, input);
    const other = saveChapterDraft(project, { ...input, title: '第002章' });
    // Records written before versioned saves may still point to the same prose.
    const legacyRecord = JSON.parse(readFileSync(second.metaPath, 'utf8'));
    writeFileSync(second.metaPath, JSON.stringify({ ...legacyRecord, filePath: first.filePath }));
    writeFileSync(join(first.saveDir, 'notes.json'), 'Unrelated notes, not chapter metadata');
    const overwritten = overwriteExistingChapterFile(first.filePath, '修改后的新正文', {
      projectPath: project, projectId: owner.projectId, sourceProjectId: owner.projectId, rootPath: project
    });
    assert.equal(readFileSync(overwritten.backupPath, 'utf8'), '原正文');
    assert.equal(readFileSync(first.filePath, 'utf8'), '修改后的新正文');
    for (const saved of [first, second]) {
      const metadata = JSON.parse(readFileSync(saved.metaPath, 'utf8'));
      assert.equal(metadata.publicationStatus, 'unassessed');
      assert.equal(metadata.publicationAssessment.status, 'unassessed');
      assert.equal(metadata.contentPreview, '修改后的新正文');
      assert.equal(metadata.score, null);
    }
    assert.equal(JSON.parse(readFileSync(other.metaPath, 'utf8')).publicationStatus, 'publish_ready');
  } finally { rmSync(project, { recursive: true, force: true }); }
});

test('consecutive chapters of one book are saved as distinct chapter files', async () => {
  const { createNovelPipeline, persistNovelPipelineStageOutput } = await import('../novel-pipeline.mjs');
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-serial-chapters-'));
  const fallbackChapters = mkdtempSync(join(tmpdir(), 'writing-studio-serial-fallback-'));
  try {
    const saves = ['7', '8'].map(chapterNumber => {
      const pipeline = createNovelPipeline({
        projectPath: project,
        title: '武神传说',
        chapterNumber,
        autoSaveChapter: true
      }, { id: `pipeline-serial-${chapterNumber}`, now: '2026-07-20T00:00:00.000Z' });
      return persistNovelPipelineStageOutput(pipeline, 'revision', { output: `第${chapterNumber}章正文` }, {
        defaultChapterDir: fallbackChapters,
        now: '2026-07-20T00:10:00.000Z'
      });
    });

    assert.match(saves[0].chapterSave.filePath, /小说_故事[\\/]第007章[\\/]第007章\.md$/);
    assert.match(saves[1].chapterSave.filePath, /小说_故事[\\/]第008章[\\/]第008章\.md$/);
    assert.equal(readFileSync(saves[0].chapterSave.filePath, 'utf8'), '第7章正文');
    assert.equal(readFileSync(saves[1].chapterSave.filePath, 'utf8'), '第8章正文');
    assert.equal(JSON.parse(readFileSync(saves[0].chapterSave.metaPath, 'utf8')).publicationAssessment.status, 'unassessed');
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(fallbackChapters, { recursive: true, force: true });
  }
});

test('Chinese chapter numbers produce one normalized chapter label when auto-saving', async () => {
  const { createNovelPipeline, persistNovelPipelineStageOutput } = await import('../novel-pipeline.mjs');
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-chinese-chapter-save-'));
  try {
    const pipeline = createNovelPipeline({
      projectPath: project,
      title: '武神传说',
      chapterNumber: '第十章',
      autoSaveChapter: true
    }, { id: 'pipeline-chinese-chapter' });

    const outline = persistNovelPipelineStageOutput(pipeline, 'outline', { output: '第十章章纲' });
    const revision = persistNovelPipelineStageOutput(pipeline, 'revision', { output: '第十章正文' });

    assert.match(outline.artifactPersistence.filePath, /规格[\\/]第010章-章纲-pipeline-chinese-chapter\.md$/);
    assert.match(revision.chapterSave.filePath, /小说_故事[\\/]第010章[\\/]第010章\.md$/);
    assert.doesNotMatch(revision.chapterSave.filePath, /第第十章章/);
    assert.equal(readFileSync(revision.chapterSave.filePath, 'utf8'), '第十章正文');
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
