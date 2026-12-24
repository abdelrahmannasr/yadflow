#!/usr/bin/env node
// `yad` — setup/maintenance + the PR-driven review gate + build helpers for the SDLC module.
import fs from 'node:fs';
import path from 'node:path';
import { VERSION } from '../cli/manifest.mjs';
import { c, log, warn, proseToStderr, closePrompts, askYesNo, refuse, beginJSON, inJSON, emitJSON, jsonEmitted, jsonFailure, stripAnsi, isPlainObject, forTerminal, nodeSupport, nodeEndOfLife, ENVELOPE_KEYS, setProductRoot, refuseLinkedSettings } from '../cli/lib.mjs';
import { runLedgerGuardHook, runStagedLedgerGuard, runAgentGuardHook } from '../cli/hook.mjs';
import { VALUE_FLAGS, LIST_FLAGS, lastOf } from '../cli/argv-flags.mjs';

const helpText = (profiles, autoText = '') => `${c.bold('yad')} — setup, review-gate & build helpers for the SDLC Workflow module  ${c.dim('v' + VERSION)}

${c.dim('Every command but `yad hook` takes --json: one JSON object on stdout, every other line on stderr')}
${c.dim('(docs/CLI.md, "--json on every command").')}

${c.bold('Start a workspace')} ${c.dim('(the folder holding product/ and the code repos side by side)')}
  ${c.dim('--dir: for init, the workspace; for new and join, the folder the workspace is made in')}
  yad new <name>       Greenfield: make <name>/product/, git init it, run setup inside it. Creates
                       no remote — prints the gh/glab line to run yourself. Takes the setup flags
  yad init             Brownfield, in the folder that already holds your repos: make product/ (or
                       use the one there; --path <folder> names it), run setup, offer each repo found
  yad join <url> [folder]
                       Clone the Product into [folder]/product/ (default: the URL's last name) and
                       every repo it registers; a failed repo clone is reported, never fatal. Then
                       only per-machine steps: git-ignored skill copies + the git pre-commit hook.
                       Last, \`yad member add\` (below): your member file, on a branch with its own
                       PR/MR — the only shared change join makes. A problem there never fails join.
                       --ide-targets <a,b> picks the AI tools; under --json it is required (asked
                       before the clone), and a missing platform login comes back as your step (E159)

${c.bold('Setup & maintenance')}
  yad setup            Guided first-run setup (profile interview, install, connect & wire repos,
                       then the tools this project uses that are missing — offered, never installed)
                       profile flags: --solo | --team <n>, --greenfield | --brownfield,
                       --monorepo | --separate, --tools | --no-tools (configure design/testing/learning now)
                       every other answer: --ide-targets <a,b>, --platform <github|gitlab|none>,
                       --default-branch <name>, --design|--testing|--learning <tool|none>
                       (--design-url, --testing-url), --reconfigure | --no-reconfigure,
                       --git-init | --no-git-init, --connect <all|none|names>,
                       --add-repo <name>=<path>[,<platform>[,<branch>]] (repeat it),
                       --coderabbit <all|none|names>. Under --json a missing answer is refused before
                       anything is written, with the questions to ask (E159)
  yad check            Report what is missing / drifted / modified / stale / legacy (read-only)
  yad check --fix      Reconcile: fill what is missing, update what changed
  yad update           Apply drift only (alias for: check --fix --scope=changed);
                       installs newly-added skills, updates changed skills + gate scripts,
                       and migrates pre-2.0 sdlc-* installs to the yad-* names.
                       A managed file whose edit yad can prove (its recorded sha) is
                       reported 'modified' and left alone; --overwrite-local replaces
                       it. Anything else it cannot account for is replaced only after
                       a <file>.yad-orig backup
  yad update --dry-run Preview the update (as yad check --scope=changed): writes nothing
  yad update --push    Also commit each repo's applied changes and push them straight to the
                       default branch of the Product + every connected repo (a chore(yad-update)
                       commit; no PR — the push-on-main yad-update-guard runs verified-commits
                       + commit-message). Announce the team & pause merges first. Also works as
                       'yad check --fix --push'; --allow-branch permits a non-default branch
  yad update --open-pr Instead of --push: commit each repo's changes on its own branch
                       (chore/yad-update-v<version>), push it, and open a PR/MR into the
                       default branch, so the checks run and a person merges it. Works on a
                       protected branch. Each repo must be on its default branch; it is left
                       there. Also 'yad check --fix --open-pr'
  yad doctor [--json]  Environment + state health: tools/auth, config files,
                       repo paths, epic ledgers (exit 1 on any failure)
  yad signing check [--json]
                       Will your commits be signed and marked Verified? Reads this folder's git
                       config, the key it names, and your account on the Product's platform (the
                       key listed for signing, a verified email). Read-only; exit 1 on a gap (E160)
  yad ci check [--repo <name> | --all] [--json] [--dir <Product>]
                       Will yad's checks hold a merge? For the Product and each registered repo
                       (from inside one repo: that repo; --repo picks one code repo, --all every
                       one — not both): yad's CI files, the default branch's protection, the
                       checks required before a merge, force pushes, deletion. Read-only; each
                       gap names the settings page or the yad command; exit 1 on a gap (E160)
  yad migrate [--apply] [--keep product|hub] [--json]   Move this project's state files onto the shape
                       this yadflow expects. Prints what WOULD change and writes
                       nothing until --apply, which copies each file it rewrites to
                       <file>.yad-orig first. Safe to run twice — the second run
                       reports there is nothing to do. When .sdlc/product.json and
                       .sdlc/hub.json (or an epic's product-prs.json and hub-prs.json)
                       disagree, --apply asks which copy to keep; --keep answers it
  yad sync-status [epic]   Update artifact frontmatter status (draft/in-review/approved)
                       from .sdlc/state.json — all epics if omitted (--dry-run to preview)
  yad report [-m <text>]   File a bug in the yadflow repo with auto-scrubbed diagnostics
                       (no paths/hosts/repo names/logins/flag values). Also offered
                       automatically after an unexpected failure. YAD_NO_REPORT=1 disables.
                       --kind enhancement files an idea instead of a bug. --json previews
                       (never posts) and gives a \`confirm\` value; --post --confirm <value>
                       then posts that exact text with no prompt — for an AI agent, after
                       the person said yes to the preview.
  yad hook ledger-guard    ${c.dim('harness-invoked, not typed')} — refuse an agent's edit to the
                       CI-owned gate ledger in verified mode and name the command that owns
                       the transition. Reads a tool-call payload on stdin (or --path <p>);
                       exit 0 allows, exit 2 denies with the reason on stderr. With
                       --format cursor the verdict is JSON on stdout instead, for a harness
                       whose pre-edit hook asks for permission rather than reading an exit
                       code. Wired into .claude/settings.json and .cursor/hooks.json by
                       setup / check --fix. With --staged it judges the files a commit is
                       about to record instead — the git pre-commit hook check --fix
                       installs in this clone refuses a person's hand commit to the ledger.
  yad hook agent-guard     ${c.dim('harness-invoked, not typed')} — before an agent's shell command:
                       refuse a yad command only the person runs (gate approve, comment,
                       advance, reopen; commit --manual), a PR/MR approval or merge (gh,
                       glab, their api), skipping the git hooks (--no-verify or -n,
                       YAD_HOOK_DISABLE, core.hooksPath), or a force push, and say
                       what to do instead. Reads the shell payload on stdin; answers in the
                       protocol the payload names (Cursor: JSON; Claude Code: exit 2).
                       A speed bump, not proof. Wired on every Product by setup / check --fix.
                       A person's YAD_HOOK_DISABLE=1 skips it.

${c.bold('Parallel agents')} ${c.dim('(one git worktree per epic, or per story — #115)')}
  yad worktree add <epic> [--story <story>] [--repo <name>|--all] [--dry-run]
                                       Make the epic's own worktree beside the Product (or beside a code
                                       repo with --repo; the Product and every repo the epic names with
                                       --all), detached at origin/<default>. A code repo's ignored
                                       node_modules are linked, not reinstalled. Open the agent's session
                                       in that folder, and make the step's usual branch there.
                                       --story: one worktree per story instead, <repo>--<story>, beside
                                       each code repo the story names (or the one --repo names); never
                                       a Product one. Refused for a story of another epic, a story with
                                       no file, or with --all
  yad worktree list [<epic>] [--json] The yad worktrees of the Product and every repo: story, branch,
                                       changes, commits on no remote, locked, folder gone
  yad worktree remove <epic> [--story <story>] [--repo <name>|--all]
                                       Remove them — refused, removing nothing, while one holds
                                       uncommitted or untracked files, commits on no remote, a lock or an
                                       operation half done, or you are inside it. No override.
                                       --story: only that story's, also when its file is gone; without
                                       it, never a story's

${c.bold('Team members')} ${c.dim('(identity only — no roles, no reviewers, no allowlist)')}
  yad member add [--no-push]           Prove who you are and write .sdlc/members/<platform>-<login>.json:
                                       your account on the Product's platform (logs you in if needed;
                                       under --json it never does: the login is the person's step),
                                       your other GitHub/GitLab accounts and git emails that the platform
                                       says are VERIFIED (stored hashed). One commit per email on
                                       yad/member/<login>, pushed, with a PR/MR. Never your checkout
  yad member list [--json]             Every member: active (committed or approved within the TTL,
                                       default 90 days), idle (quiet, still has access), left (the
                                       platform says no access — off the team list) or unknown
  yad member remove [<login>] [--reason <why>]
                                       Delete a member file — your own, or anyone's with --reason

${c.bold('Issues and work items')} ${c.dim('(read live from GitHub issues and GitLab issues, tasks and incidents)')}
  yad issues [list]                    Items of the Product and every registered repo, with priority,
                                       type, status, assignee and other labels. Filter with --priority
                                       --type --status --label --assignee --me --repo --since --until
                                       --date; order with --sort. Repeat --label to need every one.
                                       --format html writes a page you can sort and filter; titles are
                                       included, so check it before sharing it outside the team
  yad issues labels [--dry-run]        Create the predefined priority, type and status labels each repo lacks
  yad scan file <f> --repo <r>         File a scan's findings on the repo's tracker, by category and priority (the yad-scan skill runs it)
  yad issues new --title <t> [--body-file <f>] [--type <t>] [--priority P1] [--assignee <login>|--me] [--repo <r>]
                                       Open an issue / work item (in the Product repo unless --repo names one)
  yad issues assign <ref> <login>|--me|--none · label <ref> --priority P1 --type bug --add <l> --remove <l>
  yad issues edit <ref> [--title] [--body-file] · comment <ref> --body-file <f> · close <ref> · reopen <ref>
  yad issues sync [--dry-run]          Update linked items: status and type labels, and close once every epic shipped
  yad issues show <ref>                One item in full. <ref> is 12 (Product repo) or <repo>#12
  yad issues link|unlink <ref> <EP>    Link an item to an epic: comments on it and sets its type and status labels

${c.bold('Daily standup')} ${c.dim('(derived live, read-only, facts only — no score, no ranking)')}
  yad standup                          Each member on the team list: done since the last standup
                                       (commits, approvals, comments, closed steps, ships, merged
                                       PRs/MRs), working on now (owned steps, open claims, drafts, open
                                       PRs/MRs) and waiting (gates on their steps, their next move, their
                                       PRs/MRs with failing checks or no approving review). Then the
                                       people seen who are not on the list, and who has left.
                                       Window: from midnight of the previous working day (Monday reads
                                       back to Friday). Asks the platform about the Product and every
                                       registered repo; one it cannot read says "platform not read"
                                       flags: --since <YYYY-MM-DD>|<N>h|<N>d, --tz <zone> (default UTC),
                                       --member <login> | --me, --format md|html, --out <file>, --json

${c.bold('Progress map')} ${c.dim('(E181 — read-only; names as roles, no score, no ranking)')}
  yad map [--open]                     The road to Production as one moving picture: epics, stories, tasks
                                       and branches flowing through each repo's Development branch into
                                       Production, with who owns, built, reviewed and approved each part.
                                       A local page on 127.0.0.1 with a one-time key; Ctrl-C stops it
  yad map --html [<file>] [--open]     The same page as one file, saved in the local reports folder; it
                                       lights what moved since the last saved map
  yad map --live [--open]              The page draws itself again when the ledger or a repo changes
                                       flags: --anonymous (every person as "Person A…", for sharing
                                       outside the team), --fetch (git fetch origin first; downloads
                                       only), --json. The Production branch is "map.production" in
                                       product.json, else guessed (and the page says so)

${c.bold('Brand')} ${c.dim('(E184 — the look every page yad makes wears)')}
  yad brand [show] [--json]            The brand the pages wear: the Product's (.sdlc/brand.json) or
                                       yadflow's, with its colours, fonts, logo and any problem
  yad brand init [--from <DESIGN.md>] [--logo <file>] [--mark <file>] [--force]
                                       Make .sdlc/brand.json from the Product's DESIGN.md (its YAML
                                       front matter or :root block); says each colour it found and
                                       each it did not. For prose, ask the agent (yad-brand skill)
  yad brand check [--json]             Is the brand file usable, readable (contrast) and current

${c.bold('Saved reports')} ${c.dim('(E180 — on this machine only, never committed)')}
  yad reports [list] [--json]          Every report saved in the local reports folder, newest first, each
                                       marked fresh or stale (the Product changed since it was made).
                                       The folder is <product>--reports beside the Product, or
                                       $YAD_REPORTS_DIR. Reports land there when no --out is given:
                                       standup, usage, issues list --format, brain view --html
  yad reports open <n|file>            Open one in the browser
  yad reports prune --older-than <days> | --missing [--apply]
                                       Remove saved reports older than that, or with --missing only drop
                                       catalog entries whose file is gone (a dry run without --apply)

${c.bold('Team usage (EM adoption & behavior report)')}
  yad usage                            Build a per-member report (HTML) from git + the SDLC ledgers
                                       (derived, read-only — writes no tracked state)
                                       flags: --out <path> (default: the local reports folder),
                                       --since <YYYY-MM-DD> --until <YYYY-MM-DD> | --all,
                                       --member <name>, --format html|json|md, --repos (code commits)

${c.bold('Where am I / what next')}
  yad epic new <slug> --issue <ref>    Seed from an item: its label sets the type; a defect or change finds its parent or gets a stub
  yad epic new <slug> [--type <t>] [--profile <p>] [--stub] [--parent <epic> --inherits <bases>] [--seed bootstrap|pack] [--json]
                                       Seed a new epic's lifecycle: writes its step chain from a
                                       profile, plus empty approval/comment ledgers and reviews/.
                                       --type feature|chore (default feature). A change/defect/
                                       hotfix needs --parent: it takes the parent's route, and
                                       --inherits epic,architecture,contract,ui-design carries
                                       those steps by reference (satisfied, bound to the owner's
                                       hash). Carrying the contract writes a pointer-lock instead
                                       of a second contract (E42). The yad-change skill triages.
                                       --profile ${profiles.join('|')} (default classic).
                                       classic and analysis-first are the full chains; chore and
                                       spike are E40's short lanes — epic + stories, with the
                                       analyst's brief in front for a spike. Neither carries an
                                       architecture gate, so neither may move the contract surface.
                                       --stub seeds a brownfield anchor instead: the same chain
                                       with every step blocked behind backfill-pending, so a
                                       defect can thread off a feature that shipped before the
                                       Product existed (yad backfill promote --full wakes it).
                                       Writes no epic.md, no branch and no commit: run the skill
                                       the chain names next. Refuses an epic that already has one
  yad backfill promote <epic> --repo <name> --feature <feature> [--full] [--json]
                                       Turn a stub into a real anchor once its backfill spec
                                       (specs/backfill/<feature>/spec.md in that repo) says exactly
                                       verified: true. Writes epic.md (verified: true, no stub:, a
                                       backfill: line) and state.json (no kind: stub; backfill-done,
                                       or with --full the epic step opened) together, or neither.
                                       Says which is missing when it refuses; refuses a verified ledger
  yad foundation new [--json]          Seed the Product level (E75): the Foundation's two-step chain
                                       in foundation/.sdlc/, plus empty ledgers and reviews/. Run once
                                       per product, before any epic — then the yad-discovery skill
                                       authors its sections. Refuses a second one, and a product still
                                       on the old epics/EP-discovery/ (yad migrate converts that)
  yad foundation publish [--dry-run]   After the Foundation review: one issue / work item per roadmap feature, a milestone per phase
  yad foundation status [--json]       Which roadmap features are started: reads each proposed epic id
                                       in roadmap.md and reports planned / in-shape / in-build /
                                       shipped from the epic ledgers. Read-only — the roadmap's Status
                                       column is no longer kept by hand
  yad next                             Project-wide: the one next action to take (or run setup)
  yad next <epic>                      The single next action for one epic (skill or yad command)
  yad next <epic> --check <step>       Exit 0 if <step> is runnable now, else 1 (precondition guard)
  yad next --all                       Every active epic's next action at once
  yad next [<epic>] --json             The same answer as a machine-readable action object (for
                                       agents/CI) — always every epic, so --all is implied
  yad guide [<epic>] [--json]          The brief an AI agent reads before each step (E157): what the
                                       step is for, mandatory or skippable, who does it, the skills
                                       that fit, what the agent runs, and what only the person can do
                                       (with the exact steps and the command that confirms it). With
                                       no Product yet, the command to start one and the questions it
                                       asks, each with its flag (E159). Read-only
  yad status [--brief] [--no-fetch] [--json]
                                       Where the work stands in ~20 lines, for after a context reset:
                                       this checkout's task and its Build step, each open epic and its
                                       next action, your open PRs/MRs, and what is owed (debt, blockers,
                                       hotfix debt, follow-up PRs). --brief is the only form today;
                                       --no-fetch asks no platform
  yad skill list [--profile <p> | --epic <id>] [--json]
                                       Which skill runs which step, whether that is one route's
                                       choice, the project's or the engine's default, and whether
                                       each skill is installed here (--epic: that epic's route)
  yad skill bind <step> <skill> [<skill> ...] [--profile <p>]
                                       Bind a step to a skill of your own — for every epic, or
                                       with --profile for epics on that route only (it wins).
                                       Several skills run in the order given — each costs tokens.
                                       Warns when the skill is not installed here
  yad skill unbind <step> [--profile <p>]
                                       Drop the binding; the step goes back to the project-wide
                                       binding, then the engine's default
  yad skill recommend [<step>] [--profile <p> | --epic <id>] [--json]
                                       Hand-picked skills from the recommended pools for each step,
                                       why each fits, whether it is installed here, and the bind
                                       command (pool skill first, yadflow's skill last). Binds nothing
  yad toolbox list [--json] [--dir <folder>]
                                       The external tools yadflow can use — core (offered at setup),
                                       recommended (skill pools, Docker MCP, two Unity MCPs), the connectors and
                                       this project's own — whether each is found here, whether this
                                       project uses it, and what yadflow does without it. Installs nothing
  yad toolbox check [--json]           The tools this project uses that are not ready here, each with
                                       its install command and fallback. Never fails: none is required
  yad toolbox add <id>                 Use a tool in this Product (.sdlc/toolbox.json); prints how to
                                       install it, installs nothing. Your own tool: add <id> --custom
                                       --role "<text>" --fallback "<text>" --detect <kind>:<name>[,…]
                                       [--install "<type>: <command>"] [--source <https URL>]
  yad toolbox remove <id>              Stop using a tool in this Product, or drop one of your own
  yad toolbox connect <id> [--verify [--replace]]
                                       What putting a tool on this machine takes (E165): the steps the
                                       agent may run after your yes (pinned installs), the ones that
                                       are yours, and the question to ask. Runs nothing. --verify
                                       checks it is found here, then records it as the team's choice;
                                       --replace when that replaces the team's current tool
  yad local-setup [list] [--json]      The local setup script (E185): the steps each team member's
                                       machine needs (.sdlc/local-setup.json, shown in LOCAL-SETUP.md),
                                       each with why and what it changes, and whether it is done here.
                                       Runs only yad's own checks, never a step
  yad local-setup done <id>…           Record on this machine that you did these steps (a step yad can
                                       check must pass its check first)
  yad local-setup skip <id> --reason <text>   Record that you said no to a step; it is asked again
                                       only when the step changes. Both write inside .git, never a file
                                       anyone commits
  yad local-setup add --from <step.json>   Add one of your team's steps (a JSON object: id, title,
                                       purpose, impact, when, commands, and check, verify, person if
                                       wanted) to the script and LOCAL-SETUP.md; commit both
  yad local-setup remove <id>          Take one of your team's steps out again
  yad detect [--json] [--dir <folder>] Which skills, agents, MCP servers and plugins are installed
                                       for the agents that work here — in this folder and in your
                                       home folder, and which agents read each place. Read-only;
                                       MCP servers are named, never their commands or settings
  yad skip <epic> <step> --reason <text>   Mark an optional step N/A for this epic. Which steps
                                       those are comes from the epic's lifecycle route — on classic
                                       and analysis-first, ui-design: a backend/API/data epic with no
                                       UI. Stays visible & auditable (reason recorded, gate
                                       short-circuited); refused once any later step has started
  yad unskip <epic> <step>             Put a skipped step back in the chain (\`skip --undo\` does the
                                       same), until the step that follows it is finished or work
                                       past it starts — on classic, until stories are done
  yad skip <epic> <story> --repo <name> --reason <text>
                                       Skip a whole Build lane: this story needs no change in this
                                       repo (E39). Written to build-state/<story>.json; commit it with
                                       yad checkpoint --push. Refused before the stories review passes
                                       (edit the story's repos: instead), for a repo the story does not
                                       declare, once work started or a ship is recorded, and for the
                                       story's last lane. No single Build step can be skipped
  yad unskip <epic> <story> --repo <name>
                                       Put a skipped Build lane back; yad-run adds it on its next run
  yad defer <epic> <step> --reason <text> [--debt]
                                       Set an optional step aside to do LATER: marks it deferred.
                                       Say who is waiting for it in the reason. Same steps and same
                                       refusals as skip; the chain goes on, its review is still owed.
                                       --debt marks it owed back: yad next and yad doctor remind
                                       you until its review passes
  yad undefer <epic> <step>            Put a deferred step back, at any time. After later work has
                                       finished, the step re-opens beside that work, which stays done
  yad unblock <epic> <step>            Clear a recorded blocker once the wait is over: moves the
                                       step off blocked and removes its record in one write
  yad dial <step> [--to auto|human] [--json]
                                       A Shape author step's advance dial, for the whole project (E34),
                                       kept in .sdlc/automation.json. No --to shows it. A review gate is
                                       always human. Recorded only for now: nothing drives a Shape step
                                       on its own until the engine runs agents
  yad dial open-pr [--to auto|human] [--json]
                                       The standing approval to open a task's PR/MR once its checks
                                       pass (\`yad open-pr --via auto\`), for the whole project. The
                                       merge is always a person's; the kill switch holds it at human
  yad dial <epic> <story> --repo <name> <step> [--to auto|human] [--json]
                                       A Build lane step's dial (spec, tasks, implement, checks), in
                                       build-state; on auto the yad-run skill moves past it after a clean
                                       run. Shows the step's run record as advice, never as a rule
  yad kill --reason <text>             Kill switch: hold every step at advance: human. Recorded in
                                       .sdlc/automation.json — who, when and why
  yad unkill [--reason <text>]         Turn the kill switch off; each step follows its own dial again
  yad mode [solo --reason <text> | team [--reason <text>]] [--json]
                                       Who must approve. Solo waives approvals on every review gate (the
                                       merge still decides); team counts them. Records who, when and why.
                                       No word reads the mode. Open reviews follow it from their next sync

${c.bold('Review gate (Shape)')}
  yad gate open <epic> <artifact>      Open the review PR/MR; mark the step in_review. The review
                                       branch must already be on origin (it is never created here)
  yad gate sync <epic> [artifact] [--pr <n>]
                                       Pull PR state -> ledger; advance on approved+resolved+merged.
                                       With no recorded PR, resolves it from the review branch; --pr
                                       names one (and overrides a stale recorded pointer). Advisory
                                       in verified mode — there, recover with 'yad gate ci' below
  yad gate comments <epic> [artifact]  Fetch unresolved review comments to address
  yad gate status <epic>               Show each review step + approvals
  yad gate approve <epic> <artifact> --by <name> [--engagement verified|none]
                                       No platform only: record an approval, bound to the artifact's
                                       content (an edit revokes it). Reports the verdict; never advances
  yad gate comment <epic> <artifact> --by <name> [--count <n>] [--new-round]
                                       No platform only: record who commented, and how often, this round
  yad gate advance <epic> <artifact>   No platform only: pass the gate when its approvals hold
  yad gate repair <epic> [--push]      Close an author step stranded behind a passed review gate
  yad gate reopen <epic> <step> --reason <why> [--push] [--dry-run]
                                       Reopen an approved Shape step before Build starts: it and every
                                       later step go back, their approvals are revoked (kept in
                                       state.json reopens[]), and every gate from it is required again.
                                       --push commits it to the default branch (needed when verified)
                                       (YAD-STATE-005); --push commits state.json to the default branch
  yad gate review <epic> [artifact]    Print the grounding bundle for the review companion
                                       (artifact + risk + contract + PR + code-maps) — fun, easy review
  yad gate walkthrough <epic> [artifact]  Grounding bundle + ordered risk-tagged stops for the
                                       pair-review walkthrough (yad-pair-review) — guided, teaching review
  yad gate trailer <epic> [artifact] --body <text> [--pr <n>]
                                       Upsert the companion's 60-sec briefing into the PR/MR description
  yad gate ci [--branch <head>] [--pr <n>] [--merged]
                        CI entry (Product workflow): pre-merge is read-only (nothing pushed);
                        --merged advances the step + flips artifact status on the default branch

${c.bold('Build helpers')}
  yad commit --type <t> -m <subject> [--body <text>] [--manual --reason <why>]
                                       Commit by convention (trailers, atomic guard); --body adds a
                                       body above the trailers; --manual is
                                       the door past the Product's ledger hook, reason recorded
  yad story frames <story> [--json]    Show the design frames a story records (its design-frames
                                       list), with each frame's name, platform and link from the
                                       epic's design-links.json; warns on an ID it cannot find
  yad story retire <story> --reason <text> [--json]
                                       Retire an approved story that will not be built (#621): records
                                       it in build-state/<story>.json and skips each lane it declares;
                                       commit it with yad checkpoint --push. The epic seals once the
                                       other stories ship. Refused before the stories review passes,
                                       once the story is in-build or shipped, has a ship or started
                                       work, and for the last story left when none has shipped
  yad build start <story> --repo <r>   ${c.dim('(on the Product)')} Begin a story's Build lane in one repo
  yad build step <story> --repo <r> <step> in_progress|in_review|done|blocked [--reason <text>] [--run <uid>] [--via auto|agent|human] [--task <T>]
                                       Move the lane's current step; done records how it closed.
                                       --task <T> reopens implement/checks for the next task
  yad build amend <story> --repo <r> <step> --via auto|agent|human --reason <text> [--run <uid>] [--task <T>]
                                       Correct how a closed step closed; the earlier value is kept in
                                       its closed.amended list. --via auto names the trust run (--run)
  yad build trust <story> --repo <r> <step> --verdict <v> [--signal k=v] [--ran-by machine|human] [--note] [--task <T>]
                                       Record a step run's trust entry (prints its uid); --uid <uid>
                                       --verdict <v> finalizes one already recorded
  yad build ship <story> --task <T> --repo <r> --pr <n> [--follow-up]
                                       Record a ship from the MERGED PR/MR (merge commit, checks,
                                       approvers); not \`yad ship\`, which commits and opens the PR.
                                       Merged with no PR/MR: --merge-commit <sha> (no --pr) — the
                                       platform is asked which PR merged it. [--no-fetch]
                                       No platform to read: --merge-commit <sha> [--approver <login>]…
                                       --follow-up: a merged fix/<story>-<task>-followup-<words> PR,
                                       added to the task's ship (its followUps)
  yad build merged <story> --task <T> --repo <r> [--pr <n>] [--ship] [--follow-up] [--no-fetch]
                                       Ask the platform whether the task's PR/MR merged (found by
                                       its branch): shipped | merged | open | closed | none. One
                                       check, nothing waits; --ship records the ship once merged.
                                       --follow-up asks about the task's follow-up PRs instead
  yad build sync [<epic>] [--dry-run] [--no-fetch]
                                       Record every ship the code repos already show (what yad
                                       reconcile check finds merged with no ship), through yad build
                                       ship, then yad build done for each story now fully shipped;
                                       what it cannot record is listed with the command to run
  yad build done <story> [--no-fetch]  Every task shipped: status shipped, review step closed
  yad run checks [--title <text>] [--body <file>] [--base <ref>] [--no-build] [--no-fetch]
                                       Run every PR/MR gate here before you push, as CI would: this
                                       repo's own checks/ scripts against origin/<default>, with the
                                       Product's default branch written where CI checks it out (and
                                       removed after). Signatures are checked with git; the platform's
                                       Verified badge is judged in CI. install-deps runs npm ci (it
                                       replaces node_modules); --no-build skips it and build/test/lint.
                                       Exit 1 on any FAIL, 130 when stopped with Ctrl-C
  yad open-pr [--repo <name>] [--title <text>] [--via auto]
                                       Open a task PR/MR against the repo's DEFAULT branch (never a
                                       hardcoded main; --base overrides) — stage-aware on the Product: a
                                       review/EP-* branch opens the Shape artifact-review PR
                                       (delegates to gate open), any other Product branch uses the
                                       code-task template. --title sets the PR/MR title (default: -m,
                                       else the last commit's subject). --via auto: opened on the
                                       standing approval (yad dial open-pr) once this task's checks
                                       passed, and recorded on its lane
  yad ship --type <t> -m <subject> [--title <text>]
                                       Commit AND open the task PR/MR in one step (stage-aware).
                                       --title sets the PR/MR title (default: the commit subject)
  yad checkpoint [--push]              Commit the machine-written Build state on the Product
                                       (trust-log/build-log/build-state) — plus any story
                                       status: flip (→ in-build/shipped) backed by a build-log
                                       ship — as one audit-trail chore(product) commit; default
                                       branch only (--allow-branch to override); no-op when clean
  yad checkpoint --retro-ship <epic>/<story> --repo <r>
                                       Record a retroactive build-log ship for a PRE-TRACKING story
                                       (merged before ledger tracking), then carry its status: shipped
                                       flip in the same commit (--merge-commit <sha>, --task <t> opt.);
                                       one repo per run — re-run per --repo for a multi-repo story
  yad capture [--no-push]              Snapshot every changed Shape artifact onto your private
                                       yad/wip/<you>/<epic> branches — never your checkout; pushes them
                                       (a harness hook runs it after each agent edit, with --hook)
  yad claims [<epic>] [--no-fetch]     Who else is editing which artifact: read from everyone's
                                       capture branches (fetched first) — advice, not a lock; a claim
                                       ends 4 hours after the last save, or once the file is merged
  yad assign <epic> <step> [--to <name>] [--force]
                                       Assign an authoring step to one person (you, or their git
                                       name) — advice, not a lock: the capture hook warns anyone
                                       else who edits its files; --force replaces another owner
  yad unassign <epic> <step> [--force] Remove an assignment (someone else's needs --force)
  yad owners [<epic>]                  List every step assignment, and whether it is live
  yad fold <epic> <step>               End an authoring step: commit ITS artifacts as one commit,
                                       docs(<epic, lowercase>): author <step> (signed if git signs) — drafts
                                       stay on yad/wip/…; with ledger: local the epic's ledger rides along
  yad tidy up [<epic>] [--push]        Fold FINISHED Build shards (a shipped story's
                                       trust-log/build-log entries) back into the single folded
                                       ledger, as one chore(product) commit — the manual "pack it up"
                                       for the shard files; a no-op when nothing is foldable
  yad index [--json]                   Rebuild .sdlc/index.json — one summary line per work item,
                                       derived from their own files; the default branch only, with no
                                       override; on a verified Product CI writes it.
                                       --json prints it, built live, and writes nothing
  yad history [list] [--type t] [--theme x] [--thread EP-…] [--open|--done] [--json]
                                       Every work item, open and shape-done (Build is not counted),
                                       newest first — built live from their own files; writes nothing
  yad history show <id> [--json]       One work item: every step with its state and closing record,
                                       and the approvals recorded for each review step
  yad history search <text> [filters] [--json]
                                       Match text in ids, titles, themes, types, repos, and in who
                                       closed or merged a step, its PR and its commit
  yad brain build [--repo <name>] [--json]
                                       The project brain (E176): run Graphify (local, no LLM) in each
                                       connected code repo, then merge its code graph with the work items
                                       (epics, stories, tasks, contract surfaces, ships) into
                                       .sdlc/brain/graph.json — on this machine only, never committed
  yad brain query <text> [--limit <n>] [--json]
                                       The brain's nodes whose name holds <text>, each with its neighbours
  yad brain file <repo>/<path> [--repo <name>] [--limit <n>] [--json]
                                       One file (E179): the tasks and stories that declare it, the code it
                                       defines, the files that use it and that it uses, its ships, and the
                                       contract surfaces that reach it — what to know before editing it
  yad brain story <story-id> [--limit <n>] [--json]
                                       One story (E179): its epic, repos, tasks, every file they declare,
                                       and its ships
  yad brain status [--json]            Is the brain current, and is each repo's code graph current
  yad brain view [--open]              Draw the brain in a browser (E177): a local page on 127.0.0.1 with a
                                       one-time key, the code and the work in one graph — filter, search, a
                                       node's neighbours. Ctrl-C stops it
  yad brain view --html [<file>] [--open]
                                       The same page as one file that needs no server and no network
                                       (default: the local reports folder, never committed)
  yad brain view --live [--open]       Watch an agent work (E178): each file it reads, searches or edits and
                                       each command it runs lights up the brain, with a Now card, Plan vs
                                       reality and a timeline to replay. Needs "activity": true in the
                                       Product config (then yad check --fix). Shows what, never why
  yad brain view --html --live [<file>]
                                       The recorded activity as an offline replay file
                                       (default: the local reports folder, never committed)
  yad review trailer --repo <r> --pr <n> --body <text>   Post the companion's 60-sec briefing to a code PR/MR
  yad review context --repo <r> --pr <n>                  Print the grounding bundle for cards/chat
  yad review walkthrough --repo <r> --pr <n>              Bundle + ordered risk-tagged stops for the
                                                          pair-review walkthrough (yad-pair-review)
  yad review nudge --repo <r> --pr <n>                    Friendly @-mention on a bare code-PR approve
  yad review reconcile --epic <id> --repo <r> --pr <n>    Bridge: stamp engagement onto the build-log ship
  yad repo list                        Show connected repos (fresh / stale / not cloned here)
  yad repo clone [name]                Clone every registered repo missing on this machine, at its
                                       recorded path (the clone step of \`yad join\`). Never touches a
                                       repo already there; exits 1 when one could not be cloned
  yad repo sync [name]                 Switch each connected repo to its default branch and
                                       fast-forward it from origin; dirty repos are skipped
  yad repo refresh [name] [--push]     Re-pack a stale repo (a human decision). --push commits the
                       refreshed code-maps + registry as a chore(product): sync code-context … [skip ci]
                       audit commit and pushes it to the Product default branch (--allow-branch to override)
  yad repo features [<repo>] [--max <n>]
                                       Read-only: the candidate feature boundaries of each connected
                                       repo, from the files committed at HEAD, with their file and line
                                       counts (src/ lib/ packages/ apps/ when there, else the top-level
                                       folders; tests, docs and build output left out). --max (25; 1 to
                                       200) groups the smallest as "other". No fetch, nothing written
  yad repo pack <name> [--include <globs>] [--logs] [-o <file>|-]
                                       Pack one repo with Repomix the safe way (npx from an empty
                                       folder, the npm registry named): with no -o, its usual
                                       code-context pack (the registry is not stamped: \`refresh\` does
                                       that); -o <file>, or -o - for stdout (with no other line there,
                                       and no --json). --include: Repomix globs; --logs: the git log
  yad repo preview <name> [<pattern>] [--clear]
                                       Show, set or clear a repo's preview address pattern (#359), e.g.
                                       'https://pr-{pr}.myapp.dev' ({pr} {branch} {repo}). Review steps
                                       check the live page there; with none, they say "locally only"
  yad repo branch <name> [<branch>]
                                       Show or change the default branch recorded for one repo (#738):
                                       its task PRs/MRs' base and what \`yad repo sync\` switches to.
                                       Writes .sdlc/repos.json only; lists the platform steps left
  yad risk-map check [repo] [--json]   Warn where a code repo's .sdlc/risk-map (a risk level per
                                       directory, no names) has gone stale — advisory, never blocks
  yad risk-map draft [repo]            Add an 'unset' line for every directory the map does not cover
                                       (--dry-run prints it);
                                       never changes a line (the yad-connect-repos skill classifies them)
  yad codeowners check [repo] [--json] [--platform github|gitlab]
                                       Warn where a code repo's CODEOWNERS looks stale: a line that
                                       matches no file, a file the platform never reads or will not load,
                                       a line yad cannot read; plus a hint about @logins with no recent
                                       commit — advisory, never blocks, never writes the file

${c.bold('Feature threads (post-lock change management)')}
  yad thread                           List every feature thread (genesis → changes → defects)
  yad thread <epic> [--json]           Show one thread: its epics, the resolved current truth, open debt
  yad reconcile [check|refresh|wire]   Flag orphan drift + open hotfix debt across threads, and merged
                                       tasks with no build-log ship (advisory, never a gate — the gates
                                       block at merge)

${c.bold('Interactive docs (generated sites)')}
  yad docs list                        Show the docs target + per-site freshness
  yad docs build [--epic <id>|--overview]    npm-build a generated doc site
  yad docs deploy [--epic <id>|--overview]   Build + report the Pages deploy
  yad docs sync [--check|--refresh|--wire]   Staleness sweep; --wire installs the Pages CI
  yad docs brand <site folder> [--json]      A generated site wears the Product's brand (E186)

${c.bold('Options')}
  --dir <path>          Target project root. Without it, a Product command finds the Product from
                        where you are — any folder inside it, or inside a repo it registers
                        (via .yad-workspace.json) — and says so on stderr; a code-repo command
                        (commit, open-pr, ship, review) works on the repo you are in
  --type <t>            commit: feat|fix|docs|refactor|test|perf|build|ci|chore|revert
  -m, --message <s>     commit: subject / PR title
  --task <id>           commit: Task trailer, EP-<slug>-S<n>-T<NN> (else derived from the branch)
  --ai <id>             commit: co-author — claude|copilot|cursor|coderabbit|none (default none)
  --contract-change     commit/open-pr: mark the contract surface touched
  --manual              commit: on a verified Product, commit past the local ledger hook; needs
                        --reason, recorded as a Ledger-Override trailer. The ledger-guard check
                        on the pull request still judges the commit, and quotes the reason
  --risk <level>        open-pr: low|medium|high (default low)
  --repo <name>         open-pr: target a registered repo by name
  --title <text>        open-pr/ship: the PR/MR title (ignored on the Product's review/EP-* branch)
  --base <branch>       open-pr: override the PR/MR base — default is the repo's own default
                        branch (repos.json default_branch, else product.json default_branch for a PR
                        on the Product itself, else the platform, else origin/HEAD, else main); a
                        non-default base loses the AI first pass (warns, never blocks)
  --epic <id>           docs: target one epic's site (EP-<slug>)
  --overview            docs: target the project SDLC-overview site
  --check/--refresh/--wire   docs sync: report stale / rebuild / install Pages CI
  --dry-run             commit: print the message, do not commit
  --force               commit: bypass the atomic-file guard / re-copy unchanged files
  --branch <head>       gate ci: the review PR/MR head branch (review/EP-<slug>/<artifact>)
  --pr <n>              gate ci: the PR/MR number from the CI event
  --merged              gate ci: merge phase — advance the step on the default branch
  --no-push             gate ci: commit the ledger but do not push
  --push                check --fix / update: commit + push applied changes to the default branch
  --allow-branch        check --fix --push / update --push / repo refresh --push: allow committing on a non-default branch
  --overwrite-local     check --fix / update: replace managed files reported as 'modified'
                        (a <file>.yad-orig backup is written first)
  -h, --help            Show this help
  -v, --version         Print version

${c.bold('Environment')}
  YAD_NO_UPDATE_NOTIFIER=1   Silence the "update available" notice (also off in CI)
  YAD_NO_REPORT=1            Never offer to file a bug report after a failure
  YAD_PLATFORM_LOGIN=0       Name a record's author by git user.name; never ask gh/glab who is logged in${autoText}`;

