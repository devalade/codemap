import { readFileSync } from "node:fs";
import { fileContentHash, resolveWorkspaceFile, type SymbolRecord } from "@codemap/core";
import type { CodeMapDatabase, SummaryRecord } from "@codemap/storage";

export interface AgentSummaryView {
  text: string;
  source: string;
  updatedAt: string;
  contentHash: string | null;
  stale: boolean;
}

export interface SetAgentSummaryOptions {
  contentHash?: string;
  source?: string;
}

/** Anchor hash for staleness: symbol content_hash, else source slice at definition span. */
export function symbolAnchorHash(
  rootPath: string,
  symbol: SymbolRecord & { filePath: string },
): string {
  if (symbol.contentHash) return symbol.contentHash;
  try {
    const abs = resolveWorkspaceFile(rootPath, symbol.filePath);
    const lines = readFileSync(abs, "utf8").split("\n");
    const slice = lines
      .slice(Math.max(0, symbol.span.startLine - 1), symbol.span.endLine)
      .join("\n");
    return fileContentHash(Buffer.from(slice || symbol.qualifiedName));
  } catch {
    return fileContentHash(Buffer.from(symbol.qualifiedName));
  }
}

export function isSummaryStale(
  stored: SummaryRecord | null,
  anchorHash: string,
): boolean {
  if (!stored?.contentHash) return false;
  return stored.contentHash !== anchorHash;
}

export function toAgentSummaryView(
  stored: SummaryRecord,
  anchorHash: string,
): AgentSummaryView {
  return {
    text: stored.summaryText,
    source: stored.source,
    updatedAt: stored.updatedAt,
    contentHash: stored.contentHash,
    stale: isSummaryStale(stored, anchorHash),
  };
}

export async function getAgentSymbolSummary(
  db: CodeMapDatabase,
  rootPath: string,
  symbol: SymbolRecord & { filePath: string },
): Promise<AgentSummaryView | null> {
  const stored = await db.summaries.find(symbol.id);
  if (!stored) return null;
  return toAgentSummaryView(stored, symbolAnchorHash(rootPath, symbol));
}

export async function setAgentSymbolSummary(
  db: CodeMapDatabase,
  rootPath: string,
  symbol: SymbolRecord & { filePath: string },
  summaryText: string,
  opts: SetAgentSummaryOptions = {},
): Promise<AgentSummaryView> {
  const trimmed = summaryText.trim();
  if (!trimmed) {
    throw new Error("Summary text must not be empty");
  }

  const anchor = opts.contentHash ?? symbolAnchorHash(rootPath, symbol);
  const now = new Date().toISOString();
  const record: SummaryRecord = {
    symbolId: symbol.id,
    summaryText: trimmed,
    contentHash: anchor,
    source: opts.source ?? "agent",
    updatedAt: now,
  };
  await db.summaries.upsert(record);
  return toAgentSummaryView(record, anchor);
}

export async function deleteAgentSymbolSummary(
  db: CodeMapDatabase,
  symbolId: string,
): Promise<boolean> {
  const existing = await db.summaries.find(symbolId);
  if (!existing) return false;
  await db.summaries.delete(symbolId);
  return true;
}
