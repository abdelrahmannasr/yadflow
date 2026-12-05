# Spec — EP-reported-doctor-trunk-S03: `yad repo branch` changes a repo's recorded default branch

Story: `EP-reported-doctor-trunk-S03` (epic `EP-reported-doctor-trunk`), engine repo. Issue: engine #738.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

Each code repo's default branch is recorded as `default_branch` in the Product's `.sdlc/repos.json`. It is the base of
the repo's task PRs/MRs and the branch `yad repo sync` switches to. `yad setup --add-repo` skips a registered repo, so
a team that moves its trunk must edit that file by hand.

## Requirements

- **R1.** `yad repo branch <name>` shows the recorded branch, or says none is recorded and which branch yad uses.
- **R2.** `yad repo branch <name> <branch>` writes `default_branch` for that repo, and nothing else.
- **R3.** Refused, writing nothing: an unknown repo, two entries of that name, a branch name git does not accept (or
  one starting with `-` or `+`), a `.sdlc` that is a link, `--push`, an extra word.
- **R4.** A branch the clone's `origin` does not have, as last fetched, is warned about and written. No network call.
- **R5.** After a change it lists the person's steps: commit the file, `yad repo sync`, the platform's default branch and
  its protection, `YAD_TRUNK`, CodeRabbit's `reviews.base_branches`.
- **R6.** The next `yad open-pr` in that repo uses the new branch as the base.
- **R7.** `--json` returns `previous`, `default_branch` and `changed`.
- **R8.** Listed in `yad help`, `docs/CLI.md`, the docs site, the agent rules (`local-write`, like `repo preview`), the
  activity hook's command list, and the generated guide.

## Clarifications

### Session 2026-12-05
- Q: Light spec? → A: yes
- The hook copy in this repo's own `checks/` is the engine's install, already behind the template; `yad update`
  refreshes it, so only the template changes.

## Plan

`branchAction` in `cli/repo.mjs`, modelled on `previewAction`, with the branch test `defaultBranch` already makes.

## Tasks

<!-- yad:tasks -->
## T01 — the command
**Files:**
- `cli/repo.mjs`
- `bin/yad.mjs`
- `cli/test-preview.mjs`

**Done when:** R1–R7 hold.

## T02 — the agent rules and the hook's list
**Files:**
- `cli/agent-rules.mjs`
- `skills/yad-checks/templates/hooks/yad-activity.mjs`
- `skills/yad-guide/SKILL.md` (generated)

**Done when:** R8 holds for the rules, the hook and the guide.

## T03 — the docs
**Files:**
- `docs/CLI.md`
- `docs/sdlc-site/src/components/DocSections/CliReferenceSection.tsx`
- `skills/yad-connect-repos/SKILL.md`

**Done when:** R8 holds for the docs.
<!-- /yad:tasks -->
