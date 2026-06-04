import { resolve } from "node:path";
import { daemonCall, daemonEnabled, isDaemonReachable } from "./client.js";

export interface DaemonWorkspaceStatus {
  root: string;
  watching?: boolean;
  workspace?: { status: string; rootPath: string };
  filesTotal?: number;
  filesIndexed?: number;
  symbolCount?: number;
  error?: string;
}

export interface EnsureDaemonResult {
  viaDaemon: boolean;
  root: string;
}

/** Register workspace with running daemon so it stays incrementally indexed. */
export async function ensureDaemonWorkspace(rootPath: string): Promise<EnsureDaemonResult> {
  const root = resolve(rootPath);
  if (!daemonEnabled()) return { viaDaemon: false, root };

  if (!(await isDaemonReachable())) {
    return { viaDaemon: false, root };
  }

  try {
    await daemonCall("workspace.add", { root });
    return { viaDaemon: true, root };
  } catch {
    return { viaDaemon: false, root };
  }
}

export async function fetchDaemonWorkspaceStatus(
  rootPath: string,
): Promise<DaemonWorkspaceStatus | null> {
  const root = resolve(rootPath);
  if (!daemonEnabled() || !(await isDaemonReachable())) return null;

  try {
    return await daemonCall<DaemonWorkspaceStatus>("workspace.status", { root });
  } catch {
    return null;
  }
}
