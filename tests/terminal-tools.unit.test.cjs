// The logic behind the terminal's tools (RFC 0003, RFC 0006, RFC 0014, RFC 0015): the production guard, file names in
// output, typing, ports, editors, runbooks and recordings.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { EventEmitter, once } = require('node:events')
const { tempDirs } = require('./helpers.cjs')

const root = tempDirs('tools')
const guard = require('../electron/lib/guard.cjs')
const production = require('../src/production.ts')
const typing = require('../src/typing.ts')
const { isPrompt, pathsIn, promptFolder, remotePathsIn, titleFolder } = require('../src/filelinks.ts')
const remoteFiles = require('../electron/lib/remote-files.cjs')
const runbook = require('../src/runbook.ts')
const recording = require('../src/recording.ts')
const { score } = require('../src/actions.ts')
const ports = require('../electron/lib/ports.cjs')
const editors = require('../electron/lib/editors.cjs')
const cast = require('../electron/lib/cast.cjs')
const { RunbookStore } = require('../electron/features/runbooks.cjs')
const { Recordings } = require('../electron/features/recordings.cjs')
const { Recorder } = require('../electron/host/recorder.cjs')
const files = require('../electron/features/files.cjs')

test('the guard asks about destructive commands, however they are wrapped', () => {
  for (const c of ['rm -r build', 'sudo rm x', 'sudo -u www rm x', 'cd /srv && rm x', 'ls | xargs -n 1 rm', 'find . -name "*.log" -delete', 'bash -c "rm x"', 'ssh db "systemctl stop app"', 'ssh db systemctl stop app',
    'echo $(rm x)', 'timeout 5 rm x', 'FOO=1 rm x', '/bin/rm x', 'docker compose down', 'docker rm api', 'kubectl -n shop delete pod x', 'terraform apply', 'git push --force', 'git reset --hard', 'systemctl restart nginx',
    'psql -c "DROP TABLE users"', 'delete from users where id = 1;', 'UPDATE users SET admin = true;', 'apt-get remove nginx', 'dd if=a of=/dev/sda', 'mkfs.ext4 /dev/sda1', 'reboot']) assert.ok(guard.destructive(c), c)
  for (const c of ['ls -la', 'cat rm.txt', 'echo removed', 'git push', 'git status', 'docker ps', 'kubectl get pods', 'systemctl status nginx', 'grep -r delete .', 'update users set a = 1 where id = 2', 'dd if=x of=/dev/null', 'kill -l', 'tail -f /var/log/rm.log', '', 'helm list', 'crontab -l']) assert.equal(guard.destructive(c), null, c)
})

test('the guard reads a command after a prompt it does not know', () => {
  assert.deepEqual(guard.check(['deploy@prod:~/app$ rm -r old']), { command: 'rm -r old', reason: 'Deletes files' })
  assert.equal(guard.check(['[root@db ~]# reboot']).command, 'reboot')
  assert.equal(guard.check(['shop=# drop table orders;']).reason, 'Drops something from the database')
  assert.equal(guard.check(['deploy@prod:~/app$ ls']), null)
  assert.equal(guard.check('rm x'), null)
})

test('an ssh command says where it goes, and marked hosts match by name or pattern', () => {
  const to = production.sshDestination
  assert.equal(to('ssh deploy@web1'), 'deploy@web1')
  assert.equal(to('ssh -p 2222 -i ~/.ssh/key web1 uptime'), 'web1')
  assert.equal(to('ssh -p2222 -A web1'), 'web1')
  assert.equal(to('/usr/bin/ssh -- web1'), 'web1')
  assert.equal(to('git push'), null)
  assert.equal(to('ssh-add key'), null)
  assert.equal(to(null), null)
  const on = production.isMarked
  assert.ok(on('deploy@Web1.example.com', ['*.example.com']))
  assert.ok(on('ssh://deploy@web1:22', ['web1']))
  assert.ok(!on('web10', ['web1']))
  assert.ok(!on('webXexample', ['web.example']))
  assert.ok(!on('web1', ['', ' ']))
  assert.ok(!on(null, ['*']))
})

