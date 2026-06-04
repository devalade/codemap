import path from "node:path";

export const CODEMAP_DIR = ".codemap";
export const DEFAULT_DB_FILE = "index.db";
export const CONFIG_FILE = "config.toml";

export function codemapDir(rootPath: string): string {
  return path.join(rootPath, CODEMAP_DIR);
}

export function defaultDbPath(rootPath: string): string {
  return path.join(codemapDir(rootPath), DEFAULT_DB_FILE);
}

export function defaultDbUrl(rootPath: string): string {
  return `file:${defaultDbPath(rootPath)}`;
}

/** POSIX-relative path from workspace root */
export function relativePath(rootPath: string, absolutePath: string): string {
  return path.relative(rootPath, absolutePath).split(path.sep).join("/");
}

export function resolveWorkspaceFile(rootPath: string, relPath: string): string {
  return path.resolve(rootPath, relPath);
}
