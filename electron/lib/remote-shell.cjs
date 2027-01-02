// Shell integration for the shell of an SSH terminal (RFC 0006). One typed line makes that shell read a script with echo
// off and keep it in memory; no file is written on the other machine. The line answers first with the kind of shell, so
// nothing more is sent to a shell, or a program, that does not understand it.
const fs = require('node:fs')
const path = require('node:path')

const dir = require('./paths.cjs').unpacked(path.join(__dirname, '..', 'shell-integration'))
const START = '# ---- also sent to the shell of an SSH terminal'
const FILES = { b: 'eloterm.bash', z: path.join('zsh', '.zshrc'), f: 'eloterm.fish' }

// Typed at the prompt, after clearing what is on the line, which must never run with it. The leading space keeps it out of
// most shells' history. With the column the prompt ends at, a shell that takes it wipes it, so the prompt shows once.
function opening(name, { column = null, cols = 80 } = {}) {
  const known = Number.isInteger(column) && column >= 0 && column < cols
  const line = (up) => ` eval "$(sh -c 'k=\${1:+b}\${2:+z}\${3:+f}; exec </dev/tty; stty -echo; printf "\\033]633;J;${name};$k\\007" >/dev/tty; [ "$k" ] && ${known ? `printf "\\033[${up}A\\r\\033[J" >/dev/tty && ` : ''}while read -r l && [ "$l" != . ]; do echo "$l"; done | base64 -d; stty echo' eloterm "$BASH_VERSION" "$ZSH_VERSION" "$FISH_VERSION")"`
  const rows = Math.floor((column + line('00').length) / cols) + 1
  return `\x05\x15${line(String(rows).padStart(2, '0'))}\r`
}

function script(kind, name) {
  const text = fs.readFileSync(path.join(dir, FILES[kind]), 'utf8')
  const body = text.slice(text.indexOf(START)).split('\n').filter((l) => l.trim() && !/^\s*#/.test(l)).join('\n')
  if (kind === 'f') return `set -g __eloterm_mark ';eloterm=${name}'\nif not set -q __eloterm_loaded\nset -g __eloterm_loaded 1\n${body}\nend\n`
  // Bash without "ignorespace" kept the typed line: it is taken out before the script counts the history
  const forget = kind === 'b'
    ? `__eloterm_h=$(HISTTIMEFORMAT= builtin history 1)\ncase $__eloterm_h in *'633;J;${name}'*) __eloterm_h=\${__eloterm_h#"\${__eloterm_h%%[0-9]*}"}; builtin history -d "\${__eloterm_h%%[!0-9]*}" ;; esac\nunset __eloterm_h\n`
    : ''
  return `${forget}__eloterm_mark=';eloterm=${name}'\nif [ -z "\${__eloterm_loaded-}" ]; then\n__eloterm_loaded=1\n${body}\nfi\n`
}

// The script as the waiting line reads it: short lines, since a terminal passes on at most about 1000 characters at once.
function answer(kind, name) {
  return `${Buffer.from(script(kind, name)).toString('base64').match(/.{1,200}/g).join('\r')}\r.\r`
}

module.exports = { opening, script, answer }
