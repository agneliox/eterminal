# RFC 0002: Architecture and Technology

- **Status**: Accepted; real terminal built (25 December 2026)
- **Module**: Cross-cutting: stack, desktop shell, terminal backend
- **Updated**: 2 January 2027 (web pages in a pane, RFC 0016; before: the Linux packages install the app icon at every theme size; the window carries it too)

## 1. Summary

Eloterm is a React interface, built with Vite, inside an Electron window. Real shells run on pseudo-terminals
(node-pty) inside the **Eloterm host**, a background process that keeps sessions alive when the window closes; the window
draws them with xterm.js. This RFC records the stack, the processes and the rules that keep the window locked down.

## 2. Specification

```text
Electron main process ── window (React + xterm.js) ── preload bridge (fixed list of calls)
      │  Unix socket, newline-delimited JSON (only this user can open it)
      ▼
Eloterm host (Electron binary run as Node) ── node-pty ──► shell (bash, zsh) per pane
      │                                     └─ shell integration marks (RFC 0006)
      ├─ history database (SQLite, RFC 0006)
      └─ relay connection for other devices (RFC 0009)
```

- **Interface**: React 19 and TypeScript, built by Vite. Icons from `lucide-react`.
- **Desktop shell**: Electron. The window loads the Vite dev server in development (`VITE_DEV_SERVER_URL`) and the built
  `dist/index.html` otherwise (Vite builds with relative paths, `base: './'`, so the page loads from disk).
- **Eloterm host**: started by the window if it is not running (`process.execPath` with `ELECTRON_RUN_AS_NODE=1`, so the
  native node-pty build matches); it owns every session and its scrollback (2 MB per session), listens on
  `$XDG_RUNTIME_DIR/eloterm/host.sock` (mode 0600 in a 0700 folder; on macOS the same socket in the runtime
  folder; on Windows a named pipe `\\.\pipe\eloterm-<id>`, which is only open to the same account), stops after
  30 seconds with no sessions and no window, and keeps running while sessions exist. **End All Sessions and Quit**
  stops it.
- **Each system's folders**: settings and data under `~/.config` and `~/.local/share` on Linux (XDG), under
  `~/Library/Application Support/Eloterm` on macOS, and under `%APPDATA%` (settings) and `%LOCALAPPDATA%` (data)
  on Windows. `ELOTERM_CONFIG_DIR`, `ELOTERM_DATA_DIR` and `ELOTERM_RUNTIME_DIR` override them. The default shell is `$SHELL`
  on Linux and macOS and PowerShell on Windows (`ELOTERM_WINDOWS_SHELL` overrides it). The process panel reads `/proc` on
  Linux, `ps` on macOS and PowerShell's process list on Windows; Windows has no process groups, so there the shell's
  most recently started program, with everything under it, counts as the foreground.
- **Terminal renderer**: xterm.js with the fit, search and web-links add-ons.
- **Local database**: SQLite through Node's built-in `node:sqlite` (no second native module).
- **Security rules for the window** (must hold in every phase):
  - `contextIsolation: true` and `nodeIntegration: false`: the page never gets Node.js directly.
  - The page runs sandboxed (`sandbox: true`) and reaches the system only through what the preload exposes with
    `contextBridge`: a fixed list of named calls. The main process checks every call (for example, only an allowed list
    of host requests, and only named secrets).
  - The window never navigates away from the app. Links open in the system browser, or, when the person chooses it, in a
    page of its own over a pane, which has no bridge and no access to the app (RFC 0016).
- **Window**: 1180 × 760 by default, 720 × 480 minimum, hidden-inset title bar, background `#171b1d` (the dark canvas,
  so no white flash on start).
