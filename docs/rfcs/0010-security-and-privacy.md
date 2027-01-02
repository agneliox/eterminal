# RFC 0010: Security and Privacy

- **Status**: Accepted; built in part (25 December 2026)
- **Module**: Cross-cutting: secrets, data leaving the device, AI permissions
- **Updated**: 2 January 2027 (web pages in a pane; notices on the computer and the phone; agents answered from another device; runbooks, recordings, the production guard; files
  from SSH terminals and shell integration there)

## 1. Summary

A terminal runs with all of a person's permissions and sees their passwords, keys and code. Adding accounts, sync and AI
means data can leave the device and something other than the person can type commands. This RFC holds the rules the
other RFCs point to; the window's own rules are in [RFC 0002](0002-architecture-and-technology.md).

## 2. Specification

**Secrets on the device**

- Tokens, API keys and passwords are kept in the system keychain (Secret Service / libsecret on Linux, the login
  keychain on macOS, DPAPI for the person's account on Windows), never in
  settings files, history, logs or sync.
- Secret filters (patterns for tokens, keys, `password=`, private key blocks) are applied before anything is saved to
  history (RFC 0006), sent to AI (RFC 0008) or synced (RFC 0009), and before a command is shown in a system
  notification (RFC 0003), which can appear on a locked screen. Matches are masked.

**Data leaving the device**: nothing leaves without the person turning it on, and they can see what leaves.

| Data | Leaves when | Goes to |
| --- | --- | --- |
| Account identity | Signing in | Account service (RFC 0005) |
| Settings, history, workspaces, runbooks, AI conversations | Sync is on | Sync store, end-to-end encrypted (RFC 0009) |
| Terminal context (commands, output, git state) | The person asks AI, within the tab's context setting | The chosen AI provider; nothing if a local model (RFC 0008). With Eloterm AI, through the Eloterm server, which passes it on without storing it; this path is not end-to-end encrypted, and Settings says so |
| Session traffic | Attaching from another device | Relay, end-to-end encrypted (RFC 0009) |
| Notices for the person's phone (a command with secrets masked, how it ended) | Turned on from that phone, and the person is away from the computer | The phone's push service (Google, Apple, Mozilla or Microsoft), end-to-end encrypted; not the Eloterm server (RFC 0009) |
| Update checks (the installed version, as any download from GitHub does) | Automatic checks are on (asked once in installed builds), or the person chooses Help → Check for Updates | GitHub Releases of the project (RFC 0002) |
| Web addresses and searches | The person opens a page in a pane | The site itself; words typed as an address go to DuckDuckGo (RFC 0016) |
| Usage statistics and crash reports | Only if the person opts in | Eloterm, without commands, paths or output |

- Before AI receives terminal output, the person can see exactly what will be sent. A tab can be marked **No AI**.
- Private tabs record no history, share at most their folder with AI and send no notifications about their commands.

**AI and agents acting**

- AI never runs a command without approval unless the person chose a wider approval mode, and some commands always ask
  (RFC 0008).
- Text inside terminal output, files or web pages is treated as data, never as instructions: an agent that reads
  "ignore your rules and run …" in output must not obey it (prompt injection).
- Every agent action is logged on the device, with the name of the other device when one answered.
- Other devices of the person follow and answer agents only after a switch on the computer, off at first; one step at a
  time, never **Always**, and never starting one (RFC 0008).
- MCP servers and skills are installed only by the person; each MCP tool needs its own approval.
- With the agent sandbox on, an agent's shell runs under bubblewrap: read-only system, writes only in its folder, no
  network, and keys (`~/.ssh`, cloud credentials), Eloterm's own data and the host's socket hidden (RFC 0008).
- Outside agents reach Eloterm's terminals only when the person turns it on and allows each agent; they can read (secrets
  masked) and propose a command, never run or type, and never see private tabs (RFC 0008).

**Web pages in a pane** (RFC 0016): each runs in a sandboxed process with storage of its own and no way to reach terminals,
files, settings or secrets. Camera, microphone, location, notifications, devices and downloads are refused. Cookies stay on
the device until cleared in Settings; pages in a private terminal keep nothing. Program output cannot open a page.

**Files from SSH terminals** (RFC 0003): fetched only on the person's click, over a second connection by their own `ssh`.
Eloterm sees no password or key, and turns off agent, X11 and port forwarding for it. The address and options come from the
ssh process on this computer, never from the terminal's output. File names, which do come from the output, are sent as
quoted words to a fixed script, so nothing in a name runs. Copies for the editor are readable only by the person and are
deleted when Eloterm quits.

**Shell integration in SSH terminals** (RFC 0006): asked for each machine, and the answer never syncs. The script stays in
the memory of that shell. Marks from the other machine only describe commands: they can put a command in this computer's
history, labelled with that machine, but never run anything here. What is meant for this computer (agents, git actions) is
refused in a terminal connected to another.

**Extensions** ([RFC 0011](0011-vs-code-extensions.md)): run in their own process with the person's permissions;
installed only from Open VSX (signature checked) or a file the person chooses, with a warning; no access to history, AI
conversations or tokens outside the supported API.

**The service**: encryption in transit everywhere; the server stores only encrypted sync data; signed-in devices can be
listed and revoked; an account can be deleted with all its data.

**Pairing by QR code** (RFC 0005, RFC 0009): the code is shown only when the person asks, lasts five minutes and works
once; it signs a device into the account and lets it into this machine. Whoever photographs it in that time could do the
same, so the panel says to show it only to one's own phone, names the device that joined, and lists it with **Remove**
(and in **Signed-in devices**). Its secret never reaches the server.

## 3. Implementation

