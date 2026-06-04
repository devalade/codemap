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
import type { RustFileAnalysis } from "./analyze.js";

export function parseRustFileRegex(
  rootPath: string,
  relPath: string,
  workspaceId: string,
): RustFileAnalysis {
  const content = readFileSync(resolve(rootPath, relPath), "utf8");
  return parseRustContent(relPath, content, workspaceId);
}

export function parseRustContent(
  relPath: string,
  content: string,
  workspaceId: string,
): RustFileAnalysis {
  const fid = fileId(workspaceId, relPath);
  const symbols: SymbolRecord[] = [];
  const imports: ImportRecord[] = [];
  const dependencies: FileDependencyRecord[] = [];

  let lineNo = 0;
  for (const line of content.split("\n")) {
    lineNo++;
    const trimmed = line.trim();

    const useMatch = /^use\s+([\w:]+)(::\{[^}]+\}|::\w+)?;/.exec(trimmed);
    if (useMatch) {
      addImport(useMatch[1]!, lineNo);
      continue;
    }

    const modMatch = /^(?:pub\s+)?mod\s+(\w+);/.exec(trimmed);
    if (modMatch) {
      addSymbol("module", modMatch[1]!, lineNo, trimmed);
      continue;
    }

    const fnMatch = /^(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/.exec(trimmed);
    if (fnMatch) {
      addSymbol("function", fnMatch[1]!, lineNo, trimmed);
      continue;
    }

    const structMatch = /^(?:pub\s+)?struct\s+(\w+)/.exec(trimmed);
    if (structMatch) {
      addSymbol("type", structMatch[1]!, lineNo, trimmed);
      continue;
    }

    const enumMatch = /^(?:pub\s+)?enum\s+(\w+)/.exec(trimmed);
    if (enumMatch) {
      addSymbol("enum", enumMatch[1]!, lineNo, trimmed);
      continue;
    }

    const traitMatch = /^(?:pub\s+)?trait\s+(\w+)/.exec(trimmed);
    if (traitMatch) {
      addSymbol("interface", traitMatch[1]!, lineNo, trimmed);
      continue;
    }

    const implMatch = /^impl(?:<[^>]+>)?\s+(\w+)/.exec(trimmed);
    if (implMatch) {
      addSymbol("type", implMatch[1]!, lineNo, trimmed);
    }
  }

  function addImport(spec: string, line: number): void {
    imports.push({
      id: blake3Hex(`${fid}:import:${spec}:${line}`),
      fileId: fid,
      moduleSpecifier: spec,
      resolvedFileId: null,
      startLine: line,
      startCol: 0,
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

  function addSymbol(kind: SymbolKind, name: string, line: number, signature: string): void {
    const qn = name;
    symbols.push({
      id: symbolId(workspaceId, relPath, kind, qn, line * 1000),
      workspaceId,
      fileId: fid,
      kind,
      name,
      qualifiedName: qn,
      span: { startLine: line, startCol: 0, endLine: line, endCol: name.length },
      signature: signature.slice(0, 200),
      visibility: null,
      contentHash: null,
    });
  }

  return { filePath: relPath, symbols, imports, dependencies, analyzer: "regex" };
}
