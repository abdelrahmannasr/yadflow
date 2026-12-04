# Spec — EP-reported-early-ship-S01: a story is never marked shipped while a task is unmerged

Story: `EP-reported-early-ship-S01` (epic `EP-reported-early-ship`), engine repo. Issue: engine #718.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

`buildDone` in `cli/build.mjs` marks a story `shipped`. `yad build done` and `yad build sync` both use it. It
asks whether every task in the story's task list, on the default branch, has a ship. Four cases pass that
question while work is left:

1. A task's own PR/MR is open, but one commit naming the task merged in another PR/MR, so it has a ship.
2. A task is listed only on an open PR/MR's branch, so the default branch does not owe it yet.
3. `parseTaskIds` skips a table row and a numbered checkbox, so those tasks are not owed.
4. `planDone` lets a retroactive ship for one numbered task cover every task in the repo.

## Requirements

- **R1.** When every other check of `buildDone` passed, it reads the open PRs/MRs of each repo the story owes.
  If the branch of one names a task of this story, it refuses, writes nothing, and names the repo, the task
  and the PR/MR. The hint says to merge or close it. `buildSync` lists that refusal in `notDone`.
- **R2.** A follow-up branch (`…-T01-followup-…`) does not count when that task has a ship in that repo.
  With no ship there, it counts.
- **R3.** Another story's PR/MR, and one in a repo whose lane is skipped, do not count.
- **R4.** A repo whose open PRs/MRs cannot be read gives a warning with the repo and the reason, and the command
  goes on. So does a list longer than one page, after the PRs/MRs that were read are checked.
- **R5.** A story that is already `shipped` is not checked again: the command would not mark anything.
- **R6.** `parseTaskIds` also reads a task in the first cell of a table row (`| T03 | … |`, with or without bold
  or a checkbox), and a numbered checkbox (`1. [ ] T03`). Every other line reads as before.
- **R7.** In `planDone`, a retroactive ship covers the whole repo unless its task is a numbered one (`T01`).
  A numbered one covers only that task.
- **R8.** `buildSync` asks `buildDone` about a story with a skipped lane once each repo it still owes has a ship.
  Without this, such a story is never asked again after the open PR/MR merges, because `yad reconcile check`
  wants work in every repo it declares.
- **R9.** `docs/CLI.md` says this in the `yad build done` and `yad build sync` rows.

## Non-goals

- A task listed only on an unmerged branch with no open PR/MR.
- Stories already marked shipped, `yad build ship`, and what `yad reconcile check` suggests.

## Clarifications

### Session 2026-12-04
- Q: Light spec — one `spec.md` holding the spec, the plan and the tasks? → A: yes
- Q: Does a retroactive ship for one task still cover the repo? → A: no, only that task; `task: retro` still covers it (agreed 2026-12-03)

## Plan

- `parseTaskIds`: a wider pattern. `planDone`: split the retroactive rule by the ship's task.
- A new helper in `cli/build.mjs` reads the open PRs/MRs with `prTarget` and `listPrs` (`cli/pr-list.mjs`), which
  already say why a repo was not read. `buildDone` calls it last, before its first write, so a refusal for any
  other reason makes no network call. `buildDone` takes `runner` and `env`, and `buildSync` passes its own.
- Tests first, in `cli/test-build.mjs`: the pure functions, then `buildDone` and `buildSync` on real git repos with
  a stand-in for `gh`.

## Tasks

<!-- yad:tasks -->
## T01 — refuse to mark a story shipped while one of its tasks is unmerged
**Files:**
- `cli/build.mjs`
- `cli/test-build.mjs`
- `docs/CLI.md`

**Done when:** R1–R9 hold, and the test of each of the four cases fails without its part of the change.
<!-- /yad:tasks -->