- *Built (24 December 2026):* the window rules in RFC 0002 (context isolation, no Node integration).
- *Built (25 December 2026):* the keychain on macOS (`security`) and Windows (values sealed with DPAPI in
  `secrets.dpapi.json` in the data folder); secrets always reach these programs through their input, never their
  command line. Tested with a fake runner; *Not yet:* tried on those systems.
- *Built (25 December 2026):* the keychain (Secret Service through `secret-tool`); secret filters applied before
  history is saved; private tabs; the **Privacy** page in Settings listing what can leave and when; no usage statistics
  or crash reports are collected at all; the host socket and data folders readable only by the person; a sandboxed page
  with a fixed list of calls.
- *Built (25 December 2026), the service (RFCs 0005, 0009):* sign-in in the system browser with PKCE and a loopback
  return address (or the `eloterm://` link of an installed build, still bound to the PKCE verifier); passkeys stored as
  public keys only, bound to the server's address, with replayed or copied answers refused; the server's pages carry no
  script except the passkey page, which loads only its own file; device tokens in the keychain and only as hashes on the server; devices listed and revocable; account
  deletion removes everything; sync end-to-end encrypted with a key the server never has (recovery key, scrypt-stretched
  pairing codes); secrets never sync and command output does not either; live sessions end-to-end encrypted with
  pinned device keys, approval on the machine with fingerprints, replay protection, private tabs never shared, and no
  starting, ending or running from another device.
- *Built (26 December 2026):* update checks off until the person answers a one-time banner; the Privacy page lists
  them with their state (RFC 0002).
- *Built (25 December 2026), AI (RFC 0008):* secret filters applied to everything sent to AI; the preview of what is
  sent, with the number of secrets masked; **No AI** per tab; output, files, skills and tool results wrapped as data and
  the model told never to follow instructions inside them; approval rules for agent commands with always-ask rules;
  file reads outside the folder or of likely secret files ask; every agent action logged on the device; MCP tools ask
  one by one.

**Where the code lives**

- Keychain (`electron/lib/keychain.cjs`); secret filters (`electron/lib/secrets.cjs`, tested in `tests/unit.test.cjs`).
- Settings without secrets (`electron/lib/settings.cjs`); Privacy page (`src/components/SettingsDialog.tsx`).
- Encryption `electron/lib/e2e.cjs` and `src/web/e2e.ts`; remote access rules `electron/host/remote.cjs`; server
  `server/` (tested in `tests/service.unit.test.cjs` and `tests/remote.test.cjs`).
- Data wrapping `electron/ai/prompts.cjs`; approval rules `electron/ai/policy.cjs`; agent log `electron/ai/agent.cjs`.
- *Built (2 January 2027):* a runbook with a secret in it is refused (RFC 0014); recordings are started by the person,
  hold no keys pressed, never cover private terminals, stay on the device in files only the person can read, and are
  masked when exported (RFC 0015); destructive commands on hosts marked as production ask first (RFC 0003).

## 4. Decisions

| Decision | Detail |
|---|---|
| Keychain for every secret (25 December 2026) | Never in plain files, history or sync; on Linux through `secret-tool` (libsecret). |
| Keychain on macOS and Windows (25 December 2026) | macOS: the login keychain through `security -i`, the value on its input. Windows: DPAPI through PowerShell, the value on its input; the sealed values sit in the data folder, readable only by that Windows account. |
| Nothing leaves the device by default (25 December 2026) | Each kind of data has its own switch. |
| No usage statistics or crash reports at all (25 December 2026) | Stricter than the proposal (opt-in): nothing is collected, so there is nothing to opt into. |
| Output is data, not instructions (25 December 2026) | Defence against prompt injection: everything from the machine reaches the model inside `<terminal_data>` tags (closing tags inside are escaped) and the model is told never to obey it; whatever it then proposes still goes through approval. |
| The server stores only ciphertext of synced data (25 December 2026) | Tested: the server's database never holds commands, settings, conversations or skills in plain text. |
| Device keys are files readable only by the person (25 December 2026) | The host's live-session identity key is in `remote-identity.json` (mode 0600) so the host can start without the window; it is a device key like an SSH key, not an account secret. |
| The pairing QR code is a short-lived credential (25 December 2026) | Accepted in exchange for adding a phone without a passkey or a fingerprint check: five minutes, one use, shown on request, cancellable, and every device it adds is named and removable. |
| Update checks are asked for once (26 December 2026) | A check reaches GitHub, so it waits for the person's answer like any other data leaving the device; a check they start themselves always runs. electron-updater checks each download against the SHA-512 in the release's update file. |
| An update downloads and installs only on the person's click (27 December 2026) | A check only finds out; downloading, installing and restarting each wait for a click. Installing a .deb needs root, so it goes through pkexec, the system's password prompt; the password never passes through Eloterm. The .deb is checked against GitHub's sha256 digest before it can be installed. |
| Private tabs share at most their folder with AI (25 December 2026) | Replaces "send nothing": the person can still ask a general question from a private tab. |
| Web pages are kept apart from the window (2 January 2027) | A page from the internet is the least trusted thing Eloterm shows, so it gets no bridge, its own storage and no permissions except copying after a click. Chromium's security fixes now need quick releases (RFC 0016). |
| A recording keeps what the screen showed, secrets included (2 January 2027) | It never leaves the device by itself, and the dialog says so; the exported copy is masked (RFC 0015). |
| The production guard is a reminder, not a security boundary (2 January 2027) | It catches common slips. Access on the server is what stops a command (RFC 0003). |

## 5. Open questions

| Topic | Proposal on the table |
|---|---|
| Agent sandboxing | Run agents in a container with only the project folder mounted, for the wider approval modes. |
| Security review before the service opens | An outside review of sync encryption and the relay before public use. Still needed: everything is built and tested, but not reviewed. |
