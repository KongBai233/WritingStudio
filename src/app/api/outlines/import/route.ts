import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { importNovelOutline } from "@/lib/workflows";

export async function POST(request: Request) {
  return jsonHandler(async () => importNovelOutline(getWorkspaceStore(), await readJson(request)));
}
