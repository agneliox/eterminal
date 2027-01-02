// Files named in terminal output (RFC 0003): says which of the names in a line are files, and opens one in the person's
// editor at its line. An editor that runs in a terminal is handed back to the window, which gives it a tab.
const fs = require('node:fs/promises')
const { rmSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const editors = require('../lib/editors.cjs')
const remoteFiles = require('../lib/remote-files.cjs')

async function find(cwd, names) {
  if (!Array.isArray(names)) return []
  const base = typeof cwd === 'string' && path.isAbsolute(cwd) ? cwd : os.homedir()
  return Promise.all(names.slice(0, 50).map(async (name) => {
    if (typeof name !== 'string' || !name || name.length > 1024 || name.includes('\0')) return null
    const file = path.resolve(base, name.startsWith('~/') ? path.join(os.homedir(), name.slice(2)) : name)
    try {
      return (await fs.stat(file)).isFile() ? file : null
    } catch {
      return null
    }
  }))
}

// what the window can draw; the page can read a file only when its name says it is one of these
const PICTURES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml' }
const PICTURE_LIMIT = 64 * 1024 * 1024

function pictureType(name) {
  const kind = path.extname(String(name)).slice(1).toLowerCase()
  return Object.hasOwn(PICTURES, kind) ? PICTURES[kind] : null
}

async function picture(name) {
  const type = pictureType(name)
  if (!type || !path.isAbsolute(String(name))) throw new Error('Eloterm cannot show this kind of file.')
  const [file] = await find(null, [name])
  if (!file) throw new Error('That file is not there any more.')
  if ((await fs.stat(file)).size > PICTURE_LIMIT) throw new Error('This picture is larger than 64 MB. Open it in another program.')
  try {
    return { bytes: new Uint8Array(await fs.readFile(file)), type }
  } catch {
    throw new Error('This picture could not be read. You may not have permission to open it.')
  }
}

function start(file, args) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    // Windows starts .cmd files only through its shell, which would read the file name as a command
    if (/\.cmd$/i.test(file) && args.some((a) => /["&|<>^%!]/.test(a))) return reject(new Error('That file name cannot be passed to the editor safely.'))
    const child = spawn(/\.cmd$/i.test(file) ? `"${file}"` : file, /\.cmd$/i.test(file) ? args.map((a) => `"${a}"`) : args, { detached: true, stdio: 'ignore', env, shell: /\.cmd$/i.test(file), windowsHide: true })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })
}

// Copies of files from other machines live in a folder only the person can read, until Eloterm quits. They are read-only,
// so an editor says that a change would not reach the other machine.
let copies = null
async function keepCopy({ name, bytes }) {
  if (!copies) {
    copies = await fs.mkdtemp(path.join(os.tmpdir(), 'eloterm-files-'))
    process.once('exit', () => { try { rmSync(copies, { recursive: true, force: true }) } catch { /* the system clears it */ } })
  }
  const folder = await fs.mkdtemp(path.join(copies, 'f-'))
  const file = path.join(folder, name.split('/').pop().replace(/[<>:"/\\|?*\p{Cc}]/gu, '_'))
  await fs.writeFile(file, bytes, { mode: 0o400 })
  return file
}

function register({ ipcMain, settings, host }) {
  const openFile = async (file, target) => {
    const choice = settings.get().editor
    const command = editors.command(choice, { path: file, line: target.line, column: target.column })
    if (!command) throw new Error(choice === 'auto' || choice === 'terminal' ? 'No editor was found on this computer.' : 'The editor chosen in Settings was not found. Choose another under Settings → General.')
    if (command.terminal) return { terminal: { title: path.basename(file), shell: command.file, args: command.args, cwd: path.dirname(file) } }
    await start(command.file, command.args)
    return { opened: command.name }
  }
  // the window names only the terminal; where it is connected comes from the ssh running there
  const fetchRemote = async (target) => {
    const ssh = remoteFiles.runningSsh((await host.request({ t: 'stats', id: String(target.sessionId) })).processes)
    if (!ssh) throw new Error('This terminal is not connected with ssh any more.')
    return remoteFiles.read(ssh, target)
  }
  ipcMain.handle('files:remote-picture', async (_event, target) => {
    const names = (Array.isArray(target?.names) ? target.names : []).filter(pictureType)
    if (!names.length) throw new Error('Eloterm cannot show this kind of file.')
    const { name, bytes } = await fetchRemote({ ...target, names })
    return { bytes, type: pictureType(name) }
  })
  ipcMain.handle('files:remote-open', async (_event, target) => openFile(await keepCopy(await fetchRemote(target)), target))
  ipcMain.handle('files:find', (_event, cwd, names) => find(cwd, names))
  ipcMain.handle('files:picture', (_event, file) => picture(file))
  ipcMain.handle('files:editors', () => editors.available().map(({ id, name }) => ({ id, name })))
  ipcMain.handle('files:open', async (_event, target) => {
    const [file] = await find(null, [target?.path])
    if (!file || !path.isAbsolute(String(target.path))) throw new Error('That file is not there any more.')
    return openFile(file, target)
  })
}

module.exports = { register, find, picture }
