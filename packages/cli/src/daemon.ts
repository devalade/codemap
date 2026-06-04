import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { daemonCall, isDaemonReachable } from "./daemon-client.js";
import {
  codemapHome,
  daemonLogFile,
  daemonMetaFile,
  daemonPidFile,
  daemonSocketFile,
} from "./codemap-home.js";
import { writeDaemonMeta } from "./daemon-server.js";
import { addWorkspace } from "./workspace-registry.js";

function cliEntry(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "cli.js");
}

export interface DaemonStatus {
  running: boolean;
  pid?: number;
  socket?: string;
  workspaces?: string[];
  logFile: string;
}

export async function daemonStart(workspace: string, debounceMs = 150): Promise<DaemonStatus> {
  mkdirSync(codemapHome(), { recursive: true });
  const root = resolve(workspace);
  addWorkspace(root);

  if (await isDaemonReachable()) {
    await daemonCall("workspace.add", { root });
    const status = await daemonCall<{ workspaces: { root: string }[] }>("daemon.status");
    return {
      running: true,
      socket: daemonSocketFile(),
      workspaces: status.workspaces?.map((w) => w.root) ?? [root],
      logFile: daemonLogFile(),
    };
  }

  if (existsSync(daemonPidFile())) {
    const meta = readDaemonPidMeta();
    if (meta?.pid) {
      try {
        process.kill(meta.pid, 0);
        await daemonCall("workspace.add", { root });
        return {
          running: true,
          pid: meta.pid,
          socket: meta.socket ?? daemonSocketFile(),
          logFile: daemonLogFile(),
        };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
        cleanupStaleDaemon();
      }
    }
  }

  const logFd = openSync(daemonLogFile(), "a");
  const child = spawn(
    process.execPath,
    [cliEntry(), "daemon", "run", "--debounce", String(debounceMs)],
    {
      detached: true,
      stdio: ["ignore", logFd, logFd],
    },
  );
  child.unref();

  writeFileSync(daemonPidFile(), String(child.pid));
  writeDaemonMeta(child.pid!, daemonSocketFile());

  await waitForSocket(8_000);
  await daemonCall("workspace.add", { root });

  return {
    running: true,
    pid: child.pid,
    socket: daemonSocketFile(),
    workspaces: [root],
    logFile: daemonLogFile(),
  };
}

export async function daemonStop(): Promise<DaemonStatus> {
  if (await isDaemonReachable()) {
    try {
      await daemonCall("daemon.shutdown", {});
    } catch {
      /* process may exit before response */
    }
  }

  const meta = readDaemonPidMeta();
  if (meta?.pid) {
    try {
      process.kill(meta.pid, "SIGTERM");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
    }
  }
  cleanupStaleDaemon();
  return { running: false, logFile: daemonLogFile() };
}

export async function daemonStatus(): Promise<DaemonStatus> {
  if (await isDaemonReachable()) {
    try {
      const remote = await daemonCall<{
        socket: string;
        workspaces: { root: string }[];
      }>("daemon.status");
      const meta = readDaemonPidMeta();
      return {
        running: true,
        pid: meta?.pid,
        socket: remote.socket,
        workspaces: remote.workspaces?.map((w) => w.root),
        logFile: daemonLogFile(),
      };
    } catch {
      /* fall through */
    }
  }

  const meta = readDaemonPidMeta();
  if (meta?.pid) {
    try {
      process.kill(meta.pid, 0);
      return {
        running: true,
        pid: meta.pid,
        socket: meta.socket,
        logFile: daemonLogFile(),
      };
    } catch {
      cleanupStaleDaemon();
    }
  }

  return { running: false, logFile: daemonLogFile() };
}

function readDaemonPidMeta(): { pid?: number; socket?: string } | null {
  if (!existsSync(daemonPidFile())) return null;
  const raw = readFileSync(daemonPidFile(), "utf8").trim();
  try {
    const parsed = JSON.parse(raw) as { pid: number; socket?: string };
    return parsed;
  } catch {
    const pid = Number(raw);
    return Number.isFinite(pid) ? { pid } : null;
  }
}

function cleanupStaleDaemon(): void {
  if (existsSync(daemonPidFile())) unlinkSync(daemonPidFile());
  if (existsSync(daemonMetaFile())) unlinkSync(daemonMetaFile());
  if (existsSync(daemonSocketFile())) {
    try {
      unlinkSync(daemonSocketFile());
    } catch {
      /* ignore */
    }
  }
}

async function waitForSocket(ms: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await isDaemonReachable()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Daemon failed to start (socket not ready)");
}
