import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { createReferenceProfile } from "@/lib/workflows";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return jsonHandler(async () => {
    const { id } = await ctx.params;
    return createReferenceProfile(getWorkspaceStore(), id, await readJson(request));
  });
}
