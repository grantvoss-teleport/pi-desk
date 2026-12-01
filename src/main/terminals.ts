import { EventEmitter } from "node:events";
import { accessSync, constants, existsSync, rmSync, statSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as pty from "node-pty";
import { piArgs, resolveExecutable } from "../lib/shell";
import { shellEnv } from "./shellEnv";

const isExecutable = (p: string) => {
  try {
    accessSync(p, constants.X_OK);
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/** What the renderer needs to know about a running pi terminal. */
export interface TermState {
  id: string;
  cwd: string;
  sessionFile?: string;
  sessionId?: string;
  name?: string;
  busy: boolean;
  alive: boolean;
}

interface Term extends TermState {
  pty?: pty.IPty;
  socket?: Socket;
  cols: number;
  rows: number;
}

/**
 * Owns the pi processes (one per terminal) and the Unix socket that the
 * pi-desk bridge extension reports to.
 *
 * Events: "data" (id, data), "exit" (id), "change" ().
 */
export class TerminalManager extends EventEmitter {
  private terms = new Map<string, Term>();
  private server: Server;
  readonly socketPath = join(tmpdir(), `pi-desk-${process.pid}.sock`);
  private nextId = 1;

  constructor(private opts: { piPath: () => string; extensionPath: string }) {
    super();
    if (existsSync(this.socketPath)) rmSync(this.socketPath);
    this.server = createServer((socket) => this.onBridge(socket));
    this.server.listen(this.socketPath);
  }

  list(): TermState[] {
    return [...this.terms.values()].map(({ id, cwd, sessionFile, sessionId, name, busy, alive }) => ({ id, cwd, sessionFile, sessionId, name, busy, alive }));
  }

  get(id: string): TermState | undefined {
    return this.list().find((t) => t.id === id);
  }

  findBySessionFile(file: string): TermState | undefined {
    return this.list().find((t) => t.sessionFile === file);
  }

  /** Open an existing session, or start a new one in `cwd`. Returns the terminal id. */
  open(opts: { cwd: string; sessionFile?: string; name?: string }): string {
    if (opts.sessionFile) {
      const existing = this.findBySessionFile(opts.sessionFile);
      if (existing) {
        if (!existing.alive) this.restart(existing.id);
        return existing.id;
      }
    }
    const id = `t${this.nextId++}`;
    const term: Term = { id, cwd: opts.cwd, sessionFile: opts.sessionFile, name: opts.name?.trim() || undefined, busy: false, alive: false, cols: 100, rows: 30 };
    this.terms.set(id, term);
    this.spawn(term, opts.name);
    return id;
  }

  /** Relaunch pi in a terminal whose process exited, reopening its session if known. */
  restart(id: string): void {
    const term = this.terms.get(id);
    if (term && !term.alive) this.spawn(term);
  }

  write(id: string, data: string): void {
    const term = this.terms.get(id);
    if (term?.alive) term.pty?.write(data);
  }

  resize(id: string, cols: number, rows: number): void {
    const term = this.terms.get(id);
    if (!term || cols < 2 || rows < 2) return;
    term.cols = cols;
    term.rows = rows;
    if (term.alive) term.pty?.resize(cols, rows);
  }

  /** Rename the session running in a terminal via the bridge. Returns false if the bridge isn't connected. */
  rename(id: string, name: string): boolean {
    const socket = this.terms.get(id)?.socket;
    if (!socket || socket.destroyed) return false;
    socket.write(`${JSON.stringify({ type: "rename", name })}\n`);
    return true;
  }

  /** Stop pi and forget the terminal. */
  close(id: string): void {
    const term = this.terms.get(id);
    if (!term) return;
    this.terms.delete(id);
    term.socket?.destroy();
    if (term.alive) term.pty?.kill("SIGHUP");
    this.emit("change");
  }

  closeAll(): void {
    for (const id of [...this.terms.keys()]) this.close(id);
    this.server.close();
    if (existsSync(this.socketPath)) rmSync(this.socketPath);
  }

  private async spawn(term: Term, name?: string): Promise<void> {
    // Mark alive immediately so a double click doesn't spawn twice while the env resolves.
    term.alive = true;
    term.busy = false;
    const shell = await shellEnv();
    if (!this.terms.has(term.id)) return; // closed while waiting

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(shell)) if (!k.startsWith("ELECTRON_")) env[k] = v;
    Object.assign(env, { TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "pi-desk", PI_DESK_SOCKET: this.socketPath, PI_DESK_TERM: term.id });

    const piPath = this.opts.piPath();
    const file = resolveExecutable(piPath, env.PATH, isExecutable);
    if (!file) {
      term.alive = false;
      this.emit("data", term.id, `\x1b[31mCouldn't find "${piPath}" on your login shell's PATH.\x1b[0m\r\nSet "piPath" in ~/.config/pi-desk/config.json.\r\n`);
      this.emit("exit", term.id);
      this.emit("change");
      return;
    }
    const cwd = existsSync(term.cwd) ? term.cwd : env.HOME || "/";
    // pi writes the session file lazily; an unsaved session restarts as a new one with the same name.
    const saved = term.sessionFile && existsSync(term.sessionFile) ? term.sessionFile : undefined;
    const args = piArgs({ extension: this.opts.extensionPath, sessionFile: saved, name: name ?? term.name });

    const p = pty.spawn(file, args, { name: "xterm-256color", cols: term.cols, rows: term.rows, cwd, env });
    term.pty = p;
    p.onData((data) => this.emit("data", term.id, data));
    p.onExit(() => {
      if (term.pty !== p) return;
      term.alive = false;
      term.busy = false;
      this.emit("exit", term.id);
      this.emit("change");
    });
    this.emit("change");
  }

  private onBridge(socket: Socket): void {
    let buffer = "";
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        try {
          this.onBridgeMessage(socket, JSON.parse(line));
        } catch {
          // ignore malformed input
        }
      }
    });
  }

  // biome-ignore lint: loose JSON
  private onBridgeMessage(socket: Socket, msg: any): void {
    const term = typeof msg?.term === "string" ? this.terms.get(msg.term) : undefined;
    if (!term) return;
    if (msg.type === "session") {
      term.socket = socket;
      term.sessionFile = msg.file ?? undefined;
      term.sessionId = msg.id ?? undefined;
      term.name = msg.name ?? undefined;
      if (typeof msg.cwd === "string" && msg.cwd) term.cwd = msg.cwd;
    } else if (msg.type === "busy") {
      term.busy = !!msg.busy;
    } else if (msg.type === "name") {
      term.name = msg.name ?? undefined;
    } else {
      return;
    }
    this.emit("change");
  }
}
