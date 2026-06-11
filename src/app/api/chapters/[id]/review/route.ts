import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { runChapterReview } from "@/lib/workflows";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return jsonHandler(async () => {
    const { id } = await ctx.params;
    const body = (await readJson(request)) as Record<string, unknown>;
    return runChapterReview(getWorkspaceStore(), { ...body, chapterNumber: Number(id) });
  });
}
