# Spec — EP-autopilot-run-S01: counting that fails closed

Story: `EP-autopilot-run-S01` (epic `EP-autopilot-run`), engine repo. Contract: `sha256:4f5c3dc7…`, Events
("Counting" and the run-log records). Test cases TC-01 to TC-07.

## Problem

The Autopilot usage check decides whether a run may go on. Today four of its paths answer "nothing fired" when
they cannot read their input, so a run would go on as if all were well:

| Today | Where | What goes wrong |
|---|---|---|
| No plan, or no chosen scenario: `checkUsage` returns a `reason` and writes nothing | `cli/auto/notify.mjs:106-108` | no stop (F1) |
| A planned cost or time that is not a whole number is "not judged" | `cli/auto/stops.mjs:275` | W1, W2 and S6 never fire (F2) |
| A step whose usage could not be read adds 0 | `cli/auto/stops.mjs:360-370` | the totals are too low (F3) |
| A W or S6/S7 rule fires once per goal, forever | `cli/auto/notify.mjs:118` | after a resume it never fires again (F4) |
| A run-log line that is not JSON is skipped | `cli/auto/record.mjs:92-101` | a broken record is silently lost |

Also, `runTotals` reads only `step` records and keys a lane as `<story>/<step>`. The contract counts `review`
usage and lost sessions, and keys a lane as `<story>/<repo>`.

This story changes the counting only. No session starts. The `step`, `review`, `session` and `resume` records are
written by the tests straight into the run-log file: `appendRunLog` learns to write them in S04.

## Requirements

Each test names, in its title, its test case (`TC-0n`) and, where it has one, the fix (`F1`–`F4`). Expected values
come from the contract text, not from the code's own constants.

- **R1 — whole numbers only (F2, TC-02).** The usage comparison has three answers: reached, not reached, and
  *cannot be read*. A measured or planned value that is not a whole number ≥ 0, or a planned value of 0, cannot be
  read. W1, W2 and S6 fire when the value is reached **or** cannot be read. The trigger then says which value
  cannot be read (for example `the planned cost cannot be read`). W3 is unchanged: a missing window reading stays
  "no reading", because the sampler is optional (`notify.mjs:96`).
- **R2 — the new ceiling (F4, TC-06).** `usageRules` takes an optional `ceiling: {costMicroUsd, timeMin}`. When it
  is given, S6 fires at 1× the ceiling instead of 2× the plan. The trigger says `cost at the new ceiling` or
  `time at the new ceiling`.
- **R3 — S7 by lane (TC-05).** A lane is `<story>/<repo>`, from the `step` record's `story` and `repo`. S7 fires
  when one lane has two `step` records with `halted: true` after the last `resume` record (R8). Two halts in one
  story but two repos do not fire. Counting halts only since the last resume keeps S7 from firing again at the
  first check after the owner resumes, with no new halt.
