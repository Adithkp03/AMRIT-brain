import { createHash } from "node:crypto";
import type {
  ChunkingResult,
  ChunkingStats,
  ChunkType,
  IndexedChunk,
  IndexedFile,
  ModuleType,
} from "@amrit-brain/shared";
import {
  isMostlyLicenseNoise,
  preprocessCodeLines,
  preprocessMarkdownLines,
  preprocessPropertiesLines,
  preprocessYamlLines,
} from "./preprocess.js";

type ChunkDraft = Omit<IndexedChunk, "chunkIndex" | "indexedAt">;

/** Avoid tiny fragments (characters). */
const MIN_CHUNK_CHARS = 180;
/** Avoid oversized chunks (characters). */
const MAX_CHUNK_CHARS = 4200;
/** Prefer merging up toward this size when combining small adjacent segments. */
const TARGET_MERGE_CHARS = 1400;

function extensionOf(file: IndexedFile): string {
  return file.extension.toLowerCase();
}

function hashChunkId(parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 20);
}

function finalizeDrafts(
  drafts: ChunkDraft[],
  lineOffset: number,
  file: IndexedFile,
): ChunkDraft[] {
  const out: ChunkDraft[] = [];
  for (const d of drafts) {
    if (isMostlyLicenseNoise(d.content)) {
      continue;
    }
    const startLine = d.startLine + lineOffset;
    const endLine = d.endLine + lineOffset;
    out.push({
      ...d,
      startLine,
      endLine,
      chunkId: hashChunkId([
        file.repoName,
        file.filepath,
        String(startLine),
        String(endLine),
        d.content.slice(0, 120),
      ]),
      metadata: {
        ...d.metadata,
        preprocessLineOffset: lineOffset,
      },
    });
  }
  return out;
}

function buildStats(chunks: IndexedChunk[]): ChunkingStats {
  const moduleKeys: ModuleType[] = [
    "controller",
    "service",
    "auth",
    "fhir",
    "config",
    "utility",
    "other",
  ];
  const chunksByModuleType = Object.fromEntries(
    moduleKeys.map((k) => [k, 0]),
  ) as Record<ModuleType, number>;
  const chunksByChunkType: Partial<Record<ChunkType, number>> = {};

  let totalChars = 0;
  for (const c of chunks) {
    totalChars += c.content.length;
    chunksByModuleType[c.moduleType] += 1;
    chunksByChunkType[c.chunkType] = (chunksByChunkType[c.chunkType] ?? 0) + 1;
  }

  return {
    totalChunks: chunks.length,
    totalChars,
    averageChunkSizeChars:
      chunks.length === 0 ? 0 : Math.round(totalChars / chunks.length),
    chunksByModuleType,
    chunksByChunkType,
  };
}

interface LineRange {
  startLine: number;
  endLine: number;
  chunkType: ChunkType;
  /** True for 2nd+ segments when an oversized method body was split. */
  methodBodyContinuation?: boolean;
  methodBodyContinuationPart?: number;
  methodBodyContinuationTotal?: number;
}

function isJavaOrKotlin(ext: string): boolean {
  return ext === ".java" || ext === ".kt";
}

/**
 * Split boundary at `lineIdx` starts a new chunk at that line; avoid obvious
 * mid-control-flow starts inside method bodies (heuristic).
 */
