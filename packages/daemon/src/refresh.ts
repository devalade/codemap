import { resolve } from "node:path";
import type { ScanResult } from "@codemap/indexer";
import { daemonCall, daemonEnabled, isDaemonReachable } from "./client.js";

export interface RefreshIndexOptions {
  force?: boolean;
  paths?: string[];
  /** When false, return immediately after queueing (daemon or local background). */
  wait?: boolean;
}

export interface RefreshIndexResult {
  viaDaemon: boolean;
  started?: boolean;
  result?: ScanResult;
}

async function runDaemonIndex(
  root: string,
  opts: RefreshIndexOptions,
): Promise<ScanResult> {
  const res = await daemonCall<{ root: string; result: ScanResult }>(
    "workspace.index",
    {
      root,
      force: opts.force ?? false,
      ...(opts.paths?.length ? { paths: opts.paths } : {}),
    },
    undefined,
    600_000,
  );
  return res.result;
}

/** Trigger a full or partial re-index via daemon RPC, or signal that local indexing is required. */
export async function triggerWorkspaceIndex(
  rootPath: string,
  opts: RefreshIndexOptions = {},
): Promise<RefreshIndexResult> {
  const root = resolve(rootPath);
  const wait = opts.wait !== false;

  if (!daemonEnabled() || !(await isDaemonReachable())) {
    return { viaDaemon: false };
  }

  if (!wait) {
    void runDaemonIndex(root, opts).catch(() => {});
    return { viaDaemon: true, started: true };
  }

  const result = await runDaemonIndex(root, opts);
  return { viaDaemon: true, result };
}
