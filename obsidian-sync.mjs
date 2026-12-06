// Obsidian vault 同步层（纯加法模块，不改动既有落盘逻辑）。
// 作用：当配置了 obsidianVault 时，把 Writing Studio 生成的章节/沉淀/设定/评分
// 以 Obsidian 友好的 Markdown（含规范转义的 YAML frontmatter）写入 vault 的 WritingStudio 子目录。
// 设计原则：
//   1) 项目隔离：带项目上下文时写入 WritingStudio/<项目名>/{正文,沉淀,设定,评审}，避免多书覆盖；
//   2) 路径安全：所有读写都校验位于 Vault / 项目根目录内，防路径穿越与符号链接越界；
//   3) 原子写入：先写随机后缀 .tmp 再 rename，避免 Obsidian 实时索引读到半截文件；
//   4) 失败降级：同步异常由调用方兜底，不影响主流程落盘。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertSafeContainedPath } from './project-ownership.mjs';

const SYNC_SUBDIR = 'WritingStudio';
export const ALLOWED_OBSIDIAN_SYNC_KINDS = Object.freeze(['chapter', 'memory', 'setting', 'score']);

function badRequestError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function cleanVaultInput(raw = '') {
  return String(raw || '').trim().replace(/^["']|["']$/g, '').trim();
}

export function normalizeObsidianConfigFields(config = {}) {
  const base = config && typeof config === 'object' ? config : {};
  const obsidianVault = cleanVaultInput(base.obsidianVault || '');
  const obsidianSyncEnabled = base.obsidianSyncEnabled !== false;
  return { ...base, obsidianVault, obsidianSyncEnabled };
}

export function assertValidVaultPath(rawVault = '') {
  const cleaned = cleanVaultInput(rawVault);
  if (!cleaned) throw badRequestError('未配置 obsidianVault 路径');
  if (cleaned.includes('\0')) throw badRequestError('Obsidian Vault 路径包含非法空字符');
  const resolved = path.resolve(cleaned.replace(/\//g, path.sep));
  if (path.parse(resolved).root === resolved) {
    throw badRequestError('Obsidian Vault 路径不能指向磁盘根目录，请选择具体文件夹');
  }
  return resolved;
}

// 解析配置中的 Obsidian vault 设置。
// 优先级：config.obsidianVault > 环境变量 WRITING_STUDIO_OBSIDIAN_VAULT。
// enabled 仅在配置了 vault 且 obsidianSyncEnabled !== false 时为 true。
export function resolveObsidianConfig(config = {}) {
  const fromConfig = cleanVaultInput(config?.obsidianVault || '');
  const fromEnv = cleanVaultInput(process.env.WRITING_STUDIO_OBSIDIAN_VAULT || '');
  const rawVault = fromConfig || fromEnv;
  const source = fromConfig ? 'config' : (fromEnv ? 'env' : 'none');
  const obsidianSyncEnabled = config?.obsidianSyncEnabled !== false;
  const configured = Boolean(rawVault);
  const enabled = configured && obsidianSyncEnabled;
  let vault = '';
  if (rawVault && !rawVault.includes('\0')) {
    const resolved = path.resolve(rawVault.replace(/\//g, path.sep));
    if (path.parse(resolved).root !== resolved) vault = resolved;
  }
  const syncDir = vault ? path.join(vault, SYNC_SUBDIR) : '';
  return { enabled: Boolean(enabled && vault), configured, source, vault, syncDir, obsidianSyncEnabled };
}

function safeName(value = '', fallback = '未命名') {
  const cleaned = String(value || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 120);
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

export function resolveProjectNamespace(item = {}) {
  const explicitName = String(item?.projectName || '').trim();
  if (explicitName) return safeName(explicitName, '');
  const rawProjectPath = cleanVaultInput(item?.projectPath || '');
  if (!rawProjectPath || rawProjectPath.includes('\0')) return '';
  const resolved = path.resolve(rawProjectPath.replace(/\//g, path.sep));
  const base = path.basename(resolved);
  if (!base || base === path.parse(resolved).root) return '';
  return safeName(base, '');
}

function padChapterNumber(num = '') {
  const n = Number.parseInt(num, 10);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(n).padStart(3, '0');
}

const YAML_RESERVED_PATTERN = /^(?:true|false|yes|no|on|off|null|~|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/i;
const YAML_UNSAFE_CHARS_PATTERN = /[:#\[\]{},&*!|>'"%@`\\\r\n\t]|^\s|\s$|^[?-](?:\s|$)/;

function formatYamlScalar(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const text = String(value).replace(/\r?\n/g, ' ').trim();
  if (!text || YAML_RESERVED_PATTERN.test(text) || YAML_UNSAFE_CHARS_PATTERN.test(text)) {
    return JSON.stringify(text);
  }
  return text;
}

export function toFrontmatter(fields = {}) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      lines.push(`${key}:`);
      for (const item of value) lines.push(`  - ${formatYamlScalar(item)}`);
    } else {
      lines.push(`${key}: ${formatYamlScalar(value)}`);
    }
  }
  lines.push('---', '');
  return lines.join('\n');
}

function vaultIsUsable(vault) {
  if (!vault) return false;
  try {
    const stat = fs.statSync(vault);
    return stat.isDirectory() && path.parse(vault).root !== vault;
  } catch {
    return false;
  }
}

// 原子写入（带 Vault 边界与防符号链接越界校验）：先写临时文件再 rename。
function atomicWrite(vault, filePath, content) {
  assertSafeContainedPath(vault, filePath, 'Obsidian 同步路径');
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  assertSafeContainedPath(vault, filePath, 'Obsidian 同步路径');
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  assertSafeContainedPath(vault, tmp, 'Obsidian 同步临时路径');
  fs.writeFileSync(tmp, content, { encoding: 'utf8' });
  try {
    fs.renameSync(tmp, filePath);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch {}
    throw error;
  }
}

function buildSyncTarget(vault, category, fileName, projectNamespace = '') {
  const segments = projectNamespace
    ? [SYNC_SUBDIR, projectNamespace, category, fileName]
    : [SYNC_SUBDIR, category, fileName];
  const relPath = path.join(...segments);
  const filePath = path.join(vault, relPath);
  assertSafeContainedPath(vault, filePath, 'Obsidian 同步路径');
  return { relPath, filePath };
}

// 创建一个可由 Obsidian 打开的 vault 目录（含 .obsidian 配置夹）。
export function ensureObsidianVault(rawVault) {
  const vault = assertValidVaultPath(rawVault);
  fs.mkdirSync(vault, { recursive: true });
  const obsidianDir = path.join(vault, '.obsidian');
  assertSafeContainedPath(vault, obsidianDir, 'Obsidian 配置目录');
  if (!fs.existsSync(obsidianDir)) {
    fs.mkdirSync(obsidianDir, { recursive: true });
  }
  assertSafeContainedPath(vault, obsidianDir, 'Obsidian 配置目录');
  const appJson = path.join(obsidianDir, 'app.json');
  assertSafeContainedPath(vault, appJson, 'Obsidian 配置文件');
  if (!fs.existsSync(appJson)) fs.writeFileSync(appJson, '{}\n', 'utf8');

  const syncDir = path.join(vault, SYNC_SUBDIR);
  assertSafeContainedPath(vault, syncDir, 'Obsidian 同步目录');
  fs.mkdirSync(syncDir, { recursive: true });
  assertSafeContainedPath(vault, syncDir, 'Obsidian 同步目录');
  return vault;
}

// 查询当前 vault 状态：是否启用、是否存在、是否可写、是否是合法 vault。
export function obsidianStatus(config = {}) {
  const { enabled, configured, source, vault, syncDir, obsidianSyncEnabled } = resolveObsidianConfig(config);
  const exists = vaultIsUsable(vault);
  let isVault = false;
  if (exists) {
    try {
      const obsidianDir = path.join(vault, '.obsidian');
      assertSafeContainedPath(vault, obsidianDir, 'Obsidian 配置目录');
      isVault = fs.existsSync(obsidianDir);
    } catch {
      isVault = false;
    }
  }
  let writable = false;
  if (exists) {
    const probe = path.join(vault, `.ws-write-probe-${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.tmp`);
    try {
      assertSafeContainedPath(vault, probe, 'Obsidian 写入探测路径');
      fs.writeFileSync(probe, 'ok', 'utf8');
      writable = true;
    } catch {
      writable = false;
    } finally {
      try { if (fs.existsSync(probe)) fs.unlinkSync(probe); } catch {}
    }
  }
  return { enabled, configured, source, vault, syncDir, obsidianSyncEnabled, exists, isVault, writable };
}

// 同步章节正文到 vault：WritingStudio/[<项目名>/]正文/第XXX章-标题.md
export function syncChapterToObsidian(config, chapter = {}) {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const chapterNumber = String(chapter.chapterNumber || '').trim();
  const title = String(chapter.title || (chapterNumber ? `第${chapterNumber}章` : '未命名章节')).trim();
  const pad = padChapterNumber(chapterNumber);
  const fileName = `${pad ? `第${pad}章-` : ''}${safeName(title, '未命名章节')}.md`;
  const projectNamespace = resolveProjectNamespace(chapter);
  const { relPath, filePath } = buildSyncTarget(vault, '正文', fileName, projectNamespace);

  const content = String(chapter.content || '');
  const front = toFrontmatter({
    title,
    chapter: chapterNumber,
    genre: chapter.genre,
    project: projectNamespace,
    savedAt: chapter.savedAt || new Date().toISOString(),
    source: 'writing-studio'
  });
  atomicWrite(vault, filePath, `${front}${content}`);
  return { synced: true, filePath, relPath, fileName, projectNamespace };
}

// 同步“沉淀/记忆”片段到 vault：WritingStudio/[<项目名>/]沉淀/第XXX章-沉淀.md
export function syncMemoryToObsidian(config, memory = {}) {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const chapterNumber = String(memory.chapterNumber || '').trim();
  const pad = padChapterNumber(chapterNumber);
  const fileName = `${pad ? `第${pad}章-` : ''}沉淀.md`;
  const projectNamespace = resolveProjectNamespace(memory);
  const { relPath, filePath } = buildSyncTarget(vault, '沉淀', fileName, projectNamespace);

  const front = toFrontmatter({
    chapter: chapterNumber,
    kind: 'memory',
    project: projectNamespace,
    savedAt: memory.savedAt || new Date().toISOString(),
    source: 'writing-studio'
  });
  atomicWrite(vault, filePath, `${front}${String(memory.content || '')}`);
  return { synced: true, filePath, relPath, fileName, projectNamespace };
}

// 同步“设定/文风/样章”到 vault：WritingStudio/[<项目名>/]设定/{name}.md
export function syncSettingToObsidian(config, setting = {}) {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const name = safeName(setting.name, '未命名设定');
  const fileName = `${name}.md`;
  const projectNamespace = resolveProjectNamespace(setting);
  const { relPath, filePath } = buildSyncTarget(vault, '设定', fileName, projectNamespace);

  const front = toFrontmatter({
    name,
    kind: 'setting',
    project: projectNamespace,
    savedAt: setting.savedAt || new Date().toISOString(),
    source: 'writing-studio'
  });
  atomicWrite(vault, filePath, `${front}${String(setting.content || '')}`);
  return { synced: true, filePath, relPath, fileName, projectNamespace };
}

// 同步“评分/评审”到 vault：WritingStudio/[<项目名>/]评审/第XXX章-评分.md
export function syncScoreToObsidian(config, score = {}) {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const chapterNumber = String(score.chapterNumber || '').trim();
  const pad = padChapterNumber(chapterNumber);
  const fileName = `${pad ? `第${pad}章-` : ''}评分.md`;
  const projectNamespace = resolveProjectNamespace(score);
  const { relPath, filePath } = buildSyncTarget(vault, '评审', fileName, projectNamespace);

  const front = toFrontmatter({
    chapter: chapterNumber,
    kind: 'score',
    project: projectNamespace,
    total: score.total,
    savedAt: score.savedAt || new Date().toISOString(),
    source: 'writing-studio'
  });
  atomicWrite(vault, filePath, `${front}${String(score.content || '')}`);
  return { synced: true, filePath, relPath, fileName, projectNamespace };
}

function listSafeMarkdownFiles(dir, projectRoot, skipped) {
  const out = [];
  const walk = (current) => {
    try {
      assertSafeContainedPath(projectRoot, current, '小说项目同步目录');
    } catch (error) {
      skipped.push({ file: current, error: error?.message || String(error) });
      return;
    }
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); }
    catch (error) {
      skipped.push({ file: current, error: error?.message || String(error) });
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        skipped.push({ file: full, error: '跳过符号链接文件或目录' });
        continue;
      }
      if (entry.isDirectory()) { walk(full); continue; }
      if (entry.isFile() && /\.(md|markdown)$/i.test(entry.name)) out.push(full);
    }
  };
  walk(dir);
  return out;
}

// 项目级一键同步：把某个小说项目根目录下的正文/沉淀/设定/评审按项目名隔离镜像到 vault。
export function syncProjectToObsidian(config, projectRoot = '', options = {}) {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const rawRoot = cleanVaultInput(projectRoot || '');
  const root = rawRoot && !rawRoot.includes('\0') ? path.resolve(rawRoot.replace(/\//g, path.sep)) : '';
  if (!root) return { synced: false, reason: 'no-project' };
  let stat;
  try { stat = fs.statSync(root); } catch { return { synced: false, reason: 'project-unavailable' }; }
  if (!stat.isDirectory()) return { synced: false, reason: 'project-not-directory' };

  const projectNamespace = resolveProjectNamespace({ projectName: options?.projectName, projectPath: root }) || '未命名项目';
  const mapping = [
    { dirs: ['正文', 'chapters', '小说_故事'], target: '正文' },
    { dirs: [path.join('.writing-studio', 'memory')], target: '沉淀' },
    { dirs: ['设定', '设定集', '故事设定'], target: '设定' },
    { dirs: ['评审'], target: '评审' }
  ];

  const copied = [];
  const skipped = [];
  for (const { dirs, target } of mapping) {
    for (const dir of dirs) {
      const src = path.join(root, dir);
      if (!fs.existsSync(src)) continue;
      let srcStat;
      try { srcStat = fs.lstatSync(src); } catch { continue; }
      if (srcStat.isSymbolicLink() || !srcStat.isDirectory()) {
        if (srcStat.isSymbolicLink()) skipped.push({ file: src, error: '跳过符号链接目录' });
        continue;
      }
      for (const file of listSafeMarkdownFiles(src, root, skipped)) {
        try {
          assertSafeContainedPath(root, file, '小说项目同步源文件');
          const rel = path.relative(src, file);
          if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
            skipped.push({ file, error: '源文件相对路径非法' });
            continue;
          }
          const destPath = path.join(vault, SYNC_SUBDIR, projectNamespace, target, rel);
          atomicWrite(vault, destPath, fs.readFileSync(file, 'utf8'));
          copied.push(path.relative(vault, destPath));
        } catch (error) {
          skipped.push({ file, error: error?.message || String(error) });
        }
      }
    }
  }
  return { synced: true, projectNamespace, count: copied.length, copied, skipped };
}
