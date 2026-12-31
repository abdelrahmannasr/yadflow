# Spec — EP-autopilot-run-budgets-S01: the planning task, checks and work time

Story: `EP-autopilot-run-budgets-S01` (change epic `EP-autopilot-run-budgets`), engine repo. Contract:
`sha256:4c769cd9…`, the locked `EP-autopilot-run-budgets/contract.md`, with no contract change. Rows built here: API
("Unit budget", `choose`, the `decision` preflight row), Events (the `review` record, "Counting"), Data model
(`plan.json`, "The timeline", `inputs.json`). Architecture AD21 to AD26. UI design section 0d. Test cases TC-95 to
TC-106, and the copied cases TC-02, TC-04, TC-23, TC-30 and TC-32 (`EP-autopilot-run-budgets/test-cases.md`).

## Problem

**The planner** is `yad auto plan`. It works out a plan for a goal (a list of issues) and writes `plan.json`. The
maths is in `cli/auto/model.mjs`, a pure module: it imports nothing, uses whole numbers only, and rounds every
division down. The plan holds **scenarios**: one way to do the work, on one **track** (`classic`,
`autopilot-build` or `autopilot-full`), with one model **policy**, and `k` agents at once. Its id is
`<track>/<policy>/k<agents>`.

Each scenario lists **activities**, one per piece of work, such as `E1-S1.T1.work` (story `E1-S1`, task 1, the
agent's work) and `E1-S1.T1.review`. A **lane** is one story in one repo; its plan id is the story id, or
`<story-id>@<repo>` when the story names more than one repo. A **named scenario** is one a track calls its
`fastest`, `cheapest` or `balanced` pick. Named scenarios also carry `budgets`: each agent activity's cost (in
micro-dollars, µ$) and time (in whole minutes).

**The run** (`yad auto run`, built by EP-autopilot-run-S08) works one **unit** at a time: one step of one lane,
`<story-id>/<repo>/<step>`, with `step` one of `spec`, `tasks`, `implement`, `checks`, `pr`, `review`, `merge`. Each
unit needs a budget, to set its session's limits. Two gaps block S08 (its owner decisions 3 and 19):

1. **No budget for `spec`, `tasks`, `checks` and `pr`.** The plan has no activity for them. The owner chose to
   plan each lane's first task as two activities, `<lane>.spec` and `<lane>.tasks` (AD21), and the CI time of each
   task as its own `<lane>.T<k>.checks` activity (AD22). A unit's budget is then a sum of plan activities (AD23).