- **R4 — the totals (F3, TC-03, TC-04).** `runTotals(records, { budgetOf })` returns
  `{ costMicroUsd, timeMin, halts, unreadable }`. `budgetOf(unit)` gives a unit's `{costMicroUsd, timeMin}`
  budget, or null. Cost and time sum over the whole goal; `halts` counts only the `step` records after the last
  `resume` record in `records` (R3).
  - A `step` adds its `usage.costMicroUsd` and `elapsedMin`. When `usage.read` is false, the contract says the
    runner already wrote the unit's full budget in `costMicroUsd`; `runTotals` adds the larger of that number and
    `budgetOf(unit).costMicroUsd`, and needs only one of them to be a whole number.
  - A `review` adds its `usage.costMicroUsd` the same way. A review record has no time.
  - A `session` record with no later `step` **or `review`** record of the same `unit` adds the unit's full cost and
    time budget. This counts a session lost in a crash, and also a session that is still running (for example the
    one the guard is stopping). For a "so far" total that is the cautious reading: the running session may spend
    up to its budget.
  - `unreadable` lists, sorted and without repeats, each entry whose number cannot be known: the unit id, or
    `line <n>` (the record's 1-based place in `records`) when the record has no valid unit id
    (`<story-id>/<repo>/<step>`). An entry goes in when a needed cost or time is not a whole number and no budget
    gives one, or a lost session has no budget. A unit id is needed only then, so a readable `step` with no unit
    still counts. A `step` with `halted: true` but no `story` or `repo` also goes in.
- **R5 — the run log is read in full (TC-07).** A new `readRunLogFull(root, goalId)` returns
  `{ exists, records, unreadable }`. `exists` is false only when the file is not found (`ENOENT`). A log that is
  there but cannot be read (a folder, a link outside the Product, no permission) gives `exists: true`,
  `records: []` and `unreadable: ["file"]`. Otherwise `unreadable` lists the 1-based line numbers of the lines that
  are not a JSON object. Blank lines are not counted. `readRunLog` becomes
  `readRunLogFull(…).records`, with its comment saying it is for display only: it drops unreadable lines, so
  nothing that counts may use it.
- **R6 — no plan is a stop (F1, TC-01).** When `checkUsage` has no plan or no chosen scenario, it fires **S8**
  with the trigger `no plan` or `no scenario chosen`, and still returns `reason`. A goal id that is not valid has
  no run log to write to: `checkUsage` writes nothing and returns `stopped: true` with `reason: "bad goal id"`.
- **R7 — what cannot be read is a stop (TC-03, TC-07).** `checkUsage` fires **S8** when the run log has an
  unreadable line (trigger `the run log has unreadable lines: 3, 7`), or when the totals list an `unreadable` unit
  (trigger `usage cannot be read: <entries>`). A trigger lists at most the first 10 lines or entries, then `…`, so it
  stays under the 200-character cut (`record.mjs:135`). Neither case is skipped as "nothing fired". `checkUsage` and
  `fireStop` both take the `budgetOf` option and pass it to `runTotals`; with no `budgetOf`, every unit's budget is
  unknown. When the log or the totals have anything unreadable, `fireStop` writes `costSoFar` and `timeSoFar` as
  `"not available"`, not a sum that is too low. The other rules (W1–W3, S6, S7) still run after an S8, on what
  could be read.
- **R7b — the answer says stopped.** `checkUsage` returns `stopped: true` when any stop rule fired now **or** was
  already fired since the last resume (it is in `skipped`). So a second call never looks like "go on".
- **R8 — since the last resume (F4, TC-06).** For W1–W3, S6, S7, and the S8 stops of R6 and R7, "already fired"
  counts only `warning` and `stop` records after the last `resume` record in the run log. For S8, a stop counts
  as already fired only when its stored trigger is the same, so a new reason still stops the run. The newest `resume`
  record whose `ceiling` has a whole-number `costMicroUsd` and `timeMin` sets the `ceiling` for R2. A `ceiling`
  that is not readable is ignored, so the 2× stays (the stricter limit).
- **R9.** Every engine test passes; `npm run lint` is clean; no new dependency; `stops.mjs` still imports nothing.

## Decisions to check

These are the readings this spec takes where the story leaves a choice. Say if one should change.

1. **The S8 reason word lives in the trigger for now.** The contract's `reason` field on a stop
   (`usage-unreadable`, `log-unreadable`) is added to the `stop` record in S03/S04, where the record schema
   changes. Until then the trigger text carries it.
2. **S7 counts halts only since the last resume.** The contract says S7 fires "on the second halted step in the
   same lane", and that "already fired" counts since the last resume. Counting halts over the whole goal would
   fire S7 again right after every resume, with no new halt. So both count from the last resume.
3. **The full report is a new function, `readRunLogFull`.** The story says `readRunLog` should report unreadable
   lines. Changing `readRunLog`'s answer shape would touch its three callers and nine test lines across four
   files at once. So `readRunLog` stays a list for the status line (`plan.mjs:215`), and both counting callers in
   `notify.mjs` (`fireStop` and `checkUsage`) move to `readRunLogFull` in T03. The result is the same: nothing
   that counts can miss an unreadable line.
4. **The budget comes in from outside.** `plan.json` `budgets` arrive in S05, and the unit-to-activity sum in
   S08. This story takes `budgetOf` as an option, so the tests can give one.

## Non-goals

- Writing `step`, `review`, `session` or `resume` records through `appendRunLog` (S04).
- The `reason`, `unit` and `choices` fields of a `stop` record, and rules S10–S12 (S03, S04).
- `plan.json` `budgets` and the activity-to-unit sum (S05, S08).

## Plan

All changes stay in `cli/auto/`. New tests go in `cli/test-auto-stops.mjs`, which already holds the usage and
`checkUsage` tests and writes run logs. Two existing tests change because the behaviour changes on purpose:

| Test | Why it changes |
|---|---|
| `S7: a lane that halts twice stops; once does not` (`test-auto-stops.mjs:180`) | lanes are now `<story>/<repo>`, and `runTotals` returns `unreadable` |
| `TC-51: the usage rules — W1 at 1× cost, …` (`:158`, the asserts at `:174-176`) | R1: an unreadable or missing plan value now fires W1, W2 and S6 |
| `checkUsage: no plan or no choice writes nothing; …` (`test-auto-stops.mjs:312`) | F1: no plan is now an S8 stop; its S7 steps gain a `repo` |
| `goalWithPlan` helper (`:263-268`), used by `TC-51` at `:277` and `:663` | its `step` records gain a `unit`, `story` and `repo`, so they stay readable |

## Tasks

<!-- yad:tasks -->
## T01 — the usage rules and the totals
**Files:**
- `cli/auto/stops.mjs`
- `cli/test-auto-stops.mjs`

**Done when:** R1–R4 hold, each with a test (TC-02, TC-03, TC-04, TC-05, and the S6 half of TC-06). The tests at
`:158` and `:180`, the `goalWithPlan` helper and the S7 steps of the test at `:312` are updated, so the whole
suite passes after this task.

## T02 — read the whole run log
**Files:**
- `cli/auto/record.mjs`
- `cli/test-auto-stops.mjs`

**Done when:** R5 holds with a test (TC-07): no file, a clean log, and a log with a broken line each give their
answer; `readRunLog` answers as before.

## T03 — the usage check fails closed
**Files:**
- `cli/auto/notify.mjs`
- `cli/test-auto-stops.mjs`

**Done when:** `fireStop` and `checkUsage` read the log with `readRunLogFull` and take `budgetOf`; R6–R8 and R7b
hold, each with a test (TC-01, TC-06, and the stop halves of TC-03 and TC-07); the
`checkUsage` test at `:312` is updated for F1; R9 holds.
<!-- /yad:tasks -->
