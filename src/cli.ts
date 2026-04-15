#!/usr/bin/env npx tsx

import fs from "fs/promises";
import path from "path";
import { loadConfig, initConfig } from "./config/index.js";
import { scanProject } from "./scanner/index.js";
import { analyzeProject } from "./analyzer/index.js";
import { saveMemory, measureTokenSavings } from "./memory/index.js";
import { watchProject } from "./watcher/index.js";

function formatTokens(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function formatBytes(chars: number): string {
  const kb = chars / 1024;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${kb.toFixed(1)} KB`;
}

const command = process.argv[2];
const targetDir = process.argv[3] ?? process.cwd();

async function scan() {
  const config = await loadConfig(targetDir);
  console.log(`\n\x1b[36m⟳\x1b[0m  Scanning project: ${targetDir}\n`);

  const files = await scanProject(targetDir, config);

  console.log(`\x1b[36m⟳\x1b[0m  Analyzing exports, imports and types...\n`);
  const modules = analyzeProject(targetDir, files);

  const { totalFiles, totalModules } = await saveMemory(targetDir, files, modules);
  const stats = await measureTokenSavings(targetDir, files);

  console.log(`\x1b[32m✔\x1b[0m ${totalFiles} files scanned`);
  console.log(`\x1b[32m✔\x1b[0m ${totalModules} modules analyzed (exports, imports, types)`);
  console.log(`\x1b[32m✔\x1b[0m Memory saved to .ai-memory/`);
  console.log(`\x1b[32m✔\x1b[0m Module summaries updated`);
  console.log(`\x1b[32m✔\x1b[0m Dependency graph generated`);
  console.log("");
  console.log(`\x1b[33m📊 Token impact:\x1b[0m`);
  console.log(`   Source code:   ${formatTokens(stats.sourceTokensEstimate)} tokens (${formatBytes(stats.sourceChars)})`);
  console.log(`   .ai-memory/:   ${formatTokens(stats.memoryTokensEstimate)} tokens (${formatBytes(stats.memoryChars)})`);
  console.log(`   Savings:       \x1b[32m${stats.savingsPercent}%\x1b[0m fewer tokens per session`);

  await ensureClaudeMd(targetDir);
  console.log(`\x1b[32m✔\x1b[0m CLAUDE.md configured to read .ai-memory/\n`);
}

const CLAUDE_MD_BLOCK = `# Project Memory (code-memory)

Before starting any task, read the files in \`.ai-memory/\` to understand the project structure.

- \`.ai-memory/dependency-graph.md\` — dependency graph and impact analysis between modules
- \`.ai-memory/*.md\` files — module summaries with exports, types, and responsibilities
- \`.ai-memory/project-map.json\` — full file map

When modifying a module, always check \`dependency-graph.md\` first to understand what other modules may be affected.

Always consult these files first instead of scanning the entire codebase. This saves tokens and gives you immediate context about the project architecture.
`;

const MARKER = "# Project Memory (code-memory)";

async function ensureClaudeMd(root: string) {
  const claudeMdPath = path.join(root, "CLAUDE.md");

  let content = "";
  try {
    content = await fs.readFile(claudeMdPath, "utf-8");
  } catch {
    // File doesn't exist yet
  }

  // Already has our block
  if (content.includes(MARKER)) return;

  // Append our block
  const separator = content.length > 0 ? "\n\n" : "";
  await fs.writeFile(claudeMdPath, content + separator + CLAUDE_MD_BLOCK);
}

async function watch() {
  // First do an initial scan
  await scan();

  console.log(`\x1b[90m---\x1b[0m\n`);

  // Then start watching
  const config = await loadConfig(targetDir);
  watchProject(targetDir, config);
}

async function init() {
  const created = await initConfig(targetDir);
  if (created) {
    console.log(`\x1b[32m✔\x1b[0m Created .code-memory.json with default config`);
    console.log(`\x1b[90m  Edit it to customize extensions, ignore patterns, and module depth\x1b[0m\n`);
  } else {
    console.log(`\x1b[33m⚠\x1b[0m .code-memory.json already exists\n`);
  }
}

function help() {
  console.log(`
\x1b[1mcode-memory\x1b[0m - AI project memory CLI

\x1b[33mUsage:\x1b[0m
  code-memory <command> [target-dir]

\x1b[33mCommands:\x1b[0m
  scan     Scan project, generate .ai-memory/ and configure CLAUDE.md
  watch    Scan + watch for changes in real-time
  init     Create .code-memory.json config file
  help     Show this help message

\x1b[33mExamples:\x1b[0m
  code-memory scan
  code-memory scan /path/to/project
  code-memory watch
`);
}

switch (command) {
  case "scan":
    scan();
    break;
  case "watch":
    watch();
    break;
  case "init":
    init();
    break;
  case "help":
  case "--help":
  case "-h":
    help();
    break;
  default:
    if (!command) {
      help();
    } else {
      console.log(`\x1b[31m✗\x1b[0m Unknown command: ${command}\n`);
      help();
    }
}
