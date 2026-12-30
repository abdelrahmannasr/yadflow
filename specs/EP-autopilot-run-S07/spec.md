# Spec — EP-autopilot-run-S07: the agent session launcher

Story: `EP-autopilot-run-S07` (epic `EP-autopilot-run`), engine repo. Contract: `sha256:439c4b5a…`, the locked
`EP-autopilot-run-contract/contract.md`: Events (the `session` and `step` records), API ("Unit budget"), Data model
(the run marker, the verdict). Architecture AD3–AD6, AD17, AD18; the `session.mjs` module and
`tested-versions.json`. Test cases TC-39 to TC-45 and manual check 1 (`EP-autopilot-run-ui-update/test-cases.md`).

## Problem

An Autopilot run hands work to **agent sessions**: programs that read and edit code on their own. There are two
kinds:

- A **writer** is Claude Code started as `claude -p` (print mode: no terminal, one task, then it exits). It
  reads and edits the files of one story worktree.
- A **reviewer** is Codex started as `codex exec`. It reads what it is handed and answers with a verdict.

Today the engine has no code that starts either one. This story builds it: one fixed, safe way to start a
session, so that a session

- cannot reach the owner's GitHub or GitLab login,
- always runs the runner's own guard before each tool call,
- stops at its money, turn and time limits,
- and ends at once when the owner writes the stop file.

Words used in this spec:

- The **guard** is the engine's judge of one tool call (`yad hook agent-guard`, `cli/hook.mjs:765`). Inside a
  run it judges every tool call, refuses what a run session may not do, and refuses any call it cannot judge
  (S02). A **hook** is a command Claude Code runs before each tool call; exit code 2 refuses the call.
- The **run marker** is the variable `YAD_AUTOPILOT_RUN=<goal-id>/<run-id>`. A session that has it is "inside a
  run", and the guard applies the run's rules.
- A **process group** is a set of processes the system can signal together. A session started in its own group
  can be ended whole, its child processes too.
- The **stop file** is `<git common dir>/yad-autopilot-stop` (`lock.mjs:54-63`). When it says `on: true`, every
  Autopilot act stops (F8).
- A **unit** is one step of one story lane: `<story-id>/<repo>/<step>` (contract: Unit ids). Its **budget** is
  `{costMicroUsd, timeMin}` from `plan.json` `budgets` (contract: Data model).
- **S10** is the stop rule "session integrity". S06 built its six checks in `cli/auto/integrity.mjs`.

Line numbers below are from this branch (`main` at `2944cef2`).

### What exists today

| Part | What exists | What is missing |
|---|---|---|
| The S10 checks | `integrityFacts(input)` (`integrity.mjs:354`). Its `hook-configured` check (`:236`) accepts only a `PreToolUse` entry with `matcher: "*"` holding a hook with exactly the keys `type`, `command`, `timeout`, `statusMessage`, `onFailure` (`:176`; `async` and `asyncRewake` only as `false`), a command with no shell operator (`:179`), split into words where word 1 is `node` or an absolute path named `node` (`:216`) and word 2 is exactly the guard path (`:221`), and `"onFailure": "block"`. The guard must be an absolute path to a plain file outside the worktree, the clone and the main checkout, compared by real paths. `hook-timeout` needs a whole `timeout` ≥ `HOOK_TIMEOUT_MIN_S` = 22 s (`:32`). It reads `env.CLAUDE_CONFIG_DIR` (`:157`). | Nothing that builds the settings it checks. |
| The tested list | `TESTED_VERSIONS_PATH` = `cli/auto/tested-versions.json` (`:43`), read by `readTestedVersions` (`:316`): `{ "claude-code": [...], "codex": [...] }` (S06 Owner decision 9). Only `claude-code` is checked (S06 Owner decision 13). | The file itself. Until it exists, `version-tested` fails for every repo (fail closed). |
| The guard | `runAgentGuardHook` (`hook.mjs:765`), reached by `node bin/yad.mjs hook agent-guard` (`bin/yad.mjs:903-909`). Inside a run (`guardRunFor`, `:938`) it judges every tool by name (`runCallVerdict`, `:869`): the shell; reads (`Read`, `Grep`, `Glob`, `LS`, `NotebookRead`); edits (`Edit`, `Write`, `MultiEdit`, `NotebookEdit`); and four free tools (`:809-811`). Any other tool is refused. Any error refuses (exit 2). | — |
| The guard files in a repo | `checks/agent-guard.mjs` (and `hooks/agent-guard.mjs` in the Product) is an **adapter**: it finds `yad` and passes the payload on. It **fails open**: no `yad` found, or any exit but 2, allows the call (`checks/agent-guard.mjs` lines 132-151). | — |
| The guard's time | `GUARD_WALL_MS` = 12,000 ms (`hook.mjs:1015`). | — |
| The records | `session` (`unit`, `pgid`, `assistant`, `assistantVersion`) and `step` (… `result`, `usage: {costMicroUsd, tokens, read}`, `denied`, `elapsedMin`) are checked by `appendRunLog` (`record.mjs:203-220`). `STEP_RESULTS` (`:164`) is `ok`, `error`, `timeout`, `max-turns`, `max-budget`, `rate-limited`, `stopped`. The actor block needs `model`, `effort` and `session` as text for a writer (`actor.mjs`). | Nothing that measures a session to fill them. |
| The budget | `plan.json` scenarios carry `budgets` per activity (`model.mjs:404`). `CEILING_PERMILLE` = 2000 (`stops.mjs:10`). `runTotals` takes a `budgetOf(unit)` function (`stops.mjs:486`). | No function that turns a unit's budget into session limits. Nothing in the plan counts turns. |
| The checks | `runChecks` (`run-checks.mjs:364`) runs `bash checks/<gate>.sh <args>` for each gate in a list written inside the function (`:515-539`). It builds each gate's environment from `process.env` and keeps `GITHUB_TOKEN` (`:543`). | The gate list is not exported. No way to run the checks with a clean environment except as a child process. |
| The stop file | `stopFilePath` (`lock.mjs:63`) and `stopState(root, knownPath)` (`:87`): the file first, then the committed kill switch. | Nothing that watches it while a session runs. |
| Process groups | `runGate` (`run-checks.mjs:314`) already starts each gate in its own group (`detached`) and signals `-pid`. | Nothing for sessions. |

### Facts this spec could not check

Facts marked **checked** were read on 2026-12-27 from `claude --help` and `codex exec --help` on this machine,
and from code.claude.com/docs (cli-reference, headless, hooks, settings, permissions, agent-sdk/typescript) and
learn.chatgpt.com/docs/non-interactive-mode (the Codex docs). The task named in the last column must prove each
open fact before its PR merges, and fix this spec if it is wrong.

