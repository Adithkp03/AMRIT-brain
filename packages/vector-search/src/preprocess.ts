/**
 * Lightweight preprocessing before chunking: remove startup license noise while
 * preserving line-number alignment with the original file via a single leading offset.
 */

const LICENSE_SIGNAL =
  /copyright|all rights reserved|gnu general public|free software foundation|\bgpl\b|\bmpl\b|apache license|mit license|proprietary|confidential|this program is free software|distributed under the terms|license\.txt|\blicense\b|\blicensing\b/i;

const STRONG_LICENSE_SIGNAL =
  /copyright\s*\(c\)|©|all rights reserved|gnu general public license|general public license/i;

function looksLikeLicenseText(text: string): boolean {
  const t = text.toLowerCase();
  if (STRONG_LICENSE_SIGNAL.test(t)) {
    return true;
  }
  if (LICENSE_SIGNAL.test(t) && text.length < 8000) {
    return true;
  }
  if (
    /\bamrit\b/i.test(text) &&
    /copyright|gnu general public|free software is distributed|under the terms of the gnu/i.test(t)
  ) {
    return true;
  }
  return false;
}

function looksLikeMeaningfulJavaDoc(text: string): boolean {
  if (/@(?:param|return|throws|see|deprecated|apiNote|implNote)\b/i.test(text)) {
    return true;
  }
  if (text.length > 400 && /[.!?]\s/.test(text)) {
    return true;
  }
  return false;
}

/** Plain multiline banner: mostly `*` margin lines with little prose. */
function looksLikeStarBanner(text: string): boolean {
  const lines = text.split("\n");
  if (lines.length < 4) {
    return false;
  }
  const starOnly = lines.filter((l) => /^\s*\*\s*$/.test(l)).length;
  return starOnly / lines.length >= 0.35;
}

function shouldStripLeadingCommentBody(text: string, openedAsJavaDoc: boolean): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }
  if (looksLikeLicenseText(trimmed)) {
    return true;
  }
  if (!openedAsJavaDoc) {
    return true;
  }
  if (looksLikeMeaningfulJavaDoc(trimmed)) {
    return false;
  }
  if (looksLikeStarBanner(trimmed)) {
    return true;
  }
  return false;
}

function extractBlockComment(lines: string[], startIdx: number): { endExclusive: number; text: string; javaDoc: boolean } | null {
  const first = lines[startIdx] ?? "";
  const m = first.match(/^(\s*)(\/\*\*?)/);
  if (!m?.[2]) {
    return null;
  }
  const javaDoc = m[2] === "/**";
  const buf: string[] = [];
  let i = startIdx;
  const maxScan = 260;
  let scanned = 0;
  let closed = false;
  for (; i < lines.length && scanned < maxScan; i++, scanned++) {
    buf.push(lines[i] ?? "");
    if (/\*\//.test(lines[i] ?? "")) {
      closed = true;
      i++;
      break;
    }
  }
  if (!closed) {
    return null;
  }
  return { endExclusive: i, text: buf.join("\n"), javaDoc };
}

function countLeadingBlankLines(lines: string[]): number {
  let n = 0;
  while (n < lines.length && /^\s*$/.test(lines[n] ?? "")) {
    n++;
  }
  return n;
}

function extractLeadingLineComments(lines: string[], startIdx: number): { endExclusive: number; text: string } | null {
  if (!/^\s*\/\//.test(lines[startIdx] ?? "")) {
    return null;
  }
  const buf: string[] = [];
  let i = startIdx;
  while (i < lines.length && /^\s*\/\//.test(lines[i] ?? "")) {
    buf.push(lines[i] ?? "");
    i++;
  }
  return { endExclusive: i, text: buf.join("\n") };
}

export interface PreprocessLinesResult {
  /** Lines to chunk (subset of original). */
  lines: string[];
  /** Sum of physical lines removed from the top of the file; add to 1-based chunk line numbers to recover originals. */
  lineOffset: number;
}

/**
 * Skip leading blanks, optional license/boilerplate comment block, and optional blanks after it.
 * Does not remove mid-file lines (preserves a single contiguous offset for line mapping).
 */
