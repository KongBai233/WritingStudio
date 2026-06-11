import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createWorkspaceStore } from "./storage";

type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

export type SkillEntry = {
  id: string;
  name: string;
  source: "OPENCLAW_LOCAL" | "EXTERNAL_REFERENCE" | "PLATFORM_CORE";
  sourceRef: string;
  purpose: string;
  rules: string[];
};

export type SkillLibrary = {
  promptVersion: "writing-skills-v1";
  entries: SkillEntry[];
};

const platformCoreSkills: SkillEntry[] = [
  {
    id: "platform:canon-ledger",
    name: "长篇正典账本",
    source: "PLATFORM_CORE",
    sourceRef: "platform://canon-ledger",
    purpose: "维持事实、承诺、能力进阶、时间线、世界规则和 POV 知识边界。",
    rules: ["每章写作前读取正典事实。", "新增事实必须落入 Canon/*.jsonl。", "只写视角角色能够知道的内容。"],
  },
  {
    id: "platform:style-profile",
    name: "参考结构画像",
    source: "PLATFORM_CORE",
    sourceRef: "platform://style-profile",
    purpose: "从参考作品学习节奏、冲突密度、章尾钩子、人物声纹和句式，不复刻原文情节。",
    rules: ["只迁移节奏、视角、冲突密度和语言画像。", "禁止复刻参考作品情节、人物关系和标志性桥段。"],
  },
];

const externalReferenceSkills: SkillEntry[] = [
  {
    id: "external:anti-ai-qiang",
    name: "anti-ai-qiang",
    source: "EXTERNAL_REFERENCE",
    sourceRef: "https://github.com/jiaw-Zh/anti-ai-qiang",
    purpose: "检测并修正 AI 腔、套路句和助手式总结。",
    rules: ["删除助手式总结。", "用动作、物件、对话和场景压力替代抽象解释。"],
  },
  {
    id: "external:long-novel-writer",
    name: "long-novel-writer",
    source: "EXTERNAL_REFERENCE",
    sourceRef: "https://github.com/jiaw-Zh/long-novel-writer",
    purpose: "长篇连续创作的分层摘要、状态追踪和章节推进参考。",
    rules: ["章节前检查前文状态。", "章节后更新摘要、伏笔和人物状态。"],
  },
  {
    id: "external:novel-writer",
    name: "novel-writer",
    source: "EXTERNAL_REFERENCE",
    sourceRef: "https://github.com/wordflowlab/novel-writer",
    purpose: "开放式小说写作流程与评审角色参考。",
    rules: ["每章先规格后正文。", "审稿按读者、编审、故事、文学和反套路维度拆分。"],
  },
  {
    id: "external:novel-writer-skills",
    name: "novel-writer-skills",
    source: "EXTERNAL_REFERENCE",
    sourceRef: "https://github.com/wordflowlab/novel-writer-skills",
    purpose: "可复用写作技能模板参考。",
    rules: ["技能规则必须版本化。", "题材经验沉淀到 Common，单书经验沉淀到 Novels/<novel>/。"],
  },
];

