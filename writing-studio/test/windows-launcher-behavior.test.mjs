import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createServer } from 'node:net';

function quotePowerShell(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

test('Windows launcher fails when the child exits before becoming ready', {
  skip: process.platform !== 'win32'
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-launch-failure-'));
  try {
    const launcher = join(root, 'writing-studio.ps1');
    copyFileSync(fileURLToPath(new URL('../writing-studio.ps1', import.meta.url)), launcher);
    writeFileSync(join(root, 'server.mjs'), "throw new Error('SIMULATED_STARTUP_FAILURE');");
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$env:TEMP=${quotePowerShell(root)}; & ${quotePowerShell(launcher)} start`
    ], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.notEqual(result.status, 0, result.stdout);
    assert.doesNotMatch(result.stdout, /Writing Studio started:/);
    assert.match(result.stderr, /SIMULATED_STARTUP_FAILURE/);
    assert.equal(existsSync(join(root, 'hermes-writing-studio.pid')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('Windows launcher reports success only after its server listens', {
  skip: process.platform !== 'win32'
}, async () => {
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const root = mkdtempSync(join(tmpdir(), 'studio-launch-success-'));
  const launcher = join(root, 'writing-studio.ps1');
  const invoke = action => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$env:TEMP=${quotePowerShell(root)}; $env:WRITING_STUDIO_PORT='${port}'; & ${quotePowerShell(launcher)} ${action}`
  ], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  try {
    copyFileSync(fileURLToPath(new URL('../writing-studio.ps1', import.meta.url)), launcher);
    writeFileSync(join(root, 'server.mjs'), `
      import net from 'node:net';
      setTimeout(() => net.createServer().listen(Number(process.env.WRITING_STUDIO_PORT), '127.0.0.1'), 400);
      setTimeout(() => process.exit(), 20000).unref();
    `);
    const result = invoke(`start; & ${quotePowerShell(launcher)} status; & ${quotePowerShell(launcher)} stop`);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Writing Studio started:/);
    assert.match(result.stdout, /running PID/);
    assert.match(result.stdout, /Stopped/);
    assert.equal(existsSync(join(root, 'hermes-writing-studio.pid')), false);
  } finally {
    invoke('stop');
    rmSync(root, { recursive: true, force: true });
  }
});

test('Windows stop validates both stored and port-owning processes against this project', {
  skip: process.platform !== 'win32'
}, () => {
  const launcher = fileURLToPath(new URL('../writing-studio.ps1', import.meta.url));
  const command = `
    $ErrorActionPreference = 'Stop'
    $ast = [System.Management.Automation.Language.Parser]::ParseFile(${quotePowerShell(launcher)}, [ref]$null, [ref]$null)
    foreach ($fn in $ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst]}, $false)) { Invoke-Expression $fn.Extent.Text }
    $root = 'C:\\Studio'
    $port = 8664
    $pidFile = 'mock-only'
    function Get-StoredPid { 111 }
    function Get-Process { param($Id, $ErrorAction) [pscustomobject]@{Id=$Id} }
    function Get-CimInstance {
      param($ClassName, $Filter, $ErrorAction)
      $id = [int]($Filter -replace '\\D', '')
      $line = switch ($id) {
        111 { 'node.exe --env-file-if-exists=.env "C:\\Other\\server.mjs"' }
        222 { 'node.exe --env-file-if-exists=.env "C:\\Studio\\server.mjs"' }
        333 { 'node.exe --env-file-if-exists=.env "C:\\Studio\\server.mjs.bak"' }
        444 { 'node.exe server.mjs' }
      }
      [pscustomobject]@{ Name='node.exe'; CommandLine=$line }
    }
    function Get-NetTCPConnection { param($LocalPort, $ErrorAction) 222,333,444 | ForEach-Object { [pscustomobject]@{OwningProcess=$_} } }
    function Stop-Process { param($Id, [switch]$Force, $ErrorAction) Write-Output "STOP:$Id" }
    function Remove-Item { param($LiteralPath, [switch]$Force, $ErrorAction) }
    Stop-Studio
  `;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.match(/STOP:\d+/g), ['STOP:222']);
});

test('Windows launcher reports a readable error when Node.js is missing', {
  skip: process.platform !== 'win32'
}, () => {
  const testTemp = mkdtempSync(join(tmpdir(), 'writing-studio-launcher-'));
  const launcher = fileURLToPath(new URL('../writing-studio.ps1', import.meta.url));
  const powershell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = [
    `$env:TEMP = ${quotePowerShell(testTemp)}`,
    "$env:PATH = ''",
    `& ${quotePowerShell(launcher)} start`
  ].join('; ');

  try {
    const result = spawnSync(powershell, [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-Command', command
    ], { encoding: 'utf8' });
    const output = `${result.stdout}\n${result.stderr}`;

    assert.notEqual(result.status, 0, output);
    assert.match(output, /Node\.js 23\+ was not found/);
  } finally {
    rmSync(testTemp, { recursive: true, force: true });
  }
});
