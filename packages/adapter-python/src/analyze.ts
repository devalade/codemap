import {
  blake3Hex,
  fileId,
  symbolId,
  type FileDependencyRecord,
  type ImportRecord,
  type SymbolKind,
  type SymbolRecord,
} from "@codemap/core";
import { extractWithAst } from "./ast-extract.js";
import { analyzeWithPyright, isPyrightAvailable, type PyrightSymbol } from "./pyright-lsp.js";

export interface PythonFileAnalysis {
  filePath: string;
  symbols: SymbolRecord[];
  imports: ImportRecord[];
  dependencies: FileDependencyRecord[];
  error?: string;
  analyzer?: "pyright" | "ast";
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
    startByte: number;
    signature?: string | null;
  }>,
): SymbolRecord[] {
  const fid = fileId(workspaceId, relPath);
  return raw.map((s) => ({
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
    signature: s.signature ?? null,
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

export { isPyrightAvailable } from "./pyright-lsp.js";

export async function analyzePythonFiles(
  rootPath: string,
  workspaceId: string,
  filePaths: string[],
): Promise<PythonFileAnalysis[]> {
  const pyFiles = filePaths.filter((p) => p.endsWith(".py"));
  const usePyright = isPyrightAvailable();

  const pyrightSymbols = usePyright
    ? await analyzeWithPyright(rootPath, pyFiles)
    : new Map<string, PyrightSymbol[]>();

  const results: PythonFileAnalysis[] = [];

  for (const relPath of pyFiles) {
    const ast = extractWithAst(rootPath, relPath);
    if (ast.error && !usePyright) {
      results.push({
        filePath: relPath,
        symbols: [],
        imports: [],
        dependencies: [],
        error: ast.error,
        analyzer: "ast",
      });
      continue;
    }

    const pyright = pyrightSymbols.get(relPath);
    const symbolSource =
      usePyright && pyright && pyright.length > 0 ? pyright : ast.symbols;

    const symbols = toSymbolRecords(workspaceId, relPath, symbolSource);
    const { imports, dependencies } = buildImports(
      workspaceId,
      relPath,
      ast.error ? [] : ast.imports,
    );

    results.push({
      filePath: relPath,
      symbols,
      imports,
      dependencies,
      error: ast.error && (!pyright || pyright.length === 0) ? ast.error : undefined,
      analyzer: usePyright && pyright && pyright.length > 0 ? "pyright" : "ast",
    });
  }

  return results;
}
