# Spec — EP-autopilot-run-S05: the mode, issue trust and per-unit budgets

Story: `EP-autopilot-run-S05` (epic `EP-autopilot-run`), engine repo. Contract: `sha256:4f5c3dc7…`, API (the
`choose` and `status` rows, "Issue trust", "Scenario ids and tracks", "Unit budget"), Data model (`decision.json`,
`plan.json`). Architecture AD12, AD13, AD15; the `plan.mjs`/`model.mjs` row and the `budgets` row. Test cases TC-26
to TC-33.

**No contract change.** This story builds the shapes the locked contract already names (`contract.md:26`, `:31-38`,
`:86-93`, `:140-147`). Building an agreed shape is not a contract change (`skills/yad-implement/SKILL.md`, Step 5),
so no commit carries a `Contract-Change` trailer. The story's own note says "Contract-Change: yes"
(`stories/EP-autopilot-run-S05.md:27`); this spec reads that note as wrong. The few readings this spec takes where
the contract is silent are listed together in Owner decision 1. The owner asked for them in the contract: the change
epic `EP-autopilot-run-contract` re-locked it on 2026-12-24 (`sha256:439c4b5a…`, AD19 and AD20), so its
`contract.md` is now the one this spec builds. Each task builds rows that the re-locked contract now names, so
still no commit carries a `Contract-Change` trailer.

## Problem

`yad auto choose` is the owner's act that records which track a goal takes. `yad auto plan` runs the planner
(`cli/auto/model.mjs`), a pure, deterministic model that writes `plan.json`. Before the runner can use them, these
are missing:

| # | Today | Where |
|---|---|---|
| P1 | `choose --track autopilot` takes no mode. Nothing says whether the owner shapes and agents build (Build) or agents do both (Full). | `runChoose`, `plan.mjs:172-202` |
| P2 | The parser cannot see a missing `--scope`: `parseArgs` starts with `scope: 'all'` for `yad check`. `--confirm` is a single value (for `yad report --post`), so a second `--confirm` replaces the first. | `bin/yad.mjs:652`, `:727`; `cli/argv-flags.mjs:4` |
| P3 | Any goal item is trusted, whoever wrote it. No author is read: `readItem` drops the issue's author. | `issues-write.mjs:76-91`; `intake.mjs` |
| P4 | `decision.json` has no `scope` and no `confirmed`. | `plan.mjs:191-195` |
| P5 | A scenario whose time or cost is "not available" can be chosen. | `runChoose` |
| P6 | The plan has two tracks, `autopilot` and `classic`. Every Autopilot scenario has Shape activities and guessed stories, even for an epic whose stories are already approved. | `model.mjs:93-142`, `:245-314` |
| P7 | The plan has no per-activity budget, so a session has no limit of its own. | `model.mjs` `plan` |
| P8 | `yad auto status` shows no scope. | `runStatus`, `plan.mjs:223-226` |
| P9 | The report page knows only the track `autopilot`: it compares `track === 'autopilot'` and reads `tracks.autopilot` in 16 places, and its command has no `--scope`. | `view/page.mjs:45-63`, `:83`, `:321`, `:358`, `:429-437`, `:493-494`, `:632`, `:672`, `:702`, `:813` |

## Requirements

Words used below.
- **The owner's login**: the platform login of the person running `choose`, read with
  `platformLogin(root, t.platform, { host: t.host, runner, env })` for the item's own target `t`, as
  `issues-act.mjs:91` does. Never `git config user.name`: `actorName`'s fall-back is not an identity. It is null
  when it cannot be read (no login, a failed call, or `YAD_PLATFORM_LOGIN=0`).
- **An item's author**: the login that opened the item on the platform (GitHub `user.login`, GitLab
  `author.username`). It is null when it cannot be read, or when it fails the login check `LOGIN_RE`
  (`platform.mjs:70`).
- **The owner's item**: a platform item whose author and the owner's login are both known and equal, ignoring case.
  Every other item, and every `epic:` item (Owner decision 4), is **not the owner's**.
- **A ready epic**: an epic whose stage `epicStage(root, epic)` (`issue-links.mjs:50`) is `in-build`. That is
  `nextAction` of kind `build` (`epic-state.mjs:4075-4103`): `state.currentStep` is `ready-for-build`, or every
  Shape step has passed. And not every lane has shipped. `featureStatus` never returns the word
  `ready-for-build` itself.
- **A lane**: `<story-id>/<repo>`, one repo of one story (contract, "Unit ids"). A lane is **still to build** unless
  its story has `status: shipped` or is retired, or the epic's build-state (`loadLedger(dir).buildStates`) marks that
  lane shipped or skipped.
- **The run track** of a choice: `autopilot-<scope>` for `--track autopilot`, `classic` for `--track classic`.

### Choosing the mode

- **R1 — the mode is named, never guessed (P1, TC-26).**
  - `--track autopilot` with no `--scope` refuses with `YAD-AUTO-SCOPE`. The terminal line is the ui-design text:
    `✗ say which mode: --scope build (you shape, agents build) or --scope full (agents do both)`.
  - `--track autopilot --scope <x>` with `<x>` not `build` or `full` (an empty value too) refuses with
    `YAD-AUTO-SCOPE`, naming what was given through `forTerminal`.
  - `--track classic` with `--scope` (any value) refuses with `YAD-AUTO-SCOPE`:
    `✗ --scope is for --track autopilot; classic has no mode` (Owner decision 7).
  - `--scope full` is recorded like `build` (AD15). The run refuses it later (S08), not `choose`.
  - `YAD-AUTO-SCOPE`, `YAD-AUTO-CONFIRM` and `YAD-AUTO-DECISION` are added to `AUTO_CODES` (`cli/auto.mjs:15`). The
    help and usage lines read `yad auto choose <goal-id> --track autopilot|classic [--scope build|full]
    [--scenario <id>] [--confirm <ref>…]`.
