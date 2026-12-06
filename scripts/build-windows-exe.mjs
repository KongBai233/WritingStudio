#!/usr/bin/env node
// Build a standalone Windows x64 .exe for Hermes Writing Studio using Node.js 25+ --build-sea.
// Usage: node scripts/build-windows-exe.mjs [--out-dir dist]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.dirname(__dirname);
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = String(pkg.version || '1.0.1').trim();

const args = process.argv.slice(2);
let outDir = path.join(rootDir, 'dist');
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--out-dir' && args[i + 1]) {
    outDir = path.resolve(args[i + 1]);
    i += 1;
  }
}

const RUNTIME_DIRS = ['public', 'novel-skill-adapters', path.join('.hermes', 'skills')];
const RUNTIME_FILES = ['package.json'];

function collectRuntimeFiles() {
  const files = new Map();
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.mjs')) {
      files.set(entry.name, path.join(rootDir, entry.name));
    }
  }
  for (const rel of RUNTIME_FILES) {
    const abs = path.join(rootDir, rel);
    if (fs.existsSync(abs)) files.set(rel.replace(/\\/g, '/'), abs);
  }
  const walk = (baseRel) => {
    const absDir = path.join(rootDir, baseRel);
    if (!fs.existsSync(absDir)) return;
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const rel = path.join(baseRel, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '__pycache__' || entry.name === '.git') continue;
        walk(rel);
      } else if (entry.isFile()) {
        files.set(rel.replace(/\\/g, '/'), path.join(rootDir, rel));
      }
    }
  };
  for (const dir of RUNTIME_DIRS) walk(dir);
  return files;
}

const collected = collectRuntimeFiles();
const entries = [...collected.entries()].sort((a, b) => a[0].localeCompare(b[0]));
const payload = {
  version,
  files: entries.map(([rel, abs]) => [rel, fs.readFileSync(abs).toString('base64')])
};
const bundleJson = Buffer.from(JSON.stringify(payload), 'utf8');
const bundleGz = zlib.gzipSync(bundleJson, { level: 9 });
const bundleHash = crypto.createHash('sha256').update(bundleGz).digest('hex').slice(0, 12);

const stageDir = path.join(outDir, '.sea-build');
fs.mkdirSync(stageDir, { recursive: true });
const bundlePath = path.join(stageDir, 'bundle.json.gz');
fs.writeFileSync(bundlePath, bundleGz);

const seaEntrySource = `
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const sea = require('node:sea');

const APP_VERSION = ${JSON.stringify(version)};
const BUNDLE_HASH = ${JSON.stringify(bundleHash)};

function parseCliArgs(argv) {
  const opts = { port: '', host: '', noBrowser: false, showVersion: false, reextract: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--version' || arg === '-v') opts.showVersion = true;
    else if (arg === '--no-browser') opts.noBrowser = true;
    else if (arg === '--reextract') opts.reextract = true;
    else if (arg === '--port' && argv[i + 1]) { opts.port = String(argv[++i]); }
    else if (arg === '--host' && argv[i + 1]) { opts.host = String(argv[++i]); }
  }
  return opts;
}

function probeHealth(host, port) {
  return new Promise(resolve => {
    const req = http.get({ host, port, path: '/api/health', timeout: 1500 }, res => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {}
}

function extractBundle(targetDir, force) {
  const marker = path.join(targetDir, '.extracted-ok');
  if (!force && fs.existsSync(marker)) return;
  fs.mkdirSync(targetDir, { recursive: true });
  const raw = Buffer.from(sea.getRawAsset('bundle.json.gz'));
  const payload = JSON.parse(zlib.gunzipSync(raw).toString('utf8'));
  for (const [relPath, b64] of payload.files) {
    const dest = path.join(targetDir, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.from(b64, 'base64'));
  }
  fs.writeFileSync(marker, JSON.stringify({ version: APP_VERSION, hash: BUNDLE_HASH, extractedAt: new Date().toISOString() }), 'utf8');
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.showVersion) {
    console.log('Hermes Writing Studio v' + APP_VERSION);
    return;
  }

  const host = opts.host || process.env.WRITING_STUDIO_HOST || '127.0.0.1';
  const port = Number(opts.port || process.env.WRITING_STUDIO_PORT || 8664);
  const url = 'http://' + (host === '0.0.0.0' ? '127.0.0.1' : host) + ':' + port;

  if (await probeHealth(host === '0.0.0.0' ? '127.0.0.1' : host, port)) {
    console.log('Hermes Writing Studio v' + APP_VERSION + ' 已在运行：' + url);
    if (!opts.noBrowser) openBrowser(url);
    return;
  }

  process.env.WRITING_STUDIO_HOST = host;
  process.env.WRITING_STUDIO_PORT = String(port);

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), '.hermes');
  const extractDir = path.join(localAppData, 'HermesWritingStudio', 'app-' + APP_VERSION + '-' + BUNDLE_HASH);
  console.log('Hermes Writing Studio v' + APP_VERSION + ' 正在启动...');
  extractBundle(extractDir, opts.reextract);

  const serverEntry = path.join(extractDir, 'server.mjs');
  const appRequire = createRequire(path.join(extractDir, 'package.json'));
  appRequire(serverEntry);

  const checkHost = host === '0.0.0.0' ? '127.0.0.1' : host;
  for (let i = 0; i < 60; i += 1) {
    if (await probeHealth(checkHost, port)) {
      console.log('访问地址：' + url + '（关闭此窗口即可停止服务）');
      if (!opts.noBrowser) openBrowser(url);
      return;
    }
    await new Promise(r => setTimeout(r, 200));
  }
  console.warn('服务启动超时，请检查端口 ' + port + ' 是否被占用。');
}

main().catch(err => {
  console.error('Hermes Writing Studio 启动失败：', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
`;

const seaEntryPath = path.join(stageDir, 'sea-entry.cjs');
fs.writeFileSync(seaEntryPath, seaEntrySource.trimStart(), 'utf8');

const exeName = `HermesWritingStudio-v${version}-win-x64.exe`;
const exePath = path.join(outDir, exeName);
const seaConfigPath = path.join(stageDir, 'sea-config.json');
fs.writeFileSync(seaConfigPath, JSON.stringify({
  main: seaEntryPath,
  output: exePath,
  disableExperimentalSEAWarning: true,
  assets: {
    'bundle.json.gz': bundlePath
  }
}, null, 2), 'utf8');

console.log(`Building ${exeName} (${entries.length} files, compressed bundle ${(bundleGz.length / 1024).toFixed(1)} KB)...`);
const build = spawnSync(process.execPath, ['--build-sea', seaConfigPath], {
  cwd: rootDir,
  stdio: 'inherit'
});
if (build.status !== 0) {
  process.exit(build.status || 1);
}

const exeHash = crypto.createHash('sha256').update(fs.readFileSync(exePath)).digest('hex');
const shaFile = path.join(outDir, 'SHA256SUMS.txt');
fs.writeFileSync(shaFile, `${exeHash}  ${exeName}\n`, 'utf8');
fs.rmSync(stageDir, { recursive: true, force: true });

const sizeMB = (fs.statSync(exePath).size / (1024 * 1024)).toFixed(2);
console.log(`Built: ${exePath} (${sizeMB} MB)`);
console.log(`SHA256: ${exeHash}`);
