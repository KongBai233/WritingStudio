import { jsonHandler, readJson } from "@/lib/api";
import { listLocalPath } from "@/lib/path-browser";

export async function POST(request: Request) {
  return jsonHandler(async () => listLocalPath(await readJson(request)));
}
