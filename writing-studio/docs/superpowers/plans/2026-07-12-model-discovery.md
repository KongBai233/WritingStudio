# API Model Discovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Detect models exposed by an OpenAI-compatible Base URL and API Key, let the user search and select one, and require the existing save action before it becomes active.

**Architecture:** Add one read-only discovery helper and API route that reuse existing masked-key resolution and error formatting. Add transient browser state for detected model IDs; selection only writes the existing Model input, so persistence and primary-model switching remain owned by the existing save endpoint.

**Tech Stack:** Node.js ESM, built-in Fetch API, browser JavaScript, existing HTML/CSS, Node test runner.

---

### Task 1: Model Discovery Service

**Files:**
- Modify: lib.mjs
- Modify: server.mjs
- Test: test/lib.test.mjs
- Create: test/model-discovery.test.mjs

- [ ] **Step 1: Write failing helper tests**

Test discoverOpenAICompatibleModels with a fake requester returning data entries gpt-z, gpt-a, duplicate gpt-a, and an empty ID. Require the result gpt-a then gpt-z; verify GET https://example.test/v1/models with Bearer authorization; verify Model is not required; verify empty responses and 401/403/404 return safe Chinese errors without echoing the key.

- [ ] **Step 2: Run the helper test and verify RED**

Run: node --test --test-name-pattern="discoverOpenAICompatibleModels" test/lib.test.mjs

Expected: FAIL because the export does not exist.

- [ ] **Step 3: Implement the helper**

Add the exported async function discoverOpenAICompatibleModels accepting connection values and an optional requester. Normalize one trailing slash, call /models, parse data[].id, trim, deduplicate and locale-sort. Reuse formatLLMApiError for general failures and provide explicit 401/403/404 messages.

- [ ] **Step 4: Run helper tests and verify GREEN**

Run: node --test --test-name-pattern="discoverOpenAICompatibleModels" test/lib.test.mjs

Expected: all matching tests pass.

- [ ] **Step 5: Write failing route assertions**

Require POST /api/models/discover to merge masked profile secrets through mergeMaskedProfileSecrets, call the helper, and return a models array.

- [ ] **Step 6: Run route test and verify RED**

Run: node --test test/model-discovery.test.mjs

Expected: FAIL because the route does not exist.

- [ ] **Step 7: Implement the route and verify GREEN**

Import the helper in server.mjs, resolve the profile from the request body, and return only discovered model IDs. Run the route contract test again.

### Task 2: Detection, Search, and Selection UI

**Files:**
- Modify: public/index.html
- Modify: public/app.js
- Modify: public/style.css
- Test: test/model-discovery.test.mjs

- [ ] **Step 1: Write failing UI contract assertions**

Require controls named discoverModels, modelDiscoveryPanel, modelSearch, and modelDiscoveryList. Require discoverModels to call /api/models/discover, selectDiscoveredModel to update only the Model input, and connection/profile changes to call clearDiscoveredModels.

- [ ] **Step 2: Run UI test and verify RED**

Run: node --test test/model-discovery.test.mjs

Expected: FAIL on missing controls and functions.

- [ ] **Step 3: Implement the compact inline UI**

Place the detect button beside the existing Model input. Render a hidden panel beneath it with result count, search input, and native buttons for each model. Use escaped labels, keyboard-accessible buttons, a fixed maximum list height, and existing cyan/green visual tokens.

- [ ] **Step 4: Implement transient state**

Keep two simple variables: discoveredModels as an array and discoveredModelQuery as a string. Detection never calls /api/config. Selecting a result sets the Model input and “待保存” status only. Editing Base URL/API Key, starting a new profile, or loading another profile clears the list.

- [ ] **Step 5: Cache-bust assets and verify GREEN**

Increment the app.js and style.css query versions and run:

node --test test/model-discovery.test.mjs test/model-profile-interaction.test.mjs test/model-editor-state.test.mjs

Expected: all tests pass.

### Task 3: Full and Browser Verification

**Files:**
- Test: all tests

- [ ] **Step 1: Run the complete test suite**

Run: npm test

Expected: all tests pass.

- [ ] **Step 2: Verify the configured API in a real browser**

At http://127.0.0.1:8664/#settings, load the saved Agnes profile, click “检测模型”, verify a non-empty searchable list or an explicit provider error, select a model, and verify no configuration save request occurs until “保存 API 配置” is clicked.

- [ ] **Step 3: Verify responsive layout**

Check 1440px and 390px widths: the Model input and button stay within the editor, the result list scrolls, text does not overlap, and the page has no horizontal overflow.

- [ ] **Step 4: Save point**

The workspace has an empty .git directory rather than a valid repository, so report changed files and verification evidence instead of creating a commit.
