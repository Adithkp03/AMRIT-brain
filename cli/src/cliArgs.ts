export interface ParsedCli {
  positional: string[];
  flags: Record<string, string>;
}

/** Minimal `--key=value` / `--key value` flag parsing. */
export function parseCliArgs(argv: string[]): ParsedCli {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = "true";
        }
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}
