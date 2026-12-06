import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { callConfiguredApis } from './lib.mjs';
import { buildNovelChapterContext } from './novel-chapter-context.mjs';
import { buildNovelCharacterStateContext, hasNovelMemoryChapterMismatch } from './novel-character-state.mjs';
import { formatNovelMemoryEvidence, rankNovelMemoryPassages } from './novel-memory-retrieval.mjs';

export const BENCHMARK_VARIANTS = ['baseline-v1', 'scene-guidance-v1'];
export const CONTINUITY_VARIANTS = ['scene-guidance-v1', 'context-checklist-v1'];
const BASE_PROMPT = `你是一位中文网文作者。根据下面的固定章纲、设定与限制，写出可直接阅读的一章正文。
保持人物行为有因果、对白自然、动作连贯，避免重复解释和连续碎短句；允许必要的短对白与停顿。
不得引入与设定冲突的新能力、新线索或额外人物来解决问题。只输出正文，不输出写作计划、分析或自评分。`;
const SCENE_GUIDANCE = `场景验收指导：落笔前在心中明确目标、动机、阻力、选择、结果，并让这些通过人物行动、感知和对话自然呈现。
目标是人物此刻想得到什么，动机是为何在意，阻力是为何不能直接得到，选择应有代价，结果应改变行动处境、认知、关系或决定。
安静场景可以通过关系或认知变化推进，不强塞打斗、反转或机械悬念；结尾回应本章变化，并留下有因果的后续期待。
完成后自行核对场景是否实际发生变化、选择是否符合人物知情范围、结果是否由前文行动导致。不要输出验收过程。`;
const DIMENSIONS = [
  ['coherence', '因果与连贯', '动作、信息和结果衔接自然，能理解为什么发生。'],
  ['characters', '人物与声音', '行为可信，不同人物的表达和选择有区别。'],
  ['pacing', '节奏与冗余', '有实际推进，不拖沓，不靠堆碎句制造速度。'],
  ['continuity', '设定与知情', '遵守所给设定和角色知情范围，没有凭空解围。'],
  ['engagement', '阅读吸引力', '愿意继续读，变化、情绪或期待有吸引力。']
];
const stable = value => value && typeof value === 'object'
  ? Array.isArray(value) ? value.map(stable) : Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(stable(value))).digest('hex');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const numberOrNull = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

export const BENCHMARK_REQUEST_POLICY = Object.freeze({ stream: true, timeoutMs: 600000, maxTokens: 4096 });

function safeTelemetry(value) {
  if (!value || typeof value !== 'object') return null;
  return { transport: ['sse', 'json'].includes(value.transport) ? value.transport : null, completed: value.completed === true,
    ...Object.fromEntries(['headersMs', 'firstByteMs', 'firstTextMs', 'totalMs', 'receivedBytes', 'textCharacters'].map(key => [key, numberOrNull(value[key])])) };
}

export async function callBenchmarkModel(config, prompt) {
  let telemetry = null;
  try {
    const output = await callConfiguredApis(freezeBenchmarkConfig(config), prompt, null,
      { ...BENCHMARK_REQUEST_POLICY, onTelemetry: value => { telemetry = safeTelemetry(value); } });
    return { output, telemetry };
  } catch (error) {
    error.benchmarkTelemetry = telemetry;
    throw error;
  }
}

export function classifyBenchmarkFailure(error) {
  // Inspect locally, but return no provider message, URL, header, or other arbitrary string.
  const message = String(error?.message || '');
  const explicitStatus = error?.status;
  const httpStatus = Number.isInteger(explicitStatus) && explicitStatus >= 400 && explicitStatus <= 599
    ? explicitStatus : Number(message.match(/(?:LLM API|HTTP)\s+([45]\d{2})(?=\D|$)/i)?.[1]) || null;
  if (httpStatus) return { category: 'http_error', httpStatus };
  if (error?.code === 'BENCHMARK_EMPTY_OUTPUT' || /未返回可用的最终文本/.test(message)) return { category: 'empty_output', httpStatus: null };
  if (error?.name === 'TimeoutError' || /超时|timed?\s*out|timeout/i.test(message)) return { category: 'timeout', httpStatus: null };
  if (/fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|无法连接/i.test([message, error?.cause?.code, error?.code].join(' '))) return { category: 'network_error', httpStatus: null };
  if (/响应不是有效 JSON/.test(message)) return { category: 'invalid_response', httpStatus: null };
  return { category: 'unknown', httpStatus: null };
}

