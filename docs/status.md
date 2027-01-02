# Implementation status

What runs today, how it is checked and what is still missing. Per-area detail (what is built, *Not yet* items and
where the code lives) is in each RFC's *Implementation* section ([index](rfcs/README.md)); the plan is in
[roadmap.md](roadmap.md).

Updated: 2 January 2027

## How it is checked

Before each commit: `npm run build` (TypeScript and the Vite build), `npm run lint` (oxlint) and `npm test`:
`tests/unit.test.cjs` (marks parser, secret filters, history store), `tests/git.unit.test.cjs` (git and code hosts), `tests/split.unit.test.cjs` (split layouts), `tests/command-notices.unit.test.cjs` (notices for finished commands), `tests/phone-notices.unit.test.cjs` (notices on the phone), `tests/agent-control.unit.test.cjs` (agents from another device), `tests/worktrees.unit.test.cjs` (copies of a repository), `tests/terminal-tools.unit.test.cjs` (the rules behind the terminal's tools), `tests/updates.unit.test.cjs` (updates against a fake updater), `tests/deb-update.unit.test.cjs` (the .deb update), `tests/legacy.unit.test.cjs` (settings, folders, keys and keychain entries from before the rename to Eloterm), `tests/cli.unit.test.cjs` (the command line's escapes, arguments and token), `tests/extensions.unit.test.cjs` (VS Code extensions and a real extension host), `tests/ai.unit.test.cjs` (AI providers against local fakes, approval
rules, agent loop, context, skills), `tests/service.unit.test.cjs` (the Eloterm server: sign-in, devices, encrypted sync
between devices), `tests/remote.test.cjs` (live sessions through the relay with a real host), `tests/agents.test.cjs` (Eloterm's MCP server
with a real MCP client), `tests/host.test.cjs` (real Bash sessions on a pseudo-terminal in the Eloterm host), `tests/cli.test.cjs` (the command line on a pseudo-terminal) and
`tests/remote-shell.test.cjs` (shell integration over ssh), `tests/zsh.test.cjs` and `tests/fish.test.cjs` (real Zsh and Fish; skipped where they are not installed), and `tests/layout.test.cjs` (the real window: narrow widths hide rather than overlap; split panes tile the tab and resize), `tests/command-notices.test.cjs` (a notice from the real window, and its click), `tests/worktrees.test.cjs` (agents in their own copies) and `tests/terminal-tools.test.cjs` (palette, output actions, files, images, ports, guard, runbooks, recordings), all drawn off screen on Linux. The smoke check (`npm run smoke`) opens the real Electron window and saves a
screenshot. `npm run test:e2e` (`tests/web.e2e.cjs`, not in `npm test`) runs two real desktop apps and a real browser
through an Eloterm server: passkey and code sign-in, sharing, approval and typing from the web client, pairing a new browser by QR code, notices on it, and answering an agent from it. All passed on 25
December 2026. See [development/guide.md](development/guide.md#4-checks).

## Built and tested

| Area | State | RFC |
| --- | --- | --- |
| Real terminal: node-pty shells in the Eloterm host, xterm.js in the window, sessions that survive closing the window | Built; host tests and smoke check pass | [0002](rfcs/0002-architecture-and-technology.md) |
| Workspace: tabs and split panes with their own shells (Split & Move, up to eight per tab, resizable), the menu in the rail, the terminal's right-click menu with copy and paste through the system clipboard, private tabs, processes panel from `/proc`, status bar, find, shortcuts, menus, renaming and moving tabs, profiles and SSH hosts, saved layout, saved workspaces that sync | Built; checked in the real window | [0003](rfcs/0003-terminal-workspace.md) |
| Notices for finished commands: a system notification when a long command ends out of sight, a click opens its terminal | Built; rules tested, and the real window on a private D-Bus | [0003](rfcs/0003-terminal-workspace.md) |
| On the phone: a notice when a long command ends or an agent needs the person while they are away, and agents followed, answered and stopped from the web client | Built; in real Chrome through Google's push service at phone size; not tried on a real phone | [0009](rfcs/0009-sync-and-sessions-across-devices.md), [0008](rfcs/0008-ai-assistant-agents-and-mcp.md) |
| Several agents at once, each in its own copy of the repository (a git worktree), their changes compared, brought over or deleted | Built | [0008](rfcs/0008-ai-assistant-agents-and-mcp.md) |
| Command palette, files in output opened in the editor, pictures in output shown in the window (both also from SSH terminals), ports of the terminals' programs, images, typing in all panes, the production guard | Built; each used in the real window (`tests/terminal-tools.test.cjs`); not tried on macOS or Windows | [0003](rfcs/0003-terminal-workspace.md) |
| Shell integration in SSH terminals: marks, history, output actions, notices and runbooks on a server, asked for each one, nothing installed there | Built; real Bash, Zsh and Fish, the real window and one real server | [0006](rfcs/0006-command-history.md) |
| Output actions: jump between commands, copy an output, fold a long one | Built; checked in the real window | [0006](rfcs/0006-command-history.md) |
| Runbooks: saved commands with blanks, run step by step, stopped at a failure, synced | Built; checked in the real window and between two simulated devices | [0014](rfcs/0014-runbooks.md) |
| Session recordings: record a terminal, play it back by command, export with secrets masked | Built; checked in the real window and with a real host | [0015](rfcs/0015-session-recordings.md) |
| Web pages over a pane: address bar, links, ports, find, errors, `eloterm browse`, private pages, links from the keyboard, reader view | Built; checked in the real window (`tests/browser.test.cjs`); not tried on macOS or Windows | [0016](rfcs/0016-web-pages.md) |
| Themes (follow the system, dark, light), full themes (Phosphor, Amber CRT, Neon Grid, Paper), the screensaver (digital rain, starfield, clock), the opt-in themed prompt (bash, zsh, fish), terminal colour schemes and fonts, narrow layouts | Built; narrow layouts checked by `tests/layout.test.cjs` in the real window; full theme colours and contrast by `tests/themes.unit.test.cjs`; each theme, each screensaver and the held-back wake key checked with `npm run smoke` on 27 December 2026 | [0004](rfcs/0004-design-themes-and-layout.md) |
| Command history: Bash, Zsh and Fish shell integration with consent, import from the shell, a retention limit, recording, search, delete, clear, marks, secret masking, private tabs | Built; host tests pass (Zsh 5.9 from an unpacked package) | [0006](rfcs/0006-command-history.md) |
| Updates from GitHub Releases with electron-updater: asked once, Help → Check for Updates, **Download** before anything is fetched, restart to update (AppImage, macOS, Windows), download, checksum and install through apt for the .deb, a notice when the background process is older | Built; tested with a fake updater and `tests/deb-update.unit.test.cjs`; the real 0.1.5 .deb downloaded and matched its digest on 27 December 2026; the password-and-apt step not yet run from an installed build | [0002](rfcs/0002-architecture-and-technology.md) |
| Keychain, secret filters, Privacy page, no statistics collected | Built | [0010](rfcs/0010-security-and-privacy.md) |
| AI: Anthropic, OpenAI-compatible, Ollama and Gemini providers; a running Ollama found and offered on first use; assistant panel (ask, command from words, fix, explain, next-command chips, preview before sending); commit messages; agents in their own tab with approval modes and a log; MCP client; Eloterm as an MCP server for outside agents; skills; saved conversations; a model per task; agents in a bubblewrap sandbox; past agents with replay; Eloterm AI through the account | Built; tested against fake providers and a real local model (Ollama, qwen3.5) | [0008](rfcs/0008-ai-assistant-agents-and-mcp.md) |
| Eloterm service: account service with GitHub, Google, Microsoft, GitLab, Apple, company (OpenID Connect) and passkey sign-in (browser with PKCE, the eloterm:// link or loopback, or device code), linked providers, signed-in devices, sign-out, account deletion | Built; tested with the development sign-in, local fakes of GitHub, an OpenID Connect provider and Apple, a software authenticator, and the passkey page in Chromium | [0005](rfcs/0005-accounts-and-sign-in.md) |
| Sync, end-to-end encrypted (settings, history, AI conversations, skills; recovery key, pairing codes); live sessions through the relay with approval and pinned keys; pairing a phone with a QR code; web client with a phone layout; other machines opened as tabs in the desktop app; settings merged field by field | Built; tested between simulated devices, with a real host, in a real browser window (also at phone size), and in the real desktop window opening a second machine | [0009](rfcs/0009-sync-and-sessions-across-devices.md) |
| VS Code extensions from Open VSX or a .vsix file: compatibility shown before install, colour themes for the terminal and the window, terminal profiles, shortcuts, the extension host with the terminal part of the `vscode` API, tools and MCP servers for the assistant, synced list | Built; `tests/extensions.unit.test.cjs` runs a real extension host; searching, downloading and converting the real Dracula theme from open-vsx.org checked on 26 December 2026 | [0011](rfcs/0011-vs-code-extensions.md) |
| Eloterm for VS Code: history from VS Code's terminal into the desktop app's history database (asked once, secrets masked), Search history, sync of history (end-to-end encrypted), `@eloterm` in chat with VS Code's models or the person's Eloterm AI, the history and skills tools, MCP servers without secrets, Eloterm in the Accounts menu with VS Code's GitHub or Microsoft account or a code, attaching to sessions of this computer and the person's other machines | Built; `tests/vscode.unit.test.cjs` runs it against a stand-in for VS Code's API, a real Eloterm server and fake GitHub, Microsoft and Ollama servers; `tests/vscode.e2e.cjs` runs it in a real VS Code 1.144.1 (a real terminal's command recorded, the tools called by VS Code's AI) | [0012](rfcs/0012-eloterm-for-vs-code.md) |
| Command line: `eloterm share`, `attach`, `ls`, `new`, `login`, `logout`, `devices`, `approve`, `deny`, `revoke`, `pair`, `status`, `host stop` from the app's own program, with no display; SSH-style escapes; approval in text; the text QR code; the token in the host's memory where there is no keychain | Built; `tests/cli.test.cjs` runs it on a pseudo-terminal against a real host and server | [0013](rfcs/0013-command-line.md) |
| Version control: status bar, Changes panel, diffs, visible git actions, merge conflict help; GitHub and GitLab pull requests and checks with device sign-in | Built; local git tested on real repositories, code hosts against a local fake | [0007](rfcs/0007-version-control.md) |

## Not yet tested

- The packaged build on a machine other than the development one (the Linux AppImage and deb are built; the unpacked
  package runs here).
- The 0.1.0 Linux packages only run where glibc is 2.42 or newer (Ubuntu 26.04): elsewhere the window opens with no
  shell. Fixed in 0.1.1 (26 December 2026), whose native modules need glibc 2.34 ([RFC 0002](rfcs/0002-architecture-and-technology.md)).
- Installed builds 0.1.0 and 0.1.1 record no history: bash cannot read the shell-integration script inside the app's
  archive ("Not a directory" when a terminal opens). Fixed in 0.1.2 (26 December 2026) ([RFC 0006](rfcs/0006-command-history.md)).
- Installed builds up to 0.1.2 have no command line: `eloterm login` only starts the window (Chromium's start-up messages,
  then nothing). The command line ships from 0.1.3 (26 December 2026) ([RFC 0013](rfcs/0013-command-line.md)).
- `eloterm --version`, `--help` and `-h` in 0.1.3 open the window instead of answering; fixed in 0.1.4
  (27 December 2026) ([RFC 0013](rfcs/0013-command-line.md)).
- Full themes and the screensaver ship from 0.1.5 (27 December 2026) ([RFC 0004](rfcs/0004-design-themes-and-layout.md)).
- Downloading and installing an update from the window ships from 0.1.6 (27 December 2026); copies up to 0.1.5 are updated
  by hand once ([RFC 0002](rfcs/0002-architecture-and-technology.md)).
- The themed prompt and `https://terminal.nkuvu.com` as the default service ship from 0.1.7 (27 December 2026)
  ([RFC 0004](rfcs/0004-design-themes-and-layout.md), [RFC 0005](rfcs/0005-accounts-and-sign-in.md)).
- `https://terminal.nkuvu.com/` shows a landing page that is a small terminal: install, features, themes and screensavers;
  the web client stays at `/web/` (27 December 2026) ([RFC 0009](rfcs/0009-sync-and-sessions-across-devices.md)).
- The app icon at every size on Linux (GNOME showed a generic icon before) ships from 0.1.8 (27 December 2026) ([RFC 0002](rfcs/0002-architecture-and-technology.md)).
- Development builds sign in through the loopback address even with the installed app on the same computer; ships from
  0.1.9 (27 December 2026) ([RFC 0005](rfcs/0005-accounts-and-sign-in.md)).
- The active tab marked as in VS Code (an accent line on top, joined to the terminal) ships from 0.1.10 (31 December 2026)
  ([RFC 0004](rfcs/0004-design-themes-and-layout.md)).
- After the background process restarts, each pane gets a new shell in the same split and folder, and "Another device is
  typing" shows only when another device has control; ships from 0.1.11 (31 December 2026)
  ([RFC 0003](rfcs/0003-terminal-workspace.md)).
- Command marks follow the right edge of their pane, scroll away with their lines and sit on their own command; ships from
  0.1.12 (31 December 2026) ([RFC 0006](rfcs/0006-command-history.md)).
- Notifications when a long command ends out of sight ship from 0.1.13 (2 January 2027)
  ([RFC 0003](rfcs/0003-terminal-workspace.md)).
- The ten improvements of [roadmap item 8](roadmap.md), notices on the phone and agents answered from another device ship
  from 0.1.14 (2 January 2027).
- Pictures in output shown in the window ship from 0.1.15 (2 January 2027).
- Files and pictures from SSH terminals ship from 0.1.16 (2 January 2027).
- Shell integration in SSH terminals and web pages over a pane ship from 0.1.17 (2 January 2027).
- Links from the keyboard and the reader view for web pages ship from 0.1.18 (2 January 2027).
- A real update from one published release to the next: 0.1.0 was published on 26 December 2026 (unsigned), so the
  first update can be tried with 0.1.1. macOS updates also need the app signed.
- The macOS and Windows builds: written and unit-tested on Linux, not yet built or run on those systems.
- GitHub and GitLab for real: Eloterm has no registered OAuth app yet.
- Anthropic, OpenAI and Gemini with real keys (no keys on the development machine; tested against local fakes of their
  APIs). MCP servers over HTTP.
- Sign-in through a real GitHub, Google, Microsoft or GitLab: no Eloterm OAuth apps are registered yet.
- The Eloterm server in production; a test server runs at `https://terminal.nkuvu.com` behind HTTPS with passkey sign-in
  ([running it](operations/server.md)). The end-to-end test ran against it with the real app and a headless Chrome (a
  virtual passkey authenticator): passkey and code sign-in, sharing, approval and typing from the web all passed on 25
  December 2026. Not yet tried: two real devices with a real passkey; the web client on a real phone (checked at phone
  size in Chromium only).

## Gaps

- An outside security review of sync encryption and the relay before the service opens (RFC 0010).
- Eloterm for VS Code (RFC 0012): published on Open VSX (0.1.0, 26 December 2026), not yet on the Visual Studio
  Marketplace (waits for the owner's publisher account; the `.vsix` installs by hand); sign-in with VS Code's
  GitHub and Microsoft accounts tested against fakes only. Extensions: Open VSX signatures are not checked yet, only the published SHA-256 (RFC 0011).
- The command line without the desktop app (a Node.js package) and on Windows (RFC 0013).
