// Terminal colours for both themes (RFC 0004). The interface colours are the CSS names in App.css;
// these are the matching xterm.js themes with the 16 terminal colours, and the colour schemes a person can choose
// instead. Every scheme has a dark and a light variant, so the theme still switches the interface and the terminal
// together.
import type { ITheme } from '@xterm/xterm'
import type { LookId, PageLook, TerminalAppearance } from './types'

export const darkTerminal: ITheme = {
  background: '#111516',
  foreground: '#e7ece9',
  cursor: '#55bda7',
  cursorAccent: '#111516',
  selectionBackground: '#2c5a50',
  overviewRulerBorder: '#111516',
  black: '#1d2224',
  red: '#e06c6c',
  green: '#55bda7',
  yellow: '#dfa061',
  blue: '#6ea8d8',
  magenta: '#c592d9',
  cyan: '#5fc4c9',
  white: '#cfd6d3',
  brightBlack: '#5c6866',
  brightRed: '#f08a8a',
  brightGreen: '#7fd6c2',
  brightYellow: '#f0bd86',
  brightBlue: '#94c2ea',
  brightMagenta: '#dbb1ea',
  brightCyan: '#8adbe0',
  brightWhite: '#ffffff',
}

export const lightTerminal: ITheme = {
  background: '#ffffff',
  foreground: '#20242a',
  cursor: '#167d69',
  cursorAccent: '#ffffff',
  selectionBackground: '#bfe0d7',
  overviewRulerBorder: '#ffffff',
  black: '#20242a',
  red: '#b83a3a',
  green: '#167d69',
  yellow: '#a8641f',
  blue: '#2f6aa8',
  magenta: '#8a4fa3',
  cyan: '#1f7f86',
  white: '#d7dcde',
  brightBlack: '#717983',
  brightRed: '#d24f4f',
  brightGreen: '#1f9a82',
  brightYellow: '#c27832',
  brightBlue: '#4382c4',
  brightMagenta: '#a466be',
  brightCyan: '#2e98a0',
  brightWhite: '#f8f9f8',
}

export const terminalFont = '"IBM Plex Mono", "Cascadia Mono", "SFMono-Regular", Consolas, monospace'

