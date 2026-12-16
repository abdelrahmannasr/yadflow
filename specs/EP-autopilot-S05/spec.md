# Spec — EP-autopilot-S05: `yad auto plan`, `choose` and `status`, and the first test on the 9 engine issues

## Problem

S02 built the pure model, S03 the goal intake, S04 the calibration and the plan limit. Nothing yet joins
them: the owner cannot plan a real goal, record a choice, or see a goal's state. The plan must also be
shown to give the worked example's answer on the 9 open engine issues, so the owner can trust it.

## Requirements

- **R1. The decision record, one writer.** `cli/auto/record.mjs` is the only code that writes under a
  Product's `autopilot/` folder (and `docs/autopilot/`).
  - `goalIdOk(id)`: `G-<slug>`, slug = lower-case letters and digits in `-`-separated words, at most 64
    characters in all. Anything else is refused before any path is built from it.
  - `writePlanRecord(root, goalId, { goal, inputsText, planText, page })` writes `autopilot/<id>/goal.json`,
    `inputs.json`, `plan.json` and `docs/autopilot/<id>.md`, each atomically (no linked folder followed).
  - `writeDecision(root, goalId, decision)` writes `autopilot/<id>/decision.json`.
  - `writeAutopilotFile(root, rel, text)` for the other files under `autopilot/` (S04's
    `calibration.json` now goes through it).
  - `readPlanRecord(root, goalId)` → `{ plan, planText, planSha, inputs, goal, decision }` or null when
    `plan.json` is missing or unreadable; `readRunLog(root, goalId)` → the parsed lines of `run-log.jsonl`.
  - JSON is written with S02's `stableStringify` (sorted keys, two spaces, one final newline).
