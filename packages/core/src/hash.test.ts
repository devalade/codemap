import { describe, it, expect } from "vitest";
import { fileId, workspaceId, fileContentHash } from "./hash.js";

describe("hash", () => {
  it("produces stable workspace ids", () => {
    expect(workspaceId("/app")).toBe(workspaceId("/app"));
    expect(workspaceId("/app")).not.toBe(workspaceId("/other"));
  });

  it("produces stable file ids", () => {
    const ws = workspaceId("/app");
    expect(fileId(ws, "src/a.ts")).toBe(fileId(ws, "src/a.ts"));
  });

  it("hashes file content", () => {
    expect(fileContentHash(Buffer.from("hello"))).toHaveLength(64);
  });
});
