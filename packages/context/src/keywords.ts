import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { codemapDir } from "@codemap/core";

/** phrase (lowercase) -> extra search tokens */
export type KeywordMap = Map<string, string[]>;

export function loadKeywordMap(rootPath: string): KeywordMap {
  const map: KeywordMap = new Map();
  const candidates = [
    join(codemapDir(rootPath), "keywords.toml"),
    join(rootPath, "codemap.keywords.toml"),
    join(rootPath, ".codemap.keywords.toml"),
  ];

  for (const path of candidates) {
    if (!existsSync(path)) continue;
    parseKeywords(readFileSync(path, "utf8"), map);
    break;
  }

  return map;
}

function parseKeywords(content: string, map: KeywordMap): void {
  let section = "";
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim().toLowerCase();
      continue;
    }
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim().replace(/^["']|["']$/g, "").toLowerCase();
    const value = line
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    const tokens = value.split(/[,\s]+/).filter((t) => t.length > 1);
    if (section === "keywords" || section === "aliases" || section === "") {
      if (key && tokens.length > 0) map.set(key, tokens);
    }
  }
}

export function expandTaskTokens(task: string, keywords: KeywordMap): string[] {
  const lower = task.toLowerCase();
  const tokens = lower
    .split(/[^a-z0-9_./-]+/)
    .filter((t) => t.length > 2);

  const expanded = new Set(tokens);

  for (const [phrase, extras] of keywords) {
    if (lower.includes(phrase)) {
      for (const e of extras) expanded.add(e.toLowerCase());
    }
  }

  return [...expanded];
}
