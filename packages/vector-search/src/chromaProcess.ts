import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { ChromaClient } from "chromadb";

export async function waitForChromaServer(
  host: string,
  port: number,
  timeoutMs: number,
  log: (message: string) => void,
): Promise<boolean> {
  const client = new ChromaClient({ host, port });
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await client.heartbeat();
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  log("Timed out waiting for ChromaDB HTTP server.");
  return false;
}

export interface ManagedChromaChild {
  child: ChildProcess;
  stop: () => void;
}

/**
 * Starts `chroma run` from PATH (install with `pip install chromadb`).
 * The npm `chroma` CLI does not support Windows x64; use the Python entry point.
 */
export function spawnChromaRun(opts: {
  dataPath: string;
  port: number;
  host?: string;
  log: (message: string) => void;
}): ManagedChromaChild | undefined {
  fs.mkdirSync(opts.dataPath, { recursive: true });
  const host = opts.host ?? "127.0.0.1";
  const args = ["run", "--path", opts.dataPath, "--port", String(opts.port), "--host", host];
  const child = spawn("chroma", args, {
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  if (!child.pid) {
    opts.log("Failed to spawn `chroma` (is Python Chroma on PATH? pip install chromadb).");
    return undefined;
  }
  opts.log(`Started Chroma subprocess (pid=${child.pid}) chroma ${args.join(" ")}`);
  const onLog = (buf: Buffer, channel: "stdout" | "stderr") => {
    const s = buf.toString("utf8").trim();
    if (s.length > 0) {
      opts.log(`[chroma ${channel}] ${s}`);
    }
  };
  child.stdout?.on("data", (d) => onLog(d as Buffer, "stdout"));
  child.stderr?.on("data", (d) => onLog(d as Buffer, "stderr"));
  child.on("error", (err) => {
    opts.log(`Chroma process error: ${String(err)}`);
  });
  child.on("exit", (code, signal) => {
    opts.log(`Chroma process exited (code=${code}, signal=${signal ?? "none"}).`);
  });
  return {
    child,
    stop: () => {
      if (!child.killed) {
        child.kill("SIGTERM");
      }
    },
  };
}
