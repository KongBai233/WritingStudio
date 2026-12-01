# New Project Workflow Isolation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Isolate project state, automatically mount imported story material, and route new stories through preparation stages before chapter writing.

**Architecture:** Keep the current DOM-driven workflow and add small project-session helpers in `public/app.js`. Route `startNovel` to an existing staged workflow, keep direct chapter writing as a separate action, and reuse one local-import block builder for automatic and manual mounting.

**Tech Stack:** Browser JavaScript, static HTML, Node.js built-in test runner.

---

### Task 1: Lock project isolation and automatic context mounting

**Files:**
- Create: `test/new-project-workflow.test.mjs`
- Modify: `public/app.js`

- [ ] Add failing assertions requiring `resetProjectSessionState`, a different-path check, a shared `buildLocalImportBlock`, and automatic replacement of `sourceText` after successful local reading.
- [ ] Run `node --test test\new-project-workflow.test.mjs` and confirm it fails because these behaviors do not exist.
- [ ] Implement the helpers and call them only after a different path has been read successfully.
- [ ] Re-run the focused test and confirm it passes.

### Task 2: Route start, direct chapter, and next chapter actions

**Files:**
- Modify: `test/new-project-workflow.test.mjs`
- Modify: `public/app.js`
- Modify: `public/index.html`
- Modify: `lib.mjs`

- [ ] Add failing assertions requiring `startNovel` to call a preparation-stage resolver, the top “写当前章节” button to use `writeCurrentChapter`, and `nextChapter` to mount the current output before running.
- [ ] Run the focused test and confirm it fails on the old direct `startNovel` implementation.
- [ ] Implement `resolveNovelStartWorkflow`, route new stories to generator `idea`, route empty recognized projects to writer preparation, and preserve direct chapter writing through `writeCurrentChapter`.
- [ ] Add `writeCurrentChapter` to the prompt action label and append the current output before `nextChapter` requests.
- [ ] Update the `app.js` cache version in `public/index.html` and affected cache-version tests.
- [ ] Re-run focused workflow tests and confirm they pass.

### Task 3: Verify the complete workflow

**Files:**
- Test: `test/new-project-workflow.test.mjs`
- Test: existing files under `test/`

- [ ] Run `node --check public\app.js` and `node --check lib.mjs`.
- [ ] Run `npm test` and require zero failures.
- [ ] Restart the service on port 8664.
- [ ] In a real browser, read a new story-setting file and verify `sourceText` is populated, `startNovel` routes to the preparation stage, `writeCurrentChapter` remains direct, and no console errors are introduced.

The workspace is not a Git repository, so commit and worktree steps are intentionally omitted.
