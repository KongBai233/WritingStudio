import assert from 'node:assert/strict';
import { buildPrompt, buildReviewPrompt, extractStructuredReviewFromOutput, scoreText } from '../lib.mjs';

const prompt = buildPrompt({
  taskType: 'review',
  genre: 'novel',
  title: '第025章',
  brief: '给这一章做评审',
  sourceText: '这里是正文前文'
});

assert.doesNotMatch(prompt, /正文输出完后，再单独附上“自动评分”区块/, 'main generation prompt should no longer request embedded review blocks');
assert.match(prompt, /不要输出“自动评分”“总分”“分项评分”“修改建议”等评审区块/, 'main generation prompt should force clean正文输出');

const reviewPrompt = buildReviewPrompt({
  input: { genre: 'novel', title: '第025章', chapterNumber: '25', reviewMode: 'deep' },
  output: '正文第一段\n正文第二段'
});
assert.match(reviewPrompt, /评审档位：深度评审/, 'review prompt should label deep review mode');
assert.match(reviewPrompt, /现在不要改写正文，只做评审/, 'review prompt should be a dedicated second-pass review prompt');
assert.match(reviewPrompt, /自动评分\n\n总分：91\/100/, 'review prompt should prescribe the review block header format');
assert.match(reviewPrompt, /分项评分：[\s\S]*剧情推进：92\/100/, 'review prompt should prescribe detailed dimension format');

const quickReviewPrompt = buildReviewPrompt({
  input: { genre: 'novel', title: '第025章', chapterNumber: '25', reviewMode: 'quick' },
  output: '正文第一段\n正文第二段'
});
assert.match(quickReviewPrompt, /评审档位：快速评审/, 'review prompt should support quick review mode');
assert.match(quickReviewPrompt, /快速评审：只给总分和最多 3 条可执行建议，不要输出分项评分。/, 'quick review prompt should constrain the review shape');
assert.doesNotMatch(quickReviewPrompt, /分项评分：/, 'quick review prompt should not request dimension scoring');

const rawOutput = `正文第一段\n正文第二段\n\n自动评分\n\n总分：91/100\n\n分项评分：\n\n剧情推进：92/100\n主线推进明确，章末钩子有效。\n\n人物弧光：90/100\n人物动机更稳定。\n\n可执行修改建议：\n1. 下一章直接切冲突现场。\n2. 补一个反应镜头。`;

const structured = extractStructuredReviewFromOutput(rawOutput);
assert.equal(structured.output, '正文第一段\n正文第二段', 'structured extractor should strip review block from main output');
assert.equal(structured.review.total, 91, 'structured extractor should parse total score');
assert.equal(structured.review.mode, 'deep', 'structured extractor should mark deep review mode when dimensions exist');
assert.equal(structured.review.dimensions.length, 2, 'structured extractor should parse detailed dimensions');
assert.equal(structured.review.dimensions[0].label, '剧情推进');
assert.equal(structured.review.dimensions[0].score, 92);
assert.equal(structured.review.suggestions[0], '下一章直接切冲突现场。');

const quickRawOutput = `自动评分\n\n总分：84/100\n\n可执行修改建议：\n1. 开头更快进入冲突。\n2. 补一个人物反应。\n3. 章末钩子再狠一点。`;
const quickStructured = extractStructuredReviewFromOutput(quickRawOutput);
assert.equal(quickStructured.review.total, 84, 'structured extractor should parse quick review total score');
assert.equal(quickStructured.review.mode, 'quick', 'structured extractor should mark quick review mode when no dimensions exist');
assert.equal(quickStructured.review.dimensions.length, 0, 'quick review should not invent dimensions');
assert.equal(quickStructured.review.suggestions.length, 3, 'quick review should preserve suggestions');

const fallbackScore = scoreText(structured.output, 'novel');
assert.ok(fallbackScore.total >= 0 && fallbackScore.total <= 100, 'fallback score should still work on clean正文');
