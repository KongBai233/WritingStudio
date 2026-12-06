import assert from 'node:assert/strict';
import {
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
  readExistingChapterRange
} from '../lib.mjs';

const PROSE = '\u6b63\u6587';
const TEST_TEMP_DIRECTORY = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'Temp')
  : tmpdir();
const PLANNING_DIRECTORIES = [
  '\u7acb\u9879',
  '\u5927\u7eb2',
  '\u89c4\u683c',
  '\u8bc4\u5ba1',
  '\u8bbe\u5b9a',
  '\u8bbe\u5b9a\u96c6',
  '\u6545\u4e8b\u8bbe\u5b9a'
];

function withProject(callback) {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, 'writing-studio-chapter-prose-'));
  try {
    const project = join(root, 'project');
    mkdirSync(join(project, PROSE), { recursive: true });
    const owner = ensureNovelProjectOwner(project);
    return callback({ root, project, owner });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('chapter range optimization reads prose directories only', () => {
  withProject(({ project, owner }) => {
    const proseFile = join(project, PROSE, '\u7b2c001\u7ae0.md');
    writeFileSync(proseFile, '# \u7b2c001\u7ae0\nPROSE_ONLY');
    for (const directory of PLANNING_DIRECTORIES) {
      const file = join(project, directory, `\u7b2c001\u7ae0-${directory}.md`);
      mkdirSync(join(project, directory), { recursive: true });
      writeFileSync(file, `# \u7b2c001\u7ae0\nNON_PROSE_${directory}`);
    }
    const storySystemChapter = join(project, '.story-system', 'chapters', 'chapter_001.md');
    mkdirSync(join(project, '.story-system', 'chapters'), { recursive: true });
    writeFileSync(storySystemChapter, '# \u7b2c001\u7ae0\nINTERNAL_PIPELINE_RECORD');

    const range = readExistingChapterRange(project, {
      projectPath: project,
      projectId: owner.projectId,
      fromChapter: 1,
      toChapter: 1
    });

    assert.deepEqual(range.files.map(file => file.filePath), [proseFile]);
    assert.deepEqual(range.files.map(file => file.content), ['# \u7b2c001\u7ae0\nPROSE_ONLY']);
  });
});

test('chapter overwrite refuses planning and internal pipeline Markdown', () => {
  withProject(({ project, owner }) => {
    const planningFile = join(project, '\u7acb\u9879', '\u7b2c001\u7ae0-\u7acb\u9879.md');
    const internalFile = join(project, '.story-system', 'chapters', 'chapter_001.md');
    for (const [file, content] of [[planningFile, 'PLANNING_ORIGINAL'], [internalFile, 'INTERNAL_ORIGINAL']]) {
      mkdirSync(join(file, '..'), { recursive: true });
      writeFileSync(file, content);
      assert.throws(
        () => overwriteExistingChapterFile(file, 'SHOULD_NOT_OVERWRITE', {
          projectPath: project,
          projectId: owner.projectId,
          sourceProjectId: owner.projectId,
          rootPath: project
        }),
        /chapter|prose|\u7ae0\u8282|\u6b63\u6587/i
      );
      assert.equal(readFileSync(file, 'utf8'), content);
    }
  });
});

test('chapter range accepts a top-level compatible chapters directory', () => {
  withProject(({ project, owner }) => {
    rmSync(join(project, PROSE), { recursive: true, force: true });
    const chapterFile = join(project, 'chapters', 'chapter-001.md');
    mkdirSync(join(project, 'chapters'), { recursive: true });
    writeFileSync(chapterFile, '# \u7b2c001\u7ae0\nCOMPATIBLE_PROSE_ONLY');

    const range = readExistingChapterRange(project, {
      projectPath: project,
      projectId: owner.projectId,
      fromChapter: 1,
      toChapter: 1
    });

    assert.deepEqual(range.files.map(file => file.filePath), [chapterFile]);
  });
});

test('chapter titles may reuse planning directory names inside a prose container', () => {
  withProject(({ project, owner }) => {
    const chapterFile = join(project, PROSE, '\u5927\u7eb2', '\u7b2c001\u7ae0.md');
    mkdirSync(join(project, PROSE, '\u5927\u7eb2'), { recursive: true });
    writeFileSync(chapterFile, '# \u7b2c001\u7ae0\nPROSE_WITH_PLANNING_WORD_TITLE');

    const range = readExistingChapterRange(project, {
      projectPath: project,
      projectId: owner.projectId,
      fromChapter: 1,
      toChapter: 1
    });

    assert.deepEqual(range.files.map(file => file.filePath), [chapterFile]);
  });
});
