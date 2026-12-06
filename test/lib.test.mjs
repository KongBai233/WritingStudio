import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPrompt, scoreText, extractSkillMetadata, discoverWritingSkills, loadSelectedWritingSkillInstructions, DEFAULT_SKILLS, saveHistoryTask, listHistoryTasks, readHistoryTask, buildContinuationInput, readLocalContent, createHermesPromptBundle, validateOpenAICompatibleConfig, formatLLMApiError, normalizeModelProfilesConfig, normalizeNovelWorkflowPreferencesConfig, upsertModelProfile, selectModelProfile, removeModelProfile, reorderModelProfiles, callConfiguredApis, testOpenAICompatibleConnection, buildExistingChapterOptimizationInput, runWebnovelPreflight, runWebnovelContext, runWebnovelQuery, runWebnovelReview, buildWebnovelObsidianRelationshipPage, buildWebnovelObsidianRelationshipOverview } from '../lib.mjs';
import * as writingLib from '../lib.mjs';

test('scoreText returns 0-100 score with dimension scores and suggestions', () => {
  const result = scoreText('这是一个开头。它提出了清晰的问题，并给出具体例子。最后总结行动建议。'.repeat(20), 'article');
  assert.ok(result.total >= 0 && result.total <= 100);
  assert.equal(typeof result.dimensions.structure, 'number');
  assert.ok(Array.isArray(result.suggestions));
});

test('scoreText measures novel length against the requested target', () => {
  const text = '字'.repeat(2650);
  const legacy = scoreText(text, 'novel');
  const targeted = scoreText(text, 'novel', 8000);

  assert.ok(targeted.dimensions.length < 50);
  assert.ok(targeted.dimensions.length < legacy.dimensions.length);
});

test('buildPrompt includes mode, selected skills, user brief, source and scoring request', () => {
  const prompt = buildPrompt({
    taskType: 'create',
    genre: 'wechat',
    title: 'AI 工具趋势',
    brief: '写一篇公众号文章',
    sourceText: '参考资料',
    selectedSkills: ['wechat-article-pro', 'humanizer-zh'],
    targetLength: '3000',
    tone: '自然、犀利',
    audience: '创业者',
    rubric: '洞察、可读性'
  });
  assert.match(prompt, /wechat-article-pro/);
  assert.match(prompt, /写一篇公众号文章/);
  assert.match(prompt, /自动评分/);
});

test('extractSkillMetadata parses YAML frontmatter name and description', () => {
  const md = '---\nname: blog-writer-cn\ndescription: 中文技术博客写作\n---\n# body';
  const meta = extractSkillMetadata(md, '/tmp/blog-writer-cn/SKILL.md');
  assert.equal(meta.name, 'blog-writer-cn');
  assert.equal(meta.description, '中文技术博客写作');
});

test('loadSelectedWritingSkillInstructions deduplicates and reads only allowed installed skills', () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-selected-skills-'));
  try {
    const continuityPath = join(root, 'continuity-guardian.md');
    const cinematicPath = join(root, 'chapter-writer-cinematic.md');
    writeFileSync(continuityPath, '---\r\nname: continuity-guardian\r\n---\r\n# Continuity Guardian\r\nKeep canon stable.\r\n');
    writeFileSync(cinematicPath, '---\nname: chapter-writer-cinematic\n---\n# Chapter Writer Cinematic\nWrite scenes.\n');
    const discovered = [
      { name: 'continuity-guardian', runName: 'continuity-guardian', installed: true, path: continuityPath },
      { name: 'chapter-writer-cinematic', runName: 'chapter-writer-cinematic', installed: true, path: cinematicPath }
    ];

    const bundle = loadSelectedWritingSkillInstructions(
      ['continuity-guardian', 'continuity-guardian', 'chapter-writer-cinematic', 'not-allowed'],
      discovered,
      { allowedNames: ['continuity-guardian', 'chapter-writer-cinematic'] }
    );

    assert.deepEqual(bundle.names, ['continuity-guardian', 'chapter-writer-cinematic']);
    assert.match(bundle.instructions, /# Continuity Guardian/);
    assert.match(bundle.instructions, /# Chapter Writer Cinematic/);
    assert.doesNotMatch(bundle.instructions, /\r/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('discoverWritingSkills includes project-local Hermes skills', () => {
  const home = mkdtempSync(join(tmpdir(), 'writing-skills-home-'));
  const projectRoot = mkdtempSync(join(tmpdir(), 'writing-skills-project-'));
  try {
    const skillDir = join(projectRoot, '.hermes', 'skills', 'chapter-writer-cinematic');
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, 'SKILL.md'), [
      '---',
      'name: chapter-writer-cinematic',
      'description: Use when writing vivid novel chapters with scene conflict and character motivation.',
      '---',
      '# Chapter Writer Cinematic'
    ].join('\n'));

    const skills = discoverWritingSkills(home, { projectRoot });
    const installed = skills.find(skill => skill.name === 'chapter-writer-cinematic');
    assert.equal(installed?.installed, true);
    assert.equal(installed?.runName, 'chapter-writer-cinematic');
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(projectRoot, { recursive: true, force: true });
  }
});

test('default recommended skills include focused fiction craft skills', () => {
  for (const name of ['long-novel-architect', 'chapter-writer-cinematic', 'continuity-guardian', 'webnovel-pacing-doctor', 'style-humanizer-fiction', 'chapter-revision-editor']) {
    assert.ok(DEFAULT_SKILLS.includes(name), `${name} should be recommended by default`);
  }
});

test('missing recommended skills expose useful placeholder metadata', () => {
  const home = mkdtempSync(join(tmpdir(), 'writing-skills-empty-home-'));
  const projectRoot = mkdtempSync(join(tmpdir(), 'writing-skills-empty-project-'));
  try {
    const skills = discoverWritingSkills(home, { projectRoot });
    const missing = skills.find(skill => skill.name === 'wechat-article-pro');
    assert.equal(missing?.installed, false);
    assert.equal(missing?.source, 'recommended');
    assert.match(missing?.description || '', /公众号|微信|深度文/);
    assert.match(missing?.status || '', /未导入|未安装/);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(projectRoot, { recursive: true, force: true });
  }
});


test('LLM API config validation rejects Chinese prompt pasted into API key before fetch headers', () => {
  assert.throws(
    () => validateOpenAICompatibleConfig({ baseUrl: 'https://newapi.omgteam.me/v1', apiKey: '现在你是一个专业写作助手', model: 'gpt-5.4' }),
    /API Key 填写有误.*中文或空格/
  );
});

test('LLM API errors summarize Cloudflare 504 HTML instead of dumping the full page', () => {
  const html = '<!DOCTYPE html><html><head><title>omgteam.me | 504: Gateway time-out</title></head><body><h1>Gateway time-out</h1><span>Host</span><span>Error</span><p>Cloudflare Ray ID: abc</p></body></html>';
  const message = formatLLMApiError(504, html, 'https://newapi.omgteam.me/v1/chat/completions');
  assert.match(message, /LLM API 504/);
  assert.match(message, /网关超时|Gateway time-out/);
  assert.match(message, /newapi\.omgteam\.me/);
  assert.match(message, /换一个模型|稍后重试|缩短输入/);
  assert.doesNotMatch(message, /<!DOCTYPE html>/);
  assert.ok(message.length < 500);
});

test('API connection test sends a lightweight OpenAI-compatible request', async () => {
  const calls = [];
  const result = await testOpenAICompatibleConnection({
    baseUrl: 'https://api.example.com/v1/',
    apiKey: 'sk-test',
    model: 'test-model'
  }, async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      async json() {
        return { choices: [{ message: { content: 'pong' } }] };
      }
    };
  });

  assert.equal(result.ok, true);
  assert.equal(result.model, 'test-model');
  assert.equal(result.output, 'pong');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.example.com/v1/chat/completions');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sk-test');
  const payload = JSON.parse(calls[0].options.body);
  assert.equal(payload.model, 'test-model');
  assert.equal(payload.temperature, 0);
  assert.equal(payload.max_tokens, 8);
  assert.equal(payload.messages[0].content, 'ping');
});

test('OpenAI-compatible generation forwards an explicit output token budget', async () => {
  let payload = null;
  const output = await writingLib.callOpenAICompatible({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test',
    model: 'test-model',
    prompt: '生成完整总纲'
  }, {
    maxTokens: 16000,
    requester: async (_url, options) => {
      payload = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        async json() {
          return { choices: [{ message: { content: '总纲结果' } }] };
        }
      };
    }
  });

  assert.equal(output, '总纲结果');
  assert.equal(payload.max_tokens, 16000);
});

test('OpenAI-compatible generation rejects reasoning-only responses instead of returning the API envelope', async () => {
  await assert.rejects(
    writingLib.callOpenAICompatible({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test',
      model: 'reasoning-model',
      prompt: '生成正文'
    }, {
      requester: async () => ({
        ok: true,
        status: 200,
        async json() {
          return {
            choices: [{
              finish_reason: 'length',
              message: {
                content: '',
                reasoning_content: '内部推理和未完成草稿'
              }
            }]
          };
        }
      })
    }),
    error => /未返回可用的最终文本/.test(error.message)
      && /finish_reason=length/.test(error.message)
      && !/内部推理和未完成草稿/.test(error.message)
  );
});

test('OpenAI-compatible generation reads text from structured message content', async () => {
  const output = await writingLib.callOpenAICompatible({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test',
    model: 'structured-content-model',
    prompt: '生成正文'
  }, {
    requester: async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          choices: [{
            message: {
              content: [
                { type: 'text', text: '第一段' },
                { type: 'text', text: '第二段' }
              ]
            }
          }]
        };
      }
    })
  });

  assert.equal(output, '第一段第二段');
});

test('discoverOpenAICompatibleModels fetches, cleans, deduplicates and sorts model ids without requiring Model', async () => {
  const calls = [];
  assert.equal(typeof writingLib.discoverOpenAICompatibleModels, 'function');
  const models = await writingLib.discoverOpenAICompatibleModels({
    baseUrl: 'https://api.example.test/v1/',
    apiKey: 'sk-discovery'
  }, async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      async json() { return { data: [{ id: 'gpt-z' }, { id: ' gpt-a ' }, { id: 'gpt-a' }, { id: '' }, {}] }; }
    };
  });

  assert.deepEqual(models, ['gpt-a', 'gpt-z']);
  assert.equal(calls[0].url, 'https://api.example.test/v1/models');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sk-discovery');
});

test('discoverOpenAICompatibleModels reports safe authentication, unsupported endpoint and empty-list errors', async () => {
  const secret = 'sk-never-echo-this';
  const failingResponse = status => async () => ({
    ok: false,
    status,
    async text() { return status === 401 ? `invalid ${secret}` : '<html><title>Not Found</title></html>'; }
  });

  await assert.rejects(
    () => writingLib.discoverOpenAICompatibleModels({ baseUrl: 'https://api.example.test/v1', apiKey: secret }, failingResponse(401)),
    error => /API Key|权限/.test(error.message) && !error.message.includes(secret)
  );
  await assert.rejects(
    () => writingLib.discoverOpenAICompatibleModels({ baseUrl: 'https://api.example.test/v1', apiKey: secret }, failingResponse(404)),
    /不支持.*\/models|手动填写/
  );
  await assert.rejects(
    () => writingLib.discoverOpenAICompatibleModels({ baseUrl: 'https://api.example.test/v1', apiKey: secret }, async () => ({
      ok: true,
      status: 200,
      async json() { return { data: [{ id: '' }] }; }
    })),
    /未检测到可用模型/
  );
});

test('model profile config no longer injects a Hermes default model', () => {
  const normalized = normalizeModelProfilesConfig({
    modelProfiles: [
      { id: 'h', name: 'Hermes 默认模型', engine: 'hermes', provider: 'auto', model: 'local-default' },
      { id: 'api-main', name: '主 API', engine: 'api', baseUrl: 'https://api.example/v1', apiKey: 'sk-main', model: 'main-model' }
    ],
    currentProfileId: 'h'
  }, {
    hermesProfile: { id: 'hermes-current-default', name: 'Hermes 当前默认模型', engine: 'hermes', provider: 'auto', model: 'gpt-x' }
  });
  assert.equal(normalized.engine, 'api');
  assert.equal(normalized.currentProfileId, 'api-main');
  assert.deepEqual(normalized.modelProfiles.map(p => p.id), ['api-main']);
});

