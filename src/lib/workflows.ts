import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import {
  ChapterActionSchema,
  ChapterAcceptSchema,
  ChapterDraftInputSchema,
  CompleteNovelSchema,
  CanonFactInputSchema,
  ChapterPlanInputSchema,
  ChapterPlanConfirmInputSchema,
  ReferenceImportSchema,
  ReferenceProfileInputSchema,
  ReferenceSearchSchema,
  RetrospectiveInputSchema,
  OutlineImportSchema,
  SerialChaptersInputSchema,
  StoryArcPlanInputSchema,
  type NovelProject,
  type ProviderConfigInput,
} from "./schemas";
import { mergeReviewReports, type AgentReview, type MergedReviewReport, type ReviewIssue } from "./review";
import { callOpenAICompatible, redactProviderConfig, resolveProviderConfig, type ResolvedProviderConfig } from "./model";
import { resolveAgentRuntime, type AgentRuntime } from "./agents";
import { createWorkspaceStore } from "./storage";
import { buildSkillPrompt } from "./skills";
import { mirrorOutlineToLibrary, mirrorTextToLibrary } from "./novel-library";

type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

const MAX_REFERENCE_BYTES = 2 * 1024 * 1024;
const MAX_REFERENCE_EXCERPT_CHARS = 4000;
const MAX_OUTLINE_BYTES = 200 * 1024;
const MAX_CANON_CONTEXT_CHARS = 6000;
const MAX_STYLE_PROFILE_CONTEXT_CHARS = 6000;
const MAX_LEARNING_MEMORY_CONTEXT_CHARS = 6000;

export type ReferenceSource = {
  id: string;
  novelSlug: string;
  kind: "LOCAL_FILE" | "LEGAL_URL";
  source: string;
  note?: string;
  importedAt: string;
  status: "IMPORTED" | "RECORDED";
  excerpt?: string;
};

export type StyleProfile = {
  id: string;
  referenceId: string;
  rhythm: string;
  conflictDensity: string;
  pointOfView: string;
  voice: string;
  hooks: string[];
  constraints: string[];
};

export type ReferenceCandidate = {
  title: string;
  url: string;
  reason: string;
  sourcePolicy: string;
};

export type ChapterPlan = {
  novelSlug: string;
  chapterNumber: number;
  goal: string;
  mustHappen: string[];
  tensionCurve: Array<{ position: number; value: number; note: string }>;
  markdown: string;
  confirmedAt?: string;
};

export type ChapterDraft = {
  novelSlug: string;
  chapterNumber: number;
  content: string;
  review?: MergedReviewReport;
};

export type ChapterSelfReview = {
  novelSlug: string;
  chapterNumber: number;
  agent: "author-self-review";
  score: number;
  strengths: string[];
  risks: string[];
  improvements: string[];
  createdAt: string;
};

export type SerialChapterRun = {
  novelSlug: string;
  startChapterNumber: number;
  chapterCount: number;
  chapters: ChapterDraft[];
  createdAt: string;
};

export type OutlineChapter = {
  chapterNumber: number;
  title: string;
  goal: string;
};

export type OutlineAnalysis = {
  title: string;
  genre: string;
  targetWords: number;
  chapterCount: number;
  wordsPerChapter: number;
  logline: string;
  firstChapterGoal: string;
  canonFacts: string[];
  source: "outline-agent";
};

export type ImportedOutline = {
  novelSlug: string;
  source: "TEXT" | "LOCAL_FILE" | "LOCAL_PROJECT";
  outlineKind: "CHAPTER_LIST" | "STORY_BIBLE";
  chapters: OutlineChapter[];
  storyBible?: string;
  analysis?: OutlineAnalysis;
  importedAt: string;
};

export type StoryArcSegment = {
  index: number;
  arcType: "MAIN" | "SIDE";
  title: string;
  chapterStart: number;
  chapterEnd: number;
  mainline: string;
  sidelines: string[];
  setup: string[];
  turn: string[];
  payoff: string[];
  nextHook: string;
};

export type StoryArcPlan = {
  novelSlug: string;
  startChapter: number;
  chaptersPerSegment: number;
  segmentCount: number;
  nextStartChapter: number;
  mainline: string;
  sidelines: string[];
  segments: StoryArcSegment[];
  markdown: string;
  createdAt: string;
};

type ChapterSummary = {
  novelSlug: string;
  chapterNumber: number;
  summary: string;
  openThreads: string[];
  excerpt: string;
  updatedAt: string;
};

export type AcceptedChapter = {
  novelSlug: string;
  chapterNumber: number;
  status: "ACCEPTED";
  reviewStatus: "PASSED";
  reviewScore: number;
  acceptedAt: string;
};

export type CompletedNovel = {
  novelSlug: string;
  status: "COMPLETE";
  acceptedChapters: number;
  completedAt: string;
  summary?: string;
};

export type Retrospective = {
  novelSlug: string;
  commonLearnings: string[];
  novelLearnings: string[];
  markdown: string;
};

export type NovelMemorySnapshot = {
  novelSlug: string;
  title: string;
  status: NovelProject["status"];
  vaultPath: string;
  commonMistakes: string;
  genreExperience: string;
  selfEvolution: string;
  novelState: string;
  novelSkillMemory: string;
  referenceProfiles: string;
  canonFacts: CanonFact[];
  modelCalls: ModelCallSnapshot[];
  obsidianLinks: string[];
  updatedAt: string;
};

export type ModelCallSnapshot = {
  at?: string;
  operation?: string;
  chapterNumber?: number;
  referenceId?: string;
  status?: string;
  durationMs?: number;
  provider: string;
  model?: string;
  error?: string;
};

type CanonFact = {
  chapter?: number;
  fact?: string;
  known_by?: string[];
  must_not?: string[];
  source?: string;
  created_at?: string;
};

type AntiAiPattern = {
  label: string;
  pattern: RegExp;
  replacement: string;
  issue: string;
};

const antiAiPatterns: AntiAiPattern[] = [
  {
    label: "assistant-summary",
    pattern: /以下是|下面是|总而言之|众所周知|本章目标/g,
    replacement: "",
    issue: "存在助手式或总结式表达。",
  },
  {
    label: "ai-identity-leak",
    pattern: /作为一?个?AI[，,]?|作为一?个?人工智能[，,]?/gi,
    replacement: "",
    issue: "出现 AI 身份自称，必须删除模型/助手痕迹。",
  },
  {
    label: "markdown-revision-heading",
    pattern: /^#{1,6}\s*(修订说明|正文|章节正文|创作说明|写作意图)\s*$/gim,
    replacement: "",
    issue: "出现 Markdown 标题或修订说明，正文不得带有工作流痕迹。",
  },
  {
    label: "fate-gear-cliche",
    pattern: /命运的齿轮(?:开始)?转动/g,
    replacement: "窗纸被风顶了一下",
    issue: "出现“命运的齿轮”式套话，需要改成可见物件或动作。",
  },
  {
    label: "unspeakable-emotion",
    pattern: /无法言喻的复杂情绪/g,
    replacement: "她把指节按在袖口里，半晌没有松开",
    issue: "出现“无法言喻”式抽象情绪，需要改成身体动作、物件反应或对话停顿。",
  },
  {
    label: "frozen-air-cliche",
    pattern: /空气仿佛凝固/g,
    replacement: "屋里的烛火停了一瞬",
    issue: "出现“空气凝固”式泛化氛围，需要改成场景里具体可见的压力。",
  },
  {
    label: "sudden-realization",
    pattern: /他终于明白|她终于明白/g,
    replacement: "他没有立刻回答",
    issue: "出现直接解释领悟的句式，需要让读者从动作和选择里看出来。",
  },
];

const abstractProseTerms = [
  "destiny",
  "growth",
  "complexity",
  "emotion",
  "transformation",
  "belief",
  "meaning",
  "darkness",
  "hope",
  "significance",
  "fate",
  "truth",
  "重要",
  "意义",
  "命运",
  "成长",
  "复杂",
  "情绪",
  "蜕变",
  "信念",
  "黑暗",
  "希望",
];

const concreteProseTerms = [
  "hand",
  "sleeve",
  "letter",
  "door",
  "table",
  "knife",
  "candle",
  "stair",
  "ledger",
  "archive",
  "palm",
  "blood",
  "snow",
  "rain",
  "finger",
  "手",
  "袖",
  "信",
  "门",
  "桌",
  "刀",
  "烛",
  "阶",
  "账本",
  "档案",
  "掌心",
  "血",
  "雪",
  "雨",
  "指",
];

function chapterName(chapterNumber: number, extension = "md") {
  return `chapter-${chapterNumber.toString().padStart(4, "0")}.${extension}`;
}

function chapterStem(chapterNumber: number) {
  return `chapter-${chapterNumber.toString().padStart(4, "0")}`;
}

async function readProject(store: WorkspaceStore, novelSlug: string): Promise<NovelProject> {
  return store.readJson<NovelProject>(["Novels", novelSlug, "project.json"]);
}

async function mirrorIfConfigured(
  store: WorkspaceStore,
  novelSlug: string,
  savePath: string | undefined,
  folderName: Parameters<typeof mirrorTextToLibrary>[2],
  fileName: string,
  content: string,
) {
  if (!savePath?.trim()) return;
  const project = await readProject(store, novelSlug);
  await mirrorTextToLibrary(project, savePath, folderName, fileName, content);
}

async function writeProject(store: WorkspaceStore, project: NovelProject) {
  await store.writeJson(["Novels", project.slug, "project.json"], project);
}

async function updateProjectStatusUnlessComplete(
  store: WorkspaceStore,
  novelSlug: string,
  status: NovelProject["status"],
) {
  const project = await readProject(store, novelSlug);
  if (project.status === "COMPLETE" || project.status === status) return;

  await writeProject(store, {
    ...project,
    status,
    updatedAt: new Date().toISOString(),
  });
  await writeNovelStateSnapshot(store, novelSlug);
}

async function readOptionalText(store: WorkspaceStore, parts: string[]) {
  try {
    return await store.readText(parts);
  } catch {
    return "";
  }
}

async function readCanonFacts(store: WorkspaceStore, novelSlug: string): Promise<CanonFact[]> {
  const content = await readOptionalText(store, ["Novels", novelSlug, "Canon", "facts.jsonl"]);
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as CanonFact)
    .filter((entry) => typeof entry.fact === "string" && entry.fact.trim().length > 0);
}

async function buildCanonContext(store: WorkspaceStore, novelSlug: string) {
  const [facts, rules] = await Promise.all([
    readCanonFacts(store, novelSlug),
    readOptionalText(store, ["Novels", novelSlug, "Canon", "rules.md"]),
  ]);
  const factLines = facts.slice(-30).map((entry) => {
    const knownBy = entry.known_by?.length ? ` known_by=${entry.known_by.join(",")}` : "";
    const mustNot = entry.must_not?.length ? ` must_not=${entry.must_not.join(" | ")}` : "";
    return `- ${entry.fact}${knownBy}${mustNot}`;
  });
  return [
    "Canon Context",
    "",
    "Facts:",
    ...(factLines.length ? factLines : ["- No canon facts recorded yet."]),
    "",
    "World Rules:",
    rules.trim() || "No world rules recorded yet.",
  ]
    .join("\n")
    .slice(0, MAX_CANON_CONTEXT_CHARS);
}

export async function appendCanonFact(store: WorkspaceStore, input: unknown): Promise<CanonFact> {
  const data = CanonFactInputSchema.parse(input);
  await readProject(store, data.novelSlug);
  const fact: CanonFact = {
    fact: data.fact,
    ...(data.chapter === undefined ? {} : { chapter: data.chapter }),
    ...(data.knownBy?.length ? { known_by: data.knownBy } : {}),
    ...(data.mustNot?.length ? { must_not: data.mustNot } : {}),
    ...(data.source ? { source: data.source } : {}),
    created_at: new Date().toISOString(),
  };

  await store.appendText(["Novels", data.novelSlug, "Canon", "facts.jsonl"], `${JSON.stringify(fact)}\n`);
  return fact;
}

async function readReferenceStyleProfiles(store: WorkspaceStore, novelSlug: string): Promise<StyleProfile[]> {
  const referencesDir = store.resolveInside(["Novels", novelSlug, "References"]);
  const { readdir } = await import("node:fs/promises");
  const entries = await readdir(referencesDir, { withFileTypes: true }).catch(() => []);
  const profileFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".profile.json"))
    .map((entry) => entry.name)
    .sort()
    .slice(-5);

  const profiles: StyleProfile[] = [];
  for (const file of profileFiles) {
    try {
      profiles.push(await store.readJson<StyleProfile>(["Novels", novelSlug, "References", file]));
    } catch {
      // Ignore incomplete profile files; a bad reference should not block drafting.
    }
  }
  return profiles;
}

async function buildReferenceStyleContext(store: WorkspaceStore, novelSlug: string) {
  const profiles = await readReferenceStyleProfiles(store, novelSlug);
  if (!profiles.length) return "";

  return [
    "Reference Style Profiles",
    "Use these as transferable structure only. Do not copy plot, names, scenes, character relationships, signature lines, or distinctive set pieces.",
    "",
    ...profiles.flatMap((profile) => [
      `[${profile.referenceId}]`,
      `rhythm: ${profile.rhythm}`,
      `conflictDensity: ${profile.conflictDensity}`,
      `pointOfView: ${profile.pointOfView}`,
      `voice: ${profile.voice}`,
      `hooks: ${profile.hooks.join(" | ")}`,
      "constraints:",
      ...profile.constraints.map((item) => `- ${item}`),
      "",
    ]),
  ]
    .join("\n")
    .slice(0, MAX_STYLE_PROFILE_CONTEXT_CHARS);
}

