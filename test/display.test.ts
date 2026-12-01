import { describe, expect, it } from "vitest";
import { displayName, formatWhen } from "../src/lib/display";

describe("displayName", () => {
  it("prefers the session name", () => {
    expect(displayName({ name: "Refactor auth", firstMessage: "hello" })).toBe("Refactor auth");
  });

  it("falls back to the first message, truncated with an ellipsis", () => {
    expect(displayName({ firstMessage: "short" })).toBe("short");
    const long = "x".repeat(100);
    const out = displayName({ firstMessage: long }, 40);
    expect(out).toHaveLength(40);
    expect(out.endsWith("…")).toBe(true);
  });

  it("labels empty sessions", () => {
    expect(displayName({})).toBe("New session");
    expect(displayName({ name: "   " })).toBe("New session");
  });
});

describe("formatWhen", () => {
  const now = new Date(2026, 4, 10, 15, 0); // 10 May 2026 15:00 local

  it("shows time for today", () => {
    expect(formatWhen(new Date(2026, 4, 10, 9, 5).getTime(), now)).toBe("09:05");
  });

  it("shows 'Yesterday'", () => {
    expect(formatWhen(new Date(2026, 4, 9, 23, 0).getTime(), now)).toBe("Yesterday");
  });

  it("shows month and day this year, and the year otherwise", () => {
    expect(formatWhen(new Date(2026, 0, 3).getTime(), now)).toBe("Jan 3");
    expect(formatWhen(new Date(2025, 11, 31).getTime(), now)).toBe("Dec 31, 2025");
  });
});
