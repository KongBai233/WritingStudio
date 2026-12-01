import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { callOpenAICompatible, discoverOpenAICompatibleModels, testOpenAICompatibleConnection } from '../lib.mjs';

test('explicit Python configuration rejects a missing executable', async () => {
  const { resolvePythonInvocation } = await import('../lib.mjs');
  assert.throws(() => resolvePythonInvocation({
    platform: 'win32',
    env: { WRITING_STUDIO_PYTHON: 'C:/missing/python.exe' },
    probePython: () => ({ ok: false, reason: 'file not found' })
  }), /WRITING_STUDIO_PYTHON.*file not found.*Python 3\.10\+/i);
});

test('explicit Python configuration rejects a non-Python executable', async () => {
  const { resolvePythonInvocation } = await import('../lib.mjs');
  assert.throws(() => resolvePythonInvocation({
    platform: 'win32',
    env: { WRITING_STUDIO_PYTHON: 'C:/Program Files/nodejs/node.exe' },
    probePython: () => ({ ok: false, reason: 'not a Python interpreter' })
  }), /WRITING_STUDIO_PYTHON.*not a Python interpreter.*Python 3\.10\+/i);
});

test('explicit Python configuration rejects Python older than 3.10', async () => {
  const { resolvePythonInvocation } = await import('../lib.mjs');
  assert.throws(() => resolvePythonInvocation({
    platform: 'win32',
    env: { WRITING_STUDIO_PYTHON: 'C:/Python38/python.exe' },
    probePython: () => ({ ok: true, version: '3.8.5' })
  }), /WRITING_STUDIO_PYTHON.*3\.8\.5.*Python 3\.10\+/i);
});

test('automatic Python discovery prefers the application-root virtual environment', async () => {
  const { resolvePythonInvocation } = await import('../lib.mjs');
  const applicationRoot = path.resolve('C:/portable/WritingStudio');
  const expectedCommand = path.join(applicationRoot, '.venv', 'Scripts', 'python.exe');
  const probes = [];

  const invocation = resolvePythonInvocation({
    platform: 'win32',
    applicationRoot,
    env: {},
    probePython(command, args) {
      probes.push({ command, args });
      return command === expectedCommand
        ? { ok: true, version: '3.12.13' }
        : { ok: false, reason: 'not found' };
    }
  });

  assert.deepEqual(invocation, { command: expectedCommand, args: [] });
  assert.deepEqual(probes, [{ command: expectedCommand, args: [] }]);
});

test('automatic Python discovery skips Python 3.8 and keeps looking', async () => {
  const { resolvePythonInvocation } = await import('../lib.mjs');
  const applicationRoot = path.resolve('C:/portable/WritingStudio');
  const localPython = path.join(applicationRoot, '.venv', 'Scripts', 'python.exe');
  const probes = [];
  const invocation = resolvePythonInvocation({
    platform: 'win32',
    applicationRoot,
    env: {},
    probePython(command, args) {
      probes.push({ command, args });
      if (command === localPython) return { ok: false, reason: 'not found' };
      return command === 'py'
        ? { ok: true, version: '3.8.5' }
        : { ok: true, version: '3.11.9' };
    }
  });

  assert.deepEqual(invocation, { command: 'python', args: [] });
  assert.deepEqual(probes, [
    { command: localPython, args: [] },
    { command: 'py', args: ['-3'] },
    { command: 'python', args: [] }
  ]);
});

test('automatic Python discovery rejects a system with only Python 3.8', async () => {
  const { resolvePythonInvocation } = await import('../lib.mjs');
  assert.throws(() => resolvePythonInvocation({
    platform: 'win32',
    env: {},
    probePython: command => command === 'py'
      ? { ok: true, version: '3.8.5' }
      : { ok: false, reason: 'not found' }
  }), /Python 3\.10\+.*WRITING_STUDIO_PYTHON/i);
});

test('valid explicit Python 3.10+ configuration is retained', async () => {
  const { resolvePythonInvocation } = await import('../lib.mjs');
  assert.deepEqual(resolvePythonInvocation({
    platform: 'win32',
    env: { WRITING_STUDIO_PYTHON: 'C:/Python310/python.exe' },
    probePython: () => ({ ok: true, version: '3.10.11' })
  }), { command: 'C:/Python310/python.exe', args: [] });
});

test('model requests fail with a clear timeout instead of hanging', async () => {
  const requester = (_url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
  });
  await assert.rejects(
    callOpenAICompatible({ baseUrl: 'https://api.example/v1', apiKey: 'key', model: 'model', prompt: 'hello' }, { requester, timeoutMs: 10 }),
    /超时/
  );
});

test('model response bodies also respect the timeout boundary', async () => {
  const requester = async () => ({
    ok: true,
    status: 200,
    json: () => new Promise(() => {})
  });
  await assert.rejects(
    callOpenAICompatible({ baseUrl: 'https://api.example/v1', apiKey: 'key', model: 'model', prompt: 'hello' }, { requester, timeoutMs: 10 }),
    /超时/
  );
});

test('model discovery and API tests share the timeout boundary', async () => {
  const requester = (_url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
  });
  await assert.rejects(
    discoverOpenAICompatibleModels({ baseUrl: 'https://api.example/v1', apiKey: 'key' }, requester, { timeoutMs: 10 }),
    /超时/
  );
  await assert.rejects(
    testOpenAICompatibleConnection({ baseUrl: 'https://api.example/v1', apiKey: 'key', model: 'model' }, requester, { timeoutMs: 10 }),
    /超时/
  );
});

test('model connection errors preserve the underlying connect timeout details', async () => {
  const requester = async () => {
    const cause = Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' });
    throw new TypeError('fetch failed', { cause });
  };

  await assert.rejects(
    testOpenAICompatibleConnection({
      baseUrl: 'https://api.example/v1',
      apiKey: 'key',
      model: 'model'
    }, requester),
    error => /api\.example/.test(error.message)
      && /UND_ERR_CONNECT_TIMEOUT/.test(error.message)
      && /DNS|代理|网络/.test(error.message)
  );
});

test('external commands are terminated on timeout and excessive output', async () => {
  const { runCommand } = await import('../lib.mjs');
  assert.equal(typeof runCommand, 'function');
  await assert.rejects(
    runCommand(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { timeoutMs: 20 }),
    /超时/
  );
  await assert.rejects(
    runCommand(process.execPath, ['-e', "process.stdout.write('x'.repeat(1024))"], { maxOutputBytes: 32 }),
    /输出过大/
  );
});
