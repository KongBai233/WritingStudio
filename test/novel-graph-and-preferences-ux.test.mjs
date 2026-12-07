import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import {
  buildWebnovelObsidianRelationshipOverview,
  buildWebnovelObsidianRelationshipPage,
  runWebnovelQuery
} from '../lib.mjs';

function createRealisticWritingStudioProject() {
  const dir = mkdtempSync(join(tmpdir(), 'writing-studio-graph-cleanup-'));
  mkdirSync(join(dir, '.writing-studio', 'memory'), { recursive: true });
  mkdirSync(join(dir, '立项'), { recursive: true });
  mkdirSync(join(dir, '大纲'), { recursive: true });
  mkdirSync(join(dir, '故事设定'), { recursive: true });
  mkdirSync(join(dir, '规格'), { recursive: true });
  mkdirSync(join(dir, '评审'), { recursive: true });
  mkdirSync(join(dir, '小说_故事', '第003章'), { recursive: true });
  mkdirSync(join(dir, '小说_故事', '第004章'), { recursive: true });

  writeFileSync(join(dir, '大纲', '故事大纲.md'), [
    '# 《武魂：华夏英魂》长篇故事总纲',
    '## 1. 基本定位',
    '- **题材**：东方玄幻。',
    '## 4. 主角驱动',
    '- **外在目标**：',
    '  1. 短期：废除退婚。',
    '  2. 长期：探究武魂大陆真相。'
  ].join('\n'));

  writeFileSync(join(dir, '故事设定', '故事设定.md'), [
    '一、 核心设定与世界观',
    '武魂体系：人人皆有武魂。',
    '金手指：华夏武魂系统',
    '觉醒机制：主角林逸（姓名可自定义）穿越后激活武神躯。',
    '二、 人物设定与成长主线',
    '主角：林逸',
    '前世：985高材生。',
    '今生：穿越成同名废材少年，在家族备受欺凌。',
    '三、 分卷剧情脉络',
    '第一卷：潜龙在渊（1-100章）',
    '成长：进入学院，获得指点。'
  ].join('\n'));

  // Pipeline internal stage dumps that previously polluted entities and project title
  writeFileSync(join(dir, '立项', '第004章-立项-pipeline-2026-12-06T12-11-51-798Z-1dca1c.md'), [
    '# 第004章立项',
    '核心道具：《华夏诗魂录》',
    '本章功能：建立天才班竞争格局。',
    '当前目标：通过分班赛。',
    '当前位置：青云宗演武场。',
    '陈默提出挑战：检验林逸心境。'
  ].join('\n'));

  writeFileSync(join(dir, '大纲', '第004章-架构-pipeline-2026-12-06T12-11-51-798Z-1dca1c.md'), [
    '# 第004章架构',
    '本章操作：强化压迫感。',
    '本章内在推进：林逸摆脱蛮力对抗。',
    '本章外在目标：稳住特招资格。',
    '本章主要转折：赵凌云亮出白虎武魂。',
    '当前剧情起点：刚入天才班。'
  ].join('\n'));

  writeFileSync(join(dir, '规格', '第004章-章纲-pipeline-2026-12-06T12-11-51-798Z-1dca1c.md'), [
    '# 第004章章纲',
    '{"scenes":[{"id":"S006","outcome":"林逸倒地，赵凌云收起武魂。","goal":"通过苏清歌的视角侧面烘托主角。"}]}'
  ].join('\n'));

  writeFileSync(join(dir, '规格', '第001章.yaml'), [
    '章节号: "001"',
    '章节名: "龙胎初醒"',
    '新出场角色:',
    '  - 林逸（主角）',
    '  - 家族长老（反派/背景板）',
    '  - 未婚妻代表（反派）'
  ].join('\n'));

  writeFileSync(join(dir, '规格', '第003章.yaml'), [
    '章节号: "003"',
    '章节名: "青云引路"',
    '核心事件:',
    '  - 老学究陈默指点林逸，赠与教程',
    '新出场角色:',
    '  - 陈默（老师/神秘人）'
  ].join('\n'));

  writeFileSync(join(dir, '规格', '第004章.yaml'), [
    '章节号: "004"',
    '章节名: "天才班风波"',
    '核心事件:',
    '  - 林逸遭遇首席弟子赵凌云的挑衅，双方剑光与白虎对峙',
    '  - 苏清歌在高台旁观林逸与赵凌云交锋',
    '新出场角色:',
    '  - 赵凌云（宿敌/首席）',
    '  - 苏清歌（女主）'
  ].join('\n'));

  // Future chapter spec — must NOT leak when querying Chapter 4
  writeFileSync(join(dir, '规格', '第005章.yaml'), [
    '章节号: "005"',
    '章节名: "寒梅与剑"',
    '核心事件:',
    '  - 苏清歌主动找林逸切磋，林逸发现苏清歌因家族压力长期压抑情感',
    '新出场角色:',
    '  - 秦九幽（未来反派）'
  ].join('\n'));

  writeFileSync(join(dir, '.writing-studio', 'memory', '第003章-沉淀-pipeline-2026-12-06T12-03-39-319Z-fa604f.md'), [
    '# 第003章沉淀',
    '',
    JSON.stringify({
      chapter: 3,
      summary: '老学究陈默在考核中指点林逸以意境震碎试金石，成为林逸的引路人。',
      characterChanges: [
        '林逸：获得青云宗特招资格。',
        '陈默：作为神秘导师指点林逸。',
        '执事：对林逸从轻视转为敬畏。'
      ],
      characterStates: [
        { character: '林逸', status: '获得特招名额', location: '青云宗山门' },
        { character: '陈默', status: '约定三日后在静心院见林逸', location: '青云宗山门' }
      ],
      knowledgeStates: [
        { character: '读者', knows: '系统上限提升至15%' }
      ]
    }, null, 2)
  ].join('\n'));

  writeFileSync(join(dir, '小说_故事', '第003章', '第003章.md'), [
    '# 第003章 青云引路',
    '陈默指点林逸放下杀气，林逸依照导师点拨震碎意境石。'
  ].join('\n'));

  // Older + newer saved snapshots of Chapter 4
  const olderCh4 = join(dir, '小说_故事', '第004章', '第004章.md');
  const newerCh4 = join(dir, '小说_故事', '第004章', 'chapter-2026-12-06T13-15-32-611Z-7fjv2t.md');
  writeFileSync(olderCh4, '# 第004章 旧稿\n林逸站在台下。');
  writeFileSync(newerCh4, [
    '# 第004章 天才班风波',
    '高台上首席弟子赵凌云冷眼挑衅林逸，双方在演武场正面对峙。',
    '林逸牢记陈默指点的法子，沉心引动青莲剑光硬撼白虎威压。',
    '高台阴影处，苏清歌静静注视着林逸倒下的姿态，眼神复杂。'
  ].join('\n'));
  const oldTime = new Date('2026-12-06T12:00:00Z');
  const newTime = new Date('2026-12-06T13:15:32Z');
  utimesSync(olderCh4, oldTime, oldTime);
  utimesSync(newerCh4, newTime, newTime);

  return dir;
}