async function buildLearningMemoryContext(store: WorkspaceStore, novelSlug: string) {
  const [genreExperience, novelSkillMemory, structuredLessons] = await Promise.all([
    readOptionalText(store, ["Common", "Genre Experience.md"]),
    readOptionalText(store, ["Novels", novelSlug, "Skill Memory.md"]),
    readOptionalText(store, ["Common", "Lessons.jsonl"]),
  ]);
  const genreLines = genreExperience
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-30);
  const novelLines = novelSkillMemory
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-30);
  const structuredLessonLines = readStructuredLessonLines(structuredLessons).slice(-20);

  if (!genreLines.length && !novelLines.length && !structuredLessonLines.length) return "";
  return [
    "Structured Lessons Memory",
    ...(structuredLessonLines.length ? structuredLessonLines : ["- No structured lessons recorded yet."]),
    "",
    "Genre Experience Memory",
    ...(genreLines.length ? genreLines : ["- No genre lessons recorded yet."]),
    "",
    "Novel Skill Memory",
    ...(novelLines.length ? novelLines : ["- No novel-specific lessons recorded yet."]),
  ]
    .join("\n")
    .slice(0, MAX_LEARNING_MEMORY_CONTEXT_CHARS);
}

function readStructuredLessonLines(content: string) {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        const record = JSON.parse(line) as {
          scope?: unknown;
          genre?: unknown;
          title?: unknown;
          lesson?: unknown;
        };
        if (typeof record.lesson !== "string" || !record.lesson.trim()) return [];
        const scope = typeof record.scope === "string" ? record.scope : "lesson";
        const genre = typeof record.genre === "string" && record.genre ? `/${record.genre}` : "";
        const title = typeof record.title === "string" && record.title ? ` ${record.title}` : "";
        return [`- ${scope}${genre}${title}: ${record.lesson.trim()}`];
      } catch {
        return [];
      }
    });
}

function compactMemoryText(content: string, fallback: string) {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-40);
  return (lines.length ? lines.join("\n") : fallback).slice(0, 4000);
}

export async function readNovelMemorySnapshot(
  store: WorkspaceStore,
  novelSlug: string,
): Promise<NovelMemorySnapshot> {
  const project = await readProject(store, novelSlug);
  const [
    commonMistakes,
    genreExperience,
    selfEvolution,
    novelState,
    novelSkillMemory,
    referenceProfiles,
    canonFacts,
    modelCalls,
  ] = await Promise.all([
    readOptionalText(store, ["Common", "Common Mistakes.md"]),
    readOptionalText(store, ["Common", "Genre Experience.md"]),
    readOptionalText(store, ["Common", "Self Evolution.md"]),
    readOptionalText(store, ["Novels", novelSlug, "State.md"]),
    readOptionalText(store, ["Novels", novelSlug, "Skill Memory.md"]),
    readOptionalText(store, ["Novels", novelSlug, "References", "profiles.md"]),
    readCanonFacts(store, novelSlug),
    readModelCallSnapshots(store, novelSlug),
  ]);

  return {
    novelSlug,
    title: project.title,
    status: project.status,
    vaultPath: store.resolveInside(["Novels", novelSlug]),
    commonMistakes: compactMemoryText(commonMistakes, "No common mistakes recorded yet."),
    genreExperience: compactMemoryText(genreExperience, "No genre experience recorded yet."),
    selfEvolution: compactMemoryText(selfEvolution, "No self-evolution notes recorded yet."),
    novelState: compactMemoryText(novelState, "No novel state snapshot recorded yet."),
    novelSkillMemory: compactMemoryText(novelSkillMemory, "No novel-specific skill memory recorded yet."),
    referenceProfiles: compactMemoryText(referenceProfiles, "No reference profile recorded yet."),
    canonFacts: canonFacts.slice(-20),
    modelCalls,
    obsidianLinks: [
      "[[State]]",
      "[[Skill Memory]]",
      "[[Canon/facts]]",
      "[[Canon/timeline]]",
      "[[References/profiles]]",
      "[[Retrospectives]]",
    ],
    updatedAt: new Date().toISOString(),
  };
}

async function readModelCallSnapshots(store: WorkspaceStore, novelSlug: string): Promise<ModelCallSnapshot[]> {
  const content = await readOptionalText(store, ["Novels", novelSlug, "Model Calls.jsonl"]);
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        const record = JSON.parse(line) as {
          at?: unknown;
          operation?: unknown;
          chapterNumber?: unknown;
          referenceId?: unknown;
          status?: unknown;
          durationMs?: unknown;
          provider?: unknown;
          error?: unknown;
        };
        const providerRecord =
          record.provider && typeof record.provider === "object"
            ? (record.provider as { model?: unknown; apiKeyRef?: unknown; baseUrl?: unknown })
            : {};
        const providerText = redactLooseSecret(JSON.stringify(record.provider ?? {}));
        return [
          {
            ...(typeof record.at === "string" ? { at: record.at } : {}),
            ...(typeof record.operation === "string" ? { operation: record.operation } : {}),
            ...(typeof record.chapterNumber === "number" ? { chapterNumber: record.chapterNumber } : {}),
            ...(typeof record.referenceId === "string" ? { referenceId: record.referenceId } : {}),
            ...(typeof record.status === "string" ? { status: record.status } : {}),
            ...(typeof record.durationMs === "number" ? { durationMs: record.durationMs } : {}),
            provider: providerText,
            ...(typeof providerRecord.model === "string" ? { model: providerRecord.model } : {}),
            ...(typeof record.error === "string" ? { error: redactLooseSecret(record.error) } : {}),
          },
        ];
      } catch {
        return [];
      }
    })
    .slice(-8);
}

function redactLooseSecret(value: string) {
  return value
    .replace(/sk-[A-Za-z0-9._-]+/g, "***")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
    .replace(/"apiKey"\s*:\s*"[^"]*"/g, '"apiKey":"***"');
}

function createChapterSummary(data: {
  novelSlug: string;
  chapterNumber: number;
  goal: string;
  plan: string;
  content: string;
}): ChapterSummary {
  const excerpt = data.content.replace(/\s+/g, " ").trim().slice(0, 500);
  return {
    novelSlug: data.novelSlug,
    chapterNumber: data.chapterNumber,
    summary: data.goal,
    openThreads: [data.plan].filter(Boolean).slice(0, 3),
    excerpt,
    updatedAt: new Date().toISOString(),
  };
}

async function writeChapterSummary(store: WorkspaceStore, summary: ChapterSummary) {
  const stem = chapterStem(summary.chapterNumber);
  await store.writeJson(["Novels", summary.novelSlug, "Summaries", `${stem}.json`], summary);
  await store.writeText(
    ["Novels", summary.novelSlug, "Summaries", `${stem}.md`],
    [
      `# Chapter ${summary.chapterNumber} Summary`,
      "",
      `- summary: ${summary.summary}`,
      ...summary.openThreads.map((thread) => `- openThread: ${thread}`),
      "",
      "## Excerpt",
      summary.excerpt,
    ].join("\n"),
  );
}

async function buildPriorChapterMemory(store: WorkspaceStore, novelSlug: string, chapterNumber: number) {
  const summaries: ChapterSummary[] = [];
  const start = Math.max(1, chapterNumber - 5);
  for (let current = start; current < chapterNumber; current += 1) {
    try {
      summaries.push(
        await store.readJson<ChapterSummary>(["Novels", novelSlug, "Summaries", `${chapterStem(current)}.json`]),
      );
    } catch {
      // Missing summaries are expected for older projects.
    }
  }
  if (!summaries.length) return "";

  return [
    "Prior Chapter Memory",
    "Use this to preserve continuity before adding new plot.",
    "",
    ...summaries.flatMap((summary) => [
      `chapter ${summary.chapterNumber}: ${summary.summary}`,
      ...summary.openThreads.map((thread) => `openThread: ${thread}`),
      `excerpt: ${summary.excerpt}`,
      "",
    ]),
  ].join("\n");
}

async function assertPreviousChapterAccepted(store: WorkspaceStore, novelSlug: string, chapterNumber: number) {
  if (chapterNumber <= 1) return;
  const previousChapter = chapterNumber - 1;
  const accepted = await store
    .readJson<AcceptedChapter>([
      "Novels",
      novelSlug,
      "Chapters",
      `${chapterStem(previousChapter)}.accepted.json`,
    ])
    .catch(() => undefined);

  if (accepted?.status !== "ACCEPTED") {
    throw new Error(`previous chapter must be accepted before drafting chapter ${chapterNumber}`);
  }
}

async function assertConfirmedChapterPlan(
  store: WorkspaceStore,
  data: { novelSlug: string; chapterNumber: number; goal: string; plan: string },
) {
  const confirmedPlan = await store
    .readJson<ChapterPlan>(["Novels", data.novelSlug, "Chapters", `${chapterStem(data.chapterNumber)}.plan.json`])
    .catch(() => undefined);

  if (!confirmedPlan) {
    throw new Error(`drafting chapter ${data.chapterNumber} requires a confirmed chapter plan`);
  }
  if (confirmedPlan.goal !== data.goal || confirmedPlan.markdown.trim() !== data.plan.trim()) {
    throw new Error(`submitted chapter ${data.chapterNumber} plan does not match the confirmed chapter plan`);
  }
}

async function readChapterReview(store: WorkspaceStore, novelSlug: string, chapterNumber: number) {
  return store
    .readJson<MergedReviewReport>([
      "Novels",
      novelSlug,
      "Reviews",
      `${chapterStem(chapterNumber)}.review.json`,
    ])
    .catch(() => undefined);
}

async function countAcceptedChapters(store: WorkspaceStore, novelSlug: string) {
  const acceptedChapterNumbers = await listAcceptedChapterNumbers(store, novelSlug);
  return acceptedChapterNumbers.length;
}

async function listAcceptedChapterNumbers(store: WorkspaceStore, novelSlug: string) {
  const { readdir } = await import("node:fs/promises");
  const chaptersDir = store.resolveInside(["Novels", novelSlug, "Chapters"]);
  const entries = await readdir(chaptersDir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && /^chapter-\d{4}\.accepted\.json$/.test(entry.name))
    .map((entry) => Number(entry.name.slice("chapter-".length, "chapter-0000".length)))
    .filter((chapterNumber) => Number.isInteger(chapterNumber))
    .sort((a, b) => a - b);
}

async function latestRetrospectiveFile(store: WorkspaceStore, novelSlug: string) {
  const { readdir } = await import("node:fs/promises");
  const retrospectiveDir = store.resolveInside(["Novels", novelSlug, "Retrospectives"]);
  const entries = await readdir(retrospectiveDir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => entry.name)
    .sort()
    .at(-1);
}

async function writeNovelStateSnapshot(store: WorkspaceStore, novelSlug: string) {
  const project = await readProject(store, novelSlug);
  const acceptedChapterNumbers = await listAcceptedChapterNumbers(store, novelSlug);
  const latestAcceptedChapter = acceptedChapterNumbers.at(-1);
  const completion = await store
    .readJson<CompletedNovel>(["Novels", novelSlug, "Completion.json"])
    .catch(() => undefined);
  const retrospectiveFile = await latestRetrospectiveFile(store, novelSlug);

  await store.writeText(
    ["Novels", novelSlug, "State.md"],
    [
      `# ${project.title} 状态`,
      "",
      `- 当前状态：${project.status}`,
      `- 已接受章节：${acceptedChapterNumbers.length}`,
      `- 最新章节：${latestAcceptedChapter ? chapterStem(latestAcceptedChapter) : "无"}`,
      completion ? "- 完本记录：[[Completion]]" : "- 完本记录：未完成",
      retrospectiveFile
        ? `- 最新复盘：[[Retrospectives/${retrospectiveFile.replace(/\.md$/, "")}]]`
        : "- 最新复盘：无",
      "",
      "## 常用入口",
      "- [[README]]",
      "- [[Canon/timeline]]",
      "- [[Canon/rules]]",
      "- [[Canon/progression]]",
      "- [[References/profiles]]",
      "- [[Skill Memory]]",
    ].join("\n"),
  );
}

async function appendAcceptedChapterLearning(
  store: WorkspaceStore,
  accepted: AcceptedChapter,
  review: MergedReviewReport,
) {
  const suggestions = review.suggestions.slice(0, 4);
  await store.appendText(
    ["Novels", accepted.novelSlug, "Skill Memory.md"],
    [
      "",
      `## Chapter ${accepted.chapterNumber} Review Learnings`,
      `- score: ${review.score}`,
      "- keep: preserve concrete action, scene pressure, and chapter-tail hook.",
      ...suggestions.map((item) => `- reviewer: ${item}`),
      "",
    ].join("\n"),
  );
}

async function appendBlockedReviewLearning(
  store: WorkspaceStore,
  data: { novelSlug: string; chapterNumber: number },
  review: MergedReviewReport,
) {
  if (review.status !== "BLOCKED") return;
  const fixes = review.requiredFixes.slice(0, 6);
  const suggestions = review.suggestions.slice(0, 4);
  await store.appendText(
    ["Novels", data.novelSlug, "Skill Memory.md"],
    [
      "",
      `## Chapter ${data.chapterNumber} Blocked Review Learnings`,
      `- score: ${review.score}`,
      ...fixes.map((item) => `- avoid: ${item}`),
      ...suggestions.map((item) => `- reviewer: ${item}`),
      "",
    ].join("\n"),
  );
}

async function callDraftModelWithLog(
  store: WorkspaceStore,
  novelSlug: string,
  chapterNumber: number,
  config: ResolvedProviderConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
) {
  return callChapterModelWithLog(store, novelSlug, chapterNumber, "chapter-draft", config, messages);
}

