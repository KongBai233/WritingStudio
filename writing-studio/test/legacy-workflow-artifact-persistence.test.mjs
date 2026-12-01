import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';

const WORKFLOW_KEY = 'long-novel-writer';

function artifact(content, taskType, createdAt) {
  return {
    content,
    summary: `${content}_SUMMARY`,
    createdAt,
    targetLength: taskType === 'review' ? '2200' : '3200',
    chapterGoal: `${content}_GOAL`,
    taskType
  };
}

function projectArtifacts(prefix) {
  return {
    init: artifact(`${prefix}_INIT`, 'outline', '2026-07-25T01:00:00.000Z'),
    architecture: artifact(`${prefix}_ARCHITECTURE`, 'outline', '2026-07-25T02:00:00.000Z'),
    maintenance: artifact(`${prefix}_MAINTENANCE`, 'review', '2026-07-25T03:00:00.000Z')
  };
}

async function legacyArtifactApi() {
  const module = await import('../novel-pipeline.mjs');
  assert.equal(
    typeof module.persistLegacyWorkflowArtifacts,
    'function',
    'novel-pipeline.mjs must export persistLegacyWorkflowArtifacts(projectPath, workflowKey, artifacts)'
  );
  assert.equal(
    typeof module.readLegacyWorkflowArtifacts,
    'function',
    'novel-pipeline.mjs must export readLegacyWorkflowArtifacts(projectPath, workflowKey)'
  );
  return module;
}

function assertPathInside(root, filePath) {
  const child = relative(root, filePath);
  assert.equal(child.startsWith('..') || isAbsolute(child), false, `${filePath} must stay inside ${root}`);
}

