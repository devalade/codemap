import type { CodeMapDatabase } from "@codemap/storage";
import { createEmbedder, symbolEmbedText } from "./embedder.js";
import { loadEmbeddingsConfig } from "./config.js";

const BATCH = 64;

export interface IndexEmbeddingsOptions {
  filePaths?: string[];
}

export interface IndexEmbeddingsResult {
  indexed: number;
  skipped: number;
}

export async function indexWorkspaceEmbeddings(
  db: CodeMapDatabase,
  rootPath: string,
  workspaceId: string,
  opts: IndexEmbeddingsOptions = {},
): Promise<IndexEmbeddingsResult> {
  const config = loadEmbeddingsConfig(rootPath);
  if (!config.enabled) return { indexed: 0, skipped: 0 };

  const rows = await db.symbols.listSearchable(workspaceId, opts.filePaths);
  if (rows.length === 0) return { indexed: 0, skipped: 0 };

  const embedder = createEmbedder(config);
  let indexed = 0;

  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const texts = chunk.map(symbolEmbedText);
    const vectors = await embedder.embed(texts);
    const batch = chunk.map((row, j) => ({
      symbolId: row.id,
      vector: vectors[j]!,
    }));
    await db.embeddings.upsertBatch(workspaceId, embedder.model, batch);
    indexed += batch.length;
  }

  return { indexed, skipped: 0 };
}
