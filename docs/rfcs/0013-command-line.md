# RFC 0013: Eloterm Command Line

- **Status**: Accepted; built (26 December 2026)
- **Module**: Command line (`eloterm` commands in any terminal)
- **Needs**: RFC 0002 (the Eloterm host), RFC 0005 (device sign-in), RFC 0006 (history), RFC 0009 (live sessions),
  RFC 0010 (approval, keys, secrets)
- **Updated**: 2 January 2027 (`eloterm browse`)

## 1. Summary

People who keep their own terminal (GNOME Terminal, iTerm2, Windows Terminal, an SSH session to a server) should still
be able to use Eloterm's sessions: open their terminal from a phone or a browser, keep a session running after they
disconnect, and record command history. The command line brings the Eloterm host to any terminal: `eloterm share`
starts a shell inside a host session, right where the person is typing, and shares it the same way the desktop app
does. The window becomes optional; the host, the relay, the encryption and the approval rules stay the same.

## 2. Specification

**What it is.** A program named `eloterm` that talks to the Eloterm host over the host's socket, as the window does
(RFC 0002). It renders a host session in the terminal it runs in: the person's input goes to the session and the
session's output comes back, like `tmux attach`. When no host is running it starts one. The same host serves the
window, the command line and remote devices, so a session started from the command line appears as a tab in the
desktop app, and the other way round, on a machine that has both.

**Commands** (first version):

| Command | What it does |
| --- | --- |
| `eloterm share` | Starts the person's shell in a new host session, shows how to open it from another device (the web address and a QR code drawn with text characters), waits for the first device and asks for approval, then attaches the current terminal to the session. Turns live sessions on for this machine (RFC 0009) if they are off, after saying so. |
| `eloterm attach [session]` | Attaches to a session that kept running, by name or id; with no argument, to the most recent one. |
| `eloterm ls` | Lists the host's sessions: name, shell, folder, started, attached here or elsewhere, shared or not. |
| `eloterm new [--name N] [--cwd DIR]` | Starts a session without sharing it and attaches to it (sessions that survive a closed terminal or a dropped SSH connection). |
| `eloterm login` / `eloterm logout` | Signs this device in with the device code (RFC 0005): shows a short code and the address to type it at on another device. `logout` revokes this device's token. |
| `eloterm devices` | Lists devices waiting for approval and approved devices, with their fingerprints; `eloterm approve <id>`, `eloterm deny <id>`, `eloterm revoke <id>` act on them. |
| `eloterm pair` | Shows the pairing QR code (RFC 0009) as text, for adding a phone that is not signed in. |
| `eloterm status` | Signed in or not, the server, live sessions on or off, connected devices, the host's version. |
| `eloterm browse <address>` | Opens a web page in the Eloterm window, over the pane it is typed in (RFC 0016). It needs the window open on the same machine. |
| `eloterm host stop` | Ends the host and every session in it, after asking (as **End all sessions now** does). |

**Rules it must keep.**

- **The host stays the only place shells run** (RFC 0002). The command line is a client of the host socket, never a
  second terminal backend; the socket stays readable only by the person (RFC 0010).
- **Nothing is shared without an explicit step.** `eloterm share` is that step; `new` and `attach` never share. Live
  sessions follow RFC 0009 part B unchanged: end-to-end encrypted, approval on this machine after comparing
  fingerprints, one typist at a time, and no starting, ending or running commands from another device.
- **Approval happens on this machine, in text.** A device waiting for approval is shown with its name and fingerprint;
  only `y` approves, anything else denies. While a session fills the terminal, a waiting device is announced without
  corrupting the screen: the terminal's title and a bell, and the command `eloterm devices` (or the escape below) to
  answer. A request nobody answers expires as it does in the window.
- **Detaching is an escape the shell never sees.** As in SSH: Enter, then `~.` detaches (the session keeps running);
  Enter, then `~?` lists the escapes (`~d` devices waiting for approval, `~~` sends a literal `~`). Closing the
  terminal or dropping the SSH connection also detaches; it never ends the session.
- **History and shell integration work as in the window** (RFC 0006): the same consent, asked once in text, the same
  scripts, the same secret masking, the same history database.
- **Secrets stay in the system keychain** (RFC 0010): the device token after `eloterm login` is saved where the window
  saves it. Where there is none (a server without a Secret Service), the host keeps it in memory until it stops, or a file only the person can read keeps it when they ask for that (see the decisions).
- **The terminal's size follows the person's terminal**: a resize is passed to the session; when two terminals attach
  to one session, the session takes the size of the one that typed last.
- **It says what it does.** Every command that connects out (sign-in, sharing, pairing) names the server it talks to.

**Who it is for.** Someone who will not switch terminal apps; someone on a server over SSH who wants to reach that
shell from a phone, or keep it running across a dropped connection; someone who wants Eloterm's history in their
usual terminal.

## 3. Implementation

*Built (26 December 2026)*, for Linux and macOS:

- **The program.** Every command in the table above: `share`, `attach`, `ls`, `new`, `login`, `logout`, `devices`,
  `approve`, `deny`, `revoke`, `pair`, `status` and `host stop`, plus `help` and `--version`. The installed `eloterm`
  program hands a command, or `--version`, `--help` or `-h`, to the command line before any window code runs
  (`electron/main.cjs`, the check in `cli/commands.cjs`): it runs itself again
  as plain Node (`ELECTRON_RUN_AS_NODE`), with the terminal passed through, so it starts fast and needs no display.
  With no command, or with anything else (an `eloterm://` link), it opens the window as before.
- **Attaching.** Raw terminal mode; the screen is redrawn from the host's snapshot; the person's input goes to the
  session; a resize, or the first key after someone else typed, gives the session this terminal's size. Escapes after
  Enter (or as the first key): `~.` detaches, `~?` lists the escapes, `~d` answers devices waiting for approval, `~~`
  types a `~`. A device waiting for approval sets the terminal's title and rings the bell; the screen is left alone.
  Closing the terminal (end of input, SIGHUP) detaches; the session keeps running.
- **Approval in text.** `share`, `pair` and `~d` ask about each waiting device with its name and fingerprint, and say
  when its key changed; only `y` approves, anything else denies. Session output that arrives during the question is held
  back and shown after it.
- **Sharing.** `share` signs in first if needed (the device code), says which server it turns live sessions on through,
  waits until the relay answers, starts the session, shows the pairing address and its QR code drawn with text
  (`cli/qr-text.cjs`), waits for a device or for Enter, withdraws the code, then attaches.
- **History.** The first `new` or `share` asks the shell-integration question once in text, saves the answer in the
  same settings as the window and sends the host the same configuration (`hostConfig` in `electron/lib/settings.cjs`).
- **The device token** goes to the system keychain. Where saving there fails, the host keeps it in memory until it
  stops (`token:get` and `token:set`, local only); `eloterm login --store-token-in-file` keeps it in a file only the
  person can read (`account-token` in the data folder) and says so.
- `eloterm ls` shows how many terminals are attached to each session (the host's list now carries `attached`).

*Not yet:* the package for Node.js without the app (`npm install -g eloterm`, which needs the terminal library built
for Node.js), Windows (the host's named pipe and the console's raw mode), the user service for a host that starts at
login, and the one-line status bar.

**Where the code lives**: `cli/eloterm.cjs` (the commands and the attached terminal), `cli/escape.cjs` (the escape
reader), `cli/qr-text.cjs` (the text QR code), `cli/commands.cjs` (the command names the window checks); the host's
memory token in `electron/host/host.cjs` and `electron/host/remote.cjs`. Tests: `tests/cli.unit.test.cjs` (escapes,
arguments, the token's places, the QR code) and `tests/cli.test.cjs` (a real host and server, the command line on a
pseudo-terminal: new, history, detach, ls, attach, status, devices, share, host stop).

## 4. Decisions

| Decision | Detail |
| --- | --- |
| A client of the existing host, not a new backend (26 December 2026) | One place where shells run keeps sessions, history and sharing the same whatever the person uses to look at them, and lets the window and the command line attach to the same session. |
| SSH-style escapes for detaching (26 December 2026) | Enter then `~.` is known from SSH and never collides with what shells and editors use, unlike a control-key prefix such as tmux's Ctrl+B. |
| Two ways to get it (proposed) | With the desktop app: the installed `eloterm` program runs the command line when given a command (`eloterm share`), and opens the window when given none. Without the app: a package for Node.js (`npm install -g eloterm`; the name is free) that carries the host and the terminal library built for Node.js instead of Electron. Linux and macOS first; Windows after, with the host's named pipe. |
| Approval stays in this terminal or this machine's window (26 December 2026) | A remote device can never approve itself or another device; the command line asks in text, the window keeps its own prompt, and either answers for the host. |
| One program (26 December 2026) | Tried on Linux: Electron's program runs its main script with no display, so the app's `eloterm` program runs the command line itself, as plain Node, before any window code. No separate launcher. |
| The token without a keychain: memory first, a file on request (26 December 2026) | The proposal from the open questions, as built: the host keeps the token in memory until it stops; `--store-token-in-file` writes a file only the person can read, and says where. Refusing would leave servers without sharing; a file by default would put a secret on disk without the person choosing it (RFC 0010). |
| `--version` and `--help` go to the command line too (27 December 2026) | Found with the installed 0.1.3: `eloterm --version` opened the window, because only a command word was checked. The switches the command line answers alone now count as well; Chromium's own switches still open the window. |
| The screen stays the session's (26 December 2026) | No status bar while attached: a waiting device is announced with the title and a bell, and `~d` answers. A bar can come later if people miss it. |

## 5. Open questions

| Topic | Proposal on the table |
| --- | --- |
| A host without the app on servers | Whether the Node.js package should also install a user service (systemd user unit, launchd agent) so the host starts at login, or whether starting on first use is enough. |
| Remote commands without attaching | Whether `eloterm run <session> -- command` should exist for scripts. It would be the first way to type into a session without seeing it, so it needs its own look at RFC 0010 first. |
