/** Lightweight stderr timing for MCP (set `AMRIT_MCP_TIMING=1`). */
export function mcpTimingEnabled(): boolean {
  return process.env.AMRIT_MCP_TIMING === "1" || process.env.AMRIT_MCP_TIMING === "true";
}

export function logMcpTiming(label: string, elapsedMs: number): void {
  if (!mcpTimingEnabled()) {
    return;
  }
  console.error(`[amrit-mcp] timing ${label}_ms=${elapsedMs.toFixed(1)}`);
}

export function withMcpTimingSync<T>(label: string, fn: () => T): T {
  if (!mcpTimingEnabled()) {
    return fn();
  }
  const t0 = performance.now();
  try {
    return fn();
  } finally {
    logMcpTiming(label, performance.now() - t0);
  }
}

export async function withMcpTiming<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (!mcpTimingEnabled()) {
    return fn();
  }
  const t0 = performance.now();
  try {
    return await fn();
  } finally {
    logMcpTiming(label, performance.now() - t0);
  }
}
