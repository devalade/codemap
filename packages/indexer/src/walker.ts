import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { relativePath, fileContentHash } from "@codemap/core";
import type { Ignore as IgnoreType } from "ignore";

export interface WalkedFile {
  path: string;
  absolutePath: string;
  language: string | null;
  contentHash: string;
  sizeBytes: number;
  mtimeNs: number;
}

const EXT_LANG: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".cs": "csharp",
  ".json": "json",
  ".md": "markdown",
};

export function detectLanguage(filePath: string): string | null {
  return EXT_LANG[extname(filePath).toLowerCase()] ?? null;
}

export function walkRepository(
  rootPath: string,
  ig: IgnoreType,
): WalkedFile[] {
  const results: WalkedFile[] = [];

  function walk(dir: string): void {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }

    for (const name of entries) {
      const absolutePath = join(dir, name);
      const rel = relativePath(rootPath, absolutePath);

      if (ig.ignores(rel)) continue;

      let stat;
      try {
        stat = statSync(absolutePath);
      } catch {
        continue;
      }

      if (stat.isDirectory()) {
        walk(absolutePath);
        continue;
      }

      if (!stat.isFile()) continue;

      let content: Buffer;
      try {
        content = readFileSync(absolutePath);
      } catch {
        continue;
      }

      results.push({
        path: rel,
        absolutePath,
        language: detectLanguage(name),
        contentHash: fileContentHash(content),
        sizeBytes: stat.size,
        mtimeNs: Number(stat.mtimeMs) * 1_000_000,
      });
    }
  }

  walk(rootPath);
  return results;
}
