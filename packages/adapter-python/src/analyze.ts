import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  blake3Hex,
  fileId,
  symbolId,
  type FileDependencyRecord,
  type ImportRecord,
  type SymbolKind,
  type SymbolRecord,
} from "@codemap/core";

export interface PythonFileAnalysis {
  filePath: string;
  symbols: SymbolRecord[];
  imports: ImportRecord[];
  dependencies: FileDependencyRecord[];
  error?: string;
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const EXTRACT_SCRIPT = join(scriptDir, "scripts", "extract.py");

export function analyzePythonFiles(
  rootPath: string,
  workspaceId: string,
  filePaths: string[],
): PythonFileAnalysis[] {
  const pyFiles = filePaths.filter((p) => p.endsWith(".py"));
  const results: PythonFileAnalysis[] = [];

  for (const relPath of pyFiles) {
    const proc = spawnSync("python3", [EXTRACT_SCRIPT, rootPath, relPath], {
      encoding: "utf8",
      timeout: 10_000,
    });

    if (proc.status !== 0 || !proc.stdout) {
      results.push({
        filePath: relPath,
        symbols: [],
        imports: [],
        dependencies: [],
        error: proc.stderr || "python3 failed",
      });
      continue;
    }

    let parsed: {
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
    };

    try {
      parsed = JSON.parse(proc.stdout) as typeof parsed;
    } catch {
      results.push({
        filePath: relPath,
        symbols: [],
        imports: [],
        dependencies: [],
        error: "invalid JSON from extractor",
      });
      continue;
    }

    if (parsed.error) {
      results.push({
        filePath: relPath,
        symbols: [],
        imports: [],
        dependencies: [],
        error: parsed.error,
      });
      continue;
    }

    const fid = fileId(workspaceId, relPath);
    const symbols: SymbolRecord[] = parsed.symbols.map((s) => ({
      id: symbolId(workspaceId, relPath, s.kind as SymbolKind, s.qualifiedName, s.startByte),
      workspaceId,
      fileId: fid,
      kind: s.kind as SymbolKind,
      name: s.name,
      qualifiedName: s.qualifiedName,
      span: {
        startLine: s.startLine,
        startCol: s.startCol,
        endLine: s.endLine,
        endCol: s.endCol,
        startByte: s.startByte,
      },
      signature: null,
      visibility: null,
      contentHash: null,
    }));

    const imports: ImportRecord[] = parsed.imports.map((imp) => ({
      id: blake3Hex(`${fid}:import:${imp.module}:${imp.line}`),
      fileId: fid,
      moduleSpecifier: imp.module,
      resolvedFileId: null,
      startLine: imp.line,
      startCol: imp.col,
      isTypeOnly: false,
    }));

    const dependencies: FileDependencyRecord[] = imports.map((imp) => ({
      id: blake3Hex(`${fid}:dep:${imp.moduleSpecifier}`),
      workspaceId,
      fromFileId: fid,
      toFileId: null,
      toModule: imp.moduleSpecifier,
      kind: "import",
    }));

    results.push({ filePath: relPath, symbols, imports, dependencies });
  }

  return results;
}
