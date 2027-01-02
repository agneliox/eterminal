# RFC 0016: Web Pages in a Terminal Pane

- **Status**: Accepted; pages, keyboard links and the reader view built (2 January 2027)
- **Module**: Web pages (a browser inside a terminal pane)
- **Needs**: RFC 0002 (the locked-down window), RFC 0003 (panes, links, ports), RFC 0010 (privacy), RFC 0013 (command line)
- **Updated**: 2 January 2027

## 1. Summary

A web page can open inside a terminal pane, over the terminal, which keeps running underneath. It is drawn by the
Chromium that Electron already contains, so there is nothing to install. It is meant for documentation, a pull request or
the development server running in the next pane, without leaving the terminal.

## 2. Specification

- **Opening a page.** File → **Open Web Page…** (Ctrl+Shift+L) or the command palette opens an empty page with the
  address ready to type. `eloterm browse <address>` opens one in the pane it is typed in (RFC 0013). A right-click on a
  link in the output offers **Open Link in Eloterm**, **Open Link in Browser** and **Copy Link**, and each port in the
  ports list can open either way. What a plain click on a link does is set under Settings → General → **Web pages**;
  it is the system browser until the person changes it, and the choice stays on the device.
- **The pane.** The page covers the terminal of that pane, in the same place and size. **Close page** brings the
  terminal back as it was. The shell, its output and its size do not change meanwhile. Putting a command on the line and
  typing in all panes leave a covered terminal alone, so nothing runs out of sight.
- **The bar.** Back, Forward, Reload (Stop while loading), the address, **Reader view**, Find, **Open in system browser**, Split and
  move, Close page. A page that came over plain `http` from another machine says **Not encrypted**. A narrow pane keeps
  Back, the address and Close page.
- **Addresses.** `example.com` opens over https; `localhost:3000`, IP addresses and names with a port open over http.
  Words that are not an address are searched with DuckDuckGo, and the empty page says so. Only `http` and `https`
  addresses open, whoever asks.
- **Keys in a page.** Ctrl+L address, Ctrl+F find, Ctrl+R or F5 reload, Alt+Left and Alt+Right back and forward, Ctrl+W
  close the page. Eloterm's own shortcuts (RFC 0003) work as in a terminal. Everything else goes to the page.
- **Links from the keyboard.** Ctrl+J, the palette or the page's right-click menu puts one to three letters on every
  link, button and field on screen. Typing them clicks there, as the mouse would, or puts the cursor in the field.
  Backspace takes a letter back; Escape, a click or leaving the page ends it. Meanwhile the page receives none of these
  keys, and Eloterm's shortcuts still work. What is hidden, switched off or under something else gets no label.
- **Reader view.** F9, the button in the bar, the palette or the right-click menu shows the article alone, with its
  pictures, in the terminal's font, size and colours; the same again brings the full page back as it was left. Links
  open the full page, and links to another part of the article stay in it. Find, labels and Copy work there too. A page
  with no article, such as a front page or a search, stays as it is and a note says so.
- **Errors.** A page that cannot be opened says why in plain words, with **Try again** and **Open in system browser**.
- **Output never opens a page.** Text printed by a program, on this machine or another, cannot open one: it takes a
  click, a key, or the command on this machine. Devices attached through the relay (RFC 0009) cannot open one either.
- **Pages are kept apart from Eloterm.**
  - Each page runs in its own sandboxed process, without Node.js and without Eloterm's preload bridge (RFC 0002): it has
    no way to reach terminals, files, settings or the keychain.
  - Pages have their own storage, apart from the window's.
  - Camera, microphone, location, notifications, screen capture and devices are refused, and a note says so. A page may
    put text on the clipboard after a click (the Copy buttons in documentation), never read it.
  - Downloads are refused for now, with a note to use the system browser.
  - Links to other programs (`mailto:`, `vscode:`) do nothing. A link that asks for a new window opens in the same pane.
  - Labels are drawn by a script of Eloterm's in a world of its own, which the page's scripts cannot reach. It only
    answers where things are; the main process makes the click.
  - The reader is a page of its own with JavaScript off and a policy that lets it load pictures and nothing else. The
    article is found there, from the page's HTML, and built again from a short list of elements and attributes, so
    scripts, forms, frames, styles and one-pixel counting pictures stay behind.
- **Privacy** (RFC 0010). The reader works on this computer: the page is not sent anywhere, and its pictures come from
  the same sites and with the same cookies as in the page. Cookies and site data stay on the device and never sync. **Clear cookies and site data** in
  Settings → General removes them. A page in a private terminal keeps nothing: its storage is in memory and goes with the
  page. Pages and searches are not written to Eloterm's history and not sent to AI. Spell checking is off, because
  Chromium would fetch its dictionaries from Google. Sites see Chrome's name and version, without Eloterm's.
