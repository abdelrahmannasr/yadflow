# Spec — EP-reported-include-squash-S02: squash merges and verified-commits (#753, docs part)

## Problem

`docs/branch-protection.md` recommends "squash or merge-commit merges in code repos". `verified-commits` waives a
missing signature only on a two-parent merge that adds no content of its own. A squash commit holds all the
content, so on a platform that does not sign the squash commits it makes, the check fails on the default branch
after the merge. GitHub signs them; a self-hosted GitLab signs them only when its admin set up commit signing.

## Requirements

- **R1.** `docs/branch-protection.md`, "Which merges the code-repo gates model": the merge advice no longer
  recommends squash without a condition. It says why, which platforms sign, and to use merge commits otherwise.
- **R2.** `docs/GATES.md`, "verified-commits": one short paragraph saying the same, linking to R1's section.
- **R3.** When `verified-commits` fails on an unsigned commit that is not a merge, in a run on pushed commits
  (`GITHUB_EVENT_NAME=push`, or GitLab's `CI_PIPELINE_SOURCE=push`), the message adds one sentence: if it is the
  squash or rebase commit the platform made on merge, the platform did not sign it; merge with a merge commit, or
  set up the platform's commit signing.
- **R4.** Every other run (a pull request, a local run, a merge commit) gets today's message, word for word.
- **R5.** `checks/verified-commits.sh` and its template copy stay byte-identical.

## Tests (`cli/test-checks.mjs`)

An unsigned commit with a stand-in `gh`: a push run (each of the two variables) shows the sentence; a run with no
variable shows exactly today's message; an unsigned merge with content of its own, in a push run, has no sentence.

<!-- yad:tasks -->
- [ ] T01: the squash sentence in `verified-commits` (`checks/verified-commits.sh`, its template, `cli/test-checks.mjs`)
- [ ] T02: the docs (`docs/branch-protection.md`, `docs/GATES.md`)
<!-- /yad:tasks -->
