# Spec — EP-reported-linked-clone-S01: the planner follows a link at a repo's root

Story: `EP-reported-linked-clone-S01` (epic `EP-reported-linked-clone`), engine repo. Issue: engine #745.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

`judgeRepo` accepts, on purpose, a repo path that is a link in the workspace folder to its clone. The planner's
`assertRootIsDirectory` reads the root without following links, calls it "not a directory", and throws, so
`yad check`, `yad update` and `yad ci check` stop for the whole project.

## Requirements

- **R1.** The planner follows a link at the root itself to a folder, on all three of its paths in.
- **R2.** It refuses a root that is a file, a link to a file, a link that leads nowhere, or a link loop, with
  "not a directory", and makes nothing through a link that leads nowhere.
- **R3.** With such a repo, `yad check`, `yad check --fix`, `yad update --dry-run` and `yad ci check` run and act
  on it; `--fix` writes into the clone and a second `check` calls it up to date.
- **R4.** A link deeper in the repo is still refused, and nothing is written where it points.
- **R5.** `yad doctor`'s include check (#731) reads such a repo.
- **R6.** A link in the workspace folder to the Product is the Product itself (as a path of `.`), never a
  separate code repo.

## Clarifications

### Session 2026-12-05
- Q: Light spec? → A: yes
- Tried on a copy before the epic: R3 and R4 held with only the root check changed.

## Plan

In `cli/plan.mjs`, `assertRootIsDirectory` follows a link at the root with `statSync`; a failed follow throws.
In `cli/workspace.mjs`, `judgeRepo` also matches the Product by real path (`samePath`).

## Tasks

<!-- yad:tasks -->
## T01 — follow a link at the planner's root
**Files:**
- `cli/plan.mjs`
- `cli/test.mjs`
- `cli/test-ci-check.mjs`
- `cli/workspace.mjs`
- `cli/ci-check.mjs` (a comment)

**Done when:** R1–R6 hold.
<!-- /yad:tasks -->
