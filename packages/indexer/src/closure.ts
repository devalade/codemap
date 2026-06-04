import type { CodeMapDatabase } from "@codemap/storage";

const DEFAULT_MAX_CLOSURE = 64;

export async function expandImpactClosure(
  db: CodeMapDatabase,
  workspaceId: string,
  changedPaths: Set<string>,
  maxFiles = DEFAULT_MAX_CLOSURE,
): Promise<Set<string>> {
  const closure = new Set(changedPaths);

  for (const path of changedPaths) {
    const file = await db.files.findByPath(workspaceId, path);
    if (!file) continue;

    const dependents = await db.imports.dependents(file.id, 3);
    for (const depPath of dependents) {
      closure.add(depPath);
      if (closure.size >= maxFiles) return closure;
    }
  }

  return closure;
}
