import fs from "fs/promises";
import path from "path";

const CONFIG_FILE = ".code-memory.json";

export interface CodeMemoryConfig {
  extensions: string[];
  ignore: string[];
  depth: number;
}

const DEFAULT_CONFIG: CodeMemoryConfig = {
  extensions: [".ts", ".tsx", ".js", ".jsx"],
  ignore: [
    // Dependencies
    "**/node_modules/**",
    // Build output
    "**/dist/**",
    "**/build/**",
    "**/out/**",
    "**/.output/**",
    // Frameworks
    "**/.next/**",
    "**/.nuxt/**",
    "**/.svelte-kit/**",
    "**/.astro/**",
    // Code-memory
    "**/.ai-memory/**",
    // Version control
    "**/.git/**",
    // Cache & temp
    "**/.cache/**",
    "**/.turbo/**",
    "**/.vercel/**",
    "**/coverage/**",
    "**/.nyc_output/**",
    // Lock files & generated
    "**/*.lock",
    "**/*.min.js",
    "**/*.min.css",
    "**/*.d.ts",
    "**/*.map",
  ],
  depth: 3,
};

export async function loadConfig(root: string): Promise<CodeMemoryConfig> {
  const configPath = path.join(root, CONFIG_FILE);

  try {
    const raw = await fs.readFile(configPath, "utf-8");
    const userConfig = JSON.parse(raw) as CodeMemoryConfig;

    return {
      extensions: userConfig.extensions,
      ignore: userConfig.ignore,
      depth: userConfig.depth,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export async function initConfig(root: string): Promise<boolean> {
  const configPath = path.join(root, CONFIG_FILE);

  try {
    await fs.access(configPath);
    return false; // already exists
  } catch {
    // doesn't exist, create it
  }

  await fs.writeFile(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n");
  return true;
}
