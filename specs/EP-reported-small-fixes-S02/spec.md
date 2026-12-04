# Spec — EP-reported-small-fixes-S02: a failed catch-up merge says what you can do

Story: `EP-reported-small-fixes-S02` (epic `EP-reported-small-fixes`), engine repo. Issue: engine #737, which stays open.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

A team that moves to one main branch merges its old long-lived branch once. That merge fails `spec-link`,
`verified-commits` and `contract-check`, and nothing says which way through exists today.

## Requirements

- **R1.** `docs/GATES.md` has one section on a one-time catch-up merge. For each check that can fail, it names the option
  that works today, or says there is none.
- **R2.** It covers `YAD_PROMOTE_FROM`, `.sdlc/gate-exempt` and landing the old branch as one new signed commit.
- **R3.** Each claim is held by a test that runs the real gates.
- **R4.** When one of the three gates fails and the range holds commits from a merged branch, it points to that section.
  It never suggests a false trailer. A merge the platform makes to test a PR/MR does not count.
- **R5.** No gate passes or fails differently than before.

## Non-goals

- A new way through a check. Neither exemption is extended to signatures.

## Clarifications

### Session 2026-12-04
- Q: Light spec? → A: yes

## Plan

One small function, the same in the three gates, prints the pointer after a FAIL. The exit codes do not change.

## Tasks

<!-- yad:tasks -->
## T01 — document today's options, and point to them
**Files:**
- `checks/spec-link.sh`, `checks/verified-commits.sh`, `checks/contract-check.sh`
- the same three in `skills/yad-checks/templates/checks/`
- `cli/test-checks.mjs`
- `docs/GATES.md`, `docs/branch-protection.md`

**Done when:** R1–R5 hold.
<!-- /yad:tasks -->
