// Eloterm host (RFC 0009 part B, RFC 0002): a background process that owns every terminal session, so
// sessions keep running when the window closes and can be reopened from the window or, through the
// relay, from another device. It is started by the Electron app with ELECTRON_RUN_AS_NODE=1 and
// listens on a Unix socket that only this user can open.
require('../lib/legacy.cjs') // ORBIT_* settings from before the rename (RFC 0001)
const net = require('node:net')
const fs = require('node:fs')
const crypto = require('node:crypto')
const paths = require('../lib/paths.cjs')
const ndjson = require('../lib/ndjson.cjs')
const { Session } = require('./session.cjs')
const { ProcSampler } = require('../lib/procstats.cjs')
const { runningSsh } = require('../lib/remote-files.cjs')
const { HistoryStore } = require('../lib/history.cjs')
const { maskSecrets } = require('../lib/secrets.cjs')
const { stripAnsi } = require('../lib/osc.cjs')
const { toAddress } = require('../lib/browse.cjs')
const { AgentAccess } = require('./agents.cjs')
const { Recorder } = require('./recorder.cjs')

const IDLE_EXIT_MS = Number(process.env.ELOTERM_HOST_IDLE_MS || 30000)

const DEFAULT_CONFIG = {
  integration: true, // shell integration (RFC 0006); the window asks for consent before turning it on
  prompt: 'shell', // 'shell': the person's own prompt; 'themed': Eloterm's prompt in the theme's colours (RFC 0004)
  history: true,
  secretAction: 'mask', // 'mask' or 'drop' (RFC 0010)
  keepFailedOutput: false,
  noticeSeconds: 30, // how long a command must run to be announced on the person's phone (RFC 0009)
}

function loadConfig() {
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(paths.hostConfigFile(), 'utf8')) }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

class Host {
  constructor() {
    this.sessions = new Map()
    this.samplers = new Map()
    this.clients = new Set()
    this.config = loadConfig()
    this.history = new HistoryStore(paths.historyDb())
    this.idleTimer = null
    this.waiters = new Map()
    this.remote = null
    this.agents = new AgentAccess(this)
    // the device token, when the command line signed in where there is no system keychain: kept only until the host
    // stops (RFC 0013, RFC 0010)
    this.memoryToken = null
  }

  // A client is the window (local) or a device attached through the relay (remote).
  addClient(client) {
    client.attached = new Set()
    this.clients.add(client)
    this.checkIdle()
  }

  removeClient(client) {
    this.clients.delete(client)
    if (client.window) this.remote?.notices.check() // the window closed: nobody is at it
    for (const session of this.sessions.values()) {
      if (session.controller !== client.id) continue
      session.controller = null
      this.broadcast(session.id, { t: 'control', id: session.id, controller: null, kind: null })
    }
    this.checkIdle()
  }

  checkIdle() {
    clearTimeout(this.idleTimer)
    const hasLocal = [...this.clients].some((c) => c.kind === 'local')
    if (this.sessions.size === 0 && !hasLocal) {
      this.idleTimer = setTimeout(() => this.shutdown(), IDLE_EXIT_MS)
      this.idleTimer.unref()
    }
  }

  visibleTo(client, session) {
    // Private tabs are never offered to other devices.
    return client.kind === 'local' || !session.privateSession
  }

  broadcast(sessionId, message, { attachedOnly = true } = {}) {
    for (const client of this.clients) {
      const session = this.sessions.get(sessionId)
      if (session && !this.visibleTo(client, session)) continue
      if (!attachedOnly || client.attached.has(sessionId)) client.send(message)
    }
  }

  broadcastSessions() {
    for (const client of this.clients) {
      client.send({ t: 'sessions', sessions: this.list(client) })
    }
  }

  list(client) {
    const attached = (s) => [...this.clients].filter((c) => c.attached.has(s.id)).length
    return [...this.sessions.values()].filter((s) => !client || this.visibleTo(client, s)).map((s) => ({ ...s.describe(), attached: attached(s) }))
  }

