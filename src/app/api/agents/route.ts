import { jsonHandler, readJson } from "@/lib/api";
import { readAgentConfig, saveAgentConfig } from "@/lib/agents";
import { getWorkspaceStore } from "@/lib/server";

export async function GET() {
  return jsonHandler(async () => readAgentConfig(getWorkspaceStore()));
}

export async function POST(request: Request) {
  return jsonHandler(async () => saveAgentConfig(getWorkspaceStore(), await readJson(request)));
}
