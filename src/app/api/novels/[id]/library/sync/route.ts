import { jsonHandler, readJson } from "@/lib/api";
import { syncNovelLibrary } from "@/lib/novel-library";
import { getWorkspaceStore } from "@/lib/server";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonHandler(async () => {
    const { id } = await context.params;
    return syncNovelLibrary(getWorkspaceStore(), id, await readJson(request));
  });
}
