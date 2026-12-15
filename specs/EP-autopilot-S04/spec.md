# Spec — EP-autopilot-S04: calibration from this project's own history, and the plan limit

## Problem

The planner (S02, S05) needs real numbers: how long a task PR waits, how long a review gate takes, how
long a merge waits for a release, how often a Build step is redone, and what a merged PR costs in
tokens. Today these come from a one-off research script that reads a local export and this machine's
logs. yadflow has no command that builds them, and no way to say how much of the owner's Claude plan a
run would use. Where a number cannot be known, the plan must say "not available", never a guess.

## Requirements

- **R1. `cli/auto/limits.mjs`** (pure given its inputs; reads one file).
  - `samplesPath(home = os.homedir())` → `<home>/.config/yadflow/usage-samples.jsonl` (no override, D9).
  - `parseSamples(text)` → `{ readings, bad }`. A reading is a line that parses as an object with a
    time `t` (ISO text or epoch seconds/ms), `weekPct` and `fiveHourPct` (numbers 0–100), and
    optional `weekResetsAt` / `fiveHourResetsAt` (ISO or epoch). Any other line counts as `bad`.
  - `readSamples(home)` → `{ found, readings, bad }`; no file → `found: false`.
  - `planLimits({ readings, spendMicroUsd: { week, fiveHour }, now })`. Per window (week, 5 hours),
    on its own:
    - **recent readings** = the readings of the newest window: those that share the newest reading's
      `resetsAt` (or, with no `resetsAt`, those within the window's length of the newest one), then the
      last 5 by time. A window whose `resetsAt` is before `now` has expired: not available.
    - p = the median (nearest rank) of their percent, as per mille of a percent (whole numbers).
    - **C = floor(S × 1000 ÷ p‰)**, i.e. S ÷ (p ÷ 100). S is the caller's spend in µ$ (S_7, S_5h).
    - No readings, p = 0, or no whole-number S → `"not available"` for that window.
    - The answer: `{ week, fiveHour }`, each `{ value: { capMicroUsd, usedPermille, spendMicroUsd,
      readings }, status: 'derived', source }` or `{ value: 'not available', status: 'not-available',
      source }`; `codex: { value: 'not available', status: 'not-available', source }` always;
      `lowSide: true` and a `note` that says the limit leaves out use on other devices and in chat, so
      the share comes out high.
  - `limitShares(costMicroUsd, limits)` → `{ claude, codex, lowSide, note }`: `claude.value` is
    `{ fiveHourPermille, weekPermille }` = ceil(cost × 1000 ÷ C) when both windows are known, else
    `"not available"`; `codex` is always `"not available"`. S05 freezes these into `inputs.json`.
  - `windowStarts(readings, now)` → `{ weekSince, fiveHourSince }` (epoch ms or null): where S_7 and
    S_5h start (`resetsAt` − 7 days, − 5 hours), for the caller.
- **R2. `cli/auto/calibrate.mjs`** — `calibrate(root, { sessions, home, env, runner, now, read })`.
  Reads, and keeps **aggregates only** (counts, per mille and nearest-rank p10/p50/p90):
  - **platform PRs** of the Product and each connected repo (`.sdlc/repos.json`): merged PRs, asking
    the platform only for numbers, dates and the branch (never a title, body or author). GitHub:
    `gh pr list --state merged --json number,createdAt,mergedAt,headRefName,baseRefName,additions,deletions,changedFiles,commits`
    (only each commit's date is used). GitLab: the merged MR list (`created_at`, `merged_at`,
    `source_branch`, `target_branch`). `YAD_PLATFORM_READ=0`, no CLI, no login or a failed read →
    that source `read: false` and its measures `"not available"`.
  - **ledger closings** (`state.json` `steps[].closed.date`), **trust logs** (`readTrustRuns`) and
    **build logs** (`readShips`), from every epic.
  - **release tags** (`refs/tags/v*`) of each connected repo checked out next to the Product.
  - **session logs, only when `sessions` is true** (the lock is on, D2): Claude Code
    `~/.claude/projects/<folder>/*.jsonl` (`message.usage`, deduplicated by message id) for the folders
    of the Product and its repos (their paths with every non-alphanumeric character as `-`, and their
    worktrees); Codex `~/.codex/sessions/**/*.jsonl` and `~/.codex/archived_sessions/*.jsonl[.zst]`
    whose `session_meta` `cwd` is in the Product or a repo (`token_count` events). A `.zst` archive is
    read with `zlib.zstdDecompressSync` where Node has it; otherwise it is skipped and counted.
  - Keys are fixed words (allow-lists of steps and artifacts) or repo names from the registry; no
    branch, login, title, path or log text reaches the output.
- **R3. `calibration.json`.** `calibrationVersion: 1`, `createdAt` (ISO, from `now`), `sources`, and
  the measures, with sorted keys. The measure paths of `calibration.v1.json` that the worked example
  reads are kept: `build_task_prs.<repo>.{work_before_pr_min, pr_open_to_merge_min, lines_changed,
  files_changed}`, `shape_review_gates.<artifact>`, `deploy.{merge_to_release_min,
  release_interval_min}` (all repos pooled), `build_trust_verdicts.<step>`,
  `reference_class_reported_chore.{stories_per_epic, tasks_per_story}` (chore epics), plus
  `ledger_closings.<step>` (days from the step before) and `tokens.{monthly, claude_sessions,
  codex_sessions}`. Each quantile measure is `{n, p10, p50, p90}` or `"not available"`. v1's text
  fields (`track`, `units`, `sources.note`, `chain`) are left out.
- **R4. `yad auto calibrate`** (`cli/auto.mjs`): with the lock on, runs R2 with `sessions: true`,
  writes `<Product>/autopilot/calibration.json`, and answers `calibrationVersion`, `sources` (each
  `{name, read, n}`), `sessionLogs` (`read` | `none-found`) and `path` (`autopilot/calibration.json`,
  relative). With the lock off it still refuses `YAD-AUTO-LOCKED` (S01). Warnings name a source and
  why in fixed words, never a platform's own error text.
- **R5. The sampler step.** `cli/local-setup-steps.mjs` exports `autopilotSteps(root)`: the step
  `autopilot-sampler` when `lockState(root).on`, else none. It is a **person step**, optional, whose one
  command is the line to add to the person's own status-line script (it appends
  `{t, fiveHourPct, weekPct, fiveHourResetsAt, weekResetsAt}` to the samples file). Its built-in check
  `usage-samples` passes when the file holds a reading. `localSetupState` adds it to this machine's
  view only; it is never written to the committed `.sdlc/local-setup.json` or `LOCAL-SETUP.md`
  (those must be the same on every machine). yad never edits Claude Code's settings.
