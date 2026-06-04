import { resolve } from "node:path";
import {
  ensureDaemonWorkspace,
  fetchDaemonWorkspaceStatus,
  isDaemonReachable,
} from "@codemap/daemon";
import { openDatabase } from "@codemap/storage";

export function resolveWorkspace(wsArg?: string): string {
  if (wsArg) return resolve(wsArg);
  const fromEnv = process.env.CODEMAP_WORKSPACE;
  if (fromEnv) return resolve(fromEnv);
  return resolve(process.cwd());
}

export interface WorkspaceSession {
  root: string;
  daemon: { connected: boolean; watching: boolean };
}

/** Ensure daemon watches this workspace; always safe to call before DB reads. */
export async function openWorkspaceSession(wsArg?: string): Promise<WorkspaceSession> {
  const root = resolveWorkspace(wsArg);
  const ensured = await ensureDaemonWorkspace(root);
  const remote = await fetchDaemonWorkspaceStatus(root);
  return {
    root,
    daemon: {
      connected: await isDaemonReachable(),
      watching: ensured.viaDaemon || remote?.watching === true,
    },
  };
}

export async function withDatabase<T>(
  root: string,
  fn: (db: Awaited<ReturnType<typeof openDatabase>>) => Promise<T>,
): Promise<T> {
  const db = await openDatabase(root);
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

export async function runWithWorkspace<T>(
  wsArg: string | undefined,
  fn: (ctx: {
    root: string;
    db: Awaited<ReturnType<typeof openDatabase>>;
    session: WorkspaceSession;
  }) => Promise<T>,
): Promise<T> {
  const session = await openWorkspaceSession(wsArg);
  return withDatabase(session.root, (db) => fn({ root: session.root, db, session }));
}
