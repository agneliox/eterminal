// Makes the names of real files in a terminal open with Ctrl+click (RFC 0003): pictures in the window, the rest in the
// person's editor.
import type { ILink, ILinkProvider, Terminal } from '@xterm/xterm'
import { isPicture, pathsIn, promptFolder, remotePathsIn } from './filelinks'

export type FileTarget = { path: string; line: number | null; column: number | null; remote?: { host: string; names: string[]; folder: string | null } }

type Options = {
  enabled: () => boolean
  host: () => string | null // where an SSH terminal is connected
  hostFolder: (line: number) => { at: string | null; now: string | null } // the folder there: of the line's command, and the last one reported
  folder: (line: number) => string | null
  find: (cwd: string | null, names: string[]) => Promise<(string | null)[]>
  open: (target: FileTarget) => void
  hint: (text: string) => void
  mac: boolean
}

const PROMPT_LINES = 5000 // how far above a line its prompt is looked for

export function fileLinks(term: Terminal, { enabled, host, hostFolder, folder, find, open, hint, mac }: Options): ILinkProvider {
  return {
    provideLinks(row, callback) {
      const there = host()
      if (!there && !enabled()) return callback(undefined)
      const buffer = term.buffer.active
      let first = row - 1
      while (first > 0 && buffer.getLine(first)?.isWrapped) first -= 1
      // the whole line, wrapped parts included, with the cell each letter is in
      let text = ''
      const cells: { x: number; y: number }[] = []
      for (let y = first; y < first + 50; y++) {
        const line = buffer.getLine(y)
        if (!line || (y > first && !line.isWrapped)) break
        for (let x = 0; x < line.length; x++) {
          const cell = line.getCell(x)
          if (!cell || cell.getWidth() === 0) continue
          const chars = cell.getChars() || ' '
          for (let i = 0; i < chars.length; i++) cells.push({ x: x + 1, y: y + 1 })
          text += chars
        }
      }
      const onRow = (f: { start: number; end: number }) => cells[f.start].y <= row && cells[f.end - 1].y >= row
      const key = mac ? 'Cmd' : 'Ctrl'
      if (there) {
        let shown: string | null | undefined
        for (let y = first; shown === undefined && y >= 0 && y > first - PROMPT_LINES; y--) {
          const line = buffer.getLine(y)
          if (line && !line.isWrapped) shown = promptFolder(line.translateToString(true))
        }
        const known = hostFolder(first)
        const cwd = known.at ?? shown ?? known.now
        const full = (path: string) => (cwd && !/^(\/|~\/)/.test(path) ? `${cwd.replace(/\/$/, '')}/${path.replace(/^\.\//, '')}` : path)
        return callback(remotePathsIn(text, cwd).filter(onRow).map((f) => ({
          range: { start: cells[f.start], end: cells[f.end - 1] },
          text: f.path,
          activate: (event) => { if (mac ? event.metaKey : event.ctrlKey) open({ path: f.path, line: f.line, column: f.column, remote: { host: there, names: f.names, folder: cwd } }) },
          hover: () => hint(`${key}+click ${isPicture(f.path) && f.line === null ? 'shows' : 'opens a copy of'} ${full(f.path)} from ${there}`),
          leave: () => hint(''),
        })))
      }
      const found = pathsIn(text).filter(onRow)
      if (!found.length) return callback(undefined)
      find(folder(first), found.map((f) => f.path)).then((files) => {
        const real = found.map((f, i) => ({ ...f, file: files[i] })).filter((f) => f.file)
        const links = real.flatMap((f): ILink[] => {
          const path = f.file as string
          // part of a longer name that is a file too
          if (real.some((o) => o.start <= f.start && o.end >= f.end && o.end - o.start > f.end - f.start)) return []
          const where = f.line ? `${path}, line ${f.line}` : path
          return [{
            range: { start: cells[f.start], end: cells[f.end - 1] },
            text: text.slice(f.start, f.end),
            activate: (event) => { if (mac ? event.metaKey : event.ctrlKey) open({ path, line: f.line, column: f.column }) },
            hover: () => hint(`${key}+click ${isPicture(path) ? 'shows' : 'opens'} ${where}`),
            leave: () => hint(''),
          }]
        })
        callback(links.length ? links : undefined)
      }, () => callback(undefined))
    },
  }
}
