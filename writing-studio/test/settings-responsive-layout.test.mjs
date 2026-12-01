import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = [
  readFileSync(new URL('../public/style.css', import.meta.url), 'utf8'),
  readFileSync(new URL('../public/workspace.css', import.meta.url), 'utf8'),
  readFileSync(new URL('../public/workbench-final.css', import.meta.url), 'utf8'),
].join('\n');

test('workspace routes replace the promotional hero with a compact top bar', () => {
  assert.match(
    css,
    /body\[data-workspace\] \.heroGrid\{[^}]*display:none!important/,
    'active workspace routes should remove the promotional hero content',
  );
  assert.match(
    css,
    /body\[data-workspace\] \.hero\{[^}]*padding-top:[^;}]+!important[^}]*padding-bottom:[^;}]+!important/,
    'active workspace routes should keep only compact top-bar spacing',
  );
});

test('desktop workbench rail fills the workspace height', () => {
  assert.match(
    css,
    /@media \(min-width:1081px\)\{[\s\S]*?\.appShell\{[^}]*align-items:stretch!important[\s\S]*?\.workbenchSidebar\{[^}]*(?:height:100%|align-self:stretch)[^}]*\}/,
    'desktop sidebar rail should stretch with the main workspace instead of leaving a blank lower-left area',
  );
});

test('desktop settings uses two API columns only while the editor is open', () => {
  assert.match(
    css,
    /@media \(min-width:1320px\)\{[\s\S]*?body\[data-workspace="settings"\] \.settings\.workspaceVisible \.modelWorkspace:has\(\.modelEditorAdvanced\[open\]\)\{[^}]*grid-template-columns:minmax\([^,]+,[^)]+\) minmax\([^,]+,[^)]+\)!important/,
    'desktop settings should place the API list and open connection editor in two columns without reserving an empty column while closed',
  );
});

test('mobile workbench compacts the top bar and navigation', () => {
  assert.match(
    css,
    /@media \(max-width:720px\)\{[\s\S]*?body\[data-workspace\] \.topbar\{[^}]*(?:min-height|height|padding):[^;}]+!important/,
    'mobile routes should explicitly reduce the top-bar footprint',
  );
  assert.match(
    css,
    /@media \(max-width:720px\)\{[\s\S]*?\.workbenchSidebar \.workspaceTabs\{[^}]*grid-template-columns:repeat\((?:2|4),minmax\(0,1fr\)\)!important[^}]*\}/,
    'mobile supporting navigation should use a compact grid instead of one full-width row per item',
  );
  assert.match(
    css,
    /@media \(max-width:720px\)\{[\s\S]*?\.workbenchBrand\{[^}]*display:none!important[\s\S]*?\.workbenchStatusGrid\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)!important/,
    'mobile sidebar should remove duplicate branding and keep the three status values in one compact row',
  );
});

test('mobile settings stacks the API list and editor', () => {
  assert.match(
    css,
    /@media \(max-width:720px\)\{[\s\S]*?body\[data-workspace="settings"\] \.settings\.workspaceVisible \.modelWorkspace:has\(\.modelEditorAdvanced\[open\]\)\{[^}]*grid-template-columns:1fr!important/,
    'mobile API settings should stack into one readable column even while the editor is open',
  );
  assert.match(
    css,
    /@media \(max-width:480px\)\{[\s\S]*?\.modelCurrentCard\{[^}]*grid-template-columns:1fr!important[\s\S]*?\.modelProfile\{[^}]*grid-template-columns:1fr!important/,
    'very narrow API cards should stack their text and tools instead of squeezing names into a vertical strip',
  );
});
