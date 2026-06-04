import { describe, it, expect } from "vitest";
import { expandTaskTokens } from "./keywords.js";

describe("expandTaskTokens", () => {
  it("expands phrases from keyword map", () => {
    const map = new Map([["password reset", ["auth", "reset", "forgot"]]]);
    const tokens = expandTaskTokens("Add password reset endpoint", map);
    expect(tokens).toContain("password");
    expect(tokens).toContain("auth");
    expect(tokens).toContain("reset");
    expect(tokens).toContain("forgot");
  });
});