2. **The wrong time to measure against.** The run adds up the minutes its agents work (`runTotals`, the sum of
   each step's `elapsedMin`). The plan's `timeMin` is something else: the **finish time** with `k` agents, owner
   waits and the deploy. The owner chose a new number, **work time** (`workTimeMin`): the sum of the agent
   activities' durations (AD24). The warnings, the hard stop and the report use it.

Other words used here:

- A **golden** is a saved file a test compares the code's output with, byte for byte. The plan's golden is
  `cli/fixtures/autopilot/plan.json`, made from `cli/fixtures/autopilot/inputs.json` (the worked example).
- **W1, W2 and S6** are rules in `cli/auto/stops.mjs`. W1 warns when the cost reaches the plan, W2 when the time
  does. S6 stops the run at the **ceiling**: 2× the plan (`CEILING_PERMILLE` = 2000, `stops.mjs:10`), or the new
  ceiling the owner gives at a resume.
- **Per mille (‰)** is parts per thousand: 667‰ is 66.7%.
- **Green** means `npm test`, `npm run coverage` and `npm run lint` all pass.

Line numbers below are from `main` at `3cc4bbc3`.

### What exists today

| Part | Today (file:line) | This story |
|---|---|---|
| Formula version | `FORMULA_VERSION = 'autopilot-model/2'` (`model.mjs:17`); `buildInputs` copies it into `inputs.json` (`inputs.mjs:184`) | `autopilot-model/3` |
| Task count | `tasks = Math.max(1, ⌊(a + 4m + b) ÷ 6⌋)` (`model.mjs:133`) | at least 2 |
| A lane's tasks | for each task k: `<tid>.work` (kind `work`, the attempts `E` at `:194`), then `<tid>.review` (Autopilot: `agentPrReview` + `ci`, `:197`), then on Autopilot `<tid>.stop` (`model.mjs:192-205`) | task 1's work is `<lane>.spec` + `<lane>.tasks`; Autopilot gets `<tid>.checks` before each review |
| Cost of a task | `costing` puts the task's tokens in the plan and build pools (`model.mjs:233-239`) | task 1's cost is split per pool, after costing |
| Agent kinds | `AGENT_KINDS = ['author', 'work', 'agent-gate', 'agent-review']` (`model.mjs:403`), read by `budgetsOf`'s sum check (`:414-417`) | adds `spec`, `tasks`, `checks` |
| Hard stop | `hardStopAt.timeMin = ⌊makespan × ceiling ÷ 1000⌋` (`model.mjs:368`) | work time × the ceiling |
| Version check | `planFault` (`plan.mjs:229-233`), shared by `choose` (`:321-326`) and `decisionState` (`:267-271`) | unchanged code; refuses `/2` once the constant is `/3` |
| Scenario check | `scenarioFault` names `timeMin` and `costMicroUsd.total` when not whole (`plan.mjs:236-243`) | also `workTimeMin` and `budgets` |
| The `decision` row | `preflight.mjs:176-185` calls `decisionState` | no code change (see Reading 4) |
| Inputs | `PROVISIONAL` (`inputs.mjs:30-41`); `rates` (`:205-210`) | `rates.specSharePermille`, 667 |
| `review` record | `unit, repo, pr, sha, verdict, findings, actor, usage` (`record.mjs:229-238`) | adds `elapsedMin` |
| `runTotals` | adds `elapsedMin` for a `step` only (`stops.mjs:517-519`) | a `review` too |
| `checkUsage` | `planned.timeMin = scenario.timeMin` (`notify.mjs:161`) | `scenario.workTimeMin` |
| The page | inlines `model.mjs` byte for byte (`report.mjs:24-34`); kind words `KIND` (`page.mjs:469-473`); "Hard stop at" row (`:760-761`); trace (`:427-433`); `PLAIN_NAMES` (`:238-268`); `rangeOf` (`:200-208`); `PCT_PATHS` (`:308`) | section 0d's words |

### Measured on a prototype

Every change below was made in a scratch copy of `3cc4bbc3` and run against the tests, to fix the task cut. On the
worked example, after the whole change:

- Every scenario's cost (each pool), `riskScore`, owner actions and unreviewed merges equal the `/2` golden. Every
  track and policy's work time, and every lane's cost and work time, are unchanged to the µ$ and the minute.
- 17 of 42 finish times (`timeMin`) move, and their p90 with them, as AD21 says. No pick and no Pareto set moves.
- Against the `/1` worked example (`worked-plan.json`), only `timeMin` and p90 of 11 of its 24 options, the
  timelines and `hardStopAt` differ. The classic fastest moves from 4,660 to 4,688 minutes; the Full Autopilot
  headline (4,611, 4,629, 4,644) does not move.
- `autopilot-build/P2-tiered/k6` (Build balanced): `timeMin` 4,533, `workTimeMin` 3,789, `hardStopAt.timeMin`
  7,578.

Which existing tests each part breaks:

| Change | Tests that fail | In |
|---|---|---|
| the input in `buildInputs` | the provisional list (`test-auto-plan.mjs:169`); the input counts (`test-auto-report.mjs:360`, `:713`, `:726`, `:750`); the plain names (`:836`) | T04 (after T03) |
| the input in the fixture | the "every value equals the worked example's input" loop (`test-auto-plan.mjs:146-158`), unless `buildInputs` has it | T06 (after T04) |
| the split | 9 tests of `test-auto-model.mjs` (`:29`, `:239`, `:263`, `:332`, `:480`, `:528`, `:562`, `:658`, `:736`); `test-auto-plan.mjs:616` (4660) and `:636` (`Classic 3 d 5 h`) | T08 |
| the `checks` activity | 6 tests of `test-auto-model.mjs` | T09 |
| work time | `test-auto-model.mjs:263`, `:332` | T10 |
| the version | `test-auto-model.mjs:266`; `test-auto-plan.mjs:1273`, `:1367`, `:1678`; `test-auto-stops.mjs:1386` (`recordPlan`) | T02, then T12 |
| `scenarioFault` | `test-auto-plan.mjs:1117`; `test-auto-stops.mjs` preflight tests through `recordPlan` (`:1396` has no `workTimeMin` or `budgets`) | T02, then T14 |
| the `review` record | 5 TC-23 tests of `test-auto-stops.mjs` (`REC_REVIEW`, `:669`) | T05 |
| `runTotals` | `test-auto-stops.mjs:234` (TC-04), `:793` | T05 |
| `checkUsage` | `test-auto-stops.mjs` TC-01, TC-03, TC-06, TC-07, TC-51 (hand-built scenarios have no `workTimeMin`) | T07 |

With every change in place and no test fixed, the full `npm test` had 30 failures (of 4,477 tests), all in
`test-auto-model.mjs`, `test-auto-plan.mjs`, `test-auto-stops.mjs` and `test-auto-report.mjs`, and `npm run lint` was
clean. With only T04's count pins and T03's `durations.ci` name fixed, `test-auto-report.mjs` then passed with every
model change in place, so no model task touches it. `npm run coverage` was not run on the prototype.
`test-auto-intake.mjs:1089` writes a `/2` plan but reads only its `inputs.json`, so it does not fail; T02 points it
at the model's version anyway. `test-auto-contract.mjs` and `test-auto-stop.mjs` pass through every step.

### Readings and mismatches

These are places where the artifacts disagree, or say nothing, and this spec chose a reading. None changes the
contract.

1. **Who writes the `review` record's `elapsedMin`.** The story's "Not here" says EP-autopilot-run-S08. The test cases
   move it to S10 (TC-109), because S10 builds the review module that writes the record. The two differ; the owner
   chooses (Owner decision 4). Either way it is not this story: here the record only requires the field (R15).
2. **A 1-minute planning task — a correction note for AD21.** AD21 says "a 1-minute planning task leaves the `tasks`
   budget at 0". The formula (story, contract, TC-96) gives the reverse: the 1-minute floor applies only from 2
   minutes, so a 1-minute task gives `.spec` ⌊1 × 667 ÷ 1000⌋ = 0 and `.tasks` 1. For any task of 2 minutes or more,
   `.tasks` is at least 1. Both cases stop the run with S8 (contract: "A `spec` or `tasks` budget whose time is 0").
   This spec builds the formula; AD21's sentence should read "`spec` budget" when the architecture is next edited.
3. **TC-61 and TC-75 are marked "(this change)" but are not this story's.** TC-61 tests `review.mjs` (S10) and TC-75
   tests `merge.mjs` (S11); neither file exists at `3cc4bbc3`. This story builds only the record field they read
   (`elapsedMin`, R15). They cannot be built here as written.
4. **`preflight.mjs` needs no code change.** The story lists it, but its `decision` row (`preflight.mjs:176-185`)
   calls `decisionState` (`plan.mjs:251`), which calls `planFault` and `scenarioFault`. R11 and R12 land in
   `plan.mjs`; the row's tests stay in `test-auto-stops.mjs`.
5. **The new input's source.** The 667 comes from the architecture (AD21), not from an owner approval. It follows
   `tokens.planShare`: status `provisional`, a proposal source with no date. The page's "Your estimates" line takes
   its date from the sources (`approvedDate`, `page.mjs:302-305`), so it stays "You approved these on 2026-12-12".
6. **`unitBudget` for `pr` and `merge` with no budgets.** The story answers `{0, 0}` for `pr` and `merge`, and null
   when the budgets are "not available". This spec answers null for every step when the scenario or its budgets
   cannot be read (fail closed). No run meets this case: the `decision` row refuses such a plan (R12).
7. **The S05 rule R13a** (`specs/EP-autopilot-run-S05/spec.md:229`) split a lane's budget into units by
   `tokens.planShare`. AD23's unit budget replaces it. Its test (`test-auto-model.mjs:736`) is removed in T08 and
   replaced by TC-104 in T13. S08's spec reads `unitBudget`, not R13a.
8. **`test-auto-stop.mjs`** is named in the story's notes. It tests the stop switch and the run lock; nothing in it
   changes. The rule trigger words (TC-106) are pinned in `test-auto-stops.mjs`.
9. **What the `/1` worked-example test still checks** (`test-auto-model.mjs:332-366`). The story keeps
   `worked-plan.json` (`/1`) but is silent on this test. After this story its timelines, `hardStopAt`, and the finish
   time and p90 of 11 of its 24 options cannot match. Chosen (an engineering choice): keep the test for what AD21
   and AD22 keep — each option's cost, owner actions, merges and risk; the Pareto sets; the picks; the limit shares;
   the breakdown. The timelines, finish times and `hardStopAt` are pinned against the `/3` golden only (the byte
   test, `:370`). The classic fastest headline is pinned at its new value, 4,688 minutes (was 4,660), here and in
   `test-auto-plan.mjs:616`; the Full Autopilot headline (4,611, 4,629, 4,644) does not move. So a later change that
   moves any number of the analysis by mistake is still caught.
10. **The classic `choose` also needs `workTimeMin` and `budgets`.** The story says `choose` refuses such a scenario
    "as it does a scenario with no time or cost", and that refusal is the same on both tracks today
    (`scenarioFault`, called at `plan.mjs:334`, before the track matters). So the new fields are checked on both
    tracks. On a plan the model writes, they are "not available" only when `timeMin` or the cost already is, so no
    classic answer changes in practice. T14 adds one classic case.
11. **A `.checks` is scheduled by its review's urgency (owner's choice, 2026-12-31).** The scheduler places the ready
    activity with the earliest latest finish (`lf`) first. A task's `.checks` has an earlier `lf` than the reviews of its wave, so
    with R5 alone every waiting `.checks` went ahead of every ready review. On the worked example 10 of 42 finish
    times moved later than T08 (all at k = 2 and k = 4, up to 15 minutes). On other inputs they moved up to about
    5.5% later, also at k = 1, and some picks moved; cost and work time never moved. Chosen: `schedule` ranks a
    `.checks` by its review's `lf`, so the pair stays together, as the one review block did. On the worked example
    every finish time is then T08's. Ties between the two go to the review's id, so no other activity sorts between
    them. On other inputs a finish time can now be earlier than T08's, and a pick can still move in rare cases (2 of
    1,500 in the review's probe). This is a scheduling rule, not a change to the contract. AD22's "4 of 42 on the
    worked example, all at k = 2" should read "none on the worked example" when the architecture is next edited.

