// Web pages in a terminal pane (RFC 0016). Each page is a view of its own, drawn over the window at the place the window
// gives it: a sandboxed process with no preload, so nothing in it can reach Eloterm. The window draws the bar around it
// and is told about changes through `browser:event`.
const { toAddress, isWebUrl, pageShortcut, labelCodes, labelKey, safeLook, failure, plainUserAgent } = require('../lib/browse.cjs')
const scripts = require('../lib/page-scripts.cjs')

const KEPT = 'persist:eloterm-pages'
// a page may put text on the clipboard after a click; everything else a site can ask for is refused
const LONGEST = 8_000_000 // characters of HTML the reader takes
const ALLOWED = new Set(['clipboard-sanitized-write'])
const ASKED = { media: 'the camera or microphone', geolocation: 'your location', notifications: 'to show notifications', 'clipboard-read': 'to read the clipboard', 'display-capture': 'to record the screen', midi: 'MIDI devices', hid: 'a device', serial: 'a device', usb: 'a device' }

function register({ ipcMain, send, getWindow, getSessions, settings }) {
  const { WebContentsView, Menu, session, shell, clipboard } = require('electron')
  const pages = new Map() // pane (session id) -> page
  const ready = new WeakSet() // storages already locked down
  const watched = new WeakSet() // windows whose end closes the pages
  let memory = 0
  let look = safeLook()

  const tell = (pane, page) => send('browser:event', { type: 'state', pane, page: page && { url: page.url, title: page.title, loading: page.loading, error: page.error, canBack: page.canBack, canForward: page.canForward, private: page.private, reader: Boolean(page.reader), labels: Boolean(page.labels) } })
  const note = (text) => send('browser:event', { type: 'notice', text })
  const paneOf = (contents) => [...pages].find(([, p]) => p.view?.webContents === contents)?.[0]
  const shown = (page) => page.reader ?? page.view // what the person sees: the reader, or the page itself

  // The answer of a script of ours in a page, run in a world of its own, apart from the page's scripts. It goes through
  // Chromium's debugging protocol because Electron's executeJavaScript waits until everything has loaded, which
  // advertisements can put off for ever. A page that is stuck does not keep anyone waiting.
  async function run(contents, expression) {
    const { debugger: protocol } = contents
    if (!protocol.isAttached()) protocol.attach('1.3')
    const { frameTree } = await protocol.sendCommand('Page.getFrameTree')
    const { executionContextId } = await protocol.sendCommand('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'eloterm' })
    const { result, exceptionDetails } = await protocol.sendCommand('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  const ask = (view, code) => {
    let timer
    const late = new Promise((_resolve, reject) => { timer = setTimeout(reject, 4000, new Error('late')) })
    return Promise.race([run(view.webContents, code), late]).finally(() => clearTimeout(timer))
  }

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
    wire(pane, page, view)
    let readable // a timer, below
    const only = (details) => { if (!isWebUrl(details.url)) details.preventDefault() }
    contents.on('will-navigate', only)
    contents.on('will-redirect', only)
    contents.setWindowOpenHandler(({ url }) => {
      if (isWebUrl(url)) load(pane, page, url)
      return { action: 'deny' }
    })
    contents.on('did-start-navigation', (details) => { if (details.isMainFrame && !details.isSameDocument && isWebUrl(details.url)) { clearTimeout(readable); endReader(pane, page); endLabels(pane, page); changed({ url: details.url, loading: true, error: null }) } })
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
  }

  // What a page and its reader view have in common: the focus, keys, find and the right-click menu.
  function wire(pane, page, view) {
    const window = getWindow()
    const contents = view.webContents
    contents.on('focus', () => send('browser:event', { type: 'focus', pane }))
    contents.on('found-in-page', (_event, result) => { if (result.finalUpdate) send('browser:event', { type: 'found', pane, count: result.matches, at: result.activeMatchOrdinal }) })
    contents.on('blur', () => { if (page.labels?.view === view) endLabels(pane, page) })
    contents.on('before-input-event', (event, input) => {
      if (page.labels?.view === view && input.type === 'keyDown') {
        const meaning = labelKey(input)
        if (meaning === 'leave') endLabels(pane, page)
        else {
          event.preventDefault()
          return typeLabel(pane, page, meaning)
        }
      }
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
    contents.on('input-event', (_event, input) => {
      if (input.type === 'mouseDown') endLabels(pane, page)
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
        { type: 'separator' },
        { label: 'Label Links', accelerator: 'CmdOrCtrl+J', registerAccelerator: false, click: () => act(pane, 'labels') },
        { label: 'Reader View', type: 'checkbox', checked: Boolean(page.reader), accelerator: 'F9', registerAccelerator: false, click: () => act(pane, 'reader') },
      ]).popup({ window })
    })
  }

  // ---- link labels: every link, button and field on screen gets letters; typing them clicks it ----

  async function startLabels(pane, page) {
    if (page.labels) return endLabels(pane, page)
    const view = shown(page)
    if (!view || page.error) return
    const labels = { view, codes: null, typed: '' }
    page.labels = labels
    view.webContents.focus()
    try {
      const count = Number(await ask(view, scripts.labels('find')))
      if (page.labels !== labels) return
      if (!count) {
        endLabels(pane, page)
        return note('There is nothing to follow on this part of the page.')
      }
      const codes = labelCodes(Math.min(count, 1000))
      await ask(view, scripts.labels('draw', codes, look))
      if (page.labels !== labels) return wipe(view)
      labels.codes = codes
      tell(pane, page)
      if (labels.typed) typeLabel(pane, page, 'wait')
    } catch {
      if (page.labels !== labels) return
      endLabels(pane, page)
      note('The links cannot be labelled while the page is still loading. Try again in a moment.')
    }
  }

  const wipe = (view) => { if (!view.webContents.isDestroyed()) ask(view, scripts.labels('end')).catch(() => {}) }

  function endLabels(pane, page) {
    const { labels } = page
    if (!labels) return
    page.labels = null
    wipe(labels.view)
    if (pages.get(pane) === page) tell(pane, page)
  }

  function typeLabel(pane, page, meaning) {
    const { labels } = page
    if (meaning === 'cancel') return endLabels(pane, page)
    if (meaning === 'undo') labels.typed = labels.typed.slice(0, -1)
    else if (meaning.letter) labels.typed += meaning.letter
    if (!labels.codes) return // not drawn yet; what was typed counts once they are
    // letters that lead to no label are left out
    while (labels.typed && !labels.codes.some((code) => code.startsWith(labels.typed))) labels.typed = labels.typed.slice(0, -1)
    if (labels.codes.includes(labels.typed)) return void follow(pane, page, labels)
    ask(labels.view, scripts.labels('narrow', labels.typed)).catch(() => {})
  }

  // A click of the mouse at the place of the label, so the site cannot tell it from the person's own.
  async function follow(pane, page, { view, typed }) {
    page.labels = null
    tell(pane, page)
    const at = await ask(view, scripts.labels('pick', typed)).catch(() => null)
    if (shown(page) !== view || view.webContents.isDestroyed() || !Number.isFinite(at?.x) || !Number.isFinite(at?.y)) return
    const zoom = view.webContents.getZoomFactor()
    const where = { x: Math.round(at.x * zoom), y: Math.round(at.y * zoom), button: 'left', clickCount: 1 }
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) view.webContents.sendInputEvent({ type, ...where })
  }

  // ---- reader view: the article alone, in a page of its own with JavaScript off; the full page waits behind it ----

  async function startReader(pane, page) {
    if (!page.view || page.error) return
    const job = {}
    page.reading = job
    const live = () => pages.get(pane) === page && page.reading === job
    let view = null
    let problem = null
    try {
      // half a page would give half an article
      const html = await ask(page.view, `document.readyState === 'loading' ? null : document.documentElement.outerHTML`)
      if (!live()) return
      if (html === null) throw new Error('loading')
      if (typeof html !== 'string' || html.length > LONGEST) problem = 'This page is too long for the reader view.'
      else {
        view = new WebContentsView({ webPreferences: { session: page.view.webContents.session, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, javascript: false } })
        view.setVisible(false)
        getWindow().contentView.addChildView(view)
        await view.webContents.loadURL(scripts.READER_PAGE)
        const found = live() && await ask(view, scripts.article(html, page.view.webContents.getURL(), look))
        if (live() && found !== true) problem = 'There is no article on this page, so the reader view has nothing to show.'
      }
    } catch {
      problem = 'The reader view could not read this page. If it is still loading, try again in a moment.'
    }
    if (!live() || problem) {
      if (view) drop(view)
      if (live()) {
        page.reading = null
        note(problem)
      }
      return
    }
    page.reading = null
    endLabels(pane, page)
    const focused = page.view.webContents.isFocused()
    const leave = (event, url) => {
      event?.preventDefault()
      if (!isWebUrl(url)) return
      endReader(pane, page)
      load(pane, page, url)
    }
    view.webContents.on('will-navigate', (details) => leave(details, details.url))
    view.webContents.setWindowOpenHandler(({ url }) => {
      leave(null, url)
      return { action: 'deny' }
    })
    view.webContents.on('render-process-gone', () => endReader(pane, page))
    wire(pane, page, view)
    page.reader = view
    show(page)
    if (focused) view.webContents.focus()
    tell(pane, page)
  }

  function drop(view) {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close()
  }

  // Back to the full page, as it was left.
  function endReader(pane, page) {
    page.reading = null
    const view = page.reader
    if (!view) return
    endLabels(pane, page)
    const focused = !view.webContents.isDestroyed() && view.webContents.isFocused()
    page.reader = null
    show(page)
    if (focused) page.view.webContents.focus()
    drop(view)
    if (pages.get(pane) === page) tell(pane, page)
  }

  function load(pane, page, url) {
    endReader(pane, page)
    Object.assign(page, { url, loading: true, error: null })
    tell(pane, page)
    page.view.webContents.loadURL(url).catch(() => {}) // did-fail-load says why
  }

  function open(pane, typed) {
    if (!pane.startsWith('remote:') && !getSessions().some((s) => s.id === pane)) throw new Error('That terminal is no longer open.')
    const url = typed ? toAddress(typed) : null
    let page = pages.get(pane)
    if (!page) {
      page = { view: null, url: '', title: '', loading: false, error: null, canBack: false, canForward: false, turn: 0, bounds: null, reader: null, reading: null, labels: null, private: Boolean(getSessions().find((s) => s.id === pane)?.private) }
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
    page.labels = null
    if (page.view) {
      const window = getWindow()
      if (window && !window.isDestroyed() && shown(page).webContents.isFocused()) window.webContents.focus()
      if (page.reader) drop(page.reader)
      drop(page.view)
    }
    tell(pane, null)
  }

  // Where the page goes in the window, in the window's own pixels; null takes it off the screen.
  function place(pane, rect) {
    const page = pages.get(pane)
    if (!page?.view) return
    page.turn += 1
    if (!rect) return hide(pane, page)
    const zoom = getWindow().webContents.getZoomFactor()
    const px = (n) => Math.max(0, Math.round((Number(n) || 0) * zoom))
    page.bounds = { x: px(rect.x), y: px(rect.y), width: px(rect.width), height: px(rect.height) }
    show(page)
  }

  // Puts what the person should see at the page's place, if it has one now.
  function show(page) {
    if (!page.bounds) return
    const view = shown(page)
    view.setBounds(page.bounds)
    view.setVisible(true)
    if (page.reader) page.view.setVisible(false)
  }

  function hide(pane, page) {
    endLabels(pane, page)
    page.bounds = null
    const view = shown(page)
    if (view.webContents.isFocused()) getWindow()?.webContents.focus()
    view.setVisible(false)
  }

  // A page is drawn above everything in the window, so while a dialog is open the window shows a picture of it instead.
  async function still(pane) {
    const page = pages.get(pane)
    if (!page?.view) return null
    const turn = ++page.turn
    const { webContents } = shown(page)
    if (webContents.isFocused()) getWindow()?.webContents.focus()
    const picture = await Promise.race([webContents.capturePage().catch(() => null), new Promise((resolve) => setTimeout(resolve, 200, null))])
    if (page.turn !== turn || pages.get(pane) !== page) return null
    hide(pane, page)
    return picture && !picture.isEmpty() ? `data:image/jpeg;base64,${picture.toJPEG(85).toString('base64')}` : null
  }

  function act(pane, action) {
    const page = pages.get(pane)
    if (!page) return
    if (action === 'external') {
      if (isWebUrl(page.url)) return shell.openExternal(page.url)
      return
    }
    if (!page.view) return
    if (action === 'labels') return void startLabels(pane, page)
    if (action === 'reader') return page.reader || page.reading ? endReader(pane, page) : void startReader(pane, page)
    if (['back', 'forward', 'reload'].includes(action)) endReader(pane, page)
    const contents = shown(page).webContents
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
    const page = pages.get(String(pane))
    const contents = page?.view && shown(page).webContents
    if (contents && text) contents.findInPage(String(text).slice(0, 1000), { forward, findNext: !next })
  })
  ipcMain.handle('browser:look', (_event, given) => {
    look = safeLook(given)
    for (const { reader } of pages.values()) if (reader) ask(reader, scripts.wear(look)).catch(() => {})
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
