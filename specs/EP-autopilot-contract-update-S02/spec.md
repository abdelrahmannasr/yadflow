# Spec — EP-autopilot-contract-update-S02: the optional `priority:` key in the story template

Story: `EP-autopilot-contract-update-S02` (epic `EP-autopilot-contract-update`), engine repo. No contract
row changes: `priority` is already in the item shape `{ref, repo, type, priority, unclear}` that
`goal.json` records.

## Problem

The `epic:<EP-id>` goal form reads an epic's stories as work items (`epicItems`, `cli/auto/intake.mjs`).
Each item's priority is the story's own `priority:` frontmatter value, upper-cased and checked against
`PRIORITIES` (`P0`–`P3`, `cli/issues.mjs`). An item with no priority is unclear.

The story template in the `yad-stories` skill has no `priority:` line, and the story schema has no
`priority` row. So no story written from the template carries a priority, and every item of an `epic:`
goal is unclear, only because the template gave the author no place to say it.

## Requirements

- **R1. Template line.** The Step 5 template in `skills/yad-stories/SKILL.md` has an optional
  `priority:` line, with the values `P0`, `P1`, `P2`, `P3`. The text after the template says the line may
  be left out, that the scale is the one the issue priority labels use, and that the key is part of the
  reviewed story.
- **R2. Schema row.** `skills/yad-stories/references/story-schema.md` has a `priority` row: the values,
  that it is optional, that a story without it has no priority, and that it is part of the reviewed story
  (a change after the stories review passed needs that review again, as with `repos`).
- **R3. Hidden means hidden (R14 of the epic).** The changed skill text names no hidden command and no
  Autopilot word. It describes a generic, optional story field.
- **R4. The `design-frames: []` line stays bare** in the template, as `cli/test-story-frames.mjs` pins.
- **R5. A test pins how the `epic:` form reads the key**, in `cli/test-auto-intake.mjs` beside the
  existing `epic:` tests:
  - `P0`, `P1`, `P2`, `P3` each give that value, and the item is not unclear (with a usable type);
  - `p1` gives `P1`;
  - a value outside `P0`–`P3` (`P4`, a word) gives no priority, and the item is unclear;
  - no key gives no priority, and the item is unclear;
  - the template's form, with a `# comment` after the value, still reads the value.
- **R6. `yad doctor`.** A story written from the new template, with and without the `priority:` line,
  gives no new doctor warning.
- **R7.** Every engine test passes, and `eslint` is clean.

## Non-goals

- Changing `epicItems` or `PRIORITIES`. The reader is already built (EP-autopilot-S03). It changes only
  if the R5 test fails against it, and then the build stops for the owner.
- A doctor check of the `priority:` value.
- Any change to `yad story frames` or the `design-frames` key.

## Plan

- The template gains one line, after `repos:`: `priority: <P0|P1|P2|P3, optional; leave the line out
  for none>` with the same `# comment` style the `owner:` line uses. The frontmatter reader drops a
  `# comment` that has a space before it.
- After the template, a short paragraph on `priority`, written the way the `design-frames` paragraph is.
- One schema row after `repos`.
- One new test in `cli/test-auto-intake.mjs`, using `writeEpic` (epic type `feature`, so only the
  priority varies).
- Doctor: checked by hand on a scratch Product, with and without the line; recorded in the PR.

## Tasks

<!-- yad:tasks -->
## T01 — the optional `priority:` key in the story template and schema, and its reader test
**Files:**
- `skills/yad-stories/SKILL.md`
- `skills/yad-stories/references/story-schema.md`
- `cli/test-auto-intake.mjs`

**Done when:** R1–R7 hold. The new test fails when the reader's upper-casing or its `PRIORITIES` check is
removed, and the changed skill text has no new match for `autopilot`, `yad auto`, `goal` or `unclear`.
<!-- /yad:tasks -->
