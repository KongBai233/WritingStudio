# Real Novel Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the six-stage novel skill chain into a persisted, resumable workflow with three confirmation gates and an automatic draft-review-revision-settlement tail.

**Architecture:** Add an isolated `novel-pipeline.mjs` domain module for state transitions, disk persistence, stage prompts, and stage execution. `server.mjs` exposes narrow REST endpoints and supplies the configured model caller. The existing serial UI becomes a client of the server-owned state instead of inferring workflow progress locally.

**Tech Stack:** Node.js ESM, built-in filesystem and `node:test`, OpenAI-compatible model calls, vanilla HTML/CSS/JavaScript.

---

### Task 1: Pipeline State Machine And Persistence

**Files:**
- Create: `novel-pipeline.mjs`
- Create: `test/novel-pipeline-state.test.mjs`

- [ ] **Step 1: Write failing state transition tests**

Cover creation, confirmation gates, illegal skips, retry, completion, and interrupted `running` recovery:

```js
const pipeline = createNovelPipeline({ title: '九州武神', chapterNumber: 1 });
assert.equal(nextExecutableStage(pipeline), 'init');
const waiting = completeNovelPipelineStage(startNovelPipelineStage(pipeline), 'init', '立项产物');
assert.equal(waiting.awaitingConfirmation, 'init');
assert.throws(() => startNovelPipelineStage(waiting), /请先确认/);
const confirmed = confirmNovelPipelineStage(waiting);
assert.equal(nextExecutableStage(confirmed), 'architecture');
```

- [ ] **Step 2: Run and confirm RED**

Run: `node --test test/novel-pipeline-state.test.mjs`

Expected: FAIL because `novel-pipeline.mjs` does not exist.

- [ ] **Step 3: Implement state and store**

Export fixed stage lists, immutable transition helpers, `NovelPipelineStore`, `findActiveNovelPipeline`, and `recoverInterruptedNovelPipelines`. Persist atomically through a temporary file followed by rename:

