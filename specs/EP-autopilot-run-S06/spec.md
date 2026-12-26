# Spec — EP-autopilot-run-S06: the full preflight, the run lock and the S10 checks

Story: `EP-autopilot-run-S06` (epic `EP-autopilot-run`), engine repo. Contract: `sha256:439c4b5a…`, the locked
`EP-autopilot-run-contract/contract.md`: API ("Preflight rows", the new refusal codes) and Data model (the clone
file, `decision.json`). Architecture AD4, AD8, AD13, AD18; the `integrity.mjs` module and `tested-versions.json`;
the `preflight.mjs`, `lock.mjs` and `stops.mjs` rows. UI design: section 1 of
`EP-autopilot-run-ui-update/ui-design.md` (that file holds it). Test cases TC-34 to TC-38, TC-38a and TC-38b
(`EP-autopilot-run-ui-update/test-cases.md`).

## Problem

The **preflight** is the list of start conditions an Autopilot run must meet before it does anything. Each
condition is a **row**: an id, and a rule for when it passes. If any row fails, the run is refused with
`YAD-AUTO-PREFLIGHT`, and each failed row says what the person must change.

Today the preflight has the five rows of the earlier epic. The contract adds six more for this epic:

| Row | Passes when (the contract) |
|---|---|
| `solo` | the Product is in solo mode |
| `decision` | `decision.json` has `track: "autopilot"`, a `scope`, a `planSha` equal to the sha256 of `plan.json` (made by `autopilot-model/2`), and a scenario with whole-number cost and time |
| `ready` | at least one epic the goal takes is `ready-for-build`, with its stories and test cases approved by a person |
| `run-lock` | no run lock is held in this clone, and `YAD_AUTOPILOT_RUN` is not set |
| `gate-token` | the Product repo has the `SDLC_GATE_TOKEN` secret, so gate-sync can push to a protected `main` |
| `session-integrity` | S10's checks pass for each code repo of the goal |

Two more rows, `merge-evidence` and `server-checks`, are only for `--merge`. They come in S11.

Three words used in this spec:

- The **run lock** is a file that says "a run is going in this clone": `<git common dir>/yad-autopilot-run.lock`,
  holding `{pid, runId, goalId, startedAt}`. The **git common dir** is the folder git shares between all
  worktrees of one clone. The stop file already lives there.
- **S10** is the stop rule "session integrity". Its six checks prove that the guard hook really runs for an agent
  session. S03 added the rule and its check ids. This story builds the checks themselves, in a new module,
  `cli/auto/integrity.mjs`.
- The **guard hook** is the script Claude Code runs before each tool call. It refuses unsafe acts. If a setting
  turns it off, nothing else stops the session.

Line numbers below are from this branch (`main` at `17d78efb`). The story's `stops.mjs:26` is now
`stops.mjs:29`; its other numbers still match.

### What exists today

| Part | What exists | What is missing |
|---|---|---|
| The preflight | `preflight(root, { ci, p0, env, home })` (`preflight.mjs:41`). It reads `yad ci check` for `checks-required` (`:46-54`) and `main-protected` (`:55-60`), the engine P0 bugs for `no-p0` (`:62-64`), `stopState` for `not-stopped` (`:66-70`) and `lockState` for `lock-on` (`:72-73`). `preconditionRule` (S8) decides which failed (`:76`). It answers `{ ok: true, failed: [] }` or `{ ok: false, code: 'YAD-AUTO-PREFLIGHT', rule: 'S8', message, hint, failed }` (`:77-85`). | The six new rows. It takes no goal id, so it cannot read a goal's decision or epics. Every fact starts `true` (`:43`): a row that is never checked passes. No terminal text: only the JSON answer exists. |
| Its caller | None. The file says "its caller is `yad auto run`, in the next epic" (`preflight.mjs:2`). `AUTO_ACTIONS` has no `run` (`cli/auto.mjs:32`), and `bin/yad.mjs:1565` has no `auto run`. A test pins that `bin/yad.mjs` never names `preflight.mjs` (`test-auto-stops.mjs:1429-1434`). | `yad auto run` is built in S08. |
| The row list | `PRECONDITIONS` (`stops.mjs:29`) holds the five ids, in the order a refusal lists them. `s8` (`:342-346`) fails each id whose fact is not `true`. | The six new ids. |
| The repos checked | `checks-required` reads every registered code repo (`preflight.mjs:51`), not only the goal's. | The contract says "each code repo of the goal" (Owner decision 6). |
| The stop file | `stopFilePath` (`lock.mjs:59-63`) asks git for the common dir with the git place variables removed (`:51-56`), so nothing can point it elsewhere. `stopState` (`:83-93`) reads it fail-safe. The run-log lock already sits beside it (`record.mjs:374-377`). | No run lock file. No code reads or writes `yad-autopilot-run.lock`. |
| S10 | `INTEGRITY_CHECKS` (`stops.mjs:34`): `hook-configured`, `hooks-enabled`, `guard-unchanged`, `version-tested`, `hook-timeout`, `no-add-ons`. `integrityRule` (`:463`, the test `s10` at `:352-359`) fires on any check that is not `true`, a missing one too. | `cli/auto/integrity.mjs`: the code that finds each fact. `cli/auto/tested-versions.json` does not exist (S07 adds it, its story says). |
| The guard's time | `GUARD_WALL_MS = 2 × JUDGE_BUDGET_MS + 2000` = 12,000 ms (`hook.mjs:1015`; `JUDGE_BUDGET_MS` at `agent-guard.mjs:1193`). | No check that a hook's timeout is at least this. |
| Solo mode | `isSolo(productConfig)` (`gate.mjs:164`). | Not read by the preflight. |
| The decision | `readPlanRecord` (`record.mjs:76-89`) gives `plan`, `planSha`, `inputs` and `decision`. `runChoose` checks the model version (`plan.mjs:254-258`), `inputsSha` (`:259-261`), the scenario on its track (`:262-271`) and its whole numbers (`:272-278`). | No reader that checks a recorded `decision.json` again before a run. |
| Ready epics | A ready epic is one whose stage is `in-build` (`intake.mjs:288-289`, `:311`; S05 Owner decision 14). `epicStage` (`issue-links.mjs:50`) reads it. The plan's `inputs.json` keeps the ready epics as `goal.epics` (`inputs.mjs:174`, `:189`). `readyEpics` is not exported (`intake.mjs:302`). | No check that an epic's stories and test cases were approved by a person. The goal's epics that were not ready at plan time are not in `inputs.json`. |
| The gate token | Only text names `SDLC_GATE_TOKEN` (`ci-check.mjs:337-338`, the gate-sync templates). `protection.mjs` exports the platform read helpers `api` (`:102`), `httpStatus` (`:92`) and `whyFailed` (`:131`). | No code reads whether the secret exists. |
| The guard files | The engine itself has `.claude/settings.json` and `checks/agent-guard.mjs` in git. Every code repo gets the guard at `checks/agent-guard.mjs` (`REPO_AGENT_GUARD_DEST`, `manifest.mjs:821`). A story worktree starts detached at `origin/<default>` (`worktree.mjs:357`); its record keeps the branch name, not the commit (`:364`). | — |

