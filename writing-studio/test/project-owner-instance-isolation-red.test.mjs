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

import * as lib from '../lib.mjs';
import {
  createNovelPipeline,
  findRecoverableNovelPipelines,
  novelPipelineMatchesProjectPath
} from '../novel-pipeline.mjs';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OLD_PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const NEW_PROJECT_ID = '22222222-2222-4222-8222-222222222222';
const CHAPTERS_DIRECTORY = '\u6b63\u6587';
const OUTLINE_DIRECTORY = '\u5927\u7eb2';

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

function assertOwnerApi() {
  assert.equal(
    typeof lib.ensureNovelProjectOwner,
    'function',
    'lib.mjs must export ensureNovelProjectOwner(projectPath)'
  );
  assert.equal(
    typeof lib.assertNovelProjectOwner,
    'function',
    'lib.mjs must export assertNovelProjectOwner(projectPath, expectedOwner)'
  );
}

test('recreating a novel at the same path creates a different persistent owner UUID', () => {
  withTemporaryDirectory('writing-studio-owner-generation-', root => {
    assertOwnerApi();
    const projectPath = join(root, 'novel');
    mkdirSync(projectPath, { recursive: true });

    const oldOwner = lib.ensureNovelProjectOwner(projectPath);
    assert.match(oldOwner.projectId, UUID_PATTERN);
    assert.equal(
      JSON.parse(readFileSync(join(projectPath, '.writing-studio', 'project.json'), 'utf8')).projectId,
      oldOwner.projectId
    );

    rmSync(projectPath, { recursive: true, force: true });
    mkdirSync(projectPath, { recursive: true });
    const newOwner = lib.ensureNovelProjectOwner(projectPath);

    assert.match(newOwner.projectId, UUID_PATTERN);
    assert.notEqual(newOwner.projectId, oldOwner.projectId);
    assert.doesNotThrow(() => lib.assertNovelProjectOwner(projectPath, newOwner));
    assert.throws(
      () => lib.assertNovelProjectOwner(projectPath, oldOwner),
      /project|owner|identity|uuid|\u9879\u76ee|\u8eab\u4efd/i
    );
  });
});

test('history matching requires both the path and the current projectId', () => {
  withTemporaryDirectory('writing-studio-history-owner-', root => {
    const projectPath = join(root, 'novel');
    const historyDir = join(root, 'history');
    mkdirSync(projectPath, { recursive: true });
    const oldHistory = lib.saveHistoryTask(historyDir, {
      input: {
        genre: 'novel',
        projectPath,
        projectId: OLD_PROJECT_ID,
        title: 'Old instance'
      },
      output: 'OLD_INSTANCE_ONLY'
    });

    assert.deepEqual({
      persistedProjectId: oldHistory.input.projectId,
      matchesOldOwner: lib.historyTaskMatchesProject(oldHistory, projectPath, OLD_PROJECT_ID),
      matchesNewOwner: lib.historyTaskMatchesProject(oldHistory, projectPath, NEW_PROJECT_ID),
      visibleToNewOwner: lib.listHistoryTasks(historyDir, 50, {
        projectPath,
        projectId: NEW_PROJECT_ID
      }).map(task => task.id)
    }, {
      persistedProjectId: OLD_PROJECT_ID,
      matchesOldOwner: true,
      matchesNewOwner: false,
      visibleToNewOwner: []
    });
  });
});

test('pipeline recovery requires both the path and the current projectId', () => {
  withTemporaryDirectory('writing-studio-pipeline-owner-', root => {
    const projectPath = join(root, 'novel');
    mkdirSync(projectPath, { recursive: true });
    const oldPipeline = createNovelPipeline({
      executionMode: 'automatic',
      projectPath,
      projectId: OLD_PROJECT_ID,
      title: 'Old instance',
      chapterNumber: 1,
      serialBatch: {
        id: 'old-instance-batch',
        total: 3,
        remaining: 3,
        nextChapter: 1
      }
    }, { id: 'pipeline-old-instance' });
    oldPipeline.status = 'failed';

    assert.deepEqual({
      persistedProjectId: oldPipeline.projectId || oldPipeline.inputSnapshot?.projectId || '',
      matchesOldOwner: novelPipelineMatchesProjectPath(oldPipeline, projectPath, OLD_PROJECT_ID),
      matchesNewOwner: novelPipelineMatchesProjectPath(oldPipeline, projectPath, NEW_PROJECT_ID),
      recoverableByNewOwner: findRecoverableNovelPipelines([oldPipeline], {
        executionMode: 'automatic',
        projectPath,
        projectId: NEW_PROJECT_ID
      }).map(pipeline => pipeline.id)
    }, {
      persistedProjectId: OLD_PROJECT_ID,
      matchesOldOwner: true,
      matchesNewOwner: false,
      recoverableByNewOwner: []
    });
  });
});

