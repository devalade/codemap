import { describe, it, expect } from "vitest";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeRustFiles, isRustAnalyzerAvailable } from "./analyze.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/sample");

describe("analyzeRustFiles", () => {
  it("extracts symbols via regex fallback", async () => {
    const results = await analyzeRustFiles(fixtureRoot, "ws-rust", [
      "src/auth.rs",
      "src/lib.rs",
    ]);
    const auth = results.find((r) => r.filePath === "src/auth.rs");
    expect(auth?.symbols.some((s) => s.name === "reset_password")).toBe(true);
    expect(auth?.symbols.some((s) => s.name === "SessionService")).toBe(true);
    expect(auth?.imports.some((i) => i.moduleSpecifier === "std::fmt")).toBe(true);
  });

  it("uses rust-analyzer when available", async () => {
    if (!isRustAnalyzerAvailable()) return;

    const results = await analyzeRustFiles(fixtureRoot, "ws-ra", ["src/auth.rs"]);
    const auth = results[0]!;
    expect(auth.analyzer).toBe("rust-analyzer");
    expect(auth.symbols.some((s) => s.qualifiedName.includes("reset_password"))).toBe(true);
  });
});
