import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  buildWebnovelObsidianRelationshipPage,
  ensureNovelProjectOwner,
  listChapterDrafts,
  overwriteExistingChapterFile,
  readExistingChapterRange,
  resolveChapterProjectSaveRoot,
  runWebnovelReview,
  saveChapterDraft
} from '../lib.mjs';
import {
  persistLegacyWorkflowArtifacts,
  readLegacyWorkflowArtifacts
} from '../novel-pipeline.mjs';

const CHAPTERS_DIRECTORY = '\u6b63\u6587';
const OUTLINE_DIRECTORY = '\u5927\u7eb2';
const SETTINGS_DIRECTORY = '\u6545\u4e8b\u8bbe\u5b9a';
const OWNER_FILE = join('.writing-studio', 'project.json');

function withTemporaryDirectory(prefix, callback) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const cleanup = () => rmSync(root, { recursive: true, force: true });
  try {
    const result = callback(root);
    if (result && typeof result.finally === 'function') return result.finally(cleanup);
    cleanup();
    return result;
  } catch (error) {
    cleanup();
    throw error;
  }
}

function capture(run) {
  try {
    return { rejected: false, value: run() };
  } catch (error) {
    return { rejected: true, error };
  }
}

test('a shared chapter root uses a different namespace after the projectId changes', () => {
  withTemporaryDirectory('writing-studio-chapter-generation-', root => {
    const projectPath = join(root, 'project');
    const sharedRoot = join(root, 'shared-chapters');
    const defaultRoot = join(root, 'default-chapters');
    mkdirSync(projectPath, { recursive: true });
    mkdirSync(sharedRoot, { recursive: true });
    mkdirSync(defaultRoot, { recursive: true });
    const oldOwner = ensureNovelProjectOwner(projectPath);
    const oldNamespace = resolveChapterProjectSaveRoot(defaultRoot, {
      projectPath,
      projectId: oldOwner.projectId,
      saveRootDir: sharedRoot
    });

    rmSync(join(projectPath, OWNER_FILE), { force: true });
    const newOwner = ensureNovelProjectOwner(projectPath);
    const newNamespace = resolveChapterProjectSaveRoot(defaultRoot, {
      projectPath,
      projectId: newOwner.projectId,
      saveRootDir: sharedRoot
    });

    assert.notEqual(newOwner.projectId, oldOwner.projectId);
    assert.notEqual(
      newNamespace,
      oldNamespace,
      'a replacement project must not reuse the old instance chapter namespace'
    );
  });
});

test('a project cannot create chapters inside another project namespace root', () => {
  withTemporaryDirectory('writing-studio-chapter-namespace-nesting-', root => {
    const projectA = join(root, 'project-a');
    const projectB = join(root, 'project-b');
    const sharedRoot = join(root, 'shared-chapters');
    const defaultRoot = join(root, 'default-chapters');
    for (const directory of [projectA, projectB, sharedRoot, defaultRoot]) {
      mkdirSync(directory, { recursive: true });
    }
    const ownerA = ensureNovelProjectOwner(projectA);
    const ownerB = ensureNovelProjectOwner(projectB);
    const savedB = saveChapterDraft(defaultRoot, {
      projectPath: projectB,
      projectId: ownerB.projectId,
      sourceProjectId: ownerB.projectId,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: 'Chapter 001',
      chapterNumber: '1',
      content: 'B_NAMESPACE_CONTENT'
    });
    const bNamespaceRoot = resolveChapterProjectSaveRoot(defaultRoot, {
      projectPath: projectB,
      projectId: ownerB.projectId,
      saveRootDir: sharedRoot
    });
    assert.ok(savedB.filePath.startsWith(bNamespaceRoot));

    assert.throws(() => saveChapterDraft(defaultRoot, {
      projectPath: projectA,
      projectId: ownerA.projectId,
      sourceProjectId: ownerA.projectId,
      saveRootDir: bNamespaceRoot,
      genre: 'novel',
      title: 'Chapter 001',
      chapterNumber: '1',
      content: 'A_SHOULD_NOT_NEST_HERE'
    }), /章节命名空间属于另一个项目|已有章节命名空间|章节保存目录属于另一个小说项目/);
  });
});

