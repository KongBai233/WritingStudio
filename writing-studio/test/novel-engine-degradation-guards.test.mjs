import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { discoverWritingSkills, loadSelectedWritingSkillInstructions, resolveRunSkillInstructions } from '../lib.mjs';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const discoveredSkills = discoverWritingSkills(homedir(), { projectRoot });
const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function sourceBetween(source, start, end) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0, `missing source marker: ${start}`);
  assert.ok(endIndex > startIndex, `missing source marker: ${end}`);
  return source.slice(startIndex, endIndex);
}

test('skill loading reports requested skills that cannot be found instead of dropping them silently', () => {
  const bundle = loadSelectedWritingSkillInstructions(['long-novel-writer', 'ghost-skill-not-installed'], discoveredSkills);
  assert.deepEqual(bundle.names, ['long-novel-writer']);
  assert.deepEqual(bundle.missing, ['ghost-skill-not-installed']);
  assert.match(bundle.instructions, /--- SKILL: long-novel-writer ---/);

  const fullyLoaded = resolveRunSkillInstructions(['long-novel-writer'], discoveredSkills, {});
  assert.deepEqual(fullyLoaded.missing, []);
});

test('an uninstalled legacy engine surfaces in the missing list for chapter-prose runs', () => {
  const bundle = resolveRunSkillInstructions(['long-novel-writer'], [], {
    isChapterProse: true,
    chapterSkills: ['continuity-guardian', 'chapter-writer-cinematic']
  });
  assert.deepEqual(bundle.names, []);
  assert.deepEqual(bundle.missing, ['long-novel-writer']);
});

test('the run route rejects legacy engine stages without their skill and warns on other missing skills', () => {
  const runRoute = sourceBetween(server, "if (url.pathname === '/api/run' && req.method === 'POST')", 'return serveStatic(req, res);');
  assert.match(runRoute, /if \(legacyWorkflowMatch && skillBundle\.missing\.length\) \{\s*\n\s*return send\(res, 409, \{ error: `缺少当前引擎所需的写作技能/);
  assert.match(runRoute, /const skillWarning = skillBundle\.missing\.length\s*\n?\s*\? `以下选中技能未找到，已在缺少其指令的情况下执行/);
  assert.match(runRoute, /lengthControl,\s*history,\s*skillWarning,/);
  assert.ok(
    runRoute.indexOf('legacyWorkflowMatch && skillBundle.missing.length') < runRoute.indexOf('const prompt ='),
    'the legacy engine skill gate must fire before any model call is prepared'
  );
});

test('the frontend surfaces the server skill warning instead of reporting a clean success', () => {
  assert.match(app, /setStatus\(data\.skillWarning \? `\$\{baseStatus\}。\$\{data\.skillWarning\}` : baseStatus, data\.skillWarning \? 'error' : 'ok'\);/);
});

test('restoring automatic novel creation holds the exclusive execution guard', () => {
  assert.match(
    app,
    /async function restoreAutomaticNovelCreation\([^)]*\) \{[\s\S]{0,600}?runExclusiveNovelExecution\(\(\) => restoreAutomaticNovelCreationUnlocked\(requestedProjectPath, requestedProjectId, expectedProjectEpoch\)\)/,
    'restore must route through runExclusiveNovelExecution so a new serial batch cannot be clobbered mid-restore'
  );
  assert.match(
    app,
    /async function restoreAutomaticNovelCreationUnlocked\([^)]*\) \{\s*\n\s*if \(expectedProjectEpoch !== novelProjectSessionEpoch\) return null;/,
    'the unlocked restore body must keep its leading project-epoch guard'
  );
});

test('the chapter save route compares sourceProjectId case-insensitively like the write-file route', () => {
  const chaptersRoute = sourceBetween(server, "if (url.pathname === '/api/chapters' && req.method === 'POST')", "if (url.pathname === '/api/chapter-polish-input'");
  assert.match(chaptersRoute, /const sourceProjectId = String\(body\.sourceProjectId \|\| ''\)\.trim\(\)\.toLowerCase\(\);/);
  assert.match(chaptersRoute, /if \(!sourceProjectId \|\| sourceProjectId !== owner\.projectId\)/);
});

test('legacy chapter-stage artifacts derive the chapter number from trusted server history', () => {
  const saveArtifact = sourceBetween(app, 'async function saveNovelWorkflowArtifact', 'async function restoreNovelWorkflowArtifacts');
  assert.doesNotMatch(saveArtifact, /chapterNumber:/, 'the browser must not author artifact chapter metadata');
  assert.match(server, /chapterNumber:\s*String\(task\.input\?\.chapterNumber \|\| ''\)/);
});
