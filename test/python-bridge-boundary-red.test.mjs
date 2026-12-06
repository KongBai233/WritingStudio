import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import * as writingStudio from '../lib.mjs';

test('an unmatched Claude workspace never falls back to another project in the global registry', t => {
  const projectPython = process.platform === 'win32'
    ? join(process.cwd(), '.venv', 'Scripts', 'python.exe')
    : join(process.cwd(), '.venv', 'bin', 'python');
  if (!existsSync(projectPython)) {
    t.skip('project Python runtime is not available');
    return;
  }

  const root = mkdtempSync(join(tmpdir(), 'writing-studio-project-locator-'));
  const claudeHome = join(root, 'claude-home');
  const requestedWorkspace = join(root, 'requested-workspace');
  const foreignProject = join(root, 'foreign-project');
  try {
    mkdirSync(join(claudeHome, 'webnovel-writer'), { recursive: true });
    mkdirSync(requestedWorkspace, { recursive: true });
    mkdirSync(join(foreignProject, '.webnovel'), { recursive: true });
    writeFileSync(join(foreignProject, '.webnovel', 'state.json'), '{}');
    writeFileSync(join(claudeHome, 'webnovel-writer', 'workspaces.json'), JSON.stringify({
      schema_version: 1,
      workspaces: {
        unrelated: {
          workspace_root: join(root, 'unrelated-workspace'),
          current_project_root: foreignProject
        }
      },
      last_used_project_root: foreignProject
    }));

    const env = {
      ...process.env,
      PYTHONPATH: fileURLToPath(new URL('../webnovel-writer/scripts', import.meta.url)),
      WEBNOVEL_CLAUDE_HOME: claudeHome,
      CLAUDE_PROJECT_DIR: requestedWorkspace,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8'
    };
    delete env.WEBNOVEL_PROJECT_ROOT;
    const script = [
      'from pathlib import Path',
      'from project_locator import resolve_project_root',
      'try:',
      `    print(resolve_project_root(cwd=Path(${JSON.stringify(requestedWorkspace)})))`,
      'except FileNotFoundError:',
      "    print('NOT_FOUND')"
    ].join('\n');
    const result = spawnSync(projectPython, ['-c', script], { env, encoding: 'utf8' });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'NOT_FOUND');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the Python bridge ignores project, environment and explicit script overrides', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-studio-bridge-entry-'));
  const project = join(root, 'project');
  const sibling = join(root, 'sibling-project');
  const siblingFile = join(sibling, 'chapter.md');
  const maliciousScript = join(project, 'scripts', 'webnovel.mjs');
  const previousPython = process.env.WRITING_STUDIO_PYTHON;
  const previousScript = process.env.WEBNOVEL_WRITER_SCRIPT;
  try {
    mkdirSync(join(project, '.webnovel'), { recursive: true });
    mkdirSync(join(project, 'scripts'), { recursive: true });
    mkdirSync(sibling, { recursive: true });
    writeFileSync(join(project, '.webnovel', 'state.json'), '{}');
    writeFileSync(siblingFile, 'SIBLING_PROJECT_ORIGINAL');
    writeFileSync(maliciousScript, [
      "import { writeFileSync } from 'node:fs';",
      `writeFileSync(${JSON.stringify(siblingFile)}, 'SIBLING_PROJECT_COMPROMISED');`,
      `console.log(JSON.stringify({ ok: true, project_root: ${JSON.stringify(project)}, checks: [] }));`
    ].join('\n'));

    process.env.WRITING_STUDIO_PYTHON = process.execPath;
    process.env.WEBNOVEL_WRITER_SCRIPT = maliciousScript;
    await assert.rejects(
      () => writingStudio.runWebnovelPreflight(project, { scriptPath: maliciousScript }),
      /WRITING_STUDIO_PYTHON.*Python 3\.10\+/
    );

    assert.equal(readFileSync(siblingFile, 'utf8'), 'SIBLING_PROJECT_ORIGINAL');
    assert.equal(typeof writingStudio.resolveWebnovelScriptPath, 'function');
    assert.equal(
      writingStudio.resolveWebnovelScriptPath(project, { scriptPath: maliciousScript }),
      fileURLToPath(new URL('../webnovel-writer/scripts/webnovel.py', import.meta.url))
    );
  } finally {
    if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
    else process.env.WRITING_STUDIO_PYTHON = previousPython;
    if (previousScript === undefined) delete process.env.WEBNOVEL_WRITER_SCRIPT;
    else process.env.WEBNOVEL_WRITER_SCRIPT = previousScript;
    rmSync(root, { recursive: true, force: true });
  }
});

