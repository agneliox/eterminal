// Runbooks (RFC 0014): named lists of commands, kept in the data folder and synced like saved workspaces (RFC 0009).
// Secrets are never kept in one: a step that holds a secret is refused, and a blank takes its place.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const paths = require('../lib/paths.cjs')
const { hasSecrets } = require('../lib/secrets.cjs')

const MAX = 200
const MAX_STEPS = 100
const MAX_STEP = 8000
const DAY = 24 * 60 * 60 * 1000

function cleanSteps(steps) {
  if (!Array.isArray(steps)) return []
  // a control character other than a line break would be read by the shell as a key press
  // eslint-disable-next-line no-control-regex -- removes them
  return steps.filter((s) => typeof s === 'string').map((s) => s.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ').trim().slice(0, MAX_STEP)).filter(Boolean).slice(0, MAX_STEPS)
}

// {password} in place of a secret is not a secret
const withoutBlanks = (step) => step.replace(/\{[A-Za-z][A-Za-z0-9_-]*\}/g, '')

class RunbookStore {
  constructor(dataDir = paths.ensure(paths.dataDir()), onChange = () => {}) {
    this.file = path.join(dataDir, 'runbooks.json')
    this.onChange = onChange
  }

  all() {
    try {
      const list = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }

  list() {
    return this.all().filter((r) => !r.deleted).sort((a, b) => a.name.localeCompare(b.name))
  }

  write(list) {
    const temporary = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(temporary, JSON.stringify(list), { mode: 0o600 })
    fs.renameSync(temporary, this.file)
    this.onChange()
  }

  save({ id, name, steps } = {}) {
    const clean = String(name || '').trim().slice(0, 80)
    if (!clean) throw new Error('Give the runbook a name.')
    const list = cleanSteps(steps)
    if (!list.length) throw new Error('Add at least one command.')
    const secret = list.findIndex((s) => hasSecrets(withoutBlanks(s)))
    if (secret !== -1) throw new Error(`Step ${secret + 1} holds a password or a key, which a runbook never keeps. Put a blank such as {token} in its place; you fill it in at each run.`)
    const all = this.all()
    if (all.some((r) => !r.deleted && r.id !== id && r.name.toLowerCase() === clean.toLowerCase())) throw new Error('Another runbook has that name.')
    if (!id && this.list().length >= MAX) throw new Error(`Eloterm keeps at most ${MAX} runbooks. Delete one first.`)
    const known = all.find((r) => r.id === id && !r.deleted)
    const entry = { id: known?.id ?? crypto.randomUUID(), name: clean, steps: list, updatedAt: Date.now() }
    this.write([entry, ...all.filter((r) => r.id !== entry.id)])
    return entry
  }

  delete(id) {
    const list = this.all()
    if (!list.some((r) => r.id === id && !r.deleted)) return false
    this.write(list.map((r) => (r.id === id ? { id, deleted: true, updatedAt: Date.now() } : r)))
    return true
  }

  // Newer wins, deletions included (RFC 0009).
  applyRemote(entry) {
    if (!entry || typeof entry.id !== 'string' || !Number.isFinite(entry.updatedAt)) return false
    const list = this.all()
    const local = list.find((r) => r.id === entry.id)
    if (local && (local.updatedAt || 0) >= entry.updatedAt) return false
    const incoming = entry.deleted
      ? { id: entry.id, deleted: true, updatedAt: entry.updatedAt }
      : { id: entry.id, name: String(entry.name || 'Runbook').slice(0, 80), steps: cleanSteps(entry.steps), updatedAt: entry.updatedAt }
    this.write([incoming, ...list.filter((r) => r.id !== entry.id)])
    return true
  }

  changedSince(time) {
    return this.all().filter((r) => (r.updatedAt || 0) > time)
  }
}

function register({ ipcMain, send, host, features }) {
  const store = new RunbookStore(undefined, () => send('runbooks:changed', store.list()))
  features.runbooks = store
  ipcMain.handle('runbooks:list', () => store.list())
  ipcMain.handle('runbooks:save', (_event, runbook) => store.save(runbook))
  ipcMain.handle('runbooks:delete', (_event, id) => store.delete(String(id)))
  // One step, typed and run in the person's own terminal; the window goes on only after exit code 0.
  ipcMain.handle('runbooks:run-step', async (_event, sessionId, command) => {
    const [step] = cleanSteps([command])
    if (!step) throw new Error('This step is empty.')
    const entry = await host.request({ t: 'run', id: String(sessionId), command: step, timeoutMs: DAY, remote: true })
    return { exitCode: entry.exitCode, durationMs: entry.durationMs }
  })
}

module.exports = { register, RunbookStore }
