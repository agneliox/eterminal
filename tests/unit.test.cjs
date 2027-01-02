// Pure-module tests (no terminal needed): shell-integration marks, secret filters, history store.
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { tempDirs } = require('./helpers.cjs')

tempDirs('unit')
const { OscScanner, stripAnsi } = require('../electron/lib/osc.cjs')
const { maskSecrets } = require('../electron/lib/secrets.cjs')
const { HistoryStore } = require('../electron/lib/history.cjs')

test('osc scanner reads command marks, even split across chunks', () => {
  const scanner = new OscScanner()
  const events = [
    ...scanner.push('prompt\x1b]633;E;git commit -m "a\\x3b b"\x07\x1b]13'),
    ...scanner.push('3;C\x07output\x1b]133;D;1\x07\x1b]7;file://box/home/a%20b\x1b\\'),
  ]
  assert.deepEqual(events, [
    { type: 'command-line', command: 'git commit -m "a; b"' },
    { type: 'output-start' },
    { type: 'command-end', exitCode: 1 },
    { type: 'cwd', host: 'box', cwd: '/home/a b' },
  ])
})

test('osc scanner reports unrecorded commands', () => {
  assert.deepEqual(new OscScanner().push('\x1b]633;U\x07'), [{ type: 'command-unrecorded' }])
})

test('stripAnsi removes character set and keypad sequences', () => {
  assert.equal(stripAnsi('\x1b(Bok\x1b=\x1b>\x1b7\x1b8 done'), 'ok done')
})

test('stripAnsi leaves plain text', () => {
  assert.equal(stripAnsi('\x1b[31mred\x1b[0m\r\nnext\x1b]133;D;0\x07'), 'red\nnext')
})

