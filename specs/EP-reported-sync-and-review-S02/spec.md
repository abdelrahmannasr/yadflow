# Spec — EP-reported-sync-and-review-S02: `yad usage` shows how Build steps were closed

Issue: engine #735. Mode: light.

## Problem

People who measure how a team uses AI want to see how much of the Build work an agent did. Today the only
signal they look for is the `Co-Authored-By` line in commits, which is off by default on purpose. yadflow
already records how each Build step was closed: the step's `closed.via` is `human`, `agent` or `auto`, and a
per-task step keeps its earlier closes in `runs`. `yad standup` reads this; `yad usage` does not.

## Requirements

- **R1.** `yad usage` counts every closed Build step by `via`: `human`, `agent`, `auto`, and `unknown` for a
  record with no `via` (written before it existed). It counts the latest close (`closed`) and the earlier
  per-task closes (`runs`).
- **R2.** A close corrected with `yad build amend` counts as its corrected value. (`amend` rewrites
  `closed.via` and keeps the old one in `closed.amended`, so reading `via` already gives the new value.)
- **R3.** Counts are given in total and per person (the close's `by`, matched case-insensitively, as the rest
  of the report matches logins). A close with no `by` counts in the total only.
- **R4.** The `--since`/`--until` window and `--member` apply, the same way as for the other counts.
- **R5.** The counts appear in the HTML page, the Markdown and the JSON model (`buildSteps`). The existing
  per-person `counts` and `totals` do not change.
- **R6.** A Product with no build-state files shows zeros. A build-state file that cannot be read is warned
  about and skipped, as an unreadable ledger is today.
- **R7.** The `Co-Authored-By` commit line stays off by default. Nothing in `yad commit` changes.

## Clarifications

- The review step closed by `yad build done` is a Build step; it is counted (it is always `human`).
- A retired story's lane is still counted: the work was done.
- Robot names are not removed here. The report already lists people as the ledgers name them.

## Plan

`cli/usage.mjs`: add `buildCloses(root, { since, until })`, call it in `buildModel`, filter it by `--member`,
and render a "Build steps closed" table in both renderers. Tests in `cli/test.mjs` beside the usage tests.
`docs/CLI.md`: one line on the new section.

<!-- yad:tasks -->
## T01 — Count closed Build steps by how they closed in `yad usage`

**Files:** `cli/usage.mjs`, `cli/test.mjs`, `docs/CLI.md`

**Done when:** R1–R7 hold, the new tests pass, and `npm test`, lint and coverage pass.
<!-- /yad:tasks -->
