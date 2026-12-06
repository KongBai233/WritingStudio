import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatChapterNumberLabel,
  parseChapterNumber
} from '../public/chapter-number.mjs';

test('chapter numbers accept Arabic and common Chinese forms', () => {
  assert.equal(parseChapterNumber('第10章'), 10);
  assert.equal(parseChapterNumber('第十章'), 10);
  assert.equal(parseChapterNumber('第十一章'), 11);
  assert.equal(parseChapterNumber('第一百零一章'), 101);
  assert.equal(parseChapterNumber('一千零一'), 1001);
  assert.equal(parseChapterNumber('九州武神', 1), 1);
});

test('chapter labels are normalized for paths and titles', () => {
  assert.equal(formatChapterNumberLabel('第十章'), '010');
  assert.equal(formatChapterNumberLabel('第十一章'), '011');
  assert.equal(formatChapterNumberLabel('unknown', ''), '');
});
