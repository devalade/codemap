import {
  blake3Hex,
  fileId,
  symbolId,
  type FileDependencyRecord,
  type ImportRecord,
  type SymbolKind,
  type SymbolRecord,
} from "@codemap/core";
import { parseRustFileRegex } from "./regex-parse.js";
import {
  analyzeWithRustAnalyzer,
  isRustAnalyzerAvailable,
  type RustAnalyzerSymbol,
} from "./rust-analyzer-lsp.js";

export interface RustFileAnalysis {
  filePath: string;
  symbols: SymbolRecord[];
  imports: ImportRecord[];
  dependencies: FileDependencyRecord[];
  error?: string;
  analyzer?: "rust-analyzer" | "regex";
}

function toSymbolRecords(
  workspaceId: string,
  relPath: string,
  raw: RustAnalyzerSymbol[],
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

export { isRustAnalyzerAvailable } from "./rust-analyzer-lsp.js";

export async function analyzeRustFiles(
  rootPath: string,
  workspaceId: string,
  filePaths: string[],
): Promise<RustFileAnalysis[]> {
  const rsFiles = filePaths.filter((p) => p.endsWith(".rs"));
  if (rsFiles.length === 0) return [];

  const useRa = isRustAnalyzerAvailable();
  const raSymbols = useRa ? await analyzeWithRustAnalyzer(rootPath, rsFiles) : new Map();

  const results: RustFileAnalysis[] = [];

  for (const relPath of rsFiles) {
    const regex = parseRustFileRegex(rootPath, relPath, workspaceId);
    const ra = raSymbols.get(relPath);

    if (useRa && ra && ra.length > 0) {
      const symbols = toSymbolRecords(workspaceId, relPath, ra);
      results.push({
        filePath: relPath,
        symbols,
        imports: regex.imports,
        dependencies: regex.dependencies,
        analyzer: "rust-analyzer",
      });
      continue;
    }

    results.push(regex);
  }

  return results;
}
