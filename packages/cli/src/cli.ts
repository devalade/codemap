#!/usr/bin/env node
import { Command } from "commander";
import { resolve } from "node:path";
import { WorkspaceService } from "@codemap/indexer";
import { openDatabase } from "@codemap/storage";

const program = new Command();

program
  .name("codemap")
  .description("CodeMap — local context engine for AI coding agents (Turso / libSQL)")
  .version("0.1.0");

program
  .command("init")
  .description("Initialize CodeMap for a repository")
  .argument("[path]", "Repository root", ".")
  .option("-n, --name <name>", "Workspace name")
  .option("--json", "JSON output")
  .action(async (path: string, opts: { name?: string; json?: boolean }) => {
    const root = resolve(path);
    const svc = new WorkspaceService(root);
    try {
      const result = await svc.init(opts.name);
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Initialized CodeMap at ${root}`);
        console.log(`  Database: ${result.dbUrl}`);
        console.log(`  Config:   ${result.configPath}`);
      }
    } finally {
      await svc.close();
    }
  });

program
  .command("index")
  .description("Index repository files into Turso/libSQL")
  .argument("[path]", "Repository root", ".")
  .option("--full", "Re-index all files (ignore content hash)")
  .option("--json", "JSON output")
  .action(async (path: string, opts: { full?: boolean; json?: boolean }) => {
    const root = resolve(path);
    const svc = new WorkspaceService(root);
    try {
      await svc.init();
      const start = Date.now();
      const result = await svc.fullScan({
        force: opts.full,
        onProgress: opts.json
          ? undefined
          : (p) => {
              if (p.total > 0 && p.done % 100 === 0) {
                process.stderr.write(`\r  ${p.done}/${p.total} ${p.currentPath ?? ""}`.padEnd(80));
              }
            },
      });
      if (!opts.json) process.stderr.write("\n");
      const elapsed = Date.now() - start;
      const payload = { ...result, elapsedMs: elapsed };
      if (opts.json) {
        console.log(JSON.stringify(payload, null, 2));
      } else {
        console.log(`Indexed ${result.filesDiscovered} files in ${elapsed}ms`);
        console.log(`  Upserted: ${result.filesUpserted}`);
        console.log(`  Skipped:  ${result.skippedUnchanged}`);
        console.log(`  Removed:  ${result.filesRemoved}`);
      }
    } finally {
      await svc.close();
    }
  });

program
  .command("status")
  .description("Show workspace index status")
  .argument("[path]", "Repository root", ".")
  .option("--json", "JSON output")
  .action(async (path: string, opts: { json?: boolean }) => {
    const root = resolve(path);
    const db = await openDatabase(root);
    try {
      const ws = await db.workspaces.findByRoot(root);
      if (!ws) {
        console.error("Workspace not initialized. Run: codemap init");
        process.exit(1);
      }
      const counts = await db.files.countByStatus(ws.id);
      const report = {
        workspace: ws,
        dbUrl: db.url,
        filesTotal: counts.total,
        filesIndexed: counts.ok,
        filesPending: counts.pending,
        filesError: counts.error,
      };
      if (opts.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(`Workspace: ${ws.rootPath}`);
        console.log(`Status:    ${ws.status}`);
        console.log(`Database:  ${db.url}`);
        console.log(
          `Files:     ${counts.ok} indexed / ${counts.total} total (${counts.pending} pending, ${counts.error} errors)`,
        );
      }
    } finally {
      db.close();
    }
  });

program
  .command("mcp")
  .description("Start MCP server (stdio)")
  .action(async () => {
    const { startMcpServer } = await import("@codemap/mcp-server");
    await startMcpServer();
  });

program.parse();