test('local-compatible query resolves protagonist alias, excludes pipeline/future noise, and formats clean evidence', async () => {
  const dir = createRealisticWritingStudioProject();
  try {
    const query = await runWebnovelQuery(dir, '主角关系', { chapter: 4 });
    assert.equal(query.ok, true);
    assert.equal(query.fallback, false);
    assert.equal(query.entity, '林逸');
    assert.equal(query.result?.data?.entity_id, '林逸');
    assert.equal(query.projectInfo?.projectName, '武魂：华夏英魂');

    const relationships = query.result?.data?.relationships || [];
    const targets = relationships.map(item => item.target);
    assert.ok(targets.includes('陈默'), `expected 陈默 in ${JSON.stringify(targets)}`);
    assert.ok(targets.includes('赵凌云'), `expected 赵凌云 in ${JSON.stringify(targets)}`);
    assert.ok(targets.includes('苏清歌'), `expected 苏清歌 in ${JSON.stringify(targets)}`);

    for (const forbidden of ['林逸', '长期', '成长', '第一卷', '武魂体系', '金手指', '前世', '家族长老', '未婚妻代表', '执事', '秦九幽']) {
      assert.ok(!targets.includes(forbidden), `must not include noisy/self/future entity: ${forbidden}`);
    }

    assert.equal(relationships.find(item => item.target === '陈默')?.relation, '师徒');
    assert.equal(relationships.find(item => item.target === '赵凌云')?.relation, '敌对');

    const serialized = JSON.stringify(relationships);
    assert.doesNotMatch(serialized, /第005章\.yaml/, 'chapter 4 query must not leak chapter 5 spec');
    assert.doesNotMatch(serialized, /章纲-pipeline-/, 'query evidence must exclude raw pipeline stage dumps');
    assert.doesNotMatch(serialized, /"scenes":/, 'query evidence must not dump raw JSON');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Obsidian relationship overview excludes pipeline field headings and future chapter characters', async () => {
  const dir = createRealisticWritingStudioProject();
  try {
    const overview = await buildWebnovelObsidianRelationshipOverview(dir, { chapter: 4 });
    assert.equal(overview.ok, true);
    assert.equal(overview.fallback, false);
    assert.equal(overview.overviewPage?.noteTitle, '武魂：华夏英魂 全书人物关系总览');

    const entities = (overview.characterPages || []).map(page => page.entity).sort();
    assert.deepEqual(entities, ['林逸', '苏清歌', '赵凌云', '陈默']);

    const page = await buildWebnovelObsidianRelationshipPage(dir, { chapter: 4, query: '主角关系' });
    assert.equal(page.ok, true);
    assert.equal(page.entity, '林逸');
    assert.equal(page.noteTitle, '林逸 关系链路');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bridge tag row CSS has valid flex layout and pill styling for query and overview chips', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.bridgeTagRow\{display:f\}/, 'truncated bridgeTagRow CSS rule must be fixed');
  assert.match(css, /\.bridgeTagRow\{[^}]*display:flex;[^}]*flex-wrap:wrap;[^}]*gap:/);
  assert.match(css, /\.bridgeTag\{[^}]*display:inline-flex;[^}]*border-radius:/);
});