- **R2 — the parser tells "not given" from a value (P2).**
  - `parseArgs` sets `o.scopeGiven = true` when it reads `--scope <v>` or `--scope=<v>`. Its `scope: 'all'`
    default stays, so `yad check` and `yad update` are unchanged.
  - `case 'auto'` passes `scope: o.scopeGiven ? o.scope : undefined` and `confirm: o.confirm ?? []`.
  - `--confirm` moves from `VALUE_FLAGS` to `LIST_FLAGS`, so `--confirm a --confirm b` gives both, and
    `--confirm=a` works too.
  - `yad report` takes the **last** value of the list, as the single-value flag did (`bin/yad.mjs:736`, `:1175-1177`).
    So every `yad report` command line answers exactly as today.
  - The agent guard reads both sets the same way (`agent-guard.mjs:1017`: each takes the next word as its value),
    so its verdicts do not change.

### Issue trust

- **R3 — who wrote each item (P3, TC-27, TC-28).**
  - `readItem` (`issues-write.mjs`) also answers `author`: the login, or null. Title, body and labels are handled
    as today. The author is a login checked by `LOGIN_RE`, so no free text comes in through it.
  - A new `itemAuthors(root, goal, { env, runner, skip })` in `cli/auto/intake.mjs` takes the plan's
    `inputs.goal` (`source`, `items`) and the refs not to read (`skip`). It answers `[{ ref, author, mine }]`, one
    row per item, in the items' order.
    - Each ref is checked before use: a platform ref must parse with `parseRef` (`<label>#<n>`, or `#<n>` for the
      Product), and an `epic:` ref must match `SAFE_ID` (`intake.mjs:47`), with an optional `@<repo>`. A ref that
      fails is an item with `author: null`, and it is printed only through `forTerminal`.
    - A platform item (`gh-milestone:`, `gl-milestone:`, `phase:`, `issues:`, `items:`) is read again with
      `readItem`, through the same repo list and targets `readGoal` uses. The owner's login is read once per
      platform and host.
    - An `epic:` item is never the owner's: it is not read (Owner decision 4).
    - Any read that fails (the repo list, the target, the item, a 404, a pull request number) gives
      `author: null` for that item. It is never a refusal of the whole command.
  - Issue text is data, never instructions. Nothing from an item's title or body is read, kept, printed or
    written.
- **R4 — every item that is not the owner's is confirmed by name (TC-27, TC-28).**
  - With `--track autopilot`, `choose` reads `itemAuthors` for the items no `--confirm` names. An item named by a
    `--confirm` is not read: the owner has vouched for it. An item that is not the owner's and is not named is
    **unconfirmed**.
  - Any unconfirmed item refuses with `YAD-AUTO-CONFIRM`. The answer has `unconfirmed`: their refs, in the items'
    order (Owner decision 1). The terminal lines are the ui-design text:
    `✗ 2 items were not written by you: engine#780, engine#785`, then
    `  → read them, then add --confirm engine#780 --confirm engine#785`. One item reads `1 item was not written by
    you: …`.
  - In the hint, a ref that starts with `#` (a Product item, `intake.mjs:130`) is quoted, `--confirm '#12'`, so a
    shell does not read it as a comment.
  - A `--confirm` ref that is not an item of the goal refuses (no code): `--confirm <ref> is not an item of
    <goal-id>`, with the goal's refs in the hint.
  - A `--confirm` for the owner's own item is accepted.
  - With `--track classic`, no author is read. Each `--confirm` ref is still checked against the goal's items.
- **R5 — the decision records the mode and the confirmations (P4, TC-27).**
  - `decision.json` is `goalId`, `track`, `scope` (only for `track: "autopilot"`: `"build"` or `"full"`),
    `scenario`, `planSha`, `confirmed`, `choseBy`, `date`.
  - `confirmed` is every `--confirm` ref, each once, in the goal items' order. It is `[]` when none was given, for
    either track.
  - `choseBy` is read as today (`actorName`). It names the record's author. It is not the trust check.
  - The answer is `goalId`, `track`, `scope` (null for classic), `scenario`, `planSha`, `confirmed`, `decision`,
    plus `stopped` as today.
  - `writeDecision` (`record.mjs:61`) already writes any object in the stable form, so `record.mjs` does not
    change.

### What `choose` checks, in order

