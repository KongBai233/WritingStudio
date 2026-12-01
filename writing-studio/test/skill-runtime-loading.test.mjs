import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('generic runs load selected real skills while chapter runs keep their whitelist', async () => {
  const { resolveRunSkillInstructions } = await import('../lib.mjs');
  assert.equal(typeof resolveRunSkillInstructions, 'function');
  const root = mkdtempSync(join(tmpdir(), 'writing-studio-run-skills-'));
  try {
    const installed = ['article-writing', 'continuity-guardian'].map(name => {
      const dir = join(root, name);
      const file = join(dir, 'SKILL.md');
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, `---\nname: ${name}\ndescription: test\n---\nREAL RULE ${name}\n`);
      return { name, runName: name, path: file, installed: true };
    });

    const generic = resolveRunSkillInstructions(
      ['article-writing', 'continuity-guardian'],
      installed
    );
    assert.deepEqual(generic.names, ['article-writing', 'continuity-guardian']);
    assert.match(generic.instructions, /REAL RULE article-writing/);

    const chapter = resolveRunSkillInstructions(
      ['article-writing', 'continuity-guardian'],
      installed,
      { isChapterProse: true, chapterSkills: ['continuity-guardian'] }
    );
    assert.deepEqual(chapter.names, ['continuity-guardian']);
    assert.doesNotMatch(chapter.instructions, /article-writing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('run endpoint resolves instructions for chapter and non-chapter requests', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(server, /resolveRunSkillInstructions\(/);
  assert.match(server, /isChapterProse/);
  assert.match(server, /chapterSkills:\s*CHAPTER_PROSE_SKILLS/);
});
