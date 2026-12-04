# Spec — EP-reported-small-fixes-S05: scheduled GitLab pipelines skip the docs site

Story: `EP-reported-small-fixes-S05` (epic `EP-reported-small-fixes`), engine repo. Issue: engine #733, which stays open.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

The GitLab `pages` job runs on every pipeline of the default branch. The gate sync is a scheduled pipeline there, every
15 minutes, so the docs site is built and published each time.

## Requirements

- **R1.** The GitLab `pages` job does not run in a scheduled pipeline.
- **R2.** It still runs on a push to the default branch, and in a pipeline started by hand there.
- **R3.** The GitHub workflow is unchanged.
- **R4.** The docs say how a Product that has the old job gets the new one.

## Non-goals

- Skipping or batching gate syncs where nothing changed.

## Clarifications

### Session 2026-12-04
- Q: Light spec? → A: yes

## Plan

A first rule, `when: never` for a schedule, before the default-branch rule: GitLab uses the first rule that matches.

## Tasks

<!-- yad:tasks -->
## T01 — keep the pages job out of scheduled pipelines
**Files:**
- `cli/docs.mjs`
- `cli/test.mjs`
- `skills/yad-docs-sync/SKILL.md`

**Done when:** R1–R4 hold, and the test fails on today's job.
<!-- /yad:tasks -->