test('legacy workflow artifacts are persisted under the selected project directory', async () => {
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-legacy-artifacts-'));
  try {
    const { persistLegacyWorkflowArtifacts } = await legacyArtifactApi();
    const artifacts = projectArtifacts('PROJECT_A');
    const saved = persistLegacyWorkflowArtifacts(project, WORKFLOW_KEY, artifacts);

    assert.equal(saved.written, true);
    assert.equal(existsSync(saved.filePath), true);
    assertPathInside(project, saved.filePath);
    const persisted = readFileSync(saved.filePath, 'utf8');
    assert.match(persisted, /PROJECT_A_INIT/);
    assert.match(persisted, /PROJECT_A_ARCHITECTURE/);
    assert.match(persisted, /PROJECT_A_MAINTENANCE/);
    assert.match(readFileSync(saved.artifactFiles.init, 'utf8'), /PROJECT_A_INIT/);
    assert.match(readFileSync(saved.artifactFiles.architecture, 'utf8'), /PROJECT_A_ARCHITECTURE/);
    assert.match(readFileSync(saved.artifactFiles.maintenance, 'utf8'), /PROJECT_A_MAINTENANCE/);
    assert.equal(relative(project, saved.artifactFiles.init).split(/[\\/]/)[0], '立项');
    assert.equal(relative(project, saved.artifactFiles.architecture).split(/[\\/]/)[0], '大纲');
    assert.equal(relative(project, saved.artifactFiles.maintenance).replace(/\\/g, '/').startsWith('.writing-studio/memory/'), true);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('long-novel-generator writes planning and setup artifacts to visible project folders', async () => {
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-generator-artifacts-'));
  try {
    const { persistLegacyWorkflowArtifacts } = await legacyArtifactApi();
    const saved = persistLegacyWorkflowArtifacts(project, 'long-novel-generator', {
      idea: artifact('GENERATOR_IDEA', 'outline', '2026-07-25T01:00:00.000Z'),
      setup: artifact('GENERATOR_SETUP', 'outline', '2026-07-25T02:00:00.000Z'),
      planning: artifact('GENERATOR_PLAN', 'outline', '2026-07-25T03:00:00.000Z')
    });

    assert.equal(relative(project, saved.artifactFiles.idea).split(/[\\/]/)[0], '立项');
    assert.equal(relative(project, saved.artifactFiles.setup).split(/[\\/]/)[0], '设定');
    assert.equal(relative(project, saved.artifactFiles.planning).split(/[\\/]/)[0], '大纲');
    assert.match(readFileSync(saved.artifactFiles.planning, 'utf8'), /GENERATOR_PLAN/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('legacy workflow artifacts can be restored for the same project and engine', async () => {
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-legacy-restore-'));
  try {
    const { persistLegacyWorkflowArtifacts, readLegacyWorkflowArtifacts } = await legacyArtifactApi();
    const artifacts = projectArtifacts('RESTORED_PROJECT');
    persistLegacyWorkflowArtifacts(project, WORKFLOW_KEY, artifacts);

    assert.deepEqual(readLegacyWorkflowArtifacts(project, WORKFLOW_KEY), artifacts);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('consecutive chapter records are persisted as distinct files instead of overwriting', async () => {
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-legacy-chapter-records-'));
  try {
    const { persistLegacyWorkflowArtifacts, readLegacyWorkflowArtifacts } = await legacyArtifactApi();
    const chapterArtifact = number => ({
      ...artifact(`CHAPTER_${number}_RECORD`, 'chapter', '2026-07-25T04:00:00.000Z'),
      chapterNumber: String(number)
    });
    const first = persistLegacyWorkflowArtifacts(project, WORKFLOW_KEY, { chapter: chapterArtifact(7) });
    const second = persistLegacyWorkflowArtifacts(project, WORKFLOW_KEY, { chapter: chapterArtifact(8) });

    assert.match(first.artifactFiles.chapter.replace(/\\/g, '/'), /-第007章\.md$/);
    assert.match(second.artifactFiles.chapter.replace(/\\/g, '/'), /-第008章\.md$/);
    assert.notEqual(first.artifactFiles.chapter, second.artifactFiles.chapter);
    assert.equal(existsSync(first.artifactFiles.chapter), true, 'the earlier chapter record must survive the next chapter');
    assert.match(readFileSync(first.artifactFiles.chapter, 'utf8'), /CHAPTER_7_RECORD/);
    assert.match(readFileSync(second.artifactFiles.chapter, 'utf8'), /CHAPTER_8_RECORD/);
    assert.equal(readLegacyWorkflowArtifacts(project, WORKFLOW_KEY).chapter.chapterNumber, '8');
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('Chinese chapter records are normalized and persisted as distinct files', async () => {
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-legacy-chinese-chapters-'));
  try {
    const { persistLegacyWorkflowArtifacts } = await legacyArtifactApi();
    const chapterArtifact = chapterNumber => ({
      ...artifact(`RECORD_${chapterNumber}`, 'chapter', '2026-07-25T04:00:00.000Z'),
      chapterNumber
    });
    const tenth = persistLegacyWorkflowArtifacts(project, WORKFLOW_KEY, {
      chapter: chapterArtifact('第十章')
    });
    const eleventh = persistLegacyWorkflowArtifacts(project, WORKFLOW_KEY, {
      chapter: chapterArtifact('第十一章')
    });

    assert.match(tenth.artifactFiles.chapter.replace(/\\/g, '/'), /-第010章\.md$/);
    assert.match(eleventh.artifactFiles.chapter.replace(/\\/g, '/'), /-第011章\.md$/);
    assert.notEqual(tenth.artifactFiles.chapter, eleventh.artifactFiles.chapter);
    assert.match(readFileSync(tenth.artifactFiles.chapter, 'utf8'), /RECORD_第十章/);
    assert.match(readFileSync(eleventh.artifactFiles.chapter, 'utf8'), /RECORD_第十一章/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('legacy workflow artifact recovery is isolated by project path', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-studio-legacy-isolation-'));
  try {
    const projectA = join(root, 'project-a');
    const projectB = join(root, 'project-b');
    mkdirSync(projectA);
    mkdirSync(projectB);
    const { persistLegacyWorkflowArtifacts, readLegacyWorkflowArtifacts } = await legacyArtifactApi();
    const artifactsA = projectArtifacts('PROJECT_A_ONLY');
    const artifactsB = projectArtifacts('PROJECT_B_ONLY');

    persistLegacyWorkflowArtifacts(projectA, WORKFLOW_KEY, artifactsA);
    persistLegacyWorkflowArtifacts(projectB, WORKFLOW_KEY, artifactsB);

    const restoredA = readLegacyWorkflowArtifacts(projectA, WORKFLOW_KEY);
    const restoredB = readLegacyWorkflowArtifacts(projectB, WORKFLOW_KEY);
    assert.deepEqual(restoredA, artifactsA);
    assert.deepEqual(restoredB, artifactsB);
    assert.doesNotMatch(JSON.stringify(restoredA), /PROJECT_B_ONLY/);
    assert.doesNotMatch(JSON.stringify(restoredB), /PROJECT_A_ONLY/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
