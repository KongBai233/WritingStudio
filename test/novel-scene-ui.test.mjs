import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const source = app.slice(app.indexOf('const novelPublicationStatusLabels ='), app.indexOf('async function reverifyCurrentNovelQuality'));
const render = new Function('$', 'escapeHtml', 'assessment', `${source};renderNovelPublicationAssessment(assessment);`);
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const complete = { id: 'S001', status: 'fulfilled', evidence: '她答应走到渡口。', change: '两人达成暂时同行的约定。', remainingProblem: '' };

function sceneSection(sceneAssessment) {
  const box = { classList: { remove() {} }, innerHTML: '' };
  render(id => id === 'scoreBox' ? box : null, escape, { status: 'needs_work', sceneAssessment });
  const section = box.innerHTML.match(/<section\b[^>]*>\s*<div class="scoreSectionHead"><h3>场景验收<\/h3>[\s\S]*?<\/section>/u);
  assert.ok(section, 'quality card must contain a scene acceptance section');
  return section[0];
}

test('scene card leaves legacy assessments explicitly unrecorded', () => {
  const html = sceneSection(undefined);
  assert.match(html, /未记录/);
  assert.doesNotMatch(html, /全部落实|已完成/);
});

test('scene card shows located evidence, actual change, and fulfillment status', () => {
  const html = sceneSection({ valid: true, problems: [], results: [complete] });
  for (const text of ['已完成', '全部落实', 'S001', '已落实', complete.evidence, complete.change, '正文证据', '实际变化', '剩余问题']) assert.ok(html.includes(text), text);
});

test('scene card distinguishes partial and missing scenes from completed fulfillment', () => {
  const html = sceneSection({ valid: true, problems: [], results: [
    { ...complete, status: 'partial', remainingProblem: '仍缺少人物选择的代价。' },
    { id: 'S002', status: 'missing', evidence: '', change: '', remainingProblem: '未出现渡口交涉。' }
  ] });
  for (const text of ['部分落实', '未落实', '仍有场景待完善', '仍缺少人物选择的代价。', '未出现渡口交涉。']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /全部落实/);
});

test('scene card never treats invalid or empty result sets as completed', () => {
  for (const sceneAssessment of [{ valid: false, problems: ['证据不存在'], results: [] }, { valid: true, problems: [], results: [] }, { valid: true, problems: [] }]) {
    const html = sceneSection(sceneAssessment);
    assert.match(html, /未完成/);
    assert.doesNotMatch(html, /全部落实|已完成/);
  }
});

test('scene card escapes every dynamic field and validation problem', () => {
  const html = sceneSection({ valid: false, problems: ['<script>problem</script>'], results: [{
    id: '<img src=x onerror=alert(1)>', status: '" onmouseover="bad', evidence: '<b>evidence</b>', change: '<i>change</i>', remainingProblem: '<u>remaining</u>'
  }] });
  assert.doesNotMatch(html, /<script>|<img|<b>|<i>|<u>|onmouseover="bad/);
  for (const text of ['&lt;script&gt;problem&lt;/script&gt;', '&lt;img', '&lt;b&gt;evidence&lt;/b&gt;', '&lt;i&gt;change&lt;/i&gt;', '&lt;u&gt;remaining&lt;/u&gt;']) assert.ok(html.includes(text), text);
});
