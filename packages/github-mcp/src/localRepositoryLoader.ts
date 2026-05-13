import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import type {
  IndexedFile,
  ModuleType,
  RepositoryLoadOptions,
  RepositoryLoadResult,
} from "@amrit-brain/shared";

const DEFAULT_INCLUDE_EXTENSIONS = new Set([
  ".java",
  ".kt",
  ".ts",
  ".md",
  ".yml",
  ".properties",
]);

const DEFAULT_EXCLUDE_DIRECTORIES = new Set([
  "dto",
  "target",
  "build",
  "dist",
  "node_modules",
  ".git",
]);

const DEFAULT_EXCLUDE_FILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "bun.lock",
  "Cargo.lock",
  "composer.lock",
  "Pipfile.lock",
  "poetry.lock",
  "Gemfile.lock",
]);

const DEFAULT_PRIORITY_DIRECTORIES = [
  "controller",
  "service",
  "utils",
  "fhir",
  "resources",
];

interface InternalOptions {
  repoPath: string;
  repoName: string;
  includeExtensions: Set<string>;
  excludeDirectories: Set<string>;
  excludeFileNames: Set<string>;
  priorityDirectories: string[];
}

export async function loadLocalRepository(
  options: RepositoryLoadOptions,
): Promise<RepositoryLoadResult> {
  const normalized = normalizeOptions(options);
  const discoveredFiles = await collectFilesRecursively(
    normalized.repoPath,
    normalized,
  );
  const prioritizedFiles = sortByPriority(discoveredFiles, normalized.repoPath, {
    priorityDirectories: normalized.priorityDirectories,
  });

  const indexedFiles: IndexedFile[] = [];
  for (const absoluteFilePath of prioritizedFiles) {
    indexedFiles.push(await toIndexedFile(absoluteFilePath, normalized));
  }

  return {
    files: indexedFiles,
    totalFiles: indexedFiles.length,
    moduleTypeDistribution: buildDistribution(indexedFiles),
  };
}

function normalizeOptions(options: RepositoryLoadOptions): InternalOptions {
  const includeExtensions = new Set(
    (options.includeExtensions ?? [...DEFAULT_INCLUDE_EXTENSIONS]).map(
      (ext) => ext.toLowerCase(),
    ),
  );
  const excludeDirectories = new Set(
    (options.excludeDirectories ?? [...DEFAULT_EXCLUDE_DIRECTORIES]).map((dir) =>
      dir.toLowerCase(),
    ),
  );
  const excludeFileNames = new Set(
    (options.excludeFileNames ?? [...DEFAULT_EXCLUDE_FILES]).map((file) =>
      file.toLowerCase(),
    ),
  );
  const priorityDirectories = (options.priorityDirectories ??
    DEFAULT_PRIORITY_DIRECTORIES).map((dir) => dir.toLowerCase());

  return {
    repoPath: path.resolve(options.repoPath),
    repoName:
      options.repoName && options.repoName.trim().length > 0
        ? options.repoName.trim()
        : path.basename(path.resolve(options.repoPath)),
    includeExtensions,
    excludeDirectories,
    excludeFileNames,
    priorityDirectories,
  };
}

