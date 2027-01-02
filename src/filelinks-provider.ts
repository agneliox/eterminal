// Makes the names of real files in a terminal open with Ctrl+click (RFC 0003): pictures in the window, the rest in the
// person's editor.
import type { ILink, ILinkProvider, Terminal } from '@xterm/xterm'
import { isPicture, pathsIn } from './filelinks'

type Options = {
  enabled: () => boolean
  folder: (line: number) => string | null
  find: (cwd: string | null, names: string[]) => Promise<(string | null)[]>
  open: (target: { path: string; line: number | null; column: number | null }) => void
  hint: (text: string) => void
  mac: boolean
}

export function fileLinks(term: Terminal, { enabled, folder, find, open, hint, mac }: Options): ILinkProvider {
  return {
    provideLinks(row, callback) {
      if (!enabled()) return callback(undefined)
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
      const found = pathsIn(text).filter((f) => cells[f.start].y <= row && cells[f.end - 1].y >= row)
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
            hover: () => hint(`${mac ? 'Cmd' : 'Ctrl'}+click ${isPicture(path) ? 'shows' : 'opens'} ${where}`),
            leave: () => hint(''),
          }]
        })
        callback(links.length ? links : undefined)
      }, () => callback(undefined))
    },
  }
}