// The person's font first, then the usual stack, so a font that is not installed falls back quietly.
export function fontStack(family: string | null | undefined): string {
  const name = String(family ?? '').replace(/["\\;{}]/g, '').trim()
  return name ? `"${name}", ${terminalFont}` : terminalFont
}

type Palette = { bg: string; fg: string; cursor: string; selection: string; ansi: string[] }

function fromPalette({ bg, fg, cursor, selection, ansi }: Palette): ITheme {
  const [black, red, green, yellow, blue, magenta, cyan, white, brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite] = ansi
  return {
    background: bg, foreground: fg, cursor, cursorAccent: bg, selectionBackground: selection, overviewRulerBorder: bg,
    black, red, green, yellow, blue, magenta, cyan, white,
    brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite,
  }
}

// Solarized by Ethan Schoonover, Gruvbox by Pavel Pertsev and Tomorrow by Chris Kempson are published under the MIT
// licence; the high-contrast pair is Eloterm's own.
export const SCHEMES: { id: string; name: string; dark: ITheme; light: ITheme }[] = [
  { id: 'orbit', name: 'Eloterm', dark: darkTerminal, light: lightTerminal },
  {
    id: 'solarized',
    name: 'Solarized',
    dark: fromPalette({ bg: '#002b36', fg: '#839496', cursor: '#93a1a1', selection: '#073642', ansi: ['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5', '#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3'] }),
    light: fromPalette({ bg: '#fdf6e3', fg: '#657b83', cursor: '#586e75', selection: '#eee8d5', ansi: ['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5', '#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3'] }),
  },
  {
    id: 'gruvbox',
    name: 'Gruvbox',
    dark: fromPalette({ bg: '#282828', fg: '#ebdbb2', cursor: '#ebdbb2', selection: '#504945', ansi: ['#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984', '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2'] }),
    light: fromPalette({ bg: '#fbf1c7', fg: '#3c3836', cursor: '#3c3836', selection: '#d5c4a1', ansi: ['#fbf1c7', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#7c6f64', '#928374', '#9d0006', '#79740e', '#b57614', '#076678', '#8f3f71', '#427b58', '#3c3836'] }),
  },
  {
    id: 'tomorrow',
    name: 'Tomorrow',
    dark: fromPalette({ bg: '#1d1f21', fg: '#c5c8c6', cursor: '#c5c8c6', selection: '#373b41', ansi: ['#1d1f21', '#cc6666', '#b5bd68', '#f0c674', '#81a2be', '#b294bb', '#8abeb7', '#c5c8c6', '#969896', '#d54e53', '#b9ca4a', '#e7c547', '#7aa6da', '#c397d8', '#70c0b1', '#eaeaea'] }),
    light: fromPalette({ bg: '#ffffff', fg: '#4d4d4c', cursor: '#4d4d4c', selection: '#d6d6d6', ansi: ['#1d1f21', '#c82829', '#718c00', '#eab700', '#4271ae', '#8959a8', '#3e999f', '#d6d6d6', '#8e908c', '#c82829', '#718c00', '#eab700', '#4271ae', '#8959a8', '#3e999f', '#ffffff'] }),
  },
  {
    id: 'contrast',
    name: 'High contrast',
    dark: fromPalette({ bg: '#000000', fg: '#ffffff', cursor: '#ffff00', selection: '#264f78', ansi: ['#000000', '#ff5f5f', '#5fff5f', '#ffff5f', '#5fafff', '#ff87ff', '#5fffff', '#e4e4e4', '#808080', '#ff8787', '#87ff87', '#ffff87', '#87d7ff', '#ffafff', '#87ffff', '#ffffff'] }),
    light: fromPalette({ bg: '#ffffff', fg: '#000000', cursor: '#000000', selection: '#add6ff', ansi: ['#000000', '#a00000', '#006b00', '#6b5200', '#0037a6', '#7a0080', '#005f66', '#4d4d4d', '#404040', '#c00000', '#007f00', '#7f6100', '#0047d6', '#9400a0', '#00737a', '#1a1a1a'] }),
  },
]

// Full themes (RFC 0004): each is dark or light and brings its own window colours (`.app.look-<id>` in App.css) and
// terminal colours, so choosing one changes everything at once and never puts a dark terminal in a light window.
// `crt` adds scan lines and a soft glow to terminal text, for the two that imitate phosphor screens.
// electron/lib/looks.cjs repeats which variant each one is, for Electron.
export type Look = { id: LookId; name: string; dark: boolean; crt: boolean; terminal: ITheme }

export const LOOKS: Look[] = [
  {
    id: 'phosphor', name: 'Phosphor', dark: true, crt: true,
    terminal: fromPalette({ bg: '#040904', fg: '#8dffa6', cursor: '#c9ffd5', selection: '#1d4d28', ansi: ['#0b2412', '#ff9e80', '#8dffa6', '#e6ff8d', '#8de9ff', '#c9a6ff', '#8dffd9', '#c9ffd5', '#3f9f5a', '#ffbfa6', '#b8ffcb', '#f2ffb8', '#b8f2ff', '#dcc6ff', '#b8ffe9', '#f0fff3'] }),
  },
  {
    id: 'amber', name: 'Amber CRT', dark: true, crt: true,
    terminal: fromPalette({ bg: '#0c0700', fg: '#ffb000', cursor: '#ffd27a', selection: '#5a3a00', ansi: ['#2a1a00', '#ff7a4a', '#ffcf66', '#fff0a0', '#ffc04d', '#ff9f5a', '#ffdf99', '#ffd27a', '#b88000', '#ff9a70', '#ffe08a', '#fff7c2', '#ffd27a', '#ffb98a', '#ffeabf', '#fff7e6'] }),
  },
  {
    id: 'neon', name: 'Neon Grid', dark: true, crt: false,
    terminal: fromPalette({ bg: '#140a2a', fg: '#ece6ff', cursor: '#2de2e6', selection: '#3a2470', ansi: ['#2a1a52', '#ff6e8a', '#5dffb0', '#ffd319', '#6f9bff', '#ff3ea5', '#2de2e6', '#ece6ff', '#8d7bc0', '#ff9fb2', '#9dffd0', '#ffe680', '#9db8ff', '#ff8fd0', '#8ff3f5', '#ffffff'] }),
  },
  {
    id: 'paper', name: 'Paper', dark: false, crt: false,
    terminal: fromPalette({ bg: '#f6f1e7', fg: '#2b2620', cursor: '#2f5f8f', selection: '#e3d6bd', ansi: ['#2b2620', '#b3412e', '#4a7326', '#855b00', '#2f5f8f', '#7a4b8f', '#2b7a78', '#d9cfbd', '#6b6253', '#a33a28', '#3f6620', '#7a5300', '#285480', '#6c4080', '#246b69', '#fffdf8'] }),
  },
]

// The full theme a theme setting names, if it names one.
export function lookFor(theme: string | null | undefined): Look | undefined {
  return LOOKS.find((look) => look.id === theme)
}

// Colour themes from VS Code extensions (RFC 0011): one variant each, dark or light. Their terminal colours fill a
// scheme on top of Eloterm's own; their interface colours set Eloterm's colour names, and only when the theme's
// variant matches the window's, so a light window never gets half a dark theme (RFC 0004).
export type ExtensionScheme = { id: string; label: string; dark: boolean; terminal: Partial<ITheme>; interface: Record<string, string> }
let extensionSchemes: ExtensionScheme[] = []

export function setExtensionSchemes(list: ExtensionScheme[]) {
  extensionSchemes = list
}

export function listExtensionSchemes(): ExtensionScheme[] {
  return extensionSchemes
}

export function terminalTheme(scheme: string | null | undefined, dark: boolean): ITheme {
  const look = scheme?.startsWith('look:') ? lookFor(scheme.slice(5)) : undefined
  if (look) return look.terminal
  const extension = extensionSchemes.find((s) => s.id === scheme)
  if (extension) {
    const base = extension.dark ? darkTerminal : lightTerminal
    const background = extension.terminal.background ?? base.background
    return { ...base, cursorAccent: background, overviewRulerBorder: background, ...extension.terminal }
  }
  const found = SCHEMES.find((s) => s.id === scheme) ?? SCHEMES[0]
  return dark ? found.dark : found.light
}

// ---- the reader view and link labels of web pages (RFC 0016): the terminal's font and colours, made to read well ----
const hex6 = (colour: string | undefined) => {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])[0-9a-f]?$/i.exec(colour ?? '')
  return short ? `#${short.slice(1).map((c) => c + c).join('')}` : /^#[0-9a-f]{6}/i.exec(colour ?? '')?.[0]
}
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const light = (hex: string) => {
  const [r, g, b] = channels(hex).map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05)
const mix = (a: string, b: string, part: number) => `#${channels(a).map((n, i) => Math.round(n * part + channels(b)[i] * (1 - part)).toString(16).padStart(2, '0')).join('')}`

export function pageLook(appearance: Pick<TerminalAppearance, 'fontFamily' | 'fontSize' | 'lineHeight'> & { scheme: string }, dark: boolean): PageLook {
  const theme = terminalTheme(appearance.scheme, dark)
  const usual = dark ? darkTerminal : lightTerminal
  const colour = (name: 'background' | 'foreground' | 'cursor' | 'blue' | 'brightBlue' | 'cyan') => hex6(theme[name]) ?? hex6(usual[name])!
  const background = colour('background')
  const text = colour('foreground')
  const label = colour('cursor')
  const reads = (candidates: string[], on: string) => candidates.find((c) => contrast(c, on) >= 4.5)
  return {
    background,
    text,
    quiet: reads([mix(text, background, 0.7)], background) ?? text,
    link: reads([colour('blue'), colour('brightBlue'), colour('cyan')], background) ?? text,
    rule: mix(text, background, 0.25),
    label,
    labelText: reads([background, text, '#000000'], label) ?? '#ffffff',
    font: fontStack(appearance.fontFamily),
    size: appearance.fontSize,
    leading: Math.max(1.6, appearance.lineHeight), // lines of prose need more room than lines of output
    dark: light(background) < 0.18,
  }
}

// The colour names an extension theme sets on the window, as CSS custom properties.
export function interfaceColours(scheme: string | null | undefined, dark: boolean): Record<string, string> {
  const extension = extensionSchemes.find((s) => s.id === scheme)
  if (!extension || extension.dark !== dark) return {}
  return Object.fromEntries(Object.entries(extension.interface).map(([name, value]) => [`--${name}`, value]))
}
