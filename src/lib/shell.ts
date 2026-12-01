const MARK = "__PI_DESK_ENV__";

/**
 * Command that prints the user's login-shell environment between markers.
 * Run without a TTY so interactive prompts (oh-my-zsh updates, p10k) stay quiet.
 */
export function envProbeCommand(shell: string | undefined): { file: string; args: string[] } {
  return { file: shell || "/bin/zsh", args: ["-l", "-i", "-c", `printf '%s' '${MARK}'; command env -0; printf '%s' '${MARK}'`] };
}

/** Parse the output of `envProbeCommand`. Returns null if the markers are missing. */
export function parseEnvProbe(output: string): Record<string, string> | null {
  const start = output.indexOf(MARK);
  const end = output.lastIndexOf(MARK);
  if (start < 0 || end <= start) return null;
  const env: Record<string, string> = {};
  for (const pair of output.slice(start + MARK.length, end).split("\0")) {
    const eq = pair.indexOf("=");
    if (eq > 0) env[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return env;
}

/** Find an executable on PATH, like `which`. `isExecutable` is injected for testing. */
export function resolveExecutable(name: string, path: string | undefined, isExecutable: (p: string) => boolean): string | null {
  if (name.includes("/")) return isExecutable(name) ? name : null;
  for (const dir of (path ?? "").split(":")) {
    if (!dir) continue;
    const candidate = `${dir.replace(/\/+$/, "")}/${name}`;
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

/** pi CLI arguments for opening an existing session or starting a new one. */
export function piArgs(opts: { extension: string; sessionFile?: string; name?: string }): string[] {
  const args = ["-e", opts.extension];
  if (opts.sessionFile) return [...args, "--session", opts.sessionFile];
  const name = opts.name?.trim();
  return name ? [...args, "--name", name] : args;
}
