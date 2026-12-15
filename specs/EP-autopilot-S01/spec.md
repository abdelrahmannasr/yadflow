# Spec — EP-autopilot-S01: the three-part lock and the hidden `yad auto` commands

## Problem

Autopilot must not start by accident, and must not exist at all for a project that has not opted in.
Today yadflow has no `yad auto` command, no lock, and nothing that keeps an agent from turning such a
lock on. Every later story's command goes through this lock, so it comes first.

## Requirements

- **R1. The lock.** `cli/auto/lock.mjs` exports `lockState(root, env = process.env, home = os.homedir())`
  → `{ flag, env, token, on }`:
  - `flag`: `.sdlc/product.json` (or `hub.json` where only that exists, read as other commands read it)
    has `"autopilot": true`; anything else, a missing file or bad JSON is off;
  - `env`: `env.YAD_AUTOPILOT === '1'`;
  - `token`: the file `<home>/.config/yadflow/autopilot-owner` exists and is a regular file. No
    variable, flag or setting can name another path (architecture D9). `home` is a parameter for tests
    only; the CLI always passes `os.homedir()`;
  - `on`: all three.
- **R2. The command.** `cli/auto.mjs` exports `runAuto(dir, action, opts)`. It knows the actions
  `plan`, `choose`, `status`, `calibrate`, `stop`.
  - Any action but `stop` with the lock not `on` → refusal `YAD-AUTO-LOCKED`: message
    `Autopilot is locked: <parts> off.` (the off parts, in the order flag, env, token), hint naming
    what each part is (`.sdlc/product.json "autopilot": true`, `YAD_AUTOPILOT=1`,
    `~/.config/yadflow/autopilot-owner`), and under `--json` the usual envelope with `ok: false`,
    `code`, `message`, `hint`, plus `lock: {flag, env, token}`.
  - With the lock on, each action this story does not build answers `ok: false`, code
    `YAD-AUTO-NOT-BUILT`, naming the story that builds it (S02–S08). `stop` answers the same until S07.
  - An unknown action → the usual unknown-action refusal, listing only the known ones when the lock
    is on, and none when it is off.
- **R3. Its codes stay out of the public catalog.** `YAD-AUTO-*` codes live in `cli/auto.mjs`
  (`AUTO_CODES`), not in `cli/errors.mjs` `CODES`, which feeds the `docs/CLI.md` table and `yad doctor`
  (contract Notes). `YadError` is reused.
- **R4. Wiring.** `bin/yad.mjs`: `case 'auto'`; `auto: { known: ['plan', 'choose', 'status',
  'calibrate', 'stop'] }` in `ACTIONS`; `auto` in `PRODUCT_CMDS`; `writesProduct` true for `plan`,
  `calibrate` and `choose`. `bin/commands.mjs` re-exports `runAuto`.
- **R5. Help.** `helpText` gains one `yad auto …` section **only when** `lockState(<the Product found>).on`.
  With the lock off the help text is byte for byte today's.
- **R6. Classes, hidden.** `COMMAND_CLASS` gains `auto plan` (local-write), `auto choose`
  (human-only), `auto status` (read), `auto calibrate` (local-write), `auto stop` (local-write, flag
  `clear: human-only`), each with `hidden: true`.
  - `classify` and `reaches` see them, so the guard refuses `yad auto choose` and `yad auto stop --clear`.
  - Every list built from the table for people or agents to read skips hidden entries:
    `humanOnlyCommands()`, the AGENTS.md block, `commandsOf()` in `cli/agent-guide.mjs` (the guide skill's
    generated blocks), `readAllowList()` (so `SHIPPED_ALLOW_LISTS` gains no entry and the shipped
    `.claude/settings.json` lists are unchanged), and the activity hook's `YAD_COMMANDS`
    (`skills/yad-checks/templates/hooks/yad-activity.mjs`, unchanged; its test compares it with the
    non-hidden keys).
  - The guard's human-only message for a hidden command does not name Autopilot's other commands.
- **R7. The guard protects the lock, always** (lock on or off, in a run or not). `partVerdict` in
  `cli/agent-guard.mjs` refuses a part that:
  - sets `YAD_AUTOPILOT` or `YAD_AUTOPILOT_RUN` for the command or exports it (`VAR=… cmd`, `env VAR=…`,
    `export|declare|typeset VAR=…`), with the same word parsing as the `YAD_HOOK_DISABLE` check;
  - names the token file (`.config/yadflow/autopilot-owner`, by `~`, `$HOME`, `${HOME}` or an absolute
    path) as a write or delete target: a redirect (`>`, `>>`, `tee`), `touch`, `rm`, `cp`/`mv`/`ln`
    to it, `install`, `mkdir -p` of its folder followed by a write. Reading it (`cat`, `test -e`, `ls`)
    is allowed.
  Message: `yad agent guard: the Autopilot lock is the person's to turn on or off, never the agent's.`
  plus what the person can do.
