# Novel Skill And Length Enforcement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make chapter generation use a small set of real fiction skill instructions, enforce the requested character target through bounded continuation, and score length against that target.

**Architecture:** Keep orchestration in `server.mjs` and pure, testable prompt/stat helpers in `lib.mjs`. The server resolves a deduplicated action-specific skill set, injects only those local `SKILL.md` files, performs the initial model call, then requests continuation at most three times until the output reaches 90% of the requested target. The frontend only deduplicates checkbox values before submission.

**Tech Stack:** Node.js ESM, built-in `node:test`, OpenAI-compatible chat completions, vanilla browser JavaScript.

---

### Task 1: Deduplicate And Resolve Relevant Skill Instructions

**Files:**
- Modify: `lib.mjs`
- Modify: `server.mjs`
- Modify: `public/app.js`
- Test: `test/lib.test.mjs`
- Test: `test/fiction-skill-defaults.test.mjs`

- [ ] **Step 1: Write failing tests**

Add assertions that `getPayload()` deduplicates checked skills, and unit tests for a helper with this contract:

```js
const bundle = loadSelectedWritingSkillInstructions(
  ['continuity-guardian', 'continuity-guardian', 'chapter-writer-cinematic'],
  discoveredSkills,
  { allowedNames: ['continuity-guardian', 'chapter-writer-cinematic'] }
);
assert.deepEqual(bundle.names, ['continuity-guardian', 'chapter-writer-cinematic']);
assert.match(bundle.instructions, /# Continuity Guardian/);
```

- [ ] **Step 2: Run tests and confirm RED**

Run: `node --test test/lib.test.mjs test/fiction-skill-defaults.test.mjs`

Expected: FAIL because the resolver and frontend deduplication do not exist.

- [ ] **Step 3: Implement minimal skill resolution**

Add an action-specific allowlist for prose generation:

```js
const CHAPTER_PROSE_SKILLS = [
  'continuity-guardian',
  'chapter-writer-cinematic',
  'webnovel-pacing-doctor',
  'style-humanizer-fiction'
];
```

Resolve installed skill paths through `discoverWritingSkills`, read only allowed `SKILL.md` files, normalize line endings, and pass `skillInstructions` into `buildPrompt`. In `getPayload`, use `const selectedSkills = [...new Set(...)]`.

- [ ] **Step 4: Run targeted tests and confirm GREEN**

Run: `node --test test/lib.test.mjs test/fiction-skill-defaults.test.mjs`

Expected: PASS.

### Task 2: Enforce Requested Chapter Length With Bounded Continuation

**Files:**
- Modify: `lib.mjs`
- Modify: `server.mjs`
- Test: `test/lib.test.mjs`
- Create: `test/novel-length-enforcement.test.mjs`

- [ ] **Step 1: Write failing tests**

Cover target parsing, the 90% completion threshold, continuation prompt requirements, overlap-safe merging, and the `/api/run` orchestration shape:

```js
assert.equal(novelTargetStatus('正文', 8000).needsContinuation, true);
assert.equal(novelTargetStatus('字'.repeat(7200), 8000).needsContinuation, false);
assert.equal(mergeNovelContinuation('甲乙丙丁', '丙丁戊己'), '甲乙丙丁戊己');
assert.match(buildNovelContinuationPrompt({ output: '正文', targetLength: 8000 }), /只续写缺少的正文/);
```

- [ ] **Step 2: Run tests and confirm RED**

Run: `node --test test/lib.test.mjs test/novel-length-enforcement.test.mjs`

Expected: FAIL because the length helpers and continuation loop do not exist.

- [ ] **Step 3: Implement the bounded loop**

After the initial prose call, for eligible chapter actions only, request continuation while the output is below 90% of the target, with a maximum of three continuation calls. Each prompt includes the existing ending, exact remaining character estimate, chapter constraints, and the rule to output continuation prose only. Merge using the longest suffix/prefix overlap.

- [ ] **Step 4: Run targeted tests and confirm GREEN**

Run: `node --test test/lib.test.mjs test/novel-length-enforcement.test.mjs`

Expected: PASS.

### Task 3: Score Against The Requested Target

**Files:**
- Modify: `lib.mjs`
- Modify: `server.mjs`
- Modify: `public/app.js`
- Test: `test/lib.test.mjs`
- Test: `test/score-panel-sync.test.mjs`

- [ ] **Step 1: Write failing tests**

Verify that the same 2650-character novel scores materially lower for an 8000-character target than for the legacy default, and that both `/api/run` and manual score requests pass `targetLength`:

```js
const short = scoreText('字'.repeat(2650), 'novel', 8000);
assert.ok(short.dimensions.length < 50);
```

- [ ] **Step 2: Run tests and confirm RED**

Run: `node --test test/lib.test.mjs test/score-panel-sync.test.mjs`

Expected: FAIL because `scoreText` ignores the requested target.

- [ ] **Step 3: Implement target-aware scoring**

Extend `scoreText(text, genre, targetLength)` and use a validated positive target when provided. Pass `body.targetLength` from `/api/run` and the current target from `scoreOnly()`.

- [ ] **Step 4: Run targeted tests and confirm GREEN**

Run: `node --test test/lib.test.mjs test/score-panel-sync.test.mjs`

Expected: PASS.

### Task 4: Full Verification

**Files:**
- Verify only; no new production files.

- [ ] **Step 1: Run the full suite**

Run: `npm test`

Expected: all tests pass with zero failures.

- [ ] **Step 2: Verify a real chapter request**

Generate a chapter with a reduced test target such as 3200 characters, confirm the selected skill names are unique, confirm the prompt contains real skill instruction headings, and confirm the final local character count is at least 90% of target.

- [ ] **Step 3: Inspect final changes**

Confirm every source edit maps to skill resolution, length enforcement, or target-aware scoring. This workspace has no usable Git repository, so no commit step is performed.
