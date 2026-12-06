import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isNovelProsePipelineStage,
  isNovelProseRequest,
  validateNovelRunAction
} from '../public/novel-structure-policy.js';

test('novel prose policy gates explicit prose actions even when genre is spoofed', () => {
  assert.equal(isNovelProseRequest({ genre: 'novel', taskType: 'create', novelAction: 'startNovel' }), true);
  assert.equal(isNovelProseRequest({ genre: 'article', taskType: 'create', novelAction: 'writeCurrentChapter' }), true);
  assert.equal(isNovelProseRequest({ taskType: 'create', novelAction: 'expandChapter' }), true);
  assert.equal(isNovelProseRequest({ genre: 'article', taskType: 'create', novelAction: '' }), false);
});

test('novel prose policy exempts planning and gates only draft/revision pipeline stages', () => {
  for (const novelAction of [
    'generateNovelStructure',
    'scoreReview',
    'workflow:long-novel-writer:init',
    'workflow:long-novel-writer:architecture',
    'workflow:long-novel-generator:planning',
    'workflow:long-novel-generator:maintenance'
  ]) {
    assert.equal(isNovelProseRequest({ genre: 'novel', taskType: 'outline', novelAction }), false, `${novelAction} should not require prose structure gate`);
  }

  assert.equal(isNovelProseRequest({ genre: 'novel', novelAction: 'workflow:long-novel-writer:chapter' }), true);

  for (const stage of ['init', 'architecture', 'outline', 'review', 'settle']) {
    assert.equal(isNovelProsePipelineStage(stage), false);
  }
  assert.equal(isNovelProsePipelineStage('draft'), true);
  assert.equal(isNovelProsePipelineStage('revision'), true);
});

test('novel action contract rejects unknown actions and task-type spoofing', () => {
  assert.deepEqual(validateNovelRunAction({ novelAction: 'scoreReview', taskType: 'review' }), {
    valid: true,
    prose: false,
    error: ''
  });
  assert.equal(validateNovelRunAction({ novelAction: 'scoreReview', taskType: 'create' }).valid, false);
  assert.equal(validateNovelRunAction({
    novelAction: 'workflow:long-novel-writer:maintenance',
    taskType: 'create'
  }).valid, false);
  assert.equal(validateNovelRunAction({ novelAction: 'customChapter', taskType: 'create' }).valid, false);
  assert.equal(validateNovelRunAction({
    novelAction: 'workflow:long-novel-generator:chapter',
    taskType: 'expand'
  }).prose, true);
});
