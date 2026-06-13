import { ProviderConfigSchema, type ProviderConfigInput } from "./schemas";

export type ResolvedProviderConfig = ProviderConfigInput & {
  apiKey: string;
};

export function resolveProviderConfig(
  input: unknown,
  env: Record<string, string | undefined> = process.env,
): ResolvedProviderConfig {
  const config = ProviderConfigSchema.parse(input);
  const apiKey = config.apiKey || env[config.apiKeyRef];

  if (!apiKey) {
    throw new Error(`Missing API key env var: ${config.apiKeyRef}`);
  }

  return { ...config, apiKey };
}

export function redactProviderConfig<T extends { apiKey?: string }>(config: T): Omit<T, "apiKey"> & { apiKey: "***" } {
  return { ...config, apiKey: "***" };
}

export type ProviderConnectionTestResult = {
  ok: true;
  model: string;
  durationMs: number;
  provider: ReturnType<typeof redactProviderConfig<ResolvedProviderConfig>>;
};

export async function testOpenAICompatibleProvider(
  input: unknown,
  env: Record<string, string | undefined> = process.env,
): Promise<ProviderConnectionTestResult> {
  const config = resolveProviderConfig(input, env);
  const startedAt = Date.now();
  await callOpenAICompatible(
    {
      ...config,
      temperature: 0,
      maxTokens: Math.min(config.maxTokens, 256),
    },
    [
      {
        role: "user",
        content: "connection check: reply with ok",
      },
    ],
  );

  return {
    ok: true,
    model: config.model,
    durationMs: Date.now() - startedAt,
    provider: redactProviderConfig(config),
  };
}

export async function callOpenAICompatible(
  config: ResolvedProviderConfig,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
): Promise<string> {
  const attempts = 3;
  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(`${config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          temperature: config.temperature,
          max_tokens: config.maxTokens,
        }),
      });

      if (!response.ok) {
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          throw new NonRetryableModelError(`Model request failed with ${response.status}`);
        }
        throw new Error(`Model request failed with ${response.status}`);
      }

      const body = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = body.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("Model response did not include message content");
      }

      return content;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("Model request failed");
      if (lastError instanceof NonRetryableModelError) break;
      if (attempt === attempts) break;
    }
  }

  throw lastError ?? new Error("Model request failed");
}

class NonRetryableModelError extends Error {}
