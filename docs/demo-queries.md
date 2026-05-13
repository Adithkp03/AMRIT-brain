# Demo query library (MCP Inspector)

Use these with the **amrit-brain** MCP server after `pnpm run build` in `packages/mcp-server`, Chroma running, and `AMRIT_CHROMADB_PATH` set.

---

## `semantic_search`

### Query: “How does JWT validation work?”

| Aspect | Expected |
|--------|-----------|
| **Behavior** | Returns top reranked chunks mentioning JWT, security, validation, filters. |
| **Retrieval** | High recall on auth + validation language; `moduleFilter` optional to narrow. |
| **Intelligence** | Demonstrates **semantic neighborhood** over the index—not curated architecture. |

### Query: “How does immunization validation work?”

| Aspect | Expected |
|--------|-----------|
| **Behavior** | Immunization + validation-related chunks (services, validators, configs). |
| **Retrieval** | Reranking should float **service/validation**-typed chunks when present in index. |
| **Intelligence** | Baseline **engineering search** before architecture/workflow tools. |

**Example output shape:** see [examples/semantic_search.example.json](./examples/semantic_search.example.json).

---

## `explain_architecture`

### Domain: `teleconsultation`

| Aspect | Expected |
|--------|-----------|
| **Behavior** | `controllers`, `services`, `repositories`, `validations`, `supportingComponents` with previews. |
| **Retrieval** | Architecture expansion + preset bias; same vector pipeline as `semantic_search`. |
| **Intelligence** | **Repository vs service** split, **validation scoring**, optional **domain demotion** of unrelated neighbors. |

### Domain: `beneficiary registration`

| Aspect | Expected |
|--------|-----------|
| **Behavior** | Registrar-style controller + registration services surface when indexed. |
| **Retrieval** | Enrichment terms from query expansion improve recall. |
| **Intelligence** | Grouped **MVP architecture view** without LLM-generated prose. |

**Example output:** [examples/explain_architecture.example.json](./examples/explain_architecture.example.json).

---

## `trace_workflow`

### Workflow: `Trace beneficiary registration workflow`

| Aspect | Expected |
|--------|-----------|
| **Behavior** | `workflowGraph` + `relationships` + `workflowPaths`. |
| **Retrieval** | Workflow expansion + broader `WORKFLOW_PRESET`. |
| **Intelligence** | **Evidence-weighted edges** and short **controller-led paths**. |

### Workflow: `Trace JWT validation workflow`

| Aspect | Expected |
|--------|-----------|
| **Behavior** | Filters, security utilities, validation components linked when previews co-reference types. |
| **Retrieval** | JWT/security enrichment in `expandWorkflowQuery`. |
| **Intelligence** | Shows **workflow-oriented** packaging of the same hits. |

**Example output:** [examples/trace_workflow.example.json](./examples/trace_workflow.example.json).

---

## `find_endpoints`

### Domain: `teleconsultation`

| Aspect | Expected |
|--------|-----------|
| **Behavior** | Rows with `httpMethod`, `route`, `handlerMethod`, `controller`; optional `workflowHints`. |
| **Retrieval** | Controller-biased `ENDPOINT_PRESET`; longer previews for annotations. |
| **Intelligence** | **Preview regex** extraction—not guaranteed parity with runtime routing tables. |

### Domain: `immunization`

| Aspect | Expected |
|--------|-----------|
| **Behavior** | Immunization controller mappings if present in indexed previews. |
| **Retrieval** | Same as above; depends on chunk containing `@*Mapping` text. |
| **Intelligence** | Optional hints from **shared** grouping + relationship inference. |

**Example output:** [examples/find_endpoints.example.json](./examples/find_endpoints.example.json).

---

## Debugging toggles

| Toggle | Effect |
|--------|--------|
| `groupingDebug: true` | Architecture-style tools emit `groupingReason` / `groupingDebug` payloads where implemented. |
| `AMRIT_MCP_TIMING=1` | stderr lines: `semantic_retrieval_ms`, `workflow_graph_inference_ms`, `endpoint_extraction_ms`, etc. |

---

## Architectural intelligence summary

| Tool | Primary artifact |
|------|------------------|
| `semantic_search` | Ranked evidence list |
| `explain_architecture` | Grouped architecture buckets |
| `trace_workflow` | Graph + relationships + paths |
| `find_endpoints` | HTTP endpoint table (+ hints) |

All are **retrieval-first** and **heuristic-interpreted**; validate critical paths in the IDE or tests.
