import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import {
  NovelLibraryLoadSchema,
  NovelLibrarySyncSchema,
  NovelProjectSchema,
  type NovelProject,
} from "./schemas";
import { createWorkspaceStore, slugifyTitle } from "./storage";

type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

const LIBRARY_FOLDERS = [
  "00-项目索引",
  "01-大纲解析",
  "02-世界观设定",
  "03-人物设定",
  "04-人物关系链",
  "05-分卷与章节规划",
  "06-故事闭环",
  "07-章节正文",
  "08-审稿与优化",
  "09-Obsidian仓库",
  "10-复盘沉淀",
  "_meta",
] as const;

const TEXT_EXTENSIONS = /\.(?:md|txt|json|jsonl)$/i;
const MAX_SCAN_FILES = 160;
const MAX_SCAN_BYTES = 512 * 1024;
const MAX_EXCERPT_CHARS = 1200;

export type NovelLibrarySnapshot = {
  novelSlug: string;
  title: string;
  libraryRoot: string;
  libraryPath: string;
  created: boolean;
  folders: Array<{ name: string; path: string; exists: boolean }>;
  outline?: LibraryTextSummary;
  worldbuilding?: LibraryTextSummary;
  outlineJson?: unknown;
  characters?: LibraryTextSummary;
  relationship?: LibraryTextSummary;
  chapterPlans: LibraryTextSummary[];
  storyLoops: LibraryTextSummary[];
  chapters: LibraryTextSummary[];
  reviews: LibraryTextSummary[];
  obsidianPath: string;
  scannedAt: string;
};

export type LibraryTextSummary = {
  title: string;
  path: string;
  relativePath: string;
  excerpt: string;
  updatedAt?: string;
};

export async function syncNovelLibrary(
  store: WorkspaceStore,
  novelSlug: string,
  input: unknown,
): Promise<NovelLibrarySnapshot> {
  const data = NovelLibrarySyncSchema.parse(input);
  const project = await store.readJson<NovelProject>(["Novels", novelSlug, "project.json"]);
  return syncProjectToLibrary(project, data.savePath);
}

export async function loadNovelLibrary(
  store: WorkspaceStore,
  input: unknown,
): Promise<{ project: NovelProject; snapshot: NovelLibrarySnapshot }> {
  const data = NovelLibraryLoadSchema.parse(input);
  const root = normalizeLibraryRoot(data.savePath);
  const projectPath = data.projectPath ? resolve(data.projectPath) : data.novelSlug ? resolveInside(root, [data.novelSlug]) : "";
  if (!projectPath) throw new Error("projectPath or novelSlug is required");
  assertInside(root, projectPath, "projectPath");

  const project = await readProjectFromLibrary(projectPath).catch(async () => {
    const title = basename(projectPath);
    const now = new Date().toISOString();
    return NovelProjectSchema.parse({
      id: slugifyTitle(title) || `novel-${Date.now()}`,
      slug: slugifyTitle(title) || `novel-${Date.now()}`,
      title,
      genre: "未设题材",
      targetWords: 1000000,
      logline: "从本地作品库加载的作品。",
      status: "PLANNING",
      createdAt: now,
      updatedAt: now,
    });
  });

  await store.writeJson(["Novels", project.slug, "project.json"], project);
  await store.writeText(["Novels", project.slug, "README.md"], `# ${project.title}\n\n${project.logline}\n`);
  const snapshot = await syncProjectToLibrary(project, root, projectPath);
  return { project, snapshot };
}

export async function mirrorOutlineToLibrary(project: NovelProject, savePath: string, markdown: string, json: unknown) {
  const snapshot = await syncProjectToLibrary(project, savePath);
  await writeIfMissing(join(snapshot.libraryPath, "01-大纲解析", "current.md"), markdown);
  await writeIfMissing(join(snapshot.libraryPath, "01-大纲解析", "current.json"), `${JSON.stringify(json, null, 2)}\n`);
}

export async function mirrorTextToLibrary(
  project: NovelProject,
  savePath: string,
  folderName: (typeof LIBRARY_FOLDERS)[number],
  fileName: string,
  content: string,
) {
  const snapshot = await syncProjectToLibrary(project, savePath);
  await writeVersionedText(join(snapshot.libraryPath, folderName, fileName), content);
}

async function syncProjectToLibrary(
  project: NovelProject,
  savePath: string,
  existingProjectPath?: string,
): Promise<NovelLibrarySnapshot> {
  const root = normalizeLibraryRoot(savePath);
  await mkdir(root, { recursive: true });
  const preferredName = safeDirectoryName(project.title) || project.slug;
  let libraryPath = existingProjectPath ? resolve(existingProjectPath) : resolveInside(root, [preferredName]);
  assertInside(root, libraryPath, "libraryPath");
  let created = false;

  if (!(await pathExists(libraryPath))) {
    libraryPath = await chooseAvailableProjectPath(root, preferredName, project.slug);
    await mkdir(libraryPath, { recursive: true });
    created = true;
  }

  const folders = [];
  for (const folder of LIBRARY_FOLDERS) {
    const folderPath = join(libraryPath, folder);
    const existed = await pathExists(folderPath);
    await mkdir(folderPath, { recursive: true });
    folders.push({ name: folder, path: folderPath, exists: existed });
  }

  await writeIfMissing(
    join(libraryPath, "00-项目索引", "项目索引.md"),
    [`# ${project.title}`, "", `- slug: ${project.slug}`, `- genre: ${project.genre}`, `- targetWords: ${project.targetWords}`, "", project.logline].join("\n"),
  );
  await writeIfMissing(join(libraryPath, "_meta", "project.json"), `${JSON.stringify(project, null, 2)}\n`);
  await writeIfMissing(join(libraryPath, "09-Obsidian仓库", "README.md"), `# ${project.title} Obsidian\n`);

  return scanLibrarySnapshot(project, root, libraryPath, created, folders);
}

