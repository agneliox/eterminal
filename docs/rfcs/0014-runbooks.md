# RFC 0014: Runbooks

- **Status**: Accepted; built (2 January 2027)
- **Module**: Runbooks (named lists of commands, run step by step)
- **Needs**: RFC 0003 (terminals), RFC 0006 (shell integration, history), RFC 0009 (sync), RFC 0010 (secrets)
- **Updated**: 2 January 2027 (runs in SSH terminals)

## 1. Summary

A runbook is a list of commands with a name, such as the eight commands of a release. Eloterm runs them one after
another in the person's own terminal and stops at the first that fails. Parts that change each time are blanks, asked
for before the run. Runbooks follow the person to their other devices.

## 2. Specification

- **Where.** The **Runbooks** button on the side rail opens the panel; File → **Runbooks** and the command palette
  (RFC 0003) open it too. The palette also finds each runbook by name.
- **Making one.** **New runbook** takes a name and the commands, one per line. Commands can be added from the history.
  A line ending in a backslash goes on in the next one; lines starting with `#` are left out.
- **Blanks.** `{version}` in a command is a blank. The form lists the blanks it found. Braces that belong to the shell
  are left alone: `${HOME}`, `{a,b}`, `\{x}` and anything between single quotes, as in `awk '{print}'`.
- **Running.** The commands are typed and run in the focused terminal, where the person sees them and their output and
  can answer questions they ask. The next one starts only after exit code 0. At a failure the run stops and offers
  **Try step N again**, **Skip it** and **Close**. **Stop** sends Ctrl+C to the running step.
- **Production hosts.** A destructive step on a terminal marked as production asks first, like a typed command
  (RFC 0003).
- **Secrets.** A runbook never keeps one: saving a command that holds a password or a key is refused, and the message
  says which step and suggests a blank. What is typed into a blank is not saved with the runbook.
- **Limits.** 200 runbooks, 100 steps each. Two runbooks cannot have the same name.
- **Sync.** Runbooks sync when sync is on and **Runbooks** is ticked (RFC 0009), end-to-end encrypted. The newest
  change wins, deletions included.
- It needs shell integration (RFC 0006), which tells Eloterm when a command ended and how. In a terminal connected to
  another machine with ssh, the steps run there, and the integration must be on for that machine.

## 3. Implementation

- *Built (2 January 2027):* everything above. Checked with `tests/terminal-tools.unit.test.cjs` (blanks, line
  continuation, secrets refused, newest change wins), `tests/service.unit.test.cjs` (sync between two devices; the
  server sees no name or command) and `tests/terminal-tools.test.cjs` (the real window: a runbook is written, its blank
  filled, a step fails, is tried again and the rest runs).
- *Built (2 January 2027):* runs in SSH terminals with shell integration on (RFC 0006).
- *Not yet:* sharing a runbook with someone else.

**Where the code lives**

- Store, checks and running a step: `electron/features/runbooks.cjs` (`runbooks.json` in the data folder).
- Panel: `src/components/RunbooksPanel.tsx`; blanks and steps: `src/runbook.ts`.

## 4. Decisions

| Decision | Detail |
|---|---|
| Steps run in the person's terminal (2 January 2027) | They see exactly what runs, in their folder and environment, and it lands in the history. A hidden shell would lose all three. |
| Stop at the first failure (2 January 2027) | The next command usually depends on the one before. Going on is the person's choice, step by step. |
| One blank form, `{name}` (2 January 2027) | Short to type and not a shell variable. The few places where shells use the same braces are recognised and left alone. |
| Secrets are refused, not masked (2 January 2027) | A masked command would be saved broken and fail later; a blank keeps the runbook working and the secret out of it. |

## 5. Open questions

| Topic | Proposal on the table |
|---|---|
| Sharing a runbook with a team | Waits for teams (RFC 0005). |
