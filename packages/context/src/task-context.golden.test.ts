import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { codemapDir } from "@codemap/core";
import { openDatabase } from "@codemap/storage";
import { getTaskContext } from "./task-context.js";
import { setAgentSymbolSummary } from "./agent-summaries.js";
import { seedContextFixture } from "./test-helpers/seed.js";

type GoldenCase = {
  name: string;
  task: string;
  opts?: Parameters<typeof getTaskContext>[3];
  assert: (result: Awaited<ReturnType<typeof getTaskContext>>) => void;
};

const cases: GoldenCase[] = [
  {
    name: "ranks auth files for password reset task",
    task: "Add password reset flow",
    opts: { maxFiles: 8, maxSymbols: 10, includeSnippets: false },
    assert: (r) => {
      const paths = r.files.map((f) => f.path);
      expect(paths.some((p) => p.includes("auth/password"))).toBe(true);
      expect(paths.some((p) => p.includes("auth/") || p.includes("routes/auth"))).toBe(true);
      const names = r.symbols.map((s) => s.qualifiedName);
      expect(names.some((n) => n.includes("reset") || n.includes("Password"))).toBe(true);
    },
  },
  {
    name: "returns graph edges between related auth modules",
    task: "auth routes password",
    opts: { maxFiles: 5, includeSnippets: false },
    assert: (r) => {
      expect(r.graph.nodes.length).toBeGreaterThan(0);
      expect(r.graph.nodes.some((n) => n.includes("auth"))).toBe(true);
    },
  },
  {
    name: "prioritizes utils for string trim task",
    task: "trim whitespace in strings",
    opts: { maxFiles: 6, includeSnippets: false },
    assert: (r) => {
      expect(r.files[0]!.path).toBe("src/utils/string.ts");
      expect(r.symbols.some((s) => s.qualifiedName === "utils.trim")).toBe(true);
    },
  },
  {
    name: "ranks billing for stripe refund task",
    task: "implement stripe refund for customer",
    opts: { maxFiles: 6, includeSnippets: false },
    assert: (r) => {
      const paths = r.files.map((f) => f.path);
      expect(paths.some((p) => p.includes("billing/stripe"))).toBe(true);
      expect(r.symbols.some((s) => s.qualifiedName.includes("refund"))).toBe(true);
    },
  },
  {
    name: "ranks profile module for user update task",
    task: "update user profile fields",
    opts: { maxFiles: 6, includeSnippets: false },
    assert: (r) => {
      expect(r.files.some((f) => f.path.includes("users/profile"))).toBe(true);
      expect(r.symbols.some((s) => s.qualifiedName === "users.updateProfile")).toBe(true);
    },
  },
  {
    name: "ranks rate limit middleware for throttling task",
    task: "add API rate limiting middleware",
    opts: { maxFiles: 6, includeSnippets: false },
    assert: (r) => {
      expect(r.files.some((f) => f.path.includes("middleware/rateLimit"))).toBe(true);
      expect(r.symbols.some((s) => s.qualifiedName.includes("rateLimit"))).toBe(true);
    },
  },
  {
    name: "ranks migrations for database schema task",
    task: "migrateUsersTable database schema",
    opts: { maxFiles: 6, maxSymbols: 15, includeSnippets: false },
    assert: (r) => {
      expect(r.files.some((f) => f.path.includes("db/migrations"))).toBe(true);
      expect(r.symbols.some((s) => s.qualifiedName.includes("migrateUsers"))).toBe(true);
    },
  },
  {
    name: "ranks webhook for stripe event handler task",
    task: "handle stripe webhook events",
    opts: { maxFiles: 6, includeSnippets: false },
    assert: (r) => {
      expect(r.files.some((f) => f.path.includes("api/webhook"))).toBe(true);
      expect(r.symbols.some((s) => s.qualifiedName.includes("StripeWebhook"))).toBe(true);
    },
  },
  {
    name: "expands call graph from route seed to password helpers",
    task: "registerAuthRoutes route wiring",
    opts: { maxFiles: 8, maxSymbols: 12, includeSnippets: false },
    assert: (r) => {
      expect(r.files.some((f) => f.path.includes("auth/password"))).toBe(true);
      expect(
        r.symbols.some(
          (s) => s.qualifiedName === "auth.resetPassword" && s.reason.includes("call graph"),
        ),
      ).toBe(true);
    },
  },
  {
    name: "detects route module pattern",
    task: "register auth HTTP routes",
    opts: { maxFiles: 5, includeSnippets: false },
    assert: (r) => {
      expect(r.patterns.some((p) => p.title === "Route module")).toBe(true);
    },
  },
  {
    name: "respects maxFiles budget",
    task: "auth password reset email",
    opts: { maxFiles: 2, includeSnippets: false },
    assert: (r) => {
      expect(r.files.length).toBeLessThanOrEqual(2);
    },
  },
  {
    name: "respects maxSymbols budget",
    task: "auth billing stripe session email",
    opts: { maxFiles: 10, maxSymbols: 3, includeSnippets: false },
    assert: (r) => {
      expect(r.symbols.length).toBeLessThanOrEqual(3);
    },
  },
];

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

  it.each(cases)("$name", async ({ task, opts, assert }) => {
    const result = await getTaskContext(db, root, wsId, task, opts);
    assert(result);
  });

  it("expands keywords for password reset phrase", async () => {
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

  it("applies token budget and sets truncated meta", async () => {
    mkdirSync(join(root, "src/auth"), { recursive: true });
    mkdirSync(join(root, "src/routes"), { recursive: true });
    const huge = "export const x = 1;\n" + "// line\n".repeat(800);
    writeFileSync(join(root, "src/auth/password.ts"), huge);
    writeFileSync(join(root, "src/auth/session.ts"), huge);
    writeFileSync(join(root, "src/routes/auth.ts"), huge);

    const result = await getTaskContext(db, root, wsId, "password reset auth routes", {
      maxFiles: 8,
      includeSnippets: true,
      tokenBudget: 400,
      maxPayloadBytes: 4096,
    });

    expect(result.meta.truncated).toBe(true);
    expect(result.meta.estimatedTokens).toBeLessThanOrEqual(400);
  });
});
