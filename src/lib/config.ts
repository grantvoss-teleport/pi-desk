export interface Config {
  /** Folder whose subfolders are projects. */
  projectsRoot: string;
  /** Where pi stores sessions. */
  sessionsDir: string;
  /** pi executable; resolved through the login shell's PATH. */
  piPath: string;
  fontFamily: string;
  fontSize: number;
}

export const DEFAULT_CONFIG: Config = {
  projectsRoot: "~/Claude/Projects",
  sessionsDir: "~/.pi/agent/sessions",
  piPath: "pi",
  fontFamily: "Menlo, Monaco, 'SF Mono', monospace",
  fontSize: 13,
};

/** Merge a parsed config file over defaults, ignoring bad values and expanding `~`. */
export function resolveConfig(raw: unknown, home: string, env: Record<string, string | undefined>): Config {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (k: keyof Config, fallback: string) => (typeof r[k] === "string" && (r[k] as string).trim() ? (r[k] as string) : fallback);
  const expand = (p: string) => (p === "~" ? home : p.startsWith("~/") ? `${home}${p.slice(1)}` : p);

  return {
    projectsRoot: expand(str("projectsRoot", DEFAULT_CONFIG.projectsRoot)),
    sessionsDir: expand(str("sessionsDir", env.PI_CODING_AGENT_SESSION_DIR || DEFAULT_CONFIG.sessionsDir)),
    piPath: str("piPath", DEFAULT_CONFIG.piPath),
    fontFamily: str("fontFamily", DEFAULT_CONFIG.fontFamily),
    fontSize: typeof r.fontSize === "number" && r.fontSize > 4 && r.fontSize < 72 ? r.fontSize : DEFAULT_CONFIG.fontSize,
  };
}
