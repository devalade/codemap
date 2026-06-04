#!/usr/bin/env node
import { Command } from "commander";
import { resolve } from "node:path";
import { WorkspaceService, watchWorkspace } from "@codemap/indexer";
import { getTaskContext } from "@codemap/context";
import { hybridSymbolSearch } from "@codemap/embeddings";
import { openDatabase, runDoctor } from "@codemap/storage";
import { daemonStart, daemonStatus, daemonStop } from "./daemon.js";
import { runDaemonForeground } from "./daemon-server.js";
import { daemonCall, isDaemonReachable } from "@codemap/daemon";
import {
  addWorkspace,
  listWorkspaces,
  removeWorkspace,
} from "./workspace-registry.js";

const program = new Command();

program
  .name("codemap")
  .description("CodeMap — local context engine for AI coding agents (Turso / libSQL)")
  .version("0.3.0");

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
  .description("Index repository files and TypeScript symbols into Turso/libSQL")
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
              if (p.total > 0 && p.done % 50 === 0) {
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
        console.log(`  Upserted:  ${result.filesUpserted}`);
        console.log(`  Skipped:   ${result.skippedUnchanged}`);
        console.log(`  Removed:   ${result.filesRemoved}`);
        console.log(`  Symbols:   ${result.symbolsWritten}`);
        console.log(`  Imports:   ${result.importsWritten}`);
        console.log(`  Calls:     ${result.callsWritten ?? 0}`);
        if (result.embeddingsIndexed > 0) {
          console.log(`  Embeddings: ${result.embeddingsIndexed}`);
        }
        if (result.analysisErrors > 0) {
          console.log(`  Errors:    ${result.analysisErrors}`);
        }
      }
    } finally {
      await svc.close();
    }
  });

program
  .command("watch")
  .description("Watch filesystem and incrementally re-index")
  .argument("[path]", "Repository root", ".")
  .option("--debounce <ms>", "Debounce ms", "150")
  .action(async (path: string, opts: { debounce: string }) => {
    const root = resolve(path);
    const stop = await watchWorkspace(root, {
      debounceMs: Number(opts.debounce),
      onEvent: (msg) => console.log(msg),
    });
    process.on("SIGINT", () => {
      void stop().then(() => process.exit(0));
    });
  });

program
  .command("context")
  .description("Preview get_task_context output for a task")
  .argument("<task>", "Task description")
  .argument("[path]", "Repository root", ".")
  .option("--json", "JSON output")
  .option("--max-files <n>", "Max files", "12")
  .option("--token-budget <n>", "Estimated token budget")
  .action(async (task: string, path: string, opts: { json?: boolean; maxFiles: string; tokenBudget?: string }) => {
    const root = resolve(path);
    const db = await openDatabase(root);
    try {
      const ws = await db.workspaces.findByRoot(root);
      if (!ws) {
        console.error("Not initialized. Run: codemap init && codemap index");
        process.exit(1);
      }
      const result = await getTaskContext(db, root, ws.id, task, {
        maxFiles: Number(opts.maxFiles),
        ...(opts.tokenBudget ? { tokenBudget: Number(opts.tokenBudget) } : {}),
      });
      console.log(opts.json ? JSON.stringify(result, null, 2) : JSON.stringify(result, null, 2));
    } finally {
      db.close();
    }
  });

program
  .command("search")
  .description("Search symbols and file paths")
  .argument("<query>", "Search query")
  .argument("[path]", "Repository root", ".")
  .option("--json", "JSON output")
  .option("--limit <n>", "Result limit", "20")
  .option("--mode <mode>", "lexical | semantic | hybrid", "hybrid")
  .action(async (query: string, path: string, opts: { json?: boolean; limit: string; mode: string }) => {
    const root = resolve(path);
    const db = await openDatabase(root);
    try {
      const ws = await db.workspaces.findByRoot(root);
      if (!ws) {
        console.error("Not initialized.");
        process.exit(1);
      }
      const limit = Number(opts.limit);
      const mode = opts.mode as "lexical" | "semantic" | "hybrid";
      const { hits, mode: usedMode, embeddingsAvailable } = await hybridSymbolSearch(
        db,
        root,
        ws.id,
        query,
        limit,
        mode,
      );
      const paths = (await db.files.listPaths(ws.id))
        .filter((p) => p.toLowerCase().includes(query.toLowerCase()))
        .slice(0, limit);
      const out = { symbols: hits, paths, searchMode: usedMode, embeddingsAvailable };
      console.log(opts.json ? JSON.stringify(out, null, 2) : JSON.stringify(out, null, 2));
    } finally {
      db.close();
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
      const symbolCount = await db.symbols.count(ws.id);
      const report = {
        workspace: ws,
        dbUrl: db.url,
        filesTotal: counts.total,
        filesIndexed: counts.ok,
        filesPending: counts.pending,
        filesError: counts.error,
        symbolCount,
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
        console.log(`Symbols:   ${symbolCount}`);
      }
    } finally {
      db.close();
    }
  });

