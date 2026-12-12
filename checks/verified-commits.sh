#!/usr/bin/env bash
# verified-commits gate.
# Every commit in the range under review must carry a signature the PLATFORM marks as verified (the
# GitHub/GitLab "Verified" badge — proves the commit was signed by a key registered to the account that
# owns the author email). Unsigned commits do not reach merge — on the Product and on every connected
# repo alike.
#
# There is no author allowlist. It used to be `.sdlc/verified-authors`, generated from the Product
# roster's emails; yadflow removed the roster (E62) and keeps no list of people. Who may author a commit
# is who has write access to the repository — the platform's own answer, which never goes stale — and
# the signature proves which platform account made the commit. A `.sdlc/verified-authors` file an older
# release generated is no longer read, and the gate says so when it finds one.
#
# Merge-commit signature exemption: a merge that introduces NO content of its own is signature-waived,
# because every change it carries already lives in its individually signature-checked parents. This
# unblocks platform merge buttons that do not sign the merge commit (self-hosted GitLab: the signature
# API returns 404). Only a merge of exactly two parents can be waived; a merge of three or more parents
# (an octopus merge) always needs a verified signature. "No content of its own" is decided by redoing
# the merge: with git 2.36 or newer in a clone that is not shallow, the merge is waived when
# `git show --remerge-diff` prints nothing — the commit is exactly what git's own automatic merge of the
# two parents gives, so a clean merge of nearby lines in one file passes (#600). Parents with no merge
# base (unrelated histories) are redone against an empty tree, so a hand-picked mix shows as conflicts.
# A merge whose result differs from that redone merge — an extra change, or a conflict resolved by
# hand, even one that keeps one side — still requires a verified signature (fail-closed), and so does a
# merge git fails to redo. Only on older git, or in a shallow clone (where the merge base may be cut
# off), does the gate use the older test instead: the combined diff (`git diff-tree --cc`) must be
# empty. An error never waives a merge.
#
# GitLab squash-commit exemption (#753): in a GitLab push pipeline, an unsigned squash commit is waived
# when GitLab's own record names it as the squash commit of a merge request merged into this branch, it
# holds exactly that merge request's head merged into its parent, and every commit that brings in passes
# this gate. See gitlab_squash_proven.
#
# Degradation is explicit, never silent:
#   - no GitHub/GitLab remote  -> signature check SKIPPED with a warning (no platform, no badge)
#   - platform API unreachable -> FAIL closed (a security gate must not pass on a broken check)
#
# GitLab note: the signature API is not readable with CI_JOB_TOKEN — provide a CI variable
# GITLAB_TOKEN (or SDLC_API_TOKEN) with read_api scope; see the pipeline fragment header.
set -euo pipefail
# Read the commits as they are: a `refs/replace/` object must not stand in for a commit or tree this gate
# judges.
export GIT_NO_REPLACE_OBJECTS=1

# --- shared Product settings file (byte-identical across the gates; they are standalone by design, so
# --- it is duplicated, not sourced) ---
# The Product's settings live under two names until v5: `.sdlc/product.json`, read first from 4.0, and
# `.sdlc/hub.json`, which an older yadflow wrote and its gates read. The environment may name the file
# instead: SDLC_PRODUCT_CONFIG, or the older SDLC_HUB_CONFIG. Two names that say different things are
# never settled by picking one — the CLI refuses the same way (YAD-STATE-008) — so the gate FAILS and
# names both. Said on stderr and returned as a failure: this runs inside `$(...)`, where an `exit` would
# only leave the subshell. `cmp -s` is byte for byte, like the CLI's own comparison.
product_config() {
  if [ -n "${SDLC_PRODUCT_CONFIG:-}" ] && [ -n "${SDLC_HUB_CONFIG:-}" ] \
    && [ "$SDLC_PRODUCT_CONFIG" != "$SDLC_HUB_CONFIG" ] && ! cmp -s "$SDLC_PRODUCT_CONFIG" "$SDLC_HUB_CONFIG"; then
    echo "FAIL [product-settings]: SDLC_PRODUCT_CONFIG (${SDLC_PRODUCT_CONFIG}) and SDLC_HUB_CONFIG (${SDLC_HUB_CONFIG}) name files that say different things. Set only SDLC_PRODUCT_CONFIG." >&2
    return 1
  fi
  if [ -n "${SDLC_PRODUCT_CONFIG:-}" ]; then printf '%s' "$SDLC_PRODUCT_CONFIG"; return 0; fi
  if [ -n "${SDLC_HUB_CONFIG:-}" ]; then printf '%s' "$SDLC_HUB_CONFIG"; return 0; fi
  if [ -f .sdlc/product.json ] && [ -f .sdlc/hub.json ] && ! cmp -s .sdlc/product.json .sdlc/hub.json; then
    echo "FAIL [product-settings]: .sdlc/product.json and .sdlc/hub.json say different things — they are one file under two names until v5. In the Product, run \`yad migrate --apply --keep product\` (or \`--keep hub\`) to choose the copy to keep, then commit both files." >&2
    return 1
  fi
  if [ -f .sdlc/product.json ]; then printf '%s' .sdlc/product.json; else printf '%s' .sdlc/hub.json; fi
}
PRODUCT_CONFIG="$(product_config)" || exit 1

