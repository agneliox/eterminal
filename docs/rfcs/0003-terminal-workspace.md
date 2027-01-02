# RFC 0003: Terminal Workspace

- **Status**: Accepted; built with real shells (25 December 2026)
- **Module**: Terminal workspace (tabs, panes, process panel, status bar, shortcuts)
- **Needs**: RFC 0002 (the Eloterm host and its pseudo-terminals)
- **Updated**: 2 January 2027 (web pages over a pane, RFC 0016; command palette, files opened from output, ports, images, production guard, typing in all panes, pictures shown in the window, files
  and pictures in SSH terminals)

## 1. Summary

The terminal workspace is the main window: tabs across the top, up to eight terminal panes per tab split in any
arrangement, a side panel on the right and a status bar at the bottom. Every pane is a real shell running in the Eloterm host, so tabs and their output
come back after the window closes and reopens.

## 2. Specification

**Window parts**, left to right and top to bottom:

| Part | What it does |
| --- | --- |
| Side rail | **Menu** (≡) at the top opens the window's menu (File, Edit, View, Terminal, Help), which has no menu bar of its own (RFC 0004); macOS shows the brand mark there and keeps its menu at the top of the screen. **Processes**, **Search history**, **Runbooks** (RFC 0014), **Changes**, **Assistant** switch the side panel or open a dialog; **Account and sync** and **Settings** at the bottom. |
| Tabs | One tab per terminal. **New terminal** (+) opens a shell in the focused pane's folder. A dot shows a running command; a lock marks a private tab; a robot marks a tab running an AI tool (RFC 0008). A server icon marks an SSH tab. Double-click the title (or File → **Rename Terminal…**) to rename it: Enter keeps the name, Esc cancels. Drag a tab, or press Ctrl+Shift+PageUp / PageDown, to move it. × closes the tab and ends its shells. The arrow next to + opens a **private terminal** or a **profile**, with **Manage profiles…**. |
| Top actions | **Split terminal** (splits right; right-click for Split & Move), **Toggle theme**, **Toggle side panel**. |
| Panes | Each pane is its own shell, with a title (the shell and, in a split, its folder), **Find** (Ctrl+Shift+F), **Split and move** and, when the tab has more than one pane, ×. Right-clicking the title opens Split & Move too. Drag the line between two panes to share the space differently, or focus it and use the arrow keys; double-click it to share evenly. |
| Side panel | **Processes** (below), **Runbooks** (RFC 0014), **Changes** (RFC 0007), **Assistant** (RFC 0008) or **Account and sync** (RFC 0005, RFC 0009). |
| Status bar | Branch and changes (RFC 0007), shell, encoding, "shell integration off" or "private" when they apply, the AI tool running, **Typing in N panes · stop** and **Recording · stop** (RFC 0015) while they are on, and the focused pane's folder. |

**Processes panel**: every process under the focused pane's shell (name, running or idle, CPU, memory, the foreground
process marked), the session's CPU, memory and up time, refreshed every 2 seconds, and **Recent commands** in that pane
with copy and put-on-the-line buttons. Between them, **Ports in all terminals** lists the TCP ports that programs in
Eloterm's terminals listen on, with the program and its tab: one button opens the port over the focused pane (RFC 0016), one
in the browser, and one stops the program after a confirmation. Programs started elsewhere are not listed.

**Keyboard shortcuts** (also in the menus):

| Keys | Action |
| --- | --- |
| Ctrl+Shift+K | Command palette |
| Ctrl+Shift+T / Ctrl+Shift+P | New terminal / new private terminal |
| Ctrl+Shift+D / Ctrl+Shift+E | Split right / split down |
| Ctrl+Shift+W | Close terminal |
| Ctrl+Shift+L | Open a web page over the pane (RFC 0016) |
| Ctrl+Shift+PageUp / Ctrl+Shift+PageDown | Move the tab left / right |
| Ctrl+Shift+O | Workspaces (save the open tabs, open a saved set) |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab |
| Ctrl+Shift+C / Ctrl+Shift+V | Copy / paste (also on the right-click menu) |
| Ctrl+Shift+F | Find in the pane |
| Ctrl+Shift+Up / Ctrl+Shift+Down | Previous / next command (RFC 0006) |
| Ctrl+Shift+Y | Type in all panes of the tab |
| Ctrl+R | Search history (can be given back to the shell, RFC 0006) |
| Ctrl+Shift+B / Ctrl+Shift+A / Ctrl+Shift+G | Side panel / assistant / changes |
| Ctrl+, | Settings |

