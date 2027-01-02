// What a notice about a finished command says, on this computer (RFC 0003) and on the person's phone (RFC 0009).
const { maskSecrets } = require('./secrets.cjs')

const DEFAULT_SECONDS = 30
const COMMAND_LENGTH = 80

// A hand-edited settings file falls back to 30 seconds rather than announcing every command.
function noticeSeconds(settings) {
  const seconds = settings.notifications?.minSeconds
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_SECONDS
}

function duration(ms) {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return seconds % 60 ? `${minutes} min ${seconds % 60} s` : `${minutes} min`
  return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.floor(minutes / 60)} h`
}

// One line, masked before it is cut, so half a secret never escapes the filters (RFC 0010).
function shortText(value, length = COMMAND_LENGTH) {
  // eslint-disable-next-line no-control-regex
  const text = [...maskSecrets(String(value)).text.replace(/[\s\x00-\x1f\x7f]+/g, ' ').trim()]
  return text.length > length ? `${text.slice(0, length - 1).join('')}…` : text.join('')
}

// The notice for a finished command, or null when it should not have one: too quick, private, or the built-in agent's.
function commandNotice({ entry, session, seconds, machine }) {
  if (!session || session.private || session.agent || entry.durationMs < seconds * 1000) return null
  const failed = entry.exitCode !== null && entry.exitCode !== 0
  const outcome = failed ? 'Failed' : entry.exitCode === 0 ? 'Finished' : 'Ended'
  const time = duration(entry.durationMs)
  // The command goes in the title: some desktops read the body as markup, which would garble "a && b < c".
  return {
    title: entry.command ? `${outcome}: ${shortText(entry.command)}` : `A command ${outcome.toLowerCase()}`,
    body: `${failed ? `Exit code ${entry.exitCode} after ${time}` : `Took ${time}`} in ${entry.tabTitle}${entry.remote ?? machine ? ` on ${entry.remote ?? machine}` : ''}.`,
  }
}

module.exports = { commandNotice, noticeSeconds, shortText }
