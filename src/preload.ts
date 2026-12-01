import { contextBridge, ipcRenderer } from "electron";

type Listener = (...args: any[]) => void;
const on = (channel: string, fn: Listener) => {
  const wrapped = (_e: unknown, ...args: unknown[]) => fn(...args);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
};

/** The only surface the renderer can use (typed there via `PiDeskApi`). */
const api = {
  getState: () => ipcRenderer.invoke("state:get"),
  onState: (fn: Listener) => on("state", fn),
  onCommand: (fn: Listener) => on("cmd", fn),

  openSession: (file: string, cwd: string) => ipcRenderer.invoke("session:open", file, cwd),
  newSession: (cwd: string, name?: string) => ipcRenderer.invoke("session:new", cwd, name),
  renameSession: (file: string, name: string) => ipcRenderer.invoke("session:rename", file, name),
  trashSession: (file: string, label: string) => ipcRenderer.invoke("session:trash", file, label),

  newProject: (name: string) => ipcRenderer.invoke("project:new", name),
  pickSubfolder: (projectPath: string) => ipcRenderer.invoke("project:pickSubfolder", projectPath),

  write: (id: string, data: string) => ipcRenderer.send("term:write", id, data),
  resize: (id: string, cols: number, rows: number) => ipcRenderer.send("term:resize", id, cols, rows),
  restart: (id: string) => ipcRenderer.send("term:restart", id),
  closeTerm: (id: string) => ipcRenderer.invoke("term:close", id),
  onData: (fn: Listener) => on("term:data", fn),
  onExit: (fn: Listener) => on("term:exit", fn),

  contextMenu: (items: { id: string; label: string; enabled?: boolean }[]) => ipcRenderer.invoke("menu:context", items),
  reveal: (path: string) => ipcRenderer.send("shell:reveal", path),
  openSettings: () => ipcRenderer.send("settings:open"),
};

contextBridge.exposeInMainWorld("piDesk", api);
export type PiDeskApi = typeof api;
