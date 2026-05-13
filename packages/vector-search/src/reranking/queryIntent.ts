export type QueryIntent =
  | "none"
  | "workflow"
  | "authentication"
  | "validation"
  | "configuration"
  | "crudData";

const WORKFLOW =
  /\b(how\s+does|how\s+do|how\s+is|workflow|process|orchestrat|teleconsult|tele\s*consult|nurse\s+visit|visit\s+flow|end\s*to\s*end|lifecycle)\b/i;
const AUTH = /\b(jwt|token|auth|login|session|principal|oauth|bearer|credential|password)\b/i;
const VALIDATION = /\b(validat|constraint|rule\s+check|schema\s+check|verify)\b/i;
const CONFIG = /\b(config|properties|yaml|application\.properties|env\b|setting)\b/i;
const CRUD_DATA =
  /\b(request\s*obj|response\s*obj|payload|dto\b|data\s*holder|entity\b|model\b|wrapper)\b/i;

/**
 * Lightweight keyword buckets for mild rerank nudges only.
 */
export function detectQueryIntent(query: string): QueryIntent {
  const q = query.trim();
  if (q.length === 0) {
    return "none";
  }
  if (AUTH.test(q)) {
    return "authentication";
  }
  if (VALIDATION.test(q)) {
    return "validation";
  }
  if (CONFIG.test(q)) {
    return "configuration";
  }
  if (WORKFLOW.test(q)) {
    return "workflow";
  }
  if (CRUD_DATA.test(q)) {
    return "crudData";
  }
  if (/\bhow\b/i.test(q) && /\b(work|save|flow|structured)\b/i.test(q)) {
    return "workflow";
  }
  return "none";
}
