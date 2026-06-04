import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  blake3Hex,
  fileId,
  symbolId,
  type FileDependencyRecord,
  type ImportRecord,
  type SymbolKind,
  type SymbolRecord,
} from "@codemap/core";

export interface GoFileAnalysis {
  filePath: string;
  symbols: SymbolRecord[];
  imports: ImportRecord[];
  dependencies: FileDependencyRecord[];
  error?: string;
}

export function analyzeGoFiles(
  rootPath: string,
  workspaceId: string,
  filePaths: string[],
): GoFileAnalysis[] {
  const goFiles = filePaths.filter((p) => p.endsWith(".go") && !p.endsWith("_test.go"));
  const results: GoFileAnalysis[] = [];

  for (const relPath of goFiles) {
    try {
      const content = readFileSync(resolve(rootPath, relPath), "utf8");
      results.push(parseGoFile(relPath, content, workspaceId));
    } catch (e) {
      results.push({
        filePath: relPath,
        symbols: [],
        imports: [],
        dependencies: [],
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return results;
}

function parseGoFile(relPath: string, content: string, workspaceId: string): GoFileAnalysis {
  const fid = fileId(workspaceId, relPath);
  const lines = content.split("\n");
  const symbols: SymbolRecord[] = [];
  const imports: ImportRecord[] = [];
  const dependencies: FileDependencyRecord[] = [];

  let packageName = "main";
  const pkgMatch = /^package\s+(\w+)/m.exec(content);
  if (pkgMatch) packageName = pkgMatch[1]!;

  let lineNo = 0;
  for (const line of lines) {
    lineNo++;
    const trimmed = line.trim();

    const importBlock = /^import\s*\(/.test(trimmed);
    if (importBlock) continue;

    const singleImport = /^import\s+"([^"]+)"/.exec(trimmed);
    if (singleImport) {
      addImport(singleImport[1]!, lineNo, 0);
      continue;
    }

    const quotedImport = /^\s*"([^"]+)"/.exec(trimmed);
    if (quotedImport && lineNo > 1 && lines[lineNo - 2]?.trim().includes("import")) {
      addImport(quotedImport[1]!, lineNo, 0);
    }

    const funcMatch = /^func\s+(?:\([^)]*\)\s+)?(\w+)\s*\(/.exec(trimmed);
    if (funcMatch) {
      addSymbol("function", funcMatch[1]!, lineNo, 0, trimmed);
      continue;
    }

    const methodMatch = /^func\s+\([^)]+\)\s+(\w+)\s*\(/.exec(trimmed);
    if (methodMatch) {
      addSymbol("method", methodMatch[1]!, lineNo, 0, trimmed);
      continue;
    }

    const typeMatch = /^type\s+(\w+)\s+(struct|interface|func)/.exec(trimmed);
    if (typeMatch) {
      const kind: SymbolKind = typeMatch[2] === "interface" ? "interface" : "type";
      addSymbol(kind, typeMatch[1]!, lineNo, 0, trimmed);
      continue;
    }

    const constMatch = /^const\s+(\w+)/.exec(trimmed);
    if (constMatch) {
      addSymbol("constant", constMatch[1]!, lineNo, 0, trimmed);
    }
  }

  function addImport(spec: string, line: number, col: number): void {
    imports.push({
      id: blake3Hex(`${fid}:import:${spec}:${line}`),
      fileId: fid,
      moduleSpecifier: spec,
      resolvedFileId: null,
      startLine: line,
      startCol: col,
      isTypeOnly: false,
    });
    dependencies.push({
      id: blake3Hex(`${fid}:dep:${spec}`),
      workspaceId,
      fromFileId: fid,
      toFileId: null,
      toModule: spec,
      kind: "import",
    });
  }

  function addSymbol(
    kind: SymbolKind,
    name: string,
    line: number,
    col: number,
    signature: string,
  ): void {
    const qn = `${packageName}.${name}`;
    const startByte = line * 1000;
    symbols.push({
      id: symbolId(workspaceId, relPath, kind, qn, startByte),
      workspaceId,
      fileId: fid,
      kind,
      name,
      qualifiedName: qn,
      span: { startLine: line, startCol: col, endLine: line, endCol: col + name.length },
      signature: signature.slice(0, 200),
      visibility: null,
      contentHash: null,
    });
  }

  return { filePath: relPath, symbols, imports, dependencies };
}