test('model profile config supports multiple LLM connections and current selection', () => {
  const legacy = {
    engine: 'api', provider: 'auto', model: 'gpt-5.4', baseUrl: 'https://newapi.omgteam.me/v1', apiKey: 'sk-live', temperature: 0.6
  };
  const normalized = normalizeModelProfilesConfig(legacy);
  assert.equal(normalized.currentProfileId, normalized.modelProfiles[0].id);
  assert.equal(normalized.modelProfiles[0].name, 'gpt-5.4');
  assert.equal(normalized.modelProfiles[0].baseUrl, 'https://newapi.omgteam.me/v1');
  assert.equal(normalized.modelProfiles[0].temperature, 0.6);

  const withSecond = upsertModelProfile(normalized, {
    name: 'DeepSeek V3', engine: 'api', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-deepseek', model: 'deepseek-chat', temperature: 0.7
  });
  assert.equal(withSecond.modelProfiles.length, 2);
  const second = withSecond.modelProfiles.find(p => p.name === 'DeepSeek V3');
  const selected = selectModelProfile(withSecond, second.id);
  assert.equal(selected.currentProfileId, second.id);
  assert.equal(selected.engine, 'api');
  assert.equal(selected.model, 'deepseek-chat');
  assert.equal(selected.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(selected.apiKey, 'sk-deepseek');
});

test('novel workflow preferences config normalizes persisted strategy templates', () => {
  const config = normalizeNovelWorkflowPreferencesConfig({
    novelWorkflowPreferences: {
      'long-novel-writer': {
        autoMountMode: 'manual',
        strategyTemplateKey: 'snapshot',
        stageStrategyOverrides: { init: 'brief', chapter: 'source', bad: 'invalid' },
        strategyTemplateSnapshot: {
          label: '我的快照',
          summary: '测试摘要',
          overrides: { init: 'brief', chapter: 'source', broken: 'oops' }
        }
      }
    }
  });
  assert.equal(config.novelWorkflowPreferences['long-novel-writer'].autoMountMode, 'manual');
  assert.equal(config.novelWorkflowPreferences['long-novel-writer'].strategyTemplateKey, 'snapshot');
  assert.equal(config.novelWorkflowPreferences['long-novel-writer'].stageStrategyOverrides.bad, 'default');
  assert.equal(config.novelWorkflowPreferences['long-novel-writer'].strategyTemplateSnapshot.overrides.broken, 'default');
});

test('model profile config can remove a profile while keeping a usable current profile', () => {
  const cfg = normalizeModelProfilesConfig({ modelProfiles: [
    { id: 'a', name: 'A', engine: 'api', baseUrl: 'https://a.example/v1', apiKey: 'sk-a', model: 'a' },
    { id: 'b', name: 'B', engine: 'api', baseUrl: 'https://b.example/v1', apiKey: 'sk-b', model: 'b' }
  ], currentProfileId: 'b' });
  const removed = removeModelProfile(cfg, 'b');
  assert.equal(removed.modelProfiles.length, 1);
  assert.equal(removed.currentProfileId, 'a');
  assert.equal(removed.model, 'a');
});

test('removing the final API clears its legacy connection mirror and disables model calls', async () => {
  const cfg = normalizeModelProfilesConfig({ modelProfiles: [
    { id: 'only', name: 'Only API', engine: 'api', provider: 'custom', baseUrl: 'https://only.example/v1', apiKey: 'sk-only', model: 'only-model', temperature: 0.4 }
  ], currentProfileId: 'only' });

  const removed = removeModelProfile(cfg, 'only');

  assert.deepEqual(removed.modelProfiles, []);
  assert.equal(removed.currentProfileId, '');
  assert.equal(removed.profileName || '', '');
  assert.equal(removed.provider, 'auto');
  assert.equal(removed.model, '');
  assert.equal(removed.baseUrl, '');
  assert.equal(removed.apiKey, '');
  assert.equal(removed.temperature, 0.7);
  await assert.rejects(
    () => callConfiguredApis(removed, 'should not run', () => 'unexpected'),
    /请先配置主 API/
  );
});

test('model profile config can reorder primary and backup API pool', () => {
  const cfg = normalizeModelProfilesConfig({ modelProfiles: [
    { id: 'a', name: 'A', engine: 'api', baseUrl: 'https://a.example/v1', apiKey: 'sk-a', model: 'a' },
    { id: 'b', name: 'B', engine: 'api', baseUrl: 'https://b.example/v1', apiKey: 'sk-b', model: 'b' },
    { id: 'c', name: 'C', engine: 'api', baseUrl: 'https://c.example/v1', apiKey: 'sk-c', model: 'c' }
  ], currentProfileId: 'b' });

  const moved = reorderModelProfiles(cfg, 'c', 'up');
  assert.deepEqual(moved.modelProfiles.map(p => p.id), ['a', 'c', 'b']);
  assert.equal(moved.currentProfileId, 'b');
  assert.equal(moved.model, 'b');

  const promoted = reorderModelProfiles(moved, 'c', 'up');
  assert.deepEqual(promoted.modelProfiles.map(p => p.id), ['c', 'a', 'b']);
  assert.equal(promoted.currentProfileId, 'c');
  assert.equal(promoted.model, 'c');

  const movedDown = reorderModelProfiles(promoted, 'a', 'down');
  assert.deepEqual(movedDown.modelProfiles.map(p => p.id), ['c', 'b', 'a']);
  assert.equal(movedDown.currentProfileId, 'c');
});

test('API pool falls back from primary API to backup API without using Hermes', async () => {
  const attempts = [];
  const output = await callConfiguredApis({
    modelProfiles: [
      { id: 'primary', name: '主 API', engine: 'api', baseUrl: 'https://primary.example/v1', apiKey: 'sk-primary', model: 'primary-model', temperature: 0.6 },
      { id: 'backup', name: '备用 API', engine: 'api', baseUrl: 'https://backup.example/v1', apiKey: 'sk-backup', model: 'backup-model', temperature: 0.4 },
      { id: 'legacy-hermes', name: 'Hermes 默认模型', engine: 'hermes', provider: 'auto', model: 'local-default' }
    ],
    currentProfileId: 'primary',
    model: 'primary-model',
    baseUrl: 'https://primary.example/v1',
    apiKey: 'sk-primary'
  }, '写一段测试内容', async (profile, prompt) => {
    attempts.push({ name: profile.name, model: profile.model, prompt });
    if (attempts.length === 1) throw new Error('primary unavailable');
    return `ok:${profile.model}`;
  });

  assert.equal(output, 'ok:backup-model');
  assert.deepEqual(attempts.map(item => item.name), ['主 API', '备用 API']);
  assert.equal(attempts[0].prompt, '写一段测试内容');
});

test('API pool forwards request options to profile invocations', async () => {
  const requestOptions = [];
  const output = await callConfiguredApis({
    modelProfiles: [
      { id: 'primary', name: 'Primary', engine: 'api', baseUrl: 'https://primary.example/v1', apiKey: 'sk-primary', model: 'primary-model' }
    ],
    currentProfileId: 'primary',
    model: 'primary-model',
    baseUrl: 'https://primary.example/v1',
    apiKey: 'sk-primary'
  }, 'long novel stage', async (_profile, _prompt, options) => {
    requestOptions.push(options);
    return 'ok';
  }, { timeoutMs: 600_000 });

  assert.equal(output, 'ok');
  assert.deepEqual(requestOptions, [{ timeoutMs: 600_000 }]);
});

test('saving API profiles keeps editable ids but omits them in create mode', () => {
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /lockedProfileIds/);
  assert.match(js, /id: creatingModelProfile \? undefined : \(selectedProfileId \|\| currentModelProfileId \|\| undefined\)/);
  assert.match(js, /if \(!modelProfiles\.some\(p => p\.id === selectedProfileId\)\) selectedProfileId = ''/);
});

test('frontend exposes multi model profile list and switching controls', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  for (const id of ['modelProfiles', 'profileName', 'addModelProfile', 'saveModelProfile', 'useModelProfile', 'deleteModelProfile']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(js, /reorderModelProfile/);
  assert.match(js, /data-profile-move="up"/);
  assert.match(js, /data-profile-move="down"/);
  assert.match(html, /已接入的大模型/);
  assert.match(js, /renderModelProfiles/);
  assert.match(js, /saveModelProfile/);
  assert.match(js, /useModelProfile/);
  assert.match(css, /\.modelProfiles/);
});
test('frontend ships a sci-fi holographic visual system', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

  assert.match(html, /Geist\+Mono/);
  assert.match(html, /holoShell/);
  assert.match(html, /orbitalScanner/);
  assert.match(css, /--neon-cyan:#00f5ff/);
  assert.match(css, /\.holoShell/);
  assert.match(css, /scanline/);
  assert.match(css, /conic-gradient/);
  assert.match(css, /clip-path:polygon/);
});

test('frontend provides long-novel quick action controls', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  for (const id of ['novelDock', 'novelWorkflowHub', 'novelWorkflowStatus', 'novelWorkflowProgress-long-novel-writer', 'novelWorkflowRecommendation-long-novel-generator', 'novelWorkflowArtifacts-long-novel-writer', 'novelWorkflowArtifacts-long-novel-generator', 'novelWorkflowAutoMountState-long-novel-writer', 'novelWorkflowAutoMountState-long-novel-generator', 'novelWorkflowHandoffLog-long-novel-writer', 'novelWorkflowHandoffLog-long-novel-generator', 'novelNextChapter', 'novelPolishChapter', 'novelExpandChapter', 'novelScoreReview']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /class="serialWorkflowShell"/);
  assert.match(html, /class="serialWorkflowSidebar"/);
  assert.match(html, /当前章节/);
  assert.match(html, /章节目标/);
  assert.match(html, /评审设置/);
  assert.match(html, /id="chapterLength"[^>]*value="8000"/);
  assert.match(html, /long-novel-writer/);
  assert.match(html, /long-novel-generator/);
  assert.match(html, /data-stage-chip="chapter"/);
  assert.match(html, /data-workflow-auto-mount="long-novel-writer"/);
  assert.match(js, /runNovelAction/);
  assert.match(js, /runNovelWorkflowStage/);
  assert.match(js, /updateNovelWorkflowTimeline/);
  assert.match(js, /saveNovelWorkflowArtifact/);
  assert.match(js, /applyNovelWorkflowAutoMount/);
  assert.match(js, /renderNovelWorkflowHandoffLog/);
  assert.match(js, /renderNovelWorkflowStrategyPanel/);
  assert.match(js, /applyNovelWorkflowStrategyTemplate/);
  assert.match(js, /captureNovelWorkflowStrategyTemplate/);
  assert.match(js, /data-workflow-stage-strategy/);
  assert.match(js, /novelAction/);
  assert.match(js, /const effectiveTargetLength = genre === 'novel' \? \(chapterLength \|\| \$\('targetLength'\)\.value\) : \$\('targetLength'\)\.value/);
  assert.match(css, /\.novelDock/);
  assert.match(css, /\.serialWorkflowShell/);
  assert.match(css, /\.serialWorkflowSidebar/);
  assert.match(css, /\.stageChip\.active/);
  assert.match(css, /\.novelWorkflowArtifactsBlock/);
  assert.match(css, /\.novelWorkflowAutoMountBar/);
  assert.match(css, /\.novelWorkflowHandoffLog/);
  assert.match(css, /\.novelWorkflowStrategyBlock/);
  assert.match(css, /\.novelWorkflowStrategyTemplates/);
});

test('frontend next chapter action advances chapter number before running', () => {
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(js, /function advanceChapterForNextAction/);
  assert.match(js, /action !== 'nextChapter'/);
  assert.match(js, /chapterNumber'\)\) \$\('chapterNumber'\)\.value = String\(next\)/);
  assert.match(js, /title'\)\.value = `第\$\{String\(next\)\.padStart\(3, '0'\)\}章`/);
  assert.match(js, /advanceChapterForNextAction\(action\)/);
});

test('buildPrompt includes long novel operation context when provided', () => {
  const prompt = buildPrompt({
    taskType: 'expand',
    genre: 'novel',
    title: '第十章 暗潮',
    novelAction: 'expandChapter',
    chapterNumber: '10',
    chapterGoal: '把主角和反派第一次正面对峙写得更有压迫感',
    targetLength: '5000',
    brief: '长篇玄幻小说'
  });

  assert.match(prompt, /长篇小说快捷操作：本章字数扩充/);
  assert.match(prompt, /当前章节：10/);
  assert.match(prompt, /章节目标：把主角和反派第一次正面对峙写得更有压迫感/);
});

test('native path picker script brings the chooser to the foreground with a topmost owner window', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(server, /TopMost = \$true/);
  assert.match(server, /ShowInTaskbar = \$false/);
  assert.match(server, /Opacity = 0/);
  assert.match(server, /StartPosition = 'CenterScreen'/);
  assert.match(server, /ShowDialog\(\$owner\)/);
});

test('native path picker resolves PowerShell for native Windows and WSL', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(server, /process\.platform === 'win32'/);
  assert.match(server, /process\.env\.SystemRoot \|\| process\.env\.WINDIR/);
  assert.match(server, /path\.win32\.join/);
  assert.match(server, /\/mnt\/c\/Windows\/System32\/WindowsPowerShell\/v1\.0\/powershell\.exe/);
});

test('frontend exposes native path picker controls for local import and save root', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  for (const id of ['pickLocalDirectory', 'pickLocalFile', 'pickChapterSaveRoot']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /选文件夹/);
  assert.match(html, /选文件/);
  assert.match(js, /requestNativePathPick/);
  assert.match(js, /pickLocalPath\('directory'\)/);
  assert.match(js, /pickLocalPath\('file'\)/);
  assert.match(js, /pickChapterSaveRoot/);
  assert.match(server, /\/api\/pick-path/);
  assert.match(server, /FolderBrowserDialog/);
  assert.match(server, /OpenFileDialog/);
  assert.match(css, /\.pathInputRow/);
});

