import type { ModuleType } from "@amrit-brain/shared";
import type { RerankBreakdown, VectorSearchHit } from "../vectorSearchTypes.js";
import { computeNoisePenalty } from "./noiseHeuristics.js";
import { detectQueryIntent, type QueryIntent } from "./queryIntent.js";
import { mergeRerankWeights, type RerankWeights } from "./rerankWeights.js";

export interface RerankVectorSearchHitsOptions {
  weights?: Partial<RerankWeights>;
  /** Emit per-hit diagnostics. */
  debug?: boolean;
  log?: (message: string) => void;
}

function intentBoostForModule(intent: QueryIntent, module: ModuleType, w: RerankWeights): number {
  if (intent === "none") {
    return 0;
  }
  const table = w.intentModuleBoost[intent];
  if (!table) {
    return 0;
  }
  return table[module] ?? 0;
}

/**
 * Post-retrieval rerank: preserves `similarity` on each hit; sets `finalScore` + optional `rerank` breakdown.
 * Sorts by `finalScore` descending.
 */
export function rerankVectorSearchHits(
  hits: VectorSearchHit[],
  query: string,
  topK: number,
  options?: RerankVectorSearchHitsOptions,
): VectorSearchHit[] {
  const w = mergeRerankWeights(options?.weights);
  const intent = detectQueryIntent(query);
  const log = options?.log ?? (() => {});

  const scored = hits.map((hit) => {
    const metadataBoost = w.moduleBoost[hit.moduleType] ?? 0;
    const { total: noisePenalty, reasons: noiseReasons } = computeNoisePenalty({
      filepath: hit.filepath,
      contentPreview: hit.contentPreview,
      chunkType: hit.chunkType,
      moduleType: hit.moduleType,
      startLine: hit.startLine,
      endLine: hit.endLine,
      intent,
      weights: w,
    });
    const intentBoost = intentBoostForModule(intent, hit.moduleType, w);
    const preDiversityScore = hit.similarity + metadataBoost - noisePenalty + intentBoost;

    const breakdown: RerankBreakdown = {
      semanticSimilarity: hit.similarity,
      metadataBoost,
      noisePenalty,
      intentBoost,
      diversityDecay: 0,
      preDiversityScore,
      finalScore: preDiversityScore,
      queryIntent: intent,
      noiseReasons,
    };

    if (options?.debug) {
      log(
        `[rerank] chunk=${hit.chunkId.slice(0, 12)}… sim=${hit.similarity.toFixed(4)} +meta=${metadataBoost.toFixed(3)} -noise=${noisePenalty.toFixed(3)} +intent=${intentBoost.toFixed(3)} → preDiv=${preDiversityScore.toFixed(4)} intent=${intent} noise=[${noiseReasons.join(",")}] file=${hit.filepath}`,
      );
    }

    return { hit, breakdown };
  });

  scored.sort((a, b) => b.breakdown.preDiversityScore - a.breakdown.preDiversityScore);

  const filepathPriorCount = new Map<string, number>();
  const out: VectorSearchHit[] = [];

  for (const row of scored) {
    const fp = row.hit.filepath.replace(/\\/g, "/");
    const prior = filepathPriorCount.get(fp) ?? 0;
    const diversityDecay = prior * w.diversityDecayPerPriorSameFile;
    filepathPriorCount.set(fp, prior + 1);

    row.breakdown.diversityDecay = diversityDecay;
    row.breakdown.finalScore = row.breakdown.preDiversityScore - diversityDecay;

    if (options?.debug) {
      log(
        `[rerank] … diversity prior=${prior} decay=${diversityDecay.toFixed(4)} final=${row.breakdown.finalScore.toFixed(4)}`,
      );
    }

    out.push({
      ...row.hit,
      finalScore: row.breakdown.finalScore,
      rerank: row.breakdown,
    });
  }

  out.sort((a, b) => (b.finalScore ?? b.similarity) - (a.finalScore ?? a.similarity));

  return out.slice(0, topK);
}
