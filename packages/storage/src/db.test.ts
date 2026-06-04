import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDatabase } from "./db.js";
import { workspaceId } from "@codemap/core";

describe("openDatabase (Turso/libSQL)", () => {
  let root: string;

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("creates local file database and runs migrations", async () => {
    root = mkdtempSync(join(tmpdir(), "codemap-test-"));
    const db = await openDatabase(root, { url: `file:${join(root, ".codemap", "test.db")}` });

    const wsId = workspaceId(root);
    const now = new Date().toISOString();
    await db.workspaces.upsert({
      id: wsId,
      rootPath: root,
      name: "test",
      status: "idle",
      createdAt: now,
      updatedAt: now,
    });

    await db.files.upsert({
      id: "f1",
      workspaceId: wsId,
      path: "src/index.ts",
      language: "typescript",
      contentHash: "abc",
      sizeBytes: 10,
      mtimeNs: 0,
      indexedAt: now,
      analysisStatus: "ok",
      analysisError: null,
    });

    const counts = await db.files.countByStatus(wsId);
    expect(counts.total).toBe(1);
    expect(counts.ok).toBe(1);
    db.close();
  });
});
