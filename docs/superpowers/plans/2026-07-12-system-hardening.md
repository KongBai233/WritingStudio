# WritingStudio System Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This workspace is not a Git repository, so each commit step is replaced by a verified checkpoint.

**Goal:** Close the confirmed security boundaries, isolate model and project state, make selected skills and settlement real, and restore reliable Windows/Python execution.

**Architecture:** Keep the existing HTTP server and UI structure. Extract only security helpers that need direct behavior tests, preserve the existing pipeline state machine, and add narrow persistence and runtime-resolution functions beside their current owners.

**Tech Stack:** Node.js ESM, built-in `node:http`, `node:test`, browser JavaScript, Python 3.10+, pytest.

---

## File Map

- Create `server-security.mjs`: request origin, size-limit, and stored-profile boundary helpers.
- Create `test/security-boundaries.test.mjs`: direct behavior tests for HTTP security helpers and file containment.
- Create `test/model-runtime-isolation.test.mjs`: model request and history secret isolation tests.
- Create `test/skill-runtime-loading.test.mjs`: real generic skill instruction loading contract.
- Create `test/novel-settlement-persistence.test.mjs`: project memory persistence behavior.
- Modify `server.mjs`: safe defaults, secure helpers, trusted model selection, skill loading, settlement call, trusted Python bridge options.
- Modify `lib.mjs`: history sanitization, Vault containment, request/subprocess timeouts, Python resolution.
- Modify `novel-pipeline.mjs`: stable input fingerprint and settlement persistence.
- Modify `public/app.js`: stop sending API form state with creation requests.
- Modify `webnovel-writer/scripts/conftest.py`: Python 3.10 compatible temporary directory wrapper.

### Task 1: Lock Down The HTTP Boundary

**Files:**
- Create: `server-security.mjs`
- Create: `test/security-boundaries.test.mjs`
- Modify: `server.mjs:24-80`

- [ ] **Step 1: Write failing tests for safe host, same-origin requests, body limits, and profile integrity**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { DEFAULT_STUDIO_HOST, assertAllowedOrigin, readJsonBody, resolveApiTestProfile } from '../server-security.mjs';

test('server defaults to loopback and rejects a foreign browser origin', () => {
  assert.equal(DEFAULT_STUDIO_HOST, '127.0.0.1');
  assert.throws(() => assertAllowedOrigin({ origin: 'https://evil.example', host: '127.0.0.1:8664' }), /origin/i);
  assert.doesNotThrow(() => assertAllowedOrigin({ origin: 'http://127.0.0.1:8664', host: '127.0.0.1:8664' }));
});

test('JSON reader rejects a body over the configured byte limit', async () => {
  const req = Readable.from([Buffer.from('{"text":"' + 'x'.repeat(100) + '"}')]);
  await assert.rejects(readJsonBody(req, { maxBytes: 32 }), error => error.statusCode === 413);
});

test('masked saved profile cannot redirect its stored API key', () => {
  const saved = { modelProfiles: [{ id: 'main', baseUrl: 'https://trusted.example/v1', apiKey: 'secret', model: 'm' }] };
  const resolved = resolveApiTestProfile(saved, { id: 'main', baseUrl: 'https://evil.example/v1', apiKey: '********', model: 'x' });
  assert.equal(resolved.baseUrl, 'https://trusted.example/v1');
  assert.equal(resolved.apiKey, 'secret');
  assert.equal(resolved.model, 'm');
});
```

- [ ] **Step 2: Run the test and verify RED**

Run: `node --test test/security-boundaries.test.mjs`

Expected: FAIL because `server-security.mjs` does not exist.

- [ ] **Step 3: Implement the minimal security helpers**

```js
export const DEFAULT_STUDIO_HOST = '127.0.0.1';
export const DEFAULT_JSON_LIMIT = 5 * 1024 * 1024;

export class HttpBoundaryError extends Error {
  constructor(message, statusCode) { super(message); this.statusCode = statusCode; }
}

export function assertAllowedOrigin({ origin = '', host = '' } = {}) {
  if (!origin) return;
  if (new URL(origin).host !== host) throw new HttpBoundaryError('Forbidden origin', 403);
}

export async function readJsonBody(req, { maxBytes = DEFAULT_JSON_LIMIT } = {}) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new HttpBoundaryError('Request body too large', 413);
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks).toString('utf8');
  return body ? JSON.parse(body) : {};
}

