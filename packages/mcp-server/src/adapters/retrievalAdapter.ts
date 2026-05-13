import path from "node:path";
import {
  readIndexManifest,
  searchSemanticCodebase,
  type SemanticSearchConnectConfig,
  type SemanticSearchHit,
  type SemanticSearchRequest,
} from "@amrit-brain/vector-search";
import { withMcpTiming } from "../mcpTiming.js";

export type { SemanticSearchConnectConfig, SemanticSearchRequest } from "@amrit-brain/vector-search";

export type ResolveConnectResult =
  | { ok: true; config: SemanticSearchConnectConfig }
  | { ok: false; error: string };

/**
 * Resolve Chroma connection from environment (stdio MCP friendly).
 *
 * - `AMRIT_CHROMADB_PATH` (required): Chroma persistence directory, e.g. `<repo>/.amrit/chroma`
 * - `AMRIT_CHROMADB_COLLECTION` (optional): falls back to `.amrit-index-manifest.json` in that path
 * - `AMRIT_CHROMADB_HOST` (default `127.0.0.1`), `AMRIT_CHROMADB_PORT` (default `8000`)
 * - `AMRIT_CHROMA_AUTO_START=1`: spawn `chroma run` if nothing listens (same as CLI auto-start)
 * - `AMRIT_MCP_DEBUG=1`: log vector-search diagnostics to stderr
 * - `AMRIT_MCP_TIMING=1`: log semantic retrieval wall time (ms) to stderr
 */
export function resolveSemanticSearchConnectFromEnv(): ResolveConnectResult {
  const chromaPersistPath = process.env.AMRIT_CHROMADB_PATH?.trim();
  if (!chromaPersistPath) {
    return {
      ok: false,
      error:
        "Missing AMRIT_CHROMADB_PATH. Set it to your Chroma data directory (same as `amrit-brain index --chroma-path`).",
    };
  }

  const resolvedPath = path.resolve(chromaPersistPath);
  let collectionName = process.env.AMRIT_CHROMADB_COLLECTION?.trim();
  if (!collectionName) {
    const manifest = readIndexManifest(resolvedPath);
    collectionName = manifest?.collectionName;
  }
  if (!collectionName) {
    return {
      ok: false,
      error:
        "Missing AMRIT_CHROMADB_COLLECTION and no `.amrit-index-manifest.json` under AMRIT_CHROMADB_PATH. Run `amrit-brain index` or set the collection name.",
    };
  }

  const host = process.env.AMRIT_CHROMADB_HOST?.trim() || "127.0.0.1";
  const port = Number(process.env.AMRIT_CHROMADB_PORT ?? "8000");
  const autoStartChroma =
    process.env.AMRIT_CHROMA_AUTO_START === "1" || process.env.AMRIT_CHROMA_AUTO_START === "true";

  const log =
    process.env.AMRIT_MCP_DEBUG === "1" || process.env.AMRIT_MCP_DEBUG === "true"
      ? (m: string) => {
          console.error(`[amrit-mcp] ${m}`);
        }
      : undefined;

  return {
    ok: true,
    config: {
      chromaPersistPath: resolvedPath,
      collectionName,
      host,
      port,
      autoStartChroma,
      log,
    },
  };
}

function formatRetrievalFailure(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (/econnrefused|connect.*refused|failed to connect/i.test(raw)) {
    return `Chroma connection failed (${raw}). Ensure Chroma is running (e.g. \`chroma run\`) and AMRIT_CHROMADB_HOST / AMRIT_CHROMADB_PORT match your server.`;
  }
  if (/not found|does not exist|unknown collection|no such collection|404/i.test(lower)) {
    return `Chroma collection not found or inaccessible: ${raw}. Check AMRIT_CHROMADB_COLLECTION or re-run \`amrit-brain index\` for this persist path.`;
  }
  if (/enoent|no such file|cannot find module/i.test(lower)) {
    return `Index or path error: ${raw}. Verify AMRIT_CHROMADB_PATH points at an indexed Chroma directory.`;
  }
  return `Semantic retrieval failed: ${raw}`;
}

export async function executeSemanticSearch(
  input: SemanticSearchRequest,
): Promise<{ hits: SemanticSearchHit[] }> {
  const resolved = resolveSemanticSearchConnectFromEnv();
  if (!resolved.ok) {
    throw new Error(resolved.error);
  }
  return withMcpTiming("semantic_retrieval", async () => {
    try {
      return await searchSemanticCodebase(resolved.config, input);
    } catch (e) {
      throw new Error(formatRetrievalFailure(e));
    }
  });
}
