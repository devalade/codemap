import type { Client } from "@libsql/client";
import { blake3Hex } from "@codemap/core";

export interface CallEdgeRecord {
  id: string;
  workspaceId: string;
  callerSymbolId: string;
  calleeSymbolId: string | null;
  calleeName: string;
  fileId: string;
  startLine: number;
  startCol: number;
}

export interface SymbolRelationRecord {
  id: string;
  workspaceId: string;
  fromSymbolId: string;
  toSymbolId: string;
  kind: "implements" | "extends" | "inherits";
}

export class GraphRepository {
  constructor(private readonly client: Client) {}

  async deleteByFile(fileId: string): Promise<void> {
    await this.client.execute({
      sql: "DELETE FROM call_edges WHERE file_id = ?",
      args: [fileId],
    });
    await this.client.execute({
      sql: `DELETE FROM symbol_relations WHERE from_symbol_id IN (
        SELECT id FROM symbols WHERE file_id = ?
      ) OR to_symbol_id IN (SELECT id FROM symbols WHERE file_id = ?)`,
      args: [fileId, fileId],
    });
  }

  async upsertCallEdge(edge: CallEdgeRecord): Promise<void> {
    await this.client.execute({
      sql: `INSERT INTO call_edges (
        id, workspace_id, caller_symbol_id, callee_symbol_id, callee_name, file_id, start_line, start_col
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET callee_symbol_id = excluded.callee_symbol_id`,
      args: [
        edge.id,
        edge.workspaceId,
        edge.callerSymbolId,
        edge.calleeSymbolId,
        edge.calleeName,
        edge.fileId,
        edge.startLine,
        edge.startCol,
      ],
    });
  }

  async upsertRelation(rel: SymbolRelationRecord): Promise<void> {
    await this.client.execute({
      sql: `INSERT INTO symbol_relations (id, workspace_id, from_symbol_id, to_symbol_id, kind)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(id) DO NOTHING`,
      args: [rel.id, rel.workspaceId, rel.fromSymbolId, rel.toSymbolId, rel.kind],
    });
  }

  async callers(symbolId: string, depth: number): Promise<string[]> {
    const seen = new Set<string>();
    let frontier = [symbolId];
    const ids: string[] = [];

    for (let d = 0; d < depth; d++) {
      const next: string[] = [];
      for (const sid of frontier) {
        const r = await this.client.execute({
          sql: "SELECT caller_symbol_id FROM call_edges WHERE callee_symbol_id = ?",
          args: [sid],
        });
        for (const row of r.rows) {
          const id = String(row.caller_symbol_id);
          if (!seen.has(id)) {
            seen.add(id);
            ids.push(id);
            next.push(id);
          }
        }
      }
      frontier = next;
    }
    return ids;
  }

  async callees(symbolId: string, depth: number): Promise<string[]> {
    const seen = new Set<string>();
    let frontier = [symbolId];
    const ids: string[] = [];

    for (let d = 0; d < depth; d++) {
      const next: string[] = [];
      for (const sid of frontier) {
        const r = await this.client.execute({
          sql: "SELECT callee_symbol_id FROM call_edges WHERE caller_symbol_id = ? AND callee_symbol_id IS NOT NULL",
          args: [sid],
        });
        for (const row of r.rows) {
          const id = String(row.callee_symbol_id);
          if (!seen.has(id)) {
            seen.add(id);
            ids.push(id);
            next.push(id);
          }
        }
      }
      frontier = next;
    }
    return ids;
  }

  async implementations(interfaceSymbolId: string): Promise<string[]> {
    const r = await this.client.execute({
      sql: `SELECT from_symbol_id FROM symbol_relations
            WHERE to_symbol_id = ? AND kind = 'implements'`,
      args: [interfaceSymbolId],
    });
    return r.rows.map((row) => String(row.from_symbol_id));
  }

  async findDependents(symbolId: string, depth: number): Promise<string[]> {
    const impl = await this.implementations(symbolId);
    const callers = await this.callers(symbolId, depth);
    return [...new Set([...impl, ...callers])];
  }

  static callEdgeId(callerId: string, line: number, col: number): string {
    return blake3Hex(`${callerId}:call:${line}:${col}`);
  }

  static relationId(from: string, to: string, kind: string): string {
    return blake3Hex(`${from}:${kind}:${to}`);
  }
}
