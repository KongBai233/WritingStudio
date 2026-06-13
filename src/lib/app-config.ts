import {
  AppConfigSchema,
  ProviderConfigSchema,
  WorkbenchConfigSchema,
  type AppConfigInput,
  type ProviderConfigInput,
  type WorkbenchConfigInput,
} from "./schemas";
import { createWorkspaceStore } from "./storage";

type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

export const defaultProviderConfig: ProviderConfigInput = {
  baseUrl: "https://api.openai.com/v1",
  apiKeyRef: "OPENAI_API_KEY",
  model: "gpt-4.1",
  temperature: 0.8,
  maxTokens: 4000,
};

export const defaultWorkbenchConfig: WorkbenchConfigInput = {
  useModel: false,
};

export async function readAppConfig(store: WorkspaceStore): Promise<AppConfigInput> {
  const [provider, workbench] = await Promise.all([readProviderConfig(store), readWorkbenchConfig(store)]);
  return { provider, workbench };
}

export async function saveAppConfig(store: WorkspaceStore, input: unknown): Promise<AppConfigInput> {
  const config = stripDirectApiKey(AppConfigSchema.parse(input));
  await Promise.all([
    store.writeJson(["Common", "provider-config.json"], config.provider),
    store.writeJson(["Common", "workbench-config.json"], config.workbench),
  ]);
  await store.writeText(["Common", "Workbench Config.md"], renderWorkbenchConfigMarkdown(config));
  return config;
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
