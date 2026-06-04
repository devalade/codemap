import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDatabase } from "@codemap/storage";
import { expandSeedsFromCallGraph } from "./graph-expand.js";
import { seedContextFixture } from "./test-helpers/seed.js";

describe("expandSeedsFromCallGraph", () => {
  let root: string;
  let db: Awaited<ReturnType<typeof openDatabase>>;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "codemap-graph-"));
    db = await openDatabase(root, { url: `file:${join(root, "test.db")}` });
    await seedContextFixture(db, root);
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it("finds callees of a seed symbol", async () => {
    const wsId = (await db.workspaces.findByRoot(root))!.id;
    const route = await db.symbols.findByQualifiedName(wsId, "routes.registerAuthRoutes");
    expect(route).toBeTruthy();

    const expanded = await expandSeedsFromCallGraph(db, [
      {
        symbolId: route!.id,
        qualifiedName: route!.qualifiedName,
        name: route!.name,
        kind: route!.kind,
        filePath: route!.filePath,
        score: 2,
      },
    ]);

    expect(expanded.some((h) => h.qualifiedName === "auth.resetPassword")).toBe(true);
  });
});
