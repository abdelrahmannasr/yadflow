# Spec — EP-reported-name-backfill-S01: clean the scope name in the update report (GHSA-fwr4-75m3-xgfp)

## Problem

`yad check` and `yad update` print a report grouped by scope (`cli/reconcile.mjs`). A scope is often a repo name
from the committed `.sdlc/repos.json`. The two header lines print that name raw, so a name holding a terminal
escape code (for example `ESC ]0;…BEL`, which sets the window title) acts on the reader's terminal.

## Requirements

- **R1.** Both header lines (the "up to date" line and the bold scope line) print the name through `forTerminal`.
- **R2.** So does every other report line that prints a value from the registry: the lines that start with a
  scope name (`→ fixed`, `kept … in`, "locally modified" / "not a JSON object", the gate-sync pin warning, the
  renamed-file warning, the edited-gate warning), the `--open-pr` blocker lines (the repo's path and its
  `default_branch`), and the three shared-file notes that start with the repo's path. The advisory named only
  the headers; the test and the code review found the rest.
- **R3.** Nothing else in the report changes.

## Tests (`cli/test.mjs`)

A scaffold whose repo name holds `ESC ]0;pwned BEL`: `reconcile` with `fix: false` (the bold line), `fix: true`
(`→ fixed`), `fix: false` again (the `ok` line), and after editing the repo's `checks/spec-link.sh` ("locally
modified"). No output holds an ESC or BEL byte, and the cleaned name is shown.
Fails today: both lines print the bytes raw.

<!-- yad:tasks -->
- [ ] T01: print the scope name through forTerminal in the report's header lines (`cli/reconcile.mjs`, `cli/test.mjs`)
<!-- /yad:tasks -->
