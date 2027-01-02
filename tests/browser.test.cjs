// Web pages in a terminal pane, in the real window (RFC 0016), against a small site on this computer.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { openWindow, sleep, skip } = require('./window.cjs')

const repo = path.join(__dirname, '..')
const PAGES = {
  '/': '<title>Front</title><body style="background:#fff"><h1>Front page</h1><p>apple, apple and apple</p><a id="next" href="/two">two</a> <a id="blank" href="/two" target="_blank">new window</a> <a id="mail" href="mailto:a@example.com">mail</a> <a id="file" href="/file.zip">file</a><input id="box"></body>',
  '/two': '<title>Second</title><h1>Second page</h1>',
}

async function withWindow(body, settings = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eloterm-pages-'))
  const agents = []
  const site = http.createServer((request, response) => {
    agents.push(request.headers['user-agent'])
    if (request.url === '/file.zip') return response.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment' }).end('zip')
    const page = PAGES[request.url]
    response.writeHead(page ? 200 : 404, { 'content-type': 'text/html', 'set-cookie': 'seen=yes; Max-Age=3600' }).end(page ?? 'nothing')
  })
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${site.address().port}`
  const bin = path.join(root, 'bin')
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, 'eloterm'), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec '${require('electron')}' '${path.join(repo, 'cli', 'eloterm.cjs')}' "$@"\n`, { mode: 0o755 })
  const w = await openWindow(root, { settings: { theme: process.env.WINDOW_THEME || 'dark', ...settings }, env: { PATH: `${bin}:${process.env.PATH}` }, inspect: true })
  const bar = `document.querySelector('.tab-panes:not([hidden]) .browser-pane')`
  const t = {
    w, url, agents, bar, root,
    address: `${bar}?.querySelector('[aria-label=Address]').value`,
    notice: (text) => w.waitFor(`[...document.querySelectorAll('.banner')].some((b) => b.textContent.includes(${JSON.stringify(text)}))`, `the notice "${text}"`),
    // a key pressed while the page has the focus, as Electron receives it
    press: (keyCode, modifiers = []) => w.main(`const page = electron.webContents.getAllWebContents().find((c) => c.getURL().startsWith('${url}')); page.focus(); for (const type of ['keyDown', 'keyUp']) page.sendInputEvent({ type, keyCode: '${keyCode}', modifiers: ${JSON.stringify(modifiers)} })`),
    closePage: async () => {
      await w.click(`${bar}.querySelector('[aria-label="Close page"]')`, 'Close page')
      await w.waitFor(`!${bar} && Boolean(document.activeElement?.closest('.terminal-host'))`, 'the terminal, with the focus')
    },
    open: async (address) => {
      await w.key('l', ['ctrl', 'shift'])
      await w.waitFor(`document.activeElement?.getAttribute('aria-label') === 'Address'`, 'the address ready to type')
      await w.type(address)
      await w.key('Enter')
    },
    at: (address) => w.waitFor(`${bar}?.querySelector('[aria-label=Address]').value === ${JSON.stringify(address)} && !${bar}.querySelector('[aria-label="Stop loading"]')`, `the page ${address}`),
    // the page fills the box the window drew for it
    fits: async (page) => {
      const box = await w.evaluate(`(() => { const r = ${bar}.querySelector('.browser-view').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] })()`)
      let size
      for (let i = 0; i < 30; i++) {
        size = JSON.parse(await page.evaluate('JSON.stringify([innerWidth, innerHeight, document.visibilityState])'))
        if (Math.abs(size[0] - box[0]) <= 1 && Math.abs(size[1] - box[1]) <= 1 && size[2] === 'visible') return
        await sleep(100)
      }
      assert.deepEqual(size, [...box, 'visible'])
    },
  }
  try {
    await body(t)
    assert.deepEqual(w.errors, [], 'no errors in the window')
  } catch (error) {
    await w.shot('failed').catch(() => {})
    throw error
  } finally {
    await w.close()
    site.closeAllConnections()
    site.close()
    if (process.env.KEEP_SHOTS) console.log(root)
    else fs.rmSync(root, { recursive: true, force: true })
  }
}

const cases = []
const tool = (name, body, settings) => cases.push([name, body, settings])

