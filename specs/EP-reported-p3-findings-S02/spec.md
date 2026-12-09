# Spec — EP-reported-p3-findings-S02: a `yad repo` write with no repos registered (#749)

## Problem

`runRepo` in `cli/repo.mjs` returns early when `.sdlc/repos.json` lists no repos: it warns "no repos
registered" and exits 0 for every action. So a write such as `yad repo branch web main --json` answers as if it
were done, and a script reads it as a success.

## Requirements

- **R1.** With no repos registered, `yad repo preview <name> <pattern>`, `yad repo preview <name> --clear` and
  `yad repo branch <name> <branch>` give the answer a name that is not registered gives: `unknown repo: <name>`,
  exit 1, and the same JSON shape. Nothing is written.
- **R2.** Only the plain reads keep the warning and exit 0: `list`, a nameless `refresh`, `sync`, `clone` or
  `features`, and a show (`preview <name>`, `branch <name>`). Every other call (a flag the action refuses, an empty
  name, `pack`/`refresh`/`sync`/`clone`/`features` with a name, an unknown action) goes on with no entries, so it
  fails as it does with repos registered (found by the code review).
- **R3.** With repos registered, nothing changes.

## Tests (`cli/test-preview.mjs`)

An empty registry: the three writes exit 1 with `unknown repo: web`, a JSON answer that is not `ok: true`, and the
registry unchanged (fails today: exit 0). The other failing calls exit 1 with their usual message. The plain reads exit 0 with the warning. Nothing is
written by any of them.

<!-- yad:tasks -->
- [ ] T01: fail a `yad repo` write when no repos are registered (`cli/repo.mjs`, `cli/test-preview.mjs`, `docs/CLI.md`)
<!-- /yad:tasks -->