test('secret filters mask secrets and keep the command readable', () => {
  const cases = [
    ['export OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz123', 'export OPENAI_API_KEY=••••'],
    ['curl -H "Authorization: Bearer abcdef1234567890xyz" https://x', 'curl -H "Authorization: Bearer ••••" https://x'],
    ['git clone https://me:hunter2secret@github.com/a/b', 'git clone https://me:••••@github.com/a/b'],
    ['mysql -u root -pS3cretPass db', 'mysql -u root -p•••• db'],
    ['deploy --token=ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'deploy --token=••••'],
    ['echo AKIAABCDEFGHIJKLMNOP', 'echo ••••'],
  ]
  for (const [input, expected] of cases) assert.equal(maskSecrets(input).text, expected, input)
  assert.equal(maskSecrets('ls -la /tmp').found, 0)
  assert.equal(maskSecrets('git status').text, 'git status')
})

test('history store adds, searches, deletes with tombstones, and merges remote entries', () => {
  const store = new HistoryStore(path.join(require('../electron/lib/paths.cjs').ensure(process.env.ELOTERM_DATA_DIR), 'h.sqlite'))
  const a = store.add({ command: 'npm test', cwd: '/w', exitCode: 1, sessionId: 's1', startedAt: 1000 })
  store.add({ command: 'ls 100%_done', cwd: '/w', exitCode: 0, sessionId: 's2', startedAt: 2000 })
  assert.equal(store.search({ text: 'npm' }).length, 1)
  assert.equal(store.search({ text: '100%_' }).length, 1)
  assert.equal(store.search({ failedOnly: true })[0].command, 'npm test')
  assert.equal(store.search({ sessionId: 's2' }).length, 1)
  store.delete(a.id)
  assert.equal(store.search({}).length, 1)
  assert.equal(store.get(a.id).deleted, true)
  assert.equal(store.unsynced().length, 2)
  // a remote, newer live copy does not resurrect a deleted entry
  assert.equal(store.applyRemote({ ...a, deleted: false, updatedAt: Date.now() + 1000 }), false)
  assert.equal(store.applyRemote({ id: 'remote-1', command: 'make', startedAt: 3000, updatedAt: 5 }), true)
  assert.equal(store.search({ text: 'make' }).length, 1)
  store.close()
})

test('saved workspaces: same name replaces, private tabs are skipped, newer wins, deletions are kept as markers', () => {
  const { WorkspaceStore } = require('../electron/features/workspaces.cjs')
  const dir = require('node:fs').mkdtempSync(path.join(require('../electron/lib/paths.cjs').ensure(process.env.ELOTERM_DATA_DIR), 'ws-'))
  const store = new WorkspaceStore(dir)
  assert.throws(() => store.save('only private', [{ title: 'p', private: true, panes: [{ cwd: '/x' }] }]), /private tabs are never saved/)
  assert.throws(() => store.save('  ', [{ title: 'a', private: false, panes: [{ cwd: '/a' }] }]), /name/)
  const nine = Array.from({ length: 9 }, (_, i) => ({ cwd: `/p${i}` }))
  const capped = store.save('many', [{ title: 'a', private: false, panes: nine }])
  assert.equal(capped.tabs[0].panes.length, 8, 'at most eight panes per tab')
  store.delete(capped.id)
  // the split layout is kept when it names each pane once, and dropped otherwise (it can arrive through sync)
  const layout = { dir: 'row', children: [{ pane: 0 }, { dir: 'column', children: [{ pane: 1 }, { pane: 2 }], sizes: [0.5, 0.5] }], sizes: [0.4, 0.6] }
  const first = store.save('Web', [{ title: 'a', private: false, panes: [{ cwd: '/a' }, { cwd: '/b' }, { cwd: '/c' }], layout }])
  assert.equal(first.tabs[0].panes.length, 3)
  assert.deepEqual(first.tabs[0].layout, layout)
  const { normalise } = require('../electron/features/workspaces.cjs')
  const panes = [{ cwd: '/a' }, { cwd: '/b' }]
  for (const bad of [
    { dir: 'row', children: [{ pane: 0 }, { pane: 0 }], sizes: [0.5, 0.5] },
    { dir: 'row', children: [{ pane: 0 }, { pane: 5 }], sizes: [0.5, 0.5] },
    { dir: 'diagonal', children: [{ pane: 0 }, { pane: 1 }], sizes: [0.5, 0.5] },
    { dir: 'row', children: [{ pane: 0 }, { pane: 1 }], sizes: [0.5] },
    { dir: 'row', children: [{ pane: 0 }], sizes: [1] },
    { pane: 0 },
    'row',
  ]) assert.equal(normalise([{ title: 'x', panes, layout: bad }])[0].layout, undefined, JSON.stringify(bad))
  const again = store.save('web', [{ title: 'b', private: false, profile: 'p-build', panes: [{ cwd: null }] }])
  assert.equal(again.tabs[0].profile, 'p-build', 'the profile a tab was opened with is kept')
  assert.equal(again.id, first.id)
  assert.equal(store.list().length, 1)
  assert.equal(store.applyRemote({ id: first.id, name: 'old', tabs: [], updatedAt: 1 }), false, 'older remote copy is ignored')
  assert.ok(store.delete(first.id))
  assert.equal(store.list().length, 0)
  assert.equal(store.all()[0].deleted, true)
  assert.ok(store.applyRemote({ id: first.id, name: 'Web', tabs: [{ title: 'c', panes: [{ cwd: '/c' }] }], updatedAt: Date.now() + 1000 }))
  assert.equal(store.list()[0].tabs[0].title, 'c')
})

test('shell history import: bash, zsh and fish formats; retention removes old entries', () => {
  const { parse } = require('../electron/lib/shell-history.cjs')
  const bash = parse('bash', '#1700000000\nls -la\n echo hidden\nmake\n', 1750000000000)
  assert.deepEqual(bash, [{ command: 'ls -la', startedAt: 1700000000000 }, { command: 'make', startedAt: 1749999999999 }])
  const zsh = parse('zsh', ': 1700000001:0;git status\n: 1700000002:3;for i in 1 2; do\\\necho $i; done\nplain\n')
  assert.deepEqual(zsh.slice(0, 2), [{ command: 'git status', startedAt: 1700000001000 }, { command: 'for i in 1 2; do\necho $i; done', startedAt: 1700000002000 }])
  assert.equal(zsh[2].command, 'plain')
  const fish = parse('fish', '- cmd: echo a\\nb\n  when: 1700000003\n  paths:\n    - x\n- cmd: cd \\\\srv\n  when: 1700000004\n')
  assert.deepEqual(fish, [{ command: 'echo a\nb', startedAt: 1700000003000 }, { command: 'cd \\srv', startedAt: 1700000004000 }])

  const store = new HistoryStore(path.join(require('../electron/lib/paths.cjs').ensure(process.env.ELOTERM_DATA_DIR), 'import.sqlite'))
  assert.equal(store.importEntries(bash), 2)
  assert.equal(store.importEntries(bash), 0, 'importing twice adds nothing')
  store.add({ command: 'recent', startedAt: Date.now() })
  assert.equal(store.prune(Date.now() - 86400000), 2)
  assert.deepEqual(store.search({}).map((e) => e.command), ['recent'])
  store.close()
})

test('profiles: validation, the ssh command line and reading ~/.ssh/config', () => {
  const profiles = require('../electron/lib/profiles.cjs')
  assert.deepEqual(profiles.sshCommand({ id: 'a', name: 'a', kind: 'ssh', host: 'box' }).args, ['--', 'box'])
  assert.deepEqual(profiles.sshCommand({ id: 'a', name: 'a', kind: 'ssh', host: 'box', user: 'lin', port: '2200' }).args, ['-p', '2200', '--', 'lin@box'])
  for (const bad of [{ host: '-oProxyCommand=x' }, { host: 'a b' }, { host: 'box', user: '-x' }, { host: 'box', port: 70000 }, { host: 'box', identityFile: '-F/x' }]) {
    assert.throws(() => profiles.validate({ id: 'a', name: 'a', kind: 'ssh', ...bad }))
  }
  assert.throws(() => profiles.validate({ id: 'a', name: '', kind: 'shell' }), /name/)
  assert.equal(profiles.validate({ id: 'a', name: 'z', kind: 'shell', shell: 'zsh' }).shell, 'zsh')
  const hosts = profiles.parseSshConfig(`
# comment
Host build staging
  HostName build.internal
  User ada
  Port 2222
Host *.corp
  User nobody
Match host x
  User skipped
Host bastion # jump host
  IdentityFile ~/.ssh/bastion
`)
  assert.deepEqual(hosts.map((h) => h.alias), ['build', 'staging', 'bastion'])
  assert.equal(hosts[0].host, 'build.internal')
  assert.equal(hosts[1].user, 'ada')
  assert.equal(hosts[1].port, 2222)
  assert.equal(hosts[2].identityFile, '~/.ssh/bastion')
})

test('other systems: folders, the host pipe on Windows and macOS process lists (RFC 0002)', () => {
  const paths = require('../electron/lib/paths.cjs')
  const os = require('node:os')
  assert.equal(paths.systemDir('config', 'darwin'), path.join(os.homedir(), 'Library', 'Application Support', 'Eloterm'))
  assert.equal(paths.systemDir('config', 'win32', { APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }), path.join('C:\\Users\\a\\AppData\\Roaming', 'Eloterm'))
  assert.equal(paths.systemDir('data', 'win32', { LOCALAPPDATA: 'L' }), path.join('L', 'Eloterm'))
  assert.equal(paths.systemDir('data', 'linux', { XDG_DATA_HOME: '/x' }), '/x/eloterm')
  assert.match(paths.socketPath('win32'), /^\\\\\.\\pipe\\eloterm-[0-9a-f]{16}$/)
  assert.equal(paths.socketPath('win32'), paths.socketPath('win32'))
  // shells read their start-up scripts themselves, so never from inside app.asar (0.1.1 had no history because of this)
  assert.equal(paths.unpacked('/opt/Eloterm/resources/app.asar/electron/shell-integration'), '/opt/Eloterm/resources/app.asar.unpacked/electron/shell-integration')
  assert.equal(paths.unpacked('C:\\E\\resources\\app.asar\\electron\\shell-integration'), 'C:\\E\\resources\\app.asar.unpacked\\electron\\shell-integration')
  assert.equal(paths.unpacked('/home/a/eloterm/electron/shell-integration'), '/home/a/eloterm/electron/shell-integration')
  assert.equal(paths.unpacked('/opt/Eloterm/resources/app.asar.unpacked/electron/x'), '/opt/Eloterm/resources/app.asar.unpacked/electron/x')

  const { parsePs } = require('../electron/lib/procstats.cjs')
  const procs = parsePs([
    '  501   400   501   501 Ss    2048   0:01.50 -zsh',
    '  777   501   777   501 S+   10240   1:02.25 node server.js --port 3000',
    'garbage',
  ].join('\n'))
  assert.equal(procs.size, 2)
  const node = procs.get(777)
  assert.equal(node.ppid, 501)
  assert.equal(node.tpgid, 501)
  assert.equal(node.rss, 10240 * 1024)
  assert.equal(node.command, 'node server.js --port 3000')
})

test('keychain backends: secrets go through input, never the command line (RFC 0010)', async () => {
  const { backend } = require('../electron/lib/keychain.cjs')
  const calls = []
  const fakeRun = (program, args, input) => {
    calls.push({ program, args, input })
    if (program === 'powershell.exe') return Promise.resolve(`sealed:${input}\n`)
    return Promise.resolve('value\n')
  }
  const secret = 'sk-"x\\y'
  await backend('darwin', fakeRun).set('ai.anthropic', secret)
  assert.deepEqual(calls[0].args, ['-i'])
  assert.equal(calls[0].input, 'add-generic-password -U -s eloterm -a "ai.anthropic" -l "Eloterm: ai.anthropic" -w "sk-\\"x\\\\y"\n')
  assert.equal(await backend('darwin', fakeRun).get('ai.anthropic'), 'value')

  await backend('linux', fakeRun).set('ai.anthropic', secret)
  assert.equal(calls.at(-1).program, 'secret-tool')
  assert.equal(calls.at(-1).input, secret)

  const dir = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'eloterm-dpapi-'))
  const win = backend('win32', fakeRun, () => dir)
  await win.set('ai.anthropic', secret)
  const stored = JSON.parse(require('node:fs').readFileSync(path.join(dir, 'secrets.dpapi.json'), 'utf8'))
  assert.equal(stored['ai.anthropic'], `sealed:${Buffer.from(secret).toString('base64')}`)
  for (const call of calls) assert.ok(!call.args.join(' ').includes(secret))
  await win.remove('ai.anthropic')
  assert.equal(await win.get('ai.anthropic'), null)
})

