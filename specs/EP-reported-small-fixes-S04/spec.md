# Spec — EP-reported-small-fixes-S04: doctor warns when the gate-sync job runs an old yadflow

Story: `EP-reported-small-fixes-S04` (epic `EP-reported-small-fixes`), engine repo. Issue: engine #730, which stays open.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

The gate-sync job runs the exact yadflow the Product pins. Before 4.6.0 its scheduled run could commit the same settled
review again and again (#362). Nothing tells the owner that their pin is that old, and the docs name 3.15.3 as safe.

## Requirements

- **R1.** With a verified ledger, a wired gate-sync job and a pin older than 4.6.0, `yad doctor` warns. It names the
  version, the file that pins it, and how to update it.
- **R2.** This holds for both pins: `gate_sync_version` in the Product's settings, and the stamp in
  `.sdlc/cli-version.json`. The settings win, as in the job.
- **R3.** The job accepts a pin of its own major only. The major is read from the job's file, so a Product still on a
  3.x job is warned too.
- **R4.** With a newer pin, no pin, a local ledger or no gate-sync job, it says nothing.
- **R5.** The warning says a `YAD_VERSION` variable on the platform wins, and that yad cannot see it.
- **R6.** The advice that names 3.15.3 names 4.6.0. The history of #163 stays correct.

## Clarifications

### Session 2026-12-04
- Q: Light spec? → A: yes

## Plan

A new check in `cli/doctor.mjs`, with `ciPin` and `olderThan` from `cli/gate.mjs`. `ciPin` takes the major as an option.

## Tasks

<!-- yad:tasks -->
## T01 — warn about an old gate-sync pin, and correct the advice
**Files:**
- `cli/doctor.mjs`
- `cli/gate.mjs`
- `cli/test.mjs`
- `docs/CLI.md`
- `skills/yad-product-bridge/` (`SKILL.md`, `references/bridge.md`, both gate-sync templates)

**Done when:** R1–R6 hold.
<!-- /yad:tasks -->
