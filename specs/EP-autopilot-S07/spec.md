# Spec — EP-autopilot-S07: the stop switch

## Problem

The owner needs one switch that halts Autopilot at once in every session of this project clone, and that
only the owner can turn off again. Today the only switch is the committed kill switch (`yad kill`), which
reaches other worktrees only after a commit and a pull. Nothing stops an agent from clearing a stop either.

## Requirements

- **R1. The stop file.** `cli/auto/lock.mjs` exports `stopFilePath(root)` → `<git common dir>/yad-autopilot-stop`
  (absolute), or null when `root` is not in a git repo. The common dir is the folder that already holds
  `yad-activity.jsonl`, shared by every worktree of the clone (architecture D1). No variable or flag moves it
  (D9): the git call runs with `GIT_DIR`, `GIT_COMMON_DIR` and `GIT_WORK_TREE` removed from its environment.
  A git submodule has its own git folder, so it has its own stop file and is stopped on its own (per clone).
- **R2. Reading it.** `stopState(root)` → `{ stopped, source, reason, date, path }`:
  - the stop file wins when it is on: `source: 'file'`, its `reason` and `date`;
  - else the committed kill switch, read with `killSwitchOn(loadAutomation(root))` (not re-implemented):
    `source: 'kill'`, the kill record's `reason` and `date`;
  - else `stopped: false`, `source: null`.
  - A stop file that is a plain file holding `{ "on": false }` is off. Any other stop file that exists (bad
    JSON, not an object, `on` not a boolean, a folder or a link) reads as **on**, with the reason
    `the stop file could not be read`: of the two ways to be wrong about a safety switch, stopped is the safe
    one (the same rule as `killSwitchOn`).
- **R3. `autopilotStopped(root)`** → `stopState(root).stopped`. Exported for `choose` (S05), `notify.mjs` (S08)
  and the runner (next epic); this story calls it only from `yad auto stop`.
- **R4. The stopped line.** `stoppedLine(state)` →
  `! Autopilot is stopped on this clone (<reason>, <date>). Classic can still be chosen.` For the kill switch
  the parenthesis starts `the committed kill switch: `. A missing reason reads `no reason given`; a missing
  date drops `, <date>`.
- **R5. `yad auto stop [--reason <text>]`** (local-write, works with the lock off): writes the stop file
  `{ on: true, reason, date }` (`reason` the text or null, `date` today as `YYYY-MM-DD`, as `yad kill` writes
  it). The write goes through a new file and a rename, so a link in the file's place is replaced, never
  written through. Answers `stopped: true`, `path`; the terminal shows R4's line and the path. Outside a git
  repo it refuses (no code), naming why.
- **R6. `yad auto stop --clear`** (human-only): needs the lock on, like every action but plain `stop`
  (TC-02); with any part off it refuses `YAD-AUTO-LOCKED`. It removes the stop file and answers
  `stopped`, `path`. `stopped` is the true state after the clear: false, unless the committed kill switch is
  still on, in which case the answer says so (`source: 'kill'`, the stopped line) — see Open points.
