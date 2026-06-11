import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createWorkspaceStore } from "./storage";
import {
  acceptChapterAfterReview,
  appendCanonFact,
  completeNovel,
  confirmChapterPlan,
  createChapterDraft,
  createChapterPlan,
  createReferenceProfile,
  importReferenceSource,
  readNovelMemorySnapshot,
  reviseChapter,
  runChapterReview,
  writeNovelRetrospective,
} from "./workflows";

describe("workflow smoke verification", () => {
  it("runs the local V1 writing loop from setup to retrospective memory", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-smoke-"));
    const referencePath = join(root, "legal-reference.txt");
    await writeFile(
      referencePath,
      "Silver Phoenix Tower opened above the winter market. Lord Ashen carried the Black Mirror Key through Moonfall Gate.",
      "utf8",
    );
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "烟测长篇",
        genre: "玄幻",
        targetWords: 1000000,
        logline: "失去宗门的刀客追查一页账本。",
      });
      const reference = await importReferenceSource(store, {
        novelSlug: novel.slug,
        kind: "LOCAL_FILE",
        source: referencePath,
        note: "合法本地参考样本，仅做结构画像。",
      });
      const profile = await createReferenceProfile(store, reference.id);
      await appendCanonFact(store, {
        novelSlug: novel.slug,
        fact: "主角不能直接读懂古代文字。",
        knownBy: ["主角"],
        mustNot: ["主角直接读懂古代文字"],
        source: "smoke",
      });

      const plan = await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "主角在雪夜收到第一条账本线索。",
      });
      const confirmedPlan = `${plan.markdown}\n\n## 人审确认\n- 开头必须从物件压力进入。`;
      await confirmChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: plan.goal,
        plan: confirmedPlan,
      });
      const draft = await createChapterDraft(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: plan.goal,
        plan: confirmedPlan,
      });
      const firstReview = await runChapterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        content: draft.content,
      });
      const finalDraft =
        firstReview.status === "PASSED"
          ? draft
          : await reviseChapter(store, {
              novelSlug: novel.slug,
              chapterNumber: 1,
              content: draft.content,
            });
      const finalReview = finalDraft.review ?? firstReview;

      expect(finalReview.status).toBe("PASSED");
      await acceptChapterAfterReview(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
      });
      await completeNovel(store, {
        novelSlug: novel.slug,
        summary: "烟测第一本完结。",
      });
      await writeNovelRetrospective(store, {
        novelSlug: novel.slug,
        notes: "开篇要用可见物件承压，避免设定解释先行。",
      });
      const memory = await readNovelMemorySnapshot(store, novel.slug);

      expect(profile.constraints.join("\n")).toContain("do not reuse reference-specific terms");
      expect(memory.status).toBe("COMPLETE");
      expect(memory.referenceProfiles).toContain(reference.id);
      expect(memory.novelSkillMemory).toContain("可见物件承压");
      await expect(
        store.readText(["Common", "Lessons.jsonl"]),
      ).resolves.toContain("避免设定解释先行");
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0001.plan.md"]),
      ).resolves.toContain("人审确认");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
