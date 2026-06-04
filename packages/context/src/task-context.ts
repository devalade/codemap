import { readFileSync } from "node:fs";
import { resolveWorkspaceFile } from "@codemap/core";
import type { CodeMapDatabase } from "@codemap/storage";
import { symbolAnchorHash, toAgentSummaryView } from "./agent-summaries.js";
import { applyTokenBudget } from "./budget.js";
import { loadContextConfig } from "./config.js";
import { expandSeedsFromCallGraph } from "./graph-expand.js";
import { expandTaskTokens, loadKeywordMap } from "./keywords.js";

export interface TaskContextOptions {
  maxFiles?: number;
  maxSymbols?: number;
  includeSnippets?: boolean;
  maxSnippetLines?: number;
  /** Include agent-written summaries stored via MCP (never auto-generated). */
  includeSummaries?: boolean;
  /** Soft cap on estimated response tokens (defaults from config). */
  tokenBudget?: number;
  /** Max JSON payload bytes (defaults from config, 512 KB). */
  maxPayloadBytes?: number;
}

export interface TaskContextResult {
  task: string;
  workspace: { root: string; status: string; graphVersion: number };
  files: { path: string; score: number; reason: string; snippet?: string }[];
  symbols: {
    qualifiedName: string;
    kind: string;
    file: string;
    score: number;
    reason: string;
    summary?: { text: string; stale: boolean; updatedAt: string };
  }[];
  patterns: { title: string; description: string; file: string }[];
  graph: { nodes: string[]; edges: { from: string; to: string }[]; truncated: boolean };
  warnings: { code: string; message: string; files?: string[] }[];
  meta: {
    symbolCount: number;
    estimatedTokens: number;
    truncated?: boolean;
    truncationReason?: string;
  };
}

