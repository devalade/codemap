import { relative, resolve, extname } from "node:path";
import ts from "typescript";
import {
  blake3Hex,
  fileId,
  symbolId,
  type CallEdgeInput,
  type FileDependencyRecord,
  type ImportRecord,
  type SymbolKind,
  type SymbolRecord,
  type SymbolRelationInput,
} from "@codemap/core";

export interface FileAnalysis {
  filePath: string;
  symbols: SymbolRecord[];
  imports: ImportRecord[];
  dependencies: FileDependencyRecord[];
  calls: CallEdgeInput[];
  relations: SymbolRelationInput[];
}

export interface ProjectAnalysis {
  files: FileAnalysis[];
  errors: { filePath: string; message: string }[];
}

const TS_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

export function analyzeTypeScriptProject(
  rootPath: string,
  workspaceId: string,
  filePaths: string[],
): ProjectAnalysis {
  const root = resolve(rootPath);
  const tsFiles = filePaths.filter((p) => TS_EXTENSIONS.has(extname(p)));
  if (tsFiles.length === 0) {
    return { files: [], errors: [] };
  }

  const configPath = ts.findConfigFile(root, ts.sys.fileExists, "tsconfig.json");
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true,
    checkJs: false,
    skipLibCheck: true,
    noEmit: true,
  };

  const rootNames = tsFiles.map((p) => resolve(root, p));

  if (configPath) {
    const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
    if (!configFile.error) {
      const parsed = ts.parseJsonConfigFileContent(
        configFile.config,
        ts.sys,
        resolve(configPath, ".."),
      );
      Object.assign(options, parsed.options);
    }
  }

  const host = ts.createCompilerHost(options);
  const program = ts.createProgram(rootNames, options, host);
  const checker = program.getTypeChecker();
  const pathToFileId = new Map<string, string>();
  for (const p of tsFiles) {
    pathToFileId.set(p, fileId(workspaceId, p));
  }

  const files: FileAnalysis[] = [];
  const errors: { filePath: string; message: string }[] = [];

  for (const relPath of tsFiles) {
    const absPath = resolve(root, relPath);
    const source = program.getSourceFile(absPath);
    if (!source) {
      errors.push({ filePath: relPath, message: "Source file not in program" });
      continue;
    }

    const fid = pathToFileId.get(relPath)!;
    const symbols: SymbolRecord[] = [];
    const imports: ImportRecord[] = [];
    const dependencies: FileDependencyRecord[] = [];
    const calls: CallEdgeInput[] = [];
    const relations: SymbolRelationInput[] = [];
    const symbolByStart = new Map<number, string>();

    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        collectImport(node, source, fid, workspaceId, root, program, pathToFileId, imports, dependencies);
      }

      const decl = getNamedDeclaration(node);
      if (decl) {
        const symbol = checker.getSymbolAtLocation(decl.name ?? decl);
        if (symbol && !(symbol.flags & ts.SymbolFlags.Transient)) {
          const kind = syntaxKindToSymbolKind(node.kind);
          const name = symbol.getName();
          const { line: startLine, character: startCol } = source.getLineAndCharacterOfPosition(
            decl.getStart(source),
          );
          const { line: endLine, character: endCol } = source.getLineAndCharacterOfPosition(
            decl.getEnd(),
          );
          const startByte = decl.getStart(source);
          const qualifiedName = getQualifiedName(checker, symbol);

          const sid = symbolId(workspaceId, relPath, kind, qualifiedName, startByte);
          symbolByStart.set(startByte, sid);
          symbols.push({
            id: sid,
            workspaceId,
            fileId: fid,
            kind,
            name,
            qualifiedName,
            span: { startLine: startLine + 1, startCol, endLine: endLine + 1, endCol, startByte },
            signature: getSignatureText(checker, symbol),
            visibility: getVisibility(node),
            contentHash: null,
          });

          if (ts.isClassDeclaration(node) && node.heritageClauses) {
            collectHeritage(node, sid, checker, workspaceId, root, relations);
          }
        }
      }

      if (ts.isCallExpression(node)) {
        collectCall(node, source, fid, workspaceId, root, checker, symbolByStart, calls);
      }

      ts.forEachChild(node, visit);
    };

    visit(source);
    files.push({ filePath: relPath, symbols, imports, dependencies, calls, relations });
  }

  return { files, errors };
}

