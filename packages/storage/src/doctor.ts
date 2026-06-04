import type { CodeMapDatabase } from "./db.js";

export interface DoctorReport {
  ok: boolean;
  schemaVersion: number;
  issues: { code: string; message: string; count?: number }[];
  repairs: string[];
}

export async function runDoctor(
  db: CodeMapDatabase,
  workspaceId: string,
  repair: boolean,
): Promise<DoctorReport> {
  const issues: DoctorReport["issues"] = [];
  const repairs: string[] = [];

  const migrations = await db.client.execute(
    "SELECT MAX(version) as v FROM schema_migrations",
  );
  const schemaVersion = Number(migrations.rows[0]?.v ?? 0);

  const orphanSymbols = await db.client.execute({
    sql: `SELECT COUNT(*) as c FROM symbols s
          LEFT JOIN files f ON f.id = s.file_id
          WHERE s.workspace_id = ? AND f.id IS NULL`,
    args: [workspaceId],
  });
  const orphanCount = Number(orphanSymbols.rows[0]?.c ?? 0);
  if (orphanCount > 0) {
    issues.push({ code: "ORPHAN_SYMBOLS", message: "Symbols without files", count: orphanCount });
    if (repair) {
      await db.client.execute({
        sql: `DELETE FROM symbols WHERE workspace_id = ? AND file_id NOT IN (
          SELECT id FROM files WHERE workspace_id = ?
        )`,
        args: [workspaceId, workspaceId],
      });
      repairs.push(`Removed ${orphanCount} orphan symbols`);
    }
  }

  const orphanDeps = await db.client.execute({
    sql: `SELECT COUNT(*) as c FROM file_dependencies fd
          LEFT JOIN files f ON f.id = fd.from_file_id
          WHERE fd.workspace_id = ? AND f.id IS NULL`,
    args: [workspaceId],
  });
  const depOrphans = Number(orphanDeps.rows[0]?.c ?? 0);
  if (depOrphans > 0) {
    issues.push({ code: "ORPHAN_DEPS", message: "Dependencies without source file", count: depOrphans });
    if (repair) {
      await db.client.execute({
        sql: `DELETE FROM file_dependencies WHERE workspace_id = ? AND from_file_id NOT IN (
          SELECT id FROM files WHERE workspace_id = ?
        )`,
        args: [workspaceId, workspaceId],
      });
      repairs.push(`Removed ${depOrphans} orphan dependencies`);
    }
  }

  if (repair) {
    await rebuildSymbolFts(db, workspaceId);
    repairs.push("Rebuilt symbol FTS index");
  }

  const ftsCheck = await db.client.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='symbol_fts'",
  );
  if (ftsCheck.rows.length === 0) {
    issues.push({ code: "MISSING_FTS", message: "symbol_fts table missing — run migrations" });
  }

  return {
    ok: issues.length === 0,
    schemaVersion,
    issues,
    repairs,
  };
}

async function rebuildSymbolFts(db: CodeMapDatabase, workspaceId: string): Promise<void> {
  try {
    await db.client.execute("DELETE FROM symbol_fts");
  } catch {
    return;
  }

  const symbols = await db.client.execute({
    sql: `SELECT id, qualified_name, name, signature FROM symbols WHERE workspace_id = ?`,
    args: [workspaceId],
  });

  for (const row of symbols.rows) {
    await db.client.execute({
      sql: `INSERT INTO symbol_fts (symbol_id, qualified_name, name, signature) VALUES (?, ?, ?, ?)`,
      args: [
        String(row.id),
        String(row.qualified_name),
        String(row.name),
        row.signature != null ? String(row.signature) : "",
      ],
    });
  }
}
