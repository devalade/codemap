export { loadEmbeddingsConfig, type EmbeddingsConfig, type EmbeddingProvider } from "./config.js";
export { createEmbedder, symbolEmbedText, type Embedder } from "./embedder.js";
export { hashEmbed } from "./hash-embedder.js";
export { cosineSimilarity, normalize } from "./vector.js";
export {
  indexWorkspaceEmbeddings,
  type IndexEmbeddingsOptions,
  type IndexEmbeddingsResult,
} from "./index-symbols.js";
export {
  hybridSymbolSearch,
  type HybridSymbolHit,
  type SearchMode,
} from "./hybrid-search.js";
