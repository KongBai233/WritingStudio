import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectNovelRhythm } from '../novel-prose-quality.mjs';
import { buildTargetedNovelRevisionPrompt } from '../novel-quality-verification.mjs';

const long = '她沿着走廊寻找门牌，在远处传来的脚步声逼近之前，终于确认了那间一直无人应答的办公室。';

test('bare chapter labels do not turn passing narration into a rhythm failure', () => {
  const body = [long, '他朝抽屉看了一眼。', long, long, '周叔按着抽屉沿，没有把簿抽出来。', long, long, long].join('\n');
  for (const title of ['第1章', '第一章', '第００１章', '第 2 卷']) {
    const report = inspectNovelRhythm(`${title}\n\n${body}`);
    assert.equal(report.narrativeSentenceCount, 8, title);
    assert.equal(report.shortSentenceRatio, 25);
    assert.equal(report.microSentenceCount, 0);
    assert.equal(report.passes, true);
  }
});

test('a named opening chapter heading is excluded without moving prose evidence lines', () => {
  const body = Array(10).fill('他转身走向卧室。').join('\n');
  for (const title of ['第1章 值班室', '第一章　值班室', '第００１章 值班室']) {
    const report = inspectNovelRhythm(`\n${title}\n\n${body}`);
    assert.equal(report.narrativeSentenceCount, 10, title);
    assert.equal(report.microSentenceCount, 10, title);
    assert.equal(report.findings[0].line, 4);
    assert.ok(report.findings[0].examples.every(example => example.line >= 4));
  }
});

test('chapter-like prose and named labels inside the body remain measurable', () => {
  for (const sentence of ['第1章 他回来了。', '第1章 那扇门，已经打开', '第1章里写过的事，他还记得。']) {
    assert.ok(inspectNovelRhythm(sentence).narrativeSentenceCount > 0, sentence);
  }
  assert.equal(inspectNovelRhythm('他转身走向卧室。\n第1章 值班室').narrativeSentenceCount, 2);
});

test('sentences mentioning a chapter remain measurable and evidence retains its source line', () => {
  assert.equal(inspectNovelRhythm('第一章里写过的事，他还记得。\n“第1章”只是目录标题。').narrativeSentenceCount, 2);
  const report = inspectNovelRhythm('第1章\n\n' + Array(10).fill('他转身走向卧室。').join('\n'));
  assert.equal(report.findings[0].line, 3);
  assert.ok(report.findings[0].examples.every(example => example.line >= 3));
});

test('mixed-line dialogue and its closing quote do not inflate narrative counts', () => {
  const report = inspectNovelRhythm(Array(8).fill(`${long}他问：“谁？走吗？”`).join('\n\n'));
  assert.equal(report.narrativeSentenceCount, 8);
  assert.equal(report.shortSentenceCount, 0);
  assert.equal(report.passes, true);
});

test('narration between opening and closing speech remains visible', () => {
  const report = inspectNovelRhythm(Array(8).fill(`“走。”${long}“等等。”`).join('\n\n'));
  assert.equal(report.narrativeSentenceCount, 8);
  assert.equal(report.eligible, true);
});

test('short actions after dialogue remain measured while speech tags are excluded', () => {
  const report = inspectNovelRhythm(Array(8).fill('“不用。”她转身走向卧室。\n他问：“还来吗？”').join('\n\n'));
  assert.equal(report.narrativeSentenceCount, 8);
  assert.equal(report.shortSentenceCount, 8);
  assert.equal(report.passes, false);
});

test('tone-only speech introductions are excluded, while action and standalone narration remain', () => {
  const source = '他的语气平淡：“先核对登记。”\n周叔的口气很平静： “嗯”\n她盯着周叔，声音压得较低：“我想查编号。”\n他的语气平淡。';
  const report = inspectNovelRhythm(source);
  assert.equal(report.narrativeSentenceCount, 2);
  assert.equal(report.microSentenceCount, 1);
});

test('a brief action combined with a speech verb is not discarded as a speaker name', () => {
  const report = inspectNovelRhythm(Array(8).fill('“走。”父亲转身问：“还来吗？”').join('\n\n'));
  assert.equal(report.narrativeSentenceCount, 8);
  assert.equal(report.shortSentenceCount, 8);
});

test('ordinary quoted terms and unmatched quotes cannot hide narrative content', () => {
  const term = '她把“自由”二字写在信封背面，然后压在茶杯下面，等着明天亲自把这封信交到妹妹手中。';
  assert.equal(inspectNovelRhythm(Array(8).fill(term).join('\n\n')).shortSentenceCount, 0);
  const incomplete = '“门开了。风停了。她没动。灯灭了。雨落下。钟响了。车走了。夜深了。';
  const report = inspectNovelRhythm(incomplete);
  assert.equal(report.eligible, true);
  assert.equal(report.passes, false);
});

test('Chinese alternate quotes, ASCII quotes and mixed newlines have consistent counts', () => {
  for (const [open, close] of [['「', '」'], ['『', '』'], ['"', '"']]) {
    const report = inspectNovelRhythm(Array(8).fill(`${long}他问：${open}谁？${close}`).join('\r\n\r\n'));
    assert.equal(report.narrativeSentenceCount, 8);
    assert.equal(report.shortSentenceCount, 0);
  }
});

test('rhythm feedback cites bounded original narrative text at real source lines', () => {
  const source = '\n# 第一章\n\n“你好。”\n\n' + Array(10).fill('她转身走向卧室。').join('\n');
  const report = inspectNovelRhythm(source);
  const finding = report.findings[0];
  assert.ok(finding.examples.length > 0 && finding.examples.length <= 6);
  assert.equal(finding.line, 6);
  assert.equal(finding.excerpt, '她转身走向卧室。');
  for (const example of finding.examples) {
    assert.ok(source.split('\n')[example.line - 1].includes(example.excerpt));
    assert.doesNotMatch(example.excerpt, /你好/);
  }
});

test('targeted revision includes actual size and server length bounds', () => {
  const prompt = buildTargetedNovelRevisionPrompt({ revision: '她转身。', targetLength: 800, lengthStatus: { target: 800, characters: 476, minimum: 720, maximum: 960, needsContinuation: true } });
  assert.match(prompt, /476/);
  assert.match(prompt, /720/);
  assert.match(prompt, /960/);
  assert.match(prompt, /选择|后果/);
});
