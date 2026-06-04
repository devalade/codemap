import type { Client } from "@libsql/client";
import type { SymbolKind, SymbolRecord } from "@codemap/core";

export interface SymbolSearchHit {
  symbolId: string;
  qualifiedName: string;
  name: string;
  kind: SymbolKind;
  filePath: string;
  score: number;
}

export class SymbolRepository {
  constructor(private readonly client: Client) {}

  async deleteByFile(fileId: string): Promise<void> {
    const symResult = await this.client.execute({
      sql: "SELECT id FROM symbols WHERE file_id = ?",
      args: [fileId],
    });
    for (const row of symResult.rows) {
      await this.client.execute({
        sql: "DELETE FROM symbol_fts WHERE symbol_id = ?",
        args: [String(row.id)],
      });
    }
    await this.client.execute({
      sql: "DELETE FROM symbols WHERE file_id = ?",
      args: [fileId],
    });
  }

  async upsert(symbol: SymbolRecord, filePath: string): Promise<void> {
    const s = symbol.span;
    await this.client.execute({
      sql: `INSERT INTO symbols (
        id, workspace_id, file_id, kind, name, qualified_name,
        start_line, start_col, end_line, end_col, start_byte, end_byte,
        signature, visibility, content_hash, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        kind = excluded.kind,
        name = excluded.name,
        qualified_name = excluded.qualified_name,
        start_line = excluded.start_line,
        start_col = excluded.start_col,
        end_line = excluded.end_line,
        end_col = excluded.end_col,
        signature = excluded.signature,
        visibility = excluded.visibility,
        content_hash = excluded.content_hash,
        metadata_json = excluded.metadata_json`,
      args: [
        symbol.id,
        symbol.workspaceId,
        symbol.fileId,
        symbol.kind,
        symbol.name,
        symbol.qualifiedName,
        s.startLine,
        s.startCol,
        s.endLine,
        s.endCol,
        s.startByte ?? null,
        s.endByte ?? null,
        symbol.signature,
        symbol.visibility,
        symbol.contentHash,
        symbol.metadata ? JSON.stringify(symbol.metadata) : null,
      ],
    });

    await this.client.execute({
      sql: "DELETE FROM symbol_fts WHERE symbol_id = ?",
      args: [symbol.id],
    });
    await this.client.execute({
      sql: `INSERT INTO symbol_fts (symbol_id, qualified_name, name, signature)
            VALUES (?, ?, ?, ?)`,
      args: [symbol.id, symbol.qualifiedName, symbol.name, symbol.signature ?? ""],
    });
  }

  async upsertBatch(symbols: SymbolRecord[], filePath: string): Promise<void> {
    for (const s of symbols) {
      await this.upsert(s, filePath);
    }
  }

  async findByIds(ids: string[]): Promise<(SymbolRecord & { filePath: string })[]> {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(",");
    const result = await this.client.execute({
      sql: `SELECT s.*, f.path as file_path FROM symbols s
            JOIN files f ON f.id = s.file_id
            WHERE s.id IN (${placeholders})`,
      args: ids,
    });
    return result.rows.map((r) => rowToSymbol(r));
  }

  async listSearchable(
    workspaceId: string,
    filePaths?: string[],
  ): Promise<
    {
      id: string;
      qualifiedName: string;
      name: string;
      signature: string | null;
      kind: SymbolKind;
      filePath: string;
    }[]
  > {
    if (filePaths && filePaths.length > 0) {
      const placeholders = filePaths.map(() => "?").join(",");
      const result = await this.client.execute({
        sql: `SELECT s.id, s.qualified_name, s.name, s.signature, s.kind, f.path as file_path
              FROM symbols s
              JOIN files f ON f.id = s.file_id
              WHERE s.workspace_id = ? AND f.path IN (${placeholders})`,
        args: [workspaceId, ...filePaths],
      });
      return result.rows.map((row) => ({
        id: String(row.id),
        qualifiedName: String(row.qualified_name),
        name: String(row.name),
        signature: row.signature != null ? String(row.signature) : null,
        kind: String(row.kind) as SymbolKind,
        filePath: String(row.file_path),
      }));
    }

    const result = await this.client.execute({
      sql: `SELECT s.id, s.qualified_name, s.name, s.signature, s.kind, f.path as file_path
            FROM symbols s
            JOIN files f ON f.id = s.file_id
            WHERE s.workspace_id = ?`,
      args: [workspaceId],
    });
    return result.rows.map((row) => ({
      id: String(row.id),
      qualifiedName: String(row.qualified_name),
      name: String(row.name),
      signature: row.signature != null ? String(row.signature) : null,
      kind: String(row.kind) as SymbolKind,
      filePath: String(row.file_path),
    }));
  }

