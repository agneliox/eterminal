// Electron main process (RFC 0002): the window, the connection to the Eloterm host, settings, and the
// feature modules (history, git, AI, accounts, sync). The page reaches all of this only through the
// narrow bridge in preload.cjs; every channel here checks what it is given.
require('./lib/legacy.cjs') // ORBIT_* settings from before the rename (RFC 0001)
// `eloterm <command>` runs the command line instead of opening the window (RFC 0013): the same program, run as plain
// Node, so it starts fast and needs no display (over SSH, on a server).
{
  const { isCommandLine } = require('../cli/commands.cjs')
  const args = process.argv.slice(require('electron').app.isPackaged ? 1 : 2)
  if (isCommandLine(args)) {
    const result = require('node:child_process').spawnSync(process.execPath, [require('node:path').join(__dirname, '..', 'cli', 'eloterm.cjs'), ...args], {
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ELOTERM_APP_VERSION: require('electron').app.getVersion() },
    })
    process.exit(result.status ?? 1)
  }
}
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, shell, Notification, clipboard } = require('electron')
const path = require('node:path')
const { HostClient } = require('./lib/host-client.cjs')
const { themeSource } = require('./lib/looks.cjs')
const { Settings, hostConfig } = require('./lib/settings.cjs')
const { terminalMenuTemplate } = require('./lib/terminal-menu.cjs')
const { HistoryStore } = require('./lib/history.cjs')
const shellHistory = require('./lib/shell-history.cjs')
const { maskSecrets } = require('./lib/secrets.cjs')
const paths = require('./lib/paths.cjs')
const keychain = require('./lib/keychain.cjs')
const { idle } = require('./lib/idle.cjs')

const HOST_REQUESTS = new Set(['list', 'create', 'attach', 'detach', 'input', 'take', 'resize', 'rename', 'kill', 'stats', 'last-command', 'join-remote', 'record:start', 'record:stop'])
const SECRET_NAMES = /^(ai\.(anthropic|openai|google|ollama)|mcp\.[A-Za-z0-9_.-]+|github\.token|gitlab\.token)$/

let mainWindow = null
paths.adoptOldFolders() // folders made under the old name, Orbit Terminal (RFC 0001)
const settings = new Settings()
const host = new HostClient()
let history = null

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
}

// Removes entries older than the chosen limit (RFC 0006); 0 keeps everything.
function pruneHistory() {
  const days = Number(settings.get().history.keepDays) || 0
  if (history && days > 0) history.prune(Date.now() - days * 86400000)
}

const hostConfigFromSettings = hostConfig

// The host says which app version started it: after an update it may still be the old one (RFC 0002).
process.env.ELOTERM_APP_VERSION = app.getVersion()
let hostVersion = null

async function connectHost() {
  await host.connect()
  hostVersion = (await host.request({ t: 'hello' }).catch(() => ({})))?.version ?? null
  await host.request({ t: 'config', config: hostConfigFromSettings(settings.get()) })
  await host.request({ t: 'window' }).catch(() => {}) // an older host does not know it
}

// Sessions of other machines opened from this window are listed with this machine's own (RFC 0009).
let localSessions = []
const withRemote = (list) => [...list, ...(features.remoteMachines?.sessions() ?? [])]

host.on('event', (event) => {
  if (event.t === 'presence?') {
    // a notice waits for the phone: is anyone using this computer? (RFC 0009)
    idle().then((state) => host.request({ t: 'presence', ...state })).catch(() => {})
    return
  }
  if (event.t === 'control?') return // for agent-control.cjs, not the page
  if (event.t === 'browse' && !event.id) showWindow() // `eloterm browse` typed in another terminal app (RFC 0016)
  if (event.t === 'sessions') {
    localSessions = event.sessions
    send('host:event', { ...event, sessions: withRemote(event.sessions) })
  } else {
    send('host:event', event)
  }
  if (event.t === 'command') features.emit('command', event)
})
host.on('disconnect', () => {
  send('host:event', { t: 'host-disconnected' })
  // The host stops only when asked to or when it has nothing to do; reconnect (and restart it) once.
  setTimeout(() => connectHost().then(() => send('host:event', { t: 'host-reconnected' })).catch(() => {}), 500)
})

settings.onChange((values) => {
  host.request({ t: 'config', config: hostConfigFromSettings(values) }).catch(() => {})
  nativeTheme.themeSource = themeSource(values.theme)
  send('settings:changed', values)
})

