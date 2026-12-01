import { randomBytes } from "node:crypto";

/** What pi-desk needs to know about one pi session file. */
export interface ParsedSession {
  id: string;
  cwd: string;
  createdAt: string;
  name?: string;
  firstMessage?: string;
  /** ID of the last tree entry in the file; new entries chain onto it. */
  lastEntryId?: string;
}

/**
 * Parse a pi session JSONL file (see pi docs/session-format.md).
 * Returns null when the first line is not a session header.
 */
export function parseSessionFile(text: string): ParsedSession | null {
  const lines = text.split("\n");
  const header = tryJson(lines[0]);
  if (!header || header.type !== "session" || typeof header.id !== "string") return null;

  const result: ParsedSession = {
    id: header.id,
    cwd: typeof header.cwd === "string" ? header.cwd : "",
    createdAt: typeof header.timestamp === "string" ? header.timestamp : "",
  };

  for (let i = 1; i < lines.length; i++) {
    const entry = tryJson(lines[i]);
    if (!entry) continue;
    if (typeof entry.id === "string") result.lastEntryId = entry.id;

    if (entry.type === "session_info") {
      const name = typeof entry.name === "string" ? entry.name.trim() : "";
      result.name = name || undefined;
    } else if (entry.type === "message" && result.firstMessage === undefined && entry.message?.role === "user") {
      const text = messageText(entry.message.content);
      if (text) result.firstMessage = text;
    }
  }
  return result;
}

/** A JSONL line that names a session, chained onto `parentId`. */
export function sessionInfoLine(opts: { parentId: string | null | undefined; name: string; now?: Date; id?: string }): string {
  const entry = {
    type: "session_info",
    id: opts.id ?? randomBytes(4).toString("hex"),
    parentId: opts.parentId ?? null,
    timestamp: (opts.now ?? new Date()).toISOString(),
    name: opts.name.trim(),
  };
  return JSON.stringify(entry) + "\n";
}

function messageText(content: unknown): string {
  let raw = "";
  if (typeof content === "string") raw = content;
  else if (Array.isArray(content)) {
    raw = content
      .filter((b) => b && b.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join(" ");
  }
  return raw.replace(/\s+/g, " ").trim();
}

// biome-ignore lint: loose JSON
function tryJson(line: string | undefined): any {
  if (!line) return null;
  try {
    const v = JSON.parse(line);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}