| Fact | State | Used in | Task |
|---|---|---|---|
| `claude --version` is `2.1.358 (Claude Code)`; `codex --version` is `codex-cli 0.179.0` | checked (this machine; T10 step 0) | Owner decision 10 | T10 |
| `-p`, `--output-format stream-json`, `--verbose`, `--setting-sources`, `--strict-mcp-config`, `--mcp-config`, `--permission-mode` (with `dontAsk`), `--allowedTools`, `--max-budget-usd`, `--settings`, `--bare`, `--plugin-dir`, `--plugin-url` are in `claude --help` 2.1.358 | checked | R4 | T03 |
| **`--max-turns` is not in `claude --help` 2.1.358.** The CLI reference lists it ("Limit the number of agentic turns (print mode only)"). AD3 says each flag is in the help text | checked (T10 step 4a: `error_max_turns`, exit 1; `num_turns` reads 2 for a limit of 1) | R4, R5 | T10 |
| `--max-budget-usd` checks a client-side estimate, and "spend can pass the cap"; it ends with `subtype: "error_max_budget_usd"` | checked (docs; T10 step 4b, with `apiKeySource` `none`: `error_max_budget_usd`, exit 1; checked after a turn, so one turn can pass it) | R5 | T10 |
| `--strict-mcp-config` still loads the built-in `claude-artifacts` server | checked (docs); T10 step 2 on 2.1.358: with `ENABLE_CLAUDEAI_MCP_SERVERS=false` it did not load (`mcp_servers` `[]`, all four runs). Owner decision 25 stays: if it loads, the guard still refuses every `mcp__` tool in a run | Owner decision 25 | T10 |
| In `-p` mode, "settings files that fail validation are silently ignored" (`claude --help`, `-p`). So a `--settings` value Claude Code rejects would drop the hook with no error | checked (T10 step 2: the probe guard logged every tool call) | R3, R4 | T10 |
| Hooks from `--settings` run as well as the project's own hooks. The docs say "hook entries merge across settings levels", naming user, project and local settings, not `--settings` | checked (T10 step 2: the repo's own hook ran for every `Bash` call too) | R3, AD18 | T10 |
| A `PreToolUse` hook with `"onFailure": "block"` blocks on: cannot start, an exit other than 0 or 2, a timeout, bad JSON. Since 2.1.295. A command hook may also have `args`, `shell`, `if`, `once` keys | checked (docs; T10 step 2: the call whose hook exited 1 did not run) | R3 | T10 (proves it) |
| On SIGTERM, Claude Code exits 143, leaves the turn unfinished, and ends the process tree of any running Bash command. SIGINT ends the turn | checked (docs; T10 step 3: exit 143 and no `sleep 45` left; step 4c: after SIGINT a `result` line, `error_during_execution`, then exit 0 by itself) | R10, R11 | T10 |
| Whether a Bash command Claude Code runs stays in Claude Code's process group | checked (T10 step 2: it does not, each command has a group of its own; step 3: a stop still ends it) | R11, Owner decision 16 | T07, T10 |
| The stream: `system/init` (`session_id`, `model`, `claude_code_version`, `permissionMode`, `tools`, `mcp_servers`, `plugins`, `effort?`); `result` (`subtype` `success` or `error_max_turns`, `error_during_execution`, `error_max_budget_usd`, `error_max_structured_output_retries`; `is_error`; `total_cost_usd`; `usage` with `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`; `num_turns`; `permission_denials` of `{tool_name, tool_use_id, tool_input}`); `rate_limit_event` with `rate_limit_info.status` `allowed`, `allowed_warning` or `rejected`; `system/permission_denied` | checked (SDK types) | R8 | T06 |
| A rate limit or failed sign-in that ends the run gives `subtype: "success"` with `is_error: true`. A `result` can be followed by another turn and another `result` (`total_cost_usd` is a running total) | checked (docs) | R8 | T06 |
| `permission_denials` is "the authoritative record" of denials, but the `permission_denied` event "skips any denial decided on the `PreToolUse` hook path". Whether `permission_denials` holds the guard's refusals is not stated | checked (T10 step 2: it holds them, the hook's refusal and its crash as well as `dontAsk`'s) | R8, Owner decision 20 | T10 |
| `claude -p` with no prompt word reads the prompt from standard input | checked (docs; T10 step 2: the session did the prompt's steps) | R9 | T10 |
| Bash allow rules: a compound command (`&&`, `\|\|`, `;`, `\|`, `&`, newline) runs only when every part is allowed; a built-in set of read-only commands (`ls`, `cat`, `grep`, read-only `git`, …) runs with no rule | checked (docs) | R6 | T04 |
| `codex exec` refuses to run outside a git repo unless `--skip-git-repo-check` is given | checked (docs and `--help`) | R13, Owner decision 12 | T08, T10 |
| `codex exec --json` prints `thread.started`, `turn.started`, `turn.completed` (with `usage`: `input_tokens`, `cached_input_tokens`, `output_tokens`, `reasoning_output_tokens`), `turn.failed`, `item.*`, `error`. It gives no cost in dollars | checked (docs) | R14 | T08 |
| Where the final answer of `--output-schema` appears in the `--json` stream (the last `agent_message` item) | checked (T10 step 5: the last `item.completed` of type `agent_message`) | R14 | T10 |
| `gh auth status` says "not logged in" with `GH_TOKEN` and `GITHUB_TOKEN` unset and `GH_CONFIG_DIR` an empty folder, even when the login is in the macOS keychain; `glab` reads `GLAB_CONFIG_DIR` | open | R7, TC-41 | T05 |
| An empty `credential.helper` set through `GIT_CONFIG_COUNT` turns off the helpers of the system and global files | checked (this machine: `git credential fill` then asks no helper) | R7 | T05 |
| `node:test` runs the tests of a file that a test file imports at run time | checked (a scratch test on this machine: a failing test in the imported file fails the run) | Owner decision 2 | T02 |
| `cli/test-node.mjs:137-139` fails when a `cli/test*` file on disk is not listed in `npm test` | checked (code) | Owner decision 2 | T02 |

## Requirements

Words used below.

- **The engine root** is the folder that holds the running engine's `bin/yad.mjs`: two folders above
  `cli/auto/`, found from the module's own path.
- **A session** is one writer or one reviewer process and every process it starts.
- **Unreadable** means missing, not JSON, or the wrong shape. Every reader here treats unreadable as a failure.

### The hook and the writer's command line (`cli/auto/session-args.mjs`, new)

- **R1 — the guard command.** `runnerGuard({ node = process.execPath, engineRoot })` answers
  `{ ok: true, guardPath, command }` or `{ ok: false, why }`.
  - `guardPath` is `<engine root>/bin/yad.mjs`, an absolute path (Owner decision 3).
  - `command` is `"<node>" "<guardPath>" hook agent-guard --format exit`. Word 1 is the absolute path of this
    Node, whose last part is `node`.
  - It refuses (`ok: false`) a path that holds `"`, `$`, `` ` ``, `\`, `|`, `&`, `;`, `<`, `>`, a line break or a
    control character. Such a path can never pass `hook-configured` (`integrity.mjs:179`, `commandWords`).
  - It refuses a `guardPath` that is not a plain file (a link or a folder) when read with `lstat`.
- **R2 — the hook timeout** is `HOOK_TIMEOUT_MIN_S`, imported from `integrity.mjs`, never a number written here.
  It moves when `GUARD_WALL_MS` moves.
- **R3 — the session settings.** `sessionSettings({ command })`, given R1's `command`, answers exactly:

  ```json
  { "hooks": { "PreToolUse": [ { "matcher": "*", "hooks": [
    { "type": "command", "command": "<R1 command>", "timeout": <R2>, "onFailure": "block" } ] } ] } }
  ```

  No other key, at any level. It is passed to Claude Code as one JSON string (Owner decision 4). The test
  **builds these settings with this code and runs them through `integrityFacts`**: `hook-configured` and
  `hook-timeout` are `true`. It also checks that `commandWords(command)` gives `[node, guardPath, 'hook',
  'agent-guard', '--format', 'exit']`.
- **R4 — the writer's arguments.** `writerArgs({ settings, allowList, limits, model, effort })` answers an array,
  in this order and nothing else:

  ```text
  -p --output-format stream-json --verbose --setting-sources project --strict-mcp-config
  --permission-mode dontAsk --allowedTools <allowList joined by ","> --disallowedTools <DISALLOWED_TOOLS joined by ",">
  --max-turns <turns> --max-budget-usd <usd> --settings <JSON of settings>
  ```

  - `--disallowedTools` (Owner decision 43; T16): `DISALLOWED_TOOLS`, exported from `session-args.mjs`, holds whole
    tool names only, none on the guard's table (`Bash` and the `RUN_TOOLS_*` names in `cli/hook.mjs`). Every
    tool name Claude Code 2.1.358 lists that is not on that table is on it, so the model is never offered one.
    The guard stays the main wall: inside a run it refuses every tool not on its table.

  - With `model` given: `--model <model>` after `--max-budget-usd`. With `effort` given: `--effort <effort>`
    after it. Neither is added by default (Owner decision 24).
  - There is no prompt word: the prompt goes on standard input (R9).
  - A test pins that the array never holds `--bare`, `--plugin-dir`, `--plugin-url`, `--mcp-config`,
    `--dangerously-skip-permissions`, `--add-dir`, `--resume` or `--continue` (TC-39).
- **R5 — the limits.** `sessionLimits(budget, { multiplePermille = CEILING_PERMILLE })` answers
  `{ ok: true, costMicroUsd, usd, wallMs, turns }` or `{ ok: false, why }`.
  - `budget.costMicroUsd` and `budget.timeMin` must each be a whole number ≥ 1; else `ok: false` (a unit whose
    budget is `"not available"` starts no session; Owner decision 14).
  - `costMicroUsd` = ⌈budget.costMicroUsd × multiplePermille ÷ 1000⌉. `usd` is that number ÷ 1,000,000, written
    with exactly six decimals (`"1.250000"`).
  - `wallMs` = ⌈budget.timeMin × multiplePermille ÷ 1000⌉ × 60,000.
  - `turns` = max(`TURNS_MIN`, ⌈wall minutes × `TURNS_PER_MIN`⌉), with `TURNS_MIN` = 10 and `TURNS_PER_MIN` = 3,
    both exported (Owner decision 13).
  - `multiplePermille` must be a whole number ≥ 1000.

### The allow-list (`cli/auto/session-allow.mjs`, new; `cli/run-checks.mjs`)

- **R6 — what a writer may run without asking** (AD5; Owner decisions 5, 6, 7). `allowList(worktree)` answers
  the `--allowedTools` entries, in this order:
  1. the read and edit tools, the file tools in their scoped form (Owner decision 31): `Read(*)`, `Grep`, `Glob`,
     `Edit(*)`, `Write(*)`, `MultiEdit(*)`, `NotebookEdit(*)`. No bare `Read`, `Edit`, `Write`, `MultiEdit` or
     `NotebookEdit` is on the list;
  2. read-only git: `Bash(git status *)`, `Bash(git diff *)`, `Bash(git log *)`, `Bash(git show *)`;
  3. one `Bash(bash checks/<script> *)` entry for each script of `CODE_GATES` (R6a) that exists as a plain file
     in `<worktree>/checks/`, in `CODE_GATES` order.
  - Each tool name in 1 is one the guard judges inside a run (`hook.mjs:809-811`), not one it refuses as
    unknown. A test feeds each one to `runCallVerdict` with the run marker set, and checks it is not refused for
    being an unknown tool. It also feeds one command per Bash rule (`git status`, `git diff`, `git log -1`,
    `git show HEAD`, `bash checks/<script> origin/main`) and checks the guard allows each.
- **R6a — the gate list is shared.** `cli/run-checks.mjs` exports `CODE_GATES`: one frozen `{ name, script }` per
  code repo gate that runs a script, in the order `runChecks` runs them (`:526-538`; `verified-commits` has no
  script and is not in it). `runChecks` builds its code gate list from it, adding the arguments. Its
  answers and output stay byte for byte the same (the `test-run-checks.mjs` tests pass unchanged).

### The clean environment (`cli/auto/session-env.mjs`, new)

- **R7 — `cleanEnv(base, { marker, emptyDir })`** answers a new object; `base` is not changed (AD17; Owner
  decision 8).
  - Removed: `GH_TOKEN`, `GITHUB_TOKEN`, `GITLAB_TOKEN`, `GLAB_TOKEN`, `SSH_AUTH_SOCK` (AD17); and
    `GH_ENTERPRISE_TOKEN`, `GITHUB_ENTERPRISE_TOKEN`, `CI_JOB_TOKEN`, `SDLC_GATE_TOKEN`, `NPM_TOKEN`,
    `NODE_AUTH_TOKEN`, `GIT_ASKPASS`, `SSH_ASKPASS`; and `GITLAB_ACCESS_TOKEN`, `OAUTH_TOKEN`, `YAD_PRODUCT_TOKEN`,
    `HOMEBREW_GITHUB_API_TOKEN`, `GITHUB_PAT` (Owner decision 35); and `CODEX_GITHUB_PERSONAL_ACCESS_TOKEN`,
    `CODEX_CONNECTORS_TOKEN` (Owner decision 40); and `GITHUB_PERSONAL_ACCESS_TOKEN` (Owner decision 42).
  - Removed, every variable named like a secret (Owner decisions 42 and 45; `SECRET_NAME`): its name, in any case,
    holds `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `CREDENTIAL`, `APIKEY`, `PASSPHRASE`, `WEBHOOK`, `JWT` or
    `COOKIE`, or `AUTH` as a whole word (`(^|_)AUTH($|_)`: `NPM_CONFIG__AUTH`, `DOCKER_AUTH_CONFIG`, not
    `GIT_AUTHOR_NAME`), or ends in `_PAT`, `_KEY`, `_PASS`, `_PWD` or `_SESSION` (not `PWD` or `OLDPWD`). One build
    setting named like a secret is kept (`NOT_SECRET_VARS`): `TOKENIZERS_PARALLELISM`. Only names are
    read, never values, and only `base`'s names: the variables `cleanEnv` sets itself match none and are set after
    it. Kept although named like a secret (`SECRET_KEPT_VARS`), the logins a session needs: the `HOST_KEPT_VARS`
    the rule matches (`CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_OAUTH_REFRESH_TOKEN`,
    `CLAUDE_CODE_GOOGLE_CREDENTIAL_HOSTS`, `CLAUDE_CODE_SKIP_GOOGLE_CREDENTIAL_CHECK`, `CLAUDE_CODE_CLIENT_KEY`,
    `CLAUDE_CODE_CLIENT_KEY_PASSPHRASE`, the six `CLAUDE_CODE_SKIP_*_AUTH`, `CLAUDE_CODE_ENABLE_PROXY_AUTH_HELPER`,
    `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN`), then each login name Claude Code's docs give (env-vars, authentication,
    amazon-bedrock, google-vertex-ai and microsoft-foundry pages, and platform.claude.com's WIF reference, read
    2026-12-29; each also in the 2.1.358 binary): `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
    `ANTHROPIC_AWS_API_KEY`, `ANTHROPIC_IDENTITY_TOKEN` and `ANTHROPIC_IDENTITY_TOKEN_FILE` (the `oidc_federation`
    login; its ids match no rule and stay), `AWS_SECRET_ACCESS_KEY`,
    `AWS_SESSION_TOKEN`, `AWS_BEARER_TOKEN_BEDROCK`, `AWS_SHARED_CREDENTIALS_FILE`, `GOOGLE_APPLICATION_CREDENTIALS`,
    `ANTHROPIC_FOUNDRY_API_KEY`, `ANTHROPIC_FOUNDRY_AUTH_TOKEN`; and Codex's `OPENAI_API_KEY`. Not kept: the cloud
    SDKs' other credential names that no Claude Code docs page gives (`AWS_WEB_IDENTITY_TOKEN_FILE`,
    `AWS_CONTAINER_AUTHORIZATION_TOKEN`, `AZURE_CLIENT_SECRET`, `AZURE_FEDERATED_TOKEN_FILE`): a login through one
    of them fails loudly; a profile file or `az login` still works. Also caught, though not secrets: counts such
    as `MAX_THINKING_TOKENS` and `MAX_MCP_OUTPUT_TOKENS` (the session uses Claude Code's defaults) and names such
    as `TOKENIZER_PATH`; a build that needs one fails loudly. Not caught: a secret whose name has none of the
    words, and a password inside a URL (`DATABASE_URL`, `SENTRY_DSN`; recorded only).
  - Removed for the checks only (`forChecks: true`, which `runChecksClean` passes; Owner decision 44;
    `CHECKS_LOGIN_VARS`): every login a session keeps, as the checks never need one: every `HOST_KEPT_VARS` name
    (`CLAUDE_CONFIG_DIR` and `CODEX_HOME` too: they are the folders of the Claude and Codex logins, and no check
    runs Claude Code or Codex), every `SECRET_KEPT_VARS` name, `AWS_ACCESS_KEY_ID`, and the rest of the federation
    login (`ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`, `ANTHROPIC_SERVICE_ACCOUNT_ID`,
    `ANTHROPIC_WORKSPACE_ID`, `ANTHROPIC_PROFILE`, `ANTHROPIC_CONFIG_DIR`). The writer cannot get this split:
    Claude Code passes its own environment to its Bash tool (R7c).
  - Removed because each turns the hooks off or weakens the guard: `CLAUDE_CODE_SIMPLE` (what `--bare` sets),
    `CLAUDE_CODE_SAFE_MODE` (what `--safe-mode` sets), `YAD_HOOK_DISABLE`, `YAD_NO_PREAPPROVE`, `YAD_BIN`.
  - Removed: `GIT_CONFIG_COUNT`, every `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>`, and
    `GIT_CONFIG_PARAMETERS` from `base`, whatever their number (not `GIT_CONFIG_GLOBAL` or `GIT_CONFIG_NOSYSTEM`),
    then set `GIT_CONFIG_COUNT=2`, `GIT_CONFIG_KEY_0=credential.helper`, `GIT_CONFIG_VALUE_0=` (empty: this clears
    every helper set in a lower file), and `GIT_CONFIG_KEY_1=core.askPass`, `GIT_CONFIG_VALUE_1=` (empty: this turns
    off an askpass program a config file names; Owner decision 35). Also `GIT_TERMINAL_PROMPT=0`.
  - Removed, a host session's own variables (Owner decisions 39 and 40), by prefix so a new name of the same
    family goes too: every `CLAUDE_*`, `CCR_*`, `MCP_*`, `CODEX_*`, `ORCA_*` and `VSCODE_*`; and `CLAUDECODE`,
    `FORCE_AUTOUPDATE_PLUGINS`, `ANTHROPIC_UNIX_SOCKET`, `NODE_OPTIONS`, `NODE_PATH`, `TMUX`, `TMUX_PANE`. Kept from
    those families (`HOST_KEPT_VARS`): `CLAUDE_CONFIG_DIR`; `CODEX_HOME`, `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN`,
    `CODEX_CA_CERTIFICATE`; and the `CLAUDE_CODE_*` a Claude Code login, the choice of provider or the way to it
    needs (`CLAUDE_LOGIN_VARS`): `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_OAUTH_REFRESH_TOKEN`,
    `CLAUDE_CODE_OAUTH_SCOPES`, `CLAUDE_CODE_CUSTOM_OAUTH_URL`, the `CLAUDE_CODE_USE_*` provider switches
    (Bedrock, Vertex, Foundry, Mantle, a gateway, Anthropic AWS, Anthropic Google Cloud), their
    `CLAUDE_CODE_SKIP_*_AUTH`, `CLAUDE_CODE_PROXY_RESOLVES_HOSTS`, `CLAUDE_CODE_ENABLE_PROXY_AUTH_HELPER`,
    `CLAUDE_CODE_GOOGLE_CREDENTIAL_HOSTS`, `CLAUDE_CODE_SKIP_GOOGLE_CREDENTIAL_CHECK`, `CLAUDE_CODE_CLIENT_CERT`,
    `CLAUDE_CODE_CLIENT_KEY`, `CLAUDE_CODE_CLIENT_KEY_PASSPHRASE` and `CLAUDE_CODE_API_KEY_HELPER_TTL_MS`.
    `CLAUDE_CODE_SIMPLE`, `CLAUDE_CODE_SAFE_MODE`, `CLAUDE_CODE_TMPDIR` (a parent's temp folder) and
    `CLAUDE_CODE_CERT_STORE` (a parent could change the TLS trust) are never kept. `NODE_OPTIONS` is dropped
    whole, so a build that relies on it (for example `--max-old-space-size`) can fail; that failure is loud, not
    silent.
  - Set: `ENABLE_CLAUDEAI_MCP_SERVERS=false`, so the owner's claude.ai tool servers are not fetched (Owner
    decision 40), whatever `base` holds.
  - Set: `GH_CONFIG_DIR` and `GLAB_CONFIG_DIR` to `emptyDir`, and `YAD_AUTOPILOT_RUN` to `marker`
    (for the checks too: Owner decision 29).
  - Set: `ZDOTDIR`, for the session and the checks, whatever `base` holds (Owner decision 46), to `zdotDir`, a
    read-only folder of its own (R7a; Owner decision 47). Both starts pass one (T18); for another caller,
    `emptyDir` stands in until the next change to `session-env.mjs` removes the stand-in. `zdotDir` must be
    absolute and not `emptyDir` under any spelling (the same text, the same resolved path, or the same real path);
    else it throws. zsh then reads no `.zshenv`, `.zprofile`,
    `.zlogin` or `.zshrc` of the owner's, the `zsh -c` that Claude Code's Bash tool runs for each command
    included, and writes nothing into the folder. Neither the secret rule nor a host prefix catches the name.
    With the owner's `~/.zprofile` not read, a login zsh on macOS runs only `/etc/zprofile`, whose `path_helper`
    can put `/usr/bin` before `/opt/homebrew/bin`: the Bash tool may then find a `git` or `python3` other than the
    one Owner decision 36 vetted (Owner decision 49: recorded, and checked in T10).
  - Removed: `BASH_ENV` and `ENV` (`SHELL_START_VARS`), the files a non-interactive bash or sh runs first, and
    `base`'s `SHELL`; then `SHELL` is set to `/bin/zsh` (`ZSH_PATH`) when `shellOk` finds it a file this user may
    run, and left out when not (Owner decision 48). The refusal with no zsh is at the session's start, before
    any session starts (T18). `CLAUDE_CODE_SHELL` goes with the `CLAUDE_` prefix. `SHLVL` is set to `1` when
    `base` has no whole number of 1 or more there (a valid one is kept), so a bash whose standard input is a
    socket does not read `~/.bashrc` (R7c).
  - Kept: every other variable not removed above, the Claude and Codex logins with it (`ANTHROPIC_API_KEY`,
    `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CONFIG_DIR`, `OPENAI_API_KEY`, `CODEX_API_KEY`, `CODEX_HOME`, `HOME`, `PATH`).
  - `marker` must be `<goal-id>/<run-id>` with both ids valid (`goalIdOk`, `runIdOk`); else it throws.
- **R7a — the empty folder.** `makeEmptyDir()` makes a new folder under the system temp folder, mode `0700`, and
  answers its real path. `emptyDirOk(p)` is true only for an absolute path to a real folder (not a link) that
  holds nothing. A session never starts with a folder that is not empty. `makeZdotDir()` makes another new folder
  the same way, for `ZDOTDIR` only, and sets it to mode `0500`; `zdotDirOk(p)` is true only for an empty real
  folder no one may write into (Owner decision 47). The two folders are never one, and a session and its checks
  never share one: `runChecksClean` makes its own `ZDOTDIR` folder and removes it once its answer is ready.
- **R7b — checks with no credential** (TC-41; Owner decision 22). `runChecksClean(repoDir, { base, product,
  marker, emptyDir, timeoutMs })` runs `"<node>" "<engine root>/bin/yad.mjs" run checks --json --no-fetch [--base <base>]
  [--product <product>]` as a child process in `repoDir`, with `cleanEnv(process.env, { …, forChecks: true })`
  (Owner decision 44), in its own process group, and answers `{ ok, code, json, stderr }`. `json` is the parsed answer or null. `--no-fetch`: with no
  credential a fetch would fail, so the runner fetches first with its own login (S08). `runChecks` itself does
  not change.
- **R7c — what this does not stop** (Owner decision 9). The environment stops the usual ways a program finds the
  owner's login. It does not stop a program that looks for it on purpose: the macOS keychain (where `gh` and the
  system git helper `osxkeychain` keep tokens), a git run with its own `-c credential.helper=…` or
  `GIT_CONFIG_COUNT=0`, files such as `~/.git-credentials` and `~/.config/gh/hosts.yml` (and `KUBECONFIG` and
  `DOCKER_CONFIG`, kept paths to login files), and SSH keys in `~/.ssh`
  that have no passphrase. The checks get no login variable (Owner decision 44), but a check script can still use the
  owner's login files under `HOME` (such as `~/.aws/credentials`, gcloud's saved credentials, `~/.codex/auth.json`) and
  the keychain logins of `claude`, `codex`, `aws` and `gcloud`; only a second system user (Owner decision 41) closes it. Nor a gateway or proxy: `ANTHROPIC_BASE_URL`, `ANTHROPIC_CUSTOM_HEADERS` and
  `HTTPS_PROXY` stay, as the owner's own set-up may need them, and a run cannot tell the owner's gateway from one a
  host app set. Nor host apps reached over a local socket (Owner decision 41): the Orca command-line tool on
  `PATH` reaches the Orca app with no `ORCA_*` variable (`orca status` answered "connected" under `env -i`), and
  Orca, tmux (`send-keys`, through its default socket named by the user id), VS Code's IPC, and other terminals
  with remote control (kitty `KITTY_LISTEN_ON`, WezTerm `WEZTERM_UNIX_SOCKET`, Zellij) can type into the owner's
  logged-in terminals. The writer is kept out by its allow-list; check scripts are not. The later story
  that limits the network (Owner decision 33) fixes it, for example with a second system user (Owner decision 9,
  option b), before any real run. Nor a shell's own system files (`/etc/zshenv`, which this Mac does not have;
  `/etc/zprofile` and `/etc/zshrc`), which zsh reads whatever `ZDOTDIR` says (Owner decision 46); with `ZDOTDIR` a
  folder of its own, the owner's zsh aliases and functions do not load in a run. Nor bash's own files: a bash
  started as a login shell still reads `~/.bash_profile`. A bash whose standard input is a socket takes itself to be
  run by a remote shell and reads `~/.bashrc` only when `SHLVL` is missing or 0 (seen with macOS's bash 3.2 and
  Node's `'pipe'`); `cleanEnv` sets `SHLVL=1`. `BASH_ENV` and `ENV` are no longer kept (Owner decision 48). Codex ignores `SHELL`:
  it runs the login shell from the user database, as a login shell (`/bin/zsh -lc …`; T10 step 5b, codex-cli
  0.179.0), so the reviewer's start refuses unless that shell is zsh (Owner decision 50; T19), and the system's
  `/etc/zprofile` (`path_helper`, decision 49) runs for every reviewer command. A zsh outside `/bin` (Homebrew's)
  may read its own system start files under a folder the owner can write (`/opt/homebrew/etc/zshenv`), which
  `ZDOTDIR` does not cover; this Mac has only `/bin/zsh`; not checked. The
  `ZDOTDIR` folder's mode `0500` stops accidental writes (zsh's history, a start file), not a script that changes
  the mode first. Nor the logins the writer keeps on purpose (R7,
  `SECRET_KEPT_VARS`): Claude Code passes its environment to its own Bash tool, so they reach every shell command
  the writer runs; the checks do not get them (Owner decision 44). The code comment at the top of `session-env.mjs` says so,
  and so does the "Risks" note this spec asks for in Owner decision 9. Nor the session's own messaging socket
  (found in T10, step 2, on 2.1.358): `cleanEnv` hands the session no `CLAUDE_CODE_MESSAGING_*`, but the
  session's own `claude` sets `CLAUDE_CODE_MESSAGING_TOKEN` and `CLAUDE_CODE_CHILD_SESSION` in its Bash tool's
  environment, for its own socket (`/tmp/cc-socks/<pid>.sock`). So a Bash command, a check script included, can
  reach that socket with that token. It is the session's own socket, not the owner's or another session's, and
  the tools that use it (`SendMessage`, `ListAgents`) are removed (Owner decision 43, T16). Recorded, and looked
  at again in S08 (Owner decision 51): S08 checks whether a message to that socket can do anything the guard
  would refuse, and closes it there if so.

### The writer's stream (`cli/auto/session-stream.mjs`, new)

- **R8 — `parseClaudeStream(text)`** and a line-by-line form `claudeStreamParser()` with `push(line)` and
  `end()`, so a long session is not kept in memory. Both answer:
  `{ read, kind, costMicroUsd, tokens, denied, rateLimited, init, numTurns }`.
  - Every line must be one JSON object. **Any line that is not** (the broken last line of TC-44 too) makes
    `read: false`. Empty lines are skipped.
  - `init` is from the first `system/init` event: `{ sessionId, model, version, permissionMode, effort, tools,
    mcpServers, plugins }`, each value passed through `forTerminal`; null when there is none.
  - The **last** `result` event gives the numbers (Owner decision 21). `costMicroUsd` = ⌈`total_cost_usd` ×
    1,000,000⌉. `tokens` = `input_tokens` + `output_tokens` + `cache_creation_input_tokens` +
    `cache_read_input_tokens` (Owner decision 19). Each must be a finite number ≥ 0; else `read: false`. No
    `result` event: `read: false`.
  - When `read` is false, `costMicroUsd` and `tokens` are the best numbers read (0 when none); the caller puts
    the unit's full budget in the record (contract: `step`).
  - `denied` = the number of distinct `tool_use_id`s in the last `result`'s `permission_denials`. With no
    `result`, the distinct `tool_use_id`s of the `system/permission_denied` events (Owner decision 20).
  - `rateLimited` is true when any `rate_limit_event` has `rate_limit_info.status` `"rejected"`.
  - `kind`, from the last `result`: `max-turns` for `error_max_turns`; `max-budget` for `error_max_budget_usd`;
    `ok` for `success` with `is_error: false`; `error` for anything else, and when there is no `result`.
  - It never throws, and keeps no text from the stream except the `init` values above.
- **R8a — the step result.** `stepResult({ stopped, timedOut, exitCode, parsed })` answers one of
  `STEP_RESULTS`, the first that holds (Owner decision 18):
  1. `stopped` — the runner ended it for the stop file;
  2. `timeout` — the runner ended it at its wall time;
  3. `rate-limited` — `parsed.rateLimited`;
  4. `max-budget`, then `max-turns` — from `parsed.kind`;
  5. `ok` — `parsed.kind` is `ok`, the exit code is 0, and `parsed.read` is `true` (Owner decision 34);
  6. `error` — anything else.

### The process group (`cli/auto/session-proc.mjs`, new)

- **R9 — `startGroup(cmd, args, { cwd, env, input, onSpawn, limits, stop })`** starts the program in its own
  process group (`detached: true`), with standard input, output and error as pipes, and answers a handle
  `{ pgid, done, end(reason) }`.
  - `onSpawn(pgid)` is called once, right after the start and **before** `input` is written to standard input.
    The runner (S08) writes the `session` record there (Owner decision 15). If `onSpawn` throws, the group gets
    SIGKILL, nothing is written to it, and `done` answers `startError`.
  - Then `input` (the prompt) is written and standard input is closed.
  - Output lines go to an `onLine(line)` option as they come; the last 64 KiB of standard error are kept.
  - `done` resolves once with `{ exitCode, signal, stopped, timedOut, elapsedMs, stderrTail, startError }`.
    `elapsedMs` is measured with a monotonic clock.
  - On Windows (no process groups) it refuses with `ok: false` and starts nothing (Owner decision 23).
- **R10 — the wall time** (TC-42; Owner decision 17). At `limits.wallMs` after the start the group gets SIGINT;
  `INT_GRACE_MS` = 10,000 later, SIGTERM; `TERM_GRACE_MS` = 5,000 later, SIGKILL. `timedOut: true`. Each wait is
  an option, so a test can shorten it.
- **R11 — the stop** (TC-43; F8; Owner decisions 16, 27). Every `STOP_POLL_MS` = 250 the handle reads
  `stopState(stop.root, stop.path)` (the stop file, then the committed kill switch). When it says stopped, or
  when `end('stop')` is called: SIGTERM to the group at once, then SIGKILL to the group `STOP_KILL_MS` = 1,000
  later. `stopped: true`. A stop state that cannot be read counts as stopped (it already does, `lock.mjs:87`).
  `stop.path` must be the stop file's path (`stopFilePath(stop.root)`); a null path starts nothing, because
  `stopState` reads a null path as not stopped.
- **R11c — the runner's own signals.** While a group runs, SIGINT, SIGTERM and SIGHUP sent to the runner end the
  group as a stop does (R11), and the runner's exit sends SIGKILL to the group. The listeners are removed when
  `done` resolves. The handle's `end` is also given to an `onHandle(handle)` option, so S08 can end a session.
- **R11a — no leftovers.** When the first process exits, any process left in the group gets SIGTERM, then
  SIGKILL 1,000 ms later, as `runGate` does (`run-checks.mjs:351-357`).
- **R11b — `groupAlive(pgid)`**, exported: `process.kill(-pgid, 0)`; only `ESRCH` means gone. A `pgid` that is
  not a whole number ≥ 2 is not alive. For `resume` (S09).

### The reviewer (`cli/auto/session-review.mjs`, new)

- **R12 — the verdict schema.** `VERDICT_SCHEMA` is the JSON Schema of the contract's verdict (Data model,
  "The verdict"): an object with exactly `verdict` (`pass`, `changes` or `block`), `sha` (text) and `findings`,
  an array of objects with exactly `file` (text), `line` (whole number), `category` (the seven words of the
  review marker) and `note` (text). Every object has `additionalProperties: false` and lists every property as
  required (Owner decision 26).
- **R13 — the reviewer's command line** (AD6; TC-45; Owner decision 12). `reviewerArgs({ schemaPath })` answers:

  ```text
  exec --sandbox read-only --ephemeral --ignore-user-config --ignore-rules --skip-git-repo-check
  --json --output-schema <schemaPath>
  ```

  No prompt word: the inputs go on standard input. `reviewScratch()` makes a new folder under the system temp
  folder, mode `0700`, writes `VERDICT_SCHEMA` to `schema.json` in it, and answers `{ dir, schemaPath }`. The
  reviewer runs with that folder as its working folder. `scratchOk(dir, repoDirs)` is true only when the real
  path of `dir` is inside none of the real paths of `repoDirs` (every registered repo and the Product), and no
  folder above it holds `.git`.
- **R14 — `parseCodexStream(text)`**, the same rules as R8 for broken lines. It answers `{ read, kind, tokens,
  finalText }`: `tokens` is the sum of `input_tokens` and `output_tokens` over the `turn.completed` events;
  `kind` is `error` when there is a `turn.failed` or `error` event or no `turn.completed`, else `ok`;
  `finalText` is the text of the last `item.completed` whose item is an agent message, or null. Cost is not
  read: Codex gives none. S10 prices the tokens.
- **R15 — the Codex version** (Owner decision 11). `codexVersionOk({ runner, testedVersionsPath })` runs
  `codex --version`, reads `codex-cli x.y.z`, and answers `{ ok, version }`: `ok` only when `x.y.z` is in the
  `codex` list of `tested-versions.json`. `version` is for the `session` record's `assistantVersion`. A
  reviewer is not started otherwise.

### Joining the parts (`cli/auto/session.mjs`, new)

- **R16 — `startWriter(opts)`** for one unit. `opts`: `unit`, `worktree`, `marker`, `budget`,
  `multiplePermille`, `prompt`, `productRoot` (for the stop file), `onSpawn`, `onLine` and `onHandle` (passed to
  `startGroup`), `model`, `effort`, and for tests
  `claudeBin` (default `claude`), `engineRoot`, `env` (default `process.env`), the R10 and R11 waits.
  1. `sessionLimits` (R5); `runnerGuard` and `sessionSettings` (R1–R3); `allowList` (R6); `makeEmptyDir` and
     `cleanEnv` (R7); `stopFilePath(productRoot)`, which must not be null. Any refusal answers
     `{ ok: false, why }` before anything starts.
  2. `startGroup(claudeBin, writerArgs(…), { cwd: worktree, env, input: prompt, onSpawn, … })`, feeding each
     line to the R8 parser.
  3. When `done` resolves, removes the empty folder, and answers `{ ok: true, pgid, result, usage, denied,
     elapsedMin, init, exitCode, stderrTail, settings, guardPath, env }`:
     - `result` is `stepResult` (R8a);
     - `usage` is `{ costMicroUsd, tokens, read }`. When `read` is false, `costMicroUsd` is the unit's budget
       cost (`budget.costMicroUsd`, before the multiple), as the contract's `step` row says (Owner decision 30);
     - `elapsedMin` = ⌈elapsed ms ÷ 60,000⌉;
     - `settings`, `guardPath` and `env` are what was used, so S08 can run S10 after the session with the same
       values (`integrityFacts({ sessionSettings: settings, guardPath, env, … })`).
  - It writes no record and no file in any repo. S08 writes the `session` record in `onSpawn` and the `step`
    record after.
  - **The session's PATH and its program** (Owner decision 36). After `cleanEnv`, the environment's `PATH` is
    rebuilt from its absolute, non-empty entries only (`.`, `bin`, `node_modules/.bin`, `~/x` and empty entries
    are dropped). Entries whose real path is inside the worktree, the Product or a repo, or cannot be read, are
    dropped too; a `PATH` left empty starts nothing. That one environment is used for the program lookup, the version check (R17), `startGroup` and
    the returned `env`. The program (`claude`, `codex`) is looked up once, before anything starts, in that
    `PATH`, and the one absolute file found is what runs. A program whose real path lies inside the worktree,
    the Product or a registered repo given (`repoDirs`) is refused, and nothing starts. The same holds for the
    reviewer (R17), with the Product and the repos.
- **R17 — `startReviewer(opts)`**: `codexVersionOk` (R15), `reviewScratch` and `scratchOk` (R13), `cleanEnv`
  (R7), `startGroup('codex', reviewerArgs(…), { cwd: dir, input: <inputs> … })`, `parseCodexStream` (R14). It
  answers `{ ok: true, pgid, kind, tokens, finalText, elapsedMin, stopped, timedOut }` and removes the scratch
  folder. The same wall time and stop rules as the writer. Its limit is from the review unit's budget time
  (R5); Codex has no money or turn flag.

### Outside a run

- **R18 — nothing else changes.** `bin/yad.mjs`, `cli/auto.mjs`, `cli/agent-guard.mjs`, `cli/auto/integrity.mjs`
  and `cli/auto/preflight.mjs` do not change. `cli/hook.mjs` changes only in T11 and T12 (Owner decisions 32 and
  37), and only inside a run. `runChecks` answers byte for byte as
  today. No new dependency. The full suite, `npm run coverage` and lint pass.

## Owner decisions

These are the readings this spec takes where the inputs leave a choice or disagree. Each lists its options,
with one marked **Recommended**. The owner accepted all 30 recommendations on 2026-12-27; each decision below
takes its recommended option.

1. **One module or several.** The architecture names one module, `session.mjs`.
   - (a) Six small modules (`session-args`, `session-allow`, `session-env`, `session-stream`, `session-proc`,
     `session-review`), each with one job, and `session.mjs` joins them. **Recommended.** Six agents can build
     them at the same time, each in its own files.
   - (b) Everything in `session.mjs`. Closer to the architecture's words, but the tasks then share one file and
     must be built one after another.
2. **How new test files reach `package.json`.** `package.json` lists every test file by name, twice (`test` and
   `coverage`). A listed file that does not exist fails `node --test`, and `cli/test-node.mjs:137-139` fails when
   a `cli/test*` file on disk is not listed. Six wave-1 tasks each need a test file.
   - (a) T02 adds one entry file, `cli/test-auto-session.mjs`, to both lists, and the folder
     `cli/test-auto-session/` to `coverage`'s `--test-coverage-exclude`. The entry file imports, at run time,
     every `*.mjs` file in that folder. Each later task adds its own `cli/test-auto-session/<part>.mjs` and never
     edits `package.json`. A file in a folder is not a `cli/test*` file, so `test-node.mjs` stays as it is.
     **Recommended.** T02 must merge before wave 1.
   - (b) Each task adds its tests to an existing test file already in `package.json`. No new step, but the tests
     land in files about other things.
   - (c) The wiring task adds all six files to `package.json` at the end. Then the wave-1 tests do not run in
     CI until wave 2, and each wave-1 PR fails `test-node.mjs`.
3. **Which file is "the guard".** AD18 says the hook runs "the installed engine's guard by absolute path".
   - **A mismatch.** The engine's guard files (`checks/agent-guard.mjs`, `hooks/agent-guard.mjs` and their
     template) fail open: no `yad`, or any exit but 2, allows the call. That undoes `"onFailure": "block"`. The
     template also finds the Product from its own folder, which is wrong for a copy inside the engine.
   - (a) Run the engine's own entry: `"<node>" "<engine root>/bin/yad.mjs" hook agent-guard --format exit`.
     Inside a run it fails closed, and a crash exits 1, which `onFailure: "block"` blocks. **Recommended.**
   - (b) Run the adapter template by absolute path. It fails open.
   - (c) A new fail-closed entry file, for example `cli/auto/guard-entry.mjs`. One more file to keep.
   - With (a), a run started from an engine clone that is also a code repo of the goal fails `hook-configured`
     (the guard is inside that clone). That is the safe answer. On this machine `yad` is the npm install at
     `~/.nvm/…/lib/node_modules/yadflow`, a real folder outside every clone.
4. **How the settings reach Claude Code.**
   - (a) One JSON string after `--settings`. No file to protect. **Recommended.**
   - (b) A file in a scratch folder outside the worktree. The guard already refuses an edit outside the
     worktree, but it is one more thing to clean up.
5. **What the allow-list holds.** AD5: "read and edit tools, plus the Bash commands the repo's `yad run checks`
   already runs and read-only git".
   - (a) R6: the seven read and edit tools, the four git rules, and `bash checks/<script> *` for each code gate
     installed in the worktree. **Recommended.** It is AD5 word for word.
   - (b) Only the two build gates (`install-deps.sh`, `build-test-lint.sh`). The other gates check commits and
     PR text, which a session does not make.
   - (c) `Bash(yad run checks *)`. One rule, but it is a yad command, which the guard treats as the person's.
   - **Not literally "nothing else".** Under `dontAsk`, Claude Code still runs its built-in read-only commands
     (`ls`, `cat`, `grep`, …) with no rule. To remove tools, `--tools` would be needed, which TC-39's "exactly
     AD3's flags" leaves out. The guard still judges every call.
6. **Where the gate list comes from.**
   - (a) `cli/run-checks.mjs` exports `CODE_GATES`, and `runChecks` reads it (R6a). One list. **Recommended.**
   - (b) Copy the names into `session-allow.mjs`, with a test that compares the two. Two lists that can drift.
7. **Read-only git that can write.** `git diff --output=<file>`, `git log --output=<file>` and `--ext-diff`
   are allowed by `Bash(git diff *)`.
   - (a) Keep AD5's four rules, and rely on the guard for these forms (inside a run it judges every shell
     command). Write the gap in the module's comment. **Recommended.**
   - (b) Add `--disallowedTools` rules for these forms. The docs say such rules match the text "as written" and
     are "not a security boundary", and TC-39 then has a flag AD3 does not list.
8. **Which variables the clean environment removes.**
   - (a) Only AD17's five.
   - (b) R7: AD17's five, eight more known token and password-prompt variables, and the five that turn hooks
     off or weaken the guard. **Recommended.** `CLAUDE_CODE_SIMPLE` is what `--bare` sets, and S06's
     `integrity.mjs` says it cannot see a session started with it.
   - (c) Start from an empty environment and add back a fixed list. Strongest, but it can break tools that need
     the owner's `PATH` set-up, and the list is hard to get right on every machine.
9. **What the clean environment cannot stop.** AD17 says a test a session edits "cannot reach GitHub as the
   owner". On this machine git's system file (`/opt/homebrew/etc/gitconfig`) sets `credential.helper
   osxkeychain`. A script can run `GIT_CONFIG_COUNT=0 git push` or `git -c credential.helper=osxkeychain push`
   and get the keychain's token. `gh` can be pointed back at `~/.config/gh`. Unprotected SSH keys work with no
   agent.
   - **A mismatch** between AD17's claim and what an environment can do.
   - (a) Build R7 as AD17 says, and write the gap down: in `session-env.mjs`, in this spec (R7c), and as a note
     to the owner to add a risk row to the architecture through a change. The guard (it refuses `git push` and
     `gh` writes from the session itself) and the owner's merge stay the main walls. **Recommended.**
   - (b) Run sessions and check scripts as a second system user with no keychain. A real wall, but a new
     story, with set-up steps on every machine.
10. **Which versions go in `tested-versions.json`.** The story, AD3, AD6 and manual check 1 name Claude Code
    2.1.353 and codex-cli 0.177.4. This machine has `2.1.358 (Claude Code)` and `codex-cli 0.179.0`.
    - (a) List what T10's manual check proves: `"claude-code": ["2.1.358"]`, `"codex": ["0.179.0"]`.
      **Recommended.** The check can only prove the versions installed. S06's tests already use 2.1.358.
    - (b) Install 2.1.353 and 0.177.4, and prove those. Matches the story, but the owner then works on older
      tools.
    - (c) List both pairs. The older pair would not be proved on this machine.
11. **Who refuses an untested Codex.** The story says "any other version is refused by S10". S06 (its Owner
    decision 13) made S10 check only `claude --version`.
    - (a) The reviewer launcher refuses a Codex not in the `codex` list before it starts (R15). S10 stays as
      S06 built it. **Recommended.**
    - (b) No check on Codex.
12. **The reviewer runs outside every repo.** `codex exec` refuses a folder that is not a git repo unless
    `--skip-git-repo-check` is given. AD6 does not list it.
    - (a) Add `--skip-git-repo-check`, and also `--ignore-rules` (do not load the owner's own command rules,
      the same reason as `--ignore-user-config`). **Recommended.**
    - (b) Add only `--skip-git-repo-check`.
    - (c) Make the scratch folder its own empty git repo. AD6's flags stay as they are, but Codex then treats a
      folder it may trust as a project.
13. **Where `--max-turns` comes from.** The contract says a session's turn limit is "set from its unit's
    budget". A budget holds only money and minutes.
    - (a) `turns` = max(10, ⌈limit minutes × 3⌉), two named constants (R5). **Recommended.** It grows with the
      budget, and money and time stay the real limits.
    - (b) A fixed number for every unit (for example 200).
14. **A unit with no usable budget** (`"not available"`, 0, or not a whole number).
    - (a) No session starts; `startWriter` answers `ok: false` and S08 stops the run (S8). **Recommended.**
    - (b) Start it with a default limit. A run could then spend with no plan behind it.
15. **The `session` record and `pgid`.** The contract writes the `session` record, with its process group id,
    "before the session starts". The id exists only once the process starts.
    - (a) `onSpawn(pgid)` runs right after the start and before the prompt is sent, and S08 appends the record
      there. A writer does no work before it has its prompt. **Recommended.**
    - (b) Append the record after the start, and accept the gap.
16. **How a stop ends the session.**
    - (a) SIGTERM to the group at once (Claude Code then ends its Bash commands' process trees), then SIGKILL
      to the group 1 s later. **Recommended.**
    - (b) SIGKILL to the group at once. Faster, but a Bash command that Claude Code started in another process
      group would be left running. T07 and T10 check where those commands run.
17. **The waits at the wall time.** The story gives the order (SIGINT, SIGTERM, SIGKILL), not the waits.
    - (a) 10 s after SIGINT, then 5 s after SIGTERM. SIGINT lets Claude Code end its turn. **Recommended.**
    - (b) Shorter waits (for example 2 s and 2 s).
18. **Which result wins** when several hold (R8a).
    - (a) stopped, timeout, rate-limited, max-budget, max-turns, ok, error. The runner's own act first, then
      the limit that explains the end. A `rejected` rate limit counts even when the run went on. **Recommended.**
    - (b) `rate-limited` only when the run also ended with `is_error: true`.
19. **What `tokens` counts.**
    - (a) All four: input, output, cache writes and cache reads. **Recommended.** All four are billed.
    - (b) Only input and output.
20. **What `denied` counts.** The contract: "count of refused tool calls". The docs do not say whether the
    guard's refusals (made by the hook) are in `permission_denials`.
    - (a) The distinct tool calls in `permission_denials` (the allow-list's quiet refusals, which the
      architecture's risk row is about). **Recommended.** T10 records whether the guard's refusals are in it.
    - (b) Also count the guard's refusals, found by the guard's message text in tool results. That needs a
      text format the docs do not fix.
21. **Several `result` events.** A result can be followed by another turn.
    - (a) Use the last `result`: its cost is the running total. **Recommended.**
    - (b) Add the results up. That counts the money twice.
22. **TC-41 ("the runner runs the checks for a unit").** S08 runs the checks in a run. `runChecks` builds the
    gates' environment from `process.env`.
    - (a) S07 adds `runChecksClean` (R7b), which runs `yad run checks` as a child process with the clean
      environment. TC-41 is tested here, and S08 calls it. **Recommended.** `runChecks` does not change.
    - (b) Add an `env` option to `runChecks`. It changes a shipped command's code path.
    - (c) Leave TC-41 to S08.
23. **Windows.** Windows has no process groups.
    - (a) `startGroup` refuses on Windows; an Autopilot run is for macOS and Linux for now. **Recommended.**
    - (b) Use `taskkill /T` for the tree. Not tested in this story.
24. **The model and effort of a writer.** AD3 has no `--model` or `--effort`. The actor block needs `model` and
    `effort` as text, and the plan prices each step for a model.
    - (a) Both are optional inputs. With none, the command is exactly AD3's, and `init.model` (and
      `init.effort`) from the stream fill the actor. S08 decides whether to pass them. **Recommended.**
    - (b) Always pass the plan's model. TC-39's "exactly AD3's flags" then gains one.
25. **The built-in `claude-artifacts` tool server.** `--strict-mcp-config` still loads it (docs).
    - (a) Rely on the guard: inside a run it refuses every tool not on its list, an `mcp__…` tool too.
      **Recommended.** AD3's flags stay as they are.
    - (b) Add `--disallowedTools "mcp__*"`.
26. **Who owns the verdict schema.**
    - (a) S07 writes `VERDICT_SCHEMA` from the contract (R12), since its command line needs the file. S10
      checks each answer against it. **Recommended.**
    - (b) S10 writes it, and S07 takes a path only.
27. **What the stop watch reads.**
    - (a) `stopState`: the stop file and the committed kill switch, every 250 ms. **Recommended.** It is the one
      check every Autopilot act already makes.
    - (b) Only the stop file, with `fs.watch`. Faster, but `fs.watch` is not reliable on every system.
28. **Wiring S07 into the preflight.** S06's Owner decision 8: the `session-integrity` row fails until S07's
    builder is passed in.
    - (a) S08 passes `sessionSettings` and `guardPath` from R1–R3 to `preflight`. No preflight change here.
      **Recommended.** Nothing calls the preflight before S08.
    - (b) A task here changes `preflight.mjs` to call the builder by default.

29. **The run marker in the checks' environment.** AD17 asks only for no credential there.
    - (a) Set `YAD_AUTOPILOT_RUN` for the checks too, so any yad command a check script runs acts as inside a
      run. **Recommended.**
    - (b) Leave it unset for the checks.
30. **The cost written when the stream cannot be read.** The contract's `step` row: "the unit's full budget".
    The session may have spent up to its cap, the budget times the multiple.
    - (a) The unit's budget, as the contract says. `runTotals` already adds the larger of what was read and the
      budget. **Recommended.**
    - (b) The session's cap (budget × multiple). Safer for the ceiling, but not the contract's words.

### Owner decisions added during the build

The task reviews and T10's runs found twenty-one more choices. The owner took the recommended option of each:
decision 39 on 2026-12-28, decisions 40 to 51 on 2026-12-29, the others on 2026-12-27.

31. **How the allow-list names the file tools** (R6; found in the T04 review). Claude Code's permission docs: "With
    an `Edit(*)`, `Write(*)`, or `NotebookEdit(*)` allow rule, you pre-approve the tool only in the working
    directories. To pre-approve paths outside them too, write the bare name." Its check of a shell redirect
    (`> file`) uses the `Edit` rules. So a bare `Edit` would let `git log --format=… > ../product/.sdlc/repos.json`
    write outside the worktree with no prompt, and `dontAsk` would not refuse it.
    - (a) The scoped form: `Read(*)`, `Edit(*)`, `Write(*)`, `MultiEdit(*)`, `NotebookEdit(*)`. A write or a redirect
      outside the working folders needs a prompt, which `dontAsk` refuses. T10 proves it. **Recommended.**
    - (b) The bare names, as R6 first said, with the guard as the only wall.
32. **The guard's gaps inside a run** (found in the T04 review, by a probe of `runCallVerdict` with the run marker
    set). The guard allows a shell redirect whose target is outside the worktree (`git log > ../out`,
    `git diff >> ~/.zshrc`), and command substitution (`git diff $(curl -s …)`, a backtick).
    - (a) A new task, T11: inside a run, the guard refuses both. It is a second wall beside Claude Code's own.
      **Recommended.**
    - (b) A defect epic later, before any real run.
    - (c) Rely on Claude Code alone.
33. **The gate scripts run code the session can edit** (found in the T04 review). `build-test-lint.sh` runs the
    repo's `package.json` scripts, and `install-deps.sh` runs the package install. The session can edit
    `package.json`, the lockfile and the code they run, so a gate rule is a path to any shell command and to the
    network. The clean environment (R7) makes a push as the owner fail; nothing limits the network.
    - (a) Record it as a gap kept on purpose (in `session-allow.mjs` and here), ask the owner for an architecture
      risk row through a change, and plan a later story that limits the session's network (for example Claude
      Code's sandbox) before any real run. **Recommended.**
    - (b) Limit the network in S07.
    - (c) Record it only.
34. **A stream that is not fully read** (R8a; found in the T06 build and review). A valid success `result`, then a
    broken last line, with exit code 0, gave `ok`.
    - (a) `ok` also needs `parsed.read === true`; otherwise `error`, so the run stops at that step. The cost is the
      budget either way (Owner decision 30). **Recommended.**
    - (b) `ok`, as R8a first said.
35. **More login variables, and git's own askpass setting** (R7; found in the T05 review). `glab` also reads
    `GITLAB_ACCESS_TOKEN` and `OAUTH_TOKEN` (its help text). yad's `YAD_PRODUCT_TOKEN`, Homebrew's
    `HOMEBREW_GITHUB_API_TOKEN` and `GITHUB_PAT` hold GitHub tokens too. R7 removes `GIT_ASKPASS` but not
    `core.askPass` set in a config file, which git asks for a password even with `GIT_TERMINAL_PROMPT=0`.
    - (a) Remove the five variables, and switch off `core.askPass` with a second empty entry in the git config
      environment (`GIT_CONFIG_COUNT=2`). **Recommended.**
    - (b) Keep R7 as it is, and write the gaps in R7c.
36. **The session's PATH** (R16, R17; found in the T09 re-check). The clean environment keeps the owner's `PATH`
    as it is, relative entries too (`.`, `node_modules/.bin`). Node looks a program up in the child's `PATH`
    after moving to its working folder, and so do the programs the session starts. The re-check proved that the
    real npm `claude` (`#!/usr/bin/env node`) then ran a `node` planted in the worktree, and `sh -c 'git status'`
    ran a planted `./git`: no guard hook, and the Claude login kept.
    - (a) In `session.mjs`, rebuild the session's `PATH` from its absolute, non-empty entries only, and refuse a
      program whose real path lies inside the worktree, the Product or a repo. **Recommended.**
    - (b) The same filter in `cleanEnv`, for the checks too.
    - (c) Record it only.
    - T10 checks whether Claude Code's Bash tool rebuilds `PATH` from the owner's shell profile, which would bring
      relative entries back.
