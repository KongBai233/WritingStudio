import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const lib = readFileSync(new URL('../lib.mjs', import.meta.url), 'utf8');

assert.match(app, /function resetProjectSessionState\(/, 'switching projects should have one explicit session reset');
assert.match(app, /function resetProjectSessionState\([\s\S]*clearSerialExecutionState\(\)/, 'project reset should stop and clear old continuous chapter state');
const resetProjectSession = app.slice(
  app.indexOf('function resetProjectSessionState'),
  app.indexOf('function buildLocalImportBlock')
);
assert.match(
  resetProjectSession,
  /'chapterSaveRoot'[\s\S]*if \(\$\(fieldId\)\) \$\(fieldId\)\.value = ''/,
  'a new project must not inherit the previous project save directory'
);
assert.ok(
  resetProjectSession.indexOf('currentNovelPipeline = null') < resetProjectSession.indexOf('renderRealNovelPipeline()'),
  'the cleared pipeline must be rendered after the old pipeline is detached'
);
assert.match(
  app,
  /function handleLocalPathIdentityChange\([\s\S]*normalizeNovelProjectPath\([\s\S]*resetProjectSessionState\(\)/,
  'editing the project path should invalidate old content immediately instead of waiting for the read request'
);
assert.match(app, /\$\('localPath'\)\.addEventListener\('input', handleLocalPathIdentityChange\)/);
assert.match(app, /state\.artifacts = \{\}/, 'project reset should clear old workflow artifacts');
assert.match(resetProjectSession, /'sourceText'[\s\S]*'output'/, 'project reset should clear old model input and output');
const readLocalPath = app.slice(app.indexOf('async function readLocalPath'), app.indexOf('function supportsNovelCapability'));
assert.match(
  readLocalPath,
  /const projectChanged = normalizedInputPath !== lastDetectedLocalPath/,
  'project recovery must use a defined path-change flag'
);
assert.ok(
  readLocalPath.indexOf('if (shouldResetSession) resetProjectSessionState()') < readLocalPath.indexOf("await api('/api/read-local'"),
  'a project switch must clear the previous session before the new path request starts'
);
assert.match(readLocalPath, /const readEpoch = \+\+novelProjectSessionEpoch/);
assert.match(
  readLocalPath,
  /await api\('\/api\/read-local'[\s\S]*readEpoch !== novelProjectSessionEpoch[\s\S]*return null[\s\S]*localImportResult = result/,
  'a late response from an older project read must be ignored before it can replace project context'
);
assert.match(
  readLocalPath,
  /try \{[\s\S]*await restoreAutomaticNovelCreation\(loadedProjectIdentity, loadedProjectId, readEpoch\)[\s\S]*\} catch \(recoveryError\) \{[\s\S]*项目已读取，但任务恢复失败/,
  'a scoped recovery failure must not discard a successfully loaded project'
);
assert.match(app, /function buildLocalImportBlock\(result = \{\}, options = \{\}\)/, 'automatic and manual local mounting should share one source block builder');
assert.match(app, /selectLocalImportContent\(result, options\)/, 'all novel projects should prefer settings and outlines over generated chapter files');
assert.match(app, /buildLocalImportBlock\(localImportResult, \{ includeAll: true \}\)/, 'manual append or replace should still allow importing every local file');
assert.match(
  readLocalPath,
  /\$\('sourceText'\)\.value = mountLocalImportContext\(\$\('sourceText'\)\.value, buildLocalImportBlock\(result\), 'read'\)/,
  'rereading the same project should replace stale source context with one fresh local block'
);
const applyLocalImport = app.slice(app.indexOf("function applyLocalImport(mode='append')"), app.indexOf('function historyApiPath'));
assert.match(
  applyLocalImport,
  /mountLocalImportContext\(\$\('sourceText'\)\.value, block, mode\)/,
  'manual local mounting should use the same idempotent context helper'
);

assert.match(app, /async function checkNovelStructure\(/, 'legacy structure controls should still be available');
assert.match(app, /automaticNovelActions = \['startNovel', 'writeCurrentChapter', 'nextChapter', 'serialChapters'\]/, 'start novel should use the automatic real skill pipeline');
assert.match(html, /id="novelExecutionRouter"[\s\S]*id="realNovelPipelinePrimaryAction"[^>]*>写单章<\/button>/, 'the shared router should expose a concise automatic-pipeline action by default');
assert.doesNotMatch(html, /id="serialSkillOrchestration"[\s\S]*data-novel-action="writeCurrentChapter">写当前章节<\/button>/, 'the promoted pipeline should not expose a preparation bypass');
assert.match(app, /writeCurrentChapter: \{ taskType: 'create'/, 'direct chapter writing should remain available as an explicit action');
assert.match(lib, /writeCurrentChapter: '写当前章节'/, 'the prompt should label explicit direct chapter writing');
assert.match(app, /function mountPreviousChapterForNextAction\(/, 'next chapter should have a dedicated previous-output handoff');
assert.match(app, /currentNovelPipeline = null;[\s\S]*sessionStorage\.removeItem\('writingStudio\.realNovelPipelineId'\)/, 'switching projects should detach the previous persisted pipeline from the current tab');
assert.match(app, /mountPreviousChapterForNextAction\(action\)[\s\S]*advanceChapterForNextAction\(action\)[\s\S]*createRealNovelPipeline\(/, 'previous output should be mounted before the next automatic chapter pipeline');
assert.match(html, /app\.js\?v=model-discovery-1/, 'the page should cache-bust the structure gate code');
