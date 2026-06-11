import { appendFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { CreateNovelSchema, type NovelProject } from "./schemas";

const zhSlugMap: Record<string, string> = {
  雪: "xue",
  夜: "ye",
  刀: "dao",
  灯: "deng",
};

export function slugifyTitle(title: string): string {
  const tokens = Array.from(title.trim()).map((char) => {
    if (zhSlugMap[char]) return zhSlugMap[char];
    if (/[\p{Letter}\p{Number}]/u.test(char)) return char.toLowerCase();
    return "-";
  });

  return tokens
    .join("-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

export function createWorkspaceStore(rootDir: string) {
  const root = resolve(rootDir);

  function resolveInside(parts: string[]): string {
    const target = resolve(root, ...parts);
    const normalizedRoot = root.endsWith(sep) ? root : `${root}${sep}`;
    if (target !== root && !target.startsWith(normalizedRoot)) {
      throw new Error(`Path resolves outside workspace: ${parts.join("/")}`);
    }
    return target;
  }

  async function writeText(parts: string[], content: string) {
    const target = resolveInside(parts);
    await mkdir(resolve(target, ".."), { recursive: true });
    await writeFile(target, content, "utf8");
  }

  async function appendText(parts: string[], content: string) {
    const target = resolveInside(parts);
    await mkdir(resolve(target, ".."), { recursive: true });
    await appendFile(target, content, "utf8");
  }

  async function ensureCommonVault() {
    await writeText(
      ["Common", "Writing Principles.md"],
      [
        "# 共同写作原则",
        "",
        "- 设定先行，正文服从正典。",
        "- 每章必须有冲突推进和人物状态变化。",
        "- 禁止助手式总结、空泛升华和明显 AI 腔。",
      ].join("\n"),
    );
    await writeText(
      ["Common", "Anti AI Checklist.md"],
      [
        "# 反 AI 味检查",
        "",
        "- 删除泛泛而谈的意义拔高。",
        "- 用具体动作替代抽象心理。",
        "- 保持句长变化，避免三段式排比。",
      ].join("\n"),
    );
    await writeText(["Common", "Common Mistakes.md"], "# 常见问题\n");
    await writeText(["Common", "Genre Experience.md"], "# 题材经验\n");
    await writeText(["Common", "Lessons.jsonl"], "");
    await writeText(["Common", "Skill Versions.md"], "# 技能版本\n\n- V1: 长篇记忆 + 结构画像 + 多审稿回归。\n");
  }

  return {
    resolveInside,
    async readText(parts: string[]) {
      return readFile(resolveInside(parts), "utf8");
    },
    async readJson<T = unknown>(parts: string[]): Promise<T> {
      return JSON.parse(await readFile(resolveInside(parts), "utf8")) as T;
    },
    async listNovels(): Promise<NovelProject[]> {
      const novelsDir = resolveInside(["Novels"]);
      const entries = await readdir(novelsDir, { withFileTypes: true }).catch(() => []);
      const novels: NovelProject[] = [];
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        try {
          novels.push(await this.readJson<NovelProject>(["Novels", entry.name, "project.json"]));
        } catch {
          // Ignore incomplete project folders instead of breaking the dashboard.
        }
      }
      return novels.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    writeText,
    appendText,
    async writeJson(parts: string[], value: unknown) {
      await writeText(parts, `${JSON.stringify(value, null, 2)}\n`);
    },
    async createNovel(input: unknown): Promise<NovelProject> {
      const data = CreateNovelSchema.parse(input);
      const now = new Date().toISOString();
      const slug = slugifyTitle(data.title) || `novel-${Date.now()}`;
      const project: NovelProject = {
        ...data,
        id: slug,
        slug,
        status: "PLANNING",
        createdAt: now,
        updatedAt: now,
      };

      await ensureCommonVault();
      await writeText(["Novels", slug, "project.json"], `${JSON.stringify(project, null, 2)}\n`);
      await writeText(["Novels", slug, "README.md"], `# ${data.title}\n\n${data.logline}\n`);
      await writeText(
        ["Novels", slug, "State.md"],
        [
          `# ${data.title} 状态`,
          "",
          `- 当前状态：${project.status}`,
          "- 已接受章节：0",
          "- 最新章节：无",
          "",
          "## 常用入口",
          "- [[README]]",
          "- [[Canon/timeline]]",
          "- [[Canon/rules]]",
          "- [[References/profiles]]",
        ].join("\n"),
      );
      await writeText(["Novels", slug, "Canon", "facts.jsonl"], "");
      await writeText(["Novels", slug, "Canon", "promises.jsonl"], "");
      await writeText(["Novels", slug, "Canon", "progression.jsonl"], "");
      await writeText(["Novels", slug, "Canon", "timeline.md"], "# 时间线\n");
      await writeText(["Novels", slug, "Canon", "rules.md"], "# 世界规则\n");
      await writeText(["Novels", slug, "References", "profiles.md"], "# 参考作品画像\n");
      await writeText(["Novels", slug, "Chapters", ".keep"], "");
      await writeText(["Novels", slug, "Reviews", ".keep"], "");
      await writeText(["Novels", slug, "Retrospectives", ".keep"], "");

      return project;
    },
  };
}
