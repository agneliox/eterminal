// The Eloterm command line (RFC 0013): brings the Eloterm host to any terminal. It is a client of the host's socket,
// as the window is (RFC 0002): shells run only in the host, so a session started here shows up as a tab in the window
// and the other way round. Run as `eloterm <command>`: the desktop app's program hands commands to this file
// (electron/main.cjs), and `node cli/eloterm.cjs` runs it directly.
require('../electron/lib/legacy.cjs') // ORBIT_* settings from before the rename (RFC 0001)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const readline = require('node:readline')
const { StringDecoder } = require('node:string_decoder')
const paths = require('../electron/lib/paths.cjs')
const keychain = require('../electron/lib/keychain.cjs')
const { HostClient } = require('../electron/lib/host-client.cjs')
const { Settings, hostConfig } = require('../electron/lib/settings.cjs')
const { AccountClient } = require('../electron/features/account.cjs')
const { EscapeReader, HELP } = require('./escape.cjs')
const { qrText } = require('./qr-text.cjs')

const VERSION = require('../package.json').version
const TOKEN = 'account.token'
const { COMMANDS } = require('./commands.cjs')

const USAGE = `Eloterm ${VERSION}: the Eloterm host in any terminal.

  eloterm share [--name N]        start a shell here and open it from another device
  eloterm attach [session]        go back to a session that kept running (the last one by default)
  eloterm ls                      list the sessions
  eloterm new [--name N] [--cwd DIR] [--private]
                                  start a session without sharing it
  eloterm login [--store-token-in-file]
                                  sign this device in with a code
  eloterm logout                  sign this device out
  eloterm devices                 devices waiting for approval and approved devices
  eloterm approve|deny|revoke <id>
  eloterm pair                    a QR code that adds a phone
  eloterm status                  account, sharing and the host
  eloterm browse <address>        open a web page in the Eloterm window, in this pane
  eloterm host stop [--yes]       end the host and every session in it

While attached, after Enter: ~. detaches, ~d shows waiting devices, ~? lists the escapes.
Run eloterm with no command to open the window.`

class UsageError extends Error {}

function parseArgs(argv) {
  const positional = []
  const flags = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--') {
      positional.push(...argv.slice(i + 1))
      break
    }
    if (arg.startsWith('--')) {
      const [key, inline] = arg.slice(2).split(/=(.*)/s)
      if (inline !== undefined) flags[key] = inline
      else if (['name', 'cwd'].includes(key)) {
        if (argv[i + 1] === undefined) throw new UsageError(`--${key} needs a value.`)
        flags[key] = argv[++i]
      } else flags[key] = true
    } else if (arg === '-h') flags.help = true
    else if (arg === '-y') flags.yes = true
    else positional.push(arg)
  }
  return { positional, flags }
}

// The device token goes to the system keychain (RFC 0010). Where there is none (a server without a Secret Service) it is
// kept in the host's memory until the host stops, or, only when the person asks, in a file only they can read (RFC 0013).
function tokenFile() {
  return path.join(paths.ensure(paths.dataDir()), 'account-token')
}

function tokenStore({ host, storeInFile = false, say = () => {} }) {
  return {
    async getSecret(name) {
      const saved = await keychain.getSecret(name).catch(() => null)
      if (saved !== null || name !== TOKEN) return saved
      try {
        return fs.readFileSync(tokenFile(), 'utf8').trim() || null
      } catch {
        // no file: the host's memory, if it is running
      }
      return (await host()?.request({ t: 'token:get' }).catch(() => null)) ?? null
    },
    async setSecret(name, value) {
      if ((typeof storeInFile === 'function' ? storeInFile() : storeInFile) && name === TOKEN) {
        fs.writeFileSync(tokenFile(), value, { mode: 0o600 })
        say(`The device token is saved in ${tokenFile()}, readable only by you.`)
        return
      }
      try {
        await keychain.setSecret(name, value)
      } catch (error) {
        if (name !== TOKEN) throw error
        const client = host()
        if (!client) throw error
        await client.request({ t: 'token:set', token: value })
        say(`${error.message} The device token is kept in the Eloterm host's memory until it stops; sign in again after that, or use eloterm login --store-token-in-file.`)
      }
    },
    async deleteSecret(name) {
      await keychain.deleteSecret(name).catch(() => {})
      if (name !== TOKEN) return
      fs.rmSync(tokenFile(), { force: true })
      await host()?.request({ t: 'token:set', token: null }).catch(() => {})
    },
  }
}

