// File names in terminal output (RFC 0003): finds what looks like a path, with the line and column compilers and tools
// print after it. Whether the file exists is asked afterwards, so only real files become links.
import { sshDestination } from './production.ts'

export type FoundPath = { path: string; line: number | null; column: number | null; start: number; end: number }

const MAX = 40

export function pathsIn(text: string): FoundPath[] {
  const found: FoundPath[] = []
  // Python: File "app/main.py", line 12
  for (const m of text.matchAll(/\bFile "([^"]+)", line (\d+)/g)) {
    const start = m.index + 6
    found.push({ path: m[1], line: Number(m[2]), column: null, start, end: start + m[1].length })
  }
  for (const m of text.matchAll(/(?:\(\d+,\d+\)|[^\s"'`<>|=[\]{},;])+/g)) {
    let word = m[0]
    let start = m.index
    if (word.includes('://') || found.some((f) => start < f.end && start + word.length > f.start)) continue
    while (word.startsWith('(')) { word = word.slice(1); start += 1 }
    // src/app.ts:12:5, src/app.ts(12,5)
    const at = /^(.*?[^:(])(?::(\d+)(?::(\d+))?(?:[:).!?].*)?|\((\d+)(?:[,:](\d+))?\).*)$/.exec(word)
    let path = at ? at[1] : word.replace(/[.,:;!?)]+$/, '')
    // a word alone is a path only with a slash, a dot or a line number
    if (!path || (!at && !/[./]/.test(path)) || /^[.\-/~]+$/.test(path) || path.startsWith('-')) continue
    if (path.length > 1024) continue
    const end = at ? start + at[1].length + (at[2] ? 1 + at[2].length + (at[3] ? 1 + at[3].length : 0) : word.indexOf(')', at[1].length) + 1 - at[1].length) : start + path.length
    // git writes a/src/app.ts and b/src/app.ts in its diffs
    const git = /^[ab]\//.test(path) && /^(diff --git |--- |\+\+\+ )/.test(text)
    if (git) { path = path.slice(2); start += 2 }
    found.push({ path, line: at ? Number(at[2] ?? at[4]) : null, column: at && (at[3] ?? at[5]) ? Number(at[3] ?? at[5]) : null, start, end })
    if (found.length >= MAX) break
  }
  // Names with spaces: ls puts them in quotes, and a list with one name per line has nothing else on the line. They come
  // last; where one is a real file, it wins over the words inside it.
  for (const m of [...text.matchAll(/'([^']+)'|"([^"]+)"/g)].slice(0, 9)) {
    const path = m[1] ?? m[2]
    if (/\s/.test(path) && /[./]/.test(path) && !found.some((f) => f.start === m.index + 1 && f.path === path)) found.push({ path, line: null, column: null, start: m.index + 1, end: m.index + 1 + path.length })
  }
  const whole = text.trim()
  if (/\s/.test(whole) && whole.length <= 1024 && /\.\w{1,8}$/.test(whole)) {
    const start = text.indexOf(whole)
    found.push({ path: whole, line: null, column: null, start, end: start + whole.length })
  }
  return found
}

// The pictures the window shows itself; electron/features/files.cjs has the same list.
export const isPicture = (path: string) => /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(path)

// In an SSH terminal nothing is asked of the other machine until the click, so a name must look like a file by itself: it
// has a folder or an ending. `names` are tried in order: a name with spaces first, then its last word.
export function remotePathsIn(text: string, folder: string | null): (FoundPath & { names: string[] })[] {
  const whole = text.trim()
  const found = pathsIn(text).filter((f) => /\/|\.[A-Za-z][\w-]{0,9}$/.test(f.path) && !f.path.endsWith('/') && !/^[\w.-]+@[\w.-]+:/.test(f.path))
  const quoted = found.filter((f) => /\s/.test(f.path) && f.path !== whole)
  return found.flatMap((f) => {
    if (f.path === whole && /\s/.test(whole)) return [] // maybe a sentence: only its last word is a link, and brings it along
    const last = (o: FoundPath) => o !== f && f.line === null && o.end === f.end && o.start < f.start
    if (quoted.some(last)) return []
    const names = quoted.includes(f) ? [f.path, ...found.filter((o) => o.end === f.end && o.start > f.start).map((o) => o.path)] : [...found.filter(last).map((o) => o.path), f.path]
    const known = names.filter((n) => folder !== null || /^(\/|~\/)/.test(n))
    return known.length ? [{ ...f, names: known }] : []
  })
}

// The folder a common prompt or window title shows: "ada@web1:~/app$ ls", "[ada@web1 ~]$", "ada@web1: /srv". Undefined
// when the text is not one, and null when it is but does not say the whole folder, or connects to another machine.
export function promptFolder(text: string): string | null | undefined {
  const m = /^(?:\([^)]*\) ?)*\[?[\w.-]+@[\w.-]+(?::| )\s?(.*?)\]?\s?[$#%](?:\s(.*))?$/.exec(text)
  if (!m || sshDestination(m[2])) return m ? null : undefined
  return /^(~$|~\/|\/)/.test(m[1]) ? m[1] : null
}
// Whether a line is a shell's prompt with nothing typed after it, on a machine named as user@host. Eloterm types into an
// SSH terminal by itself only then (RFC 0006), so a line it is not sure of, such as a password question, does not count.
export const isPrompt = (line: string) => /^(?:\([^)]*\) ?)*\[?[\w.-]+@[\w.-]+(?:[: ].*|\]?)[$#%>❯]$/.test(line.trimEnd()) && !/password|passphrase/i.test(line)

export function titleFolder(title: string): string | null {
  return /^[\w.-]+@[\w.-]+: ?(~$|~\/.*|\/.*)/.exec(title)?.[1] ?? null
}
