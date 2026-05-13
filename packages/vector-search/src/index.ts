export { chunkIndexedFiles } from "./chunkEngine.js";
export type { ChunkingResult, ChunkingStats } from "@amrit-brain/shared";

export { buildRetrievalEmbeddingText } from "./retrievalText.js";
export {
  embedIndexedChunks,
  embedQuery,
  embedTexts,
  resetEmbeddingModelCache,
} from "./embeddingService.js";
export type { ChunkEmbeddingRow, EmbeddingServiceOptions } from "./embeddingService.js";

export {
  defaultChromaPersistPath,
  defaultCollectionName,
  indexChunks,
  initializeVectorStore,
  readIndexManifest,
  searchChunks,
} from "./chromaStore.js";
export type {
  AmritIndexManifest,
  AmritVectorStore,
  IndexChunksResult,
  SearchChunksOptions,
  VectorStoreInitConfig,
} from "./chromaStore.js";
export type { RerankBreakdown, VectorSearchHit } from "./vectorSearchTypes.js";
export { rerankVectorSearchHits } from "./reranking/rerankHits.js";
export type { RerankVectorSearchHitsOptions } from "./reranking/rerankHits.js";
export { DEFAULT_RERANK_WEIGHTS, mergeRerankWeights } from "./reranking/rerankWeights.js";
export type { RerankWeights } from "./reranking/rerankWeights.js";
export { searchSemanticCodebase } from "./retrievalAdapter.js";
export type {
  SemanticSearchConnectConfig,
  SemanticSearchHit,
  SemanticSearchRequest,
} from "./retrievalAdapter.js";
