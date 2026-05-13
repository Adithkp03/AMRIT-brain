#!/usr/bin/env node

import path from "node:path";
import { loadLocalRepository } from "@amrit-brain/github-mcp";
import type { IndexedFile, ModuleType } from "@amrit-brain/shared";

async function main(): Promise<void> {
  const [, , command, providedRepoPath, providedRepoName] = process.argv;

  if (command !== "repo-loader-test") {
    printUsage();
    return;
  }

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

function printUsage(): void {
  console.log("Usage:");
  console.log("  amrit-brain repo-loader-test [repoPath] [repoName]");
  console.log("");
  console.log("Examples:");
  console.log("  amrit-brain repo-loader-test ../datasets/HWC-API");
  console.log("  amrit-brain repo-loader-test ../datasets/HWC-API AMRIT-HWC");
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
  console.error("Repository loader test failed.");
  if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error(String(error));
  }
  process.exitCode = 1;
});
