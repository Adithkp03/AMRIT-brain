# AMRIT Brain — Evaluation & Quality Notes

This document captures how to evaluate the **retrieval-first SDLC intelligence MVP**, what to expect from each capability, and where **heuristic limits** apply. It complements runnable checks in MCP Inspector and the query library in [demo-queries.md](./demo-queries.md).

## 1. Semantic retrieval (`semantic_search`)

**What to verify**

- Relevant chunks for domain questions (e.g. JWT, immunization, teleconsultation).
- **Metadata reranking** improves ordering vs raw vector similarity alone.
- **Module filter** narrows results without changing embeddings or the index.

**Example prompts**

- “How does JWT validation work?”
- “How does immunization validation work?”

**Strengths**

- Same pipeline as CLI indexing: local embeddings + Chroma + rerank.
- Deterministic for a fixed index and query.

**Limitations**

- Quality depends on **chunk boundaries** and **preview length**, not whole files.
- No claim of exhaustive code coverage—semantic neighborhood, not proof.

---

## 2. Architecture intelligence (`explain_architecture`)

**What to verify**

- **Controllers**, **services**, **repositories**, **validations**, **supporting** buckets look sensible for a domain hint.
- **Validation confidence** (weighted score ≥ threshold) reduces weak “authorization word” bleed.
- **Domain alignment** demotes obvious cross-domain neighbors in **post-retrieval** grouping only (retrieval unchanged).

**Strengths**

- Explainable **groupingReason** when `groupingDebug: true`.
- **Repositories** separated from workflow services via preview/path heuristics.

**Limitations**

- Grouping is **heuristic** (paths, previews, `moduleType`), not AST or package graphs.
- DTO / empty-interface suppression is **conservative** by design—tune with care.

---

## 3. Workflow tracing (`trace_workflow`)

**What to verify**

- **workflowGraph** mirrors architecture buckets on the **same** retrieval set.
- **relationships[]** carry **evidence[]** and **confidence** (aggregated preview signals).
- **workflowPaths** are short, readable chains (greedy, cycle-avoiding), not full dependency graphs.

**Strengths**

- **No second retrieval system**—everything flows through `executeSemanticSearch` → `searchSemanticCodebase`.
- Relationship reasons are **demo- and debug-friendly**.

**Limitations**

- Edges are inferred from **chunk previews** co-mentioning type names, not call graphs.
- Paths omit many real branches; they prioritize **readability** over completeness.

---

## 4. Endpoint discovery (`find_endpoints`)

**What to verify**

- **HTTP method** and **route** extracted from Spring-style `@*Mapping` text in previews.
- **Handler method** name when a `public … (` signature follows the annotation.
- Optional **workflowHints** link services / validation / repositories and controller-centric relationship edges.

**Strengths**

- **Controller-biased** default `moduleFilter` keeps noise down.
- Merges previews **per controller** so mappings split across chunks can still surface.

**Limitations**

- **No AST**—multiline annotations, constants for paths, or non-Spring stacks may parse poorly.
- Class-level + method-level path joining is **best-effort**.

---

## 5. Reranking & metadata

**Expectation**

- Reranking should **reorder** hits using chunk metadata and query intent heuristics baked into the vector-search package—not change vector math itself.

**Evaluation tip**

- Compare MCP output with `rerank: false` vs default `true` for the same query and `topK`.

---

## 6. Relationship inference (workflow)

**Signals (illustrative)**

- `autowired_field`, `constructor_injection`, `method_invocation`, `repository_crud_call`, `validation_method_call`, etc.
- Scores are **bounded sums** of fixed weights, clamped to `[0, 1]`.

**Philosophy**

- Treat confidence as **support for demos and triage**, not as formal verification.

---

## 7. Overall strengths

- **Retrieval-first**: one semantic core; tools are orchestration + interpretation layers.
- **Deterministic** heuristics and **MCP-friendly** JSON payloads.
- **Modular** MCP tools sharing presets, expansion, grouping, and workflow inference.

---

## 8. Overall limitations (explicit)

- **No AST**, **no static analysis framework**, **no graph DB**, **no autonomous agents**.
- Heuristic layers can **miss** or **over-include** edges; always validate in IDE for production decisions.
- **English / Spring-centric** assumptions in endpoint and some workflow patterns.

---

## 9. Retrieval-first architecture (quality framing)

The system intentionally separates:

1. **Retrieval** (embeddings, Chroma, rerank)—stable infrastructure.
2. **Interpretation** (grouping, scoring, workflow paths, endpoint regex)—cheap, replaceable, testable in isolation.

This keeps the **cost of wrong heuristics** bounded: they refine or annotate retrieval output rather than replacing it.

---

## 10. Suggested evaluation workflow

1. Index a known AMRIT module.
2. Run [demo-queries.md](./demo-queries.md) in MCP Inspector.
3. Toggle `groupingDebug` / `AMRIT_MCP_TIMING=1` for tuning sessions.
4. Compare **examples** under [docs/examples/](./examples/) with your live JSON (see README in that folder).
