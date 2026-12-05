// Obsidian vault 同步层（新增模块，不改动既有落盘逻辑）。
// 作用：当配置了 obsidianVault 时，把 Writing Studio 生成的章节/沉淀/设定/评分
// 以 Obsidian 友好的 Markdown（含 YAML frontmatter）写入 vault 的 WritingStudio 子目录。
// 设计原则：
//   1) 纯加法：仅读取 config，不修改任何已有函数的行为；
//   2) 原子写入：先写 .tmp 再 rename，避免 Obsidian 实时索引读到半截文件；
//   3) 失败降级：任何写入异常都不应影响主流程，由调用方 try/catch 兜底。
import fs from 'node:fs';
import path from 'node:path';

const SYNC_SUBDIR = 'WritingStudio';

// 解析配置中的 Obsidian vault 设置。
// 优先级：config.obsidianVault > 环境变量 WRITING_STUDIO_OBSIDIAN_VAULT。
// enabled 仅在配置了 vault 且 obsidianSyncEnabled !== false 时为 true。
export function resolveObsidianConfig(config = {}) {
  const rawVault = String(
    config?.obsidianVault || process.env.WRITING_STUDIO_OBSIDIAN_VAULT || ''
  ).trim();
  const enabled = Boolean(rawVault) && config?.obsidianSyncEnabled !== false;
  const vault = rawVault
    ? path.resolve(rawVault.replace(/^["']|["']$/g, '').replace(/\//g, path.sep))
    : '';
  const syncDir = vault ? path.join(vault, SYNC_SUBDIR) : '';
  return { enabled, vault, syncDir };
}

function safeName(value = '', fallback = '未命名') {
  const cleaned = String(value || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/, '')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

function padChapterNumber(num = '') {
  const n = Number.parseInt(num, 10);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(n).padStart(3, '0');
}

// 原子写入：先写临时文件再 rename，规避 Obsidian 实时索引导致的半截内容。
function atomicWrite(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, { encoding: 'utf8' });
  try {
    fs.renameSync(tmp, filePath);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch {}
    throw error;
  }
}

function toFrontmatter(fields = {}) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      lines.push(`${key}:`);
      for (const item of value) lines.push(`  - ${String(item)}`);
    } else {
      const text = String(value).replace(/\r?\n/g, ' ').trim();
      lines.push(`${key}: ${text}`);
    }
  }
  lines.push('---', '');
  return lines.join('\n');
}

function vaultIsUsable(vault) {
  if (!vault) return false;
  try {
    return fs.statSync(vault).isDirectory();
  } catch {
    return false;
  }
}

// 创建一个可由 Obsidian 打开的 vault 目录（含 .obsidian 配置夹）。
export function ensureObsidianVault(vault) {
  if (!vault) throw new Error('未配置 obsidianVault 路径');
  fs.mkdirSync(vault, { recursive: true });
  const obsidianDir = path.join(vault, '.obsidian');
  if (!fs.existsSync(obsidianDir)) {
    fs.mkdirSync(obsidianDir, { recursive: true });
    const appJson = path.join(obsidianDir, 'app.json');
    if (!fs.existsSync(appJson)) fs.writeFileSync(appJson, '{}\n', 'utf8');
  }
  fs.mkdirSync(path.join(vault, SYNC_SUBDIR), { recursive: true });
  return vault;
}

// 查询当前 vault 状态：是否启用、是否存在、是否可写、是否是合法 vault。
export function obsidianStatus(config = {}) {
  const { enabled, vault, syncDir } = resolveObsidianConfig(config);
  const exists = vault ? (() => { try { return fs.statSync(vault).isDirectory(); } catch { return false; } })() : false;
  const isVault = exists ? fs.existsSync(path.join(vault, '.obsidian')) : false;
  let writable = false;
  if (exists) {
    try {
      const probe = path.join(vault, `.ws-write-probe-${process.pid}.tmp`);
      fs.writeFileSync(probe, 'ok', 'utf8');
      fs.unlinkSync(probe);
      writable = true;
    } catch { writable = false; }
  }
  return { enabled, vault, syncDir, exists, isVault, writable };
}

