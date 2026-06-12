import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { optimizeChapter } from "@/lib/workflows";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return jsonHandler(async () => {
    const { id } = await ctx.params;
    return optimizeChapter(getWorkspaceStore(), {
      ...(await readJson(request) as Record<string, unknown>),
      chapterNumber: Number(id),
    });
  });
}
