import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('launcher targets the current project defaults instead of the stale WSL path', () => {
  const launcher = fs.readFileSync(path.join(root, 'writing-studio'), 'utf8');
  assert.match(launcher, /SCRIPT_DIR=.*BASH_SOURCE/);
  assert.match(launcher, /WRITING_STUDIO_APP_DIR/);
  assert.match(launcher, /PORT=.*8664/);
  assert.match(launcher, /HOST=.*127\.0\.0\.1/);
  assert.doesNotMatch(launcher, /\/home\/administrator\/projects\/writing-studio/);
  const server = fs.readFileSync(path.join(root, 'server.mjs'), 'utf8');
  assert.match(server, /process\.env\.WRITING_STUDIO_PORT \|\| 8664/);
});

  test('Windows launcher starts the local Node server instead of a LAN relay', () => {
    const cmd = fs.readFileSync(path.join(root, 'writing-studio.cmd'), 'utf8');
    const powershell = fs.readFileSync(path.join(root, 'writing-studio.ps1'), 'utf8');
    const relay = fs.readFileSync(path.join(root, 'windows-relay-8659.ps1'), 'utf8');
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    assert.match(cmd, /writing-studio\.ps1/);
    assert.match(powershell, /server\.mjs/);
    assert.match(powershell, /8664/);
    assert.match(powershell, /127\.0\.0\.1/);
    assert.match(readme, /writing-studio\.cmd start/);
    assert.match(relay, /WRITING_STUDIO_ENABLE_LEGACY_RELAY/);
    assert.doesNotMatch(relay, /192\.168\.1\.4/);
  });


test('npm start loads project-local environment overrides', () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.match(packageJson.scripts.start, /--env-file-if-exists=\.env/);
});

test('python test runner points at the checked-in webnovel-writer scripts', () => {
  const runner = fs.readFileSync(path.join(root, 'webnovel-writer', 'scripts', 'run_tests.ps1'), 'utf8');
  assert.match(runner, /webnovel-writer[\\/]scripts/);
  assert.doesNotMatch(runner, /\.claude[\\/]scripts/);
  assert.match(runner, /WRITING_STUDIO_PYTHON/);
  assert.match(runner, /Get-Command py/);
});

test('dependency lockfile is checked in for reproducible installs', () => {
  assert.equal(fs.existsSync(path.join(root, 'package-lock.json')), true);
});

test('Python runtime dependencies are locked separately and can rebuild the project venv', () => {
  const runtimeRequirements = fs.readFileSync(
    path.join(root, 'webnovel-writer', 'scripts', 'requirements.txt'),
    'utf8'
  );
  const testRequirementsPath = path.join(root, 'webnovel-writer', 'scripts', 'requirements-test.txt');
  const bootstrapPath = path.join(root, 'setup-python.ps1');

  assert.doesNotMatch(runtimeRequirements, /pytest/i);
  assert.match(runtimeRequirements, /^aiohttp==/m);
  assert.match(runtimeRequirements, /^filelock==/m);
  assert.match(runtimeRequirements, /^pydantic==/m);
  assert.equal(fs.existsSync(testRequirementsPath), true);
  const testRequirements = fs.readFileSync(testRequirementsPath, 'utf8');
  assert.match(testRequirements, /^-r requirements\.txt$/m);
  assert.match(testRequirements, /^pytest==/m);
  assert.match(
    fs.readFileSync(path.join(root, 'webnovel-writer', 'README.md'), 'utf8'),
    /pip install -r scripts\/requirements-test\.txt/
  );
  assert.equal(fs.existsSync(bootstrapPath), true);

  const bootstrap = fs.readFileSync(bootstrapPath, 'utf8');
  assert.match(bootstrap, /\$PSScriptRoot/);
  assert.match(bootstrap, /\.venv\.bootstrap/);
  assert.match(bootstrap, /requirements\.txt/);
  assert.match(bootstrap, /\$minimumPython = \[Version\]"3\.10"/);
  assert.match(bootstrap, /sys\.version_info >= \(3, 10\)/);
  assert.match(bootstrap, /sys\._base_executable/);
  assert.match(bootstrap, /-m venv \$targetVenv/);
  assert.match(bootstrap, /Scripts\\pip\.exe/);
  // A venv embeds absolute paths, so it may only be moved aside and restored
  // to its original path — never built elsewhere and moved into place.
  const venvMoves = bootstrap.match(/Move-Item[^\r\n]*/g) || [];
  assert.deepEqual(venvMoves, [
    'Move-Item -LiteralPath $targetVenv -Destination $previousVenv',
    'Move-Item -LiteralPath $previousVenv -Destination $targetVenv'
  ]);
  assert.doesNotMatch(bootstrap, /requirements-test|dashboard[\\/]requirements/i);
});

test('first-time Python provisioning cleans a partial venv after validation fails', {
  skip: process.platform !== 'win32' || !fs.existsSync(path.join(root, '.venv', 'Scripts', 'python.exe')),
  timeout: 30_000
}, () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'writing-studio-python-bootstrap-'));
  try {
    const scriptsDir = path.join(sandbox, 'webnovel-writer', 'scripts');
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.copyFileSync(path.join(root, 'setup-python.ps1'), path.join(sandbox, 'setup-python.ps1'));
    fs.writeFileSync(path.join(scriptsDir, 'requirements.txt'), '');

    const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const result = spawnSync(powershell, [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-File', path.join(sandbox, 'setup-python.ps1'),
      '-Python', path.join(root, '.venv', 'Scripts', 'python.exe')
    ], { encoding: 'utf8', timeout: 25_000 });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;

    assert.equal(result.status, 1);
    assert.match(output, /runtime import check failed/i);
    assert.equal(fs.existsSync(path.join(sandbox, '.venv')), false);
    assert.equal(fs.existsSync(path.join(sandbox, '.venv.previous')), false);
    assert.equal(fs.existsSync(path.join(sandbox, '.venv.bootstrap')), false);
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
