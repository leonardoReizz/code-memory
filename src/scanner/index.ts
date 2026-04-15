import fg from "fast-glob";
import path from "path";
import type { CodeMemoryConfig } from "../config/index.js";

export interface ScannedFile {
  path: string;
  name: string;
  module: string;
}

export async function scanProject(root: string, config: CodeMemoryConfig): Promise<ScannedFile[]> {
  const patterns = config.extensions.map((ext) => `**/*${ext}`);

  const files = await fg(patterns, {
    cwd: root,
    ignore: config.ignore,
  });

  return files.map((file) => ({
    path: file,
    name: path.basename(file),
    module: getModule(file, config.depth),
  }));
}

function getModule(filePath: string, depth: number): string {
  const parts = filePath.split("/");

  // Monorepo: apps/web/src/auth/service.ts -> "apps/web/auth"
  // Monorepo: packages/ui/src/button.ts -> "packages/ui"
  const skipDirs = new Set(["src", "lib", "dist"]);

  const meaningful: string[] = [];
  for (const part of parts.slice(0, -1)) { // exclude filename
    if (!skipDirs.has(part)) {
      meaningful.push(part);
    }
    if (meaningful.length >= depth) break;
  }

  return meaningful.length > 0 ? meaningful.join("/") : "root";
}
