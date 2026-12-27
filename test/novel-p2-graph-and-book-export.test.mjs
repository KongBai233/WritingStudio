import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

import {
  buildWebnovelRelationshipGraphData,
  ensureNovelProjectOwner,
  exportProjectBook,
  readLocalContent,
  saveChapterDraft
} from '../lib.mjs';
import {
  buildBookEpubBuffer,
  cleanChapterForBookExport,
  crc32,
  formatBookAsMarkdown,
  formatBookAsTxt
} from '../novel-book-export.mjs';
import {
  computeRelationshipGraphLayout,
  filterRelationshipGraph,
  relationStyleFor
} from '../public/relationship-graph.mjs';

function parseZipEntries(buffer) {
  const entries = [];
  let offset = 0;
  while (offset + 4 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const flags = buffer.readUInt16LE(offset + 6);
    const method = buffer.readUInt16LE(offset + 8);
    const expectedCrc = buffer.readUInt32LE(offset + 14);
    const compSize = buffer.readUInt32LE(offset + 18);
    const uncompSize = buffer.readUInt32LE(offset + 22);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = buffer.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const dataStart = nameStart + nameLen + extraLen;
    const compData = buffer.subarray(dataStart, dataStart + compSize);
    const raw = method === 0 ? compData : zlib.inflateRawSync(compData);
    assert.equal(raw.length, uncompSize, `uncompressed size mismatch for ${name}`);
    assert.equal(crc32(raw), expectedCrc, `CRC32 mismatch for ${name}`);
    entries.push({ name, method, flags, extraLen, text: raw.toString('utf8') });
    offset = dataStart + compSize;
  }
  assert.equal(buffer.readUInt32LE(offset), 0x02014b50, 'central directory header must immediately follow local entries');
  return entries;
}

