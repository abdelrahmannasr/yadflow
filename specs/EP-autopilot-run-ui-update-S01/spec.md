# Spec — EP-autopilot-run-ui-update-S01: pin the S05 text the UI design names

Story: `EP-autopilot-run-ui-update-S01` (change epic `EP-autopilot-run-ui-update`), engine repo. The contract is
inherited and is not touched.

## Problem

The change epic's `ui-design.md` names the text that `EP-autopilot-run-S05` shipped: the `yad auto plan` lines
(section 0a), the `yad auto choose` lines (section 0b), the report page's text (section 0c) and three `choose`
refusals (section 2). The engine on `main` already prints all of it. Most of it already has a test that types it:

| Text | Test that types it |
|---|---|
| the planned line, the three track lines, the estimate words, the `next:` line | TC-30, TC-31 in `cli/test-auto-plan.mjs` |
| the links warning | the T12 test in `cli/test-auto-plan.mjs` |
| the `YAD-AUTO-NOTHING-LEFT` refusal and both hints | `cli/test-auto-intake.mjs`, `cli/test-auto-plan.mjs` (TC-87) |
| the three `choose` refusals | the R7 test (an older planner) and TC-91 (inputs that do not match), both lines each; the Owner decision 24 test (inputs that cannot be read), its `✗` line and its hint's text (in `--json`) — all in `cli/test-auto-plan.mjs` |
| the report's tracks, estimate words, "Chosen" and "Recorded:" | the T13 tests in `cli/test-auto-report.mjs` |

Three lines have no test that types them, so they could change and every test would still pass:

- `yad auto plan`'s `record:` line;
- `yad auto choose`'s success line for an autopilot choice;
- `yad auto choose`'s `decision:` line. (The classic success line is only matched by its first words.)

## Requirements

- **R1 — the plan's `record:` line.** Without `--json`, the line after `next:` is exactly
  `  record: autopilot/<goal-id>/ and docs/autopilot/<goal-id>.md — commit them`.
- **R2 — `choose`'s success lines.** Without `--json`, `yad auto choose` prints exactly two lines on success:
  - `✓ chose autopilot · build for <goal-id>: <scenario> (plan <first 12 hex of planSha>)` for an autopilot choice,
    and `✓ chose classic for <goal-id>: <scenario> (plan <first 12 hex of planSha>)` for a classic one;
  - `  decision: autopilot/<goal-id>/decision.json — commit it with the plan`.

The expected text is typed from `ui-design.md`, never read from the code's own strings. If a new test shows the
engine printing something else, the build halts for the owner: neither the code nor the design is changed to make
them agree until the owner decides.

## Non-goals

- Any code change. Any change to the text already pinned in the table above.

<!-- yad:tasks -->
## T01 — the success lines are pinned
**Files:**
- `cli/test-auto-plan.mjs`
- `specs/EP-autopilot-run-ui-update-S01/spec.md`
- `specs/EP-autopilot-run-ui-update-S01/link.md`

**Done when:** R1 and R2 each have a test, with the expected lines typed from `ui-design.md`. The whole suite
passes and `npm run lint` is clean.
<!-- /yad:tasks -->
