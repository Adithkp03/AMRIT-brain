import type { ModuleType } from "@amrit-brain/shared";

/** Tunable weights: keep adjustments small so semantic similarity stays dominant. */
export interface RerankWeights {
  /** Added for high-signal module types (additive to similarity in [0,1]). */
  moduleBoost: Record<ModuleType, number>;
  /** Max total noise penalty per hit (caps stacked heuristics). */
  maxNoisePenalty: number;
  /** Chroma retrieves `topK * candidateMultiplier` hits before reranking (capped). */
  candidateMultiplier: number;
  maxChromaCandidates: number;
  /** Per duplicate filepath already placed above in ranked list. */
  diversityDecayPerPriorSameFile: number;
  /** Intent-specific module boosts (additive, on top of moduleBoost). */
  intentModuleBoost: {
    workflow: Partial<Record<ModuleType, number>>;
    authentication: Partial<Record<ModuleType, number>>;
    validation: Partial<Record<ModuleType, number>>;
    configuration: Partial<Record<ModuleType, number>>;
    crudData: Partial<Record<ModuleType, number>>;
  };
  /** Tiny chunk: preview length threshold (chars). */
  tinyChunkPreviewChars: number;
  /** Short span in lines → mild penalty. */
  tinyChunkMaxLines: number;
  /** Field-line ratio above this → data-holder penalty. */
  fieldLineRatioThreshold: number;
  /** Minimum lines in preview to compute ratio. */
  minLinesForFieldRatio: number;
}

export const DEFAULT_RERANK_WEIGHTS: RerankWeights = {
  moduleBoost: {
    service: 0.08,
    controller: 0.08,
    auth: 0.12,
    fhir: 0.1,
    config: 0.02,
    utility: 0.02,
    other: 0,
  },
  maxNoisePenalty: 0.14,
  candidateMultiplier: 2,
  maxChromaCandidates: 96,
  diversityDecayPerPriorSameFile: 0.028,
  intentModuleBoost: {
    workflow: { service: 0.04, controller: 0.04 },
    authentication: { auth: 0.05, controller: 0.03 },
    validation: { fhir: 0.04, service: 0.02 },
    configuration: { config: 0.06 },
    crudData: {},
  },
  tinyChunkPreviewChars: 220,
  tinyChunkMaxLines: 8,
  fieldLineRatioThreshold: 0.55,
  minLinesForFieldRatio: 4,
};

export function mergeRerankWeights(partial?: Partial<RerankWeights>): RerankWeights {
  if (!partial) {
    return { ...DEFAULT_RERANK_WEIGHTS, moduleBoost: { ...DEFAULT_RERANK_WEIGHTS.moduleBoost } };
  }
  return {
    ...DEFAULT_RERANK_WEIGHTS,
    ...partial,
    moduleBoost: { ...DEFAULT_RERANK_WEIGHTS.moduleBoost, ...partial.moduleBoost },
    intentModuleBoost: {
      workflow: {
        ...DEFAULT_RERANK_WEIGHTS.intentModuleBoost.workflow,
        ...partial.intentModuleBoost?.workflow,
      },
      authentication: {
        ...DEFAULT_RERANK_WEIGHTS.intentModuleBoost.authentication,
        ...partial.intentModuleBoost?.authentication,
      },
      validation: {
        ...DEFAULT_RERANK_WEIGHTS.intentModuleBoost.validation,
        ...partial.intentModuleBoost?.validation,
      },
      configuration: {
        ...DEFAULT_RERANK_WEIGHTS.intentModuleBoost.configuration,
        ...partial.intentModuleBoost?.configuration,
      },
      crudData: {
        ...DEFAULT_RERANK_WEIGHTS.intentModuleBoost.crudData,
        ...partial.intentModuleBoost?.crudData,
      },
    },
  };
}
