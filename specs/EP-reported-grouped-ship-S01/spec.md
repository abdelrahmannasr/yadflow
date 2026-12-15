# Spec — EP-reported-grouped-ship-S01: ship the branch's own task from a squash-merged grouped PR

## Problem

A grouped PR carries several tasks of one story, one `Task:` line per commit. A squash merge keeps the whole
message, so the squash commit's last `Task:` line names the last task. For the task the PR's branch is named
after, `checkCommit` compares only that line and refuses. The other tasks are checked against the PR's
commits and ship. Seen on engine PR #811.

## Requirements

- **R1.** `checkCommit` takes `group` as a list, `'range'`, or a function, and resolves it only when the
  merge commit does not name the task.
- **R2.** For `carries: 'this'`, `buildShip` and the `build merged` read pass a function that reads the PR's
  commits (`prTasks`), giving `null` when they cannot all be read. So the check is as strict as before when
  the read fails, and an ordinary ship makes no extra call.
- **R3.** A test reproduces #811 and fails on the code before the fix.

<!-- yad:tasks -->
## T01 — read the PR's commits for the branch's own task when the squash names another

**Files:** `cli/build.mjs`, `cli/test-build.mjs`, `specs/EP-reported-grouped-ship-S01/spec.md`

**Done when:** the #811 test passes (and fails before the fix), the unread case is still refused, and
`npm run lint` and `npm test` pass.
<!-- /yad:tasks -->