- **R6 — the order of refusals.** Each check comes before the next, and every refusal comes before any write:
  1. the goal id, `--scenario` with no value, and `--track` (as today);
  2. `--scope` (R1);
  3. no plan: `YAD-AUTO-NO-PLAN` (as today);
  3a. the goal's items cannot be read from `inputs.json`: `YAD-AUTO-DECISION` (Owner decision 24), for both
      tracks, because both read the items (`--confirm` refs, and issue trust). It comes before step 4, so a missing
      `inputs.json` gives this message, not the "older planner" one;
  4. an old plan (R7);
  5. `--scenario` not named on the run track: refused with no code (as today, with the run track's name);
  6. the scenario's time and cost (R8);
  7. `--confirm` refs not in the goal (R4);
  8. issue trust, for `--track autopilot` only (R4);
  9. write `decision.json`.

  The stop check stays where it is, in `cli/auto.mjs`, before all of these, for `--track autopilot`.
- **R7 — an old plan is refused (AD13).** A `plan.json` whose `formulaVersion` is not `autopilot-model/2` refuses
  with `YAD-AUTO-DECISION`: `✗ the plan of <goal-id> was made by an older planner (<formulaVersion>)`, then
  `  → yad auto plan <goal> --id <goal-id>, then choose again`. So does an `inputs.json` whose sha256 is not
  the plan's `inputsSha`, because the goal's items are read from it (R3). Nothing is migrated. (Owner decisions 1
  and 7.)
- **R8 — the chosen scenario has whole numbers (P5, TC-29).** When the chosen scenario's `timeMin` or
  `costMicroUsd.total` is not a safe whole number, `choose` refuses with `YAD-AUTO-NO-PLAN`, naming the scenario
  and the field that is "not available". This holds for both tracks: the contract's words (Owner decision 8).

### The plan, model v2

- **R9 — three tracks, new ids (P6, TC-30).** Golden outputs change.
  - `FORMULA_VERSION` is `autopilot-model/2`.
  - The tracks are `classic`, `autopilot-build` and `autopilot-full`. `tracks` has those three keys, each
    `{fastest, cheapest, balanced, pareto}`, ranked within its own track as today.
  - Scenario ids are `<track>/<policy>/k<agents>`. `track` on each scenario is the track key. The Autopilot
    policies run on both Autopilot tracks.
  - `autopilot-full` is v1's `autopilot` network, unchanged. For a goal with no ready epic, its numbers and the
    `classic` numbers stay exactly v1's. The worked example's headline numbers stay: `autopilot-full`
    4611/4629/4644 (fastest, balanced, cheapest), `classic` fastest 4660.
  - `autopilot-build` has no Shape activities (R10).
  - Both Autopilot tracks count `unreviewedMerges` and the same-vendor penalty as v1's `autopilot` did.
- **R10 — the Build-only shape (AD12, TC-30).**
  - `readGoal` (`intake.mjs`) also answers `epics`: the ready epics the goal takes, sorted by id. Each one is
    `{ id, refs, stories }`:
    - `refs`: the goal items that take it, in the items' order;
    - `stories`: one `{ id, repo, ref }` per lane still to build, sorted by `id` then `repo`. `ref` is the item that
      names the lane (an `epic:` goal), or the epic's first ref (a platform goal).
  - Which epic a goal item takes (Owner decision 11):
    - an `epic:` goal: the named epic, for every item;
    - a platform goal: the epics the item is linked to (`allLinks`, `issue-links.mjs:35`, by `itemKey`);
    - a `phase:` item also takes the epic its roadmap record names (`epicId`, `intake.mjs:244`).
  - An item **is covered** when it is linked to at least one epic, and every epic it is linked to is ready or
    shipped. A shipped epic adds no lanes (Owner decision 12). Only covered items put their ready epics in `epics`.
  - `readGoal` also answers `covered`: the ref of every covered item, in the items' order, always present (`[]`
    when none). An item can be covered and in no epic's `refs`: its epics are shipped, or its ready epic has no
    lane left. Such an item adds no work (Owner decision 21). An `epic:` goal covers every item when its epic is
    ready or shipped, and none otherwise.
  - A ready epic with no lane left to build is not in `epics`, because the model refuses an epic with no stories.
  - A ready epic's lane in a repo that is not connected refuses with `YAD-AUTO-REPO`, as `epicItems` does today.
    In a platform goal, a covered ready epic's story with no repos (`YAD-AUTO-REPO`) or an unusable id
    (`YAD-AUTO-SOURCE`) refuses too, and the message names the goal item that takes the epic (Owner decision 22).
  - When any epic's links cannot be read (`allLinks().unreadable`), no platform item is covered, and `readGoal`
    answers a note that `plan` prints as a warning: `the issue links of <epics> could not be read, so the plan
    guesses the stories of every item`. Then `covered` is `[]` too. The answer's field is `note`, present only then.
  - The epics are read after the 25-item check, so a goal that is too large is refused first, and no ledger is read.
  - `buildInputs` puts the list in `inputs.goal.epics` as a model input in the `inputs.json` form:
    `{ value: [...], status: "measured", source: "the Product's ledger" }`, always present (`value: []` when
    empty). Only ids, refs and repo names go in, so the inputs stay free of text anyone typed, and the pure model
    gets the real stories without reading a file. `kMax` counts the lanes' repos too. `buildInputs` puts
    `covered` in `inputs.goal.covered` the same way: `{ value: [...], status: "measured", source: "the Product's
    ledger" }`, always present.
  - The model's `breakdown` (the contract's shape, unchanged) holds the ready epics first, sorted by id, then the
    guessed epics `E1…` of the items that are not covered (not in `covered`), grouped as today. A real story is
    `{ id, ref, repo, tasks }` with `id` the story id, or `<story-id>@<repo>` when the story has more than one
    lane left to build (Owner decision 26). `route` is read from the items that are not covered. `tasks` is
    the sizing table's, for real stories too.
  - **What each track builds** (Owner decision 10):
    - `classic` and `autopilot-full`: every story of the breakdown. Shape activities only for guessed epics.
    - `autopilot-build`, when at least one epic is ready: only the real stories of the ready epics. The items that
      are not covered are left out, because the run does not take them (`notReady`, which is `items − covered`).
    - `autopilot-build`, when no epic is ready: the guessed stories, with no Shape activities.
  - A story with no Shape before it starts with no predecessor (`pred: []`).
  - Activity ids stay in the thread's `<epic>-<story>.<task>.<part>` form: a real story's are `<story>.T<k>.work`,
    `.review` and `.stop`, with `<story>` the breakdown id above.
  - A malformed `goal.epics` (a value that is not a list, an epic with no stories, a field that is not a string)
    throws, as the model's other input checks do.
- **R11 — the estimate mark (TC-31).**
  - Each `autopilot-build` scenario carries `estimate: true` when it is computed from guessed stories, that is, when
    no epic is ready. Then the run cannot start yet: S06's `ready` row refuses a goal with no ready epic.
  - `estimate` is absent otherwise, and absent on the other tracks.
- **R12 — per-activity budgets (P7, TC-32).**
  - Each named scenario (one that `fastest`, `cheapest` or `balanced` names) carries `budgets`.
  - When its `timeMin` and `costMicroUsd.total` are both whole numbers, `budgets` has one entry per agent
    activity (`agent: true`), sorted by id: `{ <activity id>: { costMicroUsd, timeMin } }`.
    - `costMicroUsd` is that activity's cost, Claude and OpenAI together (`costing`).
    - `timeMin` is its expected duration `d`.
  - Otherwise `budgets` is `"not available"` (Owner decision 1). `choose` refuses such a scenario anyway (R8).
  - No rounding is needed. Each value is already a whole number, and the cost of an activity that is not an
    agent's is 0. So the costs sum exactly to `costMicroUsd.total`.
  - The **work time** of a scenario is the sum of `finish − start` over its timeline's agent activities (kinds
    `author`, `work`, `agent-gate`, `agent-review`). The budgets' `timeMin` values sum to it. No new field holds it.
  - The model keeps a guard: it throws if either sum differs. On valid inputs it cannot fire; it is there to catch a
    later edit that breaks the sums.
- **R13 — still deterministic (TC-33).** The model still imports nothing, reads no clock, locale or random source,
  uses whole numbers only, and breaks every tie by id. The same `inputs.json` gives the same `plan.json` sha256
  under the test's `TZ`, `LANG` and folder mixes, for the worked example and for a goal with two ready epics.