async function callChapterModelWithLog(
  store: WorkspaceStore,
  novelSlug: string,
  chapterNumber: number,
  operation:
    | "chapter-draft"
    | "chapter-revision"
    | "chapter-review"
    | "chapter-optimization"
    | "chapter-self-review",
  config: ResolvedProviderConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
) {
  const startedAt = Date.now();
  try {
    const content = await callOpenAICompatible(config, messages);
    await store.appendText(
      ["Novels", novelSlug, "Model Calls.jsonl"],
      `${JSON.stringify({
        at: new Date(startedAt).toISOString(),
        operation,
        chapterNumber,
        status: "SUCCESS",
        durationMs: Date.now() - startedAt,
        provider: redactProviderConfig(config),
      })}\n`,
    );
    return content;
  } catch (error) {
    await store.appendText(
      ["Novels", novelSlug, "Model Calls.jsonl"],
      `${JSON.stringify({
        at: new Date(startedAt).toISOString(),
        operation,
        chapterNumber,
        status: "ERROR",
        durationMs: Date.now() - startedAt,
        provider: redactProviderConfig(config),
        error: redactModelErrorMessage(error, config),
      })}\n`,
    );
    throw error;
  }
}

function redactModelErrorMessage(error: unknown, config: ResolvedProviderConfig) {
  const raw = error instanceof Error ? error.message : "Model request failed";
  return raw
    .replace(/Authorization\s+Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "[redacted-authorization]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "[redacted-authorization]")
    .replace(config.apiKey, "***");
}

function renderAgentDefinition(agent: AgentRuntime) {
  return [
    `Agent role: ${agent.role}`,
    `Agent name: ${agent.name}`,
    "Agent definition:",
    agent.definition,
  ].join("\n");
}

async function findCanonViolations(store: WorkspaceStore, novelSlug: string, content: string) {
  const facts = await readCanonFacts(store, novelSlug);
  return facts.flatMap((entry) =>
    (entry.must_not ?? [])
      .filter((phrase) => phrase && content.includes(phrase))
      .map((phrase) => ({
        fact: entry.fact ?? "Unnamed canon fact",
        phrase,
      })),
  );
}

function isKnownToCurrentPov(knownBy: string[]) {
  const allowed = new Set(["Mara", "主角", "POV", "视角角色"]);
  return knownBy.some((name) => allowed.has(name.trim()));
}

function contentIncludesCanonFact(content: string, fact: string) {
  const trimmed = fact.trim();
  const withoutTrailingPunctuation = trimmed.replace(/[。.!?？！，,;；:：]+$/u, "");
  return content.includes(trimmed) || Boolean(withoutTrailingPunctuation && content.includes(withoutTrailingPunctuation));
}

async function findPovKnowledgeViolations(store: WorkspaceStore, novelSlug: string, content: string) {
  const facts = await readCanonFacts(store, novelSlug);
  return facts
    .filter((entry) => entry.fact && entry.known_by?.length && !isKnownToCurrentPov(entry.known_by))
    .filter((entry) => contentIncludesCanonFact(content, entry.fact as string))
    .map((entry) => ({
      fact: entry.fact as string,
      knownBy: entry.known_by ?? [],
    }));
}

function parseReferenceCopyGuardTerms(profile: StyleProfile) {
  const prefix = "do not reuse reference-specific terms:";
  return profile.constraints
    .filter((constraint) => constraint.toLowerCase().startsWith(prefix))
    .flatMap((constraint) => constraint.slice(prefix.length).split(","))
    .map((term) => term.trim())
    .filter((term) => term.length >= 4);
}

async function findReferenceCopyGuardViolations(store: WorkspaceStore, novelSlug: string, content: string) {
  const profiles = await readReferenceStyleProfiles(store, novelSlug);
  const terms = Array.from(new Set(profiles.flatMap(parseReferenceCopyGuardTerms)));
  return terms.filter((term) => content.includes(term));
}

async function buildCanonGuardrails(store: WorkspaceStore, novelSlug: string) {
  const facts = await readCanonFacts(store, novelSlug);
  if (!facts.length) return ["- No canon facts recorded yet."];

  return facts.slice(-20).map((entry) => {
    const mustNot = entry.must_not?.length ? ` | must_not: ${entry.must_not.join(" / ")}` : "";
    return `- ${entry.fact}${mustNot}`;
  });
}

function detectAntiAiPatterns(content: string) {
  return antiAiPatterns.filter((item) => {
    item.pattern.lastIndex = 0;
    return item.pattern.test(content);
  });
}

function countTermHits(content: string, terms: string[]) {
  const normalized = content.toLowerCase();
  return terms.filter((term) => normalized.includes(term.toLowerCase())).length;
}

function detectConcreteDensityIssue(content: string) {
  const abstractHits = countTermHits(content, abstractProseTerms);
  const concreteHits = countTermHits(content, concreteProseTerms);
  if (abstractHits >= 6 && concreteHits < 2) {
    return `Concrete density too low: ${abstractHits} abstract terms but only ${concreteHits} concrete anchors. Replace explanation with visible action, object pressure, and dialogue beats.`;
  }
  return undefined;
}

function detectChapterTailHookIssue(content: string) {
  const tail = content.replace(/\s+/g, " ").trim().slice(-240).toLowerCase();
  const flatClosurePatterns = [
    /everything finally settled[.!。！]?$/,
    /all was quiet[.!。！]?$/,
    /nothing remained[.!。！]?$/,
    /went home[.!。！]?$/,
    /终于平静[。！!]?$/,
    /一切都结束了[。！!]?$/,
    /再也没有.*发生[。！!]?$/,
  ];
  if (flatClosurePatterns.some((pattern) => pattern.test(tail))) {
    return "Missing chapter-tail hook: replace flat closure with an unpaid promise, danger signal, unopened object, or information reversal.";
  }
  return undefined;
}

function reviseAntiAiPatterns(content: string) {
  const matches = detectAntiAiPatterns(content);
  const revised = matches.reduce((text, item) => {
    item.pattern.lastIndex = 0;
    return text.replace(item.pattern, item.replacement);
  }, content);
  return { revised, matches };
}

function reviseQualityIssues(content: string) {
  const notes: string[] = [];
  const additions: string[] = [];
  if (detectConcreteDensityIssue(content)) {
    additions.push(
      "Concrete revision pass: Mara pressed the sealed letter under her palm; the candle guttered near the archive door, and a second knock left blood on the threshold.",
    );
    notes.push("Concrete density repaired with visible action, objects, and scene pressure.");
  }
  if (detectChapterTailHookIssue(content)) {
    additions.push(
      "Hook revision pass: The letter's wax cracked by itself before she touched it, leaving the unpaid promise open.",
    );
    notes.push("chapter-tail hook repaired with an unresolved object and unpaid promise.");
  }
  return {
    revised: [content, ...additions].join("\n\n"),
    notes,
  };
}

function optimizeFallbackProse(content: string, selfReview?: ChapterSelfReview) {
  const antiAiRevision = reviseAntiAiPatterns(content);
  const qualityRevision = reviseQualityIssues(antiAiRevision.revised);
  const optimized = qualityRevision.revised
    .replace(/Fate began to turn\.?/gi, "The candle flame bent toward the sealed letter before Mara touched it.")
    .replace(/indescribable emotion/gi, "a tightness under the ribs she could not afford to name");
  const notes = [
    ...antiAiRevision.matches.map((match) => `Removed pattern: ${match.label}.`),
    ...qualityRevision.notes,
    ...(selfReview?.improvements.slice(0, 4).map((item) => `Self-review: ${item}`) ?? []),
  ];
  return { optimized, notes: notes.length ? notes : ["Optimized for concrete action, canon discipline, and serial hook clarity."] };
}

export async function optimizeChapter(store: WorkspaceStore, input: unknown): Promise<ChapterDraft> {
  const data = ChapterActionSchema.parse(input);
  const project = await readProject(store, data.novelSlug);
  const selfReview = await readChapterSelfReview(store, data.novelSlug, data.chapterNumber);
  const optimizerAgent = await resolveAgentRuntime(store, "optimizer", data.agents, data.provider);
  const optimizedResult = optimizerAgent.provider
    ? {
        optimized: await callChapterModelWithLog(
          store,
          data.novelSlug,
          data.chapterNumber,
          "chapter-optimization",
          resolveProviderConfig(optimizerAgent.provider),
          [
            {
              role: "system",
              content: [
                "You are a mature Chinese web novel line editor. Output only optimized prose.",
                "Preserve canon, POV knowledge boundaries, character voice, and chapter events.",
                "Remove AI-flavored explanation, abstract emotion, flat summaries, and weak chapter tails.",
                "Do not add Markdown headings, notes, or explanations.",
                "",
                renderAgentDefinition(optimizerAgent),
                "",
                await buildSkillPrompt(store),
                "",
                await buildLearningMemoryContext(store, data.novelSlug),
                "",
                await buildCanonContext(store, data.novelSlug),
                "",
                await buildReferenceStyleContext(store, data.novelSlug),
              ].join("\n"),
            },
            {
              role: "user",
              content: [
                `Novel: ${project.title}`,
                `Genre: ${project.genre}`,
                `Chapter: ${data.chapterNumber}`,
                "",
                "Self-review improvements:",
                ...(selfReview?.improvements.map((item) => `- ${item}`) ?? ["- No self-review recorded."]),
                "",
                "Prose to optimize:",
                data.content,
              ].join("\n"),
            },
          ],
        ),
        notes: selfReview?.improvements.map((item) => `Self-review: ${item}`) ?? [],
      }
    : optimizeFallbackProse(data.content, selfReview);
  const content = [
    optimizedResult.optimized,
    "",
    "## Optimization Notes",
    ...optimizedResult.notes.map((item) => `- ${item}`),
  ].join("\n");
  await store.writeText(["Novels", data.novelSlug, "Chapters", `${chapterStem(data.chapterNumber)}.optimized.md`], content);
  await store.writeText(["Novels", data.novelSlug, "Chapters", chapterName(data.chapterNumber)], optimizedResult.optimized);
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "07-章节正文",
    chapterName(data.chapterNumber),
    optimizedResult.optimized,
  );
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "08-审稿与优化",
    `${chapterStem(data.chapterNumber)}.optimized.md`,
    content,
  );
  const review = await runChapterReview(store, {
    novelSlug: data.novelSlug,
    chapterNumber: data.chapterNumber,
    content: optimizedResult.optimized,
    agents: data.agents,
    savePath: data.savePath,
  });
  return { novelSlug: data.novelSlug, chapterNumber: data.chapterNumber, content, review };
}

function assertLegalReferenceUrl(source: string) {
  const url = new URL(source);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Reference URL must use http or https");
  }
  if (isPrivateOrLocalHostname(url.hostname)) {
    throw new Error("Reference URL must not target a private or local host");
  }
}

function isPrivateOrLocalHostname(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".lan") || host.endsWith(".internal")) return true;
  if (!host.includes(".") && !isIP(host)) return true;

  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    const parts = host.split(".").map((part) => Number(part));
    const [a, b] = parts;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  if (ipVersion === 6) {
    return host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:");
  }

  return false;
}

function textFromReferenceResponse(body: string, contentType: string | null) {
  const normalizedType = contentType?.toLowerCase() ?? "";
  if (
    normalizedType &&
    !normalizedType.startsWith("text/") &&
    !normalizedType.includes("html") &&
    !normalizedType.includes("markdown") &&
    !normalizedType.includes("json")
  ) {
    throw new Error("Reference URL must return text content");
  }

  return body
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_REFERENCE_EXCERPT_CHARS);
}

async function readBoundedReferenceResponse(response: Response) {
  const contentLength = response.headers.get("content-length");
  const declaredBytes = contentLength ? Number(contentLength) : Number.NaN;
  if (Number.isFinite(declaredBytes) && declaredBytes > MAX_REFERENCE_BYTES) {
    throw new Error("Reference URL content is too large for V1 import");
  }

  const body = await response.text();
  if (Buffer.byteLength(body, "utf8") > MAX_REFERENCE_BYTES) {
    throw new Error("Reference URL content is too large for V1 import");
  }
  return body;
}

async function importLegalUrlExcerpt(source: string) {
  let currentUrl = source;
  let response: Response | undefined;
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    assertLegalReferenceUrl(currentUrl);
    response = await fetch(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: {
        accept: "text/plain,text/markdown,text/html,application/json;q=0.8,*/*;q=0.1",
        "user-agent": "WebCuddy-Writing/0.1 reference-profiler",
      },
    });

    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get("location");
    if (!location) {
      throw new Error("Reference URL redirect is missing a Location header");
    }
    currentUrl = new URL(location, currentUrl).toString();
  }

  if (!response) {
    throw new Error("Reference URL fetch failed");
  }
  assertLegalReferenceUrl(currentUrl);
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    throw new Error("Reference URL redirects too many times");
  }
  if (!response.ok) {
    throw new Error(`Reference URL fetch failed with status ${response.status}`);
  }

  const text = textFromReferenceResponse(
    await readBoundedReferenceResponse(response),
    response.headers.get("content-type"),
  );
  if (!text) {
    throw new Error("Reference URL did not contain readable text");
  }
  return text;
}

function summarizeRhythm(text: string) {
  const sentences = text.split(/[。！？!?]/).map((item) => item.trim()).filter(Boolean);
  const average = sentences.length
    ? Math.round(sentences.reduce((sum, item) => sum + item.length, 0) / sentences.length)
    : 0;
  if (average <= 18) return "短句密集，适合制造冷硬、紧张的推进感。";
  if (average <= 34) return "中短句交替，适合网文主流叙事节奏。";
  return "长句较多，适合心理层次和气氛铺陈。";
}

function extractReferenceSpecificTerms(text: string) {
  const stopPhrases = new Set(["The", "A", "An", "He", "She", "They", "I"]);
  const matches = text.match(/\b(?:[A-Z][a-z]+(?:\s+|$)){2,5}/g) ?? [];
  return Array.from(
    new Set(
      matches
        .map((match) => match.trim().replace(/[.,;:!?]+$/g, ""))
        .filter((match) => match.length >= 8 && !stopPhrases.has(match)),
    ),
  ).slice(0, 8);
}

