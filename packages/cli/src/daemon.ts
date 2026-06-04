import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CODEMAP_HOME = join(homedir(), ".codemap");
const PID_FILE = join(CODEMAP_HOME, "daemon.pid");
const LOG_FILE = join(CODEMAP_HOME, "daemon.log");

function cliEntry(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "cli.js");
}

export interface DaemonStatus {
  running: boolean;
  pid?: number;
  workspace?: string;
  logFile: string;
}

export function daemonStart(workspace: string, debounceMs = 150): DaemonStatus {
  mkdirSync(CODEMAP_HOME, { recursive: true });

  if (existsSync(PID_FILE)) {
    const existing = Number(readFileSync(PID_FILE, "utf8"));
    try {
      process.kill(existing, 0);
      throw new Error(`Daemon already running (pid ${existing})`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
      unlinkSync(PID_FILE);
    }
  }

  const root = resolve(workspace);
  const logFd = openLogAppend();
  const child = spawn(
    process.execPath,
    [cliEntry(), "watch", root, "--debounce", String(debounceMs)],
    {
      detached: true,
      stdio: ["ignore", logFd, logFd],
      env: { ...process.env, CODEMAP_WORKSPACE: root },
    },
  );
  child.unref();

  writeFileSync(PID_FILE, JSON.stringify({ pid: child.pid, workspace: root }, null, 2));

  return { running: true, pid: child.pid, workspace: root, logFile: LOG_FILE };
}

export function daemonStop(): DaemonStatus {
  if (!existsSync(PID_FILE)) {
    return { running: false, logFile: LOG_FILE };
  }

  const meta = JSON.parse(readFileSync(PID_FILE, "utf8")) as { pid: number; workspace?: string };
  try {
    process.kill(meta.pid, "SIGTERM");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
  }
  unlinkSync(PID_FILE);
  return { running: false, workspace: meta.workspace, logFile: LOG_FILE };
}

export function daemonStatus(): DaemonStatus {
  if (!existsSync(PID_FILE)) {
    return { running: false, logFile: LOG_FILE };
  }
  const meta = JSON.parse(readFileSync(PID_FILE, "utf8")) as { pid: number; workspace?: string };
  try {
    process.kill(meta.pid, 0);
    return { running: true, pid: meta.pid, workspace: meta.workspace, logFile: LOG_FILE };
  } catch {
    unlinkSync(PID_FILE);
    return { running: false, logFile: LOG_FILE };
  }
}

function openLogAppend(): number {
  return openSync(LOG_FILE, "a");
}
