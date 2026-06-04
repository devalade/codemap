import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { codemapHome, workspacesRegistryFile } from "./codemap-home.js";

export interface RegisteredWorkspace {
  root: string;
  name?: string;
  addedAt: string;
}

export interface WorkspaceRegistry {
  version: 1;
  workspaces: RegisteredWorkspace[];
}

function emptyRegistry(): WorkspaceRegistry {
  return { version: 1, workspaces: [] };
}

export function loadRegistry(): WorkspaceRegistry {
  const path = workspacesRegistryFile();
  if (!existsSync(path)) return emptyRegistry();
  try {
    const data = JSON.parse(readFileSync(path, "utf8")) as WorkspaceRegistry;
    if (data.version !== 1 || !Array.isArray(data.workspaces)) return emptyRegistry();
    return data;
  } catch {
    return emptyRegistry();
  }
}

export function saveRegistry(reg: WorkspaceRegistry): void {
  mkdirSync(codemapHome(), { recursive: true });
  writeFileSync(workspacesRegistryFile(), JSON.stringify(reg, null, 2));
}

export function addWorkspace(root: string, name?: string): RegisteredWorkspace {
  const abs = resolve(root);
  const reg = loadRegistry();
  const existing = reg.workspaces.find((w) => w.root === abs);
  if (existing) return existing;

  const entry: RegisteredWorkspace = {
    root: abs,
    name,
    addedAt: new Date().toISOString(),
  };
  reg.workspaces.push(entry);
  saveRegistry(reg);
  return entry;
}

export function removeWorkspace(root: string): boolean {
  const abs = resolve(root);
  const reg = loadRegistry();
  const before = reg.workspaces.length;
  reg.workspaces = reg.workspaces.filter((w) => w.root !== abs);
  if (reg.workspaces.length === before) return false;
  saveRegistry(reg);
  return true;
}

export function listWorkspaces(): RegisteredWorkspace[] {
  return loadRegistry().workspaces;
}