- **R7. A refusal helper for later stories.** `cli/auto.mjs` exports `refuseStopped(state, json)`: code
  `YAD-AUTO-STOPPED`, message the R4 line without the `! `, hint naming who clears it (`yad auto stop --clear`,
  the person's; or `yad unkill` for the kill switch), plus `stopped: true`, `source`, `reason`, `date`.
- **R8. The guard, always** (lock on or off, in a run or not), in `partVerdict` of `cli/agent-guard.mjs`, as
  S01's token checks: a part that writes, moves, links or removes a file whose last path part is
  `yad-autopilot-stop` (the same writer programs), a redirect into it (the part reader's `writes` and the
  whole-line check), an interpreter one-liner that names it, a `find` that names it (or a glob matching it) with
  `-delete`, `-exec`, `-execdir`, `-ok` or `-okdir`, and `xargs` handed a writer on a line that names it, are
  refused with a message of its own. Names, globs and redirects compare without case, because the default macOS
  file system (APFS) finds `YAD-AUTOPILOT-STOP` as the stop file; S01's token checks compare the same way. Reads
  (`cat`, `test -e`, `ls`) and text that only names it (a commit message) pass. `yad auto stop --clear` is
  already refused by its human-only class (S01).
  - **Out of scope** (a guard reads text, not what a program does): a name built at run time, such as
    `node -e` with the name split into parts, or `S=stop; rm .git/yad-autopilot-$S`; and a delete of the whole
    git folder.
- **R9. `yad unkill` only inside a run.** A run is the lock on **and** `YAD_AUTOPILOT_RUN` set, both read from
  the hook process's own environment and the Product found from the hook's project folder, never from the
  command line. `lock.mjs` exports `inRun(root, env, home)`. `cli/hook.mjs` works it out (only when the marker
  is set: the environment decides, never the text, so `yad un""kill` is judged the same) and passes it to the
  guard worker; the guard refuses `yad unkill` when it is set. Outside a
  run `yad unkill` is judged as today.
- **R10. The file-edit hook** (`autopilotEditVerdict`) refuses an agent's Write, Edit or MultiEdit of a file
  named `yad-autopilot-stop`, wherever it is.
- **R11. Classic is unchanged.** `killSwitchOn` is not changed; no classic module names the stop file or
  imports `autopilotStopped`/`stopState`; a classic answer is byte for byte the same with a stop file present.

## Open points

1. **`stop --clear` with the lock off.** The story is silent; TC-02 says it refuses `YAD-AUTO-LOCKED`. This
   spec follows TC-02 (R6). The owner can always remove the file by hand.
2. **`--clear` while the committed kill switch is on.** The contract row says `stopped: false`. This spec
   answers the true state (still stopped, naming the kill switch), so the answer never says "not stopped"
   while Autopilot is stopped. When only the stop file was on, the answer is `stopped: false`, as the row says.
3. **AC 4 / TC-45** (`choose` refuses; `plan`, `status`, `calibrate` and classic answer with
   `stopped: true`; notices held back): those commands are built by S04, S05 and S08. This story gives them
   `autopilotStopped`, `stopState`, `stoppedLine` and `refuseStopped`, and tests those; the end-to-end TC-45
   and the notice part of TC-54 belong to the stories that build the commands.

## Tests (`cli/test-auto-stop.mjs`, new; isolated `HOME`; TC-43 to TC-47)

- `stopState`/`autopilotStopped`: file on; kill on, no file; both; neither; `{on:false}`; bad JSON, a folder,
  a link; `GIT_DIR`/`GIT_COMMON_DIR` set elsewhere change nothing (TC-44).
- `yad auto stop` through the real `bin/yad.mjs`: in worktree A with the lock off → the file in the common
  dir with `{on, reason, date}`; worktree B reports stopped; a second clone does not (TC-43). `--clear`:
  locked → `YAD-AUTO-LOCKED`; lock on → removed, `stopped: false`; with the kill switch on → still stopped.
- `stoppedLine` and `refuseStopped` texts (AC 3, part of TC-45).
- Guard: `rm`, `mv`, `cp`, `touch`, `>`, `tee`, a one-liner, `rm "$(git rev-parse --git-common-dir)/yad-autopilot-stop"`,
  `.git/…` and a relative path are refused, lock on or off and in a run or not; reads pass; `yad auto stop --clear`
  refused; `yad unkill` refused only in a run (TC-46).
- Hook: `inRun` from the environment; the worker gets it; Write/Edit of the stop file refused.
- Classic: `killSwitchOn` false with a stop file present; `yad status --json` the same with and without the
  file; a source scan (TC-47).

<!-- yad:tasks -->
## T01 — read the stop switch

**Files:** `cli/auto/lock.mjs`, `cli/test-auto-stop.mjs`, `package.json`

**Done when:** R1–R4, `inRun` (R9) and R11's unit and scan parts hold, their tests pass, and
`cli/test-auto-stop.mjs` runs in `npm test` and the coverage script.

## T02 — `yad auto stop` and `--clear`

**Files:** `cli/auto.mjs`, `cli/test-auto.mjs`, `cli/test-auto-stop.mjs`

**Done when:** R5–R7 hold through `runAuto`, S01's "stop is not built" assertion is replaced, and the tests pass.

## T03 — wire `--reason` and `--clear` into the CLI

**Files:** `bin/yad.mjs`, `cli/test-auto-stop.mjs`

**Done when:** TC-43 and the `--clear` cases pass through the real `bin/yad.mjs`, and R11's
classic-output check passes.

## T04 — the guard protects the stop file and `yad unkill` in a run

**Files:** `cli/agent-guard.mjs`, `cli/test-auto-stop.mjs`

**Done when:** R8 and the guard half of R9 hold and TC-46's tests pass.

## T05 — the hook passes the run state and protects the file from edits

**Files:** `cli/hook.mjs`, `cli/agent-guard-worker.mjs`, `cli/test-auto-stop.mjs`

**Done when:** R9's hook half and R10 hold, their tests pass, and the full suite passes.
<!-- /yad:tasks -->
