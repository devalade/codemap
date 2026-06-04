import type { Client } from "@libsql/client";

export interface SummaryRecord {
  symbolId: string;
  summaryText: string;
  contentHash: string | null;
  source: string;
  updatedAt: string;
}

export class SummaryRepository {
  constructor(private readonly client: Client) {}

  async find(symbolId: string): Promise<SummaryRecord | null> {
    const result = await this.client.execute({
      sql: "SELECT * FROM summaries WHERE symbol_id = ?",
      args: [symbolId],
    });
    const row = result.rows[0];
    if (!row) return null;
    return rowToSummary(row);
  }

  async findBySymbolIds(symbolIds: string[]): Promise<Map<string, SummaryRecord>> {
    const map = new Map<string, SummaryRecord>();
    if (symbolIds.length === 0) return map;
    const placeholders = symbolIds.map(() => "?").join(",");
    const result = await this.client.execute({
      sql: `SELECT * FROM summaries WHERE symbol_id IN (${placeholders})`,
      args: symbolIds,
    });
    for (const row of result.rows) {
      const rec = rowToSummary(row);
      map.set(rec.symbolId, rec);
    }
    return map;
  }

  async upsert(record: SummaryRecord): Promise<void> {
    await this.client.execute({
      sql: `INSERT INTO summaries (symbol_id, summary_text, content_hash, source, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(symbol_id) DO UPDATE SET
              summary_text = excluded.summary_text,
              content_hash = excluded.content_hash,
              source = excluded.source,
              updated_at = excluded.updated_at`,
      args: [
        record.symbolId,
        record.summaryText,
        record.contentHash,
        record.source,
        record.updatedAt,
      ],
    });
  }

  async delete(symbolId: string): Promise<void> {
    await this.client.execute({
      sql: "DELETE FROM summaries WHERE symbol_id = ?",
      args: [symbolId],
    });
  }
}

function rowToSummary(row: Record<string, unknown>): SummaryRecord {
  return {
    symbolId: String(row.symbol_id),
    summaryText: String(row.summary_text),
    contentHash: row.content_hash != null ? String(row.content_hash) : null,
    source: String(row.source ?? "agent"),
    updatedAt: String(row.updated_at),
  };
}