// EP-autopilot: the `yad auto` lines of the help, only when the lock is on in the Product this folder is in
// (with it off, the help is exactly what it was). Never throws: a folder with no Product has no lock.
function autoHelp(commands, o) {
  try {
    const dirGiven = process.argv.slice(2).some((a) => a === '--dir' || a.startsWith('--dir='));
    const found = commands.findProduct(dirGiven ? o.dir : shellCwd());
    return found?.root && !found.problem && commands.lockState(found.root).on ? `\n\n${commands.autoHelpText(c)}` : '';
  } catch { return ''; }
}

const REPORT_USAGE = 'usage: yad report [-m <text>] [--kind bug|enhancement] [--json] | yad report -m <text> [--kind …] --post --confirm <value>';
const ISSUES_USAGE = 'usage: yad issues new --title <t> [--body-file <f>] [--type <t>] [--priority P0-P3] [--assignee <login>|--me] [--repo <name>] | assign <ref> <login>|--me|--none | label <ref> [--priority P0-P3] [--type <t>] [--add <label>]... [--remove <label>]... | edit <ref> [--title <t>] [--body-file <f>] | comment <ref> --body-file <f> | close <ref> | reopen <ref> | show <ref> | link <ref> <EP-id> | unlink <ref> <EP-id> | sync [--dry-run] | labels [--dry-run] | [list] [--priority P0,P1] [--type bug,feature,enhancement,security,tech-debt,suggestion] [--status todo,"in progress",done] [--label <name>[,<name>]]... [--assignee <login>|none|--me] [--repo <name>] [--since <date>] [--until <date>] [--date created|updated|due] [--sort priority|type|status|due|updated] [--closed-since <date>|<N>d] [--format md|html] [--out <file>] [--json] | yad issues labels [--dry-run] [--json]';
const STANDUP_USAGE = 'usage: yad standup [--since <YYYY-MM-DD>|<N>h|<N>d] [--tz <zone>] [--member <login>|--me] [--format md|html] [--out <file>] [--json]';