  createSession(options) {
    const session = new Session({ ...options, integration: options.integration ?? this.config.integration, prompt: this.config.prompt })
    this.sessions.set(session.id, session)
    this.samplers.set(session.id, new ProcSampler())
    session.on('data', (data) => this.broadcast(session.id, { t: 'data', id: session.id, data }))
    session.on('cwd', (cwd) => this.broadcast(session.id, { t: 'cwd', id: session.id, cwd }, { attachedOnly: false }))
    session.on('command-start', (info) => this.broadcast(session.id, { t: 'command-start', id: session.id, ...info }, { attachedOnly: false }))
    session.on('remote', () => this.broadcastSessions())
    session.on('command', (entry) => this.recordCommand(session, entry))
    session.on('exit', (code) => {
      this.broadcast(session.id, { t: 'exit', id: session.id, code }, { attachedOnly: false })
      this.sessions.delete(session.id)
      this.samplers.delete(session.id)
      this.broadcastSessions()
      this.checkIdle()
    })
    this.broadcastSessions()
    clearTimeout(this.idleTimer)
    return session
  }

  recordCommand(session, entry) {
    let saved = null
    if (entry.recorded && this.config.history) {
      const masked = maskSecrets(entry.command)
      if (!(masked.found && this.config.secretAction === 'drop')) {
        const keepTail = this.config.keepFailedOutput && entry.exitCode !== 0 && entry.exitCode !== null
        try {
          saved = this.history.add({
            ...entry,
            command: masked.text,
            outputTail: keepTail ? maskSecrets(entry.outputTail.slice(-4000)).text : null,
          })
        } catch (error) {
          // a history failure (full disk, closed database) must never break the terminal itself
          process.stderr.write(`history not saved: ${error.message}\n`)
        }
      }
    }
    this.remote?.notices.commandEnded(session, entry)
    const waiter = this.waiters.get(session.id)
    if (waiter) {
      this.waiters.delete(session.id)
      waiter(entry)
    }
    const message = { t: 'command', id: session.id, entry: { ...entry, saved: Boolean(saved) } }
    for (const client of this.clients) {
      if (!this.visibleTo(client, session)) continue
      // Command output stays on this machine; remote devices get the record without it.
      client.send(client.kind === 'local' ? message : { ...message, entry: { ...message.entry, outputTail: undefined } })
    }
  }

  // Runs a command visibly in a session and resolves when shell integration reports it finished
  // (used by agents, RFC 0008, and git actions, RFC 0007).
  // `remote`: the caller knows the command may run on the machine the terminal is connected to
  runCommand(session, command, timeoutMs = 10 * 60 * 1000, remote = false) {
    return new Promise((resolve, reject) => {
      if (session.remote && !remote) {
        reject(new Error(`This terminal is connected to ${session.remote.destination}. Use a terminal on this computer.`))
        return
      }
      if (!session.remote && session.sshInForeground()) {
        reject(new Error('This terminal is connected to another machine without shell integration. Turn it on with Terminal → Shell Integration on This Host.'))
        return
      }
      if (!session.integrated && !session.remote) {
        reject(new Error('This session has no shell integration, so the result of a command cannot be read.'))
        return
      }
      if (session.current) {
        reject(new Error('A command is still running in this terminal. Wait for it to finish, or use another terminal.'))
        return
      }
      if (this.waiters.has(session.id)) {
        reject(new Error('A command is already running in this session.'))
        return
      }
      const timer = setTimeout(() => {
        this.waiters.delete(session.id)
        reject(new Error('The command did not finish in time.'))
      }, timeoutMs)
      this.waiters.set(session.id, (entry) => {
        clearTimeout(timer)
        resolve(entry)
      })
      session.write(`${command}\r`)
    })
  }

