// The actions the command palette offers (RFC 0003): the same ids the menus and shortcuts send to the window.
export const ACTIONS: { id: string; label: string; keys?: string }[] = [
  { id: 'new-tab', label: 'New terminal', keys: 'Ctrl+Shift+T' },
  { id: 'new-private-tab', label: 'New private terminal', keys: 'Ctrl+Shift+P' },
  { id: 'browse', label: 'Open a web page in this pane', keys: 'Ctrl+Shift+L' },
  { id: 'page-labels', label: 'Label the links of the web page', keys: 'Ctrl+J' },
  { id: 'page-reader', label: 'Reader view of the web page', keys: 'F9' },
  { id: 'rename-tab', label: 'Rename terminal' },
  { id: 'close-tab', label: 'Close terminal', keys: 'Ctrl+Shift+W' },
  { id: 'split-right', label: 'Split right', keys: 'Ctrl+Shift+D' },
  { id: 'split-down', label: 'Split down', keys: 'Ctrl+Shift+E' },
  { id: 'move-to-new-tab', label: 'Move pane into a new tab' },
  { id: 'close-pane', label: 'Close pane' },
  { id: 'type-in-all', label: 'Type in all panes of this tab', keys: 'Ctrl+Shift+Y' },
  { id: 'find', label: 'Find in terminal', keys: 'Ctrl+Shift+F' },
  { id: 'previous-command', label: 'Go to the previous command', keys: 'Ctrl+Shift+Up' },
  { id: 'next-command', label: 'Go to the next command', keys: 'Ctrl+Shift+Down' },
  { id: 'copy-output', label: 'Copy the last output' },
  { id: 'fold-output', label: 'Fold or show long output' },
  { id: 'clear', label: 'Clear terminal' },
  { id: 'history', label: 'Search history', keys: 'Ctrl+R' },
  { id: 'runbooks', label: 'Runbooks' },
  { id: 'workspaces', label: 'Workspaces', keys: 'Ctrl+Shift+O' },
  { id: 'record', label: 'Start or stop recording this terminal' },
  { id: 'recordings', label: 'Recordings' },
  { id: 'mark-production', label: 'Mark or unmark this SSH host as production' },
  { id: 'integrate-host', label: 'Turn on shell integration on this SSH host' },
  { id: 'processes', label: 'Processes and ports' },
  { id: 'changes', label: 'Changes', keys: 'Ctrl+Shift+G' },
  { id: 'assistant', label: 'Assistant', keys: 'Ctrl+Shift+A' },
  { id: 'extensions', label: 'Extensions', keys: 'Ctrl+Shift+X' },
  { id: 'account', label: 'Account and sync' },
  { id: 'toggle-panel', label: 'Show or hide the side panel', keys: 'Ctrl+Shift+B' },
  { id: 'toggle-theme', label: 'Switch between dark and light' },
  { id: 'screensaver', label: 'Start the screensaver' },
  { id: 'settings', label: 'Settings', keys: 'Ctrl+,' },
  { id: 'check-updates', label: 'Check for updates' },
]

// How well a text answers what was typed: every word must be in it; the start of the text, then the start of a word,
// count more. 0 is no match.
export function score(query: string, text: string): number {
  const where = text.toLowerCase()
  let total = 1
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const at = where.indexOf(word)
    if (at === -1) return 0
    total += at === 0 ? 4 : /[\s/._:@-]/.test(where[at - 1]) || where.search(new RegExp(`[\\s/._:@-]${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)) !== -1 ? 2 : 1
  }
  return total
}
