import { jsonHandler, readJson } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";

export async function GET() {
  return jsonHandler(async () => getWorkspaceStore().listNovels());
}

export async function POST(request: Request) {
  return jsonHandler(async () => {
    const body = await readJson(request);
    return getWorkspaceStore().createNovel(body);
  }, { status: 201 });
}
