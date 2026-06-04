import type { Client } from "@libsql/client";
import type { Workspace, WorkspaceStatus } from "@codemap/core";

export class WorkspaceRepository {
  constructor(private readonly client: Client) {}

  async upsert(workspace: Workspace): Promise<void> {
    await this.client.execute({
      sql: `INSERT INTO workspaces (id, root_path, name, created_at, updated_at, status)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              updated_at = excluded.updated_at,
              status = excluded.status`,
      args: [
        workspace.id,
        workspace.rootPath,
        workspace.name,
        workspace.createdAt,
        workspace.updatedAt,
        workspace.status,
      ],
    });
  }

  async findByRoot(rootPath: string): Promise<Workspace | null> {
    const result = await this.client.execute({
      sql: "SELECT * FROM workspaces WHERE root_path = ?",
      args: [rootPath],
    });
    const row = result.rows[0];
    if (!row) return null;
    return rowToWorkspace(row);
  }

  async findById(id: string): Promise<Workspace | null> {
    const result = await this.client.execute({
      sql: "SELECT * FROM workspaces WHERE id = ?",
      args: [id],
    });
    const row = result.rows[0];
    if (!row) return null;
    return rowToWorkspace(row);
  }

  async setStatus(id: string, status: WorkspaceStatus): Promise<void> {
    await this.client.execute({
      sql: "UPDATE workspaces SET status = ?, updated_at = ? WHERE id = ?",
      args: [status, new Date().toISOString(), id],
    });
  }

  async setLastFullScan(id: string, at: string): Promise<void> {
    await this.client.execute({
      sql: `UPDATE workspaces SET last_full_scan_at = ?, updated_at = ?, status = 'idle' WHERE id = ?`,
      args: [at, new Date().toISOString(), id],
    });
  }
}

function rowToWorkspace(row: Record<string, unknown>): Workspace {
  return {
    id: String(row.id),
    rootPath: String(row.root_path),
    name: row.name != null ? String(row.name) : null,
    status: String(row.status) as Workspace["status"],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
