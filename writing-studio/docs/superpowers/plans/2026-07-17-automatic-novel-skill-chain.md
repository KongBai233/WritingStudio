# Automatic Novel Skill Chain Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make single-chapter, next-chapter, and serial creation automatically execute the real novel skill chain without per-stage confirmation while preserving existing project canon.

**Architecture:** Extend the persisted pipeline state machine with an explicit automatic mode, stop/block states, and incremental stage contracts. The server owns the stage loop through an `auto-run` endpoint; the frontend starts or resumes that loop and only handles final single-chapter save confirmation or serial auto-save.

**Tech Stack:** Node.js ESM, built-in `node:http`, `node:test`, browser JavaScript, persisted JSON pipeline store, existing Hermes/OpenAI-compatible skill execution.

---

### Task 1: Automatic pipeline state model

**Files:**
- Modify: `novel-pipeline.mjs:11-331`
- Modify: `test/novel-pipeline-state.test.mjs`

- [ ] **Step 1: Write failing automatic-mode tests**

Add tests that create a pipeline with `executionMode: 'automatic'` and assert that confirmation stages complete directly, manual pipelines retain gates, blocked stages can retry, and stopped pipelines preserve `nextStage`.

```js
test('automatic pipeline completes planning stages without confirmation gates', () => {
  let pipeline = createNovelPipeline(
    { title: '自动长篇', executionMode: 'automatic' },
    { id: 'pipeline-auto', now: '2026-07-17T00:00:00.000Z' }
  );
  pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), 'init', { output: '立项校验' });
  assert.equal(pipeline.executionMode, 'automatic');
  assert.equal(pipeline.awaitingConfirmation, '');
  assert.equal(pipeline.stages.init.status, 'completed');
  assert.equal(nextExecutableStage(pipeline), 'architecture');
});

test('blocking issues stop automatic pipeline before the next stage', () => {
  let pipeline = createNovelPipeline(
    { executionMode: 'automatic' },
    { id: 'pipeline-blocked', now: '2026-07-17T00:00:00.000Z' }
  );
  pipeline = completeNovelPipelineStage(startNovelPipelineStage(pipeline), 'init', {
    output: '发现冲突',
    blockingIssues: ['人物状态与既有事实冲突']
  });
  assert.equal(pipeline.status, 'blocked');
  assert.equal(pipeline.nextStage, 'init');
  assert.deepEqual(pipeline.blockingIssues, ['人物状态与既有事实冲突']);
  assert.equal(retryNovelPipelineStage(pipeline).status, 'running');
});
```

- [ ] **Step 2: Run the focused state tests and verify RED**

Run: `node --test test/novel-pipeline-state.test.mjs`

Expected: FAIL because `executionMode`, blocked state, and stop transitions do not exist.

- [ ] **Step 3: Implement automatic, blocked, and stopped state transitions**

Add mode normalization and persisted fields in `createNovelPipeline`:

```js
function pipelineExecutionMode(value = '') {
  return value === 'automatic' ? 'automatic' : 'manual';
}

// Returned pipeline fields
executionMode: pipelineExecutionMode(input.executionMode),
stopRequested: false,
blocked: false,
blockingIssues: [],
```

Update `completeNovelPipelineStage` so confirmation gates only apply to manual mode. When `result.blockingIssues` is non-empty, mark the stage and pipeline `blocked`, retain that stage as `nextStage`, and do not advance. Extend `retryNovelPipelineStage` to accept `failed` and `blocked`.

Add pure stop helpers:

```js
export function requestNovelPipelineStop(pipeline = {}) {
  const next = clone(pipeline);
  next.stopRequested = true;
  if (next.status !== 'running') {
    next.status = 'stopped';
    next.currentStage = '';
  }
  next.updatedAt = nowIso();
  return next;
}

export function resumeAutomaticNovelPipeline(pipeline = {}) {
  const next = clone(pipeline);
  if (next.executionMode !== 'automatic') throw new Error('只有自动流水线可以自动继续');
  if (next.status === 'stopped') next.status = 'pending';
  next.stopRequested = false;
  next.updatedAt = nowIso();
  return next;
}
```

