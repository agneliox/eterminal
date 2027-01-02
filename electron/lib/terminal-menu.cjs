// The terminal's right-click menu (RFC 0003), as a menu template: the same commands people know from VS Code's terminal
// and other terminals, for the pane that was clicked. `run(action)` returns the click handler that sends the action to
// the window; `state.selection` says whether text is selected; `state.ai` whether an AI provider is chosen;
// `state.link` whether a link was clicked (RFC 0016).
function terminalMenuTemplate(run, { selection = false, ai = true, link = false } = {}) {
  return [
    ...(link ? [
      { label: 'Open Link in Eloterm', click: run('link-here') },
      { label: 'Open Link in Browser', click: run('link-browser') },
      { label: 'Copy Link', click: run('link-copy') },
      { type: 'separator' },
    ] : []),
    { label: 'Explain Selection', enabled: selection && ai, click: run('explain-selection') },
    { label: 'Ask the Assistant', click: run('assistant') },
    { type: 'separator' },
    { label: 'Copy', accelerator: 'Ctrl+Shift+C', enabled: selection, click: run('copy') },
    { label: 'Copy as HTML', enabled: selection, click: run('copy-html') },
    { label: 'Copy Last Output', click: run('copy-output') },
    { label: 'Paste', accelerator: 'Ctrl+Shift+V', click: run('paste') },
    { label: 'Select All', click: run('select-all') },
    { type: 'separator' },
    { label: 'Find…', accelerator: 'Ctrl+Shift+F', click: run('find') },
    { label: 'Search History…', click: run('history') },
    { label: 'Clear', click: run('clear') },
    { type: 'separator' },
    { label: 'Split Right', accelerator: 'Ctrl+Shift+D', click: run('split-right') },
    { label: 'Split Down', accelerator: 'Ctrl+Shift+E', click: run('split-down') },
    { label: 'Close Pane', click: run('close-pane') },
  ]
}

module.exports = { terminalMenuTemplate }
