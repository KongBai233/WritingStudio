import assert from 'node:assert/strict';
import test from 'node:test';

import * as executionState from '../public/novel-execution-state.mjs';

test('manual legacy workflow execution carries saved artifacts without mutating form fields', () => {
  assert.equal(typeof executionState.buildLegacyWorkflowArtifactContext, 'function');
  const context = executionState.buildLegacyWorkflowArtifactContext({
    architecture: {
      content: 'ARCHITECTURE_CANON',
      createdAt: '2026-07-25T02:00:00.000Z'
    },
    init: {
      content: 'PROJECT_FOUNDATION',
      createdAt: '2026-07-25T01:00:00.000Z'
    },
    ignored: { content: '   ', createdAt: '2026-07-25T03:00:00.000Z' }
  });

  assert.ok(context.indexOf('PROJECT_FOUNDATION') < context.indexOf('ARCHITECTURE_CANON'));
  assert.match(context, /\[init\][\s\S]*PROJECT_FOUNDATION/);
  assert.match(context, /\[architecture\][\s\S]*ARCHITECTURE_CANON/);
  assert.doesNotMatch(context, /ignored/);
});
