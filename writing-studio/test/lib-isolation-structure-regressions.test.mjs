import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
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
  canonicalProjectPathIdentity,
  ensureNovelProjectOwner,
  historyTaskMatchesProject,
  inspectNovelProjectStructure,
  parseNovelStructureFiles,
  readLocalContent,
  readExistingChapterRange,
  resolveChapterProjectSaveRoot,
  runWebnovelContext,
  runWebnovelQuery,
  runWebnovelReview,
  saveChapterDraft,
  saveHistoryTask,
  saveNovelProjectStructure
} from '../lib.mjs';

async function withTemporaryDirectory(prefix, callback) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  try {
    return await callback(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function writeValidStructureFiles(root, chapterNumber = 1) {
  const chapterLabel = String(chapterNumber).padStart(3, '0');
  mkdirSync(join(root, '故事设定'), { recursive: true });
  mkdirSync(join(root, '大纲'), { recursive: true });
  mkdirSync(join(root, '规格'), { recursive: true });
  writeFileSync(join(root, '故事设定', '世界观.md'), '主角林逸生活在武魂大陆，召唤英魂必须支付记忆代价。');
  writeFileSync(join(root, '大纲', '故事大纲.md'), '# 故事大纲\n林逸从家族受辱走向学院立足，并追查英魂代价的根源。');
  writeFileSync(join(root, '大纲', '卷规划.md'), '# 卷规划\n第一卷在学院危机中完成立足，卷末主角主动放弃退路。');
  writeFileSync(join(root, '大纲', '高潮点.md'), '# 高潮点\n主角公开英魂秘密，以失去一段重要记忆为代价扭转危机。');
  writeFileSync(join(root, '规格', `第${chapterLabel}章.yaml`), [
    `章节号: "${chapterLabel}"`,
    '章节名: "英魂初醒"',
    '字数目标: 5000',
    '时间线: "受辱当日黄昏"',
    '地点: "林家前院"',
    '核心事件:',
    '  - 林逸在家族危机中召唤英魂',
    '  - 林逸发现召唤会失去记忆',
    '章节卖点: "以记忆为代价的首次反击"',
    '节奏: "压迫、反击、代价揭示"',
    '伏笔回收: []',
    '新出场角色: []',
    '实质进展: "林逸获得力量，也确认每次召唤都会失忆"'
  ].join('\n'));
}

test('archived outlines and chapters never enter current project context or chapter state', async () => {
  await withTemporaryDirectory('writing-archive-context-regression-', async root => {
    writeValidStructureFiles(root, 2);
    mkdirSync(join(root, '正文'), { recursive: true });
    mkdirSync(join(root, '正文', 'archive'), { recursive: true });
    mkdirSync(join(root, '正文', 'backup_2025'), { recursive: true });
    mkdirSync(join(root, '大纲', 'archive'), { recursive: true });
    mkdirSync(join(root, '故事设定', 'archive-2025'), { recursive: true });
    mkdirSync(join(root, '故事设定', '归档2025'), { recursive: true });
    writeFileSync(join(root, '正文', '第001章.md'), '# 第001章\nCURRENT_PROJECT_CHAPTER');
    writeFileSync(join(root, '正文', 'archive', '第099章.md'), '# 第099章\nWENTIAN_ARCHIVED_CHAPTER');
    writeFileSync(join(root, '正文', 'backup_2025', '第001章.md'), '# 第001章\nWENTIAN_DATED_BACKUP_CHAPTER');
    writeFileSync(join(root, '大纲', 'archive', '旧总纲.md'), '# 旧总纲\nWENTIAN_ARCHIVED_OUTLINE');
    writeFileSync(join(root, '故事设定', 'archive-2025', '旧设定.md'), 'WENTIAN_DATED_ARCHIVE_SETTING');
    writeFileSync(join(root, '故事设定', '归档2025', '旧人物.md'), 'WENTIAN_CHINESE_ARCHIVE_SETTING');

    const imported = readLocalContent(root);
    const inspection = inspectNovelProjectStructure(root, 2);

    assert.equal(imported.projectInfo.latestChapter, 1);
    assert.doesNotMatch(imported.content, /WENTIAN_ARCHIVED/);
    assert.doesNotMatch(imported.content, /WENTIAN_(?:DATED|CHINESE)/);
    assert.match(inspection.context, /CURRENT_PROJECT_CHAPTER/);
    assert.doesNotMatch(inspection.context, /WENTIAN_ARCHIVED/);
    assert.doesNotMatch(inspection.context, /WENTIAN_(?:DATED|CHINESE)/);
  });
});

test('a hard-linked chapter specification cannot import another project file', async () => {
  await withTemporaryDirectory('writing-structure-hardlink-regression-', async root => {
    const projectA = join(root, 'project-a');
    const projectB = join(root, 'project-b');
    writeValidStructureFiles(projectA, 1);
    writeValidStructureFiles(projectB, 1);
    const projectASpec = join(projectA, '规格', '第001章.yaml');
    const projectBSpec = join(projectB, '规格', '第001章.yaml');
    unlinkSync(projectASpec);
    writeFileSync(projectBSpec, `${readFileSync(projectBSpec, 'utf8')}\nWENTIAN_FOREIGN_SPEC`);
    linkSync(projectBSpec, projectASpec);

    assert.throws(
      () => inspectNovelProjectStructure(projectA, 1),
      /硬链接|项目归属/
    );
  });
});

test('webnovel review publishes nothing when content-owner changes during the Python call', async () => {
  await withTemporaryDirectory('writing-content-owner-race-regression-', async root => {
    const projectPath = join(root, 'project');
    const reviewPath = join(projectPath, '.story-system', 'reviews', 'chapter_001.review.json');
    const metricsPath = join(projectPath, '.webnovel', 'tmp', 'bridge-review-metrics-ch001.json');
    const reportPath = join(projectPath, '审查报告', '第001章审查报告.md');
    const contentOwnerPath = join(projectPath, '.writing-studio', 'content-owner.json');
    mkdirSync(join(projectPath, '.webnovel'), { recursive: true });
    mkdirSync(join(projectPath, '.story-system', 'reviews'), { recursive: true });
    writeFileSync(join(projectPath, '.webnovel', 'state.json'), '{}');
    writeFileSync(reviewPath, JSON.stringify({ chapter: 1, marker: 'ORIGINAL_REVIEW_INPUT' }));
    const owner = ensureNovelProjectOwner(projectPath);
    const replacementProjectId = '44444444-4444-4444-8444-444444444444';
    const projectPython = process.platform === 'win32'
      ? join(process.cwd(), '.venv', 'Scripts', 'python.exe')
      : join(process.cwd(), '.venv', 'bin', 'python');
    const previousPython = process.env.WRITING_STUDIO_PYTHON;

    try {
      assert.equal(existsSync(projectPython), true, 'the project Python 3.10+ runtime must exist');
      process.env.WRITING_STUDIO_PYTHON = projectPython;
      const reviewPromise = runWebnovelReview(projectPath, 1, owner);
      writeFileSync(contentOwnerPath, JSON.stringify({
        version: 1,
        projectPath: owner.projectPath,
        projectId: replacementProjectId,
        projectIdentity: owner.projectIdentity.replace(owner.projectId, replacementProjectId)
      }));

      await assert.rejects(reviewPromise, /内容属于另一个项目 UUID/);
      assert.match(readFileSync(reviewPath, 'utf8'), /ORIGINAL_REVIEW_INPUT/);
      assert.equal(existsSync(metricsPath), false);
      assert.equal(existsSync(reportPath), false);
    } finally {
      if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
      else process.env.WRITING_STUDIO_PYTHON = previousPython;
    }
  });
});

test('webnovel context and query reject when content-owner changes during the Python call', async () => {
  const projectPython = process.platform === 'win32'
    ? join(process.cwd(), '.venv', 'Scripts', 'python.exe')
    : join(process.cwd(), '.venv', 'bin', 'python');
  const previousPython = process.env.WRITING_STUDIO_PYTHON;
  const operations = [
    ['context', (projectPath, owner) => runWebnovelContext(projectPath, 1, owner)],
    ['query', (projectPath, owner) => runWebnovelQuery(projectPath, '林逸 第1章 状态', owner)]
  ];

  try {
    assert.equal(existsSync(projectPython), true, 'the project Python 3.10+ runtime must exist');
    process.env.WRITING_STUDIO_PYTHON = projectPython;
    for (const [name, run] of operations) {
      await withTemporaryDirectory(`writing-content-owner-${name}-race-`, async root => {
        const projectPath = join(root, 'project');
        const contentOwnerPath = join(projectPath, '.writing-studio', 'content-owner.json');
        mkdirSync(join(projectPath, '.webnovel'), { recursive: true });
        writeFileSync(join(projectPath, '.webnovel', 'state.json'), '{}');
        const owner = ensureNovelProjectOwner(projectPath);
        const replacementProjectId = '55555555-5555-4555-8555-555555555555';

        const operation = run(projectPath, owner);
        writeFileSync(contentOwnerPath, JSON.stringify({
          version: 1,
          projectPath: owner.projectPath,
          projectId: replacementProjectId,
          projectIdentity: owner.projectIdentity.replace(owner.projectId, replacementProjectId)
        }));

        await assert.rejects(operation, /内容属于另一个项目 UUID/);
      });
    }
  } finally {
    if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
    else process.env.WRITING_STUDIO_PYTHON = previousPython;
  }
});

test('requireProjectOwner rejects an unscoped write into a markerless legacy novel directory', async () => {
  await withTemporaryDirectory('writing-markerless-novel-write-regression-', async root => {
    const legacyProject = join(root, 'legacy-project');
    mkdirSync(join(legacyProject, '正文'), { recursive: true });
    writeFileSync(join(legacyProject, '正文', '第001章.md'), 'LEGACY_PROJECT_ONLY');

    assert.throws(() => saveChapterDraft(join(root, 'default-chapters'), {
      requireProjectOwner: true,
      saveRootDir: legacyProject,
      genre: 'article',
      title: 'Foreign output',
      content: 'FOREIGN_PROJECT_WRITE'
    }), /必须提供当前项目路径和 UUID/);
    assert.equal(existsSync(join(legacyProject, '文章', 'Foreign_output', 'Foreign_output.md')), false);
  });
});

test('the owning project can save through its explicit chapter namespace root', async () => {
  await withTemporaryDirectory('writing-explicit-namespace-save-regression-', async root => {
    const projectPath = join(root, 'project');
    const sharedRoot = join(root, 'shared');
    mkdirSync(projectPath, { recursive: true });
    mkdirSync(sharedRoot, { recursive: true });
    const owner = ensureNovelProjectOwner(projectPath);
    const baseDraft = {
      projectPath,
      projectId: owner.projectId,
      sourceProjectId: owner.projectId,
      genre: 'novel'
    };
    saveChapterDraft(join(root, 'default'), {
      ...baseDraft,
      saveRootDir: sharedRoot,
      chapterNumber: 1,
      title: 'Chapter one',
      content: 'CHAPTER_ONE'
    });
    const namespaceRoot = resolveChapterProjectSaveRoot(join(root, 'default'), {
      ...baseDraft,
      saveRootDir: sharedRoot
    });

    const second = saveChapterDraft(join(root, 'default'), {
      ...baseDraft,
      saveRootDir: namespaceRoot,
      chapterNumber: 2,
      title: 'Chapter two',
      content: 'CHAPTER_TWO'
    });
    assert.equal(second.filePath.startsWith(namespaceRoot), true);
  });
});

test('the owning project can read through its explicit chapter namespace root', async () => {
  await withTemporaryDirectory('writing-explicit-namespace-read-regression-', async root => {
    const projectPath = join(root, 'project');
    const sharedRoot = join(root, 'shared');
    mkdirSync(projectPath, { recursive: true });
    mkdirSync(sharedRoot, { recursive: true });
    const owner = ensureNovelProjectOwner(projectPath);
    const baseDraft = {
      projectPath,
      projectId: owner.projectId,
      sourceProjectId: owner.projectId,
      genre: 'novel'
    };
    saveChapterDraft(join(root, 'default'), {
      ...baseDraft,
      saveRootDir: sharedRoot,
      chapterNumber: 1,
      title: '第001章',
      content: 'OWN_NAMESPACE_ONLY'
    });
    const namespaceRoot = resolveChapterProjectSaveRoot(join(root, 'default'), {
      ...baseDraft,
      saveRootDir: sharedRoot
    });

    const range = readExistingChapterRange(namespaceRoot, {
      fromChapter: 1,
      toChapter: 1,
      projectPath,
      projectId: owner.projectId
    });
    assert.deepEqual(range.files.map(file => file.content), ['OWN_NAMESPACE_ONLY']);
  });
});

test('repointing a directory junction changes its canonical project identity', {
  skip: process.platform === 'win32' && !process.env.LOCALAPPDATA
}, async () => {
  await withTemporaryDirectory('writing-junction-identity-regression-', async root => {
    const projectA = join(root, 'project-a');
    const projectB = join(root, 'project-b');
    const alias = join(root, 'current-project');
    const historyDir = join(root, 'history');
    mkdirSync(projectA, { recursive: true });
    mkdirSync(projectB, { recursive: true });
    const link = target => symlinkSync(
      realpathSync.native(target),
      alias,
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    link(projectA);
    const identityA = canonicalProjectPathIdentity(alias);
    const history = saveHistoryTask(historyDir, {
      input: { genre: 'novel', projectPath: alias, title: 'Project A' },
      output: 'PROJECT_A_ONLY'
    });

    unlinkSync(alias);
    link(projectB);
    const identityB = canonicalProjectPathIdentity(alias);

    assert.notEqual(identityB, identityA);
    assert.equal(historyTaskMatchesProject(history, alias), false);
  });
});

test('structure inspection rejects placeholder-only canonical files', async () => {
  await withTemporaryDirectory('writing-structure-placeholder-regression-', async root => {
    mkdirSync(join(root, '故事设定'), { recursive: true });
    mkdirSync(join(root, '大纲'), { recursive: true });
    mkdirSync(join(root, '规格'), { recursive: true });
    writeFileSync(join(root, '故事设定', '故事设定.md'), 'TODO');
    writeFileSync(join(root, '大纲', '故事大纲.md'), '大纲 Markdown 内容');
    writeFileSync(join(root, '大纲', '卷规划.md'), '待补充');
    writeFileSync(join(root, '大纲', '高潮点.md'), '# 高潮点\n暂无');
    writeFileSync(join(root, '规格', '第001章.yaml'), '章节号: "001"\n核心事件: []');

    const inspection = inspectNovelProjectStructure(root, 1);
    assert.equal(inspection.ready, false);
    assert.deepEqual(inspection.missing, ['setting', 'outline', 'volumePlan', 'climaxMap', 'chapterSpec']);
    assert.equal(inspection.context, '');
  });
});

test('structure fingerprint and model context come from one file snapshot', async () => {
  await withTemporaryDirectory('writing-structure-snapshot-regression-', async root => {
    writeValidStructureFiles(root, 1);
    const outlinePath = join(root, '大纲', '故事大纲.md');
    const originalOutline = readFileSync(outlinePath, 'utf8');
    const changedOutline = '# 故事大纲\n林逸放弃学院路线，转而追查一段只属于变更后结构的身世秘密。';
    const originalInspection = inspectNovelProjectStructure(root, 1);

    writeFileSync(outlinePath, changedOutline);
    const changedInspection = inspectNovelProjectStructure(root, 1);
    writeFileSync(outlinePath, originalOutline);

    const originalReadFileSync = fs.readFileSync;
    let outlineReads = 0;
    fs.readFileSync = function readChangingStructureFile(filePath, ...args) {
      const value = originalReadFileSync.call(this, filePath, ...args);
      if (String(filePath) === outlinePath) {
        outlineReads += 1;
        if (outlineReads >= 3) return changedOutline;
      }
      return value;
    };

    try {
      const racedInspection = inspectNovelProjectStructure(root, 1);
      const usedOriginalSnapshot = racedInspection.structureFingerprint === originalInspection.structureFingerprint
        && racedInspection.context.includes(originalOutline)
        && !racedInspection.context.includes(changedOutline);
      const usedChangedSnapshot = racedInspection.structureFingerprint === changedInspection.structureFingerprint
        && racedInspection.context.includes(changedOutline)
        && !racedInspection.context.includes(originalOutline);

      assert.equal(
        usedOriginalSnapshot || usedChangedSnapshot,
        true,
        'structure confirmation must not combine a fingerprint from one read with context from another read'
      );
    } finally {
      fs.readFileSync = originalReadFileSync;
    }
  });
});

test('strict structure save rejects placeholder output before writing any file', async () => {
  await withTemporaryDirectory('writing-structure-placeholder-save-regression-', async root => {
    const output = [
      '===FILE:大纲/故事大纲.md===',
      '大纲 Markdown 内容',
      '===END_FILE===',
      '===FILE:大纲/卷规划.md===',
      '待补充',
      '===END_FILE===',
      '===FILE:大纲/高潮点.md===',
      'TODO',
      '===END_FILE===',
      '===FILE:规格/第001章.yaml===',
      '章节号: "001"\n核心事件: []',
      '===END_FILE==='
    ].join('\n');

    assert.throws(() => saveNovelProjectStructure(root, output, {
      chapterNumber: 1,
      requiredChapterCount: 1,
      requireMasterOutline: true
    }), /结构文件内容无效/);
    assert.equal(existsSync(join(root, '大纲', '故事大纲.md')), false);
    assert.equal(existsSync(join(root, '规格', '第001章.yaml')), false);
  });
});

test('structure inspection ignores settings and master outlines stored under archive directories', async () => {
  await withTemporaryDirectory('writing-structure-archive-regression-', async root => {
    mkdirSync(join(root, '故事设定', 'archive'), { recursive: true });
    mkdirSync(join(root, '大纲', 'archive'), { recursive: true });
    mkdirSync(join(root, '规格'), { recursive: true });
    writeFileSync(join(root, '故事设定', 'archive', '世界观.md'), '归档世界观不能作为当前项目设定。');
    writeFileSync(join(root, '大纲', 'archive', '故事大纲.md'), '归档故事大纲不能作为当前大纲。');
    writeFileSync(join(root, '大纲', 'archive', '卷规划.md'), '归档卷规划不能作为当前规划。');
    writeFileSync(join(root, '大纲', 'archive', '高潮点.md'), '归档高潮点不能作为当前高潮。');
    writeFileSync(join(root, '规格', '第001章.yaml'), [
      '章节号: "001"',
      '章节名: "当前章"',
      '字数目标: 5000',
      '时间线: "当日黄昏"',
      '地点: "林家前院"',
      '核心事件:',
      '  - 当前章真实事件',
      '章节卖点: "主角作出不可逆选择"',
      '节奏: "压迫后反击"',
      '伏笔回收: []',
      '新出场角色: []',
      '实质进展: "主角失去退路"'
    ].join('\n'));

    const inspection = inspectNovelProjectStructure(root, 1);
    assert.equal(inspection.ready, false);
    assert.deepEqual(inspection.missing, ['setting', 'outline', 'volumePlan', 'climaxMap']);
    assert.doesNotMatch(inspection.context, /归档/);
  });
});

test('chapter structure inspection accepts only the canonical .yaml extension', async () => {
  await withTemporaryDirectory('writing-structure-extension-inspect-regression-', async root => {
    writeValidStructureFiles(root, 2);
    unlinkSync(join(root, '规格', '第002章.yaml'));

    for (const extension of ['.yml', '.md', '.json']) {
      const candidate = join(root, '规格', `第002章${extension}`);
      writeFileSync(candidate, '章节号: "002"\n核心事件:\n  - 错误扩展名不能通过');
      const inspection = inspectNovelProjectStructure(root, 2);
      assert.equal(inspection.ready, false, `${extension} must not satisfy the chapter structure contract`);
      assert.equal(inspection.files.chapterSpec, '');
      unlinkSync(candidate);
    }
  });
});

test('structure parser rejects non-canonical chapter spec extensions', () => {
  for (const extension of ['yml', 'md', 'json']) {
    assert.throws(() => parseNovelStructureFiles([
      `===FILE:规格/第001章.${extension}===`,
      '章节号: "001"\n核心事件:\n  - 错误扩展名',
      '===END_FILE==='
    ].join('\n')), /只允许写入大纲和章节规格/);
  }
});