test('Windows process list: parsing, the tree under the shell and its foreground program (RFC 0002)', () => {
  const { parseWindowsProcesses, ProcSampler } = require('../electron/lib/procstats.cjs')
  const list = [
    { ProcessId: 10, ParentProcessId: 1, Name: 'powershell.exe', CommandLine: 'powershell.exe', WorkingSetSize: 50e6, KernelModeTime: 1e7, UserModeTime: 1e7, Started: 100 },
    { ProcessId: 20, ParentProcessId: 10, Name: 'node.exe', CommandLine: 'node old.js', WorkingSetSize: 30e6, KernelModeTime: 0, UserModeTime: 5e6, Started: 200 },
    { ProcessId: 30, ParentProcessId: 10, Name: 'claude.exe', CommandLine: 'claude', WorkingSetSize: 80e6, KernelModeTime: 0, UserModeTime: 1e6, Started: 300 },
    { ProcessId: 31, ParentProcessId: 30, Name: 'git.exe', CommandLine: null, WorkingSetSize: 1e6, Started: 310 },
    { ProcessId: 99, ParentProcessId: 1, Name: 'other.exe', Started: 50 },
  ]
  const stats = parseWindowsProcesses(JSON.stringify(list))
  assert.equal(stats.size, 5)
  assert.equal(stats.get(10).comm, 'powershell')
  assert.equal(stats.get(10).ticks, 200)
  assert.equal(stats.get(31).command, 'git.exe')
  assert.equal(parseWindowsProcesses(JSON.stringify(list[0])).size, 1)
  assert.equal(parseWindowsProcesses('not json').size, 0)

  const sampler = new ProcSampler()
  for (let i = 0; i < 2; i++) {
    const result = sampler.sample(10, stats)
    assert.deepEqual(result.processes.map((p) => p.pid).sort(), [10, 20, 30, 31])
    assert.deepEqual(result.processes.filter((p) => p.foreground).map((p) => p.pid).sort(), [30, 31])
    assert.equal(result.foreground.name, 'claude')
  }
})

