import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveHistoryTask } from '../lib.mjs';

test('history snapshots omit runtime and secret-shaped fields', () => {
  const dir = mkdtempSync(join(tmpdir(), 'writing-studio-history-secret-'));
  try {
    const saved = saveHistoryTask(dir, {
      input: {
        title: '安全历史',
        brief: '正常创作要求',
        runtime: { apiKey: 'history-secret' },
        apiKey: 'history-secret',
        nested: { token: 'history-secret', keep: 'visible' }
      },
      output: '正文'
    });
    const persisted = readFileSync(join(dir, `${saved.id}.json`), 'utf8');
    assert.equal('runtime' in saved.input, false);
    assert.equal(saved.input.nested.keep, 'visible');
    assert.equal(JSON.stringify(saved).includes('history-secret'), false);
    assert.equal(persisted.includes('history-secret'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('creation requests use the saved server model instead of API editor fields', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(server, /const config = \{ \.\.\.readConfig\(\), \.\.\.\(body\.runtime \|\| \{\}\) \}/);
  assert.doesNotMatch(app, /runtime:\s*getConfig\(false\)/);
});
