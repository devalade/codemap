import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("workspace registry", () => {
  let prev: string | undefined;
  let fakeHome: string;

  beforeEach(() => {
    prev = process.env.CODEMAP_HOME;
    fakeHome = mkdtempSync(join(tmpdir(), "codemap-reg-"));
    process.env.CODEMAP_HOME = fakeHome;
  });

  afterEach(() => {
    if (prev === undefined) delete process.env.CODEMAP_HOME;
    else process.env.CODEMAP_HOME = prev;
    rmSync(fakeHome, { recursive: true, force: true });
  });

  it("adds and lists workspaces", async () => {
    const { addWorkspace, listWorkspaces, removeWorkspace } = await import(
      "./workspace-registry.js"
    );
    const root = join(fakeHome, "proj");
    addWorkspace(root, "demo");
    expect(listWorkspaces()).toHaveLength(1);
    expect(removeWorkspace(root)).toBe(true);
    expect(listWorkspaces()).toHaveLength(0);
  });
});
