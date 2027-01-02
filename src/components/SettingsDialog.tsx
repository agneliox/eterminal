// Settings (RFC 0004 themes, RFC 0006 history, RFC 0008 AI, RFC 0010 privacy). Secrets typed here go
// straight to the system keychain; the settings file never holds them.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { eloterm, copyText } from '../bus'
import { LOOKS, SCHEMES, fontStack, listExtensionSchemes, lookFor, terminalTheme } from '../theme'
import type { AgentsStatus, AiTask, McpServerConfig, Profile, ProviderId, ScreensaverKind, Settings, UpdateState } from '../types'

type Section = 'general' | 'profiles' | 'history' | 'ai' | 'mcp' | 'git' | 'privacy'
type Props = { settings: Settings; initialSection?: Section; onClose: () => void; onPreviewScreensaver?: (kind: Exclude<ScreensaverKind, 'off'>) => void }

const PROVIDERS: { id: ProviderId; name: string; keyed: boolean; hint: string }[] = [
  { id: 'anthropic', name: 'Anthropic (Claude)', keyed: true, hint: 'For example claude-sonnet-5-5 or claude-opus-5-5' },
  { id: 'openai', name: 'OpenAI, or any OpenAI-compatible server', keyed: true, hint: 'The model name your account offers' },
  { id: 'google', name: 'Google (Gemini)', keyed: true, hint: 'The Gemini model name your account offers' },
  { id: 'ollama', name: 'Local model (Ollama)', keyed: false, hint: 'A model you pulled, for example qwen3.5:9b' },
  { id: 'orbit', name: 'Eloterm AI (with your Eloterm account, no key needed)', keyed: false, hint: 'Questions go through the Eloterm server to Anthropic; they are not stored, but they are not end-to-end encrypted.' },
]

const TASKS: [AiTask, string][] = [
  ['command', 'Command from words'],
  ['suggest', 'Next-command suggestions'],
  ['explain', 'Explain'],
  ['fix', 'Why did it fail?'],
  ['ask', 'Questions'],
  ['commit', 'Commit messages'],
  ['agent', 'Agents'],
]

function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="setting-row">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  )
}

function ProviderKey({ provider }: { provider: ProviderId }) {
  const bridge = eloterm()!
  const [has, setHas] = useState(false)
  const [value, setValue] = useState('')
  const [test, setTest] = useState<string | null>(null)
  useEffect(() => {
    bridge.secrets.has(`ai.${provider}`).then(setHas)
  }, [bridge, provider])
  return (
    <div className="key-row">
      <input
        className="text-input"
        type="password"
        placeholder={has ? 'Key saved in the system keychain' : 'Paste your API key'}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label={`${provider} API key`}
      />
      <button className="text-button" disabled={!value} onClick={async () => { await bridge.secrets.set(`ai.${provider}`, value); setValue(''); setHas(true) }}>Save key</button>
      {has && <button className="text-button" onClick={async () => { await bridge.secrets.set(`ai.${provider}`, null); setHas(false) }}>Remove</button>}
      <button className="text-button" onClick={async () => { setTest('Checking…'); const r = await bridge.ai.testProvider(provider); setTest(r.message) }}>Test</button>
      {test && <small className="key-test">{test}</small>}
    </div>
  )
}

function McpSettings({ settings }: { settings: Settings }) {
  const bridge = eloterm()!
  const [status, setStatus] = useState<{ name: string; connected: boolean; tools: string[]; error?: string }[]>([])
  const [draft, setDraft] = useState({ name: '', command: '', url: '' })
  useEffect(() => {
    bridge.ai.mcpStatus().then(setStatus).catch(() => setStatus([]))
  }, [bridge, settings.ai.mcpServers])
  const save = (servers: McpServerConfig[]) => bridge.settings.update({ ai: { mcpServers: servers } })
  return (
    <>
      <p className="setting-note">MCP servers give the assistant and agents extra tools. Only add servers you trust; each tool asks before its first use.</p>
      {settings.ai.mcpServers.map((server, index) => {
        const s = status.find((x) => x.name === server.name)
        return (
          <div className="mcp-row" key={server.name}>
            <label className="check"><input type="checkbox" checked={server.enabled} onChange={(e) => save(settings.ai.mcpServers.map((x, i) => (i === index ? { ...x, enabled: e.target.checked } : x)))} /> <strong>{server.name}</strong></label>
            <code>{server.url ?? [server.command, ...(server.args ?? [])].join(' ')}</code>
            <small>{s ? (s.connected ? `${s.tools.length} tools` : s.error ?? 'not connected') : ''}</small>
            <button className="text-button" onClick={() => save(settings.ai.mcpServers.filter((_, i) => i !== index))}>Remove</button>
          </div>
        )
      })}
      <div className="mcp-add">
        <input className="text-input" placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <input className="text-input" placeholder="Command (local), e.g. npx -y @modelcontextprotocol/server-filesystem ~/work" value={draft.command} onChange={(e) => setDraft({ ...draft, command: e.target.value })} />
        <input className="text-input" placeholder="or URL (remote), e.g. https://example.com/mcp" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
        <button
          className="text-button primary"
          disabled={!draft.name || (!draft.command && !draft.url) || settings.ai.mcpServers.some((s) => s.name === draft.name)}
          onClick={() => {
            const parts = draft.command.trim().split(/\s+/).filter(Boolean)
            const server: McpServerConfig = draft.url
              ? { name: draft.name, url: draft.url.trim(), enabled: true }
              : { name: draft.name, command: parts[0], args: parts.slice(1), enabled: true }
            save([...settings.ai.mcpServers, server])
            setDraft({ name: '', command: '', url: '' })
          }}
        >Add server</button>
      </div>
    </>
  )
}

