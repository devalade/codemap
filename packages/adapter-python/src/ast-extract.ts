import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface AstExtractResult {
  filePath: string;
  symbols: Array<{
    kind: string;
    name: string;
    qualifiedName: string;
    startLine: number;
    startCol: number;
    endLine: number;
    endCol: number;
    startByte: number;
  }>;
  imports: Array<{ module: string; line: number; col: number }>;
  error?: string;
}

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const EXTRACT_SCRIPT = join(packageDir, "scripts", "extract.py");

/** Stdlib AST extractor for imports (and fallback symbols when Pyright is unavailable). */
export function extractWithAst(rootPath: string, relPath: string): AstExtractResult {
  const proc = spawnSync("python3", [EXTRACT_SCRIPT, rootPath, relPath], {
    encoding: "utf8",
    timeout: 10_000,
  });

  if (proc.status !== 0 || !proc.stdout) {
    return {
      filePath: relPath,
      symbols: [],
      imports: [],
      error: proc.stderr || "python3 failed",
    };
  }

  try {
    return JSON.parse(proc.stdout) as AstExtractResult;
  } catch {
    return {
      filePath: relPath,
      symbols: [],
      imports: [],
      error: "invalid JSON from extractor",
    };
  }
}
