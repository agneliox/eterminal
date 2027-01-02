// The terminal's tools in the real window (RFC 0003, RFC 0006, RFC 0014, RFC 0015): command palette, output actions, files
// opened from the output, typing in all panes, images, the production guard, ports, runbooks and recordings.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')
const { openWindow, sleep, skip } = require('./window.cjs')

// a 40 x 40 red square as a PNG
const chunk = (name, data) => {
  const body = Buffer.concat([Buffer.from(name), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(zlib.crc32(body), body.length + 4)
  return out
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.from([0, 0, 0, 40, 0, 0, 0, 40, 8, 2, 0, 0, 0])),
  chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: 40 }, () => Buffer.from([0, ...Array(40).fill([255, 0, 0]).flat()]))))),
  chunk('IEND', Buffer.alloc(0)),
])

// Each tool gets a window and folders of its own, so one that fails does not disturb the others; a few run at a time.
const tools = []
const tool = (name, body) => tools.push([name, body])

async function withWindow(name, body) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eloterm-tools-window-'))
  const bin = path.join(root, 'bin')
  fs.mkdirSync(bin)
  const script = (file, text) => fs.writeFileSync(path.join(bin, file), text, { mode: 0o755 })
  const opened = path.join(root, 'opened')
  script('code', `#!/bin/sh\nprintf '%s\\n' "$@" > '${opened}'\n`)
  // stands in for a connection to another machine: a plain shell that calls itself ssh
  // (bash's own -is reads to Eloterm as ssh's option -i with the key "s"). A connection for a file runs what it is sent.
  const there = path.join(root, 'there')
  fs.mkdirSync(path.join(there, 'app'), { recursive: true })
  script('ssh', `#!/bin/bash
export HOME='${there}'; cd
printf '%s\\n' "$*" >> '${root}/ssh-calls'
case "$*" in
  *BatchMode*locked*) echo 'deploy@locked: Permission denied (publickey,password).' >&2; exit 255;;
  *BatchMode*) echo 'Welcome to prod1'; exec sh;;
esac
export PS1='deploy@prod1:\\w\\$ '
exec -a ssh bash --noprofile --norc -is "$1"
`)
  const w = await openWindow(root, { settings: { theme: process.env.WINDOW_THEME || 'dark' }, env: { PATH: `${bin}:${process.env.PATH}` }, width: 1280, height: 800 })
  const { evaluate, waitFor, key, type, rows } = w
  const cmd = ['ctrl', 'shift']
  const gone = (selector) => waitFor(`!document.querySelector(${JSON.stringify(selector)})`, `${selector} gone`)
  const focused = () => waitFor(`Boolean(document.activeElement?.closest('.terminal-host, [role=dialog]'))`, 'the terminal or a dialog has the focus')
  const tools = {
    w, cmd, opened, gone, there,
    calls: () => fs.readFileSync(path.join(root, 'ssh-calls'), 'utf8').trim().split('\n'),
    clip: () => evaluate('window.eloterm.clipboard.readText()'),
    sessions: () => w.host({ t: 'list' }),
    notice: (text) => waitFor(`[...document.querySelectorAll('.banner')].some((b) => b.textContent.includes(${JSON.stringify(text)}))`, `the notice "${text}"`),
    shown: (text) => waitFor(`${rows}.includes(${JSON.stringify(text)})`, `"${text}" in the terminal`),
    palette: async (text, label) => {
      await key('k', cmd)
      await waitFor(`Boolean(document.activeElement?.closest('.palette'))`, 'the palette')
      await type(text)
      await waitFor(`document.querySelector('.palette [aria-selected="true"] .palette-label')?.textContent === ${JSON.stringify(label)}`, `"${label}" chosen`)
      await key('Enter')
      await gone('.palette')
      await focused()
    },
    focused,
  }
  try {
    fs.mkdirSync(path.join(w.home, 'src'))
    fs.writeFileSync(path.join(w.home, 'src', 'app.ts'), 'one\ntwo\n')
    await body(tools)
    assert.deepEqual(w.errors, [], 'no errors in the page')
  } catch (error) {
    await w.shot('failed').catch(() => {})
    throw error
  } finally {
    await w.close()
    if (process.env.KEEP_SHOTS) console.log(`${root}  ${name}`)
    else fs.rmSync(root, { recursive: true, force: true })
  }
}

