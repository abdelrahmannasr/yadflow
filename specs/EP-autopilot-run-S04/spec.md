# Spec — EP-autopilot-run-S04: the run's records and markers

Story: `EP-autopilot-run-S04` (epic `EP-autopilot-run`), engine repo. Contract: `sha256:439c4b5a…`, the re-locked
`EP-autopilot-run-contract/contract.md`: Events (the `run-log.jsonl` record table) and Data model (the `actor` block,
the run marker, the `Autopilot-Run` trailer). The trailer's place is the parent's row, still in force
(`EP-autopilot-contract-update/contract.md`, "Markers on commits and PRs"). Architecture AD1, AD2, AD16; the
`record.mjs`, `actor.mjs`/`gate.mjs`, `commit.mjs` and `build.mjs` rows. Test cases TC-23 to TC-25, TC-25a and
TC-25b (`EP-autopilot-run-ui-update/test-cases.md`).

## Problem

The runner (a later story) writes down every act it and its sessions do. It needs three things to exist first:

- **The run log** (`autopilot/<goal-id>/run-log.jsonl`) is a file with one JSON record per line. The contract adds
  ten record types to it. The code writes only three today.
- **The actor block** is the part of a record that says which agent acted. The contract adds a third assistant,
  `yad-runner`, for the runner's own commits, PRs and merges. It has no model, effort or session, so those are
  null. The code refuses that block today.
- **The `Autopilot-Run` trailer** is a line at the end of a commit message, `Autopilot-Run: <run-id>`. A
  **trailer** is a `Key: value` line in the last paragraph of a commit message. No code writes this one today.

Line numbers below are from this branch (`main` at `572c1f20`). The story's numbers still match.

### What exists today

| Part | What exists | What is missing |
|---|---|---|
| Run-log record types | `appendRunLog` (`record.mjs:229-255`) writes `warning`, `stop` and `notice` (`RUN_LOG_TYPES`, `:123`; the check is `runLogRecord`, `:137-166`). It refuses any other type (`:139`). S03 added stop rules S10–S12, `unit`, `reason` and `choices`. S01 made `readRunLogFull` (`:96-112`) list the lines it cannot read. `runTotals` (`stops.mjs:483-530`) already reads `step`, `review`, `session` and `resume` lines. | The ten new types: `start`, `session`, `step`, `pr`, `review`, `merge`, `outcome`, `resume`, `end`, `summary`. A test (TC-56, `test-auto-stops.mjs:478-501`) still pins `summary` and `step` as refused. |
| Actor block | `actorBlock` (`actor.mjs:30-38`) checks the nine keys in the contract's order, all or nothing. `prActor` (`:69-90`) reads the PR marker through `markerActor` (`:46-57`), which calls `actorBlock` (`:53`). `closingRecord` (`epic-state.mjs:1949`) and `yad status` (`status.mjs:150`) also read through `actorBlock`. | `yad-runner` is not in `ACTOR_ASSISTANTS` (`:17`), and `model`, `effort` and `session` must be text (`:36`), so a null is refused. `yad status` prints a yad-runner act as `…, ()` (`status.mjs:336`). |
| Gate-sync | `gateSync` reads the marker through `autopilotActor` (`gate.mjs:1074-1081`, called at `:962` and `:994`), which calls `prActor`. | Nothing in `gate.mjs`. Once `actorBlock` takes `yad-runner`, gate-sync reads it the same way. Only a test (TC-25a) is missing. |
| Trailer | The `commit-message` gate (`checks/commit-message.sh:230-242`, and the same file under `skills/yad-checks/templates/checks/`) checks the order of `Task`, `Contract-Change` and `Co-Authored-By` only, as the contract says. TC-61 (`test-auto-actor.mjs:242-281`) already shows both copies pass a message with `Autopilot-Run` in the contract's place, and pass it anywhere. | `buildCommitMessage` (`commit.mjs:23-53`) has no input for the trailer, and `runCommit` (`:61-143`) passes none. No code writes the trailer. |
| In-process actor | `actorOf` (`build.mjs:116-121`) checks the block. `planStep` (`:126-127`), `trustEntry` (`:272-273`) and `buildShip` (`:785-786`) take `actor`, and `buildStep` (`:430`, `:458`) and `buildTrust` (`:553`, `:573`) pass it on. No CLI flag sets it: `bin/yad.mjs:1406-1409` passes no `actor`, and `--actor` is not in `VALUE_FLAGS` or `LIST_FLAGS` (`cli/argv-flags.mjs`). The guard refuses `--actor` on any yad command (`agent-guard.mjs:1700`, S02). TC-57/TC-58 test the build functions with a `claude-code` actor. | A test that a `yad-runner` actor goes through them, and TC-25b, a static test that no command takes `--actor`. No code change. |

