# pi-desk

A desktop sidebar for [pi](https://github.com/earendil-works/pi). Your project folders and their pi sessions are listed on the left; click one and the real pi TUI opens on the right. Sessions you switch away from keep running in the background.

- **Projects:** every folder directly inside your projects root (default `~/Claude/Projects`).
- **Sub-projects:** subfolders that have pi sessions, nested under their project (`my-app-staging`, `a/b`).
- **Sessions:** newest first, labeled with their `/name`, or their first message if unnamed. The session ID is shown in small text and the tooltip.
- **Other:** sessions started outside the projects root.
- **Status:** ● running in the background · spinner = agent working · ○ pi exited (press Enter in the terminal to reopen).

## Requirements

- macOS (Windows/Linux are untested)
- Node.js 22+ and npm
- pi installed and working in your terminal (`pi --version`)

## Install

```sh
git clone https://github.com/grantvoss-teleport/pi-desk && cd pi-desk
npm install
npm run package
```

Drag `release/mac-arm64/pi-desk.app` to `/Applications`. It isn't code-signed, so the first time, right-click it → **Open** → **Open**.

For development: `npm run dev`.

## Use

| Action | How |
|---|---|
| Open a session | Click it |
| New session in a project | Hover the project → **＋**, or **⌘N** for the current project |
| New session in a subfolder | Right-click the project → **New Session in Subfolder…** |
| New project | **＋** in the sidebar header, or **⌘⇧N**: creates the folder with a starter `AGENTS.md` |
| Rename / trash / reveal a session | Right-click it |
| Switch between running sessions | **⌘1** … **⌘9** |
| Stop the current session | **⌘W** (asks first if the agent is working) |
| Settings | **⌘,** or the ⚙ button |

`/new`, `/resume`, `/fork`, and `/name` inside pi are reflected in the sidebar.

## Optional: pi-config

[pi-config](https://github.com/grantvoss-teleport/pi-config) (a fork of [bjmd/pi-config](https://github.com/bjmd/pi-config)) is a pi package that works well with pi-desk. It isn't required: it loads into every pi, so it shows up in pi-desk's terminal like any other pi output.

- **guardrails:** approval prompts for shell commands and edits (with a diff), with allow rules saved per project or globally.
- **memory:** facts pi remembers across sessions, as markdown files in `~/.pi/agent/memory/`.
- **session-search:** full-text search over past sessions (`session_search`, `/search-sessions`).
- **notify:** a macOS notification when pi finishes or needs your input.

```sh
gh repo clone grantvoss-teleport/pi-config && pi install ./pi-config
```

In pi-desk:

- Notifications fire even when pi-desk is in front. Set `PI_NOTIFY=0` to turn them off.
- `ctrl+shift+e` (toggle accept-edits) reaches pi as `ctrl+e`. Use `/guardrails edits auto` and `/guardrails edits ask` instead.

## Settings

`~/.config/pi-desk/config.json` is created on first launch and reloaded when it changes:

```json
{
  "projectsRoot": "~/Claude/Projects",
  "sessionsDir": "~/.pi/agent/sessions",
  "piPath": "pi",
  "fontFamily": "Menlo, Monaco, 'SF Mono', monospace",
  "fontSize": 13
}
```

`sessionsDir` defaults to `PI_CODING_AGENT_SESSION_DIR` if that's set. `piPath` is looked up on your login shell's `PATH`.

## How it works

- **Environment:** apps opened from the Dock don't get your shell's `PATH` or variables. At startup pi-desk runs your login shell once without a terminal (`$SHELL -l -i -c 'env -0'`) and launches every pi with that environment. Shell startup scripts can check `PI_DESK_RESOLVING_ENV=1` to skip slow or interactive work.
- **Terminals:** each session is a real pi process in a pseudo-terminal ([node-pty](https://github.com/microsoft/node-pty)) rendered with [xterm.js](https://xtermjs.org). Shift+Enter and Option+Enter are translated to the key sequences pi expects.
- **Bridge extension:** pi-desk starts pi with `-e resources/pi-desk-bridge.ts`. That extension reports the current session, its name, and busy state over a Unix socket, and lets pi-desk rename a running session. It does nothing outside pi-desk.
- **Session files:** pi-desk reads pi's JSONL session files for names and first messages. Renaming a session that isn't running appends a `session_info` entry, the same thing `/name` does.

## Develop

```sh
npm test          # unit tests (Vitest)
npm run typecheck
npm run dev       # build and launch
```

See [AGENTS.md](AGENTS.md) for the code layout.

## License

MIT
