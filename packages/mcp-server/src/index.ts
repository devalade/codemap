import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { resolve } from "node:path";
import { openDatabase } from "@codemap/storage";
import { workspaceId } from "@codemap/core";

function resolveWorkspace(): string {
  const fromEnv = process.env.CODEMAP_WORKSPACE;
  if (fromEnv) return resolve(fromEnv);
  return resolve(process.cwd());
}

export async function startMcpServer(): Promise<void> {
  const server = new McpServer({
    name: "codemap",
    version: "0.1.0",
  });

  server.registerTool(
    "codemap_status",
    {
      description: "Indexing status for the CodeMap workspace (Turso/libSQL).",
      inputSchema: {
        workspace: z.string().optional().describe("Repository root path"),
      },
    },
    async ({ workspace: wsArg }) => {
      const root = wsArg ? resolve(wsArg) : resolveWorkspace();
      const db = await openDatabase(root);
      try {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) {
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({ error: "NOT_INDEXED", message: "Run: codemap init && codemap index" }),
              },
            ],
            isError: true,
          };
        }
        const counts = await db.files.countByStatus(ws.id);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                workspace: ws,
                dbUrl: db.url,
                filesTotal: counts.total,
                filesIndexed: counts.ok,
                filesPending: counts.pending,
                filesError: counts.error,
              }),
            },
          ],
        };
      } finally {
        db.close();
      }
    },
  );

  server.registerTool(
    "get_task_context",
    {
      description:
        "Primary context retrieval for a coding task. Returns relevant files and metadata from the Turso index.",
      inputSchema: {
        task: z.string().describe("What the agent is trying to accomplish"),
        workspace: z.string().optional(),
        max_files: z.number().optional().default(12),
      },
    },
    async ({ task, workspace: wsArg, max_files: maxFiles }) => {
      const root = wsArg ? resolve(wsArg) : resolveWorkspace();
      const db = await openDatabase(root);
      try {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) {
          return {
            content: [{ type: "text" as const, text: JSON.stringify({ error: "NOT_INDEXED" }) }],
            isError: true,
          };
        }

        const tokens = task
          .toLowerCase()
          .split(/[^a-z0-9_./-]+/)
          .filter((t) => t.length > 2);

        const paths = await db.files.listPaths(ws.id);
        const scored = paths
          .map((p) => {
            const lower = p.toLowerCase();
            let score = 0;
            for (const t of tokens) {
              if (lower.includes(t)) score += 1;
            }
            return { path: p, score };
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, maxFiles);

        if (scored.length === 0) {
          const fallback = paths.slice(0, Math.min(maxFiles, 8)).map((p) => ({ path: p, score: 0, reason: "no keyword match" }));
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({
                  task,
                  workspace: { root, status: ws.status, graphVersion: 0 },
                  files: fallback,
                  symbols: [],
                  warnings: [{ code: "BROAD_CONTEXT", message: "No keyword matches; returning sample paths" }],
                  meta: { indexAgeMs: 0 },
                }),
              },
            ],
          };
        }

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                task,
                workspace: { root, status: ws.status, graphVersion: 0 },
                files: scored.map((f) => ({
                  path: f.path,
                  score: f.score / Math.max(tokens.length, 1),
                  reason: `path matches task tokens`,
                })),
                symbols: [],
                patterns: [],
                graph: { nodes: [], edges: [], truncated: true },
                warnings: [],
                meta: { workspaceId: workspaceId(root) },
              }),
            },
          ],
        };
      } finally {
        db.close();
      }
    },
  );

  server.registerTool(
    "search_code",
    {
      description: "Search indexed file paths by query string.",
      inputSchema: {
        query: z.string(),
        workspace: z.string().optional(),
        limit: z.number().optional().default(20),
      },
    },
    async ({ query, workspace: wsArg, limit }) => {
      const root = wsArg ? resolve(wsArg) : resolveWorkspace();
      const db = await openDatabase(root);
      try {
        const ws = await db.workspaces.findByRoot(root);
        if (!ws) {
          return { content: [{ type: "text" as const, text: "[]" }], isError: true };
        }
        const q = query.toLowerCase();
        const hits = (await db.files.listPaths(ws.id))
          .filter((p) => p.toLowerCase().includes(q))
          .slice(0, limit)
          .map((path) => ({ path, match: "path" }));
        return { content: [{ type: "text" as const, text: JSON.stringify({ hits }) }] };
      } finally {
        db.close();
      }
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
