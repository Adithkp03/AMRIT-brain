import type { ChunkType, ModuleType } from "@amrit-brain/shared";
import type { QueryIntent } from "./queryIntent.js";
import type { RerankWeights } from "./rerankWeights.js";

function basename(filepath: string): string {
  const n = filepath.replace(/\\/g, "/");
  const i = n.lastIndexOf("/");
  return i === -1 ? n : n.slice(i + 1);
}

function isLikelyDataHolderFilename(filepath: string): boolean {
  const b = basename(filepath);
  return /(?:DTO|Dto|Wrapper|RequestOBJ|ResponseOBJ|RequestObj|ResponseObj|DataModel|DataHolder|Payload|VO\.java|VO\.kt|VO\.ts)/i.test(
    b,
  );
}

const FIELD_LINE_RE =
  /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:public|private|protected|internal)\s+(?:static\s+)?(?:final\s+)?[\w<>,\[\].\s]+\s+\w+\s*;\s*$/;

function lineSpan(startLine: number, endLine: number): number {
  if (startLine <= 0 || endLine <= 0) {
    return 1;
  }
  return Math.max(1, endLine - startLine + 1);
}

function fieldLineRatio(text: string): number {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return 0;
  }
  let fields = 0;
  for (const line of lines) {
    if (FIELD_LINE_RE.test(line)) {
      fields++;
    }
  }
  return fields / lines.length;
}

function getterSetterHeavy(text: string): boolean {
  const matches = text.match(/\b(?:get|is|set)([A-Z]\w*)\s*\(/g);
  if (!matches || matches.length < 4) {
    return false;
  }
  const lineCount = Math.max(1, text.split("\n").length);
  return matches.length / lineCount > 0.12;
}

export interface NoiseBreakdown {
  total: number;
  reasons: string[];
}

export function computeNoisePenalty(input: {
  filepath: string;
  contentPreview: string;
  chunkType: ChunkType;
  moduleType: ModuleType;
  startLine: number;
  endLine: number;
  intent: QueryIntent;
  weights: RerankWeights;
}): NoiseBreakdown {
  const reasons: string[] = [];
  let total = 0;
  const preview = input.contentPreview;

  if (isLikelyDataHolderFilename(input.filepath)) {
    total += 0.07;
    reasons.push("dto_or_wrapper_filename");
  }

  const lines = lineSpan(input.startLine, input.endLine);
  if (preview.length < input.weights.tinyChunkPreviewChars || lines <= input.weights.tinyChunkMaxLines) {
    total += 0.035;
    reasons.push("tiny_chunk");
  }

  if (input.chunkType === "annotation_group" && preview.length < 360) {
    total += 0.04;
    reasons.push("annotation_light");
  }

  if (input.chunkType === "code_class") {
    const nonEmptyLines = preview.split(/\r?\n/).filter((l) => l.trim()).length;
    const ratio =
      nonEmptyLines >= input.weights.minLinesForFieldRatio ? fieldLineRatio(preview) : 0;
    if (ratio >= input.weights.fieldLineRatioThreshold) {
      total += 0.055;
      reasons.push("field_heavy_class");
    }
  }

  if (getterSetterHeavy(preview) && input.chunkType !== "code_method") {
    total += 0.045;
    reasons.push("getter_setter_heavy");
  }

  if (input.intent === "workflow" && (input.chunkType === "code_imports" || input.moduleType === "other")) {
    total += 0.02;
    reasons.push("workflow_low_signal_module");
  }

  if (input.intent === "crudData" && input.chunkType === "code_method") {
    total += 0.015;
    reasons.push("crud_query_vs_method");
  }

  total = Math.min(input.weights.maxNoisePenalty, total);
  return { total, reasons };
}
