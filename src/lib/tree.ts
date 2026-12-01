export interface SessionSummary {
  id: string;
  file: string;
  cwd: string;
  createdAt: string;
  /** Last-modified time (ms) of the session file; used for ordering. */
  mtime: number;
  name?: string;
  firstMessage?: string;
}

export interface Subproject {
  /** Path relative to the project, e.g. "my-app" or "a/b". */
  name: string;
  path: string;
  sessions: SessionSummary[];
}

export interface Project {
  name: string;
  path: string;
  sessions: SessionSummary[];
  subprojects: Subproject[];
}

export interface Tree {
  root: string;
  projects: Project[];
  other: SessionSummary[];
}

const trimSlash = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
const byNewest = (a: SessionSummary, b: SessionSummary) => b.mtime - a.mtime;
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/**
 * Group sessions under the folders of `root`.
 * - A session whose cwd is `root/<project>` belongs to that project.
 * - A session in `root/<project>/<rest>` belongs to subproject `<rest>` of that project.
 * - Everything else (outside root, root itself, unknown project) goes to `other`.
 */
export function buildTree(input: { root: string; projectDirs: string[]; sessions: SessionSummary[] }): Tree {
  const root = trimSlash(input.root);
  const projects = new Map<string, Project>();
  for (const dir of input.projectDirs) {
    projects.set(dir, { name: dir, path: `${root}/${dir}`, sessions: [], subprojects: [] });
  }
  const subs = new Map<Project, Map<string, Subproject>>();
  const other: SessionSummary[] = [];

  for (const session of input.sessions) {
    const cwd = trimSlash(session.cwd);
    const rel = cwd.startsWith(`${root}/`) ? cwd.slice(root.length + 1) : null;
    const [top, ...rest] = rel ? rel.split("/") : [];
    const project = top ? projects.get(top) : undefined;
    if (!project) {
      other.push(session);
      continue;
    }
    if (rest.length === 0) {
      project.sessions.push(session);
      continue;
    }
    const subName = rest.join("/");
    let bucket = subs.get(project);
    if (!bucket) subs.set(project, (bucket = new Map()));
    let sub = bucket.get(subName);
    if (!sub) bucket.set(subName, (sub = { name: subName, path: `${project.path}/${subName}`, sessions: [] }));
    sub.sessions.push(session);
  }

  for (const [project, bucket] of subs) {
    project.subprojects = [...bucket.values()].sort(byName);
    for (const sub of project.subprojects) sub.sessions.sort(byNewest);
  }
  for (const project of projects.values()) project.sessions.sort(byNewest);

  return { root, projects: [...projects.values()].sort(byName), other: other.sort(byNewest) };
}
