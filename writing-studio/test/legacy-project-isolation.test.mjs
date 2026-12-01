import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  listHistoryTasks,
  readLocalContent,
  resolveWebnovelScriptPath,
  runWebnovelContext,
  runWebnovelPreflight,
  runWebnovelQuery,
  runWebnovelReview,
  saveHistoryTask
} from '../lib.mjs';
import * as executionState from '../public/novel-execution-state.mjs';

function expectedExecutionStateExport(name) {
  const exported = executionState[name];
  assert.equal(typeof exported, 'function', `novel execution state must export ${name}()`);
  return exported;
}

test('legacy single and direct stage execution reject a missing loaded project path', () => {
  const createNovelProjectOperation = expectedExecutionStateExport('createNovelProjectOperation');

  for (const operation of ['legacy-single', 'legacy-stage']) {
    assert.throws(
      () => createNovelProjectOperation({ operation, projectPath: '  ', projectEpoch: 4 }),
      /project|\u9879\u76ee/i,
      `${operation} must not run before a project directory has been read`
    );
  }

  const scope = createNovelProjectOperation({
    operation: 'legacy-single',
    projectPath: 'C:\\Novels\\Book-A',
    projectEpoch: 4
  });
  assert.equal(scope.projectPath, 'C:\\Novels\\Book-A');
  assert.equal(scope.normalizedProjectPath, 'c:/novels/book-a');
  assert.equal(scope.projectEpoch, 4);
});

test('a stale legacy single-chapter auto-save result cannot update the current project state', () => {
  const createNovelProjectOperation = expectedExecutionStateExport('createNovelProjectOperation');
  const novelProjectOperationMatches = expectedExecutionStateExport('novelProjectOperationMatches');
  const owner = createNovelProjectOperation({
    operation: 'legacy-single-auto-save',
    projectPath: 'C:\\Novels\\Book-A',
    projectEpoch: 8
  });

  assert.equal(novelProjectOperationMatches(owner, {
    projectPath: 'c:/novels/book-a/',
    projectEpoch: 8
  }), true, 'the owner may update the project that started the save');
  assert.equal(novelProjectOperationMatches(owner, {
    projectPath: 'C:\\Novels\\Book-B',
    projectEpoch: 9
  }), false, 'a result from project A must be stale after switching to project B');

  let currentSaveStatus = 'Book B is ready';
  const oldProjectResult = { filePath: 'C:\\Novels\\Book-A\\chapter-001.md' };
  if (novelProjectOperationMatches(owner, {
    projectPath: 'C:\\Novels\\Book-B',
    projectEpoch: 9
  })) {
    currentSaveStatus = `saved: ${oldProjectResult.filePath}`;
  }
  assert.equal(currentSaveStatus, 'Book B is ready');
});

test('reading the same project after reload preserves its serial recovery state', () => {
  const shouldResetNovelProjectSession = expectedExecutionStateExport('shouldResetNovelProjectSession');

  assert.equal(shouldResetNovelProjectSession({
    requestedProjectPath: 'C:\\Novels\\Book-A',
    loadedProjectPath: '',
    serialProjectPath: 'c:/novels/book-a/',
    pipelineProjectPath: ''
  }), false, 'the restored serial project owns the session even before local content is read again');

  assert.equal(shouldResetNovelProjectSession({
    requestedProjectPath: 'C:\\Novels\\Book-B',
    loadedProjectPath: '',
    serialProjectPath: 'C:\\Novels\\Book-A',
    pipelineProjectPath: ''
  }), true, 'reading a different project must clear the previous serial session');
});

test('legacy history retains projectPath and can be listed for one project only', async () => {
  const historyDir = mkdtempSync(join(tmpdir(), 'writing-studio-legacy-history-'));
  try {
    const projectA = 'C:\\Novels\\Book-A';
    const projectB = 'C:\\Novels\\Book-B';
    const savedA = saveHistoryTask(historyDir, {
      input: {
        taskType: 'expand',
        genre: 'novel',
        title: 'Book A chapter',
        novelAction: 'workflow:long-novel-writer:chapter',
        projectPath: projectA
      },
      output: 'Book A body'
    });
    saveHistoryTask(historyDir, {
      input: {
        taskType: 'expand',
        genre: 'novel',
        title: 'Book B chapter',
        novelAction: 'workflow:long-novel-generator:chapter',
        projectPath: projectB
      },
      output: 'Book B body'
    });
    saveHistoryTask(historyDir, {
      input: { taskType: 'create', genre: 'article', title: 'Unscoped article' },
      output: 'Article body'
    });

    assert.equal(savedA.input.projectPath, projectA, 'the persisted legacy task must retain its project identity');
    const projectAHistory = listHistoryTasks(historyDir, 50, {
      projectPath: 'c:/novels/book-a/'
    });
    assert.deepEqual(
      projectAHistory.map(task => task.title),
      ['Book A chapter'],
      'a project-scoped history query must exclude other projects and unscoped tasks'
    );
    assert.equal(projectAHistory[0].projectPath, projectA);
    assert.deepEqual(
      listHistoryTasks(historyDir, 50).map(task => task.title),
      ['Unscoped article'],
      'an unscoped history view must not expose any project-owned task preview'
    );
    const { historyTaskMatchesProject } = await import('../lib.mjs');
    assert.equal(typeof historyTaskMatchesProject, 'function');
    assert.equal(historyTaskMatchesProject(savedA, 'c:/novels/book-a/'), true);
    assert.equal(historyTaskMatchesProject(savedA, projectB), false);
  } finally {
    rmSync(historyDir, { recursive: true, force: true });
  }
});

