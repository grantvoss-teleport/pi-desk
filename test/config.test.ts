import { describe, expect, it } from "vitest";
import { resolveConfig, DEFAULT_CONFIG } from "../src/lib/config";

const home = "/Users/me";

describe("resolveConfig", () => {
  it("uses defaults when nothing is set", () => {
    expect(resolveConfig(undefined, home, {})).toEqual({
      ...DEFAULT_CONFIG,
      projectsRoot: "/Users/me/Claude/Projects",
      sessionsDir: "/Users/me/.pi/agent/sessions",
    });
  });

  it("expands ~ and keeps valid overrides", () => {
    const c = resolveConfig({ projectsRoot: "~/code", piPath: "/opt/pi", fontSize: 15, fontFamily: "JetBrains Mono" }, home, {});
    expect(c).toMatchObject({ projectsRoot: "/Users/me/code", piPath: "/opt/pi", fontSize: 15, fontFamily: "JetBrains Mono" });
  });

  it("ignores values of the wrong type", () => {
    const c = resolveConfig({ projectsRoot: 3, fontSize: "big", piPath: "" }, home, {});
    expect(c.projectsRoot).toBe("/Users/me/Claude/Projects");
    expect(c.fontSize).toBe(DEFAULT_CONFIG.fontSize);
    expect(c.piPath).toBe("pi");
  });

  it("honors PI_CODING_AGENT_SESSION_DIR, with the config file taking precedence", () => {
    expect(resolveConfig({}, home, { PI_CODING_AGENT_SESSION_DIR: "~/s" }).sessionsDir).toBe("/Users/me/s");
    expect(resolveConfig({ sessionsDir: "/x" }, home, { PI_CODING_AGENT_SESSION_DIR: "~/s" }).sessionsDir).toBe("/x");
  });
});
