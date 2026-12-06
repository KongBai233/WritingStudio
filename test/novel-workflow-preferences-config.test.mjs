import assert from 'node:assert/strict';
import { normalizeNovelWorkflowPreferencesConfig, normalizeModelProfilesConfig } from '../lib.mjs';

const normalized = normalizeNovelWorkflowPreferencesConfig({
  novelWorkflowPreferences: {
    'long-novel-writer': {
      autoMountMode: 'manual',
      strategyTemplateKey: 'snapshot',
      stageStrategyOverrides: { init: 'brief', chapter: 'source', bad: 'oops' },
      strategyTemplateSnapshot: {
        label: '我的快照',
        summary: '测试摘要',
        overrides: { init: 'brief', chapter: 'source', broken: 'invalid' }
      }
    },
    broken: 'nope'
  }
});

assert.equal(normalized.novelWorkflowPreferences['long-novel-writer'].autoMountMode, 'manual');
assert.equal(normalized.novelWorkflowPreferences['long-novel-writer'].strategyTemplateKey, 'snapshot');
assert.equal(normalized.novelWorkflowPreferences['long-novel-writer'].stageStrategyOverrides.init, 'brief');
assert.equal(normalized.novelWorkflowPreferences['long-novel-writer'].stageStrategyOverrides.chapter, 'source');
assert.equal(normalized.novelWorkflowPreferences['long-novel-writer'].stageStrategyOverrides.bad, 'default');
assert.equal(normalized.novelWorkflowPreferences['long-novel-writer'].strategyTemplateSnapshot.label, '我的快照');
assert.equal(normalized.novelWorkflowPreferences['long-novel-writer'].strategyTemplateSnapshot.overrides.broken, 'default');
assert.deepEqual(normalized.novelWorkflowPreferences.broken, undefined);

const merged = normalizeModelProfilesConfig({
  engine: 'hermes',
  provider: 'auto',
  model: '',
  novelWorkflowPreferences: {
    'long-novel-generator': {
      autoMountMode: 'handoff',
      strategyTemplateKey: 'foundation',
      stageStrategyOverrides: { chapter: 'source' },
      strategyTemplateSnapshot: null
    }
  }
});

assert.equal(merged.novelWorkflowPreferences['long-novel-generator'].strategyTemplateKey, 'foundation');
assert.equal(merged.novelWorkflowPreferences['long-novel-generator'].stageStrategyOverrides.chapter, 'source');
