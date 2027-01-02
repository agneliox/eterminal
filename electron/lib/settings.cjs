// Settings (no secrets: those are in the keychain, RFC 0010). Every switch that lets data leave the
// device starts off (RFC 0010).
const fs = require('node:fs')
const path = require('node:path')
const paths = require('./paths.cjs')
const { noticeSeconds } = require('./command-notice.cjs')

// Eloterm's test server (docs/operations/server.md); a self-hosted one is set in Settings → General.
const SERVER = 'https://terminal.nkuvu.com'

const DEFAULTS = {
  theme: 'system', // 'system' | 'dark' | 'light', or a full theme: 'phosphor' | 'amber' | 'neon' | 'paper' (RFC 0004)
  // the screensaver after a time without typing or using the mouse: 'off' | 'rain' | 'starfield' | 'clock' (RFC 0004)
  screensaver: { kind: 'off', idleMinutes: 10 },
  // terminal text: colour scheme (src/theme.ts), font, cursor (RFC 0004)
  terminal: { scheme: 'orbit', fontFamily: '', fontSize: 13, lineHeight: 1.25, cursorStyle: 'block', cursorBlink: true, prompt: 'shell' }, // prompt: 'shell' | 'themed' (RFC 0004)
  shellIntegration: null, // null = not asked yet; true / false after the person answers (RFC 0006)
  sshIntegration: { on: [], off: [] }, // the machines (user@host) where the person answered (RFC 0006); per device
  keepSessionsRunning: true, // sessions survive closing the window (RFC 0009 part B)
  history: {
    enabled: true,
    secretAction: 'mask', // 'mask' | 'drop'
    keepFailedOutput: false,
    ctrlR: true, // Ctrl+R opens Eloterm's search; off gives Ctrl+R back to the shell
    keepDays: 0, // retention limit in days; 0 keeps everything (RFC 0006)
  },
  ai: {
    provider: null, // chosen on first use (RFC 0008)
    models: { anthropic: 'claude-opus-5-5', openai: '', google: '', ollama: '', orbit: 'claude-opus-5-5' },
    baseUrls: { openai: 'https://api.openai.com/v1', ollama: 'http://localhost:11434/v1' },
    context: 'commands', // 'none' | 'line' | 'commands' | 'output' (per tab overrides live in the workspace)
    includeGit: false,
    showBeforeSend: true,
    approvalMode: 'ask', // 'ask' | 'safe' | 'folder'
    allowedFolder: null,
    networkAllow: [],
    mcpServers: [], // { name, command, args, env, url, enabled } — secrets in env are kept in the keychain
    allowedTools: [], // MCP tools the person chose to always allow
    agentWorktree: false, // give each agent its own copy of the repository, a git worktree (RFC 0008)
    agentSandbox: false, // run agents' shells under bubblewrap (RFC 0008)
    taskModels: {}, // task -> 'provider:model', overriding the provider's model for that task (RFC 0008)
    aiToolsNotify: true,
  },
  git: { codeHost: { github: { clientId: '' }, gitlab: { clientId: '', baseUrl: 'https://gitlab.com' } } },
  account: { server: SERVER },
  sync: {
    enabled: false,
    kinds: { settings: true, history: true, workspaces: true, runbooks: true, ai: true, skills: true },
  },
  telemetry: false,
  profiles: [], // terminal profiles: shells and SSH hosts (RFC 0003); they sync with the settings
  // a system notification when a command that ran at least this long ends out of sight (RFC 0003); kept per device
  notifications: { commands: true, minSeconds: 30 },
  editor: 'auto', // what opens a file named in the output: 'auto', an id from editors.cjs, or 'terminal' (RFC 0003); per device
  browser: { links: 'system' }, // where a clicked link opens: 'system' browser or 'eloterm', in the pane (RFC 0016); per device
  guard: { hosts: [] }, // hosts marked as production, besides the profiles marked so (RFC 0003); they sync
  workspace: null,
  updates: { auto: null }, // null until the person answers; checking contacts GitHub, so it is asked (RFC 0010)
  // VS Code extensions from Open VSX (RFC 0011): the registry, the extensions to install on each device (they sync), and
  // their settings, nested by the dots in their names
  extensions: { registry: 'https://open-vsx.org', wanted: [], settings: {} },
}

// The Eloterm service (RFC 0005, RFC 0009). Settings files keep every value, so the old defaults are moved on load: the
// test server's earlier name always, and the developer's local address only in an installed build, where nothing
// answers on it. A server the person typed themselves is kept.
const OLD_NAME = 'https://orbit.nkuvu.com'
const LOCAL = 'http://localhost:8787'
function currentServer(server, packaged = __dirname.includes(`${path.sep}app.asar`)) {
  if (server === OLD_NAME || (packaged && server === LOCAL)) return SERVER
  return server
}

function merge(base, extra) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return extra === undefined ? base : extra
  const result = { ...base }
  for (const [key, value] of Object.entries(extra || {})) {
    result[key] = key in base ? merge(base[key], value) : value
  }
  return result
}

// What the host needs from the settings; the window and the command line send the same (RFC 0002, RFC 0013).
function hostConfig(values) {
  return {
    integration: values.shellIntegration === true,
    prompt: values.terminal?.prompt === 'themed' ? 'themed' : 'shell',
    history: values.history.enabled,
    secretAction: values.history.secretAction,
    keepFailedOutput: values.history.keepFailedOutput,
    noticeSeconds: noticeSeconds(values), // for notices on the person's phone (RFC 0009)
  }
}

class Settings {
  constructor(file = paths.settingsFile()) {
    this.file = file
    this.listeners = new Set()
    try {
      this.values = merge(DEFAULTS, JSON.parse(fs.readFileSync(file, 'utf8')))
    } catch {
      this.values = merge(DEFAULTS, {})
    }
    this.values.account.server = currentServer(this.values.account.server)
  }

  get() {
    return this.values
  }

  update(patch) {
    this.values = merge(this.values, patch)
    fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2), { mode: 0o600 })
    for (const listener of this.listeners) listener(this.values)
    return this.values
  }

  onChange(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

module.exports = { Settings, DEFAULTS, merge, hostConfig, currentServer, SERVER }
