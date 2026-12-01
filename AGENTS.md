# pi-desk

Electron app: a project/session sidebar next to the real pi TUI (node-pty + xterm.js). See README.md for features.

## Layout

- `src/lib/`: pure logic, no Electron or filesystem. Unit tested in `test/`.
  - `sessionFile.ts`: parse pi session JSONL; build `session_info` lines for renames.
  - `tree.ts`: group sessions into projects, sub-projects, and Other.
  - `display.ts`: session labels and dates.
  - `shell.ts`: login-shell env probe, PATH lookup, pi CLI args.
  - `config.ts`: defaults and validation for `~/.config/pi-desk/config.json`.
- `src/main/`: Electron main process.
  - `main.ts`: window, menu/shortcuts, IPC handlers, file watching, quit confirmation.
  - `terminals.ts`: pi processes (node-pty) and the Unix socket the bridge reports to.
  - `sessionIndex.ts`: scans the sessions dir, re-parsing only changed files.
  - `shellEnv.ts`: resolves the login-shell environment once.
- `src/preload.ts`: the IPC surface exposed to the renderer as `window.piDesk`.
- `src/renderer/`: sidebar + terminal views (plain DOM, no framework).
- `resources/pi-desk-bridge.ts`: pi extension loaded with `pi -e`. Runs inside pi, not Electron. Keep it dependency-free.

## Rules

- Put logic that can be tested without Electron in `src/lib/`, with tests.
- Never write to a session file that a running pi has open. Rename running sessions through the bridge.
- pi docs are the reference for session format and extension events: `docs/session-format.md` and `docs/extensions.md` in the pi package.

## Commands

- `npm test`, `npm run typecheck`: run both before committing.
- `npm run dev`: build and launch. Add `--remote-debugging-port=9333` after `electron .` to drive the UI over CDP.
- `npm run package`: unsigned `release/mac-arm64/pi-desk.app`.
