import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

assert.match(server, /discoverOpenAICompatibleModels/, 'server should import model discovery');
assert.match(server, /url\.pathname === '\/api\/models\/discover'/, 'server should expose the discovery endpoint');
assert.match(server, /resolveApiTestProfile\(readConfig\(\), body\.profile \|\| body \|\| \{\}\)/, 'discovery should resolve a masked profile as one immutable saved configuration');
assert.match(server, /models: await discoverOpenAICompatibleModels\(profile\)/, 'endpoint should return only discovered model ids');

for (const id of ['discoverModels', 'modelDiscoveryPanel', 'modelSearch', 'modelDiscoveryCount', 'modelDiscoveryList']) {
  assert.match(html, new RegExp(`id="${id}"`), `settings should render ${id}`);
}
assert.match(app, /let discoveredModels = \[\];/, 'detected models should remain transient browser state');
assert.match(app, /async function discoverModels\(\)/, 'settings should expose the discovery action');
assert.match(app, /api\('\/api\/models\/discover'/, 'discovery action should call the read-only endpoint');
assert.match(app, /function renderDiscoveredModels\(\)/, 'detected models should render through one function');
assert.match(app, /model\.toLowerCase\(\)\.includes\(discoveredModelQuery\)/, 'search should filter model ids');
assert.match(app, /function selectDiscoveredModel\(model = ''\)/, 'model selection should have a dedicated action');
const selectionBody = app.match(/function selectDiscoveredModel\(model = ''\) \{[\s\S]*?\n\}/)?.[0] || '';
assert.match(selectionBody, /\$\('model'\)\.value = model;/, 'selection should only fill the existing model field');
assert.doesNotMatch(selectionBody, /\/api\/config/, 'selection must not save or activate the model');
assert.match(app, /id: creatingModelProfile \? undefined : \(selectedProfileId \|\| currentModelProfileId \|\| undefined\)/, 'masked saved profiles should include their id, while new profiles must not inherit one');
assert.match(app, /function clearDiscoveredModels\(\)/, 'stale model lists should have one reset function');
assert.match(app, /function editModelProfile[\s\S]*clearDiscoveredModels\(\)/, 'loading another profile should clear detection results');
assert.match(app, /function addModelProfile[\s\S]*clearDiscoveredModels\(\)/, 'starting another profile should clear detection results');
assert.match(app, /\['baseUrl', 'apiKey'\][\s\S]*addEventListener\('input', clearDiscoveredModels\)/, 'editing connection values should clear detection results');
assert.match(css, /\.modelDiscoveryPanel\{/, 'model discovery should follow the existing visual system');
assert.match(css, /\.modelDiscoveryList\{[^}]*max-height:/, 'long model lists should scroll instead of stretching the page');
assert.match(html, /style\.css\?v=model-discovery-1/, 'model discovery styles should be cache-busted');
assert.match(html, /app\.js\?v=model-discovery-1/, 'model discovery behavior should be cache-busted');
