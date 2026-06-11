import { jsonHandler } from "@/lib/api";
import { getWorkspaceStore } from "@/lib/server";
import { readSkillLibrary, syncSkillLibrary } from "@/lib/skills";

export async function GET() {
  return jsonHandler(async () => readSkillLibrary(getWorkspaceStore()));
}

export async function POST() {
  return jsonHandler(async () => syncSkillLibrary(getWorkspaceStore()));
}
