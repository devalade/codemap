import { describe, it, expect } from "vitest";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzePythonFiles, isPyrightAvailable } from "./analyze.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/sample");

describe("analyzePythonFiles", () => {
  it("extracts symbols via ast fallback", async () => {
    const results = await analyzePythonFiles(fixtureRoot, "ws-test", ["auth.py"]);
    expect(results).toHaveLength(1);
    const file = results[0]!;
    expect(file.error).toBeUndefined();
    expect(file.symbols.some((s) => s.name === "reset_password")).toBe(true);
    expect(file.symbols.some((s) => s.name === "SessionService")).toBe(true);
    expect(file.imports.some((i) => i.moduleSpecifier === "typing")).toBe(true);
  });

  it("uses pyright when available", async () => {
    if (!isPyrightAvailable()) return;

    const results = await analyzePythonFiles(fixtureRoot, "ws-pyright", ["auth.py"]);
    const file = results[0]!;
    expect(file.analyzer).toBe("pyright");
    expect(file.symbols.some((s) => s.qualifiedName.includes("SessionService"))).toBe(true);
    const method = file.symbols.find((s) => s.name === "create");
    expect(method?.kind).toBe("method");
  });
});
