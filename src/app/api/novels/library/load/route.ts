import { jsonHandler, readJson } from "@/lib/api";
import { loadNovelLibrary } from "@/lib/novel-library";
import { getWorkspaceStore } from "@/lib/server";

export async function POST(request: Request) {
  return jsonHandler(async () => loadNovelLibrary(getWorkspaceStore(), await readJson(request)));
}
