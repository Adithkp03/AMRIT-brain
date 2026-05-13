#!/usr/bin/env node

import path from "node:path";
import { loadLocalRepository } from "@amrit-brain/github-mcp";
import {
  chunkIndexedFiles,
  defaultChromaPersistPath,
  defaultCollectionName,
  indexChunks,
  initializeVectorStore,
  readIndexManifest,
  searchChunks,
} from "@amrit-brain/vector-search";
import type { IndexedChunk, IndexedFile, ModuleType } from "@amrit-brain/shared";
import { parseCliArgs } from "./cliArgs.js";

async function main(): Promise<void> {
  const [, , command, ...rest] = process.argv;

  if (command === "repo-loader-test") {
    await runRepoLoaderTest(rest);
    return;
  }

  if (command === "chunk-test") {
    await runChunkTest(rest);
    return;
  }

  if (command === "index") {
    await runIndexCommand(rest);
    return;
  }

  if (command === "ask") {
    await runAskCommand(rest);
    return;
  }

  printUsage();
}

async function runRepoLoaderTest(rest: string[]): Promise<void> {
  const [providedRepoPath, providedRepoName] = rest;
  const repoPath = path.resolve(providedRepoPath ?? process.cwd());
  const repoName = providedRepoName;

  const result = await loadLocalRepository({
    repoPath,
    repoName,
  });

  console.log(`Indexed repo: ${result.files[0]?.repoName ?? path.basename(repoPath)}`);
  console.log(`Indexed file count: ${result.totalFiles}`);
  console.log("");
  printDistribution(result.moduleTypeDistribution, result.totalFiles);
  printSamplesPerModuleType(result.files);
  inspectOtherBucket(result.files);
}

async function runChunkTest(rest: string[]): Promise<void> {
  const [providedRepoPath, providedRepoName] = rest;
  const repoPath = path.resolve(providedRepoPath ?? process.cwd());
  const repoName = providedRepoName;

  const loaded = await loadLocalRepository({
    repoPath,
    repoName,
  });

  const { chunks, stats } = chunkIndexedFiles(loaded.files);

  console.log(`Chunk test repo: ${loaded.files[0]?.repoName ?? path.basename(repoPath)}`);
  console.log(`Source files: ${loaded.totalFiles}`);
  console.log(`Total chunks: ${stats.totalChunks}`);
  console.log(`Total chunk characters: ${stats.totalChars}`);
  console.log(`Average chunk size (chars): ${stats.averageChunkSizeChars}`);
  console.log("");

  console.log("Chunks by module type:");
  const moduleOrder: ModuleType[] = [
    "controller",
    "service",
    "auth",
    "fhir",
    "config",
    "utility",
    "other",
  ];
  for (const mt of moduleOrder) {
    const n = stats.chunksByModuleType[mt];
    const pct =
      stats.totalChunks === 0 ? 0 : (n / stats.totalChunks) * 100;
    console.log(`- ${mt.padEnd(10)} ${String(n).padStart(5)} (${pct.toFixed(1)}%)`);
  }
  console.log("");

  console.log("Chunks by chunk type:");
  const chunkTypes = Object.entries(stats.chunksByChunkType).sort(
    (a, b) => (b[1] ?? 0) - (a[1] ?? 0),
  );
  for (const [ct, n] of chunkTypes) {
    console.log(`- ${ct}: ${n}`);
  }
  console.log("");

  printRepresentativeChunkSamples(chunks);
}

async function runIndexCommand(argv: string[]): Promise<void> {
  const { positional, flags } = parseCliArgs(argv);
  const repoPath = path.resolve(positional[0] ?? process.cwd());
  const repoName = positional[1] ?? path.basename(repoPath);
  const chromaPath =
    flags["chroma-path"] ??
    flags["chromaPath"] ??
    process.env.AMRIT_CHROMADB_PATH ??
    defaultChromaPersistPath(repoPath);
  const port = Number(flags.port ?? process.env.AMRIT_CHROMADB_PORT ?? "8000");
  const host = flags.host ?? process.env.AMRIT_CHROMADB_HOST ?? "127.0.0.1";
  const collectionName =
    flags.collection ??
    process.env.AMRIT_CHROMADB_COLLECTION ??
    defaultCollectionName(repoName);
  const autoStart =
    flags["no-auto-chroma"] === undefined && flags["noAutoChroma"] === undefined;

  const log = (m: string) => console.log(`[index] ${m}`);
  log(`Repository path: ${repoPath}`);
  log(`Repo name: ${repoName}`);
  log(`Chroma persist directory: ${chromaPath}`);
  log(`Chroma HTTP: ${host}:${port}`);
  log(`Collection: ${collectionName}`);

  const loaded = await loadLocalRepository({ repoPath, repoName });
  log(`Loaded ${loaded.totalFiles} files.`);

  const { chunks, stats } = chunkIndexedFiles(loaded.files);
  log(`Chunked into ${stats.totalChunks} chunks (${stats.totalChars} chars).`);

  const store = await initializeVectorStore({
    persistDirectory: path.resolve(chromaPath),
    collectionName,
    host,
    port,
    autoStartChroma: autoStart,
    log,
  });

  try {
    const idx = await indexChunks(store, chunks, { log });
    log(`Upserted ${idx.upserted} vectors.`);
    log(`Collection total count: ${idx.collectionCount}`);
    log(`Manifest: ${idx.manifestPath}`);
    console.log("");
    console.log("Chunking summary:");
    console.log(`- totalChunks: ${stats.totalChunks}`);
    console.log(`- averageChunkSizeChars: ${stats.averageChunkSizeChars}`);
  } finally {
    await store.dispose();
  }
}

