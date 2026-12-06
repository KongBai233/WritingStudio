import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { scanDocument: scanAiPatterns } = require('./.hermes/skills/story-deslop/scripts/check-ai-patterns.js');
const { scanDocument: scanDegeneration } = require('./.hermes/skills/story-deslop/scripts/check-degeneration.js');

const HIGH_RISK_TERMS = Object.freeze([
  '仿佛', '犹如', '宛若', '如同', '一丝', '一抹', '些许', '几分', '隐约',
  '深吸一口气', '缓缓', '不禁', '微微', '轻轻', '淡淡', '眼中闪过',
  '嘴角勾起', '眉头微皱', '眉眼低垂', '瞳孔微缩', '心中一动',
  '心头一震', '心下了然', '心中暗道', '心底泛起', '不由得',
  '不容置疑', '不容置喙', '不易察觉', '显而易见', '毫无疑问',
  '不可否认', '不由自主', '情不自禁', '自然而然'
]);

const RHYTHM_PROFILES = Object.freeze({
  connected: Object.freeze({ shortSentenceRatio: 25, microSentenceRatio: 8, maxConsecutiveShortParagraphs: 2 }),
  balanced: Object.freeze({ shortSentenceRatio: 35, microSentenceRatio: 12, maxConsecutiveShortParagraphs: 3 }),
  punchy: Object.freeze({ shortSentenceRatio: 50, microSentenceRatio: 20, maxConsecutiveShortParagraphs: 5 })
});
const MIN_RHYTHM_SENTENCES = 8;
const COMPACT_SENTENCE_LIMIT = 18;
const TONE_ATTRIBUTION = /^[\p{Script=Han}]{1,4}的(?:语气|声音|口气)(?:很|仍|依旧)?(?:平淡|平静|低沉|轻缓|冷淡|急促|发颤)[：:]$/u;

function visibleCharacterCount(text = '') {
  return [...String(text || '').replace(/\s/gu, '')].length;
}

export function normalizeNovelRhythmProfile(value = '') {
  const profile = String(value || '').trim().toLowerCase();
  return Object.hasOwn(RHYTHM_PROFILES, profile) ? profile : 'connected';
}

export function buildNovelRhythmInstructions(value = 'connected') {
  const profile = normalizeNovelRhythmProfile(value);
  const limits = RHYTHM_PROFILES[profile];
  const shortSentenceRule = profile === 'connected'
    ? `重点检查不超过${COMPACT_SENTENCE_LIMIT}字的叙述句，以及写在不超过29字的独立短段里的叙述句；两类合计不超过${limits.shortSentenceRatio}%。段内能承接前后的19至29字完整叙述句可以自然保留。`
    : `不超过${COMPACT_SENTENCE_LIMIT}字的叙述句占比不超过${limits.shortSentenceRatio}%。`;
  return `# 叙述节奏要求（${profile}）
把动作、感知、因果组织成连贯的叙述段落：同一行动中的观察、判断、选择和后果应自然承接，不拆成逐帧播报。
${profile === 'connected' ? '以舒展、完整的叙述句为主，不把几个字、十几个字或二十几个字的句子反复独立成段。' : '允许节奏变化，但短句不能成为整章唯一的叙述方式。'}
${shortSentenceRule} 不超过8字的微短句占比不超过${limits.microSentenceRatio}%，连续短段不超过${limits.maxConsecutiveShortParagraphs}段。
对白保持人物自然说话的长度；普通叙述不能伪装成对白、诗句或系统提示逃避要求。全章最多一处连续两短段用于瞬间冲击，不能每个场景都重复。
“锋利”“电影感”“危险处可用碎句”都不能覆盖上述要求。不要机械合并标点、堆逗号或添加无关细节凑长句；应重写句间逻辑与信息主次。
# 连贯写法示范（教学示例，不是本书事实，不要搬入正文）
碎片写法：“他把纸推过去。她没有接。两个人都没有动。”
连贯写法：“他把纸推到她面前，她没有伸手去接，于是那两张纸就停在两人之间，谁都没有再动。”
示范只说明一件事：后一句要承接前一句的原因，把观察、判断、动作和结果放进同一条叙述链，而不是把几个短句并排摆开。
连续两三句都在交代状态却没有推进时，把它们合成一条有因果的完整叙述；不要靠加逗号、加形容词或加无关细节凑长度。`;
}

