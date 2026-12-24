# Spec — EP-autopilot-run-contract-S01: the new code, and pins for the rows already built

Story: `EP-autopilot-run-contract-S01` (change epic `EP-autopilot-run-contract`), engine repo. Contract: the
re-locked `contract.md` (`sha256:439c4b5a…`). Architecture decisions AD19 and AD20.

## Problem

The owner re-locked the contract on 2026-12-24. It adds the refusal code `YAD-AUTO-NOTHING-LEFT`, which the engine
does not list yet, and it now names details of `inputs.json` that `EP-autopilot-run-S05` T03 and T04 built. Without a
test per row, the contract and the code can drift apart with every suite still green.

This story adds the code and tests. If a new test shows the code doing something other than the contract, the build
halts for the owner: neither the code nor the test is changed to make them agree until the owner decides.

## Requirements

Each new test names, in its title, the contract row (`contract: …`) or the test case (`TC-…`) it pins. The expected
values are typed from the contract text, never read from the code's own constants.

- **R1 — the code (AD19, TC-83).** `YAD-AUTO-NOTHING-LEFT` is in `AUTO_CODES` (`cli/auto.mjs`) with a one-line
  meaning, and the test that pins the list names it. No `YAD-AUTO-` code is in the public catalog or `docs/CLI.md`.
  Nothing refuses with it yet: `EP-autopilot-run-S05` T14 does.
- **R2 — `goal.epics` (AD20, TC-84).** `inputs.json` holds `goal.epics` as `{value, status, source}`. Its value lists
  only the ready epics that covered items take and that still have a lane to build, sorted by id; each is exactly
  `{id, refs, stories}`, with `refs` in the goal's item order and `stories` each exactly `{id, repo, ref}`, sorted
  by id then repo.
- **R3 — `goal.covered` (AD20, TC-85).** `inputs.json` holds `goal.covered` as `{value, status, source}`: the covered
  items' refs in the goal's item order, and `[]` when none is covered.
- **R4 — `@<repo>` (AD20, TC-86).** In an `epic:` goal, a story naming two repos gives one item per repo with the ref
  `<story-id>@<repo>`; a story naming one repo keeps its plain id.

## Non-goals

- The refusal itself (`EP-autopilot-run-S05` T14), `unconfirmed` (S05 T15, done), the two new `YAD-AUTO-DECISION`
  meanings (S05 T15 and T09) and `budgets: "not available"` (S05 T11).

<!-- yad:tasks -->
## T01 — the code is listed
**Files:**
- `cli/auto.mjs`
- `cli/test-auto.mjs`

**Done when:** R1 holds, and the whole suite passes.

## T02 — the built `inputs.json` rows are pinned
**Files:**
- `cli/test-auto-contract.mjs`

**Done when:** R2, R3 and R4 each have a test named for its contract row and test case, with expected values typed
from the contract. The whole suite passes.
<!-- /yad:tasks -->