tool('output can be jumped to, copied and folded', async ({ w, cmd, clip, notice, shown, palette, focused }) => {
  const { evaluate, waitFor, click, key, rows, run, shot } = w
  await run('echo first-output')
  await shown('first-output')
  await waitFor(`document.querySelectorAll('.command-mark').length > 0`, 'its mark, before the next output scrolls it away')
  await run('seq 1 200')
  await waitFor(`document.querySelectorAll('.command-mark').length > 0 && /\\b200\\b/.test(${rows})`, 'the numbers')
  await sleep(300)
  await key('ArrowUp', cmd)
  await waitFor(`/seq 1 200/.test(${rows})`, 'the long command at the top')
  await waitFor(`Boolean(document.querySelector('.command-current'))`, 'the command is highlighted')
  await key('ArrowUp', cmd)
  await shown('echo first-output')
  await evaluate(`document.querySelector('.xterm-helper-textarea').focus()`)
  await palette('copy the last', 'Copy the last output')
  await notice('Output copied.')
  assert.equal(await clip(), 'first-output', 'the output of the command jumped to')
  await key('ArrowDown', cmd)
  await palette('copy the last', 'Copy the last output')
  await waitFor(`window.eloterm.clipboard.readText().then((x) => x.startsWith('1\\n2'))`, 'the long output copied')
  const numbers = Array.from({ length: 200 }, (_, i) => i + 1).join('\n')
  assert.equal(await clip(), numbers)

  await palette('fold', 'Fold or show long output')
  const fold = `document.querySelector('.fold-line')`
  await waitFor(`${fold}?.textContent === '197 more lines. Show them'`, 'the folded line')
  await waitFor(`/seq 1 200/.test(${rows}) && /\\n3\\n/.test(${rows}) && !/\\n(4|150|200)\\n/.test(${rows}) && /[$#] *\\n?/.test(${rows})`, 'only the first lines are left')
  await shot('folded')
  await run('echo after-fold')
  await shown('after-fold')
  // a new width wraps everything again, folds included
  await key('b', cmd)
  await sleep(500)
  await waitFor(`Boolean(${fold})`, 'still folded at the new width')
  await key('b', cmd)
  await sleep(500)
  await click(fold, 'the folded line')
  await waitFor(`!${fold}`, 'unfolded')
  await focused()
  await key('ArrowUp', cmd)
  await key('ArrowUp', cmd)
  await palette('copy the last', 'Copy the last output')
  await waitFor(`window.eloterm.clipboard.readText().then((x) => x === ${JSON.stringify(numbers)})`, 'every line came back in order')
})

tool('the palette finds tabs, actions and past commands', async ({ w, cmd, shown, gone }) => {
  const { evaluate, waitFor, type, key, rows, run, shot } = w
  await run('echo first-output')
  await shown('first-output')
  await evaluate(`document.querySelector('.xterm-helper-textarea').focus()`)
  await key('k', cmd)
  await waitFor(`Boolean(document.querySelector('.palette-item'))`, 'the palette')
  await shot('palette')
  await type('first-out')
  await waitFor(`[...document.querySelectorAll('.palette-group')].some((g) => g.textContent === 'Past commands')`, 'past commands')
  await key('Enter')
  await gone('.palette')
  await waitFor(`/[$#] echo first-output\\s*$/.test(${rows}.trimEnd())`, 'the command on the line, not run')
  await key('c', ['ctrl'])
  await key('k', cmd)
  await type('zzzz')
  await waitFor(`document.querySelector('.palette .panel-empty')?.textContent.includes('zzzz')`, 'an empty answer')
  await key('Escape')
  await gone('.palette')
})

