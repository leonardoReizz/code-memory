import chokidar from "chokidar";
import path from "path";
import { scanProject } from "../scanner/index.js";
import { updateModule } from "../memory/index.js";
import type { CodeMemoryConfig } from "../config/index.js";

export function watchProject(root: string, config: CodeMemoryConfig) {
  // Extract dir names from ignore globs for chokidar filtering
  const ignoredDirs = config.ignore
    .map((g) => g.replace(/^\*\*\//, "").replace(/\/\*\*$/, ""))
    .filter((g) => !g.includes("*"));

  const watcher = chokidar.watch(root, {
    ignored: (filePath: string) => {
      const relative = path.relative(root, filePath);
      return ignoredDirs.some((dir) => relative.split(path.sep).includes(dir));
    },
    persistent: true,
    ignoreInitial: true,
  });

  const extensions = new Set(config.extensions);

  const handleChange = async (filePath: string) => {
    const ext = path.extname(filePath);
    if (!extensions.has(ext)) return;

    const relative = path.relative(root, filePath);
    const parts = relative.split("/");
    const moduleName = parts[0] === "src" && parts.length >= 2
      ? (parts[1] ?? "root")
      : (parts[0] ?? "root");

    console.log(`\x1b[36m↻\x1b[0m File changed: ${relative} (module: ${moduleName})`);

    // Re-scan and update only this module
    const allFiles = await scanProject(root, config);
    await updateModule(root, allFiles, moduleName);

    console.log(`\x1b[32m✔\x1b[0m Module "${moduleName}" updated`);
  };

  watcher
    .on("change", handleChange)
    .on("add", handleChange)
    .on("unlink", handleChange);

  console.log(`\x1b[35m👁\x1b[0m  Watching project for changes...`);
  console.log(`\x1b[90m   Press Ctrl+C to stop\x1b[0m\n`);

  return watcher;
}