test('the terminal\'s own answers are not typing', () => {
  for (const r of ['\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[12;40R', '\x1b[0n', '\x1b[I', '\x1b[O', '\x1b[<0;10;5M', '\x1b]11;rgb:1111/2222/3333\x1b\\', '\x1b[4;600;800t', '\x1b[?2004;1$y']) assert.ok(typing.isReply(r), JSON.stringify(r))
  for (const k of ['a', '\r', '\x1b[A', '\x1bOA', '\x1b[1;5C', '\x03', '\x1b[200~ls\x1b[201~', '\x1b[3~', '\x1b', 'ls -la']) assert.ok(!typing.isReply(k), JSON.stringify(k))
  assert.equal(typing.pastedText('\x1b[200~ls\rpwd\x1b[201~'), 'ls\rpwd')
  assert.equal(typing.pastedText('ls'), null)
  let line = ''
  for (const k of ['rm x', '\x7f', '\x1b[D', 'y']) line = typing.typedSoFar(line, k)
  assert.equal(line, 'rm y')
  assert.equal(typing.typedSoFar('rm old', '\x17'), 'rm ')
  assert.equal(typing.typedSoFar('rm old', '\x15'), '')
})

test('file names in output, with the line and column tools print', () => {
  const one = (text) => { const [f] = pathsIn(text); return f && [f.path, f.line, f.column, text.slice(f.start, f.end)] }
  assert.deepEqual(one('src/app.ts:12:5 - error TS2322: no'), ['src/app.ts', 12, 5, 'src/app.ts:12:5'])
  assert.deepEqual(one('src/app.ts(12,5): error TS1005'), ['src/app.ts', 12, 5, 'src/app.ts(12,5)'])
  assert.deepEqual(one('    at run (/home/me/a.js:3:9)'), ['/home/me/a.js', 3, 9, '/home/me/a.js:3:9'])
  assert.deepEqual(one('  File "app/main.py", line 12, in <module>'), ['app/main.py', 12, null, 'app/main.py'])
  assert.deepEqual(one('main.go:7: undefined: x'), ['main.go', 7, null, 'main.go:7'])
  assert.deepEqual(one('Makefile:3: *** missing separator.'), ['Makefile', 3, null, 'Makefile:3'])
  assert.deepEqual(one('grep.c:10:some text:20'), ['grep.c', 10, null, 'grep.c:10'])
  assert.deepEqual(one('+++ b/src/app.ts'), ['src/app.ts', null, null, 'src/app.ts'])
  assert.deepEqual(one('see ./README.md.'), ['./README.md', null, null, './README.md'])
  assert.equal(one('https://example.com/a.js:3'), undefined)
  assert.equal(one('nothing here to open'), undefined)
  assert.equal(one('-rw-r--r-- ...'), undefined)
})

test('only real files are found, from the folder the command ran in', async () => {
  const dir = path.join(root, 'work')
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'src', 'a b.ts'), '')
  assert.deepEqual(await files.find(dir, ['src/a b.ts', 'src', 'missing.ts', 4, 'x\0y']), [path.join(dir, 'src', 'a b.ts'), null, null, null, null])
})

test('names with spaces are found, in quotes or alone on a line', () => {
  const all = (text) => pathsIn(text).map((f) => [f.path, text.slice(f.start, f.end)])
  const names = all("'my photo.png'  plain.jpg  'other one.gif'").map(([p, shown]) => { assert.equal(p, shown); return p })
  for (const name of ['my photo.png', 'other one.gif', 'plain.jpg']) assert.ok(names.includes(name), name)
  assert.ok(all('"it\'s here.gif"').some(([p]) => p === "it's here.gif"))
  assert.ok(all('./Screenshot From 2027-01-02.png').some(([p]) => p === './Screenshot From 2027-01-02.png'))
  assert.ok(!all('this is a sentence').length)
  assert.deepEqual(pathsIn('  File "my app/main.py", line 12').map((f) => [f.path, f.line]), [['my app/main.py', 12]], 'found once, with its line')
})

test('only pictures are read for the window, and never a huge one', async () => {
  const at = (name) => path.join(root, name)
  fs.writeFileSync(at('a b.PNG'), 'x')
  fs.writeFileSync(at('notes.txt'), 'private')
  fs.closeSync(fs.openSync(at('big.jpg'), 'w'))
  fs.truncateSync(at('big.jpg'), 65 * 1024 * 1024)
  const got = await files.picture(at('a b.PNG'))
  assert.deepEqual([got.type, [...got.bytes]], ['image/png', [120]])
  await assert.rejects(files.picture(at('notes.txt')), /cannot show/)
  await assert.rejects(files.picture('a b.PNG'), /cannot show/)
  await assert.rejects(files.picture(at('gone.png')), /not there any more/)
  await assert.rejects(files.picture(at('big.jpg')), /larger than 64 MB/)
})

