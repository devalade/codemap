import { createClient, type Client } from "@libsql/client";
import { defaultDbUrl, type TursoConnectionConfig } from "@codemap/core";

export interface TursoDbOptions extends TursoConnectionConfig {
  /** Create parent directories for file: URLs */
  ensureDir?: boolean;
}

export function createTursoClient(options: TursoDbOptions): Client {
  const { url, authToken, syncUrl, syncToken, syncIntervalMs } = options;

  if (syncUrl) {
    return createClient({
      url,
      authToken: authToken ?? syncToken,
      syncUrl,
      syncInterval: syncIntervalMs ?? 60_000,
    });
  }

  return createClient({
    url,
    ...(authToken ? { authToken } : {}),
  });
}

export function resolveDbConfig(
  rootPath: string,
  overrides?: Partial<TursoConnectionConfig>,
): TursoConnectionConfig {
  const envUrl = process.env.CODEMAP_DB_URL ?? process.env.TURSO_DATABASE_URL;
  const envToken = process.env.CODEMAP_DB_AUTH_TOKEN ?? process.env.TURSO_AUTH_TOKEN;
  const syncUrl = process.env.CODEMAP_DB_SYNC_URL;
  const syncToken = process.env.CODEMAP_DB_SYNC_TOKEN ?? envToken;

  if (overrides?.url || envUrl) {
    return {
      url: overrides?.url ?? envUrl!,
      authToken: overrides?.authToken ?? envToken,
      syncUrl: overrides?.syncUrl ?? syncUrl,
      syncToken: overrides?.syncToken ?? syncToken,
      syncIntervalMs: overrides?.syncIntervalMs,
    };
  }

  return {
    url: defaultDbUrl(rootPath),
    syncUrl: syncUrl,
    syncToken: syncToken,
  };
}