async function scanLibrarySnapshot(
  project: NovelProject,
  libraryRoot: string,
  libraryPath: string,
  created: boolean,
  folders: NovelLibrarySnapshot["folders"],
): Promise<NovelLibrarySnapshot> {
  const files = await scanTextFiles(libraryPath);
  const byFolder = (folder: string) => files.filter((file) => file.relativePath.startsWith(`${folder}${sep}`) || file.relativePath.startsWith(`${folder}/`));
  const outlineJson = await readOptionalJson(join(libraryPath, "01-大纲解析", "current.json"));
  return {
    novelSlug: project.slug,
    title: project.title,
    libraryRoot,
    libraryPath,
    created,
    folders,
    outline: firstByKeywords(byFolder("01-大纲解析"), ["outline", "大纲", "current"]),
    outlineJson,
    worldbuilding: firstByKeywords(byFolder("02-世界观设定"), ["world", "世界", "setting", "设定"]),
    characters: firstByKeywords(byFolder("03-人物设定"), ["character", "人物", "角色"]),
    relationship: firstByKeywords(byFolder("04-人物关系链"), ["relationship", "关系"]),
    chapterPlans: byFolder("05-分卷与章节规划").slice(0, 80),
    storyLoops: byFolder("06-故事闭环").slice(0, 80),
    chapters: byFolder("07-章节正文").slice(0, 200),
    reviews: byFolder("08-审稿与优化").slice(0, 200),
    obsidianPath: join(libraryPath, "09-Obsidian仓库"),
    scannedAt: new Date().toISOString(),
  };
}

async function readOptionalJson(path: string) {
  return readFile(path, "utf8")
    .then((content) => JSON.parse(content) as unknown)
    .catch(() => undefined);
}

async function scanTextFiles(root: string): Promise<LibraryTextSummary[]> {
  const summaries: LibraryTextSummary[] = [];
  const queue = [root];
  while (queue.length && summaries.length < MAX_SCAN_FILES) {
    const dir = queue.shift() as string;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name.startsWith(".") || isSensitiveFileName(entry.name)) continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        queue.push(fullPath);
        continue;
      }
      if (!entry.isFile() || !TEXT_EXTENSIONS.test(entry.name)) continue;
      const info = await stat(fullPath);
      if (info.size > MAX_SCAN_BYTES) continue;
      const excerpt = (await readFile(fullPath, "utf8")).slice(0, MAX_EXCERPT_CHARS);
      summaries.push({
        title: entry.name.replace(TEXT_EXTENSIONS, ""),
        path: fullPath,
        relativePath: relative(root, fullPath),
        excerpt,
        updatedAt: info.mtime.toISOString(),
      });
      if (summaries.length >= MAX_SCAN_FILES) break;
    }
  }
  return summaries;
}

async function readProjectFromLibrary(projectPath: string) {
  const meta = join(projectPath, "_meta", "project.json");
  return NovelProjectSchema.parse(JSON.parse(await readFile(meta, "utf8")));
}

function firstByKeywords(files: LibraryTextSummary[], keywords: string[]) {
  return files.find((file) => keywords.some((keyword) => file.relativePath.toLowerCase().includes(keyword.toLowerCase()))) ?? files[0];
}

async function chooseAvailableProjectPath(root: string, preferredName: string, slug: string) {
  const direct = resolveInside(root, [preferredName]);
  if (!(await pathExists(direct))) return direct;
  const withSlug = resolveInside(root, [`${preferredName}-${slug}`]);
  if (!(await pathExists(withSlug))) return withSlug;
  return resolveInside(root, [`${preferredName}-${Date.now()}`]);
}

function normalizeLibraryRoot(savePath: string) {
  const trimmed = savePath.trim();
  if (!trimmed) throw new Error("Local save path is required before syncing a novel library");
  const root = resolve(trimmed);
  if (isSensitiveFileName(basename(root))) {
    throw new Error("Refusing to use a sensitive path as the local novel library");
  }
  return root;
}

function resolveInside(root: string, parts: string[]) {
  const target = resolve(root, ...parts);
  assertInside(root, target, "path");
  return target;
}

function assertInside(root: string, target: string, label: string) {
  const normalizedRoot = root.endsWith(sep) ? root : `${root}${sep}`;
  if (target !== root && !target.startsWith(normalizedRoot)) {
    throw new Error(`${label} resolves outside local novel library`);
  }
}

function safeDirectoryName(title: string) {
  return title
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .slice(0, 80);
}

function isSensitiveFileName(fileName: string) {
  const lower = fileName.toLowerCase();
  return (
    lower.startsWith(".env") ||
    lower.endsWith(".key") ||
    lower.endsWith(".pem") ||
    /(?:secret|token|password|api[_-]?key)/.test(lower)
  );
}

async function pathExists(path: string) {
  return stat(path)
    .then(() => true)
    .catch(() => false);
}

async function writeIfMissing(path: string, content: string) {
  if (await pathExists(path)) return;
  await mkdir(resolve(path, ".."), { recursive: true });
  await writeFile(path, content, "utf8");
}

async function writeVersionedText(path: string, content: string) {
  await mkdir(resolve(path, ".."), { recursive: true });
  if (!(await pathExists(path))) {
    await writeFile(path, content, "utf8");
    return;
  }
  const current = await readFile(path, "utf8").catch(() => "");
  if (current === content) return;
  const dot = basename(path).lastIndexOf(".");
  const dir = resolve(path, "..");
  const name = basename(path);
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await writeFile(join(dir, `${stem}.${stamp}${ext}`), content, "utf8");
}
