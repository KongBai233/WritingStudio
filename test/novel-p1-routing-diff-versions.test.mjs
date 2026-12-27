import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  ensureNovelProjectOwner,
  listProjectChapterVersions,
  normalizeModelProfilesConfig,
  pruneSupersededChapterVersions,
  readLocalContent,
  removeModelProfile,
  resolveStageModelConfig,
  restoreProjectChapterVersion,
  saveChapterDraft,
  updateStageModelRoutes
} from '../lib.mjs';
import {
  computeParagraphDiff,
  findEvidenceRange,
  summarizeParagraphDiff
} from '../public/revision-diff.mjs';

test('stage-based model routing binds profiles per stage role, falls back cleanly, and prunes deleted profile ids', () => {
  const base = normalizeModelProfilesConfig({
    currentProfileId: 'prose-1',
    modelProfiles: [
      { id: 'prose-1', name: '文笔模型', engine: 'api', provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.a.test/v1', apiKey: 'sk-a' },
      { id: 'plan-1', name: '规划模型', engine: 'api', provider: 'openai', model: 'gpt-4.1', baseUrl: 'https://api.b.test/v1', apiKey: 'sk-b' },
      { id: 'review-1', name: '审查模型', engine: 'api', provider: 'anthropic', model: 'claude-sonnet', baseUrl: 'https://api.c.test/v1', apiKey: 'sk-c' }
    ]
  });

  const routed = updateStageModelRoutes(base, {
    planning: 'plan-1',
    prose: '',
    review: 'review-1'
  });
  assert.deepEqual(routed.stageModelRoutes, { planning: 'plan-1', prose: '', review: 'review-1' });

  // Planning stages resolve to plan-1
  assert.equal(resolveStageModelConfig(routed, 'init').model, 'gpt-4.1');
  assert.equal(resolveStageModelConfig(routed, 'architecture').model, 'gpt-4.1');
  assert.equal(resolveStageModelConfig(routed, 'outline').model, 'gpt-4.1');

  // Prose stages inherit current default (prose-1) when unbound
  assert.equal(resolveStageModelConfig(routed, 'draft').model, 'deepseek-chat');
  assert.equal(resolveStageModelConfig(routed, 'revision').model, 'deepseek-chat');

  // Review / reverify / settle / backfill resolve to review-1
  for (const stage of ['review', 'reverify', 'settle', 'backfill']) {
    assert.equal(resolveStageModelConfig(routed, stage).model, 'claude-sonnet');
  }

  // Deleting review-1 clears dangling route back to default
  const afterRemove = removeModelProfile(routed, 'review-1');
  assert.equal(afterRemove.stageModelRoutes.review, '');
  assert.equal(resolveStageModelConfig(afterRemove, 'review').model, 'deepseek-chat');
});

test('paragraph diff computes accurate changes, char deltas, and locates evidence across typographic quotes', () => {
  const draft = [
    '第一段保持不变。',
    '第二段：林逸站在门外犹豫。',
    '第三段：结尾停在风声里。'
  ].join('\n\n');
  const revision = [
    '第一段保持不变。',
    '第二段：林逸推开木门，轻声道：“我来了。”',
    '新增过渡段：油灯火苗晃了一下。',
    '第三段：结尾停在风声里。'
  ].join('\n\n');

  const diff = computeParagraphDiff(draft, revision);
  assert.equal(diff.unchangedCount, 2);
  assert.equal(diff.removedCount, 1);
  assert.equal(diff.addedCount, 2);
  assert.equal(diff.charDelta, [...revision].length - [...draft].length);
  const summary = summarizeParagraphDiff(diff, '初稿', '返修');
  assert.match(summary, /新增 2 段 \/ 删改 1 段 \/ 保留 2 段/);

  // Locate evidence even with straight ASCII quotes instead of Chinese curly quotes
  const located = findEvidenceRange(revision, '轻声道："我来了。"');
  assert.ok(located);
  assert.equal(revision.slice(located.start, located.end), '轻声道：“我来了。”');
});

test('project stats separate pipeline artifacts, and chapter version manager lists, restores, and safely archives superseded drafts', async () => {
  const root = mkdtempSync(join(tmpdir(), 'novel-p1-versions-'));
  try {
    const owner = ensureNovelProjectOwner(root);
    mkdirSync(join(root, '大纲'), { recursive: true });
    mkdirSync(join(root, '故事设定'), { recursive: true });
    mkdirSync(join(root, '规格'), { recursive: true });
    mkdirSync(join(root, '评审'), { recursive: true });
    writeFileSync(join(root, '大纲', '故事大纲.md'), '# 《测试书名》\n总纲。');
    writeFileSync(join(root, '大纲', '第001章-架构-pipeline-demo.md'), '# 架构存档');
    writeFileSync(join(root, '故事设定', '故事设定.md'), '主角：林逸');
    writeFileSync(join(root, '规格', '第001章.yaml'), '章节号: "001"');
    writeFileSync(join(root, '规格', '第001章-章纲-pipeline-demo.md'), '# 章纲存档');
    writeFileSync(join(root, '评审', '第001章-审查-pipeline-demo.md'), '# 审查存档');

    // Save 3 versions of Chapter 1 with distinct timestamps
    const v1 = saveChapterDraft(root, {
      title: '第001章', chapterNumber: '1', genre: 'novel',
      saveRootDir: root, projectPath: root, projectId: owner.projectId, sourceProjectId: owner.projectId,
      content: '第一版正文内容。'
    });
    await new Promise(r => setTimeout(r, 15));
    const v2 = saveChapterDraft(root, {
      title: '第001章', chapterNumber: '1', genre: 'novel',
      saveRootDir: root, projectPath: root, projectId: owner.projectId, sourceProjectId: owner.projectId,
      content: '第二版正文内容，字数更长一些。'
    });
    await new Promise(r => setTimeout(r, 15));
    const v3 = saveChapterDraft(root, {
      title: '第001章', chapterNumber: '1', genre: 'novel',
      saveRootDir: root, projectPath: root, projectId: owner.projectId, sourceProjectId: owner.projectId,
      content: '第三版最新正文内容。'
    });

    // Purified project stats exclude pipeline stage dumps from outline/spec/review counts
    const info = readLocalContent(root, { maxBytes: 40000 }).projectInfo;
    assert.equal(info.chapterCount, 1);
    assert.equal(info.outlineCount, 1);
    assert.equal(info.specCount, 1);
    assert.equal(info.reviewCount, 0);
    assert.equal(info.pipelineArtifactCount, 3);

    // Listing detects all 3 versions with v3 as latest and 2 superseded
    const listing = listProjectChapterVersions(root, {
      projectPath: root, projectId: owner.projectId, saveRootDir: root
    });
    assert.equal(listing.totalChapters, 1);
    assert.equal(listing.totalVersions, 3);
    assert.equal(listing.supersededCount, 2);
    assert.equal(listing.chapters[0].versions[0].filePath, v3.filePath);
    assert.equal(listing.chapters[0].versions[0].isLatest, true);

    // Restoring v1 creates a fresh latest version without deleting v2/v3
    await new Promise(r => setTimeout(r, 15));
    const restored = restoreProjectChapterVersion(root, {
      projectPath: root, projectId: owner.projectId, saveRootDir: root, filePath: v1.filePath
    });
    assert.equal(restored.alreadyLatest, false);
    assert.equal(restored.content, '第一版正文内容。');
    assert.equal(readFileSync(restored.restored.filePath, 'utf8'), '第一版正文内容。');

    // Pruning moves all 3 older drafts into 归档/旧草稿/ and preserves the latest draft
    const pruned = pruneSupersededChapterVersions(root, {
      projectPath: root, projectId: owner.projectId, saveRootDir: root
    });
    assert.equal(pruned.archivedCount, 3);
    assert.equal(pruned.listingAfter.totalVersions, 1);
    assert.equal(pruned.listingAfter.supersededCount, 0);
    assert.equal(existsSync(restored.restored.filePath), true);
    assert.equal(existsSync(v2.filePath), false);
    assert.ok(pruned.archived.every(item => existsSync(item.archivePath)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('server and frontend wire P1 stage routing, revision diff, and chapter version controls', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(server, /incoming\.action === 'updateStageRoutes'/);
  assert.match(server, /resolveStageModelConfig/);
  assert.match(server, /\/api\/chapters\/versions/);
  assert.match(server, /\/api\/chapters\/versions\/restore/);
  assert.match(server, /\/api\/chapters\/versions\/prune/);

  for (const id of [
    'stageModelRoutingCard', 'stageRoutePlanning', 'stageRouteProse', 'stageRouteReview', 'saveStageModelRoutes',
    'toggleRevisionDiff', 'realNovelRevisionDiffWrap', 'realNovelRevisionDiffBody',
    'chapterVersionsDock', 'refreshChapterVersions', 'pruneChapterVersions', 'chapterVersionsList'
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(app, /updateStageRoutes/);
  assert.match(app, /computeParagraphDiff/);
  assert.match(app, /\/api\/chapters\/versions\/prune/);
});
