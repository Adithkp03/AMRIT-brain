import type { IndexedChunk } from "@amrit-brain/shared";

/**
 * Text used for embedding: lightweight metadata prefix + raw chunk body.
 */
export function buildRetrievalEmbeddingText(chunk: IndexedChunk): string {
  const fp = chunk.filepath.replace(/\\/g, "/");
  return `[moduleType=${chunk.moduleType}]
[chunkType=${chunk.chunkType}]
[filepath=${fp}]
${chunk.content}`;
}