async function runAskCommand(argv: string[]): Promise<void> {
  const { positional, flags } = parseCliArgs(argv);
  const query = positional.join(" ").trim();
  if (!query) {
    console.error('Usage: amrit-brain ask "your question" [flags]');
    process.exitCode = 1;
    return;
  }

  const indexRepo = flags["index-repo"] ?? process.env.AMRIT_INDEX_REPO;
  const chromaPath = path.resolve(
    flags["chroma-path"] ??
      flags["chromaPath"] ??
      process.env.AMRIT_CHROMADB_PATH ??
      (indexRepo
        ? defaultChromaPersistPath(path.resolve(indexRepo))
        : path.join(process.cwd(), ".amrit", "chroma")),
  );
  const port = Number(flags.port ?? process.env.AMRIT_CHROMADB_PORT ?? "8000");
  const host = flags.host ?? process.env.AMRIT_CHROMADB_HOST ?? "127.0.0.1";
  const manifest = readIndexManifest(chromaPath);
  const collectionName =
    flags.collection ??
    process.env.AMRIT_CHROMADB_COLLECTION ??
    manifest?.collectionName;
  if (!collectionName) {
    console.error(
      "No collection name. Pass --collection <name> or set AMRIT_CHROMADB_COLLECTION, or run `index` first (writes manifest under chroma path).",
    );
    process.exitCode = 1;
    return;
  }
  const repoFilter = flags.repo ?? process.env.AMRIT_REPO_FILTER;
  const topK = Number(flags["top-k"] ?? flags.topK ?? "8");
  const autoStart =
    flags["no-auto-chroma"] === undefined && flags["noAutoChroma"] === undefined;

  const noRerank = flags["no-rerank"] !== undefined || flags.noRerank !== undefined;
  const debugRerank = flags["debug-rerank"] !== undefined || flags.debugRerank !== undefined;

  const log = (m: string) => console.log(`[ask] ${m}`);
  log(`Chroma path: ${chromaPath}`);
  log(`Collection: ${collectionName}`);
  log(`Query: ${query}`);

  const store = await initializeVectorStore({
    persistDirectory: chromaPath,
    collectionName,
    host,
    port,
    autoStartChroma: autoStart,
    log,
  });

  try {
    const t0 = Date.now();
    const hits = await searchChunks(store, query, topK, {
      repoName: repoFilter,
      log,
      rerank: !noRerank,
      debugRerank,
    });
    const ms = Date.now() - t0;
    console.log("");
    console.log(`Top ${hits.length} results (${ms} ms total):`);
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i]!;
      const simFinal =
        h.finalScore !== undefined
          ? `similarity=${h.similarity.toFixed(4)} final=${h.finalScore.toFixed(4)}`
          : `similarity=${h.similarity.toFixed(4)}`;
      console.log("");
      console.log(`--- #${i + 1} ${simFinal} ---`);
      console.log(`chunkId=${h.chunkId}`);
      console.log(`repo=${h.repoName} module=${h.moduleType} type=${h.chunkType}`);
      console.log(`file=${h.filepath} lines=${h.startLine}-${h.endLine}`);
      console.log(h.contentPreview);
    }
  } finally {
    await store.dispose();
  }
}

function printRepresentativeChunkSamples(chunks: IndexedChunk[]): void {
  console.log("Representative chunk samples (truncated body):");
  const seenTypes = new Set<string>();
  const maxTypes = 8;
  let shown = 0;

  for (const chunk of chunks) {
    const key = `${chunk.chunkType}:${chunk.moduleType}`;
    if (seenTypes.has(key)) {
      continue;
    }
    seenTypes.add(key);
    console.log("");
    console.log(
      `--- chunkId=${chunk.chunkId} type=${chunk.chunkType} module=${chunk.moduleType} lines=${chunk.startLine}-${chunk.endLine} ---`,
    );
    console.log(`filepath: ${chunk.filepath}`);
    const preview = truncate(chunk.content, 420);
    console.log(preview);
    shown += 1;
    if (shown >= maxTypes) {
      break;
    }
  }

  if (chunks.length > 0 && shown === 0) {
    for (const chunk of chunks.slice(0, 3)) {
      console.log("");
      console.log(`--- ${chunk.chunkId} ---`);
      console.log(truncate(chunk.content, 420));
    }
  }
}