// Importing the shell's own history once (RFC 0006); secrets are masked or dropped as for new commands.
function ImportHistory() {
  const bridge = eloterm()!
  const [list, setList] = useState<{ shell: string; path: string; imported: string | null }[]>([])
  const [result, setResult] = useState<Record<string, string>>({})
  useEffect(() => {
    bridge.history.importSources().then(setList).catch(() => setList([]))
  }, [bridge])
  if (!list.length) return null
  return (
    <>
      <h3 className="setting-heading">Import from your shell</h3>
      {list.map((s) => (
        <div className="mcp-row" key={s.path}>
          <strong>{s.shell}</strong>
          <code>{s.path}</code>
          <small>{result[s.path] ?? (s.imported ? 'imported before' : '')}</small>
          <button
            className="text-button"
            onClick={() => {
              setResult((r) => ({ ...r, [s.path]: 'Importing…' }))
              bridge.history.import(s.path)
                .then((r) => setResult((all) => ({ ...all, [s.path]: `${r.added} added of ${r.found}` })))
                .catch((e: Error) => setResult((all) => ({ ...all, [s.path]: e.message })))
            }}
          >Import</button>
        </div>
      ))}
    </>
  )
}

// Eloterm as an MCP server (RFC 0008): off by default; each agent is allowed by name the first time it connects.
function OutsideAgents() {
  const bridge = eloterm()!
  const [status, setStatus] = useState<AgentsStatus | null>(null)
  const [config, setConfig] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    bridge.ai.agents('status').then(setStatus).catch(() => setStatus(null))
    bridge.ai.mcpServerCommand().then((c) => setConfig(JSON.stringify({ mcpServers: { eloterm: c } }, null, 2)))
    return bridge.host.onEvent((e) => {
      if (e.t === 'agents') setStatus(e.status)
    })
  }, [bridge])
  if (!status) return null
  return (
    <>
      <h3 className="setting-heading">Outside agents</h3>
      <Toggle
        label="Let outside agents use Eloterm's terminals"
        hint="Agents such as Claude Code or Codex can list your terminals, read what they show (secrets masked), open a terminal and put a command on its line. They never run or type anything, and never see private tabs. You allow each agent the first time."
        checked={status.enabled}
        onChange={(v) => bridge.ai.agents('configure', v).then(setStatus)}
      />
      {status.enabled && (
        <>
          <p className="setting-note">Add Eloterm to the agent's MCP servers with this entry (the same for Claude Code, Codex and other MCP clients):</p>
          <pre className="setting-code">{config}</pre>
          <div>
            <button className="text-button" onClick={() => copyText(config).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
        </>
      )}
      {status.approved.length > 0 && <p className="setting-note">Allowed agents:</p>}
      {status.approved.map((name) => (
        <div className="mcp-row" key={name}>
          <strong>{name}</strong>
          <small>{status.connected.includes(name) ? 'connected' : 'not connected'}</small>
          <span />
          <button className="text-button" onClick={() => bridge.ai.agents('revoke', name).then(setStatus)}>Remove</button>
        </div>
      ))}
    </>
  )
}

