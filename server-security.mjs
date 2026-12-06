import path from 'node:path';
import { chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

export const DEFAULT_STUDIO_HOST = '127.0.0.1';
export const DEFAULT_JSON_LIMIT = 5 * 1024 * 1024;

const STUDIO_SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'"
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin'
});

export function studioSecurityHeaders() {
  return { ...STUDIO_SECURITY_HEADERS };
}

export function hardenPrivateFilePermissions(filePath = '') {
  const target = String(filePath || '').trim();
  if (!target) throw new TypeError('Private file path is required');
  if (process.platform !== 'win32') {
    chmodSync(target, 0o600);
    return;
  }

  const script = [
    "$ErrorActionPreference = 'Stop'",
    '$target = $env:WRITING_STUDIO_PRIVATE_FILE',
    '$acl = [System.IO.File]::GetAccessControl($target)',
    '$acl.SetAccessRuleProtection($true, $false)',
    'foreach ($rule in @($acl.Access)) { [void]$acl.RemoveAccessRuleAll($rule) }',
    '$rights = [System.Security.AccessControl.FileSystemRights]::FullControl',
    '$inheritance = [System.Security.AccessControl.InheritanceFlags]::None',
    '$propagation = [System.Security.AccessControl.PropagationFlags]::None',
    '$allow = [System.Security.AccessControl.AccessControlType]::Allow',
    '$current = [System.Security.Principal.WindowsIdentity]::GetCurrent().User',
    "$system = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')",
    'foreach ($sid in @($current, $system)) { $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid, $rights, $inheritance, $propagation, $allow)) }',
    '[System.IO.File]::SetAccessControl($target, $acl)'
  ].join('; ');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, WRITING_STUDIO_PRIVATE_FILE: target }
  });
  if (result.error || result.status !== 0) {
    const detail = String(result.stderr || result.error?.message || '').trim();
    throw new Error(`Unable to restrict private file permissions${detail ? `: ${detail}` : ''}`);
  }
}

export function staticContentType(extension = '') {
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml'
  };
  return types[extension] || 'application/octet-stream';
}

export function isPathInside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export class HttpBoundaryError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = 'HttpBoundaryError';
    this.statusCode = statusCode;
  }
}

const LOOPBACK_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

export function assertAllowedOrigin({ origin = '', host = '' } = {}) {
  let requestHost;
  try {
    requestHost = new URL(`http://${host}`);
  } catch {
    throw new HttpBoundaryError('Forbidden origin', 403);
  }
  // Browsers omit Origin on same-origin GET, so the Host header is the only
  // signal left to reject a DNS-rebinding name that resolves to loopback.
  if (!LOOPBACK_HOSTNAMES.includes(requestHost.hostname)) {
    throw new HttpBoundaryError('Forbidden origin', 403);
  }
  if (!origin) return;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new HttpBoundaryError('Forbidden origin', 403);
  }
  if (parsed.protocol !== 'http:' || parsed.host !== host) {
    throw new HttpBoundaryError('Forbidden origin', 403);
  }
}

export async function readJsonBody(req, { maxBytes = DEFAULT_JSON_LIMIT } = {}) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > maxBytes) throw new HttpBoundaryError('Request body too large', 413);
    chunks.push(buffer);
  }
  const body = Buffer.concat(chunks).toString('utf8');
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpBoundaryError('Invalid JSON request body', 400);
  }
}

export function resolveApiTestProfile(config = {}, incoming = {}) {
  if (incoming.apiKey && !String(incoming.apiKey).includes('*')) return { ...incoming };
  const saved = config.modelProfiles?.find(profile => profile.id === incoming.id);
  if (!saved) throw new HttpBoundaryError('Saved API profile not found', 404);
  return { ...saved };
}