function parseArgs(argv) {
  const o = { _: [], dir: process.cwd(), fix: false, force: false, scope: 'all' };
  try {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--fix') o.fix = true;
    else if (a === '--force') o.force = true;
    else if (a === '--contract-change') o.contractChange = true;
    else if (a === '--manual') o.manual = true;
    else if (a === '--me') o.me = true;
    else if (a === '--none') o.none = true;
    else if (a === '--no-push') o.noPush = true;
    else if (a === '--no-fetch') o.noFetch = true;
    else if (a === '--no-build') o.noBuild = true;
    else if (a === '--push') o.push = true;
    else if (a === '--open-pr') o.openPr = true;
    else if (a === '--post') o.post = true;
    else if (a === '--allow-branch') o.allowBranch = true;
    else if (a === '--clear') o.clear = true;
    else if (a === '--logs') o.logs = true;
    // `-o` is `--out`'s short form, and `-o -` (#213: `yad repo pack … -o -`) names stdout, which a value
    // starting with `-` otherwise never is.
    else if (a === '-o') { if (argv[i + 1] === '-') { o.out = '-'; i++; } else o.out = takeValue(argv, ++i, a); }
    else if (a === '--overwrite-local') o.overwriteLocal = true;
    else if (a === '--merged') o.merged = true;
    else if (a === '--ship') o.ship = true;
    else if (a === '--follow-up') o.followUp = true;
    else if (a === '--overview') o.overview = true;
    // `--check` is a bare boolean for `docs sync --check`, but takes a value for
    // `next <epic> --check <step>`. Only the `next` command consumes the following token as a value —
    // scoping it to `next` keeps `docs sync --check overview` (and any other command) from swallowing a
    // positional. `o._[0]` is the command, already pushed by the time `--check` is seen in normal use.
    else if (a === '--check') { const v = argv[i + 1]; o.check = (o._[0] === 'next' && v !== undefined && !v.startsWith('-')) ? argv[++i] : true; }
    else if (a === '--all') o.all = true;
    else if (a === '--brief') o.brief = true;
    else if (a === '--missing') o.missing = true;
    else if (a === '--open') o.open = true;
    else if (a === '--html') o.html = true;
    else if (a === '--live') o.live = true;
    else if (a === '--anonymous') o.anonymous = true;
    else if (a === '--fetch') o.fetch = true;
    else if (a === '--done') o.done = true;
    else if (a === '--undo') o.undo = true;
    else if (a === '--debt') o.debt = true;
    else if (a === '--new-round') o.newRound = true;
    else if (a === '--hook') o.hook = true;
    else if (a === '--staged') o.staged = true;
    else if (a === '--stub') o.stub = true;
    else if (a === '--full') o.full = true;
    // setup profile flags (pre-answer the Step 0 interview, for CI/scripts)
    else if (a === '--solo') o.solo = true;
    else if (a === '--greenfield') o.greenfield = true;
    else if (a === '--brownfield') o.brownfield = true;
    else if (a === '--monorepo') o.monorepo = true;
    else if (a === '--separate') o.separate = true;
    else if (a === '--tools') o.tools = true;
    // E159: the yes/no setup answers, both ways, so an agent can pass what the person said.
    else if (a === '--no-tools') o.noTools = true;
    else if (a === '--reconfigure') o.reconfigure = true;
    else if (a === '--no-reconfigure') o.reconfigure = false;
    else if (a === '--git-init') o.gitInit = true;
    else if (a === '--no-git-init') o.gitInit = false;
    else if (a === '--refresh') o.refresh = true;
    else if (a === '--repos') o.repos = true;
    else if (a === '--wire') o.wire = true;
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--apply') o.apply = true;
    // The roadmap and the release check spell the default `--preview`. Accepting it means a script can
    // say what it means rather than relying on the absence of a flag.
    else if (a === '--preview') o.apply = false;
    else if (a === '--custom') o.custom = true;
    else if (a === '--verify') o.verify = true;
    else if (a === '--replace') o.replace = true;
    else if (a === '--json') o.json = true;
    else if (a === '-h' || a === '--help') o.help = true;
    else if (a === '-v' || a === '--version') o.version = true;
    // EP-autopilot-run-S05 (R2): `scopeGiven` tells "not given" from a value; the `all` default stays for check and update.
    else if (a.startsWith('--scope=')) { o.scope = a.slice('--scope='.length); o.scopeGiven = true; }
    else if (a === '--scope') { o.scope = takeValue(argv, ++i, a); o.scopeGiven = true; }
    else if (a === '-m' || a === '--message') o.message = takeValue(argv, ++i, a);
    // Repeatable (`yad build trust … --signal a=true --signal b=false`, `yad build ship … --approver x --approver y`).
    else if (LIST_FLAGS.has(a)) (o[a.slice(2)] ||= []).push(takeValue(argv, ++i, a));
    else if (a.startsWith('--') && a.includes('=') && LIST_FLAGS.has(a.slice(0, a.indexOf('=')))) {
      const value = a.slice(a.indexOf('=') + 1);
      if (!value) throw new Error(`${a.slice(0, a.indexOf('='))} expects a value`);
      (o[a.slice(2, a.indexOf('='))] ||= []).push(value);
    }
    else if (VALUE_FLAGS.has(a)) o[a.replace(/^--/, '')] = takeValue(argv, ++i, a);
    // `--flag=value` for the same flags. Without it the token matched nothing and fell through to the
    // positionals, where it was silently ignored — and for `yad hook ledger-guard --format=cursor`
    // that is not a cosmetic miss: the format goes undefined, the exit protocol is selected, and under
    // Cursor an empty stdout on an allow BLOCKS every file write. A flag spelling that silently
    // inverts a guard is worth accepting rather than quietly dropping.
    else if (a.startsWith('--') && a.includes('=') && VALUE_FLAGS.has(a.slice(0, a.indexOf('=')))) {
      const eq = a.indexOf('=');
      const value = a.slice(eq + 1);
      if (!value) throw new Error(`${a.slice(0, eq)} expects a value`);
      o[a.slice(2, eq)] = value;
    } else o._.push(a);
  }
  } catch (e) {
    // The command read so far, so the error handler knows WHICH command failed — the parse did not finish.
    e.parsedCmd = o._[0] ?? null;
    // The words read so far, so a refusal names `history show`, not the default action (E1 review).
    e.parsedWords = o._.slice(0, 2);
    throw e;
  }
  return o;
}

