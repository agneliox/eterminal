// Shapes shared by the page and the Electron bridge (electron/preload.cjs).
import type { Layout, SavedLayout } from './layout'

export type SessionInfo = {
  id: string
  name: string
  shell: string
  cwd: string
  pid: number
  cols: number
  rows: number
  private: boolean
  integrated: boolean
  createdAt: number
  exited: boolean
  exitCode: number | null
  controller: string | null
  running: boolean
  agent: boolean
  profile?: string | null
  ssh?: string | null // user@host of an SSH session (RFC 0003)
  remoteShell?: string | null // the machine whose shell has shell integration over ssh (RFC 0006)
  recording?: boolean // the person is recording it (RFC 0015)
  remote?: boolean // a session of another machine, opened from this window (RFC 0009)
  machine?: string
}

export type CommandEntry = {
  id: string
  command: string | null
  recorded: boolean
  saved?: boolean
  cwd: string | null
  startedAt: number
  durationMs: number | null
  exitCode: number | null
  sessionId: string | null
  tabTitle: string | null
  device: string | null
  host: string | null
  branch: string | null
  outputTail?: string | null
  remote?: string // it ran in an SSH terminal, on this machine (RFC 0006)
  cut?: boolean // the connection ended before the command did
  deleted?: boolean
}

export type ProcessInfo = { pid: number; name: string; command: string; state: string; cpu: number; memory: number; foreground: boolean }

export type SessionStats = {
  processes: ProcessInfo[]
  cpu: number
  memory: number
  uptimeMs: number
  cwd: string | null
  foreground: { pid: number; name: string; command: string } | null
}

export type HostEvent =
  | { t: 'data'; id: string; data: string }
  | { t: 'exit'; id: string; code: number }
  | { t: 'cwd'; id: string; cwd: string }
  | { t: 'command-start'; id: string; command: string | null; cwd: string; remote?: string }
  | { t: 'command'; id: string; entry: CommandEntry }
  | { t: 'sessions'; sessions: SessionInfo[] }
  | { t: 'control'; id: string; controller: string | null; kind: string | null }
  | { t: 'agents'; status: AgentsStatus }
  | { t: 'machines'; machines: MachineState[] }
  | { t: 'show-session'; id: string }
  | { t: 'browse'; id: string | null; url: string }
  | { t: 'recording-stopped'; id: string; reason: 'person' | 'ended' | 'full' | 'disk' }
  | { t: 'host-disconnected' }
  | { t: 'host-reconnected' }

// Eloterm as an MCP server for outside agents (RFC 0008).
export type AgentsStatus = { enabled: boolean; approved: string[]; pending: string[]; connected: string[] }

export type AiTask = 'command' | 'suggest' | 'explain' | 'fix' | 'ask' | 'commit' | 'agent'

export type AiContextLevel = 'none' | 'line' | 'commands' | 'output'
export type ApprovalMode = 'ask' | 'safe' | 'folder'
export type ProviderId = 'anthropic' | 'openai' | 'google' | 'ollama' | 'orbit'

export type McpServerConfig = { name: string; command?: string; args?: string[]; url?: string; enabled: boolean; envKeys?: string[] }

// Full themes (RFC 0004): window and terminal colours together, each dark or light.
export type LookId = 'phosphor' | 'amber' | 'neon' | 'paper'
// Screensavers (RFC 0004).
export type ScreensaverKind = 'off' | 'rain' | 'starfield' | 'clock'

// How terminal text looks: colour scheme, font and cursor (RFC 0004).
export type TerminalAppearance = {
  scheme: string
  fontFamily: string
  fontSize: number
  lineHeight: number
  cursorStyle: 'block' | 'bar' | 'underline'
  cursorBlink: boolean
  prompt?: 'shell' | 'themed' // Eloterm's themed prompt, drawn by shell integration (RFC 0004)
}