function getQualifiedName(checker: ts.TypeChecker, symbol: ts.Symbol): string {
  const text = checker.symbolToString(symbol);
  return text.replace(/^\(|\)$/g, "").trim() || symbol.getName();
}

function getNamedDeclaration(node: ts.Node): ts.NamedDeclaration | null {
  if (ts.isFunctionDeclaration(node) && node.name) return node;
  if (ts.isClassDeclaration(node) && node.name) return node;
  if (ts.isInterfaceDeclaration(node)) return node;
  if (ts.isTypeAliasDeclaration(node)) return node;
  if (ts.isEnumDeclaration(node)) return node;
  if (ts.isMethodDeclaration(node) && node.name) return node;
  if (ts.isPropertyDeclaration(node) && node.name) return node;
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) return node;
  if (ts.isModuleDeclaration(node) && node.name) return node;
  return null;
}

function syntaxKindToSymbolKind(kind: ts.SyntaxKind): SymbolKind {
  switch (kind) {
    case ts.SyntaxKind.ClassDeclaration:
      return "class";
    case ts.SyntaxKind.InterfaceDeclaration:
      return "interface";
    case ts.SyntaxKind.TypeAliasDeclaration:
      return "type";
    case ts.SyntaxKind.EnumDeclaration:
      return "enum";
    case ts.SyntaxKind.FunctionDeclaration:
      return "function";
    case ts.SyntaxKind.MethodDeclaration:
      return "method";
    case ts.SyntaxKind.PropertyDeclaration:
      return "property";
    case ts.SyntaxKind.VariableDeclaration:
      return "variable";
    case ts.SyntaxKind.ModuleDeclaration:
      return "module";
    default:
      return "unknown";
  }
}

function getVisibility(node: ts.Node): string | null {
  if (!ts.canHaveModifiers(node)) return null;
  const mods = ts.getModifiers(node);
  if (mods?.some((m) => m.kind === ts.SyntaxKind.PrivateKeyword)) return "private";
  if (mods?.some((m) => m.kind === ts.SyntaxKind.ProtectedKeyword)) return "protected";
  if (mods?.some((m) => m.kind === ts.SyntaxKind.PublicKeyword)) return "public";
  return null;
}

function getSignatureText(checker: ts.TypeChecker, symbol: ts.Symbol): string | null {
  try {
    const sigs = checker.getSignaturesOfType(
      checker.getTypeOfSymbolAtLocation(symbol, symbol.valueDeclaration!),
      ts.SignatureKind.Call,
    );
    if (sigs.length > 0) {
      return checker.signatureToString(sigs[0]!);
    }
    const t = checker.getTypeOfSymbolAtLocation(symbol, symbol.valueDeclaration!);
    return checker.typeToString(t);
  } catch {
    return null;
  }
}

function collectHeritage(
  node: ts.ClassDeclaration,
  classSymbolId: string,
  checker: ts.TypeChecker,
  workspaceId: string,
  root: string,
  relations: SymbolRelationInput[],
): void {
  for (const clause of node.heritageClauses ?? []) {
    const kind = clause.token === ts.SyntaxKind.ImplementsKeyword ? "implements" : "extends";
    for (const type of clause.types) {
      const typeSymbol = checker.getSymbolAtLocation(type.expression);
      if (!typeSymbol?.valueDeclaration) continue;
      const d = typeSymbol.valueDeclaration;
      const relPath = relative(root, d.getSourceFile().fileName).split("\\").join("/");
      const qn = checker.symbolToString(typeSymbol);
      const toSymbolId = symbolId(workspaceId, relPath, "interface", qn, d.getStart());
      relations.push({
        id: blake3Hex(`${classSymbolId}:${kind}:${toSymbolId}`),
        workspaceId,
        fromSymbolId: classSymbolId,
        toSymbolId,
        kind: kind as "implements" | "extends",
      });
    }
  }
}

