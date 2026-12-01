import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { displayName, formatWhen } from "../lib/display";
import type { Project, SessionSummary, Subproject } from "../lib/tree";
import type { AppState } from "../main/main";
import type { TermState } from "../main/terminals";
import type { PiDeskApi } from "../preload";

const api = (window as unknown as { piDesk: PiDeskApi }).piDesk;
const SESSIONS_SHOWN = 10;

// ---------- state ----------

let state: AppState | null = null;
let activeTerm: string | null = null;
/** Folder for ⌘N when no terminal is active: the last project/subproject clicked. */
let selectedFolder: string | null = null;
const collapsed = new Set<string>(JSON.parse(localStorage.getItem("collapsed") ?? "[]"));
const expandedMore = new Set<string>();

interface View {
  el: HTMLElement;
  xterm: Terminal;
  fit: FitAddon;
  exited: boolean;
}
const views = new Map<string, View>();

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const treeEl = $("#tree");
const termsEl = $("#terminals");
const emptyEl = $("#empty");

// ---------- terminals ----------

function ensureView(id: string): View {
  let view = views.get(id);
  if (view) return view;
  const el = document.createElement("div");
  el.className = "term";
  termsEl.appendChild(el);
  const xterm = new Terminal({
    fontFamily: state?.config.fontFamily,
    fontSize: state?.config.fontSize,
    macOptionIsMeta: true,
    scrollback: 10_000,
    allowProposedApi: true,
    theme: { background: "#1e1e1e" },
  });
  const fit = new FitAddon();
  xterm.loadAddon(fit);
  xterm.open(el);

  // pi understands modifyOtherKeys sequences; xterm.js sends plain CR for these.
  xterm.attachCustomKeyEventHandler((e) => {
    if (e.type === "keydown" && e.key === "Enter" && (e.shiftKey || e.altKey) && !e.metaKey && !e.ctrlKey) {
      const mod = 1 + (e.shiftKey ? 1 : 0) + (e.altKey ? 2 : 0);
      api.write(id, `\x1b[27;${mod};13~`);
      e.preventDefault();
      return false;
    }
    return true;
  });

  const v: View = { el, xterm, fit, exited: false };
  xterm.onData((data) => {
    if (v.exited) {
      if (data === "\r") {
        v.exited = false;
        xterm.reset();
        api.restart(id);
      }
      return;
    }
    api.write(id, data);
  });
  xterm.onResize(({ cols, rows }) => api.resize(id, cols, rows));
  views.set(id, v);
  return v;
}

function fitActive(): void {
  const v = activeTerm ? views.get(activeTerm) : undefined;
  if (!v) return;
  try {
    v.fit.fit();
    api.resize(activeTerm!, v.xterm.cols, v.xterm.rows);
  } catch {
    // not laid out yet
  }
}

function activate(id: string | null): void {
  activeTerm = id;
  if (id) ensureView(id); // create before toggling, so a brand-new view becomes visible
  for (const [vid, v] of views) v.el.classList.toggle("visible", vid === id);
  emptyEl.classList.toggle("hidden", id !== null);
  if (id) {
    const v = ensureView(id);
    requestAnimationFrame(() => {
      fitActive();
      v.xterm.focus();
    });
    const t = termFor(id);
    if (t) selectedFolder = t.cwd;
  }
  renderTree();
}

function dropClosedViews(): void {
  const live = new Set(state?.terms.map((t) => t.id));
  for (const [id, v] of views) {
    if (live.has(id)) continue;
    v.xterm.dispose();
    v.el.remove();
    views.delete(id);
    if (activeTerm === id) activeTerm = null;
  }
  if (!activeTerm && state?.terms.length) activate(state.terms[state.terms.length - 1].id);
  else if (!activeTerm) activate(null);
}

api.onData((id: string, data: string) => ensureView(id).xterm.write(data));
api.onExit((id: string) => {
  const v = ensureView(id);
  v.exited = true;
  v.xterm.write("\r\n\x1b[2m[Session ended — press Enter to reopen]\x1b[0m\r\n");
});

new ResizeObserver(() => fitActive()).observe(termsEl);

// ---------- sessions ----------

const termFor = (id: string) => state?.terms.find((t) => t.id === id);
const termForSession = (s: SessionSummary): TermState | undefined =>
  state?.terms.find((t) => t.sessionFile === s.file || `term:${t.id}` === s.file);