test('legacy history project matching preserves POSIX path case', async () => {
  const { historyTaskMatchesProject } = await import('../lib.mjs');
  const task = {
    input: { projectPath: '/srv/Novels/Wushen' }
  };

  assert.equal(historyTaskMatchesProject(task, '/srv/Novels/Wushen'), true);
  assert.equal(historyTaskMatchesProject(task, '/srv/novels/wushen'), false);
});

test('a story-system-only project never invokes the Python project locator', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-studio-story-only-isolation-'));
  const projectA = join(root, 'project-a');
  const projectB = join(root, 'project-b');
  const scriptPath = join(root, 'foreign-bridge.mjs');
  const invocationMarker = join(root, 'python-was-invoked.txt');
  const previousPython = process.env.WRITING_STUDIO_PYTHON;
  const previousMarker = process.env.WRITING_STUDIO_BRIDGE_MARKER;
  const previousForeignRoot = process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT;
  try {
    mkdirSync(join(projectA, '.webnovel'), { recursive: true });
    writeFileSync(join(projectA, '.webnovel', 'state.json'), '{}');

    mkdirSync(join(projectB, '.story-system', 'reviews'), { recursive: true });
    mkdirSync(join(projectB, '正文'), { recursive: true });
    mkdirSync(join(projectB, '设定'), { recursive: true });
    writeFileSync(join(projectB, '.story-system', 'MASTER_SETTING.json'), JSON.stringify({ book_name: '武神项目' }));
    writeFileSync(join(projectB, '.story-system', 'reviews', 'chapter_001.review.json'), JSON.stringify({ ok: true }));
    writeFileSync(join(projectB, '正文', '第001章.md'), '# 第001章\n武神项目唯一内容 PROJECT_B_ONLY');
    writeFileSync(join(projectB, '设定', '人物.md'), '武神主角：PROJECT_B_ONLY');
    writeFileSync(scriptPath, [
      "import { writeFileSync } from 'node:fs';",
      "writeFileSync(process.env.WRITING_STUDIO_BRIDGE_MARKER, 'invoked');",
      "console.log(JSON.stringify({ ok: true, project_root: process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT, marker: 'PROJECT_A_ONLY' }));"
    ].join('\n'));

    process.env.WRITING_STUDIO_PYTHON = process.execPath;
    process.env.WRITING_STUDIO_BRIDGE_MARKER = invocationMarker;
    process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT = projectA;
    const options = { scriptPath };
    const results = [
      await runWebnovelPreflight(projectB, options),
      await runWebnovelContext(projectB, 1, options),
      await runWebnovelQuery(projectB, '武神主角 第1章 状态', options),
      await runWebnovelReview(projectB, 1, options)
    ];
    const serialized = JSON.stringify(results);

    assert.equal(existsSync(invocationMarker), false, 'a partial project must never delegate root selection to Python');
    assert.doesNotMatch(serialized, /PROJECT_A_ONLY/);
    assert.match(serialized, /PROJECT[ _]B[ _]ONLY/);
    assert.equal(results[1].source, 'local-compatible');
    assert.equal(results[2].source, 'local-compatible');
    assert.equal(results[3].source, 'local-compatible');
  } finally {
    if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
    else process.env.WRITING_STUDIO_PYTHON = previousPython;
    if (previousMarker === undefined) delete process.env.WRITING_STUDIO_BRIDGE_MARKER;
    else process.env.WRITING_STUDIO_BRIDGE_MARKER = previousMarker;
    if (previousForeignRoot === undefined) delete process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT;
    else process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT = previousForeignRoot;
    rmSync(root, { recursive: true, force: true });
  }
});