- **R13a — how a unit's budget is read from the plan (for S07 and S08).** The model's parts are not the run's seven
  steps, so the runner (`units.mjs`, S08) maps them. This spec fixes the rule now, so the budgets S05 writes are
  enough. No model v3 is needed (Owner decision 13). For one lane, with `W` the sum of its `.work` budgets, `V` the
  sum of its `.review` budgets, and `s` the inputs' `tokens.planShare` in per mille (‰):

  | Run step | Budget, cost and time each | Why |
  |---|---|---|
  | `spec` | `⌊⌊W × s ÷ 1000⌋ ÷ 2⌋` | the plan tier's share of the task work, half of it |
  | `tasks` | `⌊W × s ÷ 1000⌋ − spec` | the rest of the plan tier's share |
  | `implement` | `W − ⌊W × s ÷ 1000⌋` | the build tier's share |
  | `checks`, `pr`, `merge` | 0 | the runner's own acts, with no session |
  | `review` | `V` | the reviewer sessions |
  | (`.stop`) | not a unit | the owner's wait |

  The parts sum exactly to `W + V`. The cost split is close, not exact: the model prices the plan and build shares
  at different tiers, and this rule splits the lane's total by tokens.

### What the owner sees

- **R14 — `plan` names the tracks (TC-31).** Without `--json`, `plan` prints:
  - `  Build Autopilot balanced <time> · <cost> · <n> of your actions`, then ` · estimate: uses guessed stories` when
    that scenario has `estimate`;
  - `  Full Autopilot balanced …`;
  - `  Classic …`;
  - `  next: yad auto choose <goal-id> --track autopilot --scope build|full, or --track classic (you run it)`.

  The link page's line becomes `` To choose (you run it): `yad auto choose <goal-id> --track autopilot --scope
  build|full`, or `--track classic`. `` (Owner decision 7.)
- **R15 — `choose` and `status` show the scope (P8).**
  - `choose`: `✓ chose autopilot · build for <goal-id>: <scenario> (plan <sha12>)`; classic as today.
  - `status`: the ui-design line `choice: autopilot · build · autopilot-build/balanced/k1 (<login>, <date>)`;
    classic reads `choice: classic · <scenario> (…)`.
  - The `status` answer gains `scope` (the decision's scope, or null) and `run: null`. S09 fills `run`.
- **R16 — the HTML report reads v2 (P9, TC-31).**
  - The page draws two tracks: the **run track** and `classic`. The run track is `autopilot-build` (before T08,
    v1's `autopilot`). `autopilot-full` is not drawn anywhere on the page in this epic: no dot, no card, no row.
  - Its Autopilot command reads `yad auto choose <goal-id> --track autopilot --scope build --scenario <id>`.
  - When the shown run-track scenario has `estimate`, the page says `estimate: uses guessed stories` beside it.
  - The "Chosen" banner (`page.mjs:563`) reads the decision's `scope` when it has one:
    `Chosen: autopilot · build · <scenario>.`
  - The page still inlines `model.mjs` as it is, so the page and the CLI give the same plan.

### The bridge while the tracks are renamed

- **R16a — one short-lived reader for both names.** The rename is split so no task has more than 3 files, and each
  task merges on its own PR (Owner decision 9). Until the model flips (T08), readers accept both names:
  - `trackOf(plan, key)`: `plan.tracks[key]`, else, for a key that starts with `autopilot-`, v1's
    `plan.tracks.autopilot`.
  - `runTrack(plan)`: `'autopilot-build'` when `plan.tracks` has it, else `'autopilot'`. Every scenario-level test
    on the page (`s.track === 'autopilot'`, `page.mjs:55`, `:63`, `:83`, `:321`, `:358`, `:432-437`, `:493-494`,
    and the track lists at `:632`, `:672`, `:702`) compares with `runTrack(plan)` instead.
  - `plan.mjs` has `trackOf`; the page has both. The tests read track names, ids and the numbers they pin through a
    helper that does the same, so the flip (T08) moves no pin.
  - T09 removes the bridge from `plan.mjs`, and from then on `choose` refuses a v1 plan (R7). T13 removes it from
    the page. After T13, no reader knows v1's `autopilot` key.
  - At every merged task, the page's command and `choose` agree: the page writes `--scope build` from T06 on, and
    `choose` accepts it (T06: the option is passed and not yet read; T15 on: it is read).

### Outside the lock

- **R17 — nothing else changes (TC-81).** With the lock off, every existing command answers as before. `yad check`
  still reads `--scope=…`. `yad report` answers as before for every command line, a repeated `--confirm` included.
  `npm run lint` is clean, and there is no new dependency.

## Owner decisions

These are the readings this spec takes where the inputs leave a choice, or disagree. The recommendation comes first
in each. Say if one should change.

1. **Read the contract's silent spots without re-locking it.** The contract names these shapes but not these
   details:
   - (a) `inputs.json` `goal.epics`, written in the existing input form `{value, status, source}`;
   - (b) the `@<repo>` suffix on a story id, only for a story that names more than one repo;
   - (c) `budgets: "not available"` on a named scenario whose cost or time is not known;
   - (d) the field name `unconfirmed` in the `YAD-AUTO-CONFIRM` answer ("lists them");
   - (e) `YAD-AUTO-DECISION` for an `inputs.json` that does not match the plan's `inputsSha` ("an old plan");
   - (f) `YAD-AUTO-DECISION` for an `inputs.json` whose items cannot be read (Owner decision 24, T15).

   Recommended: take them as readings, with no trailer. The other way: amend and re-lock `contract.md` first. Then
   T04 (a), T15 (d), T09 (e), T10 (b) and T11 (c) carry `Contract-Change: yes`.
2. **Authors are read again at `choose`, not stored at `plan`.**
   - The other way: store them in `goal.json`. That changes its locked `refs` row, which this epic's contract does
     not supersede.
   - Reading at `choose` also means a committed file cannot fake an author.
   - The cost: up to 25 platform calls at `choose`. A failed call marks only that item as not the owner's.
   - So the milestone queries in `issues.mjs` need no author field.
3. **The owner is a platform login, never a git name.** The login is compared ignoring case, on the item's own
   platform and host. With no login (`YAD_PLATFORM_LOGIN=0`, `gh` logged out), every item must be confirmed.
4. **An `epic:` goal's items always need `--confirm`** (fail closed). A story file's `owner:` line is plain text that
   anyone, an agent too, can write, so it proves nothing.
   - The other way: trust the gate. An `epic:` item is the owner's when a person approved the epic's stories step.
     But approvals are not in one place: this epic's own `.sdlc/approvals.json` is `[]`, because its approvals came
     through review PRs. A sound reader is S06's work (its `ready` row reads "approved by a person"). That reading
     could replace this one once S06 has built it.
5. **`--confirm` edge cases.**
   - A ref that is not in the goal is refused, so a typo never passes for a confirmation.
   - The owner's own item may be confirmed.
   - `--track classic` takes `--confirm` and records it, but reads no author.
   - `confirmed` lists every ref the owner named, not only those that needed it.
6. **`yad report` keeps the last `--confirm`** when two are given, as today, so TC-81 holds.
7. **New wording that ui-design does not cover.**
   - classic with `--scope`: `✗ --scope is for --track autopilot; classic has no mode`;
   - the old-plan refusal at `choose` (R7): `✗ the plan of <goal-id> was made by an older planner
     (<formulaVersion>)` / `→ yad auto plan <goal> --id <goal-id>, then choose again`. ui-design section 2's "Old
     plan or plan changed" line (`✗ the plan changed after you chose it …`) is about a choice already made, so it
     stays for the run's `decision` row (S06);
   - the plan lines and the link page line (R14).
8. **The whole-number check holds for both tracks**, as the contract's `choose` paragraph reads.
   - The effect: a goal planned with no calibration (cost "not available") cannot be chosen, even as classic.
   - The owner confirmed this reading on 2026-12-24, for every track.
   - The other way: check only `--track autopilot`. That reading is narrower than the contract's words.
9. **The track rename is split with a short-lived bridge (R16a), so every task keeps to 3 files and merges on its
   own.**
   - Each task is its own PR, as S02's were, so `main` after each one must make sense. The order does that:
     - the page writes `--scope build` from T06;
     - `choose` reads the scope from T15;
     - the flip in T08 also sets `estimate`, so no merged plan offers guessed Build numbers without the mark.
   - The bridge costs two clean-up tasks (T09, T13).
   - Between T08 and T12 the plan carries `estimate`, but no line says it yet. The data is right; only the words
     come later.
   - The other way: one 8-file task, which the atomic guard refuses without `--force`, a flag only the person may
     ask for. Or merge T06 to T09 as one grouped PR.
10. **When any epic is ready, the Build track holds only the ready lanes** (R10). Guessed stories appear on Build
    only when no epic is ready, and then `estimate: true` also means "cannot run yet".
    - Why: the 1× warnings (W1, W2) and the 2× ceiling (S6) measure against the chosen plan. With guessed work in
      it, they would fire late.
    - The cost: the Build plan no longer shows that the goal holds more work. `classic` and `autopilot-full` still
      plan every item.
    - The other way: Build plans every item, ready or guessed, and marks it `estimate`.
11. **How a goal item finds its epic** (R10).
    - Through the issue links (`yad issues link`), and, for a `phase:` item, also its roadmap record's `epicId`.
    - An item is covered only when every epic it is linked to is ready or shipped.
    - S06's `ready` row and S08's `notReady` list need this same mapping. So `readGoal` keeps it in one place, and
      both should call it. `notReady` is `items − covered`.
    - The other way: an item is covered when any one of its epics is ready. That would leave out work from a
      not-ready epic without saying so.
12. **An item linked to a shipped epic adds no work.** It counts as covered, with no lanes. The other way: plan it
    as guessed work.
13. **The unit-budget table (R13a) is a fixed rule over the budgets, not new model output.** S08 builds it.
    - The other way: a model v3 that writes one activity per run step. That is exact on cost, but changes the model
      and the golden files again.
14. **"Ready-for-build" is `epicStage(...) === 'in-build'`.** S06's `ready` row should use this same reader, and add
    its own check that a person approved the test cases. A goal can then plan an epic as ready that the preflight
    later refuses for its test cases.
15. **One breakdown for all three tracks.** A ready epic's real stories are used on every track, and its Shape
    activities are left out on every track, because its Shape is done.
    - The effect: classic, Build and Full then compare the same remaining work for ready epics.
    - The other way: real stories only on `autopilot-build`. That needs a second breakdown in `plan.json`, a field
      neither contract has.
    - For a goal with no ready epic, every v1 number stays.
16. **"Work time" is the agents' time.**
    - Budgets cover agent activities only, because only they become sessions.
    - Their `timeMin` sums to the time the agents work (R12), not to `timeMin`, which is the makespan (the time from
      the start to the last finish).
    - No new field is added. TC-32 sums the timeline.
17. **Build mode's owner merges are not modelled.** `autopilot-build` keeps v1's per-task activities (work, agent
    review, owner stop). Its `unreviewedMerges` counts the task PRs as v1 did, though in Build mode the owner merges
    each one. A later story can add an owner-merge activity.
18. **The HTML report changes, though ui-design says it does not.** It must: it reads `tracks.autopilot` in 16 places,
    and its `choose` command would be refused without `--scope`. The change is the least that works: the run track,
    the command, the estimate words and the banner's scope. Full Autopilot is not drawn.
19. **A ready epic with a lane in a repo that is not connected refuses the plan** (`YAD-AUTO-REPO`), as an `epic:`
    goal does today. The other way: treat the item as not covered.
20. **Known limits of issue trust.**
    - The author is the person who opened the item, not the last person to edit it. An item the owner opened and
      someone else edited passes as the owner's. Comments are never read.
    - An item edited after `choose` stays trusted. Nothing reads it again.
    - An item an agent opened under the owner's login counts as the owner's.
    - An item imported into the repo under the owner's login counts as the owner's. A GitLab project import that
      cannot match an original user records the person who ran the import as the author. GitHub transfers and
      GitLab moves keep the real author.
    - A bot login (`name[bot]`) is read as an author, but it never equals the owner's login. A later task must not
      strip the suffix before comparing.
    - In Build mode the risk is low: the run builds approved stories, not issue text. Full mode (next epic) reads
      issues to shape them, and must look at these again.

21. **`readGoal` answers a `covered` list** (2026-12-23). Without it, an item linked only to a shipped epic is in no
    epic's `refs`, so the model could not tell it from an item that is not covered. It would plan guessed work for
    it, against Owner decision 12. A goal whose items are all built would plan guessed stories for nothing.
    - `covered` is every covered ref, in the items' order. It goes into `inputs.goal.covered` (T04).
    - "Not covered" means "not in `covered`" everywhere: the model (T10), and S08's `notReady`.
    - The other way: an item that is covered with no lane gets an empty epic. The model refuses an epic with no
      stories.
22. **A platform goal refuses when a covered ready epic has a story it cannot build** (2026-12-23). The story has no
    repos (`YAD-AUTO-REPO`) or an id yadflow cannot use (`YAD-AUTO-SOURCE`). An `epic:` goal already refuses for
    these, and such a story cannot be built anyway.
    - Before T03, the same goal planned, with guessed work.
    - The message names the goal item the person typed that takes the epic, for example `(taken by app#1)`, so
      they can see why a story they did not name stops the plan.
    - The other way: treat the item as not covered.
23. **`yad auto plan` refuses a goal with nothing left to build** (2026-12-24). When every item is covered and no
    ready epic has a lane left to build, every track is empty: `classic` and `autopilot-full` plan no story (Owner
    decision 12), and `autopilot-build` has no ready epic and no item left to guess for. So the refusal is about the
    goal, not one track, and it comes before `inputs.json`, `plan.json` or the report is written.
    - The message says "nothing left to build" and names each item with the epics it is linked to (shipped, or
      with no lane left), so a wrong link is easy to see.
    - It refuses with the code `YAD-AUTO-NOTHING-LEFT`. The owner chose a code of its own (2026-12-24); the change
      epic `EP-autopilot-run-contract` added it to the contract (AD19) and to `AUTO_CODES` (its S01, engine #864).
      This replaces the first reading, which refused with no code.
    - `readGoal` refuses it (T14), because only it knows which epics each item is linked to. `yad auto plan`
      already refuses before its first write when `readGoal` refuses, so nothing is left behind.
    - Tests: the refusal, and a mixed goal (some items not covered) that still plans.
    - The other way: plan zero work. That draws a report of zeros, and a run of it would stop at once on S11 (a
      forecast of 0 fires it), so it only moves the same answer one step later.
24. **`choose` refuses when it cannot read the goal's items** (2026-12-24). `choose` reads the items from
    `inputs.json`. When that file is missing or has no usable `items`, an empty list would pass the issue-trust check
    (R4). So it refuses with `YAD-AUTO-DECISION`: `the inputs of <goal-id> could not be read`, and writes no decision.
    - The other way: treat it as a goal with no items. That would write a decision no check looked at.
25. **The codes go in first, in their own task, T07** (2026-12-24). R1 adds three codes to `AUTO_CODES`, and
    `cli/test-auto.mjs` pins that list exactly. That test is not one of T15's three files, so T07 adds the codes and
    the pin, and merges before T15.
    - The other way: T15 takes four files, past the atomic guard.
    - The numbers were swapped the same day: the lane's `implement` step was already open for T07, and a step
      open for one task closes only for that task. So the codes are T07, and the `choose` work is T15. T15 comes
      right after T07, before T08 and T09, which build on it.
26. **A real story's id takes `@<repo>` while it has more than one lane left to build** (2026-12-24). `goal.epics`
    carries only the lanes left to build, each exactly `{id, repo, ref}` (the re-locked contract), so the model
    cannot see every repo a story names. A story with two lanes left is `<story-id>@<repo>` for each; once one has
    shipped, the other is the plain story id, while its `ref` stays as intake wrote it. This keeps the contract's
    "only for a story that names more than one repo": a one-repo story never takes the suffix.
    - So a lane's id can change when its sibling lane ships. S08 finds a lane by its story id and repo, never by
      rebuilding the id from the story file.
    - The other ways: intake sends each story's declared repos (a change to the locked `goal.epics` shape, so a
      change epic), or the model reads the repo from `ref` (true only for an `epic:` goal).

## Non-goals

- Using the budgets: the session limits (S07), and the unit list and the R13a mapping (S08).
- `run` refusing `scope: "full"` (S08), the `decision` and `ready` preflight rows (S06), and the content of the
  `run` field of `status` (S09).
- `cli/auto/record.mjs` and `cli/auto/stops.mjs`. S03 changes them at the same time, and this story needs neither.
- Drawing Full Autopilot in the HTML report.

## Plan

The code changes are in `cli/issues-write.mjs`, `cli/auto/intake.mjs`, `cli/auto/inputs.mjs`, `cli/argv-flags.mjs`,
`bin/yad.mjs`, `cli/auto.mjs`, `cli/auto/plan.mjs`, `cli/auto/model.mjs` and `cli/auto/view/page.mjs`. New tests go
in the existing test files, so `package.json` does not change. The two-ready-epic goal of TC-30, TC-32 and TC-33 is
built inside `test-auto-model.mjs` from the worked example's inputs plus a `goal.epics` input. It is not a stored
file. No commit carries a `Contract-Change` trailer (Owner decision 1).

Golden files:
- `cli/fixtures/autopilot/plan.json` is made again from the worked example's `inputs.json` in T08, T10 and T11. Its
  diff is read by hand each time. `classic` and `autopilot-full` must equal v1's numbers, apart from ids and
  `track`.
- `cli/fixtures/autopilot/inputs.json` does not change. It is the worked example's frozen input, so it keeps its
  `formulaVersion: "autopilot-model/1"` while the golden `plan.json` says `/2`. The model reads neither that field
  nor a missing `goal.epics` (read as none) or `goal.covered` (read as `[]`). A comment beside the golden test says so. The CLI tests compare the
  plan, not the inputs, with the golden file (`goldenFor`, `test-auto-plan.mjs:129`).
- The field-by-field test against `worked-plan.json` maps its `autopilot` track to `autopilot-full` (ids
  `autopilot/…` → `autopilot-full/…`).

The test fakes:
- The `choose` tests run with `YAD_PLATFORM_LOGIN=0` and a fake platform that sends no author (`test-auto-plan.mjs:309`,
  `:313-331`, `cliProduct` `:533`). So from T15, every `--track autopilot` choose there must name each item with
  `--confirm`, or the fake must answer `gh api user` and an issue's `user.login`. The fakes live in the test file,
  so `cli/fixtures/autopilot/engine-nine.json` does not change.
- No test may reach the real platform: an item named by `--confirm` is not read (R4), and every other read goes
  to the fake.
- The page tests run the live model (`pageData`, `test-auto-report.mjs:323-331`). So in T06 every page test that
  pins a value of the Autopilot scenario (`:352-360`, `:404`, `:461`, `:466`, `:573`, `:842`) reads it from
  `data.plan` through the test's helper, and the dot counts (`:355`, `:842`) count the scenarios of the two drawn
  tracks, not every scenario. Before T08 the two counts are the same number.

These existing tests change on purpose:

| Test | Why it changes | Task |
|---|---|---|
| every page test that pins the Autopilot track, its ids or its numbers (`test-auto-report.mjs:352-360`, `:404`, `:461`, `:466`, `:573`, `:842`); `keys(p.tracks)` (`test-auto-contract.mjs:121`, `:136`, `:157`), which accepts either key set until T09 | R16, R16a | T06 |
| choose tests that pass `--track autopilot` with no `--scope`, the `decision.json` deep-equals, every `tracks.autopilot` read, and the terminal line's numbers, now read from the plan (`test-auto-plan.mjs:472-490`, `:567`, `:576-585`, `:595-603`, `:786`) | R1, R5, R16a | T15 |
| `formulaVersion` `autopilot-model/1` (`test-auto-model.mjs:237`) and the track pins of `test-auto-model.mjs` | R9 | T08 |
| the plan's terminal lines (`test-auto-plan.mjs:576-585`); the contract test's key set, now exactly the three keys | R14, R9 | T09 |

`test-auto-contract.mjs` may also be changed by S03. Merge that file with care.

## Tasks

<!-- yad:tasks -->
## T01 — read an item's author
**Files:**
- `specs/EP-autopilot-run-S05/spec.md` (with `link.md`)
- `cli/issues-write.mjs`
- `cli/test-issues-write.mjs`

**Done when:** `readItem` answers `author` (GitHub `user.login`, GitLab `author.username`), null when missing or
not a login, with a test for each platform, a missing author, and a name that fails `LOGIN_RE`. The title and body
are handled as before. The whole suite passes.

## T02 — who wrote each goal item
**Files:**
- `cli/auto/intake.mjs`
- `cli/test-auto-intake.mjs`

**Done when:** `itemAuthors` holds R3 and the "owner's item" rule. Tests cover items by the owner and by another
login (fake `gh`), an author the platform does not return, a failed read, a logged-out owner, a case difference, a
skipped ref that is not read, a ref that fails `parseRef`, and an `epic:` item that is never the owner's (TC-27 and
TC-28, unit half). The whole suite passes.

