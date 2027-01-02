# RFC 0006: Command History

- **Status**: Accepted; built (25 December 2026)
- **Module**: Command history (record, search, reuse)
- **Needs**: RFC 0002 (a real shell), RFC 0010 (secret filtering)
- **Updated**: 2 January 2027 (shell integration in SSH terminals; jumping, copying and folding output)

## 1. Summary

Eloterm keeps its own history of every command run in it: what was typed, where, when, how long it took and
whether it worked. People can search it, rerun from it and, if they choose, sync it to their other devices. It sits
next to the shell's own history (`~/.bash_history`, `~/.zsh_history`), which keeps working as before.

## 2. Specification

**What a history entry holds**

| Field | Example |
| --- | --- |
| Command | `git push origin main` |
| Folder | `~/work/eloterm` |
| Started, duration | 25 Dec 2026 10:14, 2.3 s |
| Exit code | `0` (worked) or the error code |
| Session and tab | the tab it ran in |
| Device and host | this laptop; or the remote host for SSH |
| Git branch | `main`, when in a repository (RFC 0007) |

Output is **not** kept by default (it is large and often holds secrets); an option keeps the last lines of failed
commands, so AI can explain the error ([RFC 0008](0008-ai-assistant-agents-and-mcp.md)).

**How the terminal knows what a command is.** An emulator only sees characters, not commands. Shell integration solves
this: a small script, loaded into Bash, Zsh or Fish, marks the prompt, the command, its output and its exit code with
standard escape sequences (OSC 133, as used by other terminals), the command line with OSC 633;E and the folder with
OSC 7. Eloterm loads it into each new shell after the person's own setup (`~/.bashrc`; for Zsh, the person's
own files through `ZDOTDIR`; for Fish, after `config.fish` with `--init-command`), once the person turns it on: the first window shows **Turn on shell integration?** with
**Turn on** and **Not now**, and Settings can change it later. Without it, no history is recorded and a pane says
"shell integration off" in the status bar.

**In an SSH terminal.** The first time a machine's prompt shows, Eloterm asks **Turn on shell integration for
ada@web1?** with **Turn on** and **Not now**, and keeps the answer for that machine on this device. With **Turn on**, it
types one line into that shell, which reads the script with echo off and keeps it in memory; the line is then wiped from the
screen. Nothing is written on the other machine, and it ends with the connection. On the next connection it turns on by
itself. Command marks, history, jumping, copying, folding, notices and runbooks (RFC 0014) then work there too.

- It works with any way of logging in, and for an `ssh` typed by hand as for a profile, because it uses the connection that
  is open.
- Eloterm types by itself only at an empty prompt that names the machine (`ada@web1:~$`), never at a question or in a
  full-screen program. Terminal → **Shell Integration on This Host** turns it on at other prompts; it clears the line first.
- The other shell must be Bash, Zsh or Fish 3.4 or later, and have `base64`. Any other gets only the line, and Eloterm says so.
- History entries hold the machine (`ada@web1`) and its folder, and follow the privacy rules below.
- Settings → General → Sessions lists the machines, with **Turn on** or **Turn off** and **Ask again**.
- A second shell started there (`sudo -i`, `tmux`, another `ssh`) has no integration until it ends.

**Using history**

- **Up / Down** in the command line: the shell's own behaviour, unchanged.
- **Search history** (`Ctrl+R` and a button): a searchable list filtered by text, folder, this tab or all, failed only,
  and date; Enter puts the command on the line without running it.
- Marks on the terminal next to each command: a green or red dot at the right edge of the command's line and in the
  scrollbar. The dot keeps to that edge when the pane changes width, scrolls away with its line and does not show over
  a full-screen program (vim, less). Hovering shows worked or failed and the duration; clicking offers **Copy**, **Put on the line** and, for a
  failure, **Ask why it failed** (RFC 0008).
- **Jump between commands**: Ctrl+Shift+Up and Ctrl+Shift+Down scroll to the previous or next command and highlight it.
- **Copy Last Output** (right-click and Edit menus, command palette) copies the output of the command jumped to, or of
  the last one that finished. Clicking a mark offers **Copy output** for its command.
