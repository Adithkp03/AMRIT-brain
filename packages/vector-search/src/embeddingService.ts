import { env, pipeline, Tensor } from "@xenova/transformers";
import type { IndexedChunk } from "@amrit-brain/shared";
import { buildRetrievalEmbeddingText } from "./retrievalText.js";

const MODEL_ID = "Xenova/all-MiniLM-L6-v2";

type FeatureExtractor = (
  texts: string[],
  opts?: { pooling: string; normalize: boolean },
) => Promise<Tensor>;

let embedderPromise: Promise<FeatureExtractor> | null = null;

export interface EmbeddingServiceOptions {
  /** HuggingFace / Xenova cache directory (optional). */
  cacheDir?: string;
  /** Log lines (model load, batch progress). */
  log?: (message: string) => void;
}

function getEmbedder(options?: EmbeddingServiceOptions): Promise<FeatureExtractor> {
  if (options?.cacheDir) {
    env.cacheDir = options.cacheDir;
  }
  if (!embedderPromise) {
    const log = options?.log ?? (() => {});
    log(`Loading embedding model ${MODEL_ID} (first call may download weights)…`);
    embedderPromise = pipeline("feature-extraction", MODEL_ID, {
      quantized: true,
    }).then((pipe) => {
      log("Embedding model ready.");
      return pipe as unknown as FeatureExtractor;
    });
  }
  return embedderPromise;
}

/** Clears cached pipeline (tests / long-running workers). */
export function resetEmbeddingModelCache(): void {
  embedderPromise = null;
}

function tensorBatchToVectors(result: Tensor): number[][] {
  const dims = result.dims;
  const data = result.data as Float32Array;
  if (dims.length === 1) {
    return [Array.from(data)];
  }
  if (dims.length === 2) {
    const rows = dims[0] ?? 0;
    const dim = dims[1] ?? 0;
    const out: number[][] = [];
    for (let r = 0; r < rows; r++) {
      const start = r * dim;
      out.push(Array.from(data.slice(start, start + dim)));
    }
    return out;
  }
  throw new Error(`Unexpected embedding tensor rank: ${dims.length}`);
}

/**
 * Embed one or more strings. Batches sequentially to bound memory.
 */
export async function embedTexts(
  texts: string[],
  options?: EmbeddingServiceOptions & { batchSize?: number },
): Promise<number[][]> {
  const batchSize = options?.batchSize ?? 16;
  const log = options?.log ?? (() => {});
  const extractor = await getEmbedder(options);
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    log(
      `Embedding batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(texts.length / batchSize)} (${batch.length} texts)…`,
    );
    const result = await extractor(batch, {
      pooling: "mean",
      normalize: true,
    });
    if (result instanceof Tensor) {
      out.push(...tensorBatchToVectors(result));
    } else {
      throw new Error("Unexpected embedding output type (expected Tensor).");
    }
  }
  return out;
}

export async function embedQuery(
  text: string,
  options?: EmbeddingServiceOptions,
): Promise<number[]> {
  const [vec] = await embedTexts([text], { ...options, batchSize: 1 });
  if (!vec) {
    throw new Error("embedQuery produced no vector.");
  }
  return vec;
}

export interface ChunkEmbeddingRow {
  chunk: IndexedChunk;
  embeddingText: string;
  embedding: number[];
}

export async function embedIndexedChunks(
  chunks: IndexedChunk[],
  options?: EmbeddingServiceOptions & { batchSize?: number },
): Promise<ChunkEmbeddingRow[]> {
  const texts = chunks.map((c) => buildRetrievalEmbeddingText(c));
  const embeddings = await embedTexts(texts, options);
  return chunks.map((chunk, i) => ({
    chunk,
    embeddingText: texts[i] ?? "",
    embedding: embeddings[i] ?? [],
  }));
}