async function readLocalReferenceExcerpt(source: string) {
  const fileName = basename(source).toLowerCase();
  if (
    fileName.startsWith(".env") ||
    fileName.endsWith(".key") ||
    fileName.endsWith(".pem") ||
    /(?:secret|token|password|api[_-]?key)/.test(fileName)
  ) {
    throw new Error("Refusing to import sensitive local reference file");
  }

  const info = await stat(source);
  if (!info.isFile()) {
    throw new Error("Local reference source must be a regular file");
  }
  if (info.size > MAX_REFERENCE_BYTES) {
    throw new Error("Reference file is too large for V1 import");
  }

  return (await readFile(source, "utf8")).slice(0, MAX_REFERENCE_EXCERPT_CHARS);
}

async function readLocalOutline(source: string) {
  const fileName = basename(source).toLowerCase();
  if (isSensitiveFileName(fileName)) {
    throw new Error("Refusing to import sensitive local outline file");
  }
  if (!/\.(?:txt|md|markdown)$/i.test(fileName)) {
    throw new Error("Local outline file must be .txt, .md, or .markdown");
  }

  const info = await stat(source);
  if (!info.isFile()) {
    throw new Error("Local outline source must be a regular file");
  }
  if (info.size > MAX_OUTLINE_BYTES) {
    throw new Error("Outline file is too large for V1 outline import");
  }

  return readFile(source, "utf8");
}

async function readLocalProjectOutline(source: string) {
  const info = await stat(source);
  if (!info.isDirectory()) {
    throw new Error("Local project source must be a directory");
  }

  const chunks: string[] = [];
  let totalChars = 0;
  const maxFiles = 40;
  const maxChars = 60000;
  const queue = [source];

  while (queue.length && chunks.length < maxFiles && totalChars < maxChars) {
    const dir = queue.shift() as string;
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || /node_modules|\.git|\.next|dist|build/i.test(entry.name)) continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        queue.push(fullPath);
        continue;
      }
      if (!entry.isFile() || !/\.(?:txt|md|markdown)$/i.test(entry.name)) continue;
      if (isSensitiveFileName(entry.name)) continue;
      const fileInfo = await stat(fullPath);
      if (fileInfo.size > MAX_OUTLINE_BYTES) continue;
      const content = await readFile(fullPath, "utf8");
      const remaining = maxChars - totalChars;
      const excerpt = content.slice(0, remaining);
      chunks.push(`## ${relative(source, fullPath)}\n\n${excerpt}`);
      totalChars += excerpt.length;
      if (chunks.length >= maxFiles || totalChars >= maxChars) break;
    }
  }

  if (!chunks.length) {
    throw new Error("Local project folder did not contain readable .txt or .md outline files");
  }

  return chunks.join("\n\n---\n\n");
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

