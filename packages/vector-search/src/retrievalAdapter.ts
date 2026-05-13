import type { ChunkType, ModuleType } from "@amrit-brain/shared";
import { initializeVectorStore, searchChunks } from "./chromaStore.js";
import type { VectorSearchHit } from "./vectorSearchTypes.js";

/** Connection settings for one Chroma-backed index (no embedding/chunking details). */
export interface SemanticSearchConnectConfig {
  chromaPersistPath: string;
  collectionName: string;
  host?: string;
  port?: number;
  autoStartChroma?: boolean;
  /** Optional; defaults to no-op for low-noise MCP. */
  log?: (message: string) => void;
}

export interface SemanticSearchRequest {
  query: string;
  topK?: number;
  /** When false, matches CLI `--no-rerank`. Default true. */
  rerank?: boolean;
  /** Same as chunk metadata `repoName` filter. */
  repoName?: string;
  /** Restrict to one or more module types (OR). */
  moduleFilter?: ModuleType[];
  previewChars?: number;
  debugRerank?: boolean;
}

export interface SemanticSearchHit {
  chunkId: string;
  repoName: string;
  filepath: string;
  moduleType: ModuleType;
  chunkType: ChunkType;
  similarity: number;
  finalScore?: number;
  startLine: number;
  endLine: number;
  preview: string;
}

function toSemanticSearchHit(h: VectorSearchHit): SemanticSearchHit {
  return {
    chunkId: h.chunkId,
    repoName: h.repoName,
    filepath: h.filepath,
    moduleType: h.moduleType,
    chunkType: h.chunkType,
    similarity: h.similarity,
    finalScore: h.finalScore,
    startLine: h.startLine,
    endLine: h.endLine,
    preview: h.contentPreview,
  };
}

/**
 * High-level semantic search over an indexed codebase.
 * Uses the same pipeline as the CLI `ask` command: embed → Chroma → optional rerank.
 */
export async function searchSemanticCodebase(
  connect: SemanticSearchConnectConfig,
  request: SemanticSearchRequest,
): Promise<{ hits: SemanticSearchHit[] }> {
  const topK = request.topK ?? 8;
  if (!request.query.trim()) {
    return { hits: [] };
  }

  const store = await initializeVectorStore({
    persistDirectory: connect.chromaPersistPath,
    collectionName: connect.collectionName,
    host: connect.host,
    port: connect.port,
    autoStartChroma: connect.autoStartChroma ?? false,
    log: connect.log,
  });

  try {
    const raw = await searchChunks(store, request.query.trim(), topK, {
      repoName: request.repoName,
      moduleTypes: request.moduleFilter,
      rerank: request.rerank !== false,
      previewChars: request.previewChars ?? 380,
      debugRerank: request.debugRerank,
      log: connect.log,
    });
    return { hits: raw.map(toSemanticSearchHit) };
  } finally {
    await store.dispose();
  }
}
