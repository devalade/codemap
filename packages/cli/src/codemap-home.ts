import { homedir } from "node:os";
import { join } from "node:path";

/** Override for tests: absolute path to ~/.codemap equivalent */
export function codemapHome(): string {
  return process.env.CODEMAP_HOME ?? join(homedir(), ".codemap");
}

export function daemonPidFile(): string {
  return join(codemapHome(), "daemon.pid");
}

export function daemonMetaFile(): string {
  return join(codemapHome(), "daemon.json");
}

export function daemonLogFile(): string {
  return join(codemapHome(), "daemon.log");
}

export function daemonSocketFile(): string {
  return join(codemapHome(), "daemon.sock");
}

export function workspacesRegistryFile(): string {
  return join(codemapHome(), "workspaces.json");
}
