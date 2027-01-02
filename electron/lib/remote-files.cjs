// Files named in the output of an SSH terminal (RFC 0003). One file is read over a connection of its own, made with the
// person's `ssh` and the options of the ssh that is running in that terminal. It never asks for a password (RFC 0010).
// The names come from the terminal's output, so they reach the other machine only as quoted words of a fixed script.
const crypto = require('node:crypto')
const fs = require('node:fs')
const { spawn } = require('node:child_process')
const { readCwd } = require('./procstats.cjs')

const LIMIT = 64 * 1024 * 1024
const QUIET = 20000 // gives up when nothing arrives for this long

const VALUE = 'BbcDEeFIiJLlmOopPQRSWw' // ssh options followed by a value
const KEEP = 'bcFiIJlmopPS' // those that say how to reach the machine; the rest forward ports or control the terminal
const FLAGS = '46C'
const DROP = /^(RemoteCommand|RequestTTY|LocalCommand|PermitLocalCommand|SessionType|StdinNull|ForkAfterAuthentication|BatchMode|ForwardAgent|ForwardX11|(Local|Remote|Dynamic)Forward|Tunnel)\b/i

// The options and the destination of a running ssh, or null when the words are not one.
function parseSsh(words) {
  if (!/(^|[\\/])ssh(\.exe)?$/i.test(words[0] ?? '')) return null
  const options = []
  for (let i = 1; i < words.length; i++) {
    const word = words[i]
    if (word === '--') return words[i + 1] ? { options, destination: words[i + 1] } : null
    if (!word.startsWith('-')) return { options, destination: word }
    if (word.startsWith('--')) continue
    for (let at = 1; at < word.length; at++) {
      const letter = word[at]
      if (VALUE.includes(letter)) {
        const value = word.slice(at + 1) || words[++i]
        if (letter === 'W' || value === undefined) return null // a jump through this machine, not a terminal
        if (KEEP.includes(letter) && !(letter === 'o' && DROP.test(value.trim()))) options.push(`-${letter}`, value)
        break
      }
      if (FLAGS.includes(letter)) options.push(`-${letter}`)
    }
  }
  return null
}

// The ssh in the foreground of a terminal, from the system's own process list.
function runningSsh(processes) {
  for (const p of processes) {
    if (!p.foreground) continue
    let words = null
    try {
      words = fs.readFileSync(`/proc/${p.pid}/cmdline`, 'utf8').split('\0').slice(0, -1)
    } catch {
      words = String(p.command || '').trim().split(/\s+/) // macOS and Windows give one line
    }
    const ssh = parseSsh(words)
    if (ssh) return { ...ssh, cwd: readCwd(p.pid) } // a key file may be named relative to its folder
  }
  return null
}

const quote = (text) => `'${text.replaceAll("'", `'\\''`)}'`

// Prints the first of the names that is a file, after a line only this request knows, so greetings are not taken for it.
function script(names, folder, mark) {
  const home = (name) => (name === '~' ? '"$HOME"' : name.startsWith('~/') ? `"$HOME"/${quote(name.slice(2))}` : quote(name))
  return [
    `say() { printf '\\n%s %s %s\\n' ${quote(mark)} "$1" "$2"; }`,
    folder ? `cd ${home(folder)} 2>/dev/null || { say missing 0; exit 0; }` : '',
    'i=0',
    `for f in ${names.map(home).join(' ')}; do`,
    '  if [ -f "$f" ]; then',
    '    [ -r "$f" ] || { say unreadable "$i"; exit 0; }',
    '    s=$(wc -c < "$f"); s=$((s))',
    `    [ "$s" -le ${LIMIT} ] || { say large "$i"; exit 0; }`,
    '    say "$i" "$s"; exec cat < "$f"',
    '  fi',
    '  i=$((i+1))',
    'done',
    'say missing 0',
    '',
  ].join('\n')
}

const nameOk = (name) => typeof name === 'string' && name.length > 0 && name.length <= 1024 && !/[\0\r\n]/.test(name)
const absolute = (name) => name.startsWith('/') || name.startsWith('~/')

// Reads the first of `names` that is a file on the other machine: { name, bytes }.
function read(ssh, { names, folder }, { command = 'ssh', quiet = QUIET } = {}) {
  const base = nameOk(folder) && (absolute(folder) || folder === '~') ? folder : null
  const wanted = (Array.isArray(names) ? names : []).filter(nameOk).filter((n) => base || absolute(n)).slice(0, 10)
  const host = ssh.destination
  if (!wanted.length) return Promise.reject(new Error('That name does not say which folder the file is in.'))
  const mark = `eloterm-${crypto.randomBytes(12).toString('hex')}`
  const args = [
    '-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ClearAllForwardings=yes', '-o', 'ForwardAgent=no', '-o', 'ForwardX11=no',
    '-o', 'PermitLocalCommand=no', '-o', 'RemoteCommand=none', ...ssh.options, '--', host, 'sh',
  ]
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: ssh.cwd || undefined, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const chunks = []
    let size = 0
    let errors = ''
    let timer
    const fail = (message) => { clearTimeout(timer); child.kill(); reject(new Error(message)) }
    const wait = () => {
      clearTimeout(timer)
      timer = setTimeout(() => fail(`${host} stopped answering.`), quiet)
    }
    wait()
    child.on('error', () => fail('The ssh program could not be started on this computer.'))
    child.stdin.on('error', () => {}) // the connection was refused; the exit code says so
    child.stdin.end(script(wanted, base, mark))
    child.stderr.on('data', (data) => { errors = (errors + data).slice(-4000) })
    child.stdout.on('data', (data) => {
      wait()
      chunks.push(data)
      size += data.length
      if (size > LIMIT + 1024 * 1024) fail('This file is larger than 64 MB.')
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const all = Buffer.concat(chunks)
      const at = all.indexOf(`\n${mark} `)
      if (at === -1) {
        if (code === 255 && /permission denied|host key verification|passphrase|authentication/i.test(errors)) {
          return reject(new Error(`${host} did not accept a second connection without a password. Showing files needs a key that ssh can use without asking, for example one in ssh-agent.`))
        }
        const reason = errors.trim().split('\n').at(-1)?.trim()
        return reject(new Error(code === 255 ? `Could not connect to ${host}${reason ? `: ${reason}` : '.'}` : `${host} could not read files for Eloterm. It needs a Unix shell.`))
      }
      const end = all.indexOf('\n', at + 1)
      const [, what, number] = all.subarray(at + 1, end).toString().split(' ')
      if (what === 'missing') return reject(new Error(`No file with that name was found on ${host}.`))
      if (what === 'unreadable') return reject(new Error(`You do not have permission to read that file on ${host}.`))
      if (what === 'large') return reject(new Error('This file is larger than 64 MB.'))
      const bytes = all.subarray(end + 1, end + 1 + Number(number))
      if (bytes.length < Number(number)) return reject(new Error(`The connection to ${host} ended before the whole file arrived.`))
      resolve({ name: wanted[Number(what)], bytes: new Uint8Array(bytes) })
    })
  })
}

module.exports = { parseSsh, runningSsh, script, read }