## T03 — the ready epics a goal takes
**Files:**
- `cli/auto/intake.mjs`
- `cli/test-auto-intake.mjs`

**Done when:** `readGoal` answers `epics`, `covered` and the links note as R10 says. Tests cover an `epic:` goal that is ready
and one that is not, issues linked to two ready epics, an item linked to a ready and a not-ready epic, an item
linked to a shipped epic, a `phase:` item's `epicId`, unreadable links, a shipped and a retired story, a lane that
build-state marks shipped, and a lane in a repo that is not connected. The whole suite passes.

## T04 — the ready epics go into the inputs
**Files:**
- `cli/auto/inputs.mjs`
- `cli/test-auto-plan.mjs`
- `cli/auto/view/page.mjs` and `cli/test-auto-report.mjs`: so the page's inputs list leaves `goal` out (found in T04).

**Done when:** `buildInputs` writes `goal.epics` and `goal.covered` as `{value, status: "measured", source}` (each
always present) and counts the lanes' repos in `kMax`, with a test. The plan of a goal with no ready epic is unchanged (the golden tests pass
as they are). The whole suite passes.

## T05 — `--scope` given, and `--confirm` a list
**Files:**
- `bin/yad.mjs`
- `cli/argv-flags.mjs`
- `cli/test-agents-file.mjs`

