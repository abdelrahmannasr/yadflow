# Spec — EP-autopilot-S06: the HTML plan report

## Problem

`yad auto plan … --html` answers `report: null` (S05). The owner has no page to weigh Autopilot against
classic: no chart of the options, no timeline, no trace of where a number comes from, and no way to try
other inputs. The design (`ui-design.md`, the prototype in `design/`) is approved; the engine has no page.

## Requirements

- **R1. The page is one offline file** (`cli/auto/report.mjs` `reportHtml`), made by `cli/local-page.mjs`
  `inlineSnapshot` from `cli/auto/view/shell.html`, `page.css` and `page.mjs`:
  - a hash-based CSP, no `<link>`, no `<script src>`, no `@import`, no URL of any kind except `data:`
    (the brand's embedded fonts and marks), no inline `style=""` attribute and no inline handler;
  - the data block `autopilot-data` holds `goalId`, `source`, `items`, `inputs`, `plan`, `planSha`,
    `inputsSha`, `stop` (`{stopped, source, reason, date}`) and `decision` (the record, or null). No clock
    value: the same record gives the same page.
- **R2. The same bytes of the model.** The page's one script is an inline module script
  (`inlineSnapshot`'s new `module` option; its default output is unchanged). The script starts with the
  exact bytes of `cli/auto/model.mjs`. Then a fixed line names the model for the page
  (`const __yadModel = Object.freeze({ plan, stableStringify, NA, isNotAvailable });`), then `page.mjs`
  inside a function: its one `import` line becomes `const Model = __yadModel;` and its `export ` words are
  dropped. A golden test runs that first part of the script in Node and compares the full `plan()` output
  with Node's own.
- **R3. The 11 regions of `ui-design.md`**, each with its stable `id`: `report-masthead`,
  `report-states`, `report-hand`, `report-tradeoff`, `report-scenarios`, `report-mirror`,
  `report-timeline`, `report-choose`, `report-accuracy`, `report-inputs`, `report-trace`. The page reads
  the contract shapes: `plan.scenarios` (flat, by `id`), `plan.tracks.<track>` (`fastest`, `cheapest`,
  `balanced` ids and `pareto`), the scenario fields `timeMin`, `timeP90Min`, `costMicroUsd`,
  `ownerActionsPermille`, `unreviewedMerges`, `riskScore`, `limitShare`, `hardStopAt`, and the named
  scenarios' `timeline`. Same-vendor review is read from the inputs (the policy's build and review
  vendors). Every number that the plan says is "not available" reads "not available" (or "n/a" in a
  small cell), never 0 and never NaN.
- **R4. The four interactions, offline:**
  - editing an input re-runs `Model.plan()` and redraws every section; the what-if banner and the
    masthead say so; "Export inputs.json" saves the inputs in stable JSON (a `blob:` link); "Undo all
    changes" restores them. An invalid value (not a whole number, out of its range, a > m or m > b) is not
    used: the row says why and the last plan stays;
  - the timeline marks the critical path (a full fill and an underline); "You" rows on top (packed when
    they overlap), then the agent rows packed by start, then id; a table twin;
  - the tracks are compared on time, cost and risk: the trade-off chart (time or your actions against
    cost, the time axis from zero), the scenario cards, the mirror table;
  - a traced number (a button) opens the trace drawer: what it means, the formula with its numbers, and
    each input it used with its status chip, value and source. Close or Escape closes it and gives focus
    back.
- **R5. The states:**
  - stopped (`stopState`): a banner with the reason and date; the Autopilot command struck through, its
    Copy button off, and `YAD-AUTO-STOPPED`;
  - chosen (`decision.json`): a banner, and the recorded choice in place of the commands; a choice made
    for another plan sha is said, and the commands stay;
  - what-if: after an edit, "What-if: N input(s) changed", with "Export inputs.json";
  - a plain option selected on the chart: the Autopilot command still uses balanced, with a note;
  - no loading state: the shell holds the static headings; if the script fails they stay, with no
    numbers.
- **R6. Status chips.** Each input shows its chip: `measured`, `measured-proxy` ("measured, by proxy"),
  `derived`, `provisional`, `proposal`, `published`, `not-available` ("not available"), and "changed here"
  after an edit. A "not available" value reads as such in the inputs, the accuracy section and the trace.
- **R7. The brand.** `cli/brand.mjs` `PAGE_MAPS.auto` is the `:root` map of `DESIGN.md` (the 7 roles and
  the 3 font stacks only). With no brand file, the default look applies. No `PAGE_TITLES.auto`: the page
  draws its mark in its own `.brand-mark` elements (DESIGN.md: a title rule would draw it twice).
- **R8. Finding 7, in `brandCss`, for every page:**
  - `brand.json` may name `markDark`, an image like `mark`; `brandAssets` reads it, and `brandCss` sets
    `--brand-mark-night` from it. The page falls back to `--brand-mark`;
  - each `@font-face` carries its weight when it is known: `fonts.<slot>.weight` (a whole number, 1–1000 as CSS allows), else a weight (100–900)
    in the file name (`…-800-normal.woff2`). With neither, the rule is written as before, so a brand that
    names no weight gives the same CSS as today.
- **R9. Saved as a report.** `cli/reports-dir.mjs` `KINDS` gains `autopilot-plan` ("Autopilot plan").
  `yad auto plan … --html` saves the page with `saveReport` (kind `autopilot-plan`, scope the goal id,
  state the plan sha's first 12 digits), so `yad reports list`, `open` and `prune` handle it; the answer's
  `report` is the saved file's path and the terminal prints `  report: <path>`. A save that fails is a
  warning and `report: null`; the record is still written.
- **R10. Classic is unchanged.** With the lock off nothing here runs. `inlineSnapshot` without `module`,
  `brandCss` for a brand with no `markDark` and no weight, and every other page key give the same output
  as before.

## Open points for the owner

1. **The brand.json field names** for finding 7 are new: `markDark` (an image path) and
   `fonts.<slot>.weight` (a number). Both are optional; `yad brand init` does not fill them yet. A weight is
   also read from a font file's name (`…-800-normal.woff2`), so a brand whose files are named that way gets
   `font-weight` on every yadflow page, not only this report.
2. **`PAGE_TITLES.auto` is not added**, against the story's build notes and the architecture row, because
   `DESIGN.md` says a title rule would draw the mark twice. `PAGE_MAPS.auto` is added.
3. **The plan-limit share** shows the plan's `limitShare` (week and 5-hour, in ‰ → %); the trace shows the
   two capacities from the inputs. The sampler readings (S_7, p_7) are not in the record, so the trace
   names the capacity and its source, not the readings.
4. **The page follows the system theme only** (no theme switch), as the other reports do.

## Tests (`cli/test-auto-report.mjs`, new; own HOME and reports folder; no network)

- TC-37: the golden test (R2): the script's first bytes are `model.mjs`; run in Node from the page, the
  full `stableStringify(plan())` equals Node's and the recorded `plan.json`.
- TC-38: the page's CSP, no external URL, no `style=` attribute, no inline handler; `yad reports list`
  lists it as `autopilot-plan`.
- TC-39: the page's script run on a small DOM made from the page: the 11 regions drawn; an edit re-runs
  the plan and shows the what-if banner with "Export inputs.json"; the critical path marked; a traced
  number opens the drawer with formula, inputs and sources; no request API is touched.
- TC-40: stopped, chosen, a plain option, and a page whose script fails.
- TC-41: `brandCss` with a dark mark and a heading weight of 800; then with no brand.
- TC-42: the chips for every status; "not available" never reads as 0; every control is a button,
  input, summary or a focusable dot. The widths, themes, focus ring and contrast are checked in a browser
  by hand (see the report of the build).

<!-- yad:tasks -->
## T01 — the spec

**Files:** `specs/EP-autopilot-S06/spec.md`, `specs/EP-autopilot-S06/link.md`

**Done when:** the spec and its link are committed.

## T02 — finding 7 and the `auto` page map

**Files:** `cli/brand.mjs`, `cli/test-auto-report.mjs`, `package.json`

**Done when:** R7 and R8 hold, TC-41 passes, `cli/test-brand.mjs` still passes, and
`cli/test-auto-report.mjs` runs in `npm test` and the coverage run.

## T03 — the report kind and the module option

**Files:** `cli/reports-dir.mjs`, `cli/local-page.mjs`, `cli/test-auto-report.mjs`

**Done when:** `autopilot-plan` is a report kind, `inlineSnapshot({ module: true })` writes a module
script, and its default output is unchanged.

## T04 — the page's shell and styles

**Files:** `cli/auto/view/shell.html`, `cli/auto/view/page.css`

**Done when:** the shell holds the 11 regions with their static headings, and the styles take only the
brand roles and stacks.

## T05 — the page's script

**Files:** `cli/auto/view/page.mjs`, `cli/test-auto-report.mjs`

**Done when:** R3 to R6 hold in the page, and TC-39, TC-40 and TC-42's structure pass on the small DOM.

## T06 — the report builder

**Files:** `cli/auto/report.mjs`, `cli/test-auto-report.mjs`

**Done when:** R1 and R2 hold, and TC-37 and TC-38 pass.

## T07 — `plan --html` saves the report

**Files:** `cli/auto/plan.mjs`, `cli/test-auto-plan.mjs`, `cli/test-auto-report.mjs`

**Done when:** R9 holds through `yad auto plan … --html`, S05's tests pass with the report wired, and
`yad reports list` shows the report.
<!-- /yad:tasks -->
