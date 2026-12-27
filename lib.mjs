import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unassessedNovelPublicationAssessment } from './novel-quality-verification.mjs';
import { formatNovelMemoryEvidence, rankNovelMemoryPassages } from './novel-memory-retrieval.mjs';
import { buildNovelCharacterStateContext, hasNovelMemoryChapterMismatch } from './novel-character-state.mjs';
import { BOOK_EXPORT_FORMATS, buildBookExportArtifact, cleanChapterForBookExport, sanitizeBookExportFilename } from './novel-book-export.mjs';
import { clamp, novelTargetStatus, mergeNovelContinuation, buildNovelContinuationPrompt, buildReviewPrompt, extractStructuredReviewFromOutput, scoreText } from './writing-scoring.mjs';
import { preview } from './history-store.mjs';
import {
  normalizeLocalPath,
  normalizeProjectPathIdentity,
  portableRealpathSync,
  canonicalProjectPathIdentity,
  NOVEL_PROJECT_OWNER_DIRECTORY,
  NOVEL_PROJECT_OWNER_FILE,
  novelProjectOwnerRecord,
  ensureNovelProjectOwner,
  assertNovelProjectOwner,
  assertNovelProjectContentOwner,
  novelProjectIdentityFromValues,
  isContainedPath,
  nearestExistingPath,
  assertSafeContainedPath,
  assertSafeContainedTree
} from './project-ownership.mjs';

const WRITING_KEYWORDS = [
  'article', 'writing', 'writer', 'blog', 'wechat', 'xiaohongshu', 'newsletter',
  'copywriting', 'seo', 'novel', 'story', 'book', 'humanizer', 'linkedin',
  'research-paper', 'deep-research', 'academic-deep-research', 'social-media-content',
  '文案', '写作', '文章', '小说', '公众号', '小红书'
];

export const DEFAULT_SKILLS = [
  'article-writing', 'blog-writer-cn', 'human-writing', 'humanizer-zh', 'humanizer',
  'copywriting', 'seo-content-writer', 'wechat-article-pro', 'xiaohongshu-hotspot-writer',
  'xiaohongshu-cn', 'xiaohongshu-deep-research', 'linkedin-content',
  'newsletter-creation-curation', 'newsletter-digest', 'content-creator',
  'deep-research-pro', 'academic-deep-research', 'book-writing', 'novel-generator',
  'open-novel-writing', 'novel-writer-structure', 'story-cog',
  'webnovel-init', 'webnovel-plan', 'webnovel-query', 'story-long-write',
  'webnovel-write', 'webnovel-review', 'story-deslop', 'webnovel-learn',
  'long-novel-architect', 'long-novel-master-outline', 'chapter-writer-cinematic', 'continuity-guardian',
  'webnovel-pacing-doctor', 'style-humanizer-fiction', 'chapter-revision-editor'
];

const DEFAULT_SKILL_META = {
  'article-writing': '通用长文写作：适合文章结构、论点展开、段落组织和完整初稿生成。',
  'blog-writer-cn': '中文技术博客：适合把技术方案、项目经验和教程写成清晰博客。',
  'human-writing': '真人感写作：降低模板味，增强自然表达、节奏变化和读者代入。',
  'humanizer-zh': '中文润色去 AI 味：适合让中文稿件更口语、更顺、更像真人写作。',
  'humanizer': '英文/通用润色去 AI 味：适合降低机械感和重复句式。',
  'copywriting': '营销文案：适合卖点提炼、转化文案、标题和行动号召。',
  'seo-content-writer': 'SEO 内容：适合关键词覆盖、搜索意图匹配和结构化文章。',
  'wechat-article-pro': '微信公众号深度文：适合开头钩子、观点递进、案例展开和结尾转发感。',
  'xiaohongshu-hotspot-writer': '小红书热点文：适合热点切入、标题封面感和种草表达。',
  'xiaohongshu-cn': '小红书中文笔记：适合生活方式、经验分享、清单和口语化表达。',
  'xiaohongshu-deep-research': '小红书深度调研：适合把资料整理成可读、有洞察的笔记。',
  'linkedin-content': 'LinkedIn 内容：适合职业观点、行业观察、个人品牌和英文帖文。',
  'newsletter-creation-curation': 'Newsletter 策划与编排：适合选题、栏目、导语和内容策展。',
  'newsletter-digest': 'Newsletter 摘要：适合把多条信息压缩成简洁导读。',
  'content-creator': '内容创作者通用：适合跨平台选题、脚本、标题和发布文案。',
  'deep-research-pro': '深度研究写作：适合资料归纳、事实链整理和长文研究报告。',
  'academic-deep-research': '学术深研：适合文献脉络、研究问题和学术化表达。',
  'book-writing': '书籍写作：适合章节结构、目录设计、长文本连续推进。',
  'novel-generator': '小说生成：适合创意扩写、角色设定、世界观和章节草稿。',
  'open-novel-writing': '开放式小说写作：适合自由续写、场景推进和人物互动。',
  'novel-writer-structure': '小说结构：适合主线、分卷、冲突链、伏笔和章节规划。',
  'story-cog': '故事认知与叙事诊断：适合检查动机、冲突、情绪和读者预期。',
  'webnovel-init': '网文项目初始化：适合建立长篇项目骨架、目录、约束文件和初始设定。',
  'webnovel-plan': '网文章纲规划：适合从总纲生成卷纲、时间线和后续章节蓝图。',
  'webnovel-query': '项目记忆查询：适合检索角色、设定、势力、伏笔和当前状态。',
  'story-long-write': '中文长篇网文写作：适合按网文方法推进长篇大纲、日更章节和续写。',
  'webnovel-write': 'webnovel-writer 写章链路：适合上下文组装、起草、审查、润色和提交。',
  'webnovel-review': '网文章节审查：适合检查章节质量、连续性、节奏和可发布性。',
  'story-deslop': '网文去 AI 味：适合清理模板句、解释腔、机械转折和空泛情绪。',
  'webnovel-learn': '项目经验沉淀：适合把成功写法和稳定偏好写回项目记忆。',
  'long-novel-architect': '长篇小说架构：适合百万字结构、分卷路线、角色弧光和伏笔表。',
  'long-novel-master-outline': '高质量长篇总纲：生成故事大纲、卷规划、高潮点、角色弧和伏笔回收账本。',
  'chapter-writer-cinematic': '电影感章节写作：适合场景、动作、感官、冲突升级和章节收束。',
  'continuity-guardian': '连续性守护：适合检查设定矛盾、角色状态、前文承接和伏笔。',
  'webnovel-pacing-doctor': '网文节奏医生：适合爽点、钩子、压力、反转和读者留存。',
  'style-humanizer-fiction': '小说文风真人化：适合去模板感、增强中文叙述自然度。',
  'chapter-revision-editor': '章节返修编辑：适合按反馈扩写、重写、补戏、润色和局部重构。'
};

function recommendedSkillPlaceholder(name) {
  return {
    name,
    description: DEFAULT_SKILL_META[name] || '推荐导入的写作技能：导入后可在创作时勾选参与提示词组装。',
    path: '',
    installed: false,
    source: 'recommended',
    status: '未导入'
  };
}

export function extractSkillMetadata(markdown, filePath = '') {
  const front = markdown.match(/^---\s*\n([\s\S]*?)\n---/);
  const data = {};
  if (front) {
    for (const line of front[1].split(/\r?\n/)) {
      const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (m) data[m[1]] = m[2].replace(/^[\"']|[\"']$/g, '').trim();
    }
  }
  const slug = path.basename(path.dirname(filePath)) || path.basename(filePath || 'skill');
  const bodyTitle = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return {
    name: data.name || slug,
    runName: slug,
    description: data.description || bodyTitle || '',
    path: filePath
  };
}

export function discoverWritingSkills(home = os.homedir(), options = {}) {
  const roots = [
    options.projectRoot ? path.join(options.projectRoot, '.hermes', 'skills') : '',
    path.join(home, '.hermes', 'skills'),
    path.join(home, '.config', 'hermes', 'skills')
  ].filter(Boolean);
  const found = new Map();
  for (const root of roots) walk(root, (file) => {
    if (path.basename(file) !== 'SKILL.md') return;
    try {
      const markdown = fs.readFileSync(file, 'utf8');
      const meta = extractSkillMetadata(markdown, file);
      const nameHaystack = meta.name.toLowerCase();
      const descHaystack = `${meta.description} ${file}`.toLowerCase();
      const nameMatch = WRITING_KEYWORDS.some(k => nameHaystack.includes(k.toLowerCase()));
      const descMatch = ['文章', '小说', '公众号', '小红书', 'newsletter', 'copywriting', 'seo article', 'blog post'].some(k => descHaystack.includes(k.toLowerCase()));
      const isWriting = DEFAULT_SKILLS.includes(meta.name) || nameMatch || descMatch;
      if (isWriting && !found.has(meta.name)) found.set(meta.name, { ...meta, installed: true, source: 'local', status: '可用' });
    } catch {}
  });
  for (const name of DEFAULT_SKILLS) {
    const normalizedDefault = normalizeSkillName(name);
    const hasEquivalent = [...found.keys()].some(existing => normalizeSkillName(existing) === normalizedDefault);
    if (!hasEquivalent) found.set(name, recommendedSkillPlaceholder(name));
  }
  return [...found.values()].sort((a, b) => Number(b.installed) - Number(a.installed) || a.name.localeCompare(b.name));
}

export function loadSelectedWritingSkillInstructions(selectedSkills = [], discoveredSkills = [], options = {}) {
  const selected = new Set((selectedSkills || []).map(normalizeSkillName).filter(Boolean));
  const requestedOrder = options.allowedNames?.length ? options.allowedNames : selectedSkills;
  const byName = new Map();
  for (const skill of discoveredSkills || []) {
    if (!skill?.installed || !skill.path) continue;
    byName.set(normalizeSkillName(skill.name), skill);
    byName.set(normalizeSkillName(skill.runName), skill);
  }
  const names = [];
  const blocks = [];
  const missing = [];
  const seen = new Set();
  for (const requested of requestedOrder || []) {
    const key = normalizeSkillName(requested);
    if (!key || seen.has(key) || !selected.has(key)) continue;
    const skill = byName.get(key);
    if (!skill || !fs.existsSync(skill.path)) {
      seen.add(key);
      missing.push(String(requested).trim());
      continue;
    }
    const runName = String(skill.runName || skill.name || requested).trim();
    const markdown = fs.readFileSync(skill.path, 'utf8').replace(/\r\n?/g, '\n').trim();
    seen.add(key);
    names.push(runName);
    blocks.push(`--- SKILL: ${runName} ---\n${markdown}`);
  }
  return { names, instructions: blocks.join('\n\n'), missing };
}

export function resolveRunSkillInstructions(selectedSkills = [], discoveredSkills = [], options = {}) {
  const uniqueSelected = [...new Set((selectedSkills || []).map(value => String(value || '').trim()).filter(Boolean))];
  const requiredSkills = [...new Set((options.requiredSkills || []).map(value => String(value || '').trim()).filter(Boolean))];
  const requestedSkills = [...new Set([...requiredSkills, ...uniqueSelected])];
  const withRequiredMissing = bundle => {
    const loaded = new Set(bundle.names.map(normalizeSkillName));
    return {
      ...bundle,
      requiredMissing: requiredSkills.filter(name => !loaded.has(normalizeSkillName(name)))
    };
  };
  if (!options.isChapterProse) {
    return withRequiredMissing(loadSelectedWritingSkillInstructions(requestedSkills, discoveredSkills));
  }
  const chapterSkills = [...new Set([
    ...(options.chapterSkills || []),
    ...requiredSkills,
    'long-novel-writer',
    'long-novel-generator'
  ])];
  const allowed = new Set(chapterSkills.map(normalizeSkillName));
  const selectedChapterSkills = requestedSkills.filter(name => allowed.has(normalizeSkillName(name)));
  return withRequiredMissing(loadSelectedWritingSkillInstructions(
    selectedChapterSkills,
    discoveredSkills,
    { allowedNames: chapterSkills }
  ));
}

function normalizeSkillName(name) {
  return String(name || '').toLowerCase().replace(/\s+/g, '-').replace(/_/g, '-');
}

function walk(dir, cb) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, cb);
    else cb(p);
  }
}

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.mdx', '.rst', '.csv', '.tsv', '.json', '.jsonl', '.yaml', '.yml',
  '.html', '.htm', '.xml', '.css', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.rb',
  '.go', '.rs', '.java', '.c', '.cpp', '.h', '.hpp', '.cs', '.php', '.sh', '.bat', '.ps1',
  '.log', '.ini', '.conf', '.toml', '.tex', '.org', '.text'
]);

const NOVEL_CHAPTER_DIRECTORY_NAMES = Object.freeze(['正文', '小说_故事', 'chapters']);
const NOVEL_PLANNING_DIRECTORY_NAMES = new Set([
  '立项',
  '大纲',
  '规格',
  '评审',
  '设定',
  '设定集',
  '故事设定'
]);
const NOVEL_INTERNAL_DIRECTORY_NAMES = new Set([
  '.writing-studio',
  '.story-system',
  '.webnovel'
]);

function novelDirectoryNameMatches(expected = '', actual = '') {
  if (process.platform !== 'win32') return expected === actual;
  return String(expected).toLowerCase() === String(actual).toLowerCase();
}

function isNovelChapterDirectoryName(value = '') {
  return NOVEL_CHAPTER_DIRECTORY_NAMES.some(name => novelDirectoryNameMatches(name, value));
}

function novelDirectoryNameSetHas(names, value = '') {
  return [...names].some(name => novelDirectoryNameMatches(name, value));
}
const CHAPTER_PROJECT_NAMESPACE_MARKER = '.writing-studio-project.json';
const CHAPTER_PROJECT_NAMESPACE_PATTERN = /-(?:[a-f0-9]{8}|[a-f0-9]{16})$/i;

export {
  normalizeLocalPath,
  normalizeProjectPathIdentity,
  canonicalProjectPathIdentity,
  ensureNovelProjectOwner,
  assertNovelProjectOwner,
  assertNovelProjectContentOwner,
  assertSafeContainedPath
} from './project-ownership.mjs';


function isLikelyTextFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (TEXT_EXTENSIONS.has(ext)) return true;
  if (!ext) return true;
  return false;
}

function isBinaryBuffer(buf) {
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  if (sample.includes(0)) return true;
  let suspicious = 0;
  for (const byte of sample) {
    if (byte < 7 || (byte > 14 && byte < 32)) suspicious += 1;
  }
  return sample.length > 0 && suspicious / sample.length > 0.08;
}

function hasShallowCompatibleNovelLayout(directory = '') {
  const hasDirectory = (...names) => names.some(name => {
    const candidate = path.join(directory, name);
    try { return fs.statSync(candidate).isDirectory(); }
    catch { return false; }
  });
  const directoryName = path.basename(path.resolve(directory));
  const insideChapterContainer = isNovelChapterDirectoryName(directoryName);
  if ((!insideChapterContainer && hasDirectory(...NOVEL_CHAPTER_DIRECTORY_NAMES)) || hasDirectory('立项')) return true;
  const planningSignals = [
    hasDirectory('大纲'),
    hasDirectory('设定', '设定集', '故事设定'),
    hasDirectory('规格'),
    hasDirectory('评审')
  ];
  return planningSignals.some(Boolean);
}

function isNestedNovelContentBoundary(directory = '') {
  if (!directory) return false;
  return CHAPTER_PROJECT_NAMESPACE_PATTERN.test(path.basename(directory))
    || fs.existsSync(path.join(directory, CHAPTER_PROJECT_NAMESPACE_MARKER))
    || fs.existsSync(path.join(directory, '.writing-studio'))
    || fs.existsSync(path.join(directory, '.story-system'))
    || fs.existsSync(path.join(directory, '.webnovel', 'state.json'))
    || hasShallowCompatibleNovelLayout(directory);
}

function directNestedNovelProjectDirectories(directory = '') {
  try {
    return fs.readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => path.join(directory, entry.name))
      .filter(isNestedNovelContentBoundary);
  } catch {
    return [];
  }
}

function isArchivedContentDirectoryName(name = '') {
  return /^(?:archives?|backups?|归档|备份)(?:$|[\s._-]|\d|[（(])/iu.test(String(name || '').trim());
}

function supersededChapterDrafts(scanRoot, dir, entries) {
  const hidden = new Set();
  if (!entries.some(entry => entry.isFile() && /^chapter-\d{4}-.*\.md$/.test(entry.name))) return hidden;

  const prose = new Map(entries.filter(entry => entry.isFile() && entry.name.endsWith('.md'))
    .map(entry => [chapterFilePathKey(canonicalExistingLocalPath(path.join(dir, entry.name))), entry.name]));
  const latest = new Map();
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith('chapter-') || !entry.name.endsWith('.json')) continue;
    const metaPath = path.join(dir, entry.name);
    assertSafeContainedPath(scanRoot, metaPath, '章节元数据读取路径');
    const record = readJsonIfExists(metaPath);
    if (!record?.filePath || !record.title || !record.savedAt || entry.name !== `${record.id}.json`) continue;
    const name = prose.get(chapterFilePathKey(canonicalExistingLocalPath(record.filePath)));
    if (name !== `${record.id}.md` && name !== `${safeFilePart(record.title, record.id)}.md`) continue;

    const key = JSON.stringify([record.title, String(record.chapterNumber || '')]);
    const previous = latest.get(key);
    if (!previous || record.savedAt > previous.savedAt || (record.savedAt === previous.savedAt
      && fs.statSync(metaPath).mtimeMs >= fs.statSync(previous.metaPath).mtimeMs)) {
      if (previous && previous.name !== name) hidden.add(previous.name);
      latest.set(key, { name, savedAt: record.savedAt, metaPath });
    } else if (name !== previous.name) {
      hidden.add(name);
    }
  }
  for (const { name } of latest.values()) hidden.delete(name);
  return hidden;
}

function collectTextFiles(root, maxFiles) {
  const files = [];
  const scanRoot = path.resolve(root);
  function visit(dir) {
    if (files.length >= maxFiles) return;
    assertSafeContainedPath(scanRoot, dir, '项目文本读取路径');
    if (path.resolve(dir) !== scanRoot && isNestedNovelContentBoundary(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .filter(e => !e.name.startsWith('.')
        && e.name !== 'node_modules'
        && !(e.isDirectory() && isArchivedContentDirectoryName(e.name)))
      .sort((a, b) => Number(a.isFile()) - Number(b.isFile()) || a.name.localeCompare(b.name, 'zh-CN'));
    const superseded = supersededChapterDrafts(scanRoot, dir, entries);
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      const p = path.join(dir, entry.name);
      assertSafeContainedPath(scanRoot, p, '项目文本读取路径');
      if (entry.isDirectory()) visit(p);
      else if (entry.isFile() && !superseded.has(entry.name) && isLikelyTextFile(p)) files.push(p);
    }
  }
  visit(root);
  return files;
}

function countFilesInDir(dir, predicate = () => true) {
  if (!fs.existsSync(dir)) return 0;
  let count = 0;
  function visit(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const p = path.join(current, entry.name);
      if (entry.isDirectory()) visit(p);
      else if (entry.isFile() && predicate(p, entry.name)) count += 1;
    }
  }
  visit(dir);
  return count;
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
  catch { return null; }
}

function readTextIfExists(filePath) {
  if (!fs.existsSync(filePath)) return '';
  try { return fs.readFileSync(filePath, 'utf8'); }
  catch { return ''; }
}

const LOCAL_NOVEL_SOURCE_DIRECTORIES = Object.freeze({
  chapters: NOVEL_CHAPTER_DIRECTORY_NAMES,
  outlines: ['大纲'],
  settings: ['设定', '设定集', '故事设定'],
  projects: ['立项'],
  reviews: ['评审'],
  specs: ['规格'],
  memories: [path.join('.writing-studio', 'memory')]
});

function novelSourceFileCount(files = {}) {
  return Object.values(files).reduce((sum, entries) => sum + (Array.isArray(entries) ? entries.length : 0), 0);
}

function isCompatibleNovelProjectRoot(dir = '') {
  if (!dir || !fs.existsSync(dir)) return false;
  const files = listLocalCompatibleProjectFiles(dir);
  const hasWritingStudioMarker = fs.existsSync(path.join(dir, '.writing-studio'));
  if (hasWritingStudioMarker) return novelSourceFileCount(files) > 0;
  return files.chapters.length > 0
    || (novelSourceFileCount(files) > 0 && hasShallowCompatibleNovelLayout(dir));
}

function detectWritingProjectRoot(fullPath, stat) {
  let current = stat.isDirectory() ? fullPath : path.dirname(fullPath);
  const stop = path.parse(current).root;
  while (current && current !== stop) {
    if (fs.existsSync(path.join(current, '.webnovel', 'state.json')) || fs.existsSync(path.join(current, '.story-system')) || isCompatibleNovelProjectRoot(current)) return current;
    current = path.dirname(current);
  }
  if (fs.existsSync(path.join(stop, '.webnovel', 'state.json')) || fs.existsSync(path.join(stop, '.story-system')) || isCompatibleNovelProjectRoot(stop)) return stop;
  return '';
}

function maxChapterNumberFromNames(values = []) {
  return values
    .map(value => chapterNumberFromText(value))
    .filter(n => Number.isFinite(n) && n > 0)
    .reduce((max, n) => Math.max(max, n), 0);
}

function chapterNumberFromText(text = '') {
  const m = String(text || '').match(/第\s*([0-9０-９]{1,4}|[一二三四五六七八九十百千零〇两]+)\s*章/i);
  return m ? chineseOrArabicNumber(m[1]) : null;
}