- **R6. Classic is unchanged.** With the lock off, `yad local-setup`, `yad guide`, `yad doctor` and every
  committed file are as before; no session log is opened.

## Open points

1. **Who computes S_7 and S_5h.** `limits.mjs` takes the spend as an input (TC-26 gives it). This
   story adds `claudeTokensSince(home, since)` (tokens per model since a time, all of this machine's
   Claude Code logs, since the plan limit is account-wide) and `windowStarts`; pricing those tokens is
   S05's (it owns the price inputs).
2. **Integers that are not quantiles.** As in v1, some measures are counts or per mille
   (`build_trust_verdicts.<step>.rework_permille`, `prs`, `releases`), not `{n, p10, p50, p90}`. The
   architecture allows "counts and percentiles"; the contract's wording names only the quantile form.
3. **`stopped: true`** on the calibrate answer while stopped needs S07's stop file; S07 adds it.
4. **`tokens.monthly`** replaces v1's project-named `tokens.monthly_yadflow` (same shape).

## Tests (`cli/test-auto-calibrate.mjs`, new; isolated `HOME`; TC-23 to TC-28)

- limits: TC-26's numbers (C_week = 30,000,000 µ$), the 5-hour window, the low-side label, the share;
  TC-27: no file, an empty file, only malformed lines → "not available"; Codex always "not available".
- calibrate: fixture ledger, trust logs, build logs, tags and an injected platform runner → every
  measure; TC-24: names, a path, a prompt and a fake secret in the PR data and the logs appear in neither
  the file nor the answer; TC-25: `sessions: false` opens no session log (a read spy).
- CLI: TC-23 with a fake `gh` on `PATH` (skipped on Windows); locked → `YAD-AUTO-LOCKED`.
- Local setup: TC-28, lock off then on; `done` refuses until a reading exists; the committed file and
  `LOCAL-SETUP.md` never hold the step.

<!-- yad:tasks -->
## T01 — the plan limit

**Files:** `cli/auto/limits.mjs`, `cli/test-auto-calibrate.mjs`, `package.json`

**Done when:** R1 holds, TC-26 and TC-27 pass, and the test file runs in `npm test` and coverage.

## T02 — the calibration

**Files:** `cli/auto/calibrate.mjs`, `cli/test-auto-calibrate.mjs`

**Done when:** R2 and R3 hold, and TC-24 and TC-25 pass.

## T03 — `yad auto calibrate`

**Files:** `cli/auto.mjs`, `cli/test-auto-calibrate.mjs`, `cli/test-auto.mjs`

**Done when:** R4 holds and TC-23 passes through the CLI; S01's tests still pass.

## T04 — the sampler step

**Files:** `cli/local-setup-steps.mjs`, `cli/local-setup.mjs`, `cli/test-auto-calibrate.mjs`

**Done when:** R5 and R6 hold, and TC-28 passes.
<!-- /yad:tasks -->
