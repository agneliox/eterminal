// What Eloterm runs inside a web page (RFC 0016): link labels, and the reader view's own page. Each function is sent as
// text to an isolated world, where the page's scripts cannot reach it, so it can use nothing from this file.
const fs = require('node:fs')

// Finds what can be clicked or typed in on screen and draws a label on each. It never clicks: it answers with the place,
// and the main process clicks there, as the person's mouse would.
function labelTools() {
  const WANTED = 'a[href], area[href], button, input:not([type=hidden]), select, textarea, summary, [contenteditable=""], [contenteditable=true], [onclick], [role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=checkbox], [role=radio], [role=switch], [role=combobox], [role=treeitem]'
  const MOST = 600
  let host = null
  let items = [] // { el, chip }

  // where on screen the element answers to a click; null when it is hidden, outside the window or under something else
  const spot = (el) => {
    for (const r of el.getClientRects()) {
      const left = Math.max(r.left, 0)
      const top = Math.max(r.top, 0)
      const right = Math.min(r.right, innerWidth)
      const bottom = Math.min(r.bottom, innerHeight)
      if (right - left < 3 || bottom - top < 3) continue
      const y = (top + bottom) / 2
      for (const x of [(left + right) / 2, left + Math.min(6, (right - left) / 2)]) {
        const hit = el.getRootNode().elementFromPoint(x, y)
        if (hit && el.contains(hit)) return { x, y, left, top }
      }
    }
    return null
  }
  const collect = (root, list) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) collect(el.shadowRoot, list)
      if (list.length >= MOST) return
      if (!el.matches(WANTED) || el.matches(':disabled, [aria-disabled=true]') || el.parentElement?.closest('a[href], button')) continue
      // a checkbox drawn by the site is often an invisible one with a visible label
      const target = spot(el) ? el : [...el.labels ?? []].find(spot)
      if (target && !list.some((item) => item.el === target)) list.push({ el: target })
    }
  }
  const place = () => {
    for (const { el, chip } of items) {
      const at = spot(el)
      chip.style.visibility = at ? 'visible' : 'hidden'
      // a little above and to the left, so the first letters under it can still be read
      if (at) chip.style.transform = `translate(${Math.round(Math.max(0, Math.min(at.left - 12, innerWidth - 34)))}px, ${Math.round(Math.max(0, Math.min(at.top - 9, innerHeight - 18)))}px)`
    }
  }
  const end = () => {
    removeEventListener('scroll', place, true)
    removeEventListener('resize', place, true)
    host?.remove()
    host = null
    items = []
  }
  return {
    end,
    find() {
      end()
      collect(document, items)
      return items.length
    },
    draw(codes, look) {
      host = document.createElement('div')
      host.setAttribute('aria-hidden', 'true')
      const set = { all: 'initial', display: 'block', position: 'fixed', inset: '0', width: '100%', height: '100%', margin: '0', border: '0', padding: '0', overflow: 'hidden', background: 'transparent', 'pointer-events': 'none', 'z-index': '2147483647' }
      for (const [name, value] of Object.entries(set)) host.style.setProperty(name, value, 'important')
      const root = host.attachShadow({ mode: 'closed' })
      // a style sheet made here works on pages whose rules refuse added styles
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(`div { position: absolute; left: 0; top: 0; padding: 0 4px; font: 700 12px/16px ${look.font}; text-transform: uppercase; color: ${look.labelText}; background: ${look.label}; border: 1px solid ${look.labelText}; border-radius: 3px; }`)
      root.adoptedStyleSheets = [sheet]
      items.length = Math.min(items.length, codes.length)
      items.forEach((item, i) => {
        item.code = codes[i]
        item.chip = document.createElement('div')
        item.chip.textContent = codes[i]
        root.append(item.chip)
      })
      document.documentElement.append(host)
      // above a dialog the page has open
      host.popover = 'manual'
      host.showPopover()
      place()
      addEventListener('scroll', place, true)
      addEventListener('resize', place, true)
    },
    // only the labels that start with what was typed stay, with the letters still to type
    narrow(typed) {
      for (const { code, chip } of items) {
        chip.style.display = code.startsWith(typed) ? '' : 'none'
        chip.textContent = code.slice(typed.length)
      }
    },
    pick(code) {
      const at = spot(items.find((item) => item.code === code).el)
      end()
      return at && { x: at.x, y: at.y }
    },
  }
}

