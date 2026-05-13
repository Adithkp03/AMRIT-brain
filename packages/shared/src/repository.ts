export type ModuleType =
  | "controller"
  | "service"
  | "auth"
  | "fhir"
  | "config"
  | "utility"
  | "other";

export interface IndexedFile {
  filepath: string;
  filename: string;
  extension: string;
  content: string;
  size: number;
  lastModified: string;
  repoName: string;
  moduleType: ModuleType;
}

export interface RepositoryLoadOptions {
  repoPath: string;
  repoName?: string;
  includeExtensions?: string[];
  excludeDirectories?: string[];
  excludeFileNames?: string[];
  priorityDirectories?: string[];
}

export interface RepositoryLoadResult {
  files: IndexedFile[];
  totalFiles: number;
  moduleTypeDistribution: Record<ModuleType, number>;
}
