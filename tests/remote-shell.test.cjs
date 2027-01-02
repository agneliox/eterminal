// Shell integration in the shell of an SSH terminal (RFC 0006), end to end with real shells. The stand-in `ssh` is
// script(1), which gives the shell a terminal of its own, as sshd does. Zsh and Fish are tested where they are installed or
// named by ELOTERM_TEST_ZSH and ELOTERM_TEST_FISH. Run under Electron's Node (npm run test:host).
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { tempDirs, waitFor } = require('./helpers.cjs')

const root = tempDirs('remote-shell')
const home = path.join(root, 'home')
const bin = path.join(root, 'bin')
const there = path.join(root, 'there')
for (const dir of [home, bin, path.join(there, 'my app')]) fs.mkdirSync(dir, { recursive: true })
process.env.HOME = home
process.env.SHELL = '/bin/bash'
process.env.ELOTERM_HOST_IDLE_MS = '600000'
const has = (program) => {
  try {
    return execFileSync('sh', ['-c', `command -v ${program}`], { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}
const modules = process.env.ELOTERM_TEST_ZSH_MODULES ? `module_path=(${process.env.ELOTERM_TEST_ZSH_MODULES})\n` : ''
fs.writeFileSync(path.join(there, '.zshrc'), `${modules}PROMPT="ada@there:%~%# "\n`)
fs.writeFileSync(path.join(there, '.bashrc'), 'PS1="ada@there:\\w\\$ "\n')
const shells = { bash: 'bash', zsh: process.env.ELOTERM_TEST_ZSH || has('zsh'), fish: process.env.ELOTERM_TEST_FISH || has('fish'), sh: has('dash') }
fs.writeFileSync(path.join(bin, 'ssh'), `#!/bin/bash
cd '${there}'
case $1 in
  ada@bash) c='bash -i';; ada@zsh) c='${shells.zsh} -i';; ada@fish) c='${shells.fish} -i';; ada@sh) c='${shells.sh} -i';; ada@cat) c='cat';;
esac
HOME='${there}' exec -a ssh script -qf -E never -c "$c" "$1"
`, { mode: 0o755 })
process.env.PATH = `${bin}:${process.env.PATH}`

const paths = require('../electron/lib/paths.cjs')
const { Host, serveLocal } = require('../electron/host/host.cjs')
const { HostClient } = require('../electron/lib/host-client.cjs')
const { stripAnsi } = require('../electron/lib/osc.cjs')
const host = new Host()
const client = new HostClient()
const events = []
client.on('event', (e) => events.push(e))
const commands = (id) => events.filter((e) => e.t === 'command' && e.id === id).map((e) => e.entry)
const screen = (id) => stripAnsi(host.sessions.get(id).scrollback.join(''))
const input = (id, data) => client.request({ t: 'input', id, data })
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test.before(async () => {
  serveLocal(host, paths.socketPath())
  await client.connect({ spawnIfMissing: false })
})
test.after(async () => {
  client.close()
  for (const s of host.sessions.values()) s.kill()
  await waitFor(() => host.sessions.size === 0).catch(() => {})
  host.server.close()
  clearTimeout(host.idleTimer)
  host.history.close()
})

async function connect(to, options = {}) {
  const s = await client.request({ t: 'create', options: { cols: 200, rows: 30, cwd: home, ...options } })
  await client.request({ t: 'attach', id: s.id })
  await wait(400)
  await input(s.id, `ssh ${to}\r`)
  await waitFor(() => host.sessions.get(s.id).sshInForeground())
  await wait(1200)
  return s.id
}

for (const shell of ['bash', 'zsh', 'fish']) {
  test(`${shell} on another machine: commands, exit codes, folders, and back`, { timeout: 40000, skip: !shells[shell] && `no ${shell} on this machine` }, async () => {
    const id = await connect(`ada@${shell}`)
    const session = host.sessions.get(id)
    await assert.rejects(client.request({ t: 'run', id, command: 'true', remote: true }), /without shell integration/)
    assert.equal(commands(id).length, 0, 'the ssh is still running, whatever the other shell prints')
    await input(id, 'touch must-not-run') // half a command, not entered
    await wait(200)
    assert.equal(await client.request({ t: 'join-remote', id }), `ada@${shell}`)
    assert.ok(!fs.existsSync(path.join(there, 'must-not-run')), 'what was on the line did not run')
    assert.equal(session.describe().remoteShell, `ada@${shell}`)
    assert.equal(session.describe().running, false, 'the ssh underneath does not count as a command')
    assert.ok(!screen(id).includes(Buffer.from('__eloterm').toString('base64').slice(0, 10)), 'the script is not shown')
    const run = (command) => client.request({ t: 'run', id, command, remote: true, timeoutMs: 5000 })
    const first = await run('echo "a; b"')
    assert.deepEqual([first.command, first.exitCode, first.remote, first.host, first.branch, first.recorded], ['echo "a; b"', 0, `ada@${shell}`, `ada@${shell}`, null, true])
    assert.equal(first.outputTail.trim(), 'a; b')
    assert.equal(first.cwd, there)
    assert.equal((await run('sh -c "exit 7"')).exitCode, 7)
    await run('cd "my app"')
    assert.equal((await run('pwd')).cwd, path.join(there, 'my app'))
    assert.equal((await run(' echo hidden')).recorded, false)
    const masked = await run('echo password=hunter2hunter2')
    assert.equal(masked.recorded, true)
    const saved = host.history.search({ text: '' })
    assert.ok(saved.some((e) => e.command === 'pwd' && e.host === `ada@${shell}`))
    assert.ok(!JSON.stringify(saved).includes('hunter2hunter2'))
    assert.ok(!saved.some((e) => e.command?.includes('__eloterm') || e.command?.includes('633;J')))
    await assert.rejects(client.request({ t: 'run', id, command: 'git push' }), /connected to ada@/, 'nothing meant for this computer runs there')
    // the other machine cannot end or fake the state with marks of its own
    await run(String.raw`printf '\033]133;D;0\007\033]133;C\007\033]633;E;evil\007\033]633;E;evil;eloterm=00000000000000000000000000000000\007'`)
    assert.equal(session.remote?.destination, `ada@${shell}`)
    if (shell === 'bash') assert.ok(!(await run('history')).outputTail.includes('633;J'), 'the typed line is not in its history')
    await input(id, 'exit\r')
    await waitFor(() => !session.remote && !session.current)
    await wait(300)
    const entries = commands(id)
    assert.ok(!entries.some((e) => e.command === 'evil'))
    assert.deepEqual(entries.slice(-2).map((e) => [e.command, e.remote, Boolean(e.cut)]), [['exit', `ada@${shell}`, true], [`ssh ada@${shell}`, undefined, false]])
    const local = await client.request({ t: 'run', id, command: 'pwd' })
    assert.deepEqual([local.cwd, local.remote, local.outputTail.trim()], [home, undefined, home])
    for (const name of fs.readdirSync(there)) assert.ok(!/eloterm/i.test(name), 'nothing was left there')
  })
}

test('a shell or program that cannot take the script gets nothing more than the line', { timeout: 30000, skip: !shells.sh && 'no dash' }, async () => {
  const id = await connect('ada@sh')
  await assert.rejects(client.request({ t: 'join-remote', id }), /uses another shell/)
  await input(id, 'echo still-$((40+2))\r')
  await waitFor(() => screen(id).includes('still-42'))
  const other = await connect('ada@cat')
  await assert.rejects(client.request({ t: 'join-remote', id: other }), /did not answer/)
  assert.ok(!/^[A-Za-z0-9+/]{150,}$/m.test(screen(other)))
  const plain = await client.request({ t: 'create', options: { cols: 80, rows: 24, cwd: home } })
  await wait(300)
  await assert.rejects(client.request({ t: 'join-remote', id: plain.id }), /not connected/)
})

test('without integration on this computer, the process list says when the ssh ended', { timeout: 20000 }, async () => {
  const id = await connect('ada@bash', { integration: false })
  await client.request({ t: 'join-remote', id })
  assert.equal((await client.request({ t: 'run', id, command: 'echo x', remote: true })).exitCode, 0)
  await input(id, 'exit\r')
  await wait(500)
  await client.request({ t: 'stats', id })
  assert.equal(host.sessions.get(id).describe().remoteShell, null)
  assert.equal(host.sessions.get(id).current, null)
})
