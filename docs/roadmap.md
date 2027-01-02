# Roadmap

Each phase ships complete pieces. Struck-through items are built; the rest is open. What runs today:
[status.md](status.md). Phases are defined in [RFC 0001](rfcs/0001-product-vision-and-scope.md).

1. **Visual prototype (built 24 December 2026)**: ~~workspace with tabs, split pane, command line with mock commands,
   process panel, status bar ([RFC 0003](rfcs/0003-terminal-workspace.md))~~ built; ~~dark and light themes,
   narrow-window layouts ([RFC 0004](rfcs/0004-design-themes-and-layout.md))~~ built; ~~Electron shell with context
   isolation ([RFC 0002](rfcs/0002-architecture-and-technology.md))~~ built; ~~launch the Electron window on Linux and
   record the result~~ done 25 December 2026 (smoke check); ~~remove the starter files nothing uses~~ done 25 December
   2026; still to do: settle the product name.
2. **Real terminal (built 25 December 2026, [RFC 0002](rfcs/0002-architecture-and-technology.md))**: ~~choose the
   pseudo-terminal library (node-pty) and the renderer (xterm.js); a narrow preload bridge; one real shell per pane;
   the process panel and status bar from the real session; sessions that survive closing the window~~ built.
3. **Daily use ([RFC 0003](rfcs/0003-terminal-workspace.md))**: ~~keyboard shortcuts; find; saved and restored sessions;
   native OS menus; following the system theme; full themes and a screensaver (27 December 2026); security basics: keychain and secret filters
   ([RFC 0010](rfcs/0010-security-and-privacy.md)); profiles and SSH hosts in the tab model; moving tabs~~ built 25 December
   2026.
   - **Command history** ([RFC 0006](rfcs/0006-command-history.md)): ~~shell integration, local database, search,
     private tabs, Fish, importing shell history~~ built 25 December 2026; ~~shell
     integration in SSH terminals~~ built 2 January 2027.
   - **Git** ([RFC 0007](rfcs/0007-version-control.md)): ~~branch and changes in the status bar, the Changes panel;
     GitHub and GitLab pull requests and checks; merge conflict help~~ built 25 December 2026; an Eloterm OAuth app on
     both.
4. **AI-first** ([RFC 0008](rfcs/0008-ai-assistant-agents-and-mcp.md)): ~~provider layer with your own key and local
   models; command from words, explain, fix a failure; agents with approval modes; MCP client; skills; MCP server for
   outside agents; a model per task; agents in a sandbox; past agents; Eloterm AI~~ built 25 December 2026; Eloterm AI
   prices.
   - **VS Code extensions** ([RFC 0011](rfcs/0011-vs-code-extensions.md)): ~~colour themes, then the extension host for
     terminal and AI extensions, from Open VSX~~ built 26 December 2026; checking Open VSX signatures, link providers,
     icon themes.
   - **Eloterm for VS Code** ([RFC 0012](rfcs/0012-eloterm-for-vs-code.md)): ~~history, sync and `@eloterm` in VS Code's
     terminal, sign-in with VS Code's accounts and attaching to live sessions~~ built 26 December 2026; ~~publishing on
     Open VSX~~ published 26 December 2026; publishing on the Visual Studio Marketplace.
   - **Eloterm command line** ([RFC 0013](rfcs/0013-command-line.md)): ~~`eloterm share`, `attach`, `ls` and `login` in
     any terminal, approval in text, with the desktop app~~ built 26 December 2026; then a Node.js package for servers
     and Windows.
5. **Eloterm service**: ~~account service and sign-in with GitHub, Google and Microsoft
   ([RFC 0005](rfcs/0005-accounts-and-sign-in.md)), then Apple, company sign-in, passkeys and the `eloterm://` link; end-to-end encrypted sync ([RFC 0009](rfcs/0009-sync-and-sessions-across-devices.md)
   part A); live sessions through the Eloterm host and relay, and a web client (RFC 0009 part B); settings merged field by
   field, a phone layout for the web client, opening other machines from the desktop app, a
   [self-hosting guide](operations/self-hosting.md)~~ built 25 December 2026; ~~Eloterm AI through the server
   ([RFC 0008](rfcs/0008-ai-assistant-agents-and-mcp.md))~~ built 25 December 2026; registered Eloterm OAuth apps and a production
   server ([running it](operations/server.md)).