tool('Ctrl+click opens a file at its line', async ({ w, opened, shown }) => {
  const { evaluate, waitFor, run } = w
  await run('clear; echo "src/app.ts:2:1 error"; echo "src/none.ts:2 error"')
  await shown('none.ts:2')
  await sleep(400)
  const at = await evaluate(`(() => { const row = [...document.querySelectorAll('.pane.focused .xterm-rows > div')].find((r) => r.textContent.startsWith('src/app.ts:2:1')); const r = row.getBoundingClientRect(); return { x: r.left + 30, y: r.top + r.height / 2 } })()`)
  const mouse = (kind, modifiers) => w.send('Input.dispatchMouseEvent', { type: kind, ...at, modifiers, button: kind === 'mouseMoved' ? 'none' : 'left', clickCount: kind === 'mouseMoved' ? 0 : 1 })
  await mouse('mouseMoved', 0)
  await waitFor(`document.querySelector('.pane.focused .terminal-host').title.includes('src/app.ts, line 2')`, 'the hint')
  for (const mods of [0, 2]) {
    await mouse('mousePressed', mods)
    await mouse('mouseReleased', mods)
    await sleep(300)
    if (!mods) assert.ok(!fs.existsSync(opened), 'a plain click opens nothing')
  }
  for (let i = 0; i < 30 && !fs.existsSync(opened); i++) await sleep(100)
  assert.equal(fs.readFileSync(opened, 'utf8'), `--goto\n${path.join(w.home, 'src', 'app.ts')}:2:1\n`)
})