## Requirements

Each requirement names the story's criterion it serves (C1 to C10, in the story's order), its test cases and its
architecture decision.

### The model (`cli/auto/model.mjs`)

- **R1 — the share input.** `network` reads `rates.specSharePermille` as it reads the other inputs:
  `read(R.specSharePermille, ['time', 'claude', 'openai'], 500)`. The fallback must be a valid share (500, not the 0
  the other reads use): it is used only inside the arithmetic, and 0 would trip the range guard below instead of
  failing closed. When it is not available (missing, the
  status, or the word), every scenario's time (`timeMin`, `timeP90Min`, `workTimeMin`, `hardStopAt`) and cost (both
  pools and the total) read "not available", and so do the named scenarios' `budgets` (fail closed). A value that
  is not a whole number from 1 to 999 throws `model: rates.specSharePermille must be a whole number from 1 to 999`,
  like the guards at `model.mjs:131` and `:309`. C6; TC-101; AD21.
- **R2 — the planning task.** In `network` (`model.mjs:192-205`), on every track, task 1 of each lane is two
  activities in place of `<lane>.T1.work`:
  - `<lane>.spec`: kind `spec`, the lane's repo, `agent: true`, the predecessors `.T1.work` had, no attempts.
  - `<lane>.tasks`: kind `tasks`, the lane's repo, `agent: true`, after `.spec`, with task 1's attempts `E`.
  - `<lane>.T1.review` (and on the Autopilot tracks `.T1.checks` and `.T1.stop`) stay, after `.tasks`.
  Task 1's duration `d` and variance `v36` are worked out as today (`expectDur(taskWork, E)`, with `E` from
  `:194`), then split with `s` = the share: `.spec` gets `⌊d × s ÷ 1000⌋` minutes, raised to 1 when `d` ≥ 2, and
  `⌊v36 × s ÷ 1000⌋`; `.tasks` gets the rest of each. So `riskScore` (which sums the attempts) and the lane's work
  time do not change. C1; TC-95, TC-96; AD21.
- **R3 — the cost split.** `costing` (`model.mjs:214-243`) works out task 1's cost in each pool as today (with `E`),
  then gives `.spec` `⌊c × s ÷ 1000⌋` of each pool `c` and `.tasks` the rest. The lane's cost does not change by
  one µ$. C1; TC-95, TC-96; AD21.
- **R3a — a test view of the activities.** The activity list is private today: `plan()` keeps it in `_acts`
  (`model.mjs:371`) and drops it (`:377`); the timeline holds only `id`, `kind`, `start`, `finish` and `critical`.
  So TC-96 and TC-98 cannot see a variance, the attempts, `agent` or `repo` from `plan()`. `model.mjs` exports
  `activitiesOf(inputs, track, policyId)`, pure, for tests only: the network of that track and policy, sorted by id,
  each activity as `{ id, kind, repo, agent, d, v36, E, cost: { claude, openai }, merge }` (`E` null when it has no
  attempts; `cost` from `costing`, so after the R3 split; "not available" values as the plan reads them). It reuses
  `network` and `costing`; `plan()` does not call it, so the plan does not change. The page is not given it
  (`MODEL_LINE`, `report.mjs:17`). The indirect proofs stay too: `riskScore` equal to `/2` shows the attempts are
  counted once, and `timeP90Min` moves only where `timeMin` moves. C1, C3; TC-96, TC-98.
- **R4 — at least 2 tasks.** `shapeOf` plans `Math.max(2, ⌊(a + 4m + b) ÷ 6⌋)` tasks per story (`model.mjs:133`), so
  `breakdown` shows 2 when the sizing gives 1, and every lane has `<lane>.T2.work`. C2; TC-97; AD21.
- **R5 — the checks activity.** On the two Autopilot tracks, for every task k, `<lane>.T<k>.checks`: kind `checks`,
  `repo: null`, `agent: true`, no cost, and the duration and variance of `expectDur(durations.ci, 1000)`. It comes
  after the task's work (`.tasks` for task 1) and before its review. The review keeps the rest of its old duration
  and variance (the old review is `expectDur(agentPrReview + ci, 1000)`, `:197`), and `merge: true`. The classic
  track has no `checks` activity. C3; TC-98; AD22.
- **R6 — the agent kinds.** `AGENT_KINDS` (`model.mjs:403`) becomes `['author', 'spec', 'tasks', 'work', 'checks',
  'agent-gate', 'agent-review']`. `budgetsOf`'s sum check (`:414-417`) still holds; it throws if a kind is missing,
  so `spec` and `tasks` land with R2 and `checks` with R5. C4; TC-99; AD23.
- **R7 — work time.** Every scenario gains `workTimeMin`: the sum of the durations of its activities whose kind is
  in `AGENT_KINDS`, in whole minutes; "not available" when the scenario's time is not known. It is the same for
  every k of one track and policy, and equals the sum of `budgets` times on a named scenario. C4; TC-99, TC-32; AD24.
- **R8 — the hard stop.** `hardStopAt.timeMin` is `⌊workTimeMin × ceilingPermille ÷ 1000⌋`, or "not available" when
  either is. `hardStopAt.costMicroUsd` is unchanged. `timeMin` stays the finish time. C4; TC-99; AD24.
- **R9 — the version.** `FORMULA_VERSION` is `autopilot-model/3`, and the file's first comment says so. C5; TC-30;
  AD25.
- **R10 — the unit budget.** `unitBudget(plan, scenarioId, unit)`, exported, pure, answers
  `{ costMicroUsd, timeMin, share }` or null:
  1. `unit` must be `<story-id>/<repo>/<step>` with a contract step; else null.
  2. The lane is the `breakdown` story whose `id` is `<story-id>` or `<story-id>@<repo>` and whose `repo` is
     `<repo>`. None: null. This is checked first, so `pr` and `merge` of an unknown lane are null too.
  3. The lane's planned task count `n` (its `breakdown` `tasks`) must be a whole number ≥ 2; else null.
  4. The scenario is the plan's scenario with id `scenarioId`. Missing, or `budgets` not a plain object: null.
  5. `pr` and `merge`: `{ costMicroUsd: 0, timeMin: 0, share: null }`.
  6. The other steps sum the scenario's `budgets` over their activities:

     | Step | Activities | `share` |
     |---|---|---|
     | `spec` | `<lane>.spec` | null |
     | `tasks` | `<lane>.tasks` | null |
     | `implement` | `<lane>.T2.work` … `<lane>.T<n>.work` | the sum ÷ (n − 1), each field rounded down |
     | `checks` | `<lane>.T1.checks` … `<lane>.T<n>.checks` | the sum ÷ n, each field rounded down |
     | `review` | `<lane>.T1.review` … `<lane>.T<n>.review` | null |

     `share` is `{ costMicroUsd, timeMin }`. Null when any activity of the list is missing from `budgets`, or its
     entry is not an own property holding a plain object whose own `costMicroUsd` and `timeMin` are whole numbers ≥ 0
     (an inherited key, a string, 1.5 or -1 is not read).
  C8; TC-104; AD23.

### `choose` and the `decision` row (`cli/auto/plan.mjs`)