program
  .command("doctor")
  .description("Validate and repair the Turso index")
  .argument("[path]", "Repository root", ".")
  .option("--repair", "Fix orphans and rebuild FTS")
  .option("--json", "JSON output")
  .action(async (path: string, opts: { repair?: boolean; json?: boolean }) => {
    const root = resolve(path);
    const db = await openDatabase(root);
    try {
      const ws = await db.workspaces.findByRoot(root);
      if (!ws) {
        console.error("Not initialized.");
        process.exit(1);
      }
      const report = await runDoctor(db, ws.id, !!opts.repair);
      if (opts.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(report.ok ? "Index OK" : "Issues found:");
        for (const issue of report.issues) {
          console.log(`  [${issue.code}] ${issue.message}${issue.count != null ? ` (${issue.count})` : ""}`);
        }
        for (const r of report.repairs) {
          console.log(`  Repaired: ${r}`);
        }
        console.log(`Schema version: ${report.schemaVersion}`);
      }
      if (!report.ok && !opts.repair) process.exit(1);
    } finally {
      db.close();
    }
  });

const daemon = program.command("daemon").description("Background indexer daemon");

daemon
  .command("start")
  .description("Start background daemon (multi-workspace, Unix socket RPC)")
  .argument("[path]", "Workspace to watch", ".")
  .option("--debounce <ms>", "Debounce ms", "150")
  .option("--json", "JSON output")
  .action(async (path: string, opts: { debounce: string; json?: boolean }) => {
    try {
      const status = await daemonStart(resolve(path), Number(opts.debounce));
      const out = opts.json
        ? JSON.stringify(status, null, 2)
        : `Daemon started (pid ${status.pid ?? "existing"})\n  Socket: ${status.socket}\n  Workspaces: ${status.workspaces?.join(", ") ?? path}\n  Log: ${status.logFile}`;
      console.log(out);
    } catch (e) {
      console.error(e instanceof Error ? e.message : String(e));
      process.exit(1);
    }
  });

daemon
  .command("run")
  .description("Run daemon in foreground (internal)")
  .option("--debounce <ms>", "Debounce ms", "150")
  .action(async (opts: { debounce: string }) => {
    await runDaemonForeground({ debounceMs: Number(opts.debounce) });
  });

daemon
  .command("stop")
  .description("Stop background daemon")
  .option("--json", "JSON output")
  .action(async (opts: { json?: boolean }) => {
    const status = await daemonStop();
    console.log(opts.json ? JSON.stringify(status, null, 2) : status.running ? "Stopped" : "Daemon was not running");
  });

daemon
  .command("status")
  .description("Daemon status")
  .option("--json", "JSON output")
  .action(async (opts: { json?: boolean }) => {
    const status = await daemonStatus();
    if (opts.json) {
      console.log(JSON.stringify(status, null, 2));
    } else if (status.running) {
      console.log(`Running (pid ${status.pid ?? "?"})`);
      console.log(`  Socket: ${status.socket}`);
      if (status.workspaces?.length) {
        for (const w of status.workspaces) console.log(`  - ${w}`);
      }
      console.log(`  Log: ${status.logFile}`);
    } else {
      console.log("Daemon not running");
    }
  });

const workspace = program.command("workspace").description("Manage registered workspaces");

workspace
  .command("list")
  .description("List workspaces in ~/.codemap/workspaces.json")
  .option("--json", "JSON output")
  .action(async (opts: { json?: boolean }) => {
    const local = listWorkspaces();
    if (opts.json) {
      if (await isDaemonReachable()) {
        const remote = await daemonCall<{ workspaces: typeof local }>("workspace.list");
        console.log(JSON.stringify(remote, null, 2));
      } else {
        console.log(JSON.stringify({ workspaces: local }, null, 2));
      }
      return;
    }
    for (const w of local) console.log(w.root);
  });

workspace
  .command("add")
  .description("Register workspace and start watching (if daemon running)")
  .argument("<path>", "Repository root")
  .option("--json", "JSON output")
  .action(async (path: string, opts: { json?: boolean }) => {
    const root = resolve(path);
    const entry = addWorkspace(root);
    if (await isDaemonReachable()) {
      await daemonCall("workspace.add", { root });
    }
    const out = opts.json ? JSON.stringify(entry, null, 2) : `Registered ${root}`;
    console.log(out);
  });

workspace
  .command("remove")
  .description("Unregister workspace and stop watching")
  .argument("<path>", "Repository root")
  .option("--json", "JSON output")
  .action(async (path: string, opts: { json?: boolean }) => {
    const root = resolve(path);
    if (await isDaemonReachable()) {
      await daemonCall("workspace.remove", { root });
    }
    const removed = removeWorkspace(root);
    const out = opts.json ? JSON.stringify({ removed, root }, null, 2) : removed ? `Removed ${root}` : `Not registered: ${root}`;
    console.log(out);
  });

program
  .command("mcp")
  .description("Start MCP server (stdio)")
  .action(async () => {
    const { startMcpServer } = await import("@codemap/mcp-server");
    await startMcpServer();
  });

program.parse();
