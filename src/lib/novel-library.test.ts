import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadNovelLibrary, mirrorTextToLibrary, syncNovelLibrary } from "./novel-library";
import { createWorkspaceStore } from "./storage";

describe("local novel library sync", () => {
  it("creates the fixed external project folders without overwriting user files", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-library-"));
    const savePath = join(root, "vault");
    const store = createWorkspaceStore(join(root, "internal"));

    try {
      const novel = await store.createNovel({
        title: "Library Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A fixture for local library sync.",
      });
      const projectDir = join(savePath, "Library Test Novel");
      await mkdir(join(projectDir, "07-章节正文"), { recursive: true });
      await writeFile(join(projectDir, "07-章节正文", "chapter-0001.md"), "original user prose", "utf8");

      const snapshot = await syncNovelLibrary(store, novel.slug, { savePath });

      expect(snapshot.libraryPath).toBe(projectDir);
      expect(snapshot.folders.map((folder) => folder.name)).toContain("09-Obsidian仓库");
      expect(snapshot.chapters[0]).toMatchObject({
        relativePath: join("07-章节正文", "chapter-0001.md"),
        excerpt: "original user prose",
      });
      await expect(readFile(join(projectDir, "07-章节正文", "chapter-0001.md"), "utf8")).resolves.toBe(
        "original user prose",
      );
      await expect(readFile(join(projectDir, "_meta", "project.json"), "utf8")).resolves.toContain(novel.slug);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("loads a project from an external library folder and scans story assets", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-library-"));
    const savePath = join(root, "vault");
    const projectDir = join(savePath, "Imported Novel");
    const internal = join(root, "internal");
    const store = createWorkspaceStore(internal);

    try {
      await mkdir(join(projectDir, "_meta"), { recursive: true });
      await mkdir(join(projectDir, "01-大纲解析"), { recursive: true });
      await mkdir(join(projectDir, "03-人物设定"), { recursive: true });
      await writeFile(
        join(projectDir, "_meta", "project.json"),
        JSON.stringify({
          id: "imported-novel",
          slug: "imported-novel",
          title: "Imported Novel",
          genre: "玄幻",
          targetWords: 1000000,
          logline: "Loaded from local library.",
          status: "PLANNING",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        }),
        "utf8",
      );
      await writeFile(join(projectDir, "01-大纲解析", "outline.md"), "第1章 主角觉醒。", "utf8");
      await writeFile(join(projectDir, "03-人物设定", "characters.md"), "主角：林逸。", "utf8");

      const loaded = await loadNovelLibrary(store, { savePath, projectPath: projectDir });

      expect(loaded.project.slug).toBe("imported-novel");
      expect(loaded.snapshot.outline?.excerpt).toContain("主角觉醒");
      expect(loaded.snapshot.characters?.excerpt).toContain("林逸");
      await expect(store.readJson(["Novels", "imported-novel", "project.json"])).resolves.toMatchObject({
        title: "Imported Novel",
      });
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("writes versioned mirror files instead of overwriting user prose", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-library-"));
    const savePath = join(root, "vault");
    const store = createWorkspaceStore(join(root, "internal"));

    try {
      const novel = await store.createNovel({
        title: "Versioned Mirror Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A fixture for versioned mirror writes.",
      });
      const projectDir = join(savePath, "Versioned Mirror Novel", "07-章节正文");
      await mkdir(projectDir, { recursive: true });
      await writeFile(join(projectDir, "chapter-0001.md"), "user edited prose", "utf8");

      await mirrorTextToLibrary(novel, savePath, "07-章节正文", "chapter-0001.md", "generated prose");

      await expect(readFile(join(projectDir, "chapter-0001.md"), "utf8")).resolves.toBe("user edited prose");
      const files = await readdir(projectDir);
      expect(files.some((file) => /^chapter-0001\.\d{4}-/.test(file) && file.endsWith(".md"))).toBe(true);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("rejects empty or escaping local library paths", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-library-"));
    const store = createWorkspaceStore(join(root, "internal"));

    try {
      const novel = await store.createNovel({
        title: "Path Guard Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A fixture for path guards.",
      });

      await expect(syncNovelLibrary(store, novel.slug, { savePath: "" })).rejects.toThrow("savePath");
      await expect(
        loadNovelLibrary(store, { savePath: join(root, "vault"), projectPath: join(root, "outside") }),
      ).rejects.toThrow("outside local novel library");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
