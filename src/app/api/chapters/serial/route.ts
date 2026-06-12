import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { runSerialChapters } from "@/lib/workflows";

export async function POST(request: Request) {
  return jsonHandler(async () => runSerialChapters(getWorkspaceStore(), await readJson(request)));
}
