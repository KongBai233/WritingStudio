import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSkillPrompt, syncSkillLibrary } from "./skills";
import { createWorkspaceStore } from "./storage";

describe("writing skill library", () => {
  it("syncs local and built-in writing skills into the Obsidian common vault", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-skills-"));
    const openClawRoot = join(root, "openclaw-skills");
    await mkdir(join(openClawRoot, "custom-humanizer"), { recursive: true });
    await writeFile(
      join(openClawRoot, "custom-humanizer", "SKILL.md"),
      [
        "---",
        "name: custom-humanizer",
        "description: 去掉助手式表达，改成具体动作。",
        "---",
        "# Custom Humanizer",
      ].join("\n"),
      "utf8",
    );
    const store = createWorkspaceStore(root);

    try {
      const library = await syncSkillLibrary(store, { openClawRoot });

      expect(library.entries.map((entry) => entry.id)).toContain("openclaw:custom-humanizer");
      expect(library.entries.map((entry) => entry.id)).toContain("external:long-novel-writer");
      expect(library.entries).toEqual([...library.entries].sort((a, b) => a.id.localeCompare(b.id)));
      await expect(store.readText(["Common", "Skill Library.md"])).resolves.toContain("custom-humanizer");
      await expect(store.readJson(["Common", "skill-library.json"])).resolves.toMatchObject({
        promptVersion: "writing-skills-v1",
      });
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("builds a stable prompt section from the persisted skill library", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-skills-"));
    const store = createWorkspaceStore(root);

    try {
      await syncSkillLibrary(store, { openClawRoot: join(root, "missing") });

      const prompt = await buildSkillPrompt(store);

      expect(prompt).toContain("promptVersion: writing-skills-v1");
      expect(prompt).toContain("只迁移节奏、视角、冲突密度和语言画像");
      expect(prompt).toContain("删除助手式总结");
      expect(prompt.indexOf("external:anti-ai-qiang")).toBeLessThan(prompt.indexOf("external:long-novel-writer"));
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
