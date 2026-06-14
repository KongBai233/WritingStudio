import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSkillPrompt } from "./skills";
import { createWorkspaceStore } from "./storage";
import { readAgentConfig, saveAgentConfig } from "./agents";
import {
  createChapterDraft,
  createChapterPlan,
  confirmChapterPlan,
  createReferenceProfile,
  appendCanonFact,
  acceptChapterAfterReview,
  completeNovel,
  importReferenceSource,
  readNovelMemorySnapshot,
  reviseChapter,
  optimizeChapter,
  runChapterReview,
  runChapterSelfReview,
  runSerialChapters,
  importNovelOutline,
  createStoryArcPlan,
  searchReferenceCandidates,
  writeNovelRetrospective,
} from "./workflows";

describe("writing workflows", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.TEST_WRITING_KEY;
  });

  async function draftWithConfirmedPlan(
    store: ReturnType<typeof createWorkspaceStore>,
    input: { novelSlug: string; chapterNumber: number; goal: string; plan?: string; provider?: unknown },
  ) {
    const plan = await createChapterPlan(store, {
      novelSlug: input.novelSlug,
      chapterNumber: input.chapterNumber,
      goal: input.goal,
    });
    const confirmedPlan = input.plan ?? plan.markdown;
    await confirmChapterPlan(store, {
      novelSlug: input.novelSlug,
      chapterNumber: input.chapterNumber,
      goal: input.goal,
      plan: confirmedPlan,
    });
    return createChapterDraft(store, { ...input, plan: confirmedPlan });
  }

  it("imports a local reference and creates a transferable style profile", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const source = join(root, "reference.txt");
    await writeFile(source, "第一章\n雪落在城墙上。刀客没有回头，只听见灯芯啪地炸了一声。", "utf8");
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "雪夜刀灯",
        genre: "玄幻",
        targetWords: 1200000,
        logline: "边城刀客寻找失踪宗门账本。",
      });
      const reference = await importReferenceSource(store, {
        novelSlug: novel.slug,
        kind: "LOCAL_FILE",
        source,
        note: "合法本地样本",
      });
      const profile = await createReferenceProfile(store, reference.id);

      expect(profile.constraints).toContain("只迁移节奏、视角、冲突密度和语言画像，不复刻原文情节。");
      expect(profile.rhythm).toContain("短句");
      await expect(
        store.readText(["Novels", novel.slug, "References", `${reference.id}.profile.md`]),
      ).resolves.toContain("结构画像");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("adds reference-specific names and signature phrases to style profile copy guards", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const source = join(root, "reference-with-names.txt");
    await writeFile(
      source,
      "Silver Phoenix Tower opened above the winter market. Lord Ashen carried the Black Mirror Key through Moonfall Gate.",
      "utf8",
    );
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Copy Guard Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for reference copy guard tests.",
      });
      const reference = await importReferenceSource(store, {
        novelSlug: novel.slug,
        kind: "LOCAL_FILE",
        source,
        note: "legal local sample",
      });

      const profile = await createReferenceProfile(store, reference.id);

      expect(profile.constraints.join("\n")).toContain("do not reuse reference-specific terms");
      expect(profile.constraints.join("\n")).toContain("Silver Phoenix Tower");
      expect(profile.constraints.join("\n")).toContain("Lord Ashen");
      await expect(
        store.readText(["Novels", novel.slug, "References", `${reference.id}.profile.md`]),
      ).resolves.toContain("Silver Phoenix Tower");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("updates the Obsidian reference profile index after profiling a reference", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const source = join(root, "reference-index.txt");
    await writeFile(
      source,
      "Silver Phoenix Tower opened above the winter market. Lord Ashen carried the Black Mirror Key through Moonfall Gate.",
      "utf8",
    );
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Reference Index Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for reference profile index tests.",
      });
      const reference = await importReferenceSource(store, {
        novelSlug: novel.slug,
        kind: "LOCAL_FILE",
        source,
        note: "legal local sample",
      });

      await createReferenceProfile(store, reference.id);

      const index = await store.readText(["Novels", novel.slug, "References", "profiles.md"]);
      const snapshot = await readNovelMemorySnapshot(store, novel.slug);
      expect(index).toContain(`# ${reference.id}`);
      expect(index).toContain("## 节奏");
      expect(index).toContain("## 钩子");
      expect(index).toContain("do not reuse reference-specific terms");
      expect(snapshot.referenceProfiles).toContain("Silver Phoenix Tower");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("uses provider to create a reference style profile without leaking secrets or copying source terms", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const source = join(root, "model-reference.txt");
    await writeFile(
      source,
      "Silver Phoenix Tower opened above the winter market. Lord Ashen carried the Black Mirror Key through Moonfall Gate.",
      "utf8",
    );
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-reference-profile";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  rhythm: "冷开场后用三段递进制造压力，句群长度交替。",
                  conflictDensity: "冲突靠物件和身份压力外化，不解释设定。",
                  pointOfView: "近距离第三人称，只保留视角角色能确认的信息。",
                  voice: "克制、硬质、以动作和感官细节承载心理。",
                  hooks: ["物件异动", "身份压迫", "未兑现承诺"],
                  constraints: ["只学习节奏、视角、冲突密度和句式组织。"],
                }),
              },
            },
          ],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Model Profile Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for provider-powered reference profile tests.",
      });
      const reference = await importReferenceSource(store, {
        novelSlug: novel.slug,
        kind: "LOCAL_FILE",
        source,
        note: "legal local sample",
      });

      const profile = await createReferenceProfile(store, reference.id, {
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "profile-pro",
          temperature: 0.2,
          maxTokens: 1200,
        },
      });

      expect(profile.rhythm).toContain("三段递进");
      expect(profile.constraints.join("\n")).toContain("不复刻原文情节");
      expect(profile.constraints.join("\n")).toContain("do not reuse reference-specific terms");
      expect(profile.constraints.join("\n")).toContain("Silver Phoenix Tower");
      expect(fetchMock).toHaveBeenCalledOnce();
      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(requestBody).toContain("只输出 JSON");
      expect(requestBody).toContain("结构画像");
      expect(requestBody).toContain("Silver Phoenix Tower");
      expect(requestBody).not.toContain("sk-reference-profile");

      const modelCalls = await store.readText(["Novels", novel.slug, "Model Calls.jsonl"]);
      expect(modelCalls).toContain('"operation":"reference-profile"');
      expect(modelCalls).toContain('"apiKey":"***"');
      expect(modelCalls).not.toContain("sk-reference-profile");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("blocks chapter review when prose reuses guarded reference-specific terms", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const source = join(root, "reference-copy-terms.txt");
    await writeFile(
      source,
      "Silver Phoenix Tower opened above the winter market. Lord Ashen carried the Black Mirror Key through Moonfall Gate.",
      "utf8",
    );
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Reference Guard Review Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for reference guard review tests.",
      });
      const reference = await importReferenceSource(store, {
        novelSlug: novel.slug,
        kind: "LOCAL_FILE",
        source,
        note: "legal local sample",
      });
      await createReferenceProfile(store, reference.id);

      const report = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content:
          "Mara stopped below Silver Phoenix Tower. The sealed letter cut her palm, and the watch bell rang before Lord Ashen's old sigil burned through the wax.",
      });

      expect(report.status).toBe("BLOCKED");
      expect(report.requiredFixes.join("\n")).toContain("Reference copy guard");
      expect(report.requiredFixes.join("\n")).toContain("Silver Phoenix Tower");
      expect(report.requiredFixes.join("\n")).toContain("Lord Ashen");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("uses provider as an additional review agent while keeping local hard gates", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-review";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  agent: "model-editor",
                  score: 94,
                  issues: [],
                  suggestions: ["保留物件压力，削薄说明句。"],
                }),
              },
            },
          ],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Model Review Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for model review tests.",
      });

      const report = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content:
          "Mara pressed the sealed letter under her palm, but 命运的齿轮开始转动 and everything suddenly became meaningful.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "review-pro",
          temperature: 0.2,
          maxTokens: 1200,
        },
      });

      expect(fetchMock).toHaveBeenCalledOnce();
      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(requestBody).toContain("多 agent 审稿");
      expect(requestBody).toContain("只输出 JSON");
      expect(requestBody).not.toContain("sk-review");
      expect(report.agents.map((agent) => agent.agent)).toContain("model-editor");
      expect(report.status).toBe("BLOCKED");
      expect(report.requiredFixes.join("\n")).toContain("命运的齿轮");
      expect(report.suggestions.join("\n")).toContain("削薄说明句");

      const modelCalls = await store.readText(["Novels", novel.slug, "Model Calls.jsonl"]);
      expect(modelCalls).toContain('"operation":"chapter-review"');
      expect(modelCalls).toContain('"apiKey":"***"');
      expect(modelCalls).not.toContain("sk-review");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("plans, drafts, reviews, revises, and records a chapter", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "雪夜刀灯",
        genre: "玄幻",
        targetWords: 1200000,
        logline: "边城刀客寻找失踪宗门账本。",
      });

      const plan = await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "主角在雪夜收到第一条账本线索。",
      });
      const draft = await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: plan.goal,
        plan: plan.markdown,
      });
      const review = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: draft.content,
      });
      const revision = await reviseChapter(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: draft.content,
      });

      expect(plan.mustHappen[0]).toContain("主角在雪夜收到第一条账本线索");
      expect(draft.content).toContain("雪夜刀灯");
      expect(draft.content).not.toContain("这一章的目标");
      expect(draft.content).not.toContain("不是解释世界");
      expect(review.agents).toHaveLength(6);
      expect(revision.content).toContain("修订记录");
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0001.md"]),
      ).resolves.toContain("雪夜刀灯");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("uses the configured OpenAI-compatible provider when drafting", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "# 雪夜刀灯 第 1 章\n\n刀光从雪里抬起来。" } }],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "雪夜刀灯",
        genre: "玄幻",
        targetWords: 1200000,
        logline: "边城刀客寻找失踪宗门账本。",
      });

      const draft = await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "主角在雪夜收到第一条账本线索。",
        plan: "必须以场景推进，不要元叙述。",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      expect(draft.content).toContain("刀光从雪里抬起来");
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(fetchMock.mock.calls[0][0]).toBe("https://api.example.test/v1/chat/completions");
      expect(String((fetchMock.mock.calls[0][1] as RequestInit).body)).toContain("稳定写作技能库");
      expect(String((fetchMock.mock.calls[0][1] as RequestInit).body)).toContain("promptVersion: writing-skills-v1");
      expect(draft.content).not.toContain("sk-test");
      expect(String((fetchMock.mock.calls[0][1] as RequestInit).body)).not.toContain("sk-test");
      const modelCalls = await store.readText(["Novels", novel.slug, "Model Calls.jsonl"]);
      expect(modelCalls).toContain("writer-pro");
      expect(modelCalls).toContain('"apiKey":"***"');
      expect(modelCalls).not.toContain("sk-test");
      expect(modelCalls).not.toContain("刀光从雪里抬起来");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("redacts secrets from failed model call logs", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      throw new Error("upstream rejected Authorization Bearer sk-test");
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Model Failure Log Test",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for failed model call logs.",
      });

      await expect(
        draftWithConfirmedPlan(store, {
          novelSlug: novel.slug,
          chapterNumber: 1,
          goal: "Mara tests a failed model request.",
          plan: "The error log must be redacted.",
          provider: {
            baseUrl: "https://api.example.test/v1",
            apiKeyRef: "TEST_WRITING_KEY",
            model: "writer-pro",
            temperature: 0.8,
            maxTokens: 1200,
          },
        }),
      ).rejects.toThrow("sk-test");

      const modelCalls = await store.readText(["Novels", novel.slug, "Model Calls.jsonl"]);
      expect(modelCalls).toContain('"status":"ERROR"');
      expect(modelCalls).toContain('"apiKey":"***"');
      expect(modelCalls).not.toContain("sk-test");
      expect(modelCalls).not.toContain("Bearer");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("uses the configured OpenAI-compatible provider when revising from a blocked review", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content:
                  "Mara pressed the sealed letter under her palm; the candle guttered near the archive door, and the wax cracked before she touched it.",
              },
            },
          ],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Model Revision Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for model revision tests.",
      });
      await appendCanonFact(store, {
        novelSlug: novel.slug,
        fact: "Mara cannot read ancient script.",
        knownBy: ["Mara"],
        mustNot: ["Mara reads ancient script"],
        source: "test",
      });
      const blocked = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara reads ancient script. Everything finally settled.",
      });

      const revision = await reviseChapter(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara reads ancient script. Everything finally settled.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      expect(blocked.status).toBe("BLOCKED");
      expect(revision.content).toContain("wax cracked before she touched it");
      expect(fetchMock).toHaveBeenCalledOnce();
      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      const messages = (JSON.parse(requestBody) as { messages: Array<{ content: string }> }).messages;
      const prompt = messages.map((message) => message.content).join("\n");
      expect(prompt).toContain("上轮审稿必修项");
      expect(prompt).toContain(blocked.requiredFixes[0]);
      expect(prompt).toContain("Canon Context");
      expect(prompt).toContain("Mara cannot read ancient script.");
      expect(requestBody).not.toContain("sk-test");
      const modelCalls = await store.readText(["Novels", novel.slug, "Model Calls.jsonl"]);
      expect(modelCalls).toContain('"operation":"chapter-revision"');
      expect(modelCalls).toContain('"apiKey":"***"');
      expect(modelCalls).not.toContain("sk-test");
      expect(modelCalls).not.toContain("wax cracked before she touched it");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("injects the novel canon ledger into OpenAI-compatible chapter drafting", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "Mara kept the sealed letter under her sleeve." } }],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Canon Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for canon prompt tests.",
      });
      await store.appendText(
        ["Novels", novel.slug, "Canon", "facts.jsonl"],
        `${JSON.stringify({ chapter: 0, fact: "Mara cannot read ancient script.", known_by: ["Mara"] })}\n`,
      );
      await store.writeText(["Novels", novel.slug, "Canon", "rules.md"], "# World Rules\n\n- Ancient script requires a blood oath.\n");
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 2,
        goal: "Mara receives a sealed letter.",
        plan: "Keep the scene close to Mara's knowledge boundary.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(requestBody).toContain("Canon Context");
      expect(requestBody).toContain("Mara cannot read ancient script.");
      expect(requestBody).toContain("Ancient script requires a blood oath.");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("records manual canon facts and injects them into drafting prompts", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "Mara kept her scarred left hand under the glove." } }],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Manual Canon Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for manual canon tests.",
      });
      const fact = await appendCanonFact(store, {
        novelSlug: novel.slug,
        fact: "Mara's left hand is scarred.",
        knownBy: ["Mara"],
        mustNot: ["Mara has a smooth left hand."],
        source: "setting",
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 2,
        goal: "Mara enters the glove market.",
        plan: "Keep the scene close to Mara's knowledge boundary.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      const factsJsonl = await store.readText(["Novels", novel.slug, "Canon", "facts.jsonl"]);
      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(fact.fact).toBe("Mara's left hand is scarred.");
      expect(factsJsonl).toContain('"known_by":["Mara"]');
      expect(factsJsonl).toContain('"must_not":["Mara has a smooth left hand."]');
      expect(requestBody).toContain("Mara's left hand is scarred.");
      expect(requestBody).toContain("Mara has a smooth left hand.");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects chapter plans that violate canon must-not constraints", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Plan Canon Gate Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for plan canon tests.",
      });
      await appendCanonFact(store, {
        novelSlug: novel.slug,
        fact: "Mara cannot read ancient script without a blood oath.",
        mustNot: ["Mara reads the ancient script"],
        source: "setting",
      });

      await expect(
        createChapterPlan(store, {
          novelSlug: novel.slug,
          chapterNumber: 1,
          goal: "Mara reads the ancient script and solves the lock.",
        }),
      ).rejects.toThrow("Canon conflict");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("writes canon guardrails into chapter plans before drafting", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Plan Canon Context Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for plan canon context tests.",
      });
      await appendCanonFact(store, {
        novelSlug: novel.slug,
        fact: "Mara cannot read ancient script without a blood oath.",
        mustNot: ["Mara reads the ancient script"],
        source: "setting",
      });

      const plan = await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara finds an unreadable tablet and chooses who to trust.",
      });

      expect(plan.markdown).toContain("Canon Guardrails");
      expect(plan.markdown).toContain("Mara cannot read ancient script without a blood oath.");
      expect(plan.markdown).toContain("Mara reads the ancient script");
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0001.plan.draft.md"]),
      ).resolves.toContain("Canon Guardrails");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects manual canon facts for missing novels", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      await expect(
        appendCanonFact(store, {
          novelSlug: "missing-novel",
          fact: "This fact should not create a phantom novel.",
        }),
      ).rejects.toThrow();
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("injects transferable reference style profiles into OpenAI-compatible chapter drafting", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "Mara heard the rain pause at the lintel." } }],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Style Profile Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for style profile prompt tests.",
      });
      await store.writeJson(["Novels", novel.slug, "References", "ref-style.profile.json"], {
        id: "profile-ref-style",
        referenceId: "ref-style",
        rhythm: "short scene beats with pressure before explanation",
        conflictDensity: "visible threat appears in the first third",
        pointOfView: "tight third person, no outside knowledge",
        voice: "concrete objects, restrained interiority",
        hooks: ["unpaid promise at chapter end"],
        constraints: ["transfer rhythm and POV only; do not copy plot, names, scenes, or signature lines"],
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara heard the rain pause at the lintel and hid the key in her cuff.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 2,
        goal: "Mara follows a wet footprint into the archive.",
        plan: "Use the reference only as a structural profile.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(requestBody).toContain("Reference Style Profiles");
      expect(requestBody).toContain("short scene beats with pressure before explanation");
      expect(requestBody).toContain("concrete objects, restrained interiority");
      expect(requestBody).toContain("do not copy plot, names, scenes, or signature lines");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("injects generated reference copy guards into OpenAI-compatible chapter drafting", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const source = join(root, "reference-copy-guard.txt");
    await writeFile(
      source,
      "Silver Phoenix Tower opened above the winter market. Lord Ashen carried the Black Mirror Key through Moonfall Gate.",
      "utf8",
    );
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "Mara kept her own tower nameless and followed a different key." } }],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Generated Copy Guard Prompt Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for generated copy guard prompt tests.",
      });
      const reference = await importReferenceSource(store, {
        novelSlug: novel.slug,
        kind: "LOCAL_FILE",
        source,
        note: "legal local sample",
      });
      await createReferenceProfile(store, reference.id);
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 2,
        goal: "Mara approaches a market tower without copying the reference.",
        plan: "Use only transferable structure and avoid reference-specific terms.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(requestBody).toContain("Reference Style Profiles");
      expect(requestBody).toContain("do not reuse reference-specific terms");
      expect(requestBody).toContain("Silver Phoenix Tower");
      expect(requestBody).toContain("Lord Ashen");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("records chapter summaries and injects prior summaries into later drafting", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "Mara hid the ledger under the broken stair." } }],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Long Memory Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for long-memory tests.",
      });

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara hides the ledger under the broken stair.",
        plan: "End with the ledger hidden but not safe.",
      });
      const summary = await store.readJson<{ summary: string; openThreads: string[] }>([
        "Novels",
        novel.slug,
        "Summaries",
        "chapter-0001.json",
      ]);
      expect(summary.summary).toContain("Mara hides the ledger under the broken stair.");
      expect(summary.openThreads.join("\n")).toContain("End with the ledger hidden but not safe.");
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara hid the ledger under the broken stair and left the dust disturbed.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 2,
        goal: "Mara returns to the stairwell.",
        plan: "Use prior chapter state before adding a new clue.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(requestBody).toContain("Prior Chapter Memory");
      expect(requestBody).toContain("chapter 1");
      expect(requestBody).toContain("Mara hides the ledger under the broken stair.");
      expect(requestBody).toContain("Use prior chapter state before adding a new clue.");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("blocks chapter review when content violates canon must-not constraints", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Canon Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for canon review tests.",
      });
      await store.appendText(
        ["Novels", novel.slug, "Canon", "facts.jsonl"],
        `${JSON.stringify({
          chapter: 0,
          fact: "Mara cannot read ancient script.",
          must_not: ["Mara reads the ancient script"],
        })}\n`,
      );

      const report = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 2,
        content: "Mara reads the ancient script before the candle burns out.",
      });

      expect(report.status).toBe("BLOCKED");
      expect(report.requiredFixes.join("\n")).toContain("Mara cannot read ancient script.");
      expect(report.agents.find((agent) => agent.agent === "canon")?.score).toBeLessThan(85);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("blocks chapter review when prose leaks facts outside the POV knowledge boundary", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "POV Boundary Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for POV knowledge boundary tests.",
      });
      await appendCanonFact(store, {
        novelSlug: novel.slug,
        fact: "The magistrate forged the blood ledger.",
        knownBy: ["Antagonist"],
        source: "hidden truth",
      });

      const report = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content:
          "Mara stood outside the locked archive. The magistrate forged the blood ledger, and she knew the case was already rotten.",
      });

      expect(report.status).toBe("BLOCKED");
      expect(report.requiredFixes.join("\n")).toContain("POV knowledge boundary");
      expect(report.requiredFixes.join("\n")).toContain("The magistrate forged the blood ledger.");
      expect(report.agents.find((agent) => agent.agent === "canon")?.score).toBeLessThan(85);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("blocks drafting the next chapter until the previous chapter is accepted", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Review Gate Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for review gate tests.",
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "命运的齿轮开始转动。她感到一种无法言喻的复杂情绪。",
      });

      await expect(
        draftWithConfirmedPlan(store, {
          novelSlug: novel.slug,
          chapterNumber: 2,
          goal: "Mara ignores the failed review and runs ahead.",
          plan: "This should be blocked until chapter 1 is accepted.",
        }),
      ).rejects.toThrow("previous chapter must be accepted");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("blocks chapter drafting until the chapter plan has been confirmed", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Plan Gate Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for chapter plan gate tests.",
      });
      const plan = await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara follows the wet footprint into the archive.",
      });

      await expect(
        createChapterDraft(store, {
          novelSlug: novel.slug,
          chapterNumber: 1,
          goal: "Mara follows the wet footprint into the archive.",
          plan: plan.markdown,
        }),
      ).rejects.toThrow("confirmed chapter plan");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("blocks chapter drafting when the submitted plan differs from the confirmed chapter plan", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Plan Integrity Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for chapter plan integrity tests.",
      });
      await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara follows the wet footprint into the archive.",
      });
      await confirmChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara follows the wet footprint into the archive.",
        plan: "Confirmed plan text.",
      });

      await expect(
        createChapterDraft(store, {
          novelSlug: novel.slug,
          chapterNumber: 1,
          goal: "Mara follows the wet footprint into the archive.",
          plan: "A changed plan should be rejected.",
        }),
      ).rejects.toThrow("confirmed chapter plan");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("allows drafting after an edited chapter plan is explicitly confirmed", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Edited Plan Confirmation Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for edited plan confirmation tests.",
      });
      const plan = await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara receives a sealed letter.",
      });
      const editedPlan = `${plan.markdown}\n\n## 人审补充\n- 开场必须先给出血迹物件。`;

      await confirmChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: plan.goal,
        plan: editedPlan,
      });
      const draft = await createChapterDraft(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: plan.goal,
        plan: editedPlan,
      });

      expect(draft.content).toContain("雪压着城墙");
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0001.plan.md"]),
      ).resolves.toContain("人审补充");
      await expect(
        store.readJson<{ confirmedAt: string }>(["Novels", novel.slug, "Chapters", "chapter-0001.plan.json"]),
      ).resolves.toHaveProperty("confirmedAt");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("marks the novel as drafting after a confirmed chapter draft is created", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Draft Status Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for draft status tests.",
      });

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara receives a sealed letter.",
      });

      await expect(
        store.readJson<{ status: string }>(["Novels", novel.slug, "project.json"]),
      ).resolves.toMatchObject({ status: "DRAFTING" });
      await expect(store.readText(["Novels", novel.slug, "State.md"])).resolves.toContain("DRAFTING");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("marks the novel as reviewing after chapter review runs", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Review Status Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for review status tests.",
      });

      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });

      await expect(
        store.readJson<{ status: string }>(["Novels", novel.slug, "project.json"]),
      ).resolves.toMatchObject({ status: "REVIEWING" });
      await expect(store.readText(["Novels", novel.slug, "State.md"])).resolves.toContain("REVIEWING");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("writes an author self-review without replacing the multi-agent review", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Self Review Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for self-review tests.",
      });

      const report = await runChapterSelfReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });

      expect(report.agent).toBe("author-self-review");
      expect(report.score).toBeGreaterThan(0);
      expect(report.improvements.length).toBeGreaterThan(0);
      await expect(
        store.readText(["Novels", novel.slug, "Reviews", "chapter-0001.self-review.md"]),
      ).resolves.toContain("author-self-review");
      await expect(
        store.readJson(["Novels", novel.slug, "Reviews", "chapter-0001.review.json"]),
      ).rejects.toThrow();
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("persists editable multi-agent defaults in the common vault", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const saved = await saveAgentConfig(store, {
        writer: {
          name: "主笔",
          definition: "只写成熟网文正文，开场直接入戏。",
          provider: {
            baseUrl: "https://writer.example.test/v1",
            apiKeyRef: "TEST_WRITING_KEY",
            model: "writer-model",
            temperature: 0.7,
            maxTokens: 3000,
          },
        },
        reviewer: {
          name: "审稿",
          definition: "只指出硬伤、正典冲突和 AI 味。",
        },
        optimizer: {
          name: "优化",
          definition: "只输出优化后的正文，不解释。",
        },
      });

      expect(saved.writer.name).toBe("主笔");
      await expect(store.readJson(["Common", "agent-config.json"])).resolves.toMatchObject({
        writer: { modelRole: "writer", name: "主笔" },
      });
      await expect(store.readText(["Common", "Agent Config.md"])).resolves.toContain("主笔");
      await expect(readAgentConfig(store)).resolves.toMatchObject({
        writer: { definition: "只写成熟网文正文，开场直接入戏。" },
      });
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("uses the writer agent provider and definition when drafting with a model", async () => {
    process.env.TEST_WRITING_KEY = "sk-agent-writer";
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return {
          ok: true,
          json: async () => ({ choices: [{ message: { content: "Writer agent generated prose." } }] }),
        };
      }),
    );
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Agent Draft Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for agent draft tests.",
      });
      await saveAgentConfig(store, {
        writer: {
          name: "Writer One",
          definition: "WRITER_AGENT_DEFINITION: write concrete mature prose only.",
          provider: {
            baseUrl: "https://writer.example.test/v1",
            apiKeyRef: "TEST_WRITING_KEY",
            model: "writer-agent-model",
            temperature: 0.6,
            maxTokens: 1200,
          },
        },
        reviewer: { name: "Reviewer One", definition: "Review only." },
        optimizer: { name: "Optimizer One", definition: "Optimize only." },
      });

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara opens the ledger.",
      });

      expect(bodies).toHaveLength(1);
      expect(bodies[0]).toMatchObject({ model: "writer-agent-model" });
      expect(JSON.stringify(bodies[0])).toContain("WRITER_AGENT_DEFINITION");
      await expect(store.readText(["Novels", novel.slug, "Model Calls.jsonl"])).resolves.toContain(
        "writer-agent-model",
      );
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("uses optimizer and reviewer agents for optimization and regression review", async () => {
    process.env.TEST_WRITING_KEY = "sk-agent-multi";
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        bodies.push(body);
        const content =
          body.model === "optimizer-agent-model"
            ? "Mara folded the sealed letter twice and hid it under the cold lamp."
            : JSON.stringify({
                agent: "model-review",
                score: 91,
                issues: [],
                suggestions: ["Keep the reviewer agent threshold."],
              });
        return {
          ok: true,
          json: async () => ({ choices: [{ message: { content } }] }),
        };
      }),
    );
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Agent Optimize Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for agent optimize tests.",
      });
      await saveAgentConfig(store, {
        writer: { name: "Writer One", definition: "Write only." },
        reviewer: {
          name: "Reviewer One",
          definition: "REVIEWER_AGENT_DEFINITION: score canon and AI flavor.",
          provider: {
            baseUrl: "https://reviewer.example.test/v1",
            apiKeyRef: "TEST_WRITING_KEY",
            model: "reviewer-agent-model",
            temperature: 0.1,
            maxTokens: 900,
          },
        },
        optimizer: {
          name: "Optimizer One",
          definition: "OPTIMIZER_AGENT_DEFINITION: output polished prose only.",
          provider: {
            baseUrl: "https://optimizer.example.test/v1",
            apiKeyRef: "TEST_WRITING_KEY",
            model: "optimizer-agent-model",
            temperature: 0.4,
            maxTokens: 1200,
          },
        },
      });

      const optimized = await optimizeChapter(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara felt indescribable emotion. Fate began to turn.",
      });

      expect(optimized.review).toBeDefined();
      expect(bodies.map((body) => (body as { model: string }).model)).toEqual([
        "optimizer-agent-model",
        "reviewer-agent-model",
      ]);
      expect(JSON.stringify(bodies[0])).toContain("OPTIMIZER_AGENT_DEFINITION");
      expect(JSON.stringify(bodies[1])).toContain("REVIEWER_AGENT_DEFINITION");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("optimizes a chapter using self-review notes and runs regression review", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Optimize Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for chapter optimization tests.",
      });
      await runChapterSelfReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara felt indescribable emotion. Fate began to turn.",
      });

      const optimized = await optimizeChapter(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara felt indescribable emotion. Fate began to turn.",
      });

      expect(optimized.content).not.toContain("Fate began to turn");
      expect(optimized.review).toBeDefined();
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0001.optimized.md"]),
      ).resolves.toContain("Optimization Notes");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("serializes optional chapter count into planned and drafted chapters", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Serial Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for serial chapter tests.",
      });

      const result = await runSerialChapters(store, {
        novelSlug: novel.slug,
        startChapterNumber: 1,
        chapterCount: 2,
        goal: "Mara follows the ledger clue.",
      });

      expect(result.chapters).toHaveLength(2);
      expect(result.chapters.map((chapter) => chapter.chapterNumber)).toEqual([1, 2]);
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0001.md"]),
      ).resolves.toContain("Mara follows the ledger clue.");
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0002.md"]),
      ).resolves.toContain("Mara follows the ledger clue.");
      await expect(
        store.readText(["Novels", novel.slug, "Serial Runs.jsonl"]),
      ).resolves.toContain('"chapterCount":2');
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("imports a pasted outline and splits it into chapter goals", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Outline Import Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for outline import tests.",
      });

      const outline = await importNovelOutline(store, {
        novelSlug: novel.slug,
        source: "TEXT",
        content: [
          "第1章 雪夜账本",
          "主角收到半页账本，发现宗门失踪并非偶然。",
          "",
          "第2章 城门刀客",
          "主角在城门遇到旧识，拿到第一条追踪线索。",
        ].join("\n"),
      });

      expect(outline.outlineKind).toBe("CHAPTER_LIST");
      expect(outline.chapters).toHaveLength(2);
      expect(outline.chapters[0]).toMatchObject({
        chapterNumber: 1,
        title: "雪夜账本",
      });
      expect(outline.chapters[0].goal).toContain("半页账本");
      await expect(store.readJson(["Novels", novel.slug, "Outlines", "current.json"])).resolves.toMatchObject({
        chapters: [{ chapterNumber: 1 }, { chapterNumber: 2 }],
      });
      await expect(store.readText(["Novels", novel.slug, "Outlines", "current.md"])).resolves.toContain("第 2 章");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("imports a story bible without pretending it is a chapter list", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Story Bible Novel",
        genre: "玄幻",
        targetWords: 1000000,
        logline: "A safe fixture for story bible outline tests.",
      });

      const outline = await importNovelOutline(store, {
        novelSlug: novel.slug,
        source: "TEXT",
        content: [
          "一、核心设定与世界观",
          "世界背景：武魂大陆，人人皆有武魂。",
          "",
          "二、人物设定与成长主线",
          "主角林逸穿越成废材少年，依靠华夏武魂系统崛起。",
          "",
          "第一卷：潜龙在渊（1-100章）",
          "穿越废材，面临退婚与家族驱逐。生死关头觉醒李白武魂。",
          "",
          "第五卷：创造新世界（701-1000章）",
          "觉醒最终武魂盘古，破碎虚空，成为缔造规则的武神。",
        ].join("\n"),
      });

      expect(outline.outlineKind).toBe("STORY_BIBLE");
      expect(outline.chapters).toEqual([]);
      expect(outline.storyBible).toContain("武魂大陆");
      expect(outline.analysis).toMatchObject({
        title: "武神",
        genre: "玄幻",
        targetWords: 3000000,
        chapterCount: 1000,
        wordsPerChapter: 3000,
      });
      expect(outline.analysis?.logline).toContain("林逸");
      expect(outline.analysis?.canonFacts[0]).toContain("武魂大陆");
      expect(outline.analysis?.firstChapterGoal).toContain("李白武魂");
      await expect(store.readText(["Novels", novel.slug, "Outlines", "current.md"])).resolves.toContain(
        "Story Bible",
      );

      const plan = await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "根据故事总纲生成第 1 章：开局退婚、废材困境、李白武魂觉醒。",
      });

      expect(plan.markdown).toContain("Imported Story Bible");
      expect(plan.markdown).toContain("武魂大陆");
      expect(plan.markdown).toContain("李白武魂");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("continues story arc loop planning across mainline and sidelines", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const savePath = join(root, "external");
    const store = createWorkspaceStore(join(root, "internal"));

    try {
      const novel = await store.createNovel({
        title: "Arc Loop Novel",
        genre: "玄幻",
        targetWords: 1000000,
        logline: "林逸觉醒华夏武魂系统并冲破武魂大陆旧秩序。",
      });
      await importNovelOutline(store, {
        novelSlug: novel.slug,
        source: "TEXT",
        content: [
          "一、核心设定与世界观",
          "世界背景：武魂大陆。",
          "宿敌：理念相反的天才魂师。",
          "伙伴：不同天赋的年轻魂师组成团队。",
          "红颜知己：能并肩作战的女性角色。",
          "第五卷：创造新世界（701-1000章）",
          "终局：破碎虚空，创造新世界。",
        ].join("\n"),
        savePath,
      });

      const first = await createStoryArcPlan(store, {
        novelSlug: novel.slug,
        chaptersPerSegment: 20,
        segmentCount: 1,
        savePath,
      });
      const second = await createStoryArcPlan(store, {
        novelSlug: novel.slug,
        chaptersPerSegment: 20,
        segmentCount: 1,
        savePath,
      });

      expect(first.segments[0]).toMatchObject({ chapterStart: 1, chapterEnd: 20 });
      expect(second.segments[0]).toMatchObject({ chapterStart: 21, chapterEnd: 40 });
      expect(first.sidelines.join("\n")).toContain("伙伴");
      await expect(
        store.readText(["Novels", novel.slug, "Story Arcs", "arc-0001-0020.md"]),
      ).resolves.toContain("主线/支线闭环规划");
      const externalFiles = await readdir(join(savePath, "Arc Loop Novel", "06-故事闭环"));
      expect(externalFiles).toContain("arc-0001-0020.md");
      expect(externalFiles).toContain("主线支线索引.md");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("imports a local outline file and rejects oversized outline files", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const outlinePath = join(root, "outline.md");
    await writeFile(
      outlinePath,
      ["## Chapter 1: Ledger", "Mara opens the ledger.", "", "## Chapter 2: Gate", "Mara reaches the north gate."].join(
        "\n",
      ),
      "utf8",
    );
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Local Outline Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for local outline tests.",
      });

      const outline = await importNovelOutline(store, {
        novelSlug: novel.slug,
        source: "LOCAL_FILE",
        content: outlinePath,
      });

      expect(outline.chapters.map((chapter) => chapter.chapterNumber)).toEqual([1, 2]);
      expect(outline.chapters[1].goal).toContain("north gate");

      const hugePath = join(root, "huge-outline.md");
      await writeFile(hugePath, "x".repeat(220001), "utf8");
      await expect(
        importNovelOutline(store, {
          novelSlug: novel.slug,
          source: "LOCAL_FILE",
          content: hugePath,
        }),
      ).rejects.toThrow("too large for V1 outline import");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("imports a local project folder for outline architect analysis", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const projectDir = join(root, "project-folder");
    await mkdir(projectDir, { recursive: true });
    await writeFile(
      join(projectDir, "story-bible.md"),
      [
        "一、核心设定与世界观",
        "世界背景：武魂大陆。",
        "金手指：华夏武魂系统。",
        "",
        "第一卷：潜龙在渊（1-100章）",
        "开局退婚，李白武魂觉醒。",
      ].join("\n"),
      "utf8",
    );
    await writeFile(join(projectDir, "chapter-notes.txt"), "第五卷：创造新世界（701-1000章）\n终局成为武神。", "utf8");
    await writeFile(join(projectDir, "ignored.json"), "{\"secret\":true}", "utf8");
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Folder Outline Novel",
        genre: "玄幻",
        targetWords: 1000000,
        logline: "A safe fixture for local project folder import tests.",
      });

      const outline = await importNovelOutline(store, {
        novelSlug: novel.slug,
        source: "LOCAL_PROJECT",
        content: projectDir,
      });

      expect(outline.source).toBe("LOCAL_PROJECT");
      expect(outline.outlineKind).toBe("STORY_BIBLE");
      expect(outline.storyBible).toContain("story-bible.md");
      expect(outline.storyBible).toContain("chapter-notes.txt");
      expect(outline.storyBible).not.toContain("ignored.json");
      expect(outline.analysis?.chapterCount).toBe(1000);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("does not treat generated guardrail text as a confirmed plan canon violation", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Plan Guardrail Confirmation Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for plan guardrail confirmation tests.",
      });
      await appendCanonFact(store, {
        novelSlug: novel.slug,
        fact: "Mara cannot read ancient script.",
        mustNot: ["Mara reads ancient script"],
        source: "test",
      });
      const plan = await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara finds an unreadable tablet.",
      });

      await expect(
        confirmChapterPlan(store, {
          novelSlug: novel.slug,
          chapterNumber: 1,
          goal: plan.goal,
          plan: `${plan.markdown}\n\n## 人审确认\n- 保持文字不可读。`,
        }),
      ).resolves.toHaveProperty("confirmedAt");

      await expect(
        confirmChapterPlan(store, {
          novelSlug: novel.slug,
          chapterNumber: 1,
          goal: plan.goal,
          plan: `${plan.markdown}\n\n## 人审确认\n- Mara reads ancient script.`,
        }),
      ).rejects.toThrow("Canon conflict");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("requires acceptance after regression review before the next chapter can proceed", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Revision Gate Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for revision gate tests.",
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "命运的齿轮开始转动。她感到一种无法言喻的复杂情绪。",
      });

      await reviseChapter(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "命运的齿轮开始转动。她感到一种无法言喻的复杂情绪。",
      });
      const review = await store.readJson<{ status: string }>([
        "Novels",
        novel.slug,
        "Reviews",
        "chapter-0001.review.json",
      ]);
      expect(review.status).toBe("PASSED");

      await expect(
        draftWithConfirmedPlan(store, {
          novelSlug: novel.slug,
          chapterNumber: 2,
          goal: "Mara continues after regression review passes.",
          plan: "The quality gate still needs human acceptance after revision.",
        }),
      ).rejects.toThrow("previous chapter must be accepted");

      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });

      await expect(
        draftWithConfirmedPlan(store, {
          novelSlug: novel.slug,
          chapterNumber: 2,
          goal: "Mara continues after human acceptance.",
          plan: "The quality gate should be open after acceptance.",
        }),
      ).resolves.toMatchObject({ chapterNumber: 2 });
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("carries blocked review fixes into the revision pass", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Targeted Revision Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for targeted revision tests.",
      });
      const blocked = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content:
          "Mara understood the significance of destiny, growth, complexity, emotion, transformation, belief, meaning, darkness, and hope. Everything finally settled.",
      });

      const revision = await reviseChapter(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content:
          "Mara understood the significance of destiny, growth, complexity, emotion, transformation, belief, meaning, darkness, and hope. Everything finally settled.",
      });
      const persisted = await store.readText(["Novels", novel.slug, "Chapters", "chapter-0001.md"]);

      expect(blocked.status).toBe("BLOCKED");
      expect(blocked.requiredFixes.length).toBeGreaterThan(0);
      expect(revision.content).toContain("## 上轮审稿必修项");
      expect(revision.content).toContain(blocked.requiredFixes[0]);
      expect(revision.review.status).toBe("PASSED");
      expect(revision.review.requiredFixes.join("\n")).not.toContain("Concrete density");
      expect(persisted).toContain("## 上轮审稿必修项");
      expect(persisted).toContain(blocked.requiredFixes[0]);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("accepts only passed chapters into the long-form progression ledger", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Acceptance Gate Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for chapter acceptance tests.",
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });

      const accepted = await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });

      const progression = await store.readText(["Novels", novel.slug, "Canon", "progression.jsonl"]);
      const timeline = await store.readText(["Novels", novel.slug, "Canon", "timeline.md"]);
      const state = await store.readText(["Novels", novel.slug, "State.md"]);
      const acceptedJson = await store.readJson<typeof accepted>([
        "Novels",
        novel.slug,
        "Chapters",
        "chapter-0001.accepted.json",
      ]);

      expect(accepted.status).toBe("ACCEPTED");
      expect(accepted.reviewStatus).toBe("PASSED");
      expect(progression).toContain('"status":"ACCEPTED"');
      expect(progression).toContain('"chapter":1');
      expect(timeline).toContain("Chapter 1 accepted");
      expect(acceptedJson.reviewScore).toBe(accepted.reviewScore);
      expect(state).toContain("已接受章节：1");
      expect(state).toContain("chapter-0001");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("feeds accepted chapter review lessons into the next chapter draft prompt", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "Mara let the unanswered letter stay visible on the table." } }],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Chapter Learning Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for chapter-level learning tests.",
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });

      const skillMemory = await store.readText(["Novels", novel.slug, "Skill Memory.md"]);
      expect(skillMemory).toContain("Chapter 1 Review Learnings");
      expect(skillMemory).toContain("score");
      expect(skillMemory).toContain("chapter-tail hook");

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 2,
        goal: "Mara follows the unanswered letter into the market.",
        plan: "Open with a visible pressure object and preserve the chapter-tail hook.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(requestBody).toContain("Novel Skill Memory");
      expect(requestBody).toContain("Chapter 1 Review Learnings");
      expect(requestBody).toContain("chapter-tail hook");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("feeds blocked review lessons into the next chapter draft prompt", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "Mara kept the cracked wax visible while the bell rang again." } }],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Blocked Learning Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for blocked review learning tests.",
      });
      const blocked = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "空气仿佛凝固。命运的齿轮开始转动。她感到一种无法言喻的复杂情绪。Everything finally settled.",
      });

      const skillMemory = await store.readText(["Novels", novel.slug, "Skill Memory.md"]);
      expect(blocked.status).toBe("BLOCKED");
      expect(skillMemory).toContain("Chapter 1 Blocked Review Learnings");
      expect(skillMemory).toContain("命运的齿轮");
      expect(skillMemory).toContain("chapter-tail hook");

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara rewrites the failed opening with visible pressure.",
        plan: "Avoid the failed review patterns from Skill Memory.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(requestBody).toContain("Chapter 1 Blocked Review Learnings");
      expect(requestBody).toContain("命运的齿轮");
      expect(requestBody).toContain("chapter-tail hook");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects blocked chapters from the progression ledger", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Acceptance Block Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for blocked acceptance tests.",
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "空气仿佛凝固。命运的齿轮开始转动。她感到一种无法言喻的复杂情绪。",
      });

      await expect(
        acceptChapterAfterReview(store, {
          novelSlug: novel.slug,
          chapterNumber: 1,
        }),
      ).rejects.toThrow("must pass review");

      const progression = await store.readText(["Novels", novel.slug, "Canon", "progression.jsonl"]);
      expect(progression).not.toContain("ACCEPTED");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("blocks abstract low-sensory prose even without fixed AI cliches", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Concrete Density Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for concrete-density review tests.",
      });

      const report = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content:
          "Mara understood the significance of destiny, growth, complexity, emotion, transformation, belief, meaning, darkness, and hope.",
      });

      expect(report.status).toBe("BLOCKED");
      expect(report.requiredFixes.join("\n")).toContain("Concrete density");
      expect(report.agents.find((agent) => agent.agent === "anti-ai")?.score).toBeLessThan(85);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("blocks chapters that end with a flat closure instead of a chapter-tail hook", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Hook Gate Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for chapter-tail hook tests.",
      });

      const report = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content:
          "Mara shut the archive door, placed the sealed letter on the table, and went home. The night became quiet. Everything finally settled.",
      });

      expect(report.status).toBe("BLOCKED");
      expect(report.requiredFixes.join("\n")).toContain("chapter-tail hook");
      expect(report.agents.find((agent) => agent.agent === "web-serial")?.score).toBeLessThan(85);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("completes novels only after at least one accepted chapter", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Completion Gate Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for completion gate tests.",
      });

      await expect(
        completeNovel(store, {
          novelSlug: novel.slug,
          summary: "This should wait until at least one chapter is accepted.",
        }),
      ).rejects.toThrow("accepted chapter");

      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });

      const completed = await completeNovel(store, {
        novelSlug: novel.slug,
        summary: "The first complete arc is ready for retrospective.",
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });
      const project = await store.readJson<{ status: string }>(["Novels", novel.slug, "project.json"]);
      const completion = await store.readText(["Novels", novel.slug, "Completion.md"]);
      const state = await store.readText(["Novels", novel.slug, "State.md"]);

      expect(completed.status).toBe("COMPLETE");
      expect(completed.acceptedChapters).toBe(1);
      expect(project.status).toBe("COMPLETE");
      expect(completion).toContain("The first complete arc is ready for retrospective.");
      expect(state).toContain("当前状态：COMPLETE");
      expect(state).toContain("Completion");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("flags common AI-flavored prose patterns during chapter review", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Anti AI Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for anti-AI review tests.",
      });

      const report = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 3,
        content: "空气仿佛凝固。命运的齿轮开始转动。她感到一种无法言喻的复杂情绪。",
      });

      expect(report.status).toBe("BLOCKED");
      expect(report.requiredFixes.join("\n")).toContain("命运的齿轮");
      expect(report.requiredFixes.join("\n")).toContain("无法言喻");
      expect(report.suggestions.join("\n")).toContain("具体动作");
      expect(report.agents.find((agent) => agent.agent === "anti-ai")?.score).toBeLessThan(85);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("flags assistant meta narration and markdown artifacts during chapter review", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Meta Narration Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for assistant meta narration tests.",
      });

      const report = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content:
          "## 修订说明\n下面是本章正文。作为一个AI，我会让情节更有张力。\nMara pressed the sealed letter under her palm while the candle guttered beside the archive door.",
      });

      expect(report.status).toBe("BLOCKED");
      expect(report.requiredFixes.join("\n")).toContain("AI 身份");
      expect(report.requiredFixes.join("\n")).toContain("Markdown");
      expect(report.agents.find((agent) => agent.agent === "anti-ai")?.score).toBeLessThan(85);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("removes detected AI-flavored prose patterns during revision", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Anti AI Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for anti-AI revision tests.",
      });

      const revision = await reviseChapter(store, {
        novelSlug: novel.slug,
        chapterNumber: 3,
        content: "空气仿佛凝固。命运的齿轮开始转动。她感到一种无法言喻的复杂情绪。",
      });

      expect(revision.content).not.toContain("命运的齿轮");
      expect(revision.content).not.toContain("无法言喻");
      expect(revision.content).toContain("反 AI 味回归");
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0003.md"]),
      ).resolves.toContain("反 AI 味回归");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("removes assistant meta narration and markdown artifacts during revision", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Meta Revision Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for assistant meta revision tests.",
      });

      const revision = await reviseChapter(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content:
          "## 修订说明\n下面是本章正文。作为一个AI，我会让情节更有张力。\nMara pressed the sealed letter under her palm while the candle guttered beside the archive door.",
      });

      expect(revision.content).not.toContain("作为一个AI");
      expect(revision.content).not.toContain("下面是");
      expect(revision.content).not.toContain("## 修订说明");
      expect(revision.content).toContain("Mara pressed the sealed letter");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("repairs concrete-density and chapter-tail hook failures during revision regression", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Revision Quality Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for revision quality tests.",
      });

      const revision = await reviseChapter(store, {
        novelSlug: novel.slug,
        chapterNumber: 4,
        content:
          "Mara understood the significance of destiny, growth, complexity, emotion, transformation, belief, meaning, darkness, and hope. Everything finally settled.",
      });
      const review = await store.readJson<{ status: string; requiredFixes: string[] }>([
        "Novels",
        novel.slug,
        "Reviews",
        "chapter-0004.review.json",
      ]);

      expect(revision.content).toContain("Concrete revision pass");
      expect(revision.content).toContain("unpaid promise");
      expect(review.status).toBe("PASSED");
      expect(review.requiredFixes.join("\n")).not.toContain("Concrete density");
      expect(review.requiredFixes.join("\n")).not.toContain("chapter-tail hook");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("returns source-aware search candidates and writes retrospectives", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({ docs: [] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "雪夜刀灯",
        genre: "玄幻",
        targetWords: 1200000,
        logline: "边城刀客寻找失踪宗门账本。",
      });
      const candidates = await searchReferenceCandidates({ query: "玄幻 复仇 高质量", genre: "玄幻" });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });
      await completeNovel(store, {
        novelSlug: novel.slug,
        summary: "First book complete enough for retrospective tests.",
      });
      const retrospective = await writeNovelRetrospective(store, {
        novelSlug: novel.slug,
        notes: "第一卷节奏偏慢，人物声纹在第三章后变稳定。",
      });
      await writeNovelRetrospective(store, {
        novelSlug: novel.slug,
        notes: "第二卷章尾钩子更稳定。",
      });

      expect(candidates[0].sourcePolicy).toContain("不自动下载");
      expect(retrospective.commonLearnings[0]).toContain("节奏偏慢");
      const commonMistakes = await store.readText(["Common", "Common Mistakes.md"]);
      const genreExperience = await store.readText(["Common", "Genre Experience.md"]);
      const skillMemory = await store.readText(["Novels", novel.slug, "Skill Memory.md"]);
      const state = await store.readText(["Novels", novel.slug, "State.md"]);
      expect(commonMistakes).toContain("第一卷节奏偏慢");
      expect(commonMistakes).toContain("第二卷章尾钩子更稳定");
      expect(genreExperience).toContain(novel.genre);
      expect(genreExperience).toContain("第一卷节奏偏慢");
      expect(skillMemory).toContain(novel.title);
      expect(state).toContain("Retrospectives");
      expect(state).toContain(new Date().toISOString().slice(0, 10));
      expect(skillMemory).toContain("第二卷章尾钩子更稳定");
      const lessons = (await store.readText(["Common", "Lessons.jsonl"]))
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line) as { scope: string; genre: string; novelSlug: string; lesson: string });
      expect(lessons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            scope: "common",
            genre: novel.genre,
            novelSlug: novel.slug,
            lesson: expect.stringContaining("第一卷节奏偏慢"),
          }),
          expect.objectContaining({
            scope: "genre",
            genre: novel.genre,
            novelSlug: novel.slug,
            lesson: expect.stringContaining("第二卷章尾钩子更稳定"),
          }),
        ]),
      );
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects final retrospectives before a novel is complete", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Incomplete Retrospective Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for incomplete retrospective tests.",
      });

      await expect(
        writeNovelRetrospective(store, {
          novelSlug: novel.slug,
          notes: "This final retrospective should wait until the novel is complete.",
        }),
      ).rejects.toThrow("complete");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("returns OpenLibrary-backed public reference candidates without promising downloads", async () => {
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          docs: [
            {
              key: "/works/OL123W",
              title: "The Tested Quest",
              author_name: ["A. Writer"],
              first_publish_year: 1912,
              has_fulltext: true,
              public_scan_b: true,
              ebook_access: "public",
            },
            {
              key: "/works/OL456W",
              title: "Locked Modern Novel",
              author_name: ["B. Writer"],
              first_publish_year: 2020,
              has_fulltext: false,
              public_scan_b: false,
              ebook_access: "no_ebook",
            },
          ],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const candidates = await searchReferenceCandidates({ query: "quest fantasy", genre: "fantasy" });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("https://openlibrary.org/search.json?"),
      expect.objectContaining({ method: "GET" }),
    );
    expect(candidates[0]).toMatchObject({
      title: "The Tested Quest",
      url: "https://openlibrary.org/works/OL123W",
    });
    expect(candidates[0].reason).toContain("A. Writer");
    expect(candidates[0].sourcePolicy).toContain("public");
    expect(candidates[0].sourcePolicy).toContain("不自动下载");
    expect(candidates.map((item) => item.title)).not.toContain("Locked Modern Novel");
  });

  it("feeds retrospective lessons into future writing prompts", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Evolution Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for self-evolution tests.",
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });
      await completeNovel(store, {
        novelSlug: novel.slug,
        summary: "Evolution test novel is complete.",
      });

      await writeNovelRetrospective(store, {
        novelSlug: novel.slug,
        notes: "Opening exposition was too long; start future chapters with a concrete pressure object.",
      });

      const prompt = await buildSkillPrompt(store);
      const evolutionRules = await store.readText(["Common", "Self Evolution.md"]);

      expect(prompt).toContain("Self Evolution Memory");
      expect(prompt).toContain("Opening exposition was too long");
      expect(prompt).toContain("concrete pressure object");
      expect(evolutionRules).toContain("Evolution Test Novel");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("includes learning memory and reference constraints in chapter plans", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Planning Memory Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for planning memory tests.",
      });
      await store.appendText(
        ["Novels", novel.slug, "Skill Memory.md"],
        "\n- avoid: opening with magic-system exposition before scene pressure\n",
      );
      await store.writeJson(["Novels", novel.slug, "References", "ref-plan.profile.json"], {
        id: "profile-ref-plan",
        referenceId: "ref-plan",
        rhythm: "短句压迫开场，中段用连续选择抬升风险。",
        conflictDensity: "冲突必须在第一屏外化到物件或动作。",
        pointOfView: "近距离第三人称，禁止越过角色认知。",
        voice: "克制、具体、少解释。",
        hooks: ["物件异动", "承诺未兑现"],
        constraints: [
          "只迁移节奏和冲突组织，不复刻原文情节。",
          "do not reuse reference-specific terms: Silver Phoenix Tower",
        ],
      });

      const plan = await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara receives a sealed letter at the archive door.",
      });

      expect(plan.markdown).toContain("## Memory Checkpoints");
      expect(plan.markdown).toContain("opening with magic-system exposition");
      expect(plan.markdown).toContain("## Reference Style Guardrails");
      expect(plan.markdown).toContain("短句压迫开场");
      expect(plan.markdown).toContain("Silver Phoenix Tower");
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0001.plan.draft.md"]),
      ).resolves.toContain("Memory Checkpoints");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("summarizes common, novel, canon, and reference memory for the workbench", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "Memory Snapshot Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for memory snapshot tests.",
      });
      await store.appendText(["Common", "Common Mistakes.md"], "\n- endings became too explanatory\n");
      await store.appendText(["Common", "Genre Experience.md"], "\n- fantasy needs visible cost for every power gain\n");
      await store.appendText(["Novels", novel.slug, "Skill Memory.md"], "\n- keep chapter-tail hooks object-based\n");
      await appendCanonFact(store, {
        novelSlug: novel.slug,
        fact: "The protagonist cannot read ancient script.",
        knownBy: ["POV"],
        mustNot: ["protagonist directly reads ancient script"],
        source: "test",
      });
      await store.writeText(
        ["Novels", novel.slug, "References", "profiles.md"],
        "# Reference Profiles\n\n- short pressure scenes, no copied plot\n",
      );
      await store.appendText(
        ["Novels", novel.slug, "Model Calls.jsonl"],
        `${JSON.stringify({
          at: "2026-06-11T10:00:00.000Z",
          operation: "chapter-draft",
          chapterNumber: 1,
          status: "SUCCESS",
          durationMs: 1234,
          provider: {
            baseUrl: "https://api.example.test/v1",
            apiKeyRef: "TEST_WRITING_KEY",
            apiKey: "***",
            model: "writer-pro",
            temperature: 0.8,
            maxTokens: 1200,
          },
        })}\nnot-json\n${JSON.stringify({
          at: "2026-06-11T10:01:00.000Z",
          operation: "chapter-review",
          chapterNumber: 1,
          status: "ERROR",
          durationMs: 500,
          provider: {
            baseUrl: "https://api.example.test/v1",
            apiKeyRef: "TEST_WRITING_KEY",
            apiKey: "sk-should-not-leak",
            model: "review-pro",
            temperature: 0.2,
            maxTokens: 1200,
          },
          error: "upstream rejected sk-should-not-leak",
        })}\n`,
      );

      const snapshot = await readNovelMemorySnapshot(store, novel.slug);

      expect(snapshot.novelSlug).toBe(novel.slug);
      expect(snapshot.vaultPath).toContain(novel.slug);
      expect(snapshot.commonMistakes).toContain("endings became too explanatory");
      expect(snapshot.genreExperience).toContain("visible cost");
      expect(snapshot.novelSkillMemory).toContain("object-based");
      expect(snapshot.canonFacts[0].fact).toBe("The protagonist cannot read ancient script.");
      expect(snapshot.referenceProfiles).toContain("short pressure scenes");
      expect(snapshot.modelCalls).toHaveLength(2);
      expect(snapshot.modelCalls[0]).toMatchObject({
        operation: "chapter-draft",
        status: "SUCCESS",
        model: "writer-pro",
      });
      expect(snapshot.modelCalls[1].provider).not.toContain("sk-should-not-leak");
      expect(snapshot.modelCalls[1].error).not.toContain("sk-should-not-leak");
      expect(snapshot.obsidianLinks).toContain("[[Canon/facts]]");
      expect(snapshot.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("injects genre and novel skill memory into future drafting prompts", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    process.env.TEST_WRITING_KEY = "sk-test";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "Mara began with the broken compass in her palm." } }],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "Genre Memory Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for genre memory prompt tests.",
      });
      await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: "Mara kept the sealed letter under her sleeve and left the archive before dawn.",
      });
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });
      await completeNovel(store, {
        novelSlug: novel.slug,
        summary: "Genre memory test novel is complete.",
      });

      await writeNovelRetrospective(store, {
        novelSlug: novel.slug,
        notes: "Fantasy openings need a concrete pressure object; avoid explaining the magic system before conflict.",
      });
      const lessonsJsonl = await store.readText(["Common", "Lessons.jsonl"]);
      expect(lessonsJsonl).toContain("Fantasy openings need a concrete pressure object");

      await draftWithConfirmedPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara enters the market with a broken compass.",
        plan: "Start with the object under pressure.",
        provider: {
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.8,
          maxTokens: 1200,
        },
      });

      const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
      expect(requestBody).toContain("Genre Experience Memory");
      expect(requestBody).toContain("Structured Lessons Memory");
      expect(requestBody).toContain("Novel Skill Memory");
      expect(requestBody).toContain("Fantasy openings need a concrete pressure object");
      expect(requestBody).toContain("avoid explaining the magic system before conflict");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects non-http reference URLs", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "雪夜刀灯",
        genre: "玄幻",
        targetWords: 1200000,
        logline: "边城刀客寻找失踪宗门账本。",
      });

      await expect(
        importReferenceSource(store, {
          novelSlug: novel.slug,
          kind: "LEGAL_URL",
          source: "file:///C:/secret.txt",
          note: "非法协议",
        }),
      ).rejects.toThrow("http or https");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("imports a short excerpt from a legal public URL reference", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
        text: async () =>
          "<html><body><h1>Sample Chapter</h1><p>The blade stopped at the rain line.</p><p>The witness lied twice.</p></body></html>",
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "URL Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for URL reference import tests.",
      });

      const reference = await importReferenceSource(store, {
        novelSlug: novel.slug,
        kind: "LEGAL_URL",
        source: "https://example.com/sample-chapter",
        note: "public excerpt for style profiling",
      });
      const persisted = await store.readJson<typeof reference>([
        "Novels",
        novel.slug,
        "References",
        `${reference.id}.json`,
      ]);

      expect(reference.status).toBe("IMPORTED");
      expect(reference.excerpt).toContain("Sample Chapter");
      expect(reference.excerpt).toContain("The witness lied twice.");
      expect(reference.excerpt).not.toContain("<p>");
      expect(persisted.excerpt).toBe(reference.excerpt);
      expect(fetchMock).toHaveBeenCalledWith(
        "https://example.com/sample-chapter",
        expect.objectContaining({ redirect: "manual" }),
      );
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects reference imports for missing novels", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    const source = join(root, "reference.txt");
    await writeFile(source, "A safe local reference fixture.", "utf8");

    try {
      await expect(
        importReferenceSource(store, {
          novelSlug: "missing-novel",
          kind: "LOCAL_FILE",
          source,
          note: "must not create a phantom novel",
        }),
      ).rejects.toThrow();
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects sensitive local reference files before import", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    const source = join(root, ".env.local");
    await writeFile(source, "OPENAI_API_KEY=sk-should-not-import", "utf8");

    try {
      const novel = await store.createNovel({
        title: "Sensitive Reference Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for sensitive local reference tests.",
      });

      await expect(
        importReferenceSource(store, {
          novelSlug: novel.slug,
          kind: "LOCAL_FILE",
          source,
          note: "must not import secrets",
        }),
      ).rejects.toThrow("sensitive local reference file");

      const referenceFiles = await readdir(join(root, "Novels", novel.slug, "References"));
      expect(referenceFiles.filter((file) => file.endsWith(".json"))).toHaveLength(0);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects local reference directories before import", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    const source = join(root, "reference-directory");
    await mkdir(source);

    try {
      const novel = await store.createNovel({
        title: "Directory Reference Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for directory local reference tests.",
      });

      await expect(
        importReferenceSource(store, {
          novelSlug: novel.slug,
          kind: "LOCAL_FILE",
          source,
          note: "directories are not valid references",
        }),
      ).rejects.toThrow("regular file");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects URL references whose content-length exceeds the V1 import limit", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    const textMock = vi.fn(async () => "body should not be read");
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        headers: new Headers({
          "content-length": String(2 * 1024 * 1024 + 1),
          "content-type": "text/plain; charset=utf-8",
        }),
        text: textMock,
      } as unknown as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "URL Size Header Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for URL response size tests.",
      });

      await expect(
        importReferenceSource(store, {
          novelSlug: novel.slug,
          kind: "LEGAL_URL",
          source: "https://example.com/too-large",
          note: "large URL response must be rejected",
        }),
      ).rejects.toThrow("too large for V1 import");

      expect(textMock).not.toHaveBeenCalled();
      const referenceFiles = await readdir(join(root, "Novels", novel.slug, "References"));
      expect(referenceFiles.filter((file) => file.endsWith(".json"))).toHaveLength(0);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects URL references whose actual body exceeds the V1 import limit", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        headers: new Headers({ "content-type": "text/plain; charset=utf-8" }),
        text: async () => "a".repeat(2 * 1024 * 1024 + 1),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "URL Size Body Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for URL response body size tests.",
      });

      await expect(
        importReferenceSource(store, {
          novelSlug: novel.slug,
          kind: "LEGAL_URL",
          source: "https://example.com/large-body",
          note: "large URL body must be rejected",
        }),
      ).rejects.toThrow("too large for V1 import");

      const referenceFiles = await readdir(join(root, "Novels", novel.slug, "References"));
      expect(referenceFiles.filter((file) => file.endsWith(".json"))).toHaveLength(0);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects URL references that redirect to local or private hosts", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    const fetchMock = vi.fn(async () => {
      return {
        ok: false,
        status: 302,
        headers: new Headers({ location: "http://127.0.0.1/private" }),
        text: async () => "",
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "URL Redirect Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for URL redirect tests.",
      });

      await expect(
        importReferenceSource(store, {
          novelSlug: novel.slug,
          kind: "LEGAL_URL",
          source: "https://example.com/redirect",
          note: "redirect must stay public",
        }),
      ).rejects.toThrow("private or local");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects local and private URL references before fetching", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-workflow-"));
    const store = createWorkspaceStore(root);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    try {
      const novel = await store.createNovel({
        title: "URL Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for URL reference import tests.",
      });

      await expect(
        importReferenceSource(store, {
          novelSlug: novel.slug,
          kind: "LEGAL_URL",
          source: "http://localhost:3000/private",
          note: "local URL must not be fetched",
        }),
      ).rejects.toThrow("private or local");
      await expect(
        importReferenceSource(store, {
          novelSlug: novel.slug,
          kind: "LEGAL_URL",
          source: "http://192.168.1.25/private",
          note: "private URL must not be fetched",
        }),
      ).rejects.toThrow("private or local");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