# --- shared base resolution (byte-identical across the gates; they are standalone by design, so it
# --- is duplicated, not sourced) ---
# With no explicit base, RESOLVE the trunk instead of assuming a hardcoded `origin/main` — on a repo
# whose trunk is `develop`/`master` that guess either fails closed or, where a stale `main` still
# exists, silently diffs the WRONG range (issue #161). Mirrors the CLI's own order (cli/productcommit.mjs,
# cli/repo.mjs): the CONFIGURED default_branch first, then the remote's published default
# (origin/HEAD), then origin/main. Each candidate must actually resolve before it is used, so a
# DANGLING origin/HEAD (trunk renamed, the old remote-tracking ref pruned) falls through to the next
# candidate instead of failing the gate on a fully-fetched repo. CI always passes the base explicitly,
# so this governs local runs only. The `|| _x=""` guards are load-bearing: under `set -e` a failing
# command substitution in an assignment aborts the script.
resolve_base() {
  # tr first: a key and its value may legally sit on separate lines, which a per-line match misses.
  _cfg="$({ tr -d '\n' < "$PRODUCT_CONFIG"; } 2>/dev/null | sed -nE 's/.*"default_branch"[[:space:]]*:[[:space:]]*"([^"]*)".*/\1/p')" || _cfg=""
  _head="$(git symbolic-ref --short --quiet refs/remotes/origin/HEAD 2>/dev/null)" || _head=""
  for _c in "origin/${_cfg}" "${_head}" origin/main; do
    case "$_c" in ''|origin/) continue ;; esac
    if git rev-parse --verify --quiet "${_c}^{commit}" >/dev/null 2>&1; then printf '%s' "$_c"; return; fi
  done
  printf '%s' origin/main
}

BASE="${1:-${SDLC_BASE:-$(resolve_base)}}"
[ -n "${1:-}" ] || [ -n "${SDLC_BASE:-}" ] || echo "note [verified-commits]: no base given — diffing against '${BASE}'."

# Fail closed if the base ref can't be resolved (shallow clone / wrong base branch / unfetched ref).
if ! git rev-parse --verify --quiet "${BASE}^{commit}" >/dev/null; then
  echo "FAIL [verified-commits]: base ref '${BASE}' not found — check the code out with full history (GitHub: actions/checkout with fetch-depth: 0; GitLab: GIT_DEPTH: \"0\"), and give a base that names a fetched branch (the first argument, or SDLC_BASE)."
  exit 1
fi
RANGE="${BASE}..HEAD"

# --- shared catch-up record (byte-identical in the seven per-commit gates, #737; the gates are
# --- deliberately standalone, so it is duplicated, not sourced) ---
# A team that moves to one main branch merges its old long-lived branch once, as a real merge, to keep its
# history, whose old commits may be unsigned and carry no trailer. `.sdlc/catch-up` names ONE commit, the
# tip of that branch, as a full SHA (`#` comments allowed): merging that file is a person accepting the
# history behind it. It covers only `BASE..tip`, the commits behind the tip that the base does not hold yet,
# so a commit added to the old branch later, and the merge commit itself, are checked in full; once the
# base holds the tip it covers nothing. A rebase or squash makes new SHAs, which it does not name. Read from
# the BASE, never from this PR, so a PR cannot cover its own commits — the record counts once it merges.
# An entry must be a FULL hex SHA, as in `.sdlc/gate-exempt`: a short one is looked up as a tag or branch
# first. A bad record covers nothing, and says why. SDLC_CATCH_UP names another path in the repo.
CATCH_UP_FILE="${SDLC_CATCH_UP:-.sdlc/catch-up}"
catch_up_tip=''
load_catch_up() {
  # Three dots: against the merge base, so a base that moved on is not mistaken for this PR's change.
  _cu_rc=0
  git diff --quiet "${BASE}...HEAD" -- "$CATCH_UP_FILE" 2>/dev/null || _cu_rc=$?
  if [ "$_cu_rc" -eq 1 ]; then
    echo "note [$1]: ${CATCH_UP_FILE} changes in this PR — the record is read from ${BASE}, not from this PR; the new one counts once it merges."
  fi
  git cat-file -e "${BASE}:${CATCH_UP_FILE}" 2>/dev/null || return 0
  _cu="$(git show "${BASE}:${CATCH_UP_FILE}" 2>/dev/null | sed -E 's/#.*//; s/^[[:space:]]+//; s/[[:space:]]+$//' | sed '/^$/d')" || _cu=""
  [ -n "$_cu" ] || return 0
  case "$_cu" in
    *"
"*) echo "note [$1]: ${CATCH_UP_FILE} names more than one commit — it covers nothing (a record names one branch tip; land another branch with a new record afterwards)." ; return 0 ;;
    *[!0123456789abcdef]*) echo "note [$1]: ${CATCH_UP_FILE} entry '${_cu}' is not a lowercase hex SHA — it covers nothing." ; return 0 ;;
  esac
  if [ "${#_cu}" -ne 40 ] && [ "${#_cu}" -ne 64 ]; then
    echo "note [$1]: ${CATCH_UP_FILE} entry '${_cu}' is not a full SHA (40 characters, or 64 in a SHA-256 repo) — it covers nothing (a short one could be taken over by a tag or branch of that name)."
    return 0
  fi
  # Only an entry git reads back as exactly itself names that commit (see .sdlc/gate-exempt above).
  _cu_full="$(git rev-parse --verify --quiet "${_cu}^{commit}" 2>/dev/null)" || _cu_full=""
  if [ -z "$_cu_full" ] || [ "$_cu_full" != "$_cu" ]; then
    echo "note [$1]: ${CATCH_UP_FILE} entry '${_cu}' is not the full SHA of a commit here — it covers nothing (CI must fetch the old branch's history)."
    return 0
  fi
  if ! _cu_list="$(git rev-list "${BASE}..${_cu_full}" 2>/dev/null)"; then
    echo "note [$1]: git could not list the commits behind ${CATCH_UP_FILE} entry '${_cu}' — it covers nothing."
    return 0
  fi
  # catch_up_tip names the record's tip even once the base holds it: read the coverage from
  # is_catch_up_sha, never from catch_up_tip being set.
  catch_up_tip="$_cu_full"
  # One string per first two hex characters, a newline on each side of every SHA: a lookup is a pattern
  # match over 1/256th of the list, with no pipe and no subprocess, so a history of thousands of commits
  # stays fast on bash 3.2. The bucket name is built from hex characters only, which the rev-list output is.
  while IFS= read -r _cu_s; do
    [ -n "$_cu_s" ] || continue
    eval "catch_up_b_${_cu_s:0:2}=\"\${catch_up_b_${_cu_s:0:2}:-
}\${_cu_s}
\""
  done <<CATCH_UP_LIST
