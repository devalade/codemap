import type { Client } from "@libsql/client";

export interface StoredEmbedding {
  symbolId: string;
  workspaceId: string;
  model: string;
  dims: number;
  vector: Float32Array;
  updatedAt: string;
}

export class EmbeddingsRepository {
  constructor(private readonly client: Client) {}

  async count(workspaceId: string): Promise<number> {
    const r = await this.client.execute({
      sql: "SELECT COUNT(*) as c FROM symbol_embeddings WHERE workspace_id = ?",
      args: [workspaceId],
    });
    return Number(r.rows[0]?.c ?? 0);
  }

  async upsert(
    symbolId: string,
    workspaceId: string,
    model: string,
    vector: Float32Array,
  ): Promise<void> {
    const buf = Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
    await this.client.execute({
      sql: `INSERT INTO symbol_embeddings (symbol_id, workspace_id, model, dims, vector, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(symbol_id) DO UPDATE SET
              workspace_id = excluded.workspace_id,
              model = excluded.model,
              dims = excluded.dims,
              vector = excluded.vector,
              updated_at = excluded.updated_at`,
      args: [
        symbolId,
        workspaceId,
        model,
        vector.length,
        buf,
        new Date().toISOString(),
      ],
    });
  }

  async upsertBatch(
    workspaceId: string,
    model: string,
    rows: { symbolId: string; vector: Float32Array }[],
  ): Promise<void> {
    for (const row of rows) {
      await this.upsert(row.symbolId, workspaceId, model, row.vector);
    }
  }

  async listForWorkspace(workspaceId: string): Promise<StoredEmbedding[]> {
    const result = await this.client.execute({
      sql: `SELECT symbol_id, workspace_id, model, dims, vector, updated_at
            FROM symbol_embeddings WHERE workspace_id = ?`,
      args: [workspaceId],
    });
    return result.rows.map((row) => {
      const raw = row.vector as unknown;
      const bytes = Buffer.isBuffer(raw)
        ? raw
        : raw instanceof Uint8Array
          ? Buffer.from(raw)
          : raw instanceof ArrayBuffer
            ? Buffer.from(raw)
            : Buffer.alloc(0);
      const dims = Number(row.dims);
      const vector = new Float32Array(dims);
      const view = new Float32Array(bytes.buffer, bytes.byteOffset, dims);
      vector.set(view);
      return {
        symbolId: String(row.symbol_id),
        workspaceId: String(row.workspace_id),
        model: String(row.model),
        dims,
        vector,
        updatedAt: String(row.updated_at),
      };
    });
  }
}
