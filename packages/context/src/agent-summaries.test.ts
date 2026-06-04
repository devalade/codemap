import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDatabase } from "@codemap/storage";
import { seedContextFixture } from "./test-helpers/seed.js";
import {
  deleteAgentSymbolSummary,
  getAgentSymbolSummary,
  setAgentSymbolSummary,
  symbolAnchorHash,
} from "./agent-summaries.js";

describe("agent summaries", () => {
  it("stores and reads agent-written summary", async () => {
    const root = mkdtempSync(join(tmpdir(), "codemap-agent-sum-"));
    mkdirSync(join(root, "src/auth"), { recursive: true });
    writeFileSync(
      join(root, "src/auth/password.ts"),
      "export function resetPassword() {}\n",
    );

    const db = await openDatabase(root, { url: "file::memory:" });
    const wsId = await seedContextFixture(db, root);
    const sym = await db.symbols.findByQualifiedName(wsId, "auth.resetPassword");
    expect(sym).toBeTruthy();

    await setAgentSymbolSummary(db, root, sym!, "Handles password reset token flow.");
    const view = await getAgentSymbolSummary(db, root, sym!);
    expect(view?.text).toContain("password reset");
    expect(view?.source).toBe("agent");
    expect(view?.stale).toBe(false);

    await deleteAgentSymbolSummary(db, sym!.id);
    expect(await getAgentSymbolSummary(db, root, sym!)).toBeNull();

    db.close();
  });

  it("marks summary stale when anchor hash changes", async () => {
    const root = mkdtempSync(join(tmpdir(), "codemap-agent-stale-"));
    mkdirSync(join(root, "src/auth"), { recursive: true });
    const filePath = join(root, "src/auth/password.ts");
    writeFileSync(filePath, "export function resetPassword() {}\n");

    const db = await openDatabase(root, { url: "file::memory:" });
    const wsId = await seedContextFixture(db, root);
    const sym = await db.symbols.findByQualifiedName(wsId, "auth.resetPassword");
    const anchor = symbolAnchorHash(root, sym!);
    await setAgentSymbolSummary(db, root, sym!, "Old behavior.", { contentHash: anchor });

    writeFileSync(filePath, "export function resetPassword(x: string) {}\n");
    const view = await getAgentSymbolSummary(db, root, sym!);
    expect(view?.stale).toBe(true);

    db.close();
  });
});
