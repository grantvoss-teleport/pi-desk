import { execFile } from "node:child_process";
import { envProbeCommand, parseEnvProbe } from "../lib/shell";

let cached: Promise<Record<string, string>> | undefined;

/**
 * The environment a terminal would have: PATH, API keys, etc. from the user's
 * login shell. Apps launched from the Dock don't get these. Resolved once.
 */
export function shellEnv(): Promise<Record<string, string>> {
  cached ??= new Promise((resolve) => {
    const base = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
    const { file, args } = envProbeCommand(process.env.SHELL);
    const child = execFile(file, args, { timeout: 10_000, maxBuffer: 10 * 1024 * 1024, env: { ...base, PI_DESK_RESOLVING_ENV: "1" } }, (err, stdout) => {
      const env = parseEnvProbe(stdout ?? "");
      if (!env) console.warn("pi-desk: couldn't read login shell environment, using app environment", err?.message ?? "");
      resolve(env ?? base);
    });
    child.stdin?.end();
  });
  return cached;
}
