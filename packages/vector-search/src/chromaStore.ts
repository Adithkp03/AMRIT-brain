import fs from "node:fs";
import path from "node:path";
import type { ChunkType, IndexedChunk, ModuleType } from "@amrit-brain/shared";
import {
  ChromaClient,
  type Collection,
  Schema,
  VectorIndexConfig,
  type Where,
} from "chromadb";
import { embedIndexedChunks, embedQuery, type EmbeddingServiceOptions } from "./embeddingService.js";
import { spawnChromaRun, waitForChromaServer } from "./chromaProcess.js";
import { rerankVectorSearchHits } from "./reranking/rerankHits.js";
import { mergeRerankWeights, type RerankWeights } from "./reranking/rerankWeights.js";
import type { VectorSearchHit } from "./vectorSearchTypes.js";

export type { RerankBreakdown, VectorSearchHit } from "./vectorSearchTypes.js";

const MANIFEST_FILE = ".amrit-index-manifest.json";
const MAX_STORED_CONTENT_CHARS = 14_000;
const DEFAULT_CHROMA_PORT = 8000;
const DEFAULT_HOST = "127.0.0.1";

export interface VectorStoreInitConfig {
  host?: string;
  port?: number;
  /** Passed to `chroma run --path` when auto-starting; also stores the index manifest here. */
  persistDirectory: string;
  collectionName: string;
  /** When true (default), try `chroma run` from PATH if the server is unreachable. */
  autoStartChroma?: boolean;
  log?: (message: string) => void;
}

export interface AmritVectorStore {
  readonly client: ChromaClient;
  readonly collection: Collection;
  readonly config: VectorStoreInitConfig;
  /** Stops auto-started `chroma run` child process, if any. */
  dispose(): Promise<void>;
}

export interface AmritIndexManifest {
  collectionName: string;
  repoName: string;
  indexedAt: string;
}

export interface IndexChunksResult {
  upserted: number;
  collectionCount: number;
  manifestPath: string;
}

function defaultLog(message: string): void {
  console.log(`[vector-search] ${message}`);
}

function manifestPathFor(persistDirectory: string): string {
  return path.join(persistDirectory, MANIFEST_FILE);
}

export function readIndexManifest(persistDirectory: string): AmritIndexManifest | null {
  const p = manifestPathFor(persistDirectory);
  if (!fs.existsSync(p)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(p, "utf8");
    return JSON.parse(raw) as AmritIndexManifest;
  } catch {
    return null;
  }
}

function cosineDistanceToSimilarity(distance: number): number {
  // Chroma cosine distance is 1 - cosine similarity for L2-normalized vectors.
  const sim = 1 - distance;
  if (Number.isFinite(sim)) {
    return Math.min(1, Math.max(0, sim));
  }
  return 0;
}

function truncatePreview(text: string, maxChars: number): string {
  const t = text.replace(/\r/g, "").trim();
  if (t.length <= maxChars) {
    return t;
  }
  return `${t.slice(0, maxChars)}…`;
}

function chunkMetadata(chunk: IndexedChunk): Record<string, string | number> {
  const content =
    chunk.content.length > MAX_STORED_CONTENT_CHARS
      ? `${chunk.content.slice(0, MAX_STORED_CONTENT_CHARS)}…`
      : chunk.content;
  return {
    repoName: chunk.repoName,
    filepath: chunk.filepath,
    moduleType: chunk.moduleType,
    chunkType: chunk.chunkType,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    indexedAt: chunk.indexedAt,
    content,
  };
}

function parseHit(
  id: string,
  meta: Record<string, string | number | boolean> | undefined,
  document: string | undefined,
  distance: number | null | undefined,
  previewChars: number,
): VectorSearchHit {
  const moduleType = String(meta?.moduleType ?? "other") as ModuleType;
  const chunkType = String(meta?.chunkType ?? "code_block") as ChunkType;
  const rawContent = typeof meta?.content === "string" ? meta.content : document ?? "";
  return {
    chunkId: id,
    filepath: String(meta?.filepath ?? ""),
    moduleType,
    chunkType,
    similarity: cosineDistanceToSimilarity(distance ?? 1),
    contentPreview: truncatePreview(rawContent, previewChars),
    startLine: Number(meta?.startLine ?? 0),
    endLine: Number(meta?.endLine ?? 0),
    repoName: String(meta?.repoName ?? ""),
  };
}

