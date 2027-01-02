// Search history (RFC 0006): filter by text, folder, this tab or all, failed only and date; Enter puts the
// command on the line without running it.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Trash2, X } from 'lucide-react'
import { eloterm, formatDate, formatDuration, shortPath } from '../bus'
import type { CommandEntry } from '../types'

type Props = {
  sessionId: string | null
  cwd: string | null
  home: string
  onPick: (command: string) => void
  onClose: () => void
}

const RANGES: Record<string, number> = { any: 0, day: 86400000, week: 7 * 86400000, month: 30 * 86400000 }

export function HistorySearch({ sessionId, cwd, home, onPick, onClose }: Props) {
  const [text, setText] = useState('')
  const [scope, setScope] = useState<'all' | 'tab' | 'folder'>('all')
  const [failedOnly, setFailedOnly] = useState(false)
  const [range, setRange] = useState('any')
  const [results, setResults] = useState<CommandEntry[]>([])
  const [selected, setSelected] = useState(0)
  const [confirmClear, setConfirmClear] = useState(false)
  const [version, setVersion] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const filters = useMemo(() => ({
    text: text || undefined,
    sessionId: scope === 'tab' ? sessionId ?? undefined : undefined,
    cwd: scope === 'folder' ? cwd ?? undefined : undefined,
    failedOnly,
    limit: 300,
  }), [text, scope, sessionId, cwd, failedOnly])

  useEffect(() => {
    const bridge = eloterm()
    if (!bridge) return
    let alive = true
    const since = RANGES[range] ? Date.now() - RANGES[range] : undefined
    bridge.history.search({ ...filters, since }).then((rows) => {
      if (!alive) return
      // one row per command text, newest first
      const seen = new Set<string>()
      setResults(rows.filter((r) => r.command && !seen.has(r.command) && seen.add(r.command)))
      setSelected(0)
    })
    return () => {
      alive = false
    }
  }, [filters, range, version])

  useEffect(() => {
    listRef.current?.querySelector('.history-row.selected')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const pick = (entry: CommandEntry | undefined) => {
    if (entry?.command) onPick(entry.command)
  }

  return (
    <div className="overlay" role="dialog" aria-label="Search history" onMouseDown={onClose}>
      <div className="dialog history-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-heading">
          <h2>Search history</h2>
          <button className="pane-action" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <input
          className="text-input"
          autoFocus
          value={text}
          placeholder="Type to search commands"
          aria-label="Search commands"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((s) => Math.min(s + 1, results.length - 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((s) => Math.max(s - 1, 0)) }
            if (e.key === 'Enter') { e.preventDefault(); pick(results[selected]) }
            if (e.key === 'Escape') onClose()
          }}
        />
        <div className="filter-row">
          <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} aria-label="Where">
            <option value="all">All tabs</option>
            <option value="tab">This tab</option>
            <option value="folder">This folder</option>
          </select>
          <select value={range} onChange={(e) => setRange(e.target.value)} aria-label="When">
            <option value="any">Any time</option>
            <option value="day">Last 24 hours</option>
            <option value="week">Last 7 days</option>
            <option value="month">Last 30 days</option>
          </select>
          <label className="check"><input type="checkbox" checked={failedOnly} onChange={(e) => setFailedOnly(e.target.checked)} /> Failed only</label>
          <span className="filter-spacer" />
          {confirmClear ? (
            <>
              <span className="warning-text">Delete all history{''} on this device?</span>
              <button className="text-button danger" onClick={() => eloterm()?.history.clear().then(() => { setConfirmClear(false); setVersion((v) => v + 1) })}>Clear history</button>
              <button className="text-button" onClick={() => setConfirmClear(false)}>Cancel</button>
            </>
          ) : (
            <button className="text-button" onClick={() => setConfirmClear(true)}>Clear history…</button>
          )}
        </div>
        <div className="history-list" ref={listRef}>
          {results.length === 0 && <p className="panel-empty">No commands found.</p>}
          {results.map((entry, index) => (
            <div
              key={entry.id}
              className={index === selected ? 'history-row selected' : 'history-row'}
              onMouseEnter={() => setSelected(index)}
              onDoubleClick={() => pick(entry)}
            >
              <span className={`process-dot ${entry.exitCode === 0 ? 'running' : 'failed'}`} />
              <code>{entry.command}</code>
              <span className="history-meta">{entry.host?.includes('@') ? `${entry.host}:${entry.cwd ?? ''}` : shortPath(entry.cwd, home)}{entry.branch ? ` · ${entry.branch}` : ''} · {formatDate(entry.startedAt)} · {formatDuration(entry.durationMs)}</span>
              <button className="pane-action" aria-label="Delete entry" title="Delete" onClick={() => eloterm()?.history.delete(entry.id).then(() => setVersion((v) => v + 1))}><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
        <p className="dialog-hint">Enter puts the command on the line without running it · ↑ ↓ to choose · Esc to close</p>
      </div>
    </div>
  )
}
