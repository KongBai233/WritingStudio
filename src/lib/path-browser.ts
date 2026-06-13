import { readdir, stat } from "node:fs/promises";
import { basename, parse, resolve } from "node:path";
import { PathListSchema } from "./schemas";

export type PathListResult = {
  currentPath: string;
  parentPath?: string;
  entries: Array<{ name: string; path: string; kind: "directory" | "file" }>;
};

export async function listLocalPath(input: unknown): Promise<PathListResult> {
  const data = PathListSchema.parse(input);
  const currentPath = resolve(data.path || process.cwd());
  const info = await stat(currentPath);
  const directory = info.isDirectory() ? currentPath : resolve(currentPath, "..");
  const root = parse(directory).root;
  const entries = await readdir(directory, { withFileTypes: true });

  return {
    currentPath: directory,
    ...(directory !== root ? { parentPath: resolve(directory, "..") } : {}),
    entries: entries
      .filter((entry) => !entry.name.startsWith("."))
      .filter((entry) => entry.isDirectory() || /\.(?:txt|md|markdown)$/i.test(entry.name))
      .slice(0, 200)
      .map((entry) => ({
        name: entry.name || basename(entry.name),
        path: resolve(directory, entry.name),
        kind: entry.isDirectory() ? ("directory" as const) : ("file" as const),
      }))
      .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1)),
  };
}
