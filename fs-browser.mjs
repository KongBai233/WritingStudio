// Safe local filesystem browser helpers for the built-in Web directory/file picker.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertSafeContainedPath, normalizeLocalPath } from './project-ownership.mjs';

const MAX_ENTRIES = 500;
const WINDOWS_SYSTEM_SKIP = new Set([
  '$recycle.bin',
  'system volume information',
  'recovery',
  'config.msi',
  'documents and settings',
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  'dumpstack.log.tmp'
]);

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export function discoverQuickRoots({ homeDir = os.homedir(), cwd = process.cwd() } = {}) {
  const roots = [];
  const seen = new Set();
  const pushRoot = (label, target, group = 'shortcut') => {
    if (!target) return;
    const resolved = path.resolve(target);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) return;
    try {
      if (!fs.statSync(resolved).isDirectory()) return;
    } catch {
      return;
    }
    seen.add(key);
    roots.push({ label, path: resolved, group });
  };

  if (homeDir) {
    pushRoot('桌面', path.join(homeDir, 'Desktop'));
    pushRoot('文档', path.join(homeDir, 'Documents'));
    pushRoot('用户目录', homeDir);
  }
  if (cwd) pushRoot('工作区', cwd);

  if (process.platform === 'win32') {
    for (let code = 67; code <= 90; code += 1) {
      const letter = String.fromCharCode(code);
      const drive = `${letter}:\\`;
      pushRoot(`${letter} 盘`, drive, 'drive');
    }
  } else {
    pushRoot('根目录 /', '/', 'drive');
  }
  return roots;
}

function resolveBrowsableDirectory(rawPath = '', fallbackDir = os.homedir()) {
  const cleaned = String(rawPath || '').trim().replace(/^["']|["']$/g, '').trim();
  if (cleaned.includes('\0')) throw httpError(400, '路径包含非法空字符');
  if (!cleaned) {
    const start = path.resolve(fallbackDir || process.cwd());
    return { dir: start, notice: '', selectedFile: '' };
  }

  let candidate;
  try {
    candidate = path.resolve(normalizeLocalPath(cleaned));
  } catch {
    candidate = path.resolve(cleaned);
  }

  try {
    const stat = fs.statSync(candidate);
    if (stat.isDirectory()) return { dir: candidate, notice: '', selectedFile: '' };
    if (stat.isFile()) return { dir: path.dirname(candidate), notice: '', selectedFile: candidate };
  } catch {
    // Fall back to nearest existing ancestor so user can navigate from a typed/uncreated path.
  }

  let current = candidate;
  while (true) {
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
    try {
      if (fs.statSync(current).isDirectory()) {
        return {
          dir: current,
          notice: `目录尚不存在，已定位到上级目录：${current}`,
          selectedFile: ''
        };
      }
    } catch {}
  }

  const fallback = path.resolve(fallbackDir || process.cwd());
  return {
    dir: fallback,
    notice: `无法访问指定路径，已返回默认目录：${fallback}`,
    selectedFile: ''
  };
}

export function listDirectoryEntries({
  path: rawPath = '',
  kind = 'directory',
  showHidden = false,
  homeDir = os.homedir(),
  cwd = process.cwd()
} = {}) {
  const mode = kind === 'file' ? 'file' : 'directory';
  const { dir, notice, selectedFile } = resolveBrowsableDirectory(rawPath, homeDir || cwd);

  let dirEntries;
  try {
    dirEntries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    throw httpError(403, `无法读取目录 ${dir}：${error?.message || String(error)}`);
  }

  const directories = [];
  const files = [];
  for (const entry of dirEntries) {
    const name = entry.name;
    const lower = name.toLowerCase();
    if (!showHidden && (name.startsWith('.') || WINDOWS_SYSTEM_SKIP.has(lower))) continue;
    const fullPath = path.join(dir, name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    let size = 0;
    let modifiedAt = '';
    try {
      const stat = fs.statSync(fullPath);
      isDir = stat.isDirectory();
      isFile = stat.isFile();
      size = isFile ? Number(stat.size || 0) : 0;
      modifiedAt = stat.mtime ? stat.mtime.toISOString() : '';
    } catch {
      if (!isDir && !isFile) continue;
    }

    if (isDir) {
      directories.push({ name, path: fullPath, kind: 'directory', size: 0, modifiedAt });
    } else if (mode === 'file' && isFile) {
      files.push({ name, path: fullPath, kind: 'file', size, modifiedAt });
    }
  }

  const byName = (a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
  directories.sort(byName);
  files.sort(byName);

  const combined = mode === 'file' ? [...directories, ...files] : directories;
  const truncated = combined.length > MAX_ENTRIES;
  const entries = truncated ? combined.slice(0, MAX_ENTRIES) : combined;
  const parsedParent = path.dirname(dir);
  const parentPath = parsedParent !== dir ? parsedParent : '';

  return {
    currentPath: dir,
    parentPath,
    kind: mode,
    selectedFile,
    notice,
    truncated,
    totalCount: combined.length,
    roots: discoverQuickRoots({ homeDir, cwd }),
    entries
  };
}

export function createDirectoryEntry({ parentPath = '', name = '' } = {}) {
  const rawParent = String(parentPath || '').trim().replace(/^["']|["']$/g, '').trim();
  if (!rawParent || rawParent.includes('\0')) throw httpError(400, '缺少有效的父目录路径');
  const resolvedParent = path.resolve(normalizeLocalPath(rawParent));
  let stat;
  try {
    stat = fs.statSync(resolvedParent);
  } catch {
    throw httpError(400, '父目录不存在');
  }
  if (!stat.isDirectory()) throw httpError(400, '父路径不是文件夹');

  const folderName = String(name || '').trim();
  if (!folderName
    || folderName === '.'
    || folderName === '..'
    || folderName.length > 120
    || /[<>:"/\\|?*\u0000-\u001f]/.test(folderName)
    || /^\.+|\.$/.test(folderName)) {
    throw httpError(400, '文件夹名称无效：不能包含路径分隔符或非法字符');
  }

  const targetPath = path.join(resolvedParent, folderName);
  assertSafeContainedPath(resolvedParent, targetPath, '新建文件夹路径');
  if (fs.existsSync(targetPath)) {
    throw httpError(409, `文件夹「${folderName}」已存在`);
  }
  fs.mkdirSync(targetPath);
  assertSafeContainedPath(resolvedParent, targetPath, '新建文件夹路径');
  return { created: true, name: folderName, path: targetPath };
}
