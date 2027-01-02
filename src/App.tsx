// The Eloterm window (RFC 0003): tabs, split panes in each tab, the side panel, the status
// bar and the dialogs. Real shells come from the Eloterm host through the Electron bridge (RFC 0002).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react'
import {
  Bot,
  ChevronDown,
  Columns2,
  GitBranch,
  History,
  ListChecks,
  Lock,
  Menu,
  Moon,
  PanelRightClose,
  Plus,
  Puzzle,
  Server,
  Settings as SettingsIcon,
  Sun,
  TerminalSquare,
  UserRound,
  X,
} from 'lucide-react'
import './App.css'
import { interfaceColours, lookFor, pageLook, setExtensionSchemes, terminalTheme } from './theme'
import { onHostEvent, eloterm, copyText, errorText } from './bus'
import { TerminalPane } from './components/TerminalPane'
import type { MarkedOutput, PaneHandle } from './components/TerminalPane'
import type { FileTarget } from './filelinks-provider'
import { BrowserPane } from './components/BrowserPane'
import type { PageHandle } from './components/BrowserPane'
import { CommandPalette } from './components/CommandPalette'
import { GuardDialog } from './components/GuardDialog'
import { RunbooksPanel } from './components/RunbooksPanel'
import { isPicture } from './filelinks'
import { PictureDialog } from './components/PictureDialog'
import { RecordingsDialog } from './components/RecordingsDialog'
import { hostOf, isMarked, sshDestination } from './production'
import { ProcessPanel } from './components/ProcessPanel'
import { HistorySearch } from './components/HistorySearch'
import { StatusBar } from './components/StatusBar'
import { SettingsDialog } from './components/SettingsDialog'
import { WorkspacesDialog } from './components/WorkspacesDialog'
import { ChangesPanel } from './components/ChangesPanel'
import { AssistantPanel } from './components/AssistantPanel'
import { AccountPanel } from './components/AccountPanel'
import { ExtensionsPanel } from './components/ExtensionsPanel'
import { ExtensionPrompt } from './components/ExtensionPrompt'
import { Screensaver } from './components/Screensaver'
import { MAX_PANES, branchAt, fromPanes, fromSaved, leaves, measure, moveToEdge, normalize, remove, replace, resize, split, toSaved } from './layout'
import type { Layout, Sash, Side } from './layout'
import type { CommandEntry, ExtensionPrompt as ExtensionQuestion, ExtensionStatusItem, ExtensionsStatus, GitStatus, Profile, ScreensaverKind, TerminalAppearance, SessionInfo, SavedWorkspace, Settings, SessionStats, Tab, UpdateState, WebPage, Workspace } from './types'

type Panel = 'processes' | 'changes' | 'assistant' | 'account' | 'extensions' | 'runbooks' | null

const AI_TOOLS = ['claude', 'codex', 'gemini', 'aider', 'opencode', 'goose', 'cursor-agent', 'amp', 'qwen']

const newId = () => Math.random().toString(36).slice(2, 10)
const DEFAULT_APPEARANCE: TerminalAppearance = { scheme: 'orbit', fontFamily: '', fontSize: 13, lineHeight: 1.25, cursorStyle: 'block', cursorBlink: true }

// The smallest pane worth having, in pixels: a split or a drag that would make one smaller is refused (RFC 0003).
const MIN_PANE = { w: 160, h: 96 }

// A tab saved before layouts existed has its panes side by side; a damaged layout falls back to that too.
function tabLayout(t: Tab, keep?: Set<string>): Layout | null {
  try {
    return normalize(t.layout ?? fromPanes(t.panes), keep)
  } catch {
    return normalize(fromPanes(t.panes), keep)
  }
}

function withLayout(t: Tab, layout: Layout): Tab {
  return { ...t, layout, panes: leaves(layout) }
}

const baseName = (folder: string | null | undefined, home: string) => (!folder ? '' : folder === home ? '~' : folder.split(/[\\/]/).filter(Boolean).pop() ?? folder)

function stripOsc(data: string) {
  // eslint-disable-next-line no-control-regex -- removes escape sequences
  return data.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
}

type PaneFile = FileTarget & { sessionId: string } // a file named in a terminal's output