- **R2. The inputs.** `cli/auto/inputs.mjs` `buildInputs({ goal, calibration, limits })` → the model's
  inputs. Every input under `sizing`, `durations`, `rates`, `tokens`, `prices`, `resources`,
  `ceilingPermille` and `zTable` is `{ value, status, source }`:
  - **Calibrated** (`measured`, source `autopilot/calibration.json#<path>`): p10/p50/p90 map to the
    model's a/m/b. `durations.taskWork` ← `build_task_prs.<repo>.work_before_pr_min`;
    `durations.classicPrWait` ← `…pr_open_to_merge_min`; `durations.classicGateWait.<step>` ←
    `shape_review_gates.<step>` for the route's Shape steps; `durations.deployWait` ←
    `deploy.merge_to_release_min`; `rates.rework.{tasks,implement}` ← `build_trust_verdicts.<step>.rework_permille`;
    `sizing.maxStoriesPerEpic` ← `reference_class_reported_chore.stories_per_epic.p90`;
    `sizing.tasksPerStory` ← `reference_class_reported_chore.tasks_per_story`; `tokens.perTaskPr` ← the
    `per_merged_pr` of the newest `tokens.monthly` month **before** the calibration's own month (a full
    month).
  - **Measured by a nearby measure** (`measured-proxy`, D12): `durations.ownerStopResponse` ← the PR wait
    (`pr_open_to_merge_min`), as the worked example does; `tokens.review` ← the p50 of
    `tokens.codex_sessions`.
  - `<repo>` is the goal's repo: the repo with the most items, ties by name.
  - **Provisional** (`provisional`, source naming the owner's approval of 2026-12-12): the 8 values the
    owner approved (`shapeAuthor`, `agentGateReview`, `ci`, `agentPrReview`, `sonnetReworkFactor` 2,
    `stopPerTask` 200‰, `lanesPerRepo` 3, `ceilingPermille` 2000), the planning share `tokens.planShare`
    (300‰) and the same-vendor review penalty `rates.sameVendorReviewPenaltyPermille` (500‰), each with a
    source that says why it is not measured.
  - **Derived:** `resources.kMax` = lanesPerRepo × the repos touched (the Product and the items' repos);
    `sizing.storiesPerIssue` = 1 (sizing table v1).
  - **Published:** the price table (`prices.opus`, `sonnet`, `gpt-6.2-sol`, tenths of a dollar per million
    tokens) and `zTable`, each with its source.
  - **The plan limit:** `resources.weeklyCapacityMicroUsd` and `fiveHourCapacityMicroUsd` as S04's
    `planLimits` gives them, with their status.
  - **Not available:** a calibrated input whose figure is missing (no calibration file, a repo with no
    PR figures, a measure that reads "not available") is `{ value: "not available", status:
    "not-available", source: <what is missing> }`, never a guess. The model then reads "not available" in
    the fields it feeds (S02 R6).
  - Structure, unwrapped, as the model reads it: `goal` (`source`, `items` `[{ref, repo, type, priority}]`),
    `classicPolicy`, `policies` (the worked example's three), `formulaVersion`, `calibrationVersion`.
  - No clock value is written into the inputs.
- **R3. Pricing the spend** (S04 open point 1). `spendMicroUsd(tokensByModel, prices)` prices this
  machine's Claude Code tokens per model (S04 `claudeTokensSince`) with the price table: µ$ =
  ⌊Σ tokens × price ÷ 10⌋. A model id matches a price when it equals, or starts with, the price's
  `model`. Any tokens of a model with no price → the spend is not known, and so the window's capacity is
  "not available". `yad auto plan` reads the samples, takes each window's start from them
  (`windowStarts`), prices the tokens since then and hands both spends to `planLimits`. With no readings
  no session log is opened.
- **R4. Overrides.** The planner may propose an override `{ref, field, value, reason}`. It is applied
  only when its `ref` is named by `--accept-override`; every proposal is written to `inputs.json`
  `overrides` with `accepted` (true or false). An accepted override sets the named field of the item with
  that ref (`type` or `priority`). A `--accept-override <ref>` that names no proposal is refused before
  anything is written. See open point 1 for what proposes them.
- **R5. `yad auto plan <goal> [--id <goal-id>] [--html] [--accept-override <ref>…]`** (lock on):
  1. the goal through S03 `readGoal`; a refusal (`YAD-AUTO-TOO-LARGE`, `YAD-AUTO-REPO`,
     `YAD-AUTO-SOURCE`, or a usage error) is answered with its fields and terminal line, and **nothing is
     written**;
  2. the calibration from `autopilot/calibration.json` (missing → a warning, and the calibrated inputs
     are not available), the limits (R3);
  3. the inputs (R2, R4), frozen: `inputs.json` = `stableStringify(inputs)`; `inputsSha` is its sha256,
     the same value the model puts in `plan.json`;
  4. `plan(inputs)`, written as `plan.json` = `stableStringify(plan)`; `planSha` = its sha256;
  5. `goal.json` = `{goalId, source, refs: [{ref, repo, type, priority, unclear}], readAt}`;
  6. the link page `docs/autopilot/<goal-id>.md`: the goal, the plan sha256, the record folder, and the
     command that opens the report again.
  - The goal id is `--id`, else `G-` + a slug of the goal (at most 64 characters; a long goal is cut and
    ends with 8 hex digits of its sha256).
  - The answer: `goalId`, `source`, `items` (count), `unclear` (refs), `overrides` (every proposal, with
    `accepted`), `inputsSha`, `planSha`, `formulaVersion`, `calibrationVersion`, `scenarios`, `tracks`
    (the picks), `report` (null: `--html` is wired in S06), `record` (`autopilot/<goal-id>`), `stopped`.
  - The terminal, as `ui-design.md` writes it:
    `✓ planned <goal-id>: <n> items → <epics> epics, <stories> stories`, then
    `  Autopilot balanced <time> · <cost> · <acts> of your actions`,
    `  Classic <time> · <cost> · <acts> of your actions`, `  report: <path>` (only with a report), and
    `  next: yad auto choose <goal-id> --track autopilot|classic (you run it)`. Time as the design's page
    writes it (`3 d 5 h`, `5 h 9 min`, `9 min`), cost in dollars with cents, actions with one decimal at
    most; "not available" where the plan says so. Whole-number arithmetic only.
- **R6. `yad auto choose <goal-id> --track autopilot|classic [--scenario <id>]`** (human-only):
  - no `plan.json` for the goal → `YAD-AUTO-NO-PLAN`;
  - `--track` other than the two → a usage refusal; `--scenario` must be the id that `fastest`, `cheapest`
    or `balanced` names on that track (D13), anything else is refused, naming the three; with no
    `--scenario` the track's `balanced` is chosen;
  - while stopped, `--track autopilot` → `YAD-AUTO-STOPPED` with the stopped line (S07); classic still
    answers, with `stopped: true`;
  - writes `decision.json` = `{goalId, track, scenario, planSha, choseBy, date}`: `planSha` is the sha256
    of `plan.json` as it is now; `choseBy` the platform login, else git `user.name`, else null; `date` the
    day (YYYY-MM-DD);
  - the answer: `goalId`, `track`, `scenario`, `planSha`, `decision` (path), `stopped`. Choosing classic
    writes only `decision.json`.
- **R7. `yad auto status <goal-id>`** (read): `goalId`, `planSha`, `decision` (the record, or null),
  `stopped`, `lock` (`{flag, env, token}`), `actuals` (null: no run exists in this epic), `checks` (the
  sorted, unique `rule` ids of the `warning` and `stop` records in `run-log.jsonl`; `[]` with none). No
  plan → `YAD-AUTO-NO-PLAN`. A decision made for another plan sha is said in a warning.
- **R8. The guards.** `choose` is human-only (S01's class; the guard refuses it from an agent). The
  file-edit hook (`ledger-guard`) refuses an agent's Write/Edit/MultiEdit of `autopilot/<any>/decision.json`.
- **R9. Wiring.** `--id`, `--track`, `--scenario` take a value and `--accept-override` is a list
  (`cli/argv-flags.mjs`); `bin/yad.mjs` passes them, with the goal or goal id as the third word.
- **R10. Classic is unchanged.** With the lock off nothing here runs; the Product gates `pr-title` and
  `ledger-guard` accept a commit of `autopilot/` and `docs/autopilot/` with no new rule.

## Open points for the owner

1. **What proposes an override.** The epic says "the planner may propose an override", and the analysis
   gives an AI estimate as the example ("#788 looks like a contract change"). The CLI has no AI, and no
   file says which rule proposes one. This story builds the mechanism (R4: proposals in the answer and in
   `inputs.json` with `accepted`, applied only on `--accept-override`) with **no built-in proposer**: the
   proposer is a parameter, empty in the CLI, and the tests pass one. Who proposes (an agent through a
   file or flag, or a fixed rule) is the owner's choice.
   **Settled (owner, 2026-12-16):** the mechanism ships as it is, and what proposes an override is deferred
   to a later story. Criterion 4 and TC-32 are met for the mechanism; the proposer is deferred by the
   owner's decision.
2. **"Every input is `{value, status, source}`"** covers the model's value inputs (R2). `goal`,
   `policies`, `classicPolicy`, `formulaVersion` and `calibrationVersion` stay unwrapped, because the
   model reads them as they are.
3. **`ownerStopResponse` is `measured-proxy`**, as the worked example and D12 have it (the owner's PR
   wait stands in for a stop's response time). The 8 `provisional` values are the 8 the worked example
   has.
4. **A goal over several repos** takes its task figures from the repo with the most items (ties by name);
   the model has one task-time input.
5. **TC-29 compares field by field, not byte for byte.** The plan's `inputsSha` differs from the
   engine's `plan.json` fixture, because `inputs.json` now also holds the item repos and the overrides.
   Every other field equals the fixture's; `inputsSha` equals the sha256 of the written `inputs.json`.
6. **`--html`** is accepted and answers `report: null` until S06 builds the page.
7. **The guard refuses any shared-list writer naming `decision.json`** (`autopilot/<goal-id>/decision.json`,
   the TOKEN_WRITERS list), including reads through those programs such as `sed -n p` and
   `cp decision.json <elsewhere>`. Accepted (owner, 2026-12-16), the same as S01's token rule. `cat`, `rg`,
   `jq`, `git show` and `git add` still pass.

## Tests (`cli/test-auto-plan.mjs`, new; own HOME, fake `gh`, temp git Products; no network)

- TC-29: `yad auto plan issues:engine#730,… --id G-engine-nine --json` on a frozen fixture of the 9
  issues (fake `gh`) and the worked example's calibration → `plan.json` equals the fixture plan field by
  field; the four files written; every contract field in the answer.
- TC-30: the same without `--json` → the design's lines.
- TC-31: `inputs.json`: every value input `{value, status, source}`; the 8 provisional values, 300‰ and
  500‰ `provisional` with a source; the limit capacities with S04's status.
- TC-32: an injected proposal: without `--accept-override` listed, not applied, `accepted: false`; with it,
  applied and `accepted: true`; an unknown ref refused, nothing written.
- TC-33: `choose` balanced, a plain option refused, classic, no plan → `YAD-AUTO-NO-PLAN`.
- TC-34: the guard refuses `yad auto choose …`; the hook refuses an agent edit of `autopilot/G-x/decision.json`.
- TC-35: `status` after a choice; `checks` from a run log.
- TC-36: `pr-title.sh` (`--profile product`) and `ledger-guard.sh` (verified ledger) pass a commit of
  `autopilot/G-x/*` and `docs/autopilot/G-x.md`; an `epics/` path is still refused (the control).
- TC-45: stopped → `choose --track autopilot` refused `YAD-AUTO-STOPPED`; classic, `plan`, `status` answer
  `stopped: true`.
- TC-18 to TC-20 through the CLI: too large, a repo not connected, a failed read → the refusal and
  nothing under `autopilot/` or `docs/autopilot/`.
- Pricing (R3), the month rule, not-available inputs, the goal id rules, the record writer.

<!-- yad:tasks -->
## T01 — the spec

**Files:** `specs/EP-autopilot-S05/spec.md`, `specs/EP-autopilot-S05/link.md`

**Done when:** the spec and its link are committed.

## T02 — the decision record writer

**Files:** `cli/auto/record.mjs`, `cli/test-auto-plan.mjs`, `package.json`

**Done when:** R1 holds, its tests pass, and `cli/test-auto-plan.mjs` runs in `npm test` and the coverage run.

## T03 — the calibration is written through the record writer

**Files:** `cli/auto/calibrate.mjs`, `cli/test-auto-plan.mjs`

**Done when:** `writeCalibration` writes through `record.mjs` and S04's tests still pass.

## T04 — the frozen fixtures

**Files:** `cli/fixtures/autopilot/calibration.json`, `cli/fixtures/autopilot/engine-nine.json`

**Done when:** the worked example's calibration (in S04's shape) and the 9 issues as read on 2026-12-12
are in the engine's test data.

## T05 — the inputs, the spend and the overrides

**Files:** `cli/auto/inputs.mjs`, `cli/test-auto-plan.mjs`

**Done when:** R2, R3 and R4 hold, and TC-31 and TC-32's mechanism pass.

## T06 — plan and choose

**Files:** `cli/auto/plan.mjs`, `cli/test-auto-plan.mjs`

**Done when:** R5 and R6 (but the stopped refusal) hold through `runPlan` and `runChoose`.

## T07 — route plan and choose, and their flags

**Files:** `cli/auto.mjs`, `cli/argv-flags.mjs`, `cli/test-auto.mjs`

**Done when:** `yad auto plan` and `choose` are routed with the lock on, the flags parse, and S01's tests pass.

## T08 — the CLI and the first test

**Files:** `bin/yad.mjs`, `cli/test-auto-plan.mjs`

**Done when:** R9 holds and TC-29, TC-30, TC-33 and the CLI half of TC-18 to TC-20 pass through `yad`.

## T09 — the hook guards decision.json; the Product gates

**Files:** `cli/hook.mjs`, `cli/test-auto-plan.mjs`

**Done when:** R8 and R10 hold, and TC-34 and TC-36 pass.

## T10 — status

**Files:** `cli/auto/plan.mjs`, `cli/test-auto-plan.mjs`, `specs/EP-autopilot-S05/spec.md`

**Done when:** R7 holds through `runStatus`, and TC-35 passes.

## T11 — route status, and the stop switch (after S07 is on main)

**Files:** `cli/auto.mjs`, `cli/test-auto.mjs`, `cli/test-auto-plan.mjs`

**Done when:** `yad auto status` is routed, the stopped parts of R5 and R6 hold (and `calibrate` answers
`stopped`), S01's tests pass, and TC-45 passes.
<!-- /yad:tasks -->