function narrativeSentences(line = '', lineNumber = 1) {
  // Mask balanced utterances at equal UTF-16 length so evidence still points into the original.
  // Inline terms such as 所谓“自由” remain narration; unmatched quotes remain visible.
  const dialogueStarts = new Set();
  const masked = line.replace(/“[^“”]*”|「[^「」]*」|『[^『』]*』|"(?:[^"\\]|\\.)*"/gu, (quote, offset) => {
    const before = line.slice(0, offset);
    const after = line.slice(offset + quote.length);
    const utterance = /[。！？!?…]/u.test(quote)
      || /(?:说|问|答|道|喊|叫|嘀咕|回答|提醒|解释)[：，,\s]*$/u.test(before)
      || TONE_ATTRIBUTION.test(before.split(/[。！？!?]/u).at(-1).trim())
      || (!before.trim() && /^[。！？!?\s]*$/u.test(after));
    if (!utterance) return quote;
    dialogueStarts.add(offset);
    return quote.replace(/[^\r\n]/g, ' ');
  });
  const sentences = [];
  for (const match of masked.matchAll(/[^。！？!?\r\n]+[。！？!?]?/gu)) {
    const value = match[0].trim();
    if (!/[\p{L}\p{N}]/u.test(value)) continue;
    // A small attribution alone is not an independent narrative beat. Keep actions and clauses.
    const hasAction = /转身|回头|抬头|低头|点头|摇头|挥手|伸手|起身|放下|拿起|走近|推门|关门/u.test(value);
    if (dialogueStarts.size && !hasAction && /^[\p{Script=Han}]{1,4}(?:(?:低声|轻声|小声|大声|沉声|冷冷|急忙|平静地|接着|继续|只|又|才))?(?:说|问|答|道|喊|叫|回答|问道|说道)[：，,。！？!?\s]*$/u.test(value)) continue;
    const start = match.index + match[0].length - match[0].trimStart().length;
    if (TONE_ATTRIBUTION.test(value)) {
      const end = start + value.length;
      const tail = line.slice(end);
      if (dialogueStarts.has(end + tail.length - tail.trimStart().length)) continue;
    }
    sentences.push({ value, characters: visibleCharacterCount(value), line: lineNumber,
      excerpt: line.slice(start, start + value.length) });
  }
  return { sentences, hasDialogue: dialogueStarts.size > 0 };
}

function isSystemLine(line = '') {
  return /^(?:【[^】]+】|\[[^\]]+\]|(?:系统|提示|任务|状态)[:：])/u.test(String(line || '').trim());
}

