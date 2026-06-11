import { jsonHandler, readJson } from "@/lib/api";
import { testOpenAICompatibleProvider } from "@/lib/model";

export async function POST(request: Request) {
  return jsonHandler(async () => testOpenAICompatibleProvider(await readJson(request)));
}
