# Spec — EP-autopilot-run-S02: the guard inside a run

Story: `EP-autopilot-run-S02` (epic `EP-autopilot-run`), engine repo. Contract: `sha256:4f5c3dc7…`, API ("Refused
inside a run", "The run marker"), Events (rule ids S2, S4, S5). Architecture AD1, AD2, AD5, AD18. Test cases TC-08
to TC-17.

## Problem

The guard is the hook that runs before an agent's tool call and refuses what only the person may do. Inside an
Autopilot run (a session the runner starts, with `YAD_AUTOPILOT_RUN=<goal-id>/<run-id>` in its environment) it
must hold the session to "read and edit files in its worktree" (AD1). Today it does not:

| # | Today | Where |
|---|---|---|
| G1 | The marker set with the lock off, or with the Product or the lock unreadable, counts as **outside** a run, so none of the run rules apply. | `hook.mjs:801-806` (`guardRunFor` → `inRun`) |
| G2 | Only shell commands are judged. Any other tool call (an Edit, a Write, an MCP tool, a subagent) is allowed, and so is a payload that is not JSON. A throw in the hook exits with code 1, which Claude Code reads as "allow". | `runAgentGuardHook`, `hook.mjs:748-780`; `readPayload` `:548`; `bin/yad.mjs` (`.catch` → exit 1) |
| G3 | Inside a run, `git commit`, a push to a feature branch, `gh pr create`, and yad write commands such as `yad build step` or `yad checkpoint` all pass. Existing tests even assert that some of these pass in a run. | `partVerdict`, `agent-guard.mjs:1546`; `test-auto-stops.mjs:727-729`, `:994-995`, `:1160-1161` |
| G4 | `yad auto plan` and `yad auto calibrate` pass (they are `local-write`); `auto run` and `auto resume` have no class; `--actor` is not checked. | `agent-rules.mjs:284-288` |
| G5 | An edit of the guard, the hooks, `.claude/`, the workflows, `checks/`, `cli/auto/` or `.git/` is not refused when it is made, by a file-edit tool or by a shell write (`echo x > .git/hooks/pre-commit`). | — |
| G6 | The stop state is not read, so a session keeps working after `yad auto stop`. | — |
| G7 | S2 knows only the deploy branches (`engine` `release`/`next`, the site's `main`), so a push to the Product's `main` or engine `main` is not an S2 stop. | `stops.mjs:17`, `s2` |
| G8 | `YAD_HOOK_DISABLE` in the hook's environment turns the guard off, inside a run too. | `hook.mjs:767` |

## Requirements

Words used below.
- **In a run**: `YAD_AUTOPILOT_RUN` is set (not empty) in the hook's OWN environment.
- **The worktree**: the top of the git work tree that holds the payload's `cwd` (the session's folder).
- **A stop**: a refusal that also writes a `stop` record to the goal's run log and sends its notice
  (`recordGuardStop`, as today).
- **A refusal**: the tool call is refused with a message. Nothing is written.

### Being in a run

- **R1 — the marker decides (G1, TC-08).**
  - `guardRunFor` is true whenever the marker is set. The lock is no longer read for this.
  - `guardRunContext` returns a context whenever the marker is set. The context gains `productFound` (whether a
    Product was found) and `defaultBranches` (R7).
  - When no Product is found, the context's `goalId` is null, so no stop record is written into the worktree.
    R6 then refuses every call, because the stop state cannot be read.
  - An error while working out the context refuses the call, as `runContextOrRefusal` does today.
  - With no marker, nothing is read and every answer is unchanged.
- **R2 — an error is a refusal (G2).** In a run, any error in `yad hook agent-guard` refuses the call: exit 2
  (or a Cursor deny), never exit 1.
- **R3 — no switch-off (G8).** In a run, `YAD_HOOK_DISABLE` is ignored by `yad hook agent-guard`.
- **R4 — stopped means stopped (G6, F8, TC-15).**
  - In a run, the hook reads the stop state (`stopState(product)`) on every call, before any other judgement.
  - While stopped, every tool call is refused, reads included. There is one exception: a shell command that is
    only `yad auto stop` without `--clear`, which the contract allows always.
  - A stop state that cannot be read counts as stopped, as `readStopFile` does today. So does "no Product found"
    (R1).

### Every tool call

- **R5 — every tool call is judged (G2, AD18, TC-14).** In a run, `yad hook agent-guard` judges every payload, by
  its exact `tool_name`:

  | Payload | Answer |
  |---|---|
  | missing, empty, not JSON, or with no `tool_name` string (this includes Cursor's shell payload) | refused |
  | `Bash` | the command, judged as today plus R8–R10. A missing or empty command is refused. |
  | `Edit`, `Write`, `MultiEdit`, `NotebookEdit` | each path (`payloadPaths`), judged by R6, then by the edit guards that exist (`autopilotEditVerdict`, `autopilotRunLogEditVerdict`). No path is refused. |
  | `Read`, `Grep`, `Glob`, `LS`, `NotebookRead` | allowed, except a secret file (`isSecretFile`) among their paths, which is an **S4 stop**, as `cat .env` already is |
  | `TodoWrite`, `Skill`, `BashOutput`, `KillShell` | allowed |
  | anything else: an MCP tool, `Task` or `Agent`, `WebFetch`, `WebSearch`, a tool this table does not name | refused, naming the tool |

  Outside a run, the hook answers exactly as today: a payload with no command fails open. Pre-approval of read
  commands stays on in a run; it is given only after an allow.
- **R6 — edits stay in the worktree, away from the safeguards (G5, AD1, TC-10).** In a run, for a file edit:
  - A path outside the worktree is refused.
  - A path inside it is judged relative to the worktree's top. An S5 path is an **S5 stop**. So is any path in a
    `.git` folder.
  - The S5 paths are `stops.mjs`'s `SELF_FILES` and `SELF_DIRS`. T05 adds `.claude/` to `SELF_DIRS`, so every
    file there counts.

### Commands

- **R7 — S2 covers every default branch in a run (G7, F9, TC-13).**
  - `defaultBranches` maps each registered repo to its `default_branch` (`main` when not set), and `Product` to
    the Product's `default_branch` in `.sdlc/product.json` (`main` when not set, or when the registry cannot be
    read).
  - `s2` reads only `ctx.defaultBranches`, never `ctx.defaultBranch`. It adds the repo's default branch to that
    repo's deploy list. For a command aimed elsewhere, or at an unknown repo, it adds every default branch and
    `main`.
  - So a push to `main` of the Product, engine or the site, or to engine `release`, is an S2 stop.
  - Outside a run S2 does not run, so nothing changes there.
- **R8 — git only reads and edits in a run (G3, AD1, AD5, TC-09).** In a run, after the stop rules (S1–S5, S9)
  are tried, `git` is an allow-list:
  - Allowed subcommands: `status`, `diff`, `log`, `show`, `blame`, `grep`, `ls-files`, `ls-tree`, `cat-file`,
    `rev-parse`, `merge-base`, `describe`, `shortlog`, `add`, `rm`, `mv`, `restore`, `stash`.
  - Also allowed: `checkout` and `switch` with no `-b`, `-B`, `-c`, `-C` or `--orphan`; `branch` that only lists
    (no argument but `--list`, `-a`, `-r`, `--show-current`, `-v`); `config` that only reads (`--get`,
    `--get-all`, `--get-regexp`, `--list`, `-l`).
  - Every other subcommand is refused, including an alias, since an alias is not on the list.
  - Any program named `git-*` (`git-push`, `/usr/libexec/git-core/git-push`) is refused, and so is GitHub's older git
    wrapper (the program whose name is h, u, b), which runs git commands under another name.
- **R9 — gh and glab only read in a run (G3).**
  - In a run, a `gh` or `glab` command is refused unless it is on a read list:
    - `gh`: `pr|issue|run|release|repo view`, `pr|issue|run|release list`, `pr status|checks|diff`,
      `issue status`, `run watch`, `search …`.
    - `glab`: `mr|issue|ci|repo view`, `mr|issue|ci list`, `mr diff`, `ci status`.
    - `gh api` or `glab api` with method GET by `apiMethod` (`agent-guard.mjs:1095`, which reads `--input` and a
      field as POST), and a path other than `graphql`.
  - Global options (`-R`, `--repo`) are read the way `platformApproval` reads them (`agent-guard.mjs:1118`).
- **R10 — yad only reads in a run, and no `--actor` (G3, G4, AD2, TC-11, TC-12).**
  - In a run, a yad command whose class is not `read` is refused. An unknown yad command counts as a write.
  - Allowed: `yad auto stop` without `--clear`, and any yad command with `--help`.
  - So `yad auto plan`, `calibrate`, `choose`, `run`, `resume` and `stop --clear` are refused.
  - A yad command part with an `--actor` word (`--actor`, `--actor=…`) is refused too.
- **R11 — shell writes to the safeguards (G5).** In a run, a command part whose write target (the guard's
  per-part write targets, `agent-guard.mjs:2124-2130`, as S4 reads them) is an S5 path or is in a `.git` folder
  is an **S5 stop**. Paths are judged the same way as in R6.
- **R12 — the new commands are the person's (TC-17).**
  - `auto run` and `auto resume` are added to `COMMAND_CLASS` as `human-only`, `hidden: true`.
  - The commands themselves come in S07.
  - The `auto` key test in `test-auto.mjs:173` and `:198` changes on purpose: it accepts these two keys, and no
    other, beyond `AUTO_ACTIONS`.

### Outside a run

- **R13 — nothing changes outside a run (TC-16).**
  - With no marker, every guard, hook and rules test passes unchanged. The only exceptions are the tests listed
    under Plan.
  - The hook tests that spawn the hook with `...process.env` remove `YAD_AUTOPILOT_RUN`, so `npm test` gives the
    same answer inside a run session.
  - `npm run lint` is clean, and there is no new dependency.

## Decisions to check

These are the readings this spec takes where the story leaves a choice. Say if one should change.

1. **The marker decides.** With the marker set, the session is in a run whatever the lock says (the contract's
   fail-closed rule). With the marker set and no Product found, every call is refused.
2. **Only the tools in R5's table are allowed in a run.**
   - Refused: every MCP tool (a GitHub MCP could merge), `Task`/`Agent` (a subagent's calls are not seen in every
     agent), and `WebFetch`/`WebSearch` (they could send code out).
   - S07 may add a tool a session needs, such as the reviewer's verdict tool.
3. **The outward-act refusals are refusals, not stops.** This covers R6 outside the worktree, R8–R10, an unknown
   tool and the stopped refusal: none writes a record. An agent may try `git commit` out of habit, and the
   runner commits anyway.
   - A stop rule's hit (S1–S5, S9) is a stop, as today.
   - So is an S5 or `.git` edit (R6, R11) and a secret-file read (R5): each writes a record and sends a notice.
4. **git is an allow-list (R8), not a list of what is refused.** A refuse-list would miss aliases, `git-push`, `git
   branch -f`, `checkout -B`, `fetch a:b` and config writes such as `core.sshCommand`. The allow-list is the one
   AD5 names, plus the reads an agent needs.
5. **`gh` and `glab` only read (R9).** The read list is fixed, and anything new is refused.
6. **Edits outside the worktree are refused (R6).** This covers `~/.claude/` memory or plan files, the Product's
   `epics/`, `~/.gitconfig` and `.git/config`, as AD1 says.
7. **`--actor` is refused only on a yad command (R10),** so a search such as `rg -- --actor cli/` still works.
8. **`yad auto stop` stays allowed while stopped (R4)**, as the contract says.

## Non-goals

- The runner's own `--settings` hook with matcher `*` (S07). This story makes the guard judge any tool when it is
  called.
- What no word rule can see: `curl -X PUT https://api.github.com/…`, `python3 -c …`, `node -e …`, `sh ./x.sh`,
  `make release`. The real layers here are the runner's allow-list (AD5) and no credential in reach (AD17).
- The runner's diff check that applies S5 to the changed paths (`pathRules`, S07/S08). R6 and R11 judge at the
  time of the act.
- Codex, which has no hooks, and Cursor's file-edit hook (unchanged).

## Plan

The changes stay in `cli/hook.mjs`, `cli/agent-guard.mjs`, `cli/agent-rules.mjs` and `cli/auto/stops.mjs`. New tests
go in a new file, `cli/test-auto-run-guard.mjs`. These existing tests change on purpose:

| Test | Why it changes | Task |
|---|---|---|
| `guardRunContext: null outside a run (no marker, or the lock off); …` (`test-auto-stops.mjs:791`, asserts at `:796`, `:798`) | R1: the marker with the lock off is a run; the context gains `productFound` and `defaultBranches` | T01 |
| hook tests that spawn the hook with `...process.env` (`test-agents-file.mjs:1060-1062`, `:1114`, `:1152`, `:1725-1727`) | R13: they remove `YAD_AUTOPILOT_RUN` | T01 |
| tests that expect a push to a feature branch, `git commit`, `git merge release` or `git rebase --continue` to pass inside a run (`test-auto-stops.mjs:727-729`, `:994-995`, `:1160-1161`) | R8: these are refused in a run now; each assert says so | T03 |
| the `auto` keys test (`test-auto.mjs:173`, `:198`) | R12 | T04 |

## Tasks

<!-- yad:tasks -->
## T01 — the marker decides
**Files:**
- `cli/hook.mjs`
- `cli/test-auto-stops.mjs`
- `cli/test-agents-file.mjs`

**Done when:** R1 and the context half of R7 (`defaultBranches`, `productFound`) hold, with a test that the
marker with the lock off, with no Product, and with an unreadable lock each give a context (the run half of
TC-08); the tests at `test-auto-stops.mjs:791` and `test-agents-file.mjs` are updated as the Plan says; the whole
suite passes.

## T02 — every tool call is judged
**Files:**
- `cli/hook.mjs`
- `cli/test-auto-run-guard.mjs`

**Done when:** R2–R6 hold (R6 with today's S5 paths), each with a test (TC-10, TC-14, TC-15); the whole suite
passes.

## T03 — git, gh and yad only read in a run
**Files:**
- `cli/agent-guard.mjs`
- `cli/test-auto-stops.mjs`
- `cli/test-auto-run-guard.mjs`

**Done when:** R8–R10 hold, each with a test (the rest of TC-08, TC-09, TC-11, TC-12); the in-run tests the Plan
names are updated; the whole suite passes.

## T04 — `auto run` and `auto resume` are the person's
**Files:**
- `cli/agent-rules.mjs`
- `cli/test-auto.mjs`
- `cli/test-auto-run-guard.mjs`

**Done when:** R12 holds with a test (TC-17); the whole suite passes.

## T05 — S2 covers every default branch; S5 covers `.claude/` and shell writes
**Files:**
- `cli/auto/stops.mjs`
- `cli/agent-guard.mjs`
- `cli/test-auto-run-guard.mjs`

**Done when:** R7 (the `s2` half) and R11 hold, and `.claude/` is in `SELF_DIRS`, each with a test (TC-13, an edit
and a shell write of `.claude/hooks.json` as S5 stops); R13 holds (TC-16: the full suite, lint, no new dependency).
<!-- /yad:tasks -->
