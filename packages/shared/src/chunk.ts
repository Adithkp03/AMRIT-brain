import type { ModuleType } from "./repository.js";

export type ChunkType =
  | "code_class"
  | "code_method"
  | "code_imports"
  | "code_block"
  | "annotation_group"
  | "markdown_section"
  | "markdown_paragraph"
  | "yaml_block"
  | "properties_section"
  | "config_block"
  | "generic";

export interface IndexedChunk {
  chunkId: string;
  repoName: string;
  filepath: string;
  moduleType: ModuleType;
  chunkType: ChunkType;
  content: string;
  chunkIndex: number;
  startLine: number;
  endLine: number;
  indexedAt: string;
  metadata: Record<string, unknown>;
}

export interface ChunkingStats {
  totalChunks: number;
  totalChars: number;
  averageChunkSizeChars: number;
  chunksByModuleType: Record<ModuleType, number>;
  chunksByChunkType: Partial<Record<ChunkType, number>>;
}

export interface ChunkingResult {
  chunks: IndexedChunk[];
  stats: ChunkingStats;
}