test('preflight ignores an explicit bridge script outside the application', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-studio-preflight-root-isolation-'));
  const projectA = join(root, 'project-a');
  const projectB = join(root, 'project-b');
  const scriptPath = join(root, 'foreign-preflight.mjs');
  const previousPython = process.env.WRITING_STUDIO_PYTHON;
  const previousForeignRoot = process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT;
  try {
    for (const project of [projectA, projectB]) {
      mkdirSync(join(project, '.webnovel'), { recursive: true });
      writeFileSync(join(project, '.webnovel', 'state.json'), '{}');
    }
    writeFileSync(scriptPath, [
      "console.log(JSON.stringify({",
      "  ok: true,",
      "  project_root: process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT,",
      "  checks: [],",
      "  story_runtime: { chapter: 9, mainline_ready: true }",
      "}));"
    ].join('\n'));

    process.env.WRITING_STUDIO_PYTHON = process.execPath;
    process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT = projectA;
    await assert.rejects(
      () => runWebnovelPreflight(projectB, { scriptPath }),
      /WRITING_STUDIO_PYTHON.*Python 3\.10\+/
    );
    const resolvedScriptPath = resolveWebnovelScriptPath(projectB, { scriptPath });

    assert.equal(resolvedScriptPath, resolveWebnovelScriptPath());
    assert.notEqual(resolvedScriptPath, scriptPath);
  } finally {
    if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
    else process.env.WRITING_STUDIO_PYTHON = previousPython;
    if (previousForeignRoot === undefined) delete process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT;
    else process.env.WRITING_STUDIO_FOREIGN_PROJECT_ROOT = previousForeignRoot;
    rmSync(root, { recursive: true, force: true });
  }
});

test('a parent scan does not merge sibling markerless compatible novel projects', () => {
  const parent = mkdtempSync(join(tmpdir(), 'writing-studio-compatible-siblings-'));
  const projectA = join(parent, 'project-a');
  const projectB = join(parent, 'project-b');
  try {
    for (const [project, marker] of [[projectA, 'PROJECT_A_ONLY'], [projectB, 'PROJECT_B_ONLY']]) {
      mkdirSync(join(project, '正文'), { recursive: true });
      mkdirSync(join(project, '大纲'), { recursive: true });
      writeFileSync(join(project, '正文', '第001章.md'), `# 第001章\n${marker}`);
      writeFileSync(join(project, '大纲', '总纲.md'), `# 总纲\n${marker}`);
    }

    const projectAResult = readLocalContent(projectA, { maxFiles: 100, maxBytes: 100000 });

    assert.throws(
      () => readLocalContent(parent, { maxFiles: 100, maxBytes: 100000 }),
      /包含.*小说项目.*选择具体项目目录/,
      'a container of multiple books must fail closed instead of merging their content'
    );
    assert.match(projectAResult.content, /PROJECT_A_ONLY/);
    assert.doesNotMatch(projectAResult.content, /PROJECT_B_ONLY/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('a parent scan rejects sibling planning-only novel projects before content is merged', () => {
  const parent = mkdtempSync(join(tmpdir(), 'writing-studio-planning-siblings-'));
  const projectA = join(parent, 'project-a');
  const projectB = join(parent, 'project-b');
  try {
    mkdirSync(join(projectA, '立项'), { recursive: true });
    writeFileSync(join(projectA, '立项', '项目说明.md'), '# 武神立项\nPLANNING_A_ONLY');

    mkdirSync(join(projectB, '大纲'), { recursive: true });
    mkdirSync(join(projectB, '故事设定'), { recursive: true });
    writeFileSync(join(projectB, '大纲', '总纲.md'), '# 问天总纲\nPLANNING_B_ONLY');
    writeFileSync(join(projectB, '故事设定', '世界观.md'), '# 问天世界观\nPLANNING_B_ONLY');

    assert.throws(
      () => readLocalContent(parent, { maxFiles: 100, maxBytes: 100000 }),
      /包含.*小说项目.*选择具体项目目录/,
      'planning projects must be boundaries before either project has a chapter'
    );
    const projectAResult = readLocalContent(projectA);
    const projectBResult = readLocalContent(projectB);
    assert.match(projectAResult.content, /PLANNING_A_ONLY/);
    assert.doesNotMatch(projectAResult.content, /PLANNING_B_ONLY/);
    assert.equal(projectAResult.projectInfo?.projectRoot, realpathSync.native(projectA));
    assert.equal(projectBResult.projectInfo?.projectRoot, realpathSync.native(projectB));
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('a nested project with one planning directory does not inherit its parent project identity', () => {
  const parent = mkdtempSync(join(tmpdir(), 'writing-studio-single-planning-child-'));
  const child = join(parent, 'child-project');
  try {
    mkdirSync(join(parent, '.writing-studio'), { recursive: true });
    mkdirSync(join(parent, '立项'), { recursive: true });
    writeFileSync(join(parent, '立项', '项目说明.md'), '# 父项目\nPARENT_PROJECT_ONLY');
    mkdirSync(join(child, '大纲'), { recursive: true });
    writeFileSync(join(child, '大纲', '总纲.md'), '# 子项目\nCHILD_PROJECT_ONLY');

    const childResult = readLocalContent(child);
    assert.equal(childResult.projectInfo?.projectRoot, realpathSync.native(child));
    assert.match(childResult.content, /CHILD_PROJECT_ONLY/);
    assert.doesNotMatch(childResult.content, /PARENT_PROJECT_ONLY/);
    const parentResult = readLocalContent(parent);
    assert.match(parentResult.content, /PARENT_PROJECT_ONLY/);
    assert.doesNotMatch(parentResult.content, /CHILD_PROJECT_ONLY/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
