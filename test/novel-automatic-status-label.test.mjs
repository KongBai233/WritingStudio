import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function render(assessment) {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const code = app.slice(app.indexOf('const novelPublicationStatusLabels ='), app.indexOf('async function reverifyCurrentNovelQuality'));
  const box = { classList: { remove() {} }, innerHTML: '' };
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  new Function('$', 'escapeHtml', 'assessment', `${code};renderNovelPublicationAssessment(assessment);`)(() => box, escape, assessment);
  return box.innerHTML;
}

test('automatic acceptance counts unresolved and partial suggestions while retaining resolved evidence', () => {
  const html = render({ status: 'publish_ready', issues: [
    { id: 'B001', severity: 'minor', status: 'unresolved', evidence: '外套较晚出现' },
    { id: 'V001', severity: 'minor', status: 'partially_resolved', evidence: '重复状态' },
    { id: 'B002', severity: 'major', status: 'resolved', evidence: '已经修好的动作' }
  ] });
  assert.match(html, /自动检查通过，仍有 2 项建议/);
  assert.match(html, /不代表人工审稿认可/);
  assert.match(html, /已经修好的动作/);
  assert.doesNotMatch(html, /达到发布标准/);
});

test('a clean automatic result does not claim absence of all possible writing problems', () => {
  const html = render({ status: 'publish_ready', issues: [] });
  assert.match(html, /自动检查通过/);
  assert.match(html, /本次检查未发现未解决问题/);
  assert.doesNotMatch(html, /仍有 0 项建议/);
});

test('failed and legacy checks remain distinct from acceptance', () => {
  assert.match(render({ status: 'needs_work', issues: [] }), /未通过自动检查/);
  assert.match(render(null), /尚未评估/);
});
