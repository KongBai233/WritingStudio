import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('ledger view distinguishes occurrence and learning, shows provenance and clears old results safely', () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = app.indexOf('function renderNovelStateLedger(');
  assert.ok(start >= 0, 'ledger renderer must exist');
  const source = app.slice(start, app.indexOf('\nfunction renderNovelContextChecklist(', start));
  const nodes = { novelStateLedger: {}, novelStateLedgerText: {} };
  const render = new Function('$', 'pipeline', 'stage', `${source}; renderNovelStateLedger(pipeline, stage);`);
  const event = { id: 'new', kind: 'knowledge', subject: '<img onerror=bad()>', aspect: '钥匙转交', value: 'known',
    recordedChapter: 3, occurredChapter: null, learnedChapter: 3, sources: [{ relativePath: 'three.md' }], supersedes: ['old'], evidence: '她知道了。', conflict: false };
  render(id => nodes[id], { stages: { settle: { stateLedger: { events: [], currentEvents: [event], omittedEvents: 4 } } } }, 'settle');
  assert.match(nodes.novelStateLedgerText.textContent, /获知.*3/);
  assert.match(nodes.novelStateLedgerText.textContent, /three.md/);
  assert.match(nodes.novelStateLedgerText.textContent, /old/);
  assert.match(nodes.novelStateLedgerText.textContent, /4.*未展示/);
  assert.equal(nodes.novelStateLedgerText.innerHTML, undefined);
  render(id => nodes[id], { stages: {} }, 'draft');
  assert.match(nodes.novelStateLedgerText.textContent, /未记录/);
  render(id => nodes[id], null, null);
  assert.equal(nodes.novelStateLedger.hidden, true);
});