async function captureBridgeResult(run) {
  try {
    return { rejected: false, value: await run() };
  } catch (error) {
    return { rejected: true, error };
  }
}

function foreignBridgeResultWasRejected(outcome, projectA, marker) {
  if (outcome.rejected) return true;
  const serialized = JSON.stringify(outcome.value);
  return outcome.value?.ok === false
    && !serialized.includes(marker)
    && !serialized.includes(projectA);
}

test('context and query reject bridge results owned by another project root', async () => {
  await withTemporaryDirectory('writing-studio-bridge-owner-', async root => {
    const projectA = join(root, 'project-a');
    const projectB = join(root, 'project-b');
    const scriptPath = join(root, 'foreign-bridge.mjs');
    const marker = 'PROJECT_A_BRIDGE_SECRET';
    const previousPython = process.env.WRITING_STUDIO_PYTHON;
    const previousForeignRoot = process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT;
    const previousMarker = process.env.WRITING_STUDIO_FOREIGN_MARKER;
    try {
      for (const projectPath of [projectA, projectB]) {
        mkdirSync(join(projectPath, '.webnovel'), { recursive: true });
        writeFileSync(join(projectPath, '.webnovel', 'state.json'), '{}');
      }
      writeFileSync(scriptPath, [
        "console.log(JSON.stringify({",
        "  ok: true,",
        "  project_root: process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT,",
        "  marker: process.env.WRITING_STUDIO_FOREIGN_MARKER",
        "}));"
      ].join('\n'));
      process.env.WRITING_STUDIO_PYTHON = process.execPath;
      process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT = projectA;
      process.env.WRITING_STUDIO_FOREIGN_MARKER = marker;

      const context = await captureBridgeResult(() => lib.runWebnovelContext(projectB, 1, { scriptPath }));
      const query = await captureBridgeResult(() => lib.runWebnovelQuery(projectB, 'Hero state', {
        chapter: 1,
        entity: 'Hero',
        scriptPath
      }));

      assert.deepEqual({
        contextRejected: foreignBridgeResultWasRejected(context, projectA, marker),
        queryRejected: foreignBridgeResultWasRejected(query, projectA, marker)
      }, {
        contextRejected: true,
        queryRejected: true
      });
    } finally {
      if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
      else process.env.WRITING_STUDIO_PYTHON = previousPython;
      if (previousForeignRoot === undefined) delete process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT;
      else process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT = previousForeignRoot;
      if (previousMarker === undefined) delete process.env.WRITING_STUDIO_FOREIGN_MARKER;
      else process.env.WRITING_STUDIO_FOREIGN_MARKER = previousMarker;
    }
  });
});

test('readLocalContent rejects a chapter hard-linked from another project', () => {
  withTemporaryDirectory('writing-studio-hard-link-owner-', root => {
    const projectA = join(root, 'project-a');
    const projectB = join(root, 'project-b');
    const projectAChapters = join(projectA, CHAPTERS_DIRECTORY);
    const projectBChapters = join(projectB, CHAPTERS_DIRECTORY);
    const foreignChapter = join(projectBChapters, 'chapter-001.md');
    const linkedChapter = join(projectAChapters, 'chapter-001.md');
    mkdirSync(projectAChapters, { recursive: true });
    mkdirSync(projectBChapters, { recursive: true });
    mkdirSync(join(projectA, OUTLINE_DIRECTORY), { recursive: true });
    writeFileSync(join(projectA, OUTLINE_DIRECTORY, 'outline.md'), 'PROJECT_A_OUTLINE_ONLY');
    writeFileSync(foreignChapter, 'PROJECT_B_HARD_LINK_SECRET');
    linkSync(foreignChapter, linkedChapter);

    let result;
    let error;
    try {
      result = lib.readLocalContent(projectA, { maxFiles: 100, maxBytes: 100000 });
    } catch (caught) {
      error = caught;
    }

    assert.deepEqual({
      rejected: Boolean(error),
      leakedForeignContent: JSON.stringify(result || {}).includes('PROJECT_B_HARD_LINK_SECRET')
    }, {
      rejected: true,
      leakedForeignContent: false
    });
  });
});