## Requirements

Words used below.

- **Whole number**: a safe integer ≥ 0.
- **Text**: the actor block's rule (`actor.mjs:27`): a string of 1 to 200 characters, trimmed, with no control
  character.
- **A SHA**: 40 or 64 lowercase hex characters (a git commit id).
- **A run id**: what `runIdOk` accepts (`record.mjs:127-128`). See Owner decision 3.
- **A unit id**: what `unitIdOk` accepts (`stops.mjs:474`): `<story-id>/<repo>/<step>`.
- **An epic id**: `EP-<lowercase words>`. **A story id**: `EP-<lowercase words>-S<n>`.

### The actor block (`cli/auto/actor.mjs`)

- **R1 — `yad-runner` is a third assistant.** (Criterion 2.)
  - `ACTOR_ASSISTANTS` (`actor.mjs:17`) becomes `['claude-code', 'codex', 'yad-runner']`.
  - In `actorBlock` (`:35-36`): when `assistant` is `"yad-runner"`, `model`, `effort` and `session` must each be
    exactly `null`, and `run` and `assistantVersion` must be text. For `claude-code` and `codex`, all five stay
    text, as today.
  - Everything else is unchanged: the nine keys, in `ACTOR_KEYS` order, `kind: "agent"`, `track: "autopilot"`, a
    role from `ACTOR_ROLES`. A `yad-runner` block with a model, or any other assistant, gives `null` (TC-24).
  - `actorBlock` does not tie a role to `yad-runner` (Owner decision 6).
- **R2 — gate-sync reads a `yad-runner` marker the same way.** No change to `gate.mjs` or `prActor`. A merged PR
  with the `autopilot` label and a marker `{"run": …, "actor": <yad-runner block>}` by its author or merger gives
  the step's `closed` record that block, through `gateCi` and `gateSync`, as TC-59 does for `claude-code`
  (TC-25a).
- **R3 — `yad status` shows a `yad-runner` act without empty parts.** `agentLine` (`status.mjs:333-337`) prints
  `yad-runner <assistantVersion>, role <role>, run <run>` when `model` is null. Other acts print as today. The
  `ACTOR_NOTE` beside them is unchanged.

### The run-log records (`cli/auto/record.mjs`)

- **R4 — ten new types.** (Criterion 1.) `RUN_LOG_TYPES` becomes `warning`, `stop`, `notice`, `start`, `session`,
  `step`, `pr`, `review`, `merge`, `outcome`, `resume`, `end`, `summary`. `runLogRecord` (`:137`) checks each new
  type as R5 says. The comment at `:119-122` and the message at `:139` stop saying "not written in this epic".