test('the terminal\'s right-click menu: copy only with a selection, each item sends its action (RFC 0003)', () => {
  const { terminalMenuTemplate } = require('../electron/lib/terminal-menu.cjs')
  const sent = []
  const run = (action) => () => sent.push(action)
  const items = (state) => terminalMenuTemplate(run, state).filter((i) => i.type !== 'separator')
  const byLabel = (state) => Object.fromEntries(items(state).map((i) => [i.label, i]))
  const none = byLabel({ selection: false, ai: true })
  assert.equal(none.Copy.enabled, false)
  assert.equal(none['Copy as HTML'].enabled, false)
  assert.equal(none['Explain Selection'].enabled, false)
  assert.notEqual(none.Paste.enabled, false)
  const some = byLabel({ selection: true, ai: true })
  assert.equal(some.Copy.enabled, true)
  assert.equal(some['Explain Selection'].enabled, true)
  assert.equal(byLabel({ selection: true, ai: false })['Explain Selection'].enabled, false)
  for (const item of items({ selection: true })) item.click()
  assert.deepEqual(sent, ['explain-selection', 'assistant', 'copy', 'copy-html', 'copy-output', 'paste', 'select-all', 'find', 'history', 'clear', 'split-right', 'split-down', 'close-pane'])
  const onLink = items({ link: true }).slice(0, 3)
  for (const item of onLink) item.click()
  assert.deepEqual(sent.slice(-3), ['link-here', 'link-browser', 'link-copy'])
  assert.equal(none['Open Link in Eloterm'], undefined)
  assert.equal(some.Copy.accelerator, 'Ctrl+Shift+C')
  assert.equal(some.Paste.accelerator, 'Ctrl+Shift+V')
})