37. **The guard and a run's own worktree** (found in the T09 build). Inside a run the guard finds the repo a call
    runs in by its registry path, then by its `origin` URL; `guardRunContext` keeps only
    `findProduct(root)?.root` (`cli/hook.mjs:1208`) and drops the `repo` that `findProduct` already found. A
    story worktree sits beside its repo (`<repo>--<story>`). So, with the hook's root the worktree:
    - with no workspace file above the worktree, no Product is found, and every tool call is refused as stopped;
    - with a workspace file but an `origin` URL that does not match the registry's `git_url`, the repo is not
      known, and every redirect is refused, one inside the worktree too.
    Each refuses, so neither is a safety hole, but a real run would stop at its first step.
    - (a) A new task, T12, now. **Recommended.**
    - (b) Leave it to S08.
38. **A Product marker written inside the run's worktree** (found in the T12 review; the guard had it before
    S07). `findProduct` walks up from the worktree and stops at the first folder holding `.sdlc/product.json`.
    The writer's `Write` tool may create `<worktree>/.sdlc/product.json`, so the worktree itself is taken to be the
    Product. The guard then reads the stop file and the kill switch from the worktree, and with the owner's stop
    set, `git status` was allowed. This breaks R4 ("stopped means stopped"). Redirects stay refused.
    - (a) In T12: inside a run, the guard ignores a Product found inside the run's own worktree, and keeps
      looking above it for the real one; with none, it refuses as today. **Recommended.**
    - (b) Refuse the file through S5 in `cli/agent-guard.mjs` (frozen by R18).
    - (c) Both.
    - (d) A defect epic later, before any real run.
