# Spec — EP-autopilot-live-fixes-S02: the redrawn "How far to trust these numbers" section

Story: `EP-autopilot-live-fixes-S02` (epic `EP-autopilot-live-fixes`), engine repo. No contract row
changes. The section reads only what the page already holds: the inputs (`inputEntries`, `isInputNA`)
and the plan (`state.plan`).

## Problem

The report's accuracy section (`drawAccuracy()` in `cli/auto/view/page.mjs`) is three plain boxes: a
list of machine names that are "not measured yet", a list of machine names that are "not available"
with their raw `source`, and the overrun note. It does not say first whether the time and cost can be
trusted, it names inputs only by their machine names, and it does not say what would fill a missing
input.

## Requirements

- **R1. Layout.** Inside `#accuracy`, top to bottom: the lede ("The plan is worked out from *N* inputs.
  Here is where each one comes from, and what is still missing."), the verdict, the source bar and its
  legend, the Missing card and the Your estimates card (side by side), the folded known inputs, the
  overrun note. The heading stays in `shell.html`, which does not change, so `#accuracy` is empty when
  the script does not run (TC-40).
- **R2. Verdict** (`role="status"`), the first state that holds:
  1. *Not ready* — a scenario's `timeMin` or `costMicroUsd.total` is "not available". The sentence ends
     with "Your actions (*a* against *c*) do not need them." only when the Autopilot and Classic
     balanced scenarios both have `ownerActionsPermille` (worked out, never copied).
  2. *Partly measured* — some input is not available.
  3. *On your estimates* — some input is `provisional` or `proposal`.
  4. *Measured* — otherwise.
  Badge, bold line and sentence as `ui-design.md` gives them; "1 input has" in the singular.
- **R3. Source bar** (`role="img"`): one segment per non-empty source, in the order measured
  (`measured`, `measured-proxy`), published, worked out (`derived`), your estimates (`provisional`,
  `proposal`), missing (`not-available`). Widths are set from script with the custom property `--n`
  (no `style=` attribute). Its `aria-label` names every count: "29 inputs: 4 measured, 4 published
  prices, 2 worked out, 10 your estimates, 9 missing". The legend says the same in text.
- **R4. Missing card**, shown only when an input is missing: the count in a dotted pill, "No data yet.
  Each one is left out, never guessed and never 0.", then the groups. A missing input's group is the
  first rule its `source` matches: `build_task_prs`, `shape_review_gates`,
  `deploy.merge_to_release_min` or `tokens.monthly` → "Needs the merged PRs"; `tokens.codex_sessions`
  → "Needs Codex sessions"; `tokens.claude_sessions` → "Needs Claude Code sessions"; "no spend for the
  window" → "Needs spend in a plan window"; anything else → "Other". Each group heading carries its
  count, and each group ends with its fill line from the design. "Other" ends with each distinct
  `source` of its inputs, as written, one line each. An empty group is not shown.
- **R5. Your estimates card**, shown only when an input is `provisional` or `proposal`: the count in a
  `--you` pill, "You approved these on *date*. Each real run replaces them with a measure." The date is
  the one date found in the inputs' sources (`owner-approved provisional value, <date>`); sources with
  no date are ignored; with two different dates, or none, there is no date. A `proposal` row says "not
  approved" under its value. With only one card shown, it takes the full width.
- **R6. Known inputs**, a `<details>`: "Show the *N* inputs that are measured, published or worked out",
  each row with its source word (measured, measured by proxy, published, worked out) under the value.
  It is open by default when neither card is shown; a person's open or close is kept across redraws.
- **R7. Rows**: plain name, machine name below it (small, mono, wraps anywhere), value on the right.
  The plain names are the design's table for `formulaVersion` 1; `prices.opus`, `prices.sonnet` and
  `prices.gpt-6.2-sol` read "Price of Claude Opus", "Price of Claude Sonnet", "Price of GPT-6.2 Sol".
  An input the table does not know shows its machine name only.
- **R8. Value formats** (by path, not by name suffix):
  - `durations.*` three-point → "*m* min", "*a* to *b*" small below; nested (`classicGateWait`'s epic
    and stories) → one such pair per part, named;
  - a three-point count (`sizing.tasksPerStory`) → "*m*", "*a* to *b*";
  - `rates.rework.*`, `rates.stopPerTask`, `tokens.planShare` → a per cent with one decimal at most
    (42 → "4.2%", 200 → "20%");
  - `ceilingPermille` → "2× plan" (one decimal at most);
  - `rates.sameVendorReviewPenaltyPermille` → "+500", "risk points per merge" small below;
  - `rates.sonnetReworkFactor` → "2×";
  - `prices.*` and `zTable` → "published";
  - not available → "not available", italic, bold, muted;
  - not in the design's table (the token counts of `tokens.perTaskPr` and `tokens.review`, a measured
    `…CapacityMicroUsd`, a plain count): the page's existing words — token counts one per line, the
    capacity in dollars (`usd`), a count as a whole number. The value cell wraps.
- **R9. Overruns**: "+30–40%" in `--accent`, then "**Expect overruns.** Plans like this one usually run
  30–40% over. The p90 time covers normal spread in the inputs, not an input that is wrong." and "What
  agents record in a run is their own statement, made under your login: an audit trail, not proof."
- **R10. Redraw**: the section is drawn again on every input edit (`drawAll`), as today.
- **R11. Narrow screens** (below 860 px): one column; the verdict badge above its text, the overrun
  figure above its words; machine names wrap.
- **R12. Nothing else changes**: no other region, no new colour, font or token (the 7 roles and the
  mixes already in `page.css`), no network, the CSP as it is. Selectors are prefixed `acc-` so they do
  not meet `.bar` (the timeline), `.what` (the trace) or `.n` (table cells).
- **R13. Tests** in `cli/test-auto-report.mjs`: each verdict state from a fixed plan and inputs; the
  live plan's counts (4, 4, 2, 10, 9) and the bar's `aria-label`; the live plan's groups (6, 1, 2) and
  each group's last line; a group with no input not shown, and no Missing card with no missing input;
  every worked-example input has a plain name, and an unknown one shows its machine name only; one
  value of each format; a redraw after an edit; an input with another status in another group; the
  narrow-screen rules in `page.css`. The two old assertions ("not measured yet", "values are not
  available … — ") are changed to the new words. Every engine test passes and `eslint` is clean.

## Non-goals

- Changing any input's status when it is edited in the panel (the panel marks it "changed here").
- Changing `inputs.json`, `plan.json`, the model, or the source words `cli/auto/inputs.mjs` writes.
  (The worked example's capacity source "no plan-limit reading for the week" is not "no spend for the
  window", so it lands in "Other", as the design's rule says.)

## Tasks

<!-- yad:tasks -->
## T01 — the redrawn trust section and its tests
**Files:**
- `cli/auto/view/page.mjs`
- `cli/auto/view/page.css`
- `cli/test-auto-report.mjs`

**Done when:** R1–R13 hold; the section matches `design/trust-section.html` at 1440 px (light and dark)
and 500 px; `npm test` and `npm run lint` pass.
<!-- /yad:tasks -->