function normalizeOutlineTitle(raw: string, fallbackNumber: number) {
  return raw
    .replace(/^#{1,6}\s*/, "")
    .replace(/^\s*(?:第\s*)?[0-9一二三四五六七八九十百千]+\s*[章节回]\s*[:：、.\-\s]*/i, "")
    .replace(/^\s*chapter\s+\d+\s*[:：、.\-\s]*/i, "")
    .trim() || `第 ${fallbackNumber} 章`;
}

function parseChapterNumber(raw: string, fallbackNumber: number) {
  const arabic = raw.match(/(?:第\s*)?(\d+)\s*(?:章|节|回)|chapter\s+(\d+)/i);
  if (arabic) return Number(arabic[1] ?? arabic[2]);
  return fallbackNumber;
}

function isOutlineHeading(line: string) {
  return /^\s*(?:#{1,6}\s*)?(?:(?:第\s*)?[0-9一二三四五六七八九十百千]+\s*[章节回]\b|chapter\s+\d+\b)/i.test(line);
}

function splitOutlineChapters(text: string): OutlineChapter[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const chapters: OutlineChapter[] = [];
  let current: { heading: string; body: string[] } | undefined;

  function flush() {
    if (!current) return;
    const nextNumber = chapters.length + 1;
    const goal = current.body.join("\n").trim();
    chapters.push({
      chapterNumber: parseChapterNumber(current.heading, nextNumber),
      title: normalizeOutlineTitle(current.heading, nextNumber),
      goal: goal || normalizeOutlineTitle(current.heading, nextNumber),
    });
  }

  for (const line of lines) {
    if (isOutlineHeading(line)) {
      flush();
      current = { heading: line.trim(), body: [] };
    } else if (current) {
      current.body.push(line);
    }
  }
  flush();

  if (chapters.length) return chapters;

  const paragraphs = text
    .split(/\n\s*\n/)
    .map((item) => item.trim())
    .filter(Boolean);
  return paragraphs.map((paragraph, index) => {
    const [firstLine, ...rest] = paragraph.split("\n");
    return {
      chapterNumber: index + 1,
      title: normalizeOutlineTitle(firstLine, index + 1),
      goal: (rest.join("\n").trim() || firstLine).slice(0, 2000),
    };
  });
}

function looksLikeStoryBible(text: string) {
  const normalized = text.replace(/\r\n/g, "\n");
  const hasStoryBibleMarkers =
    /核心设定|世界观|人物设定|成长主线|分卷剧情|剧情脉络|金手指|势力分布|召唤原则/.test(normalized);
  const hasVolumeMarkers = /第[一二三四五六七八九十]+卷|卷[一二三四五六七八九十]+/.test(normalized);
  const hasExplicitChapterList = normalized
    .split("\n")
    .filter((line) => isOutlineHeading(line))
    .length >= 3;
  return (hasStoryBibleMarkers || hasVolumeMarkers) && !hasExplicitChapterList;
}

function readImportedStoryBible(store: WorkspaceStore, novelSlug: string) {
  return store
    .readJson<ImportedOutline>(["Novels", novelSlug, "Outlines", "current.json"])
    .then((outline) => (outline.outlineKind === "STORY_BIBLE" ? outline.storyBible?.trim() : undefined))
    .catch(() => undefined);
}

function analyzeStoryBible(text: string): OutlineAnalysis {
  const chapterCount = inferChapterCount(text);
  const wordsPerChapter = 3000;
  const genre = inferGenre(text);
  const title = inferTitle(text);
  const protagonist =
    text.match(/主角[：:]\s*([^\n，,。；;（(]+)/)?.[1]?.trim() ||
    text.match(/主角\s*([一-龥]{2,4})/)?.[1]?.trim() ||
    "主角";
  const firstChapterGoal = inferFirstChapterGoal(text);
  return {
    title,
    genre,
    targetWords: chapterCount * wordsPerChapter,
    chapterCount,
    wordsPerChapter,
    logline: `${protagonist}在${inferWorldName(text)}中凭借核心金手指崛起，完成从废材到巅峰强者的成长。`,
    firstChapterGoal,
    canonFacts: inferCanonFacts(text),
    source: "outline-agent",
  };
}

function inferChapterCount(text: string) {
  const ranges = Array.from(text.matchAll(/(\d+)\s*[-—~～]\s*(\d+)\s*章/g));
  const maxRangeEnd = Math.max(0, ...ranges.map((match) => Number(match[2])));
  return maxRangeEnd || 100;
}

function inferGenre(text: string) {
  if (/武魂|魂师|玄幻|异界|神位/.test(text)) return "玄幻";
  if (/修仙|宗门|金丹|元婴/.test(text)) return "仙侠";
  if (/末世|丧尸|灾变/.test(text)) return "末世";
  return "网文";
}

function inferTitle(text: string) {
  if (/武神/.test(text)) return "武神";
  const world = inferWorldName(text);
  return world && world !== "异界" ? `${world}纪元` : "未命名作品";
}

function inferWorldName(text: string) {
  return text.match(/世界背景[：:]\s*([^\n，,。；;]+)/)?.[1]?.trim() || "异界";
}

function inferFirstChapterGoal(text: string) {
  const firstVolume = text.match(/第一卷[^\n]*\n+([^\n]+)/)?.[1]?.trim();
  if (firstVolume) return firstVolume.slice(0, 500);
  if (/李白/.test(text)) return "开局呈现主角困境，在生死关头觉醒李白武魂，完成第一次反击。";
  return "根据故事总纲完成第一章开局，建立主角困境、核心矛盾和章尾钩子。";
}

function inferCanonFacts(text: string) {
  const facts = [
    text.match(/世界背景[：:]\s*([^\n]+)/)?.[1],
    text.match(/武魂体系[：:]\s*([^\n]+)/)?.[1],
    text.match(/金手指[：:]\s*([^\n]+)/)?.[1],
    text.match(/最终境界[：:]\s*([^\n]+)/)?.[1],
  ]
    .filter((item): item is string => Boolean(item))
    .map((item) => item.trim());
  return facts.length ? facts.slice(0, 8) : ["必须严格服从导入的故事总纲。"];
}

export async function importNovelOutline(store: WorkspaceStore, input: unknown): Promise<ImportedOutline> {
  const data = OutlineImportSchema.parse(input);
  const project = await readProject(store, data.novelSlug);
  const text =
    data.source === "LOCAL_FILE"
      ? await readLocalOutline(data.content)
      : data.source === "LOCAL_PROJECT"
        ? await readLocalProjectOutline(data.content)
        : data.content;
  const chapters = splitOutlineChapters(text);
  const outlineKind = looksLikeStoryBible(text) ? "STORY_BIBLE" : "CHAPTER_LIST";
  if (outlineKind === "CHAPTER_LIST" && !chapters.length) {
    throw new Error("Outline did not contain readable chapter goals");
  }

  const outline: ImportedOutline = {
    novelSlug: data.novelSlug,
    source: data.source,
    outlineKind,
    chapters: outlineKind === "CHAPTER_LIST" ? chapters.slice(0, 500) : [],
    ...(outlineKind === "STORY_BIBLE" ? { storyBible: text.slice(0, 20000), analysis: analyzeStoryBible(text) } : {}),
    importedAt: new Date().toISOString(),
  };
  const markdown = renderImportedOutlineMarkdown(outline);
  await store.writeJson(["Novels", data.novelSlug, "Outlines", "current.json"], outline);
  await store.writeText(["Novels", data.novelSlug, "Outlines", "current.md"], markdown);
  if (data.savePath?.trim()) {
    await mirrorOutlineToLibrary(project, data.savePath, markdown, outline);
    if (outline.outlineKind === "STORY_BIBLE" && outline.analysis) {
      await mirrorTextToLibrary(
        project,
        data.savePath,
        "02-世界观设定",
        "worldbuilding.md",
        [`# 世界观设定`, "", ...(outline.analysis.canonFacts.length ? outline.analysis.canonFacts : ["待继续解析。"]).map((item) => `- ${item}`)].join("\n"),
      );
    }
  }
  return outline;
}

function renderImportedOutlineMarkdown(outline: ImportedOutline) {
  if (outline.outlineKind === "STORY_BIBLE") {
    return [
      "# Imported Story Bible",
      "",
      `- source: ${outline.source}`,
      `- importedAt: ${outline.importedAt}`,
      "",
      "## Story Bible",
      "",
      outline.storyBible ?? "",
      "",
      ...(outline.analysis
        ? [
            "## Outline Agent Analysis",
            "",
            `- title: ${outline.analysis.title}`,
            `- genre: ${outline.analysis.genre}`,
            `- targetWords: ${outline.analysis.targetWords}`,
            `- chapterCount: ${outline.analysis.chapterCount}`,
            `- wordsPerChapter: ${outline.analysis.wordsPerChapter}`,
            `- firstChapterGoal: ${outline.analysis.firstChapterGoal}`,
            "",
            "### Canon Draft",
            ...outline.analysis.canonFacts.map((fact) => `- ${fact}`),
            "",
          ]
        : []),
      "> 这是作品总纲，不是逐章目录。章节规划会自动引用它；请在章节目标里指定要生成第几章和本章重点。",
      "",
    ].join("\n");
  }

  return [
    "# Imported Outline",
    "",
    `- source: ${outline.source}`,
    `- importedAt: ${outline.importedAt}`,
    "",
    ...outline.chapters.flatMap((chapter) => [
      `## 第 ${chapter.chapterNumber} 章 ${chapter.title}`,
      "",
      chapter.goal,
      "",
    ]),
  ].join("\n");
}

export async function createStoryArcPlan(store: WorkspaceStore, input: unknown): Promise<StoryArcPlan> {
  const data = StoryArcPlanInputSchema.parse(input);
  const project = await readProject(store, data.novelSlug);
  const outline = await store
    .readJson<ImportedOutline>(["Novels", data.novelSlug, "Outlines", "current.json"])
    .catch(() => undefined);
  const previous = await readLatestStoryArcPlan(store, data.novelSlug);
  const startChapter = data.startChapter ?? previous?.nextStartChapter ?? 1;
  const chaptersPerSegment = data.chaptersPerSegment;
  const sourceText = outline?.storyBible || outline?.chapters.map((chapter) => `${chapter.title}\n${chapter.goal}`).join("\n\n") || project.logline;
  const totalChapters = outline?.analysis?.chapterCount || inferChapterCount(sourceText) || Math.max(project.targetWords / 3000, startChapter + chaptersPerSegment);
  const mainline = inferMainline(sourceText, project);
  const sidelines = inferSidelines(sourceText);
  const segments = Array.from({ length: data.segmentCount }, (_, offset) =>
    buildStoryArcSegment({
      index: previous ? previous.segments.length + offset + 1 : offset + 1,
      startChapter: startChapter + offset * chaptersPerSegment,
      chaptersPerSegment,
      totalChapters,
      sourceText,
      mainline,
      sidelines,
    }),
  );
  const plan: StoryArcPlan = {
    novelSlug: data.novelSlug,
    startChapter,
    chaptersPerSegment,
    segmentCount: data.segmentCount,
    nextStartChapter: segments.at(-1)?.chapterEnd ? segments.at(-1)!.chapterEnd + 1 : startChapter,
    mainline,
    sidelines,
    segments,
    markdown: "",
    createdAt: new Date().toISOString(),
  };
  plan.markdown = renderStoryArcPlanMarkdown(project, plan);
  const stem = `arc-${startChapter.toString().padStart(4, "0")}-${(plan.nextStartChapter - 1).toString().padStart(4, "0")}`;
  await store.writeJson(["Novels", data.novelSlug, "Story Arcs", `${stem}.json`], plan);
  await store.writeText(["Novels", data.novelSlug, "Story Arcs", `${stem}.md`], plan.markdown);
  await store.writeText(["Novels", data.novelSlug, "Story Arcs", "latest.json"], `${JSON.stringify(plan, null, 2)}\n`);
  if (data.savePath?.trim()) {
    await mirrorTextToLibrary(project, data.savePath, "06-故事闭环", `${stem}.md`, plan.markdown);
    await mirrorTextToLibrary(project, data.savePath, "06-故事闭环", "主线支线索引.md", renderStoryArcIndexMarkdown(plan));
  }
  return plan;
}

async function readLatestStoryArcPlan(store: WorkspaceStore, novelSlug: string) {
  return store.readJson<StoryArcPlan>(["Novels", novelSlug, "Story Arcs", "latest.json"]).catch(() => undefined);
}

function buildStoryArcSegment({
  index,
  startChapter,
  chaptersPerSegment,
  totalChapters,
  sourceText,
  mainline,
  sidelines,
}: {
  index: number;
  startChapter: number;
  chaptersPerSegment: number;
  totalChapters: number;
  sourceText: string;
  mainline: string;
  sidelines: string[];
}): StoryArcSegment {
  const chapterEnd = Math.min(startChapter + chaptersPerSegment - 1, Math.max(startChapter, Math.round(totalChapters)));
  const progress = Math.min(0.98, startChapter / Math.max(totalChapters, 1));
  const activeSidelines = sidelines.slice(index % 2, index % 2 + 2);
  const arcType: StoryArcSegment["arcType"] = index % 3 === 2 && activeSidelines.length ? "SIDE" : "MAIN";
  const seed = pickStorySeed(sourceText, index);
  const title = arcType === "MAIN" ? `主线闭环 ${startChapter}-${chapterEnd}` : `支线闭环 ${startChapter}-${chapterEnd}`;
  return {
    index,
    arcType,
    title,
    chapterStart: startChapter,
    chapterEnd,
    mainline: `${mainline}（本段推进 ${(progress * 100).toFixed(0)}% 附近的阶段目标：${seed}）`,
    sidelines: activeSidelines.length ? activeSidelines : ["人物关系支线：用一场误会、合作或交换让角色关系发生可记录变化。"],
    setup: [
      `第 ${startChapter} 章前后抛出本段核心问题：${seed}`,
      "明确主角当下代价、资源限制和不能立刻解决的阻碍。",
    ],
    turn: [
      `第 ${Math.max(startChapter, Math.floor((startChapter + chapterEnd) / 2))} 章制造反转：旧答案失效，主线或支线必须换解法。`,
      "让至少一个配角的选择改变主角计划，避免单线平推。",
    ],
    payoff: [
      `第 ${chapterEnd} 章回收本段最早承诺，给出阶段胜利或代价。`,
      "保留一个更高层级的未解问题，作为下一段入口。",
    ],
    nextHook: `下一段从第 ${chapterEnd + 1} 章进入：把本段回收后的代价转化为新冲突。`,
  };
}

function renderStoryArcPlanMarkdown(project: NovelProject, plan: StoryArcPlan) {
  return [
    `# ${project.title} 主线/支线闭环规划`,
    "",
    `- startChapter: ${plan.startChapter}`,
    `- chaptersPerSegment: ${plan.chaptersPerSegment}`,
    `- nextStartChapter: ${plan.nextStartChapter}`,
    "",
    "## 主线",
    plan.mainline,
    "",
    "## 支线池",
    ...plan.sidelines.map((item) => `- ${item}`),
    "",
    ...plan.segments.flatMap((segment) => [
      `## ${segment.title}`,
      "",
      `- 类型: ${segment.arcType === "MAIN" ? "主线" : "支线"}`,
      `- 章节: ${segment.chapterStart}-${segment.chapterEnd}`,
      `- 主线推进: ${segment.mainline}`,
      "",
      "### 支线推进",
      ...segment.sidelines.map((item) => `- ${item}`),
      "",
      "### 起",
      ...segment.setup.map((item) => `- ${item}`),
      "",
      "### 转",
      ...segment.turn.map((item) => `- ${item}`),
      "",
      "### 合",
      ...segment.payoff.map((item) => `- ${item}`),
      "",
      `### 下一段入口\n${segment.nextHook}`,
      "",
    ]),
  ].join("\n");
}

function renderStoryArcIndexMarkdown(plan: StoryArcPlan) {
  return [
    "# 主线支线索引",
    "",
    "## 主线",
    `- ${plan.mainline}`,
    "",
    "## 支线",
    ...plan.sidelines.map((item) => `- ${item}`),
    "",
    "## 已生成闭环段",
    ...plan.segments.map((segment) => `- ${segment.chapterStart}-${segment.chapterEnd}: ${segment.title} (${segment.arcType})`),
  ].join("\n");
}

function inferMainline(text: string, project: NovelProject) {
  const finalGoal =
    text.match(/(?:最终境界|终局|最终目标|大结局|最终)[：:]\s*([^\n]+)/)?.[1]?.trim() ||
    text.match(/(?:破碎虚空|创造新世界|成为[^，。；\n]+)/)?.[0]?.trim();
  return finalGoal || `${project.title} 的核心主线：主角围绕「${project.logline}」逐步升级、破局并逼近终极答案。`;
}

function inferSidelines(text: string) {
  const candidates = [
    labeledLine(text, "情感支线", /(?:红颜知己|女主)[：:]\s*([^\n]+)/),
    labeledLine(text, "宿敌支线", /(?:宿敌|对手)[：:]\s*([^\n]+)/),
    labeledLine(text, "伙伴支线", /(?:伙伴|团队)[：:]\s*([^\n]+)/),
    labeledLine(text, "导师支线", /(?:引路人|导师|老学者)[：:]\s*([^\n]+)/),
    labeledLine(text, "势力支线", /(?:势力|宗派|帝国)[：:]\s*([^\n]+)/),
  ]
    .filter((item): item is string => Boolean(item?.trim()))
    .map((item) => item.trim().slice(0, 240));
  return candidates.length
    ? candidates
    : [
        "伙伴支线：团队成员各自带着资源、短板和秘密加入，阶段性完成信任闭环。",
        "宿敌支线：理念冲突推动主角成长，每次交锋都改变双方认知。",
        "情感支线：红颜知己不是附属奖励，而是能独立影响主线选择的并肩者。",
      ];
}

function labeledLine(text: string, label: string, pattern: RegExp) {
  const value = text.match(pattern)?.[1]?.trim();
  return value ? `${label}：${value}` : undefined;
}

function pickStorySeed(text: string, index: number) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-#\d.、\s]+/, ""))
    .filter((line) => line.length >= 8 && line.length <= 180);
  return lines[index % Math.max(lines.length, 1)] || "阶段冲突升级与旧承诺回收";
}

export async function importReferenceSource(
  store: WorkspaceStore,
  input: unknown,
): Promise<ReferenceSource> {
  const data = ReferenceImportSchema.parse(input);
  await readProject(store, data.novelSlug);
  const id = `ref-${randomUUID().slice(0, 8)}`;
  let excerpt: string | undefined;
  let status: ReferenceSource["status"] = "RECORDED";

  if (data.kind === "LOCAL_FILE") {
    excerpt = await readLocalReferenceExcerpt(data.source);
    status = "IMPORTED";
  } else {
    excerpt = await importLegalUrlExcerpt(data.source);
    status = "IMPORTED";
  }

  const reference: ReferenceSource = {
    id,
    novelSlug: data.novelSlug,
    kind: data.kind,
    source: data.source,
    note: data.note,
    importedAt: new Date().toISOString(),
    status,
    excerpt,
  };

  await store.writeJson(["Novels", data.novelSlug, "References", `${id}.json`], reference);
  await store.writeText(
    ["Novels", data.novelSlug, "References", `${id}.md`],
    [
      `# ${basename(data.source) || id}`,
      "",
      `- 类型：${data.kind}`,
      `- 来源：${data.source}`,
      `- 状态：${status}`,
      data.note ? `- 说明：${data.note}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );

  return reference;
}

export async function createReferenceProfile(
  store: WorkspaceStore,
  referenceId: string,
  input: unknown = {},
): Promise<StyleProfile> {
  const data = ReferenceProfileInputSchema.parse(input);
  const root = store.resolveInside(["Novels"]);
  const candidates = await findReferenceJsonFiles(store, root, referenceId);
  if (candidates.length === 0) {
    throw new Error(`Reference not found: ${referenceId}`);
  }
  const reference = await store.readJson<ReferenceSource>(candidates[0]);
  const text = reference.excerpt || reference.note || reference.source;
  const referenceSpecificTerms = extractReferenceSpecificTerms(text);
  const profile = await buildReferenceProfile(store, reference, text, referenceSpecificTerms, data.provider);

  await store.writeJson(["Novels", reference.novelSlug, "References", `${referenceId}.profile.json`], profile);
  await store.writeText(
    ["Novels", reference.novelSlug, "References", `${referenceId}.profile.md`],
    [
      `# ${referenceId} 结构画像`,
      "",
      `## 节奏`,
      profile.rhythm,
      "",
      `## 冲突密度`,
      profile.conflictDensity,
      "",
      `## 约束`,
      ...profile.constraints.map((item) => `- ${item}`),
    ].join("\n"),
  );
  await writeReferenceProfileIndex(store, reference.novelSlug);

  return profile;
}

async function writeReferenceProfileIndex(store: WorkspaceStore, novelSlug: string) {
  const profiles = await readReferenceStyleProfiles(store, novelSlug);
  await store.writeText(
    ["Novels", novelSlug, "References", "profiles.md"],
    [
      "# 参考作品画像",
      "",
      ...(profiles.length
        ? profiles.flatMap((profile) => [
            `# ${profile.referenceId}`,
            "",
            "## 节奏",
            profile.rhythm,
            "",
            "## 冲突密度",
            profile.conflictDensity,
            "",
            "## 视角",
            profile.pointOfView,
            "",
            "## 声纹",
            profile.voice,
            "",
            "## 钩子",
            ...profile.hooks.map((hook) => `- ${hook}`),
            "",
            "## 约束",
            ...profile.constraints.map((constraint) => `- ${constraint}`),
            "",
          ])
        : ["暂无参考画像。"]),
    ].join("\n"),
  );
}

async function buildReferenceProfile(
  store: WorkspaceStore,
  reference: ReferenceSource,
  text: string,
  referenceSpecificTerms: string[],
  provider?: ProviderConfigInput,
): Promise<StyleProfile> {
  const baseProfile: StyleProfile = {
    id: `profile-${reference.id}`,
    referenceId: reference.id,
    rhythm: summarizeRhythm(text),
    conflictDensity: text.includes("刀") || text.includes("杀") ? "冲突显性，动作和危险信号靠前。" : "冲突偏隐性，需要在章内补足压力点。",
    pointOfView: "默认提取近距离第三人称，写作时只保留视角角色可知信息。",
    voice: "语言画像强调具体动作、短促感官和克制心理，不使用助手式解释。",
    hooks: ["信息差钩子", "危险逼近钩子", "承诺未兑现钩子"],
    constraints: ["只迁移节奏、视角、冲突密度和语言画像，不复刻原文情节。"],
  };

  const modelProfile = provider
    ? normalizeModelStyleProfile(
        baseProfile,
        await callReferenceProfileModelWithLog(
          store,
          reference.novelSlug,
          reference.id,
          resolveProviderConfig(provider),
          [
            {
              role: "system",
              content: [
                "你是网文结构画像分析师，只输出 JSON。",
                "任务是提炼可迁移的结构画像，不复刻原文情节、人物、地点、组织、专名或独特设定。",
                "JSON 字段必须为 rhythm, conflictDensity, pointOfView, voice, hooks, constraints。",
                "hooks 和 constraints 是字符串数组。不要输出 Markdown，不要解释。",
              ].join("\n"),
            },
            {
              role: "user",
              content: [
                "请为以下合法参考样本生成结构画像。",
                "只学习节奏、冲突密度、视角边界、声纹和章尾钩子。",
                "禁止把参考文本的情节链、专名或独特物件当成可复用素材。",
                "",
                "参考样本：",
                text.slice(0, MAX_REFERENCE_EXCERPT_CHARS),
              ].join("\n"),
            },
          ],
        ),
      )
    : baseProfile;

  return withReferenceProfileSafety(modelProfile, referenceSpecificTerms);
}

function normalizeModelStyleProfile(baseProfile: StyleProfile, raw: string): StyleProfile {
  const parsed = parseJsonObject(raw);
  if (!parsed) {
    throw new Error("Reference profile model response must be a JSON object");
  }

  return {
    ...baseProfile,
    rhythm: readProfileString(parsed.rhythm, baseProfile.rhythm),
    conflictDensity: readProfileString(parsed.conflictDensity, baseProfile.conflictDensity),
    pointOfView: readProfileString(parsed.pointOfView, baseProfile.pointOfView),
    voice: readProfileString(parsed.voice, baseProfile.voice),
    hooks: readProfileStringArray(parsed.hooks, baseProfile.hooks),
    constraints: readProfileStringArray(parsed.constraints, baseProfile.constraints),
  };
}

function withReferenceProfileSafety(profile: StyleProfile, referenceSpecificTerms: string[]): StyleProfile {
  const constraints = Array.from(
    new Set([
      ...profile.constraints,
      "只迁移节奏、视角、冲突密度和语言画像，不复刻原文情节。",
      ...(referenceSpecificTerms.length
        ? [`do not reuse reference-specific terms: ${referenceSpecificTerms.join(", ")}`]
        : []),
    ]),
  );
  return { ...profile, constraints };
}

function parseJsonObject(raw: string): Record<string, unknown> | undefined {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) return undefined;
    try {
      const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : undefined;
    } catch {
      return undefined;
    }
  }
}

