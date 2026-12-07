# Spec — EP-catch-up-merge-S03: the four trailer gates honour the record

Issue: engine #737. Mode: light. Builds on S01 (the record and its shared reader, PR #763) and S02 (PR #764).

## Problem

A catch-up merge brings an old branch's commits into the main branch. Many of them have no `Task:` trailer,
or one that names a story the Product does not have. `spec-link` fails on each of them, and `lineage-check`,
`epic-open` and `reconcile-debt` fail on each trailer they cannot resolve. The record names the history a
person accepted, so these four gates should pass the commits it covers, as they pass a commit listed in
`.sdlc/gate-exempt`.

## Requirements

- **R1.** Each of the four gates passes a covered commit, with
  `PASS [<gate>]: <short> '<subject>' — covered by the catch-up record (<file> on <base>)`.
- **R2.** A covered commit skips every per-commit check of the gate, as a `.sdlc/gate-exempt` entry does:
  its trailer, its story link, its epic's state and its debt. The comment beside the check in each gate
  says so (the user docs come in S05, with the rest of the record).
- **R3.** A commit that is not behind the named tip, such as one added after the record, fails exactly as
  before, in each gate.
- **R4.** `.sdlc/gate-exempt` works as before, alone and together with a record. A commit both list name
  passes as a SHA exemption, because that check comes first.
- **R5.** `YAD_PROMOTE_FROM` works as before: a promotion passes before any commit is read, record or not.
- **R6.** The S01 test that the record changes nothing now covers only `contract-check` (S04).

## Plan

One task: the four gates, both copies, and the tests.

<!-- yad:tasks -->
## T01 — spec-link, lineage-check, epic-open and reconcile-debt pass covered commits

**Files:** `checks/spec-link.sh`, `checks/lineage-check.sh`, `checks/epic-open.sh`, `checks/reconcile-debt-check.sh`, their template copies, `cli/test-checks.mjs`

**Done when:** R1–R6 hold, with tests in each gate: a covered commit passes, a later commit fails, a commit in both lists, a promotion with a record, and the catch-up fixture's `spec-link` pass.
<!-- /yad:tasks -->
