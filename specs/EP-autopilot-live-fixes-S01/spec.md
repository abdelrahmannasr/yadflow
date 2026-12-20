# Spec — EP-autopilot-live-fixes-S01: calibration reads GitHub

Story: `EP-autopilot-live-fixes-S01` (change epic `EP-autopilot-live-fixes`, a defect), engine repo. No
contract row changes: the contract names what `autopilot/calibration.json` holds, not how the platform is
read.

## Problem

`readGitHub` in `cli/auto/calibrate.mjs` reads the merged PRs with `gh pr list --state merged --limit 1000
--json …,commits`. For each page of 100 PRs, `gh` asks for 100 commits and 100 authors of each commit:
1,000,000 nodes. GitHub refuses any query over 500,000 ("By the time this query traverses to the authors
connection, it is requesting up to 1,000,000 possible nodes which exceeds the maximum limit of 500,000"),
at any `--limit`. So `platform-prs` is "not read" for every GitHub repo, and every measure built from
merged PRs is "not available". The tests passed because their fake `gh pr` answer never met that limit.

## Requirements

- **R1. The read.** The merged PRs are read with `gh api --hostname <host> graphql`, in pages, asking only
  for each PR's `number`, `createdAt`, `mergedAt`, `headRefName`, `baseRefName`, `additions`,
  `deletions`, `changedFiles`, and each commit's `committedDate`. No author, title, body or message.
- **R2. The cost.** One page asks for 50 PRs and 100 commits per PR (at most 5,000 commit nodes). A test
  pins the query text that is sent: no `authors` or `author`, no `title`, `body` or `message` field, one
  `first:50`, one `first:100`, and no other page size.
- **R3. The pages.** The reader follows `pageInfo.hasNextPage` and `endCursor` until there is no next page
  or `MERGED_LIMIT` (1,000) PRs are read, at most `MERGED_LIMIT / 50` calls. A next page with no cursor is
  an unreadable answer. A test with a two-page fake checks both pages are read and the PRs come out as
  before.
- **R4. More than 100 commits.** A PR keeps the dates of the commits it read; the calibration uses only
  the earliest one and whether any came after the PR opened. A test checks such a PR still counts.
  `commits(first:100)` gives the oldest 100, so for such a PR a commit after the PR opened may be missed
  and its rework is counted low. `gh pr list` read the same 100 before; a task PR this big is rare.
- **R5. A refused query.** An answer with a non-empty `errors` list (with or without `data`, with a zero or
  non-zero exit) is `{ ok: false, kind: 'refused' }`, and so is a failed command whose error output is
  gh's `GraphQL: …` line; any other failed command stays `kind: 'other'`; an answer that does not parse or has the wrong shape is `unreadable`. A failure on any
  page fails the whole read: no partial list is kept. The warning is `platform-prs: … not read (<kind>)`,
  a fixed word: GitHub's message is never copied into it. A test uses the real error text of 2026-12-20.
- **R6. Nothing else changes.** `readGitHub`'s answer (`{ ok, prs: [prRow(…)] }` or `{ ok: false, kind }`),
  `prRow`, `readMergedPrs`, `taskStats` and `readGitLab` are unchanged, and so are `calibration.json`'s
  keys and shapes. The existing calibrate tests pass with only their fake answer changed to the GraphQL
  shape (in `cli/test-auto-calibrate.mjs` and the `calibration.json` contract test in
  `cli/test-auto-contract.mjs`); the leak checks (`LEAKS`) stay, and the fake still carries a name, a login, a title and a
  message that must not reach the file.
- **R7.** Every engine test passes, and `eslint` is clean.

## Non-goals

- The GitLab reader, the report, `inputs.json`, and any measure's formula.
- The live check (`yad auto calibrate` and `yad auto plan` with the lock on): the owner's, at the end of
  the story.

## Plan

- A `GH_MERGED` query constant beside `readGitHub`:
  `query($owner:String!,$name:String!,$cursor:String){repository(owner:$owner,name:$name){pullRequests(
  states:MERGED,first:50,after:$cursor,orderBy:{field:CREATED_AT,direction:DESC}){nodes{number createdAt
  mergedAt headRefName baseRefName additions deletions changedFiles commits(first:100){nodes{commit{
  committedDate}}}} pageInfo{hasNextPage endCursor}}}}`.
- Variables are passed with `-f` (raw strings), as `cli/pr-list.mjs` does, not `-F`: `-F` would turn a
  value such as `true` or `123` into another type and read a value starting with `@` as a file. The first
  call has no `cursor`. A repo path that is not `owner/name` is `no-url`.
- Each call keeps today's timeout (`TIMEOUT * 6`).
- The query shape was checked once against github.com on 2026-12-20 with `first: 5`: 5 PRs, a next page,
  commit lists of 2 to 21, no errors.

## Tasks

<!-- yad:tasks -->
## T01 — read GitHub's merged PRs with a paged GraphQL query, and pin the query in the tests
**Files:**
- `specs/EP-autopilot-live-fixes-S01/spec.md`
- `specs/EP-autopilot-live-fixes-S01/link.md`
- `cli/auto/calibrate.mjs`
- `cli/test-auto-calibrate.mjs`
- `cli/test-auto-contract.mjs` (its `calibration.json` contract test fakes the same read: only its fake answer changes)

**Done when:** R1–R7 hold. The query test fails when `authors`, a text field or a larger page size is put
back in the query, and the refused test fails when an `errors` answer is read as PRs.
<!-- /yad:tasks -->