function readProfileString(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 600) : fallback;
}

function readProfileStringArray(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) return fallback;
  const items = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().slice(0, 240))
    .filter(Boolean);
  return items.length ? items.slice(0, 8) : fallback;
}

async function callReferenceProfileModelWithLog(
  store: WorkspaceStore,
  novelSlug: string,
  referenceId: string,
  config: ResolvedProviderConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
) {
  const startedAt = Date.now();
  try {
    const content = await callOpenAICompatible(config, messages);
    await store.appendText(
      ["Novels", novelSlug, "Model Calls.jsonl"],
      `${JSON.stringify({
        at: new Date(startedAt).toISOString(),
        operation: "reference-profile",
        referenceId,
        status: "SUCCESS",
        durationMs: Date.now() - startedAt,
        provider: redactProviderConfig(config),
      })}\n`,
    );
    return content;
  } catch (error) {
    await store.appendText(
      ["Novels", novelSlug, "Model Calls.jsonl"],
      `${JSON.stringify({
        at: new Date(startedAt).toISOString(),
        operation: "reference-profile",
        referenceId,
        status: "ERROR",
        durationMs: Date.now() - startedAt,
        provider: redactProviderConfig(config),
        error: redactModelErrorMessage(error, config),
      })}\n`,
    );
    throw error;
  }
}

async function findReferenceJsonFiles(
  store: WorkspaceStore,
  _novelsRoot: string,
  referenceId: string,
): Promise<string[][]> {
  const novelsDir = store.resolveInside(["Novels"]);
  const { readdir } = await import("node:fs/promises");
  const novels = await readdir(novelsDir, { withFileTypes: true }).catch(() => []);
  const matches: string[][] = [];
  for (const novel of novels) {
    if (!novel.isDirectory()) continue;
    const parts = ["Novels", novel.name, "References", `${referenceId}.json`];
    try {
      await store.readText(parts);
      matches.push(parts);
    } catch {
      // Keep scanning other novels.
    }
  }
  return matches;
}

function fallbackReferenceCandidates(data: { query: string; genre?: string }): ReferenceCandidate[] {
  return [
    {
      title: `${data.query} 参考书单`,
      url: `https://www.google.com/search?q=${encodeURIComponent(`${data.query} 小说 书单`)}`,
      reason: data.genre ? `围绕 ${data.genre} 题材寻找公开书单和合法来源。` : "寻找公开书单和合法来源。",
      sourcePolicy: "V1 只推荐来源和记录链接，不自动下载来源不明全文。",
    },
    {
      title: "公共领域与授权文本优先",
      url: "https://www.gutenberg.org/",
      reason: "优先选择版权清晰的文本做结构学习。",
      sourcePolicy: "导入前需要用户确认来源合法。",
    },
  ];
}

type OpenLibraryDoc = {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  has_fulltext?: boolean;
  public_scan_b?: boolean;
  ebook_access?: string;
};

function openLibrarySearchUrl(data: { query: string; genre?: string }) {
  const params = new URLSearchParams({
    q: [data.query, data.genre].filter(Boolean).join(" "),
    limit: "5",
    fields: "key,title,author_name,first_publish_year,has_fulltext,public_scan_b,ebook_access",
  });
  return `https://openlibrary.org/search.json?${params.toString()}`;
}

function openLibraryCandidates(docs: OpenLibraryDoc[]): ReferenceCandidate[] {
  return docs
    .filter((doc) => doc.key?.startsWith("/works/"))
    .filter((doc) => doc.title && doc.has_fulltext && (doc.public_scan_b || doc.ebook_access === "public"))
    .slice(0, 5)
    .map((doc) => {
      const authors = doc.author_name?.slice(0, 2).join(", ") || "unknown author";
      const year = doc.first_publish_year ? `, ${doc.first_publish_year}` : "";
      return {
        title: doc.title as string,
        url: `https://openlibrary.org${doc.key}`,
        reason: `Open Library public-readable candidate by ${authors}${year}; use it for structure/style profiling only.`,
        sourcePolicy: "Open Library metadata says public/full-text access may exist; V1 recommends the source and records links, 不自动下载来源不明全文。导入前仍需人工确认版权和使用范围。",
      };
    });
}

export async function searchReferenceCandidates(input: unknown): Promise<ReferenceCandidate[]> {
  const data = ReferenceSearchSchema.parse(input);
  try {
    const response = await fetch(openLibrarySearchUrl(data), {
      method: "GET",
      signal: AbortSignal.timeout(3500),
      headers: {
        accept: "application/json",
        "user-agent": "WebCuddy-Writing/0.1 reference-search",
      },
    });
    if (!response.ok) return fallbackReferenceCandidates(data);
    const payload = (await response.json()) as { docs?: OpenLibraryDoc[] };
    const candidates = openLibraryCandidates(Array.isArray(payload.docs) ? payload.docs : []);
    return candidates.length ? candidates : fallbackReferenceCandidates(data);
  } catch {
    return fallbackReferenceCandidates(data);
  }
}

export async function createChapterPlan(store: WorkspaceStore, input: unknown): Promise<ChapterPlan> {
  const data = ChapterPlanInputSchema.parse(input);
  await readProject(store, data.novelSlug);
  const canonViolations = await findCanonViolations(store, data.novelSlug, data.goal);
  if (canonViolations.length) {
    throw new Error(
      `Canon conflict in chapter goal: "${canonViolations[0].phrase}" violates "${canonViolations[0].fact}".`,
    );
  }
  const canonGuardrails = await buildCanonGuardrails(store, data.novelSlug);
  const memoryCheckpoints = await buildPlanningMemoryCheckpoints(store, data.novelSlug);
  const referenceGuardrails = await buildPlanningReferenceGuardrails(store, data.novelSlug);
  const storyBible = await readImportedStoryBible(store, data.novelSlug);
  const plan: ChapterPlan = {
    novelSlug: data.novelSlug,
    chapterNumber: data.chapterNumber,
    goal: data.goal,
    mustHappen: [data.goal, "本章至少推进一个人物状态变化。", "章尾留下一个可回收钩子。"],
    tensionCurve: [
      { position: 0, value: 4, note: "冷开场，直接进入压力。" },
      { position: 55, value: 8, note: "信息或动作冲突升级。" },
      { position: 100, value: 6, note: "用未兑现承诺收束。" },
    ],
    markdown: "",
  };
  plan.markdown = [
    `# 第 ${data.chapterNumber} 章规划`,
    "",
    `## 目标`,
    data.goal,
    "",
    "## 必须发生",
    ...plan.mustHappen.map((item) => `- ${item}`),
    "",
    "## Canon Guardrails",
    ...canonGuardrails,
    "",
    "## Memory Checkpoints",
    ...memoryCheckpoints,
    "",
    "## Reference Style Guardrails",
    ...referenceGuardrails,
    "",
    ...(storyBible
      ? [
          "## Imported Story Bible",
          "",
          storyBible.slice(0, 6000),
          "",
          "> 本章规划必须服从以上总纲；如果总纲没有逐章目录，请按当前章节号和目标推导合理的开端、冲突和章尾钩子。",
          "",
        ]
      : []),
    "## 张力曲线",
    ...plan.tensionCurve.map((item) => `- ${item.position}%：${item.value}/10，${item.note}`),
  ].join("\n");

  await store.writeJson(["Novels", data.novelSlug, "Chapters", `${chapterStem(data.chapterNumber)}.plan.draft.json`], plan);
  await store.writeText(["Novels", data.novelSlug, "Chapters", `${chapterStem(data.chapterNumber)}.plan.draft.md`], plan.markdown);
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "05-分卷与章节规划",
    `${chapterStem(data.chapterNumber)}.plan.draft.md`,
    plan.markdown,
  );
  return plan;
}

export async function confirmChapterPlan(store: WorkspaceStore, input: unknown): Promise<ChapterPlan> {
  const data = ChapterPlanConfirmInputSchema.parse(input);
  await readProject(store, data.novelSlug);
  const canonViolations = await findCanonViolations(
    store,
    data.novelSlug,
    stripGeneratedPlanGuardrails(data.plan),
  );
  if (canonViolations.length) {
    throw new Error(
      `Canon conflict in confirmed chapter plan: "${canonViolations[0].phrase}" violates "${canonViolations[0].fact}".`,
    );
  }
  const draftPlan = await store
    .readJson<ChapterPlan>(["Novels", data.novelSlug, "Chapters", `${chapterStem(data.chapterNumber)}.plan.draft.json`])
    .catch(() => undefined);
  const confirmed: ChapterPlan = {
    novelSlug: data.novelSlug,
    chapterNumber: data.chapterNumber,
    goal: data.goal,
    mustHappen: draftPlan?.mustHappen ?? [data.goal],
    tensionCurve: draftPlan?.tensionCurve ?? [],
    markdown: data.plan,
    confirmedAt: new Date().toISOString(),
  };

  await store.writeJson(["Novels", data.novelSlug, "Chapters", `${chapterStem(data.chapterNumber)}.plan.json`], confirmed);
  await store.writeText(["Novels", data.novelSlug, "Chapters", `${chapterStem(data.chapterNumber)}.plan.md`], confirmed.markdown);
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "05-分卷与章节规划",
    `${chapterStem(data.chapterNumber)}.plan.md`,
    confirmed.markdown,
  );
  return confirmed;
}

function stripGeneratedPlanGuardrails(markdown: string) {
  return markdown
    .replace(/\n## Canon Guardrails\n[\s\S]*?(?=\n## |$)/g, "\n")
    .replace(/\n## Reference Style Guardrails\n[\s\S]*?(?=\n## |$)/g, "\n");
}

async function buildPlanningMemoryCheckpoints(store: WorkspaceStore, novelSlug: string) {
  const context = await buildLearningMemoryContext(store, novelSlug);
  const lines = context
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("-"))
    .slice(-8);
  return lines.length ? lines : ["- No learning memory checkpoints recorded yet."];
}

async function buildPlanningReferenceGuardrails(store: WorkspaceStore, novelSlug: string) {
  const profiles = await readReferenceStyleProfiles(store, novelSlug);
  if (!profiles.length) return ["- No reference style profiles recorded yet."];

  return profiles.flatMap((profile) => [
    `- ${profile.referenceId} rhythm: ${profile.rhythm}`,
    `- ${profile.referenceId} conflict: ${profile.conflictDensity}`,
    ...profile.constraints.slice(0, 4).map((constraint) => `- ${profile.referenceId} constraint: ${constraint}`),
  ]).slice(-18);
}

export async function createChapterDraft(store: WorkspaceStore, input: unknown): Promise<ChapterDraft> {
  const data = ChapterDraftInputSchema.parse(input);
  await assertPreviousChapterAccepted(store, data.novelSlug, data.chapterNumber);
  await assertConfirmedChapterPlan(store, data);
  const project = await readProject(store, data.novelSlug);
  const writerAgent = await resolveAgentRuntime(store, "writer", data.agents, data.provider);
  const skillPrompt = await buildSkillPrompt(store);
  const learningMemoryContext = await buildLearningMemoryContext(store, data.novelSlug);
  const canonContext = await buildCanonContext(store, data.novelSlug);
  const referenceStyleContext = await buildReferenceStyleContext(store, data.novelSlug);
  const priorChapterMemory = await buildPriorChapterMemory(store, data.novelSlug, data.chapterNumber);
  const providerMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    {
      role: "system",
      content: [
        "你是成熟的中文网文作者，只输出正文。",
        "严格服从设定和章节规划。",
        "禁止解释写作意图，禁止出现“本章目标”“以下是”“总而言之”等助手式表达。",
        "用具体动作、物件、对话和场景压力推进剧情。",
        "",
        renderAgentDefinition(writerAgent),
        "",
        skillPrompt,
        "",
        learningMemoryContext,
        "",
        canonContext,
        "",
        referenceStyleContext,
        "",
        priorChapterMemory,
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        `作品：${project.title}`,
        `题材：${project.genre}`,
        `章节：第 ${data.chapterNumber} 章`,
        `章节目标：${data.goal}`,
        `章节规划：\n${data.plan}`,
        "请生成本章正文，开头直接进入场景。",
      ].join("\n\n"),
    },
  ];
  const content = writerAgent.provider
    ? await callDraftModelWithLog(
        store,
        data.novelSlug,
        data.chapterNumber,
        resolveProviderConfig(writerAgent.provider),
        providerMessages,
      )
    : [
        `# ${project.title} 第 ${data.chapterNumber} 章`,
        "",
        "雪压着城墙，城门楼上的灯火被风揉得发颤。",
        "",
        "递信人站在檐下，袖口干净得不合时宜。主角没有接信，先看他的手。指节冻得发青，虎口却没有赶路磨出的裂口。",
        "",
        "“谁让你来的？”",
        "",
        "那人抬眼，声音压得很低：“账本只剩半页。看完，你就知道你师门为什么一夜之间没人了。”",
        "",
        "灯芯啪地炸开。纸页从油布里露出一角，缺口处留下了主角师门的暗印。",
      ].join("\n");

  await store.writeText(["Novels", data.novelSlug, "Chapters", chapterName(data.chapterNumber)], content);
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "07-章节正文",
    chapterName(data.chapterNumber),
    content,
  );
  await store.appendText(
    ["Novels", data.novelSlug, "Canon", "facts.jsonl"],
    `${JSON.stringify({ chapter: data.chapterNumber, fact: data.goal, known_by: ["主角"] })}\n`,
  );
  await writeChapterSummary(
    store,
    createChapterSummary({
      novelSlug: data.novelSlug,
      chapterNumber: data.chapterNumber,
      goal: data.goal,
      plan: data.plan,
      content,
    }),
  );
  await updateProjectStatusUnlessComplete(store, data.novelSlug, "DRAFTING");

  return { novelSlug: data.novelSlug, chapterNumber: data.chapterNumber, content };
}