export async function getTaskContext(
  db: CodeMapDatabase,
  rootPath: string,
  workspaceId: string,
  task: string,
  opts: TaskContextOptions = {},
): Promise<TaskContextResult> {
  const ctxConfig = loadContextConfig(rootPath);
  const maxFiles = opts.maxFiles ?? ctxConfig.defaultMaxFiles;
  const maxSymbols = opts.maxSymbols ?? ctxConfig.defaultMaxSymbols;
  const tokenBudget = opts.tokenBudget ?? ctxConfig.defaultTokenBudget;
  const maxPayloadBytes = opts.maxPayloadBytes ?? ctxConfig.maxPayloadBytes;
  const includeSnippets = opts.includeSnippets ?? true;
  const maxSnippetLines = opts.maxSnippetLines ?? 40;
  const includeSummaries = opts.includeSummaries ?? false;
  const ws = await db.workspaces.findById(workspaceId);
  const status = ws?.status ?? "idle";

  const keywords = loadKeywordMap(rootPath);
  const tokens = expandTaskTokens(task, keywords);
  const searchQuery = [...tokens, task].join(" ");

  const symbolHits = await db.symbols.ftsSearch(workspaceId, searchQuery, maxSymbols * 2);
  const graphExpanded = await expandSeedsFromCallGraph(db, symbolHits);

  const fileScores = new Map<string, { score: number; reasons: string[] }>();
  const symbolScores = new Map<
    string,
    { hit: (typeof symbolHits)[0] | null; graph: (typeof graphExpanded)[0] | null; score: number; reasons: string[] }
  >();

  for (const hit of symbolHits) {
    const cur = fileScores.get(hit.filePath) ?? { score: 0, reasons: [] };
    cur.score += hit.score + 2;
    cur.reasons.push(`symbol: ${hit.qualifiedName}`);
    fileScores.set(hit.filePath, cur);

    const symCur = symbolScores.get(hit.symbolId) ?? { hit, graph: null, score: 0, reasons: [] };
    symCur.hit = hit;
    symCur.score += hit.score + 2;
    symCur.reasons.push("FTS symbol match");
    symbolScores.set(hit.symbolId, symCur);
  }

  for (const g of graphExpanded) {
    const cur = fileScores.get(g.filePath) ?? { score: 0, reasons: [] };
    cur.score += g.score;
    cur.reasons.push(g.reason);
    fileScores.set(g.filePath, cur);

    const symCur = symbolScores.get(g.symbolId) ?? { hit: null, graph: g, score: 0, reasons: [] };
    symCur.graph = g;
    symCur.score += g.score;
    symCur.reasons.push(g.reason);
    symbolScores.set(g.symbolId, symCur);
  }

  const allPaths = await db.files.listPaths(workspaceId);
  for (const p of allPaths) {
    const lower = p.toLowerCase();
    let pathScore = 0;
    for (const t of tokens) {
      if (lower.includes(t)) pathScore += 1;
    }
    if (pathScore > 0) {
      const cur = fileScores.get(p) ?? { score: 0, reasons: [] };
      cur.score += pathScore;
      cur.reasons.push("path token match");
      fileScores.set(p, cur);
    }
  }

  const rankedFiles = [...fileScores.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, maxFiles);

  const seedFileIds = new Map<string, string>();
  for (const [path] of rankedFiles) {
    const f = await db.files.findByPath(workspaceId, path);
    if (f) seedFileIds.set(path, f.id);
  }

  const warnings: TaskContextResult["warnings"] = [];
  for (const [, fid] of seedFileIds) {
    const deps = await db.imports.dependents(fid, 1);
    if (deps.length > 8) {
      warnings.push({
        code: "HIGH_FANOUT",
        message: `File has ${deps.length} direct dependents`,
        files: deps.slice(0, 5),
      });
    }
  }

  const graphNodes = new Set<string>();
  const graphEdges: { from: string; to: string }[] = [];
  for (const [path, fid] of seedFileIds) {
    graphNodes.add(path);
    const depPaths = await db.imports.dependencies(fid, 1);
    for (const to of depPaths) {
      graphNodes.add(to);
      graphEdges.push({ from: path, to });
    }
  }

  const files: TaskContextResult["files"] = [];
  for (const [path, { score, reasons }] of rankedFiles) {
    const entry: TaskContextResult["files"][0] = {
      path,
      score: score / Math.max(tokens.length, 1),
      reason: reasons[0] ?? "ranked",
    };
    if (includeSnippets) {
      try {
        const abs = resolveWorkspaceFile(rootPath, path);
        const content = readFileSync(abs, "utf8");
        const lines = content.split("\n");
        entry.snippet = lines.slice(0, maxSnippetLines).join("\n");
      } catch {
        /* skip snippet */
      }
    }
    files.push(entry);
  }

  const rankedSymbolIds = [...symbolScores.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, maxSymbols)
    .map(([id]) => id);

  const summaryBySymbolId = includeSummaries
    ? await db.summaries.findBySymbolIds(rankedSymbolIds)
    : new Map();
  const symbolRecords = includeSummaries
    ? await db.symbols.findByIds(rankedSymbolIds)
    : [];
  const symbolById = new Map(symbolRecords.map((s) => [s.id, s]));

  const symbols: TaskContextResult["symbols"] = [];
  for (const id of rankedSymbolIds) {
    const row = symbolScores.get(id)!;
    const h = row.hit ?? row.graph!;
    const entry: TaskContextResult["symbols"][0] = {
      qualifiedName: h.qualifiedName,
      kind: h.kind,
      file: h.filePath,
      score: row.score,
      reason: row.reasons[0] ?? "ranked",
    };
    if (includeSummaries) {
      const stored = summaryBySymbolId.get(id);
      const sym = symbolById.get(id);
      if (stored && sym) {
        const view = toAgentSummaryView(stored, symbolAnchorHash(rootPath, sym));
        entry.summary = { text: view.text, stale: view.stale, updatedAt: view.updatedAt };
      }
    }
    symbols.push(entry);
  }

  const patterns: TaskContextResult["patterns"] = [];
  for (const [path] of rankedFiles) {
    if (path.includes("route") || path.includes("Route")) {
      patterns.push({
        title: "Route module",
        description: "File path suggests HTTP/route registration",
        file: path,
      });
    }
  }

  const draft: TaskContextResult = {
    task,
    workspace: { root: rootPath, status, graphVersion: 1 },
    files,
    symbols,
    patterns: patterns.slice(0, 5),
    graph: {
      nodes: [...graphNodes],
      edges: graphEdges,
      truncated: graphNodes.size > 50,
    },
    warnings,
    meta: {
      symbolCount: await db.symbols.count(workspaceId),
      estimatedTokens: 0,
    },
  };

  return applyTokenBudget(draft, { tokenBudget, maxPayloadBytes });
}
