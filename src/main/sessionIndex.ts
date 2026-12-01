import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { parseSessionFile } from "../lib/sessionFile";
import type { SessionSummary } from "../lib/tree";

type CacheEntry = { mtime: number; size: number; summary: SessionSummary | null; lastEntryId?: string };

/** Scans pi's sessions directory, re-parsing only files that changed. */
export class SessionIndex {
  private cache = new Map<string, CacheEntry>();

  constructor(private sessionsDir: string) {}

  async scan(): Promise<SessionSummary[]> {
    const files = await listSessionFiles(this.sessionsDir);
    const seen = new Set(files);
    for (const key of this.cache.keys()) if (!seen.has(key)) this.cache.delete(key);

    const results = await Promise.all(files.map((f) => this.load(f)));
    return results.filter((s): s is SessionSummary => s !== null);
  }

  /** ID of the last entry in a session file, for chaining appended entries. */
  async lastEntryId(file: string): Promise<string | undefined> {
    this.cache.delete(file);
    await this.load(file);
    return this.cache.get(file)?.lastEntryId;
  }

  private async load(file: string): Promise<SessionSummary | null> {
    let st;
    try {
      st = await stat(file);
    } catch {
      return null;
    }
    const cached = this.cache.get(file);
    if (cached && cached.mtime === st.mtimeMs && cached.size === st.size) return cached.summary;

    let summary: SessionSummary | null = null;
    let lastEntryId: string | undefined;
    try {
      const parsed = parseSessionFile(await readFile(file, "utf8"));
      if (parsed) {
        lastEntryId = parsed.lastEntryId;
        summary = {
          id: parsed.id,
          file,
          cwd: parsed.cwd,
          createdAt: parsed.createdAt,
          mtime: st.mtimeMs,
          name: parsed.name,
          firstMessage: parsed.firstMessage,
        };
      }
    } catch {
      // unreadable file: skip it
    }
    this.cache.set(file, { mtime: st.mtimeMs, size: st.size, summary, lastEntryId });
    return summary;
  }
}

async function listSessionFiles(dir: string): Promise<string[]> {
  let groups;
  try {
    groups = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const nested = await Promise.all(
    groups
      .filter((g) => g.isDirectory())
      .map(async (g) => {
        try {
          const entries = await readdir(join(dir, g.name));
          return entries.filter((e) => e.endsWith(".jsonl")).map((e) => join(dir, g.name, e));
        } catch {
          return [];
        }
      }),
  );
  return nested.flat();
}

/** Non-hidden folders directly inside `root`. */
export async function listProjectDirs(root: string): Promise<string[]> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
  } catch {
    return [];
  }
}
