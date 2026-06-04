import { describe, it, expect } from "vitest";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeGoFiles, isGoAvailable } from "./analyze.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/sample");

describe("analyzeGoFiles", () => {
  it("extracts symbols via regex fallback", async () => {
    const results = await analyzeGoFiles(fixtureRoot, "ws-go", ["auth/auth.go"]);
    expect(results).toHaveLength(1);
    const file = results[0]!;
    expect(file.error).toBeUndefined();
    expect(file.analyzer).toBe("regex");
    expect(file.symbols.some((s) => s.name === "ResetPassword")).toBe(true);
    expect(file.symbols.some((s) => s.name === "SessionService")).toBe(true);
    expect(file.imports.some((i) => i.moduleSpecifier === "fmt")).toBe(true);
  });

  it("uses go/packages when Go is on PATH", async () => {
    if (!isGoAvailable()) return;

    const results = await analyzeGoFiles(fixtureRoot, "ws-gopkg", ["auth/auth.go"]);
    const file = results[0]!;
    expect(file.analyzer).toBe("go/packages");
    expect(file.symbols.some((s) => s.qualifiedName.includes("ResetPassword"))).toBe(true);
    const method = file.symbols.find((s) => s.name === "Create");
    expect(method?.kind).toBe("method");
  });
});
