# Spec — EP-reported-small-fixes-S01: contract-check reads everything from the merged result

Story: `EP-reported-small-fixes-S01` (epic `EP-reported-small-fixes`), engine repo. Issue: engine #714.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

`contract-check.sh` builds the merge of the branch into its base (`DIFF_TO`) and reads the change from it. Two reads
still use `HEAD`, the branch's own tip: the scan for links under `specs/`, and the record that says where the Product
is (`.sdlc/product-link.json`). On a branch behind its base, these two can disagree with what would land.

## Requirements

- **R1.** The link scan reads the merged result. A link the base removed after the branch split does not fail the
  branch. One the base added is reported.
- **R2.** The note about `.sdlc/product-link.json` compares the base with the merged result, so a change the base made
  is not called a change of this PR.
- **R3.** With a git too old to build the merge, `DIFF_TO` is `HEAD`, so both reads are as today.
- **R4.** The message for a tree git cannot read no longer says the tree is the one at `HEAD`.
- **R5.** `lineage-check`, `epic-open` and `reconcile-debt-check` share the second read. They never set `DIFF_TO`, so
  they keep reading `HEAD`.
- **R6.** The `ls-tree` line keeps the word `HEAD`, which `yad doctor` looks for to tell an old copy.
- **R7.** A link that the branch's own commits remove and add back fails, even when the merge drops it: "Rebase and
  merge" replays each commit, so it would land.

## Non-goals

- The same read in `backfill-check.sh`.

## Clarifications

### Session 2026-12-04
- Q: Light spec? → A: yes
- Q: May `yad commit --force` pass the 3-file limit for the 8 check files? → A: yes, once, for this story

## Plan

Replace `HEAD` with `${DIFF_TO:-HEAD}` in the two reads, in `checks/` and in the templates. The block with the second
read must be identical in four gates, so all four change. Tests first, in `cli/test-checks.mjs`.

## Tasks

<!-- yad:tasks -->
## T01 — read the links and the Product record from the merged result
**Files:**
- `checks/contract-check.sh`, `checks/lineage-check.sh`, `checks/epic-open.sh`, `checks/reconcile-debt-check.sh`
- the same four in `skills/yad-checks/templates/checks/`
- `cli/test-checks.mjs`
- `cli/test.mjs`

**Done when:** R1–R6 hold, and the tests of R1 and R2 fail on the old scripts.
<!-- /yad:tasks -->
