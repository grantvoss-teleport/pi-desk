import { existsSync, mkdirSync, realpathSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type MenuItemConstructorOptions } from "electron";
import { DEFAULT_CONFIG, resolveConfig, type Config } from "../lib/config";
import { sessionInfoLine } from "../lib/sessionFile";
import { buildTree, type SessionSummary, type Tree } from "../lib/tree";
import { listProjectDirs, SessionIndex } from "./sessionIndex";
import { shellEnv } from "./shellEnv";
import { TerminalManager, type TermState } from "./terminals";

const CONFIG_PATH = join(homedir(), ".config", "pi-desk", "config.json");

let config: Config = resolveConfig(undefined, homedir(), process.env);
let index = new SessionIndex(config.sessionsDir);
let win: BrowserWindow | null = null;
let terms: TerminalManager;
let watchers: FSWatcher[] = [];
let watchedKey = "";
let quitting = false;

export interface AppState {
  tree: Tree;
  terms: TermState[];
  config: Config;
}

// ---------- config ----------

async function loadConfig(): Promise<void> {
  if (!existsSync(CONFIG_PATH)) {
    mkdirSync(dirname(CONFIG_PATH), { recursive: true });
    writeFileSync(CONFIG_PATH, `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
  } catch {
    raw = undefined; // invalid JSON: fall back to defaults rather than failing
  }
  const next = resolveConfig(raw, homedir(), process.env);
  // pi records real paths, so compare against the real projects root.
  try {
    next.projectsRoot = realpathSync(next.projectsRoot);
  } catch {
    // root doesn't exist yet
  }
  if (next.sessionsDir !== config.sessionsDir) index = new SessionIndex(next.sessionsDir);
  config = next;
  rewatch();
}

// ---------- state ----------

async function buildState(): Promise<AppState> {
  const [sessions, projectDirs] = await Promise.all([index.scan(), listProjectDirs(config.projectsRoot)]);
  const running = terms.list();
  const byFile = new Map(sessions.map((s) => [s.file, s]));

  // Running sessions override names, and unsaved new sessions get a placeholder row.
  for (const t of running) {
    const known = t.sessionFile ? byFile.get(t.sessionFile) : undefined;
    if (known) {
      if (t.name) known.name = t.name;
      continue;
    }
    const placeholder: SessionSummary = {
      id: t.sessionId ?? t.id,
      file: t.sessionFile ?? `term:${t.id}`,
      cwd: t.cwd,
      createdAt: new Date().toISOString(),
      mtime: Date.now(),
      name: t.name,
    };
    sessions.push(placeholder);
  }
  return { tree: buildTree({ root: config.projectsRoot, projectDirs, sessions }), terms: running, config };
}

let pushTimer: NodeJS.Timeout | undefined;
function pushState(delay = 150): void {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send("state", await buildState());
  }, delay);
}

function rewatch(): void {
  const key = `${config.sessionsDir}|${config.projectsRoot}`;
  if (key === watchedKey) return;
  watchedKey = key;
  for (const w of watchers) w.close();
  watchers = [];
  const tryWatch = (path: string, recursive: boolean, onChange = () => pushState(300)) => {
    try {
      watchers.push(watch(path, { recursive }, onChange));
    } catch {
      // folder missing; the periodic refresh still picks things up
    }
  };
  tryWatch(config.sessionsDir, true);
  tryWatch(config.projectsRoot, false);
  // Watch the folder, not the file: editors often save by replacing the file.
  tryWatch(dirname(CONFIG_PATH), false, () => loadConfig().then(() => pushState()));
}

// ---------- helpers ----------

const isInside = (child: string, parent: string) => {
  const rel = relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith(sep);
};

async function confirm(message: string, detail: string, ok: string): Promise<boolean> {
  const opts = { type: "warning" as const, message, detail, buttons: [ok, "Cancel"], defaultId: 1, cancelId: 1 };
  const { response } = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
  return response === 0;
}

async function confirmStopBusy(list: TermState[], action: string): Promise<boolean> {
  const busy = list.filter((t) => t.busy);
  if (busy.length === 0) return true;
  const names = busy.map((t) => `• ${t.name ?? t.sessionId ?? t.id}`).join("\n");
  return confirm(`${busy.length === 1 ? "An agent is" : `${busy.length} agents are`} still working`, `${action} will stop:\n${names}`, action);
}

function extensionPath(): string {
  return app.isPackaged ? join(process.resourcesPath, "pi-desk-bridge.ts") : join(app.getAppPath(), "resources", "pi-desk-bridge.ts");
}

const send = (channel: string, ...args: unknown[]) => win && !win.isDestroyed() && win.webContents.send(channel, ...args);

// ---------- IPC ----------

function registerIpc(): void {
  ipcMain.handle("state:get", () => buildState());

  ipcMain.handle("session:open", (_e, file: string, cwd: string) => terms.open({ sessionFile: file, cwd }));
  ipcMain.handle("session:new", (_e, cwd: string, name?: string) => terms.open({ cwd, name }));

  ipcMain.on("term:write", (_e, id: string, data: string) => terms.write(id, data));
  ipcMain.on("term:resize", (_e, id: string, cols: number, rows: number) => terms.resize(id, cols, rows));
  ipcMain.on("term:restart", (_e, id: string) => terms.restart(id));
  ipcMain.handle("term:close", async (_e, id: string) => {
    const t = terms.get(id);
    if (!t || !(await confirmStopBusy([t], "Stop Session"))) return false;
    terms.close(id);
    return true;
  });

  ipcMain.handle("session:rename", async (_e, file: string, name: string) => {
    name = name.trim();
    if (!name) return;
    const running = terms.list().find((t) => t.sessionFile === file || `term:${t.id}` === file);
    if (running?.alive) {
      if (!terms.rename(running.id, name)) await dialog.showMessageBox({ type: "error", message: "Couldn't rename", detail: "This session isn't connected to pi-desk. Use /name inside pi." });
      return;
    }
    if (file.startsWith("term:")) return;
    await appendFile(file, sessionInfoLine({ parentId: await index.lastEntryId(file), name }));
    pushState(0);
  });

  ipcMain.handle("session:trash", async (_e, file: string, label: string) => {
    if (terms.findBySessionFile(file)?.alive) return;
    if (!(await confirm("Move session to Trash?", `"${label}" will be moved to the Trash.`, "Move to Trash"))) return;
    await shell.trashItem(file);
    pushState(0);
  });

  ipcMain.handle("project:new", async (_e, rawName: string) => {
    const name = rawName.trim();
    if (!name || name.startsWith(".") || name.includes("/")) throw new Error("Project names can't be empty, start with '.', or contain '/'.");
    const dir = join(config.projectsRoot, name);
    if (existsSync(dir)) throw new Error(`"${name}" already exists.`);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "AGENTS.md"),
      `# ${name}\n\n## Project instructions\n\n<!-- Tell pi how to work here: goals, conventions, commands to run, things to avoid. -->\n`,
    );
    pushState(0);
    return terms.open({ cwd: dir });
  });

  ipcMain.handle("project:pickSubfolder", async (_e, projectPath: string) => {
    const opts = { title: "New session in subfolder", defaultPath: projectPath, properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[] };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const picked = res.filePaths[0];
    if (res.canceled || !picked) return null;
    if (!isInside(picked, projectPath)) {
      await dialog.showMessageBox({ type: "error", message: "Pick a folder inside the project", detail: projectPath });
      return null;
    }
    return picked;
  });

  ipcMain.handle("menu:context", (_e, items: { id: string; label: string; enabled?: boolean }[]) => {
    return new Promise<string | null>((resolve) => {
      let chosen: string | null = null;
      const menu = Menu.buildFromTemplate(
        items.map((it) => (it.id === "-" ? { type: "separator" as const } : { label: it.label, enabled: it.enabled !== false, click: () => (chosen = it.id) })),
      );
      menu.popup({ window: win ?? undefined, callback: () => setTimeout(() => resolve(chosen), 0) });
    });
  });

  ipcMain.on("shell:reveal", (_e, path: string) => shell.showItemInFolder(path));
  ipcMain.on("settings:open", () => shell.openPath(CONFIG_PATH));
}

