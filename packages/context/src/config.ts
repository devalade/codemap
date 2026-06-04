import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { codemapDir, CONFIG_FILE } from "@codemap/core";

export interface ContextConfig {
  defaultMaxFiles: number;
  defaultMaxSymbols: number;
  defaultTokenBudget: number;
  maxPayloadBytes: number;
}

const DEFAULTS: ContextConfig = {
  defaultMaxFiles: 12,
  defaultMaxSymbols: 30,
  defaultTokenBudget: 8000,
  maxPayloadBytes: 512 * 1024,
};

export function loadContextConfig(rootPath: string): ContextConfig {
  const cfg = { ...DEFAULTS };
  const candidates = [
    join(codemapDir(rootPath), CONFIG_FILE),
    join(rootPath, "codemap.config.toml"),
    join(rootPath, ".codemap.config.toml"),
  ];

  for (const path of candidates) {
    if (!existsSync(path)) continue;
    parseContextSection(readFileSync(path, "utf8"), cfg);
    break;
  }

  return cfg;
}

function parseContextSection(content: string, cfg: ContextConfig): void {
  let section = "";
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim().toLowerCase();
      continue;
    }
    if (section !== "context") continue;

    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");

    switch (key) {
      case "default_max_files":
        cfg.defaultMaxFiles = Number(value) || cfg.defaultMaxFiles;
        break;
      case "default_max_symbols":
        cfg.defaultMaxSymbols = Number(value) || cfg.defaultMaxSymbols;
        break;
      case "default_token_budget":
        cfg.defaultTokenBudget = Number(value) || cfg.defaultTokenBudget;
        break;
      case "max_payload_bytes":
        cfg.maxPayloadBytes = Number(value) || cfg.maxPayloadBytes;
        break;
    }
  }
}
