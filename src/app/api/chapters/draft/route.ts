import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { createChapterDraft } from "@/lib/workflows";

export async function POST(request: Request) {
  return jsonHandler(async () => createChapterDraft(getWorkspaceStore(), await readJson(request)));
}