function isProbableBadChunkStartLine(
  lines: string[],
  lineIdx: number,
  ext: string,
): boolean {
  if (lineIdx <= 0 || lineIdx >= lines.length) {
    return false;
  }
  const t = (lines[lineIdx] ?? "").trim();
  if (t.length === 0) {
    return false;
  }
  if (/^(if|for|while|do)\s*\(/.test(t)) {
    return true;
  }
  if (/^else(\s+if\b|\s*\{|\s*$)/.test(t)) {
    return true;
  }
  if (/^(catch|finally)\b/.test(t)) {
    return true;
  }
  if (/^switch\s*\(/.test(t)) {
    return true;
  }
  if (/^(case\s+.+:|default\s*:)/.test(t)) {
    return true;
  }
  if (ext === ".kt" && /^\w[\w.`]*\s*->\s*/.test(t)) {
    return true;
  }
  return false;
}

function refineSplitIndicesForJvm(
  lines: string[],
  splitIndices: number[],
  ext: string,
): number[] {
  if (!isJavaOrKotlin(ext)) {
    return splitIndices;
  }
  const sorted = [...new Set(splitIndices)].sort((a, b) => a - b);
  if (sorted.length <= 2) {
    return sorted;
  }
  const removable = new Set<number>();
  for (let k = 1; k < sorted.length - 1; k++) {
    const boundary = sorted[k];
    if (boundary === undefined) {
      continue;
    }
    if (!isProbableBadChunkStartLine(lines, boundary, ext)) {
      continue;
    }
    const prev = sorted[k - 1] ?? 0;
    const next = sorted[k + 1] ?? lines.length;
    const mergedEnd = next - 1;
    if (mergedEnd < prev) {
      continue;
    }
    if (charLen(lines, prev, mergedEnd) <= MAX_CHUNK_CHARS) {
      removable.add(boundary);
    }
  }
  return sorted.filter((i) => !removable.has(i));
}

function isPreferredInteriorSplitLine(lines: string[], lineIdx: number): boolean {
  if (lineIdx < 0 || lineIdx >= lines.length) {
    return false;
  }
  const raw = lines[lineIdx] ?? "";
  const t = raw.trim();
  if (t.length === 0) {
    return true;
  }
  if (/^}\s*(else\s+if|else|catch|finally)\b/.test(t)) {
    return true;
  }
  if (/^}\s*$/.test(t)) {
    return true;
  }
  if (/^}\s*while\s*\(/.test(t)) {
    return true;
  }
  return false;
}

/** Java method with `{` on same line (legacy regex). */
const METHOD_JAVA_LINE =
  /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:public|private|protected|static|final|abstract|synchronized|native|default|strictfp|\s)*[\w.<>,\[\]\s]+\s+\w+\s*\([^)]*\)\s*(?:throws\s+[\w\s,.]+)?\s*\{/;
/** Java method / ctor head when `{` is on the following line. */
const METHOD_JAVA_HEAD_NO_BRACE =
  /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:public|private|protected|static|final|abstract|synchronized|native|default|strictfp|\s)*[\w.<>,\[\]\s]+\s+\w+\s*\([^)]*\)\s*(?:throws\s+[\w\s,.]+)?\s*$/;
/** Likely constructor: `public Foo(` — exclude `class` keyword lines. */
const METHOD_JAVA_CTOR_HEAD =
  /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:public|private|protected)\s+\w+\s*\([^)]*\)\s*(?:throws\s+[\w\s,.]+)?\s*$/;
const METHOD_KT_LINE =
  /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:override\s+)?(?:public|private|protected|internal)?\s*(?:suspend\s+)?(?:inline\s+)?fun\s+\w+\s*[<(]/;
const METHOD_KT_FUN_HEAD =
  /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:override\s+)?(?:public|private|protected|internal)?\s*(?:suspend\s+)?(?:inline\s+)?fun\s+\w+/;

function nextLineOpensBrace(next: string | undefined): boolean {
  const n = (next ?? "").trim();
  return n.startsWith("{");
}

function looksLikeJavaMethodDeclaration(line: string, next: string | undefined): boolean {
  if (METHOD_JAVA_LINE.test(line)) {
    return true;
  }
  if (METHOD_JAVA_HEAD_NO_BRACE.test(line) && nextLineOpensBrace(next)) {
    return true;
  }
  if (
    METHOD_JAVA_CTOR_HEAD.test(line) &&
    !/\bclass\b/.test(line) &&
    nextLineOpensBrace(next)
  ) {
    return true;
  }
  if (/^\s*(?:public|private|protected)[\w<>,\s]+\w+\s*\(/.test(line)) {
    return true;
  }
  return false;
}

function looksLikeKotlinFunDeclaration(line: string, next: string | undefined): boolean {
  if (METHOD_KT_LINE.test(line)) {
    return true;
  }
  if (
    METHOD_KT_FUN_HEAD.test(line) &&
    !/\{/.test(line) &&
    nextLineOpensBrace(next)
  ) {
    return true;
  }
  return false;
}

function looksLikeTsMethodDeclaration(line: string, next: string | undefined): boolean {
  const methodTs =
    /^\s*(?:async\s+)?(?:public|private|protected|readonly|static|\s)*\w+\s*\([^)]*\)\s*(?::\s*[\w<>\s|&\[\]]+)?\s*\{?/;
  if (methodTs.test(line) && /\{/.test(line)) {
    return true;
  }
  if (
    methodTs.test(line) &&
    !/\{/.test(line) &&
    nextLineOpensBrace(next)
  ) {
    return true;
  }
  return false;
}

function firstNonBlankIndex(lines: string[], start: number, end: number): number {
  for (let i = start; i <= end; i++) {
    if (((lines[i] ?? "").trim()).length > 0) {
      return i;
    }
  }
  return start;
}

/**
 * First line in [start,end] that is not blank or a full-line / block comment fragment,
 * so Javadoc above a method does not force `code_block` for the whole span.
 */
function firstPrimaryLineIndexForInfer(
  lines: string[],
  start: number,
  end: number,
): number {
  let i = start;
  let inBlockComment = false;
  while (i <= end) {
    const line = lines[i] ?? "";
    const t = line.trim();
    if (!inBlockComment) {
      if (t.length === 0) {
        i++;
        continue;
      }
      if (t.startsWith("//")) {
        i++;
        continue;
      }
      if (t.startsWith("/*") || t.startsWith("/**")) {
        if (t.includes("*/")) {
          i++;
          continue;
        }
        inBlockComment = true;
        i++;
        continue;
      }
      return i;
    }
    if (t.includes("*/")) {
      inBlockComment = false;
    }
    i++;
  }
  return start;
}

function inferPrimaryChunkType(
  lines: string[],
  start: number,
  end: number,
  ext: string,
): ChunkType {
  const i =
    ext === ".java" || ext === ".kt" || ext === ".ts"
      ? firstPrimaryLineIndexForInfer(lines, start, end)
      : firstNonBlankIndex(lines, start, end);
  const line = lines[i] ?? "";
  const head = line.trim();
  const j = firstNonBlankIndex(lines, i + 1, end);
  const next = j <= end ? lines[j] : undefined;

  if (head.startsWith("import ")) {
    return "code_imports";
  }
  if (/^\s*package\b/.test(line)) {
    return "code_block";
  }
  if (/^\s*@\w+/.test(line)) {
    return "annotation_group";
  }
  if (
    /^\s*(?:@\w+\s+)*(?:public|private|protected|abstract|final|\s)*(?:class|interface|enum)\s+\w+/.test(
      line,
    ) ||
    /^\s*(?:object|enum\s+class)\s+\w+/.test(line) ||
    /^\s*(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:class|interface|enum)\s+\w+/.test(line)
  ) {
    return "code_class";
  }

  const isKt = ext === ".kt";
  const isTs = ext === ".ts";
  if (isKt && looksLikeKotlinFunDeclaration(line, next)) {
    return "code_method";
  }
  if (isTs && looksLikeTsMethodDeclaration(line, next)) {
    return "code_method";
  }
  if (!isKt && !isTs && looksLikeJavaMethodDeclaration(line, next)) {
    return "code_method";
  }

  if (
    /fun\s+\w+/.test(line) ||
    /(?:public|private|protected)\s+[\w<>,\s]+\s+\w+\s*\(/.test(line) ||
    (/^\s*(?:async\s+)?\w+\s*\(/.test(line) && /\{/.test(line))
  ) {
    return "code_method";
  }

  return "code_block";
}

function mergedCodeChunkType(a: ChunkType, b: ChunkType): ChunkType {
  if (a === b) {
    return a;
  }
  if (
    (a === "code_class" && b === "code_method") ||
    (a === "code_method" && b === "code_class")
  ) {
    return "code_block";
  }
  if (
    (a === "code_block" && b === "code_class") ||
    (a === "code_class" && b === "code_block")
  ) {
    return "code_block";
  }
  if (a === "code_method" || b === "code_method") {
    return "code_method";
  }
  if (
    (a === "annotation_group" && b === "code_class") ||
    (a === "code_class" && b === "annotation_group")
  ) {
    // Otherwise block + annotations + class header becomes `code_class` and hides imports/package.
    return "code_block";
  }
  if (a === "code_class" || b === "code_class") {
    return "code_class";
  }
  if (a === "annotation_group" || b === "annotation_group") {
    return "annotation_group";
  }
  return "code_block";
}

function promoteMethodLikeCodeBlocks(
  lines: string[],
  ranges: LineRange[],
  ext: string,
): LineRange[] {
  if (ext !== ".java" && ext !== ".kt" && ext !== ".ts") {
    return ranges;
  }
  return ranges.map((r) => {
    if (r.chunkType !== "code_block") {
      return r;
    }
    const start = r.startLine - 1;
    const end = r.endLine - 1;
    if (inferPrimaryChunkType(lines, start, end, ext) === "code_method") {
      return { ...r, chunkType: "code_method" };
    }
    return r;
  });
}

/**
 * 0-based index of the line containing the opening `{` of a method starting near `startIdx`, or -1.
 */
function findMethodOpeningBraceLineIdx(
  lines: string[],
  startIdx: number,
  endIdx: number,
  ext: string,
): number {
  const isKt = ext === ".kt";
  let i = startIdx;
  const maxScan = Math.min(endIdx, startIdx + 80);
  while (i <= maxScan) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (/^\s*@\w+/.test(line)) {
      i++;
      continue;
    }
    const looksMethod =
      (!isKt && looksLikeJavaMethodDeclaration(line, lines[i + 1])) ||
      (isKt && looksLikeKotlinFunDeclaration(line, lines[i + 1]));
    if (looksMethod) {
      let j = i;
      while (j <= endIdx && j <= i + 60) {
        const lj = lines[j] ?? "";
        if (/{/.test(lj)) {
          return j;
        }
        j++;
      }
      return i;
    }
    if (!isKt && /^\s*(?:public|private|protected)[\w<>,\s]+\w+\s*\(/.test(line)) {
      let j = i;
      while (j <= endIdx && j <= i + 60) {
        const lj = lines[j] ?? "";
        if (/{/.test(lj)) {
          return j;
        }
        j++;
      }
    }
    if (isKt && /^\s*fun\s+\w+/.test(line)) {
      let j = i;
      while (j <= endIdx && j <= i + 60) {
        const lj = lines[j] ?? "";
        if (/{/.test(lj)) {
          return j;
        }
        j++;
      }
      return i;
    }
    i++;
  }
  return -1;
}

function maxEndLineWithinBudget(
  lines: string[],
  startIdx: number,
  endIdx: number,
  minEndIdx: number,
): number {
  let lo = startIdx;
  let hi = endIdx;
  let best = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const len = charLen(lines, startIdx, mid);
    if (len <= MAX_CHUNK_CHARS && mid >= minEndIdx) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (best >= 0) {
    return best;
  }
  return Math.min(endIdx, Math.max(startIdx, minEndIdx));
}

function refineEndToPreferredBoundary(
  lines: string[],
  startIdx: number,
  maxEnd: number,
  minEnd: number,
): number {
  let pick = maxEnd;
  for (let i = maxEnd; i >= startIdx && i >= minEnd; i--) {
    if (isPreferredInteriorSplitLine(lines, i)) {
      pick = i;
      break;
    }
  }
  if (pick < minEnd) {
    pick = maxEnd;
  }
  if (charLen(lines, startIdx, pick) > MAX_CHUNK_CHARS) {
    pick = maxEnd;
  }
  return pick;
}

function splitLargeCodeRangeJvm(lines: string[], range: LineRange, ext: string): LineRange[] {
  const startIdx = range.startLine - 1;
  const endIdx = range.endLine - 1;
  const len = charLen(lines, startIdx, endIdx);
  if (len <= MAX_CHUNK_CHARS) {
    return [range];
  }
  if (startIdx > endIdx) {
    return [range];
  }

  let minFirstEndIdx = startIdx;
  const preserveMethodSignature =
    range.chunkType === "code_method" ||
    range.chunkType === "annotation_group" ||
    (range.chunkType === "code_block" &&
      inferPrimaryChunkType(lines, startIdx, endIdx, ext) === "code_method");
  if (preserveMethodSignature) {
    const braceLine = findMethodOpeningBraceLineIdx(lines, startIdx, endIdx, ext);
    if (braceLine >= 0) {
      minFirstEndIdx = Math.max(minFirstEndIdx, braceLine);
    }
  }

  const parts: LineRange[] = [];
  let pos = startIdx;
  let part = 0;

  while (pos <= endIdx) {
    const minEndThis = part === 0 ? Math.max(pos, minFirstEndIdx) : pos;
    let maxEnd = maxEndLineWithinBudget(lines, pos, endIdx, minEndThis);
    if (maxEnd < minEndThis) {
      maxEnd = Math.min(endIdx, minEndThis);
    }
    maxEnd = Math.max(maxEnd, pos);
    if (part > 0 || maxEnd < endIdx) {
      maxEnd = refineEndToPreferredBoundary(lines, pos, maxEnd, minEndThis);
    }

    const inferred = inferPrimaryChunkType(lines, pos, maxEnd, ext);
    let chunkType: ChunkType;
    if (part === 0 && (range.chunkType === "code_method" || range.chunkType === "annotation_group")) {
      chunkType = range.chunkType;
    } else if (inferred === "code_method") {
      chunkType = "code_method";
    } else if (part === 0) {
      chunkType = range.chunkType;
    } else {
      chunkType = "code_block";
    }

    parts.push({
      startLine: pos + 1,
      endLine: maxEnd + 1,
      chunkType,
      methodBodyContinuation: part > 0 ? true : undefined,
      methodBodyContinuationPart: undefined,
      methodBodyContinuationTotal: undefined,
    });

    pos = maxEnd + 1;
    part += 1;
    if (maxEnd >= endIdx) {
      break;
    }
  }

  const n = parts.length;
  for (let i = 0; i < n; i++) {
    const p = parts[i]!;
    if (n > 1) {
      p.methodBodyContinuationPart = i + 1;
      p.methodBodyContinuationTotal = n;
      p.methodBodyContinuation = i > 0;
    }
  }

  return parts.length > 0 ? parts : [range];
}

function splitLargeRange(lines: string[], range: LineRange, ext: string): LineRange[] {
  const startIdx = range.startLine - 1;
  const endIdx = range.endLine - 1;
  const len = charLen(lines, startIdx, endIdx);
  if (len <= MAX_CHUNK_CHARS) {
    return [range];
  }

  if (startIdx >= endIdx) {
    return [range];
  }

  if (isJavaOrKotlin(ext)) {
    return splitLargeCodeRangeJvm(lines, range, ext);
  }

  const mid = Math.floor((startIdx + endIdx) / 2);
  const weakenedType =
    range.chunkType === "code_class" ? "code_block" : range.chunkType;

  const left: LineRange = {
    startLine: startIdx + 1,
    endLine: mid + 1,
    chunkType: weakenedType,
  };
  const right: LineRange = {
    startLine: mid + 2,
    endLine: endIdx + 1,
    chunkType: weakenedType,
  };

  const parts: LineRange[] = [];
  if (left.startLine <= left.endLine) {
    parts.push(...splitLargeRange(lines, left, ext));
  }
  if (right.startLine <= right.endLine) {
    parts.push(...splitLargeRange(lines, right, ext));
  }

  return parts.length > 0 ? parts : [range];
}

function linesFromContent(content: string): string[] {
  return content.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}

function sliceLines(lines: string[], start: number, end: number): string {
  return lines.slice(start, end + 1).join("\n");
}

function charLen(lines: string[], start: number, end: number): number {
  return sliceLines(lines, start, end).length;
}

/** Java / Kotlin / TypeScript: heuristic boundaries (no AST). */
function findCodeSplitIndices(lines: string[], ext: string): number[] {
  const indices = new Set<number>();
  indices.add(0);

  const isKt = ext === ".kt";
  const isTs = ext === ".ts";

  const classLike =
    /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|protected|internal|abstract|final|sealed|open|data|inner)\s+)*(?:class|interface|enum)\s+\w+/;
  const kotlinObject =
    /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:object|enum\s+class)\s+\w+/;
  const tsDecl =
    /^\s*(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:class|interface|enum)\s+\w+/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (/^\s*@\w+/.test(line)) {
      const prev = i > 0 ? lines[i - 1] ?? "" : "";
      if (!/^\s*@\w+/.test(prev)) {
        indices.add(i);
      }
    }

    if (classLike.test(line) || kotlinObject.test(line) || (isTs && tsDecl.test(line))) {
      indices.add(i);
    }

    if (!isKt && looksLikeJavaMethodDeclaration(line, lines[i + 1])) {
      indices.add(i);
    } else if (isTs && /\bconstructor\s*\(/.test(trimmed)) {
      indices.add(i);
    } else if (isTs && looksLikeTsMethodDeclaration(line, lines[i + 1])) {
      indices.add(i);
    } else if (isKt && looksLikeKotlinFunDeclaration(line, lines[i + 1])) {
      indices.add(i);
    }

    if (
      isJavaOrKotlin(ext) &&
      i > 0 &&
      trimmed.length === 0 &&
      /}\s*$/.test((lines[i - 1] ?? "").trim()) &&
      i + 1 < lines.length
    ) {
      indices.add(i + 1);
    }
  }

  indices.add(lines.length);
  return [...indices].sort((a, b) => a - b);
}

function rangesFromSplits(
  lines: string[],
  splitIndices: number[],
  defaultType: ChunkType,
  ext: string,
): LineRange[] {
  const sorted = [...new Set(splitIndices)].sort((a, b) => a - b);
  const ranges: LineRange[] = [];
  for (let k = 0; k < sorted.length - 1; k++) {
    const start = sorted[k] ?? 0;
    const end = (sorted[k + 1] ?? lines.length) - 1;
    if (start > end || start >= lines.length) {
      continue;
    }
    const chunkType =
      ext === ".java" || ext === ".kt" || ext === ".ts"
        ? inferPrimaryChunkType(lines, start, end, ext)
        : defaultType;
    ranges.push({ startLine: start + 1, endLine: end + 1, chunkType });
  }
  return ranges;
}

function mergeSmallRanges(lines: string[], ranges: LineRange[]): LineRange[] {
  if (ranges.length === 0) {
    return [];
  }
  const out: LineRange[] = [];
  let cur = { ...ranges[0]! };

  for (let i = 1; i < ranges.length; i++) {
    const next = ranges[i]!;
    const combinedLen =
      charLen(lines, cur.startLine - 1, next.endLine - 1);
    const curLen = charLen(lines, cur.startLine - 1, cur.endLine - 1);
    const nextLen = charLen(lines, next.startLine - 1, next.endLine - 1);

    const bothTiny = curLen < MIN_CHUNK_CHARS && nextLen < MIN_CHUNK_CHARS;
    const shouldMerge =
      combinedLen <= MAX_CHUNK_CHARS &&
      (combinedLen <= TARGET_MERGE_CHARS || bothTiny || curLen < MIN_CHUNK_CHARS);

    if (shouldMerge) {
      cur.endLine = next.endLine;
      if (cur.chunkType === "generic" || next.chunkType === "generic") {
        cur.chunkType =
          cur.chunkType !== "generic" ? cur.chunkType : next.chunkType;
      } else if (cur.chunkType === next.chunkType) {
        // unchanged
      } else {
        cur.chunkType = mergedCodeChunkType(cur.chunkType, next.chunkType);
      }
    } else {
      out.push(cur);
      cur = { ...next };
    }
  }
  out.push(cur);
  return out;
}

/** Import-only chunks add little retrieval value; fold them into neighbors when small. */
const IMPORT_CHUNK_MAX_CHARS = 2400;
const IMPORT_CHUNK_MAX_LINES = 36;

function isMeaningfulImportBlock(lines: string[], start: number, end: number): boolean {
  for (let i = start; i <= end; i++) {
    const t = (lines[i] ?? "").trim();
    if (/^import\s+static\b/.test(t)) {
      return true;
    }
    if (/^import\s+[^;]+\.\*\s*;?\s*$/.test(t)) {
      return true;
    }
  }
  return false;
}

function rangeIsImportOnly(lines: string[], r: LineRange): boolean {
  const s = r.startLine - 1;
  const e = r.endLine - 1;
  for (let i = s; i <= e; i++) {
    const t = (lines[i] ?? "").trim();
    if (t.length === 0) {
      continue;
    }
    if (t.startsWith("import ")) {
      continue;
    }
    return false;
  }
  return true;
}

function rangeIsPackageOnly(lines: string[], r: LineRange): boolean {
  const s = r.startLine - 1;
  const e = r.endLine - 1;
  for (let i = s; i <= e; i++) {
    const t = (lines[i] ?? "").trim();
    if (t.length === 0) {
      continue;
    }
    if (/^package\s+[\w.]+;?\s*$/.test(t)) {
      continue;
    }
    return false;
  }
  return true;
}

function coalesceImportRanges(lines: string[], ranges: LineRange[]): LineRange[] {
  if (ranges.length === 0) {
    return [];
  }
  const out: LineRange[] = [];
  let i = 0;
  while (i < ranges.length) {
    const r = ranges[i]!;
    if (r.chunkType !== "code_imports" || !rangeIsImportOnly(lines, r)) {
      out.push(r);
      i++;
      continue;
    }

    const len = charLen(lines, r.startLine - 1, r.endLine - 1);
    const lineCount = r.endLine - r.startLine + 1;
    const meaningful =
      isMeaningfulImportBlock(lines, r.startLine - 1, r.endLine - 1) ||
      len > IMPORT_CHUNK_MAX_CHARS ||
      lineCount > IMPORT_CHUNK_MAX_LINES;

    if (meaningful) {
      out.push(r);
      i++;
      continue;
    }

    const prev = out[out.length - 1];
    const next = ranges[i + 1];

    if (next !== undefined) {
      const combinedNextLen = charLen(lines, r.startLine - 1, next.endLine - 1);
      if (combinedNextLen <= MAX_CHUNK_CHARS) {
        if (next.chunkType === "annotation_group") {
          out.push({
            startLine: r.startLine,
            endLine: next.endLine,
            chunkType: "annotation_group",
          });
        } else if (next.chunkType === "code_class") {
          out.push({
            startLine: r.startLine,
            endLine: next.endLine,
            chunkType: "code_block",
          });
        } else {
          out.push({
            startLine: r.startLine,
            endLine: next.endLine,
            chunkType: "code_block",
          });
        }
        i += 2;
        continue;
      }
    }

    if (
      prev !== undefined &&
      rangeIsPackageOnly(lines, prev) &&
      charLen(lines, prev.startLine - 1, r.endLine - 1) <= MAX_CHUNK_CHARS
    ) {
      prev.endLine = r.endLine;
      i++;
      continue;
    }

    if (
      prev !== undefined &&
      charLen(lines, prev.startLine - 1, r.endLine - 1) <= MAX_CHUNK_CHARS
    ) {
      prev.endLine = r.endLine;
      if (prev.chunkType === "code_imports") {
        prev.chunkType = "code_block";
      } else if (
        prev.chunkType !== "code_class" &&
        prev.chunkType !== "annotation_group"
      ) {
        prev.chunkType = "code_block";
      }
      i++;
      continue;
    }

    out.push(r);
    i++;
  }
  return out;
}

function sliceStringToMaxParts(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) {
    return [text];
  }
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += maxChars) {
    parts.push(text.slice(i, i + maxChars));
  }
  return parts;
}

function expandOversizedChunk(
  chunk: ChunkDraft,
): ChunkDraft[] {
  if (chunk.content.length <= MAX_CHUNK_CHARS) {
    return [chunk];
  }
  const parts = sliceStringToMaxParts(chunk.content, MAX_CHUNK_CHARS);
  return parts.map((text, i) => ({
    ...chunk,
    chunkId: hashChunkId([
      chunk.repoName,
      chunk.filepath,
      String(chunk.startLine),
      String(chunk.endLine),
      `part${i}`,
      text.slice(0, 80),
    ]),
    content: text,
    metadata: {
      ...chunk.metadata,
      oversizedSplit: true,
      splitPart: i,
      splitTotal: parts.length,
      ...(typeof chunk.metadata.methodBodyContinuationTotal === "number" &&
      chunk.metadata.methodBodyContinuationTotal > 1
        ? {
            oversizedMethodContinuation: true,
            oversizedContinuationLabel: `Method body line-split fragment ${i + 1}/${parts.length} (same source lines ${chunk.startLine}-${chunk.endLine})`,
          }
        : {}),
    },
  }));
}

function chunkCodeFile(file: IndexedFile): ChunkDraft[] {
  const rawLines = linesFromContent(file.content);
  const { lines, lineOffset } = preprocessCodeLines(rawLines);
  if (lines.length === 0) {
    return [];
  }

  const ext = extensionOf(file);
  let splits = findCodeSplitIndices(lines, ext);
  if (isJavaOrKotlin(ext)) {
    splits = refineSplitIndicesForJvm(lines, splits, ext);
  }
  let ranges = rangesFromSplits(lines, splits, "code_block", ext);
  ranges = mergeSmallRanges(lines, ranges);
  ranges = coalesceImportRanges(lines, ranges);
  ranges = ranges.flatMap((r) => splitLargeRange(lines, r, ext));
  ranges = promoteMethodLikeCodeBlocks(lines, ranges, ext);

  const result: ChunkDraft[] = [];

  for (const r of ranges) {
    const content = sliceLines(lines, r.startLine - 1, r.endLine - 1).trim();
    if (content.length < 40 && result.length > 0) {
      const prev = result[result.length - 1]!;
      prev.content = `${prev.content}\n\n${content}`;
      prev.endLine = r.endLine;
      prev.chunkType =
        prev.chunkType === r.chunkType
          ? prev.chunkType
          : mergedCodeChunkType(prev.chunkType, r.chunkType);
      prev.chunkId = hashChunkId([
        file.repoName,
        file.filepath,
        String(prev.startLine),
        String(prev.endLine),
        prev.content.slice(0, 120),
      ]);
      continue;
    }
    if (content.length === 0) {
      continue;
    }

    const continuationMeta: Record<string, unknown> = {};
    if (
      r.methodBodyContinuationTotal !== undefined &&
      r.methodBodyContinuationTotal > 1
    ) {
      const part = r.methodBodyContinuationPart ?? 1;
      const total = r.methodBodyContinuationTotal;
      continuationMeta.methodBodyContinuation = r.methodBodyContinuation ?? false;
      continuationMeta.methodBodyContinuationPart = part;
      continuationMeta.methodBodyContinuationTotal = total;
      continuationMeta.continuationLabel = `Method body (part ${part}/${total})`;
    }

    result.push({
      chunkId: hashChunkId([
        file.repoName,
        file.filepath,
        String(r.startLine),
        String(r.endLine),
        content.slice(0, 120),
      ]),
      repoName: file.repoName,
      filepath: file.filepath,
      moduleType: file.moduleType,
      chunkType: r.chunkType,
      content,
      startLine: r.startLine,
      endLine: r.endLine,
      metadata: {
        extension: ext,
        language:
          ext === ".java"
            ? "java"
            : ext === ".kt"
              ? "kotlin"
              : ext === ".ts"
                ? "typescript"
                : "code",
        ...continuationMeta,
      },
    });
  }

  return finalizeDrafts(result, lineOffset, file);
}

function chunkMarkdownFile(file: IndexedFile): ChunkDraft[] {
  const rawLines = linesFromContent(file.content);
  const { lines, lineOffset } = preprocessMarkdownLines(rawLines);
  if (lines.length === 0) {
    return [];
  }

  const ranges: LineRange[] = [];
  let secStart = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^#{1,6}\s+\S/.test(line) && i > 0) {
      const prevEnd = i - 1;
      ranges.push({
        startLine: secStart + 1,
        endLine: prevEnd + 1,
        chunkType:
          /^#{1,6}\s/.test(lines[secStart] ?? "") ? "markdown_section" : "markdown_paragraph",
      });
      secStart = i;
    }
  }
  ranges.push({
    startLine: secStart + 1,
    endLine: lines.length,
    chunkType:
      /^#{1,6}\s/.test(lines[secStart] ?? "") ? "markdown_section" : "markdown_paragraph",
  });

  let merged = mergeSmallRanges(lines, ranges);
  merged = merged.flatMap((r) => splitLargeRange(lines, r, ".md"));

  const out: ChunkDraft[] = [];
  for (const r of merged) {
    const content = sliceLines(lines, r.startLine - 1, r.endLine - 1).trim();
    if (!content) {
      continue;
    }
    out.push({
      chunkId: hashChunkId([
        file.repoName,
        file.filepath,
        String(r.startLine),
        String(r.endLine),
        content.slice(0, 120),
      ]),
      repoName: file.repoName,
      filepath: file.filepath,
      moduleType: file.moduleType,
      chunkType: r.chunkType,
      content,
      startLine: r.startLine,
      endLine: r.endLine,
      metadata: { extension: ".md", language: "markdown" },
    });
  }
  return finalizeDrafts(out, lineOffset, file);
}

function chunkYamlFile(file: IndexedFile): ChunkDraft[] {
  const rawLines = linesFromContent(file.content);
  const { lines, lineOffset } = preprocessYamlLines(rawLines);
  if (lines.length === 0) {
    return [];
  }

  const ranges: LineRange[] = [];
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^---\s*$/.test(line.trim()) && i > start) {
      ranges.push({
        startLine: start + 1,
        endLine: i,
        chunkType: "yaml_block",
      });
      start = i + 1;
    }
  }
  ranges.push({
    startLine: start + 1,
    endLine: lines.length,
    chunkType: "yaml_block",
  });

  let merged = mergeSmallRanges(lines, ranges);
  merged = merged.flatMap((r) => splitLargeRange(lines, r, ".yml"));

  const out: ChunkDraft[] = [];
  for (const r of merged) {
    const content = sliceLines(lines, r.startLine - 1, r.endLine - 1).trim();
    if (!content) {
      continue;
    }
    out.push({
      chunkId: hashChunkId([
        file.repoName,
        file.filepath,
        String(r.startLine),
        String(r.endLine),
        content.slice(0, 120),
      ]),
      repoName: file.repoName,
      filepath: file.filepath,
      moduleType: file.moduleType,
      chunkType: "yaml_block",
      content,
      startLine: r.startLine,
      endLine: r.endLine,
      metadata: { extension: ".yml", language: "yaml" },
    });
  }
  return finalizeDrafts(out, lineOffset, file);
}

function chunkPropertiesFile(file: IndexedFile): ChunkDraft[] {
  const rawLines = linesFromContent(file.content);
  const { lines, lineOffset } = preprocessPropertiesLines(rawLines);
  if (lines.length === 0) {
    return [];
  }

  const ranges: LineRange[] = [];
  let secStart = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^\[[^\]]+\]\s*$/.test(line.trim()) && i > secStart) {
      ranges.push({
        startLine: secStart + 1,
        endLine: i,
        chunkType: "properties_section",
      });
      secStart = i;
    }
  }
  ranges.push({
    startLine: secStart + 1,
    endLine: lines.length,
    chunkType: "properties_section",
  });

  let merged = mergeSmallRanges(lines, ranges);
  merged = merged.flatMap((r) => splitLargeRange(lines, r, ".properties"));

  const out: ChunkDraft[] = [];
  for (const r of merged) {
    const content = sliceLines(lines, r.startLine - 1, r.endLine - 1).trim();
    if (!content) {
      continue;
    }
    out.push({
      chunkId: hashChunkId([
        file.repoName,
        file.filepath,
        String(r.startLine),
        String(r.endLine),
        content.slice(0, 120),
      ]),
      repoName: file.repoName,
      filepath: file.filepath,
      moduleType: file.moduleType,
      chunkType: "properties_section",
      content,
      startLine: r.startLine,
      endLine: r.endLine,
      metadata: { extension: ".properties", language: "properties" },
    });
  }
  return finalizeDrafts(out, lineOffset, file);
}

function chunkGenericFile(file: IndexedFile): ChunkDraft[] {
  const lines = linesFromContent(file.content);
  const ranges: LineRange[] = [];
  let paraStart = 0;
  for (let i = 0; i < lines.length; i++) {
    if (
      /^\s*$/.test(lines[i] ?? "") &&
      i > paraStart &&
      charLen(lines, paraStart, i - 1) >= MIN_CHUNK_CHARS
    ) {
      ranges.push({
        startLine: paraStart + 1,
        endLine: i,
        chunkType: "generic",
      });
      paraStart = i + 1;
    }
  }
  ranges.push({
    startLine: paraStart + 1,
    endLine: lines.length,
    chunkType: "generic",
  });

  let merged = mergeSmallRanges(lines, ranges);
  merged = merged.flatMap((r) => splitLargeRange(lines, r, ".txt"));

  const out: ChunkDraft[] = [];
  for (const r of merged) {
    const content = sliceLines(lines, r.startLine - 1, r.endLine - 1).trim();
    if (!content) {
      continue;
    }
    out.push({
      chunkId: hashChunkId([
        file.repoName,
        file.filepath,
        String(r.startLine),
        String(r.endLine),
        content.slice(0, 120),
      ]),
      repoName: file.repoName,
      filepath: file.filepath,
      moduleType: file.moduleType,
      chunkType: "generic",
      content,
      startLine: r.startLine,
      endLine: r.endLine,
      metadata: { extension: file.extension },
    });
  }
  return finalizeDrafts(out, 0, file);
}

function chunkSingleFile(
  file: IndexedFile,
): ChunkDraft[] {
  const ext = extensionOf(file);
  switch (ext) {
    case ".java":
    case ".kt":
    case ".ts":
      return chunkCodeFile(file);
    case ".md":
      return chunkMarkdownFile(file);
    case ".yml":
      return chunkYamlFile(file);
    case ".properties":
      return chunkPropertiesFile(file);
    default:
      return chunkGenericFile(file);
  }
}

/**
 * Transform indexed files into semantic chunks for retrieval (heuristics only; no AST).
 */
export function chunkIndexedFiles(files: IndexedFile[]): ChunkingResult {
  const indexedAt = new Date().toISOString();
  const chunks: IndexedChunk[] = [];
  let globalIndex = 0;

  for (const file of files) {
    const parts = chunkSingleFile(file).flatMap(expandOversizedChunk);
    for (const p of parts) {
      chunks.push({
        ...p,
        chunkIndex: globalIndex++,
        indexedAt,
      });
    }
  }

  return {
    chunks,
    stats: buildStats(chunks),
  };
}