function truncate(text: string, maxChars: number): string {
  const t = text.replace(/\r/g, "").trim();
  if (t.length <= maxChars) {
    return t;
  }
  return `${t.slice(0, maxChars)}…`;
}

function printUsage(): void {
  console.log("Usage:");
  console.log("  amrit-brain repo-loader-test [repoPath] [repoName]");
  console.log("  amrit-brain chunk-test [repoPath] [repoName]");
  console.log("  amrit-brain index <repoPath> [repoName] [flags]");
  console.log('  amrit-brain ask "natural language query" [flags]');
  console.log("");
  console.log("Index flags:");
  console.log("  --chroma-path <dir>   Chroma persistence dir (default: <repo>/.amrit/chroma or AMRIT_CHROMADB_PATH)");
  console.log("  --port <n>            Chroma server port (default 8000)");
  console.log("  --host <h>            Chroma bind host (default 127.0.0.1)");
  console.log("  --collection <name>   Collection name (default amrit_<repoName>)");
  console.log("  --no-auto-chroma      Do not spawn `chroma run`; expect a running server");
  console.log("");
  console.log("Ask flags:");
  console.log("  --chroma-path <dir>   Chroma persistence dir (default ./.amrit/chroma or AMRIT_CHROMADB_PATH)");
  console.log("  --index-repo <path>   Indexed repository root → <path>/.amrit/chroma (or AMRIT_INDEX_REPO)");
  console.log("  --collection <name>   Override manifest / AMRIT_CHROMADB_COLLECTION");
  console.log("  --repo <repoName>     Metadata filter on repoName");
  console.log("  --top-k <n>           Number of hits (default 8)");
  console.log("  --no-rerank           Disable metadata-aware reranking (raw Chroma order)");
  console.log("  --debug-rerank        Verbose rerank diagnostics");
  console.log("");
  console.log("ChromaDB: JS client uses HTTP. If nothing is listening, `index`/`ask` try");
  console.log("`chroma run` from PATH (install: pip install chromadb). npm's chroma CLI is not supported on Windows x64.");
  console.log("");
  console.log("Examples:");
  console.log("  amrit-brain repo-loader-test ../datasets/HWC-API");
  console.log("  amrit-brain chunk-test ../../datasets/HWC-API");
  console.log("  amrit-brain index ../datasets/HWC-API");
  console.log('  amrit-brain ask "How does immunization validation work?" --index-repo ../datasets/HWC-API');
}

function printDistribution(
  distribution: Record<ModuleType, number>,
  totalFiles: number,
): void {
  console.log("Module type distribution:");
  const orderedTypes: ModuleType[] = [
    "controller",
    "service",
    "auth",
    "fhir",
    "config",
    "utility",
    "other",
  ];

  for (const moduleType of orderedTypes) {
    const count = distribution[moduleType];
    const percentage = totalFiles === 0 ? 0 : (count / totalFiles) * 100;
    console.log(`- ${moduleType.padEnd(10)} ${String(count).padStart(4)} (${percentage.toFixed(1)}%)`);
  }
  console.log("");
}

function printSamplesPerModuleType(files: IndexedFile[]): void {
  const orderedTypes: ModuleType[] = [
    "controller",
    "service",
    "auth",
    "fhir",
    "config",
    "utility",
    "other",
  ];

  console.log("Sample files by module type (up to 5 each):");
  for (const moduleType of orderedTypes) {
    const matchingFiles = files.filter((file) => file.moduleType === moduleType).slice(0, 5);
    console.log(`\n${moduleType}:`);
    if (matchingFiles.length === 0) {
      console.log("- (none)");
      continue;
    }
    for (const file of matchingFiles) {
      console.log(`- ${file.filepath}`);
    }
  }
  console.log("");
}

function inspectOtherBucket(files: IndexedFile[]): void {
  const otherFiles = files.filter((file) => file.moduleType === "other");
  console.log(`Other bucket diagnostics: ${otherFiles.length} files`);
  if (otherFiles.length === 0) {
    console.log("- No files classified as other.");
    return;
  }

  const segmentCounts = new Map<string, number>();
  for (const file of otherFiles) {
    const segments = file.filepath
      .toLowerCase()
      .split(/[\\/]+/)
      .filter((segment) => segment.length > 0);
    for (const segment of segments) {
      segmentCounts.set(segment, (segmentCounts.get(segment) ?? 0) + 1);
    }
  }

  const topSegments = [...segmentCounts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 10);

  console.log("Top path segments in other:");
  for (const [segment, count] of topSegments) {
    console.log(`- ${segment}: ${count}`);
  }

  console.log("Sample 'other' files:");
  for (const file of otherFiles.slice(0, 5)) {
    console.log(`- ${file.filepath}`);
  }
}

main().catch((error: unknown) => {
  console.error("amrit-brain CLI failed.");
  if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error(String(error));
  }
  process.exitCode = 1;
});