function isVerseMarker(line = '') {
  return /^(?:#{1,6}\s*)?(?:【|\[)?(?:诗|诗歌|诗词|歌谣|歌诀|童谣|祭词|祷词|verse|poem)(?:】|\])?[:：]?$/iu
    .test(String(line || '').trim());
}

function ratio(count, total) {
  return total ? Math.round((count * 10000) / total) / 100 : 0;
}

function longestShortParagraphRun(paragraphs) {
  let count = 0;
  let longest = { start: 0, count: 0 };
  paragraphs.forEach((paragraph, index) => {
    count = paragraph.short ? count + 1 : 0;
    if (count > longest.count) longest = { start: index + 1 - count, count };
  });
  return longest;
}

export function inspectNovelRhythm(text = '', options = {}) {
  const profile = normalizeNovelRhythmProfile(options.profile);
  const thresholds = RHYTHM_PROFILES[profile];
  const shortLimit = profile === 'connected' ? 29 : COMPACT_SENTENCE_LIMIT;
  const paragraphs = [];
  let excludedLineCount = 0;
  let sentences = [], hasLines = false, hasDialogue = false, markedVerse = false;
  const finishParagraph = () => {
    if (hasLines) {
      const narrativeCharacters = sentences.reduce((sum, sentence) => sum + sentence.characters, 0);
      // Dialogue-bearing paragraphs carry their weight in spoken utterances; a brief speaker action
      // inside a dialogue line is still measured as a narrative sentence, but must not turn the
      // entire dialogue paragraph into a short narrative paragraph or fabricate consecutive short runs.
      paragraphs.push({
        sentences,
        narrativeCharacters,
        hasDialogue,
        short: !hasDialogue && sentences.length > 0 && narrativeCharacters <= shortLimit
      });
    }
    sentences = []; hasLines = false; hasDialogue = false; markedVerse = false;
  };
  const lines = String(text || '').split(/\r?\n/gu);
  const firstContentLine = lines.findIndex(line => line.trim());
  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) { finishParagraph(); return; }
    hasLines = true;
    const narrative = narrativeSentences(line, index + 1);
    if (narrative.hasDialogue) hasDialogue = true;
    const isNamedOpeningHeading = index === firstContentLine
      && /^第\s*[0-9０-９零〇一二三四五六七八九十百千万两]+\s*[章节卷]\s+[^。！？!?，,；;：:“”「」"]{1,40}$/u.test(line);
    const isHeading = isNamedOpeningHeading || /^#{1,6}\s|^第\s*[0-9０-９零〇一二三四五六七八九十百千万两]+\s*[章节卷]$/u.test(line);
    const specialLine = isHeading || narrative.hasDialogue || isSystemLine(line);
    if (isVerseMarker(line)) {
      markedVerse = true;
      excludedLineCount++;
    } else if (markedVerse && !specialLine && visibleCharacterCount(line) <= 18) {
      excludedLineCount++;
    } else {
      markedVerse = false;
      if (isHeading || isSystemLine(line) || !narrative.sentences.length) excludedLineCount++;
      else sentences.push(...narrative.sentences);
    }
  });
  finishParagraph();

  const purposefulParagraphs = new Set();
  for (let index = 1; index < paragraphs.length - 2; index += 1) {
    if (!paragraphs[index - 1].short
      && paragraphs[index].short
      && paragraphs[index + 1].short
      && !paragraphs[index + 2].short) {
      purposefulParagraphs.add(index);
      purposefulParagraphs.add(index + 1);
      break;
    }
  }

  const allSentences = paragraphs.flatMap(paragraph => paragraph.sentences);
  const measuredParagraphs = paragraphs.filter((_, index) => !purposefulParagraphs.has(index));
  const measuredSentences = measuredParagraphs.flatMap(paragraph => paragraph.sentences);
  const shortSentences = measuredSentences.filter(sentence => sentence.characters <= shortLimit);
  const fragmentedSentences = measuredParagraphs.flatMap(paragraph => paragraph.sentences.filter(
    sentence => paragraph.short || sentence.characters <= COMPACT_SENTENCE_LIMIT
  ));
  const microSentences = measuredSentences.filter(sentence => sentence.characters <= 8);
  const shortSentenceCount = shortSentences.length;
  const microSentenceCount = microSentences.length;
  const shortSentenceRatio = ratio(shortSentenceCount, measuredSentences.length);
  const fragmentedSentenceRatio = ratio(fragmentedSentences.length, measuredSentences.length);
  const microSentenceRatio = ratio(microSentenceCount, measuredSentences.length);
  const longestRun = longestShortParagraphRun(paragraphs);
  const maxConsecutiveShortParagraphs = longestRun.count;
  const eligible = allSentences.length >= MIN_RHYTHM_SENTENCES;
  const violations = [];
  const evidence = new Set();
  if (eligible && microSentenceRatio > thresholds.microSentenceRatio) {
    violations.push(`微短句占比 ${microSentenceRatio}% > ${thresholds.microSentenceRatio}%`);
    microSentences.forEach(sentence => evidence.add(sentence));
  }
  if (eligible && maxConsecutiveShortParagraphs > thresholds.maxConsecutiveShortParagraphs) {
    violations.push(`连续短段 ${maxConsecutiveShortParagraphs} > ${thresholds.maxConsecutiveShortParagraphs}`);
    paragraphs.slice(longestRun.start, longestRun.start + longestRun.count)
      .forEach(paragraph => evidence.add(paragraph.sentences[0]));
  }
  if (eligible && fragmentedSentenceRatio > thresholds.shortSentenceRatio) {
    const label = profile === 'connected' ? '计入拦截的短叙述句占比' : '短叙述句占比';
    violations.push(`${label} ${fragmentedSentenceRatio}% > ${thresholds.shortSentenceRatio}%`);
    fragmentedSentences.forEach(sentence => evidence.add(sentence));
  }
  const passes = !violations.length;
  const examples = [...evidence].slice(0, 6)
    .map(sentence => ({ line: sentence.line, characters: sentence.characters, excerpt: sentence.excerpt.slice(0, 200) }));
  return {
    measurementVersion: 5,
    profile,
    eligible,
    passes,
    thresholds,
    narrativeSentenceCount: allSentences.length,
    measuredSentenceCount: measuredSentences.length,
    excludedLineCount,
    purposefulShortSentenceCount: [...purposefulParagraphs].reduce((sum, index) => sum + paragraphs[index].sentences.length, 0),
    shortSentenceCount,
    shortSentenceRatio,
    fragmentedSentenceRatio,
    microSentenceCount,
    microSentenceRatio,
    maxConsecutiveShortParagraphs,
    findings: passes ? [] : [{
      line: examples[0]?.line || 1,
      column: 1,
      type: 'rhythm-fragmentation',
      severity: 'blocking',
      message: `叙述节奏不符合 ${profile} 档位：${violations.join('；')}`,
      excerpt: examples[0]?.excerpt || '',
      examples,
      source: 'rhythm'
    }]
  };
}

