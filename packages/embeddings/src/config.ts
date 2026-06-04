import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { codemapDir, CONFIG_FILE } from "@codemap/core";

export type EmbeddingProvider = "hash" | "openai" | "ollama";

export interface EmbeddingsConfig {
  enabled: boolean;
  provider: EmbeddingProvider;
  model: string;
  dimensions: number;
  apiKeyEnv?: string;
  baseUrl?: string;
}

const DEFAULTS: EmbeddingsConfig = {
  enabled: false,
  provider: "hash",
  model: "hash-v1",
  dimensions: 256,
};

export function loadEmbeddingsConfig(rootPath: string): EmbeddingsConfig {
  const candidates = [
    join(codemapDir(rootPath), CONFIG_FILE),
    join(rootPath, "codemap.config.toml"),
    join(rootPath, ".codemap.config.toml"),
  ];

  const cfg = { ...DEFAULTS };
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    parseEmbeddingsSection(readFileSync(path, "utf8"), cfg);
    break;
  }

  return cfg;
}

function parseEmbeddingsSection(content: string, cfg: EmbeddingsConfig): void {
  let section = "";
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim().toLowerCase();
      continue;
    }
    if (section !== "embeddings") continue;

    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");

    switch (key) {
      case "enabled":
        cfg.enabled = value === "true" || value === "1";
        break;
      case "provider":
        if (value === "hash" || value === "openai" || value === "ollama") {
          cfg.provider = value;
        }
        break;
      case "model":
        cfg.model = value;
        break;
      case "dimensions":
        cfg.dimensions = Number(value) || cfg.dimensions;
        break;
      case "api_key_env":
        cfg.apiKeyEnv = value;
        break;
      case "base_url":
        cfg.baseUrl = value;
        break;
    }
  }
}
