#!/usr/bin/env bash
# commit-message gate.
# Every non-merge commit in the range under review must follow the project commit convention
# (CONTRIBUTING.md / config.yaml build — mirrors cli/commit.mjs buildCommitMessage):
#   - subject is "<type>: <description>" where <type> is a known Conventional-Commits type,
#   - the subject does NOT end with a period,
#   - any trailers appear in the fixed order Task -> Contract-Change -> Co-Authored-By.
# Keep the type list in sync with cli/manifest.mjs COMMIT_TYPES and config.yaml build.commit_subject_style.
#
# Profiles (--profile code|product, default code; `hub` is the old name for product): the subject rule is identical on the Product and on
# code repos (both follow CONTRIBUTING). The Task trailer is NOT required here (the spec-link gate owns
# that on code repos; Product commits are not task-scoped) — this gate only checks SHAPE and ORDER.
#
# Merge/squash commits (2+ parents) are skipped: their platform-generated subjects are not authored.
set -euo pipefail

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

PROFILE=code
ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --profile) PROFILE="${2:-code}"; shift 2 ;;
    --profile=*) PROFILE="${1#*=}"; shift ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
case "$PROFILE" in code|hub|product) ;; *) echo "FAIL [commit-message]: unknown --profile '$PROFILE' (code|product, or hub, the old name for product)."; exit 1 ;; esac
# `product` is the Product's profile. `hub` is its old name, and BOTH are accepted.
#
# This script and the workflow that passes the flag are both in PRODUCT_WIRING (cli/manifest.mjs) and
# normally land together on one `yad update` — but not always: a copy the team edited is kept. So the
# order is add-before-remove: the new spelling was accepted first, the workflow templates switched to
# emit it in E123 (`yad-product-checks.yml`), and the old one is dropped after that. `hub` stays
# accepted meanwhile, for a workflow of the team's own or one they edited. The other direction — an
# edited copy of THIS script from before 4.0, which rejects `product`, beside the new workflow — fails
# every Product PR; `yad update` and `yad doctor` (`profile:`) say so.
#
# Normalised to `product` immediately, so nothing below has to know there are two spellings. That is
# load-bearing in pr-title.sh and pr-template.sh: leave `$PROFILE` as `hub` and the `= product`
# branch is skipped, taking the whole review-branch arm with it — including the guard that stops a
# plain code title carrying an artifact change past its review.
[ "$PROFILE" = hub ] && PROFILE=product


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

BASE="${ARGS[0]:-${SDLC_BASE:-$(resolve_base)}}"
[ -n "${ARGS[0]:-}" ] || [ -n "${SDLC_BASE:-}" ] || echo "note [commit-message]: no base given — diffing against '${BASE}'."

# Fail closed if the base ref can't be resolved (shallow clone / wrong base branch / unfetched ref).
if ! git rev-parse --verify --quiet "${BASE}^{commit}" >/dev/null; then
  echo "FAIL [commit-message]: base ref '${BASE}' not found — check the code out with full history (GitHub: actions/checkout with fetch-depth: 0; GitLab: GIT_DEPTH: \"0\"), and give a base that names a fetched branch (the first argument, or SDLC_BASE)."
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
load_catch_up commit-message

# A promotion merge request (#684), on a code repo only (--profile code; the Product's own check always runs): its source branch is a long-lived branch the team named in the
# YAD_PROMOTE_FROM CI variable (names separated by commas or spaces). Each of its commits was gated when it
# merged into that branch, so this gate does not judge them again against today's state. The source branch
# comes from the environment (YAD_SOURCE_BRANCH on GitHub, GitLab's own variable), never from an argument,
# so an older template's call is unchanged (#426). verified-commits and contract-check do not read it.
# Whole names only: the list is read into an array (no glob), compared with `=`, and printed with control
# characters replaced. Only a merge request from this same repository counts: a fork may name its own
# branch `develop` (GitHub's YAD_PR_FORK must say false; on GitLab the source project must be this one).
_src_branch=""
if [ -n "${YAD_SOURCE_BRANCH:-}" ]; then
  if [ "${YAD_PR_FORK:-}" = false ]; then _src_branch="$YAD_SOURCE_BRANCH"; fi
elif [ -n "${CI_MERGE_REQUEST_SOURCE_BRANCH_NAME:-}" ] && [ -n "${CI_MERGE_REQUEST_PROJECT_ID:-}" ] \
  && [ "${CI_MERGE_REQUEST_SOURCE_PROJECT_ID:-}" = "$CI_MERGE_REQUEST_PROJECT_ID" ]; then
  _src_branch="$CI_MERGE_REQUEST_SOURCE_BRANCH_NAME"