$_cu_list
CATCH_UP_LIST
}
is_catch_up_sha() {
  case "${1:-}" in ''|*[!0123456789abcdef]*) return 1 ;; esac
  eval "_cu_b=\"\${catch_up_b_${1:0:2}:-}\""
  case "$_cu_b" in *"
$1
"*) return 0 ;; esac
  return 1
}
load_catch_up verified-commits

# --- catch-up hint (byte-identical in spec-link / verified-commits / contract-check, #737) ---
# Said after a FAIL when the range holds commits a merge brought in: the second parent of a merge is in the
# range. That is how an old long-lived branch looks. A merge of the base brings in none. Read up to the tip of
# the source branch, so the merges a platform makes to test a PR/MR are left out. It changes no result.
catch_up_hint() {
  _tip="${CI_MERGE_REQUEST_SOURCE_BRANCH_SHA:-HEAD}"
  case "${GITHUB_REF:-}" in refs/pull/*/merge) [ "$(git rev-parse HEAD)" != "${GITHUB_SHA:-}" ] || _tip="HEAD^2" ;; esac
  if git rev-list --parents "${BASE}..${_tip}" 2>/dev/null | awk '{ own[$1]; for (i = 3; i <= NF; i++) from[$i] } END { for (c in from) if (c in own) exit 0; exit 1 }'; then
    echo "  -> This branch holds merged commits. Landing an old long-lived branch once? What works today: https://github.com/abdelrahmannasr/yadflow/blob/main/docs/GATES.md#landing-an-old-long-lived-branch-once"
  fi
  return 0
}

commits="$(git rev-list "$RANGE")"
if [ -z "$commits" ]; then
  echo "PASS [verified-commits]: no commits in ${RANGE}"
  exit 0
fi

# ---- the author allowlist is gone (E62) ------------------------------------------------------------
# Said out loud when an older one is still on disk, so nobody edits it believing it decides something.
if [ -f .sdlc/verified-authors ]; then
  echo "note [verified-commits]: .sdlc/verified-authors is no longer read — write access to the repo decides who can author; the signature is still required."
fi

# ---- platform for the signature check (override with SDLC_PLATFORM=github|gitlab|none) -----------
remote="$(git remote get-url origin 2>/dev/null || true)"
platform=""
case "$remote" in
  *github*) platform=github ;;
  *gitlab*) platform=gitlab ;;
esac
platform="${SDLC_PLATFORM:-$platform}"
case "$platform" in
  github|gitlab) ;;
  ""|none)
    platform=""
    echo "WARN [verified-commits]: no GitHub/GitLab remote — signature verification SKIPPED (the Verified badge is a platform concept)."
    ;;
  *)
    # Fail closed: an unknown override must never let signature checks silently pass.
    echo "FAIL [verified-commits]: unknown platform '${platform}' (SDLC_PLATFORM must be github|gitlab|none)."
    exit 1
    ;;
esac

# 0 when the platform marks the commit's signature verified. On GitHub a failed API call sets
# sig_api_error=1, so the FAIL can tell "not signed" from "could not ask" (#351). It is read from gh's
# exit status: on an HTTP error (a bad token, a rate limit) gh still prints the error body to stdout.
# GitLab answers an unsigned commit with a 404, which `curl -f` cannot tell from a refused token, so it
# stays one case.
sig_api_error=0
signature_verified() {
  local sha v body
  sha="$1"
  sig_api_error=0
  case "$platform" in
    github)
      if ! v="$(gh api "repos/{owner}/{repo}/commits/${sha}" --jq '.commit.verification.verified' 2>/dev/null)"; then
        sig_api_error=1
        return 1
      fi
      [ "$v" = "true" ]
      ;;
    gitlab)
      # In CI use the documented API directly; locally fall back to the user's own glab.
      if [ -n "${CI_API_V4_URL:-}" ] && [ -n "${CI_PROJECT_ID:-}" ]; then
        body="$(curl -fsS --max-time 15 --header "PRIVATE-TOKEN: ${GITLAB_TOKEN:-${SDLC_API_TOKEN:-}}" \
          "${CI_API_V4_URL}/projects/${CI_PROJECT_ID}/repository/commits/${sha}/signature" 2>/dev/null || true)"
      else
        body="$(glab api "projects/:id/repository/commits/${sha}/signature" 2>/dev/null || true)"
      fi
      printf '%s' "$body" | grep -qE '"verification_status"[[:space:]]*:[[:space:]]*"verified"'
      ;;
    *) return 1 ;; # unreachable (platform validated above) — keep the gate fail-closed regardless
  esac
}

# 0 when this git has `git show --remerge-diff` (git 2.36+). Parses `git --version` — "git version
# 2.39.5 (Apple Git-154)" and "git version 2.45.1.windows.1" alike. Anything it cannot read as digits is
# "no": the caller then keeps the older combined-diff check.
git_has_remerge_diff() {
  local v major minor
  v="$(git --version 2>/dev/null)" || return 1
  v="${v#git version }"
  major="${v%%.*}"
  minor="${v#*.}"
  minor="${minor%%[!0-9]*}"
  case "$major" in ''|*[!0-9]*) return 1 ;; esac
  case "$minor" in ''|*[!0-9]*) return 1 ;; esac
  [ "$major" -gt 2 ] || { [ "$major" -eq 2 ] && [ "$minor" -ge 36 ]; }
}
# The redone-merge test needs git 2.36+ and a clone that is not shallow; asked once per run. Anything
# else (old git, a shallow clone, a failed question) keeps the combined-diff test.
remerge_ok=0
if git_has_remerge_diff && [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" = false ]; then
  remerge_ok=1
fi

# 0 when a merge commit introduced NO content of its own. Only a two-parent merge can be: an octopus
# merge (3+ parents) is never waived — redoing it is not supported, and a platform merge button never
# makes one.
# With remerge_ok, git redoes the merge (`--remerge-diff`) and prints how the commit differs from that
# redone merge. Empty output means the commit is exactly git's own automatic merge of its parents —
# every change lives in an individually-checked parent. Any output is final: an extra change or a
# conflict resolved by hand (even to one side, which the combined diff below misses) is content of the
# merge's own. Parents with no merge base (unrelated histories) are redone against an empty tree, so a
# result that mixes the two sides shows as conflicts. When git fails to redo the merge, the answer is
# "has content" (the signature is required), and the reason is printed.
# The flags stop config from changing the answer: no external diff or textconv driver, submodule
# changes shown even under diff.ignoreSubmodules, no diff.relative narrowing, and rename detection set
# the same on every runner (merge.renames / merge.directoryRenames).
# Without remerge_ok (git older than 2.36, or a shallow clone), fall back to the combined diff (--cc):
# it lists only hunks that differ from ALL parents, so it is empty for a merge of disjoint files but not
# for one where both sides edited nearby lines of one file.
merge_introduces_no_content() {
  # `local` on its own line: `local out=$(...)` would mask the substitution's exit status (local
  # always returns 0). A git error (e.g. a parent tree missing in a shallow clone) must fail closed —
  # an empty stdout from a *failed* command is not evidence the merge is content-free.
  local out parents errf why id
  # Plumbing, which reads no log.* config (log.showSignature would add lines to `git log` output).
  parents="$(git rev-list --parents -n1 "$1")" || return 1
  id="$(git rev-parse --short "$1")" || return 1
  # shellcheck disable=SC2086 # word-split on purpose: the commit, then its parents
  set -- $parents
  if [ "$#" -gt 3 ]; then
    echo "WARN [verified-commits]: ${id} merges $(( $# - 1 )) parents — only a merge of two parents can go unsigned, so this one needs a verified signature."
    return 1
  fi
  [ "$#" -eq 3 ] || return 1
  if [ "$remerge_ok" = 1 ]; then
    errf="$(mktemp)" || return 1
    if out="$(git -c merge.renames=true -c merge.directoryRenames=conflict show --remerge-diff --no-ext-diff --no-textconv --ignore-submodules=none --no-relative --format= "$1" 2>"$errf")"; then
      rm -f "$errf"
      [ -z "$out" ]
      return
    fi
    # git's own words, on one line and without control characters (a path in them comes from the repo).
    why="$(head -n 3 "$errf" | tr '\n' ' ' | LC_ALL=C tr -d '\000-\037\177')"
    rm -f "$errf"
    echo "WARN [verified-commits]: ${id} — git could not redo the merge to check it (git show --remerge-diff failed: ${why:-no message}), so it needs a verified signature."
    return 1
  fi
  out="$(git diff-tree --cc --no-commit-id -r "$1")" || return 1
  [ -z "$out" ]
}

# ---- GitLab's squash commit (#753) -----------------------------------------------------------------
# GitLab signs the commits it makes only when its admin set that up (GitLab.com does not sign its squash commits
# in a way this gate accepts), so after a squash merge the squash commit reaches the default branch unsigned. It is waived only in a push pipeline on GitLab, and only when all of this holds; anything
# else (a failed call, no node, a shallow clone, git older than 2.38) keeps the signature required:
#   1. GitLab's own record names it: the commit's merge requests hold exactly one that is merged into this branch with this commit as its squash_commit_sha. Nothing the
#      pusher wrote (message, author, trailers) is read for this.
#   2. It holds only that merge request's work: it has one parent, and git's own merge of the merge request's
#      head into that parent (`git merge-tree --write-tree`) gives exactly its tree.
#   3. Each commit that merge brings in (`git rev-list <parent>..<head>`, git's own list, so no API page can
#      be missed) passes this gate's own rules: a verified signature, or a merge with no content of its own.
# squash_why says why a commit was not accepted, for the FAIL; squash_iid and squash_n describe a waiver.
squash_why=''
squash_iid=''
squash_n=0
squash_work=''

# Asks this GitLab's API for projects/<this project>/$1 and writes the answer to $2; 0 on an answer. In CI
# the token (GITLAB_TOKEN, else SDLC_API_TOKEN: the one the signature check needs too) goes to curl in a header
# file, never on its command line, and only to this GitLab's own API. On a machine, the person's glab. Every
# command here reads /dev/null, never the main loop's list of commits on stdin.
gitlab_get() {
  local code
  if [ -n "${CI_API_V4_URL:-}" ] && [ -n "${CI_PROJECT_ID:-}" ]; then
    command -v curl >/dev/null 2>&1 || return 1
    ( umask 077; printf 'PRIVATE-TOKEN: %s\n' "${GITLAB_TOKEN:-${SDLC_API_TOKEN:-}}" > "$squash_work/h" ) || return 1
    code="$(curl -sS --max-time 20 -o "$2" -w '%{http_code}' -H @"$squash_work/h" -- "${CI_API_V4_URL}/projects/${CI_PROJECT_ID}/$1" 2>/dev/null </dev/null)" || code=""
    rm -f "$squash_work/h"
    [ "$code" = 200 ]
  else
    glab api "projects/:id/$1" > "$2" 2>/dev/null </dev/null
  fi
}

# 0 when the unsigned, non-merge commit $1 is GitLab's squash commit of a merge request whose work passes
# this gate (see above). Otherwise 1, with squash_why set.
gitlab_squash_proven() {
  local sha parents parent head found rc mt mt_out tree list c n
  sha="$1"
  squash_why=''; squash_iid=''; squash_n=0
  if ! command -v node >/dev/null 2>&1; then squash_why="node is not on this runner, so GitLab's answer cannot be read"; return 1; fi
  if [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" != false ]; then
    squash_why="the clone is shallow, so the merge cannot be redone (GitLab: GIT_DEPTH: \"0\")"; return 1
  fi
  parents="$(git rev-list --parents -n1 "$sha" 2>/dev/null)" || parents=""
  # shellcheck disable=SC2086 # word-split on purpose: the commit, then its parents
  set -- $parents
  if [ "$#" -ne 2 ]; then squash_why="it does not have exactly one parent"; return 1; fi
  parent="$2"
  if [ -z "$squash_work" ]; then
    squash_work="$(mktemp -d 2>/dev/null)" || squash_work=""
    if [ -z "$squash_work" ]; then squash_why="this runner has no temp folder to write to"; return 1; fi
    trap 'rm -rf "$squash_work"' EXIT
  fi
  rm -f "$squash_work/mrs.json"
  # Without a token the signatures of the merge request's commits cannot be read either (the job token cannot
  # read them), so say that instead of blaming a commit that may well be signed.
  if [ -n "${CI_API_V4_URL:-}" ] && [ -n "${CI_PROJECT_ID:-}" ] && [ -z "${GITLAB_TOKEN:-${SDLC_API_TOKEN:-}}" ]; then
    squash_why="the job has no GITLAB_TOKEN or SDLC_API_TOKEN variable, so GitLab cannot be asked about it or its commits (set one with the read_api scope)"
    return 1
  fi
  if ! gitlab_get "repository/commits/${sha}/merge_requests" "$squash_work/mrs.json"; then
    squash_why="GitLab's API did not say which merge request made it (in CI the GITLAB_TOKEN or SDLC_API_TOKEN variable needs the read_api scope)"
    return 1
  fi
  rc=0
  found="$(YAD_SHA="$sha" YAD_BRANCH="${CI_COMMIT_BRANCH:-}" node -e '
    const fs = require("fs");
    let a;
    try { a = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); } catch { process.exit(3); }
    if (!Array.isArray(a)) process.exit(3);
    const m = a.filter((x) => x && x.state === "merged" && x.target_branch === process.env.YAD_BRANCH && x.squash_commit_sha === process.env.YAD_SHA);
    if (m.length === 0) process.exit(4);
    if (m.length > 1) process.exit(5);
    const { iid, sha } = m[0];
    if (!Number.isInteger(iid) || iid < 1 || typeof sha !== "string" || !/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(sha)) process.exit(6);
    process.stdout.write(`${iid} ${sha}`);
  ' "$squash_work/mrs.json" 2>/dev/null </dev/null)" || rc=$?
  case "$rc" in
    0) ;;
    4) squash_why="GitLab names no merge request merged into ${CI_COMMIT_BRANCH:-} with it as the squash commit"; return 1 ;;
    5) squash_why="GitLab names more than one merge request merged into ${CI_COMMIT_BRANCH:-} with it as the squash commit"; return 1 ;;
    6) squash_why="GitLab's answer gives no valid merge request number or head commit"; return 1 ;;
    *) squash_why="GitLab's answer about its merge requests could not be read"; return 1 ;;
  esac
  squash_iid="${found%% *}"
  head="${found#* }"
  if ! git cat-file -e "${head}^{commit}" 2>/dev/null; then
    git fetch -q --no-tags origin "refs/merge-requests/${squash_iid}/head" >/dev/null 2>&1 </dev/null || true
    if ! git cat-file -e "${head}^{commit}" 2>/dev/null; then
      squash_why="the head of merge request !${squash_iid} (${head:0:12}) could not be fetched (refs/merge-requests/${squash_iid}/head)"; return 1
    fi
  fi
  # The same rename settings as the --remerge-diff test above, so config cannot change the answer.
  mt=0
  mt_out="$(git -c merge.renames=true -c merge.directoryRenames=conflict merge-tree --write-tree --no-messages "$parent" "$head" 2>/dev/null)" || mt=$?
  case "$mt" in
    0) ;;
    1) squash_why="the head of merge request !${squash_iid} does not merge cleanly into its parent, so its content cannot be compared"; return 1 ;;
    129) squash_why="this git is older than 2.38 (no git merge-tree --write-tree), so the merge cannot be redone"; return 1 ;;
    *) squash_why="git could not redo the merge of merge request !${squash_iid} into its parent (git merge-tree exit ${mt})"; return 1 ;;
  esac
  tree="$(git rev-parse --verify --quiet "${sha}^{tree}" 2>/dev/null)" || tree=""
  if [ -z "$tree" ] || [ "${mt_out%%$'\n'*}" != "$tree" ]; then
    squash_why="its content is not what merging the head of merge request !${squash_iid} into its parent gives"; return 1
  fi
  list="$(git rev-list "${parent}..${head}" 2>/dev/null)" || { squash_why="git could not list the commits of merge request !${squash_iid}"; return 1; }
  if [ -z "$list" ]; then squash_why="merge request !${squash_iid} brings in no commits of its own"; return 1; fi
  n=0
  while IFS= read -r c; do
    [ -n "$c" ] || continue
    if signature_verified "$c"; then :
    elif [ "$(git rev-list --parents -n1 "$c" | wc -w | tr -d '[:space:]')" -ge 3 ] && merge_introduces_no_content "$c"; then :
    else
      squash_why="commit $(git rev-parse --short "$c") of merge request !${squash_iid} is not signed and verified"; return 1
    fi
    n=$((n + 1))
  done <<SQUASH_LIST
$list
SQUASH_LIST
  squash_n="$n"
  return 0
}

rc=0
while IFS= read -r sha; do
  [ -z "$sha" ] && continue
  # Behind the catch-up record's tip: a person accepted that old history once, in a reviewed change on the
  # base (#737). The merge that lands it is not behind the tip, so it is checked below like any merge.
  if is_catch_up_sha "$sha"; then
    echo "PASS [verified-commits]: ${sha:0:12} — covered by the catch-up record (${CATCH_UP_FILE} on ${BASE})"
    continue
  fi
  short="$(git rev-parse --short "$sha")"
  squash_why=''

  # A merge commit of two parents whose content is all in its parents may go unsigned — see
  # merge_introduces_no_content. Every other commit, merges with content of their own included, needs
  # the signature: a platform merge commit is Verified, so a locally-forged merge pushed
  # direct-to-default cannot dodge the check. The PR-triggered gates see one too: a GitHub pull_request run
  # and a GitLab merged-results pipeline check a merge the platform made, unsigned and content-free (#433).
  is_merge=0
  # `rev-list --parents` prints the commit, then its parents; plumbing, so log.* config adds nothing.
  [ "$(git rev-list --parents -n1 "$sha" | wc -w | tr -d '[:space:]')" -ge 3 ] && is_merge=1

  if [ -n "$platform" ]; then
    if signature_verified "$sha"; then
      echo "PASS [verified-commits]: ${short} signature verified by ${platform}"
    elif [ "$is_merge" = 1 ] && merge_introduces_no_content "$sha"; then
      # Content-free merge: nothing to protect. Self-hosted GitLab does not sign UI merge commits, so
      # requiring a signature here would block every routine merge. An evil merge (content of its own)
      # falls through to FAIL below.
      echo "WARN [verified-commits]: ${short} unsigned merge commit — introduces no content of its own (covered by verified parents); signature waived. (Self-hosted GitLab does not sign UI merge commits; on a platform that signs its merges an unsigned content-free merge is unusual but still harmless.)"
    elif [ "$platform" = gitlab ] && [ "$is_merge" = 0 ] && [ "${CI_PIPELINE_SOURCE:-}" = push ] && [ -n "${CI_COMMIT_BRANCH:-}" ] \
      && gitlab_squash_proven "$sha"; then
      # GitLab's squash commit, proven by its own record and a redone merge (#753; see gitlab_squash_proven).
      echo "WARN [verified-commits]: ${short} unsigned squash commit of merge request !${squash_iid} — GitLab's record names it, it holds exactly that merge request's head merged into its parent, and the ${squash_n} commit(s) it brings in pass this check; signature waived. (GitLab signs the commits it makes only when its admin set that up.)"
    else
      if [ "$sig_api_error" = 1 ]; then
        echo "FAIL [verified-commits]: ${short} — the job could not ask GitHub for the commit's signature (gh api failed). The job needs GH_TOKEN set to the workflow's github.token, as the yad workflows set it; then run it again. On your own machine: install gh and run gh auth login."
      else
        resign="sign commits with a GPG or SSH key added to your ${platform} account (git config commit.gpgsign true; for an SSH key also gpg.format ssh and user.signingkey). On a pull request branch, re-sign the commits already made: git rebase --exec 'git commit --amend --no-edit -S' ${BASE}, and force-push. On the default branch, do not force-push: revert the commit, then land the change again through a pull request of signed commits."
        # A run on pushed commits (the post-merge guard on the default branch), and a commit that is not a merge:
        # it may be a commit the platform made on merge, unsigned: GitHub's rebase merge, or GitLab's squash when
        # GitLab's commit signing is not set up (#753).
        if [ "$is_merge" = 0 ] && { [ "${GITHUB_EVENT_NAME:-}" = push ] || [ "${CI_PIPELINE_SOURCE:-}" = push ]; }; then
          if [ "$platform" = gitlab ]; then
            resign="${resign} If this is the squash commit GitLab made when it merged a merge request, GitLab may not have signed it: it signs the commits it makes only when commit signing is set up for it. Set that up, or merge without squashing (a plain merge commit, which yad waives while it adds no content of its own). See https://github.com/abdelrahmannasr/yadflow/blob/main/docs/branch-protection.md#which-merges-the-code-repo-gates-model."
          else
            resign="${resign} If this is a commit GitHub made by rebase-merging a pull request, GitHub does not sign those: merge with squash or a merge commit instead, or sign the commits and push them yourself. See https://github.com/abdelrahmannasr/yadflow/blob/main/docs/branch-protection.md#which-merges-the-code-repo-gates-model."
          fi
        fi
        if [ "$platform" = gitlab ]; then
          echo "FAIL [verified-commits]: ${short} signature missing/unverified — ${resign} If the commits are signed, the job could not read GitLab's signature API: set a GITLAB_TOKEN (or SDLC_API_TOKEN) CI/CD variable with the read_api scope."
          [ -z "$squash_why" ] || echo "  -> not accepted as GitLab's squash commit: ${squash_why}."
        else
          echo "FAIL [verified-commits]: ${short} signature missing/unverified — ${resign}"
        fi
      fi
      rc=1
    fi
  fi
done <<EOF
$commits
EOF

[ "$rc" = 0 ] || catch_up_hint
exit "$rc"
