import { jsonHandler } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { readNovelMemorySnapshot } from "@/lib/workflows";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  return jsonHandler(async () => {
    const { id } = await ctx.params;
    return readNovelMemorySnapshot(getWorkspaceStore(), id);
  });
}
