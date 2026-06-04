import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface GoPackagesSymbol {
  kind: string;
  name: string;
  qualifiedName: string;
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  signature?: string;
}

export interface GoPackagesFileResult {
  filePath: string;
  package: string;
  symbols: GoPackagesSymbol[];
  imports: Array<{ module: string; line: number; col: number }>;
  error?: string;
}

const extractDir = join(dirname(fileURLToPath(import.meta.url)), "..", "extract");

export function isGoAvailable(): boolean {
  const r = spawnSync("go", ["version"], { encoding: "utf8", timeout: 5_000 });
  return r.status === 0;
}

export function resolveExtractDir(): string {
  return extractDir;
}

export function analyzeWithGoPackages(
  rootPath: string,
  filePaths: string[],
): { files: GoPackagesFileResult[]; error?: string } {
  const input = JSON.stringify({ root: rootPath, files: filePaths });

  const proc = spawnSync("go", ["run", ".", rootPath], {
    cwd: extractDir,
    input,
    encoding: "utf8",
    timeout: 120_000,
  });

  if (proc.status !== 0 || !proc.stdout) {
    return {
      files: [],
      error: proc.stderr?.trim() || proc.stdout?.trim() || "go run failed",
    };
  }

  try {
    const parsed = JSON.parse(proc.stdout) as {
      files?: GoPackagesFileResult[];
      error?: string;
    };
    if (parsed.error) {
      return { files: parsed.files ?? [], error: parsed.error };
    }
    return { files: parsed.files ?? [] };
  } catch {
    return { files: [], error: "invalid JSON from go extractor" };
  }
}
