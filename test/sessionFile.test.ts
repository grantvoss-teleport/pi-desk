import { describe, expect, it } from "vitest";
import { parseSessionFile, sessionInfoLine } from "../src/lib/sessionFile";

const header = { type: "session", version: 3, id: "abc-123", timestamp: "2026-01-02T10:00:00.000Z", cwd: "/p/hack" };
const jsonl = (...entries: unknown[]) => entries.map((e) => JSON.stringify(e)).join("\n") + "\n";

describe("parseSessionFile", () => {
  it("reads id, cwd and timestamp from the header", () => {
    const s = parseSessionFile(jsonl(header));
    expect(s).toMatchObject({ id: "abc-123", cwd: "/p/hack", createdAt: "2026-01-02T10:00:00.000Z" });
    expect(s?.name).toBeUndefined();
    expect(s?.firstMessage).toBeUndefined();
  });

  it("returns null for a file without a session header", () => {
    expect(parseSessionFile("")).toBeNull();
    expect(parseSessionFile(jsonl({ type: "message" }))).toBeNull();
    expect(parseSessionFile("not json\n")).toBeNull();
  });

  it("takes the first user message, from string or text-block content", () => {
    const s = parseSessionFile(
      jsonl(
        header,
        { type: "message", id: "s1", parentId: null, message: { role: "system", content: "" } },
        { type: "message", id: "u1", parentId: "s1", message: { role: "user", content: [{ type: "image" }, { type: "text", text: "  Fix   the\nbuild " }] } },
        { type: "message", id: "u2", parentId: "u1", message: { role: "user", content: "second" } },
      ),
    );
    expect(s?.firstMessage).toBe("Fix the build");
    expect(s?.lastEntryId).toBe("u2");
  });

  it("uses the latest session_info name, and a cleared name clears it", () => {
    const named = parseSessionFile(
      jsonl(header, { type: "session_info", id: "a", parentId: null, name: "Old" }, { type: "session_info", id: "b", parentId: "a", name: "New" }),
    );
    expect(named?.name).toBe("New");
    const cleared = parseSessionFile(jsonl(header, { type: "session_info", id: "a", parentId: null, name: "Old" }, { type: "session_info", id: "b", parentId: "a" }));
    expect(cleared?.name).toBeUndefined();
  });

  it("skips malformed lines and tolerates a truncated last line", () => {
    const text = jsonl(header, { type: "session_info", id: "a", parentId: null, name: "Ok" }) + "garbage\n{\"type\":\"mess";
    expect(parseSessionFile(text)?.name).toBe("Ok");
  });
});

describe("sessionInfoLine", () => {
  it("builds a session_info entry chained to the last entry", () => {
    const line = sessionInfoLine({ parentId: "u2", name: "  My session ", now: new Date("2026-03-04T05:06:07.000Z"), id: "deadbeef" });
    expect(JSON.parse(line)).toEqual({ type: "session_info", id: "deadbeef", parentId: "u2", timestamp: "2026-03-04T05:06:07.000Z", name: "My session" });
    expect(line.endsWith("\n")).toBe(true);
  });

  it("round-trips through parseSessionFile", () => {
    const text = jsonl(header, { type: "message", id: "u1", parentId: null, message: { role: "user", content: "hi" } });
    const updated = text + sessionInfoLine({ parentId: "u1", name: "Renamed" });
    const s = parseSessionFile(updated);
    expect(s?.name).toBe("Renamed");
    expect(s?.lastEntryId).toMatch(/^[0-9a-f]{8}$/);
  });
});