**Done when:** R2 holds. `yad report --post --confirm <v>` works as before, and with two values it takes the last,
as before, with a test. `yad check --scope=…` is unchanged. The guard's tests pass unchanged. The whole suite
passes.

## T06 — the page and the contract tests read the tracks through the bridge
**Files:**
- `cli/auto/view/page.mjs`
- `cli/test-auto-report.mjs`
- `cli/test-auto-contract.mjs`

**Done when:** the page has `trackOf` and `runTrack`, every scenario-level track test goes through `runTrack`, the
page draws only the run track and `classic`, and its command reads `--track autopilot --scope build --scenario <id>`
(R16, R16a). The page tests and the contract tests read track names, ids and pinned numbers through a helper, as the
Plan says, and the contract tests accept either key set. Nothing the page shows changes on today's plan except the
command. The whole suite passes.

## T07 — the three `choose` codes
**Files:**
- `cli/auto.mjs`
- `cli/test-auto.mjs`

**Done when:** `YAD-AUTO-SCOPE`, `YAD-AUTO-CONFIRM` and `YAD-AUTO-DECISION` are in `AUTO_CODES`, each with a one-line
meaning, and the pin in `cli/test-auto.mjs` lists them (Owner decision 25). Nothing uses them yet. The whole suite
passes.

