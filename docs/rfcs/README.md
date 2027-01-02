# Eloterm RFC index

Each RFC records one module or one cross-cutting area: what it is for, the specification, what is built and where
the code lives, the decisions taken (with dates) and the questions still open. The RFC is the source of truth for its
area; when code and RFC disagree, ask which one is right and fix the other in the same change.

Status words: **Accepted** (agreed; the implementation follows it) · **Proposed** (on the table, not agreed or not
built) · **Future** (waits for something outside our control).

## Foundations

| RFC | Title | Status |
| --- | --- | --- |
| [0001](0001-product-vision-and-scope.md) | Product Vision and Scope | Accepted; phases 1 to 4 built 25 Dec 2026 |
| [0002](0002-architecture-and-technology.md) | Architecture and Technology | Accepted; real terminal built 25 Dec 2026 (node-pty, xterm.js, Eloterm host); Linux packages built, macOS and Windows builds written |
| [0004](0004-design-themes-and-layout.md) | Design, Themes and Layout | Accepted; built 24 Dec 2026; system theme 25 Dec 2026; full themes and screensaver 27 Dec 2026 |
| [0010](0010-security-and-privacy.md) | Security and Privacy (secrets, data leaving the device, AI permissions) | Accepted; built 25 Dec 2026 (keychain, secret filters, AI safeguards, encrypted sync and sessions); outside review pending |

## Modules

| RFC | Module | Needs | Status |
| --- | --- | --- | --- |
| [0003](0003-terminal-workspace.md) | Terminal Workspace (tabs, panes, process panel, status bar, shortcuts) | RFC 0002 | Accepted; built with real shells 25 Dec 2026 (saved workspaces too); notices for finished commands, command palette, ports, images and production guard 2 Jan 2027 |
| [0006](0006-command-history.md) | Command History | RFC 0002, 0010 | Accepted; built 25 Dec 2026 (Bash, Zsh and Fish); jump, copy and fold output 2 Jan 2027 |
| [0007](0007-version-control.md) | Version Control (git, GitHub and GitLab) | RFC 0002 | Accepted; built 25 Dec 2026 (code hosts tested against a fake API) |
| [0008](0008-ai-assistant-agents-and-mcp.md) | AI Assistant, Agents and MCP (providers, models, agents, MCP, skills) | RFC 0002, 0010; 0005 for hosted AI | Accepted; built 25 Dec 2026; agents from another device 2 Jan 2027 |
| [0011](0011-vs-code-extensions.md) | VS Code Extensions (terminal-relevant part of the API, from Open VSX) | RFC 0002, 0010 | Accepted; built 26 Dec 2026 (themes, terminal and AI extensions from Open VSX; signatures not checked yet) |
| [0013](0013-command-line.md) | Eloterm Command Line (`eloterm share`, `attach`, `ls`, `login`, approval in text: Eloterm's sessions in any terminal) | RFC 0002, 0005, 0006, 0009, 0010 | Accepted; built 26 Dec 2026 (Linux and macOS, with the desktop app) |
| [0014](0014-runbooks.md) | Runbooks (named lists of commands, run step by step) | RFC 0003, 0006, 0009, 0010 | Accepted; built 2 Jan 2027 |
| [0015](0015-session-recordings.md) | Session Recordings (record, play back by command, masked export) | RFC 0002, 0006, 0010 | Accepted; built 2 Jan 2027 |
| [0016](0016-web-pages.md) | Web Pages in a Terminal Pane (a browser over the terminal, drawn by Electron's Chromium) | RFC 0002, 0003, 0010, 0013 | Accepted; built 2 Jan 2027: pages, find, `eloterm browse`, keyboard links and the reader view; downloads, bookmarks and pages through SSH next |

## Eloterm service

| RFC | Module | Needs | Status |
| --- | --- | --- | --- |
| [0005](0005-accounts-and-sign-in.md) | Accounts and Sign-in (GitHub, Google, Microsoft, GitLab, Apple, company OpenID Connect, passkeys) | RFC 0010 | Accepted; built 25 Dec 2026 (no real provider tried yet) |
| [0009](0009-sync-and-sessions-across-devices.md) | Sync and Sessions Across Devices | RFC 0005, 0006, 0010 | Accepted; built 25 Dec 2026; notices on the phone 2 Jan 2027 |
| [0012](0012-eloterm-for-vs-code.md) | Eloterm for VS Code (history, AI, sign-in, sync and live sessions in VS Code's terminal) | RFC 0005, 0006, 0008, 0009 | Accepted; built 26 Dec 2026 (history, sync, `@eloterm`, sign-in with VS Code's accounts, live sessions; checked in VS Code 1.144; on Open VSX, not yet on the Visual Studio Marketplace) |

## Open questions across RFCs

| Topic | Where |
| --- | --- |
| Business model: what is free and what is paid | [0001](0001-product-vision-and-scope.md), [0009](0009-sync-and-sessions-across-devices.md) |
| Teams: shared settings and admin controls | [0005](0005-accounts-and-sign-in.md) |
| Outside security review before the service opens | [0010](0010-security-and-privacy.md) |
| Hosted AI; default provider; sandboxing agents | [0008](0008-ai-assistant-agents-and-mcp.md), [0010](0010-security-and-privacy.md) |
| VS Code extensions: webviews | [0011](0011-vs-code-extensions.md) |
| Cloud workspaces, or only the person's own machine as host | [0009](0009-sync-and-sessions-across-devices.md) |

## Writing an RFC

- **New module or new cross-cutting rule** → a new RFC with the next free number (`NNNN-short-title.md`), added to
  this index. A change inside an existing area → edit that RFC; never start a second RFC for the same area.
- Header: `Status`, `Module` (and `Needs` when it has prerequisites), `Updated` (date of the last real change).
- Sections, in this order, leaving out the ones that are empty: **1. Summary** (two or three sentences) ·
  **2. Specification** (what it does and the rules it must keep) · **3. Implementation** (what is built, with dates;
  *Not yet* items; *Where the code lives*) · **4. Decisions** (table *Decision | Detail*, each with its date;
  *Proposed* rows separately) · **5. Open questions**.
- Write for someone who did not hear the conversation: plain language, the real names of buttons and screens, dates as
  day month year.