test('chapter metadata prevents a replacement owner from listing, reading or overwriting old chapters', () => {
  withTemporaryDirectory('writing-studio-chapter-metadata-owner-', root => {
    const projectPath = join(root, 'project');
    const sharedRoot = join(root, 'shared-chapters');
    const defaultRoot = join(root, 'default-chapters');
    for (const directory of [projectPath, sharedRoot, defaultRoot]) {
      mkdirSync(directory, { recursive: true });
    }
    const oldOwner = ensureNovelProjectOwner(projectPath);
    const saved = saveChapterDraft(defaultRoot, {
      projectPath,
      projectId: oldOwner.projectId,
      sourceProjectId: oldOwner.projectId,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: 'Chapter 001',
      chapterNumber: '1',
      content: 'OLD_CHAPTER_INSTANCE_ONLY'
    });
    const metadata = JSON.parse(readFileSync(saved.metaPath, 'utf8'));

    rmSync(join(projectPath, OWNER_FILE), { force: true });
    const newOwner = ensureNovelProjectOwner(projectPath);
    const listed = listChapterDrafts(sharedRoot, 100, {
      projectPath,
      projectId: newOwner.projectId,
      saveRootDir: sharedRoot
    });
    const ranged = capture(() => readExistingChapterRange(sharedRoot, {
      projectPath,
      projectId: newOwner.projectId,
      fromChapter: 1,
      toChapter: 1
    }));
    const overwritten = capture(() => overwriteExistingChapterFile(
      saved.filePath,
      'NEW_OWNER_OVERWRITE',
      {
        projectPath,
        projectId: newOwner.projectId,
        rootPath: sharedRoot
      }
    ));
    const replacementSaved = saveChapterDraft(defaultRoot, {
      projectPath,
      projectId: newOwner.projectId,
      sourceProjectId: newOwner.projectId,
      saveRootDir: sharedRoot,
      genre: 'novel',
      title: 'Chapter 001',
      chapterNumber: '1',
      content: 'NEW_CHAPTER_INSTANCE_ONLY'
    });

    assert.deepEqual({
      savedProjectId: saved.projectId || '',
      metadataProjectId: metadata.projectId || '',
      savedProjectIdentity: saved.projectIdentity,
      listedOldChapter: listed.some(chapter => chapter.id === saved.id),
      rangedOldContent: !ranged.rejected
        && JSON.stringify(ranged.value).includes('OLD_CHAPTER_INSTANCE_ONLY'),
      overwriteRejected: overwritten.rejected,
      replacementReusedOldPath: replacementSaved.filePath === saved.filePath,
      oldChapterContent: readFileSync(saved.filePath, 'utf8')
    }, {
      savedProjectId: oldOwner.projectId,
      metadataProjectId: oldOwner.projectId,
      savedProjectIdentity: oldOwner.projectIdentity,
      listedOldChapter: false,
      rangedOldContent: false,
      overwriteRejected: true,
      replacementReusedOldPath: false,
      oldChapterContent: 'OLD_CHAPTER_INSTANCE_ONLY'
    });
  });
});

test('an article genre cannot bypass project ownership when saving inside a novel project', () => {
  withTemporaryDirectory('writing-studio-chapter-genre-bypass-', root => {
    const projectPath = join(root, 'project');
    const defaultRoot = join(root, 'default-chapters');
    mkdirSync(join(projectPath, CHAPTERS_DIRECTORY), { recursive: true });
    mkdirSync(defaultRoot, { recursive: true });
    ensureNovelProjectOwner(projectPath);

    assert.throws(() => saveChapterDraft(defaultRoot, {
      requireProjectOwner: true,
      saveRootDir: projectPath,
      genre: 'article',
      title: 'Foreign output',
      content: 'FOREIGN_PROJECT_WRITE'
    }), /必须提供当前项目路径和 UUID/);
    assert.equal(existsSync(join(projectPath, '文章', 'Foreign output', 'Foreign output.md')), false);
  });
});