- **R11 — older plans.** `planFault` (`plan.mjs:229-233`) refuses any `formulaVersion` other than
  `FORMULA_VERSION`. With R9, `/1`, `/2` and `/9` are refused as `/1` is today: `choose` with `YAD-AUTO-DECISION`,
  `the plan of <goal> was made by an older planner (<version>)` and the hint `yad auto plan <goal> --id <goal>, then
  choose again` (`:325`); the `decision` row fails with the same words (`:270`). No code change beyond R9. C5;
  TC-100; AD25.
- **R12 — work time and budgets are needed.** `scenarioFault` (`plan.mjs:236-243`) names, after `timeMin` and
  `costMicroUsd.total`, `workTimeMin` when it is not a whole number ≥ 0, and `budgets` unless it is a plain,
  non-empty object (not an array, not `{}`) whose every own entry is `{costMicroUsd, timeMin}` with whole numbers
  ≥ 0, and whose costs sum to `costMicroUsd.total` and times to `workTimeMin` (contract, `plan.json`: "summing to the
  scenario's cost and work time"). `choose` then refuses with `YAD-AUTO-NO-PLAN` and `fields` naming them
  (`:341-345`), and the `decision` row fails naming them (`:285`). The check is shared, so it also applies to a
  classic `choose` (Reading 10). A `workTimeMin` of 0 is a whole number and passes here; the run's first usage check
  then cannot read it (`atLeast` treats a planned 0 as unreadable, `stops.mjs:303`), so W2 and S6 fire: it fails
  closed. C5; TC-100; AD25.

### The inputs (`cli/auto/inputs.mjs`, `cli/fixtures/autopilot/`)

- **R13 — the input.** `PROVISIONAL` gains `'rates.specSharePermille'`: value 667, status `provisional`, a note
  (share of a lane's planning task spent on the spec; no run has measured it) and a proposal source with no date
  (Reading 5). `buildInputs` writes it as `rates.specSharePermille`. C6; TC-101; AD21.
- **R14 — the fixture.** `cli/fixtures/autopilot/inputs.json` gains `rates.specSharePermille` in the same form,
  after `sameVendorReviewPenaltyPermille`. The file is hand-ordered, not in stable form; `JSON.stringify(o, null, 2)`
  plus a final newline writes it back byte for byte (checked), so the edit is that one key. The golden
  `plan.json`'s `inputsSha` changes. `worked-plan.json` (`/1`) does not change. C6; TC-101.
- **R14a — the frozen `/2` golden.** `cli/fixtures/autopilot/plan-v2.json` is a byte copy of `plan.json` at
  `3cc4bbc3` (`git show 3cc4bbc3:cli/fixtures/autopilot/plan.json`), kept for TC-95. A `/2` plan has no
  `workTimeMin`: TC-95 reads a `/2` track and policy's work time as the sum of `budgets` times of its named scenario
  (each of the 7 tracks and policies of the worked example has one). C1; TC-95.

### Counting (`cli/auto/record.mjs`, `stops.mjs`, `notify.mjs`)

- **R15 — the `review` record.** `RUN_RECORDS.review` (`record.mjs:229-238`) gains `elapsedMin`, required, a whole
  number ≥ 0, after `usage`. `appendRunLog` refuses a `review` record without it, or with another value, and writes
  nothing. C7; TC-103, TC-23.
- **R16 — the review's minutes.** `runTotals` (`stops.mjs:486-535`) adds a `review` record's `elapsedMin` to the
  time, as it does a `step`'s: a whole number is added; otherwise the unit's `timeMin` from `budgetOf`; with neither,
  the unit goes in `unreadable`. The comment above it says so. C7; TC-04, TC-103; AD24.
- **R17 — the usage check.** `checkUsage` passes `scenario.workTimeMin` as the planned time (`notify.mjs:161`). So W2
  and the time side of S6 compare with work time; W1 and the cost side of S6 still use the total cost; the
  `warning` record's `planned` for W2 is the work time. `noticeText` (`notify.mjs:31-45`) and the trigger words
  (`time at 1× the plan`, `stops.mjs:315`; `time at 2× the plan` and `time at the new ceiling`, `:333`) keep their
  form. S11 (`forecastRule`) is not changed and still compares finish times. C7; TC-02, TC-102, TC-106; AD24.

### The report (`cli/auto/view/page.mjs`)

- **R18 — the inputs panel.** `PLAIN_NAMES` gains `'rates.specSharePermille': 'Share of the planning task spent on
  the spec'`; it joins `PCT_PATHS`, so it shows as `66.7%` (`pct1`); `rangeOf` gives it `[1, 999]`. Its `provisional`
  chip comes from its status. `durations.ci` is named `Checks on one task (CI)`. `ceilingPermille` keeps `Hard stop
  when a run passes` and `2× plan`. C9; TC-105; AD26.
- **R19 — the kind words.** `KIND` (`page.mjs:469-473`) gains `spec: 'agent writes the spec'`, `tasks: 'agent writes
  the task list'` and `checks: 'checks run on the task'`; `agent-review` reads `agent reviews the task PR, merge`.
  The other kinds read as before. Ids show as they are. The three new words land in T03, before the model emits the
  kinds (T08, T09), so the page never shows a raw `spec`, `tasks` or `checks` (the bar tip and the table fall back to
  the raw kind, `page.mjs:794`, `:812`). The `agent-review` rewording lands in T11. C9; TC-105; AD26.
- **R20 — the agent-work form.** A new exported formatter for work time: hours and minutes, never days, the minutes
  padded to two digits once there are hours (`45 min`, `12 h 40 min`, `126 h 05 min`); "not available" as `NA`. The
  finish time keeps `span`. C9; TC-105.
- **R21 — the "Hard stop at" row** (`page.mjs:760-761`), with the R20 form:
  - Autopilot cell: `<work> of agent work · <usd>`, with the small line `agent minutes added up, not the clock`;
    when `workTimeMin` is "not available": `not available · <usd>`.
  - Classic cell: `no run, no stop` (as now).
  - Difference cell: `warns at <work time> of agent work (1× the plan), stops at this line`; when the work time is
    not available or the plan is of an older formula: `warns at 1× the plan, stops at this line`.
  - An older formula (`plan.formulaVersion` is not `Model.FORMULA_VERSION`): the Autopilot cell reads
    `not available: plan again`, with no trace button; the other rows read as before.
  The page may use only the model names `report.mjs` hands it (`MODEL_LINE`, `report.mjs:17`: `plan`,
  `stableStringify`, `NA`, `isNotAvailable`; pinned by `test-auto-report.mjs:1154`). `FORMULA_VERSION` joins that
  list, so the page never writes the version a second time. C9; TC-105; AD26.
- **R22 — the "Hard stop" trace** (`page.mjs:427-433`). Title as before. The line under it: `A run adds up the
  minutes its agents work; it does not watch the clock. A run that passes the plan warns you; one that reaches this
  line stops.` The working: `hard stop = the plan × ceiling`, then `  time = <int(workTimeMin)> min of agent work ×
  <int(ceiling)>‰ = <work> of agent work`, then `  cost = <usd> × <int(ceiling)>‰ = <usd>`. With no work time, the
  time line reads `  time = not available`. C9; TC-105; AD26.
- **R23 — one plan.** The page and the CLI give the same plan, to the byte: the page still inlines `model.mjs` as it
  is (`report.mjs:24-34`). C9; TC-105.

### Nothing else

- **R24.** Every task leaves `main` green. Goldens change in the same task as the code that changes them. No
  runtime dependency, no `package.json` change, no new test entry file. C10.

## Owner decisions

**Chosen by the owner on 2026-12-30:** decision 3 (a), `--force` for T08 only; decision 4 (a), S10 writes
`elapsedMin`.

1. *Moved to Reading 9* (the `/1` worked-example test: an engineering choice).
2. *Moved to Reading 10* (the classic `choose`: the story and `plan.mjs` already answer it).
3. **T08's 4 files need `yad commit --force`.** The atomic guard refuses more than 3 staged files unless `--force`
   is passed (`commit.mjs:108-110`). T08 changes `model.mjs`, the golden, `test-auto-model.mjs` and two pins in
   `test-auto-plan.mjs`; all four must change in one commit or `main` is red (T08, "Why 4 files").
   - (a) Allow `--force` for T08 only, with the reason in the commit body.
   - (b) Add a task before T08 that loosens the two `test-auto-plan.mjs` pins (`:616` to read the golden, `:636` to
     match any `d h` time), and pin them again in a task after T08. T08 is then 3 files, but for two merges the CLI
     test no longer checks the design's classic line.
   - **Recommendation: (a).** One forced commit keeps every check of the design's text in force.
   - **Chosen by the owner (2026-12-30): (a).**
4. **Who writes the `review` record's `elapsedMin`** (Reading 1). Not this story either way; it decides which
   later story carries TC-109.
   - (a) EP-autopilot-run-S10, as TC-109 says: S10 builds the review module that writes the record.
   - (b) EP-autopilot-run-S08, as the story's "Not here" says.
   - **Recommendation: (a).** The writer of the record should set its fields; S08 only calls the review module.
   - **Chosen by the owner (2026-12-30): (a).**

## Not in this story

- **EP-autopilot-run-S08** (the run loop): calls `unitBudget` (its `budgetOf`); sets each session's limits, and the
  time limit of a `checks` run, from the share or the unit's budget times the ceiling multiple; stops with S8 on a
  `spec` or `tasks` time of 0 or a unit with no budget; prints the run's lines (ui-design sections 3, 4, 5, 6 and 8,
  with the S6 `what:` numbers) and needs its own agent-work formatter in the CLI (the page's, R20, lives in the page,
  which may import only the model). Its cases: TC-107, TC-107a, TC-108.
- **EP-autopilot-run-S09** (resume and status): `--ceiling-time` in work minutes, and the `actuals:` line of
  `yad auto status` (ui-design section 10). Its case: TC-110.
- **EP-autopilot-run-S10** (the review module): writes `elapsedMin` on its `review` records (Reading 1; Owner decision 4). Its cases: TC-109, TC-61.
- **EP-autopilot-run-S11** (runner merges): TC-75.
- After this story merges, the S08 spec (engine worktree `run-S08`, a local commit) is updated to this contract's
  hash, and its tasks that read budgets or the ceiling (T03, T08, T15) wait for T13 and T10.

## Plan

**Built at the same time.** One agent per task, each in its own worktree and branch. So:

- A task touches at most 3 files, its tests included (`ATOMIC_FILE_LIMIT`, the `yad commit` atomic guard). One task,
  T08, touches 4; it says why, and it needs `yad commit --force` (Owner decision 3).
- Tasks in one wave touch no file in common, tests and fixtures included. They can merge in any order.
- New tests go into the existing test files, so `package.json` and `cli/test-node.mjs` do not change. No file is
  added under `cli/test-auto-run/`.
- Three chains of shared files set the order:
  - the model: `model.mjs`, `fixtures/autopilot/plan.json` and `test-auto-model.mjs` (T08 → T09 → T10 → T12 → T13);
    each step rebuilds the golden, so they cannot run side by side;
  - counting: `test-auto-stops.mjs` (T02 → T05 → T07 → T14);
  - the page: `test-auto-report.mjs` (T03 → T04 → T11 → T15).
- **The version moves last** (T12), so `autopilot-model/3` never names a half-built plan shape.
- **T01 merges first.** Every later branch needs the spec on `main` for the `spec-link` gate.
- **The kind words come first.** T03 adds the words for `spec`, `tasks` and `checks` before T08 and T09 emit those
  kinds, so the page never shows a raw kind.
- **The hard-stop window.** After T10, `hardStopAt.timeMin` is work time × the ceiling, but the page's trace still
  prints `timeMin × ceiling` until T15. T15 cannot come before T10 (it reads `workTimeMin`), so the window cannot be
  closed, only kept short: T15 starts as soon as T10 is merged, beside T12 (their files are disjoint), and its
  older-plan test uses `autopilot-model/1`, never the constant, so it passes before and after T12. **Rule:** nothing is
  pushed to `release` or `next` between T10's merge and T15's merge.
- To rebuild the golden: `node --input-type=module -e "import fs from 'node:fs'; import * as M from
  './cli/auto/model.mjs'; const i = JSON.parse(fs.readFileSync('cli/fixtures/autopilot/inputs.json', 'utf8'));
  fs.writeFileSync('cli/fixtures/autopilot/plan.json', M.stableStringify(M.plan(i, { calibrationVersion: 1 })));"`.
  The task's tests must explain each changed number; a rebuilt golden alone is not a test.

**Waves.**

| Wave | Tasks | Starts when |
|---|---|---|
| 0 | T01 | now |
| 1 | T02, T03 | T01 is merged |
| 2 | T04, T05 | T04: T02 and T03 merged; T05: T02 merged |
| 3 | T06, T07 | T06: T04 merged; T07: T05 merged |
| 4 | T08 | T06 merged (and so T02, T04), and Owner decision 3 answered |
| 5 | T09 | T08 merged |
| 6 | T10, T11 | T09 merged (T11 also needs T04) |
| 7 | T12, T15 | T10 merged (T15 also needs T11) |
| 8 | T13, T14 | T12 merged (T14 also needs T07 and T08) |

**Files.**

| Task | Wave | Files | Count |
|---|---|---|---|
| T01 | 0 | `specs/EP-autopilot-run-budgets-S01/spec.md`, `specs/EP-autopilot-run-budgets-S01/link.md` | 2 |
| T02 | 1 | `cli/test-auto-plan.mjs`, `cli/test-auto-stops.mjs`, `cli/test-auto-intake.mjs` | 3 |
| T03 | 1 | `cli/auto/view/page.mjs`, `cli/test-auto-report.mjs` | 2 |
| T04 | 2 | `cli/auto/inputs.mjs`, `cli/test-auto-plan.mjs`, `cli/test-auto-report.mjs` | 3 |
| T05 | 2 | `cli/auto/record.mjs`, `cli/auto/stops.mjs`, `cli/test-auto-stops.mjs` | 3 |
| T06 | 3 | `cli/fixtures/autopilot/inputs.json`, `cli/fixtures/autopilot/plan.json`, `cli/fixtures/autopilot/plan-v2.json` (new) | 3 |
| T07 | 3 | `cli/auto/notify.mjs`, `cli/test-auto-stops.mjs` | 2 |
| T08 | 4 | `cli/auto/model.mjs`, `cli/fixtures/autopilot/plan.json`, `cli/test-auto-model.mjs`, `cli/test-auto-plan.mjs` | 4 |
| T09 | 5 | `cli/auto/model.mjs`, `cli/fixtures/autopilot/plan.json`, `cli/test-auto-model.mjs` | 3 |
| T10 | 6 | `cli/auto/model.mjs`, `cli/fixtures/autopilot/plan.json`, `cli/test-auto-model.mjs` | 3 |
| T11 | 6 | `cli/auto/view/page.mjs`, `cli/test-auto-report.mjs` | 2 |
| T12 | 7 | `cli/auto/model.mjs`, `cli/fixtures/autopilot/plan.json`, `cli/test-auto-model.mjs` | 3 |
| T13 | 8 | `cli/auto/model.mjs`, `cli/test-auto-model.mjs` | 2 |
| T14 | 8 | `cli/auto/plan.mjs`, `cli/test-auto-plan.mjs`, `cli/test-auto-stops.mjs` | 3 |
| T15 | 7 | `cli/auto/view/page.mjs`, `cli/auto/report.mjs`, `cli/test-auto-report.mjs` | 3 |

## Test cases covered

| Case | Requirement | Task |
|---|---|---|
| TC-95 | R2, R3, R14a: the planning task's ids; every scenario's cost (each pool) and `riskScore`, each track and policy's work time, and each lane's cost and work time equal the frozen `/2` golden | T06 (the frozen copy), T08 (the test); it must stay green in T09, T10 and T12 |
| TC-96 | R2, R3, R3a: share 1 and 999; the 1-minute floor; only `.tasks` has attempts (seen through `activitiesOf`) | T08 |
| TC-97 | R4: a sizing of 1 task plans 2; `.spec`, `.tasks` and `.T2.work` | T08 |
| TC-98 | R5, R3a: `checks` on the Autopilot tracks, none on classic; review + checks = the old review (seen through `activitiesOf`) | T09 |
| TC-99 | R6, R7, R8: `workTimeMin` per k, the sum of `budgets` times, `hardStopAt.timeMin`; not available | T10 |
| TC-100 | R11, R12: `/2` and `/9` refused; the `/3` field cases (empty and mis-summed `budgets` too), at `choose` and in the `decision` row; one classic case; `workTimeMin` 0 fails closed at the first check | T14 |
| TC-101 | R1, R13, R14: `buildInputs`; the fixture (and the golden's `inputsSha`); 0 and 1000 refused; missing or not available → time and cost not available | T04, T06, T08 |
| TC-102 | R17: W2 at 380, S6 at 760, W1 and S6 on cost; `planned` 380; no W2 at a `timeMin` of 300 | T07 |
| TC-103 | R15, R16: 12 + 30 = 42 minutes; a `review` with no whole `elapsedMin` refused | T05 |
| TC-104 | R10: every step of a one-repo and a two-repo lane, the shares, every null case (a bad task count and a bad entry too) | T13 |
| TC-105 | R18 to R23: the input words, the kind words (`spec`, `tasks`, `checks` in T03; `agent-review` in T11), the number form, the row, the trace, not available, an older plan, and one plan to the byte | T03, T11, T15 |
| TC-106 | R17: `noticeText` for W2 on work time; the trigger words unchanged | T07 |
| TC-02 (this change) | R17: a `workTimeMin` of 4.5, then "not available", fires W2 and S6 naming the value | T07 |
| TC-04 (this change) | R16: a review of 60000 µ$ and 12 min plus a lost session (900000 µ$, 40 min) → 960000 µ$ and 52 min | T05 |
| TC-23 (this change) | R15: the `review` record round-trips with `elapsedMin`; without it, refused | T05 |
| TC-30 (this change) | R9: `formulaVersion` `autopilot-model/3` | T12 |
| TC-32 (this change) | R7: each named scenario's `budgets` sum to its cost and its `workTimeMin` | T10 |
| TC-61 (this change) | not this story's: S10 writes the `review` record; here only its required `elapsedMin` (R15) | T05 (the field); S10 (the case) |
| TC-75 (this change) | not this story's: S11's merge refusals; here only the `review` record's field (R15) | T05 (the field); S11 (the case) |

| Criterion | Tasks |
|---|---|
| C1 the planning task | T06, T08 |
| C2 at least 2 tasks | T08 |
| C3 the checks activity | T09 |
| C4 `workTimeMin` and `hardStopAt` | T08 and T09 (the kinds), T10 |
| C5 the version | T02, T12, T14 |
| C6 the new input | T03, T04, T06, T08 |
| C7 the usage check | T05, T07 |
| C8 the unit budget | T13 |
| C9 the report | T03, T11, T15 |
| C10 nothing else | every task |

## Tasks

<!-- yad:tasks -->
## T01 — the spec
**Files:**
- `specs/EP-autopilot-run-budgets-S01/spec.md`
- `specs/EP-autopilot-run-budgets-S01/link.md`

**Covers:** none (the spec every later task links to). Wave 0; needs nothing.

**Done when:** both files are on `main`, `link.md` names the contract hash in `contract-lock.json`, and the
`spec-link` gate passes on a later commit whose `Task` trailer names a task of this story. No code changes. This
task merges before any other branch is opened.

## T02 — the tests read the formula version from the model
**Files:**
- `cli/test-auto-plan.mjs`
- `cli/test-auto-stops.mjs`
- `cli/test-auto-intake.mjs`

**Covers:** the ground for C5 (R9, R12), so T12 and T14 stay at 3 files. Wave 1; needs T01. Test files only.

**Done when:**
- `test-auto-plan.mjs`: the "a newer version is refused" case (`:1273-1274`) uses `autopilot-model/9` in place of
  `/3`; the two places that put back a current plan (`:1367`, `:1678`) write `M.FORMULA_VERSION` in place of the
  literal `/2`.
- `test-auto-stops.mjs`: the import at `:1367` also takes `FORMULA_VERSION`; `recordPlan` (`:1386`) defaults to it;
  its hand-built scenario (`:1396`) gains `workTimeMin: 90` and a whole-number `budgets` object that sums to its cost
  and that time.
- `test-auto-intake.mjs`: `planRecord` (`:1089`) writes the model's `FORMULA_VERSION`.
- Every test passes unchanged in meaning at `autopilot-model/2`; the whole suite passes.

## T03 — the report: the new input's words, the checks name and the new kind words
**Files:**
- `cli/auto/view/page.mjs`
- `cli/test-auto-report.mjs`

**Covers:** TC-105 (the inputs panel, the first half of the timeline); C9 (R18, R19 for `spec`, `tasks` and
`checks`). Wave 1; needs T01.

**Done when:** R18 holds, `KIND` has the three new words of R19, with tests:
- the page's data with a timeline whose kinds are edited to `spec`, `tasks` and `checks` (no real plan has them
  before T08 and T09) shows `agent writes the spec`, `agent writes the task list` and `checks run on the task` in
  the table and the bar tips, never the raw kind; `agent-review` still reads as before (T11 changes it);
- `plainName('rates.specSharePermille')` is `Share of the planning task spent on the spec`;
- `accValue('rates.specSharePermille', {value: 667, …})` shows `66.7%`;
- `rangeOf('rates.specSharePermille')` is `[1, 999]`; `invalidWhy` refuses 0 and 1000 and takes 1 and 999;
- the `durations.ci` row reads `Checks on one task (CI)` (the literal at `test-auto-report.mjs:842` changes);
  `ceilingPermille` still reads `Hard stop when a run passes` and `2× plan`.
The input is not yet in `buildInputs`; no count changes. The whole suite passes.

## T04 — the new input in `buildInputs`
**Files:**
- `cli/auto/inputs.mjs`
- `cli/test-auto-plan.mjs`
- `cli/test-auto-report.mjs`

**Covers:** TC-101 (the `buildInputs` half); C6 (R13). Wave 2; needs T02 and T03.

**Done when:** R13 holds, with tests:
- `buildInputs` gives `rates.specSharePermille` = `{value: 667, status: 'provisional', source, note}`, with a source
  that holds no date; the provisional list (`test-auto-plan.mjs:169`) gains it;
- the report tests that pin the input counts move by one, each saying why: 29 → 30 inputs
  (`test-auto-report.mjs:360`), the source bar's estimates 10 → 11 and total 29 → 30, in its counts, label,
  segments and legend (`:713`), `Your estimates 11`
  (`:726`), and the verdict test (`:750`); the "Your estimates" line still reads `You approved these on 2026-12-12`
  (Reading 5).
The model does not read the input yet, so no plan changes. The whole suite passes.

## T05 — a review's minutes count
**Files:**
- `cli/auto/record.mjs`
- `cli/auto/stops.mjs`
- `cli/test-auto-stops.mjs`

**Covers:** TC-04, TC-23, TC-103; C7 (R15, R16). Wave 2; needs T02.

**Done when:** R15 and R16 hold, with tests:
- TC-23: a `review` record with `elapsedMin` is written and read back key for key; with it missing, `"x"`, 1.5 or
  -1, it is refused and nothing is written; `REC_REVIEW` (`:669`) and the other TC-23 tests gain the field;
- TC-04 (`:234`): a `review` of 60000 µ$ and 12 min and a `session` with no `step` or `review` after it (budget
  900000 µ$, 40 min) add 960000 µ$ and 52 min;
- TC-103: a `review` with `elapsedMin` 12 and one with `"x"`, whose unit's budget is 30 min, add 42 min; with no
  budget either, its unit is in `unreadable`;
- a `step` still counts as before (`:793`).
The whole suite passes.

## T06 — the fixture gains the input, and the frozen `/2` golden
**Files:**
- `cli/fixtures/autopilot/inputs.json`
- `cli/fixtures/autopilot/plan.json`
- `cli/fixtures/autopilot/plan-v2.json` (new)

**Covers:** TC-101 (the fixture half), TC-95 (its frozen copy); C1, C6 (R14, R14a). Wave 3; needs T04. Fixtures only.

**Done when:**
- `plan-v2.json` is byte for byte `git show 3cc4bbc3:cli/fixtures/autopilot/plan.json`, made before `plan.json` is
  touched;
- `inputs.json` gains `rates.specSharePermille` (667, `provisional`, the source and note of R13), and only that;
- `plan.json` is rebuilt; only its `inputsSha` changes (the model does not read the input yet);
- the existing golden tests (`test-auto-model.mjs:370`, `:426`; `test-auto-plan.mjs:129`, `:147`) pass unchanged.
The whole suite passes.

## T07 — the usage check measures against work time
**Files:**
- `cli/auto/notify.mjs`
- `cli/test-auto-stops.mjs`

**Covers:** TC-02, TC-102, TC-106; C7 (R17). Wave 3; needs T05.

**Done when:** R17 holds, with tests:
- the hand-built chosen scenarios of TC-01, TC-03, TC-06, TC-07 and TC-51 gain `workTimeMin`;
- TC-102: `timeMin` 700, `workTimeMin` 380, total 4200000 µ$: at 379 min quiet; at 380 W2, its `warning` record's
  `planned` 380; at 760 S6 (`time at 2× the plan`), and not at 700 or 1400; at 4199999 µ$ quiet, 4200000 W1,
  8400000 S6 (`cost at 2× the plan`); with `timeMin` 300 and `workTimeMin` 380, no W2 at 300;
- TC-02: `workTimeMin` 4.5, then "not available", fires W2 and S6 naming the value, never "not judged";
- TC-106: `noticeText` for W2 reads `… · time 385 min of 380 min planned · …`; the trigger words are still `time
  at 1× the plan`, `time at 2× the plan` and `time at the new ceiling`;
- the S11 tests pass unchanged (finish times).
`checkUsage` has no caller outside the tests yet, so no real plan meets it before T10. The whole suite passes.

## T08 — the planning task, and at least 2 tasks
**Files:**
- `cli/auto/model.mjs`
- `cli/fixtures/autopilot/plan.json`
- `cli/test-auto-model.mjs`
- `cli/test-auto-plan.mjs`

**Covers:** TC-95, TC-96, TC-97, TC-101 (the model half); C1, C2, C4 (R1, R2, R3, R4, R6 for `spec` and `tasks`).
Wave 4; needs T06 (and so T02 and T04).

**Why 4 files:** the split moves the classic finish time. Two pins in `test-auto-plan.mjs` hold it: the headline
4660 (`:616`, now 4688) and the design's line `Classic 3 d 5 h` (`:636`, now `3 d 6 h`, as ui-design section 0a
already shows). They fail the moment the model changes, so they change in the same commit. Loosening them in an
earlier task would stop checking the design's text. The commit needs `yad commit --force` (Owner decision 3).

