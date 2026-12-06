// Project path normalization, persistent project ownership, and path-containment security.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function normalizeLocalPath(inputPath = '') {
  let p = String(inputPath || '').trim().replace(/^[\'"]|[\'"]$/g, '');
  if (!p) throw new Error('请填写本地文件或文件夹路径');

  // Windows Explorer often copies WSL paths as UNC, e.g.
  // \\wsl.localhost\Ubuntu-24.04\home\administrator\project
  // or \\wsl$\Ubuntu\home\administrator\project. Inside WSL this is the
  // native Linux path after the distro segment, not a relative path.
  const wslUnc = p.match(/^(?:\\\\|\/\/)(?:wsl\.localhost|wsl\$)[\\/]([^\\/]+)[\\/](.*)$/i);
  if (wslUnc) {
    const rest = wslUnc[2].replace(/\\/g, '/').replace(/^\/+/, '');
    p = process.platform === 'win32'
      ? `\\\\wsl.localhost\\${wslUnc[1]}\\${rest.replace(/\//g, '\\')}`
      : `/${rest}`;
  } else {
    if (p.startsWith('~')) p = path.join(os.homedir(), p.slice(1));
    const wslDrive = p.match(/^\/mnt\/([A-Za-z])\/(.*)$/);
    if (process.platform === 'win32' && wslDrive) {
      p = `${wslDrive[1].toUpperCase()}:\\${wslDrive[2].replace(/\//g, '\\')}`;
    } else {
      const win = p.match(/^([A-Za-z]):[\\/](.*)$/);
      if (win && process.platform !== 'win32') p = `/mnt/${win[1].toLowerCase()}/${win[2].replace(/\\/g, '/')}`;
    }
  }

  return path.resolve(p);
}

export function normalizeProjectPathIdentity(value = '') {
  let normalized = String(value || '').trim().replace(/\\/g, '/');
  if (!normalized) return '';
  normalized = /^[A-Za-z]:\/+$/i.test(normalized)
    ? `${normalized.slice(0, 2)}/`
    : normalized.replace(/\/+$/, '');
  const windowsStyle = /^[A-Za-z]:\//.test(normalized)
    || /^\/\/[^/]+\/[^/]+(?:\/|$)/.test(normalized);
  return windowsStyle ? normalized.toLowerCase() : normalized;
}

export function portableRealpathSync(value = '', seenLinks = new Set()) {
  const normalized = normalizeLocalPath(value);
  try {
    return fs.realpathSync.native(normalized);
  } catch (nativeError) {
    if (process.platform !== 'win32') throw nativeError;
  }

  const parsed = path.parse(normalized);
  const segments = path.relative(parsed.root, normalized).split(path.sep).filter(Boolean);
  let current = parsed.root;
  for (const segment of segments) {
    const candidate = path.join(current, segment);
    const stat = fs.lstatSync(candidate);
    if (!stat.isSymbolicLink()) {
      current = candidate;
      continue;
    }
    const linkIdentity = normalizeProjectPathIdentity(candidate);
    if (seenLinks.has(linkIdentity)) {
      const error = new Error(`检测到循环目录链接：${candidate}`);
      error.code = 'ELOOP';
      throw error;
    }
    seenLinks.add(linkIdentity);
    const linkTarget = fs.readlinkSync(candidate);
    const resolvedTarget = path.isAbsolute(linkTarget)
      ? linkTarget
      : path.resolve(path.dirname(candidate), linkTarget);
    current = portableRealpathSync(resolvedTarget, seenLinks);
  }
  return path.resolve(current);
}

export function canonicalProjectPathIdentity(value = '') {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const normalized = normalizeLocalPath(raw);
  try { return normalizeProjectPathIdentity(portableRealpathSync(normalized)); }
  catch {
    // On Windows path.resolve grafts the current drive onto rootless POSIX
    // paths, which would misclassify a Linux-origin path as case-insensitive.
    if (process.platform === 'win32' && /^\/(?!\/|mnt\/[A-Za-z]\/)/.test(raw)) {
      return normalizeProjectPathIdentity(path.posix.normalize(raw));
    }
    return normalizeProjectPathIdentity(normalized);
  }
}

export const NOVEL_PROJECT_OWNER_DIRECTORY = '.writing-studio';
export const NOVEL_PROJECT_OWNER_FILE = 'project.json';
const NOVEL_PROJECT_CONTENT_OWNER_FILE = 'content-owner.json';
const PROJECT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function novelProjectOwnerRecord(projectPath = '', options = {}) {
  const root = normalizeLocalPath(projectPath);
  let canonicalRoot;
  try { canonicalRoot = portableRealpathSync(root); }
  catch { throw new Error(`小说项目目录不存在：${root}`); }
  if (!fs.statSync(canonicalRoot).isDirectory()) {
    throw new Error(`小说项目目录不存在：${root}`);
  }
  const ownerDirectory = path.join(canonicalRoot, NOVEL_PROJECT_OWNER_DIRECTORY);
  const ownerFile = path.join(ownerDirectory, NOVEL_PROJECT_OWNER_FILE);
  assertSafeContainedPath(canonicalRoot, ownerDirectory, '小说项目身份目录');
  assertSafeContainedPath(canonicalRoot, ownerFile, '小说项目身份文件');

  if (!fs.existsSync(ownerFile) && options.create === true) {
    fs.mkdirSync(ownerDirectory, { recursive: true });
    assertSafeContainedPath(canonicalRoot, ownerFile, '小说项目身份文件');
    const record = {
      version: 1,
      projectId: crypto.randomUUID(),
      createdAt: new Date().toISOString()
    };
    try {
      fs.writeFileSync(ownerFile, `${JSON.stringify(record, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }
  }

  if (!fs.existsSync(ownerFile)) throw new Error('小说项目缺少持久身份，请先重新读取项目目录');
  assertSafeContainedPath(canonicalRoot, ownerFile, '小说项目身份文件');
  let record;
  try { record = JSON.parse(fs.readFileSync(ownerFile, 'utf8')); }
  catch { throw new Error('小说项目身份文件损坏，已拒绝访问'); }
  const projectId = String(record?.projectId || '').trim().toLowerCase();
  if (!PROJECT_ID_PATTERN.test(projectId)) throw new Error('小说项目 UUID 无效，已拒绝访问');
  const normalizedRoot = normalizeProjectPathIdentity(canonicalRoot);
  return {
    projectPath: canonicalRoot,
    projectId,
    projectIdentity: `${normalizedRoot}#${projectId}`,
    ownerFile
  };
}

export function ensureNovelProjectOwner(projectPath = '') {
  const owner = novelProjectOwnerRecord(projectPath, { create: true });
  bindNovelProjectContentOwnerIfMissing(owner);
  return owner;
}

export function assertNovelProjectOwner(projectPath = '', expectedOwner = {}) {
  const actual = novelProjectOwnerRecord(projectPath);
  const expectedProjectId = String(
    typeof expectedOwner === 'string' ? expectedOwner : expectedOwner?.projectId || ''
  ).trim().toLowerCase();
  const expectedIdentity = String(
    typeof expectedOwner === 'object' ? expectedOwner?.projectIdentity || '' : ''
  ).trim();
  if (!expectedProjectId || actual.projectId !== expectedProjectId
    || (expectedIdentity && actual.projectIdentity !== expectedIdentity)) {
    throw new Error('小说项目身份已改变，已拒绝跨项目访问');
  }
  return actual;
}

function novelProjectContentOwnerPath(projectRoot = '') {
  return path.join(projectRoot, NOVEL_PROJECT_OWNER_DIRECTORY, NOVEL_PROJECT_CONTENT_OWNER_FILE);
}

function bindNovelProjectContentOwnerIfMissing(owner = {}) {
  const markerPath = novelProjectContentOwnerPath(owner.projectPath);
  assertSafeContainedPath(owner.projectPath, markerPath, '小说项目内容归属文件');
  if (fs.existsSync(markerPath)) return markerPath;
  fs.mkdirSync(path.dirname(markerPath), { recursive: true });
  assertSafeContainedPath(owner.projectPath, markerPath, '小说项目内容归属文件');
  try {
    fs.writeFileSync(markerPath, `${JSON.stringify({
      version: 1,
      projectPath: owner.projectPath,
      projectId: owner.projectId,
      projectIdentity: owner.projectIdentity,
      createdAt: new Date().toISOString()
    }, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }
  return markerPath;
}

export function assertNovelProjectContentOwner(projectPath = '', expectedOwner = {}) {
  const expectedProjectId = String(
    typeof expectedOwner === 'string' ? expectedOwner : expectedOwner?.projectId || ''
  ).trim().toLowerCase();
  const owner = expectedProjectId
    ? assertNovelProjectOwner(projectPath, expectedOwner)
    : novelProjectOwnerRecord(projectPath);
  const markerPath = bindNovelProjectContentOwnerIfMissing(owner);
  assertSafeContainedPath(owner.projectPath, markerPath, '小说项目内容归属文件');
  let marker;
  try { marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')); }
  catch { throw new Error('小说项目内容归属文件损坏，已拒绝访问'); }
  const markerProjectId = String(marker?.projectId || '').trim().toLowerCase();
  const markerIdentity = normalizeProjectPathIdentity(marker?.projectIdentity || '');
  if (markerProjectId !== owner.projectId
    || markerIdentity !== normalizeProjectPathIdentity(owner.projectIdentity)) {
    throw new Error('小说项目内容属于另一个项目 UUID，已拒绝交叉访问');
  }
  return { ...owner, contentOwnerFile: markerPath };
}

export function novelProjectIdentityFromValues(projectPath = '', projectId = '') {
  const normalizedPath = canonicalProjectPathIdentity(projectPath);
  const normalizedProjectId = String(projectId || '').trim().toLowerCase();
  if (!normalizedPath) return '';
  return normalizedProjectId ? `${normalizedPath}#${normalizedProjectId}` : normalizedPath;
}

export function isContainedPath(rootPath = '', targetPath = '') {
  const relative = path.relative(rootPath, targetPath);
  return relative === ''
    || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function nearestExistingPath(targetPath = '') {
  let current = path.resolve(targetPath);
  while (true) {
    try {
      fs.lstatSync(current);
      return current;
    } catch (error) {
      const windowsJunctionDescendant = process.platform === 'win32' && error?.code === 'UNKNOWN';
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR' && !windowsJunctionDescendant) throw error;
    }
    const parent = path.dirname(current);
    if (parent === current) return '';
    current = parent;
  }
}

export function assertSafeContainedPath(rootPath = '', targetPath = '', label = '目标路径') {
  const root = normalizeLocalPath(rootPath);
  const target = normalizeLocalPath(targetPath);
  if (!isContainedPath(root, target)) {
    throw new Error(`${label}越过允许的根目录，拒绝访问`);
  }

  let realRoot;
  try {
    realRoot = portableRealpathSync(root);
  } catch (error) {
    throw new Error(`${label}的根目录不存在或无法解析`, { cause: error });
  }

  const existingAncestor = nearestExistingPath(target);
  let realAncestor;
  try {
    realAncestor = portableRealpathSync(existingAncestor);
  } catch (error) {
    throw new Error(`${label}包含无法解析的链接，拒绝访问`, { cause: error });
  }
  if (!isContainedPath(realRoot, realAncestor)) {
    throw new Error(`${label}越过允许的根目录，拒绝访问`);
  }
  if (path.resolve(existingAncestor) === path.resolve(target)) {
    const targetStat = fs.statSync(existingAncestor);
    if (targetStat.isFile() && Number(targetStat.nlink || 1) > 1) {
      throw new Error(`${label}使用了多重硬链接，无法证明项目归属，拒绝访问`);
    }
  }
  return target;
}

export function assertSafeContainedTree(rootPath = '', treePath = '', label = '项目数据路径') {
  const root = normalizeLocalPath(rootPath);
  const start = assertSafeContainedPath(root, treePath, label);
  if (!fs.existsSync(start)) return;
  const visitedDirectories = new Set();

  function visit(current) {
    assertSafeContainedPath(root, current, label);
    const stat = fs.statSync(current);
    if (!stat.isDirectory()) return;
    const canonical = normalizeProjectPathIdentity(portableRealpathSync(current));
    if (visitedDirectories.has(canonical)) return;
    visitedDirectories.add(canonical);
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      visit(path.join(current, entry.name));
    }
  }

  visit(start);
}