function createP2FixtureProject() {
  const dir = mkdtempSync(join(tmpdir(), 'writing-studio-p2-'));
  mkdirSync(join(dir, '.writing-studio', 'memory'), { recursive: true });
  mkdirSync(join(dir, '大纲'), { recursive: true });
  mkdirSync(join(dir, '故事设定'), { recursive: true });
  mkdirSync(join(dir, '规格'), { recursive: true });
  mkdirSync(join(dir, '小说_故事', '第001章'), { recursive: true });
  mkdirSync(join(dir, '小说_故事', '第002章'), { recursive: true });
  mkdirSync(join(dir, '小说_故事', '第003章'), { recursive: true });
  mkdirSync(join(dir, '小说_故事', '第004章'), { recursive: true });

  writeFileSync(join(dir, '大纲', '故事大纲.md'), '# 《武魂：华夏英魂》总纲\n主角林逸觉醒华夏武魂。');
  writeFileSync(join(dir, '故事设定', '故事设定.md'), '主角：林逸\n导师：陈默');

  writeFileSync(join(dir, '规格', '第001章.yaml'), '章节号: "001"\n章节名: "龙胎初醒"\n新出场角色:\n  - 林逸\n');
  writeFileSync(join(dir, '规格', '第002章.yaml'), '章节号: "002"\n章节名: "残碑试锋"\n新出场角色:\n  - 林逸\n');
  writeFileSync(join(dir, '规格', '第003章.yaml'), [
    '章节号: "003"',
    '章节名: "青云引路"',
    '核心事件:',
    '  - 老学究陈默指点林逸，赠与古卷',
    '新出场角色:',
    '  - 陈默'
  ].join('\n'));
  writeFileSync(join(dir, '规格', '第004章.yaml'), [
    '章节号: "004"',
    '章节名: "天才班风波"',
    '核心事件:',
    '  - 林逸遭遇首席弟子赵凌云的挑衅，双方在演武场对峙交锋',
    '  - 苏清歌在高台旁观林逸与赵凌云交锋，眼神复杂',
    '新出场角色:',
    '  - 赵凌云',
    '  - 苏清歌'
  ].join('\n'));

  // Pipeline artifact that must NEVER be exported as book chapters
  writeFileSync(join(dir, '大纲', '第004章-架构-pipeline-2026-12-06T12-11-51-798Z-1dca1c.md'), '# 内部流水线产物\n不应出现在整本导出里');

  writeFileSync(join(dir, '.writing-studio', 'memory', '第003章-沉淀.md'), JSON.stringify({
    chapter: 3,
    summary: '老学究陈默在考核中指点林逸以意境震碎试金石，成为林逸的引路人。',
    characterStates: [
      { character: '林逸', status: '进入青云宗天才班' },
      { character: '陈默', status: '约定三日后静心院再会' }
    ]
  }, null, 2));

  const owner = ensureNovelProjectOwner(dir);

  // Save older + newer versions of Ch1, Ch2, Ch3, Ch4 via saveChapterDraft so latest selection is exercised
  const saveOpts = {
    genre: 'novel',
    projectPath: dir,
    projectId: owner.projectId,
    sourceProjectId: owner.projectId,
    saveRootDir: dir
  };
  saveChapterDraft(dir, {
    ...saveOpts,
    title: '第001章',
    chapterNumber: 1,
    content: '【旧稿不应导出】第一章初稿。'
  });
  const ch1Latest = saveChapterDraft(dir, {
    ...saveOpts,
    title: '第001章',
    chapterNumber: 1,
    content: '雷雨夜里，林逸体内的龙形胎记忽然灼痛，一段古老诗句在识海炸开。\n\n他抬起头，看着窗外滚滚黑云，第一次听见来自五千年前的回响。'
  });
  utimesSync(ch1Latest.filePath, new Date('2026-12-06T10:05:00Z'), new Date('2026-12-06T10:05:00Z'));

  saveChapterDraft(dir, {
    ...saveOpts,
    title: '第002章 残碑试锋',
    chapterNumber: 2,
    content: '# 第002章 残碑试锋\n\n演武场边，林逸触碰残碑，青铜纹路瞬间亮起 & 发出低鸣。<script>alert(1)</script> 只是测试特殊字符转义。'
  });

  saveChapterDraft(dir, {
    ...saveOpts,
    title: '第003章 青云引路',
    chapterNumber: 3,
    content: '青云宗山门下，老学究陈默指点林逸收敛浮躁之气，林逸依循导师点拨一举震碎意境石。'
  });

  saveChapterDraft(dir, {
    ...saveOpts,
    title: '第004章 天才班风波',
    chapterNumber: 4,
    content: [
      '“特招生？”赵凌云的声音不大，冷眼挑衅林逸，白虎威压轰然落下。',
      '林逸没有回答。他闭上眼，按照陈默指点的法子，切断了对外界威压的感知。周围的声音瞬间退潮，赵凌云的目光化为背景音。',
      '高台阴影处，苏清歌静静地注视着林逸倒下的姿态，眼神复杂。',
      '“以意境御魂……”她低声自语，“赵凌云停手了，但他眼中的兴趣并未消退。” 苏清歌收回目光，转身没入暮色。'
    ].join('\n\n')
  });

  return { dir, owner };
}