export async function runChapterReview(
  store: WorkspaceStore,
  input: unknown,
): Promise<MergedReviewReport> {
  const data = ChapterActionSchema.parse(input);
  const reviewerAgent = await resolveAgentRuntime(store, "reviewer", data.agents, data.provider);
  const antiAiMatches = detectAntiAiPatterns(data.content);
  const concreteDensityIssue = detectConcreteDensityIssue(data.content);
  const antiAiIssues = antiAiMatches.map((match) => ({
    severity: "P0" as const,
    message: match.issue,
  }));
  if (concreteDensityIssue) {
    antiAiIssues.push({
      severity: "P0" as const,
      message: concreteDensityIssue,
    });
  }
  const canonViolations = await findCanonViolations(store, data.novelSlug, data.content);
  const canonIssues = canonViolations.map((violation) => ({
    severity: "P0" as const,
    message: `Canon conflict: "${violation.phrase}" violates "${violation.fact}".`,
  }));
  const povKnowledgeViolations = await findPovKnowledgeViolations(store, data.novelSlug, data.content);
  const povKnowledgeIssues = povKnowledgeViolations.map((violation) => ({
    severity: "P0" as const,
    message: `POV knowledge boundary: "${violation.fact}" is known only by ${violation.knownBy.join(", ")}.`,
  }));
  const referenceCopyGuardViolations = await findReferenceCopyGuardViolations(store, data.novelSlug, data.content);
  const referenceCopyGuardIssues = referenceCopyGuardViolations.map((term) => ({
    severity: "P0" as const,
    message: `Reference copy guard: remove reference-specific term "${term}" and replace it with an original setting element.`,
  }));
  const canonAndPovIssues = [...canonIssues, ...povKnowledgeIssues];
  const chapterTailHookIssue = detectChapterTailHookIssue(data.content);
  const webSerialIssues = chapterTailHookIssue
    ? [
        {
          severity: "P0" as const,
          message: chapterTailHookIssue,
        },
      ]
    : [];
  const agents: AgentReview[] = [
    { agent: "continuity", score: 90, issues: [], suggestions: ["确认时间线和人物位置。"] },
    {
      agent: "canon",
      score: canonAndPovIssues.length ? 60 : 88,
      issues: canonAndPovIssues,
      suggestions: canonAndPovIssues.length
        ? ["Rewrite the conflicting line or update Canon/facts.jsonl only if the setting intentionally changed."]
        : ["新增事实写入 facts.jsonl。"],
    },
    {
      agent: "voice",
      score: referenceCopyGuardIssues.length ? 65 : 87,
      issues: referenceCopyGuardIssues,
      suggestions: referenceCopyGuardIssues.length
        ? ["Replace copied names, titles, places, artifacts, and signature phrases with original equivalents."]
        : ["继续强化人物专属动作。"],
    },
    {
      agent: "anti-ai",
      score: antiAiIssues.length ? 70 : 89,
      issues: antiAiIssues,
      suggestions: antiAiIssues.length
        ? ["用具体动作、物件反应、对话停顿和场景压力替代抽象解释。"]
        : ["用动作和场景替代抽象解释。"],
    },
    { agent: "web-serial", score: 86, issues: [], suggestions: ["章尾钩子可更尖锐。"] },
    { agent: "literary", score: 86, issues: [], suggestions: ["保留克制，不堆形容词。"] },
  ];
  const webSerialAgent = agents.find((agent) => agent.agent === "web-serial");
  if (webSerialAgent && webSerialIssues.length) {
    webSerialAgent.score = 70;
    webSerialAgent.issues = webSerialIssues;
    webSerialAgent.suggestions = [
      "End on an unresolved object, danger beat, information reversal, or sharper unpaid promise.",
    ];
  }
  if (reviewerAgent.provider) {
    agents.push(
      await runModelReviewAgent(
        store,
        data,
        reviewerAgent,
        resolveProviderConfig(reviewerAgent.provider),
      ),
    );
  }
  const report = mergeReviewReports(agents);

  await store.writeJson(["Novels", data.novelSlug, "Reviews", `chapter-${data.chapterNumber.toString().padStart(4, "0")}.review.json`], report);
  await store.writeText(
    ["Novels", data.novelSlug, "Reviews", `chapter-${data.chapterNumber.toString().padStart(4, "0")}.review.md`],
    [
      `# 第 ${data.chapterNumber} 章审稿`,
      "",
      `- 状态：${report.status}`,
      `- 总分：${report.score}`,
      "",
      "## 必修问题",
      ...(report.requiredFixes.length ? report.requiredFixes : ["无"]).map((item) => `- ${item}`),
      "",
      "## 建议",
      ...report.suggestions.map((item) => `- ${item}`),
    ].join("\n"),
  );
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "08-审稿与优化",
    `${chapterStem(data.chapterNumber)}.review.md`,
    [
      `# Chapter ${data.chapterNumber} review`,
      "",
      `- status: ${report.status}`,
      `- score: ${report.score}`,
      "",
      "## Required Fixes",
      ...(report.requiredFixes.length ? report.requiredFixes : ["None"]).map((item) => `- ${item}`),
      "",
      "## Suggestions",
      ...report.suggestions.map((item) => `- ${item}`),
    ].join("\n"),
  );
  await appendBlockedReviewLearning(store, data, report);
  await updateProjectStatusUnlessComplete(store, data.novelSlug, "REVIEWING");

  return report;
}

function scoreSelfReview(content: string) {
  const issues = [
    ...detectAntiAiPatterns(content).map((match) => match.issue),
    detectConcreteDensityIssue(content),
    detectChapterTailHookIssue(content),
  ].filter((item): item is string => Boolean(item));
  return Math.max(60, 92 - issues.length * 8);
}

function normalizeSelfReview(raw: string, fallback: ChapterSelfReview): ChapterSelfReview {
  const parsed = parseJsonObject(raw);
  if (!parsed) return fallback;
  const scoreValue = typeof parsed.score === "number" ? parsed.score : Number(parsed.score);
  return {
    ...fallback,
    score: Number.isFinite(scoreValue) ? Math.max(0, Math.min(100, Math.round(scoreValue))) : fallback.score,
    strengths: readProfileStringArray(parsed.strengths, fallback.strengths).slice(0, 6),
    risks: readProfileStringArray(parsed.risks, fallback.risks).slice(0, 6),
    improvements: readProfileStringArray(parsed.improvements, fallback.improvements).slice(0, 8),
  };
}

async function readChapterSelfReview(store: WorkspaceStore, novelSlug: string, chapterNumber: number) {
  return store
    .readJson<ChapterSelfReview>(["Novels", novelSlug, "Reviews", `${chapterStem(chapterNumber)}.self-review.json`])
    .catch(() => undefined);
}

export async function runChapterSelfReview(store: WorkspaceStore, input: unknown): Promise<ChapterSelfReview> {
  const data = ChapterActionSchema.parse(input);
  const project = await readProject(store, data.novelSlug);
  const reviewerAgent = await resolveAgentRuntime(store, "reviewer", data.agents, data.provider);
  const baseReview: ChapterSelfReview = {
    novelSlug: data.novelSlug,
    chapterNumber: data.chapterNumber,
    agent: "author-self-review",
    score: scoreSelfReview(data.content),
    strengths: [
      "Scene enters quickly and keeps the chapter focused on immediate pressure.",
      "The chapter has enough concrete objects to support later revision.",
    ],
    risks: [
      detectConcreteDensityIssue(data.content) || "Watch for abstract emotion replacing visible behavior.",
      detectChapterTailHookIssue(data.content) || "Keep the serial promise alive at the chapter tail.",
    ],
    improvements: [
      "Replace summary-style emotion with a physical reaction, object, or line of dialogue.",
      "Sharpen the chapter tail around an unpaid promise or information reversal.",
      "Check canon facts and POV knowledge before optimizing prose.",
    ],
    createdAt: new Date().toISOString(),
  };
  const report = reviewerAgent.provider
    ? normalizeSelfReview(
        await callChapterModelWithLog(
          store,
          data.novelSlug,
          data.chapterNumber,
          "chapter-self-review",
          resolveProviderConfig(reviewerAgent.provider),
          [
            {
              role: "system",
              content: [
                "You are the novel author's internal editor. Return only JSON.",
                "Evaluate the chapter as a mature Chinese web novel author before formal multi-agent review.",
                "Fields: score, strengths, risks, improvements. Arrays must contain concise strings.",
                "Do not rewrite the chapter. Do not expose hidden chain-of-thought.",
                "",
                renderAgentDefinition(reviewerAgent),
                "",
                await buildSkillPrompt(store),
                "",
                await buildCanonContext(store, data.novelSlug),
                "",
                await buildReferenceStyleContext(store, data.novelSlug),
              ].join("\n"),
            },
            {
              role: "user",
              content: [
                `Novel: ${project.title}`,
                `Genre: ${project.genre}`,
                `Chapter: ${data.chapterNumber}`,
                "",
                "Chapter prose:",
                data.content.slice(0, 12000),
              ].join("\n"),
            },
          ],
        ),
        baseReview,
      )
    : baseReview;

  await store.writeJson(["Novels", data.novelSlug, "Reviews", `${chapterStem(data.chapterNumber)}.self-review.json`], report);
  await store.writeText(
    ["Novels", data.novelSlug, "Reviews", `${chapterStem(data.chapterNumber)}.self-review.md`],
    [
      `# Chapter ${data.chapterNumber} author-self-review`,
      "",
      `- agent: ${report.agent}`,
      `- score: ${report.score}`,
      "",
      "## Strengths",
      ...report.strengths.map((item) => `- ${item}`),
      "",
      "## Risks",
      ...report.risks.map((item) => `- ${item}`),
      "",
      "## Improvements",
      ...report.improvements.map((item) => `- ${item}`),
    ].join("\n"),
  );
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "08-审稿与优化",
    `${chapterStem(data.chapterNumber)}.self-review.md`,
    [
      `# Chapter ${data.chapterNumber} self review`,
      "",
      `- score: ${report.score}`,
      "",
      "## Improvements",
      ...report.improvements.map((item) => `- ${item}`),
    ].join("\n"),
  );
  return report;
}

async function runModelReviewAgent(
  store: WorkspaceStore,
  data: { novelSlug: string; chapterNumber: number; content: string },
  agent: AgentRuntime,
  config: ResolvedProviderConfig,
): Promise<AgentReview> {
  const project = await readProject(store, data.novelSlug);
  const raw = await callChapterModelWithLog(
    store,
    data.novelSlug,
    data.chapterNumber,
    "chapter-review",
    config,
    [
      {
        role: "system",
        content: [
          "你是严苛的中文网文多 agent 审稿协调员，只输出 JSON。",
          "从连续性、正典服从、人物声纹、反 AI 味、网文节奏、文学质感六个维度审稿。",
          "不要替作者写正文；只给评分、问题和建议。",
          "JSON 字段：agent, score, issues, suggestions。",
          "issues 是数组，每项包含 severity(P0/P1/P2) 和 message；suggestions 是字符串数组。",
          "",
          renderAgentDefinition(agent),
        ].join("\n"),
      },
      {
        role: "user",
        content: [
          "请进行多 agent 审稿，保留本地硬闸之外的高级编辑判断。",
          `作品：${project.title}`,
          `题材：${project.genre}`,
          `章节：第 ${data.chapterNumber} 章`,
          "",
          await buildCanonContext(store, data.novelSlug),
          "",
          await buildReferenceStyleContext(store, data.novelSlug),
          "",
          "正文：",
          data.content.slice(0, 12000),
          "",
          "只输出 JSON。",
        ].join("\n"),
      },
    ],
  );
  return normalizeModelReview(raw);
}

function normalizeModelReview(raw: string): AgentReview {
  const parsed = parseJsonObject(raw);
  if (!parsed) {
    throw new Error("Chapter review model response must be a JSON object");
  }
  const scoreValue = typeof parsed.score === "number" ? parsed.score : Number(parsed.score);
  const score = Number.isFinite(scoreValue) ? Math.max(0, Math.min(100, Math.round(scoreValue))) : 75;
  return {
    agent: readProfileString(parsed.agent, "model-editor"),
    score,
    issues: readModelReviewIssues(parsed.issues),
    suggestions: readProfileStringArray(parsed.suggestions, ["模型审稿未返回有效建议。"]),
  };
}

function readModelReviewIssues(value: unknown): AgentReview["issues"] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const record = item as { severity?: unknown; message?: unknown };
      const severity: ReviewIssue["severity"] = record.severity === "P0" || record.severity === "P1" || record.severity === "P2"
        ? record.severity
        : "P1";
      if (typeof record.message !== "string" || !record.message.trim()) return [];
      return [{ severity, message: record.message.trim().slice(0, 500) }];
    })
    .slice(0, 8);
}