function countHighRiskTerms(text = '') {
  const source = String(text || '');
  const termCounts = [];
  let total = 0;
  for (const term of HIGH_RISK_TERMS) {
    const count = source.split(term).length - 1;
    if (!count) continue;
    total += count;
    termCounts.push({ term, count });
  }
  termCounts.sort((a, b) => b.count - a.count || a.term.localeCompare(b.term, 'zh-CN'));
  return { total, termCounts };
}

function explicitIntroductions(text = '') {
  const source = String(text || '');
  const names = new Set();
  const patterns = [
    /(?:名叫|名为|我叫|自称|唤作)[“”「」『』'"\s]*([\p{Script=Han}]{2,6})/gu,
    /在下[“”「」『』'"\s]*(?:名叫|名为|姓|叫)?[“”「」『』'"\s]*([\p{Script=Han}]{2,4})(?=[，。！？、\s“”「」『』'"，])/gu
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const name = String(match[1] || '').trim();
      if (name) names.add(name);
    }
  }
  return [...names];
}

function unapprovedIntroductionFindings(text = '', allowedText = '') {
  const canon = String(allowedText || '');
  return explicitIntroductions(text)
    .filter(name => !canon.includes(name))
    .map(name => ({
      line: 1,
      column: 1,
      type: 'unapproved-introduction',
      severity: 'blocking',
      message: `章纲外专名“${name}”未出现在当前项目设定或前置产物中，禁止擅自引入。`,
      excerpt: name,
      name
    }));
}

export function inspectNovelProse(text = '', options = {}) {
  const source = String(text || '');
  const characters = visibleCharacterCount(source);
  const aiFindings = scanAiPatterns(source).map(finding => ({ ...finding, source: 'ai-pattern' }));
  const degenerationFindings = scanDegeneration(source).map(finding => ({ ...finding, source: 'degeneration' }));
  const introductionFindings = unapprovedIntroductionFindings(source, options.allowedText || '');
  const rhythm = inspectNovelRhythm(source, { profile: options.rhythmProfile });
  const findings = [...aiFindings, ...degenerationFindings, ...introductionFindings, ...rhythm.findings];
  const blockingFindings = findings.filter(finding => finding.severity === 'blocking');
  const advisoryFindings = findings.filter(finding => finding.severity !== 'blocking');
  const highRisk = countHighRiskTerms(source);
  const highRiskHitsPer1000 = characters
    ? Math.round((highRisk.total * 100000) / characters) / 100
    : 0;
  return {
    characters,
    highRiskHits: highRisk.total,
    highRiskHitsPer1000,
    highRiskTerms: highRisk.termCounts,
    findings,
    blockingFindings,
    advisoryFindings,
    blockingCount: blockingFindings.length,
    advisoryCount: advisoryFindings.length,
    unknownIntroductions: introductionFindings.map(finding => finding.name),
    rhythm,
    passesHardGate: blockingFindings.length === 0,
    meetsStyleTarget: highRiskHitsPer1000 <= 3
  };
}

function formatFinding(finding = {}) {
  const position = finding.line ? `第${finding.line}行` : '位置未知';
  return `- ${position} [${finding.type}] ${finding.message}${finding.excerpt ? ` 原文：${finding.excerpt}` : ''}`;
}