**Done when:** R1–R4 and R3a hold, `AGENT_KINDS` has `spec` and `tasks`, the golden is rebuilt, with tests:
- TC-95: on the worked example, each lane has `<lane>.spec` (kind `spec`) then `<lane>.tasks` (kind `tasks`), no
  `<lane>.T1.work`, and keeps `<lane>.T1.review` and `.T1.stop`; `plan-v2.json` is pinned first: its
  `formulaVersion` is `autopilot-model/2` and its sha256 is
  `1492562c6b73d83daef00694ce724cc27aecc84e33f694391f7a10060eb415bb`, so a rebuild cannot change it; against it,
  every scenario's `costMicroUsd` (each pool) and `riskScore`, each track and policy's work time (R14a), and each
  lane's cost and work time on the named scenarios are equal;
- TC-96, through `activitiesOf` (R3a): at share 1 and at 999, `.spec` gets ⌊x × share ÷ 1000⌋ of task 1's `d`,
  `v36` and each pool's cost, at least 1 minute when task 1 has 2 or more; `.tasks` the rest; both `agent: true`
  with the lane's repo; only `.tasks` has `E`; the two `d`, `v36` and costs add up to the `/2` task 1's (worked out
  in the test from the same inputs); and a 1-minute task gives `.spec` 0 (Reading 2); `riskScore` equal to `/2` is
  the indirect proof that `E` is counted once;
