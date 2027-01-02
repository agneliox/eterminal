// One terminal pane: xterm.js drawing a host session (RFC 0003), with marks next to each finished
// command (RFC 0006), images, links to files and a find bar.
import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import type { IMarker } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { SerializeAddon } from '@xterm/addon-serialize'
import { ImageAddon } from '@xterm/addon-image'
import '@xterm/xterm/css/xterm.css'
import { ChevronDown, ChevronUp, Columns2, X } from 'lucide-react'
import { onHostEvent, eloterm, formatDuration } from '../bus'
import { fontStack, terminalTheme } from '../theme'
import { CommandBlocks } from '../blocks'
import type { Block } from '../blocks'
import { isReply, pastedText, typedSoFar } from '../typing'
import { isPrompt, titleFolder } from '../filelinks'
import { fileLinks } from '../filelinks-provider'
import type { FileTarget } from '../filelinks-provider'
import type { TerminalAppearance } from '../types'
import type { CommandEntry, SessionInfo } from '../types'

export type PaneHandle = {
  copy: () => void
  copyHtml: () => void
  paste: () => void
  selectAll: () => void
  clear: () => void
  selection: () => string
  find: () => void
  focus: () => void
  writeInput: (text: string) => void
  promptColumn: () => number | null // where an empty prompt of a named machine ends, when one shows
  receive: (data: string) => void // what was typed in another pane of the tab (RFC 0003)
  link: () => string | null // the web link the right-click menu was opened on
  jump: (step: -1 | 1) => boolean
  copyOutput: () => 'copied' | 'empty' | 'none'
  toggleFolds: () => 'folded' | 'shown' | 'none'
}

// The output of a marked command, for the menu on its mark (RFC 0006).
export type MarkedOutput = { copy: () => void; state: 'folded' | 'foldable' | 'short'; toggle: () => void }

type Props = {
  sessionId: string
  title: string
  dark: boolean
  appearance: TerminalAppearance
  focused: boolean
  covered: boolean // a web page is over it (RFC 0016)
  ctrlR: boolean
  onFocus: () => void
  onShortcut: (action: string) => void
  onMarkClick: (entry: CommandEntry, output: MarkedOutput, x: number, y: number) => void
  cwd: string | null
  local: boolean // its files are on this machine, so their names can be opened
  sshHost: string | null // the machine an ssh in it is connected to
  remoteShell: string | null // the same, once its shell has shell integration (RFC 0006)
  onRemotePrompt: () => void // the other machine's shell shows its prompt, for the first time in this connection
  onOpenFile: (target: FileTarget) => void
  onOpenLink: (url: string) => void
  production: string | null // the production host it is on (RFC 0003)
  onDestructive: (command: string, reason: string) => Promise<boolean>
  typingInAll: boolean
  onTyped: (data: string) => void // what the person typed here, for the other panes while typing in all
  onClose?: () => void
  // opens Split & Move for this pane at a point in the window (RFC 0003)
  onMenu: (x: number, y: number) => void
  registerHandle: (sessionId: string, handle: PaneHandle | null) => void
}

// Keys the window handles itself; everything else goes to the shell.
function appShortcut(event: KeyboardEvent, ctrlR: boolean): string | null {
  if (event.type !== 'keydown') return null
  const key = event.key.toLowerCase()
  if (event.ctrlKey && event.shiftKey) {
    const map: Record<string, string> = { t: 'new-tab', w: 'close-tab', d: 'split-right', e: 'split-down', c: 'copy', v: 'paste', f: 'find', b: 'toggle-panel', a: 'assistant', g: 'changes', p: 'new-private-tab', r: 'history', o: 'workspaces', k: 'palette', l: 'browse', y: 'type-in-all', arrowup: 'previous-command', arrowdown: 'next-command' }
    if (map[key]) return map[key]
  }
  if (event.ctrlKey && key === 'tab') return event.shiftKey ? 'previous-tab' : 'next-tab'
  if (event.ctrlKey && event.shiftKey && key === 'pageup') return 'move-tab-left'
  if (event.ctrlKey && event.shiftKey && key === 'pagedown') return 'move-tab-right'
  if (event.ctrlKey && !event.shiftKey && !event.altKey && key === 'r' && ctrlR) return 'history'
  if (event.ctrlKey && key === ',') return 'settings'
  return null
}

