# Spec — EP-autopilot-S02: the one pure planning model for both tracks

## Problem

Autopilot must say what a goal will cost in time, money and the owner's attention, on both tracks
(Autopilot and classic), before anyone chooses. The same inputs must give the same plan, to the byte,
on any machine and inside the offline report page. The worked example in the Product
(`research/autopilot/worked-example/`) proves the method, but it lives outside the engine and its output
does not have the contract's field names. This story brings the model into the engine as one pure file.

## Requirements

- **R1. One pure file.** `cli/auto/model.mjs` exports `plan(inputs, calibration)`, `stableStringify`,
  plus helpers (`breakdown`, `attempts`, `isNotAvailable`, `sha256`, `inputsSha`, `FORMULA_VERSION`,
  `NA`, `SIZING_V1`). It has no `import`, and uses no `Date`, `Math.random`, `performance`, `process`,
  `Intl`, `Math.exp`, `Math.log` or `Math.pow`. Every division rounds down; every number in the output
  is a whole number. Every sort that could tie ends on an id compared by code unit (never
  `localeCompare`).
- **R2. Sizing table v1** (`breakdown`). Items are sorted by priority (P0 first, none last), then by
  issue number, then by ref. One item is one story. Stories go into epics of at most 5
  (`sizing.maxStoriesPerEpic`, default 5). Tasks per story are the three-point mean of
  `sizing.tasksPerStory` (default `{1, 1, 8}` → 2), at least 1. The route is `chore` when every item is a
  bug, enhancement or tech debt (an item with no type counts as an enhancement), else `analysis-first`.
  A story's repo is its item's `repo`, else `goal.repo`.
- **R3. The method, ported unchanged:** the activity network per track and policy (Shape steps of the
  route, each `author` → gate; per task `work` → review → [Autopilot] `owner-stop`; one `Z.deploy`),
  PERT means and variance, expected attempts from rework, the critical path, the serial schedule for
  every k from 1 to `resources.kMax` with `resources.lanesPerRepo` agents per repo, cost per vendor pool,
  owner actions, the Pareto set and the `fastest`, `cheapest` and `balanced` picks per track. For the
  `analysis-first` route the Shape steps are `analysis`, `epic`, `architecture`, `ui-design`, `stories`.
- **R4. Contract-shaped output.** `plan()` returns
  `{formulaVersion, calibrationVersion, inputsSha, breakdown, scenarios, tracks}`:
  - `scenarios`: every option, sorted by `id`, each with the contract's fields: `id`
    (`<track>/<policy>/k<agents>`), `track`, `policy`, `agents`, `timeMin`, `timeP90Min`,
    `costMicroUsd: {claude, openai, total}`, `limitShare`, `ownerActionsPermille`, `unreviewedMerges`,
    `riskScore`, `hardStopAt: {costMicroUsd, timeMin}`.
  - Each scenario that a track names carries `timeline`: `[{id, kind, start, finish, critical}]`, sorted
    by `id`, ids and kinds in the contract's forms.
  - `tracks.<track>`: `{fastest, cheapest, balanced}` (scenario ids) and `pareto` (ids).
  - The research names map as `ui-design.md` lists: `risk.expectedOwnerActionsPermille` →
    `ownerActionsPermille`, `risk.mergesWithoutHumanReview` → `unreviewedMerges`, `risk.score` →
    `riskScore`, `shareOfWeeklyLimitPermille` → `limitShare`.
- **R5. Versions and hash.** `formulaVersion` is `autopilot-model/1`. `calibrationVersion` is the
  `calibration` argument's, else `inputs.calibrationVersion`, else `"not available"`. `inputsSha` is the
  sha256 (64 hex digits) of `stableStringify(inputs)`, computed by a pure sha256 inside the file. S05 must
  therefore write `inputs.json` with `stableStringify`, so the file's own sha256 equals `inputsSha`.
