// Rules for web pages in a pane (RFC 0016), apart from Electron so they can be tested: what an address means, which keys
// Eloterm takes before the page does, and why a page could not be opened.

const SEARCH = 'https://duckduckgo.com/?q='
const LOCAL = /^(localhost|[^/]*\.localhost|[^/]*\.local|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/i

const isWebUrl = (url) => {
  try {
    return ['http:', 'https:'].includes(new URL(String(url)).protocol)
  } catch {
    return false
  }
}

// What was typed, as an address to open. Words that are not one are searched for, unless `search` is off.
function toAddress(typed, { search = true } = {}) {
  const text = String(typed ?? '').trim()
  if (!text) throw new Error('Type an address first.')
  if (/^https?:\/\//i.test(text)) {
    if (!isWebUrl(text)) throw new Error('That address is not complete.')
    return local(new URL(text))
  }
  if (!/\s/.test(text)) {
    const [, host, port] = /^(\[[^\]]*\]|[^/?#:@]+)(?::(\d+))?(?=$|[/?#])/.exec(text) ?? []
    if (host) {
      const named = LOCAL.test(host) || Boolean(port)
      const url = `${named ? 'http' : 'https'}://${text}`
      if ((named || /\.[a-z][a-z0-9-]+\.?$/i.test(host)) && isWebUrl(url)) return local(new URL(url))
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      throw new Error('Eloterm opens only web addresses (http and https).')
    }
  }
  if (!search) throw new Error(`"${text.slice(0, 80)}" is not a web address.`)
  return SEARCH + encodeURIComponent(text)
}

// 0.0.0.0 is what servers print for "every address of this machine"; it is not a place to go to.
function local(url) {
  if (url.hostname === '0.0.0.0') url.hostname = 'localhost'
  return url.href
}

// Eloterm's own shortcuts, as in a terminal (src/components/TerminalPane.tsx), and the page's.
const WINDOW_KEYS = { t: 'new-tab', w: 'close-tab', d: 'split-right', e: 'split-down', b: 'toggle-panel', a: 'assistant', g: 'changes', p: 'new-private-tab', o: 'workspaces', k: 'palette', x: 'extensions', y: 'type-in-all', pageup: 'move-tab-left', pagedown: 'move-tab-right' }
const PAGE_KEYS = { l: 'address', f: 'find', c: 'copy', v: 'paste', r: 'reload' }

// { window: action } or { page: action } for a key pressed in a page; null leaves it to the page.
function pageShortcut({ type, key, control, shift, alt, meta }, mac = process.platform === 'darwin') {
  if (type !== 'keyDown') return null
  const name = String(key).toLowerCase()
  if (control && shift && !alt && !meta) {
    if (WINDOW_KEYS[name]) return { window: WINDOW_KEYS[name] }
    if (PAGE_KEYS[name]) return { page: PAGE_KEYS[name] }
  }
  if (control && name === 'tab') return { window: shift ? 'previous-tab' : 'next-tab' }
  const main = mac ? meta && !control : control && !meta
  if (main && !shift && !alt) {
    if (name === ',') return { window: 'settings' }
    const action = { l: 'address', f: 'find', r: 'reload', w: 'close' }[name]
    if (action) return { page: action }
  }
  if (!control && !meta && !shift) {
    if (name === 'f5') return { page: 'reload' }
    if (name === 'f6') return { page: 'address' }
    if (alt && !mac && name === 'arrowleft') return { page: 'back' }
    if (alt && !mac && name === 'arrowright') return { page: 'forward' }
  }
  return null
}

// Chromium's error in plain words.
function failure(code, description, url) {
  let host = url
  try { host = new URL(url).host } catch { /* shown as it is */ }
  if (code <= -200 && code > -300) return `The certificate of ${host} is not trusted, so the connection may not be private.`
  const known = {
    '-102': `Nothing answers at ${host}. Is the server running?`,
    '-105': `There is no site named ${host}, or the name could not be looked up.`,
    '-106': 'This computer is not connected to the internet.',
    '-109': `${host} cannot be reached from this computer.`,
    '-118': `${host} took too long to answer.`,
    '-7': `${host} took too long to answer.`,
    '-310': `${host} keeps sending the page somewhere else.`,
    '-324': `${host} closed the connection without sending a page.`,
  }[String(code)]
  return known ?? `${host} could not be opened (${description || code}).`
}

// Chrome's own name and version, without the app's and Electron's.
const plainUserAgent = (agent) => agent.replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[\w.-]+\/[\w.-]+(?= |$)/g, '')

module.exports = { toAddress, isWebUrl, pageShortcut, failure, plainUserAgent }