export function preprocessCodeLines(lines: string[]): PreprocessLinesResult {
  let offset = 0;
  let rest = lines;

  const blanks = countLeadingBlankLines(rest);
  if (blanks > 0) {
    offset += blanks;
    rest = rest.slice(blanks);
  }

  if (rest.length === 0) {
    return { lines: rest, lineOffset: offset };
  }

  const block = extractBlockComment(rest, 0);
  if (block) {
    if (shouldStripLeadingCommentBody(block.text, block.javaDoc)) {
      offset += block.endExclusive;
      rest = rest.slice(block.endExclusive);
      const afterBlanks = countLeadingBlankLines(rest);
      offset += afterBlanks;
      rest = rest.slice(afterBlanks);
    }
    return { lines: rest, lineOffset: offset };
  }

  const lineComment = extractLeadingLineComments(rest, 0);
  if (lineComment && looksLikeLicenseText(lineComment.text)) {
    offset += lineComment.endExclusive;
    rest = rest.slice(lineComment.endExclusive);
    const afterBlanks = countLeadingBlankLines(rest);
    offset += afterBlanks;
    rest = rest.slice(afterBlanks);
  }

  return { lines: rest, lineOffset: offset };
}

/**
 * If a chunk is still dominated by license prose after preprocessing, drop it for retrieval.
 */
export function isMostlyLicenseNoise(text: string): boolean {
  const raw = text.trim();
  if (raw.length < 80) {
    return false;
  }
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return false;
  }
  const licenseLines = lines.filter((l) =>
    /copyright|all rights reserved|gnu general public|\bgpl\b|apache license|mit license|free software|warranty|liable/i.test(
      l,
    ),
  ).length;
  const ratio = licenseLines / lines.length;
  const longLicenseBlob = looksLikeLicenseText(raw) && raw.length < 4500 && lines.length >= 6;
  return ratio >= 0.38 || longLicenseBlob;
}

export function preprocessMarkdownLines(lines: string[]): PreprocessLinesResult {
  let offset = 0;
  let rest = lines;
  const blanks = countLeadingBlankLines(rest);
  if (blanks > 0) {
    offset += blanks;
    rest = rest.slice(blanks);
  }
  if (rest.length === 0) {
    return { lines: rest, lineOffset: offset };
  }
  const first = rest[0] ?? "";
  if (/^\s*<!--/.test(first)) {
    const buf: string[] = [];
    let end = 0;
    for (let i = 0; i < rest.length; i++) {
      buf.push(rest[i] ?? "");
      end = i + 1;
      if (/-->/.test(rest[i] ?? "")) {
        break;
      }
    }
    const text = buf.join("\n");
    if (looksLikeLicenseText(text)) {
      offset += end;
      rest = rest.slice(end);
      const b = countLeadingBlankLines(rest);
      offset += b;
      rest = rest.slice(b);
    }
  }
  return { lines: rest, lineOffset: offset };
}

export function preprocessYamlLines(lines: string[]): PreprocessLinesResult {
  let offset = 0;
  let rest = lines;
  const blanks = countLeadingBlankLines(rest);
  if (blanks > 0) {
    offset += blanks;
    rest = rest.slice(blanks);
  }
  let i = 0;
  const commentLines: string[] = [];
  while (i < rest.length && /^\s*#/.test(rest[i] ?? "")) {
    commentLines.push(rest[i] ?? "");
    i++;
  }
  const text = commentLines.join("\n");
  if (i > 0 && looksLikeLicenseText(text)) {
    offset += i;
    rest = rest.slice(i);
    const b = countLeadingBlankLines(rest);
    offset += b;
    rest = rest.slice(b);
  }
  return { lines: rest, lineOffset: offset };
}

export function preprocessPropertiesLines(lines: string[]): PreprocessLinesResult {
  let offset = 0;
  let rest = lines;
  const blanks = countLeadingBlankLines(rest);
  if (blanks > 0) {
    offset += blanks;
    rest = rest.slice(blanks);
  }
  let i = 0;
  const commentLines: string[] = [];
  while (
    i < rest.length &&
    (/^\s*#/.test(rest[i] ?? "") || /^\s*!/.test(rest[i] ?? ""))
  ) {
    commentLines.push(rest[i] ?? "");
    i++;
  }
  const text = commentLines.join("\n");
  if (i > 0 && looksLikeLicenseText(text)) {
    offset += i;
    rest = rest.slice(i);
    const b = countLeadingBlankLines(rest);
    offset += b;
    rest = rest.slice(b);
  }
  return { lines: rest, lineOffset: offset };
}
