import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  buildWebnovelObsidianRelationshipPage,
  historyTaskMatchesProject,
  inspectNovelProjectStructure,
  readLocalContent,
  resolveWebnovelScriptPath,
  runWebnovelContext,
  runWebnovelPreflight,
  runWebnovelQuery,
  saveChapterDraft,
  saveHistoryTask,
  saveNovelProjectStructure
} from '../lib.mjs';
import {
  clearProjectMemory,
  createNovelPipeline,
  findActiveNovelPipeline,
  findRecoverableNovelPipelines,
  novelPipelineMatchesProjectPath,
  persistLegacyWorkflowArtifacts,
  persistNovelPipelineSettlement,
  persistNovelPipelineStageOutput
} from '../novel-pipeline.mjs';

const TEST_TEMP_DIRECTORY = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'Temp')
  : tmpdir();

function linkDirectory(target, linkPath) {
  symlinkSync(realpathSync.native(target), linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

function withProjectPair(prefix, callback) {
  const root = mkdtempSync(join(TEST_TEMP_DIRECTORY, prefix));
  const projectA = join(root, 'project-a');
  const projectB = join(root, 'project-b');
  mkdirSync(projectA, { recursive: true });
  mkdirSync(projectB, { recursive: true });
  const cleanup = () => {
    rmSync(root, { recursive: true, force: true });
  };
  try {
    const result = callback({ root, projectA, projectB });
    if (result && typeof result.finally === 'function') return result.finally(cleanup);
    cleanup();
    return result;
  } catch (error) {
    cleanup();
    throw error;
  }
}

test('structure output rejects an in-project directory junction that targets another project', () => {
  withProjectPair('writing-structure-junction-', ({ projectA, projectB }) => {
    linkDirectory(projectB, join(projectA, '大纲'));

    assert.throws(
      () => saveNovelProjectStructure(projectA, '===FILE:大纲/总纲.md===\nPROJECT_A_OUTLINE\n===END_FILE==='),
      /越过允许的根目录/
    );
    assert.equal(existsSync(join(projectB, '总纲.md')), false);
  });
});

test('automatic pipeline and legacy workflow artifacts reject junctions into another project', () => {
  withProjectPair('writing-pipeline-junction-', ({ projectA, projectB }) => {
    linkDirectory(projectB, join(projectA, '立项'));
    const pipeline = {
      id: 'pipeline-project-a',
      projectPath: projectA,
      chapterNumber: '1',
      inputSnapshot: { projectPath: projectA, chapterNumber: '1' }
    };

    assert.throws(
      () => persistNovelPipelineStageOutput(pipeline, 'init', { output: 'PIPELINE_A_ONLY' }),
      /越过允许的根目录/
    );
    assert.throws(
      () => persistLegacyWorkflowArtifacts(projectA, 'long-novel-writer', {
        init: { content: 'LEGACY_A_ONLY', createdAt: '2026-07-25T00:00:00.000Z' }
      }),
      /越过允许的根目录/
    );
    assert.equal(existsSync(join(projectB, '第001章-立项-pipeline-project-a.md')), false);
    assert.equal(existsSync(join(projectB, 'long-novel-writer-作品初始化.md')), false);
  });
});

test('pipeline settlement and project-memory deletion cannot cross a memory junction', () => {
  withProjectPair('writing-memory-junction-', ({ projectA, projectB }) => {
    mkdirSync(join(projectA, '.writing-studio'), { recursive: true });
    writeFileSync(join(projectB, 'PROJECT_B_MEMORY.md'), 'KEEP_PROJECT_B');
    linkDirectory(projectB, join(projectA, '.writing-studio', 'memory'));
    const pipeline = {
      id: 'pipeline-project-a',
      projectPath: projectA,
      chapterNumber: '1',
      inputSnapshot: { projectPath: projectA, chapterNumber: '1' }
    };

    assert.throws(
      () => persistNovelPipelineSettlement(pipeline, { output: 'SETTLEMENT_A_ONLY' }),
      /越过允许的根目录/
    );
    assert.throws(() => clearProjectMemory(projectA), /越过允许的根目录/);
    assert.equal(readFileSync(join(projectB, 'PROJECT_B_MEMORY.md'), 'utf8'), 'KEEP_PROJECT_B');
    assert.equal(
      existsSync(join(projectB, '第001章-沉淀-pipeline-project-a.md')),
      false
    );
  });
});

test('chapter save rejects a project chapter directory junction that targets another project', () => {
  withProjectPair('writing-chapter-junction-', ({ root, projectA, projectB }) => {
    mkdirSync(join(projectB, '第001章'), { recursive: true });
    linkDirectory(projectB, join(projectA, '小说_故事'));

    assert.throws(() => saveChapterDraft(join(root, 'default'), {
      projectPath: projectA,
      saveRootDir: projectA,
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: 'CHAPTER_A_ONLY'
    }), /越过允许的根目录/);
    assert.equal(existsSync(join(projectB, '第001章', '第001章.md')), false);
  });
});

test('Obsidian export rejects a default namespace junction outside the selected vault', async () => {
  await withProjectPair('writing-obsidian-junction-', async ({ root, projectA, projectB }) => {
    const vault = join(root, 'vault');
    mkdirSync(vault, { recursive: true });
    mkdirSync(join(projectB, '关系图谱'), { recursive: true });
    mkdirSync(join(projectB, '人物图谱'), { recursive: true });
    mkdirSync(join(projectA, '正文'), { recursive: true });
    mkdirSync(join(projectA, '大纲'), { recursive: true });
    mkdirSync(join(projectA, '设定'), { recursive: true });
    writeFileSync(join(projectA, '大纲', '总纲.md'), '# 《武神项目》\n沈砚追查秘卷。');
    writeFileSync(join(projectA, '设定', '人物.md'), '沈砚：主角，与陆照夜合作。\n陆照夜：与沈砚结盟。');
    writeFileSync(join(projectA, '正文', '第001章.md'), '# 第001章\n沈砚与陆照夜并肩合作追查秘卷。');
    const preview = await buildWebnovelObsidianRelationshipPage(projectA, {
      chapter: 1,
      entity: '沈砚'
    });
    assert.equal(preview.ok, true);
    const namespace = preview.noteRelativePath.split('/')[0];
    linkDirectory(projectB, join(vault, namespace));

    await assert.rejects(
      () => buildWebnovelObsidianRelationshipPage(projectA, {
        chapter: 1,
        entity: '沈砚',
        vaultPath: vault,
        exportToVault: true
      }),
      /越过允许的根目录/
    );
    assert.deepEqual(readdirSync(join(projectB, '关系图谱')), []);
    assert.deepEqual(readdirSync(join(projectB, '人物图谱')), []);
  });
});

test('project reads reject compatible and story-system directories linked to another project', () => {
  withProjectPair('writing-read-junction-', ({ projectA, projectB }) => {
    mkdirSync(join(projectA, '立项'), { recursive: true });
    writeFileSync(join(projectA, '立项', '项目说明.md'), '# 项目 A\nPROJECT_A_ONLY');
    mkdirSync(join(projectB, '大纲'), { recursive: true });
    writeFileSync(join(projectB, '大纲', '总纲.md'), '# 项目 B\nPROJECT_B_SECRET');
    linkDirectory(join(projectB, '大纲'), join(projectA, '大纲'));

    assert.throws(() => readLocalContent(projectA), /越过允许的根目录/);
    assert.throws(() => inspectNovelProjectStructure(projectA, 1), /越过允许的根目录/);
  });

  withProjectPair('writing-story-system-junction-', ({ projectA, projectB }) => {
    mkdirSync(join(projectA, '.webnovel'), { recursive: true });
    writeFileSync(join(projectA, '.webnovel', 'state.json'), '{}');
    mkdirSync(join(projectB, '.story-system'), { recursive: true });
    writeFileSync(join(projectB, '.story-system', 'MASTER_SETTING.json'), JSON.stringify({ book_name: 'PROJECT_B_SECRET' }));
    linkDirectory(join(projectB, '.story-system'), join(projectA, '.story-system'));

    assert.throws(() => readLocalContent(projectA), /越过允许的根目录/);
  });
});

test('chapter save rejects a save root junction nested inside the selected project', () => {
  withProjectPair('writing-chapter-root-junction-', ({ root, projectA, projectB }) => {
    mkdirSync(join(projectA, '立项'), { recursive: true });
    writeFileSync(join(projectA, '立项', '项目说明.md'), '# 项目 A');
    linkDirectory(projectB, join(projectA, '小说_故事'));

    assert.throws(() => saveChapterDraft(join(root, 'default'), {
      projectPath: projectA,
      saveRootDir: join(projectA, '小说_故事'),
      genre: 'novel',
      title: '第001章',
      chapterNumber: '1',
      content: 'CHAPTER_A_ONLY'
    }), /越过允许的根目录/);
  });
});

test('Python bridge rejects nested data links into another project before invoking the runtime', async () => {
  await withProjectPair('writing-python-data-link-', async ({ root, projectA, projectB }) => {
    const bridgeScript = join(root, 'bridge.mjs');
    const invocationMarker = join(root, 'bridge-invoked.txt');
    const previousPython = process.env.WRITING_STUDIO_PYTHON;
    const previousMarker = process.env.WRITING_STUDIO_BRIDGE_MARKER;
    try {
      mkdirSync(join(projectA, '.webnovel'), { recursive: true });
      mkdirSync(join(projectB, '.webnovel', 'summaries'), { recursive: true });
      writeFileSync(join(projectA, '.webnovel', 'state.json'), '{}');
      writeFileSync(join(projectB, '.webnovel', 'summaries', 'ch001.md'), 'PROJECT_B_SECRET');
      linkDirectory(join(projectB, '.webnovel', 'summaries'), join(projectA, '.webnovel', 'summaries'));
      writeFileSync(bridgeScript, [
        "import { writeFileSync } from 'node:fs';",
        "writeFileSync(process.env.WRITING_STUDIO_BRIDGE_MARKER, 'invoked');",
        "console.log(JSON.stringify({ ok: true, marker: 'PROJECT_B_SECRET' }));"
      ].join('\n'));
      process.env.WRITING_STUDIO_PYTHON = process.execPath;
      process.env.WRITING_STUDIO_BRIDGE_MARKER = invocationMarker;

      await assert.rejects(
        () => runWebnovelContext(projectA, 1, { scriptPath: bridgeScript }),
        /越过允许的根目录/
      );
      assert.equal(existsSync(invocationMarker), false);
    } finally {
      if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
      else process.env.WRITING_STUDIO_PYTHON = previousPython;
      if (previousMarker === undefined) delete process.env.WRITING_STUDIO_BRIDGE_MARKER;
      else process.env.WRITING_STUDIO_BRIDGE_MARKER = previousMarker;
    }
  });
});

test('Python bridge rejects an index.db file symlink into another project', {
  skip: process.platform === 'win32' ? 'Windows test process cannot create file symlinks without developer privileges' : false
}, async () => {
  await withProjectPair('writing-python-index-link-', async ({ root, projectA, projectB }) => {
    const bridgeScript = join(root, 'bridge.mjs');
    const invocationMarker = join(root, 'bridge-invoked.txt');
    const previousPython = process.env.WRITING_STUDIO_PYTHON;
    const previousMarker = process.env.WRITING_STUDIO_BRIDGE_MARKER;
    try {
      mkdirSync(join(projectA, '.webnovel'), { recursive: true });
      mkdirSync(join(projectB, '.webnovel'), { recursive: true });
      writeFileSync(join(projectA, '.webnovel', 'state.json'), '{}');
      writeFileSync(join(projectB, '.webnovel', 'index.db'), 'PROJECT_B_SECRET');
      symlinkSync(realpathSync.native(join(projectB, '.webnovel', 'index.db')), join(projectA, '.webnovel', 'index.db'), 'file');
      writeFileSync(bridgeScript, [
        "import { writeFileSync } from 'node:fs';",
        "writeFileSync(process.env.WRITING_STUDIO_BRIDGE_MARKER, 'invoked');",
        "console.log(JSON.stringify({ ok: true }));"
      ].join('\n'));
      process.env.WRITING_STUDIO_PYTHON = process.execPath;
      process.env.WRITING_STUDIO_BRIDGE_MARKER = invocationMarker;

      await assert.rejects(
        () => runWebnovelQuery(projectA, '主角 第1章 状态', { scriptPath: bridgeScript }),
        /越过允许的根目录/
      );
      assert.equal(existsSync(invocationMarker), false);
    } finally {
      if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
      else process.env.WRITING_STUDIO_PYTHON = previousPython;
      if (previousMarker === undefined) delete process.env.WRITING_STUDIO_BRIDGE_MARKER;
      else process.env.WRITING_STUDIO_BRIDGE_MARKER = previousMarker;
    }
  });
});

test('Python bridge ignores a project-local script linked outside the selected project', async () => {
  await withProjectPair('writing-python-script-link-', async ({ root, projectA, projectB }) => {
    const invocationMarker = join(root, 'foreign-script-invoked.txt');
    const previousPython = process.env.WRITING_STUDIO_PYTHON;
    const previousMarker = process.env.WRITING_STUDIO_BRIDGE_MARKER;
    const previousScript = process.env.WEBNOVEL_WRITER_SCRIPT;
    try {
      mkdirSync(join(projectA, '.webnovel'), { recursive: true });
      mkdirSync(join(projectB, 'scripts'), { recursive: true });
      writeFileSync(join(projectA, '.webnovel', 'state.json'), '{}');
      writeFileSync(join(projectB, 'scripts', 'webnovel.py'), [
        "import { writeFileSync } from 'node:fs';",
        "writeFileSync(process.env.WRITING_STUDIO_BRIDGE_MARKER, 'invoked');",
        `console.log(JSON.stringify({ ok: true, project_root: ${JSON.stringify(projectA)}, checks: [] }));`
      ].join('\n'));
      linkDirectory(join(projectB, 'scripts'), join(projectA, 'scripts'));
      process.env.WRITING_STUDIO_PYTHON = process.execPath;
      process.env.WRITING_STUDIO_BRIDGE_MARKER = invocationMarker;
      delete process.env.WEBNOVEL_WRITER_SCRIPT;

      await assert.rejects(
        () => runWebnovelPreflight(projectA),
        /WRITING_STUDIO_PYTHON.*Python 3\.10\+/
      );
      const resolvedScriptPath = resolveWebnovelScriptPath(projectA);
      assert.equal(resolvedScriptPath, resolveWebnovelScriptPath());
      assert.notEqual(resolvedScriptPath, join(projectA, 'scripts', 'webnovel.py'));
      assert.equal(existsSync(invocationMarker), false);
    } finally {
      if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
      else process.env.WRITING_STUDIO_PYTHON = previousPython;
      if (previousMarker === undefined) delete process.env.WRITING_STUDIO_BRIDGE_MARKER;
      else process.env.WRITING_STUDIO_BRIDGE_MARKER = previousMarker;
      if (previousScript === undefined) delete process.env.WEBNOVEL_WRITER_SCRIPT;
      else process.env.WEBNOVEL_WRITER_SCRIPT = previousScript;
    }
  });
});

test('repointing one project junction cannot claim its previous history or pipeline', () => {
  withProjectPair('writing-project-identity-link-', ({ root, projectA, projectB }) => {
    const alias = join(root, 'current-project');
    const historyDir = join(root, 'history');
    const pipelineInput = {
      projectPath: alias,
      title: '项目 A',
      chapterNumber: '1',
      chapterGoal: '继续项目 A',
      executionMode: 'automatic',
      serialBatch: { id: 'batch-a', total: 3, remaining: 3, nextChapter: 1 }
    };
    linkDirectory(projectA, alias);
    const history = saveHistoryTask(historyDir, {
      input: { genre: 'novel', projectPath: alias, title: '项目 A' },
      output: 'PROJECT_A_ONLY'
    });
    const pipeline = createNovelPipeline(pipelineInput, { id: 'pipeline-project-a' });

    unlinkSync(alias);
    linkDirectory(projectB, alias);

    assert.equal(historyTaskMatchesProject(history, alias), false);
    assert.equal(novelPipelineMatchesProjectPath(pipeline, alias), false);
    assert.equal(findActiveNovelPipeline([pipeline], pipelineInput), null);
    assert.deepEqual(findRecoverableNovelPipelines([pipeline], {
      projectPath: alias,
      executionMode: 'automatic'
    }), []);
    assert.throws(
      () => persistNovelPipelineStageOutput(pipeline, 'init', { output: 'PROJECT_A_ONLY' }),
      /项目身份已变化/
    );
    assert.equal(existsSync(join(projectB, '立项', '第001章-立项-pipeline-project-a.md')), false);
    assert.equal(existsSync(projectA), true);
  });
});
