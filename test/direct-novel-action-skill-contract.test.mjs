import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { resolveRunSkillInstructions } from '../lib.mjs';

const POLISH_SKILLS = [
  'chapter-revision-editor',
  'story-deslop',
  'style-humanizer-fiction'
];

function installSkills(root, names) {
  return names.map(name => {
    const directory = join(root, name);
    const skillPath = join(directory, 'SKILL.md');
    mkdirSync(directory, { recursive: true });
    writeFileSync(skillPath, `---\nname: ${name}\ndescription: test\n---\nREQUIRED RULE ${name}\n`);
    return { name, runName: name, path: skillPath, installed: true };
  });
}

test('chapter actions load server-required skills even when the client selects none', () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-studio-required-action-skills-'));
  try {
    const installed = installSkills(root, POLISH_SKILLS);
    const bundle = resolveRunSkillInstructions([], installed, {
      isChapterProse: true,
      chapterSkills: ['continuity-guardian'],
      requiredSkills: POLISH_SKILLS
    });

    assert.deepEqual(bundle.names, POLISH_SKILLS);
    assert.deepEqual(bundle.requiredMissing, []);
    for (const skill of POLISH_SKILLS) assert.match(bundle.instructions, new RegExp(`REQUIRED RULE ${skill}`));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('required chapter skills are reported separately so the server can fail closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-studio-missing-action-skills-'));
  try {
    const installed = installSkills(root, ['style-humanizer-fiction']);
    const bundle = resolveRunSkillInstructions([], installed, {
      isChapterProse: true,
      chapterSkills: ['continuity-guardian'],
      requiredSkills: POLISH_SKILLS
    });

    assert.deepEqual(bundle.names, ['style-humanizer-fiction']);
    assert.deepEqual(bundle.requiredMissing, ['chapter-revision-editor', 'story-deslop']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('run endpoint binds fixed polish and expansion chains before building the prompt', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const runRoute = server.slice(server.indexOf("url.pathname === '/api/run'"));

  assert.match(server, /const DIRECT_NOVEL_ACTION_SKILLS = Object\.freeze\(/);
  assert.match(server, /polishChapter:[\s\S]*chapter-revision-editor[\s\S]*story-deslop[\s\S]*style-humanizer-fiction/);
  assert.match(server, /expandChapter:[\s\S]*chapter-revision-editor[\s\S]*continuity-guardian[\s\S]*chapter-writer-cinematic[\s\S]*style-humanizer-fiction/);
  assert.match(runRoute, /else if \(requiredActionSkills\.length\) \{\s*uniqueSelectedSkills = \[\.\.\.requiredActionSkills\];\s*\}/);
  assert.match(runRoute, /requiredSkills:\s*requiredActionSkills/);
  assert.match(runRoute, /if \(skillBundle\.requiredMissing\.length\)[\s\S]*return send\(res, 409,/);
  assert.ok(
    runRoute.indexOf('skillBundle.requiredMissing.length') < runRoute.indexOf('const prompt ='),
    'missing action skills must be rejected before prompt construction and model execution'
  );
});

test('all direct novel prose and review entry points have a server-required skill chain', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(server, /startNovel:[\s\S]*continuity-guardian[\s\S]*chapter-writer-cinematic/);
  assert.match(server, /writeCurrentChapter:[\s\S]*continuity-guardian[\s\S]*chapter-writer-cinematic/);
  assert.match(server, /scoreReview:[\s\S]*webnovel-review/);
  assert.match(server, /function requiredNovelRunSkills\(/);
  assert.match(server, /if \(!action && \['create', 'expand'\]\.includes\(taskType\)\) return \[\.\.\.CHAPTER_PROSE_SKILLS\]/);
  assert.match(server, /if \(!action && taskType === 'polish'\) return \[\.\.\.DIRECT_NOVEL_ACTION_SKILLS\.polishChapter\]/);
  assert.match(server, /if \(!action && \['review', 'score'\]\.includes\(taskType\)\) return \[\.\.\.DIRECT_NOVEL_ACTION_SKILLS\.scoreReview\]/);
});