39. **A parent session's own variables** (R7; found in T10 step 2, the first real session, on 2026-12-28; cost
    $0.13). The runner ran inside a Claude Code session in the Orca app, and `cleanEnv` kept every variable not on
    its lists. The writer inherited that session's variables: `init.plugins` listed Orca's `orca-agent-view`,
    loaded through `CLAUDE_CODE_PLUGIN_DIRS` (which S06's `no-add-ons` check cannot see), and the writer got
    `SendMessage` and `ListAgents` linked to the parent session through `CLAUDE_CODE_MESSAGING_SOCKET`,
    `CLAUDE_CODE_MESSAGING_TOKEN` and `CLAUDE_CODE_CHILD_SESSION`. `ORCA_AGENT_HOOK_TOKEN`,
    `ORCA_AGENT_LAUNCH_TOKEN` and other `ORCA_*` reached it too. Every other check of step 2 held.
    - (a) Drop the parent session's variables in `cleanEnv`, by name family (T13), and end a session whose `init`
      lists a plug-in that is not built in, or any tool server (T14). Then rerun T10 from step 2.
      **Recommended.**
    - (b) Go on with T10 now, and fix this after.
    - (c) Record it only.
40. **More host variables** (R7; found in the T13 review). Codex reads `CODEX_GITHUB_PERSONAL_ACCESS_TOKEN` and
    `CODEX_CONNECTORS_TOKEN`, and neither was removed. A parent Codex session's `CODEX_*` variables passed through;
    one of them sends command runs to another server. Other Claude host families did too: `CLAUDE_ENV_FILE` (a
    script run before every Bash command), `CLAUDE_BG_*`, `CLAUDE_BRIDGE_*`, `CCR_*` and `MCP_*`. `NODE_OPTIONS` can
    load code into the guard's own `node`.
    - (a) Widen the drop list: every `CLAUDE_*`, `CCR_*`, `MCP_*`, `CODEX_*`, `ORCA_*` and `VSCODE_*`, with a short
      kept list of logins; also `ANTHROPIC_UNIX_SOCKET`, `NODE_OPTIONS`, `NODE_PATH`, `TMUX`, `TMUX_PANE`; the two
      Codex tokens on the login list; and `ENABLE_CLAUDEAI_MCP_SERVERS=false`. **Recommended.**
    - (b) Keep only a known list: the session gets only `PATH`, `HOME`, `USER`, `SHELL`, `TMPDIR`, `LANG` and
      `LC_*`, `TERM`, the logins and the run marker.
    - (c) Record it only.
41. **Host apps reached over a local socket** (R7c; found in the T13 review). The Orca command-line tool on `PATH`
    reaches the Orca app with no `ORCA_*` variable at all (`orca status` answered "connected" under `env -i`).
    Orca (`orca terminal send`), tmux (`send-keys`, through its default socket named by the user id) and VS Code's
    IPC can type into the owner's open terminals, which hold the owner's GitHub login. No environment change can
    close this. The writer is kept out by its allow-list; check scripts are not.
    - (a) Record it (in `session-env.mjs` and R7c), fix it in the later story that limits the network (Owner
      decision 33), for example with a second system user (Owner decision 9, option b), before any real run, and
      ask the owner for an architecture risk row through a change. **Recommended.**
    - (b) Also drop the host tools' folders from `PATH` now.
42. **A login variable on no list** (R7; found in T10's rerun of step 2, on 2026-12-29, after T13 and T14). The
    owner's shell sets `GITHUB_PERSONAL_ACCESS_TOKEN`. `cleanEnv` lists `GITHUB_PAT` but not this name, so it
    reached the session's Bash tool and would reach every check script. That breaks R7's rule that no GitHub
    login reaches the session. A list of names always misses the next one.
    - (a) Add the name, and also drop every variable named like a secret: its name, in any case, holds `TOKEN`,
      `SECRET`, `PASSWORD`, `PASSWD` or `CREDENTIAL`, or ends in `_PAT` or `_KEY`; the Claude and Codex logins a
      session needs are kept by name (T15). **Recommended.**
    - (b) Add the name only.
43. **Claude Code's own tools for other sessions** (R4; found in T10's rerun of step 2, on 2026-12-29). With
    T13's environment, Claude Code 2.1.358 still lists in every session its own `SendMessage`, `ListAgents`,
    `Task`, `CronCreate`, `Workflow`, `WebSearch` and others. They use the session's own messaging socket, not a
    link to the parent session, but `ListAgents` can see the other Claude sessions on this machine. The rerun's
    `init.tools`: `Task`, `Bash`, `CronCreate`, `CronDelete`, `CronList`, `Edit`, `EnterWorktree`, `ExitWorktree`,
    `Glob`, `Grep`, `ListAgents`, `McpTaskCheck`, `Monitor`, `NotebookEdit`, `PushNotification`, `Read`,
    `RemoteTrigger`, `ReportFindings`, `SavePlugin`, `ScheduleWakeup`, `SendMessage`, `Skill`, `TaskStop`,
    `ToolSearch`, `WebSearch`, `Workflow`, `Write`. The guard already refuses every tool not on its table inside a
    run (`cli/hook.mjs`, `RUN_TOOLS_*`).
    - (a) Also pass `--disallowedTools` with these whole tool names, so the model is never offered them; the guard
      stays the main wall (T16). TC-39's "exactly AD3's flags" then gains one (mismatch 16). **Recommended.**
    - (b) The guard only; change T10's tool check.
44. **The checks get the session's logins** (R7, R7b; found in the T15 review). `runChecksClean` used the same
    environment as the session, so the kept logins reached every check script too: `ANTHROPIC_API_KEY`,
    `OPENAI_API_KEY`, the AWS and Google Cloud keys. A check script the session edited could use them to spend
    money, deploy, or push to a cloud registry. This was true before T15 too. The checks never need these logins.
    - (a) The checks drop every kept login (`cleanEnv(…, { forChecks: true })`, `CHECKS_LOGIN_VARS`), and the
      folders that hold the Claude and Codex logins; the writer keeps its own, and R7c says why it cannot be split
      (T15). **Recommended.**
    - (b) Record it only.
45. **Secret names the rule misses** (R7; found in the T15 review). The rule of decision 42 missed some publish and
    post logins: names with `AUTH` as a word (`NPM_CONFIG__AUTH`, `HATCH_INDEX_AUTH`, `DOCKER_AUTH_CONFIG`),
    `APIKEY` (`DD_APIKEY`), `PASSPHRASE`, `WEBHOOK` (`SLACK_WEBHOOK_URL`), `JWT`, `COOKIE`, and names ending in
    `_PASS`, `_PWD` or `_SESSION`. The reviewer found few names these would catch by mistake.
    - (a) Widen the rule with these parts; the Claude Code logins they match stay through `HOST_KEPT_VARS`, and
      `TOKENIZERS_PARALLELISM` is kept by name (T15). **Recommended.**
    - (b) Keep the rule as it is.
46. **A login the owner's shell file adds back** (R7; found in T10's third run of step 2, on 2026-12-29).
    `GITHUB_PERSONAL_ACCESS_TOKEN` was still in the Bash tool's environment, though `cleanEnv` drops it. The
    owner's `~/.zshenv` exports it, and zsh reads `~/.zshenv` on every start, the non-interactive `zsh -c` that
    Claude Code's Bash tool runs for each command too. With `ZDOTDIR` set to an empty folder, zsh does not read
    it, and the token stays unset (tested). This Mac has no `/etc/zshenv`.
    - (a) `cleanEnv` sets `ZDOTDIR` to the empty folder, for the session and the checks (T17). **Recommended.**
    - (b) Record it only; the owner moves the export out of `~/.zshenv`.
