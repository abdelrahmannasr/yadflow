# Spec — EP-catch-up-merge-S01: the catch-up record and its shared reader

Issue: engine #737. Mode: light. Design: the epic's `analysis.md` and `epic.md` in the Product.

## Problem

A team that moves to one main branch merges its old long-lived branch once, as a real merge, to keep its
history. Its old commits can be unsigned and carry no `Task:` trailer, so the gates fail. The design is one
reviewed file on the base branch that names the old branch's tip. This story adds that file's format and the
shared shell block that reads it. Stories S02–S04 make the gates pass the commits it covers.

## Requirements

- **R1.** `.sdlc/catch-up` holds one full lowercase hex SHA (40 characters, or 64 in a SHA-256 repo). Text
  after `#` is a comment; blank lines are ignored. `SDLC_CATCH_UP` names another path in the repo.
- **R2.** The file is read from `BASE`, never from the pull request. A pull request that changes it gets the
  note `<file> changes in this PR — the record is read from <base>, not from this PR; the new one counts once
  it merges.`
- **R3.** The record covers exactly `git rev-list <base>..<tip>`. It is empty when the base already holds the
  tip (the record is spent). A commit added to the old branch after the tip is not covered.
- **R4.** A bad record covers nothing and says why in one note: more than one SHA, not lowercase hex, not a
  full SHA, or not the full SHA of a commit here (the same rules and words as `.sdlc/gate-exempt`).
- **R5.** `is_catch_up_sha <sha>` answers whether one commit is covered, with no subprocess, so a history of
  thousands of commits costs nothing per commit and no pipe can break under `pipefail`.
- **R6.** The block is byte-identical in the seven per-commit gates (`spec-link`, `lineage-check`,
  `epic-open`, `reconcile-debt`, `commit-message`, `verified-commits`, `contract-check`), in both copies, and
  each copy is followed by its call `load_catch_up <tag>`. A test fails when any copy drifts.
- **R7.** With no record, every gate prints and decides exactly as before. `yad update` never writes the
  file (it manages `checks/` only).

## Clarifications

- In this story no gate passes a commit because of the record: `is_catch_up_sha` is defined, and only the
  notes are visible. S02–S04 use it.
- The block sits right after the `RANGE=` line, so every later part of a gate can use it, including the
  promotion and SHA-exemption parts.

## Plan

T01 writes the block into `spec-link` with the tests. T02 copies it into the other six gates, one gate per
commit (two copies and the test list each), so no commit is over the three-file limit.

<!-- yad:tasks -->
## T01 — The record reader, in spec-link, with tests

**Files:** `checks/spec-link.sh`, `skills/yad-checks/templates/checks/spec-link.sh`, `cli/test-checks.mjs`

**Done when:** R1–R5 hold, tested through `spec-link`, and R7 for `spec-link`.

## T02 — The same block in the other six gates

**Files:** `checks/{lineage-check,epic-open,reconcile-debt-check,commit-message,verified-commits,contract-check}.sh`, their template copies, `cli/test-checks.mjs`

**Done when:** R6 holds, and the full test suite passes unchanged.
<!-- /yad:tasks -->
