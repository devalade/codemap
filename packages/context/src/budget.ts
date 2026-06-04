import type { TaskContextResult } from "./task-context.js";

export interface BudgetLimits {
  tokenBudget: number;
  maxPayloadBytes: number;
}

export function estimateResponseTokens(result: TaskContextResult): number {
  let chars = result.task.length;
  for (const f of result.files) {
    chars += f.path.length + f.reason.length + (f.snippet?.length ?? 0);
  }
  for (const s of result.symbols) {
    chars += s.qualifiedName.length + s.file.length + (s.summary?.text.length ?? 0);
  }
  chars += result.graph.nodes.join("").length + result.graph.edges.length * 24;
  return Math.ceil(chars / 4 + result.symbols.length * 20);
}

/** Fast upper-bound estimate (avoids full JSON.stringify in pack loops). */
export function estimatePayloadBytes(result: TaskContextResult): number {
  let bytes = 512;
  bytes += Buffer.byteLength(result.task, "utf8");
  for (const f of result.files) {
    bytes += Buffer.byteLength(f.path, "utf8") + Buffer.byteLength(f.reason, "utf8");
    if (f.snippet) bytes += Buffer.byteLength(f.snippet, "utf8");
  }
  for (const s of result.symbols) {
    bytes += Buffer.byteLength(s.qualifiedName, "utf8") + Buffer.byteLength(s.file, "utf8");
    if (s.summary?.text) bytes += Buffer.byteLength(s.summary.text, "utf8");
  }
  bytes += result.graph.nodes.length * 48 + result.graph.edges.length * 32;
  bytes += result.warnings.length * 64 + result.patterns.length * 80;
  return bytes;
}

/** Trim snippets, files, and symbols until within token and payload limits. */
export function applyTokenBudget(
  result: TaskContextResult,
  limits: BudgetLimits,
): TaskContextResult {
  const out: TaskContextResult = {
    ...result,
    files: result.files.map((f) => ({ ...f })),
    symbols: result.symbols.map((s) => ({ ...s })),
    meta: { ...result.meta },
  };

  let truncated = false;
  const reasons: string[] = [];

  const fits = () =>
    estimateResponseTokens(out) <= limits.tokenBudget &&
    estimatePayloadBytes(out) <= limits.maxPayloadBytes;

  if (fits()) {
    out.meta.estimatedTokens = estimateResponseTokens(out);
    return out;
  }

  // Drop snippets from lowest-ranked files first.
  for (let i = out.files.length - 1; i >= 0 && !fits(); i--) {
    const f = out.files[i]!;
    if (f.snippet) {
      delete f.snippet;
      truncated = true;
      reasons.push("snippets_trimmed");
    }
  }

  // Drop lowest-ranked files.
  while (out.files.length > 1 && !fits()) {
    out.files.pop();
    truncated = true;
    reasons.push("files_trimmed");
  }

  // Drop lowest-ranked symbols.
  while (out.symbols.length > 1 && !fits()) {
    out.symbols.pop();
    truncated = true;
    reasons.push("symbols_trimmed");
  }

  // Last resort: shorten remaining snippets line by line.
  for (const f of out.files) {
    if (!f.snippet || fits()) continue;
    const lines = f.snippet.split("\n");
    while (lines.length > 3 && !fits()) {
      lines.pop();
      f.snippet = lines.join("\n");
      truncated = true;
      reasons.push("snippet_lines_trimmed");
    }
    if (!fits()) {
      delete f.snippet;
      truncated = true;
    }
  }

  out.meta.estimatedTokens = estimateResponseTokens(out);
  if (truncated) {
    out.meta.truncated = true;
    out.meta.truncationReason = [...new Set(reasons)].join(",");
  }

  return out;
}