test('readLocalContent separates planning context from generated chapter files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-new-project-context-'));
  try {
    mkdirSync(join(dir, '故事设定'), { recursive: true });
    mkdirSync(join(dir, '小说_故事', '第001章'), { recursive: true });
    writeFileSync(join(dir, '故事设定', '世界观.md'), '九州世界规则：武道境界、宗门和主角身世。');
    writeFileSync(join(dir, '小说_故事', '第001章', '第001章.md'), '这是一次错误生成的旧章节，不应进入新项目规划上下文。');

    const result = readLocalContent(dir);

    assert.match(result.planningContent, /九州世界规则/);
    assert.doesNotMatch(result.planningContent, /错误生成的旧章节/);
    assert.match(result.content, /错误生成的旧章节/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent does not descend into a nested novel project', () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-nested-project-isolation-'));
  try {
    mkdirSync(join(root, '.writing-studio'), { recursive: true });
    mkdirSync(join(root, '故事设定'), { recursive: true });
    writeFileSync(join(root, '故事设定', '武神.md'), 'WUSHEN PROJECT CANON');

    const nested = join(root, '参考资料', '问天项目');
    mkdirSync(join(nested, '.writing-studio'), { recursive: true });
    mkdirSync(join(nested, '故事设定'), { recursive: true });
    writeFileSync(join(nested, '故事设定', '问天.md'), 'WENTIAN NESTED PROJECT SECRET');

    const result = readLocalContent(root);

    assert.match(result.content, /WUSHEN PROJECT CANON/);
    assert.doesNotMatch(result.content, /WENTIAN NESTED PROJECT SECRET/);
    assert.equal(result.files.some(file => file.path.startsWith(nested)), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function validChapterSpecification(chapterNumber, event = '主角在危机中作出不可逆选择') {
  const label = String(chapterNumber).padStart(3, '0');
  return [
    `章节号: ${label}`,
    '章节名: 危机中的选择',
    '字数目标: 5000',
    '时间线: 当日黄昏',
    '地点: 林家前院',
    '核心事件:',
    `  - ${event}`,
    '章节卖点: 主角以明确代价完成反击',
    '节奏: 压迫后反击并揭示代价',
    '伏笔回收: []',
    '新出场角色: []',
    '实质进展: 主角失去退路并进入下一阶段冲突'
  ].join('\n');
}

test('inspectNovelProjectStructure requires all master outlines and exact chapter spec', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-structure-check-'));
  try {
    mkdirSync(join(dir, '故事设定'), { recursive: true });
    writeFileSync(join(dir, '故事设定', '故事设定.md'), '主角林逸在武魂大陆召唤华夏英魂。');

    assert.equal(typeof writingLib.inspectNovelProjectStructure, 'function');
    const missing = writingLib.inspectNovelProjectStructure(dir, 1);
    assert.equal(missing.ready, false);
    assert.deepEqual(missing.missing, ['outline', 'volumePlan', 'climaxMap', 'chapterSpec']);

    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '规格'), { recursive: true });
    writeFileSync(join(dir, '大纲', '故事大纲.md'), '# 故事大纲\n第一卷从受辱到学院立足。');
    writeFileSync(join(dir, '规格', '第001章.yaml'), validChapterSpecification(1, '林逸受辱后完成李白觉醒并反击'));

    const incompleteOutline = writingLib.inspectNovelProjectStructure(dir, '第001章');
    assert.equal(incompleteOutline.ready, false);
    assert.deepEqual(incompleteOutline.missing, ['volumePlan', 'climaxMap']);

    writeFileSync(join(dir, '大纲', '卷规划.md'), '# 卷规划\n第一卷末主角失去退路。');
    writeFileSync(join(dir, '大纲', '高潮点.md'), '# 高潮点\n卷末公开秘密并付出代价。');

    const ready = writingLib.inspectNovelProjectStructure(dir, '第001章');
    assert.equal(ready.ready, true);
    assert.deepEqual(ready.missing, []);
    assert.match(ready.context, /主角林逸/);
    assert.match(ready.context, /第一卷从受辱到学院立足/);
    assert.match(ready.context, /第一卷末主角失去退路/);
    assert.match(ready.context, /卷末公开秘密并付出代价/);
    assert.match(ready.context, /李白觉醒/);
    assert.equal(ready.targetLength, 5000);
    assert.equal(ready.files.outlines.length, 3);
    assert.match(ready.files.chapterSpec, /第001章\.yaml$/);

    mkdirSync(join(dir, '小说_故事', '第001章'), { recursive: true });
    writeFileSync(join(dir, '小说_故事', '第001章', '第001章.md'), '第一章正文：林逸在危机中召唤李白。');
    writeFileSync(join(dir, '规格', '第002章.yaml'), validChapterSpecification(2, '林逸承接李白觉醒后的追杀并付出代价'));
    const secondChapter = writingLib.inspectNovelProjectStructure(dir, 2);
    assert.equal(secondChapter.ready, true);
    assert.match(secondChapter.files.previousChapter, /小说_故事.*第001章\.md$/);
    assert.match(secondChapter.context, /第一章正文：林逸在危机中召唤李白/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('inspectNovelProjectStructure ignores nested or suffixed chapter spec files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-structure-nested-spec-'));
  try {
    mkdirSync(join(dir, '故事设定'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '规格', 'archive'), { recursive: true });
    writeFileSync(join(dir, '故事设定', '故事设定.md'), '主角林逸在武魂大陆召唤华夏英魂。');
    writeFileSync(join(dir, '大纲', '故事大纲.md'), '# 故事大纲\n第一卷从受辱到学院立足。');
    writeFileSync(join(dir, '大纲', '卷规划.md'), '# 卷规划\n第一卷末主角失去退路。');
    writeFileSync(join(dir, '大纲', '高潮点.md'), '# 高潮点\n卷末公开秘密并付出代价。');
    writeFileSync(join(dir, '规格', 'archive', '第001章.yaml'), '章节号: 001\n核心事件:\n  - 嵌套归档不能算正式规格');
    writeFileSync(join(dir, '规格', '第001章-章纲-pipeline.md'), '流水线章纲产物也不能算正式规格');

    const missingSpec = writingLib.inspectNovelProjectStructure(dir, 1);
    assert.equal(missingSpec.ready, false);
    assert.deepEqual(missingSpec.missing, ['chapterSpec']);
    assert.equal(missingSpec.files.chapterSpec, '');

    writeFileSync(join(dir, '规格', '第001章.yaml'), validChapterSpecification(1, '当前正式规格推动主角完成第一次反击'));
    const ready = writingLib.inspectNovelProjectStructure(dir, 1);
    assert.equal(ready.ready, true);
    assert.match(ready.files.chapterSpec, /规格.*第001章\.yaml$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('saveNovelProjectStructure writes allowed missing files without overwriting existing files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-structure-save-'));
  try {
    mkdirSync(join(dir, '大纲'), { recursive: true });
    writeFileSync(join(dir, '大纲', '故事大纲.md'), '用户已有大纲');
    const output = [
      '===FILE:大纲/故事大纲.md===',
      '# 故事大纲\n主角从家族受辱走向学院立足，并追查英魂代价的根源。',
      '===END_FILE===',
      '===FILE:大纲/卷规划.md===',
      '第一卷：主角被迫离乡，并在卷末失去退路。',
      '===END_FILE===',
      '===FILE:大纲/高潮点.md===',
      '卷末高潮：主角主动公开秘密，付出被宗门追捕的代价。',
      '===END_FILE===',
      '===FILE:规格/第001章.yaml===',
      validChapterSpecification(1, '林逸完成李白觉醒并确认力量必须付出记忆代价'),
      '===END_FILE==='
    ].join('\n');

    assert.equal(typeof writingLib.parseNovelStructureFiles, 'function');
    assert.equal(typeof writingLib.saveNovelProjectStructure, 'function');
    const parsed = writingLib.parseNovelStructureFiles(output);
    assert.deepEqual(parsed.map(file => file.relativePath), ['大纲/故事大纲.md', '大纲/卷规划.md', '大纲/高潮点.md', '规格/第001章.yaml']);

    const saved = writingLib.saveNovelProjectStructure(dir, output);
    assert.deepEqual(saved.written.map(file => file.relativePath), ['大纲/卷规划.md', '大纲/高潮点.md', '规格/第001章.yaml']);
    assert.deepEqual(saved.skipped.map(file => file.relativePath), ['大纲/故事大纲.md']);
    assert.equal(readFileSync(join(dir, '大纲', '故事大纲.md'), 'utf8'), '用户已有大纲');
    assert.match(readFileSync(join(dir, '大纲', '卷规划.md'), 'utf8'), /主角被迫离乡/);
    assert.match(readFileSync(join(dir, '大纲', '高潮点.md'), 'utf8'), /公开秘密/);
    assert.match(readFileSync(join(dir, '规格', '第001章.yaml'), 'utf8'), /李白觉醒/);

    assert.throws(() => writingLib.saveNovelProjectStructure(dir, '===FILE:正文/第001章.md===\n越界正文\n===END_FILE==='), /只允许写入大纲和章节规格/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('strict structure save rejects an incomplete model response before writing any file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-structure-strict-save-'));
  try {
    const partialOutput = [
      '===FILE:大纲/故事大纲.md===',
      '# 故事大纲\n主角从家族受辱走向学院立足，并追查英魂代价的根源。',
      '===END_FILE===',
      '===FILE:规格/第001章.yaml===',
      validChapterSpecification(1),
      '===END_FILE==='
    ].join('\n');

    assert.throws(
      () => writingLib.saveNovelProjectStructure(dir, partialOutput, {
        chapterNumber: 1,
        requiredChapterCount: 5,
        requireMasterOutline: true
      }),
      /结构输出不完整/
    );
    assert.equal(existsSync(join(dir, '大纲', '故事大纲.md')), false);
    assert.equal(existsSync(join(dir, '规格', '第001章.yaml')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('history tasks can be saved, previewed, read and continued', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-history-'));
  try {
    const saved = saveHistoryTask(dir, {
      input: { title: '第001章 寒灯', genre: 'novel', projectPath: dir, taskType: 'create', brief: '开篇', sourceText: '世界观资料'.repeat(40) },
      output: '第一章正文。主角在寒灯下发现旧书。'.repeat(40),
      score: { total: 86 },
      prompt: 'prompt text'
    });
    assert.match(saved.id, /^task-/);

    const list = listHistoryTasks(dir, 50, { projectPath: dir });
    assert.equal(list.length, 1);
    assert.equal(list[0].title, '第001章 寒灯');
    assert.equal(list[0].genre, 'novel');
    assert.equal(list[0].scoreTotal, 86);
    assert.ok(list[0].outputPreview.includes('第一章正文'));
    assert.ok(list[0].sourcePreview.length <= 220);

    const full = readHistoryTask(dir, saved.id);
    assert.equal(full.output, saved.output);

    const continued = buildContinuationInput(full, '继续优化人物心理和冲突', 'polish');
    assert.equal(continued.taskType, 'polish');
    assert.equal(continued.genre, 'novel');
    assert.match(continued.brief, /继续优化人物心理和冲突/);
    assert.match(continued.sourceText, /上次输出/);
    assert.match(continued.sourceText, /第一章正文/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent reads text files from a local directory for continuation context', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-content-'));
  try {
    mkdirSync(join(dir, 'chapters'));
    writeFileSync(join(dir, 'chapters', '001.md'), '第一章：寒灯照旧书');
    writeFileSync(join(dir, 'notes.txt'), '人物设定：主角擅长问天术');
    writeFileSync(join(dir, 'ignore.bin'), Buffer.from([0, 1, 2, 3]));

    const result = readLocalContent(dir, { maxBytes: 20000 });
    assert.equal(result.kind, 'directory');
    assert.equal(result.files.length, 2);
    assert.match(result.content, /文件：chapters\/001.md/);
    assert.match(result.content, /第一章：寒灯照旧书/);
    assert.match(result.content, /人物设定：主角擅长问天术/);
    assert.doesNotMatch(result.content, /ignore.bin/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent maps WSL /mnt/c temp paths back to Windows paths on native Windows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-wsl-mount-'));
  try {
    writeFileSync(join(dir, 'draft.md'), '跨环境路径读取测试');
    const asWslPath = dir.replace(/^([A-Za-z]):\\/, (_, drive) => `/mnt/${drive.toLowerCase()}/`).replace(/\\/g, '/');

    const result = readLocalContent(asWslPath, { maxBytes: 20000 });

    assert.equal(result.kind, 'directory');
    assert.match(result.content, /跨环境路径读取测试/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent infers form defaults from novel project preview', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-novel-defaults-'));
  try {
    mkdirSync(join(dir, '正文'));
    mkdirSync(join(dir, '设定'));
    writeFileSync(join(dir, '正文', '第001章_寒灯照旧书.md'), '第一章 寒灯照旧书\n主角发现命册。');
    writeFileSync(join(dir, '正文', '第002章_命册夜搜.md'), '第二章 命册夜搜\n衙役夜搜旧书楼。');
    writeFileSync(join(dir, '设定', '世界观.md'), '东方奇幻世界观：问天术、命册、旧书楼。');

    const result = readLocalContent(dir, { maxBytes: 20000 });
    assert.equal(result.suggestedInput.genre, 'novel');
    assert.equal(result.suggestedInput.taskType, 'expand');
    assert.match(result.suggestedInput.title, /第003章/);
    assert.equal(result.suggestedInput.targetLength, '8000');
    assert.match(result.suggestedInput.audience, /网文/);
    assert.match(result.suggestedInput.tone, /东方奇幻/);
    assert.match(result.suggestedInput.brief, /(?:继续创作|续写)/);
    assert.equal(result.suggestedInput.chapterNumber, '3');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent infers latest novel chapter from all file names even when content is truncated', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-novel-truncated-chapters-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    writeFileSync(join(dir, '设定', '世界观.md'), '东方奇幻世界观：问天术、命册、旧书楼。');
    for (let i = 1; i <= 14; i += 1) {
      const chapterDir = join(dir, '正文', '小说_故事', `第${String(i).padStart(3, '0')}章`);
      mkdirSync(chapterDir, { recursive: true });
      writeFileSync(join(chapterDir, `第${String(i).padStart(3, '0')}章.md`), `第${String(i).padStart(3, '0')}章\n` + '正文内容。'.repeat(3000));
      writeFileSync(join(chapterDir, `chapter-${i}.json`), JSON.stringify({ chapterNumber: i, title: `第${String(i).padStart(3, '0')}章` }));
    }

    const result = readLocalContent(dir, { maxBytes: 45000, maxFiles: 80 });
    assert.ok(result.truncated);
    assert.ok(result.files.some(f => f.relativePath.includes('第001章')));
    assert.ok(!result.files.some(f => f.relativePath.includes('第014章/第014章.md')), 'test fixture should reproduce content truncation before chapter 14 body is read');
    assert.equal(result.suggestedInput.genre, 'novel');
    assert.match(result.suggestedInput.title, /第015章/);
    assert.equal(result.suggestedInput.chapterNumber, '15');
    assert.match(result.suggestedInput.brief, /第015章/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent infers form defaults from article draft preview', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-article-defaults-'));
  try {
    const file = join(dir, 'AI创业者如何用Agent做增长_公众号草稿.md');
    writeFileSync(file, '# AI 创业者如何用 Agent 做增长\n目标读者：AI 创业者、产品经理\n风格：自然、有洞察、少 AI 味\n这是一篇公众号深度文草稿。');

    const result = readLocalContent(file, { maxBytes: 20000 });
    assert.equal(result.suggestedInput.genre, 'wechat');
    assert.equal(result.suggestedInput.taskType, 'polish');
    assert.equal(result.suggestedInput.title, 'AI 创业者如何用 Agent 做增长');
    assert.equal(result.suggestedInput.targetLength, '2500');
    assert.match(result.suggestedInput.audience, /AI 创业者/);
    assert.match(result.suggestedInput.tone, /自然/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent detects webnovel-writer project status and story-system metadata', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-webnovel-project-'));
  try {
    mkdirSync(join(dir, '.webnovel'), { recursive: true });
    mkdirSync(join(dir, '.story-system', 'commits'), { recursive: true });
    mkdirSync(join(dir, '.story-system', 'reviews'), { recursive: true });
    mkdirSync(join(dir, '.story-system', 'events'), { recursive: true });
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '设定集'), { recursive: true });
    writeFileSync(join(dir, '.webnovel', 'state.json'), JSON.stringify({ currentChapter: 12 }, null, 2));
    writeFileSync(join(dir, '.story-system', 'MASTER_SETTING.json'), JSON.stringify({ book_name: '百家问天' }, null, 2));
    writeFileSync(join(dir, '.story-system', 'commits', 'chapter_012.commit.json'), JSON.stringify({ status: 'accepted' }, null, 2));
    writeFileSync(join(dir, '.story-system', 'reviews', 'chapter_012.review.json'), JSON.stringify({ ok: true }, null, 2));
    writeFileSync(join(dir, '.story-system', 'events', 'chapter_012.events.json'), JSON.stringify({ ok: true }, null, 2));
    writeFileSync(join(dir, '正文', '第012章 风起书楼.md'), '第012章 风起书楼\n风起于旧书楼。');
    writeFileSync(join(dir, '大纲', '总纲.md'), '# 总纲');
    writeFileSync(join(dir, '设定集', '世界观.md'), '# 世界观');

    const result = readLocalContent(dir, { maxBytes: 20000 });
    assert.equal(result.projectInfo?.kind, 'novel');
    assert.equal(result.projectInfo?.adapter, 'webnovel-writer');
    assert.equal(result.projectInfo?.sourceLayout, 'webnovel-writer');
    assert.equal(result.projectInfo?.capabilities?.context, true);
    assert.equal(result.projectInfo?.capabilities?.query, true);
    assert.equal(result.projectInfo?.capabilities?.review, true);
    assert.equal(result.projectInfo?.capabilities?.obsidian, true);
    assert.equal(result.projectInfo?.projectName, '百家问天');
    assert.equal(result.projectInfo?.mainlineReady, true);
    assert.equal(result.projectInfo?.latestChapter, 12);
    assert.equal(result.projectInfo?.chapterCount, 1);
    assert.equal(result.projectInfo?.outlineCount, 1);
    assert.equal(result.projectInfo?.settingCount, 1);
    assert.equal(result.projectInfo?.commitCount, 1);
    assert.equal(result.projectInfo?.reviewCount, 1);
    assert.equal(result.projectInfo?.eventCount, 1);
    assert.equal(result.suggestedInput.chapterNumber, '13');
    assert.match(result.suggestedInput.title, /第013章/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('standard webnovel runtime capabilities remain available before local novel resources exist', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-empty-webnovel-project-'));
  try {
    mkdirSync(join(dir, '.webnovel'), { recursive: true });
    writeFileSync(join(dir, '.webnovel', 'state.json'), '{}');
    writeFileSync(join(dir, 'README.md'), '# 待初始化项目');

    const result = readLocalContent(dir, { maxBytes: 20000 });

    assert.equal(result.projectInfo?.adapter, 'webnovel-writer');
    assert.deepEqual(result.projectInfo?.capabilities, {
      context: true,
      query: true,
      review: true,
      obsidian: true
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an incomplete story-system project does not report the mainline as ready', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-partial-story-system-'));
  try {
    mkdirSync(join(dir, '.story-system', 'commits'), { recursive: true });
    mkdirSync(join(dir, '正文'), { recursive: true });
    writeFileSync(join(dir, '.story-system', 'commits', 'chapter_1.json'), JSON.stringify({ meta: { status: 'accepted' } }));
    writeFileSync(join(dir, '正文', '第001章.md'), '# 第001章\n正文。');

    const result = readLocalContent(dir, { maxBytes: 20000 });

    assert.equal(result.projectInfo?.adapter, 'webnovel-writer');
    assert.equal(result.projectInfo?.latestChapter, 1);
    assert.equal(result.projectInfo?.latestCommitStatus, 'accepted');
    assert.equal(result.projectInfo?.mainlineReady, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent recognizes WritingStudio novel layout and reports resource capabilities', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-studio-project-'));
  try {
    mkdirSync(join(dir, '.writing-studio', 'memory'), { recursive: true });
    mkdirSync(join(dir, '小说_故事', '第001章'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '故事设定'), { recursive: true });
    mkdirSync(join(dir, '立项'), { recursive: true });
    mkdirSync(join(dir, '规格'), { recursive: true });
    mkdirSync(join(dir, '评审'), { recursive: true });
    writeFileSync(join(dir, '大纲', '总纲.md'), '# 《九州武神》\n主线：沈砚追查陆照夜失踪之谜。');
    writeFileSync(join(dir, '故事设定', '人物设定.md'), '沈砚：主角。\n陆照夜：与沈砚并肩调查。');
    writeFileSync(join(dir, '立项', '项目立项.md'), '# 九州武神立项');
    writeFileSync(join(dir, '规格', '第005章规格.md'), '# 第005章规格\n后续章节规划，不代表正文已经完成。');
    writeFileSync(join(dir, '评审', '第001章评审.md'), '优点：人物动机明确。\n问题：冲突可以更强。');
    writeFileSync(join(dir, '.writing-studio', 'memory', 'chapter-001.md'), '沈砚与陆照夜建立合作关系。');
    writeFileSync(join(dir, '小说_故事', '第001章', '第001章.md'), '# 第001章 初见\n沈砚与陆照夜合作追查线索。');

    const result = readLocalContent(dir, { maxBytes: 40000 });

    assert.equal(result.projectInfo?.kind, 'novel');
    assert.equal(result.projectInfo?.adapter, 'local-compatible');
    assert.equal(result.projectInfo?.sourceLayout, 'writing-studio');
    assert.equal(result.projectInfo?.projectName, '九州武神');
    assert.equal(result.projectInfo?.latestChapter, 1, '规划中的第005章不能被误报为已完成正文');
    assert.equal(result.projectInfo?.chapterCount, 1);
    assert.equal(result.projectInfo?.settingCount, 1);
    assert.equal(result.projectInfo?.projectCount, 1);
    assert.equal(result.projectInfo?.memoryCount, 1);
    assert.equal(result.projectInfo?.capabilities?.context, true);
    assert.equal(result.projectInfo?.capabilities?.query, true);
    assert.equal(result.projectInfo?.capabilities?.review, true);
    assert.equal(result.projectInfo?.capabilities?.obsidian, true);
    assert.equal(result.suggestedInput.chapterNumber, '2');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent recognizes a planning-only WritingStudio project and explains unavailable review', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-studio-planning-project-'));
  try {
    mkdirSync(join(dir, '.writing-studio'), { recursive: true });
    mkdirSync(join(dir, '立项'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    writeFileSync(join(dir, '立项', '项目立项.md'), '# 《九州武神》\n类型：东方玄幻。');
    writeFileSync(join(dir, '大纲', '总纲.md'), '沈砚与陆照夜从互相试探走向合作。');

    const result = readLocalContent(dir, { maxBytes: 20000 });

    assert.equal(result.projectInfo?.kind, 'novel');
    assert.equal(result.projectInfo?.sourceLayout, 'writing-studio');
    assert.equal(result.projectInfo?.latestChapter, 0);
    assert.equal(result.projectInfo?.capabilities?.context, true);
    assert.equal(result.projectInfo?.capabilities?.query, true);
    assert.equal(result.projectInfo?.capabilities?.review, false);
    assert.equal(result.projectInfo?.capabilities?.obsidian, false);
    assert.match(result.projectInfo?.capabilityReasons?.review || '', /正文/);
    assert.match(result.projectInfo?.capabilityReasons?.obsidian || '', /人物/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent recognizes a chapter-only novel and reads its chapter number from WritingStudio metadata', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-chapter-only-project-'));
  try {
    const chapterDir = join(dir, '小说_故事', '破晓');
    const chapterPath = join(chapterDir, '破晓.md');
    mkdirSync(chapterDir, { recursive: true });
    writeFileSync(chapterPath, '林逸推开石门，故事继续向前。');
    writeFileSync(join(chapterDir, 'chapter-manual-save.json'), JSON.stringify({
      chapterNumber: '7',
      title: '破晓',
      filePath: chapterPath
    }, null, 2));

    const result = readLocalContent(dir, { maxBytes: 20000 });

    assert.equal(result.projectInfo?.kind, 'novel');
    assert.equal(result.projectInfo?.sourceLayout, 'writing-studio');
    assert.equal(result.projectInfo?.chapterCount, 1);
    assert.equal(result.projectInfo?.latestChapter, 7);
    assert.equal(result.projectInfo?.capabilities?.context, true);
    assert.equal(result.projectInfo?.capabilities?.query, true);
    assert.equal(result.projectInfo?.capabilities?.review, true);
    assert.equal(result.projectInfo?.capabilities?.obsidian, false);
    assert.equal(result.suggestedInput.chapterNumber, '8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readLocalContent reads a chapter number from the chapter body heading', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-chapter-heading-project-'));
  try {
    const chapterDir = join(dir, '小说_故事', '破晓');
    mkdirSync(join(dir, '.writing-studio'), { recursive: true });
    mkdirSync(chapterDir, { recursive: true });
    writeFileSync(join(chapterDir, '破晓.md'), '# 第八章 破晓\n林逸推开石门，故事继续向前。');

    const result = readLocalContent(dir, { maxBytes: 20000 });

    assert.equal(result.projectInfo?.kind, 'novel');
    assert.equal(result.projectInfo?.latestChapter, 8);
    assert.equal(result.suggestedInput.chapterNumber, '9');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('WritingStudio novel layout supports context query review and Obsidian graph operations', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-studio-bridge-project-'));
  try {
    mkdirSync(join(dir, '.writing-studio', 'memory'), { recursive: true });
    mkdirSync(join(dir, '小说_故事', '第001章'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '故事设定'), { recursive: true });
    mkdirSync(join(dir, '评审'), { recursive: true });
    writeFileSync(join(dir, '大纲', '总纲.md'), '# 《九州武神》\n主线：沈砚与陆照夜追查九州秘卷。');
    writeFileSync(join(dir, '故事设定', '人物设定.md'), '沈砚：主角。\n陆照夜：与沈砚合作追查九州秘卷。');
    writeFileSync(join(dir, '.writing-studio', 'memory', 'chapter-001.md'), '第1章后，沈砚与陆照夜保持合作。');
    writeFileSync(join(dir, '小说_故事', '第001章', '第001章.md'), '# 第001章\n沈砚与陆照夜并肩调查，两人决定继续合作。');
    writeFileSync(join(dir, '评审', '第001章评审.md'), '优点：人物关系清晰。\n问题：冲突可更强。');

    const context = await runWebnovelContext(dir, 1);
    assert.equal(context.ok, true);
    assert.equal(context.source, 'local-compatible');
    assert.equal(context.projectInfo?.sourceLayout, 'writing-studio');
    assert.equal(context.context?.recentChapters?.length, 1);
    assert.equal(context.context?.settingHighlights?.length, 1);

    const query = await runWebnovelQuery(dir, '沈砚 第1章 关系');
    assert.equal(query.ok, true);
    assert.equal(query.fallback, false);
    assert.ok((query.result?.data?.relationships || []).some(item => item.target === '陆照夜'));

    const review = await runWebnovelReview(dir, 1);
    assert.equal(review.ok, true);
    assert.match(review.result?.report || '', /人物关系清晰/);

    const overview = await buildWebnovelObsidianRelationshipOverview(dir, { chapter: 1, entity: '沈砚' });
    assert.equal(overview.ok, true);
    assert.equal(overview.fallback, false);
    assert.ok((overview.characterPages || []).some(item => item.entity === '沈砚'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('WritingStudio metadata chapter numbers flow through context query and review', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-studio-metadata-bridge-'));
  try {
    mkdirSync(join(dir, '.writing-studio'), { recursive: true });
    mkdirSync(join(dir, '故事设定'), { recursive: true });
    writeFileSync(join(dir, '故事设定', '沈砚.md'), '沈砚：主角。');
    writeFileSync(join(dir, '故事设定', '陆照夜.md'), '陆照夜：同行者。');
    writeFileSync(join(dir, '故事设定', '苏灵儿.md'), '苏灵儿：后续登场人物。');

    const writeSavedChapter = (folder, chapterNumber, content) => {
      const chapterDir = join(dir, '小说_故事', folder);
      const chapterPath = join(chapterDir, `${folder}.md`);
      mkdirSync(chapterDir, { recursive: true });
      writeFileSync(chapterPath, content);
      writeFileSync(join(chapterDir, `chapter-${chapterNumber}.json`), JSON.stringify({
        chapterNumber,
        title: folder,
        filePath: chapterPath
      }));
    };
    writeSavedChapter('破晓', 4, '沈砚与陆照夜并肩合作，共同追查线索。四号正文标记。');
    writeSavedChapter('雪原', 7, '沈砚与苏灵儿并肩合作，共同追查线索。七号正文标记。');

    const context = await runWebnovelContext(dir, 4);
    assert.deepEqual(context.context?.recentChapters?.map(item => item.chapter), [4]);
    assert.match(context.context?.recentChapters?.[0]?.excerpt || '', /四号正文标记/);

    const range = writingLib.readExistingChapterRange(join(dir, '小说_故事'), { fromChapter: 4, toChapter: 4 });
    assert.equal(range.files.length, 1);
    assert.match(range.files[0]?.content || '', /四号正文标记/);

    const query = await runWebnovelQuery(dir, '沈砚 第4章 关系');
    const targets = (query.result?.data?.relationships || []).map(item => item.target);
    assert.ok(targets.includes('陆照夜'));
    assert.ok(!targets.includes('苏灵儿'));

    const review = await runWebnovelReview(dir, 4);
    assert.match(review.result?.report || '', /四号正文标记/);
    assert.doesNotMatch(review.result?.report || '', /七号正文标记/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('frontend keeps bridge chapter separate from next-chapter drafting defaults', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(html, /id="webnovelBridgeChapter"/);
  assert.match(html, /桥接章节/);
  assert.match(js, /function parseBridgeChapter/);
  assert.match(js, /function setBridgeChapter/);
  assert.match(js, /webnovelBridgeChapter'\)\.value = isReady \? String\(bridgeChapter\) : ''/);
  assert.match(js, /parseBridgeChapter\(preflight\.storyRuntime\?\.chapter \|\| projectInfo\?\.latestChapter \|\| 1\)/);
  assert.match(js, /const chapter = parseBridgeChapter\(currentWebnovelProjectInfo\.latestChapter \|\| '1'\)/);
  assert.doesNotMatch(js, /parseChapterNumber\(\$\('chapterNumber'\)\?\.value \|\| currentWebnovelProjectInfo\.latestChapter \|\| '1'\)/);
});

test('frontend auto-detects local novel paths and auto-loads readonly bridge', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(js, /function scheduleAutoReadLocalPath/);
  assert.match(js, /await readLocalPath\(\{ autoBridge: true, silent: false \}\)/);
  assert.match(js, /async function autoLoadWebnovelBridge/);
  assert.match(js, /已识别小说项目，正在自动加载只读桥接/);
  assert.match(js, /function supportsNovelCapability/);
  assert.match(js, /supportsNovelCapability\(result\.projectInfo, 'context'\) && autoBridge/);
  assert.doesNotMatch(js, /projectInfo\?\.kind === 'webnovel-writer'/);
  assert.match(js, /capabilityReasons/);
  assert.doesNotMatch(html, /识别为 webnovel-writer|读取到 webnovel-writer/);
  assert.match(js, /\$\('localPath'\)\.addEventListener\('change', scheduleAutoReadLocalPath\)/);
  assert.match(js, /\$\('localPath'\)\.addEventListener\('blur', scheduleAutoReadLocalPath\)/);
});

test('frontend gates each novel bridge action by its declared capability', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  for (const [id, capability] of [
    ['loadWebnovelBridge', 'context'],
    ['runWebnovelQuery', 'query'],
    ['runWebnovelReview', 'review'],
    ['buildWebnovelObsidianPage', 'obsidian'],
    ['exportWebnovelObsidianPage', 'obsidian'],
    ['buildWebnovelObsidianOverview', 'obsidian'],
    ['exportWebnovelObsidianOverview', 'obsidian']
  ]) {
    assert.match(html, new RegExp(`<button id="${id}"[^>]*disabled`));
    assert.match(js, new RegExp(`\\$\\('${id}'\\)\\.disabled = !supportsNovelCapability\\(currentWebnovelProjectInfo, '${capability}'\\)`));
  }
  assert.match(js, /projectInfo\?\.capabilities == null/);
  assert.match(js, /projectInfo\.capabilities\?\.\[capability\] === true/);
  assert.match(js, /capabilityUnavailableMessage/);
  assert.doesNotMatch(js, /请先读取并识别 webnovel-writer 项目/);
  for (const apiPath of ['/api/webnovel/preflight', '/api/webnovel/context', '/api/webnovel/query', '/api/webnovel/review', '/api/webnovel/obsidian-relationship-page', '/api/webnovel/obsidian-relationship-overview']) {
    assert.match(js, new RegExp(apiPath.replaceAll('/', '\\/')));
  }
});

test('frontend project detection card renders grouped badges for compatibility metadata', () => {
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  assert.match(js, /class=\"projectInfoGroup projectInfoGroup--status\"/);
  assert.match(js, /class=\"projectInfoGroup projectInfoGroup--counts\"/);
  assert.match(js, /class=\"projectInfoBadge projectInfoBadge--warn\"/);
  assert.match(js, /class=\"projectInfoPath\"/);
  assert.match(css, /\.projectInfoGroup\{/);
  assert.match(css, /\.projectInfoBadge--warn(?:,|\s*\{)/);
  assert.match(css, /\.projectInfoPath\{/);
});

test('frontend stylesheet keeps pipeline block syntactically valid so later badge rules can apply', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  assert.doesNotMatch(css, /var\(--monomain\{/);
  assert.doesNotMatch(css, /select\{appearance:none;back\.skillToolbar\{/);
  assert.doesNotMatch(css, /font-size:11px\.localImport\{/);
  assert.doesNotMatch(css, /scrollbar-color:rgba\(0,245,\.actions\{/);
  assert.doesNotMatch(css, /rgba\(0,245,255\.novelDock\{/);
  assert.doesNotMatch(css, /\.bridgeInfoHead\{display\.chapterSaveDock\{/);
  assert.match(css, /font-family:var\(--mono\)/);
});

test('frontend exposes workbench navigation with one-owner workspace panels', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = [
    readFileSync(new URL('../public/style.css', import.meta.url), 'utf8'),
    readFileSync(new URL('../public/workspace.css', import.meta.url), 'utf8')
  ].join('\n');

  for (const tab of ['create', 'serial', 'project', 'graph', 'history', 'settings']) {
    assert.match(html, new RegExp(`data-workspace-tab="${tab}"`));
  }
  assert.match(html, /<main class="appShell">[\s\S]*<aside class="workbenchSidebar holoShell"/);
  assert.match(html, /id="sidebarApiStatus"/);
  assert.match(html, /id="sidebarProjectStatus"/);
  assert.match(html, /id="sidebarSkillsStatus"/);
  assert.match(html, /class="panel settings glass ws-settings"/);
  assert.match(html, /class="panel composer ws-create"/);
  assert.doesNotMatch(html, /class="panel composer ws-create ws-project ws-graph"/);
  assert.match(html, /<section id="projectMemoryPanel" class="panel projectMemoryPanel holoShell ws-project">[\s\S]*id="localPath"[\s\S]*id="projectInfoCard"[\s\S]*id="webnovelBridgeCard"[\s\S]*id="localImportPreview"/m);
  assert.match(html, /<section id="graphPanel" class="panel graphPanel holoShell ws-graph">[\s\S]*data-graph-tab="query"[\s\S]*id="webnovelQueryInput"[\s\S]*id="webnovelObsidianVaultPath"/m);
  assert.match(html, /class="panel novelDock holoShell ws-serial"/);
  assert.match(html, /class="panel historyPanel holoShell ws-history"/);
  assert.match(js, /const workspaceViewRules = \{/);
  assert.match(js, /create:\s*\{\s*showSections:\s*\['\.ws-create'\]/m);
  assert.match(js, /project:\s*\{\s*showSections:\s*\['\.ws-project'\]/m);
  assert.match(js, /graph:\s*\{\s*showSections:\s*\['\.ws-graph'\]/m);
  assert.match(js, /settings:\s*\{\s*showSections:\s*\['\.ws-settings'\]/m);
  assert.match(js, /function setWorkspace/);
  assert.match(js, /function initWorkspaceTabs/);
  assert.match(js, /setWorkspace\('project'\)/);
  assert.match(html, /data-graph-tab="query"/);
  assert.match(html, /data-graph-tab="obsidian"/);
  assert.match(html, /class="graphPane graph-query"/);
  assert.match(html, /class="graphPane graph-obsidian" hidden/);
  assert.match(js, /function setGraphTab/);
  assert.match(js, /function initGraphTabs/);
  assert.match(js, /document\.body\.dataset\.workspace = key/);
  assert.match(css, /\.workspaceTabs/);
  assert.match(css, /\.workspaceTab\.active/);
  assert.match(css, /\.appShell\{display:grid;grid-template-columns:280px minmax\(0,1fr\)/);
  assert.match(css, /\.workbenchSidebar\{[\s\S]*position:sticky[\s\S]*top:16px/);
  assert.match(css, /\.sectionHead\.workspaceHero\{[\s\S]*grid-template-columns:auto minmax\(0,1fr\) auto/);
  assert.match(css, /\.workspaceHeroStatus/);
  assert.match(css, /\.panel,\.actions\{[^}]*border-radius:var\(--ws-card-radius\)/);
  assert.match(css, /\.sectionHead h2\{[^}]*font-size:var\(--ws-title\)/);
  assert.match(css, /\.localImport\{[^}]*grid-template-columns:minmax\(260px/);
  assert.match(css, /\.projectMemoryPanel,\.graphPanel\{display:grid;gap:16px\}/);
  assert.match(css, /\.projectMemoryPanel>\.localImport,\.projectMemoryPanel \.localImport\{display:grid;grid-template-columns:minmax\(280px,\.42fr\) minmax\(420px,1fr\);gap:16px\}/);
  assert.match(css, /\.localImportPreview\{[^}]*max-height:220px/);
  assert.match(css, /\.actions\{[^}]*padding:14px 16px/);
  assert.match(css, /\.graphSubTabs/);
  assert.match(css, /\.graphSubTab\.active/);
  assert.match(css, /\.graphPane\[hidden\]/);
  assert.match(html, /Project Dashboard/);
  assert.match(js, /function projectReadinessText/);
  assert.match(js, /function renderProjectDashboardCard/);
  assert.match(js, /projectDashboardGrid/);
  assert.match(js, /项目仪表盘/);
  assert.match(css, /\.projectDashboardGrid/);
  assert.match(css, /\.projectDashboardCard/);
  assert.match(css, /\.ws-project\.workspaceVisible \.projectDashboard/);
  assert.match(html, /class="panel skillsPanel ws-settings collapsed" id="skillsPanel"/);
  assert.match(html, /id="toggleSkillsPanel"/);
  assert.match(html, /id="skillsSummary"/);
  assert.match(html, /class="workspace resultWorkbench ws-create ws-serial"/);
  assert.match(html, /class="panel result resultPrimary"/);
  assert.match(html, /rows="22"/);
  assert.match(html, /<details id="scorePanel" class="panel score scoreDisclosure">/);
  assert.match(html, /class="scoreSummary"/);
  assert.match(js, /function updateSkillsSummary/);
  assert.match(js, /function setSkillsCollapsed/);
  assert.match(js, /function initSkillsPanelToggle/);
  assert.match(js, /initSkillsPanelToggle\(\)/);
  assert.match(css, /\.skillsPanel\.collapsed \.skills\{display:none\}/);
  assert.match(css, /\.skillsSummary\{[^}]*grid-template-columns:auto auto minmax\(0,1fr\)/);
  assert.match(css, /\.workspace\{[^}]*grid-template-columns:minmax\(0,1\.18fr\) minmax\(420px,\.82fr\)/);
  assert.match(css, /\.result,\.score\{[^}]*width:100%/);
  assert.match(css, /\.result textarea#output,\.scoreBox\{[^}]*width:100%/);
  assert.match(css, /\.resultWorkbench\{[^}]*grid-template-columns:minmax\(0,1fr\) !important/);
  assert.match(css, /\.resultPrimary textarea#output\{[^}]*height:clamp\(360px,48vh,680px\) !important/);
  assert.match(css, /\.scoreDisclosure:not\(\[open\]\) \.scoreBox\{display:none !important;\}/);
  assert.match(css, /\.scoreDisclosure \.scoreBox\{[^}]*min-height:280px !important/);
  assert.match(css, /\.scoreSummary\{[^}]*justify-content:space-between !important/);
  assert.match(css, /\.scoreBox\.empty/);
  assert.match(html, /class="sectionHead compact resultHead"/);
  assert.match(html, /class="outputMeta"/);
  const polishCss = readFileSync(new URL('../public/visual-polish.css', import.meta.url), 'utf8');
  const graphCss = readFileSync(new URL('../public/graph-polish.css', import.meta.url), 'utf8');
  const projectCss = readFileSync(new URL('../public/project-polish.css', import.meta.url), 'utf8');
  assert.match(html, /\/visual-polish\.css/);
  assert.match(html, /\/graph-polish\.css/);
  assert.match(html, /\/project-polish\.css/);
  assert.match(polishCss, /\.resultHead\{/);
  assert.match(polishCss, /\.outputMeta span\{/);
  assert.match(polishCss, /\.workspace\{[^}]*grid-template-columns:minmax\(0,1\.34fr\) minmax\(380px,\.66fr\)/);
  assert.match(polishCss, /\.scoreBox\.empty::before/);
  assert.match(graphCss, /body\[data-workspace="graph"\] \.ws-graph\.workspaceVisible \.graph-query\{[^}]*grid-template-columns:minmax\(280px,\.36fr\) minmax\(0,1fr\)!important/);
  assert.match(graphCss, /body\[data-workspace="graph"\] \.ws-graph\.workspaceVisible #webnovelQueryInfo\{[^}]*grid-row:1\/3!important/);
  assert.match(graphCss, /body\[data-workspace="graph"\] \.ws-graph\.workspaceVisible \.graph-obsidian\{[^}]*grid-template-columns:minmax\(300px,\.34fr\) minmax\(0,1fr\)!important/);
  assert.match(graphCss, /body\[data-workspace="graph"\] \.ws-graph\.workspaceVisible \.bridgePlaceholder\{[^}]*border:1px dashed/);
  assert.match(projectCss, /body\[data-workspace="project"\] #projectInfoCard\.projectDashboard/);
  assert.match(projectCss, /body\[data-workspace="project"\] \.projectDashboardGrid\{[^}]*grid-template-columns:1\.12fr 1fr 1fr \.92fr!important/);
  assert.match(projectCss, /body\[data-workspace="project"\] #webnovelBridgeCard\{[^}]*grid-template-columns:minmax\(240px,\.26fr\) minmax\(0,1fr\) minmax\(0,1fr\)!important/);
  assert.match(projectCss, /body\[data-workspace="project"\] #webnovelPreflightInfo/);
  assert.match(projectCss, /body\[data-workspace="project"\] #localImportPreview\{[^}]*max-height:180px!important/);
  assert.match(css, /\[hidden\]\{display:none!important\}/);
});

test('runWebnovelPreflight returns local-compatible fallback for a detected readonly novel project', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-preflight-compatible-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    writeFileSync(join(dir, '设定', '人物.md'), '主角：正在追查命册。');
    writeFileSync(join(dir, '正文', '第012章.md'), '第十二章。主角完成审查。');
    const result = await runWebnovelPreflight(dir);

    assert.equal(result.ok, true);
    assert.equal(result.projectRoot, dir);
    assert.equal(result.storyRuntime?.chapter, 12);
    assert.equal(result.storyRuntime?.primaryWriteSource, 'local-compatible');
    assert.equal(result.compatibilityMode, 'readonly-compatible');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runWebnovelContext returns context when local-compatible extraction is available', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-context-compatible-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    writeFileSync(join(dir, '正文', '第012章.md'), '第十二章。主角完成审查。');
    writeFileSync(join(dir, '大纲', '总纲.md'), '# 百家问天\n主角继续追查命册。');
    const result = await runWebnovelContext(dir, 12);

    assert.equal(result.ok, true);
    assert.equal(result.chapter, 12);
    assert.equal(result.projectRoot, dir);
    assert.equal(result.fallback, false);
    assert.equal(result.source, 'local-compatible');
    assert.ok(result.context && typeof result.context === 'object');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runWebnovelQuery returns parsed local-compatible knowledge output for entity state queries', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-query-compatible-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    writeFileSync(join(dir, '设定', '人物.md'), '主角：寒门少年，正在追查命册。');
    writeFileSync(join(dir, '正文', '第012章.md'), '第十二章。主角在旧书楼确认命册线索，主角状态稳定。');
    const result = await runWebnovelQuery(dir, '主角 第12章 状态');

    assert.equal(result.ok, true);
    assert.equal(result.fallback, false);
    assert.equal(result.chapter, 12);
    assert.equal(result.queryType, 'entity-state');
    assert.equal(result.entity, '主角');
    assert.equal(result.result?.status, 'compatible-local');
    assert.equal(result.result?.data?.entity_id, '主角');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runWebnovelReview returns synthesized local-compatible review artifacts when markdown review exists', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-review-compatible-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '评审'), { recursive: true });
    writeFileSync(join(dir, '正文', '第012章.md'), '第十二章。主角完成审查。');
    writeFileSync(join(dir, '评审', '第012章审查报告.md'), '第12章审查报告\n优点：节奏稳定。\n问题：冲突可更强。');
    const result = await runWebnovelReview(dir, 12);

    assert.equal(result.ok, true);
    assert.equal(result.fallback, false);
    assert.equal(result.chapter, 12);
    assert.equal(result.source, 'local-compatible');
    assert.match(result.result?.report || '', /第012章兼容审查报告/);
    assert.equal(result.result?.reviewContract?.ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runWebnovelContext returns local-compatible context for readonly novel projects', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-compatible-context-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    mkdirSync(join(dir, '评审'), { recursive: true });
    writeFileSync(join(dir, '大纲', '总纲.md'), '# 《百家问天》\n主线：寒门少年陆照夜追查命册之谜。');
    writeFileSync(join(dir, '设定', '人物设定.md'), '陆照夜：主角，擅长问天术。\n苏问棠：协助查案。');
    writeFileSync(join(dir, '正文', '第001章_寒灯照旧书.md'), '第一章\n陆照夜在旧书楼发现命册残页。');
    writeFileSync(join(dir, '正文', '第002章_命册夜搜.md'), '第二章\n陆照夜与苏问棠夜搜旧书楼，发现县学暗线。');
    writeFileSync(join(dir, '评审', '第002章审阅.md'), '优点：悬念足。\n问题：县学暗线交代不够。');

    const result = await runWebnovelContext(dir, 2);
    assert.equal(result.ok, true);
    assert.equal(result.fallback, false);
    assert.equal(result.source, 'local-compatible');
    assert.equal(result.projectInfo?.compatibilityMode, 'readonly-compatible');
    assert.equal(result.chapter, 2);
    assert.match(result.context?.summary || '', /百家问天/);
    assert.ok(Array.isArray(result.context?.recentChapters));
    assert.equal(result.context?.recentChapters?.length, 2);
    assert.ok(Array.isArray(result.context?.settingHighlights));
    assert.ok(Array.isArray(result.context?.recentReviews));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runWebnovelQuery supports local-compatible entity-state and relationships queries', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-compatible-query-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    writeFileSync(join(dir, '大纲', '总纲.md'), [
      '# 《百家问天》',
      '主线：陆照夜追查命册。',
      '远期终局：陆照夜将在归墟与太一遗影正面对决。'
    ].join('\n'));
    writeFileSync(join(dir, '设定', '人物设定.md'), [
      '陆照夜：主角，擅长问天术。',
      '苏问棠：县学教习之女，与陆照夜暂时同盟。',
      '谢玄章：司天监监正，目前尚未与陆照夜在前两章直接交锋。',
      '太一遗影：终局阶段才会正式浮现。'
    ].join('\n'));
    writeFileSync(join(dir, '正文', '第001章_寒灯照旧书.md'), '第一章\n陆照夜在旧书楼遇见苏问棠，两人约定合作追查命册。');
    writeFileSync(join(dir, '正文', '第002章_命册夜搜.md'), '第二章\n陆照夜与苏问棠夜搜旧书楼，关系仍是互相试探的合作。');

    const stateResult = await runWebnovelQuery(dir, '陆照夜 第2章 状态');
    assert.equal(stateResult.ok, true);
    assert.equal(stateResult.fallback, false);
    assert.equal(stateResult.queryType, 'entity-state');
    assert.equal(stateResult.entity, '陆照夜');
    assert.equal(stateResult.result?.status, 'compatible-local');
    assert.equal(stateResult.result?.data?.entity_id, '陆照夜');
    assert.ok((stateResult.result?.data?.state_at_chapter?.snippets || []).length > 0);

    const relationshipResult = await runWebnovelQuery(dir, '陆照夜 第2章 关系');
    assert.equal(relationshipResult.ok, true);
    assert.equal(relationshipResult.fallback, false);
    assert.equal(relationshipResult.queryType, 'relationships');
    const relationshipTargets = (relationshipResult.result?.data?.relationships || []).map(item => item.target);
    assert.ok(relationshipTargets.includes('苏问棠'));
    assert.ok(!relationshipTargets.includes('谢玄章'));
    assert.ok(!relationshipTargets.includes('太一遗影'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runWebnovelQuery filters generic labels from local-compatible relationships results', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-compatible-query-noise-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    writeFileSync(join(dir, '大纲', '总纲.md'), '# 《百家问天》\n主线：陆照夜寻找沈禾。');
    writeFileSync(join(dir, '设定', '人物设定.md'), [
      '陆照夜：主角，擅长问天术。',
      '妹妹：沈禾。',
      '分项评分：剧情推进 90。',
      '身份：前司天监监副之女。',
      '墨城：旧机关城。'
    ].join('\n'));
    writeFileSync(join(dir, '正文', '第001章_夜行.md'), '第一章\n陆照夜提起妹妹沈禾，决定先去救她。');

    const relationshipResult = await runWebnovelQuery(dir, '陆照夜 第1章 关系');
    assert.equal(relationshipResult.ok, true);
    assert.equal(relationshipResult.fallback, false);
    const relationshipTargets = (relationshipResult.result?.data?.relationships || []).map(item => item.target);
    assert.ok(relationshipTargets.includes('沈禾'));
    assert.ok(!relationshipTargets.includes('妹妹'));
    assert.ok(!relationshipTargets.includes('分项评分'));
    assert.ok(!relationshipTargets.includes('身份'));
    assert.ok(!relationshipTargets.includes('墨城'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runWebnovelQuery filters dialogue and scoring noise from local-compatible relationships results', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-compatible-query-dialogue-noise-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    writeFileSync(join(dir, '设定', '人物设定.md'), [
      '陆照夜：重要同行者。',
      '沈砚：主角。'
    ].join('\n'));
    writeFileSync(join(dir, '正文', '第001章_对话.md'), [
      '第一章',
      '沈砚道：“你是谁？”',
      '陆照夜看了他一眼。',
      '自动评分',
      '总分：92',
      '沈砚问：“你想做什么？”'
    ].join('\n'));

    const relationshipResult = await runWebnovelQuery(dir, '陆照夜 第1章 关系');
    assert.equal(relationshipResult.ok, true);
    assert.equal(relationshipResult.fallback, false);
    const relationshipTargets = (relationshipResult.result?.data?.relationships || []).map(item => item.target);
    assert.ok(relationshipTargets.includes('沈砚'));
    assert.ok(!relationshipTargets.includes('沈砚道'));
    assert.ok(!relationshipTargets.includes('沈砚问'));
    assert.ok(!relationshipTargets.includes('总分'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runWebnovelReview synthesizes local-compatible review output from markdown reviews', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-compatible-review-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    mkdirSync(join(dir, '评审'), { recursive: true });
    writeFileSync(join(dir, '大纲', '总纲.md'), '# 《百家问天》\n主线：追查命册。');
    writeFileSync(join(dir, '设定', '世界观.md'), '设定：问天术、命册、旧书楼。');
    writeFileSync(join(dir, '正文', '第002章_命册夜搜.md'), '第二章\n陆照夜夜搜旧书楼，追查命册。');
    writeFileSync(join(dir, '评审', '第002章审阅.md'), '优点：氛围到位。\n问题：县学暗线交代不足。\n阻断：暂无。\n建议：补强苏问棠动机。');

    const result = await runWebnovelReview(dir, 2);
    assert.equal(result.ok, true);
    assert.equal(result.fallback, false);
    assert.equal(result.chapter, 2);
    assert.ok(typeof result.result?.metrics?.overall_score === 'number');
    assert.match(result.result?.report || '', /第002章/);
    assert.match(result.result?.report || '', /县学暗线/);
    assert.equal(result.result?.reviewContract?.source, 'local-compatible');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildWebnovelObsidianRelationshipPage renders markdown preview and can export linked character pages and overview into vault', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-compatible-obsidian-page-'));
  const vault = mkdtempSync(join(tmpdir(), 'writing-obsidian-vault-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    writeFileSync(join(dir, '大纲', '总纲.md'), '# 《百家问天》\n主线：陆照夜追查命册。');
    writeFileSync(join(dir, '设定', '人物设定.md'), [
      '陆照夜：主角，擅长问天术。',
      '苏问棠：县学教习之女，与陆照夜暂时同盟。',
      '沈砚：与陆照夜合作追查命册。'
    ].join('\n'));
    writeFileSync(join(dir, '正文', '第001章_寒灯照旧书.md'), '第一章\n陆照夜在旧书楼遇见苏问棠，两人开始合作。');
    writeFileSync(join(dir, '正文', '第002章_命册夜搜.md'), '第二章\n陆照夜与沈砚夜搜旧书楼，和苏问棠继续保持合作。');

    const preview = await buildWebnovelObsidianRelationshipPage(dir, { chapter: 2, query: '陆照夜 第2章 关系' });
    assert.equal(preview.ok, true);
    assert.equal(preview.fallback, false);
    assert.equal(preview.exportToVault, false);
    assert.match(preview.markdown || '', /# 陆照夜 关系链路/);
    assert.match(preview.markdown || '', /人物页：\[\[百家问天--[a-f0-9]{16}\/人物图谱\/陆照夜\|陆照夜\]\]/);
    assert.match(preview.markdown || '', /总览页：\[\[百家问天--[a-f0-9]{16}\/关系图谱\/全书人物关系总览\|全书人物关系总览\]\]/);
    assert.ok((preview.characterPages || []).length >= 3);
    assert.match(preview.characterPages?.[0]?.noteRelativePath || '', /人物图谱/);
    assert.match(preview.overviewPage?.noteRelativePath || '', /全书人物关系总览/);

    const exported = await buildWebnovelObsidianRelationshipPage(dir, {
      chapter: 2,
      query: '陆照夜 第2章 关系',
      vaultPath: vault,
      exportToVault: true
    });
    assert.equal(exported.ok, true);
    assert.equal(exported.exportToVault, true);
    assert.match(exported.notePath || '', /\.md$/);
    const noteContent = readFileSync(exported.notePath, 'utf8');
    assert.match(noteContent, /## 图谱链路/);
    assert.match(noteContent, /\[\[百家问天--[a-f0-9]{16}\/人物图谱\/沈砚\|沈砚\]\]/);
    assert.match(exported.noteUrl || '', /^obsidian:\/\//);
    assert.ok((exported.characterPages || []).length >= 3);
    const characterPath = exported.characterPages.find(item => item.entity === '陆照夜')?.notePath || '';
    assert.match(characterPath.replace(/\\/g, '/'), /人物图谱\/陆照夜\.md$/);
    assert.match(readFileSync(characterPath, 'utf8'), /## 反向链接/);
    assert.match(exported.overviewPage?.notePath || '', /全书人物关系总览\.md$/);
    assert.match(readFileSync(exported.overviewPage.notePath, 'utf8'), /## 人物索引/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(vault, { recursive: true, force: true });
  }
});

test('Obsidian defaults isolate same long-name projects in one vault and stay stable per project', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-obsidian-project-isolation-'));
  const vault = mkdtempSync(join(tmpdir(), 'writing-obsidian-shared-vault-'));
  const projectA = join(root, 'project-a');
  const projectB = join(root, 'project-b');
  const longProjectName = '同名超长作品'.repeat(20);
  const createProject = (project, partner, marker) => {
    mkdirSync(join(project, '正文'), { recursive: true });
    mkdirSync(join(project, '大纲'), { recursive: true });
    mkdirSync(join(project, '设定'), { recursive: true });
    writeFileSync(join(project, '大纲', '总纲.md'), `# 《${longProjectName}》\n主线：沈砚追查秘卷。`);
    writeFileSync(join(project, '设定', '人物.md'), [
      `沈砚：主角，与${partner}并肩合作追查秘卷。`,
      `${partner}：与沈砚结盟，共同追查秘卷。`
    ].join('\n'));
    writeFileSync(join(project, '正文', '第001章.md'), `# 第001章\n沈砚与${partner}并肩合作，约定继续追查秘卷。${marker}`);
  };
  try {
    createProject(projectA, '陆照夜', 'PROJECT_A_ONLY');
    createProject(projectB, '苏问棠', 'PROJECT_B_ONLY');

    const exportA = await buildWebnovelObsidianRelationshipPage(projectA, {
      chapter: 1,
      entity: '沈砚',
      vaultPath: vault,
      exportToVault: true
    });
    const projectAContent = readFileSync(exportA.notePath, 'utf8');
    const exportB = await buildWebnovelObsidianRelationshipPage(projectB, {
      chapter: 1,
      entity: '沈砚',
      vaultPath: vault,
      exportToVault: true
    });
    const projectAContentAfterB = readFileSync(exportA.notePath, 'utf8');
    const exportAAgain = await buildWebnovelObsidianRelationshipPage(projectA, {
      chapter: 1,
      entity: '沈砚',
      vaultPath: vault,
      exportToVault: true
    });

    assert.match(exportA.noteRelativePath, /--[a-f0-9]{16}\//);
    assert.match(exportB.noteRelativePath, /--[a-f0-9]{16}\//);
    assert.ok(exportA.noteRelativePath.split('/')[0].length <= 80);
    assert.notEqual(exportA.notePath, exportB.notePath);
    assert.equal(exportAAgain.notePath, exportA.notePath, 'the same project must reuse its stable default note path');
    assert.equal(projectAContentAfterB, projectAContent, 'exporting project B must not overwrite project A');
    assert.match(readFileSync(exportB.notePath, 'utf8'), /PROJECT B ONLY/);
    assert.doesNotMatch(readFileSync(exportB.notePath, 'utf8'), /PROJECT A ONLY/);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(vault, { recursive: true, force: true });
  }
});

test('buildWebnovelObsidianRelationshipOverview renders markdown preview and can export overview with character pages', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-compatible-obsidian-overview-'));
  const vault = mkdtempSync(join(tmpdir(), 'writing-obsidian-vault-overview-'));
  try {
    mkdirSync(join(dir, '正文'), { recursive: true });
    mkdirSync(join(dir, '大纲'), { recursive: true });
    mkdirSync(join(dir, '设定'), { recursive: true });
    writeFileSync(join(dir, '大纲', '总纲.md'), '# 《百家问天》\n主线：陆照夜追查命册。');
    writeFileSync(join(dir, '设定', '人物设定.md'), [
      '陆照夜：主角，擅长问天术。',
      '苏问棠：县学教习之女，与陆照夜暂时同盟。',
      '沈砚：与陆照夜合作追查命册。',
      '谢玄章：暂未正面登场，但被多次提及。'
    ].join('\n'));
    writeFileSync(join(dir, '正文', '第001章_寒灯照旧书.md'), '第一章\n陆照夜在旧书楼遇见苏问棠，两人开始合作。');
    writeFileSync(join(dir, '正文', '第002章_命册夜搜.md'), '第二章\n陆照夜与沈砚夜搜旧书楼，和苏问棠继续保持合作。');

    const preview = await buildWebnovelObsidianRelationshipOverview(dir, { chapter: 2, entity: '陆照夜' });
    assert.equal(preview.ok, true);
    assert.equal(preview.fallback, false);
    assert.equal(preview.exportToVault, false);
    assert.match(preview.markdown || '', /# 百家问天 全书人物关系总览/);
    assert.match(preview.markdown || '', /## 人物索引/);
    assert.ok((preview.characterPages || []).length >= 3);

    const exported = await buildWebnovelObsidianRelationshipOverview(dir, { chapter: 2, entity: '陆照夜', vaultPath: vault, exportToVault: true });
    assert.equal(exported.ok, true);
    assert.equal(exported.exportToVault, true);
    assert.match(exported.notePath || '', /全书人物关系总览\.md$/);
    assert.match(readFileSync(exported.notePath, 'utf8'), /## 章节关系页索引/);
    assert.ok((exported.characterPages || []).length >= 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(vault, { recursive: true, force: true });
  }
});

test('readLocalContent reads a single local text file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-local-file-'));
  try {
    const file = join(dir, 'draft.md');
    writeFileSync(file, '待续写正文：主角推开古庙铜门');
    const result = readLocalContent(file);
    assert.equal(result.kind, 'file');
    assert.equal(result.files.length, 1);
    assert.match(result.content, /待续写正文：主角推开古庙铜门/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('normalizeLocalPath supports Windows WSL UNC paths without requiring that distro', async () => {
  const { normalizeLocalPath } = await import('../lib.mjs');
  assert.equal(typeof normalizeLocalPath, 'function');
  const result = normalizeLocalPath('\\\\wsl.localhost\\Ubuntu-24.04\\home\\administrator\\projects\\writing-studio');
  assert.match(result.replace(/\\/g, '/'), /(?:wsl\.localhost\/Ubuntu-24\.04)?\/home\/administrator\/projects\/writing-studio$/);
});

test('selectRecentHistoryFiles limits files before history records are read', async () => {
  const { selectRecentHistoryFiles } = await import('../lib.mjs');
  assert.equal(typeof selectRecentHistoryFiles, 'function');
  assert.deepEqual(
    selectRecentHistoryFiles(['task-2026-01.json', 'notes.txt', 'task-2026-03.json', 'task-2026-02.json'], 2),
    ['task-2026-03.json', 'task-2026-02.json']
  );
});

test('frontend exposes local path import controls and auto-apply preview defaults', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  for (const id of ['localPath', 'readLocalPath', 'appendLocalContent', 'replaceLocalContent']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /从本地路径读取/);
  assert.match(js, /readLocalPath/);
  assert.match(js, /localImportPreview/);
  assert.match(js, /applyLocalSuggestedInput/);
  assert.match(js, /suggestedInput/);
  assert.match(css, /\.localImport/);
});

test('frontend exposes webnovel project status card for local project detection', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  for (const id of ['projectInfoCard', 'projectInfoTitle', 'projectInfoMeta']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /项目识别/);
  assert.match(js, /renderProjectInfo/);
  assert.match(js, /projectInfo\?\.kind/);
  assert.match(css, /\.projectInfoCard/);
});

test('frontend exposes webnovel query review and Obsidian bridge controls', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  for (const id of ['webnovelBridgeChapter', 'webnovelQueryInput', 'runWebnovelQuery', 'webnovelQueryInfo', 'runWebnovelReview', 'webnovelReviewInfo', 'webnovelObsidianVaultPath', 'buildWebnovelObsidianPage', 'exportWebnovelObsidianPage', 'webnovelObsidianInfo', 'buildWebnovelObsidianOverview', 'exportWebnovelObsidianOverview', 'webnovelObsidianOverviewInfo']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /桥接章节/);
  assert.match(html, /知识查询/);
  assert.match(html, /审查报告/);
  assert.match(html, /Obsidian Vault/);
  assert.match(js, /runWebnovelQueryAction/);
  assert.match(js, /runWebnovelReviewAction/);
  assert.match(js, /buildWebnovelObsidianPageAction/);
  assert.match(js, /buildWebnovelObsidianOverviewAction/);
  assert.match(js, /\/api\/webnovel\/obsidian-relationship-page/);
  assert.match(js, /\/api\/webnovel\/obsidian-relationship-overview/);
  assert.match(js, /\/api\/webnovel\/query/);
  assert.match(js, /\/api\/webnovel\/review/);
});

test('frontend renders webnovel preflight context query and review bridge results as readable cards', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  assert.match(html, /bridgePlaceholder/);
  assert.match(js, /renderPreflightCard/);
  assert.match(js, /renderContextCard/);
  assert.match(js, /renderKnowledgeCard/);
  assert.match(js, /renderReviewCard/);
  assert.match(js, /renderObsidianPageCard/);
  assert.match(js, /renderObsidianOverviewCard/);
  assert.match(js, /renderBridgeMetricGrid/);
  assert.match(js, /buildWebnovelObsidianPageAction/);
  assert.match(js, /buildWebnovelObsidianOverviewAction/);
  assert.match(js, /webnovelObsidianInfo'\)\.innerHTML = renderObsidianPageCard/);
  assert.match(js, /webnovelObsidianOverviewInfo'\)\.innerHTML = renderObsidianOverviewCard/);
  assert.match(js, /renderBridgeBadgeGroup/);
  assert.match(js, /renderBridgeSection/);
  assert.match(js, /renderRelationshipList/);
  assert.match(js, /renderKnowledgeBody/);
  assert.match(js, /splitBridgeReportSections/);
  assert.match(js, /renderReviewSectionCards/);
  assert.match(js, /renderReviewBody/);
  assert.match(js, /truncateBridgeText/);
  assert.match(js, /bridgeRelationList/);
  assert.match(js, /bridgeRelationCard/);
  assert.match(js, /关系总数/);
  assert.match(js, /关系类型/);
  assert.match(js, /维度评分/);
  assert.match(js, /问题分布/);
  assert.match(js, /评审文件：/);
  assert.match(js, /renderBridgeBadgeGroup\(primary, 'default', 'bridgeInfoGroup--primary'\)/);
  assert.match(js, /renderBridgeBadgeGroup\(secondary, 'muted', 'bridgeInfoGroup--secondary'\)/);
  assert.match(js, /bridgeInfoBadge bridgeInfoBadge--warn/);
  assert.match(js, /class=\"bridgeStateBadge \$\{escapeHtml\(stateTone\)\}\"/);
  assert.match(js, /webnovelPreflightInfo'\)\.innerHTML = renderPreflightCard/);
  assert.match(js, /webnovelContextInfo'\)\.innerHTML = renderContextCard/);
  assert.match(js, /webnovelQueryInfo'\)\.innerHTML = renderKnowledgeCard/);
  assert.match(js, /webnovelReviewInfo'\)\.innerHTML = renderReviewCard/);
  assert.match(css, /\.bridgeInfoCard/);
  assert.match(css, /\.bridgeInfoGroup\{/);
  assert.match(css, /\.bridgeInfoBadge--warn(?:,|\s*\{)/);
  assert.match(css, /\.bridgeStateBadge\.warn/);
  assert.match(css, /\.bridgeRaw/);
  assert.match(css, /\.bridgeRelationList/);
  assert.match(css, /\.bridgeRelationCard/);
  assert.match(css, /\.bridgeRelationType/);
  assert.match(css, /\.bridgeRelationEvidence/);
  assert.match(css, /\.bridgeReviewSummary/);
  assert.match(css, /\.bridgeReviewPanel/);
  assert.match(css, /\.bridgeReviewSectionList/);
  assert.match(css, /\.bridgeReviewSection/);
  assert.match(css, /\.bridgeNoteList/);
  assert.match(css, /\.bridgeNoteCard/);
});

test('Hermes prompt bundle keeps long prompts out of command-line query to avoid spawn E2BIG', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-hermes-prompt-'));
  try {
    const longPrompt = '长篇小说前文与设定。'.repeat(20000);
    const bundle = createHermesPromptBundle(longPrompt, dir);
    assert.ok(bundle.files.length > 1);
    assert.ok(bundle.query.length < 5000);
    assert.doesNotMatch(bundle.query, /长篇小说前文与设定。长篇小说前文与设定。/);
    const reconstructed = bundle.files.map(file => readFileSync(file, 'utf8')).join('');
    assert.equal(reconstructed, longPrompt);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('frontend exposes history preview and continuation controls', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  for (const id of ['historyPanel', 'historyList', 'historyPreview', 'continuePolish', 'continueExpand', 'continueReview']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(js, /loadHistory/);
  assert.match(js, /continueHistoryTask/);
  assert.match(css, /\.historyPanel/);
});


test('frontend exposes chapter save confirmation and serial chapter controls', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  for (const id of ['novelExecutionRouter', 'chapterSaveDock', 'confirmSaveChapter', 'skipSaveChapter', 'serialChapterCount']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /章节控制台/);
  assert.match(html, /保存确认/);
  assert.match(html, /data-novel-run-mode="serial"/);
  assert.match(html, /批量返修/);
  assert.doesNotMatch(html, /id="startSerialChapters"/);
  assert.match(js, /confirmSaveChapter/);
  assert.match(js, /startSerialChapters/);
  assert.match(js, /runSerialChapters/);
  assert.match(html, /class="serialModeDisclosure" id="chapterSaveDock"/);
});

test('buildPrompt includes serial chapter writing protocol when requested', () => {
  const prompt = buildPrompt({
    taskType: 'expand',
    genre: 'novel',
    title: '第003章',
    novelAction: 'serialChapters',
    chapterNumber: '3',
    chapterGoal: '连续推进试炼篇，保留章末钩子',
    serialChapterCount: '5',
    targetLength: '3000',
    brief: '长篇东方奇幻小说'
  });

  assert.match(prompt, /长篇小说快捷操作：连续章节撰写/);
  assert.match(prompt, /连续撰写章节数：5/);
  assert.match(prompt, /从第3章开始/);
  assert.match(prompt, /每章独立标题/);
});

test('buildChapterAutoPolishInput turns score suggestions into chapter polishing input', async () => {
  const { buildChapterAutoPolishInput } = await import('../lib.mjs');
  const input = buildChapterAutoPolishInput(
    { title: '第003章', genre: 'novel', sourceText: '前文', chapterNumber: '3', chapterGoal: '推进试炼' },
    '第三章初稿。主角进入试炼。',
    { total: 72, suggestions: ['增强冲突压迫感', '增加章末钩子'] }
  );

  assert.equal(input.taskType, 'polish');
  assert.equal(input.genre, 'novel');
  assert.equal(input.novelAction, 'polishChapter');
  assert.match(input.brief, /评分为 72/);
  assert.match(input.brief, /增强冲突压迫感/);
  assert.match(input.sourceText, /待润色章节初稿/);
  assert.match(input.sourceText, /第三章初稿/);
});

test('frontend continuous chapters auto score polish and save as markdown', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(html, /id="serialAutoPolishSave"/);
  assert.match(html, /每章完成技能链后自动保存/);
  assert.match(js, /runChapterAutoPolishAndSave/);
  assert.match(js, /serialAutoPolishSave/);
  assert.match(js, /confirmSaveChapter\(\{ silent: true/);
});

test('chapter drafts save by default under genre and title folders as markdown', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-chapter-save-'));
  try {
    const { saveChapterDraft, listChapterDrafts, readExistingChapterRange } = await import('../lib.mjs');
    const saved = saveChapterDraft(dir, {
      genre: 'novel',
      title: '百家问天',
      chapterNumber: '3',
      content: '第三章正文。主角发现星火线索。',
      sourceTaskId: 'task-abc',
      score: { total: 88 }
    });
    assert.match(saved.id, /^chapter-/);
    assert.match(saved.filePath.replace(/\\/g, '/'), /小说_故事\/百家问天\/百家问天\.md$/);
    assert.match(saved.metaPath.replace(/\\/g, '/'), /小说_故事\/百家问天\/chapter-/);
    assert.equal(readFileSync(saved.filePath, 'utf8'), '第三章正文。主角发现星火线索。');
    assert.equal(saved.saveDir, join(dir, '小说_故事', '百家问天'));

    const drafts = listChapterDrafts(dir);
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].title, '百家问天');
    assert.equal(drafts[0].chapterNumber, '3');
    assert.equal(drafts[0].scoreTotal, 88);
    assert.equal(drafts[0].saveDir, saved.saveDir);

    const revised = saveChapterDraft(dir, {
      genre: 'novel', title: saved.title, chapterNumber: '3',
      content: '第三章修订正文。', score: { total: 92 }
    });
    assert.notEqual(revised.filePath, saved.filePath);
    const byId = new Map(listChapterDrafts(dir).map(draft => [draft.id, draft]));
    assert.equal(readFileSync(byId.get(saved.id).filePath, 'utf8'), '第三章正文。主角发现星火线索。');
    assert.equal(readFileSync(byId.get(revised.id).filePath, 'utf8'), '第三章修订正文。');
    assert.equal(byId.get(saved.id).scoreTotal, 88);
    assert.equal(byId.get(revised.id).scoreTotal, 92);
    assert.deepEqual(readExistingChapterRange(dir, { fromChapter: 3 }).files.map(draft => draft.filePath), [revised.filePath]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('project chapter saves accept a Windows short path to the same project', t => {
  if (process.platform !== 'win32') return t.skip('requires Windows short paths');
  const shortPath = mkdtempSync(join(tmpdir(), 'writing-chapter-short-'));
  try {
    const project = realpathSync.native(shortPath);
    if (project.toLowerCase() === shortPath.toLowerCase()) return t.skip('temporary directory has no short path');
    const { projectId } = writingLib.ensureNovelProjectOwner(project);
    const options = { projectPath: project, projectId, sourceProjectId: projectId };
    assert.equal(writingLib.resolveChapterProjectSaveRoot(project, {
      ...options, saveRootDir: join(shortPath, 'drafts')
    }), join(project, 'drafts'));
    const saved = writingLib.saveChapterDraft(project, {
      ...options, saveRootDir: shortPath, genre: 'novel', chapterNumber: 1, content: 'short-path draft'
    });
    assert.equal(saved.filePath, join(project, '小说_故事', '第1章', '第1章.md'));
    assert.equal(writingLib.readExistingChapterRange(shortPath, options).files[0].content, 'short-path draft');
  } finally {
    rmSync(shortPath, { recursive: true, force: true });
  }
});

test('an owned chapter subfolder can save again without claiming a nested project', () => {
  const project = mkdtempSync(join(realpathSync.native(tmpdir()), 'writing-owned-save-folder-'));
  try {
    const { projectId } = writingLib.ensureNovelProjectOwner(project);
    const saveRootDir = join(project, 'drafts');
    const options = { projectPath: project, projectId, sourceProjectId: projectId, saveRootDir };
    const draft = { ...options, genre: 'novel', chapterNumber: 1, content: 'first version' };
    const first = writingLib.saveChapterDraft(project, draft);
    const second = writingLib.saveChapterDraft(project, { ...draft, content: 'second version' });
    assert.notEqual(first.filePath, second.filePath);
    assert.equal(writingLib.readExistingChapterRange(saveRootDir, options).files[0].content, 'second version');
    assert.equal(writingLib.listChapterDrafts(project, 100, options).length, 2);

    mkdirSync(join(saveRootDir, '.story-system'));
    assert.throws(() => writingLib.saveChapterDraft(project, draft), /另一个小说项目/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('chapter drafts support a custom save root directory', async () => {
  const defaultRoot = mkdtempSync(join(tmpdir(), 'writing-chapter-default-'));
  const customRoot = mkdtempSync(join(tmpdir(), 'writing-chapter-custom-'));
  try {
    const { saveChapterDraft } = await import('../lib.mjs');
    const saved = saveChapterDraft(defaultRoot, {
      saveRootDir: customRoot,
      genre: 'wechat',
      title: 'AI增长方法论',
      chapterNumber: '',
      content: '文章正文。'
    });
    assert.match(saved.filePath.replace(/\\/g, '/'), /微信公众号深度文\/AI增长方法论\/AI增长方法论\.md$/);
    assert.ok(saved.filePath.startsWith(customRoot));
    assert.equal(readFileSync(saved.filePath, 'utf8'), '文章正文。');
  } finally {
    rmSync(defaultRoot, { recursive: true, force: true });
    rmSync(customRoot, { recursive: true, force: true });
  }
});

test('frontend exposes editable chapter save root and submits it with chapter saves', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(html, /id="chapterSaveRoot"/);
  assert.match(html, /保存根目录/);
  assert.match(html, /\.hermes\/writing-studio\/chapters/);
  assert.match(js, /chapterSaveRoot/);
  assert.match(js, /saveRootDir/);
});
test('buildExistingChapterOptimizationInput turns plain language chapter range edits into a polish payload', () => {
  const input = buildExistingChapterOptimizationInput({
    fromChapter: '9',
    toChapter: '14',
    targetLength: '10000',
    instruction: '第9章到第14章都增加字数，补充县学暗线，语言更直白但有画面感',
    saveRootDir: 'C:\\Users\\Administrator\\Desktop\\Clawx\\Novels\\问天\\正文',
    title: '百家问天',
    genre: 'novel',
    tone: '东方奇幻、节奏紧凑',
    sourceText: '世界观和前文资料',
    chapterContent: '# 第009章\n旧书楼里风声很紧。'
  });
  assert.equal(input.taskType, 'polish');
  assert.equal(input.genre, 'novel');
  assert.equal(input.targetLength, '10000');
  assert.equal(input.chapterNumber, '9');
  assert.match(input.brief, /第9章到第14章/);
  assert.match(input.brief, /增加字数/);
  assert.match(input.sourceText, /当前待优化章节正文/);
  assert.match(input.sourceText, /旧书楼/);
});

test('frontend exposes existing chapter optimization controls for range-based plain language edits', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

  for (const id of ['chapterOptimizeDock', 'optimizeFromChapter', 'optimizeToChapter', 'optimizeTargetLength', 'chapterOptimizeInstruction', 'runChapterOptimization']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /现有章节优化要求/);
  assert.match(html, /第几章到第几章/);
  assert.match(js, /runExistingChapterOptimization/);
  assert.match(js, /buildExistingChapterOptimizationInput/);
  assert.match(css, /\.chapterOptimizeDock/);
});