/**
 * Connects to ChromaDB over HTTP (local `chroma run` or any reachable server).
 */
export async function initializeVectorStore(
  config: VectorStoreInitConfig,
): Promise<AmritVectorStore> {
  const log = config.log ?? defaultLog;
  const host = config.host ?? DEFAULT_HOST;
  const port = config.port ?? DEFAULT_CHROMA_PORT;
  fs.mkdirSync(config.persistDirectory, { recursive: true });

  const initialTimeout = config.autoStartChroma === false ? 30_000 : 800;
  let alive = await waitForChromaServer(host, port, initialTimeout, log);
  let managed: ReturnType<typeof spawnChromaRun> | undefined;
  if (!alive && (config.autoStartChroma ?? true)) {
    log("Chroma server not responding; attempting `chroma run` (pip install chromadb)…");
    managed = spawnChromaRun({
      dataPath: config.persistDirectory,
      port,
      host,
      log,
    });
    alive = await waitForChromaServer(host, port, 45_000, log);
  }
  if (!alive) {
    throw new Error(
      `Cannot reach ChromaDB at http://${host}:${port}. Install Python Chroma and run:\n` +
        `  pip install chromadb\n` +
        `  chroma run --path "${config.persistDirectory}" --port ${port} --host ${host}`,
    );
  }

  const client = new ChromaClient({ host, port });
  const schema = new Schema();
  schema.createIndex(new VectorIndexConfig({ space: "cosine" }));

  let collection: Collection;
  try {
    collection = await client.getCollection({
      name: config.collectionName,
    });
    log(`Opened existing Chroma collection: ${config.collectionName}`);
  } catch {
    collection = await client.createCollection({
      name: config.collectionName,
      schema,
    });
    log(`Created Chroma collection: ${config.collectionName} (cosine index)`);
  }

  return {
    client,
    collection,
    config: { ...config, host, port },
    dispose: async () => {
      managed?.stop();
    },
  };
}

/**
 * Embeds chunks and upserts vectors + metadata into Chroma.
 */
export async function indexChunks(
  store: AmritVectorStore,
  chunks: IndexedChunk[],
  options?: EmbeddingServiceOptions & { upsertBatchSize?: number },
): Promise<IndexChunksResult> {
  const log = store.config.log ?? defaultLog;
  if (chunks.length === 0) {
    log("indexChunks: no chunks to index.");
    const count = await store.collection.count();
    return { upserted: 0, collectionCount: count, manifestPath: manifestPathFor(store.config.persistDirectory) };
  }

  log(`Embedding ${chunks.length} chunks…`);
  const rows = await embedIndexedChunks(chunks, {
    ...options,
    log,
  });

  const upsertBatchSize = options?.upsertBatchSize ?? 64;
  let upserted = 0;
  for (let i = 0; i < rows.length; i += upsertBatchSize) {
    const slice = rows.slice(i, i + upsertBatchSize);
    const ids = slice.map((r) => r.chunk.chunkId);
    const embeddings = slice.map((r) => r.embedding);
    const documents = slice.map((r) => r.embeddingText);
    const metadatas = slice.map((r) => chunkMetadata(r.chunk));
    log(`Chroma upsert batch ${Math.floor(i / upsertBatchSize) + 1}/${Math.ceil(rows.length / upsertBatchSize)} (${slice.length} rows)…`);
    await store.collection.upsert({
      ids,
      embeddings,
      documents,
      metadatas,
    });
    upserted += slice.length;
  }

  const collectionCount = await store.collection.count();
  log(`Chroma collection vector count: ${collectionCount}`);

  const manifest: AmritIndexManifest = {
    collectionName: store.config.collectionName,
    repoName: chunks[0]?.repoName ?? "",
    indexedAt: new Date().toISOString(),
  };
  const mp = manifestPathFor(store.config.persistDirectory);
  fs.writeFileSync(mp, JSON.stringify(manifest, null, 2), "utf8");
  log(`Wrote index manifest: ${mp}`);

  return { upserted, collectionCount, manifestPath: mp };
}

