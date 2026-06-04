#!/usr/bin/env node
/**
 * Simulates a fresh agent session: naive repo read vs CodeMap tools.
 * Run from repo root after: pnpm build && pnpm codemap index .
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { openDatabase } from "../packages/storage/dist/index.js";
import {
  getTaskContext,
  estimateResponseTokens,
} from "../packages/context/dist/index.js";
import { hybridSymbolSearch } from "../packages/embeddings/dist/index.js";

const root = resolve(process.argv[2] ?? process.cwd());
const tasks = [
  "How does getTaskContext apply token budget and truncate responses?",
  "Wire refresh_index MCP tool to the daemon",
  "Hybrid semantic search for symbols",
];

function bytesOf(obj) {
  return Buffer.byteLength(JSON.stringify(obj), "utf8");
}

async function runTool(db, wsId, task, opts, label) {
  const result = await getTaskContext(db, root, wsId, task, opts);
  const tokens = result.meta.estimatedTokens || estimateResponseTokens(result);
  return {
    label,
    files: result.files.length,
    symbols: result.symbols.length,
    chars:
      result.files.reduce((n, f) => n + (f.snippet?.length ?? 0), 0) +
      result.symbols.reduce((n, s) => n + s.qualifiedName.length, 0),
    estimatedTokens: tokens,
    payloadBytes: bytesOf(result),
    truncated: Boolean(result.meta.truncated),
    truncationReason: result.meta.truncationReason ?? "",
  };
}

async function main() {
  if (!existsSync(join(root, ".codemap/index.db"))) {
    console.error("Not indexed. Run: pnpm codemap init . && pnpm codemap index .");
    process.exit(1);
  }

  const db = await openDatabase(root);
  const ws = await db.workspaces.findByRoot(root);
  if (!ws) {
    console.error("Workspace not found in DB.");
    process.exit(1);
  }

  console.log(`\nCodeMap session efficiency — ${root}\n`);
  console.log(`Workspace: ${ws.id.slice(0, 12)}…  symbols: ${await db.symbols.count(ws.id)}\n`);

  for (const task of tasks) {
    console.log("─".repeat(72));
    console.log(`Task: ${task}\n`);

    const rows = [];

    rows.push(
      await (async () => {
        const { readdirSync, statSync } = await import("node:fs");
        const paths = [];
        const walk = (dir) => {
          for (const name of readdirSync(dir)) {
            if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (/\.(ts|tsx)$/.test(name)) paths.push(p);
          }
        };
        walk(join(root, "packages"));
        const picked = paths.slice(0, 12);
        let chars = 0;
        for (const abs of picked) {
          try {
            chars += readFileSync(abs, "utf8").length;
          } catch {
            /* skip */
          }
        }
        return {
          label: "baseline: read 12 random .ts files",
          files: picked.length,
          symbols: 0,
          estimatedTokens: Math.ceil(chars / 4),
          payloadBytes: chars,
          truncated: false,
          truncationReason: "",
        };
      })(),
    );

    rows.push(
      await runTool(db, ws.id, task, {
        maxFiles: 12,
        maxSymbols: 30,
        includeSnippets: true,
      }, "get_task_context (snippets on)"),
    );

    rows.push(
      await runTool(db, ws.id, task, {
        maxFiles: 12,
        maxSymbols: 30,
        includeSnippets: false,
      }, "get_task_context (snippets off)"),
    );

    rows.push(
      await runTool(db, ws.id, task, {
        maxFiles: 12,
        maxSymbols: 30,
        includeSnippets: true,
        tokenBudget: 1500,
      }, "get_task_context (budget 1500)"),
    );

    const search = await hybridSymbolSearch(db, root, ws.id, task, 15, "hybrid");
    rows.push({
      label: "search_code (hybrid)",
      files: 0,
      symbols: search.hits.length,
      estimatedTokens: Math.ceil(search.hits.length * 40),
      payloadBytes: bytesOf(search),
      truncated: false,
      truncationReason: "",
    });

    const baseline = rows[0].estimatedTokens;
    console.log(
      "| Tool | Files | Symbols | Est. tokens | Payload KB | vs baseline |",
    );
    console.log("|------|-------|---------|-------------|------------|-------------|");
    for (const r of rows) {
      const vs =
        baseline > 0
          ? `${Math.round((1 - r.estimatedTokens / baseline) * 100)}% saved`
          : "—";
      const trunc = r.truncated ? ` ⚠ ${r.truncationReason}` : "";
      console.log(
        `| ${r.label} | ${r.files} | ${r.symbols ?? "-"} | ${r.estimatedTokens} | ${(r.payloadBytes / 1024).toFixed(1)} | ${vs}${trunc} |`,
      );
    }
    console.log();
  }

  console.log("─".repeat(72));
  console.log("\nNew Cursor session (MCP):");
  console.log("  1. New chat → ensure codemap MCP connected");
  console.log("  2. First message: get_task_context({ task: \"<your task>\" })");
  console.log("  3. Compare to opening files manually — check meta.estimatedTokens");
  console.log("  4. Optional: include_summaries: true after set_symbol_summary\n");

  db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