class Cli {
  constructor({ stdin = process.stdin, stdout = process.stdout, stderr = process.stderr } = {}) {
    this.stdin = stdin
    this.stdout = stdout
    this.stderr = stderr
    this.host = null
    this.settings = new Settings()
    this.storeInFile = false
    this.account = new AccountClient({
      settings: this.settings,
      keychain: tokenStore({ host: () => this.host, storeInFile: () => this.storeInFile, say: (t) => this.say(t) }),
      openExternal: () => {}, // only the device code is used here: no browser on a server over SSH
      onEvent: (event) => {
        if (event.type === 'device-code') {
          this.say(`To sign in, open ${event.verificationUri} on another device and type this code: ${event.userCode}`)
          this.say('Waiting…')
        }
      },
    })
  }

  say(text = '') {
    this.stdout.write(`${text}\n`)
  }

  async connect({ spawn = true } = {}) {
    if (this.host) return this.hello
    const client = new HostClient()
    process.env.ELOTERM_APP_VERSION ||= VERSION // the host reports it; the window compares (RFC 0002)
    this.hello = await client.connect({ spawnIfMissing: spawn })
    this.host = client
    return this.hello
  }

  request(message) {
    return this.host.request(message)
  }

  // Asks a yes-or-no question on a line of its own; only y (or yes) says yes.
  async ask(question) {
    if (!this.stdin.isTTY && !process.env.ELOTERM_CLI_ASSUME_TTY) return false
    const rl = readline.createInterface({ input: this.stdin, output: this.stdout })
    const answer = await new Promise((resolve) => rl.question(`${question} [y/N] `, resolve))
    rl.close()
    return /^y(es)?$/i.test(answer.trim())
  }

  // Shell integration records history; it is asked once, as in the window (RFC 0006).
  async ensureIntegration() {
    if (this.settings.get().shellIntegration === null) {
      const yes = await this.ask('Record the commands you run in Eloterm\'s history on this machine (shell integration; secrets are masked)?')
      this.settings.update({ shellIntegration: yes })
      this.say(yes ? 'History is on. Change it in Settings → History in the window.' : 'History is off.')
    }
    await this.request({ t: 'config', config: hostConfig(this.settings.get()) })
  }

  size() {
    return { cols: this.stdout.columns || 80, rows: this.stdout.rows || 24 }
  }

  async sessions() {
    return this.request({ t: 'list' })
  }

  async findSession(query) {
    const list = (await this.sessions()).filter((s) => !s.exited)
    if (!list.length) throw new Error('No sessions are running. Start one with eloterm new or eloterm share.')
    if (!query) return list.sort((a, b) => b.createdAt - a.createdAt)[0]
    const exact = list.find((s) => s.id === query || s.name === query)
    if (exact) return exact
    const matches = list.filter((s) => s.id.startsWith(query))
    if (matches.length === 1) return matches[0]
    throw new Error(matches.length ? `More than one session starts with ${query}; give more of its id.` : `No session is called ${query}. See eloterm ls.`)
  }

  async create({ name, cwd, private: privateSession }) {
    await this.ensureIntegration()
    return this.request({ t: 'create', options: { name: name || 'shell', cwd: cwd ? path.resolve(cwd) : process.cwd(), private: Boolean(privateSession), ...this.size() } })
  }

  // ---- commands ----

  // Shows a web page in the window (RFC 0016). In one of Eloterm's own terminals it opens in that pane.
  async browse(address) {
    if (!address) throw new UsageError('eloterm browse needs an address, for example: eloterm browse localhost:3000')
    try {
      await this.connect({ spawn: false })
    } catch {
      throw new Error('No Eloterm window is open. Open it and try again.')
    }
    const { url } = await this.request({ t: 'browse', url: address, id: process.env.ELOTERM_SESSION_ID }).catch((error) => {
      throw /Unknown request/.test(error.message) ? new Error('The background process is from an older version. Restart it from the Eloterm window.') : error
    })
    this.say(`Opened ${url} in Eloterm.`)
    return 0
  }