All other keys go to the shell.

**Rules**

- At least one terminal is always open: closing the last one opens a new one.
- When a tab closes, the selection moves to its neighbour.
- Tabs, splits and the active tab are saved; reopening the window reattaches to the sessions still running in the host
  and replays their output. Sessions started outside the window (an agent, RFC 0008) get a tab of their own.
- **Saved workspaces** (File → **Workspaces…**): **Save open tabs** stores the tabs, how their panes are split and each pane's folder
  under a name (the same name replaces the earlier one). **Open** adds them next to the open tabs, each terminal started
  in its saved folder; a folder that no longer exists falls back to the home folder. Private tabs are never saved
  (RFC 0010). Saved workspaces sync to the person's other devices when sync is on (RFC 0009).
- **Profiles** (Settings → **Profiles**): a profile is a named way to start a terminal. A **shell** profile has a
  program and a start folder. An **SSH host** profile has a host (or an alias from `~/.ssh/config`), and optionally a
  user, a port and a key file. **Import SSH hosts** adds hosts from `~/.ssh/config` by alias, so ssh keeps applying
  every option there (jump hosts, keys). The tab takes the profile's name. A split opens the same profile again, and a
  saved workspace remembers it. SSH runs the person's own `ssh` in the tab: passwords and passphrases are typed there,
  and Eloterm keeps none (RFC 0010). The status bar shows `ssh <destination>`. Eloterm's shell integration is not
  installed on the remote machine; it can be turned on for a connection, in memory only (RFC 0006). Profiles sync with the settings
  (RFC 0009).
- **Split & Move** (Terminal menu, the pane's **Split and move** button, a right-click on its title): **Split Up**,
  **Split Down**, **Split Left**, **Split Right** open a new shell on that side of the focused pane, in its folder and
  with the tab's profile; the focused pane gives up half of its space. **Move Above**, **Move Below**, **Move Left**,
  **Move Right** move the focused pane to that edge of the tab, across its whole width or height. **Move into New
  Tab** gives it a tab of its own, its shell still running. **Close Pane** ends that shell; its neighbours take the
  space.
- A tab holds at most eight panes, and no split or drag makes a pane smaller than 160 × 96 pixels; a split with no
  room is refused with a note saying why. Closing the last pane of a tab closes the tab.
- **Right-click menu** on a terminal, as in VS Code's terminal: **Explain Selection** (the assistant explains the
  selected text, RFC 0008), **Ask the Assistant**, **Copy**, **Copy as HTML** (with colours, for documents and chat),
  **Paste**, **Select All**, **Find…**, **Search History…**, **Clear** (the screen and scrollback of this pane; the
  shell keeps its prompt), **Split Right**, **Split Down**, **Close Pane**. Copy needs a selection; Explain Selection
  also needs an AI provider. When a program reads the mouse (vim, htop, tmux), a right-click goes to the program;
  Shift+right-click still opens the menu. The Edit menu has the same copy, paste, select and clear commands.
- **Clipboard.** Copy and paste use the system clipboard. Pasted text goes through xterm.js, which brackets it when the
  shell asks, so a pasted line is put on the line and not run at once. On Linux, selecting text also copies it to the
  primary selection and a middle click pastes it, as in other Linux terminals.
- If the connection to the host drops, a banner says so and the window reconnects (restarting the host if needed). Panes
  whose sessions still run show them again. If the host was replaced (**Restart background process**, or a crash), its
  shells ended with it: each pane gets a new shell in its place, folder and profile, and a note says so.
- A pane says **Another device is typing · type to take control** only while another device has control of its session
  (RFC 0009); typing takes it back. When what was typed did not reach the shell, it says **Not connected** instead.
- **Notices for finished commands** (Settings → General → **Notifications**): when a command that ran for at least 30
  seconds ends and the person is not looking at its terminal (Eloterm is not the focused window, or another tab is
  open), a system notification says how it ended: *Finished: npm run build*, *Took 2 min 5 s in shell 1.*, or *Failed:
  npm test*, *Exit code 1 after 42 s in shell 1.* Clicking it brings Eloterm forward and opens that tab and pane.
  - On unless turned off; the time can be 10 or 30 seconds, or 1, 5 or 15 minutes. Both are kept on this device and do
    not sync.
  - Secrets in the command are masked (RFC 0010). A command kept out of history (typed with a leading space) is
    announced without its text.
  - Private tabs never notify. Neither do the built-in agent's own terminals, which ask for the person themselves (RFC 0008).
  - It needs shell integration (RFC 0006), and the window must be open or minimised: the notice comes from the app, not
    from the host.
