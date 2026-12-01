import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function arrayDeclaration(source, name) {
  const match = source.match(new RegExp(`(?:const|let) ${name} = \\[([\\s\\S]*?)\\];`));
  assert.ok(match, `${name} should be declared as an explicit allowlist`);
  return match[1];
}

test('master-outline generation excludes the legacy command-oriented planning skill', () => {
  const serverAllowlist = arrayDeclaration(server, 'STRUCTURE_REQUIRED_SKILLS');
  const clientAllowlist = arrayDeclaration(app, 'novelStructureSkills');

  for (const allowlist of [serverAllowlist, clientAllowlist]) {
    assert.match(allowlist, /'long-novel-master-outline'/);
    assert.match(allowlist, /'long-novel-architect'/);
    assert.doesNotMatch(allowlist, /'webnovel-plan'/);
  }
});