- `activitiesOf` is not in `MODEL_LINE` (`report.mjs:17`), and `plan()` does not call it (the golden byte test,
  `:370`, is the check);
- TC-97: a sizing of `{1, 1, 1}` gives 2 tasks in `breakdown` and `.spec`, `.tasks` and `.T2.work` per lane; the
  hand check (`:29`) is rewritten for 2 tasks, with its new minutes worked out in the test's comment;
- TC-101: the fixture `inputs.json` holds `rates.specSharePermille` with value 667 and status `provisional`; a share
  of 0 or 1000 throws; missing or "not available" makes every scenario's time and cost "not available";
- the tests that read `T1.work` or the old kinds (`:239`, `:263`, `:480`, `:528`, `:562`, `:658`) read the new ids
  and kinds; the `/1` golden test (`:332`) as Reading 9 says, with the classic headline 4688; the R13a test
  (`:736`) is removed (Reading 7);
- `test-auto-plan.mjs:616` and `:636` as above.
The whole suite passes.

## T09 — the checks activity
**Files:**
- `cli/auto/model.mjs`
- `cli/fixtures/autopilot/plan.json`
- `cli/test-auto-model.mjs`

**Covers:** TC-98; C3, C4 (R5, R6 for `checks`). Wave 5; needs T08.

