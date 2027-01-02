// The commands in a terminal and the output of each (RFC 0006), from the shell's own marks: jumping between them, copying
// the output of one, and folding a long one down to its first lines.
//
// xterm.js cannot hide lines, so folding takes them out of its buffer and keeps them here. That uses parts of xterm.js
// that are not public (`internals`); if a later version changes them, folding says it cannot and the rest still works.
import type { IDisposable, IMarker, Terminal } from '@xterm/xterm'

const KEEP = 3 // lines still shown of a folded output
const LONG = 30 // what "Fold Long Output" counts as long

export type Block = {
  start: IMarker // the command's line, or its last one; the output begins below
  end: IMarker | null // where the output stopped; null while the command runs
  endColumn: number // above 0 when the output did not end with a new line
  cwd: string | null
  remote: boolean // it ran on the machine an ssh is connected to
}

type BufferLine = object
type Internals = {
  lines: { length: number; maxLength: number; get: (i: number) => BufferLine | undefined; splice: (start: number, remove: number, ...items: BufferLine[]) => void; push: (line: BufferLine) => void; pop: () => BufferLine | undefined; trimStart: (n: number) => void }
  ybase: number
  ydisp: number
  y: number // the cursor's line on the screen
  getNullCell: () => object
  getBlankLine: (attr: object) => BufferLine
}
type Fold = { block: Block; marker: IMarker; lines: BufferLine[]; added: number; decoration?: IDisposable } // added: blank lines below

export class CommandBlocks {
  private list: Block[] = []
  private folds: Fold[] = []
  private at: Block | null = null // where jumping stands
  private highlight: IDisposable | undefined
  private term: Terminal
  private movesCursor: boolean

  // movesCursor: false where the system keeps its own picture of the screen (Windows), so the cursor must stay on its line
  constructor(term: Terminal, movesCursor = true) {
    this.term = term
    this.movesCursor = movesCursor
  }

  started(cwd: string | null, remote = false): Block {
    const block = { start: this.term.registerMarker(-1), end: null, endColumn: 0, cwd, remote }
    this.list = this.list.filter((b) => !b.start.isDisposed)
    this.list.push(block)
    return block
  }

  ended() {
    const block = this.list.at(-1)
    if (!block || block.end || block.start.isDisposed) return
    block.end = this.term.registerMarker(0)
    block.endColumn = this.term.buffer.active.cursorX
  }

  reset() {
    for (const f of this.folds) f.decoration?.dispose()
    this.list = []
    this.folds = []
    this.stay()
  }

  // typing ends a jump, so the next one starts again from the last command
  stay() {
    this.at = null
    this.highlight?.dispose()
    this.highlight = undefined
  }

  private live() {
    return this.list.filter((b) => !b.start.isDisposed && b.start.line >= 0)
  }

  // The folder a line of output was written in, for the file names in it.
  cwdAt(line: number, remote = false): string | null {
    const block = this.live().findLast((b) => b.start.line <= line)
    return block?.remote === remote ? block.cwd : null
  }

  jump(step: -1 | 1): boolean {
    if (this.term.buffer.active.type !== 'normal') return false
    const blocks = this.live()
    const now = this.at ? blocks.indexOf(this.at) : -1
    const index = now === -1 ? (step === -1 ? blocks.length - 1 : -1) : now + step
    const block = blocks[index]
    if (!block) {
      if (step === 1) { this.stay(); this.term.scrollToBottom() }
      return false
    }
    this.at = block
    this.term.scrollToLine(block.start.line)
    this.highlight?.dispose()
    const decoration = this.term.registerDecoration({ marker: block.start, width: this.term.cols })
    decoration?.onRender((element) => element.classList.add('command-current'))
    this.highlight = decoration
    return true
  }

  // the command jumped to, else the last one that finished
  current(): Block | null {
    return this.at?.end ? this.at : this.live().findLast((b) => b.end) ?? null
  }

  output(block: Block): string {
    const folded = this.foldOf(block)
    if (folded) this.unfold(folded)
    const buffer = this.term.buffer.normal
    const first = block.start.line + 1
    const last = block.end ? block.end.line + (block.endColumn > 0 ? 1 : 0) : buffer.length
    let text = ''
    for (let y = first; y < last; y++) {
      const line = buffer.getLine(y)
      if (!line) break
      const next = y + 1 < last ? buffer.getLine(y + 1) : undefined
      const end = block.endColumn > 0 && y === last - 1 ? block.endColumn : undefined
      text += line.translateToString(!next?.isWrapped, 0, end)
      if (next && !next.isWrapped) text += '\n'
    }
    if (folded) this.fold(block)
    return text.replace(/\s+$/, '')
  }

  // ---- folding ----
  private internals(): Internals | null {
    const buffer = (this.term as unknown as { _core?: { _bufferService?: { buffers?: { normal?: Internals } } } })._core?._bufferService?.buffers?.normal
    return buffer && typeof buffer.lines?.splice === 'function' && typeof buffer.lines.push === 'function' && typeof buffer.lines.pop === 'function' && typeof buffer.y === 'number' && typeof buffer.lines.trimStart === 'function' && typeof buffer.ybase === 'number' && typeof buffer.getBlankLine === 'function' && typeof buffer.getNullCell === 'function' ? buffer : null
  }

