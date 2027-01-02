// Files named in terminal output (RFC 0003): says which of the names in a line are files, and opens one in the person's
// editor at its line. An editor that runs in a terminal is handed back to the window, which gives it a tab.
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const editors = require('../lib/editors.cjs')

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

async function picture(name) {
  const kind = path.extname(String(name)).slice(1).toLowerCase()
  const type = Object.hasOwn(PICTURES, kind) ? PICTURES[kind] : null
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

function register({ ipcMain, settings }) {
  ipcMain.handle('files:find', (_event, cwd, names) => find(cwd, names))
  ipcMain.handle('files:picture', (_event, file) => picture(file))
  ipcMain.handle('files:editors', () => editors.available().map(({ id, name }) => ({ id, name })))
  ipcMain.handle('files:open', async (_event, target) => {
    const [file] = await find(null, [target?.path])
    if (!file || !path.isAbsolute(String(target.path))) throw new Error('That file is not there any more.')
    const choice = settings.get().editor
    const command = editors.command(choice, { path: file, line: target.line, column: target.column })
    if (!command) throw new Error(choice === 'auto' || choice === 'terminal' ? 'No editor was found on this computer.' : 'The editor chosen in Settings was not found. Choose another under Settings → General.')
    if (command.terminal) return { terminal: { title: path.basename(file), shell: command.file, args: command.args, cwd: path.dirname(file) } }
    await start(command.file, command.args)
    return { opened: command.name }
  })
}

module.exports = { register, find, picture }
