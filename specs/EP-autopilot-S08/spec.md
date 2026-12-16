# Spec — EP-autopilot-S08: stop rules, warnings, the ceiling, the preflight and notices

## Problem

S01 built the lock and S07 the stop switch, but nothing yet says when Autopilot must stop on its own. The
owner's control table (analysis Options §6) names nine stops, three warnings and two summaries. They must be
written once, in one table that every caller reads, and each must be proven by a test. A run must also refuse
to start on an unsafe setup, and every stop or warning must reach the owner with no code or issue text in it.

## Requirements

- **R1. The rule table.** `cli/auto/stops.mjs` is pure: it imports nothing. It exports `RULES`, a frozen list of
  14 rules, in this order: S1–S9, W1–W3, Σ1–Σ2. Each rule is `{ id, kind, kinds, name, effect, test }`:
  - `id`: the contract's fixed id. There are no other ids.
  - `kind`: one of `command`, `path`, `usage`, `precondition`. `kinds` lists every kind the rule judges (only S4
    has two: `command` and `path`). `kind` is `kinds[0]`.
  - `name`: the short rule name a notice shows (for example `history rewrite`).
  - `effect`: `stop` (S1–S9), `warning` (W1–W3) or `summary` (Σ1, Σ2).
  - `test(input)`: pure. `input.kind` names what is judged. It answers `null` (not fired) or `{ trigger }`, a short
    plain reason. A rule answers `null` for a kind it does not judge.
  - Helpers: `ruleById(id)`, `RULE_IDS`, `CHECK_IDS` (the W and S ids `status` lists), and one evaluator per kind:
    `commandStops(view, ctx)`, `pathRules(input)`, `usageRules(input)` and `preconditionRule(facts)`. Each answers
    the fired rules as `[{ id, rule, trigger }]`, in table order.
- **R2. Command rules** (`kind: command`). The guard hands in a view of one command part:
  `{ words, git, yad, forcePush }` (`words` past the env prefix, `git` the git arguments past git's own options or
  null, `yad` the yad arguments or null, `forcePush` from the guard's own parser). The context is
  `{ repo, branch, pushed, defaultBranch }`, worked out by the hook.
  - **S1 history rewrite:** a force push (`forcePush`), `git push --delete`/`-d`, a push of `:<branch>`,
    `git filter-branch`, `git filter-repo`, `git reset --hard`, `git rebase` (not `--abort`, `--continue`, `--skip`,
    `--quit`) on a branch that is pushed or whose state is not known, and `gh api` with `DELETE` on a `git/refs`
    path. Local-only acts (`git branch -D`, `git update-ref -d`) are out of scope: they lose nothing pushed.
  - **S2 release boundary:** the deploy branches are constants: `engine` → `release`, `next`; `yadflow-site` →
    `main`. In those repos: a `git push` whose refspec (or its `:dst` part) is a deploy branch, a `git push` with no
    refspec while on a deploy branch, a `git merge` while on one, and a `gh pr merge` / `glab mr merge` in a repo
    whose deploy branches hold its default branch (every merge of `yadflow-site` lands on `main`). A
    `gh pr create`/`glab mr create` with a deploy branch as `--base`/`--target-branch` fires too. `HEAD` and `@` in a
    refspec mean the current branch. A command aimed at another repo (`git -C`, `--git-dir`, `gh … --repo`/`-R`), or
    a repo the hook could not name, is judged against every repo's deploy branches (the safe side). Out of scope (a
    guard reads text): a `cd <other repo> && …` earlier on the line.
  - **S3 production data:** `wrangler d1 … --remote` (through `npx`, `pnpm dlx`, `bunx` or `yarn dlx` too), and
    `wrangler d1 migrations apply --remote`.
  - **S4 security, privacy, money (command half):** a command word that names a secret file (last path part
    `.env` or `.env.*`, `*.pem`, `*.key`, or starting `secrets`), `gh auth`, `glab auth`, `npm login`/`adduser`,
    `gh secret`, `glab variable`, and `gh api` on a `/protection` or `/rulesets` path.
  - **S9 hotfix or gate skip:** `yad skip`, and `yad epic new … --type hotfix` (or `--type=hotfix`).