6. **Quality**: ~~automated checks for narrow layouts~~ built 25 December 2026; ~~an end-to-end test of sign-in and
   the relay with the real app and a real browser~~ built 25 December 2026; automated tests for other interactions; a
   packaged Linux release (~~AppImage and deb builds~~ built 25 December 2026; ~~updates from GitHub Releases~~ and ~~the release workflow~~ built 26 December 2026; ~~the first release, 0.1.0~~ published 26 December 2026; signing the macOS and Windows builds is next); ~~macOS and
   Windows builds from the same code~~ built 25 December 2026, to be tried on those systems; an outside security
   review before the service opens to the public.
7. **Start something, walk away (chosen 2 January 2027)**: ~~a notification on the computer when a long command ends
   ([RFC 0003](rfcs/0003-terminal-workspace.md))~~ built 2 January 2027; ~~the same on a phone, sent by the computer itself and readable only by that phone
   ([RFC 0009](rfcs/0009-sync-and-sessions-across-devices.md)); following and answering agents from the web client
   ([RFC 0008](rfcs/0008-ai-assistant-agents-and-mcp.md))~~ built 2 January 2027; trying both on a real Android phone and
   a real iPhone.
8. **Ten improvements (chosen 2 January 2027)**: the next release comes after all ten. Each gets its rules in the RFC
   named before or with its code.
   1. ~~A git worktree per agent, so several work on one repository at once and their changes can be compared
      ([RFC 0008](rfcs/0008-ai-assistant-agents-and-mcp.md))~~ built 2 January 2027.
   2. ~~Runbooks: commands from history saved as a named, synced list with blanks to fill in, run step by step and stopped
      at the first failure ([RFC 0014](rfcs/0014-runbooks.md))~~ built 2 January 2027.
   3. ~~A command palette for actions, tabs, workspaces, SSH hosts and past commands
      ([RFC 0003](rfcs/0003-terminal-workspace.md))~~ built 2 January 2027.
   4. ~~Output actions: jump between commands, copy one command's output, fold long output
      ([RFC 0006](rfcs/0006-command-history.md))~~ built 2 January 2027.
   5. ~~File paths in output that open the editor at the line (RFC 0003)~~ built 2 January 2027.
   6. ~~Ports: which tab listens on which port, with open and stop (RFC 0003)~~ built 2 January 2027, in the Processes
      panel.
   7. ~~Images in the terminal (RFC 0003)~~ built 2 January 2027.
   8. ~~Session replay: record, move through it by command, export with secrets masked
      ([RFC 0015](rfcs/0015-session-recordings.md))~~ built 2 January 2027.
   9. ~~A production guard: marked hosts get a red frame and ask before destructive commands (RFC 0003,
      [RFC 0010](rfcs/0010-security-and-privacy.md))~~ built 2 January 2027.
   10. ~~Typing in several panes at once (RFC 0003)~~ built 2 January 2027.

   All ten ship in 0.1.14 (2 January 2027). Next: trying them on macOS and Windows.
9. **Files where they are**: ~~pictures in output shown in the window; files and pictures in SSH terminals
   ([RFC 0003](rfcs/0003-terminal-workspace.md))~~ built 2 January 2027; the same in the web client.
10. **A browser in the terminal (chosen 2 January 2027, [RFC 0016](rfcs/0016-web-pages.md))**:
    1. ~~Pages over a pane: address bar, links, ports, find, errors, `eloterm browse`~~ built 2 January 2027.
    2. ~~Following links from the keyboard, and a reader view~~ built 2 January 2027.
    3. Downloads that ask first, bookmarks and visited pages.
    4. Pages of a server through an SSH terminal's connection.