test('the folder on another machine comes from its prompt or title', () => {
  for (const [line, folder] of [
    ['ada@web1:~$ ls', '~'], ['ada@web1:~/my app$ ls -1', '~/my app'], ['root@web1:/var/www# ', '/var/www'], ['(venv) ada@web1:/srv$', '/srv'],
    ['[ada@web1 ~]$ ls', '~'], ['[ada@web1 app]$ ls', null], ['ada@laptop:~/x$ ssh web1', null], ['total 12', undefined], ['mail ada@web1: hello', undefined],
  ]) assert.equal(promptFolder(line), folder, line)
  assert.equal(titleFolder('ada@web1: ~/app'), '~/app')
  assert.equal(titleFolder('vim notes.txt'), null)
})

test('only a bare prompt on a named machine counts as one', () => {
  for (const line of ['ada@web1:~$ ', '[ada@web1 ~]$', 'root@web1:/var/www#', '(venv) ada@web1:~/app$ ', 'ada@web1 ~/app>', 'ada@web1:~%']) assert.ok(isPrompt(line), line)
  for (const line of ["ada@web1's password: ", "Enter passphrase for key '/home/ada/.ssh/id':", 'ada@web1:~$ ls', '$', '', 'ada@web1 password>', ':', 'Password for ada@web1:', 'mysql>', '-- INSERT --']) assert.ok(!isPrompt(line), line)
})

test('names in an SSH terminal: only what looks like a file, longer names first', () => {
  const names = (text, folder = '~') => remotePathsIn(text, folder).map((f) => f.names)
  assert.deepEqual(names("'my photo.png' a.jpg"), [[`'my photo.png' a.jpg`, 'a.jpg'], ['my photo.png', 'photo.png']])
  assert.deepEqual(names("'foo.js is broken'"), [['foo.js']])
  assert.deepEqual(names('my photo.png'), [['my photo.png', 'photo.png']])
  assert.deepEqual(names('took 1.5 s, v10.0.3, ada@web1:~/app done.'), [])
  assert.deepEqual(names('a.jpg /srv/b.jpg ~/c.jpg', null), [['/srv/b.jpg'], ['~/c.jpg']], 'a relative name needs a folder')
  assert.deepEqual(remotePathsIn('src/app.ts:12:5', '/srv').map((f) => [f.names, f.line, f.column]), [[['src/app.ts'], 12, 5]])
})

test('a second connection uses the options of the first, without its forwards and commands', () => {
  const parse = (line) => remoteFiles.parseSsh(line.split(' '))
  assert.deepEqual(parse('/usr/bin/ssh -v -i key -p2222 -tt -L 80:x:80 -o User=ada -o RemoteCommand=top -4J jump web1 top -x'),
    { options: ['-i', 'key', '-p', '2222', '-o', 'User=ada', '-4', '-J', 'jump'], destination: 'web1' })
  assert.deepEqual(parse('ssh -p 22 -- web1'), { options: ['-p', '22'], destination: 'web1' })
  for (const line of ['ssh -W web1:22 jump', 'bash', 'ssh', 'sshd web1', 'ssh -p']) assert.equal(parse(line), null, line)
})