// E159: the setup answers beyond the profile flags, as `runSetup` reads them.
const setupAnswers = (o) => ({
  noTools: o.noTools, reconfigure: o.reconfigure, gitInit: o.gitInit,
  platform: o.platform === undefined ? undefined : String(o.platform).toLowerCase(),
  defaultBranch: o['default-branch'], designUrl: o['design-url'], testingUrl: o['testing-url'],
  // The tool names are read as setup reads a typed answer: in lower case.
  ...Object.fromEntries(['design', 'testing', 'learning'].map((k) => [k, o[k] === undefined ? undefined : String(o[k]).toLowerCase()])),
  connect: o.connect, addRepo: o['add-repo'], coderabbit: o.coderabbit,
});

// The command `main` is running, for the error handler (set once the arguments are read).
let runningCmd = null;

// The `command` a --json answer names: the command word, plus its action where it has one, as the
// user would type it (`gate status`, `history show`). An action left out is the one that ran
// (`yad skill` is `skill list`); a word that is not one of the command's actions is not added, so a
// refusal of `yad gate frobnicate` names `gate`, not a command that does not exist.
const ACTIONS = {
  epic: { known: ['new'] },
  backfill: { known: ['promote'] },
  foundation: { known: ['new', 'status', 'publish'] },
  skill: { known: ['list', 'bind', 'unbind', 'recommend'], default: 'list' },
  gate: { known: ['open', 'sync', 'comments', 'status', 'repair', 'reopen', 'review', 'walkthrough', 'trailer', 'ci', 'approve', 'comment', 'advance'] },
  review: { known: ['trailer', 'context', 'chat', 'cards', 'walkthrough', 'nudge', 'reconcile'] },
  tidy: { known: ['up'] },
  history: { known: ['list', 'show', 'search'], default: 'list' },
  brain: { known: ['build', 'query', 'file', 'story', 'status', 'view'], default: 'status' },
  repo: { known: ['list', 'refresh', 'pack', 'sync', 'clone', 'preview', 'branch'], default: 'list' },
  'risk-map': { known: ['check', 'draft'], default: 'check' },
  codeowners: { known: ['check'], default: 'check' },
  story: { known: ['frames', 'retire'] },
  docs: { known: ['list', 'build', 'deploy', 'sync', 'brand'], default: 'list' },
  reconcile: { known: ['check', 'refresh', 'wire'] },
  hook: { known: ['ledger-guard', 'agent-guard'] },
  toolbox: { known: ['list', 'check', 'add', 'remove', 'connect'], default: 'list' },
  'local-setup': { known: ['list', 'done', 'skip', 'add', 'remove'], default: 'list' },
  signing: { known: ['check'], default: 'check' },
  ci: { known: ['check'], default: 'check' },
  member: { known: ['add', 'list', 'remove'], default: 'list' },
  scan: { known: ['file'] },
  issues: { known: ['list', 'labels', 'show', 'link', 'unlink', 'sync', 'new', 'assign', 'label', 'edit', 'comment', 'close', 'reopen'], default: 'list' },
  worktree: { known: ['add', 'list', 'remove'], default: 'list' },
  run: { known: ['checks'] },
  build: { known: ['start', 'step', 'amend', 'trust', 'ship', 'merged', 'done', 'sync'] },
  reports: { known: ['list', 'open', 'prune'], default: 'list' },
  brand: { known: ['show', 'init', 'check'], default: 'show' },
  auto: { known: ['plan', 'choose', 'status', 'calibrate', 'stop'] },
};
// E80 — how each command finds its folder. A PRODUCT command works on the Product; a REPO command works
// on the code repo it runs in and reads the Product beside it. The rest take their folder as given:
// `setup` and `new`/`init`/`join` make one, `report` and `hook` read what is there.
const PRODUCT_CMDS = new Set([
  'check', 'update', 'doctor', 'migrate', 'usage', 'sync-status', 'epic', 'backfill', 'foundation', 'skill', 'next',
  'skip', 'unskip', 'defer', 'undefer', 'dial', 'mode', 'kill', 'unkill', 'unblock', 'gate', 'checkpoint',
  'capture', 'claims', 'assign', 'unassign', 'owners', 'fold', 'tidy', 'index', 'history', 'repo',
  'risk-map', 'codeowners', 'docs', 'thread', 'reconcile', 'member', 'standup', 'issues', 'scan', 'build', 'worktree', 'ci',
  'story', 'brain', 'reports', 'map', 'local-setup', 'brand', 'auto',
]);
// `status` reads the Product but must keep the folder it ran in: "here" is that checkout's task branch (#349).
const REPO_CMDS = new Set(['commit', 'open-pr', 'ship', 'review', 'run', 'status', 'guide']);
// The Product commands that WRITE its files without first checking it is one. Run from a code repo they
// wrote an epic, a dial or the module into it; they refuse instead (E80). The rest either only read, or
// already refuse a folder that is not a Product.
function writesProduct(cmd, o) {
  const action = o._[1];
  if (cmd === 'update' || cmd === 'kill' || cmd === 'unkill') return true;
  // EP-autopilot: `auto plan`, `calibrate` and `choose` write the Product's autopilot/ record.
  if (cmd === 'auto') return ['plan', 'calibrate', 'choose'].includes(action);
  // `build merged` only asks the platform, unless --ship records what it found.
  if (cmd === 'build') return action === 'sync' ? !o.dryRun : action !== 'merged' || !!o.ship;
  if (cmd === 'check') return !!o.fix;
  // `brain build` writes the brain into the Product. `brain view --html` with no file named saves into the
  // Product's local reports folder (E180), so it needs the Product found too: else the shared refusal.
  if (cmd === 'brain') return action === 'build' || (action === 'view' && !!o.html);
  if (cmd === 'epic' || cmd === 'foundation') return action === 'new';
  if (cmd === 'backfill') return action === 'promote';
  if (cmd === 'skill') return action === 'bind' || action === 'unbind';
  // `local-setup add|remove` write the Product's committed script (E185 part 3).
  if (cmd === 'local-setup') return action === 'add' || action === 'remove';
  // `brand init` writes the Product's .sdlc/brand.json: only into a Product found (review 1).
  if (cmd === 'brand') return action === 'init';
  // `story retire` writes the story's build-state (#621).
  if (cmd === 'story') return action === 'retire';
  if (cmd === 'dial') return o.to !== undefined;
  if (cmd === 'member') return o._[1] === 'add' || o._[1] === 'remove';
  if (cmd === 'worktree') return o._[1] === 'add' || o._[1] === 'remove';
  // `--wire` writes a CI workflow and `brand` writes the Product's brand into one site: each needs the Product
  // found. `--refresh` does not: it works on the sites the folder holds, rebuilding each stale one, and (E186)
  // writing the brand of the folder it runs in into a stale site's own blocks — as it wrote `dist/` before.
  if (cmd === 'docs') return (action === 'sync' && !!o.wire) || action === 'brand';
  return false;
}

// Where the person IS, as their shell says it: a repo reached through a link (`ws/backend -> /src/backend`)
// is inside the workspace by the path they typed, and not by the one the disk resolves to.
function shellCwd() {
  const pwd = process.env.PWD;
  try { if (pwd && path.isAbsolute(pwd) && fs.realpathSync(pwd) === fs.realpathSync(process.cwd())) return pwd; } catch { /* the disk's path, then */ }
  return process.cwd();
}

const ALWAYS_JSON = new Set(['gate review', 'gate walkthrough', 'review context', 'review chat', 'review cards', 'review walkthrough']);
export function commandName(words) {
  const [cmd, action] = words;
  if (!cmd) return null;
  const a = ACTIONS[cmd];
  if (!a) return cmd;
  if (action === undefined) return a.default ? `${cmd} ${a.default}` : cmd;
  return a.known.includes(action) ? `${cmd} ${action}` : cmd;
}

// A value flag must be followed by a token; erroring beats silently passing `undefined` downstream.
function takeValue(argv, i, flag) {
  const v = argv[i];
  if (v === undefined || v.startsWith('-')) throw new Error(`${flag} expects a value`);
  return v;
}