  private foldOf(block: Block) {
    return this.folds.find((f) => f.block === block && !f.marker.isDisposed)
  }

  private room(block: Block) {
    return block.end && !block.end.isDisposed && !block.start.isDisposed ? block.end.line - (block.start.line + 1 + KEEP) : 0
  }

  state(block: Block): 'folded' | 'foldable' | 'short' {
    if (this.foldOf(block)) return 'folded'
    const buffer = this.internals()
    const lines = this.room(block)
    if (!buffer || this.term.buffer.active.type !== 'normal' || lines < 2) return 'short'
    // with too little scrollback to take the lines from, the prompt moves up, which a running program would not expect
    const idle = Boolean(this.list.at(-1)?.end)
    return buffer.ybase >= lines - 1 || (this.movesCursor && idle) ? 'foldable' : 'short'
  }

  toggle(block: Block) {
    const folded = this.foldOf(block)
    if (folded) this.unfold(folded)
    else this.fold(block)
  }

  // Folds every long output, or shows them all again when any is folded. Returns what it did.
  toggleLong(): 'folded' | 'shown' | 'none' {
    const folded = this.folds.filter((f) => !f.marker.isDisposed)
    if (folded.length) {
      for (const f of folded) this.unfold(f)
      return 'shown'
    }
    const long = this.live().filter((b) => this.room(b) > LONG - KEEP && this.state(b) === 'foldable')
    for (const b of long) this.fold(b)
    return long.length ? 'folded' : 'none'
  }

  // Runs something that needs every line in its place (a new width, a search) and folds again after.
  withAllLines(run: () => void, { again = true } = {}) {
    const blocks = this.folds.filter((f) => !f.marker.isDisposed).map((f) => f.block)
    for (const block of blocks) { const f = this.foldOf(block); if (f) this.unfold(f) }
    run()
    if (again) for (const block of blocks) this.fold(block)
  }

  private fold(block: Block) {
    const buffer = this.internals()
    if (!buffer || this.state(block) !== 'foldable') return
    const first = block.start.line + 1 + KEEP
    const count = this.room(block)
    const lines: BufferLine[] = []
    for (let i = 0; i < count; i++) lines.push(buffer.lines.get(first + i) as BufferLine)
    buffer.lines.splice(first, count, buffer.getBlankLine(buffer.getNullCell()))
    const added = Math.max(0, count - 1 - buffer.ybase)
    buffer.ybase -= count - 1 - added
    buffer.y -= added
    for (let i = 0; i < added; i++) buffer.lines.push(buffer.getBlankLine(buffer.getNullCell()))
    if (buffer.ydisp > first) buffer.ydisp = Math.max(Math.min(first - KEEP, buffer.ybase), buffer.ydisp - (count - 1))
    buffer.ydisp = Math.min(buffer.ydisp, buffer.ybase)
    const active = this.term.buffer.active
    const marker = this.term.registerMarker(first - (active.baseY + active.cursorY))
    const fold: Fold = { block, marker, lines, added }
    const decoration = this.term.registerDecoration({ marker, width: this.term.cols, layer: 'top' })
    decoration?.onRender((element) => {
      if (element.firstChild) return
      const button = document.createElement('button')
      button.className = 'fold-line'
      button.textContent = `${count} more lines. Show them`
      button.addEventListener('mousedown', (e) => e.stopPropagation())
      button.addEventListener('click', () => { this.unfold(fold); this.term.focus() }) // the button goes, so its focus would be lost
      element.append(button)
    })
    fold.decoration = decoration
    this.folds.push(fold)
    this.redraw(buffer)
  }

  private unfold(fold: Fold) {
    this.folds = this.folds.filter((f) => f !== fold)
    const buffer = this.internals()
    const at = fold.marker.line
    fold.decoration?.dispose()
    if (!buffer || fold.marker.isDisposed) return
    // the blank lines folding added go again, as far as nothing was written there
    let spare = 0
    while (spare < fold.added && buffer.y + spare < this.term.rows - 1) {
      const line = this.term.buffer.normal.getLine(buffer.lines.length - 1 - spare)
      if (!line || line.translateToString(true)) break
      spare += 1
    }
    // a full scrollback loses its oldest lines to make room, as it does when new output arrives
    const over = Math.max(0, buffer.lines.length - 1 + fold.lines.length - buffer.lines.maxLength)
    const trim = Math.min(over, at)
    if (trim) {
      buffer.lines.trimStart(trim)
      buffer.ybase -= trim
      buffer.ydisp = Math.max(0, buffer.ydisp - trim)
    }
    const lines = fold.lines.slice(over - trim)
    buffer.lines.splice(at - trim, 1, ...lines)
    for (let i = 0; i < spare; i++) buffer.lines.pop()
    buffer.ybase += lines.length - 1 - spare
    buffer.y += spare
    fold.marker.dispose()
    this.redraw(buffer)
  }

  private redraw(buffer: Internals) {
    const core = (this.term as unknown as { _core: { _bufferService: { isUserScrolling: boolean }; _viewport?: { queueSync?: (y?: number) => void } } })._core
    core._bufferService.isUserScrolling = buffer.ydisp < buffer.ybase
    core._viewport?.queueSync?.(buffer.ydisp)
    this.term.refresh(0, this.term.rows - 1)
  }
}