export interface SearchChunksOptions extends EmbeddingServiceOptions {
  /** Filter by chunk repoName metadata. */
  repoName?: string;
  /** Filter by chunk moduleType (OR semantics when multiple). */
  moduleTypes?: ModuleType[];
  /** Preview length for returned hits. */
  previewChars?: number;
  /** When false, skip post-retrieval reranking (Chroma order, similarity only). Default true. */
  rerank?: boolean;
  /** Multiplier for Chroma candidate pool before reranking (default from rerank weights). */
  rerankCandidateMultiplier?: number;
  /** Override default rerank weight table. */
  rerankWeights?: Partial<RerankWeights>;
  /** Verbose per-hit rerank diagnostics. */
  debugRerank?: boolean;
}

function buildSearchWhere(
  repoName?: string,
  moduleTypes?: ModuleType[],
): Where | undefined {
  const parts: Where[] = [];
  const r = repoName?.trim();
  if (r) {
    parts.push({ repoName: r });
  }
  if (moduleTypes !== undefined && moduleTypes.length > 0) {
    if (moduleTypes.length === 1) {
      const only = moduleTypes[0];
      if (only) {
        parts.push({ moduleType: only });
      }
    } else {
      parts.push({ moduleType: { $in: [...moduleTypes] } });
    }
  }
  if (parts.length === 0) {
    return undefined;
  }
  if (parts.length === 1) {
    return parts[0];
  }
  return { $and: parts };
}

/**
 * Embed the query locally, then similarity-search Chroma (cosine).
 */
export async function searchChunks(
  store: AmritVectorStore,
  query: string,
  topK: number,
  options?: SearchChunksOptions,
): Promise<VectorSearchHit[]> {
  const log = store.config.log ?? defaultLog;
  const t0 = Date.now();
  log(`Embedding query (${query.length} chars)…`);
  const queryEmbedding = await embedQuery(query, options);
  const embedMs = Date.now() - t0;
  log(`Query embedded in ${embedMs} ms; querying Chroma (topK=${topK})…`);

  const q1 = Date.now();
  const where = buildSearchWhere(options?.repoName, options?.moduleTypes);

  const rerankEnabled = options?.rerank !== false;
  const rw = mergeRerankWeights(options?.rerankWeights);
  const chromaK = rerankEnabled
    ? Math.min(
        rw.maxChromaCandidates,
        Math.max(topK, Math.ceil(topK * (options?.rerankCandidateMultiplier ?? rw.candidateMultiplier))),
      )
    : topK;

  const res = await store.collection.query({
    queryEmbeddings: [queryEmbedding],
    nResults: chromaK,
    where,
    include: ["distances", "metadatas", "documents"],
  });

  const queryMs = Date.now() - q1;
  log(`Chroma query finished in ${queryMs} ms (${chromaK} candidates).`);

  const ids = res.ids[0] ?? [];
  const distances = res.distances?.[0];
  const metas = res.metadatas?.[0];
  const docs = res.documents?.[0];

  const previewChars = options?.previewChars ?? 420;
  const hits: VectorSearchHit[] = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!id) {
      continue;
    }
    const meta = metas?.[i] as Record<string, string | number | boolean> | undefined;
    const doc = docs?.[i] ?? undefined;
    const d = distances?.[i];
    hits.push(parseHit(id, meta, doc, d, previewChars));
  }

  if (!rerankEnabled) {
    return hits.slice(0, topK);
  }

  log(`Reranking ${hits.length} candidates → top ${topK}…`);
  const tR = Date.now();
  const ranked = rerankVectorSearchHits(hits, query, topK, {
    weights: options?.rerankWeights,
    debug: options?.debugRerank,
    log,
  });
  log(`Rerank finished in ${Date.now() - tR} ms.`);
  if (!options?.debugRerank && ranked[0]?.rerank) {
    const r = ranked[0].rerank;
    log(
      `Rerank summary: intent=${r.queryIntent} | #1 sim=${r.semanticSimilarity.toFixed(4)} final=${r.finalScore.toFixed(4)} (Δ=${(r.finalScore - r.semanticSimilarity).toFixed(4)})`,
    );
  }
  return ranked;
}

export function defaultChromaPersistPath(repoPath: string): string {
  return path.join(repoPath, ".amrit", "chroma");
}

export function defaultCollectionName(repoName: string): string {
  const safe = repoName.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 120);
  return `amrit_${safe || "corpus"}`;
}
