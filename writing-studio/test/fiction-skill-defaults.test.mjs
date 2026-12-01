import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/workbench-final.css', import.meta.url), 'utf8');
const lib = readFileSync(new URL('../lib.mjs', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const analysisDoc = readFileSync(new URL('../docs/fiction-skill-stack-analysis.md', import.meta.url), 'utf8');
const masterOutlineSkill = readFileSync(new URL('../.hermes/skills/long-novel-master-outline/SKILL.md', import.meta.url), 'utf8');

const coreNovelSkills = [
  'webnovel-init',
  'long-novel-architect',
  'long-novel-master-outline',
  'webnovel-plan',
  'webnovel-query',
  'continuity-guardian',
  'chapter-writer-cinematic',
  'webnovel-pacing-doctor',
  'webnovel-review',
  'story-deslop',
  'chapter-revision-editor',
  'style-humanizer-fiction',
  'webnovel-learn'
];

assert.match(appJs, /const novelDefaultSkills = \[[\s\S]*?\];/m, 'frontend should define a default long-form Chinese webnovel skill stack');
const novelDefaultBlock = appJs.match(/const novelDefaultSkills = \[([\s\S]*?)\];/m)?.[1] || '';
for (const skill of coreNovelSkills) {
  assert.match(novelDefaultBlock, new RegExp(`'${skill}'`), `${skill} should be in the default novel skill stack`);
  assert.match(lib, new RegExp(`'${skill}'`), `${skill} should be known to the server recommendation list`);
}

assert.match(appJs, /novel:\s*novelDefaultSkills/, 'novel preset should use the curated long webnovel stack');
assert.match(appJs, /const selectedSkills = \[\.\.\.new Set\(\[\.\.\.document\.querySelectorAll\('\.skillCheck:checked'\)\]\.map\(x => x\.value\)\)\];/, 'frontend should deduplicate repeated skill checkboxes before submitting');
assert.match(server, /resolveRunSkillInstructions/, 'run endpoint should resolve real local skill instructions');
assert.match(server, /skillInstructions: skillBundle\.instructions/, 'run prompt should receive resolved skill instructions');
assert.match(lib, /resolveRunSkillInstructions[\s\S]*loadSelectedWritingSkillInstructions/, 'shared runtime resolver should load real skill instructions');
assert.match(lib, /input\.skillInstructions/, 'prompt builder should include resolved skill instructions');
assert.doesNotMatch(appJs, /novel:\s*\[[\s\S]*?'novel-generator'[\s\S]*?\]/m, 'novel preset should not keep the older generic novel default');
assert.match(html, /app\.js\?v=model-discovery-1/, 'page should cache-bust app.js after changing fiction skill defaults');
assert.match(appJs, /const skillLayoutGroups = \[[\s\S]*默认长篇网文[\s\S]*长篇工程[\s\S]*网文工艺[\s\S]*章节质量[\s\S]*通用写作/m, 'skill panel should define an ordered layout for skill groups');
assert.match(appJs, /renderSkillGroups\(allSkills\)/, 'skill loading should render grouped skill cards instead of a flat alphabetical list');
assert.match(html, /id="skillOrchestration"/, 'settings skill panel should expose a compact fiction skill orchestration block');
assert.match(html, /id="skillOrchestrationFlow"/, 'fiction orchestration block should have a mount point for the pipeline');
assert.match(html, /id="applyNovelSkillStack"/, 'fiction orchestration block should provide a one-click apply button');
assert.match(appJs, /const novelSkillPipelineStages = \[[\s\S]*立项[\s\S]*架构[\s\S]*章纲[\s\S]*写章[\s\S]*审查[\s\S]*返修[\s\S]*沉淀/m, 'frontend should define a readable fiction skill pipeline');
assert.match(appJs, /function renderSkillOrchestration\(/, 'frontend should render the fiction skill orchestration block');
assert.match(appJs, /renderSkillOrchestration\(\)/, 'skill loading should refresh the fiction orchestration block');
assert.match(appJs, /applyNovelSkillStack[\s\S]*selectPreset\('novel'\)/, 'apply button should select the default novel skill stack');
assert.match(css, /\.skillGroup\{[\s\S]*display:grid[\s\S]*border:1px solid/m, 'skill groups should have visible section framing');
assert.match(css, /\.skillGroupGrid\{[\s\S]*grid-template-columns:repeat\(auto-fit,minmax\(260px,1fr\)\)/m, 'skill groups should lay out cards in responsive grids');
assert.match(css, /\.skillOrchestration\{[\s\S]*display:grid[\s\S]*border:1px solid/m, 'fiction orchestration block should have its own visible layout');
assert.match(css, /\.skillOrchestrationFlow\{[\s\S]*grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/m, 'fiction orchestration should render as a compact pipeline on desktop');

for (const skill of ['webnovel-init', 'webnovel-plan', 'chapter-writer-cinematic', 'continuity-guardian', 'webnovel-review', 'story-deslop']) {
  assert.match(appJs, /data-fiction-skill="\$\{escapeHtml\(name\)\}"/, 'shared fiction pipeline should render skill chips with data markers');
  assert.match(appJs, new RegExp(`'${skill}'`), `${skill} should be part of the shared fiction pipeline`);
}

assert.match(analysisDoc, /# 中文长篇网文技能组合分析/, 'project should document the fiction skill stack analysis');
for (const skill of coreNovelSkills) {
  assert.match(analysisDoc, new RegExp(`\\| ${skill} \\|`), `${skill} should be analyzed in the stack document`);
}

assert.match(masterOutlineSkill, /^name: long-novel-master-outline$/m, 'master outline skill should expose a stable skill name');
for (const relativePath of ['大纲/故事大纲.md', '大纲/卷规划.md', '大纲/高潮点.md']) {
  assert.match(masterOutlineSkill, new RegExp(`===FILE:${relativePath.replace('.', '\\.')}===`), `${relativePath} should be part of the parseable output contract`);
}
for (const qualityRule of ['因果链', '中段转向', '不可逆变化', '伏笔账本', '当前项目']) {
  assert.match(masterOutlineSkill, new RegExp(qualityRule), `master outline skill should enforce ${qualityRule}`);
}
assert.match(masterOutlineSkill, /不要生成章节正文/, 'master outline skill should stay separate from chapter drafting');
