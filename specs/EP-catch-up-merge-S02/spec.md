# Spec — EP-catch-up-merge-S02: verified-commits, commit-message and the push guard honour the record

Issue: engine #737. Mode: light. Builds on S01 (the record and its shared reader, PR #763).

## Problem

A catch-up merge brings an old branch's unsigned commits, with subjects that do not follow Conventional
Commits, into the main branch. `verified-commits` and `commit-message` fail on each of them, on the pull
request and again on the push to the main branch (the push guard). The record names the history a person
accepted, so these two gates should pass the commits it covers.

## Requirements

- **R1.** `verified-commits` passes a covered commit before it asks the platform anything, with
  `PASS [verified-commits]: <sha> — covered by the catch-up record (<file> on <base>)`.
- **R2.** `commit-message` passes a covered commit's subject and trailer order the same way. Only on the
  `code` profile: the Product's own `commit-message` (`--profile product`) never reads the record, as it
  never honours `YAD_PROMOTE_FROM`.
- **R3.** The merge commit that lands the old branch is not behind the tip, so it is checked as today: it
  passes unsigned only when it adds no content of its own (#433). A hand-edited merge still fails.
- **R4.** A commit that is not behind the tip, such as one added to the old branch after the record, fails
  exactly as before.
- **R5.** The push guard needs no change of its own: it runs these two gates with the commit before the
  push as the base, and that commit holds the record. A test runs the gates that way.
- **R6.** The PASS line names the commit by its first 12 characters, without a git call per commit, so a
  catch-up of thousands of commits stays quick.

## Plan

One task: both gates, both copies, and the tests.

<!-- yad:tasks -->
## T01 — verified-commits and commit-message pass covered commits

**Files:** `checks/verified-commits.sh`, `checks/commit-message.sh`, their template copies, `cli/test-checks.mjs`

**Done when:** R1–R6 hold, with tests on the catch-up fixture: the pull request, the push to the main branch, a later commit, a hand-edited merge, and the Product profile.
<!-- /yad:tasks -->
