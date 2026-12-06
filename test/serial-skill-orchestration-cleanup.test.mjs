import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const serialCss = readFileSync(new URL('../public/serial-polish.css', import.meta.url), 'utf8');

assert.match(html, /id="serialSkillOrchestration"/, 'serial page should promote one default long-webnovel skill chain');
assert.match(html, /id="serialSkillOrchestrationFlow"/, 'serial page should have a pipeline mount instead of a flat skill chip rail');
assert.match(html, /id="novelExecutionRouter"[\s\S]*id="realNovelPipelinePrimaryAction"[\s\S]*id="serialSkillOrchestration"[\s\S]*选中主链技能/m, 'the shared execution router should stay separate from merely selecting skill checkboxes');

for (const label of ['立项', '架构', '章纲', '写章', '审查', '返修', '沉淀']) {
  assert.match(appJs, new RegExp(`label:\\s*'${label}'`), `${label} should remain part of the default fiction pipeline`);
}

for (const skill of ['webnovel-init', 'webnovel-plan', 'chapter-writer-cinematic', 'continuity-guardian', 'webnovel-review', 'webnovel-learn']) {
  assert.match(appJs, new RegExp(`'${skill}'`), `${skill} should remain in the curated novel skill stack`);
}

assert.doesNotMatch(html, /id="fictionSkillRail"/, 'serial page should not keep a second prominent flat skill rail');
assert.doesNotMatch(html, /Project Fiction Skills/, 'serial page should not duplicate the skill stack as a separate rail');
assert.match(html, /class="novelWorkflowLegacyDisclosure"[\s\S]*引擎阶段与高级控制[\s\S]*long-novel-writer \/ long-novel-generator/m, 'legacy engine details should remain behind an advanced disclosure');
assert.match(appJs, /renderSkillOrchestrationMount\(mount\)/, 'fiction pipeline rendering should be reusable for settings and serial page');
assert.match(appJs, /serialSkillOrchestrationFlow/, 'skill loading should refresh the serial-page pipeline');
assert.match(appJs, /const compact = mount\.id === 'serialSkillOrchestrationFlow'/, 'serial pipeline should use compact chip rendering without changing the settings pipeline');
assert.match(appJs, /skillStageChipMore[\s\S]*hiddenSkills\.join\(' \/ '\)/, 'compact stages should expose omitted skill names through a count chip');
assert.match(appJs, /applyNovelSkillStackSerial[\s\S]*selectPreset\('novel'\)/, 'serial page apply button should reuse the default novel preset');
assert.match(serialCss, /body\[data-workspace="serial"\] \.serialSkillOrchestration\{[\s\S]*display:grid[\s\S]*border:1px solid/m, 'serial pipeline should have a compact primary layout');
assert.match(serialCss, /body\[data-workspace="serial"\] \.serialSkillOrchestrationFlow\{[\s\S]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/m, 'serial pipeline should use a readable three-column desktop grid');
assert.match(serialCss, /body\[data-workspace="serial"\] \.serialSkillOrchestrationFlow \.skillStage:last-child\{[\s\S]*grid-column:1\/-1/m, 'the final settlement stage should fill the last grid row');
assert.match(serialCss, /@media \(max-width:1180px\)\{[\s\S]*body\[data-workspace="serial"\] \.serialSkillOrchestrationFlow\{[\s\S]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/m, 'serial pipeline should use two columns at medium widths');
assert.match(serialCss, /@media \(max-width:720px\)\{[\s\S]*body\[data-workspace="serial"\] \.serialWorkflowShell[\s\S]*grid-template-columns:1fr/m, 'serial workflow should stack the pipeline and execution panel on narrow screens');
assert.match(serialCss, /body\[data-workspace="serial"\] \.serialSkillActions\{[\s\S]*display:flex/m, 'serial pipeline actions should be grouped separately from explanatory text');
assert.match(html, /serial-polish\.css\?v=novel-structure-gate-1-novel-engine-router-3/, 'page should cache-bust the serial layout stylesheet');
assert.match(html, /app\.js\?v=model-discovery-1-novel-engine-router-2/, 'page should cache-bust the execution router');