// Runs in the reader's empty page, which has JavaScript off and may load nothing but pictures. Finds the article in the
// page's HTML and builds it again from a short list of elements and attributes, so nothing else of the page comes along.
// False when there is no article.
/* global Readability */
function showArticle(html, url, look) {
  const KEEP = new Set('p,h1,h2,h3,h4,h5,h6,ul,ol,li,dl,dt,dd,blockquote,pre,code,kbd,samp,var,em,strong,b,i,u,s,del,ins,mark,small,sub,sup,br,hr,a,img,figure,figcaption,table,caption,thead,tbody,tfoot,tr,th,td,details,summary,time,abbr,cite,q,div'.split(','))
  const DROP = new Set('script,style,noscript,template,iframe,object,embed,video,audio,canvas,svg,math,form,input,button,select,textarea,link,meta,base'.split(','))
  const NUMBERS = { img: ['width', 'height'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'], ol: ['start'], li: ['value'] }

  const page = new DOMParser().parseFromString(html, 'text/html')
  const resolve = (address, from) => { try { return new URL(address, from) } catch { return null } }
  const base = resolve(page.querySelector('base[href]')?.getAttribute('href') ?? '', url) ?? new URL(url)
  const { lang, dir } = page.documentElement

  const article = new Readability(page, { maxElemsToParse: 50000, serializer: (el) => el }).parse()
  if (!article?.content) return false
  const length = (text) => text.replace(/\s+/g, ' ').trim().length
  const all = length(article.content.textContent)
  const links = [...article.content.querySelectorAll('a')].reduce((n, a) => n + length(a.textContent), 0)
  // a few words, or mostly links: a front page, a search, a form
  if (all < 300 || links > all * 0.6) return false

  const here = url.split('#')[0]
  const copy = (from, to) => {
    for (const node of from.childNodes) {
      if (node.nodeType === 3) to.append(node.data)
      if (node.nodeType !== 1) continue
      const name = node.localName
      if (DROP.has(name)) continue
      if (!KEEP.has(name)) {
        copy(node, to)
        continue
      }
      const el = document.createElement(name)
      for (const attribute of ['id', 'lang', 'dir']) if (node.getAttribute(attribute)) el.setAttribute(attribute, node.getAttribute(attribute))
      for (const attribute of NUMBERS[name] ?? []) if (/^\d{1,5}$/.test(node.getAttribute(attribute) ?? '')) el.setAttribute(attribute, node.getAttribute(attribute))
      if (name === 'a') {
        if (!el.id && node.getAttribute('name')) el.id = node.getAttribute('name')
        const target = node.hasAttribute('href') ? resolve(node.getAttribute('href'), base) : null
        if (target && /^https?:$/.test(target.protocol)) el.href = target.hash && target.href.split('#')[0] === here ? target.hash : target.href
      }
      if (name === 'img') {
        const src = resolve(node.getAttribute('src') || (node.getAttribute('srcset') ?? '').trim().split(/[\s,]/)[0] || 'none:', base)
        const tiny = ['width', 'height'].some((side) => node.hasAttribute(side) && Number(node.getAttribute(side)) <= 2) // counts visits
        if (!src || tiny || !(/^https?:$/.test(src.protocol) || /^data:image\//i.test(src.href))) continue
        el.src = src.href
        el.alt = node.getAttribute('alt') ?? ''
      }
      if (name === 'details') el.open = true
      copy(node, el)
      to.append(el)
    }
  }
  const main = document.createElement('main')
  const title = document.createElement('h1')
  title.textContent = article.title || page.title || here
  main.append(title)
  const source = [article.byline, article.siteName].map((text) => text?.replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ')
  if (source) {
    const by = document.createElement('p')
    by.className = 'source'
    by.textContent = source
    main.append(by)
  }
  copy(article.content, main)

  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`
    html { background: var(--paper); color: var(--ink); font-family: var(--font); font-size: var(--size); line-height: var(--leading); scrollbar-gutter: stable; }
    body { margin: 0; }
    main { box-sizing: border-box; max-width: calc(72ch + 48px); margin: 0 auto; padding: 28px 24px 72px; overflow-wrap: anywhere; }
    h1, h2, h3, h4, h5, h6 { margin: 1.8em 0 0.5em; line-height: 1.3; font-weight: 600; font-size: 1em; }
    h1 { margin-top: 0; font-size: 1.6em; }
    h2 { font-size: 1.3em; }
    h3 { font-size: 1.12em; }
    p, ul, ol, dl, pre, table, figure, blockquote, details { margin: 0 0 1.1em; }
    .source { color: var(--quiet); margin-bottom: 2em; }
    ul, ol { padding-left: 3ch; }
    dd, blockquote { margin-left: 3ch; }
    blockquote, figcaption { color: var(--quiet); }
    a { color: var(--link); text-underline-offset: 0.2em; }
    a:hover { text-decoration-thickness: 2px; }
    a:focus-visible, summary:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
    code, kbd, samp, pre { font-family: inherit; }
    :not(pre) > code, kbd { border: 1px solid var(--rule); border-radius: 3px; padding: 0 0.3ch; }
    pre { overflow-x: auto; overflow-wrap: normal; padding: 12px 14px; line-height: 1.45; border: 1px solid var(--rule); border-radius: 5px; }
    img { display: block; max-width: 100%; height: auto; margin-bottom: 0.8em; }
    figure { margin-left: 0; margin-right: 0; }
    table { display: block; overflow-x: auto; border-collapse: collapse; overflow-wrap: normal; }
    th, td { border: 1px solid var(--rule); padding: 4px 10px; text-align: left; vertical-align: top; }
    hr { border: 0; border-top: 1px solid var(--rule); margin: 2em 0; }
    summary { cursor: pointer; }
    mark { color: inherit; background: none; font-weight: 600; }
  `)
  document.adoptedStyleSheets = [sheet]
  document.title = title.textContent
  if (lang) document.documentElement.lang = lang
  if (dir) document.documentElement.dir = dir
  document.body.replaceChildren(main)
  // Chromium follows no link inside a page of this kind, so a jump to another part of the article is made here
  main.addEventListener('click', (event) => {
    const hash = event.target.closest('a[href^="#"]')?.getAttribute('href')
    if (!hash) return
    event.preventDefault()
    let name = hash.slice(1)
    try { name = decodeURIComponent(name) } catch { /* used as it is */ }
    document.getElementById(name)?.scrollIntoView()
  })
  globalThis.wear = (next) => {
    const set = { '--paper': next.background, '--ink': next.text, '--quiet': next.quiet, '--link': next.link, '--rule': next.rule, '--font': next.font, '--size': `${next.size}px`, '--leading': String(next.leading), 'color-scheme': next.dark ? 'dark' : 'light' }
    for (const [name, value] of Object.entries(set)) document.documentElement.style.setProperty(name, value)
  }
  globalThis.wear(look)
  return true
}

// The page the reader starts from. Its rules let it load pictures and nothing else.
const READER_PAGE = `data:text/html;charset=utf-8,${encodeURIComponent('<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src http: https: data:; form-action \'none\'; base-uri \'none\'"><meta name="viewport" content="width=device-width"><title>Reader view</title><body></body></html>')}`

const asCode = (value) => JSON.stringify(value)
const labels = (call, ...args) => `(globalThis.labels ??= (${labelTools})()).${call}(${args.map(asCode).join(', ')})`
let library = null
const article = (html, url, look) => {
  library ??= fs.readFileSync(require.resolve('@mozilla/readability/Readability.js'), 'utf8')
  return `${library}\n;(${showArticle})(${[html, url, look].map(asCode).join(', ')})`
}
const wear = (look) => `globalThis.wear(${asCode(look)})`

module.exports = { labels, article, wear, READER_PAGE }
