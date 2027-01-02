// The command line end to end (RFC 0013): `eloterm` runs on a pseudo-terminal standing in for the person's own
// terminal, against a real Eloterm host (Bash on a pseudo-terminal) and an Eloterm server in this process. It starts a
// session, records history, detaches with Enter ~. while the session keeps running, comes back with attach, lists
// sessions, shows the account and sharing, and shares a session with a pairing address.
// Run under Electron's Node (npm run test:host), because node-pty is built for Electron.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { tempDirs, waitFor } = require('./helpers.cjs')

const root = tempDirs('cli')
process.env.HOME = path.join(root, 'home') // no personal ~/.bashrc in tests
fs.mkdirSync(process.env.HOME, { recursive: true })
process.env.SHELL = '/bin/bash'
process.env.ELOTERM_HOST_IDLE_MS = '600000'
process.env.ELOTERM_KEYCHAIN = 'memory'

const pty = require('node-pty')
const paths = require('../electron/lib/paths.cjs')
const { Host, serveLocal } = require('../electron/host/host.cjs')
const { RemoteAccess } = require('../electron/host/remote.cjs')
const { ElotermServer } = require('../server/index.cjs')

const cliScript = path.join(__dirname, '..', 'cli', 'eloterm.cjs')
const env = () => ({ ...process.env, ELECTRON_RUN_AS_NODE: '1', TERM: 'xterm-256color' })
let host
let server

test.before(async () => {
  host = new Host()
  serveLocal(host, paths.socketPath())
  host.remote = new RemoteAccess(host)
  server = new ElotermServer({ dbFile: path.join(root, 'server.sqlite') })
  process.env.ELOTERM_SERVER_URL = `http://127.0.0.1:${await server.listen(0)}`
})

test.after(async () => {
  host.remote.disconnect()
  for (const s of host.sessions.values()) s.kill()
  await waitFor(() => host.sessions.size === 0).catch(() => {})
  host.server.close()
  clearTimeout(host.idleTimer)
  host.history.close()
  server.close()
})

// eloterm on a pseudo-terminal: what it printed so far, a way to type, and its exit code once it ends.
function terminal(args) {
  const term = pty.spawn(process.execPath, [cliScript, ...args], { name: 'xterm-256color', cols: 100, rows: 30, cwd: process.env.HOME, env: env() })
  const t = { output: '', code: null, type: (text) => term.write(text), term }
  term.onData((d) => (t.output += d))
  term.onExit(({ exitCode }) => (t.code = exitCode))
  return t
}

// eloterm without a terminal, for commands that only print.
function run(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [cliScript, ...args], { env: env() }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }))
  })
}

test('new asks once about history, attaches, records commands; Enter ~. detaches and the session keeps running', { timeout: 30000 }, async () => {
  const t = terminal(['new', '--name', 'build'])
  await waitFor(() => t.output.includes('[y/N]'), 10000)
  t.type('y\r')
  await waitFor(() => host.sessions.size === 1 && [...host.sessions.values()][0].scrollback.join('').includes('\x1b]133;A'), 10000)
  const session = [...host.sessions.values()][0]
  assert.equal(session.name, 'build')
  assert.equal(session.integrated, true)
  assert.equal(session.cols, 100) // the session takes the size of this terminal
  t.type('echo from-the-cli\r')
  await waitFor(() => session.lastCommand?.command === 'echo from-the-cli', 10000)
  await waitFor(() => t.output.split('from-the-cli').length >= 3)
  assert.ok(host.history.search({ text: 'from-the-cli' }).length >= 1)
  t.type('~.') // right after Enter
  await waitFor(() => t.code !== null, 10000)
  assert.equal(t.code, 0)
  assert.match(t.output, /Detached\. The session keeps running/)
  assert.equal(host.sessions.size, 1)
  assert.equal(session.exited, false)
})

test('ls lists the session; attach by name shows it again and ends with the shell', { timeout: 30000 }, async () => {
  const listed = await run(['ls'])
  assert.equal(listed.code, 0)
  assert.match(listed.stdout, /build\s+bash/)
  const t = terminal(['attach', 'build'])
  await waitFor(() => t.output.includes('from-the-cli'), 10000) // the snapshot of the screen
  t.type('~?')
  await waitFor(() => t.output.includes('~.  detach'))
  t.type('exit\r')
  await waitFor(() => t.code !== null, 10000)
  assert.match(t.output, /The session ended \(exit code 0\)/)
  assert.equal(t.code, 0)
  await waitFor(() => host.sessions.size === 0)
  const none = await run(['attach'])
  assert.equal(none.code, 1)
  assert.match(none.stderr, /No sessions are running/)
})

