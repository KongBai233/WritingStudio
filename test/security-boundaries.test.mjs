import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function securityModule() {
  return import('../server-security.mjs');
}

test('server defaults to loopback', async () => {
  const { DEFAULT_STUDIO_HOST } = await securityModule();
  assert.equal(DEFAULT_STUDIO_HOST, '127.0.0.1');
});

test('static file boundary rejects sibling paths with the same string prefix', async () => {
  const { isPathInside } = await securityModule();
  assert.equal(isPathInside('C:\\app\\public', 'C:\\app\\public\\index.html'), true);
  assert.equal(isPathInside('C:\\app\\public', 'C:\\app\\public-other\\secret.txt'), false);
  assert.equal(isPathInside('/app/public', '/app/public-other/secret.txt'), false);
});

test('static JavaScript modules use a browser-executable MIME type', async () => {
  const { staticContentType } = await securityModule();
  assert.equal(typeof staticContentType, 'function');
  assert.equal(staticContentType('.js'), 'text/javascript; charset=utf-8');
  assert.equal(staticContentType('.mjs'), 'text/javascript; charset=utf-8');
});

test('studio responses deny framing and expose a restrictive browser policy', async () => {
  const security = await securityModule();
  assert.equal(typeof security.studioSecurityHeaders, 'function');
  const headers = security.studioSecurityHeaders();
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['Referrer-Policy'], 'no-referrer');
  assert.equal(headers['Permissions-Policy'], 'camera=(), microphone=(), geolocation=()');
  assert.equal(headers['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.equal(headers['Cross-Origin-Resource-Policy'], 'same-origin');
  assert.match(headers['Content-Security-Policy'], /default-src 'self'/);
  assert.match(headers['Content-Security-Policy'], /script-src 'self'/);
  assert.match(headers['Content-Security-Policy'], /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com/);
  assert.match(headers['Content-Security-Policy'], /font-src 'self' https:\/\/fonts\.gstatic\.com/);
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
});

test('browser requests must use the server origin', async () => {
  const { assertAllowedOrigin } = await securityModule();
  assert.throws(
    () => assertAllowedOrigin({ origin: 'https://evil.example', host: '127.0.0.1:8664' }),
    error => error.statusCode === 403
  );
  assert.doesNotThrow(() => assertAllowedOrigin({ origin: 'http://127.0.0.1:8664', host: '127.0.0.1:8664' }));
  assert.doesNotThrow(() => assertAllowedOrigin({ host: '127.0.0.1:8664' }));
  assert.throws(
    () => assertAllowedOrigin({ origin: 'http://evil.example:8664', host: 'evil.example:8664' }),
    error => error.statusCode === 403
  );
});

test('a rebound host name is rejected even when the browser sends no Origin', async () => {
  const { assertAllowedOrigin } = await securityModule();
  for (const host of ['evil.example:8664', 'studio.internal', '192.168.1.5:8664', '']) {
    assert.throws(
      () => assertAllowedOrigin({ host }),
      error => error.statusCode === 403,
      `host ${host || '(empty)'} must not be served without an Origin header`
    );
  }
  assert.doesNotThrow(() => assertAllowedOrigin({ host: 'localhost:8664' }));
  assert.doesNotThrow(() => assertAllowedOrigin({ host: '[::1]:8664' }));
});

test('JSON reader rejects a body over the configured byte limit', async () => {
  const { readJsonBody } = await securityModule();
  const req = Readable.from([Buffer.from(`{"text":"${'x'.repeat(100)}"}`)]);
  await assert.rejects(readJsonBody(req, { maxBytes: 32 }), error => error.statusCode === 413);
});

test('masked saved profile cannot redirect its stored API key', async () => {
  const { resolveApiTestProfile } = await securityModule();
  const saved = {
    modelProfiles: [{ id: 'main', baseUrl: 'https://trusted.example/v1', apiKey: 'secret', model: 'trusted-model' }]
  };
  const resolved = resolveApiTestProfile(saved, {
    id: 'main',
    baseUrl: 'https://evil.example/v1',
    apiKey: '********',
    model: 'evil-model'
  });
  assert.deepEqual(resolved, saved.modelProfiles[0]);
});

test('private configuration files are restricted to the current user and SYSTEM', async () => {
  const security = await securityModule();
  assert.equal(typeof security.hardenPrivateFilePermissions, 'function');
  const directory = mkdtempSync(join(tmpdir(), 'writing-studio-private-'));
  const file = join(directory, 'config.json');
  writeFileSync(file, '{"apiKey":"test-only"}');
  try {
    security.hardenPrivateFilePermissions(file);
    if (process.platform === 'win32') {
      const script = [
        '$acl = [System.IO.File]::GetAccessControl($env:WRITING_STUDIO_TEST_PRIVATE_FILE)',
        '$sidType = [System.Security.Principal.SecurityIdentifier]',
        '$rules = @($acl.Access | ForEach-Object { [ordered]@{ sid = $_.IdentityReference.Translate($sidType).Value; type = $_.AccessControlType.ToString(); rights = $_.FileSystemRights.ToString() } })',
        '$result = [ordered]@{ current = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value; rules = $rules }',
        '$result | ConvertTo-Json -Compress -Depth 4'
      ].join('; ');
      const inspected = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        encoding: 'utf8',
        windowsHide: true,
        env: { ...process.env, WRITING_STUDIO_TEST_PRIVATE_FILE: file }
      });
      assert.equal(inspected.status, 0, inspected.stderr);
      const acl = JSON.parse(inspected.stdout.trim());
      const rules = Array.isArray(acl.rules) ? acl.rules : [acl.rules];
      assert.deepEqual(new Set(rules.map(rule => rule.sid)), new Set([acl.current, 'S-1-5-18']));
      assert.equal(rules.every(rule => rule.type === 'Allow' && rule.rights.includes('FullControl')), true);
    } else {
      assert.equal(statSync(file).mode & 0o777, 0o600);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Obsidian note paths must stay inside the selected Vault', async () => {
  const { resolveObsidianNotePath } = await import('../lib.mjs');
  assert.equal(typeof resolveObsidianNotePath, 'function');
  const vault = mkdtempSync(join(tmpdir(), 'writing-studio-vault-'));
  try {
    assert.match(resolveObsidianNotePath(vault, '小说/关系图谱.md'), /关系图谱\.md$/);
    assert.throws(() => resolveObsidianNotePath(vault, '../outside.md'), /Vault/);
    assert.throws(() => resolveObsidianNotePath(vault, '小说/关系图谱.txt'), /\.md/);
  } finally {
    rmSync(vault, { recursive: true, force: true });
  }
});

test('HTTP bridge routes never forward a client-provided script path', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(server, /scriptPath:\s*body\.scriptPath/);
});