  async handle(client, message) {
    // outside agents through Eloterm's MCP server get a short list of their own (RFC 0008)
    if (client.kind === 'agent') return this.agents.handleAgent(client, message)
    const session = message.id ? this.sessions.get(message.id) : null
    const requireSession = () => {
      if (!session || !this.visibleTo(client, session)) throw new Error('No such session.')
      return session
    }
    const requireLocal = () => {
      if (client.kind !== 'local') throw new Error('Only the window on this machine can do that.')
    }
    switch (message.t) {
      case 'hello':
        return { hostId: this.hostId(), pid: process.pid, version: process.env.ELOTERM_APP_VERSION || null, config: client.kind === 'local' ? this.config : undefined }
      case 'list':
        return this.list(client)
      case 'create': {
        requireLocal()
        const options = { ...(message.options || {}) }
        if (options.id !== undefined && (!/^[A-Za-z0-9-]{8,64}$/.test(String(options.id)) || this.sessions.has(options.id))) {
          throw new Error('Invalid session id.')
        }
        const created = this.createSession(options)
        return created.describe()
      }
      case 'attach': {
        const s = requireSession()
        client.attached.add(s.id)
        return { session: s.describe(), snapshot: s.snapshot() }
      }
      case 'detach':
        client.attached.delete(message.id)
        return true
      case 'input': {
        const s = requireSession()
        if (s.controller && s.controller !== client.id && client.kind !== 'local') {
          throw new Error('Someone else is typing in this session. Take control first.')
        }
        if (s.controller !== client.id) this.setController(s, client)
        s.write(String(message.data))
        return true
      }
      case 'take': {
        const s = requireSession()
        this.setController(s, client)
        return true
      }
      case 'resize': {
        const s = requireSession()
        if (!s.controller || s.controller === client.id) s.resize(message.cols, message.rows)
        return true
      }
      case 'rename': {
        requireLocal()
        requireSession().name = String(message.name || 'shell').slice(0, 80)
        this.broadcastSessions()
        return true
      }
      case 'kill':
        requireLocal()
        requireSession().kill()
        return true
      case 'stats': {
        const s = requireSession()
        const figures = this.samplers.get(s.id).sample(s.pid)
        // without shell integration on this computer, only the process list says that the ssh ended
        if (s.remote && !runningSsh(figures.processes)) s.leaveRemote()
        // the shell's own report wins (it knows the remote folder over SSH); without shell integration the folder comes
        // from the system, since the starting folder goes stale after the first cd (RFC 0003)
        return { ...figures, uptimeMs: Date.now() - s.createdAt, cwd: s.cwdReported ? s.cwd : figures.cwd || s.cwd }
      }
      case 'last-command': {
        const s = requireSession()
        return s.lastCommand
      }
      case 'tail': {
        // recent output as plain text, for the assistant when the person allows output (RFC 0008); local only
        requireLocal()
        const text = stripAnsi(requireSession().snapshot())
        return text.slice(-Math.min(Number(message.chars) || 6000, 20000))
      }
      case 'run': {
        requireLocal()
        return this.runCommand(requireSession(), String(message.command), message.timeoutMs, message.remote === true)
      }
      case 'join-remote':
        requireLocal()
        return requireSession().joinRemote(message.column)
      case 'record:start': {
        requireLocal()
        const s = requireSession()
        if (!s.recorder) {
          s.recorder = new Recorder(s, {
            onStop: (reason) => {
              s.recorder = null
              this.broadcast(s.id, { t: 'recording-stopped', id: s.id, reason }, { attachedOnly: false })
              this.broadcastSessions()
            },
          })
          if (s.recorder.fd === null) { s.recorder = null; throw new Error('The recording could not be written. Is the disk full?') }
          this.broadcastSessions()
        }
        return { id: s.recorder.id }
      }
      case 'record:stop':
        requireLocal()
        requireSession().recorder?.stop()
        return true
      case 'config':
        requireLocal()
        this.config = { ...this.config, ...(message.config || {}) }
        fs.writeFileSync(paths.hostConfigFile(), JSON.stringify(this.config, null, 2), { mode: 0o600 })
        return this.config
      case 'window':
        // the desktop window, which can say whether the computer is being used (RFC 0009, phone notices)
        requireLocal()
        client.window = true
        return true
      case 'browse': {
        // `eloterm browse` shows a web page in the window (RFC 0016); never from another device
        requireLocal()
        const url = toAddress(message.url, { search: false })
        const windows = [...this.clients].filter((c) => c.window)
        if (!windows.length) throw new Error('No Eloterm window is open. Open it and try again.')
        const id = this.sessions.has(message.id) ? message.id : null
        for (const window of windows) window.send({ t: 'browse', id, url })
        return { url }
      }
      case 'presence':
        requireLocal()
        this.remote?.notices.presence({ idleMs: Number(message.idleMs) || 0, locked: message.locked === true })
        return true
      case 'agent:hello':
        requireLocal()
        return this.agents.hello(client, message)
      case 'token:get':
        requireLocal()
        return this.memoryToken
      case 'token:set':
        requireLocal()
        this.memoryToken = message.token ? String(message.token) : null
        return true
      case 'shutdown':
        requireLocal()
        setImmediate(() => this.shutdown())
        return true
      default:
        if (message.t && message.t.startsWith('agents:')) {
          requireLocal()
          return this.agents.handleLocal(message)
        }
        if (this.remote && message.t && message.t.startsWith('control:')) {
          requireLocal()
          return this.remote.agents.handleLocal(client, message)
        }
        if (this.remote && message.t && message.t.startsWith('remote:')) {
          requireLocal()
          return this.remote.handle(message)
        }
        throw new Error(`Unknown request: ${message.t}`)
    }
  }