export type Settings = {
  theme: 'system' | 'dark' | 'light' | LookId
  screensaver: { kind: ScreensaverKind; idleMinutes: number }
  shellIntegration: boolean | null
  sshIntegration: { on: string[]; off: string[] } // user@host of machines the person answered for (RFC 0006)
  keepSessionsRunning: boolean
  history: { enabled: boolean; secretAction: 'mask' | 'drop'; keepFailedOutput: boolean; ctrlR: boolean; keepDays: number }
  ai: {
    provider: ProviderId | null
    models: Record<ProviderId, string>
    baseUrls: { openai: string; ollama: string }
    context: AiContextLevel
    includeGit: boolean
    showBeforeSend: boolean
    approvalMode: ApprovalMode
    allowedFolder: string | null
    networkAllow: string[]
    mcpServers: McpServerConfig[]
    allowedTools: string[]
    agentSandbox: boolean
    agentWorktree: boolean
    taskModels: Partial<Record<AiTask, string>>
    aiToolsNotify: boolean
  }
  git: { codeHost: { github: { clientId: string }; gitlab: { clientId: string; baseUrl: string } } }
  account: { server: string }
  sync: { enabled: boolean; kinds: { settings: boolean; history: boolean; workspaces: boolean; runbooks: boolean; ai: boolean; skills: boolean } }
  telemetry: boolean
  profiles: Profile[]
  terminal: TerminalAppearance
  notifications: { commands: boolean; minSeconds: number }
  editor: string
  guard: { hosts: string[] }
  browser: { links: 'system' | 'eloterm' }
  workspace: Workspace | null
  updates: { auto: boolean | null }
  extensions?: { registry: string; wanted: string[]; settings: Record<string, unknown> }
}

// A named layout that can be opened again, on this or another device (RFC 0003, RFC 0009).
export type SavedWorkspace = { id: string; name: string; updatedAt: number; tabs: { title: string; profile?: string; panes: { cwd: string | null }[]; layout?: SavedLayout }[] }

export type OpenedFile = { opened?: string; terminal?: { title: string; shell: string; args: string[]; cwd: string } }
export type RemoteFile = { sessionId: string; names: string[]; folder: string | null }

// A named way to start a terminal: a shell of its own or an SSH connection (RFC 0003).
export type Profile =
  | { id: string; name: string; kind: 'shell'; shell: string | null; args: string[]; cwd: string | null; production?: boolean }
  | { id: string; name: string; kind: 'ssh'; host: string; user: string | null; port: number | null; identityFile: string | null; production?: boolean }

// A named list of commands run one after another (RFC 0014).
export type Runbook = { id: string; name: string; steps: string[]; updatedAt: number }

// A web page open over a terminal (RFC 0016); an empty address is a page still to be chosen.
export type WebPage = { url: string; title: string; loading: boolean; error: string | null; canBack: boolean; canForward: boolean; private: boolean; reader: boolean; labels: boolean }
// Colours (#rrggbb) and font for the reader view and the link labels.
export type PageLook = { background: string; text: string; quiet: string; link: string; rule: string; label: string; labelText: string; font: string; size: number; leading: number; dark: boolean }
export type PageRect = { x: number; y: number; width: number; height: number }
export type BrowserEvent =
  | { type: 'state'; pane: string; page: WebPage | null }
  | { type: 'found'; pane: string; count: number; at: number }
  | { type: 'key'; pane: string; action: 'address' | 'find' | 'close' }
  | { type: 'focus'; pane: string }
  | { type: 'activity'; pane: string }
  | { type: 'notice'; text: string }

// A port one of the person's terminals listens on (RFC 0003).
export type Port = { port: number; address: string; pid: number; name: string; command: string; sessionId: string }

// A recorded terminal (RFC 0015): each event is the time in seconds, its kind and its data.
export type Recording = { id: string; title: string; startedAt: number; durationMs: number; commands: number; size: number }
export type Cast = { header: { width: number; height: number }; events: [number, string, string][] }

export type Tab = {
  id: string
  title: string
  private: boolean
  panes: string[] // the tab's sessions, in the order of `layout`'s leaves
  layout?: Layout // how the panes share the tab (RFC 0003); a tab saved before layouts existed has none: a row
  profile?: string // the profile id the tab was opened with; a split uses it too
  aiContext?: AiContextLevel
  noAi?: boolean
}

// Where an update stands (RFC 0002): 'self' installs download and install it; a package-manager install only hears of it.
export type UpdateState = {
  phase: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'installing' | 'installed' | 'error' | 'unsupported'
  current: string
  kind: 'self' | 'package-manager' | 'development'
  next?: string
  percent?: number
  url?: string
  message?: string
  checkedAt?: number
  canDownload?: boolean // an available update this copy can download and install itself
  file?: string // a downloaded .deb
}

export type Workspace = { tabs: Tab[]; activeTab: string | null }