test('frontend persists and restores rhythmProfile and stageMaxAttempts author preferences across reloads', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = app.indexOf('const NOVEL_AUTHOR_PREF_KEYS =');
  const end = app.indexOf('function restoreNovelPipelineInputs(');
  assert.ok(start >= 0 && end > start, 'author preference helpers must exist in public/app.js');

  const store = new Map();
  const synced = [];
  const listeners = new Map();
  const makeSelect = (id, initial) => ({
    id,
    value: initial,
    addEventListener(event, fn) {
      listeners.set(`${id}:${event}`, fn);
    }
  });
  const elements = {
    rhythmProfile: makeSelect('rhythmProfile', 'connected'),
    stageMaxAttempts: makeSelect('stageMaxAttempts', '2')
  };

  const api = runInNewContext(`${app.slice(start, end)}\n({
    loadNovelAuthorPreferences,
    saveNovelAuthorPreferences,
    applyNovelAuthorPreferences,
    bindNovelAuthorPreferenceControls,
    resolveRestoredNovelRhythmProfile,
    resolveRestoredNovelStageMaxAttempts
  })`, {
    $: id => elements[id] || null,
    syncCustomSelect: el => synced.push(`${el.id}=${el.value}`),
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value))
    }
  });

  api.bindNovelAuthorPreferenceControls();
  elements.rhythmProfile.value = 'balanced';
  listeners.get('rhythmProfile:change')();
  elements.stageMaxAttempts.value = '4';
  listeners.get('stageMaxAttempts:change')();

  assert.equal(store.get('writingStudio.pref.rhythmProfile'), 'balanced');
  assert.equal(store.get('writingStudio.pref.stageMaxAttempts'), '4');

  // Simulate fresh reload with HTML defaults
  elements.rhythmProfile.value = 'connected';
  elements.stageMaxAttempts.value = '2';
  synced.length = 0;
  api.applyNovelAuthorPreferences();

  assert.equal(elements.rhythmProfile.value, 'balanced');
  assert.equal(elements.stageMaxAttempts.value, '4');
  assert.deepEqual(synced, ['rhythmProfile=balanced', 'stageMaxAttempts=4']);

  // Restoring an active pipeline uses its explicit values, while legacy pipelines fall back to saved prefs
  assert.equal(api.resolveRestoredNovelRhythmProfile({ rhythmProfile: 'punchy' }, {}), 'punchy');
  assert.equal(api.resolveRestoredNovelRhythmProfile({}, {}), 'balanced');
  assert.equal(api.resolveRestoredNovelStageMaxAttempts({ stageMaxAttempts: 3 }, {}), '3');
  assert.equal(api.resolveRestoredNovelStageMaxAttempts({}, {}), '4');

  // Corrupt localStorage values are safely ignored
  store.set('writingStudio.pref.rhythmProfile', 'invalid-mode');
  store.set('writingStudio.pref.stageMaxAttempts', '99');
  assert.deepEqual({ ...api.loadNovelAuthorPreferences() }, { rhythmProfile: '', stageMaxAttempts: '' });
  assert.equal(api.resolveRestoredNovelRhythmProfile({}, {}), 'connected');
  assert.equal(api.resolveRestoredNovelStageMaxAttempts({}, {}), '2');

  // Startup wiring & save-on-create hooks
  assert.match(app, /initCustomSelects\(\);\s*applyNovelAuthorPreferences\(\);\s*bindNovelAuthorPreferenceControls\(\);/);
  assert.match(app, /async function createRealNovelPipeline\(\)\s*\{\s*saveNovelAuthorPreferences\(\);/);
});
