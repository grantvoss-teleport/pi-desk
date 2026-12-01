import { describe, expect, it } from "vitest";
import { envProbeCommand, parseEnvProbe, piArgs, resolveExecutable } from "../src/lib/shell";

describe("envProbeCommand", () => {
  it("runs env -0 through an interactive login shell", () => {
    const { file, args } = envProbeCommand("/bin/bash");
    expect(file).toBe("/bin/bash");
    expect(args.slice(0, 3)).toEqual(["-l", "-i", "-c"]);
    expect(args[3]).toContain("env -0");
  });

  it("falls back to /bin/zsh", () => {
    expect(envProbeCommand(undefined).file).toBe("/bin/zsh");
  });
});

describe("parseEnvProbe", () => {
  const M = "__PI_DESK_ENV__";

  it("parses NUL-separated pairs between the markers, ignoring shell noise", () => {
    const out = `[oh-my-zsh] noise\n${M}PATH=/opt/bin:/usr/bin\0MULTI=a\nb\0EQ=x=y\0${M}trailing`;
    expect(parseEnvProbe(out)).toEqual({ PATH: "/opt/bin:/usr/bin", MULTI: "a\nb", EQ: "x=y" });
  });

  it("returns null without markers", () => {
    expect(parseEnvProbe("PATH=/usr/bin\0")).toBeNull();
  });
});

describe("resolveExecutable", () => {
  const exists = (set: string[]) => (p: string) => set.includes(p);

  it("searches PATH in order", () => {
    expect(resolveExecutable("pi", "/a:/b/:/c", exists(["/b/pi", "/c/pi"]))).toBe("/b/pi");
  });

  it("accepts explicit paths only if executable", () => {
    expect(resolveExecutable("/opt/pi", "/a", exists(["/opt/pi"]))).toBe("/opt/pi");
    expect(resolveExecutable("./pi", "/a", exists([]))).toBeNull();
  });

  it("returns null when not found", () => {
    expect(resolveExecutable("pi", undefined, exists([]))).toBeNull();
  });
});

describe("piArgs", () => {
  const ext = "/app/pi-desk-bridge.ts";

  it("opens an existing session by file", () => {
    expect(piArgs({ extension: ext, sessionFile: "/s/x.jsonl" })).toEqual(["-e", ext, "--session", "/s/x.jsonl"]);
  });

  it("starts a new named session", () => {
    expect(piArgs({ extension: ext, name: " Feature X " })).toEqual(["-e", ext, "--name", "Feature X"]);
  });

  it("starts a new unnamed session", () => {
    expect(piArgs({ extension: ext, name: "  " })).toEqual(["-e", ext]);
  });
});
