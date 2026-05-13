import type { SemanticSearchHit } from "@amrit-brain/vector-search";

export interface SemanticSearchToolPayload {
  query: string;
  topK: number;
  rerank: boolean;
  hitCount: number;
  hits: SemanticSearchHit[];
}

export function formatSemanticSearchResult(payload: SemanticSearchToolPayload): string {
  return JSON.stringify(payload, null, 2);
}
