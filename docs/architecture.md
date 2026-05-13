# AMRIT Brain — Architecture (MVP)

High-level view of **indexing**, **retrieval**, **MCP tools**, and **interpretation** layers for the SDLC intelligence MVP.

---

## 1. High-level architecture

```text
┌─────────────────┐     ┌──────────────┐     ┌─────────────────────────────┐
│  MCP Client     │────▶│  MCP Server  │────▶│  executeSemanticSearch       │
│  (Inspector,    │     │  (stdio)      │     │  → searchSemanticCodebase()  │
│   agent, IDE)   │     │              │     └─────────────────────────────┘
└─────────────────┘     └──────────────┘                    │
                                                              ▼
                                                    ┌──────────────────┐
                                                    │ Chroma + rerank  │
                                                    └──────────────────┘
                                                              │
                                                              ▼
                                                    ┌──────────────────┐
                                                    │ Tool-specific    │
                                                    │ interpretation   │
                                                    │ (grouping,       │
                                                    │  workflow,      │
                                                    │  endpoints)    │
                                                    └──────────────────┘
```

**Principles:** retrieval-first, deterministic heuristics, no AST in MCP interpretation layers.

---

## 2. Indexing pipeline

```text
Repository
  → chunking (semantic + metadata)
  → embeddings (e.g. MiniLM)
  → Chroma persistence
```

Chunk metadata (e.g. `moduleType`, `chunkType`) feeds **search filters** and **reranking**.

---

## 3. Retrieval pipeline

```text
Query (possibly expanded per tool)
  → embed query
  → Chroma vector search (filters optional)
  → metadata-aware reranking
  → SemanticSearchHit[] (previews + scores)
```

**Stable contract:** `searchSemanticCodebase(connect, request)` in `@amrit-brain/vector-search`.

---

## 4. MCP integration

| Tool | Role |
|------|------|
| `semantic_search` | Raw semantic payload (query + hits) |
| `explain_architecture` | Domain-oriented architecture buckets |
| `trace_workflow` | Workflow graph + relationships + paths |
| `find_endpoints` | Spring-style endpoint rows + optional hints |

All tools use **`executeSemanticSearch`** in `@amrit-brain/mcp-server` (stdio MCP).

**Environment (typical)**

- `AMRIT_CHROMADB_PATH` (required)
- `AMRIT_CHROMADB_COLLECTION` or manifest-derived collection
- `AMRIT_MCP_DEBUG`, `AMRIT_MCP_TIMING` for diagnostics

---

## 5. Query flow (agent / human)

```text
AI Agent / User
  → MCP tool invocation
  → Retrieval orchestration (expand + preset + request)
  → Semantic retrieval (searchSemanticCodebase)
  → Reranking
  → Interpretation (tool-specific)
  → Structured JSON engineering context
```

---

## 6. Workflow inference flow (`trace_workflow`)

```text
Workflow string
  → expandWorkflowQuery (curated terms)
  → WORKFLOW_PRESET (broader module bias, topK)
  → retrieve hits
  → groupArchitectureHits (shared with architecture tool)
  → workflowGraph
  → inferWorkflowRelationships (preview evidence aggregation)
  → synthesizeWorkflowPaths (greedy chains)
```

**Not included:** global call graph, AST, planners.

---

## 7. Relationship inference architecture

- **Input:** same-hit-set previews + architecture buckets.
- **Mechanism:** type-name / autowired / method-call / repository CRUD **regex signals** with **weighted evidence** and publish thresholds.
- **Output:** `relationships[]` with `evidence[]`, `confidence`, `reason`; optional **`workflowPaths`**.

---

## 8. Reranking strategy (conceptual)

Reranking uses **chunk metadata** and **intent-style boosts** implemented in the vector-search package (weights, noise heuristics). MCP tools **do not** re-implement rerank math—they consume results.

---

## 9. Validation scoring (`explain_architecture` grouping)

Validation placement uses a **weighted score** with a **minimum threshold**; strong scores resist domain demotion. See `resultGrouping.ts` in `@amrit-brain/mcp-server`.

---

## 10. Repository grouping

Repositories are detected via **path/filename/preview** heuristics (e.g. `*Repo`, `JpaRepository`, `@Repository`) and routed to **`repositories[]`** before generic service classification.

---

## 11. Workflow path synthesis

Paths are **not** full graph traversals:

- Start at **entrypoints** (controllers).
- Follow highest-confidence **published** edges up to a small max depth / branch count.
- **Cycle avoidance** via visited node names.

---

## 12. Endpoint discovery (`find_endpoints`)

```text
Domain
  → expandArchitectureQuery (reuse architecture expansion)
  → ENDPOINT_PRESET (controller bias, longer previews)
  → retrieve hits
  → merge controller previews per type name
  → regex extraction of @GetMapping / @PostMapping / @RequestMapping…
  → optional: architecture grouping + relationship hints
```

---

## 13. Package layout (MCP server)

- `src/adapters/retrievalAdapter.ts` — env resolution, `executeSemanticSearch`, user-facing retrieval errors, optional timing.
- `src/tools/shared/` — query expansion, retrieval presets, grouping, workflow inference, endpoint heuristics.
- `src/tools/*Tool.ts` — MCP tool registration + Zod validation.