test('a file is read over ssh whatever its name holds', { skip: process.platform === 'win32' }, async () => {
  const home = path.join(root, 'there')
  const odd = `it's $(touch hacked) "x" \`touch hacked\`.png`
  fs.mkdirSync(path.join(home, 'a b'), { recursive: true })
  fs.writeFileSync(path.join(home, 'a b', odd), Buffer.from([0, 255, 10, 13]))
  fs.writeFileSync(path.join(home, '-n.png'), 'dash')
  fs.closeSync(fs.openSync(path.join(home, 'big.png'), 'w'))
  fs.truncateSync(path.join(home, 'big.png'), 65 * 1024 * 1024)
  fs.writeFileSync(path.join(home, 'shut.png'), 'x', { mode: 0 })
  const fake = path.join(root, 'fake-ssh')
  fs.writeFileSync(fake, `#!/bin/sh
case "$*" in
  *refused*) echo 'ssh: connect to host refused port 22: Connection refused' >&2; exit 255;;
  *locked*) echo 'ada@locked: Permission denied (publickey).' >&2; exit 255;;
  *windows*) echo "'sh' is not recognized"; exit 1;;
  *silent*) exec sleep 5;;
esac
echo 'Welcome!'; HOME='${home}' exec sh
`, { mode: 0o755 })
  const read = (names, folder = '~', destination = 'web1') => remoteFiles.read({ options: [], destination }, { names, folder }, { command: fake, quiet: 1500 })
  const got = await read(['nothing.png', odd], '~/a b')
  assert.deepEqual([got.name, [...got.bytes]], [odd, [0, 255, 10, 13]])
  assert.ok(!fs.existsSync(path.join(home, 'a b', 'hacked')) && !fs.existsSync(path.join(home, 'hacked')) && !fs.existsSync('hacked'), 'nothing in a name runs')
  assert.equal(Buffer.from((await read(['-n.png'])).bytes).toString(), 'dash')
  assert.equal((await read([path.join(home, '-n.png')], null)).bytes.length, 4)
  await assert.rejects(read(['x.png'], null), /which folder/)
  await assert.rejects(read(['x.png\ntouch hacked'], '~'), /which folder/)
  await assert.rejects(read(['a b']), /No file with that name/)
  await assert.rejects(read(['-n.png'], '/gone'), /No file with that name/)
  await assert.rejects(read(['big.png']), /larger than 64 MB/)
  if (process.getuid() !== 0) await assert.rejects(read(['shut.png']), /permission/)
  await assert.rejects(read(['-n.png'], '~', 'refused'), /Could not connect to refused: .*Connection refused/)
  await assert.rejects(read(['-n.png'], '~', 'locked'), /without a password/)
  await assert.rejects(read(['-n.png'], '~', 'windows'), /Unix shell/)
  await assert.rejects(read(['-n.png'], '~', 'silent'), /stopped answering/)
})

