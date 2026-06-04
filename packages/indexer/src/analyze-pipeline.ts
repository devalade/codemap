import { analyzeGoFiles } from "@codemap/adapter-go";
import { analyzeRustFiles } from "@codemap/adapter-rust";
import { analyzeTypeScriptProject } from "@codemap/adapter-typescript";
import { analyzePythonFiles } from "@codemap/adapter-python";
import { workspaceId } from "@codemap/core";
import { indexWorkspaceEmbeddings } from "@codemap/embeddings";
import type { CodeMapDatabase } from "@codemap/storage";
import { expandImpactClosure } from "./closure.js";

export interface AnalyzeStats {
  filesAnalyzed: number;
  symbolsWritten: number;
  importsWritten: number;
  callsWritten: number;
  errors: number;
  embeddingsIndexed: number;
}

async function persistFileAnalysis(
  db: CodeMapDatabase,
  wsId: string,
  filePath: string,
  data: {
    symbols: import("@codemap/core").SymbolRecord[];
    imports: import("@codemap/core").ImportRecord[];
    dependencies: import("@codemap/core").FileDependencyRecord[];
    calls?: import("@codemap/core").CallEdgeInput[];
    relations?: import("@codemap/core").SymbolRelationInput[];
  },
): Promise<{ symbols: number; imports: number; calls: number }> {
  const record = await db.files.findByPath(wsId, filePath);
  if (!record) return { symbols: 0, imports: 0, calls: 0 };

  await db.symbols.deleteByFile(record.id);
  await db.imports.deleteByFile(record.id);
  await db.graph.deleteByFile(record.id);

  await db.symbols.upsertBatch(data.symbols, filePath);

  const symbolIds = new Set(data.symbols.map((s) => s.id));

  for (const imp of data.imports) {
    await db.imports.upsertImport(imp);
  }
  for (const dep of data.dependencies) {
    await db.imports.upsertDependency(dep);
  }
  for (const call of data.calls ?? []) {
    if (!symbolIds.has(call.callerSymbolId)) continue;
    try {
      await db.graph.upsertCallEdge({
        ...call,
        fileId: record.id,
        calleeSymbolId: null,
      });
    } catch {
      /* skip edges with stale symbol FK */
    }
  }
  for (const rel of data.relations ?? []) {
    if (!symbolIds.has(rel.fromSymbolId) || !symbolIds.has(rel.toSymbolId)) continue;
    await db.graph.upsertRelation(rel);
  }

  return {
    symbols: data.symbols.length,
    imports: data.imports.length,
    calls: data.calls?.length ?? 0,
  };
}

export async function runLanguageAnalysis(
  db: CodeMapDatabase,
  rootPath: string,
  filePaths: string[],
  changedOnly?: Set<string>,
): Promise<AnalyzeStats> {
  const wsId = workspaceId(rootPath);

  let analyzeSet = changedOnly && changedOnly.size > 0 ? new Set(changedOnly) : new Set(filePaths);

  if (changedOnly && changedOnly.size > 0) {
    analyzeSet = await expandImpactClosure(db, wsId, analyzeSet);
  }

  const pathsToAnalyze = [...analyzeSet];
  let symbolsWritten = 0;
  let importsWritten = 0;
  let callsWritten = 0;
  let errors = 0;

  const tsAnalysis = analyzeTypeScriptProject(rootPath, wsId, filePaths);
  for (const file of tsAnalysis.files) {
    if (!analyzeSet.has(file.filePath)) continue;
    const stats = await persistFileAnalysis(db, wsId, file.filePath, file);
    symbolsWritten += stats.symbols;
    importsWritten += stats.imports;
    callsWritten += stats.calls;
  }
  errors += tsAnalysis.errors.length;

  const pyResults = await analyzePythonFiles(rootPath, wsId, pathsToAnalyze);
  for (const file of pyResults) {
    if (!analyzeSet.has(file.filePath)) continue;
    if (file.error) {
      errors++;
      continue;
    }
    const stats = await persistFileAnalysis(db, wsId, file.filePath, file);
    symbolsWritten += stats.symbols;
    importsWritten += stats.imports;
  }

  const goResults = await analyzeGoFiles(rootPath, wsId, pathsToAnalyze);
  for (const file of goResults) {
    if (!analyzeSet.has(file.filePath)) continue;
    if (file.error) {
      errors++;
      continue;
    }
    const stats = await persistFileAnalysis(db, wsId, file.filePath, file);
    symbolsWritten += stats.symbols;
    importsWritten += stats.imports;
  }

  const rustResults = await analyzeRustFiles(rootPath, wsId, pathsToAnalyze);
  for (const file of rustResults) {
    if (!analyzeSet.has(file.filePath)) continue;
    if (file.error) {
      errors++;
      continue;
    }
    const stats = await persistFileAnalysis(db, wsId, file.filePath, file);
    symbolsWritten += stats.symbols;
    importsWritten += stats.imports;
  }

  const emb = await indexWorkspaceEmbeddings(db, rootPath, wsId, {
    filePaths: changedOnly ? pathsToAnalyze : undefined,
  });

  return {
    filesAnalyzed: pathsToAnalyze.length,
    symbolsWritten,
    importsWritten,
    callsWritten,
    errors,
    embeddingsIndexed: emb.indexed,
  };
}

/** @deprecated use runLanguageAnalysis */
export const runTypeScriptAnalysis = runLanguageAnalysis;
