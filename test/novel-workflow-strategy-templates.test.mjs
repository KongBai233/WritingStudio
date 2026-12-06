import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

assert.match(html, /id="novelWorkflowStrategyTemplates-long-novel-writer"/, 'writer engine should expose strategy template mount');
assert.match(html, /id="novelWorkflowStrategyTemplates-long-novel-generator"/, 'generator engine should expose strategy template mount');
assert.match(html, /策略模板/, 'template area should be labeled as a product-level control');
assert.match(js, /保存当前配置为快照模板/, 'template area should expose snapshot capture action via runtime render');
assert.match(js, /const novelWorkflowStrategyTemplatePresets = \{[\s\S]*foundation:[\s\S]*import:[\s\S]*sprint:[\s\S]*cautious:/m, 'frontend should define reusable workflow strategy templates');
assert.match(js, /function getNovelWorkflowPreferencePatch\(/, 'frontend should serialize workflow preferences for config persistence');
assert.match(js, /function persistNovelWorkflowPreferences\(/, 'frontend should persist workflow preferences through \/api\/config');
assert.match(js, /function applyNovelWorkflowPreferences\(/, 'frontend should restore persisted workflow preferences on load');
assert.match(js, /applyNovelWorkflowPreferences\(config\.novelWorkflowPreferences \|\| \{\}\);/, 'config load should rehydrate saved workflow preferences');
assert.match(js, /persistNovelWorkflowPreferences\('已保存自动接力模式'\)/, 'auto mount mode changes should be persisted immediately');
assert.match(js, /persistNovelWorkflowPreferences\(`已套用\$\{preset\.label\}`\)/, 'template apply should be persisted immediately');
assert.match(js, /persistNovelWorkflowPreferences\(`已保存\$\{workflow\.label\}的当前策略快照`\)/, 'snapshot capture should be persisted immediately');
assert.match(js, /persistNovelWorkflowPreferences\('已恢复默认阶段策略'\)/, 'template reset should be persisted immediately');
assert.match(js, /persistNovelWorkflowPreferences\(`已更新 \$\{novelWorkflowDefinitions\[workflowKey\]\?\.stages\?\.\[stageKey\]\?\.label \|\| '该阶段'\} 的自动接力策略`\)/, 'per-stage strategy changes should be persisted immediately');
assert.match(js, /persistNovelWorkflowPreferences\(/, 'workflow preference changes should persist directly without a duplicate API save action');
assert.match(css, /\.novelWorkflowStrategyTemplates\{display:grid;gap:10px\}/, 'template list should render as dedicated grid');
assert.match(css, /\.workflowTemplateCard\.active\{border-color:rgba\(64,255,178,.34\);background:linear-gradient\(135deg,rgba\(64,255,178,.14\),rgba\(0,245,255,.06\)\);box-shadow:0 0 18px rgba\(64,255,178,.1\)\}/, 'active template should be visibly highlighted');
assert.match(css, /\.workflowTemplateCapture\{border-color:rgba\(0,245,255,.24\);background:rgba\(0,245,255,.08\);color:#d8fbff\}/, 'snapshot capture action should have dedicated styling');
