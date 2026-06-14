import {
  AppConfigSchema,
  ProviderConfigSchema,
  WorkbenchConfigSchema,
  type AppConfigInput,
  type ProviderConfigInput,
  type WorkbenchConfigInput,
} from "./schemas";
import { getSavedSecretPreview, saveApiKeyToLocalEnv, type SecretPreview } from "./secrets";
import { createWorkspaceStore } from "./storage";

type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;
export type AppConfigView = AppConfigInput & {
  providerSecret: SecretPreview;
};

export const defaultProviderConfig: ProviderConfigInput = {
  baseUrl: "https://api.openai.com/v1",
  apiKeyRef: "OPENAI_API_KEY",
  model: "gpt-4.1",
  temperature: 0.8,
  contextTokens: 1000000,
  maxTokens: 4000,
};

export const defaultWorkbenchConfig: WorkbenchConfigInput = {
  useModel: false,
  savePath: "",
  recentSavePaths: [],
};

export async function readAppConfig(store: WorkspaceStore): Promise<AppConfigView> {
  const [provider, workbench] = await Promise.all([readProviderConfig(store), readWorkbenchConfig(store)]);
  return withProviderSecret({ provider, workbench });
}

export async function saveAppConfig(store: WorkspaceStore, input: unknown): Promise<AppConfigView> {
  const parsed = AppConfigSchema.parse(input);
  await saveApiKeyToLocalEnv(parsed.provider.apiKeyRef, parsed.provider.apiKey);
  const config = stripDirectApiKey({
    ...parsed,
    workbench: normalizeWorkbenchConfig(parsed.workbench),
  });
  await Promise.all([
    store.writeJson(["Common", "provider-config.json"], config.provider),
    store.writeJson(["Common", "workbench-config.json"], config.workbench),
  ]);
  await store.writeText(["Common", "Workbench Config.md"], renderWorkbenchConfigMarkdown(config));
  return withProviderSecret(config);
}

function normalizeWorkbenchConfig(workbench: WorkbenchConfigInput): WorkbenchConfigInput {
  const savePath = workbench.savePath?.trim() ?? "";
  const recentSavePaths = [savePath, ...(workbench.recentSavePaths ?? [])]
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item, index, items) => items.indexOf(item) === index)
    .slice(0, 8);
  return {
    ...workbench,
    savePath,
    recentSavePaths,
  };
}

async function withProviderSecret(config: AppConfigInput): Promise<AppConfigView> {
  return {
    ...config,
    providerSecret: await getSavedSecretPreview(config.provider.apiKeyRef),
  };
}

function stripDirectApiKey(config: AppConfigInput): AppConfigInput {
  const provider = { ...config.provider };
  delete provider.apiKey;
  return {
    ...config,
    provider,
  };
}

async function readProviderConfig(store: WorkspaceStore): Promise<ProviderConfigInput> {
  try {
    return ProviderConfigSchema.parse(await store.readJson(["Common", "provider-config.json"]));
  } catch {
    return defaultProviderConfig;
  }
}

async function readWorkbenchConfig(store: WorkspaceStore): Promise<WorkbenchConfigInput> {
  try {
    return WorkbenchConfigSchema.parse(await store.readJson(["Common", "workbench-config.json"]));
  } catch {
    return defaultWorkbenchConfig;
  }
}

function renderWorkbenchConfigMarkdown(config: AppConfigInput) {
  return [
    "# Workbench Config",
    "",
    "## Provider",
    "",
    `- baseUrl: ${config.provider.baseUrl}`,
    `- apiKeyRef: ${config.provider.apiKeyRef}`,
    `- model: ${config.provider.model}`,
    `- temperature: ${config.provider.temperature}`,
    `- contextTokens: ${config.provider.contextTokens}`,
    `- maxTokens: ${config.provider.maxTokens}`,
    "",
    "## Workbench",
    "",
    `- useModel: ${config.workbench.useModel}`,
    "",
    "> Real API keys stay in local environment variables and are not written here.",
    "",
  ].join("\n");
}
