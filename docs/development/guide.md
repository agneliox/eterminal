# Development guide

How to run, try and check Eloterm on a Linux workstation. Product rules: the RFCs ([index](../rfcs/README.md))
and [`CLAUDE.md`](../../CLAUDE.md).

## 1. Set up

You need Node.js and npm (developed with Node.js 24 and npm 11), and a C/C++ toolchain with Python 3 to build node-pty
for Electron. On Debian:

```bash
sudo apt install build-essential python3 libsecret-tools
```

`libsecret-tools` gives `secret-tool`, which keeps API keys and tokens in the system keychain (RFC 0010).

From the repository root:

```bash
npm install
```

`npm install` rebuilds node-pty for Electron. If npm skipped it, or after upgrading Electron:

```bash
npm run rebuild-native
```

## 2. Run

The desktop app with live reload (Vite on port 5174, then Electron):

```bash
npm run electron:dev
```

The desktop app from a production build:

```bash
npm run electron:start
```

Unpacked Linux build for a quick check, written to `release/linux-unpacked/`:

```bash
npm run electron:build
```

Run it:

```bash
release/linux-unpacked/eloterm
```

Linux packages (AppImage and deb) in `release/`:

```bash
npm run electron:build:linux
```

The app icon is `build/icon.svg`; after changing it, render `build/icon.png` (1024 px) from it again, for example with
`rsvg-convert -w 1024 -h 1024 build/icon.svg -o build/icon.png`. The AppImage needs FUSE; without it, use the deb or the unpacked folder. A macOS dmg is built on a Mac and a Windows
installer on Windows, because node-pty is compiled for the system it runs on:

```bash
npm run electron:build:mac
```

```bash
npm run electron:build:win
```

`npm run dev` serves the page alone in a browser; it says the terminal needs the desktop app, because only the desktop
app can start shells.

Sessions run in the **Eloterm host**, a background process. It keeps running after the window closes while sessions
exist. To stop it and every session: the menu (≡ at the top of the rail) → **File → End All Sessions and Quit**.

The Eloterm server, for sign-in, sync and live sessions, with the development sign-in (build first, so it can serve the
web client):

```bash
npm run build
```

```bash
npm run server:dev
```

The app uses `http://127.0.0.1:8787` by default (**Settings → General → Eloterm service**). Production settings:
[running the server](../operations/server.md).

The command line runs from the same program, with no window ([RFC 0013](../rfcs/0013-command-line.md)):

```bash
npx electron . ls
```

The Eloterm extension for VS Code, bundled into `apps/vscode/dist/extension.js`
([RFC 0012](../rfcs/0012-eloterm-for-vs-code.md)):

```bash
npm run vscode:build
```

To try it, open the `apps/vscode` folder in VS Code and press F5 (a second VS Code window runs it). To make a `.vsix`
to install with **Extensions → … → Install from VSIX**:

```bash
npm run vscode:package
```

## 3. Try it

1. On first start, answer **Turn on shell integration?** with **Turn on**, then open a new terminal (Ctrl+Shift+T).
2. Run `ls`, then `false`. A green and a red dot appear at the right of each command and in the scrollbar; click one
   to copy it or put it on the line.
3. Press Ctrl+R: **Search history** lists both commands. Type to filter; Enter puts the command on the line.
4. Run ` echo hidden` (with a leading space): it is not in the history.
5. Press Ctrl+Shift+P for a private terminal: nothing run there is recorded.
6. Press Ctrl+Shift+D to split; run `sleep 60` in one pane and watch **Processes** on the right.
7. Close the window, start it again: the same tabs and output come back.
8. **Workspaces** (Ctrl+Shift+O): open two tabs in different folders, split one, type a name and **Save open tabs**.
   Close them, then **Open** the workspace: each terminal starts again in its folder.
9. Make the window narrower than 820 px, then 560 px, to see what hides ([RFC 0004](../rfcs/0004-design-themes-and-layout.md)).
10. **AI**: in **Settings → AI** choose a provider (for a local model, Ollama and a model from `ollama list`). Open the
    assistant (the robot in the rail), run `false`, then **Why did it fail?**; try **Suggest next** and the **Agent** tab.
