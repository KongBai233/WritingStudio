// Model profile configuration, OpenAI-compatible LLM API client, and Hermes CLI fallback.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { readOpenAICompletionStream } from './openai-stream.mjs';

function modelProfileId(profile = {}) {
  const seed = [profile.name, profile.engine, profile.provider, profile.baseUrl, profile.model].filter(Boolean).join('|') || `profile-${Date.now()}-${Math.random()}`;
  return crypto.createHash('sha1').update(seed).digest('hex').slice(0, 12);
}

function normalizeProfile(profile = {}, fallback = {}) {
  const merged = { ...fallback, ...profile };
  const engine = String(merged.engine || 'api').trim() || 'api';
  const model = String(merged.model || '').trim();
  const baseUrl = String(merged.baseUrl || '').trim();
  const provider = String(merged.provider || 'auto').trim() || 'auto';
  const name = String(merged.name || model || provider || '未命名模型').trim();
  return {
    id: String(merged.id || modelProfileId({ name, engine, provider, baseUrl, model })),
    name,
    engine,
    provider,
    model,
    baseUrl,
    apiKey: String(merged.apiKey || ''),
    temperature: Number.isFinite(Number(merged.temperature)) ? Number(merged.temperature) : 0.7
  };
}

function parseSimpleYamlScalar(text, section, key) {
  const lines = String(text || '').split(/\r?\n/);
  let inSection = false;
  for (const line of lines) {
    const sectionMatch = line.match(/^([A-Za-z0-9_-]+):\s*$/);
    if (sectionMatch) {
      inSection = sectionMatch[1] === section;
      continue;
    }
    if (!inSection) continue;
    const m = line.match(new RegExp(`^\\s+${key}:\\s*(.*)$`));
    if (m) return m[1].trim().replace(/^[\"']|[\"']$/g, '');
    if (/^\S/.test(line)) inSection = false;
  }
  return '';
}

export function readHermesCurrentModelProfile(home = os.homedir()) {
  const candidates = [
    path.join(home, '.hermes', 'config.yaml'),
    path.join(home, '.hermes', 'config.yml'),
    path.join(home, '.config', 'hermes', 'config.yaml'),
    path.join(home, '.config', 'hermes', 'config.yml')
  ];
  let model = '';
  let provider = 'auto';
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    model = parseSimpleYamlScalar(text, 'model', 'default') || model;
    provider = parseSimpleYamlScalar(text, 'model', 'provider') || provider;
    if (model || provider !== 'auto') break;
  }
  const suffix = [provider, model].filter(Boolean).join('/');
  return normalizeProfile({
    id: 'hermes-current-default',
    name: `Hermes 当前默认模型${suffix ? ` · ${suffix}` : ''}`,
    engine: 'hermes',
    provider: provider || 'auto',
    model,
    baseUrl: '',
    apiKey: '',
    temperature: 0.7
  });
}

function normalizeWorkflowStrategyOverrideValue(value = '') {
  return ['default', 'source', 'brief', 'off'].includes(String(value || '')) ? String(value) : 'default';
}

function normalizeWorkflowStrategyTemplateSnapshot(snapshot = {}) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const label = String(snapshot.label || '').trim();
  const summary = String(snapshot.summary || '').trim();
  const rawOverrides = snapshot.overrides;
  const overrides = Object.fromEntries(Object.entries(rawOverrides || {}).map(([stageKey, value]) => [String(stageKey || ''), normalizeWorkflowStrategyOverrideValue(value)]).filter(([stageKey]) => stageKey));
  if (!label || !Object.keys(overrides).length) return null;
  return { label, summary, overrides };
}

