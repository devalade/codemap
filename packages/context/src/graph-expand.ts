import type { CodeMapDatabase, SymbolSearchHit } from "@codemap/storage";

export interface GraphExpandedHit {
  symbolId: string;
  qualifiedName: string;
  name: string;
  kind: string;
  filePath: string;
  score: number;
  reason: string;
}

export interface CallGraphExpandOptions {
  /** BFS depth for callers and callees (default 2). */
  callDepth?: number;
  /** How many FTS hits to treat as seeds (default 8). */
  maxSeeds?: number;
  scoreCallee?: number;
  scoreCaller?: number;
}

/** Expand FTS seeds via stored call_edges (same engine as get_call_hierarchy). */
export async function expandSeedsFromCallGraph(
  db: CodeMapDatabase,
  seedHits: SymbolSearchHit[],
  opts: CallGraphExpandOptions = {},
): Promise<GraphExpandedHit[]> {
  const depth = opts.callDepth ?? 2;
  const maxSeeds = opts.maxSeeds ?? 8;
  const scoreCallee = opts.scoreCallee ?? 1.8;
  const scoreCaller = opts.scoreCaller ?? 1.5;

  const seeds = seedHits.slice(0, maxSeeds);
  const expanded = new Map<string, GraphExpandedHit>();

  for (const seed of seeds) {
    const [calleeIds, callerIds] = await Promise.all([
      db.graph.callees(seed.symbolId, depth),
      db.graph.callers(seed.symbolId, depth),
    ]);
    const symbols = await db.symbols.findByIds([...calleeIds, ...callerIds]);
    const byId = new Map(symbols.map((s) => [s.id, s]));

    for (const id of calleeIds) {
      const sym = byId.get(id);
      if (!sym) continue;
      const hit: GraphExpandedHit = {
        symbolId: id,
        qualifiedName: sym.qualifiedName,
        name: sym.name,
        kind: sym.kind,
        filePath: sym.filePath,
        score: scoreCallee,
        reason: `call graph: callee of ${seed.qualifiedName}`,
      };
      const prev = expanded.get(id);
      if (!prev || hit.score > prev.score) expanded.set(id, hit);
    }

    for (const id of callerIds) {
      const sym = byId.get(id);
      if (!sym) continue;
      const hit: GraphExpandedHit = {
        symbolId: id,
        qualifiedName: sym.qualifiedName,
        name: sym.name,
        kind: sym.kind,
        filePath: sym.filePath,
        score: scoreCaller,
        reason: `call graph: caller of ${seed.qualifiedName}`,
      };
      const prev = expanded.get(id);
      if (!prev || hit.score > prev.score) expanded.set(id, hit);
    }
  }

  return [...expanded.values()];
}
