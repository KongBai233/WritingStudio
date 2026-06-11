import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { confirmChapterPlan } from "@/lib/workflows";

export async function POST(request: Request) {
  return jsonHandler(async () => confirmChapterPlan(getWorkspaceStore(), await readJson(request)));
}