**Done when:** R5 holds, `AGENT_KINDS` has `checks`, the golden is rebuilt, with tests:
- TC-98, through `activitiesOf` (R3a) for `repo`, `agent`, `d`, `v36`, cost and `merge`, and through the timeline
  for the order: on each Autopilot track every task has `<lane>.T<k>.checks` (kind `checks`, `repo: null`,
  `agent: true`, cost 0 in each pool, the `d` and `v36` of `durations.ci`) after its work (`.tasks` for task 1) and
  before its review; the review's `d` and `v36` plus the checks' equal the `/2` review's (worked out in the test);
  the review keeps `merge: true`; classic has no `checks` activity; `timeP90Min` moves only where `timeMin` moves;
- TC-95 still passes; the tests that count activities or budgets entries read the new counts.
The whole suite passes.

## T10 — work time and the hard stop
**Files:**
- `cli/auto/model.mjs`
- `cli/fixtures/autopilot/plan.json`
- `cli/test-auto-model.mjs`

**Covers:** TC-99, TC-32; C4 (R7, R8). Wave 6; needs T09.

**Done when:** R7 and R8 hold, the golden is rebuilt, with tests:
- TC-99: `workTimeMin` is the same for every k of one track and policy, equals the sum of `budgets` times on each
  named scenario, and `hardStopAt.timeMin` is `⌊workTimeMin × 2000 ÷ 1000⌋`; a duration not available gives
  `workTimeMin` "not available" (and `hardStopAt.timeMin` too); `budgetsOf`'s sum check holds;
