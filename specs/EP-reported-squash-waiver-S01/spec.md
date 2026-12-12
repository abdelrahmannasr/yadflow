# Spec — EP-reported-squash-waiver-S01: accept GitLab's proven squash commit in verified-commits (#753)

## Problem

`verified-commits` needs a platform-Verified signature on every commit, and waives it only for a two-parent merge
commit with no content of its own. GitLab.com never signs the commits it makes, so after every squash merge the
squash commit fails the check on the default branch (`yad-update-guard`).

## Requirements

- **R1. When.** Only on GitLab, only in a push pipeline (`CI_PIPELINE_SOURCE=push`) with `CI_COMMIT_BRANCH` set,
  only for a commit that is not a merge commit and is not signed. Everything else is checked as today.
- **R2. GitLab's record.** `GET /projects/:id/repository/commits/:sha/merge_requests` must return exactly one
  merge request with `state` `merged`, `target_branch` equal to `CI_COMMIT_BRANCH`, and `squash_commit_sha`
  equal to the commit. Its `iid` must be digits and its `sha` (the head) a full hex SHA. Read with the token
  `GITLAB_TOKEN`, else `SDLC_API_TOKEN`, else the job token (which GitLab lets read this endpoint), passed to
  curl in a header file, never on its command line. JSON is decoded by `node`, as in `pr-template.sh`.
  Locally (no `CI_API_V4_URL`), `glab api`.
- **R3. The head.** When the head is not already here, `git fetch origin refs/merge-requests/<iid>/head`. The
  head SHA from GitLab must then resolve to a commit.
- **R4. Same content.** The commit has exactly one parent. `git merge-tree --write-tree` of that parent and the
  head (with the same rename settings as the `--remerge-diff` test) exits 0, and its tree equals the commit's tree.
- **R5. Every source commit verified.** The commits `git rev-list <parent>..<head>` (git's list, not the paginated
  API list: the owner chose this on 2026-12-12) each pass the check's own rules: `signature_verified`, or a
  two-parent merge with no content of its own (`merge_introduces_no_content`). An empty list fails.
- **R6. Fail closed.** No `node` or `curl`, an API error, no match or more than one, a head that cannot be fetched,
  a shallow clone, git older than 2.38 (`merge-tree` exit 129), a conflict or other git failure, a tree that
  differs, a root commit, or an unverified source commit: the signature stays required.
- **R7. Messages.** A waived commit prints
  `WARN [verified-commits]: <short> unsigned squash commit of merge request !<iid> — …; signature waived.`
  A commit that R1 lets through to the test but fails it keeps today's FAIL and the #773 sentence unchanged, and
  adds one line: `  -> not accepted as GitLab's squash commit: <reason>.`
- **R8.** Both copies of the script stay identical and bash 3.2 safe. GitHub is unchanged.
- **R9. Docs.** `docs/GATES.md` ("Squash and rebase merges", the message table) and `docs/branch-protection.md`
  ("Which merges the code-repo gates model") say squash is supported on GitLab under R2–R5. The fast-forward and
  semi-linear methods are covered only when the branch was rebased locally with signed commits: GitLab's Rebase
  button makes unsigned copies, which then fail R5 (the owner agreed to this wording on 2026-12-12).

## Evidence

On 2026-12-12, 34 of 34 squash merges in the public `gitlab-org/cli` project (method "Merge commit" with squash,
26 of them with a target that moved while the MR was open) gave `merge-tree(squash parent, MR head)` equal to
the squash commit's tree. The commit-to-MR lookup returned `iid`, `state`, `target_branch`, `sha` and
`squash_commit_sha`. No fast-forward squash merge was found to check.

## Tests (`cli/test.mjs`, with a stand-in `glab`; one curl case)

A repo with `main` and a branch of commits; a "squash" commit made on `main` with the tree of the merge; a
stand-in `glab` answering the lookup and the signatures. Cases: a squash of signed commits passes (WARN); a
moved target still passes; an unsigned commit pushed straight to `main` (lookup empty) fails with a reason; a
squash with an extra change fails (tree differs); an unsigned source commit fails; another target branch fails;
two matches fail; an API error fails; not a push pipeline: no lookup at all; GitHub unchanged. In CI mode (curl),
the token is in a header file and not on curl's command line.

<!-- yad:tasks -->
## T01 — accept GitLab's proven squash commit in verified-commits

**Files:** `checks/verified-commits.sh`, `skills/yad-checks/templates/checks/verified-commits.sh`, `cli/test.mjs`

**Done when:** R1–R8 hold and the tests above pass.

## T02 — document squash merges on GitLab

**Files:** `docs/GATES.md`, `docs/branch-protection.md`

**Done when:** R9 holds.
<!-- /yad:tasks -->
