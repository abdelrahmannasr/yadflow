# Spec — EP-catch-up-merge-S04: contract-check reads the change beyond the record's tip

Issue: engine #737. Mode: light. Builds on S01 (the record and its shared reader, PR #763).

## Problem

A catch-up merge brings an old branch into the main branch. The old branch may have changed contract
slices (`specs/<story>/contracts/`) long ago. `contract-check` reads every change the merge makes, so it
asks for a `Contract-Change: yes` trailer for slices the team accepted when it accepted the old branch.
Writing that trailer would be a false claim. The record names the history a person accepted, so the gate
should read only what the catch-up pull request changes beyond that history.

## Requirements

- **R1. When the record applies.** The record is active when the base does not hold its tip yet, and the
  pull request holds the tip. A record that names a tip this pull request does not hold changes nothing.
- **R2. The diff.** With an active record, the gate reads the change as if the base had already merged the
  tip: from `git merge-tree --write-tree <base> <tip>` to the merge it reads today
  (`git merge-tree --write-tree <base> HEAD`).
- **R3. A covered slice passes.** When every slice the merge changes is the old branch's, the gate passes
  with `PASS [contract-check]: … covered by the catch-up record (<file> on <base>)`, and lists the slices.
- **R4. A slice changed beyond the tip** is checked as today: by a commit after the tip, or by a hand edit
  inside the landing merge.
- **R5. Old trailers.** The covered commits are left out of every read of the branch's own commits: the
  `Contract-Change` trailers, the slice files its commits touch, and the quote proof's commit reads. An
  old `Contract-Change: yes` is not a claim for the new change. The links rule (no symlink or submodule
  under `specs/`) still reads every commit: the record accepts history, never a link.
- **R6. Fails closed.** With an active record, the gate fails and says why when git is older than 2.38,
  when the base and the tip do not merge cleanly, or when git cannot build that merge.
- **R8. Both sides changed a slice (review).** When the base and the old branch both changed a slice since
  they split, the record is not applied in this gate, and it says which slices. The merge of the base and
  the tip reads both sides from that split, so a squash landing then a revert, or old commits that mirror
  a base slice and then undo it, would otherwise land a slice change unseen.
- **R7. No record.** With no record, or an inactive one, every existing test passes unchanged.

## Decisions

- **The landing merge is not covered.** It is a merge commit, so a slice that an uncovered commit changes
  still needs the trailer: the quote proof needs a branch rebased onto the base with no merge commits
  (#344 review 5). A slice only the old branch changed needs neither.
- **The push guard** does not run `contract-check`, so it needs no test here.

## Plan

One task: the gate, its template copy, and the tests.

<!-- yad:tasks -->
## T01 — contract-check reads the change beyond the record's tip

**Files:** `checks/contract-check.sh`, `skills/yad-checks/templates/checks/contract-check.sh`, `cli/test-checks.mjs`

**Done when:** R1–R7 hold, with tests on the catch-up fixture: a covered slice passes, a commit and a hand edit beyond the tip fail, an old trailer is not counted, a slice the old branch added then removed passes, an inactive record changes nothing, and a conflict or an old git fails closed.
<!-- /yad:tasks -->