- **R5 — each new type has exactly the contract's fields.** Every new record also has `run`, a run id (the
  contract: "every record of a run has `run`"; Owner decision 16). A field marked `?` may be left out; when present it must be valid.
  `null` is allowed only where this table says so.

  | `type` | Fields, in the order written | Checks |
  |---|---|---|
  | `start` | `scope`, `planSha`, `by`, `merge`, `agents`, `notReady` | `scope` `build` \| `full`; `planSha` 64 hex; `by` text; `merge` boolean; `agents` whole number ≥ 1; `notReady` an array of epic ids |
  | `session` | `unit`, `pgid`, `assistant`, `assistantVersion` | unit id; `pgid` whole number ≥ 1; `assistant` `claude-code` \| `codex`; `assistantVersion` text |
  | `step` | `unit`, `epic`, `story`, `repo`, `step`, `actor`, `result`, `halted`, `usage`, `denied`, `elapsedMin` | `unit` is `<story>/<repo>/<step>` of the record's own fields; `step` one of the unit steps; `actor` per R7; `result` one of `ok`, `error`, `timeout`, `max-turns`, `max-budget`, `rate-limited`, `stopped`; `halted` boolean; `usage` per R6; `denied` and `elapsedMin` whole numbers |
  | `pr` | `unit`, `repo`, `pr`, `branch`, `sha` | `pr` whole number ≥ 1; `branch` text; `sha` a SHA |
  | `review` | `unit`, `repo`, `pr`, `sha`, `verdict`, `findings`, `actor`, `usage` | `verdict` `pass` \| `changes` \| `block`; `findings` a whole number (a count); `actor` per R7; `usage` per R6 |
  | `merge` | `unit`, `repo`, `pr`, `sha`, `method`, `conditions`, `actor` | `method` per Owner decision 10; `conditions` per Owner decision 11; `actor` per R7 |
  | `outcome` | `repo`, `pr`, `reviewedSha`, `mergedSha`, `verdict`, `unchanged`, `mergedBy` | `reviewedSha` a SHA; `mergedSha` a SHA or `null`; `verdict` as in `review`; `unchanged` boolean; `mergedBy` text or `null` |
  | `resume` | `by`, `choice`, `unit?`, `ceiling?` | `choice` `resume` \| `skip` \| `end`; `ceiling` exactly `{costMicroUsd, timeMin}`, whole numbers; Owner decision 8 |
  | `end` | `state`, `units`, `held`, `costSoFar`, `timeSoFar`, `next` | `state` `finished` \| `stopped` \| `ended`; `units` exactly `{total, done, skipped, held}`, whole numbers; `held` an array of exactly `{unit, because}` (Owner decision 9); `costSoFar`, `timeSoFar` as on `stop` (whole number or `"not available"`); `next` an array of the contract's fixed ids, each once: `resume`, `checkpoint-push`, `records-pr`, `review-prs`, `release` |
  | `summary` | `rule`, `what`, `contractHashBefore?`, `contractHashAfter?` | `rule` `Σ1` \| `Σ2`; `what` text; each hash `sha256:<64 hex>` (Owner decision 12) |

  In `step`, `pr`, `review` and `merge`, `repo` is text with no `/` or space, and the unit's repo part equals
  `repo`. In `pr`, `review` and `merge`, the unit's step part is the record's type (`pr`, `review`, `merge`).
  (Owner decision 7.)
- **R6 — strict shape.** A new record with a field the table does not name, or a nested object (`usage`,
  `ceiling`, `units`, an entry of `held`) with a key it does not name, is refused. Nothing is dropped. `usage` is
  exactly `{costMicroUsd, tokens, read}`: `costMicroUsd` and `tokens` whole numbers, `read` a boolean (Owner
  decision 13). `warning`, `stop` and `notice` keep today's rule, which drops an unknown field (Owner decision 1).