function chapterFilePathKey(filePath = '') {
  const resolved = path.resolve(String(filePath || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function chapterNumberMapFromChapterSources(chapterFiles = []) {
  const chapterNumbers = new Map(chapterFiles.map(file => {
    const fromPath = chapterNumberFromText(file);
    return [file, fromPath || chapterNumberFromPathOrText(file, readTextIfExists(file)) || 0];
  }));
  const chapterFilesByPath = new Map(chapterFiles.map(file => [chapterFilePathKey(file), file]));
  const chapterFilesByDirectory = new Map();
  for (const file of chapterFiles) {
    const directoryKey = chapterFilePathKey(path.dirname(file));
    chapterFilesByDirectory.set(directoryKey, [...(chapterFilesByDirectory.get(directoryKey) || []), file]);
  }
  const chapterMetaFiles = [...new Set(
    [...chapterFilesByDirectory.keys()].flatMap(directory => collectChapterMetaFiles(directory))
  )];
  for (const metaFile of chapterMetaFiles) {
    const record = readJsonIfExists(metaFile) || {};
    const chapterNumber = Number.parseInt(record.chapterNumber ?? '', 10);
    if (!Number.isFinite(chapterNumber) || chapterNumber <= 0) continue;
    const storedPath = String(record.filePath || '').trim();
    const linkedPath = storedPath
      ? (path.isAbsolute(storedPath) ? storedPath : path.resolve(path.dirname(metaFile), storedPath))
      : '';
    let chapterFile = linkedPath ? chapterFilesByPath.get(chapterFilePathKey(linkedPath)) : '';
    if (!chapterFile) {
      const siblingFiles = chapterFilesByDirectory.get(chapterFilePathKey(path.dirname(metaFile))) || [];
      if (siblingFiles.length === 1) [chapterFile] = siblingFiles;
    }
    if (chapterFile) chapterNumbers.set(chapterFile, Math.max(chapterNumbers.get(chapterFile) || 0, chapterNumber));
  }
  return chapterNumbers;
}

function maxChapterNumberFromChapterSources(chapterFiles = []) {
  return [...chapterNumberMapFromChapterSources(chapterFiles).values()]
    .reduce((max, number) => Math.max(max, number), 0);
}

function isPipelineStageArtifactFile(filePath = '') {
  return /-pipeline-[A-Za-z0-9._-]+\.md$/i.test(path.basename(String(filePath || '')));
}

function detectCompatibleProjectName(files = {}) {
  const rawFiles = [...(files.projects || []), ...(files.outlines || []), ...(files.settings || []), ...(files.specs || [])];
  const orderedFiles = [
    ...rawFiles.filter(file => !isPipelineStageArtifactFile(file)),
    ...rawFiles.filter(file => isPipelineStageArtifactFile(file))
  ];
  const candidates = orderedFiles
    .map(readTextIfExists)
    .filter(Boolean);
  for (const text of candidates) {
    const labeled = text.match(/(?:暂定书名|书名|作品名|项目名)[：:]\s*[《「]?([^》」\n]{1,80})[》」]?/)?.[1]?.trim();
    if (labeled) return labeled;
  }
  const headingSourceFiles = [
    ...[...(files.outlines || []), ...(files.projects || [])].filter(file => !isPipelineStageArtifactFile(file)),
    ...[...(files.outlines || []), ...(files.projects || [])].filter(file => isPipelineStageArtifactFile(file))
  ];
  const headingTexts = headingSourceFiles.map(readTextIfExists).filter(Boolean);
  for (const text of headingTexts) {
    const headingBracketed = text.match(/^#\s+[^\n]*《([^》\n]{1,80})》/m)?.[1]?.trim();
    if (headingBracketed) return headingBracketed;
  }
  for (const text of headingTexts) {
    const heading = text.match(/^#\s+(.+)$/m)?.[1]?.replace(/^[《「]|[》」]$/g, '').trim() || '';
    if (heading && !/^(?:第\s*[0-9０-９一二三四五六七八九十百千零〇两]+\s*[章卷]|项目立项|故事设定|卷规划|高潮点|大纲)/.test(heading)) return heading;
  }
  for (const text of candidates) {
    const bracketed = text.match(/《([^》\n]{1,80})》/)?.[1]?.trim();
    if (bracketed) return bracketed;
  }
  return '';
}

function buildNovelCapabilities({ standardProject = false, files = {}, chapterCount = 0, knownEntityCount = 0 } = {}) {
  const sourceCount = novelSourceFileCount(files);
  const searchableCount = novelSourceFileCount({
    chapters: files.chapters,
    outlines: files.outlines,
    settings: files.settings,
    projects: files.projects,
    reviews: files.reviews,
    specs: files.specs,
    memories: files.memories
  });
  const capabilities = {
    context: standardProject || sourceCount > 0,
    query: standardProject || searchableCount > 0,
    review: standardProject || chapterCount > 0,
    obsidian: standardProject || knownEntityCount > 0
  };
  const capabilityReasons = {};
  if (!capabilities.context) capabilityReasons.context = '没有发现可读取的正文、大纲、设定、立项、规格、评审或项目记忆。';
  if (!capabilities.query) capabilityReasons.query = '没有发现可用于人物与关系查询的小说资源。';
  if (!capabilities.review) capabilityReasons.review = '尚未发现正文，无法执行章节审查。';
  if (!capabilities.obsidian) capabilityReasons.obsidian = '尚未识别出结构化人物数据，无法构建人物关系图谱。';
  return { capabilities, capabilityReasons };
}

function detectProjectInfo(projectRoot) {
  if (!projectRoot) return null;
  const statePath = path.join(projectRoot, '.webnovel', 'state.json');
  const storyRoot = path.join(projectRoot, '.story-system');
  const masterSettingPath = path.join(storyRoot, 'MASTER_SETTING.json');
  const commitDir = path.join(storyRoot, 'commits');
  const reviewDir = path.join(storyRoot, 'reviews');
  const eventDir = path.join(storyRoot, 'events');
  for (const target of [statePath, storyRoot, masterSettingPath, commitDir, reviewDir, eventDir]) {
    assertSafeContainedPath(projectRoot, target, '小说项目读取路径');
  }
  const hasWebnovelState = fs.existsSync(statePath);
  const hasStorySystem = fs.existsSync(storyRoot);
  const standardProject = hasWebnovelState || hasStorySystem;
  const localFiles = listLocalCompatibleProjectFiles(projectRoot);
  const hasCompatibleLayout = !standardProject && isCompatibleNovelProjectRoot(projectRoot);
  if (!standardProject && !hasCompatibleLayout) return null;

  const state = readJsonIfExists(statePath) || {};
  const master = readJsonIfExists(masterSettingPath) || {};
  const commitFiles = fs.existsSync(commitDir) ? collectTextFiles(commitDir, 500) : [];
  const reviewFiles = fs.existsSync(reviewDir) ? collectTextFiles(reviewDir, 500) : [];
  const eventFiles = fs.existsSync(eventDir) ? collectTextFiles(eventDir, 500) : [];

  const excludePipeline = list => (Array.isArray(list) ? list.filter(file => !isPipelineStageArtifactFile(file)) : []);
  const chapterCount = localFiles.chapters.length;
  const outlineCount = excludePipeline(localFiles.outlines).length;
  const settingCount = excludePipeline(localFiles.settings).length;
  const projectCount = excludePipeline(localFiles.projects).length;
  const localReviewCount = excludePipeline(localFiles.reviews).length;
  const specCount = excludePipeline(localFiles.specs).length;
  const memoryCount = localFiles.memories.length;
  const pipelineArtifactCount = [
    ...localFiles.outlines,
    ...localFiles.settings,
    ...localFiles.projects,
    ...localFiles.reviews,
    ...localFiles.specs
  ].filter(isPipelineStageArtifactFile).length;
  const commitCount = commitFiles.filter(file => file.endsWith('.json')).length;
  const reviewCount = reviewFiles.filter(file => file.endsWith('.json')).length + localReviewCount;
  const eventCount = eventFiles.filter(file => file.endsWith('.json')).length;

  const latestStateChapter = Number.parseInt(state.currentChapter ?? state.current_chapter ?? state.latestChapter ?? '', 10);
  const latestLocalChapter = maxChapterNumberFromChapterSources(localFiles.chapters);
  const latestChapter = Number.isFinite(latestStateChapter) && latestStateChapter > 0
    ? latestStateChapter
    : (hasCompatibleLayout
      ? latestLocalChapter
      : Math.max(latestLocalChapter, maxChapterNumberFromNames([...commitFiles, ...reviewFiles, ...eventFiles])));

  const latestCommitFile = commitFiles
    .filter(file => file.endsWith('.json'))
    .sort((a, b) => maxChapterNumberFromNames([b]) - maxChapterNumberFromNames([a]) || b.localeCompare(a))[0] || '';
  const latestCommit = latestCommitFile ? readJsonIfExists(latestCommitFile) : null;
  const latestCommitStatus = latestCommit?.meta?.status || latestCommit?.status || latestCommit?.commit_status
    || (localReviewCount > 0 ? 'reviewed-local' : (hasCompatibleLayout ? 'compatible-readonly' : ''));
  const compatibleProjectName = hasCompatibleLayout ? detectCompatibleProjectName(localFiles) : '';
  const projectName = String(
    master.book_name || master.bookName || master.title || state.book_name || state.bookName || state.title || compatibleProjectName || path.basename(projectRoot)
  ).trim();
  const mainlineReady = hasStorySystem && hasWebnovelState
    ? Boolean(latestChapter > 0 && latestCommitStatus === 'accepted')
    : Boolean(hasCompatibleLayout && latestChapter > 0 && (outlineCount > 0 || settingCount > 0));
  const sourceLayout = standardProject
    ? 'webnovel-writer'
    : (fs.existsSync(path.join(projectRoot, '.writing-studio'))
      || fs.existsSync(path.join(projectRoot, '小说_故事'))
      || fs.existsSync(path.join(projectRoot, '故事设定')) ? 'writing-studio' : 'local-compatible');
  const knownEntityCount = standardProject ? 0 : collectCompatibleKnownEntities(projectRoot, localFiles).length;
  const { capabilities, capabilityReasons } = buildNovelCapabilities({
    standardProject,
    files: localFiles,
    chapterCount,
    knownEntityCount
  });

  return {
    kind: 'novel',
    adapter: standardProject ? 'webnovel-writer' : 'local-compatible',
    projectRoot,
    projectName,
    hasStorySystem,
    hasWebnovelState,
    compatibilityMode: hasCompatibleLayout ? 'readonly-compatible' : '',
    sourceLayout,
    capabilities,
    capabilityReasons,
    mainlineReady,
    latestChapter: latestChapter || 0,
    latestCommitStatus,
    chapterCount,
    outlineCount,
    settingCount,
    projectCount,
    specCount,
    memoryCount,
    commitCount,
    reviewCount,
    eventCount,
    pipelineArtifactCount
  };
}

function inferLocalWritingDefaults(fullPath, kind, files, content, scanFiles = files) {
  const names = scanFiles.map(f => f.relativePath || path.basename(f.path || '')).join('\n');
  const readNames = files.map(f => f.relativePath || path.basename(f.path || '')).join('\n');
  const haystack = `${fullPath}\n${names}\n${readNames}\n${content.slice(0, 12000)}`;
  const suggested = {};

  const chapterMatches = [...haystack.matchAll(/第\s*([0-9０-９]{1,4}|[一二三四五六七八九十百千零〇两]+)\s*章/g)]
    .map(m => chineseOrArabicNumber(m[1]))
    .filter(n => Number.isFinite(n) && n > 0);
  const novelSignals = /(小说|故事|正文|章节|第\s*(?:[0-9０-９]{1,4}|[一二三四五六七八九十百千零〇两]+)\s*章|世界观|人物设定|大纲|主角|反派|伏笔|网文|玄幻|奇幻|修仙|都市|言情|悬疑|科幻)/.test(haystack);
  const articleSignals = /(公众号|小红书|SEO|Newsletter|LinkedIn|博客|技术文|文章|草稿|标题|目标读者|风格)/i.test(haystack);

  if (novelSignals && (chapterMatches.length || /世界观|人物设定|大纲|正文/.test(haystack))) {
    const maxChapter = chapterMatches.length ? Math.max(...chapterMatches) : 0;
    const nextChapter = maxChapter + 1;
    suggested.genre = 'novel';
    suggested.taskType = maxChapter > 0 ? 'expand' : 'create';
    suggested.targetLength = '8000';
    suggested.title = maxChapter > 0 ? `第${String(nextChapter).padStart(3, '0')}章` : titleFromContentOrPath(content, fullPath) || '长篇小说开篇';
    suggested.audience = '长篇小说/网文读者';
    suggested.tone = detectNovelTone(haystack);
    suggested.brief = maxChapter > 0
      ? `根据本地读取的设定、前文和已有章节，继续创作第${String(nextChapter).padStart(3, '0')}章，保持世界观、人物关系、伏笔和文风连续。`
      : '根据本地读取的设定集、人物和大纲，开始创作长篇小说正文，保持设定一致。';
    suggested.chapterNumber = String(nextChapter || 1);
    suggested.chapterGoal = '承接前文推进主线，强化冲突、人物动机和章末钩子';
    suggested.chapterLength = '8000';
    return suggested;
  }

  if (/小红书|xiaohongshu/i.test(haystack)) suggested.genre = 'xiaohongshu';
  else if (/SEO|关键词|搜索意图/i.test(haystack)) suggested.genre = 'seo';
  else if (/LinkedIn/i.test(haystack)) suggested.genre = 'linkedin';
  else if (/Newsletter|简报|周报/i.test(haystack)) suggested.genre = 'newsletter';
  else if (/学术|论文|研究报告|参考文献|APA/i.test(haystack)) suggested.genre = 'academic';
  else if (/营销|文案|转化|落地页|CTA/i.test(haystack)) suggested.genre = 'copywriting';
  else if (/博客|技术文|教程/i.test(haystack)) suggested.genre = 'blog';
  else suggested.genre = articleSignals ? 'wechat' : 'wechat';

  suggested.taskType = kind === 'file' && /(草稿|待润色|初稿|draft|原文|待修改)/i.test(haystack) ? 'polish' : 'create';
  if (/(继续|续写|扩写|前文)/.test(haystack)) suggested.taskType = 'expand';
  suggested.targetLength = suggested.genre === 'xiaohongshu' ? '800' : suggested.genre === 'seo' ? '3000' : '2500';
  suggested.title = titleFromContentOrPath(content, fullPath) || '根据本地资料创作文章';
  suggested.audience = extractLabeledValue(content, /目标读者[：:]\s*([^\n]+)/) || defaultAudienceForGenre(suggested.genre);
  suggested.tone = extractLabeledValue(content, /(?:语气风格|风格|文风)[：:]\s*([^\n]+)/) || '自然、有洞察、少 AI 味、像真人经验分享';
  suggested.brief = `根据本地读取的${kind === 'directory' ? '素材库/资料文件夹' : '文档'}，自动整理信息并完成${taskName(suggested.taskType)}。`;
  return suggested;
}

function chineseOrArabicNumber(raw) {
  const s = String(raw || '').replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0) - 65248));
  if (/^\d+$/.test(s)) return Number(s);
  const digit = { 零:0, 〇:0, 一:1, 二:2, 两:2, 三:3, 四:4, 五:5, 六:6, 七:7, 八:8, 九:9 };
  if (s === '十') return 10;
  const hundred = s.match(/^([一二三四五六七八九两])?百([一二三四五六七八九零〇两]?)(?:十([一二三四五六七八九两])?|([一二三四五六七八九两]))?$/);
  if (hundred) return (digit[hundred[1]] || 1) * 100 + (hundred[2] ? digit[hundred[2]] * 10 : 0) + (hundred[3] ? digit[hundred[3]] : (hundred[4] ? digit[hundred[4]] : 0));
  const ten = s.match(/^([一二三四五六七八九两])?十([一二三四五六七八九两])?$/);
  if (ten) return (digit[ten[1]] || 1) * 10 + (digit[ten[2]] || 0);
  return [...s].reduce((n, c) => n * 10 + (digit[c] ?? 0), 0);
}

function titleFromContentOrPath(content, fullPath) {
  const heading = String(content || '').match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (heading) return cleanTitle(heading);
  const firstChapter = String(content || '').match(/第\s*(?:[0-9０-９]{1,4}|[一二三四五六七八九十百千零〇两]+)\s*章[：:、_\-\s]*(.+)/)?.[1]?.trim();
  if (firstChapter) return cleanTitle(firstChapter);
  return cleanTitle(path.basename(fullPath || '').replace(/\.[^.]+$/, ''));
}

function cleanTitle(s) {
  return String(s || '').replace(/[_-](公众号|草稿|初稿|draft|文章|素材).*$/i, '').replace(/_/g, ' ').trim().slice(0, 80);
}

function sanitizeObsidianNoteSegment(value = '', fallback = '未命名') {
  const clean = String(value || '').trim().replace(/[\\/:*?"<>|#\[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (clean || fallback).slice(0, 80);
}

function resolveObsidianProjectNamespace(projectName = '', projectRoot = '', projectId = '') {
  const safeProject = sanitizeObsidianNoteSegment(projectName || '未命名项目');
  const projectIdentity = novelProjectIdentityFromValues(projectRoot, projectId);
  if (!projectIdentity) return safeProject;
  const projectKey = crypto.createHash('sha256').update(projectIdentity).digest('hex').slice(0, 16);
  return `${safeProject.slice(0, 80 - 2 - projectKey.length)}--${projectKey}`;
}

function resolveObsidianVaultPath(input = '') {
  const direct = String(input || '').trim();
  if (direct) return normalizeLocalPath(direct);
  const envPath = String(process.env.OBSIDIAN_VAULT_PATH || '').trim();
  if (envPath) return normalizeLocalPath(envPath);
  return normalizeLocalPath(path.join(os.homedir(), 'Documents', 'Obsidian Vault'));
}

function createObsidianRelationshipNode(entity = '', relation = '', evidence = '', source = '', chapter = 0) {
  return {
    entity: String(entity || '').trim(),
    relation: String(relation || '关联').trim(),
    evidence: truncateBridgeTextForMarkdown(evidence, 140),
    source: String(source || '').trim(),
    chapter: Number(chapter || 0) || 0
  };
}

function truncateBridgeTextForMarkdown(value = '', maxLength = 160) {
  const text = stripMarkdownPreview(value);
  return text.length > maxLength ? `${text.slice(0, maxLength).trim()}…` : text;
}

function stripObsidianMarkdownExtension(notePath = '') {
  return cleanObsidianRelativePath(notePath).replace(/\.md$/i, '');
}

function renderObsidianNoteWikiLink(notePath = '', label = '') {
  const cleanPath = stripObsidianMarkdownExtension(notePath);
  const safeLabel = String(label || '').trim();
  if (!cleanPath) return safeLabel;
  return safeLabel ? `[[${cleanPath}|${safeLabel}]]` : `[[${cleanPath}]]`;
}

function resolveObsidianCharacterNotePath(projectName = '', entity = '', requestedPath = '') {
  if (requestedPath) return String(requestedPath || '').trim();
  const safeProject = sanitizeObsidianNoteSegment(projectName || '未命名项目');
  const safeEntity = sanitizeObsidianNoteSegment(entity || '未命名角色');
  return path.join(safeProject, '人物图谱', `${safeEntity}.md`);
}

function resolveObsidianOverviewNotePath(projectName = '', requestedPath = '') {
  if (requestedPath) return String(requestedPath || '').trim();
  const safeProject = sanitizeObsidianNoteSegment(projectName || '未命名项目');
  return path.join(safeProject, '关系图谱', '全书人物关系总览.md');
}

function renderObsidianCharacterWikiLink(projectName = '', entity = '') {
  return renderObsidianNoteWikiLink(resolveObsidianCharacterNotePath(projectName, entity), entity);
}

function buildObsidianNoteUrl(vaultPath = '', relativeNotePath = '') {
  const cleanPath = cleanObsidianRelativePath(relativeNotePath);
  if (!vaultPath || !cleanPath) return '';
  return `obsidian://open?vault=${encodeURIComponent(path.basename(vaultPath))}&file=${encodeURIComponent(cleanPath)}`;
}

function renderObsidianRelationshipPageMarkdown({ entity = '', chapter = 0, projectName = '', projectRoot = '', projectId = '', relationships = [], evidence = [], generatedAt = new Date().toISOString(), compatibilityMode = '', source = '', overviewNotePath = '' } = {}) {
  const noteTitle = `${entity} 关系链路`;
  const relationTypes = [...new Set(relationships.map(item => String(item?.relation || '关联').trim()).filter(Boolean))];
  const projectNamespace = resolveObsidianProjectNamespace(projectName, projectRoot, projectId);
  const entityPageLink = renderObsidianCharacterWikiLink(projectNamespace, entity);
  const overviewLink = renderObsidianNoteWikiLink(overviewNotePath || resolveObsidianOverviewNotePath(projectNamespace), '全书人物关系总览');
  const frontmatter = [
    '---',
    `title: ${noteTitle}`,
    'type: webnovel-relationship-map',
    `entity: ${entity}`,
    `chapter: ${chapter || 0}`,
    `project: ${projectName || '未命名项目'}`,
    `source: ${source || 'local-compatible'}`,
    `compatibility_mode: ${compatibilityMode || 'none'}`,
    `generated_at: ${generatedAt}`,
    'tags:',
    '  - webnovel',
    '  - relationship-map',
    `  - ${entity}`,
    '---'
  ].join('\n');
  const summaryBlock = [
    `# ${noteTitle}`,
    '',
    `- 项目：${projectName || '未命名项目'}`,
    `- 章节：第${chapter || 0}章`,
    `- 来源：${source || 'local-compatible'}`,
    compatibilityMode ? `- 模式：${compatibilityMode}` : '',
    projectRoot ? `- 项目路径：\`${projectRoot}\`` : '',
    `- 人物页：${entityPageLink}`,
    `- 总览页：${overviewLink}`,
    `- 关系数：${relationships.length}`,
    relationTypes.length ? `- 关系类型：${relationTypes.join(' / ')}` : ''
  ].filter(Boolean).join('\n');
  const graphLines = relationships.map(item => `- ${entityPageLink} --${item.relation || '关联'}--> ${renderObsidianCharacterWikiLink(projectNamespace, item.target || '未命名对象')}`);
  const detailLines = relationships.map((item, index) => {
    const sourceLines = Array.isArray(item.sources) ? item.sources.slice(0, 3).map(src => {
      const meta = [src?.chapter ? `第${src.chapter}章` : '', src?.title || '', src?.relativePath || ''].filter(Boolean).join(' · ');
      return meta ? `  - 证据来源：${meta}` : '';
    }).filter(Boolean) : [];
    return [
      `### ${index + 1}. ${renderObsidianCharacterWikiLink(projectNamespace, item.target || '未命名对象')}`,
      '',
      `- 关系：${item.relation || '关联'}`,
      item.evidence ? `- 证据摘录：${truncateBridgeTextForMarkdown(item.evidence, 180)}` : '',
      ...sourceLines,
      ''
    ].filter(Boolean).join('\n');
  });
  const evidenceLines = evidence.slice(0, 8).map((item, index) => {
    const meta = [item?.chapter ? `第${item.chapter}章` : '', item?.title || '', item?.relativePath || ''].filter(Boolean).join(' · ');
    return [
      `- 片段 ${index + 1}${meta ? `（${meta}）` : ''}：${truncateBridgeTextForMarkdown(item?.snippet || '', 220)}`
    ].join('\n');
  });
  const relatedEntities = relationships.map(item => item?.target).filter(Boolean);
  return [
    frontmatter,
    '',
    summaryBlock,
    '',
    '## 图谱链路',
    '',
    graphLines.length ? graphLines.join('\n') : '- 暂无关系链路',
    '',
    '## 关系说明',
    '',
    detailLines.length ? detailLines.join('\n') : '暂无可展示的关系说明。',
    '',
    '## 检索证据',
    '',
    evidenceLines.length ? evidenceLines.join('\n') : '暂无额外检索证据。',
    '',
    '## 相关实体',
    '',
    relatedEntities.length ? relatedEntities.map(name => `- ${renderObsidianCharacterWikiLink(projectNamespace, name)}`).join('\n') : '- 暂无',
    ''
  ].join('\n');
}

function resolveObsidianRelationshipNotePath(projectName = '', entity = '', chapter = 0, requestedPath = '') {
  if (requestedPath) return String(requestedPath || '').trim();
  const safeProject = sanitizeObsidianNoteSegment(projectName || '未命名项目');
  const safeEntity = sanitizeObsidianNoteSegment(entity || '未命名角色');
  const fileName = `第${String(chapter || 0).padStart(3, '0')}章-${safeEntity}-关系链路.md`;
  return path.join(safeProject, '关系图谱', fileName);
}

function cleanObsidianRelativePath(filePath = '') {
  return String(filePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

function resolveObsidianProjectNoteRelativePath(projectNamespace = '', vaultPath = '', requestedPath = '') {
  const namespace = sanitizeObsidianNoteSegment(projectNamespace || '未命名项目');
  const normalizedVault = resolveObsidianVaultPath(vaultPath);
  const requestedAbsolute = resolveObsidianNotePath(normalizedVault, requestedPath);
  const namespaceRoot = path.resolve(normalizedVault, namespace);
  const requestedRelative = path.relative(normalizedVault, requestedAbsolute);
  const scopedAbsolute = isContainedPath(namespaceRoot, requestedAbsolute)
    ? requestedAbsolute
    : path.resolve(namespaceRoot, requestedRelative);
  if (!isContainedPath(namespaceRoot, scopedAbsolute)) {
    throw new Error('Obsidian 笔记路径必须位于当前项目命名空间内');
  }
  const scopedRelative = cleanObsidianRelativePath(path.relative(normalizedVault, scopedAbsolute));
  const validatedAbsolute = resolveObsidianNotePath(normalizedVault, scopedRelative);
  if (!isContainedPath(namespaceRoot, validatedAbsolute)) {
    throw new Error('Obsidian 笔记路径必须位于当前项目命名空间内');
  }
  return cleanObsidianRelativePath(path.relative(normalizedVault, validatedAbsolute));
}

function displayRelativePath(filePath = '') {
  return String(filePath || '').replace(/\\/g, '/');
}

export function resolveObsidianNotePath(vaultPath = '', notePath = '') {
  const normalizedVault = resolveObsidianVaultPath(vaultPath);
  const requested = String(notePath || '关系图谱/未命名关系页.md').trim();
  const absoluteRequested = path.isAbsolute(requested) || /^(?:\\\\|\/\/)/.test(requested);
  const absolutePath = absoluteRequested
    ? path.resolve(normalizeLocalPath(requested))
    : path.resolve(normalizedVault, cleanObsidianRelativePath(requested));
  const relative = path.relative(normalizedVault, absolutePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Obsidian 笔记路径必须位于所选 Vault 内');
  }
  if (path.extname(absolutePath).toLowerCase() !== '.md') {
    throw new Error('Obsidian 笔记路径只允许使用 .md 文件');
  }
  return absolutePath;
}

function writeObsidianNote(vaultPath = '', notePath = '', markdown = '') {
  const normalizedVault = resolveObsidianVaultPath(vaultPath);
  const requested = String(notePath || '关系图谱/未命名关系页.md').trim();
  const absolutePath = resolveObsidianNotePath(normalizedVault, requested);
  const relativeNotePath = cleanObsidianRelativePath(path.relative(normalizedVault, absolutePath));
  fs.mkdirSync(normalizedVault, { recursive: true });
  assertSafeContainedPath(normalizedVault, absolutePath, 'Obsidian 笔记路径');
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  assertSafeContainedPath(normalizedVault, absolutePath, 'Obsidian 笔记路径');
  fs.writeFileSync(absolutePath, markdown, 'utf8');
  return {
    vaultPath: normalizedVault,
    notePath: absolutePath,
    relativeNotePath,
    noteUrl: buildObsidianNoteUrl(normalizedVault, relativeNotePath)
  };
}

function writeObsidianProjectNote(vaultPath = '', projectNamespace = '', notePath = '', markdown = '') {
  const normalizedVault = resolveObsidianVaultPath(vaultPath);
  const namespace = sanitizeObsidianNoteSegment(projectNamespace || '未命名项目');
  const relativeNotePath = resolveObsidianProjectNoteRelativePath(namespace, normalizedVault, notePath);
  const namespaceRoot = path.resolve(normalizedVault, namespace);
  const absolutePath = resolveObsidianNotePath(normalizedVault, relativeNotePath);
  fs.mkdirSync(normalizedVault, { recursive: true });
  assertSafeContainedPath(normalizedVault, namespaceRoot, 'Obsidian 项目命名空间');
  fs.mkdirSync(namespaceRoot, { recursive: true });
  assertSafeContainedPath(normalizedVault, namespaceRoot, 'Obsidian 项目命名空间');
  assertSafeContainedPath(namespaceRoot, absolutePath, 'Obsidian 项目笔记路径');
  return writeObsidianNote(normalizedVault, relativeNotePath, markdown);
}

function detectQueryEntity(query = '', fallback = '') {
  return String(detectKnowledgeQueryType(query || '').entity || fallback || '').trim();
}

function summarizeEntityEvidence(matches = []) {
  return matches.slice(0, 3).map(item => truncateBridgeTextForMarkdown(item?.snippet || '', 100)).filter(Boolean).join(' / ');
}

function buildRelationshipPageRefs(projectName = '', entity = '', chapterRefs = [], fallbackChapter = 0) {
  const refs = [...new Set((Array.isArray(chapterRefs) ? chapterRefs : []).map(ch => Number(ch || 0)).filter(ch => ch > 0))]
    .sort((a, b) => a - b);
  const chapters = refs.length ? refs : [Number(fallbackChapter || 0)].filter(ch => ch > 0);
  return chapters.map(chapter => ({
    chapter,
    noteRelativePath: cleanObsidianRelativePath(resolveObsidianRelationshipNotePath(projectName, entity, chapter)),
    label: `第${String(chapter).padStart(3, '0')}章 ${entity} 关系链路`
  }));
}

async function buildObsidianRelationshipGraph(projectRoot = '', options = {}) {
  const projectInfo = detectProjectInfo(projectRoot) || {};
  const projectName = projectInfo.projectName || path.basename(projectRoot);
  const projectId = String(options.projectId || '').trim().toLowerCase();
  const projectNamespace = resolveObsidianProjectNamespace(projectName, projectRoot, projectId);
  const targetChapter = Number.parseInt(options.chapter || projectInfo.latestChapter || '0', 10) || Number(projectInfo.latestChapter || 0) || 1;
  const entries = buildLocalCompatibleEntries(projectRoot);
  const entities = [...new Set([
    ...collectCompatibleKnownEntities(projectRoot, null, { targetChapter }),
    ...(options.seedEntities || []).map(normalizeCompatibleEntityName),
    normalizeCompatibleEntityName(options.entity || '')
  ])].filter(name => name && isLikelyCharacterName(name)).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const entityMeta = {};
  for (const entityName of entities) {
    const matches = collectCompatibleEntityMatchesFromEntries(entries, entityName, targetChapter);
    const chapters = [...new Set(matches.map(item => Number(item?.chapter || 0)).filter(ch => ch > 0))].sort((a, b) => a - b);
    entityMeta[entityName] = {
      firstAppearanceChapter: chapters[0] || 0,
      mentionChapters: chapters,
      matchCount: matches.length,
      summary: summarizeEntityEvidence(matches),
      evidence: matches.slice(0, 6)
    };
  }
  const edges = [];
  for (const entityName of entities) {
    for (const target of entities) {
      if (!target || target === entityName) continue;
      const pairEvidence = collectCompatiblePairEvidenceFromEntries(entries, entityName, target, targetChapter);
      if (!pairEvidence.length) continue;
      if (!hasDirectPairInteraction(pairEvidence, entityName, target)) continue;
      const score = scoreRelationshipEvidence(pairEvidence, entityName, target);
      const hasStrongChapterEvidence = pairEvidence.some(item => item.source === 'chapter' && relationshipSignalScoreForPair(item, entityName, target) >= 3);
      const hasStructuredEvidence = pairEvidence.some(item => ['setting', 'spec', 'project', 'memory'].includes(item.source) && extractDirectPairClauses(item.snippet, entityName, target, item.source).direct.length > 0);
      if (score < 8 || (!hasStrongChapterEvidence && !hasStructuredEvidence)) continue;
      const sources = pairEvidence.slice(0, 6);
      const chapterRefs = [...new Set(sources.map(src => Number(src?.chapter || 0)).filter(ch => ch > 0))].sort((a, b) => a - b);
      edges.push({
        entity: entityName,
        target,
        relation: inferRelationshipLabelFromEvidence(sources, entityName, target),
        evidence: String(sources[0]?.snippet || '').trim(),
        sources,
        chapterRefs,
        relationshipPageRefs: buildRelationshipPageRefs(projectNamespace, entityName, chapterRefs, targetChapter)
      });
    }
  }
  const merged = new Map();
  for (const edge of edges) {
    const key = `${edge.entity}=>${edge.target}::${edge.relation}`;
    if (!merged.has(key)) {
      merged.set(key, { ...edge });
      continue;
    }
    const existing = merged.get(key);
    existing.sources = [...existing.sources, ...edge.sources].slice(0, 8);
    existing.chapterRefs = [...new Set([...existing.chapterRefs, ...edge.chapterRefs])].sort((a, b) => a - b);
    existing.relationshipPageRefs = buildRelationshipPageRefs(projectNamespace, existing.entity, existing.chapterRefs, targetChapter);
    if (!existing.evidence && edge.evidence) existing.evidence = edge.evidence;
  }
  const finalEdges = [...merged.values()].sort((a, b) => a.entity.localeCompare(b.entity, 'zh-CN') || a.target.localeCompare(b.target, 'zh-CN'));
  return { projectInfo, projectName, projectNamespace, projectRoot, projectId, targetChapter, entities, entityMeta, edges: finalEdges };
}

function renderCharacterEdgeMarkdown(edge = {}, direction = 'outgoing', projectNamespace = '') {
  const counterpart = direction === 'outgoing' ? edge.target : edge.entity;
  const counterpartLink = renderObsidianCharacterWikiLink(projectNamespace, counterpart);
  const chapters = (edge.chapterRefs || []).length ? edge.chapterRefs.map(ch => `第${String(ch).padStart(3, '0')}章`).join(' / ') : '未标注章节';
  const pageLinks = (edge.relationshipPageRefs || []).slice(0, 4).map(ref => renderObsidianNoteWikiLink(ref.noteRelativePath, `第${String(ref.chapter).padStart(3, '0')}章关系页`));
  return [
    `- ${counterpartLink}：${edge.relation || '关联'}（${chapters}）`,
    edge.evidence ? `  - 证据：${truncateBridgeTextForMarkdown(edge.evidence, 160)}` : '',
    pageLinks.length ? `  - 关系页：${pageLinks.join(' / ')}` : ''
  ].filter(Boolean).join('\n');
}

function createCharacterPageDataFromGraph(graph, entity = '', options = {}) {
  const projectName = graph.projectName || '未命名项目';
  const projectNamespace = graph.projectNamespace || resolveObsidianProjectNamespace(projectName, graph.projectRoot || '', graph.projectId || '');
  const outgoing = graph.edges.filter(edge => edge.entity === entity);
  const incoming = graph.edges.filter(edge => edge.target === entity);
  const meta = graph.entityMeta?.[entity] || {};
  const noteRelativePath = cleanObsidianRelativePath(resolveObsidianCharacterNotePath(projectNamespace, entity, options.notePath || ''));
  const overviewNotePath = cleanObsidianRelativePath(options.overviewNotePath || resolveObsidianOverviewNotePath(projectNamespace));
  const overviewLink = renderObsidianNoteWikiLink(overviewNotePath, '全书人物关系总览');
  const relationPageRefs = new Map();
  for (const edge of [...outgoing, ...incoming]) {
    for (const ref of edge.relationshipPageRefs || []) relationPageRefs.set(ref.noteRelativePath, ref);
  }
  const backlinkList = [...relationPageRefs.values()].sort((a, b) => a.chapter - b.chapter).slice(0, 12);
  const frontmatter = [
    '---',
    `title: ${entity}`,
    'type: webnovel-character-page',
    `entity: ${entity}`,
    `project: ${projectName}`,
    `first_appearance_chapter: ${meta.firstAppearanceChapter || 0}`,
    `generated_at: ${new Date().toISOString()}`,
    'tags:',
    '  - webnovel',
    '  - character-page',
    `  - ${entity}`,
    '---'
  ].join('\n');
  const markdown = [
    frontmatter,
    '',
    `# ${entity}`,
    '',
    `- 项目：${projectName}`,
    `- 首次出现：第${String(meta.firstAppearanceChapter || graph.targetChapter || 0).padStart(3, '0')}章`,
    `- 出站关系：${outgoing.length}`,
    `- 入站关系：${incoming.length}`,
    `- 总览页：${overviewLink}`,
    meta.summary ? `- 摘要：${meta.summary}` : '',
    '',
    '## 出站关系',
    '',
    outgoing.length ? outgoing.map(edge => renderCharacterEdgeMarkdown(edge, 'outgoing', projectNamespace)).join('\n') : '- 暂无出站关系。',
    '',
    '## 入站关系',
    '',
    incoming.length ? incoming.map(edge => renderCharacterEdgeMarkdown(edge, 'incoming', projectNamespace)).join('\n') : '- 暂无入站关系。',
    '',
    '## 反向链接',
    '',
    backlinkList.length ? backlinkList.map(ref => `- ${renderObsidianNoteWikiLink(ref.noteRelativePath, ref.label)}`).join('\n') : '- 暂无已归档关系页。',
    '',
    '## 检索证据',
    '',
    (meta.evidence || []).length
      ? meta.evidence.slice(0, 8).map((item, index) => `- 片段 ${index + 1}${item?.chapter ? `（第${String(item.chapter).padStart(3, '0')}章）` : ''}：${truncateBridgeTextForMarkdown(item?.snippet || '', 180)}`).join('\n')
      : '- 暂无。',
    ''
  ].filter(Boolean).join('\n');
  return {
    entity,
    noteTitle: entity,
    noteRelativePath,
    outgoingCount: outgoing.length,
    incomingCount: incoming.length,
    firstAppearanceChapter: meta.firstAppearanceChapter || 0,
    markdown
  };
}

function createOverviewPageDataFromGraph(graph, options = {}) {
  const projectName = graph.projectName || '未命名项目';
  const projectNamespace = graph.projectNamespace || resolveObsidianProjectNamespace(projectName, graph.projectRoot || '', graph.projectId || '');
  const noteRelativePath = cleanObsidianRelativePath(resolveObsidianOverviewNotePath(projectNamespace, options.notePath || ''));
  const relationTypes = [...new Set(graph.edges.map(edge => String(edge.relation || '关联').trim()).filter(Boolean))];
  const chapterMap = new Map();
  for (const edge of graph.edges) {
    for (const ref of edge.relationshipPageRefs || []) {
      if (!chapterMap.has(ref.chapter)) chapterMap.set(ref.chapter, []);
      chapterMap.get(ref.chapter).push({ entity: edge.entity, noteRelativePath: ref.noteRelativePath, label: ref.label });
    }
  }
  const characterRows = graph.entities.map(entity => {
    const outgoing = graph.edges.filter(edge => edge.entity === entity);
    const incoming = graph.edges.filter(edge => edge.target === entity);
    const chapters = [...new Set([
      ...(graph.entityMeta?.[entity]?.mentionChapters || []),
      ...outgoing.flatMap(edge => edge.chapterRefs || []),
      ...incoming.flatMap(edge => edge.chapterRefs || [])
    ])].filter(ch => ch > 0).sort((a, b) => a - b);
    return {
      entity,
      link: renderObsidianCharacterWikiLink(projectNamespace, entity),
      outgoing: outgoing.length,
      incoming: incoming.length,
      firstAppearanceChapter: graph.entityMeta?.[entity]?.firstAppearanceChapter || chapters[0] || 0,
      chapters
    };
  }).sort((a, b) => (b.outgoing + b.incoming) - (a.outgoing + a.incoming) || a.entity.localeCompare(b.entity, 'zh-CN'));
  const markdown = [
    '---',
    `title: ${projectName} 全书人物关系总览`,
    'type: webnovel-relationship-overview',
    `project: ${projectName}`,
    `generated_at: ${new Date().toISOString()}`,
    'tags:',
    '  - webnovel',
    '  - relationship-overview',
    '---',
    '',
    `# ${projectName} 全书人物关系总览`,
    '',
    `- 人物数：${graph.entities.length}`,
    `- 关系边数：${graph.edges.length}`,
    `- 覆盖章节：${[...chapterMap.keys()].sort((a, b) => a - b).length}`,
    relationTypes.length ? `- 关系类型：${relationTypes.join(' / ')}` : '',
    '',
    '## 人物索引',
    '',
    characterRows.length ? characterRows.map(item => `- ${item.link}：出站 ${item.outgoing} / 入站 ${item.incoming} / 首次出现 第${String(item.firstAppearanceChapter || 0).padStart(3, '0')}章${item.chapters.length ? ` / 关联章节 ${item.chapters.map(ch => `第${String(ch).padStart(3, '0')}章`).join('、')}` : ''}`).join('\n') : '- 暂无',
    '',
    '## 章节关系页索引',
    '',
    chapterMap.size ? [...chapterMap.entries()].sort((a, b) => a[0] - b[0]).map(([chapter, refs]) => {
      const links = [...new Map(refs.map(ref => [ref.noteRelativePath, ref])).values()].map(ref => renderObsidianNoteWikiLink(ref.noteRelativePath, ref.entity));
      return `- 第${String(chapter).padStart(3, '0')}章：${links.join(' / ')}`;
    }).join('\n') : '- 暂无',
    '',
    '## 关系网络概览',
    '',
    characterRows.length ? characterRows.slice(0, 20).map(item => {
      const outgoing = graph.edges.filter(edge => edge.entity === item.entity).slice(0, 6);
      return [
        `### ${item.link}`,
        '',
        outgoing.length ? outgoing.map(edge => `- ${renderObsidianCharacterWikiLink(projectNamespace, edge.target)}：${edge.relation}（${(edge.chapterRefs || []).map(ch => `第${String(ch).padStart(3, '0')}章`).join(' / ') || '未标注章节'}）`).join('\n') : '- 暂无出站关系。',
        ''
      ].join('\n');
    }).join('\n') : '- 暂无',
    ''
  ].filter(Boolean).join('\n');
  return { noteTitle: `${projectName} 全书人物关系总览`, noteRelativePath, characterCount: graph.entities.length, relationshipCount: graph.edges.length, chapterCount: chapterMap.size, relationTypes, markdown, characterRows };
}

async function buildRelationshipPageData(projectRoot = '', options = {}) {
  const projectInfo = detectProjectInfo(projectRoot) || {};
  const targetChapter = Number.parseInt(options.chapter || projectInfo.latestChapter || '0', 10) || Number(projectInfo.latestChapter || 0) || 1;
  const entity = String(options.entity || detectQueryEntity(options.query || '', '')).trim();
  if (!entity) {
    return {
      ok: false,
      fallback: true,
      projectRoot,
      projectInfo,
      chapter: targetChapter,
      entity: '',
      error: '未能识别关系图谱的实体名，请先输入如“陆照夜 第25章 关系”或直接传 entity。'
    };
  }
  const queryText = options.query || `${entity} 第${targetChapter}章 关系`;
  const queryResult = await runWebnovelQuery(projectRoot, queryText, {
    chapter: targetChapter,
    entity,
    type: 'relationships',
    projectId: options.projectId || '',
    projectIdentity: options.projectIdentity || ''
  });
  if (!queryResult.ok || queryResult.fallback || !Array.isArray(queryResult.result?.data?.relationships) || !queryResult.result.data.relationships.length) {
    return {
      ok: false,
      fallback: true,
      projectRoot,
      projectInfo: queryResult.projectInfo || projectInfo,
      chapter: queryResult.chapter || targetChapter,
      entity,
      query: queryText,
      error: queryResult.error || '未生成可用的关系链路数据。',
      queryResult
    };
  }
  const resolvedEntity = String(queryResult.entity || entity).trim() || entity;
  const relationships = queryResult.result.data.relationships;
  const evidence = Array.isArray(queryResult.result?.data?.evidence) ? queryResult.result.data.evidence : [];
  const projectName = queryResult.projectInfo?.projectName || projectInfo.projectName || path.basename(projectRoot);
  const graph = await buildObsidianRelationshipGraph(projectRoot, {
    chapter: queryResult.chapter || targetChapter,
    entity: resolvedEntity,
    seedEntities: [resolvedEntity, ...relationships.map(item => item?.target || '')],
    projectId: options.projectId || ''
  });
  const projectNamespace = graph.projectNamespace || resolveObsidianProjectNamespace(projectName, projectRoot, options.projectId || '');
  const relationshipNoteRelativePath = resolveObsidianProjectNoteRelativePath(
    projectNamespace,
    options.vaultPath || '',
    resolveObsidianRelationshipNotePath(projectNamespace, resolvedEntity, queryResult.chapter || targetChapter, options.notePath || '')
  );
  const relationshipPageRef = {
    chapter: queryResult.chapter || targetChapter,
    noteRelativePath: relationshipNoteRelativePath,
    label: `第${String(queryResult.chapter || targetChapter).padStart(3, '0')}章 ${resolvedEntity} 关系链路`
  };
  for (const edge of graph.edges.filter(item => item.entity === resolvedEntity)) {
    const refs = (edge.relationshipPageRefs || [])
      .filter(ref => Number(ref.chapter || 0) !== Number(relationshipPageRef.chapter));
    edge.relationshipPageRefs = [...refs, relationshipPageRef]
      .sort((a, b) => Number(a.chapter || 0) - Number(b.chapter || 0));
  }
  const overviewPage = createOverviewPageDataFromGraph(graph, {});
  const characterPages = [...new Set([resolvedEntity, ...relationships.map(item => String(item?.target || '').trim()).filter(Boolean)])]
    .map(name => createCharacterPageDataFromGraph(graph, name, { overviewNotePath: overviewPage.noteRelativePath }))
    .filter(item => item && item.noteRelativePath);
  const markdown = renderObsidianRelationshipPageMarkdown({
    entity: resolvedEntity,
    chapter: queryResult.chapter || targetChapter,
    projectName,
    projectRoot,
    projectId: options.projectId || '',
    relationships,
    evidence,
    generatedAt: new Date().toISOString(),
    compatibilityMode: queryResult.compatibilityMode || queryResult.projectInfo?.compatibilityMode || '',
    source: queryResult.source || 'local-compatible',
    overviewNotePath: overviewPage.noteRelativePath
  });
  return {
    ok: true,
    fallback: false,
    projectRoot,
    projectInfo: queryResult.projectInfo || projectInfo,
    chapter: queryResult.chapter || targetChapter,
    entity: resolvedEntity,
    query: queryText,
    source: queryResult.source || 'local-compatible',
    compatibilityMode: queryResult.compatibilityMode || queryResult.projectInfo?.compatibilityMode || '',
    projectNamespace,
    noteTitle: `${resolvedEntity} 关系链路`,
    relationships,
    evidence,
    markdown,
    characterPages,
    overviewPage,
    noteRelativePath: relationshipNoteRelativePath
  };
}

function extractLabeledValue(text, regex) {
  return String(text || '').match(regex)?.[1]?.trim().slice(0, 120) || '';
}

function detectNovelTone(text) {
  if (/东方奇幻|问天术|命册|旧书楼/.test(text)) return '东方奇幻、沉浸叙事、画面感强、节奏紧凑';
  if (/玄幻|修仙/.test(text)) return '玄幻网文、爽点清晰、冲突强、章末有钩子';
  if (/科幻/.test(text)) return '科幻感、理性克制、悬念推进';
  if (/悬疑/.test(text)) return '悬疑紧张、信息差强、节奏压迫';
  if (/言情|女性/.test(text)) return '细腻情绪、人物关系张力强、代入感好';
  return '长篇小说、画面感强、人物动机清晰、节奏紧凑';
}

function defaultAudienceForGenre(genre) {
  return {
    wechat: '公众号读者、知识型读者', blog: '技术读者、开发者、产品经理', seo: '搜索用户、潜在客户',
    xiaohongshu: '小红书用户、泛兴趣读者', copywriting: '潜在客户、产品用户', linkedin: '职场人士、B2B 决策者',
    newsletter: '订阅用户、行业观察者', academic: '研究者、专业读者'
  }[genre] || '大众读者';
}

function taskName(taskType) {
  return { create: '创作', polish: '润色改写', expand: '续写/扩写', review: '评审诊断', score: '评分', outline: '大纲策划' }[taskType] || '创作';
}

function isPlanningContextFile(filePath = '') {
  const normalized = String(filePath || '').replace(/\\/g, '/');
  const isPlanning = /(故事设定|设定集?|世界观|人物|角色|大纲|outline|setting|character|world)/i.test(normalized);
  const isChapter = /(?:^|\/)(?:第\s*\d+\s*章|chapter[-_ ]?\d+)/i.test(normalized);
  return isPlanning && !isChapter;
}

function normalizeNovelChapterNumber(value = 1) {
  const fromTitle = chapterNumberFromText(String(value || ''));
  const parsed = fromTitle || Number.parseInt(String(value || '').match(/\d+/)?.[0] || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function nonEmptyTextFiles(dir = '', extensions = []) {
  if (!dir || !fs.existsSync(dir)) return [];
  const allowed = new Set(extensions);
  return collectTextFiles(dir, 500)
    .filter(file => (!allowed.size || allowed.has(path.extname(file).toLowerCase())))
    .filter(file => {
      try { return fs.readFileSync(file, 'utf8').trim().length > 0; }
      catch { return false; }
    });
}

const NOVEL_STRUCTURE_PLACEHOLDER_PATTERN = /(?:\bTODO\b|\bTBD\b|\bPLACEHOLDER\b|待补充|待完善|待定|暂无|占位|大纲\s*Markdown\s*内容|章节\s*YAML\s*内容|\{[^}\r\n]+\}|\[[^\]\r\n]*(?:补充|待定|占位)[^\]\r\n]*\])/iu;
const NOVEL_CHAPTER_SPEC_FIELDS = [
  '章节号',
  '章节名',
  '字数目标',
  '时间线',
  '地点',
  '核心事件',
  '章节卖点',
  '节奏',
  '伏笔回收',
  '新出场角色',
  '实质进展'
];

function meaningfulStructureCharacterCount(content = '') {
  return [...String(content || '')].filter(character => /[\p{L}\p{N}]/u.test(character)).length;
}

function hasNovelStructurePlaceholder(content = '') {
  const text = String(content || '');
  if (NOVEL_STRUCTURE_PLACEHOLDER_PATTERN.test(text)) return true;
  return /^(?:章节名|时间线|地点|章节卖点|节奏|实质进展)\s*:\s*["']?(?:章节名|时间节点|地点|卖点说明|节奏说明|本章推进说明)["']?\s*$/imu.test(text)
    || /^\s*-\s*事件\d+\s*$/imu.test(text);
}

function meaningfulNovelStructureText(content = '', minimumCharacters = 12) {
  const text = String(content || '').trim();
  return Boolean(text)
    && !hasNovelStructurePlaceholder(text)
    && meaningfulStructureCharacterCount(text) >= minimumCharacters;
}

function chapterSpecFieldMap(content = '') {
  const fields = new Map();
  for (const line of String(content || '').split(/\r?\n/)) {
    const match = line.match(/^([^\s:#][^:]*?)\s*:\s*(.*?)\s*$/u);
    if (match) fields.set(match[1].trim(), match[2].trim());
  }
  return fields;
}

function chapterSpecCollectionHasValue(content = '', field = '', allowEmptyList = false) {
  const lines = String(content || '').split(/\r?\n/);
  const start = lines.findIndex(line => new RegExp(`^${field}\\s*:`).test(line));
  if (start < 0) return false;
  const inline = lines[start].replace(new RegExp(`^${field}\\s*:\\s*`), '').trim();
  if (inline) return allowEmptyList ? /^\[\s*\]$/.test(inline) || meaningfulNovelStructureText(inline, 2) : meaningfulNovelStructureText(inline, 2);
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^[^\s:#][^:]*?\s*:/u.test(lines[index])) break;
    const item = lines[index].match(/^\s+-\s*(.+?)\s*$/u)?.[1] || '';
    if (meaningfulNovelStructureText(item, 2)) return true;
  }
  return false;
}

function validNovelChapterSpec(content = '', expectedChapterNumber = 0) {
  const text = String(content || '').trim();
  if (!text || hasNovelStructurePlaceholder(text)) return false;
  const fields = chapterSpecFieldMap(text);
  if (NOVEL_CHAPTER_SPEC_FIELDS.some(field => !fields.has(field))) return false;
  const chapterNumber = Number.parseInt(String(fields.get('章节号') || '').match(/\d+/)?.[0] || '', 10);
  if (!Number.isFinite(chapterNumber)
    || (expectedChapterNumber > 0 && chapterNumber !== expectedChapterNumber)) return false;
  const targetLength = Number.parseInt(String(fields.get('字数目标') || '').match(/\d+/)?.[0] || '', 10);
  if (!Number.isFinite(targetLength) || targetLength <= 0 || targetLength > 200_000) return false;
  for (const field of ['章节名', '时间线', '地点', '章节卖点', '节奏', '实质进展']) {
    if (!meaningfulNovelStructureText(fields.get(field), 2)) return false;
  }
  return chapterSpecCollectionHasValue(text, '核心事件')
    && chapterSpecCollectionHasValue(text, '伏笔回收', true)
    && chapterSpecCollectionHasValue(text, '新出场角色', true);
}

function validNovelStructureFileContent(relativePath = '', content = '') {
  const normalized = String(relativePath || '').replace(/\\/g, '/');
  const chapterMatch = normalized.match(/^规格\/第(\d{3,4})章\.yaml$/iu);
  if (chapterMatch) return validNovelChapterSpec(content, Number.parseInt(chapterMatch[1], 10));
  if (/^大纲\/[^/]+\.md$/iu.test(normalized)) return meaningfulNovelStructureText(content, 12);
  return false;
}

function validatedDirectStructureFile(root = '', relativePath = '') {
  const filePath = path.resolve(root, ...relativePath.split('/'));
  assertSafeContainedPath(root, filePath, '小说结构读取路径');
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return '';
  const content = fs.readFileSync(filePath, 'utf8');
  return validNovelStructureFileContent(relativePath, content) ? filePath : '';
}

export function inspectNovelProjectStructure(projectPath, chapterNumber = 1) {
  const root = normalizeLocalPath(projectPath);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`小说项目目录不存在：${root}`);
  const number = normalizeNovelChapterNumber(chapterNumber);
  for (const directory of ['设定', '设定集', '故事设定', '大纲', '规格', '正文', '小说_故事']) {
    assertSafeContainedPath(root, path.join(root, directory), '小说结构读取路径');
  }
  const settingFiles = ['设定', '设定集', '故事设定']
    .flatMap(name => nonEmptyTextFiles(path.join(root, name), ['.md', '.txt', '.yaml', '.yml', '.json']))
    .filter(file => meaningfulNovelStructureText(fs.readFileSync(file, 'utf8'), 12));
  const storyOutline = validatedDirectStructureFile(root, '大纲/故事大纲.md');
  const volumePlan = validatedDirectStructureFile(root, '大纲/卷规划.md');
  const climaxMap = validatedDirectStructureFile(root, '大纲/高潮点.md');
  const masterOutlines = [storyOutline, volumePlan, climaxMap].filter(Boolean);
  // Only direct canonical filenames qualify as a chapter spec.  Do not use the
  // recursive nonEmptyTextFiles() result here: nested archives like
  // `规格/archive/第001章.yaml` and pipeline artefacts such as
  // `第001章-章纲-<id>.md` must never satisfy the structure gate.
  const chapterLabel = String(number).padStart(3, '0');
  const chapterSpec = validatedDirectStructureFile(root, `规格/第${chapterLabel}章.yaml`);
  const previousChapter = number > 1
    ? ['正文', '小说_故事']
        .flatMap(name => nonEmptyTextFiles(path.join(root, name), ['.md', '.txt']))
        .find(file => chapterNumberFromText(file) === number - 1) || ''
    : '';
  const missing = [];
  if (!settingFiles.length) missing.push('setting');
  if (!storyOutline) missing.push('outline');
  if (!volumePlan) missing.push('volumePlan');
  if (!climaxMap) missing.push('climaxMap');
  if (!chapterSpec) missing.push('chapterSpec');
  const structureContextFiles = [
    ...settingFiles.map(file => ({ label: `设定：${displayRelativePath(path.relative(root, file))}`, file })),
    ...masterOutlines.map(file => ({ label: `大纲：${displayRelativePath(path.relative(root, file))}`, file })),
    ...(chapterSpec ? [{ label: `当前章规格：${displayRelativePath(path.relative(root, chapterSpec))}`, file: chapterSpec }] : [])
  ];
  const contextFiles = [
    ...structureContextFiles,
    ...(previousChapter ? [{ label: `上一章正文：${displayRelativePath(path.relative(root, previousChapter))}`, file: previousChapter }] : [])
  ];
  const structureFilePaths = new Set(structureContextFiles.map(item => item.file));
  const contextSnapshots = contextFiles.map(item => {
    assertSafeContainedPath(root, item.file, '小说结构读取路径');
    return {
      ...item,
      relativePath: displayRelativePath(path.relative(root, item.file)),
      content: fs.readFileSync(item.file, 'utf8').trim()
    };
  });
  const chapterSpecSnapshot = contextSnapshots.find(item => item.file === chapterSpec);
  const targetLength = Number.parseInt(
    String(chapterSpecFieldMap(chapterSpecSnapshot?.content || '').get('字数目标') || '').match(/\d+/)?.[0] || '',
    10
  );
  const structureFingerprint = crypto.createHash('sha256').update(JSON.stringify({
    version: 1,
    chapterNumber: number,
    files: contextSnapshots
      .filter(item => structureFilePaths.has(item.file))
      .map(item => ({
        path: item.relativePath,
        content: item.content.replace(/\r\n?/g, '\n')
      }))
      .sort((left, right) => left.path.localeCompare(right.path))
  })).digest('hex');
  const context = contextSnapshots
    .map(item => `【${item.label}】\n${item.content}`)
    .join('\n\n---\n\n');
  return {
    ready: missing.length === 0,
    missing,
    chapterNumber: number,
    projectPath: root,
    targetLength: Number.isFinite(targetLength) && targetLength > 0 ? targetLength : 0,
    structureFingerprint,
    files: {
      settings: settingFiles,
      outline: storyOutline,
      outlines: masterOutlines,
      volumePlan,
      climaxMap,
      chapterSpec,
      previousChapter
    },
    context
  };
}

export function parseNovelStructureFiles(output = '') {
  const files = [];
  const pattern = /^===FILE:(.+?)===\s*\r?\n([\s\S]*?)^===END_FILE===\s*$/gm;
  let match;
  while ((match = pattern.exec(String(output || ''))) !== null) {
    const relativePath = match[1].trim().replace(/\\/g, '/').replace(/^\/+/, '');
    const content = match[2].trim();
    const allowed = /^大纲\/[^/]+\.md$/i.test(relativePath)
      || /^规格\/第\d{3,4}章\.yaml$/i.test(relativePath);
    if (!allowed || relativePath.includes('..')) throw new Error(`只允许写入大纲和章节规格：${relativePath}`);
    if (!content) throw new Error(`结构文件内容为空：${relativePath}`);
    if (!validNovelStructureFileContent(relativePath, content)) throw new Error(`结构文件内容无效：${relativePath}`);
    files.push({ relativePath, content });
  }
  if (!files.length) throw new Error('没有识别到创作结构文件，请按 FILE/END_FILE 格式重新生成');
  return files;
}

function requiredNovelStructurePaths(chapterNumber = 1, requiredChapterCount = 5, requireMasterOutline = false) {
  const number = normalizeNovelChapterNumber(chapterNumber);
  const count = Math.max(1, Math.min(20, Number.parseInt(requiredChapterCount, 10) || 1));
  const paths = requireMasterOutline
    ? ['大纲/故事大纲.md', '大纲/卷规划.md', '大纲/高潮点.md']
    : [];
  for (let index = 0; index < count; index += 1) {
    paths.push(`规格/第${String(number + index).padStart(3, '0')}章.yaml`);
  }
  return paths;
}

function nonEmptyNovelStructureFile(root, relativePath) {
  const filePath = path.resolve(root, ...relativePath.split('/'));
  assertSafeContainedPath(root, filePath, '小说结构完整性检查路径');
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;
  try { return validNovelStructureFileContent(relativePath, fs.readFileSync(filePath, 'utf8')); }
  catch { return false; }
}

export function saveNovelProjectStructure(projectPath, output = '', options = {}) {
  const root = normalizeLocalPath(projectPath);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`小说项目目录不存在：${root}`);
  const written = [];
  const skipped = [];
  const parsedFiles = parseNovelStructureFiles(output);
  if (options.requireMasterOutline || options.requiredChapterCount) {
    const provided = new Set(parsedFiles.map(file => file.relativePath));
    const required = requiredNovelStructurePaths(
      options.chapterNumber,
      options.requiredChapterCount,
      options.requireMasterOutline === true
    );
    const missing = required.filter(relativePath => (
      !provided.has(relativePath) && !nonEmptyNovelStructureFile(root, relativePath)
    ));
    if (missing.length) throw new Error(`结构输出不完整，缺少：${missing.join('、')}`);
  }
  const files = parsedFiles.map(file => ({
    ...file,
    filePath: path.resolve(root, ...file.relativePath.split('/'))
  }));
  for (const file of files) {
    assertSafeContainedPath(root, file.filePath, '小说结构写入路径');
  }
  for (const file of files) {
    const { filePath } = file;
    if (fs.existsSync(filePath)) {
      skipped.push({ ...file, filePath });
      continue;
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    assertSafeContainedPath(root, filePath, '小说结构写入路径');
    fs.writeFileSync(filePath, `${file.content}\n`);
    written.push({ ...file, filePath });
  }
  return { projectPath: root, written, skipped };
}

export function readLocalContent(inputPath, options = {}) {
  const maxBytes = Number(options.maxBytes || 240000);
  const maxFiles = Number(options.maxFiles || 80);
  const fullPath = normalizeLocalPath(inputPath);
  if (!fs.existsSync(fullPath)) throw new Error(`路径不存在：${fullPath}`);
  const stat = fs.statSync(fullPath);
  const root = stat.isDirectory() ? fullPath : path.dirname(fullPath);
  const projectRoot = detectWritingProjectRoot(fullPath, stat);
  if (stat.isDirectory()) {
    const selectedIsProjectRoot = projectRoot
      && canonicalProjectPathIdentity(projectRoot) === canonicalProjectPathIdentity(fullPath);
    if (!selectedIsProjectRoot && directNestedNovelProjectDirectories(fullPath).length) {
      throw new Error('所选目录包含一个或多个嵌套小说项目，请选择具体项目目录后再读取。');
    }
  }
  let projectInfo = detectProjectInfo(projectRoot);
  if (projectInfo?.kind === 'novel') {
    const owner = ensureNovelProjectOwner(projectInfo.projectRoot);
    assertNovelProjectContentOwner(owner.projectPath, owner);
    projectInfo = {
      ...projectInfo,
      projectRoot: owner.projectPath,
      projectId: owner.projectId,
      projectIdentity: owner.projectIdentity
    };
  }
  const filePaths = stat.isDirectory() ? collectTextFiles(fullPath, maxFiles) : [fullPath];
  const scannedFiles = filePaths
    .filter(filePath => isLikelyTextFile(filePath))
    .map(filePath => ({
      path: filePath,
      relativePath: stat.isDirectory() ? displayRelativePath(path.relative(root, filePath)) : path.basename(filePath)
    }));
  const files = [];
  const chunks = [];
  const planningChunks = [];
  let used = 0;
  for (const filePath of filePaths) {
    if (!isLikelyTextFile(filePath)) continue;
    const raw = fs.readFileSync(filePath);
    if (isBinaryBuffer(raw)) continue;
    const rel = stat.isDirectory() ? displayRelativePath(path.relative(root, filePath)) : path.basename(filePath);
    const header = `\n\n---\n文件：${rel}\n---\n`;
    const remaining = Math.max(0, maxBytes - used - Buffer.byteLength(header));
    if (remaining <= 0) break;
    const text = raw.toString('utf8');
    const clipped = Buffer.byteLength(text) > remaining ? text.slice(0, remaining) : text;
    chunks.push(`${header}${clipped}`);
    if (isPlanningContextFile(rel)) planningChunks.push(`${header}${clipped}`);
    used += Buffer.byteLength(header) + Buffer.byteLength(clipped);
    files.push({ path: filePath, relativePath: rel, bytes: raw.length, truncated: clipped.length < text.length });
  }
  if (!files.length) throw new Error('没有读取到可用的文本文件；支持 .md/.txt/.json/.yaml/.js/.py 等文本格式');
  const content = chunks.join('').trim();
  const suggestedInput = inferLocalWritingDefaults(fullPath, stat.isDirectory() ? 'directory' : 'file', files, content, scannedFiles);
  if (projectInfo?.kind === 'novel') {
    const nextChapter = Math.max(1, Number(projectInfo.latestChapter || 0) + 1);
    suggestedInput.genre = 'novel';
    suggestedInput.taskType = projectInfo.latestChapter > 0 ? 'expand' : (suggestedInput.taskType || 'create');
    suggestedInput.targetLength = '8000';
    suggestedInput.chapterLength = '8000';
    suggestedInput.chapterNumber = String(nextChapter);
    suggestedInput.title = `第${String(nextChapter).padStart(3, '0')}章`;
    suggestedInput.audience ||= '长篇小说/网文读者';
    suggestedInput.tone ||= '长篇小说、画面感强、人物动机清晰、节奏紧凑';
    suggestedInput.chapterGoal ||= projectInfo.mainlineReady
      ? '承接上一章推进主线，保持人物弧光、伏笔连续和章末钩子'
      : '结合已有设定、大纲和正文，继续补全主线与人物关系';
    suggestedInput.brief = projectInfo.latestChapter > 0
      ? `你正在续写${projectInfo.compatibilityMode ? '兼容小说项目' : 'webnovel-writer 项目'}《${projectInfo.projectName || '未命名小说'}》第${String(nextChapter).padStart(3, '0')}章。请严格承接本地项目中的正文、大纲、设定与当前状态，保持人物、伏笔和剧情连续。`
      : `你正在为${projectInfo.compatibilityMode ? '兼容小说项目' : 'webnovel-writer 项目'}《${projectInfo.projectName || '未命名小说'}》开始创作正文。请优先遵守本地项目中的设定、大纲与现有章节约束。`;
  }
  return {
    kind: stat.isDirectory() ? 'directory' : 'file',
    path: fullPath,
    files,
    truncated: filePaths.length > files.length || files.some(f => f.truncated),
    content,
    planningContent: planningChunks.join('').trim(),
    projectInfo,
    suggestedInput
  };
}

function listLocalCompatibleProjectFiles(projectRoot = '') {
  const collect = (dir, limit = 500, extensions = ['.md', '.txt']) => {
    if (!dir || !fs.existsSync(dir)) return [];
    assertSafeContainedPath(projectRoot, dir, '小说项目读取路径');
    const files = collectTextFiles(dir, limit)
      .filter(file => extensions.includes(path.extname(file).toLowerCase()))
      .sort((a, b) => (chapterNumberFromText(a) || 0) - (chapterNumberFromText(b) || 0) || a.localeCompare(b, 'zh-CN'));
    for (const file of files) assertSafeContainedPath(projectRoot, file, '小说项目读取路径');
    return files;
  };
  const collectAliases = (directories, limit, extensions) => [...new Set(
    directories.flatMap(directory => collect(path.join(projectRoot, directory), limit, extensions))
  )];
  const textExtensions = ['.md', '.txt', '.json', '.yaml', '.yml'];
  return {
    chapters: collectAliases(LOCAL_NOVEL_SOURCE_DIRECTORIES.chapters, 2000, ['.md', '.txt']),
    outlines: collectAliases(LOCAL_NOVEL_SOURCE_DIRECTORIES.outlines, 300, textExtensions),
    settings: collectAliases(LOCAL_NOVEL_SOURCE_DIRECTORIES.settings, 300, textExtensions),
    projects: collectAliases(LOCAL_NOVEL_SOURCE_DIRECTORIES.projects, 300, textExtensions),
    reviews: collectAliases(LOCAL_NOVEL_SOURCE_DIRECTORIES.reviews, 300, textExtensions),
    specs: collectAliases(LOCAL_NOVEL_SOURCE_DIRECTORIES.specs, 300, textExtensions),
    memories: collectAliases(LOCAL_NOVEL_SOURCE_DIRECTORIES.memories, 500, textExtensions)
  };
}

function stripMarkdownPreview(text = '') {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
    .replace(/[>*_~]/g, ' ')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function summarizeLocalText(text = '', max = 180) {
  const clean = stripMarkdownPreview(text);
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function relativeProjectPath(projectRoot = '', filePath = '') {
  try {
    return path.relative(projectRoot, filePath) || path.basename(filePath);
  } catch {
    return path.basename(filePath || '');
  }
}

function titleFromTextOrFile(text = '', filePath = '') {
  const chapterHeading = String(text || '').match(/^(?:#\s*)?(第\s*(?:[0-9０-９]{1,4}|[一二三四五六七八九十百千零〇两]+)\s*章[^\n]*)/m)?.[1]?.trim();
  if (chapterHeading) return cleanTitle(chapterHeading);
  const heading = String(text || '').match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (heading) return cleanTitle(heading);
  return cleanTitle(path.basename(filePath || '').replace(/\.[^.]+$/, ''));
}

function extractKeywordSnippets(text = '', keyword = '', radius = 70, maxMatches = 3) {
  const source = stripMarkdownPreview(text);
  const needle = String(keyword || '').trim();
  if (!source || !needle) return [];
  const snippets = [];
  let offset = 0;
  while (snippets.length < maxMatches) {
    const index = source.indexOf(needle, offset);
    if (index < 0) break;
    const start = Math.max(0, index - radius);
    const end = Math.min(source.length, index + needle.length + radius);
    const snippet = source.slice(start, end).trim();
    if (snippet) snippets.push(snippet);
    offset = index + needle.length;
  }
  return [...new Set(snippets)];
}

function extractNamedEntitiesFromLocalText(text = '') {
  const banned = new Set(['正文', '大纲', '设定', '设定集', '世界观', '主线', '优点', '问题', '建议', '阻断', '人物设定', '章节', '标题']);
  const names = new Set();
  for (const match of String(text || '').matchAll(/(?:^|\n)\s*[#>*\-\d.\s（）()【】\[\]]*([\u4e00-\u9fa5]{2,6})[：:]/gm)) {
    const name = String(match[1] || '').trim();
    if (name && !banned.has(name)) names.add(name);
  }
  return [...names];
}

function escapeRegexLiteral(text = '') {
  return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitRelationshipSentences(text = '') {
  return String(text || '')
    .replace(/\r/g, '\n')
    .split(/(?:[。！？!\?\n；;]+|\s+-\s+|(?=\s+(?:主角|男主|女主|男主角|女主角|导师|师父|宿敌|反派|配角|伙伴|同行者|妹妹|弟弟|哥哥|姐姐|父亲|母亲|人物|角色|监正|对手)[：:]))/)
    .map(part => part.trim())
    .filter(Boolean);
}

function isNegatedRelationshipClause(text = '') {
  return /(?:尚未|未曾|还未|并未|没有|从未)[^。！？!\?\n；;，,]{0,16}(?:交锋|交手|敌对|合作|见面|结盟|冲突|相识|指点|收徒)/.test(String(text || ''));
}

function isBystanderObservationForPair(clause = '', entityA = '', entityB = '') {
  const clean = String(clause || '');
  if (!clean) return false;
  for (const name of [entityA, entityB].filter(Boolean)) {
    const escaped = escapeRegexLiteral(name);
    if (new RegExp(`${escaped}[^，,。！？]{0,8}(?:旁观|静静(?:地)?注视|注视着|暗中观察|冷眼旁观|在旁|收回目光|低声自语|目光落在)`).test(clean)) {
      return true;
    }
  }
  return false;
}

function extractDirectPairClauses(snippet = '', entityA = '', entityB = '', sourceType = '') {
  const sentences = splitRelationshipSentences(snippet);
  const sameSentence = [];
  const adjacent = [];
  if (!entityA || !entityB) return { sameSentence, adjacent, direct: [] };
  for (const sentence of sentences) {
    if (sentence.includes(entityA) && sentence.includes(entityB) && !isNegatedRelationshipClause(sentence)) {
      sameSentence.push(sentence);
    }
  }
  const structured = ['setting', 'spec', 'project', 'memory'].includes(sourceType);
  for (let index = 0; index < sentences.length - 1; index++) {
    const left = sentences[index];
    const right = sentences[index + 1];
    const leftA = left.includes(entityA);
    const leftB = left.includes(entityB);
    const rightA = right.includes(entityA);
    const rightB = right.includes(entityB);
    if (!((leftA && !leftB && rightB && !rightA) || (leftB && !leftA && rightA && !rightB))) continue;
    const combined = `${left}。${right}`;
    if (isNegatedRelationshipClause(combined)) continue;
    if (structured) {
      const bareRoleHeader = /^(?:主角|男主|女主|男主角|女主角|导师|师父|宿敌|反派|配角|伙伴|同行者|妹妹|弟弟|哥哥|姐姐|父亲|母亲|人物|角色|监正|对手)[：:][\u4e00-\u9fa5]{2,4}$/;
      const leftIsProtagonist = /主角/.test(left);
      if (bareRoleHeader.test(left) && bareRoleHeader.test(right) && !leftIsProtagonist) continue;
      adjacent.push(combined);
      continue;
    }
    const rightStartsWithPronoun = /^[“"「『]?[他她]/.test(right);
    const leftHasPronoun = /[他她]/.test(left);
    const rightStartsWithTarget = (leftA && right.startsWith(entityB)) || (leftB && right.startsWith(entityA));
    if (rightStartsWithPronoun || (leftHasPronoun && rightStartsWithTarget)) {
      adjacent.push(combined);
    }
  }
  return { sameSentence, adjacent, direct: [...sameSentence, ...adjacent] };
}

function hasDirectPairInteraction(pairEvidence = [], entityA = '', entityB = '') {
  return pairEvidence.some(item => extractDirectPairClauses(item?.snippet || '', entityA, entityB, item?.source || '').direct.length > 0);
}

function inferRelationshipLabel(text = '', entityA = '', entityB = '') {
  const clean = String(text || '');
  if (isNegatedRelationshipClause(clean)) return '关联';
  if (entityA && entityB && isBystanderObservationForPair(clean, entityA, entityB)) return '关注/旁观';
  if (/(同盟|结盟|合作|联手|协助|约定合作|结伴|并肩|同伴|同行|互助)/.test(clean)) return '合作/同盟';
  if (/(师徒|收徒|师父|师尊|师兄|师姐|导师|引路人|老师|指点|点拨|授业)/.test(clean)) return '师徒';
  if (/(父子|母子|姐妹|兄弟|兄妹|姐弟|母女|父女|妹妹|姐姐|弟弟|哥哥|亲属|血脉|未婚妻|未婚夫|夫妻|道侣)/.test(clean)) return '亲属';
  if (/(切磋|较量|试探|交手|比试|对决|角逐)/.test(clean)) return '竞争/切磋';
  if (/(敌对|追杀|血仇|深仇|仇敌|仇人|仇|对峙|冲突|死敌|挑衅|宿敌|交锋|厮杀|追捕|通缉|威压|硬撼)/.test(clean)) return '敌对';
  if (/(旁观|注视|观察|好奇|留意|审视|目光落在|收回目光|侧目|兴趣|赏识|敬畏|忌惮|眼神复杂)/.test(clean)) return '关注/旁观';
  return '关联';
}

function inferRelationshipLabelFromEvidence(entries = [], entityA = '', entityB = '') {
  const ordered = [
    ...entries.filter(item => item?.source !== 'outline'),
    ...entries.filter(item => item?.source === 'outline')
  ];
  if (entityA && entityB) {
    for (const item of ordered) {
      const { sameSentence } = extractDirectPairClauses(item?.snippet || '', entityA, entityB, item?.source || '');
      for (const clause of sameSentence) {
        const label = inferRelationshipLabel(clause, entityA, entityB);
        if (label !== '关联') return label;
      }
    }
    for (const item of ordered) {
      const { adjacent } = extractDirectPairClauses(item?.snippet || '', entityA, entityB, item?.source || '');
      for (const clause of adjacent) {
        const label = inferRelationshipLabel(clause, entityA, entityB);
        if (label !== '关联') return label;
      }
    }
    return '关联';
  }
  for (const item of ordered) {
    const label = inferRelationshipLabel(item?.snippet || '');
    if (label !== '关联') return label;
  }
  return '关联';
}

function sanitizeRelationshipTarget(name = '') {
  return normalizeCompatibleEntityName(String(name || '').replace(/^(?:人物|角色|关系|目标|对象)[：:]?/, '').trim());
}

function extractRelationshipCandidates(text = '', entity = '') {
  const banned = new Set([
    '第一章', '第二章', '第三章', '第四章', '第五章', '正文', '大纲', '设定', '设定集', '世界观', '主线', '命册', '旧书楼', '县学',
    '夜搜旧书', '寒灯照旧', '命册夜搜', '追查命册', '合作追查', '互相试探', '关系仍是', '两人约定', '仍是互相', '问天术'
  ]);
  const found = new Set();
  for (const raw of extractNamedEntitiesFromLocalText(text)) {
    const name = sanitizeRelationshipTarget(raw);
    if (!name || name === entity || banned.has(name)) continue;
    if (!isLikelyCharacterName(name)) continue;
    found.add(name);
  }
  for (const match of String(text || '').match(/[\u4e00-\u9fa5]{2,4}/g) || []) {
    const name = sanitizeRelationshipTarget(match || '');
    if (!name || name === entity || banned.has(name)) continue;
    if (!isLikelyCharacterName(name)) continue;
    const index = String(text || '').indexOf(match);
    const previous = index > 0 ? String(text || '').slice(Math.max(0, index - 1), index) : '';
    if (previous && /[与和同向对把将跟被于在从仍]/.test(previous)) continue;
    found.add(name);
  }
  found.delete(entity);
  return [...found];
}

function normalizeCompatibleEntityName(raw = '') {
  return String(raw || '')
    .replace(/^第[0-9０-９一二三四五六七八九十百千零〇两]+[章卷回节幕部阶段]+/, '')
    .replace(/^[#*\-\s>【\[「『《"'`]+/, '')
    .replace(/[\]】」』》"'`（(）)：:，,。；;！!？?\s].*$/, '')
    .replace(/(?:说道|道|问道|问|答道|答|看向|看着|看了|低声|轻声|沉声|开口|出声|冷笑|笑道)$/, '')
    .trim();
}

function isLikelyCharacterName(name = '') {
  const clean = normalizeCompatibleEntityName(name);
  if (!/^[\u4e00-\u9fa5]{2,4}$/.test(clean)) return false;
  if (/^第[一二三四五六七八九十百千万零〇两\d]+[卷章回阶段部幕节篇]/.test(clean)) return false;
  if (/[的了把被向从]/.test(clean)) return false;
  if (/^(?:本章|本卷|当前|核心|基本|一句|正典|不可|允许|预计|叙事|读者|文化|知识|反差|世界|武魂|势力|升级|觉醒|分卷|关键|总体|卷内|递进|中段|危机|卷末|阶段|开局|目标|进入|触发|付出|已回|新开|新出|出场|主要|相关|时间|地点|节奏|伏笔|实质|章节|前期|中期|后期|短期|长期|初境|中境|巅峰|最终|前世|今生|流水|生成|召唤|高光|铺垫|修正|位置|余波|净变|中心|关系|情感|冲突|爽点|金手|外在|内在|创伤|误信|假设|基调|题材|成长|崛起|质变|揭秘|神战|终局|初立)/.test(clean)) return false;
  if (/(章节|主角|女主|男主|反派|设定|大纲|正文|问题|建议|优点|世界观|主线|县学|司天监|命册|旧书楼|星图|问天术|寒灯症|妹妹|母亲|同行者|对手|监正|项目|评分|分项|总评|总分|总结|概要|策略|结论|桥接|模式|状态|伏笔|无名|线索|钩子|命灯|星位|旧约|白火|钟声|抄卷|人味|信息密度|冲突强度|叙事节奏|平台适配|文风稳定|剧情推进|人物弧光|逻辑|结构|表达|真实|动机|目的|作用|年龄|类型|能力|特点|出身|性格|境界|身份|体系|分布|机制|等级|脉络|原则|思路|卖点|承诺|定位|边界|驱动|缺口|回报|窗口|事件|选择|代价|结果|进展|转折|起点|功能|操作|推进|挑战|阶段|规划|总纲|秘卷|宗门|学院|家族|长老|代表|执事|弟子|考生|护卫|侍卫|路人|旁观|背景|学徒|管事|掌柜|侍女|家丁|士兵|探子|导师|引路|宿敌|伙伴|知己|读者|系统|大陆|帝国|宗派|残碑|胎记|遗迹|演武|山门|大殿|藏书|静心|梅林|寒梅|白虎|青莲|剑歌|诗魂|武神|英魂|废材|废柴|天才|少年|少女|青年|老者|老人|学子|魂师|修士|强敌|强者|天骄|古神|苍生|轮回|虚空|忠义|意境|诗意|剑意|杀气|魂力|精神|人物|角色|剧情|场景|目标|位置|操作|功能|时间|地点|节奏)/.test(clean)) return false;
  if (['问天', '百家', '终局', '夜搜', '旧书', '本章', '本卷', '长期', '短期', '中期', '前期', '后期', '成长', '崛起', '质变', '揭秘', '神战', '开局', '余波', '代价', '选择', '假设', '题材', '基调', '地点', '节奏', '前世', '今生', '初境', '中境', '巅峰', '初立', '伏笔', '卖点', '定位', '边界', '驱动', '缺口', '创伤', '误信', '策略', '铺垫', '转折', '高光', '爽点', '冲突', '关系', '情感', '配角', '群像', '读者'].includes(clean)) return false;
  return true;
}

function extractEmbeddedJsonObject(text = '') {
  const raw = String(text || '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function formatCompatibleEntryText(text = '', sourceType = '') {
  const raw = String(text || '');
  if (sourceType !== 'memory') return raw;
  const parsed = extractEmbeddedJsonObject(raw);
  if (!parsed) return raw;
  const parts = [];
  if (typeof parsed.summary === 'string' && parsed.summary.trim()) parts.push(parsed.summary.trim());
  if (Array.isArray(parsed.characterChanges)) {
    for (const item of parsed.characterChanges) {
      const line = String(item || '').trim();
      if (line) parts.push(line);
    }
  }
  if (Array.isArray(parsed.characterStates)) {
    for (const item of parsed.characterStates) {
      if (!item || typeof item !== 'object') continue;
      const name = String(item.character || item.name || '').trim();
      const details = [item.status, item.location, item.goal, item.relation, item.summary]
        .map(value => String(value || '').trim())
        .filter(Boolean)
        .join('，');
      if (name && details) parts.push(`${name}：${details}`);
    }
  }
  if (Array.isArray(parsed.facts)) {
    for (const item of parsed.facts) {
      const line = String(item || '').trim();
      if (line) parts.push(line);
    }
  }
  return parts.length ? parts.join('\n') : raw;
}

function isCharacterProfileFile(filePath = '') {
  const base = path.basename(String(filePath || ''), path.extname(String(filePath || ''))).trim();
  if (!base) return false;
  if (/(人物|角色|人设|卡|档案|cast|character)/i.test(base)) return true;
  const parent = path.basename(path.dirname(String(filePath || ''))).trim();
  return /^(设定|设定集|故事设定)$/.test(parent) && isLikelyCharacterName(base);
}

function extractYamlRoleListNames(text = '') {
  const names = [];
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  let inList = false;
  let listIndent = -1;
  for (const rawLine of lines) {
    const header = rawLine.match(/^(\s*)(?:[-*]\s*)?(?:新出场角色|出场角色|主要角色|登场角色|相关角色|关键人物|角色列表|人物列表)\s*[：:]\s*(.*)$/);
    if (header) {
      listIndent = header[1].length;
      const inline = String(header[2] || '').trim();
      if (inline && inline !== '[]') {
        for (const part of inline.replace(/^\[|\]$/g, '').split(/[、,，/；;]+/)) {
          const clean = normalizeCompatibleEntityName(part);
          if (isLikelyCharacterName(clean)) names.push(clean);
        }
        inList = false;
      } else {
        inList = inline !== '[]';
      }
      continue;
    }
    if (!inList) continue;
    if (!rawLine.trim()) continue;
    const bullet = rawLine.match(/^(\s*)[-*+]\s+(.+)$/);
    if (bullet && bullet[1].length >= listIndent) {
      const clean = normalizeCompatibleEntityName(bullet[2]);
      if (isLikelyCharacterName(clean)) names.push(clean);
      continue;
    }
    inList = false;
  }
  return names;
}

function extractStructuredMemoryCharacters(text = '') {
  const parsed = extractEmbeddedJsonObject(text);
  if (!parsed) return [];
  const names = [];
  const push = (raw = '') => {
    const clean = normalizeCompatibleEntityName(raw);
    if (clean && clean !== '读者' && isLikelyCharacterName(clean)) names.push(clean);
  };
  for (const item of Array.isArray(parsed.characterStates) ? parsed.characterStates : []) {
    if (item && typeof item === 'object') push(item.character || item.name || '');
  }
  for (const item of Array.isArray(parsed.knowledgeStates) ? parsed.knowledgeStates : []) {
    if (item && typeof item === 'object') push(item.character || item.name || '');
  }
  for (const entry of Array.isArray(parsed.characterChanges) ? parsed.characterChanges : []) {
    const match = String(entry || '').match(/^\s*([\u4e00-\u9fa5]{2,4})[：:]/);
    if (match) push(match[1]);
  }
  return names;
}

function resolveCompatibleProtagonistName(projectRoot = '', preloadedFiles = null, options = {}) {
  const files = preloadedFiles || listLocalCompatibleProjectFiles(projectRoot);
  const targetChapter = Number(options.targetChapter || 0);
  const withinChapter = (file) => {
    if (targetChapter <= 0) return true;
    const chapter = chapterNumberFromText(file) || 0;
    return !chapter || chapter <= targetChapter;
  };
  const candidates = [
    ...(files.settings || []),
    ...(files.specs || []),
    ...(files.outlines || []),
    ...(files.projects || [])
  ].filter(file => !isPipelineStageArtifactFile(file) && withinChapter(file));
  for (const file of candidates) {
    const text = readTextIfExists(file);
    if (!text) continue;
    const patterns = [
      /(?:^|[\n，,。；;\s])主角[：:]\s*([^\n]{1,24})/m,
      /(?:^|\n)\s*[-*+]?\s*([\u4e00-\u9fa5]{2,4})\s*[（(]\s*主角\s*[）)]/m,
      /(?:^|\n)\s*[#>*\-\d.\s]*([\u4e00-\u9fa5]{2,4})[：:]\s*主角(?:[，,。；;\s]|$)/m,
      /主角([\u4e00-\u9fa5]{2,4})[（(]/m
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (!match) continue;
      const clean = normalizeCompatibleEntityName(match[1]);
      if (isLikelyCharacterName(clean)) return clean;
    }
  }
  return '';
}

function collectCompatibleKnownEntities(projectRoot = '', preloadedFiles = null, options = {}) {
  const files = preloadedFiles || listLocalCompatibleProjectFiles(projectRoot);
  const targetChapter = Number(options.targetChapter || 0);
  const names = new Set();
  const push = (raw = '') => {
    const clean = normalizeCompatibleEntityName(raw);
    if (isLikelyCharacterName(clean)) names.add(clean);
  };
  const withinChapter = (file) => {
    if (targetChapter <= 0) return true;
    const chapter = chapterNumberFromText(file) || 0;
    return !chapter || chapter <= targetChapter;
  };
  const planningFiles = [
    ...(files.settings || []),
    ...(files.specs || []),
    ...(files.outlines || []),
    ...(files.projects || [])
  ].filter(file => !isPipelineStageArtifactFile(file) && withinChapter(file));
  for (const file of planningFiles) {
    const text = readTextIfExists(file);
    if (!text) continue;
    if (isCharacterProfileFile(file)) {
      push(path.basename(file, path.extname(file)));
      for (const match of String(text).matchAll(/(?:^|\n)\s*[#>*\-\d.\s（）()【】\[\]]*([\u4e00-\u9fa5]{2,4})[：:]/gm)) {
        push(match[1]);
      }
    }
    for (const match of String(text).matchAll(/^##\s+(?:人物|角色|主角|男主|女主|配角|反派|宿敌|导师|伙伴)[：:]\s*([^\n]{1,24})$/gm)) push(match[1]);
    for (const match of String(text).matchAll(/(?:^|\{|\s)name:\s*([^,}\n]+)/g)) push(match[1]);
    for (const match of String(text).matchAll(/(?:^|[\n，,。；;\s])(?:主角|男主|女主|女主角|男主角|同行者|妹妹|姐姐|弟弟|哥哥|父亲|母亲|师父|导师|引路人|宿敌|反派|监正|对手|人物|角色)[：:]\s*([^\n]{1,24})/gm)) {
      push(match[1]);
    }
    for (const match of String(text).matchAll(/主角([\u4e00-\u9fa5]{2,4})[（(]/g)) push(match[1]);
    for (const name of extractYamlRoleListNames(text)) push(name);
  }
  for (const file of (files.memories || []).filter(withinChapter)) {
    const text = readTextIfExists(file);
    if (!text) continue;
    for (const name of extractStructuredMemoryCharacters(text)) push(name);
    for (const match of String(text).matchAll(/(?:^|\{|\s)name:\s*([^,}\n]+)/g)) push(match[1]);
  }
  return [...names];
}

function relationshipSignalScore(text = '') {
  const clean = String(text || '');
  if (isNegatedRelationshipClause(clean)) return 0;
  let score = 0;
  if (/(同盟|结盟|合作|联手|协助|约定合作|互相试探|试探|结伴|同行|并肩|交易|互助)/.test(clean)) score += 3;
  if (/(敌对|追杀|血仇|深仇|仇敌|仇|对峙|冲突|死敌|通缉|追捕|盯上|不会放过|挑衅|宿敌|交锋|威压|硬撼)/.test(clean)) score += 3;
  if (/(师徒|收徒|师父|师尊|师兄|师姐|导师|引路人|老师|指点|点拨|父子|母子|姐妹|兄弟|兄妹|姐弟|母女|父女|妹妹|姐姐|弟弟|哥哥|亲属|未婚妻|夫妻|道侣)/.test(clean)) score += 3;
  if (/(切磋|较量|交手|比试|对决|旁观|注视|观察|好奇|审视|目光落在|收回目光|兴趣|赏识|敬畏|忌惮|眼神复杂)/.test(clean)) score += 3;
  if (/(帮助|保护|提醒|救|搭救|合作追查|共同)/.test(clean)) score += 2;
  return score;
}

function relationshipSignalScoreForPair(item = {}, entityA = '', entityB = '') {
  if (!entityA || !entityB) return relationshipSignalScore(item?.snippet || '');
  const { direct } = extractDirectPairClauses(item?.snippet || '', entityA, entityB, item?.source || '');
  if (!direct.length) return 0;
  return direct.reduce((best, clause) => Math.max(best, relationshipSignalScore(clause)), 0);
}

function scoreRelationshipEvidence(entries = [], entityA = '', entityB = '') {
  const uniqueBySource = (source) => new Set(entries.filter(item => item.source === source).map(item => item.relativePath || `${item.source}:${item.chapter}:${item.title}`)).size;
  const chapterCount = uniqueBySource('chapter');
  const structuredCount = uniqueBySource('setting') + uniqueBySource('spec') + uniqueBySource('project') + uniqueBySource('memory');
  const reviewCount = uniqueBySource('review');
  const outlineCount = uniqueBySource('outline');
  const signalScore = entries.reduce((sum, item) => sum + relationshipSignalScoreForPair(item, entityA, entityB), 0);
  return chapterCount * 4 + structuredCount * 3 + reviewCount + Math.min(outlineCount, 1) + signalScore;
}

function extractPairSnippets(text = '', entityA = '', entityB = '', radius = 70, maxMatches = 3) {
  const source = stripMarkdownPreview(text);
  if (!source || !entityA || !entityB) return [];
  const positionsA = [];
  const positionsB = [];
  let offset = 0;
  while (true) {
    const index = source.indexOf(entityA, offset);
    if (index < 0) break;
    positionsA.push(index);
    offset = index + entityA.length;
  }
  offset = 0;
  while (true) {
    const index = source.indexOf(entityB, offset);
    if (index < 0) break;
    positionsB.push(index);
    offset = index + entityB.length;
  }
  const pairs = [];
  for (const a of positionsA) {
    for (const b of positionsB) {
      const distance = Math.abs(a - b);
      if (distance > 180) continue;
      pairs.push({ a, b, distance });
    }
  }
  pairs.sort((left, right) => left.distance - right.distance || left.a - right.a);
  const windows = [];
  const snippets = [];
  for (const { a, b } of pairs) {
    const start = Math.max(0, Math.min(a, b) - radius);
    const end = Math.min(source.length, Math.max(a + entityA.length, b + entityB.length) + radius);
    const overlapsExisting = windows.some(win => {
      const overlap = Math.min(win.end, end) - Math.max(win.start, start);
      const minLength = Math.max(1, Math.min(win.end - win.start, end - start));
      return overlap > minLength * 0.45;
    });
    if (overlapsExisting) continue;
    const snippet = source.slice(start, end).trim();
    if (!snippet) continue;
    windows.push({ start, end });
    snippets.push(snippet);
    if (snippets.length >= maxMatches) break;
  }
  return [...new Set(snippets)];
}

function selectLatestCompatibleChapterFiles(chapterFiles = [], chapterNumbers = new Map()) {
  const grouped = new Map();
  const unnumbered = [];
  for (const file of chapterFiles) {
    const chapter = chapterNumbers.get(file) || 0;
    if (chapter <= 0) {
      unnumbered.push(file);
      continue;
    }
    const key = `${chapterFilePathKey(path.dirname(file))}::${chapter}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(file);
  }
  const selected = [...unnumbered];
  for (const group of grouped.values()) {
    if (group.length === 1) {
      selected.push(group[0]);
      continue;
    }
    const sorted = [...group].sort((a, b) => {
      let mtimeDiff = 0;
      try { mtimeDiff = fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs; } catch {}
      if (mtimeDiff !== 0) return mtimeDiff;
      return b.localeCompare(a, 'zh-CN');
    });
    selected.push(sorted[0]);
  }
  return selected.sort((a, b) => (chapterNumbers.get(a) || 0) - (chapterNumbers.get(b) || 0) || a.localeCompare(b, 'zh-CN'));
}

function buildLocalCompatibleEntries(projectRoot = '') {
  const files = listLocalCompatibleProjectFiles(projectRoot);
  const chapterNumbers = chapterNumberMapFromChapterSources(files.chapters);
  const chapterFiles = selectLatestCompatibleChapterFiles(files.chapters, chapterNumbers);
  const grouped = [
    ...chapterFiles.map(file => ({ file, sourceType: 'chapter' })),
    ...files.settings.filter(file => !isPipelineStageArtifactFile(file)).map(file => ({ file, sourceType: 'setting' })),
    ...files.specs.filter(file => !isPipelineStageArtifactFile(file)).map(file => ({ file, sourceType: 'spec' })),
    ...files.memories.map(file => ({ file, sourceType: 'memory' })),
    ...files.outlines.filter(file => !isPipelineStageArtifactFile(file)).map(file => ({ file, sourceType: 'outline' })),
    ...files.reviews.filter(file => !isPipelineStageArtifactFile(file)).map(file => ({ file, sourceType: 'review' })),
    ...files.projects.filter(file => !isPipelineStageArtifactFile(file)).map(file => ({ file, sourceType: 'project' }))
  ];
  return grouped.map(item => {
    const rawText = readTextIfExists(item.file);
    const text = formatCompatibleEntryText(rawText, item.sourceType);
    return {
      file: item.file,
      source: item.sourceType,
      chapter: item.sourceType === 'chapter'
        ? (chapterNumbers.get(item.file) || 0)
        : (chapterNumberFromText(item.file) || 0),
      relativePath: relativeProjectPath(projectRoot, item.file),
      title: titleFromTextOrFile(rawText, item.file),
      text
    };
  }).filter(item => item.text);
}

function collectCompatiblePairEvidenceFromEntries(entries = [], entityA = '', entityB = '', targetChapter = 0) {
  const matches = [];
  for (const item of entries) {
    if (targetChapter > 0 && item.chapter > targetChapter) continue;
    if (!item.text.includes(entityA) || !item.text.includes(entityB)) continue;
    const snippets = extractPairSnippets(item.text, entityA, entityB, 90, 3);
    for (const snippet of snippets) {
      matches.push({
        source: item.source,
        chapter: item.chapter,
        relativePath: item.relativePath,
        title: item.title,
        snippet
      });
    }
  }
  return matches;
}

function collectCompatibleEntityMatchesFromEntries(entries = [], entity = '', targetChapter = 0) {
  const matches = [];
  for (const item of entries) {
    if (targetChapter > 0 && item.chapter > targetChapter) continue;
    if (!item.text.includes(entity)) continue;
    const snippets = extractKeywordSnippets(item.text, entity, 90, 3);
    for (const snippet of snippets) {
      matches.push({
        source: item.source,
        chapter: item.chapter,
        relativePath: item.relativePath,
        title: item.title,
        snippet
      });
    }
  }
  return matches;
}

function collectCompatiblePairEvidence(projectRoot, entityA = '', entityB = '', targetChapter = 0) {
  return collectCompatiblePairEvidenceFromEntries(buildLocalCompatibleEntries(projectRoot), entityA, entityB, targetChapter);
}

function collectCompatibleEntityMatches(projectRoot, entity = '', targetChapter = 0) {
  return collectCompatibleEntityMatchesFromEntries(buildLocalCompatibleEntries(projectRoot), entity, targetChapter);
}

export function retrieveNovelProjectMemories(projectRoot, options = {}) {
  const empty = { passages: [], notices: [], promptBlock: '' };
  if (!projectRoot) return empty;
  const root = normalizeLocalPath(projectRoot);
  if (options.projectId) assertNovelProjectContentOwner(root, options);
  const directory = path.join(root, '.writing-studio', 'memory');
  assertSafeContainedPath(root, directory, '项目记忆读取路径');
  const chapter = Number(options.chapter);
  if (!fs.existsSync(directory) || !Number.isInteger(chapter) || chapter < 1) return empty;
  const files = collectTextFiles(directory, 501);
  const notices = files.length > 500 ? ['记忆文件超过500份，仅扫描前500份。'] : [];
  const entries = [];
  let bytes = 0;
  let oversized = 0;
  for (const file of files.slice(0, 500)) {
    assertSafeContainedPath(root, file, '项目记忆读取路径');
    const memoryChapter = chapterNumberFromText(path.basename(file));
    if (!memoryChapter || memoryChapter >= chapter) continue;
    const size = fs.statSync(file).size;
    if (size > 128 * 1024) { oversized++; continue; }
    if (bytes + size > 8 * 1024 * 1024) { notices.push('本次记忆扫描达到8 MiB预算，剩余文件未读取。'); break; }
    bytes += size;
    entries.push({ chapter: memoryChapter, relativePath: relativeProjectPath(root, file), text: fs.readFileSync(file, 'utf8') });
  }
  if (oversized) notices.push(`${oversized}份记忆超过128 KiB，未参与检索。`);
  const passages = rankNovelMemoryPassages(entries.filter(entry => !hasNovelMemoryChapterMismatch(entry.text, entry.chapter)), String(options.query || ''));
  const characterState = buildNovelCharacterStateContext(entries, chapter);
  return { passages, notices: [...notices, ...characterState.notices], characterState,
    promptBlock: [formatNovelMemoryEvidence(passages, notices), characterState.promptBlock].filter(Boolean).join('\n\n') };
}

export function inspectProjectChapterMemoryCoverage(projectRoot = '', options = {}) {
  const root = normalizeLocalPath(projectRoot || '');
  if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`项目目录不存在：${root || projectRoot}`);
  }
  if (options.projectId) assertNovelProjectContentOwner(root, options);
  const files = listLocalCompatibleProjectFiles(root);
  const chapterNumbers = chapterNumberMapFromChapterSources(files.chapters);
  const latestPerChapter = new Map();
  for (const file of files.chapters) {
    const chapter = chapterNumbers.get(file) || 0;
    if (!Number.isInteger(chapter) || chapter < 1) continue;
    let mtimeMs = 0;
    try { mtimeMs = fs.statSync(file).mtimeMs; } catch {}
    const existing = latestPerChapter.get(chapter);
    if (!existing || mtimeMs > existing.mtimeMs || (mtimeMs === existing.mtimeMs && file.localeCompare(existing.file, 'zh-CN') > 0)) {
      latestPerChapter.set(chapter, { chapter, file, mtimeMs });
    }
  }
  const chapters = [...latestPerChapter.values()]
    .sort((a, b) => a.chapter - b.chapter)
    .map(({ chapter, file }) => {
      const text = readTextIfExists(file);
      return {
        chapter,
        title: titleFromTextOrFile(text, file),
        filePath: file,
        relativePath: relativeProjectPath(root, file),
        characters: [...String(text || '').trim()].length
      };
    });

  const memoryDir = path.join(root, '.writing-studio', 'memory');
  assertSafeContainedPath(root, memoryDir, '项目记忆读取路径');
  const settledSet = new Set();
  if (fs.existsSync(memoryDir)) {
    const stat = fs.lstatSync(memoryDir);
    if (!stat.isSymbolicLink() && stat.isDirectory()) {
      for (const file of collectTextFiles(memoryDir, 500)) {
        assertSafeContainedPath(root, file, '项目记忆读取路径');
        const memChapter = chapterNumberFromText(path.basename(file));
        if (!Number.isInteger(memChapter) || memChapter < 1) continue;
        const text = readTextIfExists(file);
        if (!text || hasNovelMemoryChapterMismatch(text, memChapter)) continue;
        settledSet.add(memChapter);
      }
    }
  }
  const settledChapters = [...settledSet].sort((a, b) => a - b);
  const missingChapters = chapters.filter(item => !settledSet.has(item.chapter));
  return {
    projectPath: root,
    totalChapters: chapters.length,
    settledCount: settledChapters.length,
    settledChapters,
    missingCount: missingChapters.length,
    missingChapters,
    chapters
  };
}

function buildLocalCompatibleContextPayload(projectRoot, projectInfo = {}, targetChapter = 0) {
  const files = listLocalCompatibleProjectFiles(projectRoot);
  const chapterNumbers = chapterNumberMapFromChapterSources(files.chapters);
  const recentChapters = files.chapters
    .map(file => ({ file, chapter: chapterNumbers.get(file) || 0 }))
    .filter(item => !targetChapter || !item.chapter || item.chapter <= targetChapter)
    .sort((a, b) => a.chapter - b.chapter || a.file.localeCompare(b.file, 'zh-CN'))
    .slice(-3)
    .map(({ file, chapter }) => {
      const text = readTextIfExists(file);
      return {
        chapter,
        title: titleFromTextOrFile(text, file),
        relativePath: relativeProjectPath(projectRoot, file),
        excerpt: summarizeLocalText(text, 160)
      };
    });
  const outlineHighlights = files.outlines.slice(0, 3)
    .map(file => summarizeLocalText(readTextIfExists(file), 180))
    .filter(Boolean);
  const settingHighlights = files.settings.slice(0, 5)
    .map(file => summarizeLocalText(readTextIfExists(file), 180))
    .filter(Boolean);
  const recentReviews = files.reviews
    .filter(file => {
      const chapter = chapterNumberFromText(file) || 0;
      return !targetChapter || !chapter || chapter <= targetChapter;
    })
    .slice(-3)
    .map(file => ({
      chapter: chapterNumberFromText(file) || 0,
      relativePath: relativeProjectPath(projectRoot, file),
      summary: summarizeLocalText(readTextIfExists(file), 180)
    }));
  const specHighlights = files.specs.slice(0, 3)
    .map(file => summarizeLocalText(readTextIfExists(file), 160))
    .filter(Boolean);
  const projectHighlights = files.projects.slice(0, 3)
    .map(file => summarizeLocalText(readTextIfExists(file), 160))
    .filter(Boolean);
  const memoryChapterLimit = Number(targetChapter || projectInfo.latestChapter || 0);
  const relatedMemory = retrieveNovelProjectMemories(projectRoot, {
    chapter: memoryChapterLimit,
    query: [...outlineHighlights, ...specHighlights].join('\n')
  });
  const memoryHighlights = [];
  for (const file of [...files.memories].reverse()) {
    const chapter = chapterNumberFromText(path.basename(file));
    if (!chapter || chapter >= memoryChapterLimit) continue;
    const text = readTextIfExists(file);
    if (hasNovelMemoryChapterMismatch(text, chapter)) continue;
    const summary = summarizeLocalText(text, 160);
    if (summary) memoryHighlights.push(summary);
    if (memoryHighlights.length === 5) break;
  }
  memoryHighlights.reverse();
  return {
    summary: `兼容桥接已从项目《${projectInfo.projectName || path.basename(projectRoot)}》的本地正文、大纲、设定、立项、评审和项目记忆中整理第${String(targetChapter || projectInfo.latestChapter || 0).padStart(3, '0')}章上下文。`,
    targetChapter: Number(targetChapter || projectInfo.latestChapter || 0),
    latestChapter: Number(projectInfo.latestChapter || 0),
    latestCommitStatus: projectInfo.latestCommitStatus || '',
    mainlineReady: Boolean(projectInfo.mainlineReady),
    chapterCount: Number(projectInfo.chapterCount || 0),
    outlineCount: Number(projectInfo.outlineCount || 0),
    settingCount: Number(projectInfo.settingCount || 0),
    reviewCount: Number(projectInfo.reviewCount || 0),
    specCount: Number(projectInfo.specCount || 0),
    projectCount: Number(projectInfo.projectCount || 0),
    memoryCount: Number(projectInfo.memoryCount || 0),
    recentChapters,
    outlineHighlights,
    settingHighlights,
    recentReviews,
    specHighlights,
    projectHighlights,
    memoryHighlights,
    relatedMemories: relatedMemory.passages,
    characterState: relatedMemory.characterState || { records: [], notices: [], promptBlock: '' },
    memoryRetrievalNotices: relatedMemory.notices
  };
}

function buildLocalCompatibleReviewArtifacts(projectRoot, projectInfo = {}, targetChapter = 0) {
  const files = listLocalCompatibleProjectFiles(projectRoot);
  const chapterNumbers = chapterNumberMapFromChapterSources(files.chapters);
  const relevantReviews = files.reviews.filter(file => {
    const chapter = chapterNumberFromText(file) || 0;
    return targetChapter > 0 ? (chapter === 0 || chapter === targetChapter) : true;
  });
  const fallbackReviews = relevantReviews.length ? relevantReviews : files.reviews.slice(-3);
  const orderedChapters = files.chapters
    .map(file => ({ file, chapter: chapterNumbers.get(file) || 0 }))
    .sort((a, b) => a.chapter - b.chapter || a.file.localeCompare(b.file, 'zh-CN'));
  const chapterFile = orderedChapters.find(item => item.chapter === targetChapter)?.file
    || orderedChapters[orderedChapters.length - 1]?.file
    || '';
  const chapterExcerpt = summarizeLocalText(readTextIfExists(chapterFile), 220);
  const positives = [];
  const issues = [];
  const suggestions = [];
  const blocking = [];
  for (const file of fallbackReviews) {
    const lines = String(readTextIfExists(file) || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    for (const line of lines) {
      if (/(优点|亮点|长处)/.test(line)) positives.push(line);
      if (/(问题|不足|缺陷|风险|待改)/.test(line) && !/(暂无|没有|无明显)/.test(line)) issues.push(line);
      if (/(建议|优化|补强|修复)/.test(line)) suggestions.push(line);
      if (/(阻断|致命|硬伤|必须修改)/.test(line) && !/(暂无|没有|无明显)/.test(line)) blocking.push(line);
    }
  }
  const metrics = {
    overall_score: clamp(88 + Math.min(6, positives.length * 3) - issues.length * 8 - blocking.length * 15),
    issues_count: issues.length,
    blocking_count: blocking.length,
    dimension_scores: {
      consistency: clamp(84 - issues.length * 6 - blocking.length * 10),
      plot: clamp(86 - Math.max(0, issues.length - positives.length) * 5),
      characterization: clamp(82 - suggestions.filter(line => /(人物|动机|关系)/.test(line)).length * 5 - blocking.length * 8),
      pacing: clamp(82 - suggestions.filter(line => /(节奏|拖沓|铺垫|展开|字数)/.test(line)).length * 5)
    },
    severity_counts: {
      blocking: blocking.length,
      warning: issues.length,
      suggestion: suggestions.length
    }
  };
  const reviewFiles = fallbackReviews.map(file => relativeProjectPath(projectRoot, file));
  const report = [
    `# 第${String(targetChapter || projectInfo.latestChapter || 0).padStart(3, '0')}章兼容审查报告`,
    '',
    `项目：${projectInfo.projectName || path.basename(projectRoot)}`,
    '模式：readonly-compatible',
    reviewFiles.length ? `来源文件：${reviewFiles.join('；')}` : '来源文件：未找到本地评审文件，以下为兼容模式自动汇总。',
    chapterExcerpt ? `章节摘要：${chapterExcerpt}` : '',
    '',
    '## 结论',
    blocking.length ? '存在阻断问题，建议先修复后再推进后续章节。' : '未发现阻断项，可继续推进，但建议结合问题项继续打磨。',
    '',
    '## 优点',
    ...(positives.length ? positives : ['- 暂无明确优点记录，可补充本地评审文件。']),
    '',
    '## 问题',
    ...(issues.length ? issues : ['- 暂未记录明确问题。']),
    '',
    '## 建议',
    ...(suggestions.length ? suggestions : ['- 建议继续补充人物动机、冲突升级与章末钩子。']),
    '',
    '## 阻断项',
    ...(blocking.length ? blocking : ['- 暂无阻断项。'])
  ].filter(Boolean).join('\n');
  const reviewContract = {
    source: 'local-compatible',
    ok: blocking.length === 0,
    issues_count: issues.length,
    blocking_count: blocking.length,
    review_files: reviewFiles
  };
  return { metrics, report, reviewContract };
}

const WRITING_STUDIO_APPLICATION_ROOT = path.dirname(fileURLToPath(import.meta.url));
const WEBNOVEL_BRIDGE_SCRIPT = fileURLToPath(new URL('./webnovel-writer/scripts/webnovel.py', import.meta.url));

export function resolveWebnovelScriptPath() {
  const scriptPath = normalizeLocalPath(WEBNOVEL_BRIDGE_SCRIPT);
  assertSafeContainedPath(WRITING_STUDIO_APPLICATION_ROOT, scriptPath, 'Python bridge 脚本路径');
  if (!fs.statSync(scriptPath).isFile()) throw new Error('内置 webnovel.py 不是有效文件');
  return scriptPath;
}

const WEBNOVEL_BRIDGE_ENVIRONMENT_KEYS = new Set([
  'path',
  'systemroot',
  'windir',
  'comspec',
  'pathext',
  'temp',
  'tmp',
  'tmpdir',
  'home',
  'userprofile',
  'homedrive',
  'homepath',
  'lang',
  'lc_all',
  'lc_ctype',
  'tz'
]);

export function buildWebnovelBridgeEnvironment(source = process.env) {
  const env = {};
  const retainedKeys = new Map();
  for (const [key, value] of Object.entries(source || {})) {
    const normalizedKey = key.toLowerCase();
    if (value === undefined || !WEBNOVEL_BRIDGE_ENVIRONMENT_KEYS.has(normalizedKey)) continue;
    const retainedKey = retainedKeys.get(normalizedKey) || key;
    retainedKeys.set(normalizedKey, retainedKey);
    env[retainedKey] = String(value);
  }
  env.PYTHONUTF8 = '1';
  env.PYTHONIOENCODING = 'utf-8';
  return env;
}

function normalizeWebnovelProjectRoot(projectRoot = '') {
  const fullPath = normalizeLocalPath(projectRoot || '');
  if (!fs.existsSync(fullPath)) throw new Error(`项目路径不存在：${fullPath}`);
  const stat = fs.statSync(fullPath);
  const detected = detectWritingProjectRoot(fullPath, stat);
  return detected || (stat.isDirectory() ? fullPath : path.dirname(fullPath));
}

const MINIMUM_PYTHON_VERSION = Object.freeze({ major: 3, minor: 10 });

function parsePythonVersion(version = '') {
  const match = String(version).trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3] || 0),
    text: match[0]
  };
}

function supportsRequiredPythonVersion(version = '') {
  const parsed = parsePythonVersion(version);
  if (!parsed) return false;
  return parsed.major > MINIMUM_PYTHON_VERSION.major
    || (parsed.major === MINIMUM_PYTHON_VERSION.major && parsed.minor >= MINIMUM_PYTHON_VERSION.minor);
}

function defaultPythonProbe(command, args = [], env = buildWebnovelBridgeEnvironment(process.env)) {
  const marker = 'WRITING_STUDIO_PYTHON_VERSION=';
  const result = spawnSync(command, [
    ...args,
    '-c',
    `import sys; print("${marker}" + ".".join(map(str, sys.version_info[:3])))`
  ], {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 5000,
    windowsHide: true
  });
  if (result.error) return { ok: false, reason: result.error.message || '无法启动解释器' };
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim();
    const summary = detail.split(/\r?\n/).map(line => line.trim()).find(Boolean);
    return {
      ok: false,
      reason: summary
        ? `无法作为 Python 解释器运行：${summary.slice(0, 200)}`
        : `无法作为 Python 解释器运行（退出码 ${result.status}）`
    };
  }
  const versionMatch = String(result.stdout || '').match(/WRITING_STUDIO_PYTHON_VERSION=(\d+\.\d+(?:\.\d+)?)/);
  if (!versionMatch) return { ok: false, reason: '未返回 Python 版本信息，可能不是 Python 解释器' };
  return { ok: true, version: versionMatch[1] };
}

function probePythonCandidate(probePython, command, args, env) {
  try {
    const result = probePython(command, args, env);
    if (!result || result.ok !== true) {
      return { ok: false, reason: String(result?.reason || '无法执行解释器') };
    }
    const version = parsePythonVersion(result.version);
    if (!version) return { ok: false, reason: '未返回有效的 Python 版本信息' };
    return {
      ok: supportsRequiredPythonVersion(version.text),
      version: version.text,
      reason: `检测到 Python ${version.text}`
    };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

export function resolvePythonInvocation(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const applicationRoot = path.resolve(options.applicationRoot || WRITING_STUDIO_APPLICATION_ROOT);
  const probeEnv = buildWebnovelBridgeEnvironment(env);
  const probePython = options.probePython || defaultPythonProbe;
  const explicit = String(env.WRITING_STUDIO_PYTHON || '').trim();
  if (explicit) {
    const result = probePythonCandidate(probePython, explicit, [], probeEnv);
    if (!result.ok) {
      throw new Error(`WRITING_STUDIO_PYTHON 配置无效（${explicit}）：${result.reason}。请将其设置为 Python 3.10+ 解释器路径`);
    }
    return { command: explicit, args: [] };
  }
  const projectPython = platform === 'win32'
    ? path.join(applicationRoot, '.venv', 'Scripts', 'python.exe')
    : path.join(applicationRoot, '.venv', 'bin', 'python');
  const candidates = platform === 'win32'
    ? [
        { command: projectPython, args: [] },
        { command: 'py', args: ['-3'] },
        { command: 'python', args: [] }
      ]
    : [
        { command: projectPython, args: [] },
        { command: 'python3', args: [] },
        { command: 'python', args: [] }
      ];
  for (const candidate of candidates) {
    const result = probePythonCandidate(probePython, candidate.command, candidate.args, probeEnv);
    if (result.ok) return candidate;
  }
  throw new Error('未找到可用的 Python 3.10+ 解释器，请安装 Python 3.10+ 或设置 WRITING_STUDIO_PYTHON');
}

export function runCommand(command, args = [], { cwd = undefined, env = process.env, timeoutMs = 120000, maxOutputBytes = 5 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback(value);
    };
    const capture = (target, chunk) => {
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) {
        child.kill();
        finish(reject, new Error(`外部命令输出过大，超过 ${maxOutputBytes} 字节限制`));
        return target;
      }
      return target + chunk.toString();
    };
    child.stdout.on('data', chunk => { stdout = capture(stdout, chunk); });
    child.stderr.on('data', chunk => { stderr = capture(stderr, chunk); });
    child.on('error', error => finish(reject, error));
    child.on('close', code => finish(resolve, { code: code ?? 1, stdout: stdout.trim(), stderr: stderr.trim() }));
    const timer = setTimeout(() => {
      child.kill();
      finish(reject, new Error(`外部命令执行超时（${timeoutMs}ms）`));
    }, timeoutMs);
  });
}

function runPythonScript(scriptPath, args = [], { cwd = path.dirname(scriptPath) } = {}) {
  const python = resolvePythonInvocation();
  return runCommand(python.command, [...python.args, scriptPath, ...args], {
    cwd,
    env: buildWebnovelBridgeEnvironment(process.env)
  });
}

function parseJsonOutput(stdout = '', stderr = '') {
  const text = String(stdout || stderr || '').trim();
  if (!text) return {};
  return JSON.parse(text);
}

function normalizePreflightResult(result = {}, projectRoot = '', scriptPath = '') {
  return {
    ok: Boolean(result.ok),
    projectRoot: result.project_root || projectRoot,
    scriptsDir: result.scripts_dir || path.dirname(scriptPath),
    skillRoot: result.skill_root || '',
    checks: Array.isArray(result.checks) ? result.checks : [],
    projectRootError: result.project_root_error || '',
    storyRuntime: result.story_runtime ? {
      chapter: Number(result.story_runtime.chapter || 0),
      mainlineReady: Boolean(result.story_runtime.mainline_ready),
      fallbackSources: Array.isArray(result.story_runtime.fallback_sources) ? result.story_runtime.fallback_sources : [],
      latestCommitStatus: result.story_runtime.latest_commit_status || '',
      primaryWriteSource: result.story_runtime.primary_write_source || ''
    } : null
  };
}

function assertWebnovelBridgeResultOwner(result = {}, projectRoot = '') {
  const returnedProjectRoot = String(result?.project_root || result?.data?.project_root || '').trim();
  if (!returnedProjectRoot
    || canonicalProjectPathIdentity(returnedProjectRoot) !== canonicalProjectPathIdentity(projectRoot)) {
    throw new Error('Python bridge 返回的项目身份与当前项目不一致，已拒绝该结果');
  }
}

function assertWebnovelProjectGeneration(projectRoot = '', options = {}) {
  const projectId = String(options?.projectId || '').trim();
  if (!projectId) {
    const ownerFile = path.join(projectRoot, NOVEL_PROJECT_OWNER_DIRECTORY, NOVEL_PROJECT_OWNER_FILE);
    return fs.existsSync(ownerFile) ? assertNovelProjectContentOwner(projectRoot) : null;
  }
  return assertNovelProjectContentOwner(projectRoot, {
    projectId,
    projectIdentity: String(options?.projectIdentity || '').trim()
  });
}

function hasWebnovelPythonRuntime(projectRoot = '') {
  return fs.existsSync(path.join(projectRoot, '.webnovel', 'state.json'));
}

function assertSafeWebnovelBridgeData(projectRoot = '') {
  const relativePaths = [
    '.env',
    '.webnovel',
    '.story-system',
    '.writing-studio',
    ...NOVEL_CHAPTER_DIRECTORY_NAMES,
    '大纲',
    '设定',
    '设定集',
    '故事设定',
    '立项',
    '规格',
    '评审'
  ];
  for (const relativePath of relativePaths) {
    assertSafeContainedTree(projectRoot, path.join(projectRoot, relativePath), 'Python bridge 项目数据路径');
  }
}

function webnovelContextFallback(projectRoot = '', chapter = 0, error = '', extra = {}) {
  const projectInfo = detectProjectInfo(projectRoot) || {};
  return {
    ok: false,
    fallback: true,
    projectRoot,
    chapter: Number(chapter || projectInfo.latestChapter || 0),
    error: String(error || '').trim(),
    projectInfo,
    source: 'fallback',
    context: {
      summary: projectInfo.projectName
        ? `项目《${projectInfo.projectName}》只读桥接降级：上下文抽取不可用，当前仅返回项目识别信息与章节定位。`
        : '只读桥接降级：上下文抽取不可用，当前仅返回项目识别信息。',
      latestChapter: Number(projectInfo.latestChapter || 0),
      latestCommitStatus: projectInfo.latestCommitStatus || '',
      mainlineReady: Boolean(projectInfo.mainlineReady),
      chapterCount: Number(projectInfo.chapterCount || 0),
      outlineCount: Number(projectInfo.outlineCount || 0),
      settingCount: Number(projectInfo.settingCount || 0),
      commitCount: Number(projectInfo.commitCount || 0),
      reviewCount: Number(projectInfo.reviewCount || 0),
      eventCount: Number(projectInfo.eventCount || 0)
    },
    ...extra
  };
}

function webnovelPreflightFallback(projectRoot = '', error = '', extra = {}) {
  const projectInfo = detectProjectInfo(projectRoot) || {};
  return {
    ok: true,
    projectRoot,
    scriptsDir: '',
    skillRoot: '',
    checks: [],
    projectRootError: String(error || '').trim(),
    storyRuntime: {
      chapter: Number(projectInfo.latestChapter || 0),
      mainlineReady: Boolean(projectInfo.mainlineReady),
      fallbackSources: [projectInfo.compatibilityMode || 'readonly-compatible'].filter(Boolean),
      latestCommitStatus: projectInfo.latestCommitStatus || '',
      primaryWriteSource: projectInfo.sourceLayout || 'local-novel-project'
    },
    projectInfo,
    compatibilityMode: projectInfo.compatibilityMode || 'readonly-compatible',
    ...extra
  };
}

export async function runWebnovelPreflight(projectRoot, options = {}) {
  const normalizedProjectRoot = normalizeWebnovelProjectRoot(projectRoot);
  assertWebnovelProjectGeneration(normalizedProjectRoot, options);
  const projectInfo = detectProjectInfo(normalizedProjectRoot) || {};
  if (!hasWebnovelPythonRuntime(normalizedProjectRoot)) {
    return webnovelPreflightFallback(normalizedProjectRoot, '兼容模式：当前项目不是标准 webnovel-writer 目录，已切换到只读桥接。', { projectInfo });
  }
  assertSafeWebnovelBridgeData(normalizedProjectRoot);
  const scriptPath = resolveWebnovelScriptPath(normalizedProjectRoot, options);
  const run = await runPythonScript(scriptPath, ['--project-root', normalizedProjectRoot, 'preflight', '--format', 'json']);
  assertWebnovelProjectGeneration(normalizedProjectRoot, options);
  if (run.code !== 0) return webnovelPreflightFallback(normalizedProjectRoot, run.stderr || run.stdout || 'webnovel preflight 执行失败', { projectInfo, scriptPath });
  const parsed = parseJsonOutput(run.stdout, run.stderr);
  if (!parsed.project_root || canonicalProjectPathIdentity(parsed.project_root) !== canonicalProjectPathIdentity(normalizedProjectRoot)) {
    return webnovelPreflightFallback(normalizedProjectRoot, 'webnovel preflight 返回的项目根与当前项目不一致，已拒绝该结果。', {
      ok: false,
      projectInfo,
      scriptPath
    });
  }
  return { ...normalizePreflightResult(parsed, normalizedProjectRoot, scriptPath), projectInfo };
}

export async function runWebnovelContext(projectRoot, chapter = 0, options = {}) {
  const normalizedProjectRoot = normalizeWebnovelProjectRoot(projectRoot);
  assertWebnovelProjectGeneration(normalizedProjectRoot, options);
  const projectInfo = detectProjectInfo(normalizedProjectRoot) || {};
  const targetChapter = Number.parseInt(chapter || projectInfo.latestChapter || '0', 10) || Number(projectInfo.latestChapter || 0) || 1;
  if (!hasWebnovelPythonRuntime(normalizedProjectRoot)) {
    return {
      ok: true,
      fallback: false,
      projectRoot: normalizedProjectRoot,
      chapter: targetChapter,
      projectInfo,
      source: 'local-compatible',
      compatibilityMode: projectInfo.compatibilityMode || 'readonly-compatible',
      context: buildLocalCompatibleContextPayload(normalizedProjectRoot, projectInfo, targetChapter)
    };
  }
  assertSafeWebnovelBridgeData(normalizedProjectRoot);
  let scriptPath = '';
  try {
    scriptPath = resolveWebnovelScriptPath(normalizedProjectRoot, options);
    const run = await runPythonScript(scriptPath, ['--project-root', normalizedProjectRoot, 'extract-context', '--chapter', String(targetChapter), '--format', 'json']);
    assertWebnovelProjectGeneration(normalizedProjectRoot, options);
    if (run.code !== 0) return webnovelContextFallback(normalizedProjectRoot, targetChapter, run.stderr || run.stdout, { scriptPath });
    const parsed = parseJsonOutput(run.stdout, run.stderr);
    assertWebnovelBridgeResultOwner(parsed, normalizedProjectRoot);
    return {
      ok: true,
      fallback: false,
      projectRoot: normalizedProjectRoot,
      chapter: targetChapter,
      projectInfo,
      source: 'extract-context',
      scriptPath,
      context: parsed
    };
  } catch (error) {
    assertWebnovelProjectGeneration(normalizedProjectRoot, options);
    return webnovelContextFallback(normalizedProjectRoot, targetChapter, error.message || String(error), { scriptPath });
  }
}

function safeJsonParse(text = '') {
  const clean = String(text || '').trim();
  if (!clean) return {};
  try {
    return JSON.parse(clean);
  } catch {
    return { raw: clean };
  }
}

function formatWebnovelBridgeError(message = '', fallback = '') {
  const text = String(message || fallback || '').trim();
  return text || fallback || 'bridge execution failed';
}

function detectKnowledgeQueryType(query = '') {
  const text = String(query || '').trim();
  if (!text) return { type: 'entity-state', entity: '', chapter: 0 };
  const chapter = Number.parseInt(text.match(/第\s*(\d{1,4})\s*章/)?.[1] || text.match(/chapter\s*(\d{1,4})/i)?.[1] || '', 10) || 0;
  const relationshipHint = /(关系|敌对|同盟|师徒|亲属|阵营|关联|relationship)/i.test(text);
  const entity = text
    .replace(/第\s*\d{1,4}\s*章/g, ' ')
    .replace(/chapter\s*\d{1,4}/ig, ' ')
    .replace(/(查询|查看|检索|告诉我|关于|在|时|的|状态|关系|有哪些|是什么|如何)/g, ' ')
    .replace(/[：:，,。；;？?！!]/g, ' ')
    .split(/\s+/)
    .find(Boolean) || '';
  return { type: relationshipHint ? 'relationships' : 'entity-state', entity, chapter };
}

export async function runWebnovelQuery(projectRoot, query = '', options = {}) {
  const normalizedProjectRoot = normalizeWebnovelProjectRoot(projectRoot);
  assertWebnovelProjectGeneration(normalizedProjectRoot, options);
  const projectInfo = detectProjectInfo(normalizedProjectRoot) || {};
  const parsed = detectKnowledgeQueryType(query);
  const targetChapter = Number.parseInt(options.chapter || parsed.chapter || projectInfo.latestChapter || '0', 10) || Number(projectInfo.latestChapter || 0) || 1;
  const entity = String(options.entity || parsed.entity || '').trim();
  const queryType = options.type === 'relationships' ? 'relationships' : (parsed.type === 'relationships' ? 'relationships' : 'entity-state');
  if (!entity) {
    return {
      ok: false,
      fallback: true,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      query,
      queryType,
      entity,
      error: '未能从查询中识别实体名，请输入如“主角 第12章 状态”或“陆照夜 第12章 关系”',
      result: null,
    };
  }
  if (!hasWebnovelPythonRuntime(normalizedProjectRoot)) {
    const resolvedProtagonist = entity === '主角'
      ? resolveCompatibleProtagonistName(normalizedProjectRoot, null, { targetChapter })
      : '';
    const effectiveEntity = resolvedProtagonist || entity;
    const entries = buildLocalCompatibleEntries(normalizedProjectRoot);
    const matches = collectCompatibleEntityMatchesFromEntries(entries, effectiveEntity, targetChapter);
    if (!matches.length) {
      return {
        ok: false,
        fallback: true,
        projectRoot: normalizedProjectRoot,
        projectInfo,
        chapter: targetChapter,
        query,
        queryType,
        entity: effectiveEntity,
        error: `兼容模式：未在本地正文、大纲、设定、立项、规格、评审或项目记忆中检索到“${effectiveEntity}”的相关记录。`,
        result: null,
      };
    }
    if (queryType === 'relationships') {
      const knownEntities = collectCompatibleKnownEntities(normalizedProjectRoot, null, { targetChapter })
        .filter(name => name !== effectiveEntity);
      const relationships = knownEntities
        .map(name => {
          const pairEvidence = collectCompatiblePairEvidenceFromEntries(entries, effectiveEntity, name, targetChapter);
          if (!pairEvidence.length) return null;
          if (!hasDirectPairInteraction(pairEvidence, effectiveEntity, name)) return null;
          const score = scoreRelationshipEvidence(pairEvidence, effectiveEntity, name);
          const hasStrongChapterEvidence = pairEvidence.some(item => item.source === 'chapter' && relationshipSignalScoreForPair(item, effectiveEntity, name) >= 3);
          const hasStructuredEvidence = pairEvidence.some(item => ['setting', 'spec', 'project', 'memory'].includes(item.source) && extractDirectPairClauses(item.snippet, effectiveEntity, name, item.source).direct.length > 0);
          if (score < 8 || (!hasStrongChapterEvidence && !hasStructuredEvidence)) return null;
          return {
            target: name,
            relation: inferRelationshipLabelFromEvidence(pairEvidence, effectiveEntity, name),
            evidence: pairEvidence[0]?.snippet || '',
            sources: pairEvidence.slice(0, 3),
            _score: score
          };
        })
        .filter(Boolean)
        .sort((a, b) => b._score - a._score || a.target.localeCompare(b.target, 'zh-CN'))
        .slice(0, 8)
        .map(({ _score, ...item }) => item);
      if (!relationships.length) {
        const fallbackCandidates = [...new Set(matches
          .flatMap(match => extractRelationshipCandidates(match.snippet, effectiveEntity))
          .filter(name => name && name !== effectiveEntity))].slice(0, 8);
        for (const name of fallbackCandidates) {
          relationships.push({
            target: name,
            relation: inferRelationshipLabel(matches.find(match => match.snippet.includes(name))?.snippet || ''),
            evidence: matches.find(match => match.snippet.includes(name))?.snippet || matches[0]?.snippet || '',
            sources: matches.filter(match => match.snippet.includes(name)).slice(0, 3)
          });
        }
      }
      return {
        ok: true,
        fallback: false,
        projectRoot: normalizedProjectRoot,
        projectInfo,
        chapter: targetChapter,
        query,
        queryType,
        entity: effectiveEntity,
        source: 'local-compatible',
        compatibilityMode: projectInfo.compatibilityMode || 'readonly-compatible',
        result: {
          status: 'compatible-local',
          data: {
            entity_id: effectiveEntity,
            at_chapter: targetChapter,
            relationships,
            evidence: matches.slice(0, 6)
          }
        },
      };
    }
    return {
      ok: true,
      fallback: false,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      query,
      queryType,
      entity: effectiveEntity,
      source: 'local-compatible',
      compatibilityMode: projectInfo.compatibilityMode || 'readonly-compatible',
      result: {
        status: 'compatible-local',
        data: {
          entity_id: effectiveEntity,
          at_chapter: targetChapter,
          state_at_chapter: {
            snippets: matches.slice(0, 6),
            summary: `已从本地兼容项目中提取 ${matches.length} 条与“${effectiveEntity}”相关的只读证据。`
          }
        }
      },
    };
  }
  assertSafeWebnovelBridgeData(normalizedProjectRoot);
  let scriptPath = '';
  try {
    scriptPath = resolveWebnovelScriptPath(normalizedProjectRoot, options);
    const subcommand = queryType === 'relationships' ? 'query-relationships' : 'query-entity-state';
    const run = await runPythonScript(scriptPath, [
      '--project-root', normalizedProjectRoot,
      'knowledge',
      subcommand,
      '--entity', entity,
      '--at-chapter', String(targetChapter)
    ]);
    assertWebnovelProjectGeneration(normalizedProjectRoot, options);
    if (run.code !== 0) {
      return {
        ok: false,
        fallback: true,
        projectRoot: normalizedProjectRoot,
        projectInfo,
        chapter: targetChapter,
        query,
        queryType,
        entity,
        scriptPath,
        error: formatWebnovelBridgeError(run.stderr, run.stdout),
        result: null,
      };
    }
    const parsedOutput = safeJsonParse(run.stdout || run.stderr);
    assertWebnovelBridgeResultOwner(parsedOutput, normalizedProjectRoot);
    return {
      ok: true,
      fallback: false,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      query,
      queryType,
      entity,
      scriptPath,
      result: parsedOutput,
    };
  } catch (error) {
    assertWebnovelProjectGeneration(normalizedProjectRoot, options);
    return {
      ok: false,
      fallback: true,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      query,
      queryType,
      entity,
      scriptPath,
      error: formatWebnovelBridgeError(error.message || String(error)),
      result: null,
    };
  }
}

export async function runWebnovelReview(projectRoot, chapter = 0, options = {}) {
  const normalizedProjectRoot = normalizeWebnovelProjectRoot(projectRoot);
  assertWebnovelProjectGeneration(normalizedProjectRoot, options);
  const projectInfo = detectProjectInfo(normalizedProjectRoot) || {};
  const targetChapter = Number.parseInt(chapter || projectInfo.latestChapter || '0', 10) || Number(projectInfo.latestChapter || 0) || 1;
  if (!hasWebnovelPythonRuntime(normalizedProjectRoot)) {
    const synthesized = buildLocalCompatibleReviewArtifacts(normalizedProjectRoot, projectInfo, targetChapter);
    return {
      ok: true,
      fallback: false,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      reviewPath: '',
      reportPath: '',
      metricsPath: '',
      source: 'local-compatible',
      compatibilityMode: projectInfo.compatibilityMode || 'readonly-compatible',
      result: synthesized,
    };
  }
  assertSafeWebnovelBridgeData(normalizedProjectRoot);
  const reviewPath = path.join(normalizedProjectRoot, '.story-system', 'reviews', `chapter_${String(targetChapter).padStart(3, '0')}.review.json`);
  const reportPath = path.join(normalizedProjectRoot, '审查报告', `第${String(targetChapter).padStart(3, '0')}章审查报告.md`);
  const metricsPath = path.join(normalizedProjectRoot, '.webnovel', 'tmp', `bridge-review-metrics-ch${String(targetChapter).padStart(3, '0')}.json`);
  assertSafeContainedPath(normalizedProjectRoot, reviewPath, '审查输入路径');
  assertSafeContainedPath(normalizedProjectRoot, reportPath, '审查报告路径');
  assertSafeContainedPath(normalizedProjectRoot, metricsPath, '审查指标路径');
  let scriptPath = '';
  if (!fs.existsSync(reviewPath)) {
    return {
      ok: false,
      fallback: true,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      reviewPath,
      reportPath,
      metricsPath,
      error: `缺少 review contract：${reviewPath}`,
      result: null,
    };
  }
  let stagingRoot = '';
  try {
    assertSafeContainedPath(normalizedProjectRoot, reviewPath, '审查输入路径');
    assertSafeContainedPath(normalizedProjectRoot, reportPath, '审查报告路径');
    assertSafeContainedPath(normalizedProjectRoot, metricsPath, '审查指标路径');
    stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'writing-studio-review-'));
    const stagedReviewPath = path.join(stagingRoot, '.story-system', 'reviews', path.basename(reviewPath));
    const stagedMetricsPath = path.join(stagingRoot, '.webnovel', 'tmp', path.basename(metricsPath));
    const stagedReportPath = path.join(stagingRoot, '审查报告', path.basename(reportPath));
    const statePath = path.join(normalizedProjectRoot, '.webnovel', 'state.json');
    const stagedStatePath = path.join(stagingRoot, '.webnovel', 'state.json');
    const antiPatternsPath = path.join(normalizedProjectRoot, '.story-system', 'anti_patterns.json');
    const stagedAntiPatternsPath = path.join(stagingRoot, '.story-system', 'anti_patterns.json');
    fs.mkdirSync(path.dirname(stagedReviewPath), { recursive: true });
    fs.copyFileSync(reviewPath, stagedReviewPath);
    assertSafeContainedPath(normalizedProjectRoot, statePath, '审查运行时状态路径');
    fs.mkdirSync(path.dirname(stagedStatePath), { recursive: true });
    fs.copyFileSync(statePath, stagedStatePath);
    if (fs.existsSync(antiPatternsPath)) {
      assertSafeContainedPath(normalizedProjectRoot, antiPatternsPath, '审查反模式输入路径');
      fs.copyFileSync(antiPatternsPath, stagedAntiPatternsPath);
    }
    scriptPath = resolveWebnovelScriptPath(normalizedProjectRoot, options);
    const run = await runPythonScript(scriptPath, [
      '--project-root', stagingRoot,
      'review-pipeline',
      '--chapter', String(targetChapter),
      '--review-results', stagedReviewPath,
      '--metrics-out', stagedMetricsPath,
      '--report-file', stagedReportPath
    ]);
    assertWebnovelProjectGeneration(normalizedProjectRoot, options);
    if (run.code !== 0) {
      return {
        ok: false,
        fallback: true,
        projectRoot: normalizedProjectRoot,
        projectInfo,
        chapter: targetChapter,
        reviewPath,
        reportPath,
        metricsPath,
        scriptPath,
        error: formatWebnovelBridgeError(run.stderr, run.stdout),
        result: null,
      };
    }
    const stagedMetrics = safeJsonParse(fs.existsSync(stagedMetricsPath)
      ? fs.readFileSync(stagedMetricsPath, 'utf8')
      : '{}');
    if (stagedMetrics && typeof stagedMetrics === 'object' && !Array.isArray(stagedMetrics)
      && Object.hasOwn(stagedMetrics, 'report_file')) {
      stagedMetrics.report_file = reportPath;
      fs.writeFileSync(stagedMetricsPath, JSON.stringify(stagedMetrics, null, 2), 'utf8');
    }
    const stagedWrites = [
      [stagedReviewPath, reviewPath, '审查结果发布路径'],
      [stagedMetricsPath, metricsPath, '审查指标发布路径'],
      [stagedReportPath, reportPath, '审查报告发布路径'],
      ...(fs.existsSync(stagedAntiPatternsPath)
        ? [[stagedAntiPatternsPath, antiPatternsPath, '审查反模式发布路径']]
        : [])
    ];
    for (const [sourcePath, destinationPath, label] of stagedWrites) {
      if (!fs.existsSync(sourcePath)) continue;
      assertSafeContainedPath(stagingRoot, sourcePath, '审查临时产物路径');
      assertWebnovelProjectGeneration(normalizedProjectRoot, options);
      assertSafeContainedPath(normalizedProjectRoot, destinationPath, label);
      fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
      assertSafeContainedPath(normalizedProjectRoot, destinationPath, label);
      fs.copyFileSync(sourcePath, destinationPath);
    }
    const metrics = stagedMetrics;
    const report = fs.existsSync(stagedReportPath) ? fs.readFileSync(stagedReportPath, 'utf8') : '';
    const reviewContract = safeJsonParse(fs.readFileSync(stagedReviewPath, 'utf8'));
    return {
      ok: true,
      fallback: false,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      reviewPath,
      reportPath,
      metricsPath,
      scriptPath,
      result: {
        metrics,
        report,
        reviewContract,
      },
    };
  } catch (error) {
    assertWebnovelProjectGeneration(normalizedProjectRoot, options);
    return {
      ok: false,
      fallback: true,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      reviewPath,
      reportPath,
      metricsPath,
      scriptPath,
      error: formatWebnovelBridgeError(error.message || String(error)),
      result: null,
    };
  } finally {
    if (stagingRoot) {
      assertSafeContainedPath(os.tmpdir(), stagingRoot, '审查临时目录');
      fs.rmSync(stagingRoot, { recursive: true, force: true });
    }
  }
}

export async function buildWebnovelObsidianRelationshipPage(projectRoot, options = {}) {
  const normalizedProjectRoot = normalizeWebnovelProjectRoot(projectRoot);
  const owner = assertWebnovelProjectGeneration(normalizedProjectRoot, options);
  const scopedOptions = owner ? {
    ...options,
    projectId: owner.projectId,
    projectIdentity: owner.projectIdentity
  } : options;
  const pageData = await buildRelationshipPageData(normalizedProjectRoot, scopedOptions);
  assertWebnovelProjectGeneration(normalizedProjectRoot, scopedOptions);
  if (!pageData.ok) return pageData;
  if (scopedOptions.exportToVault === true) {
    const written = writeObsidianProjectNote(scopedOptions.vaultPath || '', pageData.projectNamespace, pageData.noteRelativePath, pageData.markdown);
    const exportedCharacters = (pageData.characterPages || []).map(page => ({
      ...page,
      ...writeObsidianProjectNote(scopedOptions.vaultPath || '', pageData.projectNamespace, page.noteRelativePath, page.markdown)
    }));
    const exportedOverview = pageData.overviewPage ? {
      ...pageData.overviewPage,
      ...writeObsidianProjectNote(scopedOptions.vaultPath || '', pageData.projectNamespace, pageData.overviewPage.noteRelativePath, pageData.overviewPage.markdown)
    } : null;
    return {
      ...pageData,
      exportToVault: true,
      vaultPath: written.vaultPath,
      notePath: written.notePath,
      noteRelativePath: written.relativeNotePath,
      noteUrl: written.noteUrl || '',
      characterPages: exportedCharacters,
      overviewPage: exportedOverview,
      exportedNotes: [written.notePath, ...exportedCharacters.map(item => item.notePath), ...(exportedOverview?.notePath ? [exportedOverview.notePath] : [])]
    };
  }
  return {
    ...pageData,
    exportToVault: false,
    vaultPath: scopedOptions.vaultPath ? resolveObsidianVaultPath(scopedOptions.vaultPath) : '',
    notePath: '',
    noteUrl: '',
    overviewPage: pageData.overviewPage ? { ...pageData.overviewPage, notePath: '', noteUrl: '' } : null
  };
}

export async function buildWebnovelObsidianRelationshipOverview(projectRoot, options = {}) {
  const normalizedProjectRoot = normalizeWebnovelProjectRoot(projectRoot);
  const owner = assertWebnovelProjectGeneration(normalizedProjectRoot, options);
  const scopedOptions = owner ? {
    ...options,
    projectId: owner.projectId,
    projectIdentity: owner.projectIdentity
  } : options;
  const projectInfo = detectProjectInfo(normalizedProjectRoot) || {};
  const targetChapter = Number.parseInt(scopedOptions.chapter || projectInfo.latestChapter || '0', 10) || Number(projectInfo.latestChapter || 0) || 1;
  const graph = await buildObsidianRelationshipGraph(normalizedProjectRoot, {
    chapter: targetChapter,
    entity: detectQueryEntity(scopedOptions.entity || '', scopedOptions.entity || ''),
    seedEntities: scopedOptions.seedEntities || [],
    projectId: scopedOptions.projectId || ''
  });
  assertWebnovelProjectGeneration(normalizedProjectRoot, scopedOptions);
  if (!graph.entities.length) {
    return {
      ok: false,
      fallback: true,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      error: '未能生成全书人物关系总览：没有识别到可用的人物网络。'
    };
  }
  const overviewNoteRelativePath = resolveObsidianProjectNoteRelativePath(
    graph.projectNamespace,
    scopedOptions.vaultPath || '',
    resolveObsidianOverviewNotePath(graph.projectNamespace, scopedOptions.notePath || '')
  );
  const overviewPage = createOverviewPageDataFromGraph(graph, { notePath: overviewNoteRelativePath });
  const characterPages = graph.entities.map(entity => createCharacterPageDataFromGraph(graph, entity, { overviewNotePath: overviewPage.noteRelativePath })).filter(Boolean);
  if (scopedOptions.exportToVault === true) {
    const writtenOverview = writeObsidianProjectNote(scopedOptions.vaultPath || '', graph.projectNamespace, overviewPage.noteRelativePath, overviewPage.markdown);
    const writtenCharacters = characterPages.map(page => ({
      ...page,
      ...writeObsidianProjectNote(scopedOptions.vaultPath || '', graph.projectNamespace, page.noteRelativePath, page.markdown)
    }));
    return {
      ok: true,
      fallback: false,
      projectRoot: normalizedProjectRoot,
      projectInfo,
      chapter: targetChapter,
      source: projectInfo.compatibilityMode ? 'local-compatible' : 'webnovel-writer',
      compatibilityMode: projectInfo.compatibilityMode || '',
      exportToVault: true,
      vaultPath: writtenOverview.vaultPath,
      notePath: writtenOverview.notePath,
      noteRelativePath: writtenOverview.relativeNotePath,
      noteUrl: writtenOverview.noteUrl || '',
      overviewPage: { ...overviewPage, ...writtenOverview },
      characterPages: writtenCharacters,
      relationshipCount: overviewPage.relationshipCount,
      characterCount: overviewPage.characterCount,
      markdown: overviewPage.markdown,
      exportedNotes: [writtenOverview.notePath, ...writtenCharacters.map(item => item.notePath)]
    };
  }
  return {
    ok: true,
    fallback: false,
    projectRoot: normalizedProjectRoot,
    projectInfo,
    chapter: targetChapter,
    source: projectInfo.compatibilityMode ? 'local-compatible' : 'webnovel-writer',
    compatibilityMode: projectInfo.compatibilityMode || '',
    exportToVault: false,
    vaultPath: scopedOptions.vaultPath ? resolveObsidianVaultPath(scopedOptions.vaultPath) : '',
    notePath: '',
    noteRelativePath: overviewPage.noteRelativePath,
    noteUrl: '',
    overviewPage: { ...overviewPage, notePath: '', noteUrl: '' },
    characterPages,
    relationshipCount: overviewPage.relationshipCount,
    characterCount: overviewPage.characterCount,
    markdown: overviewPage.markdown
  };
}

export async function buildWebnovelRelationshipGraphData(projectRoot, options = {}) {
  const normalizedProjectRoot = normalizeWebnovelProjectRoot(projectRoot);
  const owner = assertWebnovelProjectGeneration(normalizedProjectRoot, options);
  const scopedOptions = owner ? {
    ...options,
    projectId: owner.projectId,
    projectIdentity: owner.projectIdentity
  } : options;
  const projectInfo = detectProjectInfo(normalizedProjectRoot) || {};
  const latestChapter = Number(projectInfo.latestChapter || 0) || 1;
  const requestedChapter = Number.parseInt(scopedOptions.chapter || '0', 10) || 0;
  const targetChapter = requestedChapter > 0 ? requestedChapter : latestChapter;
  const graph = await buildObsidianRelationshipGraph(normalizedProjectRoot, {
    chapter: targetChapter,
    entity: detectQueryEntity(scopedOptions.entity || '', scopedOptions.entity || ''),
    seedEntities: scopedOptions.seedEntities || [],
    projectId: scopedOptions.projectId || ''
  });
  assertWebnovelProjectGeneration(normalizedProjectRoot, scopedOptions);
  const protagonist = resolveCompatibleProtagonistName(normalizedProjectRoot, null, { targetChapter });
  const consolidated = new Map();
  for (const edge of graph.edges) {
    const pairKey = [edge.entity, edge.target].sort((a, b) => a.localeCompare(b, 'zh-CN')).join('<=>');
    const relation = String(edge.relation || '关联').trim() || '关联';
    const key = `${pairKey}::${relation}`;
    if (!consolidated.has(key)) {
      consolidated.set(key, {
        id: `${edge.entity}__${edge.target}__${relation}`,
        source: edge.entity,
        target: edge.target,
        relation,
        bidirectional: false,
        chapters: [...(edge.chapterRefs || [])],
        weight: Math.max(1, (edge.sources || []).length),
        evidence: String(edge.evidence || '').trim(),
        sources: (edge.sources || []).slice(0, 6)
      });
      continue;
    }
    const existing = consolidated.get(key);
    if (existing.source === edge.target && existing.target === edge.entity) {
      existing.bidirectional = true;
    }
    existing.chapters = [...new Set([...existing.chapters, ...(edge.chapterRefs || [])])].sort((a, b) => a - b);
    existing.weight = Math.max(existing.weight, (edge.sources || []).length);
    const seenSnippets = new Set(existing.sources.map(item => `${item.relativePath}:${item.snippet}`));
    for (const src of edge.sources || []) {
      const sig = `${src.relativePath}:${src.snippet}`;
      if (!seenSnippets.has(sig) && existing.sources.length < 8) {
        seenSnippets.add(sig);
        existing.sources.push(src);
      }
    }
  }
  const edges = [...consolidated.values()].sort((a, b) => b.weight - a.weight || a.source.localeCompare(b.source, 'zh-CN'));
  const nodes = graph.entities.map(entity => {
    const meta = graph.entityMeta?.[entity] || {};
    const outgoingCount = graph.edges.filter(edge => edge.entity === entity).length;
    const incomingCount = graph.edges.filter(edge => edge.target === entity).length;
    const degree = edges.filter(edge => edge.source === entity || edge.target === entity).length;
    return {
      id: entity,
      label: entity,
      isProtagonist: Boolean(protagonist && entity === protagonist),
      firstAppearanceChapter: meta.firstAppearanceChapter || 0,
      mentionChapters: meta.mentionChapters || [],
      matchCount: meta.matchCount || 0,
      outgoingCount,
      incomingCount,
      degree,
      summary: meta.summary || '',
      evidence: (meta.evidence || []).slice(0, 5)
    };
  }).sort((a, b) => Number(b.isProtagonist) - Number(a.isProtagonist) || b.degree - a.degree || b.matchCount - a.matchCount || a.label.localeCompare(b.label, 'zh-CN'));
  const relationTypes = [...new Set(edges.map(edge => edge.relation).filter(Boolean))];
  return {
    ok: nodes.length > 0,
    fallback: nodes.length === 0,
    error: nodes.length ? '' : '当前项目中暂未识别到可视化的人物关系网络，请先补充设定、章纲或正文。',
    projectRoot: normalizedProjectRoot,
    projectName: graph.projectName,
    projectInfo,
    chapter: targetChapter,
    latestChapter,
    protagonist,
    source: projectInfo.compatibilityMode ? 'local-compatible' : 'webnovel-writer',
    relationTypes,
    nodes,
    edges
  };
}

export function buildPrompt(input = {}) {
  const taskLabel = {
    create: '从零创作', polish: '润色改写', review: '评审诊断', score: '评分', expand: '扩写续写', outline: '大纲策划'
  }[input.taskType] || input.taskType || '创作';
  const novelActionLabel = {
    startNovel: '开始创作长篇小说/第一章',
    writeCurrentChapter: '写当前章节',
    nextChapter: '开始下一章',
    polishChapter: '本章润色',
    expandChapter: '本章字数扩充',
    scoreReview: '自动打分评价',
    serialChapters: '连续章节撰写'
  }[input.novelAction];
  const serialCount = Math.max(1, Math.min(50, Number.parseInt(input.serialChapterCount || '1', 10) || 1));
  const chapterNumber = input.chapterNumber || '未指定';
  const serialContext = input.novelAction === 'serialChapters' ? `
连续撰写章节数：${serialCount}
连续章节协议：
- 从第${chapterNumber}章开始，连续规划并撰写 ${serialCount} 章。
- 每章独立标题，正文完整，不要只给梗概。
- 每章结尾保留可承接下一章的钩子，同时避免机械重复。
- 如果系统按单章循环调用，请只输出当前章节；如果一次性调用，请按“第X章 标题”分章输出。` : '';
  const novelContext = novelActionLabel ? `
长篇小说快捷操作：${novelActionLabel}
当前章节：${chapterNumber}
章节目标：${input.chapterGoal || '未指定'}${serialContext}
长篇连续性要求：
- 严格承接“参考/待处理文本”里的前文、设定、人物关系和伏笔，不要随意重置世界观。
- 输出本次操作需要的完整内容；如果是下一章/连续章节，给出章节标题和正文；如果是润色/扩充，保留原剧情功能但增强画面、冲突和情绪。
- 只输出正文/正文结果，不要在正文后附加评分、点评、建议或解释。` : '';
  const skills = [...new Set((input.selectedSkills || []).filter(Boolean))].join(', ') || '根据任务自动选择最合适的写作技能';
  const skillInstructions = String(input.skillInstructions || '').trim();
  const skillBlock = skillInstructions
    ? `本次必须遵循的技能：${skills}\n\n【技能规则】\n${skillInstructions}`
    : `请调用/遵循以下技能：${skills}`;
  return `你是一个专业文章/小说自动化创作工作台。${skillBlock}

任务类型：${taskLabel}
内容类型：${input.genre || '自动判断'}
标题/主题：${input.title || '未指定'}
目标读者：${input.audience || '大众读者'}
语气风格：${input.tone || '自然、清晰、有洞察'}
目标长度：${input.targetLength || '按任务需要'}
评分标准：${input.rubric || '结构、逻辑、信息密度、表达、人味、平台适配、转化/传播潜力'}${novelContext}

创作要求：
1. 输出完整可用的正文或修改稿，不要只给建议。
2. 如果是小说，兼顾情节张力、人物动机、节奏、伏笔和可读性。
3. 如果是文章，兼顾开头钩子、观点密度、论证、案例、金句、结尾行动。
4. 避免明显 AI 腔，减少空泛套话，保留具体经验感。
5. 不要输出“自动评分”“总分”“分项评分”“修改建议”等评审区块。
6. 不要解释你的写作过程，不要附加说明文字。

用户需求：
${input.brief || ''}

参考/待处理文本：
${input.sourceText || ''}`.trim();
}

export {
  novelTargetStatus,
  mergeNovelContinuation,
  buildNovelContinuationPrompt,
  buildReviewPrompt,
  extractStructuredReviewFromOutput,
  scoreText
} from './writing-scoring.mjs';

export {
  saveHistoryTask,
  historyTaskMatchesProject,
  listHistoryTasks,
  selectRecentHistoryFiles,
  readHistoryTask,
  buildContinuationInput
} from './history-store.mjs';

export function buildChapterAutoPolishInput(input = {}, draftOutput = '', score = {}) {
  const suggestions = Array.isArray(score.suggestions) ? score.suggestions : [];
  const scoreLine = score?.total == null ? '已完成自动评分。' : `自动评分为 ${score.total}/100。`;
  const suggestionText = suggestions.length ? suggestions.map((s, i) => `${i + 1}. ${s}`).join('\n') : '请重点提升剧情推进、人物动机、冲突强度、叙事节奏、章末钩子和文风稳定性。';
  return {
    ...input,
    taskType: 'polish',
    genre: 'novel',
    novelAction: 'polishChapter',
    brief: [
      input.brief ? `原始章节需求：\n${input.brief}` : '',
      `连续章节自动质检润色：${scoreLine}`,
      `请严格依据以下评分意见对本章进行二次修改润色，只输出润色后的完整章节正文，不要只给建议：\n${suggestionText}`,
      '要求：保留原剧情功能和章节标题，增强画面感、冲突压迫感、人物心理、伏笔承接和章末钩子；不要改乱世界观、人物关系和前文连续性。'
    ].filter(Boolean).join('\n\n'),
    sourceText: [
      input.sourceText ? `前文/设定/连续上下文：\n${input.sourceText}` : '',
      `待润色章节初稿：\n${draftOutput}`,
      score ? `自动评分结果：\n${JSON.stringify(score, null, 2)}` : ''
    ].filter(Boolean).join('\n\n---\n\n')
  };
}

function safeFilePart(text = '', fallback = 'chapter') {
  return String(text || fallback)
    .replace(/[\\/:*?"<>|\n\r\t]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^\.+$/, '')
    .slice(0, 80) || fallback;
}

const GENRE_FOLDER_LABELS = {
  wechat: '微信公众号深度文',
  blog: '中文技术博客',
  seo: 'SEO文章',
  xiaohongshu: '小红书笔记',
  copywriting: '营销文案',
  linkedin: 'LinkedIn内容',
  newsletter: 'Newsletter',
  novel: '小说_故事',
  academic: '学术_研究文章',
  article: '文章'
};

function chapterGenreFolder(genre = '') {
  return safeFilePart(GENRE_FOLDER_LABELS[String(genre || '').trim()] || String(genre || '文章内容'), '文章内容');
}

function chapterSaveRoot(defaultChapterDir, customRoot = '') {
  const raw = String(customRoot || '').trim();
  return raw ? normalizeLocalPath(raw) : defaultChapterDir;
}

function canonicalExistingLocalPath(value = '') {
  const normalized = normalizeLocalPath(value);
  try { return portableRealpathSync(normalized); }
  catch { return normalized; }
}

function chapterProjectIdentity(projectPath = '', projectId = '') {
  return novelProjectIdentityFromValues(projectPath, projectId);
}

function chapterProjectFolder(projectPath = '', projectId = '') {
  const normalized = normalizeLocalPath(projectPath);
  const projectName = path.basename(normalized) || 'novel-project';
  const projectIdentity = chapterProjectIdentity(normalized, projectId);
  const projectKey = crypto.createHash('sha256').update(projectIdentity).digest('hex').slice(0, 16);
  const safeProjectName = safeFilePart(projectName, 'novel-project');
  return `${safeProjectName.slice(0, 80 - 1 - projectKey.length)}-${projectKey}`;
}

function detectedContainingNovelProjectRoot(directory = '') {
  let current = normalizeLocalPath(directory);
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) return '';
    current = parent;
  }
  return detectWritingProjectRoot(current, fs.statSync(current));
}

function containingOwnedNovelProjectRoot(directory = '') {
  let current = nearestExistingPath(normalizeLocalPath(directory));
  while (current) {
    const ownerFile = path.join(current, NOVEL_PROJECT_OWNER_DIRECTORY, NOVEL_PROJECT_OWNER_FILE);
    if (fs.existsSync(ownerFile)) return novelProjectOwnerRecord(current).projectPath;
    const parent = path.dirname(current);
    if (parent === current) return '';
    current = parent;
  }
  return '';
}

function resolveChapterProjectSaveScope(defaultChapterDir, draft = {}) {
  let root = chapterSaveRoot(defaultChapterDir, draft.saveRootDir || draft.chapterSaveRoot || draft.saveDir || '');
  const projectPath = String(draft.projectPath || '').trim();
  if (!projectPath) {
    // Block access when the chapter root sits inside an already-initialised
    // novel project (one with a persistent .writing-studio/project.json).
    // Do NOT use detectedContainingNovelProjectRoot here — that is a heuristic
    // based on directory names and would reject unrelated directories that
    // happen to contain a '小说_故事' folder.
    if (containingOwnedNovelProjectRoot(root)
      || (draft.requireProjectOwner === true && detectedContainingNovelProjectRoot(root))) {
      throw new Error('小说项目内的章节保存必须提供当前项目路径和 UUID');
    }
    return { root, baseRoot: root, projectRoot: '', projectIdentity: '', namespaced: false };
  }
  const requestedProjectId = String(draft.projectId || '').trim().toLowerCase();
  // When the caller supplies a projectPath but omits the UUID, check whether the
  // path is already an initialised novel project (has project.json).
  // Only fail-closed when a persistent owner exists; heuristic detection alone
  // is not sufficient to block access.
  const ownedProjectRoot = containingOwnedNovelProjectRoot(normalizeLocalPath(projectPath));
  if (!requestedProjectId && ownedProjectRoot) {
    throw new Error('小说项目内的章节保存必须提供当前项目路径和 UUID');
  }
  // Use assertNovelProjectOwner for scope calculation — it validates project.json.
  // Content-owner.json is checked by the callers (saveChapterDraft,
  // readExistingChapterRange, etc.) after they determine whether the root is
  // project-local (non-namespaced) or external (namespaced).  For a shared
  // external root the namespace marker governs ownership, not content-owner.json.
  const owner = requestedProjectId
    ? assertNovelProjectOwner(projectPath, { projectId: requestedProjectId })
    : null;
  const projectRoot = owner?.projectPath || normalizeLocalPath(projectPath);
  const projectId = owner?.projectId || '';
  const projectIdentity = chapterProjectIdentity(projectRoot, projectId);
  if (process.platform === 'win32' && !isContainedPath(projectRoot, normalizeLocalPath(root))) {
    const requestedRoot = normalizeLocalPath(root);
    // Rebase a short name at the same project ancestor. Containment still
    // checks any links in the requested suffix.
    for (let ancestor = requestedRoot; ; ancestor = path.dirname(ancestor)) {
      if (path.relative(projectRoot, canonicalExistingLocalPath(ancestor)) === '') {
        root = path.resolve(projectRoot, path.relative(ancestor, requestedRoot));
        break;
      }
      if (path.dirname(ancestor) === ancestor) break;
    }
  }
  if (isContainedPath(projectRoot, normalizeLocalPath(root))) {
    assertSafeContainedPath(projectRoot, root, '章节保存根目录');
  }
  const namespaceBoundary = containingChapterNamespaceRoot(root);
  if (namespaceBoundary) {
    const comparableBoundary = canonicalExistingLocalPath(namespaceBoundary);
    const comparableRoot = canonicalExistingLocalPath(root);
    if (comparableBoundary !== comparableRoot) {
      throw new Error('章节保存目录位于已有章节命名空间内，拒绝嵌套写入');
    }
    assertChapterNamespaceOwner(namespaceBoundary, projectRoot, projectId);
    return {
      root: namespaceBoundary,
      baseRoot: path.dirname(namespaceBoundary),
      projectRoot,
      projectId,
      projectIdentity,
      namespaced: true
    };
  }
  const containingProject = detectedContainingNovelProjectRoot(root);
  const detectedOtherProject = containingProject
    && canonicalProjectPathIdentity(containingProject) !== canonicalProjectPathIdentity(projectRoot);
  const ownedSaveFolder = detectedOtherProject && path.relative(root, containingProject) === ''
    && projectId && isOwnedChapterSaveFolder(root, projectRoot, projectId, projectIdentity);
  if (detectedOtherProject && !ownedSaveFolder) {
    throw new Error('章节保存目录属于另一个小说项目，拒绝跨项目写入');
  }
  const comparableProjectRoot = canonicalExistingLocalPath(projectRoot);
  const comparableRoot = canonicalExistingLocalPath(root);
  const relative = path.relative(comparableProjectRoot, comparableRoot);
  const rootIsProjectScoped = !relative
    || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
  const nestedBoundary = Boolean(relative) && !ownedSaveFolder && isNestedNovelContentBoundary(root);
  const namespaced = !rootIsProjectScoped || nestedBoundary;
  return {
    root: namespaced ? path.join(root, chapterProjectFolder(projectRoot, projectId)) : root,
    baseRoot: root,
    projectRoot,
    projectId,
    projectIdentity,
    namespaced
  };
}

function isOwnedChapterSaveFolder(root, projectRoot, projectId, projectIdentity) {
  if (!isContainedPath(projectRoot, root) || path.relative(projectRoot, root) === '') return false;
  for (let parent = path.dirname(root); path.relative(projectRoot, parent) !== ''; parent = path.dirname(parent)) {
    if (isNestedNovelContentBoundary(parent)) return false;
  }
  if (fs.readdirSync(root).some(name => novelDirectoryNameSetHas(NOVEL_INTERNAL_DIRECTORY_NAMES, name)
    || novelDirectoryNameSetHas(NOVEL_PLANNING_DIRECTORY_NAMES, name))) return false;

  // Existing custom folders have no marker. Only reuse them when the prose
  // is accounted for by metadata from this same project.
  const ownedFiles = new Set();
  for (const metaPath of collectChapterMetaFiles(root)) {
    assertSafeContainedPath(projectRoot, metaPath, '章节元数据读取路径');
    const record = readJsonIfExists(metaPath);
    if (!record?.filePath || record.projectId !== projectId || record.projectIdentity !== projectIdentity
      || path.relative(path.dirname(metaPath), path.dirname(record.filePath)) !== '') return false;
    ownedFiles.add(chapterFilePathKey(record.filePath));
  }
  const { chapters } = listLocalCompatibleProjectFiles(root);
  return chapters.length > 0 && chapters.every(file => ownedFiles.has(chapterFilePathKey(file)));
}

export function resolveChapterProjectSaveRoot(defaultChapterDir, draft = {}) {
  return resolveChapterProjectSaveScope(defaultChapterDir, draft).root;
}

export function resolveChapterSaveDirectory(defaultChapterDir, draft = {}) {
  const root = resolveChapterProjectSaveRoot(defaultChapterDir, draft);
  const chapterNumber = String(draft.chapterNumber || '').trim();
  const title = String(draft.title || (chapterNumber ? `第${chapterNumber}章` : '未命名章节')).trim();
  return path.join(root, chapterGenreFolder(draft.genre || 'article'), safeFilePart(title, '未命名标题'));
}

function collectChapterMetaFiles(dir) {
  const files = [];
  const scanRoot = path.resolve(dir);
  function visit(current) {
    if (!fs.existsSync(current)) return;
    if (path.resolve(current) !== scanRoot && isNestedNovelContentBoundary(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const p = path.join(current, entry.name);
      if (entry.isDirectory()) visit(p);
      else if (entry.isFile() && entry.name.startsWith('chapter-') && entry.name.endsWith('.json')) files.push(p);
    }
  }
  visit(dir);
  return files;
}

function readChapterNamespaceMarker(root = '') {
  const markerPath = path.join(root, CHAPTER_PROJECT_NAMESPACE_MARKER);
  if (!fs.existsSync(markerPath)) return null;
  let marker;
  try { marker = JSON.parse(fs.readFileSync(markerPath, 'utf8')); }
  catch { throw new Error('章节命名空间归属标记损坏，拒绝继续读写'); }
  return { markerPath, marker };
}

function containingChapterNamespaceRoot(directory = '') {
  let current = nearestExistingPath(normalizeLocalPath(directory));
  while (current) {
    if (fs.existsSync(path.join(current, CHAPTER_PROJECT_NAMESPACE_MARKER))) return current;
    const parent = path.dirname(current);
    if (parent === current) return '';
    current = parent;
  }
  return '';
}

function assertChapterNamespaceOwner(root = '', projectPath = '', projectId = '') {
  const expected = chapterProjectIdentity(projectPath, projectId);
  const stored = readChapterNamespaceMarker(root);
  if (!stored) {
    const foreignRecord = collectChapterMetaFiles(root)
      .map(file => readJsonIfExists(file))
      .find(record => {
        const identity = normalizeProjectPathIdentity(record?.projectIdentity || record?.projectPath || '');
        return identity && identity !== expected;
      });
    if (foreignRecord) throw new Error('章节命名空间属于另一个项目，拒绝跨项目访问');
    return false;
  }
  const actual = normalizeProjectPathIdentity(stored.marker?.projectIdentity || stored.marker?.projectPath || '');
  if (!actual || actual !== expected) throw new Error('章节命名空间属于另一个项目，拒绝跨项目访问');
  return true;
}

function ensureChapterNamespaceOwner(root = '', projectPath = '', projectId = '') {
  fs.mkdirSync(root, { recursive: true });
  if (assertChapterNamespaceOwner(root, projectPath, projectId)) return;
  const projectRoot = canonicalExistingLocalPath(projectPath);
  const markerPath = path.join(root, CHAPTER_PROJECT_NAMESPACE_MARKER);
  try {
    fs.writeFileSync(markerPath, JSON.stringify({
      version: 1,
      projectPath: projectRoot,
      projectId: String(projectId || '').trim().toLowerCase(),
      projectIdentity: chapterProjectIdentity(projectRoot, projectId)
    }, null, 2), { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    assertChapterNamespaceOwner(root, projectPath, projectId);
  }
}

export function buildExistingChapterOptimizationInput(input = {}) {
  const from = String(input.fromChapter || input.chapterNumber || '').trim() || '1';
  const to = String(input.toChapter || from).trim() || from;
  const instruction = String(input.instruction || '').trim() || '请根据当前章节质量问题进行润色、补充情节和字数扩充。';
  const targetLength = String(input.targetLength || input.chapterLength || '').trim();
  const chapterContent = String(input.chapterContent || '').trim();
  const rangeLabel = from === to ? `第${from}章` : `第${from}章到第${to}章`;
  return {
    taskType: 'polish',
    genre: input.genre || 'novel',
    title: input.title || `${rangeLabel}优化`,
    audience: input.audience || '长篇小说/网文读者',
    tone: input.tone || '直白清晰、有画面感、节奏紧凑、少 AI 味',
    targetLength: targetLength || input.targetLength || '',
    chapterNumber: from,
    chapterGoal: instruction,
    novelAction: 'polishChapter',
    brief: `对现有章节进行直白语言优化：${rangeLabel}。用户要求：${instruction}${targetLength ? `。如果章节字数不达标，请扩充到约 ${targetLength} 字，补足情节、冲突、人物动机和必要场景。` : ''} 输出完整优化后的章节正文，不要只给建议。`,
    sourceText: [
      input.sourceText ? `【设定/前文/参考资料】\n${input.sourceText}` : '',
      chapterContent ? `【当前待优化章节正文】\n${chapterContent}` : ''
    ].filter(Boolean).join('\n\n---\n\n')
  };
}

function chapterNumberFromPathOrText(filePath = '', text = '') {
  return chapterNumberFromText(`${filePath}\n${String(text || '').slice(0, 500)}`);
}

function existingChapterPathSegments(scope = {}, targetPath = '') {
  const target = normalizeLocalPath(targetPath);
  const projectRoot = String(scope.projectRoot || '').trim()
    ? canonicalExistingLocalPath(scope.projectRoot)
    : '';
  let base = projectRoot && isContainedPath(projectRoot, target) ? projectRoot : '';
  if (!base) {
    const detectedRoot = detectedContainingNovelProjectRoot(target);
    if (detectedRoot && isContainedPath(canonicalExistingLocalPath(detectedRoot), target)) {
      base = canonicalExistingLocalPath(detectedRoot);
    }
  }
  if (!base) base = canonicalExistingLocalPath(scope.root || path.dirname(target));
  const relative = path.relative(base, target);
  const segments = relative && relative !== '.'
    ? relative.split(/[\\/]+/).filter(Boolean)
    : [];
  if (!segments.length && !projectRoot) segments.push(path.basename(target));
  return segments;
}

function chapterPathCrossesNonProseBoundary(segments = []) {
  if (segments.some(segment => novelDirectoryNameSetHas(NOVEL_INTERNAL_DIRECTORY_NAMES, segment))) return true;
  const proseIndex = segments.findIndex(isNovelChapterDirectoryName);
  const planningIndex = segments.findIndex(segment => novelDirectoryNameSetHas(NOVEL_PLANNING_DIRECTORY_NAMES, segment));
  return planningIndex >= 0 && (proseIndex < 0 || planningIndex < proseIndex);
}

function assertExistingChapterSourcePath(scope = {}, targetPath = '', label = '章节路径') {
  const segments = existingChapterPathSegments(scope, targetPath);
  if (chapterPathCrossesNonProseBoundary(segments)) {
    throw new Error(`${label}属于立项、设定或内部记录，不是可优化的正文`);
  }
  if (!segments.some(isNovelChapterDirectoryName)) {
    throw new Error(`${label}不在正文目录中，拒绝访问`);
  }
  return normalizeLocalPath(targetPath);
}

function resolveExistingChapterSourceRoots(scope = {}) {
  const root = normalizeLocalPath(scope.root || '');
  const rootSegments = existingChapterPathSegments(scope, root);
  if (chapterPathCrossesNonProseBoundary(rootSegments)) {
    throw new Error('章节根目录属于立项、设定或内部记录，不是可优化的正文');
  }
  if (rootSegments.some(isNovelChapterDirectoryName)) {
    return [root];
  }
  const sourceRoots = NOVEL_CHAPTER_DIRECTORY_NAMES
    .map(directory => path.join(root, directory))
    .filter(directory => {
      try { return fs.statSync(directory).isDirectory(); }
      catch { return false; }
    });
  if (!sourceRoots.length) throw new Error('章节根目录下没有找到正文目录');
  for (const sourceRoot of sourceRoots) assertExistingChapterSourcePath(scope, sourceRoot, '章节正文目录');
  return sourceRoots;
}

export function readExistingChapterRange(rootPath, options = {}) {
  const { fromChapter = 1, toChapter = fromChapter } = options;
  const scope = resolveChapterProjectSaveScope(rootPath, {
    saveRootDir: rootPath,
    projectPath: options.projectPath || '',
    projectId: options.projectId || ''
  });
  const { root } = scope;
  if (!fs.existsSync(root)) throw new Error(`章节目录不存在：${root}`);
  if (scope.projectId && !scope.namespaced) {
    assertNovelProjectContentOwner(scope.projectRoot, {
      projectId: scope.projectId,
      projectIdentity: scope.projectIdentity
    });
  }
  const containmentRoot = scope.namespaced ? scope.baseRoot : (scope.projectRoot || scope.root);
  assertSafeContainedPath(containmentRoot, root, '章节读取路径');
  if (scope.namespaced) {
    assertSafeContainedPath(containmentRoot, path.join(root, CHAPTER_PROJECT_NAMESPACE_MARKER), '章节命名空间路径');
    assertChapterNamespaceOwner(root, scope.projectRoot, scope.projectId);
  }
  const from = Number.parseInt(fromChapter, 10) || 1;
  const to = Number.parseInt(toChapter, 10) || from;
  const sourceRoots = resolveExistingChapterSourceRoots(scope);
  const chapterFiles = [...new Set(sourceRoots.flatMap(sourceRoot => collectTextFiles(sourceRoot, 2000)))]
    .filter(file => path.extname(file).toLowerCase() === '.md')
    .slice(0, 2000);
  for (const file of chapterFiles) {
    assertSafeContainedPath(containmentRoot, file, '章节读取路径');
    assertExistingChapterSourcePath(scope, file, '章节读取路径');
  }
  const chapterNumbers = chapterNumberMapFromChapterSources(chapterFiles);
  const files = chapterFiles
    .map(file => {
      const bytes = fs.readFileSync(file);
      const content = bytes.toString('utf8');
      const chapterNumber = chapterNumbers.get(file) || chapterNumberFromPathOrText(file, content);
      const revision = crypto.createHash('sha256').update(bytes).digest('hex');
      return { filePath: file, relativePath: path.relative(root, file), chapterNumber, content, revision, characters: [...content].length };
    })
    .filter(f => Number.isFinite(f.chapterNumber) && f.chapterNumber >= Math.min(from, to) && f.chapterNumber <= Math.max(from, to))
    .sort((a, b) => a.chapterNumber - b.chapterNumber || a.relativePath.localeCompare(b.relativePath, 'zh-CN'));
  if (!files.length) throw new Error(`没有找到第${from}章到第${to}章的 .md 章节文件`);
  return { root, files };
}

function pathCrossesNestedNovelBoundary(root = '', target = '') {
  const resolvedRoot = portableRealpathSync(root);
  let current = path.dirname(portableRealpathSync(target));
  while (current !== resolvedRoot) {
    if (isNestedNovelContentBoundary(current)) return true;
    const parent = path.dirname(current);
    if (parent === current) return true;
    current = parent;
  }
  return false;
}

export function overwriteExistingChapterFile(filePath, content = '', options = {}) {
  const fullPath = normalizeLocalPath(filePath || '');
  if (!fs.existsSync(fullPath)) {
    throw Object.assign(new Error(`章节文件已不存在：${fullPath}`), options.expectedChapterNumber ? { statusCode: 409 } : {});
  }
  if (path.extname(fullPath).toLowerCase() !== '.md') throw new Error('为安全起见，只允许覆盖 .md 章节文件');
  const projectPath = String(options.projectPath || '').trim();
  const rootPath = String(options.rootPath || options.saveRootDir || '').trim();
  if (!projectPath || !rootPath) throw new Error('覆盖章节前必须提供当前项目及其章节根目录');
  const scope = resolveChapterProjectSaveScope(rootPath, {
    saveRootDir: rootPath,
    projectPath,
    projectId: options.projectId || ''
  });
  const sourceProjectId = String(options.sourceProjectId || '').trim().toLowerCase();
  if (!scope.projectId || !sourceProjectId || sourceProjectId !== scope.projectId) {
    throw new Error('章节覆盖内容来源不属于当前项目 UUID，已拒绝写入');
  }
  if (!fs.existsSync(scope.root)) throw new Error(`当前项目章节目录不存在：${scope.root}`);
  if (!scope.namespaced) {
    assertNovelProjectContentOwner(scope.projectRoot, {
      projectId: scope.projectId,
      projectIdentity: scope.projectIdentity
    });
  }
  const containmentRoot = scope.namespaced ? scope.baseRoot : (scope.projectRoot || scope.root);
  assertSafeContainedPath(containmentRoot, scope.root, '章节读取路径');
  if (scope.namespaced) {
    assertSafeContainedPath(containmentRoot, path.join(scope.root, CHAPTER_PROJECT_NAMESPACE_MARKER), '章节命名空间路径');
    assertChapterNamespaceOwner(scope.root, scope.projectRoot, scope.projectId);
  }
  const realRoot = portableRealpathSync(scope.root);
  const realFile = portableRealpathSync(fullPath);
  const relative = path.relative(realRoot, realFile);
  if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)
    || pathCrossesNestedNovelBoundary(realRoot, realFile)) {
    throw new Error('章节文件不属于当前项目，拒绝覆盖');
  }
  assertExistingChapterSourcePath(scope, realFile, '章节覆盖路径');
  if (options.expectedChapterNumber !== undefined) {
    const { files } = readExistingChapterRange(rootPath, {
      projectPath: scope.projectRoot,
      projectId: scope.projectId,
      fromChapter: options.expectedChapterNumber
    });
    if (!files.some(file => chapterFilePathKey(file.filePath) === chapterFilePathKey(realFile))) {
      throw Object.assign(new Error('章节已有新版，未覆盖旧稿。请重新读取最新版后再优化。'), { statusCode: 409 });
    }
  }
  const updatedContent = String(content || '');
  const metadataUpdates = [];
  if (fs.readFileSync(fullPath, 'utf8') !== updatedContent) {
    for (const entry of fs.readdirSync(path.dirname(fullPath), { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.startsWith('chapter-') || !entry.name.endsWith('.json')) continue;
      const metaPath = path.join(path.dirname(fullPath), entry.name);
      assertSafeContainedPath(containmentRoot, metaPath, '章节元数据路径');
      const record = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (!record.filePath || normalizeProjectPathIdentity(canonicalExistingLocalPath(record.filePath))
        !== normalizeProjectPathIdentity(canonicalExistingLocalPath(fullPath))) continue;
      if (String(record.projectId || '').toLowerCase() !== scope.projectId) {
        throw new Error('章节元数据不属于当前项目 UUID，拒绝覆盖');
      }
      metadataUpdates.push({ metaPath, record: {
        ...record,
        publicationAssessment: unassessedNovelPublicationAssessment(),
        publicationStatus: 'unassessed',
        score: null,
        contentPreview: preview(updatedContent, 260)
      } });
    }
  }
  const backupPath = `${fullPath}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  assertSafeContainedPath(realRoot, realFile, '章节覆盖路径');
  assertSafeContainedPath(realRoot, backupPath, '章节备份路径');
  if (scope.projectId) assertNovelProjectOwner(scope.projectRoot, { projectId: scope.projectId, projectIdentity: scope.projectIdentity });
  assertSafeContainedPath(realRoot, realFile, '章节覆盖路径');
  const currentBytes = fs.readFileSync(fullPath);
  if (options.expectedRevision !== undefined
    && crypto.createHash('sha256').update(currentBytes).digest('hex') !== options.expectedRevision) {
    throw Object.assign(new Error('章节正文已修改，未覆盖原稿。请重新读取最新版后再优化。'), { statusCode: 409 });
  }
  writeNewChapterFile(backupPath, currentBytes);
  // Invalidate old assessments before replacing prose so a failed metadata write
  // cannot leave new prose carrying the previous publication approval.
  for (const update of metadataUpdates) {
    assertSafeContainedPath(containmentRoot, update.metaPath, '章节元数据路径');
    fs.writeFileSync(update.metaPath, JSON.stringify(update.record, null, 2));
  }
  fs.writeFileSync(fullPath, updatedContent);
  return { filePath: fullPath, backupPath, characters: [...String(content || '')].length };
}

function writeNewChapterFile(filePath, content) {
  const descriptor = fs.openSync(filePath, 'wx');
  try {
    try {
      fs.writeFileSync(descriptor, content);
    } finally {
      fs.closeSync(descriptor);
    }
  } catch (error) {
    fs.rmSync(filePath, { force: true });
    throw error;
  }
}

export function saveChapterDraft(chapterDir, draft = {}) {
  const now = new Date();
  const id = `chapter-${now.toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}`;
  const chapterNumber = String(draft.chapterNumber || '').trim();
  const title = String(draft.title || (chapterNumber ? `第${chapterNumber}章` : '未命名章节')).trim();
  const scope = resolveChapterProjectSaveScope(chapterDir, draft);
  if (scope.projectId) {
    const sourceProjectId = String(draft.sourceProjectId || '').trim().toLowerCase();
    if (!sourceProjectId || sourceProjectId !== scope.projectId) {
      throw new Error('章节内容来源不属于当前项目 UUID，已拒绝保存');
    }
    if (!scope.namespaced) {
      assertNovelProjectContentOwner(scope.projectRoot, {
        projectId: scope.projectId,
        projectIdentity: scope.projectIdentity
      });
    }
  }
  const containmentRoot = scope.namespaced ? scope.baseRoot : (scope.projectRoot || scope.root);
  fs.mkdirSync(containmentRoot, { recursive: true });
  const saveDir = path.join(scope.root, chapterGenreFolder(draft.genre || 'article'), safeFilePart(title, '未命名标题'));
  const fileName = `${safeFilePart(title, id)}.md`;
  let filePath = path.join(saveDir, fileName);
  const metaPath = path.join(saveDir, `${id}.json`);
  assertSafeContainedPath(containmentRoot, filePath, '章节写入路径');
  assertSafeContainedPath(containmentRoot, metaPath, '章节元数据路径');
  if (scope.namespaced) {
    const markerPath = path.join(scope.root, CHAPTER_PROJECT_NAMESPACE_MARKER);
    assertSafeContainedPath(containmentRoot, markerPath, '章节命名空间路径');
    ensureChapterNamespaceOwner(scope.root, scope.projectRoot, scope.projectId);
    assertSafeContainedPath(containmentRoot, markerPath, '章节命名空间路径');
  }
  fs.mkdirSync(saveDir, { recursive: true });
  if (scope.projectId) assertNovelProjectOwner(scope.projectRoot, { projectId: scope.projectId, projectIdentity: scope.projectIdentity });
  assertSafeContainedPath(containmentRoot, filePath, '章节写入路径');
  assertSafeContainedPath(containmentRoot, metaPath, '章节元数据路径');
  const content = String(draft.content || '');
  const record = {
    id,
    savedAt: now.toISOString(),
    title,
    chapterNumber,
    genre: draft.genre || '',
    projectPath: scope.projectRoot ? canonicalExistingLocalPath(scope.projectRoot) : '',
    projectId: scope.projectId || '',
    projectIdentity: scope.projectIdentity || '',
    filePath,
    metaPath,
    saveDir,
    sourceTaskId: draft.sourceTaskId || '',
    score: draft.score || null,
    ...(draft.publicationAssessment && typeof draft.publicationAssessment === 'object'
      ? {
        publicationAssessment: structuredClone(draft.publicationAssessment),
        publicationStatus: String(draft.publicationAssessment.status || 'unassessed')
      }
      : {}),
    contentPreview: preview(content, 260)
  };
  // Keep the first draft's readable filename and reserve it without overwriting.
  let serialized = JSON.stringify(record, null, 2);
  try {
    writeNewChapterFile(filePath, content);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    filePath = path.join(saveDir, `${id}.md`);
    assertSafeContainedPath(containmentRoot, filePath, '章节写入路径');
    record.filePath = filePath;
    serialized = JSON.stringify(record, null, 2);
    writeNewChapterFile(filePath, content);
  }
  try {
    assertSafeContainedPath(containmentRoot, metaPath, '章节元数据路径');
    writeNewChapterFile(metaPath, serialized);
  } catch (error) {
    fs.rmSync(filePath, { force: true });
    throw error;
  }
  return record;
}

export function updateChapterDraftPublicationAssessment(chapterDir, savedChapter = {}, assessment = {}, options = {}) {
  if (!assessment || typeof assessment !== 'object' || Array.isArray(assessment)) {
    throw new Error('缺少有效的章节质量评估');
  }
  const scope = resolveChapterProjectSaveScope(chapterDir, {
    saveRootDir: options.saveRootDir || '',
    projectPath: options.projectPath || '',
    projectId: options.projectId || ''
  });
  const metaPath = normalizeLocalPath(savedChapter.metaPath || '');
  if (!metaPath || !fs.existsSync(metaPath)) {
    return { updated: false, metaPath, warning: '已保存章节没有可更新的元数据文件' };
  }
  const containmentRoot = scope.namespaced ? scope.baseRoot : (scope.projectRoot || scope.root);
  assertSafeContainedPath(containmentRoot, metaPath, '章节质量元数据路径');
  const stat = fs.lstatSync(metaPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('章节质量元数据不是安全的本地文件');
  const realRoot = portableRealpathSync(scope.root);
  const realMetaPath = portableRealpathSync(metaPath);
  const relative = path.relative(realRoot, realMetaPath);
  if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)
    || pathCrossesNestedNovelBoundary(realRoot, realMetaPath)) {
    throw new Error('章节质量元数据不属于当前项目');
  }
  if (scope.projectId) {
    assertNovelProjectOwner(scope.projectRoot, { projectId: scope.projectId, projectIdentity: scope.projectIdentity });
  }
  const record = JSON.parse(fs.readFileSync(realMetaPath, 'utf8'));
  if (scope.projectId && String(record.projectId || '').trim().toLowerCase() !== scope.projectId) {
    throw new Error('章节质量元数据不属于当前项目 UUID');
  }
  if (scope.projectRoot && record.projectPath
    && normalizeProjectPathIdentity(canonicalExistingLocalPath(record.projectPath))
      !== normalizeProjectPathIdentity(canonicalExistingLocalPath(scope.projectRoot))) {
    throw new Error('章节质量元数据不属于当前项目路径');
  }
  if (savedChapter.filePath && record.filePath
    && normalizeProjectPathIdentity(canonicalExistingLocalPath(savedChapter.filePath))
      !== normalizeProjectPathIdentity(canonicalExistingLocalPath(record.filePath))) {
    throw new Error('章节正文与质量元数据不匹配');
  }
  const next = {
    ...record,
    publicationAssessment: structuredClone(assessment),
    publicationStatus: String(assessment.status || 'unassessed')
  };
  if (typeof options.expectedContent !== 'string') throw new Error('缺少受审正文，拒绝更新质量元数据');
  const prosePath = normalizeLocalPath(record.filePath || '');
  assertSafeContainedPath(scope.root, prosePath, '章节正文路径');
  if (!fs.existsSync(prosePath) || fs.readFileSync(prosePath, 'utf8') !== options.expectedContent) {
    const error = new Error('章节正文已变更，复审结果作废');
    error.statusCode = 409;
    error.code = 'NOVEL_REVISION_CHANGED_DURING_REVERIFY';
    throw error;
  }
  if (scope.projectId) assertNovelProjectOwner(scope.projectRoot, { projectId: scope.projectId, projectIdentity: scope.projectIdentity });
  assertSafeContainedPath(realRoot, realMetaPath, '章节质量元数据路径');
  fs.writeFileSync(realMetaPath, JSON.stringify(next, null, 2));
  return { updated: true, metaPath: realMetaPath, publicationStatus: next.publicationStatus, warning: '' };
}

export function listChapterDrafts(chapterDir, limit = 100, options = {}) {
  const requestedProjectPath = String(options.projectPath || '').trim();
  const scope = requestedProjectPath
      ? resolveChapterProjectSaveScope(chapterDir, {
        saveRootDir: options.saveRootDir || options.rootPath || '',
        projectPath: requestedProjectPath,
        projectId: options.projectId || ''
      })
    : { root: chapterDir, projectRoot: '', namespaced: false };
  if (!fs.existsSync(scope.root)) return [];
  if (scope.projectId && !scope.namespaced) {
    assertNovelProjectContentOwner(scope.projectRoot, {
      projectId: scope.projectId,
      projectIdentity: scope.projectIdentity
    });
  }
  const containmentRoot = scope.namespaced ? scope.baseRoot : (scope.projectRoot || scope.root);
  assertSafeContainedPath(containmentRoot, scope.root, '章节读取路径');
  if (scope.namespaced) {
    assertSafeContainedPath(containmentRoot, path.join(scope.root, CHAPTER_PROJECT_NAMESPACE_MARKER), '章节命名空间路径');
    assertChapterNamespaceOwner(scope.root, scope.projectRoot, scope.projectId);
  }
  const requestedIdentity = requestedProjectPath
    ? chapterProjectIdentity(requestedProjectPath, options.projectId || '')
    : '';
  return collectChapterMetaFiles(scope.root)
    .map(file => {
      try {
        assertSafeContainedPath(containmentRoot, file, '章节元数据读取路径');
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      }
      catch { return null; }
    })
    .filter(Boolean)
    .filter(d => {
      const recordIdentity = normalizeProjectPathIdentity(d.projectIdentity || d.projectPath || '');
      return requestedIdentity ? recordIdentity === requestedIdentity : !recordIdentity;
    })
    .map(d => ({
      id: d.id,
      savedAt: d.savedAt,
      title: d.title || '未命名章节',
      chapterNumber: d.chapterNumber || '',
      genre: d.genre || '',
      projectPath: d.projectPath || '',
      projectId: d.projectId || '',
      filePath: d.filePath || '',
      metaPath: d.metaPath || '',
      saveDir: d.saveDir || '',
      sourceTaskId: d.sourceTaskId || '',
      scoreTotal: d.score?.total ?? null,
      contentPreview: d.contentPreview || ''
    }))
    .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))
    .slice(0, limit);
}

function collectAllChapterVersionMarkdownFiles(sourceRoots = [], containmentRoot = '') {
  const results = [];
  for (const root of sourceRoots) {
    const scanRoot = path.resolve(root);
    function visit(dir) {
      if (!fs.existsSync(dir)) return;
      assertSafeContainedPath(containmentRoot, dir, '章节版本扫描路径');
      if (path.resolve(dir) !== scanRoot && isNestedNovelContentBoundary(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true })
        .filter(entry => !entry.name.startsWith('.')
          && entry.name !== 'node_modules'
          && !(entry.isDirectory() && isArchivedContentDirectoryName(entry.name)));
      const superseded = supersededChapterDrafts(scanRoot, dir, entries);
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        assertSafeContainedPath(containmentRoot, fullPath, '章节版本扫描路径');
        if (entry.isDirectory()) {
          visit(fullPath);
        } else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.md') {
          results.push({ filePath: fullPath, dir, fileName: entry.name, supersededByMeta: superseded.has(entry.name) });
        }
      }
    }
    visit(root);
  }
  return results;
}

export function listProjectChapterVersions(chapterDir, options = {}) {
  const projectPath = String(options.projectPath || '').trim();
  const projectId = String(options.projectId || '').trim();
  if (!projectPath || !projectId) throw new Error('查看章节版本必须提供当前项目路径和 UUID');
  const scope = resolveChapterProjectSaveScope(chapterDir, {
    saveRootDir: options.saveRootDir || options.rootPath || projectPath,
    projectPath,
    projectId
  });
  if (!scope.namespaced) {
    assertNovelProjectContentOwner(scope.projectRoot, {
      projectId: scope.projectId,
      projectIdentity: scope.projectIdentity
    });
  }
  const containmentRoot = scope.namespaced ? scope.baseRoot : (scope.projectRoot || scope.root);
  assertSafeContainedPath(containmentRoot, scope.root, '章节版本目录');
  if (!fs.existsSync(scope.root)) {
    return { root: scope.root, totalChapters: 0, totalVersions: 0, supersededCount: 0, chapters: [] };
  }
  let sourceRoots;
  try {
    sourceRoots = resolveExistingChapterSourceRoots(scope);
  } catch {
    return { root: scope.root, totalChapters: 0, totalVersions: 0, supersededCount: 0, chapters: [] };
  }

  const metaByFileKey = new Map();
  for (const metaPath of collectChapterMetaFiles(scope.root)) {
    assertSafeContainedPath(containmentRoot, metaPath, '章节版本元数据路径');
    const record = readJsonIfExists(metaPath);
    if (!record?.filePath) continue;
    if (scope.projectId && record.projectId && String(record.projectId).trim().toLowerCase() !== scope.projectId) continue;
    const key = chapterFilePathKey(canonicalExistingLocalPath(record.filePath));
    const prev = metaByFileKey.get(key);
    if (!prev || String(record.savedAt || '') >= String(prev.savedAt || '')) {
      metaByFileKey.set(key, { ...record, metaPath });
    }
  }

  const mdItems = collectAllChapterVersionMarkdownFiles(sourceRoots, containmentRoot);
  const byChapter = new Map();
  for (const item of mdItems) {
    const stat = fs.statSync(item.filePath);
    const content = fs.readFileSync(item.filePath, 'utf8');
    const meta = metaByFileKey.get(chapterFilePathKey(canonicalExistingLocalPath(item.filePath))) || null;
    const chapterNum = Number.parseInt(meta?.chapterNumber ?? '', 10)
      || chapterNumberFromPathOrText(item.filePath, content)
      || 0;
    const groupKey = chapterNum > 0 ? `ch:${chapterNum}` : `dir:${chapterFilePathKey(item.dir)}`;
    if (!byChapter.has(groupKey)) {
      byChapter.set(groupKey, {
        chapterNumber: chapterNum,
        title: meta?.title || (chapterNum > 0 ? `第${String(chapterNum).padStart(3, '0')}章` : path.basename(item.dir)),
        versions: []
      });
    }
    byChapter.get(groupKey).versions.push({
      id: meta?.id || item.fileName,
      filePath: item.filePath,
      relativePath: path.relative(scope.root, item.filePath),
      metaPath: meta?.metaPath || '',
      fileName: item.fileName,
      savedAt: meta?.savedAt || new Date(stat.mtimeMs).toISOString(),
      mtimeMs: stat.mtimeMs,
      characters: [...content.trim()].length,
      publicationStatus: String(meta?.publicationStatus || meta?.publicationAssessment?.status || ''),
      supersededByMeta: item.supersededByMeta,
      preview: preview(content, 120)
    });
  }

  const chapters = [];
  let totalVersions = 0;
  let supersededCount = 0;
  for (const group of byChapter.values()) {
    group.versions.sort((a, b) => {
      if (a.supersededByMeta !== b.supersededByMeta) return a.supersededByMeta ? 1 : -1;
      const timeDiff = String(b.savedAt).localeCompare(String(a.savedAt));
      if (timeDiff !== 0) return timeDiff;
      return b.mtimeMs - a.mtimeMs;
    });
    const versions = group.versions.map((ver, index) => {
      const isLatest = index === 0;
      const { mtimeMs, supersededByMeta, ...rest } = ver;
      return { ...rest, isLatest };
    });
    const groupSuperseded = Math.max(0, versions.length - 1);
    totalVersions += versions.length;
    supersededCount += groupSuperseded;
    chapters.push({
      chapterNumber: group.chapterNumber,
      title: group.title,
      latestFilePath: versions[0]?.filePath || '',
      versionCount: versions.length,
      supersededCount: groupSuperseded,
      versions
    });
  }
  chapters.sort((a, b) => a.chapterNumber - b.chapterNumber || a.title.localeCompare(b.title, 'zh-CN'));
  return {
    root: scope.root,
    totalChapters: chapters.length,
    totalVersions,
    supersededCount,
    chapters
  };
}

export function restoreProjectChapterVersion(chapterDir, options = {}) {
  const projectPath = String(options.projectPath || '').trim();
  const projectId = String(options.projectId || '').trim();
  const targetFile = normalizeLocalPath(options.filePath || '');
  if (!projectPath || !projectId || !targetFile) {
    throw new Error('回滚章节版本必须提供项目身份与目标文件路径');
  }
  const listing = listProjectChapterVersions(chapterDir, options);
  const targetKey = chapterFilePathKey(targetFile);
  let matchedChapter = null;
  let matchedVersion = null;
  for (const chapter of listing.chapters) {
    const found = chapter.versions.find(ver => chapterFilePathKey(ver.filePath) === targetKey);
    if (found) {
      matchedChapter = chapter;
      matchedVersion = found;
      break;
    }
  }
  if (!matchedVersion) {
    throw new Error('未在当前项目的章节版本中找到该历史稿件');
  }
  const content = fs.readFileSync(matchedVersion.filePath, 'utf8');
  if (matchedVersion.isLatest) {
    return {
      restored: matchedVersion,
      content,
      characters: [...content.trim()].length,
      alreadyLatest: true
    };
  }
  const saved = saveChapterDraft(chapterDir, {
    title: matchedChapter.title || `第${String(matchedChapter.chapterNumber || 1).padStart(3, '0')}章`,
    chapterNumber: matchedChapter.chapterNumber ? String(matchedChapter.chapterNumber) : '',
    genre: 'novel',
    saveRootDir: options.saveRootDir || options.rootPath || projectPath,
    projectPath,
    projectId,
    sourceProjectId: projectId,
    content
  });
  return {
    restored: saved,
    sourceVersion: matchedVersion,
    content,
    characters: [...content.trim()].length,
    alreadyLatest: false
  };
}

export function pruneSupersededChapterVersions(chapterDir, options = {}) {
  const projectPath = String(options.projectPath || '').trim();
  const projectId = String(options.projectId || '').trim();
  if (!projectPath || !projectId) throw new Error('归档旧草稿必须提供当前项目路径和 UUID');
  const scope = resolveChapterProjectSaveScope(chapterDir, {
    saveRootDir: options.saveRootDir || options.rootPath || projectPath,
    projectPath,
    projectId
  });
  if (!scope.namespaced) {
    assertNovelProjectContentOwner(scope.projectRoot, {
      projectId: scope.projectId,
      projectIdentity: scope.projectIdentity
    });
  }
  const listing = listProjectChapterVersions(chapterDir, options);
  const filterChapter = options.chapterNumber ? Number.parseInt(options.chapterNumber, 10) : 0;
  const containmentRoot = scope.namespaced ? scope.baseRoot : (scope.projectRoot || scope.root);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const archiveRoot = path.join(scope.root, '归档', '旧草稿', stamp);
  assertSafeContainedPath(containmentRoot, archiveRoot, '旧草稿归档路径');

  const archived = [];
  for (const chapter of listing.chapters) {
    if (filterChapter > 0 && chapter.chapterNumber !== filterChapter) continue;
    for (const ver of chapter.versions) {
      if (ver.isLatest) continue;
      const destMd = path.join(archiveRoot, ver.relativePath);
      assertSafeContainedPath(containmentRoot, ver.filePath, '待归档旧草稿路径');
      assertSafeContainedPath(containmentRoot, destMd, '旧草稿归档目标路径');
      fs.mkdirSync(path.dirname(destMd), { recursive: true });
      fs.renameSync(ver.filePath, destMd);
      let archivedMetaPath = '';
      if (ver.metaPath && fs.existsSync(ver.metaPath)) {
        const metaRel = path.relative(scope.root, ver.metaPath);
        const destMeta = path.join(archiveRoot, metaRel);
        assertSafeContainedPath(containmentRoot, ver.metaPath, '待归档旧元数据路径');
        assertSafeContainedPath(containmentRoot, destMeta, '旧元数据归档目标路径');
        fs.mkdirSync(path.dirname(destMeta), { recursive: true });
        fs.renameSync(ver.metaPath, destMeta);
        archivedMetaPath = destMeta;
      }
      archived.push({
        chapterNumber: chapter.chapterNumber,
        fileName: ver.fileName,
        fromPath: ver.filePath,
        archivePath: destMd,
        archivedMetaPath
      });
    }
  }
  return {
    archivedCount: archived.length,
    archiveRoot: archived.length ? archiveRoot : '',
    archived,
    listingAfter: listProjectChapterVersions(chapterDir, options)
  };
}
function lookupSpecChapterTitle(projectRoot = '', chapterNumber = 0) {
  const num = Number(chapterNumber || 0);
  if (!projectRoot || num <= 0) return '';
  const padded = String(num).padStart(3, '0');
  const candidates = [
    path.join(projectRoot, '规格', `第${padded}章.yaml`),
    path.join(projectRoot, '规格', `第${padded}章.yml`),
    path.join(projectRoot, '规格', `第${num}章.yaml`),
    path.join(projectRoot, 'specs', `chapter-${padded}.yaml`)
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      assertSafeContainedPath(projectRoot, candidate, '章节规格标题路径');
      const raw = fs.readFileSync(candidate, 'utf8');
      const match = raw.match(/(?:^|\n)\s*(?:章节名|章节标题|标题|title)\s*[：:]\s*["'「『《]?([^"'\n」』》]+)["'」』》]?/);
      const name = String(match?.[1] || '').trim();
      if (name) return `第${padded}章 ${name}`;
    } catch {}
  }
  return '';
}

export function exportProjectBook(projectRoot = '', options = {}) {
  const normalizedInput = normalizeLocalPath(projectRoot || '');
  if (!normalizedInput || !fs.existsSync(normalizedInput) || !fs.statSync(normalizedInput).isDirectory()) {
    throw new Error(`项目目录不存在：${normalizedInput || projectRoot}`);
  }
  const root = canonicalExistingLocalPath(normalizedInput);
  const projectId = String(options.projectId || '').trim().toLowerCase();
  if (projectId) {
    assertNovelProjectContentOwner(root, { projectId, projectIdentity: options.projectIdentity || '' });
  }
  const projectInfo = detectProjectInfo(root) || {};
  const format = String(options.format || 'txt').trim().toLowerCase();
  if (!BOOK_EXPORT_FORMATS[format]) {
    throw new Error(`不支持的导出格式：${options.format}（仅支持 txt / md / epub）`);
  }

  let latestFiles = [];
  if (projectId) {
    const versionListing = listProjectChapterVersions(options.chapterDir || root, {
      projectPath: root,
      projectId,
      saveRootDir: options.saveRootDir || root
    });
    latestFiles = (versionListing.chapters || [])
      .filter(ch => ch.latestFilePath && fs.existsSync(ch.latestFilePath))
      .map(ch => ({
        chapter: Number(ch.chapterNumber || 0),
        titleHint: ch.title || '',
        filePath: ch.latestFilePath,
        relativePath: path.relative(root, ch.latestFilePath)
      }));
  }
  if (!latestFiles.length) {
    const files = listLocalCompatibleProjectFiles(root);
    const chapterNumbers = chapterNumberMapFromChapterSources(files.chapters);
    const selected = selectLatestCompatibleChapterFiles(files.chapters, chapterNumbers);
    latestFiles = selected.map((filePath, index) => ({
      chapter: Number(chapterNumbers.get(filePath) || (index + 1)),
      titleHint: '',
      filePath,
      relativePath: path.relative(root, filePath)
    }));
  }

  const allChapters = latestFiles
    .map((item, idx) => {
      assertSafeContainedPath(root, item.filePath, '整本导出章节路径');
      const raw = fs.readFileSync(item.filePath, 'utf8');
      const enrichedHint = (!item.titleHint || /^第\s*\d+\s*章$/.test(item.titleHint.trim()))
        ? (lookupSpecChapterTitle(root, item.chapter || (idx + 1)) || item.titleHint)
        : item.titleHint;
      const cleaned = cleanChapterForBookExport(raw, item.chapter || (idx + 1), enrichedHint);
      if (/^第\s*[0-9０-９一二三四五六七八九十百千零〇两]+\s*章$/.test(cleaned.title)) {
        const specTitle = lookupSpecChapterTitle(root, cleaned.chapter);
        if (specTitle) cleaned.title = specTitle;
      }
      return {
        ...cleaned,
        relativePath: item.relativePath
      };
    })
    .filter(ch => ch.body.length > 0)
    .sort((a, b) => a.chapter - b.chapter || a.relativePath.localeCompare(b.relativePath, 'zh-CN'));

  if (!allChapters.length) {
    throw new Error('当前项目中尚未找到可导出的已保存章节正文。');
  }

  const fromChapter = Number.parseInt(options.fromChapter || '', 10) || 0;
  const toChapter = Number.parseInt(options.toChapter || '', 10) || 0;
  const chapters = allChapters.filter(ch => {
    if (fromChapter > 0 && ch.chapter < fromChapter) return false;
    if (toChapter > 0 && ch.chapter > toChapter) return false;
    return true;
  });
  if (!chapters.length) {
    throw new Error(`指定章节范围（第 ${fromChapter || 1} 章至第 ${toChapter || '末'} 章）内没有可导出的正文。`);
  }

  const title = String(options.title || projectInfo.projectName || path.basename(root)).trim() || '未命名小说';
  const author = String(options.author || '').trim();
  const exportedAt = new Date().toISOString();
  const totalChars = chapters.reduce((sum, ch) => sum + Number(ch.charCount || 0), 0);
  const minCh = chapters[0]?.chapter || 1;
  const maxCh = chapters[chapters.length - 1]?.chapter || chapters.length;
  const isPartial = chapters.length < allChapters.length;
  const rangeTag = isPartial ? `第${minCh}-${maxCh}章` : `全${chapters.length}章`;

  const chapterSummaries = chapters.map(ch => ({
    chapter: ch.chapter,
    title: ch.title,
    charCount: ch.charCount,
    relativePath: ch.relativePath
  }));

  if (options.preview === true) {
    const spec = BOOK_EXPORT_FORMATS[format];
    const safeBase = sanitizeBookExportFilename(title, 'novel');
    return {
      ok: true,
      preview: true,
      projectRoot: root,
      title,
      author,
      format,
      ext: spec.ext,
      mime: spec.mime,
      filename: `${safeBase}-${rangeTag}.${spec.ext}`,
      chapterCount: chapters.length,
      totalChaptersAvailable: allChapters.length,
      fromChapter: minCh,
      toChapter: maxCh,
      totalChars,
      exportedAt,
      savedPath: '',
      savedRelativePath: '',
      chapters: chapterSummaries
    };
  }

  const artifact = buildBookExportArtifact({
    title,
    author,
    chapters,
    exportedAt,
    rangeTag
  }, format);

  let savedPath = '';
  let savedRelativePath = '';
  if (options.saveToProject === true) {
    const exportDir = path.join(root, '导出');
    const outPath = path.join(exportDir, artifact.filename);
    assertSafeContainedPath(root, exportDir, '整本导出目录');
    assertSafeContainedPath(root, outPath, '整本导出文件');
    fs.mkdirSync(exportDir, { recursive: true });
    fs.writeFileSync(outPath, artifact.buffer);
    savedPath = outPath;
    savedRelativePath = path.relative(root, outPath);
  }

  return {
    ok: true,
    preview: false,
    projectRoot: root,
    title,
    author,
    format: artifact.format,
    ext: artifact.ext,
    mime: artifact.mime,
    filename: artifact.filename,
    byteLength: artifact.byteLength,
    chapterCount: chapters.length,
    totalChaptersAvailable: allChapters.length,
    fromChapter: minCh,
    toChapter: maxCh,
    totalChars,
    exportedAt,
    savedPath,
    savedRelativePath,
    chapters: chapterSummaries,
    buffer: artifact.buffer
  };
}

export { BOOK_EXPORT_FORMATS };

export {
  readHermesCurrentModelProfile,
  normalizeNovelWorkflowPreferencesConfig,
  normalizeModelProfilesConfig,
  upsertModelProfile,
  selectModelProfile,
  removeModelProfile,
  reorderModelProfiles,
  STAGE_MODEL_ROUTE_KEYS,
  updateStageModelRoutes,
  resolveStageModelConfig,
  validateOpenAICompatibleConfig,
  discoverOpenAICompatibleModels,
  formatLLMApiError,
  callOpenAICompatible,
  testOpenAICompatibleConnection,
  callConfiguredApis,
  runHermes,
  createHermesPromptBundle
} from './llm-client.mjs';
