/**
 * Architecture-oriented query expansion for retrieval (no embedding / pipeline changes).
 * Appends stable engineering terms so vector search surfaces controllers, services, and flow logic.
 */
const ARCHITECTURE_RETRIEVAL_TERMS = [
  "architecture",
  "workflow",
  "controller",
  "service",
  "validation",
  "orchestration",
] as const;

/**
 * Small curated domain → synonym fragments. Keeps retrieval slightly tighter without large dictionaries.
 * Matching is substring-based on the normalized domain string.
 */
const DOMAIN_ARCH_ENRICHMENT: ReadonlyArray<{
  /** When this returns true for the normalized domain, extra terms are appended. */
  when: (domainLower: string) => boolean;
  readonly terms: readonly string[];
}> = [
  {
    when: (d) => /teleconsult|telemedicine|remote\s*consult/.test(d),
    terms: ["telemedicine", "specialist consultation", "remote consultation"],
  },
  {
    when: (d) => /immuniz|vaccin/.test(d),
    terms: ["vaccine", "vaccination", "immunization workflow"],
  },
  {
    when: (d) => /registr|onboarding|beneficiary/.test(d),
    terms: ["beneficiary registration", "patient onboarding"],
  },
  {
    when: (d) => /jwt|bearer\s*token|token\s*valid/.test(d),
    terms: ["JWT validation", "token verification", "authorization"],
  },
];

function enrichmentForDomain(domainLower: string): string[] {
  const out: string[] = [];
  for (const row of DOMAIN_ARCH_ENRICHMENT) {
    if (row.when(domainLower)) {
      out.push(...row.terms);
    }
  }
  return out;
}

/**
 * Expands a short domain label (e.g. `teleconsultation`) into a retrieval query string.
 */
export function expandArchitectureQuery(domain: string): string {
  const core = domain.trim().replace(/\s+/g, " ");
  if (!core) {
    return "";
  }
  const domainLower = core.toLowerCase();
  const extra = enrichmentForDomain(domainLower);
  const parts = [core, ...ARCHITECTURE_RETRIEVAL_TERMS, ...extra];
  return parts.join(" ").trim();
}

const WORKFLOW_RETRIEVAL_TERMS = [
  "workflow",
  "orchestration",
  "handler",
  "endpoint",
  "interaction",
  "integration",
] as const;

/**
 * Curated workflow-oriented enrichment (substring match on normalized workflow string).
 */
const WORKFLOW_DOMAIN_ENRICHMENT: ReadonlyArray<{
  when: (workflowLower: string) => boolean;
  readonly terms: readonly string[];
}> = [
  {
    when: (w) => /beneficiary|registr|onboarding|registrar/i.test(w),
    terms: [
      "beneficiary registration",
      "onboarding",
      "registrar",
      "controller",
      "service",
      "validation",
      "repository",
    ],
  },
  {
    when: (w) => /teleconsult|telemedicine|remote\s*consult/i.test(w),
    terms: [
      "teleconsultation",
      "specialist consultation",
      "service",
      "repository",
      "validation",
      "workflow",
    ],
  },
  {
    when: (w) => /immuniz|vaccin/i.test(w),
    terms: ["immunization", "vaccination", "workflow", "repository", "validation", "service"],
  },
  {
    when: (w) => /jwt|bearer\s*token|token\s*valid/i.test(w),
    terms: ["JWT", "authorization", "validation", "filter", "interceptor", "security"],
  },
];

function workflowEnrichmentFor(workflowLower: string): string[] {
  const out: string[] = [];
  for (const row of WORKFLOW_DOMAIN_ENRICHMENT) {
    if (row.when(workflowLower)) {
      out.push(...row.terms);
    }
  }
  return out;
}

/**
 * Expands a workflow label for semantic retrieval (embeddings unchanged).
 */
export function expandWorkflowQuery(workflow: string): string {
  const core = workflow.trim().replace(/\s+/g, " ");
  if (!core) {
    return "";
  }
  const workflowLower = core.toLowerCase();
  const extra = workflowEnrichmentFor(workflowLower);
  const parts = [core, ...WORKFLOW_RETRIEVAL_TERMS, ...extra];
  return parts.join(" ").trim();
}
