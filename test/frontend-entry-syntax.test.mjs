import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('browser entry module is valid JavaScript', () => {
  const appPath = fileURLToPath(new URL('../public/app.js', import.meta.url));
  const result = spawnSync(process.execPath, ['--check', appPath], { encoding: 'utf8' });

  assert.equal(result.status, 0, result.stderr || result.stdout);
});
