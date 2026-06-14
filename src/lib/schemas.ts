import { z } from "zod";

export const NovelStatusSchema = z.enum(["PLANNING", "DRAFTING", "REVIEWING", "COMPLETE"]);

export const CreateNovelSchema = z.object({
  title: z.string().trim().min(1).max(120),
  genre: z.string().trim().min(1).max(80),
  targetWords: z.coerce.number().int().min(1000).max(20000000),
  logline: z.string().trim().min(1).max(800),
});

export const NovelProjectSchema = CreateNovelSchema.extend({
  id: z.string().min(1),
  slug: z.string().min(1),
  status: NovelStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const ProviderConfigSchema = z.object({
  baseUrl: z.string().url(),
  apiKeyRef: z.string().regex(/^[A-Z0-9_]+$/),
  apiKey: z.string().trim().min(1).optional(),
  model: z.string().trim().min(1),
  temperature: z.number().min(0).max(2).default(0.8),
  contextTokens: z.number().int().min(4096).max(2000000).default(1000000),
  maxTokens: z.number().int().min(256).max(128000).default(4000),
});

export const WorkbenchConfigSchema = z.object({
  useModel: z.boolean().default(false),
  savePath: z.string().trim().optional().default(""),
  recentSavePaths: z.array(z.string().trim().min(1)).max(8).optional().default([]),
});

export const PathListSchema = z.object({
  path: z.string().trim().optional().default(""),
});

export const AppConfigSchema = z.object({
  provider: ProviderConfigSchema,
  workbench: WorkbenchConfigSchema,
});

export const AgentRoleSchema = z.enum(["architect", "writer", "reviewer", "optimizer"]);

export const AgentDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  definition: z.string().trim().min(1).max(4000),
  provider: ProviderConfigSchema.optional(),
});

export const AgentConfigSchema = z.object({
  architect: AgentDefinitionSchema,
  writer: AgentDefinitionSchema,
  reviewer: AgentDefinitionSchema,
  optimizer: AgentDefinitionSchema,
});

export const AgentOverridesSchema = AgentConfigSchema.partial();

export const ReferenceImportSchema = z.object({
  novelSlug: z.string().trim().min(1),
  kind: z.enum(["LOCAL_FILE", "LEGAL_URL"]),
  source: z.string().trim().min(1).max(2000),
  note: z.string().trim().max(1000).optional(),
});

export const ReferenceSearchSchema = z.object({
  query: z.string().trim().min(1).max(200),
  genre: z.string().trim().max(80).optional(),
});

export const ReferenceProfileInputSchema = z.object({
  provider: ProviderConfigSchema.optional(),
});

export const ChapterPlanInputSchema = z.object({
  novelSlug: z.string().trim().min(1),
  chapterNumber: z.coerce.number().int().min(1),
  goal: z.string().trim().min(1).max(1000),
  savePath: z.string().trim().optional(),
});

export const ChapterDraftInputSchema = ChapterPlanInputSchema.extend({
  plan: z.string().trim().min(1),
  provider: ProviderConfigSchema.optional(),
  agents: AgentOverridesSchema.optional(),
});

export const ChapterPlanConfirmInputSchema = ChapterPlanInputSchema.extend({
  plan: z.string().trim().min(1),
});

export const ChapterActionSchema = z.object({
  novelSlug: z.string().trim().min(1),
  chapterNumber: z.coerce.number().int().min(1),
  content: z.string().trim().min(1),
  provider: ProviderConfigSchema.optional(),
  agents: AgentOverridesSchema.optional(),
  savePath: z.string().trim().optional(),
});

export const SerialChaptersInputSchema = z.object({
  novelSlug: z.string().trim().min(1),
  startChapterNumber: z.coerce.number().int().min(1),
  chapterCount: z.coerce.number().int().min(1).max(20).default(1),
  goal: z.string().trim().min(1).max(1000),
  provider: ProviderConfigSchema.optional(),
  agents: AgentOverridesSchema.optional(),
  savePath: z.string().trim().optional(),
});

export const OutlineImportSchema = z.object({
  novelSlug: z.string().trim().min(1),
  source: z.enum(["TEXT", "LOCAL_FILE", "LOCAL_PROJECT"]),
  content: z.string().trim().min(1).max(200000),
  savePath: z.string().trim().optional(),
});

export const StoryArcPlanInputSchema = z.object({
  novelSlug: z.string().trim().min(1),
  startChapter: z.coerce.number().int().min(1).optional(),
  chaptersPerSegment: z.coerce.number().int().min(5).max(100).default(20),
  segmentCount: z.coerce.number().int().min(1).max(10).default(1),
  savePath: z.string().trim().optional(),
});

export const ChapterAcceptSchema = z.object({
  novelSlug: z.string().trim().min(1),
  chapterNumber: z.coerce.number().int().min(1),
  savePath: z.string().trim().optional(),
});

export const CompleteNovelSchema = z.object({
  novelSlug: z.string().trim().min(1),
  summary: z.string().trim().max(2000).optional(),
  savePath: z.string().trim().optional(),
});

export const RetrospectiveInputSchema = z.object({
  novelSlug: z.string().trim().min(1),
  notes: z.string().trim().min(1).max(6000),
  savePath: z.string().trim().optional(),
});

export const NovelLibrarySyncSchema = z.object({
  savePath: z.string().trim().min(1),
});

export const NovelLibraryLoadSchema = z.object({
  savePath: z.string().trim().min(1),
  projectPath: z.string().trim().min(1).optional(),
  novelSlug: z.string().trim().min(1).optional(),
});

export const CanonFactInputSchema = z.object({
  novelSlug: z.string().trim().min(1),
  fact: z.string().trim().min(1).max(1000),
  chapter: z.coerce.number().int().min(0).optional(),
  knownBy: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  mustNot: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  source: z.string().trim().max(240).optional(),
});

export type CreateNovelInput = z.infer<typeof CreateNovelSchema>;
export type NovelProject = z.infer<typeof NovelProjectSchema>;
export type ProviderConfigInput = z.infer<typeof ProviderConfigSchema>;
export type WorkbenchConfigInput = z.infer<typeof WorkbenchConfigSchema>;
export type AppConfigInput = z.infer<typeof AppConfigSchema>;
export type AgentConfigInput = z.infer<typeof AgentConfigSchema>;
export type AgentRole = z.infer<typeof AgentRoleSchema>;
export type OutlineImportInput = z.infer<typeof OutlineImportSchema>;
export type StoryArcPlanInput = z.infer<typeof StoryArcPlanInputSchema>;
export type NovelLibrarySyncInput = z.infer<typeof NovelLibrarySyncSchema>;
export type NovelLibraryLoadInput = z.infer<typeof NovelLibraryLoadSchema>;