async function collectFilesRecursively(
  directoryPath: string,
  options: InternalOptions,
): Promise<string[]> {
  const entries = await readdir(directoryPath, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const entryPath = path.join(directoryPath, entry.name);

    if (entry.isDirectory()) {
      if (options.excludeDirectories.has(entry.name.toLowerCase())) {
        continue;
      }

      const nestedFiles = await collectFilesRecursively(entryPath, options);
      files.push(...nestedFiles);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    if (options.excludeFileNames.has(entry.name.toLowerCase())) {
      continue;
    }

    const extension = path.extname(entry.name).toLowerCase();
    if (!options.includeExtensions.has(extension)) {
      continue;
    }

    files.push(entryPath);
  }

  return files;
}

function sortByPriority(
  files: string[],
  repoPath: string,
  options: { priorityDirectories: string[] },
): string[] {
  return [...files].sort((left, right) => {
    const leftScore = resolvePriorityScore(left, repoPath, options);
    const rightScore = resolvePriorityScore(right, repoPath, options);

    if (leftScore !== rightScore) {
      return leftScore - rightScore;
    }

    return left.localeCompare(right);
  });
}

function resolvePriorityScore(
  filePath: string,
  repoPath: string,
  options: { priorityDirectories: string[] },
): number {
  const relativePath = path.relative(repoPath, filePath).toLowerCase();
  const segments = relativePath.split(path.sep);

  const foundIndex = options.priorityDirectories.findIndex((priorityDir) =>
    segments.includes(priorityDir),
  );

  return foundIndex === -1 ? options.priorityDirectories.length : foundIndex;
}

async function toIndexedFile(
  filePath: string,
  options: InternalOptions,
): Promise<IndexedFile> {
  const [rawContent, fileStats] = await Promise.all([
    readFile(filePath, "utf8"),
    stat(filePath),
  ]);

  const relativeFilePath = path.relative(options.repoPath, filePath);
  const extension = path.extname(filePath).toLowerCase();

  return {
    filepath: relativeFilePath,
    filename: path.basename(filePath),
    extension,
    content: rawContent,
    size: fileStats.size,
    lastModified: fileStats.mtime.toISOString(),
    repoName: options.repoName,
    moduleType: inferModuleType(relativeFilePath, path.basename(filePath), extension, rawContent),
  };
}

function inferModuleType(
  relativePath: string,
  filename: string,
  extension: string,
  content: string,
): ModuleType {
  const normalizedPath = relativePath.toLowerCase();
  const normalizedFilename = filename.toLowerCase();
  const normalizedContent = content.toLowerCase();
  const segments = normalizedPath.split(/[\\/]+/);

  // Keep controller inference stable and deterministic.
  if (
    segments.includes("controller") ||
    normalizedFilename.includes("controller") ||
    normalizedContent.includes("@restcontroller") ||
    normalizedContent.includes("@controller")
  ) {
    return "controller";
  }

  let serviceScore = 0;
  let authScore = 0;
  let fhirScore = 0;
  let configScore = 0;
  let utilityScore = 0;

  if (segments.includes("service")) {
    serviceScore += 4;
  }
  if (normalizedFilename.includes("service")) {
    serviceScore += 3;
  }
  if (normalizedContent.includes("@service")) {
    serviceScore += 4;
  }
  if (
    normalizedFilename.includes("repository") ||
    normalizedContent.includes("@repository")
  ) {
    serviceScore += 2;
  }

  if (
    normalizedPath.includes("auth") ||
    normalizedPath.includes("security") ||
    normalizedPath.includes("jwt")
  ) {
    authScore += 4;
  }
  if (
    normalizedFilename.includes("auth") ||
    normalizedFilename.includes("security") ||
    normalizedFilename.includes("jwt") ||
    normalizedFilename.includes("token") ||
    normalizedFilename.includes("filter") ||
    normalizedFilename.includes("interceptor")
  ) {
    authScore += 3;
  }
  if (
    normalizedContent.includes("@enablewebsecurity") ||
    normalizedContent.includes("securityfilterchain") ||
    normalizedContent.includes("authentication") ||
    normalizedContent.includes("userdetailsservice") ||
    normalizedContent.includes("bearer ") ||
    normalizedContent.includes("jwts.")
  ) {
    authScore += 3;
  }

  if (segments.includes("fhir") || normalizedFilename.includes("fhir")) {
    fhirScore += 4;
  }
  if (
    normalizedContent.includes("org.hl7.fhir") ||
    normalizedContent.includes("ca.uhn.fhir")
  ) {
    fhirScore += 3;
  }

  if (segments.includes("resources")) {
    configScore += 4;
  }
  if (extension === ".yml" || extension === ".properties") {
    configScore += 4;
  }
  if (
    normalizedFilename.includes("config") ||
    normalizedFilename.includes("application.") ||
    normalizedFilename.includes("logback") ||
    normalizedFilename.includes("bootstrap")
  ) {
    configScore += 3;
  }
  if (
    normalizedContent.includes("@configuration") ||
    normalizedContent.includes("@bean") ||
    normalizedContent.includes("@value(") ||
    normalizedContent.includes("@configurationproperties")
  ) {
    configScore += 3;
  }

  if (segments.includes("utils") || segments.includes("util")) {
    utilityScore += 4;
  }
  if (
    normalizedFilename.includes("util") ||
    normalizedFilename.includes("utils") ||
    normalizedFilename.includes("helper") ||
    normalizedFilename.includes("mapper") ||
    normalizedFilename.includes("validator") ||
    normalizedFilename.includes("constant") ||
    normalizedFilename.includes("exception")
  ) {
    utilityScore += 3;
  }
  if (
    segments.includes("common") ||
    segments.includes("mapper") ||
    segments.includes("validator") ||
    segments.includes("exception") ||
    segments.includes("request") ||
    segments.includes("response")
  ) {
    utilityScore += 2;
  }
  if (
    normalizedContent.includes("@component") ||
    normalizedContent.includes("static final")
  ) {
    utilityScore += 1;
  }

  const scores: Array<[ModuleType, number]> = [
    ["service", serviceScore],
    ["auth", authScore],
    ["fhir", fhirScore],
    ["config", configScore],
    ["utility", utilityScore],
  ];

  const sorted = scores.sort((a, b) => b[1] - a[1]);
  const topMatch = sorted[0];
  if (!topMatch || topMatch[1] <= 0) {
    return "other";
  }

  return topMatch[0];
}

function buildDistribution(
  files: IndexedFile[],
): Record<ModuleType, number> {
  const distribution: Record<ModuleType, number> = {
    controller: 0,
    service: 0,
    auth: 0,
    fhir: 0,
    config: 0,
    utility: 0,
    other: 0,
  };

  for (const file of files) {
    distribution[file.moduleType] += 1;
  }

  return distribution;
}
