// Eloterm as an MCP server (RFC 0008): outside agents (Claude Code, Codex and others) reach the person's terminals through
// `electron/mcp-server.cjs`, which talks to this host. Off by default; each agent is approved by name in the window the
// first time. An agent may list terminals, read recent output (secrets masked), open a terminal and put a command on
// the line for the person to run. It never runs or types, and never sees private tabs (RFC 0010).
//
// The approval is the person's consent for a well-behaved agent, not a wall: any program running as the same user can
// reach the host's socket. The limits hold for everything that comes in through the MCP server.
const fs = require('node:fs')
const paths = require('../lib/paths.cjs')
const { stripAnsi } = require('../lib/osc.cjs')
const { maskSecrets } = require('../lib/secrets.cjs')

const AGENT_REQUESTS = new Set(['list', 'agent:read', 'agent:open', 'agent:propose'])
const APPROVAL_WAIT_MS = 120000

class AgentAccess {
  constructor(host) {
    this.host = host
    this.pending = new Map() // agent name -> { name, waiters: [{ resolve, reject, timer }] }
  }

  settings() {
    return { enabled: false, approved: [], ...(this.host.config.agents || {}) }
  }

  save(patch) {
    this.host.config = { ...this.host.config, agents: { ...this.settings(), ...patch } }
    fs.writeFileSync(paths.hostConfigFile(), JSON.stringify(this.host.config, null, 2), { mode: 0o600 })
    this.notify()
  }

  status() {
    const s = this.settings()
    const connected = [...this.host.clients].filter((c) => c.kind === 'agent').map((c) => c.agent)
    return { enabled: s.enabled, approved: s.approved, pending: [...this.pending.keys()], connected: [...new Set(connected)] }
  }

  notify() {
    const message = { t: 'agents', status: this.status() }
    for (const client of this.host.clients) if (client.kind === 'local') client.send(message)
  }

  // The window's requests.
  handleLocal(message) {
    const s = this.settings()
    const name = String(message.name || '')
    switch (message.t) {
      case 'agents:status':
        return this.status()
      case 'agents:configure':
        this.save({ enabled: Boolean(message.enabled) })
        if (!message.enabled) {
          this.settle(null, new Error('Eloterm for outside agents was turned off.'))
          for (const client of this.host.clients) if (client.kind === 'agent') client.close?.()
        }
        return this.status()
      case 'agents:approve':
        if (!s.approved.includes(name)) this.save({ approved: [...s.approved, name] })
        this.settle(name, null)
        return this.status()
      case 'agents:deny':
        this.settle(name, new Error('The person declined this agent in Eloterm.'))
        this.notify()
        return this.status()
      case 'agents:revoke':
        this.save({ approved: s.approved.filter((n) => n !== name) })
        for (const client of this.host.clients) if (client.kind === 'agent' && client.agent === name) client.close?.()
        return this.status()
      default:
        throw new Error(`Unknown request: ${message.t}`)
    }
  }

  // Resolves (or rejects) the agents waiting for approval: one by name, or all when name is null.
  settle(name, error) {
    for (const [key, entry] of this.pending) {
      if (name !== null && key !== name) continue
      for (const w of entry.waiters) {
        clearTimeout(w.timer)
        if (error) w.reject(error)
        else w.resolve()
      }
      this.pending.delete(key)
    }
  }

  // An MCP server introduces itself; it becomes an agent client once the person has approved the name.
  async hello(client, message) {
    const name = String(message.agent || '').replace(/[^\w .@/-]/g, '').trim().slice(0, 60) || 'unnamed agent'
    const s = this.settings()
    if (!s.enabled) throw new Error('Eloterm does not let outside agents in. Turn it on in Settings → AI → Outside agents.')
    client.kind = 'agent' // from here on the client is limited, approved or not
    client.agent = name
    if (!s.approved.includes(name)) {
      await new Promise((resolve, reject) => {
        const entry = this.pending.get(name) ?? { name, waiters: [] }
        const timer = setTimeout(() => {
          entry.waiters = entry.waiters.filter((w) => w.timer !== timer)
          if (!entry.waiters.length) this.pending.delete(name)
          this.notify()
          reject(new Error('Nobody answered in Eloterm. Try again and choose Allow in the window.'))
        }, APPROVAL_WAIT_MS)
        entry.waiters.push({ resolve, reject, timer })
        this.pending.set(name, entry)
        this.notify()
      })
    }
    client.approved = true
    this.notify()
    return { agent: name }
  }

  // An approved agent's requests; anything else is refused.
  async handleAgent(client, message) {
    if (!client.approved || !this.settings().enabled) throw new Error('This agent is not allowed in Eloterm.')
    if (!AGENT_REQUESTS.has(message.t)) throw new Error('Outside agents cannot do that.')
    const session = message.id ? this.host.sessions.get(message.id) : null
    const requireSession = () => {
      if (!session || session.privateSession) throw new Error('No such terminal.')
      return session
    }
    switch (message.t) {
      case 'list':
        return this.host.list(client).map((s) => ({ id: s.id, name: s.name, cwd: s.cwd, shell: s.shell, busy: Boolean(this.host.sessions.get(s.id)?.current) }))
      case 'agent:read': {
        const lines = Math.max(1, Math.min(Number(message.lines) || 60, 500))
        const text = stripAnsi(requireSession().snapshot()).split('\n').slice(-lines).join('\n')
        return maskSecrets(text).text
      }
      case 'agent:open': {
        const name = String(message.name || 'shell').slice(0, 60)
        const created = this.host.createSession({ name: `${client.agent}: ${name}`, cwd: typeof message.cwd === 'string' ? message.cwd : undefined, cols: 100, rows: 30 })
        return { id: created.id, name: created.name, cwd: created.cwd }
      }
      case 'agent:propose': {
        const s = requireSession()
        const command = String(message.command || '')
        // one line of printable text: nothing can make it run without the person pressing Enter
        // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
        if (!command.trim() || /[\x00-\x1f\x7f]/.test(command)) throw new Error('A proposed command must be one line, without control characters.')
        if (command.length > 4000) throw new Error('That command is too long.')
        if (!s.integrated && !s.remote) throw new Error('This terminal has no shell integration, so Eloterm cannot tell whether a program is running in it.')
        if (s.current) throw new Error('A command is running in this terminal; propose it when the prompt is back.')
        s.write(`\x05\x15${command}`) // end of line, clear it, then the text: on the line, not run
        return { placed: true, note: 'The command is on the line. The person decides whether to press Enter.' }
      }
    }
    return null
  }
}

module.exports = { AgentAccess, AGENT_REQUESTS }
