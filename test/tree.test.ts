import { describe, expect, it } from "vitest";
import { buildTree, type SessionSummary } from "../src/lib/tree";

const root = "/home/me/Projects";
const s = (id: string, cwd: string, mtime: number, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  id,
  file: `/sessions/${id}.jsonl`,
  cwd,
  createdAt: new Date(mtime).toISOString(),
  mtime,
  ...extra,
});

describe("buildTree", () => {
  it("lists every project folder alphabetically (case-insensitive), even without sessions", () => {
    const tree = buildTree({ root, projectDirs: ["zeta", "Alpha", "beta"], sessions: [] });
    expect(tree.projects.map((p) => p.name)).toEqual(["Alpha", "beta", "zeta"]);
    expect(tree.projects[0]).toMatchObject({ path: `${root}/Alpha`, sessions: [], subprojects: [] });
    expect(tree.other).toEqual([]);
  });

  it("puts sessions under their project, newest first", () => {
    const tree = buildTree({ root, projectDirs: ["hack"], sessions: [s("old", `${root}/hack`, 1), s("new", `${root}/hack`, 5)] });
    expect(tree.projects[0].sessions.map((x) => x.id)).toEqual(["new", "old"]);
  });

  it("groups subfolder sessions into one-level subprojects labeled by relative path", () => {
    const tree = buildTree({
      root,
      projectDirs: ["hack"],
      sessions: [s("a", `${root}/hack/my-app`, 1), s("b", `${root}/hack/a/b`, 2), s("c", `${root}/hack/my-app/`, 3)],
    });
    const hack = tree.projects[0];
    expect(hack.sessions).toEqual([]);
    expect(hack.subprojects.map((sp) => [sp.name, sp.path, sp.sessions.map((x) => x.id)])).toEqual([
      ["a/b", `${root}/hack/a/b`, ["b"]],
      ["my-app", `${root}/hack/my-app`, ["c", "a"]],
    ]);
  });

  it("sends sessions outside the root, or in missing/hidden project folders, to Other", () => {
    const tree = buildTree({
      root,
      projectDirs: ["hack"],
      sessions: [s("home", "/home/me", 1), s("gone", `${root}/deleted/x`, 2), s("rootitself", root, 3), s("sibling", `${root}-old/x`, 4)],
    });
    expect(tree.other.map((x) => x.id)).toEqual(["sibling", "rootitself", "gone", "home"]);
  });

  it("handles a root given with a trailing slash", () => {
    const tree = buildTree({ root: root + "/", projectDirs: ["hack"], sessions: [s("a", `${root}/hack`, 1)] });
    expect(tree.projects[0].sessions.map((x) => x.id)).toEqual(["a"]);
  });
});