  async count(workspaceId: string): Promise<number> {
    const r = await this.client.execute({
      sql: "SELECT COUNT(*) as c FROM symbols WHERE workspace_id = ?",
      args: [workspaceId],
    });
    return Number(r.rows[0]?.c ?? 0);
  }

  async findByQualifiedName(
    workspaceId: string,
    qualifiedName: string,
  ): Promise<(SymbolRecord & { filePath: string }) | null> {
    const result = await this.client.execute({
      sql: `SELECT s.*, f.path as file_path FROM symbols s
            JOIN files f ON f.id = s.file_id
            WHERE s.workspace_id = ? AND s.qualified_name = ?
            LIMIT 1`,
      args: [workspaceId, qualifiedName],
    });
    const row = result.rows[0];
    if (!row) return null;
    return rowToSymbol(row);
  }

  async findByName(
    workspaceId: string,
    name: string,
    filePath?: string,
  ): Promise<(SymbolRecord & { filePath: string })[]> {
    if (filePath) {
      const result = await this.client.execute({
        sql: `SELECT s.*, f.path as file_path FROM symbols s
              JOIN files f ON f.id = s.file_id
              WHERE s.workspace_id = ? AND s.name = ? AND f.path = ?`,
        args: [workspaceId, name, filePath],
      });
      return result.rows.map((r) => rowToSymbol(r));
    }
    const result = await this.client.execute({
      sql: `SELECT s.*, f.path as file_path FROM symbols s
            JOIN files f ON f.id = s.file_id
            WHERE s.workspace_id = ? AND s.name = ?
            LIMIT 20`,
      args: [workspaceId, name],
    });
    return result.rows.map((r) => rowToSymbol(r));
  }

  async ftsSearch(workspaceId: string, query: string, limit: number): Promise<SymbolSearchHit[]> {
    const terms = query
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length > 1);
    if (terms.length === 0) return [];

    const matchQuery = terms.map((t) => `"${t}"*`).join(" OR ");
    try {
      const result = await this.client.execute({
        sql: `SELECT symbol_fts.symbol_id, symbol_fts.qualified_name, symbol_fts.name,
                     s.kind, f.path as file_path,
                     bm25(symbol_fts) as score
              FROM symbol_fts
              JOIN symbols s ON s.id = symbol_fts.symbol_id
              JOIN files f ON f.id = s.file_id
              WHERE symbol_fts MATCH ? AND s.workspace_id = ?
              ORDER BY score
              LIMIT ?`,
        args: [matchQuery, workspaceId, limit],
      });
      return result.rows.map((row) => ({
        symbolId: String(row.symbol_id),
        qualifiedName: String(row.qualified_name),
        name: String(row.name),
        kind: String(row.kind) as SymbolKind,
        filePath: String(row.file_path),
        score: Math.abs(Number(row.score ?? 0)),
      }));
    } catch {
      return this.likeSearch(workspaceId, terms, limit);
    }
  }

  private async likeSearch(
    workspaceId: string,
    terms: string[],
    limit: number,
  ): Promise<SymbolSearchHit[]> {
    const conditions = terms.map(() => "(s.name LIKE ? OR s.qualified_name LIKE ?)").join(" OR ");
    const args: (string | number)[] = [workspaceId];
    for (const t of terms) {
      const pat = `%${t}%`;
      args.push(pat, pat);
    }
    args.push(limit);
    const result = await this.client.execute({
      sql: `SELECT s.id as symbol_id, s.qualified_name, s.name, s.kind, f.path as file_path
            FROM symbols s JOIN files f ON f.id = s.file_id
            WHERE s.workspace_id = ? AND (${conditions})
            LIMIT ?`,
      args,
    });
    return result.rows.map((row) => ({
      symbolId: String(row.symbol_id),
      qualifiedName: String(row.qualified_name),
      name: String(row.name),
      kind: String(row.kind) as SymbolKind,
      filePath: String(row.file_path),
      score: 1,
    }));
  }
}

function rowToSymbol(row: Record<string, unknown>): SymbolRecord & { filePath: string } {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    fileId: String(row.file_id),
    kind: String(row.kind) as SymbolRecord["kind"],
    name: String(row.name),
    qualifiedName: String(row.qualified_name),
    filePath: String(row.file_path),
    span: {
      startLine: Number(row.start_line),
      startCol: Number(row.start_col),
      endLine: Number(row.end_line),
      endCol: Number(row.end_col),
      startByte: row.start_byte != null ? Number(row.start_byte) : undefined,
      endByte: row.end_byte != null ? Number(row.end_byte) : undefined,
    },
    signature: row.signature != null ? String(row.signature) : null,
    visibility: row.visibility != null ? String(row.visibility) : null,
    contentHash: row.content_hash != null ? String(row.content_hash) : null,
    metadata: row.metadata_json
      ? (JSON.parse(String(row.metadata_json)) as Record<string, unknown>)
      : undefined,
  };
}