// Feature modules register their own channels; each receives the same context.
const { EventEmitter } = require('node:events')
const features = new EventEmitter()
const context = {
  ipcMain,
  settings,
  host,
  keychain,
  send,
  features,
  getHistory: () => history,
  getWindow: () => mainWindow,
  getSessions: () => localSessions,
  showWindow,
  emitHostEvent: (event) => send('host:event', event),
  sessionsChanged: () => send('host:event', { t: 'sessions', sessions: withRemote(localSessions) }),
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function registerCore() {
  ipcMain.handle('host:request', (_event, message) => {
    if (!message || !HOST_REQUESTS.has(message.t)) throw new Error('Request not allowed.')
    if (typeof message.id === 'string' && message.id.startsWith('remote:')) {
      if (!features.remoteMachines) throw new Error('That machine is not connected.')
      return features.remoteMachines.request(message)
    }
    if (message.t === 'list') {
      return host.request(message).then((list) => {
        localSessions = list
        return withRemote(list)
      })
    }
    return host.request(message)
  })
  ipcMain.handle('settings:get', () => settings.get())
  ipcMain.handle('settings:update', (_event, patch) => {
    if (!patch || typeof patch !== 'object') throw new Error('Invalid settings.')
    return settings.update(patch)
  })
  ipcMain.handle('workspace:save', (_event, workspace) => {
    settings.update({ workspace })
    return true
  })
  ipcMain.handle('secrets:set', async (_event, name, value) => {
    if (!SECRET_NAMES.test(name)) throw new Error('Unknown secret.')
    if (value) await keychain.setSecret(name, String(value))
    else await keychain.deleteSecret(name)
    return true
  })
  ipcMain.handle('secrets:has', (_event, name) => {
    if (!SECRET_NAMES.test(name)) throw new Error('Unknown secret.')
    return keychain.hasSecret(name)
  })
  // hosts from ~/.ssh/config for "Import SSH hosts" (RFC 0003); only names and options, never keys
  ipcMain.handle('profiles:ssh-hosts', () => require('./lib/profiles.cjs').readSshHosts())
  ipcMain.handle('app:info', () => ({
    platform: process.platform,
    version: app.getVersion(),
    packaged: app.isPackaged,
    hostVersion,
    dark: nativeTheme.shouldUseDarkColors,
    home: app.getPath('home'),
  }))
  ipcMain.handle('app:open-external', (_event, url) => {
    if (!/^https?:\/\//.test(String(url))) throw new Error('Only web links can be opened.')
    return shell.openExternal(url)
  })
  ipcMain.handle('app:notify', (_event, title, body) => {
    if (Notification.isSupported()) new Notification({ title: String(title).slice(0, 100), body: String(body).slice(0, 300) }).show()
    return true
  })
  // the window's menu at a point in the window: 'app' is the whole menu (the rail button), 'pane' is Split & Move,
  // 'terminal' the right-click menu of a terminal, with whether text is selected there (RFC 0003)
  ipcMain.handle('app:popup-menu', (_event, kind, x, y, state) => {
    const run = (action) => () => send('menu:action', action)
    const menu = kind === 'pane' ? paneMenu(run)
      : kind === 'terminal' ? Menu.buildFromTemplate(terminalMenuTemplate(run, { selection: Boolean(state?.selection), link: Boolean(state?.link), ai: Boolean(settings.get().ai.provider) }))
      : kind === 'app' ? Menu.getApplicationMenu() : null
    if (!menu || !mainWindow) return false
    menu.popup({ window: mainWindow, x: Math.max(0, Math.round(Number(x) || 0)), y: Math.max(0, Math.round(Number(y) || 0)) })
    return true
  })
  // The clipboard, through Electron (RFC 0002): the page's own clipboard API is refused in this locked-down window. Text
  // only, plus HTML for Copy as HTML; on Linux also the primary selection (select to copy, middle-click to paste).
  const MAX_CLIP = 16 * 1024 * 1024
  const clipType = (selection) => (selection && process.platform === 'linux' ? 'selection' : 'clipboard')
  ipcMain.handle('clipboard:read-text', (_event, selection) => clipboard.readText(clipType(selection)))
  ipcMain.handle('clipboard:write', (_event, data, selection) => {
    const text = String(data?.text ?? '').slice(0, MAX_CLIP)
    if (data?.html) clipboard.write({ text, html: String(data.html).slice(0, MAX_CLIP) }, clipType(selection))
    else clipboard.writeText(text, clipType(selection))
    return true
  })
  ipcMain.handle('app:end-all-sessions', () => host.request({ t: 'shutdown' }))
  nativeTheme.on('updated', () => send('app:theme', nativeTheme.shouldUseDarkColors))

  // Command history (RFC 0006)
  ipcMain.handle('history:search', (_event, filters) => history.search(filters || {}))
  ipcMain.handle('history:delete', (_event, id) => {
    history.delete(String(id))
    features.emit('history-changed')
    return true
  })
  // Importing the shell's own history, once, on request (RFC 0006).
  ipcMain.handle('history:import-sources', () => shellHistory.sources().map((s) => ({ ...s, imported: history.getMeta(`imported:${s.path}`) })))
  ipcMain.handle('history:import', (_event, file) => {
    const source = shellHistory.sources().find((s) => s.path === file)
    if (!source) throw new Error('That history file is not one Eloterm knows.')
    const fs = require('node:fs')
    const found = shellHistory.parse(source.shell, fs.readFileSync(source.path, 'utf8'), fs.statSync(source.path).mtimeMs)
    const { secretAction } = settings.get().history
    const entries = []
    for (const e of found) {
      const masked = maskSecrets(e.command) // secrets are masked or dropped like any recorded command (RFC 0010)
      if (masked.found && secretAction === 'drop') continue
      entries.push({ command: masked.text, startedAt: e.startedAt })
    }
    const added = history.importEntries(entries, { device: require('node:os').hostname() })
    history.setMeta(`imported:${source.path}`, Date.now())
    pruneHistory()
    features.emit('history-changed')
    return { found: found.length, added }
  })
  ipcMain.handle('history:clear', () => {
    history.clear()
    features.emit('history-changed')
    return true
  })
}

function loadFeatures() {
  for (const name of ['git', 'ai', 'account', 'workspaces', 'runbooks', 'sync', 'remote-machines', 'updates', 'extensions', 'command-notices', 'agent-control', 'files', 'ports', 'guard', 'recordings', 'browser']) {
    try {
      require(`./features/${name}.cjs`).register(context)
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND' || !String(error.message).includes(`features/${name}.cjs`)) throw error
    }
  }
}

// Split & Move (RFC 0003), as in other editors: a new terminal on a side of the focused one, or the focused one moved
// to an edge of the tab. Shared by the Terminal menu and the menu on each pane.
function splitItems(run) {
  return [
    { label: 'Split Up', click: run('split-up') },
    { label: 'Split Down', accelerator: 'Ctrl+Shift+E', click: run('split-down') },
    { label: 'Split Left', click: run('split-left') },
    { label: 'Split Right', accelerator: 'Ctrl+Shift+D', click: run('split-right') },
    { type: 'separator' },
    { label: 'Move Above', click: run('move-up') },
    { label: 'Move Below', click: run('move-down') },
    { label: 'Move Left', click: run('move-left') },
    { label: 'Move Right', click: run('move-right') },
  ]
}

function paneMenu(run) {
  return Menu.buildFromTemplate([
    ...splitItems(run),
    { type: 'separator' },
    { label: 'Move into New Tab', click: run('move-to-new-tab') },
    { label: 'Close Pane', click: run('close-pane') },
  ])
}

// Help menu links (RFC 0004). A new issue carries only the version and the system, written in the form the person
// sees before sending; nothing leaves the device until they submit it on GitHub.
const REPO = 'https://github.com/agneliox/eloterm'
function issueUrl() {
  const body = `\n\n---\nEloterm ${app.getVersion()} on ${process.platform} ${process.arch} (Electron ${process.versions.electron})`
  return `${REPO}/issues/new?body=${encodeURIComponent(body)}`
}

// The update item follows where an update stands, so the menu offers the next step (RFC 0002).
function updateItem(run) {
  const updates = features.updates
  const state = updates?.state ?? {}
  if (state.phase === 'available' && state.canDownload) return { label: `Download Update (${state.next})…`, click: () => updates.download().catch(() => {}) }
  if (state.phase === 'ready') return { label: `Install Update (${state.next})…`, click: () => updates.install().catch(() => {}) }
  if (state.phase === 'installed') return { label: 'Restart to Update', click: () => { try { updates.restart() } catch { /* nothing installed */ } } }
  return { label: 'Check for Updates…', click: run('check-updates') }
}

function buildMenu() {
  const run = (action) => () => send('menu:action', action)
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'New Terminal', accelerator: 'Ctrl+Shift+T', click: run('new-tab') },
        { label: 'New Private Terminal', accelerator: 'Ctrl+Shift+P', click: run('new-private-tab') },
        { label: 'Open Web Page…', accelerator: 'Ctrl+Shift+L', click: run('browse') },
        { label: 'Close Terminal', accelerator: 'Ctrl+Shift+W', click: run('close-tab') },
        { label: 'Rename Terminal…', click: run('rename-tab') },
        { type: 'separator' },
        { label: 'Workspaces…', accelerator: 'Ctrl+Shift+O', click: run('workspaces') },
        { label: 'Runbooks', click: run('runbooks') },
        { label: 'Recordings…', click: run('recordings') },
        { type: 'separator' },
        { label: 'Settings', accelerator: 'Ctrl+,', click: run('settings') },
        { type: 'separator' },
        { label: 'End All Sessions and Quit', click: () => host.request({ t: 'shutdown' }).finally(() => app.quit()) },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Copy', accelerator: 'Ctrl+Shift+C', click: run('copy') },
        { label: 'Copy as HTML', click: run('copy-html') },
        { label: 'Copy Last Output', click: run('copy-output') },
        { label: 'Paste', accelerator: 'Ctrl+Shift+V', click: run('paste') },
        { label: 'Select All', click: run('select-all') },
        { label: 'Clear Terminal', click: run('clear') },
        { type: 'separator' },
        { label: 'Find', accelerator: 'Ctrl+Shift+F', click: run('find') },
        { label: 'Search History', click: run('history') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Command Palette…', accelerator: 'Ctrl+Shift+K', click: run('palette') },
        { type: 'separator' },
        { label: 'Toggle Theme', click: run('toggle-theme') },
        { label: 'Start Screensaver', click: run('screensaver') },
        { label: 'Toggle Side Panel', accelerator: 'Ctrl+Shift+B', click: run('toggle-panel') },
        { label: 'Assistant', accelerator: 'Ctrl+Shift+A', click: run('assistant') },
        { label: 'Changes', accelerator: 'Ctrl+Shift+G', click: run('changes') },
        { label: 'Extensions', accelerator: 'Ctrl+Shift+X', click: run('extensions') },
        { type: 'separator' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'resetZoom' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Terminal',
      submenu: [
        { label: 'Split Right', accelerator: 'Ctrl+Shift+D', click: run('split-right') },
        { label: 'Split Down', accelerator: 'Ctrl+Shift+E', click: run('split-down') },
        { label: 'Split & Move', submenu: splitItems(run) },
        { type: 'separator' },
        { label: 'Move into New Tab', click: run('move-to-new-tab') },
        { label: 'Close Pane', click: run('close-pane') },
        { type: 'separator' },
        { label: 'Previous Command', accelerator: 'Ctrl+Shift+Up', click: run('previous-command') },
        { label: 'Next Command', accelerator: 'Ctrl+Shift+Down', click: run('next-command') },
        { label: 'Fold or Show Long Output', click: run('fold-output') },
        { type: 'separator' },
        { label: 'Type in All Panes', accelerator: 'Ctrl+Shift+Y', click: run('type-in-all') },
        { label: 'Start or Stop Recording', click: run('record') },
        { label: 'Mark This Host as Production', click: run('mark-production') },
        { label: 'Shell Integration on This Host', click: run('integrate-host') },
        { type: 'separator' },
        { label: 'Move Tab Left', accelerator: 'Ctrl+Shift+PageUp', click: run('move-tab-left') },
        { label: 'Move Tab Right', accelerator: 'Ctrl+Shift+PageDown', click: run('move-tab-right') },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Documentation', click: () => shell.openExternal(`${REPO}/tree/main/docs`) },
        { label: 'Keyboard Shortcuts Reference', click: () => shell.openExternal(`${REPO}/blob/main/docs/rfcs/0003-terminal-workspace.md`) },
        { label: 'Show Release Notes', click: () => shell.openExternal(`${REPO}/releases/tag/v${app.getVersion()}`) },
        { type: 'separator' },
        { label: 'Report Issue', click: () => shell.openExternal(issueUrl()) },
        { label: 'Search Feature Requests', click: () => shell.openExternal(`${REPO}/issues?q=is%3Aissue+label%3Aenhancement`) },
        { type: 'separator' },
        { label: 'View License', click: () => shell.openExternal(`${REPO}/blob/main/LICENSE`) },
        { label: 'Privacy Statement', click: () => shell.openExternal(`${REPO}/blob/main/docs/rfcs/0010-security-and-privacy.md`) },
        { type: 'separator' },
        { label: 'Toggle Developer Tools', click: () => mainWindow?.webContents.toggleDevTools() },
        { label: 'Open Process Explorer', click: run('processes') },
        { type: 'separator' },
        updateItem(run),
        { type: 'separator' },
        { label: 'About Eloterm', click: () => app.showAboutPanel() },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    title: 'Eloterm',
    // the window's own icon, for X11 window managers and unpackaged runs; packages also install it by size (RFC 0002)
    ...(process.platform === 'linux' ? { icon: path.join(__dirname, '..', 'build', 'icons', '256x256.png') } : {}),
    backgroundColor: '#171b1d',
    // no menu bar in the window: the menu opens from the button at the top of the rail, as in code editors (RFC 0004)
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.setMenuBarVisibility(false)

  // The window itself never leaves the app: its links open in the system browser. Web pages in a pane are views of their
  // own, kept apart from it (RFC 0016, electron/features/browser.cjs).
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) event.preventDefault()
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) mainWindow.loadURL(devUrl)
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))

  if (process.env.ELOTERM_SMOKE_SCREENSHOT) {
    mainWindow.webContents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') console.log(`[page ${event.level}] ${event.message}`)
    })
    // Used by the smoke check (docs/development/guide.md): capture the window, then quit.
    mainWindow.webContents.once('did-finish-load', () => {
      if (process.env.ELOTERM_SMOKE_INPUT) {
        setTimeout(async () => {
          const [first] = await host.request({ t: 'list' })
          if (first) await host.request({ t: 'input', id: first.id, data: process.env.ELOTERM_SMOKE_INPUT.replace(/\\r/g, '\r') })
        }, 1500)
      }
      // one menu action, or several separated by commas (split-right,split-down), a moment apart
      if (process.env.ELOTERM_SMOKE_MENU) process.env.ELOTERM_SMOKE_MENU.split(',').forEach((action, i) => setTimeout(() => send('menu:action', action.trim()), 2500 + i * 700))
      // keys typed into the window as a person would, after the menu actions: "x@3500,Escape@4200" (key@milliseconds)
      if (process.env.ELOTERM_SMOKE_KEYS) {
        for (const item of process.env.ELOTERM_SMOKE_KEYS.split(',')) {
          const [keyCode, at] = item.split('@')
          setTimeout(() => {
            mainWindow.webContents.sendInputEvent({ type: 'keyDown', keyCode })
            if (keyCode.length === 1) mainWindow.webContents.sendInputEvent({ type: 'char', keyCode })
            mainWindow.webContents.sendInputEvent({ type: 'keyUp', keyCode })
          }, Number(at))
        }
      }
      setTimeout(async () => {
        const image = await mainWindow.webContents.capturePage()
        require('node:fs').writeFileSync(process.env.ELOTERM_SMOKE_SCREENSHOT, image.toPNG())
        app.quit()
      }, Number(process.env.ELOTERM_SMOKE_DELAY || 4000))
    })
  }
}

