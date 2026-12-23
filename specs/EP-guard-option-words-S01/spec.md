# Spec — EP-guard-option-words-S01: read options before gh's, glab's and git's command words as the tools do

## Problem

Outside an Autopilot run, the agent guard refuses a PR/MR merge or approval, a force push and a hook skip.
It read the words of `gh`, `glab` and `git` differently from the tools, so some lines that merge,
force-push or skip the hooks got through: `gh pr -A x merge 5`, `gh pr merge 5 -t -h`,
`gh api …/pulls/1/merge --template -X -X PUT`, `git --attr-source x push --force`,
`git --shallow-file x push --force`, `git --config-env core.hooksPath=V commit`, and
`GIT_CONFIG_KEY_0=core.hooksPath … git commit`. First written on engine PR #849, which had no story.

## Requirements

- **R1.** gh and glab lines are judged in two readings: options take no value, and options before the
  command words take the next word (as cobra reads them). Either reading that merges or approves is refused.
- **R2.** `-h` / `--help` is help only when the word before it is not an option that could take it as a value.
- **R3.** A `gh api` / `glab api` call counts every method that any `-X` / `--method` names.
- **R4.** git's `--attr-source` and `--shallow-file` take a value. `--config-env` and the `GIT_CONFIG_*`
  variables that set `core.hooksPath` count as a hook skip.
- **R5.** Still allowed: `gh pr merge --help`, `gh pr list -A me`, `gh pr list --label merge`,
  `gh pr merge 5 --disable-auto`.
- **R6.** A test covers every refused and every allowed line.

<!-- yad:tasks -->
## T01 — read options before the command words both ways, and -h only as an option

**Files:** `cli/agent-guard.mjs`, `cli/test-agents-file.mjs`, `specs/EP-guard-option-words-S01/spec.md`

**Done when:** the new test passes, every line in R1–R5 is judged as stated, and `npm run lint` and
`npm test` pass.
<!-- /yad:tasks -->
