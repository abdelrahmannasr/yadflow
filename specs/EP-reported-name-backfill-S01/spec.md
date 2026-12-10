# Spec — EP-reported-name-backfill-S01: clean the scope name in the update report (GHSA-fwr4-75m3-xgfp)

## Problem

`yad check` and `yad update` print a report grouped by scope (`cli/reconcile.mjs`). A scope is often a repo name
from the committed `.sdlc/repos.json`. The two header lines print that name raw, so a name holding a terminal
escape code (for example `ESC ]0;…BEL`, which sets the window title) acts on the reader's terminal.

## Requirements

- **R1.** Both header lines (the "up to date" line and the bold scope line) print the name through `forTerminal`.
- **R2.** So do the three other report lines that start with a scope name: `missing → fixed: <scope>/<item>`
  (printed by `--fix`), the `kept … in <scope>/<item>` note, and the edited-gate warning. The test found the
  first one; the advisory named only the headers.
- **R3.** Nothing else in the report changes.

## Tests (`cli/test.mjs`)

A scaffold whose repo name holds `ESC ]0;pwned BEL`: `reconcile` with `fix: false` (the scope has work: the bold
line) and after `fix: true` (the scope is up to date: the `ok` line). No output holds an ESC or BEL byte, and the cleaned name is shown.
Fails today: both lines print the bytes raw.

<!-- yad:tasks -->
- [ ] T01: print the scope name through forTerminal in the report's header lines (`cli/reconcile.mjs`, `cli/test.mjs`)
<!-- /yad:tasks -->