  async ls() {
    await this.connect()
    const list = await this.sessions()
    if (!list.length) {
      this.say('No sessions are running.')
      return 0
    }
    const remote = await this.request({ t: 'remote:status' }).catch(() => null)
    const rows = [['ID', 'NAME', 'SHELL', 'FOLDER', 'STARTED', 'ATTACHED', 'SHARED']]
    for (const s of list.sort((a, b) => a.createdAt - b.createdAt)) {
      rows.push([
        s.id.slice(0, 8),
        s.name,
        s.shell,
        s.cwd.replace(os.homedir(), '~'),
        new Date(s.createdAt).toLocaleString(),
        s.attached ? `${s.attached}` : '-',
        s.private ? 'private' : remote?.enabled ? 'yes' : 'no',
      ])
    }
    const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)))
    for (const row of rows) this.say(row.map((cell, i) => String(cell).padEnd(widths[i])).join('  ').trimEnd())
    return 0
  }

  async newSession(flags) {
    await this.connect()
    const session = await this.create(flags)
    return this.attach(session)
  }

  async attachCommand(query) {
    await this.connect({ spawn: false }).catch(() => {
      throw new Error('No sessions are running (the Eloterm host is not running).')
    })
    return this.attach(await this.findSession(query))
  }

  async status() {
    const account = await this.account.status()
    this.say(`Account:   ${account.signedIn ? `signed in as ${account.account?.name || 'unknown'} on ${account.server}` : `not signed in (server ${account.server})`}`)
    let running = true
    await this.connect({ spawn: false }).catch(() => {
      running = false
    })
    if (!running) {
      this.say('Host:      not running')
      return 0
    }
    const remote = await this.request({ t: 'remote:status' }).catch(() => null)
    const sessions = await this.sessions()
    this.say(`Host:      running, version ${this.hello.version || 'unknown'}, ${sessions.length} session${sessions.length === 1 ? '' : 's'}`)
    if (remote) {
      const viewers = remote.viewers.filter((v) => v.attached).length
      this.say(`Sharing:   ${remote.enabled ? (remote.connected ? 'on, connected' : `on, not connected${remote.error ? ` (${remote.error})` : ''}`) : 'off'}`)
      if (remote.enabled) this.say(`Devices:   ${viewers} connected, ${remote.pending.length} waiting for approval`)
      if (remote.fingerprint) this.say(`This machine's fingerprint: ${remote.fingerprint}`)
    }
    return 0
  }

  async login(flags) {
    this.storeInFile = Boolean(flags['store-token-in-file'])
    const before = await this.account.status()
    if (before.signedIn) {
      this.say(`Already signed in as ${before.account?.name || 'unknown'} on ${before.server}.`)
      return 0
    }
    // the host holds the token in memory where there is no keychain, so it runs first
    await this.connect()
    this.say(`Signing in with the Eloterm service at ${this.account.server()}.`)
    const status = await this.account.signInWithCode()
    this.say(`Signed in as ${status.account?.name || 'unknown'}.`)
    return 0
  }

  async logout() {
    const before = await this.account.status()
    if (!before.signedIn) {
      this.say('This device is not signed in.')
      return 0
    }
    await this.connect({ spawn: false }).catch(() => {})
    if (this.host) await this.request({ t: 'remote:configure', enabled: false }).catch(() => {})
    await this.account.signOut()
    this.say(`Signed out of ${before.server}. Sharing is off.`)
    return 0
  }

  // Turns live sessions on for this machine (RFC 0009 part B) and waits until the relay answers.
  async ensureSharing() {
    const account = await this.account.status()
    if (!account.signedIn) {
      this.say('Sharing needs an Eloterm account on this device.')
      await this.login({})
    }
    const status = await this.account.status()
    let remote = await this.request({ t: 'remote:status' })
    if (!remote.enabled || !remote.connected) {
      if (!remote.enabled) this.say(`Turning on live sessions for this machine, through ${this.account.server()}.`)
      remote = await this.request({ t: 'remote:configure', enabled: true, server: this.account.server(), deviceId: status.deviceId, token: await this.account.token() })
      const started = Date.now()
      while (!remote.connected && Date.now() - started < 15000) {
        await new Promise((r) => setTimeout(r, 200))
        remote = await this.request({ t: 'remote:status' })
      }
      if (!remote.connected) throw new Error(`Could not reach the relay at ${this.account.server()}${remote.error ? `: ${remote.error}` : '.'}`)
    }
    return remote
  }

  // The address and QR code that sign a phone in and let it into this machine in one step (RFC 0005, RFC 0009).
  async pairingAddress() {
    const link = await this.account.createDeviceLink()
    this.pairingLink = link.code
    const qr = await this.request({ t: 'remote:pair-start' })
    const url = `${this.account.server()}/web/#pair=${[link.code, qr.hostId, qr.secret, qr.keyTag].join('.')}`
    return { url, expiresAt: Math.min(qr.expiresAt, Date.now() + link.expires_in * 1000) }
  }

  async cancelPairing() {
    if (this.pairingLink) await this.account.cancelDeviceLink(this.pairingLink).catch(() => {})
    this.pairingLink = null
    await this.request({ t: 'remote:pair-cancel' }).catch(() => {})
  }

  showPairing({ url, expiresAt }, remote) {
    this.say(qrText(url))
    this.say(`Scan it with a phone, or open this address (it works once, until ${new Date(expiresAt).toLocaleTimeString()}):`)
    this.say(`  ${url}`)
    this.say(`Devices already signed in open ${this.account.server()}/web/ and ask to come in.`)
    if (remote.fingerprint) this.say(`This machine's fingerprint: ${remote.fingerprint}`)
  }

  // Answers the devices waiting for approval, one question each: only y approves (RFC 0013, RFC 0010).
  async approvePending(pending) {
    for (const device of pending) {
      const changed = device.keyChanged ? ' ITS KEY CHANGED since it was approved: be sure it is your device.' : ''
      const yes = await this.ask(`"${device.name}" asks to open this machine's terminals. Its fingerprint is ${device.fingerprint}; compare it with the one the device shows.${changed} Allow?`)
      await this.request({ t: yes ? 'remote:approve' : 'remote:deny', id: device.id }).catch((e) => this.say(e.message))
      this.say(yes ? `Allowed ${device.name}.` : `Denied ${device.name}.`)
    }
  }

  async share(flags) {
    await this.connect()
    const remote = await this.ensureSharing()
    const session = await this.create({ name: flags.name || 'shared', cwd: flags.cwd })
    this.showPairing(await this.pairingAddress(), remote)
    this.say('')
    this.say('Waiting for a device. Press Enter to start the session now; devices can still join while you work.')
    const outcome = await this.waitForDevice()
    if (outcome.pending?.length) await this.approvePending(outcome.pending)
    else if (outcome.paired) this.say(`${outcome.paired.name} came in with the QR code.`)
    await this.cancelPairing()
    return this.attach(session)
  }

  // Resolves when a device asks to come in, one comes in with the QR code, or the person presses Enter.
  waitForDevice() {
    return new Promise((resolve) => {
      const rl = readline.createInterface({ input: this.stdin })
      const done = (value) => {
        this.host.off('event', onEvent)
        rl.close()
        resolve(value)
      }
      const onEvent = (event) => {
        if (event.t !== 'remote') return
        if (event.status.pending.length) done({ pending: event.status.pending })
        else if (event.status.paired) done({ paired: event.status.paired })
      }
      this.host.on('event', onEvent)
      rl.once('line', () => done({}))
      rl.once('close', () => done({}))
    })
  }

  async devices() {
    await this.connect()
    const remote = await this.request({ t: 'remote:status' })
    this.say(`Sharing is ${remote.enabled ? (remote.connected ? 'on and connected' : 'on, not connected') : 'off'}.`)
    if (remote.fingerprint) this.say(`This machine's fingerprint: ${remote.fingerprint}`)
    if (remote.pending.length) {
      this.say('Waiting for approval:')
      for (const p of remote.pending) this.say(`  ${p.id}  ${p.name}  fingerprint ${p.fingerprint}${p.keyChanged ? '  (its key changed)' : ''}`)
      this.say('Answer with eloterm approve <id> or eloterm deny <id>.')
    } else this.say('No device is waiting for approval.')
    if (remote.viewers.length) {
      this.say('Approved:')
      for (const v of remote.viewers) this.say(`  ${v.id}  ${v.name}  fingerprint ${v.fingerprint}${v.attached ? '  (connected)' : ''}`)
    }
    return 0
  }

  async answer(kind, id) {
    if (!id) throw new UsageError(`eloterm ${kind} needs the id of a device (see eloterm devices).`)
    await this.connect()
    const remote = await this.request({ t: 'remote:status' })
    const list = kind === 'revoke' ? remote.viewers : remote.pending
    const matches = list.filter((d) => d.id === id || d.id.startsWith(id))
    if (matches.length !== 1) throw new Error(matches.length ? `More than one device starts with ${id}.` : `No device ${kind === 'revoke' ? 'is approved' : 'is waiting'} with id ${id}.`)
    await this.request({ t: `remote:${kind}`, id: matches[0].id })
    this.say({ approve: `Allowed ${matches[0].name}.`, deny: `Denied ${matches[0].name}.`, revoke: `${matches[0].name} can no longer open this machine's terminals.` }[kind])
    return 0
  }

  async pair() {
    await this.connect()
    const remote = await this.ensureSharing()
    const pairing = await this.pairingAddress()
    this.showPairing(pairing, remote)
    this.say('Press Enter when done.')
    const outcome = await Promise.race([this.waitForDevice(), new Promise((r) => setTimeout(() => r({ expired: true }), Math.max(0, pairing.expiresAt - Date.now())).unref())])
    if (outcome.pending?.length) await this.approvePending(outcome.pending)
    else if (outcome.paired) this.say(`${outcome.paired.name} came in with the QR code.`)
    else if (outcome.expired) this.say('The code expired.')
    await this.cancelPairing()
    return 0
  }

  async hostCommand(sub, flags) {
    if (sub !== 'stop') throw new UsageError('Usage: eloterm host stop [--yes]')
    try {
      await this.connect({ spawn: false })
    } catch {
      this.say('The Eloterm host is not running.')
      return 0
    }
    const count = (await this.sessions()).length
    if (!flags.yes && !(await this.ask(`End the Eloterm host and ${count === 1 ? 'its session' : `all ${count} sessions`}? Programs running in them stop.`))) {
      this.say('Nothing was ended.')
      return 1
    }
    await this.request({ t: 'shutdown' })
    this.say('The Eloterm host has stopped.')
    return 0
  }

  // ---- the attached terminal ----

  // Shows a host session in this terminal until the person detaches, the session ends or the host goes away. Input goes
  // to the session, except the escapes (RFC 0013); a device waiting for approval is announced with the title and a bell.
  attach(session) {
    const { stdin, stdout } = this
    const id = session.id
    return new Promise((resolve, reject) => {
      const escapes = new EscapeReader()
      const decoder = new StringDecoder('utf8')
      let asking = null // { pending, resolve } while a question takes the keys
      let held = '' // session output held back while a question is on the screen
      let resizeNext = true
      let announced = new Set()
      let finished = false

      const finish = (code, message) => {
        if (finished) return
        finished = true
        stdin.off('data', onInput)
        stdin.off('end', onEnd)
        this.host.off('event', onEvent)
        this.host.off('disconnect', onDisconnect)
        stdout.off?.('resize', onResize)
        process.off('SIGHUP', onEnd)
        if (stdin.isTTY) stdin.setRawMode(false)
        stdin.pause()
        this.request({ t: 'detach', id }).catch(() => {})
        stdout.write(`\x1b]0;\x07\r\n${message}\r\n`)
        resolve(code)
      }

      const resize = () => this.request({ t: 'resize', id, ...this.size() }).catch(() => {})
      const onResize = () => {
        resizeNext = false
        this.request({ t: 'take', id }).then(resize).catch(() => {})
      }
      const send = (data) => {
        this.request({ t: 'input', id, data }).catch(() => {})
        // the session takes the size of the terminal that typed last (RFC 0013)
        if (resizeNext) {
          resizeNext = false
          resize()
        }
      }

      const askNext = (pending) => {
        const device = pending.shift()
        if (!device) {
          asking = null
          stdout.write('\r\n')
          if (held) stdout.write(held)
          held = ''
          return
        }
        const changed = device.keyChanged ? ' Its key changed since it was approved.' : ''
        stdout.write(`\r\n[eloterm] "${device.name}" asks to open this machine's terminals. Fingerprint ${device.fingerprint}.${changed} Allow? [y/N] `)
        asking = { device, pending }
      }

      const showDevices = async () => {
        const remote = await this.request({ t: 'remote:status' }).catch(() => null)
        const pending = remote?.pending ?? []
        if (!pending.length) {
          stdout.write('\r\n[eloterm] No device is waiting for approval.\r\n')
          return
        }
        askNext([...pending])
      }

      const onInput = (chunk) => {
        const text = typeof chunk === 'string' ? chunk : decoder.write(chunk)
        if (asking) {
          const { device, pending } = asking
          const yes = text.trim().toLowerCase() === 'y'
          stdout.write(yes ? 'y' : 'n')
          this.request({ t: yes ? 'remote:approve' : 'remote:deny', id: device.id }).catch(() => {})
          askNext(pending)
          return
        }
        for (const action of escapes.feed(text)) {
          if (action.type === 'data') send(action.data)
          else if (action.type === 'detach') return finish(0, `[eloterm] Detached. The session keeps running: eloterm attach ${id.slice(0, 8)}`)
          else if (action.type === 'help') stdout.write(`\r\n${HELP}\r\n`)
          else if (action.type === 'devices') showDevices()
        }
      }

      const onEvent = (event) => {
        if (event.t === 'data' && event.id === id) {
          if (asking) held += event.data
          else stdout.write(event.data)
        } else if (event.t === 'exit' && event.id === id) {
          finish(typeof event.code === 'number' ? event.code : 0, `[eloterm] The session ended${typeof event.code === 'number' ? ` (exit code ${event.code})` : ''}.`)
        } else if (event.t === 'control' && event.id === id) {
          resizeNext = true
        } else if (event.t === 'remote') {
          const pending = event.status?.pending ?? []
          const fresh = pending.filter((p) => !announced.has(p.id))
          announced = new Set(pending.map((p) => p.id))
          // the screen belongs to the session: the title and a bell say a device waits, ~d answers (RFC 0013)
          if (fresh.length) stdout.write(`\x1b]0;Eloterm: ${fresh[0].name} is waiting for approval (Enter ~d)\x07\x07`)
          else if (!pending.length) stdout.write('\x1b]0;\x07')
        }
      }
      const onDisconnect = () => finish(1, '[eloterm] The Eloterm host went away.')
      const onEnd = () => finish(0, '[eloterm] Detached.')

      this.request({ t: 'attach', id })
        .then(async ({ snapshot }) => {
          await this.request({ t: 'take', id })
          await resize()
          resizeNext = false
          stdout.write('\x1b[H\x1b[2J')
          stdout.write(snapshot)
          if (stdin.isTTY) stdin.setRawMode(true)
          stdin.on('data', onInput)
          stdin.on('end', onEnd)
          stdin.resume()
          stdout.on?.('resize', onResize)
          process.on('SIGHUP', onEnd)
          this.host.on('event', onEvent)
          this.host.on('disconnect', onDisconnect)
        })
        .catch(reject)
    })
  }

  async run(argv) {
    const { positional, flags } = parseArgs(argv)
    const [command, ...rest] = positional
    if (flags.version) {
      this.say(VERSION)
      return 0
    }
    if (!command || command === 'help' || flags.help) {
      this.say(USAGE)
      return command || flags.help ? 0 : 2
    }
    switch (command) {
      case 'share':
        return this.share(flags)
      case 'attach':
        return this.attachCommand(rest[0])
      case 'ls':
        return this.ls()
      case 'new':
        return this.newSession(flags)
      case 'login':
        return this.login(flags)
      case 'logout':
        return this.logout()
      case 'devices':
        return this.devices()
      case 'approve':
      case 'deny':
      case 'revoke':
        return this.answer(command, rest[0])
      case 'pair':
        return this.pair()
      case 'status':
        return this.status()
      case 'browse':
        return this.browse(rest[0])
      case 'host':
        return this.hostCommand(rest[0], flags)
      default:
        throw new UsageError(`Unknown command: ${command}. See eloterm help.`)
    }
  }

  close() {
    if (this.host) this.host.close()
  }
}

async function main(argv = process.argv.slice(2)) {
  const cli = new Cli()
  let code
  try {
    code = await cli.run(argv)
  } catch (error) {
    process.stderr.write(`eloterm: ${error.message}\n`)
    code = error instanceof UsageError ? 2 : 1
  }
  cli.close()
  process.exitCode = code
  // the host connection and timers must not keep a finished command waiting
  setTimeout(() => process.exit(code), 50).unref()
  return code
}

if (require.main === module) main()

module.exports = { Cli, main, parseArgs, tokenStore, COMMANDS, USAGE }