// ---------- menu ----------

function buildMenu(): void {
  const cmd = (name: string, arg?: unknown) => () => send("cmd", name, arg);
  const jump: MenuItemConstructorOptions[] = Array.from({ length: 9 }, (_, i) => ({
    label: `Running Session ${i + 1}`,
    accelerator: `CmdOrCtrl+${i + 1}`,
    click: cmd("jump", i),
  }));
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: "about" },
        { type: "separator" },
        { label: "Open Settings…", accelerator: "CmdOrCtrl+,", click: () => shell.openPath(CONFIG_PATH) },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "File",
      submenu: [
        { label: "New Session", accelerator: "CmdOrCtrl+N", click: cmd("newSession") },
        { label: "New Project…", accelerator: "CmdOrCtrl+Shift+N", click: cmd("newProject") },
        { type: "separator" },
        { label: "Stop Session", accelerator: "CmdOrCtrl+W", click: cmd("closeSession") },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [{ label: "Refresh", accelerator: "CmdOrCtrl+R", click: () => pushState(0) }, { role: "toggleDevTools" }, { type: "separator" }, { role: "togglefullscreen" }],
    },
    { label: "Sessions", submenu: jump },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- lifecycle ----------

function createWindow(): void {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 700,
    minHeight: 400,
    title: "pi-desk",
    backgroundColor: "#1e1e1e",
    titleBarStyle: "hiddenInset",
    webPreferences: { preload: join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(join(__dirname, "index.html"));
  win.on("focus", () => pushState(0));
  win.on("close", async (e) => {
    if (quitting) return;
    e.preventDefault();
    if (await confirmStopBusy(terms.list(), "Quit")) {
      quitting = true;
      app.quit();
    }
  });
  win.on("closed", () => (win = null));
}

app.whenReady().then(async () => {
  void shellEnv(); // start resolving the login-shell environment early
  terms = new TerminalManager({ piPath: () => config.piPath, extensionPath: extensionPath() });
  terms.on("data", (id, data) => send("term:data", id, data));
  terms.on("exit", (id) => send("term:exit", id));
  terms.on("change", () => pushState());
  await loadConfig();
  registerIpc();
  buildMenu();
  createWindow();

  // Reload config when it changes, and refresh periodically as a safety net.
  setInterval(() => loadConfig().then(() => pushState()), 10_000);
});

app.on("before-quit", async (e) => {
  if (quitting) return;
  e.preventDefault();
  if (await confirmStopBusy(terms.list(), "Quit")) {
    quitting = true;
    app.quit();
  }
});

app.on("will-quit", () => terms?.closeAll());
app.on("window-all-closed", () => app.quit());
