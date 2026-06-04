import { analyzeTypeScriptProject } from "@codemap/adapter-typescript";
import { workspaceId } from "@codemap/core";
import type { CodeMapDatabase } from "@codemap/storage";

export interface AnalyzeStats {
  filesAnalyzed: number;
  symbolsWritten: number;
  importsWritten: number;
  errors: number;
}

export async function runTypeScriptAnalysis(
  db: CodeMapDatabase,
  rootPath: string,
  filePaths: string[],
  changedOnly?: Set<string>,
): Promise<AnalyzeStats> {
  const wsId = workspaceId(rootPath);
  const toAnalyze =
    changedOnly && changedOnly.size > 0
      ? filePaths.filter((p) => changedOnly.has(p))
      : filePaths;

  const tsPaths = toAnalyze.filter((p) => /\.(tsx?|mts|cts|jsx?|mjs|cjs)$/i.test(p));
  if (tsPaths.length === 0) {
    return { filesAnalyzed: 0, symbolsWritten: 0, importsWritten: 0, errors: 0 };
  }

  const analysis = analyzeTypeScriptProject(rootPath, wsId, filePaths);
  let symbolsWritten = 0;
  let importsWritten = 0;

  for (const file of analysis.files) {
    if (changedOnly && !changedOnly.has(file.filePath)) continue;

    const record = await db.files.findByPath(wsId, file.filePath);
    if (!record) continue;

    await db.symbols.deleteByFile(record.id);
    await db.imports.deleteByFile(record.id);

    await db.symbols.upsertBatch(file.symbols, file.filePath);
    symbolsWritten += file.symbols.length;

    for (const imp of file.imports) {
      await db.imports.upsertImport(imp);
      importsWritten++;
    }
    for (const dep of file.dependencies) {
      await db.imports.upsertDependency(dep);
    }
  }

  return {
    filesAnalyzed: analysis.files.length,
    symbolsWritten,
    importsWritten,
    errors: analysis.errors.length,
  };
}
