import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { discoverWritingSkills, resolveRunSkillInstructions } from '../lib.mjs';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const discoveredSkills = discoverWritingSkills(homedir(), { projectRoot });
const chapterProseSkills = [
  'continuity-guardian',
  'chapter-writer-cinematic',
  'webnovel-pacing-doctor',
  'style-humanizer-fiction'
];

function resolveWorkflowChapterSkill(engineName) {
  const request = {
    genre: 'novel',
    novelAction: `workflow:${engineName}:chapter`,
    selectedSkills: [engineName]
  };
  const isChapterProse = request.genre === 'novel'
    && /^workflow:[^:]+:chapter$/.test(request.novelAction);

  return resolveRunSkillInstructions(request.selectedSkills, discoveredSkills, {
    isChapterProse,
    chapterSkills: chapterProseSkills
  });
}

for (const [engineName, skillHeading] of [
  ['long-novel-writer', '# Long Novel Writer'],
  ['long-novel-generator', '# Long Novel Generator']
]) {
  test(`${engineName} chapter requests retain and load the selected legacy engine`, () => {
    const installed = discoveredSkills.find(skill => skill.installed && skill.runName === engineName);
    assert.ok(installed, `${engineName} must be installed for this runtime test`);

    const bundle = resolveWorkflowChapterSkill(engineName);
    assert.deepEqual(bundle.names, [engineName]);
    assert.match(bundle.instructions, new RegExp(`--- SKILL: ${engineName} ---`));
    assert.match(bundle.instructions, new RegExp(skillHeading));
  });
}
