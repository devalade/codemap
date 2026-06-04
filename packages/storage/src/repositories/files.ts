import type { Client } from "@libsql/client";
import type { AnalysisStatus, FileRecord } from "@codemap/core";

export class FileRepository {
  constructor(private readonly client: Client) {}

  async upsert(file: FileRecord): Promise<void> {
    await this.client.execute({
      sql: `INSERT INTO files (
        id, workspace_id, path, language, content_hash, size_bytes, mtime_ns,
        indexed_at, analysis_status, analysis_error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        language = excluded.language,
        content_hash = excluded.content_hash,
        size_bytes = excluded.size_bytes,
        mtime_ns = excluded.mtime_ns,
        indexed_at = excluded.indexed_at,
        analysis_status = excluded.analysis_status,
        analysis_error = excluded.analysis_error`,
      args: [
        file.id,
        file.workspaceId,
        file.path,
        file.language,
        file.contentHash,
        file.sizeBytes,
        file.mtimeNs,
        file.indexedAt,
        file.analysisStatus,
        file.analysisError,
      ],
    });
  }

  async upsertBatch(files: FileRecord[]): Promise<void> {
    if (files.length === 0) return;
    const stmts = files.map((file) => ({
      sql: `INSERT INTO files (
        id, workspace_id, path, language, content_hash, size_bytes, mtime_ns,
        indexed_at, analysis_status, analysis_error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        language = excluded.language,
        content_hash = excluded.content_hash,
        size_bytes = excluded.size_bytes,
        mtime_ns = excluded.mtime_ns,
        indexed_at = excluded.indexed_at,
        analysis_status = excluded.analysis_status,
        analysis_error = excluded.analysis_error`,
      args: [
        file.id,
        file.workspaceId,
        file.path,
        file.language,
        file.contentHash,
        file.sizeBytes,
        file.mtimeNs,
        file.indexedAt,
        file.analysisStatus,
        file.analysisError,
      ] as (string | number | null)[],
    }));
    await this.client.batch(stmts, "write");
  }

  async findByPath(workspaceId: string, path: string): Promise<FileRecord | null> {
    const result = await this.client.execute({
      sql: "SELECT * FROM files WHERE workspace_id = ? AND path = ?",
      args: [workspaceId, path],
    });
    const row = result.rows[0];
    if (!row) return null;
    return rowToFile(row);
  }

  async countByStatus(workspaceId: string): Promise<{
    total: number;
    ok: number;
    pending: number;
    error: number;
  }> {
    const result = await this.client.execute({
      sql: `SELECT analysis_status, COUNT(*) as c FROM files
            WHERE workspace_id = ? GROUP BY analysis_status`,
      args: [workspaceId],
    });
    let total = 0;
    let ok = 0;
    let pending = 0;
    let error = 0;
    for (const row of result.rows) {
      const c = Number(row.c);
      total += c;
      const status = String(row.analysis_status) as AnalysisStatus;
      if (status === "ok") ok += c;
      else if (status === "pending") pending += c;
      else if (status === "error") error += c;
    }
    return { total, ok, pending, error };
  }

  async listPaths(workspaceId: string): Promise<string[]> {
    const result = await this.client.execute({
      sql: "SELECT path FROM files WHERE workspace_id = ?",
      args: [workspaceId],
    });
    return result.rows.map((r) => String(r.path));
  }

  async deleteNotInPaths(workspaceId: string, keepPaths: Set<string>): Promise<number> {
    const existing = await this.listPaths(workspaceId);
    const toDelete = existing.filter((p) => !keepPaths.has(p));
    if (toDelete.length === 0) return 0;

    for (const p of toDelete) {
      await this.client.execute({
        sql: "DELETE FROM files WHERE workspace_id = ? AND path = ?",
        args: [workspaceId, p],
      });
    }
    return toDelete.length;
  }
}

function rowToFile(row: Record<string, unknown>): FileRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    path: String(row.path),
    language: row.language != null ? String(row.language) : null,
    contentHash: String(row.content_hash),
    sizeBytes: Number(row.size_bytes),
    mtimeNs: Number(String(row.mtime_ns)),
    indexedAt: row.indexed_at != null ? String(row.indexed_at) : null,
    analysisStatus: String(row.analysis_status) as FileRecord["analysisStatus"],
    analysisError: row.analysis_error != null ? String(row.analysis_error) : null,
  };
}