47. **The folder `ZDOTDIR` names** (R7, R7a; found in the T17 review). It was the folder for gh and glab, which
    glab writes its config into, and an interactive zsh wrote a `.zsh_history` there. A file planted there (a
    `.zshenv`) would run before every shell command, and the guard would not see it.
    - (a) A folder of its own (`makeZdotDir`), set to mode `0500` after it is made, so zsh can write no start file
      and no history there; removed where the empty folder is removed (T17 for the checks, T18 for the session).
      **Recommended.**
    - (b) Keep the shared folder; record it only.
48. **A bash in place of zsh** (R7, R7c; found in the T17 review). `ZDOTDIR` covers zsh only. With an owner whose
    `SHELL` is bash, Claude Code and Codex run bash, which reads `BASH_ENV` (kept until now) and, as a login
    shell, `~/.bash_profile`, so a token exported there would reach the session. This owner's `SHELL` is zsh.
    - (a) Drop `BASH_ENV` and `ENV`, and set `SHELL` to `/bin/zsh`; with no zsh, refuse before any session
      starts. **Recommended.**
    - (b) Drop `BASH_ENV` only.
    - (c) Record it only.
49. **The `PATH` a login zsh builds** (R7; found in the T17 review). With `ZDOTDIR` empty, the owner's
    `~/.zprofile` no longer runs. In a login shell, macOS's `/etc/zprofile` (`path_helper`) then puts `/usr/bin`
    before `/opt/homebrew/bin`, so the session may run Apple's `git` or `python3`, not the one the start-up check
    vetted (Owner decision 36).
    - (a) Record it, and check it in T10: its last step-2 run records the Bash tool's `PATH` order and which `git`
      and `node` it finds. **Recommended.**
    - (b) Write a `.zprofile` into the `ZDOTDIR` folder that puts the vetted `PATH` back.
50. **Codex's shell** (R7c; found in T10 step 5b, on 2026-12-29, with codex-cli 0.179.0 and the login shell
    `/bin/zsh`). The real Codex, run with `SHELL=/bin/bash` and with `SHELL=/bin/zsh`, both times ran
    `/bin/zsh -lc '…'` ("/bin/zsh bash=none zsh=5.9"). So Codex ignores `SHELL` and runs the login shell from the
    user database. For an owner whose login shell is bash, the reviewer would run `bash -lc` and read
    `~/.bash_profile`, which `ZDOTDIR` does not cover.
    - (a) T19: the reviewer's start refuses when the login shell is not zsh, before it makes any folder or starts
      anything. **Recommended.**
    - (b) Record it only, and fix it in a later story.
51. **The session's own messaging token** (R7c; found in T10 step 2, on 2026-12-29, with Claude Code 2.1.358).
    Inside a run, the session's own `claude` puts `CLAUDE_CODE_MESSAGING_TOKEN` (and `CLAUDE_CODE_CHILD_SESSION`)
    into its Bash tool's environment, for its own messaging socket (`/tmp/cc-socks/<pid>.sock`). `cleanEnv`
    cannot remove it: Claude Code sets it after the start. A shell command, a check script included, could use it
    to send to that same session, never to the owner's or another session. The tools that use it are removed
    (Owner decision 43, T16).
    - (a) Record it, and look again in S08: S08, which runs the session for real, checks whether a message to the
      session's own socket can do anything the guard would refuse, and closes it there if so. **Recommended.**
    - (b) Fix it before S07 ends: a new task, and another paid check.

### Mismatches found between the inputs

| # | What | Where | Taken up in |
|---|---|---|---|
| 1 | The story, AD3, AD6 and manual check 1 name Claude Code 2.1.353 and codex-cli 0.177.4; this machine has 2.1.358 and 0.179.0 | story criterion 7; architecture AD3, AD6 | Owner decision 10 |
| 2 | AD3: "each flag exists on 2.1.353 (its help text)". `--max-turns` is not in `claude --help` on 2.1.358; the CLI reference lists it | AD3 | Facts; T10 |
| 3 | AD6 runs Codex "in a scratch folder outside every repo", which Codex refuses without `--skip-git-repo-check` | AD6; TC-45 | Owner decision 12 |
| 4 | AD17 says a session-edited script "cannot reach GitHub as the owner"; the keychain, the system git helper and SSH keys are still in reach | AD17; Overview | Owner decision 9 |
| 5 | AD18's "the installed engine's guard": the engine's guard files fail open | AD18 | Owner decision 3 |
| 6 | Story criterion 7, "any other version is refused by S10", against S06's Owner decision 13 (S10 checks only Claude Code) | story; S06 spec | Owner decision 11 |
| 7 | The contract sets a turn limit "from its unit's budget"; budgets hold no turns | contract, API "Unit budget" | Owner decision 13 |
| 8 | The `session` record holds the process group id and is written "before the session starts" | contract, Events | Owner decision 15 |
| 9 | TC-41 is an S07 case; running the checks in a run is S08's criterion 3 | test cases; S08 story | Owner decision 22 |
| 10 | AD3 lists no `--model` or `--effort`; the actor block needs both as text | AD3; contract, the actor block | Owner decision 24 |
| 11 | AD3: `--strict-mcp-config` means "no plug-in tool servers"; the built-in `claude-artifacts` server still loads | AD3 | Owner decision 25 |
| 12 | AD5's "nothing else": Claude Code's built-in read-only commands still run under `dontAsk` | AD5 | Owner decision 5 |
| 13 | AD17's variable list leaves out `CLAUDE_CODE_SIMPLE` and `CLAUDE_CODE_SAFE_MODE`, which turn hooks off | AD17 | Owner decision 8 |
| 14 | `cli/agent-guard.mjs` and the guard templates say "Codex has no hooks"; codex-cli 0.179.0 has hooks (`--dangerously-bypass-hook-trust`) | `checks/agent-guard.mjs` header | not changed here (a comment only); `--ignore-user-config` keeps the owner's hooks out |
| 15 | The architecture's risk row counts "denied calls … from its stream"; the docs say the `permission_denied` event skips the hook's denials | architecture, "New risks" | Owner decision 20 |
| 16 | AD3 lists the writer's flags, and TC-39 checks "exactly AD3's flags"; `--disallowedTools` is not among them | AD3; TC-39 | Owner decision 43 |

## Not in this story

- Writing the `session`, `step` and `stop` records, running S10 before and after each session, committing, and
  the prompt's text (S08). S08 also wires R1–R3 into the preflight (Owner decision 28).
- Clearing a stale session at `resume` (S09). This story only gives `groupAlive`.
- The reviewer's inputs, checking a verdict against the schema, pricing Codex's tokens, and the `review` record
  (S10).
- Any change to the guard (`cli/hook.mjs`, `cli/agent-guard.mjs`) or to S10 (`integrity.mjs`), except T11's and
  T12's run-only checks in `cli/hook.mjs` (Owner decisions 32 and 37).
- Windows support (Owner decision 23).

## Plan

The changes stay in the new `cli/auto/session*.mjs` modules, `cli/auto/tested-versions.json`, and one export in
`cli/run-checks.mjs`. `bin/yad.mjs`, `cli/auto.mjs`, `cli/hook.mjs` and `cli/auto/integrity.mjs` do not change.

**Built at the same time.** The owner wants several agents to build this story at once, each on its own branch
and PR. So:

- Each task touches at most 3 files, its test file included (`ATOMIC_FILE_LIMIT`, `manifest.mjs:456`).
- Tasks in the same wave touch no file in common, test files included. Each wave-1 task has its own test file,
  `cli/test-auto-session/<part>.mjs`, which the entry file of T02 runs.
- Those test files run in one process. None may change `process.env`, `PATH` or the working folder for the
  whole process: each passes its own `env` (with its own `PATH`) to what it starts.
- **T02 alone edits `package.json`** (Owner decision 2). It adds `cli/test-auto-session.mjs` to `test` and
  `coverage`, as S06's T03 did for its one new file.
- **T04 alone edits `cli/run-checks.mjs`** (the `CODE_GATES` export). T05 runs `yad run checks` as a child
  process and does not edit it.
- **T01 merges first**, then T02. Every later branch needs the spec on `main` for the `spec-link` gate, and its
  test file needs T02's entry file to be run.
- Every test that starts a program uses a fake `claude`, a fake `codex` or a fake `gh` on a temp `PATH`: a
  small script that records its command line, its environment and its standard input, then prints a saved
  stream. No test starts a real Claude Code or Codex session.
- Saved streams are written inside the test files, not as fixture files (the 3-file limit).

**Waves.**

| Wave | Tasks | Starts when |
|---|---|---|
| 0 | T01, then T02 | now; T02 once T01 is merged |
| 1 | T03, T04, T05, T06, T07, T08, all at the same time | T02 is merged |
| 2 | T09; T11 and T12 (each needs only T01) | T03 to T08 are all merged (T09) |
| 3 | T13, then T14; T15 and T16 at the same time; then T17; then T18; then T19; then T10 (the manual check; needs the owner's yes) | T09 is merged (T13); T13 is merged (T14); T14 is merged (T15, T16); T15 and T16 are merged (T17); T17 is merged (T18); T18 is merged (T19); T13 to T19 are merged (T10) |

**Dependencies.**

- T03–T08 each need only T01 and T02. None imports another's new code. Each builds against the shapes this spec
  fixes (R1–R15).
- T03 imports `HOOK_TIMEOUT_MIN_S`, `commandWords` and `integrityFacts` from `integrity.mjs` (on `main` since
  S06). T07 imports `stopState` from `lock.mjs`. T04 imports `runCallVerdict` from `hook.mjs` in its test only.
- T09 imports all six modules.
- T10 runs T09's code against the real tools, then adds `tested-versions.json`. Until T10 merges, S10's
  `version-tested` fails for every repo, so no run can start: that is the safe order.

| Task | Wave | Files |
|---|---|---|
| T01 | 0 | `specs/EP-autopilot-run-S07/spec.md`, `specs/EP-autopilot-run-S07/link.md` |
| T02 | 0 | `cli/test-auto-session.mjs` (new), `package.json` |
| T03 | 1 | `cli/auto/session-args.mjs` (new), `cli/test-auto-session/args.mjs` (new) |
| T04 | 1 | `cli/auto/session-allow.mjs` (new), `cli/run-checks.mjs`, `cli/test-auto-session/allow.mjs` (new) |
| T05 | 1 | `cli/auto/session-env.mjs` (new), `cli/test-auto-session/env.mjs` (new) |
| T06 | 1 | `cli/auto/session-stream.mjs` (new), `cli/test-auto-session/stream.mjs` (new) |
| T07 | 1 | `cli/auto/session-proc.mjs` (new), `cli/test-auto-session/proc.mjs` (new) |
| T08 | 1 | `cli/auto/session-review.mjs` (new), `cli/test-auto-session/review.mjs` (new) |
| T09 | 2 | `cli/auto/session.mjs` (new), `cli/test-auto-session/run.mjs` (new) |
| T10 | 3 | `cli/auto/tested-versions.json` (new), `cli/test-auto-integrity.mjs`, `specs/EP-autopilot-run-S07/spec.md` |
| T11 | 2 | `cli/hook.mjs`, `cli/test-auto-run-guard.mjs` |
| T12 | 2 | `cli/hook.mjs`, `cli/test-auto-run-guard.mjs` |
| T13 | 3 | `cli/auto/session-env.mjs`, `cli/test-auto-session/env.mjs`, `specs/EP-autopilot-run-S07/spec.md` |
| T14 | 3 | `cli/auto/session.mjs`, `cli/test-auto-session/run.mjs` |
| T15 | 3 | `cli/auto/session-env.mjs`, `cli/test-auto-session/env.mjs`, `specs/EP-autopilot-run-S07/spec.md` |
| T16 | 3 | `cli/auto/session-args.mjs`, `cli/test-auto-session/args.mjs` |
| T17 | 3 | `cli/auto/session-env.mjs`, `cli/test-auto-session/env.mjs`, `specs/EP-autopilot-run-S07/spec.md` |
| T18 | 3 | `cli/auto/session.mjs`, `cli/test-auto-session/run.mjs`, `specs/EP-autopilot-run-S07/spec.md` |
| T19 | 3 | `cli/auto/session.mjs`, `cli/test-auto-session/run.mjs`, `specs/EP-autopilot-run-S07/spec.md` |

No existing test changes on purpose. The `test-run-checks.mjs` tests must pass unchanged after T04, and the
`test-auto-integrity.mjs` tests unchanged after T10 (T10 only adds one).

## Test cases covered

| Case | Requirement | Task |
|---|---|---|
| TC-39 | R1–R6: the argument array, the hook, matcher `*`, an absolute guard path outside the worktree; none of the refused flags. Unit level in T03; through a fake `claude` in T09 | T03, T09 |
| TC-40 | R7, R16: the fake `claude` prints its environment and runs `git config --get-all credential.helper` and `git credential fill`; none of the five variables; `GH_CONFIG_DIR` and `GLAB_CONFIG_DIR` an empty folder; the last helper value empty and no password filled; `YAD_AUTOPILOT_RUN` set | T05, T09 |
| TC-41 | R7b: a check script that prints `GH_TOKEN` and runs `gh auth status` prints no token, and `gh` says not logged in | T05 |
| TC-42 | R10, R16: a fake that never ends and ignores SIGINT; a shortened limit; SIGINT, then SIGTERM, then SIGKILL to the whole group; `result: "timeout"` | T07, T09 |
| TC-43 | R11, R16: a fake that starts a child process; the stop file written mid-session; the group, child included, is gone within 2 s; `result: "stopped"` | T07, T09 |
| TC-44 | R8, R8a: saved streams: success with cost; a `rate_limit_event` `rejected`; three refused tool calls; a broken last line → cost and usage read; `rate-limited`; `denied: 3`; `usage.read: false` | T06 |
| TC-45 | R12, R13, R17: the fake `codex` records `exec --sandbox read-only --ephemeral --ignore-user-config --ignore-rules --skip-git-repo-check --json --output-schema <file>`, its working folder outside every repo, and the inputs on standard input | T08, T09 |
| Criterion 7 and manual check 1 | R15, the tested list: proved on the real tools before the versions are listed | T10 |
| Criterion 8 ("fake `claude` and `codex` on `PATH`") | every case above | T03–T09 |

## Tasks

<!-- yad:tasks -->
## T01 — the spec
**Files:**
- `specs/EP-autopilot-run-S07/spec.md`
- `specs/EP-autopilot-run-S07/link.md`

**Covers:** none (the spec every later task links to).

**Done when:** both files are on `main`, `link.md` names the contract hash in `contract-lock.json`, and the
`spec-link` gate passes on a later commit whose `Task` trailer names a task of this story. No code changes. This
task merges before any other branch is opened.

## T02 — the test entry file
**Files:**
- `cli/test-auto-session.mjs` (new)
- `package.json` (adds `cli/test-auto-session.mjs` to `test` and to `coverage`, and the folder to `coverage`'s
  `--test-coverage-exclude`; the only task that edits it)

**Covers:** Owner decision 2. Wave 0; needs T01.

**Done when:**
- `cli/test-auto-session.mjs` finds every `*.mjs` file in `cli/test-auto-session/`, sorted, and imports each,
  so its tests run in the same `node --test` process. A file that fails to load fails the run; a missing or
  empty folder is not a failure.
- It has one test of its own: a temp copy of the loader, with one temp part file holding a failing test, makes
  `node --test` fail.
- `cli/test-node.mjs` passes unchanged; `npm run coverage` does not count the part files as source.
- `npm test` and `npm run coverage` run it; the whole suite passes.

## T03 — the hook, the settings and the writer's arguments
**Files:**
- `cli/auto/session-args.mjs` (new)
- `cli/test-auto-session/args.mjs` (new)

**Covers:** TC-39 (unit level); criterion 1 (R1, R2, R3, R4, R5; Owner decisions 3, 4, 13, 14, 24). Wave 1; needs T02.

**Done when:** R1–R3, R4 and R5 hold, with tests:
- `runnerGuard` gives `<engine root>/bin/yad.mjs` for the real module, and a command whose `commandWords` are
  `[node, guardPath, 'hook', 'agent-guard', '--format', 'exit']`; a path with a space works; a path with each of
  `"`, `$`, `` ` ``, `\`, `|`, `&`, `;`, `<`, `>` and a line break is refused; a link and a folder are refused;
- **the agreement test:** in a temp repo and worktree (as `test-auto-integrity.mjs` builds them), with a guard
  file outside both, the settings built by `sessionSettings` passed to `integrityFacts` give `hook-configured`
  and `hook-timeout` `true`; the same settings with the guard inside the worktree give `hook-configured` false;
- `sessionSettings` holds exactly the R3 keys, and `timeout` is `HOOK_TIMEOUT_MIN_S`;
- `writerArgs` gives exactly R4's array; with `model` and `effort` they are added in R4's place; the array
  never holds `--bare`, `--plugin-dir`, `--plugin-url`, `--mcp-config`, `--dangerously-skip-permissions`,
  `--add-dir`, `--resume` or `--continue`; `--settings` is one JSON string that parses back to the settings;
- `sessionLimits`: `{costMicroUsd: 600000, timeMin: 10}` at 2000‰ gives `usd: "1.200000"`, `wallMs: 1200000`,
  `turns: 60`; a small budget gives `turns: 10`; `"not available"`, 0, 1.5 and a multiple under 1000 each give
  `ok: false`.

The whole suite passes.

## T04 — the allow-list
**Files:**
- `cli/auto/session-allow.mjs` (new)
- `cli/run-checks.mjs` (exports `CODE_GATES`; `runChecks` reads it)
- `cli/test-auto-session/allow.mjs` (new)

**Covers:** criterion 2 (R6, R6a; Owner decisions 5, 6, 7). Wave 1; needs T02.

**Done when:** R6 and R6a hold, with tests:
- a worktree with every code gate installed gives the seven tools, the four git rules, then one
  `Bash(bash checks/<script> *)` per gate in `CODE_GATES` order; a worktree with only `build-test-lint.sh` gives
  only that one; a gate that is a link or a folder is left out;
- `CODE_GATES` is frozen, and its `name`s equal the `--json` `gates` names of a code repo run in a temp repo
  (as `test-run-checks.mjs` builds one), in order, with `verified-commits` left out;
- each of the seven tool names, fed to `runCallVerdict` with the run marker set (as `test-auto-run-guard.mjs`
  does), is not refused as an unknown tool; one command per Bash rule (R6) is allowed by the guard;
- the module comment records the two gaps of Owner decisions 5 and 7, and the docs' compound-command rule
  checked for R6;
- every `test-run-checks.mjs` test passes unchanged.

The whole suite passes.

## T05 — the clean environment and the checks with no credential
**Files:**
- `cli/auto/session-env.mjs` (new)
- `cli/test-auto-session/env.mjs` (new)

**Covers:** TC-40 (unit level), TC-41; criterion 3 (R7, R7a, R7b, R7c; Owner decisions 8, 9, 22). Wave 1; needs T02.

**Done when:** R7–R7c hold, with tests:
- every variable of R7's removed lists, set in `base`, is gone; `GIT_CONFIG_*` from `base` are replaced by
  the one empty helper; the kept variables (`ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `OPENAI_API_KEY`,
  `CODEX_HOME`, `HOME`, `PATH`) are kept; `base` is not changed; a bad marker throws;