// 同步章节正文到 vault：WritingStudio/正文/第XXX章-标题.md
export function syncChapterToObsidian(config, chapter = {}) {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const chapterNumber = String(chapter.chapterNumber || '').trim();
  const title = String(chapter.title || (chapterNumber ? `第${chapterNumber}章` : '未命名章节')).trim();
  const pad = padChapterNumber(chapterNumber);
  const fileName = `${pad ? `第${pad}章-` : ''}${safeName(title, '未命名章节')}.md`;
  const relPath = path.join(SYNC_SUBDIR, '正文', fileName);
  const filePath = path.join(vault, relPath);

  const content = String(chapter.content || '');
  const front = toFrontmatter({
    title,
    chapter: chapterNumber,
    genre: chapter.genre,
    project: chapter.projectPath ? path.basename(chapter.projectPath) : '',
    savedAt: chapter.savedAt || new Date().toISOString(),
    source: 'writing-studio'
  });
  atomicWrite(filePath, `${front}${content}`);
  return { synced: true, filePath, relPath, fileName };
}

// 同步“沉淀/记忆”片段到 vault：WritingStudio/沉淀/第XXX章-沉淀.md
export function syncMemoryToObsidian(config, memory = {}) {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const chapterNumber = String(memory.chapterNumber || '').trim();
  const pad = padChapterNumber(chapterNumber);
  const fileName = `${pad ? `第${pad}章-` : ''}沉淀.md`;
  const relPath = path.join(SYNC_SUBDIR, '沉淀', fileName);
  const filePath = path.join(vault, relPath);

  const front = toFrontmatter({
    chapter: chapterNumber,
    kind: 'memory',
    savedAt: memory.savedAt || new Date().toISOString(),
    source: 'writing-studio'
  });
  atomicWrite(filePath, `${front}${String(memory.content || '')}`);
  return { synced: true, filePath, relPath, fileName };
}

// 同步“设定/文风/样章”到 vault：WritingStudio/设定/{name}.md
export function syncSettingToObsidian(config, setting = {}) {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const name = safeName(setting.name, '未命名设定');
  const relPath = path.join(SYNC_SUBDIR, '设定', `${name}.md`);
  const filePath = path.join(vault, relPath);

  const front = toFrontmatter({
    name,
    kind: 'setting',
    savedAt: setting.savedAt || new Date().toISOString(),
    source: 'writing-studio'
  });
  atomicWrite(filePath, `${front}${String(setting.content || '')}`);
  return { synced: true, filePath, relPath, fileName: `${name}.md` };
}

// 同步“评分/评审”到 vault：WritingStudio/评审/第XXX章-评分.md
export function syncScoreToObsidian(config, score = {}) {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const chapterNumber = String(score.chapterNumber || '').trim();
  const pad = padChapterNumber(chapterNumber);
  const fileName = `${pad ? `第${pad}章-` : ''}评分.md`;
  const relPath = path.join(SYNC_SUBDIR, '评审', fileName);
  const filePath = path.join(vault, relPath);

  const front = toFrontmatter({
    chapter: chapterNumber,
    kind: 'score',
    total: score.total,
    savedAt: score.savedAt || new Date().toISOString(),
    source: 'writing-studio'
  });
  atomicWrite(filePath, `${front}${String(score.content || '')}`);
  return { synced: true, filePath, relPath, fileName };
}

function listMarkdownFiles(dir) {
  const out = [];
  const walk = (current) => {
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { walk(full); continue; }
      if (entry.isFile() && /\.(md|markdown)$/i.test(entry.name)) out.push(full);
    }
  };
  walk(dir);
  return out;
}

// 项目级一键同步：把某个小说项目根目录下的正文/沉淀/设定/评审镜像到 vault。
// 覆盖“沉淀、评分在流水线内部落盘”的场景，无需侵入流水线逻辑。
export function syncProjectToObsidian(config, projectRoot = '') {
  const { enabled, vault } = resolveObsidianConfig(config);
  if (!enabled) return { synced: false, reason: 'obsidian-disabled' };
  if (!vaultIsUsable(vault)) return { synced: false, reason: 'vault-unavailable' };

  const root = String(projectRoot || '').trim() ? path.resolve(projectRoot) : '';
  if (!root) return { synced: false, reason: 'no-project' };
  let stat;
  try { stat = fs.statSync(root); } catch { return { synced: false, reason: 'project-unavailable' }; }
  if (!stat.isDirectory()) return { synced: false, reason: 'project-not-directory' };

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
      try { if (!fs.statSync(src).isDirectory()) continue; } catch { continue; }
      for (const file of listMarkdownFiles(src)) {
        try {
          const rel = path.relative(src, file);
          const destPath = path.join(vault, SYNC_SUBDIR, target, rel);
          atomicWrite(destPath, fs.readFileSync(file, 'utf8'));
          copied.push(path.relative(vault, destPath));
        } catch (error) {
          skipped.push({ file, error: error?.message || String(error) });
        }
      }
    }
  }
  return { synced: true, count: copied.length, copied, skipped };
}
