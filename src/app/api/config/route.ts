import { jsonHandler, readJson } from "@/lib/api";
import { readAppConfig, saveAppConfig } from "@/lib/app-config";
import { getWorkspaceStore } from "@/lib/server";

export async function GET() {
  return jsonHandler(async () => readAppConfig(getWorkspaceStore()));
}

export async function POST(request: Request) {
  return jsonHandler(async () => saveAppConfig(getWorkspaceStore(), await readJson(request)));
}
