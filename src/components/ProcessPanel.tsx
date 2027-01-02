// The process panel (RFC 0003): what runs in the focused session, its figures, and its recent commands.
import { useEffect, useState } from 'react'
import { Copy, Play } from 'lucide-react'
import { eloterm, copyText, formatBytes, formatDuration } from '../bus'
import { PortsList } from './PortsList'
import type { CommandEntry, SessionStats } from '../types'

type Props = {
  sessionId: string | null
  commands: CommandEntry[]
  onRun: (command: string) => void
  nameOf: (sessionId: string) => string // the tab a terminal is in
  onShow: (sessionId: string) => void
  onOpenPage: (url: string) => void
}

export function ProcessPanel({ sessionId, commands, onRun, nameOf, onShow, onOpenPage }: Props) {
  const [stats, setStats] = useState<SessionStats | null>(null)

  useEffect(() => {
    const bridge = eloterm()
    if (!bridge || !sessionId) return
    let alive = true
    const load = () => {
      bridge.host.request<SessionStats>({ t: 'stats', id: sessionId }).then((s) => {
        if (alive) setStats(s)
      }).catch(() => {
        if (alive) setStats(null)
      })
    }
    load()
    const timer = setInterval(load, 2000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [sessionId])

  const processes = stats?.processes ?? []
  const active = processes.filter((p) => p.state === 'running').length

  return (
    <aside className="side-panel" aria-label="Processes">
      <div className="panel-heading">
        <div>
          <span className="panel-kicker">Session</span>
          <h2>Processes</h2>
        </div>
        <span className="live-label">{processes.length} total · {active} active</span>
      </div>

      <div className="process-list">
        {processes.length === 0 && <p className="panel-empty">No session selected.</p>}
        {processes.map((p) => (
          <article className="process-row" key={p.pid} title={p.command}>
            <span className="process-name">
              <span className={`process-dot ${p.state === 'running' ? 'running' : 'idle'}`} />
              {p.name}
              {p.foreground && <span className="process-tag">foreground</span>}
            </span>
            <span className="process-meta">{p.cpu > 0 ? `${p.cpu}%` : p.state} · {formatBytes(p.memory)}</span>
          </article>
        ))}
      </div>

      <div className="session-stats">
        <div><span>CPU</span><strong>{stats ? `${stats.cpu}%` : '—'}</strong></div>
        <div><span>Memory</span><strong>{stats ? formatBytes(stats.memory) : '—'}</strong></div>
        <div><span>Up time</span><strong>{stats ? formatDuration(stats.uptimeMs) : '—'}</strong></div>
      </div>

      <PortsList nameOf={nameOf} onShow={onShow} onOpen={onOpenPage} />

      <div className="panel-section">
        <h3>Recent commands</h3>
        {commands.length === 0 && <p className="panel-empty">Commands run in this tab appear here.</p>}
        {commands.slice(0, 12).map((c) => (
          <div className="command-row" key={c.id}>
            <span className={`process-dot ${c.exitCode === 0 ? 'running' : 'failed'}`} />
            <code title={c.command ?? ''}>{c.command}</code>
            <span className="process-meta">{formatDuration(c.durationMs)}</span>
            <button className="pane-action" title="Copy" aria-label="Copy command" onClick={() => c.command && copyText(c.command)}><Copy size={13} /></button>
            <button className="pane-action" title="Put on the command line" aria-label="Put command on the line" onClick={() => c.command && onRun(c.command)}><Play size={13} /></button>
          </div>
        ))}
      </div>
    </aside>
  )
}