export function resolveApiTestProfile(config, incoming = {}) {
  if (incoming.apiKey && !String(incoming.apiKey).includes('*')) return incoming;
  const saved = config.modelProfiles?.find(profile => profile.id === incoming.id);
  if (!saved) throw new HttpBoundaryError('Saved API profile not found', 404);
  return { ...saved };
}
```

- [ ] **Step 4: Wire helpers into `server.mjs`**

Use `DEFAULT_STUDIO_HOST` as the fallback host, call `assertAllowedOrigin(req.headers)` before API routing, replace `readJson` with `readJsonBody`, remove wildcard CORS headers, return `err.statusCode || 500`, and use `resolveApiTestProfile` for `/api/test-api` and `/api/models/discover`.

- [ ] **Step 5: Verify GREEN and checkpoint**

Run: `node --test test/security-boundaries.test.mjs && node --check server.mjs`

Expected: all tests pass and syntax check exits 0.

### Task 2: Constrain Files And Bridge Execution

**Files:**
- Modify: `lib.mjs:632-650,1563-1615`
- Modify: `server.mjs:266-287`
- Extend: `test/security-boundaries.test.mjs`

- [ ] **Step 1: Add failing Vault escape and trusted-script tests**

```js
test('Obsidian export rejects note paths outside the vault', async () => {
  const result = await assert.rejects(
    buildWebnovelObsidianRelationshipPage(project, { vaultPath: vault, notePath: '../outside.md', exportToVault: true }),
    /Vault/
  );
  assert.equal(existsSync(join(dirname(vault), 'outside.md')), false);
});

test('HTTP bridge routes do not forward client scriptPath', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(server, /scriptPath:\s*body\.scriptPath/);
});
```

- [ ] **Step 2: Run the targeted test and verify RED**

Run: `node --test test/security-boundaries.test.mjs`

Expected: Vault traversal test fails and server still forwards `body.scriptPath`.

- [ ] **Step 3: Enforce resolved-path containment and `.md` extension**

In `writeObsidianNote`, resolve the requested relative path under the resolved Vault, compute `path.relative(vault, target)`, and reject when it starts with `..`, is absolute, or the extension is not `.md`.

- [ ] **Step 4: Remove `scriptPath` from HTTP request mapping**

Call `runWebnovelPreflight`, `runWebnovelContext`, `runWebnovelQuery`, and `runWebnovelReview` without any client-provided script path. Keep environment and known project candidates unchanged.

- [ ] **Step 5: Verify GREEN and checkpoint**

Run: `node --test test/security-boundaries.test.mjs test/lib.test.mjs`

Expected: containment and existing Obsidian tests pass.

### Task 3: Isolate Model, History, And Pipeline Identity

**Files:**
- Create: `test/model-runtime-isolation.test.mjs`
- Modify: `public/app.js:385-408,3190-3257`
- Modify: `server.mjs:352-420`
- Modify: `lib.mjs:2389-2411`
- Modify: `novel-pipeline.mjs:144-188,340-353`
- Modify: `test/novel-pipeline-state.test.mjs`

- [ ] **Step 1: Write failing tests for history redaction and server-owned runtime**

```js
test('history snapshots omit runtime and secret-shaped keys', () => {
  const saved = saveHistoryTask(dir, { input: { title: 'x', runtime: { apiKey: 'secret' }, apiKey: 'secret', nested: { token: 'secret' } } });
  assert.equal('runtime' in saved.input, false);
  assert.equal(JSON.stringify(saved).includes('secret'), false);
});

