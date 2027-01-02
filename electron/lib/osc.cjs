// Reads shell-integration marks out of terminal output (RFC 0006). The output itself is passed on
// unchanged; this only scans it. Marks used:
//   OSC 133;A  prompt starts         OSC 133;B  prompt ends, typing starts
//   OSC 133;C  command output starts OSC 133;D;<exit code>  command finished
//   OSC 633;E;<command line>  the command as typed (escaped)      OSC 633;U  command not recorded
//   OSC 7;file://<host><path>  current folder
//   OSC 633;J;<name>;<b, z or f>  the shell of an SSH terminal is ready for the script (remote-shell.cjs)
// Marks from such a shell end in `;eloterm=<name>`, the name made for that connection.
const MAX_PENDING = 64 * 1024

function unescapeValue(value) {
  return value.replace(/\\x([0-9a-fA-F]{2})|\\\\/g, (match, hex) => (hex ? String.fromCharCode(parseInt(hex, 16)) : '\\'))
}

function parseBody(body) {
  const named = /^(133|633);.*;eloterm=([0-9a-f]{32})$/s.exec(body)
  const event = parseMark(named ? body.slice(0, -41) : body)
  return event && named ? { ...event, shell: named[2] } : event
}

function parseMark(body) {
  const semi = body.indexOf(';')
  const code = semi === -1 ? body : body.slice(0, semi)
  const rest = semi === -1 ? '' : body.slice(semi + 1)
  if (code === '133') {
    const [kind, ...params] = rest.split(';')
    if (kind === 'A') return { type: 'prompt-start' }
    if (kind === 'B') return { type: 'prompt-end' }
    if (kind === 'C') return { type: 'output-start' }
    if (kind === 'D') {
      const exit = params[0] === undefined || params[0] === '' ? null : Number(params[0])
      return { type: 'command-end', exitCode: Number.isFinite(exit) ? exit : null }
    }
    return null
  }
  if (code === '633') {
    if (rest.startsWith('E;')) return { type: 'command-line', command: unescapeValue(rest.slice(2)) }
    const join = /^J;([0-9a-f]{32});([bzf]?)$/.exec(rest)
    if (join) return { type: 'join', name: join[1], kind: join[2] }
    if (rest === 'U') return { type: 'command-unrecorded' }
    return null
  }
  if (code === '7') {
    try {
      const url = new URL(rest)
      if (url.protocol !== 'file:') return null
      return { type: 'cwd', host: url.hostname, cwd: decodeURIComponent(url.pathname) }
    } catch {
      return null
    }
  }
  return null
}

class OscScanner {
  constructor() {
    this.pending = ''
  }

  // Returns the marks found in this chunk, in order. Handles marks split across chunks.
  push(chunk) {
    const text = this.pending + chunk
    this.pending = ''
    const events = []
    let index = 0
    while (index < text.length) {
      const start = text.indexOf('\x1b]', index)
      if (start === -1) {
        if (text.endsWith('\x1b')) this.pending = '\x1b'
        break
      }
      const bel = text.indexOf('\x07', start + 2)
      const st = text.indexOf('\x1b\\', start + 2)
      let end = -1
      let termLength = 0
      if (bel !== -1 && (st === -1 || bel < st)) {
        end = bel
        termLength = 1
      } else if (st !== -1) {
        end = st
        termLength = 2
      }
      if (end === -1) {
        const partial = text.slice(start)
        if (partial.length <= MAX_PENDING) this.pending = partial
        break
      }
      const event = parseBody(text.slice(start + 2, end))
      if (event) events.push(event)
      index = end + termLength
    }
    return events
  }
}

// Removes escape sequences so captured output is plain text (for AI and failed-command tails).
function stripAnsi(text) {
  /* eslint-disable no-control-regex -- escape sequences are what this removes */
  return text
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
    .replace(/\x1bP[^\x1b]*\x1b\\/g, '') // images and other device strings
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '')
    .replace(/\x1b[()*+][0-9A-Za-z]/g, '') // character set selection, e.g. ESC ( B from Fish
    .replace(/\x1b[=>78]/g, '') // keypad modes, save and restore cursor
    .replace(/\r\n/g, '\n')
    .replace(/[^\n\r\t\x20-\x7e\u00a0-\uffff]/g, '')
  /* eslint-enable no-control-regex */
}

module.exports = { OscScanner, stripAnsi, unescapeValue }