export function normalizeNovelWorkflowPreferencesConfig(config = {}) {
  const raw = config && typeof config === 'object' ? config.novelWorkflowPreferences : {};
  const normalized = {};
  for (const [workflowKey, state] of Object.entries(raw || {})) {
    if (!workflowKey || !state || typeof state !== 'object') continue;
    normalized[workflowKey] = {
      autoMountMode: state.autoMountMode === 'manual' ? 'manual' : 'handoff',
      strategyTemplateKey: ['foundation', 'import', 'sprint', 'cautious', 'snapshot', 'custom'].includes(String(state.strategyTemplateKey || '')) ? String(state.strategyTemplateKey) : 'custom',
      stageStrategyOverrides: Object.fromEntries(Object.entries(state.stageStrategyOverrides || {}).map(([stageKey, value]) => [String(stageKey || ''), normalizeWorkflowStrategyOverrideValue(value)]).filter(([stageKey]) => stageKey)),
      strategyTemplateSnapshot: normalizeWorkflowStrategyTemplateSnapshot(state.strategyTemplateSnapshot || null)
    };
  }
  return { ...config, novelWorkflowPreferences: normalized };
}

export const STAGE_MODEL_ROUTE_KEYS = Object.freeze(['planning', 'prose', 'review']);

const STAGE_TO_MODEL_ROUTE = Object.freeze({
  init: 'planning',
  architecture: 'planning',
  outline: 'planning',
  planning: 'planning',
  draft: 'prose',
  revision: 'prose',
  prose: 'prose',
  review: 'review',
  reverify: 'review',
  settle: 'review',
  backfill: 'review'
});

function normalizeStageModelRoutes(rawRoutes = {}, modelProfiles = []) {
  const validIds = new Set((Array.isArray(modelProfiles) ? modelProfiles : []).map(profile => profile.id));
  const source = rawRoutes && typeof rawRoutes === 'object' && !Array.isArray(rawRoutes) ? rawRoutes : {};
  const normalized = {};
  for (const key of STAGE_MODEL_ROUTE_KEYS) {
    const id = String(source[key] || '').trim();
    normalized[key] = id && validIds.has(id) ? id : '';
  }
  return normalized;
}

export function normalizeModelProfilesConfig(config = {}, { hermesProfile = null } = {}) {
  const hasLegacyApiValues = Boolean(String(config.model || '').trim() || String(config.baseUrl || '').trim() || String(config.apiKey || '').trim());
  const legacyProfile = (!Array.isArray(config.modelProfiles) && hasLegacyApiValues) ? normalizeProfile({
    name: config.profileName || config.model || '主 API',
    engine: 'api',
    provider: config.provider || 'auto',
    model: config.model || '',
    baseUrl: config.baseUrl || '',
    apiKey: config.apiKey || '',
    temperature: config.temperature ?? 0.7
  }) : null;
  const map = new Map();
  for (const raw of Array.isArray(config.modelProfiles) ? config.modelProfiles : []) {
    const profile = normalizeProfile(raw);
    if (profile.engine !== 'api') continue;
    if (!profile.model && !profile.baseUrl && !profile.apiKey) continue;
    map.set(profile.id, profile);
  }
  if (legacyProfile && !map.has(legacyProfile.id)) map.set(legacyProfile.id, legacyProfile);
  const modelProfiles = [...map.values()];
  const requestedCurrent = String(config.currentProfileId || '');
  const current = modelProfiles.find(p => p.id === requestedCurrent) || modelProfiles[0] || null;
  return normalizeNovelWorkflowPreferencesConfig({
    ...config,
    modelProfiles,
    currentProfileId: current?.id || '',
    stageModelRoutes: normalizeStageModelRoutes(config.stageModelRoutes, modelProfiles),
    engine: 'api',
    provider: current?.provider || config.provider || 'auto',
    model: current?.model || config.model || '',
    baseUrl: current?.baseUrl || config.baseUrl || '',
    apiKey: current?.apiKey || config.apiKey || '',
    temperature: current?.temperature ?? (Number.isFinite(Number(config.temperature)) ? Number(config.temperature) : 0.7)
  });
}

