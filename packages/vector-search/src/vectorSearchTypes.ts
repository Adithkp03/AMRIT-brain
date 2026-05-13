import type { ChunkType, ModuleType } from "@amrit-brain/shared";
import type { QueryIntent } from "./reranking/queryIntent.js";

export interface RerankBreakdown {
  semanticSimilarity: number;
  metadataBoost: number;
  noisePenalty: number;
  intentBoost: number;
  diversityDecay: number;
  preDiversityScore: number;
  finalScore: number;
  queryIntent: QueryIntent;
  noiseReasons: string[];
}

export interface VectorSearchHit {
  chunkId: string;
  filepath: string;
  moduleType: ModuleType;
  chunkType: ChunkType;
  /** Raw semantic similarity from Chroma (dominant signal; unchanged by rerank). */
  similarity: number;
  contentPreview: string;
  startLine: number;
  endLine: number;
  repoName: string;
  /** Post-rerank ordering score; omitted when reranking disabled. */
  finalScore?: number;
  rerank?: RerankBreakdown;
}
