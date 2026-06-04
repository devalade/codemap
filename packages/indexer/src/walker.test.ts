import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadIgnoreRules } from "./ignore.js";
import { walkPaths } from "./walker.js";

describe("walkPaths", () => {
  it("walks only requested paths", () => {
    const root = mkdtempSync(join(tmpdir(), "codemap-walk-"));
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src/a.ts"), "export const a = 1;\n");
    writeFileSync(join(root, "src/b.ts"), "export const b = 2;\n");

    const ig = loadIgnoreRules(root);
    const walked = walkPaths(root, ig, ["src/a.ts"]);

    expect(walked).toHaveLength(1);
    expect(walked[0]!.path).toBe("src/a.ts");
    expect(walked[0]!.language).toBe("typescript");
  });
});