function writeObsidianFixture(projectPath, marker) {
  mkdirSync(join(projectPath, OUTLINE_DIRECTORY), { recursive: true });
  mkdirSync(join(projectPath, SETTINGS_DIRECTORY), { recursive: true });
  mkdirSync(join(projectPath, CHAPTERS_DIRECTORY), { recursive: true });
  writeFileSync(
    join(projectPath, OUTLINE_DIRECTORY, 'outline.md'),
    `# \u300aSame Novel\u300b\n\u6c88\u781a\u4e0e\u9646\u7167\u591c\u7ed3\u76df\u5408\u4f5c\u8ffd\u67e5\u79d8\u5377\u3002 ${marker}`
  );
  writeFileSync(
    join(projectPath, SETTINGS_DIRECTORY, 'characters.md'),
    '\u6c88\u781a\uff1a\u4e3b\u89d2\uff0c\u4e0e\u9646\u7167\u591c\u7ed3\u76df\u5408\u4f5c\u3002\n\u9646\u7167\u591c\uff1a\u76df\u53cb\uff0c\u4e0e\u6c88\u781a\u5171\u540c\u8c03\u67e5\u3002'
  );
  writeFileSync(
    join(projectPath, CHAPTERS_DIRECTORY, 'chapter-001.md'),
    `# \u7b2c001\u7ae0\n\u6c88\u781a\u4e0e\u9646\u7167\u591c\u5e76\u80a9\u5408\u4f5c\uff0c\u7ed3\u76df\u8ffd\u67e5\u79d8\u5377\u3002 ${marker}`
  );
}

test('Obsidian rejects a replacement UUID while content still belongs to the previous project', async () => {
  await withTemporaryDirectory('writing-studio-obsidian-generation-', async root => {
    const projectPath = join(root, 'project');
    mkdirSync(projectPath, { recursive: true });
    writeObsidianFixture(projectPath, 'OLD_OBSIDIAN_INSTANCE');
    const oldOwner = ensureNovelProjectOwner(projectPath);

    rmSync(join(projectPath, OWNER_FILE), { force: true });
    const newOwner = ensureNovelProjectOwner(projectPath);
    writeObsidianFixture(projectPath, 'NEW_OBSIDIAN_INSTANCE');

    await assert.rejects(
      buildWebnovelObsidianRelationshipPage(projectPath, {
        chapter: 1,
        entity: '\u6c88\u781a'
      }),
      /\u5185\u5bb9\u5c5e\u4e8e\u53e6\u4e00\u4e2a\u9879\u76ee UUID/
    );
    assert.notEqual(newOwner.projectId, oldOwner.projectId);
  });
});

test('Obsidian namespace changes when a project is recreated at the same path', async () => {
  await withTemporaryDirectory('writing-studio-obsidian-recreated-generation-', async root => {
    const projectPath = join(root, 'project');
    mkdirSync(projectPath, { recursive: true });
    writeObsidianFixture(projectPath, 'OLD_OBSIDIAN_INSTANCE');
    const oldOwner = ensureNovelProjectOwner(projectPath);
    const oldPage = await buildWebnovelObsidianRelationshipPage(projectPath, {
      chapter: 1,
      entity: '\u6c88\u781a'
    });
    assert.equal(oldPage.ok, true, oldPage.error || 'old relationship page must be generated');

    rmSync(projectPath, { recursive: true, force: true });
    mkdirSync(projectPath, { recursive: true });
    writeObsidianFixture(projectPath, 'NEW_OBSIDIAN_INSTANCE');
    const newOwner = ensureNovelProjectOwner(projectPath);
    const newPage = await buildWebnovelObsidianRelationshipPage(projectPath, {
      chapter: 1,
      entity: '\u6c88\u781a'
    });
    assert.equal(newPage.ok, true, newPage.error || 'new relationship page must be generated');

    assert.notEqual(newOwner.projectId, oldOwner.projectId);
    assert.notEqual(
      newPage.noteRelativePath,
      oldPage.noteRelativePath,
      'a replacement project must not overwrite the old instance Obsidian notes'
    );
  });
});