export type GitFile = { path: string; index: string; worktree: string; staged: boolean; untracked: boolean; conflict?: boolean }
// One conflict in a file: both sides (and the common base with diff3) with the labels git wrote (RFC 0007).
export type ConflictBlock = { index: number; id: string; oursLabel: string; theirsLabel: string; ours: string; base: string | null; theirs: string }
export type GitStatus = {
  repo: boolean
  root?: string
  branch?: string | null
  upstream?: string | null
  ahead?: number
  behind?: number
  files?: GitFile[]
  operation?: 'merge' | 'rebase' | 'cherry-pick' | 'revert' | null
  incoming?: string | null
}

export type PullRequestInfo = {
  host: 'github' | 'gitlab'
  connected: boolean
  // false when no OAuth app (client ID) is set up for this code host
  canConnect?: boolean
  number?: number
  title?: string
  state?: string
  url?: string
  reviews?: { approved: number; changesRequested: number }
  checks?: { total: number; passed: number; failed: number; pending: number }
  error?: string
}

export type AiEvent =
  | { type: 'text'; requestId: string; text: string }
  | { type: 'done'; requestId: string; text: string; conversationId?: string; commands?: string[] }
  | { type: 'error'; requestId: string; message: string }
  | { type: 'agent-step'; agentId: string; step: AgentStep }
  | { type: 'agent-approval'; agentId: string; approvalId: string; kind: 'command' | 'tool'; detail: string; reason: string }
  | { type: 'agent-decided'; agentId: string; approvalId: string }
  | { type: 'agent-done'; agentId: string; summary: string }
  | { type: 'agent-error'; agentId: string; message: string }

export type AgentStep = { kind: 'thought' | 'command' | 'result' | 'tool' | 'skipped'; text: string; exitCode?: number | null }

// An agent as the person's other devices see it (RFC 0008, RFC 0009).
export type RemoteAgent = {
  id: string
  sessionId: string
  goal: string
  cwd: string
  startedAt: number
  status: 'working' | 'waiting' | 'done' | 'error'
  approval: { approvalId: string; kind: 'command' | 'tool'; detail: string; reason: string } | null
  steps: AgentStep[]
  summary: string | null
}

// An agent's own copy of a repository, a git worktree, and what it changed there (RFC 0008).
export type AgentCopy = {
  id: string
  goal: string
  path: string
  branch: string
  createdAt: number
  broughtAt: number | null
  running: boolean
  error: string | null
  files: { path: string; status: string; added: number | null; removed: number | null }[] // null counts: a binary file
}

// One past agent from the log, for replaying (RFC 0008).
export type AgentRun = {
  id: string
  goal: string
  cwd: string | null
  startedAt: number
  endedAt: number | null
  status: 'done' | 'error' | 'unfinished'
  mode: string | null
  sandbox: boolean
  summary?: string
  steps: { at: number; kind: AgentStep['kind'] | 'asked' | 'decision'; text: string; exitCode?: number | null; reason?: string; decision?: string }[]
}

export type AccountStatus = {
  signedIn: boolean
  server: string
  account?: { id: string; name: string; email?: string | null }
  providers?: string[]
  deviceId?: string
}

export type DeviceInfo = { id: string; name: string; createdAt: number; lastSeenAt: number; current: boolean; online?: boolean }

export type SyncStatus = {
  enabled: boolean
  hasKey: boolean
  lastSyncAt: number | null
  error: string | null
  pending: number
}

export type RemoteStatus = {
  enabled: boolean
  agents?: boolean // approved devices may follow and answer agents (RFC 0008)
  connected: boolean
  hostId: string | null
  fingerprint: string | null
  error: string | null
  viewers: { id: string; name: string; approved: boolean; fingerprint: string; notices?: boolean; attached?: boolean }[]
  pending: { id: string; name: string; fingerprint: string; keyChanged?: boolean }[]
  pairing?: { expiresAt: number } | null // a pairing QR code is shown (RFC 0009)
  paired?: { id: string; name: string; at: number } | null // the last device that came in with it
}

export type MachineState = {
  id: string
  name: string
  phase: 'connecting' | 'waiting' | 'open' | 'denied' | 'closed'
  message?: string
  keyChanged?: boolean
  theirFingerprint?: string
  myFingerprint?: string
  sessions: number
}

type Unsubscribe = () => void

