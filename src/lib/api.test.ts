import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonHandler } from "./api";
import { createWorkspaceStore } from "./storage";
import { createChapterPlan, importReferenceSource } from "./workflows";

describe("api error handling", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.TEST_WRITING_KEY;
  });

  it("returns a client error for workflow guard failures", async () => {
    const response = await jsonHandler(async () => {
      throw new Error("drafting chapter 2 requires a confirmed chapter plan");
    });

    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toMatchObject({
      error: {
        code: "REQUEST_ERROR",
        message: "drafting chapter 2 requires a confirmed chapter plan",
      },
    });
  });

  it("accepts a provider body when profiling a reference through the route", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-api-"));
    const source = join(root, "route-reference.txt");
    await writeFile(source, "Silver Phoenix Tower opened above the winter market.", "utf8");
    const previousVaultRoot = process.env.WRITING_VAULT_ROOT;
    process.env.WRITING_VAULT_ROOT = root;
    process.env.TEST_WRITING_KEY = "sk-route-profile";
    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  rhythm: "模型生成的路线画像节奏。",
                  conflictDensity: "压力外化到物件。",
                  pointOfView: "近距离第三人称。",
                  voice: "克制具体。",
                  hooks: ["物件异动"],
                  constraints: ["只学习结构。"],
                }),
              },
            },
          ],
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const store = createWorkspaceStore(root);
      const novel = await store.createNovel({
        title: "Route Profile Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for route profile tests.",
      });
      const reference = await importReferenceSource(store, {
        novelSlug: novel.slug,
        kind: "LOCAL_FILE",
        source,
        note: "legal local sample",
      });
      const { POST } = await import("../app/api/references/[id]/profile/route");

      const response = await POST(
        new Request("http://localhost/api/references/profile", {
          method: "POST",
          body: JSON.stringify({
            provider: {
              baseUrl: "https://api.example.test/v1",
              apiKeyRef: "TEST_WRITING_KEY",
              model: "profile-pro",
              temperature: 0.2,
              maxTokens: 1200,
            },
          }),
        }),
        { params: Promise.resolve({ id: reference.id }) },
      );
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.data.referenceId).toBe(reference.id);
      expect(payload.data.rhythm).toContain("模型生成");
      expect(payload.data.constraints.join("\n")).toContain("do not reuse reference-specific terms");
      expect(fetchMock).toHaveBeenCalledOnce();
    } finally {
      if (previousVaultRoot === undefined) {
        delete process.env.WRITING_VAULT_ROOT;
      } else {
        process.env.WRITING_VAULT_ROOT = previousVaultRoot;
      }
      await rm(root, { force: true, recursive: true });
    }
  });

  it("confirms a chapter plan through the route", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-api-"));
    const previousVaultRoot = process.env.WRITING_VAULT_ROOT;
    process.env.WRITING_VAULT_ROOT = root;

    try {
      const store = createWorkspaceStore(root);
      const novel = await store.createNovel({
        title: "Route Plan Confirmation Test Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for route plan confirmation tests.",
      });
      const plan = await createChapterPlan(store, {
        novelSlug: novel.slug,
        chapterNumber: 1,
        goal: "Mara confirms the plan.",
      });
      const { POST } = await import("../app/api/chapters/confirm-plan/route");

      const response = await POST(
        new Request("http://localhost/api/chapters/confirm-plan", {
          method: "POST",
          body: JSON.stringify({
            novelSlug: novel.slug,
            chapterNumber: 1,
            goal: plan.goal,
            plan: `${plan.markdown}\n\n## 人审确认\n- 保留开场物件压力。`,
          }),
        }),
      );
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.data.confirmedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      await expect(
        store.readText(["Novels", novel.slug, "Chapters", "chapter-0001.plan.md"]),
      ).resolves.toContain("人审确认");
    } finally {
      if (previousVaultRoot === undefined) {
        delete process.env.WRITING_VAULT_ROOT;
      } else {
        process.env.WRITING_VAULT_ROOT = previousVaultRoot;
      }
      await rm(root, { force: true, recursive: true });
    }
  });

  it("tests model provider connectivity through the route without leaking secrets", async () => {
    process.env.TEST_WRITING_KEY = "sk-route-model-test";
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "ok with hidden content" } }] }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("../app/api/model/test/route");

    const response = await POST(
      new Request("http://localhost/api/model/test", {
        method: "POST",
        body: JSON.stringify({
          baseUrl: "https://api.example.test/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.2,
          maxTokens: 1200,
        }),
      }),
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.data).toMatchObject({
      ok: true,
      model: "writer-pro",
      provider: expect.objectContaining({ apiKey: "***" }),
    });
    expect(JSON.stringify(payload)).not.toContain("sk-route-model-test");
    expect(JSON.stringify(payload)).not.toContain("hidden content");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("reads and saves editable agent configuration through the route", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-api-"));
    const previousVaultRoot = process.env.WRITING_VAULT_ROOT;
    process.env.WRITING_VAULT_ROOT = root;

    try {
      const { GET, POST } = await import("../app/api/agents/route");
      const initial = await GET();
      const initialPayload = await initial.json();

      expect(initial.status).toBe(200);
      expect(initialPayload.data.writer.definition).toContain("中文网文主笔");

      const response = await POST(
        new Request("http://localhost/api/agents", {
          method: "POST",
          body: JSON.stringify({
            writer: { name: "写手 A", definition: "写手 A 定义词" },
            reviewer: { name: "审稿 B", definition: "审稿 B 定义词" },
            optimizer: { name: "优化 C", definition: "优化 C 定义词" },
          }),
        }),
      );
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.data).toMatchObject({
        architect: { modelRole: "architect", name: "总纲解析 Agent" },
        writer: { modelRole: "writer", name: "写手 A" },
        reviewer: { modelRole: "reviewer", name: "审稿 B" },
        optimizer: { modelRole: "optimizer", name: "优化 C" },
      });
    } finally {
      if (previousVaultRoot === undefined) {
        delete process.env.WRITING_VAULT_ROOT;
      } else {
        process.env.WRITING_VAULT_ROOT = previousVaultRoot;
      }
      await rm(root, { force: true, recursive: true });
    }
  });

  it("reads and saves workbench provider configuration through the route", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-api-"));
    const previousVaultRoot = process.env.WRITING_VAULT_ROOT;
    process.env.WRITING_VAULT_ROOT = root;

    try {
      const { GET, POST } = await import("../app/api/config/route");
      const initial = await GET();
      const initialPayload = await initial.json();

      expect(initial.status).toBe(200);
      expect(initialPayload.data).toMatchObject({
        provider: { baseUrl: "https://api.openai.com/v1", apiKeyRef: "OPENAI_API_KEY" },
        workbench: { useModel: false },
      });

      const response = await POST(
        new Request("http://localhost/api/config", {
          method: "POST",
          body: JSON.stringify({
            provider: {
              baseUrl: "https://llm.example.test/v1",
              apiKeyRef: "TEST_WRITING_KEY",
              model: "saved-model",
              temperature: 0.4,
              contextTokens: 1000000,
              maxTokens: 2400,
            },
            workbench: {
              useModel: true,
              savePath: "D:\\WritingOutput",
              recentSavePaths: ["D:\\OldPath"],
            },
          }),
        }),
      );
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.data).toMatchObject({
        provider: { model: "saved-model", contextTokens: 1000000 },
        workbench: { useModel: true, savePath: "D:\\WritingOutput" },
      });
      expect(payload.data.workbench.recentSavePaths).toEqual(["D:\\WritingOutput", "D:\\OldPath"]);
      await expect(storeFile(root, ["Common", "provider-config.json"])).resolves.toContain("saved-model");
      await expect(storeFile(root, ["Common", "workbench-config.json"])).resolves.toContain('"useModel": true');
    } finally {
      if (previousVaultRoot === undefined) {
        delete process.env.WRITING_VAULT_ROOT;
      } else {
        process.env.WRITING_VAULT_ROOT = previousVaultRoot;
      }
      await rm(root, { force: true, recursive: true });
    }
  });

  it("does not persist direct API keys when saving workbench provider configuration", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-api-"));
    const previousVaultRoot = process.env.WRITING_VAULT_ROOT;
    const previousEnvFile = process.env.WRITING_ENV_FILE;
    process.env.WRITING_VAULT_ROOT = root;
    process.env.WRITING_ENV_FILE = join(root, ".env.local");

    try {
      const { POST } = await import("../app/api/config/route");
      const response = await POST(
        new Request("http://localhost/api/config", {
          method: "POST",
          body: JSON.stringify({
            provider: {
              baseUrl: "https://llm.example.test/v1",
              apiKeyRef: "OPENAI_API_KEY",
              apiKey: "sk-never-persist-this",
              model: "saved-model",
              temperature: 0.4,
              contextTokens: 1000000,
              maxTokens: 2400,
            },
            workbench: { useModel: true },
          }),
        }),
      );
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(JSON.stringify(payload)).not.toContain("sk-never-persist-this");
      expect(payload.data.providerSecret).toMatchObject({
        saved: true,
        keyRef: "OPENAI_API_KEY",
        preview: "sk-...this",
      });
      await expect(storeFile(root, ["Common", "provider-config.json"])).resolves.not.toContain(
        "sk-never-persist-this",
      );
      await expect(readFile(join(root, ".env.local"), "utf8")).resolves.toContain(
        "OPENAI_API_KEY=sk-never-persist-this",
      );
      expect(process.env.OPENAI_API_KEY).toBe("sk-never-persist-this");
    } finally {
      if (previousVaultRoot === undefined) {
        delete process.env.WRITING_VAULT_ROOT;
      } else {
        process.env.WRITING_VAULT_ROOT = previousVaultRoot;
      }
      if (previousEnvFile === undefined) {
        delete process.env.WRITING_ENV_FILE;
      } else {
        process.env.WRITING_ENV_FILE = previousEnvFile;
      }
      delete process.env.OPENAI_API_KEY;
      await rm(root, { force: true, recursive: true });
    }
  });

  it("reports saved provider keys from the local env file without leaking them", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-api-"));
    const previousVaultRoot = process.env.WRITING_VAULT_ROOT;
    const previousEnvFile = process.env.WRITING_ENV_FILE;
    process.env.WRITING_VAULT_ROOT = root;
    process.env.WRITING_ENV_FILE = join(root, ".env.local");
    delete process.env.OPENAI_API_KEY;
    await writeFile(join(root, ".env.local"), "OPENAI_API_KEY=sk-loaded-from-file\n", "utf8");

    try {
      const { GET } = await import("../app/api/config/route");
      const response = await GET();
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.data.providerSecret).toMatchObject({
        saved: true,
        keyRef: "OPENAI_API_KEY",
        preview: "sk-...file",
      });
      expect(JSON.stringify(payload)).not.toContain("sk-loaded-from-file");
    } finally {
      if (previousVaultRoot === undefined) {
        delete process.env.WRITING_VAULT_ROOT;
      } else {
        process.env.WRITING_VAULT_ROOT = previousVaultRoot;
      }
      if (previousEnvFile === undefined) {
        delete process.env.WRITING_ENV_FILE;
      } else {
        process.env.WRITING_ENV_FILE = previousEnvFile;
      }
      delete process.env.OPENAI_API_KEY;
      await rm(root, { force: true, recursive: true });
    }
  });

  it("imports an outline through the route", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-api-"));
    const previousVaultRoot = process.env.WRITING_VAULT_ROOT;
    process.env.WRITING_VAULT_ROOT = root;

    try {
      const store = createWorkspaceStore(root);
      const novel = await store.createNovel({
        title: "Route Outline Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for outline route tests.",
      });
      const { POST } = await import("../app/api/outlines/import/route");

      const response = await POST(
        new Request("http://localhost/api/outlines/import", {
          method: "POST",
          body: JSON.stringify({
            novelSlug: novel.slug,
            source: "TEXT",
            content: "第1章 起局\n主角拿到账本。\n\n第2章 入城\n主角进入边城。",
          }),
        }),
      );
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.data.chapters).toHaveLength(2);
      expect(payload.data.chapters[0].goal).toContain("账本");
    } finally {
      if (previousVaultRoot === undefined) {
        delete process.env.WRITING_VAULT_ROOT;
      } else {
        process.env.WRITING_VAULT_ROOT = previousVaultRoot;
      }
      await rm(root, { force: true, recursive: true });
    }
  });

  it("syncs and loads local novel library folders through routes", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-api-"));
    const savePath = join(root, "external");
    const previousVaultRoot = process.env.WRITING_VAULT_ROOT;
    process.env.WRITING_VAULT_ROOT = join(root, "internal");

    try {
      const store = createWorkspaceStore(process.env.WRITING_VAULT_ROOT);
      const novel = await store.createNovel({
        title: "Route Library Novel",
        genre: "fantasy",
        targetWords: 1200000,
        logline: "A safe fixture for route library sync tests.",
      });
      const syncRoute = await import("../app/api/novels/[id]/library/sync/route");
      const syncResponse = await syncRoute.POST(
        new Request("http://localhost/api/novels/id/library/sync", {
          method: "POST",
          body: JSON.stringify({ savePath }),
        }),
        { params: Promise.resolve({ id: novel.slug }) },
      );
      const syncPayload = await syncResponse.json();

      expect(syncResponse.status).toBe(200);
      expect(syncPayload.data.libraryPath).toContain("Route Library Novel");
      await expect(readFile(join(syncPayload.data.libraryPath, "00-项目索引", "项目索引.md"), "utf8")).resolves.toContain(
        "Route Library Novel",
      );

      const loadRoute = await import("../app/api/novels/library/load/route");
      const loadResponse = await loadRoute.POST(
        new Request("http://localhost/api/novels/library/load", {
          method: "POST",
          body: JSON.stringify({ savePath, projectPath: syncPayload.data.libraryPath }),
        }),
      );
      const loadPayload = await loadResponse.json();

      expect(loadResponse.status).toBe(200);
      expect(loadPayload.data.project.slug).toBe(novel.slug);
      expect(loadPayload.data.snapshot.obsidianPath).toContain("09-Obsidian仓库");
    } finally {
      if (previousVaultRoot === undefined) {
        delete process.env.WRITING_VAULT_ROOT;
      } else {
        process.env.WRITING_VAULT_ROOT = previousVaultRoot;
      }
      await rm(root, { force: true, recursive: true });
    }
  });

  it("lists local folders and outline files through the path picker route", async () => {
    const root = await mkdtemp(join(tmpdir(), "writing-api-"));
    await writeFile(join(root, "outline.md"), "story", "utf8");
    await writeFile(join(root, "ignored.json"), "{}", "utf8");
    await mkdir(join(root, "Drafts"), { recursive: true });

    try {
      const { POST } = await import("../app/api/paths/list/route");
      const response = await POST(
        new Request("http://localhost/api/paths/list", {
          method: "POST",
          body: JSON.stringify({ path: root }),
        }),
      );
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.data.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "Drafts", kind: "directory" }),
          expect.objectContaining({ name: "outline.md", kind: "file" }),
        ]),
      );
      expect(JSON.stringify(payload.data.entries)).not.toContain("ignored.json");
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});

async function storeFile(root: string, parts: string[]) {
  return readFile(join(root, ...parts), "utf8");
}
