// Rules for web pages in a pane (RFC 0016): addresses, keys and errors.
const test = require('node:test')
const assert = require('node:assert/strict')
const { toAddress, isWebUrl, pageShortcut, labelCodes, labelKey, safeLook, failure, plainUserAgent } = require('../electron/lib/browse.cjs')

test('what is typed becomes an address', () => {
  for (const [typed, url] of [
    ['example.com', 'https://example.com/'],
    [' docs.example.com/a?b=c#d ', 'https://docs.example.com/a?b=c#d'],
    ['http://example.com', 'http://example.com/'],
    ['localhost', 'http://localhost/'],
    ['localhost:3000/app', 'http://localhost:3000/app'],
    ['devbox:8080', 'http://devbox:8080/'],
    ['127.0.0.1:5173', 'http://127.0.0.1:5173/'],
    ['http://0.0.0.0:8000/', 'http://localhost:8000/'],
    ['0.0.0.0:8000', 'http://localhost:8000/'],
    ['[::1]:3000', 'http://[::1]:3000/'],
    ['printer.local', 'http://printer.local/'],
    ['example.com:8443', 'http://example.com:8443/'],
  ]) assert.equal(toAddress(typed), url, typed)
})

test('words are searched, unless only an address will do', () => {
  assert.equal(toAddress('tar extract one file'), 'https://duckduckgo.com/?q=tar%20extract%20one%20file')
  assert.equal(toAddress('error: cannot find module'), 'https://duckduckgo.com/?q=error%3A%20cannot%20find%20module')
  assert.equal(toAddress('ripgrep'), 'https://duckduckgo.com/?q=ripgrep')
  assert.throws(() => toAddress('ripgrep', { search: false }), /not a web address/)
  assert.throws(() => toAddress('  '), /Type an address/)
})

test('only http and https open', () => {
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'chrome://gpu', 'about:blank', 'eloterm://x', 'view-source:example.com', 'mailto:someone']) {
    assert.throws(() => toAddress(bad), /only web addresses/, bad)
    assert.equal(isWebUrl(bad), false, bad)
  }
  assert.throws(() => toAddress('https://'), /not complete/)
  assert.equal(isWebUrl('https://example.com'), true)
  assert.equal(isWebUrl(undefined), false)
})

test('keys in a page: Eloterm\'s, the page tools, and the rest for the page', () => {
  const press = (key, mods = {}, mac = false) => pageShortcut({ type: 'keyDown', key, ...mods }, mac)
  const both = { control: true, shift: true }
  assert.deepEqual(press('T', both), { window: 'new-tab' })
  assert.deepEqual(press('K', both), { window: 'palette' })
  assert.deepEqual(press('L', both), { page: 'address' })
  assert.deepEqual(press('Tab', { control: true }), { window: 'next-tab' })
  assert.deepEqual(press('w', { control: true }), { page: 'close' })
  assert.deepEqual(press('ArrowLeft', { alt: true }), { page: 'back' })
  assert.deepEqual(press('F5'), { page: 'reload' })
  assert.deepEqual(press('l', { meta: true }, true), { page: 'address' })
  assert.equal(press('ArrowLeft', { alt: true }, true), null, 'moves by a word on a Mac')
  for (const [key, mods] of [['c', { control: true }], ['a', {}], ['Escape', {}], ['Enter', {}], ['f', { alt: true }]]) assert.equal(press(key, mods), null, key)
  assert.equal(pageShortcut({ type: 'keyUp', key: 'F5' }), null)
})

test('labels are short, all different, and none starts another', () => {
  assert.deepEqual(labelCodes(0), [])
  for (const [count, longest] of [[1, 1], [14, 1], [15, 2], [196, 2], [600, 3]]) {
    const codes = labelCodes(count)
    assert.equal(new Set(codes).size, count)
    assert.equal(Math.max(...codes.map((c) => c.length)), longest, `${count} labels`)
    assert.ok(!codes.some((a) => codes.some((b) => a !== b && b.startsWith(a))), `${count}: the last letter is enough`)
  }
})

test('keys while labels show', () => {
  assert.deepEqual(pageShortcut({ type: 'keyDown', key: 'j', control: true }, false), { page: 'labels' })
  assert.deepEqual(pageShortcut({ type: 'keyDown', key: 'F9' }), { page: 'reader' })
  assert.deepEqual(labelKey({ key: 'S', code: 'KeyS' }), { letter: 's' })
  assert.deepEqual(labelKey({ key: 'ы', code: 'KeyS' }), { letter: 's' }, 'a Russian keyboard')
  assert.equal(labelKey({ key: 'q', code: 'KeyQ' }), 'wait', 'not a letter of any label')
  assert.equal(labelKey({ key: 'Shift' }), 'wait')
  assert.equal(labelKey({ key: 'Backspace' }), 'undo')
  assert.equal(labelKey({ key: 'Escape' }), 'cancel')
  assert.equal(labelKey({ key: 't', control: true }), 'leave')
  assert.equal(labelKey({ key: 'F5' }), 'leave')
})

test('only plain colours, sizes and font names reach a page', () => {
  const look = safeLook({ background: '#000000', text: 'red; } body { display: none', font: '"A B", monospace', size: 15, leading: 99, dark: true })
  assert.equal(look.background, '#000000')
  assert.equal(look.text, safeLook().text)
  assert.equal(look.font, '"A B", monospace')
  assert.equal(look.size, 15)
  assert.equal(look.leading, safeLook().leading)
  for (const font of ['x; } * {', 'url(http://a)', '"open', 7]) assert.equal(safeLook({ font }).font, 'monospace', String(font))
  assert.equal(safeLook(null).dark, false)
})

test('the reader and the labels read well in every scheme', async () => {
  const { pageLook, contrast, SCHEMES, LOOKS } = require('../src/theme.ts')
  const type = { fontFamily: 'Fira Code', fontSize: 14, lineHeight: 1.2 }
  for (const [scheme, dark] of [...SCHEMES.flatMap((s) => [[s.id, true], [s.id, false]]), ...LOOKS.map((l) => [`look:${l.id}`, l.dark])]) {
    const look = pageLook({ ...type, scheme }, dark)
    const own = contrast(look.text, look.background)
    assert.ok(contrast(look.quiet, look.background) >= Math.min(own, 4.5), `${scheme}: quiet text`)
    assert.ok(contrast(look.link, look.background) >= Math.min(own, 4.5), `${scheme}: links`)
    assert.ok(contrast(look.labelText, look.label) >= 4.5, `${scheme}: labels`)
    assert.equal(look.dark, dark, scheme)
    assert.deepEqual(safeLook(look), look, `${scheme}: nothing of it is refused`)
  }
})

test('a failed page says why', () => {
  assert.match(failure(-102, 'ERR_CONNECTION_REFUSED', 'http://localhost:3000/'), /Nothing answers at localhost:3000/)
  assert.match(failure(-202, 'ERR_CERT_AUTHORITY_INVALID', 'https://a.test/'), /certificate of a\.test/)
  assert.match(failure(-999, 'ERR_ODD', 'https://a.test/'), /a\.test could not be opened \(ERR_ODD\)/)
})

test('sites see Chrome, not Eloterm', () => {
  assert.equal(
    plainUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) eloterm/0.1.16 Chrome/150.0.1.2 Electron/45.8.2 Safari/537.36'),
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.1.2 Safari/537.36',
  )
})
