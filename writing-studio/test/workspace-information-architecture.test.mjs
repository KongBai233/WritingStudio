import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = [
  readFileSync(new URL('../public/style.css', import.meta.url), 'utf8'),
  readFileSync(new URL('../public/workspace.css', import.meta.url), 'utf8'),
  readFileSync(new URL('../public/workbench-final.css', import.meta.url), 'utf8'),
].join('\n');

assert.match(html, /<main class="appShell">/, 'app should use a shell main element');
assert.match(html, /serial-polish\.css[\s\S]*workbench-final\.css\?v=responsive-workbench-7/, 'final workbench alignment stylesheet should load after page-specific polish styles');
assert.match(html, /<aside class="workbenchSidebar/, 'app should use a left workbench sidebar');
assert.match(html, /class="creationModeSwitcher"[\s\S]*data-workspace-tab="create"[\s\S]*data-workspace-tab="serial"/m, 'left sidebar should group single creation and serial writing as one mode switcher');
assert.match(html, /class="workspaceTabs"[\s\S]*data-workspace-tab="project"[\s\S]*data-workspace-tab="graph"[\s\S]*data-workspace-tab="history"[\s\S]*data-workspace-tab="settings"/m, 'secondary navigation should expose the supporting workspaces');
assert.match(html, /class="workbenchStatusGrid"[\s\S]*id="sidebarApiStatus"[\s\S]*id="sidebarProjectStatus"[\s\S]*id="sidebarSkillsStatus"/m, 'sidebar should summarize API, project, and skill status');

assert.match(appJs, /settings:\s*\{\s*showSections:\s*\['\.ws-settings'\]/m, 'workspace rules should include a settings workspace');
assert.match(appJs, /create:\s*\{\s*showSections:\s*\['\.ws-create'\]/m, 'create workspace should own only create sections');
const createRule = appJs.match(/create:\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
const projectRule = appJs.match(/project:\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
const graphRule = appJs.match(/graph:\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
assert.doesNotMatch(createRule, /ws-project/, 'create workspace should not reuse project sections');
assert.doesNotMatch(projectRule, /ws-create/, 'project memory workspace should not reuse composer sections');
assert.doesNotMatch(graphRule, /ws-create/, 'graph workspace should not reuse composer sections');

assert.match(html, /<section id="composer" class="panel composer ws-create">/m, 'composer should belong only to the create workspace');
assert.match(html, /<section id="projectMemoryPanel" class="panel projectMemoryPanel holoShell ws-project">[\s\S]*id="localPath"[\s\S]*id="projectInfoCard"[\s\S]*id="webnovelBridgeCard"[\s\S]*id="localImportPreview"/m, 'project memory page should own local import, project detection, bridge model, and preview');
assert.match(html, /<section id="graphPanel" class="panel graphPanel holoShell ws-graph">[\s\S]*data-graph-tab="query"[\s\S]*id="webnovelQueryInput"[\s\S]*id="webnovelObsidianVaultPath"/m, 'graph page should own query and Obsidian controls');
assert.match(html, /<section class="panel settings glass ws-settings">[\s\S]*id="modelProfiles"[\s\S]*id="testModelProfile"/m, 'settings page should own API pool controls');
assert.match(html, /<section class="panel skillsPanel ws-settings collapsed" id="skillsPanel">/m, 'settings page should own the skill library');
assert.match(html, /<section id="novelDock" class="panel novelDock holoShell ws-serial">/m, 'serial page should own long novel workflow controls');
assert.match(html, /<section id="historyPanel" class="panel historyPanel holoShell ws-history">/m, 'history page should own history controls');
assert.doesNotMatch(html, /<p class="step">0[1-4]<\/p>/, 'workspace badges should use semantic labels instead of global sequence numbers');
assert.doesNotMatch(html, /<p class="step">(MEM|MAP|NOVA|HIST)<\/p>/, 'workspace badges should not use legacy internal codes');
for (const label of ['API', '创作', '记忆', '图谱', '连载', '技能', '历史', '输出']) {
  assert.match(html, new RegExp(`<p class="step">${label}</p>`), `workspace badges should include ${label}`);
}

assert.match(css, /\.appShell\{[\s\S]*grid-template-columns:280px minmax\(0,1fr\)/m, 'layout should reserve a fixed left navigation column');
assert.match(css, /--app-frame:1600px;--app-gutter:38px/, 'hero and workbench should share a single page frame');
assert.match(css, /\.hero\{[^}]*width:min\(var\(--app-frame\),100%\)!important[\s\S]*padding-left:var\(--app-gutter\)!important[\s\S]*padding-right:var\(--app-gutter\)!important\}/m, 'hero should use the shared frame and gutter');
assert.match(css, /\.appShell\{[^}]*width:min\(var\(--app-frame\),100%\)!important[\s\S]*padding:0 var\(--app-gutter\) 38px!important\}/m, 'workbench shell should align to the same frame and gutter as the hero');
assert.match(css, /\.workspaceMain>\.panel,\.workspaceMain>\.workspace,\.workspaceMain>\.actions\{[^}]*width:100%!important[\s\S]*justify-self:stretch!important\}/m, 'workspace panels should stretch to the full workbench content width');
assert.match(css, /\.workspaceMain>\.settings,\.workspaceMain>\.composer,\.workspaceMain>\.projectMemoryPanel,\.workspaceMain>\.graphPanel,\.workspaceMain>\.novelDock,\.workspaceMain>\.historyPanel,\.workspaceMain>\.skillsPanel,\.workspaceMain>\.resultWorkbench\{grid-column:1\/-1!important\}/m, 'all top-level workspace pages should use the same content column');
assert.match(css, /body\[data-workspace="graph"\] \.graphPanel\.workspaceVisible \.graphSubTabs,[\s\S]*body\[data-workspace="graph"\] \.graphPanel\.workspaceVisible \.graphPane\{[\s\S]*grid-column:1\/-1!important[\s\S]*width:100%!important/m, 'graph page should not keep the older narrow implicit second-column layout');
assert.match(css, /\.step\{[\s\S]*min-width:46px!important[\s\S]*white-space:nowrap!important[\s\S]*letter-spacing:0!important/m, 'semantic step badges should fit short Chinese labels');
assert.match(css, /\.workbenchSidebar\{[\s\S]*position:sticky[\s\S]*top:16px/m, 'left sidebar should stay visible while using the workbench');
assert.match(css, /\.sectionHead\.workspaceHero\{[\s\S]*grid-template-columns:auto minmax\(0,1fr\) auto/m, 'workspace page headers should become compact status strips');
