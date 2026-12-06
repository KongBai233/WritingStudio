// Pure writing helpers: chapter length targets, continuation merging, review prompts, and article scoring.

export function novelTargetStatus(text = '', requestedTarget = 0) {
  const match = String(requestedTarget || '').match(/\d+/);
  const target = match ? Number.parseInt(match[0], 10) : 0;
  const characters = [...String(text || '').trim()].length;
  const minimum = target > 0 ? Math.ceil(target * 0.9) : 0;
  const maximum = target > 0 ? Math.floor(target * 1.2) : 0;
  const exceedsMaximum = target > 0 && characters > maximum;
  const needsContinuation = target > 0 && characters < minimum;
  return {
    target,
    minimum,
    maximum,
    characters,
    remaining: Math.max(0, target - characters),
    needsContinuation,
    exceedsMaximum,
    withinRange: target <= 0 || (!needsContinuation && !exceedsMaximum)
  };
}

export function mergeNovelContinuation(existing = '', continuation = '') {
  const base = String(existing || '').trimEnd();
  const addition = String(continuation || '').trim();
  if (!base) return addition;
  if (!addition) return base;
  const maxOverlap = Math.min(1200, base.length, addition.length);
  for (let length = maxOverlap; length > 0; length -= 1) {
    if (base.endsWith(addition.slice(0, length))) {
      return `${base}${addition.slice(length)}`;
    }
  }
  return `${base}\n\n${addition}`;
}

export function buildNovelContinuationPrompt({ input = {}, output = '', targetLength = 0 } = {}) {
  const status = novelTargetStatus(output, targetLength);
  const skillInstructions = String(input.skillInstructions || '').trim();
  const outputTail = [...String(output || '')].slice(-3000).join('');
  const skillBlock = skillInstructions ? `【继续遵循的技能规则】\n${skillInstructions}\n\n` : '';
  return `你正在续写一章尚未达到目标字数的中文小说。只续写缺少的正文，不要重写全文。

${skillBlock}标题：${input.title || '未指定'}
当前章节：${input.chapterNumber || '未指定'}
章节目标：${input.chapterGoal || '未指定'}
目标总字符数：${status.target}
当前字符数：${status.characters}
预计还需补充：约 ${status.remaining} 字符
新增正文与原稿合计不得超过：${status.maximum} 字符

严格要求：
1. 从“已有正文末尾”的最后一个动作或信息自然接续。
2. 不得重复已有正文，不得重新输出标题，不得总结前文。
3. 只输出新增正文，不要解释、点评、评分或标注“续写”。
4. 补写仅限当前章纲内尚未完成的动作与因果，不得越过指定章末、提前推进后章、增加物件或为了字数另开场景。若已到达章末且无合规的后续正文，直接返回空内容，留待原文返修扩充；禁止用重复或空泛描写凑字数。
5. 延续既有名称、世界规则、人物状态和叙述视角。
6. 如果你判断无法合规续写，不要输出任何字符（不要写“空”“无”“略”，也不要写“判定”“依据”“结论”“理由”等说明段落），直接结束本次回复；不得用报告体代替正文，不得写“已到达章末”“因此不输出任何新增正文”这类说明。

用户要求：
${input.brief || ''}

设定与当前章约束：
${input.sourceText || ''}

已有正文末尾：
${outputTail}`.trim();
}

export function buildReviewPrompt({ input = {}, output = '' } = {}) {
  const chapterNumber = input.chapterNumber || '未指定';
  const title = input.title || '未命名章节';
  const genre = input.genre || 'article';
  const rubric = input.rubric || '结构、逻辑、信息密度、表达、人味、平台适配、转化/传播潜力';
  const novelRubric = `剧情推进、人物弧光、冲突强度、叙事节奏、文风稳定、伏笔回收、商业网文可读性`;
  const reviewMode = input.reviewMode === 'quick' ? 'quick' : 'deep';
  const formatBlock = reviewMode === 'quick'
    ? `自动评分

总分：91/100

可执行修改建议：
1. 这里写建议
2. 这里写建议
3. 这里写建议`
    : `自动评分

总分：91/100

分项评分：

剧情推进：92/100
这里写该项的具体解释。

人物弧光：90/100
这里写该项的具体解释。

可执行修改建议：
1. 这里写建议
2. 这里写建议`;
  const modeInstruction = reviewMode === 'quick'
    ? '快速评审：只给总分和最多 3 条可执行建议，不要输出分项评分。'
    : '深度评审：给总分、分项评分和可执行建议。';
  return `你是严格的中文写作评审编辑。现在不要改写正文，只做评审，并严格按指定格式输出。

评审对象类型：${genre}
标题：${title}
当前章节：${chapterNumber}
评审档位：${reviewMode === 'quick' ? '快速评审' : '深度评审'}
评分标准：${genre.includes('novel') ? novelRubric : rubric}

要求：
1. 先通读正文，再给总分与建议。
2. ${modeInstruction}
3. 建议必须可执行、可修改，最多 3 条。
4. 除评分区块外，不要输出任何多余前言、解释、客套话。
5. 严格使用下面格式，字段名不要改：
${formatBlock}

待评审正文：
${output || ''}`.trim();
}

