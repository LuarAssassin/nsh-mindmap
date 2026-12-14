import type { Dirent } from "node:fs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "../..");

const ignoredDirectories = new Set([
  ".git",
  ".nsh",
  "dist",
  "node_modules",
  "out",
]);

export function entries(relativePath: string): Dirent[] {
  const absolute = join(root, relativePath);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}

export function readSource(relativePath: string): string {
  return readFileSync(join(root, relativePath), "utf8");
}

export function walk(
  relativePath: string,
  onFile: (path: string) => void,
  onDirectory?: (path: string) => void,
): void {
  const absolute = join(root, relativePath);
  if (!existsSync(absolute)) return;
  for (const entry of entries(relativePath)) {
    const next =
      relativePath === "." ? entry.name : `${relativePath}/${entry.name}`;
    if (entry.isDirectory()) {
      if (ignoredDirectories.has(entry.name)) continue;
      onDirectory?.(next);
      walk(next, onFile, onDirectory);
    } else if (entry.isFile()) {
      onFile(next);
    }
  }
}