async function openSession(s: SessionSummary): Promise<void> {
  const running = termForSession(s);
  if (running) return activate(running.id);
  activate((await api.openSession(s.file, s.cwd)) as string);
}

async function newSession(cwd: string, askName = true): Promise<void> {
  let name: string | undefined;
  if (askName) {
    const answer = await promptText("Name for the new session (optional)", "");
    if (answer === null) return;
    name = answer;
  }
  activate((await api.newSession(cwd, name)) as string);
}

async function newProject(): Promise<void> {
  let error = "";
  for (;;) {
    const name = await promptText("New project name", "", error);
    if (name === null) return;
    try {
      activate((await api.newProject(name)) as string);
      return;
    } catch (e) {
      error = String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
    }
  }
}

async function newSessionInSubfolder(projectPath: string): Promise<void> {
  const folder = (await api.pickSubfolder(projectPath)) as string | null;
  if (folder) await newSession(folder);
}

async function sessionMenu(s: SessionSummary): Promise<void> {
  const running = termForSession(s);
  const label = displayName(s);
  const choice = await api.contextMenu([
    { id: "open", label: running ? "Show" : "Open" },
    { id: "rename", label: "Rename…" },
    { id: "copy-id", label: "Copy Session ID" },
    { id: "reveal", label: "Reveal Session File in Finder", enabled: !s.file.startsWith("term:") },
    { id: "-", label: "" },
    { id: "stop", label: "Stop Session", enabled: !!running },
    { id: "trash", label: "Move to Trash…", enabled: !running && !s.file.startsWith("term:") },
  ]);
  if (choice === "open") await openSession(s);
  else if (choice === "rename") {
    const name = await promptText("Rename session", s.name ?? "");
    if (name?.trim()) await api.renameSession(s.file, name);
  } else if (choice === "copy-id") await navigator.clipboard.writeText(s.id);
  else if (choice === "reveal") api.reveal(s.file);
  else if (choice === "stop" && running) await api.closeTerm(running.id);
  else if (choice === "trash") await api.trashSession(s.file, label);
}

async function folderMenu(path: string, isProject: boolean): Promise<void> {
  const choice = await api.contextMenu([
    { id: "new", label: "New Session" },
    { id: "new-named", label: "New Named Session…" },
    ...(isProject ? [{ id: "sub", label: "New Session in Subfolder…" }] : []),
    { id: "-", label: "" },
    { id: "reveal", label: "Reveal in Finder" },
  ]);
  if (choice === "new") await newSession(path, false);
  else if (choice === "new-named") await newSession(path, true);
  else if (choice === "sub") await newSessionInSubfolder(path);
  else if (choice === "reveal") api.reveal(path);
}

// ---------- sidebar rendering ----------