- **Fold** (Terminal → **Fold or Show Long Output**, or a mark's menu): an output longer than 30 lines keeps its first
  three and a line saying how many more there are; clicking it shows them. Folding hides nothing for good: find, copy
  and a new window width see every line.
- **Recent commands** in the processes panel (RFC 0003).
- Ctrl+R opens Eloterm's search; Settings can give Ctrl+R back to the shell's own reverse search.

**Privacy rules** (detail in RFC 0010)

- A command that starts with a space is not recorded (the same rule as the shell's `ignorespace`, which the integration
  turns on).
- Secrets are not recorded: commands that match the secret filters (tokens, `password=`, `export *_KEY=`) are dropped or
  masked before saving.
- **Private tab** (Ctrl+Shift+P): records nothing in Eloterm's history, and the shell's own history file is turned off
  (`HISTFILE=/dev/null`).
- Any entry can be deleted; **Clear history** deletes everything on this device (and, if synced, everywhere).
- Stored on the device in a local database (SQLite). Sync is off until the person turns it on, and is end-to-end
  encrypted ([RFC 0009](0009-sync-and-sessions-across-devices.md)).

## 3. Implementation

- *Built (25 December 2026):* shell integration for Bash and Zsh; the consent banner; recording in the host with folder, exit code, duration, tab, device, host
  and git branch; secret masking or dropping; optional tail of failed commands; private tabs; **Search history** with
  filters, delete and **Clear history**; command marks; Ctrl+R setting. Checked by `tests/unit.test.cjs` (marks parser,
  secret filters, store), `tests/host.test.cjs` (real Bash: recording, leading space, masking, private tab) and
  `tests/zsh.test.cjs` (real Zsh 5.9: the person's own files still load, recording, exit codes, leading space, folders
  with spaces, escaping; skipped where no Zsh is installed). The output kept for a command stops at its end mark, so
  the next prompt (and Zsh's end-of-line `%`) is not part of it.
- *Built (25 December 2026):* Fish integration (`electron/shell-integration/eloterm.fish`; a private terminal starts Fish
  in `--private` mode so its own history file keeps nothing), checked by `tests/fish.test.cjs` with Fish 4.0; Settings →
  History → **Keep history for** (Forever, 1 year, 90 days, 30 days), applied at start and every hour; **Import from
  your shell** for `~/.bash_history`, `~/.zsh_history` and Fish's `fish_history`, with secrets masked or dropped and no
  duplicates on a second import. Checked by `tests/unit.test.cjs`.
- *Built (31 December 2026):* command marks on the command's own line, anchored to the right edge and hidden with their lines, checked in the real
  window by `tests/marks.test.cjs`.
- *Built (2 January 2027):* jumping, copying an output and folding, checked in the real window by
  `tests/terminal-tools.test.cjs` (200 lines folded and shown again come back in order, also after a new width). They
  also work on output replayed when the window reopens. *Not yet:* in SSH tabs without shell integration; on Windows
  an output folds only when enough lines have scrolled off the screen.

- *Built (2 January 2027):* shell integration in SSH terminals. Checked with real Bash, Zsh 5.9 and Fish 4.0 behind a
  stand-in `ssh` (`tests/remote-shell.test.cjs`: exit codes, folders, hidden and masked commands, half a typed command that
  must not run, forged marks, a shell that cannot take it, and back to this computer), in the real window
  (`tests/terminal-tools.test.cjs`) and once on a real Debian server. *Not yet:* shells started inside the first one; a Zsh
  that saves commands starting with a space keeps the typed line in its own history; tried on macOS and Windows.

**Where the code lives**

- Shell integration scripts (`electron/shell-integration/eloterm.bash`, `electron/shell-integration/zsh/`); how they are
  loaded (`electron/host/session.cjs`). Over ssh: `electron/lib/remote-shell.cjs` (the typed line and the script),
  `joinRemote` and `handleMark` in `electron/host/session.cjs`, `isPrompt` in `src/filelinks.ts`.
- Marks parser (`electron/lib/osc.cjs`); recording (`electron/host/host.cjs`, `recordCommand`); branch lookup
  (`electron/lib/git-head.cjs`).
- Store (`electron/lib/history.cjs`, SQLite at `~/.local/share/eloterm/history.sqlite`).
- Search dialog (`src/components/HistorySearch.tsx`); marks (`src/components/TerminalPane.tsx`);
  jumping, copying and folding (`src/blocks.ts`).

## 4. Decisions

| Decision | Detail |
|---|---|
| Own history beside the shell's (25 December 2026) | Richer fields and search without changing the person's shell setup. |
| Shell integration through OSC 133 (25 December 2026) | The standard way to know where commands start and end; OSC 633;E carries the command line and OSC 633;U marks a command that must not be recorded. |
| Ask before turning shell integration on (25 December 2026) | It changes what runs in the person's shell, so it starts off and the first window asks. |
| Output not kept by default (25 December 2026) | Size and secrets. |
| Ctrl+R opens Eloterm's search, with a setting to give it back (25 December 2026) | Follows the specification; people who rely on the shell's reverse search can switch it off. |
| Import on request, not on first run (25 December 2026) | Answers the open question: Settings lists the history files found and imports one when asked; reading the shell's files unasked would surprise people. |
| History kept forever by default, with a limit (25 December 2026) | Answers the open question. The limit removes old entries for good on each device; it is a synced setting, so no deletions travel. |
| Fish private mode (25 December 2026) | Fish ignores `HISTFILE`; `--private` is its own way to keep nothing. |
| Zsh tested with an unpacked Debian package (25 December 2026) | The development machine has no Zsh installed; the test takes `ELOTERM_TEST_ZSH` so an unpacked copy can be used, and runs by itself wherever Zsh is installed. |
| Recording happens in the host (25 December 2026) | The host sees every command, even with the window closed. |
| Sync off by default, end-to-end encrypted (25 December 2026) | History is among the most sensitive data on a machine (RFC 0009). |
| Shell scripts are read from outside the app's archive (26 December 2026) | Installed builds 0.1.0 and 0.1.1 pointed bash at `app.asar/…/eloterm.bash`, a path inside the app's archive that only Electron can read: bash printed "Not a directory", started without integration, and nothing was recorded. Shells now get the unpacked copy (`app.asar.unpacked`, `paths.unpacked()`); checked by running the built package's host and recording a command. |
| Marks are placed from the right edge, and xterm.js decides when they show (31 December 2026) | They were placed at a column counted from the left when the command ended, so they stayed in the middle after the side panel closed; and a style forced them to show, so marks whose lines had scrolled away stayed on the screen over other text. |
| The window finds a command's line from the shell's marks as it draws them (31 December 2026) | It used the cursor's position when the host's event arrived, which is before the matching output is drawn, so a mark was sometimes missing or on another line. The host's event now only says how the command ended. |
| Folding takes the lines out of xterm.js's buffer and keeps them (2 January 2027) | xterm.js has no way to hide lines, so this uses parts of it that are not public. If a later version changes them, folding says it cannot and everything else goes on working. |
| On Windows the prompt never moves when folding (2 January 2027) | Windows keeps its own picture of the screen and writes at fixed places; a prompt moved up would be overwritten. |
| The script goes through the open connection (2 January 2027) | Starting the remote shell with options of ours would change how people log in and would miss an `ssh` typed by hand and logins by password. |
| The typed line answers before the script is sent (2 January 2027) | A shell, or a program, that does not understand the line would otherwise run or show the script as text. |
| Marks over ssh carry a name made for the connection (2 January 2027) | This computer's shell and the other one mark commands in the same terminal. The name tells them apart, and a file shown there cannot pass as a command. |
| Whether an ssh still runs comes from the process list (2 January 2027) | What the other machine prints cannot end the ssh command here, or make its commands count as this computer's. |
| Another machine's command with a line break is not kept (2 January 2027) | Put on the line here later, the break could run it. |

## 5. Open questions

| Topic | Proposal on the table |
|---|---|
| History of commands run on SSH hosts | Recorded when shell integration runs on the remote host too. |
