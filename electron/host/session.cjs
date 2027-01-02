// One terminal session in the host: a shell on a pseudo-terminal (RFC 0002), its scrollback for
// reattaching from the window or another device (RFC 0009), and the command records that shell
// integration produces (RFC 0006).
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const pty = require('node-pty')
const { OscScanner, stripAnsi } = require('../lib/osc.cjs')
const { currentBranch } = require('../lib/git-head.cjs')
const profiles = require('../lib/profiles.cjs')
const { ProcSampler } = require('../lib/procstats.cjs')
const { runningSsh } = require('../lib/remote-files.cjs')
const remoteShell = require('../lib/remote-shell.cjs')

const SCROLLBACK_LIMIT = 2 * 1024 * 1024
const OUTPUT_TAIL_LIMIT = 16 * 1024
const JOIN_TIMEOUT = 10000
// the shell reads these itself, so never from inside the app's archive (RFC 0002, RFC 0006)
const integrationDir = require('../lib/paths.cjs').unpacked(path.join(__dirname, '..', 'shell-integration'))

// The person's own shell (RFC 0001); on Windows, PowerShell.
function defaultShell(platform = process.platform) {
  if (platform === 'win32') return process.env.ELOTERM_WINDOWS_SHELL || 'powershell.exe'
  return process.env.SHELL || os.userInfo().shell || '/bin/bash'
}