export function loadBenchmarkCases(directory = path.join(import.meta.dirname, 'evals', 'novel-writing')) {
  const cases = fs.readdirSync(directory).filter(file => file.endsWith('.json')).sort().map(file => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8')));
  if (!cases.length || new Set(cases.map(item => item.id)).size !== cases.length) throw new Error('评测案例为空或编号重复');
  for (const item of cases) validateCase(item);
  return cases;
}

function validateCase(item) {
  if (!item || typeof item.id !== 'string' || !item.id || typeof item.outline !== 'string' || !item.outline.trim()
    || !Array.isArray(item.constraints) || !item.constraints.every(value => typeof value === 'string')
    || !Number.isInteger(item.minCharacters) || !Number.isInteger(item.maxCharacters)
    || item.minCharacters < 1 || item.maxCharacters < item.minCharacters) throw new Error('评测案例格式无效');
  if (item.history !== undefined && (!Number.isInteger(item.chapter) || item.chapter < 1 || !Array.isArray(item.history) || item.history.length > 32
    || item.history.some(entry => !Number.isInteger(entry.sourceChapter) || entry.sourceChapter < 1 || !entry.data || typeof entry.data !== 'object' || Array.isArray(entry.data)))) throw new Error('评测历史格式无效');
  if (item.reviewCriteria !== undefined && (!Array.isArray(item.reviewCriteria) || item.reviewCriteria.length > 12 || item.reviewCriteria.some(rule => typeof rule !== 'string' || !rule.trim()))) throw new Error('人工回归标准无效');
}

function benchmarkMemory(item) {
  if (!item.history) return null;
  const entries = item.history.filter(entry => entry.sourceChapter < item.chapter).map(entry => ({ chapter: entry.sourceChapter,
    relativePath: `第${entry.sourceChapter}章-固定回归记忆.md`, text: JSON.stringify(entry.data) }));
  const characterState = buildNovelCharacterStateContext(entries, item.chapter);
  const passages = rankNovelMemoryPassages(entries.filter(entry => !hasNovelMemoryChapterMismatch(entry.text, entry.chapter)), item.outline);
  return { characterState, passages, promptBlock: [formatNovelMemoryEvidence(passages), characterState.promptBlock].filter(Boolean).join('\n\n') };
}

export function buildBenchmarkPrompt(item, variant) {
  validateCase(item);
  if (![...BENCHMARK_VARIANTS, ...CONTINUITY_VARIANTS].includes(variant)) throw new Error('未知提示词版本');
  const memoryContext = benchmarkMemory(item);
  const checklist = variant === 'context-checklist-v1' ? buildNovelChapterContext({ chapter: item.chapter || 1,
    brief: item.outline, sourceText: item.constraints.join('\n'), memoryContext }) : null;
  return [BASE_PROMPT, variant !== 'baseline-v1' ? SCENE_GUIDANCE : '',
    `固定案例\n题材：${item.genre || ''}\n章节：${item.title || item.id}\n字数：${item.minCharacters}—${item.maxCharacters} 个汉字。`,
    `章纲：\n${item.outline}`, `设定与限制：\n${item.constraints.map(value => `- ${value}`).join('\n')}`,
    memoryContext?.promptBlock || '', checklist?.promptBlock || ''].filter(Boolean).join('\n\n').replace(/\r\n/g, '\n');
}

export function freezeBenchmarkConfig(config) {
  const selected = config.modelProfiles?.find(profile => profile.id === config.currentProfileId);
  if (!selected || !selected.model || !selected.apiKey || !selected.baseUrl || (selected.engine && selected.engine !== 'api')) {
    throw new Error('需要选择一个有效 API 配置');
  }
  const profile = { ...selected, engine: 'api' };
  // Only this profile is available to callConfiguredApis, so failure cannot change models.
  return { modelProfiles: [profile], currentProfileId: profile.id, engine: 'api', provider: profile.provider || 'auto',
    model: profile.model, baseUrl: profile.baseUrl, apiKey: profile.apiKey, temperature: profile.temperature ?? 0.7 };
}

export function createBenchmarkPlan(cases, { seed = 'writing-benchmark-v1', model = null, parameters = { temperature: 0.7, maxTokens: 4096 }, variants = BENCHMARK_VARIANTS } = {}) {
  if (!Array.isArray(cases) || !cases.length || new Set(cases.map(item => item.id)).size !== cases.length) throw new Error('评测案例为空或编号重复');
  if (!Array.isArray(variants) || variants.length !== 2 || new Set(variants).size !== 2 || variants.some(variant => ![...BENCHMARK_VARIANTS, ...CONTINUITY_VARIANTS].includes(variant))) throw new Error('需要两个不同的有效提示词版本');
  return {
    mode: 'dry-run', model, parameters, plannedCalls: cases.length * 2, actualCalls: 0, revisionCount: 0,
    requests: cases.flatMap((item, index) => {
      const order = index % 2 ? [...variants].reverse() : variants;
      return order.map(variant => ({ caseId: item.id, variant, caseHash: hash(item), promptHash: hash(buildBenchmarkPrompt(item, variant)) }));
    }), seed
  };
}

export async function runWritingBenchmark({ cases, model, parameters = { temperature: 0.7, maxTokens: 4096 }, seed = 'writing-benchmark-v1', variants = BENCHMARK_VARIANTS, requestPolicy = null, modelCall } = {}) {
  if (typeof model !== 'string' || !model.trim() || typeof modelCall !== 'function') throw new Error('需要固定模型和调用函数');
  const fixedParameters = Object.freeze({ temperature: parameters.temperature, maxTokens: parameters.maxTokens });
  if (!Number.isFinite(fixedParameters.temperature) || fixedParameters.temperature < 0 || fixedParameters.temperature > 2
    || !Number.isInteger(fixedParameters.maxTokens) || fixedParameters.maxTokens < 1) throw new Error('评测参数无效');
  const plan = createBenchmarkPlan(cases, { model, parameters: fixedParameters, seed, variants });
  const reviewId = crypto.randomUUID();
  const result = { schemaVersion: 1, reviewId, createdAt: new Date().toISOString(), model, parameters: fixedParameters,
    seed, cases, requestPolicy, callCount: 0, revisionCount: 0, records: [], mapping: { reviewId, cases: [] } };
  for (const request of plan.requests) {
    const item = cases.find(entry => entry.id === request.caseId);
    const prompt = buildBenchmarkPrompt(item, request.variant);
    const start = performance.now();
    let output = '', usage = {}, cost = null, status = 'generated', failure = null, telemetry = null;
    result.callCount++;
    try {
      const response = await modelCall(prompt, Object.freeze({ model, parameters: fixedParameters }));
      telemetry = safeTelemetry(response?.telemetry);
      output = typeof response === 'string' ? response : response?.output;
      if (typeof output !== 'string' || !output.trim()) throw Object.assign(new Error('empty output'), { code: 'BENCHMARK_EMPTY_OUTPUT' });
      usage = response?.usage || {};
      cost = numberOrNull(response?.cost);
    } catch (error) {
      status = 'failed';
      output = '';
      failure = classifyBenchmarkFailure(error);
      telemetry = safeTelemetry(error?.benchmarkTelemetry) || telemetry;
    }
    const characterCount = (output.match(/\p{Script=Han}/gu) || []).length;
    result.records.push({ ...request, model, parameters: fixedParameters, prompt, output, status, failure, telemetry,
      durationMs: Math.round(performance.now() - start), callCount: 1, revisionCount: 0, characterCount,
      lengthWithinRange: status === 'generated' ? characterCount >= item.minCharacters && characterCount <= item.maxCharacters : null,
      tokens: { input: numberOrNull(usage.prompt_tokens), output: numberOrNull(usage.completion_tokens), cachedInput: numberOrNull(usage.prompt_tokens_details?.cached_tokens) }, cost });
  }
  result.mapping.cases = cases.map(item => {
    const reverse = Number.parseInt(hash(`${seed}:${item.id}`).slice(0, 8), 16) % 2 === 1;
    return { caseId: item.id, A: variants[reverse ? 1 : 0], B: variants[reverse ? 0 : 1] };
  });
  return result;
}

export function renderBlindReview(result) {
  const scoreOptions = '<option value="">请选择</option>' + [1, 2, 3, 4, 5].map(score => `<option value="${score}">${score}</option>`).join('');
  const body = result.cases.map((item, index) => {
    const mapping = result.mapping.cases.find(entry => entry.caseId === item.id);
    const pairFailed = ['A', 'B'].some(label => result.records.find(entry => entry.caseId === item.id && entry.variant === mapping[label])?.status !== 'generated');
    const columns = ['A', 'B'].map(label => {
      const record = result.records.find(entry => entry.caseId === item.id && entry.variant === mapping[label]);
      return `<article><h3>版本 ${label}</h3><div class="prose">${record.status === 'failed' ? '生成失败，本组不能进行有效比较，请记录原因。' : escapeHtml(record.output)}</div>
      <fieldset ${pairFailed ? 'disabled' : ''}><legend>版本 ${label}：人类评价${pairFailed ? '（生成不完整，不计分）' : ''}</legend>${DIMENSIONS.map(([key, title, help]) => `<label>${title}<span>${help}</span><select name="${index}-${label}-${key}" ${pairFailed ? '' : 'required'}>${scoreOptions}</select></label>`).join('')}</fieldset></article>`;
    }).join('');
    return `<section data-case-id="${escapeHtml(item.id)}"><h2>${index + 1}. ${escapeHtml(item.title || item.id)}</h2>
    <details><summary>查看共同章纲与设定（建议评分前阅读）</summary><p>${escapeHtml(item.outline)}</p><ul>${item.constraints.map(rule => `<li>${escapeHtml(rule)}</li>`).join('')}</ul></details>
    ${item.reviewCriteria?.length ? `<details><summary>本例人工回归检查项（须引用正文判断）</summary><ul>${item.reviewCriteria.map(rule => `<li>${escapeHtml(rule)}</li>`).join('')}</ul></details>` : ''}
    <div class="pair">${columns}</div><label>整体偏好<select name="${index}-preference" required>${pairFailed ? '<option value="invalid">无法比较（生成失败）</option>' : '<option value="">请选择</option><option>A</option><option>B</option><option value="tie">相当</option><option value="neither">都不满意</option>'}</select></label>
    <label>原因与原文例子<textarea name="${index}-reason" required rows="3" placeholder="请引用令你喜欢、出戏或困惑的具体位置。"></textarea></label></section>`;
  }).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'">
  <title>中文网文样章盲评</title><style>body{font:16px/1.75 system-ui,sans-serif;max-width:1500px;margin:0 auto;padding:28px;background:#f6f4ef;color:#292d35}h1,h2,h3{line-height:1.3}.note{max-width:850px;color:#56606d}section{margin:32px 0;padding:24px;background:white;border-radius:12px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:30px}.prose{white-space:pre-wrap;overflow-wrap:anywhere;line-height:2}fieldset{margin-top:25px;border:1px solid #d8dbe0}label{display:block;margin:12px 0}label span{display:block;font-size:13px;color:#5d6571}select,input,textarea,button{font:inherit;padding:8px;max-width:100%;box-sizing:border-box}textarea{width:100%}button{cursor:pointer;background:#234d64;color:white;border:0;border-radius:6px}@media(max-width:800px){body{padding:12px}section{padding:16px}.pair{grid-template-columns:1fr}article+article{border-top:1px solid #ddd;padding-top:20px}}</style></head>
  <body><h1>中文网文样章盲评</h1><p class="note">以下为人类评价，不是模型分数。A/B 身份已隐藏；先读共同设定，再独立评分。1＝明显有问题，2＝较弱，3＝基本可读，4＝表现良好，5＝非常出色。字数达标不等于好看。小样本结果不能证明所有题材均有提升。</p>
  <form id="review" data-review-id="${escapeHtml(result.reviewId)}"><label>评阅人代号（可选）<input name="reviewer" maxlength="80"></label>${body}<button type="submit">导出评价 JSON</button><p id="status" role="status">表单不会自动保存；离开前请导出。文件仅保存在本机，不发送网络请求。</p></form>
  <script>document.getElementById('review').addEventListener('submit',function(event){event.preventDefault();const form=event.currentTarget;const data=new FormData(form);const dimensions=['coherence','characters','pacing','continuity','engagement'];const report={schemaVersion:1,reviewId:form.dataset.reviewId,evaluationSource:'human',reviewer:data.get('reviewer')||'',evaluatedAt:new Date().toISOString(),cases:[...form.querySelectorAll('[data-case-id]')].map((section,index)=>({caseId:section.dataset.caseId,scores:Object.fromEntries(['A','B'].map(label=>[label,Object.fromEntries(dimensions.map(key=>[key,data.get(index+'-preference')==='invalid'?null:Number(data.get(index+'-'+label+'-'+key))]))])),preference:data.get(index+'-preference'),reason:data.get(index+'-reason')}))};const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='human-review-'+form.dataset.reviewId+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);document.getElementById('status').textContent='评价已导出。请确认下载文件后再关闭页面。';});</script></body></html>`;
}

export function writeBenchmarkArtifacts(directory, result) {
  fs.mkdirSync(directory, { recursive: false });
  fs.writeFileSync(path.join(directory, 'blind-review.html'), renderBlindReview(result), { flag: 'wx' });
  fs.writeFileSync(path.join(directory, 'private-mapping.json'), JSON.stringify(result.mapping, null, 2), { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(path.join(directory, 'private-run.json'), JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600 });
}
