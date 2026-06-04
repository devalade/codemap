import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  deleteAgentSymbolSummary,
  getAgentSymbolSummary,
  getTaskContext,
  setAgentSymbolSummary,
} from "@codemap/context";
import { fetchDaemonWorkspaceStatus } from "@codemap/daemon";
import { hybridSymbolSearch } from "@codemap/embeddings";
import { refreshWorkspaceIndex } from "./refresh-index.js";
import type { CodeMapDatabase } from "@codemap/storage";
import { runWithWorkspace } from "./workspace-session.js";

function textResult(data: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

async function resolveSymbol(
  db: CodeMapDatabase,
  workspaceId: string,
  name: string,
  file?: string,
) {
  const byQname = await db.symbols.findByQualifiedName(workspaceId, name);
  if (byQname) return byQname;
  const matches = await db.symbols.findByName(workspaceId, name, file);
  if (matches.length === 1) return matches[0]!;
  return null;
}

export async function startMcpServer(): Promise<void> {
  const server = new McpServer({
    name: "codemap",
    version: "0.8.0",
  });

  server.registerTool(
    "codemap_status",
    {
      description: "Indexing status for the CodeMap workspace (Turso/libSQL).",
      inputSchema: { workspace: z.string().optional() },
    },
    async ({ workspace: wsArg }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const remote = await fetchDaemonWorkspaceStatus(root);
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) {
          return textResult(
            {
              error: "NOT_INDEXED",
              message: "Run: codemap init && codemap index (or: codemap daemon start .)",
              daemon: session.daemon,
            },
            true,
          );
        }
        const counts = await db.files.countByStatus(ws.id);
        const symbolCount = await db.symbols.count(ws.id);
        return textResult({
          workspace: ws,
          dbUrl: db.url,
          daemon: session.daemon,
          filesTotal: counts.total,
          filesIndexed: counts.ok,
          filesPending: counts.pending,
          filesError: counts.error,
          symbolCount,
          ...(remote && !remote.error ? { daemonWorkspace: remote } : {}),
        });
      });
    },
  );

  server.registerTool(
    "get_task_context",
    {
      description: "Primary context retrieval for a coding task. Returns ranked files, symbols, and dependency graph slice.",
      inputSchema: {
        task: z.string(),
        workspace: z.string().optional(),
        max_files: z.number().optional().default(12),
        max_symbols: z.number().optional().default(30),
        include_snippets: z.boolean().optional().default(true),
        include_summaries: z
          .boolean()
          .optional()
          .default(false)
          .describe("Include agent-written summaries stored via set_symbol_summary"),
        token_budget: z
          .number()
          .optional()
          .describe("Soft limit for estimated response tokens (default from config)"),
        max_snippet_lines: z.number().optional().default(40),
      },
    },
    async ({
      task,
      workspace: wsArg,
      max_files,
      max_symbols,
      include_snippets,
      include_summaries,
      token_budget,
      max_snippet_lines,
    }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        const result = await getTaskContext(db, root, ws.id, task, {
          maxFiles: max_files,
          maxSymbols: max_symbols,
          includeSnippets: include_snippets,
          includeSummaries: include_summaries,
          tokenBudget: token_budget,
          maxSnippetLines: max_snippet_lines,
        });
        return textResult({ daemon: session.daemon, ...result });
      });
    },
  );

  server.registerTool(
    "search_code",
    {
      description:
        "Search symbols (FTS + optional semantic embeddings) and file paths. Use mode=hybrid when embeddings are indexed.",
      inputSchema: {
        query: z.string(),
        workspace: z.string().optional(),
        limit: z.number().optional().default(20),
        mode: z
          .enum(["lexical", "semantic", "hybrid"])
          .optional()
          .default("hybrid")
          .describe("lexical=FTS only; semantic=vector similarity; hybrid=merge both"),
      },
    },
    async ({ query, workspace: wsArg, limit, mode }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        const { hits, mode: usedMode, embeddingsAvailable } = await hybridSymbolSearch(
          db,
          root,
          ws.id,
          query,
          limit,
          mode,
        );
        const pathHits = (await db.files.listPaths(ws.id))
          .filter((p) => p.toLowerCase().includes(query.toLowerCase()))
          .slice(0, limit)
          .map((path) => ({ path, match: "path" }));
        return textResult({
          symbols: hits,
          paths: pathHits,
          searchMode: usedMode,
          embeddingsAvailable,
          daemon: session.daemon,
        });
      });
    },
  );

  server.registerTool(
    "get_symbol",
    {
      description: "Resolve a symbol by name or qualified name.",
      inputSchema: {
        name: z.string(),
        workspace: z.string().optional(),
        file: z.string().optional(),
        include_summary: z
          .boolean()
          .optional()
          .default(true)
          .describe("Attach agent-written summary if present"),
      },
    },
    async ({ name, workspace: wsArg, file, include_summary }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        let symbol = await resolveSymbol(db, ws.id, name, file);
        if (!symbol) {
          const matches = await db.symbols.findByName(ws.id, name, file);
          if (matches.length === 0) return textResult({ error: "SYMBOL_NOT_FOUND", name }, true);
          if (matches.length > 1 && !file) {
            return textResult({ error: "AMBIGUOUS_SYMBOL", candidates: matches }, true);
          }
          symbol = matches[0]!;
        }
        const summary =
          include_summary ? await getAgentSymbolSummary(db, root, symbol) : undefined;
        return textResult({ symbol, summary: summary ?? null });
      });
    },
  );

  server.registerTool(
    "set_symbol_summary",
    {
      description:
        "Store an agent-written summary for a symbol. CodeMap never generates summaries; the agent writes them after reading code.",
      inputSchema: {
        name: z.string().describe("Symbol name or qualified name"),
        summary: z.string().describe("Summary text written by the agent"),
        workspace: z.string().optional(),
        file: z.string().optional().describe("Disambiguate when multiple symbols share a name"),
        content_hash: z
          .string()
          .optional()
          .describe("Anchor hash at write time; defaults to symbol source anchor"),
        source: z.string().optional().default("agent"),
      },
    },
    async ({ name, summary, workspace: wsArg, file, content_hash, source }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        let symbol = await resolveSymbol(db, ws.id, name, file);
        if (!symbol) {
          const matches = await db.symbols.findByName(ws.id, name, file);
          if (matches.length === 0) return textResult({ error: "SYMBOL_NOT_FOUND", name }, true);
          if (matches.length > 1 && !file) {
            return textResult({ error: "AMBIGUOUS_SYMBOL", candidates: matches }, true);
          }
          symbol = matches[0]!;
        }
        const stored = await setAgentSymbolSummary(db, root, symbol, summary, {
          contentHash: content_hash,
          source,
        });
        return textResult({ symbolId: symbol.id, summary: stored });
      });
    },
  );

  server.registerTool(
    "delete_symbol_summary",
    {
      description: "Remove an agent-written summary for a symbol.",
      inputSchema: {
        name: z.string(),
        workspace: z.string().optional(),
        file: z.string().optional(),
      },
    },
    async ({ name, workspace: wsArg, file }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        const symbol = await resolveSymbol(db, ws.id, name, file);
        if (!symbol) return textResult({ error: "SYMBOL_NOT_FOUND", name }, true);
        const deleted = await deleteAgentSymbolSummary(db, symbol.id);
        return textResult({ deleted, symbolId: symbol.id });
      });
    },
  );

  server.registerTool(
    "get_definition",
    {
      description: "Get definition location for a symbol by qualified name.",
      inputSchema: {
        symbol: z.string(),
        workspace: z.string().optional(),
      },
    },
    async ({ symbol, workspace: wsArg }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        const found = await db.symbols.findByQualifiedName(ws.id, symbol);
        if (!found) {
          const matches = await db.symbols.findByName(ws.id, symbol);
          if (matches.length === 1) return textResult({ definition: matches[0] });
          return textResult({ error: "SYMBOL_NOT_FOUND", symbol }, true);
        }
        return textResult({ definition: found });
      });
    },
  );

  server.registerTool(
    "get_references",
    {
      description: "List files that import or depend on the file containing a symbol (MVP: dependency-based).",
      inputSchema: {
        symbol: z.string(),
        workspace: z.string().optional(),
        limit: z.number().optional().default(50),
      },
    },
    async ({ symbol, workspace: wsArg, limit }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        const found =
          (await db.symbols.findByQualifiedName(ws.id, symbol)) ??
          (await db.symbols.findByName(ws.id, symbol))[0];
        if (!found) return textResult({ error: "SYMBOL_NOT_FOUND" }, true);
        const dependents = await db.imports.dependents(found.fileId, 2);
        return textResult({
          symbol: found.qualifiedName,
          file: found.filePath,
          dependentFiles: dependents.slice(0, limit),
          note: "MVP returns file-level dependents via import graph",
        });
      });
    },
  );

  server.registerTool(
    "get_related_files",
    {
      description: "Files related by import dependency graph.",
      inputSchema: {
        path: z.string(),
        workspace: z.string().optional(),
        depth: z.number().optional().default(2),
        direction: z.enum(["dependencies", "dependents", "both"]).optional().default("both"),
      },
    },
    async ({ path, workspace: wsArg, depth, direction }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        const file = await db.files.findByPath(ws.id, path);
        if (!file) return textResult({ error: "FILE_NOT_FOUND", path }, true);
        const deps =
          direction === "dependents"
            ? []
            : await db.imports.dependencies(file.id, depth ?? 2);
        const dependents =
          direction === "dependencies"
            ? []
            : await db.imports.dependents(file.id, depth ?? 2);
        return textResult({ path, dependencies: deps, dependents });
      });
    },
  );

  server.registerTool(
    "get_call_hierarchy",
    {
      description: "Call hierarchy for a symbol (callers and callees up to depth).",
      inputSchema: {
        symbol: z.string(),
        workspace: z.string().optional(),
        direction: z.enum(["incoming", "outgoing", "both"]).optional().default("both"),
        depth: z.number().optional().default(3),
      },
    },
    async ({ symbol, workspace: wsArg, direction, depth }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        const found = await resolveSymbol(db, ws.id, symbol);
        if (!found) return textResult({ error: "SYMBOL_NOT_FOUND", symbol }, true);

        const callerIds =
          direction === "outgoing" ? [] : await db.graph.callers(found.id, depth ?? 3);
        const calleeIds =
          direction === "incoming" ? [] : await db.graph.callees(found.id, depth ?? 3);

        const related = await db.symbols.findByIds([found.id, ...callerIds, ...calleeIds]);
        return textResult({
          root: found,
          callers: related.filter((s) => callerIds.includes(s.id)),
          callees: related.filter((s) => calleeIds.includes(s.id)),
        });
      });
    },
  );

  server.registerTool(
    "find_implementation",
    {
      description: "Find symbols that implement an interface (or extend a class).",
      inputSchema: {
        symbol: z.string(),
        workspace: z.string().optional(),
        limit: z.number().optional().default(25),
      },
    },
    async ({ symbol, workspace: wsArg, limit }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        const found = await resolveSymbol(db, ws.id, symbol);
        if (!found) return textResult({ error: "SYMBOL_NOT_FOUND", symbol }, true);

        const implIds = await db.graph.implementations(found.id);
        const impls = (await db.symbols.findByIds(implIds)).slice(0, limit);
        return textResult({
          interface: found,
          implementations: impls,
          count: implIds.length,
        });
      });
    },
  );

  server.registerTool(
    "refresh_index",
    {
      description:
        "Trigger a full or partial re-index. Uses the CodeMap daemon when running; otherwise indexes in-process. Set wait=false to return immediately while indexing continues.",
      inputSchema: {
        workspace: z.string().optional(),
        paths: z
          .array(z.string())
          .optional()
          .describe("Repository-relative paths to re-index; omit for full workspace scan"),
        force: z.boolean().optional().default(false),
        wait: z.boolean().optional().default(false),
      },
    },
    async ({ workspace: wsArg, paths, force, wait }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) {
          return textResult(
            {
              error: "NOT_INDEXED",
              message: "Run: codemap init && codemap index (or: codemap daemon start .)",
              daemon: session.daemon,
            },
            true,
          );
        }

        const outcome = await refreshWorkspaceIndex(root, { paths, force, wait });
        return textResult({
          workspace: root,
          daemon: session.daemon,
          ...outcome,
        });
      });
    },
  );

  server.registerTool(
    "find_dependents",
    {
      description: "Symbols and relations that depend on this symbol (callers + implementors).",
      inputSchema: {
        symbol: z.string(),
        workspace: z.string().optional(),
        depth: z.number().optional().default(3),
        limit: z.number().optional().default(50),
      },
    },
    async ({ symbol, workspace: wsArg, depth, limit }) => {
      return runWithWorkspace(wsArg, async ({ root, db, session }) => {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) return textResult({ error: "NOT_INDEXED", daemon: session.daemon }, true);
        const found = await resolveSymbol(db, ws.id, symbol);
        if (!found) return textResult({ error: "SYMBOL_NOT_FOUND", symbol }, true);

        const depIds = await db.graph.findDependents(found.id, depth ?? 3);
        const dependents = (await db.symbols.findByIds(depIds)).slice(0, limit);
        return textResult({ symbol: found, dependents, total: depIds.length });
      });
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