- [ ] **Step 4: Run focused and full Node tests**

Run: `node --test test/novel-pipeline-state.test.mjs && npm test`

Expected: all tests pass; manual confirmation tests remain unchanged.

- [ ] **Step 5: Commit the state model**

```bash
git add novel-pipeline.mjs test/novel-pipeline-state.test.mjs
git commit -m "feat: add automatic novel pipeline state"
```

### Task 2: Incremental canon-safe prompts and conflict contract

**Files:**
- Modify: `novel-pipeline.mjs:33-124`
- Modify: `test/novel-pipeline-execution.test.mjs`

- [ ] **Step 1: Write failing prompt and conflict extraction tests**

```js
test('automatic planning prompts treat existing canon as read-only', () => {
  const pipeline = startNovelPipelineStage(createNovelPipeline(
    { title: '既有项目', sourceText: '既有世界观', executionMode: 'automatic' },
    { id: 'pipeline-canon', now: '2026-07-17T00:00:00.000Z' }
  ));
  const built = buildNovelPipelineStagePrompt(pipeline, { discoveredSkills });
  assert.match(built.prompt, /只读基线/);
  assert.match(built.prompt, /不得覆盖/);
  assert.match(built.prompt, /BLOCKING_CONFLICT:/);
});

test('stage execution extracts explicit hard conflict markers', async () => {
  const result = await executeNovelPipelineStage(runningPipeline, {
    discoveredSkills,
    modelCall: async () => '校验完成\nBLOCKING_CONFLICT: 已死亡人物无解释复活'
  });
  assert.deepEqual(result.blockingIssues, ['已死亡人物无解释复活']);
});
```

- [ ] **Step 2: Run execution tests and verify RED**

Run: `node --test test/novel-pipeline-execution.test.mjs`

Expected: FAIL because automatic guards and `blockingIssues` extraction are absent.

- [ ] **Step 3: Add automatic stage guards and parser**

Add per-stage automatic constraints. The init and architecture contracts must explicitly say to validate and supplement existing canon rather than regenerate it; outline must only plan the current chapter.

```js
const AUTOMATIC_STAGE_GUARDS = {
  init: '把已有设定、立项和历史沉淀视为只读基线。只校验和补缺，不得覆盖或重新立项。',
  architecture: '只检查当前章与既有架构的一致性并输出本章约束，不得生成替代版总纲。',
  outline: '只生成当前章节蓝图，不得重写全书总纲、分卷结构或已发生事实。'
};

export function extractPipelineBlockingIssues(output = '') {
  return String(output).split(/\r?\n/)
    .map(line => line.match(/^BLOCKING_CONFLICT:\s*(.+)$/i)?.[1]?.trim())
    .filter(Boolean);
}
```

Append the applicable guard and the marker contract to automatic prompts. Return `blockingIssues` from `executeNovelPipelineStage`.

- [ ] **Step 4: Run execution and full Node tests**

Run: `node --test test/novel-pipeline-execution.test.mjs && npm test`

Expected: all tests pass, including existing skill loading and length enforcement.

- [ ] **Step 5: Commit prompt safety**

```bash
git add novel-pipeline.mjs test/novel-pipeline-execution.test.mjs
git commit -m "feat: protect canon during automatic planning"
```

### Task 3: Server-owned automatic runner API

**Files:**
- Modify: `server.mjs:80-210`
- Modify: `novel-pipeline.mjs:380-388`
- Modify: `test/novel-pipeline-api.test.mjs`
- Modify: `test/novel-pipeline-e2e.test.mjs`

- [ ] **Step 1: Write failing API and end-to-end tests**

Update API source tests to require `auto-run` and `stop` actions and an automatic loop that persists each stage. Add an end-to-end test that runs an automatic pipeline through every stage with a fake model and no calls to `confirmNovelPipelineStage`.

```js
test('server exposes automatic run and stop routes', () => {
  assert.match(server, /auto-run/);
  assert.match(server, /pipelineAction === 'stop'/);
  assert.match(server, /executeAutomaticNovelPipeline/);
});
```

The end-to-end assertion must verify the model call sequence is exactly:

```js
['init', 'architecture', 'outline', 'draft', 'review', 'revision', 'settle']
```

- [ ] **Step 2: Run API and end-to-end tests and verify RED**

Run: `node --test test/novel-pipeline-api.test.mjs test/novel-pipeline-e2e.test.mjs`

Expected: FAIL because the routes and automatic runner do not exist.

- [ ] **Step 3: Implement the automatic server loop**

Add `executeAutomaticNovelPipeline(initialPipeline, { retry = false } = {})` in `server.mjs`. It must:

```js
while (pipeline.executionMode === 'automatic'
  && !['completed', 'failed', 'blocked', 'stopped'].includes(pipeline.status)) {
  pipeline = pipelineStore.read(pipeline.id);
  if (pipeline.stopRequested) {
    pipeline = markNovelPipelineStopped(pipeline);
    pipelineStore.write(pipeline);
    break;
  }
  const outcome = await executePersistedNovelPipelineStage(pipeline, retry);
  pipeline = outcome.pipeline;
  retry = false;
  if (outcome.error) break;
}
```

Before saving a completed stage, merge a concurrently persisted `stopRequested` flag from the store so a stop request made during a model call is not lost.

Extend routes to support:

- `POST /api/novel-pipelines/:id/auto-run`
- `POST /api/novel-pipelines/:id/stop`
- automatic-mode `retry` continuing through all remaining stages

Create automatic pipelines from requests containing `executionMode: 'automatic'`. Update `findActiveNovelPipeline` so automatic requests do not reuse legacy manual pipelines with the same input fingerprint.

- [ ] **Step 4: Run API, end-to-end, and full Node tests**

Run: `node --test test/novel-pipeline-api.test.mjs test/novel-pipeline-e2e.test.mjs && npm test`

Expected: all tests pass, and legacy execute/confirm/retry routes remain present.

- [ ] **Step 5: Commit server orchestration**

```bash
git add server.mjs novel-pipeline.mjs test/novel-pipeline-api.test.mjs test/novel-pipeline-e2e.test.mjs
git commit -m "feat: run novel skill chains on the server"
```

### Task 4: Unify single, next, and serial chapter entries

**Files:**
- Modify: `public/index.html:312-332`
- Modify: `public/app.js:1340-1620, 2026-2068, 3162-3224`
- Modify: `test/real-novel-pipeline-ui.test.mjs`
- Modify: `test/serial-skill-orchestration-cleanup.test.mjs`

- [ ] **Step 1: Write failing frontend contract tests**

Require all chapter creation actions to call the automatic pipeline, require `executionMode: 'automatic'`, require a stop button, and reject new-task confirmation handlers.

```js
test('all chapter creation entries use the automatic real pipeline', () => {
  assert.match(app, /executionMode:\s*'automatic'/);
  assert.match(app, /\['startNovel', 'writeCurrentChapter', 'nextChapter', 'serialChapters'\]/);
  assert.match(app, /\/auto-run/);
  assert.doesNotMatch(app, /confirmRealNovelPipelineStage\(/);
});
```

- [ ] **Step 2: Run frontend tests and verify RED**

Run: `node --test test/real-novel-pipeline-ui.test.mjs test/serial-skill-orchestration-cleanup.test.mjs`

Expected: FAIL because current chapter and serial actions still use `/api/run` and confirmation handlers remain.

- [ ] **Step 3: Replace manual stage controls with automatic controls**

Add `executionMode: 'automatic'` to `realNovelPipelinePayload`. Replace the front-end execute/confirm loop with one call to `/auto-run`; keep `/retry` for failed or blocked pipelines and add `/stop`.

The primary UI states must be:

```js
const labels = {
  empty: '开始自动技能链',
  running: '自动技能链执行中',
  failed: '重试失败阶段',
  blocked: '查看冲突并重试',
  stopped: '继续自动技能链',
  completed: '本章技能链已完成'
};
```

Route `startNovel`, `writeCurrentChapter`, `nextChapter`, and `serialChapters` through a shared `runAutomaticNovelPipelineForAction(action)` function. It must preserve next-chapter advancement, hand the final revision output to the score/save dock, and return `lastRunResult` so the existing serial save loop can continue.