export function buildNovelQualityRepairPrompt({
  text = '',
  report = {},
  pipeline = {},
  styleContext = null,
  skillInstructions = '',
  stage = 'revision',
  lengthStatus = null
} = {}) {
  const findings = (report.blockingFindings || []).slice(0, 20).map(formatFinding).join('\n') || '- 无硬阻断项';
  const terms = (report.highRiskTerms || []).slice(0, 12)
    .map(item => `${item.term}:${item.count}`)
    .join('、') || '无';
  const forbiddenTerms = (report.highRiskTerms || [])
    .map(item => String(item?.term || '').trim())
    .filter(Boolean)
    .join('、') || '无';
  const targetCharacters = Number.parseInt(
    lengthStatus?.target || pipeline.targetLength || pipeline.inputSnapshot?.targetLength,
    10
  );
  const minimumCharacters = Number(lengthStatus?.minimum || 0) || (Number.isFinite(targetCharacters) && targetCharacters > 0
    ? Math.ceil(targetCharacters * 0.9)
    : 0);
  const maximumCharacters = Number(lengthStatus?.maximum || 0) || (Number.isFinite(targetCharacters) && targetCharacters > 0
    ? Math.floor(targetCharacters * 1.2)
    : 0);
  const currentCharacters = Number(lengthStatus?.characters || 0) || Number(report.characters || 0) || [...String(text || '').trim()].length;
  const lengthRule = minimumCharacters && maximumCharacters
    ? `最终正文必须落在 ${minimumCharacters}—${maximumCharacters} 个字符之间，目标 ${targetCharacters} 个字符。`
      + (currentCharacters > maximumCharacters
        ? `当前正文 ${currentCharacters} 字符，超出上限 ${currentCharacters - maximumCharacters} 字符：先删重复解释与复述，再删无功能调度与过场，最后删冗余铺陈；不要靠合并句子、堆逗号或加景物凑长度。`
        : currentCharacters && currentCharacters < minimumCharacters
          ? `当前正文 ${currentCharacters} 字符，低于下限 ${minimumCharacters - currentCharacters} 字符：在既有场景补足缺少的判断依据、选择代价或可见后果，不新增事件、物件或人物。`
          : '当前篇幅已在区间内，改动后仍须落在区间内。')
      + '不得靠删减段落降低命中密度。'
    : '保持原文有效内容和篇幅，不得靠删减段落降低命中密度。';
  const styleBlock = styleContext?.promptBlock || '未提供项目专属文风文件；采用自然中文小说叙述。';
  const skillBlock = String(skillInstructions || '').trim();
  return `你正在对一章中文小说做定向质量返修。你只有纯文本生成能力，不能调用工具、读写文件或声称已执行命令。
${lengthRule}
直接输出改好的完整正文，不要先写分析、字数核对或修复策略，也不要在正文前后附说明。

# 返修范围
阶段：${stage === 'draft' ? '初稿事实修复' : '终稿去 AI 味复扫'}
作品：${pipeline.title || pipeline.inputSnapshot?.title || '未命名小说'}
章节：${pipeline.chapterNumber || pipeline.inputSnapshot?.chapterNumber || '1'}
目标总字符数：${pipeline.targetLength || pipeline.inputSnapshot?.targetLength || ''}

# 必须修复的确定性证据
${findings}
高风险模板词：${terms}
本轮禁用词（全文 0 次）：${forbiddenTerms}
当前高风险命中：${Number(report.highRiskHitsPer1000 || 0).toFixed(2)}/千字；目标不高于 3/千字。

# 项目文风
${styleBlock}

${skillBlock ? `# 当前阶段 API-safe 技能规则\n${skillBlock}\n` : ''}
# 硬约束
1. 输出完整章节正文，不输出检测报告、修改说明、Markdown 代码块或评分。
2. 逐项修复上述证据；不得保留“不是A而是B”、破折号、模型复读、截断或工程词泄漏。
3. 不新增章纲之外的人名、势力、地点、道具、关系和事件；保留原章节核心事实与章末功能。
4. 用角色特有的动作、注意力和说话方式替代抽象情绪；不要机械替换成另一批套话。
5. 长度必须落在上面写明的区间内，删掉的内容要用同样有功能的判断依据、选择代价或可见后果补回来。
6. 上述本轮禁用词在最终正文中必须为 0 次；不得换成同类模板词，已经有效的段落不要重写。

# 待返修正文
${String(text || '').trim()}`.trim();
}