11. **Account and sync**, with `npm run server:dev` running: open **Account** (the person in the rail), **Sign in with
    Development sign-in**, type a name in the browser. Turn on **Sync this device** and keep the recovery key.
12. **Live sessions**: in **Account**, turn on **Share running sessions**. Open `http://127.0.0.1:8787/web/` in a
    browser, sign in with the same name, pick this machine, **Allow** the browser in the Account panel after comparing
    fingerprints, and type in your terminal from the browser.
13. **Outside agents**: in **Settings → MCP servers**, turn on **Let outside agents use Eloterm's terminals** and copy
    the entry into an agent's MCP servers (for Claude Code, the `mcpServers` part of `.mcp.json`). Ask the agent to list
    your terminals: Eloterm shows a banner; **Allow** it. Ask it to propose a command: it appears on the line, unrun.
14. **Extensions** (Ctrl+Shift+X): search Open VSX for a colour theme (for example Dracula), read the compatibility note,
    **Install**, then pick it in **Settings → Appearance → From extensions** ([RFC 0011](../rfcs/0011-vs-code-extensions.md)).
15. **Command line**, with live sessions on: in any terminal run `npx electron . share`, open the address it shows on
    another device, approve it when asked (or later with `~d`), and type from both. `~.` detaches; `~?` lists the escapes
    ([RFC 0013](../rfcs/0013-command-line.md)).
16. **VS Code**: run the extension (above), answer **Record** when it asks, run a command in VS Code's terminal, then
    Ctrl+Alt+R: it is in the history, here and in the desktop app's Ctrl+R. With a session running in the app, **Eloterm:
    Attach to session** opens it as a VS Code terminal tab ([RFC 0012](../rfcs/0012-eloterm-for-vs-code.md)).
17. **Notices on another device**, with live sessions on: in the web client, open this machine, press **Notifications**,
    turn them on and **Send a test**. Run `sleep 40` in Eloterm, then lock the screen: the notice arrives when it ends
    ([RFC 0009](../rfcs/0009-sync-and-sessions-across-devices.md)).
18. **Agents from another device**: in **Account**, turn on **Let the devices allowed below follow AI agents and answer
    them**, start an agent in the Assistant, and answer it from **Agents** in the web client
    ([RFC 0008](../rfcs/0008-ai-assistant-agents-and-mcp.md)).
19. **Palette and output**: Ctrl+Shift+K, type `fold`, Enter, after running `seq 1 200`: three lines stay. Click the line
    below them to see the rest. Ctrl+Shift+Up jumps to the previous command; right-click → **Copy Last Output** copies it.
20. **Files**: in a project folder run `grep -n TODO -r .` or a failing build, and Ctrl+click a file name.
    In a folder with pictures run `ls` and Ctrl+click one: it shows in the window.
    Do the same after `ssh` to a server you reach with a key: the file is fetched on the click.
    Answer **Turn on** when Eloterm asks about shell integration there: commands get marks, and a runbook runs on the server.
21. **Ports**: run `python3 -m http.server 8000`; it appears under **Processes** → **Ports in all terminals**.
22. **Production guard**: `ssh` to a host, then Terminal → **Mark This Host as Production**. Type `rm something` and
    press Enter: Eloterm asks first.
23. **Runbooks** ([RFC 0014](../rfcs/0014-runbooks.md)): open them from the rail, write two commands, one with
    `{version}`, and run it.
24. **Recordings** ([RFC 0015](../rfcs/0015-session-recordings.md)): Terminal → **Start or Stop Recording**, run a few
    commands, stop, then File → **Recordings…** → **Open** and click a command in the list.
25. **Web pages** ([RFC 0016](../rfcs/0016-web-pages.md)): with the server of step 21 running, press Ctrl+Shift+L and type
    `localhost:8000`. Ctrl+Shift+K opens the palette over the page; Ctrl+W brings the terminal back. In an installed copy,
    `eloterm browse example.com` does the same. Open an article, press Ctrl+J and type the letters on a link; press F9 to
    read the article alone and F9 again for the full page.