// eloterm:// links (RFC 0005): an installed build registers the scheme and keeps one window, so a link opened by the
// browser (the end of a sign-in) reaches the running app. Development builds use the loopback address instead, and
// skip the single-window lock so test and scratch windows can run beside a dev window.
function openLink(link) {
  if (typeof link === 'string' && link.startsWith('eloterm://')) features.account?.handleLink(link)
}
if (require('./features/account.cjs').takesLinks(app)) {
  if (!app.requestSingleInstanceLock()) {
    app.quit()
  } else {
    app.setAsDefaultProtocolClient('eloterm')
    app.on('second-instance', (_event, argv) => {
      openLink(argv.find((a) => a.startsWith('eloterm://')))
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore()
        mainWindow.focus()
      }
    })
    app.on('open-url', (event, link) => {
      event.preventDefault()
      openLink(link)
    })
  }
}

app.whenReady().then(async () => {
  nativeTheme.themeSource = themeSource(settings.get().theme)
  history = new HistoryStore(paths.historyDb())
  pruneHistory()
  setInterval(pruneHistory, 60 * 60 * 1000).unref()
  registerCore()
  loadFeatures()
  buildMenu()
  app.setAboutPanelOptions({
    applicationName: 'Eloterm',
    applicationVersion: app.getVersion(),
    copyright: 'MIT License. Copyright (c) 2026 Eloterm',
    website: REPO,
  })
  let menuPhase = null
  features.on('updates:state', (state) => {
    const phase = `${state.phase}:${state.next ?? ''}`
    if (phase !== menuPhase) { menuPhase = phase; buildMenu() }
  })
  try {
    await connectHost()
  } catch (error) {
    console.error(error)
  }
  createWindow()
  features.emit('ready')
})

app.on('window-all-closed', () => {
  // Sessions stay in the host when the window closes (RFC 0009), unless the person turned that off.
  const done = settings.get().keepSessionsRunning ? Promise.resolve() : host.request({ t: 'shutdown' }).catch(() => {})
  done.finally(() => {
    if (process.platform !== 'darwin') app.quit()
  })
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
