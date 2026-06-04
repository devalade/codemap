import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Client } from "@libsql/client";
import { createTursoClient, resolveDbConfig, type TursoDbOptions } from "./client.js";
import { runMigrations } from "./migrate.js";
import { FileRepository } from "./repositories/files.js";
import { GraphRepository } from "./repositories/graph.js";
import { ImportRepository } from "./repositories/imports.js";
import { EmbeddingsRepository } from "./repositories/embeddings.js";
import { SummaryRepository } from "./repositories/summaries.js";
import { SymbolRepository } from "./repositories/symbols.js";
import { WorkspaceRepository } from "./repositories/workspace.js";

export interface CodeMapDatabase {
  client: Client;
  workspaces: WorkspaceRepository;
  files: FileRepository;
  symbols: SymbolRepository;
  imports: ImportRepository;
  graph: GraphRepository;
  summaries: SummaryRepository;
  embeddings: EmbeddingsRepository;
  url: string;
  close(): void;
}

export async function openDatabase(
  rootPath: string,
  overrides?: Partial<TursoDbOptions>,
): Promise<CodeMapDatabase> {
  const config = resolveDbConfig(rootPath, overrides);
  ensureFileParent(config.url);

  const client = createTursoClient(config);
  await runMigrations(client);

  return {
    client,
    workspaces: new WorkspaceRepository(client),
    files: new FileRepository(client),
    symbols: new SymbolRepository(client),
    imports: new ImportRepository(client),
    graph: new GraphRepository(client),
    summaries: new SummaryRepository(client),
    embeddings: new EmbeddingsRepository(client),
    url: config.url,
    close: () => client.close(),
  };
}

function ensureFileParent(url: string): void {
  if (!url.startsWith("file:")) return;
  const filePath = url.slice("file:".length);
  if (filePath === ":memory:" || filePath.startsWith(":memory:")) return;
  mkdirSync(dirname(filePath), { recursive: true });
}
