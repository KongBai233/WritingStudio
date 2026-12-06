import assert from 'node:assert/strict';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  ensureNovelProjectOwner,
  overwriteExistingChapterFile,
  readExistingChapterRange,
  readLocalContent,
  saveChapterDraft
} from '../lib.mjs';

const OWNER_FILE = join('.writing-studio', 'project.json');
const OLD_CHAPTER_CONTENT = 'OLD_PROJECT_LOCAL_CHAPTER_ONLY';
const OUTLINE_DIRECTORY = '\u5927\u7eb2';
const CHAPTER_DIRECTORY = '\u6b63\u6587';
const TEST_TEMP_DIRECTORY = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'Temp')
  : tmpdir();

function withTemporaryDirectory(prefix, callback) {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, prefix));
  try {
    return callback(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function createLocalChapter(projectPath) {
  mkdirSync(projectPath, { recursive: true });
  const owner = ensureNovelProjectOwner(projectPath);
  const chapter = saveChapterDraft(projectPath, {
    projectPath,
    projectId: owner.projectId,
    sourceProjectId: owner.projectId,
    saveRootDir: projectPath,
    genre: 'novel',
    title: 'Chapter 001',
    chapterNumber: '1',
    content: OLD_CHAPTER_CONTENT
  });
  return { owner, chapter };
}

function replaceProjectOwner(projectPath) {
  rmSync(join(projectPath, OWNER_FILE), { force: true });
  return ensureNovelProjectOwner(projectPath);
}

function captureLocalRead(projectPath) {
  try {
    return { rejected: false, value: readLocalContent(projectPath) };
  } catch (error) {
    return { rejected: true, error };
  }
}

test('readLocalContent rejects a hard link outside standard project material directories', () => {
  withTemporaryDirectory('writing-studio-nonstandard-hard-link-', root => {
    const projectA = join(root, 'project-a');
    const projectB = join(root, 'project-b');
    const notesDirectory = join(projectA, 'notes');
    const foreignSecret = join(projectB, 'secret.md');
    const linkedSecret = join(notesDirectory, 'leak.md');
    mkdirSync(join(projectA, OUTLINE_DIRECTORY), { recursive: true });
    mkdirSync(notesDirectory, { recursive: true });
    mkdirSync(projectB, { recursive: true });
    writeFileSync(join(projectA, OUTLINE_DIRECTORY, 'outline.md'), 'PROJECT_A_OUTLINE_ONLY');
    writeFileSync(foreignSecret, 'PROJECT_B_NONSTANDARD_HARD_LINK_SECRET');
    ensureNovelProjectOwner(projectA);
    linkSync(foreignSecret, linkedSecret);

    const outcome = captureLocalRead(projectA);

    assert.deepEqual({
      rejected: outcome.rejected,
      leakedForeignContent: JSON.stringify(outcome.value || {}).includes(
        'PROJECT_B_NONSTANDARD_HARD_LINK_SECRET'
      )
    }, {
      rejected: true,
      leakedForeignContent: false
    });
  });
});

test('readLocalContent rejects old project material after the UUID changes at the same path', () => {
  withTemporaryDirectory('writing-studio-local-read-owner-', root => {
    const projectPath = join(root, 'project');
    mkdirSync(join(projectPath, OUTLINE_DIRECTORY), { recursive: true });
    mkdirSync(join(projectPath, CHAPTER_DIRECTORY), { recursive: true });
    writeFileSync(
      join(projectPath, OUTLINE_DIRECTORY, 'outline.md'),
      'OLD_PROJECT_OUTLINE_ONLY'
    );
    writeFileSync(
      join(projectPath, CHAPTER_DIRECTORY, 'chapter-001.md'),
      '# Chapter 001\nOLD_PROJECT_BODY_ONLY'
    );
    const oldOwner = ensureNovelProjectOwner(projectPath);
    const newOwner = replaceProjectOwner(projectPath);

    const outcome = captureLocalRead(projectPath);
    const serialized = JSON.stringify(outcome.value || {});

    assert.notEqual(newOwner.projectId, oldOwner.projectId);
    assert.deepEqual({
      rejected: outcome.rejected,
      leakedOldOutline: serialized.includes('OLD_PROJECT_OUTLINE_ONLY'),
      leakedOldChapter: serialized.includes('OLD_PROJECT_BODY_ONLY')
    }, {
      rejected: true,
      leakedOldOutline: false,
      leakedOldChapter: false
    });
  });
});

test('a replacement owner at the same path cannot read the previous local chapter', () => {
  withTemporaryDirectory('writing-studio-local-chapter-read-', root => {
    const projectPath = join(root, 'project');
    const { owner: oldOwner } = createLocalChapter(projectPath);
    const newOwner = replaceProjectOwner(projectPath);

    let result;
    try {
      result = readExistingChapterRange(projectPath, {
        projectPath,
        projectId: newOwner.projectId,
        fromChapter: 1,
        toChapter: 1
      });
    } catch {
      result = null;
    }

    assert.notEqual(newOwner.projectId, oldOwner.projectId);
    assert.equal(
      JSON.stringify(result || {}).includes(OLD_CHAPTER_CONTENT),
      false,
      'a new project UUID must not reveal chapters saved by the previous UUID at the same path'
    );
  });
});

test('a replacement owner at the same path cannot overwrite the previous local chapter', () => {
  withTemporaryDirectory('writing-studio-local-chapter-overwrite-', root => {
    const projectPath = join(root, 'project');
    const { owner: oldOwner, chapter } = createLocalChapter(projectPath);
    const newOwner = replaceProjectOwner(projectPath);

    assert.notEqual(newOwner.projectId, oldOwner.projectId);
    assert.throws(() => overwriteExistingChapterFile(
      chapter.filePath,
      'NEW_PROJECT_OVERWRITE',
      {
        projectPath,
        projectId: newOwner.projectId,
        sourceProjectId: newOwner.projectId,
        rootPath: projectPath
      }
    ), /project|owner|identity|uuid|\u9879\u76ee|\u5f52\u5c5e|\u8eab\u4efd/i);
    assert.equal(readFileSync(chapter.filePath, 'utf8'), OLD_CHAPTER_CONTENT);
  });
});

test('chapter overwrite rejects output produced for a different sourceProjectId', () => {
  withTemporaryDirectory('writing-studio-chapter-source-owner-', root => {
    const projectPath = join(root, 'project');
    const { owner, chapter } = createLocalChapter(projectPath);

    assert.throws(() => overwriteExistingChapterFile(
      chapter.filePath,
      'FOREIGN_PROJECT_OVERWRITE',
      {
        projectPath,
        projectId: owner.projectId,
        sourceProjectId: '33333333-3333-4333-8333-333333333333',
        rootPath: projectPath
      }
    ), /source|project|owner|identity|uuid|\u6765\u6e90|\u9879\u76ee|\u5f52\u5c5e|\u8eab\u4efd/i);
    assert.equal(readFileSync(chapter.filePath, 'utf8'), OLD_CHAPTER_CONTENT);
  });
});