  setController(session, client) {
    session.controller = client.id
    this.broadcast(session.id, { t: 'control', id: session.id, controller: client.id, kind: client.kind })
  }

  hostId() {
    if (!this.id) {
      const file = `${paths.ensure(paths.dataDir())}/host-id`
      try {
        this.id = fs.readFileSync(file, 'utf8').trim()
      } catch {
        this.id = crypto.randomUUID()
        fs.writeFileSync(file, this.id, { mode: 0o600 })
      }
    }
    return this.id
  }

  shutdown() {
    for (const session of this.sessions.values()) session.kill()
    try {
      this.history.close()
    } catch {
      // already closed
    }
    if (this.server) this.server.close()
    try {
      fs.unlinkSync(paths.socketPath())
    } catch {
      // already gone
    }
    process.exit(0)
  }
}

function serveLocal(host, socketPath) {
  let nextId = 1
  const server = net.createServer((socket) => {
    const client = {
      id: `local-${nextId++}`,
      kind: 'local',
      // an outside agent gets answers to its own requests, never the event stream (RFC 0008)
      send: (message) => {
        if (client.kind !== 'agent' || message.t === 'reply') ndjson.write(socket, message)
      },
      close: () => socket.end(),
    }
    host.addClient(client)
    ndjson.attachReader(socket, async (message) => {
      try {
        const result = await host.handle(client, message)
        if (message.rid !== undefined) client.send({ t: 'reply', rid: message.rid, ok: true, result })
      } catch (error) {
        if (message.rid !== undefined) client.send({ t: 'reply', rid: message.rid, ok: false, error: error.message })
      }
    })
    socket.on('close', () => {
      host.removeClient(client)
      if (client.kind === 'agent') host.agents.notify()
    })
    socket.on('error', () => socket.destroy())
  })
  // a Unix socket is made private to the person; a Windows named pipe is private to the user by default
  server.listen(socketPath, () => {
    if (process.platform !== 'win32') fs.chmodSync(socketPath, 0o600)
  })
  host.server = server
  return server
}

// Exits quietly if another host is already listening; removes a stale socket otherwise.
function start() {
  const socketPath = paths.socketPath()
  const probe = net.connect(socketPath)
  probe.on('connect', () => {
    probe.destroy()
    process.exit(0)
  })
  probe.on('error', () => {
    try {
      fs.unlinkSync(socketPath)
    } catch {
      // nothing to remove
    }
    const host = new Host()
    serveLocal(host, socketPath)
    try {
      const { RemoteAccess } = require('./remote.cjs')
      host.remote = new RemoteAccess(host)
      host.remote.start()
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') process.stderr.write(`remote access unavailable: ${error.message}\n`)
    }
    host.checkIdle()
    process.on('SIGTERM', () => host.shutdown())
    process.on('SIGINT', () => host.shutdown())
  })
}

if (require.main === module) start()

module.exports = { Host, serveLocal, start }