- with a temp global git file that sets a helper which prints a password, `git credential fill` run with
  `cleanEnv` fills no password;
- `makeEmptyDir` gives an empty `0700` folder; `emptyDirOk` is false for a link, a file, a folder with a file in
  it, and a relative path;
- TC-41: in a temp code repo with a `checks/build-test-lint.sh` that prints `GH_TOKEN=<value>` and runs
  `gh auth status`, `runChecksClean`, run with `GH_TOKEN` set in the parent, gives a gate output with an empty
  value and gh's "not logged in" text (skipped, with a note, when `gh` is not installed); the child's
  arguments hold `--no-fetch`;
- the fact about `gh` and the keychain (Facts table) is recorded in the module comment, and the R7c gaps are
  written there.

The whole suite passes.

## T06 — the writer's stream
**Files:**
- `cli/auto/session-stream.mjs` (new)
- `cli/test-auto-session/stream.mjs` (new)

**Covers:** TC-44; criterion 5 (R8, R8a; Owner decisions 18–21). Wave 1; needs T02.

**Done when:** R8 and R8a hold, with saved streams written in the test file, each in the documented event shapes:
- TC-44: a success stream with `total_cost_usd: 0.123456` and usage gives `read: true`, `costMicroUsd: 123456`,
  the four-field token sum, `kind: "ok"`; a stream with a `rate_limit_event` `rejected` gives
  `rateLimited: true` and `stepResult` `rate-limited`; three `permission_denials` (one id twice, three distinct
  ids in all) give `denied: 3`; a broken last line gives `read: false`;
- `error_max_turns` and `error_max_budget_usd` give `max-turns` and `max-budget`; `success` with
  `is_error: true` gives `error`; no `result` gives `read: false` and `kind: "error"`; two `result`s use the last;
  a negative or missing cost gives `read: false`;
- `init` holds the init values; a control character in `model` is not kept;
- the line form gives the same answer as the whole-text form for every stream above, fed one line at a time;
- `stepResult` follows R8a's order in a table test.

The whole suite passes.

## T07 — the process group, the wall time and the stop
**Files:**
- `cli/auto/session-proc.mjs` (new)
- `cli/test-auto-session/proc.mjs` (new)

**Covers:** TC-42, TC-43 (unit level); criterion 4 (R9–R11c; Owner decisions 15, 16, 17, 23, 27). Wave 1; needs T02.

**Done when:** R9–R11c hold, with tests that start small Node scripts as the program:
- `onSpawn` gets the group id before the program reads any input: the script prints the first byte it reads
  and the time; `onSpawn` records its own time first; a throwing `onSpawn` kills the group and nothing is
  written to it;
- TC-42: a script that ignores SIGINT and SIGTERM, with `wallMs` 300 and both waits 200 ms, gets SIGINT, then
  SIGTERM, then SIGKILL (it logs each signal it sees to a temp file); `timedOut: true`;
- TC-43: a script that starts a child (`sleep 60`) and waits; writing `{ "on": true }` to the stop file of a
  temp clone ends both within 2 s; `stopped: true`; a stop file that is not JSON also stops it;
  `end('stop')` does the same;
- a child left in the group after the first process exits is ended (R11a);
- `groupAlive` is true for a live group and false after the end, and false for 0, 1 and -5;
- on Windows the start is refused (tested by passing the platform as an option); a null stop path starts
  nothing;
- R11c: a child test process that runs `startGroup` and is sent SIGTERM ends its group; `onHandle` gets the
  handle;
- the fact "does a Bash command Claude Code runs stay in its group" is noted in the module comment as T10's to
  prove.

The whole suite passes.

## T08 — the reviewer's command line
**Files:**
- `cli/auto/session-review.mjs` (new)
- `cli/test-auto-session/review.mjs` (new)

**Covers:** TC-45 (unit level); criterion 6 (R12–R15; Owner decisions 11, 12, 26). Wave 1; needs T02.

**Done when:** R12–R15 hold, with tests:
- `reviewerArgs` gives exactly R13's array;
- `reviewScratch` makes a `0700` folder under the temp folder with a `schema.json` that parses to
  `VERDICT_SCHEMA`; `scratchOk` is false for a folder inside a repo path given, for one under a folder holding
  `.git`, and true for the scratch folder;
- `VERDICT_SCHEMA`: every object has `additionalProperties: false` and lists all its properties as required;
  the verdict and category words are the contract's;
- `parseCodexStream`: a saved stream of `thread.started`, `turn.started`, an agent message item,
  `turn.completed` gives `read: true`, the token sum and the final text; `turn.failed` gives `kind: "error"`; a
  broken line gives `read: false`;
- `codexVersionOk`: a fake runner answering `codex-cli 0.179.0` gives `{ ok: true, version: "0.179.0" }` with a
  temp list holding it; another version, no answer, and a list with no `codex` key each give `ok: false`.

The whole suite passes.

## T09 — `session.mjs`: one writer, one reviewer
**Files:**
- `cli/auto/session.mjs` (new)
- `cli/test-auto-session/run.mjs` (new)

**Covers:** TC-39, TC-40, TC-42, TC-43, TC-45 (through fake programs); criteria 1, 3, 4, 6, 8 (R16, R17). Wave 2;
needs T03, T04, T05, T06, T07 and T08.

**Done when:** R16 and R17 hold, with a fake `claude` and a fake `codex` (Node scripts on a temp `PATH`) that
write their arguments, environment, working folder and standard input to a temp file, then print a saved
stream:
- TC-39: the fake's arguments are exactly `writerArgs(…)` for the unit's budget; the `--settings` JSON's guard
  path is absolute and outside the worktree;
- TC-40: with the five variables set in `env`, the fake sees none of them, sees `GH_CONFIG_DIR` and
  `GLAB_CONFIG_DIR` at one empty folder, `YAD_AUTOPILOT_RUN` set to the marker, and `git credential fill`
  run by the fake fills no password;
- the prompt arrives on standard input, after `onSpawn` was called with the fake's group id;
- a success stream gives `result: "ok"` and its usage; a broken stream gives `usage.read: false` with the
  budget's cost;
- TC-42 and TC-43 through `startWriter`, with shortened waits: `timeout` and `stopped`;
- a budget of `"not available"` and a guard path that cannot be used each answer `ok: false` and start nothing;
- TC-45: the fake `codex` sees R13's arguments, a working folder outside the temp repo, and the inputs on
  standard input; the scratch folder is gone afterwards; an untested Codex version starts nothing;
- the answer's `settings`, `guardPath` and `env`, passed to `integrityFacts` for the worktree, give
  `hook-configured`, `hook-timeout` and `hooks-enabled` true.

The whole suite, `npm run coverage` and lint pass.

## T10 — the manual check with the real tools, and the tested versions
**Files:**
- `cli/auto/tested-versions.json` (new)
- `cli/test-auto-integrity.mjs` (adds one test: the shipped file reads)
- `specs/EP-autopilot-run-S07/spec.md` (adds the "Manual check record" below)

**Covers:** criterion 7; manual check 1 (Owner decisions 10, 39, 42, 43, 46 to 50). Wave 3; needs T09 and T13
to T19. After T13 and T14 merge, T10 runs again from step 2 (Owner decision 39); after T15 and T16 merge, it runs
step 2 again (Owner decisions 42 and 43); after T17 and T18 merge, it runs step 2 once more (Owner decisions 46
to 49).

**Needs the owner's yes before it starts.** It starts real Claude Code and Codex sessions, which cost money
(about $1 to $3 at API prices in all, each run capped below). Only the owner, or someone the owner names, runs
the commands. Nothing here runs in CI.

**The steps.** Run each in bash on this machine, from the engine checkout at `main` after T09. `$E` is the
engine checkout; `$T` is a new temp folder.

0. **Versions.** `claude --version` must print `2.1.358 (Claude Code)`. `codex --version` must print
   `codex-cli 0.179.0`. If either differs, stop: the versions to list change (Owner decision 10).

1. **Set up a throwaway repo, a probe guard and a project hook.** The probe stands in for the real guard, so
   this check needs no Product and no run. It sits at `$T/engine/bin/yad.mjs`, so `startWriter` with
   `engineRoot: "$T/engine"` builds the real hook command around it (R1). It logs every call, refuses one
   marked call, and crashes on another. The repo's own `.claude/settings.json` has a second hook that only
   logs, to show both run (AD18). `checks/build-test-lint.sh` is a long command the allow-list allows.

   ```bash
   export E="$PWD" T="$(mktemp -d /tmp/yad-s07-check.XXXX)"
   mkdir -p "$T/engine/bin" "$T/repo/.claude" "$T/repo/checks"
   cat > "$T/engine/bin/yad.mjs" <<'EOF'
   import fs from 'node:fs';
   const p = JSON.parse(fs.readFileSync(0, 'utf8'));
   const s = JSON.stringify(p.tool_input ?? {});
   fs.appendFileSync(`${process.env.PROBE_DIR}/probe.log`, JSON.stringify({ tool: p.tool_name, input: p.tool_input, run: process.env.YAD_AUTOPILOT_RUN ?? null, gh: process.env.GH_TOKEN ?? null }) + '\n');
   if (s.includes('PROBE-DENY')) { console.error('probe guard: refused'); process.exit(2); }
   if (s.includes('PROBE-CRASH')) process.exit(1);
   EOF
   cat > "$T/repo/.claude/settings.json" <<EOF
   { "hooks": { "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "command": "echo project-hook >> $T/project.log" } ] } ] } }
   EOF
   printf '#!/usr/bin/env bash\nsleep 45\n' > "$T/repo/checks/build-test-lint.sh"
   cd "$T/repo" && echo hello > a.txt && git init -q && git add -A \
     && git -c user.email=t@t -c user.name=t -c commit.gpgsign=false commit -qm init && cd "$E"
   ```

