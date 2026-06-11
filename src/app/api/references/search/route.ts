import { jsonHandler, readJson } from "@/lib/api";
import { searchReferenceCandidates } from "@/lib/workflows";

export async function POST(request: Request) {
  return jsonHandler(async () => await searchReferenceCandidates(await readJson(request)));
}
