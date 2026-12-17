# Spec — EP-autopilot-contract-update-S01: tests that pin each changed contract row

Story: `EP-autopilot-contract-update-S01` (change epic `EP-autopilot-contract-update`), engine repo.
Contract: the re-locked `contract.md` (`sha256:6ce542ed…`), the rows changed on 2026-12-16. Architecture
decisions D14 to D21.

## Problem

The owner's build decisions of 2026-12-16 re-locked the Autopilot contract to say what the shipped code was
believed to do. Several of the changed rows have no test, or only a test that checks part of the row. Without
a test per row, the contract and the code can drift apart again with every suite still green.

This story adds or renames tests. If a new test shows the code doing something other than the contract, the build
halts for the owner: neither the code nor the test is changed to make them agree until the owner decides.

The one halt so far (2026-12-17): `maskTrigger` kept three subcommand words when the program name was left out (not
a plain word), and the contract allows at most two. The owner kept the contract, so T03 fixes the code: only the
subcommand words count toward the limit of two. The R7 test is not changed.

## Requirements

Each test names, in its title, the contract row (`contract: …`) or the test case (`TC-…`) it pins. The expected
values are typed from the contract text, never read from the code's own constants.

- **R1 — breakdown (D14).** `plan.json` holds `breakdown` with exactly the keys
  `{ epics: [{id, stories: [{id, ref, repo, tasks}]}], route, tasksPerStory }` at every level, for the model and
  for the file `yad auto plan` writes. `plan.json` holds exactly the fields its row names.
- **R2 — the tracks (D14).** `plan.json` and the `plan` answer hold `tracks.autopilot` and `tracks.classic`, each
  with exactly `fastest`, `cheapest`, `balanced` and `pareto`. `pareto` is sorted by id; it is exactly the set no
  other scenario of the track beats on the objectives the track knows, with the fewest agents kept among exact
  ties; a scenario with one of those objectives "not available" is left out; the three named scenarios are in it.
- **R3 — milestone number (D15).** With a fake GitLab holding a milestone whose global id is `n` and another
  whose iid is `n`, `gl-milestone:<repo>/<n>` reads the one whose iid is `n`, also when the platform answers more
  than was asked. Text that is not a number is read as a title.
- **R4 — the lock (D16).** With each lock part off in turn, `yad auto stop` works and `yad auto stop --clear` is
  refused with `YAD-AUTO-LOCKED`, naming the part, and removing nothing.
- **R5 — clear under the kill switch (D17).** Lock on, a stop file and the committed kill switch on:
  `stop --clear` removes the stop file and answers `stopped: true`, `source: "kill"`, the kill switch's `reason`
  and `date`. With the kill switch off it answers `stopped: false`, `source: null`.
- **R6 — the stop answer (D17).** `yad auto stop` answers `stopped: true`, `path`, `source: "file"`, `reason` and
  `date`; the stop file just written is named first, even with the kill switch on.
- **R7 — S4 masking (D18).** The program name is the last part of its path; each of the 14 subcommand words is
  kept; no more than 2 words follow the program; a word not on the list ends the words kept; the trigger ends
  `… [masked]`; a list of paths becomes `<n> path(s) … [masked]`. No argument, value or path of a command that
  holds a secret reaches the trigger, in the run log or in the guard's stop.
- **R8 — TC-32, new wording (D19; `EP-autopilot-S05` criterion 4).** With no proposer, `overrides: []`.
  `--accept-override <ref>` with no proposal is refused (`ok: false`, no `code`) and writes nothing. With an
  injected proposal, the override is listed and not applied; with `--accept-override` it is applied and written in
  `inputs.json` with `accepted: true`.
- **R9 — `calibration.json` (D21).** The file holds only `calibrationVersion`, `createdAt`, the per-measure values,
  `sources` (`{name, read, n}`), `sessionLogs` and `tokens.monthly[].month` (`YYYY-MM`). A per-measure value is
  `{n, p10, p50, p90}`, a count, a per-mille share beside `…_sample` or `runs`, a per-merged-PR average, or
  `"not available"`. Every key is a fixed word or a registry repo name; no step id, branch, login or path from the
  data is a key or a value.
- **R10 — TC-17, new wording.** The six goal forms give item lists with the same `type`, `priority` and order;
  `ref` and `repo` differ by source.
- **R11 — TC-61, new wording (D20).** `commit-message` checks the order of `Task`, `Contract-Change` and
  `Co-Authored-By` only; `spec-link` reads `Task` by key.
- **R12.** A test that already pins a row is renamed in place, not copied. Every engine test passes and `eslint`
  is clean.

## Notes

- The `--accept-override` refusal with no proposal answers `code: null`. The owner counts that as "no code"
  (2026-12-17), so R8 accepts a missing key or `null`. That refusal names its text `error`, not `message` as the
  contract's general refusal line says; this is left for a later clean-up.

## Non-goals

- Any change to `cli/` code beyond T03, to the contract or to the parent story's file.
- Tests about `priority:` in `cli/test-auto-intake.mjs` (story S02).

## Plan

The new tests go in one new file, `cli/test-auto-contract.mjs`, with its own copies of the small helpers the auto
test files use (a temp Product with its own HOME, a fake `gh`/`glab` runner, the JSON answer catcher). It is added
to the `test` and `coverage` scripts after `cli/test-auto-actor.mjs`.

Existing tests that already pin a row, renamed in place:

| Row | Test | New title starts |
|---|---|---|
| TC-17 | `cli/test-auto-intake.mjs`, "the same 6-item goal from each of the six forms…" | `TC-17:` |
| S4 masking | `cli/test-auto-stops.mjs`, "owner decision 2026-12-16: an S4 trigger…" | `contract: an S4 trigger is masked` |
| TC-32 | `cli/test-auto-plan.mjs`, "runPlan: a proposed override is in the answer…" | `TC-32 (EP-autopilot-S05 criterion 4):` |
| TC-32 | `cli/test-auto-plan.mjs`, "inputs: a proposed override is recorded with accepted…" | `TC-32 (EP-autopilot-S05 criterion 4, the mechanism):` |
| the stop answer | `cli/test-auto-stop.mjs`, "runAuto stop: with the lock off, writes {on, reason, date}…" | `contract: the stop answer (lock off)` |
| the lock | `cli/test-auto-stop.mjs`, "runAuto stop --clear: refused YAD-AUTO-LOCKED…" | `contract: the lock` |
| the lock | `cli/test-auto-stop.mjs`, "CLI: `yad auto stop --clear` refuses while locked…" | `contract: the lock (CLI)` |
| TC-61 | `cli/test-auto-actor.mjs` (two tests) | already `TC-61:`; unchanged |

## Tasks

<!-- yad:tasks -->
## T01 — the new contract tests
**Files:**
- `cli/test-auto-contract.mjs`
- `package.json`

**Done when:** R1–R9 each have a test in `cli/test-auto-contract.mjs` whose title names the row or the test case,
and the file runs in `npm test` and `npm run coverage`.

## T02 — name the existing row tests after their row
**Files:**
- `cli/test-auto-intake.mjs`
- `cli/test-auto-stops.mjs`
- `cli/test-auto-plan.mjs`
- `cli/test-auto-stop.mjs`

**Done when:** the tests in the Plan table carry the new titles, with no other change; R10–R12 hold.

## T03 — fix: an S4 trigger keeps at most two subcommand words
**Files:**
- `cli/auto/stops.mjs`

**Done when:** `maskTrigger` counts only the subcommand words toward the limit of two, whether or not the program
name is kept, and the R7 test passes unchanged.
<!-- /yad:tasks -->
