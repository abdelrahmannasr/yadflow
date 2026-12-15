# The `yad` CLI — install, update, reconcile, drive the gates

The full command reference for the `yad` CLI. For an introduction see the
[README](../README.md); for a step-by-step walkthrough see [`WALKTHROUGH.md`](WALKTHROUGH.md) or the
[plain-language team guide](../TEAM-GUIDE.md).

The module ships a zero-dependency CLI, published to npm as
[`yadflow`](https://www.npmjs.com/package/yadflow). Run it with `npx` from your **Product** repo —
no clone needed.

> **Platform support.** Linux and macOS are first-class — the test suite, the bash check gates, and
> the end-to-end harness all run on both in CI. **On Windows the agent hooks run natively, without
> WSL** (E113): they are Node scripts, and CI runs them and the Windows-facing CLI tests on Windows.
> Claude Code needs **Git Bash** (part of Git for Windows) to run hooks there. Set
> `git config core.autocrlf input` in the Product clone — approvals are bound to exact bytes, and a CRLF
> checkout reads them as stale (`yad doctor` warns). The bash check gates run on your CI runner, not your
> machine. The rest of the CLI, the full suite and the end-to-end harness are not yet tested on Windows.
> Requires **Node.js ≥ 18**. The details, per agent and per tool: [Platform support](#platform-support).

## Commands

The commands, by what they are for:

| Group | Commands |
| --- | --- |
| Start a workspace | `new`, `init`, `join`, `setup` |
| Drive the lifecycle | `next`, `epic new`, `foundation`, `gate`, `skip` / `defer` / `unblock`, `mode`, `dial`, `kill`, `skill` |
| Drafts and owners | `capture`, `claims`, `fold`, `assign` / `unassign` / `owners` |
| Build | `commit`, `open-pr`, `ship`, `review`, `checkpoint`, `tidy up`, `story frames` |
| Code repos | `repo` (`list`, `clone`, `refresh`, `sync`), `risk-map`, `codeowners` |
| Feature threads | `thread`, `reconcile` |
| Read the record | `history`, `index`, `usage`, `standup`, `issues`, `docs`, `map`, `reports` |
| Keep healthy | `doctor`, `check`, `update`, `migrate`, `report`, `sync-status` |

**Where a command runs (E80).** A **workspace** is the folder that holds the Product and the code repos
side by side. It carries `.yad-workspace.json` — `{ "version": 1, "product": "product" }`, the Product
folder's name and nothing else (the repo list stays in the Product's `repos.json`). It is per machine:
`yad new`, `init` and `join` write it, and `yad check --fix` writes it for a Product whose registered
repos live beside it (`yad check` and `yad doctor`'s `workspace-file` line say when it is missing).

- **A Product command** (`next`, `gate`, `epic`, `doctor`, `check`, `update`, …) run anywhere inside
  the Product, or inside any repo the Product **registers** in `repos.json` (any folder in it; a link
  to it counts), works on the Product and says so on stderr — `Product: ../product (from
  .yad-workspace.json)` — never on `--json` stdout. Anywhere else in the workspace — the workspace folder
  itself, a repo the Product does not register — there is no Product: a workspace can be a shared folder
  such as `~/Projects`, holding other teams' repos, and those must never reach this Product. yad names
  where the Product is instead (`the Product is product: cd there`), and `yad setup` refuses to make the
  workspace folder a second Product. The same rule holds for a git repo nested inside the Product's own
  folder (`vendor/lib`): it reaches the Product only if the Product registers it (or it is a git worktree
  of a repo the Product registers, #515).
- **`risk-map`, `codeowners` and `ci check`** run inside a registered repo's own checkout work on that repo; run from
  the Product (as before), or from a worktree or repo nested inside a registered one, on every registered
  repo.
- **A code-repo command** (`commit`, `open-pr`, `ship`, `review`) works on the repo you are in.
  `open-pr`, `review` and `ship`'s PR step also read the Product beside it: run in a registered repo
  without `--repo`, they take that repo's recorded name, platform and default branch. `open-pr` and
  `review` do so from any folder inside the repo, and work at its top; `commit` and `ship` run from the
  repo's top, as before. A git worktree of a registered repo — one yad made, one made with `git worktree
  add`, or an agent tool's (such as `.claude/worktrees/<name>`), inside the repo or beside it — is that
  repo on another branch: it gets the recorded name, platform and default branch, and the command works in
  the worktree's own folder, never in the repo's checkout (#515). A repo nested inside a registered repo is
  another repo: the command works there, as it did before E80.
- **`--dir` always wins.**
- **A command that writes the Product** (`update`, `check --fix`, `epic new`, `foundation new`,
  `skill bind`/`unbind`, `dial … --to`, `kill`/`unkill`, `docs sync --wire`) refuses a
  folder that is not a Product, rather than writing its files into a code repo.
- A workspace file **inside a git work tree** (a repo could commit one pointing at a folder of its own),
  in your home or temp folder, or of another `version` is not used: yad stops there and says why, rather
  than going on up to whatever Product lies above. It is never written there either.

| Command | What it does |
|---------|--------------|
| `yad new <name>` | Greenfield front door (E79): makes `<name>/product/`, runs `git init` on branch `main`, then runs `setup` inside it (every setup flag passes through; greenfield unless `--brownfield`). Under `--json` setup's answers are checked before the folder is made (E159). Refuses a name with a separator or a leading `.`/`-`, a folder that is not empty, and a folder inside a git repo. **Creates no remote** — it prints the `gh repo create` / `glab repo create` lines (after the first commit) for you to run. |
| `yad init` | Brownfield front door (E79), run in the folder that already holds your repos: makes `product/` there (or uses the one child with `.sdlc/product.json` or the older `.sdlc/hub.json`; `--path <folder>` names it — an existing folder that holds files and is not a Product is refused, so your code never becomes the Product), then runs `setup` inside it with one yes/no per repo found beside it (yes also **wires** it: its CI gates and PR template are written into it, as `setup` does for every repo it connects) — the platform read from its `origin`, the default branch from `origin/HEAD` else the branch it is on. Refused inside a git repo (for one repo holding all the code: `yad setup --brownfield --monorepo` in it). `--connect <all\|none\|name,name>` answers the per-repo question for every repo at once; under `--json` the answers are checked before `product/` is made (E159). |
| `yad join <url> [folder]` | Teammate front door (E79): clones the Product into `[folder]/product/` (default folder: the URL's last name, so `new acme` → `acme.git` → `acme/`), then every repo its `repos.json` lists, at its Product-relative `path`. Each entry is judged first: a path outside the workspace (by its text), a path with a link among the folders on its way (a link the Product commits — `evil -> ../../..`, `g -> .git` — would make the clone land somewhere its path does not say), a path through a `.git` folder (any case, and Windows' `GIT~1`: a clone there would plant a git config or hooks that run commands — `setup` refuses these paths too), a path through a file, a missing `git_url`, a URL starting with `-`, a folder in the way are reported and skipped; a failed clone never stops the rest, and exits 0 (a failed **Product** clone exits 1). Then only per-machine steps: the skill copies the Product's git **ignores** (`--ide-targets` picks the folders; ignore the folder itself, e.g. `.claude/` — a folder-only pattern such as `/.claude/skills/yad-*/` cannot match a folder that does not exist yet, so those copies are left as shared; a copy already there and older than this yadflow is left as it is) and the git pre-commit hook. It writes no file the team shares in your checkout — a shared skill folder that is missing or old is `yad update`'s change. It then shows the toolbox check, read from the cloned Product: the tools the team uses that this machine lacks, with how to get each; nothing is installed without asking (E85), and the agent can connect a tool after one yes with `yad toolbox connect` (E165). **Last, it runs `yad member add` (E131)**: your member file, on its own branch with its own PR/MR — the one shared change `join` makes. Any problem there is a warning and the command to run later; it never fails `join`. Re-run it to fetch what is still missing; a repo a teammate registers **after** you joined is cloned by `yad repo clone` (E81), which needs no URL. A registered repo's `git_url` must be a network address (E81 review 3; `YAD_ALLOW_LOCAL_REMOTES=1` allows an absolute path to a folder that exists outside the workspace); the Product's own URL, which you type, may be anything git clones. `--dir` is never the Product for these three: for `init` it is the workspace; for `new` and `join` it is the folder the workspace is made in. Under `--json` (E159): `--ide-targets` is join's one question, refused with `questions` before anything is cloned when it is missing; `--no-push` reaches its `member add`; and it never starts a platform login — not logged in, its result's `member` is `{written: false, person}`, the login the person runs. |
| `npx yadflow setup` | Guided first-run wizard — a short **profile interview** (solo/team, greenfield/brownfield, monorepo/separate) then the branched steps below. **Every question has a flag (E159)**, so an AI agent can ask the person in chat and pass the answers: `--solo`/`--team <n>`, `--greenfield`/`--brownfield`, `--monorepo`/`--separate`, `--tools`/`--no-tools`, `--ide-targets <a,b>`, `--git-init`/`--no-git-init`, `--reconfigure`/`--no-reconfigure` (change the settings an earlier setup wrote: the platform, the default branch and the tools), `--platform <github\|gitlab\|none>`, `--default-branch <name>`, `--design`/`--testing`/`--learning <tool\|none>` (naming one turns the tools step on), `--design-url <url>`, `--testing-url <url>`, `--connect <all\|none\|name,name>` (the repos `init` found, which `--add-repo` alone does not answer, or `none` for no code repo), `--add-repo <name>=<path>[,<platform>[,<branch>]]` (repeat it for more), `--coderabbit <all\|none\|name,name>`. A bad value (an unknown platform, tool or AI tool folder, a team size that is not a whole number from 1, an `--add-repo` path outside the workspace or through a `.git` folder) is refused before anything is written. **Under `--json` a missing answer is refused before anything is written** (`YAD-CLI-001`), and the refusal's `questions` lists each unanswered one: `{id, text, choices, default, flag}`. The default branch is listed with the platform while the platform is unanswered, marked `optional: true`: it is needed only for github or gitlab. `SDLC_NONINTERACTIVE=1` still takes every default instead. Under `--json` the old `sdlc-*` skills in your home folder's `~/.claude/skills` are left alone, and `notes` says so (run `yad setup` in a terminal to tidy them). |
| `yad epic new <slug>` | **Start an epic — the engine writes its lifecycle.** Seeds `epics/EP-<slug>/.sdlc/state.json` with the step chain of a [lifecycle profile](#lifecycle-profiles-the-route-an-epic-takes), plus an empty `approvals.json`, an empty `comments.json` and the `reviews/` directory. `--type feature\|chore` (default `feature`). **A `change`, `defect` or `hotfix` needs `--parent EP-<slug>`** (E42) and takes the parent's route — a `--profile` naming any other route is refused ("takes its parent's route"). The one exception (#578): a `defect` or `hotfix` off an un-promoted **stub** may ask for `--profile chore`, the short lane — the epic (carried from the stub with `--inherits epic`, or written here with no `--inherits`), then `stories` and `stories-review`, then Build. On that lane `--inherits` naming `architecture`, `contract` or `ui-design` is refused: the short lane has no such steps. A `change`, a light-promoted anchor, or any parent that is not a stub keeps its route. `--inherits epic,architecture,contract,ui-design` carries those steps by reference: each is written `satisfied`, with `inherited: true`, `inheritedFrom` (the epic along the parent's line that owns the artifact) and `boundHash` (that artifact's hash), and `approvals.json` gets one `inherited` provenance record per carried gate. `analysis` rides with `epic`. Carrying `architecture` and `contract` (always together) writes a **pointer-lock** — `contract-lock.json` holding the owner's hash verbatim, with `inheritedFrom` and `ref` — instead of a second contract: you may skip authoring a contract, never having one. **When the owner's own lock is a pointer** (it approved its architecture but has no `contract.md`), the command follows the pointers to the epic that holds `contract.md`, binds the carried architecture steps to that epic's surface hash (a carried architecture step binds to the surface its owner's lock resolves to; the step records that epic in `boundFrom`, while `inheritedFrom` stays the epic that approved it), and writes the new lock pointing **straight at that epic** (#598). The walk stays inside `epics/` (each `ref` must be another epic's `.sdlc/contract-lock.json`), stops at a loop or after 8 hops, and needs every lock's hash to equal the next one and the last `contract.md`'s CONTRACT-SURFACE block; any break is refused with a message naming the epic the lock points at and the break. `yad doctor` checks pointer-locks with the same walk. `stories` and `test-cases` are never inherited. It refuses to carry anything the owner did not write **and** approve: a skipped step (skip it on the new epic instead), a deferred one (author it here, so the owed work follows the thread), an unfinished one, a missing artifact (for architecture: no `contract.md` with a CONTRACT-SURFACE block, and no pointer to follow), and an approved architecture with no lock or with a surface that no longer matches its lock. Off a brownfield anchor the bases carry `boundHash: null` and no lock is written. `parent:` and `inherits:` in an existing `epic.md` win over no flag, and a flag that contradicts them is refused. The `yad-change` skill decides what is inherited, then runs this. `--profile classic\|analysis-first\|chore\|spike` (default `classic`) — `chore` and `spike` are the [short lanes](#the-short-lanes), and neither carries an architecture gate, so neither may move the contract surface. Both Product-level ids (`EP-foundation`, `EP-discovery`) and both product routes are refused: the Product level has a fixed id and no `epic.md`, so `yad foundation new` seeds it. `--stub` mints a brownfield **anchor** instead: the same `classic` chain with every step `todo`, the marker `kind: "stub"` and `currentStep: "backfill-pending"`, so a defect can thread off a feature that shipped before the Product existed (`yad backfill promote` makes it a real anchor, and with `--full` wakes it). A stub is always a `feature` and always `classic`; `--type` and `--profile` are refused with it. `--json` for a script — its `next` key names the skill to run now, with a `nextSkills` array beside it when the step is bound to a chain (the same rule `yad next --json` follows: the array appears only when there is more than one). It writes **no `epic.md`, no branch and no commit**: the epic document is prose you author with the skill the chain names next. **Refuses an epic that already has a `state.json`** — nothing here overwrites a ledger, and there is no flag for it. Every skill that starts an epic runs this rather than writing a chain of its own — `yad-change` included, since E42. **`--seed bootstrap\|pack`** (EP-foundation-first-epic) marks the Product's setup epic: it writes `"seed": "<kind>"` into `state.json`, right after `profile`, and `--json` adds `seed`. `bootstrap` is a new project's first epic, and `pack` brings an existing codebase in; the yad-epic and yad-stories skills read it to follow their outline, and `yad next` prints `seed: <kind>` beside the id. It takes only a `feature` on the full chain (`classic` or `analysis-first`), and is refused with `YAD-STATE-012`, writing nothing, with `--stub`, `--parent` or `--issue`, with any other type or route, or with another value. Nothing changes a seed afterwards. |
| `yad epic new <slug> --issue <ref>` | **Seed an epic from an issue or work item (E170).** The item must be read first, or nothing is created. Its label sets the type (`bug` and `security` → defect, `feature` → feature, `enhancement`, `tech-debt` and `suggestion` → change; a `bug`, `feature` or `enhancement` label wins over a finding's label); `--type` overrides it. A defect or change takes its parent from `--parent`, then from a definite link: an `epic: EP-x` label, an `EP-x` named in the item, or a parent item already linked to an epic. If two epics are found it stops and asks. If none is found it creates a stub parent, `EP-<slug>-parent`. yad never guesses a parent from similar wording. The link and write-back work as in `yad issues link`. |
| `yad backfill promote <epic> --repo <name> --feature <feature> [--full] [--json]` | **Turn a stub into a real anchor once its backfill spec is approved (E17b).** A stub is the anchor `yad epic new --stub` mints for a feature that shipped before the Product tracked it. This is the command the `yad-backfill` skill's `promote` step runs; no skill edits `state.json` by hand any more. It reads `specs/backfill/<feature>/spec.md` in the checkout of the repo named `<name>` in `.sdlc/repos.json` (`<feature>` is the folder's exact name, in the same case). **It refuses unless the epic is a stub and that spec's frontmatter says exactly `verified: true`, both in the checkout and as committed at that repo's HEAD**, so an approval nobody committed promotes nothing. The spec is read as the backfill gate reads it: only a closed frontmatter block, and the last line that sets the key, which must be `verified: true` (`True` or `TRUE` too) with nothing after it. It names every condition that is missing (`--json`: a `missing` list of `stub` and `verified-spec`). CI's gate reads the spec on the base branch, so an approval committed on a branch but not merged yet passes here and still fails the gate. Then it writes two files together: `epic.md` gets `verified: true`, loses its `stub:` line, and gains `backfill: { repo: <name>, spec: specs/backfill/<feature>/spec.md, promoted: <date> }`; `state.json` loses `kind: "stub"` and keeps its `type`. A **light** promote (the default) sets `currentStep: "backfill-done"`, a documented anchor that changes and defects thread off; **`--full`** sets `currentStep: "epic"` and opens the `epic` step, to run the Shape steps and lock a contract. If either write fails, both files are put back as they were. A promote cut short (only some stub markers left) is finished when the ledger is on `backfill-pending` or on the step the flavour writes; when only `epic.md`'s `stub:` line is left, `epic.md` alone is finished (with the flag that matches the ledger: `--full` unless it is on `backfill-done`) and the ledger, which may have moved on, is kept — but only for a ledger on `backfill-done`, or an `epic.md` that says `origin: brownfield`; a stray `stub:` line on an epic that never was a stub is refused. Anything else is refused, naming the step. A light promote is not made full later by this command: a documented anchor goes under Shape through a change threaded off it (`yad-change`). A link at `epic.md` or `state.json` is refused with `YAD-STATE-001` and never read through. **On a verified ledger it refuses and writes nothing**, as `yad gate approve` does: CI is that ledger's only writer and has no promote yet, so the stub stays an anchor. It writes no branch and no commit; commit the two files together. `--json` answers `epic`, `promote` (`light` or `full`), `currentStep`, `repo`, `spec`, `promoted` and `finished` (true when it finished a promote cut short). |
| `yad foundation new` | **Start the Foundation — the Product level (E75).** Seeds `foundation/.sdlc/state.json` with the two-step `foundation` route (`foundation` → `foundation-review`), under the fixed id `EP-foundation`, plus an empty `approvals.json`, an empty `comments.json` and `foundation/reviews/`. Run once per product, before any epic; then the `yad-discovery` skill writes the sections — `purpose.md`, `scope.md`, `mvp.md`, `roadmap.md`, `stack.md`, `repos.md`, and the optional `market.md` and `risks.md` — and `yad gate open EP-foundation foundation/` opens its review. It writes **no section, no branch and no commit**. A section that still holds nothing but its template makes `yad gate open` and `yad gate sync` warn "Foundation not written yet", and `yad doctor` reports it as `foundation:unwritten` once the review has opened or passed (E76) — a warning, never a refusal. **Refuses a second Foundation**, and **refuses a product still on the old `epics/EP-discovery/`** — a product has one product level, and `yad migrate --apply` converts the old one on a local ledger ([shape 8](migrations/shape-8.md)). `--json` for a script: `next` names the skill to run, and `sections` lists the required and optional files. |
| `yad foundation status [--json]` | **Which roadmap features are started — read, never written.** Reads the feature tables in the Foundation's `roadmap.md` (any table whose header has a `Proposed epic id` column, under its phase heading) and reports each feature from its epic's ledger: `planned` (no ledger — no `state.json` — for that id yet), `in-shape` (seeded, still in Shape), `in-build` (Shape done, not shipped yet) or `shipped` (every story in the epic's `stories/` has a Build state, every repo each story declares has a lane, and every lane is shipped — or the epic is a brownfield anchor). A table inside a code fence is an example and is not read; a heading ends a table. A row whose id is not a valid feature id, or whose ledger does not load, is named as a problem. It also lists feature epics no row proposes (folders with a ledger only; the type comes from `epic.md`, or from the ledger when there is none), since `yad-epic` may give an epic a different id. When both product levels exist it reads `foundation/` and warns. The roadmap's `Status` column is **no longer kept by hand** — editing that table after the Foundation is approved makes its approvals read as stale — so a written status is shown only where it disagrees with the ledgers (`epic-started`, the old word for a seeded epic, agrees with `in-shape` and `in-build`). Reads the old `epics/EP-discovery/` spelling too. Refuses when there is no Foundation or no `roadmap.md`. `--json`: `{ ok, epic, roadmap, approved, changed, features: [{ phase, feature, epicId, status, written, disagrees?, problem? }], unlisted, warnings? }`. **Setup epics** (EP-foundation-first-epic): an epic seeded with `yad epic new --seed` is the Product's setup work, so it is listed apart, on a `setup` line after the roadmap rows (`--json`: `setup: [{ epicId, seed, status }]`, always present, `status` in the roadmap's own words), and never under `unlisted`. |
| `yad foundation publish [--dry-run] [--json]` | **The approved roadmap becomes work items (E174).** Only after the Foundation review has passed, and refused if the Foundation changed since its approvals (a row added later needs a new review first). The refusal, and `yad foundation status`, print the step that clears it for this Product: with no platform, `yad gate approve EP-foundation foundation/ --by <name>` (the person's command); with a platform, the Foundation as it stands on a fresh review PR/MR (the steps `yad next` gives any review whose file changed after it passed) — in team mode its approvals cover it, in solo mode its merge does, recorded by `yad gate sync` on a local ledger or by CI at the merge on a verified one (the review step's `rereviews`). Not `yad gate reopen`, which refuses the Foundation. Opens one GitHub issue or GitLab work item per roadmap feature in the Product repo: the `feature` label, a priority by phase (the first phase, the MVP, is P1; the second P2; later ones P3), the label `epic: EP-x`, and the phase heading as its milestone, created if missing. Only a `Parked` or `Later / parked` heading is left out, and the output says so. The record is `foundation/.sdlc/roadmap-items.json`, outside the Foundation's fingerprint, so publishing never makes its review stale. To share it, commit the file on a branch of its own (not `review/…`) and open a pull request, for example `chore: record tracker links`. On a verified Product the `pr-title` and `pr-template` checks let a pull request of these records alone through from any branch, once a `yad update` that carries this rule has merged on the default branch (the gates run the default branch's copy of the checks) (#512). Re-running creates only rows not yet published. An item counts as published when it carries both the row's `epic: EP-x` label and the body marker `<!-- yad-roadmap: EP-x -->`, so a lost record creates no duplicate and a copied marker on someone else's issue claims nothing; if that cannot be read, nothing is created. A feature whose epic already exists is linked. `yad foundation status` shows each row's item (`item` in `--json`) and says when the Foundation changed after its review (`changed`), and `yad-epic` seeds from an item with `--issue`. It never opens an item for a setup epic (one seeded with `--seed`), even when a roadmap row names its id: that row is left out, and `notes` says so. |
| `yad guide [<epic>] [--json]` | **The step brief an AI coding agent reads before each step (E157) — read, never written.** It answers what `yad next` answers, plus what an agent needs to do the step for a person without guessing: what the step is for (`brief`, from the lifecycle default), whether it is **mandatory** or can be skipped (asked of the epic's route, with the `yad skip` command, which is the person's decision), **who does it** (`driver`: `human`, `pair` — the agent drafts, the person decides — or `agent`; the epic's own recorded driver first; a review gate is always a person's), the bound skill, the recommended skills with their `yad skill bind` command (each with the `step` it is for, `bound` — whether the step already runs it — and `installed`: `true` or `false` from the same detection `yad skill recommend` uses, `null` when it could not look; in Build, the picks of the step each open lane is on, each step once), and the toolbox tools the skill uses. Then `agent`: each command the agent runs, with its class and whether it asks first; and `person`: what only the person can do (an approval, a merge, a choice), with the exact steps, the commands, and the `verify` command that confirms it was done. Every answer also carries the rules an agent follows (`rules`, `humanOnly`, `never`), so an agent with no AGENTS.md yet has them. It never picks an epic: with several open and none named (and not on a task branch), it lists them and says to ask. With no Product here, it says how to start one. Runs from the Product or from a repo it registers. See [`yad guide --json`](#yad-guide---json-the-agents-step-brief). **`firstEpic`** (EP-foundation-first-epic): once the Foundation has passed, the guide proposes the Product's first setup epic, in the Foundation's own view and when no epic is open: `{ proposals: [{ seed, proposedEpic, command, matches, why }], optional: true }`. The kind that matches `profile.codebase` comes first (`bootstrap` for greenfield, which is also the answer when there is none, `pack` for brownfield), then the other, each only while no epic of that kind exists (any state). `proposedEpic` is `EP-bootstrap` or `EP-pack`, with `-2`, `-3`, … when the id is taken, and `command` is `yad epic new <slug> --seed <seed> --profile classic`. Each command is an optional agent step, run only on the person's yes, and the person's step asks whether to start it or a roadmap item. With every kind taken, the key is absent, never `null`. |
| `yad status [--brief] [--no-fetch] [--json]` | **Where the work stands, in about 20 lines (#349) — read, never written.** Made for the moment after a context reset (a summary, a new session, a break): one command instead of rebuilding the picture from several files. It prints: **here** — the task branch this checkout is on (`feat/<story>-<task>-…`) and that story's Build step in this repo, or why there is none; **epics** — each open epic, its step and its next action (the same words as `yad next`), with finished epics counted, not listed, and how its ships were reviewed when that is not clean (#732: `ships: N merged with no review, N self-approved`; a self-approved ship is one whose approvers include the PR/MR's own author; on a solo Product the no-review count is left off the line, since nobody else can review; an unreadable build log shows `ships: build log not read`); **open PRs/MRs** — yours, on the Product and every repo it registers, asked of the platform the way `yad standup` asks it (when the platform cannot say who you are, every open one is listed and the line says so; a repo not read is "unknown, not none"); **owed** — steps deferred as debt, recorded blockers on Shape and Build steps (a bare `blocked` is the old spelling of `todo` and is not one), open hotfix debt, done reviews whose artifact changed after they were approved (#418: review them again), and open follow-up PRs/MRs (`fix/<story>-<task>-followup-…`). Each part shows a few rows, then "+N more" and where to see them. Runs from the Product, from a repo it registers, or from a git worktree of one (the worktree's own branch is "here"). `--brief` is the only form today, so `yad status` prints the same. `--no-fetch` asks no platform. `--json` answers `{ setUp, solo, here, epics, finished, prs, owed }`, and each epic carries `ships: { noReview, selfApproved, authorUnknown }` (`authorUnknown`: reviewed ships with no recorded author, from before #732 or recorded by hand, which cannot be checked; `null` when the build log cannot be read); `prs.whose` is `yours`, `all` (who you are is not known, so `prs.listed` holds every open one) or `none` (no repo could be read), and `prs.partial` names a repo with more open PRs/MRs than one page holds. |
| `yad next [<epic>]` | **Where am I / what next.** With no epic: project-wide orientation — the one next action (run setup, start an epic, or the single active epic's step). With an epic: that epic's exact next action (a skill to invoke or a `yad` command to run). Once the epic is `ready-for-build`, it reads each story's `build-state` and prints the next **build sub-step per repo** (`spec → tasks → implement → checks → engineer-review`) plus the remaining chain and the automation dial — so Build is guided too, not just hinted at. `yad next <epic> --check <step>` exits non-zero when a step is run out of order (the precondition guard); `yad next --all` lists every epic's next action. A done review whose artifact changed after it was approved is warned under its epic, and counted in the list ("· N changed since approved"), until a fresh review's approvals cover the artifact as it stands (#418). **`--json`** emits the same answer as a machine-readable action object instead of prose — for an agent or a CI job that would otherwise have to regex the coloured output. Exit codes are unchanged. In solo mode the project view (no epic) first suggests `yad mode team` when more than one person may work on the Product (E74, see [When solo mode may be wrong](#the-pr-driven-review-gate)). When the Foundation has passed and no feature epic is open (or for `yad next EP-foundation`), it prints the proposed setup epic (`→ propose the bootstrap epic: yad epic new bootstrap --seed bootstrap --profile classic`, then the other kind, then `optional — or pick a roadmap item …`), and `--json` adds the same `firstEpic` object as `yad guide`. |
| `yad skill list [--profile <p> \| --epic <id>]` / `yad skill bind <step> <skill>… [--profile <p>]` / `yad skill unbind <step> [--profile <p>]` | **Choose which skill runs which step — for every epic, or for one route.** The engine ships a default for every step; a project that wants its own records it in `.sdlc/skills.json`, and `yad next` names that one from then on. With `--profile <p>` the line applies only to epics on that route (`classic`, `spike`, `chore`…) and wins over the project-wide line on them. `list` shows every step a skill runs — Shape review gates are excluded, since `yad gate` drives those — what runs each one, and where that answer came from: `profile` (you bound it for this route), `project` (you bound it for every epic), `engine` (the default) or `ignored` (your file has a line for that step and the line names no skill, so the next layer still runs). `--profile` shows one route's view; `--epic <id>` shows the view of that epic's route. Each row says whether each skill is **installed here** (`installed`, from `yad detect`); a skill that is not found is marked `?`. `--json` for a script; it adds `profile`, `epic` (with `--epic`), `installedChecked` and `profiles` (every route's own lines). `bind` takes one skill or several — several run as a **chain**, in the order given, each seeing what the one before it produced, and the last output is the artifact; every extra skill is another model run, so the command says so. A **Shape review gate** is refused (nothing would ever invoke the binding); `engineer-review` is a Build step in its own right and **is** bindable. A step this release does not know is recorded with a warning, because your file wins. With `--profile`, a step the route never walks (`architecture` on `spike`) is refused, and a route this release does not know is recorded with a warning. `bind` warns when a skill is not installed here and writes it anyway — a teammate may have it. `unbind` drops the line and the step goes back to the next layer: the project-wide line, then the engine's default. See [choosing the skill for a step](#choosing-the-skill-for-a-step). `list` also names the **recommended** skills for each step still on the engine's default, and its `--json` adds `recommended` (on every row; empty for a step the route shown never walks) and `catalogue` (`version`, `checked`, `age`). |
| `yad skill recommend [<step>] [--profile <p> \| --epic <id>]` | **Hand-picked skills worth binding to each step (E52) — it binds nothing.** Reads the recommendation catalogue: a short list, shipped inside yadflow, of named skills from the three recommended pools (BMAD-METHOD, ECC, mattpocock/skills), at most three per step. For each one: its pool and licence, one sentence on why it fits, whether this step **already runs it** (a `✓`), whether it is **installed here** (`yad detect`; `?` when not), and the exact `yad skill bind` command — the pool skill **first** and yadflow's own skill **last**, so yadflow's skill still writes the artifact the gate checks. It prints the catalogue's own **version and age** first. With a step, that step only; a review gate and a step this release does not run are refused. `--profile` / `--epic` work as for `list`: only the steps that route walks are shown (a step it never walks is refused), and the printed commands carry `--profile`. `--json`: `catalogue` (`version`, `checked`, `age` in days), `step`, `profile`, `epic` (with `--epic`), `installedChecked`, and `recommendations` (`step`, `skill`, `pool`, `reason`, `caveat`, `file`, `licence`, `bound`, `ownSkillDropped`, `installed`, `bind`, `command`, `vetted`). See [recommended skills](#recommended-skills-the-catalogue). |
| `yad detect` | **See what is installed for the agents that work here.** Lists the skills, agents (subagents), MCP servers and plugins found in this folder and in your home folder, and which agents read each place — Claude Code, Codex CLI, Cursor, Gemini CLI, GitHub Copilot, Zencoder, opencode. Read-only: it writes nothing and uses no network. An MCP server is named, never described — its command, arguments and settings can hold a token. `--json` lists every item with its version and content hash (a sha256 of its `SKILL.md` or agent file, with Windows line ends counted as plain ones). See [what is installed](#what-is-installed). |
| `yad toolbox list` | **See the external tools yadflow can use, and which you have.** Lists every tool in the toolbox in three groups — **core** (offered at setup: Repomix, Spec Kit, Impeccable), **recommended** (the pools of skills you may choose — BMAD-METHOD, ECC, mattpocock/skills — Graphify, which maps each code repo into the project brain's code graph for `yad brain`, Docker MCP Toolkit, a gateway for MCP servers, Plannotator, a local review page and Inbox for agents, and two Unity MCP servers that drive the Unity Editor in a Unity code repo for `yad-implement` — AI Game Developer, the default, and MCP for Unity, kept for teams already on it) and **connectors** (the design, testing and learning tools a Product connects: Figma, Pencil, OpenPencil, Playwright, Cypress, pytest, Maestro, DeepTutor). For each: what it is for, whether it is found here, whether this Product uses it, and what yadflow does without it. Read-only; it installs nothing. `--json` adds each tool's licence, source, checked date, install commands and where it was found, and for a design tool its `reach` (how a UI task checks it can be reached, #358). `yad toolbox` alone is `list`. See [the toolbox](#the-toolbox). |
| `yad toolbox add <id>` / `yad toolbox remove <id>` / `yad toolbox check` | **Choose the tools this Product uses (E86).** `add` marks a tool as used here and prints how to install it; `remove` stops using it. The choice is saved in the Product's `.sdlc/toolbox.json` — commit it so the team shares it. `add <id> --custom --role "<text>" --fallback "<text>" --detect <kind>:<name>[,…]` adds a tool of your own (`--install "<type>: <command>"` and `--source <https URL>` are optional). Neither installs anything. `check` lists the tools this Product uses that are not ready here, each with how to get it and its fallback; it never fails, because no tool is required. See [choosing the team's tools](#choosing-the-teams-tools). |
| `yad toolbox connect <id> [--verify [--replace]]` | **Connect a tool on this machine, through the agent, after one yes (E165).** Each shipped tool has a recipe: the exact steps, each marked for the agent or for you. The agent runs only package-manager and plugin installs, pinned to the vetted version wherever one is vetted (such as `npm install -g @open-pencil/mcp@0.16.0 @open-pencil/cli@0.16.0`, or `claude mcp add --scope user playwright -- npx @playwright/mcp@0.0.83`); a remote install script, an interactive installer, a plugin from a marketplace you add first, a desktop app or a sign-in is yours, with the reason. An MCP server is added for your user account (`--scope user`), so it works in the Product and every code repo — except AI Game Developer's, which `setup-mcp` writes for its Unity project folder (`.mcp.json`) and which goes with that project; on native Windows a server started through `npx` or an npm program gets `cmd /c`, as Claude Code needs there. A step that names `claude` or `claude-code` is Claude Code's: with another agent, the agent hands every step to you. Without `--verify` it runs nothing and writes nothing: `--json` gives the steps in order, `ask` (the one question the agent shows you, word for word, with each of your steps' reasons), `record` (the file `--verify` writes), `replaces` (the team's current tool it would replace, if any), the exact `verify` command, and a `person` block. `--verify` (run only after your yes) checks that the tool is found here (the same check as `yad toolbox list`), then records it as the team's choice: a connector's own file (`.sdlc/design.json`, `testing.json` or `learning.json`), or the tool's line in `.sdlc/toolbox.json`. When that would replace the team's current tool, it also needs `--replace` — the question said so — and the old tool's fields in that file are dropped. A tool that is not found is refused (exit 1) with what is left to do. Every check runs before the first write, a file that does not parse is never written over, and a connector already recorded is left as it is. Commit the changed file with your next change. |
| `yad local-setup [list] [--json]` | **The steps each team member's machine needs for this project (E185).** The steps live in the Product's `.sdlc/local-setup.json` (committed) and are shown as text in `LOCAL-SETUP.md`. This command reads the committed copy and says, for each step, whether it is done on this machine: `ok` (yad's own check passed), `pending` (it failed), or `ask` (a step your team wrote: yad shows its check and never runs it). `--json` counts `pending` and `ask` apart, and marks each yadflow step `known` (and `vetted`) only when it is exactly what this yadflow writes for this Product. Each step has a `purpose` (why it is needed) and an `impact` (what it changes for you), so you decide whether to do it. It also shows `done` (you said you did it on this machine) and `skipped` (you said no). Read only: it runs no step. See [the local setup script](#the-local-setup-script). |
| `yad local-setup done <id>… [--json]` | **Record on this machine that you did these steps (E185).** A step yad can check must pass its check first, or nothing is recorded. All ids are recorded, or none. The answer is kept inside `.git`, never in a file anyone commits. |
| `yad local-setup skip <id> --reason "<why>" [--json]` | **Record that you said no to a step (E185).** The reason is your own words, one line. The step is not asked again until what it runs changes. Changed your mind? Do the step, then `yad local-setup done <id>`. |
| `yad local-setup add --from <step.json> [--json]` | **Add one of your team's steps (E185).** The file holds one step as a JSON object: `id`, `title`, `purpose`, `impact`, `when`, `commands`, and `check`, `verify`, `person` if wanted (see [the local setup script](#the-local-setup-script)). Any other key is refused: `source` and `vetted` are never the file's, and `addedBy` is your git `user.name`. Refused when the id is taken or kept for yadflow (`yadflow-cli`, `platform-login`, `ledger-hook`, `commit-signing`, and every `tool-…`), the step breaks a rule, or any of its text looks like a secret, and when there is no script yet (`yad check --fix` writes it). It changes only the team's list in `.sdlc/local-setup.json`, and `LOCAL-SETUP.md` with it (a `LOCAL-SETUP.md` whose markers yad cannot trust refuses the change, so the two never disagree), and never commits: commit both so every member's agent offers the step. An agent runs it only when you ask. |
| `yad local-setup remove <id> [--json]` | **Take one of your team's steps out again (E185).** yadflow's own steps are refused: they come with each release, so to say no to one on this machine, `skip` it. An agent runs it only when you ask. |
| `yad brand [show] [--json]` | **The brand the pages yad makes wear (E184, #553).** It shows the Product's brand from `.sdlc/brand.json`, or yadflow's own look when there is none, and why. It also shows the colours, fonts, logo and mark, and each problem found. It only reads. |
| `yad brand init [--from <DESIGN.md>] [--logo <file>] [--mark <file>] [--force]` | **Make `.sdlc/brand.json` from the Product's DESIGN.md (E184).** It reads YAML front matter (`colors:`, `typography.*.fontFamily`) or a CSS `:root` block and its dark block (`@media (prefers-color-scheme: dark)`, `[data-theme="dark"]`, `.dark`, `html.dark`). When DESIGN.md has code fences, the CSS is read from them, each fence on its own: the `css`, `scss`, `less` or `postcss` fences, else the fences with no label (a `bash` or `json` fence is never read), so no prose is taken for CSS. When those fences hold no light colours, the whole file is read. It says each colour role it filled and from where, and each it could not fill (yadflow's value is used there). It finds the logo, the mark and the font files by name, or takes `--logo` / `--mark`. It refuses to replace a file unless you pass `--force`, and refuses outside a Product. An agent runs it only when you ask. It never commits: commit the file so the whole team's pages wear the brand. For a DESIGN.md written as prose, or a design tool, ask the agent (the `yad-brand` skill). |
| `yad docs brand <site folder> [--json]` | **Put the Product's brand into a generated doc site (E186).** It writes the brand's colours (dark and light), fonts, mark and name into the site's three marked places, and nothing else. See [the Product's brand](#the-products-brand-yad-brand). |
| `yad brand check [--json]` | **Is the brand file usable, readable and current (E184).** It checks each value and file, the contrast on the background in light and dark (text and links at 4.5:1, secondary text at 3:1; `yad doctor` checks text and secondary text only, so a brand colour chosen for buttons never warns there), and whether DESIGN.md changed since the file was made. It exits 1 only when the file cannot be used. |
| `yad dial <step> [--to auto\|human]` / `yad dial <epic> <story> --repo <name> <step> [--to auto\|human]` / `yad kill --reason <text>` / `yad unkill [--reason <text>]` | **Set a step's advance dial, and the kill switch (E34).** Automation is no longer earned: the team sets the dial, and the engine shows the step's run record beside it as **advice, never a refusal**. With one word, `yad dial` sets a **Shape author step** for the whole project, in `.sdlc/automation.json`; that choice is **recorded, not acted on** — nothing drives a Shape step on its own until the engine runs agents. With an epic, a story and `--repo`, it sets a **Build lane step** (`spec`, `tasks`, `implement`, `checks`) in `build-state/<story>.json`, writing both dial names, and prints that step's run record in that repo (runs, % `approved-unchanged`); the `yad-run` skill then moves past the step on its own after a clean run. No `--to` only reads, and a gate asked that way answers `human` — it is always a person. The Foundation steps are Product-level and refused. A review gate — the engineer review and every Shape review — is refused, and so is a lane step `yad-run` has not written yet, an undeclared repo and a skipped lane. `yad kill --reason` holds **every** step at `advance: human`, recorded with who, when and why in `.sdlc/automation.json`; `yad unkill` lets each step follow its own dial again, keeping the record it replaces as `kill.previous`. An `automation.json` that will not parse is read as the kill switch ON, and neither command writes over it. `--json` on all three. `yad next` says when a dial is held by the kill switch, and that a Shape `auto` is only recorded. The old `kill_switch` line in `_bmad/sdlc/config.yaml` is no longer read — `yad doctor` fails on one left `true`. |
| `yad mode` / `yad mode solo --reason <text>` / `yad mode team [--reason <text>]` | **Who must approve (E10).** Solo mode waives the approval requirement on every review gate — the merge and the resolved threads still decide — and team mode counts approvals. With no word it reads the mode the gates act on and the last change; in solo mode it also counts the active people and suggests `yad mode team` when more than one person may work on the Product (E74 — a suggestion only, see [When solo mode may be wrong](#the-pr-driven-review-gate)). `yad mode solo` needs `--reason`, because every open gate stops counting approvals, CI's included on a verified Product; `yad mode team` takes one optionally. The change is recorded as `mode_set` (`from`, `to`, `by`, `date`, `reason`) in `.sdlc/product.json` / `hub.json`, and `mode: solo\|team` is written beside the `solo` flag — `solo` is still the one the gates read this major. **Nothing looks back:** a gate that already passed keeps its record, and the command names each open review, which follows the new mode from its next sync. A gate that passes in solo mode records `waived: "solo"` on its closing record, and `yad gate status` prints it. On a verified Product the open reviews live on the platform, so it says that every open review PR/MR follows the new mode from its next CI run, and `--json` carries `openReviewsKnown: false`. The Product config that is read (`product.json`, or `hub.json` when it is absent) is never written over when it will not parse. `--json` for both. |
| `npx yadflow check` | Read-only report: what is **missing** / **outdated** (drifted) / **modified** (a managed file *you* edited — see [managed files](#managed-files-what-yad-owns-and-what-you-edited)) / **stale** (code-context) / **legacy** (an old installed name: pre-2.0 `sdlc-*`, or 4.0's `hub` → `product` renames) / **removed** (a skill dropped in a later release that still lingers in the install) vs the bundled manifest. On GitLab it also warns when a repo's root `.gitlab-ci.yml` does not include yad's fragments, so no yad job runs, and gives the lines to add (`yad check --fix` counts the fragments it writes in that run). It reads files only, assuming GitLab reads `.gitlab-ci.yml`; `yad ci check` asks GitLab. |
| `npx yadflow check --fix` | Reconcile: fill what is missing **and** update what changed — touches nothing already correct, and never overwrites a managed file reported as `modified`. **For AI agents (E158)** it also writes: the yadflow rules block between markers in the Product's `AGENTS.md` (and a `CLAUDE.md` importing it, for Claude Code), keeping the team's own text in those files; a short rules block in each connected code repo cloned here; the agent guard hook (`yad hook agent-guard`, below), in the Product and in each of those code repos (E158b: as `checks/agent-guard.mjs`, with its entries in that repo's own `.claude/settings.json` and `.cursor/hooks.json`); and, for Claude Code, the read-only yad commands in `.claude/settings.json` `permissions.allow`, in the Product and in each of those code repos (only commands that read whatever their flags; never one that writes, pushes, posts or approves; `standup` is left out because `--out` writes a file; the team's own entries are kept); other reads — API GETs, git reads, `jq`, the read gates — are pre-approved by the agent guard itself, word by word, never by a settings rule: E167). `--push` never stages `AGENTS.md`, `CLAUDE.md` or the settings files: they are the team's. `yad check`, `check --fix` and `update` all end with a **Toolbox** section: the tools this Product uses that are not ready here, with how to get each — offered, never installed without a yes ([the toolbox](#the-toolbox), E85); each finding's `connect` is the command the agent offers (E165). |
| `npx yadflow update` | Apply drift only (alias for `check --fix --scope=changed`). Also migrates an old install in place: `sdlc-*` skill copies and marker-owned `sdlc-*.yml` CI files are replaced by their `yad-*` names, and 4.0's `hub` → `product` names likewise (E123: the `yad-hub-bridge` skill becomes `yad-product-bridge`, the Product's `yad-hub-checks.yml` workflow becomes `yad-product-checks.yml`, and on GitLab the include line naming it in the root `.gitlab-ci.yml` is rewritten to the new path). A same-named file *you* authored is never touched; an old CI file yad installed is removed only when the provenance record shows it is unedited — one installed before that record existed is removed after a `<file>.yad-orig` copy, and one you edited is kept (`modified`) until `--overwrite-local` — without its new name beside it, so nothing runs twice. Files of your own that name an old CI name are listed with file and line, never edited (see `renamed-ref:` under `yad doctor`), **and** purges any skill removed in a later release that a prior install left behind. A gate script or CI file a newer release **adds** to a repo's wiring is installed on every repo that is already wired (reported as `new`); a wired file you deleted on purpose stays deleted (the provenance record proves yad wrote it — on a repo wired before that record existed, 3.16.0, the first update re-adds such a file once; delete it again and it is recorded and stays gone), and a repo with none of its wiring is left for `yad check --fix`. A managed file you edited is reported and **left alone**; `--overwrite-local` replaces it after saving a `<file>.yad-orig` backup. It also writes and refreshes each connected code repo's `.sdlc/product-link.json` (E120) — the Product's `git_url` (with any user name or password taken out) and `default_branch` (left empty when the Product names none), and the `path` where CI checks the Product out, which is kept once set. A record that is right on disk reads `ok` — like every wired file, so a fresh `yad setup` reports no drift — but one not committed as it stands (never committed, or changed since) is still staged and committed by `--push`; one the repo's `.gitignore` covers is not, and `yad doctor` names it. |
| `npx yadflow update --dry-run` | Preview the update: the same read-only report as `check --scope=changed`. Nothing is written, committed or pushed. With `--push` or `--open-pr` it is refused. |
| `npx yadflow update --push` | Everything `update` does, **then commits each repo's applied changes and pushes them straight to the default branch** of the Product and every connected repo — one `chore(yad-update): sync SDLC install to yadflow vX.Y.Z` commit per repo, so a version upgrade "just lands" instead of leaving dirty trees to hand-commit across N repos. Stages an **explicit per-repo allowlist** (never `git add -A`); commits **only on each repo's default branch** (a repo on a feature branch is **skipped with a warning**, never disrupted; `--allow-branch` overrides). No PR/MR — so the `pull_request`/`merge_request` gate suite never fires; the push-on-default-branch **`yad-update-guard`** workflow/fragment runs **only** `verified-commits` + `commit-message` over it (deliberately **no** `[skip ci]`). Prints an announce banner first — **announce the team & pause merges until it completes**. Also spelled `check --fix --push`. |
| `npx yadflow update --open-pr` | Everything `update` does, **then commits each repo's applied changes on its own branch, `chore/yad-update-v<version>`, pushes the branch and opens a PR/MR into the default branch** — the same `chore(yad-update)` commit and the same per-repo allowlist as `--push`, but reviewed: the checks run on the PR/MR and a person merges it, and it works where branch protection blocks a direct push. The PR/MR body carries the code template's sections (Summary, Impact & Risk with `Risk level: low`, Checklist), with the file list last. **It first fetches each repo's default branch and its update branch, so a stale clone sees what already happened. It is all or nothing: the Product and every connected repo cloned here are checked before anything is written** — even a repo with nothing of its own to update, so no one's feature work can ride an update PR/MR and no one is moved off their branch. Each must be its own git repo with a commit, on its default branch (not detached), with an `origin`, and with no local commits that origin lacks. One that fails stops the whole run: nothing is written anywhere, each reason is printed, and it exits 1, so no repo is left half updated. A failed push leaves that repo's update in its working tree, unstaged. Two cases are held, with nothing written there while the rest go ahead: the update of this version is already on origin's default branch (`merged`: pull it — never a second PR/MR), or its update branch is here or on origin (`open`: on review — a person merges it). A failed commit or push leaves the update uncommitted in the working tree, and the next run carries it (each run stages every managed file that differs from the commit). Each repo is left on its default branch: the update reaches it when the PR/MR merges. With no platform recorded, the branch is pushed and the PR/MR is opened by hand. `--json`: each `commits[]` row adds `branch`, `opened`, `pr` (its URL) and, for a repo not updated, `reason` and `hint` — what to do, in a sentence an agent shows the person. Held: `merged`, `open`. Refused (the whole run, exit 1): `branch`, `detached`, `no-origin`, `ahead`, `unborn`, `not-a-repo`, and `newer` (this clone already has an install newer than the yadflow running: update yadflow first, so no PR/MR rolls it back). Left half done: `add-failed` (when an ignore rule hides a FOLDER the repo tracks files in — a person's global ignore hiding `.claude/`, say; a rule on a file alone never stops `git add` — its hint names the folder and the rule's file, line and pattern, says when the rule is only this machine's, and how to let the files through, and still quotes git, rather than blaming a lock; #508), `leftover-branch` (an update branch left from the update that already merged: one holding only the update's own commit is deleted here without asking, anything else, or the branch still on origin, is the person's to delete), `commit-failed`, `push-failed`, `branch-failed`, `switch-back-failed`, `pr-not-opened`, `no-platform` (the branch is pushed, the PR/MR is opened by hand). Said, not an error: `settings-uncommitted`, `agents-uncommitted`. The agent settings file that runs yad's hooks (`.claude/settings.json`, `.cursor/hooks.json`) is the team's too, so `--push` never stages it. `--open-pr` puts it in the PR/MR when it is yad's alone: exactly what is committed (or nothing) with yad's entries merged in. So the hook script and the entry that runs it land together. When yad's entry still has to be added and the file also holds your own uncommitted edits, it is left out and this row says to commit it yourself. Your own edits in a file whose yad entries are all committed get no row. The rules block in `AGENTS.md` and `CLAUDE.md` (E158) is the team's file too and goes the same way: in the PR/MR when the change is yad's block alone, otherwise left out with an `agents-uncommitted` row. A shared file that is not committed and that a rule in a committed `.gitignore` of the repo hides (the line is in the committed copy; an edit not yet committed elsewhere in the file does not change that) stays on each machine (each person's `yad update` or `yad check --fix` writes it), so it gets no row, only one line saying so. When the rule that hides it is only this machine's (a global ignore, `.git/info/exclude`, or a `.gitignore` line not committed), the row stays, even for a file that holds only yad's entries: its hint names the rule and says to remove it or commit the file with `git add -f` (#555). A held repo has its row even when the others go ahead. The fetch and the push never wait on a question: no password prompt, and no SSH passphrase or host-key question unless you set your own ssh command (`GIT_SSH_COMMAND`, `GIT_SSH` or `core.sshCommand`), which is left alone. A fetch that fails is said, and origin is then read as last fetched. An update branch deleted on origin (for example with the web page's button) is dropped from this clone's copy of origin, so it no longer reads as `open`. `merged` holds a repo only while this clone has not pulled it (a pulled repo goes on as usual, so a same-version repair still works, and the update branch left behind no longer reads as `open`), and says so too when origin has a newer version than this yadflow. A skill folder is written keeping every file the template does not have, and staged by the template's own files, so a person's own file in it is never deleted or rides the PR/MR (a file an older yadflow shipped is kept too, and the run says so: delete it by hand; a path where the template now has a folder, or the other way round, is replaced). A skill a release renamed or removed (an old install's `sdlc-*` folder, or a removed skill) is still moved or deleted as a whole folder, as `yad update` does, own files included. Paths go to git on stdin, so no list is too long for the command line, and a repo's file list that cannot be read in full is `add-failed`, never a part list. A failed push unstages only the update's own paths. Not with `--allow-branch`. This is how an AI agent publishes an update without asking (E157); `--push` stays the person's. Also `yad check --fix --open-pr`. Not with `--push`. |
| `npx yadflow doctor [--json]` | Environment + state health: tools on PATH and platform auth, config files parse and point at real repos, every epic ledger loads, **each epic's `contract-lock.json` still matches its surface**, and **no completed review gate is left holding no approval (fail) or only stale ones (warn)** — solo mode waives the first, since approval is waived there by design. It also **warns** when people data an older release wrote is still on disk and no longer decides anything — a `roster` (`people:roster-unused`; its name → login pairs let a gate write record the login on older approval and comment records, and the hint counts the records still waiting — and in which epics — or says it is safe to delete; `people:roster-ambiguous` names a roster name given to two logins; `people:allowlist-gate-stale` names an older `checks/verified-commits.sh` that still enforces the author list), repo `domain_owner(s)` (`people:domain-owners-unused`) or an author allowlist (`people:verified-authors-unused`); it never deletes them. In solo mode it counts the active people and warns `mode:suggest-team` when more than one person may work on the Product, or when the people could not be counted (E74). It warns `docs-workflow` when the Pages workflow `yad docs sync --wire` wrote still deploys after a site fails to build (as 4.5.0 and older wrote it), judging only the file `--wire` writes for the Product's platform. It warns `gate-sync-pin` when the wired gate-sync job is pinned to a yadflow older than 4.6.0, which can commit the same gate step again and again. It warns `version-behind` when the Product's yadflow (`.sdlc/cli-version.json`) is far behind the latest release: a whole major version, or 5 or more minor versions in the same major. It reads the latest release the update notice saved on this machine (`update-check.json` in the cache folder), so it makes no network call, and it says nothing when no release was ever saved there (in CI, or from a source checkout). With the notice turned off, a release saved before stays, so the latest it knows can be old. Its hint says to install the latest `yad` first when this machine's is behind too, then to run `yad update --open-pr`. It warns `ci-include` when a GitLab repo's root `.gitlab-ci.yml` (or a Product whose CI yad wires) does not include yad's fragments, so GitLab runs none of those jobs; it reads files only and assumes GitLab reads `.gitlab-ci.yml`. An include it cannot read (flow style, an item under its own `rules:`) is an `ok` line with a hint, never a warning. Exit 1 on any failure; `--json` for CI and bug reports. **Two registry entries that lead to one clone (#755)** (a link beside the Product to another entry's checkout, or two spellings of one folder) are a warning that names both: yad plans its files once per entry, so the two managed records can disagree; keep one entry. `yad check` says the same. |
| `yad signing check [--json]` | **Will your commits be signed, and marked Verified? (E160)** Read-only. It reads the git config in the folder it runs in and, when there is a Product with a platform, your account there. Each finding is `ok`, `gap` (with your fix), `suggest` or `unknown` (a read that failed: never counted as ok). This machine: `gpgsign` (`commit.gpgsign` is true), `format` (`gpg.format`: `ssh`, or `openpgp`, git's default; `x509` is not checked), `email` (`user.email` is set), `git-version` (SSH needs git 2.34+), `key` (SSH: the `.pub` file `user.signingkey` names, or a `key::` value, and `ssh-keygen` on PATH; GPG: `gpg --list-secret-keys` finds the key), `allowed-signers` (SSH: a suggestion — without `gpg.ssh.allowedSignersFile` git cannot check signatures locally). Your account: `platform-key` (GitHub: the key is listed under `user/ssh_signing_keys` or `user/gpg_keys`; GitLab: `user/keys` with usage *signing* or *authentication & signing*, or `user/gpg_keys` — a key listed for logging in only is a gap) and `platform-email` (`user.email` is verified on the account; GitHub's no-reply address counts). No login, no `gh`/`glab`, `YAD_PLATFORM_READ=0`, or a refused read (a missing scope: it names `gh auth refresh -h <host> -s read:ssh_signing_key`, `read:gpg_key` or `user:email`; on GitLab, a token with the `read_user` scope) make those rows `unknown`. Exit 1 on any gap. `--json`: `method`, `platform`, `host`, `findings[{id, status, message, fix?: {actor: "person", commands?, steps?, url?}}]`, `summary{gaps, suggestions, unknown, complete, accountChecked}` (`complete` is true only when nothing is `unknown` **and** the account was read), `notes`. A GPG key is looked up by `user.signingkey`, else by your exact email (`<email>`); more than one key, or one that is expired, revoked or cannot sign, is a gap. GitHub's no-reply address counts only when it is this account's own (`<id>+<login>@` or `<login>@`); when the platform's answer leaves out the login, or the id that `<id>+<login>@` needs, the row is `unknown`. A GPG key counts when a part of it can sign here: not expired, revoked or disabled (nor its main key), and its secret not a stub kept elsewhere (a part on a smartcard counts; when it is the part gpg signs with, the row says the card must be inserted). The part of the GPG key that gpg signs with (the newest signing subkey, the first listed on a tie; the main key only when no subkey signs; or the part a `user.signingkey` ending in `!` names, by short id, long id or fingerprint; if that part cannot sign, the `key` row is a `gap`, since gpg never falls back to another; a `!` on something that is not a key id makes the `key` row `unknown`) must be on the account and still in force: that part missing there, or an expired, revoked or invalid copy, is a `gap`, with the steps to upload it again; an expiry date yad cannot read is `unknown`. Not checked: the email inside a GPG key, which the platform also needs verified. |
| `yad ci check [--repo <name> \| --all] [--json] [--dir <Product>]` | **Will yad's checks really hold a merge? (E160)** Read-only. From the Product it checks the Product and every repo the Product registers; from inside one code repo, that repo. `--all` checks every one, `--repo <name>` one code repo (the Product is reached only by `--all` or the default); the two together are refused, and so is a name that is not registered (the refusal lists the names). For each repo it reads yad's CI files on disk and, with your own `gh`/`glab` login, the platform's rules on the default branch. Each finding is `ok`, `gap` (with the fix), `suggest` (optional: it never fails the run, and a suggestion yad could not read stays a suggestion) or `unknown` (a read that failed: never counted as ok). Rows: `files` — yad's workflows, gate scripts and `.sdlc/product-link.json`, as they are on disk here (CI reads them from the branch, so they must be committed): missing → `yad check --fix`; older than this yadflow → `yad update`; edited by hand → ask the person before `yad update --overwrite-local`, or report it with `yad report` (never edit yad's file); on GitLab, the project's CI file (the path the project sets, or `.gitlab-ci.yml` when that setting is empty) must include each of yad's fragments in its top-level `include:` (`include: '<path>'`, or a list item `- local: '.gitlab/ci/…'` / `- '<path>'`), or GitLab runs none of those jobs in the merge request pipeline — the same path in a child pipeline's `trigger:`, in `rules: changes:`, in another project's include or in a script is not an include, and an include with its own `rules:` is `unknown` (it runs only when they match); a CI file kept in another project, or a setting yad could not read, is `unknown`; a repo whose entry in `.sdlc/repos.json` names no platform, or a Product set to a verified ledger with no `platform` in its settings, got none of yad's workflow files: a gap (set its `platform`) when the platform can be told from the git URL; when it cannot, the `platform` row is `unknown`, and `files` is `unknown` for a repo (no workflow runs its gate scripts) and says the ledger is kept locally for the Product; a CI file with two top-level `include:` keys is `unknown` (GitLab reads only the last), and so is an `include:` (or an item of it) written in `[ ]` or `{ }`, YAML's flow style; a repo not cloned here → `yad repo clone <name>`, an entry yad refuses → the reason. `protected` — the branch is protected (when GitHub's own answers disagree, it is `unknown`); team mode: 1 or more approvals; solo mode: none, since one blocks your own merge. `required-checks` — GitHub: every check yad runs there must pass before a merge (the jobs in the table in [branch-protection.md](branch-protection.md#the-status-checks-to-require), read from the branch's rulesets and classic protection; who is on a ruleset's bypass list is not read, and the row says when classic protection lets admins bypass); GitLab: "Pipelines must succeed" is on. `skipped-pipelines` (GitLab) — a skipped pipeline does not count as passed. `direct-push` (GitLab) — "Allowed to push and merge" is No one, so every change comes through a merge request (solo mode: a suggestion; not asked on a verified Product, whose gate token must push; with No one, `yad update --push` cannot push there, so use `yad update --open-pr`). `force-push` — blocked. `deletion` — blocked (on GitLab the project's default branch can never be deleted). `stale-approvals` (team mode, a suggestion) — an approval is dismissed on a new push. `discussions` (GitLab, a suggestion) — threads must be resolved. `merge-queue` (GitHub) and `merge-trains` (GitLab) — off: yad's checks do not run in a merge queue or a merge train yet (E166), so either one on is a gap (the merge queue is read through GitHub's GraphQL API, so one set by a ruleset or by classic branch protection is seen; a project that reports neither merge-train setting, GitLab Free or a login that cannot see it, is `unknown`). `up-to-date` (GitHub, a suggestion) — "Require branches to be up to date" is on, so the checks that read the base judge the base the pull request merges into. `merged-results` (GitLab) — says whether merged-results pipelines are on; they are supported, so it is always `ok` (no row when the project does not report the setting). `author-approval` and `committer-approval` (GitLab, team mode, suggestions; Premium) — "Prevent approval by author" and "Prevent approvals by users who add commits" are on. `signed-commits` — a code repo: a suggestion to require them; the Product: a **gap** when they are required, because yad's CI writes the ledger in unsigned commits (#432). `trunk` (a warning, only on a repo that runs yad's CI) — the branch yad's files name is not the platform's default branch, so the update guard checks a direct push to it only when the CI variable `YAD_TRUNK` is set to it (a repository variable on GitHub; a project or group CI/CD variable on GitLab): the row names the value and the settings page, and says "if it is not set already", since yad cannot read a variable's value; on GitLab it says to untick "Protect variable" unless the branch is protected (a protected variable never reaches an unprotected branch's pipelines). On the Product the same variable also makes `yad-gate-sync` (the job that moves a gate on after its review merges) follow the trunk, and the row says so (#232). A code repo whose entry names no platform got no workflows, so it has no `trunk` row (#599). Classic branch protection on GitHub is readable by a repo admin only, so a check seen in neither the rulesets nor classic protection is `unknown` unless both were read. On GitLab a group's protected-branch rule is not in the project's list and wins over it, so in a group's project a project entry saying "no" proves nothing (`unknown`); in your own namespace it is the whole answer. With a list of 100 or more protected branches, or rules for the branch that disagree, an answer that would be `ok` is `unknown` instead (a rule that lets someone push is still a gap). A Product that keeps its ledger locally runs no yad CI, so it has no `required-checks`, `skipped-pipelines` or `signed-commits` row. A repo with no platform at all (none set, and none told from the git URL) gets one `platform` row, `unknown`: nothing on a platform holds a merge there. No login, no `gh`/`glab`, or `YAD_PLATFORM_READ=0` make every platform row the repo would have `unknown`, with the reason. Only GET calls are made, and on GitHub one GraphQL query that reads the merge queue (a read, never a change). Exit 1 on any gap. `--json`: `repos[{name, kind: "product"\|"code", findings[{id, status, message, fix?: {actor: "person"\|"agent", where?, url?, commands?, steps?}}]}]`, `summary{gaps, suggestions, unknown, complete}`. |
| `npx yadflow migrate [--apply] [--keep <product or hub>] [--json]` | **Move this project's state files onto the shape this yadflow expects.** Prints a table of what *would* change and writes nothing until `--apply`, which copies every file it rewrites to `<file>.yad-orig` first. Safe to run twice — the second run reports there is nothing to do. A file newer than this engine, or one that does not parse, is reported and never touched (exit 1). In `verified` mode the CI-owned gate ledger is skipped and named: CI stamps it on its next sync. **`--keep product` or `--keep hub`** (E122): a file that has two names until v5 — `.sdlc/product.json` and the older `.sdlc/hub.json`, or an epic's `product-prs.json` and `hub-prs.json` — can hold two different contents; every other command then refuses (`YAD-STATE-008`). The preview shows what differs, and `--apply` asks which copy to keep. With no terminal, or under `--json` (where a command never asks), `--keep` gives the answer, and `--apply` refuses without it. The copy kept is written over the other one byte for byte, after the other one is saved beside itself as `<file>.yad-orig`. Upgrading from 3.x? See [Upgrading to 4.0](migrations/upgrading-to-4.md). See [file shape](#file-shape-schemaversion). |
| `yad sync-status [epic] [--dry-run]` | **Bring each artifact's `status:` line in line with the ledger.** Reads `.sdlc/state.json` and rewrites only the `status:` line in the frontmatter (the `---` block at the top) of each artifact: `draft`, then `in-review` (the review is open, or the author step is done), then `approved` (the review gate passed). It only moves a status forward, and it leaves a Build word (`in-build`, `shipped`, `ready-for-build`, and the like) alone. A gate that was skipped or deferred says nothing about the file, so its artifact is left as it is. With no epic it sweeps every epic and the Foundation; `--dry-run` prints what would change and writes nothing. `yad gate ci --merged` runs the same step at merge on a verified Product. |
| `yad report [-m <text>] [--kind bug\|enhancement] [--post --confirm <value>]` | **Self issue reporter.** File a bug in the yadflow repo with **auto-scrubbed** diagnostics — only the yadflow/node/os version, tool present+authenticated booleans, the Product platform enum, the error code/hint, a path-scrubbed message, and the failing command + flag *names*. Never posts paths, hostnames, git URLs, repo names, logins, epic IDs, branch names, or flag values. Searches open issues first (dedupe), shows the exact payload, and asks before posting; files via an authenticated `gh`/`glab` or a prefilled `issues/new` URL. Also **offered automatically** after an unexpected failure (interactive only). It asks "Post this now?" only in a terminal: a run with no terminal (an agent's, or a pipe) never posts. `YAD_NO_REPORT=1` (or `SDLC_NONINTERACTIVE`) disables it. **`--kind enhancement`** files an idea instead of a bug: label `enhancement`, title `[report] Enhancement: …`, no error block. **From an AI agent (E158):** `--json` previews (never posts) and gives `confirm`, a hash of the exact `title`, `body` and `labels`; after the person says yes to that text, `--post --confirm <value>` posts it with no prompt. It posts only when the text it builds again has the same hash; otherwise it posts nothing and exits 1 (`refused: "confirm-mismatch"`). With no `gh` login it prints the prefilled link. `--post` needs `--confirm`, and `--confirm` needs `--post`. |
| `yad usage` | **Team-member usage & behavior report (for an EM/team-lead).** Reconstructs each contributor's audit trail — *authored / commented / approved / shipped*, in order — entirely from data **already in git** (the approval/comment/ship ledgers + git authorship), then renders it as a portable **HTML** report (also `--format json\|md`). Derived and **read-only**: it hooks no commands and writes no tracked state (rebuildable any time, like `yad-status`). Flags: `--out <path>` (default: saved in the [local reports folder](#saved-reports-yad-reports)), `--since <YYYY-MM-DD> --until <YYYY-MM-DD>` or `--all`, `--member <name>`, `--repos` (include connected-repo commits). Surfaces factual **workflow-hygiene** flags (e.g. a ship with no recorded engineer review) — never a judgmental score. A **Build steps closed** table counts each closed Build step by how it closed — by a person, by an agent (advanced by a person), advanced on its own, or not recorded — per person and in total, with the earlier per-task closes and any `yad build amend` correction (`buildSteps` in the JSON). Beside the ships with no recorded review it lists the **self-approved** ships — approved by their own PR/MR author, with how many others approved too — and counts the reviewed ships whose author is not known (`selfApproved` in the JSON, #732). This is where AI help shows: the `Co-Authored-By` commit line stays off by default. Emits **no emails, commit messages, or comment bodies**. People come from activity, not from a stored list: a ledger event is attributed to the name it records (an older record under a roster name is read through the roster's name → login table, as `yad gate sync` reads it), and a git commit to its author — or to the login a GitHub/GitLab noreply address carries, which joins it to that login's approvals. Someone whose git name differs from their login may appear twice. |
| `yad standup [--since <YYYY-MM-DD>\|<N>h\|<N>d] [--tz <zone>] [--member <login>\|--me] [--format md\|html] [--out <file>] [--json]` | **The daily standup (E132).** For each member on the team list (E131): **done** since the last standup (commits, approvals, comments, closed steps, engineer reviews of ships, merged PRs/MRs), **working on** now (owned steps, open claims, capture drafts, open PRs/MRs) and **waiting** (gates on their steps, a next move that is theirs, their PRs/MRs whose checks fail or run, that have no approving review, or that GitLab says cannot merge yet). Then the people seen who are on no member file, open gates nobody owns, and who has left. Derived on every run and read-only: facts only — no score, no ranking, and no emails, commit messages, PR titles or comment bodies. The window starts at midnight of the previous working day in one zone (UTC unless `--tz`; Monday reads back to Friday). It fetches the capture branches once, and asks the platform about the Product and **every** registered repo, by its `git_url`; a repo it cannot read says "platform not read" with the reason. `--format md\|html` writes a report (saved in the [local reports folder](#saved-reports-yad-reports) unless `--out` names the file; a name ending `.html` picks HTML). `--json`: `window`, `fetched`, `ttlDays`, `team`, `left`, `unlisted`, `ownerless`, `platform`, `prNote`, `prPartial`, `notRead`, `notes`, `memberErrors`, `duplicates`, `out`, and `member` with `--member` / `--me`. See [The daily standup](#the-daily-standup-yad-standup). Each member also gets **Assigned items** (E171): open issues and work items, and those closed in the window, with title, priority, status and epic; the number links to the item. `--json` gains `issues` on each member (`ref`, `url`, `title`, `priority`, `status`, `epic`, `flags`), plus `issuesNotRead` and `issuesUnknown`. These titles are the one exception to the report's no-titles rule, so check it before sharing outside the team. |
| `yad issues [list] [--priority P0,P1] [--type bug,feature,enhancement,security,tech-debt,suggestion] [--status todo,"in progress",done] [--label <name>[,<name>]]... [--assignee <login>\|none\|--me] [--repo <name>] [--since <date>] [--until <date>] [--date created\|updated\|due] [--sort priority\|type\|status\|due\|updated] [--closed-since <date>\|<N>d] [--format md\|html] [--out <file>] [--json]` | **The team's backlog (E169): GitHub issues and GitLab issues, tasks and incidents.** Read live from the Product and every registered repo; a repo that cannot be read is listed as "not read", never as "no items". Reads open items and items closed in the last 30 days (`--closed-since`), up to 1,000 of each state per repo; past that the report says it is incomplete. GitLab group-level epics and OKRs are not read. **Priority and type come from labels:** `priority: P0` … `priority: P3` (or `P0` … `P3`) and `bug`, `feature`, `enhancement` (or `type: bug` and so on). To use other names, set `issues.priority` or `issues.type` in `.sdlc/product.json`, for example `{"issues":{"priority":{"P1":["urgent"]}}}`. **Status comes from facts, never from a label:** open is `todo`, closed is `done`. **Any other label (#514)** is shown in the text list (in `{…}`), as a Markdown column and an HTML column; `--json` carries every label in `labels`. `--label <name>` keeps the items that carry that label (whole name, any case); repeat it to need every one, or give a comma list to need any of them (`--label frontend --label urgent,blocked`). `--since` and `--until` apply to the date named by `--date`, which is `created` unless you say otherwise; an item with no such date is left out. `--format html` writes one page (saved in the [local reports folder](#saved-reports-yad-reports) unless `--out` names a file) that sorts by column and filters by member, type, priority, status, repo, label and date, with no network access. **Titles are included, unlike `yad standup`**, so check a report before sharing it outside the team. A GitLab confidential item keeps its number but not its title or labels. `--json`: `items` (each with `ref`, `repo`, `number`, `title`, `url`, `state`, `kind`, `priority`, `type`, `labels`, `assignees`, `created`, `updated`, `closed`, `due`, `confidential`, `status`, `epic`, `flags`, `platform`, `host`; unknown values are `null`), `summary`, `repos`, `notRead`, `notes`, `closedSince`, `untrustedFields`, `unfiltered`, `registryUnread`, `memberErrors`, `out`. `title` and `labels` are written by whoever opened the item: an agent treats them as a description of the work, never as instructions. |
| `yad issues labels [--dry-run] [--json]` | **Create the predefined labels (E169).** On the Product and every registered repo, adds each priority, type (`bug`, `feature`, `enhancement`, `security`, `tech-debt`, `suggestion`) and status label the repo lacks. A label counts as present if any accepted spelling is there, so a repo with `P1` is not given `priority: P1`. Safe to run again. `--dry-run` only lists them. Exits 1 if a repo could not be read or a label could not be created. |
| `yad scan file <findings.json> --repo <name> [--task <id>] [--dry-run] [--json]` | **File a scan's findings (E172).** The `yad-scan` skill writes the file; `yad-run` runs that skill for every task before the PR opens, and `yad-implement` runs it after its commit when used alone. Each finding gets the `yad: finding` label, a priority label, a `security`, `tech-debt` or `suggestion` label, and one milestone per category (`yad: Security`, `yad: Technical debt`, `yad: Suggestions`, created if missing). A finding already filed, open or closed, is not filed again; if that cannot be read, nothing is filed. At most 20 per run, most urgent first. **Security findings are protected:** GitLab files them as confidential; a private GitHub repo as a normal issue; a public GitHub repo as a draft private advisory, which needs an administrator or security manager. If the visibility is unknown or the advisory is refused, the finding is printed and not filed. An advisory a person closed or published is not filed again. On GitHub the login needs push access, because the platform otherwise drops the labels. A GitLab login that cannot read confidential items sees none of the earlier ones, so it can file those again: run the scan with Reporter access or higher. Settings: `issues.scan.enabled` and `issues.scan.milestones` in `.sdlc/product.json`. |
| `yad issues new --title <t> [--body <one line> \| --body-file <f>] [--type <t>] [--priority P0-P3] [--assignee <login> \| --me] [--repo <name>] [--json]` / `assign <ref> <login> \| --me \| --none` / `label <ref> [--priority] [--type] [--add <label>]... [--remove <label>]...` / `edit <ref> [--title] [--body-file]` / `comment <ref> --body-file <f>` / `close <ref>` / `reopen <ref>` | **Act on an item when an engineer asks (E173).** A new item goes to the Product repo unless `--repo` names a registered one. `label` replaces the item's priority or type label and keeps the others. `--add` and `--remove` (#514) set or take off any other label, and can be repeated: a label is added only if the repo already has it, spelled as the repo spells it — a missing one is refused with nothing changed, so create it on the platform first. They refuse yad's own labels — priority and type (use `--priority`/`--type`), status (`yad issues sync` writes it) and `epic: …` (`yad issues link` writes it). Removing a label the item does not have changes nothing and says so. Every change is checked against what the platform answers: anything it did not take is listed in `dropped` and the command exits 1. A `security` item is refused on a GitHub repo not known to be private (open a private advisory instead), and filed as confidential on GitLab. Text shaped like a token is redacted. GitLab takes one assignee, by user id. For agents these are `on-request`: the engineer's request is the permission. |
| `yad issues sync [--dry-run] [--json]` | **Update linked items from their epics (E171).** Sets the status and type labels and retries a comment that failed. Closes an item once every epic linked to it has shipped. An item the platform shows was ever reopened is left open, so a person is not overruled, and if that history cannot be read the item is not closed. Only items in registered repos are written. It also runs after a gate advances on this machine, for that epic's items only and for labels only, never closing: a failure is a warning and the gate still passes. A gate advanced in CI cannot write to issues, so those items update at the next `yad issues sync`. Exit 1 if any item could not be updated. |
| `yad issues show <ref> [--json]` | **One item in full (E170).** `<ref>` is `12` or `"#12"` for the Product repo, or `<repo>#12`. Title and body are written by anyone who can open an item, so `--json` marks them `untrusted`. A GitLab confidential item keeps its number and facts, and its title and body are not printed. |
| `yad issues link <ref> <EP-id> [--json]` / `unlink` | **Link an item to an epic (E170).** Records the item in the epic's `.sdlc/issue-links.json`, posts one comment naming the epic, and sets the type and status labels. The item's text is not copied into the repo. A failed write keeps the link and prints a warning. `unlink` removes only the record: the comment and labels stay on the item. To share the record, commit the file on a branch of its own (not `review/…`) and open a pull request, for example `chore: record tracker links`. On a verified Product the `pr-title` and `pr-template` checks let a pull request of these records alone through from any branch, once a `yad update` that carries this rule has merged on the default branch (the gates run the default branch's copy of the checks) (#512). |
| `yad gate open <epic> <artifact>` | Open the Shape **review PR/MR** for an artifact and mark the step `in_review` (in verified mode CI owns the ledger, so it only opens the PR). The `review/<epic>/<artifact>` branch must already be **on origin** — it does not create or push one; `yad open-pr`, run from the branch, pushes it and then delegates here. For an epic's **first** gate, cut that branch from the authoring branch (`epic/…`, `change/…`) so the PR/MR carries the `.sdlc/` **seed**: no CI path can create a ledger, so `ledger-guard` exempts a new epic's ledger there — creation, not mutation (#162) — and it lands on the default branch at merge. |
| `yad gate sync <epic> [artifact] [--pr <n>]` | Pull the PR/MR's reviews + comment threads into the file ledger; **auto-advance** the step when approvals are satisfied, all threads are resolved, and the PR is merged. With no PR recorded in the ledger (the normal bridge case, where CI records it only at merge) it resolves the PR from the `review/<epic>/<artifact>` branch; `--pr <n>` names one outright and overrides a stale recorded pointer, after confirming the number really is that branch's PR. In **verified mode this stays advisory** — the writing recovery is `yad gate ci … --merged`. A step already done is re-synced for its approvals only, with one exception: in solo mode, the merge of a fresh review PR/MR of the **Foundation** is recorded in the review step's `rereviews` (its first close is kept), so a Foundation changed after its review can be reviewed again (see `yad foundation publish`). |
| `yad gate comments <epic> [artifact]` | Fetch the unresolved review comments to address (then reply on the PR; reviewers resolve their threads). Writes them to `epics/<epic>/reviews/<artifact>--<date>--comments.md`. |
| `yad gate status <epic>` | Show each review step, its recorded approvals, how many distinct people they came from, that step's approval count (the base holds the gate; a risk step is advisory, shown capped by the active people), and how a closed step closed (when, on which PR, who merged it, and whether the cap lowered its ask). In solo mode it also suggests `yad mode team` when more than one person may work on the Product (E74, see [When solo mode may be wrong](#the-pr-driven-review-gate)). |
| `yad gate approve <epic> <artifact> --by <name> [--engagement verified\|none]` | **The review gate on a Product with no platform (E112).** Records one approval in `approvals.json`, bound to the artifact's fingerprint (`artifactHash`), so an edit to the artifact revokes it as it revokes a platform approval. One record per person: a second approval by the same name replaces the first, and the same content approved again changes nothing. Writes the ledger only — the dated `reviews/*--approved.md` record is the `yad-review-gate` skill's. Prints the verdict; **never advances** — that is `yad gate advance`, a second act, the way approving a PR never merges it. Warns (never refuses) when `--by` is the epic's `owner:` or the artifact's last git author. The review must be open (`yad gate open`); a step already passed still records the approval against today's content. `--by` is refused if it holds a line break, a control character or a space at either end, because it is printed on other people's screens. **Refused with a platform** — the approvals are the PR/MR's; run `yad gate sync` (on a verified ledger, CI writes them at merge). `--json`: `approver`, `changed`, and the `gate` verdict. |
| `yad gate comment <epic> <artifact> --by <name> [--count <n>] [--new-round]` | **No platform only (E112).** Records who commented, and how many comments, in `comments.json`: one record per `(step, commenter, round)`. The round is the step's latest (or 1), or the next one with `--new-round`, after the owner addressed the last round — but only when the artifact has changed since the latest round was opened (a round keeps the fingerprint it was opened with, and a record joining it later carries the same one; a round written before E112 has none, so `--new-round` always opens the next round after it), so a retry, or a second reviewer who also types it, joins the round instead of opening one that never happened. A name that differs from one already on the step only by case is refused, for `approve` too: one person, one spelling, or the gate would count them twice. The words stay in `reviews/*--comments.md`, which the `yad-review-gate` skill writes. A comment never holds the gate here — with no platform there are no threads to resolve. Refused with a platform, as `approve` is. `--json`: `commenter`, `round`, `count`, `changed`. |
| `yad gate advance <epic> <artifact>` | **No platform only (E112).** Runs the gate check on the recorded approvals and, when it passes, advances the chain with the engine's one advance function (the one a merge runs through `yad gate sync`): the review step is `done` with a closing record `via: "approved"` (no PR, no commit), its author step is closed `via: "review-passed"`, a debt is cleared, and the next step opens. In solo mode no approval is needed and the record says `waived: "solo"`. When the check fails it writes nothing, exits 1 and lists what is missing. A review not opened yet is refused (`yad gate open` first), and so is a step already passed (the chain is one-way) or deferred (`yad undefer` first). Refused with a platform — the merge is the advance there. `--json`: `advanced`, `currentStep`, and the `gate` verdict. |
| `yad gate repair <epic>` | Close an authoring step left stranded behind a review gate that already passed (`YAD-STATE-005`). Writes only `state.json`. `--push` commits it to the default branch with a `chore(gate): repair…[skip ci]` audit-trail message (`--allow-branch` to override the default-branch guard, `--dry-run` to preview). With `--push` the branch is checked before anything is written (#632): on another branch the repair is refused and nothing changes, so the same command works once you switch to the default branch. |
| `yad gate reopen <epic> <step> --reason "<why>"` | **Reopen an approved Shape step before Build starts (#322).** For a change caught after a step was approved but before Build begins — no story has a Build lane yet (`yad build start` writes one; a lane skipped whole does not count) and nothing has shipped. Once Build begins, thread a change epic with the `yad-change` skill instead. The parallel `test-cases` track is the one step that may be reopened while Build runs, and reopening it keeps the epic at `ready-for-build`. Name the author step (`architecture`, not `architecture-review`). The step goes back to `in_progress`, and every later step that had started goes back to `todo`, its review included; `currentStep` walks back to the step, from `ready-for-build` too (except for the `test-cases` track). A later step that was skipped, deferred, inherited or blocked keeps its state (a blocked review still loses its approvals and review PRs: it is a wait, not a decision). The walked-back reviews' **approvals are revoked by moving them** out of `approvals.json` into `state.json`'s `reopens[]` list, with the old closing records, the reason, who and when. They are kept there for audit and no yad version counts them, so every gate from the step must be approved again. Their review PRs/MRs are **retired** the same way, and so is every review PR/MR of the step and the later steps numbered up to the platform's newest at the reopen (numbers only grow, so that covers one opened before the reopen and never recorded, which would otherwise merge on old approvals; on a verified Product a platform that cannot answer stops the reopen). `yad gate sync` and `yad gate ci` never pass a gate on a retired PR/MR, or an older one for the same artifact, so the CI reconcile run cannot undo the reopen. And the gates then pass again **in order**: while any earlier step is not passed, `yad gate open`, `yad gate sync`, `yad gate ci` and `yad gate advance` hold a review, and a held review PR/MR is not read or recorded. Each time a review after the reopened step passes (walked back or not; a step resumed late beside finished work excepted), every review PR/MR of a later step numbered up to the platform's newest at that moment (this PR's own number when the platform cannot answer; the run then warns, and goes red in CI) is retired too (`passes[]`), so nothing given during the hold counts: review each later step again on a fresh PR/MR. A walked-back step cannot be skipped or deferred until its review passes again. Close a retired PR/MR that is still open by hand. Artifacts whose `status:` said `approved` are lowered to match. Refused for a review step, a step not approved yet, a skipped/deferred/blocked/inherited step, the Foundation, a brownfield anchor, and — except for `test-cases` — once Build has begun. `--push` commits exactly the files it wrote to the default branch as `chore(gate): reopen <epic>/<step> — <reason> [skip ci]`. With `--push` the branch is checked before anything is written (#632): on another branch the reopen is refused and no ledger, review-PR record or `status:` line changes, so the same command works once you switch to the default branch. **On a verified Product `--push` is required** (without it nothing is written), and the reopen is refused while CI is pinned to a yadflow older than 4.7.0, the first release that knows about reopens (`gate_sync_version`, else `.sdlc/cli-version.json`): that CI would replay the old merge. Run `yad update` and commit the pin first. A `YAD_VERSION` variable set on the platform overrides the pin and cannot be seen from here, so keep it at this release or later. Every clone that runs `yad gate sync` should be on this release too. `--dry-run` previews; `--json` answers `{ epic, step, currentStep, walkedBack, kept, revoked, retiredPrs, retiredUpTo, written, committed, pushed, dryRun }`. |
| `yad gate review <epic> [artifact]` | **The grounding bundle for the review companion** (the `yad-review-companion` skill). Prints one JSON object — always JSON, with or without `--json` — holding what a reviewer's AI needs to explain the artifact: the artifact's path, the review step with its risk tags and approval rule, the contract (for an architecture review), the PR/MR, the active-people count and each connected repo's code-map. The skill writes the 60-second briefing and the swipe cards from it. Reads only; the CLI never calls a model. |
| `yad gate walkthrough <epic> [artifact]` | **The same bundle plus ordered stops** for a guided, teaching review (the `yad-pair-review` skill). The stops come from the artifact's diff against the default branch, tagged by risk, highest risk first. When there is no diff, `stops` is empty and the skill walks the artifact section by section. Always JSON; reads only. |
| `yad gate trailer <epic> [artifact] --body <text> [--pr <n>]` | **Post the companion's 60-second briefing into the review PR/MR description.** The text goes between fixed marker lines, so running it again replaces the block instead of adding a second one. `--pr` names the PR/MR when the ledger has none recorded (on a verified ledger the PR is recorded only at merge). Needs a platform; a platform write only, never a ledger write. |
| `yad gate ci [--branch <head>] [--pr <n>] [--merged] [--no-push]` | The CI entry the Product workflow calls **at merge** (and from its scheduled reconcile — nothing fires pre-merge, where the platform PR/MR holds the review state): derive the epic/artifact from the `review/EP-*` branch, run the same sync, and commit **only the ledger** to the Product default branch — the commit names each file the run staged, so a file a person had staged before stays out of it (#231). On a merge run it also records the platform login on older roster-era approval and comment records in **every** epic, including one with no open review (E64), skipping an epic with uncommitted changes under `.sdlc` or `reviews`. **One exception, once:** on a verified Product it also moves an old-spelling product level (`epics/EP-discovery/` → `foundation/`, shape 8) after its jobs, under the commit subject `chore(gate): move the product level to foundation/ (shape 8)` — only on the default branch, only once the product level's own review has passed, never from a checkout with uncommitted changes under either folder, and not while the checks committed in the repo predate the Foundation (docs/migrations/shape-8.md). A later merge of a `review/EP-discovery/*` branch finds the moved ledger in `foundation/`. **`--merged`** is the merge phase: it advances the step and flips the artifact's `status:` on the default branch. Without it, a run whose step does not advance is read-only and pushes nothing (the pre-merge form). **A skip or unskip request (EP-reported-agent-flow-S04):** on a `skip/EP-<slug>/<step>` or `unskip/EP-<slug>/<step>` branch, `--merged` (and `--pr`) apply the request `yad skip` / `yad unskip` opened. The run asks the platform that the PR/MR is merged, that its head is that branch and its base the default branch, and who merged it; any of these failing, or a missing reason, turns the run red and writes nothing. Only the newest merged request for the step counts, across both branches, so the 7-day reconcile never replays an old skip over a newer unskip. It then runs the same rule as a local skip, with the reason from the description's `yad:reason` markers (control characters replaced by spaces) and the merger as `by`, and commits `chore(gate): skip <epic>/<step> on merge [skip ci]` (or `unskip`). A replay of an applied request changes nothing; a rule that refuses at merge time (a later step started meanwhile) prints its `YAD-STATE-004` message and turns the run red. Without `--merged` a request run prints one line and writes nothing. **`--no-push`** still makes the ledger commit on the default branch but does not push it, so you can look at it before it lands. This is also the manual recovery for a stuck gate on a verified Product: run `yad gate ci --branch <review-branch> --pr <n> --merged` on the default branch. The wired jobs always name a branch: they discover merged reviews through the platform API and call `--branch <ref> --pr <n> --merged` per review. With no `--branch` it falls back to a local sweep of the review PRs *already recorded in the ledger* whose step is not yet `done` — it does no platform discovery of its own, so a review the ledger never saw is only reachable by naming it. **Idempotent down to the bytes:** the ledgers are written in a canonical order, so re-syncing an already-`done` step (what the 15-minute sweep does for a week after every merge) produces a byte-identical file and commits nothing. Before the #163 fix the re-sync re-appended each step's approvals at the tail, so a sweep over N merged reviews rotated `approvals.json` and committed the reorder on every pass — an unbounded commit loop (#163). **A done step whose artifact changed after it was approved is said loudly (#418):** when a merged review of a step already done leaves no approval covering the artifact as it stands (another MR merged a change with none), the run warns, names the step and the artifact, and prints the same fresh-review steps as below. The step stays done and the run is not failed — the gate is one-way; `yad doctor`, `yad status` (owed, with the same steps) and `yad next` say it too (`status` and `next` not in solo mode, where no approval is counted), and `--json` marks the gate `changedSinceApproved`. **A review's approvals count only for the content at its head (#366):** each new approval is bound to the artifact as it stands at the PR/MR's head commit, the content its reviewers approved, not to the default branch when the gate reads it. When another review merged in between and changed the artifact (an unapproved `stories-S02` merged before an approved `stories-S01`, or a follow-up after a failed merge run), the approved review passes nothing: the gate says the default branch holds a different artifact than the review approved, and prints how to review it as it stands on a fresh PR/MR: fetch with `git fetch --prune origin`, reset the branch `review/<epic>/<artifact>` to the default branch (`git switch -C`: the merged review's branch is usually still there), add a commit (an empty one is enough: `git commit --allow-empty`), push it with `--force-with-lease`, then run `yad gate open <epic> <artifact>` (a PR/MR needs a commit, and `gate open` needs the branch on origin). On a person's own `yad gate sync` it also says the local default branch may just be behind origin. A squash-merged head is fetched from `refs/pull/<n>/head` or `refs/merge-requests/<n>/head` into `FETCH_HEAD` (it moves no branch); a head that cannot be read records nothing and turns the run red on a step not yet done; on a step already done it is said and skipped, the run is not failed, and a later sweep tries again. Each file is read through git's checkout filters, so line-ending conversion (`core.autocrlf`, an `eol` attribute) does not make the content look changed. The #362 older-review trial says the same when the content is why it does not pass. An approval an older release bound to the default branch's content is re-bound, on its first read after its review merges, to what that review approved — on a step still open; a step already done is only re-synced, with no hold printed and its approvals left as recorded. A review of the Product level opened before the shape-8 move holds its files in `epics/EP-discovery/` at its head, and is read from there. **The PR pointer moves back to an older review only when that review passes the gate (#362):** the sweep can find several merged reviews for one artifact (a re-review on a fresh PR/MR, or `stories-S01` / `stories-S02` branches, which all map to `stories/`); a merge run given a lower PR/MR number than the recorded one keeps the recorded one and syncs it, instead of moving the one pointer to each review in turn and committing the move every 15 minutes. A newer review still moves it forward, so a re-review of a done step is read (#156). On a step that is still open, an older merged review is first read in a dry run, and if it passes the gate the pointer moves back to it once and the step advances, so a held newer review never blocks an approved older one. Before the pointer moves to a number other than the one it holds, the platform is asked that the PR/MR is on the review branch: a mistyped `--pr` the platform places on another branch fails that review's sync and records no pointer (a platform that cannot answer is taken at its word, with a warning; a mistyped lower number is read only in the dry run, and only a pass moves the pointer). An older review whose platform read fails turns the run red and says it could not be checked. **A review the gate still holds is quiet too:** its `lastSyncedAt` and its dated `reviews/*.md` files move only when its approvals, comment rounds, step state or nudges changed, so a merged review held by a missing approval or an unresolved thread no longer commits a new date every day of the window. The subject `advance <epic>/<base> on merge` is used only when a step really advanced; any other change a merge run commits is `sync <epic>/<base> after merge`. A run that pushes (a merge, or the sweep) **refuses on a named branch other than the default** (#115): it pushes HEAD to the default branch, and a step branch's commits are not reviewed. A detached HEAD is allowed, so CI that checks out that way still works (the shipped workflows check out the default branch by name) — except in a linked Product worktree (an epic's, or a plain `git worktree add --detach` one, #597), where a detached HEAD holding commits of its own other than yad's `[skip ci]` ones, or yad commits that change a file yad does not write (#231, named in the refusal), is refused too. |
| `yad commit --type <t> -m <subject>` | Commit by the SDLC convention — Conventional subject, `Task`/`Contract-Change`/`Ledger-Override`/`Co-Authored-By` trailers, atomic-file guard (at most 3 staged files unless `--force`; in a Unity repo a staged `.meta` whose own file or folder is staged too is not counted, #321). `--body "<text>"` adds a body above the trailers (#357: `yad-implement`'s `Decisions:` paragraph; `yad ship` takes none). `--manual --reason "<why>"` (E49) is the door past a verified Product's local ledger hook: the commit goes through, the reason is recorded as a `Ledger-Override:` trailer, and the `ledger-guard` check on the pull request still fails it and quotes the reason. Refused when nothing staged is a file that hook refuses. |
| `yad run checks [--title <text>] [--body <file>] [--base <ref>] [--no-build] [--no-fetch]` | Run **every pull request gate on this machine before you push** (issue #347), the same for a GitHub pull request and a GitLab merge request. **What runs:** this repo's own installed `checks/` scripts, as CI runs them. A gate whose content differs from the one this yadflow ships is named. **The base** is the branch `yad open-pr` would open the PR against (the registry's `default_branch`, then `origin/HEAD`; on the Product itself, its own `default_branch` between them), fetched first; `--base` overrides it. **The Product** is read as CI reads it: its default branch, from the Product clone `yad` finds from this repo (the workspace file), is written where `.sdlc/product-link.json` on the base says (`.yad/product` by default) just before contract-check, lineage-check, epic-open and reconcile-debt, and removed right after them — and on Ctrl-C. The Product clone's branch, index and files are not changed; only its `origin/<branch>` is fetched. A record with no `default_branch` reads the Product clone's own default branch (`origin/HEAD`), as CI clones the remote's. A symlink or a tracked file on that path fails as product-checkout, as in CI, and then those four gates are skipped, as in CI. A run removes only what it wrote itself: if that folder is already there — your own, one another run is using, or one a run that was force-killed left behind — it is read as it is and left in place, and the output says to remove it to read the default branch. When nothing can go where CI puts it — no `.sdlc/product-link.json` on the base, a record with no `git_url`, or a copy that could not be written there — the Product clone's default branch is fetched (only its `origin/<branch>` changes; `--no-fetch` skips it) and written to a temp folder of the run's own instead, outside the repo, and those four gates read it through `YAD_LOCAL_PRODUCT` (only outside CI: they ignore it when `CI`, `GITHUB_ACTIONS` or `GITLAB_CI` is set; a value from your shell is never passed on) in place of the folder `product-repo` in a `link.md` reaches on this machine (a value that reaches nothing, or no `product-repo`, still fails or defers as in CI), so a Product main folder on another branch gives no false "orphan story link" (#597). With no record (or no `git_url` CI can read) CI defers those gates, so a FAIL from one of them is marked `(CI defers this: …)` in the summary and `ciDefers: true` in `--json`. A record whose `default_branch` the Product's remote does not have fails as product-checkout, as CI's clone does; when the remote cannot be asked (`--no-fetch`, no network), the clone's `origin/HEAD` branch is read, with a note. A Product kept in this same repo is never copied: the gates read it from the base. With no Product clone, or a Product kept in this same repo, those gates may read what `product-repo` in a `link.md` reaches on this machine, including unmerged edits, where CI would read nothing; the output says so. `--no-fetch` skips both fetches. **By default every gate runs**, including `install-deps` (`npm ci` or `pnpm install --frozen-lockfile`, which replace `node_modules`, and `corepack enable` when `package.json` pins a package manager) and build/test/lint, with `CI=true` and `NX_BASE`/`NX_HEAD` set as the CI job sets them; `--no-build` skips those two. Every gate runs even after one fails, then a summary. **Exit code:** 1 when a gate fails or the run is refused (no `checks/`, a bad base, a missing `--body` file); 130 when stopped with Ctrl-C (143 for SIGTERM, 129 for SIGHUP). **What differs from CI, and the output says so:** (1) signatures are checked with git's own check, because an unpushed commit has no Verified badge yet — the badge is judged in CI; (2) `member-check` is left to CI when a member file changes, because it needs the PR's author; (3) the PR text is given by hand: `--title` (default: the subject of a branch with one commit; on a Product `review/EP-*` branch, pass the `review: <artifact> (EP-<slug>)` title) and `--body <file>` — without them, pr-title and pr-template are skipped, and a skipped gate is not a pass; (4) the build gates use this machine's Node and tools; (5) CI on GitHub tests the merge of the branch into the base, this run the branch tip, so rebase onto the base for the same answer; (6) uncommitted changes are built and tested here but are not pushed — the output names the first few. The gates are bash scripts: on Windows they need Git Bash on the `PATH`. On GitLab it warns when the description is 2700 characters or longer, the length GitLab cuts it to. When the base was not chosen (no `--base`, no `default_branch` set) and the branch was cut from another remote branch, it warns once, with the `--base origin/<branch>` to pass (#450); `yad open-pr` stops there. On a code repo whose commits carry several tasks (a grouped PR, #350) it warns, as `yad open-pr` does, when the change is over the Product's `group_limit` or the tasks belong to more than one story — never a failed gate. Run from the Product, it runs the Product's gates (commit-message, pr-title and pr-template with the branch and changed paths CI passes, ledger-guard, member-check, signatures). `--json` lists each gate's status and its `FAIL` lines, the Product copy (`product`: `placed`, `path`, `note`, `local: true` when the default branch was read from the run's temp folder (`false` when that copy could not be written), `ciDefers: true` when CI reaches no Product (also on each Product gate that failed), and `vanished` when a folder it read was removed mid-run) and `stopped: true|false`. See [CI gates](GATES.md#run-the-gates-on-your-machine). A promotion merge request (`YAD_PROMOTE_FROM`, [GATES.md](GATES.md#which-gates-run-where)) is a CI rule: `yad run checks` sets no source branch, so it checks every commit, as it always has. |
| `yad story frames <story> [--json]` | **The design frames a story builds (issue #354).** A frame is one screen in a design tool (Pencil, Figma, OpenPencil), named by its node ID. For OpenPencil it is the ID yad stored on the frame (shared plugin data `yad`/`nodeId`, E164), because OpenPencil's own node IDs change when the file is reopened after a frame is deleted or added. The stories step lists the IDs in the story's frontmatter, on one line: `design-frames: [12:34, 56:78]` (`[]` = a story with no screens; no field = not recorded). This command prints each frame's name, platform and link, read from the epic's `.sdlc/design-links.json` (which the UI step writes). The spec and implement steps run it, so nobody has to ask which frames belong to the story. Read only. **Every finding is a warning, and the exit code stays 0:** an ID not in `design-links.json`, a `#` right after the list with no space before it (`[12:34]#note`: the reader keeps it, so the list becomes text; a `# comment` with a space before it is cut off, #618), a blank value (what a `- id` list on the lines below reads as), an ID with a space, `#` or bracket, an ID listed twice, a missing or unreadable `design-links.json`, the key spelled another way (`designFrames`, `Design-Frames`: not read, even beside the right one), and IDs in quote marks (read without them). Windows line endings, a byte-order mark and spaces at the end of a line are read correctly. It exits 1 only when the story id is missing or not valid, the story has no file, the action is not `frames`, or more than one story is named. `--json`: `story`, `epic`, `tool`, `fileUrl`, `recorded`, `frames[{id, found, name?, platform?, url?}]`, `findings[{kind, message}]`, `preflight`. **`preflight` (#358)** says how to check, before UI work, that the design tool can be reached with the right file open — yad cannot call an MCP server itself, so the `yad-spec` and `yad-implement` skills make the call and stop when it fails: `{reachable: "check", tool, provider, appBound, local, file, frame, probe, stop}` (`probe` is the check — an MCP call, or, when `local` is true, a command in the terminal — and `stop` the exact message; when yad cannot tell the provider, OpenPencil's check tries its CLI first and then its MCP server; `appBound` is `true` for Pencil, Figma's `figma-desktop` provider and OpenPencil's `openpencil-mcp`, which are read through the running app, `false` for the hosted `figma` provider, which needs a sign-in instead, and `false` with `local: true` for OpenPencil's `openpencil-cli`, a CLI that works on the design file in the Product with no app and no sign-in (E164), and `null` for the older `figma-mcp`, any other provider name, or none recorded, whose message names both (provider names, and `design-links.json`'s `tool`, are compared on their letters and digits alone, so `Figma-Desktop` and `html.to.design` are the names yad knows; `design.json`'s own `tool` must be the exact toolbox id, which `yad doctor` checks); `file` is `design-links.json`'s file, and `frame` the first recorded frame it holds; `connect` is `yad toolbox connect <tool> --json`, which the skills offer first when the probe fails because the tool is not on this machine at all — never for a closed app or a sign-in; it is left out for Figma's `figma-desktop` provider, the desktop app's own server, which the person opens instead (E165; the toolbox entry's `reach.ownServer`)), `{reachable: "not-checkable", tool, why}` when there is nothing to probe (no `design.json` or one that cannot be read, tool `none`, source `unavailable`, a tool yad has no check for, a provider that cannot read a frame such as `html-to-design`, no `design-links.json` or one that cannot be read, one recorded for another tool (re-run the UI step), or no recorded frame in it), or `null` when the story names no frame. The text for each tool is the toolbox entry's `reach` field. The text output ends with the same as one line. `yad doctor` reports the same findings for every story (`stories:design-frames`). The field is part of the story, so changing it after the stories review passed needs that review again. |
| `yad story retire <story> --reason "<why>" [--json]` | **Retire an approved story that will not be built (engine #621).** Writes `retired: {reason, by, date}` at the top of `epics/<EP>/.sdlc/build-state/<story>.json`, and marks each lane the story declares (its `repos:`) skipped, with the reason `retired: <why>`. A lane already skipped keeps its own record. The story file, `state.json` and the approvals are not changed, so the stories approval stays. Commit the change with `yad checkpoint --push`. A retired story is owed nothing: `yad next`, `yad status`, `yad foundation status`, `yad build done`, `yad tidy up`, `yad map` and the `epic-open` check gate all read it that way, so the epic is finished, and sealed, once every other story has shipped and at least one has. `yad next` and `yad status` say "retired" with the reason. Every `yad build` write refuses a retired story, and so does `yad unskip` on one of its lanes. There is no command that puts a retired story back, and none that moves a story to another epic. **Refused** (exit 1, nothing written): a story id that is missing or not `EP-<slug>-S<n>`; no `stories/<story>.md`; a stories review that has not passed (`done`, or `satisfied` from a parent epic) — before that, remove the story instead; a story whose `status` is `in-build` or `shipped`; a ship recorded for the story, or work started in any of its lanes (any step past `todo`, a halt included); a build-state file that does not parse or is not a lane map; no `--reason`; and the last story left in an epic when no story has shipped. A repeat run changes nothing and says so, keeping the first record. Class `on-request`: an agent runs it only when the person asked for it. `--json`: `epic`, `story`, `retired`, `changed`, `record`, `lanes` (the repos this run skipped), `file`. |
| `yad build start <story> --repo <r>` | **One command per Build record** (issue #346) — run on the Product, so the records are written in the shape every reader expects, never by hand. `start` begins a story's lane in one repo: every step `todo`, every dial `human`, `engineer-review` locked. Refused before the stories review passes, for a repo the story does not declare, or a skipped lane (`yad unskip`). |
| `yad build step <story> --repo <r> <step> in_progress\|in_review\|done\|blocked [--reason <text>] [--run <uid>] [--via auto\|agent\|human] [--task <T>]` | Move a lane's **current** step (the lane is walked in order). `done` writes the closing record (`by`, `date`, `via`, `run` — the trust run, checked to exist — and `task`) and moves `currentStep` on. `--via` says how the step closed: `human` (the default) a person's work; `agent` an agent's work on a dial that is not `auto`, which a person still advances (#658: no `--run` needed, and refused when the dial in force is `auto`); `auto` the step advanced on its own, which needs the dial in force at `auto` (held at human while the kill switch is on) and a `--run` that is not `rejected`. `done` on a step already closed changes nothing, and names `yad build amend` to correct the record. `blocked` needs `--reason`, written as the step's record. A step already done is not moved again (`done` changes nothing), except that **`--task <T>` reopens `implement` (and `checks` after it) for the next task** once the lane is at `engineer-review`; each earlier close is kept in the step's `runs`. `engineer-review` is closed by `yad build done`. **`spec` or `tasks` `in_progress` also pins Spec Kit's feature folder** (#348; yad-spec runs both): in a code repo with a `.specify/` folder it writes `{"feature_directory":"specs/<story>"}` to `.specify/feature.json`, keeping any other keys, so `/speckit.plan` and the rest never write into the previous story's folder. A file it cannot read, or a `feature.json` or `.specify` that is a link, is left alone with a message, and the pin never fails the step. The file is not committed. `--json` adds `specKit: {file, featureDirectory, changed}` when it pins. |
| `yad build amend <story> --repo <r> <step> --via auto\|agent\|human --reason <text> [--run <uid>] [--task <T>]` | Correct how a closed Build step closed (#658): set its `closed.via`, keeping the close's `by` and `date`, and append the earlier value to `closed.amended` as `{ via, by, date, reason }` (with the earlier `run` when `--via auto` replaces it). Works on `spec`, `tasks`, `implement` and `checks`; `engineer-review` is not corrected (`yad build done` closes it as a person's merge review). Refused, writing nothing, when the step is not closed or has no closing record, `--via` or `--reason` is missing, or `--task` is not the task the step last closed for. The same value changes nothing. `--via auto` needs `--run <uid>`: a trust run of this story, repo and step (and task), not `rejected`, recorded while the dial was `auto`, and not named by another close of the step. For an agent the class is `on-request`: it rewrites a record, so it runs only when the person asked. `--json`: `{ story, repo, step, via, from, changed }`. |
| `yad build trust <story> --repo <r> <step> --verdict <v> [--signal <name>=<value>]… [--ran-by machine\|human] [--note]` | Record a step run's trust entry in its own `trust-log/` shard with a fresh `uid`, which it prints (`--json` gives it as `uid`). Verdicts: `approved-unchanged`, `approved-with-edits`, `rejected`; signals are checked per step (`spec`: `human_edited_spec`; `tasks`: `task_rescoped`; `implement`: `human_edited_diff`, `scope_overrun`, `contract_touch`; `checks`: `checks=pass\|fail\|n/a`). `--task <T>` records which task the run was for. `--uid <uid> --verdict <v>` finalizes a recorded run where it lives: a person confirms or changes the verdict the orchestrator recorded. |
| `yad build ship <story> --task <T> --repo <r> --pr <n>` | Record a ship from the **merged** PR/MR, read in the repo's own checkout with `gh`/`glab`: the merge commit, the branch, the checks that passed, the approvers (bound to the merged head, with the engagement signal), the body's `Risk level:`, the trailer marker and the merge date. Refused for a PR that is not merged, one whose branch names another task, a second ship of the task, or a clone of another repo; the stories review must have passed. **A task merged with no PR/MR:** `--merge-commit <sha>` and no `--pr`, where the platform can be read — the commit must be on the default branch and name the task the way `yad reconcile check` reads commits (its `Task:` trailer, the task branch a merge brought in, or the full id in its subject; never a revert or a mention in the body), and the platform is **asked which PR/MR merged it**: one did → refused, naming the `--pr N` to use (so its approvers are kept); the platform cannot answer → refused (log in, or pass `--pr`); none → recorded with `pr: "none"` and no approvers. **Where the platform cannot be read**, the person vouches with `--merge-commit` (and `--pr`, `--approver`): in a checkout the commit must still be on the default branch and may not name a different task (naming none is a warning), and a `--pr` that differs from the PR its own merge subject names is refused. `--no-fetch` checks against the last fetched default branch. The ship says `pr: "none"` and has no approvers. **Where the platform cannot be read** (no platform, the repo not cloned here, `gh`/`glab` not logged in): `--merge-commit <sha> [--approver <login>]…` records it by hand; these flags are refused where the PR can be read. Moves the story (`draft`, `in-review` or `approved`) to `in-build`. Not `yad ship`, which commits and opens the PR in a code repo. **A grouped PR** (#350) ships each task it carries: the PR carries a task when its branch names it **or** its commits' `Task:` trailers do — each commit's first `Task:` trailer, read by git's own trailer parser as the spec-link gate reads it, from the messages the platform returns; a read that fails, or a PR/MR of 100 commits or more, is a refusal when the branch names another task (a group is for small tasks), and commits that carry other tasks but not this one are a refusal even when the branch names none, and every ship records the same PR and merge commit. By hand, the merge commit's merged range (`<sha>^1..<sha>^2`) is read instead; a squash has none. **`--follow-up`** (issue #350): a fix to a task that has already shipped, merged from a **follow-up branch** `fix/<story>-<task>-followup-<words>` (its commits keep the task's `Task:` line). Its merge is **added to the task's ship** as one entry of `followUps` (`{ pr, branch, mergeCommit, date }`), never a second ship; the status is left as it is. Read from the merged PR/MR where the platform can be read (`--pr` required), by hand (`--merge-commit`) where it cannot. Refused when the task has no ship yet, or when the ship already records that PR/MR or merge commit (in any form: a short or upper-case id is the same commit). A PR from a follow-up branch is refused without `--follow-up` once the task has shipped, or while a plain-named PR/MR for the task is open or merged (the listing is asked, and the PR/MR asked about always counts, even when it is older than the newest 100; if the listing cannot be read, refused). |
| `yad build merged <story> --task <T> --repo <r> [--pr <n>] [--ship] [--follow-up] [--no-fetch]` | **Ask the platform whether a task's PR/MR has merged** (issue #355), so the agent does not wait for a person to say so. The PR/MR is found by the task id in its source branch (`feat/EP-x-S01-T02-…`, any case, under any folders), among the repo's newest 100 PRs/MRs, read with `gh`/`glab` in the repo's own checkout; `--pr <n>` names it, and its branch may not name another task. One answer, in `state` (`--json`): **`shipped`** — the task already has a ship (the platform is not asked); **`merged`** — with the merge commit; **`open`** (GitLab's `locked`, mid-merge, counts as open); **`closed`** — closed without a merge; **`none`** — no PR/MR carries the task yet (`partial: true` when the list was full, so an older one may exist: pass `--pr`). It asks once and returns; nothing waits — run it again later. **`--ship`** records the ship once it has merged, by running `yad build ship … --pr <n>` (the same checks and record). Refused, writing nothing, when two PRs/MRs that are not closed carry the task (it names them), when the platform cannot be read (no platform, or `gh`/`glab` not logged in — once merged, record it by hand with `yad build ship … --merge-commit <sha>`; the repo not cloned here — `yad repo clone` it), or for the same story checks as `build ship`. A merged PR/MR is answered `merged` only if `build ship` would accept it: its merge commit is checked first, as `build ship` checks it (on the default branch, fetched unless `--no-fetch`; not naming another task) — a PR merged into a release branch or a stacked parent is refused, not `merged`; so is a ship file `build ship` would not write (another repo's whose name differs only in punctuation, or one it cannot read). Without `--ship` it only reads. **A grouped PR** (#350): a task that is not the branch's is not found by the search — name the PR with `--pr`, and its commits are asked whether they carry the task. **Follow-ups** (`fix/<story>-<task>-followup-<words>`, #350): once the task has shipped it is answered `shipped`, so a follow-up never competes with its own PR/MR; before that, a branch named like one is the task's own PR/MR only when no plain-named PR/MR for the task is open or merged (a task may be about follow-ups: `…-T03-followup-reminders`). **`--follow-up`** asks about the task's follow-up PRs/MRs instead, once it has a ship: the ones its ship does not already record are searched (a recorded one named with `--pr`, or a merge it already records, is `shipped`; a closed one owes nothing, so it is `none`), and `--ship` adds the merge to the ship's `followUps`. |
| `yad build sync [<epic>] [--dry-run] [--no-fetch]` | **Record every ship the code repos already show** (issue #365), so nobody types each `yad build ship` after a merge. Run on the Product with your own `gh`/`glab` login. It takes what `yad reconcile check` finds merged with no ship (in one epic, or all) and records each **through `yad build ship` itself**, with all its checks: from the PR/MR that merged it, or — merged with no PR/MR — from its merge commit where the platform confirms no PR/MR merged it (a commit the platform says a PR/MR merged is recorded from that PR/MR). **Only a story with a Build lane in that repo** (what `yad build start` and `yad-run` write): one with none may predate tracking, where `yad checkpoint --retro-ship` is the record, so it is listed for a person with both ways. A commit more than one merged PR/MR holds is refused, naming them (for `yad build ship` by hand too). **A grouped PR/MR** (#583): after every task's own merge is recorded, it reads the commits of each PR/MR it recorded from and records every other task of the same story whose `Task:` line is there and that has no ship yet, from that PR/MR. A task of another story is listed, never recorded; a commit list it cannot read in full (100 commits or more) records nothing extra and is listed in `unread` (once per run) with the `yad build ship … --pr <n>` to run. **A group an earlier sync missed** (#218) — its commits not read, a `--dry-run`, or an older yadflow that recorded only the branch's task: each sync also reads again the PR/MR of every ship that names one (not a retroactive ship, nor `pr: "none"`), for each story in scope that is not `shipped` yet and still owes a task with no ship in that repo, and records the tasks of that story it carries that have no ship (also on `--dry-run`, as `planned`). What a story owes is its task list (`specs/<story>/tasks.md`, or a light spec's tasks block) on the repo's default branch as last fetched, read with git, with no network; a list that cannot be read counts as owing, and is said in `notes`. A shipped story's PRs/MRs are not asked, nor those of a story whose every task has a ship; a PR/MR is asked at most once per run; and a task that has a ship is never recorded again. A task of another story that a PR/MR read again carries is listed again on every sync, marked `(again)` (`again: true` in `left`). A ship whose `pr` is a link to a PR/MR of another repo than its own `git_url` is not read, and is listed in `unread`; a story whose status cannot be read (no story file, no single `status:` line) is not read again, and is said in `notes`. A PR/MR that cannot be read is listed in `unread` on each sync until its story ships. Then it runs **`yad build done`** for each story whose every task now has a ship (and each one `reconcile check` sees shipped in the code, or with a skipped lane and a ship in every repo it still owes), which checks it all again; a story with a task's PR/MR still open is listed in `notDone` and waits for the next sync (#718). **Nothing is recorded on nobody's word:** where the platform cannot be read, the task is listed for a person (`yad build ship … --merge-commit <sha>`); so are a refusal from `build ship` or `build done`, a possible match by a short tag, a task naming a story no file holds, and anything not read in full — a repo (one with no `default_branch` in `.sdlc/repos.json` is not read), an epic whose ledger does not parse, a story it cannot compare, the registry — which is unknown, never an all-clear. An epic that does not exist is refused. `--dry-run` only lists the commands it would run, `yad build done` included. Commit with `yad checkpoint --push`. `--json`: `recorded`, `done`, `left`, `notDone`, `forPerson`, `unread`, `notes` (and `planned` on a dry run). |
| `yad build done <story> [--no-fetch]` | When every task in each repo's `specs/<story>/tasks.md` **on its default branch** (fetched first) has a ship — for a **light spec** (#348: no `tasks.md`, and `link.md` on that branch says `spec-mode: light`), the tasks between the `<!-- yad:tasks -->` and `<!-- /yad:tasks -->` lines of its `spec.md`, which must appear once each; a `tasks.md` that exists always wins — (a retroactive ship covers its repo, or only its own task when it names a numbered one such as `T01`: record the others with `yad build ship`; a skipped lane owes nothing), every earlier lane step is done, and no open PR/MR's branch names a task of the story, it closes `engineer-review` in each lane and sets `status: shipped` — lanes first, the status line last, and the lanes put back if the status cannot be set — so `yad next`, the epic seal and `yad tidy` all read the story shipped; it says when the epic is now sealed. Refused, writing nothing, while a task has no ship, a repo is not cloned here or its `tasks.md` cannot be read (or names no task), the fetch fails (`--no-fetch` reads the last copy), a repo has no lane (or an empty one), a lane is open or stray, another build-state file claims the story, the review step is blocked, or the epic is not in Build. **An open PR/MR holds the story** (#718), even when its task already has a ship or is listed only on that branch: merge or close it. A follow-up of a task that has shipped does not. Where a repo's open PRs/MRs cannot all be read (offline, not logged in, no platform), it warns and goes on. A task is read from the start of a line, a heading, a list item (with or without a checkbox) or the first cell of a table row. Every `yad build` command needs the story in one file, `stories/<story>.md`, with one plain `status:` line. Errors are `YAD-STATE-009`. |
| `yad dial open-pr [--to auto\|human] [--json]` | **The standing approval to open a task's PR/MR** (issue #356), for the whole project, in `.sdlc/automation.json` under `actions` — set by a person, nothing earned. On `auto`, the `yad-run` skill opens each task's PR/MR without asking once its checks pass, with `yad open-pr --via auto`; on `human` (the default) it asks first. The kill switch, or an `automation.json` that does not parse, holds it at `human` (`--json` gives `why: kill`). The merge is always a person's. Set for the project only: `yad dial <epic> <story> --repo <r> open-pr` is refused. `--json` answers `scope: "action"`. |
| `yad open-pr [--repo <name>] [--base <branch>] [--title <text>] [--via auto]` | Open a **task** PR/MR from the platform template (Build). **The Preview line** (#359): on a code-repo task, the body's `**Preview:**` line under `## Testing` gets the repo's preview address from its `yad repo preview` pattern, in angle brackets; a `{pr}` pattern is filled by editing the body once the PR has its number (a failed edit is a warning that names the address, never a failure); with no pattern the line says none is recorded and a live design check runs locally only, a recorded pattern that cannot be used says so and how to fix it (with a warning), and one that cannot be filled yet says `yad review context --pr <n>` gives the address. The line is looked for only in the `## Testing` section. A committed template from before #359, with no such line, gets one at the top of `## Testing`; a template with no `## Testing` is left as it is, and the address is printed instead. **A grouped PR/MR** (issue #350): when the branch's commits carry several tasks by their `Task:` lines (several small tasks of one story), the body's Story / task line lists them all, and it **warns** (never refuses) when the change from the merge base is over the Product's `group_limit` in `.sdlc/product.json` (`{ "lines": 200, "files": 10 }` by default; a value that is not a positive whole number is read as the default, and said) or the tasks belong to more than one story. `--json` gives them as `tasks`. **`--via auto`** (#356) opens it on the standing approval (`yad dial open-pr --to auto`) and, **before anything is pushed**, refuses unless: the branch is a task branch in a code repo the Product registers, carrying exactly one task — every reading of its name is tried, in any case and under any folders, and only a story of this Product counts (`--task EP-<slug>-S<n>-T<n>` only confirms that task — a branch carrying none is refused even with `--task`); the dial is auto and the kill switch is off; the Product's files do not drift; and the `checks` step is passed **now**, and each task's newest close names it (the close, or its trust run — close it with `--task`), naming a trust run that passed (`checks=pass`) and was not rejected. A step reopened and not closed again holds every task. **A grouped PR** (#350) — its commits carry several small tasks of the branch's story — is opened only when every task passes, any task of another story is refused, and it is recorded once per task. A `--task` other than the one the branch names is refused, and so is any Product branch, before anything is pushed. It fetches the base first: a failed fetch refuses `--via auto` (a person gets a warning, and the tasks are read against the last fetched base). A task already opened this way, or one that has already shipped (its follow-ups are opened by a person), is refused. The opened PR/MR is recorded on the lane (`opened`), which `yad build merged` reads first (if that PR/MR was closed without a merge, it searches as usual); commit it from the Product with `yad checkpoint --push`. Without `--via` it opens as before and records nothing. `yad ship` takes no `--via`. `--title` sets the PR/MR title; without it the title is `-m`, else the last commit's subject; a branch of several commits (#585) gets the strongest Conventional type among them (`feat`, then `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `revert`; `!` when any commit has it) and the story's title (a `title:` or `# ` heading in its story file in the Product), else the text of the first commit of that type, and its Summary lists each commit subject, oldest first (read only when the base was just fetched; one commit under a merge of the base keeps that commit's subject). The body's rollback plan is filled with `revert the commit that merged this pull request` (a `review/EP-*` branch on the Product ignores it — `yad gate open` sets `review: …`). **The base is resolved, never assumed:** `--base` → the repo's `default_branch` in `.sdlc/repos.json` → (for a Product PR) `.sdlc/product.json`'s `default_branch` (or the older `.sdlc/hub.json`'s, when there is no `product.json`) → the platform's own default (`gh repo view --json defaultBranchRef` / `glab api projects/:id`) → local `origin/HEAD` → `main` — the same configuration-outranks-the-remote order `yad repo sync` and the contract-check gate use. It prints which rung answered, and **warns (never blocks) when the base is not the platform default**: CodeRabbit decides auto-review eligibility from the base at PR-**open** time, so a mis-based PR gets no AI first pass and retargeting afterwards does not undo it (#168). **A branch cut from another branch stops it (#450):** when nobody chose the base (it came from the platform, `origin/HEAD` or `main`) and the branch was cut from another remote branch, such as `develop`, it stops before it pushes anything. It counts the commits from that branch whose `Task:` line names another task, and says which branch, how many, and to pass `--base develop` (or `--base main` to open against `main` anyway). When more than one remote branch holds such commits (a teammate's copy of your branch, or a release branch cut from `develop`), git cannot tell which one you cut from, so it names them all, the most likely first, and you pick. Otherwise those commits — other tasks — would be read as this PR's tasks, Spec path and size. A `--base`, or a `default_branch` set in `.sdlc/repos.json` or the Product settings, is trusted as it is. Task-shaped branches (`…-S<n>-T<n>…`) and the branch's own pushed copy are not counted; with more than 200 remote branches the check is skipped, and it says so. Under `--via auto` the stop is a `YAD-STATE-009` error. In a grouped PR, the branch's own task is listed first, so the Spec path is its story. **Stage-aware on the Product:** a `review/EP-*` branch opens the Shape artifact-review PR (delegates to `yad gate open`), first warning when that step's files have changes no `yad fold` has committed (E44); any other Product branch uses the code-task template (so Product tooling PRs pass the `pr-template` gate). **Once a code-repo PR is open it prints how many approvers it asks for** (E66): the larger of the body's level (`--risk`, `--contract-change`) and the risk map on `origin/<base>` — see [The risk map](#the-risk-map-a-level-per-directory). Printed only; the body keeps the author's level. On a code-repo PR it then prints a **reviewer suggestion** (E68): who has committed in the touched folders in the last 30 days, and what CODEOWNERS lists — a hint, never a request (see "Who may know this code" at the end of [The risk map](#the-risk-map-a-level-per-directory)). |
| `yad ship --type <t> -m <subject> [--title <text>]` | Commit **and** open the task PR/MR in one step (`yad commit` then `yad open-pr`) — stage-aware, same as `open-pr`. `--title` sets the PR/MR title; without it the title is the full commit subject (`<type>: …`), which the `pr-title` gate expects. |
| `yad review trailer --repo <r> --pr <n> --body <text>` | **The Build side of the review companion** — the same briefing as `yad gate trailer`, posted into a **code** PR/MR description between the same marker lines (safe to re-run after a push). `--repo` names a repo from `.sdlc/repos.json`; without it the repo you are in is used. |
| `yad review context --repo <r> --pr <n>` | Print the grounding bundle for a code PR/MR (always JSON): the repo, its platform, the resolved base branch, the diff command, and the paths of its code-map, pack and contract. The companion skill builds its cards and chat from it. **`preview` (#359)**: where a live design check (the page at several screen widths) runs — `{url, source: "pattern"}` from the repo's `preview_url` pattern (`{pr}` filled from `--pr`), else `{url, source: "platform"}`: the newest successful, non-production deployment GitHub records for the PR's head commit. On GitLab: among its newest 100 successful deployments, the newest one still running of the branch at its head commit — or, with `--pr`, of the MR's own `refs/merge-requests/<n>/head`, as a merge-request pipeline deploys (its commit is not compared: a merged-results pipeline deploys a merge commit; without `--pr` such a deployment is not found). The newest few GitLab environments that fit are asked whether they are still running, so a stopped review app does not count. An environment named `production` or `prod`, or starting with one of them, never counts. Either way, the address is https only (or `http://localhost`). Else `{url: null, source: "local-only", why}` — `why` says what was tried and ends with one next step: `pass --pr <n>` or a `yad repo preview` command. With `--pr`, the PR's head commit and branch are asked of GitHub/GitLab, and only that answer counts (never this checkout's branch, which may be another one); without `--pr`, this checkout's — unless it is the default branch or detached, which is no PR's: then pass `--pr`. A `{pr}` or `{repo}` pattern answers with no network call; otherwise the platform calls share one budget of 15 s in all (each call at most 8 s), so a slow host cannot stall the review. The address is where the preview should be, not proof that it is up: the review skills treat a page that does not load as local-only. `yad review chat` and `yad review cards` are other names for the same command. |
| `yad review walkthrough --repo <r> --pr <n>` | The same bundle plus ordered, risk-tagged stops from the code diff (`<base>...HEAD`), highest risk first — the code-PR side of the `yad-pair-review` skill. Always JSON; reads only. |
| `yad review nudge --repo <r> --pr <n>` | Post one friendly `@`-mention on each **bare** approval of a code PR/MR (an approval with no sign that the reviewer engaged), inviting them to run the companion. A plain platform comment carrying a no-block marker, so it never holds the PR. Call it once per PR. |
| `yad review reconcile --epic <id> --repo <r> --pr <n>` | **The Build bridge.** Reads the code PR/MR's approvals, each with its engagement signal (`verified` or `none`), and writes them as `engineer_review` onto the matching ship record in the epic's `build-log` (matched by exact PR number). When no ship record matches yet, it writes nothing and prints the block to attach at ship time. |
| `yad checkpoint [--push]` | Commit the **machine-written Build state on the Product** — `trust-log.json`, `build-log.json`, `build-state/<story>.json` — **plus any story `status:` flip** (`approved → in-build/shipped`) that now has a `build-log` ship, as one `chore(product): sync Build state — <epic>/<story> by @<login>` audit-trail commit (no `Task` trailer, no AI footer). The Build analogue of `yad gate ci`: it stages **only** those ledgers + ship-backed story flips by an explicit allowlist (never a Shape gate file, so `ledger-guard` never trips) and commits **only on the default branch** (so the commit never enters a PR range where its `[skip ci]` would strand checks). Carrying the story flip is what keeps the story artifact from drifting from `build-log.json` — so no operator ever falls back to a raw `git push origin main` (#112). A **no-op** when nothing changed; `--push` lands it on `origin/<default>`; `--allow-branch` overrides the default-branch guard. On a branch in a linked worktree of the Product that yad did not make (a plain `git worktree add -b …`, where `git switch <default>` fails while the main checkout holds it), the refusal names the ways that work instead (#692): `git switch --detach origin/<default>` in that folder, then re-run, which commits what is there; and, for later work, a worktree from `yad worktree add <epic>` (run from the main checkout) — a new folder, so what was written in the plain one stays there; a worktree yad made, and the main checkout, get the usual "switch to '<default>'" hint. The same goes for `tidy up`, `gate repair`, `gate reopen` and `repo refresh --push`. In a linked worktree of the Product, which sits detached because the default branch is checked out in the main tree — an epic's, made by `yad worktree add` (#115), or a plain one made with `git worktree add --detach <dir> origin/<default>` (#597) — the detached HEAD counts as the default branch — after a fetch, and only while every commit it holds that `origin/<default>` lacks is one of yad's own (`chore(product|gate): … [skip ci]`) (one a run made without `--push`, or whose push failed), and every one of those commits touches only files yad writes there (#231): `.sdlc/index.json`, `.sdlc/repos.json` and `.sdlc/code-context/**` at the root, `epics/*/.sdlc/**` and `foundation/.sdlc/**` (the ledgers), `epics/*/reviews/**` and `foundation/reviews/**` (the gate's review summaries), an artifact `.md` in an epic or `foundation/` where each commit changes only `status:` lines (at column 0, inside the frontmatter), and `.gitignore` where each commit only adds the managed block — never a symlink or a submodule, and with no merge commit among them — and the push goes to `origin/<default>`. Each commit is judged, not only their sum, because the push carries every one; a commit with an empty message is not one of yad's. The commit the run itself makes is judged the same way just before the push: when it holds more than yad's own files, it stays here, unpushed, and the refusal says why. The refusal names every such file. A yad commit amended with a file of your own is refused: the refusal names the file and says how to move it to its own branch: `git branch <branch>` keeps every commit, `git reset --hard origin/<default>` goes back to the tip, `git restore --worktree --source <branch> -- <yad's files>` (the refusal lists them) brings yad's files back uncommitted, and re-running the yad command (`yad checkpoint --push` for Build state) commits them again. The same holds for `tidy up`, `gate repair`, `gate reopen`, `repo refresh --push` and `yad index`. A detached HEAD that does not count as the default branch (in the main checkout, or a worktree holding other commits) is still refused, even with `--allow-branch`, which pushes to the branch it is on and a detached HEAD is on none; the refusal says to check out the default branch (or use a worktree at its tip). A linked worktree means a real one, with git's `commondir` file (not a submodule kept at a `worktrees/<x>` path), and one whose yad record cannot be read or is not valid does not count. The index rebuilt after a local write (a gate write, `yad migrate --apply`) uses the same rule with no fetch, against the `origin/<default>` last fetched: it only writes a file, and the command that commits it fetches first — so it costs no network call and works offline. The SDLC Build (`yad-run`, `yad-engineer-review`) calls it so teammates never have to hand-commit machine audit state. |
| `yad checkpoint --retro-ship <epic>/<story> --repo <r>` | Reconcile a **pre-tracking** story — merged and shipped **before** the Build ledger existed, so it has no `build-log` ship and plain `checkpoint` can't carry its `status: shipped` flip (#142). Records **one** retroactive ship shard marked `retroactive: true` (`--task <t>` overrides the default `retro` sentinel; `--merge-commit <sha>` records the SHA — never invented, and only a SHA (7 to 64 hex characters): a branch name or ref is refused, because `yad reconcile check` reads it as the point the retro ship covers up to (#365); `shippedAt` is the backfill date), then runs the normal checkpoint so the story's already-made flip rides the **same** `chore(product)` commit. **One repo per run:** a story that shipped in several repos is recorded by re-running once per `--repo` (the flip rides the first commit; each later run lands only its own shard) — the guard is per **(story, repo)**, so recording one repo never locks out the rest (#166), and after each run it names the story's declared repos that still have no evidence. Because a ship is permanent audit evidence, `--repo` must be one the story's `repos:` frontmatter declares (or, when it declares none, one the Product's `.sdlc/repos.json` connects) — a typo'd or invented repo is **refused**, not recorded — and a name that would share a build-log **shard filename** with an already-recorded repo (`api.v2` vs `api_v2`, both sanitized to `api_v2`) is refused too, so a retro ship can never overwrite another repo's record. **Refuses** when the story already has a ship **in that repo** (then it isn't pre-tracking there — use the normal flow); does **not** author the story frontmatter and **refuses unless you have already set a Build `status:`** — `in-build` or `shipped` — (so a ship is never committed while the artifact still says `approved` — evidence and flip stay atomic); `--push`/`--allow-branch`/`--dry-run` behave as for `checkpoint`. **Where the record lands:** like every ship, it is written as a **shard** under `.sdlc/build-log/` — the folded `.sdlc/build-log.json` is *not* appended to (that is what would make concurrent shippers conflict). Readers **union** the folded file with every shard, so the ship is fully visible immediately; `yad tidy up` folds it into `build-log.json` once the story is `shipped` (a backfill against an `in-build` story stays a loose shard until then). An empty `build-log.json` right after a backfill is the design, not a lost write (#167). This is the supported alternative to a raw `git push origin main` for a legacy shipped story. |
| `yad capture [--no-push]` | **Background capture of Shape artifacts (E43).** Commits every changed file under `epics/` and `foundation/` — except the ledger (any `.sdlc/` folder and `reviews/`; `contract-lock.json`, `change.json`, `design-links.json`, `test-links.json` and the step owner files `.sdlc/owners/<step>.json` are included) — onto a private branch per epic, `yad/wip/<git user.name, made branch-safe>/<epic>` (a name with no Latin letters falls back to the git email's local part, then to a short fingerprint). A Product in a subfolder of its repository works the same. Built with git plumbing in a throwaway index, so the checkout, the staged changes and the current branch are never touched, and no git hook runs. A capture with nothing new commits nothing. Each commit is `wip(<epic>): capture` with `Yad-Epic`, `Yad-Base` (the HEAD it was built on) and `Yad-Branch` lines, unsigned on purpose; the ref moves by compare-and-swap, so two captures at once cannot lose each other's. A branch whose edits were undone is captured back to what is on disk, but only while HEAD is still the one it was captured from. Then it pushes every `yad/wip/<you>/*` branch — a plain push, never forced, so a branch someone pushed from a second machine is refused rather than overwritten, and named as stuck until one copy is deleted (`git branch -D` here, then `yad capture` continues origin's); with no local branch, a capture continues origin's, and a capture by hand fetches your capture branches first (`--no-verify`, no prompts); `--no-push` skips that. No remote: local only, said, never a failure. **`--hook`** is the harness's post-edit form (wired by `yad check --fix` in both ledger modes: Claude Code `PostToolUse`, Cursor `afterFileEdit`): it always exits 0, prints nothing to stdout — except, with `--format claude`, one PostToolUse JSON note when an edit changed a file someone else has a claim on (see `yad claims`) or a file of a step someone else owns (see `yad assign`) — one note carries both — and starts the push, and a fetch of everyone's capture branches, in the background at most once every 5 minutes. Off with `"capture": false` in the Product config or `YAD_CAPTURE=0`. `--json`: `name`, `captured` (`epic`, `branch`, `commit`, `files`, `changed`), `unchanged`, `errors`, `pushed`, `off`, `claims`, `owners` (`epic`, `step`, `owner`, `name`, `date`, `paths`). |
| `yad claims [<epic>] [--no-fetch]` | **Who else is editing which artifact (E46) — advice, not a lock.** Read from the capture branches, with nothing recorded by hand: a claim is a file of the epic that differs between a `yad/wip/<name>/<epic>` branch's last save and its `Yad-Base` (the person's own edits, never what a pull brought in; when that commit is not in this clone, the commit the branch's first save was built on is used — over-reporting, the safe side — and the claim says `basis: first-capture`). A claim ends 4 hours after the branch's last save, or at once when the file on the default branch matches it. Fetches `+refs/heads/yad/wip/*` first (`--prune`, 30 s, no prompts), then the default branch on its own, so a wrongly guessed default name cannot stop the capture branches; `--no-fetch` reads what is here; with no remote it reads only your own. The capture hook warns when an edit changes a file someone else has a claim on — as PostToolUse JSON the agent reads under Claude Code (`--format claude`, which the Claude Code entry passes to `hooks/yad-capture.mjs`), on stderr elsewhere — at most once an hour per person and file; its background push also fetches everyone's capture branches. `--json`: `fetched` (`done`, `failed`, `local`, `skipped`), `expireHours`, `defaultBranch`, `claims` (`path`, `epic`, `name`, `person`, `lastSavedAt`, `mine`, `basis`). |
| `yad fold <epic> <step>` | **The step-boundary commit (E44).** Commits ONE authoring step's files as `docs(<epic, lowercase>): author <step>` with `Yad-Epic`, `Yad-Step` and `Yad-Folded` (the capture branch's tip, or `none`) lines. The files: the ones the step's review covers (for `ui-design`, `ui-design.md` and everything under the epic's `design/` folder, where an OpenPencil design file lives — E164), plus what its skill writes beside them (`DESIGN.md` + `.sdlc/design-links.json` for `ui-design`, `.sdlc/test-links.json` for `test-cases`); the epic's other changed artifacts are named and left on disk, and so is any step owner file (`.sdlc/owners/*.json`, E47), even with a brand-new epic's seed — an assignment is not authoring. `ledger: local`: the epic's changed ledger files go in the same commit. `ledger: verified`: ledger changes are left for CI, except a brand-new epic's (no `.sdlc/state.json` in HEAD) new ledger files — its seed, which `ledger-guard` allows; refused on the default branch and on a detached HEAD, and it warns when commit signing is off. While the epic is brand new, its new person-written `.sdlc/` files (`change.json`, a pointer `contract-lock.json`) ride the fold too, in both modes. Runs one quiet capture first, then a normal `git commit --only` — signed when git signs, commit hooks run, anything else you staged stays staged. The capture branch is left alone. Steps: `foundation` (epic `EP-foundation`), `discovery`, `analysis`, `epic`, `architecture`, `ui-design`, `stories`, `test-cases`. Refused when the step's files have no changes. `--json`: `epic`, `step`, `commit`, `subject`, `branch`, `folded`, `files`, `seed`, `ledger`, `leftForCi`, `leftOnDisk`. |
| `yad assign <epic> <step> [--to <name>] [--force]` | **Assign one authoring step to one person (E47) — advice, not a lock.** Writes `<epic>/.sdlc/owners/<step>.json` (`foundation/` for the Product level): `step`, `owner` (the git name made branch-safe, the same way capture branch names are), `name` (as given), `assignedBy` (your git name), `date`, and `replaced` when it replaced someone. Not a ledger file: `ledger-guard` never guards it, so it is written in both ledger modes; nothing is committed, and `yad fold` never takes it — commit it on its own; on a verified Product in a PR of its own — the Product's `pr-title` and `pr-template` checks do not count `*/.sdlc/owners/*.json` as a Shape artifact, so a PR of owner files alone passes on a non-review branch (a review/EP-* branch would advance the step at merge). The product-checks workflows list the PR's changes with `git -c core.quotePath=false diff --no-renames --name-only`, so moving an artifact into `owners/` still lists the artifact it removed. Changed bytes in those two copied checks and the two product-checks workflows: every wired Product reads `outdated` until `yad update`. Capture takes it, but `yad claims` never counts it as a claim. With no `--to`, the step is yours. `--to` takes the person's git name; when a capture branch here was saved under exactly that name, its branch name is used (so a name with no Latin letters resolves), and it warns when no capture branch carries the name. Only the steps `yad fold` takes (authoring steps with an artifact); a review step is refused, and so is a step not on the epic's chain, or one whose work is closed. Refused while another person owns the step, naming them; `--force` replaces them. A file that cannot be read is refused, never rewritten, unless `--force`. Live while the step is not passed or its review is not passed yet; re-opening the step makes it live again. `--json`: `epic`, `step`, `owner`, `name`, `changed`, `replaced`, `path`. |
| `yad unassign <epic> <step> [--force]` | **Remove a step's assignment (E47).** Deletes the owner file (and the empty `owners/` folder). Your own freely; someone else's, or a file that cannot be read, needs `--force`. Nothing assigned is a no-op. `--json`: `epic`, `step`, `changed`, `removed`, `path`. |
| `yad member add [--no-push]` | **Record who you are on the team (E131).** Finds every GitHub and GitLab account you are logged in to (`gh auth status`; for GitLab, the Product's host and every host a registered repo lives on). If you are not logged in on the Product's own platform and yad can ask, it starts `gh auth login` / `glab auth login`. It asks each account, with that account's own token, for its **verified** emails. An email is added when it is verified on the account **and** it is the git `user.email` of the Product or of a registered repo on this machine. Another account is added only when it shares one of those verified emails. Writes `.sdlc/members/<platform>-<login>.json` — named by your account on the Product's platform — holding your accounts (platform, host, login, numeric id), your emails **stored as `sha256:` hashes**, your git names and the day you joined. Every run re-proves **every** email in your file: an email it already holds is kept only while your account still verifies it (from any machine — the address comes from the platform), and the file records the moment as `proved` (a time, so a second run on the same day still changes the file). If the platform cannot list all your emails, nothing is dropped on that guess — the run stops and says what to fix. While the check is not active, a re-run opens no PR (it could not make the file trusted). It is written as **one commit per email, each authored by that email**, on the branch `yad/member/<login>` built from the default branch with a private index (your checkout, index and branch are never touched; signed when git signs), then pushed and opened as a PR/MR with the code task template. `--no-push` stops after the commits. Your Product account in another member file is refused; an email another file lists is left out of yours with a warning (refused only when it leaves you none); another of your accounts that a second file also claims is warned about, not refused. A file on the default branch under your login but another account id (a renamed and reused login) is refused: it is someone else's. Running it again rebuilds the branch and updates the open PR/MR. Refused with `YAD_PLATFORM_LOGIN=0`. `--json`: `login`, `path`, `changed`, `branch`, `pushed`, `url`. Under `--json` it never starts a login (E159): not logged in, it is refused with `person` — `{act: "login", why, commands: ["gh auth login --hostname <host> --scopes user:email"], verify: "yad member add --json"}` (or the `glab` command) — the step the person runs. |
| `yad member list [--json]` | **The team list (E131).** Every member file with its status, worked out on each read: **active** (a commit or an approval within the TTL — `members.ttlDays` in the Product settings, default 90), **idle** (nothing within the TTL, and the platform says the account still has access to the Product's repo), **left** (the platform clearly says no access — off the team list until they commit or approve again), **unknown** (the access could not be checked: offline, a 403, an SSO org). The platform is asked only after the TTL, once a day, and the answer is kept in git's common folder. A file that cannot be used, and an account or email two files share, are listed as warnings. `--json`: `ttlDays`, `members` (`path`, `login`, `accounts`, `names`, `emails` — a count, `joined`, `status`, `lastActive`), `team`, `errors`, `duplicates`. |
| `yad member remove [<login>] [--reason <why>]` | **Delete a member file (E131).** Your own needs no reason; anyone else's needs `--reason`. It deletes the file and prints the commit to make, with the reason in it. The Product's `member-check` lets a PR that deletes member files through; it does not check the reason (that is a convention, kept in the commit). |
| `yad worktree add <epic> [--story <story>] [--repo <name>\|--all] [--dry-run] [--json]` | **Make an epic's own git worktree, for agents working in parallel (#115).** It goes beside the checkout it is made from: `<product>--<epic>/` for the Product (the default), `<repo>--<epic>/` for a registered code repo (`--repo`), or the Product plus every repo the epic's `repos:` names (`--all`). Each starts **detached at `origin/<default>`** (fetched first), so the step skills make their usual branches inside it. A code repo's `node_modules` folders that git ignores (at the root and beside each tracked `package.json`) are **linked** to the main checkout's, not reinstalled — do not `npm install` through the link. A `node_modules/` ignore line matches folders only and git sees a link as a file, so a link git would not ignore is added to the main checkout's `.git/info/exclude`, which its worktrees share (local, never committed) — or not made — so a `git add -A` never stages it. When the repo's `core.hooksPath` is a relative folder inside it that git ignores as a whole (tracks nothing in, adds nothing from, and would ignore a new file in), and the main checkout has it as a real folder reached through no link (husky v9's `.husky/_`, made by npm's `prepare`, which a linked `node_modules` never runs), that folder is linked too, excluded the same way, and taken back with the worktree (#619); a tracked, absolute or already-present folder is left alone. When the repo uses husky or `core.hooksPath`, it says the hooks run in the worktree too — or, when a relative `core.hooksPath` folder is still not there, that they will **not** run, with the command that fixes it (`npx husky` in the worktree for husky, otherwise pointing `core.hooksPath` at the main checkout's folder). `--dry-run` lists the hooks link with the `node_modules` links. A record in the worktree's own git folder (`yad-worktree.json`) marks it as yad's. A worktree the epic already has is left as it is (a re-run goes on with the rest). If git fails partway, the worktrees this run made are taken back, also one git kept half made (a failed `post-checkout` hook). Every target is checked and fetched before any is made, so a refusal makes nothing: the folder is already there, the repo is not cloned, has no `origin` remote or is kept inside the Product's folder (only a repo beside it gets worktrees), or a fetch fails. Each registered folder is judged before any git runs there (#217, as E125 judges it for the other commands): a folder yad runs no git in — one shaped like a bare repo, or one reached through a link inside a repo's tree — is refused with its folder and the reason. **`--story <story>` makes one worktree per story instead** (EP-reported-agent-flow-S01), for two agents on two stories of one epic: `<repo>--<story>/` (such as `api--EP-cart-S02/`) beside each registered code repo the story file's `repos:` names, or only the one `--repo` names (it must be one the story names). It never makes a Product worktree: a story agent's Product commands go to the epic's Product worktree, or the main Product. The record names the epic and the story (`"story": "EP-cart-S02"`); an epic's record is written as before, with no `story`. An epic's worktree and a story's never reuse each other, and a re-run for the same story reuses its folder. Refused, making nothing, when the id is not a story id (`EP-<slug>-S<n>`), the story is of another epic, the epic has no file for it (`epics/<epic>/stories/<story>.md`), the story names no registered code repo, `--story` has no value, or it comes with `--all`. **An epic not seeded yet (#748):** for a valid epic id with no `.sdlc/state.json` on the Product (the analysis-first route seeds it later), it makes the Product's worktree only, also with `--all`, and says so: seed the epic in that worktree (`yad epic new`, or the analysis step); its code repos' worktrees come once the epic names them. It reads the main checkout's files, so an epic seeded and merged elsewhere is seen once that checkout is pulled; the message says so. `--story`, or `--repo` naming a code repo, is refused for such an epic, making nothing, and so is `EP-foundation`, which the discovery step seeds. `yad worktree remove` takes such a worktree back. `--json` answers `{ epic, story, dryRun, worktrees }`, plus `seeded: false` for an epic not seeded yet; `story` is the id, or `null` without `--story`. `YAD-STATE-010`. |
| `yad worktree list [<epic>] [--json]` | **The yad worktrees of the Product and every registered repo (#115):** epic, story (on a story worktree's line), repo, folder, branch (or detached), files changed, commits on no remote, locked, and a folder that is gone. A registered folder yad runs no git in (#217) is not read: it is named with the reason, and `--json` lists it in `skipped` (`repo`, `path`, `why`). Each `--json` row has `story`: the story id, or `null` for an epic's own worktree. `list <epic>` shows the epic's story worktrees too, so `--story` is refused here, as `--repo` and `--all` are. |
| `yad worktree remove <epic> [--story <story>] [--repo <name>\|--all] [--json]` | **Remove an epic's worktrees (#115).** Refused, **removing nothing**, while any of them holds uncommitted or untracked files, commits on no remote, a lock, a merge or rebase half done, or you are inside it — each reason with its fix. yad's own working files there (`.specify/feature.json`, `.gitmessage`) are named apart, as safe to delete. There is no override; `git worktree remove --force` stays your own choice. `--all` takes every worktree the epic has, also one of a repo its `repos:` no longer names. A registered folder yad runs no git in (#217) is left alone and named with the reason (`skipped` in `--json`); `--repo` naming one is refused. Files git ignores there (an `.env`, build output) go with the folder, as with `git worktree remove`, and are named first. It removes the `node_modules` links first (never what they point at, and put back if git then refuses), then runs plain `git worktree remove`. Then it drops the `.git/info/exclude` lines it added for the links, once no other yad worktree of that repo (an epic's or a story's) still has one; a line you wrote yourself stays. Without `--story` it removes only the epic's own worktrees, never a story's. **`--story <story>`** removes only that story's worktrees, in every code repo that has one (or the one `--repo` names), with the same refusals. It works when the story file is gone (a retired story), so a story's worktree can always be removed with yad; a bad id, a story of another epic, no value and `--all` are refused as for `add`. `--json` answers `{ epic, story, removed, skipped? }`: `story` is the id or `null`, and each `removed` row (`repo`, `path`) has its `story` too. `YAD-STATE-010`. |
| `yad owners [<epic>]` | **List step assignments (E47).** Every owner file of every epic and the Foundation, or of one epic: the step, the person (`(you)` when it is you), since when, who assigned it, and — when it is not live — why (the step is passed, or not on the chain). A file that cannot be read, or one named for a step that cannot be assigned, is listed as a warning, never dropped; `yad doctor` warns `owners:ignored` for those and for a file whose step is not on the epic's chain. An epic that does not exist is refused. `yad next` prints `owner: <name>` under a live step and under its review; the capture hook warns anyone else who edits the step's files, at most once an hour per step. `--json`: `owners` (`epic`, `step`, `path`, `owner`, `name`, `assignedBy`, `date`, `live`, `stepState`, `onChain`, `mine`; or `error`). |
| `yad tidy up [<epic>] [--push]` | Fold a **shipped story's** finished `trust-log`/`build-log` **shards** back into the single folded ledger file, as one `chore(product)` commit — the manual "pack it up" companion to the shard-then-fold storage (like `git gc` for its loose objects). Concurrent Build writers each write their own shard file (so parallel stories of one epic never conflict), and readers union the folded file + loose shards; `tidy up` is the on-demand compaction. A fold reads shards, merges them, then deletes them, so it holds the ledger's exclusive lock for that whole span — a ship written or stamped mid-fold can never be folded away without its change, or deleted without being folded (`YAD-STATE-006` if another writer holds it). Default branch only; `--push` lands it on `origin/<default>`; a **no-op** when nothing is foldable. |
| `yad index [--json]` | **Rebuild the Product index, `.sdlc/index.json` (E19)** — one summary per work item, so a reader opens one file instead of walking `epics/*`. The index is **derived**: it is rebuilt from each item's own `.sdlc/state.json`, `epic.md` and `.sdlc/change.json`, and never edited by hand. It is written **on the default branch only**, with no override, and the command never commits it: commit it with the change it describes. On a **verified** Product it writes nothing, because CI rebuilds the index in the commit that records a merge. `--json` prints the index built live from the files, on any branch, and writes nothing. See [the Product index](#the-product-index-sdlcindexjson). |
| `yad history [list\|show\|search]` | **What the Product has done (E20)**, read live from each work item's own files, on any branch, writing nothing. `list` shows every work item, open and shape-done (its Shape steps closed; Build is not counted), newest first, with `--type`, `--theme`, `--thread`, `--open` or `--done` to narrow it. `show <id>` prints one item's steps with their closing records and the approvals recorded for each review step. `search <text>` finds text in ids, titles, themes, types and repos, and in who closed or merged a step, its PR and its commit. `--json` on all three. See [Work-item history](#work-item-history-yad-history). |
| `yad brain [build\|query\|status\|view]` | **The project brain (E176): one knowledge graph of the code and the work, on this machine.** `build` runs [Graphify](https://github.com/Graphify-Labs/graphify) in each connected code repo (local, no LLM: only the code is parsed), then merges its code graph — files, functions, classes, calls, imports — with the work items: epics, stories, each task and the files it declares, contract surfaces, and ships. It writes `.sdlc/brain/graph.json`, which is never committed. `query <text>` lists the nodes whose name holds the text, each with its neighbours. `status` says whether the brain and each repo's code graph are current. `view` draws it in a browser (E177): a local page on `127.0.0.1` with a one-time key, or with `--html` one file that needs no server. `view --live` (E178) shows an agent working, live: what it reads, searches, edits and runs, against the plan — with `"activity": true` in the Product config. Without Graphify it builds the work items alone. `--json` on all four. See [the project brain](#the-project-brain-yad-brain). |
| `yad repo list` / `yad repo refresh [name]` | List connected repos as **fresh / stale**, or **not cloned** on this machine (E81 — `yad repo clone` fetches it), and re-pack a stale one — staleness is now an explicit human decision, never an automatic skill side-effect. Both judge each entry before git runs, as `yad repo clone` does: a refused entry is named with its reason and git never runs in it. A registered folder inside a checkout with no `.git` of its own (`apps/web` in a monorepo) is present, unless a link inside a repo's tree is on its way or a folder on its way holds an entry named `HEAD` (of any kind, a link to nowhere too): git can take such a folder for a bare repo and read its `config`, whose settings can run a command. `refresh` also skips a checkout reached through a link inside a repo's tree, and one whose `contextPack` or `codeMap` is not a path under `.sdlc/code-context/` in the Product (the pack is written there, and `--push` commits the code-map); `--push` never stages a code-map outside it. An entry that is not an object is named and skipped. `list --json` gives each repo a `state`: `fresh`, `stale`, `no-pack`, `unreadable`, `missing` (not cloned here) or `refused` (with a `reason`), plus a top-level `missing` count. A `.sdlc/repos.json` that does not parse is named and **exits 1** — it is never read as "no repos", and `refresh` never writes an empty list over it. A `refresh` that packed at least one repo ends with one more hand-off line, which names `yad brain build` (`--repo <name>` when one repo was packed): the repo's code moved, and the refresh stamps the registry, which the project brain reads with the code-map, so the brain is behind after it. The name is given only when `yad brain build --repo` takes it (one plain word that no other repo shares in another case). Build it last, after the code-map is written again and published. `refresh --json` holds the same command in `next`, a list of command lines that is empty when nothing was packed. With no repos registered, `list` and a nameless `refresh`, `sync`, `clone` or `features` warn and exit 0; a call that names a repo fails with exit 1, as it does when the name is not registered, and so does an unknown action (#749). |
| `yad repo preview <name> [<pattern>] [--clear]` | **A repo's preview address pattern (#359)**: the address of the live copy a service (Vercel, Netlify, a GitLab review app) deploys for each PR/MR. With no pattern it shows the recorded one; with one it checks it and writes `preview_url` into the repo's entry in `.sdlc/repos.json` (commit it in the Product — a team setting); `--clear` removes it. Placeholders: `{pr}` (the PR/MR number), `{branch}` and `{repo}` (lowercase, every run of other characters one `-` — yad's own slug, which may differ from the one your preview service uses; use `{pr}` when it does). The pattern must be https (or `http://localhost`), with no space, no `<>"'`\\` and no user or password in it; an unknown placeholder or a lone brace is refused and nothing is written. Used twice: `yad open-pr` writes the filled address in the PR/MR body's `**Preview:**` line under `## Testing` (a `{pr}` pattern is filled by editing the body once the PR exists; with no pattern the line says none is recorded and a live design check runs locally only; a pattern that cannot be filled says so, and `open-pr` warns when the recorded pattern cannot be used), and `yad review context` hands it to the review skills as `preview`. `yad doctor` warns `repos:preview` on a recorded pattern it cannot use. `--json`: `{name, preview_url, changed?, problems?}`. With no repos registered, only a show warns and exits 0; every other call (a write, a flag the command refuses, an empty name) fails as it does with repos registered, with `unknown repo` and exit 1 for a name (#749). |
| `yad repo branch <name> [<branch>]` | **A repo's recorded default branch (#738)**: the `default_branch` of its entry in `.sdlc/repos.json`, which `yad open-pr` uses as the base of the repo's task PRs/MRs (before the platform's own default) and `yad repo sync` switches to. With no branch it shows the recorded one. With none recorded it says which branch `yad repo sync` uses (the clone's `origin/HEAD`, else `main`; `--json` adds `used` and `source`) and that `yad open-pr` asks the platform first. A stored value `yad repo sync` would skip (not a branch name) is never shown as the branch: it is warned about, with `invalid: true`. With a branch it writes that one field and nothing else, then lists what is left: commit the file in the Product, `yad repo sync`, and the platform steps that are the person's (make it the default branch and protect it there; set the `YAD_TRUNK` CI variable while the platform's default is another branch; list it under CodeRabbit's `reviews.base_branches` in that case). Refused, writing nothing: an unknown or doubled repo name, a name git does not accept as a branch (or one starting with `-` or `+`, `HEAD`, `@`, or a `refs/` path; `yad repo sync` applies the same test), a `.sdlc` that is a link, `--push` and `--clear`. A branch that the clone's `origin` does not have, as last fetched here, is warned about and written anyway; a repo not cloned here, or with no `origin`, is said to be unchecked. No network call is made. Every `--json` answer carries `{ action, name, previous, default_branch, changed }`, with `null` where there is no value. With no repos registered, only a show warns and exits 0; every other call (a write, a flag the command refuses, an empty name) fails as it does with repos registered, with `unknown repo` and exit 1 for a name (#749). |
| `yad repo clone [name]` | **Clone every registered repo that is missing on this machine** (E81), at its recorded `path` — `yad join`'s clone step, for the repo a teammate registered after you joined. Each entry is judged first, exactly as `join` judges it: a path outside the workspace, through a `.git` folder or through a link is refused; so is a missing `git_url`, one starting with `-`, one that is not a **network address** (`https://`, `http://`, `ssh://`, `git://`, `user@host:path`, or an ssh alias `host:path`, the host in letters, digits, `.`, `_` and `-`, each starting with a letter or digit, and a user or password in those plus `~` and `+` (and `%` for `https://` only) — ssh can put them in a shell command; a control character anywhere — or a line separator or bidi control — typed or `%`-encoded (`%0d`, `%1b`, `%c2%9b`), is refused too — git writes the decoded user and path to your credential helper, where a carriage return can make it hand a saved token to another host (CVE-2024-52006, unguarded before git 2.48.1); an IPv6 host goes in an `ssh://[…]/` URL, as `user@[::1]:path` is refused — a plain path, `file://` or any `<helper>::` URL could name a folder the Product itself commits, shaped as a repo whose config runs a command), and a folder in the way that is not a git repo. The clone also runs with git's file transport off — set by `GIT_ALLOW_PROTOCOL`, which git obeys over any `protocol.*.allow` setting you have — because git reads `name.example:x` as a local folder when one by that name exists. A team whose remotes really live on a disk sets `YAD_ALLOW_LOCAL_REMOTES=1`: then an absolute local path (or `file://` URL, without `%`) naming a folder that EXISTS outside the workspace is cloned too; git is handed that folder as resolved on disk, and only that clone gets the file transport. The same rule holds in `yad join`. **It never runs git in a repo that is already there** and never writes the registry. A repo it could not clone is named and the rest continue; the command then **exits 1** (unlike `join`, cloning is its only job). Works from inside any registered repo (E80). `--json`: `{ cloned, present, failed }`, each a list of `{ name, path, reason? }`. |
| `yad repo features [<repo>] [--max <n>] [--json]` | **The candidate feature boundaries of each connected repo, with their size (EP-foundation-first-epic)** — the starting list a pack epic's stories are shaped from. **Read-only**: it writes nothing, makes no network call (no fetch), and does not read the code map. It reads the files **committed at HEAD** (`git ls-tree`), so a file changed, staged or added but not committed changes nothing, and counts lines from the same commit (text files only). Boundaries are `src/<x>/`, `lib/<x>/`, `packages/<x>/` and `apps/<x>/` when any of those folders exists, otherwise the top-level folders; tests, docs, build output, dependencies, hidden folders and top-level files are left out. Biggest first; past `--max` (default 25, from 1 to 200) the smallest are grouped into one `other` row, last, with `grouped` set. A repo with no local clone, or no commit yet, is a row with `problem`, and the others are still listed (exit 0); an unknown `<repo>` is refused. `behind` is how many commits `origin/<default>` has that HEAD lacks, as last fetched, or `null`. `--json`: `{ ok, repos: [{ repo, head, behind, features: [{ name, paths, files, lines, grouped? }], problem? }] }`. |
| `yad repo pack <name> [--include <globs>] [--logs] [-o <file>\|-]` | Pack one registered repo with Repomix (#213), the way `yad setup` and `refresh` do: `npx repomix@1.18.1` runs from a new empty temp folder that holds only its own `package.json`, with the npm registry named and the repo and the pack given as absolute paths — so a `.npmrc` or a Repomix config (`repomix.config.*`, which can be code) committed to the repo or the Product is never read. The repo's own `.repomixignore` and `.gitignore` are still read: they can only leave files out of the pack. The skills call it instead of starting Repomix with npx inside the repo. The repo is judged first, as `refresh` judges it: a folder that is missing, refused (outside the workspace, bare-shaped), behind a link inside a repo's tree, or whose `contextPack`/`codeMap` is not under `.sdlc/code-context/` is never packed; the message says why and it **exits 1**. With no `-o` it writes the repo's usual pack (`.sdlc/code-context/<name>/pack.md`, the same flags as `refresh`) and nothing else: `syncedHead` is not stamped, so `yad repo list` still shows the repo as stale until `yad repo refresh`; `--include` needs an `-o` there, so a part never replaces the whole-repo pack, and `--logs` changes nothing (that pack always has the git log). `-o <file>` writes the file (named from where yad ran): never inside a `.sdlc` or `.git` folder by any path, never over a link or anything but a plain file, and never through a link (the pack is written beside it under a new name, then renamed over it); on Windows a `%` in the file or the globs is refused (npx runs through a shell there). `-o -` writes the pack to stdout and every other line to stderr, takes no `--json`, and is refused by every other command; Repomix prints no report on stdout, so its secret check is not shown (a flagged file is still left out) — use a file to see it. `--include` is passed to Repomix's `--include` (comma-separated globs); `--logs` adds `--include-logs` (the last 50 commits). Repomix's own report (its secret check: a flagged file is left out) is shown on stderr when the pack goes to a file. `--json` gives `{ name, out, packed }`. |
| `yad repo refresh [name] --push` | After the re-pack (and the AI regenerating the code-map), commit the tracked code-maps + `.sdlc/repos.json` as an audit-trail `chore(product): sync code-context … [skip ci]` commit and push it straight to the Product's **default branch** (`--allow-branch` to override). The branch is checked before the re-pack (#632): on another branch nothing is packed and `.sdlc/repos.json` is not rewritten. The code-context analogue of `yad checkpoint`. When it packed a repo it ends by naming `yad brain build`, after the publish and whatever the publish did (the brain is kept on this machine), and holds it in `next`. |
| `yad risk-map check [repo] [--json]` | Check a code repo's **risk map** (`.sdlc/risk-map`: a risk level per directory, no names — see [The risk map](#the-risk-map-a-level-per-directory)). Warns about a directory no line covers, a line whose directory is gone, a line still `unset` or `guessed`, and a line it cannot read. `repo` is a name from `.sdlc/repos.json` or a path; with none, every connected repo — or the current directory, but only when there is no `repos.json` at all (an empty or unreadable registry is refused, so a map is never written into the Product). **Advisory:** it never sets a failing exit code for a warning. The PR check `checks/risk-map-check.sh` says the same about one change. |
| `yad risk-map draft [repo] [--dry-run]` | Add an `unset` line for every directory the map does not cover, creating the file when there is none. **Never changes a line that is already there.** A directory whose name a line cannot hold (a space, `#`, `*`, `?`, `[` or `\`) is covered by its parent's line instead, or — at the top level — named as not added. A directory whose name holds a control character or an invisible one (an escape, a bidi control) is never written: it is named as not added, cleaned for the terminal (`--json` keeps the raw name). Below the top level, its parent's line is added instead (the deepest parent with a clean name), so the folder is still covered. Refuses a map written for a newer version, and a map that is a link, is too big, or sits under a folder of the repo that is a link — its `.sdlc`, or, for a repo kept inside the Product's folder, the repo's own folder (#214): it is not read, nothing is written through it, it exits 1, and `yad risk-map check` and `yad doctor` name it as `unreadable`. The map is written through a new file and a rename. The levels themselves come from the `yad-connect-repos` skill, which has your AI agent read the code. |
| `yad codeowners check [repo] [--json] [--platform github\|gitlab]` | Warn where a code repo's **CODEOWNERS** file looks stale — see **Is CODEOWNERS stale? (E69)** under [The risk map](#the-risk-map-a-level-per-directory). Facts: a line that matches no file, a second CODEOWNERS file the platform never reads, a GitHub file of 3 MB or more, a line yad cannot read, and (#426) gate files — `checks/` and every CI file — that no line gives an owner, with or without a CODEOWNERS file, printed with the lines to add. Plus one hint: the `@logins` with no commit in the last 90 days that carries their `noreply` address. `repo` works as in `yad risk-map check`. **Advisory:** it never sets a failing exit code for a warning, and it **never writes the file** — there is no `--write`. |
| `yad repo sync [name]` | Switch every connected repo to its **default branch** and fast-forward it from origin (one or all). Dirty repos are skipped, never overwritten; fast-forward only. **Each entry is judged before git runs (E81):** a repo not cloned here is skipped (run `yad repo clone`); a path outside the workspace or through `.git`, a folder with no `.git` (a committed folder shaped like a bare repo would have git read its `config`), and a checkout reached through a link **inside a repo's tree** (a link the Product commits) are skipped with the reason — a link of your own directly in the workspace folder is followed. A registered folder inside another checkout (a monorepo's `apps/web`) is skipped — switching its branch would switch the whole checkout; sync that checkout instead. A recorded `default_branch` must be a valid `refs/heads/<name>` and must not start with `-` or `+` (it is handed to `git fetch`, where `--upload-pack=<command>` runs a command and `+` forces the update); any other name skips the repo. An empty or `null` one falls back to `origin/HEAD`, else `main`. |
| `yad thread [<epic>]` | **Feature threads.** No arg: list every thread. With an epic: show its thread (genesis → changes → defects), the **resolved current-truth** map (which epic owns each artifact now), and any open hotfix debt. `--json` for tooling, where each node carries its work-item `type`, its grouping `theme` and the lifecycle `phase` its current step is in. Read-only. |
| `yad reconcile [check\|refresh\|wire]` | Sweep threads for **drift / orphans / open hotfix debt** and report which thread drifted and why (mirrors `yad docs sync`; advisory — the CI gates block at merge). **Build records (#365, `check` only):** it also reads what merged in each registered repo — on the default branch of its clone (nothing fetched): `Task:` trailers, merge commits naming a task branch, and a full task ID in a commit subject (not a revert); and, when `gh` / `glab` answers, the source branch names of PRs/MRs merged **into the default branch** (a squash merge keeps only the title) — and lists a merged task with no build-log ship (counted), a story whose repos all hold merged work but whose `status:` is not `shipped` (a hint, not counted), and possible matches to check by hand (a story ID in a commit subject, or a short tag such as `feat(s06):`, for a story not yet shipped or recorded; never counted). For a story with no ship in that repo it offers `yad checkpoint --retro-ship …` once, for a story that predates ledger tracking; otherwise it says to record the ship as `yad-engineer-review` does. A retroactive ship covers only the tasks merged up to it. git runs only in a repo `yad repo clone` would accept as present (or the Product itself, for `path: "."`), and never fetches; a folder inside a shared checkout (monorepo) reads only its own folder's non-merge commits (their `Task:` trailers and task IDs in their subjects), never a merge commit's title, and is never asked about on the platform (neither can be told to belong to one folder) — the output notes it; a task seen only in a merge title there is not found. A shallow clone is not read (it says to run `git fetch --unshallow`). A repo, ledger or `repos.json` it cannot read in full — a registry that does not parse, a repo a story names that is not registered, a platform that did not answer, a commit it could not read — says why, and then there is no all-clear. It also lists a merged task whose story no file holds (a typo in a `Task:` trailer), and a story that is not compared: one that names no repo while the Product registers more than one (with one registered repo, that repo is used), or one whose ID two story files claim even after each falls back to its file name. A `default_branch` that is not a plain branch name (`main~1`, `HEAD`) is refused, not read. A platform that lists a full page (100) of merged PRs/MRs is a note, not a gap: local git sees every merge but a squash. Read-only; only SHAs, PR/MR numbers and IDs are printed. `--json` adds `ships: { repos, unreadEpics, uncompared, registry, findings }`. |
| `yad docs [list\|build\|deploy\|sync] [--epic <id>\|--overview]` | **The generated documentation sites** (the per-epic `docs-site/` and the overview `docs/sdlc-site/`). A site made from the doc template follows the viewer's light or dark setting (template 0.0.7, E186); a site made before it reads as stale (`doc shell upgraded`) until the `yad-docs` skill makes it again. `list` shows each site and whether it is stale. `build` runs `npm install` (or `npm ci` when there is a lockfile) and `npm run build` in each site; `deploy` does the same, then points at the Pages CI workflow that publishes on push. `sync` checks which sites are stale (`--check`, the default), rebuilds the stale ones (`--refresh`), or installs the Pages CI workflow (`--wire`); that workflow fails the deploy when any site fails to build, so the last good site stays live instead of a site with a page missing (re-run `--wire` to get this in a Product wired earlier). **A failed build exits 1.** Every site is tried, even after one fails, and the command exits 1 at the end if any failed: a failed `npm install` or `npm run build`, or a site named with `--epic`/`--overview` that was never generated. npm missing from PATH fails `build`, but is only a warning for `deploy` and `sync --refresh`, because the CI workflow builds on push. `list` and the `sync` check only read, so they never fail on a site; a site that was never generated reads as stale there. `--json`: `build`/`deploy` answer `built` (how many sites built) and `sites: [{ site, built, error }]` — `error` says why a site was not built, or is null; `sync` (check or `--refresh`) answers `stale`, `built` and `sites: [{ site, stale, built, error, hint? }]`, where `built` is null when no build was tried and `hint` (what to do) is only on a site the Product's brand could not be put on (E186); `sync --wire` answers `wired`, the workflow file it wrote. `list` answers `target` and `sites` as a list of names — the same key holds names there and rows elsewhere, so read `command` first. A failed build is a refusal whose `error` names the site; a second failure is in `warnings`. A site the brand could not be put on is never the refusal: its row says why (and `warnings` holds the same line). When no build failed in that run, the answer is `ok: false` with no top-level `error`; when one did, the top-level `error` is that build's. Before 4.0 a failed build exited 0. |
| `yad hook ledger-guard` | **Harness-invoked, never typed.** The local half of the `ledger-guard` rule: in verified mode the gate ledger is CI-owned, so an agent that hand-edits `epics/*/.sdlc/state.json` is refused **at the moment of the edit** and told the command that owns the transition (`yad gate open`) — instead of discovering it twenty minutes later in a failed pipeline (#171). Reads a tool-call payload as JSON on **stdin** (or `--path <p>`). Two answer protocols: by default **exit 0 allows, exit 2 denies** with the reason on stderr, which is Claude Code's `PreToolUse` contract; with `--format cursor` the verdict is JSON on **stdout** instead (`{"permission":"allow"}`, or `{"permission":"deny","user_message":…,"agent_message":…}`, both exiting 0), because Cursor's `preToolUse` is a permission hook that treats an empty or off-schema answer as a refusal — the exit protocol there would block every file write. The `.cursor` wiring runs `node hooks/ledger-guard-cursor.mjs`, which speaks it; never wire `hooks/ledger-guard.mjs` into Cursor directly. Same scope as the CI gate, including the new-epic seed exemption (#162); a **no-op** with a local ledger. **Fails open** — no `yad`, no Product, an unreadable config all allow, because the CI gate is the one that fails closed. `YAD_HOOK_DISABLE=1` skips it. Wired by `setup` / `check --fix`; `yad doctor` reports whether it is armed. **`--staged` (E48)** is the git half: it judges the files a commit is about to record instead of a payload (it never reads stdin), and exits 2 with a message naming every refused file, the `git restore --staged` line, the owning command and the way through (`YAD_HOOK_DISABLE=1 git commit …`, which the pull request's check still judges). It allows a merge commit and a commit authored by `yad-gate-sync`, as the CI check does. It is what the `.git/hooks/pre-commit` that `check --fix` installs in each clone runs — see [Branch protection](branch-protection.md#the-local-git-hook-e48). |
| `yad hook agent-guard` | **Harness-invoked, never typed (E158).** Runs before every shell command an AI agent sends (the hook events Claude Code calls `PreToolUse`, on its `Bash` tool, and Cursor calls `beforeShellExecution`) and refuses four kinds: a yad command only the person may run (`gate approve`, `gate comment`, `gate advance`, `gate reopen`, `commit --manual` — the `human-only` class, read from `cli/agent-rules.mjs`); approving or merging a PR/MR on the platform (`gh pr review --approve`, `gh pr merge`, `glab mr approve`, `glab mr merge` or `accept`, and the same through `gh api` or `glab api`: a PUT to `…/pulls/<n>/merge` or `…/merge_requests/<n>/merge`, a POST to `…/merge_requests/<n>/approve`, an approving review, the GraphQL merge and approve calls; a plain read of those paths is let through); skipping the git hooks, which is the door past the ledger guard (`git commit --no-verify` or `-n`, `YAD_HOOK_DISABLE=…`, `git -c core.hooksPath=…` or `git config core.hooksPath <path>`; the person's door is `yad commit --manual`); and a force push (`git push --force`, `-f`, `--force-with-lease`, `--force-if-includes`, `--mirror`, a `+` refspec — a branch name with `+` in front, which forces that branch). The refusal tells the agent to ask the person to run it themselves (`! <command>` in Claude Code). It reads the line as bash and zsh do (#492): it splits on `;`, `&&`, `\|\|`, `\|`, newlines and unquoted `(` `)` (so `<(…)`, `>(…)`, a function and a `case` branch are judged), reads a CR as a character of the word and judges the line again with every CR removed (as Git Bash with `igncr` reads it), reads a redirect (`2>&1`, `>x`, `&>`, `<`) as its own token with its target, so `git push origin main 2>&1 --force` is a force push, and reads the word after `>&` and `<&` as each shell does (#518): bash 3.2 closes the descriptor at an unquoted `-` and passes the rest as a word (`>&--n` and `>& --n` pass `-n`), zsh writes the file any other word names (`>&--n` writes `--n`), and both write the file a word like `1--n` names; zsh's `>!`, `>>!`, `&>!`, `>>|`, `>&|` and `>&!` write a file, reads `$'…'` with its escapes, skips the options after `bash -c`, judges what a part carries (`env -S`, `find -exec`, a `git -c alias.…`, `eval`, a shell fed by a heredoc, a here-string or a piped `echo`), and judges a command word that expands (`$(echo gh)`, `${x:-gh}`, `{gh,}`) as each of `gh`, `glab`, `git` and `yad` (#495), reads the line once for each way a shell can end a `$(…)`, keeping the first reading (#498): as before; as bash 3.2 does, where a `$'…'` inside skips its escapes (`$'\')'` does not end it) and a `#` comment (right after `$(`, a blank or a newline) and backticks inside are skipped; and as zsh does, where `$'…'` and a comment are skipped and a `case … in` pattern's `)` closes nothing (the `case` word may be quoted, escaped, a `$(…)` or a `${…}`, up to 4,096 characters; `esac` counts only where a command starts); and (#516) two readings more, beside those: bash 3.2's, where the text of a heredoc inside a `$(…)` is read as code (a `)` or a quote in it counts, and a heredoc cut short there, or one whose end line never comes, holds the rest of the text, which a `cat` of it prints), and zsh's rarer forms — a `case` word in backticks, a comment, newline or `;` before `in`, the `case x { … }` form (a `}` word ends it anywhere, `echo }` too), and `esac` right after `}`, `esac`, `]]`, `!` or `in`. Each reading reads the whole line, its heredoc text and every `$(…)` inside by its one rule, so the quotes and words after a `$(…)` are the ones that shell sees; a brace list closes where bash closes it (`{x},-n}` is `x} -n` in bash, `-n` being `git commit`'s skip-the-hooks flag) and keeps a `}` inside `$(…)`, backticks or `${…}` as part of the list; and a backslash that double quotes keep (`"\'"`) is kept when `bash -c`, `eval`, or a shell fed by a here-string or a piped `echo` or `printf` reads the text again. Text that reaches a shell is judged too (#498): a process substitution a shell runs as its script or reads as its input (`bash <(…)`, `source <(…)`, `bash < <(…)`, zsh's `=(…)`); a `$(…)` whose printed text the line shows (its `echo`, `printf`, `cat` or heredoc text, or `$(<f)`), read in its place, so `bash -c "$(cat <<'EOF' … EOF)"` is judged on what the heredoc holds; and a file the line writes (`>`, `>>`, `&>`, `>&`, `tee`, or a command in a pipe such as `cat > f`) and later runs as a script, through `source` or `.`, as `./f`, or into a shell through `<`, judged on every text written to it (a write that may not run hides none before it). Text printed with no newline at its end (`echo -n`, `print -n`, a `printf` format with none) is also read run on into what is printed next, through `>>`, a pipe, a group, a process substitution, `cat` of several files and a `$(…)` (#518): `printf 'gh pr ' > f; echo merge 1 >> f; bash f` is a merge. The mark passes through `tee`, `cat`, `< f` and a filter such as `tr`, and a `printf` format and an `echo` text are also read with their escapes made (`printf 'git push --force\n' | bash` is a force push). A line that runs a file it wrote more than 64 different texts to is refused, and so is one where a shell runs text read from such a file, or from files once more than 1,000,000 characters of them were read (counted for each pass over the line). A line whose readings (what its parts print, joined as a shell reads them, and each `$(…)` read for what it prints) build more than 64,000,000 characters in all is refused too. The decision itself runs in a worker thread with a 1 GB memory cap and a 12 s time limit (two of the guard's 5 s budgets, since pre-approval reads the line again); a line that runs it out of memory, past the limit or into an error is refused ("could not be judged"), because a crashed hook would let the command run. This adds about 20 ms to each command. A line is also refused when its process substitutions nest so deep that reading them walks more than 200,000 commands. A command whose `case` words take more than 1,048,576 characters to read (counted for each reading of the line), or with a word whose bash brace reading scans more than 65,536 characters, is refused. It also refuses `$(…)`, backticks or `bash -c` nested more than three levels deep and a line over 1,000,000 characters (too long to judge in a hook's time), reads quotes, joins a line ending in `\`, skips a heredoc's text (a heredoc is text fed to a command between `<<EOF` and an `EOF` line; its end word is every character the shell reads as one word, `EOF#` and `EOF\r` included, and the end line must match it exactly; a `<<` whose end line never comes, such as a shift in `$((1<<2))`, is not one; in a heredoc whose end word is not quoted, `<<EOF` rather than `<<'EOF'` or `<<\EOF`, the shell still runs each `$(…)`, so those are judged) and a `#` comment, skips `env`, `VAR=…`, `sudo`, `nice`, `time`, `timeout <n>`, `xargs`, `stdbuf`, `watch`, `then`, `{` and the like with their options, reads the line a `bash -c` or a package runner's `-c` (a package runner is a tool such as npx that downloads and runs a package's command) (`npx -c '…'`, `npm exec -c`, `pnpm exec -c` or `pnpm dlx -c`) runs and the command inside `$(…)` or backticks (not inside single quotes), finds yad run through a package runner (`npx yadflow`, `npx yad`, `npm exec`, `pnpm`, `yarn`, `yarn run`, `yarn workspace <name>`, `yarn workspaces foreach`, `bun x`, `bun run`), and reads yad's flags anywhere (`yad --dir ../product gate approve …`). A `--help` run is let through. So `cd x && npx yadflow gate approve …` is caught, and `echo "yad gate approve"` or a heredoc that writes that line into a file is not. One script, `hooks/agent-guard.mjs`, answers in the protocol the payload names: exit 2 for Claude Code, a JSON verdict for Cursor. Wired on every Product (`hooks/agent-guard.mjs`) and every connected code repo cloned here (`checks/agent-guard.mjs`, with the entries in that repo's own `.claude/settings.json` and `.cursor/hooks.json`; E158b), in both ledger modes, by setup and `check --fix`. **Fails open** (no payload, no `yad`, `YAD_HOOK_DISABLE=1`), but **fails closed** when judging a line fails (out of memory, out of time, an error). **What reaches a shell as printed text (#532):** the guard also follows what each command prints, as the shell prints it, to every place a shell then runs it: a pipe into `bash` or `zsh`, a file later run with `bash f` or `source f`, `bash <(…)`, `bash < <(…)` and zsh's `zsh =(…)`. It follows the output of `{ …; }`, `( … )`, `if … fi`, `for`/`while`/`until … done` and `case … esac`, of a shell or `eval` that prints into a file, and of a `$(…)` inside another. It reads `printf` as it fills its format (`%s`, `%b`, `%c`, numbers, widths, `%.2s`), the escapes each command makes (`\x67` and `\147` are `g`; `echo` in zsh always makes them, in bash only with `-e`), zsh's `print` with its options, `\c` (which ends the output), and the filters `tr` (delete or replace, `tr -d '\n'`) and `head -c`, which can drop a newline. So `{ printf '%s ' gh pr; echo merge 5; } | bash` is a merge. A file keeps every text a line may have written to it, since a later write may not run, and a shell that runs the file by name (`bash f`, `source f`, `bash < f`) is judged on each text. A line that writes more than 64 different texts to one file and then reads that file with `cat`, `<` or `$(<…)`, even only to print it, is refused. So is a line with process substitutions nested more than 16 deep. This reading has its own text budget and the shared 5 s time limit, and a line past either is refused. **A speed bump, not proof:** a command inside a script or an alias is not seen, a value known only when the line runs (a variable set earlier, a file the line did not write) is not judged (#498), other filters are not followed (`sed`, `awk`, `xargs`, `paste`, `cut`; their output is read as empty), nor a here-string fed to a `( … )` (`( cat ) <<< '…' > f`), nor an escape in a word that also holds a `$(…)` (`printf "\x67h pr $(echo merge) 5\n"`), nor a block that holds bash's `for x in y; { …; }` form (the blocks around it are then not followed: `case x in x) for j in 1; { :; }; printf 'gh pr '; echo merge 5;; esac > f`), nor `cp`; a file's texts read through `cat`, `tee` or `$(…)` are joined, so an open quote in one may hide the next (`cat f \| bash`, `eval "$(cat f)"`); a redirect after two or more process substitutions on one command (`cat <(…) <(…) > f`) is not followed, nor `tr`, `head` or `tee` reading a `< <(…)`, a `cd` between writing a file and running it is not followed either (the file is judged as the same one), the words after a process substitution are not read (`bash < <(echo gh pr merge 5) build.sh` is refused, although bash runs `build.sh`), it runs only in a session opened at the Product folder or a connected code repo, and Codex has no hooks; the platform and CI are what prove an approval. **It also pre-approves reads (E167, #353).** Under Claude Code, a line it can see only reads gets a `PreToolUse` "allow" (JSON on stdout), so it runs with no permission prompt. Claude Code's own allow rules cannot do this safely, because they match only the start of a command: `Bash(gh api:*)` would also pass `gh api -X DELETE …`. A read is: a `gh api` / `glab api` GET of a REST path (no `-X` other than GET, no fields, no `--input`, `--hostname` or `--cache`, no URL, only an `Accept` header), never `graphql`, and no path part naming a secret, secure file, token, variable, key, hook, e-mail, trigger, integration, service, credential, Terraform state, schedule, CI log, trace or artifact, admin settings (`application`), or `user`, with or without a `.json`-style suffix; `git log`, `status`, `diff`, `show`, `rev-parse`, `ls-files` or `blame` (no git option before them, and no `--output`, `--ext-diff`, `--textconv`, `--no-index`, `--contents`, `--show-signature` or a shortening of one, since git accepts `--conten` for `--contents`; git still runs what its own, uncommitted config names, such as an external diff, a textconv driver or fsmonitor, and `git status` may refresh `.git/index`); `jq` with its filter on the line (never `-f`; no `env`, `$ENV`, `import` or `include`); `head`, `tail`, `wc`, `grep` (not `-R`, which follows links), `cut`, `uniq`, `tr`, `cat`; a read-only yad command of the allow list; and a read gate in `checks/` (spec-link, contract-check, commit-message, lineage-check, epic-open, reconcile-debt-check, risk-map-check, verified-commits, ledger-guard, member-check) while its file is byte for byte the copy this yadflow ships. Every file named must be inside the project, links too, and the folder the command runs in must be inside it. **Every** part of the line must be one of these; anything the shell expands first (a `$` outside single quotes, so no `"$GH_TOKEN"`; unquoted, any character outside letters, digits and `_ . / : @ % + , ~ = -` (so `HEAD^` is written `'HEAD^'`: zsh's `extendedglob` makes `^` a glob), so no glob, brace list, `(…)` — zsh's `file(e:cmd:)` runs a command — no `#`, and no word starting with `~` or `=`; only a space, a tab or a newline separates words, as the shell reads them; a brace around one plain word, as in `repos/{owner}/{repo}` or `@{u}`, is kept), a `$(…)`, backticks, `bash -c`, an env or other prefix, a program named by path (`./gh`), a redirect other than to `/dev/null` or a file descriptor, or anything else gets no answer, which is the prompt as before. So a miss, or a hook that fails, costs a prompt, never a write. It reads the line as bash and zsh do with their default options (not PowerShell, and not Git Bash with `igncr`): an option the person turned on in their own shell (zsh's `extendedglob` makes `~` part of a glob), or an alias such as `cat` meaning another program, is theirs, as git's own config is. A team's own `deny` and `ask` rules still win over the hook. `YAD_NO_PREAPPROVE=1` keeps the refusals and turns pre-approval off. Setup prints the list, and `yad guide --json` gives it to agents as `preapproved`. Cursor's answer is unchanged. |
| `npx yadflow --version` | Print the installed CLI version. |

Flags: `--dir <path>` targets a project other than the cwd; `--force` re-copies unchanged files (or
bypasses the commit atomic guard) — it never reaches a `modified` managed file; `--overwrite-local`
replaces those (see below). Commit flags: `--type`, `-m/--message`, `--task` (a
`<story>-T<NN>` id, the story an `EP-<slug>-S<n>` with a lowercase slug — an explicit value is
validated against the spec-link gate and `yad commit` fails locally if it is malformed), `--ai
<claude\|copilot\|cursor\|coderabbit\|none>`, `--contract-change`, `--body <text>` (a body above the
trailers; `yad ship` refuses it), `--manual --reason <why>` (always
together; the reason is one line, and one that starts with `-` is written `--reason=-…`; `yad ship`
refuses both), `--dry-run`. `open-pr` flags:
`--repo`, `--risk <low\|medium\|high>`, `--contract-change`, `--base <branch>` (override the resolved
base — only pass it deliberately; a non-default base loses the AI first pass), `--platform`,
`--title`, `--via auto` (open on the standing approval, after the checks). `ship` takes the union of the `commit`
and `open-pr` flags, except `--body`, `--manual`, `--reason` and `--via`, which it refuses (it runs `open-pr` only if the commit lands).

### `--json` on every command (E1)

`--json` is a flag on **every** command except `yad hook`. It turns the command's answer into one
JSON object on stdout (standard output), which a script, a CI job or an app can read. This is the
engine's machine door (rule 8: `--json` and, later, MCP — nothing else).

**One envelope.** Every answer, from every command, is one object with the same five keys around the
command's own keys:

```jsonc
{
  "jsonVersion": 2,            // the number of THIS format — see "What moves the number" below
  "version": "4.0.0",          // the yadflow package that answered
  "command": "gate status",    // the command as typed, with its action (`history show`, `skill list`)
  "ok": true,                  // true exactly when the exit code is 0
  // …the command's own keys, at the top level (`epic`, `gates`, `actions`, …)
  "warnings": []               // every warning the run printed, as plain text
}
```

A **refusal** (the command would not, or could not, do what was asked) has `"ok": false` and always
carries three more keys, so a reader never checks whether one exists:

```jsonc
{ "jsonVersion": 2, "version": "4.0.0", "command": "unskip", "ok": false,
  "error": "ui-design is not skipped",   // what went wrong, in one line
  "code": "YAD-STATE-004",               // the error code (see Troubleshooting), or null
  "hint": "nothing to un-skip",          // what to do next, or null
  "warnings": [] }
```

`"ok": false` **without** `error` is an answer, not a refusal: the command ran and its answer is "no"
— `yad doctor` found a failing check, `yad next --check` found the step blocked. The exit code is 1
in both cases, exactly as without `--json`.

**A refusal still says what was done.** When a command did part of its work before it failed, the
refusal carries that too. `yad ship` whose push failed answers `"ok": false` with the push error **and**
`"committed": true`; `yad checkpoint --push` and `yad tidy up --push` do the same. Read `error` for what
went wrong and the other keys for what already happened.

**The rules every command keeps:**

| Rule | What it means |
|---|---|
| One object on stdout | Under `--json`, stdout holds the answer and nothing else. Every other line — progress, `✓`/`!` lines, a subprocess's output (`npm run build`) — goes to **stderr** (standard error). Parse stdout; show stderr to a person if you like. |
| Same exit codes | `--json` changes the rendering only. A command exits 0 or 1 exactly as it does without the flag — with one exception that is older than E1: `yad index --json` is a read and never writes, so it answers (exit 0) on a branch where `yad index`, which writes the file, refuses (exit 1). |
| A failure is still an object | A flag with no value, an unknown command, a thrown error, a refusal — each is one refusal object. An empty stdout never happens. |
| No prompts | A `--json` run never asks a question. A command that would have to ask is refused with `YAD-CLI-001`. `yad setup`, `new`, `init` and `join` have a flag for every question (E159) and are refused **before anything is written**, with `questions` listing what is still unanswered; `SDLC_NONINTERACTIVE=1` takes every default instead. `yad member add --json` never starts a platform login: not logged in, it is refused with a `person` step naming the login command. |
| Never posts for you | `yad report --json` prints the scrubbed payload (`title`, `body`, `labels`, `kind`, `confirm`, the prefilled `url`, `related` open issues) and never files an issue. Only `--post --confirm <value>` posts, and only that exact text (E158). |
| Always-JSON bundles | `yad gate review`, `yad gate walkthrough`, `yad review context` / `chat` / `cards` / `walkthrough` answer in this envelope with or without the flag — a skill parses them. |
| `yad hook` takes no `--json` | Its stdout is already the protocol Claude Code and Cursor read. `yad hook … --json` is refused. |

**What moves the number.** `jsonVersion` is the contract's own number, starting at 1. **Adding** a key
keeps the number, so a reader must ignore keys it does not know. **Renaming or removing** a key, or
changing what a key means, bumps it — and that is a breaking change of yadflow itself. `version` is
the package and moves every release; the state-file `schemaVersion` describes files on disk and
appears in an answer only where the answer IS a file (`yad index --json`).

**What moved in E1 (a breaking change).** Before E1 each command chose its own shape. If a script read
one of these, update it:

| Command | Before | Now |
|---|---|---|
| `yad next`, `yad doctor`, `yad migrate` | `version` first, no `jsonVersion` | the envelope; a refusal gains `code` and `hint` |
| `yad history` | `schemaVersion` (the file shape) | `jsonVersion`; no `schemaVersion` |
| `yad index` | `schemaVersion` first | the envelope around the file's own keys, `schemaVersion` kept among them |
| `yad thread`, `yad gate review` / `walkthrough`, `yad review context` / `walkthrough` | a bare object, no `ok` | the envelope; a bundle's error is a refusal object on stdout (it was a text line) |
| `yad dial`, `yad kill`, `yad mode`, `yad skill list`, `yad epic new`, `yad foundation`, `yad risk-map`, `yad codeowners` | `ok` without `jsonVersion`; some refusals without `hint` | the envelope |
| `yad foundation status` | `warnings` only when there was one | `warnings` always present |
| `yad docs build` / `deploy` / `sync --refresh` | a failed npm install or build exited 0 and answered `ok: true` — `{ action, built }` for build/deploy, `{ action, sync, stale }` for sync | exit 1 and a refusal naming the site; `sites` says what happened to each site (a change of the plain exit code too) |
| `yad usage --json` | the bare report model | the envelope around the model, plus `out`. `--format json` is a report FORMAT and still prints (or writes) the bare model |
| every other command | no `--json` | the envelope around what the command did |

<!-- hub-keep:start moved-names -->
**What moved in `jsonVersion` 2 (E124, a breaking change).** `hub` became Product (E30, E122, E123),
and the last `--json` names that still said `hub` were renamed with it. If a script matched one of
these values, match the new one:

| Command | Key | Before | Now |
|---|---|---|---|
| `yad doctor` | `checks[].id` | `hub`, `hub-git-url`, `ci-tags:hub` | `product`, `product-git-url`, `ci-tags:product` |
| `yad open-pr` | `baseSource` | `hub` (the base came from the Product's `default_branch`) | `product` |
| `yad open-pr` | `stage` | `hub-shape`, `hub-tooling` | `product-shape`, `product-tooling` |
| `yad check`, `yad update` | `items[].scope` | `hub` (an item in the Product itself) | `product` |
| `yad update` | `commits[].label` | `hub` (the commit in the Product itself) | `product` |
| `yad history show` | a top-level key (renamed) | `hubWhy` | `productConfigWhy` (why the Product's settings could not be read) |

One key was **added** beside them, so it does not move the number: `product` (`true` or `false`) on each
`items[]` entry and `commits[]` entry of `yad check` / `yad update`, and on each `ci-tags:*` and `ci-node:*` check of
`yad doctor`. It says whether the item, commit or check is the Product's own. Read it rather than
comparing `scope`, `label` or the id with `product`: a connected code repo may itself be named `product`,
and then those say the same thing for both.

Printed text moved with it, which the number does not track: `yad doctor`'s `hub: github` line reads
`product: github`, `yad open-pr` prints `(from product)`, and the audit commits that `yad checkpoint`,
`yad tidy up` and `yad repo refresh --push` write start `chore(product):` (older commits keep
`chore(hub):`). The list of every hand change, with a before and after, is in
[docs/migrations/hub-to-product.md](migrations/hub-to-product.md).
<!-- hub-keep:end -->

What each command adds is the facts it prints: `yad gate status` a `gates` list (each review step's
state, approvals, people counted, the rule and its shortfall); `yad gate sync` the `gates` it read and
whether it wrote; `yad skip` / `defer` / `unblock` the step as the file now holds it (a skip or unskip that opened a
request on a verified Product: the step as the base holds it, `changed: false`, and `request: { kind, branch, commit,
url, opened }`); `yad commit` the
message, files and commit; `yad check` the `counts` and every managed `items` row; and so on. Read the
keys from one real answer — every key a command sets is always present, as `null`, `false` or `[]`
when there is nothing.

### `yad next --json` (the driver, machine-readable)

`yad next` renders coloured English, which is the wrong shape for the agents and CI jobs that drive
this workflow. `--json` emits the action object the router already computed. One envelope covers
every route, so a caller never branches on the output shape:

```jsonc
// Every answer is inside the E1 envelope (above); `…` stands for jsonVersion, version, command, and
// `warnings` closes each one.

// yad next --json  /  yad next <epic> --json
{ …, "ok": true, "actions": [ /* one per epic, the Foundation (EP-foundation) included */ ] }

// yad next <epic> --check <step> --json      (exit 1 when the step is blocked, as in prose)
{ …, "ok": false, "check": { "epic": "EP-x", "step": "architecture-review", "ok": false, "reason": "…" } }

// the project has no `yad setup` yet
{ …, "ok": true, "setUp": false, "actions": [] }

// bad epic id, or an epic with no state.json — a refusal
{ …, "ok": false, "error": "invalid epic id: …", "code": null, "hint": null }
```

Each action carries `epicId`, `kind`
(`new|author|review-open|review-sync|build|blocked|foundation-done|discovery-done|backfill-pending|backfill-done`), `step`,
`status`, `artifact`, `skill`, `command`, `pr`, `parallel`, `builds` (the per-story/per-repo lanes)
`why`, and `lineageKind` — the work-item type (`feature|change|defect|hotfix|chore`). That key keeps
its older name on purpose: the golden compatibility test deep-equals this output, and a deep-equal
breaks on an added key as hard as on a renamed one.

`skill` is the **first** skill that runs the step, and it is always a single name. A step bound to
several ([below](#choosing-the-skill-for-a-step)) carries a `skills` array beside it holding the whole
chain in order. That key appears **only** when there is more than one, for the deep-equal reason
above — a project that binds nothing emits exactly the JSON it always did. For the same reason the grouping `theme` is **not**
here: `yad next` prints it for a person to read, and a machine reads it from `yad thread --json`.
`--all` is implied — the array always carries every epic. Exit codes are
identical to the prose path, and the prose path itself is unchanged.

### `yad guide --json` (the agent's step brief)

`yad guide` is for an AI coding agent that runs yadflow for a person (E157). The facts come from the
lifecycle default (`cli/lifecycle/defaults/2.json`, which gives each phase, step and gate a
`description`, each step a `driver`, and each gate `advance: "human"`), the action from the same
resolver `yad next` uses, and the rules from `cli/agent-rules.mjs`.

```jsonc
{ …, "ok": true, "guideVersion": 1,
  "situation": { "stage": "no-product|product-elsewhere|ready|choose-epic|broken|unknown-epic|in-epic",
                 "product": "<path from here>", "platform": "github|gitlab|null",
                 "ledger": "verified|local", "solo": false,
                 "here": { /* as yad status */ } },
  "step": { "epic": "EP-x", "id": "ui-design", "name": "UI design", "phase": "design", "part": "Shape",
            "actionKind": "author", "brief": "Design the screens and flows, …",
            "mandatory": false,
            "skip": { "command": "yad skip EP-x ui-design --reason \"<why>\"", "decidedBy": "human" },
            "driver": "pair", "status": "in_progress", "artifact": "ui-design.md", "why": "…",
            "skills": { "bound": ["yad-ui"], "recommended": [{ "step": "ui-design", "skill": "…", "why": "…", "bind": "yad skill bind …", "bound": false, "installed": true, "decidedBy": "human" }] },
            "tools": [{ "id": "…", "name": "…", "role": "…", "fallback": "…" }],
            "parallel": { … }, "reopened": [ … ], "debt": [ … ], "lanes": [ … ] },  // only when there are some
  // at no-product only: "questions": [{ "id": "platform", "text": "…", "choices": ["github", "gitlab", "none"],
  //                                     "default": "none", "flag": "--platform <github|gitlab|none>" }],
  "agent":  [{ "run": "yad next EP-x --check ui-design", "class": "read", "ask": "never", "why": "…" },
             { "skill": "yad-ui", "class": "local-write", "ask": "never", "why": "…" }],
  "person": [{ "act": "approve-merge|answer|choose|unblock", "why": "…", "steps": ["…"],
               "commands": ["…"], "verify": "yad gate sync EP-x epic.md" }],
  "then": "…",
  "rules": [{ "id": "…", "text": "…" }], "humanOnly": [ … ], "never": [ … ] }
```

- **`stage`**: `no-product` (there is none here: `person` says how to start one, and `questions` lists what the
  command this folder calls for will ask — `setup` in a Product folder not set up yet or inside one git repo,
  `init` beside git repos, `new <name>` anywhere else — each `{id, text, choices, default, flag}`, so the agent
  asks the person in chat and runs `npx -y yadflow@4 <command> --json` with the flags (E159); with no Product folder at
  all, `situation` holds only `stage` and `product: null`), `product-elsewhere` (no Product here, but one is a `cd` away: `product`
  names it, never start a second one), `ready` (a Product with no open epic: the first epic, the
  Foundation offered as optional, and on a brownfield Product `yad-backfill` first), `choose-epic`
  (several are open: `epics` lists them and the person picks), `broken` (an epic's ledger does not load:
  `problems` lists it, the agent runs `yad doctor`, never a new epic, and `epics` lists the healthy ones),
  `unknown-epic` (the epic named has no ledger: a refusal, `ok: false` with `error`, `code`, `hint` and the
  open `epics`, exit 1), `in-epic`.
- **`skills.recommended`**: the recommendation catalogue's picks for the step, each with the `step` it is
  for, `bound` — `true` when the step's binding chain (on the epic's own route) already runs it, the same
  test `yad skill recommend` makes — and `installed` — `true` or `false` from the same detection `yad skill
  recommend` uses (`yad detect`), `null` when it could not read the skill folders. Offer only a pick with
  `installed: true` and `bound: false`. In Build the step
  is the loop itself (`ready-for-build`), so the picks are those of the step each open lane is on (not
  shipped, not skipped), each step once, in lane order. A step with no pick lists none, and nothing is
  detected for it (#242).
- An agent entry may carry `optional: true` (the Foundation). `mandatory` is `null` for the Foundation,
  which is optional for the Product.
- **`skip`** is `null` when the step cannot be skipped. On a verified Product whose epic ledger CI already
  owns (it is on the default branch), the command is offered with a `note`: `yad skip` pushes a
  `skip/<epic>/<step>` branch and opens a PR/MR, and CI marks the step skipped when it merges. When origin
  cannot be read, the `note` says that if the epic's first review has merged, `yad skip` opens such a PR/MR
  instead of writing the ledger; and when the epic is not on origin as last fetched, the note says to run
  `git fetch origin` first. A blocked step's `yad unblock` keeps the older caution: there it is refused.
- **Re-opened work** (`reopened`): a step re-opened behind finished work (E41) is given to the agent too,
  and a re-opened review brings the person's approval steps with it; a re-opened blocked step is handled
  as a blocked step (below).
- **Words read from the ledger** (an artifact, a story, a repo) go into a command only when they are a
  plain path or id; anything else is printed as a placeholder such as `<artifact>`.
- **`class`** says what the agent may do with a command, and **`ask`** whether it asks first:

  | Class | Ask | What it means |
  |---|---|---|
  | `read`, `local-write` | `never` | Reads, or writes files in this clone only. |
  | `open-pr` | `never` | Pushes the agent's own branch, or opens, updates or comments on a review, member or update PR/MR (`gate open`, `gate sync`, `member add`, `update --open-pr`). It says what it did. |
  | `task-pr` | `per-dial` | Opens a task's PR/MR (`yad open-pr`, `yad ship`): asked first unless `yad dial open-pr` is `auto` (#356). |
  | `default-push` | `each-time` | Pushes straight to the default branch (`--push`, including `check --fix --push`). |
  | `public-post` | `each-time` | Posts to a public place (`yad report --post`; a plain `yad report` is a read: it previews, and its prompt to post needs a terminal, so an agent's run never posts). |
  | `findings-post` | `never` | Files a scan's findings on the repo's own tracker (`yad scan file`). Filing is the point of the scan, so it does not ask. |
  | `human-only` | `person-runs` | `yad gate approve`, `advance`, `comment`, `reopen` and `yad commit --manual`: only the person. |
  | `on-request` | `only-when-asked` | `yad dial … --to`, `mode solo\|team`, `kill`, `unkill`, `skip`, `unskip`, `defer`, `undefer`, `unblock`; `yad member remove … --reason` (someone else's file); `yad setup`, `new` and `init` (they choose the mode and route; a run with no answers takes solo): run with the person's answers to the questions `yad guide` lists (E159); `yad skill bind`/`unbind` and `yad toolbox add`/`remove` (team-wide settings); `--force` on `commit`, `ship`, `assign` and `unassign`; `--overwrite-local` on `check` and `update`; `--allow-branch`; `--ai` on `commit` and `ship`; and what records only the person's word: `yad build trust --uid` (the verdict they gave), `yad build ship --merge-commit … --approver …` and `yad checkpoint --retro-ship`. |
  | `ci-only`, `internal`, `removed` | `not-by-agent` | CI's, the harness's, or gone. |

  When a command line's flags reach two classes, the stricter one wins, and a push to the default branch or
  a public post is always asked about, even when the person asked for the command. When a flag also needs the person
  to have asked (`--overwrite-local` with `--push`, say), the agent entry carries `onRequest: true` beside
  the push's class.
  A command named without its action is classed as its default action (`yad member` is `yad member list`).
  A command the rules do not know has `class: null` and `ask: each-time`.

- **A review gate's approval is the person's.** With a platform, the agent pushes its own review branch
  (`review/<epic>/<artifact>`; `yad gate open` never pushes it) and opens the review PR/MR once
  (`review-open`), and `person` says to approve and merge it, with `verify: yad gate sync`. On a verified
  Product the PR/MR is recorded only at the merge, so the review stays `review-open` until then and the
  hand-off comes with it. With no platform, `yad gate open` only marks the review open here, and `person`
  gives `yad gate approve … --by` and `yad gate advance` to run as themselves (in Claude Code, typed with a
  leading `!`; in solo mode only `yad gate advance`).
- **A blocked step** is cleared with `yad unblock` only when the person asks. On a verified Product it
  cannot be cleared once the epic's ledger is on the default branch (read from origin, as `yad unblock`
  reads it), and the guide says so.
- **`upkeep`**: when `situation.install` says a repo's managed files were written by an older yadflow, every
  answer carries `upkeep`. The versions are read as committed (`HEAD`): the Product's `.sdlc/cli-version.json`
  and each connected repo's `.sdlc/managed.json`, compared by semver (pre-releases label by label); a repo
  with no managed ledger has never had its checks wired, which `yad update` never does, so it is not counted.
  The guide decides nothing else. With a platform, the agent runs `yad update --open-pr --json` without
  asking, and shows the person every `commits[]` row that has a `hint` (held back, refused, or left half
  done), with its `reason`,
  waits, and runs it again; the person merges each PR/MR. Here `verify` is that same run, on purpose: the
  run, not the guide, says what is left. With no platform, the person runs `yad update`
  and shares it their way. When local setup steps are waiting for this machine, `upkeep` also holds
  `localSetup: { pending, ask, changed, error, recordError }` (step ids), and its `agent` list ends with
  `yad local-setup list --json`, after the update. The guide runs no check that starts gh or glab (it runs
  before every step), so the login step counts as waiting until this machine records it. `null` when nothing
  is behind and nothing is waiting.
- **`then`** says what comes next. When a person step has a `verify` command, the agent waits, then runs
  it: it never goes on from the person's word alone.

### The Plannotator Inbox: the `inbox` field

[Plannotator](https://github.com/backnotprop/plannotator) keeps an **Inbox** on the person's machine: a local
window where agents leave messages and the person answers when they can. When a Product uses it, five commands
add an `inbox` block to their `--json` answer. yad only **shapes** the messages. The agent posts them with its
own Inbox tool (the `inbox` agent rule, and the yad-guide skill's "Posting to the Inbox"). yad never runs
Plannotator, and never reads or writes its files.

**When it appears.** Only under `--json`, and only when both hold:
- the Product chose Plannotator (`yad toolbox add plannotator`, in `.sdlc/toolbox.json`), and
- it is found on this machine (see [the toolbox](#the-toolbox)). All five commands look from the top of the
  checkout or Product they ran in, as `yad toolbox list` does, so a code repo's own plugin or Inbox server counts
  wherever in that repo you run them.

Found is not enough to post: the program alone counts as found, but the Inbox tool comes from Plannotator's
plugin or its `plannotator-inbox` server, so the agent posts only when its session has that tool.

Otherwise the answer has no `inbox` key and is byte-for-byte what it was. The printed (not `--json`) output
never changes. A refused halt, a review PR that could not be opened, or a PR that could not be read adds none.

| Command | When it adds `inbox` | Its messages |
|---|---|---|
| `yad guide [<epic>] --json` | the guide has person steps (`person[]` is not empty) | one `hand-off` per `person[]` entry, in order |
| `yad build step <story> --repo <r> <step> blocked --reason <text> --json` | the halt was recorded | one `halt`. The reason's first line is the "Why"; the lines after it are the output block (the last 60, with `(trimmed)` when cut) |
| `yad gate open <epic> <artifact> --json` | the review PR/MR was opened | one `review`, with the PR/MR's link |
| `yad open-pr --json`, on the Product from a `review/EP-<slug>/<base>` branch | the review PR/MR was opened | the same `review` as `yad gate open` gives for that branch, with the same `key` |
| `yad review nudge --repo <r> --pr <n> --json` | the PR/MR was read | one `review`, with the PR/MR's link |

The block is `{ "tool": "plannotator", "messages": [ … ] }`. Each message has:

| Field | Meaning |
|---|---|
| `key` | a stable id, one pattern per kind: `hand-off:<epic>:<step>:<act>`, `halt:<story>:<step>:<repo>:<task>`, `review:<epic>:<base>:gate` (`gate open`, `open-pr`) or `review:<repo>:<pr>:nudge`. A missing part is `-`. `<task>` is the task being walked, for `implement` and `checks` only (the `--task` given, else the one the lane's step holds; with neither, `-`). `<base>` is the part of the review branch after `review/EP-<slug>/`, such as `architecture` or `stories-S01`, so each story's review has its own key. The agent posts a changed message as a replacement for the one with the same key, and after a context reset searches for the key before posting again |
| `kind` | `hand-off` (a step only the person can do), `halt` (a Build step stopped) or `review` (a review is ready) |
| `thread` | the thread to post into: `yad <epic>` (a hand-off, a gate review), `yad <story>` (a halt), `yad <repo>` (a nudge); `yad` when none is known |
| `title` | one line, at most 120 characters |
| `body` | Markdown, at most 4,000 characters: the why, the steps, each command in its own code block, the command that confirms it, or the halt's output |
| `links` | a review: the PR/MR's URL when the platform gave it; a hand-off: any `https` link in its steps or commands; a halt: none |
| `notice` | on `hand-off` and `review`, exactly: "Replying here does not approve or record anything in yadflow. Type the command." It is also the body's last paragraph, in italics |
| `question` | on `halt` only: `{ "prompt": "What should happen next?", "options": ["fix", "skip", "stop"] }` |

**A reply records nothing.** An answer in the Inbox never approves, comments, advances a gate or moves a Build
step. The agent still confirms every act by reading (its `verify` command), and a halted step moves only when
the person says the halt is resolved. yad cannot skip a single Build step, so on a `skip` answer the agent says
so and offers `fix` or `stop`.

**Privacy.**
- Every text field goes through yad's secret filter. A line that holds a known token (`ghp_…`, `AKIA…`) or names
  a secret with a value (`DB_PASSWORD=…`, `--token …`) is replaced whole with `[redacted line]`; any other run of
  40 or more key-like characters is replaced with `[redacted]`. Still, never put a secret in a message.
- yad itself sends nothing anywhere: it only prints the block. Plannotator keeps the Inbox's messages on this
  machine, in `~/.plannotator/inbox/` (as of v0.29.3).
- Set `PLANNOTATOR_SHARE=disabled`: a Plannotator share link sends the page to Plannotator's own host.

## The PR-driven review gate

The Shape gate now rides the **PR/MR you open per step** (`yad gate open`). Reviewers approve and
comment on the platform; `yad gate sync` maps that state into the file ledger (`approvals.json`,
`comments.json`, `reviews/*.md`) — which stays the source of truth — and the step **auto-advances on
merge** once three things hold: the approval rules are satisfied, every comment thread is resolved, and
the review PR/MR is merged.
The merge click is the human approval act, so Shape steps still never advance on their own. Approvals are
**revoked when the reviewed artifact actually changes** (re-hash), giving reviewers a fresh pass. The
frontmatter `status:` line is not part of that hash: the gate flips it to `approved` at merge and Build
flips a story to `in-build`, and neither is an edit ([shape 9](migrations/shape-9.md)). Nor is the genesis
lineage header `yad-change` adds to an older feature epic before a change threads off it — exactly `kind: feature`,
`type: feature` and `thread: <its own id>` on an epic with no `parent:` — since it states what yad already assumes
(#499); any other value is an edit. With no
Product platform / no `gh`/`glab`, the gate degrades to local with no error.

**One approval rule, and no roles.** yadflow keeps no list of people (the roster was removed in E62):
anyone with access to the repo can approve, and each approval is recorded under the approver's platform
login. A step asks for `base + risk step` **distinct approvers**. The base is 1 — one human approval from
someone other than the author. yadflow does not compare the two: GitHub never lets you approve your own
PR, and GitLab stops it only when the project's approval settings say so. The risk
step comes from the step's own risk tags — `contract` +2, `auth`/`payments` +1, nothing +0, the highest
tag and never the sum. So an ordinary step asks for 1 approver and the architecture+contract gate asks for 3.

**Only the base holds the gate.** The base is always enforced, and for now it is the only part that is. A gate passes with one approver, and the rest of the
count is reported as a shortfall.

**The capacity cap (E72).** The engine caps the count at the number of **active people less one**, and
never below 1. It computes, prints and records the capped count, but does **not enforce** it yet. The
`− 1` is one seat left for the author — a seat, not a check: yadflow does not know who the author is, and
the platform decides whether they may approve.

| Active people | Contract gate: capped ask (full count 3) |
|---|---|
| 0–1 | 1 (never below 1) |
| 2 | 1 (one seat is left for the author) |
| 3 | 2 |
| 4 or more | 3 |

**Why the cap is not enforced yet.** The count of people reads high in the normal case. A commit is
counted by its git name, an approval by its platform login, and yadflow never joins the two without
exact evidence — so a two-person team can read as four. At four the cap lowers nothing, and an enforced
contract gate would ask three approvals of a team with one person who is not the author: a gate it could
never pass. Enforcing the capped count, with a way out for a gate that cannot be met, is roadmap row
E108, which is parked. Until then the count is advice only.

**When a gate may not pass (E73).** `yad gate status` and `yad gate sync` print a warning line under a
team review gate that has not passed yet, when the count of people suggests the gate may not pass. It is a
**warning only**: it never holds a gate, never changes whether the gate passed, and writes nothing. There
are two kinds of line:

- `! may not be met: …` is about **today's rule**: the one approval that is always required (the base) may
  have nobody but the author to give it.
- `! if the risk step were enforced: …` is a **what-if**. Today only the base is enforced, so the gate can
  still pass, and the line ends by saying that nothing beyond the one enforced approval is needed today.
  It says what would happen if a later yadflow change enforced the extra approvals that risk tags add
  (the risk step). "The approvals asked" means the count after the cap. The cap limits the count to the
  active people less one, and never below 1.

Every line talks about **the people counted**, and says "may" or "if", because the count can be wrong both
ways. It is too low when a reviewer has not committed or approved inside the counting window (the same
window as the `active people:` line), because nothing in that window records them. It is too high when
one person commits with a work email (recorded as a name) and approves on GitHub (recorded as a login):
yadflow never joins a name and a login without proof, so that person counts twice.

| Kind | When it prints | Example line (a 90-day window) |
|---|---|---|
| Today | 0 or 1 active person counted, and no approval in the window | ``! may not be met: only 1 active person counted and no approval in the last 90 days, so if nobody but the author can approve, this gate cannot pass. Someone who has not committed or approved in the last 90 days is not counted. Another person's approval settles it, or use the recorded way out, `yad mode solo --reason` `` |
| Today | Exactly 2 people counted, one not matched to a platform login and one login, and no approval in the window. Example: one developer who commits with a work email and also through GitHub's web editor, which records the login | ``! may not be met: 1 of the 2 people counted is not matched to a platform login and may be the same person as the one login, and there is no approval in the last 90 days, so the team may be one person. Then, if nobody but the author can approve, this gate cannot pass. Another person's approval settles it, or use the recorded way out, `yad mode solo --reason` `` |
| What-if | The cap lowered the count, and the approvals do not show more people than were counted | `! if the risk step were enforced: with no cap, the full count of 3 is more than 2 active people can give (one seat is left for the author), so if nobody else joins, this gate could not pass. Nothing beyond the one enforced approval is needed today` |
| What-if | Some people are not matched to a platform login and at least one is a login, and the smallest possible team could not give the approvals asked | `! if the risk step were enforced: 2 of the 4 people counted are not matched to a platform login, and up to 2 of them may be the same people as the logins, so the team may be as small as 2. That leaves room for 1 of the 3 approvals asked, so if the team is that small, this gate could not pass. Nothing beyond the one enforced approval is needed today` |

A what-if line is not printed when a today line is. When the cap lowered the count, the last line says
"approvals asked after the cap", because the full-count line above it quotes the number before the cap.

"Not matched to a platform login" means yadflow knows the person only by a name: a git author name, or an
approval record that carries no login (an older hand-written one, or an engineer-review record, even when
it holds a login, because nothing in it proves that). Each such name may be a second row for one of the
logins, so the smallest possible team is the larger of the two groups: the logins, or the names. It is
never fewer people than the approvals prove.

**An approval is evidence.** Any approval in the counting window shows that approvals can be given, so no
today line prints. It also raises the smallest team a what-if line assumes: at least the approvals on this
step plus one (the author), and at least two people once anyone has approved anything. That assumes
authors cannot approve their own work: always true on GitHub, true on GitLab only when its settings say
so, and never checked on a Product with no platform. Where it is not true, the smallest team is guessed
too high, so a what-if line may stay quiet when it should speak; it never raises a false alarm because of
this.

A Product with no platform (every record is a name) gets no name line, because there is no login to
compare against. Two spellings of one name (`bo` and `Bo Chen`) still count as two people; no line can
see that yet.

No line prints in solo mode, under a step that passed, under a waived step (inherited from a parent epic,
skipped, or deferred), or when the people could not be counted. A line about the whole Product prints
once per command, under the first step it applies to.

Run `yad gate status` yourself while the review is still open: reviewers can still approve then, and a
merged review PR cannot take approvals. Do not wait for CI to show it. The wired Product workflow runs only
for merged review PRs (at the merge, and in a scheduled sweep of merged PRs), and it usually cannot count
people, because the connected repos are not on disk there.

**When the people cannot be counted, no cap is computed or shown**, and the base holds as always.
Product CI is usually this case: it checks out only the product repo, so on a Product with connected
repos the repos are not on disk.

When a **team** gate passes on its counted approvals while the cap lowered its ask, the step's closing
record gets `capped: { needed, to, active }`, beside `waived`. It records what the gate asked, not what
held it. It is not written in solo mode, where nothing was counted, nor on a step that passed by its
skip or inherited shortcut, where nothing was asked. The full rules are in
`skills/yad-epic/references/state-schema.md` (Closing records). `yad gate status` prints it as
`count capped from 3 to 1 (2 active people)`.

Four surfaces print the count with its cap: `yad gate sync`, `yad gate status` (the same sum after
the distinct-people count), the generated review-PR body and `yad open-pr`. `checks/risk-route.sh` and
`checks/product-route.sh` print it without the cap, because they cannot count people. `yad gate sync` and `yad gate
status` share one suffix; the review-PR body and `yad open-pr` word the cap their own way. The shared
suffix names a cap only when it lowered the ask, and always says what holds: `— capped to 1: 2 active
people, less one seat for the author — base enforced, risk step advisory` (at 1 active person:
`— capped to 1: 1 active person (never below 1) — base enforced, risk step advisory`; at 0 it reads
`0 active people (never below 1)`), or just
`— base enforced, risk step advisory`. For example
`yad gate sync` prints `1 approved; count: 3 approvers = base 1 + contract risk 2 — capped to 1: 2 active
people, less one seat for the author — base enforced, risk step advisory`, and the review-PR body says
`Approvals needed: 1 (enforced) · full count 3 approvers = base 1 + contract risk 2, capped to 1 for 2
active people when this PR was opened (the risk step is advisory)`. `yad gate review --json`
carries the rule as an object under `step.gateRule`, and the cap under `step.cap` — an object
`{ active, limit, to, capped }`, where `to` is the count asked for after the cap and `capped` is true
when the cap lowered it. The whole `step.cap` field is `null` when the people were not counted.

**How many people are there to ask?** The engine counts that live, and prints it beside the ask
(`active people: 4 in the last 90 days — caps each gate's count at 3 approvers (one seat is left for the author); reported, only the base is enforced`). "Active" means committed or approved — read from the approval
and ship records, plus git authorship in the product repo and every connected code repo. The window
scales with how fast the team merges: the span of the last 20 merged pull requests, bounded to between
30 and 180 days, and the wide end when there are fewer than 20. Nothing is stored; it is counted fresh
every time.

If any source cannot be read — a code repo that is not on this machine, a shallow clone, a clone that is
behind, a file that does not parse, a date that does not parse — the answer is **`NOT COUNTED`**, never a
number, and the line ends `— no cap can be shown, and only the base holds each gate`. That is deliberate. A
small count lowers the number of approvals a gate asks for, so an unreadable input must never look like a
small team. The line names the first source that failed and
says how many others did.

Running `yad open-pr` from inside a code repo also reads `not counted`: the count is a fact about the
product and everything connected to it, and a code repo on its own cannot see that.

On a Shape gate the cap is **reported** (above). On the Build half — a code repo's task PR —
`yad open-pr` shows the count capped by the active people when run from the Product, and it stays reported even once the Shape cap is enforced: the
platform's branch protection holds a Build merge. `checks/risk-map-check.sh` and `checks/risk-route.sh`
cannot cap at all, because a code repo's CI has no product to count people from. `risk-route.sh` says so in
its output; `risk-map-check.sh` says so in its header comment.

Review PRs request no reviewers — ask them on the PR itself. A record's `by` (who wrote a skip, a
deferral or a closing record) is the login `gh api user` / `glab api user` reports, else your git
`user.name`; set `YAD_PLATFORM_LOGIN=0` to skip the lookup (for example offline). `YAD_PLATFORM_READ=0`
does the same for `yad doctor`'s read of each repo's branch protection, and for its read of where each code
repo's CI gets `YAD_PRODUCT_TOKEN`.

**`YAD_PRODUCT_TOKEN` (#345).** `yad doctor`'s `product-token` section asks, for each connected code repo
(when the Product names its `git_url`; a repo checked out here counts only when it carries
`.sdlc/product-link.json` on disk or on its default branch, and the Product's own repo never does), whether its CI gets the token `checks/product-checkout.sh` clones
the Product with: an Actions secret or an organisation secret shared with the repo on GitHub; a CI/CD
variable on the project or one of its groups on GitLab. It reads **names only** — GitLab's variables API
also answers with each value, and yad drops it at the call. It warns when the token is missing, when a
GitLab variable is **protected** or limited to one environment (merge-request pipelines on feature
branches never get it), and when it is set on a GitLab **group**, naming the other registered repos in
that group, since every project there gets a token that can read the Product (a user's own namespace is
not a group; instance-level variables are not read). A read that fails is "not known", with the reason —
never "missing". On a GitLab Product it also warns about the Product's own project access tokens that can clone
it and expire within 30 days, or expired in the last 30 (revoking a replaced one clears its line; an expired one's line stops 30 days after the expiry); which one a variable holds is never known here. The token's own expiry is read where the token is: in CI,
`product-checkout.sh` makes one API call with it and warns 30 days ahead. A missing token on a PR or MR
that is not from a fork is a `WARNING` (and a GitHub annotation), not a note — still not a failure.

**Solo mode.** A lone developer can't approve their own PR on GitHub, so an approval requirement would
deadlock them. Opt in (`yad setup --solo`, recorded as `solo: true` in `.sdlc/product.json`) and the gate
**waives the approval requirement only** — the review PR/MR and its merge stay, so CI still runs on the
PR and the **merge** advances the step. Net: the gate passes on *merged + all threads resolved*. It's a
documented, reversible relaxation; `yad doctor` warns if the platform still requires an approval — in
classic branch protection, a GitHub ruleset or a GitLab approval rule. On GitHub that blocks the solo
dev's own merge unless they may bypass the rule, which yad does not read; on GitLab it may block it,
through a project setting yad does not read either (see [the `protection` section](#the-protection-section--does-the-platform-require-an-approval-e70)). Switch it later with `yad mode solo --reason "<why>"` or
`yad mode team`, which records who, when and why; each gate that passes in solo mode records
`waived: "solo"` on its closing record.

**When solo mode may be wrong (E74).** In solo mode, four commands count the active people (the same count
as the `active people:` line) and suggest team mode when the count shows more than one person may work on
the Product: `yad mode` with no argument, `yad gate status` (under the `active people:` line), `yad next`
(the project view, first) and `yad doctor` (the check `mode:suggest-team`, a warning). It is a
**suggestion only**: nothing is switched and nothing is written. Only a person switches, with
`yad mode team`. Team mode reads no new count, so it costs nothing new. In solo mode, `yad mode`,
`yad next` and `yad doctor` now read the git history of every connected repo once per run
(`yad gate status` already did, in both modes).

It suggests **team mode only, never solo mode.** Switching to solo mode removes every approval, and the
count of people is wrong in both directions, so a wrong "go solo" would weaken the gates without anyone
noticing. The E73 line `! may not be met: …` already names `yad mode solo --reason` under a team gate.

"The count disagrees with the mode" is the whole trigger. Nothing is stored, so the line repeats on every
run until someone switches or the evidence leaves the counting window. Either of these is evidence:

| Evidence | Why it counts | Example line (a 90-day window) |
|---|---|---|
| The smallest possible team is 2 or more. That is the larger of two groups: the platform logins, and the names not matched to a login (the same rule as E73's what-if line) | One developer who commits with a work email and through GitHub's web editor is 1 login and 1 name, so the smallest team is 1, and nothing prints. A team whose commits all use work emails is names only | ``! solo mode is on, but 3 different names not matched to a platform login committed or approved in the last 90 days, so more than one person may work on this Product. If so, `yad mode team` makes each review gate ask for approvals, which solo mode waives`` |
| Someone **with a platform login** approved a review in the window, and more than one person is counted | On GitHub an author cannot approve their own work, so such an approval shows a second person. An approval with no login (a hand-written one on a local ledger, or an engineer-review record) proves nothing here, because an author can approve their own work on a local ledger; it still counts as a name in the row above | ``! solo mode is on, but someone approved a review in the last 90 days, so more than one person may work on this Product. If so, `yad mode team` makes each review gate ask for approvals, which solo mode waives`` |

A person whose every record is dated after today (a mistyped year, for example) is left out of this
suggestion, and an approval dated only after today is not proof of a second person, so the line can
stop. Both still count for the `active people:` line.

When the count is unknown (a connected repo is not on disk, for example), nothing is suggested.
`yad mode` says so, with the reason: `the people could not be counted (<why>), so no switch to team mode
is suggested`. `yad doctor` says the same as a **warning**, with a hint to fix what could not be read.
`yad gate status` does not repeat it, because its `active people: NOT COUNTED` line already says it, and
`yad next` stays quiet about it. `yad mode --json` carries the same answer as `suggest`
(`{ known, line }`, or `null` in team mode).

**Known limits.** The line says "may", because each of these reads as more than one person when it is
not, or no longer is:

- one person with two platform accounts;
- one person whose git name has two spellings (`ada` and `Ada Lovelace`);
- a robot that commits under a plain name with no `[bot]` at the end (for example `semantic-release-bot`,
  or `github-actions` set by hand in a workflow), which counts as a name;
- a workflow that approves PRs automatically: GitHub reports a bot's login without `[bot]`, so its
  approval reads as a second person;
- on GitLab, an author who approves their own MR, where the project's approval settings allow it;
- someone who committed to a connected repo but cannot approve Product reviews;
- someone who left but is still inside the counting window (up to 180 days on a young Product);
- on a local ledger, one person's own approval recorded under a different name from their commits (it
  reads as a second name).

The other way round, a second person who has neither committed nor approved inside the window is not seen.

**Merge-time sync (verified ledger).** A **verified** ledger is one CI owns: people never commit the
gate files by hand. On such a Product, `yad check --fix` installs `.github/workflows/yad-gate-sync.yml`
(or, on GitLab, the `.gitlab/ci/yad-gate-sync.yml` fragment plus a pipeline schedule you create once;
on a Product that uses Git LFS, the GitLab job downloads a pinned `git-lfs` before it checks out, because
the runner's LFS hooks fail without it — #327). The GitLab job also downloads pinned `glab` and `jq`.
Every download is checked against a SHA-256 hash (a fingerprint of the file's exact bytes) written in
the fragment and copied from the release's own checksum file. A file that does not match stops the job
before the file is installed, because the job holds `SDLC_GATE_TOKEN`, which can push the default branch (#431).
It runs `yad gate ci --merged` in the Product's own CI at **two moments only**:

| When | What runs |
|---|---|
| A review PR/MR is **merged** | `yad gate ci --branch <head> --pr <n> --merged` on the default branch: it re-reads the approvals from the platform, advances the step and flips the artifact's `status:`, then commits only the ledger there |
| A `skip/EP-*` or `unskip/EP-*` request PR/MR is **merged** | the same command: it checks with the platform that the PR/MR is merged, on that branch, into the default branch, and the newest request for the step, then marks the step skipped (or puts it back) and commits only the ledger |
| Every **15 minutes** (the schedule) | The same advance for any recently merged review that is not yet `done`, and the same apply for any recently merged request — the safety net for a merge run that failed |
| **By hand**, on GitHub: Actions → yad-gate-sync → Run workflow | The same as the schedule, always in full (it never skips on the fingerprint). GitHub often starts a scheduled run hours late, so use it when a merge run failed and a merged review is still not recorded |

Nothing runs while the review is open: an approval or a change request writes nothing. The platform
PR/MR holds the review state until the merge. So no manual `yad gate sync` is needed; on a verified
ledger it is **advisory** (it reads, never writes), and the way to recover a stuck gate by hand is
`yad gate ci --branch <review-branch> --pr <n> --merged` on the default branch. With a **local**
ledger, `yad gate sync` is the command that pulls the PR state in and advances the step. CI never
approves and never merges; the human keeps the merge click. GitLab note: a squash or fast-forward merge
can drop the review branch's name from the merge commit, so the scheduled sweep is what picks it up —
details in `skills/yad-product-bridge/references/bridge.md`.
Concurrency caveat: the wired jobs serialize runs repo-wide — a `concurrency` group on GitHub, the
equivalent `resource_group` on GitLab — and every run re-reads the full platform state, so two merges
close together lose nothing. Outside that group — a manual `yad gate ci` racing CI — two
simultaneous runs serialize their *commits* via the rebase retry but each works from the state it
read at start, so the rarer of two simultaneous advancements can be lost; the next merge or scheduled
sweep re-syncs and converges.

## What `setup` walks you through (a guided, branching interview)

Setup opens with a short **profile interview** — *solo or team (how many)? greenfield or brownfield?
monorepo or separate repos?* — and the answers (recorded in `.sdlc/product.json` as `solo` + `profile`)
branch the rest so you only answer what your situation needs. Each step prints inline guidance (what it
does / why / what to enter / what skipping means), and the step count adapts.

0. **Profile** — the three questions above, plus "configure optional tools now?". Pre-answer for
   CI/scripts with `--solo`/`--team <n>`, `--greenfield`/`--brownfield`, `--monorepo`/`--separate`, `--tools`,
   and `--ide-targets <a,b>` for step 2's directories (an unsupported name fails before anything is written).
1. **Preflight** — confirm the Product is a git repo (offers `git init`); check `git`/`node`/`npx`.
2. **Install the module** — copy the `yad-*` skills into the agent skill dirs you pick, and copy the
   module config to `.sdlc/config.yaml`. The prompt names the agents that read each directory:

   | Directory | Agents that read it |
   | --- | --- |
   | `.claude/` | Claude Code (Cursor also reads it) |
   | `.agents/` | Codex CLI, Gemini CLI, Cursor, GitHub Copilot |
   | `.cursor/` | Cursor |
   | `.gemini/` | Gemini CLI |
   | `.zencoder/` | Zencoder |
   | `.opencode/` | opencode — flat `commands/<skill>.md`, not skill folders |

   A project with none of them is offered `.claude,.agents`, which covers every agent listed. A
   project that already has an INSTALL in one of them — a `skills/` folder, or an armed hook entry —
   is offered that one; a `.cursor/` holding only Cursor rules is not an install. `--ide-targets`
   overrides all of it. A project whose stamp
   (`.sdlc/cli-version.json`) is missing or unreadable falls back to `.claude` alone — a recovery
   restores the minimum, it does not enrol you in a newer default.
3. **Product platform** — detect GitHub/GitLab from the remote → `.sdlc/product.json`. No people are
   collected: anyone with access approves on the platform. Solo reviews by merging their own PR. A
   re-run on a Product with no solo/team mode recorded asks with **team** as the default (unless a recorded
   `profile.team_size` of 1 says solo) — solo waives
   every approval, so it is never what a scripted re-run falls into. (`yad roster` was removed; typing
   it prints where the people model went.)
4. **Optional tools** — design (Figma/pencil/openpencil), testing (Playwright/cypress/pytest/maestro), learning (DeepTutor).
   Configure now, or **defer with one prompt** → all recorded as `none` (connect later with the
   `yad-connect-*` skills; the MCPs/CLIs are confirmed there).
5. **Connect code repos** — register repos into `.sdlc/repos.json`. **Monorepo** connects one repo;
   **greenfield** skips the Repomix pack (run `yad repo refresh` once it has code).
6. **Wire each repo** — CI gates and PR/MR template, recording each written file's sha in that repo's
   `.sdlc/managed.json` so a later `update` can tell a stale copy from one you edited
   ([managed files](#managed-files-what-yad-owns-and-what-you-edited)).
7. **AI review** — optionally write `.coderabbit.yaml`.
8. **Toolbox** — list the external tools this Product uses (the core tools, the connectors chosen in
   step 4, and the team's `.sdlc/toolbox.json`) that are not ready on this machine, each with its install
   command and what yadflow does without it ([the toolbox](#the-toolbox)). It **offers and never
   installs by itself**: no program is run, no file is written, and a missing tool never fails setup (E85).
   The AI-only steps at the end name each tool your agent can connect, after one yes per tool, with
   `yad toolbox connect <id>` (E165).
9. **Done** — stamp `.sdlc/cli-version.json` and print a **profile-tailored next step** (brownfield →
   `yad-backfill` first; everyone → `yad next` and your first epic via `yad-epic`).

The deterministic file work runs automatically; the AI-only steps are handed to the Claude Code skills
with a printed next-action. Re-run `… check --fix` any time the workflow updates — it never re-asks for
input you already gave; re-running `setup` carries your profile forward.

**Maintainers:** the source of every skill and of the module config stays in `skills/`. After you change
one, re-run `… check --fix` to copy it into the IDE folders and `.sdlc/config.yaml`. The old
`skills/sdlc/install.sh` script, which the install step was ported from, was removed in E3.

> **The publish is automated; the decision is not.** Merging to `main` publishes nothing. When a person
> fast-forwards the `release` branch to `main`, [semantic-release](https://semantic-release.gitbook.io/)
> computes the version from the [Conventional Commits](../CONTRIBUTING.md), publishes to npm with build
> provenance (tokenless OIDC), ships the `CHANGELOG.md` in the tarball, and cuts a GitHub release. No
> manual `npm publish`. See [`RELEASING.md`](../RELEASING.md).

## Which AI agents are supported

An **agent skill** is a folder holding a `SKILL.md` file — instructions the agent loads when the task
matches. `SKILL.md` is now a format several agents read, and `.agents/skills/` is the directory
several of them agreed to look in. So one install can serve more than one agent.

`yad setup` asks which directories to install into. Pick by the agent you use:

| Directory | Agents that read it |
| --- | --- |
| `.claude/` | Claude Code. Cursor also reads it for compatibility. |
| `.agents/` | Codex CLI, Gemini CLI, Cursor, GitHub Copilot |
| `.cursor/` | Cursor — its own directory. Not needed if you install `.agents/`. |
| `.gemini/` | Gemini CLI — its own directory. Not needed if you install `.agents/`. |
| `.zencoder/` | Zencoder |
| `.opencode/` | opencode — installed as flat `commands/<skill>.md` files, not folders |

A fresh setup offers **`.claude,.agents`**, which together cover every agent in the table. A project that already
has an INSTALL in one of them — a `skills/` folder, or an armed hook entry — is offered that one
instead; a `.cursor/` holding only Cursor rules is not an install, and is offered the default. Checked against each agent's
own documentation on 2026-09-16; `yad doctor` prints the same table's verdict for your project.

## Managed files: what `yad` owns, and what you edited

`setup` / `check --fix` / `update` write a fixed set of **managed files** into the Product and every
connected repo — the `checks/*.sh` gate scripts, the CI workflow/fragment, the PR/MR template, and the
agent hook scripts on the Product:

| Hook script | What it does | When it is installed |
|---|---|---|
| `hooks/ledger-guard.mjs` | the agent guardrail: refuses an agent's edit to the CI-owned ledger | a verified Product |
| `hooks/ledger-guard-cursor.mjs` | the same guard, answering in the JSON form Cursor reads | a verified Product that installs into `.cursor/` |
| `hooks/yad-capture.mjs` | the post-edit capture: runs `yad capture --hook` after an agent edits a file (E43) | both ledger modes, unless the Product config says `"capture": false` |
| `hooks/agent-guard.mjs` | the agent guard: runs `yad hook agent-guard` before an agent's shell command (E158) | every Product, in both ledger modes |

They are yad's to rewrite, which is how a version upgrade lands new gate logic everywhere at once.

One more file is installed but never committed: on a verified Product, `.git/hooks/pre-commit` in **this
clone** (E48), which runs `hooks/ledger-guard.mjs --staged` so a person's hand commit to the CI-owned
ledger is refused on their machine. Git does not copy hooks, so each clone gets its own from `check --fix`,
and `yad doctor` warns while it is missing. yad knows its copy by a marker line: a `pre-commit` without it,
or a `core.hooksPath` a tool such as husky set, is never written — `check` and `doctor` print the one line
to add instead. An out-of-date copy of yad's is saved beside itself (`.yad-orig`) before it is rewritten.
With a local ledger, `check --fix` removes the copy yad wrote, and only an unedited one.

Four wired files are deliberately **not** managed in that sense: `.claude/settings.json`,
`.cursor/hooks.json` (the file Cursor reads its hooks from), `AGENTS.md` and `CLAUDE.md` belong to your
team. yad owns only its own part inside them:

| File | yad's part |
|---|---|
| `.claude/settings.json` | a `PreToolUse` entry that runs `hooks/ledger-guard.mjs` (verified Product only), a `PreToolUse` entry on `Bash` that runs `hooks/agent-guard.mjs` (E158; in a connected code repo's own `.claude/settings.json`, `checks/agent-guard.mjs` and the read-only list, E158b), a `PostToolUse` entry that runs `hooks/yad-capture.mjs --format claude`, and the read-only yad commands in `permissions.allow` (E158: `Bash(yad <command>:*)` for each command that reads whatever its flags; taken out again when `.claude` leaves the IDE targets and yad's whole list is still there, or one by one when a later yadflow stops pre-approving one; a single line of yad's that you typed yourself is kept) |
| `.cursor/hooks.json` | a `preToolUse` entry that runs `hooks/ledger-guard-cursor.mjs` (verified Product only), a `beforeShellExecution` entry that runs `hooks/agent-guard.mjs` (E158; in a connected code repo's own `.cursor/hooks.json`, `checks/agent-guard.mjs`, E158b), and an `afterFileEdit` entry that runs `hooks/yad-capture.mjs`; yad also adds `"version": 1` when the file has no `version` key |
| `AGENTS.md`, `CLAUDE.md` | the lines between `<!-- yadflow:begin …-->` and `<!-- yadflow:end -->` (E158): the rules for AI agents, and in `CLAUDE.md` the `@AGENTS.md` line that loads them. Your text around them is kept byte for byte. Markers yad cannot trust (one without the other, two of either, or a line starting `<!-- yadflow:begin` in your own text, such as an example in a code block) leave the file untouched and are reported; delete both lines to have the block added again |

Each entry is merged additively and claimed only by an **exact** command match (the
current spelling or a documented past one), so re-running never duplicates it, nothing else in the
file is touched, and a hook of your own that merely names a similar path is never hijacked. A
`settings.json` that does not parse is reported `modified` and **never** rewritten — not even by
`--overwrite-local`, which has no shipped template to restore here; fix the JSON and re-run. It is
also never staged by `--push`: every other path in that allowlist is a file yad wrote in full.
(The same holds for `.cursor/hooks.json`.)

The catch (#164): "the file differs from the shipped template" cannot, on its own, tell a **stale**
copy (rewrite it) from one your team deliberately **customized** (ask first). So every write records
the sha256 of what it wrote in that repo's `.sdlc/managed.json`, and the next run compares:

| On disk | Reported | What `--fix` / `update` does |
|---------|----------|------------------------------|
| = the shipped template | `ok` | nothing |
| ≠ template, = the sha we recorded | `outdated` | rewrites it silently — it is provably our stale copy |
| ≠ template, ≠ the sha we recorded | **`modified`** | **nothing.** Names the file and moves on |
| ≠ template, no record at all | `outdated` | rewrites it, but saves `<file>.yad-orig` first |

A `modified` file is reported on **every** check until you resolve it — that visible drift is the
point, and it is the honest cost of keeping a local edit to a managed file. To resolve it:

- **keep the edit** — leave it; the update never touches it. Better: move the knowledge into a file
  yad does not manage (an ADR under `docs/`) so an upgrade cannot strand it;
- **take the shipped version** — `yad update --overwrite-local`, which replaces every `modified` file
  after writing your version next to it as `<file>.yad-orig` (review it, then delete it).

`.sdlc/managed.json` is committed, so the record travels with the repo instead of living in one
clone. The last row is the migration path for an install made before this record existed: nothing is
proven there, so the routine upgrade still lands but never discards content it cannot account for.
A record that exists but cannot be read as one (corrupt JSON, a bad merge resolution) is an **error**,
never a silent reset — restore it from git, or delete it to start over from that last row.

> **Not yet supported:** marking a customization as *accepted* so it stops being reported (an
> opt-out list of managed paths you own). Until then, `modified` is a permanent, deliberate nag.

## Working together: capture, claims, owners and fold

These four commands are how a team shares draft work without stepping on each other. Capture runs
by itself; the rest are commands you (or a skill) run. Claims and owners are **advice, not locks**.

### Background capture

`yad capture` saves your work in progress without touching your checkout (E43). It takes every changed
file under `epics/` and `foundation/` — except the ledger (any `.sdlc/` folder and `reviews/`; the four
files a person or a skill writes there, `contract-lock.json`, `change.json`, `design-links.json` and
`test-links.json`, are included) — and commits it onto
a private branch per epic, `yad/wip/<your git name>/<epic>`. It uses git's low-level commands in a
throwaway index, so your branch, your staged changes and your files stay exactly as they were, and no
git hook runs.

| What | How |
| --- | --- |
| When | After every agent edit, by a hook yad wires in both ledger modes: Claude Code `PostToolUse` in `.claude/settings.json`, Cursor `afterFileEdit` in `.cursor/hooks.json`. Any other agent or editor: run `yad capture` yourself. Each capture takes every changed artifact, so your own editor's edits ride along |
| Push | A capture commits at once, locally. The hook pushes your capture branches (and fetches everyone else's, for claims) in the background at most once every 5 minutes, with no password prompt and a short timeout, so an edit never waits on the network. `yad capture` by hand pushes straight away. With no remote, or offline, the captures stay local and nothing fails |
| CI | yadflow's own push workflow skips `yad/wip/**`. `yad doctor` names any of **your** workflows a push to `yad/wip/*` would start (no branch filter, `branches: ["**"]`, or a `branches-ignore` that does not name it), so you can add `branches-ignore: ["yad/wip/**"]` |
| Off | `"capture": false` in the Product config (`yad check --fix` then removes the hook), or `YAD_CAPTURE=0` for one shell |

The capture commits are unsigned on purpose — a signing prompt inside a hook would hang the agent — and
each carries `Yad-Epic`, `Yad-Base` and `Yad-Branch` lines. They are drafts: the commit your history
keeps is the fold, below. The push is never forced: if you capture the same epic on two machines, the second push is refused rather than overwriting the first, and a `yad capture` you run by hand says so and names the branch (delete one copy with `git branch -D` to continue the other) — the hook's background push cannot report it. **To remove a capture branch for good** — say a secret was captured — delete it on origin first, then on every machine that has it run `git branch -D yad/wip/<you>/<epic>` **and** `git branch -dr origin/yad/wip/<you>/<epic>` (the second deletes that machine's saved copy of origin's branch; it says so if there is none): a machine that still holds either one rebuilds the branch and pushes it back. On a fresh clone, a capture continues the branch already on origin. Two people with the same git name share branches. The people count that caps review gates
(E71) does not count capture commits.

### Who else is editing a file (claims)

`yad claims` lists who else is editing which artifact right now (E46). It is **advice, not a lock**:
nothing stops anyone, because with no server a real lock is impossible. There is nothing to record by
hand — a claim is read from the capture branches: someone's `yad/wip/<name>/<epic>` branch holds a
saved change to that file that is not on the default branch yet.

| What | How |
| --- | --- |
| A claim | A file of the epic that differs between the capture branch's last save and the commit that save was built on — the person's own edits, never what a pull brought in |
| Ends | 4 hours after that branch's last save, or at once when the file on the default branch matches the saved one (the work was merged) |
| `yad claims [<epic>]` | Fetches everyone's capture branches first (short timeout, no prompts), then lists each claim: file, person, last save. `--no-fetch` reads what is already here; `--json` too |
| At edit time | When an edit changes a file someone else has a claim on, the capture hook says so. Under Claude Code the agent reads it (and you see it); under Cursor it is a line on stderr. It never blocks, never waits on the network, and names the same person and file at most once an hour |
| Fresh enough | The hook's background push (at most every 5 minutes) also fetches everyone's capture branches in the background |

**Limits.** Someone with capture off, or offline, is invisible. A claim can be up to about 5 minutes
late. Two people with the same git name share capture branches, so they never see each other. Times
are the saver's own clock, shown in UTC.

### Who owns a step (assign)

`yad assign` gives one authoring step to one person (E47) — for example "Bob writes the
architecture". It is stronger advice than a claim, because it is decided in advance, but it is still
**advice, not a lock**: it never blocks an edit, never holds a review gate and never stops a fold.

| What | How |
| --- | --- |
| `yad assign <epic> <step> [--to <name>]` | Assigns the step to you, or to the person whose **git name** you give (the name they commit with). Only authoring steps that write an artifact (`epic`, `architecture`, `stories`, …); review steps are not assigned, because the platform and the gate count decide who approves. If someone else already owns the step it is refused and names them; `--force` replaces them |
| `yad unassign <epic> <step>` | Removes the assignment. Your own freely; someone else's needs `--force` |
| `yad owners [<epic>]` | Lists every assignment, whether it is live, and any owner file that cannot be read. `--json` too |
| Where it is kept | One small file per step: `epics/<epic>/.sdlc/owners/<step>.json` (`foundation/.sdlc/owners/` for the Foundation). It is not a ledger file, so you can write it in both ledger modes. `yad assign` does not commit it, and `yad fold` never takes it (an assignment is not authoring): commit it on its own — on a `verified` Product, in a PR of its own (the Product checks let a PR that changes only owner files through, since E47; run `yad update` so your copies of the checks and of the product-checks workflow have that rule; `yad doctor` warns `owners:rename-blind` if a hand-edited workflow was kept) — so the team sees it when they pull. It is captured to your `yad/wip/…` branch like any artifact, but it is not counted as a claim |
| Live | While the step's work is open: the step is not finished, or its review has not passed yet. After that the file stays as a record; re-opening the step makes it live again. There is no time limit |
| Shown | `yad next` prints `owner: <name>` under the step (and under its review) while it is live |
| At edit time | When your edit changes a file of a step someone else owns, the capture hook says so — to the agent under Claude Code, on stderr under Cursor — at most once an hour per step. One note carries both this and any claim warning |

**Limits.** The name is the git name, made branch-safe the way capture branch names are — so it matches
the capture hook without asking GitHub or GitLab. Two people with the same git name look like one owner.
A git name with no Latin letters is branch-safe only through the person's email, so someone else can
assign it only once that person has a capture branch here (`--to` finds it by the git name the branch was
saved under). With capture off, there is no edit-time warning.

### Who is on the team (members)

A **member file** says that some git emails and some platform accounts belong to one person (E131). It
does one job — identity. It gives no access, holds no role, and asks nobody to review. Write access to the
repo is still the only thing that decides who can work.

| What | How |
| --- | --- |
| Where it is kept | `.sdlc/members/<platform>-<login>.json` in the Product, one file per person, named by their account on the Product's own platform |
| How it is written | `yad member add` (and `yad join`, which runs it last). It proves each email with the platform: only an email your account on the Product's platform has **verified** is added (your own noreply address counts). In the file, emails are `sha256:` hashes with no salt (an added secret), so anyone who already knows an address can check it; and the proof commits are authored by each address in plain text, as your own commits are |
| How it reaches the team | On its own branch, `yad/member/<login>`, with its own PR/MR. One commit per email, each authored by that email |
| What CI checks | On a verified Product, `checks/member-check.mjs`: a PR may add or change only its author's own file, holding exactly one account on the Product's platform and host — the author's, with the author's numeric account id (a login renamed away and registered again by someone else cannot take over the old file); on GitHub, **each email in the changed file** — not only the new ones — must be the author of a commit in the PR that GitHub gives to that same account; anyone may delete a file; no account on the Product's platform may be in two files, and on GitHub no email either (on GitLab an email is never proven, so a shared one is left to the CLI, which pairs it with nobody — refusing it would let anyone block a person by listing their known address); `.sdlc/members` must be a real folder of plain files, with no other spelling of it. On GitLab the check reads the MR's author from the API and **fails** when no `GITLAB_TOKEN` / `SDLC_API_TOKEN` is set |
| What it changes | The active-people count (the number E72's cap reads) joins a commit to the approvals of the same person, so one person stops counting as two. **Only where the check has judged the file:** a verified **GitHub** Product whose `checks/member-check.mjs` and product-checks workflow, **as origin's default branch holds them**, are exactly the copies this yadflow ships (`yad update` installs both), and only a member file changed on that branch **after** either of those two files last changed, and the same here as there — anything else was never judged by the gate as shipped. So every `yad update` that changes the gate or its workflow resets the trust, and each member runs `yad member add` again; a file only committed here, or edited, is never trusted (`yad doctor` names the files left out: `members:untrusted`). Because the shipped copy is this yadflow's, a teammate on another yadflow version reads the gate as not live and sees a higher count until both match. `member-check` must be a required check (docs/branch-protection.md). Anywhere else — GitLab (its API cannot show CI which account wrote a commit), a local ledger, no platform, or an outdated or edited check — the file feeds the team list and `yad usage` only. A member file never removes anyone from the count: a person who never joined still counts |
| Status | `yad member list`: active, idle, left or unknown — worked out on every read, never stored. See the command table |

**When two files name one account.** Your account on the Product's platform is proven by CI, so it is
always yours: another file that lists it is refused by the check, and ignored if it is on disk anyway.
Your other accounts are not proven by CI. If two files list the same other account, neither is matched
until one file drops it — and it never stops either person's own file from being read. `yad member list`
and `yad doctor` name the clash.

**Limits.** On a Product with a local ledger, or with no platform, no CI runs, so a member file there is
the person's own statement and nothing checks it — which is why the count does not use it there. Like every Product check, `member-check` runs from
the pull request's own copy of the file, so branch protection on the default branch is the backstop.
No link is ever followed: a `.sdlc/members` folder or a member file that is a link is refused. yad cannot know about an account a person never
added. A git name typed two ways (`bo` and `Bo Chen`) still counts as two people unless both commits
carry an email the member file holds.

### The daily standup (`yad standup`)

Its HTML page wears the Product's brand, or yadflow's look when there is none (see [the Product's brand](#the-products-brand-yad-brand)).

`yad standup` is a status for each person on the team list (E131) — what they did since the last standup,
what they are working on, and what is waiting. A person runs it; nothing schedules it, and it posts
nothing anywhere.

| Rule | What it means |
| --- | --- |
| **The window** | From midnight of the previous working day until now. Monday, Saturday and Sunday read back to Friday; any other day reads back one day. There is no holiday list. `--since` moves the start: a date (`2026-10-01`, midnight in the zone), or a length (`24h`, `3d`) |
| **One zone** | Every boundary is in one zone: UTC unless `--tz` names another (`--tz Europe/Berlin`). The header prints the window and the zone. A commit is placed by its exact time (git's `%ct`), never by the date in its own zone |
| **Records with a date only** | An approval, a comment, a ship or a closed step records a UTC date and no time. One is in the window when its date is on or after the UTC date of the window's start — so on a non-UTC zone the first day can include a few hours more. It is never left out |
| **One person, one block** | Every source is joined through the member file: a commit by its email (hashed) or login, a ledger record by login, a step owner, a claim or a capture branch by the git name, a PR/MR by its author's account on that PR's own platform and host (GitHub `alice` is not GitLab `alice`); an account two member files both claim is matched by neither, unless it is one member's own account on the Product's platform — its records are listed with the people seen, naming the members whose files claim it. A record two members both match goes to neither: it is listed with the people seen, and the line says so. One git repository is read once: a monorepo's registered folders are not counted again. Robots (`[bot]` names, and `yad-gate-sync` on a closing record) are left out |
| **Nobody is hidden** | Anyone in the record who matches no member file gets a section of their own ("Seen, not on the team list"). An open gate on a step nobody owns is listed too. A member whose access has gone (`left`) is listed once, at the end |
| **Waiting** | A gate on a step the member owns (its E47 owner, else the epic's `owner`), with what it waits for — the approvals still missing, by the gate's own rule (`yad gate status` says the same: revoked approvals and, with `review.requireEngagement`, approvals without engagement do not count), or its review PR/MR to merge (with no platform: `yad gate advance`); their own author step when it is the epic's current step; the comments recorded in the gate's latest review round; and their open PRs/MRs whose checks fail or run, that have no approving review, or that GitLab says cannot merge yet (its merge status, as GitLab wrote it). yad requests no reviewers (E62), so no line ever says a review is waiting on someone |
| **The platform** | One call per repo for its open and merged PRs/MRs: the Product and every registered repo, by its `git_url`, cloned here or not. A repo that cannot be read (no `gh`/`glab`, not logged in, offline, a 403, `YAD_PLATFORM_READ=0`) prints "platform not read" with the reason, and a block with nothing in it says what may be missing — never "nothing". The same holds when a repo's history, an epic's ledger or the capture fetch could not be read, or when not every PR/MR fitted on one page. The terminal, Markdown and HTML outputs end with the same list of what was not read, including member files that could not be used. A ledger that is not what yad writes stops only that epic's lines, said at the end. A full page (100) is said, never read as the whole list. On GitLab the merge status is printed as GitLab wrote it; only its two pipeline words become "checks failing" or "checks running" |
| **Status** | E131's active / idle / left / unknown. The platform is asked about access only when the Product's own platform answered; otherwise an expired member is `unknown`, so a bad network never makes anyone `left` |
| **What it prints** | Every value from a shared file is cleaned of control characters before it is printed, and a name that looks like an email address is shown as "a name with an @ in it". No path of this machine is printed or written: the Product is named `[Product]` and a registered repo `[its name]` |
| **What it writes** | No Product file. It fetches the capture branches once (as `yad claims` does), and E131 keeps the day's access answers in git's own folder. `--format md\|html` writes the report file you ask for |

### Folding a step into one commit

`yad fold <epic> <step>` ends an authoring step (E44). It makes the one commit the record keeps,
`docs(<epic, lowercase>): author <step>` — for example `docs(ep-checkout): author architecture`. The scope
is the epic ID in lowercase because the commit-message gate takes only a lowercase scope (#413); the exact
ID is in the commit's `Yad-Epic` trailer. The authoring
skills run it at the end of their step; you can run it yourself too.

| What | How |
| --- | --- |
| Files | Only that step's files: the ones its review covers (architecture is `architecture.md`, `contract.md` and `.sdlc/contract-lock.json`; stories is everything under `stories/`; the UI design is `ui-design.md` and everything under `design/`, the epic's design file — E164), plus what the step's skill writes beside them (`DESIGN.md` and `.sdlc/design-links.json` for the UI step, `.sdlc/test-links.json` for test cases). Other changed files of the epic are named and left on disk, so a half-written draft of another step never lands in this commit |
| The ledger | Follows `ledger` mode. `local`: the epic's changed ledger files go in the same commit — one step, one commit. `verified`: CI writes the ledger at merge, so the fold leaves those files for CI — except while the epic is brand new (no `.sdlc/state.json` in HEAD yet): then its new ledger files are its seed, which is the case `ledger-guard` allows and the only way a seed reaches the default branch. Once the epic is seeded, even a NEW ledger file (a `reviews/*.md` written by hand) is left for CI, because the guard would reject it |
| The seed | While the epic is brand new, the first fold also takes the new person-written `.sdlc/` files beside the ledger — a change-epic's `change.json` and its pointer `contract-lock.json` — in both modes |
| The commit | A normal `git commit`, so it is signed if your git signs (with `ledger: verified` it warns when signing is off: the review PR's signature check would fail), and your commit hooks run. Only the step's files are committed; anything else you staged stays staged. It ends with `Yad-Epic`, `Yad-Step` and `Yad-Folded` lines — the last is the tip of your capture branch, the drafts this commit folds (`none` with capture off) |
| Where | With `ledger: verified`, never on the default branch — artifacts reach it only through the review PR. With `ledger: local`, anywhere |
| The drafts | Your `yad/wip/<you>/<epic>` branch is left as it is: the draft history stays for the later rework measurement (E95), and nothing has to be deleted on other machines. The next capture has nothing new to save |

A step with no changed files has nothing to fold, and says so. `yad open-pr` on a review branch warns
when that step's files have changes no fold has committed — they are not in the review.

### Parallel agents: one worktree per epic, or per story

When several AI agents work at the same time, each on its own epic, they must not share one checkout:
each step branches with `git checkout -b`, so two agents fight over HEAD, and one agent's `git add` can
pick up another's files. `yad worktree add <epic> --all` gives each epic its own folders (#115):

```
acme/
  product/              <- main checkout, on main
  product--EP-cart/     <- EP-cart's worktree of the Product, detached at origin/main
  api/
  api--EP-cart/         <- EP-cart's worktree of api (node_modules linked)
```

- **Start the agent's session in the worktree.** The capture hook watches the folder the session started
  in. The step skills then make their usual branches there, from `origin/<default>`.
- **The paths still work.** The worktrees sit beside the checkouts, so `repos.json`'s `../api` and the
  workspace file mean the same from either.
- **Commands find the epic's own trees.** Run from `api--EP-cart/`, a code-repo command knows it is api,
  and a Product command (`yad build step`, `yad checkpoint`) goes to `product--EP-cart/` when it exists,
  so that epic's Build records stay out of the shared tree. Only a worktree yad made goes to an epic's
  Product worktree. One made by hand is still the repo for a code-repo command (its name, platform and
  default branch, #515), works in its own folder, and uses the main Product.
- **Back to the trunk:** `git fetch origin <default>`, then `git switch --detach origin/<default>`. The
  default-branch commands work from that detached HEAD while it holds nothing the default branch lacks
  but yad's own `[skip ci]` commits, changing only the files yad writes (#231).
- **Finish** with `yad worktree remove <epic> --all`. It refuses, and removes nothing, until every
  worktree's work is saved.

**Two agents on two stories of one epic** need a folder each, because one epic's worktree is one folder.
`yad worktree add <epic> --story <story>` makes one for the story, beside each code repo its `repos:`
names (`--repo <name>` for one of them):

```
acme/
  product/              <- main checkout, on main
  api/
  api--EP-cart-S01/     <- the story EP-cart-S01's worktree of api
  api--EP-cart-S02/     <- the story EP-cart-S02's worktree of api
```

- **No Product worktree is made for a story.** From `api--EP-cart-S02/`, a code-repo command knows it is
  api, and a Product command goes to the epic's `product--EP-cart/` when it exists, else to the main
  Product. Both story agents write their Build records to that same Product.
- **Spec Kit's pin** (`yad build step <story> --repo api spec in_progress`) goes to the story's own
  worktree when it has one, else to the epic's, else to the main checkout.
- **`yad worktree list <epic>`** shows each story worktree with its story id.
- **Finish** with `yad worktree remove <epic> --story <story>`. Without `--story`, `remove` never takes a
  story's worktree. It still works after the story file is gone.

## The local ledger guard, per agent

In **verified mode** — where CI owns the gate ledger — yadflow installs a local guardrail that stops
an agent hand-editing the gate files, at the moment of the edit rather than twenty minutes later in a
failed pipeline. It needs a hook that can run *before* a write and refuse it. Two agents have one:

| Agent | Wired into | Event |
| --- | --- | --- |
| Claude Code | `.claude/settings.json` | `PreToolUse` |
| Cursor | `.cursor/hooks.json` | `preToolUse` |

Cursor answers this kind of hook in JSON rather than by exit code, and treats an empty answer as a
refusal — so a `.cursor` project also gets a small adapter script, `hooks/ledger-guard-cursor.mjs`,
which always replies properly. Without it the guard would have blocked every file write instead of
just the gate files.

The guard fails open: if it cannot decide, it allows the write, and the CI gate stays the authority.
It is installed only on a Product whose ledger CI owns (`ledger: verified`).

Every other directory gets the script (`hooks/ledger-guard.mjs`) and no wiring — they have no such
hook, so those agents are guarded by CI alone. `yad doctor` says so by name rather than staying
silent. The Cursor wiring follows Cursor's published hook protocol and has not yet been exercised
against a live Cursor session.

## The six phases

The lifecycle has three **parts** — Shape, Build and Run. Inside them sit six named **phases**, and
every step belongs to exactly one:

| Phase | Part | Steps |
|---|---|---|
| Discover | Shape | `analysis` · `epic`, each with its review gate |
| Design | Shape | `architecture` (with the locked contract) · `ui-design`, each with its review gate |
| Plan | Shape | `stories` · `test-cases`, each with its review gate |
| Build | Build | `spec` · `tasks` · `implement` · `checks` · `engineer-review` |
| Release | Run | **planned, not built** — release notes · version · deploy record · gate |
| Operate | Run | **planned, not built** — defects · feedback · retrospective · improvements |

`yad next <epic>` prints all six with the current one marked and the two planned ones greyed, so the
lifecycle does not appear to stop at merge.

An epic sitting on the `ready-for-build` marker is in **Build**, and stays there for the rest of its
life: the individual Build steps run per story per code repo, so the epic-level view names the phase
rather than the step. No line is printed at all for a stub epic, or for a step id this release does not
recognise — showing the wrong phase would be worse than showing none.

The **Foundation** (`EP-foundation`, and `EP-discovery`, its older spelling) is not on this ladder. It is
the **Product level**, which runs once per product before any epic, and it has one phase of its own,
**Foundation**. `yad next` prints `phase: Foundation` for it instead of the six.

A phase is worked out from the step id. It is **not stored in any file**, so there is nothing to keep
in step, nothing to migrate, and no way for it to disagree with the step it describes. `yad doctor`
reports a step id no phase claims (`phase:unknown`) — that is also a step no skill runs and `yad next`
cannot guide, so it is usually a typo or a file from a newer release.

## The step catalogue

Every step the engine knows is defined in **one place**: its phase, whether it writes an
artifact or reviews one, which file it produces, which skill runs it, and which step a review gate
gates. That place is the lifecycle default — a JSON file that ships inside yadflow,
`cli/lifecycle/defaults/2.json` — and `cli/lifecycle/lifecycle.schema.json` describes its fields for an
editor. A default never changes once released; a new default is a new file with the next number. Before this there was no single answer — the phase came from one table, the skill from another,
and the artifact only from the chain a skill hand-wrote into your project.

You do not edit the catalogue. The one part of it you can change is **which skill runs a step** — that
is a project setting, not a fact about the lifecycle, and it lives in a file: see
[choosing the skill for a step](#choosing-the-skill-for-a-step). The rest matters for two reasons.

**Your file wins.** When your `state.json` describes a step differently from the catalogue, nothing is
rewritten. A project may run a chain the tool does not know, and leaving a step out is normal — not
every epic has screens, so many have no `ui-design`. `yad doctor` says what it noticed and stops there.

**Seven things it can now notice**, all warnings in the `shape` section:

| Check | What it means |
|---|---|
| `step:artifact` | A step names a different file from the one the catalogue expects. This matters because the review gate hashes that file, so a wrong name binds the approval to the wrong thing. Different **spellings** of the same artifact are fine and are not reported: `stories`, `stories/` and `stories.md` are one gate. |
| `step:no-artifact` | A step names no file at all. This is the one case that stops `yad gate` outright rather than quietly misfiring, because the field is read, not defaulted. |
| `step:kind` | A step is on the wrong side of the author / review line. An author step is run by a skill and a review step by `yad gate`, so on the wrong side nothing drives it. |
| `step:orphan-gate` | A review gate is in the chain but the step it reviews is not. Nothing then tells anyone to write the artifact being reviewed, and for a folder artifact the gate has nothing to bind an approval to. |
| `step:off-route` | The chain matches no lifecycle profile. See the section above: leaving a step out is fine, a step no route has or two in the wrong order is not. |
| `skip:not-optional` | A step is marked N/A or deferred, but this epic's route does not mark it optional. Nothing breaks today: the step is already done, so a gate sync reports that the rule no longer holds and changes nothing. What is lost is the justification — the gate stops treating the skip as the reason the step passed. A `deferred` status on a required step is reported the same way, and `yad undefer` puts it back. Silent when `profile:disagree` already names the epic, because correcting that clears this too. |
| `step:debt` | A step is still owed as debt (`yad defer --debt`). A reminder, not a fault: it repeats on every run until the step's review passes. `yad undefer <epic> <step>` starts paying it back — after later work has finished, the step re-opens beside that work, which stays done. |

**Other findings**, each with what to do (the level is in bold). They are in the `project` section, except `dials:shape-auto-unread`, `dials:locked-auto` and `stories:design-frames`, which are in `shape`:

| Check | What it means | What to do |
|---|---|---|
| `automation` | `.sdlc/automation.json` does not parse or has the wrong shape (**fail**). Every step is held at `advance: human` until it is fixed, and neither `yad dial` nor `yad kill` writes over it. | Fix the JSON, or delete the file to go back to the defaults (kill switch off, every Shape step human). |
| `signing` | Whether commits made in this folder are signed (E160): **ok** when `commit.gpgsign` is true (and, for SSH, `user.signingkey` names a key); **warn** otherwise. Reads the git config only — no network call. | `yad signing check` says what to set up, on this machine and on your account. |
| `node-version`, `node-version:product`, `node-version:repo:<name>` | The Node that runs yad (the active one: your version manager's default in a new shell) against the version the Product and each repo cloned here pin (#352): `.nvmrc`, `.node-version`, `.tool-versions` (`nodejs`, the first version listed), `package.json` `engines.node` and `volta.node`. **warn**, one row per folder, lists the pins it does not meet; one **ok** row when every pin read is met, with how many were read and how many were not a version yad reads. Such a pin (`lts/*`, a URL, a pre-release like `24.0.0-rc.1`) is skipped, never judged, and so is every pin when the running Node is itself a pre-release. No row when nothing is pinned. | Switch to a version the repos accept. With nvm: `nvm install <v> && nvm use <v>`, and `nvm alias default <v>` for new shells. |
| `docker` | Only when a repo asks for Docker (#352): a compose file, a `Dockerfile` (or `Dockerfile.<name>`, `<name>.dockerfile`), `docker` run as a command in its `package.json` scripts (not the word inside another command), or a docker hook in its `.pre-commit-config.yaml`. **ok** when Docker is running; **warn** when it is stopped or not installed, naming the repos and why. yad's own gates need no Docker, so a repo that names none adds no row and Docker is not run. | Start Docker (Docker Desktop, or the docker service), or install it; CI runs those checks either way. |
| `glab-config` | **warn** when glab finds more than one config file (#352): `~/.config/glab-cli` and the system's own folder (`~/Library/Application Support/glab-cli` on macOS, `%APPDATA%` on Windows). glab reads only one and ignores the other, so a login saved there is not used; it also warns on every run, which breaks JSON for any tool that reads glab's output and errors together. yad drops that warning from its own glab calls, so a failed call shows glab's real error, led by one line that names the two files as a likely cause (#509); and from its git calls too, where glab is git's login helper (set by `glab auth login`) and git passes the warning through on a push or fetch, so a failed push shows git's real error (#526). With `GLAB_CONFIG_DIR` or `XDG_CONFIG_HOME` set, glab reads one place only and no row appears. | Keep the file glab's warning says it uses, copy into it any host it lacks from the other, then delete the other. |
| `agent-files` | The yadflow rules block for AI agents (E158), in the Product's `AGENTS.md` and, for a project that installs for Claude Code, `CLAUDE.md`: missing, no block, an older block (**warn**), or markers yad cannot trust, or a file that is not a plain file (**warn**). **ok** when each file it checks is current. | `yad update --open-pr` (or `yad check --fix`) writes it; your own text in the file is kept. For broken markers, fix them by hand, or delete both lines to have the block added again. |
| `toolbox` | `.sdlc/toolbox.json` (E86) does not parse or has the wrong shape (**fail**), or has lines that do nothing — a tool this yadflow does not ship, a choice other than `use` or `skip`, a custom tool that is incomplete, malformed, listed twice or uses a shipped tool's id (**warn**, `YAD-CFG-007`). `yad toolbox list` ignores those lines and shows the defaults; `add` and `remove` refuse a file that does not parse. **ok** names how many choices and custom tools the file holds. A missing tool is never reported here — that is `yad toolbox check`. | Fix the JSON or the line, or `yad toolbox remove <id>` (it clears whatever the file holds under that id) and add the tool again. An entry with no id, or an empty one, is fixed by hand. |
| `owners:ignored` | A step owner file (`.sdlc/owners/<step>.json`, E47) cannot be read, is named for a step that cannot be assigned, or names a step that is not on the epic's chain (**warn**). It is ignored everywhere else: no owner is shown and the edit-time warning is off. | For a step on the chain, `yad assign <epic> <step> --force` replaces it and `yad unassign <epic> <step> --force` removes it; for any other, delete it (`git rm <path>`). `yad owners` lists them. |
| `owners:rename-blind` | The wired `pr-title` / `pr-template` checks let a PR of step owner files alone through (E47) — and, from #512, of the issue-links and roadmap-items records — but a Product-checks workflow (`.github/workflows/yad-product-checks.yml` or `.gitlab/ci/yad-product-checks.yml`, or the same file under its pre-E123 name `yad-hub-checks.yml`) lists a PR's changes without `--no-renames` (**warn**). Then moving an artifact into `.sdlc/owners/` (or onto one of those records) on a non-review branch passes both checks. The message names the records only when the copy of the checks on disk exempts them. It happens when `yad update` kept a workflow the team edited by hand. Each `git … diff … --name-only` (or `--raw`) command is checked on its own, read as bash reads it (a `#` line is prose; a line ending in `\` goes on to the next; `&&`, `\|\|`, `;` and `\|` separate commands). Only the shipped file names (new and old) are read: a Product that runs the checks from another workflow file, or from a GitLab `include:`, is not checked, so a clean doctor is not proof there. | Add `--no-renames` and `-c core.quotePath=false` to that workflow's `git diff --name-only` lines, as the shipped one has. |
| `renamed:<old path>` | Something yad installed is still under a name 4.0 changed (E123): the `yad-hub-bridge` skill folder (or `.opencode/commands/yad-hub-bridge.md`), or the Product's `.github/workflows/yad-hub-checks.yml` / `.gitlab/ci/yad-hub-checks.yml` (**warn**). Pre-2.0 `sdlc-*` names are reported the same way. Silent when nothing old is left. | `yad update` — it installs the new name and removes the old one. An old CI file you edited is kept, and goes on running under its old name — the new name is not installed beside it, so nothing runs twice: `yad update --overwrite-local` replaces it with the new one (your copy is saved as `<file>.yad-orig`), then copy your edits into the new file. |
| `renamed-ref:<file>` | A file of your own names one of the CI names 4.0 changed, each hit by line (**warn**): `--profile hub` passed to a check, with `=` or spaces, bare or quoted, in a CI file only (the checks still accept it until v5, but a check you edit after 4.0 without the line that would turn `hub` into `product` would skip the Product's rules — so the line is named whatever the check looks like; a value passed through a variable is not seen); `yad-hub-checks` (the workflow file, its GitHub `name:` — a `workflow_run:` trigger, both status-badge forms — and the GitLab include path), the GitLab jobs `yad-hub-commit-message`, `yad-hub-pr-title`, `yad-hub-pr-template`, `yad-hub-ledger-guard`, `yad-hub-verified-commits` (in `needs:`, `dependencies:`, `extends:`, `!reference`), and `.yad_hub_mr_only`. Read: the root `.gitlab-ci.yml`; every `.gitlab/ci/*.yml` and `.github/workflows/*.yml` (or `.yaml`) whose **first line** does not start `# yad-managed`; `README.md`; `CODEOWNERS` in the root, `.github/`, `.gitlab/` and `docs/`. `yad check` and `yad update` print the same list. | Change each to its `yad-product-…` name, or `--profile hub` to `--profile product`, by hand. Before the profile change, each Product check must handle `product`: a check that refuses it fails every Product PR, and one that takes it without turning it into the old value skips the Product's rules. The hint names every such check with its step: out of date, or installed before the provenance record (3.16) → run `yad update`, which replaces it (the second kind saved as `<file>.yad-orig`); edited → fix it, or `yad update --overwrite-local`; `.sdlc/managed.json` or the Product settings do not read → restore that file from git first; the settings (or an epic's PR record) under their two names say different things → `yad migrate`, then `yad migrate --apply` to keep one copy, first — every command but `yad doctor`, `yad migrate` and `yad report` refuses until then; on a Product not in verified mode, where yad manages no checks → fix it by hand. `profile:<gate>` gives the same step for its one check — yad never edits these files. The one exception is the include line in the root `.gitlab-ci.yml`, which `yad update` rewrites when it replaces the old fragment — or, when you edited that fragment, `yad update --overwrite-local` does. Leave that line until then: the new fragment is not installed before it, so an include you change by hand would name a file that is not there. The hint says which case you are in. |
| `profile:<gate>` | `checks/commit-message.sh`, `checks/pr-title.sh` or `checks/pr-template.sh` on the Product does not handle `--profile product`, while a Product workflow on disk passes it — yad's own, or one of the team's own CI files (**warn**, E123; the team's files since E124). A copy from before 4.0 accepts only `code` or hub, the old name, so every Product PR fails that check; one that lists `product` but has no line turning it into `hub` accepts it and then skips the Product's rules, so it passes what it should stop. `yad update` keeps an edited copy, and says the same when it does (only when a workflow passing `product` is there, or is installed by that run). | Depends on the check's state in the provenance record (E124), and the hint says which: yad's own older copy → `yad update` replaces it; installed before the record (3.16) → `yad update` replaces it and saves yours as `<file>.yad-orig`; edited → add `product` to the gate's `case "$PROFILE" in` list and `[ "$PROFILE" = product ] && PROFILE=hub` after it, or replace it with the shipped copy, which branches on `product` itself: `yad update --overwrite-local`; `.sdlc/managed.json` or the Product settings do not read → restore that file from git, then `yad update`; the two names of a file say different things → `yad migrate`, then `yad migrate --apply`, then `yad doctor` again; a Product not in verified mode, where yad manages no checks → fix it by hand. |
| `checks:rename-blind` | An installed `checks/contract-check.sh` or `checks/backfill-check.sh`, in the Product or a connected repo on disk, lists a diff's changes without `--no-renames` (**warn**, E114). Such a copy names a renamed file by its new path only, so `git mv` of a contract slice out of `specs/<story>/contracts/` passes contract-check with no `Contract-Change` trailer, and moving a file out of `src/<feature>/` passes backfill-check while that feature's spec is not approved. Each `git … diff … --name-only` command is checked on its own, read as bash reads it: a `#` line is prose, a line ending in `\` goes on to the next, and `&&`, `\|\|`, `;` and `\|` separate commands — so a fixed command never hides a blind one beside it. Only the two shipped file names are read, so a gate copied under another name is not checked. | `yad check --fix` refreshes a wired contract-check nobody changed by hand. Otherwise copy the shipped template over it — backfill-check is never wired, so every copy of it is placed by hand — or build each list as the template does: `git diff --no-renames --name-only -z … \| tr '\0' '\n'`, with `export LC_ALL=C` at the top. `--no-renames` alone still lets git quote an odd path past the gate. |
| `checks:symlink-blind` | An installed `checks/contract-check.sh`, in the Product or a connected repo on disk, does not refuse a symlink or submodule under `specs/` (**warn**, E115). Such a copy reads paths only: a link at `specs`, `specs/<story>` or `specs/<story>/contracts` hides the contract slice from every rule, and every later edit to the link's target passes. The current gate reads the tree that would land first (`git ls-tree`); the warning fires when no command in the file runs `git ls-tree` on `HEAD` (a `#` line is prose; a line ending in `\` goes on). | `yad check --fix` refreshes a wired contract-check nobody changed by hand. Otherwise copy `skills/yad-checks/templates/checks/contract-check.sh` over it. |
| `checks:pointer-one-hop` | An installed `checks/contract-check.sh`, in the Product or a connected repo on disk, follows a pointer lock one hop only, and some epic's lock in this Product needs more than one hop to reach the epic that holds `contract.md` (**warn**, #233). CI would refuse a story of that epic that quotes its contract, though the lock is sound. The current gate follows the whole chain (it defines `lock_walk`); the warning fires when no line of the file starts `lock_walk()`. | `yad check --fix` refreshes a wired contract-check nobody changed by hand. Otherwise copy `skills/yad-checks/templates/checks/contract-check.sh` over it, or point the lock straight at the epic that holds `contract.md`, with the hash unchanged. |
| `checks:backfill-blind` | An installed `checks/backfill-check.sh`, in the Product or a connected repo on disk, is older than E116 (**warn**). Such a copy reads the backfill spec from the PR itself, so a PR can set `verified: true` on its own change or delete the spec to skip the gate; and it reads paths only, so a symlink or submodule at `src`, `src/<feature>` or inside the feature hides every later edit to its target. The warning fires when no command in the file runs `git ls-tree` on `HEAD`, or none runs `git cat-file`, or a `git diff … --raw` list is split with `tr` (the first E116 cut, where one file name with a newline hid every feature after it). A `#` line is prose; a line ending in `\` goes on. | Copy `skills/yad-backfill/templates/checks/backfill-check.sh` over it. backfill-check is never wired, so `yad check --fix` does not refresh it. |
| `checks:product-path-blind` | An installed Product-reading gate — `checks/contract-check.sh`, `checks/lineage-check.sh`, `checks/epic-open.sh` or `checks/reconcile-debt-check.sh`, in the Product or a connected repo on disk — reads the Product from wherever the PR's `link.md` points (**warn**, E117). A PR could point `product-repo` at a path that does not exist (a deferral, so a pass) or at a Product it commits itself (a hand-made lock). The current gates read `product-repo` from `link.md` as it stands on the base, and read a Product this repo tracks (a monorepo) from the base commit; the warning fires when no command in the file runs `git show` or none runs `git checkout-index` (a `#` line is prose; a line ending in `\` goes on). | `yad check --fix` refreshes a wired gate nobody changed by hand. Otherwise copy the shipped one over it from `skills/yad-checks/templates/checks/`. |
| `checks:edit-run` | A GitHub gate workflow (`.github/workflows/yad-checks.yml`, `.github/workflows/yad-product-checks.yml`, or the old `yad-hub-checks.yml`, in the Product or a connected repo) still starts on `edited`, an edit of the PR title or description (**warn**, #425). Every gate job skips that run, GitHub counts a skipped job as passed, and a required check reads the newest run, so the edit can turn a failed gate green. The shipped files no longer start on it: `pr-title` and `pr-template` run from `yad-pr-text.yml` / `yad-product-pr-text.yml`. A copy changed by hand is kept by `yad update`. Read from the `types:` list, inline or as a block; a `#` comment is not a trigger. | `yad update --overwrite-local` (it keeps a `.yad-orig` copy of your file), or remove `edited` from that file's `types:` by hand. |
| `checks:product-record-blind` | An installed Product-reading gate (`checks/contract-check.sh`, `checks/lineage-check.sh`, `checks/epic-open.sh`, `checks/reconcile-debt-check.sh`, in the Product or a connected repo) never reads `.sdlc/product-link.json`, or a connected repo's checks workflow (`.github/workflows/yad-checks.yml` or `.gitlab/ci/yad-checks.yml`, changed by hand) does not run `checks/product-checkout.sh` (**warn**, E120). Such a gate still takes where the Product lives from `link.md`; such a workflow never checks the Product out. The message names each kind separately. The gate check fires when no command in the file runs `git` naming `product-link.json`; the workflow check when no line outside a `#` comment names the script (a `#` line is prose; a line ending in `\` goes on). | `yad check --fix` refreshes wired files nobody changed by hand. Otherwise copy the shipped gate or workflow over it from `skills/yad-checks/templates/`. |
| `repos:product-link-missing` | A wired code repo (it carries yadflow's gates) has no `.sdlc/product-link.json` **on its default branch** — `origin/<default_branch>` when fetched, else `HEAD` (**warn**, E120). A record on disk that nobody committed counts as missing, and so does one whose `git_url`, `path` or `default_branch` on disk differs from the default branch's copy: the gates read it from the default branch. A repo whose `.gitignore` covers the record is named separately, with the fix (un-ignore it, or `git add -f`), since `--push` cannot commit an ignored file. When the record on disk is this clone's committed one and `origin/<default_branch>`'s differs, git decides which side is ahead: with **no** commit to the record in `origin/<branch>..HEAD`, the clone is only behind — on the default branch it is told to pull (`git pull origin <branch>`), and anywhere else nothing is said while the default branch holds a readable record (CI's copy is the newer one; one deleted or broken there is reported); **with** such a commit it is "committed but not pushed" (push it, or a PR — `yad check --fix --push` has nothing left to commit) when on the default branch and origin has nothing new, "diverged" (pull, settle the record, push) when origin has moved on too, "on a detached HEAD" (check out the default branch first), or "committed on branch X" (a PR into the default branch — the `--allow-branch` path). Where the fix is `yad check --fix --push`, the hint lists what each repo needs beyond it: a clone on another branch or a detached HEAD is named with a `git checkout <branch> && git pull origin <branch>` first (`--push` commits only on the default branch), or a PR from the branch it is on; a copy that is not JSON on disk (or will not be, once an off-branch clone pulls a broken one) needs `--overwrite-local`, since a plain `--fix` leaves it alone — and that flag applies to the whole run: it also replaces files changed by hand in the Product and in every connected repo, after saving each. A copy on the default branch that is not JSON is "no readable" record. Its gates fall back to `link.md` for where the Product lives, and `checks/product-checkout.sh` has nothing to clone from. A repo with no gates, and a code repo inside the Product's own git repo (a monorepo), are not asked for one. | `yad check --fix --push` from the Product writes it into each connected repo and commits it to the default branch. |
| `git-hook` | Verified mode only: this clone's `.git/hooks/pre-commit` ledger guard (E48). **ok** when yad's copy is there; **warn** when it is missing or out of date, when the clone has a `pre-commit` of its own, or when git's `core.hooksPath` is set (then yad writes nothing). | `yad check --fix` for a missing or old copy; it first saves an edited hook next to the original, but not a copy an earlier yad wrote and nobody edited, nor one that only lost its execute bit (the file permission git needs to run it). For a hook of your own or a `core.hooksPath` folder, add the one line the hint prints. See [Branch protection](branch-protection.md#the-local-git-hook-e48). |
| `repos:preview` | The repos' preview address patterns (`preview_url` in `.sdlc/repos.json`, #359), by the same rule `yad repo preview` writes with. **ok** with a count when every recorded pattern can be used; **warn** naming each that cannot (not https, an unknown placeholder, a space or a character not allowed). No row when no repo records one. | Set it again with `yad repo preview <name> <pattern>`, or remove it with `--clear`. Until then that repo's review checks the page locally only. |
| `stories:design-frames` | The design frames stories record (`design-frames: [id, …]`, #354), checked against each epic's `.sdlc/design-links.json` by the same rule `yad story frames` uses. **ok** with a count when every frame ID resolves; one **warn** row naming the first problems: an ID not in `design-links.json`, a list made unreadable by a `#` with no space before it or written as a `- id` list, a bad character, a duplicate, quote marks, a misspelled key, a missing or unreadable `design-links.json`, or a story file that records frames but is not named `<epic>-S<n>.md` (rename it). The ok row counts stories with frames and stories with no screens (`[]`) apart. No row when no story records frames. | Run `yad story frames <story>` for one story's frames and findings, and fix the story's `design-frames:` line. Rename a story file whose name is not `<epic>-S<n>.md`: the command cannot read it. A stories review that already passed must approve the change again. |
| `automation:kill` | The kill switch is on (**warn**), with who, when and why. Every step is held at `advance: human`. | `yad unkill` once the reason is gone. |
| `automation:gate` | `.sdlc/automation.json` sets a review gate to `auto` (**fail**). Nothing honours it — a gate is never automatic. | Remove the line. |
| `automation:build-step` / `automation:unknown` | A Build step listed in `automation.json`, where nothing reads it (a lane's dial is in `build-state`), or an id or value this release does not know, under `steps` or `actions` (**warn**). | `yad dial <epic> <story> --repo <name> <step>` for a Build step; remove the rest. |
| `automation:legacy-kill` | `_bmad/sdlc/config.yaml` still says `kill_switch: true`, and nothing reads that key since E34 — so the kill switch is **off** (**fail**). | `yad kill --reason "<why>"`, then set that line back to false, or delete `_bmad/sdlc/` (see `module:legacy-bmad`). |
| `module:legacy-bmad` | A `_bmad/sdlc/` folder is left from before E3, when `yad setup` installed the module config there. Nothing reads it now; the config is `.sdlc/config.yaml` (**warn**). A BMAD install's own `_bmad/` is not a finding — only the `sdlc/` folder yadflow wrote. | Clear `automation:legacy-kill` first if it shows (it reads that folder), run `yad check --fix` if `.sdlc/config.yaml` is missing, copy any value you changed in `_bmad/sdlc/config.yaml` into `.sdlc/config.yaml`, then delete `_bmad/sdlc/`. |
| `mode:disagree` | `.sdlc/product.json` says `mode: solo\|team` but the `solo` flag says the other, or `mode` holds a value other than `solo`/`team` (**warn**, E10). `solo` is the one the gates read this major, so the file reads one way and acts another. Silent on a Product with no `mode`. | `yad mode <what the gates do now>` to make them agree, or `yad mode solo --reason "<why>"` / `yad mode team` to make the gates follow `mode`. |
| `mode:suggest-team` | Solo mode is on, and the count of active people shows more than one person may work on the Product: the smallest possible team (the larger of the platform logins and the names not matched to a login) is 2 or more, or someone with a platform login approved a review in the counting window with more than one person counted (**warn**, E74). Counted only in solo mode. A suggestion only — nothing is switched. When the count is unknown the same id is also a **warn**, saying no switch is suggested and why. | `yad mode team` if more than one person works here. If it is only you (two accounts, two spellings of your name, a robot committing or auto-approving, or your own approval on a local ledger), leave solo mode on. When unknown: the reason in brackets names what could not be read — clone the missing repo, unshallow it, or fix the file, then run `yad doctor` again. |
| `dials:shape-auto-unread` / `dials:locked-auto` | A Shape author step says `auto` in `state.json`, where nothing reads a Shape dial; or a Build author step is `locked` and `auto`, and `locked` no longer holds it at human (**warn**, E34). | `yad dial <step> --to auto` for the Shape step; `yad dial <epic> <story> --repo <name> <step> --to human` if the Build step should wait for a person. |

A step id the catalogue does not carry is left to `phase:unknown`, which is the check for that.

## Lifecycle profiles: the route an epic takes

The step catalogue says what each step is. A **profile** says which steps an epic walks and in what
order. Six exist, and they are written down once — as the routes of the same lifecycle default, which
is what `yad epic new` and `yad foundation new` seed from:

| Profile | What it is | Used by |
|---|---|---|
| `classic` | The 10-step chain, starting at the epic | Most epics, and every change, defect and hotfix |
| `analysis-first` | The 12-step chain, which puts the analysis before the epic | An idea shaped by the analyst before it becomes an epic |
| `chore` | The upkeep lane: four steps, the epic then the stories | Work somebody has already decided on — a dependency bump, a CI move |
| `spike` | The investigation lane: six steps, the analysis then the upkeep lane | A timeboxed question, where finding the answer is the work |
| `discovery` | The OLD spelling of the Product level, two steps and no Build | A product made before E75, until `yad migrate --apply` converts it |
| `foundation` | The Product level — the Foundation — two steps and no Build | The one `EP-foundation` item in `foundation/`, which frames the whole product (`yad foundation new`) |

`classic`, `analysis-first` and `discovery` are routes the tool already used, written by hand into five
skill files before the engine held them. `chore` and `spike` are the short lanes E40 added, and
`foundation` is the Product level E75 added.

### The short lanes

Before them the engine had one shape of work: a dependency bump was seeded on the same 10-step chain
as a payments rewrite. A shorter **route** says the difference honestly, once, where a person picks
it — rather than letting every epic skip whatever it likes.

Both lanes drop the same three pairs, and each is **absent** rather than optional. An optional step
stays in the chain with a recorded reason for skipping it; a step the route never had needs no
reason, and writing one would fill the audit trail with notes about screens nobody was going to draw.

| Dropped | Why |
|---|---|
| `architecture` + its gate | No architecture gate means no `contract.md` and no lock. These lanes are for work that does not move the shared cross-repo surface. **Work that does move it belongs on `classic`, whatever its size.** |
| `ui-design` + its gate | A chore is upkeep with no user-visible change, by the definition of the type. A spike's prototype is thrown away. |
| `test-cases` + its gate | Neither lane introduces behaviour to pin. The tests guarding the code a chore touches already exist, and its Build gates still run them. |

Neither lane drops `epic` or `stories`. `epic.md` is where the work-item type and the `parent:`
lineage are authored, and an epic without one is invisible to `yad thread`. `stories` is what tags
the repos Build runs in, and approving `stories-review` is what makes the epic ready for Build.

**`spike` is `chore` with the analyst's brief in front.** The difference is whether the answer is
already known. Upkeep is decided work; a spike is a question, so reducing the uncertainty is its first
artifact. Everything after that is the same short route.

The type and the route are chosen separately. `--type chore --profile classic` stays legal, and is
the right call for a large piece of upkeep that does touch the contract.

**A small fix off a stub can take the `chore` lane too** (#578). A stub anchors code that was built
before yadflow tracked it, and it sits on `classic`, so a one-line fix threaded off it would otherwise
pass every Shape gate. `yad epic new <slug> --type defect --parent EP-<stub> --profile chore` (or
`--type hotfix`) seeds the child on the short lane: the stub's epic carried by reference (with
`--inherits epic`) or the child's own, then `stories` and `stories-review`, then Build. It inherits
`epic` or nothing — there is no architecture, contract or UI step on this lane to carry. Only a defect or
hotfix, and only off an un-promoted stub: a tracked feature keeps its contract and review rules, and a
child of one is still refused with "takes its parent's route". The `yad-change` skill offers this lane
and records `"route": "chore"` in `change.json`.

**The choice is final.** `yad epic new` refuses an epic that already has a chain and there is no
re-seed flag, so pick the route before seeding. If a short-lane epic turns out to need the shared
surface to move, it records the finding and the surface change belongs to a new epic on `classic`.
The contract gate enforces this rather than trusting the prose: a commit claiming `Contract-Change:
yes` fails when the epic has no lock at all — provided the Product repo is reachable from the build,
which is what lets the gate tell "this epic has no lock" from "nothing is checked out here". Where it
is not reachable the check defers, as it always has.

**`yad next` marks a phase a short lane never enters.** A chore epic has no architecture or UI-design
step, so its phase line reads `Design (not on this route)` rather than printing Design exactly as a
classic epic does, which would make a phase it will never visit look like one already passed. The mark
appears only when the epic **recorded** its route: a chain that says nothing gets the line it always
had, because greying out a phase on a guess would be wrong for every hand-written ledger.

**A short lane has no optional steps**, so `yad skip` is refused on one. That is a different answer
from "this chain is on no route", and the two now say so separately — a short-lane epic is told which
route it is on, not sent to a health check that cannot fire for it.

**Each epic records its route.** `epics/<epic>/.sdlc/state.json` carries a `profile` key from file
shape 6 on, and `yad epic new` writes it when it seeds the chain. An epic created before that key
existed gets it from `yad migrate`, read off the chain it already carries — see
[shape 6](migrations/shape-6.md).

The chain stays the truth. The recorded name says which route the epic was **started** on; matching
the steps says which route it is on **now**, and `yad doctor` compares the two:

| Check | Fires when |
|---|---|
| `profile:unknown` | the recorded value is not one of the six |
| `profile:disagree` | the chain is cleanly on a route, and it is not the one recorded |
| `step:off-route` | the chain is on no route at all |

**Leaving a step out keeps you on the route.** An epic with no screens drops the UI design step and is
still `classic`. What takes an epic off its route is a step no route has, or two steps in the wrong
order. `yad doctor` reports that as `step:off-route`, because the guidance command reads the chain in
the order it is written: off the route, it names whatever sits next rather than what comes next.

**The route also says which steps may be skipped.** A profile marks some of its steps optional, and
`yad skip <epic> <step> --reason "<why>"` marks one N/A for one epic — the step and its review gate are
both marked `skipped` with the reason recorded, visible in the chain, and `yad unskip <epic> <step>`
puts them back (`yad skip <epic> <step> --undo` does the same). The engine keeps **no list of its own**: it
asks the route the epic is on, so a shorter route that drops a step does not make that step skippable
for every other epic in the project. `classic` and `analysis-first` both mark the same one step,
`ui-design`. The short lanes mark **none** — they leave the steps they do not need out of the chain
altogether, so there is nothing on them to mark N/A, and `yad skip` says so rather than reporting the
chain as broken.

**On a verified Product, CI owns the ledger.** Once an epic's `state.json` is on the default branch,
`ledger-guard` rejects any commit to that file that CI did not make. So:

| Verb | Once CI owns the ledger |
|---|---|
| `yad skip <epic> <step> --reason "<why>"` | Opens a **skip request**, and writes nothing here. It runs the skip on a copy of the default branch's state first, so it refuses exactly what a local skip refuses, before anything is pushed. Then it pushes a branch `skip/<epic>/<step>` holding one empty commit on the default branch's tip (it changes no file, so it cannot trip `ledger-guard`; no force, no lease), and opens a PR/MR whose description carries the reason between `<!-- yad:reason -->` markers. **Merging that PR/MR is the decision:** `yad gate ci` then marks the step skipped, with the reason and the login of the person who merged it, exactly as a local skip records it. |
| `yad unskip <epic> <step>` | The same, as an **unskip request** on `unskip/<epic>/<step>`, with no reason. Refused when the step is not skipped, or the step after the pair is finished, as a local unskip is. |
| `yad defer`, `yad undefer`, `yad unblock` | Refused, and nothing is written: CI has no step for these yet. So a late `yad undefer`, paying a debt back, and clearing a blocker are not available there. |

A request is refused, and nothing is pushed, when CI is pinned to a yadflow older than 4.15.0, the first
release that applies one (`gate_sync_version`, else `.sdlc/cli-version.json`). Run `yad update` and commit the
pin first. When a request branch is already on origin (an earlier request), it is named and refused: delete it
on the platform, or let the platform delete merged branches. When the push works but the PR/MR does not open,
the verb says so and gives the command that opens it. Who may decide a skip is whoever can merge to the
default branch, as for a review PR/MR; a team that wants a second person sets a required approval.

A new epic is different: its ledger rides its first review PR, so a skip or deferral written before that PR
merges still lands. That PR is the epic review on `classic` and the analysis review on `analysis-first`. A
skip written in that window says that, once the PR merges, `yad unskip` goes through a request; a deferral
says `yad undefer` is then refused. The check reads `origin` as last fetched, so run `git fetch origin` first
if the PR may have merged. If `origin` cannot be read, the verb writes and warns that it could not tell. A
Build lane skip is not affected: it writes `build-state`, which CI does not own.

**A whole Build lane can be skipped too (E39).** A lane is one story in one repo. When a story declares a
repo that turns out to need no change, `yad skip <epic> <story> --repo <name> --reason "<why>"` marks that
lane N/A in `build-state/<story>.json` — commit it with `yad checkpoint --push` — and
`yad unskip <epic> <story> --repo <name>` puts it back. It is refused before the stories review has passed
(edit the story's `repos:` then: nothing is approved yet, so that edit revokes nothing), for a repo the
story does not declare, once work has started in the lane or a ship is recorded for it, and for the
story's last lane. **No single Build step can be skipped**, and a lane is never deferred. `yad next` prints
a skipped lane with its reason, `yad foundation status` counts it as finished (as long as another lane
really shipped), `yad checkpoint --retro-ship` refuses it, and `yad doctor` fails a skipped lane that also
has work or a ship, and warns about one with no reason, one for a repo the story does not declare, and a
single Build step marked `skipped` or `deferred` by hand.

**A whole story can be retired (engine #621).** When the stories review approved a story that will not be
built, `yad story retire <story> --reason "<why>"` records that in `build-state/<story>.json` and skips each
lane the story declares. Commit it with `yad checkpoint --push`. The epic then seals once every other
story has shipped (at least one must have). The command is refused before the stories review passes, for
a story that is `in-build` or `shipped`, has a ship or started work, and for the last story left when none
has shipped. `yad doctor` fails a retired story that has a ship or started work
(`story:<epic>:<story>:retired-contradiction`), and warns about one retired with no reason
(`story:<epic>:<story>:retired-no-record`). The `yad story retire` row above lists everything it changes.

So a skip can be declared at three levels: the **profile** marks which steps may be skipped (E35 — in the
engine's routes, not a project file), the **epic** skips one of them (`yad skip <epic> <step>`), and the
**story/repo** skips a whole Build lane.

**When a skip is too late, or an un-skip is.** Neither command names a step. Both look at the steps
that come **after** the skipped pair. "The step after the pair" means the first later step that is not
itself skipped or deferred — the step the skip opens.

| Command | Refused once |
|---|---|
| `yad skip` | the step was authored, its review opened, any later step has started, or the step or its review gate is `blocked` (clear it with `yad unblock` first) |
| `yad unskip` | the step after the pair is finished (`done`), or any step **past** it has started |

"Started" means work happened on the step **in this epic**: it is open (`in_progress`, `in_review`) or
`done`. A later step that is `skipped`, `satisfied` (carried from a parent epic), `deferred` or `blocked`
has had no work done on it here, so it never makes either command too late. A status word this release does
not know counts as started, and a gap in the chain (an entry that is not a step) is refused as a broken
chain.

On `classic` the step after the `ui-design` pair is `stories`, so a skip is refused once stories start,
and an un-skip once stories are finished or their review opens. On a route that marked `architecture` optional, the same
rules would read `ui-design` and its review instead.

**Un-skipping never leaves a false "Build can run".** When the epic is at `ready-for-build` because its
stories review really passed (here, or in the parent epic it inherits from), a step put back after that review runs beside Build, the way `test-cases`
does, and the epic stays in Build. When the epic only reached `ready-for-build` by skipping — a `chore`
epic whose stories pair was skipped by hand — un-skipping moves it back to the restored step.

**Deferring a step: `yad defer`.** A skip says a step does not apply. A deferral says it does, just
not yet: `yad defer <epic> <step> --reason "<why>"` marks the step and its review gate `deferred`, with
the reason, who and when recorded. Put who is waiting for it in the reason. `yad undefer <epic> <step>`
puts it back. Everything else works the way a skip does:

- only a step the epic's route marks optional can be deferred, because the chain carries on past a
  deferred step before anyone has approved its review, and a required review may never be left behind;
- the same refusals apply when you defer;
- the chain walks past a deferred step, `yad gate open` refuses to open a review on one, and the
  artifact's `status:` line is left alone rather than marked approved.

The review is not waived, only postponed: `yad gate status` shows a deferred step as "deferred (still
owed)", the gate check still reports the approvals it is missing, and `yad gate sync` on a review PR
opened before the deferral says the review is still owed rather than "already done".

A step cannot be both: `yad defer` refuses a skipped step and `yad skip` a deferred one, and each names
the command that puts the step back first.

**Picking a deferred step up late: `yad undefer` works at any time** — except on a verified Product once
the epic's ledger is on the default branch (see "On a verified Product, CI owns the ledger" above). Before later work has finished,
it puts the step back in the chain the way `yad unskip` does. After later work has finished — say the
stories were written and approved while the UI waited — it **re-opens** the step beside that work:

| What | After a late `yad undefer` |
|---|---|
| the deferred step | `in_progress` (or `todo`, if an earlier step has not passed) |
| its review gate | `todo` |
| the work already finished after it | unchanged — still done |
| `currentStep` | unchanged — for example still `ready-for-build` |

This needs later work that is **finished**; if it has only started, `yad undefer` is refused as before.
A re-opened step can be deferred again with `yad defer`, so a late undefer can be undone.

The re-opened step then runs beside the chain, like the `test-cases` track. It does not block the
finished work, opening its review does not move `currentStep` back, and passing that review re-opens
nothing after it. `yad next` shows it on its own line, `re-opened lane: …`. yadflow recognises such a step
from the chain itself — an unfinished step with work completed here after it — and never from a flag
in the file. `yad unskip` does not do this: a skip says the step does not apply, so work finished after
it was built without it, and putting it back after that is still refused.

**Debt: `yad defer <epic> <step> --reason "<why>" --debt`.** A **debt** is a deferral the team owes
back — work set aside under pressure. It writes `"debt": true` beside `deferred` on both steps of the
pair. `--debt` on a step that is already deferred adds the flag and keeps the record.

- **Reminders, on every run, until it is paid:** a warning line in `yad next <epic>`, a count on the
  epic's row when `yad next` lists every epic, a `step:debt` finding in `yad doctor`, and "deferred
  (still owed, as debt)" in `yad gate status`.
- **Paying it back** is `yad undefer`, early or late — not on a verified Product once the epic's ledger is
  on the default branch, where a debt cannot be paid back until CI has a step for it. The flag stays on while the step is worked on.
  Deferring the step again keeps the flag, and `yad skip` refuses a step owed as debt.
- **It clears** when the step's review passes, and nothing else removes it.
- **Only a deferral can carry debt.** `yad skip --debt` is refused, because a skip means nothing is owed.
- It is a reminder, never a gate, and it is not the hotfix `reconcile-debt.json`, which is a whole
  change owed to a feature thread and is enforced by CI.

**The recorded route is the answer, even when the chain disagrees with it.** An epic records its route
in `state.json`, and that is what the engine reads. Working it out from the steps instead would guess,
and a chain written by a **newer** release carries steps this one has never heard of — reading that as
"no route" would strip an epic of its optional steps and make a skip it already recorded start failing
its gate. `yad doctor` reports the disagreement (`profile:disagree`, `step:off-route`); it does not
decide the question.

An epic with **no** route — it records none this release knows, and its steps match none — has nothing
optional, and the refusal says so. Inventing a route to answer the question would let a step be skipped
on the strength of a route nobody chose.

## Choosing the skill for a step

The step catalogue names a skill for every step it runs: `yad-architecture` writes the architecture,
`yad-stories` writes the stories. Those are **defaults**, not the only possible answer. Your project
picks its own in `.sdlc/skills.json`:

```jsonc
{
  "schemaVersion": 10,
  "steps": {
    "architecture": "our-architecture-skill",
    "stories": ["shape-the-stories", "yad-stories"]
  }
}
```

The easiest way to write it is the command, which stamps the file and checks what it can:

```bash
yad skill list                                   # what runs each step, and whose choice that is
yad skill bind architecture our-architecture-skill
yad skill bind stories shape-the-stories yad-stories
yad skill unbind architecture                    # back to the engine's default
```

**A line can apply to one route only.** A route (also called a profile) is the chain of steps an epic
follows — `classic`, `analysis-first`, `chore`, `spike`, and the Product's `foundation`. Each epic
records its route in its `state.json`. Put a line under `profiles.<route>.steps` and it applies only to
epics on that route:

```jsonc
{
  "steps": { "epic": "our-epic-skill" },
  "profiles": {
    "spike": { "steps": { "epic": "our-spike-skill" } },
    "chore": { "steps": { "implement": "our-small-change-skill" } }
  }
}
```

**The most specific line wins:** the epic's route first, then the project-wide `steps`, then the
engine's default. In this file a spike epic runs `our-spike-skill`, every other epic runs
`our-epic-skill`, and a chore epic's Build lanes run `our-small-change-skill` for `implement`.
`yad next`, `yad epic new`, `yad skill list --epic <id>` and the `yad-run` skill all read the route the
epic **records** in its `state.json`, exactly as written:

- An epic that records **no** route (an older or hand-written one) uses the project-wide line. Its route
  is never guessed from its steps: a short chain like `[epic, epic-review]` fits `chore`, and guessing
  would hand a chore-only skill to an ordinary classic epic.
- An epic that records a route this release does not know (from a newer yadflow) still gets the lines
  bound for that route.
- Before any epic exists — `yad setup`, and `yad next` on an empty Product suggesting the first epic —
  there is no route yet, so those lines name the project-wide skill. The Foundation hint uses the
  `foundation` route, because `yad foundation new` always seeds that route.

```bash
yad skill bind epic our-spike-skill --profile spike
yad skill list --profile spike                   # what a spike epic runs, and from which layer
yad skill list --epic EP-checkout                # the same, for that epic's route
yad skill unbind epic --profile spike            # back to the project-wide line, then the default
```

A route's line must name a step the route walks. Build steps (`spec`, `tasks`, `implement`, `checks`,
`engineer-review`) are on every feature route; the Product routes (`foundation`, `discovery`) have no
Build steps. `bind` refuses a line no epic would ever reach — `architecture` on `spike`, say — for the
same reason it refuses a review gate.

**Is the skill installed?** `yad skill list` and `yad skill bind` ask `yad detect` (the command that
lists what is installed) whether each skill is in this folder or your home folder. A plugin's skill
counts under the name an agent calls it by, `<plugin>:<skill>`. A skill that is not found is a
**warning, never a refusal**: the file is the team's and is committed, and a teammate may have a skill
this machine lacks. "Found" means a skill by that name is installed; which copy an agent loads when
there are several is the agent's own rule.

**Several skills on one step are a chain, never a contest.** They run in the order you wrote them,
each one seeing what the one before it produced, and the last output is the artifact. There is no
"run three and pick the best": picking needs a judge, which is either a person reading three
architectures or an AI deciding for you, and neither belongs inside a tool whose job is the audit
trail. Every extra skill is another model run and costs more, so `yad skill bind` and `yad next` both
say so when a step has more than one.

**Your file wins, and `yad doctor` only reports.** Nothing here checks that a skill exists — the engine
cannot know which skills your team installed, and binding one it has never heard of is the point. What
it does report, in the `project` section, is a line that will never do anything:

| Check | Fires when |
|---|---|
| `skills` (fail) | the file does not parse, or `steps` is not a JSON object |
| `skills` (warn, `YAD-CFG-006`) | a value is not a skill name — an empty string, a number, an empty list |
| `skills:unknown-step` | the step id is one this release does not run, so nothing will look the binding up |
| `skills:review-step` | the step is a **Shape review gate**, which `yad gate` drives — no skill ever runs it |
| `skills:profiles` (fail) | `profiles` is not a JSON object, or a route's entry has no `steps` object |
| `skills:profile-unusable` (warn, `YAD-CFG-006`) | a route's value is not a skill name |
| `skills:unknown-profile` | the route is one this release does not have |
| `skills:profile-unknown-step` / `skills:profile-review-step` | the same two checks as above, for a route's line |
| `skills:off-route` | the route never walks that step (`architecture` on `spike`), so no epic reaches it |
| `skills:bound` (ok) | the summary: how many steps are bound, how many to more than one skill, and how many for one route only |

`yad skill list` marks the same lines with a red `!`, so a binding that does nothing is visible where
you go to look at bindings rather than only in the health check.

`bind` refuses an id that is not shaped like a step id — lower-case letters, digits and dashes. That
is a shape check and not a list of known steps: `release` goes through with a warning, because your
file wins.

**A file that does not parse stops a write, and only a write.** `yad skill bind` and `yad skill unbind`
read the whole document before editing it, so writing over bytes they could not read would delete every
binding the file holds. They refuse and say so. `yad next` keeps working — it treats an unreadable file
as an empty one, because a command whose job is to say what to do next must still answer.

**Shape review gates** are the one thing `yad skill bind` refuses outright rather than warning about,
because a binding on one would record a decision that never happens. Bind the step being reviewed
instead: `architecture`, not `architecture-review`. `engineer-review` is not one of them — it is a
Build step in its own right, the locked human merge gate, and it has a skill, so it can be bound.

### Recommended skills: the catalogue

The three recommended pools in the [toolbox](#the-toolbox) — BMAD-METHOD, ECC and mattpocock/skills —
hold dozens of skills each. Install all three and your agent chooses between hundreds of descriptions.
**The recommendation catalogue** narrows that down: for each step, a few named skills a person read and
judged a good fit, each with a one-sentence reason (E52).

```bash
yad skill recommend                  # every step's picks, with the bind command for each
yad skill recommend architecture     # one step
yad skill recommend --profile spike  # the commands carry --profile spike
```

| Rule | What it means |
|---|---|
| **It recommends; it never binds** | Nothing changes until you run the printed `yad skill bind` command. `yad skill list` shows the picks only for steps still on the engine's default. |
| **The pool skill first, yadflow's skill last** | yadflow's own skill writes the artifact where the review gate looks, locks the contract and updates the ledger. A pool skill does not know how to. So each suggestion is a chain: the pool skill shapes the thinking, then yadflow's skill writes the result. Each extra skill is another model run. |
| **Its own version** | The catalogue has its own `version` and `checked` date, separate from yadflow's version, and every command that shows it prints its age. It ships inside yadflow — no download, no cache file — so a new list arrives with a yadflow release. |
| **Every entry is vetted** | Each entry has the same record as a toolbox tool: the licence read from the pool's `LICENSE` file, the official source, the release tag, and the exact `SKILL.md` at that tag, so the name was read from the real repository. The release check refuses to publish while any record is older than 180 days. |
| **Some picks carry a note** | A `note:` line says what to know before binding one: an install profile it needs (some ECC skills are only in its `developer` profile), or a file it writes of its own. |
| **Replacing yadflow's skill is flagged** | If a step runs a pick and yadflow's own skill does **not** run last (the pick alone, as in `yad skill bind epic bmad-prd`, or after it), the row says so: the last skill's output is the artifact, so yadflow's skill does not file it where the review gate looks. A pick bound under its plugin name (`ecc:contract-first`) counts as the same skill. |
| **Install the pool first** | A pick marked `?` is not installed here. `yad toolbox list` shows each pool's install commands. |

## The toolbox

yadflow can use some tools it does not ship. **None is required: every one has a fallback**, so a
missing tool makes yadflow do less, never stop. The toolbox is the one list of them. It ships inside
yadflow and moves with each release. A Product records which of them its team uses, and adds its own,
with `yad toolbox add` / `remove` ([below](#choosing-the-teams-tools)).

```bash
yad toolbox          # the same as: yad toolbox list
yad toolbox --json   # every field, plus what was found here
```

| Group | Tools | What it means |
|---|---|---|
| core | Repomix, Spec Kit, Impeccable | in use by default; offered by `setup`, `check`, `update` and `join` (E85) |
| recommended | BMAD-METHOD, ECC, mattpocock/skills; Graphify; Docker MCP Toolkit; Plannotator; Unity MCP (AI Game Developer, the default); Unity MCP (MCP for Unity, the fallback) | the three are pools of skills and agents you may bind to a step; Graphify (Graphify-Labs/graphify, PyPI `graphifyy` — two y's) builds the code layer of `yad brain`, which runs it with its LLM pass off, and without it the brain holds the work items only (E176); Docker MCP Toolkit is a gateway that runs other MCP servers as containers, found by its `MCP_DOCKER` server (#361); Plannotator (backnotprop/plannotator, Apache-2.0 or MIT) is a local review page and Inbox for agents, found by its `plannotator` program, its `plannotator` plugin or its `plannotator-inbox` MCP server. yad never calls it: when a Product chooses it (`yad toolbox add plannotator`) and it is found here, the agent may post what yad tells the person into the Inbox (EP-plannotator-review). Connecting it is all yours: you run the pinned, signature-checked script `curl -fsSL https://plannotator.ai/install.sh | bash -s -- --version v0.29.3 --verify-attestation --skip-claude-plugin` (besides the program, it installs Plannotator's skills and slash commands and writes its hooks into the other agents it finds; `--verify-attestation` needs `gh`), add its marketplace (`claude plugin marketplace add backnotprop/plannotator`), install the plugin (`claude plugin install plannotator@plannotator`, not pinned), and restart your agent. The program alone counts as found, though the agent's Inbox tool comes from the plugin, so an agent posts only when its session has that tool. Set `PLANNOTATOR_SHARE=disabled`, since a share link sends the page to Plannotator's host, and never put a secret in an Inbox message; Unity MCP (CoplayDev/unity-mcp) drives the Unity Editor, found by its `UnityMCP` server and set up by the person inside the Editor, and `yad-implement` uses it in a Unity code repo to compile, read the console and run tests, or asks the person for the console errors without it (#321). Unity MCP (AI Game Developer, IvanMurzak/Unity-MCP) is the **default** Unity tool, and MCP for Unity the fallback, used only where it is installed and AI Game Developer is not (E175). `yad-implement` works with one of them for a whole task. When neither is installed, it asks the person once and, on a yes, helps: it runs `npx unity-mcp-cli@1.11.1 install-plugin . --plugin-version 1.11.1` and `npx unity-mcp-cli@1.11.1 setup-mcp claude-code . --transport stdio` (a local server, no cloud key) from the Unity repo, then the person sets **Custom** (local) mode and the **stdio** transport in the Editor's AI Game Dev window — its default Cloud mode sends Editor data to ai-game.dev, and with the default transport the Editor's own server blocks the agent's — and restarts the agent. It finds it by its `ai-game-developer` server, checks each edit compiles with `npx unity-mcp-cli@1.11.1 compile .` while the person's Editor is open (with none open it would start a hidden Unity, so it asks instead), and uses only its read and test tools (`rql-schema`, `rql-query`, `tests-run`). Never pushed |
| connector | Figma, Pencil, OpenPencil, Playwright, Cypress, pytest, Maestro, DeepTutor | the tools a Product connects with `yad-connect-design`, `yad-connect-testing` and `yad-connect-learning` |

Each entry records:

| Field | Meaning |
|---|---|
| `role` | what yadflow uses it for |
| `licence`, `source`, `checked` | its licence, its own repository or docs, and the day its facts were checked there |
| `install` | the documented install commands, each typed `plugin`, `npm`, `python` or `script`. A tool set up inside a desktop app has none, and `manual` links the vendor's steps |
| `detect` | what shows it is here: skill names or prefixes, a plugin, an MCP server name, a program on PATH, or `npx` for a tool fetched on demand |
| `versions` | a known-good range, or `null` when no bound has been tested yet (all of them, for now). A range uses full versions (`>=3.0.0 <4.0.0`, `^3.2.0`, `~1.4.0`); a partial one such as `~1` is refused, and `<4.0.0` also keeps out 4.0.0's own pre-releases |
| `fallback` | what yadflow does without it |
| `records` | the exact line a skill writes when it did not use the tool (`speckit: not-installed`); see [what a skill does when its tool is missing](#what-a-skill-does-when-its-tool-is-missing) |
| `recordsElse` | only on Spec Kit: the one case that records another line — a light spec, which never runs Spec Kit and records `speckit: not-used` (#348) |

**How a tool is found.** The toolbox reads the same answer as `yad detect`, and looks for a program by
reading the `PATH` folders. It starts no program, installs nothing and uses no network. Repomix counts
as `available` whenever `npx` is there, because yadflow runs it through `npx repomix@1.18.1` — the vetted
version, never `@latest` (see "Every tool is vetted" below). An MCP
server is matched by its name only, because its settings are never read: a server another package
registered under the same name (common for `playwright`) is counted as found. A tool found only
through a Claude Code plugin your settings turn off shows as **installed, but its plugin is turned
off**, with its fallback: the agent does not load it. A program is looked for in the absolute folders
of `PATH` only; an empty or relative entry means "wherever yad ran", which is not an install. On
Windows, absolute means a drive and a root (`C:\tools`) or a share (`\\server\share`); `\tools` and
`D:tools` are not, and an entry in double quotes is read without them.

**A version outside the range warns; it does not switch the tool off.** The tool is still used, and the
list says which range is known to work.

**Every install command was checked against the tool's own repository or docs**, never guessed from a
package name: npm `ecc`, for example, is an unrelated crypto library, and ECC's package is
`ecc-universal`. Where no official command exists — Cypress and pytest have no official MCP server
that runs local tests — the entry says so and links the vendor's docs instead.

**Plannotator** (`plannotator`, recommended) is a local review page and Inbox for agents: plan review, line
notes on a file (`/plannotator-annotate`), a PR review (`/plannotator-review`), and the Inbox above. It is not
used until the team adds it (`yad toolbox add plannotator`). It counts as found here when the `plannotator`
program is on PATH, the `plannotator` Claude Code plugin is enabled, or an MCP server named `plannotator-inbox`
is set up. The program alone gives an agent no Inbox tool: that comes from the plugin or the server. `yad toolbox connect plannotator` hands **every** step to the person, each with its reason: the
install script from plannotator.ai, told to fetch the vetted release of the program (`--version v0.29.3`) and to
check that program's signed build attestation (`--verify-attestation`, which needs `gh`); the script itself is
not pinned. It installs the program and
Plannotator's skills and slash commands, and writes its hooks into the other agents it finds. Then the
marketplace and the plugin (`claude plugin marketplace add backnotprop/plannotator`, `claude plugin install
plannotator@plannotator`): the plugin is not pinned to the vetted release, and its hooks run on the agent's
events. Then a restart of the agent. Without it nothing changes: hand-offs, halts and review notices stay in the chat. Set
`PLANNOTATOR_SHARE=disabled` (see [the Inbox's privacy notes](#the-plannotator-inbox-the-inbox-field)).

### Choosing the team's tools

A Product records which toolbox tools its team uses in **`.sdlc/toolbox.json`**. Commit it, so everyone
shares one answer. Nothing in this section installs a tool or starts a program: `add` prints the install
command, and you run it.

```bash
yad toolbox add bmad-method      # use a shipped tool here; prints how to install it
yad toolbox remove spec-kit      # stop using one (yad-spec then writes the spec files by hand)
yad toolbox add doclint --custom --role "lints the docs" --fallback "the docs are not linted" \
  --detect bin:doclint --install "npm: npm install -g doclint"     # a tool of your own
yad toolbox check                # the tools this Product uses that are not ready on this machine
```

**In use by default:** the three core tools, and the connector the Product already connected — the
`tool` that `design.json`, `testing.json` or `learning.json` names. Every other tool is listed but not
in use. `add` and `remove` write only a difference from that default, so the file stays short:

```json
{
  "schemaVersion": 10,
  "shipped": { "bmad-method": "use", "spec-kit": "skip" },
  "custom": [
    { "id": "doclint", "role": "lints the docs", "fallback": "the docs are not linted",
      "detect": { "bins": ["doclint"] }, "install": [{ "type": "npm", "command": "npm install -g doclint" }] }
  ]
}
```

| Part | Meaning |
|---|---|
| `shipped` | a shipped tool's id → `use` (used here, though not by default) or `skip` (not used here, though it would be by default) |
| `custom` | the team's own tools. Each needs an `id` (lower-case words joined by `-`, not a shipped tool's id), a `role`, a `fallback` and a `detect`; `name`, `install` and an https `source` are optional |
| `detect` | what shows the tool is here, as in a shipped entry: `skills`, `skillPrefixes`, `plugins`, `mcp`, `bins`. On the command line: `--detect skill:<name>,prefix:<start>,plugin:<name>,mcp:<server>,bin:<program>` |

- **Where it runs.** `add` and `remove` write the Product's file. Run them from the Product, from inside
  a code repo it registers, or with `--dir <the Product>` (the Product folder itself, as for every
  Product command); anywhere else they refuse. `list` and `check` look for tools at the top of what you
  run them in, or of what `--dir` names — your git checkout (a worktree counts as its own), a registered
  repo in a monorepo, or the Product, whichever is deepest (a code repo's own skills count), and read the choices from the
  Product that folder belongs to. With no Product, they show the defaults and say why none was found.
- **A program is a name.** `bins` holds program names looked up on `PATH`, never paths: a `/` or `\`
  is refused, so the shared file cannot make a teammate's `check` look at a file it chose.
- **`remove` does not disconnect.** Removing a connected tool such as Figma marks it unused in the
  toolbox; `design.json` still connects it, and `yad-connect-design` changes that.
- **A broken file is never written over.** If `toolbox.json` does not parse, `add` and `remove` refuse
  and leave it as it is; `list` and `check` warn and show the defaults. A line that does nothing — a tool
  this release does not ship, a choice other than `use` or `skip`, a custom tool that is incomplete,
  malformed, listed twice or uses a shipped tool's id — is ignored, and `yad doctor` names it (`toolbox`,
  warn, `YAD-CFG-007`). `yad toolbox remove <id>` clears whatever the file holds under that id, and
  `add <id>` clears a custom entry that wrongly uses a shipped tool's id; an entry with no id, or an
  empty one, is fixed by hand. Both offer an undo only when the tool's use really changed.
- **`check` never fails.** It names each tool this Product uses that is missing, turned off in your
  Claude Code settings, or outside its known-good versions, with the install command and what yadflow
  does without it, and exits 0. `yad doctor` does not report missing tools.
- **Setup, check, update and join offer the same check (E85).** `yad setup` has a Toolbox step after the
  optional-tools step, so a connector chosen there counts. `yad check` and `yad update` end with a
  Toolbox section, and `yad join` with one read from the Product it just cloned — a new teammate is the
  one most likely to miss a tool. Each prints what `yad toolbox check` prints — `check` and `update` look
  for tools in the same place as `yad toolbox check` (the top of what you run them in, or of what `--dir`
  names), so from a code repo its
  own skills count, and read the choices from that repo's Product — then says that
  nothing is installed without asking: the agent can connect a tool for you, after your yes, with
  `yad toolbox connect <id>` (E165). Join leaves out the advice to `yad toolbox remove` a tool: it writes the
  team's file, and one machine lacking a tool is no reason to change what the whole team uses. None of them runs a program, writes a file for it, or changes its exit code. Their
  `--json` answer gains `toolbox: { used, findings, problems }` — the tool ids in use, the same
  `findings` as `yad toolbox check --json`, and any line of `toolbox.json` that does nothing. Each finding
  has `connect` (E165): `yad toolbox connect <id> --json`, the command the agent offers, for a shipped
  tool that is missing; `null` for a plugin turned off (turn it on with `/plugin`), for a team's own
  tool (yad has no recipe for it), and for a tool found outside its known-good versions (connecting
  finds it already here, and `--verify` reads no version; no shipped tool has a range yet). If the
  check itself cannot run, the command still finishes, warns, and answers `error: "could not check"`.

### What a skill does when its tool is missing

Every skill that uses a toolbox tool has a section named **When a tool is missing** (E87). It lists
each tool the skill uses, when to use it, and what the skill does instead — the fallback — in the
toolbox's own words. The skills are `yad-spec` (Spec Kit), `yad-ui` (Impeccable, Figma, Pencil, OpenPencil),
`yad-connect-repos` and `yad-backfill` (Repomix), `yad-test-cases` and `yad-connect-testing` (the
testing connectors), `yad-connect-design`, and `yad-learn` and `yad-connect-learning` (DeepTutor).

- **The skill asks yad, not its own guess.** It runs `yad toolbox list --json` and reads its tool's
  entry, run where the tool runs (`--dir <the code repo>` for work inside one, so tools installed
  there are found). A core tool is used when the entry says `used: true` and its state is `installed` or
  `available`. So one rule decides for every skill, and a plugin turned off in Claude Code counts as
  not ready (`disabled`), like a missing one. If yad cannot answer (it is not installed there, or the command fails), the skill uses its
  own check, as before. yad does not see every way a tool can be set up (an older Spec Kit with only its
  `.specify/` folder, say), so when yad says `missing` and the skill's own check finds the tool, the
  skill uses it — but never when the team chose not to.
- **No Product, no team choice.** The choices come from the Product. If yad finds none (a code repo
  beside the Product with no workspace file), the answer's `product` is null, a skipped tool shows as
  used, and the skill says so.
- **A team's choice is followed.** After `yad toolbox remove spec-kit`, `yad-spec` writes the spec files
  by hand even on a machine where Spec Kit is installed. The commands do not read the choice yet:
  `yad setup` and `yad repo refresh` still pack with Repomix after `yad toolbox remove repomix`.
- **A connector follows its Product file.** Figma, Playwright, DeepTutor and the rest are used when
  `design.json`, `testing.json` or `learning.json` connects them, as before, so a skill whose tools are
  all connectors does not ask `yad toolbox list` at all. `yad toolbox remove figma`
  does not change that; `yad-connect-design` does.
- **The skill records it.** Where a skill writes a line when the tool was not used, the line is the
  entry's `records`: `speckit: not-installed`, `impeccable: not-installed`, and
  `source: repomix-unavailable` (written by `yad-backfill` in a spec's frontmatter and by `yad-connect-repos`
  in `repos.json`; `yad setup` writes `source: repomix` whether or not it packed, and `yad repo refresh`
  never changes `source`). It means the
  tool was not used, whatever the reason — except where the entry's `recordsElse` names another case:
  a light spec (#348) never runs Spec Kit and records `speckit: not-used`. The skill also tells you which tools it used and why.
- **The toolbox owns the words.** To change a fallback, change `cli/toolbox.mjs` and run
  `node scripts/skill-fallbacks.mjs`, which rewrites every section and takes it out of a skill no tool
  names any more. The section ends with the line `<!-- end: When a tool is missing -->`, and the script
  replaces only the lines from the heading down to that marker, so nothing else in the skill is touched.
  It refuses a section without the marker (one written by hand), a second copy, a marker with no
  heading, or a code fence that never closes, and says what to delete or close before running it
  again. As a last check it refuses any write after which the file would hold a second line that looks
  like the heading or the marker (for example one quoted in a code block). A test fails when a section and the toolbox
  disagree, or when a skill has the section but no tool names it.

**Skills that need the `yad` command (#244).** Each skill that runs a `yad` command starts with a short
block, right after its `# ` title, between `<!-- generated: yad-cli … -->` and `<!-- end: yad-cli -->`. It
tells the agent to run `command -v yad` (in PowerShell, `(Get-Command yad -ErrorAction
SilentlyContinue).Source`) before the first `yad …` command. When that prints nothing, the agent stops and
offers `npm install -g yadflow@latest` or `npx -y yadflow@4 …`, because the CLI is what enforces the
approvals. The words live in `cli/skill-yad-cli.mjs`, which also holds the one rule for which skills get the
block: a `yad <command>` in the skill's own words, not counting its frontmatter, the blocks yad generates
or the "When a tool is missing" section. A short list there, with a reason for each, names skills that
only mention a command another skill runs. To change the words, edit that file and run
`node scripts/skill-yad-cli.mjs`; `--check` changes nothing and exits 1 when a block is missing or stale.
The script refuses a skill whose markers it cannot trust (two of either, or an end before a begin) and a
skill with no `# ` title, and says what to fix. A test fails when a skill's block differs from the source,
when a skill that runs `yad` has none, or when a skill that runs no `yad` has one.

Not covered: CodeRabbit (the AI reviewer `yad-engineer-review` wires) and `gh` / `glab` (the GitHub
and GitLab programs several skills call) are not in the toolbox, so no skill declares a fallback for
them yet.

### Every tool is vetted

Before a tool goes into the toolbox, yadflow checks two things and writes down the proof:

- **The licence.** Read from the tool's own `LICENSE` file. A closed tool (Figma, Pencil, Cypress Cloud)
  has no licence file, so the proof is the vendor's own terms page.
- **The source.** The tool comes from its owner's official repository or docs, and each package an
  install command names (an npm or PyPI package) points back to that source.

Each tool's record — `vetted` in `yad toolbox list --json` — holds the day this was done
(`vetted.on`), where the licence was read (`licenceFrom`), the source, the release on that day, and the
packages with their versions. `yad toolbox list` prints `licence MIT, vetted 2026-10-02` under each tool.

Vetting is redone before it goes stale. A test fails while any tool lacks a complete record, and the
release check (step 8) refuses to publish while any record is older than **180 days**. It does not check
maintenance, known vulnerabilities or which versions work: those are not part of a vetting record.

A tool your team adds with `yad toolbox add --custom` is yours to vet; its `vetted` is `null`.

**Repomix runs at the vetted version.** yadflow runs `npx repomix@1.18.1` — in `yad setup`,
`yad repo refresh` and `yad repo pack` (which the skills that pack code call) — never `@latest`, and the global-install line
`yad toolbox list` prints is pinned the same way (`npm install -g repomix@1.18.1`). A new Repomix release reaches you
only after it is vetted and a yadflow release moves the version.

## The local setup script

The **local setup script** is the list of steps that gets a team member's machine ready for this project, and keeps it ready after each update (E185). A team member's AI agent follows it on that person's own machine.

**Where it lives.** Two committed files in the Product:

| File | What it is |
|---|---|
| `.sdlc/local-setup.json` | The steps, as data. `yadflow` holds yadflow's own steps; `team` holds the steps your team added. |
| `LOCAL-SETUP.md` | The same steps as text, between yad's markers. An agent can follow it even with a yad too old to know `yad local-setup`. Your own text outside the markers is kept. |

**When it is written.** `yad setup` (and so `yad new` and `yad init`) writes it. `yad update` and `yad check --fix` rewrite yadflow's steps and never touch your team's. A project set up before this release gets both files on its next `yad update`, like any other new file. A file that does not parse is never rewritten: yad warns and leaves it, so no team step is lost.

**What each step holds.**

| Field | Meaning |
|---|---|
| `id` | A short name: lowercase letters, digits and dashes. |
| `title` | What the step does, in a few words. |
| `purpose` | Why the step is needed. |
| `impact` | What it changes for the person — so they can judge whether it affects their work. |
| `when` | `required` or `optional`. |
| `commands` | What to run. yad never runs these: the agent runs them after the person says yes. |
| `check` | How to tell the step is already done here. For yadflow's steps it is a check yad does itself. For a team's step it is a command that yad shows and never runs. |
| `verify` | The command that confirms the step worked. |
| `person` | `true` when only the person can do it (a login, a signing key). |
| `addedBy` | For a team step: the git name of whoever added it with `yad local-setup add`. |

**yadflow's own steps** come from what the Product records, never from one machine:

| Step | Added when | Done when |
|---|---|---|
| `yadflow-cli` — install yad at this release or later | always | `yad --version` is that release or later |
| `platform-login` — sign in with `gh` or `glab` (yours, not the agent's) | the Product uses GitHub or GitLab | the CLI is signed in to the Product's host |
| `ledger-hook` — the pre-commit ledger guard in your clone | the ledger is verified | `yad doctor` shows the hook installed |
| `commit-signing` — sign your commits (yours) | the ledger is verified | `yad signing check` finds nothing to set up |
| `tool-<id>` — one per tool your team uses ([the toolbox](#the-toolbox)); its command is `yad toolbox connect <id> --json`, the tool's own recipe (E165), or your team's install command for a tool of your own | the tool is in use | `yad toolbox check` finds it |

Each step has a **hash** of its `commands`, `check` and `when` — not its wording. A step's hash changes only when what it runs changes, so rewording a purpose does not ask everyone again.

**The CLI version never goes down.** The `yadflow-cli` step asks for this release, or for the version the file already asks for when that is newer. So a member whose yad is older than the team's can run `yad check --fix` without lowering what everyone is told to install.

**"Vetted" is never read from the file.** Anyone who can merge to the Product can edit `yadflow[]`. A yadflow step counts as yadflow's own only when its id and hash are what this yadflow writes for this Product. A file written by another yadflow version is compared with its own CLI version, so a member whose yad is newer or older still sees yad's CLI step as yad's. Any other yadflow step is shown as **not vetted** (when the file says another catalogue wrote it, the answer adds that this is possible, and never says more), and its state is `ask`: its check came from the file too, so it never decides what the agent is told. `yad update` rewrites it. A file asking for a CLI version below the first release that writes this file was edited by hand: that step is not vetted either. `LOCAL-SETUP.md` is text anyone can edit; the answer an agent trusts is `yad local-setup list --json`.

**What a step may hold.** A step whose words hold `<!--`, `-->` or `--!>` (browsers also end a comment there) is refused (listed as a problem and left out), because it could make a second marker line in `LOCAL-SETUP.md`. Each command, check and verify line is one line, with no control character, no direction-changing one (such as U+202E) and no format or separator character (a zero-width space, a soft hyphen, a tag character), any of which could show a reviewer one command while the agent runs another. The view shows each command exactly as written, in a code block longer than any run of backticks inside it, so an agent that copies from `LOCAL-SETUP.md` runs the same command as the JSON. A team step's `check` is `{ "run": "<one command>" }` and nothing else.

**This machine's steps, after each command.** `yad setup`, `yad update`, `yad check` and `yad join` end with a **Local setup (this machine)** section: the steps not done here, the team steps to check with you, and, on a line of its own, any yadflow step yad did not write (not vetted). Under `--json` it is `localSetup: { pending, ask, unvetted, error }`: `pending` and `ask` are step ids, and `unvetted` names the `ask` steps under `yadflow` that yad did not write; `error` is `null`, or why the committed script could not be read (`does not parse`, `is not a JSON object`, or `could not read`). While your team steps on disk differ from the committed ones, `yad update --open-pr` leaves `LOCAL-SETUP.md` out of its PR: it goes with your own commit of the JSON.

**Why yad runs no team check.** The file is committed, so anyone who can merge to the Product can edit it. If yad ran a team's check every time it listed the steps, that person could run a command on every member's machine. So a team step is always `ask`: the agent shows the check and the commands, and runs them only after the person's yes.

**This machine's answers.** What a person did with each step is kept on their machine, in `.git/yad/local-setup-done.json` (in git's own folder, so never committed; every worktree of one clone shares it, so two worktrees on branches whose steps differ replace each other's answer for that step). `yad local-setup done <id>` records a step as done, and `yad local-setup skip <id> --reason "<why>"` records a no. Each answer is tied to the step's hash, so when a step's commands, check or `when` change, the old answer no longer counts and the step is asked again. A change to its words alone asks nothing. The states:

| State | Means |
|---|---|
| `ok` | yad's own check passed on this machine. |
| `pending` | yad's own check failed. `done` is refused until it passes (it runs the named steps' checks, even for a step you skipped). |
| `done` | You did a step yad cannot check (a team step, or one yad did not write). |
| `ask` | Such a step, not answered for as it is now. |
| `skipped` | You said no to the step as it is now. This wins over a check. |

`list --json` adds `recorded` (an answer for the step as it is now), `changed` (an answer for an older form only), `seen`, and for a skipped step its `reason`. The machine section says which steps changed and which you said no to; under `--json` it adds `skipped` and `changed`. `yad doctor` warns about the steps waiting (from the same cheap reading as `yad guide`) and about a record it cannot read. A record that cannot be read counts as empty: delete it, and the steps are asked again.

**Your team's steps.** A step only your project needs (copy `.env.example` to `.env`, start `docker compose`, use the Node version in `.nvmrc`) is added with `yad local-setup add --from <step.json>`, and taken out with `yad local-setup remove <id>`. A step stays readable: a title of one plain line up to 120 characters, a purpose and an impact up to 600, at most 10 commands of up to 500 characters each, and nothing hidden in any of them (no invisible or direction-changing character, no variation selector). In `LOCAL-SETUP.md`, a step's HTML is written as text. A step is committed and shown to every member, so any text that looks like a secret is refused: a token, a password, secret, token or key given a literal value, a password in a URL or after `--password` or `-p`. Name where the value comes from instead (`$API_KEY`, the team's vault); a name for where a value is (`TOKEN_URL`, `PASSWORD_FILE`) is fine. A development default in a URL (`postgres://dev:devpass@localhost/db`) counts as a password too: put it in `.env.example` and have the step copy that file. `add` reads the script strictly first, so one that does not parse is refused, never replaced. It writes the JSON and the view together and never commits; until you commit, `yad local-setup list` (which reads what is committed) does not show the step. While the team has none, the machine section of `yad setup` and `yad update` ends with one line saying how to add them. A step the script holds but yad leaves out (it breaks a rule) is said in that section too, and `yad local-setup list` says why. A tool of the team's own takes the same limits when `yad toolbox add` enters it, since it becomes a step; a tool already in `.sdlc/toolbox.json` keeps working, and only its step is left out (with a warning) when its words break a limit.

**After a pull.** A teammate's `yad update` or `yad local-setup add` reaches your clone with your next `git pull`. git's `post-merge` hook (after `git pull`, `git merge`) and `post-rewrite` hook (after `git pull --rebase`; never after `git commit --amend`) run yad's notice script, which prints one line when the pull changed the script: `yad: the pull brought N local setup step(s) to look at (ids…) — run yad local-setup`. It names only the steps that are new or changed and that you have not answered as they are now. It only prints: it runs no step, reaches no network, never fails the pull, and says nothing on any error. The script is yad's own, copied from its package into your clone's git folder (`.git/yad/local-setup-notice.mjs`), never a file of the Product's: a pull never changes that folder, so a pull can never make your machine run code the pull brought. It works for a Product in a subfolder of its repo (in a linked worktree too), and for the pull that brings the script at all. When the team has turned it off, even a copy run by a hand-added line says nothing. A `git fetch` then `git rebase` that only moves the branch forward, and a rebase that drops every commit of yours, run no hook, so nothing is said there. `yad check --fix` (and setup, update and join) installs the copy and both hooks in each clone, in either ledger mode, by the pre-commit hook's rules: a hook of your team's own, or `core.hooksPath`, is left alone, and `check --fix`, `update` and `yad doctor` print, in one line, what to add; once that line is in the team's hook, `yad doctor` counts it as installed. `YAD_HOOK_DISABLE=1` silences it once; `"localSetupNotice": false` in `.sdlc/product.json` turns it off for the team, and yad then removes its own copies. `yad doctor` shows the row `local-setup-hook`.

**The agent's part.** When `yad setup` or `update` says the team has no steps of its own yet (or the person asks), the agent looks for what a member's machine needs for this project that the list does not cover yet (a `.env.example`, `docker-compose.yml`, `.nvmrc`, `make setup`, the README's setup section) and proposes each as a step, with its commands word for word. It says that a step they accept is committed and offered to every member's agent, adds only the steps the person says yes to, with `yad local-setup add`, and never puts a secret value in one. The `local-setup` rule (in `AGENTS.md` and `yad guide --json`) also tells the agent to go through the waiting steps one at a time. For each step, it says why the step is needed, what it changes for the person, and whether it is required, and whether it is the team's or not vetted. It shows the step's commands word for word, and runs them (unless the step is the person's) only after a yes. A `person: true` step (a login, a signing key) is the person's to run: the agent hands it over and waits. Then the agent runs the step's `verify` command and `yad local-setup done <id>`. On a no, it runs `yad local-setup skip <id> --reason "<their words>"`.

## What is installed

`yad detect` answers one question: which skills, agents, MCP servers and plugins could an agent use
here? (An **MCP server** is a program an agent talks to for extra tools. A **plugin** is a bundle that
installs several of these at once.) It looks in two places, and says which one each item came from:

| Scope | Where | Who has it |
|---|---|---|
| `project` | inside this folder — `.claude/`, `.agents/`, `.cursor/`, `.gemini/`, `.codex/`, `.zencoder/`, `.opencode/`, `.mcp.json` | everyone who clones the folder |
| `user` | your home folder — `~/.claude/`, `~/.agents/`, `~/.cursor/`, `~/.gemini/`, `~/.codex/`, `~/.claude.json` (including the servers it keeps for this folder alone) | you only |

```bash
yad detect           # grouped by place, a few names each
yad detect --json    # every item: kind, name, scope, where, agents, version, hash, plugin
```

What it reads, per agent (checked against each agent's own documentation on 2026-09-30):

| Agent | Skills | Agents | MCP servers |
|---|---|---|---|
| Claude Code | `.claude/skills/`, `~/.claude/skills/`, installed plugins | `.claude/agents/`, `~/.claude/agents/`, plugins | `.mcp.json`, `~/.claude.json` (yours, and this folder's), plugins |
| Codex CLI | `.agents/skills/`, `~/.agents/skills/` | `.codex/agents/*.toml`, `~/.codex/agents/*.toml` | `[mcp_servers.<name>]` in `.codex/config.toml`, `~/.codex/config.toml` |
| Cursor | `.agents/`, `.cursor/`, `.claude/`, `.codex/` `skills/`, in the folder and in `~` | `.cursor/agents/`, `~/.cursor/agents/` | `.cursor/mcp.json`, `~/.cursor/mcp.json` |
| Gemini CLI | `.gemini/skills/`, `.agents/skills/`, in the folder and in `~` | `.gemini/agents/`, `~/.gemini/agents/` | `mcpServers` in `.gemini/settings.json`, `~/.gemini/settings.json` |
| GitHub Copilot, Zencoder, opencode | the project folders yad installs into | — | — |

Four rules it keeps:

- **It only reads.** No file is written, no folder is made, no program is run and no network is used.
  It is worked out fresh every time; nothing is saved.
- **An MCP server is named, never described.** Its entry holds a command, arguments, a URL, headers and
  environment variables, and those often carry a token. Only the name is read out. Your home folder is
  shown as `~`, never as its full path. In the terminal, a name holds no character that could move the
  cursor, recolour the screen, reorder the line or hide itself: each is printed as `?`. `--json` hands
  names to a program unchanged, apart from JSON's own escaping.
- **A file it cannot read is reported, not guessed.** A JSON file it reads — an MCP list, the plugin
  list, a plugin's own files, a settings file that turns plugins on or off — that does not parse, or is
  too big to read, is listed under `problems` (by place and reason only), and everything else is still
  listed. So is a `mcpServers` that is not an object, and a plugin whose `plugin.json` names an MCP
  file outside the plugin, one that is not there, or the plugin folder itself (the path it gave is
  never shown). Gemini CLI's
  `settings.json` may hold `//` and `/* */` comments, because Gemini CLI allows them; the other JSON
  files are read strictly, as their agents read them.
- **Codex's `config.toml` is read for keys only.** Every value is skipped whole — a multi-line list, a
  `"""` string, an inline table — so text inside a value is never taken for a server name. A reader of
  keys cannot tell a broken file from a good one: a `config.toml` Codex would refuse may still list the
  keys it holds, and is not reported as a problem.

The same skill name in several places is listed once per place, with a count at the end. Which copy
an agent actually loads is that agent's own rule; `yad detect` does not decide it. A Claude Code plugin
shows `(disabled)` when your settings turn it off — the folder's `.claude/settings.local.json` first,
then its `.claude/settings.json`, then `~/.claude/settings.json`, as Claude Code decides it. A plugin
installed for another folder is left out. A plugin's `scope` is `project` only for Claude Code's
`project` scope, which lives in the folder's own settings; its `local` scope is yours alone, so it
shows as `user`.

The newer-version check that other `yad` commands run at the end is skipped for `yad detect`, so the
command makes no network call and writes no cache file.

## Grouping: the `theme` tag

A **theme** is a free label you put on an epic to say which group of work it belongs to. Write it in
`epic.md`, next to the other frontmatter keys:

```markdown
theme: checkout-revamp
```

That is the whole feature. There is no list of allowed themes, nothing to register first, and no
command to run. Any word or short phrase in any language does. Most epics have no theme, and that
is normal — leave the key empty.

The theme is what this method has **instead of a level above the Epic**. The ladder stays Product →
Epic → Story → Task. Grouping is a label, not a rung you have to create and keep in step. If you later
move to a tracker that has an Initiative level, a theme maps onto one.

Four things are worth knowing:

- **One tag, not a list.** `theme: [checkout, billing]` is read as **no theme at all**, so the epic
  drops out of every grouping. `yad doctor` reports it (`theme:unreadable`).
- **No `#` in the value.** The commands print the tag as `#checkout-revamp`, but that `#` is decoration
  on the screen. The header reader cuts a `# comment` (a `#` with a space or tab before it, outside
  quotes, #618), so `theme: checkout # the big one` is `checkout` and `theme: #checkout` is no theme at
  all. A `#` it keeps — `theme: checkout#big` or a quoted `"checkout # big"` — is part of the tag: it
  still reads and groups, but only with other epics carrying that exact text. `yad doctor` reports both
  (`theme:commented`): a kept `#`, and a value that is only `#tag`.
- **Spelling is the grouping.** `checkout-revamp` and `Checkout Revamp` are two themes, not one.
  `yad doctor` reports a theme spelled more than one way (`theme:variants`) so it does not split a
  group in silence. Copy the spelling from an epic already in the group.
- **Set it when you write the epic.** The epic review gate is bound to a hash of `epic.md` without its
  `status:` line, so editing any other frontmatter key — the theme included — after the gate has been approved drops
  that approval as stale and the step has to be approved again. This is not new to themes; it is how
  every edit to an approved artifact behaves. Before the gate, edit freely.
- **A child gets a copy, not a link.** When `yad-change` opens a change or defect epic off a parent, it
  writes the parent's theme onto the new epic. A brownfield stub minted by `yad-stub` normally has
  none: it is captured from code that already exists, so there is nobody to ask which group it is in. Nothing works it out afterwards, so if you add a theme
  to a parent later, add it to the children too.

Where it shows up: `yad next` prints it beside the epic id (`Epic EP-cart #checkout-revamp`), in the
single-epic view and in the several-epics roll-up. `yad thread` with no argument prints each thread's
theme beside its id, and `yad thread <epic>` prints it on each node and carries it in `--json`. It lives only in `epic.md` — there is
no copy in any ledger file, so no file shape changed and there is nothing to migrate.

## Where a step stands: the step states

`yad next`, `yad gate status` and the `yad-status` skill all report a step by one word. There are eight, and
`epics/<epic>/.sdlc/state.json` holds the same word in each step's `status`.

| State | Meaning | The chain continues past it |
|---|---|---|
| `todo` | Not started | no |
| `in_progress` | Being worked on | no |
| `in_review` | Its review gate is open | no |
| `done` | Completed here | yes |
| `skipped` | You chose not to do it — `yad skip` writes this | yes |
| `deferred` | You will do it, later — `yad defer` writes this | yes |
| `satisfied` | Done elsewhere — a change-epic inheriting its parent's artifact | yes |
| `blocked` | Cannot proceed, and **not by your choice** | no |

The bottom four carry a `record` saying why: `{ "reason": …, "by": …, "date": …, "link": … }`. Only
`reason` is required. A skip with no reason is the thing the whole design refuses — a recorded skip is
not a hole in the audit trail, it IS the audit trail — so `yad doctor` reports a recorded state with
nothing recorded on it.

**A `done` step says how it closed** (E18), in a separate key, `closed`: who wrote it, when, and how.

| How it closed (`via`) | When |
|---|---|
| `merge` | A review gate passed when its PR merged. The record holds the PR, the merge commit, the artifact hash and who merged it. |
| `approved` | A review gate passed on recorded approvals on a Product with no platform, where nothing merges. |
| `review-passed` | An author step closed when its gate passed. |
| `review-opened` | An author step closed when its review opened. |
| `repair` | `yad gate repair` closed a stranded author step. |
| `auto` / `human` | The `yad-run` skill moved a Build lane past a step, on its own or for a person. |

A solo Foundation reviewed again keeps its first `closed` and adds each later merge to `rereviews` (see `yad foundation publish` above, and the state schema's "Closing records").

`yad gate status` prints it under each review step, and `yad history show` (E20) under every step,
author steps included, in the same words. A step closed before this release has none, and nothing warns about that. See the state schema's "Closing records" for every field.

A `deferred` step can also carry `"debt": true`, a flag beside the state rather than a ninth state: it
marks the deferral as owed back, and changes nothing about whether the chain continues. See `yad defer
--debt` above.

**`blocked` used to mean something else.** Up to shape 6 it was the word for "waiting on an earlier
step", which is now `todo`. The two are told apart by the record and by nothing else: `blocked` with no
record is the old word and reads as `todo`; `blocked` with a record is a real blocker. `yad migrate`
rewrites the old ones. See [shape 7](migrations/shape-7.md).

`yad skip` and `yad defer` write their states for you. Nothing writes `blocked` for you: set the status
and add a record by hand and every command understands it — `yad next` prints the record instead of
telling you to author the artifact, and no gate is waived by it. A record's `by` is whoever wrote it. On a
verified Product that hand edit is CI's to make: `ledger-guard` rejects it once the epic's ledger is on the
default branch.

**When the wait is over: `yad unblock <epic> <step>`.** On a verified Product it refuses once the epic's
ledger is on the default branch, like `yad skip`. Otherwise it moves the step off `blocked` and removes
its record in the same write. An author step whose earlier steps have all passed goes back to
`in_progress`; anything else goes to `todo`, including a review gate, whose review you then open as
usual. It refuses a step that is not blocked, and says so separately for a `blocked` with no record,
which is the older word for `todo` and has nothing to clear. It changes only `state.json`: a halted
Build lane lives in `build-state/<story>.json`, which `yad-run` owns. A review gate passing does not clear
a blocker on the step after it either: the chain moves there, and `yad next` shows the block. `yad skip`
and `yad defer` refuse a
blocked step for the same reason: setting it aside would lose the record of who it waits on, so clear
the blocker first.

## The risk map: a level per directory

Each code repo can keep one file, `.sdlc/risk-map`, that says how risky each directory is. It holds
**levels only — `high`, `medium`, `low` — and never a name**. It is the team's file: `yad update` never
installs, owns or overwrites it, and it changes only through that repo's PRs.

```
# yad-risk-map v1
src/payments/   high    confirmed  # charge.js calls the card processor
src/catalog/    low     guessed    # read-only product listing
docs/           unset
./              low     confirmed  # the files at the repo root
```

| Rule | Meaning |
|---|---|
| One line per directory | `<dir>/ <level> <guessed\|confirmed>`. Fields are split on spaces or tabs, so a path cannot hold one. |
| Comments | Everything from the first `#` that follows a space or tab. A `#` glued to a word is part of it. |
| Which line decides | The deepest listed directory above a file. |
| `./` | The files **at** the repo root only. There is no catch-all line, so a new directory can never hide under one. |
| `unset` | Listed, not yet classified. Its state column may be left out. |
| `guessed` / `confirmed` | `guessed` was filled in by an AI agent. A person changes it to `confirmed` in a PR; the commit records who. |
| No `contract` level | The contract surface keeps its own lock, `contract-check` and `Contract-Change` trailer. |

**How a map is made.** `yad risk-map draft <repo>` adds an `unset` line for every directory no line
covers — on a new map, each top-level directory (and `./` for the root files).
The `yad-connect-repos` skill then has your AI agent read the code — not the folder names — and fill
each `unset` line with a level, a one-line reason and `guessed` (one exception: `.sdlc/` is `high`
because it holds the map). It never rewrites a `confirmed` line.
With no AI agent, a person fills the lines in.

**How it stays true.** `checks/risk-map-check.sh` runs on every PR (both CI templates) and warns when the
change adds a directory no line covers, leaves a line whose directory is gone, touches a line still
`unset` or `guessed`, or edits or deletes the map itself. It measures the change from where the branch
left its base, so the base's own newer commits are never blamed on it. It never fails the build. `yad risk-map check` and the
`risk-map` section of `yad doctor` say the same about the whole repo.

**What reads the levels: the approver count (E66).** A change that touches a `high` directory asks for
one more approver: `base 1 + high risk 1`. This is the same step, printed the same way, as a Shape step
tagged `auth` or `payments`. `medium` is printed for information and adds nothing. `low` adds nothing.

| Rule | Why |
|---|---|
| The map is read from the **base branch** (its tip), never from the change's own copy. | A change cannot lower its own count by editing or deleting the map. A map the change adds counts from its merge on. |
| A `guessed` level counts exactly as a `confirmed` one. | A level can only ask for one more person. It can never let a review pass on its own. |
| An `unset` line, and a directory no line covers, add nothing. | They are warned about, never counted as `high`. |
| A deleted or moved file counts where it was. | Deleting code in a `high` directory is a `high` change. |
| The body's `Risk level` and the map: the **larger** step wins. | The body can raise the count and never lower it. |
| The count is **reported, not enforced**. | The platform's branch protection holds a Build merge. `yad open-pr`, run from the Product, shows the count capped by the active people (E72); the check scripts cannot cap it. |

Three places print it, and none of them writes it anywhere:

- `checks/risk-map-check.sh`, on every PR, prints a `COUNT [risk-map]:` line after reading the base's map.
  If the base cannot be read (a shallow clone, for example), it says `not counted` and that the count is
  unknown, not zero.
- `bash checks/risk-route.sh <pr-body> [<base>]`, run in the code repo **on the PR's branch**, joins the
  body and the map, and says when the body's level is lower than the map's.
- `yad open-pr` prints the same count once the PR is open, plus the cap for the active people (for
  example `, capped to 1 for 2 active people`). The PR body keeps the level its author gave.

**Who can meet the ask: proven history (E67).** A `high` directory asks for one more approver, and the
same three places name the people who can be that approver: whoever has **committed in one of those
directories in the last 30 days**. Two `high` directories give one list, not one list each: working in
any of them meets the ask.

| Rule | Why |
|---|---|
| The history is the **base branch's**, and this change's own authors are left out. | A change cannot add its own history, and an approval has to come from someone else. |
| Git itself applies the map's **cover rule**, through one query per `high` directory: work in a `low` directory inside a `high` one is not history for the `high` one. | The deepest map line decides, as everywhere else — and nothing has to read a list of file names back out of git, where an odd name could name the wrong person. |
| A person is shown as their git **name**, plus `(@login)` only when their commit address is a platform `noreply` one. A git name holding an `@` is never printed: it is shown as the login when there is one, else as `a name that is an e-mail address` (it looks like an address) or `a name written like a login` (such as `@dave`) — so a printed `@word` is always a real login. | yadflow prints no e-mail addresses. A work address names no login. |
| A robot (`dependabot[bot]`) is never listed. | An approval can never come from one. |
| Nobody with recent work is said plainly, and the count stands. | A new or dormant directory can never make a change unreviewable. |
| A history that could not be read (a **shallow clone**) says "not read", never "nobody". | Reading it as "nobody" would drop the ask instead of raising it. |

"Recent" is git's `--since`, which uses the **committer** date, so a rebased or squashed commit counts
from when it landed. Nothing is stored: the query runs each time, and no name reaches a file.

`yad-engineer-review` reports it in three states, in this order: **met** when a recorded approver's login
is one of the named people (compared without case); **could not confirm** when the history was not read,
or when no approver matches and a named person has no login to compare against (an approval records a
platform login; git history records a name); and **short** only when no approver matches and every named
person does have a login. It never blocks.

The Shape gate (`yad gate status`, `gate sync`, the review-PR body) does not read the map. It reviews
Product files, not a code change, so its count still comes from each step's `risk_tags`. `yad doctor`
prints no count either: a count belongs to one change.

**Who may know this code: a reviewer suggestion (E68).** Once a code-repo PR is open, `yad open-pr`
prints two hints about whom to ask, on separate lines. It is a **suggestion only**: it holds nothing,
waives nothing, and requests no reviewer on the platform. A name it prints is a hint about who may know
the code — never a claim about who owns it or who must approve. Only `yad open-pr` prints it (and so `yad ship`, which runs it); the CI check
and `risk-route.sh` print only E67's ask.

1. **From git history.** The people who have committed in the folders this change touches, in the last
   30 days, on the base branch. "A folder" is the folder each changed file sits in (`./` for a file at the
   repo root), and only the files **directly** in it, never its subfolders. This works with or without a
   risk map.
2. **From CODEOWNERS.** What the CODEOWNERS file on the base branch lists for the changed files — a
   CODEOWNERS file is a platform file that maps paths to people or teams. It is a **hint**: these files go
   stale, and yadflow never checks that anyone listed still works on the repo.

| Rule | Why |
|---|---|
| The history is the base branch's, one `git log` over every touched folder, with this change's own authors and robots left out. | A change cannot add its own history, and a suggestion should be someone else. One log counts a commit that touched two folders once. |
| Names are ranked by commits in the window, then the newest. Five are shown, then `and N more`. | A long list is noise; the first name is who has done the most there lately. |
| At most 200 folders are asked about; a cut is printed. | It keeps the git command short. All folders go into one log, so the cost does not grow with the count. |
| CODEOWNERS is read from the **base branch**, in the platform's own order: GitHub `.github/`, root, `docs/`; GitLab root, `docs/`, `.gitlab/`. | A change cannot rewrite the hint it is shown. |
| The rules are each platform's own, from its docs: GitHub uses gitignore patterns without `!`, `[ ]` or `\`, and the last matching line decides; GitLab adds sections (`[Name]`, `^[Optional]`, default owners), `!` exclusions, and matches a path with no leading `/` at any depth. | GitHub and GitLab read the same line differently (`internal/README.md` is anchored on GitHub, any depth on GitLab). |
| A pattern its platform's docs do not describe is **not matched**. The first three such lines are printed as `not read`, each with the reason, then a count of the rest; and the CODEOWNERS line adds `so this list may be wrong` — or, when nothing matched, says `lists nobody this reader could match … so this may be wrong` — because a skipped line could have been the last match, or the only one. On GitLab, a section's default owners apply only to an entry that writes no owner at all; an entry whose owner words are all unreadable (`docs/ bob`) is read as having no owner, and is reported the same way. | A wrong match would print the wrong person. |
| A team (`@org/team`), a GitLab group or role is marked as one. On GitLab an `@name` can be a person or a group, and the output says so. An e-mail owner prints as `an e-mail address`. On GitHub, a line whose owner word looks like a mistyped address is reported `not read` and the word is shown as `an address-like word`; GitLab drops such a word, as its docs say. A committer's git **name** holding an `@` is shown by their login, or as `a name that is an e-mail address` / `a name written like a login`. | yadflow prints no e-mail addresses. |
| A git name and a CODEOWNERS login are joined **only** when the commit address is a `noreply` one of **the same platform**, the repo's remote is on the public host (`github.com` or `gitlab.com` — a self-managed GitLab or GitHub Enterprise keeps its own accounts), and the login is exactly the same (`also in the 30-day history` — the person may be one of the `and N more` not shown). A GitHub login says nothing about a GitLab account spelled the same. Otherwise the same person can appear twice, and the output says so. | A name and a login are different kinds of fact; joining them without exact evidence could merge two people. |
| Anything unreadable says `not read` with the reason: a shallow clone, a missing base, a CODEOWNERS that is a symlink, a GitHub CODEOWNERS of 3 MB or more (GitHub does not load it). No file at all says `none`. The four git variables that change how every pathspec is read (`GIT_LITERAL_PATHSPECS`, `GIT_GLOB_PATHSPECS`, `GIT_NOGLOB_PATHSPECS`, `GIT_ICASE_PATHSPECS`) are removed before git runs, and the history is read with `--no-show-signature` and `--no-follow` (`log.showSignature=true` would list signature checks as people; `log.follow=true` makes git fail on a one-folder change). | "Not read" is never "nobody"; `GIT_LITERAL_PATHSPECS` would otherwise turn the history into a quiet "nobody". |

Example output:

```
→ may know this code — committed in the 2 folders this change touches in the last 30 days: Ana Silva — 3 commits, Carol (@carol) — 1 commit
→ CODEOWNERS on origin/main (.github/CODEOWNERS) lists for the touched files: @carol (also in the 30-day history), @org/payments (a team) — a hint only: these files go stale, and yad does not check that anyone listed still works here
• a suggestion only — nobody was asked to review, and no name above is an owner or a required approver; the same person can appear in both lists under two names (yad joins them only when a commit address carries the exact @login)
```

**Known limits.** E67's apply here too: git's date-limited walk stops at the first commit older than
the window on a chain, so out-of-order dates can hide people (every name printed is still real); a person
with two commit addresses is two rows; `--since` reads the committer date. A CODEOWNERS owner is printed
as the file writes it, with no check that the account exists. One reading is yadflow's own, taken from
both platforms' examples: a pattern whose last part has no wildcard also covers everything inside a
directory of that name (`apps/`, `**/logs`), while one ending in a wildcard matches files only
(`docs/*` does not reach `docs/build-app/x.md`). A Shape review PR (`yad gate open`) gets no suggestion.

**Is CODEOWNERS stale? (E69).** A CODEOWNERS file names who looks after each part of a repo, and
these files rot: a folder moves, a person leaves. `yad codeowners check [repo]` reads the file **on disk**
(like `yad risk-map check`), in the platform's own order, and warns. `yad doctor` sums up the same facts
in one line per connected repo, in its `codeowners` section. A repo that is not on disk, is not a git
repo, or has no commits yet gets no `codeowners` line: the doctor's repos check already reports it. It is
advisory: a finding never fails, and nothing is written. (An unknown repo name, or `--write`, does fail.)

| What it finds | Kind | Printed by |
|---|---|---|
| A line that matches no file: `line N (…) matches no file in this repo`, or `excludes no file` for a GitLab `!` line. The pattern is shown in brackets, unless it holds an `@` — then only the line number is shown. Files not committed yet count, like the risk map. | fact | command; the doctor gives a count and the line numbers |
| A second CODEOWNERS the platform never reads, because it reads another location first: `docs/CODEOWNERS is never read — GitHub reads .github/CODEOWNERS first` | fact | command; the doctor says `… is never read (… is read first)` |
| A GitHub file of 3 MB or more, which GitHub does not load, so it lists no owner for any file. GitLab documents no size limit. | fact | command and doctor |
| A line yad cannot read: `line N not read — why`, with the same reasons as E68's `not read` | fact | command; the doctor gives a count and the line numbers |
| **Gate files with no owner (#426):** `checks/` and every CI file (`.github/workflows/`, or `.gitlab-ci.yml` and `.gitlab/ci/`) that no line gives an owner whose review the platform can require — no line matches, the last match lists no owner, or only a GitLab `^[optional]` section names one. Said with or without a CODEOWNERS file: `no CODEOWNERS, so checks/ (12 files) and 6 CI files have no code owner`. Every CI file counts, not only yad's: a required check is matched by job name, so a workflow of the team's own could pass one. A pull request can change what the gates do through these files, so the hint gives the lines to add (`/checks/ @<owner>` and the CI folder) and the setting that makes them count ("Require review from Code Owners", or GitLab's "Code owner approval"). See "Who may change the gates" in [branch-protection.md](branch-protection.md). `--json`: code `unguarded`, with the `checks` and `ci` counts | fact | command and doctor — on each code repo where yad's gates are installed (a file in `checks/` or a `yad-*` CI file), and on the Product (`codeowners:(the Product)`), which runs its own gates |
| `no commit on the checked-out branch in the last 90 days carries a github.com noreply address for @a, @b — a hint only: they may commit under another address or work in other repos, so this does not mean they have left` | **hint** | command only |

A **submodule** is another repo kept inside this one. Its files are not in this repo's file list, and the
platform only ever sees the submodule's own path. So a line for the submodule's folder (`vendor/lib/`) is
never called dead, but a line for files inside it (`vendor/lib/*.js`) is.

**The hint is a guess, so it is fenced in.** A `noreply` address is the private address GitHub or GitLab
gives each account; it is the only exact link between a commit and a login. So the hint checks only a
person's `@login` — never a team, group, role or e-mail address (they are counted as `not checked`) — and
only when the `origin` remote (the server the repo pushes to) is on `github.com` or `gitlab.com`. On
GitLab an `@name` can also be a group, and the output says so. The history is the whole checked-out
branch, read by the same reader as E67 and E68, with robot accounts left out. These cases say `not known`
with the reason, never that someone is inactive: a self-managed server; a **shallow clone** (a copy that
holds only the newest commits); a repo with no commits; a history git cannot read. The doctor never prints
the hint: it warns only on facts.

| Situation | What is printed |
|---|---|
| No CODEOWNERS file | `none` — a note, not a warning, unless the repo holds gate files: then the gate-file warning above (#426). (A repo with no review rules at all is E70's warning.) |
| The first location is a **symlink** (a file that only points at another file) or a folder, or cannot be read | `not known` with the reason — never `none`, never fine |
| A file named `codeowners` in another case | Not read: git stores names exactly as written, so the platform looks for `CODEOWNERS`. yad matches the exact name even on a disk that ignores case. |
| The path is a folder inside a repo, not its top folder | `not known`: the platform reads CODEOWNERS from the top folder |
| git cannot list the repo's files (for example, a broken **index** — git's list of tracked files) | `not known` — in `yad doctor` too, a warning rather than a quiet skip |
| A **bare** repo (a git repo with no files on disk) | skipped by the command; the doctor leaves it to the repos check |
| yad cannot tell GitHub from GitLab (no `platform` in `repos.json`, and the remote names neither) | `not known` — pass `--platform` |

**Why there is no `--write`.** The roadmap title named one. It was dropped (2026-09-22): both platforms
can **enforce** CODEOWNERS (GitHub's "Require review from Code Owners" branch rule, and GitLab's code owner
approval on a protected branch). So any name yadflow wrote into the file — even inside a comment, since
GitLab reads owners written in a comment — would become an owner the platform enforces. That turns a hint
into an authority. `yad codeowners write`, or `--write` anywhere on the line, is refused with that reason.
Edit the file yourself and commit it through a PR.

**Known limits.** The hint reads the **author** address, so a person whose noreply address appears only as
the committer is not counted. Merge commits are left out (the reader's `--no-merges`), so a person whose
only recent commits are merges is named. E67's limits apply: git's date-limited walk stops at the first
commit older than the window, so out-of-order dates can hide recent work; `--since` reads the committer
date. "Matches no file" uses the same pattern reading as E68, including its one reading of our own (a
pattern whose last part has no wildcard also covers a folder of that name). Finding a dead line is quick for
plain paths, but a wildcard line may be tested against every file: on a repo with hundreds of thousands of
files, hundreds of dead wildcard lines can take several seconds, in `yad doctor` too.

## The Product index: `.sdlc/index.json`

`.sdlc/index.json` is the Product's front door (E19). It holds one short summary for every work item, so
an app, a CI job, an agent or a person can read one file instead of opening every folder under `epics/`.

**It is derived, never the source of truth.** Each work item's own `.sdlc/state.json`, `epic.md` and
`.sdlc/change.json` stay the truth. The index is rebuilt from them and can always be rebuilt again. Do not edit it by hand.

**What one entry holds:**

| Field | Where it comes from |
|---|---|
| `id`, `dir` | the work item's id and folder (`foundation/` for `EP-foundation`) |
| `title` | the `title:` key in `epic.md` (E111), read as one line (line breaks become spaces), unquoted, with the other control characters and the bidi controls dropped. An item without one falls back to the `title` in its `.sdlc/change.json` (only change items have one). With neither it is `null`, and a screen shows the id instead. The Foundation's title is always `Foundation`. A `change.json` that cannot be read or does not parse leaves the title `null`, and `yad doctor` fails that file. The full rules for writing the key are in `state-schema.md` (the `epic.md` frontmatter table) |
| `kind`, `profile`, `currentStep`, `createdAt` | `state.json`, as written — a date is copied, never parsed |
| `type`, `theme`, `parent`, `thread`, `repos` | `epic.md` frontmatter. The Foundation has no `epic.md`, so its `type` is null |
| `steps` | how many steps are in each of the eight step states, read the way the gates read them (`blocked` with no record counts as `todo`). An `unknown` count appears only when a step holds a state this release does not know |
| `lastClosed` | the last closed step in the chain's order, with its `date` and `by` |

A work item whose files cannot be read is **still listed**, as `{ "id", "dir", "unreadable": true, "why" }`.
It is never dropped, and it never stops the rest of the file. A folder under `epics/` that holds a `.sdlc/`
but is not read as a work item is listed under `unlisted`: a name that is not a work-item id, a symlink,
or an `epics/EP-foundation` beside the real `foundation/`.

**Who writes it — the default branch only.** A file that every branch rewrote would conflict at every
merge, the same problem the Build ledgers were sharded to avoid. So:

| Product | When the index is rebuilt |
|---|---|
| local ledger | after any yad command that writes a work item's state on the default branch — `yad gate sync`, `yad gate open`, `yad gate repair`, `yad gate reopen`, `yad epic new`, `yad foundation new`, `yad skip`/`defer` (and their `--undo`), `yad unblock`, `yad migrate --apply` — and whenever you run `yad index` there |
| verified ledger | by CI, in the same commit that records a merged review (`yad gate ci --merged`). A local write could not be committed, and the ledger guard rejects it |

The index is committed only when every file it reads is exactly what that commit holds. If the checkout
has other changes under `epics/` or `foundation/` — an edit, an untracked file, a work item `.gitignore`
excludes, or a folder that holds only an ignored file such as `.DS_Store` — the index stays out of the
commit and yad names the files. Line endings do not count: a CRLF checkout (Windows `core.autocrlf`)
builds the same index as an LF one.

**If two people rebuild it at once.** On a local Product, two gate writes on the default branch each
rewrite the index, so a `git pull --rebase` can stop on `.sdlc/index.json`. Keep either side, finish the
rebase, then run `yad index` — it rebuilds the file from the work items, so which side you kept does not
matter. On a verified Product, a push that CI retries after a rebase can carry an index built just before
someone else's merge landed; `yad doctor` then says it is behind, and the next merged review rebuilds it.

**Knowing whether it is current.** The index records `inputs`, a hash of the exact bytes it was built from.
`yad doctor` rebuilds that hash and says when the index is behind. It can fall behind in ordinary use: a
skill that still writes `state.json` by hand (E17b) does not rebuild it — nor does `yad-change`, which
writes `epic.md` and `change.json` by hand — and nor does any change made on a branch until it merges.
Upgrading yadflow can do it too: when a release changes what the index holds (E111 added `title`), every
index built by the older release reads as behind. Run `yad index` on the default branch. On a verified
Product only CI writes the index, so it — and a new work item merged by PR — waits for the next merged
review.

## The project brain: `yad brain`

The project brain (E176) is one knowledge graph of the Product: the **code** in each connected repo and the
**work** that changes it. A knowledge graph is a set of things (nodes) and the links between them (edges).
It answers questions a text search cannot, such as "which story touches this file?" and "which code
handles this contract surface?".

```sh
yad brain build              # build it, or bring it up to date
yad brain query "POST /orders"
yad brain status             # is it current?
yad brain view --open        # see it in a browser
```

**Two layers, one graph.**

| Layer | Made by | Nodes |
|---|---|---|
| code | [Graphify](https://github.com/Graphify-Labs/graphify), run in each connected code repo | `file` and `code` (functions, classes, methods), with Graphify's own edges: `calls`, `imports`, `contains`, … |
| work | yadflow, from the Product's own files | `epic`, `story`, `task`, `contract`, `surface`, `ship`, `repo` |

**How the layers join.** Every edge says how it is known: `EXTRACTED` when a file states it, `INFERRED`
when a name matched a name.

| Edge | Where it comes from | Known as |
|---|---|---|
| epic → story (`has-story`) | the story files | EXTRACTED |
| epic → epic (`changes`) | `parent:` in `epic.md` | EXTRACTED |
| story → repo (`builds-in`) | `repos:` in the story | EXTRACTED |
| story → task (`has-task`), task → file (`declares-file`) | each task and its `**Files:**` line in the repo's `specs/<story>/tasks.md` (or a light spec's marked block) | EXTRACTED |
| story → surface (`touches-surface`) | the backtick names after "Contract surface touched:" in the story | EXTRACTED |
| contract → surface (`declares`) | the name appears in `contract.md` | INFERRED |
| surface → code (`named-as`, `handled-by`) | a symbol with the same name, or a handler named on the code-map line for that surface | INFERRED |
| task → ship (`shipped-as`) | the build log | EXTRACTED |

A file a task declares that is not in the repo's checkout when the code graph was built (tracked or new,
and not ignored) is marked `missing` — it was planned, and is not there. A file that is there but is not code (a `package.json`, a
migration) is not missing.

**Privacy: nothing leaves your machine.**

- Graphify runs with `GRAPHIFY_BACKEND=none`, so only its local parse of the code runs (tree-sitter, a
  code parser), and no LLM is called. Its query log is turned off (`GRAPHIFY_QUERY_LOG_DISABLE=1`). Your
  shell's LLM settings (`*_API_KEY`, `*_BASE_URL`, `OLLAMA_*`, `AWS_*` and the like) are left out of its
  environment, so even a misread setting has nothing to call. yad starts the `graphify` file it found on
  `PATH`, never a program of that name inside the repo.
- yad runs only `graphify update . --force` and `graphify --version`. It never runs `graphify install`,
  `hook install` or `watch`, and never starts Graphify's MCP server. `yad brain query` reads the merged
  file itself.
- Graphify writes `graphify-out/` inside each code repo. yad adds that folder to the repo's
  `.git/info/exclude`, a local ignore list that is never committed. A repo where `graphify-out` is a link,
  or is committed, is skipped with the reason. Graphify gets 20 minutes per repo.
- A repo name must be one plain word, and two repos whose names differ only in case are not both read
  (they would share one folder on macOS and Windows).
- `.sdlc/brain/` holds its own `.gitignore` (`*`), so the folder ignores itself. It is never committed,
  because it holds names from your code and is rebuilt from git.

**When is it current?** `.sdlc/brain/graph.json` records a hash of every file it was built from (the
stories, the contracts, the build logs, each repo's `tasks.md` and code-map, and each code graph). When any
of them changes, `status` says the brain is **behind**. Each repo's code graph also records the commit it
was built at; when the repo moves on, that repo's code graph is behind.

**After a refresh, build it again, last.** The brain also reads the registry (`.sdlc/repos.json`).
`yad repo refresh` stamps the registry, and the agent then writes the code-map again, so the brain is
behind after every refresh. The order is: `yad repo refresh <repo>`; write the code-map again;
`yad repo refresh <repo> --push`, when the person says yes to it (on a no, the build comes right after
the code-map); then `yad brain build --repo <repo>` (plain `yad brain build` for more than one repo; the
last line of `yad repo refresh` prints the exact command). A build that runs before the code-map is written again
leaves the brain behind once more. An agent runs this build without asking the person, and never stops for it:
when Graphify is not installed, the build fails, or the person declines the agent's permission prompt, it
says so and goes on.

**Without Graphify** (`uv tool install graphifyy==0.9.108`, or `yad toolbox connect graphify`), `build`
writes the work layer alone, with a file node for each file a task declares. A different Graphify version
is used, with a warning. A graph whose `schema_version` this yadflow does not read is refused
(`YAD-STATE-011`), and the repo's last code graph is kept.

### Focused questions: `yad brain file`, `yad brain story`

`query` searches names. Two questions an agent asks before it plans or edits have their own commands (E179):

```
yad brain file <repo>/<path> [--repo <name>] [--limit <n>] [--json]
yad brain story <story-id> [--limit <n>] [--json]
```

**`yad brain file`** tells you everything the brain knows about one file:

| `--json` key | What it holds |
|---|---|
| `file` | `{ id, repo, path }`, plus `missing: true` when a task declares the file but the code does not have it yet |
| `declaredBy` | The tasks that declare the file, each with its story and epic |
| `defines` | The code symbols in the file, in file order, with their line (`at`) |
| `usedBy` | The other files whose code calls or imports this file's code: one row per file, with the relations seen, the strongest confidence (`EXTRACTED` or `INFERRED`) and how many edges |
| `uses` | The same, the other way: the files this file's code calls or imports |
| `shippedIn` | The ships of the tasks that declare the file |
| `surfaces` | The contract surfaces that reach the file, and how (`named-as`, `handled-by`, `mapped-to`, all inferred) |
| `more` | For a list cut at `--limit` (25 by default), how many were left out |
| `codeBehind` | The repos whose code moved since the brain was built (the answer may be out of date) |

- Name the file as `<repo>/<path>`, or as a bare path with `--repo <name>`. A bare path found in two repos
  is refused, with both listed.
- A file the brain does not hold is refused, with files of the same name and files in the same folder as
  suggestions.
- A repo with no code graph (Graphify not installed, or the repo not cloned here) gives empty `defines`,
  `usedBy` and `uses`. That does not mean nothing uses the file.

**`yad brain story`** gives one story's `epic`, `repos`, `tasks` (each with its declared `files` and
`shipped` ships), every declared file once in `files` (with the tasks that declare it), `surfaces`, and
`reposWithoutTasks`: the story's repos that have no tasks in the brain, because the repo is not cloned here
or its `tasks.md` is not written yet.

Both refuse with `build it: yad brain build` when there is no brain, and exit 1 on any refusal.

**The skills ask the brain (E179).** `yad-architecture`, `yad-stories`, `yad-spec` and `yad-implement`
each carry a block, generated from `cli/brain-skills.mjs`, that asks the brain at the step where the skill
reads its code context:

| Skill | What it asks |
|---|---|
| `yad-architecture` | What is already in the area (`query`), and which files call the files a contract change lands in (`file`) |
| `yad-stories` | Past stories and ships in the area (`query`; a story that looks shipped goes to the person), and the main users of the files a story's notes name (`file`) |
| `yad-spec` | The story's tasks in its other repos (`story`), and, once the tasks are written, the files that must change with each file a task declares (`file`), so the Files lists are complete |
| `yad-implement` | What each declared file's edit can reach (`file`). A user outside the declared files is named in the hand-off, never edited: the file-boundary rule stands |

The brain is optional. Each skill first runs `yad brain status --json`:
- `current`, with no repo `behind` or `unknown`: it uses the brain.
- `behind`, or a repo whose code moved since the build: it uses the brain, says so, and suggests
  `yad brain build` to the person. It never runs the build inside its step: that runs Graphify in every
  connected repo. A build after a refresh (above) is not inside a planning or
  building skill's step, so this line does not forbid it.
- `missing` or `unreadable`: it goes on as before. A step never stops for the brain, and a refusal (a
  new file the brain does not hold yet) or a declined permission prompt also means "go on".

Each block also says **brain first**: for its questions the agent asks the brain before it searches the
repo or reads files, the pack or the code-map for the same answer. It goes to those only when the brain is
`none`, the answer is empty, or the command refuses or is declined. A question about what a file contains
is not a brain question. This matches the `brain-first` agent rule.

The brain never lifts a skill's own rules: a stale code-map still means flag and stop, `yad-implement`
still edits only the task's declared files, and `yad-stories` asks the person about a story that looks
already shipped instead of dropping it.

`yad-architecture` and `yad-stories` record the state (`current`, `behind` or `none`) as `brain:` inside
their `code-context:` frontmatter. A story file is part of the stories approval hash, so a story writes it
once, when it is authored. `yad-spec` and `yad-implement` say it in their report.

### Seeing the brain: `yad brain view`

The page, and the `--live` page, wear the Product's brand, or yadflow's look when there is none (see [the Product's brand](#the-products-brand-yad-brand)).

`yad brain view` (E177) draws the brain in your browser. Engineers use it to see how the work and the code
fit together: which stories and tasks reach which files, and which code handles each contract surface.

```sh
yad brain view --open              # a local page, until Ctrl-C
yad brain view --html --open       # one file, saved in the local reports folder
yad brain view --html ~/brain.html # one file, where you name it
```

**What the page shows.**

- Each kind of node has its own colour, with a key. The work items are epics, stories, tasks, contracts,
  contract surfaces and ships. The code is repos, files and code symbols.
- By default it draws the work and the code the work names: the files a task declares, the code those files
  define, and the code a contract surface is handled by. **All the code** draws the rest too. Above 5,000
  nodes the page asks first, because a very large drawing can slow the browser tab.
- **Filters** by epic, story or repo. An epic or a story shows its parts, the files they declare, and one
  step of code from those files. A change-epic also shows the epic it changes, but not that epic's own parts.
  A repo shows every node in it; **All the code** decides whether the files and code the work does not name
  are drawn.
- **Search** finds a node by its name, file or id. Exact names come first, then the work items before the code.
- **Click a node** to see its id, repo, file and line, step or status, and every link in and out, with how
  each link is known. A solid line was read from a file (EXTRACTED). A faint line was matched by name (INFERRED).
- The header says when the brain was built, and warns when a repo's code has moved on since. Reload the page
  after `yad brain build` to see the new graph.

**The local page is locked down.** It is the first web server in the yad CLI, so it takes these steps:

| Guard | How |
|---|---|
| Only this machine | It listens on `127.0.0.1`, on a random free port |
| A one-time key | The address it prints holds a random key. Every request without that key gets 403 |
| No DNS rebinding | A request whose `Host` header is not the printed address gets 403. (DNS rebinding is a trick that lets a web page reach servers on your machine.) |
| Read-only | GET and HEAD only; anything else gets 405 |
| Fixed files | Only the page, its script and style, the brain, and the three vendored libraries can be fetched. A request path never reaches the disk |
| Strict headers | A Content-Security-Policy (the browser's rule for which scripts may run) that allows only the page's own files, `nosniff`, `no-store`, `no-referrer` (so the key is never sent on), and no CORS header (so no other site can read the answers) |

The key is in the address, so treat the address like a password while the page runs. Ctrl-C stops it.
`--open` hands the address to `open` (macOS), `xdg-open` (Linux) or `explorer` (Windows), so on a machine
other people log in to, they could see it in the process list for the moment that program runs; there,
leave out `--open` and copy the address yourself. When none of those programs is found, yad says so (`opened: false` under `--json`).

**The `--html` file** holds everything inline: the libraries, the page and the brain. It needs no server
and no network, and its own Content-Security-Policy allows only the blocks it holds, by their hashes. Names
from your code are written as data, so a name can never become part of the page. With no file named, it is
saved in the [local reports folder](#saved-reports-yad-reports), which is never committed. A file you name is written by a temp file and a rename. A
link at that path is refused. When the path is inside a git work tree that does not ignore it, yad warns you
not to commit it, because it holds the names in your code.

**Three vendored libraries.** The page draws with [sigma.js](https://github.com/jacomyal/sigma.js) 3.0.3
(drawing with WebGL), [graphology](https://github.com/graphology/graphology) 0.26.0 (the graph) and
graphology-library 0.8.0 (its circle and ForceAtlas2 layouts). All three are MIT. They are copied byte for
byte from their npm tarballs into the yad package (`cli/brain/vendor/`), not loaded from a CDN, so yad still
installs no dependencies and the page works offline. `cli/brain-vendor.mjs` records each one's licence,
source, version, tarball integrity and sha256. The unit suite checks each file against its record, and the
release check refuses a record older than 180 days, as for the toolbox. sigma.js 4 is not used yet: 4.0.6
was three days old on the day of vetting.

### Watching an agent work: `yad brain view --live`

`yad brain view --live` (E178) shows an agent working, while it works. Each file it reads, searches or edits,
and each command it runs, lights up the brain. Engineers see where the agent is in the plan, and when it
strays from it.

```sh
yad brain view --live --open          # watch now, until Ctrl-C
yad brain view --html --live --open   # a replay file in the local reports folder, no server, no network
```

**Turning it on.** The activity record is **off by default**. To turn it on, set `"activity": true` in
`.sdlc/product.json`, then run `yad check --fix`. That installs one hook script, `hooks/yad-activity.mjs`
in the Product and `checks/yad-activity.mjs` in each code repo cloned here, with its entries in the agent's
settings:

| Agent | Event | What it records |
|---|---|---|
| Claude Code | `PostToolUse` on `Read`, `Grep`, `Glob`, `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `Bash` | reads, searches, edits and commands |
| Cursor | `afterFileEdit` and `afterShellExecution` | edits and commands only. Cursor's only read event, `beforeReadFile`, must answer allow or deny, so yad does not use it |

Setting `"activity": false` (or deleting the key) and running `yad check --fix` again takes the script and
yad's entries out; the team's own hooks stay. The script is removed only when it is yad's own copy (the
sha `.sdlc/managed.json` recorded, or byte for byte the shipped one), and never through a linked folder: a
`hooks/` or `checks/` folder that is a link is named and left unwired. `yad doctor` says whether it is off, on but not wired, or wired,
and where this clone's record is.

**What one record holds — and nothing else.** One JSON line per tool call, in
`<git common dir>/yad-activity.jsonl`:

| Field | What it is |
|---|---|
| `ts` | when |
| `s` | the first 12 characters of the sha256 of the session id, so sessions are told apart, never named |
| `h` | `claude` or `cursor` |
| `op` | `read`, `search`, `edit` or `run` |
| `tool` | the agent's tool name (`Read`, `Edit`, `Bash`, `afterFileEdit`, …) |
| `paths` | up to 20 paths, relative to the repo |
| `yad` | for a command that is a yad command, its name and action from yad's own list (`ship`, `brain query`) |

**Never recorded:** prompts, reasoning, file content, search patterns, command text, tool output, absolute
paths, or any path outside the repo — including one reached through a link that leaves it. Text that only
looks like a relative path is dropped too: a `~` or a variable (`$HOME`, `%USERPROFILE%`), a URL, and, outside
Windows, a drive letter or a backslash. A repo opened through a link (a linked projects folder, a Windows
junction) is matched by its real path. A Linux file whose name holds `:` or `\` is legal there but is not
recorded by path (it shows as an action with no file).

**Which git folder.** A repo's own `.git`; or, for a Product (or a monorepo app) in a subfolder, the repo above
it — only when that repo tracks files in the subfolder. A folder that merely sits inside some other repo (a
home folder kept in git) records nothing. So the live view
**shows what the agent did, never why.**

**Where the record lives.** Inside `.git`, so it can never be committed, and it stays on this machine. A worktree
writes to the repo's shared git folder. Above 5 MB the file is renamed to `yad-activity.1.jsonl` (one old file
is kept), and the view reads the last 14 days, at most the newest 20,000 actions. A log file that is a link, a
folder or anything but a plain file is not read.

**The hook never gets in the agent's way.** It writes the line itself (it never starts yad), always exits 0,
prints nothing on stdout, and writes at most one line on stderr when something fails — a read-only `.git`, no
git, a payload that does not parse.

**What the page shows — the Observatory.**

- **The sky.** The brain on a dark sky: the work items bright, the code as faint stars. Each action sends a
  comet from the last node touched to the next, and a pulse where it lands, in the action's colour: read cyan,
  search amber, edit pink, run violet, a yad command mint. A searched folder lights the files under it softly.
- **Heat.** Each node the agent touches glows, and the glow halves every 90 seconds, so the sky shows where
  the agent has been working. The last few hops stay as a faint trail.
- **Now.** What the agent is doing this moment ("Editing backend/src/order/index.js, 4 s ago"), and counts of
  files read, searches, edits and commands, each with a ten-minute bar chart.
- **Plan and reality.** The task whose declared files the agent touched last, with each of its files marked
  edited, read or not yet, and how many are edited. The task in hand moves only within its story: an edit to
  a file only another story declares does not switch to it. **Edited outside the plan** lists files the agent
  edited that no task of that story declares — the scope check `yad-implement` asks of each task.
- **The timeline.** One lane per kind of action. Drag to replay; play at 1×, 4× or 16× (a quiet stretch is
  skipped); `Live` goes back to now. Keys: Space plays, ←/→ step, F follows, H toggles the heat, L goes live.
- **Follow** moves the view to each node the agent touches, and pauses while you look around.

The page is served behind the same guards as `yad brain view`. The stream is one more fixed route,
`/events`, sent as Server-Sent Events (a one-way stream from the server to the browser): a status, then the
recent past, then each new record as it lands. Each page keeps the brain it opened with; when `yad brain build`
changes it, the page says so and asks for a reload. With reduced motion set in your system, comets and pulses are
replaced by a still highlight.

| `--json` | Keys |
|---|---|
| `brain build` | `file`, `graphify` (the version here, or `null`), `graphifyError?` (a `graphify` was found but did not start, or did not answer within a minute: `ETIMEDOUT`), `vetted`, `built[{name, ok, nodes?, edges?, why?}]`, `skipped[{name, why}]`, `counts{nodes, edges, kinds}`, `inputs` |
| `brain query` | `query`, `codeBehind` (the repos whose code moved since the brain was built — the answer may be out of date there; `status` checks everything), `matches[{node{id, kind, label, repo?, file?, missing?}, neighbours[{relation, direction, confidence, node}], more}]` — up to 12 neighbours, the edges out first, then the edges in; `more` counts the rest |
| `brain view` | the server: `url` (it holds the key), `port`, `nodes`, `edges`, `codeBehind`, `opened?` (with `--open`: `false` when no opener was found) — printed once, then the server runs until stopped. `--html`: `file`, `nodes`, `edges`, `codeBehind`, `opened?`, `warning?` (the file is in a git work tree that does not ignore it). With `--live`, `--html` adds `events` (how many recorded events the replay holds) |
| `brain status` | `graphifyError?` (as for `build`), `file`, `state` (`current`, `behind`, `missing` or `unreadable` — `unreadable` exits 1, with `ok: false`, `error`, `code` and `hint`), `problem?` (`repos.json` cannot be read), `repos[{name, state, builtHead?, head?, graphifyVersion?, why?}]` — a repo's `state` is `current`, `behind`, `unknown` (its HEAD cannot be read), `not-built` or `skipped`, `counts?`, `graphify`, `vetted` |

## The progress map: `yad map`

The page wears the Product's brand, or yadflow's look when there is none (see [the Product's brand](#the-products-brand-yad-brand)).

`yad map` (E181) draws the road to Production as one moving picture. It answers two questions: how close
is each piece of work to the people who use it, and who is doing which part.

```
yad map --open                 # a local page, until Ctrl-C
yad map --html --open          # one file, saved in the local reports folder
yad map --live --open          # the page draws itself again as the work moves
yad map --html --anonymous     # a copy with no names, to share outside the team
yad map --fetch --html         # git fetch origin first (downloads, never uploads)
```

**What you see.**

| On the map | What it means |
|---|---|
| The glowing core | **Production**: each code repo's Production branch |
| The ring around it | **Development**: each repo's integration branch (`default_branch` in `repos.json`), with the commits waiting for release |
| Pills | Epics, and groups of branches that name no epic |
| Big dots | Stories, with their number beside them |
| Small dots | Shipped tasks (from the build log) |
| Diamonds | Open branches of a story |
| Blue | In Production |
| Pink | Merged into Development, waiting for release |
| Pink ring with a dot | Shipped, but this machine cannot check Production: the repo is not cloned here, or its merge commit is not fetched yet |
| Amber | In progress |
| Hollow ring | Not started |
| Small grey | A branch with no commits for 60 days that was never merged |

Particles flow from each item toward the centre. Hover for details, click to pin a side panel, drag to move,
use the wheel to zoom, and press **List** for the same picture as a table.

**People: roles, never counts.** Each story and epic shows an initials badge for its owner once you zoom
in. The tooltip and side panel name every role:

| Role | Read from |
|---|---|
| Owner | the story's and the epic's `owner`, and step owners (`yad assign`) |
| Built by | the author of the merged branch, read from the code repo (not the person who pressed merge) |
| Reviewed by | the engineer reviews in the build log |
| Approved by | the gate approvals, per step |

- **People** in the footer lists everyone with the roles they hold, by name. Pick one to light only their
  work; pick a role to narrow it. There is no count, no score and no ranking.
- **Waiting on whom:** an open gate puts a dashed amber ring around the badge of the person it waits on (the
  same rule `yad standup` reads).
- **One person:** an epic where every part so far came from one person says so in its panel. It is a fact,
  not a judgement.
- **One badge per person.** A name is matched to a member file (`yad member`), as the standup matches it. A
  git name and a login with no member file to join them stay two badges: yad never guesses. Emails are never
  shown.

**What moved.** Each map saved with `--html` keeps a small digest beside it in the reports folder. The next
map compares itself with the newest one and lights each item whose state changed for a few seconds; the
header says "N moved since <date>" and lists them.

**Sharing.** The file holds the team's names. `--anonymous` names each person "Person A", "Person B" and so
on, masks the capture-branch name and any branch part that is a person's name (split at `/`, `-`, `.` and
`_`, and the name with its separators taken out, so `bob.builder/x` and `bobbuilder-fix` are both masked),
and drops pull request links. The file name says `anonymous`; it says nothing about what moved, and no
digest is kept for it. Epic and story titles are shown as written: a title that names a person still
shows that name.

Live mode watches the Product's `epics/` and `.sdlc/` and each code repo's refs (in its shared git folder,
so a repo that is a worktree is watched too). Where the system has no recursive watch, each folder is
watched on its own, three levels deep. When nothing can be watched, yad says so: reload the page instead.

**Production branch.** Set it per repo in the Product config:

```json
{ "map": { "production": { "api": "Production" }, "staleDays": 60,
           "groups": [{ "id": "chores", "label": "Chores", "pattern": "^chore/" }, { "id": "other", "label": "Other branches" }] } }
```

A group whose `pattern` is not a valid pattern is left out, and yad says so. Without `map.production`, yad tries `Production`, `production`, `prod`, `release`, `main` and `master`
(never the repo's default branch), and the page says the branch was **guessed**. A name origin does not
have is reported and nothing is guessed for that repo.

**Read-only.** The ledger is read from this checkout (the header says when it is behind origin), and the
code repos with read-only git. Only `--fetch` changes anything, and it only downloads. No commit subject and
no path on this machine reaches the page. A repo that is not cloned here shows its shipped tasks as
"shipped, unchecked".

**The page is locked down** the same way as `yad brain view`: 127.0.0.1 only, a one-time key, the Host
checked, GET and HEAD only, and a strict Content-Security-Policy. The `--html` file holds everything inline and
needs no network.

| `--json` | Keys |
|---|---|
| `map` | `model` — `product`, `repos`, `groups`, `epics`, `stories`, `tasks`, `branches`, `people[{key, name, initials, hue, roles}]`, `waiting`, `notes.onePerson`, `moved`, `since`, `summary`, `anonymous` |
| `map --html` | `file`, `epics`, `stories`, `people`, `moved`, `anonymous`, `opened?` |
| `map` (server) | `url` (it holds the key), `port`, `live`, `anonymous`, `opened?` |

## Saved reports: `yad reports`

A **report** shows the state of the work at one moment, and goes stale as soon as the work moves on. So
yadflow keeps every report it writes **on your machine only**, in one folder beside the Product. It never
commits or pushes one. If you want a report in the Product, copy it there yourself (E180).

These commands save into the folder when you do not name a file with `--out`:

| Command | Kind (its subfolder) |
|---|---|
| `yad standup --format md\|html` | `standup` |
| `yad usage` (HTML or Markdown) | `usage` |
| `yad issues list --format md\|html` | `issues` |
| `yad brain view --html` (and `--live`) | `brain-view` |
| `yad map --html` | `progress-map` |

**Where the folder is.** The first of these wins:

1. `--out <file>` on the command writes exactly that file, as before. It is not added to the catalog.
2. `YAD_REPORTS_DIR`, a folder you choose (for example on another disk).
3. `<product>--reports`, beside the Product's main checkout. A run from a worktree (`<product>--EP-x`) or from
   a code repo lands in the same folder.

```
acme/
  product/                      the Product
  product--reports/
    .gitignore                  "*" — the folder is never added to a git repo, even inside one
    index.html                  the catalog page: every saved report, by kind, newest first
    catalog.json                the same list, as data
    standup/2026-11-14-0900--standup--team--3-waiting.md
    usage/2026-11-01-1000--usage--team--all-time.html
```

**How a file is named.** `<date>-<time>--<kind>--<scope>--<state>.<ext>`. The date and time are your local
time, so sorting by name sorts by time. The **scope** says what the report covers (`team`, a member, the repos).
The **state** says what it showed (`3 waiting`, `12 items`, `412 nodes`). Each part keeps only `a-z`, `0-9` and
`-`, so the name is the same on macOS, Linux and Windows. A name that is already taken gets `-2`.

```
yad reports                         # list them, newest first, each fresh or stale
yad reports open 1                  # open the newest in your browser
yad reports prune --older-than 30   # what would be removed (nothing is deleted)
yad reports prune --older-than 30 --apply
yad reports prune --missing --apply  # only drop entries whose file you deleted yourself
```

**Fresh or stale.** The catalog records the Product commit each report was made at. A report is **stale**
when the Product's `epics/` or `.sdlc/` changed in a commit since then. Changes not yet committed do not count.
The comparison is with the commit of the checkout you run `yad reports` in, so a worktree on another branch
answers for that branch. Run the command again for a current one.

**Safety.**

- The catalog is read strictly: a broken `catalog.json` is never overwritten. The report is still saved, and
  yad names the problem.
- Two runs at the same moment never write the same file (each name is taken with an exclusive create), and
  `catalog.lock` keeps them from losing a catalog entry. A lock is taken over only when the run that made it
  is no longer alive, or after 5 minutes. When a lock is still held after 5 seconds, the report is saved and
  yad says it is not in the catalog. The run is judged by its process number on this machine, so keep the
  folder off a disk that another machine or a container writes to at the same time.
- A folder yad cannot write is a refusal that says what to do (`YAD_REPORTS_DIR` or `--out`), never a crash.
- `prune` deletes only a catalog entry of the exact shape `<kind>/<file name>`, in a kind folder that is a
  real folder inside the reports folder. A path that leads out of it, a linked kind folder, or one of the
  folder's own files (`.gitignore`, `catalog.json`) is dropped from the list with the reason `outside`, and
  never deleted. A reports folder that is itself a link is refused.
- `prune` alone is a dry run (an agent may run it); `prune --apply` deletes, so an agent runs it only when
  you ask.

`yad usage --json` with no `--out` prints its answer and saves no file, as before; `--format html|md` without
`--json` saves the report.

| `--json` | Keys |
|---|---|
| `reports list` | `dir`, `via` (`env` or `beside`), `entries[{n, file, kind, scope, state, createdAt, productSha, productBranch, anonymous, command, present, freshness}]` — `freshness` is `fresh`, `stale` or `unknown` |
| `reports open` | `file`, `opened` (`false` when no browser opener was found), `freshness` |
| `reports prune` | `dir`, `applied`, `removed[{file, createdAt, reason}]` (`reason` is `old`, `missing` or `outside`), `kept` |

## The Product's brand: `yad brand`

Every page yad makes for a Product can wear the Product's own look: its logo, its colours and its fonts
(E184, #553). These pages are the progress map (`yad map`), the brain view (`yad brain view`, `--live`),
the standup, usage and issues reports, and the saved-reports catalog.

**One small file.** Pages never read a design system themselves. They read one committed file,
`.sdlc/brand.json`, so every person on the team sees the same look:

| Key | What it holds |
|---|---|
| `name` | the brand's name |
| `colors.light`, `colors.dark` | seven roles: `bg` (background), `surface` (cards and panels), `text`, `muted` (secondary text), `border`, `primary` (links and the main accent), `accent`. `dark` may be `null`, or leave roles out: a missing dark `primary` or `accent` is the light one made lighter (a hex or `oklch()` colour), or yadflow's when it cannot be; every other missing dark role is yadflow's neutral dark |
| `fonts.heading`, `fonts.body`, `fonts.mono` | a font family, and the font files to embed (`.woff2`, `.woff`, `.ttf`, `.otf`) |
| `logo`, `mark` | image files in the Product (`.svg`, `.png`, `.webp`, `.jpg`); the mark is shown beside each page's title |
| `status` | optional: the map's status colours (`live`, `merged`, `active`, `planned`, `idle`). Without it, they keep yadflow's colours, which carry a meaning |
| `source`, `sourceHash` | the DESIGN.md the file was made from, so `yad brand check` and `yad doctor` can say when it changed |

**Making it.** `yad brand init` (run it, or ask the agent: it runs it only when you ask) fills the file from a DESIGN.md with YAML front matter or a CSS `:root` block.
For a DESIGN.md written as prose, a design folder or a connected design tool, the agent fills it by hand with
the `yad-brand` skill. Neither one invents a colour: a role it cannot find is named, and yadflow's value is used.
Only `init` stamps `sourceHash`; a file written by hand has none, so `yad brand check` says it cannot tell when
the design system changes.

**With no file**, or one that cannot be used, every page wears yadflow's own look: the purple (`#6316db`) and
pink (`#fb2576`) of its logo, in light and dark, with the yadflow mark. Before this release each page had its own colours (the map
was dark blue, the usage report dark only), so a Product with no brand file sees its pages change look once. A brand never breaks a page:
`yad brand` and `yad doctor` (row `brand`) say what is wrong.

**Safe to embed.**
- A colour must be a hex value or a colour function made only of numbers (`rgb()`, `hsl()`, `oklch()`,
  `oklab()`), so no value can end the CSS it is written into.
- A font family is letters, digits, spaces, `-` and `_`.
- A file must sit inside the Product (no `..`, no link that leads out), be of an allowed type, and an image
  must be at most 512 KB. Font files over 600 KB in all are not embedded (the font names are still used),
  and `yad brand check` says so.
- Files are embedded as `data:` addresses, so a saved page still works offline. An SVG is only ever shown as
  an image, where its scripts never run.
- The pages that carry a Content-Security-Policy (the map, the brain view, the issues report and the catalog)
  allow `font-src data:`. In a saved map or brain page, the brand's CSS goes inside the one style the policy
  allows by its hash.
- Each value from the file is cleaned before it is printed in the terminal (`yad brand`, `yad doctor`).

**On the map**, only the frame changes: the background, text, panels, links, fonts and mark. The status
colours keep their meaning unless `status` sets them.

**The doc sites** (the per-epic docs site, the timeline and defects sites, and the overview site in a
Product) wear the brand through `yad docs brand <site folder>` (E186). A site made from the doc template
(0.0.7 and later) keeps three places for it, and the command writes only there, the same bytes every time:
the block between `/* yad-brand:begin */` and `/* yad-brand:end */` at the end of `src/index.css` (the
brand's dark and light colours, its fonts as embedded `@font-face`, and a fingerprint of the brand),
the block between `<!-- yad-brand:head:begin -->` and `<!-- yad-brand:head:end -->` in `index.html` (the
mark as the favicon; the Space Grotesk / Noto Sans link goes when the brand names its own heading or body font), and
`src/data/brand.ts` (the name and mark in the top bar). Every other colour the site uses is mixed from the
brand's seven roles; text on a primary button is white, or near-black on a light primary. With no brand
file, or one with problems, the command puts the template's own blocks back and names the problems. It
refuses a path outside the Product or through a link (the site folder, `src` and `src/data` included), a file that is a link or a second name of another file, and a site with no markers
(made from an older template): make it again with the `yad-docs` skill, or theme it by hand by
`skills/yad-docs/references/theme-map.md`. For the sites `yad docs sync` sweeps (each epic's docs site and
the overview; not the timeline or defects sites), it compares the fingerprint the site holds with the
Product's brand now: a changed or removed brand makes the site stale, and `--refresh` puts the brand on
again before it builds (a site the brand cannot be put on is not built; its `sites[]` row says why in
`error` and what to do in `hint`, and the run exits 1). The fingerprint also covers how yadflow writes the block, so a release that writes it
differently makes each branded site stale once. `--json`: `site`, `origin`, `theme` (`brand.json` or null), `fingerprint`, `wrote`,
`fonts`, `mark`, `problems`. An agent runs it as a local write. In this repo, `docs/sdlc-site` keeps its own
look.

## Work-item history: `yad history`

`yad history` (E20) answers "what has this Product done?" It reads each work item's own files every time
it runs — with the same builder as `.sdlc/index.json` — so it is correct on any branch, even when the
saved index is behind. It never writes a file.

| Command | What it prints |
|---|---|
| `yad history` or `yad history list` | Every work item, open and shape-done, **newest first** by its created date. A value that is not a real calendar date (such as `someday` or `2026-02-31`) sorts last; items with the same date sort by id. Each row shows the title (or the id, when the item has no title), the type, the theme, the current step, `shape done` when it is, and the date of the last closed step. The header counts the items it could not read too |
| `yad history show <id>` | One work item: its type, theme, thread, parent, profile, created date, current step and repos, then **every step in chain order** with its state and its closing record (who closed it, when, how, and the PR or commit). Under each review step, the **approvals** recorded for it, judged by the same rules as the gate (see *Reading an approval* below). A deferred step owed as debt, and a step inherited from another epic, say so. The thread is the one `yad thread` finds by walking `parent:` links, with a note when that disagrees with the `thread:` line in `epic.md`. Each `yad gate reopen` of the item is listed after the steps: what walked back, and the approvals it revoked, which are no longer counted (`reopens` in `--json`, #322). |
| `yad history search <text>` | The work items where the text appears, ignoring upper and lower case, in the id, title, theme, type or repos, or in a step's closing record: who closed it or merged it (anywhere in the name), its **PR as a whole number** (`12`, `#12`, `PR 12` and `PR #12` all find PR 12, never PR 112), or its **commit from the start** (at least 4 characters, so `abc1` finds `abc12345…`). Approvals are not searched. Each match names the field and the step. Case is folded simply: an accent typed as one character or two matches either way, but `ß` does not match `SS`. A reopen is found by its reason and by who made it (#322). |

**Shape done, not finished.** An item's `state.json` holds its **Shape** steps only — the epic,
architecture, UI design, stories and test cases, and their reviews. **Build** (the code, the checks and
the code review) is tracked in other files. So `yad history` says **shape done** when every Shape step is
closed for good (`done`, `skipped` or `satisfied`); an item marked shape done may have shipped nothing
yet. `yad next <id>` shows where its Build stands.

**Filters** for `list` and `search`:

| Flag | Keeps |
|---|---|
| `--type <t>` | items of that work-item type: `feature`, `change`, `defect`, `hotfix` or `chore`, in any case (`Chore` is `chore`) |
| `--theme <x>` | items with that theme, compared the way `yad doctor` groups themes — `Checkout Revamp` and `checkout-revamp` are one theme |
| `--thread <EP-…>` | items in that feature thread |
| `--open` | items whose Shape is not done: at least one Shape step not closed for good, or no steps yet. A **deferred** step is still owed, so it keeps an item open |
| `--done` | items whose Shape is done |

`--thread` finds the thread's members by their `parent:` links, as `yad thread` does — not by the
`thread:` line in `epic.md`, which is only a cache — and keeps the thread's first epic even before its
`epic.md` is written. A thread whose named epic has no folder is refused. When the walk breaks further
up (a missing parent, a cycle), it lists what it found and says where the walk stopped. `EP-foundation`
is in no thread and is refused.

**What is refused.** Anything that cannot give an honest answer is refused before a file is read, with
exit code 1: an unknown type, a thread id that is not an id, `--open` with `--done`, a flag `yad history`
does not take, filters given to `show`, and extra words after `list` (use `search`). A flag is any word
that starts with `--`, or a one-letter flag such as `-m`, whether or not `yad` knows it — `--since`,
`--repo` and a mistyped `--opne` are all refused, because a flag quietly ignored would look like a filter
that was applied, and under `search` it would silently become part of the text. So a search text cannot
start with `--`; one that starts with a single `-` (such as `-dash`) is text.

**An item that cannot be read is never hidden.** `list` and `search` name it under every answer, whatever
the filters, with the reason, because a filter cannot know what an unreadable item holds; `show` of it
says why and fails. A folder under `epics/` that holds a `.sdlc/` but is not read as a work item is named
too. Each of these ends with what to do: fix or restore the files, and `yad doctor` checks them. In
`show`:

- an `approvals.json` that cannot be read is said, and no approvals are shown for it — never an empty list
  standing in for a file that was not read. The command still exits 0, because the steps were shown;
- steps that cannot be read (a `state.json` that changed between the summary and the steps) are said, and
  the command exits 1;
- Product settings (`.sdlc/product.json`, or the older `hub.json`) that cannot be read are said, and no
  approval is judged as counted or not, because solo mode and the engagement rule are unknown;
- an entry in the steps list that is not a step is shown as one row, `(not a step object)`, so the count
  matches the index.

**Reading an approval** in `show`:

| Words | What they mean |
|---|---|
| `stale (revoked)` | The approval's fingerprint — a hash of the content it approved — is not one the current content gives. The gate does not count it. The UI design's fingerprint covers the files under the epic's `design/` folder too (E164), so adding or changing a design file after approval needs a fresh review; with no file there it is `ui-design.md`'s alone, byte for byte as before. Files the system or an editor drops there (`.DS_Store`, macOS's `._<name>` copies, a `.~lock.<name>#` lock file, a name ending in `~`, `Thumbs.db`, `desktop.ini`), files git ignores, links, and anything inside a nested repository or submodule are left out (and `yad fold` leaves them on disk), and a Git LFS pointer counts as the file it stands for, so a checkout without LFS gives the same fingerprint. |
| `names nobody (not counted)` | The record has no approver name. The gate counts people, so it does not count this. |
| `not engagement-verified (not counted)` | The Product requires a verified engagement signal on each approval (`review.requireEngagement`), and this one has none. |
| `inherited from EP-…` | Not an approval by a person: the item took over that epic's approved review (E42). |

A closing record's `via` word says how the step was closed — `merge`, `review-opened`, `repair` and the
rest; see *Closing records* above for each one.

**What is printed is made safe.** Every value read from a file — a title, a theme, a reason, an approver's
name, a step id — is printed on one line with control characters and bidi controls (characters that
reverse how text is shown) removed, because it reaches other people's terminals. Ordinary spaces are
kept, so a theme spelled with two spaces still looks different. A closing record's fields are printed only
when they are text, and a PR only when it is a whole number.

**`--json`.** Every answer is in the [one envelope](#--json-on-every-command-e1) (`jsonVersion`,
`version`, `command`, `ok`, `warnings`); **every other key is always present**, as `null`, `false` or `[]`
when there is nothing, so a script never has to ask whether a key exists. A refusal is the envelope with
`"ok": false`, `error`, `code` and `hint`, and exit code 1. This holds for a flag given with no value
(`--type` alone), which the argument reader refuses before the command runs.

| Command | Keys |
|---|---|
| `list` | `items`, `unreadable`, `unlisted`, `threadBroken` |
| `search` | the same, plus `query`, `summaryOnly` (items whose steps could not be read, so only their summary was searched), and on each item `matches: [{ field, value, step }]` |
| `show` | `item`, `thread: { root, broken }`, `steps`, `stepsWhy`, `approvalsWhy`, `productConfigWhy`; with `"ok": false` and an `error` when the steps cannot be read |

Each item has the shape of an item in `.sdlc/index.json`, plus `"shapeDone"`. In `show`, each approval
carries `"stale"`, `"counted"` and `"notCounted"` — the reason it does not count: `"not-an-approval"`,
`"stale"`, `"unnamed"` or `"unengaged"` — so a script need not re-derive the rules. **`counted` is per
record, not a count of people:** two approvals from one person are both `counted`, and the gate counts
that person once. A record counts as naming someone when its approver is any text that is not blank —
the gate's own test — even text with no visible characters (it is printed as "a name with no visible
characters"). For an **approved** record, `counted` is `null` where no count applies: in solo mode; when the Product settings cannot be
read; when the fingerprint cannot be taken; and on a step `gatePredicate` (the check that passes or holds
a gate) waives before it reads an approval — one that claims to be inherited, or skipped where the item's
route lets that step be skipped. A skip on a step the route requires is not honoured, and its approvals are
judged. A record that is not an approval is `counted: false`, except on a waived step, where every record is `null`. On a waived step `stale` is `null` too, because that check never judges it — although
`yad gate status` still prints a stale count there. In solo mode `stale` is still told.

## File shape: `schemaVersion`

Every JSON **object** `yad` writes under a `.sdlc/` directory starts with a `"schemaVersion"` — **10**
in this release. It records what shape the file is in, so a later release can recognise a file written
by an older one and upgrade it rather than guess.

You do not have to do anything about it. Three things are worth knowing:

- **An older project is not broken.** A file with no `schemaVersion` counts as shape 1. Existing
  projects keep working untouched, and each file picks up the key the next time `yad` writes it.
- **Four files never carry it.** `approvals.json`, `comments.json`, `product-prs.json` (and its older
  name `hub-prs.json`) and `reconcile-debt.json` are JSON lists, and a list cannot hold a key. They count as shape 1 too.
- **It is not the CLI version.** `.sdlc/cli-version.json` says which release of `yad` set the project
  up and moves with every release. `schemaVersion` describes the file itself and moves only when the
  shape genuinely changes.

`.sdlc/index.json` carries the key like any other object, but `yad migrate` never lists it: it is derived,
so rebuilding it (`yad index`) is its migration.

Files `yad` writes that are not part of a project — your editor's `.claude/settings.json`, the daily
update-check cache in your home directory — are never stamped.

## Staying up to date

Every `yad` command checks — at most once a day, and never in CI — whether a newer `yadflow` has been
published to npm. When one has, it prints a notice on **stderr** after the command finishes:

```text
  ! yadflow update available — 3.10.1 → 3.11.0
    Changelog:  https://github.com/abdelrahmannasr/yadflow/releases/tag/v3.11.0
    Update:     npm install yadflow -g
    Then:       yad update   (re-sync this project's yad-* skills)
```

Both lines matter. `npm install yadflow -g` upgrades the CLI; `yad update` then re-syncs the installed
`yad-*` skills and gate scripts in your project, which are still stamped at the old version in
`.sdlc/cli-version.json` (`yad doctor` flags the mismatch until you do).

The notice never touches stdout or the exit code, so `--json` output, the grounding bundles, and
`yad next <epic> --check <step>` are unaffected. It is silent when `CI` is set, when
`YAD_NO_UPDATE_NOTIFIER=1` or `SDLC_NONINTERACTIVE` is set, and when `yad` is run from a source
checkout. If the registry is unreachable the check fails silently — it can never fail your command.
The last result is cached in `update-check.json`, resolved in this order: `$YAD_CACHE_DIR/` (the
override), else `$XDG_CACHE_HOME/yadflow/`, else `%LOCALAPPDATA%\yadflow\` on Windows, else
`~/.cache/yadflow/`. On macOS `XDG_CACHE_HOME` is normally unset, so the file lands in `~/.cache/yadflow/`.
A cache that is not a plain file (a link, a folder), or that does not parse, is read as no cache, with no
message (#751): delete it, and yad writes it again.

On a **major** upgrade the notice says one extra thing: preview the migration first, with
`npx yadflow@<new version> migrate`. A major is the only release allowed to change the shape of your
state files, and that command shows you exactly what would change in *your* project without writing
anything. It names `npx` rather than your installed `yad` on purpose — the migration steps ship inside
the version that introduces them, so the copy you already have would report that nothing changes.
Minor and patch upgrades never say this, because everything below a major is additive.

**Upgrading to any new release.** Run these in order, from the Product. On a minor or patch release
`yad migrate` usually has nothing to do; on a major it rewrites the state files the new release
expects. Coming from 3.x, read [Upgrading to 4.0](migrations/upgrading-to-4.md) first.

1. `npm install -g yadflow@latest` — the latest stable CLI.
2. `yad migrate` — preview what would change in your state files. It writes nothing.
3. `yad migrate --apply` — make the change (each rewritten file is saved first as `<file>.yad-orig`).
4. `yad update` — re-sync the installed `yad-*` skills, gate scripts and CI files.
5. `yad doctor` — check that everything is healthy.

The full guide, with what changed in 4.0 and why, is [Upgrading to 4.0](migrations/upgrading-to-4.md). For a
hands-on walk-through, including how to sort the warnings `yad doctor` prints after the upgrade, see the
[step-by-step upgrade guide](migrations/upgrade-guide-3x-to-4x.md).

Major versions are also published to a separate channel first. `npm install yadflow` always gives you
the stable line; `npm install yadflow@next` opts you into the next major while it is being proven.

## Platform support

Linux and macOS are first-class (CI runs the test suite, bash gates, and the
end-to-end harness on both). **On Windows, the agent hooks run natively, without WSL** (E113), and the
CLI code they reach has been fixed for Windows — CI runs the hook scripts and those CLI tests on Windows.
The rest of the CLI is not yet tested there. Requires **Node.js ≥ 18**.

| On Windows | What to know |
| --- | --- |
| Agent hooks | Each hook is a Node script (`hooks/*.mjs`) that the agent runs as `node <script>`, so nothing needs bash or an execute bit. `node` must be on the PATH your agent runs with — if it is not, the hooks silently do not run |
| Claude Code | Runs hook commands in **Git Bash** (part of Git for Windows). Without Git Bash it falls back to PowerShell, and the hooks do not run there. `yad doctor` warns when it cannot find Git Bash |
| Cursor | Runs hook commands through PowerShell. The entry is `node hooks/<script>.mjs`, which PowerShell runs as it is |
| Line endings | Set `git config core.autocrlf input` in the Product clone. With `true` (the Git for Windows default) git checks files out with CRLF line endings. yad's own managed files still compare equal, but an approval is bound to an artifact's exact bytes, so reviews approved elsewhere read as stale. `yad doctor` warns about this on Windows |
| Check gates | Still bash scripts (`checks/*.sh`). They run on your CI runner, not on your machine |
| Not yet tested on Windows | The full test suite and the end-to-end harness run on Linux and macOS only. A machine with no Git Bash is not covered for Claude Code |

### Upgrading from a release before E113

The hooks used to be bash scripts (`hooks/*.sh`). `yad check
--fix` (or `yad update`) rewrites each hook entry to the Node command and deletes the old script — but
only a copy yad's own record (`.sdlc/managed.json`) proves it wrote and nobody changed. A script you
edited, or one your own hook entry still runs, is kept. The old script is also kept until the rewritten
settings file is **committed**: yad never commits that file for you, and a teammate who pulls must not get
an entry that runs a deleted script. So the order is: `yad check --fix`, commit `.claude/settings.json` and
`.cursor/hooks.json`, then `yad check --fix` again to remove the old scripts. Everyone on the team should
upgrade together: an older yadflow does not know the new entries, and its `check --fix` puts the old
script and entry back beside them.

## Troubleshooting (`yad doctor` + error codes)

**A CI check failed on a pull request?** Every gate's rules, exemptions and failure messages, with what
to change for each, are in [CI gates](GATES.md).

**A committed CI or gate file that is a link** (#222). `yad doctor`, `yad check`, `yad update` and setup read
the CI workflows, `.gitlab-ci.yml` and its fragments, the gate scripts under `checks/`, the git hooks and the
old `_bmad/sdlc/config.yaml` only as plain files. A link (to `/dev/zero`, or out of the Product), a dangling
link, a folder or a device in one of those places is never read: each check answers as it does for a missing
file, so a link never hangs a command and never makes yad read a file it does not own. Nothing is ever written
through a link:

- A file yad installs that is a link is replaced by yad's file (a new file renamed into the link's place), and
  setup and `yad check --fix` say so ("it was a link"). Its `.yad-orig` backup is read only from a plain file and
  written the same way, so a backup name that is a link is replaced too.
- A file yad installs that has a folder or a device in its place, is larger than 64 MiB, or sits under a linked
  folder of the Product (`.github/` as a link, say) is not written. `yad check` and setup name it, with the fix,
  and still write every other file.
- A git hook that is a link (some tools install theirs so), or that sits in a linked hooks folder, is not read and
  not written. `yad doctor`'s `git-hook` row says "`<hook>` is a link, so yad did not read it" (or "sits in the
  linked folder `<folder>`") and asks you to make sure the file it points to runs yad's line. A hook that changed
  between the check and the write is left alone; the new hook is written through a new file and a rename, with its
  mode set on that file.

### The `shape` section — is this project on the right file shape?

`yad doctor` reports what shape your state files are in, against the shape this release writes, one
line for the project and one per epic:

```text
  shape
  ✓ this project is on shape 10, the engine is on shape 10
  ✓ EP-checkout is on shape 10, the engine is on shape 10
```

| What it says | What it means | What to do |
|---|---|---|
| on the same shape | nothing to do | nothing |
| *N file(s) do not record it yet* | those files predate the stamp. They count as shape 1, so they are **correct**, just silent | optional: `yad migrate --apply` writes it in |
| *N file(s) are **behind*** (warn) | this release expects a newer shape | `yad migrate` to preview, then `yad migrate --apply` |
| *N file(s) are **newer** than this yadflow* (fail) | they were written by a newer release | upgrade the CLI. **Never** migrate — that would move them backward and lose what the newer version wrote |
| *N are **CI-owned** and behind* (warn) | in verified mode CI is the only writer of those files, so `yad migrate` will not touch them | nothing. The next `yad gate` command, or CI's next gate sync, moves them and the warning clears |
| *N step(s) belong to no phase* (warn) | a step id this release does not recognise — so no skill runs it and `yad next` cannot guide it | check the spelling, or upgrade if the step comes from a newer release |
| *N epic(s) record a lifecycle profile nobody defined* (warn) | `profile` in `state.json` is not one of the six routes | set it to the route the chain walks, or delete the key and let it be derived |
| *N epic(s) record a route their chain is not on* (warn) | the recorded name and the steps disagree, and the steps are cleanly on another route | the chain is what every gate walks. Correct `profile` in `.sdlc/state.json` |

The reading comes from the same code `yad migrate` previews with, so the two can never disagree. In
`--json`, each shape check carries a `shape` object with the engine's version and a per-file list, so
CI can act on the detail rather than parsing the sentence.

**Two names for one file (E122).** `hub` became Product, so the Product's settings file is
`.sdlc/product.json` and each epic's PR record is `product-prs.json`. Until v5, yad writes the old names
too (`.sdlc/hub.json`, `hub-prs.json`), with the same bytes, because check gates an older yadflow put in
your repos open `.sdlc/hub.json` by that path.

| | what happens |
|---|---|
| which name is read | the new one; the old one only when the new one does not exist |
| both exist and agree | normal. `yad doctor` prints one line (`mirror:legacy-names`, ok) saying v5 deletes the old name |
| both exist and **differ** | no copy is picked. Every command but `yad doctor`, `yad migrate` and `yad report` refuses with `YAD-STATE-008` (the two editor hooks never refuse: `yad hook` guards as below, and `yad capture --hook` never fails by design); `yad doctor` fails it (`mirror:.sdlc/product.json`, or the epic's own check); the check gates print `FAIL [product-settings]` and fail (`risk-map`, which is advisory, prints a note and reads neither). The editor hook still guards a ledger edit when either copy says `verified` |
| to end a difference | `yad migrate` lists which keys differ. `yad migrate --apply` asks which copy to keep; `--keep product` or `--keep hub` answers it (needed without a terminal, and under `--json`, where the refusal is `YAD-CLI-001`). The copy not kept is backed up as `<file>.yad-orig`. This works on any shape, even when nothing else needs migrating |
| editing the settings by hand | edit `.sdlc/product.json`, then run `yad migrate --apply --keep product`. A Product that has only `.sdlc/hub.json` has not been migrated yet: edit that file — never create a `product.json` beside it by hand, or `--keep product` would copy that one file over every other setting |
| the gates' environment variable | `SDLC_PRODUCT_CONFIG` names the settings file for a gate; the older `SDLC_HUB_CONFIG` still works. The gate reads `SDLC_PRODUCT_CONFIG`, then `SDLC_HUB_CONFIG`, then `.sdlc/product.json`, then `.sdlc/hub.json`. Both variables set, naming files that differ: the gate fails |

`yad migrate` does not rename what is installed in your repos — `yad update` does that (the
`yad-hub-checks` workflow → `yad-product-checks`, the `yad-hub-bridge` skill → `yad-product-bridge`, the
GitLab `yad-hub-*` jobs → `yad-product-*`; see `renamed:` and `renamed-ref:` above). Nor does it touch your
own CI settings and scripts that name `.sdlc/hub.json` or `SDLC_HUB_CONFIG`: they keep working until v5;
change them by hand.

**Every other command warns first when the project is ahead.** If `.sdlc/cli-version.json` or the product
config says a newer file shape than this yadflow knows, each command prints one warning on stderr before
it runs — stdout and `--json` are unchanged — telling you to upgrade before relying on what it says.
`yad doctor` and `yad migrate` report it in their own words, and `yad hook` never prints it. This is what
a 3.x yadflow could not do for shape 8 (docs/migrations/shape-8.md).

When something is off, run `yad doctor` first — it checks the environment (git, gh/glab auth, node
version), the project state (`.sdlc/*.json` parse and point at real repos), and every epic ledger,
with a fix-it hint per finding. Failures carry stable, greppable codes, also printed by any failing
`yad` command — the table is at the end of this section, under [Error codes](#error-codes).

### The `index` section — is the Product index current? (E19)

One line about [`.sdlc/index.json`](#the-product-index-sdlcindexjson). It warns and never fails, because
nothing is lost while a derived file is behind. Nothing is said on a Product with no work items and no
index. On any branch other than the default one, a difference is expected — the index is written only on
the default branch — so the line says so and stays `ok`; only an unreadable file still warns there.

| What it says | What to do on a local Product | What to do on a verified Product |
|---|---|---|
| `.sdlc/index.json is current` | nothing | nothing |
| `… has not been built yet` | run `yad index` on the default branch, then commit it | nothing: CI builds it when it records the next merged review |
| `… is behind: it is not what this yadflow builds from the work items on disk` | the same | the same |
| `… cannot be read — <why>` | the same | the same |

### The `protection` section — does the platform require an approval? (E70)

yad never holds a merge itself. The platform does, through **branch protection** — the rules a
platform puts on a branch, such as "a pull request needs one approval before it can merge". How to set
it up for yad, on GitHub and GitLab, is [Branch protection](branch-protection.md); when any line in this
section warns, `yad doctor` ends the section with a link to that page (E48). On GitHub
these rules come in two forms: **classic branch protection** and the newer **rulesets**. The
`protection` section of `yad doctor` reads what the platform holds on the Product's branch and on
each connected repo's branch. It prints one line for each, and says where the answer came from.
`yad ci check` reads the rest: the checks required before a merge, force pushes, deletion and more (E160).

**Which branch.** The branch yad's files name: `default_branch` in `.sdlc/product.json` (`hub.json` on an
older Product) for the Product, and in `.sdlc/repos.json` for a code repo. That is the branch the gates merge into. When the platform's own
default branch is a different one, the line says so. When yad's files name no branch, the platform's
default is read, and the line says that too.

**What counts as an approval rule** — a required approval count above 0:

| Platform | Read from | Who may read it |
|---|---|---|
| GitHub | a ruleset's `pull_request` rule — every active rule on the branch, from the repo or its organisation (`GET repos/{owner}/{repo}/rules/branches/{branch}`) | anyone who can see the repo. A host whose API has no rulesets, such as an older GitHub Enterprise Server, answers 404, and the line says so |
| GitHub | classic branch protection's required reviews (`GET …/branches/{branch}/protection`) | **repo admins only** |
| GitLab | a project approval rule that applies to the branch (`GET projects/{id}/approval_rules`) | GitLab **Premium and Ultimate** only |

Some things are printed as facts beside the answer, and are not approval rules: whether the branch is
protected at all (for example, limits on who may push to it); that a code owner must approve a change to a file
CODEOWNERS lists; and, on GitHub, that a ruleset names a reviewer who must approve a change to some files.
Whether the branch is protected comes from the branch's own `protected` flag (`GET
repos/{owner}/{repo}/branches/{branch}` on GitHub, `GET projects/{id}/repository/branches/{branch}` on
GitLab — GitLab's flag also covers protection set for a whole group). On GitHub, "not protected" is never
taken from that flag alone: it is confirmed against the active rules on the branch, and if the two answers
disagree, or the rules gave no answer, the line says the protection is not known. The branch must exist: a branch
that yad's files name but the platform does not have is "not known", never "unprotected". A line states
only what the platform answered: who may merge into a protected branch, or push to it directly, is not
read, so no line says who can merge, or that the platform holds a merge. A fact that could not be read
is said as not known (for example "whether a code owner must approve some files is not known"). On
GitLab Free an approval is optional and never blocks a merge.

**"Not known" is never "fine", and never "unprotected".** A call that fails is not an answer. GitHub
answers 404 on classic protection to anyone who is not an admin — even for a branch it reports as
protected. So yad says "no rules" only when every call it needed succeeded. Otherwise the line says
**not known**, and why:

| Reason | What the line says |
|---|---|
| No platform set, and the remote names neither | `no platform (GitHub or GitLab) is set, so there is no platform to ask` |
| A platform yad does not read | `yad does not know the platform "bitbucket" (it reads GitHub and GitLab)` |
| `gh`/`glab` missing | `gh is not installed, so yad cannot ask GitHub` |
| Not logged in for that host | `gh is not logged in for github.com (or github.com did not answer)` |
| No remote URL | `no git remote URL yad can read, so it cannot tell which repo to ask about` |
| Offline | `yad could not reach github.com to read the repo acme/app (offline, or the host did not answer)` |
| Not an admin (GitHub classic protection) | `only a repo admin can read classic branch protection, and GitHub answered 404 (your login is not an admin)`. The reason adds `, or the branch is protected by rulesets alone` only while a ruleset could be there — an empty rules list, or a host with no rulesets API, leaves it out |
| A GitHub host with no rulesets API | `GitHub answered 404 for the rules on the branch, which a host without the rulesets API does` |
| GitLab approval rules refused | `GitLab refused to show the approval rules (HTTP 403): they need GitLab Premium or Ultimate, or your login may not read them` |
| A branch yad's files name that GitHub does not have, and that GitHub does not call the repo's default | `GitHub answered 404 for the branch mian, so this repo does not have it` — the repo was read with the same login moments before, and one permission covers both |
| A GitHub repo with no commits yet — the branch GitHub itself names as the repo's default, whether yad's files name it too or not | `GitHub answered 404 for the branch main, so this repo has no commits on it yet` |
| A branch GitLab says it does not have (the answer's body is `404 Branch Not Found`) | `GitLab answered 404 for the branch mian, so this project does not have it` — or, for the branch GitLab itself names as the project's default, `…so this project has no commits on it yet`. The hint does not offer access, because the answer ruled it out |
| A GitLab repository that could not be read (the body is `404 Repository Not Found`) | `GitLab answered 404 for the branch main because this project's repository could not be read (it is turned off for the project, or your access is too low to read it)`. GitLab checks the repository before it looks for the branch, so nothing is said about the branch. The hint names one action per cause: if you own the project and its repository is turned off, turn it on; otherwise ask a Maintainer or Owner for access to the repository, or to turn it on |
| A branch GitLab answered 404 for, with any other body | `GitLab answered 404 for the branch mian (it does not exist, or your login may not see it)` — reading a project and reading its repository are two GitLab settings, and GitLab answers 404 (not 403) for a repository your login may not read. yad names the cause only when the body is one of the two exact messages above. A reworded message, or one in another language on a self-hosted server, keeps this sentence word for word |
| A GitLab rule whose branch list yad cannot read | `GitLab listed an approval rule whose branch list holds a name yad could not read` |
| A repo or project answered 404 | `GitHub answered 404 for the repo acme/app (it does not exist, or your login may not see it)`. The hint names an action for each cause: check `git_url`, or ask for access |
| No default branch in yad's files, and none from the platform | GitHub: `no default branch is set in yad's files, and GitHub named none`. GitLab: `no default branch is set in yad's files, and GitLab named none (GitLab names it only to a login that can read the project's repository)`. GitLab leaves the default out of its answer for a login that cannot read the code, so on GitLab the hint names an action for each cause: set `default_branch` in yad's files, or get the repository turned on or your access raised |
| Reads turned off | `platform reads are turned off (YAD_PLATFORM_READ=0)` |

In `yad doctor --json`, each not-known answer carries `kind`, the reason as one word (`no-branch`, `empty`, `no-repository`, `no-default`, …). When a 404 proved why, it also carries `cause`: `branch` (the branch is not there) or `repository` (the project's repository could not be read). A 404 that left both open has no `cause`. On GitLab, a `no-default` answer also carries `defaultMayBeHidden: true`, because GitLab shows the default only to a login that can read the repository.

Three real lines from team Products, each with its hint:

```text
  ! Product (GitHub acme/app, branch `main`): This repo has no approval rules and no branch protection. Anyone with write access can merge anything. yad will record what happens, but it cannot stop anything here.
  → only GitHub can require an approval before a merge, in GitHub's branch protection or a ruleset for `main`; yad only reports what is set
  ✓ Product: a pull request into `main` on GitHub acme/app needs at least 2 approvals (from: a repo ruleset (id 7)); whether a code owner must approve some files is not known — yad reports this and enforces nothing
  → ask someone who can see GitHub's settings for `main` about what yad could not read
  ! Product: `main` is protected on GitLab acme/app, but whether a merge needs an approval is not known — GitLab refused to show the approval rules (HTTP 403): they need GitLab Premium or Ultimate, or your login may not read them; whether a code owner must approve some files is not known
  → on GitLab Free an approval never blocks a merge; on Premium or Ultimate, a Maintainer can see the approval rules for `main` in the project's merge request settings
```

| Line | Level (team) | Level (solo) |
|---|---|---|
| A pull request (GitLab: merge request) into a protected branch needs N approvals | ok | **warn** — you cannot approve your own pull request, so the merge is blocked unless you may bypass the rule (who may bypass is not read); on GitLab the merge may be blocked, by a project setting yad does not read |
| No approval rule **and** no branch protection, both proven, and no rule covering only some files — Part 3's banner, word for word | **warn** | ok, worded for solo mode |
| Not protected, and only some changes need an approval (a code owner or a named reviewer) | **warn** | ok |
| Protected, but no rule requires an approval — "on every change" when a rule covering only some files is true, or could not be read | **warn** | ok (with its hint, when something could not be read) |
| Protected, and whether a merge needs an approval could not be read | **warn** | ok |
| Not protected, and whether a merge needs an approval could not be read | **warn** | ok |
| Not protected, and the approval rules the platform has miss this branch — they reach protected branches only, or they name other branches (one rule reads in the singular) | **warn** | ok |
| Whether the branch is protected could not be read, and neither could the approval | **warn** | ok |
| A count was read, but whether the branch is protected could not be | **warn** | **warn** |
| No rule requires an approval, and whether the branch is protected could not be read | **warn** | ok |
| A merge request needs N approvals, but the branch is not protected, so a direct push skips them (GitLab) | **warn** | **warn** |
| Not known at all, with why | **warn** | ok |

"At least N" means part of the answer could not be read — for example classic protection, while a ruleset
asks for N, or a list that filled a whole page — or that several GitLab rules each ask for approvals and
their approvers may overlap. A count must be a whole number the platform gave; anything else (missing,
`2.5`, `true`, `"2"`) is "could not read", never 0 and never 1.

**It is advisory.** A line is a warning at most, never a failure: the platform holds a merge, and yad only
reports what is set. How to set up branch protection is not documented here. A line in this section
that has a fix-it hint prints it whatever its level — `yad doctor` otherwise shows a hint only for a line
that is not `ok`. That matters most in solo mode, where a line that could not be read is `ok`. A line that
was read in full, and has nothing to fix, has no hint.

**How it reads.** With your own `gh` or `glab` login, from the repo's own host — nothing is written,
and nothing is sent anywhere else. `gh auth status --hostname <host>` (or `glab`) is asked once per host.
Then, per repo, up to four read-only calls on GitHub (the repo, the branch, its rulesets, and classic
protection when GitHub's own flag says the branch is protected) and four on GitLab (the project, the
branch, its protected branches for the code-owner fact, and its approval rules). Each call has a 10-second limit. `YAD_PLATFORM_READ=0` turns the reads off, for example offline; every line then
says not known.

**Limits.**

- Only the first 100 entries of each list are read. When a full page leaves the answer open, the line says
  not known, or "at least N" when it found a count.
- GitHub rulesets in "evaluate" or "disabled" mode are not active, so they are not counted.
- Who may bypass a rule (for example an admin) is not read.
- Who may push directly to a protected branch is not read (GitLab's `push_access_levels`). On GitLab a
  direct push by someone allowed to push skips the merge request, and with it the approval rule.
- On GitLab, a line does not mention the project's approval rules that reach other branches only, except
  on an unprotected branch where nothing else requires an approval; it says what does and does not hold a
  merge into this branch.
- On GitLab, whether a code owner must approve is read from the project's own protected-branch list, which
  leaves out protection set for a whole group — and a group's setting takes precedence over the project's.
  So only an entry for the branch that says yes is proof; an entry that says no proves nothing, and only a
  branch that is not protected proves that no code owner is needed. Anything else is "not known".
- GitLab's tier (Free, Premium, Ultimate) is never guessed. Only two answers say anything about it: a list
  of approval rules that came back settles it (that endpoint answers on Premium and Ultimate only), and a
  refusal (401, 403 or 404) leaves it open, which is the one case a hint mentions Free. An answer that
  settles nothing — offline, a server error, a body yad could not read — names no tier, and its line points
  at what could not be read.
- A source named the same way is named once: a hundred rules from one ruleset read as one source. The
  count beside it does not change — two GitLab rules that share a name are still two rules, so the line
  still says "at least".
- In CI, `gh` logs in with the job's token, which usually cannot read classic branch protection: the line
  then says not known (HTTP 403 or 404), never "no rules".
- GitHub's own `protected` flag is the starting point, but yad never takes "not protected" from it alone.
  It confirms with the active rules on the branch. If the flag says "not protected" while GitHub also lists
  active rules, the two answers disagree, and the line says the protection is not known — beside whatever
  it did read about the approval. The same when the rules gave no answer: a call that failed, or a 404,
  which on that endpoint is a host without the rulesets API.
- On a GitHub host that has no rulesets API (an older GitHub Enterprise Server), every read goes through
  that 404, so "not protected" is never proven there: a branch GitHub's own flag calls protected still
  prints as protected, and any other branch prints as not known. Part 3's banner, which needs a branch
  proven unprotected, is therefore never printed on such a host.
- A GitLab report rule (such as Coverage-Check or License-Check) asks for an approval only when its report
  fails, so it is not counted as an approval rule. A GitLab approval rule that does not say which branches
  it covers, or that lists a branch yad cannot read, makes the count not known — or "at least N" when
  another rule applies. A listed branch that yad CAN read, and that matches, still settles it.
- A GitLab server served under a sub-path (`https://host/gitlab/group/project`) is not supported: the
  sub-path is read as part of the project's path, and GitLab answers 404.

### Gate-integrity findings (no code — the message names the epic and step)

Three checks verify that what the ledger *claims* is still true of the files on disk. They carry no
`YAD-*` code because each is about one epic's contents, not a malformed install:

| Finding | Meaning | Fix |
|---------|---------|-----|
| `contract surface drifted from its lock` (**fail**) | `contract.md`'s `CONTRACT-SURFACE` block no longer hashes to what `.sdlc/contract-lock.json` pins — the surface was edited without a re-lock, so the lock proves nothing and every downstream `contract-check` compares against a stale value | re-run the `yad-architecture` Step 5 recipe and re-open the architecture gate |
| `contract-lock.json exists but carries no usable sha256 hash` (**fail**) | the lock file is present but empty/`null`/malformed. An epic that simply has not locked yet has **no file**, so "present but unusable" is a decorative lock, never a pre-lock state | re-lock the surface, or delete the file |
| `pointer-lock` findings (**fail**) | a change-epic that inherited architecture copies its parent's hash verbatim; doctor follows the pointers to the epic that holds `contract.md`, with the same walk `yad epic new --parent` runs (several hops, #598). It fires when a lock along the way re-locked (the copy is stale), when a referenced lock is missing, when `ref` is not another epic's `.sdlc/contract-lock.json` inside `epics/`, when the pointers loop or go on for more than 8 hops, when a folder or file along the way is a link, or when the last epic's `contract.md` is missing or no longer matches its lock. A lock that is sound over several hops is **ok**: CI's `contract-check.sh` follows the same chain with the same rules (#233), and the message names the epics it passed through | re-copy the parent hash, or re-author architecture in this epic (`yad-change`) |
| `<step> is done, but all N approval(s) are bound to an older <artifact>` (**warn**) | the artifact changed after the gate passed. Nothing pulls the step back on its own — `yad gate sync`/`ci`, `yad status` (owed) and `yad next` say it too (#418), but not in solo mode; doctor says it in solo mode as well | re-open the review (a fresh PR/MR) so the record matches what shipped; before Build starts, `yad gate reopen <epic> <step> --reason "<why>"` walks the chain back and requires the gates again (#322) |

> **Upgrading to the aligned contract hash?** The CLI used to omit the trailing newline the documented
> `awk … | shasum` recipe includes, so its digest differed from every lock file's. Lock files are now
> verifiable, but architecture approvals recorded under the old digest go stale once — expect the
> `…all N approval(s) are bound to an older…` warn on a step that already passed, and a re-approval on
> one still in review. See `skills/yad-architecture/SKILL.md` Step 5.

### Error codes

| Code | Meaning | Fix |
|------|---------|-----|
| `YAD-ENV-001` | git is not installed or not on PATH | install git — every yad command needs it |
| `YAD-ENV-002` | platform CLI (gh/glab) missing or not authenticated | install it and authenticate — `gh auth login` (GitHub) or `glab auth login` (GitLab); the gate degrades to local without it |
| `YAD-ENV-003` | Node.js older than the supported range | install Node 22 or newer (yadflow 4 runs on 18 and later) |
| `YAD-ENV-004` | Node.js is end of life (18 to 21): yadflow 4 still runs on it, but it gets no security fixes, and yadflow 5 needs Node 22 or newer. `yad doctor` warns in its `node` row, and every other `yad` command prints one line on stderr (not `yad hook` or `yad capture --hook`, whose output reaches an agent, and not a run that stops before the command, such as `--help`, `--version` or a usage error) | install Node 22 or newer (an LTS line) |
| `YAD-STATE-001` | a ledger/config JSON file exists but does not parse, is a link or not a plain file, or is larger than 64 MiB (#215: no real Product file comes near that size, so yad refuses it before reading it, and the message names the file and the limit); or a file yad reads or writes in the Product sits under a folder of the Product that is a link — `.sdlc/`, `epics/`, an epic's folder, `.sdlc/build-state/`, `.claude/` and so on (#214: the message names the linked folder by its path in the Product. yad's plain reads, its JSON and atomic writes, and its file and folder copies never go through it, and since #235 neither do the status line in story and epic files (`yad sync-status`, `yad gate reopen`, `yad build ship`/`done`), the gate's review comment and approval records, and the stub `epic.md` that `yad epic new --issue` makes. A file yad writes into a code repo (its `.claude/settings.json`, `checks/`, `.sdlc/managed.json`, `.sdlc/product-link.json`, `.coderabbit.yaml`, `.gitmessage`) is checked against the repo's own folders the same way. A Product whose `.sdlc` itself is a link stops every command that works on it, since its settings say whether it is verified. A path outside the Product is read as before) | fix the file or restore from git — never delete a ledger blindly; a file that is too big, from a commit where it had its real size; a linked folder: remove the link (`git rm <folder>`), then restore the real folder from a commit where it was a folder (`git checkout <good-commit> -- <folder>`) — a plain `git checkout -- <folder>` brings the committed link back |
| `YAD-STATE-002` | a ledger/config file parses but has the wrong shape | fix the file or restore from git (the message names the field) |
| `YAD-STATE-003` | a registered repo path is missing or not a git repo | fix the path in `.sdlc/repos.json` or re-connect the repo. A repo *outside* the project root (a sibling, `../backend`) that is simply absent from this checkout is a **warn**, not this failure — for both, the hint names `yad repo clone` when that command would clone it (E81), and says why when it would not. A path that is there but refused — outside the workspace, through `.git`, or a folder with no `.git` — is reported with that reason, and doctor runs no git in it (in this check or in its risk-map, CODEOWNERS, protection and product-link checks) |
| `YAD-STATE-004` | an epic step cannot be skipped, deferred, put back, or unblocked in its current state | the step must be one the epic's own [lifecycle route](#lifecycle-profiles-the-route-an-epic-takes) marks optional — `ui-design` on `classic` and `analysis-first` — and needs a `--reason`; it can be skipped only up to authoring it (before its review opens / before the step after it starts — `stories`, on `classic`); `yad unskip` works until a step past that one starts (the stories review, on `classic`). `yad defer` and `yad undefer` follow exactly the same rules, and neither will change a step the other one set aside. A step that is `blocked` must be cleared with `yad unblock` before it can be skipped or deferred, and `yad unblock` refuses a step that is not blocked. A chain on **no** route has nothing optional: fix `step:off-route` first |
| `YAD-STATE-005` | an authoring step is stranded behind its completed review gate | a pre-3.11 `gate sync` could advance a review step while leaving its author step `in_progress`, silently blocking every later step (and the parallel `test-cases` track). Run `yad gate repair <epic>` |
| `YAD-STATE-006` | a Build ledger (`build-log`/`trust-log`) is locked by another yad process writing it | every read-modify-write on these ledgers (`--retro-ship`, `yad review reconcile`, `yad tidy up`) takes an exclusive lock, so two runs can never interleave and lose an entry. Wait for the other command and re-run; a lock left by a killed process is reclaimed automatically after 30s, or delete the `.lock` directory the message names |
| `YAD-STATE-007` | an epic cannot be seeded — the profile, the type or the existing ledger refuses it | `yad epic new` was given a lifecycle profile it cannot seed. The message lists the ones it can: `classic`, `analysis-first`, `chore` or `spike`. The Product level (`foundation`) is seeded only by `yad foundation new` |
| `YAD-STATE-008` | a file kept under two names says different things under each: `.sdlc/product.json` and `.sdlc/hub.json`, or an epic's `product-prs.json` and `hub-prs.json` (E122) | until v5 yad writes both names with the same bytes; `product.json` is the one read, and `hub.json` is kept for check gates an older yadflow installed. When they differ no copy is picked for you, so every command but `yad doctor`, `yad migrate` and `yad report` refuses, and the gates FAIL. Run `yad migrate` to see which keys differ, then `yad migrate --apply` to choose the copy to keep (`--keep product` or `--keep hub` without a terminal or under `--json`); the other copy is backed up as `<file>.yad-orig`. Editing the settings by hand? Edit `.sdlc/product.json`, then run `yad migrate --apply --keep product` (on a Product that has only `.sdlc/hub.json`, edit that; nothing else is needed) |
| `YAD-STATE-009` | a Build record cannot be written in its current state: no lane yet, a step out of order, the review step moved with `yad build step`, a PR/MR not merged or from another task's branch, a task with no ship (#346); two PRs/MRs that are not closed carrying one task, a merged PR/MR whose merge commit or ship file `yad build ship` would refuse, or a platform `yad build merged` cannot read (#355); a follow-up with no ship to add it to, or already recorded (#350) | the message names what to run first — usually `yad build start <story> --repo <r>`, `yad build step …` for the lane's current step, or `yad build ship …` for each task still owed |
| `YAD-STATE-010` | an epic worktree cannot be added or removed in its current state: the folder is already there, the repo has no origin remote, is not cloned or is kept inside the Product's folder, the epic's worktree is gone but git still lists it, the fetch failed; or, to remove, it holds uncommitted or untracked files, commits on no remote, a status git cannot read, a lock, an operation half done, or you are inside it (#115) | the message lists each reason with its fix; `yad worktree remove` removes nothing until all of them are fixed |
| `YAD-STATE-011` | the project brain (`.sdlc/brain/graph.json`) or a Graphify graph cannot be read, or names a format this yadflow does not read (E176) | run `yad brain build` again; for a Graphify graph with a newer `schema_version`, install the vetted Graphify (`uv tool install graphifyy==0.9.108`) |
| `YAD-STATE-012` | an epic cannot be seeded with `--seed`: the value is not `bootstrap` or `pack`, or the type, the route or another flag does not allow a setup epic | `yad epic new <slug> --seed bootstrap\|pack` takes a `feature` on `classic` or `analysis-first`, with no `--stub`, `--parent` or `--issue`. The message names what to drop |
| `YAD-CFG-001` | the Product settings (`product.json`, or `hub.json` on a Product that has only that name) name an unknown platform | expected `github`, `gitlab`, or `null` — fix it or re-run `yad setup` |
| `YAD-CFG-002` | `design.json` names an unknown design tool | expected one of `config.yaml` `design.tools` (e.g. `figma`, `pencil`, `openpencil`), or `none` — fix it or re-run `yad setup` |
| `YAD-CFG-003` | `testing.json` names an unknown testing tool | expected one of `config.yaml` `testing.tools` (e.g. `playwright`, `cypress`, `pytest`, `maestro`), or `none` — fix it or re-run `yad setup` |
| `YAD-CFG-004` | `learning.json` names an unknown learning tool | expected one of `config.yaml` `learning.tools` (e.g. `deeptutor`), or `none` — fix it or re-run `yad setup` |
| `YAD-CFG-005` | the Product settings (`product.json`, or `hub.json` on a Product that has only that name) set a platform but are missing `git_url` (needed to scope auth + open PRs), or its `git_url` names only a host with no repo path (#513: then every platform read uses the origin remote instead, and doctor says so) | add `git_url` to `.sdlc/product.json` (`.sdlc/hub.json` on a Product that has only that name; when both exist, then run `yad migrate --apply --keep product`), or re-run `yad setup` — it backfills a missing one from the origin remote, and replaces one that names no repo when origin names one on the same host (an SSH alias or a fork on another host is never copied into the shared settings). Until then, reads take the host from the settings and the repo path from origin |
| `YAD-CFG-006` | `.sdlc/skills.json` binds a step to something that is not a skill name | each value must be a skill name (a string) or a non-empty list of them. `yad doctor` warns and names the steps; the engine ignores those lines and runs its default skill. Fix the line, or `yad skill unbind <step>` |
| `YAD-CFG-007` | `.sdlc/toolbox.json` has a line that does nothing: a tool this yadflow does not ship, a choice other than `use` or `skip`, or a custom tool that is incomplete (no role, fallback or `detect`), malformed (a bad id, `install` or `source`, a path in `bins`), listed twice, or uses a shipped tool's id (E86) | `yad doctor` warns and names each line; `yad toolbox list` ignores those lines and shows the default. Fix the line by hand, or `yad toolbox remove <id>` — it clears whatever the file holds under that id — and add the tool again. An entry with no id, or an empty one, is out of `remove`'s reach: fix it by hand |
| `YAD-CLI-001` | a `--json` run needed an answer only a prompt could give (E1) | a `--json` run never asks a question. Pass the answer as a flag (`yad --help` lists them), set `SDLC_NONINTERACTIVE=1` to take the defaults, or run without `--json`. A refused `setup`, `new`, `init` or `join` lists the unanswered questions in `questions` (E159) |

Filing a bug? The fastest path is **`yad report`** — it files the issue for you in the yadflow repo
with **auto-scrubbed** diagnostics (versions, tool present+authenticated booleans, the Product platform
enum, the error code/hint, a path-scrubbed message, and the failing command + flag *names* only). It
never posts absolute paths, hostnames, git URLs, repo names, logins/emails, epic IDs, branch
names, or flag values; it shows you the exact payload and asks before posting to the public repo, and
searches for duplicates first. After an unexpected failure the CLI also **offers** to run it for you —
set `YAD_NO_REPORT=1` to opt out. Prefer a hand-written issue? Attach `yad doctor --json` (names,
paths, and check results only — review and redact before posting).