export default function App() {
  const bridge = eloterm()
  const [settings, setSettings] = useState<Settings | null>(null)
  const [systemDark, setSystemDark] = useState(true)
  const [home, setHome] = useState('')
  const [tabs, setTabs] = useState<Tab[]>([])
  const [activeTab, setActiveTab] = useState<string | null>(null)
  const [focusedPane, setFocusedPane] = useState<string | null>(null)
  const [sessions, setSessions] = useState<Record<string, SessionInfo>>({})
  const [cwds, setCwds] = useState<Record<string, string>>({})
  const [commands, setCommands] = useState<Record<string, CommandEntry[]>>({})
  const [panel, setPanel] = useState<Panel>('processes')
  // VS Code extensions (RFC 0011): their state, the questions they ask, and the output channel on show
  const [extensions, setExtensions] = useState<ExtensionsStatus | null>(null)
  const [questions, setQuestions] = useState<ExtensionQuestion[]>([])
  const [extensionOutput, setExtensionOutput] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [showSettings, setShowSettings] = useState<false | 'general' | 'profiles' | 'git'>(false)
  const [screensaver, setScreensaver] = useState<Exclude<ScreensaverKind, 'off'> | null>(null)
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [showWorkspaces, setShowWorkspaces] = useState(false)
  const [markMenu, setMarkMenu] = useState<{ entry: CommandEntry; output: MarkedOutput; x: number; y: number } | null>(null)
  const [showPalette, setShowPalette] = useState(false)
  const [showRecordings, setShowRecordings] = useState(false)
  const [runbookRequest, setRunbookRequest] = useState<{ id: string; key: number } | null>(null)
  const [typingIn, setTypingIn] = useState<string[]>([]) // tabs whose panes all get what is typed (RFC 0003)
  const [sshTo, setSshTo] = useState<Record<string, string | null>>({}) // where an ssh typed in a terminal went
  // questions of the production guard, answered one at a time (RFC 0003)
  const [asks, setAsks] = useState<{ host: string; command: string; reason: string; answer: (run: boolean) => void }[]>([])
  const [git, setGit] = useState<GitStatus | null>(null)
  const [aiTools, setAiTools] = useState<Record<string, string>>({})
  const [assistantSeed, setAssistantSeed] = useState<{ mode: string; text?: string; key: number } | null>(null)
  const [ready, setReady] = useState(false)
  const [hostDown, setHostDown] = useState(false)
  const [agentsWaiting, setAgentsWaiting] = useState<string[]>([])
  const [renaming, setRenaming] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [appInfo, setAppInfo] = useState<{ version: string; packaged: boolean; hostVersion: string | null } | null>(null)
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [updateLater, setUpdateLater] = useState<string | null>(null) // the version the person put off
  const areaRef = useRef<HTMLElement>(null)
  const handles = useRef(new Map<string, PaneHandle>())
  // Sessions this window is creating: their tab is added by the code that created them.
  const creating = useRef(new Set<string>())
  const tabsRef = useRef(tabs)
  const sessionsRef = useRef(sessions)
  const paneRef = useRef<string | null>(null)
  useEffect(() => {
    tabsRef.current = tabs
    sessionsRef.current = sessions
  }, [tabs, sessions])

  // a full theme sets the variant, the window colours and the terminal colours together (RFC 0004)
  const look = lookFor(settings?.theme)
  const dark = look ? look.dark : settings ? settings.theme === 'dark' || (settings.theme === 'system' && systemDark) : true
  // the chosen colour scheme also colours the pane around the terminal text (RFC 0004)
  // a new object when extension themes change, so open terminals take the new colours (RFC 0011)
  const terminalSettings = settings?.terminal
  const extensionThemes = extensions?.themes
  const lookId = look?.id
  const appearance = useMemo(() => {
    const chosen = terminalSettings ?? DEFAULT_APPEARANCE
    return { ...chosen, scheme: lookId ? `look:${lookId}` : chosen.scheme, extensionThemes: extensionThemes?.length ?? 0 }
  }, [terminalSettings, extensionThemes, lookId])
  const terminalBackground = useMemo(() => ({ ...interfaceColours(appearance.scheme, dark), '--terminal': terminalTheme(appearance.scheme, dark).background }) as CSSProperties, [appearance, dark])
  const tab = tabs.find((t) => t.id === activeTab) ?? null
  const paneId = focusedPane && tab?.panes.includes(focusedPane) ? focusedPane : tab?.panes[0] ?? null
  const session = paneId ? sessions[paneId] ?? null : null
  const cwd = paneId ? cwds[paneId] ?? session?.cwd ?? null : null

  useEffect(() => { paneRef.current = paneId }, [paneId])

  // ---- sessions and tabs ----
  const createSession = useCallback(async (options: { name: string; private?: boolean; cwd?: string | null; profile?: Profile | null }) => {
    if (!bridge) return null
    const id = crypto.randomUUID()
    creating.current.add(id)
    try {
      const info = await bridge.host.request<SessionInfo>({
        t: 'create',
        options: { id, name: options.name, private: Boolean(options.private), cwd: options.cwd ?? undefined, profile: options.profile ?? undefined, cols: 100, rows: 30 },
      })
      setSessions((s) => ({ ...s, [info.id]: info }))
      return info
    } finally {
      setTimeout(() => creating.current.delete(id), 1000)
    }
  }, [bridge])

  // A profile (RFC 0003) names the tab and says how to start it; an SSH profile ignores the local folder.
  const profileFolder = useCallback((profile: Profile | null | undefined) => {
    if (profile?.kind === 'ssh') return undefined
    return profile?.cwd || cwd
  }, [cwd])

  const addTab = useCallback(async (privateTab = false, profile: Profile | null = null) => {
    const count = tabsRef.current.length + 1
    const name = profile ? profile.name : privateTab ? `private ${count}` : `shell ${count}`
    const info = await createSession({ name, private: privateTab, cwd: profileFolder(profile), profile })
    if (!info) return
    const created: Tab = { id: newId(), title: name, private: privateTab, panes: [info.id], ...(profile ? { profile: profile.id } : {}) }
    setTabs((t) => [...t, created])
    setActiveTab(created.id)
    setFocusedPane(info.id)
  }, [createSession, profileFolder])

  const findProfile = useCallback((id: string | undefined) => (id ? settings?.profiles.find((p) => p.id === id) ?? null : null), [settings])

  // Opens a new terminal on one side of the focused pane, with the tab's profile, in the pane's folder (RFC 0003).
  const splitPane = useCallback(async (side: Side) => {
    if (!tab || !paneId) return
    const layout = tabLayout(tab)
    if (!layout) return
    if (tab.panes.length >= MAX_PANES) {
      setNotice(`A tab holds at most ${MAX_PANES} terminals. Open a new tab instead.`)
      return
    }
    const area = areaRef.current?.getBoundingClientRect()
    const rect = measure(layout).panes[paneId]
    if (area && rect) {
      const across = side === 'left' || side === 'right'
      const room = across ? (area.width * rect.w) / 2 >= MIN_PANE.w : (area.height * rect.h) / 2 >= MIN_PANE.h
      if (!room) {
        setNotice('Not enough room to split this terminal. Make it bigger or split another one.')
        return
      }
    }
    const profile = findProfile(tab.profile)
    const folder = profile?.kind === 'ssh' ? undefined : cwds[paneId] ?? sessions[paneId]?.cwd ?? profileFolder(profile)
    const info = await createSession({ name: `${tab.title} (split)`, private: tab.private, cwd: folder, profile })
    if (!info) return
    setTabs((all) => all.map((t) => {
      if (t.id !== tab.id) return t
      const current = tabLayout(t)
      return current && t.panes.includes(paneId) ? withLayout(t, split(current, paneId, info.id, side)) : withLayout(t, split(current ?? { pane: info.id }, t.panes[0] ?? info.id, info.id, side))
    }))
    setFocusedPane(info.id)
  }, [tab, paneId, cwds, sessions, createSession, findProfile, profileFolder])

  // Moves the focused pane to an edge of its tab, across the whole width or height (RFC 0003).
  const movePane = useCallback((side: Side) => {
    if (!tab || !paneId || tab.panes.length < 2) return
    setTabs((all) => all.map((t) => {
      const layout = t.id === tab.id ? tabLayout(t) : null
      return layout ? withLayout(t, moveToEdge(layout, paneId, side)) : t
    }))
  }, [tab, paneId])

  // Takes the focused pane out of a split into a tab of its own, next to this one; the shell keeps running.
  const moveToNewTab = useCallback(() => {
    if (!tab || !paneId || tab.panes.length < 2) return
    const rest = remove(tabLayout(tab), paneId)
    if (!rest) return
    const created: Tab = { id: newId(), title: sessions[paneId]?.name?.replace(/ \(split\)$/, '') || tab.title, private: tab.private, panes: [paneId], ...(tab.profile ? { profile: tab.profile } : {}) }
    setTabs((all) => {
      const index = all.findIndex((t) => t.id === tab.id)
      if (index === -1) return all
      const next = [...all]
      next[index] = withLayout(tab, rest)
      next.splice(index + 1, 0, created)
      return next
    })
    setActiveTab(created.id)
    setFocusedPane(paneId)
  }, [tab, paneId, sessions])

  // Opens a saved workspace next to the open tabs, each terminal in its saved folder (RFC 0003).
  const openWorkspace = useCallback(async (workspace: SavedWorkspace) => {
    let first: Tab | null = null
    for (const saved of workspace.tabs) {
      const panes: string[] = []
      const profile = findProfile(saved.profile)
      for (const [index, pane] of saved.panes.entries()) {
        const info = await createSession({ name: index ? `${saved.title} (split)` : saved.title, cwd: profile?.kind === 'ssh' ? undefined : pane.cwd, profile })
        if (info) panes.push(info.id)
      }
      if (!panes.length) continue
      // the saved layout comes back only when every terminal started; otherwise the ones that did sit side by side
      const layout = panes.length === saved.panes.length ? fromSaved(saved.layout, panes) : fromPanes(panes)
      const created: Tab = withLayout({ id: newId(), title: saved.title, private: false, panes, ...(profile ? { profile: profile.id } : {}) }, layout ?? { pane: panes[0] })
      first ??= created
      setTabs((t) => [...t, created])
    }
    if (first) {
      setActiveTab(first.id)
      setFocusedPane(first.panes[0])
    }
  }, [createSession, findProfile])

  // Moves a tab to another place in the row, by dragging or with Ctrl+Shift+PageUp/PageDown (RFC 0003).
  const moveTab = useCallback((tabId: string, toIndex: number) => {
    setTabs((all) => {
      const from = all.findIndex((t) => t.id === tabId)
      if (from === -1) return all
      const target = Math.max(0, Math.min(all.length - 1, toIndex))
      if (target === from) return all
      const next = [...all]
      const [moved] = next.splice(from, 1)
      next.splice(target, 0, moved)
      return next
    })
  }, [])

  // Renames a tab and its sessions, so the name also shows on other devices and in history (RFC 0003).
  const renameTab = useCallback((tabId: string, title: string) => {
    setRenaming(null)
    const target = tabsRef.current.find((t) => t.id === tabId)
    const clean = title.trim().slice(0, 80)
    if (!target || !clean || clean === target.title) return
    setTabs((all) => all.map((t) => (t.id === tabId ? { ...t, title: clean } : t)))
    target.panes.forEach((id, index) => bridge?.host.request({ t: 'rename', id, name: index ? `${clean} (split)` : clean }).catch(() => {}))
  }, [bridge])

  // Removes a finished session from its tab; a tab with no panes closes, and the selection moves on.
  const removeSession = useCallback((sessionId: string) => {
    setSessions((s) => {
      const next = { ...s }
      delete next[sessionId]
      return next
    })
    setTabs((all) => {
      const index = all.findIndex((t) => t.panes.includes(sessionId))
      if (index === -1) return all
      // the pane's neighbours take its space (RFC 0003)
      const updated = all.map((t) => {
        if (!t.panes.includes(sessionId)) return t
        const layout = remove(tabLayout(t), sessionId)
        return layout ? withLayout(t, layout) : { ...t, panes: [], layout: undefined }
      })
      const remaining = updated.filter((t) => t.panes.length > 0)
      setActiveTab((current) => {
        if (remaining.some((t) => t.id === current)) return current
        return remaining[Math.min(index, remaining.length - 1)]?.id ?? null
      })
      return remaining
    })
  }, [])

  const closePane = useCallback((sessionId: string) => {
    // a session the host no longer has sends no exit event, so its pane is taken out here
    bridge?.host.request({ t: 'kill', id: sessionId }).catch((error) => {
      if (/No such session/.test(errorText(error))) removeSession(sessionId)
    })
  }, [bridge, removeSession])

  const closeTab = useCallback((tabId: string) => {
    const target = tabsRef.current.find((t) => t.id === tabId)
    if (!target) return
    for (const id of target.panes) closePane(id)
  }, [closePane])

  // The host was replaced (Restart background process, or a crash) and its shells ended with it: every pane whose
  // session is gone gets a new shell in its place, folder and profile (RFC 0003).
  const latest = useRef({ cwds, sessions, findProfile })
  useEffect(() => {
    latest.current = { cwds, sessions, findProfile }
  }, [cwds, sessions, findProfile])
  const restoring = useRef<Promise<void>>(Promise.resolve())
  const restoreSessions = useCallback(() => {
    const run = async () => {
      if (!bridge) return
      const { cwds: folders, sessions: known, findProfile: find } = latest.current
      const live = new Set((await bridge.host.request<SessionInfo[]>({ t: 'list' })).map((s) => s.id))
      let restored = 0
      for (const t of tabsRef.current) {
        const profile = find(t.profile)
        for (const old of t.panes) {
          if (live.has(old) || old.startsWith('remote:')) continue
          const folder = profile?.kind === 'ssh' ? undefined : folders[old] ?? known[old]?.cwd
          const info = await createSession({ name: known[old]?.name ?? t.title, private: t.private, cwd: folder, profile })
          if (!info) continue
          restored += 1
          setTabs((all) => all.map((x) => {
            const layout = x.panes.includes(old) ? tabLayout(x) : null
            return layout ? withLayout(x, replace(layout, old, info.id)) : x
          }))
          setFocusedPane((current) => (current === old ? info.id : current))
        }
      }
      if (restored) setNotice('The background process restarted, which ended the running terminals. New ones are open in the same folders.')
    }
    restoring.current = restoring.current.then(run).catch((error) => setNotice(`Could not reopen the terminals: ${errorText(error)}`))
  }, [bridge, createSession])

  // ---- start up: settings, theme, existing sessions in the host ----
  useEffect(() => {
    if (!bridge) return
    let cancelled = false
    ;(async () => {
      const [values, info, list] = await Promise.all([
        bridge.settings.get(),
        bridge.app.info(),
        bridge.host.request<SessionInfo[]>({ t: 'list' }).catch(() => [] as SessionInfo[]),
      ])
      if (cancelled) return
      setSettings(values)
      bridge.ai.agents('status').then((s) => setAgentsWaiting(s.pending)).catch(() => {})
      setSystemDark(info.dark)
      setHome(info.home)
      setAppInfo({ version: info.version, packaged: info.packaged, hostVersion: info.hostVersion })
      setSessions(Object.fromEntries(list.map((s) => [s.id, s])))
      const live = new Set(list.map((s) => s.id))
      const saved = values.workspace?.tabs ?? []
      const restored = saved.flatMap((t) => {
        const layout = tabLayout(t, live)
        return layout ? [withLayout(t, layout)] : []
      })
      const placed = new Set(restored.flatMap((t) => t.panes))
      for (const s of list) {
        if (!placed.has(s.id)) restored.push({ id: newId(), title: s.name, private: s.private, panes: [s.id] })
      }
      if (restored.length) {
        setTabs(restored)
        const active = restored.find((t) => t.id === values.workspace?.activeTab) ?? restored[0]
        setActiveTab(active.id)
        setFocusedPane(active.panes[0])
      }
      setReady(true)
    })()
    const offTheme = bridge.app.onTheme(setSystemDark)
    const offSettings = bridge.settings.onChange(setSettings)
    return () => {
      cancelled = true
      offTheme()
      offSettings()
    }
  }, [bridge])

  // Always keep one terminal open.
  useEffect(() => {
    if (ready && tabs.length === 0) addTab()
  }, [ready, tabs.length, addTab])

  // Save the layout so it comes back after the window closes (sessions keep running in the host).
  useEffect(() => {
    if (!bridge || !ready) return
    const timer = setTimeout(() => {
      const workspace: Workspace = { tabs, activeTab }
      bridge.workspace.save(workspace)
    }, 300)
    return () => clearTimeout(timer)
  }, [bridge, ready, tabs, activeTab])

  // ---- extensions (RFC 0011) ----
  useEffect(() => {
    if (!bridge?.extensions) return
    const take = (status: ExtensionsStatus) => {
      setExtensionSchemes(status.themes)
      setExtensions(status)
    }
    bridge.extensions.status().then(take).catch(() => {})
    return bridge.extensions.onEvent((event) => {
      if (event.type === 'changed') take(event.status)
      else if (event.type === 'prompt') setQuestions((q) => [...q, event.prompt])
      else if (event.type === 'show-output') {
        setPanel('extensions')
        setExtensionOutput(event.channel)
      } else if (event.type === 'show-terminal') {
        const owner = tabsRef.current.find((t) => t.panes.includes(event.id))
        if (owner) {
          setActiveTab(owner.id)
          setFocusedPane(event.id)
        }
      }
    })
  }, [bridge])

  // Keyboard shortcuts extensions contribute for their commands (RFC 0011): single key combinations with Ctrl, Alt
  // or Cmd only, so plain typing always reaches the shell; chords (two combinations in a row) are not bound.
  useEffect(() => {
    const bindings = (extensions?.keybindings ?? []).filter((b) => !b.key.includes(' ') && /(ctrl|alt|cmd|meta)\+/i.test(b.key))
    if (!bindings.length || !bridge) return
    const pressed = (e: KeyboardEvent) => {
      const parts = [e.ctrlKey && 'ctrl', e.shiftKey && 'shift', e.altKey && 'alt', e.metaKey && (bridge.platform === 'darwin' ? 'cmd' : 'meta')].filter(Boolean)
      return [...parts, e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase()].join('+')
    }
    const normal = (key: string) => {
      const parts = key.toLowerCase().split('+')
      const order = ['ctrl', 'shift', 'alt', 'cmd', 'meta']
      return [...order.filter((m) => parts.includes(m)), ...parts.filter((p) => !order.includes(p))].join('+')
    }
    const table = new Map(bindings.map((b) => [normal(b.key), b.command]))
    const onKey = (e: KeyboardEvent) => {
      const command = table.get(pressed(e))
      if (!command) return
      e.preventDefault()
      e.stopPropagation()
      bridge.extensions.run(command).catch(() => {})
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [bridge, extensions?.keybindings])

  const showSession = useCallback((id: string) => {
    const owner = tabsRef.current.find((t) => t.panes.includes(id))
    if (!owner) return
    setActiveTab(owner.id)
    setFocusedPane(id)
  }, [])

  // ---- web pages over terminals (RFC 0016) ----
  const [pages, setPages] = useState<Record<string, WebPage>>({})
  const [found, setFound] = useState<Record<string, { count: number; at: number }>>({})
  const [movingPanes, setMovingPanes] = useState(false) // a divider is being dragged
  const pageHandles = useRef(new Map<string, PageHandle>())
  const registerPage = useCallback((id: string, handle: PageHandle | null) => {
    if (handle) pageHandles.current.set(id, handle)
    else pageHandles.current.delete(id)
  }, [])
  const openPage = useCallback((id: string | null, address = '') => {
    if (!bridge || !id) return
    bridge.browser.open(id, address).catch((e) => setNotice(errorText(e)))
  }, [bridge])
  const closePage = useCallback((id: string) => { void bridge?.browser.close(id) }, [bridge])
  useEffect(() => bridge?.browser.onEvent((event) => {
    if (event.type === 'state') {
      const { pane, page } = event
      setPages((all) => {
        if (page) return { ...all, [pane]: page }
        const { [pane]: _closed, ...rest } = all
        return rest
      })
    } else if (event.type === 'found') setFound((all) => ({ ...all, [event.pane]: { count: event.count, at: event.at } }))
    else if (event.type === 'focus') setFocusedPane(event.pane)
    else if (event.type === 'notice') setNotice(event.text)
    else if (event.type === 'activity') window.dispatchEvent(new Event('mousemove')) // for the screensaver's clock
    else if (event.action === 'close') void bridge.browser.close(event.pane)
    else pageHandles.current.get(event.pane)?.[event.action]()
  }), [bridge])
  // the reader view and the link labels wear the terminal's font and colours
  useEffect(() => { bridge?.browser.look(pageLook(appearance, dark)).catch(() => {}) }, [bridge, appearance, dark])
  // a page goes with its terminal
  useEffect(() => {
    const open = new Set(tabs.flatMap((t) => t.panes))
    if (ready) for (const id of Object.keys(pages)) if (!open.has(id)) closePage(id)
  }, [ready, tabs, pages, closePage])

  // ---- host events ----
  useEffect(() => {
    if (!bridge) return
    return onHostEvent((event) => {
      if (event.t === 'sessions') {
        setSessions(Object.fromEntries(event.sessions.map((s) => [s.id, s])))
        // sessions started elsewhere (an agent, another window) get a tab of their own
        setTabs((all) => {
          const placed = new Set(all.flatMap((t) => t.panes))
          const extra = event.sessions.filter((s) => !placed.has(s.id) && !creating.current.has(s.id)).map((s) => ({ id: newId(), title: s.name, private: s.private, panes: [s.id] }))
          return extra.length ? [...all, ...extra] : all
        })
      } else if (event.t === 'exit') {
        removeSession(event.id)
      } else if (event.t === 'cwd') {
        setCwds((c) => ({ ...c, [event.id]: event.cwd }))
      } else if (event.t === 'command-start') {
        const to = event.remote ? null : sshDestination(event.command)
        if (to) setSshTo((s) => ({ ...s, [event.id]: to }))
      } else if (event.t === 'recording-stopped') {
        if (event.reason === 'full') setNotice('The recording reached 50 MB and stopped. It is under File → Recordings.')
        else if (event.reason === 'disk') setNotice('The recording stopped: it could not be written to the disk.')
        else setNotice('Recording saved. It is under File → Recordings.')
      } else if (event.t === 'command') {
        if (!event.entry.remote) setSshTo((s) => (s[event.id] ? { ...s, [event.id]: null } : s))
        setCommands((c) => ({ ...c, [event.id]: [event.entry, ...(c[event.id] ?? [])].slice(0, 50) }))
      } else if (event.t === 'data' && stripOsc(event.data).includes('\x07')) {
        // A bell from an AI tool usually means it is waiting for the person (RFC 0008).
        setAiTools((tools) => {
          const tool = tools[event.id]
          if (tool && !document.hasFocus() && settings?.ai.aiToolsNotify) {
            const owner = tabsRef.current.find((t) => t.panes.includes(event.id))
            bridge.app.notify(`${tool} needs you`, `In ${owner?.title ?? 'a terminal'}`)
          }
          return tools
        })
      } else if (event.t === 'show-session') {
        // a notice about a finished command was clicked (RFC 0003)
        const owner = tabsRef.current.find((t) => t.panes.includes(event.id))
        if (owner) {
          setActiveTab(owner.id)
          setFocusedPane(event.id)
        }
      } else if (event.t === 'browse') {
        // `eloterm browse` (RFC 0016): in the pane it was typed in, or the focused one
        if (event.id) showSession(event.id)
        openPage(event.id ?? paneRef.current, event.url)
      } else if (event.t === 'agents') {
        setAgentsWaiting(event.status.pending)
      } else if (event.t === 'host-disconnected') {
        setHostDown(true)
      } else if (event.t === 'host-reconnected') {
        setHostDown(false)
        restoreSessions()
        bridge.app.info().then((info) => setAppInfo({ version: info.version, packaged: info.packaged, hostVersion: info.hostVersion })).catch(() => {})
      }
    })
  }, [bridge, removeSession, restoreSessions, settings?.ai.aiToolsNotify, showSession, openPage])

  // Recognise AI command-line tools in the focused session (RFC 0008).
  useEffect(() => {
    if (!bridge || !paneId) return
    const check = () => {
      bridge.host.request<SessionStats>({ t: 'stats', id: paneId }).then((stats) => {
        const name = stats.foreground?.name ?? ''
        const command = stats.foreground?.command ?? ''
        const tool = AI_TOOLS.find((t) => name === t || command.split(' ').some((part) => part.endsWith(`/${t}`) || part === t)) ?? null
        setAiTools((tools) => (tools[paneId] === (tool ?? undefined) ? tools : { ...tools, [paneId]: tool ?? undefined } as Record<string, string>))
        // an ssh started before this window opened, or without shell integration, is seen in the process list
        const to = stats.processes.filter((p) => p.foreground).map((p) => sshDestination(p.command)).find(Boolean) ?? null
        if (to || !sessionsRef.current[paneId]?.integrated) setSshTo((s) => ((s[paneId] ?? null) === to ? s : { ...s, [paneId]: to }))
        if (stats.cwd) setCwds((c) => (c[paneId] === stats.cwd ? c : { ...c, [paneId]: stats.cwd as string }))
      }).catch(() => {})
    }
    check()
    const timer = setInterval(check, 3000)
    return () => clearInterval(timer)
  }, [bridge, paneId])

  // Git status for the focused folder (RFC 0007).
  const refreshGit = useCallback(() => {
    if (!bridge) return
    const request = cwd ? bridge.git.status(cwd) : Promise.resolve(null)
    request.then(setGit).catch(() => setGit(null))
  }, [bridge, cwd])

  useEffect(() => {
    refreshGit()
  }, [refreshGit, commands])

  // ---- actions ----
  const putOnLine = useCallback((text: string) => {
    if (!paneId) return
    if (pageHandles.current.has(paneId)) {
      setNotice('A web page covers this terminal. Close the page, then put the command on its line.')
      return
    }
    handles.current.get(paneId)?.writeInput(text)
  }, [paneId])

  // updates (RFC 0002): where the update stands, and what a check the person asked for found
  useEffect(() => {
    if (!bridge) return
    bridge.updates.state().then(setUpdate).catch(() => {})
    return bridge.updates.onState(setUpdate)
  }, [bridge])

  const checkForUpdates = useCallback(() => {
    if (!bridge) return
    setNotice('Looking for updates…')
    bridge.updates.check().then((s) => {
      setUpdate(s)
      setUpdateLater(null)
      if (s.phase === 'latest') setNotice(`Eloterm ${s.current} is the latest version.`)
      else if (s.phase === 'error' || s.phase === 'unsupported') setNotice(s.message ?? 'Could not look for updates.')
      else setNotice(null) // available, downloading or ready have their own banner
    }).catch(() => setNotice('Could not look for updates.'))
  }, [bridge])

  const askAssistant = useCallback((mode: string, text?: string) => {
    setPanel('assistant')
    setAssistantSeed({ mode, text, key: Date.now() })
  }, [])

  // The production host a terminal is on, or null (RFC 0003).
  const productionHost = useCallback((id: string): string | null => {
    const owner = tabs.find((t) => t.panes.includes(id))
    const profile = findProfile(owner?.profile)
    const hosts = settings?.guard.hosts ?? []
    const to = sshTo[id] ?? sessions[id]?.ssh ?? null
    if (profile?.production) return sessions[id]?.ssh ?? profile.name
    return isMarked(to, hosts) ? to : null
  }, [tabs, findProfile, settings?.guard.hosts, sshTo, sessions])

  const askDestructive = useCallback((host: string, command: string, reason: string) => new Promise<boolean>((answer) => {
    setAsks((all) => [...all, { host, command, reason, answer }])
  }), [])

  // a runbook's step on a production terminal asks like a typed command (RFC 0014)
  const allowStep = useCallback(async (id: string, command: string) => {
    const host = productionHost(id)
    if (!host) return true
    const found = await bridge?.guard.check([command]).catch(() => ({ command, reason: 'Eloterm could not check this command' }))
    return found ? askDestructive(host, command, found.reason) : true
  }, [bridge, productionHost, askDestructive])

  const markProduction = useCallback(() => {
    const to = paneId ? sshTo[paneId] ?? sessions[paneId]?.ssh : null
    if (!to) {
      setNotice('This terminal is not connected to another machine with ssh. A profile can be marked under Settings → Profiles.')
      return
    }
    const host = hostOf(to)
    const hosts = settings?.guard.hosts ?? []
    if (hosts.includes(host)) {
      void bridge?.settings.update({ guard: { hosts: hosts.filter((h) => h !== host) } })
      setNotice(`${host} is no longer marked as production.`)
    } else if (isMarked(to, hosts) || findProfile(tab?.profile)?.production) {
      setNotice(`${host} is marked through a pattern or a profile. Change it under Settings → Profiles.`)
    } else {
      void bridge?.settings.update({ guard: { hosts: [...hosts, host] } })
      setNotice(`${host} is marked as production.`)
    }
  }, [bridge, paneId, sshTo, sessions, settings?.guard.hosts, findProfile, tab])

  // Shell integration in an SSH terminal (RFC 0006): asked once for each machine, when its prompt first shows.
  const [remotePrompts, setRemotePrompts] = useState<Record<string, string | null>>({})
  const sshHostOf = (id: string) => (sessions[id]?.remote ? null : sshTo[id] ?? sessions[id]?.ssh ?? null)
  const joinRemote = useCallback((id: string, host: string, { asked = false } = {}) => {
    if (!bridge) return
    setRemotePrompts((all) => ({ ...all, [id]: null }))
    bridge.host.request({ t: 'join-remote', id, column: handles.current.get(id)?.promptColumn() ?? null }).then(() => {
      const { on = [], off = [] } = settings?.sshIntegration ?? {}
      if (!on.includes(host)) void bridge.settings.update({ sshIntegration: { on: [...on, host], off: off.filter((h) => h !== host) } })
      if (asked) setNotice(`Shell integration is on for ${host}. It turns on by itself next time.`)
    }).catch((e) => setNotice(/Unknown request/.test(errorText(e)) ? 'Restart the background process first: it is from an older version.' : errorText(e)))
  }, [bridge, settings?.sshIntegration])
  const onRemotePrompt = (id: string) => {
    const host = sshHostOf(id)
    if (!host || !settings?.shellIntegration || sessions[id]?.agent || settings.sshIntegration.off.includes(host)) return
    if (settings.sshIntegration.on.includes(host)) joinRemote(id, host)
    else setRemotePrompts((all) => ({ ...all, [id]: host }))
  }
  const askRemote = paneId && !session?.remoteShell && remotePrompts[paneId] && remotePrompts[paneId] === sshHostOf(paneId) ? remotePrompts[paneId] : null

  const toggleRecording = useCallback(() => {
    if (!bridge || !session) return
    if (session.private) return setNotice('A private terminal is never recorded.')
    if (session.remote) return setNotice('Only terminals on this computer can be recorded.')
    bridge.host.request({ t: session.recording ? 'record:stop' : 'record:start', id: session.id }).catch((e) => {
      setNotice(/Unknown request/.test(errorText(e)) ? 'Restart the background process to record: it is from an older version.' : errorText(e))
    })
  }, [bridge, session])

  const [picture, setPicture] = useState<PaneFile | null>(null)
  const openInEditor = useCallback(({ path, line, column, remote, sessionId }: PaneFile) => {
    if (!bridge) return
    const name = path.split('/').pop()
    if (remote) setNotice(`Getting ${name} from ${remote.host}…`)
    const opening = remote
      ? bridge.files.openRemote({ sessionId, names: remote.names, folder: remote.folder, line, column })
      : bridge.files.open({ path, line, column })
    opening.then(async ({ terminal }) => {
      if (remote) setNotice(`Opened a read-only copy of ${name} from ${remote.host}. It is deleted when Eloterm quits.`)
      if (!terminal) return
      // an editor that runs in a terminal gets a tab, which closes when the editor does
      const profile: Profile = { id: 'editor', name: terminal.title, kind: 'shell', shell: terminal.shell, args: terminal.args, cwd: terminal.cwd }
      const info = await createSession({ name: terminal.title, cwd: terminal.cwd, profile })
      if (!info) return
      const created: Tab = { id: newId(), title: terminal.title, private: false, panes: [info.id] }
      setTabs((t) => [...t, created])
      setActiveTab(created.id)
      setFocusedPane(info.id)
    }).catch((e) => setNotice(errorText(e)))
  }, [bridge, createSession])
  // a picture is shown here; with a line number after it, an SVG's text is meant (RFC 0003)
  const openFile = useCallback((target: PaneFile) => {
    if (isPicture(target.path) && target.line === null) setPicture(target)
    else openInEditor(target)
  }, [openInEditor])

  const runShortcut = useCallback((action: string) => {
    const handle = paneId ? handles.current.get(paneId) : undefined
    const page = paneId ? pageHandles.current.get(paneId) : undefined
    if (page && paneId) {
      // the page is what the person sees, so these are for it
      if (action === 'copy' || action === 'paste' || action === 'select-all') return void bridge?.browser.act(paneId, action)
      if (action === 'find') return page.find()
      if (action === 'browse') return page.address()
      if (action === 'page-labels' || action === 'page-reader') return void bridge?.browser.act(paneId, action === 'page-labels' ? 'labels' : 'reader')
      if (['copy-html', 'copy-output', 'clear', 'previous-command', 'next-command', 'fold-output', 'integrate-host'].includes(action)) return setNotice('A web page covers this terminal. Close the page first.')
    }
    const link = action.startsWith('link-') ? handle?.link() : null
    switch (action) {
      case 'browse': openPage(paneId); break
      case 'page-labels':
      case 'page-reader': setNotice('There is no web page in this pane. Open one first.'); break
      case 'link-here': if (link) openPage(paneId, link); break
      case 'link-browser': if (link) bridge?.app.openExternal(link).catch((e) => setNotice(errorText(e))); break
      case 'link-copy': if (link) void copyText(link); break
      case 'new-tab': addTab(); break
      case 'new-private-tab': addTab(true); break
      case 'close-tab': if (tab) closeTab(tab.id); break
      case 'move-tab-left':
      case 'move-tab-right':
        if (tab) moveTab(tab.id, tabs.findIndex((t) => t.id === tab.id) + (action === 'move-tab-left' ? -1 : 1))
        break
      case 'split':
      case 'split-right': splitPane('right'); break
      case 'split-left': splitPane('left'); break
      case 'split-up': splitPane('up'); break
      case 'split-down': splitPane('down'); break
      case 'move-left': movePane('left'); break
      case 'move-right': movePane('right'); break
      case 'move-up': movePane('up'); break
      case 'move-down': movePane('down'); break
      case 'move-to-new-tab': moveToNewTab(); break
      case 'close-pane': if (paneId) closePane(paneId); break
      case 'copy': handle?.copy(); break
      case 'copy-html': handle?.copyHtml(); break
      case 'paste': handle?.paste(); break
      case 'select-all': handle?.selectAll(); break
      case 'clear': handle?.clear(); break
      case 'explain-selection': {
        const text = handle?.selection().trim()
        if (text) askAssistant('explain', text.slice(0, 4000))
        break
      }
      case 'find': handle?.find(); break
      case 'history': setShowHistory(true); break
      case 'palette': setShowPalette(true); break
      case 'previous-command':
      case 'next-command':
        if (!handle?.jump(action === 'next-command' ? 1 : -1) && !session?.integrated) setNotice('Moving between commands needs shell integration.')
        break
      case 'copy-output': {
        const result = handle?.copyOutput()
        setNotice(result === 'copied' ? 'Output copied.' : result === 'empty' ? 'That command printed nothing.' : 'No finished command to copy from. This needs shell integration.')
        break
      }
      case 'integrate-host': {
        const host = paneId ? sshTo[paneId] ?? session?.ssh : null
        if (!paneId || !host || session?.remote) setNotice('This terminal is not connected to another machine with ssh.')
        else if (session?.remoteShell) setNotice(`Shell integration is already on for ${host}.`)
        else joinRemote(paneId, host, { asked: true })
        break
      }
      case 'fold-output': if (handle?.toggleFolds() === 'none') setNotice('No output here is long enough to fold.'); break
      case 'type-in-all':
        if (!tab) break
        if (typingIn.includes(tab.id)) setTypingIn((all) => all.filter((id) => id !== tab.id))
        else if (tab.panes.length < 2) setNotice('Split the tab first: typing in all panes needs more than one.')
        else setTypingIn((all) => [...all, tab.id])
        break
      case 'record': toggleRecording(); break
      case 'recordings': setShowRecordings(true); break
      case 'runbooks': setPanel('runbooks'); break
      case 'mark-production': markProduction(); break
      case 'settings': setShowSettings('general'); break
      case 'workspaces': setShowWorkspaces(true); break
      case 'rename-tab': if (tab) setRenaming(tab.id); break
      case 'toggle-panel': setPanel((p) => (p ? null : 'processes')); break
      case 'processes': setPanel('processes'); break
      case 'assistant': setPanel('assistant'); break
      case 'changes': setPanel('changes'); break
      case 'account': setPanel('account'); break
      case 'extensions': setPanel('extensions'); break
      case 'check-updates': checkForUpdates(); break
      case 'toggle-theme': bridge?.settings.update({ theme: dark ? 'light' : 'dark' }); break
      case 'screensaver': setScreensaver(settings && settings.screensaver.kind !== 'off' ? settings.screensaver.kind : 'rain'); break
      case 'next-tab':
      case 'previous-tab': {
        const index = tabs.findIndex((t) => t.id === activeTab)
        if (index === -1 || tabs.length < 2) break
        const next = tabs[(index + (action === 'next-tab' ? 1 : tabs.length - 1)) % tabs.length]
        setActiveTab(next.id)
        setFocusedPane(next.panes[0])
        break
      }
      default: break
    }
  }, [paneId, tab, tabs, activeTab, addTab, closeTab, closePane, splitPane, movePane, moveToNewTab, moveTab, bridge, dark, settings, checkForUpdates, askAssistant, session, typingIn, toggleRecording, markProduction, sshTo, joinRemote, openPage])

  useEffect(() => bridge?.app.onMenu(runShortcut), [bridge, runShortcut])

  // The screensaver (RFC 0004) starts after the chosen time without typing or using the mouse. It is not a lock. The
  // key or click that ends it is held back, so it never reaches the shell, and the focused pane gets the focus back.
  const idleKind = settings?.screensaver.kind ?? 'off'
  const idleMinutes = settings?.screensaver.idleMinutes ?? 10
  useEffect(() => {
    if (idleKind === 'off' || screensaver) return
    let timer = setTimeout(() => setScreensaver(idleKind), idleMinutes * 60_000)
    const reset = () => {
      clearTimeout(timer)
      timer = setTimeout(() => setScreensaver(idleKind), idleMinutes * 60_000)
    }
    const events = ['keydown', 'mousedown', 'mousemove', 'wheel', 'touchstart'] as const
    for (const name of events) window.addEventListener(name, reset, { capture: true, passive: true })
    return () => {
      clearTimeout(timer)
      for (const name of events) window.removeEventListener(name, reset, { capture: true })
    }
  }, [idleKind, idleMinutes, screensaver])

  useEffect(() => {
    if (!screensaver) return
    let start: { x: number; y: number } | null = null
    const wake = (event: Event) => {
      if (event.type === 'mousemove') {
        const { clientX: x, clientY: y } = event as MouseEvent
        start ??= { x, y }
        if (Math.hypot(x - start.x, y - start.y) < 8) return
      }
      event.preventDefault()
      event.stopPropagation()
      setScreensaver(null)
      if (paneId) setTimeout(() => (pageHandles.current.get(paneId) ?? handles.current.get(paneId))?.focus(), 0)
    }
    const events = ['keydown', 'mousedown', 'mousemove', 'wheel', 'touchstart'] as const
    // a short pause first, so the click on Preview or the menu does not end it at once
    const arm = setTimeout(() => { for (const name of events) window.addEventListener(name, wake, { capture: true }) }, 300)
    return () => {
      clearTimeout(arm)
      for (const name of events) window.removeEventListener(name, wake, { capture: true })
    }
  }, [screensaver, paneId])

  // devices waiting to open these terminals (RFC 0009): counted on the Account button, so a request is not missed
  const [asking, setAsking] = useState(0)
  useEffect(() => {
    if (!bridge) return
    bridge.sync.remoteStatus().then((r) => setAsking(r?.pending?.length ?? 0)).catch(() => {})
    return bridge.sync.onEvent((e) => { if (e.type === 'remote' && e.remote) setAsking(e.remote.pending.length) })
  }, [bridge])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  const setShares = useCallback((tabId: string, path: number[], sizes: number[]) => {
    setTabs((all) => all.map((t) => {
      const layout = t.id === tabId ? tabLayout(t) : null
      return layout ? withLayout(t, resize(layout, path, sizes)) : t
    }))
  }, [])

  // Dragging a divider moves the space between the two panes beside it; neither gets smaller than MIN_PANE (RFC 0003).
  const startResize = useCallback((event: ReactMouseEvent, tabId: string, sash: Sash) => {
    if (event.button !== 0) return
    event.preventDefault()
    const area = areaRef.current?.getBoundingClientRect()
    const t = tabsRef.current.find((x) => x.id === tabId)
    const layout = t ? tabLayout(t) : null
    const branch = layout ? branchAt(layout, sash.path) : null
    if (!area || !branch || 'pane' in branch) return
    const across = sash.dir === 'row'
    const total = across ? area.width * sash.node.w : area.height * sash.node.h
    const start = across ? event.clientX : event.clientY
    const sizes = branch.sizes
    const pair = sizes[sash.index] + sizes[sash.index + 1]
    const min = Math.min(pair / 2, (across ? MIN_PANE.w : MIN_PANE.h) / total)
    const move = (e: MouseEvent) => {
      const delta = ((across ? e.clientX : e.clientY) - start) / total
      const first = Math.max(min, Math.min(pair - min, sizes[sash.index] + delta))
      const next = [...sizes]
      next[sash.index] = first
      next[sash.index + 1] = pair - first
      setShares(tabId, sash.path, next)
    }
    const stop = () => {
      setMovingPanes(false)
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', stop)
      document.body.classList.remove('resizing', 'resizing-row', 'resizing-column')
    }
    setMovingPanes(true) // a page would take the mouse from the divider
    document.body.classList.add('resizing', `resizing-${sash.dir}`)
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', stop)
  }, [setShares])

  // The same from the keyboard (arrow keys on a focused divider), and a double-click shares the space evenly.
  const nudgeSash = useCallback((tabId: string, sash: Sash, step: number) => {
    const t = tabsRef.current.find((x) => x.id === tabId)
    const layout = t ? tabLayout(t) : null
    const branch = layout ? branchAt(layout, sash.path) : null
    if (!branch || 'pane' in branch) return
    if (step === 0) {
      setShares(tabId, sash.path, branch.sizes.map(() => 1 / branch.sizes.length))
      return
    }
    const pair = branch.sizes[sash.index] + branch.sizes[sash.index + 1]
    const first = Math.max(pair * 0.1, Math.min(pair * 0.9, branch.sizes[sash.index] + step))
    const next = [...branch.sizes]
    next[sash.index] = first
    next[sash.index + 1] = pair - first
    setShares(tabId, sash.path, next)
  }, [setShares])

  const focusPane = useCallback(() => {
    if (paneId) setTimeout(() => (pageHandles.current.get(paneId) ?? handles.current.get(paneId))?.focus(), 0)
  }, [paneId])
  const closePalette = useCallback(() => {
    setShowPalette(false)
    focusPane()
  }, [focusPane])

  const registerHandle = useCallback((id: string, handle: PaneHandle | null) => {
    if (handle) handles.current.set(id, handle)
    else handles.current.delete(id)
  }, [])

  const openAssistant = useCallback(() => setPanel('assistant'), [])

  const lastFailure = useMemo(() => (paneId ? (commands[paneId] ?? []).find((c) => c.exitCode !== 0 && c.exitCode !== null) ?? null : null), [commands, paneId])

  if (!bridge) {
    return (
      <main className="app dark">
        <aside className="rail" aria-label="Workspace navigation">
          <span className="brand-mark" aria-label="Eloterm"><TerminalSquare size={18} strokeWidth={2.2} /></span>
        </aside>
        <section className="workspace browser-only">
          <div className="browser-notice">
            <h1>Eloterm runs as a desktop app</h1>
            <p>The terminal needs the desktop app to start real shells on this machine. Start it with:</p>
            <pre>npm run electron:dev</pre>
            <p>To reach a session running on another machine from a browser, use the web client served by the Eloterm service.</p>
          </div>
        </section>
      </main>
    )
  }

  const consentNeeded = settings?.shellIntegration === null
  // pages are drawn above the window, so whatever covers the panes has to say so here (RFC 0016)
  const pagesCovered = Boolean(movingPanes || newMenu || showHistory || showPalette || picture || showRecordings || asks.length || showWorkspaces || questions.length || showSettings || screensaver || markMenu)

  return (
    <main className={['app', dark && 'dark', look && `look-${look.id}`, look?.crt && 'crt'].filter(Boolean).join(' ')} style={terminalBackground}>
      <aside className="rail" aria-label="Workspace navigation">
        {/* the menu lives here instead of a menu bar, as in code editors; macOS keeps its menu at the top of the screen (RFC 0004) */}
        {bridge.platform === 'darwin' ? (
          <span className="brand-mark" aria-label="Eloterm"><TerminalSquare size={18} strokeWidth={2.2} /></span>
        ) : (
          <button className="rail-button" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); bridge.app.popupMenu('app', r.left, r.bottom + 2) }} aria-label="Application menu" aria-haspopup="menu" title="Menu: File, Edit, View, Terminal, Help">
            <Menu size={18} />
          </button>
        )}
        <div className="rail-spacer" />
        <button className={panel === 'processes' ? 'rail-button active' : 'rail-button'} onClick={() => setPanel(panel === 'processes' ? null : 'processes')} aria-label="Processes" title="Processes">
          <TerminalSquare size={18} />
        </button>
        <button className="rail-button" onClick={() => setShowHistory(true)} aria-label="Search history" title="Search history (Ctrl+R)">
          <History size={18} />
        </button>
        <button className={panel === 'runbooks' ? 'rail-button active' : 'rail-button'} onClick={() => setPanel(panel === 'runbooks' ? null : 'runbooks')} aria-label="Runbooks" title="Runbooks">
          <ListChecks size={18} />
        </button>
        <button className={panel === 'changes' ? 'rail-button active' : 'rail-button'} onClick={() => setPanel(panel === 'changes' ? null : 'changes')} aria-label="Changes" title="Changes (Ctrl+Shift+G)">
          <GitBranch size={18} />
        </button>
        <button className={panel === 'assistant' ? 'rail-button active' : 'rail-button'} onClick={() => setPanel(panel === 'assistant' ? null : 'assistant')} aria-label="Assistant" title="Assistant (Ctrl+Shift+A)">
          <Bot size={18} />
        </button>
        <div className="rail-fill" />
        <button className={panel === 'account' ? 'rail-button active' : 'rail-button'} onClick={() => setPanel(panel === 'account' ? null : 'account')} aria-label={asking ? `Account and sync: ${asking} waiting to be allowed` : 'Account and sync'} title={asking ? 'A device asks to open your terminals' : 'Account and sync'}>
          <UserRound size={18} />
          {asking > 0 && <span className="rail-badge">{asking}</span>}
        </button>
        <button className={panel === 'extensions' ? 'rail-button active' : 'rail-button'} onClick={() => setPanel(panel === 'extensions' ? null : 'extensions')} aria-label="Extensions" title="Extensions (Ctrl+Shift+X)">
          <Puzzle size={18} />
        </button>
        <button className="rail-button" onClick={() => setShowSettings('general')} aria-label="Settings" title="Settings (Ctrl+,)">
          <SettingsIcon size={18} />
        </button>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div className="tabs" role="tablist" aria-label="Terminal tabs">
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={t.id === activeTab}
                className={t.id === activeTab ? 'tab active' : 'tab'}
                onClick={() => { setActiveTab(t.id); setFocusedPane(t.panes[0]) }}
                onDoubleClick={() => setRenaming(t.id)}
                title="Double-click to rename; drag to move"
                draggable={renaming !== t.id}
                onDragStart={(e) => { setDragging(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.title) }}
                onDragOver={(e) => { if (dragging && dragging !== t.id) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } }}
                onDrop={(e) => { e.preventDefault(); if (dragging) moveTab(dragging, tabs.findIndex((x) => x.id === t.id)) }}
                onDragEnd={() => setDragging(null)}
              >
                {t.private ? <Lock size={12} className="tab-icon" /> : t.panes.some((p) => sessions[p]?.ssh) ? <Server size={12} className="tab-icon" /> : <span className={t.panes.some((p) => sessions[p]?.running) ? 'tab-dot busy' : 'tab-dot'} />}
                {renaming === t.id ? (
                  <input
                    className="tab-rename"
                    autoFocus
                    defaultValue={t.title}
                    aria-label="Tab name"
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      e.stopPropagation()
                      if (e.key === 'Enter') renameTab(t.id, e.currentTarget.value)
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                    onBlur={(e) => renameTab(t.id, e.target.value)}
                  />
                ) : (
                  <span className="tab-title">{t.title}</span>
                )}
                {t.panes.some((p) => sessions[p]?.recording) && <span className="tab-recording" role="img" aria-label="Recording" title="Recording" />}
                {t.panes.some((p) => aiTools[p]) && <Bot size={12} className="tab-icon" />}
                <X size={13} className="tab-close" aria-label={`Close ${t.title}`} onClick={(event) => { event.stopPropagation(); closeTab(t.id) }} />
              </button>
            ))}
            <button className="icon-button add-tab" onClick={() => addTab()} aria-label="New terminal" title="New terminal (Ctrl+Shift+T)">
              <Plus size={16} />
            </button>
            <div className="new-menu-anchor">
              <button className={newMenu ? 'icon-button active' : 'icon-button'} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setNewMenu((v) => (v ? null : { x: r.left, y: r.bottom + 4 })) }} aria-label="Open a terminal from a profile" aria-expanded={Boolean(newMenu)} title="Profiles and SSH hosts">
                <ChevronDown size={14} />
              </button>
              {newMenu && (
                <div className="new-menu" role="menu" style={{ left: Math.min(newMenu.x, window.innerWidth - 250), top: newMenu.y }} onMouseLeave={() => setNewMenu(null)} onKeyDown={(e) => e.key === 'Escape' && setNewMenu(null)}>
                  <button role="menuitem" onClick={() => { setNewMenu(null); addTab(true) }}><Lock size={12} /> Private terminal</button>
                  {(settings?.profiles ?? []).map((p) => (
                    <button role="menuitem" key={p.id} onClick={() => { setNewMenu(null); addTab(false, p) }}>
                      {p.kind === 'ssh' ? <Server size={12} /> : <TerminalSquare size={12} />} {p.name}
                    </button>
                  ))}
                  <button role="menuitem" className="new-menu-manage" onClick={() => { setNewMenu(null); setShowSettings('profiles') }}>Manage profiles…</button>
                </div>
              )}
            </div>
          </div>
          <div className="top-actions">
            <button className={tab && tab.panes.length > 1 ? 'icon-button active' : 'icon-button'} onClick={() => splitPane('right')} onContextMenu={(e) => { e.preventDefault(); bridge.app.popupMenu('pane', e.clientX, e.clientY) }} aria-label="Split terminal" title="Split right (Ctrl+Shift+D); Split down (Ctrl+Shift+E); right-click for more">
              <Columns2 size={16} />
            </button>
            <button className="icon-button" onClick={() => runShortcut('toggle-theme')} aria-label="Toggle theme" title="Toggle theme">
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button className={panel ? 'icon-button active' : 'icon-button'} onClick={() => setPanel(panel ? null : 'processes')} aria-label="Toggle side panel" title="Toggle side panel (Ctrl+Shift+B)">
              <PanelRightClose size={16} />
            </button>
          </div>
        </header>

        {consentNeeded && (
          <div className="banner" role="region" aria-label="Shell integration">
            <div>
              <strong>Turn on shell integration?</strong> Eloterm loads a small script into each new shell, after your own setup,
              so it can keep command history, mark finished commands and see which command failed. Nothing leaves this computer.
            </div>
            <button className="text-button primary" onClick={() => bridge.settings.update({ shellIntegration: true })}>Turn on</button>
            <button className="text-button" onClick={() => bridge.settings.update({ shellIntegration: false })}>Not now</button>
          </div>
        )}
        {askRemote && paneId && (
          <div className="banner" role="region" aria-label="Shell integration on this host">
            <div>
              <strong>Turn on shell integration for {askRemote}?</strong> Eloterm types one line into its shell, which keeps a small
              script in memory until you disconnect. Commands there then get marks and go into this computer's history.
            </div>
            <button className="text-button primary" onClick={() => { joinRemote(paneId, askRemote, { asked: true }); focusPane() }}>Turn on</button>
            <button className="text-button" onClick={() => {
              const { on, off } = settings!.sshIntegration
              void bridge.settings.update({ sshIntegration: { on, off: [...off, askRemote] } })
              setRemotePrompts((all) => ({ ...all, [paneId]: null }))
              focusPane()
            }}>Not now</button>
          </div>
        )}
        {settings?.shellIntegration && session && !session.integrated && !session.agent && !session.ssh && !session.remote && (
          <div className="banner subtle">
            <div>This terminal started before shell integration was on.</div>
            <button className="text-button" onClick={async () => { await addTab(tab?.private); if (tab) closeTab(tab.id) }}>Restart it</button>
          </div>
        )}
        {agentsWaiting.map((name) => (
          <div className="banner" role="region" aria-label="Outside agent" key={name}>
            <div>
              <strong>{name}</strong> wants to use your terminals through Eloterm's MCP server: list them, read what they show
              and put commands on the line for you to run. It cannot run or type anything, nor see private tabs.
            </div>
            <button className="text-button primary" onClick={() => bridge?.ai.agents('approve', name)}>Allow</button>
            <button className="text-button" onClick={() => bridge?.ai.agents('deny', name)}>Deny</button>
          </div>
        ))}
        {!consentNeeded && appInfo?.packaged && settings?.updates?.auto === null && (
          <div className="banner" role="region" aria-label="Updates">
            <div>
              <strong>Check for updates automatically?</strong> Eloterm asks GitHub for the latest version a few times a day.
              GitHub sees your IP address and this version; nothing else is sent. Help → Check for Updates works either way.
            </div>
            <button className="text-button primary" onClick={() => bridge.settings.update({ updates: { auto: true } })}>Turn on</button>
            <button className="text-button" onClick={() => bridge.settings.update({ updates: { auto: false } })}>Not now</button>
          </div>
        )}
        {/* each step of an update waits for a click: download, install, restart (RFC 0002) */}
        {update?.phase === 'available' && updateLater !== update.next && (
          <div className="banner" role="status">
            <div>
              <strong>Eloterm {update.next} is available.</strong>{' '}
              {update.canDownload
                ? update.kind === 'self' ? 'Download it now; it installs when Eloterm restarts.' : 'Download it now and install it here; the system asks for your password.'
                : 'This copy is updated by your package manager, or with the new package from the release page.'}
              {update.message && <span className="banner-error"> {update.message}</span>}
            </div>
            {update.canDownload && <button className="text-button primary" onClick={() => bridge.updates.download().catch((e: Error) => setNotice(e.message))}>Download {update.next}</button>}
            {update.url && <button className={update.canDownload ? 'text-button' : 'text-button primary'} onClick={() => bridge.app.openExternal(update.url as string)}>Open the release</button>}
            <button className="text-button" onClick={() => setUpdateLater(update.next ?? null)}>Later</button>
          </div>
        )}
        {update?.phase === 'downloading' && updateLater !== update.next && (
          <div className="banner" role="status">
            <div><strong>Downloading Eloterm {update.next}</strong> {update.percent ? `(${update.percent}%)` : ''}</div>
            <progress className="banner-progress" max={100} value={update.percent ?? 0} aria-label="Download progress" />
            <button className="text-button" onClick={() => setUpdateLater(update.next ?? null)}>Hide</button>
          </div>
        )}
        {update?.phase === 'ready' && updateLater !== update.next && (
          <div className="banner" role="status">
            {update.kind === 'self' ? (
              <div><strong>Eloterm {update.next} is ready.</strong> Restart to finish updating. Your terminals keep running in the background.</div>
            ) : (
              <div>
                <strong>Eloterm {update.next} is downloaded and checked.</strong> Installing asks for your password.
                {update.message && <span className="banner-error"> {update.message}</span>}
              </div>
            )}
            <button className="text-button primary" onClick={() => bridge.updates.install().catch((e: Error) => setNotice(e.message))}>{update.kind === 'self' ? 'Restart to update' : 'Install now'}</button>
            {update.file && <button className="text-button" onClick={() => bridge.updates.showFile().catch(() => {})}>Show the file</button>}
            <button className="text-button" onClick={() => setUpdateLater(update.next ?? null)}>Later</button>
          </div>
        )}
        {update?.phase === 'installing' && (
          <div className="banner" role="status"><div><strong>Installing Eloterm {update.next}…</strong> Answer the password prompt to continue.</div></div>
        )}
        {update?.phase === 'installed' && updateLater !== update.next && (
          <div className="banner" role="status">
            <div><strong>Eloterm {update.next} is installed.</strong> Restart to use it. Your terminals keep running in the background.</div>
            <button className="text-button primary" onClick={() => bridge.updates.restart().catch((e: Error) => setNotice(e.message))}>Restart Eloterm</button>
            <button className="text-button" onClick={() => setUpdateLater(update.next ?? null)}>Later</button>
          </div>
        )}
        {appInfo && appInfo.hostVersion !== appInfo.version && (
          <div className="banner subtle" role="status">
            <div>
              Your terminals run in a background process from {appInfo.hostVersion ? `version ${appInfo.hostVersion}` : 'an older version'}, so
              some features of {appInfo.version} may not work until it restarts. Restarting it ends the running terminals.
            </div>
            <button className="text-button" onClick={() => {
              if (window.confirm('End all running terminals and restart the background process?')) bridge.app.endAllSessions().catch(() => {})
            }}>Restart background process</button>
          </div>
        )}
        {notice && <div className="banner subtle" role="status"><div>{notice}</div><button className="text-button" onClick={() => setNotice(null)}>Dismiss</button></div>}
        {hostDown && <div className="banner warning">Lost the connection to the Eloterm host. Reconnecting…</div>}

        <div className={panel ? 'main-grid' : 'main-grid no-panel'}>
          <section ref={areaRef} className={tab && tab.panes.length > 1 ? 'terminal-area split' : 'terminal-area'}>
            {tabs.map((t) => {
              const layout = tabLayout(t)
              if (!layout) return null
              const { panes, sashes } = measure(layout)
              const pct = (n: number) => `${n * 100}%`
              return (
                <div key={t.id} className="tab-panes" hidden={t.id !== activeTab}>
                  {/* panes keep one order in the page whatever the layout, so moving one never restarts its terminal */}
                  {[...t.panes].sort().map((id) => {
                    const r = panes[id]
                    if (!r) return null
                    const edges = `${r.x > 0.0001 ? ' edge-left' : ''}${r.y > 0.0001 ? ' edge-top' : ''}`
                    return (
                      <div key={id} className={`pane-slot${edges}`} style={{ left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) }}>
                        <TerminalPane
                          sessionId={id}
                          title={[sessions[id]?.shell ?? 'shell', t.panes.length > 1 ? baseName(cwds[id] ?? sessions[id]?.cwd, home) : ''].filter(Boolean).join(' · ')}
                          dark={dark}
                          appearance={appearance}
                          focused={t.id === activeTab && id === paneId && !pages[id]}
                          covered={Boolean(pages[id])}
                          ctrlR={settings?.history.ctrlR ?? true}
                          onFocus={() => setFocusedPane(id)}
                          onShortcut={runShortcut}
                          onMarkClick={(entry, output, x, y) => setMarkMenu({ entry, output, x, y })}
                          cwd={cwds[id] ?? sessions[id]?.cwd ?? null}
                          local={!sessions[id]?.ssh && !sessions[id]?.remote && !sshTo[id]}
                          sshHost={sshHostOf(id)}
                          remoteShell={sessions[id]?.remoteShell ?? null}
                          onRemotePrompt={() => onRemotePrompt(id)}
                          onOpenFile={(target) => openFile({ ...target, sessionId: id })}
                          onOpenLink={(url) => { bridge.browser.link(id, url).catch((e) => setNotice(errorText(e))) }}
                          production={productionHost(id)}
                          onDestructive={(command, reason) => askDestructive(productionHost(id) ?? 'this host', command, reason)}
                          typingInAll={t.panes.length > 1 && typingIn.includes(t.id)}
                          onTyped={(data) => { for (const other of t.panes) if (other !== id && !pages[other]) handles.current.get(other)?.receive(data) }}
                          onClose={t.panes.length > 1 ? () => closePane(id) : undefined}
                          onMenu={(x, y) => bridge.app.popupMenu('pane', x, y)}
                          registerHandle={registerHandle}
                        />
                        {pages[id] && (
                          <BrowserPane
                            pane={id}
                            page={pages[id]}
                            found={found[id] ?? null}
                            focused={t.id === activeTab && id === paneId}
                            visible={t.id === activeTab}
                            covered={pagesCovered}
                            onFocus={() => setFocusedPane(id)}
                            onClose={() => closePage(id)}
                            onMenu={(x, y) => bridge.app.popupMenu('pane', x, y)}
                            registerPage={registerPage}
                          />
                        )}
                      </div>
                    )
                  })}
                  {sashes.map((sash) => (
                    <div
                      key={`${sash.path.join('.')}:${sash.index}`}
                      className={`sash ${sash.dir}`}
                      role="separator"
                      tabIndex={0}
                      aria-orientation={sash.dir === 'row' ? 'vertical' : 'horizontal'}
                      aria-label="Resize terminals"
                      title="Drag to resize; double-click to share evenly"
                      style={sash.dir === 'row'
                        ? { left: pct(sash.rect.x), top: pct(sash.rect.y), height: pct(sash.rect.h) }
                        : { left: pct(sash.rect.x), top: pct(sash.rect.y), width: pct(sash.rect.w) }}
                      onMouseDown={(e) => startResize(e, t.id, sash)}
                      onDoubleClick={() => nudgeSash(t.id, sash, 0)}
                      onKeyDown={(e) => {
                        const keys: Record<string, number> = sash.dir === 'row' ? { ArrowLeft: -0.05, ArrowRight: 0.05 } : { ArrowUp: -0.05, ArrowDown: 0.05 }
                        const step = keys[e.key]
                        if (step) { e.preventDefault(); nudgeSash(t.id, sash, step) }
                      }}
                    />
                  ))}
                </div>
              )
            })}
          </section>

          {panel === 'processes' && <ProcessPanel sessionId={paneId} commands={paneId ? commands[paneId] ?? [] : []} onRun={putOnLine} nameOf={(id) => tabs.find((t) => t.panes.includes(id))?.title ?? 'terminal'} onShow={showSession} onOpenPage={(url) => openPage(paneId, url)} />}
          {/* stays mounted so a run goes on while another panel is open */}
          <div className="panel-slot" hidden={panel !== 'runbooks'}>
            <RunbooksPanel sessionId={paneId} terminal={tab?.title ?? 'this terminal'} request={runbookRequest} allow={allowStep} />
          </div>
          {panel === 'changes' && <ChangesPanel cwd={cwd} sessionId={paneId} git={git} onRefresh={refreshGit} onAsk={askAssistant} onOpenSettings={() => setShowSettings('git')} />}
          {/* stays mounted so a running agent's steps and approvals are kept while another panel is open */}
          {settings && (
            <div className="panel-slot" hidden={panel !== 'assistant'}>
            <AssistantPanel
              settings={settings}
              tab={tab}
              sessionId={paneId}
              cwd={cwd}
              git={git}
              lastFailure={lastFailure}
              seed={assistantSeed}
              onPutOnLine={putOnLine}
              onTabContext={(patch: Partial<Tab>) => tab && setTabs((all) => all.map((t) => (t.id === tab.id ? { ...t, ...patch } : t)))}
              onOpenSettings={() => setShowSettings('general')}
              onAttention={openAssistant}
              onOpenChanges={() => setPanel('changes')}
            />
            </div>
          )}
          {panel === 'account' && settings && <AccountPanel settings={settings} />}
          {panel === 'extensions' && <ExtensionsPanel status={extensions} showOutput={extensionOutput} onShowOutput={setExtensionOutput} />}
        </div>

        <StatusBar
          session={session}
          cwd={cwd}
          home={home}
          git={git}
          aiTool={paneId ? aiTools[paneId] ?? null : null}
          onGitClick={() => setPanel('changes')}
          typingInAll={tab && tab.panes.length > 1 && typingIn.includes(tab.id) ? tab.panes.length : 0}
          onStopTypingInAll={() => { runShortcut('type-in-all'); focusPane() }}
          onStopRecording={() => { toggleRecording(); focusPane() }}
          extensionItems={extensions?.statusItems}
          onExtensionItem={(item: ExtensionStatusItem) => { if (item.command) bridge.extensions.run(item.command, item.args).catch(() => {}) }}
        />
      </section>

      {showHistory && (
        <HistorySearch
          sessionId={paneId}
          cwd={cwd}
          home={home}
          onClose={() => { setShowHistory(false); focusPane() }}
          onPick={(command) => { setShowHistory(false); putOnLine(command) }}
        />
      )}
      {showPalette && (
        <CommandPalette
          home={home}
          tabs={tabs.map((t) => ({ id: t.id, title: t.title, folder: cwds[t.panes[0]] ?? sessions[t.panes[0]]?.cwd ?? '' }))}
          profiles={settings?.profiles ?? []}
          onAction={(id) => { closePalette(); runShortcut(id) }}
          onTab={(id) => { closePalette(); const to = tabs.find((t) => t.id === id); if (to) showSession(to.panes[0]) }}
          onProfile={(p) => { closePalette(); addTab(false, p) }}
          onWorkspace={(w) => { closePalette(); openWorkspace(w) }}
          onRunbook={(r) => { closePalette(); setPanel('runbooks'); setRunbookRequest({ id: r.id, key: Date.now() }) }}
          onCommand={(command) => { closePalette(); putOnLine(command) }}
          onClose={closePalette}
        />
      )}
      {picture && <PictureDialog file={picture} onEditor={() => { setPicture(null); focusPane(); openInEditor(picture) }} onClose={() => { setPicture(null); focusPane() }} />}
      {showRecordings && <RecordingsDialog appearance={appearance} dark={dark} onClose={() => { setShowRecordings(false); focusPane() }} />}
      {asks[0] && (
        <GuardDialog
          key={asks.length}
          host={asks[0].host}
          command={asks[0].command}
          reason={asks[0].reason}
          onAnswer={(run) => { asks[0].answer(run); setAsks((all) => all.slice(1)); focusPane() }}
        />
      )}
      {showWorkspaces && (
        <WorkspacesDialog
          home={home}
          current={tabs.map((t) => {
            const layout = tabLayout(t)
            return { title: t.title, private: t.private, profile: t.profile, panes: t.panes.map((p) => ({ cwd: cwds[p] ?? sessions[p]?.cwd ?? null })), ...(layout && t.panes.length > 1 ? { layout: toSaved(layout, t.panes) } : {}) }
          })}
          syncing={Boolean(settings?.sync.enabled && settings.sync.kinds.workspaces)}
          onOpen={(w) => { setShowWorkspaces(false); openWorkspace(w) }}
          onClose={() => setShowWorkspaces(false)}
        />
      )}
      {questions[0] && (
        <ExtensionPrompt
          key={questions[0].id}
          prompt={questions[0]}
          onAnswer={(value) => {
            const asked = questions[0]
            setQuestions((q) => q.slice(1))
            bridge.extensions.answer(asked.id, value).catch(() => {})
          }}
        />
      )}
      {showSettings && settings && <SettingsDialog settings={settings} initialSection={showSettings} onClose={() => setShowSettings(false)} onPreviewScreensaver={(kind) => { setShowSettings(false); setScreensaver(kind) }} />}
      {screensaver && <Screensaver kind={screensaver} sessions={Object.keys(sessions).length} />}
      {markMenu && (
        <div className="overlay transparent" onMouseDown={() => setMarkMenu(null)}>
          <div className="mark-menu" style={{ left: Math.max(8, Math.min(markMenu.x - 160, window.innerWidth - 328)), ...(markMenu.y > window.innerHeight - 260 ? { bottom: window.innerHeight - markMenu.y + 8 } : { top: markMenu.y + 8 }) }} onMouseDown={(e) => e.stopPropagation()}>
            <code>{markMenu.entry.command}</code>
            <button className="text-button" onClick={() => { void copyText(markMenu.entry.command ?? ''); setMarkMenu(null) }}>Copy command</button>
            <button className="text-button" onClick={() => { putOnLine(markMenu.entry.command ?? ''); setMarkMenu(null) }}>Put on the line</button>
            <button className="text-button" onClick={() => { markMenu.output.copy(); setMarkMenu(null) }}>Copy output</button>
            {markMenu.output.state !== 'short' && (
              <button className="text-button" onClick={() => { markMenu.output.toggle(); setMarkMenu(null) }}>{markMenu.output.state === 'folded' ? 'Show all output' : 'Fold output'}</button>
            )}
            {markMenu.entry.exitCode !== 0 && (
              <button className="text-button" onClick={() => { askAssistant('fix'); setMarkMenu(null) }}>Ask why it failed</button>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