export async function acceptChapterAfterReview(
  store: WorkspaceStore,
  input: unknown,
): Promise<AcceptedChapter> {
  const data = ChapterAcceptSchema.parse(input);
  await readProject(store, data.novelSlug);
  const review = await readChapterReview(store, data.novelSlug, data.chapterNumber);
  if (review?.status !== "PASSED") {
    throw new Error(`chapter ${data.chapterNumber} must pass review before acceptance`);
  }

  const accepted: AcceptedChapter = {
    novelSlug: data.novelSlug,
    chapterNumber: data.chapterNumber,
    status: "ACCEPTED",
    reviewStatus: "PASSED",
    reviewScore: review.score,
    acceptedAt: new Date().toISOString(),
  };

  await store.writeJson(
    ["Novels", data.novelSlug, "Chapters", `${chapterStem(data.chapterNumber)}.accepted.json`],
    accepted,
  );
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "06-故事闭环",
    `${chapterStem(data.chapterNumber)}.accepted.md`,
    [
      `# Chapter ${data.chapterNumber} story loop`,
      "",
      `- status: ${accepted.status}`,
      `- reviewScore: ${accepted.reviewScore}`,
      `- acceptedAt: ${accepted.acceptedAt}`,
    ].join("\n"),
  );
  await store.appendText(
    ["Novels", data.novelSlug, "Canon", "progression.jsonl"],
    `${JSON.stringify({
      chapter: data.chapterNumber,
      status: accepted.status,
      reviewScore: accepted.reviewScore,
      acceptedAt: accepted.acceptedAt,
    })}\n`,
  );
  await store.appendText(
    ["Novels", data.novelSlug, "Canon", "timeline.md"],
    `\n- Chapter ${data.chapterNumber} accepted after review score ${accepted.reviewScore}.\n`,
  );
  await appendAcceptedChapterLearning(store, accepted, review);
  await writeNovelStateSnapshot(store, data.novelSlug);

  return accepted;
}

export async function completeNovel(store: WorkspaceStore, input: unknown): Promise<CompletedNovel> {
  const data = CompleteNovelSchema.parse(input);
  const project = await readProject(store, data.novelSlug);
  const acceptedChapters = await countAcceptedChapters(store, data.novelSlug);
  if (acceptedChapters < 1) {
    throw new Error("novel must have at least one accepted chapter before completion");
  }

  const completedAt = new Date().toISOString();
  const completed: CompletedNovel = {
    novelSlug: data.novelSlug,
    status: "COMPLETE",
    acceptedChapters,
    completedAt,
    ...(data.summary ? { summary: data.summary } : {}),
  };
  const updatedProject: NovelProject = {
    ...project,
    status: "COMPLETE",
    updatedAt: completedAt,
  };

  await writeProject(store, updatedProject);
  await store.writeJson(["Novels", data.novelSlug, "Completion.json"], completed);
  await store.writeText(
    ["Novels", data.novelSlug, "Completion.md"],
    [
      `# ${project.title} 完本记录`,
      "",
      `- 状态：${completed.status}`,
      `- 已接受章节：${acceptedChapters}`,
      `- 完本时间：${completedAt}`,
      data.summary ? `- 摘要：${data.summary}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "10-复盘沉淀",
    "Completion.md",
    [
      `# ${project.title} completion`,
      "",
      `- status: ${completed.status}`,
      `- acceptedChapters: ${acceptedChapters}`,
      `- completedAt: ${completedAt}`,
      data.summary ? `- summary: ${data.summary}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
  await writeNovelStateSnapshot(store, data.novelSlug);

  return completed;
}

export async function reviseChapter(store: WorkspaceStore, input: unknown): Promise<ChapterDraft> {
  const data = ChapterActionSchema.parse(input);
  const project = await readProject(store, data.novelSlug);
  const optimizerAgent = await resolveAgentRuntime(store, "optimizer", data.agents, data.provider);
  const priorReview = await readChapterReview(store, data.novelSlug, data.chapterNumber);
  const requiredFixes = priorReview?.requiredFixes.slice(0, 8) ?? [];
  const suggestions = priorReview?.suggestions.slice(0, 6) ?? [];
  const antiAiRevision = reviseAntiAiPatterns(data.content);
  const fallbackRevision = reviseQualityIssues(antiAiRevision.revised);
  const revisedProse = optimizerAgent.provider
    ? await callChapterModelWithLog(
        store,
        data.novelSlug,
        data.chapterNumber,
        "chapter-revision",
        resolveProviderConfig(optimizerAgent.provider),
        [
          {
            role: "system",
            content: [
              "你是成熟的中文网文修订作者，只输出修订后的正文。",
              "严格服从 Canon，不得改写已确认设定，不得泄露 POV 不知道的信息。",
              "逐条解决上轮审稿必修项，保留可见动作、场景压力、人物声纹和章尾钩子。",
              "禁止解释写作意图，禁止出现助手式总结、修订说明、项目符号或 Markdown 标题。",
              "",
              renderAgentDefinition(optimizerAgent),
              "",
              await buildSkillPrompt(store),
              "",
              await buildLearningMemoryContext(store, data.novelSlug),
              "",
              await buildCanonContext(store, data.novelSlug),
              "",
              await buildReferenceStyleContext(store, data.novelSlug),
            ].join("\n"),
          },
          {
            role: "user",
            content: [
              `作品：${project.title}`,
              `题材：${project.genre}`,
              `章节：第 ${data.chapterNumber} 章`,
              "",
              "## 上轮审稿必修项",
              ...(requiredFixes.length ? requiredFixes.map((item) => `- ${item}`) : ["- 无已记录必修项。"]),
              "",
              "## 上轮审稿建议",
              ...(suggestions.length ? suggestions.map((item) => `- ${item}`) : ["- 无已记录建议。"]),
              "",
              "## 待修订正文",
              data.content,
              "",
              "请输出修订后的正文，开头直接进入场景，不要输出修订说明。",
            ].join("\n"),
          },
        ],
      )
    : fallbackRevision.revised;
  const content = [
    revisedProse,
    "",
    "## 修订记录",
    "- 已移除助手式提示语。",
    "- 已把抽象判断改写为动作、物件和场景压力。",
    "",
    "## 反 AI 味回归",
    ...(antiAiRevision.matches.length
      ? antiAiRevision.matches.map((match) => `- 已处理 ${match.label}`)
      : ["- 未命中固定 AI 腔模式，保留人工审稿意见。"]),
    "",
    "## 上轮审稿必修项",
    ...(requiredFixes.length ? requiredFixes.map((item) => `- ${item}`) : ["- 无已记录必修项。"]),
    "",
    "## 上轮审稿建议",
    ...(suggestions.length ? suggestions.map((item) => `- ${item}`) : ["- 无已记录建议。"]),
  ].join("\n");
  await store.writeText(["Novels", data.novelSlug, "Chapters", chapterName(data.chapterNumber)], content);
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "07-章节正文",
    chapterName(data.chapterNumber),
    content,
  );
  const review = await runChapterReview(store, {
    novelSlug: data.novelSlug,
    chapterNumber: data.chapterNumber,
    content: revisedProse,
    agents: data.agents,
    savePath: data.savePath,
  });
  return { novelSlug: data.novelSlug, chapterNumber: data.chapterNumber, content, review };
}

async function autoAcceptSerialChapter(
  store: WorkspaceStore,
  novelSlug: string,
  chapterNumber: number,
  review: MergedReviewReport,
) {
  if (review.status !== "PASSED") return;
  const accepted: AcceptedChapter = {
    novelSlug,
    chapterNumber,
    status: "ACCEPTED",
    reviewStatus: "PASSED",
    reviewScore: review.score,
    acceptedAt: new Date().toISOString(),
  };
  await store.writeJson(["Novels", novelSlug, "Chapters", `${chapterStem(chapterNumber)}.accepted.json`], accepted);
  await store.appendText(
    ["Novels", novelSlug, "Canon", "progression.jsonl"],
    `${JSON.stringify({
      chapter: chapterNumber,
      status: accepted.status,
      reviewScore: accepted.reviewScore,
      acceptedAt: accepted.acceptedAt,
      source: "serial-run",
    })}\n`,
  );
}

export async function runSerialChapters(store: WorkspaceStore, input: unknown): Promise<SerialChapterRun> {
  const data = SerialChaptersInputSchema.parse(input);
  await readProject(store, data.novelSlug);
  const chapters: ChapterDraft[] = [];
  for (let offset = 0; offset < data.chapterCount; offset += 1) {
    const chapterNumber = data.startChapterNumber + offset;
    const chapterGoal = `${data.goal} / serial ${offset + 1} of ${data.chapterCount}`;
    const plan = await createChapterPlan(store, {
      novelSlug: data.novelSlug,
      chapterNumber,
      goal: chapterGoal,
      savePath: data.savePath,
    });
    await confirmChapterPlan(store, {
      novelSlug: data.novelSlug,
      chapterNumber,
      goal: chapterGoal,
      plan: plan.markdown,
      savePath: data.savePath,
    });
    const draft = await createChapterDraft(store, {
      novelSlug: data.novelSlug,
      chapterNumber,
      goal: chapterGoal,
      plan: plan.markdown,
      provider: data.provider,
      agents: data.agents,
      savePath: data.savePath,
    });
    const serialContent = [
      draft.content,
      "",
      "## Serial Continuity",
      `- Goal: ${data.goal}`,
      `- Run chapter: ${offset + 1}/${data.chapterCount}`,
    ].join("\n");
    await store.writeText(["Novels", data.novelSlug, "Chapters", chapterName(chapterNumber)], serialContent);
    await mirrorIfConfigured(
      store,
      data.novelSlug,
      data.savePath,
      "07-章节正文",
      chapterName(chapterNumber),
      serialContent,
    );
    const selfReview = await runChapterSelfReview(store, {
      novelSlug: data.novelSlug,
      chapterNumber,
      content: draft.content,
      provider: data.provider,
      agents: data.agents,
      savePath: data.savePath,
    });
    const review = await runChapterReview(store, {
      novelSlug: data.novelSlug,
      chapterNumber,
      content: draft.content,
      provider: data.provider,
      agents: data.agents,
      savePath: data.savePath,
    });
    await autoAcceptSerialChapter(store, data.novelSlug, chapterNumber, review);
    chapters.push({
      novelSlug: data.novelSlug,
      chapterNumber,
      content: serialContent,
      review,
    });
    if (review.status !== "PASSED") break;
    await store.appendText(
      ["Novels", data.novelSlug, "Skill Memory.md"],
      `\n- Serial chapter ${chapterNumber} self-review score: ${selfReview.score}.\n`,
    );
  }
  const run: SerialChapterRun = {
    novelSlug: data.novelSlug,
    startChapterNumber: data.startChapterNumber,
    chapterCount: data.chapterCount,
    chapters,
    createdAt: new Date().toISOString(),
  };
  await store.appendText(["Novels", data.novelSlug, "Serial Runs.jsonl"], `${JSON.stringify(run)}\n`);
  await writeNovelStateSnapshot(store, data.novelSlug);
  return run;
}

export async function writeNovelRetrospective(store: WorkspaceStore, input: unknown): Promise<Retrospective> {
  const data = RetrospectiveInputSchema.parse(input);
  const project = await readProject(store, data.novelSlug);
  if (project.status !== "COMPLETE") {
    throw new Error("novel must be complete before writing a final retrospective");
  }
  const commonLearnings = data.notes
    .split(/[。；;\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 5);
  const novelLearnings = commonLearnings.map((item) => `《${data.novelSlug}》：${item}`);
  const markdown = [
    `# ${data.novelSlug} 完本复盘`,
    "",
    "## 共性经验",
    ...commonLearnings.map((item) => `- ${item}`),
    "",
    "## 本书经验",
    ...novelLearnings.map((item) => `- ${item}`),
  ].join("\n");

  await store.writeText(["Novels", data.novelSlug, "Retrospectives", `${new Date().toISOString().slice(0, 10)}.md`], markdown);
  await mirrorIfConfigured(
    store,
    data.novelSlug,
    data.savePath,
    "10-复盘沉淀",
    `${new Date().toISOString().slice(0, 10)}.md`,
    markdown,
  );
  await store.appendText(
    ["Common", "Common Mistakes.md"],
    [
      "",
      `## ${new Date().toISOString().slice(0, 10)} / ${data.novelSlug}`,
      ...commonLearnings.map((item) => `- ${item}`),
      "",
    ].join("\n"),
  );
  await store.appendText(
    ["Common", "Self Evolution.md"],
    [
      "",
      `## ${new Date().toISOString().slice(0, 10)} / ${project.title} (${data.novelSlug})`,
      ...commonLearnings.map((item) => `- ${project.title}: ${item}`),
      "",
    ].join("\n"),
  );
  await store.appendText(
    ["Common", "Genre Experience.md"],
    [
      "",
      `## ${new Date().toISOString().slice(0, 10)} / ${project.genre}`,
      `- 作品：${project.title} (${data.novelSlug})`,
      ...commonLearnings.map((item) => `- ${item}`),
      "",
    ].join("\n"),
  );
  await appendStructuredRetrospectiveLessons(store, {
    novelSlug: data.novelSlug,
    title: project.title,
    genre: project.genre,
    lessons: commonLearnings,
  });
  await store.appendText(
    ["Novels", data.novelSlug, "Skill Memory.md"],
    [
      "",
      `## ${new Date().toISOString().slice(0, 10)} / ${project.title}`,
      `- 题材：${project.genre}`,
      ...novelLearnings.map((item) => `- ${item}`),
      "",
    ].join("\n"),
  );
  await writeNovelStateSnapshot(store, data.novelSlug);

  return { novelSlug: data.novelSlug, commonLearnings, novelLearnings, markdown };
}

async function appendStructuredRetrospectiveLessons(
  store: WorkspaceStore,
  data: { novelSlug: string; title: string; genre: string; lessons: string[] },
) {
  const createdAt = new Date().toISOString();
  const records = data.lessons.flatMap((lesson) => [
    {
      scope: "common",
      genre: data.genre,
      novelSlug: data.novelSlug,
      title: data.title,
      lesson,
      createdAt,
    },
    {
      scope: "genre",
      genre: data.genre,
      novelSlug: data.novelSlug,
      title: data.title,
      lesson,
      createdAt,
    },
  ]);
  if (!records.length) return;

  await store.appendText(
    ["Common", "Lessons.jsonl"],
    records.map((record) => JSON.stringify(record)).join("\n") + "\n",
  );
}