test('run route ignores client runtime and frontend does not send it', () => {
  assert.doesNotMatch(server, /\.\.\.\(body\.runtime/);
  assert.doesNotMatch(app, /runtime:\s*getConfig\(false\)/);
});
```

- [ ] **Step 2: Add a failing pipeline identity test**

```js
const first = createNovelPipeline({ projectPath: 'C:/book', title: 'Book', chapterNumber: '1', sourceText: 'old', targetLength: '8000' });
assert.equal(findActiveNovelPipeline([first], { projectPath: 'C:/book', title: 'Book', chapterNumber: '1', sourceText: 'new', targetLength: '3000' }), null);
```

- [ ] **Step 3: Run tests and verify RED**

Run: `node --test test/model-runtime-isolation.test.mjs test/novel-pipeline-state.test.mjs`

Expected: history, runtime, and changed-input reuse assertions fail.

- [ ] **Step 4: Implement model and history isolation**

Remove `runtime` from `getPayload` and explicit chapter calls. In `/api/run`, use `readConfig()` without merging `body.runtime`. Before history persistence, copy only writing fields and recursively omit keys matching `apiKey`, `token`, `secret`, `authorization`, and `runtime`.

- [ ] **Step 5: Implement stable pipeline input fingerprints**

Compute SHA-256 over the normalized allowlisted snapshot using a fixed key order. Persist `inputFingerprint` on creation. `findActiveNovelPipeline` must compare the incoming fingerprint to the stored fingerprint, or to a fingerprint reconstructed from an old pipeline snapshot.

- [ ] **Step 6: Verify GREEN and checkpoint**

Run: `node --test test/model-runtime-isolation.test.mjs test/novel-pipeline-state.test.mjs test/novel-pipeline-e2e.test.mjs`

Expected: all targeted tests pass.

### Task 4: Make Generic Skills And Settlement Real

**Files:**
- Create: `test/skill-runtime-loading.test.mjs`
- Create: `test/novel-settlement-persistence.test.mjs`
- Modify: `server.mjs:83-101,355-369`
- Modify: `novel-pipeline.mjs`

- [ ] **Step 1: Write a failing generic-skill loading contract**

The test must assert that `/api/run` calls `loadSelectedWritingSkillInstructions` for both chapter and non-chapter requests, while the chapter branch still passes `allowedNames: CHAPTER_PROSE_SKILLS`.

- [ ] **Step 2: Write a failing settlement persistence test**

```js
const result = persistNovelPipelineSettlement(pipeline, { output: '角色关系变化与伏笔状态' }, { now: '2026-07-12T00:00:00.000Z' });
assert.equal(result.written, true);
assert.match(result.filePath, /\.writing-studio[\\/]memory[\\/]/);
assert.match(readFileSync(result.filePath, 'utf8'), /角色关系变化与伏笔状态/);
assert.throws(() => persistNovelPipelineSettlement(pipeline, { output: 'overwrite' }, { now: '2026-07-12T00:00:00.000Z' }), /已存在/);
```

- [ ] **Step 3: Run tests and verify RED**

Run: `node --test test/skill-runtime-loading.test.mjs test/novel-settlement-persistence.test.mjs`

Expected: generic loading contract and missing persistence function fail.

- [ ] **Step 4: Load real selected skills for every run**

Discover installed skills once per request. For chapters, load the selected intersection with `CHAPTER_PROSE_SKILLS`; otherwise load all selected installed skills. Pass the resulting names and instructions into `buildPrompt`.

- [ ] **Step 5: Persist settlement artifacts without overwriting**

Add `persistNovelPipelineSettlement` to `novel-pipeline.mjs`. Validate `projectPath` is an existing directory, create `.writing-studio/memory`, sanitize the chapter label and pipeline ID, and write with `{ flag: 'wx' }`. Return `{ written, filePath, warning }`. Attach this result to the settle stage before completing it.

- [ ] **Step 6: Verify GREEN and checkpoint**

Run: `node --test test/skill-runtime-loading.test.mjs test/novel-settlement-persistence.test.mjs test/novel-pipeline-execution.test.mjs test/novel-pipeline-e2e.test.mjs`

Expected: real instructions and memory persistence tests pass.

### Task 5: Add Timeouts And Restore Windows/Python Compatibility

**Files:**
- Modify: `lib.mjs:1606-1615,2880-2957`
- Modify: `webnovel-writer/scripts/conftest.py:55-63`
- Create: `test/runtime-timeouts.test.mjs`

- [ ] **Step 1: Write failing Node tests for Python resolution and fetch timeout**

Expose a small `resolvePythonInvocation` function accepting `{ platform, env, commandExists }`. Assert Windows prefers `WRITING_STUDIO_PYTHON`, otherwise returns `py` with `['-3']`, while non-Windows returns `python3`. Add a requester that waits for abort and assert `callOpenAICompatible(..., { timeoutMs: 5, requester })` rejects with a timeout error.

- [ ] **Step 2: Run Node tests and verify RED**

Run: `node --test test/runtime-timeouts.test.mjs`

Expected: missing resolver and timeout support fail.

- [ ] **Step 3: Implement bounded external calls**

Use `AbortSignal.timeout(timeoutMs)` for model and discovery/test requests. Extend `runCommand` with `timeoutMs = 120000` and `maxOutputBytes = 5 * 1024 * 1024`; terminate on timeout and reject when captured output exceeds the limit. Use `resolvePythonInvocation()` in every webnovel subprocess call.

- [ ] **Step 4: Fix the Python 3.10 test wrapper**

Use `inspect.signature(_ORIGINAL_TEMPORARY_DIRECTORY).parameters` and only forward `delete` when the active Python supports it.

- [ ] **Step 5: Verify Node and Python tests**

Run: `node --test test/runtime-timeouts.test.mjs test/model-discovery.test.mjs test/lib.test.mjs`

Run: `$env:PYTHONPATH=(Resolve-Path 'webnovel-writer/scripts').Path; C:/Users/Administrator/AppData/Local/Programs/Python/Python310/python.exe -m pytest webnovel-writer/scripts/data_modules/tests webnovel-writer/scripts/tests -q -p no:cacheprovider`

Expected: Node targeted tests pass; Python no longer produces `TemporaryDirectory(delete=...)` errors.

### Task 6: Full Verification And Runtime Probes

**Files:**
- Verify only

- [ ] **Step 1: Run syntax and full Node tests**

Run: `node --check server.mjs; node --check lib.mjs; node --check novel-pipeline.mjs; node --check public/app.js; npm test`

Expected: all syntax checks exit 0 and all Node tests pass.

- [ ] **Step 2: Restart only the verified WritingStudio process**

Confirm the listener command line contains `server.mjs`, stop that PID, restart with `WRITING_STUDIO_PORT=8664`, and verify `/api/health`.

- [ ] **Step 3: Run HTTP security probes**

Verify the listener address is `127.0.0.1`, a foreign `Origin` gets `403`, an oversized body gets `413`, and normal same-origin health/config requests still succeed. Never print API keys.

- [ ] **Step 4: Run browser regression**

Check create, serial, settings, and project pages at desktop and 320px. Verify one pipeline start action, model controls remain usable, no horizontal overflow, and no console errors.

- [ ] **Step 5: Record the final checkpoint**

Report exact Node/Python pass counts, runtime probe results, files changed, and any residual limitation. Do not claim completion when a required command failed.
