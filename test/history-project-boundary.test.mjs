import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { listHistoryTasks, saveHistoryTask } from '../lib.mjs';

const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');

test('legacy unscoped novel history is quarantined from the global history view', () => {
  const historyDir = mkdtempSync(join(tmpdir(), 'writing-studio-history-boundary-'));
  try {
    saveHistoryTask(historyDir, {
      input: { genre: 'novel', title: 'Legacy unscoped novel' },
      output: 'NOVEL_ONLY'
    });
    saveHistoryTask(historyDir, {
      input: { genre: 'article', title: 'Global article' },
      output: 'ARTICLE_ONLY'
    });

    assert.deepEqual(
      listHistoryTasks(historyDir).map(task => task.title),
      ['Global article'],
      'project-less novel records must never appear in an unscoped history view'
    );
  } finally {
    rmSync(historyDir, { recursive: true, force: true });
  }
});

test('every novel run is rejected before model execution when projectPath is missing', () => {
  const route = server.slice(
    server.indexOf("if (url.pathname === '/api/run' && req.method === 'POST')"),
    server.indexOf('return serveStatic(req, res)')
  );
  assert.match(route, /const runGenre = String\(body\.genre \|\| ''\)\.trim\(\)\.toLowerCase\(\)/);
  assert.match(route, /const projectId = String\(body\.projectId \|\| ''\)\.trim\(\)/);
  assert.match(route, /const isNovelRun = runGenre === 'novel'[\s\S]*\|\| Boolean\(novelAction\)[\s\S]*\|\| Boolean\(projectPath\)[\s\S]*\|\| Boolean\(projectId\)/);
  assert.match(route, /if \(isNovelRun && !projectPath\) \{/);
  assert.match(route, /requireNovelProjectOwner\(projectPath, projectId\)/);
  assert.ok(
    route.indexOf('if (isNovelRun && !projectPath)') < route.indexOf('const config = readConfig()'),
    'an unscoped novel request must fail before any model or history work starts'
  );
});

test('legacy unscoped novel details fail closed instead of becoming global history', () => {
  const guard = server.slice(
    server.indexOf('function assertHistoryProjectScope'),
    server.indexOf('const server = http.createServer')
  );
  assert.match(guard, /const taskIsNovel = taskGenre === 'novel' \|\| Boolean\(taskNovelAction\)/);
  assert.match(guard, /if \(taskIsNovel && !taskProjectPath\) \{/);
  assert.match(guard, /error\.statusCode = 404/);
});
