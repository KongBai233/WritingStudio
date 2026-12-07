const PLAN_FIELDS = ['goal', 'motivation', 'conflict', 'choice', 'outcome'];
const RESULT_STATES = new Set(['fulfilled', 'partial', 'missing']);

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function boundedText(value, limit, required = true) {
  return typeof value === 'string' && (!required || value.trim().length > 0) && [...value.trim()].length <= limit;
}

function chapterNumber(chapter) {
  if (typeof chapter === 'number') return Number.isInteger(chapter) && chapter > 0 ? chapter : null;
  const match = String(chapter || '').trim().match(/^(?:第\s*)?(\d+)(?:\s*章)?$/u);
  const value = match ? Number(match[1]) : 0;
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function buildNovelSceneOutlineContract(chapter = 1) {
  const expectedChapter = chapterNumber(chapter) || 1;
  return [
    '# 场景章纲输出契约',
    `仅输出一个合法 JSON 对象，chapter 必须为数字 ${expectedChapter}，不要附带说明。`,
    `格式：{"chapter":${expectedChapter},"summary":"本章整体发展","scenes":[{"title":"场景名","goal":"当下目标","motivation":"为什么要达成目标","conflict":"阻力或两难","choice":"人物作出的选择","outcome":"此后发生的实际变化"}]}`,
    'summary 必须非空且不超过 1000 字；scenes 按叙事顺序包含 1–12 场。',
    '每场 goal、motivation、conflict、choice、outcome 都必须为非空字符串，分别不超过 500 字；title 可省略，若填写不超过 120 字。场景编号由系统按顺序生成。',
    '目标、阻力、选择与结果应形成可写入正文的因果联系，说明该场景改变了什么，为后续逐场验收提供依据。',
    '安静场景也可以有效：结果可以是关系、认知、信任或决定的变化；不强迫每场打斗、反转或高潮，不把单纯增加字数当作推进。',
    '只规划当前章，遵循人物当时的知情范围及章纲约束，不提前兑现后续情节。'
  ].join('\n');
}

function locateSceneEvidence(prose = '', evidence = '') {
  if (typeof prose !== 'string' || typeof evidence !== 'string') return '';
  const quote = evidence.trim();
  if (!quote || !/[\p{L}\p{N}]/u.test(quote)) return '';
  if (prose.includes(quote)) return quote;
  // Recover the exact contiguous source span when the model reflowed line breaks
  // or spacing between adjacent lines (e.g. quoting dialogue + next line without
  // the blank line). Punctuation and every non-whitespace character remain strict,
  // so paraphrases or spliced non-adjacent paragraphs are still rejected.
  const compactQuote = quote.replace(/\s+/gu, '');
  if (!compactQuote) return '';
  let compactSource = '';
  const indexMap = [];
  for (let i = 0; i < prose.length; i += 1) {
    const ch = prose[i];
    if (!/\s/u.test(ch)) {
      compactSource += ch;
      indexMap.push(i);
    }
  }
  const matchAt = compactSource.indexOf(compactQuote);
  if (matchAt < 0) return '';
  return prose.slice(indexMap[matchAt], indexMap[matchAt + compactQuote.length - 1] + 1);
}

export function parseNovelScenePlan(outlineText = '', chapter = 1) {
  const invalid = problems => ({ valid: false, problems, scenes: [], summary: '' });
  if (typeof outlineText !== 'string') return invalid(['场景章纲必须是单个合法 JSON 对象']);
  let candidate = outlineText.trim().replace(/^\uFEFF/u, '');
  if (candidate.startsWith('<think>')) {
    const reasoning = candidate.match(/^<think>[\s\S]*?<\/think>\s*([\s\S]+)$/iu);
    if (!reasoning) return invalid(['场景章纲必须是单个合法 JSON 对象']);
    candidate = reasoning[1].trim();
  }
  const fence = candidate.match(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/iu);
  if (fence) candidate = fence[1].trim();
  let parsed;
  try { parsed = JSON.parse(candidate); } catch { return invalid(['场景章纲必须是单个合法 JSON 对象']); }
  if (!isObject(parsed)) return invalid(['场景章纲必须是单个合法 JSON 对象']);

  const problems = [];
  const expectedChapter = chapterNumber(chapter);
  if (!expectedChapter || !Number.isInteger(parsed.chapter) || parsed.chapter !== expectedChapter) problems.push(`场景章纲 chapter 必须为数字 ${expectedChapter || '正整数'}`);
  if (!boundedText(parsed.summary, 1000)) problems.push('场景章纲 summary 必须为非空字符串且不超过 1000 字');
  if (!Array.isArray(parsed.scenes) || parsed.scenes.length < 1 || parsed.scenes.length > 12) problems.push('场景章纲 scenes 必须包含 1–12 场');
  if (problems.length) return invalid(problems);

  const scenes = [];
  for (const [index, scene] of parsed.scenes.entries()) {
    const id = `S${String(index + 1).padStart(3, '0')}`;
    if (!isObject(scene)) { problems.push(`${id} 必须为场景对象`); continue; }
    for (const field of PLAN_FIELDS) {
      if (!boundedText(scene[field], 500)) problems.push(`${id} ${field} 必须为非空字符串且不超过 500 字`);
    }
    if (scene.title !== undefined && !boundedText(scene.title, 120, false)) problems.push(`${id} title 必须为字符串且不超过 120 字`);
    scenes.push({ id, title: typeof scene.title === 'string' ? scene.title.trim() : '', ...Object.fromEntries(PLAN_FIELDS.map(field => [field, typeof scene[field] === 'string' ? scene[field].trim() : ''])) });
  }
  return problems.length ? invalid(problems) : { valid: true, problems: [], scenes, summary: parsed.summary.trim() };
}

export function validateNovelSceneResults(rawResults, scenes, prose = '') {
  const invalid = problems => ({ valid: false, problems, results: [] });
  if (!Array.isArray(scenes) || !scenes.length || scenes.length > 12 || scenes.some(scene => !isObject(scene) || typeof scene.id !== 'string' || !scene.id) || new Set(scenes.map(scene => scene.id)).size !== scenes.length) return invalid(['验收缺少有效的场景计划']);
  if (!Array.isArray(rawResults)) return invalid(['场景验收结果必须为数组']);
  if (rawResults.length !== scenes.length) return invalid(['场景验收必须完整覆盖每个场景且恰好一次']);
  const sceneIds = new Set(scenes.map(scene => scene.id));
  const resultsById = new Map();
  const problems = [];
  for (const entry of rawResults) {
    if (!isObject(entry) || !sceneIds.has(entry.id)) { problems.push('场景验收包含未知场景编号'); continue; }
    if (resultsById.has(entry.id)) { problems.push(`${entry.id} 场景验收重复`); continue; }
    if (!RESULT_STATES.has(entry.status)) problems.push(`${entry.id} status 必须为 fulfilled、partial 或 missing`);
    const locatedEvidence = typeof entry.evidence === 'string' && entry.evidence.trim()
      ? locateSceneEvidence(prose, entry.evidence)
      : '';
    if (!boundedText(entry.evidence, 2000, entry.status !== 'missing')) problems.push(`${entry.id} evidence 必须为字符串，非缺失场景须有证据，且不超过 2000 字`);
    else if (entry.evidence.trim() && !locatedEvidence) {
      const snippet = entry.evidence.trim().slice(0, 36) + (entry.evidence.trim().length > 36 ? '…' : '');
      problems.push(`${entry.id} evidence（「${snippet}」）必须逐字出现在正文中，请从返修稿中直接复制同一段内的连续原句，不要改写或拼段`);
    }
    if (!boundedText(entry.change, 1000, entry.status === 'fulfilled')) problems.push(`${entry.id} change 必须为字符串，已落实场景须说明实际变化，且不超过 1000 字`);
    if (!boundedText(entry.remainingProblem, 1000, entry.status !== 'fulfilled')) problems.push(`${entry.id} remainingProblem 必须为字符串，未完全落实场景须说明缺失内容，且不超过 1000 字`);
    resultsById.set(entry.id, {
      id: entry.id, status: entry.status,
      evidence: locatedEvidence || (typeof entry.evidence === 'string' ? entry.evidence.trim() : ''),
      change: typeof entry.change === 'string' ? entry.change.trim() : '',
      remainingProblem: typeof entry.remainingProblem === 'string' ? entry.remainingProblem.trim() : ''
    });
  }
  if (scenes.some(scene => !resultsById.has(scene.id))) problems.push('场景验收遗漏了计划中的场景');
  return problems.length ? invalid(problems) : { valid: true, problems: [], results: scenes.map(scene => resultsById.get(scene.id)) };
}