// A line of sample text in the chosen scheme, for both themes, with its 16 colours (RFC 0004).
// A full theme has one version, so it shows one sample.
function SchemePreview({ scheme, fontFamily, only }: { scheme: string; fontFamily: string; only?: boolean }) {
  const names = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const
  return (
    <div className="scheme-preview">
      {(only === undefined ? [true, false] : [only]).map((dark) => {
        const theme = terminalTheme(scheme, dark)
        const swatch = (name: string) => (theme as Record<string, string>)[name]
        return (
          <div key={String(dark)} className="scheme-sample" style={{ background: theme.background, color: theme.foreground, fontFamily: fontStack(fontFamily) }} aria-label={`${dark ? 'Dark' : 'Light'} version`}>
            <span><span style={{ color: theme.green }}>~/project</span> <span style={{ color: theme.blue }}>main</span> $ ls</span>
            <span className="scheme-swatches">
              {names.map((n) => <i key={n} style={{ background: swatch(n) }} />)}
              {names.map((n) => <i key={`b-${n}`} style={{ background: swatch(`bright${n[0].toUpperCase()}${n.slice(1)}`) }} />)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

type Draft = { kind: 'shell' | 'ssh'; name: string; shell: string; cwd: string; host: string; user: string; port: string; identityFile: string }
const EMPTY_DRAFT: Draft = { kind: 'ssh', name: '', shell: '', cwd: '', host: '', user: '', port: '', identityFile: '' }

// The editor that opens files named in the output (RFC 0003); only those on this computer are offered.
function EditorSetting({ settings }: { settings: Settings }) {
  const bridge = eloterm()!
  const [found, setFound] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    bridge.files.editors().then(setFound).catch(() => setFound([]))
  }, [bridge])
  const missing = !['auto', 'terminal'].includes(settings.editor) && !found.some((e) => e.id === settings.editor)
  return (
    <label className="setting-row">
      <span>Open files in<small>Ctrl+click (Cmd+click on a Mac) a file name in the output to open it at its line.</small></span>
      <select value={settings.editor} onChange={(e) => bridge.settings.update({ editor: e.target.value })}>
        <option value="auto">Automatic{found.length ? ` (${found[0].name})` : ' (in a terminal)'}</option>
        {found.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        {missing && <option value={settings.editor}>{settings.editor} (not found)</option>}
        <option value="terminal">Your terminal editor ($EDITOR)</option>
      </select>
    </label>
  )
}

// The machines where the person answered about shell integration over ssh (RFC 0006).
function SshIntegration({ settings }: { settings: Settings }) {
  const { on, off } = settings.sshIntegration
  const save = (host: string, where: 'on' | 'off' | null) => eloterm()!.settings.update({ sshIntegration: {
    on: [...on.filter((h) => h !== host), ...(where === 'on' ? [host] : [])],
    off: [...off.filter((h) => h !== host), ...(where === 'off' ? [host] : [])],
  } })
  return (
    <>
      {[...on, ...off].sort().map((host) => (
        <div className="setting-row" key={host}>
          <span><code>{host}</code><small>{on.includes(host) ? 'Shell integration turns on when you connect.' : 'Shell integration stays off.'}</small></span>
          <span className="setting-buttons">
            <button className="text-button" aria-label={`Turn ${on.includes(host) ? 'off' : 'on'} for ${host}`} onClick={() => save(host, on.includes(host) ? 'off' : 'on')}>Turn {on.includes(host) ? 'off' : 'on'}</button>
            <button className="text-button" aria-label={`Ask again for ${host}`} onClick={() => save(host, null)}>Ask again</button>
          </span>
        </div>
      ))}
    </>
  )
}

// Hosts marked as production besides the profiles (RFC 0003).
function ProductionHosts({ settings }: { settings: Settings }) {
  const bridge = eloterm()!
  const [host, setHost] = useState('')
  const [error, setError] = useState<string | null>(null)
  const hosts = settings.guard.hosts
  const save = (list: string[]) => bridge.settings.update({ guard: { hosts: list } })
  const add = () => {
    const clean = host.trim().toLowerCase()
    if (!/^[a-z0-9_.:@*%[\]-]+$/.test(clean) || !/[a-z0-9]/.test(clean)) return setError('Enter a host name, an address or a pattern such as *.example.com.')
    setError(null)
    setHost('')
    if (!hosts.includes(clean)) void save([...hosts, clean])
  }
  return (
    <>
      <h3 className="setting-heading">Production hosts</h3>
      <p className="setting-note">A terminal on a production host, or opened from a profile marked Production, has a red frame, and Eloterm asks before commands it knows to be destructive. It is a reminder, not a lock: it cannot know every dangerous command.</p>
      {hosts.map((h) => (
        <div className="setting-row" key={h}>
          <code>{h}</code>
          <button className="text-button" aria-label={`Remove ${h}`} onClick={() => save(hosts.filter((x) => x !== h))}>Remove</button>
        </div>
      ))}
      <form className="key-row" onSubmit={(e) => { e.preventDefault(); add() }}>
        <input className="text-input" aria-label="Production host" placeholder="db.example.com, *.prod.example.com or an ssh alias" value={host} onChange={(e) => setHost(e.target.value)} />
        <button type="submit" className="text-button" disabled={!host.trim()}>Add host</button>
      </form>
      {error && <p className="panel-error" role="alert">{error}</p>}
    </>
  )
}

// Terminal profiles (RFC 0003): shells of their own and SSH hosts, opened from the arrow next to New terminal. SSH runs
// the person's own ssh, which asks for passwords and passphrases in the terminal; Eloterm keeps none.
function Profiles({ settings }: { settings: Settings }) {
  const bridge = eloterm()!
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [found, setFound] = useState<{ alias: string; host: string; user: string | null }[] | null>(null)
  const profiles = settings.profiles
  const save = (list: Profile[]) => bridge.settings.update({ profiles: list })

  const add = () => {
    if (!draft) return
    const name = draft.name.trim() || (draft.kind === 'ssh' ? draft.host.trim() : draft.shell.trim())
    if (!name) return setError('Give the profile a name.')
    let profile: Profile
    if (draft.kind === 'ssh') {
      const host = draft.host.trim()
      if (!/^[A-Za-z0-9_.:%[\]-]+$/.test(host) || host.startsWith('-')) return setError('Enter a host name, an address or an alias from ~/.ssh/config.')
      const port = draft.port.trim() ? Number(draft.port) : null
      if (port !== null && !(Number.isInteger(port) && port > 0 && port < 65536)) return setError('The port must be a number from 1 to 65535.')
      profile = { id: crypto.randomUUID(), name, kind: 'ssh', host, user: draft.user.trim() || null, port, identityFile: draft.identityFile.trim() || null }
    } else {
      profile = { id: crypto.randomUUID(), name, kind: 'shell', shell: draft.shell.trim() || null, args: [], cwd: draft.cwd.trim() || null }
    }
    setError(null)
    setDraft(null)
    save([...profiles, profile])
  }

  const importHost = (h: { alias: string }) => {
    setFound((list) => list?.filter((x) => x.alias !== h.alias) ?? null)
    // the alias keeps every option in ~/.ssh/config (jump hosts, keys) working, since ssh reads it itself
    save([...profiles, { id: crypto.randomUUID(), name: h.alias, kind: 'ssh', host: h.alias, user: null, port: null, identityFile: null }])
  }

  const field = (key: keyof Draft, label: string, placeholder = '') => (
    <label className="setting-row">
      <span>{label}</span>
      <input className="text-input" placeholder={placeholder} value={draft?.[key] ?? ''} onChange={(e) => setDraft((d) => (d ? { ...d, [key]: e.target.value } : d))} />
    </label>
  )

  return (
    <>
      <p className="setting-note">Open a profile from the arrow next to <strong>New terminal</strong>. SSH uses your own <code>ssh</code> and its settings; passwords and passphrases are typed in the terminal and never kept. Profiles sync with your settings.</p>
      {profiles.length === 0 && <p className="setting-note">No profiles yet.</p>}
      {profiles.map((p) => (
        <div className="setting-row" key={p.id}>
          <span>{p.name}<small>{p.kind === 'ssh' ? `ssh ${p.user ? `${p.user}@` : ''}${p.host}${p.port ? ` -p ${p.port}` : ''}` : `${p.shell || 'your login shell'}${p.cwd ? ` in ${p.cwd}` : ''}`}</small></span>
          <label className="check"><input type="checkbox" checked={p.production === true} onChange={(e) => save(profiles.map((x) => (x.id === p.id ? { ...x, production: e.target.checked } : x)))} /> Production</label>
          <button className="text-button" onClick={() => save(profiles.filter((x) => x.id !== p.id))}>Remove</button>
        </div>
      ))}
      {draft ? (
        <div className="profile-form">
          <label className="setting-row">
            <span>Kind</span>
            <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Draft['kind'] })}>
              <option value="ssh">SSH host</option>
              <option value="shell">Shell</option>
            </select>
          </label>
          {field('name', 'Name', draft.kind === 'ssh' ? 'build server' : 'zsh')}
          {draft.kind === 'ssh' ? (
            <>
              {field('host', 'Host', 'build.example.com or an alias')}
              {field('user', 'User', 'optional')}
              {field('port', 'Port', '22')}
              {field('identityFile', 'Key file', 'optional, for example ~/.ssh/id_ed25519')}
            </>
          ) : (
            <>
              {field('shell', 'Program', '/usr/bin/zsh, fish, …')}
              {field('cwd', 'Start in', 'optional folder')}
            </>
          )}
          {error && <p className="panel-error">{error}</p>}
          <div className="row-actions">
            <button className="text-button primary" onClick={add}>Add profile</button>
            <button className="text-button" onClick={() => { setDraft(null); setError(null) }}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="row-actions">
          <button className="text-button" onClick={() => setDraft(EMPTY_DRAFT)}>New profile</button>
          <button className="text-button" onClick={() => bridge.profiles.sshHosts().then((hosts) => setFound(hosts.filter((h) => !profiles.some((p) => p.kind === 'ssh' && p.host === h.alias))))}>Import SSH hosts</button>
        </div>
      )}
      {found && (
        found.length === 0
          ? <p className="setting-note">No new hosts in ~/.ssh/config.</p>
          : found.map((h) => (
            <div className="setting-row" key={h.alias}>
              <span>{h.alias}<small>{h.user ? `${h.user}@` : ''}{h.host}</small></span>
              <button className="text-button" onClick={() => importHost(h)}>Add</button>
            </div>
          ))
      )}
    </>
  )
}

// Web pages in a pane (RFC 0016): where clicked links open, and removing what sites kept.
function WebPages({ settings }: { settings: Settings }) {
  const bridge = eloterm()!
  const [done, setDone] = useState<string | null>(null)
  return (
    <>
      <h3 className="setting-heading">Web pages</h3>
      <label className="setting-row">
        <span>A clicked link opens in<small>Right-click a link to choose each time.</small></span>
        <select value={settings.browser.links} onChange={(e) => bridge.settings.update({ browser: { links: e.target.value } })}>
          <option value="system">Your browser</option>
          <option value="eloterm">Eloterm, over its terminal</option>
        </select>
      </label>
      <div className="setting-row">
        <span>Cookies and site data<small role="status">{done ?? 'Kept on this computer by pages opened in Eloterm. Clearing signs you out of those sites.'}</small></span>
        <button className="text-button" onClick={() => bridge.browser.clear().then(() => setDone('Cleared.'), () => setDone('Could not clear it. Close the open pages and try again.'))}>Clear cookies and site data</button>
      </div>
    </>
  )
}

// Updates (RFC 0002): the automatic check is off until the person agrees; "Check now" always works.
function Updates({ settings }: { settings: Settings }) {
  const bridge = eloterm()!
  const [state, setState] = useState<UpdateState | null>(null)
  useEffect(() => {
    bridge.updates.state().then(setState).catch(() => {})
    return bridge.updates.onState(setState)
  }, [bridge])
  const busy = state?.phase === 'checking' || state?.phase === 'downloading' || state?.phase === 'installing'
  const line = !state ? '' : {
    idle: '',
    checking: 'Looking for a new version…',
    latest: 'You have the latest version.',
    available: state.canDownload ? `Version ${state.next} is available.${state.message ? ` ${state.message}` : ''}` : `Version ${state.next} is available. Install it with your package manager.`,
    downloading: `Downloading ${state.next ?? 'the update'}${state.percent ? ` (${state.percent}%)` : ''}…`,
    ready: state.kind === 'self' ? `Version ${state.next} is ready. Restart to finish updating.` : `Version ${state.next} is downloaded and checked. Installing asks for your password.${state.message ? ` ${state.message}` : ''}`,
    installing: `Installing ${state.next}…`,
    installed: `Version ${state.next} is installed. Restart to use it.`,
    error: state.message ?? 'The check failed.',
    unsupported: state.message ?? 'Updates apply to installed builds.',
  }[state.phase]
  return (
    <>
      <h3 className="setting-heading">Updates</h3>
      <Toggle label="Check for updates automatically" hint="Looks at the project's GitHub Releases at start and every six hours." checked={settings.updates?.auto === true} onChange={(v) => bridge.settings.update({ updates: { auto: v } })} />
      <div className="setting-row">
        <span>Version {state?.current ?? ''}<small>{line}</small></span>
        {state?.phase === 'installed'
          ? <button className="text-button" onClick={() => bridge.updates.restart().catch(() => {})}>Restart Eloterm</button>
          : state?.phase === 'ready'
          ? <button className="text-button" onClick={() => bridge.updates.install().catch(() => {})}>{state.kind === 'self' ? 'Restart to update' : 'Install now'}</button>
          : state?.phase === 'available' && state.canDownload
            ? <button className="text-button" onClick={() => bridge.updates.download().catch(() => {})}>Download {state.next}</button>
          : state?.phase === 'available' && state.url
            ? <button className="text-button" onClick={() => bridge.app.openExternal(state.url as string)}>Open the release</button>
            : <button className="text-button" disabled={busy} onClick={() => bridge.updates.check().then(setState).catch(() => {})}>Check now</button>}
      </div>
    </>
  )
}

const SCREENSAVERS: [Exclude<ScreensaverKind, 'off'>, string][] = [
  ['rain', 'Digital rain'],
  ['starfield', 'Starfield'],
  ['clock', 'Clock'],
]

export function SettingsDialog({ settings, initialSection = 'general', onClose, onPreviewScreensaver }: Props) {
  const bridge = eloterm()!
  const look = lookFor(settings.theme)
  const saver = settings.screensaver
  const [section, setSection] = useState<Section>(initialSection)
  const update = (patch: unknown) => bridge.settings.update(patch)
  const ai = settings.ai

  return (
    <div className="overlay" role="dialog" aria-label="Settings" onMouseDown={onClose}>
      <div className="dialog settings-dialog" onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="dialog-heading">
          <h2>Settings</h2>
          <button className="pane-action" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="settings-body">
          <nav className="settings-nav">
            {(['general', 'profiles', 'history', 'ai', 'mcp', 'git', 'privacy'] as Section[]).map((s) => (
              <button key={s} className={s === section ? 'active' : ''} onClick={() => setSection(s)}>
                {{ general: 'General', profiles: 'Profiles', history: 'History', ai: 'AI', mcp: 'MCP servers', git: 'Code hosts', privacy: 'Privacy' }[s]}
              </button>
            ))}
          </nav>
          <div className="settings-content">
            {section === 'general' && (
              <>
                <label className="setting-row">
                  <span>Theme</span>
                  <select value={settings.theme} onChange={(e) => update({ theme: e.target.value })}>
                    <option value="system">Follow the system</option>
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                    <optgroup label="Full themes (window and terminal colours together)">
                      {LOOKS.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.dark ? 'dark' : 'light'})</option>)}
                    </optgroup>
                  </select>
                </label>
                <h3 className="setting-heading">Terminal text</h3>
                <label className="setting-row">
                  <span>Colours<small>{look ? `Set by the ${look.name} theme. Pick Dark, Light or Follow the system to choose them here.` : 'Each scheme has a dark and a light version that follow the theme.'}</small></span>
                  <select value={settings.terminal.scheme} disabled={Boolean(look)} onChange={(e) => update({ terminal: { scheme: e.target.value } })}>
                    {SCHEMES.map((scheme) => <option key={scheme.id} value={scheme.id}>{scheme.name}</option>)}
                    {listExtensionSchemes().length > 0 && (
                      <optgroup label="From extensions (one version; their window colours apply when the theme matches)">
                        {listExtensionSchemes().map((scheme) => <option key={scheme.id} value={scheme.id}>{scheme.label}</option>)}
                      </optgroup>
                    )}
                  </select>
                </label>
                <SchemePreview scheme={look ? `look:${look.id}` : settings.terminal.scheme} fontFamily={settings.terminal.fontFamily} only={look?.dark} />
                <label className="setting-row">
                  <span>Font<small>Any installed monospace font; empty uses IBM Plex Mono or the nearest one installed.</small></span>
                  <input className="text-input" placeholder="IBM Plex Mono" value={settings.terminal.fontFamily} onChange={(e) => update({ terminal: { fontFamily: e.target.value } })} />
                </label>
                <label className="setting-row">
                  <span>Font size</span>
                  <select value={settings.terminal.fontSize} onChange={(e) => update({ terminal: { fontSize: Number(e.target.value) } })}>
                    {[10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24].map((size) => <option key={size} value={size}>{size}</option>)}
                  </select>
                </label>
                <label className="setting-row">
                  <span>Line spacing</span>
                  <select value={settings.terminal.lineHeight} onChange={(e) => update({ terminal: { lineHeight: Number(e.target.value) } })}>
                    <option value={1}>Tight</option>
                    <option value={1.15}>Compact</option>
                    <option value={1.25}>Normal</option>
                    <option value={1.4}>Relaxed</option>
                  </select>
                </label>
                <label className="setting-row">
                  <span>Cursor</span>
                  <select value={settings.terminal.cursorStyle} onChange={(e) => update({ terminal: { cursorStyle: e.target.value } })}>
                    <option value="block">Block</option>
                    <option value="bar">Bar</option>
                    <option value="underline">Underline</option>
                  </select>
                </label>
                <Toggle label="Blinking cursor" checked={settings.terminal.cursorBlink} onChange={(v) => update({ terminal: { cursorBlink: v } })} />
                <label className="setting-row">
                  <span>
                    Prompt
                    <small>{settings.shellIntegration === true
                      ? 'The themed prompt shows user, folder and git branch in the theme\'s colours, in place of your shell\'s own. Bash, zsh and fish; applies to new terminals.'
                      : 'The themed prompt needs shell integration (Sessions, below).'}</small>
                  </span>
                  <select value={settings.terminal.prompt ?? 'shell'} disabled={settings.shellIntegration !== true} onChange={(e) => update({ terminal: { prompt: e.target.value } })}>
                    <option value="shell">Your shell's own</option>
                    <option value="themed">Eloterm themed prompt</option>
                  </select>
                </label>
                <EditorSetting settings={settings} />
                <WebPages settings={settings} />
                <h3 className="setting-heading">Notifications</h3>
                <Toggle
                  label="Notify me when a long command ends"
                  hint={settings.shellIntegration === true
                    ? 'Only when you are not looking at its terminal. Shows the command with secrets masked; click it to open the terminal. Never for private tabs.'
                    : 'Needs shell integration (Sessions, below).'}
                  checked={settings.notifications.commands}
                  onChange={(v) => update({ notifications: { commands: v } })}
                />
                <label className="setting-row">
                  <span>When it ran for at least</span>
                  <select value={settings.notifications.minSeconds} disabled={!settings.notifications.commands} onChange={(e) => update({ notifications: { minSeconds: Number(e.target.value) } })}>
                    {[...new Set([10, 30, 60, 300, 900, settings.notifications.minSeconds])].map((s) => <option key={s} value={s}>{s < 60 ? `${s} seconds` : s === 60 ? '1 minute' : `${s / 60} minutes`}</option>)}
                  </select>
                </label>
                <h3 className="setting-heading">Screensaver</h3>
                <label className="setting-row">
                  <span>Screensaver<small>Covers the window after a time without typing. Any key or click brings the sessions back; that key is not sent to the shell. It is not a lock.</small></span>
                  <select value={saver.kind} onChange={(e) => update({ screensaver: { kind: e.target.value } })}>
                    <option value="off">Off</option>
                    {SCREENSAVERS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
                <label className="setting-row">
                  <span>Start after</span>
                  <select value={saver.idleMinutes} disabled={saver.kind === 'off'} onChange={(e) => update({ screensaver: { idleMinutes: Number(e.target.value) } })}>
                    {[1, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m === 1 ? '1 minute' : `${m} minutes`}</option>)}
                  </select>
                </label>
                {onPreviewScreensaver && (
                  <button className="text-button" onClick={() => onPreviewScreensaver(saver.kind === 'off' ? 'rain' : saver.kind)}>
                    {saver.kind === 'off' ? 'Preview digital rain' : `Preview ${SCREENSAVERS.find(([id]) => id === saver.kind)?.[1].toLowerCase()}`}
                  </button>
                )}
                <h3 className="setting-heading">Sessions</h3>
                <Toggle label="Shell integration" hint="Needed for history, command marks and AI. Applies to new terminals." checked={settings.shellIntegration === true} onChange={(v) => update({ shellIntegration: v })} />
                <SshIntegration settings={settings} />
                <Toggle label="Keep sessions running when the window closes" hint="Reopening the window brings back the same tabs and output." checked={settings.keepSessionsRunning} onChange={(v) => update({ keepSessionsRunning: v })} />
                <label className="setting-row">
                  <span>Eloterm service<small>For sign-in, sync and opening terminals from other devices (RFC 0005).</small></span>
                  <input className="text-input" value={settings.account.server} onChange={(e) => update({ account: { server: e.target.value.trim() } })} />
                </label>
                <button className="text-button danger" onClick={() => bridge.app.endAllSessions()}>End all sessions now</button>
                <Updates settings={settings} />
              </>
            )}
            {section === 'profiles' && <><Profiles settings={settings} /><ProductionHosts settings={settings} /></>}
            {section === 'history' && (
              <>
                <Toggle label="Keep command history" checked={settings.history.enabled} onChange={(v) => update({ history: { enabled: v } })} />
                <label className="setting-row">
                  <span>Commands that contain a secret<small>Tokens, keys and passwords are found by pattern.</small></span>
                  <select value={settings.history.secretAction} onChange={(e) => update({ history: { secretAction: e.target.value } })}>
                    <option value="mask">Save with the secret masked</option>
                    <option value="drop">Do not save</option>
                  </select>
                </label>
                <Toggle label="Keep the last lines of failed commands" hint="Lets the assistant explain an error later. Off by default: output can hold secrets." checked={settings.history.keepFailedOutput} onChange={(v) => update({ history: { keepFailedOutput: v } })} />
                <Toggle label="Ctrl+R opens Eloterm's history search" hint="Turn off to give Ctrl+R back to the shell." checked={settings.history.ctrlR} onChange={(v) => update({ history: { ctrlR: v } })} />
                <label className="setting-row">
                  <span>Keep history for<small>Older commands are removed from this device; every synced device keeps the same limit.</small></span>
                  <select value={settings.history.keepDays} onChange={(e) => update({ history: { keepDays: Number(e.target.value) } })}>
                    <option value={0}>Forever</option>
                    <option value={365}>1 year</option>
                    <option value={90}>90 days</option>
                    <option value={30}>30 days</option>
                  </select>
                </label>
                <p className="setting-note">A command typed with a leading space is never recorded. Private terminals (Ctrl+Shift+P) record nothing.</p>
                <ImportHistory />
              </>
            )}
            {section === 'ai' && (
              <>
                <label className="setting-row">
                  <span>Provider</span>
                  <select value={ai.provider ?? ''} onChange={(e) => update({ ai: { provider: e.target.value || null } })}>
                    <option value="">Not chosen</option>
                    {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                {PROVIDERS.map((p) => (
                  <fieldset key={p.id} className={ai.provider === p.id ? 'provider active' : 'provider'}>
                    <legend>{p.name}</legend>
                    <label className="setting-row">
                      <span>Model<small>{p.hint}</small></span>
                      <input className="text-input" value={ai.models[p.id]} onChange={(e) => update({ ai: { models: { [p.id]: e.target.value } } })} />
                    </label>
                    {(p.id === 'openai' || p.id === 'ollama') && (
                      <label className="setting-row">
                        <span>Server address</span>
                        <input className="text-input" value={ai.baseUrls[p.id]} onChange={(e) => update({ ai: { baseUrls: { [p.id]: e.target.value } } })} />
                      </label>
                    )}
                    {p.keyed ? <ProviderKey provider={p.id} /> : (
                      <button className="text-button" onClick={async () => { const r = await bridge.ai.testProvider(p.id); alertText(r.message) }}>Test</button>
                    )}
                  </fieldset>
                ))}
                <label className="setting-row">
                  <span>What the assistant may see, by default<small>Each tab can change this in the assistant panel.</small></span>
                  <select value={ai.context} onChange={(e) => update({ ai: { context: e.target.value } })}>
                    <option value="none">Nothing</option>
                    <option value="line">The question only</option>
                    <option value="commands">Recent commands</option>
                    <option value="output">Recent commands and output</option>
                  </select>
                </label>
                <Toggle label="Include the folder's git state" checked={ai.includeGit} onChange={(v) => update({ ai: { includeGit: v } })} />
                <Toggle label="Show what will be sent before sending" checked={ai.showBeforeSend} onChange={(v) => update({ ai: { showBeforeSend: v } })} />
                <label className="setting-row">
                  <span>Agent approval mode</span>
                  <select value={ai.approvalMode} onChange={(e) => update({ ai: { approvalMode: e.target.value } })}>
                    <option value="ask">Ask every time</option>
                    <option value="safe">Allow safe commands (read-only)</option>
                    <option value="folder">Allow in one folder</option>
                  </select>
                </label>
                {ai.approvalMode === 'folder' && (
                  <label className="setting-row">
                    <span>Allowed folder</span>
                    <input className="text-input" value={ai.allowedFolder ?? ''} placeholder="/home/you/work/project" onChange={(e) => update({ ai: { allowedFolder: e.target.value || null } })} />
                  </label>
                )}
                <label className="setting-row">
                  <span>Network addresses agents may reach without asking<small>Comma-separated host names, for example registry.npmjs.org</small></span>
                  <input className="text-input" value={ai.networkAllow.join(', ')} onChange={(e) => update({ ai: { networkAllow: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) } })} />
                </label>
                <Toggle
                  label="Run agents in a sandbox"
                  hint="The agent's terminal can write only in its folder, has no network, and cannot see ~/.ssh, cloud keys or Eloterm's own data. Needs bubblewrap (bwrap). Approvals still apply."
                  checked={ai.agentSandbox}
                  onChange={(v) => update({ ai: { agentSandbox: v } })}
                />
                <Toggle label="Notify me when an AI tool in a terminal needs input" checked={ai.aiToolsNotify} onChange={(v) => update({ ai: { aiToolsNotify: v } })} />
                <h3 className="setting-heading">A model per task</h3>
                <p className="setting-note">Leave empty to use the provider above. Write provider:model to use another one for a task, for example ollama:qwen3.5:2b for quick suggestions or anthropic:claude-opus-5-5 for agents.</p>
                {TASKS.map(([task, label]) => (
                  <label className="setting-row" key={task}>
                    <span>{label}</span>
                    <input
                      className="text-input"
                      value={ai.taskModels?.[task] ?? ''}
                      placeholder={ai.provider ? `${ai.provider}:${ai.models[ai.provider]}` : 'provider:model'}
                      aria-label={`Model for ${label}`}
                      onChange={(e) => update({ ai: { taskModels: { [task]: e.target.value.trim() } } })}
                    />
                  </label>
                ))}
              </>
            )}
            {section === 'mcp' && (
              <>
                <McpSettings settings={settings} />
                <OutsideAgents />
              </>
            )}
            {section === 'git' && (
              <>
                <p className="setting-note">
                  Pull requests and checks need access to GitHub or GitLab, asked for separately from sign-in. Connecting uses
                  the code host's device sign-in, which needs the client ID of an OAuth app with device flow turned on. The
                  token is kept in the system keychain.
                </p>
                <label className="setting-row">
                  <span>GitHub OAuth app client ID</span>
                  <input className="text-input" value={settings.git.codeHost.github.clientId} onChange={(e) => update({ git: { codeHost: { github: { clientId: e.target.value.trim() } } } })} />
                </label>
                <label className="setting-row">
                  <span>GitLab address</span>
                  <input className="text-input" value={settings.git.codeHost.gitlab.baseUrl} onChange={(e) => update({ git: { codeHost: { gitlab: { baseUrl: e.target.value.trim() } } } })} />
                </label>
                <label className="setting-row">
                  <span>GitLab OAuth application ID</span>
                  <input className="text-input" value={settings.git.codeHost.gitlab.clientId} onChange={(e) => update({ git: { codeHost: { gitlab: { clientId: e.target.value.trim() } } } })} />
                </label>
              </>
            )}
            {section === 'privacy' && (
              <>
                <p className="setting-note">Nothing leaves this computer unless you turn it on. What can leave, and when:</p>
                <table className="privacy-table">
                  <tbody>
                    <tr><td>Account identity</td><td>When you sign in</td><td>{settings.account.server}</td></tr>
                    <tr><td>Settings, history, workspaces, runbooks, AI conversations</td><td>Only with sync on, end-to-end encrypted</td><td>{settings.sync.enabled ? 'On' : 'Off'}</td></tr>
                    <tr><td>Terminal context</td><td>When you ask the assistant, within the tab's setting</td><td>{ai.provider ?? 'No provider chosen'}</td></tr>
                    <tr><td>Session traffic</td><td>When another device attaches, end-to-end encrypted</td><td>Account panel</td></tr>
                    <tr><td>Notifications on your phone</td><td>Only after you turn them on from that phone, end-to-end encrypted</td><td>The phone's push service (Google, Apple, Mozilla or Microsoft)</td></tr>
                    <tr><td>Update checks (the version number, to GitHub)</td><td>Only with automatic checks on, or when you choose Check for Updates</td><td>{settings.updates?.auto ? 'On' : 'Off'}</td></tr>
                    <tr><td>Usage statistics and crash reports</td><td>Never: Eloterm does not collect them</td><td>Off</td></tr>
                  </tbody>
                </table>
                <p className="setting-note">Secrets you type in settings are kept in the system keychain. Tokens, keys and passwords are masked before saving history, asking AI or syncing.</p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function alertText(message: string) {
  // Small inline result for the local-model test.
  const note = document.createElement('div')
  note.className = 'toast'
  note.textContent = message
  document.body.appendChild(note)
  setTimeout(() => note.remove(), 4000)
}