export type ElotermBridge = {
  platform: string
  host: { request: <T = unknown>(message: Record<string, unknown>) => Promise<T>; onEvent: (cb: (e: HostEvent) => void) => Unsubscribe }
  settings: { get: () => Promise<Settings>; update: (patch: unknown) => Promise<Settings>; onChange: (cb: (s: Settings) => void) => Unsubscribe }
  workspace: { save: (w: Workspace) => Promise<boolean> }
  profiles: { sshHosts: () => Promise<{ alias: string; host: string; user: string | null; port: number | null; identityFile: string | null }[]> }
  machines: {
    list: () => Promise<{ id: string; name: string }[]>
    status: () => Promise<MachineState[]>
    open: (machine: { id: string; name: string }) => Promise<MachineState[]>
    close: (id: string) => Promise<MachineState[]>
  }
  workspaces: {
    list: () => Promise<SavedWorkspace[]>
    save: (name: string, tabs: { title: string; private: boolean; panes: { cwd: string | null }[]; layout?: SavedLayout }[]) => Promise<SavedWorkspace>
    delete: (id: string) => Promise<boolean>
    onChange: (cb: (list: SavedWorkspace[]) => void) => Unsubscribe
  }
  runbooks: {
    list: () => Promise<Runbook[]>
    save: (runbook: { id?: string; name: string; steps: string[] }) => Promise<Runbook>
    delete: (id: string) => Promise<boolean>
    runStep: (sessionId: string, command: string) => Promise<{ exitCode: number | null; durationMs: number }>
    onChange: (cb: (list: Runbook[]) => void) => Unsubscribe
  }
  recordings: {
    list: () => Promise<Recording[]>
    read: (id: string) => Promise<Cast>
    delete: (id: string) => Promise<boolean>
    export: (id: string) => Promise<{ file: string; masked: number } | null>
  }
  files: {
    picture: (path: string) => Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string }>
    find: (cwd: string | null, names: string[]) => Promise<(string | null)[]>
    open: (target: { path: string; line: number | null; column: number | null }) => Promise<OpenedFile>
    // a file on the machine an SSH terminal is connected to; the first of the names that exists
    remotePicture: (target: RemoteFile) => Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string }>
    openRemote: (target: RemoteFile & { line: number | null; column: number | null }) => Promise<OpenedFile>
    editors: () => Promise<{ id: string; name: string }[]>
  }
  ports: { list: () => Promise<Port[]>; stop: (port: { port: number; pid: number; sessionId: string }) => Promise<boolean> }
  browser: {
    open: (pane: string, address?: string) => Promise<void>
    link: (pane: string, url: string) => Promise<void> // a clicked link, opened where the settings say
    close: (pane: string) => Promise<void>
    place: (pane: string, rect: PageRect | null) => Promise<void>
    still: (pane: string) => Promise<string | null> // takes the page off the screen and gives a picture of it
    act: (pane: string, action: 'back' | 'forward' | 'reload' | 'stop' | 'focus' | 'copy' | 'paste' | 'select-all' | 'external' | 'find-end' | 'labels' | 'reader') => Promise<void>
    find: (pane: string, text: string, options?: { forward?: boolean; next?: boolean }) => Promise<void>
    look: (look: PageLook) => Promise<void>
    clear: () => Promise<boolean>
    onEvent: (cb: (e: BrowserEvent) => void) => Unsubscribe
  }
  guard: { check: (lines: string[]) => Promise<{ command: string; reason: string } | null> }
  secrets: { set: (name: string, value: string | null) => Promise<boolean>; has: (name: string) => Promise<boolean> }
  // the clipboard through Electron; `selection` is Linux's primary selection (RFC 0003)
  clipboard: {
    readText: (selection?: boolean) => Promise<string>
    write: (data: { text: string; html?: string }, selection?: boolean) => Promise<boolean>
  }
  app: {
    info: () => Promise<{ platform: string; version: string; packaged: boolean; hostVersion: string | null; dark: boolean; home: string }>
    openExternal: (url: string) => Promise<void>
    notify: (title: string, body: string) => Promise<boolean>
    endAllSessions: () => Promise<boolean>
    popupMenu: (kind: 'app' | 'pane' | 'terminal', x: number, y: number, state?: { selection: boolean; link?: boolean }) => Promise<boolean>
    onTheme: (cb: (dark: boolean) => void) => Unsubscribe
    onMenu: (cb: (action: string) => void) => Unsubscribe
  }
  updates: {
    state: () => Promise<UpdateState>
    check: () => Promise<UpdateState>
    install: () => Promise<boolean>
    download: () => Promise<UpdateState>
    restart: () => Promise<boolean>
    showFile: () => Promise<void>
    onState: (cb: (state: UpdateState) => void) => Unsubscribe
  }
  history: {
    search: (filters: Record<string, unknown>) => Promise<CommandEntry[]>
    delete: (id: string) => Promise<boolean>
    clear: () => Promise<boolean>
    importSources: () => Promise<{ shell: string; path: string; imported: string | null }[]>
    import: (path: string) => Promise<{ found: number; added: number }>
  }
  git: {
    status: (cwd: string) => Promise<GitStatus>
    diff: (cwd: string, file: string, staged: boolean) => Promise<string>
    conflicts: (cwd: string, file: string) => Promise<{ path: string; binary: boolean; blocks: ConflictBlock[] }>
    resolveBlock: (cwd: string, file: string, id: string, choice: 'ours' | 'theirs' | 'both' | 'base') => Promise<{ path: string; binary: boolean; blocks: ConflictBlock[] }>
    action: (sessionId: string, cwd: string, action: string, args?: Record<string, unknown>) => Promise<{ exitCode: number | null }>
    pullRequest: (cwd: string) => Promise<PullRequestInfo | null>
    createPullRequest: (cwd: string, input: { title: string; body: string; base: string }) => Promise<PullRequestInfo>
    connectHost: (host: 'github' | 'gitlab') => Promise<boolean>
    disconnectHost: (host: 'github' | 'gitlab') => Promise<boolean>
    hostStatus: () => Promise<{ github: boolean; gitlab: boolean }>
    onDeviceCode: (cb: (info: { host: string; userCode: string; verificationUri: string }) => void) => Unsubscribe
  }
  ai: {
    providers: () => Promise<{ id: ProviderId; name: string; needsKey: boolean }[]>
    preview: (input: Record<string, unknown>) => Promise<{ text: string; masked: number; provider: ProviderId | null }>
    ask: (input: Record<string, unknown>) => Promise<{ requestId: string }>
    cancel: (requestId: string) => Promise<boolean>
    testProvider: (provider: ProviderId) => Promise<{ ok: boolean; message: string; models?: string[] }>
    detectLocal: () => Promise<{ running: boolean; baseUrl: string; models: string[] }>
    startAgent: (input: Record<string, unknown>) => Promise<{ agentId: string; sessionId: string; worktree: { path: string; branch: string } | null }>
    approve: (agentId: string, approvalId: string, decision: 'run' | 'skip' | 'always') => Promise<boolean>
    stopAgent: (agentId: string) => Promise<boolean>
    worktrees: (cwd: string | null) => Promise<AgentCopy[]>
    worktreeDiff: (id: string, file: string) => Promise<{ text: string; cut: boolean }>
    bringWorktree: (id: string, sessionId: string | null, cwd: string) => Promise<{ exitCode: number | null; command: string }>
    discardWorktree: (id: string) => Promise<boolean>
    mcpStatus: () => Promise<{ name: string; connected: boolean; tools: string[]; error?: string }[]>
    agentHistory: () => Promise<AgentRun[]>
    agents: (action: 'status' | 'configure' | 'approve' | 'deny' | 'revoke', value?: string | boolean) => Promise<AgentsStatus>
    mcpServerCommand: () => Promise<{ command: string; args: string[]; env: Record<string, string> }>
    skills: (cwd?: string) => Promise<{ name: string; description: string; path: string }[]>
    deleteConversation: (id: string) => Promise<boolean>
    conversations: () => Promise<{ id: string; title: string; updatedAt: number; messages: { role: string; content: string }[] }[]>
    onEvent: (cb: (e: AiEvent) => void) => Unsubscribe
  }
  account: {
    status: () => Promise<AccountStatus>
    providers: () => Promise<{ id: string; name: string }[]>
    signIn: (provider: string) => Promise<AccountStatus>
    signInWithCode: () => Promise<AccountStatus>
    link: (provider: string) => Promise<AccountStatus>
    unlink: (provider: string) => Promise<AccountStatus>
    devices: () => Promise<DeviceInfo[]>
    revokeDevice: (id: string) => Promise<boolean>
    signOut: () => Promise<boolean>
    deleteAccount: () => Promise<boolean>
    onEvent: (cb: (e: { type: string; userCode?: string; verificationUri?: string; url?: string; message?: string }) => void) => Unsubscribe
  }
  extensions: {
    status: () => Promise<ExtensionsStatus>
    search: (query: string) => Promise<RegistryExtension[]>
    details: (id: string) => Promise<RegistryDetails>
    install: (id: string) => Promise<InstalledExtension>
    installFile: () => Promise<InstalledExtension | null>
    uninstall: (id: string) => Promise<boolean>
    setEnabled: (id: string, enabled: boolean) => Promise<boolean>
    restart: () => Promise<ExtensionsStatus>
    output: (channel: string) => Promise<string>
    run: (command: string, args?: unknown[]) => Promise<unknown>
    answer: (promptId: string, value: unknown) => Promise<boolean>
    openProfile: (profileId: string) => Promise<SessionInfo>
    onEvent: (cb: (e: ExtensionsEvent) => void) => Unsubscribe
  }
  sync: {
    status: () => Promise<SyncStatus>
    enable: () => Promise<{ recoveryKey: string | null; status: SyncStatus }>
    disable: () => Promise<SyncStatus>
    now: () => Promise<SyncStatus>
    recoveryKey: () => Promise<string | null>
    useRecoveryKey: (key: string) => Promise<SyncStatus>
    createPairingCode: () => Promise<string>
    usePairingCode: (code: string) => Promise<SyncStatus>
    remoteStatus: () => Promise<RemoteStatus>
    pairDevice: () => Promise<{ url: string; expiresAt: number }>
    cancelPairing: () => Promise<RemoteStatus>
    setRemote: (enabled: boolean) => Promise<RemoteStatus>
    setAgentControl: (enabled: boolean) => Promise<RemoteStatus>
    approveViewer: (id: string) => Promise<RemoteStatus>
    denyViewer: (id: string) => Promise<RemoteStatus>
    revokeViewer: (id: string) => Promise<RemoteStatus>
    onEvent: (cb: (e: { type: string; status?: SyncStatus; remote?: RemoteStatus }) => void) => Unsubscribe
  }
}