test('status and devices before signing in; a wrong command explains', async () => {
  const status = await run(['status'])
  assert.match(status.stdout, new RegExp(`not signed in \\(server ${process.env.ELOTERM_SERVER_URL.replace(/[.]/g, '\\.')}\\)`))
  assert.match(status.stdout, /Sharing:\s+off/)
  const devices = await run(['devices'])
  assert.match(devices.stdout, /Sharing is off/)
  const wrong = await run(['frobnicate'])
  assert.equal(wrong.code, 2)
  const usage = await run(['approve'])
  assert.equal(usage.code, 2)
  assert.match(usage.stderr, /needs the id of a device/)
})

test('browse opens a page in the window, only from this machine, and only web addresses (RFC 0016)', async () => {
  const none = await run(['browse', 'localhost:3000'])
  assert.equal(none.code, 1)
  assert.match(none.stderr, /No Eloterm window is open/)
  const got = []
  const window = { id: 'w', kind: 'local', window: true, attached: new Set(), send: (m) => got.push(m) }
  host.clients.add(window)
  try {
    const shown = await run(['browse', 'localhost:3000/app'])
    assert.equal(shown.code, 0, shown.stderr)
    assert.match(shown.stdout, /Opened http:\/\/localhost:3000\/app in Eloterm/)
    assert.deepEqual(got.filter((m) => m.t === 'browse'), [{ t: 'browse', id: null, url: 'http://localhost:3000/app' }])
    assert.match((await run(['browse', 'file:///etc/passwd'])).stderr, /only web addresses/)
    assert.equal((await run(['browse'])).code, 2)
    await assert.rejects(async () => host.handle({ id: 'r', kind: 'remote', attached: new Set() }, { t: 'browse', url: 'https://example.com' }), /Only the window on this machine/)
    assert.equal(got.filter((m) => m.t === 'browse').length, 1)
  } finally {
    host.clients.delete(window)
  }
})

test('share turns on live sessions, shows a pairing address and QR code, then attaches', { timeout: 40000 }, async () => {
  // a device signed in before, with the token in a file (eloterm login --store-token-in-file)
  const accountId = server.store.signInIdentity({ provider: 'dev', subject: 'lin', name: 'Lin' })
  const device = server.store.createDevice(accountId, 'workstation')
  fs.writeFileSync(path.join(paths.dataDir(), 'account.json'), JSON.stringify({ server: process.env.ELOTERM_SERVER_URL, deviceId: device.id, account: { name: 'Lin' } }))
  fs.writeFileSync(path.join(paths.dataDir(), 'account-token'), device.token, { mode: 0o600 })
  const status = await run(['status'])
  assert.match(status.stdout, /signed in as Lin/)

  const t = terminal(['share', '--name', 'pairing'])
  await waitFor(() => t.output.includes('Press Enter to start'), 20000)
  assert.match(t.output, /Turning on live sessions for this machine, through http:\/\/127\.0\.0\.1/)
  assert.match(t.output, /\/web\/#pair=[\w-]+\.[\w-]+\.[\w-]+\.[\w-]+/)
  assert.ok(host.remote.connected)
  assert.ok(host.remote.pairing)
  t.type('\r')
  await waitFor(() => [...host.sessions.values()].some((s) => s.name === 'pairing' && s.scrollback.join('').includes('\x1b]133;A')), 10000)
  await waitFor(() => host.remote.pairing === null) // the code is withdrawn once the session starts
  t.type('~.')
  await waitFor(() => t.code !== null, 10000)
  assert.equal(t.code, 0)
  const shared = await run(['ls'])
  assert.match(shared.stdout, /pairing\s+bash.*yes$/m)
})

// (with --yes it ends the host, which here is this test process)
test('host stop asks first, and without an answer ends nothing', { timeout: 15000 }, async () => {
  const refused = await run(['host', 'stop']) // no terminal to answer: nothing ends
  assert.equal(refused.code, 1)
  assert.ok(host.sessions.size >= 1)
})
