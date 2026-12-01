import assert from 'node:assert/strict';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';

import {
  buildWebnovelObsidianRelationshipOverview,
  buildWebnovelObsidianRelationshipPage,
  ensureNovelProjectOwner,
  listChapterDrafts,
  readExistingChapterRange
} from '../lib.mjs';

const OUTLINE_DIRECTORY = '\u5927\u7eb2';
const SETTINGS_DIRECTORY = '\u6545\u4e8b\u8bbe\u5b9a';
const CHAPTERS_DIRECTORY = '\u6b63\u6587';
const STORY_DIRECTORY = '\u5c0f\u8bf4_\u6545\u4e8b';
const TEST_TEMP_DIRECTORY = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'Temp')
  : tmpdir();

async function withTemporaryDirectory(prefix, callback) {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, prefix));
  try {
    return await callback(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

async function captureAsync(run) {
  try {
    return { rejected: false, value: await run() };
  } catch (error) {
    return { rejected: true, error };
  }
}

function capture(run) {
  try {
    return { rejected: false, value: run() };
  } catch (error) {
    return { rejected: true, error };
  }
}

function writeObsidianFixture(projectPath, projectName, marker) {
  mkdirSync(join(projectPath, OUTLINE_DIRECTORY), { recursive: true });
  mkdirSync(join(projectPath, SETTINGS_DIRECTORY), { recursive: true });
  mkdirSync(join(projectPath, CHAPTERS_DIRECTORY), { recursive: true });
  writeFileSync(
    join(projectPath, OUTLINE_DIRECTORY, 'outline.md'),
    `# \u300a${projectName}\u300b\n\u6c88\u781a\u4e0e\u9646\u7167\u591c\u7ed3\u76df\u5408\u4f5c\u8ffd\u67e5\u79d8\u5377\u3002 ${marker}`
  );
  writeFileSync(
    join(projectPath, SETTINGS_DIRECTORY, 'characters.md'),
    '\u6c88\u781a\uff1a\u4e3b\u89d2\uff0c\u4e0e\u9646\u7167\u591c\u7ed3\u76df\u5408\u4f5c\u3002\n\u9646\u7167\u591c\uff1a\u76df\u53cb\uff0c\u4e0e\u6c88\u781a\u5171\u540c\u8c03\u67e5\u3002'
  );
  writeFileSync(
    join(projectPath, CHAPTERS_DIRECTORY, 'chapter-001.md'),
    `# \u7b2c001\u7ae0\n\u6c88\u781a\u4e0e\u9646\u7167\u591c\u5e76\u80a9\u5408\u4f5c\u8ffd\u67e5\u79d8\u5377\u3002 ${marker}`
  );
}

async function assertSharedObsidianPathIsIsolated(root, exporter, notePath) {
  const projectA = join(root, 'project-a');
  const projectB = join(root, 'project-b');
  const vault = join(root, 'vault');
  writeObsidianFixture(projectA, 'Same Project Name', 'PROJECT_A_OBSIDIAN_ONLY');
  writeObsidianFixture(projectB, 'Same Project Name', 'PROJECT_B_OBSIDIAN_ONLY');
  mkdirSync(vault, { recursive: true });
  const ownerA = ensureNovelProjectOwner(projectA);
  const ownerB = ensureNovelProjectOwner(projectB);
  const commonOptions = {
    chapter: 1,
    entity: '\u6c88\u781a',
    vaultPath: vault,
    exportToVault: true,
    notePath
  };

  const first = await exporter(projectA, { ...commonOptions, projectId: ownerA.projectId });
  assert.equal(first.ok, true, first.error || 'project A export must succeed');
  const firstContent = readFileSync(first.notePath, 'utf8');
  assert.match(firstContent, /PROJECT A OBSIDIAN ONLY|Same Project Name/);

  const second = await captureAsync(() => exporter(projectB, {
    ...commonOptions,
    projectId: ownerB.projectId
  }));
  assert.equal(second.rejected, false, second.error?.message || 'project B export must succeed');
  assert.equal(second.value?.ok, true, second.value?.error || 'project B export must succeed');
  assert.notEqual(second.value.notePath, first.notePath, 'different UUIDs must receive different Vault paths');
  assert.equal(
    readFileSync(first.notePath, 'utf8'),
    firstContent,
    'the second project must not overwrite the first project note'
  );
  const firstNamespace = relative(vault, first.notePath).split(/[\\/]/)[0];
  const secondNamespace = relative(vault, second.value.notePath).split(/[\\/]/)[0];
  assert.match(firstNamespace, /--[a-f0-9]{16}$/);
  assert.match(secondNamespace, /--[a-f0-9]{16}$/);
  assert.notEqual(firstNamespace, secondNamespace);
  for (const note of first.exportedNotes || []) {
    assert.equal(relative(vault, note).split(/[\\/]/)[0], firstNamespace);
  }
  for (const note of second.value.exportedNotes || []) {
    assert.equal(relative(vault, note).split(/[\\/]/)[0], secondNamespace);
  }
  const firstNoteLink = String(first.noteRelativePath || '').replace(/\.md$/i, '');
  assert.equal(
    (first.characterPages || []).some(page => String(page.markdown || '').includes(`[[${firstNoteLink}`)),
    true,
    'linked character pages must point at the actual explicit relationship or overview note path'
  );

  const repeated = await exporter(projectA, { ...commonOptions, projectId: ownerA.projectId });
  assert.equal(repeated.notePath, first.notePath, 'the same UUID must resolve an explicit notePath consistently');
}

test('relationship page export isolates an explicit shared notePath by project UUID', async () => {
  await withTemporaryDirectory('writing-studio-obsidian-page-owner-', root => (
    assertSharedObsidianPathIsIsolated(
      root,
      buildWebnovelObsidianRelationshipPage,
      'custom/shared-page.md'
    )
  ));
});

test('relationship overview export isolates an explicit shared notePath by project UUID', async () => {
  await withTemporaryDirectory('writing-studio-obsidian-overview-owner-', root => (
    assertSharedObsidianPathIsIsolated(
      root,
      buildWebnovelObsidianRelationshipOverview,
      'custom/shared-overview.md'
    )
  ));
});

test('explicit Obsidian paths stay idempotently inside the project UUID namespace', async () => {
  await withTemporaryDirectory('writing-studio-obsidian-explicit-path-', async root => {
    const project = join(root, 'project');
    const vault = join(root, 'vault');
    writeObsidianFixture(project, 'Explicit Path Project', 'EXPLICIT_PATH_PROJECT_ONLY');
    mkdirSync(vault, { recursive: true });
    const owner = ensureNovelProjectOwner(project);
    const commonOptions = {
      chapter: 1,
      entity: '\u6c88\u781a',
      vaultPath: vault,
      exportToVault: true,
      projectId: owner.projectId
    };

    const absolute = await buildWebnovelObsidianRelationshipPage(project, {
      ...commonOptions,
      notePath: join(vault, 'absolute', 'page.md')
    });
    const namespace = relative(vault, absolute.notePath).split(/[\\/]/)[0];
    assert.match(namespace, /--[a-f0-9]{16}$/);
    assert.equal(
      relative(vault, absolute.notePath).replace(/\\/g, '/'),
      `${namespace}/absolute/page.md`
    );

    const repeated = await buildWebnovelObsidianRelationshipPage(project, {
      ...commonOptions,
      notePath: absolute.noteRelativePath
    });
    assert.equal(repeated.notePath, absolute.notePath, 'an already scoped path must not receive a second namespace');

    const normalized = await buildWebnovelObsidianRelationshipPage(project, {
      ...commonOptions,
      notePath: 'folder/../normalized/page.md'
    });
    assert.equal(
      relative(vault, normalized.notePath).replace(/\\/g, '/'),
      `${namespace}/normalized/page.md`
    );

    const escaped = await captureAsync(() => buildWebnovelObsidianRelationshipPage(project, {
      ...commonOptions,
      notePath: '../outside.md'
    }));
    assert.equal(escaped.rejected, true, 'a path outside the Vault must be rejected');
    assert.equal(existsSync(join(root, 'outside.md')), false);
  });
});

test('chapter list and range reject hard-linked chapter metadata from another project', async () => {
  await withTemporaryDirectory('writing-studio-chapter-meta-link-', root => {
    const projectA = join(root, 'project-a');
    const projectB = join(root, 'project-b');
    const chapterDirectory = join(projectA, STORY_DIRECTORY, 'draft');
    const chapterFile = join(chapterDirectory, 'unnumbered.md');
    const foreignMeta = join(projectB, 'chapter-foreign.json');
    const linkedMeta = join(chapterDirectory, 'chapter-foreign.json');
    mkdirSync(chapterDirectory, { recursive: true });
    mkdirSync(projectB, { recursive: true });
    writeFileSync(chapterFile, 'PROJECT_A_UNNUMBERED_CHAPTER');
    const ownerA = ensureNovelProjectOwner(projectA);
    ensureNovelProjectOwner(projectB);
    const metadata = JSON.stringify({
      id: 'chapter-foreign',
      savedAt: '2026-07-25T00:00:00.000Z',
      title: 'Forged chapter metadata',
      chapterNumber: '7',
      genre: 'novel',
      projectPath: ownerA.projectPath,
      projectId: ownerA.projectId,
      projectIdentity: ownerA.projectIdentity,
      filePath: chapterFile,
      metaPath: linkedMeta,
      saveDir: chapterDirectory
    });
    writeFileSync(linkedMeta, metadata);
    const baselineList = listChapterDrafts(projectA, 100, {
      projectPath: projectA,
      projectId: ownerA.projectId,
      saveRootDir: projectA
    });
    const baselineRange = readExistingChapterRange(projectA, {
      projectPath: projectA,
      projectId: ownerA.projectId,
      fromChapter: 7,
      toChapter: 7
    });
    assert.deepEqual({
      listedIds: baselineList.map(chapter => chapter.id),
      rangeContent: baselineRange.files.map(file => file.content)
    }, {
      listedIds: ['chapter-foreign'],
      rangeContent: ['PROJECT_A_UNNUMBERED_CHAPTER']
    });

    rmSync(linkedMeta);
    writeFileSync(foreignMeta, metadata);
    linkSync(foreignMeta, linkedMeta);

    const listed = capture(() => listChapterDrafts(projectA, 100, {
      projectPath: projectA,
      projectId: ownerA.projectId,
      saveRootDir: projectA
    }));
    const ranged = capture(() => readExistingChapterRange(projectA, {
      projectPath: projectA,
      projectId: ownerA.projectId,
      fromChapter: 7,
      toChapter: 7
    }));
    const safetyErrorPattern = /hard.?link|multiple link|\u591a\u91cd\u786c\u94fe\u63a5|\u8de8\u9879\u76ee|\u5f52\u5c5e|\u53e6\u4e00\u4e2a\u9879\u76ee/i;

    assert.deepEqual({
      listRejected: listed.rejected,
      listRejectedForSafety: safetyErrorPattern.test(String(listed.error?.message || '')),
      rangeRejected: ranged.rejected,
      rangeRejectedForSafety: safetyErrorPattern.test(String(ranged.error?.message || '')),
      rangeUsedForeignChapterNumber: !ranged.rejected
        && JSON.stringify(ranged.value).includes('PROJECT_A_UNNUMBERED_CHAPTER')
    }, {
      listRejected: true,
      listRejectedForSafety: true,
      rangeRejected: true,
      rangeRejectedForSafety: true,
      rangeUsedForeignChapterNumber: false
    });
  });
});
