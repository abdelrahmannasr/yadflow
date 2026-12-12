# Branch protection — how to set it up for yad

**Branch protection** is a set of rules that GitHub or GitLab keeps on a branch. The rules can say
"a change reaches this branch only through a reviewed pull request", "these checks must pass first",
and "nobody may force-push or delete it". This page says which rules to turn on for a yad project, and
why.

**yad never holds a merge.** yad records reviews and runs checks. Only the platform can refuse a merge,
and it refuses one only when a rule on the branch says so. With no rules, anyone who can write to the
repo can merge anything, and yad can only record what happened.

`yad doctor` reads what is set today. Its `protection` section has one line for the Product and
one per connected code repo. See [the `protection` section in CLI.md](CLI.md#the-protection-section--does-the-platform-require-an-approval-e70)
for what each line means. A line that says **not known** is not "fine" and not "unprotected": yad could
not read the answer, and the line says why.

`yad ci check` reads the settings on this page, for the Product and each code repo: protection and the
approvals, the checks required before a merge, force pushes, deletion, signed commits, and on GitLab
"Pipelines must succeed", skipped pipelines and who may push directly. It suggests the optional ones
(stale approvals, resolved threads). For each gap it names the settings page and the clicks, or the yad
command when the gap is in yad's own files. It only reads (E160).

## Where yad's safety comes from

| Layer | What it does | How strong |
|---|---|---|
| A local git hook (`.git/hooks/pre-commit`) | Refuses a hand commit to the CI-owned ledger on your machine, with a message naming the right command | **Weak.** It lives in one clone, `yad commit --manual`, `--no-verify` or `YAD_HOOK_DISABLE=1` skips it, and it allows the commit whenever something is wrong with it |
| The agent hook (`hooks/ledger-guard.mjs`) | Refuses an AI agent's edit to the same files, at the moment of the edit | **Weak**, for the same reasons |
| The agent guard (`hooks/agent-guard.mjs` in the Product, `checks/agent-guard.mjs` in each code repo; E158, E158b) | Refuses an AI agent's shell command that approves, comments on, advances or reopens a gate, commits past the ledger hook (`yad commit --manual`, git's `--no-verify` or `core.hooksPath`, or yad's `YAD_HOOK_DISABLE`), approves or merges a PR/MR with `gh`/`glab` (their `pr`/`mr` commands or their `api`), or force-pushes. It also lets a line it can see only reads run with no permission prompt (E167); that never weakens a refusal | **Weak.** It reads the command line only, so a command inside a script or an alias passes; when it cannot read the command, or yad cannot run, it lets the command through (it fails open), but a line it starts judging and cannot finish (out of memory or time) is refused; it runs only in a session opened at the Product folder or a connected code repo; Codex has no hooks. It catches the agent's plain mistake, nothing more |
| **Branch protection on the platform** | Refuses a merge that skipped review or failed a check | **Strong. This is the real enforcement** |
| The `ledger-guard` check in CI | Fails a pull request that changes the CI-owned ledger | **Strong**, but only when branch protection makes that check required |

The last row is the reason this page exists. A check that fails but is not **required** is a red cross
that someone can merge past.

## Which branch

Protect the branch yad's files name as `default_branch`:

- the Product: `default_branch` in `.sdlc/product.json` (`.sdlc/hub.json` on an older Product);
- each code repo: its `default_branch` in the Product's `.sdlc/repos.json`.

That is the branch every review merges into and every check runs against. If yad's files name none,
yad reads the platform's own default branch, and `yad doctor` says so.

**A trunk that is not the platform's default branch (#599).** The update guard checks direct pushes
to the platform's default branch. If the branch yad's files name (for example `testing`) is another
branch, set a CI variable named `YAD_TRUNK` to that branch, so direct pushes to it are checked too:

- GitHub: a repository variable (Settings → Secrets and variables → Actions → Variables).
- GitLab: a project or group CI/CD variable (Settings → CI/CD → Variables). Leave "Protect variable"
  off unless that branch is protected: a protected variable reaches only pipelines on protected branches.

Set it in the settings, not in yad's files: `yad update` rewrites them. With the variable unset, the
guard checks the default branch only, as before. `yad ci check` shows a `trunk` warning for each repo
whose branch is not the platform's default. It cannot read the variable's value, so the warning says
"if it is not set already".

**Moving to one main branch?** An old long-lived branch often fails the gates when it is merged one last time.
[Landing an old long-lived branch once](GATES.md#landing-an-old-long-lived-branch-once) says what works: first,
the catch-up record, a reviewed file that names the old branch's tip. The platform's own signature rule
still applies to that merge: [Signed commits and the platform](#signed-commits-and-the-platform).

On the Product, the same variable also moves `yad-gate-sync` (the CI job that moves a gate on after its
review merges) to the trunk (#232):

- GitHub: the merge job already checks out the branch the review merged into. The 15-minute reconcile
  job checks out the `YAD_TRUNK` branch instead of the default branch.
- GitLab: the merge path also runs on a push to the `YAD_TRUNK` branch, and the scheduled sweep checks
  out and pushes that branch instead of the default branch. Keep the trunk protected, or untick
  "Protect variable": a protected variable is invisible to the pipelines of an unprotected branch.

Unset or empty, the gate sync follows the default branch only, as before.

## Signed commits and the platform

GitHub's "Require signed commits" rule and GitLab's "Reject unsigned commits" push rule are the platform's,
not yad's. yad's `verified-commits` gate passes the old commits a catch-up record covers, but the platform
rule is checked apart from yad:

- **GitHub** refuses to merge a pull request that holds unsigned commits into a branch with "Require signed
  commits" on, whatever the gates say.
- **GitLab** checks its push rule on the commits a push brings to the server. The old branch's commits are
  usually there already, so a merge request may land them; a new unsigned commit is still refused. Try it
  on a test branch before you rely on it.

To land an old branch with unsigned commits as a real merge, either:

- **turn the rule off for that one merge, then on again.** This is a person's act: changing a repository's
  rules is never yad's or an agent's to do. Turn it back on as soon as the merge lands. On GitHub, a
  ruleset's bypass list (a role, a team or an app) can instead let that merge through; or
- **land it as one new signed commit** instead, which needs no change to the rule:
  [One new signed commit](GATES.md#one-new-signed-commit).

On the Product, keep the rule off, as the table below says: yad's CI writes the ledger in unsigned commits.

## GitHub

GitHub has two ways to set rules: **rulesets** (Settings → Rules → Rulesets) and the older **classic
branch protection** (Settings → Branches). Either works. A ruleset is easier to read and can be applied
to many repos from an organization. Set these on the default branch:

| Rule (ruleset name) | Set it to | Why |
|---|---|---|
| Require a pull request before merging | on | A change reaches the branch only through a reviewed pull request |
| Required approvals | **1 or more** for a team. **0** in solo mode | A team needs someone other than the author to approve. In solo mode a required approval blocks your own merge, because GitHub does not let an author approve their own pull request |
| Dismiss stale pull request approvals when new commits are pushed | on | Safe with yad: its CI never pushes to a review branch, so an approval is reset only by a new push to that branch — someone's commit, `yad fold`, or merging the default branch in. A reviewed file that changed needs a new look |
| Require status checks to pass | on, with the checks listed below | Makes yad's checks block a merge instead of only reporting |
| Require branches to be up to date before merging | suggested on | The checks run again when the default branch moves. The gates that read the base's state (the contract lock, the open epics, the risk map) then judge the base the pull request really merges into. `yad ci check` suggests it (`up-to-date`) |
| Require merge queue | **off** | yad's checks start on `pull_request` only, so a queued pull request waits for checks that never come, and GitHub drops it from the queue when they time out. Even with them, a queue entry holds the pull requests ahead of it, and the gates would judge those as this one's (#433). Support is planned as E166. `yad ci check` reports it as a gap (`merge-queue`) |
| Block force pushes | on | A force-push can rewrite the ledger's history |
| Restrict deletions | on | |
| Require signed commits | **off** on the Product; your choice on a code repo | On the Product, yad's CI writes the ledger in unsigned commits, so this rule would refuse them (#432) |
| Require review from Code Owners | **on**, with the gate-file lines in [Who may change the gates](#who-may-change-the-gates-426) | Without it a pull request can change the gates and pass them. For the rest of your code, CODEOWNERS stays your choice: yad reads it as a hint and never writes it (E69) |

### The status checks to require

GitHub names a check after its job. Run one pull request first, so GitHub has seen the checks, then pick
them from the list it offers.

| Repo | Workflow file | Checks |
|---|---|---|
| Product | `.github/workflows/yad-product-checks.yml` and `.github/workflows/yad-product-pr-text.yml` | `commit-message`, `pr-title`, `pr-template`, `ledger-guard`, `member-check` |
| Product, when the file is there | `.github/workflows/yad-verified-commits.yml` | `verified-commits` |
| Each code repo | `.github/workflows/yad-checks.yml` and `.github/workflows/yad-pr-text.yml` | `spec-link`, `contract-check`, `risk-map`, `build-test-lint`, `lineage-check`, `epic-open`, `reconcile-debt`, `commit-message`, `pr-title`, `pr-template`, `verified-commits` |

`member-check` (E131) must be required too: the active-people count trusts a member file only because
this check judged it, and a check that is not required lets a refused file merge with a red cross.

`pr-title` and `pr-template` run from their own file (`yad-pr-text.yml`, or `yad-product-pr-text.yml` on
the Product), the only one that starts again when someone edits the PR title or description. The gate
files never start on an edit (#425). Older copies did, and every gate job skipped that run. GitHub
counts a skipped job as passed, so an edit could turn a failed gate green. A gate file you changed by
hand is kept by `yad update` and may still start on an edit: `yad doctor` warns about it
(`checks:edit-run`).

**Older runs are cancelled (#428).** Each gate file cancels its own older run on the same pull request when
a newer one starts. For the PR-text files, that is an edit or a reopen on the same commit; for the other gate
files, it is any newer push. The cancelled run belongs to an older commit or to older PR text, and a merge
waits only on the newest run's checks. In the rare case where GitHub delivers two pushes out of order, the
other gate files' older-commit run can cancel the newer one; the cancelled check then blocks the merge (it
never passes it) until you re-run it from the Checks tab or push again. `yad-update-guard` never cancels a
run: each run checks only the commits of its own push, so a cancelled run would leave them unchecked.

Before 4.0 the Product's workflow file was `.github/workflows/yad-hub-checks.yml`, with `name:
yad-hub-checks`; `yad update` renames it `yad-product-checks`. The job names above did not change, so
the required checks stay as they are. A workflow of your own that starts on `workflow_run:` of
`yad-hub-checks`, and a status badge naming the old file or workflow, must be changed by hand; `yad
doctor` lists each (`renamed-ref:`).

### The gate bot must be able to push (verified mode)

In `verified` mode (`"ledger": "verified"` in the Product config) CI is the only writer of the gate
ledger. When a review pull request merges, the `yad-gate-sync` workflow records the result and **pushes
that commit straight to the default branch**. A protected default branch refuses that push unless the
token making it may bypass the rules.

**The built-in Actions token cannot bypass.** A ruleset's bypass list takes actors such as roles, teams
and GitHub Apps — never GitHub Actions. So give the workflow a token whose owner is on the bypass list:

1. **A GitHub App** that you add to the ruleset's bypass list, or
2. **A fine-grained personal access token** (contents: read and write) of someone on the bypass list.

Store it as the repository secret `SDLC_GATE_TOKEN`, and add one `token:` line to **both**
`actions/checkout` steps in `.github/workflows/yad-gate-sync.yml` (the `mergesync` and `reconcile`
jobs). If the step already has a `with:` block, add the line inside it:

```yaml
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          token: ${{ secrets.SDLC_GATE_TOKEN }}
```

That file is managed by yad. After your edit, `yad check` reports it as `modified`, and `yad update`
keeps your copy rather than overwriting it (`--overwrite-local` would replace it). Re-apply the edit
if you ever replace the file.

Without this, the merge still lands, but the ledger never advances. The scheduled `reconcile` job
retries every 15 minutes and fails the same way until the token is there.

## GitLab

| Setting (where) | Set it to | Why |
|---|---|---|
| Protected branch (Settings → Repository → Protected branches) | protect the default branch | Without it a direct push skips the merge request |
| Allowed to merge | Developers + Maintainers (or Maintainers) | Who may press merge |
| Allowed to push and merge | No one — or, in verified mode, the role the gate token has (see below) | A change arrives through a merge request. Everyone with the role you pick here can also push directly, so pick the narrowest one the token can have. With No one, `yad update --push` cannot push to a code repo: use `yad update --open-pr` |
| Allowed to force push | off | |
| Pipelines must succeed (Settings → Merge requests) | on | Makes yad's checks block a merge — only the jobs the root `.gitlab-ci.yml` includes run |
| Skipped pipelines are considered successful (Settings → Merge requests) | off | When on, a skipped pipeline lets a merge through without yad's checks |
| Merged results pipelines (Settings → Merge requests → Merge options) | your choice | Supported, **Premium and Ultimate only**. The pipeline checks a merge of the merge request into the target, which GitLab makes; the gates judge only the merge request's own commits (#433). `yad ci check` reports it (`merged-results`) |
| Merge trains (Settings → Merge requests → Merge options) | **off** | **Premium and Ultimate only.** A train's pipeline also holds the merge requests ahead of it, and the gates would judge those as this one's (#433). Support is planned as E166. `yad ci check` reports it as a gap (`merge-trains`) |
| Prevent approval by author (Settings → Merge requests → Approval settings; "Prevent approval by merge request creator" on some versions) | on for a team | An approval should come from someone other than the author. **Premium and Ultimate only.** `yad ci check` suggests it (`author-approval`) |
| Prevent approvals by users who add commits (Settings → Merge requests → Approval settings) | on for a team | Someone who added commits is an author too. **Premium and Ultimate only.** `yad ci check` suggests it (`committer-approval`) |
| Auto-cancel redundant pipelines (Settings → CI/CD → General pipelines) | your choice — on saves runner time | When on, a newer push to a merge request cancels the older pipeline's yad jobs, which are marked `interruptible` (#428). GitLab cancels a pipeline only while none of its jobs that are not interruptible has started, so a job of your own can keep the older pipeline running. It also applies to the default branch: see the note below the table |
| All threads must be resolved (Settings → Merge requests) | your choice | Suggested: a reviewer's open question is not merged past |
| Reject unsigned commits (Settings → Repository → Push rules) | **off** on the Product; your choice on a code repo | As on GitHub (#432). Push rules are GitLab Premium |
| Merge request approval rules (Settings → Merge requests) | 1 or more approvals for a team, 0 in solo mode | **Premium and Ultimate only.** On GitLab Free an approval never blocks a merge |
| Remove all approvals when commits are added to the source branch | on | Safe with yad, for the same reason as on GitHub |
| Code owner approval (Settings → Repository → Protected branches) | **on**, with the gate-file lines in [Who may change the gates](#who-may-change-the-gates-426) | As on GitHub. **Premium and Ultimate only** |

**The update guard and auto-cancel (#428).** `yad-update-guard` checks only the commits of its own push to
the default branch. Its jobs are not interruptible, so once one has started, GitLab never cancels its
pipeline. But a pipeline whose jobs are all still waiting for a runner can be cancelled by a newer push, and
then that push's commits are never checked. To keep every run on the default branch, add this to your own
root `.gitlab-ci.yml` (yad does not put a `workflow:` block in its fragments, because it would merge into
your pipeline's own settings):

```yaml
workflow:
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
      auto_cancel:
        on_new_commit: none
    - when: always
```

If your root file already has a `workflow:rules` list, do not add a second one. GitLab uses the first rule
that matches, so add the `auto_cancel` lines to the rule that matches default-branch pipelines today. If no
rule matches them yet, put the snippet's first rule at the top of your list (this also starts the
default-branch pipelines your list stopped until now, your own jobs included). These keys are recent, and an
older self-managed GitLab treats an unknown key as an error that stops every pipeline: check the file in
the pipeline editor before you commit it (Build → Pipeline editor, or CI/CD → Editor on older versions; it
validates the file).

If your trunk is not the default branch and you set `YAD_TRUNK` ([Which branch](#which-branch)), give the
trunk the same rule: add `- if: $YAD_TRUNK && $CI_COMMIT_BRANCH == $YAD_TRUNK` with the same two
`auto_cancel` lines, before `- when: always`.

**Duplicate pipelines.** A push to a branch with an open merge request can start two pipelines: a branch
pipeline and a merge request pipeline. yad's jobs run only in the merge request one. To stop the branch
pipeline, add a `workflow:rules` list to your own root `.gitlab-ci.yml` (yad's fragments carry none), with
the same care as the snippet above: GitLab uses the first rule that matches.

The checks run as jobs in the merge request pipeline: on the Product `yad-product-commit-message`,
`yad-product-pr-title`, `yad-product-pr-template`, `yad-product-ledger-guard`, `yad-product-member-check` and, when that file is there,
`yad-product-verified-commits`; in a code repo `yad-spec-link`, `yad-contract-check`, `yad-risk-map`,
`yad-build-test-lint`, `yad-lineage-check`, `yad-epic-open`, `yad-reconcile-debt`,
`yad-commit-message`, `yad-pr-title`, `yad-pr-template` and `yad-verified-commits`. "Pipelines must
succeed" covers them all. Before 4.0 the Product's jobs were named `yad-hub-…`, in a fragment named
`.gitlab/ci/yad-hub-checks.yml`; `yad update` renames both. The setting names no job, so it needs no
change — but a job of your own that names an old one (`needs:`, `dependencies:`, `extends:`,
`!reference`) must be changed by hand, and `yad doctor` lists each (`renamed-ref:`).

**The gate token (verified mode).** The `yad-gate-sync` job pushes the ledger commit to the default
branch with the project access token stored as the masked CI/CD variable `SDLC_GATE_TOKEN`
(`read_api` + `write_repository`). The token's role must be in "Allowed to push and merge" on the
protected branch, or the push is refused and the ledger never advances.

## Who may change the gates (#426)

A gate is two files: a script in `checks/` and a CI file that runs it. Both are in the repo, so a pull
request can change them. Two things stop a pull request from changing the gate that judges it.

**1. The gate runs the base branch's script.** Every gate job copies `checks/` from the branch the pull
request merges into, and runs that copy. A pull request that edits `checks/spec-link.sh` to pass is
still judged by the `spec-link.sh` already merged. The pull request's own copy runs only for a script
the base does not have yet: the pull request that first installs the gates, or a `yad update` that adds
a new one. The job log says so in a `note:` line. GitHub's checkout also keeps no token in the repo
(`persist-credentials: false`), so the team's own tests in `build-test-lint` cannot read one there.

**2. A code owner reviews any change to the gate files.** This covers what step 1 cannot: the CI files
always come from the pull request, so a pull request could change a workflow to run its own scripts
again. It could also add a workflow of its own: GitHub matches a required check by its job name, so a
new file with a job named `spec-link` that always passes would count. So the rule covers **every** CI
file, not only yad's. Add these lines to `CODEOWNERS` through a pull request, with a real person or team
for `@<owner>`:

| Platform | Lines | Setting to turn on |
|---|---|---|
| GitHub | `/checks/ @<owner>`<br>`/.github/workflows/ @<owner>` | "Require review from Code Owners" on the default branch's rule |
| GitLab | `/checks/ @<owner>`<br>`/.gitlab-ci.yml @<owner>`<br>`/.gitlab/ci/ @<owner>` | "Code owner approval" on the protected default branch (Premium and Ultimate only) |

On GitLab the root `.gitlab-ci.yml` decides whether the yad fragments are included at all, which is why
it is on the list. A CI file kept outside `.gitlab/ci/` (for example `ci/*.yml`) needs its own line; yad
reads only these paths.

Two files on the default branch waive gates for the commits they name: `.sdlc/gate-exempt` (single commits)
and `.sdlc/catch-up` (an old branch's whole history, [the catch-up record](GATES.md#the-catch-up-record)).
Give them a code owner too, with `/.sdlc/gate-exempt @<owner>` and `/.sdlc/catch-up @<owner>`. yad does not
check for these two lines yet, so add them yourself.

yad never writes `CODEOWNERS` (E69): a name it wrote would become an owner the
platform enforces. In a repo where yad's gates are installed, `yad codeowners check` and `yad doctor` warn
when `checks/` or a CI file has no owner whose review can be required, and print the lines above. A repo
connected for code context only, with no gates, gets no such warning.

**A code owner guards the merge, not the run.** A pull request's workflow runs before anyone reviews
it. Anyone who can push a branch can add a workflow that prints a secret, such as `YAD_PRODUCT_TOKEN`,
and read it from the job log without ever merging. CODEOWNERS cannot stop that. So give every secret the
least access that works: `YAD_PRODUCT_TOKEN` gets read access to the Product repository and nothing
else. (A pull request from a fork gets no secrets.)

**What is still open.**

| Case | Why |
|---|---|
| Anyone who can push a branch can read the CI secrets | A pull request's workflow runs before review, so it can print a secret. Keep each secret read-only and as narrow as it can be |
| GitLab hands every job `CI_JOB_TOKEN` | There is no switch like `persist-credentials`. Code the pull request runs (its tests) can read it while the job runs |
| `yad-update-guard` runs `checks/` from the pushed commit | It runs on a direct push to the default branch, not on a pull request, so only people allowed to push there reach it |
| A pull request that changes a script's call and the script together | The base's older script runs with the new call. yad keeps every call one the previous release's script accepts, and a test holds that list |
| No code owner review | Step 2 is advice. Without it, step 1 still stops the simple case: an edited script |

## Which merges the code-repo gates model

`contract-check` and `backfill-check` read a pull/merge request's change as **merging the branch into
the target** makes it (`git merge-tree --write-tree`, git 2.38+). That is exactly what lands for:

- a **merge commit** and a **squash** merge (GitHub and GitLab);
- GitLab **fast-forward** and **semi-linear** merges, whose pipeline runs on the rebased branch;
- a GitLab **merged results** pipeline, and every GitHub `pull_request` run: both check a merge of the
  branch into the target that the platform made. The per-commit gates skip that merge commit, and
  `verified-commits` waives its missing signature while it adds no content of its own (#433).

**Not supported yet:** a GitHub **merge queue** and GitLab **merge trains** (E166). Their pipeline runs on
the changes queued ahead too, while the gates judge the range from the target branch, so they would
judge other pull requests' commits as this one's. Keep both off; `yad ci check` reports each as a gap.

A GitHub **"Rebase and merge"** replays each commit instead. `contract-check` covers it for the contract
surface: a slice file any of the branch's own commits touches needs `Contract-Change: yes` even when the
merge nets it to nothing — or the exact-quote proof, which then also needs the branch rebased onto the
target with no merge commits (so that every merge method lands the branch tip the gate read).
`backfill-check` does not model a replay. If you want every check to see exactly what lands, prefer
merge-commit merges in code repos, or squash merges (below).

**The merge method and `verified-commits` (#753).** After a merge, `verified-commits` checks every new
commit on the default branch for a verified signature. It waives the signature for a merge commit of
two parents that adds no content of its own, and on GitLab for a squash commit that GitLab's record and a
redone merge prove (below). So:

| Merge method | What lands | Passes `verified-commits` when |
|---|---|---|
| Merge commit | The branch's own commits, plus a merge commit | The branch's commits are signed. The merge commit may be unsigned if it adds nothing of its own |
| Squash | One new commit, made by the platform. On GitLab with "Merge commit" and squashing on, a squash commit plus a merge commit | GitHub: GitHub signs it. GitLab: GitLab signs it, or it is waived when GitLab's record names it as the merge request's squash commit, it holds exactly that merge request's work, and the branch's commits are signed (the merge commit is waived) |
| Rebase | New copies of the branch's commits, made by the platform | The platform signs them |

GitHub signs the squash and merge commits it makes, but not the commits a rebase merge makes: on
GitHub, use squash or merge commits. GitLab signs the commits it makes only when commit signing is set
up for it, and GitLab.com does not sign its squash commits in a way the check accepts. So on GitLab, `verified-commits` checks an unsigned squash
commit against GitLab's own record and redoes the merge (#753): it passes when the branch's commits are
signed, and fails, saying why, when anything does not match. The full conditions are in
[verified-commits](GATES.md#verified-commits). On GitLab, use the "Merge commit" method, with or without
squashing. The **fast-forward** and **semi-linear** methods need the branch rebased first: GitLab's Rebase
button makes unsigned copies of its commits, which fail the check, so rebase on your own machine with
signed commits instead.

Not modelled: a platform set to follow **directory** renames on its own (`merge.directoryRenames=true`).
git's default stops such a merge with a conflict, and the gates fail closed on a conflict.

## Other direct pushes yad can make

These commands push straight to the default branch: `yad update --push` (and `yad check --fix --push`),
`yad checkpoint --push`,
`yad tidy up --push`, `yad repo refresh --push`, `yad gate repair --push` and `yad gate reopen --push` — and `yad gate ci` when a
person runs it instead of CI. With protection on, they need someone who may bypass the rules. Anyone
else can run them without `--push`, commit on a branch, and open a pull request instead; `yad update
--open-pr` does that for an update, in every repo (on a verified
Product, `yad gate repair` and `yad gate reopen` are the exception: their ledger commit only makes sense on the default branch).

## The local git hook (E48)

In verified mode, `yad check --fix` (and `yad setup`, and `yad update`) installs a small
`.git/hooks/pre-commit` in **your clone**. It runs `hooks/ledger-guard.mjs --staged`, which looks at
the files your commit is about to record. If one of them is a file only CI may change — an epic's
`state.json`, `approvals.json`, `comments.json`, `product-prs.json`, `hub-prs.json`, a `reviews/*.md`,
or the Product index `.sdlc/index.json` — the commit is refused, and the message names:

- every refused file, and the `git restore --staged` line that takes them out of the commit;
- the yad command that owns the change: `yad gate open`; `yad gate repair <epic> --push` (it pushes to the
  default branch, so an AI agent asks the person first); `yad gate reopen <epic> <step> --reason "<why>"
  --push` (the person's: an AI agent hands it to them); or CI at merge;
- the way through, when you have decided the change must land anyway:
  `yad commit --manual --reason "<why>" --type <type> -m "<subject>"` (E49; add `--force` when more
  than 3 files are staged). It is refused when nothing staged is a file this hook refuses. It commits past this hook
  and records your reason in the commit as a trailer — a `Key: value` line at the end of the commit
  message — `Ledger-Override: <why>`. The `ledger-guard` check on the pull request still judges that
  commit. It still fails it, because anyone can type a trailer, and it prints your reason under the FAIL
  so the reviewer sees why (a copy of the check from before E49 fails it without the quote;
  `yad update` refreshes it). Only yad's own hook is skipped; any other pre-commit hook (husky,
  lint-staged) still runs. With `ledger-guard` required, that pull request merges only when someone
  who may bypass the rules merges it past the failed check — the quoted reason is what they read first.

`YAD_HOOK_DISABLE=1 git commit …` also still works, and records nothing (in PowerShell,
`$env:YAD_HOOK_DISABLE=1`, then `git commit`, then `Remove-Item Env:YAD_HOOK_DISABLE` — the setting
lasts for the whole window, and it also turns off the agent hook there).

The hook follows the CI check's rules, and where it cannot know the answer it allows. So it lets through a
new epic's first ledger (its seed), artifacts, the contract lock, a merge commit, and a commit authored
by the `yad-gate-sync` bot.
The ledger commits yad's own `yad gate ci`, `yad gate repair` and `yad gate reopen` make pass it too: those are the
commands the refusal sends you to, and CI's check never judges them (they land on the default branch,
not in a pull request).
With a `local` ledger it is not installed, and `yad check --fix` removes one yad wrote earlier (only
when nobody edited it).

**Git does not copy hooks when you clone.** Each person gets the hook by running `yad check --fix` in
their own clone; `yad doctor` warns when it is missing.

**yad never overwrites a hook that is not its own.** If your clone already has a `pre-commit` hook, or
a tool such as husky sets git's `core.hooksPath`, yad writes nothing and prints one line to add to your
hook instead:

```sh
[ ! -f 'hooks/ledger-guard.mjs' ] || node 'hooks/ledger-guard.mjs' --staged || [ $? -ne 2 ] || exit 1
```

Only the guard's refusal stops the commit; with no guard file, no node, or a crash, the line allows. It
is safe under `sh -e`, which husky uses. For husky, add it to `.husky/pre-commit` (git's
`core.hooksPath` names `.husky/_`, a folder husky generates). With the Product in a subfolder of the
repo, the path starts with that folder; `yad doctor` prints the exact line and file. A tool that owns
the hook (such as the pre-commit framework) may rewrite it on reinstall; add the line again after.

**Limits.** The hook is a convenience, not a guard: `git commit --no-verify` skips it, and a clone
without it allows everything. Where it and the CI check can differ:

- **`git commit --amend`** is judged against the commit it replaces, because git does not tell the hook
  it is an amend. Amending a commit that already changed the ledger passes; amending one to **undo**
  that change is refused, and the message says the person runs that amend with `YAD_HOOK_DISABLE=1` (an AI
  agent hands it to them).
- **The bot is matched by name.** CI also needs the platform's Verified signature, so a commit that only
  claims the `yad-gate-sync` name passes here and fails there. (A *signed* commit that claims the name is
  a known gap: the badge proves only who committed. On GitHub CI refuses every such ledger commit; on
  GitLab it does not yet. See `skills/yad-checks/references/check-gates.md`.)
- **The base is your clone's `origin/*` refs**, which may be older than the pull request's base.
- **A Product in a subfolder of its repo**: CI's check and workflows run from the repo's top, so the pull
  request may have no ledger check at all, while the hook still refuses.
- **A `.git/hooks` that is a link to a folder the team commits**: yad writes its `pre-commit` into that
  folder when it has none, and a later `git add -A` could commit yad's hook for everyone.
- **Two Products in one repo** share one `pre-commit`; each `yad check --fix` rewrites it for its own
  folder.

The CI check, made required by branch protection, is what actually protects the ledger.
