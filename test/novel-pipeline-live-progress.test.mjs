import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const runSource = app.slice(
  app.indexOf('async function runAutomaticRealNovelPipeline'),
  app.indexOf('async function retryRealNovelPipelineStage')
);

assert.match(app, /function scheduleRealNovelPipelineRefresh\(/, 'automatic pipeline should expose a live status refresh loop');
assert.match(app, /\/api\/novel-pipelines\//, 'live status refresh should read the persisted pipeline');
assert.match(runSource, /scheduleRealNovelPipelineRefresh\(\)/, 'automatic execution should start live status refresh while the long request is pending');
assert.match(runSource, /data\.accepted \|\| data\.running/, 'auto-run should treat 202 accepted as in-flight instead of a finished request');
assert.match(runSource, /if \(!accepted/, 'accepted auto-run must keep the live refresh loop running');

const refreshSource = app.slice(
  app.indexOf('function scheduleRealNovelPipelineRefresh'),
  app.indexOf('function realNovelPipelineArtifactStage')
);
assert.match(refreshSource, /status === 'completed'/, 'restored pipelines should detect completion during polling');
assert.match(
  refreshSource,
  /handoffRealNovelPipelineResult\(refreshProjectPath,\s*refreshProjectId,\s*refreshProjectEpoch\)/,
  'restored completion should enter an output handoff owned by the project that scheduled the refresh'
);
