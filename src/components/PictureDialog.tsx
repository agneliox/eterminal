// Shows a picture named in the terminal's output (RFC 0003). The bytes come from the main process, and an <img> never
// runs what is inside a file, scripts in an SVG included.
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { eloterm, errorText, formatBytes } from '../bus'
import type { FileTarget } from '../filelinks-provider'

type Props = { file: FileTarget & { sessionId: string }; onEditor: () => void; onClose: () => void }

export function PictureDialog({ file, onEditor, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [picture, setPicture] = useState<{ url: string; size: number } | null>(null)
  const [pixels, setPixels] = useState<{ width: number; height: number } | null>(null)
  const [actual, setActual] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { path, remote } = file
  const name = path.split(/[\\/]/).pop() ?? path

  useEffect(() => {
    box.current?.focus()
  }, [])
  useEffect(() => {
    let url: string | null = null
    let gone = false
    const { picture: local, remotePicture } = eloterm()!.files
    const reading = file.remote ? remotePicture({ sessionId: file.sessionId, names: file.remote.names, folder: file.remote.folder }) : local(file.path)
    reading.then(({ bytes, type }) => {
      if (gone) return
      url = URL.createObjectURL(new Blob([bytes], { type }))
      setPicture({ url, size: bytes.byteLength })
    }).catch((e: unknown) => { if (!gone) setError(errorText(e)) })
    return () => {
      gone = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [file])

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        ref={box}
        tabIndex={-1}
        className="dialog picture-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="picture-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          if (e.key === 'Tab') {
            e.preventDefault()
            const stops = [...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled), .picture-view[tabindex="0"]') ?? [])]
            const at = stops.indexOf(document.activeElement as HTMLElement)
            stops[at === -1 ? 0 : (at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length]?.focus()
          }
        }}
      >
        <div className="dialog-heading">
          <h2 id="picture-title" title={path}>{name}</h2>
          <button className="pane-action" aria-label="Close" title="Close" onClick={onClose}><X size={16} /></button>
        </div>
        {error && <p className="panel-error" role="alert">{error}</p>}
        {!error && !picture && <p className="panel-empty">{remote ? `Getting it from ${remote.host}…` : 'Loading…'}</p>}
        {!error && picture && (
          <div className={actual ? 'picture-view actual' : 'picture-view'} tabIndex={actual ? 0 : undefined}>
            <img
              src={picture.url}
              alt={name}
              onLoad={(e) => setPixels({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
              onError={() => setError('This file could not be shown as a picture. It may be damaged.')}
            />
          </div>
        )}
        <div className="picture-footer">
          <p className="dialog-hint">{!error && picture && pixels ? `${pixels.width} × ${pixels.height} · ${picture.size < 1024 ? `${picture.size} bytes` : formatBytes(picture.size)}${remote ? ` · from ${remote.host}` : ''}` : ''}</p>
          <button className="text-button" aria-pressed={actual} disabled={!pixels || Boolean(error)} onClick={() => setActual((a) => !a)}>Actual size</button>
          <button className="text-button" onClick={onEditor}>Open in editor</button>
        </div>
      </div>
    </div>
  )
}
