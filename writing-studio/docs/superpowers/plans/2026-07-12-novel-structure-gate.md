# Novel Structure Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Require a confirmed setting + outline + current-chapter specification before chapter prose can be generated or saved.

**Architecture:** Add filesystem-focused structure inspection and safe persistence helpers to `lib.mjs`, exposed through two API routes. The serial UI owns a small structure-gate state machine: check, generate missing planning files, stop for confirmation, recheck, then write with the returned context. Chapter-save eligibility is centralized so planning workflow output can never enter the chapter save path.

**Tech Stack:** Node.js ESM, built-in `fs`/`path`, browser JavaScript, existing HTML/CSS, Node test runner.

---

## File Map

- Modify `lib.mjs`: normalize chapter numbers, inspect required project files, parse generated file blocks, safely save only missing outline/spec files, build strict chapter context.
- Modify `server.mjs`: expose structure check and structure save endpoints.
- Modify `public/index.html`: render the compact structure status and its context-sensitive actions.
- Modify `public/app.js`: manage structure state, generation, confirmation, invalidation, strict chapter execution, and save eligibility.
- Modify `public/serial-polish.css`: style the status strip using the existing serial workspace system.
- Modify `test/lib.test.mjs`: exercise real temporary directories for inspection, parsing, and safe writes.
- Create `test/novel-structure-gate.test.mjs`: verify frontend/API wiring and planning-save exclusion.

### Task 1: Filesystem Structure Contract

**Files:**
- Modify: `lib.mjs`
- Test: `test/lib.test.mjs`

- [ ] **Step 1: Write failing filesystem tests**

Add tests that create a temporary project with `故事设定/故事设定.md`, assert that chapter 1 reports missing outline/spec, then add `大纲/故事大纲.md` and `规格/第001章.yaml` and assert readiness plus context containing all three documents. Add a parser/write test using blocks such as:

```text
===FILE:大纲/故事大纲.md===
# 故事大纲
===END_FILE===
===FILE:规格/第001章.yaml===
章节号: 001
===END_FILE===
```

Assert that existing files are not overwritten and disallowed paths are rejected.

- [ ] **Step 2: Run tests and verify RED**

Run: `node --test test/lib.test.mjs`

Expected: FAIL because `inspectNovelProjectStructure`, `parseNovelStructureFiles`, and `saveNovelProjectStructure` are not exported.

- [ ] **Step 3: Implement minimal helpers**

Add these exports:

```js
export function inspectNovelProjectStructure(projectPath, chapterNumber = 1) {}
export function parseNovelStructureFiles(output = '') {}
export function saveNovelProjectStructure(projectPath, output = '') {}
```

Inspection accepts `设定`, `设定集`, or `故事设定`; requires a non-empty outline under `大纲`; resolves the exact normalized current-chapter spec under `规格`; and returns `{ ready, missing, files, context }`. Saving only permits `大纲/*.md` and `规格/第NNN章.(yaml|yml|md|json)`, creates parent directories, skips existing files, and returns written/skipped paths.

- [ ] **Step 4: Run tests and verify GREEN**

Run: `node --test test/lib.test.mjs`

Expected: all library tests pass.

- [ ] **Step 5: Save point**

Git commit is unavailable because the workspace `.git` directory has no repository metadata. Record the passing test result before continuing.

### Task 2: Structure API

**Files:**
- Modify: `server.mjs`
- Test: `test/novel-structure-gate.test.mjs`

- [ ] **Step 1: Write failing route contract assertions**

Assert that the server imports the new helpers and exposes:

```text
POST /api/novel-structure/check
POST /api/novel-structure/save
```

The check request accepts `{ path, chapterNumber }`; the save request accepts `{ path, output }` and returns the subsequent fresh inspection.

- [ ] **Step 2: Run test and verify RED**

Run: `node --test test/novel-structure-gate.test.mjs`

Expected: FAIL because the routes do not exist.

- [ ] **Step 3: Add the two route handlers**

Use the existing JSON/error response path. Do not add a new server module or dependency.

- [ ] **Step 4: Run test and verify GREEN**

Run: `node --test test/novel-structure-gate.test.mjs`

Expected: route contract assertions pass.

### Task 3: Serial UI Gate and Strict Chapter Context

**Files:**
- Modify: `public/index.html`
- Modify: `public/app.js`
- Modify: `public/serial-polish.css`
- Test: `test/novel-structure-gate.test.mjs`
- Test: `test/new-project-workflow.test.mjs`

- [ ] **Step 1: Write failing UI contract assertions**

Assert that the page contains `novelStructureGate`, `generateNovelStructure`, and `confirmNovelStructure`; that `startNovel` calls a structure check instead of the idea stage; that generation runs an outline task with the file-block contract and saves through the structure endpoint; and that confirmation rechecks before calling the current-chapter action.

- [ ] **Step 2: Run tests and verify RED**

Run: `node --test test/novel-structure-gate.test.mjs test/new-project-workflow.test.mjs`

Expected: FAIL on missing controls and old start behavior.

- [ ] **Step 3: Implement gate state and rendering**

Maintain only `{ projectPath, chapterNumber, status, inspection }`. On project-path or chapter-number change, reset to `unchecked`. Render one valid action at a time:

```text
unchecked/missing -> 生成创作结构 (or provide setting)
ready             -> 确认结构并写当前章节
generating        -> disabled progress state
```

“开始创作” performs check only. If the setting is missing, do not call the model. Otherwise generation asks for missing outline and 3-5 chapter specs using exact file markers, saves them, displays written files, and stops. Confirmation rechecks, mounts `inspection.context` into the request, and invokes `writeCurrentChapter`.

- [ ] **Step 4: Update legacy start test and cache-bust asset**

Replace the old expectation that a plain story starts `idea` automatically with the new structure-check expectation. Increment the `app.js` query version in `index.html` so Ctrl+F5 is not required to pick up the behavior.

- [ ] **Step 5: Run tests and verify GREEN**

Run: `node --test test/novel-structure-gate.test.mjs test/new-project-workflow.test.mjs`

Expected: all gate and project-switch tests pass.

### Task 4: Chapter Save Eligibility and End-to-End Regression

**Files:**
- Modify: `public/app.js`
- Test: `test/novel-structure-gate.test.mjs`
- Test: `test/single-chapter-auto-save.test.mjs`

- [ ] **Step 1: Write failing eligibility assertions**

Require a single helper:

```js
function isChapterSaveEligible(novelAction = '') {
  return ['writeCurrentChapter', 'nextChapter', 'serialChapters'].includes(novelAction)
    || /^workflow:[^:]+:chapter$/.test(novelAction);
}
```

Assert that `updateChapterSaveDock`, `confirmSaveChapter`, and automatic save refuse ineligible results based on `lastRunResult.input.novelAction`.

- [ ] **Step 2: Run test and verify RED**

Run: `node --test test/novel-structure-gate.test.mjs test/single-chapter-auto-save.test.mjs`

Expected: FAIL because eligibility is not centralized.

- [ ] **Step 3: Implement the guard**

Persist the run input on the result if necessary, hide/disable save confirmation for planning outputs, and guard both manual and automatic save paths. Keep polish and review behavior unchanged.

- [ ] **Step 4: Run full verification**

Run: `npm test`

Expected: all tests pass.

- [ ] **Step 5: Browser verification**

Start the service on an available port, load the serial workspace, and verify desktop/mobile screenshots: no overlap, missing-structure state is readable, only one main gate action is visible, and planning output does not expose chapter save. Check the console for errors.

- [ ] **Step 6: Save point**

Git commit remains unavailable; report exact changed files and verification results instead.
