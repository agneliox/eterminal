// The command names that make `eloterm` run the command line instead of the window (RFC 0013). Kept apart so the
// window can check them without loading the command line.
const COMMANDS = ['share', 'attach', 'ls', 'new', 'login', 'logout', 'devices', 'approve', 'deny', 'revoke', 'pair', 'status', 'host', 'browse', 'help']

// Switches that are answered by the command line on their own (`eloterm --version`, `eloterm --help`).
const SWITCHES = ['--version', '--help', '-h']

// Whether these arguments (after the program's own name) are for the command line rather than the window.
function isCommandLine(args) {
  if (args.some((a) => SWITCHES.includes(a))) return true
  return COMMANDS.includes(args.find((a) => !a.startsWith('-')))
}

module.exports = { COMMANDS, isCommandLine }
