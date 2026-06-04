import { createServer, type Server, type Socket } from "node:net";
import { existsSync, mkdirSync, unlinkSync, appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { openDatabase } from "@codemap/storage";
import { watchWorkspace, WorkspaceService } from "@codemap/indexer";
import { formatResponse, parseLine, codemapHome, daemonLogFile, daemonMetaFile, daemonSocketFile } from "@codemap/daemon";
import {
  addWorkspace,
  listWorkspaces,
  loadRegistry,
  removeWorkspace,
} from "./workspace-registry.js";

interface WatchedWorkspace {
  root: string;
  stop: () => Promise<void>;
}

export interface DaemonServerOptions {
  socketPath?: string;
  debounceMs?: number;
}

export class DaemonServer {
  private server: Server | null = null;
  private readonly watched = new Map<string, WatchedWorkspace>();
  private readonly startedAt = new Date().toISOString();

  constructor(private readonly opts: DaemonServerOptions = {}) {}

  get socketPath(): string {
    return this.opts.socketPath ?? daemonSocketFile();
  }

  async start(): Promise<void> {
    mkdirSync(codemapHome(), { recursive: true });

    if (existsSync(this.socketPath)) {
      try {
        unlinkSync(this.socketPath);
      } catch {
        /* stale socket */
      }
    }

    for (const ws of loadRegistry().workspaces) {
      await this.startWatch(ws.root);
    }

    this.server = createServer((socket) => this.onConnection(socket));
    await new Promise<void>((resolve, reject) => {
      this.server!.on("error", reject);
      this.server!.listen(this.socketPath, () => resolve());
    });

    this.log(`Daemon listening on ${this.socketPath}`);
  }

  async stop(): Promise<void> {
    for (const [, w] of this.watched) {
      await w.stop();
    }
    this.watched.clear();

    await new Promise<void>((resolve) => {
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close(() => resolve());
    });
    this.server = null;

    if (existsSync(this.socketPath)) {
      try {
        unlinkSync(this.socketPath);
      } catch {
        /* ignore */
      }
    }
  }

  private onConnection(socket: Socket): void {
    let buf = "";
    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      let idx = buf.indexOf("\n");
      while (idx >= 0) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 1);
        idx = buf.indexOf("\n");
        void this.handleLine(socket, line);
      }
    });
  }

  private async handleLine(socket: Socket, line: string): Promise<void> {
    const req = parseLine(line);
    if (!req) return;

    const id = req.id ?? null;
    try {
      const result = await this.dispatch(req.method, req.params ?? {});
      socket.write(formatResponse(id, result));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      socket.write(formatResponse(id, undefined, { code: -32000, message }));
    }
  }

  private async dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case "ping":
        return { ok: true, startedAt: this.startedAt };

      case "daemon.status":
        return {
          startedAt: this.startedAt,
          socket: this.socketPath,
          workspaces: [...this.watched.keys()].map((root) => ({
            root,
            watching: true,
          })),
          registry: listWorkspaces(),
        };

      case "daemon.shutdown":
        setImmediate(() => {
          void this.stop().then(() => process.exit(0));
        });
        return { ok: true };

      case "workspace.list":
        return { workspaces: listWorkspaces() };

      case "workspace.add": {
        const root = resolve(String(params.root ?? ""));
        if (!root) throw new Error("params.root required");
        const entry = addWorkspace(root, params.name as string | undefined);
        await this.startWatch(root);
        return { workspace: entry, watching: true };
      }

      case "workspace.remove": {
        const root = resolve(String(params.root ?? ""));
        await this.stopWatch(root);
        const removed = removeWorkspace(root);
        return { removed, root };
      }

      case "workspace.status": {
        const root = resolve(String(params.root ?? ""));
        const db = await openDatabase(root);
        try {
          const ws = await db.workspaces.findByRoot(root);
          if (!ws) return { error: "NOT_INDEXED", root };
          const counts = await db.files.countByStatus(ws.id);
          const symbolCount = await db.symbols.count(ws.id);
          return {
            root,
            workspace: ws,
            filesTotal: counts.total,
            filesIndexed: counts.ok,
            symbolCount,
            watching: this.watched.has(root),
          };
        } finally {
          db.close();
        }
      }

      case "workspace.index": {
        const root = resolve(String(params.root ?? ""));
        const force = Boolean(params.force);
        const paths = Array.isArray(params.paths)
          ? (params.paths as unknown[]).map(String)
          : undefined;
        const svc = new WorkspaceService(root);
        try {
          await svc.init();
          const result =
            paths && paths.length > 0
              ? await svc.scanPaths(paths, { force })
              : await svc.fullScan({ force });
          if (!this.watched.has(root)) {
            await this.startWatch(root);
          }
          return { root, result };
        } finally {
          await svc.close();
        }
      }

      default:
        throw new Error(`Unknown method: ${method}`);
    }
  }

  private async startWatch(root: string): Promise<void> {
    const abs = resolve(root);
    if (this.watched.has(abs)) return;

    const debounceMs = this.opts.debounceMs ?? 150;
    const stop = await watchWorkspace(abs, {
      debounceMs,
      onEvent: (msg) => this.log(`[${abs}] ${msg}`),
    });
    this.watched.set(abs, { root: abs, stop });
    this.log(`Watching ${abs}`);
  }

  private async stopWatch(root: string): Promise<void> {
    const abs = resolve(root);
    const w = this.watched.get(abs);
    if (!w) return;
    await w.stop();
    this.watched.delete(abs);
    this.log(`Stopped watching ${abs}`);
  }

  private log(msg: string): void {
    const line = `[${new Date().toISOString()}] ${msg}\n`;
    try {
      appendFileSync(daemonLogFile(), line);
    } catch {
      /* ignore */
    }
  }
}

export async function runDaemonForeground(opts: DaemonServerOptions = {}): Promise<void> {
  const server = new DaemonServer(opts);
  await server.start();

  const shutdown = async () => {
    await server.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

export function writeDaemonMeta(pid: number, socket: string): void {
  mkdirSync(codemapHome(), { recursive: true });
  const meta = { pid, socket, startedAt: new Date().toISOString() };
  writeFileSync(daemonMetaFile(), JSON.stringify(meta, null, 2));
}