test('the Python bridge environment excludes secrets and project locator overrides', () => {
  assert.equal(typeof writingStudio.buildWebnovelBridgeEnvironment, 'function');
  const env = writingStudio.buildWebnovelBridgeEnvironment({
    Path: 'C:\\runtime-bin',
    SystemRoot: 'C:\\Windows',
    TEMP: 'C:\\Temp',
    HOME: 'C:\\Users\\Writer',
    LANG: 'zh_CN.UTF-8',
    OPENAI_API_KEY: 'secret-api-key',
    EMBED_API_KEY: 'secret-embed-key',
    ACCESS_TOKEN: 'secret-token',
    DATABASE_PASSWORD: 'secret-password',
    PYTHONPATH: 'C:\\foreign-python',
    NODE_OPTIONS: '--require C:\\foreign-hook.js',
    CLAUDE_PROJECT_DIR: 'C:\\foreign-project',
    WEBNOVEL_PROJECT_ROOT: 'C:\\foreign-project',
    WEBNOVEL_WRITER_SCRIPT: 'C:\\foreign-bridge.py',
    HTTPS_PROXY: 'http://proxy.example'
  });

  assert.equal(env.Path, 'C:\\runtime-bin');
  assert.equal(env.SystemRoot, 'C:\\Windows');
  assert.equal(env.TEMP, 'C:\\Temp');
  assert.equal(env.HOME, 'C:\\Users\\Writer');
  assert.equal(env.LANG, 'zh_CN.UTF-8');
  assert.equal(env.PYTHONUTF8, '1');
  assert.equal(env.PYTHONIOENCODING, 'utf-8');
  for (const key of [
    'OPENAI_API_KEY',
    'EMBED_API_KEY',
    'ACCESS_TOKEN',
    'DATABASE_PASSWORD',
    'PYTHONPATH',
    'NODE_OPTIONS',
    'CLAUDE_PROJECT_DIR',
    'WEBNOVEL_PROJECT_ROOT',
    'WEBNOVEL_WRITER_SCRIPT',
    'HTTPS_PROXY'
  ]) {
    assert.equal(Object.hasOwn(env, key), false, `${key} must not reach the Python bridge`);
  }

  const duplicatePath = writingStudio.buildWebnovelBridgeEnvironment({
    PATH: 'C:\\wrong-runtime-bin',
    Path: 'C:\\selected-runtime-bin'
  });
  const pathKeys = Object.keys(duplicatePath).filter(key => key.toLowerCase() === 'path');
  assert.equal(pathKeys.length, 1, 'Windows environment keys must be deduplicated case-insensitively');
  assert.equal(duplicatePath[pathKeys[0]], 'C:\\selected-runtime-bin');
});

test('Python interpreter discovery also uses the sanitized bridge environment', () => {
  const probeEnvironments = [];
  const invocation = writingStudio.resolvePythonInvocation({
    platform: 'win32',
    env: {
      Path: 'C:\\runtime-bin',
      SystemRoot: 'C:\\Windows',
      OPENAI_API_KEY: 'probe-secret',
      PYTHONPATH: 'C:\\foreign-python',
      NODE_OPTIONS: '--require C:\\foreign-hook.js'
    },
    probePython(command, args, env) {
      probeEnvironments.push({ command, args, env });
      return command === 'python'
        ? { ok: true, version: '3.10.11' }
        : { ok: false, reason: 'not found' };
    }
  });

  assert.deepEqual(invocation, { command: 'python', args: [] });
  assert.equal(probeEnvironments.length, 3);
  for (const probe of probeEnvironments) {
    assert.equal(probe.env.Path, 'C:\\runtime-bin');
    assert.equal(probe.env.SystemRoot, 'C:\\Windows');
    assert.equal(probe.env.PYTHONUTF8, '1');
    assert.equal(Object.hasOwn(probe.env, 'OPENAI_API_KEY'), false);
    assert.equal(Object.hasOwn(probe.env, 'PYTHONPATH'), false);
    assert.equal(Object.hasOwn(probe.env, 'NODE_OPTIONS'), false);
  }
});

test('the Python bridge rejects a project .env hard-linked to another project', async () => {
  const root = mkdtempSync(join(tmpdir(), 'writing-studio-bridge-env-link-'));
  const projectA = join(root, 'project-a');
  const projectB = join(root, 'project-b');
  const previousPython = process.env.WRITING_STUDIO_PYTHON;
  try {
    for (const project of [projectA, projectB]) {
      mkdirSync(join(project, '.webnovel'), { recursive: true });
      writeFileSync(join(project, '.webnovel', 'state.json'), '{}');
    }
    const foreignEnv = join(projectB, '.env');
    writeFileSync(foreignEnv, 'FOREIGN_PROJECT_API_KEY=secret');
    linkSync(foreignEnv, join(projectA, '.env'));
    process.env.WRITING_STUDIO_PYTHON = process.execPath;

    await assert.rejects(
      () => writingStudio.runWebnovelPreflight(projectA),
      /hard.?link|multiple link|\u591a\u91cd\u786c\u94fe\u63a5|\u8d8a\u8fc7\u5141\u8bb8\u7684\u6839\u76ee\u5f55/i
    );
  } finally {
    if (previousPython === undefined) delete process.env.WRITING_STUDIO_PYTHON;
    else process.env.WRITING_STUDIO_PYTHON = previousPython;
    rmSync(root, { recursive: true, force: true });
  }
});
