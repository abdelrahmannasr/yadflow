# Spec — EP-autopilot-run-S03: S10, S11, S12 and a real caller for the path rules

Story: `EP-autopilot-run-S03` (epic `EP-autopilot-run`), engine repo. Contract: `sha256:4f5c3dc7…`, Events ("Rule
ids", "The `stop` record"), API (merge condition `M6b`, read only). Architecture AD4, AD14, AD15; the
`diffrules.mjs`, `stops.mjs` and `record.mjs` rows. Test cases TC-18 to TC-22, TC-22a, TC-22b, and the
`diffrules.mjs` half of TC-82.

## Problem

The rule table is the list of every stop, warning and summary of Autopilot. It lives in `RULES`
(`cli/auto/stops.mjs:341-356`). A **stop rule** is a rule that ends the run and waits for the owner. The contract
adds three stop rules that the table does not have yet:

- **S10, session integrity**: the checks that the guard hook (the program that judges each tool call of an agent
  session) is really on for a session.
- **S11, forecast at 2×**: a firmer plan's forecast reaches twice the chosen plan.
- **S12, tests weakened**: a change deletes test cases, adds a skip or an "only", removes assertions, or lowers a
  coverage gate.

A **diff** is the list of line changes between two commits, here from a lane's base commit to its head commit. The
**path rules** (`pathRules`, `stops.mjs:378`: S4, S5, Σ1, Σ2) judge the files a diff changes. Today nothing hands
them a whole diff (F7).

| # | Today | Where |
|---|---|---|
| P1 | `RULES` has no S10, S11 or S12. `ruleById('S10')` is null, and a test asserts it. | `stops.mjs:341-356`; `test-auto-stops.mjs:36-55` |
| P2 | The run log refuses a stop record with a rule past S9. | `record.mjs:142` (`/^S[1-9]$/`) |
| P3 | The `stop` record has no `unit`, `reason` or `choices`, and a field it does not know is dropped. | `record.mjs:140-153` |
| P4 | No code reads a diff. `pathRules` is called only with single paths, by the guard at the time of an edit (`agent-guard.mjs:1604`, `hook.mjs:923`). No code finds a weakened test. | — |

Line numbers in the story are from an older commit; the ones above are today's (`main` at `4a8857cb`).

## Requirements

Words used below.

- **A hit**: one fired rule, as `evaluate` gives it today: `{ id, rule, effect, trigger, … }`.
- **A test file** (engine style): a path that matches `cli/test*.mjs` or `cli/test*.js` with no further `/`. These
  are the files `package.json` runs with `node --test` and leaves out of coverage (`cli/test-fuzz.js` is one).
- **`node:test`**: Node's own test runner. The engine writes each test case as a `test('title', [options,] fn)`
  call and checks results with `assert.<name>(…)` calls.
- **The coverage gate**: the `--test-coverage-*` flags in the `coverage` script of `package.json` (today
  `--test-coverage-lines=70 --test-coverage-branches=70`). The run fails when coverage is lower than them.
- **Whole number**: a safe integer ≥ 0, as `isInt` reads it in `stops.mjs`.

### The rule table (`cli/auto/stops.mjs`)

- **R1 — three new rules, in this order (P1).**
  - `RULES` gains, after S9 and before W1:

    | Id | Kind | Name (the contract's words) | Effect |
    |---|---|---|---|
    | `S10` | `integrity` | `session integrity` | `stop` |
    | `S11` | `forecast` | `forecast at 2×` | `stop` |
    | `S12` | `diff` | `tests weakened` | `stop` |

  - `KINDS` gains `integrity`, `forecast` and `diff`. Each new rule has its own kind, so `pathRules`,
    `usageRules` and `preconditionRule` answer exactly as today: none of them runs a new rule.
  - So `RULE_IDS` is `S1`–`S12`, `W1`–`W3`, `Σ1`, `Σ2`, and `CHECK_IDS` gains `S10`, `S11`, `S12`.
  - `noticeText` reads the names from the table, so the notices of ui-design section 9 follow with no change to
    `notify.mjs`.
  - `stops.mjs` still imports nothing and reads no clock (the purity test at `test-auto-stops.mjs:58`).
- **R2 — S10 judges facts it is handed (AD4).**
  - New constant `INTEGRITY_CHECKS`, the six checks of AD4, in this order:

    | Id | Passes when |
    |---|---|
    | `hook-configured` | the runner's own guard hook is in the session's settings, with matcher `*` |
    | `hooks-enabled` | `disableAllHooks` is not set in any settings file the session reads |
    | `guard-unchanged` | the worktree's `.claude/settings.json` and `checks/agent-guard.mjs` match the base commit |
    | `version-tested` | the assistant's version is in `tested-versions.json` |
    | `hook-timeout` | the hook timeout is at least what the guard needs |
    | `no-add-ons` | no add-on or plug-in is enabled in the project settings |

  - New export `integrityRule(facts)` → the S10 hit, or null. `facts` is `{ <check id>: true|false }`.
  - S10 fires when any id of `INTEGRITY_CHECKS` is not `true` (a missing id counts as failed), or when any other
    key is not `true`. Its trigger is the failed ids of the list, in the list's order, joined with `, `, then
    `an unknown check` once if another key is not `true`. A key that is not on the list is never written into the
    trigger. The hit also has `failed`, the failed ids of the list, as S8 does.
  - The checks themselves are built in S06 (`integrity.mjs`). This story only fixes the ids and the rule.
- **R3 — S11 at twice the chosen plan (AD15, TC-22b).**
  - New constant `FORECAST_PERMILLE = 2000`.
  - New export `forecastRule({ planned, forecast })` → the S11 hit, or null. Both are
    `{ costMicroUsd, timeMin }`: `planned` is the chosen scenario, `forecast` the firmer plan's.
  - It uses `atLeast` with `FORECAST_PERMILLE`, in the same order as S6: cost reached first, then time reached,
    then a value that cannot be read.
  - Triggers: `forecast cost at 2× the plan`, `forecast time at 2× the plan`, `the forecast <cost|time> cannot be
    read`, or `the planned <cost|time> cannot be read`. (`atLeast` names the first side `measured`; S11 writes
    `forecast` in its place.)
  - A value that is not a whole number, or a planned value of 0, fires (fail closed), as F2 does for S6.
  - A forecast of 0 fires too, as `the forecast <cost|time> cannot be read` (owner's decision, 2026-12-23):
    a firmer plan that forecasts nothing cannot be trusted. Reached still comes first, then cost before time.
    When the planned value is 0 as well, the trigger names the plan: `the planned <cost|time> cannot be read`.
  - No caller is added. Full Autopilot (the next epic) calls it with `plan-firm.json`.
- **R4 — S12 judges findings it is handed.**
  - New export `testRule(tests)` → the S12 hit, or null. `tests` is `diffrules`' `tests` answer (R9):
    `{ readable, style, findings }`.
  - S12 fires, whatever the style, when `tests` is not an object or `readable` is not `true`. Its trigger is then
    `the diff or its inputs cannot be read` (R11).
  - Otherwise S12 fires when `findings` is not empty, and is quiet when it is empty.
  - `findings` is only ever filled for a known style (R12). So for a style that is not known, the rule answers
    null. "Unknown" is not a pass: it is carried by `diffrules`' `tests.answer` (R9), never by the rule's null.
  - The trigger is the findings' texts (R10, R10b), joined with `; `. With more than one finding it starts
    `<n> findings: `. Whole texts are added while the trigger stays at most 200 characters (the run log's
    `TRIGGER_MAX`); then it ends `; and <n> more`. So the run log never cuts a path in half.
  - The finding texts hold only counts, the fixed words and paths, never a line of the diff.
  - A finding whose `text` is missing, empty, not a string, or holds a control character (`\u0000`–`\u001f`,
    `\u007f`), and a `findings` that is not a list or has a hole, fire S12 as unreadable: trigger
    `the diff or its inputs cannot be read`.

### The stop record (`cli/auto/record.mjs`)

- **R5 — rules S1–S12 (P2, TC-18).** A stop's `rule` must match `^S(?:[1-9]|1[0-2])$`. The refusal reads
  `a stop needs rule S1-S12`. `S0`, `S13` and `W1` are still refused.
- **R6 — `unit` and `reason` (P3, TC-18).**
  - `unit`, when given (not `undefined` or `null`), must pass `unitIdOk` (imported from `stops.mjs`). Otherwise
    the record is refused: `a stop's unit is not a unit id`.
  - `reason`, when given, must be one of the contract's fixed words, kept in a new export `STOP_REASONS`:
    `reviewer-unavailable`, `usage-unreadable`, `log-unreadable`, `session-alive`, `head-moved`. Otherwise it is
    refused: `a stop's reason is not one of …` (the list).
  - `reason` is not tied to a rule here (Owner decision 2).
- **R7 — `choices` on every stop (P3, TC-18).**
  - New export `STOP_CHOICES = ['resume', 'skip', 'end']`.
  - `choices`, when given, must be exactly that list, in that order. Otherwise the record is refused:
    `a stop's choices must be resume, skip, end`.
  - Every stop record is written with `choices: ["resume", "skip", "end"]`, given or not. So the guard's stops
    (`fireStop`) carry it without a change to `notify.mjs` (Owner decision 1).
  - The written order of keys: `type`, `id`, `rule`, `run?`, `unit?`, `step?`, `reason?`, `trigger`, `costSoFar`,
    `timeSoFar`, `choices`. Any other field is still dropped.
  - Every other stop check (id, trigger, the S4 mask, the numbers, `run`, `step`) is unchanged.
  - S04 changes the same file for the other record types; this story changes only the `stop` branch.

### The diff check (`cli/auto/diffrules.mjs`, new)

- **R8 — pure, over a diff it is handed (F7, TC-82).**
  - `diffrules.mjs` imports only `./stops.mjs`. It reads no file, runs no program (no git), and reads no clock and
    no environment.
  - One export: `diffRules({ diff, repo, tags, declared, contractChange, packageJson })`.

    | Input | What it is | Who gives it (S08, the runner) |
    |---|---|---|
    | `diff` | the text of `git -c core.quotePath=false diff --no-color --no-ext-diff --no-textconv --no-relative -U3 -M --src-prefix=a/ --dst-prefix=b/ <base> <head>` | the runner, from the lane's worktree |
    | `repo` | the registered repo's name (`engine`) | the runner |
    | `tags` | **required**: `{ <path>: [risk tags] }`, for S4; `{}` when no path is tagged | the runner, from the story |
    | `declared` | the task's file list (strings), for Σ1, or absent | the runner, from the spec's task |
    | `contractChange` | `true` or `false`: a commit in range has `Contract-Change: yes`, for Σ2; absent counts as `false` | the runner, from the commits |
    | `packageJson` | `{ base, head }`: the full text of `package.json` at `<base>` and at `<head>`. Needed only when the diff changes `package.json`. | the runner (`git show <sha>:package.json`) |

  - **`<base>` and `<head>`.** `<head>` is the lane's head commit. `<base>` is the commit the lane's branch grew
    from: `git merge-base <default branch> <head>`. After AD9 merges the base into the branch (TC-77), `<base>` is
    the base commit that was merged in. It is never the default branch's tip as it is now, which would show other
    people's changes as the lane's.
  - **Inputs that cannot be read fail closed.** `tags` missing or not a plain object whose values are arrays,
    `declared` given but not an array of strings, `contractChange` given but not a boolean, or a diff that changes
    `package.json` while `packageJson.base` or `.head` is missing, is not a string, or does not parse as a JSON
    object: the answer is the unreadable one of R11. Today `s4` reads `input.tags?.[p]` (`stops.mjs:235`), so a
    missing `tags` would quietly skip the risk-tag check. Requiring it closes that.
  - `autopilotFlagChanged` (S5) is not an input: `diffRules` works it out itself. It is true when the diff changes
    `.sdlc/product.json`, or the older Product settings file that `productConfigPath` in `cli/auto/lock.mjs` also
    falls back to, in any way (Owner decision 11). A line match on `"autopilot"` is not used: the JSON value could
    span lines, and the changed line would then not hold the key. These files are never in a code repo's lane, so
    this costs nothing there.
- **R9 — what it answers.**

  ```
  { readable, paths, hits, tests: { readable, style, answer, findings, unknownPaths } }
  ```

  | Field | Meaning |
  |---|---|
  | `readable` | false when the diff or an input cannot be read (R8, R11) |
  | `paths` | every path the diff names, old and new (a rename gives both), sorted, each once |
  | `hits` | the path rules' hits (below), then `testRule(tests)` if it fired, in table order |
  | `tests.readable` | the same as `readable` |
  | `tests.style` | `node-test` for a repo whose style is known, else null |
  | `tests.answer` | `fired` when the S12 hit is in `hits` (an unreadable diff too); else `unknown` (R12); else `pass`. Never `pass` when the style is not known or the diff cannot be read. |
  | `tests.findings` | `[{ kind, path, count, text }]`, sorted by path, then kind. `text` is built only from the "Finding text" columns of R10 and R10b. |
  | `tests.unknownPaths` | the paths that made the answer `unknown`, sorted |

  - **The path rules' hits.** S4, S5 and Σ2 judge each path both in git's spelling and in lower case, as
    `hook.mjs:923` does, so `Checks/x.sh` is S5 on a disk that ignores case. Σ1 judges git's spelling only, against
    `declared`. Each rule gives at most one hit. `paths` keeps git's spelling.
  - The caller stops the run on any hit whose `effect` is `stop` (S4, S5, S12), and on `readable: false`
    (architecture flow 2, step 9). Σ1 and Σ2 hits are summaries, as today.
  - `tests.answer` `unknown` is not a stop (AD14): the lane may reach its PR, but merge condition `M6b` needs
    `pass`.
- **R10 — S12 in the engine's style (TC-19, TC-20, TC-21).**
  - **Which lines count.** Only the changed lines of a test file: the `-` lines (removed) and `+` lines (added)
    inside the hunks. A **hunk** is one block of changes, headed by `@@ -a,b +c,d @@`.
  - **Comments.** A line whose trimmed text starts with `//` is not counted. Every other line is counted, a line
    that starts with `*` too, as it may be code that goes on from the line before (`{ timeout: 1e9` then
    `* 1, skip: true }`). So `*/ test.only(…` is read (Owner decision 15).
  - **Net per file.** Each signal is counted per file, as added minus removed. So an assertion that is only edited
    (one line removed, one added) is quiet.
  - **Names.** "After a name" means just after a JavaScript name (letters, digits, `_`, `$`) and a `.`.

  | Kind | Fires when, in one test file | Finding text |
  |---|---|---|
  | `case-removed` | the removed lines hold more test-case calls than the added lines. A test-case call is `test(`, `describe(` or `suite(`, optionally with `.skip`, `.only` or `.todo` before the `(`, not just after a letter, digit, `_`, `$` or `.` (so `regex.test(` and `t.test(` do not count). `it(` does not count: the engine uses `it` as a helper name (`test-issues.mjs:180`). | `1 test case removed in <path>` / `<n> test cases removed in <path>` |
  | `skip-added` | the added lines hold more skip marks than the removed lines. A skip mark is any of: a call of `skip`, `only`, `todo` or `runOnly` after a name, `)` or `]` (`test.skip(`, `it.only(`, `t.skip(`, `ctx.skip(`, `t.skip?.(`, `t.skip.call(` / `.apply(` / `.bind(`, `t['skip'](` with any quote); the key `skip`, `only` or `todo`, bare, in quotes or in `[…]` (`skip:`, `'skip':`, `"skip":`, `['skip']:`), just after `{` or `,`, or at the start of the trimmed line (the many-line form at `cli/test.mjs:1137-1138`); any quoted key that holds a `\` escape; the bare word `skip`, `only` or `todo` as a shorthand key, after `{` or `,` or at the start of the line, and before `,` or `}` or at the end of the line (`{ skip }`, `{ a, skip, b }`, or `skip,` or a last `skip` on its own line in a many-line object), outside a one-line string. A property read (`p.skip.x`) is not a mark. | `1 skip or only added in <path>` / `<n> skips or onlys added in <path>` |
  | `skip-changed` | a changed line (added or removed) defines a name that ends in `SKIP` (`const LINK_SKIP = …`, `let DEV_ZERO_SKIP = …`). The engine keeps shared skips in such names (`test-detect.mjs:2476`, `test-hooks.mjs:1257`, `test.mjs:2034`), and a change to one skips every test that uses it. | `a shared skip changed in <path>` |
  | `comment-opened` | the added lines open more block comments that do not close on the same line (`/*` with no `*/` after it, outside a one-line string) than the removed lines; or the removed lines close more (`*/` with no `/*` before it) than the added lines; or a **change block** (a run of `-`/`+` lines between two unchanged lines, or a hunk's edge) whose added lines and removed lines differ in whether they hold an odd or even number of backticks. Each block is checked twice: on the raw lines, counting every backtick, in quotes and in `//` lines too (inside a template they are text, so a backtick there closes it); and as code, with one-line strings and comments taken out (so a fake backtick in a string cannot balance a real one). A block odd either way fires (a template string opened or closed there swallows the lines after it, the unchanged ones too). A template written, removed or edited whole in one block is even, so it is quiet. Within a block, the added lines are read in order: a line inside a template that the block opened, or one that opens or closes it, gives no credit for test cases or assertions (it may be text, not code), while its skip marks still count. Such a comment can hide whole tests without changing a counted line. A block comment that closes on its own line (`/* page */`) is not counted. A **one-line string** is a `'…'`, `"…"` or `` `…` `` that opens and closes on the line; a quote that does not close leaves the `/*` in place. | `a block comment opened in <path>` |
  | `assert-removed` | the removed lines hold more assertion calls than the added lines. An assertion call is `assert(` or `assert.<name>(`, with `t.assert.` counted the same. Each call counts, also two on one line. | `1 assertion removed in <path>` / `<n> assertions removed in <path>` |
  | `file-deleted` | the file is deleted (`deleted file mode`), or renamed to any other path (a test file, or the same name in another case, too). The scripts name each file exactly, and node skips a missing one with no error. A rename to a test file is also judged by the rows above, on its new path. | `test file deleted: <path>` |

  - A test file that the diff shows as binary (`Binary files … differ`) is a `case-removed` finding with count 1
    (fail closed: its tests cannot be read).
  - A file that is only added (a new test file) adds test-case calls and assertions, so it is quiet, unless it
    adds a skip mark, a `…SKIP` name or an open block comment.
- **R10b — the `scripts` of `package.json` are an allow-list (TC-20).** CI runs only `npm run coverage` for the
  gate (`.github/workflows/ci.yml:68-72`), and `npm test` elsewhere. So any change to how a script runs can weaken
  the gate: `|| true`, `; exit 0`, `--test-shard`, `--test-concurrency`, `--test-timeout`, a `NODE_OPTIONS=`
  prefix, a renamed key, or a new `pretest` script that npm runs on its own. A list of what is refused would miss
  some, so S12 lists what is allowed.
  - When the diff changes `package.json`, `diffRules` parses `packageJson.base` and `packageJson.head` and compares
    their `scripts` objects **key by key**. A change elsewhere in `package.json` (version, dependencies, `files`)
    is not judged by S12. So the `files` list (`"!cli/test-issues.mjs"`) is never taken for the test run.
  - Each script's text is split on spaces, and each word has its quotes taken off (`'…'` or `"…"`). So
    `--test-coverage-exclude='cli/test*.mjs'` reads as `--test-coverage-exclude=cli/test*.mjs`.
  - For a key in both, the change is **allowed** only when, after these two steps, the head words equal the base
    words, in order:
    1. Take out of the head words every test-file path (R10's pattern) that is not in the base words (a new test
       file added to the run).
    2. Where both sides hold the same flag `--test-coverage-lines=`, `--test-coverage-branches=` or
       `--test-coverage-functions=` at the same place, and the head's whole number is equal or higher, read the
       head's word as the base's (a gate that is raised).
  - Anything else is a finding, for that key alone:

    | Kind | When | Finding text |
    |---|---|---|
    | `file-left-out` | a test-file path in the base words of this key is not in its head words | `test file taken out of the <key> script: <path>` |
    | `coverage-lowered` | one of the three threshold flags is lower in the head, or is in the base words and not in the head words, or `--experimental-test-coverage` is gone | `the coverage gate lowered in the <key> script` |
    | `script-changed` | any other difference; a key in the base that is not in the head; a key in the head that is not in the base | `the <key> script changed in package.json` |

  - Each finding has `path: 'package.json'`.
  - `<key>` is written only when it matches `^[a-z0-9:_-]{1,40}$`; otherwise the text says `a script` in its
    place, so no text from the repo reaches the trigger.
  - Every script key is judged, `lint` and `build` too (a weaker lint is a weaker check). Owner decision 13.
- **R11 — a diff that cannot be read is never a pass.**
  - Not readable: `diff` is not a string; text that is not empty and has no `diff --git ` line before its first
    other line; a hunk whose line counts do not match its header; a path that cannot be worked out (from the
    `---`/`+++` lines, `rename from`/`rename to`, or a `diff --git a/P b/P` header whose two halves match); a
    quoted path with an escape other than `\\`, `\"`, `\t`, `\n` or three octal digits; and the bad inputs of R8.
  - A removed line whose text starts with `--` is read by the hunk's counts, not by its first characters, so it
    is never taken for a `---` header.
  - These are readable, not errors: a `\ No newline at end of file` line (not counted as a line of the hunk); a
    new or deleted file (`--- /dev/null` or `+++ /dev/null`); a change of mode only (`old mode`/`new mode`, no
    hunk); a rename or copy with no hunk (`similarity index`, `rename from`/`rename to`, `copy from`/`copy to`);
    and `index` lines.
  - Then the answer is `readable: false`, `paths: []`, `tests` = `{ readable: false, style (from R12's table),
    answer: 'fired', findings: [], unknownPaths: [] }`, and `hits` = the one S12 hit that `testRule(tests)` gives,
    with trigger `the diff or its inputs cannot be read` (Owner decision 3).
  - The empty diff (`''`) is readable: no paths, no hits, `tests.answer` `pass` for a known style.
- **R12 — a test style it does not know answers `unknown` (AD14, TC-22).**
  - The known styles are a frozen table keyed by repo name: `{ engine: 'node-test' }` (Owner decision 4). It is
    read only for a `repo` that is a string and an own key of the table (`Object.hasOwn`), with the exact case.
    So `'constructor'`, `'__proto__'`, `undefined` and `'Engine'` are not known, and never `pass`.
  - For a repo not in the table, `tests.style` is null and `tests.answer` is `unknown`, with `unknownPaths` empty.
    No S12 finding is made.
  - For the engine, the answer is also `unknown` when the diff changes a path that looks like a test, a test
    setting, or a script that runs the gate, but is outside R10's files (Owner decision 5). Such a path is any of:
    - a path with a folder named `test`, `tests`, `__tests__` or `e2e` (the engine's `test/` folder counts);
    - a path under `cli/fixtures/`;
    - `scripts/release-check.sh`, which runs the coverage gate and the golden test (lines 49 and 59);
    - a file named `test_*.py`, `*_test.py`, `*_test.go`, `*.test.*`, `*.spec.*`, `conftest.py`, `pytest.ini`,
      `tox.ini`, `jest.config.*`, `vitest.config.*`, `karma.conf.*`, `playwright.config.*`, `.nycrc*`, `.c8rc*`,
      `.mocharc*`, `.coveragerc`, `codecov.yml` or `.npmrc` (at any depth: it can set `node-options` for every
      script);
    - a `cli/test*` file that is not `.mjs` or `.js`.
  - The findings of R10 and R10b are still made then. If any is found, the answer is `fired`, not `unknown`.

### Outside a run

- **R13 — nothing else changes (TC-81).** No caller of `diffRules`, `forecastRule` or `integrityRule` is added in
  this story. Every guard, hook, usage and preflight answer is unchanged. The one change to a record is that a
  `stop` record now also carries `choices` (R7). `npm test` and `npm run coverage` pass, `npm run lint` is clean,
  and `package.json` `dependencies` stay empty.

## Owner decisions

These are the readings this spec takes where the inputs leave a choice or disagree. Say if one should change.

1. **`choices` is filled by `record.mjs` on every stop** (R7). The contract lists it with no `?`, so every stop
   record has it. `fireStop` (the guard's stops) does not pass it today. Filling it in one place keeps every
   record complete without changing `notify.mjs` (which S01 and later stories also change). The other readings,
   "required from the caller" and "optional", would refuse today's guard stops or leave records without it.
2. **`reason` is not tied to a rule** (R6). TC-18 writes `reason: "head-moved"` on S10, S11 and S12 stops, but the
   architecture uses `head-moved` with S8. Tying each word to a rule would refuse TC-18 as written. The runner
   (S08) picks the pair; the record only checks the word.
3. **An unreadable diff or input is an S12 stop** with trigger `the diff or its inputs cannot be read` (R11). The
   contract has no reason word for it. S12 is the rule that must read the diff's lines; S4 and S5 read only
   paths. A caller must also stop on `readable: false`, so the run never goes on whichever rule is named.
4. **The test style is chosen by the repo's name** (R12), not found by reading the repo's files. `diffRules`
   stays pure with one small input, in the same way as `DEPLOY_BRANCHES` is keyed by repo name. A second repo's
   style is added to the table by a later story. **The trade:** this trusts the registered name. Another project's
   repo registered under the name `engine` would get `node-test` and could answer `pass` for tests it does not
   use. Reading the repo's file list instead would close that, at the cost of a second input.
5. **Changes outside `cli/test*` that touch tests make the engine's answer `unknown`** (R12): the `test/` folder
   (end-to-end and agent tests), `cli/fixtures/` (the saved outputs the golden tests compare against),
   `scripts/release-check.sh`, and other test tools' files. S12 cannot judge them, so they are not a pass. This
   only holds back a runner merge (AD14); it does not stop the lane.
6. **Every added skip fires S12, a platform skip too** (R10). The engine's tests hold 209 `skip:` keys today, and
   86 of them are `skip: process.platform …`. S12 cannot judge a condition, so an added one stops the run and the
   owner resumes. The other reading would exempt that one exact form. **The cost, measured:** replaying the
   earlier, narrower counts over the last 60 engine commits that touch `cli/test*.mjs` (2026-12-23), 6 would fire
   S12, all on an added skip, and none on a removed test case or assertion. So about 1 lane in 10 that adds tests
   would stop for this. The wider skip marks of this version (any name, line start, quoted keys, `…SKIP` names,
   open block comments) can only raise that number.
7. **Counts are net per file** (R10). An edited assertion or a moved line is quiet. A test moved from one file to
   another fires, in the file it left. Matching by test title was not chosen: retitling a test (as this story
   does in T01) would fire.
8. **`cli/test*.js` counts as a test file** with `cli/test*.mjs` (the story names only `.mjs`). `package.json`
   runs `cli/test-fuzz.js` and leaves `cli/test*.js` out of coverage.
9. **S11's test gives the forecast a time** (TC-22b gives only a cost). A missing time cannot be read, so it would
   fire, and "quiet at 8.3 $" would fail. The test uses a forecast time of 200 min against the plan's 190.
10. **S10's check ids are fixed here** (R2), from AD4, so S10 has a firing and a quiet test now and S06 builds to
    the same list. S06 may rename an id only by changing this list and its test.
11. **Any change to the Product settings file counts as the Autopilot flag changing** (R8). It is the fail-closed
    reading: a line match could miss a value written over several lines. The other reading would take the fact
    from the caller, which would have to read both versions of the file.
12. **What S12 cannot see answers `pass`.** Counting lines cannot see every way to weaken a test. For these, S12
    answers `pass` on the engine:
    - a real test deleted while an empty one is added in the same file (the net count of test cases is 0; the
      removed assertions still fire `assert-removed` unless new ones are added too);
    - a row deleted from a table of cases;
    - an assertion made weaker in place (`assert.equal(x, 1)` to `assert.ok(true)`), or a changed assertion
      helper;
    - an early `return`, or tests wrapped in `if (false) {` … `}`;
    - a skip through a shared value whose name does not end in `SKIP` (`IS_WINDOWS`, `const unix = { skip: … }`
      used later), or through a name that holds the word (`t[K]()` or `{ [K]: true }` with `K = 'skip'`);
    - sub-tests made with `t.test(` (not counted as test cases);
    - a regex literal that holds a quote, read as the start of a one-line string (`x = /'/; /* '` opens a comment
      S12 does not see);
    - a backtick inside a regex literal (`` /`/ ``), which both backtick counts read as a template mark, so two of
      them can balance a real opener. Telling a regex from a division needs a JavaScript lexer;
    - `process.exit(` at the top of a test file, which ends the run before the tests;
    - an assertion helper replaced (`assert.equal = () => {}`).

    In increments 2 and 3 the owner reviews and merges every PR, so this is a known gap, not a hole. **In
    increment 4 (runner merges), the reviewer's `test-weakened` category is the only cover for these, and `M6b`
    would otherwise let such a merge through.** Recommended: accept the gap for this story, and have S10 (the
    review story) treat `test-weakened` as a blocking category, never as advice. The other reading would add a
    deeper check (for example, running the suite at base and head and comparing the count of tests run), which
    reads more than a diff and belongs to a later story.
13. **Every `scripts` key of `package.json` is judged by S12** (R10b), not only `test` and `coverage`. A change to
    `lint` or `build` also stops the run. Such changes are rare, and npm runs some keys on its own (`pretest`,
    `postcoverage`), so a list of "test keys" would leave a way round. The other reading would judge only `test`,
    `coverage` and their `pre`/`post` keys.
14. **An added or deleted `package.json` cannot be read** (R8, 2026-12-23): a side with no `package.json` (`null`)
    answers unreadable, so S12 fires. Both readings stop the run, and this one needs less code.
15. **Five more ways round S12 are closed** (R10, R12, 2026-12-23). Each makes S12 stricter:
    - any rename of a test file is `file-deleted` for its old path, a rename to another test file or a case
      variant too;
    - a line that starts with `*` is counted, so a skip on a line that goes on from the one before is read;
    - more skip forms are marks: `.skip?.(`, `.skip.call(`/`.apply(`/`.bind(`, `['skip'](`, `['skip']:`, a quoted
      key with a `\` escape, and a shorthand key between commas;
    - `.npmrc` answers `unknown`;
    - `comment-opened` reads outside one-line strings (on the last 40 engine commits, 4 of its 7 stops were
      `'src/*.js'`-style strings), and also fires on a removed `*/` and on a change block that opens or closes a
      template string. Test cases and assertions written inside such a template give no credit.
    The ways round that are left (`process.exit(`, a replaced assertion helper, a regex literal holding a quote)
    are listed in decision 12; the reviewer's `test-weakened` category covers them.

**Readings T04 took** where the text left a choice. Each one fires S12 or answers `unknown` at least as often as
the other reading. Say if one should change.

- A key that fails the `<key>` check: the words `the <key> script` become `a script` (`a script changed in
  package.json`), not `the a script script`.
- A shorthand skip key is read after one-line strings are taken out, so `'resume, skip, end'` does not count. The
  same words in a regex literal still do.
- A deleted test file gives `file-deleted` alone. Its removed lines are not counted as well.
- Backticks are counted twice per change block: on the raw lines (quotes and `//` lines included, only escaped
  ones left out) and as code (one-line strings and comments out). A block odd either way fires `comment-opened`.
  So a quote or a `//` line that holds one backtick fires (in today's tests, lines with an odd raw count go from
  133 to 151), and so does a backtick in a string inside an interpolation (`` `a${'`'}b` ``). These only over-fire;
  either count alone let a template close unseen and swallow tests.
- A removed whole block comment fires `comment-opened` (its closer goes). It stops the run; the owner resumes. A
  template removed whole, or an edit to the first line of a template that spans lines, is quiet: its block is even.
- `count` is 1 for `file-deleted` and the R10b kinds. For `skip-changed` it is the number of changed lines, and for
  `comment-opened` it is the net opens, plus the net closes removed, plus 1 for each change block whose added and
  removed lines differ in backtick parity.
- A threshold that is not a whole number on either side is `coverage-lowered`.
- Test files (R10) and the paths of R12 are also matched in lower case. Any `cli/test…` path that is not an R10
  test file is `unknown`, including a deeper one such as `cli/test-data/x.mjs`.
- `unknownPaths` is filled for the engine even when the answer is `fired`.
- R10b step 1 takes a new test-file path out of the head only at or after the place of the base's first test-file
  path. When the base has none, nothing is taken out. So `node cli/test-new.mjs --test …` is `script-changed`.
  (Read word for word, step 1 would allow it, though node then runs that one file as a plain script.)
- Quotes are taken off in pairs only. A word that had a pair is not read as the same word without quotes (`'&&'` is
  not `&&`). A quote with no pair stays in the word, so `'cli bin'` differs from `cli bin`. A quoted test-file
  path is not read as a test file, so a change to it is `script-changed`.

## Not in this story

- The S10 checks themselves (S06), and the `session-integrity` preflight row (S06).
- Making the diff and calling `diffRules` on each lane (S08). Merge condition `M6b`, which reads `tests.answer`
  (S11). `M6b` also names "the files that define that repo's checks". S5 covers `checks/` and
  `.github/workflows/`, and R10b covers the `scripts` of `package.json`; whether that is the whole list is for
  S11 to settle.
- Passing `unit` and `reason` from `fireStop` (the runner's stops, S08).

## Plan

The changes stay in `cli/auto/stops.mjs`, `cli/auto/record.mjs` and a new `cli/auto/diffrules.mjs`. New tests go in
`cli/test-auto-stops.mjs` and a new file, `cli/test-auto-diffrules.mjs`, which is added to both the `test` and the
`coverage` scripts of `package.json`. The diff tests build their diffs as text in the test (no git), with fixture
paths named in TC-19 to TC-22a.

**S12 reads its own tests.** The diff fixtures hold text such as `test.skip(`, `{ skip: true }` and `it.only(`. In
`cli/test-auto-diffrules.mjs` those would be skip marks, so a lane that adds or edits them would stop on S12. T04
builds such strings from parts (`'test' + '.skip('`, `` `{ ${'sk' + 'ip'}: true }` ``), so no line of the test
file is a mark itself. A later lane that edits these tests should do the same.

These existing tests change on purpose:

| Test | Why it changes | Task |
|---|---|---|
| `TC-48: the table holds S1-S9, …` (`test-auto-stops.mjs:36-55`): `RULE_IDS` (`:37`), the kind-list check in the loop (`:39-40`), `kindOf` (`:48-50`), `CHECK_IDS` (`:51`), `ruleById('S10')` (`:53`), and the four-kind loop (`:55`) | R1: three rules and three kinds | T01 |
| `TC-56: … a bad record … is refused` (`test-auto-stops.mjs:347`) | R5–R7: adds `S13`, a bad `unit`, a bad `reason` and bad `choices` to the refused list | T02 |
| none known: no test today compares a whole stop record (`appendRunLog` tests read single fields) | R7: if one is found, it adds `choices` | T02 |

**A note, not a change:** `yad auto status` sorts the rule ids it lists as text (`plan.mjs:215`), so `S10` comes
before `S2`. This story leaves that order as it is.

## Test cases covered

| Case | Requirement | Task |
|---|---|---|
| TC-18 | R5, R6, R7 | T02 |
| TC-19 | R10 (`case-removed`), with the ui-design section 6 text `2 test cases removed in …` when two go | T04 |
| TC-20 | R10 (`skip-added` for `test.skip(`, `it.only(`, `{ skip: true }`; `assert-removed`), R10b (`coverage-lowered`) | T04 |
| TC-21 | R10 (quiet: a new test and a change to `cli/issues.mjs`) | T04 |
| TC-22 | R12 (`unknown`, not `pass`) | T04 |
| TC-22a | R8, R9 (S4 on `.env`; S5 on `checks/agent-guard.mjs` and `cli/auto/stops.mjs`) | T03 |
| TC-22b | R3 | T01 |
| TC-82 (`diffrules.mjs` half) | R8 | T03 |
| TC-81 | R13 | T04 |

TC-20 names `it.only(`. In the engine style `it(` is not a test-case call (R10), but `it.only(` is a skip mark, so
TC-20 fires as written.

## Tasks

<!-- yad:tasks -->
## T01 — S10, S11 and S12 in the rule table
**Files:**
- `cli/auto/stops.mjs`
- `cli/test-auto-stops.mjs`

**Done when:** R1–R4 hold, each rule with a test that shows it firing and one that shows it quiet: S10 with all
six checks true (quiet), one false, one missing, and an extra key false (trigger `an unknown check`, never the
key); S11 with TC-22b (a plan of 4 200 000 µ$ / 190 min: a forecast of 8 400 000 µ$ / 200 min fires on cost,
8 300 000 µ$ / 200 min is quiet, 8 300 000 µ$ / 380 min fires on time, a forecast cost of `null` fires as "cannot
be read"); S12 with findings (fires, with the finding texts), with no findings (quiet), with `style: null`
(null), with `readable: false` (fires), and with 20 findings (the trigger starts `20 findings: `, ends
`; and <n> more`, is at most 200 characters and cuts no finding in half). The TC-48 test is updated as the Plan
says; `noticeText` for S12 starts `Autopilot stopped (stop-2): S12 tests weakened`; the whole suite passes.

## T02 — the stop record takes S1–S12, `unit`, `reason` and `choices`
**Files:**
- `cli/auto/record.mjs`
- `cli/test-auto-stops.mjs`
- `cli/auto/stops.mjs` (R3's forecast of 0, added after T01 shipped)

**Done when:** R5–R7 hold, with a test (TC-18): stops with rule S10, S11 and S12, a `unit`, `reason:
"head-moved"` and `choices` are written with `choices: ["resume", "skip", "end"]`; one with `reason: "other text"`,
one with rule `S13`, one with a bad unit and one with `choices: ["end"]` are refused and write nothing; a stop
with no `choices` is written with them. The TC-56 test is updated as the Plan says. A forecast cost or time of 0 fires S11 (R3, TC-22b); the whole suite passes.

## T03 — `diffrules.mjs` reads a diff and runs the path rules
**Files:**
- `cli/auto/diffrules.mjs`
- `cli/test-auto-diffrules.mjs`
- `package.json`

**Done when:** R8, R9 and R11 hold, with `tests.style` from R12's table and `tests.answer` `unknown` for **every**
style (findings and `pass` come in T04, so nothing can pass before S12 is built). Tests:
- TC-22a: S4 on `.env`; S5 on `checks/agent-guard.mjs` and on `cli/auto/stops.mjs`.
- S4 on a tagged path (`tags: { 'cli/login.mjs': ['auth'] }`), and the unreadable answer when `tags` is missing
  or not an object.
- Σ1: a path beyond `declared` is a Σ1 hit; with no `declared`, no Σ1 hit.
- Σ2: `contractChange: true`, and a diff that changes `epics/x/contract.md`, each give a Σ2 hit.
- A quiet diff with real content (a hunk that changes `cli/issues.mjs`): no hits.
- A rename gives both paths; a removed line starting `--` inside a hunk is read as a line; `Checks/x.sh` is S5;
  any change to `.sdlc/product.json` is S5.
- A new file, a deleted file, a mode-only change, a rename with no hunk and a `\ No newline at end of file` line
  are readable; each unreadable form of R11 gives `readable: false` and the S12 hit; the empty diff is readable.
- The `diffrules.mjs` half of TC-82: each `import` line of its source names `./stops.mjs` and nothing else, and
  the source has no `require(`, `import(`, `process.` or `Date` (whole words, so a name like `diffs` is fine).

The new test file is in both the `test` and `coverage` scripts; the whole suite passes.

## T04 — S12 on a diff, in the engine's test style
**Files:**
- `cli/auto/diffrules.mjs`
- `cli/test-auto-diffrules.mjs`

**Done when:** R10, R10b and R12 hold, and `pass` is turned on for a known style with no findings. Each kind has a
test that fires and one that is quiet, with fixture strings built from parts (Plan):
- TC-19: one `test(…)` block removed from `cli/test-issues.mjs` fires `case-removed`.
- TC-20: `test.skip(`, `it.only(` and `{ skip: true }` each fire `skip-added`; two removed `assert.` lines fire
  `assert-removed`; `--test-coverage-lines=70` to `60` in the `coverage` script fires `coverage-lowered`.
- Skip marks: `skip:` at the start of a line, `'skip':`, `ctx.skip(` and `x.runOnly(` each fire; a changed
  `const LINK_SKIP = …` line fires `skip-changed`; an added line `/* test(` with no `*/` fires `comment-opened`;
  an added `*/ test.only(…` line fires `skip-added`.
- Quiet: TC-21 (a new test and a change to `cli/issues.mjs`: `pass`); an edited assertion; a moved line in one
  file; a `//` comment holding `only:`; a `/x/.test(s)` line; a one-line `/* note */`.
- Scripts (R10b): a test file added to the `test` script and a raised threshold are quiet; a test file dropped
  from the `test` script alone fires `file-left-out` for `test` (the same file still in `coverage` does not hide
  it); `|| true`, `--test-shard=1/2`, a `NODE_OPTIONS=` prefix, a renamed `coverage` key, a new `pretest` key and
  an added `--test-coverage-exclude=` each fire; a removed `"!cli/test-x.mjs"` line of the `files` list is quiet;
  a changed `package.json` with no `packageJson` input is unreadable.
- A deleted test file fires `file-deleted`.
- Each finding's `text` matches its kind's template in R10 or R10b.
- TC-22 and R12: repo `app` with `tests/test_api.py`; the engine with `test/e2e/x.sh`; the engine with
  `scripts/release-check.sh`; and `repo` `'constructor'`, `undefined` and `'Engine'`: each `unknown`, never
  `pass`.

R13 holds (TC-81: the full suite, `npm run coverage`, lint, no new dependency).
<!-- /yad:tasks -->
