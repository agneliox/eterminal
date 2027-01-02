// Web pages in a terminal pane (RFC 0016). Each page is a view of its own, drawn over the window at the place the window
// gives it: a sandboxed process with no preload, so nothing in it can reach Eloterm. The window draws the bar around it
// and is told about changes through `browser:event`.
const { toAddress, isWebUrl, pageShortcut, failure, plainUserAgent } = require('../lib/browse.cjs')

const KEPT = 'persist:eloterm-pages'
// a page may put text on the clipboard after a click; everything else a site can ask for is refused
const ALLOWED = new Set(['clipboard-sanitized-write'])
const ASKED = { media: 'the camera or microphone', geolocation: 'your location', notifications: 'to show notifications', 'clipboard-read': 'to read the clipboard', 'display-capture': 'to record the screen', midi: 'MIDI devices', hid: 'a device', serial: 'a device', usb: 'a device' }

function register({ ipcMain, send, getWindow, getSessions, settings }) {
  const { WebContentsView, Menu, session, shell, clipboard } = require('electron')
  const pages = new Map() // pane (session id) -> page
  const ready = new WeakSet() // storages already locked down
  const watched = new WeakSet() // windows whose end closes the pages
  let memory = 0

  const tell = (pane, page) => send('browser:event', { type: 'state', pane, page: page && { url: page.url, title: page.title, loading: page.loading, error: page.error, canBack: page.canBack, canForward: page.canForward, private: page.private } })
  const note = (text) => send('browser:event', { type: 'notice', text })
  const paneOf = (contents) => [...pages].find(([, p]) => p.view?.webContents === contents)?.[0]

  function lockDown(storage) {
    if (ready.has(storage)) return storage
    ready.add(storage)
    storage.setUserAgent(plainUserAgent(storage.getUserAgent()))
    storage.setSpellCheckerEnabled(false) // Chromium would fetch its dictionaries from Google
    storage.setPermissionCheckHandler((_contents, permission) => ALLOWED.has(permission))
    storage.setPermissionRequestHandler((contents, permission, answer) => {
      answer(ALLOWED.has(permission))
      if (ASKED[permission] && paneOf(contents)) note(`The page asked for ${ASKED[permission]}. Eloterm refused; open it in your browser if you need that.`)
    })
    storage.setDevicePermissionHandler(() => false)
    storage.on('will-download', (event) => {
      event.preventDefault()
      note('Downloads are not available here yet. Open the page in your browser to download.')
    })
    return storage
  }

  function makeView(pane, page) {
    const window = getWindow()
    if (!window || window.isDestroyed()) throw new Error('The window is closed.')
    if (!watched.has(window)) {
      watched.add(window)
      window.once('closed', () => { for (const id of [...pages.keys()]) close(id) })
      // the window's own page started again: it knows none of these any more
      window.webContents.on('did-start-navigation', (details) => { if (details.isMainFrame && !details.isSameDocument) for (const id of [...pages.keys()]) close(id) })
    }
    const view = new WebContentsView({
      webPreferences: {
        session: lockDown(session.fromPartition(page.private ? `eloterm-private-${++memory}` : KEPT)),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        safeDialogs: true,
        autoplayPolicy: 'user-gesture-required',
      },
    })
    page.view = view
    view.setVisible(false)
    view.setBackgroundColor('#ffffff') // what pages expect behind them when they set no colour
    window.contentView.addChildView(view)
    const contents = view.webContents
    const changed = (patch = {}) => {
      if (pages.get(pane) !== page || contents.isDestroyed()) return
      Object.assign(page, patch, { canBack: contents.navigationHistory.canGoBack(), canForward: contents.navigationHistory.canGoForward() })
      tell(pane, page)
    }
    let readable // a timer, below
    const only = (details) => { if (!isWebUrl(details.url)) details.preventDefault() }
    contents.on('will-navigate', only)
    contents.on('will-redirect', only)
    contents.setWindowOpenHandler(({ url }) => {
      if (isWebUrl(url)) load(pane, page, url)
      return { action: 'deny' }
    })
    contents.on('did-start-navigation', (details) => { if (details.isMainFrame && !details.isSameDocument && isWebUrl(details.url)) { clearTimeout(readable); changed({ url: details.url, loading: true, error: null }) } })
    contents.on('did-navigate', (_event, url) => { if (isWebUrl(url)) changed({ url, title: '' }) })
    contents.on('did-navigate-in-page', (_event, url, main) => { if (main) changed({ url }) })
    contents.on('page-title-updated', (_event, title) => changed({ title: title.slice(0, 300) }))
    contents.on('did-stop-loading', () => changed({ loading: false }))
    // the page can be read from here on; advertisements may go on loading for ever, so the bar does not wait for them
    contents.on('dom-ready', () => {
      clearTimeout(readable)
      readable = setTimeout(() => { if (page.loading) changed({ loading: false }) }, 3000)
    })
    contents.on('did-fail-load', (_event, code, description, url, main) => {
      if (!main) return
      // -3: stopped, or replaced by another address; the page that was there is still there
      if (code === -3) changed({ loading: false, url: contents.getURL() || page.url })
      else changed({ loading: false, url, error: failure(code, description, url) })
    })
    contents.on('render-process-gone', (_event, details) => { if (details.reason !== 'clean-exit') changed({ loading: false, error: 'This page stopped working.' }) })
    contents.on('will-prevent-unload', (event) => event.preventDefault()) // a page cannot refuse to be left
    contents.on('select-client-certificate', (event, _url, _list, answer) => { event.preventDefault(); answer() })
    contents.on('focus', () => send('browser:event', { type: 'focus', pane }))
    contents.on('found-in-page', (_event, result) => { if (result.finalUpdate) send('browser:event', { type: 'found', pane, count: result.matches, at: result.activeMatchOrdinal }) })
    contents.on('before-input-event', (event, input) => {
      const shortcut = pageShortcut(input)
      if (!shortcut) return
      event.preventDefault()
      if (shortcut.window) {
        window.webContents.focus()
        send('menu:action', shortcut.window)
      } else if (['address', 'find', 'close'].includes(shortcut.page)) {
        window.webContents.focus()
        send('browser:event', { type: 'key', pane, action: shortcut.page })
      } else act(pane, shortcut.page)
    })
    // reading a page is using the computer, so the screensaver waits (RFC 0004)
    let last = 0
    contents.on('input-event', () => {
      if (Date.now() - last < 5000) return
      last = Date.now()
      send('browser:event', { type: 'activity', pane })
    })
    contents.on('context-menu', (_event, at) => {
      const history = contents.navigationHistory
      const link = isWebUrl(at.linkURL) ? at.linkURL : null
      Menu.buildFromTemplate([
        ...(link ? [
          { label: 'Open Link in Browser', click: () => shell.openExternal(link) },
          { label: 'Copy Link', click: () => clipboard.writeText(link) },
          { type: 'separator' },
        ] : []),
        ...(at.isEditable ? [{ label: 'Cut', enabled: at.editFlags.canCut, click: () => contents.cut() }] : []),
        { label: 'Copy', enabled: at.editFlags.canCopy, click: () => contents.copy() },
        ...(at.isEditable ? [{ label: 'Paste', enabled: at.editFlags.canPaste, click: () => contents.paste() }] : []),
        { label: 'Select All', click: () => contents.selectAll() },
        { type: 'separator' },
        { label: 'Back', enabled: history.canGoBack(), click: () => history.goBack() },
        { label: 'Forward', enabled: history.canGoForward(), click: () => history.goForward() },
        { label: 'Reload', click: () => act(pane, 'reload') },
      ]).popup({ window })
    })
  }

  function load(pane, page, url) {
    Object.assign(page, { url, loading: true, error: null })
    tell(pane, page)
    page.view.webContents.loadURL(url).catch(() => {}) // did-fail-load says why
  }

  function open(pane, typed) {
    if (!pane.startsWith('remote:') && !getSessions().some((s) => s.id === pane)) throw new Error('That terminal is no longer open.')
    const url = typed ? toAddress(typed) : null
    let page = pages.get(pane)
    if (!page) {
      page = { view: null, url: '', title: '', loading: false, error: null, canBack: false, canForward: false, turn: 0, private: Boolean(getSessions().find((s) => s.id === pane)?.private) }
      pages.set(pane, page)
    }
    if (!url) return tell(pane, page)
    if (!page.view) makeView(pane, page)
    load(pane, page, url)
  }

  function close(pane) {
    const page = pages.get(pane)
    if (!page) return
    pages.delete(pane)
    if (page.view) {
      const window = getWindow()
      if (window && !window.isDestroyed()) {
        if (page.view.webContents.isFocused()) window.webContents.focus()
        window.contentView.removeChildView(page.view)
      }
      page.view.webContents.close()
    }
    tell(pane, null)
  }

  // Where the page goes in the window, in the window's own pixels; null takes it off the screen.
  function place(pane, rect) {
    const page = pages.get(pane)
    if (!page?.view) return
    page.turn += 1
    if (!rect) return hide(page)
    const zoom = getWindow().webContents.getZoomFactor()
    const px = (n) => Math.max(0, Math.round((Number(n) || 0) * zoom))
    page.view.setBounds({ x: px(rect.x), y: px(rect.y), width: px(rect.width), height: px(rect.height) })
    page.view.setVisible(true)
  }

  function hide(page) {
    if (page.view.webContents.isFocused()) getWindow()?.webContents.focus()
    page.view.setVisible(false)
  }

  // A page is drawn above everything in the window, so while a dialog is open the window shows a picture of it instead.
  async function still(pane) {
    const page = pages.get(pane)
    if (!page?.view) return null
    const turn = ++page.turn
    if (page.view.webContents.isFocused()) getWindow()?.webContents.focus()
    const picture = await Promise.race([page.view.webContents.capturePage().catch(() => null), new Promise((resolve) => setTimeout(resolve, 200, null))])
    if (page.turn !== turn || pages.get(pane) !== page) return null
    hide(page)
    return picture && !picture.isEmpty() ? `data:image/jpeg;base64,${picture.toJPEG(85).toString('base64')}` : null
  }

  function act(pane, action) {
    const page = pages.get(pane)
    if (!page) return
    if (action === 'external') {
      if (isWebUrl(page.url)) return shell.openExternal(page.url)
      return
    }
    const contents = page.view?.webContents
    if (!contents) return
    if (action === 'back') contents.navigationHistory.goBack()
    else if (action === 'forward') contents.navigationHistory.goForward()
    else if (action === 'reload') {
      if (page.error) load(pane, page, page.url)
      else contents.reload()
    } else if (action === 'stop') contents.stop()
    else if (action === 'focus') contents.focus()
    else if (action === 'copy') contents.copy()
    else if (action === 'paste') contents.paste()
    else if (action === 'select-all') contents.selectAll()
    else if (action === 'find-end') contents.stopFindInPage('keepSelection')
  }

  ipcMain.handle('browser:open', (_event, pane, typed) => open(String(pane), typed ? String(typed).slice(0, 8000) : ''))
  ipcMain.handle('browser:close', (_event, pane) => close(String(pane)))
  ipcMain.handle('browser:place', (_event, pane, rect) => place(String(pane), rect))
  ipcMain.handle('browser:still', (_event, pane) => still(String(pane)))
  ipcMain.handle('browser:act', (_event, pane, action) => act(String(pane), String(action)))
  ipcMain.handle('browser:find', (_event, pane, text, { forward = true, next = false } = {}) => {
    const contents = pages.get(String(pane))?.view?.webContents
    if (contents && text) contents.findInPage(String(text).slice(0, 1000), { forward, findNext: !next })
  })
  ipcMain.handle('browser:clear', async () => {
    const storage = session.fromPartition(KEPT)
    await storage.clearStorageData()
    await storage.clearCache()
    await storage.clearAuthCache()
    return true
  })
  // a link clicked in a terminal, where the person chose to open links (Settings, General)
  ipcMain.handle('browser:link', (_event, pane, url) => {
    if (!isWebUrl(url)) throw new Error('Only web links can be opened.')
    if (settings.get().browser.links === 'eloterm') return open(String(pane), url)
    return shell.openExternal(url)
  })
}

module.exports = { register }