- **Command palette** (Ctrl+Shift+K): one box that finds an action, an open tab, a profile or SSH host, a saved
  workspace, a runbook or a past command. Enter does it. A past command goes on the line and is not run.
- **Files in output.** Ctrl+click (Cmd on macOS) on a file name in the output opens it in the editor, at the line and
  column printed after it (`src/app.ts:12:5`, `src/app.ts(12,5)`, Python's `File "x.py", line 3`). Only files that
  exist become links; a relative name is looked up in the folder its command ran in. The editor is set under Settings →
  General: **Automatic** (the first one found), a named editor, or the terminal's own editor in a new tab. The setting
  stays on this device. Off in terminals of other machines opened through Eloterm (RFC 0009).
- **Pictures in output.** Ctrl+click on a picture's name (PNG, JPEG, GIF, WebP, AVIF, BMP, ICO, SVG) shows it in the
  window, made to fit, with its dimensions and file size. **Actual size** shows it pixel for pixel and scrolls; **Open in
  editor** does what Ctrl+click does for other files. Escape, the close button or a click outside closes it. Up to 64 MB.
  A name with a line number (`icon.svg:12`) goes to the editor. The window can read a file only when its name has one of
  these endings, and a script inside an SVG does not run.
- **Names with spaces** are found in quotes, as `ls` prints them, or alone on a line.
- **Files and pictures in an SSH terminal**, from a profile or an `ssh` typed by hand. Ctrl+click fetches the file over a
  second connection, made by the person's own `ssh` with the options of the one running in the terminal. A picture shows
  in the window. Any other file opens in the editor as a **read-only copy**, which is deleted when Eloterm quits; changes do
  not go back. Nothing is connected to before the click, so a name is a link when it looks like a file, and a click on one
  that is not there says so. Up to 64 MB. The second connection never asks for a password: it needs a key `ssh` can use
  without asking, or a shared connection set up in `~/.ssh/config`. A relative name is looked up in the folder shown by
  the prompt above it (`ada@web1:~/app$`), else the folder in the window title or reported by the remote shell (with
  shell integration, RFC 0006, the folder each command ran in comes first); when none
  says it, only full paths are links. The other machine needs a Unix shell. After a second `ssh` typed inside the first,
  files are looked for on the first machine.
- **Images.** Programs that print images with sixel or iTerm's protocol (`img2sixel`, `chafa`, `timg`, `imgcat`) show
  them in the terminal. A pane keeps up to 64 MB of them.
- **Typing in all panes** (Ctrl+Shift+Y): what is typed or pasted in one pane of the tab goes to every pane. Each pane
  and the status bar say so while it is on. It is not saved, so a reopened window starts with it off.
- **Production guard.** An SSH host is marked with Terminal → **Mark This Host as Production**, or under Settings →
  Profiles by name or pattern (`*.example.com`); a profile can be marked too. A terminal on such a host has a red frame
  and the word **Production**. Pressing Enter on a command that deletes, stops or overwrites something (`rm`,
  `systemctl stop`, `DROP TABLE`, `git push --force` and others) asks first, with **Cancel** chosen; after Cancel the
  line stays as it was.
  - It is a reminder, not a lock. Commands it does not know run, and so do commands inside scripts and keys typed into
    full-screen programs. When the check itself fails, it asks.
  - With typing in all panes on, each production pane asks for itself.
  - Marks sync with the settings (RFC 0009).
- Output is announced to screen readers by xterm.js's own accessibility layer.

## 3. Implementation

- *Built (24 December 2026):* the prototype with mocked responses.
- *Built (25 December 2026):* everything above with real shells: tabs and splits with their own sessions, private tabs,
  the processes panel from `/proc`, the status bar, find, shortcuts and menus, saved layout and reattach after the window
  closes, command marks (RFC 0006). Checked with `npm run test:host` and the smoke check (screenshots of the real
  window).
- *Built (25 December 2026):* saved workspaces: the Workspaces dialog, saving and opening, and sync (RFC 0009). Checked
  with `tests/unit.test.cjs`, `tests/service.unit.test.cjs` and in the real window (Ctrl+Shift+O, **Open** started each
  terminal in its saved folder).
- *Built (25 December 2026):* renaming a tab by double-clicking its title; the host session takes the name too, so it
  shows in history, on other devices and to outside agents. Checked in the real window.
- *Built (25 December 2026):* profiles and SSH hosts in the tab model, and moving tabs by dragging or from the keyboard.
  Checked with `tests/unit.test.cjs` (validation, the ssh command line, reading `~/.ssh/config`), `tests/host.test.cjs`
  (an SSH profile runs `ssh -p … -i … -- user@host` against a stand-in ssh; a host that looks like an option is
  refused; a shell profile runs its own program) and in the real window (import from `~/.ssh/config`, a shell profile,
  both opened from the menu, moved with Ctrl+Shift+PageUp and by dragging).

- *Built (25 December 2026):* Split & Move: a layout tree per tab (any arrangement of up to eight panes), the four
  splits and four moves, Move into New Tab, Close Pane, resizable dividers (mouse and keyboard), the room check, splits
  in saved workspaces, and the menu opened from the rail instead of a menu bar. Checked with
  `tests/split.unit.test.cjs` (splitting on each side, moving to an edge, closing, resizing, saving and restoring),
  `tests/unit.test.cjs` (the saved layout is checked before it is stored, as it can arrive through sync) and
  `tests/layout.test.cjs` (real Ctrl+Shift+D and Ctrl+Shift+E presses in the real window; the panes tile the tab
  without overlapping, each terminal fits its pane, a divider drags 120 px, a split with no room is refused, closing a
  pane gives its space back), plus smoke screenshots in both themes.

- *Built (26 December 2026):* the right-click menu and the clipboard. Before, copy and paste used the page's own
  clipboard API, which the locked-down window refuses, so neither worked; they now go through Electron's clipboard in
  the main process, reached by two calls in the preload bridge (`clipboard.readText`, `clipboard.write`), which every
  Copy button in the window uses too. Copy as HTML uses `@xterm/addon-serialize`. Checked with `tests/unit.test.cjs`
  (which items need a selection, which action each sends), in the real window (Select All, Copy, Clear and Paste put
  the copied text back on the line, unrun), and by right-clicking a selection in the real window and capturing the
  native menu.

- *Built (31 December 2026):* new shells for the panes of a replaced host (`restoreSessions` in `src/App.tsx`),
  re-attaching after a dropped connection, and the two pane notes (`src/components/TerminalPane.tsx`). Before, the panes
  kept sessions that no longer existed, and any failed typing, even a large paste that did arrive, was shown as another
  device typing. `tests/reconnect.test.cjs` replaces the host under the real window and types into the new shell;
  `tests/host.test.cjs` covers the large paste and the event sent when the device in control leaves.

- *Built (2 January 2027):* notices for finished commands on this computer. Checked with
  `tests/command-notices.unit.test.cjs` (which commands, the wording, masking, when the person is looking) and
  `tests/command-notices.test.cjs` (the real window on a private D-Bus with a stand-in notification service: a command
  failing in another tab is announced, a click opens its tab, a private session stays silent). *Not yet:* commands in
  tabs of other machines (RFC 0009); tried on macOS and Windows. Notices on a phone are in RFC 0009.

- *Built (2 January 2027):* files and pictures in SSH terminals. Checked with the same two test files as the next entry,
  against a stand-in `ssh` (odd names, a refused, silent or password-only machine, no connection before the click, the copy
  read-only and deleted), and by reading one picture from a real server with a key. *Not yet:* logins by password; sending
  changes back; `mosh`; tried on macOS and Windows.

- *Built (2 January 2027):* pictures shown in the window and names with spaces. Checked with the same two test files as
  the next entry (the picture, its fit in wide and narrow windows, actual size, the keyboard, a damaged file, a file that
  is not a picture or is too large). *Not yet:* pictures on other machines and in the web client; tried on macOS and
  Windows.

- *Built (2 January 2027):* the command palette, files opened from output, ports, images, typing in all panes and the
  production guard. Checked with `tests/terminal-tools.unit.test.cjs` (ranking, file names, editors, port tables,
  which commands ask, patterns) and `tests/terminal-tools.test.cjs` (each one used in the real window, with a stand-in
  editor and a stand-in ssh). *Not yet:* ports of containers, whose programs are not under Eloterm's terminals; images
  in the web client; the guard for what is typed from the web client; tried on macOS and Windows.

**Where the code lives**

- Window and workspace state (`src/App.tsx`): tabs, panes, side panel, shortcuts, saved layout.
- Split layout (`src/layout.ts`): the tree, splitting, moving, closing, resizing and measuring; Split & Move menus and the
  menu shown from the rail in `electron/main.cjs` (`splitItems`, `app:popup-menu`).
- Saved workspaces: store `electron/features/workspaces.cjs` (`workspaces.json` in the data folder), dialog
  `src/components/WorkspacesDialog.tsx`, opening in `src/App.tsx` (`openWorkspace`).
- Profiles: `electron/lib/profiles.cjs` (checks, the ssh command line, `~/.ssh/config`), started by
  `electron/host/session.cjs`; Settings → Profiles in `src/components/SettingsDialog.tsx`; the menu next to + in
  `src/App.tsx`.
- Terminal pane (`src/components/TerminalPane.tsx`): xterm.js, find, command marks, which keys go to the window, the
  right-click menu, copy and paste, Linux's primary selection.
- Right-click menu (`electron/lib/terminal-menu.cjs`), shown by `app:popup-menu` in `electron/main.cjs`; the clipboard
  calls `clipboard:read-text` and `clipboard:write` there; `copyText` in `src/bus.ts` for the window's Copy buttons.
- Notices for finished commands (`electron/features/command-notices.cjs`, wording in `electron/lib/command-notice.cjs`); the click reaches the window as the
  `show-session` event (`src/App.tsx`).
- Command palette: `src/components/CommandPalette.tsx`; its actions and ranking in `src/actions.ts`.
- Files in output: `src/filelinks.ts` (finding names), `src/filelinks-provider.ts` (links), `electron/features/files.cjs`
  and `electron/lib/editors.cjs` (which files exist, starting the editor without a shell,
  reading a picture); the picture itself in `src/components/PictureDialog.tsx`; SSH terminals in
  `electron/lib/remote-files.cjs`.
- Ports: `electron/lib/ports.cjs`, `electron/features/ports.cjs`, `src/components/PortsList.tsx`.
- Production guard: rules in `electron/lib/guard.cjs`, `electron/features/guard.cjs`; hosts in `src/production.ts`;
  question in `src/components/GuardDialog.tsx`. Typing in all panes: `src/typing.ts`.
- Images: `@xterm/addon-image`, loaded in `src/components/TerminalPane.tsx`.
- Processes panel (`src/components/ProcessPanel.tsx`), status bar (`src/components/StatusBar.tsx`).
- Session figures from `/proc`, from `ps` on macOS and PowerShell on Windows (`electron/lib/procstats.cjs`, RFC 0002); sessions and scrollback (`electron/host/`).
- Styles (`src/App.css`).

## 4. Decisions

| Decision | Detail |
|---|---|
| Mocked responses only (24 December 2026) | Until RFC 0002's backend existed, the command line answered four commands from a fixed list. Replaced on 25 December 2026. |
| The first tab cannot be closed (24 December 2026) | Kept at least one session open. Replaced on 25 December 2026 by "closing the last tab opens a new one". |
| Closing the last tab opens a new one (25 December 2026) | Any tab can be closed, including the first; one terminal is always open. |
| The split pane is a second shell (25 December 2026) | Answers the open question: the secondary pane is a real shell in the same folder, not a fixed view. |
| Session restoration through the host (25 December 2026) | Answers the open question: sessions keep running in the host (RFC 0002) and the layout is saved in settings, so reopening reattaches. |
| One side panel switched from the rail (25 December 2026) | Answers the open question: Processes, Changes, Assistant and Account share the right panel. |
| Saved workspaces are named layouts, kept apart from the current layout (25 December 2026) | The current layout belongs to this machine and reattaches to running sessions; a saved workspace is a recipe (titles and folders) that starts new shells anywhere, so it can sync. Opening adds tabs rather than replacing the open ones, so nothing running is closed. |
| Renaming by double-click (25 December 2026) | Answers the open question: double-click the title, or File → Rename Terminal…; names do not follow the running command, so a name the person chose stays. |
| The status bar shows the folder instead of the cursor position (25 December 2026) | A line and column mean nothing in a shell; the folder does. |
| SSH is a profile that runs the person's own ssh in an ordinary tab (25 December 2026) | Answers the open question. The person's ssh already knows their keys, agent, config and known hosts; Eloterm holding SSH secrets or speaking the protocol itself would add risk for nothing. The destination goes after `--` and values that start with `-` are refused, so a profile, which can arrive through sync, can never add ssh options. |
| Imported SSH hosts keep their alias (25 December 2026) | Connecting by alias lets ssh apply everything in `~/.ssh/config`; copying the settings into Eloterm would drift from it. |
| Tabs move by drag and from the keyboard (25 December 2026) | Dragging for the mouse; Ctrl+Shift+PageUp / PageDown, as in other terminals, for the keyboard. |
| Splits are a tree in each tab (25 December 2026) | Replaces "a second shell side by side": any pane can split up, down, left or right, as in code editors. The tab keeps the list of its sessions next to the tree, so older layouts (a list only) restore as a row. Panes are placed on top of the tab rather than nested, so moving one never restarts its terminal. |
| Move goes to an edge of the tab (25 December 2026) | Editors move a file to a new group beside the current one; a terminal pane already fills its group, so Move Left and the others take the pane to that edge of the tab, across its whole height or width. Move into New Tab takes it out of the split, its shell still running. |
| At most eight panes, none under 160 × 96 pixels (25 December 2026) | A pane smaller than that shows too few columns to use. A split with no room says so rather than doing nothing. |
| Saved splits name panes by place (25 December 2026) | A saved workspace starts new shells, so its layout refers to the first, second… pane rather than to sessions; a layout that does not name each pane once is dropped and the panes open side by side. |
| A native right-click menu like VS Code's (26 December 2026) | People expect copy and paste on a right-click; the items and shortcuts follow VS Code's terminal, which most of them know, plus Eloterm's own (Explain Selection, Search History, Split). It is the system's menu, drawn outside the page, so it never covers the terminal for longer than the click. |
| The clipboard goes through the main process (26 December 2026) | The page's clipboard API is refused in a window with `contextIsolation` and no Node.js; two narrow bridge calls, text and HTML only, keep the window locked down (RFC 0002). |
| The mouse belongs to programs that ask for it (26 December 2026) | vim, htop and tmux read right and middle clicks; taking them would break those programs. Shift+right-click opens the menu anyway, as in other terminals. |
| The folder comes from the shell when it reports one, otherwise from the system (25 December 2026) | Shell integration reports the folder with each prompt, which also works over SSH. Without it, the host reads the shell's current folder from the system at each sample; before, the starting folder stuck after the first `cd`, so the status bar and the Changes panel showed the wrong folder. |
| Panes of a replaced host reopen by themselves (31 December 2026) | Their shells cannot come back, and a pane with no shell cannot be used or closed. New shells in the same splits and folders keep the person's place; a note says the old ones ended. |
| Long commands announce their end, on by default (2 January 2027) | People start a build and go elsewhere. Nothing leaves the device, and it only speaks when the terminal is out of sight, so it starts on. Thirty seconds keeps quick commands quiet. |
| The main process decides and sends the notice (2 January 2027) | It has the host's events, the secret filters, the window's focus and the saved layout, so the page needs no new call. |
| The command goes in the title (2 January 2027) | Some Linux desktops read the body as markup, which would garble a command such as `a && b < c`; titles are plain text. |
| One palette for everything (2 January 2027) | One shortcut to remember. Ctrl+Shift+P, which VS Code uses, already opens a private terminal here. |
| Opening a file needs Ctrl (2 January 2027) | A plain click is for selecting and for programs that read the mouse. |
| Ports sit in the Processes panel (2 January 2027) | A port belongs to a process; another button on the rail would be a second place to look. |
| A port the shell itself holds is not listed (2 January 2027) | A shell listens on nothing: it inherited the socket from the program that started it, and stopping it would end the terminal. |
| The guard reminds, it does not lock (2 January 2027) | Eloterm sees only characters going to another machine, so it cannot promise to stop a command. Claiming so would be worse than asking about the common ones. |
| The guard reads the screen's line and the keys typed (2 January 2027) | The keys miss a command recalled with the Up arrow; the screen misses text a shell hides or wraps. Either one being destructive asks. |
| Pictures open in the window, not the editor (2 January 2027) | A terminal editor shows a picture as raw bytes, and asking for an image program first is a step nobody needs. The editor is one button away. |
| An SSH terminal connects only on the click (2 January 2027) | Checking names as the mouse passes, as on this computer, would open connections to servers nobody asked for, and fill their logs. |
| The address comes from the running ssh process (2 January 2027) | Text on the screen is written by the other machine, which could name another address or an option that runs a program here. |
| A file from a server opens as a read-only copy (2 January 2027) | A copy that could be edited would look saved while the server keeps the old file. |
| Typing in all panes is never saved (2 January 2027) | Left on by accident, it would send a command where it was not meant. |

## 5. Open questions

None at the moment.