## T08 — model v2: three tracks, and the estimate mark
**Files:**
- `cli/auto/model.mjs`
- `cli/fixtures/autopilot/plan.json`
- `cli/test-auto-model.mjs`

**Starts after T15 has merged** (Owner decision 25).

**Done when:** R9 holds, `autopilot-build` has no Shape activities, and every `autopilot-build` scenario carries
`estimate: true` (no real stories are read yet, so all are guessed: R11). The worked-example test maps `autopilot`
to `autopilot-full`, and the headline numbers are unchanged. The golden diff is read: `classic` and
`autopilot-full` differ from v1 only in ids and `track`. The whole suite passes, with no change to `plan.mjs`, the
page or their tests.

## T09 — `plan` and `choose` drop the bridge
**Files:**
- `cli/auto/plan.mjs`
- `cli/test-auto-plan.mjs`
- `cli/test-auto-contract.mjs`

**Starts after T15 has merged** (Owner decision 25).

**Done when:** `plan.mjs` reads only the v2 keys. `choose` refuses an old plan and an `inputs.json` that does not
match (R7, step 4 of R6), with a test. The plan lines name the three tracks (R14, without the estimate words). The
contract test holds exactly the three keys and the `<track>/<policy>/k<agents>` form. The whole suite passes.

## T10 — the Build-only shape uses the real stories
**Files:**
- `cli/auto/model.mjs`
- `cli/fixtures/autopilot/plan.json`
- `cli/test-auto-model.mjs`

