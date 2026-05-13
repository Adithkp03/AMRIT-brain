#!/usr/bin/env node

import path from "node:path";
import { loadLocalRepository } from "@amrit-brain/github-mcp";
import { chunkIndexedFiles } from "@amrit-brain/vector-search";
import type { IndexedChunk, IndexedFile, ModuleType } from "@amrit-brain/shared";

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
  console.log("");
  console.log("Examples:");
  console.log("  amrit-brain repo-loader-test ../datasets/HWC-API");
  console.log("  amrit-brain chunk-test ../../datasets/HWC-API");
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