fi
if [ -n "${YAD_PROMOTE_FROM:-}" ] && [ -n "$_src_branch" ] && [ "$PROFILE" = code ]; then
  IFS=$', \t\n' read -r -d '' -a _promote_from <<<"$YAD_PROMOTE_FROM" || true
  if [ "${#_promote_from[@]}" -gt 0 ]; then
    for _p in "${_promote_from[@]}"; do
      if [ "$_p" = "$_src_branch" ]; then
        _shown="${_src_branch//[[:cntrl:]]/?}"
        echo "PASS [commit-message]: promotion from ${_shown} (YAD_PROMOTE_FROM); its commits were checked when they merged into ${_shown}"
        exit 0
      fi
    done
  fi
fi

# Conventional-Commits types — keep in sync with cli/manifest.mjs COMMIT_TYPES.
TYPES='feat|fix|docs|refactor|test|perf|build|ci|chore|revert'

commits="$(git rev-list --no-merges "$RANGE")"
if [ -z "$commits" ]; then
  echo "PASS [commit-message]: no non-merge commits in ${RANGE} (profile: ${PROFILE})"
  exit 0
fi

rc=0
while IFS= read -r sha; do
  [ -z "$sha" ] && continue
  # Behind the catch-up record's tip (#737): its subject and trailers were written before the team used
  # these rules. Every profile, as verified-commits: the push guard runs this gate without --profile, so a
  # Product rule here would differ between its PR and its push.
  if is_catch_up_sha "$sha"; then
    echo "PASS [commit-message]: ${sha:0:12} — covered by the catch-up record (${CATCH_UP_FILE} on ${BASE})"
    continue
  fi
  short="$(git log -1 --format=%h "$sha")"
  subject="$(git log -1 --format=%s "$sha")"

  # 1) subject shape: "<type>(<optional scope>)<optional !>: <non-empty description>"
  #    (scope + breaking-change `!` are allowed per CONTRIBUTING.md).
  if ! printf '%s' "$subject" | grep -qE "^(${TYPES})(\([a-z0-9._-]+\))?!?: .+"; then
    echo "FAIL [commit-message]: ${short} subject '${subject}' is not '<type>(<scope>)?!?: <description>' (type one of: ${TYPES//|/, })."
    rc=1
  # 2) no trailing period on the subject
  elif printf '%s' "$subject" | grep -qE '\.$'; then
    echo "FAIL [commit-message]: ${short} subject '${subject}' must not end with a period."
    rc=1
  else
    echo "PASS [commit-message]: ${short} '${subject}'"
  fi

  # 3) trailer order Task -> Contract-Change -> Co-Authored-By (only among those present).
  #    Parse ONLY the trailing trailer block (git interpret-trailers) so a body prose line that
  #    happens to start with a trailer key is never mistaken for a trailer.
  trailers="$(git log -1 --format=%B "$sha" | git interpret-trailers --parse 2>/dev/null || true)"
  lt="$(printf '%s\n' "$trailers" | grep -niE '^Task:' | head -1 | cut -d: -f1 || true)"
  lc="$(printf '%s\n' "$trailers" | grep -niE '^Contract-Change:' | head -1 | cut -d: -f1 || true)"
  lo="$(printf '%s\n' "$trailers" | grep -niE '^Co-Authored-By:' | head -1 | cut -d: -f1 || true)"
  if { [ -n "$lt" ] && [ -n "$lc" ] && [ "$lt" -gt "$lc" ]; } \
     || { [ -n "$lt" ] && [ -n "$lo" ] && [ "$lt" -gt "$lo" ]; } \
     || { [ -n "$lc" ] && [ -n "$lo" ] && [ "$lc" -gt "$lo" ]; }; then
    echo "FAIL [commit-message]: ${short} trailers out of order — expected Task -> Contract-Change -> Co-Authored-By."
    rc=1
  fi
done <<EOF
$commits
EOF

# Every failure above is fixed the same way: the commit is reworded, which rewrites it, so the branch is
# force-pushed. Said once, with the real base, after the list (#386).
if [ "$rc" -ne 0 ]; then
  echo "  -> Reword each commit listed above: \`git commit --amend\` for the last one, or \`git rebase -i ${BASE}\` (mark it 'reword') for an older one; then force-push the branch (\`git push --force-with-lease\`)."
fi

exit "$rc"