**Done when:** R10 (the model half) and R11 hold. Tests: a goal with two ready epics, where `autopilot-build` has no
Shape activity, holds only the ready lanes, has no `estimate`, and its activity ids name the stories (TC-30). The same
goal with no ready epic, where `autopilot-build` carries `estimate: true` (TC-31, model half). A mixed goal, where
Build holds only the ready lanes and `classic` and `autopilot-full` plan every item. A two-repo story's `@<repo>`
ids. A malformed `goal.epics`. An item in `goal.covered` and in no epic's `refs` adds no work: "not covered" means
"not in `covered`", not "in no epic's `refs`". A malformed `goal.covered` (not a list, a ref that is not a string,
or a ref not in `goal.items`) throws, as a malformed `goal.epics` does. The whole suite passes.

**Notes from the T03 review (2026-12-23):**
- A missing `goal.covered` reads as `[]`, as a missing `goal.epics` reads as none: every item is then uncovered,
  which keeps v1's numbers for the frozen `inputs.json`.
- A goal where every item is covered and no ready epic has a lane left gives the model no stories at all:
  `yad auto plan` refuses it with "nothing left to build" (Owner decision 23).

## T11 — per-activity budgets
**Files:**
- `cli/auto/model.mjs`
- `cli/fixtures/autopilot/plan.json`
- `cli/test-auto-model.mjs`

**Done when:** R12 and R13 hold. For each named scenario of the worked example and of the two-ready-epic goal, the
budgets are whole numbers, sorted by id, and sum to the cost and the work time (TC-32). A scenario with a value
"not available" carries `budgets: "not available"`. The R13a split of one lane sums back to its `W + V`. The
determinism test also hashes the two-ready-epic plan under every `TZ`, `LANG` and folder mix (TC-33). The whole
suite passes.

## T12 — `plan` says when Build is an estimate, and when links could not be read
**Files:**
- `cli/auto/plan.mjs`
- `cli/test-auto-plan.mjs`

**Done when:** the Build Autopilot line ends with ` · estimate: uses guessed stories` when its scenario has
`estimate`, and not otherwise (TC-31, terminal half). `plan` prints `readGoal`'s links note as a warning, and puts it
in the `--json` answer's `warnings`. Each has a CLI test. The whole suite passes.

## T13 — the report shows the estimate and the scope, and drops the bridge
**Files:**
- `cli/auto/view/page.mjs`
- `cli/test-auto-report.mjs`

**Done when:** R16 holds and the page's bridge is gone: the page reads `autopilot-build` only, shows
`estimate: uses guessed stories` beside the shown Build scenario when it has `estimate` and not otherwise, and its
"Chosen" banner shows the decision's scope, each with a test (TC-31, page half). R17 holds: the full suite passes,
`npm run lint` is clean, and there is no new dependency.

## T14 — `readGoal` refuses a goal with nothing left to build
**Files:**
- `cli/auto/intake.mjs`
- `cli/test-auto-intake.mjs`
- `cli/test-auto-plan.mjs`

**Done when:** Owner decision 23 holds. `readGoal` refuses (`ok: false`, with a code, a message and a hint, as its
other refusals) a goal where every item is covered and `epics` is empty. The message says "nothing left to build"
and names each item with the epics it is linked to (shipped, or with no lane left). Its code is
`YAD-AUTO-NOTHING-LEFT` (Owner decision 23). It does not refuse when links could not be read (no
item is covered then), when one item is not covered, or when a ready epic has a lane left. Tests: the refusal in
an `epic:` goal and a platform goal, the mixed goal that still plans, and a CLI test that `yad auto plan` writes no
`inputs.json`, `plan.json` or report for it (TC-87, TC-88 of `EP-autopilot-run-contract`). The whole suite
passes.

## T15 — `choose` takes the mode and the confirmations
**Files:**
- `cli/auto.mjs`
- `cli/auto/plan.mjs`
- `cli/test-auto-plan.mjs`

**Done when:** R1, R4, R5, R6 (with step 3a, without step 4), R8 and R15 hold, and `plan.mjs` reads every track through `trackOf`
(R16a), its "Autopilot balanced" line reading the run track. Each has a CLI test: TC-26, TC-27 (both runs), TC-28,
TC-29, a `--confirm` not in the goal, a confirmed item that is not read, a quoted `'#12'` in the hint, and the
`status` line with `scope` and `run: null`, and Owner decision 24 for both tracks (no `inputs.json`, and one with no
usable `items`). The tests in the Plan table for T15 are updated. The whole suite passes.

**Refusal texts the owner accepted (2026-12-24):**
- An unknown scope: `--scope must be build or full (got <value>)`, or `(got an empty value)` for `--scope=`. An
  empty value is given, not missing: it is refused, never read as "no scope".
- R8: `<scenario> cannot be chosen: its timeMin is "not available"` (or `costMicroUsd.total`).
- Owner decision 24: `the inputs of <goal-id> could not be read`.

**Order:** T15 starts after T07 has merged, and comes before T08 and T09 (Owner decision 25).

**Notes from the T02 review (2026-12-23):**
- Match `itemAuthors` rows to the goal's items by position, never by `row.ref`: that ref is printed through
  `forTerminal`, so it can differ from the item's own ref.
- Check `--confirm` values and build `skip` from the items' own refs, after R4's "is this ref an item of the goal?"
  check, never from the text the person typed.
- In the `--confirm` hint, quote every ref that does not match a safe pattern, not only a ref that starts with `#`:
  a platform label is any text not ending in `#`, so a tampered `inputs.json` could put shell characters in it.
<!-- /yad:tasks -->
