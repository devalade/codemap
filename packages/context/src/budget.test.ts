import { describe, it, expect } from "vitest";
import { applyTokenBudget, estimateResponseTokens } from "./budget.js";
import type { TaskContextResult } from "./task-context.js";

function fixture(overrides: Partial<TaskContextResult> = {}): TaskContextResult {
  const bigSnippet = "x".repeat(20_000);
  return {
    task: "test task",
    workspace: { root: "/tmp", status: "idle", graphVersion: 1 },
    files: [
      { path: "src/a.ts", score: 2, reason: "symbol: a", snippet: bigSnippet },
      { path: "src/b.ts", score: 1, reason: "path", snippet: bigSnippet },
    ],
    symbols: [
      { qualifiedName: "a.fn", kind: "function", file: "src/a.ts", score: 1, reason: "FTS" },
      { qualifiedName: "b.fn", kind: "function", file: "src/b.ts", score: 0.5, reason: "FTS" },
    ],
    patterns: [],
    graph: { nodes: ["src/a.ts"], edges: [], truncated: false },
    warnings: [],
    meta: { symbolCount: 2, estimatedTokens: 0 },
    ...overrides,
  };
}

describe("applyTokenBudget", () => {
  it("returns unchanged when under budget", () => {
    const input = fixture({
      files: [{ path: "src/a.ts", score: 1, reason: "ok" }],
      symbols: [],
    });
    const out = applyTokenBudget(input, { tokenBudget: 8000, maxPayloadBytes: 512 * 1024 });
    expect(out.meta.truncated).toBeUndefined();
    expect(out.files).toHaveLength(1);
    expect(out.meta.estimatedTokens).toBeGreaterThan(0);
  });

  it("trims snippets and files when over token budget", () => {
    const input = fixture();
    const out = applyTokenBudget(input, { tokenBudget: 500, maxPayloadBytes: 512 * 1024 });
    expect(out.meta.truncated).toBe(true);
    expect(out.meta.truncationReason).toMatch(/snippet|files/);
    expect(estimateResponseTokens(out)).toBeLessThanOrEqual(500);
  });

  it("trims when over payload byte limit", () => {
    const input = fixture();
    const out = applyTokenBudget(input, { tokenBudget: 1_000_000, maxPayloadBytes: 2048 });
    expect(out.meta.truncated).toBe(true);
  });
});