- **Signing in to Eloterm stays in the system browser** (RFC 0005), never in such a page.
- **Security updates.** Pages from the internet make Chromium's fixes urgent: a new Electron security release means a new
  Eloterm release.

## 3. Implementation

- *Built (2 January 2027):* everything above, in two parts: pages, then links from the keyboard and the reader view. Checked with `tests/browser.unit.test.cjs` (addresses, keys,
  errors, what sites are told) and `tests/browser.test.cjs`: the real window against a small site on this computer, with
  links, Back and Forward, find, dialogs over a page, splits, narrow windows, tabs, refused permissions and downloads, a
  server that is down and comes back, `eloterm browse`, a clicked link, private terminals, labels (on a page with a strict
  security policy, a component, a drawn checkbox, and while a page never finishes loading) and the reader view. Labels and
  the reader were also tried on It's FOSS, MDN, Wikipedia and GitHub. `tests/cli.test.cjs`
  checks that the command needs a window and that a device on the relay cannot open a page.
- *Next parts:* (3) downloads that ask first, bookmarks and a list of visited pages; (4) pages of a server, such as `localhost:3000`
  there, through the connection of an SSH terminal.
- *Not yet:* labels inside frames (an embedded page gets none); formulas and videos in the reader view; pages coming back after the window closes; sites that ask for a name and password in a system prompt (HTTP
  authentication); zoom for a page alone; the small window some sites open to sign in. Not tried on macOS or Windows, or
  with a page on a second screen with another scale.
- Only the desktop app has pages: not the web client, and not `eloterm` in another terminal.

**Where the code lives**

- Main process: `electron/features/browser.cjs` (a `WebContentsView` for each page, its storage and permissions, the
  `browser:*` channels); rules without Electron: `electron/lib/browse.cjs`; what runs
  inside a page, for labels and the reader: `electron/lib/page-scripts.cjs`, with Mozilla's `@mozilla/readability`.
  `pageLook` in `src/theme.ts` gives both the terminal's font and colours, with enough contrast.
- Window: `src/components/BrowserPane.tsx` (the bar, find, errors, the place of the page); `src/App.tsx` (which pane has
  a page, and what covers the panes).
- Command: `browse` in `cli/eloterm.cjs` and `electron/host/host.cjs`; `ELOTERM_SESSION_ID`, set in every new terminal,
  names the pane (`electron/host/session.cjs`).

## 4. Decisions

| Decision | Detail |
|---|---|
| Electron's own Chromium in a pane (2 January 2027) | Pages look and work as in Chrome, and nothing is installed. Considered and left out: drawing pages as terminal images, as Brow6el does (slower, blurred, text hard to select), and a text browser such as Lynx or w3m (many sites need more). |
| The page covers the terminal instead of being a pane of its own (2 January 2027) | The shell stays one key away and the split layout keeps one kind of pane. To see both, split first. |
| A `WebContentsView`, not a `<webview>` (2 January 2027) | Electron advises against `<webview>`, which would also have to be switched on inside Eloterm's own window. The cost: the page is drawn above the window, so under a dialog or a dragged divider a still picture takes its place. |
| Clicked links still go to the system browser unless changed (2 January 2027) | People are signed in there, and a page over the terminal would surprise them. Changes the rule in RFC 0002 that links always leave the app. |
| DuckDuckGo for words in the address (2 January 2027) | It needs no account and says it keeps no search history. It gets only what the person typed and entered, and the empty page names it. |
| Downloads refused in the first part (2 January 2027) | They need a question, a folder and progress to be safe; the system browser does it until then. |
| Chrome's name without Eloterm's (2 January 2027) | Some sites refuse unknown browsers, and the exact Eloterm version is nobody's business. |
| A label clicks with the mouse's own event (2 January 2027) | Sites cannot tell it from the person's click, so menus, new windows and fields behave as usual. A click made by a script is ignored by some sites. |
| Mozilla's Readability finds the article (2 January 2027) | It is what Firefox's reader view uses, has no dependencies, and is under the Apache 2.0 licence. Writing our own would do worse on most sites. |
| The article is found in the reader's page, not in the site's (2 January 2027) | Strict sites refuse the HTML parsing it needs, and nothing of the site runs in the reader's page. |
| Eloterm's scripts go in through Chromium's debugging protocol (2 January 2027) | Electron's `executeJavaScript` waits until a page has loaded everything; advertisements on some sites never do. |
| Ctrl+J and F9 (2 January 2027) | Single letters, as in Vimium, would clash with typing in a page. F9 is the reader view's key in Firefox. |

## 5. Open questions

| Topic | Proposal on the table |
|---|---|
| Sites that refuse built-in browsers, such as Google's sign-in | Keep **Open in system browser** one click away. |
