# Spec — EP-reported-doctor-trunk-S01: doctor and check warn when GitLab's CI file leaves out yad's jobs

Story: `EP-reported-doctor-trunk-S01` (epic `EP-reported-doctor-trunk`), engine repo. Issue: engine #731.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

On GitLab, yad's jobs live in fragments under `.gitlab/ci/`. GitLab runs them only when the root CI file includes
them. Only `yad ci check` tests that. `yad doctor` and `yad check` report the CI as fine when the fragments exist.

## Requirements

- **R1.** For each GitLab repo cloned here (and a Product whose CI yad wires), when the root `.gitlab-ci.yml` leaves
  out one or more of yad's fragments that are on disk, `yad doctor` warns (`ci-include`), naming the repo, the
  fragments and the lines to add.
- **R2.** `yad check` prints the same warning and lines.
- **R3.** With no `.gitlab-ci.yml`, both say GitLab runs none of yad's jobs, and how to create it.
- **R4.** An include yad cannot read (two `include:` keys, flow style, an item under its own `rules:`) is "not known":
  in doctor an `ok` line with its hint shown, never a warning.
- **R5.** No platform call: both assume GitLab reads `.gitlab-ci.yml`, and say so. `yad ci check` keeps asking GitLab.
- **R6.** All included, a GitHub repo, or a repo not cloned here: nothing new.
- **R7.** `yad ci check`'s findings do not change.

## Clarifications

### Session 2026-12-05
- Q: Light spec? → A: yes

## Plan

In `cli/ci-check.mjs`, move the include test out of `filesRow` into `includeFinding(dir, fragments, ciPath)`, and add
`ciIncludeFindings(root)`, which runs it for every GitLab target with `ciPath` `''`. `yad doctor` calls it from a new
`ciIncludeChecks` in `cli/doctor.mjs`; `yad check` calls it in `cli/reconcile.mjs`.

## Tasks

<!-- yad:tasks -->
## T01 — one include test for ci check, doctor and check
**Files:**
- `cli/ci-check.mjs`
- `cli/doctor.mjs`
- `cli/reconcile.mjs`
- `cli/test-ci-check.mjs`

**Done when:** R1–R7 hold.
<!-- /yad:tasks -->