function parseFrontmatterValue(markdown: string, key: string) {
  const match = markdown.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
  return match?.[1]?.replace(/^["']|["']$/g, "").trim();
}

function summarizeOpenClawSkill(name: string, description: string, sourceRef: string): SkillEntry {
  const lowerName = name.toLowerCase();
  const rules =
    lowerName.includes("humanizer")
      ? ["删除助手式总结。", "打破公式结构，混合长短句。", "保留具体细节和人物声音。"]
      : lowerName.includes("structure")
        ? ["写作前做时间线、人物状态和伏笔检查。", "每个场景包含环境锚点、动作/对话、情绪节拍和信息推进。", "章节后输出元数据更新。"]
        : lowerName.includes("open-novel")
          ? ["设定、大纲、章节规格、正文、评审按模块推进。", "P0 红线必须修。", "批量写作仍要保留章节级回归。"]
          : ["捕获问题、记录原因、沉淀预防措施。", "保持角色、地点、情节和世界规则连续。"];

  return {
    id: `openclaw:${name}`,
    name,
    source: "OPENCLAW_LOCAL",
    sourceRef,
    purpose: description || "本地 OpenClaw 写作技能。",
    rules,
  };
}

async function loadOpenClawSkills(openClawRoot: string): Promise<SkillEntry[]> {
  const entries = await readdir(openClawRoot, { withFileTypes: true }).catch(() => []);
  const wanted = new Set(["novel-writer-structure", "open-novel-writing", "novel-generator", "humanizer-zh"]);
  const skills: SkillEntry[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!wanted.has(entry.name) && !entry.name.includes("humanizer")) continue;
    const skillPath = join(openClawRoot, entry.name, "SKILL.md");
    const content = await readFile(skillPath, "utf8").catch(() => "");
    if (!content) continue;
    const name = parseFrontmatterValue(content, "name") || entry.name;
    const description = parseFrontmatterValue(content, "description") || "";
    skills.push(summarizeOpenClawSkill(name, description, skillPath));
  }

  return skills;
}

function renderSkillLibraryMarkdown(library: SkillLibrary) {
  return [
    "# 写作技能库",
    "",
    `- promptVersion: ${library.promptVersion}`,
    "- 用途：把本地技能、平台内置规则和外部参考沉淀为稳定、可复用、可审计的写作规则。",
    "",
    ...library.entries.flatMap((entry) => [
      `## ${entry.name}`,
      "",
      `- id: ${entry.id}`,
      `- source: ${entry.source}`,
      `- sourceRef: ${entry.sourceRef}`,
      `- purpose: ${entry.purpose}`,
      "",
      "### rules",
      ...entry.rules.map((rule) => `- ${rule}`),
      "",
    ]),
  ].join("\n");
}

export async function syncSkillLibrary(
  store: WorkspaceStore,
  options: { openClawRoot?: string } = {},
): Promise<SkillLibrary> {
  const openClawRoot = options.openClawRoot || "C:\\Users\\Administrator\\.openclaw\\skills";
  const entries = [
    ...platformCoreSkills,
    ...externalReferenceSkills,
    ...(await loadOpenClawSkills(openClawRoot)),
  ].sort((a, b) => a.id.localeCompare(b.id));
  const library: SkillLibrary = { promptVersion: "writing-skills-v1", entries };

  await store.writeJson(["Common", "skill-library.json"], library);
  await store.writeText(["Common", "Skill Library.md"], renderSkillLibraryMarkdown(library));

  return library;
}

export async function readSkillLibrary(store: WorkspaceStore): Promise<SkillLibrary> {
  try {
    return await store.readJson<SkillLibrary>(["Common", "skill-library.json"]);
  } catch {
    return { promptVersion: "writing-skills-v1", entries: [...platformCoreSkills, ...externalReferenceSkills].sort((a, b) => a.id.localeCompare(b.id)) };
  }
}

async function readSelfEvolutionMemory(store: WorkspaceStore) {
  const content = await store.readText(["Common", "Self Evolution.md"]).catch(() => "");
  const lessons = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- "))
    .slice(-20);

  if (!lessons.length) return "";
  return ["Self Evolution Memory", "rules from prior retrospectives:", ...lessons].join("\n");
}

export async function buildSkillPrompt(store: WorkspaceStore): Promise<string> {
  const library = await readSkillLibrary(store);
  const selfEvolutionMemory = await readSelfEvolutionMemory(store);
  return [
    "稳定写作技能库",
    `promptVersion: ${library.promptVersion}`,
    ...library.entries.flatMap((entry) => [
      `[${entry.id}] ${entry.name}`,
      `purpose: ${entry.purpose}`,
      "rules:",
      ...entry.rules.map((rule) => `- ${rule}`),
    ]),
    selfEvolutionMemory,
  ].join("\n");
}