export function updateStageModelRoutes(config = {}, routes = {}) {
  const normalized = normalizeModelProfilesConfig(config);
  const merged = {
    ...(normalized.stageModelRoutes || {}),
    ...(routes && typeof routes === 'object' && !Array.isArray(routes) ? routes : {})
  };
  return normalizeModelProfilesConfig({
    ...normalized,
    stageModelRoutes: normalizeStageModelRoutes(merged, normalized.modelProfiles)
  });
}

export function resolveStageModelConfig(config = {}, stage = '') {
  const normalized = normalizeModelProfilesConfig(config);
  const routeKey = STAGE_TO_MODEL_ROUTE[String(stage || '').trim().toLowerCase()] || '';
  const targetId = routeKey ? String(normalized.stageModelRoutes?.[routeKey] || '').trim() : '';
  if (!targetId || targetId === normalized.currentProfileId) return normalized;
  const found = normalized.modelProfiles.find(profile => profile.id === targetId);
  if (!found) return normalized;
  return selectModelProfile(normalized, found.id);
}

export function upsertModelProfile(config = {}, profile = {}) {
  const normalized = normalizeModelProfilesConfig(config);
  const nextProfile = normalizeProfile(profile);
  const profiles = normalized.modelProfiles.filter(p => p.id !== nextProfile.id);
  profiles.push(nextProfile);
  return normalizeModelProfilesConfig({ ...normalized, modelProfiles: profiles, currentProfileId: nextProfile.id });
}

export function selectModelProfile(config = {}, profileId = '') {
  const normalized = normalizeModelProfilesConfig(config);
  const found = normalized.modelProfiles.find(p => p.id === profileId);
  if (!found) throw new Error('未找到要切换的大模型配置');
  return normalizeModelProfilesConfig({ ...normalized, currentProfileId: found.id });
}

export function removeModelProfile(config = {}, profileId = '') {
  const normalized = normalizeModelProfilesConfig(config);
  if (!normalized.modelProfiles.some(p => p.id === profileId)) return normalized;
  const profiles = normalized.modelProfiles.filter(p => p.id !== profileId);
  const currentProfileId = normalized.currentProfileId === profileId ? (profiles[0]?.id || '') : normalized.currentProfileId;
  if (!profiles.length) {
    return normalizeModelProfilesConfig({
      ...normalized,
      modelProfiles: [],
      currentProfileId: '',
      profileName: '',
      provider: 'auto',
      model: '',
      baseUrl: '',
      apiKey: '',
      temperature: 0.7
    });
  }
  return normalizeModelProfilesConfig({ ...normalized, modelProfiles: profiles, currentProfileId });
}

export function reorderModelProfiles(config = {}, profileId = '', direction = 'up') {
  const normalized = normalizeModelProfilesConfig(config);
  const profiles = [...normalized.modelProfiles];
  const index = profiles.findIndex(p => p.id === profileId);
  if (index < 0) throw new Error('未找到要调整顺序的大模型配置');
  const delta = direction === 'down' ? 1 : -1;
  const nextIndex = index + delta;
  if (nextIndex < 0 || nextIndex >= profiles.length) return normalized;
  [profiles[index], profiles[nextIndex]] = [profiles[nextIndex], profiles[index]];
  const currentProfileId = nextIndex === 0 ? profileId : normalized.currentProfileId;
  return normalizeModelProfilesConfig({ ...normalized, modelProfiles: profiles, currentProfileId });
}