- **R8. The file-edit hook protects the flag.** `cli/hook.mjs` (`ledger-guard`) refuses an agent's
  Write, Edit or MultiEdit:
  - of `<home>/.config/yadflow/autopilot-owner`;
  - of a Product's `.sdlc/product.json` (or `hub.json`) when the file's `autopilot` value after the edit
    differs from before (added, removed or changed). An edit that leaves it alone passes.
- **R9. Classic is unchanged.** With the lock off: the full suite passes; `yad help` and `yad help
  --json`, AGENTS.md, the guide skill, the allow lists and `docs/CLI.md` hold no `auto` command; no new
  runtime dependency.

## Open point for the owner (before code)

**What does `yad auto` say with the lock off?** The locked contract says every command but `stop`
refuses with `YAD-AUTO-LOCKED` and **names the parts that are off** (R2). The ui-design's terminal table
says "Lock off: Nothing: the command is unknown". Both hide the command from every list; they differ only
when someone types `yad auto …` on purpose. This spec follows the **contract** (it is locked, and the
refusal tells the owner which part to turn on). Choosing "unknown command" instead needs a contract change.

## Tests (`cli/test-auto.mjs`, new; isolated `HOME`; TC-01 to TC-08)

- `lockState`: all 8 mixes; a `YAD_*` variable naming another token path changes nothing; a folder
  named `autopilot-owner` is not a token.
- `runAuto` and the CLI: each action locked → `YAD-AUTO-LOCKED` naming the off parts (text and
  `--json`); lock on → `YAD-AUTO-NOT-BUILT`; `YAD-AUTO-*` not in `CODES`.
- Help: lock off, byte for byte the old text; lock on, the `auto` section.
- Classes: every `auto` key is hidden; `choose` and `stop --clear` human-only; `humanOnlyCommands()`,
  `readAllowList()`, the AGENTS.md block, `guideSections()` and `YAD_COMMANDS` hold no `auto`.
- Guard: each R7 form refused with the lock off and on; reads of the token file allowed; `yad auto
  choose` and `yad auto stop --clear` refused.
- Hook: R8's three cases; an edit to another key of `product.json` passes.
- Existing tests that compare `YAD_COMMANDS` with `COMMAND_CLASS` compare with the non-hidden keys.

<!-- yad:tasks -->
## T01 — the lock

**Files:** `cli/auto/lock.mjs`, `cli/test-auto.mjs`, `package.json`

**Done when:** R1 holds, its tests pass, and `cli/test-auto.mjs` runs in `npm test`.

## T02 — the `yad auto` command and its codes

**Files:** `cli/auto.mjs`, `cli/test-auto.mjs`

**Done when:** R2 and R3 hold and their tests pass.

## T03 — wire `yad auto` into the CLI and the help

**Files:** `bin/yad.mjs`, `bin/commands.mjs`, `cli/test-auto.mjs`

**Done when:** R4, R5 and R9's help part hold, and the every-command-has-a-class test passes.

## T04 — hidden classes

**Files:** `cli/agent-rules.mjs`, `cli/agent-guide.mjs`, `cli/test-auto.mjs`

**Done when:** R6 holds for `classify`, `humanOnlyCommands()`, `readAllowList()`, the AGENTS.md block and
`commandsOf()`, and their tests pass.

## T05 — the existing command lists skip hidden commands

**Files:** `cli/test-brain-activity.mjs`, `cli/test-agents-file.mjs`, `cli/test-guide.mjs`

**Done when:** every existing test that lists all commands compares with the non-hidden keys, and the
full suite passes with no shipped file changed.

## T06 — the guard protects the lock

**Files:** `cli/agent-guard.mjs`, `cli/test-auto.mjs`

**Done when:** R7 holds and its tests pass.

## T07 — the file-edit hook protects the flag and the token

**Files:** `cli/hook.mjs`, `cli/test-auto.mjs`

**Done when:** R8 holds, R9 holds for the full suite, and their tests pass.
<!-- /yad:tasks -->