- **R7 — the actor inside a record.** In `step`, `review` and `merge`, `actor` must be a whole block
  (`actorBlock`, R1), written in `ACTOR_KEYS` order, and `actor.run` equals the record's `run`. The role is tied
  to the type (Owner decision 6): `step` takes `role: "build"`, with `claude-code` or `codex` (a writer session) or
  `yad-runner` (the runner's own `checks` step, AD1); `review` takes `role: "review"` with `claude-code` or
  `codex`; `merge` takes `assistant: "yad-runner"` with `role: "merge"`.
- **R8 — written in one order, read back the same.** A new record is written as `t`, `goalId`, `type`, `run`,
  then the table's fields in the table's order. What `appendRunLog` returns is what `readRunLogFull` reads back
  from the file, key for key (TC-23). A refused record throws `record: run-log: <why>` and writes nothing.
  `readRunLogFull` and `readRunLog` are not changed (Owner decision 2).

### The trailer (`cli/commit.mjs`)

- **R9 — the runner's commits carry `Autopilot-Run`.** (Criterion 3.)
  - `cli/manifest.mjs` gains `AUTOPILOT_RUN_TRAILER = 'Autopilot-Run'` beside the other trailer names
    (`manifest.mjs:459-464`), and its order comment names it.
  - `buildCommitMessage` (`commit.mjs:23`) takes `autopilotRun = null`. When given, it must be a run id, or the
    call throws. The trailer `Autopilot-Run: <run-id>` goes after `Task` and `Contract-Change` and before
    `Co-Authored-By`. A call with both `autopilotRun` and `override` throws (Owner decision 4).
  - `runCommit` passes `opts.autopilotRun` to it (`:123-129`), and its answer gains `autopilotRun` only when it
    is set (`:132`), as `build.mjs:208` adds `actor` only when given. Every other `yad commit --json` answer stays
    as today.
  - Only an in-process caller can set it. `bin/yad.mjs:1385` does not pass it, and no flag is added (Owner
    decision 5). Without it, every message is byte for byte as today.
- **R10 — the gate accepts it.** No change to either copy of `checks/commit-message.sh`. A commit made by
  `runCommit` with `Task`, `Contract-Change` and `Autopilot-Run` passes both copies of `commit-message.sh` and
  `spec-link.sh` (TC-25).

### The in-process actor (`cli/build.mjs`)

- **R11 — the build functions take a `yad-runner` actor.** (Criterion 4.) No code change. With R1 in place, a
  `yad-runner` block given to `planStep`, `trustEntry`, `buildShip` and `closingRecord` is written whole, in key
  order, with its nulls, and read back through `actorBlock`. A `yad-runner` block with a model is refused by the
  three build writers (`actorOf`) and dropped by `closingRecord`, as today for any broken block.
- **R12 — no CLI command takes `--actor`** (AD2, TC-25b). A static test reads the sources and asserts:
  - `VALUE_FLAGS` and `LIST_FLAGS` (`cli/argv-flags.mjs`) hold no `--actor`;
  - no file in `bin/` or `cli/` (test files left out) reads `o.actor`, `o['actor']` or `opts.actor`;
  - the `commands.buildStep`, `buildTrust` and `buildShip` calls in `bin/yad.mjs` pass no `actor` key;
  - outside test files, the text `--actor` is only in `cli/agent-guard.mjs` (its refusal, `:1700`).

### Outside a run

- **R13 — nothing else changes.** A record, closing, trust run, ship or commit without an actor or a run id is
  written byte for byte as today. The full suite, `npm run coverage` and lint pass. No new dependency.

## Owner decisions

These are the readings this spec takes where the inputs leave a choice or disagree. The owner accepted all 16
recommendations on 2026-12-26; each decision below takes its recommended option.

1. **Extra fields: refuse on the ten new types, keep dropping on the old three.** TC-23 wants a record with one
   extra field refused. Today `warning`, `stop` and `notice` drop an unknown field, and tests pin that
   (`test-auto-stops.mjs:462`, `:520`).
   - (a) Strict on the new ten only. **Recommended.** It meets TC-23 and changes no record the code writes today.
   - (b) Strict on all thirteen. One rule, but it changes the guard's stops (`notify.mjs`) and two pinned tests.
2. **The reader does not check shapes.** `readRunLogFull` lists only lines that are not a JSON object. A well-formed
   line of the wrong shape (a hand edit) is still read.
   - (a) Leave the reader as it is in S04. **Recommended.** `runTotals` tests write partial `step` lines by hand
     (`test-auto-stops.mjs:191-252`). A shape check in the reader would mark them unreadable and change S01's
     counts.
   - (b) Check shapes in the reader too, and list a bad shape as unreadable (the contract's "a line that cannot be
     read stops the run"). Fits better with the runner, but belongs with the runner story (S08).
3. **The run id form.** The contract's `runId` is `R-<YYYYMMDD>-<4 hex>`. `runIdOk` accepts any 1–64 characters
   of letters, digits, `.`, `_` and `-`. Tests use `r1` and `R-20261216-01`. The actor's `run` is only checked
   as text (`actor.mjs:52`, `:36`).
   - (a) Keep `runIdOk` for the new records and the trailer. **Recommended.** The runner mints the id; tightening
     belongs with it, in one change across the stop record, the actor and the trailer.
   - (b) Require the contract's form on the ten new records and the trailer now. Stricter, but then a `stop` and a
     `step` of the same run follow different rules.
4. **`Autopilot-Run` and `Ledger-Override`.** The contract places `Autopilot-Run` after `Task` and
   `Contract-Change` and before `Co-Authored-By`. It does not say where it goes against `Ledger-Override`
   (`yad commit --manual --reason`, E49).
   - (a) Refuse the pair. **Recommended.** `--manual` is a person's door past the ledger hook; the runner never
     uses it.
   - (b) Allow both, as `Task`, `Contract-Change`, `Autopilot-Run`, `Ledger-Override`, `Co-Authored-By`.
5. **How the run id reaches `runCommit`.** AD2 says no command takes `--actor`; the same risk holds for a forged
   trailer.
   - (a) An in-process option only (`opts.autopilotRun`), with no flag. **Recommended.** Note that `--run` is
     already a value flag (for `yad build step … --run <uid>`); `bin/yad.mjs:1385` must never pass it to
     `runCommit`. T05's test asserts `bin/yad.mjs` never names `autopilotRun`.
   - (b) A flag such as `--autopilot-run`. An agent could then forge the trailer from the shell (the guard refuses
     `git commit` and yad write commands inside a run, AD1, but not outside one).
   - `runShip` (`ship.mjs:15-18`) does not forward it in S04. The runner (S08) calls `runCommit` itself, or a
     later task adds it to `runShip`.
6. **Which role goes with `yad-runner`.** The contract says `yad-runner` is for "the runner's own commits, PRs and
   merges" and names only `role: "merge"` for runner merges.
   - (a) `actorBlock` allows any role with `yad-runner`; the record types tie roles (R7: `step` build, `review`
     review, `merge` yad-runner + merge). **Recommended.** The contract ties no role to the assistant, and a PR
     marker for a runner-opened PR may need `build`.
   - Under (a), a `step` record for a `checks` unit, which the runner runs itself (AD1), carries a `yad-runner`
     actor with `role: "build"`. The contract names no role for that case; `build` is the closest (the writer's
     lane). The other reading would add no actor to such a step, but the contract lists `actor` with no `?`.
   - (b) `actorBlock` allows only `merge` with `yad-runner`. Stricter, but it may refuse a runner PR marker later.
   - (c) No tie anywhere. Simplest, but a `merge` record could then name a writer session.
7. **Fields that must agree inside a record.** R5 checks that `step`'s unit is `<story>/<repo>/<step>`, that the
   repo part of the unit equals `repo`, and that a `pr`, `review` or `merge` record's unit ends in its own type.
   The contract does not say this. **Recommended**, because a record that disagrees with itself cannot be
   counted. The other reading checks each field alone.
8. **`resume`'s `unit?` and `ceiling?`.** The contract marks both optional.
   - (a) `unit` is present exactly when `choice` is `skip`; `ceiling` only when `choice` is `resume`.
     **Recommended**: it matches `resume --skip <unit-id>` and `--ceiling-cost/--ceiling-time`.
   - (b) Each optional on its own, valid when present.
9. **`end.held[].because`.** The contract does not say what it holds. A free text field could carry text from a
   session into a committed file.
   - (a) A unit id (the skipped unit it waits on) or a stop id `stop-<n>`. **Recommended.** Ids only, like notices.
   - (b) Text (the actor's rule).
10. **`merge.method`.** The contract says "the repo's merge method".
    - (a) One of `merge`, `squash`, `rebase` (the three GitHub and GitLab methods). **Recommended**: the record
      says what happened; whether a rebase merge is allowed is the runner's choice.
    - (b) Only `merge` and `squash`.
11. **`merge.conditions`.** The contract says "the ids above, all passed".
    - (a) Exactly `M1`, `M2`, `M3`, `M4`, `M5`, `M6`, `M6b`, `M7`, `M8`, in that order. **Recommended**: a merge
      record that lists fewer would mean a merge with a condition unchecked.
    - (b) The same without `M8` (it is the merge itself).
12. **`summary` hashes.** The form is not stated. **Recommended**: `sha256:<64 hex>`, the form of
    `contract-lock.json`. The other reading is bare hex.
13. **`usage.tokens` when `read` is false.** The contract says that `costMicroUsd` is then the unit's full budget,
    and says nothing of `tokens`.
    - (a) `tokens` is always a whole number; 0 when it was not read. **Recommended**: one rule, and `runTotals`
      never reads `tokens`.
    - (b) `tokens` may be `null` when `read` is false. More honest, but it is a second rule.
14. **`yad status` for a `yad-runner` act** (R3). The story does not name `status.mjs`. Without R3 the line reads
    `yad-runner 4.3.0,  (), role merge`. **Recommended**: fix it in T02, where the block changes. The other
    reading leaves it to the runner story.
15. **`assistantVersion` is not compared with the running yad version.** `actorBlock` is also the reader
    (`status.mjs:150`, `epic-state.mjs:1949`). A check against today's version would stop old records being read.
16. **`run` is required on all ten new types.** The contract says "every record of a run has `run`". Today
    `warning` and `notice` never write it (`record.mjs:143`, `:165`), and `stop` has it as optional (`run?`), so
    the code already differs from that sentence for the old three.
    - (a) Required on the ten new types; the old three are left as they are. **Recommended.** Every new type is
      written only inside a run. The TC-56 cases for `summary` and `step` stay refused because they have no `run`.
    - (b) Also add `run` to `warning` and `notice` when the caller is inside a run. That changes `notify.mjs`,
      which the runner story (S08) also changes; better done there.
    - (c) Optional on the new types too. Simpler, but a `step` with no run cannot be tied to its actor (R7).

## Not in this story

- Writing any of these records or the trailer from a real run (the runner, S08). This story makes them exist and
  tested.
- A shape check in `readRunLogFull` (Owner decision 2), and the contract's run id form (Owner decision 3).
- `runShip` forwarding the run id (Owner decision 5).
- The review marker (`yad-autopilot-review`) and the reviewer's verdict schema (the reviewer story).

## Plan

The changes stay in `cli/auto/actor.mjs`, `cli/status.mjs`, `cli/auto/record.mjs`, `cli/commit.mjs` and
`cli/manifest.mjs`. `cli/gate.mjs`, `cli/build.mjs`, `bin/yad.mjs` and both copies of `checks/commit-message.sh` do
not change. Tests go in existing files, so `package.json` does not change: the actor, gate-sync, build, status and
trailer tests in `cli/test-auto-actor.mjs`; the run-log tests in `cli/test-auto-stops.mjs`, beside today's
`appendRunLog` tests.

T04's `merge` record needs a `yad-runner` actor, so T04 goes after T02. Every other task merges on its own.

These existing tests change on purpose:

| Test | Why it changes | Task |
|---|---|---|
| `actor: a block per the contract is kept…` (`test-auto-actor.mjs:49-56`): its loop over `ACTOR_ASSISTANTS` | R1: `yad-runner` needs null `model`, `effort` and `session`, so the loop builds its block that way | T02 |
| `TC-56: no summary record is written in this epic…` (`test-auto-stops.mjs:478-501`) | R4: its title is no longer true. Its `summary` and `step` cases stay refused (they have no `run`), and a valid `summary` moves to the new tests | T03 |
| `buildCommitMessage` tests (`test.mjs:3030-3060`) | None. They must pass unchanged (R13) | — |

## Test cases covered

| Case | Requirement | Task |
|---|---|---|
| TC-23 | R4–R8: each of the ten types written, then read back the same; each with one required field missing, and with one extra field, refused and nothing written | T03, T04 |
| TC-24 | R1: `yad-runner` with null `model`, `effort`, `session` accepted; with a model refused; `assistant: "other"` refused | T02 |
| TC-25 | R9, R10: `runCommit` in a temp code repo with `Task`, `Contract-Change` and `Autopilot-Run`; the trailers in the contract's order; `commit-message` passes | T05 |
| TC-25a | R2: a merged PR whose marker has a `yad-runner` actor; the closing record carries it | T02 |
| TC-25b | R12: no `--actor` option in `bin/` or `cli/` | T01 |
| Criterion 5 ("each actor kind through write and read") | R7, R8, R11: `claude-code`, `codex` and `yad-runner` through `step`, `review` and `merge`, and `yad-runner` through the build writers | T02, T04 |

## Tasks

<!-- yad:tasks -->
## T01 — no command takes `--actor`
**Files:**
- `specs/EP-autopilot-run-S04/spec.md` (with `link.md`)
- `cli/test-auto-actor.mjs`

**Covers:** TC-25b (R12).

**Done when:** a static test reads `cli/argv-flags.mjs`, `bin/yad.mjs` and every `bin/` and `cli/` source that is not
a test file, and asserts R12's four points; it fails if any one is broken (checked once by hand on a copy). No code
changes; the whole suite passes.

## T02 — the actor block takes `yad-runner`
**Files:**
- `cli/auto/actor.mjs`
- `cli/status.mjs`
- `cli/test-auto-actor.mjs`

**Covers:** TC-24, TC-25a, and the `yad-runner` half of criterion 5 (R1, R2, R3, R11).

**Done when:** R1–R3 and R11 hold, with tests:
- TC-24: `{ …, assistant: "yad-runner", model: null, effort: null, session: null }` is kept, in key order; the same
  with `model: "x"`, with `effort: ""`, or with a key missing, gives null; `assistant: "other"` gives null; a
  `claude-code` or `codex` block with a null `model` still gives null.
- TC-25a: `gateCi` on a merged PR with the `autopilot` label and a `yad-runner` marker by its author gives the
  step's `closed` record that block; the later-sweep path (`gate.mjs:960-967`) does the same.
- R11: `planStep`, `trustEntry`, `buildShip` and `closingRecord` write a `yad-runner` block whole, with its nulls;
  a `yad-runner` block with a model is refused by the three build writers and dropped by `closingRecord`.
- R3: `yad status` shows a `yad-runner` closing as `yad-runner <version>, role <role>, run <run>`, and a
  `claude-code` one as today.

The whole suite passes.

## T03 — the run log takes the seven records with no actor
**Files:**
- `cli/auto/record.mjs`
- `cli/test-auto-stops.mjs`

**Covers:** TC-23 for `start`, `session`, `pr`, `outcome`, `resume`, `end`, `summary` (R4, R5, R6, R8).

**Done when:** R4–R6 and R8 hold for these seven types (`step`, `review` and `merge` are still refused, with a
message that says they come in T04). Tests:
- each type written with every field, then read back by `readRunLogFull` key for key, in R8's order;
- each with one required field missing (`run` included), and each with one extra field, refused, the file
  unchanged;
- each optional field (`resume`'s `unit` and `ceiling`, `summary`'s two hashes) left out is written; present and
  bad is refused; Owner decisions 8, 9 and 12 each have a refused case;
- a bad value for each check in R5's table is refused (for example `agents: 0`, `pgid: 1.5`, `mergedSha: "abc"`,
  `next: ["deploy"]`, `units` with an extra key);
- the TC-56 test is retitled as the Plan says and still passes.

The comment at `record.mjs:119-122` is updated. The whole suite passes.

## T04 — the run log takes `step`, `review` and `merge`, with their actors
**Files:**
- `cli/auto/record.mjs`
- `cli/test-auto-stops.mjs`

**Covers:** TC-23 for `step`, `review`, `merge`, and criterion 5 for the run log (R5, R6, R7, R8). Needs T02.

**Done when:** R5–R8 hold for these three types. Tests:
- a `step` with a `claude-code` build actor, a `checks` `step` with a `yad-runner` build actor, a `review` with a
  `codex` review actor, and a `merge` with a `yad-runner` merge actor are written and read back key for key, the
  actor in `ACTOR_KEYS` order;
- each with one required field missing and with one extra field (also inside `usage` and inside `actor`) refused;
- refused: an actor whose `run` is not the record's `run`; a `merge` whose actor is `claude-code`; a `step` whose
  actor role is `review`; a `step` whose `unit` does not match its `story`, `repo` and `step`; a `review` whose
  unit ends in `merge`; `result: "crashed"`; `usage.read: "no"`; `conditions` missing `M6b`; `method: "ff"`;
- a `step` written here is counted by `runTotals` as before (cost, `elapsedMin`, `halted`).

The whole suite passes.

## T05 — `yad commit` writes the `Autopilot-Run` trailer for the runner
**Files:**
- `cli/commit.mjs`
- `cli/manifest.mjs`
- `cli/test-auto-actor.mjs`

**Covers:** TC-25 (R9, R10).

**Done when:** R9 and R10 hold, with tests:
- TC-25: in a temp code repo with `specs/EP-demo-S01/link.md`, `runCommit` called in-process with `task`,
  `contractChange: true`, `autopilotRun` and `ai: 'claude'` commits a message whose trailers are `Task`,
  `Contract-Change`, `Autopilot-Run`, `Co-Authored-By`, in that order; both copies of `commit-message.sh` and of
  `spec-link.sh` pass on it; the answer's `autopilotRun` is the id;
- `buildCommitMessage` with a bad run id (`'../x'`, `'a\nb'`, `''`) throws; with `autopilotRun` and `override`
  throws; without `autopilotRun` gives the same text as before for the cases in `test.mjs:3030-3060`;
- a `runCommit` answer without `autopilotRun` has no `autopilotRun` key;
- `bin/yad.mjs` never names `autopilotRun` or `--autopilot-run` (Owner decision 5).

The whole suite passes.
<!-- /yad:tasks -->
