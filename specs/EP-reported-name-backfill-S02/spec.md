# Spec — EP-reported-name-backfill-S02: backfill-check reads src/ in the tree the PR makes (#783)

## Problem

`backfill-check.sh` builds the merge of the branch into its base (`DIFF_TO`) to list what the PR changes, but it
reads the tree it checks for symlinks, submodules and second spellings under `src/` (`head_tree`) from `HEAD`.
A link the base gained after the branch split off is in the merge, not at the branch tip, so a PR that edits
only the link's target passes.

## Requirements

- **R1.** `head_tree` is read from `"${DIFF_TO:-HEAD}"`. On a git older than 2.38 `DIFF_TO` is `HEAD`, as today.
- **R2.** The line keeps the word `HEAD`, so `yad doctor`'s `checks:backfill-blind` still calls this copy current.
- **R3.** The failure message for an unreadable tree names "the tree this PR makes", not HEAD.

## Tests (`cli/test-checks.mjs`, `cli/test.mjs`)

New: the base gains `src/billing -> ../lib/billing` after the branch split off; the branch edits only
`lib/billing/pay.js`. The gate fails and names the link. Fails today: `PASS [backfill]: no src/<feature> changes`.
Updated: the fake-git case for an unreadable tree (it now fails every `ls-tree` but the base's), and the two
tests that quote the `ls-tree` line.

<!-- yad:tasks -->
- [ ] T01: read the src/ tree from DIFF_TO in backfill-check (`backfill-check.sh`, `cli/test-checks.mjs`, `cli/test.mjs`)
<!-- /yad:tasks -->
