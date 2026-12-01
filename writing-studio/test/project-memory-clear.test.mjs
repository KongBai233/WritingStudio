import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('clearProjectMemory removes only the current project memory directory', async () => {
  const { clearProjectMemory } = await import('../novel-pipeline.mjs');
  assert.equal(typeof clearProjectMemory, 'function');
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-memory-clear-'));
  try {
    const memory = join(project, '.writing-studio', 'memory');
    mkdirSync(join(memory, 'nested'), { recursive: true });
    writeFileSync(join(memory, 'chapter-001.md'), 'old memory');
    writeFileSync(join(memory, 'nested', 'facts.md'), 'nested memory');
    const keepConfig = join(project, '.writing-studio', 'pipeline-cache.json');
    const keepNovel = join(project, '正文.md');
    writeFileSync(keepConfig, '{"keep":true}');
    writeFileSync(keepNovel, '正文不应被删除');

    const result = clearProjectMemory(project);

    assert.equal(result.cleared, true);
    assert.equal(result.removedFiles, 2);
    assert.equal(existsSync(memory), false);
    assert.equal(readFileSync(keepConfig, 'utf8'), '{"keep":true}');
    assert.equal(readFileSync(keepNovel, 'utf8'), '正文不应被删除');
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('clearProjectMemory is idempotent when no memory exists', async () => {
  const { clearProjectMemory } = await import('../novel-pipeline.mjs');
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-memory-empty-'));
  try {
    const result = clearProjectMemory(project);
    assert.equal(result.cleared, false);
    assert.equal(result.removedFiles, 0);
    assert.match(result.warning, /没有项目历史记忆/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('clearProjectMemory rejects an unsafe memory container', async () => {
  const { clearProjectMemory } = await import('../novel-pipeline.mjs');
  const project = mkdtempSync(join(tmpdir(), 'writing-studio-memory-unsafe-'));
  try {
    const memory = join(project, '.writing-studio', 'memory');
    mkdirSync(join(project, '.writing-studio'), { recursive: true });
    writeFileSync(memory, 'not a directory');
    assert.throws(() => clearProjectMemory(project), /不是安全的本地目录/);
    assert.equal(readFileSync(memory, 'utf8'), 'not a directory');
    assert.throws(() => clearProjectMemory(''), /请填写本地文件或文件夹路径/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test('project memory clear is exposed through a scoped API and UI action', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/project-polish.css', import.meta.url), 'utf8');

  assert.match(server, /\/api\/project-memory\/clear/);
  assert.match(server, /clearProjectMemory/);
  assert.match(html, /id="clearProjectMemory"/);
  assert.match(app, /api\('\/api\/project-memory\/clear'/);
  assert.match(app, /confirm\(/);
  assert.match(css, /\.projectMemoryDanger/);
});
