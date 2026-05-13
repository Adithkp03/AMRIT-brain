# AMRIT Brain

## Retrieval-Oriented SDLC Intelligence Platform for Large Engineering Repositories

AMRIT Brain is a modular engineering intelligence platform built for large-scale repositories such as the AMRIT HWC-API ecosystem.

The platform combines:

* semantic code retrieval,
* architecture understanding,
* workflow reconstruction,
* endpoint discovery,
* and explainable engineering inference

into a unified MCP-native retrieval system.

Instead of relying on heavyweight AST parsing, graph databases, or autonomous agents, AMRIT Brain uses a retrieval-first architecture built on semantic search, metadata-aware reranking, and deterministic workflow inference.

---

# Key Features

## Semantic Engineering Retrieval

Search large repositories using natural language queries.

Examples:

* “How does JWT validation work?”
* “How does immunization validation work?”

---

## Architecture Intelligence

Explain engineering domains through structured architectural grouping.

The platform organizes retrieved results into:

* controllers
* services
* validations
* repositories
* supporting infrastructure

Examples:

* “Explain teleconsultation architecture”
* “Explain beneficiary registration architecture”

---

## Workflow Reconstruction

Trace engineering workflows across architectural layers using explainable relationship inference.

The system reconstructs:

* controller → service
* service → validation
* service → repository
* supporting infrastructure interactions

Examples:

* “Trace beneficiary registration workflow”
* “Trace JWT validation workflow”

---

## Endpoint Discovery

Extract API endpoints from retrieved controller layers.

Supports:

* GET
* POST
* PUT
* DELETE
* PATCH
* RequestMapping patterns

Examples:

* “Find immunization endpoints”
* “Find teleconsultation endpoints”

---

## Explainable Inference

All workflow relationships remain inspectable and evidence-driven.

Relationships are inferred using:

* dependency injection patterns
* method invocation signals
* repository interaction patterns
* validation references
* semantic workflow alignment

No black-box workflow generation is used.

---

# Architecture Overview

```text id="rd1"
Repository Sources
        ↓
Repository Ingestion
        ↓
Semantic Chunking
        ↓
Metadata Enrichment
        ↓
Embedding Generation
        ↓
Chroma Vector Storage
        ↓
Semantic Retrieval
        ↓
Metadata-Aware Reranking
        ↓
Architecture Interpretation
        ↓
Workflow Inference
        ↓
MCP Tooling Layer
```

---

# Core MCP Tools

| Tool                 | Purpose                        |
| -------------------- | ------------------------------ |
| semantic_search      | Semantic engineering retrieval |
| explain_architecture | Architecture-aware grouping    |
| trace_workflow       | Workflow reconstruction        |
| find_endpoints       | Endpoint discovery             |

---

# System Design Principles

AMRIT Brain was designed around the following principles:

* Retrieval-first architecture
* Deterministic workflow inference
* Explainable engineering intelligence
* Lightweight semantic reconstruction
* Modular interpretation layers
* MCP-native interoperability
* Repository-scale retrieval

The platform intentionally avoids:

* AST parsing frameworks
* graph databases
* autonomous agents
* heavyweight static analysis systems

---

# Repository Scale

Example indexing statistics from the AMRIT HWC-API repository:

```text id="rd2"
Indexed files: 793
Semantic chunks: 3239
```

The platform supports:

* controllers
* services
* validations
* repositories
* configuration files
* utilities
* markdown/docs

---

# Technology Stack

| Layer              | Technology                         |
| ------------------ | ---------------------------------- |
| Language           | TypeScript                         |
| Runtime            | Node.js                            |
| Package Manager    | pnpm                               |
| Vector Database    | ChromaDB                           |
| Embeddings         | Xenova all-MiniLM-L6-v2            |
| MCP Integration    | Model Context Protocol             |
| Retrieval Engine   | Custom semantic retrieval pipeline |
| Workflow Inference | Deterministic heuristic inference  |

---

# Monorepo Structure

```text id="rd3"
packages/
├── shared/
├── github-mcp/
├── vector-search/
└── mcp-server/

cli/
docs/
```

---

# Retrieval Pipeline

## 1. Repository Ingestion

Repositories are scanned recursively and classified into:

* controller
* service
* auth
* fhir
* config
* utility
* other

---

## 2. Semantic Chunking

Files are chunked using code-aware heuristics:

* Java/Kotlin/TypeScript methods
* classes
* annotations
* markdown sections
* YAML/property blocks

---

## 3. Embedding Generation

Chunks are embedded using:

```text id="rd4"
Xenova/all-MiniLM-L6-v2
```

---

## 4. Vector Indexing

Embeddings are stored inside ChromaDB with metadata-rich indexing.

---

## 5. Semantic Retrieval

Natural language queries retrieve semantically relevant engineering chunks.

---

## 6. Metadata-Aware Reranking

Results are reranked using:

* module type boosts
* intent-aware scoring
* noise suppression
* diversity balancing

---

## 7. Workflow Interpretation

Retrieved chunks are transformed into:

* architecture groupings
* workflow relationships
* endpoint structures
* workflow paths

---

# Workflow Inference

Workflow relationships are inferred using explainable heuristics such as:

* dependency injection detection
* method invocation matching
* repository interaction patterns
* validation references
* semantic alignment

Example workflow path:

```text id="rd5"
RegistrarController
→ RegistrarServiceImpl
→ RegistrarRepoBenData
```

---

# Endpoint Extraction

The platform supports extraction of:

* HTTP methods
* route paths
* controller handlers
* workflow hints

Supported mappings:

* @GetMapping
* @PostMapping
* @PutMapping
* @DeleteMapping
* @PatchMapping
* @RequestMapping

Including multiline annotation formats.

---

# Installation

## Prerequisites

* Node.js
* pnpm
* Python 3.x
* ChromaDB

---

# Setup

## 1. Clone Repository

```bash id="rd6"
git clone <repo-url>
cd amrit-brain
```

---

## 2. Install Dependencies

```bash id="rd7"
pnpm install
```

---

## 3. Build

```bash id="rd8"
pnpm run build
```

---

# ChromaDB Setup

Install ChromaDB:

```bash id="rd9"
pip install chromadb
```

Start Chroma:

```bash id="rd10"
chroma run --path "./.amrit/chroma" --port 8000 --host 127.0.0.1
```

---

# Repository Indexing

```bash id="rd11"
pnpm --filter @amrit-brain/cli exec amrit-brain index "path/to/HWC-API" HWC-API --chroma-path "./.amrit/chroma" --port 8000
```

---

# MCP Server

Set environment variables:

```bash id="rd12"
AMRIT_CHROMADB_PATH=./.amrit/chroma
AMRIT_CHROMADB_COLLECTION=amrit_HWC-API
AMRIT_CHROMADB_HOST=127.0.0.1
AMRIT_CHROMADB_PORT=8000
```

Run MCP server:

```bash id="rd13"
node packages/mcp-server/dist/server.js
```

---

# Example Queries

## semantic_search

```json id="rd14"
{
  "query": "How does JWT validation work?"
}
```

---

## explain_architecture

```json id="rd15"
{
  "domain": "teleconsultation"
}
```

---

## trace_workflow

```json id="rd16"
{
  "workflow": "beneficiary registration"
}
```

---

## find_endpoints

```json id="rd17"
{
  "domain": "immunization"
}
```

---

# Documentation

| Document             | Purpose                  |
| -------------------- | ------------------------ |
| docs/architecture.md | System architecture      |
| docs/evaluation.md   | Evaluation & limitations |
| docs/demo-queries.md | Demo query library       |
| docs/examples/       | Example outputs          |

---

# Limitations

AMRIT Brain intentionally prioritizes:

* lightweight retrieval,
* explainability,
* deterministic inference,
* and modularity.

Current limitations:

* workflow inference is heuristic-based
* no AST/call graph analysis
* relationships are retrieval-bounded
* inference operates on semantic chunks rather than full-program analysis

These tradeoffs were intentional to preserve scalability and explainability.

---

# Future Improvements

Potential future directions:

* richer workflow inference
* multi-repository federation
* frontend visualization layer
* engineering analytics
* retrieval evaluation benchmarking
* incremental indexing

---

# Project Positioning

AMRIT Brain is not a generic AI coding assistant.

It is a:

## Retrieval-Oriented SDLC Intelligence Platform

designed to help developers:

* understand large repositories,
* reconstruct workflows,
* explore architecture,
* discover endpoints,
* and navigate engineering systems semantically.

---

# License

MIT License

---

# Acknowledgements

Built for:

* AMRIT ecosystem exploration
* MCP-native engineering tooling
* SDLC intelligence experimentation
* large-scale repository understanding