export function extractStructuredReviewFromOutput(text = '') {
  const source = String(text || '').trim();
  if (!source) return { output: '', review: null, rawOutput: '' };
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex(line => /^自动评分\s*$/.test(String(line).trim()));
  if (start < 0) return { output: source, review: null, rawOutput: source };
  const blockText = lines.slice(start).join('\n').trim();
  const totalMatch = blockText.match(/总分[:：]\s*(\d{1,3})\s*\/\s*100/);
  if (!totalMatch) return { output: source, review: null, rawOutput: source };
  const output = lines.slice(0, start).join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  const sectionMatch = blockText.match(/分项评分[:：]\s*([\s\S]*?)(?:可执行修改建议[:：]|$)/);
  const suggestionMatch = blockText.match(/可执行修改建议[:：]\s*([\s\S]*)$/);
  const normalizeReviewLine = (value = '') => String(value || '').replace(/^[-•\s]+/, '').trim();
  const dimensionLines = sectionMatch?.[1]
    ? sectionMatch[1].split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    : [];
  const dimensions = [];
  for (let i = 0; i < dimensionLines.length; i += 1) {
    const line = dimensionLines[i];
    const match = line.match(/^([^：:]+)[:：]\s*(\d{1,3})\s*\/\s*100\s*$/);
    if (!match) continue;
    const label = match[1].trim();
    const score = Number(match[2]);
    let comment = '';
    let j = i + 1;
    while (j < dimensionLines.length && !/^([^：:]+)[:：]\s*\d{1,3}\s*\/\s*100\s*$/.test(dimensionLines[j])) {
      comment = `${comment}${comment ? ' ' : ''}${normalizeReviewLine(dimensionLines[j])}`;
      j += 1;
    }
    i = j - 1;
    dimensions.push({ label, score, comment });
  }
  const suggestions = suggestionMatch?.[1]
    ? suggestionMatch[1]
        .split(/\r?\n/)
        .map(line => normalizeReviewLine(line).replace(/^\d+[.)、]\s*/, ''))
        .filter(Boolean)
    : [];
  return {
    output: output || source,
    rawOutput: source,
    review: {
      total: Number(totalMatch[1]),
      dimensions,
      suggestions,
      mode: dimensions.length ? 'deep' : 'quick',
      raw: blockText
    }
  };
}

export function scoreText(text = '', genre = 'article', targetLength = 0) {
  const normalized = String(text || '').trim();
  const len = [...normalized].length;
  const paragraphs = normalized.split(/\n\s*\n/).filter(p => p.trim().length > 0);
  const sentences = normalized.split(/[。！？!?\.]+/).filter(s => s.trim().length > 0);
  const uniqueChars = new Set([...normalized.replace(/\s/g, '')]).size;
  const hasHook = /^(你|我|如果|为什么|今天|很多人|先说结论|问题是|Imagine|What|When|If)/.test(normalized.slice(0, 80));
  const hasExamples = /(例如|比如|案例|故事|数据显示|研究|我见过|一次|角色|场景|冲突)/.test(normalized);
  const hasConclusion = /(最后|总结|所以|因此|行动|下一步|结尾|尾声|这就是)/.test(normalized.slice(-300));
  const aiSmell = (normalized.match(/首先|其次|最后|综上所述|值得注意的是|在当今|随着.*发展/g) || []).length;

  const requestedLength = Number.parseInt(String(targetLength || '').match(/\d+/)?.[0] || '0', 10);
  const lengthTarget = requestedLength > 0 ? requestedLength : (genre.includes('novel') ? 1800 : 1200);
  const lengthScore = clamp(Math.round(Math.min(len / lengthTarget, 1) * 82 + (len > 80 ? 8 : 0) - (len > lengthTarget * 3 ? 8 : 0)));
  const structure = clamp(Math.round((paragraphs.length >= 4 ? 78 : paragraphs.length * 18) + (hasHook ? 8 : 0) + (hasConclusion ? 8 : 0)));
  const substance = clamp(Math.round(Math.min(uniqueChars / Math.max(len, 1) * 280, 72) + (hasExamples ? 18 : 0) + (sentences.length > 12 ? 8 : 0)));
  const expression = clamp(Math.round(82 - aiSmell * 6 + (sentences.length ? Math.min(10, 120 / Math.max(8, len / sentences.length)) : 0)));
  const platformFit = clamp(Math.round((hasHook ? 20 : 8) + (paragraphs.length ? 28 : 0) + (hasExamples ? 22 : 0) + (hasConclusion ? 18 : 0)));
  const total = clamp(Math.round(lengthScore * 0.15 + structure * 0.22 + substance * 0.25 + expression * 0.2 + platformFit * 0.18));

  const suggestions = [];
  if (!hasHook) suggestions.push('开头可以增加更强的钩子：冲突、反常识问题、具体场景或先说结论。');
  if (!hasExamples) suggestions.push('补充具体案例、数据、对话或场景，提升可信度和画面感。');
  if (!hasConclusion) suggestions.push('结尾增加总结、行动建议或情绪回响，避免突然收束。');
  if (aiSmell > 2) suggestions.push('减少“首先/其次/综上所述”等模板词，改成更自然的段落推进。');
  if (paragraphs.length < 4) suggestions.push('增加分段和小标题，让阅读节奏更清晰。');
  if (suggestions.length === 0) suggestions.push('整体完成度较好，可继续打磨标题、金句和传播点。');

  return {
    total,
    dimensions: { length: lengthScore, structure, substance, expression, platformFit },
    stats: { characters: len, paragraphs: paragraphs.length, sentences: sentences.length, aiSmellMarkers: aiSmell },
    suggestions
  };
}

export function clamp(n) { return Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0)); }