test('refined relationship classification distinguishes bystander observation from hostility and prunes transitive false edges', async () => {
  const { dir, owner } = createP2FixtureProject();
  try {
    const graphCh4 = await buildWebnovelRelationshipGraphData(dir, {
      chapter: 4,
      projectId: owner.projectId
    });
    assert.equal(graphCh4.ok, true);
    assert.equal(graphCh4.protagonist, '林逸');
    assert.deepEqual(graphCh4.nodes.map(n => n.id).sort(), ['林逸', '苏清歌', '赵凌云', '陈默']);

    const findEdge = (a, b) => graphCh4.edges.find(e =>
      (e.source === a && e.target === b) || (e.source === b && e.target === a)
    );
    assert.equal(findEdge('林逸', '陈默')?.relation, '师徒');
    assert.equal(findEdge('林逸', '赵凌云')?.relation, '敌对');
    assert.equal(findEdge('林逸', '苏清歌')?.relation, '关注/旁观');
    assert.equal(findEdge('苏清歌', '赵凌云')?.relation, '关注/旁观');
    assert.equal(findEdge('赵凌云', '陈默'), undefined, 'transitive bystander pair separated by protagonist must not create a false 师徒 edge');

    // Chapter cutoff: chapter 3 must NOT include ch4-only characters 赵凌云 / 苏清歌
    const graphCh3 = await buildWebnovelRelationshipGraphData(dir, {
      chapter: 3,
      projectId: owner.projectId
    });
    assert.equal(graphCh3.ok, true);
    const ch3Ids = graphCh3.nodes.map(n => n.id);
    assert.ok(ch3Ids.includes('林逸') && ch3Ids.includes('陈默'));
    assert.ok(!ch3Ids.includes('赵凌云') && !ch3Ids.includes('苏清歌'));
    assert.equal(graphCh3.edges.length, 1);
    assert.equal(graphCh3.edges[0].relation, '师徒');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('interactive SVG relationship graph layout computes bounded non-overlapping coordinates and filters by relation type', () => {
  const sampleGraph = {
    nodes: [
      { id: '林逸', label: '林逸', isProtagonist: true, degree: 3 },
      { id: '陈默', label: '陈默', isProtagonist: false, degree: 1 },
      { id: '赵凌云', label: '赵凌云', isProtagonist: false, degree: 2 },
      { id: '苏清歌', label: '苏清歌', isProtagonist: false, degree: 2 }
    ],
    edges: [
      { id: 'e1', source: '林逸', target: '陈默', relation: '师徒', weight: 3 },
      { id: 'e2', source: '林逸', target: '赵凌云', relation: '敌对', weight: 3 },
      { id: 'e3', source: '林逸', target: '苏清歌', relation: '关注/旁观', weight: 2 },
      { id: 'e4', source: '苏清歌', target: '赵凌云', relation: '关注/旁观', weight: 2 }
    ]
  };

  const layout = computeRelationshipGraphLayout(sampleGraph.nodes, sampleGraph.edges, { width: 760, height: 460 });
  assert.equal(layout.nodes.length, 4);
  for (const node of layout.nodes) {
    assert.ok(Number.isFinite(node.x) && node.x >= 50 && node.x <= 710, `node ${node.id} x in bounds`);
    assert.ok(Number.isFinite(node.y) && node.y >= 48 && node.y <= 412, `node ${node.id} y in bounds`);
  }
  for (let i = 0; i < layout.nodes.length; i++) {
    for (let j = i + 1; j < layout.nodes.length; j++) {
      const dist = Math.hypot(layout.nodes[i].x - layout.nodes[j].x, layout.nodes[i].y - layout.nodes[j].y);
      assert.ok(dist > 45, `nodes ${layout.nodes[i].id} and ${layout.nodes[j].id} should not overlap (dist=${dist})`);
    }
  }
  const protag = layout.nodes.find(n => n.id === '林逸');
  const other = layout.nodes.find(n => n.id === '陈默');
  assert.ok(protag.radius > other.radius, 'protagonist node should be visually larger');

  const filtered = filterRelationshipGraph(sampleGraph, '关注/旁观');
  assert.equal(filtered.edges.length, 2);
  assert.deepEqual(filtered.nodes.map(n => n.id).sort(), ['林逸', '苏清歌', '赵凌云']);
  assert.notEqual(relationStyleFor('关注/旁观').color, relationStyleFor('敌对').color);
});

test('full-book export builds TXT, Markdown, and valid EPUB 3 using only latest drafts in ascending order', () => {
  const { dir, owner } = createP2FixtureProject();
  try {
    // TXT export + chapter title enrichment from spec YAML
    const txtExport = exportProjectBook(dir, {
      projectId: owner.projectId,
      format: 'txt',
      author: '测试作者',
      saveToProject: true
    });
    assert.equal(txtExport.ok, true);
    assert.equal(txtExport.chapterCount, 4);
    assert.deepEqual(txtExport.chapters.map(c => c.chapter), [1, 2, 3, 4]);
    assert.equal(txtExport.chapters[0].title, '第001章 龙胎初醒', 'bare chapter title should enrich from spec YAML');
    const txtBody = txtExport.buffer.toString('utf8');
    assert.match(txtBody, /《武魂：华夏英魂》/);
    assert.match(txtBody, /作者：测试作者/);
    assert.match(txtBody, /第001章 龙胎初醒/);
    assert.doesNotMatch(txtBody, /旧稿不应导出/, 'superseded draft must never appear in book export');
    assert.doesNotMatch(txtBody, /内部流水线产物/, 'pipeline artifact must never appear in book export');
    assert.ok(txtExport.savedPath && existsSync(txtExport.savedPath), 'saveToProject writes into <root>/导出/');

    // Saving into <root>/导出/ must NOT pollute project chapter/outline stats
    const infoAfterExport = readLocalContent(dir).projectInfo;
    assert.equal(infoAfterExport.chapterCount, 4);

    // Markdown export with partial chapter range
    const mdExport = exportProjectBook(dir, {
      projectId: owner.projectId,
      format: 'md',
      fromChapter: 2,
      toChapter: 3
    });
    assert.equal(mdExport.chapterCount, 2);
    assert.deepEqual(mdExport.chapters.map(c => c.chapter), [2, 3]);
    assert.match(mdExport.filename, /第2-3章\.md$/);
    const mdBody = mdExport.buffer.toString('utf8');
    assert.match(mdBody, /^---\ntitle: /);
    assert.match(mdBody, /## 第002章 残碑试锋/);
    assert.match(mdBody, /## 第003章 青云引路/);
    assert.doesNotMatch(mdBody, /龙胎初醒/);

    // EPUB 3 export + strict OCF ZIP structure & XML escaping verification
    const epubExport = exportProjectBook(dir, {
      projectId: owner.projectId,
      format: 'epub',
      author: '测试作者'
    });
    assert.equal(epubExport.mime, 'application/epub+zip');
    const entries = parseZipEntries(epubExport.buffer);
    assert.equal(entries[0].name, 'mimetype', 'EPUB OCF requires mimetype as the first ZIP entry');
    assert.equal(entries[0].method, 0, 'EPUB mimetype must be stored uncompressed (method 0)');
    assert.equal(entries[0].extraLen, 0, 'EPUB mimetype must have zero extra field');
    assert.equal(entries[0].text, 'application/epub+zip');

    const entryMap = new Map(entries.map(e => [e.name, e.text]));
    assert.ok(entryMap.has('META-INF/container.xml'));
    assert.ok(entryMap.has('OEBPS/content.opf'));
    assert.ok(entryMap.has('OEBPS/nav.xhtml'));
    assert.ok(entryMap.has('OEBPS/toc.ncx'));
    assert.ok(entryMap.has('OEBPS/chapter-0001.xhtml'));
    assert.ok(entryMap.has('OEBPS/chapter-0004.xhtml'));
    assert.match(entryMap.get('OEBPS/nav.xhtml'), /第001章 龙胎初醒/);
    const ch2Xhtml = entryMap.get('OEBPS/chapter-0002.xhtml');
    assert.match(ch2Xhtml, /&amp;/, 'ampersand must be XML escaped');
    assert.match(ch2Xhtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/, 'raw script tags must be XML escaped');

    // Cross-project ownership check
    assert.throws(() => exportProjectBook(dir, {
      projectId: '00000000-0000-0000-0000-000000000000',
      format: 'txt'
    }), /project|项目|归属|UUID|不匹配/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cleanChapterForBookExport strips frontmatter and duplicate chapter headings cleanly', () => {
  const cleaned = cleanChapterForBookExport([
    '---',
    'title: 第005章 寒梅',
    '---',
    '',
    '# 第005章 寒梅',
    '',
    '第一段正文。',
    '',
    '第二段正文。'
  ].join('\n'), 5);
  assert.equal(cleaned.title, '第005章 寒梅');
  assert.deepEqual(cleaned.paragraphs, ['第一段正文。', '第二段正文。']);
  assert.equal(formatBookAsTxt({ title: '测试', chapters: [cleaned] }).includes('　　第一段正文。'), true);
  assert.equal(formatBookAsMarkdown({ title: '测试', chapters: [cleaned] }).includes('## 第005章 寒梅'), true);
  assert.ok(buildBookEpubBuffer({ title: '测试', chapters: [cleaned] }).length > 500);
});

test('server and frontend wire P2 interactive relationship graph and full-book export controls', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(server, /url\.pathname === '\/api\/webnovel\/relationship-graph'/);
  assert.match(server, /url\.pathname === '\/api\/project\/export-book'/);

  for (const id of [
    'relGraphChapterInput',
    'loadRelationshipGraph',
    'relGraphCanvas',
    'relGraphInspector',
    'bookExportBar',
    'exportBookTxt',
    'exportBookMd',
    'exportBookEpub',
    'bookExportSaveToProject'
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `public/index.html must expose #${id}`);
  }
  assert.match(html, /data-graph-tab="network"/);
  assert.match(app, /\/api\/webnovel\/relationship-graph/);
  assert.match(app, /\/api\/project\/export-book/);
  assert.match(app, /mountRelationshipGraphSvg/);
});