- **R6. Not available stays not available.** An input is not available when its status is
  `not-available` (or `not available`, as the worked example writes it), its value is that word, or it
  is missing. It never becomes a number in the fields it feeds:

  | Input | Fields that read `"not available"` |
  |---|---|
  | any `durations.*` used | `timeMin`, `timeP90Min`, `hardStopAt.timeMin`, `limitShare`; the timeline's `start`, `finish`, `critical` |
  | `rates.rework.*`, `rates.sonnetReworkFactor` (when used) | the time fields above, every cost pool, `riskScore` |
  | `rates.stopPerTask` (Autopilot) | the time fields above, `ownerActionsPermille` |
  | `rates.sameVendorReviewPenaltyPermille` (same-vendor review only) | `riskScore` |
  | `tokens.*`, `prices.<model>` | the cost pool it feeds (an unknown price: both pools), `total`, `hardStopAt.costMicroUsd`, `limitShare` when it is the Claude pool |
  | `zTable` | `timeP90Min` |
  | `ceilingPermille` | `hardStopAt` (both fields) |
  | `resources.weeklyCapacityMicroUsd` or `resources.fiveHourCapacityMicroUsd` | `limitShare` |

  Ranking: the Pareto set and the picks of a track are taken over the options known on every objective
  (time, total cost, risk) that any option of the track knows, so an unknown value never wins over a known
  one. When no option knows them all, only the objectives every option knows are ranked, over all options.
  Ties by id, as before.
  Structural inputs: `sizing.*` not available → the table v1 defaults; `resources.kMax` not available →
  `lanesPerRepo × the repos touched`; `resources.lanesPerRepo` not available → `plan()` throws.
- **R7. `limitShare`.** `{fiveHourPermille, weekPermille}` when both capacities are known (and the time
  and Claude cost are known), else `"not available"`. `weekPermille` = ⌊1000 × Claude µ$ ÷ weekly
  capacity µ$⌋ (analysis, F-limits). `fiveHourPermille` = ⌊1000 × the largest Claude µ$ booked at
  activity starts in any 300-minute window ÷ the 5-hour capacity µ$⌋ (see Open points).
- **R8. Stable form.** `stableStringify` sorts keys at every level, indents by two spaces and ends with one
  newline, as the worked example does.

## Open points for the owner

1. **The golden test compares field by field, not byte for byte, with the research `plan.json`.** The
   research output has the old names and no `scenarios`, `calibrationVersion` or `inputsSha`, so the
   contract-shaped output cannot equal its bytes. The test maps every research field to its contract
   name (R4) and checks every option, pick, Pareto list, timeline and breakdown. A second golden, the
   engine's own `plan.json` from the same inputs, pins the full output by sha256.
2. **`fiveHourPermille` has no formula in the analysis.** R7 uses a peak-window share. It only shows when
   both capacities are known, which no worked-example input has, so no golden depends on it. The owner
   may change the formula before S04 feeds real capacities.
3. **Extra fields kept:** `breakdown` (the report's masthead counts) and `track`/`policy`/`agents` on each
   scenario. Dropped from the research: `criticalPathMin`, `timeP80Min`, `warnAt` (equal to the plan),
   `risk.sameVendorReview`.
4. **The `analysis-first` network** (R3) uses the route's steps from `cli/lifecycle/defaults/2.json`;
   `test-cases` is left out, as a parallel, non-blocking track. A classic gate wait with no measured value
   for a step reads "not available".

## Tests (`cli/test-auto-model.mjs`, new; TC-09 to TC-16)

- Golden (TC-09): field by field against the research `plan.json`; sha256 against the engine's
  `plan.json`.
- Determinism (TC-10): child processes under other `TZ`, `LANG` and working folders, one sha256.
- Hand check (TC-11): one issue, one task, classic, 1 agent → 3,790 minutes, all critical.
- Purity (TC-12): the source has no `import` or banned call; the output has only whole numbers, no
  `null`.
- Ties (TC-13), sizing (TC-14), not available (TC-15), schema (TC-16), sha256 against `node:crypto`.

<!-- yad:tasks -->
## T01 — the worked example as fixtures

**Files:** `cli/fixtures/autopilot/inputs.json`, `cli/fixtures/autopilot/worked-plan.json`

**Done when:** the research `inputs.json` and `plan.json` are in the engine's test data, unchanged.

## T02 — the model

**Files:** `cli/auto/model.mjs`, `cli/test-auto-model.mjs`, `package.json`

**Done when:** R1 to R8 hold, TC-11 to TC-16 pass, and `cli/test-auto-model.mjs` runs in `npm test` and
in the coverage run.

## T03 — the golden plan and the determinism test

**Files:** `cli/fixtures/autopilot/plan.json`, `cli/test-auto-model.mjs`

**Done when:** TC-09 and TC-10 pass.
<!-- /yad:tasks -->
