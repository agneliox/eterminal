// Opens the real window for a test: its own folders, a memory keychain, drawn off screen on Linux so it never takes
// what the person is typing, driven through Chrome's debugging protocol. Needs `npm run build`.
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { spawn } = require('node:child_process')
const WebSocket = require('ws')

const repo = path.join(__dirname, '..')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const skip = fs.existsSync(path.join(repo, 'dist', 'index.html')) ? false : 'run npm run build first'

async function openWindow(root, { settings = {}, env: extra = {}, width = 1280, height = 800, inspect = false } = {}) {
  const home = path.join(root, 'home')
  fs.mkdirSync(home, { recursive: true })
  const dirs = { ELOTERM_CONFIG_DIR: path.join(root, 'config'), ELOTERM_DATA_DIR: path.join(root, 'data'), ELOTERM_RUNTIME_DIR: path.join(root, 'run') }
  fs.mkdirSync(dirs.ELOTERM_CONFIG_DIR, { recursive: true })
  fs.writeFileSync(path.join(dirs.ELOTERM_CONFIG_DIR, 'settings.json'), JSON.stringify({ shellIntegration: true, theme: 'dark', ...settings }))
  const env = { ...process.env, ...dirs, HOME: home, SHELL: '/bin/bash', ELOTERM_KEYCHAIN: 'memory', ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  const flags = [...(process.platform === 'linux' ? ['--ozone-platform=headless', '--ozone-override-screen-size=1400,900'] : []), '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding']
  const log = fs.openSync(path.join(root, 'app.log'), 'a')
  const app = spawn(require('electron'), [...(inspect ? ['--inspect=0'] : []), repo, '--remote-debugging-port=0', ...flags], { env, stdio: ['ignore', log, log] })
  let target
  let port
  for (let i = 0; i < 80 && !target; i++) {
    try {
      // the system picks a free port and Chromium prints it, so windows open at the same time never share one
      port = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(fs.readFileSync(path.join(root, 'app.log'), 'utf8'))[1]
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page')
    } catch {
      // not up yet
    }
    if (!target) await sleep(250)
  }
  if (!target) {
    app.kill()
    throw new Error('the window did not open')
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve) => ws.on('open', resolve))
  let id = 0
  const waiting = new Map()
  const errors = []
  ws.on('message', (raw) => {
    const m = JSON.parse(raw)
    if (m.id) waiting.get(m.id)?.(m.result)
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '))
  })
  const send = (method, params) => new Promise((resolve) => {
    const n = ++id
    waiting.set(n, (result) => { waiting.delete(n); resolve(result) })
    ws.send(JSON.stringify({ id: n, method, params }))
  })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r?.result?.value
  }
  await send('Runtime.enable')
  const size = (w, h = height) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await size(width)

  const waitFor = async (expression, what, timeout = Number(process.env.WINDOW_TIMEOUT) || 15000) => {
    const end = Date.now() + timeout
    for (;;) {
      const value = await evaluate(expression)
      if (value) return value
      if (Date.now() > end) {
        await shot('failed').catch(() => {})
        throw new Error(`timed out waiting for ${what} (${path.join(root, 'failed.png')})`)
      }
      await sleep(100)
    }
  }
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(root, `${name}.png`), Buffer.from(data, 'base64'))
  }
  // a real click in the middle of the element, so something covering it makes the test fail
  const click = async (find, what = find) => {
    await waitFor(`Boolean(${find})`, what)
    const place = () => evaluate(`(() => { const e = ${find}; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, off: Boolean(e.disabled) } })()`)
    // the panel may still be moving (a note that grew, a list that loaded): click once it has stood still
    let p = await place()
    for (let i = 0; i < 20; i++) {
      await sleep(80)
      const now = await place()
      const still = now.x === p.x && now.y === p.y
      p = now
      if (still) break
    }
    if (p.off) throw new Error(`${what} is disabled`)
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 })
  }
  const button = (text, within = 'document') => `[...${within}.querySelectorAll('button, [role=option], summary')].find((b) => b.textContent.trim() === ${JSON.stringify(text)} || b.getAttribute('aria-label') === ${JSON.stringify(text)})`
  const type = (text) => send('Input.insertText', { text })
  const MODS = { alt: 1, ctrl: 2, meta: 4, shift: 8 }
  const key = async (name, mods = []) => {
    const letter = name.length === 1
    const code = letter ? (/[a-z]/i.test(name) ? `Key${name.toUpperCase()}` : undefined) : name
    const base = { modifiers: mods.reduce((n, m) => n | MODS[m], 0), key: letter && mods.includes('shift') ? name.toUpperCase() : name, code, windowsVirtualKeyCode: letter ? name.toUpperCase().charCodeAt(0) : { Enter: 13, Escape: 27, Tab: 9, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35 }[name] }
    await send('Input.dispatchKeyEvent', { type: name === 'Enter' ? 'keyDown' : 'rawKeyDown', ...base, ...(name === 'Enter' ? { text: '\r' } : {}) })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }
  const host = (message) => evaluate(`window.eloterm.host.request(${JSON.stringify(message)})`)
  const rows = `(document.querySelector('.tab-panes:not([hidden]) .pane.focused .xterm-rows, .tab-panes:not([hidden]) .xterm-rows')?.innerText ?? '')`
  const run = async (command) => {
    await evaluate(`document.querySelector('.tab-panes:not([hidden]) .pane.focused .xterm-helper-textarea, .tab-panes:not([hidden]) .xterm-helper-textarea').focus()`)
    // after a shortcut that moved the focus away, xterm.js waits for a key to come up before it takes inserted text
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 })
    await type(command)
    await key('Enter')
  }
  await waitFor(`Boolean(document.querySelector('.xterm-screen')) && /[$#]/.test(${rows})`, 'a prompt')

  // a web page open in a pane (RFC 0016): what runs inside it, and where it is in the window
  const webPage = async (address) => {
    let found
    for (let i = 0; i < 80 && !found; i++) {
      found = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith(address))
      if (!found) await sleep(100)
    }
    if (!found) throw new Error(`no page is open at ${address}`)
    const socket = new WebSocket(found.webSocketDebuggerUrl)
    await new Promise((resolve) => socket.on('open', resolve))
    const answers = new Map()
    let n = 0
    socket.on('message', (raw) => { const m = JSON.parse(raw); answers.get(m.id)?.(m.result) })
    const ask = (method, params) => new Promise((resolve) => { answers.set(++n, resolve); socket.send(JSON.stringify({ id: n, method, params })) })
    return {
      send: ask,
      evaluate: async (expression, userGesture = false) => (await ask('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture }))?.result?.value,
      shot: async (file) => fs.writeFileSync(path.join(root, `${file}.png`), Buffer.from((await ask('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
      close: () => socket.close(),
    }
  }

  // runs in the main process (with `inspect`), for what Chrome's protocol cannot do: keys go through Electron there
  let inMain = null
  const main = async (expression) => {
    if (!inMain) {
      const address = /Debugger listening on (ws:\/\/\S+)/.exec(fs.readFileSync(path.join(root, 'app.log'), 'utf8'))[1]
      inMain = new WebSocket(address)
      await new Promise((resolve) => inMain.on('open', resolve))
    }
    const result = new Promise((resolve) => inMain.once('message', (raw) => resolve(JSON.parse(raw).result)))
    inMain.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `{ const electron = process.mainModule.require('electron'); ${expression} }`, returnByValue: true, awaitPromise: true } }))
    const r = await result
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r?.result?.value
  }

  const close = async () => {
    inMain?.close()
    ws.close()
    const gone = new Promise((resolve) => app.once('exit', resolve))
    app.kill()
    await Promise.race([gone, sleep(4000)])
    const socket = path.join(dirs.ELOTERM_RUNTIME_DIR, 'host.sock')
    if (!fs.existsSync(socket)) return
    await new Promise((resolve) => {
      const s = net.connect(socket)
      s.on('connect', () => s.write(`${JSON.stringify({ t: 'hello', rid: 1 })}\n${JSON.stringify({ t: 'shutdown', rid: 2 })}\n`))
      s.on('error', resolve)
      s.on('close', resolve)
      setTimeout(resolve, 2000)
    })
  }
  return { home, dirs, send, evaluate, waitFor, shot, click, button, type, key, host, rows, run, size, errors, webPage, main, close }
}

module.exports = { openWindow, sleep, skip }
