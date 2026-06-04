import type { Client } from "@libsql/client";
import type { FileDependencyRecord, ImportRecord } from "@codemap/core";

export class ImportRepository {
  constructor(private readonly client: Client) {}

  async deleteByFile(fileId: string): Promise<void> {
    await this.client.execute({
      sql: "DELETE FROM imports WHERE file_id = ?",
      args: [fileId],
    });
    await this.client.execute({
      sql: "DELETE FROM file_dependencies WHERE from_file_id = ?",
      args: [fileId],
    });
  }

  async upsertImport(record: ImportRecord): Promise<void> {
    await this.client.execute({
      sql: `INSERT INTO imports (id, file_id, module_specifier, resolved_file_id, start_line, start_col, is_type_only)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              module_specifier = excluded.module_specifier,
              resolved_file_id = excluded.resolved_file_id`,
      args: [
        record.id,
        record.fileId,
        record.moduleSpecifier,
        record.resolvedFileId,
        record.startLine,
        record.startCol,
        record.isTypeOnly ? 1 : 0,
      ],
    });
  }

  async upsertDependency(record: FileDependencyRecord): Promise<void> {
    await this.client.execute({
      sql: `INSERT INTO file_dependencies (id, workspace_id, from_file_id, to_file_id, to_module, kind)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET to_file_id = excluded.to_file_id`,
      args: [
        record.id,
        record.workspaceId,
        record.fromFileId,
        record.toFileId,
        record.toModule,
        record.kind,
      ],
    });
  }

  async dependents(fileId: string, depth: number): Promise<string[]> {
    const seen = new Set<string>();
    let frontier = [fileId];
    const paths: string[] = [];

    for (let d = 0; d < depth; d++) {
      const next: string[] = [];
      for (const fid of frontier) {
        const result = await this.client.execute({
          sql: `SELECT f.path, fd.from_file_id FROM file_dependencies fd
                JOIN files f ON f.id = fd.from_file_id
                WHERE fd.to_file_id = ?`,
          args: [fid],
        });
        for (const row of result.rows) {
          const fromId = String(row.from_file_id);
          if (!seen.has(fromId)) {
            seen.add(fromId);
            paths.push(String(row.path));
            next.push(fromId);
          }
        }
      }
      frontier = next;
    }
    return paths;
  }

  async dependencies(fileId: string, depth: number): Promise<string[]> {
    const seen = new Set<string>();
    let frontier = [fileId];
    const paths: string[] = [];

    for (let d = 0; d < depth; d++) {
      const next: string[] = [];
      for (const fid of frontier) {
        const result = await this.client.execute({
          sql: `SELECT f.path, fd.to_file_id FROM file_dependencies fd
                LEFT JOIN files f ON f.id = fd.to_file_id
                WHERE fd.from_file_id = ? AND fd.to_file_id IS NOT NULL`,
          args: [fid],
        });
        for (const row of result.rows) {
          const toId = String(row.to_file_id);
          if (row.path && !seen.has(toId)) {
            seen.add(toId);
            paths.push(String(row.path));
            next.push(toId);
          }
        }
      }
      frontier = next;
    }
    return paths;
  }
}
