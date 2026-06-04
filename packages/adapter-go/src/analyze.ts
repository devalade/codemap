import {
  blake3Hex,
  fileId,
  symbolId,
  type FileDependencyRecord,
  type ImportRecord,
  type SymbolKind,
  type SymbolRecord,
} from "@codemap/core";
import { analyzeWithGoPackages, isGoAvailable } from "./go-packages.js";
import { parseGoFileRegex } from "./regex-parse.js";

export interface GoFileAnalysis {
  filePath: string;
  symbols: SymbolRecord[];
  imports: ImportRecord[];
  dependencies: FileDependencyRecord[];
  error?: string;
  analyzer?: "go/packages" | "regex";
}

function toSymbolRecords(
  workspaceId: string,
  relPath: string,
  raw: Array<{
    kind: string;
    name: string;
    qualifiedName: string;
    startLine: number;
    startCol: number;
    endLine: number;
    endCol: number;
    signature?: string;
  }>,
): SymbolRecord[] {
  const fid = fileId(workspaceId, relPath);
  return raw.map((s) => ({
    id: symbolId(workspaceId, relPath, s.kind as SymbolKind, s.qualifiedName, s.startLine * 1000),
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
    },
    signature: s.signature?.slice(0, 200) ?? null,
    visibility: null,
    contentHash: null,
  }));
}

function buildImports(
  workspaceId: string,
  relPath: string,
  imports: Array<{ module: string; line: number; col: number }>,
): { imports: ImportRecord[]; dependencies: FileDependencyRecord[] } {
  const fid = fileId(workspaceId, relPath);
  const importRecords: ImportRecord[] = imports.map((imp) => ({
    id: blake3Hex(`${fid}:import:${imp.module}:${imp.line}`),
    fileId: fid,
    moduleSpecifier: imp.module,
    resolvedFileId: null,
    startLine: imp.line,
    startCol: imp.col,
    isTypeOnly: false,
  }));

  const dependencies: FileDependencyRecord[] = importRecords.map((imp) => ({
    id: blake3Hex(`${fid}:dep:${imp.moduleSpecifier}`),
    workspaceId,
    fromFileId: fid,
    toFileId: null,
    toModule: imp.moduleSpecifier,
    kind: "import",
  }));

  return { imports: importRecords, dependencies };
}

export { isGoAvailable } from "./go-packages.js";

export async function analyzeGoFiles(
  rootPath: string,
  workspaceId: string,
  filePaths: string[],
): Promise<GoFileAnalysis[]> {
  const goFiles = filePaths.filter((p) => p.endsWith(".go") && !p.endsWith("_test.go"));

  if (goFiles.length === 0) return [];

  const useGoPackages = isGoAvailable();
  const byPath = new Map<string, GoFileAnalysis>();

  if (useGoPackages) {
    const batch = analyzeWithGoPackages(rootPath, goFiles);
    for (const file of batch.files) {
      if (file.error) {
        byPath.set(file.filePath, {
          filePath: file.filePath,
          symbols: [],
          imports: [],
          dependencies: [],
          error: file.error,
          analyzer: "go/packages",
        });
        continue;
      }
      const symbols = toSymbolRecords(workspaceId, file.filePath, file.symbols);
      const { imports, dependencies } = buildImports(workspaceId, file.filePath, file.imports);
      byPath.set(file.filePath, {
        filePath: file.filePath,
        symbols,
        imports,
        dependencies,
        analyzer: "go/packages",
      });
    }
  }

  const results: GoFileAnalysis[] = [];
  for (const relPath of goFiles) {
    const existing = byPath.get(relPath);
    if (existing && !existing.error && existing.symbols.length > 0) {
      results.push(existing);
      continue;
    }
    if (existing?.error && useGoPackages) {
      try {
        results.push(parseGoFileRegex(rootPath, relPath, workspaceId));
      } catch (e) {
        results.push({
          ...existing,
          error: existing.error + "; " + (e instanceof Error ? e.message : String(e)),
        });
      }
      continue;
    }

    try {
      results.push(parseGoFileRegex(rootPath, relPath, workspaceId));
    } catch (e) {
      results.push({
        filePath: relPath,
        symbols: [],
        imports: [],
        dependencies: [],
        error: e instanceof Error ? e.message : String(e),
        analyzer: "regex",
      });
    }
  }

  return results;
}
