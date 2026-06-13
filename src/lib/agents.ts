import {
  AgentConfigSchema,
  AgentOverridesSchema,
  type AgentConfigInput,
  type AgentRole,
  type ProviderConfigInput,
} from "./schemas";
import { saveApiKeyToLocalEnv } from "./secrets";
import { createWorkspaceStore } from "./storage";

type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

type PersistedAgentDefinition = AgentConfigInput[AgentRole] & {
  modelRole: AgentRole;
};

type PersistedAgentConfig = {
  architect: PersistedAgentDefinition;
  writer: PersistedAgentDefinition;
  reviewer: PersistedAgentDefinition;
  optimizer: PersistedAgentDefinition;
};

export type AgentRuntime = AgentConfigInput[AgentRole] & {
  role: AgentRole;
};

export const defaultAgentConfig: AgentConfigInput = {
  architect: {
    name: "总纲解析 Agent",
    definition:
      "你是中文长篇网文总纲架构师。读取用户导入的大纲或设定圣经后，提炼作品题目、题材、目标字数、章节总数、单章字数、核心正典、首章目标和后续创作约束；只输出可落盘的结构化规划，不写正文。",
  },
  writer: {
    name: "主笔 Agent",
    definition:
      "你是成熟的中文网文主笔。只输出正文，严格服从设定、章节规格、正典账本和参考画像；用具体动作、物件、对话和场景压力推进，不写助手式解释。",
  },
  reviewer: {
    name: "审稿 Agent",
    definition:
      "你是严厉的中文网文审稿人。优先检查正典冲突、POV 知识越界、AI 味、节奏断点、人物声纹漂移和章尾钩子；指出硬伤，不写客套话。",
  },
  optimizer: {
    name: "优化 Agent",
    definition:
      "你是成熟的中文网文修订编辑。只输出优化后的正文；保留事件和设定，删除抽象解释、空泛升华、机械转折和弱钩子，用更具体的动作与场景压力替代。",
  },
};

export function mergeAgentConfig(overrides?: Partial<AgentConfigInput>): AgentConfigInput {
  return AgentConfigSchema.parse({
    architect: { ...defaultAgentConfig.architect, ...overrides?.architect },
    writer: { ...defaultAgentConfig.writer, ...overrides?.writer },
    reviewer: { ...defaultAgentConfig.reviewer, ...overrides?.reviewer },
    optimizer: { ...defaultAgentConfig.optimizer, ...overrides?.optimizer },
  });
}

export async function readAgentConfig(store: WorkspaceStore): Promise<AgentConfigInput> {
  try {
    const persisted = await store.readJson<Partial<PersistedAgentConfig>>(["Common", "agent-config.json"]);
    return mergeAgentConfig(persisted);
  } catch {
    return defaultAgentConfig;
  }
}

export async function saveAgentConfig(store: WorkspaceStore, input: unknown): Promise<PersistedAgentConfig> {
  const config = mergeAgentConfig(AgentOverridesSchema.parse(input));
  await Promise.all([
    saveApiKeyToLocalEnv(config.writer.provider?.apiKeyRef ?? "", config.writer.provider?.apiKey),
    saveApiKeyToLocalEnv(config.reviewer.provider?.apiKeyRef ?? "", config.reviewer.provider?.apiKey),
    saveApiKeyToLocalEnv(config.optimizer.provider?.apiKeyRef ?? "", config.optimizer.provider?.apiKey),
    saveApiKeyToLocalEnv(config.architect.provider?.apiKeyRef ?? "", config.architect.provider?.apiKey),
  ]);
  const persisted: PersistedAgentConfig = {
    architect: { modelRole: "architect", ...stripDirectProviderKey(config.architect) },
    writer: { modelRole: "writer", ...stripDirectProviderKey(config.writer) },
    reviewer: { modelRole: "reviewer", ...stripDirectProviderKey(config.reviewer) },
    optimizer: { modelRole: "optimizer", ...stripDirectProviderKey(config.optimizer) },
  };

  await store.writeJson(["Common", "agent-config.json"], persisted);
  await store.writeText(["Common", "Agent Config.md"], renderAgentConfigMarkdown(persisted));

  return persisted;
}

function stripDirectProviderKey(agent: AgentConfigInput[AgentRole]): AgentConfigInput[AgentRole] {
  if (!agent.provider) return agent;
  const provider = { ...agent.provider };
  delete provider.apiKey;
  return {
    ...agent,
    provider,
  };
}

export async function resolveAgentRuntime(
  store: WorkspaceStore,
  role: AgentRole,
  overrides?: Partial<AgentConfigInput>,
  fallbackProvider?: ProviderConfigInput,
): Promise<AgentRuntime> {
  const stored = await readAgentConfig(store);
  const merged = mergeAgentConfig({
    ...stored,
    ...overrides,
    [role]: { ...stored[role], ...overrides?.[role] },
  });
  const agent = merged[role];
  return {
    role,
    ...agent,
    provider: agent.provider ?? fallbackProvider,
  };
}

function renderAgentConfigMarkdown(config: PersistedAgentConfig) {
  return [
    "# Agent Config",
    "",
    ...(["architect", "writer", "reviewer", "optimizer"] as const).flatMap((role) => {
      const agent = config[role];
      return [
        `## ${agent.name}`,
        "",
        `- role: ${role}`,
        `- provider: ${agent.provider ? agent.provider.model : "inherit request provider / fallback"}`,
        "",
        "```text",
        agent.definition,
        "```",
        "",
      ];
    }),
  ].join("\n");
}