export function validateOpenAICompatibleConfig({ baseUrl, apiKey, model } = {}) {
  const cleanBaseUrl = String(baseUrl || '').trim();
  const cleanApiKey = String(apiKey || '').trim();
  const cleanModel = String(model || '').trim();
  if (!cleanBaseUrl) throw new Error('LLM API Base URL 不能为空，请填写例如 https://api.deepseek.com/v1');
  if (!/^https?:\/\//i.test(cleanBaseUrl)) throw new Error('LLM API Base URL 格式不正确，必须以 http:// 或 https:// 开头');
  if (!cleanModel) throw new Error('LLM API Model 不能为空，请填写模型名，例如 deepseek-chat');
  if (!cleanApiKey) throw new Error('LLM API API Key 不能为空，请填写平台提供的密钥');
  if (/[^\x20-\x7E]/.test(cleanApiKey) || /\s/.test(cleanApiKey)) {
    throw new Error('LLM API Key 填写有误：检测到中文或空格。请只填写平台提供的英文/数字密钥，不要粘贴 Prompt、说明文字或模型名称。');
  }
  return { baseUrl: cleanBaseUrl.replace(/\/$/, ''), apiKey: cleanApiKey, model: cleanModel };
}

function validateModelDiscoveryConfig({ baseUrl, apiKey } = {}) {
  const cleanBaseUrl = String(baseUrl || '').trim();
  const cleanApiKey = String(apiKey || '').trim();
  if (!cleanBaseUrl) throw new Error('检测模型前请填写 LLM API Base URL');
  if (!/^https?:\/\//i.test(cleanBaseUrl)) throw new Error('LLM API Base URL 格式不正确，必须以 http:// 或 https:// 开头');
  if (!cleanApiKey) throw new Error('检测模型前请填写 API Key');
  if (/[^\x20-\x7E]/.test(cleanApiKey) || /\s/.test(cleanApiKey)) throw new Error('API Key 填写有误：检测到中文或空格');
  return { baseUrl: cleanBaseUrl.replace(/\/+$/, ''), apiKey: cleanApiKey };
}

export async function discoverOpenAICompatibleModels({ baseUrl, apiKey } = {}, requester = fetch, options = {}) {
  const config = validateModelDiscoveryConfig({ baseUrl, apiKey });
  const url = `${config.baseUrl}/models`;
  const timeoutMs = options.timeoutMs ?? 120000;
  const { response, body } = await requestWithTimeout(requester, url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${config.apiKey}`, Accept: 'application/json' }
  }, timeoutMs, consumeResponseBody);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('模型检测失败：请检查 API Key 或模型列表读取权限');
    if (response.status === 404) throw new Error('该 API 可能不支持标准 /models 接口，请手动填写 Model');
    const message = formatLLMApiError(response.status, body, url).split(config.apiKey).join('[REDACTED]');
    throw new Error(message);
  }
  let payload;
  try { payload = JSON.parse(body); }
  catch { throw new Error('模型列表响应不是有效 JSON，请手动填写 Model'); }
  const models = [...new Set((Array.isArray(payload?.data) ? payload.data : [])
    .map(item => String(item?.id || '').trim())
    .filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'en'));
  if (!models.length) throw new Error('接口响应成功，但未检测到可用模型，请手动填写 Model');
  return models;
}

export function formatLLMApiError(status, body = '', url = '') {
  const text = String(body || '');
  if (status === 524) {
    return 'LLM API 524：网关等待上游模型响应超时。建议稍后重试、换一个模型，或检查 API 服务状态；仅延长本地超时不能改变网关的等待上限。';
  }
  const host = (() => {
    try { return new URL(url).host; } catch { return ''; }
  })();
  const isHtml = /<!DOCTYPE html>|<html[\s>]/i.test(text);
  const title = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
    ?.replace(/\s+/g, ' ')
    ?.trim();
  const cloudflareTimeout = status === 504 && (/Gateway time-out/i.test(text) || /Cloudflare/i.test(text));
  if (cloudflareTimeout) {
    return `LLM API 504：${host || 'API 网关'} 网关超时（Gateway time-out）。这通常是上游模型/中转站响应太慢或临时不可用，不是 Writing Studio 本地故障。建议：稍后重试、换一个模型、缩短输入/减少参考资料，或换一个更稳定的 Base URL。`;
  }
  if (isHtml) {
    return `LLM API ${status}：API 服务返回了 HTML 错误页${title ? `（${title}` : ''}${title ? '）' : ''}。请检查 Base URL、模型、额度和服务状态。`;
  }
  const compact = text.replace(/\s+/g, ' ').trim();
  return `LLM API ${status}: ${compact.slice(0, 800)}${compact.length > 800 ? '…' : ''}`;
}

function formatLLMNetworkError(error, url = '') {
  const code = String(error?.cause?.code || error?.code || '').trim();
  if (error?.message !== 'fetch failed' && !code) return error;
  const host = (() => {
    try { return new URL(url).host; } catch { return 'API 服务'; }
  })();
  if (code === 'UND_ERR_CONNECT_TIMEOUT') {
    return new Error(`LLM API 连接超时：无法连接 ${host}（${code}）。请检查网络、DNS、代理或 Base URL。`, { cause: error });
  }
  return new Error(`LLM API 网络请求失败：${host}${code ? `（${code}）` : ''}。请检查网络、DNS、代理或 Base URL。`, { cause: error });
}

async function requestWithTimeout(requester, url, requestOptions, timeoutMs = 120000, consumeResponse = null) {
  const controller = new AbortController();
  let timedOut = false;
  let rejectTimeout;
  const timeout = new Promise((_, reject) => { rejectTimeout = reject; });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
    rejectTimeout(new Error(`LLM API 请求超时（${timeoutMs}ms）`));
  }, timeoutMs);
  const operation = (async () => {
    const response = await requester(url, { ...requestOptions, signal: controller.signal });
    return consumeResponse ? consumeResponse(response, controller.signal) : response;
  })();
  // Prevent an unhandled rejection if the timeout wins Promise.race and the aborted request rejects on a later tick.
  operation.catch(() => {});
  try {
    return await Promise.race([operation, timeout]);
  } catch (error) {
    if (timedOut) throw new Error(`LLM API 请求超时（${timeoutMs}ms）`);
    throw formatLLMNetworkError(error, url);
  } finally {
    clearTimeout(timer);
  }
}

async function readResponseBody(response) {
  if (typeof response?.text === 'function') return await response.text();
  if (typeof response?.json === 'function') return JSON.stringify(await response.json());
  return '';
}

async function consumeResponseBody(response) {
  return { response, body: await readResponseBody(response) };
}

function openAIMessageContentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => {
    if (typeof part === 'string') return part;
    return part?.type === 'text' && typeof part.text === 'string' ? part.text : '';
  }).join('');
}

function requireOpenAIFinalText(choice, requireComplete = false) {
  const output = openAIMessageContentText(choice?.message?.content);
  if (!output.trim()) {
    const finishReason = String(choice?.finish_reason || '').trim();
    const hasReasoning = typeof choice?.message?.reasoning_content === 'string'
      && Boolean(choice.message.reasoning_content.trim());
    const details = [
      finishReason ? `finish_reason=${finishReason}` : '',
      hasReasoning ? '响应只有内部推理、没有最终文本' : ''
    ].filter(Boolean).join('；');
    throw new Error(`LLM API 未返回可用的最终文本${details ? `（${details}）` : ''}`);
  }
  if (requireComplete && choice?.finish_reason === 'length') {
    throw new Error('LLM API 输出因 token 上限截断，请减少单次生成内容或调整输出上限');
  }
  if (requireComplete && choice?.finish_reason && choice.finish_reason !== 'stop') {
    throw new Error('LLM API 响应未正常完成，请检查模型或 API 服务状态');
  }
  return output;
}

export async function callOpenAICompatible({ baseUrl, apiKey, model, prompt, temperature = 0.7 }, options = {}) {
  const config = validateOpenAICompatibleConfig({ baseUrl, apiKey, model });
  const url = `${config.baseUrl}/chat/completions`;
  const timeoutMs = options.timeoutMs ?? 120000;
  const maxTokens = Number.parseInt(options.maxTokens, 10);
  const started = performance.now();
  const telemetry = { transport: null, headersMs: null, firstByteMs: null, firstTextMs: null,
    receivedBytes: 0, textCharacters: 0, completed: false, totalMs: 0 };
  const elapsed = () => Math.round(performance.now() - started);
  try {
    const { response: res, body, choice } = await requestWithTimeout(options.requester || fetch, url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        temperature,
        ...(options.stream === true ? { stream: true } : {}),
        ...(Number.isFinite(maxTokens) && maxTokens > 0 ? { max_tokens: maxTokens } : {}),
        messages: [{ role: 'user', content: prompt }]
      })
    }, timeoutMs, async (response, signal) => {
      telemetry.headersMs = elapsed();
      if (response.ok && /^text\/event-stream(?:\s*;|$)/i.test(response.headers?.get('content-type') || '')) {
        telemetry.transport = 'sse';
        return { response, choice: await readOpenAICompletionStream(response, signal, typeof options.onTelemetry === 'function' ? progress => {
          if (progress.receivedBytes > 0) {
            telemetry.firstByteMs ??= elapsed();
            telemetry.receivedBytes = progress.receivedBytes;
          }
          if (progress.textCharacters > 0) {
            telemetry.firstTextMs ??= elapsed();
            telemetry.textCharacters = progress.textCharacters;
          }
        } : null) };
      }
      telemetry.transport = 'json';
      return consumeResponseBody(response);
    });
    if (!res.ok) throw new Error(formatLLMApiError(res.status, body, url));
    let output;
    if (choice) output = requireOpenAIFinalText(choice);
    else {
      let json;
      try { json = JSON.parse(body); }
      catch { throw new Error('LLM API 响应不是有效 JSON'); }
      output = requireOpenAIFinalText(json?.choices?.[0], options.stream === true);
    }
    telemetry.completed = true;
    telemetry.textCharacters = [...output].length;
    return output;
  } finally {
    telemetry.totalMs = elapsed();
    try { Promise.resolve(options.onTelemetry?.({ ...telemetry })).catch(() => {}); } catch {}
  }
}

export async function testOpenAICompatibleConnection({ baseUrl, apiKey, model } = {}, requester = fetch, options = {}) {
  const config = validateOpenAICompatibleConfig({ baseUrl, apiKey, model });
  const url = `${config.baseUrl}/chat/completions`;
  const timeoutMs = options.timeoutMs ?? 120000;
  const { response: res, body } = await requestWithTimeout(requester, url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      max_tokens: 8,
      messages: [{ role: 'user', content: 'ping' }]
    })
  }, timeoutMs, consumeResponseBody);
  if (!res.ok) {
    throw new Error(formatLLMApiError(res.status, body, url));
  }
  let json = {};
  try { json = JSON.parse(body); }
  catch { throw new Error('LLM API 响应不是有效 JSON'); }
  const output = requireOpenAIFinalText(json?.choices?.[0]);
  return { ok: true, model: config.model, baseUrl: config.baseUrl, output };
}

export async function callConfiguredApis(config = {}, prompt = '', caller = null, options = {}) {
  const normalized = normalizeModelProfilesConfig(config);
  const byId = new Map(normalized.modelProfiles.map(profile => [profile.id, profile]));
  const runtimeProfile = {
    id: 'runtime-current-api',
    name: normalized.currentProfileId ? '主 API' : '当前表单 API',
    engine: 'api',
    provider: normalized.provider || 'auto',
    model: normalized.model || '',
    baseUrl: normalized.baseUrl || '',
    apiKey: normalized.apiKey || '',
    temperature: normalized.temperature ?? 0.7
  };
  const seen = new Set();
  const dedupe = (profile) => {
    if (!profile || profile.engine !== 'api') return false;
    if (!profile.baseUrl && !profile.model && !profile.apiKey) return false;
    const key = [profile.baseUrl || '', profile.model || '', profile.apiKey || ''].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  const orderedProfiles = [
    runtimeProfile,
    byId.get(normalized.currentProfileId),
    ...normalized.modelProfiles.filter(profile => profile.id !== normalized.currentProfileId)
  ].filter(dedupe);
  if (!orderedProfiles.length) {
    throw new Error('请先配置主 API：填写 Model、Base URL、API Key 后保存 API 配置。');
  }
  const invoke = caller || ((profile, textPrompt, requestOptions) => callOpenAICompatible({
    baseUrl: profile.baseUrl,
    apiKey: profile.apiKey,
    model: profile.model,
    prompt: textPrompt,
    temperature: profile.temperature
  }, requestOptions));
  const failures = [];
  for (const profile of orderedProfiles) {
    try {
      return await invoke(profile, prompt, options);
    } catch (error) {
      failures.push(`${profile.name || profile.model || profile.baseUrl}: ${error.message}`);
    }
  }
  throw new Error(`主 API 与备用 API 均调用失败：${failures.join('；')}`);
}

export async function runHermes(prompt, { skills = [], provider = 'auto', model = '' } = {}) {
  const normalizedSkills = [...new Set((skills || []).map(s => String(s || '').trim()).filter(Boolean))];
  try {
    return await spawnHermes(prompt, { skills: normalizedSkills, provider, model });
  } catch (firstError) {
    // If the user typed an API-only model name in Hermes mode, Hermes may exit
    // without a useful error. Retry once with the default model so the Studio
    // remains usable, but surface the fallback in the output.
    if (model) {
      const output = await spawnHermes(prompt, { skills: normalizedSkills, provider, model: '' });
      return `提示：指定模型“${model}”调用失败，已自动改用 Hermes 默认模型。原始错误：${firstError.message}\n\n${output}`;
    }
    throw firstError;
  }
}

const HERMES_PROMPT_CHUNK_CHARS = 55000;

export function createHermesPromptBundle(prompt, tmpRoot = os.tmpdir()) {
  const dir = path.join(tmpRoot, `writing-studio-hermes-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const text = String(prompt || '');
  const files = [];
  for (let i = 0; i < Math.max(1, Math.ceil(text.length / HERMES_PROMPT_CHUNK_CHARS)); i += 1) {
    const file = path.join(dir, `prompt-${String(i + 1).padStart(3, '0')}.md`);
    fs.writeFileSync(file, text.slice(i * HERMES_PROMPT_CHUNK_CHARS, (i + 1) * HERMES_PROMPT_CHUNK_CHARS), { mode: 0o600 });
    files.push(file);
  }
  const fileList = files.map((file, idx) => `${idx + 1}. ${file}`).join('\n');
  const query = `请按顺序读取下面 ${files.length} 个本地临时文件，把它们拼接为完整用户任务指令，然后直接执行该写作/润色/评审任务。\n\n重要要求：\n- 文件内容本身就是完整任务，不要只总结文件。\n- 不要输出读取过程，不要提到临时文件。\n- 如果文件中要求生成正文、续写、润色或评分，请直接给出最终结果。\n\n临时文件列表：\n${fileList}`;
  return { dir, files, query };
}

function cleanupPromptBundle(bundle) {
  if (!bundle?.dir) return;
  fs.rm(bundle.dir, { recursive: true, force: true }, () => {});
}

function spawnHermes(prompt, { skills = [], provider = 'auto', model = '' } = {}) {
  return new Promise((resolve, reject) => {
    const bundle = createHermesPromptBundle(prompt);
    const args = ['chat', '-Q', '-q', bundle.query, '--provider', provider || 'auto', '--max-turns', '40'];
    if (model) args.push('-m', model);
    if (skills.length) args.push('-s', skills.join(','));
    const child = spawn('hermes', args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    let out = '', err = '';
    child.stdout.on('data', d => out += d.toString());
    child.stderr.on('data', d => err += d.toString());
    child.on('error', error => {
      cleanupPromptBundle(bundle);
      reject(error);
    });
    child.on('close', code => {
      cleanupPromptBundle(bundle);
      if (code === 0) return resolve(out.trim());
      const message = [err.trim(), out.trim(), `hermes exited ${code}`].filter(Boolean).join('\n');
      reject(new Error(message));
    });
  });
}
