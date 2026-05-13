# Demo query library (MCP Inspector)

Use these with the **amrit-brain** MCP server after `pnpm run build` in `packages/mcp-server`, Chroma running, and `AMRIT_CHROMADB_PATH` set.

Each **MCP arguments** block is the JSON object passed to that tool in MCP Inspector (tool name + arguments).

**Further reading:** [examples/](./examples/) for representative response shapes.

---

## Quick index

| Tool | Jump |
|------|------|
| `semantic_search` | [Semantic search](#semantic_search) |
| `explain_architecture` | [Explain architecture](#explain_architecture) |
| `trace_workflow` | [Trace workflow](#trace_workflow) |
| `find_endpoints` | [Find endpoints](#find_endpoints) |
| Debugging | [Debugging toggles](#debugging-toggles) |

---

## `semantic_search`

### MCP arguments — JWT / auth

```json
{
  "query": "How does JWT validation work?",
  "topK": 12,
  "rerank": true
}
```

### MCP arguments — domain validation

```json
{
  "query": "How does immunization validation work?",
  "topK": 12,
  "rerank": true
}
```

### MCP arguments — narrow to auth + utility

```json
{
  "query": "Where is the authorization filter chain configured?",
  "topK": 10,
  "rerank": true,
  "moduleFilter": ["auth", "utility", "config"]
}
```

| Aspect | Expected |
|--------|----------|
| **Behavior** | Top reranked chunks for the natural-language query. |
| **Retrieval** | Same vector pipeline as other tools; optional `moduleFilter` to narrow. |
| **Intelligence** | **Semantic neighborhood** over the index—not a curated architecture view. |

**Example output shape:** [examples/semantic_search.example.json](./examples/semantic_search.example.json).

---

## `explain_architecture`

### MCP arguments — teleconsultation

```json
{
  "domain": "teleconsultation",
  "topK": 14,
  "rerank": true
}
```

### MCP arguments — beneficiary registration

```json
{
  "domain": "beneficiary registration",
  "topK": 14,
  "rerank": true
}
```

### MCP arguments — with grouping debug

```json
{
  "domain": "immunization",
  "topK": 16,
  "rerank": true,
  "groupingDebug": true
}
```

| Aspect | Expected |
|--------|----------|
| **Behavior** | `controllers`, `services`, `repositories`, `validations`, `supportingComponents` with previews. |
| **Retrieval** | Architecture expansion + preset bias; same vector stack as `semantic_search`. |
| **Intelligence** | Grouped **MVP architecture view**; with `groupingDebug`, payloads include grouping rationale fields where implemented. |

**Example output:** [examples/explain_architecture.example.json](./examples/explain_architecture.example.json).

---

## `trace_workflow`

### MCP arguments — beneficiary registration

```json
{
  "workflow": "beneficiary registration",
  "topK": 20,
  "rerank": true
}
```

### MCP arguments — JWT validation chain

```json
{
  "workflow": "jwt validation",
  "topK": 20,
  "rerank": true
}
```

### MCP arguments — teleconsultation orchestration

```json
{
  "workflow": "teleconsultation",
  "topK": 20,
  "rerank": true
}
```

### MCP arguments — relationship inference diagnostics

When `groupingDebug` is true, responses may include `relationshipInferenceDiagnostics` (`candidateRelationshipsEvaluated`, `relationshipsAccepted`, `relationshipsRejected`) for tuning preview-based edges.

```json
{
  "workflow": "beneficiary registration",
  "topK": 24,
  "rerank": true,
  "groupingDebug": true
}
```

| Aspect | Expected |
|--------|----------|
| **Behavior** | `workflowGraph`, `relationships`, `workflowPaths`. |
| **Retrieval** | Workflow expansion + workflow-oriented preset. |
| **Intelligence** | Evidence-weighted edges and short controller-led paths when co-retrieved previews support inference. |

**Example output:** [examples/trace_workflow.example.json](./examples/trace_workflow.example.json).

---

## `find_endpoints`

### MCP arguments — immunization (smoke test for endpoint extraction)

```json
{
  "domain": "immunization",
  "topK": 20,
  "rerank": true
}
```

### MCP arguments — teleconsultation

```json
{
  "domain": "teleconsultation",
  "topK": 16,
  "rerank": true,
  "includeWorkflowHints": true
}
```

### MCP arguments — hints off (faster / smaller payload)

```json
{
  "domain": "registrar api",
  "topK": 16,
  "rerank": true,
  "includeWorkflowHints": false
}
```

### MCP arguments — endpoint extraction diagnostics

With `groupingDebug: true` (or `AMRIT_MCP_TIMING=1` in the server environment), responses may include `endpointExtractionDiagnostics` (`mappingAnnotationsDetected`, `handlerMethodsDetected`, `successfulEndpointExtractions`).

```json
{
  "domain": "immunization",
  "topK": 24,
  "rerank": true,
  "groupingDebug": true
}
```

| Aspect | Expected |
|--------|----------|
| **Behavior** | Rows with `httpMethod`, `route`, `handlerMethod`, `controller`; optional `workflowHints`. |
| **Retrieval** | Controller-biased endpoint preset; depends on chunk previews containing `@*Mapping` / `@RequestMapping` text. |
| **Intelligence** | Preview heuristics—not guaranteed parity with runtime routing tables. |

**Example output:** [examples/find_endpoints.example.json](./examples/find_endpoints.example.json).

---

## Debugging toggles

| Toggle | Effect |
|--------|--------|
| `groupingDebug: true` | `explain_architecture` / `trace_workflow`: richer grouping payloads. `trace_workflow`: `relationshipInferenceDiagnostics` when implemented. `find_endpoints`: `endpointExtractionDiagnostics` when implemented. |
| `AMRIT_MCP_TIMING=1` | stderr timing lines (e.g. `semantic_retrieval_ms`, `workflow_graph_inference_ms`, `endpoint_extraction_ms`). Also enables `endpointExtractionDiagnostics` on `find_endpoints` without `groupingDebug`. |

---

## Architectural intelligence summary

| Tool | Primary artifact |
|------|------------------|
| `semantic_search` | Ranked evidence list |
| `explain_architecture` | Grouped architecture buckets |
| `trace_workflow` | Graph + relationships + paths |
| `find_endpoints` | HTTP endpoint table (+ optional hints / diagnostics) |

All tools are **retrieval-first** and **heuristic-interpreted**; validate critical paths in the IDE or tests against your indexed repository.
