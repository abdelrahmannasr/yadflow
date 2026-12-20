# Spec — EP-autopilot-verdict-wording-S01: the verdict names what is missing

Story: `EP-autopilot-verdict-wording-S01` (epic `EP-autopilot-verdict-wording`), engine repo. A defect
fix (sev4). No contract row changes. The verdict reads only the plan's scenarios and the input counts
the page already holds.

## Problem

The trust section's verdict (`verdictOf(plan, counts)` in `cli/auto/view/page.mjs`) returns "Not
ready" with the bold line "Time and cost cannot be shown yet." whenever any scenario's `timeMin` **or**
`costMicroUsd.total` is "not available". On the owner's second live plan (2026-12-20: 3 inputs
missing, every time shown, only Autopilot's cost missing) that sentence is false: the time is shown.

## Requirements

- **R1. Five states**, the first that holds:
  1. *Not ready* — some scenario's `timeMin` is "not available".
  2. *No cost yet* — every `timeMin` is shown; some scenario's `costMicroUsd.total` is "not
     available". Badge "No cost yet", state `no-cost`.
  3. *Partly measured*, 4. *On your estimates*, 5. *Measured* — unchanged, word for word.
- **R2. The bold line** of states 1 and 2 names what is missing. For each track (Autopilot, then
  classic), list "time" (some scenario of the track has `timeMin` "not available"), then "cost"
  (`costMicroUsd.total`). When both tracks list the same, name it with no track ("Time", "Cost",
  "Time and cost"). Otherwise each track that lists something reads "Autopilot's …" / "classic's …",
  its list joined with " and "; the two parts are joined with " and ", or ", and " when either part
  already holds "and". The first letter is a capital. Then " cannot be shown yet."
- **R3. Not ready's sentence**: "*N* inputs have no data." ("1 input has" in the singular), then, when
  the bold line names time only, "The plan's time is worked out from them, so it reads "not available"
  instead of a guess."; when it names time and cost, "The plan's time and cost are worked out from
  them, so they read "not available" instead of a guess." (The story fixes the design's singular.)
- **R4. No cost yet's sentence**: "Every time is shown. The cost is worked out from inputs that have no
  data, so it reads "not available" instead of a guess. What fills them is under Missing."
- **R5. "Your actions (*a* against *c*) do not need them."** follows in states 1 and 2, only when the
  Autopilot and Classic balanced scenarios both have `ownerActionsPermille`, as today.
- **R6. Nothing else changes**: the no-cost badge uses the default dotted muted `.acc-badge` (no CSS
  change, no new class style, colour or token); the box stays `role="status"`; no other region, no plan
  number and no CSP changes.
- **R7. Tests** in `cli/test-auto-report.mjs`, beside the verdict test: each row of the design's
  example table for the bold line; not ready with time only and with time and cost; no cost yet with
  and without the "Your actions" sentence; the live plan of the second run (3 inputs missing, every
  time shown, Autopilot's cost missing) gives NO COST YET and "Autopilot's cost cannot be shown yet.";
  the live plan of the first run keeps "Time and cost cannot be shown yet." and its "time and cost"
  sentence. Every engine test passes and `eslint` is clean.

## Non-goals

- The share of a plan limit (`limitShare`) stays out of the verdict.
- No change to `inputs.json`, `plan.json`, the model or the other regions.

## Tasks

<!-- yad:tasks -->
## T01 — the verdict names what is missing, and its tests
**Files:**
- `cli/auto/view/page.mjs`
- `cli/test-auto-report.mjs`

**Done when:** R1–R7 hold; `npm test`, `npm run test:e2e` and `npm run lint` pass.
<!-- /yad:tasks -->
