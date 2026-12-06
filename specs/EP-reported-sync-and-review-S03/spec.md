# Spec — EP-reported-sync-and-review-S03: flag self-approved ships, beside ships with no review

Issue: engine #732. Mode: light.

## Problem

A ship record (one per merged task PR/MR) keeps who approved it (`engineer_review`) but not who wrote it. So
nothing can tell when the author approved their own PR/MR. GitHub refuses that approval; GitLab allows it
unless a project setting forbids it. A team lead wants to see both gaps: ships with no recorded review, and
ships approved by their own author.

## Requirements

- **R1.** A ship read from the platform records the PR/MR's author as `author` (the login). GitHub: `author`
  is added to the `gh pr view` field list `readMergedPr` already asks for. GitLab: the merge request answer
  already holds `author.username`. No extra platform call on either. When the platform gives no author, the
  field is left out (never `null`), so an old record and a new unknown one look the same.
- **R2.** One pure classifier over a ship, in `cli/ledger.mjs` beside `readShips`, says how it was reviewed:
  `none` (no approver), `self` (an approver is the author, compared case-insensitively), `reviewed`, or
  `unknown-author` (approvers, but no author recorded). A `retroactive` ship is not classified. The verdict
  is derived on every read, never stored, because `yad review reconcile` replaces `engineer_review` later.
- **R3.** A `self` item also carries how many other people approved it, so a reader sees whether a second
  person reviewed too.
- **R4.** `yad usage` lists self-approved ships beside the ships with no recorded review (a new
  `selfApproved` list next to `hygiene`, which keeps its shape), and gives the count of reviewed ships whose
  author is not known. In the page, the Markdown and the JSON; the window applies.
- **R5.** `yad status` gives each listed epic's counts (`ships: { noReview, selfApproved, authorUnknown }` in
  `--json`) and adds them to the epic's line when not zero. On a solo Product the no-review count is left off
  the line (nobody else can review, so every ship has none), and the self-approved count stays.
- **R6.** `yad review reconcile` keeps a ship's `author` when it re-stamps the reviews.

## Clarifications

- "Approvers include the author" counts as self-approved even when another person approved too (the story's
  rule); R3 shows the others.
- A ship recorded by hand (`--approver`, no platform) has no author, so it is `unknown-author` when it has an
  approver. No new flag is added.
- `yad status` shows open epics only, as today; the full history is in `yad usage`.
- GitHub never lets an author approve their own PR, so `self` is expected on GitLab only. It is computed the
  same way everywhere.

## Plan

T01 records the author; T02 adds the classifier and the `yad usage` list; T03 adds the `yad status` counts and
the docs.

<!-- yad:tasks -->
## T01 — Record the PR/MR author on each ship

**Files:** `cli/build.mjs`, `cli/test-build.mjs`, `cli/test.mjs`, `skills/yad-engineer-review/references/ship-and-record.md`

**Done when:** R1 and R6 hold, with tests for GitHub, GitLab, no author, and reconcile keeping it.

## T02 — Classify ships and list self-approved ones in `yad usage`

**Files:** `cli/ledger.mjs`, `cli/usage.mjs`, `cli/test.mjs`

**Done when:** R2–R4 hold, with tests.

## T03 — Show the counts in `yad status`

**Files:** `cli/status.mjs`, `cli/test-standup.mjs`, `docs/CLI.md`

**Done when:** R5 holds, with tests, and the docs name the new fields.
<!-- /yad:tasks -->
