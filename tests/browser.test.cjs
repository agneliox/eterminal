// Web pages in a terminal pane, in the real window (RFC 0016), against a small site on this computer.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { openWindow, sleep, skip } = require('./window.cjs')
const { labelCodes } = require('../electron/lib/browse.cjs')

const repo = path.join(__dirname, '..')
const PAGES = {
  '/': '<title>Front</title><body style="background:#fff"><h1>Front page</h1><p>apple, apple and apple</p><a id="next" href="/two">two</a> <a id="blank" href="/two" target="_blank">new window</a> <a id="mail" href="mailto:a@example.com">mail</a> <a id="file" href="/file.zip">file</a><input id="box"></body>',
  '/two': '<title>Second</title><h1>Second page</h1>',
  // 0 link, 1 button, 2 field, 3 a button inside a component, 4 a drawn checkbox; the others cannot be used from here
  '/links': `<title>Links</title><style>a, button, input, label { display: inline-block; margin: 14px }</style><body style="background:#fff"><h1>Links</h1>
    <a id="next" href="/two">Second page</a> <button id="count">Count</button> <input id="box" placeholder="Name"> <x-part></x-part>
    <input type="checkbox" id="tick" style="position:absolute;opacity:0;pointer-events:none;width:0;height:0"><label for="tick">Agree</label>
    <a href="/hidden" style="display:none">hidden</a><button disabled>Off</button>
    <div style="position:relative;height:60px"><a href="/under" style="position:absolute;top:0;left:0">under</a><div style="position:absolute;inset:0;background:#eee">cover</div></div>
    <div style="height:3000px"></div><a id="far" href="/two">far below</a>
    <script nonce="n">window.log = []; document.querySelector('#count').addEventListener('click', (e) => log.push(['count', e.isTrusted, navigator.userActivation.isActive]))
    customElements.define('x-part', class extends HTMLElement { connectedCallback() { const b = document.createElement('button'); b.textContent = 'Inside'; b.onclick = () => log.push('inside'); this.attachShadow({ mode: 'open' }).append(b) } })
    addEventListener('keydown', (e) => log.push('key ' + e.key))</script></body>`,
  '/article': `<!doctype html><html lang="pt"><title>How pipes work</title><body style="background:#fff;font-family:serif"><nav><a href="/">Home</a> <a href="/two">Other</a></nav>
    <article><h1>How pipes work</h1><p class="byline" rel="author">Ana Example</p>
    ${Array.from({ length: 6 }, (_, i) => `<p id="p${i}" onclick="window.bad = 1" style="color:red">Paragraph ${i} explains, with enough words to be an article, that a pipe joins the output of one program to the input of the next one, so that both run at the same time.</p>`).join('')}
    <h2 id="more">Using them</h2><p>See <a id="go" href="/two">the second page</a>, <a href="#p0">the start</a> or <a href="javascript:window.bad=2">this</a>. Run <code>ls</code> first:</p>
    <pre><code>ls -la | sort -k5 -n | tail -3</code></pre><table><tr><th>Sign</th><th>Meaning</th></tr><tr><td>|</td><td>joins two programs</td></tr></table>
    <blockquote>Write programs that do one thing well.</blockquote>
    <img src="/picture.svg" alt="a pipe" width="120" height="40"><img src="/seen.gif" width="1" height="1"><iframe src="/two"></iframe><script>window.ran = 1</script></article>
    <form><input id="kept"></form><div style="height:2000px"></div></body></html>`,
}

PAGES['/endless'] = `${PAGES['/article']}<img src="/never">`

