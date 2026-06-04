import type { EmbeddingsConfig } from "./config.js";
import { hashEmbed } from "./hash-embedder.js";
import { openAiEmbed, ollamaEmbed } from "./remote-embedder.js";

export interface Embedder {
  readonly model: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<Float32Array[]>;
}

export function createEmbedder(config: EmbeddingsConfig): Embedder {
  switch (config.provider) {
    case "openai":
      return {
        model: config.model,
        dimensions: config.dimensions,
        embed: (texts) => openAiEmbed(texts, config),
      };
    case "ollama":
      return {
        model: config.model,
        dimensions: config.dimensions,
        embed: (texts) => ollamaEmbed(texts, config),
      };
    default:
      return {
        model: config.model,
        dimensions: config.dimensions,
        embed: async (texts) => texts.map((t) => hashEmbed(t, config.dimensions)),
      };
  }
}

export function symbolEmbedText(row: {
  qualifiedName: string;
  name: string;
  signature: string | null;
  filePath: string;
}): string {
  return [row.qualifiedName, row.name, row.signature ?? "", row.filePath]
    .filter((s) => s.length > 0)
    .join(" ");
}
