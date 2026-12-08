# Spec — EP-catch-up-merge-S05: yad doctor and the docs for the catch-up record

Issue: engine #737. Mode: light. Builds on S01–S04 (PRs #763, #764, #768, #769).

## Problem

The catch-up record works in every per-commit gate now, but nothing tells a team how to use it, and nothing
tells them when to remove it. A record left on the base after the merge covers nothing, and a bad record
covers nothing either: the gates only print a note on each pull request.

## Requirements

- **R1. Spent.** `yad doctor` warns when the default branch already holds the record's tip: the record is
  spent and can be removed, through a reviewed pull request.
- **R2. Not valid.** `yad doctor` warns when the record covers nothing, in the cases the gates name: more
  than one commit, not lowercase hex, not a full SHA, not a commit here. An annotated tag's SHA is named as
  one, with the command that gives its commit (the S01 review nit), and a SHA this clone does not hold says
  to fetch the old branch.
- **R3. Pending.** A valid record the default branch does not hold yet is an `ok` line that names the tip.
  No record: no line.
- **R4. Where.** Each connected code repo on disk, and the Product, which runs `commit-message` and
  `verified-commits` itself. The record is read from the default branch: `origin/<branch>` when this clone
  has it, else the local branch.
- **R5. Docs.** `docs/GATES.md` "Landing an old long-lived branch once" gains the record as the first option:
  a column in the table, the steps, the merge method (a merge commit; never squash or rebase, which make new
  SHAs), the code owner review of the record, what to read before approving it (`git log <base>..<tip>`,
  its merges and its contract slices), what each gate prints, when contract-check still asks for the
  trailer, and the clean-up.
- **R6. Platform rule.** `docs/branch-protection.md` says that the platform's "Require signed commits"
  (GitHub) or "Reject unsigned commits" (GitLab) rule refuses the merge whatever yad says, and that turning
  it off for that merge is the person's act.
- **R7. The hint.** The gates' catch-up hint already links to that section. The record is now its first
  option, so the hint text does not change (it would change six byte-identical files for no new link).

## Plan

<!-- yad:tasks -->
## T01 — yad doctor warns on a spent or invalid catch-up record

**Files:** `cli/doctor.mjs`, `cli/test.mjs`

**Done when:** R1–R4 hold, with tests: no record, a pending record, a spent one, each invalid case, an annotated tag, an unfetched SHA, `origin/<branch>` read before the local branch, and the Product's own record.

## T02 — the catch-up record in the docs

**Files:** `docs/GATES.md`, `docs/branch-protection.md`

**Done when:** R5–R7 hold, and the docs tests pass.
<!-- /yad:tasks -->