tool('a page opens over its terminal, and closing it brings the terminal back', async ({ w, url, bar, address, open, at, fits, agents, press, closePage }) => {
  const { evaluate, waitFor, click, button, key, type, run, rows, webPage, shot } = w
  await run('echo before; sleep 2; echo after-$((40+2))')
  await key('l', ['ctrl', 'shift'])
  await waitFor(`${bar}?.textContent.includes('searched with DuckDuckGo')`, 'the empty page says what to type')
  await shot('empty')
  await open(url)
  await at(`${url}/`)
  const page = await webPage(url)
  await fits(page)
  await page.shot('page')
  await shot('window')
  assert.equal(await page.evaluate(`typeof window.eloterm + typeof require + typeof process`), 'undefinedundefinedundefined', 'no way to reach Eloterm')
  assert.match(agents[0], /Chrome\//)
  assert.doesNotMatch(agents[0], /eloterm|Electron/i)
  // links, back and forward; a link for a new window stays in the pane
  await page.evaluate(`document.querySelector('#next').click()`, true)
  await at(`${url}/two`)
  await click(button('Back'))
  await at(`${url}/`)
  await click(button('Forward'))
  await at(`${url}/two`)
  await click(button('Back'))
  await at(`${url}/`)
  await page.evaluate(`document.querySelector('#blank').click()`, true)
  await at(`${url}/two`)
  await click(button('Back'))
  await at(`${url}/`)
  // find
  await click(button('Find in page'))
  await type('apple')
  await waitFor(`/1 of 3/.test(${bar}.textContent)`, 'three matches')
  await key('Enter')
  await waitFor(`/2 of 3/.test(${bar}.textContent)`, 'the next match')
  await key('Escape')
  await waitFor(`!${bar}.querySelector('.browser-find')`, 'find closed')
  // an address that is not a web page
  await press('L', ['control'])
  await waitFor(`document.activeElement?.getAttribute('aria-label') === 'Address'`, 'the address, from the page')
  await type('file:///etc/passwd')
  await key('Enter')
  await waitFor(`${bar}.textContent.includes('only web addresses')`, 'refused')
  await key('Escape')
  assert.equal(await evaluate(address), `${url}/`)
  await closePage()
  await waitFor(`${rows}.includes('after-42')`, 'what the shell did meanwhile')
  await run('echo typed-again')
  await waitFor(`/\\ntyped-again/.test(${rows})`, 'the shell answers')
  page.close()
})

tool('a page steps aside for dialogs, follows splits and tabs, and ends with its terminal', async ({ w, url, bar, open, at, fits, press }) => {
  const { evaluate, waitFor, key, webPage, click, shot, size } = w
  await open(url)
  await at(`${url}/`)
  const page = await webPage(url)
  await fits(page)
  const state = (is) => async (what) => {
    for (let i = 0; i < 40; i++) {
      if (await page.evaluate('document.visibilityState') === is) return
      await sleep(100)
    }
    assert.fail(`the page is not ${is}: ${what}`)
  }
  const hidden = state('hidden')
  await press('K', ['control', 'shift'])
  await waitFor(`Boolean(document.querySelector('.palette'))`, 'the palette')
  await hidden('under the palette')
  await waitFor(`Boolean(${bar}.querySelector('.browser-view img')?.naturalWidth)`, 'a picture of the page in its place')
  await shot('covered')
  await key('Escape')
  await fits(page)
  await waitFor(`!${bar}.querySelector('.browser-view img')`, 'the picture gone')
  await press('D', ['control', 'shift'])
  await waitFor(`document.querySelectorAll('.pane-slot').length === 2`, 'a terminal beside it')
  await fits(page)
  await shot('split')
  await size(760)
  await fits(page)
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.browser-bar')].every((e) => e.scrollWidth <= e.clientWidth)`), true, 'nothing overflows')
  await shot('narrow')
  await size(1280)
  await key('t', ['ctrl', 'shift'])
  await waitFor(`document.querySelectorAll('[role=tab]').length === 2`, 'a second tab')
  await hidden('another tab is shown')
  await click(`document.querySelectorAll('[role=tab]')[0]`, 'the first tab')
  await fits(page)
  await press('W', ['control'])
  await waitFor(`!document.querySelector('.browser-pane')`, 'Ctrl+W closes the page')
  // a page ends with its terminal
  const pane = (await w.host({ t: 'list' })).map((s) => s.id)[0]
  await evaluate(`window.eloterm.browser.open('${pane}', '${url}/two')`)
  await waitFor(`Boolean(document.querySelector('.browser-pane'))`, 'a page again')
  await w.host({ t: 'kill', id: pane })
  await waitFor(`!document.querySelector('.browser-pane')`, 'the page closed')
  let left
  for (let i = 0; i < 20 && left !== 1; i++) {
    left = await w.main('electron.webContents.getAllWebContents().length')
    await sleep(100)
  }
  assert.equal(left, 1, 'nothing of it left running')
  page.close()
})

tool('a page gets no permissions, no downloads and no other programs', async ({ w, url, open, at, notice }) => {
  await open(url)
  await at(`${url}/`)
  const page = await w.webPage(url)
  assert.equal(await page.evaluate(`new Promise((done) => navigator.geolocation.getCurrentPosition(() => done('given'), (e) => done(e.code)))`), 1)
  await notice('asked for your location')
  assert.equal(await page.evaluate(`navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'given', (e) => e.name)`), 'NotAllowedError')
  assert.equal(await page.evaluate(`Notification.permission`), 'denied')
  assert.notEqual(await page.evaluate(`navigator.clipboard.readText().then(() => 'given', (e) => e.name)`, true), 'given')
  await page.evaluate(`document.querySelector('#file').click()`, true)
  await notice('Downloads are not available')
  await page.evaluate(`document.querySelector('#mail').click()`, true)
  await page.evaluate(`location.href = 'file:///etc/passwd'`)
  await sleep(300)
  assert.equal(await page.evaluate('location.href'), `${url}/`)
  page.close()
})

tool('a page that cannot open says why, and can be tried again', async ({ w, bar, open }) => {
  const { waitFor, click, button, shot } = w
  const site = http.createServer((_request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Up</title>up'))
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
  const { port } = site.address()
  await new Promise((resolve) => site.close(resolve))
  await open(`localhost:${port}`)
  await waitFor(`${bar}?.querySelector('[role=alert]')?.textContent.includes('Nothing answers at localhost:${port}')`, 'the reason')
  await shot('error')
  const again = http.createServer((_request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Up</title>up'))
  await new Promise((resolve) => again.listen(port, resolve))
  await click(button('Try again'))
  await waitFor(`${bar}.getAttribute('aria-label') === 'Up'`, 'the page, once the server runs')
  again.closeAllConnections()
  again.close()
})

tool('eloterm browse opens a page in the pane it is typed in; printed text does not', async ({ w, url, bar, at, closePage, notice }) => {
  const { run, waitFor, key, evaluate, rows } = w
  await key('d', ['ctrl', 'shift'])
  await waitFor(`document.querySelectorAll('.pane-slot').length === 2`, 'two panes')
  await sleep(600)
  const where = await evaluate(`document.querySelector('.tab-panes:not([hidden]) .pane-slot').style.left`) // where run() types
  await run(`printf '\\033]8;;${url}/\\007${url}/\\033]8;;\\007\\n'; eloterm browse file:///etc/passwd`)
  await waitFor(`${rows}.includes('only web addresses')`, 'another kind of address refused')
  assert.equal(await evaluate(`Boolean(document.querySelector('.browser-pane'))`), false, 'output opened nothing')
  await run(`eloterm browse ${url.slice(7)}/two`)
  await at(`${url}/two`)
  assert.equal(await evaluate(`${bar}.closest('.pane-slot').style.left`), where, 'in the same pane')
  // what is put on the line of a covered terminal would run out of sight
  await w.click(w.button('Put command on the line'), 'a recent command')
  await notice('A web page covers this terminal')
  await closePage()
  await waitFor(`${rows}.includes('Opened ${url}/two in Eloterm.')`, 'the command says what it did')
})

tool('links open where the person chose; a private terminal keeps nothing; cookies can be cleared', async ({ w, url, open, at, bar, closePage, press }) => {
  const { evaluate, waitFor, key, click, button, shot, webPage, rows, run } = w
  await run(`echo ${url}/two`)
  await waitFor(`${rows}.includes('\\n${url}/two')`, 'the link')
  // a real click on the printed link
  const spot = await evaluate(`(() => { const row = [...document.querySelectorAll('.xterm-rows > div')].find((r) => r.textContent.trim() === '${url}/two'); const r = row.getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 } })()`)
  for (const type of ['mouseMoved', 'mouseMoved', 'mousePressed', 'mouseReleased']) {
    await w.send('Input.dispatchMouseEvent', { type, x: spot.x + (type === 'mouseMoved' ? 1 : 0), y: spot.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 })
    await sleep(150)
  }
  await at(`${url}/two`)
  const kept = await webPage(url)
  assert.equal(await kept.evaluate('document.cookie'), 'seen=yes')
  kept.close()
  await closePage()
  await key('p', ['ctrl', 'shift'])
  await waitFor(`document.querySelectorAll('[role=tab]').length === 2 && Boolean(document.activeElement?.closest('.terminal-host'))`, 'a private terminal')
  await open(`${url}/two`)
  await at(`${url}/two`)
  await waitFor(`${bar}.textContent.includes('Private')`, 'marked as private')
  await shot('private')
  const hidden = await webPage(url)
  await hidden.evaluate(`document.cookie = 'secret=1'`)
  await closePage()
  await open(`${url}/`)
  await at(`${url}/`)
  const fresh = await webPage(url)
  assert.doesNotMatch(await fresh.evaluate('document.cookie'), /secret/, 'nothing kept after closing')
  fresh.close()
  await press(',', ['control'])
  await waitFor(`document.body.textContent.includes('A clicked link opens in')`, 'the settings')
  await evaluate(`${button('Clear cookies and site data')}.scrollIntoView({ block: 'center' })`)
  await shot('settings')
  await click(button('Clear cookies and site data'))
  await waitFor(`document.body.textContent.includes('Cleared.')`, 'cleared')
}, { browser: { links: 'eloterm' } })

test('web pages in a pane, as a person uses them', { skip: skip || (process.platform !== 'linux' ? 'uses bash and /proc' : false), concurrency: 3, timeout: 110000 }, async (t) => {
  await Promise.all(cases.map(([name, body, settings]) => t.test(name, () => withWindow(body, settings))))
})