```js
write(pipeline) {
  const target = this.filePath(pipeline.id);
  const temporary = `${target}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(pipeline, null, 2));
  fs.renameSync(temporary, target);
  return pipeline;
}
```

- [ ] **Step 4: Run and confirm GREEN**

Run: `node --test test/novel-pipeline-state.test.mjs`

Expected: PASS.

### Task 2: Stage-Specific Skill Execution

**Files:**
- Modify: `novel-pipeline.mjs`
- Create: `test/novel-pipeline-execution.test.mjs`

- [ ] **Step 1: Write failing prompt and executor tests**

Use temporary real `SKILL.md` files and a deterministic fake model caller. Verify each stage receives only its fixed skills and confirmed predecessor outputs. Verify draft/revision use target-length continuation and that review output is not treated as prose.

```js
const result = await executeNovelPipelineStage(pipeline, {
  discoveredSkills,
  modelCall: async prompt => prompt.includes('目标总字符数') ? '补写正文' : '阶段产物'
});
assert.deepEqual(result.skillNames, STAGE_SKILLS.init);
assert.match(result.prompt, /# Webnovel Init/);
assert.doesNotMatch(result.prompt, /# Chapter Writer/);
```

- [ ] **Step 2: Run and confirm RED**

Run: `node --test test/novel-pipeline-execution.test.mjs`

Expected: FAIL because stage prompts and executor do not exist.

- [ ] **Step 3: Implement stage contracts**

Export `STAGE_SKILLS`, `buildNovelPipelineStagePrompt`, and `executeNovelPipelineStage`. Use stable skill ordering. For `draft` and `revision`, reuse `novelTargetStatus`, `buildNovelContinuationPrompt`, and `mergeNovelContinuation`, with at most three continuation calls. Return `{ output, prompt, skillNames, lengthControl }`.

- [ ] **Step 4: Run and confirm GREEN**

Run: `node --test test/novel-pipeline-execution.test.mjs`

Expected: PASS.

### Task 3: Server-Owned Pipeline API

**Files:**
- Modify: `server.mjs`
- Create: `test/novel-pipeline-api.test.mjs`

- [ ] **Step 1: Write failing endpoint wiring tests**

Assert the server initializes `NovelPipelineStore`, recovers interrupted runs, and exposes create/read/execute/confirm/retry routes. Assert execute obtains the stage from server state rather than request body.

```js
assert.match(server, /new NovelPipelineStore\(pipelineDir\)/);
assert.match(server, /url\.pathname === '\/api\/novel-pipelines'/);
assert.match(server, /nextExecutableStage\(pipeline\)/);
assert.doesNotMatch(server, /executeNovelPipelineStage\(pipeline, body\.stage/);
```

- [ ] **Step 2: Run and confirm RED**

Run: `node --test test/novel-pipeline-api.test.mjs`

Expected: FAIL because endpoints are absent.

- [ ] **Step 3: Implement endpoints**

Add `pipelineDir`, store initialization, safe ID parsing, and handlers:

```text
POST /api/novel-pipelines
GET  /api/novel-pipelines/:id
POST /api/novel-pipelines/:id/execute
POST /api/novel-pipelines/:id/confirm
POST /api/novel-pipelines/:id/retry
```

The create route reuses an active pipeline for the same normalized project path, title, and chapter. Execute persists `running` before the model call and persists either completed output or failure. Retry is accepted only for `failed` state. Include final revision output in responses after the automatic tail.

- [ ] **Step 4: Run and confirm GREEN**

Run: `node --test test/novel-pipeline-api.test.mjs`

Expected: PASS.

### Task 4: Serial UI As A Pipeline Client

**Files:**
- Modify: `public/index.html`
- Modify: `public/app.js`
- Modify: `public/serial-polish.css`
- Create: `test/real-novel-pipeline-ui.test.mjs`

- [ ] **Step 1: Write failing UI contract tests**

Assert the six stage cards expose stable stage keys and real status elements; assert create, execute, confirm, retry, restore, and automatic-tail functions exist; assert the old “应用小说编排” button no longer claims to execute a workflow.

```js
assert.match(html, /id="realNovelPipelinePanel"/);
for (const stage of ['init','architecture','outline','draft','review','settle']) {
  assert.match(html, new RegExp(`data-real-pipeline-stage="${stage}"`));
}
assert.match(app, /async function runRealNovelPipelineAutomaticTail\(/);
```

- [ ] **Step 2: Run and confirm RED**

Run: `node --test test/real-novel-pipeline-ui.test.mjs`

Expected: FAIL because the UI is display-only.

- [ ] **Step 3: Implement UI state and actions**

Add `currentNovelPipeline`, render server status into the six cards, show artifact preview and context-sensitive primary action, and bind:

```js
createRealNovelPipeline()
executeRealNovelPipelineStage()
confirmRealNovelPipelineStage()
retryRealNovelPipelineStage()
restoreRealNovelPipeline()
runRealNovelPipelineAutomaticTail()
```

After outline confirmation, loop over `draft`, `review`, `revision`, and `settle` by repeatedly calling the server-owned execute endpoint. On completion, put `stages.revision.output` into `#output`, render target-aware score, update the chapter save dock, and leave final saving manual.

- [ ] **Step 4: Run and confirm GREEN**

Run: `node --test test/real-novel-pipeline-ui.test.mjs`

Expected: PASS.

### Task 5: Verification And Runtime Handoff

**Files:**
- Modify only if verification finds a scoped defect.

- [ ] **Step 1: Run full tests**

Run: `npm test`

Expected: all tests pass with zero failures.

- [ ] **Step 2: Run a fake-model end-to-end pipeline**

Use a temporary store and deterministic caller to execute all stages, confirming three gates and automatic tail without external cost. Verify refresh by reloading the pipeline from disk between stages.

- [ ] **Step 3: Run a limited real-model smoke test**

Use a small target for one planning stage and one automatic-tail run. Confirm real skill headings are present, final prose meets 90% of target, and the temporary pipeline record is removed afterward.

- [ ] **Step 4: Restart and verify the app**

Restart `http://127.0.0.1:8664`, verify health, then use a browser to confirm stage statuses, confirmation controls, refresh restoration, and final output handoff.

- [ ] **Step 5: Review scope**

Confirm all source changes map to the approved six-stage pipeline. This workspace has no usable Git repository, so no branch, commit, merge, or PR step is performed.
