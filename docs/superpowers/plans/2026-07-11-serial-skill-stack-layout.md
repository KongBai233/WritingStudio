# Serial Skill Stack Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the crowded six-column serial skill chain with a responsive 3x2 grid and compact long skill lists without changing workflow behavior.

**Architecture:** Keep the shared pipeline renderer, but enable compact chip output only when its mount is `serialSkillOrchestrationFlow`. Keep all layout changes scoped under `body[data-workspace="serial"]` so the settings pipeline remains unchanged.

**Tech Stack:** Static HTML, browser JavaScript, CSS Grid, Node.js built-in test runner.

---

### Task 1: Add layout and compact-rendering regression coverage

**Files:**
- Modify: `test/serial-skill-orchestration-cleanup.test.mjs`

- [ ] **Step 1: Add failing assertions**

Add assertions requiring the serial renderer to identify compact mode, render an overflow chip with a title containing omitted skills, use three desktop columns and two medium-width columns, and load new CSS/JS cache versions.

```js
assert.match(appJs, /const compact = mount\.id === 'serialSkillOrchestrationFlow'/);
assert.match(appJs, /skillStageChipMore[\s\S]*hiddenSkills\.join\(' \/ '\)/);
assert.match(serialCss, /\.serialSkillOrchestrationFlow\{[\s\S]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
assert.match(serialCss, /@media \(max-width:1180px\)[\s\S]*\.serialSkillOrchestrationFlow\{[\s\S]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
assert.match(html, /serial-polish\.css\?v=legacy-ui-8/);
assert.match(html, /app\.js\?v=serial-skill-layout-1/);
```

- [ ] **Step 2: Verify the focused test fails**

Run: `node --test test\serial-skill-orchestration-cleanup.test.mjs`

Expected: FAIL because the renderer and grid still use the old six-column layout.

### Task 2: Implement the compact 3x2 serial pipeline

**Files:**
- Modify: `public/app.js:1277`
- Modify: `public/serial-polish.css:81`
- Modify: `public/index.html:15`
- Modify: `public/index.html:722`

- [ ] **Step 1: Compact only the serial mount**

In `renderSkillOrchestrationMount`, define `compact` from the mount id, show at most two normal chips in compact mode, and append one `skillStageChipMore` element when skills remain. Its `title` contains every omitted skill name so the full information remains reachable.

```js
const compact = mount.id === 'serialSkillOrchestrationFlow';
const visibleSkills = compact ? stage.skills.slice(0, 2) : stage.skills;
const hiddenSkills = compact ? stage.skills.slice(2) : [];
const chips = visibleSkills.map(name => renderChip(name)).join('');
const moreChip = hiddenSkills.length
  ? `<span class="skillStageChip skillStageChipMore" title="${escapeHtml(hiddenSkills.join(' / '))}">+${hiddenSkills.length}</span>`
  : '';
```

- [ ] **Step 2: Apply the responsive grid**

Change the serial flow to three columns by default, two columns at 1180px and below, and one column at 720px and below. Style `.skillStageChipMore` as a quiet count indicator.

```css
body[data-workspace="serial"] .serialSkillOrchestrationFlow{
  grid-template-columns:repeat(3,minmax(0,1fr));
}
body[data-workspace="serial"] .serialSkillOrchestrationFlow .skillStageChipMore{
  border-style:dashed;
  color:#9fb4ca;
}
@media (max-width:1180px){
  body[data-workspace="serial"] .serialSkillOrchestrationFlow{
    grid-template-columns:repeat(2,minmax(0,1fr));
  }
}
@media (max-width:720px){
  body[data-workspace="serial"] .serialSkillOrchestrationFlow{
    grid-template-columns:1fr;
  }
}
```

- [ ] **Step 3: Bust browser caches**

Update the stylesheet URL to `serial-polish.css?v=legacy-ui-8` and the script URL to `app.js?v=serial-skill-layout-1`.

- [ ] **Step 4: Verify focused tests pass**

Run: `node --test test\serial-skill-orchestration-cleanup.test.mjs test\fiction-skill-defaults.test.mjs`

Expected: both test files pass after updating any cache-version expectation affected by the new script URL.

### Task 3: Verify behavior and layout

**Files:**
- Test: all files under `test/`

- [ ] **Step 1: Run static verification**

Run: `node --check public\app.js`

Expected: exit code 0.

- [ ] **Step 2: Run the complete suite**

Run: `npm test`

Expected: all tests pass.

- [ ] **Step 3: Inspect real browser layouts**

Open `http://127.0.0.1:8664/#serial` at 1440x1000, 1024x900 and 390x844. Verify the stage grid is respectively three, two and one columns; chip text does not overlap; actions and the execution panel remain usable.

- [ ] **Step 4: Check console output**

Confirm the page produces no new browser errors or warnings while switching to the serial workspace.

The workspace is not a Git repository, so commit steps are intentionally omitted.