async function main() {
  // `--json` is read from the raw arguments too, so a refusal from the parser itself (a flag with no
  // value) still answers as one object.
  if (process.argv.slice(2).includes('--json')) beginJSON(null);
  const o = parseArgs(process.argv.slice(2));
  const cmd = o._[0];
  // `yad repo pack <name> -o -`: stdout is the pack, so every line yad says goes to stderr, from the first.
  if (cmd === 'repo' && o._[1] === 'pack' && o.out === '-') proseToStderr();
  runningCmd = cmd ?? null;
  // The grounding bundles a skill parses are JSON with or without the flag, so they are always a
  // --json run: one object on stdout, a refusal included, and every other line on stderr.
  if (o.json || ALWAYS_JSON.has(commandName(o._))) beginJSON(commandName(o._));
  if (o.version) return inJSON() ? emitJSON({}) : log(VERSION);
  // Only `repo pack` reads `-o -` as stdout; to any other command it would be a file named `-`.
  if (o.out === '-' && !(cmd === 'repo' && o._[1] === 'pack')) return refuse('-o - (stdout) is only for `yad repo pack`', 'name a file with -o <file> (or --out <file>)');

  // THE HOT PATH, handled before anything heavy is loaded. `yad hook ledger-guard` runs inside the
  // agent's tool loop on every file-editing call, and it needs `cli/hook.mjs` alone. Everything else
  // lives behind the single dynamic import below, so the hook no longer pays for 29 modules it does
  // not use — measured at ~30ms of module loading against ~14ms for what it actually needs.
  //
  // It sits above the help and the newer-shape warning deliberately: `--help` is not a hook call, and
  // the warning is already excluded for `hook` below because its stderr is the channel a block reason
  // reaches the model on.
  if (cmd === 'hook') {
    const [, action] = o._;
    // Its stdout is already a protocol (Claude Code reads the exit code, Cursor a permission object),
    // so it takes no --json (E1).
    if (inJSON()) return refuse('yad hook takes no --json — its output is the protocol the agent reads', 'run it without --json');
    // E158: the agent guard, before an agent's shell command.
    if (action === 'agent-guard') { await runAgentGuardHook({ format: o.format ?? null }); return; }
    if (action !== 'ledger-guard') return refuse(`unknown hook: ${action ?? '(none)'} (ledger-guard, agent-guard)`);
    // `--staged` is the git pre-commit half (E48): the files come from the index, never from stdin.
    if (o.staged) { runStagedLedgerGuard(); return; }
    runLedgerGuardHook({ paths: o.path ? [o.path] : [], format: o.format });
    return;
  }

  // The same hot path for the post-edit capture hook (E43): it runs after every agent edit, never fails,
  // and needs `cli/capture.mjs` alone.
  if (cmd === 'capture' && o.hook) {
    const { runCapture } = await import('../cli/capture.mjs');
    try { await runCapture(o.dir, { hook: true, noPush: !!o.noPush, format: o.format || null }); } catch (e) { process.stderr.write(`  • yad capture: ${e.message}\n`); }
    process.exitCode = 0;
    return;
  }

  // Every other command. One await, once, for a process that is about to do real work anyway.
  const commands = await import('./commands.mjs');
  if (o.help || !cmd) {
    const text = helpText(commands.seedableProfiles(), autoHelp(commands, o));
    return inJSON() ? emitJSON({ help: stripAnsi(text) }) : log(text);
  }
  // E80: find the Product from wherever yad runs. `--dir` always wins. Otherwise a Product command runs
  // against the Product found by walking up — from any subfolder of the Product, or from inside a repo it
  // registers (through `.yad-workspace.json`) — and says where, on stderr. A code-repo command keeps acting
  // on the repo it runs in, and is handed the Product to read (its registry: name, platform, branch).
  const dirGiven = process.argv.slice(2).some((a) => a === '--dir' || a.startsWith('--dir='));
  // E85: where `check` and `update` look for tools, and whose choices they read — worked out from the
  // folder the person ran yad in (or named), before a Product command moves `o.dir` to the Product.
  let toolboxAt = null;
  if (PRODUCT_CMDS.has(cmd) || REPO_CMDS.has(cmd)) {
    const found = commands.findProduct(dirGiven ? o.dir : shellCwd());
    toolboxAt = { from: commands.toolsFolder(found, dirGiven ? o.dir : shellCwd()), product: found?.root ?? null };
    const shown = (p) => path.relative(process.cwd(), p) || '.';
    if (found?.problem) warn(`${found.problem} — using ${o.dir}`);
    else if (found?.elsewhere) {
      // The workspace folder itself, or a repo the Product does not register: no Product here, but the
      // person is one `cd` away from it — say so, rather than let "run yad setup" make a second one.
      if (PRODUCT_CMDS.has(cmd)) warn(`this folder is not in a repo the Product registers — the Product is ${shown(found.elsewhere)}: cd there, or pass --dir ${shown(found.elsewhere)}`);
      else if (cmd === 'status' || cmd === 'guide') o.productElsewhere = shown(found.elsewhere);
    } else if (found?.root && REPO_CMDS.has(cmd)) o.product = found.root;
    else if (found?.root && !dirGiven && found.via !== 'here') {
      o.dir = found.root;
      process.stderr.write(c.dim(`Product: ${shown(found.root)} (${found.worktree ? `${found.worktree}'s worktree` : found.via === 'workspace' ? `from ${commands.WORKSPACE_FILE}` : 'above this folder'})\n`));
      // Run from inside one code repo, the per-repo commands work on THAT repo, not on every one the
      // Product registers (they take the repo's name as their second word).
      // The CHECKOUT must be the registered repo's own: these commands work on `<Product>/<path>`, so from a
      // worktree (on another branch) or a nested repo they cover every repo instead (E80 review 3, #515).
      if ((cmd === 'risk-map' || cmd === 'codeowners') && o._[2] === undefined) {
        const hit = commands.registeredCheckoutFor(found.root, dirGiven ? o.dir : shellCwd());
        if (typeof hit?.meta?.name === 'string') o._[2] = hit.meta.name;
      }
      // `yad ci check` the same way: that repo, unless --repo or --all says otherwise.
      if (cmd === 'ci' && o.repo === undefined && !o.all) {
        const hit = commands.registeredCheckoutFor(found.root, dirGiven ? o.dir : shellCwd());
        if (typeof hit?.meta?.name === 'string') o.repo = hit.meta.name;
      }
    }
    // #214: the Product's folder, once settled, is where a file is read or written only when no folder on
    // its way is a link. The Product found, never a `--dir` subfolder of it; nothing when none was found.
    // A Product whose `.sdlc` is a link stops here (YAD-STATE-001): a lenient read of its settings would run
    // a verified Product as an unverified one.
    if (found?.root && !found.problem && !found.elsewhere) { setProductRoot(found.root); refuseLinkedSettings(found.root); }
  }
  // A command that WRITES the Product never writes into a folder that is not one (a code repo, say).
  // Asked by each such command AFTER its own usage checks, so a mistyped command still hears what is
  // wrong with it first.
  const noProduct = () => {
    if (!writesProduct(cmd, o) || commands.hasProduct(o.dir)) return false;
    refuse(`no Product here (${o.dir}) — yad ${cmd} writes the Product's files`, 'run it from the Product, from inside a repo it registers, or pass --dir <the Product>; `yad new` / `yad init` start one');
    return true;
  };
  // A project written by a newer yadflow is warned about before any command reads it (docs/migrations/
  // shape-8.md). Not on `hook` — its stderr is the channel a block reason reaches a model on — and not
  // where the command reports the same thing itself (doctor, migrate) or runs before a project exists.
  if (!['hook', 'doctor', 'migrate', 'setup', 'report', 'detect', 'toolbox', 'new', 'init', 'join'].includes(cmd)) commands.warnIfProjectAhead(o.dir || process.cwd());
  // E161: an end-of-life Node, once per run, on stderr (so --json stays clean). `hook` has returned above
  // (its stderr is the channel a block reason reaches a model on); `doctor` says it in its own node row.
  // YAD_TEST_NODE_VERSION stands in for the running version in tests only.
  const nodeNow = process.env.YAD_TEST_NODE_VERSION || process.versions.node;
  if (!['hook', 'doctor'].includes(cmd) && nodeSupport(nodeNow) === 'end-of-life') process.stderr.write(`${c.yellow(`! ${nodeEndOfLife(nodeNow)}`)}\n`);
  // E122: the Product's settings (or an epic's PR ledger) under two names that say different things.
  // Every command refuses rather than pick one — whichever it picked, somebody's edit would be silently
  // ignored. Not `doctor` (it reports the drift), `migrate` (it ends it) or `report` (it files a bug
  // about a broken flow, and reads nothing it could get wrong). `hook` returned above: it guards.
  if (!['doctor', 'migrate', 'report', 'detect', 'toolbox'].includes(cmd)) {
    // Both the folder the command runs on and, for a code-repo command, the Product it reads.
    for (const root of new Set([o.dir || process.cwd(), o.product].filter(Boolean))) {
      const drift = commands.productDriftError(root);
      if (drift) throw drift;
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  // What the command returned: under --json, a command that did not answer itself answers with it.
  let result;
  switch (cmd) {
    case 'setup':
      // A workspace folder holds a Product; it never becomes a second one (E80 review 2 — following
      // "run yad setup" from the workspace folder did exactly that, and hid the real one from its repos).
      if (commands.workspaceProduct(o.dir)) { refuse(`this folder is a workspace — its Product is ${path.relative(process.cwd(), commands.workspaceProduct(o.dir)) || '.'}`, 'run `yad setup` there, or `yad next` from inside it'); break; }
      // #214: setup writes the Product in this folder.
      setProductRoot(o.dir);
      refuseLinkedSettings(o.dir);
      result = await commands.runSetup(o.dir, {
        today, force: o.force,
        solo: o.solo, team: o.team, greenfield: o.greenfield, brownfield: o.brownfield,
        monorepo: o.monorepo, separate: o.separate, tools: o.tools,
        ...setupAnswers(o),
        // The agent directories to install into, as a pre-answer for CI/scripts exactly like `--solo`
        // above (E11). Until this flag existed, `ideTargets` was reachable only programmatically: a
        // non-interactive run took `ask`'s default and had NO way to choose. That was survivable while
        // the default was one directory; it stopped being survivable when the default became two,
        // because a scripted setup would write a second full copy of the skills with no way to say no.
        // `o['ide-targets']`, not `o.ideTargets`: VALUE_FLAGS strips the leading `--` and nothing else,
        // so a hyphenated flag keeps its hyphen as the key (`--retro-ship` is read the same way below).
        ideTargets: o['ide-targets'] === undefined ? undefined : String(o['ide-targets']).split(',').map((t) => t.trim()).filter(Boolean),
      });
      break;
    // E79: the workspace verbs. `--dir` is never the Product here: for `init` it is the WORKSPACE (the
    // folder that holds product/ and the code repos); for `new` and `join` it is the folder the workspace
    // is made IN. The setup flags pass through.
    case 'new':
    case 'init':
    case 'join': {
      const setupFlags = {
        today, force: o.force,
        solo: o.solo, team: o.team, greenfield: o.greenfield, brownfield: o.brownfield,
        monorepo: o.monorepo, separate: o.separate, tools: o.tools,
        ...setupAnswers(o),
        ideTargets: o['ide-targets'] === undefined ? undefined : String(o['ide-targets']).split(',').map((t) => t.trim()).filter(Boolean),
      };
      if (cmd === 'new') result = await commands.runNew(o.dir, o._[1], setupFlags);
      else if (cmd === 'init') result = await commands.runInit(o.dir, { ...setupFlags, path: o.path });
      else result = await commands.runJoin(o.dir, o._[1], o._[2], { ideTargets: setupFlags.ideTargets, noPush: !!o.noPush });
      break;
    }
    case 'check':
      if (noProduct()) break;
      if (o.push && o.openPr) { refuse('--push and --open-pr publish the update two different ways — pick one', 'use --open-pr for a branch and a PR/MR per repo, or --push to push straight to each default branch'); break; }
      if (o.openPr && o.allowBranch) { refuse('--allow-branch does not apply to --open-pr: the update branch is cut from each repo\'s default branch', 'switch each repo to its default branch, then run it again'); break; }
      result = await commands.reconcile(o.dir, { fix: o.fix, scope: o.scope, force: o.force, push: o.push, openPr: o.openPr, allowBranch: o.allowBranch, overwriteLocal: o.overwriteLocal, today, toolbox: toolboxAt });
      break;
    case 'update':
      if (noProduct()) break;
      if (o.push && o.openPr) { refuse('--push and --open-pr publish the update two different ways — pick one', 'use --open-pr for a branch and a PR/MR per repo, or --push to push straight to each default branch'); break; }
      if (o.openPr && o.allowBranch) { refuse('--allow-branch does not apply to --open-pr: the update branch is cut from each repo\'s default branch', 'switch each repo to its default branch, then run it again'); break; }
      // --dry-run previews the update as `yad check` does: nothing is written, committed or pushed.
      if (o.dryRun && (o.push || o.openPr)) { refuse('--dry-run writes nothing, so it cannot also --push or --open-pr', 'preview with `yad update --dry-run`, then run it again without --dry-run'); break; }
      if (o.dryRun) { result = await commands.reconcile(o.dir, { fix: false, scope: 'changed', force: o.force, overwriteLocal: o.overwriteLocal, today, toolbox: toolboxAt, previewOf: 'update' }); break; }
      result = await commands.reconcile(o.dir, { fix: true, scope: 'changed', force: o.force, push: o.push, openPr: o.openPr, allowBranch: o.allowBranch, overwriteLocal: o.overwriteLocal, today, toolbox: toolboxAt, invite: true });
      break;
    case 'doctor':
      result = await commands.runDoctor(o.dir, { json: o.json });
      break;
    case 'migrate':
      result = await commands.runMigrate(o.dir, { apply: o.apply, json: o.json, keep: o.keep ?? null });
      break;
    case 'signing': {
      // E160a. Read-only: the git config in this folder, the key it names, and the account on the Product's
      // platform (found as every Product command finds it, from this folder or a repo the Product registers).
      const [, action = 'check', extra] = o._;
      if (action !== 'check' || extra) { refuse(`unknown signing action: ${[action, extra].filter(Boolean).join(' ')}`, 'usage: yad signing check [--json] [--dir <folder>]'); break; }
      const found = commands.findProduct(dirGiven ? o.dir : shellCwd());
      // Why no Product was found is said, as every Product command says it: the account is then not checked.
      if (found?.problem) warn(`${found.problem} — your account is not checked`);
      else if (found?.elsewhere) warn(`this folder is not in a repo the Product registers (the Product is ${path.relative(process.cwd(), found.elsewhere) || '.'}) — your account is not checked; run it from there, or pass --dir`);
      result = commands.runSigningCheck(dirGiven ? o.dir : shellCwd(), { root: found?.problem || found?.elsewhere ? null : found?.root ?? null, json: o.json });
      break;
    }
    case 'ci': {
      // E160b. Read-only: yad's CI files on disk, and the platform's rules on each default branch.
      const [, action = 'check', extra] = o._;
      const usage = 'usage: yad ci check [--repo <name> | --all] [--json] [--dir <folder>]';
      if (action !== 'check' || extra) { refuse(`unknown ci action: ${[action, extra].filter(Boolean).join(' ')}`, usage); break; }
      if (o.repo !== undefined && o.all) { refuse('--repo and --all name different repos: pass one of them', usage); break; }
      if (!commands.hasProduct(o.dir)) { refuse(`no Product here (${o.dir}) — yad ci check reads the repos a Product registers`, 'run it from the Product, from inside a repo it registers, or pass --dir <the Product> (with --repo <name> for one repo)'); break; }
      result = commands.runCiCheck(o.dir, { repo: o.all ? null : o.repo ?? null, json: o.json });
      if (result?.unknownRepo !== undefined) {
        const names = result.names.map(forTerminal);
        refuse(`no repo named ${forTerminal(result.unknownRepo)} is registered`, names.length ? `the registered repos: ${names.join(', ')} (or --all)` : 'this Product registers no code repos');
        result = undefined;
      }
      break;
    }
    case 'toolbox': {
      // E84 + E86. Finding a tool reads the folder yad runs in (a code repo's own skills count); the
      // team's choices are the Product's `.sdlc/toolbox.json`, found the way every Product command finds
      // it. So `toolbox` is not in PRODUCT_CMDS: that would move the finding to the Product's folder.
      const [, action = 'list', id, extra] = o._;
      const usage = 'usage: yad toolbox list | check | add <id> [--custom …] | remove <id> | connect <id> [--verify]   [--json] [--dir <folder>]';
      if (!['list', 'check', 'add', 'remove', 'connect'].includes(action)) { refuse(`unknown toolbox action: ${action} (list, check, add, remove, connect)`, usage); break; }
      const found = commands.findProduct(dirGiven ? o.dir : shellCwd());
      // #214: the team's choices are the Product's `.sdlc/toolbox.json`.
      if (found?.root && !found.problem && !found.elsewhere) { setProductRoot(found.root); refuseLinkedSettings(found.root); }
      const rel = (p) => path.relative(process.cwd(), p) || '.';
      if (action === 'list' || action === 'check') {
        if (id) { refuse(`yad toolbox ${action} takes no more words (got: ${id})`, usage); break; }
        // A reader may be pointed at a code repo with --dir: it finds tools there and reads the Product
        // that repo belongs to. Why no Product was found is said, as every Product command says it —
        // otherwise the team's choices would be missing from the answer without a word.
        if (found?.problem) warn(`${found.problem} — showing the defaults`);
        else if (found?.elsewhere) warn(`this folder is not in a repo the Product registers — the Product is ${rel(found.elsewhere)}: cd there, or pass --dir ${rel(found.elsewhere)}`);
        const productRoot = found?.root ?? null;
        const run = action === 'list' ? commands.runToolboxList : commands.runToolboxCheck;
        result = run(commands.toolsFolder(found, o.dir || process.cwd()), { json: o.json, productRoot });
        break;
      }
      if (extra) { refuse(`yad toolbox ${action} takes one tool id (got also: ${extra})`, usage); break; }
      // E165. Without --verify it only reads (the steps, the question, what will be recorded), so it needs no
      // Product; --verify records the team's choice, so it is a writer like add.
      if (action === 'connect' && !o.verify) {
        result = commands.runToolboxConnect(commands.toolsFolder(found, o.dir || process.cwd()), found?.root ?? null, { id, json: o.json });
        break;
      }
      // A writer: the Product's file, never a code repo's, and the same refusals every writer has. With
      // --dir it is the Product itself, as for every other Product command (`yad skill bind --dir`) —
      // never a folder a walk up from it happens to reach.
      const productRoot = dirGiven ? (found?.via === 'here' ? found.root : null) : (found?.root ?? null);
      if (!productRoot) {
        const near = found?.root ?? found?.elsewhere;
        const where = dirGiven ? `with --dir, name the Product folder itself (the one holding .sdlc/product.json)${near ? `: --dir ${rel(near)}` : ''}`
          : found?.elsewhere ? `the Product is ${rel(found.elsewhere)}: cd there, or pass --dir ${rel(found.elsewhere)}`
            : `${found?.problem ? `${found.problem}. ` : ''}run it from the Product, from inside a repo it registers, or pass --dir <the Product>; \`yad new\` / \`yad init\` start one`;
        refuse(`no Product here (${o.dir}) — yad toolbox ${action} writes the Product's .sdlc/toolbox.json`, where);
        break;
      }
      if (found.via !== 'here') process.stderr.write(c.dim(`Product: ${rel(productRoot)}\n`));
      commands.warnIfProjectAhead(productRoot);
      const drift = commands.productDriftError(productRoot);
      if (drift) throw drift;
      result = action === 'connect'
        ? commands.runToolboxConnect(commands.toolsFolder(found, o.dir || process.cwd()), productRoot, { id, verify: true, replace: o.replace, json: o.json })
        : action === 'add'
        ? commands.runToolboxAdd(productRoot, { id, custom: o.custom, role: o.role, fallback: o.fallback, detect: o.detect, install: o.install, source: o.source, json: o.json })
        : commands.runToolboxRemove(productRoot, { id, custom: o.custom, role: o.role, fallback: o.fallback, detect: o.detect, install: o.install, source: o.source, json: o.json });
      break;
    }
    case 'local-setup': {
      // E185. `list` reads the Product's committed script and runs yad's own checks for this machine. `done` and
      // `skip` write only this machine's answers, inside git's own folder (cli/local-setup-record.mjs).
      const [, action = 'list', ...words] = o._;
      const usage = 'usage: yad local-setup [list] [--json] | done <id>… | skip <id> --reason "<why>" | add --from <step.json> | remove <id>   [--dir <the Product>]';
      if (!['list', 'done', 'skip', 'add', 'remove'].includes(action)) { refuse(`unknown local-setup action: ${action} (list, done, skip, add, remove)`, usage); break; }
      if (action === 'add' && words.length) { refuse(`yad local-setup add takes the step from --from <step.json>, not words (got: ${words.join(' ')})`, usage); break; }
      if (action !== 'add' && o.from !== undefined) { refuse('--from goes with yad local-setup add', usage); break; }
      if (action === 'list' && words.length) { refuse(`yad local-setup list takes no more words (got: ${words.join(' ')})`, usage); break; }
      if (action !== 'skip' && o.reason !== undefined) { refuse(`--reason goes with yad local-setup skip`, usage); break; }
      if (!commands.hasProduct(o.dir)) { refuse(`no Product here (${o.dir}) — the local setup script is the Product's .sdlc/local-setup.json`, 'run it from the Product, or from a repo it registers'); break; }
      result = action === 'list' ? commands.runLocalSetupList(o.dir, { json: o.json })
        : action === 'done' ? commands.runLocalSetupDone(o.dir, { ids: words, json: o.json })
          : action === 'skip' ? commands.runLocalSetupSkip(o.dir, { ids: words, reason: o.reason, json: o.json })
            : action === 'add' ? commands.runLocalSetupAdd(o.dir, { from: o.from, json: o.json })
              : commands.runLocalSetupRemove(o.dir, { ids: words, json: o.json });
      break;
    }
    case 'detect': {
      // E50. Reads the folder and the home folder; writes nothing.
      const [, extra] = o._;
      if (extra) { refuse(`yad detect takes no words (got: ${extra})`, 'usage: yad detect [--json] [--dir <folder>]'); break; }
      result = commands.runDetect(o.dir || process.cwd(), { json: o.json });
      break;
    }
    case 'report': {
      // E158: an agent previews with --json, shows the person, and on their yes posts with --post --confirm.
      const kind = o.kind ?? 'bug';
      if (!commands.REPORT_KINDS.includes(kind)) { refuse(`yad report --kind takes ${commands.REPORT_KINDS.join(' or ')} (got: ${kind})`, REPORT_USAGE); break; }
      // `--confirm` is a list flag (EP-autopilot-run-S05 R2): report takes the last value, as the single-value flag did.
      o.confirm = lastOf(o.confirm);
      if (o.post && !o.confirm) { refuse('yad report --post needs --confirm <value>: the `confirm` its --json preview gave, after the person said yes to that text', REPORT_USAGE); break; }
      if (o.confirm && !o.post) { refuse('yad report --confirm is for --post', REPORT_USAGE); break; }
      result = await commands.runReport(o.dir, { message: o.message, kind, post: !!o.post, confirm: o.confirm ?? null });
      if (result?.refused) process.exitCode = 1;
      break;
    }
    case 'usage':
      result = commands.runUsage(o.dir, {
        out: o.out, since: o.since, until: o.until, all: o.all, member: o.member,
        format: o.format, repos: o.repos, json: o.json, today,
      });
      break;
    case 'sync-status': {
      const [, epic] = o._;
      if (epic && !commands.isValidEpicId(epic)) { refuse(`invalid epic id: ${epic} (expected EP-<slug>, [a-z0-9-] only)`); break; }
      result = await commands.syncStatuses(o.dir, { epic, dryRun: o.dryRun });
      break;
    }
    case 'epic': {
      const [, action, slug, ...extra] = o._;
      // A stray word is refused rather than dropped: `--inherits epic architecture` takes only `epic` as
      // the value, and silently seeding without `architecture` would carry less than the author asked.
      if (action === 'new' && extra.length) {
        refuse(`unexpected argument(s): ${extra.join(' ')} — a list takes commas, e.g. --inherits epic,architecture`); break;
      }
      if (action !== 'new') {
        refuse(`unknown epic action: ${action ?? '(none)'} (new)`, `usage: yad epic new <slug> [--type feature|chore|change|defect|hotfix] [--profile ${commands.seedableProfiles().join('|')}] [--parent EP-<slug> --inherits <bases>]`);
        break;
      }
      if (noProduct()) break;
      if (o.issue !== undefined) {
        // `--seed` is refused with its own code before the `--issue` path, which takes no seed (S01).
        // Without `--issue`, `runEpicNew` makes the same checks and prints the same coded line.
        const seedNo = commands.seedFlagRefusal({ seed: o.seed, stub: o.stub, parent: o.parent, issue: true });
        if (seedNo) { refuse(o.json ? seedNo[0] : `${seedNo[0]} [${commands.SEED_CODE}]`, seedNo[1], { code: commands.SEED_CODE, json: o.json }); break; }
        const foreign = commands.seedForeign(process.argv.slice(2));
        if (foreign.length) { refuse(`yad epic new --issue does not take ${foreign.join(', ')}`); break; }
        result = await commands.runEpicNewFromIssue(o.dir, { slug, issue: o.issue, type: o.type, profile: o.profile, stub: o.stub, parent: o.parent, inherits: o.inherits, today, json: o.json });
        break;
      }
      result = await commands.runEpicNew(o.dir, { slug, type: o.type, profile: o.profile, stub: o.stub, parent: o.parent, inherits: o.inherits, seed: o.seed, today, json: o.json });
      break;
    }
    case 'backfill': {
      // Product #1 (E17b): a stub becomes a real anchor once its backfill spec is approved — epic.md and
      // state.json written together, in this clone only.
      const { runBackfillPromote, PROMOTE_USAGE } = await import('../cli/backfill.mjs');
      const [, action, epic, ...extra] = o._;
      if (action !== 'promote') { refuse(`unknown backfill action: ${forTerminal(action ?? '(none)')} (promote)`, PROMOTE_USAGE); break; }
      if (extra.length) { refuse(`unexpected argument(s): ${forTerminal(extra.join(' '))}`, PROMOTE_USAGE); break; }
      if (noProduct()) break;
      result = await runBackfillPromote(o.dir, { epic, repo: o.repo, feature: o.feature, full: !!o.full, today, json: o.json });
      break;
    }
    case 'foundation': {
      const [, action] = o._;
      if (action === 'status') { result = await commands.runFoundationStatus(o.dir, { json: o.json }); break; }
      // E174: the approved roadmap becomes work items in the Product repo.
      if (action === 'publish') { if (noProduct()) break; result = await commands.runFoundationPublish(o.dir, { dryRun: !!o.dryRun, json: !!o.json }); break; }
      if (action !== 'new') {
        refuse(`unknown foundation action: ${action ?? '(none)'} (new, status, publish)`, 'usage: yad foundation new [--json] | yad foundation status [--json] | yad foundation publish [--dry-run] [--json]');
        break;
      }
      if (noProduct()) break;
      result = await commands.runFoundationNew(o.dir, { today, json: o.json });
      break;
    }
    case 'skill': {
      const [, action, step, ...rest] = o._;
      if (action === 'list' || action === undefined) { result = commands.runSkillList(o.dir, { json: o.json, profile: o.profile, epic: o.epic }); break; }
      if ((action === 'bind' || action === 'unbind') && noProduct()) break;
      if (action === 'bind') { result = commands.runSkillBind(o.dir, { step, skills: rest, profile: o.profile }); break; }
      if (action === 'unbind') { result = commands.runSkillUnbind(o.dir, { step, profile: o.profile }); break; }
      if (action === 'recommend') { result = commands.runSkillRecommend(o.dir, { step: step ?? null, json: o.json, profile: o.profile, epic: o.epic }); break; }
      refuse(`unknown skill action: ${action} (list, bind, unbind, recommend)`, 'usage: yad skill list [--profile <p> | --epic <id>] [--json] | yad skill bind <step> <skill> [<skill> ...] [--profile <p>] | yad skill unbind <step> [--profile <p>] | yad skill recommend [<step>] [--profile <p> | --epic <id>] [--json]');
      break;
    }
    case 'status': {
      if (o._[1] !== undefined) { refuse(`yad status takes no ${o._[1]}`, 'usage: yad status [--brief] [--no-fetch] [--json]'); break; }
      const root = o.product || (commands.hasProduct(o.dir) ? o.dir : null);
      if (!root) {
        refuse(`no Product here (${o.dir}) — yad status reads the Product`, o.productElsewhere
          ? `this folder is not in a repo the Product registers — the Product is ${o.productElsewhere}: cd there, or pass --dir ${o.productElsewhere}`
          : 'run it from the Product, from inside a repo it registers, or pass --dir <the Product>; `yad new` / `yad init` start one');
        break;
      }
      result = await commands.runStatus(root, { cwd: o.dir, json: o.json, fetch: !o.noFetch });
      break;
    }
    case 'guide': {
      // Like `status`, it keeps the folder it ran in ("here" is that checkout). Unlike `status`, no Product
      // is an answer, not a refusal: it says how to start one (the first start, E157).
      const [, epic] = o._;
      if (o._[2] !== undefined) { refuse(`yad guide takes one epic id, not ${o._[2]}`, 'usage: yad guide [<epic>] [--json]'); break; }
      if (epic !== undefined && !commands.isValidEpicId(epic)) { refuse(`invalid epic id: ${epic} (expected EP-<slug>, [a-z0-9-] only)`, 'usage: yad guide [<epic>] [--json]'); break; }
      const root = o.product || (commands.hasProduct(o.dir) ? o.dir : null);
      // A Product one `cd` away is said in the answer too, so an agent never starts a second one (E80).
      result = await commands.runGuide(root, { epic: epic ?? null, cwd: o.dir, inboxAt: toolboxAt?.from ?? o.dir, json: o.json, productElsewhere: root ? null : o.productElsewhere ?? null });
      break;
    }
    case 'next': {
      const [, epic] = o._;
      // `--check` with no step is a malformed guard call — fail loudly rather than silently print.
      if (o.check === true) { refuse('usage: yad next <epic> --check <step>'); break; }
      result = await commands.runNext(o.dir, { epic, check: typeof o.check === 'string' ? o.check : undefined, all: o.all, json: o.json });
      break;
    }
    case 'skip':
    case 'unskip':
    case 'defer':
    case 'undefer': {
      const [verb, epic, step] = o._;
      if (!epic || !commands.isValidEpicId(epic)) { refuse(`invalid or missing epic id: ${epic ?? '(none)'} (expected EP-<slug>, [a-z0-9-] only)`); break; }
      // A STORY id where the step goes names a whole Build lane (E39), with --repo naming the repo. No Shape
      // step id ends in -S<n>, so the two never overlap. A lane is skipped, never deferred.
      if (step && /-S\d+$/i.test(step)) {
        if (verb === 'defer' || verb === 'undefer') {
          refuse(`a Build lane is skipped whole, never deferred: yad skip ${epic} ${step} --repo <name> --reason "<why>"`); break;
        }
        if (o.debt) warn('--debt is not used on a Build lane: a lane is skipped whole, never owed back');
        result = await commands.runLaneSkip(o.dir, { epic, story: step, repo: o.repo, reason: o.reason, undo: verb === 'unskip' || o.undo, today });
        break;
      }
      if (o.repo) warn(`--repo is only for a Build lane (yad ${verb} ${epic} <story> --repo <name>) — ignored for a Shape step`);
      // `unskip` / `undefer` are the verbs E36 / E37 named; `--undo` is the spelling that shipped first and stays.
      const runVerb = verb === 'defer' || verb === 'undefer' ? commands.runDefer : commands.runSkip;
      result = await runVerb(o.dir, { epic, step, reason: o.reason, debt: o.debt, undo: verb.startsWith('un') || o.undo, today });
      break;
    }
    case 'dial': {
      // One word names a Shape author step (project-wide). Three name a Build lane step: epic, story, step.
      const args = o._.slice(1);
      if (args.length === 1) {
        if (noProduct()) break;
        result = await commands.runDial(o.dir, { step: args[0], to: o.to, json: o.json });
      } else if (args.length === 3) {
        if (!commands.isValidEpicId(args[0])) { refuse(`invalid epic id: ${args[0]} (expected EP-<slug>, [a-z0-9-] only)`); break; }
        if (noProduct()) break;
        result = await commands.runDial(o.dir, { epic: args[0], story: args[1], step: args[2], repo: o.repo, to: o.to, json: o.json });
      } else {
        refuse('usage: yad dial <step> [--to auto|human]   |   yad dial <epic> <story> --repo <name> <step> [--to auto|human]');
      }
      break;
    }
    case 'mode': {
      if (o._.length > 2) { refuse(`unexpected argument(s): ${o._.slice(2).join(' ')}`); break; }
      result = await commands.runMode(o.dir, { to: o._[1] ?? null, reason: o.reason, json: o.json, today });
      break;
    }
    case 'kill':
    case 'unkill': {
      if (o._.length > 1) { refuse(`unexpected argument(s): ${o._.slice(1).join(' ')}`); break; }
      if (noProduct()) break;
      result = await commands.runKill(o.dir, { on: o._[0] === 'kill', reason: o.reason, json: o.json, today });
      break;
    }
    case 'unblock': {
      const [, epic, step] = o._;
      if (!epic || !commands.isValidEpicId(epic)) { refuse(`invalid or missing epic id: ${epic ?? '(none)'} (expected EP-<slug>, [a-z0-9-] only)`); break; }
      result = await commands.runUnblock(o.dir, { epic, step });
      break;
    }
    case 'gate': {
      const [, action, epic, artifact] = o._;
      // `gate ci` takes no positionals — epic/artifact come from --branch (or a sweep of all PRs).
      if (action === 'ci') { result = await commands.gateCi(o.dir, { branch: o.branch, pr: o.pr, merged: o.merged, push: !o.noPush, today }); break; }
      if (!epic) { refuse('usage: yad gate <open|sync|comments|status|repair|reopen|review|walkthrough|trailer|ci|approve|comment|advance> <epic> [artifact]'); break; }
      // The epic id becomes a path segment under epics/ — reject anything but EP-<slug> outright.
      if (!commands.isValidEpicId(epic)) { refuse(`invalid epic id: ${epic} (expected EP-<slug>, [a-z0-9-] only)`); break; }
      // In verified mode CI is the sole ledger writer: `open` only opens the PR, and local `sync` is
      // advisory (reads the platform, prints status, writes nothing). The artifact status flip is
      // CI's job at merge — never wired into the local gate. Local mode keeps local writes.
      if (action === 'open') result = await commands.gateOpen(o.dir, { epic, artifact, today, json: !!o.json, cwd: toolboxAt?.from ?? null });
      else if (action === 'sync') result = await commands.gateSync(o.dir, { epic, artifact, today, number: o.pr, local: true });
      else if (action === 'comments') result = await commands.gateComments(o.dir, { epic, artifact, today });
      else if (action === 'status') result = await commands.gateStatus(o.dir, { epic });
      else if (action === 'repair') result = await commands.gateRepair(o.dir, { epic, push: o.push, allowBranch: o.allowBranch, dryRun: o.dryRun, today });
      // The third word is a STEP here (`architecture`), not an artifact file.
      else if (action === 'reopen') result = await commands.gateReopen(o.dir, { epic, step: artifact, reason: o.reason, push: o.push, allowBranch: o.allowBranch, dryRun: o.dryRun, today });
      else if (action === 'review') result = await commands.gateReview(o.dir, { epic, artifact });
      else if (action === 'walkthrough') result = await commands.gateWalkthrough(o.dir, { epic, artifact });
      else if (action === 'trailer') result = await commands.gateTrailer(o.dir, { epic, artifact, body: o.body || o.message, number: o.pr });
      // E112 — the gate on a Product with no platform: record an approval, record a comment round, advance.
      else if (action === 'approve') result = await commands.gateApprove(o.dir, { epic, artifact, by: o.by, engagement: o.engagement ?? null, today });
      else if (action === 'comment') result = await commands.gateComment(o.dir, { epic, artifact, by: o.by, count: o.count ?? null, newRound: !!o.newRound, today });
      else if (action === 'advance') result = await commands.gateAdvance(o.dir, { epic, artifact, today });
      else { refuse(`unknown gate action: ${action} (open|sync|comments|status|repair|reopen|review|walkthrough|trailer|ci|approve|comment|advance)`); }
      // E171: a gate that really advanced here updates its linked items. `gate ci` is left out: CI cannot write to issues.
      if ((action === 'sync' && result?.written && result?.advanced > 0) || (action === 'advance' && result?.advanced === true)) commands.syncAfterGate(o.dir, epic);
      break;
    }
    case 'review': {
      const [, action] = o._;
      if (action === 'trailer') result = await commands.reviewTrailer(o.dir, { repo: o.repo, product: o.product, pr: o.pr, body: o.body || o.message });
      else if (action === 'context' || action === 'chat' || action === 'cards') result = await commands.reviewContext(o.dir, { repo: o.repo, product: o.product, pr: o.pr });
      else if (action === 'walkthrough') result = await commands.reviewWalkthrough(o.dir, { repo: o.repo, product: o.product, pr: o.pr });
      else if (action === 'nudge') result = await commands.reviewNudge(o.dir, { repo: o.repo, product: o.product, pr: o.pr, json: !!o.json, cwd: toolboxAt?.from ?? null });
      else if (action === 'reconcile') {
        // The epic becomes a path segment under epics/ — reject anything but EP-<slug> (no `../` escape).
        if (!o.epic || !commands.isValidEpicId(o.epic)) { refuse(`invalid or missing --epic: ${o.epic ?? '(none)'} (expected EP-<slug>, [a-z0-9-] only)`); break; }
        result = await commands.reviewReconcile(o.dir, { epic: o.epic, repo: o.repo, product: o.product, pr: o.pr });
      }
      else { refuse('usage: yad review <trailer|context|walkthrough|nudge|reconcile> --repo <name> --pr <n> [--epic <id>] [--body <text>]'); }
      break;
    }
    case 'commit':
      result = await commands.runCommit(o.dir, { type: o.type, message: o.message, task: o.task, ai: o.ai, contractChange: o.contractChange, dryRun: o.dryRun, force: o.force, manual: o.manual, reason: o.reason, body: o.body });
      break;
    case 'build': {
      const [, action, story, a3, a4] = o._;
      const known = ACTIONS.build.known;
      if (!known.includes(action)) { refuse(`unknown build action: ${action ?? '(none)'} (${known.join('|')})`, '`yad build start <story> --repo <name>` begins a story\'s lane'); break; }
      // `sync` takes an optional epic, not a story.
      if (action === 'sync') {
        if (a3 !== undefined) { refuse(`yad build sync takes one epic at most (got ${o._.slice(2).join(' ')})`, 'yad build sync [<epic>]'); break; }
        if (noProduct()) break;
        result = await commands.buildSync(o.dir, { epic: story || null, dryRun: !!o.dryRun, today, fetch: !o.noFetch });
        break;
      }
      if (!story) { refuse(`usage: yad build ${action} <story> …`, 'the story id, such as EP-checkout-S01'); break; }
      if (noProduct()) break;
      // Every --signal is name=value.
      const signals = {};
      const badSignal = (o.signal || []).find((sgl) => sgl.indexOf('=') < 1);
      if (badSignal) { refuse(`--signal ${badSignal}: expected name=value`, '--signal checks=pass'); break; }
      for (const sgl of o.signal || []) signals[sgl.slice(0, sgl.indexOf('='))] = sgl.slice(sgl.indexOf('=') + 1);
      if (action === 'start') result = await commands.buildStart(o.dir, { story, repo: o.repo, today });
      else if (action === 'step') result = await commands.buildStep(o.dir, { story, repo: o.repo, step: a3, to: a4, reason: o.reason, via: o.via || 'human', run: o.run || null, task: o.task || null, today, json: !!o.json, cwd: toolboxAt?.from ?? null });
      else if (action === 'amend') result = await commands.buildAmend(o.dir, { story, repo: o.repo, step: a3, via: o.via ?? null, reason: o.reason, run: o.run || null, task: o.task || null, today });
      else if (action === 'trust') result = await commands.buildTrust(o.dir, { story, repo: o.repo, step: a3, verdict: o.verdict, signals, ranBy: o['ran-by'] || 'human', note: o.note || null, uid: o.uid || null, task: o.task || null, today });
      else if (action === 'ship') result = await commands.buildShip(o.dir, { story, task: o.task, repo: o.repo, pr: o.pr, mergeCommit: o['merge-commit'] || null, approvers: o.approver || [], followUp: !!o.followUp, today, fetch: !o.noFetch });
      else if (action === 'merged') result = await commands.buildMerged(o.dir, { story, task: o.task, repo: o.repo, pr: o.pr || null, ship: !!o.ship, followUp: !!o.followUp, today, fetch: !o.noFetch });
      else result = await commands.buildDone(o.dir, { story, today, fetch: !o.noFetch });
      break;
    }
    case 'run': {
      const [, action] = o._;
      if (action !== 'checks') { refuse(`unknown run action: ${action ?? '(none)'} (checks)`, '`yad run checks` runs every pull request gate here before you push'); break; }
      result = await commands.runChecks(o.dir, { product: o.product, base: o.base, title: o.title, body: o.body, build: !o.noBuild, fetch: !o.noFetch });
      break;
    }
    case 'open-pr':
      result = await commands.runOpenPr(o.dir, { repo: o.repo, product: o.product, platform: o.platform, base: o.base, title: o.title || o.message, task: o.task, risk: o.risk, contractChange: o.contractChange, via: o.via, today, json: !!o.json, cwd: toolboxAt?.from ?? null });
      break;
    case 'ship':
      // The ledger override is its own act (E49): recorded in its own commit, never folded into a
      // commit-and-open-PR run. Refused, never ignored.
      if (o.manual || o.reason !== undefined) { refuse('yad ship takes no --manual/--reason: the person commits with `yad commit --manual --reason "<why>" …` (an AI agent hands it to them, `!` in front in Claude Code), then `yad open-pr`'); break; }
      // Opening on the standing approval follows the checks, not the commit (#356): its own command.
      if (o.via !== undefined) { refuse('yad ship takes no --via: commit, run the checks, then `yad open-pr --via auto`'); break; }
      // A commit body (#357: the Decisions: paragraph) is written by `yad commit`; ship never drops it unseen.
      if (o.body !== undefined) { refuse('yad ship takes no --body: commit with `yad commit --body "<text>" …`, then `yad open-pr`'); break; }
      result = await commands.runShip(o.dir, { type: o.type, message: o.message, task: o.task, ai: o.ai, contractChange: o.contractChange, dryRun: o.dryRun, force: o.force, repo: o.repo, product: o.product, platform: o.platform, base: o.base, title: o.title, risk: o.risk });
      break;
    case 'checkpoint': {
      let retroShip;
      if (o['retro-ship']) {
        const [epic, story] = String(o['retro-ship']).split('/');
        if (!epic || !commands.isValidEpicId(epic)) { refuse(`invalid --retro-ship: expected <epic>/<story> with epic EP-<slug> (got ${o['retro-ship']})`); break; }
        // The story id becomes a path element (stories/<story>.md) — pin it to the id shape (and to its
        // own epic) so a `..` or a slash can never traverse out of the epic's stories dir, and a typo'd
        // cross-epic id is caught here rather than failing obscurely later.
        if (!story || !/^EP-[a-z0-9-]+-S\d+$/.test(story) || !story.startsWith(`${epic}-S`)) { refuse(`invalid --retro-ship: expected <epic>/<story> with story <epic>-S<NN> (got ${o['retro-ship']})`); break; }
        // A SHA, never a ref or a search (`main`, `HEAD`, `:/text`): `yad reconcile check` reads a retro ship's
        // merge commit as the point it covers up to (#365 review 2), and a ref would cover every later merge.
        if (o['merge-commit'] != null && !/^[0-9a-f]{7,64}$/i.test(String(o['merge-commit']))) { refuse('invalid --merge-commit: expected a commit SHA (7 to 64 hex characters), never a branch name or a ref'); break; }
        retroShip = { epic, story, repo: o.repo, task: o.task, mergeCommit: o['merge-commit'] == null ? undefined : String(o['merge-commit']).toLowerCase(), today };
      }
      result = await commands.runCheckpoint(o.dir, { push: o.push, allowBranch: o.allowBranch, dryRun: o.dryRun, retroShip });
      break;
    }
    case 'capture': {
      // E43. `--hook` is the harness's post-edit command: it never fails and never prints to stdout.
      if (o._[1]) { refuse(`yad capture takes no word (got ${o._[1]})`, 'usage: yad capture [--no-push]'); break; }
      result = await commands.runCapture(o.dir, { hook: !!o.hook, noPush: !!o.noPush });
      if (o.hook) process.exitCode = 0;
      break;
    }
    case 'member': {
      // E131. One file per person, identity only.
      const [, action = 'list', who, extra] = o._;
      const usage = 'usage: yad member add [--no-push] | yad member list [--json] | yad member remove [<login>] [--reason "<why>"]';
      if (!['add', 'list', 'remove'].includes(action)) { refuse(`unknown member action: ${action} (add, list, remove)`, usage); break; }
      if ((action !== 'remove' && who) || extra) { refuse(`unexpected word: ${extra || who}`, usage); break; }
      if (noProduct()) break;
      if (action === 'add') result = await commands.runMemberAdd(o.dir, { noPush: !!o.noPush, today });
      else if (action === 'list') result = await commands.runMemberList(o.dir, { today });
      else result = await commands.runMemberRemove(o.dir, { login: who ?? null, reason: o.reason ?? null });
      break;
    }
    case 'worktree': {
      // #115. One git worktree per epic, beside the Product and each code repo; or one per story
      // (EP-reported-agent-flow-S01), beside each code repo the story names.
      const [, action = 'list', epic, extra] = o._;
      const usage = 'usage: yad worktree add <epic> [--story <story>] [--repo <name>|--all] [--dry-run] | yad worktree list [<epic>] [--json] | yad worktree remove <epic> [--story <story>] [--repo <name>|--all]';
      if (!['add', 'list', 'remove'].includes(action)) { refuse(`unknown worktree action: ${action} (add, list, remove)`, usage); break; }
      if (extra) { refuse(`unexpected word: ${extra}`, usage); break; }
      if (action !== 'list' && !epic) { refuse(`yad worktree ${action} needs an epic`, usage); break; }
      if (o.repo !== undefined && o.all) { refuse('--repo and --all name different targets — pass one', usage); break; }
      if (o.repo === true || o.repo === '') { refuse('--repo needs a repo name', usage); break; }
      if (action === 'list' && (o.repo !== undefined || o.all || o.story !== undefined)) { refuse('yad worktree list lists every repo; it takes no --repo, --all or --story (`list <epic>` shows its story worktrees too)', usage); break; }
      if (o.story !== undefined && o.all) { refuse('--story and --all name different targets — pass one', usage); break; }
      if (noProduct()) break;
      if (action === 'add') result = await commands.runWorktreeAdd(o.dir, { epic, story: o.story ?? null, repo: o.repo ?? null, all: !!o.all, dryRun: !!o.dryRun, today });
      else if (action === 'list') result = await commands.runWorktreeList(o.dir, { epic: epic ?? null });
      else result = await commands.runWorktreeRemove(o.dir, { epic, story: o.story ?? null, repo: o.repo ?? null, all: !!o.all, cwd: shellCwd() });
      break;
    }
    case 'issues': {
      // E169. `list` reads and may write the --out file; `labels` adds the predefined labels to the repos.
      if (noProduct()) break;
      const action = o._[1] ?? 'list';
      if (!ACTIONS.issues.known.includes(action)) { refuse(`unknown issues action: ${action} (list, labels, show, link, unlink, sync, new, assign, label, edit, comment, close, reopen)`, ISSUES_USAGE); break; }
      if (commands.ACT_ACTIONS.includes(action)) {
        // E173: the agent acts on an item when an engineer asks. Before the older checks: these take a <ref> and their own flags.
        const foreign = commands.actForeignFlags(process.argv.slice(2), action);
        if (foreign.length) { refuse(`yad issues ${action} does not take ${foreign.join(', ')}`, ISSUES_USAGE); break; }
        const words = o._.slice(2);
        const wants = action === 'new' ? 0 : action === 'assign' ? (o.me || o.none ? 1 : 2) : 1;
        if (words.length !== wants) { refuse(`yad issues ${action} takes ${action === 'new' ? 'no words (use --title)' : action === 'assign' ? '<ref> <login>, or <ref> --me|--none' : '<ref>'}`, ISSUES_USAGE); break; }
        const common = { json: !!o.json };
        if (action === 'new') result = await commands.runIssuesNew(o.dir, { ...common, title: o.title, body: o.body ?? null, bodyFile: o['body-file'] ?? null, type: o.type ?? null, priority: o.priority ?? null, assignee: o.assignee ?? null, me: !!o.me, repo: o.repo ?? null });
        else if (action === 'assign') result = await commands.runIssuesAssign(o.dir, { ...common, ref: words[0], assignee: words[1] ?? null, me: !!o.me, none: !!o.none });
        else if (action === 'label') result = await commands.runIssuesLabel(o.dir, { ...common, ref: words[0], priority: o.priority ?? null, type: o.type ?? null, add: o.add ?? [], remove: o.remove ?? [] });
        else if (action === 'edit') result = await commands.runIssuesEdit(o.dir, { ...common, ref: words[0], title: o.title ?? null, body: o.body ?? null, bodyFile: o['body-file'] ?? null });
        else if (action === 'comment') result = await commands.runIssuesComment(o.dir, { ...common, ref: words[0], body: o.body ?? null, bodyFile: o['body-file'] ?? null });
        else result = await (action === 'close' ? commands.runIssuesClose : commands.runIssuesReopen)(o.dir, { ...common, ref: words[0] });
        break;
      }
      const foreign = commands.issuesForeignFlags(process.argv.slice(2), action);
      if (foreign.length) { refuse(`yad issues ${action} does not take ${foreign.join(', ')}`, ISSUES_USAGE); break; }
      if (['show', 'link', 'unlink'].includes(action)) {
        const words = o._.slice(2);
        const want = action === 'show' ? 1 : 2;
        if (words.length !== want) { refuse(`yad issues ${action} takes ${action === 'show' ? '<ref>' : '<ref> <EP-id>'}`, ISSUES_USAGE); break; }
        result = action === 'show' ? await commands.runIssuesShow(o.dir, { ref: words[0], json: !!o.json })
          : await (action === 'link' ? commands.runIssuesLink : commands.runIssuesUnlink)(o.dir, { ref: words[0], epic: words[1], json: !!o.json });
        break;
      }
      if (o._[2]) { refuse(`yad issues ${action} takes no more words (got: ${o._[2]})`, ISSUES_USAGE); break; }
      if (action === 'sync') { result = await commands.runIssuesSync(o.dir, { dryRun: !!o.dryRun, json: !!o.json }); break; }
      if (action === 'labels') { result = await commands.runIssuesLabels(o.dir, { dryRun: !!o.dryRun, json: !!o.json }); break; }
      result = await commands.runIssuesList(o.dir, {
        priority: o.priority ?? null, type: o.type ?? null, status: o.status ?? null, label: o.label ?? [], assignee: o.assignee ?? null, me: !!o.me, repo: o.repo ?? null,
        since: o.since ?? null, until: o.until ?? null, date: o.date ?? null, sort: o.sort ?? null, closedSince: o['closed-since'] ?? null,
        format: o.format ?? null, out: o.out ?? null, json: !!o.json,
      });
      break;
    }
    case 'scan': {
      // E172. The yad-scan skill judges; this files.
      const action = o._[1];
      if (action !== 'file') { refuse(`unknown scan action: ${action ?? '(none)'} (file)`, 'usage: yad scan file <findings.json> --repo <name> [--task <id>] [--dry-run] [--json]'); break; }
      if (noProduct()) break;
      if (o._[3]) { refuse(`yad scan file takes one file (got also: ${o._[3]})`); break; }
      result = await commands.runScanFile(o.dir, { file: o._[2], repo: o.repo, task: o.task ?? null, dryRun: !!o.dryRun, json: !!o.json });
      break;
    }
    case 'standup': {
      // E132. Read-only; every flag that is not standup's own is refused, as history refuses them.
      const foreign = commands.standupForeignFlags(process.argv.slice(2));
      if (foreign.length) { refuse(`yad standup does not take ${foreign.join(', ')}`, STANDUP_USAGE); break; }
      if (o._[1]) { refuse(`yad standup takes no words (got: ${o._[1]})`, STANDUP_USAGE); break; }
      if (noProduct()) break;
      result = await commands.runStandup(o.dir, {
        since: o.since ?? null, tz: o.tz ?? 'UTC', member: o.member ?? null, me: !!o.me,
        format: o.format ?? null, out: o.out ?? null, json: !!o.json,
      });
      break;
    }
    case 'map': {
      // E181. Read-only, except --fetch (download only) and the file --html writes.
      const MAP_OWN = new Set(['--open', '--html', '--live', '--anonymous', '--fetch', '--json', '--dir']);
      const foreign = [...new Set(process.argv.slice(2).filter((t) => /^--./.test(t) || /^-[A-Za-z]$/.test(t)).map((t) => t.split('=')[0]).filter((f) => !MAP_OWN.has(f)))];
      if (foreign.length) { refuse(`yad map does not take ${foreign.join(', ')}`, commands.MAP_USAGE); break; }
      if (noProduct()) break;
      result = await commands.runMap(o.dir, { args: o._.slice(1), html: !!o.html, open: !!o.open, live: !!o.live, anonymous: !!o.anonymous, fetch: !!o.fetch, json: !!o.json });
      break;
    }
    case 'brand': {
      // E184. The Product's brand file; `init` writes it, the rest read.
      const [, action, ...args] = o._;
      if (noProduct()) break;
      result = await commands.runBrand(o.dir, { action: action || 'show', args, from: o.from ?? null, logo: o.logo ?? null, mark: o.mark ?? null, force: !!o.force, json: !!o.json });
      break;
    }
    case 'auto': {
      // EP-autopilot: hidden. Every action but `stop` refuses while the lock is off (cli/auto.mjs).
      // EP-autopilot-S05: the third word is the goal (`plan`) or the goal id (`choose`, `status`).
      result = commands.runAuto(o.dir, o._[1], { json: !!o.json, reason: o.reason ?? null, clear: !!o.clear, today,
        arg: o._[2], extra: o._.slice(3), id: o.id, html: !!o.html, accept: o['accept-override'] ?? [], track: o.track, scenario: o.scenario,
        scope: o.scopeGiven ? o.scope : undefined, confirm: o.confirm ?? [] });
      break;
    }
    case 'reports': {
      // E180. The local reports folder; nothing here touches the Product or any repo.
      const [, action, ...args] = o._;
      result = await commands.runReports(o.dir, { action: action || 'list', args, olderThan: o['older-than'] ?? null, missing: !!o.missing, apply: !!o.apply, json: !!o.json });
      break;
    }
    case 'claims': {
      // E46. Read from the capture branches; nothing is recorded here.
      const [, epic, extra] = o._;
      if (extra) { refuse(`yad claims takes at most an epic (got an extra word: ${extra})`, 'usage: yad claims [<epic>] [--no-fetch]'); break; }
      result = await commands.runClaims(o.dir, { epic, noFetch: !!o.noFetch });
      break;
    }
    case 'assign':
    case 'unassign': {
      // E47. A file per step; nothing is committed and nothing is blocked.
      const [verb, epic, step, extra] = o._;
      const usage = verb === 'assign' ? 'usage: yad assign <epic> <step> [--to <git name>] [--force]' : 'usage: yad unassign <epic> <step> [--force]';
      if (extra) { refuse(`yad ${verb} takes an epic and a step (got an extra word: ${extra})`, usage); break; }
      if (verb === 'unassign' && o.to != null) { refuse('yad unassign takes no --to: it removes whoever is assigned', usage); break; }
      result = verb === 'assign'
        ? await commands.runAssign(o.dir, { epic, step, to: o.to ?? null, force: !!o.force, today })
        : await commands.runUnassign(o.dir, { epic, step, force: !!o.force });
      break;
    }
    case 'owners': {
      const [, epic, extra] = o._;
      if (extra) { refuse(`yad owners takes at most an epic (got an extra word: ${extra})`, 'usage: yad owners [<epic>]'); break; }
      result = await commands.runOwners(o.dir, { epic });
      break;
    }
    case 'fold': {
      // E44. The step-boundary commit; the authoring skills run it where they used to say "commit".
      const [, epic, step, extra] = o._;
      if (extra) { refuse(`yad fold takes an epic and a step (got an extra word: ${extra})`, 'usage: yad fold <epic> <step>'); break; }
      result = await commands.runFold(o.dir, { epic, step });
      break;
    }
    case 'tidy': {
      const [, action, epic] = o._;
      if (action !== 'up') {
        // A bare `yad tidy` is a request for the usage, not a mistake: exit 0.
        if (action) refuse(`unknown tidy action: ${action} (up)`, 'usage: yad tidy up [<epic>] [--push] [--dry-run]');
        else if (inJSON()) emitJSON({ usage: 'yad tidy up [<epic>] [--push] [--dry-run]' });
        else log(`usage: yad tidy up [<epic>] [--push] [--dry-run]`);
        break;
      }
      result = await commands.runTidy(o.dir, { epic: epic || o.epic, push: o.push, allowBranch: o.allowBranch, dryRun: o.dryRun });
      break;
    }
    case 'index':
      result = await commands.runIndex(o.dir, { json: o.json });
      break;
    case 'history': {
      const [, action, ...args] = o._;
      // Every flag that is not history's own is refused, not ignored: an ignored `--since` would read as
      // a filter that was applied. Read from the RAW arguments, as typed — `parseArgs` turns a flag it
      // does not know (`--limit`, a typo) into a plain word, which `search` would take as text, and it
      // stores `--preview` under another name. A word that starts with `--`, or a one-letter flag such
      // as `-m`, is a flag; a value (`--type chore`) never starts with `-`, because `parseArgs` refuses it.
      const HISTORY_OWN = new Set(commands.HISTORY_FLAGS);
      const unknownFlags = [...new Set(process.argv.slice(2)
        .filter((t) => /^--./.test(t) || /^-[A-Za-z]$/.test(t))
        .map((t) => t.split('=')[0])
        .filter((f) => !HISTORY_OWN.has(f)))];
      result = await commands.runHistory(o.dir, {
        action: action || 'list', args, json: !!o.json, unknownFlags,
        type: o.type ?? null, theme: o.theme ?? null, thread: o.thread ?? null, open: !!o.open, done: !!o.done,
      });
      break;
    }
    case 'brain': {
      const [, action, ...args] = o._;
      // As history does: a flag brain does not take is refused, read from the raw arguments — `parseArgs`
      // turns an unknown flag into a plain word, which `query` would take as search text.
      const BRAIN_OWN = new Set(commands.BRAIN_FLAGS);
      const unknownFlags = [...new Set(process.argv.slice(2)
        .filter((t) => /^--./.test(t) || /^-[A-Za-z]$/.test(t))
        .map((t) => t.split('=')[0])
        .filter((f) => !BRAIN_OWN.has(f)))];
      result = await commands.runBrain(o.dir, { action: action || 'status', args, repo: o.repo ?? null, limit: o.limit ?? null, json: !!o.json, open: !!o.open, html: !!o.html, live: !!o.live, unknownFlags });
      break;
    }
    case 'repo': {
      const [, action, name] = o._;
      // `yad repo preview <name> [<pattern>]` (#359): the one action with a third word.
      const pattern = action === 'preview' ? o._[3] : undefined;
      if (action === 'preview' && o._.length > 4) { refuse(`unexpected argument(s): ${o._.slice(4).join(' ')}`, 'use: yad repo preview <name> [<pattern>] [--clear] — quote the pattern'); break; }
      // `yad repo branch <name> [<branch>]` (#738): the other action with a third word.
      const branch = action === 'branch' ? o._[3] : undefined;
      if (action === 'branch' && o._.length > 4) { refuse(`unexpected argument(s): ${o._.slice(4).join(' ')}`, 'use: yad repo branch <name> [<branch>]'); break; }
      let out;
      if (action === 'pack') {
        const usage = 'use: yad repo pack <name> [--include <globs>] [--logs] [-o <file>|-] — quote the globs';
        if (o._.length > 3) { refuse(`unexpected argument(s): ${o._.slice(3).join(' ')}`, usage); break; }
        // One answer on stdout: the pack or the JSON object, never both.
        if (o.out === '-' && inJSON()) { refuse('yad repo pack -o - takes no --json — stdout carries the pack itself', 'write it to a file with -o <file> and --json, or drop --json'); break; }
        // A file is named where the person ran yad, not in the Product yad found from there.
        out = o.out === undefined || o.out === '-' ? o.out : path.resolve(shellCwd(), o.out);
      }
      let max;
      if (action === 'features') {
        if (o._.length > 3) { refuse(`unexpected argument(s): ${o._.slice(3).join(' ')}`, 'use: yad repo features [<repo>] [--max <n>] [--json]'); break; }
        // EP-foundation-first-epic-S03: a whole number from 1 to 200, 25 when not given.
        const { FEATURES_MAX } = await import('../cli/repo-features.mjs');
        max = o.max === undefined ? FEATURES_MAX.default : Number(o.max);
        if (!/^\d+$/.test(String(o.max ?? max)) || max < FEATURES_MAX.min || max > FEATURES_MAX.max) {
          refuse(`--max takes a whole number from ${FEATURES_MAX.min} to ${FEATURES_MAX.max}, not "${forTerminal(String(o.max))}"`, 'use: yad repo features [<repo>] [--max <n>] [--json]'); break;
        }
      }
      result = await commands.runRepo(o.dir, { action: action || 'list', name, pattern, branch, clear: !!o.clear, today,
        push: o.push, allowBranch: o.allowBranch, include: o.include, logs: !!o.logs, out, max });
      break;
    }
    case 'risk-map': {
      const [, action, name] = o._;
      result = await commands.runRiskMap(o.dir, { action: action || 'check', name, json: o.json, dryRun: o.dryRun });
      break;
    }
    case 'codeowners': {
      const [, action, name] = o._;
      // `--write` was dropped (E69); wherever it is typed, it is refused with the reason — never ignored.
      result = await commands.runCodeowners(o.dir, { action: action || 'check', name, json: o.json, platform: o.platform, write: o._.some((a) => a === '--write' || a.startsWith('--write=')) });
      break;
    }
    case 'story': {
      const [, action, story] = o._;
      if (o._.length > 3) {
        refuse(`unexpected argument(s): ${o._.slice(3).join(' ')}`, action === 'retire' ? 'use: yad story retire <story-id> --reason "<why>" — one story at a time; quote a reason of more than one word' : 'use: yad story frames <story-id> — one story at a time');
        break;
      }
      result = await commands.runStory(o.dir, { action, story, json: o.json, reason: o.reason, today });
      break;
    }
    case 'roster':
      // Removed in E62. Kept as a word for one major so a script or a habit gets told where it went
      // instead of "unknown command".
      refuse('yad roster was removed — yadflow keeps no list of people',
        'A gate needs one approval (not the author\'s own) from anyone with access to the repo; the platform records who approved. '
        + 'Request reviewers on the PR itself. Keep an existing `roster` in the Product settings until every review with older approvals is closed: '
        + 'it decides nothing, but the first sync uses its name → login pairs to recognise those approvals.');
      break;
    case 'docs': {
      const [, action] = o._;
      if (action === 'brand') {
        // E186. A generated site wears the Product's brand: the site folder is the one word after `brand`.
        if (noProduct()) break;
        result = await commands.runDocsBrand(o.dir, { site: o._[2], args: o._.slice(3), json: !!o.json });
        break;
      }
      if (o.epic && !commands.isValidEpicId(o.epic)) { refuse(`invalid epic id: ${o.epic} (expected EP-<slug>, [a-z0-9-] only)`); break; }
      const sync = o.wire ? 'wire' : o.refresh ? 'refresh' : 'check';
      if (noProduct()) break;
      result = await commands.runDocs(o.dir, { action: action || 'list', epic: o.epic, overview: o.overview, sync, today });
      break;
    }
    case 'thread': {
      const [, epic] = o._;
      if (epic && !commands.isValidEpicId(epic)) { refuse(`invalid epic id: ${epic} (expected EP-<slug>, [a-z0-9-] only)`); break; }
      result = await commands.runThread(o.dir, { epic, json: o.json });
      break;
    }
    case 'reconcile': {
      const [, action] = o._;
      const thread = o.epic || o.thread || null;
      if (thread && !commands.isValidEpicId(thread)) { refuse(`invalid epic id: ${thread} (expected EP-<slug>, [a-z0-9-] only)`); break; }
      const act = action || (o.wire ? 'wire' : o.refresh ? 'refresh' : 'check');
      if (!['check', 'refresh', 'wire'].includes(act)) {
        refuse(`unknown reconcile action: ${act} (check|refresh|wire)`); break;
      }
      result = await commands.runReconcile(o.dir, { action: act, thread });
      break;
    }
    default:
      if (inJSON()) { refuse(`unknown command: ${cmd}`, '`yad --help` lists the commands'); break; }
      log(c.red(`unknown command: ${cmd}`));
      log(helpText(commands.seedableProfiles(), autoHelp(commands, o)));
      process.exitCode = 1;
  }
  return result;
}

main()
  // A command that finished a --json run without answering is a yadflow bug. Stdout still gets one
  // object saying so, never an empty stream a parser chokes on — and never a guessed `ok: true`.
  .then((result) => {
    if (!inJSON() || jsonEmitted()) return;
    // A refusal said in prose (`fail` + its `hint`) becomes the JSON refusal.
    // What the command DID rides along: a push that failed after the commit landed must not read as
    // "nothing happened" (E1 review) — `ship` answers `committed: true` beside the refusal.
    const said = process.exitCode ? jsonFailure() : null;
    if (said) {
      // Never a key the envelope or the refusal owns: a clash would throw inside the answer and lose the
      // real refusal, and a `json` key is an option of `refuse`, not data.
      const owned = new Set([...ENVELOPE_KEYS, 'ok', 'error', 'code', 'hint', 'warnings', 'json']);
      const did = Object.fromEntries(Object.entries(isPlainObject(result) ? result : {}).filter(([k]) => !owned.has(k)));
      return refuse(said.error, said.hint, { code: said.code, ...did });
    }
    // Otherwise the command's result object IS the answer — `ok` follows the exit code, as everywhere.
    if (isPlainObject(result)) return emitJSON({ ...result, ok: !process.exitCode });
    refuse(`yad ${runningCmd ?? ''} gave no JSON answer — this is a yadflow bug`.replace('  ', ' '), 'run it without --json to see what it printed, and report it with `yad report`');
  })
  .catch(async (err) => {
    // Under --json every failure is still one object on stdout (E1) — a refusal from the parser, a
    // thrown YadError, a bug. The `code` is the `YAD-` code the docs/CLI.md "Error codes" table is keyed on.
    // If the command had already answered, stdout holds its object, and the failure goes to stderr.
    if (inJSON() && !jsonEmitted()) {
      if (err?.parsedCmd !== undefined && runningCmd === null) beginJSON(commandName(err.parsedWords ?? []));
      const hint = err?.hint || (/expects a value$/.test(String(err?.message)) ? '`yad --help` lists the flags of each command' : null);
      // E159: a setup refused for unanswered questions lists them, so an agent can ask the person.
      refuse(String(err?.message || err), hint, { code: err?.code && /^YAD-/.test(err.code) ? err.code : null, ...(Array.isArray(err?.questions) ? { questions: err.questions } : {}) });
      return;
    }
    const code = err?.code && /^YAD-/.test(err.code) ? ` [${err.code}]` : '';
    log(c.red(`\nyad failed${code}: ${forTerminal(err?.message || err)}`));
    if (err?.hint) log(c.yellow(`  → ${err.hint}`));
    if (code) log(c.dim('  (see the error codes in https://github.com/abdelrahmannasr/yadflow/blob/main/docs/CLI.md#error-codes, or run `yad doctor`)'));
    process.exitCode = 1;
    // Offer to report the failure — but only interactively (never in CI), and opt-out via
    // YAD_NO_REPORT. `report` failing on its own would land here, so never re-offer for it.
    // Require a TTY on BOTH ends: stdout for the message, stdin so the y/N prompt can be answered
    // (a TTY stdout with piped/closed stdin would otherwise hang on readline).
    const offerReport = !inJSON() && process.stdin.isTTY && process.stdout.isTTY && !process.env.SDLC_NONINTERACTIVE
      && !process.env.YAD_NO_REPORT && process.argv[2] !== 'report'
      // Two copies of the project's own settings that disagree (E122) are the project's state, not a
      // yadflow bug: the refusal already names the one command that ends it.
      && err?.code !== 'YAD-STATE-008';
    if (offerReport) {
      try {
        if (await askYesNo('\nReport this failure to the yadflow team?', false)) {
          const { runReport } = await import('./commands.mjs');
          await runReport(process.cwd(), { error: err });
        }
      } catch { /* reporting is best-effort — never mask the original failure */ }
    }
  })
  // Runs for every command, success or failure, after any report prompt. Prints to stderr and never
  // touches process.exitCode, so a command's stdout contract and exit status are unaffected.
  // The try/finally is load-bearing, not defensive noise: a rejection here would escape as an
  // unhandled rejection (exit 1 on an otherwise successful command) AND skip closePrompts(), leaving
  // the readline handle open so the process never exits.
  .finally(async () => {
    try {
      // Never on `yad hook`: it runs on every agent tool call, and its stderr is the channel the
      // block reason travels on — an update banner there would land in front of a model.
      // Resolved the way main() resolves it, NOT from argv[2]: that is the first raw argument, so
      // `yad --dir <path> hook ledger-guard` puts `--dir` there and the banner slips through.
      // Nor `detect` (E50) or `toolbox` (E84): they promise no network and no file written, and the
      // check does both.
      if (!['hook', 'detect', 'toolbox'].includes(parseArgs(process.argv.slice(2))._[0])) {
        const { maybeNotifyUpdate } = await import('./commands.mjs');
        await maybeNotifyUpdate();
      }
    } catch { /* the notice is never worth failing or hanging a command over */ } finally {
      closePrompts();
    }
  });