test('webnovel review stages outputs outside the project and publishes nothing after owner changes', async () => {
  await withTemporaryDirectory('writing-studio-review-owner-race-', async root => {
    const projectPath = join(root, 'project');
    const reviewPath = join(projectPath, '.story-system', 'reviews', 'chapter_001.review.json');
    const metricsPath = join(projectPath, '.webnovel', 'tmp', 'bridge-review-metrics-ch001.json');
    const reportPath = join(projectPath, '\u5ba1\u67e5\u62a5\u544a', '\u7b2c001\u7ae0\u5ba1\u67e5\u62a5\u544a.md');
    mkdirSync(join(projectPath, '.webnovel'), { recursive: true });
    mkdirSync(join(projectPath, '.story-system', 'reviews'), { recursive: true });
    writeFileSync(join(projectPath, '.webnovel', 'state.json'), '{}');
    const oldOwner = ensureNovelProjectOwner(projectPath);
    const reviewMarker = `OWNER_RACE_${oldOwner.projectId}`;
    writeFileSync(reviewPath, JSON.stringify({ chapter: 1, marker: reviewMarker }));
    const replacementProjectId = '33333333-3333-4333-8333-333333333333';

    const previousPython = process.env.WRITING_STUDIO_PYTHON;
    const listOwnedReviewStagingDirectories = () => readdirSync(tmpdir(), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && entry.name.startsWith('writing-studio-review-'))
      .filter(entry => {
        const stagedReview = join(tmpdir(), entry.name, '.story-system', 'reviews', 'chapter_001.review.json');
        try { return readFileSync(stagedReview, 'utf8').includes(reviewMarker); }
        catch { return false; }
      })
      .map(entry => entry.name)
      .sort();
    try {
      const projectPython = process.platform === 'win32'
        ? join(process.cwd(), '.venv', 'Scripts', 'python.exe')
        : join(process.cwd(), '.venv', 'bin', 'python');
      assert.equal(existsSync(projectPython), true, 'the project Python 3.10+ runtime must exist');
      process.env.WRITING_STUDIO_PYTHON = projectPython;
      const reviewPromise = runWebnovelReview(projectPath, 1, oldOwner);
      const ownedStagingDirectories = listOwnedReviewStagingDirectories();
      assert.equal(ownedStagingDirectories.length, 1, 'the review must stage into one isolated directory');
      writeFileSync(join(projectPath, OWNER_FILE), JSON.stringify({ version: 1, projectId: replacementProjectId }));
      await assert.rejects(
        () => reviewPromise,
        /\u9879\u76ee\u8eab\u4efd\u5df2\u6539\u53d8/
      );

      assert.equal(existsSync(join(tmpdir(), ownedStagingDirectories[0])), false, 'staging directory must be cleaned');
      assert.match(readFileSync(reviewPath, 'utf8'), new RegExp(reviewMarker));
      assert.equal(existsSync(metricsPath), false);
      assert.equal(existsSync(reportPath), false);
    } finally {
      if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
      else process.env.WRITING_STUDIO_PYTHON = previousPython;
    }
  });
});

test('legacy workflow state is not restored or merged after the projectId changes', () => {
  withTemporaryDirectory('writing-studio-legacy-generation-', root => {
    const projectPath = join(root, 'project');
    mkdirSync(projectPath, { recursive: true });
    const oldOwner = ensureNovelProjectOwner(projectPath);
    const oldArtifacts = {
      init: {
        content: 'OLD_LEGACY_INSTANCE_ONLY',
        createdAt: '2026-07-25T00:00:00.000Z',
        taskType: 'outline'
      }
    };
    const oldSaved = persistLegacyWorkflowArtifacts(
      projectPath,
      'long-novel-writer',
      oldArtifacts,
      oldOwner
    );
    const oldState = JSON.parse(readFileSync(oldSaved.filePath, 'utf8'));

    rmSync(join(projectPath, OWNER_FILE), { force: true });
    const newOwner = ensureNovelProjectOwner(projectPath);
    const restored = capture(() => readLegacyWorkflowArtifacts(
      projectPath,
      'long-novel-writer',
      newOwner
    ));
    const newSaved = persistLegacyWorkflowArtifacts(
      projectPath,
      'long-novel-writer',
      {
        maintenance: {
          content: 'NEW_LEGACY_INSTANCE_ONLY',
          createdAt: '2026-07-25T01:00:00.000Z',
          taskType: 'review'
        }
      },
      newOwner
    );
    const newState = JSON.parse(readFileSync(newSaved.filePath, 'utf8'));

    assert.deepEqual({
      oldStateProjectId: oldState.projectId || '',
      restoredOldContent: !restored.rejected
        && JSON.stringify(restored.value).includes('OLD_LEGACY_INSTANCE_ONLY'),
      mergedOldContent: JSON.stringify(newSaved.artifacts).includes('OLD_LEGACY_INSTANCE_ONLY'),
      newStateProjectId: newState.projectId || '',
      newStateProjectIdentity: newState.projectIdentity || ''
    }, {
      oldStateProjectId: oldOwner.projectId,
      restoredOldContent: false,
      mergedOldContent: false,
      newStateProjectId: newOwner.projectId,
      newStateProjectIdentity: newOwner.projectIdentity
    });
  });
});
