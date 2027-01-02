# Eloterm

Eloterm is a redesigned desktop terminal emulator for Linux, with builds for macOS and Windows: one dense workspace with tabs, split panes and a
panel showing what runs in the session. It is built with React, Vite, Electron, node-pty and xterm.js. Real shells run
in a background process, the Eloterm host, so sessions survive closing the window. It is AI-first (assistant, agents,
MCP, skills, with your own key or a local model) and, with an optional account on the Eloterm service, syncs end-to-end
encrypted and lets you open your running terminals from another device or a browser. Scope and phases:
[RFC 0001](docs/rfcs/0001-product-vision-and-scope.md).

## Install

Download Eloterm from the [releases page](https://github.com/agneliox/eloterm/releases/latest). On Debian and Ubuntu,
download the package, then install it (the first command only saves the file):

```bash
curl -LO https://github.com/agneliox/eloterm/releases/download/v0.1.17/eloterm-0.1.17-amd64.deb
```

```bash
sudo apt install ./eloterm-0.1.17-amd64.deb
```

Any Linux (AppImage), macOS (Apple silicon and Intel) and Windows, checking a download, and getting past the warnings
for unsigned builds: [docs/install.md](docs/install.md).

## Scope

| Area | Responsibilities | Code | RFC |
| --- | --- | --- | --- |
| Terminal workspace | Tabs, split panes, private tabs, processes panel, status bar, find, shortcuts, the right-click menu (copy, paste), notices for finished commands, command palette, files opened from output, ports, images, production guard, typing in all panes | `src/App.tsx`, `src/components/`, `electron/features/command-notices.cjs` | [0003](docs/rfcs/0003-terminal-workspace.md) |
| Design, themes and layout | Dark and light themes, colour names, narrow-window rules, accessibility | `src/App.css`, `src/index.css` | [0004](docs/rfcs/0004-design-themes-and-layout.md) |
| Desktop shell and host | Electron window, preload bridge, Eloterm host with node-pty sessions, packages for Linux, macOS and Windows, updates from GitHub Releases | `electron/` | [0002](docs/rfcs/0002-architecture-and-technology.md) |
| Accounts and sign-in | GitHub, Google, Microsoft, GitLab sign-in; optional; devices | `server/`, `electron/features/account.cjs`, `src/components/AccountPanel.tsx` | [0005](docs/rfcs/0005-accounts-and-sign-in.md) |
| Command history | Shell integration, record, search, rerun; secret filtering | `electron/shell-integration/`, `electron/lib/history.cjs` | [0006](docs/rfcs/0006-command-history.md) |
| Runbooks | Named lists of commands with blanks, run step by step | `electron/features/runbooks.cjs`, `src/components/RunbooksPanel.tsx` | [0014](docs/rfcs/0014-runbooks.md) |
| Session recordings | Record a terminal, play it back by command, export a masked copy | `electron/host/recorder.cjs`, `src/components/RecordingsDialog.tsx` | [0015](docs/rfcs/0015-session-recordings.md) |
| Web pages | A browser over a terminal pane, kept apart from the app | `electron/features/browser.cjs`, `src/components/BrowserPane.tsx` | [0016](docs/rfcs/0016-web-pages.md) |
| Version control | Git status and Changes panel; GitHub and GitLab pull requests | `electron/features/git.cjs`, `src/components/ChangesPanel.tsx` | [0007](docs/rfcs/0007-version-control.md) |
| AI | Providers and local models, assistant, agents, MCP client and server, skills | `electron/ai/`, `electron/features/ai.cjs`, `electron/mcp-server.cjs`, `src/components/AssistantPanel.tsx` | [0008](docs/rfcs/0008-ai-assistant-agents-and-mcp.md) |
| VS Code extensions | Themes, terminal and AI extensions from Open VSX, run in their own process | `electron/extensions/`, `src/components/ExtensionsPanel.tsx` | [0011](docs/rfcs/0011-vs-code-extensions.md) |
| Eloterm for VS Code | History, `@eloterm` in chat, sign-in and live sessions inside VS Code's terminal (an extension, on Open VSX) | `apps/vscode/` | [0012](docs/rfcs/0012-eloterm-for-vs-code.md) |
| Command line | `eloterm share`, `attach`, `ls`, `new`, `login`, `devices`, `pair`: the host's sessions in any terminal | `cli/` | [0013](docs/rfcs/0013-command-line.md) |
| Eloterm service | End-to-end encrypted sync, live sessions through the relay, web client, notices on the phone, agents answered from it | `server/`, `electron/features/sync.cjs`, `electron/host/remote.cjs`, `src/web/` | [0009](docs/rfcs/0009-sync-and-sessions-across-devices.md) |
| Security and privacy | Keychain, secret filters, data leaving the device, AI permissions | `electron/lib/keychain.cjs`, `electron/lib/secrets.cjs` | [0010](docs/rfcs/0010-security-and-privacy.md) |

## Architecture

```text
Electron main ── window (React + xterm.js, sandboxed, preload bridge only)
     │ Unix socket
Eloterm host ── node-pty ──► your shell (bash, zsh, fish), one per pane
     ├─ history database (SQLite)
     └─ (optional) WebSocket ──► Eloterm server: accounts, encrypted sync store, relay ◄── web client, other devices
```

- React 19 and TypeScript, built by Vite; icons from `lucide-react`; xterm.js draws the terminal.
- The Eloterm host keeps sessions running when the window closes.
- The Eloterm server (`npm run server`) is one Node.js process with SQLite; it never sees synced data or session traffic
  in plain text ([running it](docs/operations/server.md), [self-hosting](docs/operations/self-hosting.md)).
- Details: [RFC 0002](docs/rfcs/0002-architecture-and-technology.md).

## Rules that never bend

- The window keeps `contextIsolation: true` and `nodeIntegration: false`; the page reaches the system only through the
  preload bridge.
- Narrow windows hide secondary information; they never cover the terminal.
- The local terminal never needs an account; secrets stay in the system keychain; nothing leaves the device unless the
  person turns it on; AI runs nothing without approval by default ([RFC 0010](docs/rfcs/0010-security-and-privacy.md)).

## Repository layout

```text
src/                   # React interface: App.tsx (workspace), components/, App.css (themes, layout), types.ts
public/                # favicon and static files
electron/main.cjs      # Electron main process; electron/features/ adds git, AI, account and sync
electron/preload.cjs   # preload bridge exposed to the page
electron/mcp-server.cjs # Eloterm as an MCP server for outside agents (stdio)
electron/host/         # Eloterm host: sessions on pseudo-terminals
electron/extensions/   # VS Code extensions: Open VSX, packages, themes, the extension host and its vscode API
electron/ai/           # AI providers, prompts, agent approval rules, agents, MCP client, skills
electron/lib/          # history, settings, keychain, secret filters, shell-integration marks
electron/shell-integration/  # Bash, Zsh and Fish scripts loaded into each shell
cli/                   # the eloterm command line: sessions, sharing and approval in any terminal
apps/vscode/           # Eloterm for VS Code: the extension, bundled from the app's shared code (npm run vscode:build)
server/                # Eloterm server: account service, sync store, relay, serves the web client and the landing page (site/)
web.html, src/web/     # web client for opening your terminals from a browser
build/                 # app icon for the packages (icon.svg, rendered to icon.png)
tests/                 # unit tests, host and live-session tests (real Bash), service tests, end-to-end (npm run test:e2e)
deploy/server/          # the Eloterm server in a container (Dockerfile, Compose file)
.github/workflows/     # release: a v* tag builds every system's packages into a draft release
docs/                  # RFCs, status, roadmap, guides (see docs/README.md)
CLAUDE.md              # working rules for Claude and developers
```

## Current status (2 January 2027)

RFCs 0001 to 0016 are built and tested (of 0016, web pages in a pane, the first part): the real terminal, workspace, themes, command history, version control, AI,
accounts, end-to-end encrypted sync and live sessions with a web client, VS Code extensions inside Eloterm, the Eloterm
extension for VS Code (on Open VSX; the Visual Studio Marketplace is next), the `eloterm` command line, runbooks and
session recordings. Details: [`docs/status.md`](docs/status.md); next:
[`docs/roadmap.md`](docs/roadmap.md).

## Development

```bash
npm install
```

```bash
npm run electron:dev
```

Checks, tests and a walkthrough: [development guide](docs/development/guide.md).

## Documentation

Start at [`docs/README.md`](docs/README.md).

## Licence

MIT; see [LICENSE](LICENSE). Eloterm for VS Code (`apps/vscode/`) has the same licence.