- **Packaging**: `electron-builder`, app ID `io.github.agneliox.eloterm`, output in `release/`. Linux: AppImage and deb
  (`npm run electron:build:linux`; the deb depends on `libsecret-tools`, which provides `secret-tool` for the keychain,
  besides Electron's usual libraries; an AppImage cannot declare it, so a missing `secret-tool` says what to install), or an unpacked folder for quick checks (`npm run electron:build`). macOS: dmg
  for Apple silicon and Intel (with a zip for updates; `npm run electron:build:mac`, built on a Mac). Windows: an NSIS installer for the current user
  (`npm run electron:build:win`, built on Windows). Each package registers the `eloterm://` link (RFC 0005) and carries the app icon
  (`build/icon.svg`, the rail's brand mark; `build/icon.png` is rendered from it at 1024 px). Linux packages install it from `build/icons/` at 16 to 512 px, the
  sizes the desktop icon theme looks in, and the window sets the 256 px one for X11 and unpackaged runs. A build is
  made on the system it is for, because node-pty is compiled for it.
- **Updates**: installed builds update from the project's GitHub Releases (`agneliox/eloterm`) through
  electron-updater, which reads the `latest*.yml` files electron-builder publishes next to the packages.
  - Nothing is checked until the person agrees: a one-time banner (Turn on / Not now) sets **Settings → General →
    Check for updates automatically**; Help → Check for Updates and **Check now** always work (RFC 0010).
  - With automatic checks on: a check 30 seconds after start, then every six hours.
  - A new version is offered, never fetched on its own: the banner and Settings show **Download**, **Open the release**
    and **Later**, and each step after it waits for a click too.
  - The AppImage, the macOS app (from the zip, signed) and the Windows installer then download the update and install
    it on restart (**Restart to update**, or the next quit).
  - A copy installed from the .deb (listed in dpkg's database as `eloterm`) downloads the release's .deb for its
    processor into the Downloads folder, checks it against the sha256 digest GitHub publishes for that file, and keeps
    it only if it matches. **Install now** runs `pkexec apt-get install -y <file>`: the system asks for the password,
    and apt installs the package and anything it needs. **Restart Eloterm** then opens the new version. A closed
    password prompt or an apt error leaves the file ready and says why; **Show the file** opens its folder. Other
    package installs only link to the release. A development copy says updates do not apply.
  - Sessions run in the host (RFC 0002), which keeps running across the update; the host reports its version in its
    hello, and when it differs from the window's, a banner offers **Restart background process** (ends the sessions,
    after a confirmation).
- **Checks**: TypeScript (`tsc -b`) and oxlint must pass before a change is done.

## 3. Implementation

- *Built (24 December 2026):* Vite and React app; Electron main and preload with the window rules; dev and build scripts.
- *Built (25 December 2026):* node-pty and xterm.js; the Eloterm host with sessions that survive closing the window; the
  narrow bridge; native menus (File, Edit, View, Help) with shortcuts; electron-builder output moved to `release/`; the
  smoke check (`npm run smoke`), which opens the real window, can type into the first session and saves a screenshot.
  *Not yet:* packaged build tried on another machine.
- *Built (25 December 2026):* builds for other systems: each system's folders, a named pipe for the host on Windows,
  PowerShell as the Windows default shell, the keychain on macOS (`security`) and Windows (DPAPI, RFC 0010), process
  stats from `ps` on macOS, and electron-builder targets (AppImage, deb, dmg, NSIS). The Linux AppImage and deb are built
  and the unpacked package was run here: the host starts from inside the package and a shell runs.
  Also the process panel on Windows (PowerShell's process list, refreshed in the background) and the app icon.
  *Not yet:* the macOS and Windows builds tried on those systems; code signing and notarisation (they need the
  owner's Apple and Windows signing certificates).
- *Built (25 December 2026):* the Eloterm server (`server/`): account service, sync store and relay in one Node.js process
  with `node:http`, `ws` and `node:sqlite`; the web client as a second Vite entry (`web.html`) served by it
  ([running it](../operations/server.md)).
- *Built (26 December 2026):* updates with electron-updater: the consent banner, Help → Check for Updates, the
  **Updates** part of Settings → General, download and restart for self-updating installs, a release link for the
  .deb, and the background-process version check. Publishing set to GitHub Releases; the mac build adds a zip
  ([releasing](../operations/releasing.md)). Tested with a fake updater. *Not yet:* a real update from one published
  release to the next; macOS updates need the app signed.
- *Built (27 December 2026):* **Download** before any update is fetched, and the .deb path: download from the release,
  sha256 check against GitHub's digest, install through pkexec and apt, restart (`electron/features/deb-update.cjs`,
  tested in `tests/deb-update.unit.test.cjs` and `tests/updates.unit.test.cjs`). The real 0.1.5 .deb was downloaded and
  matched its digest. *Not yet:* the password-and-apt step from an installed build, which needs a person at the prompt.
- *Built (26 December 2026):* the release workflow: a `v*` tag checks the code and builds every system's packages on
  GitHub's machines into a draft release, signed when the signing secrets are set. *Not yet:* run for the first time.

**Where the code lives**

- Electron main process (`electron/main.cjs`): window, menus, settings, the allowed list of host requests, feature
  modules in `electron/features/`.
- Preload (`electron/preload.cjs`): the bridge, one named call per action.
- Eloterm host (`electron/host/host.cjs`, `electron/host/session.cjs`) and its client (`electron/lib/host-client.cjs`);
  message framing (`electron/lib/ndjson.cjs`); each system's folders and the host socket or pipe
  (`electron/lib/paths.cjs`); process stats (`electron/lib/procstats.cjs`).
- Interface entry (`index.html`, `src/main.tsx`); bridge types (`src/types.ts`).
- Tests: `tests/unit.test.cjs` (plain Node) and `tests/host.test.cjs` (real bash on a pseudo-terminal, run with
  Electron's Node: `npm run test:host`).
- Eloterm server (`server/index.cjs`, `server/db.cjs`, `server/providers.cjs`); web client (`web.html`, `src/web/`);
  its container (`deploy/server/`).
- Updates (`electron/features/updates.cjs`, tested in `tests/updates.unit.test.cjs`); the banners in `src/App.tsx`.
- Release workflow (`.github/workflows/release.yml`).
- Build settings (`vite.config.ts`, `tsconfig*.json`, `.oxlintrc.json`, `package.json` `build` section).

## 4. Decisions

| Decision | Detail |
|---|---|
| React and Vite (24 December 2026) | Fast to change for a visual prototype. |
| Electron only as the desktop shell for this phase (24 December 2026) | It hosts the page and packages the app; no system access yet. |
| Mocked responses until a pseudo-terminal exists (24 December 2026) | Keeps the prototype honest: nothing looks like it runs when it does not. |
| Context isolation from the start (24 December 2026) | `contextIsolation: true`, `nodeIntegration: false`, preload bridge only. |
| node-pty for pseudo-terminals (25 December 2026) | Fits the Electron stack without a second language; built for Electron with `electron-rebuild` on install. Answers the open question. |
| xterm.js as the renderer (25 December 2026) | The usual partner of node-pty; add-ons for fitting, search and links. |
| Sessions live in a separate host process (25 December 2026) | Sessions survive closing the window and the same process later serves other devices (RFC 0009). |
| Built-in `node:sqlite` for local data (25 December 2026) | One native module (node-pty) instead of two. |
| The window chooses session ids (25 December 2026) | The host announces new sessions before it replies; a known id stops the window opening a second tab for the same session. |
| Mocked responses removed (25 December 2026) | Replaced by real shells; in a plain browser the page says the terminal needs the desktop app. |
| An Eloterm service on servers (25 December 2026) | Account service, end-to-end encrypted sync store and session relay (RFCs 0005, 0009). The first parts of the product not on the person's machine. |
| Server stack: one Node.js process with `node:http`, `ws` and `node:sqlite` (25 December 2026) | Same language and database as the app, two dependencies, easy to self-host; answers the open question. Split into services only if load asks for it. |
| Builds for macOS and Windows from the same code (25 December 2026) | System differences stay in a few small modules (folders, host socket or pipe, keychain, process stats, default shell), each with tests that run on Linux. Windows uses a named pipe because it has no Unix sockets with file permissions. |
| Windows process list in the background (25 December 2026) | Starting PowerShell takes a moment, so the host keeps the latest list and refreshes it between samples instead of waiting. The foreground is the shell's newest program, since Windows has no process groups. |
| Keep the interface runnable in a browser (25 December 2026) | The web client shares the theme, terminal colours and styles; system access stays behind the preload bridge or the relay. |
| The .deb depends on libsecret-tools (26 December 2026) | The keychain on Linux runs `secret-tool` (RFC 0010); without it, keys and sign-in cannot be saved. electron-builder's own list replaced by the same list plus `libsecret-tools`. Checked with `dpkg-deb -f … Depends`. |
| Updates through electron-updater from GitHub Releases (26 December 2026) | The packaging tool's own updater: no server of ours, and the update files are made by the same build. Self-updating installs download and install; the .deb is left to the package manager, which owns it. Checks wait for consent (RFC 0010). |
| A .deb install updates itself through apt, after a click and the password (27 December 2026) | Changes the decision above, which left the .deb to the package manager: people asked for an update they can finish in the window. apt still installs the package, so dpkg's records stay right, and the system's own prompt asks for the password; Eloterm never sees it. The file is kept only when it matches the digest GitHub computed on upload. Every install kind now downloads only after **Download**, so all of them work the same way. |
| Releases built by GitHub Actions on each system (26 December 2026) | node-pty must be compiled on the system it runs on, and GitHub has Linux, macOS and Windows machines. The release stays a draft until a person publishes it, so a broken build never reaches installed copies. |
| Package names without spaces, macOS for both chips (26 December 2026) | `eloterm-<version>-<arch>`: the name in `latest*.yml` is then the name of the uploaded file (GitHub turns spaces into dots). macOS gets an Apple silicon and an Intel build. Checked: the Linux packages built and the AppImage ran here, its host reporting its version. |
| Interface libraries are build-only (26 December 2026) | React, lucide-react, xterm.js and the QR code library are bundled into `dist/` by Vite, so they are `devDependencies` and the packages do not carry a second, unused copy. Only what the main process and the host `require` stays in `dependencies`. The app's archive went from 76 to 38 MB; the AppImage from 133 to 128 MB and the .deb from 105 to 102 MB (most of the rest is Electron's Chromium). |
| Linux packages are built in Ubuntu 22.04 (26 December 2026) | node-pty's native module loads only where the C library (glibc) is at least as new as the one it was built against. The 0.1.0 Linux packages were built on GitHub's Ubuntu 26.04 (glibc 2.42), and the host could not start on Debian 13 (glibc 2.41): the window opened with no shell. The release workflow now builds Linux inside an `ubuntu:22.04` container (glibc 2.35, so Debian 12+, Ubuntu 22.04+ and their peers) and fails if any native module in the package needs a newer glibc. |
| The host is not restarted by an update (26 December 2026) | Restarting it would end the person's sessions; instead the window notices a different host version and offers the restart. |
| Web pages in a pane (2 January 2027) | Each is a separate sandboxed view without the preload bridge, so the rules for the window stay as they are (RFC 0016). |

*Proposed (25 December 2026):*

| Decision | Detail |
|---|---|
| Shared packages for a second client | Split history, sync, AI and session code into packages used by the desktop app and the VS Code extension (RFC 0012). |
| Extension host process | VS Code extensions run in a separate Node.js process with a partial `vscode` API, never in the window (RFC 0011). |
| Linux icon sizes (27 Dec 2026) | The packages installed the icon only at 1024 px, a size the `hicolor` theme does not list, so GNOME showed a generic icon. They now install `build/icons/` (16 to 512 px, resized from `build/icon.png`). |

## 5. Open questions

| Topic | Proposal on the table |
|---|---|
