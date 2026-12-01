import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const serialCss = readFileSync(new URL('../public/serial-polish.css', import.meta.url), 'utf8');
const autoSaveHandler = appJs.slice(
  appJs.indexOf('async function handleSingleChapterAutoSave'),
  appJs.indexOf('async function continueSerialAfterDecision')
);

assert.match(indexHtml, /id="singleChapterAutoSave"/, 'serial workspace should render single chapter auto save toggle');
assert.match(indexHtml, /单章创作后自动保存到本地/, 'toggle should have clear chinese label');
assert.match(appJs, /const autoSaveEnabled = \$\('singleChapterAutoSave'\)\?\.checked;/, 'app should read single chapter auto save toggle state');
assert.doesNotMatch(autoSaveHandler, /chapterSaveRoot/, 'single chapter auto save should use the server default directory when no custom root is selected');
assert.match(appJs, /await handleSingleChapterAutoSave\(result, action\);/, 'novel action should trigger single chapter auto save handler');
assert.match(appJs, /selectedNovelEngine === 'automatic'[\s\S]*handleSingleChapterAutoSave\(result, 'writeCurrentChapter'\)/, 'the promoted automatic engine should honor the same auto save toggle');
assert.match(appJs, /if \(\$\('singleChapterAutoSave'\)\) \$\('singleChapterAutoSave'\)\.addEventListener\('change', \(\) => updateChapterSaveDock\(\)\);/, 'toggle should refresh save dock status when changed');
assert.match(appJs, /saveSerialState\(\)[\s\S]*writingStudio\.serialState/, 'continuous chapter progress should be persisted for refresh recovery');
assert.match(appJs, /restoreSerialState\(expectedProjectPath, expectedProjectId\)/, 'continuous chapter progress should restore only for its verified project UUID at startup');
assert.doesNotMatch(appJs, /async function runChapterAutoPolishAndSave[\s\S]{0,1200}runWithPayload\(/, 'the automatic skill chain revision should not be polished a second time outside the chain');
assert.match(serialCss, /body\[data-workspace="serial"\] \.singleChapterAutoOption\{/, 'serial polish css should style the new toggle');