async function withWindow(body, settings = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eloterm-pages-'))
  const agents = []
  const asked = []
  const site = http.createServer((request, response) => {
    agents.push(request.headers['user-agent'])
    if (request.url === '/file.zip') return response.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment' }).end('zip')
    if (request.url === '/picture.svg') return response.writeHead(200, { 'content-type': 'image/svg+xml' }).end('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="teal"/></svg>')
    if (request.url === '/never') return // as some advertisements do
    asked.push(request.url)
    if (request.url === '/links') response.setHeader('content-security-policy', "default-src 'none'; script-src 'nonce-n'; style-src 'unsafe-inline'; require-trusted-types-for 'script'")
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
    w, url, agents, asked, bar, root,
    address: `${bar}?.querySelector('[aria-label=Address]').value`,
    notice: (text) => w.waitFor(`[...document.querySelectorAll('.banner')].some((b) => b.textContent.includes(${JSON.stringify(text)}))`, `the notice "${text}"`),
    // a key pressed while the page has the focus, as Electron receives it
    press: async (keyCode, modifiers = [], where = url) => {
      const page = `electron.webContents.getAllWebContents().find((c) => c.getURL().startsWith('${where}'))`
      await until(() => w.main(`Boolean(${page})`), `a page at ${where}`)
      await w.main(`const page = ${page}; page.focus(); for (const type of ['keyDown', 'keyUp']) page.sendInputEvent({ type, keyCode: '${keyCode}', modifiers: ${JSON.stringify(modifiers)} })`)
    },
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
    // another address, typed from the page
    openNext: async (address) => {
      await t.press('L', ['control'])
      await w.waitFor(`document.activeElement?.getAttribute('aria-label') === 'Address'`, 'the address, from the page')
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

// runs in the reader view, whose own JavaScript is off
const inReader = (w, expression) => w.main(`electron.webContents.getAllWebContents().find((c) => c.getURL().startsWith('data:')).executeJavaScriptInIsolatedWorld(1016, [{ code: ${JSON.stringify(expression)} }])`)
const views = (w) => w.main('electron.webContents.getAllWebContents().length')
const until = async (ask, what) => {
  for (let i = 0; i < 50; i++) {
    if (await ask()) return
    await sleep(100)
  }
  assert.fail(`timed out: ${what}`)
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

tool('links are followed from the keyboard', async ({ w, url, bar, open, openNext, at, press, closePage, notice }) => {
  const { waitFor, key, webPage, shot, size } = w
  const labelled = `${bar}?.textContent.includes('Type a label')`
  const code = (i, count = 5) => labelCodes(count)[i].toUpperCase()
  await open(`${url}/links`)
  await at(`${url}/links`)
  let page = await webPage(url)
  const log = () => page.evaluate('JSON.stringify(log.splice(0))')
  await press('J', ['control'])
  await waitFor(labelled, 'the bar says what to do')
  await page.shot('labels')
  await shot('labels-bar')
  // a letter of no label does nothing, and the page hears none of these keys
  await press('Q')
  await press(code(1))
  await waitFor(`!(${labelled})`, 'the labels gone')
  await until(async () => await page.evaluate('log.length') > 0, 'the button clicked')
  assert.equal(await log(), '[["count",true,true]]', 'as the person\'s own click')
  await press('J', ['control'])
  await waitFor(labelled, 'labels again')
  await press(code(3))
  await until(async () => await page.evaluate(`log.includes('inside')`), 'a button inside a component')
  await press('J', ['control'])
  await waitFor(labelled, 'labels again')
  await press(code(4))
  await until(() => page.evaluate(`document.querySelector('#tick').checked`), 'the drawn checkbox')
  await log()
  await press('J', ['control'])
  await waitFor(labelled, 'labels again')
  await press('Escape')
  await waitFor(`!(${labelled})`, 'Escape ends them')
  assert.equal(await page.evaluate('document.documentElement.lastElementChild.localName'), 'body', 'nothing left in the page')
  assert.equal(await log(), '[]')
  // a field: what comes next is typed in it
  await press('J', ['control'])
  await waitFor(labelled, 'labels again')
  await press(code(2))
  await until(async () => await page.evaluate('document.activeElement.id') === 'box', 'the field has the focus')
  // further down, only what is on screen there
  await page.evaluate('scrollTo(0, 1500)')
  await press('J', ['control'])
  await notice('nothing to follow')
  await page.evaluate('scrollTo(0, 99999)')
  await press('J', ['control'])
  await waitFor(labelled, 'labels at the end')
  await size(700)
  await press(code(0, 1))
  await at(`${url}/two`)
  await size(1280)
  // from the palette
  await openNext(`${url}/links`)
  await at(`${url}/links`)
  await press('K', ['control', 'shift'])
  await waitFor(`Boolean(document.querySelector('.palette'))`, 'the palette')
  await w.type('Label the links')
  await key('Enter')
  await waitFor(labelled, 'labels from the palette')
  await press(code(0))
  await at(`${url}/two`)
  page.close()
  await closePage()
})

tool('an article is read in the terminal\'s font and colours', async ({ w, url, bar, asked, open, openNext, at, press, closePage, notice, fits }) => {
  const { evaluate, waitFor, click, button, webPage, shot } = w
  const reading = `${bar}?.querySelector('[aria-label="Reader view"]').getAttribute('aria-pressed') === 'true'`
  await open(`${url}/two`)
  await at(`${url}/two`)
  await press('F9')
  await notice('There is no article on this page')
  assert.equal(await evaluate(reading), false)
  await openNext(`${url}/article`)
  await at(`${url}/article`)
  const page = await webPage(url)
  await page.evaluate(`document.querySelector('#kept').value = 'typed'; scrollTo(0, 120)`)
  const before = asked.length
  await click(button('Reader view'))
  await waitFor(reading, 'the reader')
  const reader = await webPage('data:')
  await reader.shot('reader')
  await shot('reader-bar')
  const text = await inReader(w, 'document.body.innerText')
  assert.match(text, /^How pipes work\n/)
  assert.match(text, /Paragraph 5 explains/)
  assert.match(text, /sort -k5/)
  assert.doesNotMatch(text, /Home|ran = 1/)
  const look = await evaluate(`(() => { const s = getComputedStyle(document.querySelector('.xterm-rows')); return { font: s.fontFamily, size: s.fontSize } })()`)
  const worn = await inReader(w, `(() => { const s = getComputedStyle(document.documentElement); return { font: s.fontFamily, size: s.fontSize, paper: s.backgroundColor, lang: document.documentElement.lang, title: document.title } })()`)
  assert.equal(worn.size, look.size)
  assert.equal(worn.font.replace(/["']/g, ''), look.font.replace(/["']/g, ''))
  assert.equal(worn.paper, process.env.WINDOW_THEME === 'light' ? 'rgb(255, 255, 255)' : 'rgb(17, 21, 22)')
  assert.equal(worn.lang, 'pt')
  // nothing of the page's own comes along, and nothing is asked of the site but its picture
  assert.equal(await inReader(w, `document.querySelectorAll('script, iframe, form, [onclick], [style]:not(html), [href^="javascript"], [src*="seen"]').length`), 0)
  assert.deepEqual(asked.slice(before), [])
  await until(() => inReader(w, `document.querySelector('img').naturalWidth > 0`), 'the picture')
  // labels work here too; a link to the same page stays in the reader, another one opens the full page
  await press('J', ['control'], 'data:')
  await waitFor(`${bar}?.textContent.includes('Type a label')`, 'labels in the reader')
  await reader.shot('reader-labels')
  await press(labelCodes(2)[1].toUpperCase(), [], 'data:')
  await until(async () => Math.abs(await inReader(w, `document.querySelector('#p0').getBoundingClientRect().top`)) < 2, 'the start of the article')
  // it follows a split and a dialog like the page does
  await press('D', ['control', 'shift'], 'data:')
  await waitFor(`document.querySelectorAll('.pane-slot').length === 2`, 'a terminal beside it')
  await until(async () => Math.abs(await inReader(w, 'innerWidth') - await evaluate(`${bar}.querySelector('.browser-view').clientWidth`)) <= 1, 'the reader fits the narrower pane')
  assert.equal(await inReader(w, 'document.documentElement.scrollWidth <= innerWidth'), true, 'nothing overflows')
  await reader.shot('reader-narrow')
  await shot('reader-split')
  // the page comes back as it was left
  await click(button('Reader view'))
  await waitFor(`!(${reading})`, 'the full page')
  await until(async () => await views(w) === 2, 'the reader gone')
  await fits(page)
  assert.equal(await page.evaluate(`document.querySelector('#kept').value + (scrollY > 0) + window.bad`), 'typedtrueundefined')
  await press('F9')
  await waitFor(reading, 'the reader, from the keyboard')
  await inReader(w, `document.querySelector('a[href$="/two"]').click()`)
  await at(`${url}/two`)
  assert.equal(await evaluate(reading), false, 'a link opens the full page')
  reader.close()
  page.close()
  await closePage()
  await until(async () => await views(w) === 1, 'nothing left running')
})

tool('labels and the reader do not wait for a page that never finishes loading', async ({ w, url, bar, open, press }) => {
  await open(`${url}/endless`)
  const page = await w.webPage(`${url}/endless`)
  await until(() => page.evaluate(`document.readyState === 'interactive'`), 'the page, still loading')
  await press('J', ['control'])
  await w.waitFor(`${bar}?.textContent.includes('Type a label')`, 'the labels')
  await press('Escape')
  await press('F9')
  await w.waitFor(`${bar}?.querySelector('[aria-label="Reader view"]').getAttribute('aria-pressed') === 'true'`, 'the reader')
  assert.equal(await page.evaluate('document.readyState'), 'interactive')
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
  const only = new RegExp(process.env.WINDOW_ONLY || '') // part of a name, to run some of them
  await Promise.all(cases.filter(([name]) => only.test(name)).map(([name, body, settings]) => t.test(name, () => withWindow(body, settings))))
})