function collectCall(
  node: ts.CallExpression,
  source: ts.SourceFile,
  fileIdVal: string,
  workspaceId: string,
  root: string,
  checker: ts.TypeChecker,
  symbolByStart: Map<number, string>,
  calls: CallEdgeInput[],
): void {
  const callerId = findEnclosingSymbolId(node, symbolByStart);
  if (!callerId) return;

  const expr = node.expression;
  let calleeName = "unknown";
  let calleeSymbolId: string | null = null;

  if (ts.isIdentifier(expr)) {
    calleeName = expr.text;
    const sym = checker.getSymbolAtLocation(expr);
    if (sym?.valueDeclaration) {
      const d = sym.valueDeclaration;
      const relPath = relative(root, d.getSourceFile().fileName).split("\\").join("/");
      calleeSymbolId = symbolId(workspaceId, relPath, "function", checker.symbolToString(sym), d.getStart());
    }
  } else if (ts.isPropertyAccessExpression(expr)) {
    calleeName = expr.name.text;
    const sym = checker.getSymbolAtLocation(expr.name);
    if (sym?.valueDeclaration) {
      const d = sym.valueDeclaration;
      const relPath = relative(root, d.getSourceFile().fileName).split("\\").join("/");
      calleeSymbolId = symbolId(workspaceId, relPath, "method", checker.symbolToString(sym), d.getStart());
    }
  }

  const pos = source.getLineAndCharacterOfPosition(node.getStart(source));
  calls.push({
    id: blake3Hex(`${callerId}:call:${pos.line}:${pos.character}`),
    workspaceId,
    callerSymbolId: callerId,
    calleeSymbolId,
    calleeName,
    fileId: fileIdVal,
    startLine: pos.line + 1,
    startCol: pos.character,
  });
}

function findEnclosingSymbolId(node: ts.Node, symbolByStart: Map<number, string>): string | null {
  let best: { start: number; id: string } | null = null;
  let current: ts.Node | undefined = node;
  while (current) {
    const start = current.getStart();
    const id = symbolByStart.get(start);
    if (id && (!best || start > best.start)) {
      best = { start, id };
    }
    current = current.parent;
  }
  if (best) return best.id;
  let nearest: { start: number; id: string } | null = null;
  const pos = node.getStart();
  for (const [start, id] of symbolByStart) {
    if (start <= pos && (!nearest || start > nearest.start)) {
      nearest = { start, id };
    }
  }
  return nearest?.id ?? null;
}

function collectImport(
  node: ts.ImportDeclaration | ts.ExportDeclaration,
  source: ts.SourceFile,
  fileIdVal: string,
  workspaceId: string,
  root: string,
  program: ts.Program,
  pathToFileId: Map<string, string>,
  imports: ImportRecord[],
  dependencies: FileDependencyRecord[],
): void {
  if (!node.moduleSpecifier || !ts.isStringLiteralLike(node.moduleSpecifier)) return;
  const specifier = node.moduleSpecifier.text;
  const pos = source.getLineAndCharacterOfPosition(node.getStart(source));
  const isTypeOnly = ts.isImportDeclaration(node) && !!node.importClause?.isTypeOnly;

  let resolvedFileId: string | null = null;
  const resolved = ts.resolveModuleName(
    specifier,
    source.fileName,
    program.getCompilerOptions(),
    ts.sys,
  );
  if (resolved.resolvedModule) {
    const rel = relative(root, resolved.resolvedModule.resolvedFileName).split("\\").join("/");
    resolvedFileId = pathToFileId.get(rel) ?? null;
  }

  imports.push({
    id: blake3Hex(`${fileIdVal}:import:${specifier}:${pos.line}`),
    fileId: fileIdVal,
    moduleSpecifier: specifier,
    resolvedFileId,
    startLine: pos.line + 1,
    startCol: pos.character,
    isTypeOnly,
  });

  dependencies.push({
    id: blake3Hex(`${fileIdVal}:dep:${specifier}`),
    workspaceId,
    fromFileId: fileIdVal,
    toFileId: resolvedFileId,
    toModule: specifier,
    kind: "import",
  });
}