The analysis (§5) first said the guard file is compared with "the engine's own copy". The architecture (AD4)
changed this to "match the base commit". This spec follows AD4.

### Facts this spec could not check in the repo

The task that uses each fact checks it before its PR merges, and fixes this spec if it is wrong.

| Fact | Used in | Task |
|---|---|---|
| Claude Code's settings keys `disableAllHooks` and `enabledPlugins`; a hook's `timeout` is in seconds; the managed settings paths; `claude --version` prints `x.y.z (Claude Code)` | R12, Owner decisions 10–12 | T03 |
| The secret paths: GitHub `repos/<o>/<r>/actions/secrets/<name>` and GitLab `projects/<id>/variables/<key>`. On GitHub, a 404 may also mean the login lacks the right to see secrets, not only that the secret is absent. TC-38 says "the secret list read"; this spec reads one secret by name | R10 | T04 |
| How a review step's `closed` record looks on a Product with no gate-sync (a local gate). This spec saw only gate-sync closings (`via: "merge"`, `mergedBy`, `waived: "solo"`) | R7, Owner decision 5 | T06 |

**What the tasks found (2026-12-26).**

- **T03, from code.claude.com/docs (settings, settings-reference, hooks, managed-settings) and `claude --version`:**
  - Both keys are real. A hook `timeout` is in seconds, and a command hook's default is 600 s.
  - `claude --version` prints `x.y.z (Claude Code)`.
  - The managed settings also live at `C:\Program Files\ClaudeCode\managed-settings.json` on Windows, with a
    `managed-settings.d/*.json` folder beside each managed file.
  - A worktree session also reads `.claude/settings.local.json` at the main checkout's root.
  - `CLAUDE_CONFIG_DIR` moves the user settings out of `~/.claude`.

  T03 reads all of these. It also refuses a hook with an `if` filter, `async` or `asyncRewake`, because such a hook
  does not run on every call.
- **T03, the `onFailure` gap.** On `PreToolUse`, a command hook that times out or fails does not block the tool
  call unless it sets `"onFailure": "block"`. So a timeout of 22 s or more does not by itself make the guard a gate.
  Owner decision 23 closes this.
- **T04, from docs.github.com and docs.gitlab.com:**
  - The two paths are right.
  - GitHub answers 404 when the login may not see the secret.
  - GitLab's 200 answer holds the variable's `value`, which the reader drops. GitLab gives 409 when several
    variables share the key.
- **T06, from the code:** a local `yad gate advance` closes a review with `via: "approved"`, and no `pr`,
  `mergedBy` or `actor` (`cli/gate-local.mjs`).

## Requirements

Words used below.

- **The goal's epics**: the epics in the plan's `inputs.json` `goal.epics` (Owner decision 4).
- **The goal's code repos**: the repos of the lanes (`stories[].repo`) of every one of the goal's epics, ready
  now or not, each once, sorted (Owner decision 20).
- **A login**: a platform user name. A name ending in `[bot]` is a bot, not a person.
- **Unreadable**: a file or answer that is missing where it must be, is not a plain file, does not parse, or has
  the wrong shape. Every row and check treats unreadable as failed.
- **Section 1** and **section 2**: the sections of `EP-autopilot-run-ui-update/ui-design.md` with those numbers.

### The row list (`cli/auto/stops.mjs`)

- **R1 — eleven rows, in order.** `PRECONDITIONS` becomes `checks-required`, `main-protected`, `no-p0`,
  `not-stopped`, `lock-on`, `solo`, `decision`, `ready`, `run-lock`, `gate-token`, `session-integrity`. The first
  five keep today's order. S8 (`s8`) is not changed: it already fails each id whose fact is not `true` (TC-38a).

### The preflight (`cli/auto/preflight.mjs`)

- **R2 — it takes the goal.** The function becomes `preflight(root, goalId, opts)`. `opts` keeps `ci`, `p0`, `env`
  and `home`, and gains one injectable reader per new row: `decision`, `ready`, `runLock`, `gateToken` and
  `integrity`. It also gains `sessionSettings` and `guardPath`, which it hands to `integrity` (Owner decision 8),
  and `runner`, which it hands to the readers that run a program (`gh`, `glab`, `git`, `claude`). Each default is
  the real reader of R5–R10 and R15. A goal id that `goalIdOk` (`record.mjs:24`) refuses fails `decision`,
  `ready` and `session-integrity`, and nothing is read for it.
- **R3 — a row is failed until it is proved.** Every fact starts `false`. A row sets its fact to `true` only when
  its reader answered and the answer passes. A reader that throws, or answers something unreadable, leaves the
  row failed, with a message that names what could not be read. The five old rows keep their checks, messages and
  steps word for word (`preflight.mjs:50-73`).
- **R4 — the answer.**
  - Passed: `{ ok: true, goalId, passed, failed: [], notReady }`.
  - Refused: `{ ok: false, code: 'YAD-AUTO-PREFLIGHT', rule: 'S8', goalId, message, hint, passed, failed, notReady }`.
  - `passed` is the ids of the rows that passed, in `PRECONDITIONS` order. `failed` is as today, one entry per
    failure, in `PRECONDITIONS` order: `{ condition, message, steps, … }`.
  - `notReady` is `[{ id, why }]` from the `ready` row (R7), sorted by id; `[]` when it could not be read.
  - `message` becomes `Autopilot cannot start <goal-id>: <n> of <total> checks failed (<ids>)`; `hint` is
    unchanged. `<total>` is `PRECONDITIONS.length`.
  - The preflight writes nothing: no file, no lock, no record (TC-37).