## 4. Checks

Run these before every commit:

```bash
npm run build
```

```bash
npm run lint
```

```bash
npm test
```

`npm test` runs the unit tests (`tests/unit.test.cjs` and every `tests/*.unit.test.cjs`) with Node, then
the host tests with Electron's Node (node-pty is built for Electron), then the layout check. The host tests start real
Bash sessions in a temporary home folder. `tests/service.unit.test.cjs` runs an Eloterm server in the test process
(sign-in, devices, sync between simulated devices); `tests/remote.test.cjs` attaches a second device through its relay;
`tests/viewer.test.cjs` opens that machine from the desktop app's side; `tests/agents.test.cjs` drives Eloterm's MCP
server with a real MCP client; `tests/sandbox.test.cjs` checks the agent sandbox and is skipped without `bwrap`;
`tests/layout.test.cjs` opens the real window (from `dist/`, so run `npm run build` first) at four widths and checks the
narrow-layout rules; `tests/reconnect.test.cjs` replaces the host under the real window and checks that each pane
gets a new shell that can be typed in; `tests/marks.test.cjs` checks in the real window that command marks keep to the
right edge, scroll away with their lines and do not show over a full-screen program; `tests/command-notices.test.cjs`
checks notices for finished commands against a stand-in notification service on a private D-Bus (Linux, with
`dbus-run-session` and Python's `gi`); `tests/worktrees.test.cjs` runs two agents in their own copies of a repository;
`tests/terminal-tools.test.cjs` uses the palette, output actions, files, images, ports, the production guard, runbooks and
recordings; `tests/browser.test.cjs` opens web pages over a pane (`WINDOW_ONLY='part of a name'` runs some of its checks). On Linux these window tests draw off screen, so you can keep working. `KEEP_SHOTS=1` keeps the last two's
screenshots and prints where they are, and `WINDOW_THEME=light` runs them in the light theme;
`tests/zsh.test.cjs` and `tests/fish.test.cjs` check the Zsh and Fish integrations and are skipped when the shell is
not installed (`ELOTERM_TEST_FISH` names an unpacked Fish; it may also need `LD_LIBRARY_PATH` for its libraries). Without installing Zsh, an
unpacked Debian package works (`apt-get download zsh`, then `dpkg -x zsh_*.deb <folder>`):

```bash
ELOTERM_TEST_ZSH=<folder>/usr/bin/zsh ELOTERM_TEST_ZSH_MODULES=<folder>/usr/lib/x86_64-linux-gnu/zsh/5.9 FPATH=<folder>/usr/share/zsh/functions/Misc ELECTRON_RUN_AS_NODE=1 npx electron tests/zsh.test.cjs
```

The AI tests use local fakes of the Anthropic and OpenAI APIs and need no key; to add a round
trip with a real local model, run Ollama and name a model that supports tools:

```bash
ELOTERM_TEST_OLLAMA=qwen3.5:9b node --test tests/ai.unit.test.cjs
```

To point the app at a fake or proxy API, `ELOTERM_ANTHROPIC_URL` and `ELOTERM_GEMINI_URL` replace the Anthropic and Gemini
addresses; OpenAI-compatible and Ollama addresses are set in **Settings → AI**.

After changing the window, run the smoke check: it builds, opens the real window in temporary folders (your settings and
history are not touched), and saves a screenshot.

```bash
ELOTERM_CONFIG_DIR=/tmp/eloterm-smoke/config ELOTERM_DATA_DIR=/tmp/eloterm-smoke/data ELOTERM_RUNTIME_DIR=/tmp/eloterm-smoke/run npm run smoke
```

`ELOTERM_SMOKE_INPUT='ls\r'` also types into the first terminal; `ELOTERM_SMOKE_SCREENSHOT=/path/shot.png` chooses the file.
`ELOTERM_SMOKE_MENU` runs menu actions first, separated by commas, for example `ELOTERM_SMOKE_MENU=split-right,split-down`
to look at a split tab (the action names are in `buildMenu` and `splitItems` in `electron/main.cjs`).
`ELOTERM_SMOKE_KEYS` then types keys into the window as a person would, each as key@milliseconds after the page
loads: `ELOTERM_SMOKE_MENU=screensaver ELOTERM_SMOKE_KEYS='x@3500,y@4300'` opens the screensaver, ends it with `x` (which
must not reach the shell) and types `y` into the terminal.

After changing the VS Code extension (`apps/vscode/`), run it in a real VS Code. It needs VS Code installed
(`ELOTERM_TEST_VSCODE` names its program if it is elsewhere) and a display; it starts a separate VS Code with temporary
folders, so your own VS Code is not touched, and it is not part of `npm test`:

```bash
npm run test:vscode
```

After changing sign-in, the relay or the web client, run the end-to-end test. On Linux it draws off screen, so you
can keep working; elsewhere leave its windows alone. It needs Chrome or Chromium
(`CHROME` names another binary) and `npm run build`; it is not part of `npm test`:

```bash
npm run test:e2e
```

It starts its own Eloterm server on `localhost` and opens two copies of the desktop app in temporary folders (a memory
keychain; your settings, sessions and browser are not touched: the app's sign-in pages go to a headless Chrome with a
virtual passkey authenticator). It goes through both ways of signing in and opening a terminal from the web, and pairing by QR code:

1. **Passkey**: the first app signs in with a passkey (a new account) and turns on sharing; the web client at `/web/`
   signs in with the same passkey and opens that machine; the app shows the request (a count on the Account button and
   **Allow**, with both fingerprints); once allowed, a command typed in the browser runs in the machine's shell and its
   output comes back. The app then signs out, and the machine leaves the web client's list.
2. **Code**: a second app chooses **Sign in with a code**; the browser opens the `/device` address it shows, enters the
   code and signs in with the passkey there; the same sharing, approval and command follow. It also checks that the QR
   code next to the code holds the `/device` address with the code filled in.
3. **QR code**: the second app shows **Pair a phone with a QR code**; the browser, its storage cleared like a new phone,
   opens the address in the code. It is signed in and let in without a passkey or **Allow**, a command runs, the
   secret is gone from the address bar, and the same QR code is refused a second time.
4. **Notices**: that browser turns notifications on and gets a test, then the notice of a command that failed while the
   computer was idle (a stand-in `gdbus` says so); opening it shows that terminal. The notices go through the browser's
   real push service, so this part needs the internet.
5. **Agents**: an agent with a stand-in model asks for two steps; the browser, at phone size, allows one, skips the other
   and reads the change.

It also checks that the web terminal fits the page. At the end it deletes the test account and stops the apps and their
hosts. Screenshots of each step are in the temporary folder it prints. To test a deployed server instead (it makes a
throwaway account there and deletes it):

```bash
npm run test:e2e -- https://terminal.nkuvu.com
```

## 5. Troubleshooting

- **`Cannot find module ... pty.node` or "was compiled against a different Node.js version"**: run
  `npm run rebuild-native`.
- **The smoke screenshot is blank on a locked screen**: a locked Wayland session stops drawing windows. Add
  `-- --ozone-platform=x11` to `npm run smoke` to draw through XWayland.
- **Port 5174 already in use**: another `electron:dev` is running. Stop it.
- **Sessions from an old version keep coming back**: the host from before is still running. Open the menu (≡ at the top of the rail) → **File → End All Sessions
  and Quit**, then start again.
- **No history and "shell integration off" in the status bar**: turn it on in **Settings → General**, then open a new
  terminal.
- **The Account panel offers no sign-in**: the Eloterm server is not running or not reachable at the address in
  **Settings → General → Eloterm service**; start it with `npm run server:dev`.
- **The assistant says "Choose a model for this provider"**: fill in the model in **Settings → AI** (for Ollama, a model
  from `ollama list`). **Test** lists the models the provider offers.
- **"Could not save to the system keychain"**: install `libsecret-tools` and make sure a keyring (GNOME Keyring, KWallet)
  is running.
