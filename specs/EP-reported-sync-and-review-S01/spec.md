# Spec — EP-reported-sync-and-review-S01: the scheduled gate sync skips when nothing changed

Story: `EP-reported-sync-and-review-S01` (epic `EP-reported-sync-and-review`), engine repo. Issue: engine #733.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

Every 15 minutes the scheduled gate sync runs one `yad gate ci` per review PR/MR merged in the last 7 days, even
when nothing changed. Nothing remembers the last run.

## Requirements

- **R1.** The scheduled run builds a fingerprint from the hour (UTC), the yadflow version it runs, the trunk's
  commit, and the merged list
  it already fetches (number, branch, last update), in any order.
- **R2.** When a full run that succeeded already had that fingerprint, the per-PR/MR runs are skipped, and the log
  says so.
- **R3.** The hour makes the first run of each hour a full one (so also at least one a day): a review a run left
  held after a passing platform hiccup (its `gate ci` exits 0), or an act that does not move a PR's update time,
  waits an hour at most.
- **R4.** A newly merged or updated review, or a new trunk commit, changes the fingerprint.
- **R5.** A failed listing gives no skip and a red run; a failed sync marks nothing, so the next run tries again.
- **R6.** The fingerprint is kept in the CI cache, never committed; on GitHub only a lookup (no download), on GitLab
  a cache per branch. The merge-triggered sync is unchanged.

## Clarifications

### Session 2026-12-06
- Q: Light spec? → A: yes
- Q: A day or an hour? → A: an hour. Review: a held gate exits 0, so a day could strand a merged review for up to
  23 hours, where the job used to retry it 15 minutes later. An hour still skips about three runs in four.
- Q: Where is the fingerprint kept? → A: the CI cache (`actions/cache/restore` + `save` on GitHub, a second `cache:`
  entry on GitLab). A file in the repo would need a commit per run.

## Plan

GitHub: split the reconcile step into list (fingerprint) → cache lookup → per-PR sync (skipped on a hit) → save
(only after success). GitLab: a second cache for `.yad-gate-sync/`; the sweep compares and writes `seen`.

## Tasks

<!-- yad:tasks -->
## T01 — skip the scheduled sync when nothing changed
**Files:**
- `skills/yad-product-bridge/templates/github/yad-gate-sync.yml`
- `skills/yad-product-bridge/templates/gitlab/yad-gate-sync.gitlab-ci.yml`
- `cli/test-checks.mjs`
- `skills/yad-product-bridge/references/bridge.md`
- `.github/workflows/action-pins.yml` (the two new actions, for Dependabot)

**Done when:** R1–R6 hold.
<!-- /yad:tasks -->