export function TerminalPane({ sessionId, title, dark, appearance, focused, covered, ctrlR, onFocus, onShortcut, onMarkClick, onClose, onMenu, registerHandle, cwd, local, sshHost, remoteShell, onRemotePrompt, onOpenFile, onOpenLink, production, onDestructive, typingInAll, onTyped }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const searchRef = useRef<SearchAddon | null>(null)
  const refitRef = useRef<() => void>(() => {})
  const ctrlRRef = useRef(ctrlR)
  const shortcutRef = useRef(onShortcut)
  const markRef = useRef(onMarkClick)
  const latest = useRef({ cwd, local, sshHost, remoteShell, onRemotePrompt, onOpenFile, onOpenLink, production, onDestructive, typingInAll, onTyped })
  const remoteFolder = useRef<string | null>(null) // as the other machine last reported it over this ssh
  const askedFor = useRef<string | null>(null) // the connection whose prompt was seen
  const lookForPrompt = useRef<() => void>(() => {})
  useEffect(() => {
    remoteFolder.current = null
    askedFor.current = null
    lookForPrompt.current()
  }, [sshHost])
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [readOnly, setReadOnly] = useState(false) // another device types in this session (RFC 0009)
  const [unsent, setUnsent] = useState(false) // the last thing typed did not reach the shell
  const [exited, setExited] = useState<number | null>(null)

  useEffect(() => {
    ctrlRRef.current = ctrlR
    shortcutRef.current = onShortcut
    markRef.current = onMarkClick
    latest.current = { cwd, local, sshHost, remoteShell, onRemotePrompt, onOpenFile, onOpenLink, production, onDestructive, typingInAll, onTyped }
  })

  useEffect(() => {
    const bridge = eloterm()
    const container = containerRef.current
    if (!bridge || !container) return
    const term = new Terminal({
      fontFamily: fontStack(appearance.fontFamily),
      fontSize: appearance.fontSize,
      lineHeight: appearance.lineHeight,
      cursorStyle: appearance.cursorStyle,
      cursorBlink: appearance.cursorBlink,
      allowProposedApi: true,
      scrollback: 10000,
      theme: terminalTheme(appearance.scheme, dark),
      overviewRuler: { width: 8 },
    })
    const fit = new FitAddon()
    const search = new SearchAddon()
    term.loadAddon(fit)
    term.loadAddon(search)
    let overLink: string | null = null
    let menuLink: string | null = null
    term.loadAddon(new WebLinksAddon((event, uri) => { if (event.button === 0) latest.current.onOpenLink(uri) }, { hover: (_event, uri) => { overLink = uri }, leave: () => { overLink = null } }))
    const serialize = new SerializeAddon()
    term.loadAddon(serialize)
    // images printed by programs: sixel and iTerm's protocol (RFC 0003)
    term.loadAddon(new ImageAddon({ storageLimit: 64, pixelLimit: 16777216 }))
    const blocks = new CommandBlocks(term, bridge.platform !== 'win32')
    term.open(container)
    termRef.current = term
    searchRef.current = search

    term.attachCustomKeyEventHandler((event) => {
      const action = appShortcut(event, ctrlRRef.current)
      if (action) {
        event.preventDefault()
        shortcutRef.current(action)
        return false
      }
      return true
    })

    // The right-click menu (RFC 0003): copy, paste and the rest, as in VS Code's terminal. A program that reads the mouse
    // (vim, htop) gets the click instead; Shift+right-click still opens the menu.
    const mouseForProgram = (event: MouseEvent) => term.modes.mouseTrackingMode !== 'none' && !event.shiftKey
    const onContextMenu = (event: MouseEvent) => {
      if (mouseForProgram(event)) return
      event.preventDefault()
      menuLink = overLink
      bridge.app.popupMenu('terminal', event.clientX, event.clientY, { selection: term.hasSelection(), link: Boolean(menuLink) }).catch(() => {})
    }
    // Linux: selecting copies to the primary selection and a middle click pastes it, as in other Linux terminals
    const linux = bridge.platform === 'linux'
    let selectionTimer: ReturnType<typeof setTimeout> | undefined
    const selectionChange = term.onSelectionChange(() => {
      if (!linux || !term.hasSelection()) return
      clearTimeout(selectionTimer)
      selectionTimer = setTimeout(() => { bridge.clipboard.write({ text: term.getSelection() }, true).catch(() => {}) }, 150)
    })
    const onMiddleClick = (event: MouseEvent) => {
      if (!linux || event.button !== 1 || mouseForProgram(event)) return
      event.preventDefault()
      if (event.type !== 'mousedown') return
      bridge.clipboard.readText(true).then((text) => { if (text) term.paste(text) }).catch(() => {})
      term.focus()
    }
    container.addEventListener('contextmenu', onContextMenu)
    container.addEventListener('mousedown', onMiddleClick)
    container.addEventListener('auxclick', onMiddleClick)

    let disposed = false
    // Command marks (RFC 0006). The host says how a command ended just before it sends the output holding the shell's own
    // end mark (OSC 133;D), so each result waits in `ended` until xterm.js reads that mark. The line comes from the start
    // mark (OSC 133;C), read when the cursor is just below the command. Output replayed on attach has no results.
    let running: Block | undefined
    let ssh: Block | undefined
    let folder: string | null = null // as the shell reports it, so a file name is looked up where its command ran
    let ended: CommandEntry[] = []
    let replaying = false
    const shellMarks = term.parser.registerOscHandler(133, (data) => {
      // marks of the other machine's shell, over ssh, carry a name (RFC 0006); its commands lie inside the ssh command here
      const remote = /;eloterm=[0-9a-f]+$/.test(data)
      if (remote && running && !running.remote) {
        ssh = running
        blocks.ended()
        running = undefined
      }
      if (data[0] === 'C') {
        if (remote || !latest.current.remoteShell) running = blocks.started(folder, remote)
      } else if (data[0] === 'D') {
        if (!replaying && Boolean(ended[0]?.remote) !== remote) return false // a shell there that also makes marks of its own
        const entry = replaying ? undefined : ended.shift()
        blocks.ended()
        const block = !remote && ssh ? ssh : running
        if (!remote) ssh = undefined
        if (block && entry) mark(block, entry)
        running = undefined
      }
      return false
    })
    const shellFolder = term.parser.registerOscHandler(7, (data) => {
      try {
        folder = decodeURIComponent(new URL(data).pathname)
        if (latest.current.sshHost) remoteFolder.current = folder
      } catch {
        // not a folder
      }
      return false
    })
    const titles = term.onTitleChange((text) => {
      const shown = latest.current.sshHost && titleFolder(text)
      if (shown) remoteFolder.current = shown
    })
    const links = term.registerLinkProvider(fileLinks(term, {
      enabled: () => latest.current.local,
      host: () => latest.current.sshHost,
      hostFolder: (line) => ({ at: blocks.cwdAt(line, true), now: remoteFolder.current }),
      folder: (line) => blocks.cwdAt(line) ?? latest.current.cwd,
      find: bridge.files.find,
      open: (target) => latest.current.onOpenFile(target),
      hint: (text) => { container.title = text },
      mac: bridge.platform === 'darwin',
    }))
    const send = (data: string) => {
      bridge.host.request({ t: 'input', id: sessionId, data }).then(() => setUnsent(false), () => setUnsent(true))
    }
    // The line the cursor is on, with the parts it wrapped into.
    const lineOnScreen = () => {
      const buffer = term.buffer.active
      let y = buffer.baseY + buffer.cursorY
      while (y > 0 && buffer.getLine(y)?.isWrapped) y -= 1
      let text = buffer.getLine(y)?.translateToString(false) ?? ''
      while (buffer.getLine(y + 1)?.isWrapped) text += buffer.getLine(++y)?.translateToString(false) ?? ''
      return text.trimEnd()
    }
    // On a production host, Enter waits while the line is checked, and asks when it is destructive (RFC 0003). The line is
    // read from the screen, which has what history and completion put there, and from the keys, which may not have been
    // echoed yet. Full-screen programs are left alone.
    let typed = ''
    let held: string[] | null = null
    const type = (data: string) => {
      if (held) {
        held.push(data)
        return
      }
      const pasted = pastedText(data)
      const enters = pasted === null && /[\r\n]/.test(data)
      if (!latest.current.production || term.buffer.active.type !== 'normal') {
        typed = ''
        send(data)
        return
      }
      if (!enters) {
        typed = typedSoFar(typed, pasted ?? data)
        send(data)
        return
      }
      const screen = lineOnScreen()
      const all = typedSoFar(typed, data)
      held = []
      const line = screen + data.split(/[\r\n]/)[0]
      const keys = all.split(/[\r\n]+/).filter((l) => l.trim())
      // the line on the screen has the prompt in front; when it ends with what was typed, the typed part names the command
      bridge.guard.check(keys.length && line.trimEnd().endsWith(keys[0].trim()) ? [...keys, line] : [line, ...keys])
        .catch(() => ({ command: screen, reason: 'Eloterm could not check this command' }))
        .then((found) => (found ? latest.current.onDestructive(found.command, found.reason) : true))
        .then((go) => {
          const waiting = held ?? []
          held = null
          if (!go) return // the line stays as it was, to be changed or cleared
          typed = ''
          send(data)
          for (const next of waiting) type(next)
        })
    }
    // The other machine's prompt, once the screen has been still for a moment.
    let quiet: ReturnType<typeof setTimeout> | undefined
    lookForPrompt.current = () => {
      clearTimeout(quiet)
      if (askedFor.current) return
      quiet = setTimeout(() => {
        if (disposed || replaying || !latest.current.sshHost || latest.current.remoteShell || askedFor.current) return
        if (term.buffer.active.type !== 'normal' || !isPrompt(lineOnScreen())) return
        askedFor.current = latest.current.sshHost
        latest.current.onRemotePrompt()
      }, 600)
    }
    const written = term.onWriteParsed(() => lookForPrompt.current())
    const promptColumn = () => (term.buffer.active.type === 'normal' && isPrompt(lineOnScreen()) ? term.buffer.active.cursorX : null)
    let receiving = false // typed in another pane: not sent round again
    const input = term.onData((data) => {
      // the terminal's own answers to programs are not typing; in replayed output the question is long gone
      if (isReply(data)) {
        if (!replaying) send(data)
        return
      }
      blocks.stay()
      type(data)
      if (!receiving && latest.current.typingInAll) latest.current.onTyped(data)
    })
    // In another machine's session, "local" is the person at that machine and "remote" is this window.
    const ofOtherMachine = sessionId.startsWith('remote:')
    const setControl = (kind: string | null) => setReadOnly(kind === (ofOtherMachine ? 'local' : 'remote'))

    const doFit = () => {
      if (disposed || !container.offsetWidth || !container.offsetHeight) return
      try {
        // folded lines go back first: a new width wraps them again with the rest
        if (fit.proposeDimensions()?.cols !== term.cols) blocks.withAllLines(() => fit.fit())
        else fit.fit()
        bridge.host.request({ t: 'resize', id: sessionId, cols: term.cols, rows: term.rows }).catch(() => {})
      } catch {
        // not laid out yet
      }
    }
    refitRef.current = doFit
    const observer = new ResizeObserver(() => doFit())
    observer.observe(container)

    const attach = () => bridge.host.request<{ session: SessionInfo; snapshot: string }>({ t: 'attach', id: sessionId }).then((result) => {
      if (disposed) return
      blocks.reset()
      term.reset()
      running = undefined
      ssh = undefined
      ended = []
      replaying = true
      term.write(result.snapshot, () => { replaying = false })
      setUnsent(false)
      setControl(result.session.controller?.split('-')[0] ?? null)
      doFit()
    })

    const mark = (block: Block, entry: CommandEntry) => {
      const marker: IMarker = block.start
      if (disposed || marker.isDisposed) return
      const ok = entry.exitCode === 0
      const decoration = term.registerDecoration({
        marker,
        // one column in from the right edge, wherever that edge moves when the pane is resized (RFC 0006)
        anchor: 'right',
        x: 1,
        width: 2,
        overviewRulerOptions: { color: ok ? '#55bda7' : '#e06c6c', position: 'left' },
      })
      decoration?.onRender((element) => {
        element.classList.add('command-mark', ok ? 'ok' : 'failed')
        element.title = `${ok ? 'Worked' : `Failed (exit code ${entry.exitCode})`} · ${formatDuration(entry.durationMs)}${entry.recorded ? ' · click to copy or run again' : ''}`
        element.onclick = (e) => {
          if (!entry.recorded) return
          const output = {
            copy: () => { void bridge.clipboard.write({ text: blocks.output(block) }) },
            state: blocks.state(block),
            toggle: () => blocks.toggle(block),
          }
          markRef.current(entry, output, e.clientX, e.clientY)
        }
      })
    }

    const unsubscribe = onHostEvent((event) => {
      // the host forgot this window when the connection dropped; a session that ended with the host gets a new shell
      // from the window instead (App.tsx)
      if (event.t === 'host-reconnected' && !ofOtherMachine) attach().catch(() => {})
      if (!('id' in event) || event.id !== sessionId) return
      if (event.t === 'data') term.write(event.data)
      else if (event.t === 'exit') setExited(event.code)
      else if (event.t === 'command') {
        if (!event.entry.cut) ended.push(event.entry) // without an end mark there is none to wait for
      }
      else if (event.t === 'control') {
        setControl(event.kind)
        // the shell keeps the size of whoever types, so tell it this window's size again
        if (event.kind === 'local') doFit()
      }
    })

    attach().catch((error: Error) => {
      term.write(`\r\n\x1b[31m${error.message}\x1b[0m\r\n`)
    })

    registerHandle(sessionId, {
      // through Electron's clipboard: the page's own clipboard API is refused in this window (RFC 0003)
      copy: () => {
        const text = term.getSelection()
        if (text) bridge.clipboard.write({ text }).catch(() => {})
        term.focus()
      },
      copyHtml: () => {
        const text = term.getSelection()
        if (text) bridge.clipboard.write({ text, html: serialize.serializeAsHTML({ onlySelection: true, includeGlobalBackground: true }) }).catch(() => {})
        term.focus()
      },
      // pasted text goes through xterm.js, which brackets it when the shell asks, so a pasted line is not run at once
      paste: () => {
        bridge.clipboard.readText().then((text) => { if (text) term.paste(text) }).catch(() => {})
        term.focus()
      },
      selectAll: () => {
        term.selectAll()
        term.focus()
      },
      // clears the scrollback and screen here, like VS Code's Clear; the shell keeps its prompt
      clear: () => {
        term.clear()
        term.focus()
      },
      selection: () => term.getSelection(),
      // a search looks through folded output too, so it is shown
      find: () => {
        blocks.withAllLines(() => {}, { again: false })
        setFinding(true)
      },
      focus: () => term.focus(),
      writeInput: (text) => {
        blocks.stay()
        term.scrollToBottom()
        type(text)
        term.focus()
      },
      receive: (data) => {
        const pasted = pastedText(data)
        if (pasted === null) {
          type(data)
          return
        }
        // pasted again here, so this shell's own way of taking a paste applies
        receiving = true
        term.paste(pasted)
        receiving = false
      },
      promptColumn,
      link: () => menuLink,
      jump: (step) => blocks.jump(step),
      copyOutput: () => {
        const block = blocks.current()
        if (!block) return 'none'
        const text = blocks.output(block)
        if (!text) return 'empty'
        bridge.clipboard.write({ text }).catch(() => {})
        return 'copied'
      },
      toggleFolds: () => blocks.toggleLong(),
    })

    return () => {
      disposed = true
      registerHandle(sessionId, null)
      clearTimeout(selectionTimer)
      selectionChange.dispose()
      container.removeEventListener('contextmenu', onContextMenu)
      container.removeEventListener('mousedown', onMiddleClick)
      container.removeEventListener('auxclick', onMiddleClick)
      unsubscribe()
      input.dispose()
      shellMarks.dispose()
      shellFolder.dispose()
      links.dispose()
      titles.dispose()
      written.dispose()
      clearTimeout(quiet)
      observer.disconnect()
      bridge.host.request({ t: 'detach', id: sessionId }).catch(() => {})
      term.dispose()
    }
    // the terminal is created once per session; theme changes are applied below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  // the appearance object changes when the scheme does, and when extension themes arrive (RFC 0011)
  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = terminalTheme(appearance.scheme, dark)
  }, [dark, appearance])

  // a new font or size changes how many columns fit, so the shell is told the new size (RFC 0004)
  useEffect(() => {
    const term = termRef.current
    if (!term) return
    term.options.fontFamily = fontStack(appearance.fontFamily)
    term.options.fontSize = appearance.fontSize
    term.options.lineHeight = appearance.lineHeight
    term.options.cursorStyle = appearance.cursorStyle
    term.options.cursorBlink = appearance.cursorBlink
    refitRef.current()
  }, [appearance.fontFamily, appearance.fontSize, appearance.lineHeight, appearance.cursorStyle, appearance.cursorBlink])

  useEffect(() => {
    if (focused) termRef.current?.focus()
  }, [focused])

  const findNext = (backwards = false) => {
    if (!query) return
    if (backwards) searchRef.current?.findPrevious(query)
    else searchRef.current?.findNext(query)
  }

  return (
    <div inert={covered} className={['pane', focused && 'focused', production && 'production', covered && 'covered'].filter(Boolean).join(' ')} onMouseDown={onFocus}>
      <div className="pane-title" onContextMenu={(e) => { e.preventDefault(); onFocus(); onMenu(e.clientX, e.clientY) }}>
        {production && <span className="production-label">Production</span>}
        <span className="pane-name">{production ? `${title} · ${production}` : title}</span>
        {unsent
          ? <span className="pane-note" role="status">Not connected · what you type does not reach this terminal</span>
          : readOnly ? <span className="pane-note">Another device is typing · type to take control</span>
            : typingInAll && <span className="pane-note">Typing in all panes</span>}
        <button
          className="pane-action"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { onFocus(); const r = e.currentTarget.getBoundingClientRect(); onMenu(r.left, r.bottom + 2) }}
          aria-label="Split and move"
          title="Split and move (right-click the title too)"
        >
          <Columns2 size={14} />
        </button>
        {onClose && (
          <button className="pane-action" onClick={onClose} aria-label="Close pane" title="Close pane">
            <X size={14} />
          </button>
        )}
      </div>
      {finding && (
        <form className="find-bar" onSubmit={(e) => { e.preventDefault(); findNext() }}>
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find in terminal" aria-label="Find in terminal"
            onKeyDown={(e) => { if (e.key === 'Escape') { setFinding(false); termRef.current?.focus() } }} />
          <button type="button" className="pane-action" onClick={() => findNext(true)} aria-label="Previous match"><ChevronUp size={14} /></button>
          <button type="submit" className="pane-action" aria-label="Next match"><ChevronDown size={14} /></button>
          <button type="button" className="pane-action" onClick={() => { setFinding(false); termRef.current?.focus() }} aria-label="Close find"><X size={14} /></button>
        </form>
      )}
      <div className="terminal-host" ref={containerRef} />
      {exited !== null && <div className="pane-exited">The shell ended (exit code {exited}). Close this pane or open a new terminal.</div>}
    </div>
  )
}
