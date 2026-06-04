import { WorkspaceService, type ScanResult } from "@codemap/indexer";
import { triggerWorkspaceIndex } from "@codemap/daemon";

export interface LocalRefreshOptions {
  force?: boolean;
  paths?: string[];
  wait?: boolean;
}

export interface RefreshIndexOutcome {
  viaDaemon: boolean;
  started?: boolean;
  result?: ScanResult;
}

async function runLocalIndex(
  root: string,
  opts: LocalRefreshOptions,
): Promise<ScanResult> {
  const svc = new WorkspaceService(root);
  try {
    await svc.init();
    if (opts.paths?.length) {
      return svc.scanPaths(opts.paths, { force: opts.force });
    }
    return svc.fullScan({ force: opts.force });
  } finally {
    await svc.close();
  }
}

/** Re-index via daemon when available; otherwise run WorkspaceService in-process. */
export async function refreshWorkspaceIndex(
  root: string,
  opts: LocalRefreshOptions = {},
): Promise<RefreshIndexOutcome> {
  const wait = opts.wait !== false;
  const daemon = await triggerWorkspaceIndex(root, opts);

  if (daemon.viaDaemon) {
    return daemon;
  }

  if (!wait) {
    void runLocalIndex(root, opts).catch(() => {});
    return { viaDaemon: false, started: true };
  }

  const result = await runLocalIndex(root, opts);
  return { viaDaemon: false, result };
}
