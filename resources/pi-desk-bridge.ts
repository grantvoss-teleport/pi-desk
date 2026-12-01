/**
 * pi-desk bridge: a pi extension that pi-desk loads with `pi -e`.
 *
 * It reports the current session, its name, and whether the agent is working
 * to pi-desk over a Unix socket, and lets pi-desk rename the running session.
 * Without PI_DESK_SOCKET in the environment it does nothing, so it is harmless
 * if loaded outside pi-desk.
 *
 * Protocol: newline-delimited JSON.
 *   pi -> desk: { term, type: "session", file, id, name, cwd }
 *               { term, type: "busy", busy }
 *               { term, type: "name", name }
 *   desk -> pi: { type: "rename", name }
 */
import { connect, type Socket } from "node:net";

// Types are kept local so the file loads without resolving pi's package.
type Ctx = {
  sessionManager: {
    getSessionFile(): string | undefined;
    getSessionId(): string;
    getSessionName(): string | undefined;
    getCwd(): string;
  };
};
type PiApi = {
  on(event: string, handler: (event: any, ctx: Ctx) => unknown): void;
  setSessionName(name: string): void;
};

export default function piDeskBridge(pi: PiApi) {
  const socketPath = process.env.PI_DESK_SOCKET;
  const term = process.env.PI_DESK_TERM;
  if (!socketPath || !term) return;

  let socket: Socket | undefined;
  const send = (msg: Record<string, unknown>) => {
    if (socket && !socket.destroyed) socket.write(`${JSON.stringify({ term, ...msg })}\n`);
  };

  pi.on("session_start", async (_event, ctx) => {
    socket?.destroy();
    socket = connect(socketPath);
    socket.on("error", () => {}); // pi-desk went away; stay quiet inside the TUI
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        try {
          const msg = JSON.parse(line);
          // setSessionName fires session_info_changed, which reports the new name.
          if (msg?.type === "rename" && typeof msg.name === "string" && msg.name.trim()) pi.setSessionName(msg.name.trim());
        } catch {
          // ignore malformed input
        }
      }
    });
    const sm = ctx.sessionManager;
    send({ type: "session", file: sm.getSessionFile() ?? null, id: sm.getSessionId(), name: sm.getSessionName() ?? null, cwd: sm.getCwd() });
    send({ type: "busy", busy: false });
  });

  pi.on("session_info_changed", async (event) => {
    send({ type: "name", name: event?.name ?? null });
  });

  pi.on("agent_start", async () => send({ type: "busy", busy: true }));
  pi.on("agent_settled", async () => send({ type: "busy", busy: false }));

  pi.on("session_shutdown", async () => {
    send({ type: "busy", busy: false });
    socket?.end();
    socket = undefined;
  });
}
