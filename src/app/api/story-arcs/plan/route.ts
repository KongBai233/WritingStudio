import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { createStoryArcPlan } from "@/lib/workflows";

export async function POST(request: Request) {
  return jsonHandler(async () => createStoryArcPlan(getWorkspaceStore(), await readJson(request)));
}
