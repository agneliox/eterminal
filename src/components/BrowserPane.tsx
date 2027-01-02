// A web page over a terminal pane (RFC 0016). The page itself is drawn by the main process on top of the window, at the
// place measured here; this draws the bar, the find row, errors, and a still picture while something covers the page.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, ChevronUp, Columns2, ExternalLink, RotateCw, Search, Square, X } from 'lucide-react'
import { eloterm, errorText } from '../bus'
import type { PageRect, WebPage } from '../types'

export type PageHandle = { address: () => void; find: () => void; focus: () => void }

type Props = {
  pane: string
  page: WebPage
  found: { count: number; at: number } | null
  focused: boolean
  visible: boolean // its tab is the one shown
  covered: boolean // a dialog, a menu or a drag is over the panes
  onFocus: () => void
  onClose: () => void
  onMenu: (x: number, y: number) => void
  registerPage: (pane: string, handle: PageHandle | null) => void
}

const LOCAL = /^(localhost|.*\.localhost|127\..*|\[::1\])$/
function notEncrypted(url: string) {
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === 'http:' && !LOCAL.test(hostname)
  } catch {
    return false
  }
}

export function BrowserPane({ pane, page, found, focused, visible, covered, onFocus, onClose, onMenu, registerPage }: Props) {
  const { browser } = eloterm()!
  const box = useRef<HTMLElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const address = useRef<HTMLInputElement>(null)
  const findInput = useRef<HTMLInputElement>(null)
  const placed = useRef<PageRect | null>(null)
  const [draft, setDraft] = useState<string | null>(null) // the address while it is being typed
  const [wrong, setWrong] = useState<string | null>(null)
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [still, setStill] = useState<string | null>(null)
  const empty = !page.url
  const onScreen = visible && !covered && !empty && !page.error

  const place = useCallback(() => {
    const r = view.current?.getBoundingClientRect()
    if (!r?.width || !r.height) return
    const rect = { x: r.left, y: r.top, width: r.width, height: r.height }
    const before = placed.current
    if (before && before.x === rect.x && before.y === rect.y && before.width === rect.width && before.height === rect.height) return
    placed.current = rect
    browser.place(pane, rect).then(() => setStill(null)).catch(() => {})
  }, [browser, pane])

  // measured after every change in the window: a banner, a panel or another pane can move the page without resizing it;
  // what it sets changes nothing it reads
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (onScreen) place()
    else if (placed.current) {
      placed.current = null
      if (visible && covered && !page.error) browser.still(pane).then(setStill).catch(() => {})
      else browser.place(pane, null).catch(() => {})
    }
  })
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => { if (placed.current) place() })
    observer.observe(view.current!)
    return () => {
      observer.disconnect()
      placed.current = null
      browser.place(pane, null).catch(() => {})
    }
  }, [browser, pane, place])

  const typeAddress = useCallback(() => {
    address.current?.focus()
    address.current?.select()
  }, [])
  const find = useCallback(() => {
    setFinding(true)
    setTimeout(() => findInput.current?.select(), 0)
  }, [])
  const toPage = useCallback(() => {
    if (empty || page.error) address.current?.focus()
    else browser.act(pane, 'focus').catch(() => {})
  }, [browser, pane, empty, page.error])
  useEffect(() => {
    registerPage(pane, { address: typeAddress, find, focus: toPage })
    return () => registerPage(pane, null)
  }, [registerPage, pane, typeAddress, find, toPage])

  const focusPage = useRef(toPage)
  useEffect(() => { focusPage.current = toPage })
  useEffect(() => {
    // not when the person clicked in the bar: the focus is where they want it
    if (focused && !box.current?.contains(document.activeElement)) focusPage.current()
  }, [focused])

  const go = () => {
    setWrong(null)
    browser.open(pane, draft ?? page.url).then(() => {
      setDraft(null)
      address.current?.blur()
      return browser.act(pane, 'focus')
    }).catch((e) => setWrong(errorText(e)))
  }
  const closeFind = () => {
    setFinding(false)
    browser.act(pane, 'find-end').catch(() => {})
    toPage()
  }
  const act = (action: 'back' | 'forward' | 'reload' | 'stop' | 'external' | 'labels' | 'reader') => browser.act(pane, action).catch(() => {})

  return (
    <section
      ref={box}
      className={focused ? 'pane browser-pane focused' : 'pane browser-pane'}
      aria-label={page.title || 'Web page'}
      onMouseDown={onFocus}
      onKeyDown={(e) => {
        const main = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey
        const key = e.key.toLowerCase()
        const run = main && key === 'l' ? typeAddress
          : main && key === 'f' ? find
            : main && key === 'w' ? onClose
              : main && key === 'j' ? () => act('labels')
                : key === 'f9' ? () => act('reader')
                  : (main && key === 'r') || key === 'f5' ? () => act('reload')
                    : e.altKey && key === 'arrowleft' ? () => act('back')
                      : e.altKey && key === 'arrowright' ? () => act('forward') : null
        if (!run) return
        e.preventDefault()
        run()
      }}
    >
      <form className="browser-bar" onSubmit={(e) => { e.preventDefault(); go() }} onContextMenu={(e) => { if (e.target instanceof HTMLInputElement) return; e.preventDefault(); onFocus(); onMenu(e.clientX, e.clientY) }}>
        <button type="button" className="pane-action" disabled={!page.canBack} onClick={() => act('back')} aria-label="Back" title="Back (Alt+Left)"><ArrowLeft size={14} /></button>
        <button type="button" className="pane-action wide-only" disabled={!page.canForward} onClick={() => act('forward')} aria-label="Forward" title="Forward (Alt+Right)"><ArrowRight size={14} /></button>
        {page.loading
          ? <button type="button" className="pane-action wide-only" onClick={() => act('stop')} aria-label="Stop loading" title="Stop loading"><Square size={12} /></button>
          : <button type="button" className="pane-action wide-only" disabled={empty} onClick={() => act('reload')} aria-label="Reload" title="Reload (Ctrl+R)"><RotateCw size={13} /></button>}
        <input
          ref={address}
          className="browser-address"
          aria-label="Address"
          placeholder="Address or search"
          spellCheck={false}
          autoCapitalize="off"
          autoFocus={empty}
          value={draft ?? page.url}
          title={page.title || undefined}
          onFocus={(e) => e.target.select()}
          onChange={(e) => { setDraft(e.target.value); setWrong(null) }}
          onBlur={() => { if (!empty && !wrong) setDraft(null) }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.preventDefault()
            if (empty) return onClose()
            setDraft(null)
            setWrong(null)
            toPage()
          }}
        />
        {page.labels
          ? <span className="browser-note" role="status">Type a label, or Escape</span>
          : page.loading && <span className="browser-note" role="status">Loading</span>}
        {page.private && <span className="browser-note wide-only" title="Nothing from this page is kept">Private</span>}
        {notEncrypted(page.url) && <span className="browser-note warning wide-only" title="Others on the network could read or change this page">Not encrypted</span>}
        <button type="button" className={page.reader ? 'pane-action wide-only on' : 'pane-action wide-only'} disabled={empty || Boolean(page.error)} onClick={() => act('reader')} aria-label="Reader view" aria-pressed={page.reader} title={page.reader ? 'Back to the full page (F9)' : 'Reader view: the article alone (F9)'}><BookOpen size={13} /></button>
        <button type="button" className="pane-action wide-only" disabled={empty || Boolean(page.error)} onClick={find} aria-label="Find in page" title="Find in page (Ctrl+F)"><Search size={13} /></button>
        <button type="button" className="pane-action wide-only" disabled={empty} onClick={() => act('external')} aria-label="Open in system browser" title="Open in system browser"><ExternalLink size={13} /></button>
        <button type="button" className="pane-action wide-only" onClick={(e) => { onFocus(); const r = e.currentTarget.getBoundingClientRect(); onMenu(r.left, r.bottom + 2) }} aria-label="Split and move" title="Split and move (right-click the bar too)"><Columns2 size={14} /></button>
        <button type="button" className="pane-action" onClick={onClose} aria-label="Close page" title="Close page and show the terminal (Ctrl+W)"><X size={14} /></button>
      </form>
      {finding && (
        <form className="browser-find" onSubmit={(e) => { e.preventDefault(); browser.find(pane, query, { next: true }).catch(() => {}) }}>
          <input
            ref={findInput}
            autoFocus
            className="browser-address"
            aria-label="Find in page"
            placeholder="Find in page"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (e.target.value) browser.find(pane, e.target.value).catch(() => {})
              else browser.act(pane, 'find-end').catch(() => {})
            }}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeFind() } }}
          />
          <span className="browser-note" role="status">{query && found ? (found.count ? `${found.at} of ${found.count}` : 'Not found') : ''}</span>
          <button type="button" className="pane-action" disabled={!query} onClick={() => browser.find(pane, query, { forward: false, next: true }).catch(() => {})} aria-label="Previous match" title="Previous match"><ChevronUp size={14} /></button>
          <button type="submit" className="pane-action" disabled={!query} aria-label="Next match" title="Next match (Enter)"><ChevronDown size={14} /></button>
          <button type="button" className="pane-action" onClick={closeFind} aria-label="Close find" title="Close find (Escape)"><X size={14} /></button>
        </form>
      )}
      {wrong && <p className="browser-wrong" role="alert">{wrong}</p>}
      <div className="browser-view" ref={view}>
        {page.error ? (
          <div className="browser-message" role="alert">
            <p>{page.error}</p>
            <div className="row-actions">
              <button className="text-button primary" onClick={() => act('reload')}>Try again</button>
              <button className="text-button" onClick={() => act('external')}>Open in system browser</button>
            </div>
          </div>
        ) : empty ? (
          <div className="browser-message">
            <p>Type an address, such as <code>localhost:3000</code> or <code>example.com</code>. Other words are searched with DuckDuckGo.</p>
            <p>In a page, <kbd>Ctrl+J</kbd> puts letters on every link: type them to follow one. <kbd>F9</kbd> shows an article alone, in your terminal's font.</p>
            <p>The terminal keeps running under the page. Close the page to get back to it.</p>
          </div>
        ) : still && <img src={still} alt="" width="100%" height="100%" />}
      </div>
    </section>
  )
}