// Builds the command line and environment that load shell integration for the shell, when it is on.
function shellLaunch(shell, { integration, privateSession, prompt }) {
  const name = path.basename(shell)
  const env = {
    ...process.env,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    TERM_PROGRAM: 'Eloterm',
  }
  delete env.ELECTRON_RUN_AS_NODE
  if (privateSession) {
    // A private tab records nothing: not in Eloterm's history, not in the shell's own history file.
    env.HISTFILE = '/dev/null'
    env.ELOTERM_PRIVATE = '1'
  }
  let args = []
  let integrated = false
  if (integration && name === 'bash') {
    args = ['--rcfile', path.join(integrationDir, 'eloterm.bash'), '-i']
    integrated = true
  } else if (integration && name === 'zsh') {
    env.ELOTERM_USER_ZDOTDIR = process.env.ZDOTDIR || os.homedir()
    env.ZDOTDIR = path.join(integrationDir, 'zsh')
    args = ['-i']
    integrated = true
  } else if (integration && name === 'fish') {
    const script = path.join(integrationDir, 'eloterm.fish').replace(/'/g, "\\'")
    args = ['--init-command', `source '${script}'`]
    integrated = true
  }
  // Eloterm's themed prompt (RFC 0004) is drawn by the integration scripts, so it needs them; off, the person's own
  // prompt is left exactly as their shell sets it.
  if (integrated && prompt === 'themed') env.ELOTERM_PROMPT = 'themed'
  else delete env.ELOTERM_PROMPT
  // Fish keeps its own history file whatever HISTFILE says: private mode keeps nothing (RFC 0010).
  if (privateSession && name === 'fish') args.unshift('--private')
  return { args, env, integrated }
}

class Session extends EventEmitter {
  constructor(options) {
    super()
    this.id = options.id || crypto.randomUUID()
    this.name = options.name || 'shell'
    // a profile says how to start the terminal: a shell of its own, or an SSH connection (RFC 0003)
    const profile = options.profile ? profiles.validate(options.profile) : null
    this.profile = profile ? profile.name : null
    const ssh = profile?.kind === 'ssh' ? profiles.sshCommand(profile) : null
    this.ssh = ssh ? ssh.destination : null
    this.shell = ssh ? ssh.file : profile?.shell || options.shell || defaultShell()
    // a saved folder may be gone, or belong to another machine (RFC 0003): start in the home folder instead
    const folder = options.cwd ?? profile?.cwd
    this.cwd = isDirectory(folder) ? folder : os.homedir()
    this.cols = options.cols || 80
    this.rows = options.rows || 24
    this.privateSession = Boolean(options.private)
    this.createdAt = Date.now()
    this.exited = false
    this.exitCode = null
    this.controller = null
    this.scrollback = []
    this.scrollbackSize = 0
    this.scrollbackCut = false
    this.recorder = null // while the person records this terminal (RFC 0015)
    this.scanner = new OscScanner()
    this.current = null
    this.remote = null // the machine whose shell sends marks over ssh: { name, destination, cwd }
    this.remotes = new Map() // every shell joined here, by the name in its marks
    this.outer = null // the ssh command, while a remote shell's commands are the current ones
    this.joining = null
    this.pendingCommand = undefined
    this.lastCommand = null
    this.oscHost = os.hostname()
    this.agent = Boolean(options.agent)
    this.sandboxed = Boolean(options.sandbox)

    const launch = shellLaunch(this.shell, {
      // the remote shell of an SSH session, and a shell started with its own arguments, are not Eloterm's to set up
      integration: options.integration !== false && !ssh && !profile?.args?.length,
      privateSession: this.privateSession,
      prompt: options.prompt,
    })
    if (ssh) launch.args = ssh.args
    else if (profile?.args?.length) launch.args = [...(launch.args[0] === '--private' ? ['--private'] : []), ...profile.args]
    this.integrated = launch.integrated
    // variables an extension sets for the terminals it opens (RFC 0011); names and values are checked here
    for (const [name, value] of Object.entries(options.env && typeof options.env === 'object' ? options.env : {}).slice(0, 100)) {
      if (/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name) && !/^(ELOTERM_|ZDOTDIR$|HISTFILE$)/.test(name) && typeof value === 'string' && value.length < 32768) launch.env[name] = value
    }
    launch.env.ELOTERM_SESSION_ID = this.id // lets `eloterm browse` open its page in this pane (RFC 0016)
    const run = this.sandboxed ? sandboxLaunch(this.shell, launch.args, launch.env, this.cwd) : { file: this.shell, args: launch.args, env: launch.env }
    this.pty = pty.spawn(run.file, run.args, {
      name: 'xterm-256color',
      cols: this.cols,
      rows: this.rows,
      cwd: this.cwd,
      env: run.env,
    })
    this.pid = this.pty.pid
    this.pty.onData((data) => this.handleData(data))
    this.pty.onExit(({ exitCode }) => {
      this.exited = true
      this.exitCode = exitCode
      this.emit('exit', exitCode)
    })
  }

  handleData(data) {
    this.scrollback.push(data)
    this.scrollbackSize += data.length
    while (this.scrollbackSize > SCROLLBACK_LIMIT && this.scrollback.length > 1) {
      this.scrollbackSize -= this.scrollback.shift().length
      this.scrollbackCut = true
    }
    if (this.current && this.current.capturing) {
      this.current.output += data
      if (this.current.output.length > OUTPUT_TAIL_LIMIT * 2) this.current.output = this.current.output.slice(-OUTPUT_TAIL_LIMIT * 2)
    }
    for (const event of this.scanner.push(data)) {
      this.handleMark(event)
      if (event.type === 'output-start' && this.current) {
        // The output often arrives in the same chunk as the mark: keep what follows the mark.
        const mark = data.lastIndexOf('\x1b]133;C')
        const end = data.indexOf('\x07', mark)
        if (mark !== -1 && end !== -1) this.current.output = data.slice(end + 1)
      }
    }
    this.emit('data', data)
  }

  // Whether an ssh runs in the foreground here, from the system's process list: never from what the terminal shows.
  sshInForeground() {
    return runningSsh(new ProcSampler().sample(this.pid).processes)
  }

  // Turns on shell integration in the shell of the machine this terminal is connected to (RFC 0006). The window asks for
  // it only while the screen shows that shell's prompt.
  joinRemote(column) {
    const ssh = this.sshInForeground()
    if (!ssh) return Promise.reject(new Error('This terminal is not connected to another machine with ssh.'))
    if (this.remote) return Promise.resolve(this.remote.destination)
    if (this.joining && !this.joining.late) return Promise.reject(new Error('Shell integration is already being turned on here.'))
    const name = crypto.randomBytes(16).toString('hex')
    return new Promise((resolve, reject) => {
      const joining = { name, late: false, resolve: () => { clearTimeout(timer); this.joining = null; resolve(ssh.destination) } }
      joining.reject = (message) => { clearTimeout(timer); joining.late = true; reject(new Error(message)) }
      const timer = setTimeout(() => joining.reject(`The shell on ${ssh.destination} did not answer. Shell integration works in Bash, Zsh and Fish 3.4 or later.`), JOIN_TIMEOUT)
      this.joining = joining
      this.remotes.set(name, { name, destination: ssh.destination, cwd: null })
      this.write(remoteShell.opening(name, { column, cols: this.cols }))
    })
  }

  // From here on, commands are those of the other machine's shell; the ssh command itself goes on underneath.
  enterRemote(remote) {
    if (!this.remote) {
      this.outer = this.current
      this.current = null
    }
    this.pendingCommand = undefined
    this.remote = remote
    this.emit('remote')
  }

  leaveRemote() {
    if (!this.remote) return
    if (this.current) this.finishCommand(null, true) // "exit", or what ran when the connection dropped
    this.current = this.outer
    this.outer = null
    this.remote = null
    this.pendingCommand = undefined
    this.emit('remote')
  }

  handleMark(event) {
    if (event.type === 'join') {
      if (this.joining?.name !== event.name) return
      if (this.joining.late) this.write('.\r') // gave up already: let the shell go on
      else if (!event.kind) this.joining.reject('Shell integration works in Bash, Zsh and Fish. That machine uses another shell.')
      else this.write(remoteShell.answer(event.kind, event.name))
      return
    }
    if (event.shell) {
      const remote = this.remotes.get(event.shell)
      if (!remote) return
      if (this.remote !== remote) this.enterRemote(remote)
      if (this.joining?.name === event.shell) this.joining.resolve()
    } else if (event.type === 'cwd' && this.joining && !this.joining.late) {
      this.remotes.get(this.joining.name).cwd = event.cwd // its folder comes just before its first mark
      return
    } else if (this.remote) {
      if (event.type === 'cwd') {
        this.remote.cwd = event.cwd
        return
      }
      // an end mark without a name is this computer's shell, once its ssh has ended
      if (event.type !== 'command-end' || this.sshInForeground()) return
      this.leaveRemote()
    } else if (this.current && /\bssh\b/.test(this.current.command ?? 'ssh') && /^(command-|output-)/.test(event.type) && this.sshInForeground()) {
      return // a shell on the other machine that marks its commands itself, as Fish 4 does: not the end of the ssh here
    }
    switch (event.type) {
      case 'command-line':
        // a line break in another machine's command could run it when it is put on the line here later
        // eslint-disable-next-line no-control-regex
        this.pendingCommand = this.remote && /[\x00-\x1f\x7f-\x9f]/.test(event.command) ? null : event.command
        break
      case 'command-unrecorded':
        this.pendingCommand = null
        break
      case 'output-start':
        this.current = {
          command: this.pendingCommand,
          recorded: typeof this.pendingCommand === 'string' && this.pendingCommand.trim() !== '',
          startedAt: Date.now(),
          cwd: this.remote ? this.remote.cwd : this.cwd,
          output: '',
          capturing: true,
        }
        this.pendingCommand = undefined
        this.emit('command-start', { command: this.current.recorded ? this.current.command : null, cwd: this.current.cwd, remote: this.remote?.destination })
        break
      case 'command-end':
        if (this.current) this.finishCommand(event.exitCode)
        break
      case 'cwd':
        this.oscHost = event.host || this.oscHost
        // from now on the shell reports its own folder (RFC 0003)
        this.cwdReported = true
        if (event.cwd && event.cwd !== this.cwd) {
          this.cwd = event.cwd
          this.emit('cwd', this.cwd)
        }
        break
      default:
        break
    }
  }

  // `cut`: no end mark is in the output, because the connection ended first
  finishCommand(exitCode, cut = false) {
    const finished = this.current
    this.current = null
    // The next prompt often arrives in the same chunk as the end mark: keep only what came before it. Zsh and Fish
    // also print an end-of-line mark (%, # or ⏎, spaces, then a carriage return) just before it (RFC 0006).
    const end = finished.output.lastIndexOf('\x1b]133;D')
    const raw = end === -1 ? finished.output : finished.output.slice(0, end)
    const outputTail = stripAnsi(raw).replace(/[%#⏎] {2,}\r[^\n]*$/, '').slice(-OUTPUT_TAIL_LIMIT)
    const entry = {
      id: crypto.randomUUID(),
      command: finished.recorded ? finished.command : null,
      recorded: finished.recorded && !this.privateSession,
      cwd: finished.cwd,
      startedAt: finished.startedAt,
      durationMs: Date.now() - finished.startedAt,
      exitCode,
      sessionId: this.id,
      tabTitle: this.name,
      device: os.hostname(),
      host: this.remote ? this.remote.destination : this.oscHost,
      branch: this.remote ? null : currentBranch(finished.cwd),
      outputTail,
      ...(this.remote && { remote: this.remote.destination }),
      ...(cut && { cut: true }),
    }
    this.lastCommand = entry
    this.emit('command', entry)
  }

  write(data) {
    if (!this.exited) this.pty.write(data)
  }

  resize(cols, rows) {
    if (this.exited) return
    const c = Math.max(2, Math.min(1000, Math.floor(cols)))
    const r = Math.max(1, Math.min(500, Math.floor(rows)))
    if (c === this.cols && r === this.rows) return
    this.cols = c
    this.rows = r
    this.pty.resize(c, r)
    this.emit('resize', c, r)
  }

  // What the terminal showed lately. When the oldest part was dropped, the cut can fall inside an image (RFC 0003), whose
  // rest would show as a page of letters, so the text starts after it.
  snapshot() {
    const text = this.scrollback.join('')
    return this.scrollbackCut ? afterCutSequence(text) : text
  }

  kill() {
    if (!this.exited) {
      try {
        this.pty.kill()
      } catch {
        // already gone
      }
    }
  }

  describe() {
    return {
      id: this.id,
      name: this.name,
      shell: path.basename(this.shell),
      cwd: this.cwd,
      pid: this.pid,
      cols: this.cols,
      rows: this.rows,
      private: this.privateSession,
      integrated: this.integrated,
      createdAt: this.createdAt,
      exited: this.exited,
      exitCode: this.exitCode,
      controller: this.controller,
      running: Boolean(this.current),
      agent: this.agent,
      sandboxed: this.sandboxed,
      profile: this.profile,
      ssh: this.ssh,
      remoteShell: this.remote?.destination ?? null,
      recording: Boolean(this.recorder),
    }
  }
}

function afterCutSequence(text) {
  // eslint-disable-next-line no-control-regex -- the ends and starts of escape sequences
  const first = /\x1b\\|\x07|\x1b[\]P]/.exec(text)
  if (!first || first[0] === '\x1b]' || first[0] === '\x1bP') return text
  // a bell on its own is a bell; after nothing but image data it is the end of an image
  if (first[0] === '\x07' && !/^[A-Za-z0-9+/=:;,._-]*$/.test(text.slice(0, first.index))) return text
  return text.slice(first.index + first[0].length)
}

function onPath(program) {
  for (const dir of (process.env.PATH || '/usr/bin:/bin').split(path.delimiter)) {
    const candidate = path.join(dir, program)
    try {
      fs.accessSync(candidate, fs.constants.X_OK)
      return candidate
    } catch {
      // keep looking
    }
  }
  return null
}

// Agents in a sandbox (RFC 0008, RFC 0010): the agent's shell runs under bubblewrap. The whole system is read-only;
// only the agent's folder and a private /tmp can be written; there is no network; folders that hold keys and Eloterm's
// own data are hidden, and so are the host's socket and the session's runtime sockets (ssh-agent, D-Bus, keyring),
// so the agent cannot reach outside through them.
function sandboxLaunch(shell, args, env, folder) {
  const bwrap = onPath('bwrap')
  if (!bwrap) throw new Error('The agent sandbox needs bubblewrap (the bwrap program). Install it, or turn the sandbox off in Settings → AI.')
  const home = os.homedir()
  const paths = require('../lib/paths.cjs')
  const hide = [
    ...['.ssh', '.aws', '.gnupg', '.kube', '.docker', '.azure', '.config/gcloud', '.config/gh', '.local/share/keyrings', '.password-store', '.netrc', '.git-credentials', '.npmrc', '.pypirc'].map((p) => path.join(home, p)),
    paths.configDir(),
    paths.dataDir(),
    paths.runtimeDir(),
    process.env.XDG_RUNTIME_DIR,
  ].filter((p, i, all) => p && all.indexOf(p) === i && fs.existsSync(p) && !folder.startsWith(p + path.sep) && folder !== p)
  // the folder first, then the hiding mounts, so a folder that contains ~/.ssh (the home folder) still hides it
  const mounts = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--bind', folder, folder]
  for (const p of hide) mounts.push(...(isDirectory(p) ? ['--tmpfs', p] : ['--ro-bind', '/dev/null', p]))
  const clean = { ...env, HISTFILE: '/dev/null', ELOTERM_SANDBOX: '1' }
  for (const name of ['SSH_AUTH_SOCK', 'DBUS_SESSION_BUS_ADDRESS', 'GNOME_KEYRING_CONTROL', 'GPG_AGENT_INFO']) delete clean[name]
  return { file: bwrap, args: [...mounts, '--unshare-net', '--unshare-ipc', '--die-with-parent', '--chdir', folder, '--', shell, ...args], env: clean }
}

function isDirectory(folder) {
  try {
    return typeof folder === 'string' && folder !== '' && fs.statSync(folder).isDirectory()
  } catch {
    return false
  }
}

module.exports = { Session, defaultShell, shellLaunch, afterCutSequence }
