# Spec — EP-reported-p3-findings-S04: warn about two registry entries for one clone (#755)

## Problem

Since the planner follows a link at a repo's root, an entry `api` at `../api` and an entry `via` at a link
`../via` to the same clone are planned as two repos. `yad check --fix` writes the same files twice under two
scopes, and each scope keeps its own managed record, so the two can disagree. Only `cli/ci-check.mjs` removes
such a duplicate today, by real path.

## Requirements

- **R1.** `duplicateRepoEntries` (`cli/workspace.mjs`) finds each later entry whose checkout's real path is the
  same as an earlier entry's (`samePath`: links followed, case ignored where the file system ignores it). Only
  checkouts yad runs git in are compared; an entry that is not an object, has no path, is missing or refused is not.
- **R2.** `yad doctor` warns (`repos:duplicate`) and `yad check` warns, naming both entries and their paths, with
  the hint to keep one entry.
- **R3.** A warning only: no exit code changes, and `yad check --fix` runs as today.

## Tests (`cli/test-ci-check.mjs`)

A registry with `app`, a distinct `web`, a link `via` to `app`, `twice` at `../app/`, and a missing `gone`: `via`
and `twice` are found, not `web` or `gone`. Odd entries are skipped. On a file system that ignores case, `../APP`
is found too. `yad doctor` and `yad check` print the warning; their exit codes are the ones the registry without
the duplicates gives. Fails today: there is no such check.

<!-- yad:tasks -->
- [ ] T01: warn about two registry entries for one clone (`cli/workspace.mjs`, `cli/doctor.mjs`, `cli/reconcile.mjs`, `cli/test-ci-check.mjs`, `docs/CLI.md`)
<!-- /yad:tasks -->
