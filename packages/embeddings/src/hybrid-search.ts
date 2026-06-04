import type { CodeMapDatabase, SymbolSearchHit } from "@codemap/storage";
import { createEmbedder } from "./embedder.js";
import { loadEmbeddingsConfig } from "./config.js";
import { cosineSimilarity } from "./vector.js";

export type SearchMode = "lexical" | "semantic" | "hybrid";

export interface HybridSymbolHit extends SymbolSearchHit {
  match: "fts" | "semantic" | "hybrid";
  ftsScore?: number;
  semanticScore?: number;
}

function normalizeScores(scores: Map<string, number>): Map<string, number> {
  let max = 0;
  for (const v of scores.values()) max = Math.max(max, v);
  if (max <= 0) return scores;
  const out = new Map<string, number>();
  for (const [k, v] of scores) out.set(k, v / max);
  return out;
}

export async function hybridSymbolSearch(
  db: CodeMapDatabase,
  rootPath: string,
  workspaceId: string,
  query: string,
  limit: number,
  mode: SearchMode = "hybrid",
): Promise<{ hits: HybridSymbolHit[]; mode: SearchMode; embeddingsAvailable: boolean }> {
  const embeddingCount = await db.embeddings.count(workspaceId);
  const embeddingsAvailable = embeddingCount > 0;
  const effectiveMode =
    mode === "hybrid" && !embeddingsAvailable
      ? "lexical"
      : mode === "semantic" && !embeddingsAvailable
        ? "lexical"
        : mode;

  if (effectiveMode === "lexical") {
    const fts = await db.symbols.ftsSearch(workspaceId, query, limit);
    return {
      hits: fts.map((h) => ({ ...h, match: "fts" as const, ftsScore: h.score })),
      mode: "lexical",
      embeddingsAvailable,
    };
  }

  const config = loadEmbeddingsConfig(rootPath);
  const embedder = createEmbedder({ ...config, enabled: true });
  const [queryVec] = await embedder.embed([query]);
  const stored = await db.embeddings.listForWorkspace(workspaceId);

  const semScores = new Map<string, number>();
  for (const row of stored) {
    if (row.vector.length !== queryVec!.length) continue;
    const score = cosineSimilarity(queryVec!, row.vector);
    if (score > 0) semScores.set(row.symbolId, score);
  }

  const semRanked = [...semScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit * 3);

  if (effectiveMode === "semantic") {
    const ids = semRanked.map(([id]) => id);
    const symbols = await db.symbols.findByIds(ids);
    const byId = new Map(symbols.map((s) => [s.id, s]));
    const hits: HybridSymbolHit[] = [];
    for (const [id, score] of semRanked) {
      const sym = byId.get(id);
      if (!sym) continue;
      hits.push({
        symbolId: sym.id,
        qualifiedName: sym.qualifiedName,
        name: sym.name,
        kind: sym.kind,
        filePath: sym.filePath,
        score,
        match: "semantic",
        semanticScore: score,
      });
      if (hits.length >= limit) break;
    }
    return { hits, mode: "semantic", embeddingsAvailable };
  }

  const ftsHits = await db.symbols.ftsSearch(workspaceId, query, limit * 2);
  const ftsMap = normalizeScores(new Map(ftsHits.map((h) => [h.symbolId, h.score])));
  const semMap = normalizeScores(semScores);

  const merged = new Map<string, HybridSymbolHit>();
  for (const h of ftsHits) {
    const ftsScore = ftsMap.get(h.symbolId) ?? 0;
    const semanticScore = semMap.get(h.symbolId) ?? 0;
    const combined = ftsScore * 0.55 + semanticScore * 0.45;
    merged.set(h.symbolId, {
      ...h,
      score: combined,
      match: semanticScore > 0 && ftsScore > 0 ? "hybrid" : ftsScore > 0 ? "fts" : "semantic",
      ftsScore: ftsScore || undefined,
      semanticScore: semanticScore || undefined,
    });
  }

  for (const [id, semanticScore] of semRanked) {
    if (merged.has(id)) continue;
    const symbols = await db.symbols.findByIds([id]);
    const sym = symbols[0];
    if (!sym) continue;
    merged.set(id, {
      symbolId: sym.id,
      qualifiedName: sym.qualifiedName,
      name: sym.name,
      kind: sym.kind,
      filePath: sym.filePath,
      score: semanticScore * 0.45,
      match: "semantic",
      semanticScore,
    });
  }

  const hits = [...merged.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  return { hits, mode: "hybrid", embeddingsAvailable };
}