function el(tag: string, cls: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function sessionRow(s: SessionSummary): HTMLElement {
  const t = termForSession(s);
  const row = el("div", `row session${t && t.id === activeTerm ? " active" : ""}`);
  const status = el("span", `status${t ? (t.busy ? " busy" : t.alive ? " alive" : " exited") : ""}`);
  const label = displayName({ ...s, name: t?.name ?? s.name });
  row.append(status, el("span", "label", label), el("span", "meta", formatWhen(s.mtime)), el("span", "id", s.id.slice(0, 8)));
  row.title = [label, `ID: ${s.id}`, `Folder: ${s.cwd}`, s.file.startsWith("term:") ? "Not saved yet" : `File: ${s.file}`].join("\n");
  row.onclick = () => openSession(s);
  row.oncontextmenu = (e) => {
    e.preventDefault();
    sessionMenu(s);
  };
  return row;
}

function sessionList(key: string, sessions: SessionSummary[]): HTMLElement[] {
  const showAll = expandedMore.has(key);
  const shown = showAll ? sessions : sessions.slice(0, SESSIONS_SHOWN);
  const rows = shown.map(sessionRow);
  if (sessions.length > SESSIONS_SHOWN) {
    const more = el("div", "row more", showAll ? "Show less" : `Show ${sessions.length - SESSIONS_SHOWN} more…`);
    more.onclick = () => {
      showAll ? expandedMore.delete(key) : expandedMore.add(key);
      renderTree();
    };
    rows.push(more);
  }
  return rows;
}

function folderNode(cls: string, name: string, path: string, sessions: SessionSummary[], subs: Subproject[], isProject: boolean): HTMLElement {
  const node = el("div", `${cls}${collapsed.has(path) ? " collapsed" : ""}${sessions.length + subs.length === 0 ? " empty" : ""}`);
  const row = el("div", "row");
  const hasChildren = sessions.length + subs.length > 0;
  const add = el("button", "add", "＋");
  add.title = "New session (⌘N)";
  add.onclick = (e) => {
    e.stopPropagation();
    newSession(path);
  };
  row.append(el("span", "twisty", hasChildren ? (collapsed.has(path) ? "▸" : "▾") : ""), el("span", "label", name), add);
  row.title = path;
  row.onclick = () => {
    selectedFolder = path;
    if (!hasChildren) return;
    collapsed.has(path) ? collapsed.delete(path) : collapsed.add(path);
    localStorage.setItem("collapsed", JSON.stringify([...collapsed]));
    renderTree();
  };
  row.oncontextmenu = (e) => {
    e.preventDefault();
    folderMenu(path, isProject);
  };
  const children = el("div", "children");
  children.append(...sessionList(path, sessions));
  for (const sub of subs) children.append(folderNode("subproject", sub.name, sub.path, sub.sessions, [], false));
  node.append(row, children);
  return node;
}

function renderTree(): void {
  if (!state) return;
  const scroll = treeEl.scrollTop;
  treeEl.replaceChildren(
    ...state.tree.projects.map((p: Project) => folderNode("project", p.name, p.path, p.sessions, p.subprojects, true)),
  );
  if (state.tree.other.length) {
    treeEl.append(el("div", "section-title", "Other"), ...sessionList("__other", state.tree.other));
  }
  if (state.tree.projects.length === 0) {
    treeEl.append(el("div", "section-title", `No projects in ${state.config.projectsRoot}`));
  }
  treeEl.scrollTop = scroll;
}

function applyState(next: AppState): void {
  const fontChanged = state && (state.config.fontFamily !== next.config.fontFamily || state.config.fontSize !== next.config.fontSize);
  state = next;
  if (fontChanged) {
    for (const v of views.values()) {
      v.xterm.options.fontFamily = next.config.fontFamily;
      v.xterm.options.fontSize = next.config.fontSize;
    }
    fitActive();
  }
  dropClosedViews();
  renderTree();
}

// ---------- prompt dialog ----------

const dialog = $("#prompt") as HTMLDialogElement;
const promptInput = $("#prompt-input") as HTMLInputElement;

function promptText(label: string, initial: string, error = ""): Promise<string | null> {
  $("#prompt-label").textContent = label;
  $("#prompt-error").textContent = error;
  promptInput.value = initial;
  dialog.returnValue = "";
  dialog.showModal();
  promptInput.select();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok" ? promptInput.value : null), { once: true });
  });
}
promptInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    dialog.close("ok");
  }
});

// ---------- commands & wiring ----------

function currentFolder(): string | null {
  const t = activeTerm ? termFor(activeTerm) : undefined;
  return t?.cwd ?? selectedFolder;
}

api.onCommand(async (name: string, arg: unknown) => {
  if (dialog.open) return;
  if (name === "newSession") {
    const folder = currentFolder();
    if (folder) await newSession(folder);
    else await newProject();
  } else if (name === "newProject") await newProject();
  else if (name === "closeSession" && activeTerm) await api.closeTerm(activeTerm);
  else if (name === "jump") {
    const t = state?.terms[arg as number];
    if (t) activate(t.id);
  }
});

$("#btn-new-project").onclick = () => newProject();
$("#btn-settings").onclick = () => api.openSettings();

// Drag to resize the sidebar.
const resizer = $("#resizer");
resizer.addEventListener("mousedown", (e) => {
  e.preventDefault();
  const move = (ev: MouseEvent) => {
    const w = Math.min(600, Math.max(180, ev.clientX));
    document.documentElement.style.setProperty("--sidebar-width", `${w}px`);
    localStorage.setItem("sidebarWidth", String(w));
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    fitActive();
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
});
const savedWidth = localStorage.getItem("sidebarWidth");
if (savedWidth) document.documentElement.style.setProperty("--sidebar-width", `${savedWidth}px`);

api.onState((s: AppState) => applyState(s));
api.getState().then((s: AppState) => applyState(s));
