import { afterEach, describe, expect, it, vi } from "vitest";
import { callOpenAICompatible, redactProviderConfig, resolveProviderConfig, testOpenAICompatibleProvider } from "./model";

describe("model provider configuration", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves OpenAI-compatible settings from environment variables", () => {
    const config = resolveProviderConfig(
      {
        baseUrl: "https://api.example.com/v1",
        apiKeyRef: "TEST_WRITING_KEY",
        model: "writer-pro",
        temperature: 0.75,
        contextTokens: 1000000,
        maxTokens: 4000,
      },
      { TEST_WRITING_KEY: "sk-real-key" },
    );

    expect(config.apiKey).toBe("sk-real-key");
    expect(config.baseUrl).toBe("https://api.example.com/v1");
    expect(config.contextTokens).toBe(1000000);
  });

  it("resolves direct API keys for one-off connection tests", () => {
    const config = resolveProviderConfig(
      {
        baseUrl: "https://api.example.com/v1",
        apiKeyRef: "OPENAI_API_KEY",
        apiKey: "sk-direct-key",
        model: "writer-pro",
        temperature: 0.75,
        maxTokens: 4000,
      },
      {},
    );

    expect(config.apiKey).toBe("sk-direct-key");
  });

  it("redacts secrets before configs are logged or returned", () => {
    const safe = redactProviderConfig({
      baseUrl: "https://api.example.com/v1",
      apiKeyRef: "TEST_WRITING_KEY",
      apiKey: "sk-real-key",
      model: "writer-pro",
      temperature: 0.75,
      maxTokens: 4000,
    });

    expect(JSON.stringify(safe)).not.toContain("sk-real-key");
    expect(safe.apiKey).toBe("***");
  });

  it("retries transient model failures before returning content", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ choices: [{ message: { content: "正文从场景开始。" } }] }),
      });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      callOpenAICompatible(
        {
          baseUrl: "https://api.example.com/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          apiKey: "sk-real-key",
          model: "writer-pro",
          temperature: 0.75,
          contextTokens: 1000000,
          maxTokens: 4000,
        },
        [{ role: "user", content: "写第一章" }],
      ),
    ).resolves.toBe("正文从场景开始。");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const requestBody = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body)) as {
      max_tokens: number;
      contextTokens?: number;
    };
    expect(requestBody.max_tokens).toBe(4000);
    expect(requestBody.contextTokens).toBeUndefined();
  });

  it("does not retry non-rate-limit client errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 400 });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      callOpenAICompatible(
        {
          baseUrl: "https://api.example.com/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          apiKey: "sk-real-key",
          model: "writer-pro",
          temperature: 0.75,
          maxTokens: 4000,
        },
        [{ role: "user", content: "draft" }],
      ),
    ).rejects.toThrow("400");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries rate-limit errors before returning content", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ choices: [{ message: { content: "chapter text" } }] }),
      });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      callOpenAICompatible(
        {
          baseUrl: "https://api.example.com/v1",
          apiKeyRef: "TEST_WRITING_KEY",
          apiKey: "sk-real-key",
          model: "writer-pro",
          temperature: 0.75,
          maxTokens: 4000,
        },
        [{ role: "user", content: "draft" }],
      ),
    ).resolves.toBe("chapter text");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("tests provider connectivity without returning secrets or model content", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "pong secret response" } }] }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await testOpenAICompatibleProvider(
      {
        baseUrl: "https://api.example.com/v1",
        apiKeyRef: "TEST_WRITING_KEY",
        model: "writer-pro",
        temperature: 0.1,
        maxTokens: 256,
      },
      { TEST_WRITING_KEY: "sk-provider-test" },
    );

    expect(result).toMatchObject({
      ok: true,
      model: "writer-pro",
      provider: expect.objectContaining({ apiKey: "***" }),
    });
    expect(JSON.stringify(result)).not.toContain("sk-provider-test");
    expect(JSON.stringify(result)).not.toContain("pong secret response");
    const requestBody = String((fetchMock.mock.calls[0][1] as RequestInit).body);
    expect(requestBody).toContain("connection check");
    expect(requestBody).not.toContain("sk-provider-test");
  });

  it("tests provider connectivity with a direct API key without leaking it", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "ok" } }] }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await testOpenAICompatibleProvider({
      baseUrl: "https://api.example.com/v1",
      apiKeyRef: "OPENAI_API_KEY",
      apiKey: "sk-direct-provider-test",
      model: "writer-pro",
      temperature: 0.1,
      maxTokens: 256,
    });

    expect(result.provider.apiKey).toBe("***");
    expect(JSON.stringify(result)).not.toContain("sk-direct-provider-test");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("fails provider connectivity early when the configured key is missing", async () => {
    await expect(
      testOpenAICompatibleProvider(
        {
          baseUrl: "https://api.example.com/v1",
          apiKeyRef: "MISSING_WRITING_KEY",
          model: "writer-pro",
          temperature: 0.1,
          maxTokens: 256,
        },
        {},
      ),
    ).rejects.toThrow("MISSING_WRITING_KEY");
  });
});
