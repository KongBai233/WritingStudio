import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('serial workspace keeps the real skill pipeline as the only start entry', () => {
  assert.match(html, /id="realNovelPipelinePrimaryAction"/);
  assert.doesNotMatch(html, /id="novelStart"/);
  assert.doesNotMatch(html, /class="serialModeRail"/);
  assert.match(html, /id="novelNextChapter"/);
  assert.match(html, /id="novelPolishChapter"/);
});

test('settings keeps one best action for novel skills and one API save action', () => {
  assert.match(html, /id="applyNovelSkillStack"/);
  assert.doesNotMatch(html, /data-preset="novel"/);
  assert.match(html, /id="saveModelProfile"/);
  assert.doesNotMatch(html, /id="saveConfig"/);
  assert.doesNotMatch(app, /async function saveConfig\(/);
  assert.doesNotMatch(app, /\$\('saveConfig'\)\.onclick/);
});