- **R5 — `solo`.** Passes when `isSolo` (`gate.mjs:164`) is true for the Product settings
  (`productConfigPath`). A settings file that is missing or unreadable fails. Message: `the Product is in team
  mode; an Autopilot run needs solo mode`. Step: `` `yad mode solo` switches it (the person's decision). ``

### The decision (`cli/auto/plan.mjs`)

- **R6 — `decisionState(root, goalId)`**, exported. It reads `readPlanRecord(root, goalId)` once and answers
  `{ ok: true, scope, scenario, planSha }` or `{ ok: false, message, steps }`. It checks, in this order, and the
  first failure is the answer:
  1. there is a plan record and a `decision.json`: else `no choice is recorded for <goal-id>`, step
     `` `yad auto choose <goal-id> --track autopilot --scope build` ``;
  2. `decision.track` is `"autopilot"`: else `<goal-id> was chosen for classic, not Autopilot`, same step;
  3. `decision.scope` is in `SCOPES` (`plan.mjs:22`): else (AD13, an old decision) `the choice for <goal-id> has
     no mode (an older choice)`, step `` `yad auto plan <goal> --id <goal-id>`, then choose again ``. `full` passes
     here; `yad auto run` refuses it with `YAD-AUTO-SCOPE` (S08);
  4. `plan.formulaVersion` is `FORMULA_VERSION`: else section 2's `the plan of <goal-id> was made by an older
     planner (<version>)`, the same step as 3;
  5. the plan's `inputsSha` equals the sha256 of `inputs.json` as it is on disk (Owner decision 19): else section
     2's `the inputs of <goal-id> do not match its plan (inputsSha)`, the same step;
  6. `decision.planSha` equals `planSha`: else section 2's `the plan changed after you chose it (plan <12 hex>,
     chosen <12 hex>)`, the same step;
  7. `decision.scenario` is one the `autopilot-<scope>` track names (`fastest`, `cheapest` or `balanced`), and
     that scenario's `timeMin` and `costMicroUsd.total` are whole numbers: else `<scenario> cannot be run: its
     <fields> is "not available"`, with `runChoose`'s step (`plan.mjs:277`).
  - The checks shared with `runChoose` (4, 5, 7) are one function both call, so the two can never disagree.
    `runChoose`'s answers and text stay byte for byte the same.
  - Every value from a file goes through `forTerminal` before it is in a message.

### The ready epics (`cli/auto/intake.mjs`)

- **R7 — `readyNow(root, goalId)`**, exported. It reads `inputs.json` `goal.epics` (through `readPlanRecord`) and
  checks each epic **now**, against its ledger. It answers `{ read: true, ready, notReady, repos }` or
  `{ read: false, why }`.
  - An epic is ready when all three hold:
    1. its stage is `in-build` (`epicStage`, the meaning `readyEpics` uses, `intake.mjs:311`);
    2. its `stories-review` step is approved by a person;
    3. its `test-cases-review` step is approved by a person.
  - **Approved by a person** (Owner decision 5): the step's `status` is `done`; its `closed` record has no
    `actor` block (an Autopilot act, S04); and when `closed.via` is `merge`, `closed.mergedBy` is a login that
    does not end in `[bot]`. A step that is missing, or a ledger that cannot be read, is not approved.
  - `ready` is the ready epic ids, sorted. `notReady` is `[{ id, why }]`, sorted by id, with `why` one of the
    fixed words `stage`, `stories`, `test-cases`, `unreadable` (the first that fails). `repos` is the goal's code
    repos: the lanes of every epic in `goal.epics`, ready now or not (Owner decision 20).
  - `read: false` when the plan record, `inputs.json` or its `goal.epics` cannot be read.
  - The `ready` row passes when `read` is true and `ready` is not empty. Its message when it fails: `no epic of
    <goal-id> is ready-for-build with its stories and test cases approved by a person` and, when `notReady` is not
    empty, `; not ready: <id> (<why>), …`. Step: `` finish Shape for one epic (its stories and test cases approved), then `yad auto plan <goal> --id <goal-id>` and choose again. ``
  - On a pass, `notReady` still goes into the answer (R4), so the run can list them (TC-38b).

### The run lock (`cli/auto/lock.mjs`)

- **R8 — one file, one run per clone** (AD8, the contract's clone file; Owner decision 15).
  - `RUN_LOCK_FILE = 'yad-autopilot-run.lock'`. `runLockPath(root)` is `path.join(path.dirname(stopFilePath(root)),
    RUN_LOCK_FILE)`, or null when `stopFilePath` is null. No override: the path comes only from git, as the stop
    file's does.
  - `readRunLock(root)` answers `{ held, path, pid, runId, goalId, startedAt, alive, unreadable }`:
    - no file: `held: false`;
    - a plain file holding exactly `{pid, runId, goalId, startedAt}` (`pid` a whole number ≥ 1; `runId` per
      `runIdOk`; `goalId` per `goalIdOk`; `startedAt` an ISO time): `held: true`, and `alive` is whether that
      process exists on this machine (`process.kill(pid, 0)`, where only `ESRCH` means gone);
    - anything else there (a folder, a link, bad JSON, a wrong shape): `held: true, unreadable: true`;
    - a null path: `held: true, unreadable: true`.
  - `takeRunLock(root, { runId, goalId, pid = process.pid, now })` writes the file with `O_EXCL` (it never
    replaces one) and answers `{ ok: true, path }` or `{ ok: false, held: <readRunLock answer> }`.
    `releaseRunLock(root, runId)` removes the file only when it holds that `runId`; otherwise it changes nothing
    and says so. A lock whose process is gone is still held: only `resume` (S09) clears it.
  - The guard already refuses an agent edit under `.git/`; this story adds no guard rule.
- **R9 — `run-lock` row.** It passes when `env.YAD_AUTOPILOT_RUN` is unset or empty, and `readRunLock` gives
  `held: false`. Messages and steps, in this order of checks:
  - the marker is set: section 2's `this command is refused inside an Autopilot run`; step `` run `yad auto run` from your own terminal, not from an agent session ``;
  - held and alive: section 2's `a run is already going in this clone: <runId> (pid <pid>, started <HH:MM> UTC)`;
    step `` wait for it to end, or stop it: `yad auto stop` ``;
  - held, process gone: `a run lock is left in this clone: <runId> (pid <pid>, no longer running)`; step
    `` `yad auto resume <the lock's goalId>` takes it over (S09) ``. The goal named is the lock's own, which may
    not be the goal the preflight was asked about;
  - unreadable: `the run lock could not be read (<path>)`; step `look at the file; remove it yourself only if no run is going`.

### The gate token (`cli/ci-check.mjs`)

- **R10 — `readGateToken(root, { runner, env })`**, exported (Owner decision 14). It finds the Product's
  platform, host and repo as `ciTargets` does (`ci-check.mjs:566-591`), and asks the platform with a GET only:
  - GitHub: `repos/<owner>/<repo>/actions/secrets/SDLC_GATE_TOKEN`;
  - GitLab: `projects/<url-encoded path>/variables/SDLC_GATE_TOKEN`.
  - It answers `{ read: true, present: true }` for HTTP 200, `{ read: true, present: false }` for 404, and
    `{ read: false, why }` for anything else: no platform, not logged in, 403, a network error, a body that is not
    JSON. It never keeps or returns the secret's value. GitHub never gives it; GitLab's answer does hold `value`,
    so the reader looks only at `key` and drops the rest of the body.
  - The `gate-token` row passes only on `present: true`. Message and step when absent, from section 1: `the
    Product has no SDLC_GATE_TOKEN secret, so gate-sync cannot push to a protected main`, step `create the token
    and add it as a repository secret (your step); see docs/branch-protection.md`. When not read: `the Product's
    secrets could not be read (<why>), so SDLC_GATE_TOKEN is not known to be there`, the same step and
    `` then check the login: `gh auth status` (or `glab auth status`) ``.
  - `yad ci check` itself does not change: no new row there.

### The S10 checks (`cli/auto/integrity.mjs`, new)

- **R11 — the facts.** `integrityFacts(input)` answers `{ facts, why }`. `facts` holds each id of
  `INTEGRITY_CHECKS` (`stops.mjs:34`) as `true` or `false`; `why` holds a short reason for each false one. The ids
  are not renamed. The input, in full:

  | Key | What it is |
  |---|---|
  | `worktree` | the story worktree's absolute path, or null in base mode |
  | `repoRoot` | the code repo's clone, used in base mode |
  | `base` | the commit (or a ref such as `origin/main`) the worktree starts from |
  | `sessionSettings` | the settings object the runner passes with `--settings`, or null |
  | `guardPath` | the absolute path the runner's hook must run |
  | `version` | the `claude --version` text already read, or undefined to ask `runner` |
  | `testedVersionsPath` | defaults to `cli/auto/tested-versions.json` beside the module |
  | `home` | for `~/.claude/settings.json`; defaults to `os.homedir()` |
  | `managedSettingsPaths` | defaults to the managed paths of Owner decision 11 |
  | `runner` | runs `git` and `claude`; defaults to `run` (`cli/lib.mjs`) |

  The two modes:
  - **worktree mode** (`worktree` and `base`, a commit SHA): used before and after each session (S08);
  - **base mode** (`repoRoot` and `base`, with `worktree` null): used by the preflight, for a worktree that does
    not exist yet (Owner decision 7). Files are read from the base commit (`git show <base>:<path>`), which is
    what a new worktree starts from.
- **R12 — each check.**

  | Id | Passes when |
  |---|---|
  | `hook-configured` | `sessionSettings.hooks.PreToolUse` has an entry with `matcher: "*"` whose `hooks` hold a `{ type: "command" }` hook whose `command` names `guardPath`. `guardPath` must be absolute, and outside the worktree (and outside `repoRoot` in base mode). No settings given: false (Owner decision 8). |
  | `hooks-enabled` | No settings file the session reads sets `disableAllHooks` to anything but `false` (Owner decision 11). A file that exists but is unreadable fails. |
  | `guard-unchanged` | Worktree mode: `.claude/settings.json` and `checks/agent-guard.mjs` in the worktree are byte for byte the files at `base`, and both exist at `base`. Base mode: both exist at `base` as plain files. |
  | `version-tested` | `claude --version` gives a version `x.y.z`, and it is in `tested-versions.json` under `claude-code` (Owner decisions 9, 13). No answer, an unparsed answer, or a missing or unreadable list: false. |
  | `hook-timeout` | The hook found for `hook-configured` has `timeout` (seconds), a whole number ≥ `HOOK_TIMEOUT_MIN_S` = `Math.ceil((GUARD_WALL_MS + 10_000) / 1000)` = 22 (Owner decision 10). |
  | `no-add-ons` | In the project settings (`.claude/settings.json` and `.claude/settings.local.json`, read from the worktree, or from `base` in base mode), `enabledPlugins` is absent, or an object whose every value is `false` (Owner decision 12). |

- **R13 — I/O is injectable.** Every place the module reads (the keys `runner`, `home`, `managedSettingsPaths`,
  `testedVersionsPath` above) is an option, so tests use temp folders and a fake `claude`. Git runs with the
  place variables removed, as `lock.mjs` does (`:51-56`).
- **R14 — the steps.** `INTEGRITY_STEPS` holds one fixed step per check id, in the house style. Values from files
  (a file path, a plug-in name) go through `forTerminal`.
- **R15 — `repoIntegrity(root, repos, opts)`** runs base mode for each named code repo: its clone path from
  `.sdlc/repos.json` (`entry.path`, from the Product root), `base` = `origin/<default branch>` as git has it now
  (no fetch). A repo that is not registered, not cloned, or whose base cannot be read gives all six checks false,
  with that reason. It answers `[{ repo, facts, why, failed }]`, where `failed` is
  `integrityRule(facts)?.failed ?? []`. `claude --version` is asked once for all repos.
- **R16 — `session-integrity` row.** It passes when `repos` (from R7) is not empty and every repo's `failed` is
  empty. Message: `<repo>: <failed ids>` per failing repo, joined by `; `. Steps: the `INTEGRITY_STEPS` of each
  failed id, each once. No code repo (R7 gave `read: false`, or `goal.epics` names no lane): `no code repo of
  <goal-id> to check`, with R7's step. Because `repos` comes from every epic in `goal.epics`, not only the ready
  ones, a goal with no ready epic still has its repos checked: `ready` can fail alone (Owner decision 20).

### The refusal text (`cli/auto/preflight.mjs`)

- **R17 — `preflightLines(answer, { verbose = false, color = null } = {})`**, exported and pure. It turns a
  refused answer into section 1's lines (Owner decisions 16, 17). It counts only from the answer: `<n>` is the
  number of distinct `condition`s in `failed`, `<passed>` is `passed.length`, and `<total>` is their sum. It
  imports nothing from `stops.mjs`, so it is right before and after T08 grows the list.

  ```text
  ✗ Autopilot cannot start <goal-id>: <n> of <total> checks failed
    ✗ <condition>: <message>
      → <step>
    ✓ <passed> other checks passed (<total + 2> with --merge)
    next: fix these, then run yad auto run <goal-id> again
  ```

  - One `✗` line per failed entry, in `failed` order, then one `→` line per step, and one more for its `url`
    when it has one.
  - The `✓` line is left out when `passed` is empty. `<total + 2>` counts S11's two `--merge` rows.
  - With `verbose: true`, the `✓` count line is replaced by one `✓ <id>` line per passed row.
  - `color` is the `c` of `cli/lib.mjs`, or null for plain text; `→` lines are yellow, as section 1 says. Every
    value goes through `forTerminal`. A passed answer gives `[]`.

### Outside a run

- **R18 — nothing else changes.** `yad ci check`, `yad auto choose`, `yad auto plan`, `yad auto status` and the
  stop switch answer byte for byte as today. `bin/yad.mjs` does not change. No new dependency. The full suite,
  `npm run coverage` and lint pass.

## Owner decisions

These are the readings this spec takes where the inputs leave a choice or disagree. Each lists its options, with
one marked **Recommended**. The owner accepted all 20 recommendations on 2026-12-26; each decision below takes its
recommended option.

1. **No caller yet.** TC-37 and TC-38 act on `yad auto run`, which S08 builds (its story: "`yad auto run
   <goal-id>` … runs the preflight, takes the run lock …").
   - (a) Test the rows through `preflight()` and the text through `preflightLines()` here. S08 runs TC-37 and
     TC-38 again through the CLI. **Recommended.**
   - (b) Add a hidden `yad auto run` action in `cli/auto.mjs` that only runs the preflight. It would not break the
     R14 test (that test reads only `bin/yad.mjs`), but it is S08's work, and S08 would then have to change a
     command that is already shipped.
2. **Two codes for one failure.** The contract has `YAD-AUTO-DECISION` (no decision, old plan, `planSha` mismatch)
   and `YAD-AUTO-RUNNING` (lock held or marker set). The `decision` and `run-lock` rows cover the same cases, and
   "a failed row refuses with `YAD-AUTO-PREFLIGHT`".
   - (a) The rows refuse with `YAD-AUTO-PREFLIGHT`, as TC-37 expects, and use section 2's wording. S08 uses
     `YAD-AUTO-RUNNING` when taking the lock fails after a passed preflight (a race), and `YAD-AUTO-DECISION` when
     `planSha` moves during the run. **Recommended.**
   - (b) Refuse a decision or lock failure with its own code before the preflight runs. Then TC-37's "naming that
     row" fails for those rows.
3. **Where the new readers live.** The architecture puts the new rows in `preflight.mjs`.
   - (a) Each reader sits with the data it reads: the run lock in `lock.mjs`, the decision in `plan.mjs`, the
     ready epics in `intake.mjs`, the gate token in `ci-check.mjs`, S10 in `integrity.mjs`. `preflight.mjs` only
     joins them. **Recommended.** The tasks can then be built at the same time, and `runChoose` and the
     `decision` row share one check.
   - (b) Every reader in `preflight.mjs`. Closer to the architecture's words, but then the tasks touch one file
     and must be built one after another.
4. **Which epics `ready` reads.** `inputs.json` holds only the epics that were ready at plan time
   (`goal.epics`). An epic still in Shape then is not in it.
   - **This is a mismatch with three inputs.** Story criterion 2 says "the others are listed as not ready". The
     contract's `notReady` is "the goal's epics that are not `ready-for-build`". Section 3's example lists
     `EP-engine-docs (still in Shape)`. Each means every epic the goal takes, and the plan does not keep that list.
   - (a) Re-check `goal.epics` now, against each ledger. `notReady` lists the ones that are no longer ready. An
     epic that was never ready (still in Shape at plan time) is not listed. **Recommended for this story**: no
     platform call, and the run never runs an epic the plan did not cost. It meets criterion 2 only for epics
     that were ready at plan time, so S08's `notReady` answer field needs (b), (c) or (d) later.
   - (b) Read the goal again (`readGoal`, with platform calls) and list every epic it takes. It meets all three
     inputs, but it costs platform reads and can disagree with the plan.
   - (c) Record the not-ready epics at plan time. That changes `inputs.json`, a contract change.
   - (d) Rebuild the goal's epics from local files only: an `epic:` goal names its epic; a platform item's links
     are in each epic's `.sdlc/issue-links.json`, read by `allLinks` (`issue-links.mjs:35-47`, files only). It meets
     the three inputs with no platform call. But the item keys need the host of each item's repo, and a
     `phase:` item's epic comes from its roadmap record; this spec has not checked that every goal form can be
     rebuilt that way.
5. **"Approved by a person."** Test cases are a parallel track, so an epic can be `in-build` with its test cases
   not yet approved. In solo mode a review step closes by a merge (`via: "merge"`, `mergedBy`, `waived: "solo"`).
   - (a) `stories-review` and `test-cases-review` are `done`; `closed` has no `actor` block; and a merge closing
     has a `mergedBy` login that does not end in `[bot]`. **Recommended.**
   - (b) Only `status: "done"`. Simpler, but an agent closing (S04's actor block) would count.
6. **"Each code repo of the goal" for `checks-required`.** Today it reads every registered code repo
   (`preflight.mjs:51`). The contract says "of the goal".
   - (a) Keep today's rule: every registered code repo. **Recommended.** It is stricter, and the story says to
     keep the five rows as they are.
   - (b) Narrow it to the goal's code repos. It matches the contract's words, but it changes a shipped row.
   - `session-integrity` (new) reads only the goal's code repos, as the contract says.
7. **`session-integrity` with no worktree.** At preflight no story worktree exists yet.
   - (a) Base mode: read the files from `origin/<default>` of each repo's clone, which a new worktree starts from.
     `guard-unchanged` checks that both files exist there. The full compare runs in worktree mode, which S08 calls
     around each session. **Recommended.**
   - (b) Compare the clone's own working tree with `origin/<default>`. It fails on the owner's unrelated local
     edits, which a new worktree never sees.
8. **Where the session settings come from.** `hook-configured` and `hook-timeout` read the settings the runner
   passes with `--settings`. S07 builds them.
   - (a) `integrity.mjs` checks a settings object it is handed. `preflight` takes `sessionSettings` and
     `guardPath` as options; with none (until S07 wires its builder in), the row fails. **Recommended.** S07 keeps
     its own command line. The preflight fails closed until then, and nothing calls it before S08.
   - (b) `integrity.mjs` builds the runner's hook itself, and S07 imports it. This decides S07's command line here.
9. **`tested-versions.json`.** S07 adds the file, once a test proves the flags on a version.
   - (a) This spec fixes its shape, `{ "claude-code": ["x.y.z", …], "codex": ["x.y.z", …] }`. A missing or
     unreadable file fails `version-tested`. S07 adds the file. **Recommended.**
   - (b) Add the file now with empty lists. Same result, but S06 then commits a data file that S07 owns.
10. **The hook timeout.** A Claude Code hook `timeout` is in seconds. A command hook's default is 600 s (checked by
    T03), but this spec still asks for an explicit value.
    - (a) The runner's hook must set `timeout`, a whole number ≥ 22 s: the guard's own wall time (`GUARD_WALL_MS`,
      12 s) plus 10 s for Node to start. The figure moves if `GUARD_WALL_MS` does. **Recommended.**
    - (b) Accept a hook with no `timeout`. It trusts a default this spec cannot see.
11. **Which settings files `disableAllHooks` is read in.**
    - (a) All that might apply: the session settings, the worktree's `.claude/settings.json` and
      `.claude/settings.local.json`, `~/.claude/settings.json`, and the managed settings files
      (`/Library/Application Support/ClaudeCode/managed-settings.json` on macOS,
      `/etc/claude-code/managed-settings.json` on Linux, `C:\Program Files\ClaudeCode\managed-settings.json` on
      Windows, and the `managed-settings.d/*.json` folder beside each), the main checkout's
      `.claude/settings.local.json`, and `$CLAUDE_CONFIG_DIR/settings.json` when that is set. A missing file is fine. **Recommended.** It fails safe
      if `--setting-sources project` reads more than its name says.
    - (b) Only what `--setting-sources project` reads (the session settings and `.claude/settings.json`). Fewer
      false stops, but it trusts a flag's meaning AD3 says the docs do not state.
    - The managed settings paths are from Claude Code's documentation, not from this repo. T03 checked them there.
12. **What counts as an add-on.**
    - (a) `enabledPlugins` with any value other than `false`, in the project settings. **Recommended.** It is the
      setting that turns a plug-in on.
    - (b) Also fail on `extraKnownMarketplaces`. Stricter, but a marketplace is a source, not an enabled add-on.
13. **Which version is checked.** AD4 says "the version"; the writer sessions are Claude Code.
    - (a) Only `claude --version` here. The Codex version belongs to the reviewer story (S10) and S07.
      **Recommended.**
    - (b) Check `codex --version` too. A run with no review step would then fail on Codex.
14. **The gate token.**
    - (a) A separate reader in `ci-check.mjs`, used only by the preflight. GitHub: the repo secret. GitLab: the
      project CI variable, where gate-sync keeps it (`yad-gate-sync.gitlab-ci.yml:44`). The row is required even
      when the Product has no gate-sync wired, as the contract says. An organization-level secret is not seen.
      **Recommended.**
    - (b) Also read organization secrets shared with the repo. One more read and one more failure mode.
    - (c) Make it a new `yad ci check` row. Then classic `yad ci check` output changes.
15. **How much of the run lock this story builds.** The story asks for the file and the row; S08 takes the lock.
    - (a) Read, take and release here, in `lock.mjs`, so one module owns the file's format. A lock whose process
      is gone still fails `run-lock` (AD8: "only `resume` clears it"). **Recommended.**
    - (b) Read only. S08 writes the file, and the format then lives in two stories.
16. **The wording of the old five rows.** Section 1 shows `✗ checks-required: the expected checks are not
    required on engine`. Today's message is `engine: <the yad ci check row's message>` (`preflight.mjs:35`).
    - (a) Keep today's messages and steps word for word (they come from `yad ci check`). Section 1 fixes the
      shape: the marks, the order, one `→` per step. Its row texts are examples ("Examples" in the ui-design's
      header). The new rows use the section 1 and section 2 texts where those name them. **Recommended.**
    - (b) Rewrite the five messages to section 1's examples. It changes shipped text and the TC-53 tests.
    - Section 2 writes the plan step as `yad auto plan G-engine-open-15`. `yad auto plan` takes the goal, not its
      id, so this spec uses `yad auto plan <goal> --id <goal-id>`, as `runChoose` does (`plan.mjs:250`).
17. **`(13 with --merge)`.** Section 1 shows `✓ 9 other checks passed (13 with --merge)`.
    - (a) Print the real count, and in brackets the total with S11's two `--merge` rows (11 + 2 = 13). S11 drops
      the brackets when `--merge` is given. **Recommended.**
    - (b) Leave the brackets out until S11.
18. **The row order inside `failed`.** Today `failed` is sorted by `PRECONDITIONS` (`preflight.mjs:78-79`). A row
    with several failures (one per repo) keeps them in the order read. Recommended: keep that, so TC-38a pins
    the order of the rows, not of their details.
19. **`inputsSha` in the `decision` row.** The contract's `decision` row does not name it. `runChoose` checks it
    (`plan.mjs:259-261`), and `ready` reads `inputs.json`.
    - (a) Check it in `decision` too. **Recommended.** Otherwise `ready` could read an `inputs.json` edited after
      the plan.
    - (b) Leave it to `choose`.
20. **Which repos `session-integrity` checks when no epic is ready.** TC-37 wants each new row to fail alone. If
    the repos came only from the ready epics, a goal with no ready epic would fail `session-integrity` too.
    - (a) Check the lanes of every epic in `goal.epics`, ready now or not. **Recommended.** It checks at least the
      repos a run could touch, and `ready` can then fail alone.
    - (b) Check only the ready epics' repos, and let `session-integrity` fail with `ready`. Fewer repos read, but
      TC-37's "fails it only" cannot hold for the no-ready-epic case.

The reviews of T03 and T06 raised three more points. The owner chose (a) for each on 2026-12-26.

21. **An epic whose route has no test-cases review** (a `chore` or `spike` epic). `readyEpics` takes it in at plan
    time, but R7's condition 3 would always refuse it, with a step its owner cannot carry out.
    - (a) Skip condition 3 when the epic's route has no `test-cases-review` step (`routeLacksStep` in
      `cli/epic-state.mjs`). **Chosen.**
    - (b) Keep the rule, so these epics never run on Autopilot.
22. **A story lane in the Product repo.** A story may name `repos: [Product]`, so `readyNow`'s `repos` can hold it.
    - (a) Keep it in `repos`, and let `session-integrity` check its guard files like any other repo's. An agent
      working on a Product story runs a session there. **Chosen.**
    - (b) Drop it from `repos`.
23. **A guard hook that crashes or times out.** On `PreToolUse`, such a hook lets the tool call through unless it
    sets `"onFailure": "block"` (Claude Code 2.1.295 or later).
    - (a) `hook-configured` also requires `"onFailure": "block"` on the hook, and S07 writes it.
      `version-tested` keeps the tested versions new enough. **Chosen.**
    - (b) Leave it to S07.

## Not in this story

- `yad auto run`, its terminal output and taking the lock in a real run (S08). The CLI form of TC-37 and TC-38 is
  S08's (Owner decision 1).
- The session's settings and its `--settings` hook (S07), and `tested-versions.json` itself (S07).
- `merge-evidence` and `server-checks` (S11). Clearing a stale run lock (`resume`, S09).
- Running S10 around each session, and the S10 stop record (S08; the rule is S03's).

## Plan

The changes stay in `cli/auto/stops.mjs`, `cli/auto/preflight.mjs`, `cli/auto/lock.mjs`, `cli/auto/plan.mjs`,
`cli/auto/intake.mjs`, `cli/ci-check.mjs`, and the new `cli/auto/integrity.mjs`. `bin/yad.mjs`, `cli/auto.mjs` and
`cli/hook.mjs` do not change.

**Built at the same time.** The owner wants several agents to build this story at once, each on its own branch
and PR. So:

- Each task touches at most 3 files, its test file included (`ATOMIC_FILE_LIMIT`, `manifest.mjs:456`).
- Tasks in the same wave touch no file in common, test files included. Each wave-1 task has its own test file.
  Note the two names that look alike: `cli/test-auto-stop.mjs` (the stop switch and `lock.mjs`) belongs to T02;
  `cli/test-auto-stops.mjs` (the rules and the preflight) belongs to T07, then T08.
- `package.json` lists every test file by name, twice: in `test` (`package.json:55`) and in `coverage` (`:62`). A
  listed file that does not exist fails `node --test`. Only one new test file is needed,
  `cli/test-auto-integrity.mjs`, so **T03 alone edits `package.json`**: it adds that file to both lists, as S02 and
  S03 did (`#845`, `#856`). Every other task adds its tests to an existing file.
- **T01 merges first.** It holds only this spec and `link.md`. Every later branch needs the spec on `main` for the
  `spec-link` gate, which checks that each commit's `Task` trailer names a real spec.

**Waves.**

| Wave | Tasks | Starts when |
|---|---|---|
| 0 | T01 | now |
| 1 | T02, T03, T04, T05, T06, T07, all at the same time | T01 is merged |
| 2 | T08 | T02 to T07 are all merged |

**Dependencies.**

- T02–T07 each need only T01. None imports another's new code. Each builds against the shapes this spec fixes
  (R4, R6–R11, R15).
- T07 and T08 both change `preflight.mjs` and `test-auto-stops.mjs`, so T08 waits for T07.
- T08 needs all of T02–T07: it calls `readRunLock` (T02), `repoIntegrity` (T03), `readGateToken` (T04),
  `decisionState` (T05), `readyNow` (T06), and keeps `preflightLines` (T07) working on the new answer.
- **`PRECONDITIONS` grows only in T08, in the same change that wires the rows.** Today every fact starts `true`
  (`preflight.mjs:43`). If the list grew before its rows were wired, the six new rows would pass unchecked. T08
  also makes the facts start `false` (R3).

These existing tests change on purpose:

| Test | Why it changes | Task |
|---|---|---|
| `TC-53: the preflight passes when every condition holds` (`test-auto-stops.mjs:1103-1108`) | R2, R4: the call takes the goal id and the new readers; the answer gains `goalId`, `passed` and `notReady` | T08 |
| `TC-53: each failing condition alone refuses…` (`:1110-1138`) | R2: the same call change. Each old row still fails alone, with the same steps | T08 |
| `preflight: an unknown or missing row fails…` (`:1140-1150`) | R3: with nothing injected for the new rows, they fail too, so the list pinned at `:1147` grows to the six new ids after `lock-on` | T08 |
| `review: the preflight fails checks-required when no code repo is listed` (`:1638-1645`) | R2: the call change only | T08 |
| `S8: the precondition rule fires on each failed condition…` (`:279-288`) and the `preconditionRule` line at `:61` | None. They loop over `PRECONDITIONS`, so they pass with eleven ids | — |
| `S10: the six integrity checks…` (`:294-299`) | None. The ids are not renamed (R11) | — |
| `R14: classic is unchanged…` (`:1429-1434`) | None. `bin/yad.mjs` still never names `preflight.mjs` | — |
| `runChoose` tests (`test-auto-plan.mjs`) | None. They must pass unchanged after T05 moves the shared checks into one function | — |

## Test cases covered

| Case | Requirement | Task |
|---|---|---|
| TC-34 | R11, R12: `disableAllHooks` in `.claude/settings.json`; a guard file that differs from the base commit; a plug-in enabled. Each fails its check, with its reason | T03 |
| TC-35 | R12: a fake `claude --version` of `9.9.9` fails `version-tested` | T03 |
| TC-36 | R12: session settings with no `*` hook fail `hook-configured`; a hook timeout of 5 s fails `hook-timeout` | T03 |
| TC-37 | R2–R10, R16, R17: each new row failing alone (team mode; no decision; an old plan; no ready epic; a held run lock; the marker set; no `SDLC_GATE_TOKEN`; an S10 check) refuses `YAD-AUTO-PREFLIGHT` naming that row and its step; nothing is written; the text has section 1's shape. Through `preflight()`, not the CLI (Owner decision 1) | T02, T05, T06, T07, T08 |
| TC-38 | R10: a fake `gh` that fails the secret read gives `read: false`; the `gate-token` row fails | T04, T08 |
| TC-38a | R1: `PRECONDITIONS` is the five old ids in today's order, then the six new ids in the contract's order; `failed` follows it | T08 |
| TC-38b | R7: two epics in the plan's `goal.epics`, one whose test cases are no longer approved: `ready` passes, and `notReady` lists the other with `why: "test-cases"`. Under Owner decision 4 (a), an epic that was never in `goal.epics` is not listed | T06, T08 |
| Criterion 6 ("each new row has a test that fails it and a test that passes it") | R5–R10, R16 | T02–T06, T08 |

## Tasks

<!-- yad:tasks -->
## T01 — the spec
**Files:**
- `specs/EP-autopilot-run-S06/spec.md`
- `specs/EP-autopilot-run-S06/link.md`

**Covers:** none (the spec every later task links to).

**Done when:** both files are on `main`, `link.md` names the contract hash in `contract-lock.json`, and the
`spec-link` gate passes on a later commit whose `Task` trailer names a task of this story. No code changes. This
task merges before any wave-1 branch is opened.

## T02 — the run lock file
**Files:**
- `cli/auto/lock.mjs`
- `cli/test-auto-stop.mjs`

**Covers:** criterion 3; the `run-lock` reader for TC-37 (R8). Wave 1; needs T01.

**Done when:** R8 holds, with tests in temp clones (each with its own HOME and no global git config, as the file
does today):
- `runLockPath` is in the git common dir, the same for two worktrees of one clone, and different for a second
  clone; `GIT_DIR` or `GIT_COMMON_DIR` in the environment does not move it;
- `readRunLock`: no file is not held; a good file is held with its four fields; a live pid gives `alive: true`; a
  pid that does not exist gives `alive: false` and is still held; a folder, a link, bad JSON, an extra key, and a
  null path are each held and unreadable;
- `takeRunLock` writes the four keys and refuses when a file is there (it is not changed); `releaseRunLock`
  removes only its own `runId`;
- the stop file tests in this file pass unchanged.

The whole suite passes.

## T03 — `integrity.mjs`: the six S10 checks
**Files:**
- `cli/auto/integrity.mjs` (new)
- `cli/test-auto-integrity.mjs` (new)
- `package.json` (adds `cli/test-auto-integrity.mjs` to `test` and to `coverage`; the only task that edits it)

**Covers:** TC-34, TC-35, TC-36; criterion 4 (R11–R15). Wave 1; needs T01.

**Done when:** R11–R15 hold, with tests in temp git repos and a fake `claude` on a runner:
- a fixture where all six checks are `true` in both modes, and `integrityRule(facts)` is null;
- TC-34: `disableAllHooks: true` in `.claude/settings.json` fails `hooks-enabled`; the same in
  `.claude/settings.local.json`, in `~/.claude/settings.json` (temp home) and in a managed settings path given
  in the options each fails it; `disableAllHooks: false` passes; a settings file that is not JSON fails; a
  `checks/agent-guard.mjs` edited in the worktree fails `guard-unchanged`, as does one missing at `base`;
  `enabledPlugins: { "x@y": true }` fails `no-add-ons`, `{ "x@y": false }` passes;
- TC-35: `claude --version` answering `9.9.9 (Claude Code)` fails `version-tested`; a listed version passes; no
  answer, and a missing `tested-versions.json` (a path given in the options), each fail;
- TC-36: settings with only a `Bash` matcher, with no settings, and with a relative `guardPath` fail
  `hook-configured`; a `timeout` of 5, a missing one, and `21.5` fail `hook-timeout`; 22 passes;
- `repoIntegrity`: a repo not registered, not cloned, or with no `origin/<default>` has all six false, with its
  reason; `claude --version` is asked once for two repos;
- each `why` and step is passed through `forTerminal` (a control character in a plug-in name is not printed).

`npm run coverage` lists the new file, and the whole suite passes.

## T04 — the gate token reader
**Files:**
- `cli/ci-check.mjs`
- `cli/test-ci-check.mjs`

**Covers:** TC-38 (the reader), and the `gate-token` reader for TC-37 (R10). Wave 1; needs T01.

**Done when:** R10 holds, with a fake runner, as the file's other tests use:
- GitHub: 200 gives `present: true`; 404 gives `present: false`; 403, a failed command, and a body that is not
  JSON give `read: false` with a reason; the only call is a GET to the secret's path;
- GitLab: the same three answers from the variable's path;
- no platform, and a Product with no git URL, give `read: false`;
- the `yad ci check` tests pass unchanged, and `ciCheck`'s answer has no new row.

The whole suite passes.

## T05 — the decision reader
**Files:**
- `cli/auto/plan.mjs`
- `cli/test-auto-plan.mjs`

**Covers:** the `decision` reader for TC-37 (no decision, an old plan) (R6, Owner decision 19). Wave 1; needs T01.

**Done when:** R6 holds, with tests on a planned and chosen temp Product, as the file's `runChoose` tests build:
- a good decision gives `{ ok: true, scope, scenario, planSha }`;
- each of the seven checks fails alone with its message and step: no `decision.json`; `track: "classic"`; no
  `scope` (AD13); `formulaVersion: "autopilot-model/1"`; an `inputs.json` edited after the plan; a `plan.json`
  edited after the choice (its `planSha` differs); a scenario whose `timeMin` is `"not available"`;
- a bad goal id answers `ok: false` and reads nothing;
- every `runChoose` test passes unchanged.

The whole suite passes.

## T06 — the ready epics, checked now
**Files:**
- `cli/auto/intake.mjs`
- `cli/test-auto-intake.mjs`

**Covers:** TC-38b (the reader), and the `ready` reader for TC-37 (R7, Owner decisions 4, 5). Wave 1; needs T01.

**Done when:** R7 holds, with temp Products whose epic ledgers the test writes:
- TC-38b: two epics in `goal.epics`, one with `test-cases-review` not done: `ready` lists the first, `notReady`
  is `[{ id: <second>, why: "test-cases" }]`, and `repos` holds the repos of both epics' lanes, each once
  (Owner decision 20);
- with no epic ready, `ready` is empty and `repos` still holds every lane's repo;
- each `why`: an epic no longer `in-build` (`stage`); `stories-review` not done (`stories`); a review step closed
  with an `actor` block, and one with `mergedBy: "yad-gate-sync[bot]"`, are not approved; a ledger that does not
  parse (`unreadable`);
- a solo merge closing like the Product's own (`via: "merge"`, `mergedBy` a login, `waived: "solo"`) is approved;
- no plan record, and an `inputs.json` with no `goal.epics`, give `read: false`.

The whole suite passes.

## T07 — the refusal text
**Files:**
- `cli/auto/preflight.mjs`
- `cli/test-auto-stops.mjs`

**Covers:** the section 1 text for TC-37 and criterion 5 (R17, Owner decisions 16, 17). Wave 1; needs T01.

**Done when:** `preflightLines` exists, and is pure (it reads no file), with tests on answers the test builds in
R4's shape:
- two failed rows give section 1's lines, in order, each with its `→` steps (and its url);
- the `✓` line reads `✓ 9 other checks passed (13 with --merge)` for 9 passed of 11; it is left out when none
  passed; with `verbose` it is one `✓ <id>` line per passed row;
- the `next:` line names the goal id; with `color: null` there is no escape code; with `c` the `→` lines are
  yellow;
- a control character in a message is not printed;
- a passed answer gives `[]`.

`preflight()` itself is not changed in this task. The whole suite passes.

## T08 — the eleven rows, wired
**Files:**
- `cli/auto/stops.mjs`
- `cli/auto/preflight.mjs`
- `cli/test-auto-stops.mjs`

**Covers:** TC-37, TC-38 (the row), TC-38a, TC-38b (the row), criterion 1, 2, 5 and 6 (R1–R5, R9, R10's row,
R16). Wave 2; needs T02, T03, T04, T05, T06 and T07.

**Done when:** R1–R5 hold and the six new rows call the readers of T02–T06, with tests:
- TC-38a: `PRECONDITIONS` is exactly R1's eleven ids, frozen;
- a fixture where every reader is injected to pass gives `{ ok: true, goalId, passed: <all eleven>, failed: [],
  notReady: [] }`;
- TC-37: each new row failing alone (team mode; no decision; an old plan; no ready epic; a held lock; a lock whose
  process is gone; `YAD_AUTOPILOT_RUN` set; the gate token absent; one S10 check false) refuses
  `YAD-AUTO-PREFLIGHT`, `rule: "S8"`, with `failed` naming only that row and its step, and `preflightLines`
  giving its `✗` line;
- a reader that throws, and one that answers `null`, fail its row (R3);
- TC-38: `readGateToken` answering `read: false` fails `gate-token`;
- TC-38b: `ready` passes with one epic not ready, and the answer's `notReady` lists it;
- nothing is written: on a temp Product that is a git repo, run with the real `decision`, `ready` and `runLock`
  readers and the real `solo`, `not-stopped` and `lock-on` reads, and with fakes for `ci`, `p0`, `gateToken` and
  `integrity` (those call `gh`, `glab` and `claude`), the Product folder and its git common dir have the same files
  and bytes before and after a refused and a passed preflight (no lock is taken);
- the four TC-53 and review tests are changed as the Plan says, and pass.

The whole suite, `npm run coverage` and lint pass.
<!-- /yad:tasks -->