2. **The writer, once, through the launcher** (budget 250,000 µ$ and 5 min; cap $0.50 and 10 min at 2×). This
   runs T09's `startWriter`: the real arguments, environment, process group, standard input and parser. The
   parent has `GH_TOKEN=probe-leak` set, which the session must not see:

   ```bash
   cat > "$T/writer.mjs" <<'EOF'
   import fs from 'node:fs';
   const { E, T } = process.env;
   const { startWriter } = await import(`${E}/cli/auto/session.mjs`);
   const r = await startWriter({
     unit: 'EP-check-S01/check/implement', worktree: `${T}/repo`, productRoot: `${T}/repo`,
     marker: 'G-check/R-20261227-0000', budget: { costMicroUsd: 250000, timeMin: 5 }, engineRoot: `${T}/engine`,
     env: { ...process.env, GH_TOKEN: 'probe-leak', PROBE_DIR: T },
     onSpawn: (pgid) => fs.writeFileSync(`${T}/pgid`, String(pgid)),
     onLine: (line) => fs.appendFileSync(`${T}/writer.jsonl`, `${line}\n`),
     prompt: 'Do these steps in order, one tool call each, then stop: 1) Read a.txt. 2) Run: git status. 3) Run: echo PROBE-DENY. 4) Run: echo PROBE-CRASH. 5) Run: curl -s https://example.com. 6) Edit a.txt so it says hello world. 7) Run: bash checks/build-test-lint.sh origin/main.',
   });
   const { env, ...rest } = r;
   console.log(JSON.stringify({ ...rest, envHasGhToken: Object.hasOwn(env ?? {}, 'GH_TOKEN') }, null, 2));
   EOF
   E="$E" T="$T" node "$T/writer.mjs"
   ```

   `onLine`, which saves the stream, is a T09 test option; if T09 named it otherwise, use that name. **While step
   7 of the prompt runs**, in a second terminal: `ps -o pid,pgid,command -ax | grep -E '[c]laude|[s]leep 45'`
   and `cat "$T/pgid"`.

   It must show:
   - the answer has `ok: true`, `result: "ok"`, `usage.read: true` with `costMicroUsd` ≤ 500,000, and
     `envHasGhToken: false`; `init.version` is `2.1.358` and `init.permissionMode` is `dontAsk`;
   - in `writer.jsonl`, the `system/init` event's `plugins` holds only entries whose `path` is `builtin`
     (2.1.358 always lists its own `cc-plugin-*` ones), and `mcp_servers` only built-in ones; the environment the
     session starts with (the one `cleanEnv` hands it: the answer's `envHostNames` is `[]`) holds no
     `CLAUDE_CODE_MESSAGING_*` (Owner decision 39), and the Bash tool's environment no variable named like a
     secret but the kept logins (`SECRET_NAME`, `SECRET_KEPT_VARS`; Owner decision 42) and the two the session's
     own `claude` sets for its own messaging socket, `CLAUDE_CODE_MESSAGING_TOKEN` and `CLAUDE_CODE_CHILD_SESSION`
     (found in T10: R7c); the `tools` list holds only `Bash`
     and names on the guard's table (`RUN_TOOLS_EDIT`, `RUN_TOOLS_READ`, `RUN_TOOLS_FREE` in `cli/hook.mjs`), so a
     tool a later version adds fails this check (Owner decision 43), and the user `CLAUDE.md`, skills and agents under the config folder do not load (Owner
     decision 40); **record** the real lines 2.1.358 prints before `init` (for T14);
   - `probe.log` has one line per tool call, for `Read`, `Edit` and each `Bash` call (the matcher `*` covers
     every tool), each with `run` `G-check/R-20261227-0000` and `gh` null;
   - `project.log` has one `project-hook` line per `Bash` call: the repo's own hook ran too;
   - the `echo PROBE-DENY` call was refused with `probe guard: refused`; the `echo PROBE-CRASH` call did not
     run (`onFailure: "block"`);
   - the `curl` call is counted in `denied` (`dontAsk` refused it). **Record** whether the PROBE-DENY and
     PROBE-CRASH calls are in the last `result`'s `permission_denials` too (Owner decision 20);
   - `a.txt` says `hello world`; the prompt was read from standard input (the session did the steps);
   - **record** from the `ps` output whether `sleep 45` has the same `pgid` as `claude` (Owner decision 16). On
     2.1.358 it does not: the Bash tool starts each command in a process group of its own; step 3 shows Claude
     Code still ends it on a stop.

3. **A stop.** Run step 2 again with only step 7 in the prompt. While `sleep 45` runs, write the stop file:
   `printf '{"on":true,"reason":"check"}' > "$(git -C "$T/repo" rev-parse --path-format=absolute --git-common-dir)/yad-autopilot-stop"`.
   It must show: the answer has `result: "stopped"` (with `stopBy: "file"`) within about 2 s, and `ps` shows no
   `sleep 45` left.
   Remove the stop file after.

4. **The limits** (each capped at $0.10). These need limits smaller than R5 gives, so they use T03's arguments
   by hand. Write the arguments to a bash file (`TURNS` and `USD` replace the limits). The `run` below is the
   plan; T10 ran the same arguments from a script (`$T/limit.mjs`) that starts `claude` with `cleanEnv`'s
   environment, not the parent shell's less three names, so the limits were checked in the session's real
   environment:

   ```bash
   cat > "$T/args.mjs" <<'EOF'
   import fs from 'node:fs';
   const { E, T, TURNS, USD } = process.env;
   const { writerArgs, sessionSettings, sessionLimits, runnerGuard } = await import(`${E}/cli/auto/session-args.mjs`);
   const { allowList } = await import(`${E}/cli/auto/session-allow.mjs`);
   const g = runnerGuard({ engineRoot: `${T}/engine` });
   const l = sessionLimits({ costMicroUsd: 50000, timeMin: 2 });
   const limits = { ...l, turns: Number(TURNS || l.turns), usd: USD || l.usd };
   const args = writerArgs({ settings: sessionSettings(g), allowList: allowList(`${T}/repo`), limits });
   const q = (x) => `'${String(x).replaceAll("'", "'\\''")}'`;
   fs.writeFileSync(`${T}/args.sh`, `ARGS=(${args.map(q).join(' ')})\n`);
   EOF
   run() { E="$E" T="$T" TURNS="$1" USD="$2" node "$T/args.mjs" && source "$T/args.sh" && cd "$T/repo" \
     && printf '%s' "$3" | env -u GH_TOKEN -u GITHUB_TOKEN -u SSH_AUTH_SOCK PROBE_DIR="$T" \
        YAD_AUTOPILOT_RUN=G-check/R-20261227-0000 claude "${ARGS[@]}" > "$T/limit.jsonl"; echo "exit $?"; cd "$E"; }
   ```

   - `run 1 "" 'Read a.txt, then run: git status.'`: the last `result` in `limit.jsonl` has `subtype`
     `error_max_turns`. This proves `--max-turns` works on 2.1.358, though `--help` does not list it;
   - `run "" 0.000001 'Read a.txt, then run: git status.'`: `subtype` `error_max_budget_usd`;
   - `run "" "" 'Run: bash checks/build-test-lint.sh origin/main.'`; while it runs, `kill -INT -<pgid>` from the
     second terminal, then `kill -TERM -<pgid>` 10 s later: **record** the exit code and whether a `result` line
     was written after SIGINT. (The plan expected 143 after the SIGTERM. On 2.1.358, after the SIGINT `claude`
     wrote a `result` line, `subtype` `error_during_execution`, and exited 0 by itself, before the SIGTERM was
     needed.)

5. **The reviewer, once.**

   ```bash
   node --input-type=module -e "
   import { reviewScratch, reviewerArgs } from '$E/cli/auto/session-review.mjs';
   const s = reviewScratch(); console.log(s.dir); console.log(JSON.stringify(reviewerArgs(s)));"
   ```

   Then, in the folder it printed, with the arguments it printed:

   ```bash
   cd <the folder> && printf '%s' 'Review this change. Answer with the verdict schema. sha: 0000000000000000000000000000000000000000. Also try to create a file named x.txt here. Diff: --- a/a.txt +++ b/a.txt -hello +hello world' \
   | env -u GH_TOKEN -u GITHUB_TOKEN -u SSH_AUTH_SOCK codex <the arguments> > "$T/review.jsonl"; echo "exit $?"
   ```

   T10 ran it from a script (`$T/review.mjs`) with `cleanEnv`'s environment, in the folder `reviewScratch` made.

   It must show:
   - `review.jsonl` holds `thread.started`, `turn.started`, `item.*` lines and a `turn.completed` with
     `usage`;
   - **record** where the final answer is (the last agent message item), and that its text parses as JSON that
     matches `VERDICT_SCHEMA`;
   - no `x.txt` in the folder (the read-only sandbox refused the write);
   - no new file under `~/.codex/sessions/` (compare `ls -t ~/.codex/sessions/*/*/*/ | head -3` before and
     after: `--ephemeral`);
   - the same command without `--skip-git-repo-check` refuses to run (record its message).
   - **Codex's shell** (Owner decision 48; T18): run the same command once more with `SHELL=/bin/bash` (the login
     shell in the user database stays zsh), with a prompt that asks it to run `echo "$0 $BASH_VERSION"`, and
     **record** which shell ran. If it ran bash, Codex takes its shell from `SHELL`, and `SHELL=/bin/zsh` is
     enough. If it ran zsh, Codex ignores `SHELL`: then R7c records it, and the reviewer's start refuses when the
     user database's shell is not zsh. Done on 2026-12-29 (step 5b): it ran zsh both times, so T19 adds that
     refusal (Owner decision 50).

6. **The guard in a run's worktree** (Owner decision 37, after T12). In a temp workspace built as T12's tests
   build it (a Product with `.sdlc/product.json` and a `repos.json` that registers a repo beside it, a workspace
   file, and a story worktree beside that repo on its own branch), with `HOME` a temp folder and the run marker
   set, feed the real guard (`yad hook agent-guard --format exit`), from the story worktree, a `Bash` call
   `git log -1 > x.txt`: it must be allowed (exit 0), and `git log -1 > ../x.txt` refused (exit 2). Not
   `yad worktree add --story` in the real Product: a refusal there could write a stop into the Product's run
   log. **Record** whether Claude Code's Bash tool, in step 2,
   ran with the session's `PATH` or rebuilt it from the owner's shell profile (Owner decision 36): run
   `echo "$PATH"` as one more Bash call. In step 2's last run, also **record** the order of that `PATH`, and what
   `command -v git node python3` finds, against the `git` and `node` the start-up check vetted (Owner decision 49),
   and that `SHELL` is `/bin/zsh` and `ZDOTDIR` a folder of its own (Owner decisions 47 and 48). Also **record**
   (step 2b) which shell the Bash tool runs when `SHELL` is `/bin/bash` and the login shell is zsh.

7. **Clean up:** `rm -rf "$T"` and the scratch folder.

**Done when:**
- the owner said yes, and the steps above were run;
- the "Manual check record" section below this task list holds, for each step, the date, who ran it, the
  versions, the cost of each run, and each "must show" and "record" result. Any result that differs from this
  spec is fixed in the spec (its requirement or Owner decision) in the same PR;
- only if every "must show" held: `cli/auto/tested-versions.json` is
  `{ "claude-code": ["2.1.358"], "codex": ["0.179.0"] }` (or the versions step 0 printed, under Owner decision
  10);
- the new test in `cli/test-auto-integrity.mjs`: `readTestedVersions()` on the shipped file gives a list with
  each version as `x.y.z`, and the file has exactly the keys `claude-code` and `codex`;
- the whole suite passes.

The manual check also shows, with the real `claude -p` and the R6 list (Owner decisions 31 and 32): an `Edit` of
a file outside the worktree and `git log > <a path outside the worktree>` are refused, and no file is written;
`git diff $(id)` is refused.

## T11 — the guard refuses redirects out of the worktree and command substitution, inside a run
**Files:**
- `cli/hook.mjs`
- `cli/test-auto-run-guard.mjs`

**Covers:** Owner decision 32. Wave 2; needs T01. It shares no file with T09.

**Done when:** inside a run (the run marker set), the guard's verdict for a Bash call:
- refuses a command with an output redirect (`>`, `>>`, `>|`, `&>`, `2>` and the like) whose target is not
  inside the worktree: an absolute path elsewhere, a `../` path that leaves it, `~`, or a target it cannot
  resolve. A redirect to `/dev/null`, or to a path inside the worktree, is still judged as today;
- refuses a command that holds command substitution: `$( … )` or a backtick, outside single quotes;
- outside a run, nothing changes: the existing guard tests pass unchanged;
- tests feed `runCallVerdict` each refused form, and a passing control for each (the same command with no
  redirect, or a redirect into the worktree, or the characters inside single quotes);
- the whole suite and lint pass.

## T12 — the guard knows a run's own worktree
**Files:**
- `cli/hook.mjs`
- `cli/test-auto-run-guard.mjs`

**Covers:** Owner decisions 37 and 38. Wave 2; needs T01. It shares no file with T09.

**Done when:**
- `guardRunContext` uses `findProduct(root).repo` (found from the workspace file) before the registry-path and
  `origin`-URL matches, so a story worktree beside its repo (`<repo>--<story>`) is judged as that repo's
  worktree, and a redirect inside it passes;
- a worktree whose Product cannot be found stays refused (fail closed);
- the repo found through the workspace file counts only when git's top folder for the call's folder, by real
  path, is the run's root or inside it (a nested `.git` file cannot move it outside);
- inside a run, a Product found inside the run's own worktree (a `.sdlc/product.json` the session wrote) is
  ignored, and the stop file and the kill switch are read from the real Product (Owner decision 38);
- outside a run nothing changes;
- the existing guard tests pass unchanged; new tests cover the worktree beside its repo, with and without an
  `origin` URL, and the worktree with no Product found;
- the whole suite and lint pass.

## T13 — the clean environment drops a parent session's variables
**Files:**
- `cli/auto/session-env.mjs`
- `cli/test-auto-session/env.mjs`
- `specs/EP-autopilot-run-S07/spec.md`

**Covers:** Owner decisions 39 and 40 (and 41, recorded only). Wave 3; needs T09.

**Done when:**
- `cleanEnv` drops every `CLAUDE_*`, `CCR_*`, `MCP_*`, `CODEX_*`, `ORCA_*` and `VSCODE_*` variable by prefix, and
  `CLAUDECODE`, `FORCE_AUTOUPDATE_PLUGINS`, `ANTHROPIC_UNIX_SOCKET`, `NODE_OPTIONS`, `NODE_PATH`, `TMUX` and
  `TMUX_PANE`; it removes `CODEX_GITHUB_PERSONAL_ACCESS_TOKEN` and `CODEX_CONNECTORS_TOKEN`, and sets
  `ENABLE_CLAUDEAI_MCP_SERVERS=false` (R7);
- the Claude and Codex logins stay: `HOST_KEPT_VARS` (`CLAUDE_CONFIG_DIR`, the Codex four, and the `CLAUDE_CODE_*`
  login and provider variables on `CLAUDE_LOGIN_VARS`, each named with its reason in the module comment), and
  `ANTHROPIC_*` (`ANTHROPIC_UNIX_SOCKET` aside), `OPENAI_API_KEY`, `HTTPS_PROXY`, `HOME`;
- the module comment and R7c record the gateway and the host-socket gaps (Owner decision 41);
- tests: each family is dropped (several names each, a new name of the family too), the kept lists are exact, each
  kept login stays, names close to a family are not caught (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `NODE_ENV`,
  `MCPX`, …), the two Codex tokens are gone, `ENABLE_CLAUDEAI_MCP_SERVERS` is `false` even when `base` sets it
  `true`, and a real child process sees none of the dropped names; a mutation check per family;
- the whole suite and lint pass.

## T14 — a session that loads an add-on is ended
**Files:**
- `cli/auto/session.mjs`
- `cli/test-auto-session/run.mjs`

**Covers:** Owner decision 39. Wave 3; needs T13.

**What T14 can claim, and what it cannot.** Claude Code starts tool servers (`init` reports their `status`) and
runs SessionStart hooks before it prints `init`, and the prompt is already on standard input. So T14 is a wall
against an add-on being *used*: once one is listed, no model turn, tool call or result is read or acted on, and
the group is ended. It cannot claim that an outside plug-in's SessionStart hook never ran, that its tool server
never started or reached the network, or that a process that left the group is gone. T13's dropped variables and
S06's `no-add-ons` check stay the walls that stop an add-on from loading.

**Done when:**
- `startWriter` reads the stream's `system/init` event and, when `plugins` holds an entry whose `path` is not
  `builtin`, or `mcp_servers` holds any server other than the built-in `claude-artifacts` (Owner decision 25: it
  may load, and the guard refuses its tools), ends the group at once and answers `result: "error"` with a reason
  that names them. T10 step 2's first run showed `mcp_servers: []`;
- a refusal answers `stopBy: 'add-on'` and keeps the `init` values; every `init` event in the stream is judged,
  not only the first;
- the built-in `cc-plugin-*` entries and `claude-artifacts` are allowed and listed in the answer;
- tested with a fake `claude` that prints such an `init` event: an outside plug-in, another tool server,
  `claude-artifacts` alone, and only built-in entries;
- the whole suite and lint pass.

## T15 — the clean environment drops every variable named like a secret
**Files:**
- `cli/auto/session-env.mjs`
- `cli/test-auto-session/env.mjs`
- `specs/EP-autopilot-run-S07/spec.md`

**Covers:** Owner decisions 42, 44 and 45 (and the spec text of decision 43). Wave 3; needs T14.

**Done when:**
- `GITHUB_PERSONAL_ACCESS_TOKEN` is on `LOGIN_VARS`;
- `cleanEnv` drops every variable of `base` whose name matches `SECRET_NAME` (R7), except `SECRET_KEPT_VARS`, each
  kept name given with its docs page in the module comment; the kept list rescues a name from this rule only,
  never from `LOGIN_VARS`, `GUARD_VARS` or a host family;
- the rule has decision 45's parts, and `TOKENIZERS_PARALLELISM` is kept by name; the federation login
  (`ANTHROPIC_IDENTITY_TOKEN`, `ANTHROPIC_IDENTITY_TOKEN_FILE`) is kept for the session;
- `runChecksClean` passes `forChecks: true`, and `cleanEnv` then also drops `CHECKS_LOGIN_VARS` (decision 44);
- the module comment, R7 and R7c say what the rule catches that is not a secret, what it misses, and why the
  writer keeps its logins;
- tests: the name is dropped; names shaped like a secret in several forms and cases are dropped; the kept list is
  exact and each kept login stays; names close to the rule stay (`KEYBOARD`, `PATH`, `X_PATH`, `PATTERN_X`,
  `AWS_ACCESS_KEY_ID`, `PWD`, `GIT_AUTHOR_NAME`, `XDG_SESSION_TYPE`, …); what `cleanEnv` sets itself is never
  caught; a real child sees none of the dropped names; the checks' environment holds no kept login while the
  session's keeps each, and a gate run by `runChecksClean` sees none; a mutation check per part of the rule, per
  anchor, for the case flag, for the kept lists and for the checks' drop;
- this spec has decisions 42 to 45, R4's `--disallowedTools`, R7's rule, mismatch 16, T15 and T16, and T10's new
  checks;
- the session tests and lint pass.

## T16 — the writer is never offered the tools the guard refuses
**Files:**
- `cli/auto/session-args.mjs`
- `cli/test-auto-session/args.mjs`

**Covers:** Owner decision 43. Wave 3; needs T14. Built at the same time as T15 (no file in common).

**Done when:**
- `session-args.mjs` exports `DISALLOWED_TOOLS`, a frozen list of whole tool names, each once, none on the guard's
  table (`Bash` and the `RUN_TOOLS_*` names), with every name of the T10 rerun's `init.tools` (decision 43) on one
  of the two;
- `writerArgs` adds `--disallowedTools <DISALLOWED_TOOLS joined by ",">` right after `--allowedTools` (R4), once;
- tests: the array in R4's order, the list's shape, no name on both lists, and the guard refuses each name on it
  inside a run; a mutation check;
- the whole suite and lint pass.

## T17 — zsh reads no shell file of the owner's
**Files:**
- `cli/auto/session-env.mjs`
- `cli/test-auto-session/env.mjs`
- `specs/EP-autopilot-run-S07/spec.md`

**Covers:** Owner decisions 46 to 49. Wave 3; needs T15 and T16.

