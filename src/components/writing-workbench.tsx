"use client";

import {
  BookOpen,
  CheckCircle2,
  FileInput,
  Library,
  NotebookTabs,
  PenLine,
  RefreshCcw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  FolderOpen,
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { NovelProject } from "@/lib/schemas";
import { getChapterPlanGateState, getNextChapterState, getReviewLearningState } from "@/lib/workbench-state";

type ApiResult<T> = { data?: T; error?: { message: string } };

type LogEntry = {
  title: string;
  detail: string;
};

type SkillLibrary = {
  promptVersion: string;
  entries: Array<{ id: string; name: string; source: string; purpose: string }>;
};

type ReferenceKind = "LOCAL_FILE" | "LEGAL_URL";

type ReferenceCandidate = {
  title: string;
  url: string;
  reason: string;
  sourcePolicy: string;
};

type ChapterPlanResult = {
  markdown: string;
  goal?: string;
};

type OutlineChapter = {
  chapterNumber: number;
  title: string;
  goal: string;
};

type ImportedOutline = {
  novelSlug: string;
  source: "TEXT" | "LOCAL_FILE" | "LOCAL_PROJECT";
  outlineKind?: "CHAPTER_LIST" | "STORY_BIBLE";
  chapters: OutlineChapter[];
  storyBible?: string;
  analysis?: OutlineAnalysis;
  importedAt: string;
};

type OutlineAnalysis = {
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

type LibraryTextSummary = {
  title: string;
  path: string;
  relativePath: string;
  excerpt: string;
  updatedAt?: string;
};

type NovelLibrarySnapshot = {
  novelSlug: string;
  title: string;
  libraryRoot: string;
  libraryPath: string;
  created: boolean;
  outline?: LibraryTextSummary;
  outlineJson?: ImportedOutline;
  worldbuilding?: LibraryTextSummary;
  characters?: LibraryTextSummary;
  relationship?: LibraryTextSummary;
  chapterPlans: LibraryTextSummary[];
  storyLoops: LibraryTextSummary[];
  chapters: LibraryTextSummary[];
  reviews: LibraryTextSummary[];
  obsidianPath: string;
  scannedAt: string;
};

type StoryArcSegment = {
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

type StoryArcPlan = {
  startChapter: number;
  chaptersPerSegment: number;
  segmentCount: number;
  nextStartChapter: number;
  mainline: string;
  sidelines: string[];
  segments: StoryArcSegment[];
  markdown: string;
};

type ReviewIssue = {
  severity: "P0" | "P1" | "P2";
  message: string;
};

type AgentReview = {
  agent: string;
  score: number;
  issues: ReviewIssue[];
  suggestions: string[];
};

type ReviewReport = {
  status: "PASSED" | "BLOCKED";
  score: number;
  agents: AgentReview[];
  requiredFixes: string[];
  suggestions: string[];
};

type ProviderConfig = {
  baseUrl: string;
  apiKeyRef: string;
  apiKey?: string;
  model: string;
  temperature: number;
  contextTokens: number;
  maxTokens: number;
};

type AgentRole = "architect" | "writer" | "reviewer" | "optimizer";

type AgentDefinition = {
  name: string;
  definition: string;
  provider?: ProviderConfig;
};

type AgentConfig = Record<AgentRole, AgentDefinition>;

type SelfReviewReport = {
  agent: "author-self-review";
  score: number;
  strengths: string[];
  risks: string[];
  improvements: string[];
};

type SerialRunResult = {
  startChapterNumber: number;
  chapterCount: number;
  chapters: Array<{ chapterNumber: number; content: string; review?: ReviewReport }>;
};

type AcceptedChapter = {
  status: "ACCEPTED";
  reviewScore: number;
  acceptedAt: string;
};

type CompletedNovel = {
  status: "COMPLETE";
  acceptedChapters: number;
  completedAt: string;
};

type ProviderConnectionTestResult = {
  ok: true;
  model: string;
  durationMs: number;
};

type ProviderConnectionNotice =
  | { status: "testing"; message: string }
  | { status: "success"; message: string }
  | { status: "error"; message: string };

type WorkbenchConfig = {
  useModel: boolean;
  savePath?: string;
  recentSavePaths?: string[];
};

type ProviderSecret = {
  saved: boolean;
  keyRef: string;
  preview?: string;
};

type AppConfig = {
  provider: ProviderConfig;
  workbench: WorkbenchConfig;
  providerSecret?: ProviderSecret;
};

type PathListResult = {
  currentPath: string;
  parentPath?: string;
  entries: Array<{ name: string; path: string; kind: "directory" | "file" }>;
};

type PathPickerTarget = "outline" | "savePath" | null;

type MemoryCanonFact = {
  chapter?: number;
  fact?: string;
  known_by?: string[];
  must_not?: string[];
  source?: string;
  created_at?: string;
};

type NovelMemorySnapshot = {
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
  canonFacts: MemoryCanonFact[];
  modelCalls: Array<{
    at?: string;
    operation?: string;
    chapterNumber?: number;
    referenceId?: string;
    status?: string;
    durationMs?: number;
    provider: string;
    model?: string;
    error?: string;
  }>;
  obsidianLinks: string[];
  updatedAt: string;
};

const defaultNovel = {
  title: "雪夜刀灯",
  genre: "玄幻",
  targetWords: 1200000,
  logline: "边城刀客寻找失踪宗门账本。",
};

const defaultProvider: ProviderConfig = {
  baseUrl: "https://api.openai.com/v1",
  apiKeyRef: "OPENAI_API_KEY",
  model: "gpt-4.1",
  temperature: 0.8,
  contextTokens: 1000000,
  maxTokens: 4000,
};

const defaultAgentConfig: AgentConfig = {
  architect: {
    name: "总纲解析 Agent",
    definition:
      "你是中文长篇网文总纲架构师。读取用户导入的大纲或设定圣经后，提炼作品题目、题材、目标字数、章节总数、单章字数、核心正典、首章目标和后续创作约束；只输出可落盘的结构化规划，不写正文。",
  },
  writer: {
    name: "主笔 Agent",
    definition:
      "你是成熟的中文网文主笔。只输出正文，严格服从设定、章节规格、正典账本和参考画像；用具体动作、物件、对话和场景压力推进，不写助手式解释。",
  },
  reviewer: {
    name: "审稿 Agent",
    definition:
      "你是严厉的中文网文审稿人。优先检查正典冲突、POV 知识越界、AI 味、节奏断点、人物声纹漂移和章尾钩子；指出硬伤，不写客套话。",
  },
  optimizer: {
    name: "优化 Agent",
    definition:
      "你是成熟的中文网文修订编辑。只输出优化后的正文；保留事件和设定，删除抽象解释、空泛升华、机械转折和弱钩子，用更具体的动作与场景压力替代。",
  },
};

const agentRoleLabels: Record<AgentRole, string> = {
  architect: "纲",
  writer: "写",
  reviewer: "审",
  optimizer: "优化",
};

const novelStatusLabel: Record<NovelProject["status"], string> = {
  PLANNING: "规划",
  DRAFTING: "起草",
  REVIEWING: "审稿",
  COMPLETE: "完本",
};

function cleanProjectText(value: string, fallback: string) {
  const text = value.trim();
  if (!text) return fallback;
  const questionMarks = (text.match(/\?/g) || []).length;
  if (/^\?+$/.test(text) || questionMarks / text.length > 0.35) return fallback;
  return text.replace(/\?{2,}/g, fallback);
}

function projectTitle(novel: NovelProject) {
  return cleanProjectText(novel.title, "未命名作品");
}

function projectGenre(novel: NovelProject) {
  return cleanProjectText(novel.genre, "未设题材");
}

function isGarbledText(value: string) {
  const text = value.trim();
  if (!text) return false;
  const questionMarks = (text.match(/\?/g) || []).length;
  const mojibakeMarks = (text.match(/[�ÃÂåäæçèéï¼ã]/g) || []).length;
  return /\?{2,}/.test(text) || questionMarks / text.length > 0.25 || mojibakeMarks > 0;
}

function cleanMemoryText(content: string) {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return "暂无沉淀记录。";

  const cleaned = lines
    .map((line) => {
      if (isGarbledText(line)) return "";
      return line.replace(/\[\[|\]\]/g, "").replace(/#{1,6}\s*/g, "");
    })
    .filter(Boolean)
    .slice(0, 8);

  if (!cleaned.length) {
    return "历史记录存在编码异常，建议重新写一次复盘沉淀。";
  }
  return cleaned.join("\n");
}

function obsidianLinkLabel(link: string) {
  return link.replace(/\[\[|\]\]/g, "").replace(/\//g, " / ");
}

function displayMetricValue(value: string) {
  if (value === "PLANNING" || value === "DRAFTING" || value === "REVIEWING" || value === "COMPLETE") {
    return novelStatusLabel[value];
  }
  return cleanProjectText(value, "未命名作品");
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as ApiResult<T>;
  if (!response.ok || payload.error) {
    throw new Error(payload.error?.message || `Request failed: ${response.status}`);
  }
  return payload.data as T;
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const payload = (await response.json()) as ApiResult<T>;
  if (!response.ok || payload.error) {
    throw new Error(payload.error?.message || `Request failed: ${response.status}`);
  }
  return payload.data as T;
}

export function WritingWorkbench() {
  const [novels, setNovels] = useState<NovelProject[]>([]);
  const [activeNovel, setActiveNovel] = useState<NovelProject | null>(null);
  const [novelForm, setNovelForm] = useState(defaultNovel);
  const [referenceKind, setReferenceKind] = useState<ReferenceKind>("LOCAL_FILE");
  const [referencePath, setReferencePath] = useState("");
  const [referenceCandidates, setReferenceCandidates] = useState<ReferenceCandidate[]>([]);
  const [searchQuery, setSearchQuery] = useState("玄幻 复仇 高质量");
  const [outlineSource, setOutlineSource] = useState<"TEXT" | "LOCAL_FILE" | "LOCAL_PROJECT">("TEXT");
  const [outlineInput, setOutlineInput] = useState("");
  const [importedOutline, setImportedOutline] = useState<ImportedOutline | null>(null);
  const [chapterGoal, setChapterGoal] = useState("主角在雪夜收到第一条账本线索。");
  const [chapterNumber, setChapterNumber] = useState(1);
  const [chapterPlanMarkdown, setChapterPlanMarkdown] = useState("");
  const [confirmedChapterPlanMarkdown, setConfirmedChapterPlanMarkdown] = useState("");
  const [draft, setDraft] = useState("");
  const [reviewReport, setReviewReport] = useState<ReviewReport | null>(null);
  const [selfReviewReport, setSelfReviewReport] = useState<SelfReviewReport | null>(null);
  const [acceptedChapter, setAcceptedChapter] = useState<AcceptedChapter | null>(null);
  const [serialChapterCount, setSerialChapterCount] = useState(3);
  const [serialRun, setSerialRun] = useState<SerialRunResult | null>(null);
  const [arcChaptersPerSegment, setArcChaptersPerSegment] = useState(20);
  const [arcSegmentCount, setArcSegmentCount] = useState(1);
  const [storyArcPlan, setStoryArcPlan] = useState<StoryArcPlan | null>(null);
  const [retrospective, setRetrospective] = useState("第一卷节奏偏慢，人物声纹在第三章后变稳定。");
  const [canonFact, setCanonFact] = useState("主角不能读古代文字。");
  const [canonKnownBy, setCanonKnownBy] = useState("主角");
  const [canonMustNot, setCanonMustNot] = useState("主角直接读懂古代文字");
  const [useModel, setUseModel] = useState(false);
  const [savePath, setSavePath] = useState("");
  const [recentSavePaths, setRecentSavePaths] = useState<string[]>([]);
  const [provider, setProvider] = useState(defaultProvider);
  const [providerSecret, setProviderSecret] = useState<ProviderSecret | null>(null);
  const [providerConnectionNotice, setProviderConnectionNotice] = useState<ProviderConnectionNotice | null>(null);
  const [agentConfig, setAgentConfig] = useState<AgentConfig>(defaultAgentConfig);
  const [skillLibrary, setSkillLibrary] = useState<SkillLibrary | null>(null);
  const [memorySnapshot, setMemorySnapshot] = useState<NovelMemorySnapshot | null>(null);
  const [librarySnapshot, setLibrarySnapshot] = useState<NovelLibrarySnapshot | null>(null);
  const [busy, setBusy] = useState("");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [novelsLoaded, setNovelsLoaded] = useState(false);
  const [pathPickerTarget, setPathPickerTarget] = useState<PathPickerTarget>(null);

  const activeSlug = activeNovel?.slug;
  const isComplete = activeNovel?.status === "COMPLETE";
  const vaultPath = useMemo(() => "WRITING_VAULT_ROOT 或 ./vault", []);
  const chapterPlanGate = getChapterPlanGateState({
    activeSlug,
    busy,
    planMarkdown: chapterPlanMarkdown,
    confirmedPlanMarkdown: confirmedChapterPlanMarkdown,
  });
  const reviewLearning = reviewReport
    ? getReviewLearningState({
        status: reviewReport.status,
        requiredFixes: reviewReport.requiredFixes,
      })
    : null;

  useEffect(() => {
    fetch("/api/novels")
      .then((res) => res.json())
      .then((payload: ApiResult<NovelProject[]>) => {
        const list = payload.data || [];
        setNovels(list);
        setActiveNovel(list[0] || null);
        setNovelsLoaded(true);
      })
      .catch((error: Error) => addLog("读取作品失败", error.message));

    fetch("/api/skills")
      .then((res) => res.json())
      .then((payload: ApiResult<SkillLibrary>) => setSkillLibrary(payload.data || null))
      .catch((error: Error) => addLog("读取技能库失败", error.message));

    fetch("/api/config")
      .then((res) => res.json())
      .then((payload: ApiResult<AppConfig>) => {
        if (!payload.data) return;
        setProvider(payload.data.provider);
        setUseModel(payload.data.workbench.useModel);
        setSavePath(payload.data.workbench.savePath ?? "");
        setRecentSavePaths(payload.data.workbench.recentSavePaths ?? []);
        setProviderSecret(payload.data.providerSecret ?? null);
      })
      .catch((error: Error) => addLog("读取页面配置失败", error.message));

    fetch("/api/agents")
      .then((res) => res.json())
      .then((payload: ApiResult<AgentConfig>) => setAgentConfig(payload.data || defaultAgentConfig))
      .catch((error: Error) => addLog("读取 Agent 配置失败", error.message));
  }, []);

  useEffect(() => {
    if (!activeSlug) {
      return;
    }
    let cancelled = false;
    getJson<NovelMemorySnapshot>(`/api/novels/${activeSlug}/memory`)
      .then((snapshot) => {
        if (!cancelled) setMemorySnapshot(snapshot);
      })
      .catch((error: Error) => {
        if (!cancelled) {
          setLogs((items) =>
            [{ title: "读取记忆快照失败", detail: error.message }, ...items].slice(0, 8),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeSlug]);

  function addLog(title: string, detail: string) {
    setLogs((items) => [{ title, detail }, ...items].slice(0, 8));
  }

  function resetChapterOutputs() {
    setChapterPlanMarkdown("");
    setConfirmedChapterPlanMarkdown("");
    setReviewReport(null);
    setSelfReviewReport(null);
    setSerialRun(null);
    setAcceptedChapter(null);
  }

  async function run<T>(label: string, action: () => Promise<T>, onDone?: (value: T) => void) {
    setBusy(label);
    try {
      const result = await action();
      onDone?.(result);
      addLog(label, "完成，相关 Markdown/JSON 已写入本地仓库。");
    } catch (error) {
      addLog(`${label}失败`, error instanceof Error ? error.message : "未知错误");
    } finally {
      setBusy("");
    }
  }

  function refreshMemory(slug = activeSlug) {
    if (!slug) return;
    getJson<NovelMemorySnapshot>(`/api/novels/${slug}/memory`)
      .then(setMemorySnapshot)
      .catch((error: Error) => addLog("读取记忆快照失败", error.message));
  }

  function createNovel(event: FormEvent) {
    event.preventDefault();
    if (!savePath.trim()) {
      addLog("本地保存路径缺失", "请先在模型 API 区域设置本地保存路径，平台会在该路径下创建作品库目录。");
      return;
    }
    run<NovelProject>(
      "创建作品",
      () => postJson("/api/novels", novelForm),
      (novel) => {
        setNovels((items) => [novel, ...items.filter((item) => item.slug !== novel.slug)]);
        setActiveNovel(novel);
        setMemorySnapshot(null);
        setChapterPlanMarkdown("");
        setConfirmedChapterPlanMarkdown("");
        setDraft("");
        setReviewReport(null);
        setSelfReviewReport(null);
        setSerialRun(null);
        setAcceptedChapter(null);
        syncActiveLibrary(novel).then(() => refreshMemory(novel.slug)).catch((error: Error) => addLog("同步作品库失败", error.message));
      },
    );
  }

  function importReference(event: FormEvent) {
    event.preventDefault();
    if (!activeSlug) return;
    const providerConfig = useModel ? provider : undefined;
    run<{ id: string }>(
      "导入参考",
      () =>
        postJson("/api/references/import", {
          novelSlug: activeSlug,
          kind: referenceKind,
          source: referencePath,
          note: referenceKind === "LOCAL_FILE" ? "本地合法参考样本" : "用户确认的合法 URL 参考样本",
        }),
      (reference) => {
        run(
          "生成画像",
          () => postJson(`/api/references/${reference.id}/profile`, { provider: providerConfig }),
          () => refreshMemory(),
        );
      },
    );
  }

  function searchReferences() {
    run<ReferenceCandidate[]>(
      "搜索参考书单",
      () => postJson("/api/references/search", { query: searchQuery, genre: activeNovel?.genre }),
      (items) => {
        setReferenceCandidates(items);
        addLog("候选来源", items.map((item) => `${item.title}：${item.sourcePolicy}`).join("\n"));
      },
    );
  }

  function selectReferenceCandidate(candidate: ReferenceCandidate) {
    setReferenceKind("LEGAL_URL");
    setReferencePath(candidate.url);
    addLog("已选择参考来源", `${candidate.title}\n${candidate.sourcePolicy}`);
  }

  function syncSkills() {
    run<SkillLibrary>(
      "同步技能库",
      () => postJson("/api/skills", {}),
      (library) => {
        setSkillLibrary(library);
        refreshMemory();
        addLog("技能库状态", `${library.promptVersion} · ${library.entries.length} 条规则源已写入 Common。`);
      },
    );
  }

  function importOutline() {
    if (!activeSlug || !outlineInput.trim()) return;
    if (!savePath.trim()) {
      addLog("保存路径缺失", "建议先设置本地保存路径；平台仍会导入解析，但后续落盘位置不够清晰。");
    }
    run<ImportedOutline>(
      "导入大纲",
      () =>
        postJson("/api/outlines/import", {
          novelSlug: activeSlug,
          source: outlineSource,
          content: outlineInput,
          savePath,
        }),
      (outline) => {
        setImportedOutline(outline);
        if (outline.outlineKind === "STORY_BIBLE" && outline.analysis) {
          applyOutlineAnalysis(outline.analysis);
        }
        const first = outline.chapters[0];
        if (outline.outlineKind !== "STORY_BIBLE" && first) {
          applyOutlineChapter(first);
        }
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function applyLibrarySnapshot(snapshot: NovelLibrarySnapshot) {
    setLibrarySnapshot(snapshot);
    if (snapshot.outlineJson) {
      setImportedOutline(snapshot.outlineJson);
      if (snapshot.outlineJson.outlineKind === "STORY_BIBLE" && snapshot.outlineJson.analysis) {
        applyOutlineAnalysis(snapshot.outlineJson.analysis);
      } else {
        const first = snapshot.outlineJson.chapters[0];
        if (first) applyOutlineChapter(first);
      }
    } else if (snapshot.outline?.excerpt) {
      setOutlineInput(snapshot.outline.excerpt);
    }
    if (snapshot.worldbuilding?.excerpt && !canonFact.trim()) {
      setCanonFact(snapshot.worldbuilding.excerpt.slice(0, 1000));
    }
    const latestChapter = snapshot.chapters.at(-1);
    if (latestChapter) {
      setDraft(latestChapter.excerpt);
      const match = latestChapter.relativePath.match(/chapter-(\d+)/i);
      if (match) setChapterNumber(Number(match[1]));
    }
  }

  async function syncActiveLibrary(novel: NovelProject, path = savePath) {
    if (!path.trim()) {
      throw new Error("请先设置本地保存路径。");
    }
    const snapshot = await postJson<NovelLibrarySnapshot>(`/api/novels/${novel.slug}/library/sync`, { savePath: path });
    applyLibrarySnapshot(snapshot);
    return snapshot;
  }

  function selectNovel(novel: NovelProject) {
    setActiveNovel(novel);
    setMemorySnapshot(null);
    setChapterPlanMarkdown("");
    setConfirmedChapterPlanMarkdown("");
    setDraft("");
    setReviewReport(null);
    setSelfReviewReport(null);
    setSerialRun(null);
    setAcceptedChapter(null);
    setLibrarySnapshot(null);
    if (!savePath.trim()) {
      addLog("作品库未同步", "请先设置本地保存路径，之后点击作品会自动同步并解析外部作品目录。");
      return;
    }
    run<NovelLibrarySnapshot>(
      "加载本地作品库",
      () => postJson(`/api/novels/${novel.slug}/library/sync`, { savePath }),
      (snapshot) => {
        applyLibrarySnapshot(snapshot);
        refreshMemory(novel.slug);
      },
    );
  }

  function applyOutlineAnalysis(analysis: OutlineAnalysis) {
    setNovelForm({
      title: analysis.title,
      genre: analysis.genre,
      targetWords: analysis.targetWords,
      logline: analysis.logline,
    });
    setSerialChapterCount(Math.min(20, Math.max(1, analysis.chapterCount)));
    setChapterNumber(1);
    setChapterGoal(analysis.firstChapterGoal);
    const firstCanon = analysis.canonFacts[0];
    if (firstCanon) {
      setCanonFact(firstCanon);
      setCanonKnownBy("全员");
      setCanonMustNot("违背总纲设定");
    }
    resetChapterOutputs();
  }

  function applyOutlineChapter(chapter: OutlineChapter) {
    setChapterNumber(chapter.chapterNumber);
    setChapterGoal([chapter.title, chapter.goal].filter(Boolean).join("："));
    resetChapterOutputs();
  }

  async function testProviderConnection() {
    const label = "测试模型连接";
    setBusy(label);
    setProviderConnectionNotice({ status: "testing", message: "正在测试模型连接..." });
    try {
      const result = await postJson<ProviderConnectionTestResult>("/api/model/test", provider);
      const message = `连接成功：${result.model} · ${result.durationMs}ms`;
      setProviderConnectionNotice({ status: "success", message });
      addLog("模型连接", `${message} · OK`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "未知错误";
      setProviderConnectionNotice({ status: "error", message: `连接失败：${message}` });
      addLog("模型连接失败", message);
    } finally {
      setBusy("");
    }
  }

  function saveWorkbenchConfig() {
    run<AppConfig>(
      "保存模型配置",
      () =>
        postJson("/api/config", {
          provider,
          workbench: { useModel, savePath, recentSavePaths },
        }),
      (value) => {
        setProvider(value.provider);
        setUseModel(value.workbench.useModel);
        setSavePath(value.workbench.savePath ?? "");
        setRecentSavePaths(value.workbench.recentSavePaths ?? []);
        setProviderSecret(value.providerSecret ?? null);
      },
    );
  }

  function updateProviderCredential(value: string) {
    const credential = value.trim();
    if (/^sk-[A-Za-z0-9_\-]+/.test(credential)) {
      setProvider({ ...provider, apiKey: credential });
      setProviderSecret(null);
      return;
    }
    setProvider({ ...provider, apiKeyRef: credential || "OPENAI_API_KEY", apiKey: undefined });
    setProviderSecret(null);
  }

  function activeAgentPayload() {
    return useModel ? agentConfig : undefined;
  }

  function updateAgent(role: AgentRole, patch: Partial<AgentDefinition>) {
    setAgentConfig((current) => ({
      ...current,
      [role]: {
        ...current[role],
        ...patch,
      },
    }));
  }

  function updateAgentProvider(role: AgentRole, patch: Partial<ProviderConfig>) {
    setAgentConfig((current) => ({
      ...current,
      [role]: {
        ...current[role],
        provider: {
          ...(current[role].provider ?? provider),
          ...patch,
        },
      },
    }));
  }

  function updateAgentProviderCredential(role: AgentRole, value: string) {
    const credential = value.trim();
    if (/^sk-[A-Za-z0-9_\-]+/.test(credential)) {
      updateAgentProvider(role, { apiKey: credential });
      return;
    }
    updateAgentProvider(role, { apiKeyRef: credential || "OPENAI_API_KEY", apiKey: undefined });
  }

  function inheritMainProvider(role: AgentRole) {
    setAgentConfig((current) => ({
      ...current,
      [role]: {
        ...current[role],
        provider: undefined,
      },
    }));
  }

  function saveAgents() {
    run<AgentConfig>(
      "保存 Agent 配置",
      () => postJson("/api/agents", agentConfig),
      (value) => {
        setAgentConfig(value);
      },
    );
  }

  function csvItems(value: string) {
    return value
      .split(/[,，\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  function recordCanonFact(event: FormEvent) {
    event.preventDefault();
    if (!activeSlug) return;
    run(
      "写入正典事实",
      () =>
        postJson(`/api/novels/${activeSlug}/canon/facts`, {
          fact: canonFact,
          knownBy: csvItems(canonKnownBy),
          mustNot: csvItems(canonMustNot),
          source: "workbench",
        }),
      () => refreshMemory(),
    );
  }

  function planChapter() {
    if (!activeSlug) return;
    run<ChapterPlanResult>(
      "章节规划",
      () =>
        postJson("/api/chapters/plan", {
          novelSlug: activeSlug,
          chapterNumber,
          goal: chapterGoal,
          savePath,
        }),
      (plan) => {
        setChapterPlanMarkdown(plan.markdown);
        setConfirmedChapterPlanMarkdown("");
        setReviewReport(null);
        setSelfReviewReport(null);
        setSerialRun(null);
        setAcceptedChapter(null);
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function confirmChapterPlan() {
    if (!activeSlug || !chapterPlanMarkdown.trim()) return;
    run<ChapterPlanResult>(
      "确认章节规格",
      () =>
        postJson("/api/chapters/confirm-plan", {
          novelSlug: activeSlug,
          chapterNumber,
          goal: chapterGoal,
          plan: chapterPlanMarkdown,
          savePath,
        }),
      (plan) => {
        setConfirmedChapterPlanMarkdown(plan.markdown);
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function draftChapter() {
    if (!activeSlug) return;
    const providerConfig = useModel ? provider : undefined;
    const agents = activeAgentPayload();
    run<{ content: string }>(
      "生成正文",
      () =>
        postJson("/api/chapters/draft", {
          novelSlug: activeSlug,
          chapterNumber,
          goal: chapterGoal,
          plan: chapterPlanMarkdown,
          provider: providerConfig,
          agents,
          savePath,
        }),
      (value) => {
        setDraft(value.content);
        setReviewReport(null);
        setSelfReviewReport(null);
        setSerialRun(null);
        setAcceptedChapter(null);
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function reviewChapter() {
    if (!activeSlug || !draft) return;
    const providerConfig = useModel ? provider : undefined;
    const agents = activeAgentPayload();
    run<ReviewReport>(
      "多 agent 审稿",
      () =>
        postJson(`/api/chapters/${chapterNumber}/review`, {
          novelSlug: activeSlug,
          content: draft,
          provider: providerConfig,
          agents,
          savePath,
        }),
      (report) => {
        setReviewReport(report);
        setAcceptedChapter(null);
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function selfReviewChapter() {
    if (!activeSlug || !draft) return;
    const providerConfig = useModel ? provider : undefined;
    const agents = activeAgentPayload();
    run<SelfReviewReport>(
      "作者自我评审",
      () =>
        postJson(`/api/chapters/${chapterNumber}/self-review`, {
          novelSlug: activeSlug,
          content: draft,
          provider: providerConfig,
          agents,
          savePath,
        }),
      (report) => {
        setSelfReviewReport(report);
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function optimizeDraft() {
    if (!activeSlug || !draft) return;
    const providerConfig = useModel ? provider : undefined;
    const agents = activeAgentPayload();
    run<{ content: string; review?: ReviewReport }>(
      "优化章节",
      () =>
        postJson(`/api/chapters/${chapterNumber}/optimize`, {
          novelSlug: activeSlug,
          content: draft,
          provider: providerConfig,
          agents,
          savePath,
        }),
      (value) => {
        setDraft(value.content);
        if (value.review) setReviewReport(value.review);
        setAcceptedChapter(null);
        refreshMemory();
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function runSerial() {
    if (!activeSlug) return;
    const providerConfig = useModel ? provider : undefined;
    const agents = activeAgentPayload();
    const chapterCount = Math.min(20, Math.max(1, Math.trunc(serialChapterCount) || 1));
    run<SerialRunResult>(
      "连载生成",
      () =>
        postJson("/api/chapters/serial", {
          novelSlug: activeSlug,
          startChapterNumber: chapterNumber,
          chapterCount,
          goal: chapterGoal,
          provider: providerConfig,
          agents,
          savePath,
        }),
      (value) => {
        setSerialRun(value);
        const latest = value.chapters.at(-1);
        if (latest) {
          setChapterNumber(latest.chapterNumber);
          setDraft(latest.content);
          if (latest.review) setReviewReport(latest.review);
        }
        setAcceptedChapter(null);
        refreshMemory();
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function generateStoryArcs() {
    if (!activeSlug) return;
    run<StoryArcPlan>(
      "生成主线支线闭环",
      () =>
        postJson("/api/story-arcs/plan", {
          novelSlug: activeSlug,
          chaptersPerSegment: arcChaptersPerSegment,
          segmentCount: arcSegmentCount,
          savePath,
        }),
      (plan) => {
        setStoryArcPlan(plan);
        setChapterNumber(plan.nextStartChapter);
        setChapterGoal(plan.segments.at(-1)?.nextHook ?? chapterGoal);
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function reviseDraft() {
    if (!activeSlug || !draft) return;
    const providerConfig = useModel ? provider : undefined;
    const agents = activeAgentPayload();
    run<{ content: string; review?: ReviewReport }>(
      "修订回归",
      () =>
        postJson(`/api/chapters/${chapterNumber}/revise`, {
          novelSlug: activeSlug,
          content: draft,
          provider: providerConfig,
          agents,
          savePath,
        }),
      (value) => {
        setDraft(value.content);
        if (value.review) {
          setReviewReport(value.review);
          setAcceptedChapter(null);
          return;
        }
        run<ReviewReport>(
          "修订回归审稿",
          () =>
            postJson(`/api/chapters/${chapterNumber}/review`, {
              novelSlug: activeSlug,
              content: value.content,
              provider: providerConfig,
              agents,
              savePath,
            }),
          (report) => {
            setReviewReport(report);
            setAcceptedChapter(null);
            if (activeNovel && savePath.trim()) {
              syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
            }
          },
        );
      },
    );
  }

  function acceptChapter() {
    if (!activeSlug || reviewReport?.status !== "PASSED") return;
    run<AcceptedChapter>(
      "通过并推进",
      () =>
        postJson(`/api/chapters/${chapterNumber}/accept`, {
          novelSlug: activeSlug,
          savePath,
        }),
      (accepted) => {
        setAcceptedChapter(accepted);
        refreshMemory();
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function moveToNextChapter() {
    const next = getNextChapterState({ chapterNumber, chapterGoal });
    setChapterNumber(next.chapterNumber);
    setChapterGoal(next.chapterGoal);
    setChapterPlanMarkdown(next.chapterPlanMarkdown);
    setConfirmedChapterPlanMarkdown(next.confirmedChapterPlanMarkdown);
    setDraft(next.draft);
    setReviewReport(next.reviewReport);
    setSelfReviewReport(null);
    setSerialRun(null);
    setAcceptedChapter(next.acceptedChapter);
    refreshMemory();
    addLog("进入下一章", `已切换到第 ${next.chapterNumber} 章。`);
  }

  function markNovelComplete() {
    if (!activeSlug) return;
    run<CompletedNovel>(
      "标记完本",
      () =>
        postJson(`/api/novels/${activeSlug}/complete`, {
          summary: retrospective,
          savePath,
        }),
      (completed) => {
        const updateStatus = (novel: NovelProject): NovelProject =>
          novel.slug === activeSlug ? { ...novel, status: completed.status, updatedAt: completed.completedAt } : novel;
        setNovels((items) => items.map(updateStatus));
        setActiveNovel((novel) => (novel ? updateStatus(novel) : novel));
        refreshMemory();
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(updateStatus(activeNovel)).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  function writeRetrospective() {
    if (!activeSlug) return;
    run(
      "完本复盘",
      () =>
        postJson(`/api/novels/${activeSlug}/retrospective`, {
          notes: retrospective,
          savePath,
        }),
      () => {
        refreshMemory();
        if (activeNovel && savePath.trim()) {
          syncActiveLibrary(activeNovel).catch((error: Error) => addLog("同步作品库失败", error.message));
        }
      },
    );
  }

  return (
    <>
    <main className="app-shell">
      <header className="command-header">
        <div className="mx-auto flex max-w-[1760px] flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-cyan-200/70">
              Local Novel Studio
            </p>
            <h1 className="mt-1 text-3xl font-semibold text-[#e8f5f1]">网文写作工作台</h1>
            <div className="signal-strip mt-4 h-2 rounded-full" aria-hidden="true" />
          </div>
          <div className="grid gap-2 text-sm sm:grid-cols-3">
            <StatusPill icon={<ShieldCheck size={16} />} label="本地文件仓库" />
            <StatusPill icon={<NotebookTabs size={16} />} label={vaultPath} />
            <StatusPill icon={<CheckCircle2 size={16} />} label="人审关卡默认开启" />
          </div>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-[1760px] gap-4 px-4 py-4 sm:px-6 xl:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <section className="tool-panel p-4">
            <div className="mb-3 flex items-center gap-2">
              <BookOpen className="text-cyan-200" size={18} />
              <h2 className="tool-panel-title text-sm font-semibold">作品</h2>
            </div>
            <form className="space-y-2" onSubmit={createNovel}>
              <input
                className="input"
                value={novelForm.title}
                onChange={(event) => setNovelForm({ ...novelForm, title: event.target.value })}
                aria-label="作品名"
              />
              <input
                className="input"
                value={novelForm.genre}
                onChange={(event) => setNovelForm({ ...novelForm, genre: event.target.value })}
                aria-label="题材"
              />
              <input
                className="input"
                type="number"
                value={novelForm.targetWords}
                onChange={(event) =>
                  setNovelForm({ ...novelForm, targetWords: Number(event.target.value) })
                }
                aria-label="目标字数"
              />
              <textarea
                className="textarea h-20"
                value={novelForm.logline}
                onChange={(event) => setNovelForm({ ...novelForm, logline: event.target.value })}
                aria-label="一句话卖点"
              />
              <button className="primary-button" disabled={Boolean(busy)}>
                <PenLine size={16} />
                创建
              </button>
            </form>
            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="muted-text text-xs font-semibold uppercase tracking-[0.16em]">作品库</p>
                <span className="rounded border border-cyan-200/15 bg-cyan-200/8 px-2 py-0.5 text-xs text-cyan-50">
                  {novelsLoaded ? novels.length : "..."}
                </span>
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {novels.map((novel) => {
                  const selected = activeSlug === novel.slug;
                  return (
                    <button
                      key={novel.slug}
                      className={`group relative w-full overflow-hidden rounded-md border px-3 py-3 text-left text-sm transition ${
                        selected
                          ? "border-cyan-200/70 bg-cyan-200/14 text-cyan-50 shadow-[0_0_24px_rgba(125,252,226,0.14)]"
                          : "border-cyan-200/15 bg-[#061217]/70 text-[#dcefeb] hover:border-cyan-200/40 hover:bg-cyan-200/8"
                      }`}
                      onClick={() => selectNovel(novel)}
                    >
                      <span
                        className={`absolute inset-y-2 left-0 w-0.5 rounded-full ${
                          selected ? "bg-cyan-200" : "bg-transparent group-hover:bg-cyan-200/40"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="block truncate font-semibold">{projectTitle(novel)}</span>
                      <span className="mt-1 flex items-center justify-between gap-2">
                        <span className="muted-text truncate text-xs">{projectGenre(novel)}</span>
                        <span className="rounded border border-cyan-200/15 bg-[#041016] px-2 py-0.5 text-[11px] text-cyan-100/80">
                          {novelStatusLabel[novel.status]}
                        </span>
                      </span>
                      {librarySnapshot?.novelSlug === novel.slug && (
                        <span className="muted-text mt-2 block truncate text-[11px]">{librarySnapshot.libraryPath}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </aside>

        <section className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-3">
            <ToolPanel icon={<Library size={18} />} title="参考学习">
              <form className="grid gap-2" onSubmit={importReference}>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    className={`secondary-button ${referenceKind === "LOCAL_FILE" ? "border-cyan-200/70 bg-cyan-200/14 text-cyan-50" : ""}`}
                    onClick={() => setReferenceKind("LOCAL_FILE")}
                  >
                    本地文件
                  </button>
                  <button
                    type="button"
                    className={`secondary-button ${referenceKind === "LEGAL_URL" ? "border-cyan-200/70 bg-cyan-200/14 text-cyan-50" : ""}`}
                    onClick={() => setReferenceKind("LEGAL_URL")}
                  >
                    合法 URL
                  </button>
                </div>
                <input
                  className="input"
                  placeholder={referenceKind === "LOCAL_FILE" ? "C:\\path\\reference.txt" : "https://example.com/legal-reference"}
                  value={referencePath}
                  onChange={(event) => setReferencePath(event.target.value)}
                  aria-label={referenceKind === "LOCAL_FILE" ? "本地参考文件路径" : "合法 URL 参考来源"}
                />
                <button className="secondary-button" disabled={!activeSlug || !referencePath || Boolean(busy)}>
                  <FileInput size={16} />
                  导入并生成画像
                </button>
              </form>
              <div className="mt-3 flex gap-2">
                <input
                  className="input"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  aria-label="搜索参考书单"
                />
                <button
                  className="icon-button"
                  onClick={searchReferences}
                  disabled={Boolean(busy)}
                  aria-label="搜索参考书单"
                >
                  <Search size={17} />
                </button>
              </div>
              {referenceCandidates.length > 0 && (
                <div className="mt-3 space-y-2">
                  {referenceCandidates.slice(0, 5).map((candidate) => (
                    <button
                      key={`${candidate.title}-${candidate.url}`}
                      type="button"
                      className="data-card w-full rounded-md px-3 py-2 text-left transition hover:border-cyan-200/50"
                      onClick={() => selectReferenceCandidate(candidate)}
                    >
                      <span className="block text-sm font-medium text-[#e8f5f1]">{candidate.title}</span>
                      <span className="muted-text mt-1 block break-all text-xs">{candidate.url}</span>
                      <span className="soft-text mt-1 block text-xs leading-5">{candidate.sourcePolicy}</span>
                    </button>
                  ))}
                </div>
              )}
            </ToolPanel>

            <ToolPanel icon={<ShieldCheck size={18} />} title="技能库">
              <div className="grid gap-2 text-sm sm:grid-cols-3">
                <Metric label="版本" value={skillLibrary?.promptVersion || "writing-skills-v1"} />
                <Metric label="规则源" value={String(skillLibrary?.entries.length ?? 0)} />
                <Metric
                  label="同步区"
                  value="Common"
                />
              </div>
              <button className="secondary-button mt-3 w-full" onClick={syncSkills} disabled={Boolean(busy)}>
                <RefreshCcw size={15} />
                同步本地与参考技能
              </button>
            </ToolPanel>
          </div>

          <div className="grid gap-4 xl:grid-cols-[0.95fr_1.35fr]">
            <ToolPanel icon={<ShieldCheck size={18} />} title="设定 / 正典">
              <form className="grid gap-2" onSubmit={recordCanonFact}>
                <textarea
                  className="textarea h-20"
                  value={canonFact}
                  onChange={(event) => setCanonFact(event.target.value)}
                  aria-label="正典事实"
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    className="input"
                    value={canonKnownBy}
                    onChange={(event) => setCanonKnownBy(event.target.value)}
                    aria-label="知情角色"
                  />
                  <input
                    className="input"
                    value={canonMustNot}
                    onChange={(event) => setCanonMustNot(event.target.value)}
                    aria-label="禁止写法"
                  />
                </div>
                <button className="secondary-button" disabled={!activeSlug || !canonFact || Boolean(busy)}>
                  <CheckCircle2 size={15} />
                  写入 Canon/facts.jsonl
                </button>
              </form>
            </ToolPanel>

            <ToolPanel icon={<NotebookTabs size={18} />} title="已有大纲">
              <div className="flex flex-wrap gap-2">
                <label className="secondary-button min-h-8 px-2 py-1 text-xs">
                  <input
                    type="radio"
                    className="sr-only"
                    checked={outlineSource === "TEXT"}
                    onChange={() => setOutlineSource("TEXT")}
                  />
                  粘贴大纲
                </label>
                <label className="secondary-button min-h-8 px-2 py-1 text-xs">
                  <input
                    type="radio"
                    className="sr-only"
                    checked={outlineSource === "LOCAL_FILE"}
                    onChange={() => setOutlineSource("LOCAL_FILE")}
                  />
                  本地文件
                </label>
                <label className="secondary-button min-h-8 px-2 py-1 text-xs">
                  <input
                    type="radio"
                    className="sr-only"
                    checked={outlineSource === "LOCAL_PROJECT"}
                    onChange={() => setOutlineSource("LOCAL_PROJECT")}
                  />
                  本地项目文件夹
                </label>
              </div>
              {outlineSource === "TEXT" ? (
                <textarea
                  className="textarea mt-2 h-32 text-xs leading-5"
                  value={outlineInput}
                  onChange={(event) => setOutlineInput(event.target.value)}
                  placeholder={"可粘贴：第1章 标题\n本章剧情目标...\n\n第2章 标题\n本章剧情目标..."}
                  aria-label="粘贴已有大纲"
                />
              ) : (
                <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_96px]">
                  <input
                    className="input"
                    value={outlineInput}
                    onChange={(event) => setOutlineInput(event.target.value)}
                    placeholder={outlineSource === "LOCAL_PROJECT" ? "D:\\NovelProject" : "D:\\Novel\\outline.md"}
                    aria-label={outlineSource === "LOCAL_PROJECT" ? "本地项目文件夹路径" : "本地大纲文件路径"}
                  />
                  <button type="button" className="secondary-button" onClick={() => setPathPickerTarget("outline")}>
                    <FolderOpen size={15} />
                    选择
                  </button>
                </div>
              )}
              <button
                className="secondary-button mt-2 w-full"
                onClick={importOutline}
                disabled={!activeSlug || !outlineInput.trim() || Boolean(busy)}
              >
                导入并拆解章节
              </button>
              {importedOutline && (
                <div className="mt-3 space-y-2">
                  <div className="data-card rounded-md px-3 py-2">
                    <p className="text-sm font-semibold text-[#e8f5f1]">
                      {importedOutline.outlineKind === "STORY_BIBLE"
                        ? "已识别为故事总纲"
                        : `已识别 ${importedOutline.chapters.length} 章`}
                    </p>
                    <p className="muted-text mt-1 text-xs">
                      {importedOutline.outlineKind === "STORY_BIBLE"
                        ? "这不是逐章目录。请在章节闭环里填写章节号和本章目标，Agent 会自动引用总纲生成章节规划。"
                        : "点击章节即可填入章节号和章节目标，再继续规划、起草、审稿。"}
                    </p>
                  </div>
                  {importedOutline.outlineKind === "STORY_BIBLE" ? (
                    <div className="space-y-2">
                      {importedOutline.analysis && (
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Metric label="题目" value={importedOutline.analysis.title} />
                          <Metric label="题材" value={importedOutline.analysis.genre} />
                          <Metric label="总章节" value={String(importedOutline.analysis.chapterCount)} />
                          <Metric label="单章字数" value={String(importedOutline.analysis.wordsPerChapter)} />
                        </div>
                      )}
                      <div className="data-card rounded-md px-3 py-2">
                        <p className="muted-text text-xs font-semibold">解析 Agent 已回填</p>
                        <p className="soft-text mt-1 line-clamp-4 text-xs leading-5">
                          {importedOutline.analysis?.firstChapterGoal || importedOutline.storyBible}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid max-h-52 gap-2 overflow-auto pr-1">
                      {importedOutline.chapters.slice(0, 80).map((chapter) => (
                        <button
                          key={`${chapter.chapterNumber}-${chapter.title}`}
                          type="button"
                          className="data-card rounded-md px-3 py-2 text-left"
                          onClick={() => applyOutlineChapter(chapter)}
                        >
                          <span className="block text-sm font-semibold text-[#e8f5f1]">
                            第 {chapter.chapterNumber} 章 {chapter.title}
                          </span>
                          <span className="soft-text mt-1 line-clamp-2 block text-xs leading-5">{chapter.goal}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </ToolPanel>

            <ToolPanel icon={<Sparkles size={18} />} title="章节闭环" className="xl:col-span-2">
              <div className="grid gap-2 sm:grid-cols-[96px_1fr_120px]">
                <input
                  className="input"
                  type="number"
                  value={chapterNumber}
                  onChange={(event) => {
                    setChapterNumber(Number(event.target.value));
                    setChapterPlanMarkdown("");
                    setConfirmedChapterPlanMarkdown("");
                    setReviewReport(null);
                    setSelfReviewReport(null);
                    setSerialRun(null);
                    setAcceptedChapter(null);
                  }}
                  aria-label="章节号"
                />
                <input
                  className="input"
                  value={chapterGoal}
                  onChange={(event) => {
                    setChapterGoal(event.target.value);
                    setChapterPlanMarkdown("");
                    setConfirmedChapterPlanMarkdown("");
                    setReviewReport(null);
                    setSelfReviewReport(null);
                    setSerialRun(null);
                    setAcceptedChapter(null);
                  }}
                  aria-label="章节目标"
                />
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={20}
                  value={serialChapterCount}
                  onChange={(event) => {
                    const value = Math.trunc(Number(event.target.value)) || 1;
                    setSerialChapterCount(Math.min(20, Math.max(1, value)));
                  }}
                  aria-label="连载章节数"
                />
              </div>
              <div className="data-card mt-3 rounded-md px-3 py-3">
                <div className="grid gap-2 md:grid-cols-[120px_120px_1fr_160px]">
                  <FieldShell label="每段章节">
                    <input
                      className="input"
                      type="number"
                      min={5}
                      max={100}
                      value={arcChaptersPerSegment}
                      onChange={(event) => {
                        const value = Math.trunc(Number(event.target.value)) || 20;
                        setArcChaptersPerSegment(Math.min(100, Math.max(5, value)));
                      }}
                      aria-label="每段闭环章节数"
                    />
                  </FieldShell>
                  <FieldShell label="连续段数">
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={10}
                      value={arcSegmentCount}
                      onChange={(event) => {
                        const value = Math.trunc(Number(event.target.value)) || 1;
                        setArcSegmentCount(Math.min(10, Math.max(1, value)));
                      }}
                      aria-label="连续闭环段数"
                    />
                  </FieldShell>
                  <p className="soft-text text-xs leading-5">
                    从整本书总纲连续拆主线/支线闭环。上一段完成后，下一次会接着 latest 的下一章继续。
                  </p>
                  <button
                    className="secondary-button"
                    onClick={generateStoryArcs}
                    disabled={!activeSlug || Boolean(busy)}
                  >
                    生成后续闭环
                  </button>
                </div>
                {storyArcPlan && (
                  <div className="mt-3 grid gap-2 lg:grid-cols-[0.8fr_1.2fr]">
                    <div className="rounded-md border border-cyan-200/15 bg-[#041016] px-3 py-2">
                      <p className="muted-text text-xs font-semibold">主线</p>
                      <p className="soft-text mt-1 line-clamp-4 text-xs leading-5">{storyArcPlan.mainline}</p>
                      <p className="muted-text mt-2 text-xs font-semibold">支线池</p>
                      <ul className="soft-text mt-1 space-y-1 text-xs leading-5">
                        {storyArcPlan.sidelines.slice(0, 5).map((item) => (
                          <li key={item}>- {item}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="grid max-h-52 gap-2 overflow-auto pr-1">
                      {storyArcPlan.segments.map((segment) => (
                        <button
                          key={`${segment.chapterStart}-${segment.chapterEnd}`}
                          type="button"
                          className="data-card rounded-md px-3 py-2 text-left"
                          onClick={() => {
                            setChapterNumber(segment.chapterStart);
                            setChapterGoal(`${segment.title}：${segment.mainline}`);
                            resetChapterOutputs();
                          }}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#e8f5f1]">
                              {segment.chapterStart}-{segment.chapterEnd} · {segment.title}
                            </span>
                            <span className="rounded border border-cyan-200/15 bg-cyan-200/8 px-2 py-0.5 text-[11px] text-cyan-100">
                              {segment.arcType === "MAIN" ? "主线" : "支线"}
                            </span>
                          </span>
                          <span className="soft-text mt-1 line-clamp-2 block text-xs leading-5">{segment.nextHook}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {!storyArcPlan && librarySnapshot?.storyLoops.length ? (
                  <div className="mt-3 grid gap-2 md:grid-cols-2">
                    {librarySnapshot.storyLoops.slice(0, 4).map((loop) => (
                      <button
                        key={loop.relativePath}
                        type="button"
                        className="data-card rounded-md px-3 py-2 text-left"
                        onClick={() => setChapterGoal(loop.excerpt.slice(0, 500))}
                      >
                        <span className="block text-sm font-semibold text-[#e8f5f1]">{loop.title}</span>
                        <span className="soft-text mt-1 line-clamp-2 block text-xs leading-5">{loop.excerpt}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-4 xl:grid-cols-8">
                <button className="secondary-button" onClick={planChapter} disabled={!activeSlug || Boolean(busy)}>
                  规划
                </button>
                <button
                  className="secondary-button"
                  onClick={confirmChapterPlan}
                  disabled={!chapterPlanMarkdown.trim() || Boolean(busy)}
                >
                  确认规格
                </button>
                <button
                  className="secondary-button"
                  onClick={draftChapter}
                  disabled={!chapterPlanGate.canDraft}
                >
                  起草
                </button>
                <button className="secondary-button" onClick={reviewChapter} disabled={!draft || Boolean(busy)}>
                  审稿
                </button>
                <button className="secondary-button" onClick={selfReviewChapter} disabled={!draft || Boolean(busy)}>
                  自评
                </button>
                <button className="secondary-button" onClick={optimizeDraft} disabled={!draft || Boolean(busy)}>
                  优化
                </button>
                <button className="secondary-button" onClick={reviseDraft} disabled={!draft || Boolean(busy)}>
                  <RefreshCcw size={15} />
                  修订
                </button>
                <button className="secondary-button" onClick={runSerial} disabled={!activeSlug || !chapterGoal.trim() || Boolean(busy)}>
                  连载
                </button>
              </div>
              <textarea
                className="textarea mt-3 h-36 font-mono text-xs leading-5"
                value={chapterPlanMarkdown}
                onChange={(event) => setChapterPlanMarkdown(event.target.value)}
                placeholder="先点击“规划”，确认或修改章节规格后再起草。"
                aria-label="章节规格"
              />
              <div className="data-card soft-text mt-2 flex flex-col gap-2 rounded-md px-3 py-2 text-xs leading-5 sm:flex-row sm:items-center sm:justify-between">
                <span>{chapterPlanGate.message}</span>
                {chapterPlanGate.status === "changed" && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="secondary-button min-h-8 px-2 py-1 text-xs"
                      onClick={() => setChapterPlanMarkdown(confirmedChapterPlanMarkdown)}
                    >
                      恢复确认版
                    </button>
                    <button
                      type="button"
                      className="secondary-button min-h-8 px-2 py-1 text-xs"
                      onClick={confirmChapterPlan}
                    >
                      确认当前版
                    </button>
                  </div>
                )}
              </div>
              {(selfReviewReport || serialRun) && (
                <div className="mt-3 grid gap-2 lg:grid-cols-2">
                  {selfReviewReport && (
                    <div className="data-card rounded-md px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#e8f5f1]">作者自评</p>
                        <p className="accent-text text-sm font-semibold">{selfReviewReport.score}</p>
                      </div>
                      <ReviewList
                        title="优化重点"
                        items={selfReviewReport.improvements.slice(0, 4)}
                        empty="暂无优化重点。"
                      />
                      <ReviewList title="风险" items={selfReviewReport.risks.slice(0, 3)} empty="暂无明显风险。" />
                    </div>
                  )}
                  {serialRun && (
                    <div className="data-card rounded-md px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#e8f5f1]">连载结果</p>
                        <p className="accent-text text-sm font-semibold">
                          {serialRun.chapters.length}/{serialRun.chapterCount}
                        </p>
                      </div>
                      <p className="soft-text mt-2 text-sm leading-6">
                        已生成章节：{serialRun.chapters.map((chapter) => chapter.chapterNumber).join("、") || "暂无"}
                      </p>
                      {serialRun.chapters.at(-1)?.review && (
                        <p className="muted-text mt-1 text-xs leading-5">
                          最新回归：{serialRun.chapters.at(-1)?.review?.status} ·{" "}
                          {serialRun.chapters.at(-1)?.review?.score}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </ToolPanel>
          </div>

          <ToolPanel icon={<Settings2 size={18} />} title="模型 API">
            <label className="soft-text mb-3 flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={useModel}
                onChange={(event) => setUseModel(event.target.checked)}
                className="h-4 w-4 accent-cyan-200"
              />
              画像、起草、审稿、修订使用 OpenAI 兼容接口
            </label>
            <div className="grid gap-2 md:grid-cols-[1.2fr_1fr_1fr_92px_132px_120px]">
              <FieldShell label="Base URL">
                <input
                  className="input"
                  value={provider.baseUrl}
                  onChange={(event) => setProvider({ ...provider, baseUrl: event.target.value })}
                  aria-label="模型 baseUrl"
                />
              </FieldShell>
              <FieldShell label="模型">
                <input
                  className="input"
                  value={provider.model}
                  onChange={(event) => setProvider({ ...provider, model: event.target.value })}
                  aria-label="模型名称"
                />
              </FieldShell>
              <FieldShell label="Key / 环境变量">
                <input
                  className="input"
                  value={provider.apiKey ?? provider.apiKeyRef}
                  onChange={(event) => updateProviderCredential(event.target.value)}
                  aria-label="API key 或环境变量名"
                />
              </FieldShell>
              <FieldShell label="温度">
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  value={provider.temperature}
                  onChange={(event) => setProvider({ ...provider, temperature: Number(event.target.value) })}
                  aria-label="temperature"
                />
              </FieldShell>
              <FieldShell label="上下文窗口">
                <input
                  className="input"
                  type="number"
                  value={provider.contextTokens}
                  onChange={(event) => setProvider({ ...provider, contextTokens: Number(event.target.value) })}
                  aria-label="contextTokens"
                />
              </FieldShell>
              <FieldShell label="输出上限">
                <input
                  className="input"
                  type="number"
                  value={provider.maxTokens}
                  onChange={(event) => setProvider({ ...provider, maxTokens: Number(event.target.value) })}
                  aria-label="maxTokens"
                />
              </FieldShell>
            </div>
            <p className="muted-text mt-2 text-xs leading-5">
              上下文窗口用于平台做长篇预算，默认 1000000；输出上限会作为 OpenAI 兼容接口的 max_tokens 发送，建议按模型能力填写。
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_96px]">
              <input
                className="input"
                value={savePath}
                onChange={(event) => setSavePath(event.target.value)}
                placeholder="本地保存路径，例如 D:\\WritingVault"
                aria-label="本地保存路径"
              />
              <button type="button" className="secondary-button" onClick={() => setPathPickerTarget("savePath")}>
                <FolderOpen size={15} />
                选择
              </button>
            </div>
            {!savePath.trim() && (
              <p className="danger-text mt-2 text-xs leading-5">本地保存路径缺失：建议设置后再导入项目或开始长篇创作。</p>
            )}
            {recentSavePaths.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {recentSavePaths.slice(0, 5).map((path) => (
                  <button
                    key={path}
                    type="button"
                    className="secondary-button min-h-8 px-2 py-1 text-xs"
                    onClick={() => setSavePath(path)}
                  >
                    {path}
                  </button>
                ))}
              </div>
            )}
            {providerSecret?.saved && (
              <p className="mt-2 rounded-md border border-cyan-200/25 bg-cyan-200/10 px-3 py-2 text-xs leading-5 text-cyan-50">
                本地密钥已保存：{providerSecret.keyRef}
                {providerSecret.preview ? ` (${providerSecret.preview})` : ""}。输入框显示的是引用名，不会回显完整 API key。
              </p>
            )}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button className="secondary-button" onClick={testProviderConnection} disabled={Boolean(busy)}>
                测试连接
              </button>
              <button className="secondary-button" onClick={saveWorkbenchConfig} disabled={Boolean(busy)}>
                保存模型配置
              </button>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <button
                className="secondary-button"
                onClick={() => {
                  if (!activeNovel) return;
                  run<NovelLibrarySnapshot>(
                    "同步当前作品库",
                    () => postJson(`/api/novels/${activeNovel.slug}/library/sync`, { savePath }),
                    applyLibrarySnapshot,
                  );
                }}
                disabled={!activeNovel || !savePath.trim() || Boolean(busy)}
              >
                同步当前作品库
              </button>
              <button
                className="secondary-button"
                onClick={() => {
                  run<{ project: NovelProject; snapshot: NovelLibrarySnapshot }>(
                    "加载本地作品库",
                    () => postJson("/api/novels/library/load", { savePath, novelSlug: activeSlug }),
                    ({ project, snapshot }) => {
                      setNovels((items) => [project, ...items.filter((item) => item.slug !== project.slug)]);
                      setActiveNovel(project);
                      applyLibrarySnapshot(snapshot);
                      refreshMemory(project.slug);
                    },
                  );
                }}
                disabled={!activeSlug || !savePath.trim() || Boolean(busy)}
              >
                加载本地作品库
              </button>
            </div>
            {librarySnapshot && (
              <div className="data-card mt-2 rounded-md px-3 py-2 text-xs leading-5">
                <p className="font-semibold text-[#e8f5f1]">本地作品目录</p>
                <p className="soft-text mt-1 break-all">{librarySnapshot.libraryPath}</p>
                <p className="muted-text mt-1">
                  大纲 {librarySnapshot.outline ? "已识别" : "未识别"} · 正文 {librarySnapshot.chapters.length} · 审稿{" "}
                  {librarySnapshot.reviews.length}
                </p>
              </div>
            )}
            {providerConnectionNotice && (
              <p
                className={`mt-2 rounded-md border px-3 py-2 text-xs leading-5 ${
                  providerConnectionNotice.status === "error"
                    ? "border-[#ff8f7a]/40 bg-[#ff8f7a]/10 text-[#ffd2ca]"
                    : providerConnectionNotice.status === "success"
                      ? "border-cyan-200/35 bg-cyan-200/10 text-cyan-50"
                      : "border-[#ffd37a]/35 bg-[#ffd37a]/10 text-[#ffe7ad]"
                }`}
                role={providerConnectionNotice.status === "error" ? "alert" : "status"}
              >
                {providerConnectionNotice.message}
              </p>
            )}
            <div className="mt-3 border-t border-cyan-200/15 pt-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="tool-panel-title text-sm font-semibold">多 Agent 编排</h3>
                <button className="secondary-button min-h-8 px-2 py-1 text-xs" onClick={saveAgents} disabled={Boolean(busy)}>
                  保存 Agent
                </button>
              </div>
              <div className="grid gap-2 xl:grid-cols-2 2xl:grid-cols-4">
                {(["architect", "writer", "reviewer", "optimizer"] as const).map((role) => (
                  <AgentEditor
                    key={role}
                    role={role}
                    agent={agentConfig[role]}
                    onChange={(patch) => updateAgent(role, patch)}
                    onProviderChange={(patch) => updateAgentProvider(role, patch)}
                    onCredentialChange={(value) => updateAgentProviderCredential(role, value)}
                    onInherit={() => inheritMainProvider(role)}
                  />
                ))}
              </div>
              <p className="muted-text mt-2 text-xs leading-5">
                写、审、优化可使用不同 OpenAI 兼容 API；未单独填写时继承上方主模型。写和优化要用同一个模型时，给两者填相同配置即可。
              </p>
            </div>
          </ToolPanel>

          <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.25fr)_minmax(420px,0.75fr)]">
            <section className="tool-panel">
              <div className="border-b border-cyan-200/15 px-4 py-3">
                <h2 className="tool-panel-title text-sm font-semibold">正文草稿</h2>
              </div>
              <textarea
                className="min-h-[300px] w-full resize-y bg-transparent p-4 font-mono text-sm leading-7 text-[#e8f5f1] outline-none placeholder:text-[#6f8983]"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setReviewReport(null);
                  setSelfReviewReport(null);
                  setSerialRun(null);
                  setAcceptedChapter(null);
                }}
                placeholder="生成后的章节正文会出现在这里，也可以粘贴已有正文后直接审稿。"
                aria-label="章节正文"
              />
            </section>

            <ToolPanel icon={<CheckCircle2 size={18} />} title="审稿报告">
              {reviewReport ? (
              <div className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Metric label="状态" value={reviewReport.status} />
                  <Metric label="总分" value={String(reviewReport.score)} />
                  <Metric label="Agent" value={String(reviewReport.agents.length)} />
                </div>
                {reviewLearning && (
                  <div
                    className={`rounded-md border px-3 py-2 text-sm ${
                      reviewLearning.tone === "blocked"
                        ? "border-[#ff8f7a]/40 bg-[#ff8f7a]/10 text-[#ffd2ca]"
                        : "border-cyan-200/35 bg-cyan-200/10 text-cyan-50"
                    }`}
                  >
                    {reviewLearning.message}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    className="primary-button"
                    onClick={acceptChapter}
                    disabled={reviewReport.status !== "PASSED" || Boolean(busy)}
                  >
                    <CheckCircle2 size={15} />
                    通过并推进
                  </button>
                  {acceptedChapter && (
                    <>
                      <span className="rounded-md border border-cyan-200/35 bg-cyan-200/10 px-3 py-2 text-sm text-cyan-50">
                        已推进：{acceptedChapter.status} · {acceptedChapter.reviewScore}
                      </span>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={moveToNextChapter}
                        disabled={Boolean(busy)}
                      >
                        下一章
                      </button>
                    </>
                  )}
                </div>
                <div className="grid gap-2 md:grid-cols-3">
                  {reviewReport.agents.map((agent) => (
                    <div key={agent.agent} className="data-card rounded-md px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#e8f5f1]">{agent.agent}</p>
                        <p className="accent-text text-sm font-semibold">{agent.score}</p>
                      </div>
                      {agent.issues.length > 0 && (
                        <p className="danger-text mt-1 text-xs leading-5">
                          {agent.issues.map((issue) => `${issue.severity}: ${issue.message}`).join(" / ")}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
                <ReviewList title="必修问题" items={reviewReport.requiredFixes} empty="暂无必修问题。" />
                <ReviewList title="修订建议" items={reviewReport.suggestions.slice(0, 8)} empty="暂无建议。" />
              </div>
              ) : (
                <p className="data-card soft-text rounded-md px-3 py-2 text-sm">
                  生成或粘贴正文后点击“审稿”，这里会显示连续性、正典、声纹、反 AI 味、网文节奏和文学性评分。
                </p>
              )}
            </ToolPanel>
          </div>

          <ToolPanel icon={<NotebookTabs size={18} />} title="记忆仓库">
            {memorySnapshot ? (
              <div className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Metric label="作品" value={memorySnapshot.title} />
                  <Metric label="状态" value={memorySnapshot.status} />
                  <Metric label="正典事实" value={String(memorySnapshot.canonFacts.length)} />
                </div>
                <div className="data-card rounded-md px-3 py-2">
                  <p className="muted-text text-xs font-semibold">Obsidian 路径</p>
                  <p className="soft-text mt-1 break-all text-xs leading-5">{memorySnapshot.vaultPath}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {memorySnapshot.obsidianLinks.map((link) => (
                      <span key={link} className="rounded border border-cyan-200/18 bg-cyan-200/8 px-2 py-1 text-xs text-cyan-50">
                        {obsidianLinkLabel(link)}
                      </span>
                    ))}
                  </div>
                </div>
                {memorySnapshot.canonFacts.length > 0 && (
                  <div>
                    <h3 className="muted-text text-xs font-semibold uppercase tracking-[0.16em]">Canon Facts</h3>
                    <ul className="soft-text mt-2 grid gap-1 text-sm leading-6">
                      {memorySnapshot.canonFacts.slice(-6).map((fact, index) => (
                        <li
                          key={`${fact.fact}-${index}`}
                          className="data-card rounded-md px-3 py-1"
                        >
                          {fact.fact}
                          {fact.must_not?.length ? (
                            <span className="danger-text ml-2 text-xs">禁写：{fact.must_not.join(" / ")}</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="grid gap-2 lg:grid-cols-2">
                  <MemoryPreview title="共性问题" content={memorySnapshot.commonMistakes} />
                  <MemoryPreview title="题材经验" content={memorySnapshot.genreExperience} />
                  <MemoryPreview title="本书技能记忆" content={memorySnapshot.novelSkillMemory} />
                  <MemoryPreview title="参考画像" content={memorySnapshot.referenceProfiles} />
                </div>
                {memorySnapshot.modelCalls.length > 0 && (
                  <div>
                    <h3 className="muted-text text-xs font-semibold uppercase tracking-[0.16em]">Model Calls</h3>
                    <div className="mt-2 grid gap-2 md:grid-cols-2">
                      {memorySnapshot.modelCalls.map((call, index) => (
                        <div
                          key={`${call.at}-${call.operation}-${index}`}
                          className="data-card soft-text rounded-md px-3 py-2 text-xs leading-5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#e8f5f1]">{call.operation || "model-call"}</span>
                            <span className={call.status === "ERROR" ? "danger-text" : "accent-text"}>
                              {call.status || "UNKNOWN"}
                            </span>
                          </div>
                          <p className="muted-text mt-1 break-all">
                            {call.model || "unknown model"} · {call.durationMs ?? 0}ms
                          </p>
                          {call.error && <p className="danger-text mt-1">{call.error}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <button className="secondary-button w-full" onClick={() => refreshMemory()} disabled={!activeSlug || Boolean(busy)}>
                  <RefreshCcw size={15} />
                  刷新记忆快照
                </button>
              </div>
            ) : (
              <div className="data-card soft-text rounded-md px-3 py-2 text-sm leading-6">
                当前作品的 Common 经验、本书技能记忆、正典事实和参考画像会在这里汇合。
              </div>
            )}
          </ToolPanel>

          <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
            <ToolPanel icon={<NotebookTabs size={18} />} title="完本复盘">
              <textarea
                className="textarea h-24"
                value={retrospective}
                onChange={(event) => setRetrospective(event.target.value)}
                aria-label="复盘笔记"
              />
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <button className="secondary-button" onClick={markNovelComplete} disabled={!activeSlug || Boolean(busy)}>
                  标记完本
                </button>
                <button className="primary-button" onClick={writeRetrospective} disabled={!activeSlug || !isComplete || Boolean(busy)}>
                  写入 Obsidian
                </button>
              </div>
              {!isComplete && (
                <p className="muted-text mt-2 text-xs leading-5">
                  完本复盘会沉淀到 Common 和本书技能记忆；请先在审稿通过后推进章节，再标记完本。
                </p>
              )}
            </ToolPanel>

            <section className="tool-panel p-4">
              <h2 className="tool-panel-title mb-3 text-sm font-semibold">运行记录</h2>
              {busy && <p className="mb-3 rounded-md border border-[#ffd37a]/35 bg-[#ffd37a]/10 px-3 py-2 text-sm text-[#ffe7ad]">正在执行：{busy}</p>}
              <div className="space-y-2">
                {logs.map((log, index) => (
                  <div key={`${log.title}-${index}`} className="data-card rounded-md p-3">
                    <p className="text-sm font-medium text-[#e8f5f1]">{log.title}</p>
                    <p className="soft-text mt-1 whitespace-pre-wrap text-xs leading-5">{log.detail}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </section>
      </div>
    </main>
      {pathPickerTarget && (
        <PathPickerDialog
          initialPath={pathPickerTarget === "savePath" ? savePath : outlineInput}
          allowFiles={pathPickerTarget === "outline" && outlineSource === "LOCAL_FILE"}
          onClose={() => setPathPickerTarget(null)}
          onSelect={(path) => {
            if (pathPickerTarget === "savePath") {
              setSavePath(path);
            } else {
              setOutlineInput(path);
            }
            setPathPickerTarget(null);
          }}
        />
      )}
    </>
  );
}

function StatusPill({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="status-pill inline-flex min-h-10 items-center gap-2 rounded-md px-3 py-2">
      <span className="accent-text">{icon}</span>
      <span className="truncate">{label}</span>
    </span>
  );
}

function ToolPanel({
  icon,
  title,
  children,
  className = "",
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`tool-panel p-4 ${className}`}>
      <div className="mb-3 flex items-center gap-2">
        <span className="accent-text">{icon}</span>
        <h2 className="tool-panel-title text-sm font-semibold">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function FieldShell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1">
      <span className="muted-text text-[11px] font-semibold">{label}</span>
      {children}
    </label>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="data-card rounded-md px-3 py-2">
      <p className="muted-text text-xs">{label}</p>
      <p className="mt-1 truncate text-sm font-semibold text-[#e8f5f1]">{displayMetricValue(value)}</p>
    </div>
  );
}

function ReviewList({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div>
      <h3 className="muted-text text-xs font-semibold uppercase tracking-[0.16em]">{title}</h3>
      <ul className="soft-text mt-2 space-y-1 text-sm leading-6">
        {(items.length ? items : [empty]).map((item) => (
          <li key={item} className="data-card rounded-md px-3 py-1">
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AgentEditor({
  role,
  agent,
  onChange,
  onProviderChange,
  onCredentialChange,
  onInherit,
}: {
  role: AgentRole;
  agent: AgentDefinition;
  onChange: (patch: Partial<AgentDefinition>) => void;
  onProviderChange: (patch: Partial<ProviderConfig>) => void;
  onCredentialChange: (value: string) => void;
  onInherit: () => void;
}) {
  const provider = agent.provider;
  return (
    <div className="data-card rounded-md px-3 py-2">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-[#e8f5f1]">{agentRoleLabels[role]} Agent</p>
        <button type="button" className="secondary-button min-h-8 px-2 py-1 text-xs" onClick={onInherit}>
          继承主模型
        </button>
      </div>
      <input
        className="input"
        value={agent.name}
        onChange={(event) => onChange({ name: event.target.value })}
        aria-label={`${agentRoleLabels[role]} Agent 名称`}
      />
      <textarea
        className="textarea mt-2 h-28 text-xs leading-5"
        value={agent.definition}
        onChange={(event) => onChange({ definition: event.target.value })}
        aria-label={`${agentRoleLabels[role]} Agent 定义词`}
      />
      <div className="mt-2 grid gap-2">
        <input
          className="input"
          value={provider?.baseUrl ?? ""}
          onChange={(event) => onProviderChange({ baseUrl: event.target.value })}
          placeholder="独立 baseUrl"
          aria-label={`${agentRoleLabels[role]} Agent baseUrl`}
        />
        <input
          className="input"
          value={provider?.model ?? ""}
          onChange={(event) => onProviderChange({ model: event.target.value })}
          placeholder="独立模型名"
          aria-label={`${agentRoleLabels[role]} Agent 模型`}
        />
        <div className="grid gap-2 sm:grid-cols-[1fr_80px_120px_92px]">
          <input
            className="input"
            value={provider?.apiKey ?? provider?.apiKeyRef ?? ""}
            onChange={(event) => onCredentialChange(event.target.value)}
            placeholder="API key 或环境变量"
            aria-label={`${agentRoleLabels[role]} Agent API key 或环境变量`}
          />
          <input
            className="input"
            type="number"
            step="0.1"
            value={provider?.temperature ?? ""}
            onChange={(event) => onProviderChange({ temperature: Number(event.target.value) })}
            placeholder="温度"
            aria-label={`${agentRoleLabels[role]} Agent temperature`}
          />
          <input
            className="input"
            type="number"
            value={provider?.contextTokens ?? ""}
            onChange={(event) => onProviderChange({ contextTokens: Number(event.target.value) })}
            placeholder="上下文"
            aria-label={`${agentRoleLabels[role]} Agent contextTokens`}
          />
          <input
            className="input"
            type="number"
            value={provider?.maxTokens ?? ""}
            onChange={(event) => onProviderChange({ maxTokens: Number(event.target.value) })}
            placeholder="输出"
            aria-label={`${agentRoleLabels[role]} Agent maxTokens`}
          />
        </div>
      </div>
    </div>
  );
}

function PathPickerDialog({
  initialPath,
  allowFiles,
  onClose,
  onSelect,
}: {
  initialPath: string;
  allowFiles: boolean;
  onClose: () => void;
  onSelect: (path: string) => void;
}) {
  const [path, setPath] = useState(initialPath);
  const [listing, setListing] = useState<PathListResult | null>(null);
  const [error, setError] = useState("");

  async function loadPath(nextPath = path) {
    setError("");
    try {
      const result = await postJson<PathListResult>("/api/paths/list", { path: nextPath });
      setListing(result);
      setPath(result.currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "路径读取失败");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="tool-panel max-h-[80vh] w-full max-w-2xl overflow-hidden p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="tool-panel-title text-sm font-semibold">选择本地路径</h2>
          <button type="button" className="secondary-button min-h-8 px-2 py-1 text-xs" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_80px_80px]">
          <input className="input" value={path} onChange={(event) => setPath(event.target.value)} aria-label="当前路径" />
          <button type="button" className="secondary-button" onClick={() => loadPath(path)}>
            打开
          </button>
          <button type="button" className="primary-button" onClick={() => onSelect(path)}>
            选择
          </button>
        </div>
        {error && <p className="danger-text mt-2 text-xs leading-5">{error}</p>}
        <div className="mt-3 max-h-[52vh] space-y-2 overflow-auto pr-1">
          {listing?.parentPath && (
            <button type="button" className="data-card w-full rounded-md px-3 py-2 text-left" onClick={() => loadPath(listing.parentPath)}>
              <span className="block text-sm font-semibold text-[#e8f5f1]">..</span>
              <span className="muted-text text-xs">{listing.parentPath}</span>
            </button>
          )}
          {listing?.entries.map((entry) => (
            <button
              key={entry.path}
              type="button"
              className="data-card w-full rounded-md px-3 py-2 text-left"
              onClick={() => {
                if (entry.kind === "directory") {
                  void loadPath(entry.path);
                } else if (allowFiles) {
                  onSelect(entry.path);
                }
              }}
            >
              <span className="block text-sm font-semibold text-[#e8f5f1]">
                {entry.kind === "directory" ? "文件夹" : "文件"} · {entry.name}
              </span>
              <span className="muted-text break-all text-xs">{entry.path}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function MemoryPreview({ title, content }: { title: string; content: string }) {
  return (
    <div className="data-card rounded-md px-3 py-2">
      <h3 className="muted-text text-xs font-semibold uppercase tracking-[0.16em]">{title}</h3>
      <pre className="soft-text mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-5">
        {cleanMemoryText(content)}
      </pre>
    </div>
  );
}