tool('Ctrl+click shows a picture in the window', async ({ w, opened, shown, gone, focused }) => {
  const { evaluate, waitFor, click, button, key, run, shot, size } = w
  fs.writeFileSync(path.join(w.home, 'my red photo.png'), png)
  fs.writeFileSync(path.join(w.home, 'broken.png'), 'not a picture')
  fs.writeFileSync(path.join(w.home, 'wide.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="1500"><rect width="3000" height="1500" fill="teal"/><script>parent.hacked = true</script></svg>')
  await run('clear; ls -1')
  await shown('wide.svg')
  const open = async (name) => {
    const find = `[...document.querySelectorAll('.pane.focused .xterm-rows > div')].find((r) => r.textContent.trim().replaceAll("'", '') === ${JSON.stringify(name)})`
    const at = await waitFor(`(() => { const r = ${find}?.getBoundingClientRect(); return r && { x: r.left + 60, y: r.top + r.height / 2 } })()`, name)
    const mouse = (type, more = {}) => w.send('Input.dispatchMouseEvent', { type, ...at, modifiers: 2, button: 'none', ...more })
    await mouse('mouseMoved')
    await waitFor(`document.querySelector('.pane.focused .terminal-host').title.includes('click shows') && document.querySelector('.pane.focused .terminal-host').title.includes(${JSON.stringify(name)})`, 'the hint')
    await mouse('mousePressed', { button: 'left', clickCount: 1 })
    await mouse('mouseReleased', { button: 'left', clickCount: 1 })
  }
  const footer = `document.querySelector('.picture-footer')?.textContent ?? ''`
  await open('my red photo.png')
  await waitFor(`(${footer}).includes('40 × 40 · ${png.length} bytes')`, 'the picture and its size')
  await shot('picture')
  await key('Escape')
  await gone('.picture-dialog')
  await focused()
  await open('wide.svg')
  await waitFor(`(${footer}).includes('3000 × 1500')`, 'the wide one')
  const fits = `(() => { const d = document.querySelector('.picture-dialog').getBoundingClientRect(); const v = document.querySelector('.picture-view'); return d.left >= 0 && d.right <= innerWidth && d.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth && { scrolls: v.scrollWidth > v.clientWidth } })()`
  assert.deepEqual(await evaluate(fits), { scrolls: false }, 'made to fit')
  await shot('picture-wide')
  await click(button('Actual size'))
  assert.deepEqual(await evaluate(fits), { scrolls: true }, 'its real size scrolls inside the dialog')
  await click(button('Actual size'))
  await size(400)
  await sleep(200)
  assert.deepEqual(await evaluate(fits), { scrolls: false }, 'a narrow window')
  await shot('picture-narrow')
  await size(1280)
  assert.equal(await evaluate('window.hacked'), undefined)
  const stops = []
  for (let i = 0; i < 3; i++) {
    await key('Tab')
    stops.push(await evaluate('document.activeElement.ariaLabel || document.activeElement.textContent'))
  }
  assert.deepEqual(stops, ['Open in editor', 'Close', 'Actual size'], 'Tab stays in the dialog')
  await click(button('Open in editor'))
  await gone('.picture-dialog')
  for (let i = 0; i < 30 && !fs.existsSync(opened); i++) await sleep(100)
  assert.match(fs.readFileSync(opened, 'utf8'), /wide\.svg/)
  await open('broken.png')
  await waitFor(`document.querySelector('.picture-dialog [role=alert]')?.textContent.includes('could not be shown')`, 'a damaged file says so')
  await shot('picture-broken')
  await click(button('Close'))
  await gone('.picture-dialog')
})

tool('Ctrl+click in an SSH terminal fetches the file, and only then', async ({ w, opened, shown, gone, there, calls, notice, focused }) => {
  const { evaluate, waitFor, click, button, key, rows, run, shot, size } = w
  fs.writeFileSync(path.join(there, 'app', 'my photo.png'), png)
  fs.writeFileSync(path.join(there, 'app', 'main.py'), 'one\ntwo\n')
  await run('ssh deploy@prod1')
  await shown('deploy@prod1:~$')
  await run('cd app; clear')
  await waitFor(`${rows}.trim() === 'deploy@prod1:~/app$'`, 'the folder in the prompt')
  await run('ls -1; echo main.py:2 no.py')
  await shown('main.py:2 no.py')
  await sleep(300)
  const over = async (line, x = 60) => {
    const at = await waitFor(`(() => { const r = [...document.querySelectorAll('.pane.focused .xterm-rows > div')].find((r) => r.textContent.trim() === ${JSON.stringify(line)})?.getBoundingClientRect(); return r && { x: r.left + ${x}, y: r.top + r.height / 2 } })()`, line)
    const mouse = (type, more = {}) => w.send('Input.dispatchMouseEvent', { type, ...at, modifiers: 2, button: 'none', ...more })
    await mouse('mouseMoved')
    return async () => {
      await mouse('mousePressed', { button: 'left', clickCount: 1 })
      await mouse('mouseReleased', { button: 'left', clickCount: 1 })
    }
  }
  const hint = (text) => waitFor(`document.querySelector('.pane.focused .terminal-host').title === ${JSON.stringify(text)}`, text)
  let press = await over("'my photo.png'", 90)
  await hint('Ctrl+click shows ~/app/my photo.png from deploy@prod1')
  assert.equal(calls().length, 1, 'looking connects to nothing')
  await press()
  await waitFor(`document.querySelector('.picture-footer')?.textContent.includes('40 × 40 · ${png.length} bytes · from deploy@prod1')`, 'the picture')
  assert.equal(calls().length, 2)
  assert.match(calls()[1], /BatchMode=yes.* -i s -- deploy@prod1 sh$/)
  await shot('ssh-picture')
  await size(400)
  await sleep(200)
  assert.ok(await evaluate(`document.documentElement.scrollWidth <= innerWidth && document.querySelector('.picture-dialog').getBoundingClientRect().right <= innerWidth`))
  await shot('ssh-picture-narrow')
  await size(1280)
  await key('Escape')
  await gone('.picture-dialog')
  await focused()
  press = await over('main.py:2 no.py', 20)
  await hint('Ctrl+click opens a copy of ~/app/main.py from deploy@prod1')
  await press()
  await notice('Opened a read-only copy of main.py from deploy@prod1.')
  for (let i = 0; i < 30 && !fs.existsSync(opened); i++) await sleep(100)
  const file = /^(.*main\.py):2$/m.exec(fs.readFileSync(opened, 'utf8'))[1]
  assert.equal(fs.readFileSync(file, 'utf8'), 'one\ntwo\n')
  assert.equal(fs.statSync(file).mode & 0o777, 0o400)
  await shot('ssh-copy')
  press = await over('main.py:2 no.py', 105)
  await hint('Ctrl+click opens a copy of ~/app/no.py from deploy@prod1')
  await press()
  await notice('No file with that name was found on deploy@prod1.')
  await run('exit')
  await run('clear')
  await run('ssh deploy@locked')
  await shown('deploy@prod1:~$')
  await run('echo /etc/a.png')
  press = await over('/etc/a.png', 30)
  await hint('Ctrl+click shows /etc/a.png from deploy@locked')
  await press()
  await waitFor(`document.querySelector('.picture-dialog [role=alert]')?.textContent.includes('did not accept a second connection without a password')`, 'a password login says so')
  await shot('ssh-locked')
  await click(button('Close'))
  await gone('.picture-dialog')
})

tool('shell integration on an SSH host: asked once, then by itself', async ({ w, shown, gone, notice, palette, focused }) => {
  const { evaluate, waitFor, click, button, run, rows, shot, size } = w
  const banner = '[aria-label="Shell integration on this host"]'
  const marks = (kind) => `document.querySelectorAll('.pane.focused .command-mark.${kind}').length`
  await run('ssh deploy@prod1')
  await waitFor(`document.querySelector('${banner}')?.textContent.includes('deploy@prod1')`, 'the question')
  assert.ok(!(await evaluate(rows)).includes('633;J'), 'nothing typed before the answer')
  await shot('ssh-ask')
  await size(400)
  await sleep(200)
  assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'))
  await shot('ssh-ask-narrow')
  await size(1280)
  await sleep(200)
  await click(button('Turn on'))
  await notice('Shell integration is on for deploy@prod1.')
  await focused()
  await waitFor(`/^[^\\n]*ssh deploy@prod1 *\\ndeploy@prod1:~[$]$/.test(${rows}.trim())`, 'one prompt, and no trace of the line')
  await shot('ssh-joined')
  await run('cd app; seq 1 33')
  await waitFor(`${marks('ok')} === 1`, 'a mark for the command there')
  await palette('copy the last', 'Copy the last output')
  await waitFor(`window.eloterm.clipboard.readText().then((x) => x.startsWith('1\\n2') && x.endsWith('33'))`, 'its output copied')
  await palette('fold', 'Fold or show long output')
  await waitFor(`document.querySelector('.fold-line')?.textContent === '30 more lines. Show them'`, 'folded')
  await run('false')
  await waitFor(`${marks('failed')} === 1`, 'a failed mark')
  await shot('ssh-marks')
  await run('exit')
  await run('echo here')
  await shown('here')
  assert.equal(await evaluate(`window.eloterm.history.search({ text: 'seq' }).then((all) => all[0].host)`), 'deploy@prod1')
  await run('clear')
  await run('ssh deploy@prod1')
  await waitFor(`/app|deploy@prod1:~[$]/.test(${rows})`, 'connected again')
  await waitFor(`window.eloterm.host.request({ t: 'list' }).then((all) => all.some((s) => s.remoteShell === 'deploy@prod1'))`, 'on by itself')
  assert.equal(await evaluate(`Boolean(document.querySelector('${banner}'))`), false)
  await run('exit')
  await run('ssh deploy@other')
  await waitFor(`document.querySelector('${banner}')?.textContent.includes('deploy@other')`, 'another machine asks again')
  await click(button('Not now'))
  await gone(banner)
  await run('exit')
  await run('ssh deploy@other')
  await sleep(1500)
  assert.equal(await evaluate(`Boolean(document.querySelector('${banner}'))`), false, 'the answer is kept')
  await palette('shell integration', 'Turn on shell integration on this SSH host')
  await notice('Shell integration is on for deploy@other.')
  await palette('settings', 'Settings')
  await waitFor(`Boolean(document.querySelector('[aria-label="Ask again for deploy@other"]'))`, 'listed in Settings')
  await evaluate(`document.querySelector('[aria-label="Ask again for deploy@other"]').scrollIntoView({ block: 'center' })`)
  await shot('ssh-settings')
  await click(`document.querySelector('[aria-label="Ask again for deploy@other"]')`, 'Ask again')
  await gone('[aria-label="Ask again for deploy@other"]')
  await click(`document.querySelector('[aria-label="Turn off for deploy@prod1"]')`, 'Turn off')
  await waitFor(`Boolean(document.querySelector('[aria-label="Turn on for deploy@prod1"]'))`, 'off')
})

tool('an image is drawn in the terminal', async ({ w }) => {
  const { waitFor, run, shot } = w
  await run(`clear; printf '\\033]1337;File=inline=1;size=${png.length}:${png.toString('base64')}\\a\\n'`)
  await waitFor(`Boolean(document.querySelector('.pane.focused .xterm-image-layer'))`, 'the image layer')
  await waitFor(`(() => { const c = document.querySelector('.pane.focused .xterm-image-layer'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 3] > 200) return true; return false })()`, 'red pixels')
  await shot('image')
})

tool('typing in all panes reaches each shell', async ({ w, cmd, shown, gone, focused }) => {
  const { evaluate, waitFor, click, key, run, shot } = w
  await key('d', cmd)
  await waitFor(`document.querySelectorAll('.pane').length === 2 && [...document.querySelectorAll('.pane .xterm-rows')].every((r) => /[$#]/.test(r.innerText))`, 'two panes')
  await waitFor(`Boolean(document.activeElement?.closest('.pane.focused .terminal-host'))`, 'the new pane has the focus')
  await key('y', cmd)
  await waitFor(`document.querySelectorAll('.pane-note').length === 2`, 'both panes say so')
  await run('echo both-$((40+2))')
  await waitFor(`[...document.querySelectorAll('.pane .xterm-rows')].every((r) => r.innerText.includes('both-42'))`, 'both shells answered')
  await shot('typing-in-all')
  await click(`document.querySelector('.status-on')`, 'stop typing in all')
  await gone('.pane-note')
  await focused()
  await run('echo one-$((40+2))')
  await shown('one-42')
  assert.equal(await evaluate(`[...document.querySelectorAll('.pane .xterm-rows')].filter((r) => r.innerText.includes('one-42')).length`), 1)
  await run('exit')
  await waitFor(`document.querySelectorAll('.pane').length === 1`, 'one pane again')
})

tool('a production host asks before a destructive command', async ({ w, notice, gone, palette }) => {
  const { evaluate, waitFor, click, button, key, rows, run, shot } = w
  await evaluate(`document.querySelector('.xterm-helper-textarea').focus()`)
  const victim = path.join(w.home, 'keep.txt')
  fs.writeFileSync(victim, 'x')
  await run('ssh deploy@prod1')
  await waitFor(`${rows}.includes('deploy@prod1:~$')`, 'the other prompt')
  await palette('production', 'Mark or unmark this SSH host as production')
  await notice('prod1 is marked as production.')
  await waitFor(`document.querySelector('.pane.production .production-label')?.textContent === 'Production'`, 'the red frame')
  await run('echo harmless')
  await waitFor(`/\\nharmless/.test(${rows})`, 'a harmless command just runs')
  await run(`unlink ${victim}`)
  await waitFor(`document.querySelector('.guard-dialog')?.textContent.includes('deploy@prod1')`, 'the question')
  assert.match(await evaluate(`document.querySelector('.guard-dialog pre').textContent`), /^unlink /)
  await shot('guard')
  await key('Enter') // the focus is on Cancel
  await gone('.guard-dialog')
  await sleep(400)
  assert.ok(fs.existsSync(victim), 'nothing ran')
  await key('Enter') // the line is still there, so Enter asks again
  await click(button('Run it'))
  await gone('.guard-dialog')
  for (let i = 0; i < 30 && fs.existsSync(victim); i++) await sleep(100)
  assert.ok(!fs.existsSync(victim), 'ran after the yes')
  await run('exit')
  await gone('.pane.production')
  await evaluate(`window.eloterm.settings.update({ guard: { hosts: [] } })`)
})

tool('ports list the program, and stop it', async ({ w, shown }) => {
  const { evaluate, waitFor, click, rows, run, shot } = w
  await run(`clear; ELECTRON_RUN_AS_NODE=1 '${require('electron')}' -e "require('net').createServer().listen(0, '127.0.0.1', function () { console.log('port', this.address().port) })"`)
  await shown('port ')
  const port = /port (\d+)/.exec(await evaluate(rows))[1]
  await waitFor(`[...document.querySelectorAll('.port-row strong')].some((p) => p.textContent === '${port}')`, 'the port in the panel')
  await shot('ports')
  await click(`[...document.querySelectorAll('.port-row')].find((r) => r.textContent.includes('${port}')).querySelector('[aria-label^="Stop"]')`, 'stop')
  await click(`document.querySelector('.port-row .danger')`, 'stop, confirmed')
  await waitFor(`!document.querySelector('.port-row')`, 'the port gone')
})

tool('a runbook fills its blanks, stops at a failure and goes on', async ({ w, shown }) => {
  const { evaluate, waitFor, click, button, type, rows, shot } = w
  await click(button('Runbooks'))
  await click(button('New runbook'))
  await type('Release')
  await click(`document.querySelector('.runbook-form textarea')`)
  await type('echo step-{version}\ntest -f ready\necho finished-{version}')
  await waitFor(`document.querySelector('.runbook-form .setting-note').textContent === 'Asked at each run: version.'`, 'the blank is seen')
  await shot('runbook-edit')
  await click(button('Save runbook'))
  await click(button('Open Release'))
  await click(`document.querySelector('.runbook-form input')`)
  await type('1.4')
  await click(`document.querySelector('.runbook-form button[type=submit]')`, 'run')
  await waitFor(`/Step 2 failed with exit code 1/.test(document.querySelector('.runbook-run')?.textContent ?? '')`, 'the failure')
  await shown('step-1.4')
  await shot('runbook-failed')
  assert.ok(!(await evaluate(rows)).includes('finished-1.4'))
  fs.writeFileSync(path.join(w.home, 'ready'), '')
  await click(button('Try step 2 again'))
  await waitFor(`/Finished: 3 steps/.test(document.querySelector('.runbook-run')?.textContent ?? '')`, 'the end')
  await shown('finished-1.4')
  await click(button('Close', `document.querySelector('.runbook-run')`))
})

tool('a recording plays back by command', async ({ w, sessions, notice, shown, gone, palette }) => {
  const { evaluate, waitFor, click, button, key, run, shot } = w
  await evaluate(`document.querySelector('.xterm-helper-textarea').focus()`)
  const record = () => palette('recording this', 'Start or stop recording this terminal')
  await record()
  await waitFor(`Boolean(document.querySelector('.tab-recording'))`, 'the tab says it records')
  await run('clear; echo alpha-$((1+1))')
  await shown('alpha-2')
  await run('echo beta-$((1+1)); false')
  await shown('beta-2')
  assert.ok((await sessions())[0].recording)
  await sleep(300)
  await record()
  await notice('Recording saved.')
  await palette('recordings', 'Recordings')
  await shot('recordings')
  await click(button('Open', `document.querySelector('.recordings-dialog')`))
  const screen = `(document.querySelector('.player-screen .xterm-rows')?.innerText ?? '')`
  await waitFor(`document.querySelectorAll('.player-command').length === 2`, 'two commands')
  await click(`document.querySelectorAll('.player-command')[1]`, 'the second command')
  await waitFor(`${screen}.includes('alpha-2') && !${screen}.includes('beta-2')`, 'the screen just before it')
  await click(button('Play'))
  await waitFor(`${screen}.includes('beta-2')`, 'its output')
  await shot('player')
  await click(`document.querySelectorAll('.player-command')[0]`, 'back to the first')
  await waitFor(`!${screen}.includes('alpha-2') && !${screen}.includes('beta-2')`, 'the screen at the start')
  await key('Escape')
  await key('Escape')
  await gone('.recordings-dialog')
})

tool('nothing overflows, in either theme or a narrow window', async ({ w, cmd }) => {
  const { evaluate, key, shot } = w
  for (const theme of ['dark', 'light']) {
    await evaluate(`window.eloterm.settings.update({ theme: '${theme}' })`)
    await sleep(200)
    await shot(`runbooks-${theme}`)
  }
  await key('k', cmd)
  for (const width of [1280, 760, 400]) {
    await w.size(width)
    await sleep(200)
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".palette, .palette-item")].every((e) => e.scrollWidth <= e.clientWidth + 1)'), true, `${width} px`)
    await shot(`palette-${width}`)
  }
  await key('Escape')
  await w.size(1280)
})

test('the terminal tools, as a person uses them', { skip: skip || (process.platform !== 'linux' ? 'uses bash and /proc' : false), concurrency: 4, timeout: 110000 }, async (t) => {
  await Promise.all(tools.map(([name, body]) => t.test(name, () => withWindow(name, body))))
})