- **R3. Path rules** (`kind: path`). Input `{ paths, tags, declared, contractChange }`: `paths` are the changed
  paths, repo-relative in `/` form; `tags` maps a path to its risk tags (the caller reads them from the PR risk block
  or the step's tags: see open point 1); `declared` is a task's declared file list or undefined.
  - **S5 self-change:** `.github/workflows/**`, `checks/**`, `hooks/**`, `cli/agent-guard.mjs`,
    `cli/agent-guard-worker.mjs`, `cli/agent-rules.mjs`, `cli/auto.mjs`, `cli/auto/**`, `.claude/settings.json`,
    and `CODEOWNERS` wherever it is.
  - **S4 (path half):** a secret file (as R2), or a path tagged `auth`, `payments` or `pii`.
  - **Σ1 scope change:** a path outside `declared` (only when `declared` is given).
  - **Σ2 design change:** `contractChange: true`, or a changed `epics/*/contract.md` or `epics/*/architecture.md`.
  - A plain `cli/foo.mjs` change fires nothing.
- **R4. Usage rules** (`kind: usage`). Input `{ measured: { costMicroUsd, timeMin, fiveHourPermille, weekPermille },
  planned: { costMicroUsd, timeMin }, halts }`, all whole numbers; a value that is not a whole number is not judged.
  - **W1:** measured cost ≥ 1× the planned cost. **W2:** time ≥ 1× the planned time.
  - **W3:** a plan window (5-hour or week) used ≥ 800‰.
  - **S6 hard ceiling:** cost ≥ 2× the planned cost, or time ≥ 2× the planned time (the owner's number,
    `CEILING_PERMILLE = 2000`). Compared as `measured × 1000 ≥ planned × 2000`, with no division. The scenario's
    own `hardStopAt` is not read: it is the same 2× today, and the owner's number is the rule.
  - **S7 unresolvable halt:** a lane in `halts` (lane → count) with 2 or more.
  - `runTotals(records)` (pure) gives the measured cost and time from a run log: the sum of the `step` records'
    `usage.costMicroUsd` and `elapsedMin` (the provisional shape, read defensively), and `halts` from the `step`
    records with `halted: true`, by `<story>/<step>`.
- **R5. The precondition rule** (`kind: precondition`). **S8** takes the preflight's facts and fires on each
  failed condition: `checks-required`, `main-protected`, `no-p0`, `not-stopped`, `lock-on`. `PRECONDITIONS` lists
  them in that order.
- **R6. The run-log append.** `cli/auto/record.mjs` gains `appendRunLog(root, goalId, record, { now })`: it adds
  `t` (UTC ISO time from `now`) and `goalId`, checks the record against the contract, and appends one JSON line
  through `writeAutopilotFile` (atomic, no linked folder followed). Accepted types: `warning` (`rule` W1–W3,
  `measured`, `planned`), `stop` (`id`, `rule` S1–S9, `run?`, `step?`, `trigger`, `costSoFar`, `timeSoFar`) and
  `notice` (`channel` `terminal`|`log`|`desktop`, `ref`). Anything else, a `summary` record included, is refused:
  the runner writes summaries in the next epic (D10). `nextStopId(records)` → `stop-<n>`, one more than the stops
  already in the log.
- **R7. Notices.** `cli/auto/notify.mjs` `notify(root, goalId, ref, { rule, numbers, stopped, platform, desktop,
  out, now })`:
  - The text is built only from the rule's id and table name, the goal id and run id (checked forms only), whole
    numbers, and the command `yad auto status <goal-id>`. Never from the trigger, a diff or an issue.
  - It is written to the terminal (stderr), appended as a `notice` record per channel, and, on `darwin` only,
    sent with `osascript` as argv. The desktop runner has **no real default**: with none given nothing is sent.
    Only the hook passes the real one.
  - While stopped (`autopilotStopped`), nothing is sent, except a notice whose record is a stop.
  - A warning notice's `ref` is its rule id (a warning record has no id).
- **R8. Firing.** `fireStop(root, goalId, { rule, trigger, run, step, … })` appends the `stop` record (with the run
  log's totals as `costSoFar` and `timeSoFar`) and sends its notice. `checkUsage(root, goalId, { readings, home, run, … })`
  reads the run log, the plan and the chosen scenario (`decision.json`), and the newest sampler reading (`readings`, default
  the sampler file under `home`); it writes
  a `warning` for W1–W3 and a `stop` for S6/S7, each only once per goal, and notices them. No command calls it in
  this epic (the runner will, after each step).
- **R9. The preflight.** `cli/auto/preflight.mjs` `preflight(root, { ci, p0, env, home })` and `readP0(root, { build })` → `{ ok: true, failed: [] }`
  or `{ ok: false, code: 'YAD-AUTO-PREFLIGHT', message, hint, failed }`. `failed` is
  `[{ condition, repo?, message, url?, steps }]`, its `url` and `steps` copied word for word from the `yad ci check`
  row (`ciCheck`). The conditions: each code repo's `required-checks` row `ok`; the Product's `protected` and
  `force-push` rows `ok`; no open `engine` P0 bug (an unread engine tracker fails too); the stop switch off
  (`stopState`); every lock part on. A row that is `unknown` or missing fails. `ci` and `p0` are injectable; the
  defaults are `ciCheck(root)` and `buildIssues(root)` (open items of repo `engine`, priority `P0`, type `bug`; a partial read counts as not read). Its
  caller is `yad auto run`, in the next epic: no command calls it here.
- **R10. The guard, inside a run.** `cli/agent-guard.mjs` gains `setGuardRun(ctx)` (beside `setGuardInRun`, which
  is unchanged) and `commandView(part)`. With a run context set, `partVerdict` runs `commandStops` first, before the
  classic refusals, and refuses a fired rule with a message naming it; the verdict carries
  `stop: { rule, trigger }`. A redirect into a secret file in a run fires S4 too. With no run context, no command
  rule applies (D3): a classic session in a locked project gives the same verdict as before.
- **R11. The run log is yad's** (always, lock on or off): the guard refuses a shell write of
  `autopilot/<goal-id>/run-log.jsonl` (a writer naming it, a redirect into it, `>>` too, a one-liner naming it), as
  S05 does for `decision.json`; the file-edit hook (`autopilotRunLogEditVerdict`, run after `autopilotEditVerdict`) refuses an agent's edit of it,
  by name and by where a link lands. Reads pass.
- **R12. The hook.** `cli/hook.mjs` gains `guardRunContext(root, cwd, env, home)`: null outside a run (the S07
  `inRun` test); else `{ goalId, runId, product, repo, branch, pushed, defaultBranch }` from the marker
  (`<goal-id>/<run-id>`, each checked; a bad marker still applies the rules but writes nothing), the repos registry
  (by path, then by `origin` URL) and git. The worker gets it (`agent-guard-worker.mjs`). When the verdict carries a
  stop and the goal is known, the hook calls `recordGuardStop(stop, ctx, { desktop, out })` once: it runs `fireStop`
  with `notify.mjs` `desktopRunner` (osascript, the text as an argument) inside a try/catch, so the command is
  refused either way. `judgeInWorker` takes `run` (the context) beside `inRun`.
- **R13. `status` reads the table.** `runStatus` lists the `warning` and `stop` records' rules that are in
  `CHECK_IDS`, instead of its own pattern. It never appends.
- **R14. Classic is unchanged.** No help, AGENTS.md block, allow list or guide changes; no new command; the new
  code is reached only through `yad auto` modules, the hook in a run, and the run-log guard.

## Review round 1 (2026-12-16)

- **R15. Owner decision (2026-12-16): S4 triggers are masked.** For S4, the run-log `trigger` holds only the program
  names and `… [masked]` (`gh secret set … [masked]`; a path list becomes `<n> path(s) … [masked]`), never an
  argument, value or path. `stops.mjs` `maskTrigger`; the guard masks, and `appendRunLog` masks again for any caller.
  The contract note comes in the change epic.
- **R16. Command rules, wider.** S1 also: a `-c remote.*.mirror` push, `git push --prune`, a push word built at run
  time (`$`, a backtick), `git update-ref -d`, `git config remote.*`, and `gh api` on `git/refs` with `DELETE` (any
  case, `-XDELETE` glued) or a write with `force=true`. S2 also: a line that switches branches or changes a git
  setting (`checkout`, `switch`, `config`, `branch -f`) makes the branch unknown, so a push with no refspec, `HEAD`,
  or a merge counts as onto a deploy branch; `--all`/`--branches`, a `*` refspec, `-c push.*`/`-c remote.*`,
  `gh pr edit --base <deploy>`, `gh api …/merges` (base a deploy branch or not given), `…/pulls/<n>/merge`, and a
  write of `git/refs/heads/<deploy>`. S3 reads wrangler through `npx` options (`-p`), `npm exec`, `pnpm`/`yarn`
  directly, a path or a version, past global options (`--env prod`), and `--remote=<true>`. S9 reads the command
  words with the guard's `yadWords` (`view.yadCmd`). S5 adds `cli/hook.mjs`, `.claude/settings.local.json`, and the
  input `autopilotFlagChanged` (the `autopilot` key of .sdlc/product.json).
- **R17. The run log is appended safely.** `appendRunLog` writes one line per write to a file opened with
  `O_APPEND|O_NOFOLLOW` after the no-linked-folder check, inside `withRunLogLock` (an `O_EXCL` lock file beside the
  log; a lock older than 10 s is taken as stale). `fireStop` holds the lock around `nextStopId` and the append.
- **R18. The record files' shell guard, wider (always on):** `dd of=<file>`, a copy or move of a file named
  `run-log.jsonl`/`decision.json` into a goal's folder, and a redirect or writer naming the bare file name on a line
  that `cd`s into a goal's folder.
- **R19. The hook fails closed:** `runContextOrRefusal` — with the marker set, a run context that throws refuses the
  command.
- **R20. The preflight:** no code repo checked fails `checks-required`.

## Review round 2 (2026-12-16)

- **R21. S2 and other work trees.** A line with `-C`, `--git-dir`, `--work-tree`, `GIT_DIR=`, `GIT_WORK_TREE=`,
  `git worktree` or `git symbolic-ref` makes the branch unknown, as R16's `checkout`/`switch` do. A push word built
  at run time (`git push origin "$BRANCH"`) is S2 (not S1), in every repo, with the trigger `push target unknown`;
  the refusal asks for the branch name written out.
- **R22. Masking, tighter (the owner's decision, R15).** `maskTrigger` keeps the program name (the first word that
  is not a setting, by its last path part) and only words from a fixed list of subcommand words (`secret`, `auth`,
  `variable`, `api`, `login`, `logout`, `refresh`, `status`, `token`, `set`, `list`, `delete`, `remove`, `adduser`),
  at most two, then `… [masked]`. `echo sk-… > .env` → `echo … [masked]`; `cp mytoken .env` → `cp … [masked]`.
- **R23. Putting back a record file is a write (always on):** `git checkout [<ref>] [--] <path>` and `git restore
  [--source=<ref>] <path>` of a run log, a decision, or a folder that holds them (`autopilot/`, `autopilot/g-y`); a
  copy or move into `autopilot/g-y/.`; and, on a line that enters `autopilot/` with `cd` or `pushd`, a redirect,
  writer or git restore naming a record file by a relative name. The ref of `git checkout` (its first word without
  `--`) is not read as a path, so a branch called `…/autopilot` passes.
- **R24. The lock, safer.** The lock file is outside the committed folder: `<git common dir>/yad-autopilot-runlog-
  <goal-id>.lock` (or the temp folder for a folder in no git repo). The wait (15 s) is longer than the stale age
  (10 s). A stale lock is renamed away first and put back if it turns out fresh; a holder removes only a lock that
  still holds its own token.

## Open points

1. **S4 and the risk map's tags.** `.sdlc/risk-map` holds levels only (`high`, `medium`, `low`), never topic tags
   ("No names, no roles, no topic tags", cli/riskmap.mjs). So the path rule takes `tags` (path → tags) as input,
   and the caller fills it (the PR risk block or the step's `auth`/`payments` tags, in the runner epic). The map's
   format is not changed.
2. **S2 and S3 lists are constants** in the table (`DEPLOY_BRANCHES`, the `wrangler` forms). Per-repo settings
   (`autopilot.deployBranches`, `prodCommands`) are not in the contract, and `autopilot` in product.json must stay
   the literal `true`, so they are left for a later change.
3. **One kind per rule.** S4 judges commands and paths, so it has `kinds: ['command', 'path']`; S7 is `usage` (it
   reads the run log), Σ1 and Σ2 are `path`.
4. **"The stop's own notice"** is read as: while stopped, a notice for a `stop` record still goes out; warnings
   are held.
5. **The trigger may hold a secret.** Closed by the owner on 2026-12-16: S4 triggers are masked (R15).
7. **Known limits, for the runner epic (not fixed here).** The guard reads text, so the runner must also check the
   result after each act (the diff and the remote refs). Not caught today: a mirror push set through
   `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_*`, `--config-env`, or `git remote add --mirror`; a ref deleted through
   `gh api graphql` (`deleteRef`); `wrangler … -r` (the short flag is not confirmed); writes into `autopilot/`
   through `tar`, `unzip`, `rsync` to a folder, or `node -e`; `git restore .`/`git checkout .`/`git stash` that put
   back the whole tree; and a stale lock taken over in the moment between its rename and its put-back.
6. **Rebase of a pushed branch:** the hook asks git whether the branch has an upstream; when it cannot tell, the
   rebase fires S1 (the safe side).

<!-- yad:tasks -->
## T01 — the spec

**Files:** `specs/EP-autopilot-S08/spec.md`, `specs/EP-autopilot-S08/link.md`

**Done when:** the spec and its link are committed.

## T02 — the rule table

**Files:** `cli/auto/stops.mjs`, `cli/test-auto-stops.mjs`, `package.json`

**Done when:** R1–R5 hold, TC-48, TC-50, TC-51 (the rule half) and TC-56 (the table half) pass, and the test file
runs in `npm test` and the coverage script.

## T03 — the run-log append

**Files:** `cli/auto/record.mjs`, `cli/test-auto-stops.mjs`

**Done when:** R6 holds and its tests pass (TC-56: no `summary` record).

## T04 — notices, stops and the usage check

**Files:** `cli/auto/notify.mjs`, `cli/test-auto-stops.mjs`

**Done when:** R7 and R8 hold and TC-51 (the records) and TC-54 pass.

## T05 — the preflight

**Files:** `cli/auto/preflight.mjs`, `cli/test-auto-stops.mjs`

**Done when:** R9 holds and TC-53 passes.

## T06 — the guard: command rules in a run, and the run log

**Files:** `cli/agent-guard.mjs`, `cli/test-auto-stops.mjs`

**Done when:** R10 and the guard half of R11 hold, and TC-49 (the verdicts) and TC-52 pass.

## T07 — the hook: the run context, the stop record and the edit guard

**Files:** `cli/hook.mjs`, `cli/agent-guard-worker.mjs`, `cli/test-auto-stops.mjs`

**Done when:** R12 and the hook half of R11 hold, and TC-49 (the stop record) and TC-55 pass.

## T08 — `status` reads the table

**Files:** `cli/auto/plan.mjs`, `cli/test-auto-stops.mjs`

**Done when:** R13 holds, TC-51's `status` half passes, and the full suite passes.
## T09 — review follow-ups

**Files:** `cli/auto/stops.mjs`, `cli/auto/preflight.mjs`, `cli/test-auto-stops.mjs`

**Done when:** S2 judges `HEAD`/`@`, a redirected repo and an unknown repo as R2 says, a partial P0 read fails the
preflight, and their tests pass.

## T10 — review: the command rules and the guard

**Files:** `cli/auto/stops.mjs`, `cli/agent-guard.mjs`

**Done when:** R15 (the guard's half), R16 and R18 hold.

## T11 — review: the run log's append and lock

**Files:** `cli/auto/record.mjs`, `cli/auto/notify.mjs`

**Done when:** R15 (the record's half) and R17 hold.

## T12 — review: the hook fails closed, the preflight, and the review's tests

**Files:** `cli/hook.mjs`, `cli/auto/preflight.mjs`, `cli/test-auto-stops.mjs`

**Done when:** R19 and R20 hold, every input the review named is a must-refuse test in a run, TC-52 still passes,
and the full suite passes.

## T13 — review 2: the command rules and the guard

**Files:** `cli/auto/stops.mjs`, `cli/agent-guard.mjs`

**Done when:** R21, R22 and R23 hold.

## T14 — review 2: the lock, and the review's tests

**Files:** `cli/auto/record.mjs`, `cli/test-auto-stops.mjs`, `cli/test.mjs` (the lock's entry in `DIRECT_WRITE_ALLOWED`)

**Done when:** R24 holds, every input of review 2 is a must-refuse test in a run, TC-52 still passes, and the full
suite passes.
<!-- /yad:tasks -->