- TC-32: each named scenario's `budgets` sum to its cost and its `workTimeMin`;
- the schema test (`:263`) lists `workTimeMin`; TC-95 now reads `workTimeMin` on the `/3` side.
The page's trace is out of date until T15 (see Plan). The whole suite passes.

## T11 — the report: the review's kind word, on the real timeline
**Files:**
- `cli/auto/view/page.mjs`
- `cli/test-auto-report.mjs`

**Covers:** TC-105 (the rest of the timeline); C9 (R19 for `agent-review`). Wave 6; needs T09 and T04.

**Done when:** `agent-review` reads as R19 says, with tests: on the worked example's page, the timeline's table and
bar tips show
`agent writes the spec`, `agent writes the task list` and `checks run on the task` for the `.spec`, `.tasks` and
`.T<k>.checks` rows, `agent reviews the task PR, merge` for a review, the ids as they are, and the other kinds as
before. The whole suite passes.

## T12 — the formula version
**Files:**
- `cli/auto/model.mjs`
- `cli/fixtures/autopilot/plan.json`
- `cli/test-auto-model.mjs`

**Covers:** TC-30; C5 (R9, R11). Wave 7; needs T10 (and T02).

**Done when:** R9 holds, the golden is rebuilt (only `formulaVersion` changes), and:
- TC-30: the schema test (`:265-266`) reads `autopilot-model/3`;
- the version tests T02 made read the constant, so they pass unchanged at `/3` (the refusal of a `/2` plan is
  pinned by task T14);
- TC-95, TC-98 and TC-99 still pass.
The whole suite passes.

## T13 — the unit budget
**Files:**
- `cli/auto/model.mjs`
- `cli/test-auto-model.mjs`

**Covers:** TC-104; C8 (R10). Wave 8; needs T12.

**Done when:** R10 holds, with tests:
- TC-104, on a hand-built plan: a one-repo story with 3 planned tasks (`.spec` 200000 µ$ / 40 min, `.T2.work`
  500001 / 175, `.T3.work` 500000 / 176; `.checks` 10, 10 and 11 min) gives `implement` {1000001, 351} with share
  {500000, 175}, `checks` {0, 31} with share {0, 10}, `spec`, `tasks` and `review` their sums with share null, `pr`
  and `merge` {0, 0}; a two-repo story with 2 planned tasks in each repo is found by story and repo (its
  `@<repo>` ids);
- every null case: a bad unit, an unknown lane (`pr` and `merge` too), a lane whose `tasks` is 1, 2.5, "x" or
  missing, an unknown scenario, `budgets` "not available" or an array (every step, Reading 6), a missing activity,
  and an entry that is inherited (from `Object.prototype`), a string, or has a `costMicroUsd` or `timeMin` of 1.5, -1 or
  "x";
- on the worked example's Build balanced scenario, the units of each lane sum to that lane's budgets;
- `unitBudget` reads nothing outside its arguments (the purity test, `:44`, still passes).
The whole suite passes.

## T14 — `choose` and the `decision` row need work time and budgets
**Files:**
- `cli/auto/plan.mjs`
- `cli/test-auto-plan.mjs`
- `cli/test-auto-stops.mjs`

**Covers:** TC-100; C5 (R11, R12; Reading 10). Wave 8; needs T12, T07 and T08.

**Done when:** R12 holds, with tests:
- TC-100, through the CLI: plans of `autopilot-model/2` and `/9` give `YAD-AUTO-DECISION` "made by an older planner
  (<version>)", then "plan again"; `/3` plans whose chosen scenario has `workTimeMin` 4.5, `workTimeMin` "not
  available", `budgets` "not available", `budgets` `{}`, `budgets` `[]`, or `budgets` whose costs or times do not
  sum to the scenario's give `YAD-AUTO-NO-PLAN` with `fields` naming it;
- one classic case: a classic scenario with `budgets` "not available" is refused the same way (Reading 10);
- `workTimeMin` 0 with `budgets` that sum to it: the `decision` row passes, then `checkUsage` on the first usage
  fires W2 and S6 at once (`atLeast`, `stops.mjs:303`): it fails closed;
- the same plans, each with a `decision.json` whose `planSha` matches, fail the `decision` row naming the version or
  the field (`test-auto-stops.mjs`, with `recordPlan`);
- the "not available" case (`test-auto-plan.mjs:1117`) names the fields it now finds.
The whole suite passes.

## T15 — the report: the hard stop
**Files:**
- `cli/auto/view/page.mjs`
- `cli/auto/report.mjs` (`MODEL_LINE` gains `FORMULA_VERSION`)
- `cli/test-auto-report.mjs`

**Covers:** TC-105 (the rest); C9 (R20, R21, R22, R23). Wave 7, beside T12 (their files are disjoint); needs T10
and T11. It does not wait for T12: its older-plan test uses `autopilot-model/1`, never the constant, so it passes
before and after T12.

**Done when:** R20–R23 hold, with tests:
- the page reads the version through `Model.FORMULA_VERSION`, and the model-names test (`:1154`) passes;
- the formatter gives `45 min`, `12 h 40 min` and `126 h 05 min` for 45, 760 and 7565;
- on the worked example's page, the "Hard stop at" row's three cells and the trace's three lines read as R21 and
  R22, with the numbers worked out from the plan (not the design's samples);
- a scenario with `workTimeMin` "not available" reads `not available · $…`, `  time = not available`, and the
  Difference cell's short form;
- a plan whose `formulaVersion` is `autopilot-model/1` reads `not available: plan again`, with no trace button, and
  every other row as before;
- the page's plan equals the CLI's, to the byte (the TC-37 test, `test-auto-report.mjs`, on the current plan).
The whole suite passes.
<!-- /yad:tasks -->