Add a secondary `停止自动编排` button. Hide it unless an automatic pipeline is pending or running. Do not show per-stage execute or confirm language for new tasks.

- [ ] **Step 4: Run frontend and full Node tests**

Run: `node --test test/real-novel-pipeline-ui.test.mjs test/serial-skill-orchestration-cleanup.test.mjs && npm test`

Expected: all tests pass; final single-chapter output still enables manual save confirmation.

- [ ] **Step 5: Commit the unified frontend path**

```bash
git add public/index.html public/app.js test/real-novel-pipeline-ui.test.mjs test/serial-skill-orchestration-cleanup.test.mjs
git commit -m "feat: route chapter creation through automatic skills"
```

### Task 5: Refresh recovery and serial persistence

**Files:**
- Modify: `public/app.js:14, 1570-1588, 2075-2081, 3162-3224`
- Modify: `test/real-novel-pipeline-ui.test.mjs`
- Modify: `test/single-chapter-auto-save.test.mjs`

- [ ] **Step 1: Write failing recovery tests**

Require automatic pending/stopped pipelines to resume through `auto-run`, and require serial state to be persisted and cleared.

```js
assert.match(app, /writingStudio\.serialState/);
assert.match(app, /saveSerialState/);
assert.match(app, /restoreSerialState/);
assert.match(app, /status === 'pending'[\s\S]*auto-run/);
```

- [ ] **Step 2: Run recovery tests and verify RED**

Run: `node --test test/real-novel-pipeline-ui.test.mjs test/single-chapter-auto-save.test.mjs`

Expected: FAIL because only the pipeline ID is persisted today.

- [ ] **Step 3: Persist and restore the serial driver**

Store a bounded serial snapshot in local storage after start and after each chapter:

```js
function saveSerialState() {
  if (!serialState.active) return localStorage.removeItem('writingStudio.serialState');
  localStorage.setItem('writingStudio.serialState', JSON.stringify({
    active: true,
    remaining: serialState.remaining,
    nextChapter: serialState.nextChapter,
    autoPolishSave: serialState.autoPolishSave !== false
  }));
}
```

Restore it during startup. Restore the current automatic pipeline first; only start the next chapter after the current pipeline completes and its final revision is saved. Clear the snapshot when the serial run completes, is reset, or the user stops it.

- [ ] **Step 4: Run recovery and full Node tests**

Run: `node --test test/real-novel-pipeline-ui.test.mjs test/single-chapter-auto-save.test.mjs && npm test`

Expected: all tests pass.

- [ ] **Step 5: Commit recovery behavior**

```bash
git add public/app.js test/real-novel-pipeline-ui.test.mjs test/single-chapter-auto-save.test.mjs
git commit -m "feat: restore automatic serial progress"
```

### Task 6: Full verification and delivery

**Files:**
- Modify only if verification reveals a scoped defect in files already changed above.

- [ ] **Step 1: Run syntax and Node regression checks**

```powershell
node --check server.mjs
node --check novel-pipeline.mjs
node --check public/app.js
npm test
```

Expected: syntax checks exit 0 and all Node tests pass.

- [ ] **Step 2: Run Python regression checks**

Run: `powershell -NoProfile -ExecutionPolicy Bypass -File .\webnovel-writer\scripts\run_tests.ps1 -Mode full`

Expected: all Python tests pass.

- [ ] **Step 3: Restart and probe the service**

Restart on `127.0.0.1:8664`, then verify `/api/health` and `/` both return `200`.

- [ ] **Step 4: Verify in a real browser**

At `http://127.0.0.1:8664/#serial`, verify:

- Single chapter starts the automatic chain without confirmation controls.
- The panel shows live stage progress and artifacts.
- Stop and retry controls appear only in valid states.
- A completed single chapter enters save confirmation.
- Serial mode auto-saves and advances.
- Reload restores the active automatic pipeline.
- No console errors or horizontal overflow occur on desktop and mobile widths.

- [ ] **Step 5: Review diff and commit any verification-only fix**

Run `git diff main...HEAD --stat`, `git status --short`, and inspect every changed file. If no additional fix is required, leave the branch clean.