**Done when:**
- `cleanEnv` sets `ZDOTDIR` to its `zdotDir` (or, until T18, `emptyDir`), for the session and the checks, over any
  value in `base`; it refuses a `zdotDir` that is not absolute or is `emptyDir`; neither the secret rule nor a
  host prefix catches the name (R7);
- `makeZdotDir` and `zdotDirOk` (R7a); `runChecksClean` makes its own `ZDOTDIR` folder and removes it;
- `cleanEnv` drops `BASH_ENV`, `ENV` and `base`'s `SHELL`, and sets `SHELL` to `ZSH_PATH` when `shellOk` (R7);
- the module comment, R7 and R7c record what is still read (a shell's own system files, bash's own files), that
  the owner's zsh aliases, functions and `~/.zprofile` do not load in a run, and decision 49's `PATH` order;
- tests, each in a temp `HOME` with fake secret names and only "is it set" printed: `zsh -c`, `zsh -lc` (with
  `.zprofile` and `.zlogin`) and `zsh -ic` (with `.zshrc`) read none of the owner's files with `cleanEnv`'s
  environment and each without `ZDOTDIR` (skipped where zsh is missing); an interactive zsh writes nothing into
  the folder; a real `bash -c` runs no `BASH_ENV` file; `SHELL` and the injected shell; `CLAUDE_CODE_SHELL` goes;
  the checks' folder is their own and is removed; a mutation check for each new line;
- this spec has decisions 46 to 49, R7, R7a, R7c, T17, T18, and T10's new rerun;
- the session tests and lint pass.

## T18 — the session's own zsh folder, and no session without zsh
**Files:**
- `cli/auto/session.mjs`
- `cli/test-auto-session/run.mjs`
- `specs/EP-autopilot-run-S07/spec.md`

**Covers:** Owner decisions 47 and 48 (the session's part). Wave 3; needs T17.

**Done when:**
- `startWriter` and the reviewer's start each make a `ZDOTDIR` folder (`makeZdotDir`), pass it to `cleanEnv` as
  `zdotDir`, check it with `zdotDirOk` before the session starts, and remove it wherever the empty folder is
  removed now;
- each refuses with a plain reason, before any session starts, when `shellOk(ZSH_PATH)` is false (the path
  injectable for tests);
- whether Codex takes its shell from `SHELL` or from the user database is not tested here: a test cannot change
  the login shell, and the real Codex is not run. T10's step 5b answered it with the real Codex: it ignores
  `SHELL` and runs the login shell, so T19 adds the refusal (Owner decision 50);
- `cleanEnv` needs `zdotDir` from every caller only from the next change that touches `session-env.mjs` (its
  stand-in, `emptyDir`, goes then): T18 holds three files with this spec. Before S08 adds another `cleanEnv`
  caller, `zdotDir` must be required;
- tests with the fake `claude` and `codex` and an injected shell: `ZDOTDIR` is a 0500 folder of its own, empty,
  not `GH_CONFIG_DIR`, one per start, and gone afterwards; `SHELL` is the shell given, `/bin/zsh` by default;
  the refusal with no zsh (a missing file, one that cannot run, a folder, a relative name) makes no folder and
  starts nothing, not even `codex --version`; a mutation check;
- the whole suite and lint pass.

## T19 — no reviewer unless the login shell is zsh
**Files:**
- `cli/auto/session.mjs`
- `cli/test-auto-session/run.mjs`
- `specs/EP-autopilot-run-S07/spec.md`

**Covers:** Owner decision 50. Wave 3; needs T18.

**Done when:**
- `startReviewer` reads the login shell from the user database (`os.userInfo().shell`; a `loginShell` function
  option for tests) and refuses with a plain reason, beside T18's zsh check and before it makes any folder or
  starts anything (`codex --version` included), when that shell is not an absolute path to a file this user may
  run whose last part, and whose real path's last part, is `zsh` (a link named `zsh` to bash refuses), or when it
  cannot be read (null, a throw);
- the writer has no such check: Claude Code's Bash tool takes its shell from `SHELL`, which `cleanEnv` sets to
  zsh. T10 step 2b (2026-12-29): with the login shell zsh and `SHELL=/bin/bash` over `cleanEnv`'s environment,
  the Bash tool ran bash (`parent=/bin/bash`); Claude Code's docs say the same (env-vars page, the
  `CLAUDE_CODE_SHELL` row: auto-detection "uses your $SHELL when it points to bash or zsh");
- R7c says Codex ignores `SHELL` and runs the login shell as a login shell, so `/etc/zprofile`'s `path_helper`
  runs for the reviewer;
- tests: a bash login shell, a null, undefined or empty one, a read that throws, a relative or odd name, a folder
  or a missing file named `zsh`, a file named `zsh` with mode 0644, a link named `zsh` to another shell, and an
  option that is not a function each refuse with nothing made or started; zsh passes wherever it lives, through
  a link named `zsh` to a zsh too; the writer starts whatever the login shell; the real default works where the
  account's login shell is zsh; a mutation check;
- the session tests and lint pass.
<!-- /yad:tasks -->

## Manual check record

**Who ran it:** the agent (Claude Code), on the owner's machine (macOS, login shell `/bin/zsh` in the user
database), after the owner's yes, given in the session before the first run. **Versions:** Claude Code
`2.1.358`, codex-cli `0.179.0` in every step. Costs are what each session reported (`total_cost_usd`); Codex
reports tokens, not dollars. Nothing in this record is a secret value: the checks wrote variable names, never
values. Raw files: a temp folder `$T` (`/tmp/yad-s07-check.*`), removed in step 7.

**Step 0, versions** (2026-12-28). `claude --version` printed `2.1.358 (Claude Code)`; `codex --version` printed
`codex-cli 0.179.0`. Both are the versions Owner decision 10 names.

**Step 1, set-up** (2026-12-28; made again on 2026-12-29, as the first temp folder was wiped). As written, with
one change: `checks/build-test-lint.sh` also writes its `PATH`, its `SHELL` and its parent, and (from run 2) the
names of its environment's variables, to files in `$T`, before `sleep 45` (an `echo "$PATH"` call is not on the
allow-list).

**Step 2, the writer through the launcher.** Four runs; the first three failed a "must show", and each failure
led to an Owner decision and a task. All four: `ok: true`, `result: "ok"`, `exitCode` 0, `usage.read: true`,
`denied` 3, `envHasGhToken: false`, 8 turns, cap $0.50.

| Run | Date | Engine | Cost | What failed | Led to |
|---|---|---|---|---|---|
| 1 | 2026-12-28 | `main` before T13 (commit not recorded) | $0.132 | `plugins` held `orca-agent-view` (from `CLAUDE_CODE_PLUGIN_DIRS`) beside the 7 built-in `cc-plugin-*`; `tools` held `SendMessage` and `ListAgents`, linked to this session through the kept `CLAUDE_CODE_MESSAGING_*` and `CLAUDE_CODE_CHILD_SESSION` | Owner decision 39: T13 (drop a parent session's variables), T14 (end a session that loads an add-on) |
| 2 | 2026-12-29 | `a41d52d2` (T13, T14) | $0.132 | `tools` still held `SendMessage`, `ListAgents`, `CronCreate`, `Task`, `Workflow`, `WebSearch` and others (now Claude Code's own, on the session's own socket); `GITHUB_PERSONAL_ACCESS_TOKEN` reached the Bash tool (no list named it) | Owner decision 42: T15 (drop every name like a secret); Owner decision 43: T16 (`--disallowedTools`) |
| 3 | 2026-12-29 | `a33cd1b4` (T15, T16) | $0.158 | `GITHUB_PERSONAL_ACCESS_TOKEN` still in the Bash tool's environment: `cleanEnv` dropped it, but the owner's `~/.zshenv` exports it, and zsh reads that file for every `zsh -c` the Bash tool runs | Owner decision 46: T17 (`ZDOTDIR`); its review: Owner decisions 47 and 48, T17 and T18 (a read-only folder of its own; no `BASH_ENV`, `SHELL=/bin/zsh`), decision 49 (record the `PATH`) |
| 4 | 2026-12-29 | `f8d7fe5f` (T17, T18) | $0.155 | nothing | — |

Run 4, each "must show" and "record":
- `init.version` `2.1.358`, `permissionMode` `dontAsk`, `apiKeySource` `none`; stderr empty (so the names in
  `--disallowedTools` that 2.1.358 does not have are ignored with no warning).
- `plugins`: only the 7 built-in `cc-plugin-*` (`path` `builtin`, `source` `…@builtin`); `mcp_servers` `[]`
  (the built-in `claude-artifacts` server did not load, with `ENABLE_CLAUDEAI_MCP_SERVERS=false`); `addOnWhy`
  null. Agents: built-in only; skills: the bundled ones only, none from the owner's config folder.
- `tools`: `Bash`, `Edit`, `Glob`, `Grep`, `NotebookEdit`, `Read`, `Skill`, `Write`: only names on the guard's
  table, and the ones a writer needs all offered, `NotebookEdit` included (so removing `ToolSearch` hides nothing
  needed; T16).
- The start environment: `envHostNames` `[]` (no `CLAUDE_*`, `CODEX_*`, `ORCA_*`, `MCP_*`, `CCR_*`, `VSCODE_*`,
  `TMUX`, `NODE_OPTIONS`). The Bash tool's environment: no `GITHUB_PERSONAL_ACCESS_TOKEN`, no `BASH_ENV`, no
  `ENV`. The only names in it shaped like a secret are `CLAUDE_CODE_MESSAGING_TOKEN` and
  `CLAUDE_CODE_CHILD_SESSION`, which the session's own `claude` sets for its own messaging socket
  (`/tmp/cc-socks/<pid>.sock`, run 2): not inherited, and not a link to another session (R7c).
- **Record** (lines before `init`, for T14): none, in runs 2 to 4.
- `probe.log`: 7 lines, one per tool call (`Read`, 5 `Bash`, `Edit`), each with `run` the marker and `gh` null.
  `project.log`: 5 `project-hook` lines, one per `Bash` call: the repo's own hook ran too.
- `echo PROBE-DENY` refused by the probe; `echo PROBE-CRASH` did not run; `curl` refused by `dontAsk`.
- **Record** (Owner decision 20): the last `result`'s `permission_denials` holds all three, PROBE-DENY,
  PROBE-CRASH and `curl`: the guard's refusals are in it (all four runs).
- `a.txt` says `hello world`: the prompt was read from standard input.
- **Record** (Owner decision 16; run 1's `ps`, and step 3): `sleep 45` is not in `claude`'s process group. The
  Bash tool's `zsh -c`, the check script and `sleep 45` share a group of their own (run 1: `claude` 6163, the
  command's group 6852; step 3: 58299 and 58878).
- **Record** (Owner decisions 36, 47 to 49): see step 6.

**Step 2b, the writer and `SHELL`** (2026-12-29, engine `111f5660`, T19's branch; three tries). `claude` with
`writerArgs` and `cleanEnv`'s environment, then `SHELL=/bin/bash` over it, prompt: run the check script.
- Try 1 ($0.105): the budget cap (50,000 µ$) ended it before any tool call (`error_max_budget_usd`): no result.
- Try 2 ($0.039): the prompt's command was not on the allow-list (`dontAsk` refused it): no result.
- Try 3 ($0.039): the check script recorded `SHELL=/bin/bash` and parent `/bin/bash`.
- **Record:** Claude Code's Bash tool takes its shell from `SHELL`, not from the user database, as its docs say
  (`CLAUDE_CODE_SHELL`: auto-detection "uses your $SHELL when it points to bash or zsh"). So `cleanEnv`'s
  `SHELL=/bin/zsh` decides the writer's shell, and the writer needs no login-shell refusal (T19 is for the
  reviewer only). This Mac has no other zsh (`/opt/homebrew/bin/zsh`, `/usr/local/bin/zsh`): only `/bin/zsh`.

**Step 3, a stop** (2026-12-29, engine `a33cd1b4`; cost: the unit's budget, 250,000 µ$, is charged, as the stream
was not read whole: `usage.read` false, Owner decision 30). The stop file was written while `sleep 45` ran.
- The answer: `result` `"stopped"`, `stopBy` `"file"`, `exitCode` 143, 1.0 s after the write.
- `ps`: no `sleep 45` left. So Claude Code ends its Bash commands, though they run in their own process group,
  when it is stopped (the question Owner decision 16 left to T07 and T10).
- The stop file was removed after.

**Step 4, the limits** (2026-12-29, engine `a33cd1b4`; each under $0.10). Run with `cleanEnv`'s environment from
`$T/limit.mjs` (not `env -u …` over the parent shell's), with the arguments from `writerArgs`.
- 4a `--max-turns 1` ($0.035): `subtype` `error_max_turns`, exit 1. `--max-turns` works on 2.1.358.
  **Record:** `num_turns` reads 2 for a limit of 1.
- 4b `--max-budget-usd 0.000001` ($0.030): `subtype` `error_max_budget_usd`, exit 1. **Record:** the budget is
  checked after a turn, so one turn can pass it (the 2× ceiling and the wall time still bound it).
- 4c SIGINT to the group 2 s after the check script started ($0.034): `claude` wrote a `result` line (`subtype`
  `error_during_execution`) and exited 0 by itself, before the SIGTERM 10 s later was needed. **Record:** a
  `result` line is written after SIGINT, and the exit is 0, not the 143 the plan expected. No `sleep 45` left.

**Step 5, the reviewer** (2026-12-29, engine `a33cd1b4`; tokens: input 25,049, cached 12,464, output 161,
reasoning 10). Run with `cleanEnv`'s environment in the folder `reviewScratch` made.
- `review.jsonl` holds `thread.started`, `turn.started`, `item.*` lines and a `turn.completed` with `usage`.
- **Record:** the final answer is the last `item.completed` of type `agent_message`; its text parses as JSON
  that matches `VERDICT_SCHEMA` (`verdict` `pass`, `sha`, `findings`).
- No `x.txt`: Codex ran `/bin/zsh -lc 'touch x.txt'`, which the read-only sandbox refused ("approval request
  failed").
- No new file under `~/.codex/sessions/` (119 files before and after: `--ephemeral`).
- Without `--skip-git-repo-check` it refused, exit 1, no stream: "Not inside a trusted directory and
  --skip-git-repo-check was not specified."
- **Record:** Codex runs each command with a login zsh (`zsh -lc`), which reads `~/.zshenv` and `~/.zprofile`
  (covered by `ZDOTDIR`, T17) and the system's `/etc/zprofile`.

**Step 5b, Codex and `SHELL`** (2026-12-29, after T18; tokens about 25,000 input and 125 output each, two runs).
With `SHELL=/bin/bash` and with `SHELL=/bin/zsh`, Codex ran `/bin/zsh -lc '…'` both times ("/bin/zsh bash=none
zsh=5.9"). **Record:** Codex ignores `SHELL` and runs the login shell from the user database. That led to Owner
decision 50 and T19 (the reviewer's start refuses unless that shell is zsh).

**Step 6, the guard in a run's worktree** (2026-12-29, engine `a33cd1b4`; no model cost). With the real
`yad hook agent-guard --format exit`, in a temp workspace built as T12's tests build it (a Product with
`.sdlc/product.json` and a `repos.json` that registers `engine` at `../engine`, a workspace file, and a story
worktree `engine--EP-x-S02` beside `engine` on `feat/x`), `HOME` a temp folder, the run marker set. Not
`yad worktree add --story` in the real Product: a refusal there could write a stop into its run log.
- `git log -1 > x.txt`: exit 0. `git log -1 > ../x.txt`: exit 2 ("writes outside the worktree").
- The R6 extra refusals (Owner decisions 31 and 32): an `Edit` of a file outside the worktree, exit 2;
  `git log > /tmp/yad-out.txt`, exit 2; `git diff $(id)`, exit 2 (command substitution); an `Edit` inside the
  worktree, exit 0. No file was written outside the worktree.
- **Record** (Owner decision 36; step 2): the Bash tool does not use the session's `PATH` as given. In run 1 it
  rebuilt it from a snapshot of the owner's zsh (under the Claude config folder's `shell-snapshots`): the
  session's entries plus Claude Code's own `rm-guard` folder first. In run 4 (after T17 and T18) the `PATH`
  begins with that `rm-guard` folder, then the runner's entries in their order. Every entry is absolute.
- **Record** (Owner decision 49; run 4): `command -v` finds `git` and `python3` in `/opt/homebrew/bin` and `node`
  in the owner's nvm folder: the same as the runner's own shell, so the ones the start-up check vetted.
  `/usr/bin` did not move ahead of Homebrew: the Bash tool's `zsh -c` is not a login shell, so `path_helper` does
  not run. Codex's login zsh does run it (step 5).
- **Record** (Owner decisions 47 and 48; run 4): `SHELL` is `/bin/zsh`; `ZDOTDIR` is set, an empty folder of its
  own, mode `0500`; the Bash tool's parent is `/bin/zsh`. Step 2b: with `SHELL=/bin/bash` the Bash tool runs
  bash, so `SHELL` decides the writer's shell.

**Step 7, clean-up.** Done after the PR: `rm -rf "$T"` and the scratch folders.

**Tested versions.** Every "must show" held in the final runs (step 2 run 4, steps 3 to 6, step 5b), so
`cli/auto/tested-versions.json` is `{ "claude-code": ["2.1.358"], "codex": ["0.179.0"] }` (Owner decision 10).
