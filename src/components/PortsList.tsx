// The ports programs in the terminals listen on (RFC 0003): open one in a pane (RFC 0016) or the browser, go to its terminal, stop it.
import { useCallback, useEffect, useState } from 'react'
import { AppWindow, ExternalLink, Square } from 'lucide-react'
import { eloterm, errorText } from '../bus'
import type { Port } from '../types'

type Props = { nameOf: (sessionId: string) => string; onShow: (sessionId: string) => void; onOpen: (url: string) => void }

const ANYWHERE = new Set(['0.0.0.0', '::', '127.0.0.1', '::1'])
const urlOf = (p: Port) => `http://${ANYWHERE.has(p.address) ? 'localhost' : p.address.includes(':') ? `[${p.address}]` : p.address}:${p.port}`

export function PortsList({ nameOf, onShow, onOpen }: Props) {
  const [ports, setPorts] = useState<Port[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [stopping, setStopping] = useState<string | null>(null)

  const load = useCallback(() => eloterm()?.ports.list().then(setPorts, (e) => { setPorts((p) => p ?? []); setError(errorText(e)) }), [])
  useEffect(() => {
    void load()
    const timer = setInterval(load, 3000)
    return () => clearInterval(timer)
  }, [load])

  const stop = (p: Port) => {
    setError(null)
    setStopping(null)
    eloterm()?.ports.stop({ port: p.port, pid: p.pid, sessionId: p.sessionId }).then(() => setTimeout(load, 400)).catch((e) => setError(errorText(e)))
  }

  return (
    <div className="panel-section">
      <h3>Ports in all terminals</h3>
      {error && <p className="panel-error" role="alert">{error}</p>}
      {ports === null && <p className="panel-empty">Looking for open ports…</p>}
      {ports?.length === 0 && <p className="panel-empty">No program in your terminals is listening on a port.</p>}
      {ports?.map((p) => {
        const key = `${p.sessionId}:${p.port}`
        return (
          <div className="port-row" key={key} title={p.command}>
            <strong>{p.port}</strong>
            <span className="port-name">{p.name}</span>
            {stopping === key ? (
              <>
                <button className="text-button small danger" onClick={() => stop(p)}>Stop {p.name}</button>
                <button className="text-button small" autoFocus onClick={() => setStopping(null)}>Cancel</button>
              </>
            ) : (
              <>
                <button className="link-button port-tab" onClick={() => onShow(p.sessionId)} title="Go to this terminal">{nameOf(p.sessionId)}</button>
                <button className="pane-action" aria-label={`Open port ${p.port} in this pane`} title={`Open ${urlOf(p)} in this pane`} onClick={() => onOpen(urlOf(p))}><AppWindow size={13} /></button>
                <button className="pane-action" aria-label={`Open port ${p.port} in the browser`} title={`Open ${urlOf(p)} in your browser`} onClick={() => eloterm()?.app.openExternal(urlOf(p)).catch((e) => setError(errorText(e)))}><ExternalLink size={13} /></button>
                <button className="pane-action" aria-label={`Stop ${p.name} on port ${p.port}`} title="Stop this program" onClick={() => setStopping(key)}><Square size={12} /></button>
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}
