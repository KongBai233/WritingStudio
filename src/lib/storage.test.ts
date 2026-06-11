import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createWorkspaceStore } from "./storage";

describe("workspace storage", () => {
  it("creates the Obsidian-compatible common vault and novel folders", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-store-"));
    const store = createWorkspaceStore(root);

    try {
      const novel = await store.createNovel({
        title: "雪夜刀灯",
        genre: "玄幻",
        targetWords: 1200000,
        logline: "一个边城刀客在雪夜里发现失踪宗门的真正账本。",
      });

      expect(novel.slug).toBe("xue-ye-dao-deng");
      await expect(store.readText(["Common", "Writing Principles.md"])).resolves.toContain(
        "共同写作原则",
      );
      await expect(
        store.readText(["Novels", novel.slug, "Canon", "facts.jsonl"]),
      ).resolves.toBe("");
      await expect(store.readText(["Common", "Lessons.jsonl"])).resolves.toBe("");
      await expect(
        store.readJson(["Novels", novel.slug, "project.json"]),
      ).resolves.toMatchObject({
        title: "雪夜刀灯",
        genre: "玄幻",
        status: "PLANNING",
      });
      await expect(store.readText(["Novels", novel.slug, "State.md"])).resolves.toContain("当前状态");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects path traversal outside the workspace root", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-store-"));
    const store = createWorkspaceStore(root);

    try {
      await expect(store.readText(["..", "secret.txt"])).rejects.toThrow("outside workspace");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
