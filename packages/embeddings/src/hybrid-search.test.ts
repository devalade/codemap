import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDatabase } from "@codemap/storage";
import { seedSearchFixture } from "./test-helpers/seed.js";
import { indexWorkspaceEmbeddings, hybridSymbolSearch } from "./index.js";

describe("hybridSymbolSearch", () => {
  let root: string;
  let wsId: string;
  let db: Awaited<ReturnType<typeof openDatabase>>;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "codemap-emb-"));
    mkdirSync(join(root, ".codemap"), { recursive: true });
    writeFileSync(
      join(root, ".codemap", "config.toml"),
      "[embeddings]\nenabled = true\nprovider = \"hash\"\nmodel = \"hash-v1\"\ndimensions = 256\n",
    );
    db = await openDatabase(root, { url: `file:${join(root, "test.db")}` });
    wsId = await seedSearchFixture(db, root);
    await indexWorkspaceEmbeddings(db, root, wsId);
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it("finds password symbols via semantic mode", async () => {
    const { hits } = await hybridSymbolSearch(
      db,
      root,
      wsId,
      "password reset token validation",
      5,
      "semantic",
    );
    const names = hits.map((h) => h.qualifiedName);
    expect(names.some((n) => n.includes("reset") || n.includes("Password"))).toBe(true);
  });

  it("hybrid merges FTS and semantic", async () => {
    const { hits, mode } = await hybridSymbolSearch(db, root, wsId, "reset password", 8, "hybrid");
    expect(mode).toBe("hybrid");
    expect(hits.length).toBeGreaterThan(0);
  });
});
