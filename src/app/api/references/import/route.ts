import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { importReferenceSource } from "@/lib/workflows";

export async function POST(request: Request) {
  return jsonHandler(async () => importReferenceSource(getWorkspaceStore(), await readJson(request)));
}
