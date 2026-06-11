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

const defaultProvider = {
  baseUrl: "https://api.openai.com/v1",
  apiKeyRef: "OPENAI_API_KEY",
  model: "gpt-4.1",
  temperature: 0.8,
  maxTokens: 4000,
};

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
  const [chapterGoal, setChapterGoal] = useState("主角在雪夜收到第一条账本线索。");
  const [chapterNumber, setChapterNumber] = useState(1);
  const [chapterPlanMarkdown, setChapterPlanMarkdown] = useState("");
  const [confirmedChapterPlanMarkdown, setConfirmedChapterPlanMarkdown] = useState("");
  const [draft, setDraft] = useState("");
  const [reviewReport, setReviewReport] = useState<ReviewReport | null>(null);
  const [acceptedChapter, setAcceptedChapter] = useState<AcceptedChapter | null>(null);
  const [retrospective, setRetrospective] = useState("第一卷节奏偏慢，人物声纹在第三章后变稳定。");
  const [canonFact, setCanonFact] = useState("主角不能读古代文字。");
  const [canonKnownBy, setCanonKnownBy] = useState("主角");
  const [canonMustNot, setCanonMustNot] = useState("主角直接读懂古代文字");
  const [useModel, setUseModel] = useState(false);
  const [provider, setProvider] = useState(defaultProvider);
  const [skillLibrary, setSkillLibrary] = useState<SkillLibrary | null>(null);
  const [memorySnapshot, setMemorySnapshot] = useState<NovelMemorySnapshot | null>(null);
  const [busy, setBusy] = useState("");
  const [logs, setLogs] = useState<LogEntry[]>([]);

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
      })
      .catch((error: Error) => addLog("读取作品失败", error.message));

    fetch("/api/skills")
      .then((res) => res.json())
      .then((payload: ApiResult<SkillLibrary>) => setSkillLibrary(payload.data || null))
      .catch((error: Error) => addLog("读取技能库失败", error.message));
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
        setAcceptedChapter(null);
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

  function testProviderConnection() {
    run<ProviderConnectionTestResult>(
      "测试模型连接",
      () => postJson("/api/model/test", provider),
      (result) => {
        addLog("模型连接", `${result.model} · ${result.durationMs}ms · OK`);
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
        }),
      (plan) => {
        setChapterPlanMarkdown(plan.markdown);
        setConfirmedChapterPlanMarkdown("");
        setReviewReport(null);
        setAcceptedChapter(null);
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
        }),
      (plan) => {
        setConfirmedChapterPlanMarkdown(plan.markdown);
      },
    );
  }

  function draftChapter() {
    if (!activeSlug) return;
    const providerConfig = useModel ? provider : undefined;
    run<{ content: string }>(
      "生成正文",
      () =>
        postJson("/api/chapters/draft", {
          novelSlug: activeSlug,
          chapterNumber,
          goal: chapterGoal,
          plan: chapterPlanMarkdown,
          provider: providerConfig,
        }),
      (value) => {
        setDraft(value.content);
        setReviewReport(null);
        setAcceptedChapter(null);
      },
    );
  }

  function reviewChapter() {
    if (!activeSlug || !draft) return;
    const providerConfig = useModel ? provider : undefined;
    run<ReviewReport>(
      "多 agent 审稿",
      () =>
        postJson(`/api/chapters/${chapterNumber}/review`, {
          novelSlug: activeSlug,
          content: draft,
          provider: providerConfig,
        }),
      (report) => {
        setReviewReport(report);
        setAcceptedChapter(null);
      },
    );
  }

  function reviseDraft() {
    if (!activeSlug || !draft) return;
    const providerConfig = useModel ? provider : undefined;
    run<{ content: string; review?: ReviewReport }>(
      "修订回归",
      () =>
        postJson(`/api/chapters/${chapterNumber}/revise`, {
          novelSlug: activeSlug,
          content: draft,
          provider: providerConfig,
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
            }),
          (report) => {
            setReviewReport(report);
            setAcceptedChapter(null);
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
        }),
      (accepted) => {
        setAcceptedChapter(accepted);
        refreshMemory();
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
        }),
      (completed) => {
        const updateStatus = (novel: NovelProject): NovelProject =>
          novel.slug === activeSlug ? { ...novel, status: completed.status, updatedAt: completed.completedAt } : novel;
        setNovels((items) => items.map(updateStatus));
        setActiveNovel((novel) => (novel ? updateStatus(novel) : novel));
        refreshMemory();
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
        }),
      () => refreshMemory(),
    );
  }

  return (
    <main className="min-h-screen bg-[#f7f7f4] text-[#20231f]">
      <header className="border-b border-[#d8d6cc] bg-[#fbfaf7]">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#6b705f]">
              Local Novel Studio
            </p>
            <h1 className="text-2xl font-semibold text-[#1d241f]">网文写作工作台</h1>
          </div>
          <div className="grid gap-2 text-sm text-[#4b5148] sm:grid-cols-3">
            <StatusPill icon={<ShieldCheck size={16} />} label="本地文件仓库" />
            <StatusPill icon={<NotebookTabs size={16} />} label={vaultPath} />
            <StatusPill icon={<CheckCircle2 size={16} />} label="人审关卡默认开启" />
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <section className="rounded-lg border border-[#d8d6cc] bg-white p-4">
            <div className="mb-3 flex items-center gap-2">
              <BookOpen size={18} />
              <h2 className="text-sm font-semibold">作品</h2>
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
            <div className="mt-4 space-y-2">
              {novels.map((novel) => (
                <button
                  key={novel.slug}
                  className={`w-full rounded-md border px-3 py-2 text-left text-sm ${
                    activeSlug === novel.slug
                      ? "border-[#315c45] bg-[#edf4ee]"
                      : "border-[#e4e1d8] bg-[#fbfaf7]"
                  }`}
                  onClick={() => {
                    setActiveNovel(novel);
                    setMemorySnapshot(null);
                    setChapterPlanMarkdown("");
                    setConfirmedChapterPlanMarkdown("");
                    setDraft("");
                    setReviewReport(null);
                    setAcceptedChapter(null);
                  }}
                >
                  <span className="block font-medium">{novel.title}</span>
                  <span className="text-xs text-[#697064]">{novel.genre} · {novel.status}</span>
                </button>
              ))}
            </div>
          </section>
        </aside>

        <section className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <ToolPanel icon={<Library size={18} />} title="参考学习">
              <form className="grid gap-2" onSubmit={importReference}>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    className={`secondary-button ${referenceKind === "LOCAL_FILE" ? "border-[#315c45] bg-[#edf4ee]" : ""}`}
                    onClick={() => setReferenceKind("LOCAL_FILE")}
                  >
                    本地文件
                  </button>
                  <button
                    type="button"
                    className={`secondary-button ${referenceKind === "LEGAL_URL" ? "border-[#315c45] bg-[#edf4ee]" : ""}`}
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
                <button className="icon-button" onClick={searchReferences} disabled={Boolean(busy)}>
                  <Search size={17} />
                </button>
              </div>
              {referenceCandidates.length > 0 && (
                <div className="mt-3 space-y-2">
                  {referenceCandidates.slice(0, 5).map((candidate) => (
                    <button
                      key={`${candidate.title}-${candidate.url}`}
                      type="button"
                      className="w-full rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-2 text-left"
                      onClick={() => selectReferenceCandidate(candidate)}
                    >
                      <span className="block text-sm font-medium text-[#26332b]">{candidate.title}</span>
                      <span className="mt-1 block break-all text-xs text-[#697064]">{candidate.url}</span>
                      <span className="mt-1 block text-xs leading-5 text-[#555d53]">{candidate.sourcePolicy}</span>
                    </button>
                  ))}
                </div>
              )}
            </ToolPanel>

            <ToolPanel icon={<ShieldCheck size={18} />} title="技能库">
              <div className="grid gap-2 text-sm text-[#4f584f] sm:grid-cols-3">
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

          <div className="grid gap-4 xl:grid-cols-2">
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

            <ToolPanel icon={<Sparkles size={18} />} title="章节闭环">
              <div className="grid gap-2 sm:grid-cols-[120px_1fr]">
                <input
                  className="input"
                  type="number"
                  value={chapterNumber}
                  onChange={(event) => {
                    setChapterNumber(Number(event.target.value));
                    setChapterPlanMarkdown("");
                    setConfirmedChapterPlanMarkdown("");
                    setReviewReport(null);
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
                    setAcceptedChapter(null);
                  }}
                  aria-label="章节目标"
                />
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-5">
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
                <button className="secondary-button" onClick={reviseDraft} disabled={!draft || Boolean(busy)}>
                  <RefreshCcw size={15} />
                  修订
                </button>
              </div>
              <textarea
                className="textarea mt-3 h-36 font-mono text-xs leading-5"
                value={chapterPlanMarkdown}
                onChange={(event) => setChapterPlanMarkdown(event.target.value)}
                placeholder="先点击“规划”，确认或修改章节规格后再起草。"
                aria-label="章节规格"
              />
              <div className="mt-2 flex flex-col gap-2 rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-2 text-xs leading-5 text-[#596156] sm:flex-row sm:items-center sm:justify-between">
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
            </ToolPanel>
          </div>

          <ToolPanel icon={<Settings2 size={18} />} title="模型 API">
            <label className="mb-3 flex items-center gap-2 text-sm font-medium text-[#343a33]">
              <input
                type="checkbox"
                checked={useModel}
                onChange={(event) => setUseModel(event.target.checked)}
                className="h-4 w-4 accent-[#315c45]"
              />
              画像、起草、审稿、修订使用 OpenAI 兼容接口
            </label>
            <div className="grid gap-2 md:grid-cols-[1.2fr_1fr_1fr_100px_120px]">
              <input
                className="input"
                value={provider.baseUrl}
                onChange={(event) => setProvider({ ...provider, baseUrl: event.target.value })}
                aria-label="模型 baseUrl"
              />
              <input
                className="input"
                value={provider.model}
                onChange={(event) => setProvider({ ...provider, model: event.target.value })}
                aria-label="模型名称"
              />
              <input
                className="input"
                value={provider.apiKeyRef}
                onChange={(event) => setProvider({ ...provider, apiKeyRef: event.target.value })}
                aria-label="API key 环境变量名"
              />
              <input
                className="input"
                type="number"
                step="0.1"
                value={provider.temperature}
                onChange={(event) => setProvider({ ...provider, temperature: Number(event.target.value) })}
                aria-label="temperature"
              />
              <input
                className="input"
                type="number"
                value={provider.maxTokens}
                onChange={(event) => setProvider({ ...provider, maxTokens: Number(event.target.value) })}
                aria-label="maxTokens"
              />
            </div>
            <p className="mt-2 text-xs leading-5 text-[#697064]">
              真实 API key 只放在本机 `.env.local`，这里填写环境变量名，避免把密钥写入页面状态或 Obsidian。
            </p>
            <button className="secondary-button mt-3 w-full" onClick={testProviderConnection} disabled={Boolean(busy)}>
              测试连接
            </button>
          </ToolPanel>

          <section className="rounded-lg border border-[#d8d6cc] bg-white">
            <div className="border-b border-[#e5e1d6] px-4 py-3">
              <h2 className="text-sm font-semibold">正文草稿</h2>
            </div>
            <textarea
              className="min-h-[320px] w-full resize-y bg-[#fffdf8] p-4 font-mono text-sm leading-7 outline-none"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setReviewReport(null);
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
                        ? "border-[#e0b9ae] bg-[#fff5f1] text-[#7a352c]"
                        : "border-[#c8d8c5] bg-[#edf4ee] text-[#315c45]"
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
                      <span className="rounded-md border border-[#c8d8c5] bg-[#edf4ee] px-3 py-2 text-sm text-[#315c45]">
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
                    <div key={agent.agent} className="rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#26332b]">{agent.agent}</p>
                        <p className="text-sm font-semibold text-[#315c45]">{agent.score}</p>
                      </div>
                      {agent.issues.length > 0 && (
                        <p className="mt-1 text-xs leading-5 text-[#8a3a2f]">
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
              <p className="rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-2 text-sm text-[#63695e]">
                生成或粘贴正文后点击“审稿”，这里会显示连续性、正典、声纹、反 AI 味、网文节奏和文学性评分。
              </p>
            )}
          </ToolPanel>

          <ToolPanel icon={<NotebookTabs size={18} />} title="记忆仓库">
            {memorySnapshot ? (
              <div className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Metric label="作品" value={memorySnapshot.title} />
                  <Metric label="状态" value={memorySnapshot.status} />
                  <Metric label="正典事实" value={String(memorySnapshot.canonFacts.length)} />
                </div>
                <div className="rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-2">
                  <p className="text-xs font-semibold text-[#697064]">Obsidian 路径</p>
                  <p className="mt-1 break-all text-xs leading-5 text-[#3f463e]">{memorySnapshot.vaultPath}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {memorySnapshot.obsidianLinks.map((link) => (
                      <span key={link} className="rounded border border-[#d8d6cc] bg-white px-2 py-1 text-xs text-[#4f584f]">
                        {link}
                      </span>
                    ))}
                  </div>
                </div>
                {memorySnapshot.canonFacts.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase text-[#697064]">Canon Facts</h3>
                    <ul className="mt-2 grid gap-1 text-sm leading-6 text-[#3f463e]">
                      {memorySnapshot.canonFacts.slice(-6).map((fact, index) => (
                        <li
                          key={`${fact.fact}-${index}`}
                          className="rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-1"
                        >
                          {fact.fact}
                          {fact.must_not?.length ? (
                            <span className="ml-2 text-xs text-[#8a3a2f]">禁写：{fact.must_not.join(" / ")}</span>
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
                    <h3 className="text-xs font-semibold uppercase text-[#697064]">Model Calls</h3>
                    <div className="mt-2 grid gap-2 md:grid-cols-2">
                      {memorySnapshot.modelCalls.map((call, index) => (
                        <div
                          key={`${call.at}-${call.operation}-${index}`}
                          className="rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-2 text-xs leading-5 text-[#3f463e]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#26332b]">{call.operation || "model-call"}</span>
                            <span className={call.status === "ERROR" ? "text-[#8a3a2f]" : "text-[#315c45]"}>
                              {call.status || "UNKNOWN"}
                            </span>
                          </div>
                          <p className="mt-1 break-all text-[#697064]">
                            {call.model || "unknown model"} · {call.durationMs ?? 0}ms
                          </p>
                          {call.error && <p className="mt-1 text-[#8a3a2f]">{call.error}</p>}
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
              <div className="rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-2 text-sm leading-6 text-[#63695e]">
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
                <p className="mt-2 text-xs leading-5 text-[#697064]">
                  完本复盘会沉淀到 Common 和本书技能记忆；请先在审稿通过后推进章节，再标记完本。
                </p>
              )}
            </ToolPanel>

            <section className="rounded-lg border border-[#d8d6cc] bg-white p-4">
              <h2 className="mb-3 text-sm font-semibold">运行记录</h2>
              {busy && <p className="mb-3 rounded-md bg-[#fff4d8] px-3 py-2 text-sm">正在执行：{busy}</p>}
              <div className="space-y-2">
                {logs.map((log, index) => (
                  <div key={`${log.title}-${index}`} className="rounded-md border border-[#e7e2d5] bg-[#fbfaf7] p-3">
                    <p className="text-sm font-medium">{log.title}</p>
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-[#63695e]">{log.detail}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </section>
      </div>
    </main>
  );
}

function StatusPill({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-md border border-[#d8d6cc] bg-white px-3 py-2">
      {icon}
      {label}
    </span>
  );
}

function ToolPanel({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-[#d8d6cc] bg-white p-4">
      <div className="mb-3 flex items-center gap-2">
        {icon}
        <h2 className="text-sm font-semibold">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-2">
      <p className="text-xs text-[#697064]">{label}</p>
      <p className="mt-1 truncate text-sm font-semibold text-[#26332b]">{value}</p>
    </div>
  );
}

function ReviewList({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase text-[#697064]">{title}</h3>
      <ul className="mt-2 space-y-1 text-sm leading-6 text-[#3f463e]">
        {(items.length ? items : [empty]).map((item) => (
          <li key={item} className="rounded-md bg-[#fbfaf7] px-3 py-1">
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function MemoryPreview({ title, content }: { title: string; content: string }) {
  return (
    <div className="rounded-md border border-[#e4e1d8] bg-[#fbfaf7] px-3 py-2">
      <h3 className="text-xs font-semibold uppercase text-[#697064]">{title}</h3>
      <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-5 text-[#3f463e]">
        {content}
      </pre>
    </div>
  );
}