test('each editor gets the line its own way', () => {
  const bin = path.join(root, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  const put = (name) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n', { mode: 0o755 })
  const env = { PATH: bin, EDITOR: 'nvim -p' }
  const at = { path: '/w/a.ts', line: 3, column: 7 }
  assert.equal(editors.command('auto', at, { env, platform: 'linux' }), null)
  put('nvim')
  assert.deepEqual(editors.command('auto', at, { env, platform: 'linux' }), { file: path.join(bin, 'nvim'), args: ['+3', '/w/a.ts'], terminal: true, name: 'nvim' })
  put('code')
  put('zed')
  put('idea')
  assert.deepEqual(editors.command('auto', at, { env, platform: 'linux' }).args, ['--goto', '/w/a.ts:3:7'])
  assert.deepEqual(editors.command('zed', at, { env, platform: 'linux' }).args, ['/w/a.ts:3:7'])
  assert.deepEqual(editors.command('idea', { path: '/w/a.ts', line: 3 }, { env, platform: 'linux' }).args, ['--line', '3', '/w/a.ts'])
  assert.deepEqual(editors.command('code', { path: '/w/a.ts', line: 'x; rm' }, { env, platform: 'linux' }).args, ['--goto', '/w/a.ts'])
  assert.equal(editors.command('terminal', at, { env, platform: 'linux' }).terminal, true)
  assert.equal(editors.command('subl', at, { env, platform: 'linux' }), null)
})

test('listening sockets are read from each system\'s own table', () => {
  const table = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 111 1 0 100 0 0 10 0
   1: 0100007F:1F91 0100007F:D2F0 01 00000000:00000000 00:00000000 00000000  1000        0 222 1 0 100 0 0 10 0
   2: 00000000000000000000000000000000:0BB8 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 333 1 0 100 0 0 10 0`
  assert.deepEqual([...ports.parseProcNet(table)], [['111', { address: '127.0.0.1', port: 8080 }], ['333', { address: '::', port: 3000 }]])
  assert.deepEqual(ports.parseLsof('p42\nf3\nn*:3000\nf4\nn[::1]:3001\np43\nf1\nn127.0.0.1:5432\n'), [{ pid: 42, address: '0.0.0.0', port: 3000 }, { pid: 42, address: '::1', port: 3001 }, { pid: 43, address: '127.0.0.1', port: 5432 }])
  assert.deepEqual(ports.parseWindows('{"LocalAddress":"::","LocalPort":80,"OwningProcess":4}'), [{ pid: 4, address: '::', port: 80 }])
  assert.deepEqual(ports.parseWindows('oops'), [])
})

test('a port is shown once, for the terminal whose program listens', { skip: process.platform === 'win32' ? 'posix shell' : false }, async () => {
  const script = `const s=require('net').createServer().listen(0,()=>console.log(s.address().port))`
  const shell = spawn('/bin/sh', ['-c', `"${process.execPath}" -e "${script}"; true`], { stdio: ['ignore', 'pipe', 'inherit'], detached: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  const other = net.createServer().listen(0) // this test's own socket is under no terminal
  try {
    const port = Number(String((await once(shell.stdout, 'data'))[0]).trim())
    const list = await ports.listPorts([{ id: 's1', pid: shell.pid }])
    assert.equal(list.length, 1)
    assert.equal(list[0].port, port)
    assert.equal(list[0].sessionId, 's1')
    assert.notEqual(list[0].pid, shell.pid)
  } finally {
    other.close()
    process.kill(-shell.pid)
  }
})

test('blanks in a runbook leave the shell\'s own braces alone', () => {
  const steps = ['git tag v{version}', "awk '{print}' f", 'echo ${HOME} {a,b} \\{no}', 'push "{version}" {remote}', "sh -c 'x {inner}' {last}"]
  assert.deepEqual(runbook.blanksIn(steps), ['version', 'remote', 'last'])
  assert.equal(runbook.fill(steps[0], { version: '1.2' }), 'git tag v1.2')
  assert.equal(runbook.fill(steps[1], { print: 'x' }), steps[1])
  assert.equal(runbook.fill(steps[2], { HOME: 'x', no: 'x' }), steps[2])
  assert.equal(runbook.fill('echo {a}', { a: '$& {b}', b: 'x' }), 'echo $& {b}')
  assert.equal(runbook.fill('echo {a}', {}), 'echo {a}')
  assert.deepEqual(runbook.stepsFrom('# release\n\n git pull \ndocker run \\\n  -it x\nls\n'), ['git pull', 'docker run \\\n  -it x', 'ls'])
})

test('runbooks are kept, refuse secrets, and the newest change wins', () => {
  const store = new RunbookStore(fs.mkdtempSync(path.join(root, 'books-')))
  const a = store.save({ name: ' Release ', steps: ['npm test', ' ', 'git push\x1b'] })
  assert.deepEqual([a.name, a.steps], ['Release', ['npm test', 'git push']])
  assert.throws(() => store.save({ name: 'release', steps: ['ls'] }), /Another runbook/)
  assert.throws(() => store.save({ name: 'x', steps: ['ls', 'export API_TOKEN=abc123'] }), /Step 2 holds a password/)
  store.save({ name: 'with a blank', steps: ['export API_TOKEN={token}', 'login --password {password}'] })
  assert.throws(() => store.save({ name: '', steps: ['ls'] }), /name/)
  assert.throws(() => store.save({ name: 'x', steps: [] }), /at least one/)
  assert.equal(store.save({ id: a.id, name: 'Release 2', steps: ['ls'] }).id, a.id)
  assert.equal(store.applyRemote({ id: a.id, name: 'Old', steps: ['x'], updatedAt: 1 }), false)
  assert.equal(store.applyRemote({ id: a.id, name: 'New', steps: ['x'], updatedAt: Date.now() + 1000 }), true)
  assert.deepEqual(store.list().map((r) => r.name), ['New', 'with a blank'])
  assert.equal(store.applyRemote({ id: a.id, deleted: true, updatedAt: Date.now() + 2000 }), true)
  assert.equal(store.list().length, 1)
  assert.equal(store.applyRemote({ id: 'z' }), false)
})

test('a recording holds output, sizes and commands, never a private terminal', async () => {
  const session = Object.assign(new EventEmitter(), { name: 'api', cols: 80, rows: 24, current: null, privateSession: false, snapshot: () => 'old\x1b]133;A\x07$ ' })
  const stops = []
  const dir = path.join(root, 'recs')
  fs.mkdirSync(dir, { recursive: true })
  const rec = new Recorder(session, { dir, onStop: (why) => stops.push(why) })
  session.emit('command-start', { command: 'deploy --token abc123def456' })
  session.emit('data', 'done\r\n')
  session.emit('resize', 100, 30)
  session.emit('command', { exitCode: 2 })
  rec.stop()
  session.emit('data', 'after')
  rec.stop()
  assert.deepEqual(stops, ['person'])
  const list = new Recordings(dir)
  const [info] = await list.list()
  assert.equal(info.title, 'api')
  assert.equal(info.commands, 1)
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, `${info.id}.cast`)).mode & 0o777, 0o600)
  const { events } = await list.read(info.id)
  assert.deepEqual(events.map((e) => e.slice(1)), [['o', '\x1b]133;A\x07$ '], ['m', 'deploy --token ••••'], ['o', 'done\r\n'], ['r', '100x30'], ['x', '2']])
  await assert.rejects(list.read('../../etc/passwd'), /No such recording/)
  await list.delete(info.id)
  assert.deepEqual(await list.list(), [])
  assert.throws(() => new Recorder({ privateSession: true }, { dir }), /never recorded/)
})

test('an exported recording hides secrets typed letter by letter and printed later', () => {
  const secret = 'hunter2-Zx9'
  const o = (t, d) => [t, 'o', d]
  const typed = [...`export API_TOKEN=${secret}`].map((c, i) => o(i / 10, i === 20 ? `\x1b[32m${c}\x1b[0m` : c))
  const source = {
    header: { version: 2, width: 80, height: 24, timestamp: 1, title: 'secret plans', env: { X: '1' } },
    events: [...typed, o(3, `\x1b]633;E;export API_TOKEN=${secret}\x07\x1b]0;${secret}\x07\r\n`), [3, 'm', `echo ${secret}`], o(4, `value: ${secret.slice(0, 5)}`), o(4.1, `${secret.slice(5)}\r\n`), o(5, 'tests pass quickly, quickly\r\n'), [5, 'x', '0']],
  }
  const { cast: copy, found } = cast.masked(source)
  const text = copy.events.filter((e) => e[1] === 'o').map((e) => e[2]).join('')
  assert.ok(found >= 1)
  const visible = cast.serialize(copy)
  for (let i = 0; i + 4 <= secret.length; i++) assert.ok(!text.replace(/\x1b\[\d*m/g, '').includes(secret.slice(i, i + 4)), `part of the secret is left: ${secret.slice(i, i + 4)}`) // eslint-disable-line no-control-regex -- colours
  assert.ok(!visible.includes(secret) && !visible.includes('secret plans'))
  assert.match(text, /export API_TOKEN=/)
  assert.match(text, /value: \*{11}/)
  assert.match(text, /quickly\r\n$/)
  assert.ok(copy.events.every((e) => 'orm'.includes(e[1])))
  assert.deepEqual(cast.parse(visible).events, copy.events)
  assert.throws(() => cast.parse('not a recording'), /cannot be read/)
})

test('a long wait is shortened, and a command is found by its moment', () => {
  const line = recording.timeline({ header: { width: 80, height: 24 }, events: [[0, 'o', '$ '], [1, 'm', 'make'], [1, 'o', 'x'], [3601, 'x', '1'], [3602, 'm', 'ls']] })
  assert.deepEqual(line.times, [0, 1, 1, 3, 4])
  assert.deepEqual(line.commands, [{ index: 1, at: 1, label: 'make', exitCode: 1 }, { index: 4, at: 4, label: 'ls', exitCode: null }])
  assert.equal(recording.indexAt(line.times, 1), 3)
  assert.equal(recording.indexAt(line.times, 0.5), 1)
  assert.equal(recording.clock(65), '1:05')
})

test('the palette ranks the start of a name above the middle', () => {
  assert.ok(score('split', 'Split right') > score('split', 'Do not split'))
  assert.ok(score('com', 'Go to the next command') > score('omm', 'Go to the next command'))
  assert.equal(score('xyz', 'Split right'), 0)
  assert.ok(score('down split', 'Split down') > 0)
})

test('old output cut inside an image starts after it', () => {
  const { afterCutSequence } = require('../electron/host/session.cjs')
  assert.equal(afterCutSequence('QUJD==\x07$ ls'), '$ ls')
  assert.equal(afterCutSequence('#0~~\x1b\\$ ls'), '$ ls')
  assert.equal(afterCutSequence('plain text\x07 more'), 'plain text\x07 more')
  assert.equal(afterCutSequence('a \x1b]0;t\x07b'), 'a \x1b]0;t\x07b')
})