// VS Code extensions (RFC 0011)
export type Verdict = 'works' | 'partial' | 'none'
export type Compatibility = { id: string; verdict: Verdict; level: number; works: string[]; missing: string[]; runsCode: boolean }
export type InstalledExtension = {
  id: string
  name: string
  publisher: string
  version: string
  description: string
  enabled: boolean
  source: { kind: 'open-vsx' | 'file'; verified?: boolean; checked?: boolean; file?: string; registry?: string }
  compat: Compatibility
  state: 'idle' | 'activating' | 'active' | 'failed' | 'off'
  error: string | null
}
export type ExtensionTheme = { id: string; label: string; dark: boolean; extension: string; terminal: Record<string, string>; interface: Record<string, string> }
export type ExtensionStatusItem = { id: string; extension: string; text: string; tooltip: string; command: string | null; args: unknown[]; alignment: number; priority: number; name: string }
export type ExtensionsStatus = {
  registry: string
  running: boolean
  error: string | null
  installed: InstalledExtension[]
  themes: ExtensionTheme[]
  profiles: { extension: string; id: string; title: string }[]
  keybindings: { extension: string; command: string; key: string; when: string | null }[]
  commands: { extension: string; command: string; title: string; category: string | null; ready: boolean }[]
  problems: { extension: string; error: string }[]
  statusItems: ExtensionStatusItem[]
  outputs: { channel: string; name: string; extension: string | null }[]
  wanted: string[]
}
export type RegistryExtension = { id: string; displayName: string; description: string; version: string; verified: boolean; downloads: number | null; icon: string | null }
export type RegistryDetails = { id: string; displayName: string; description: string; version: string; publisher: string; verified: boolean; license: string | null; homepage: string | null; compat: Compatibility | null }
export type ExtensionPrompt =
  | { id: string; kind: 'message'; name: string; level: 'info' | 'warning' | 'error'; message: string; detail: string | null; modal: boolean; items: string[] }
  | { id: string; kind: 'quick-pick'; name: string; title: string; placeholder: string; canPickMany: boolean; items: { label: string; description?: string; detail?: string; separator?: boolean; picked?: boolean }[] }
  | { id: string; kind: 'input-box'; name: string; title: string; prompt: string; placeholder: string; value: string; password: boolean }
export type ExtensionsEvent =
  | { type: 'changed'; status: ExtensionsStatus }
  | { type: 'prompt'; prompt: ExtensionPrompt }
  | { type: 'show-output'; channel: string }
  | { type: 'show-terminal'; id: string }

declare global {
  interface Window {
    eloterm?: ElotermBridge
  }
}
