import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDatabase } from "@codemap/storage";
import { getTaskContext } from "./task-context.js";
import { setAgentSymbolSummary } from "./agent-summaries.js";
import { seedContextFixture } from "./test-helpers/seed.js";

describe("getTaskContext golden", () => {
  let root: string;
  let wsId: string;
  let db: Awaited<ReturnType<typeof openDatabase>>;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "codemap-ctx-"));
    db = await openDatabase(root, { url: `file:${join(root, "test.db")}` });
    wsId = await seedContextFixture(db, root);
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it("ranks auth files for password reset task", async () => {
    const result = await getTaskContext(db, root, wsId, "Add password reset flow", {
      maxFiles: 8,
      maxSymbols: 10,
      includeSnippets: false,
    });

    const paths = result.files.map((f) => f.path);
    expect(paths.some((p) => p.includes("auth/password"))).toBe(true);
    expect(paths.some((p) => p.includes("auth/") || p.includes("routes/auth"))).toBe(true);

    const symbolNames = result.symbols.map((s) => s.qualifiedName);
    expect(symbolNames.some((n) => n.includes("reset") || n.includes("Password"))).toBe(true);
  });

  it("returns graph edges between related auth modules", async () => {
    const result = await getTaskContext(db, root, wsId, "auth routes password", {
      maxFiles: 5,
      includeSnippets: false,
    });

    expect(result.graph.nodes.length).toBeGreaterThan(0);
    const hasAuthNodes = result.graph.nodes.some((n) => n.includes("auth"));
    expect(hasAuthNodes).toBe(true);
  });

  it("expands keywords for password reset phrase", async () => {
    const { writeFileSync, mkdirSync } = await import("node:fs");
    const { codemapDir } = await import("@codemap/core");
    mkdirSync(codemapDir(root), { recursive: true });
    writeFileSync(
      join(codemapDir(root), "keywords.toml"),
      '[keywords]\npassword reset = auth, reset, forgot\n',
    );

    const result = await getTaskContext(db, root, wsId, "implement password reset", {
      maxFiles: 6,
      includeSnippets: false,
    });

    expect(result.files.length).toBeGreaterThan(0);
    expect(result.files[0]!.path).toMatch(/auth|email|route/);
  });

  it("prioritizes utils for string trim task", async () => {
    const result = await getTaskContext(db, root, wsId, "trim whitespace in strings", {
      maxFiles: 6,
      includeSnippets: false,
    });

    const paths = result.files.map((f) => f.path);
    expect(paths[0]).toBe("src/utils/string.ts");
    expect(result.symbols.some((s) => s.qualifiedName === "utils.trim")).toBe(true);
  });

  it("includes agent summaries when requested", async () => {
    const sym = await db.symbols.findByQualifiedName(wsId, "auth.resetPassword");
    expect(sym).toBeTruthy();
    await setAgentSymbolSummary(db, root, sym!, "Validates token and updates password hash.");

    const result = await getTaskContext(db, root, wsId, "password reset flow", {
      maxFiles: 8,
      maxSymbols: 15,
      includeSnippets: false,
      includeSummaries: true,
    });

    const withSummary = result.symbols.find((s) => s.qualifiedName === "auth.resetPassword");
    expect(withSummary?.summary?.text).toContain("password hash");
    expect(withSummary?.summary?.stale).toBe(false);
  });

  it("respects maxFiles budget", async () => {
    const result = await getTaskContext(db, root, wsId, "auth password reset email", {
      maxFiles: 2,
      includeSnippets: false,
    });

    expect(result.files.length).toBeLessThanOrEqual(2);
  });
});
