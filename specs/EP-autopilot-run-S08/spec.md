# Spec — EP-autopilot-run-S08: the run loop

Story: `EP-autopilot-run-S08` (epic `EP-autopilot-run`), engine repo. Contract: `sha256:4c769cd9…`, the locked
`EP-autopilot-run-budgets/contract.md`, the current one for this thread (the change epic of Owner decisions 3 and
19): API (`run`, its answer fields, unit ids, the unit budget and its shares, the preflight rows, the refusal
codes), Events (every record the runner writes, "Counting", and what W1, W2 and S6 measure against), Data model
(the actor block, the run marker and trailer, the run lock file, `plan.json`'s `budgets` and `workTimeMin`).
Architecture (`EP-autopilot-run-budgets/architecture.md`) flow 2 and flow 3; AD1, AD2, AD8, AD15, AD17, AD18, AD23,
AD24; the `run.mjs` and `units.mjs` modules. UI design sections 2, 3, 4, 5, 6, 8 and 9
(`EP-autopilot-run-budgets/ui-design.md`). Test cases TC-46 to TC-54, TC-107, TC-107a and TC-108
(`EP-autopilot-run-budgets/test-cases.md`).

## Problem

The owner chooses a goal for Build Autopilot (`yad auto choose … --track autopilot --scope build`). Today nothing
runs it. This story builds **the runner**: `yad auto run <goal-id>`, a program the owner starts in a terminal. It
does the goal's Build work one unit at a time. Agent sessions do the writing; the runner does every outward act.
It stops with a clear reason when anything goes wrong.

Words used in this spec:

- A **lane** is one story in one code repo: `<story-id>/<repo>` (contract, Unit ids).
- A **unit** is one step of a lane: `<story-id>/<repo>/<step>`, with `step` one of `spec`, `tasks`, `implement`,
  `checks`, `pr`, `review`, `merge`. This story runs the first five. `review` is S10's, `merge` is S11's.
- A **writer session** is Claude Code started by `startWriter` (S07, `cli/auto/session.mjs`). It reads and edits
  the files of one worktree and does nothing else (AD1).
- The **runner** is the `yad auto run` process. Only the runner holds the owner's GitHub login. It commits,
  pushes, opens PRs and writes every record.
- A **stop** is a run-log `stop` record plus a notice. The run then ends and waits for the owner. A **halt** is
  smaller: a `step` record with `halted: true`. The lane tries the step once more; a second halt in the lane is the
  stop S7.
- **S10** is the session-integrity check (`cli/auto/integrity.mjs`). **S12** is "tests weakened"
  (`cli/auto/diffrules.mjs`).
- The **run lock** is `<git common dir>/yad-autopilot-run.lock`, one run per clone (`cli/auto/lock.mjs`).
- The **common dir** is the code repo's shared `.git` folder. Every worktree of the repo uses its `config` and
  `hooks/`.

Line numbers below are from this branch (`main` at `c74258ca`, after `EP-autopilot-run-budgets-S01` shipped).

### What exists today

| Part | What exists | What is missing |
|---|---|---|
| The command | `AUTO_ACTIONS` is `plan`, `choose`, `status`, `calibrate`, `stop` (`cli/auto.mjs:32`). `runAuto` refuses with `YAD-AUTO-LOCKED` unless all three lock parts are on (`:99`). `auto run` and `auto resume` are human-only and hidden in `cli/agent-rules.mjs`. `bin/yad.mjs:1568` calls `runAuto` without `await`. | `run` itself, and the code `YAD-AUTO-RUNNING` in the code table of `cli/auto.mjs` (`YAD-AUTO-SCOPE` is there, `:25`). |
| The preflight | `preflight(root, goalId, opts)` (`cli/auto/preflight.mjs:84`) checks the 11 rows of `PRECONDITIONS` (`cli/auto/stops.mjs:30`). Its `session-integrity` row needs `sessionSettings` and `guardPath` from the caller (`:87`, `:247`; S07 Owner decision 28). `preflightLines` (`:289`) prints the refusal of ui-design section 1. | The two `--merge` rows. The `ok` answer carries no `planSha`, `inputsSha` or `scope`, so the caller reads the decision again after taking the lock (the header, `:22-24`). |
| The locks | `lockState`, `stopState`, `stopFilePath` (`cli/auto/lock.mjs`). `takeRunLock(root, {runId, goalId})`, `readRunLock(root)` and `releaseRunLock(root, runId)` (`:154-194`). | A run id. Nothing makes `R-<YYYYMMDD>-<4 hex>`, and `runIdOk` (`record.mjs:130`) does not check that form. |
| The records | `appendRunLog(root, goalId, record)` (`record.mjs:425`) checks every record type of the contract; it is synchronous. A `step` record's actor may be `yad-runner` only for the `checks` step (`:298`). `readRunLogFull` (`:97`). `nextStopId` (`:454`). A `notice` record's `ref` is a stop id or W1–W3 (`:360`). | — |
| Stops and notices | `fireStop(root, goalId, {rule, trigger, run, step, budgetOf})` (`notify.mjs:75`). `checkUsage` (`:133`) checks W1–W3, S6 and S7, and fires its own S8 stops for an unreadable log or usage (`:150` the log, `:155` no plan, `:159` the usage). It already measures W1 and the cost side of S6 against the chosen scenario's total cost, and W2 and the time side of S6 against its `workTimeMin` (`:165`), at `CEILING_PERMILLE` (`stops.mjs:10`, 2×) or the owner's new ceiling after a `resume` record. `notify` sends the terminal line, the log record and, when given one, the macOS notification. | `fireStop` and `checkUsage` write no `unit` and no `reason`. There is no end notice. |
| Totals | `runTotals(records, {budgetOf})` (`stops.mjs:489`) sums the usage, counts a `session` with no `step` after it at its unit's full budget (`:504`, `:528-531`), and counts halts per lane. | Nothing supplies `budgetOf`. |
| The plan's budgets | Each named scenario carries `budgets: {<activity id>: {costMicroUsd, timeMin}}` and `workTimeMin` (`autopilot-model/3`). A Build lane's activities are `<lane>.spec`, `<lane>.tasks`, and per planned task `.T<k>.work` (from T2), `.T<k>.checks` and `.T<k>.review`; a lane has at least 2 planned tasks. `unitBudget(plan, scenarioId, unit)` (`model.mjs:505`, pure) answers a unit's `{costMicroUsd, timeMin, share}` by the contract's table, or null. `timeline` gives each activity's start. A policy names a model tier for `plan`, `build` and `review` (`inputs.mjs:52-54`). | Nothing calls `unitBudget`. The plan's task count is an estimate, not the real task list. |
| Sessions | `startWriter(opts)` (`session.mjs:272`, async) builds its own settings and clean environment, starts Claude Code in its own process group, watches the stop file, and answers `{ok, pgid, result, usage, denied, elapsedMin, init, settings, guardPath, env, …}`, or `{ok: false, why}` before starting. `onSpawn(pgid)` runs before the prompt is sent, and must not return a promise. `sessionLimits(budget)` (`session-args.mjs:186`). | A way to build the settings and environment **before** the session, for the S10 check. |
| The clean environment | `cleanEnv(base, {marker, emptyDir, zdotDir})` (`session-env.mjs:236`). `zdotDir` is optional; `emptyDir` stands in for it (`:260`). `runChecksClean(repoDir, opts)` (`:326`) runs `yad run checks --json --no-fetch` with no credential. | `zdotDir` required (S07's hand-over: before another caller is added). |
| The guard's hook | `runnerGuard({node, engineRoot})` (`session-args.mjs:38`): `"<node>" "<engine>/bin/yad.mjs" hook agent-guard --format exit`. The guard finds the Product from its working folder through the workspace file (`hook.mjs:1193-1207`). The guard's run tool sets `RUN_TOOLS_EDIT`, `RUN_TOOLS_READ` and `RUN_TOOLS_FREE` are private (`hook.mjs:810-812`). | The Product path, passed by the runner (S07's hand-over). |
| S10 | `integrityFacts({worktree, base, sessionSettings, guardPath, version, env, home, …})` (`integrity.mjs:354`) needs `base` as a full commit SHA. It compares `.claude/settings.json` and `checks/agent-guard.mjs` with the base (`:46`). `integrityRule(facts)` (`stops.mjs:465`). | Nothing compares the common dir's `config` and `hooks/`. |
| Diff rules | `diffRules({diff, repo, tags, declared, contractChange, packageJson})` (`diffrules.mjs:494`), pure, answers `{readable, hits, tests}`. Hits are S4, S5, S12 (stops) and Σ1, Σ2 (summaries). | — |
| Worktrees | `runWorktreeAdd(product, {epic, story, repo})` (`worktree.mjs:313`) fetches and makes `<main>--<story>` detached at `origin/<default>`. It reuses one that exists (`:325-336`). | A branch, the base SHA, and a check that a reused worktree is clean and at the default. |
| Commits | `runCommit(root, opts)` (`commit.mjs:69`) commits the staged files with a plain `git commit` (`:147`): yad's own hook is skipped, any other hook runs. `opts.task` and `opts.autopilotRun` set the trailers. At most `ATOMIC_FILE_LIMIT` = 3 files unless `force` (`manifest.mjs:456`). It answers `{committed, commit}` after the commit, but returns nothing (and sets `process.exitCode`) on an early refusal. It prints its own lines (`:70`). | A quiet form with an answer on every path. |
| Build records | `buildStart`, `buildStep(root, {story, repo, step, to, via, run, task, actor})` (`build.mjs:430`), `buildTrust(…, {ranBy, actor})` (`:553`). `implement` and `checks` are per task (`PER_TASK`). They print their own lines (`:466-469`). | A quiet form. |
| PRs | `runOpenPr(root, opts)` (`openpr.mjs:306`) refuses a branch that does not carry exactly one task id (`:366-372`, `branchTasks` at `build.mjs:1259`), and with `via: "auto"` refuses unless the `open-pr` dial is `auto` (`autoOpenCheck`, `build.mjs:1278-1283`). It pushes the branch itself (`:462`) and prints its own lines. `buildPrArgs` takes `labels` (`platform.mjs:592`), but `runOpenPr` passes none. `postComment(platform, n, body)` (`platform.mjs:652`). `prActor` (`actor.mjs:75`) reads the marker `<!-- yad-autopilot:{"run":…,"actor":{…}} -->` and the `autopilot` label. | The label, the marker comment, a runner path that does not push, and a quiet form. |
| `yad auto stop` | Writes only the stop file (`cli/auto.mjs:73-90`). | — (the runner writes the stop record when it sees the file). |
| The test scans | `engineSources` (`cli/test.mjs:30600-30608`) reads every `.mjs` file under `cli/` whose own name does not start with `test`, so files in `cli/test-auto-run/` are scanned by E125, #235 and #248. `cli/test-auto-session.mjs` loads its folder's files by name (`:19-26`). The coverage script excludes `cli/test-auto-session/**`. | The same for `cli/test-auto-run/`. |

### S07's hand-over to this story

These came from S07's reviews and its manual check (owner decisions 41 and 51 there).

| Item | Where here |
|---|---|
| `cleanEnv`'s `zdotDir` must become required before another caller is added | R11 |
| The runner passes the Product path to the guard | R12 |
| A check, while the session runs, that `init.tools` holds no name from `DISALLOWED_TOOLS` | R13 |
| S07 decision 51: `CLAUDE_CODE_MESSAGING_TOKEN` and the session's own socket. Check whether a message to it can do anything the guard would refuse; close it if so | R45 and T17 |
| S07 decision 41: the host sockets (Orca, tmux, VS Code, kitty, WezTerm, Zellij) are only recorded; a later story fixes them | Not in this story |
| S07 decision 28: the runner passes `sessionSettings` and `guardPath` to the preflight | R40 |
| S04 overlap: one unit never writes both a `step` record and a `pr`, `review` or `merge` record | R24 |

## Requirements

### The units (`cli/auto/units.mjs`, new, pure)

- **R1 — the lanes.** From `inputs.json` `goal.epics` (each epic's `stories`, `{id, repo, ref}`) and the Build
  ledgers, the lanes are the stories still to build, one per story and repo. A lane whose build-state already has
  that repo is left out, and named in a warning (Owner decision 6).
- **R2 — the units of a lane**, in order: `spec`, `tasks`, `implement`, `checks`, `pr`. `review` and `merge` are
  not made in this story, and are not counted in `units.total` (Owner decision 2).
- **R3 — the order** (k = 1). Lanes run one after another, ordered by the start of their `<lane>.spec` activity in
  the chosen scenario's `timeline`, then by lane id. `<lane>` is the plan's id for the lane: `<story>@<repo>` for a
  story of two repos, else `<story>` (the timeline is read by the plan's id; the unit ids stay as R6 says).
- **R4 — the dependency** (Owner decision 13). Within one epic and one repo, a lane depends on **every earlier
  story's lane** of that epic and repo that is not shipped (the Build ledger's ship record for every task of that
  lane), whether or not that lane is in this run, because the lane's worktree starts at the default branch. In this
  story the runner never merges, so such a lane is **held** for the whole run: its units are listed in the `end`
  record's `held` with `because` the earlier lane's `pr` unit (or, for a lane not in this run, its last unit). So one
  run builds at most one story per epic and repo; the next runs, after the owner merges, build the next. A run whose units are all done or held is
  `finished` (contract: "every runnable unit done").
- **R5 — held units.** `heldBy(units, id)` gives every unit that depends, directly or not, on a unit, each
  `{unit, because}`. It is used for R4, and by S09's `--skip`. TC-54 tests it here.
- **R6 — the budgets** (contract, "Unit budget"; Owner decision 3, settled by the change epic). `budgetOf(unit)`
  is `unitBudget(plan, scenarioId, unit)` (`model.mjs`), with the `plan.json` the decision names and the chosen
  scenario's id. It is never computed again in `units.mjs`.
  - The unit id is always `<story-id>/<repo>/<step>`, with the story id as the Build ledger writes it (no
    `@<repo>`). `unitBudget` also accepts the plan's lane id (`<story-id>@<repo>`) for a story of two repos; the
    runner never passes that form, so one unit has one id in every record (Reading 1).
  - The chosen scenario is an Autopilot one: the `decision` preflight row refuses any other track. `unitBudget` of
    a classic scenario is null for `checks` and `review` (classic has no such activities), so the runner never
    passes one.
  - `pr` has `{costMicroUsd: 0, timeMin: 0}` and starts no session; `checks` starts no session.
  - A null budget (the lane is not in the plan, or its entries cannot be read) stops the run **before** the unit
    starts: S8, `reason: "usage-unreadable"`, with section 6's `what:` text for it. So does, per step:
    - `spec` and `tasks`: a budget that `sessionLimits` refuses (a time of 0, as the contract says, or a cost below
      1 µ$). The runner calls `sessionLimits` before anything else of the unit, so the stop carries its `reason`.
    - `implement`: a share that is null, or that `sessionLimits` refuses.
    - `checks`: a share that is null, or whose time is below 1 minute. Its cost is always 0 (the plan gives
      `.checks` no cost), and that is not a stop.
- **R7 — limits and shares** (contract, "Unit budget"). The **multiple** is `CEILING_PERMILLE` (2×); after an S6
  stop the owner's new ceiling replaces it, which is S09's (`resume`).
  - `spec` and `tasks`: one session, limits `sessionLimits(the unit's budget, {multiplePermille})`.
  - `implement`: one session per real task after T01 (Owner decision 4), each with
    `sessionLimits(share, {multiplePermille})`, where
    `share` is `unitBudget`'s: the unit's budget ÷ (the lane's **planned** tasks − 1), rounded down. Every real task
    gets one share, however many the `tasks` step writes; a lane with more tasks than planned passes the plan, which
    W1 and W2 warn about and S6 stops (contract). A `tasks` step that writes no task after T01 is halted
    (`no task after T01`), as a step with no change is (R30).
  - `checks`: one run per real task after T01, with the time limit ⌊share.timeMin × multiple ÷ 1000⌋ minutes, where
    `share` is the `checks` unit's (÷ all planned tasks), passed to `runChecksClean` as `timeoutMs`. A run past it
    is a halt with result `timeout` (section 4's `timed out at <n> min` line). This rounds down where
    `sessionLimits` rounds up; both agree at 2×, and the checks' floor is the stricter one, on purpose.
  - A session whose usage cannot be read is counted at the **whole unit's** budget, not one share, as the contract
    says and `runTotals` already does (fail closed).
  - Worked check (TC-107, the crafted plan of TC-104 at 2×): `spec` {$0.40, 80 min}; each `implement` session
    {$1.00, 350 min}; each `checks` run 20 min.
- **R8 — the run id.** `newRunId(now, randomHex)` gives `R-<YYYYMMDD>-<4 hex>`: the UTC date and 4 lowercase hex
  digits from the injected source (`crypto.randomBytes(2)` by default). `runIdForm(id)` checks that form.
- **R9 — the model.** A unit's model is its scenario policy's tier (`inputs.mjs:52-54`): `plan` for `spec` and
  `tasks`, `build` for `implement`, passed as `--model`. No `--effort` is passed, and the actor's `effort` is
  `"default"` (Owner decision 15).

### The terminal text and the answer (`cli/auto/run-text.mjs`, new, pure)

- **R10** — one function per block of the ui-design, each giving plain lines; colour is added with `c` from
  `cli/lib.mjs`, which already leaves it out for `NO_COLOR` and a stderr that is not a terminal:
  - `startLines` (section 3), `unitStartLine` and `unitEndLine` (section 4, with the marks `→ ✓ ! ✗`,
    `cost unreadable, counted as …`, `· N tool calls refused`, `· no change`, the `checks` start line with its
    `limit <n> min`, and `timed out at <n> min · halted (…)`), `progressLine` (the dim five-minute
    line), `warningLine` (section 5), `stopLines` (section 6, with the S6 and S8 forms), `endLines` (section 8, with
    the `held` line), and the refusals of section 2 that `run` gives.
  - Until S09 ships `resume`, `stopLines` adds one dim line after the choices:
    `  (yad auto resume comes with the next Autopilot release)` (Owner decision 20).
  - `runAnswer(state)` gives the contract's `--json` fields in its order: `goalId`, `runId`, `state`, `units`,
    `notReady`, `stop`, `costSoFar`, `timeSoFar`, `next`.
  - Money is `$0.21` (cents, rounded half up from µ$). Durations are `2 h 05 min` or `11 min`. Times are UTC.
  - Every line fits 100 columns; a choice line that would not is wrapped as in section 6.

### Session changes (`cli/auto/session*.mjs`, `cli/hook.mjs`, `cli/auto/integrity.mjs`)

- **R11 — `zdotDir` is required.** `cleanEnv` refuses a missing `zdotDir`. The `emptyDir` stand-in is removed.
  Every caller passes its own folder made by `makeZdotDir`.
- **R12 — the Product path reaches the guard** (Owner decision 9). `runnerGuard` takes `product` (an absolute
  path) and builds `"<node>" "<engine>/bin/yad.mjs" hook agent-guard --format exit --product "<product>"`. Inside a
  run, the guard uses that Product, and refuses every call when it is missing, cannot be read, or is not the
  Product the workspace file names. `integrityFacts`' `hook-configured` check accepts exactly this form, and
  `preflight` builds the same form for its `session-integrity` row.
- **R13 — the tools offered.** `hook.mjs` exports `RUN_TOOLS`, the names the guard allows inside a run (the three
  sets and `Bash`). When the session's `init` line names a tool that is in `DISALLOWED_TOOLS` or not in
  `RUN_TOOLS`, the session is ended at once with `stopBy: "tools"` and `result: "error"`. The runner stops the run
  with S10 (`the session was offered a tool the guard refuses: <name>`).
- **R14 — preparing before the start.** A new `prepareWriter(opts)` builds, from the same inputs as `startWriter`,
  `{settings, guardPath, env, version, zdotDir, cleanup}`: the hook settings, the clean environment and the Claude
  Code version (`readClaudeVersion`). `startWriter` takes `prepared` and uses it unchanged. So S10's first check
  reads exactly what the session gets.

### The runner's own git (`cli/auto/run-git.mjs`, new)

A session can run repo scripts it edited (AD5), and that code can write the worktree's git settings and hooks:
the common dir's `config`, `hooks/`, `info/attributes`, the worktree's own `config.worktree`, files pulled in by
`include.path`, and tracked hook folders. Several such settings run a program, or rewrite a URL, even when git is
started with `-c` flags (`url.*.insteadOf`, `gpg.program`, `gpg.ssh.program`, `filter.*`, `diff.*.textconv`,
`core.fsmonitor`, `http.proxy`). So the runner never runs git **with the owner's login** in a tree a session has
touched (Owner decision 14):

- **R15 — two places.**
  - The **session worktree** (`yad worktree add`, R20) is where sessions edit and the checks run. Every git command
    the runner runs there runs in the credential-free environment (`cleanEnv` with `forChecks: true`), with
    `--no-ext-diff --no-textconv` where it applies. Code a setting there starts has no login to use.
  - The **runner clone** is a blob-less clone (`--filter=blob:none`, never `--reference` to a local checkout) of
    the code repo, made by the runner at the lane's start from the repo's URL in `.sdlc/repos.json`, into a folder
    with a random name (`fs.mkdtempSync`, mode 0700) that no session, prompt, record or environment is told. Its git
    settings are only what `git clone` writes, plus the owner's own global settings. The runner commits, signs and
    pushes **only** there, with the owner's login. A process of the same user cannot be shut out of it fully: its
    path is unknown to the session, and the git watch (R17) sees any change to it. It is deleted when the lane's PR
    is open, when the run stops or ends, and on a signal; one a crash leaves is S09's to clean.
  - Every other git or platform command the runner runs with the login runs in the runner clone, or names the repo
    from the registry (`gh … --repo <owner>/<name>`): never with a session worktree as its working folder.
- **R16 — the change crosses as a patch.** After a session, the runner builds the change in the session worktree
  with a temporary index (`GIT_INDEX_FILE`): `git add -A`, then `git diff --cached --binary --no-ext-diff
  --no-textconv <base>`, in the credential-free environment. The patch is applied in the runner clone with
  `git apply --cached --binary` (Owner decision 23): into the index only, so no file is written and no filter
  program runs with the login. Every git command with the login in the runner clone also runs with the empty tree as
  its attribute source (`GIT_ATTR_SOURCE`), `GIT_ATTR_NOSYSTEM=1` and `core.attributesFile=/dev/null`. The commit is
  made there from the index (R29). The session worktree
  then takes that commit: `git fetch <runner clone path> <branch>`, a check that the fetched head is the SHA the
  runner made, and `git reset --hard <sha>`, all credential-free.
- **R17 — the git watch.** At a lane's start the runner reads, with plain file reads (no git), the paths of the
  session worktree's common dir and its own `config.worktree`, and takes a sha256 snapshot of `config`,
  `config.worktree`, every file an `include.path` or `includeIf` line of them names, `hooks/`, `info/attributes`,
  and the tracked hook folders `.husky/` and `.githooks/`; and the same files of the runner clone. **First** after
  every session and after every checks run, and before every git command with the login in the runner clone, it
  compares them. The last good snapshot of the main checkout's common dir is kept outside the repo (in the runner's
  folder in the Product's git common dir) and compared again before `runWorktreeAdd`, whose fetch in the main
  checkout uses the login; with no earlier snapshot (the first run on this clone), the runner takes one then. A change is S10 (`what: "a git setting or hook changed during the
  session"`): the owner's own checkout shares that common dir, and is told. A checks run that answers
  `leftover: true` (a process outlived the kill, `session-env.mjs:409`) is S10 too.
- **R18 — the paths, and what is pushed.** After `git apply`, the runner reads the file list from the runner clone
  (`git diff --cached --raw -z --no-renames`, which shows each mode), and runs the S4 and S5 path rules on it; a hit
  undoes the apply (`git read-tree HEAD`, checked with `git diff --cached --quiet HEAD`), stops the run, and nothing
  is committed. A path with a `.git` part (in any letter case or Unicode form), or a new link whose target is
  absolute, holds `..` or names `.git`, is refused the same way, always. A patch that adds or changes `.gitmodules`, a submodule entry (mode 160000), or a
  `filter=` line in a `.gitattributes` file is refused the same way unless the task declares that path (S5):
  a filter would run the owner's own filter programs on session-written input. Any added or changed line in
  a `.gitattributes` file the task does not declare is refused too, so a macro (`[attr]`) cannot carry a filter. The runner pushes from the runner clone the SHA it made
  (`<sha>:refs/heads/<branch>`), to the repo's URL, nothing else; it never pushes from the session worktree. A commit
  that fails to sign stops the run (S8, `the commit could not be signed`).

### One unit (`cli/auto/run-unit.mjs`, new)

Each step takes its parts as injected functions (the real ones by default), so the tests run with fakes.

- **R19 — before each session.** Read the stop state, the three lock parts, `planSha` and `inputsSha`
  (`decisionState`). Each one that fails stops the run before anything starts: S8, with the triggers
  `the stop file is on`, `the lock is off: <parts>`, or `the plan changed after it was chosen` (Owner decision 7).
- **R20 — the worktree and the runner clone.** For a lane's first unit, `runWorktreeAdd` makes (or reuses) the
  session worktree. Its HEAD must equal the fetched `origin/<default>` and it must be **clean**: no tracked change and
  no untracked file that is not ignored (the links `yad worktree add` makes are ignored, `worktree.mjs:168`, `:198`).
  Otherwise the run stops (S8, `the worktree of <story> is not clean at the default branch`). The runner then makes
  the runner clone (R15) at the same SHA, takes the git watch's snapshot (R17), and makes the branch
  `autopilot/<run-id>/<story-id>-T01` (Owner decision 5) in both. That SHA is the lane's **base SHA**. Every later
  unit of the lane uses the same worktree, clone and branch.
- **R21 — S10 before.** `integrityFacts` with the worktree, the base SHA and the prepared settings, environment and
  version, and with a credential-free `runner` and `env` for the git it runs in the worktree (`integrity.mjs:74`). A failed check stops the run with S10 (its `what` names the checks that failed).
- **R22 — the session.** Note the worktree's HEAD. In `onSpawn(pgid)`, append the `session` record (`unit`, `pgid`,
  `assistant: "claude-code"`, `assistantVersion` from the prepared version). The prompt is the step's (R31). Print
  the five-minute line while it runs. `startWriter` answering `ok: false` stops the run (S8, its `why`; S07 Owner
  decision 14).
- **R23 — after the session.** First the git watch (R17), then S10 again, then check that HEAD did not move. A
  failure stops the run: S10, or S8 with `reason: "head-moved"`.
- **R24 — one kind of record per unit.** `spec`, `tasks`, `implement` and `checks` write `step` records. `pr`
  writes only a `pr` record, never a `step`. (`review` and `merge` are S10's and S11's, and write only theirs.)
- **R25 — the result** (Owner decision 8):
  - `stopped`: the stop file was set. If a `stop` record came after this unit's `session` record (the guard wrote
    one), the run ends on it; otherwise the runner writes S8, `the stop file is on`.
  - `rate-limited`: S8, `the assistant's usage limit was reached`.
  - `error`, `timeout`, `max-turns`, `max-budget`: the step is halted (R28).
  - `ok`: go on.
- **R26 — the `step` record**, appended for every session, with the actor `{kind: "agent", track: "autopilot",
  run, role: "build", assistant: "claude-code", assistantVersion, model, effort, session}`. `session` is the
  session id from the `init` line, or `"none"` when the session ended before it; `effort` is the `init` line's
  when it gives one, else `"default"` (Owner decision 15). `result`,
  `halted`, `usage`, `denied` and `elapsedMin` as S07 answers them; when `usage.read` is false, `costMicroUsd` is the
  whole unit's budget (R7).
- **R27 — `checkUsage`** after each `step` record, with the budgets of R6. It measures against the chosen
  scenario's total cost and `workTimeMin` as it does today (contract, "The plan a run measures against"). An answer
  with `stopped: true` (a stop fired now, or one already fired since the last `resume`), or a `reason`, ends the
  run. Its own stops now carry `unit` and their `reason` word (`log-unreadable`,
  `usage-unreadable`).
- **R28 — a halt.** A halted step (R25, R30 or R33) records `halted: true`. The runner puts the session worktree back to the
  last commit (`git reset --hard` and `git clean -fd`, credential-free; ignored files such as the links stay), and the lane
  runs the same unit once more, with the same limits (Owner decision 16). For a `checks` halt it runs the task's
  `implement` session again, with the names of the failed gates and at most 40 of their `FAIL` lines, then
  `checks`. A second halt in the lane is S7 (`checkUsage` fires it).
- **R29 — the commit** (Owner decision 10). After a session that changed files: the patch (R16) and its path rules
  (R18), then in the runner clone `runCommit` (quiet) with `task` (R32), `autopilotRun` (the run id), and the type
  and subject of R32. A change of more than 3 files is committed with `force` only when every path is one the task
  declares; more than 3 files with any path it does not declare halts the step (`scope overrun: <paths>`), as
  `yad-implement` stops. A change of 3 files or fewer is committed as it is, and an undeclared path in it is Σ1's
  summary (R33), as the contract makes it. For `spec` and `tasks`, the declared paths are `specs/<story>/spec.md` and
  `specs/<story>/link.md`.
- **R30 — no change.** A session that changed nothing is halted, with `denied` in its record. The unit-end line says
  `no change` (and `N tool calls refused` when any were).
- **R31 — the prompt** (Owner decision 11). Each session's prompt is a fixed file, `cli/auto/prompts/<step>.md`,
  read from the runner's own engine install, never from the worktree. It is filled with ids, paths and fixed words
  only: the story file, the contract, architecture, UI design and test cases paths, the spec path, and for
  `implement` the task id and its declared files. The `spec` prompt asks for a light spec **without** its tasks
  block; the `tasks` prompt asks for the `yad:tasks` block, inside `spec.md`, with T01 the spec task. A retry adds
  the failed gate names and their `FAIL` lines, each cut to 200 characters, control characters removed, and
  marked as the checks' output, not instructions. No issue text and no text from the platform is put in a prompt.
- **R32 — task ids and subjects.** The `spec` and `tasks` commits carry `Task: <story>-T01`. Each `implement`
  session's commit carries its own task id. The subjects are `docs: the spec of <story>`, `docs: the tasks of
  <story>`, and `feat: <the task's title>`: the title from the task's heading, cut to 60 characters, only letters,
  digits, spaces and `- _ . , : ( ) /` kept.
- **R33 — the diff rules.** After each commit, `diffRules` on base..HEAD of the runner clone, with the Product's risk-map tags, the
  union of the declared paths of every task committed so far in the lane (Σ1), `contractChange` from the commit's
  trailer, and both sides of `package.json` when it changed. An unreadable answer, or an S4, S5 or S12 hit, stops
  the run with that rule. A Σ1 or Σ2 hit writes a `summary` record once per lane and rule, and the run goes on.
- **R34 — the checks.** The runner fetches the base in the runner clone with its own login, and the session
  worktree takes it from there (credential-free). Then `runChecksClean` on the worktree, at the commit the runner
  made, with the time limit of R7. A failed gate, or the time limit, halts the step (R28). Then the git watch (R17), and the check that the worktree's HEAD is still
  that commit; either failing stops the run (S10, or S8 `head-moved`). The `step` record's
  actor is `yad-runner` (`model`, `effort` and `session` null), with `usage` `{costMicroUsd: 0, tokens: 0,
  read: true}`, and `elapsedMin` the run's wall time in whole minutes rounded up (it counts in W2 and S6, as
  `workTimeMin` holds checks time); for a run that timed out, the time limit.
- **R35 — the Build records.** The runner starts the lane with `buildStart`, then for each step calls `buildStep`
  (quiet) in process with the same actor as its `step` record: `in_progress` before, `done` after, with
  `via: "agent"`, or `via: "auto"` and the trust run's uid when the step's dial is `auto`. It records each step's
  trust run with `ranBy: "machine"`. Inside a run, `buildStep` does not pin Spec Kit into the story worktree
  (`pinSpecKit`, `build.mjs:520-526`): the runner passes `pin: false`. The Product is not pushed (D3).
- **R36 — the PR** (the `pr` unit, after the lane's last `checks`). Check the stop state and the lock again. Push
  the exact SHA from the runner clone (R18), then open the PR with a new runner path of `runOpenPr` (Owner decision 17): no push, no
  dial check, quiet, with `labels: ["autopilot"]`, and the lane's tasks read from the branch's commits. Every `gh` call here names the repo from the registry
  and runs in the runner clone. Then post
  the marker comment `<!-- yad-autopilot:{"run":"<run-id>","actor":{…}} -->` with the `yad-runner` actor (role
  `build`). Append the `pr` record (`unit`, `repo`, `pr`, `branch`, `sha`). The runner records the PR on the
  lane as `--via auto` does today: `autoOpenCheck` with `dial: false` (T12: it skips only the open-pr dial, and keeps
  the kill switch and its other checks), then `recordAutoOpen` (`build.mjs:1300`) (T14). A PR body or title that holds
  a `yad-autopilot` marker of its own is refused before the PR is opened (T09). The runner sets the lane's
  `engineer-review` step to `in_review` with `buildStep`. S08 never merges.

### The run (`cli/auto/run.mjs`, new; `cli/auto.mjs`; `bin/yad.mjs`; `cli/argv-flags.mjs`)

- **R37 — refused before anything else.** `yad auto run <goal-id> [--merge] [--json]`, behind the lock like every
  `auto` command. `bin/yad.mjs` awaits it.
  - The run marker is set, or the run lock is held: `YAD-AUTO-RUNNING`, with section 2's text.
  - `decision.json` has `scope: "full"`: `YAD-AUTO-SCOPE`, with section 2's text.
- **R38 — the label.** After the preflight passes (R40) and before the run lock is taken, on each code repo of
  the goal, the runner reads whether the label `autopilot` exists, and creates it when it does not (Owner decision
  18). A label that cannot be read or made refuses the run
  (`YAD-AUTO-PREFLIGHT`, row `checks-required`'s repo, step `the autopilot label could not be made`).
- **R39 — the messaging socket.** `MESSAGING_SOCKET` (R45) must be `"closed"` or `"harmless"`; otherwise the run is
  refused (`YAD-AUTO-PREFLIGHT`, row `session-integrity`, step `the messaging-socket check of S08 T17 is not done`).
  Tests inject the value.
- **R40 — the preflight**, with every row. The runner passes `sessionSettings` and `guardPath` built as R12.
  `--merge` adds `merge-evidence` and `server-checks`, which fail in this story with the step `this comes with
  EP-autopilot-run-S11` (Owner decision 12). A failure prints section 1 and exits with `YAD-AUTO-PREFLIGHT`.
- **R41 — the start.** Take the run lock with a new run id. Read the decision again: a `planSha` or `inputsSha`
  that changed releases the lock and refuses (`YAD-AUTO-DECISION`). Append `start` (`scope`, `planSha`, `by`,
  `merge`, `agents: 1`, `notReady`), then print section 3. Its ceiling is the multiple of R7 times the chosen
  scenario's total cost, and the same multiple times its `workTimeMin`, read as "of agent work" (contract; Owner
  decision 19, settled by the change epic). A run with one agent is measured against the plan's agent work, which
  is the same for every k of a track and policy, so a scenario chosen with k > 1 runs with k = 1 unchanged.
  Before the first unit, the runner reads `budgetOf` and the R6 checks of every runnable unit; the first that fails
  stops the run there (S8, `usage-unreadable`, with that unit), before any session is paid for. R6 checks each unit
  again when it starts.
- **R42 — the loop.** Run the units of R3 in order, each as R19–R36. A held unit (R4) is not run.
- **R43 — a stop.** Whatever fires it: the `stop` record carries `unit`, its `reason` word when it has one, and
  `choices`; its notice is sent; the running session is ended (`handle.end()`); the run lock is released; section
  6 is printed; the answer has `state: "stopped"` and `next` starting with `resume`. `fireStop` gains `unit` and
  `reason`.
- **R44 — the end.** When every runnable unit is done: append `end` (`state: "finished"`, `units`, `held`,
  `costSoFar`, `timeSoFar`, `next`), send the end notice (section 9: terminal and macOS notification; the `end`
  record is its log line, so no `notice` record), release the lock, print section 8. `next` is `review-prs` when
  any PR was opened, then `checkpoint-push`, `records-pr` and `release`.
- **R45 — the messaging socket** (S07 decision 51). `MESSAGING_SOCKET` in `session-env.mjs` holds T17's result:
  - `"closed"`: the clean environment holds the setting T17 found that turns the socket off, and S10 checks it.
  - `"harmless"`: nothing changes; the spec records why, for the version in `tested-versions.json`.
  - `"open"`: harmful and cannot be closed. The runner stays refused.
  - Until T17 is done, the value is `"unchecked"`.
- **R46 — signals** (Owner decision 21). SIGINT, SIGTERM or SIGHUP to the runner ends the running session and exits
  with code 130, 143 or 129. It writes no record and leaves the run lock: the lock's process is then gone, which is
  how S09's `resume` knows a run did not end on its own. The `session` record with no `step` after it is counted at
  its full budget (contract, Counting). Until S09 ships, the `YAD-AUTO-RUNNING` refusal for a lock whose process is
  gone names the lock file, and says the owner may remove it by hand once no session of that run is alive.

### Outside a run

Nothing changes for a session outside a run.

## Owner decisions

These are the readings this spec takes where the inputs leave a choice or disagree. Each lists its options, with
one marked **Recommended**. The owner decided on 2026-12-30: decision 14 (a), decision 13 (a), and the
recommended option of every other decision, **except decisions 3 and 19**, where the owner chose a change epic
first. That change epic, `EP-autopilot-run-budgets`, re-locked the contract (`sha256:4c769cd9…`, 2026-12-30) and
shipped its story `EP-autopilot-run-budgets-S01` (2027-01-01). R6, R7 and R41 now follow its contract (see "The
change epic, done" below).

1. **Several modules.** The architecture names `run.mjs` and `units.mjs`.
   - (a) Six new modules: `units.mjs` and `run-text.mjs` (pure), `run-git.mjs`, `run-prompt.mjs`, `run-unit.mjs`
     (one unit) and `run.mjs` (the loop and the command). **Recommended.** The parts are built at the same time by
     separate agents, and the code that holds the owner's login stays small for its second review.
   - (b) Two modules, as named. Fewer files; the tasks must then be built one after another.
2. **Which units this story makes.**
   - (a) `spec`, `tasks`, `implement`, `checks`, `pr`. `review` and `merge` are made by S10 and S11; until then they
     are not units and are not counted. **Recommended.** A count with units that cannot run would never reach
     `finished`.
   - (b) All seven, with `review` and `merge` always skipped. That breaks TC-46's `finished`.
3. **The unit budget — a contract reading.** The contract says a unit's budget is "the sum over the activities of
   its story, repo and step" (`contract.md`, Data model). The plan has no `spec`, `tasks`, `checks` or `pr`
   activity: a Build story's activities are its tasks' `.work`, `.review` and `.stop`, and the first `.work`
   already holds the planning rework. So the 200‰ / 100‰ split is a new rule on the shared surface.
   - (a) Take the split now as a recorded reading, and write it into the contract in a later change epic, as S05's
     readings were (AD20). `link.md` says so. **Recommended.** It is the only way to give `spec` and `tasks`
     limits without new plan activities, and the scenario's total does not change.
   - (b) A change epic first, so the planner makes `spec` and `tasks` activities and the contract names them. Exact,
     and it delays S08 by a change epic's Shape steps. **Chosen by the owner (2026-12-30).** Done: the plan now has
     `.spec`, `.tasks` and `.T<k>.checks` activities, and the contract's table gives each unit its budget (R6).
4. **One `implement` session, or one per task.** TC-46 says "one commit per unit". A `Task` trailer names one task
   (`spec-link.sh:250` reads the first), and `yad build done` needs every task of the lane shipped.
   - (a) One session and one commit per task, all under the unit `…/implement` (and `…/checks` after each). The
     unit is done when its last task is. TC-46's "one commit per unit" is read as "one commit per session". A
     session whose usage is unread counts the whole unit's budget, as the contract says. **Recommended.**
   - (b) One session for all tasks and one commit. Its commit carries one task, so the others never ship.
5. **The branch.** `runOpenPr` refuses a branch that does not carry exactly one task id.
   - (a) `autopilot/<run-id>/<story-id>-T01`. **Recommended.** It names the run and carries one task id, and a
     second run makes a new branch.
   - (b) `feat/<story-id>-T01-autopilot`. Matches the project's names, and a second run of the story reuses it.
6. **A lane already started by hand.**
   - (a) Leave it out of the run, with a warning at the start. **Recommended.** The runner never takes over work a
     person started.
   - (b) Continue it from its current step. It mixes a person's work and the runner's in one lane.
7. **Stops with no fixed reason word.** The contract's `reason` words are `reviewer-unavailable`,
   `usage-unreadable`, `log-unreadable`, `session-alive`, `head-moved`.
   - (a) The stop file, a lock part off, the plan changed, a worktree not clean, a commit not signed, and the
     assistant's usage limit are S8 (preconditions), with no `reason` and a plain trigger. **Recommended.** No
     contract change.
   - (b) A change epic to add reason words.
8. **What a session's result means.**
   - (a) As R25: `stopped` and `rate-limited` stop the run; `error`, `timeout`, `max-turns` and `max-budget` halt
     the lane, which tries once more. **Recommended.** A limit hit once may be bad luck; twice is S7.
   - (b) Every result but `ok` stops the run. Safer, with many more stops.
9. **How the Product path reaches the guard.**
   - (a) A `--product <path>` word in the hook command, which S10 checks, and the guard refuses a run call when it
     differs from the workspace file's Product. **Recommended.**
   - (b) An environment variable. S10 would have to read the environment as well as the settings.
10. **The commit size.** `runCommit` refuses more than 3 files unless `force`, and this project's own tasks often
    touch 4 or 5.
    - (a) `force` when every staged path is one the task declares; a path it does not declare halts the step.
      **Recommended.** The scope check stays, without stopping a declared 5-file task.
    - (b) No `force`: any change over 3 files halts, twice, then S7.
11. **The prompts.**
    - (a) Fixed files under `cli/auto/prompts/` (an S5 path), read from the runner's install, filled with ids and
      paths; the session reads the story itself. **Recommended.** No text from an issue or the platform enters a
      prompt.
    - (b) The story's text pasted into the prompt.
12. **`--merge` in this story.**
    - (a) Accepted, and the rows `merge-evidence` and `server-checks` fail with "this comes with S11", so a
      `--merge` run is always refused. **Recommended.** The rows exist, and fail closed.
    - (b) Refuse `--merge` as an unknown option. Then S11 changes the command again.
13. **A later story in the same epic and repo.** Its worktree starts at the default branch, without the earlier
    story's unmerged PR.
    - (a) Held for the run, until the owner merges the earlier PR and runs again. **Recommended.** It never builds
      on code that is not merged. The cost: one run builds at most one story per epic and repo, so a goal of one
      epic in one repo (such as an engine goal) needs one run per story.
    - (b) Its branch starts from the earlier story's branch, and its PR is based on it. Stacked PRs: more for the
      owner to merge in order, and a base that is not the default branch (M2 in S11).
14. **The runner's git.** A session can run repo code it edited, and that code can write the worktree's git
    settings and hooks. Several git settings run a program or rewrite a URL even under `-c` flags.
    - (a) R15–R18: two places. Sessions and checks use the session worktree, where git only ever runs with no
      credential. The runner commits, signs and pushes only in a runner clone that no session touches, and the
      change crosses as a patch. The git watch tells the owner when a session changed the shared git settings of
      their own checkout. **Recommended.** Nothing a session writes runs under the owner's login, without relying on
      a list of settings to switch off. It cannot fully shut out a process of the same user: it keeps the runner
      clone's path unknown to the session, and sees any change to it.
    - (b) One place, with `-c` flags that switch off hooks, fsmonitor and the repo's credential helper. Shorter, and
      it must list every dangerous setting: the second review found several that `-c` cannot undo.
    - (c) Run git as it is. Simplest, and a session could get code run under the owner's login.
15. **The actor's `effort` and `session`** when they are not known. `actorBlock` needs text for a writer.
    - (a) `effort: "default"` (no `--effort` is passed), and `session: "none"` when the session ended before its
      `init` line. **Recommended.**
    - (b) Pass an effort from the policy. The policies name none today.
16. **A halted session's edits.**
    - (a) The worktree is put back to the last commit before the retry, and the retry has the same limits.
      **Recommended.** The retry starts from a known tree.
    - (b) The retry continues from the leftover edits. Cheaper, and S10's "after" check is then about a tree no
      commit holds.
17. **Opening the PR.** `runOpenPr` pushes by itself and, with `via: "auto"`, refuses unless the `open-pr` dial is
    `auto`.
    - (a) A runner path: no push (the runner pushed the exact SHA), no dial check, quiet. Starting `yad auto run`
      (human-only, behind the three-part lock) is the owner's approval to open the lane's PR. **Recommended.**
    - (b) Require the `open-pr` dial to be `auto`, checked at the start, and refuse the run otherwise.
18. **The `autopilot` label.** `gh pr create --label` fails when the label does not exist.
    - (a) The runner creates it on each code repo at the start when it is missing. **Recommended.** A label is not a
      repository setting.
    - (b) Refuse the run, with the step for the owner to create it.
19. **A scenario chosen with k > 1 — a second contract reading.** The run is k = 1, and the contract's ceiling is
    2× the plan, whose time assumes k agents at once.
    - (a) Run it with k = 1, and take the planned time as the sum of the units' `timeMin` (R6), so W2 and S6 measure
      the serial run. Recorded in `link.md` as a reading, like decision 3. **Recommended.**
    - (b) Refuse a scenario whose k is not 1. Most named picks have k > 1, so most choices could not run.
    - **The owner chose (2026-12-30)** to settle this in the same change epic as decision 3: the contract and the
      planner say what a run with one agent at a time is measured against. Done: W2 and the time side of S6
      measure the run's agent minutes against `workTimeMin`, the same for every k (R41).
20. **The stop text before S09.** Section 6 lists `yad auto resume`, which comes with S09.
    - (a) Print section 6 as designed, plus one dim line saying `resume` comes with the next release.
      **Recommended.**
    - (b) Leave the choices out until S09.
21. **A signal to the runner.**
    - (a) End the session, write nothing, leave the run lock (now dead), exit 129/130/143. **Recommended.** AD8 says
      only `resume` clears a dead run's lock, and S09 reads the log from there.
    - (b) Write a `stop` record and release the lock. A signal is not a stop rule, and S09 would not know the run
      was cut.
22. **Checks for T01** (Fable review, 2027-01-02). The plan budgets a `.checks` for every planned task, T1
    included, and the `checks` share is the budget ÷ all planned tasks. The runner runs checks only after each
    `implement` session, so T01's commits (the spec and the tasks) get no checks run, and one share is never used.
    - (a) Run `checks` once after the `tasks` commit, as T01's, with one share's time limit. **Recommended.** It
      matches the plan, and a broken spec or tasks block (spec-link, the light-spec tasks block) is caught before
      any code session is paid for. A failure halts, then the `tasks` session runs again with the FAIL lines.
    - (b) No checks for T01; its share stays unused. One run fewer, and a broken spec is found only by the first
      `implement` commit's checks.
    - **Owner's answer (2027-01-02): (a).**
23. **The patch is applied to the index** (T13 review, 2027-01-02). `git apply --index` writes the files, and git
    then runs any filter the attributes name, with the owner's login in the environment, before the path rules run.
    The review proved it with a filter from the owner's global config.
    - (a) `git apply --cached`: the index only, no file written, no filter run. The commit is made from the index;
      the clone's files stay at the base. **Recommended.**
    - (b) Keep `--index` and switch attributes off for each call with the login. It does not cover the global
      attributes file, and it needs a recent git.
    - **Owner's answer (2027-01-02): (a).**

### Mismatches found between the inputs

- TC-46 says "one commit per unit". Owner decision 4 makes one commit per `implement` session.
- TC-107 says the `tasks` step "writes 5 tasks" and has "5 `implement` sessions". T01 is the spec task here (R32),
  so the case is read as 5 tasks after T01 (T02 to T06): 5 `implement` sessions and 5 `checks` runs. T16's fake
  writes T01 to T06.
- The plan gives each planned task a `.checks` activity, T1 included; Owner decision 22 (a) runs it once after the
  `tasks` commit.
- The contract's units include `review` and `merge`. Owner decision 2 counts five per lane in this story.
- The architecture's flow 2 opens the PR "after the last Build step of a lane". Here it opens after the lane's last
  `checks`; `engineer-review` stays a person's step.
- The contract's unit budget sentence, and its ceiling for a scenario planned with k > 1: both settled by
  `EP-autopilot-run-budgets` (Owner decisions 3 and 19).

### The change epic, done

`EP-autopilot-run-budgets` changed the contract's unit budget, shares, ceiling and what W1, W2 and S6 measure
against, and its story S01 built the planner's side: `.spec`, `.tasks` and `.T<k>.checks` activities, `workTimeMin`,
the hard stop from it, `unitBudget`, and the `decision` row's checks on `workTimeMin` and `budgets`. What it hands
to this story ("Not here" of its S01) is in R6, R7, R27, R34 and R41, and in TC-107, TC-107a and TC-108.

Its reviews found these, and this spec takes them as follows:

- **Reading 1 — one unit id.** `unitBudget` answers the same budget for `<story>/<repo>/<step>` and
  `<story>@<repo>/<repo>/<step>`. The runner uses only the first (R6).
- **Reading 2 — a null budget stops.** Budgets whose keys match no activity of a lane pass the `decision` row
  (it checks only the shape and the sums), and then every unit of that lane is null. R6 stops the run on it before
  the unit starts, so it fails closed.
- **Reading 3 — only Autopilot scenarios** reach `unitBudget` (R6).

## Not in this story

- **The Shape activities' budgets.** On the Full track, the plan's Shape entries (`.epic`, `.epic-review`,
  `.stories`, `.stories-review` of each epic) belong to no unit, so nothing would limit them. This story runs
  `scope: "build"` only (TC-51), so none is reached; the story that adds Full mode must give them units.
- **The two counting gaps with `review` records** (S10). One `review` record closes every earlier `session` of its
  unit, so a lost earlier session is not counted; and a unit with both a `step` and a `review` record is counted
  twice. No unit here writes a `review` record (R2, R24), so neither is reached; S10 must settle both in the
  contract's wording first.
- **The same gap with `step` records** (S09). `runTotals` closes a lost `session` when any later `step` of the
  same unit exists. An `implement` unit has several sessions, so after a crash and a `resume`, the next session's
  `step` would hide the lost one's cost. Not reached here: a signal leaves the lock (R46), and R1 leaves a started
  lane out of a new run. S09 must settle it with `resume`.
- **`resume` runs the `decision` checks again** (S09, owner's yes of 2027-01-01): `checkUsage` does not check the
  plan's version, so after a `resume` record sets a new ceiling, an old plan would be measured only against it.
- **W2 with `workTimeMin` 0** records `planned: 0` and reads "of 0 min planned". Only a hand-edited plan gives 0;
  S6 stops it in the same check. A later fix may say the planned time cannot be read.
- **The plan's ceiling input.** S6 fires at `CEILING_PERMILLE` (2×), not the plan's `ceilingPermille` input; the
  owner chose to keep the fixed 2× (2027-01-01). The start line prints the 2× the run enforces.
- `yad auto resume`, taking over a dead run lock, `--skip` and `--end` (S09).
- The Codex review, the review comment, `outcome` and the evidence (S10).
- Merges and the merge conditions (S11).
- The host sockets of S07 decision 41.
- More than one agent at a time (k > 1).

## Plan

- **Wave 1** (each task owns its files): T02 (the test entry file), T03 (`units.mjs`), T04 (`run-text.mjs`), T05
  (`zdotDir` required, `prepareWriter`), T06 (the Product path and `RUN_TOOLS`), T08 (stops and the end notice),
  T09 (the PR runner path, label and marker), T11 (the prompts), T12 (quiet commit and Build records), T13
  (`run-git.mjs`).
- **Wave 2**: T07 (the tools offered; after T05 and T06) and T10 (the `--merge` rows; after T06), then T14
  (`run-unit.mjs`), then T15 (`run.mjs` and the command), then T16 (the end-to-end tests).
- **T17** (the messaging socket) runs with the real tools, on the owner's yes to its spend, after T05 and T06.
- Security code (`run-git.mjs`, `run-unit.mjs`, `run.mjs`, and the guard change in T06) gets a second review.
- Every file under `cli/test-auto-run/` reads, writes and deletes only through the `cli/lib.mjs` helpers
  (`readPlainFile`, `writeFileAtomic`, `rmTree`), because the scans of `cli/test.mjs` read it.

## Test cases covered

| Case | Requirement | Task |
|---|---|---|
| TC-46 | R2, R3, R19–R44: a two-story goal (two epics) with fake sessions runs to `finished`, one runner commit per session with both trailers, two PRs with the label and marker, records in order, nothing merged | T16 |
| TC-47 | R33, R43: a session that removes a test case stops with S12, the section 6 text and choices (plus Owner decision 20's dim line), the lock released | T16 |
| TC-48 | R23: a session that commits by itself stops with S8 `head-moved` | T16 |
| TC-49 | R19: `plan.json` changed between two units stops before the next unit | T16 |
| TC-50 | R28, R34: a check that fails twice in one lane halts once, then stops with S7 | T16 |
| TC-51 | R37: `scope: "full"` refuses with `YAD-AUTO-SCOPE` and the text | T15 |
| TC-52 | R25, R43: `yad auto stop` mid-unit ends the session, writes the stop, exits `stopped` | T16 |
| TC-53 | R10: TC-46's output matches sections 3, 4 and 8, its `--json` the contract | T04, T16 |
| TC-54 | R1–R5: three stories, two in one repo: order, the dependency, holding | T03 |
| TC-107 | R6, R7: the crafted plan of TC-104 at 2×, a `tasks` step that writes 5 tasks: each `implement` session {$1.00, 350 min}, each `checks` run 20 min, the `spec` session {$0.40, 80 min} | T03 (the numbers), T16 |
| TC-107a | R6: a `tasks` budget of 0 minutes; a lane not in the plan: each stops with S8 `usage-unreadable` before its session, with section 6's `what:` text | T03, T16 |
| TC-108 | R10, R34, R41: a run past `workTimeMin`, one at 2× it, one with a `checks` run past its limit: the start ceiling, W2, S6's `what:` and `so far:`, the end lines read "agent work", and the checks lines read as section 4 | T04, T16 |

## Tasks

<!-- yad:tasks -->
## T01 — the spec
**Files:**
- `specs/EP-autopilot-run-S08/spec.md`
- `specs/EP-autopilot-run-S08/link.md`

**Covers:** none (the spec every later task links to).

**Done when:** both files are on `main`, `link.md` names the contract hash of `EP-autopilot-run-budgets`, and
`spec-link` passes on a later commit of this story. No code. This task merges before any other branch is
opened.

## T02 — the test entry file
**Files:**
- `cli/test-auto-run.mjs` (new)
- `package.json`

**Covers:** none (the place every later test goes).

**Done when:** `cli/test-auto-run.mjs` imports every `.mjs` file in `cli/test-auto-run/` by name, sorted, as
`cli/test-auto-session.mjs` does, and passes with the folder empty or missing. It is listed in both the `test` and
`coverage` scripts, and `coverage` excludes `cli/test-auto-run/**`. The full suite passes.

## T03 — `units.mjs`
**Files:**
- `cli/auto/units.mjs` (new)
- `cli/test-auto-run/units.mjs` (new)

**Covers:** R1–R9, TC-54, and the numbers of TC-107 and TC-107a.

**Done when:** the lanes, the order, the dependency and holding, `heldBy`, `budgetOf` (R6, through `unitBudget`),
each session's limits and each checks run's time limit (R7), the run id and the model of each unit are pure
functions with tests: three stories with two in one repo; TC-104's crafted plan giving TC-107's limits; a `tasks`
time of 0, a lane not in the plan, and an `implement` share that `sessionLimits` refuses, and a `checks` share whose time is below 1 minute, each
refused (a `checks` share's cost of 0 is not; the stop itself is T14's); a
two-repo story read by the story id; a lane already started; and a policy's tiers.

## T04 — the terminal text
**Files:**
- `cli/auto/run-text.mjs` (new)
- `cli/test-auto-run/text.mjs` (new)

**Covers:** R10, TC-53 (the text), TC-108 (the text).

**Done when:** each block of R10 gives the ui-design's lines word for word for its examples, with and without
colour, every line at most 100 columns, and `runAnswer` gives the contract's fields in order. This includes the
`checks` start line with `limit 20 min`, the `timed out at 20 min · halted (1 of 2 in this lane)` line, and "agent
work" in sections 3, 5, 6 and 8.

## T05 — `zdotDir` required, and preparing before the start
**Files:**
- `cli/auto/session-env.mjs`
- `cli/auto/session.mjs`
- `cli/test-auto-session/env.mjs`
- `cli/test-auto-session/prepare.mjs` (new)

**Covers:** R11, R14, and the `MESSAGING_SOCKET` constant of R45 (`"unchecked"`).

**Done when:** `cleanEnv` refuses a missing `zdotDir` and every existing caller and test passes its own folder;
`prepareWriter` gives settings, environment and version that `startWriter` then uses unchanged (a test compares
them).

## T06 — the Product path reaches the guard, and `RUN_TOOLS`
**Files:**
- `cli/auto/session-args.mjs`, `cli/auto/integrity.mjs`, `cli/auto/preflight.mjs`
- `cli/hook.mjs`, `bin/yad.mjs` (the `hook` words)
- `cli/test-auto-session/args.mjs`, `cli/test-auto-integrity.mjs`, `cli/test-auto-run-guard.mjs`

**Covers:** R12, and the `RUN_TOOLS` export of R13.

**Done when:** the hook command carries `--product`; S10 and the preflight accept only that form; inside a run the
guard refuses every call when the given Product is missing, unreadable, or not the workspace file's; `RUN_TOOLS`
is exported and the guard uses it. Second review. (T10 also edits `preflight.mjs`: T10 waits for T06's merge.)

## T07 — the tools offered
**Files:**
- `cli/auto/session-stream.mjs`
- `cli/auto/session.mjs`
- `cli/test-auto-session/tools.mjs` (new)

**Covers:** R13.

**Done when:** an `init` line naming any tool not in `RUN_TOOLS`, or in `DISALLOWED_TOOLS`, ends the session with
`stopBy: "tools"` and `result: "error"`; one naming only allowed tools runs on. Wave 2, after T05 and T06.

## T08 — the stop's unit and reason, and the end notice
**Files:**
- `cli/auto/notify.mjs`
- `cli/test-auto-stop.mjs`

**Covers:** R27 (`checkUsage`'s stops), R43, R44 (the notices).

**Done when:** `fireStop` and `checkUsage` write `unit` and the `reason` word when they have one; `checkUsage`
still measures against the scenario's total cost and `workTimeMin`; `notify` sends the end notice of section 9 to
the terminal and the macOS notification, with no `notice` record.

## T09 — the PR runner path, the label and the marker
**Files:**
- `cli/openpr.mjs`, `cli/platform.mjs`
- `cli/auto/actor.mjs`
- `cli/test-auto-actor.mjs`

**Covers:** R36, R38 (the label read and create).

**Done when:** `runOpenPr` has a runner path (no push, no dial check, quiet, `labels`); `labelState` and
`createLabel` read and make a label; `markerComment(actor)` builds the marker that `prActor` reads back (a
round-trip test).

## T10 — the `--merge` rows
**Files:**
- `cli/auto/preflight.mjs`
- `cli/auto/stops.mjs`
- `cli/test-auto-run/preflight.mjs` (new)

**Covers:** R40, Owner decision 12.

**Done when:** with `merge: true`, the preflight checks 13 rows and the last two fail with the S11 step; without it,
nothing changes. Wave 2: built after T06 merges.

## T11 — the prompts
**Files:**
- `cli/auto/prompts/spec.md`, `cli/auto/prompts/tasks.md`, `cli/auto/prompts/implement.md` (new)
- `cli/auto/run-prompt.mjs` (new)
- `cli/test-auto-run/prompt.mjs` (new)

**Covers:** R31, R32.

**Done when:** `promptFor(step, facts)` reads the prompt files from its own module's folder and fills them from ids
and paths only, refusing a value with a newline or a control character; the retry's `FAIL` lines are cut,
cleaned and marked as output; `subjectFor` gives R32's subjects. The prompt files are S5 paths (a test reads
`pathRules`).

## T12 — quiet commit and Build records
**Files:**
- `cli/commit.mjs`
- `cli/build.mjs`
- `cli/test-auto-run/quiet.mjs` (new)

**Covers:** R29, R35.

**Done when:** `runCommit` takes `quiet` and answers `{committed, commit, reason}` on every path (and sets no
`process.exitCode` when quiet); `buildStart`, `buildStep` and `buildTrust` take `quiet`, and `buildStep` takes `pin: false`; `autoOpenCheck` takes
`dial: false` (R36). Without `quiet`, nothing the CLI prints or exits with changes.

## T13 — the runner's own git
**Files:**
- `cli/auto/run-git.mjs` (new)
- `cli/test-auto-run/git.mjs` (new)

**Covers:** R15–R18.

**Done when:** these are tested on temp repos:
- `cleanGit` runs git in the session worktree with the credential-free environment (a test repo whose hook, fsmonitor
  and `credential.helper` settings write a file and print the environment shows no login variable reaches them);
- `runnerClone` clones a repo from a URL into a 0700 folder, and its config holds only what `git clone` writes;
- `patchOf` builds the patch with a temporary index, `--no-ext-diff --no-textconv`, and the worktree's index unchanged;
  `applyPatch` applies to the index only (`--cached`), a filter from the owner's global config never runs during it
  or its undo, and it refuses a patch with a `.git` path;
- `gitWatch` finds a change to `config`, `config.worktree`, an included file, a hook, `info/attributes` and a tracked
  hook folder, reading files only;
- `applyPatch` refuses `.gitmodules`, a submodule entry and a `filter=` line unless declared, reading the list from
  the clone after the apply and undoing it on a hit; `takeCommit` fetches the branch from the clone into the worktree
  and checks the SHA;
- the runner clone's folder has a random name, and `gitWatch` sees a change to its hooks or config;
- `pushExact` pushes one SHA to a URL over https with the owner's normal credential helper (a local https test
  server, or a `file://` URL plus a helper-call check).

Second review.

## T14 — one unit
**Files:**
- `cli/auto/run-unit.mjs` (new)
- `cli/test-auto-run/unit.mjs` (new)

**Covers:** R19–R36 (with S10's credential-free `runner` and `env`, R21), the stops of R6 and the limits of R7.

**Done when:** each step of a unit is tested with fakes: the checks before, the worktree check, S10 before and
after, the common dir watch, `head-moved`, each session result, a halt and its reset and retry, no change, a scope
overrun, each diff-rule hit, the checks and their time limit, a null budget or share and a `spec` or `tasks` time
of 0 stopping with S8 `usage-unreadable` before the session, each session's limits from R7, the Build records with
the actor, T01's one checks run after the `tasks` commit (Owner decision 22), and the PR with its lane record
(`autoOpenCheck` with `dial: false`, then `recordAutoOpen`). Second review.

## T15 — the run and the command
**Files:**
- `cli/auto/run.mjs` (new)
- `cli/auto.mjs`, `bin/yad.mjs`, `cli/argv-flags.mjs`
- `cli/test-auto-run/run.mjs` (new)

**Covers:** R37–R46, TC-51.

**Done when:** `yad auto run` is wired behind the lock, hidden, awaited; the refusals, the label, the socket value,
the preflight, the start (with its ceiling: the multiple × the total cost and × `workTimeMin`), the loop, a stop, the end and the signals are tested with fakes; `scope: "full"` refuses
with the text. Second review.

## T16 — the end-to-end tests
**Files:**
- `cli/test-auto-run/e2e.mjs` (new)

**Covers:** TC-46 to TC-50, TC-52, TC-53, TC-107, TC-107a, TC-108.

**Done when:** each case runs the real runner on a temp Product and code repo with a fake `claude` on `PATH`, a fake
platform, a local bare repo as the code repo's URL (so the runner clone and the push are real), and an injected
`MESSAGING_SOCKET`, and checks what the case says. Timed waits allow for slow CI.

## T17 — the messaging socket, with the real tools
**Files:**
- `cli/auto/session-env.mjs`, `cli/auto/integrity.mjs`
- `specs/EP-autopilot-run-S08/spec.md`

**Covers:** R45, S07 decision 51.

**Done when:** a real writer session (Claude Code, the version in `tested-versions.json`, under $0.50 in all) runs
these probes, each recorded with its answer:
1. Who can connect to `/tmp/cc-socks/<pid>.sock`: its owner, mode and folder.
2. Whether a message sent to it from the session's Bash tool reaches the session as a user turn.
3. Whether a control request through it (a permission mode change, a settings change, adding a tool server) is
   accepted.
4. Whether a tool call started that way still passes the runner's hook (a refused `git push` stays refused).
5. Whether a message can keep the session going past its turn or money limit.
6. Whether another local user or process can connect, or send, without the token.
7. Whether a documented setting turns the socket off, and S10 can check it.

`MESSAGING_SOCKET` is then set to `closed` (with that setting, and S10's check), `harmless` (2–4 show nothing
passes the guard and 5–6 show no way past the limits or the token), or `open` (the runner stays refused), and the
record, with the Claude Code version, is added to this spec.
<!-- /yad:tasks -->
