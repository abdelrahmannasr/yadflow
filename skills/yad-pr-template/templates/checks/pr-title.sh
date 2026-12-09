#!/usr/bin/env bash
# pr-title gate.
# The PR/MR TITLE must follow the convention for its repo kind:
#   --profile code (default) — a Conventional-Commits subject "<type>: <description>", no trailing
#     period (config.yaml build.pr_title_style: same_as_commit_subject; one task = one PR, the title is
#     the squash-merge subject). Keep <type> in sync with cli/manifest.mjs COMMIT_TYPES.
#   --profile product (old name: hub) — a Shape artifact-review title "review: <artifact> (EP-<slug>)", the shape
#     `yad gate open` creates (cli/gate.mjs) — BUT only for review/EP-* head branches. Every other
#     Product PR is a tooling/code change to the Product itself and follows the code convention; pass the
#     head ref via --head so the gate can tell the two apart (a tooling PR has no EP artifact to
#     review). With no --head, the Product profile stays strict (requires the review shape).
#     Branch name is not enough on its own: a non-review head that actually changes Shape
#     artifacts (epics/**) would otherwise slip past the review workflow with a plain code title.
#     Pass the PR's changed paths via --changed <file> (one path per line); when they touch epics/**
#     on a non-review head the gate FAILS — artifact changes must go through a review/EP-* PR.
#     Build the list with `git -c core.quotePath=false diff --no-renames --name-only`: without
#     --no-renames a rename lists only its new path, and the removed artifact is never seen.
# The title is passed as the (single) positional arg; CI injects it from the event payload
# (GitHub: github.event.pull_request.title; GitLab: $CI_MERGE_REQUEST_TITLE).
set -euo pipefail

PROFILE=code
HEADREF=""
CHANGED=""
ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --profile) PROFILE="${2:-code}"; shift 2 ;;
    --profile=*) PROFILE="${1#*=}"; shift ;;
    --head) HEADREF="${2:-}"; shift 2 ;;
    --head=*) HEADREF="${1#*=}"; shift ;;
    --changed) CHANGED="${2:-}"; shift 2 ;;
    --changed=*) CHANGED="${1#*=}"; shift ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
case "$PROFILE" in code|hub|product) ;; *) echo "FAIL [pr-title]: unknown --profile '$PROFILE' (code|product, or hub, the old name for product)."; exit 1 ;; esac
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


# True when the PR changes a Shape artifact (anything under epics/** — or foundation/**, the Product level, E75). Reads the --changed list
# of paths CI computed from the PR diff; with no list (direct caller / test) it reports false.
# Three records are not artifacts: a step owner file (`yad assign`, E47), an epic's issue-links file (`yad issues
# link`, E170) and the Foundation's roadmap-items file (`yad foundation publish`, E174) (#512). All are reviewed
# by nobody (an assignment is advice; the other two name where a tracker item is, and sit outside any fingerprint),
# and a review/EP-* PR would advance a step on merge. So a PR of these files alone is not an artifact change.
# Each is matched only where yad writes it: `yad issues link` refuses the Foundation, so foundation/ has no
# issue-links file, and roadmap-items lives in foundation/.sdlc/ only.
# No `-q` on the second grep: under pipefail an early exit would SIGPIPE the first and read as "no artifact".
# `"?`: git still C-quotes a path holding `"`, `\`, a tab or a newline, even with core.quotePath=false. Such a
# line counts as an artifact, and neither exemption matches it — so it fails closed.
# `LC_ALL=C grep -a` on both: with quotePath off a path's high bytes arrive raw, and GNU grep under a UTF-8
# locale drops a line that is not valid UTF-8 from its output — the pipe would then read as "no artifact".
# `artifact_paths` prints those paths, one per line (the debt-payment rule below reads them too, #758): the same
# two greps, written once.
artifact_paths() { if [ -n "$CHANGED" ] && [ -f "$CHANGED" ]; then LC_ALL=C grep -aE '^"?(epics|foundation)/' "$CHANGED" | LC_ALL=C grep -avE '^(epics/EP-[^/]+|foundation)/\.sdlc/owners/[^/]+\.json$|^epics/EP-[^/]+/\.sdlc/issue-links\.json$|^foundation/\.sdlc/roadmap-items\.json$'; fi; }
artifact_changed() { local a; a="$(artifact_paths)" || true; [ -n "$a" ]; }

# A plain PR may pay hotfix reconcile debt (#758): an epic's reconcile-debt.json, alone among the artifact
# paths, changed only to mark open entries paid. A review/EP-* PR would advance a Shape step on merge, and an
# epic in Build has none left, so without this the debt could be paid only by a push to the default branch.
# Each such file is compared with its copy on origin/<base>, where <base> is what CI sets (BASE_REF on GitHub,
# CI_MERGE_REQUEST_TARGET_BRANCH_NAME on GitLab): an environment variable, not a flag, as the base branch's copy
# of this script runs with the PR's call (#426). The same entries in the same order; a changed entry goes from
# open to paid with paidDate, paidBy, at least one evidence.artifacts path and an evidence.regressionTest; no
# other field changes. Both copies must be plain files (a link's blob is its target's name, and the checkout would
# hold a link the debt gate skips), the new copy must be written as yad writes it (two-space JSON and a newline:
# reconcile-debt-check reads the text, so an escaped or split `"status": "open"` would hide open debt from it),
# and each evidence.artifacts path must be a file under epics/ or foundation/ in this PR's tree. Anything that
# cannot be read (no base name, no base copy, no node, not JSON) is not a payment, so the PR is refused as before. DEBT_WHY holds the reason, for the refusal; empty when the PR
# changes an artifact other than a debt file, which keeps the old refusal word for word.
DEBT_WHY=""
debt_payment_only() {
  local arts f base dir b h e why mode p side
  arts="$(artifact_paths)" || true
  [ -n "$arts" ] || return 1
  # A here-string, not a pipe: under pipefail an early `grep -q` exit could fail the writer and read as no match.
  if LC_ALL=C grep -avqE '^epics/EP-[a-z0-9-]+/\.sdlc/reconcile-debt\.json$' <<< "$arts"; then return 1; fi
  base="${BASE_REF:-${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-}}"
  if [ -z "$base" ]; then DEBT_WHY="no base branch is named (BASE_REF or CI_MERGE_REQUEST_TARGET_BRANCH_NAME), so the base copy cannot be read"; return 1; fi
  if ! command -v node >/dev/null 2>&1; then DEBT_WHY="node is not on this runner, so the change cannot be compared with the base copy"; return 1; fi
  dir="$(mktemp -d)"
  while IFS= read -r f; do
    b="$dir/base.json"; h="$dir/head.json"; e="$dir/evidence"; rm -f "$e"
    for side in "origin/${base}" HEAD; do
      mode="$(git ls-tree "$side" -- "$f" 2>/dev/null | cut -c1-6)"
      case "$mode" in 100644|100755|"") ;; *) DEBT_WHY="${f} is not a plain file on ${side} (git mode ${mode})"; break 2 ;; esac
    done
    if ! git show "origin/${base}:${f}" > "$b" 2>/dev/null; then DEBT_WHY="there is no copy of ${f} on origin/${base} to compare with"; break; fi
    if ! git show "HEAD:${f}" > "$h" 2>/dev/null; then DEBT_WHY="there is no copy of ${f} in this PR (it was removed)"; break; fi
    why="$(node -e '
      const fs = require("fs");
      const say = (s) => { process.stdout.write(s); process.exit(0); };
      let b, h;
      const headBytes = fs.readFileSync(process.argv[2]);
      const headText = headBytes.toString("utf8");
      try { b = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); h = JSON.parse(headText); } catch { say("it cannot be read as a list of debt entries"); }
      const obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
      if (!Array.isArray(b) || !Array.isArray(h)) say("it cannot be read as a list of debt entries");
      if (b.length !== h.length) say("an entry was added or removed");
      if (!headBytes.equals(Buffer.from(JSON.stringify(h, null, 2) + "\n", "utf8"))) say("it is not written as yad writes it (JSON with a two-space indent and a final newline), which the debt gate needs to read it");
      const shown = (k) => JSON.stringify(String(k)).replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");
      const evidence = [];
      const PAY = new Set(["status", "paidDate", "paidBy", "evidence"]);
      const text = (v) => typeof v === "string" && v.trim() !== "";
      let paid = 0;
      for (let i = 0; i < b.length; i++) {
        const x = b[i], y = h[i], n = `entry ${i + 1}`;
        if (!obj(x) || !obj(y)) say(`${n} is not an object`);
        for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
          const own = (o) => Object.prototype.hasOwnProperty.call(o, k);
          if (!PAY.has(k) && (own(x) !== own(y) || JSON.stringify(x[k]) !== JSON.stringify(y[k]))) say(`${n}: ${shown(k)} changed`);
        }
        if (JSON.stringify(x) === JSON.stringify(y)) continue;
        if (x.status !== "open" || y.status !== "paid") say(`${n}: only an open entry can change, and only to paid`);
        if (!text(y.paidDate)) say(`${n}: a paid entry needs paidDate`);
        if (!text(y.paidBy)) say(`${n}: a paid entry needs paidBy`);
        if (!obj(y.evidence) || !Array.isArray(y.evidence.artifacts) || !y.evidence.artifacts.some(text)) say(`${n}: a paid entry needs at least one path in evidence.artifacts`);
        if (!text(y.evidence.regressionTest)) say(`${n}: a paid entry needs evidence.regressionTest`);
        for (const a of y.evidence.artifacts) {
          if (typeof a !== "string" || !/^(epics|foundation)\/[^\u0000-\u001f\u007f]+$/.test(a) || a.split("/").includes("..")) say(`${n}: evidence.artifacts holds ${shown(a)}, which is not a path under epics/ or foundation/`);
          evidence.push(a);
        }
        paid++;
      }
      if (!paid) say("it pays no debt");
      fs.writeFileSync(process.argv[3], evidence.map((a) => a + "\n").join(""));
    ' "$b" "$h" "$e" 2>/dev/null)" || why="it could not be compared with the base copy"
    if [ -z "$why" ] && [ ! -f "$e" ]; then why="it could not be compared with the base copy"; fi
    if [ -z "$why" ]; then
      while IFS= read -r p; do
        [ -n "$p" ] || continue
        if [ "$(git cat-file -t "HEAD:${p}" 2>/dev/null)" != blob ]; then why="evidence.artifacts names ${p}, which is not a file in this PR's tree"; break; fi
      done < "$e"
    fi
    if [ -n "$why" ]; then DEBT_WHY="${f}: ${why}"; break; fi
  done <<< "$arts"
  rm -rf "$dir"
  [ -z "$DEBT_WHY" ]
}

TITLE="${ARGS[0]:-}"
if [ -z "$TITLE" ]; then
  echo "FAIL [pr-title]: empty title — pass the PR/MR title as the argument."
  exit 1
fi

# A GitLab draft MR carries its draft mark IN the title: `Draft:`, `[Draft]` or `(Draft)`, any case (GitLab
# 14 and later; the older `WIP:` is not one) (#451). Marking the MR ready removes it but starts no pipeline,
# so the draft-time result is the one that stands at merge: the mark is stripped before the title is judged.
# A repeat is stripped too — a title that still starts with a mark is still a draft, and cannot merge. Only in GitLab CI (GITLAB_CI=true on every job) — a GitHub draft is a
# flag, so there a `Draft:` title would be the squash subject and still fails. An environment variable, not a
# flag: the gate runs the base branch's copy of this script with the PR's call (#426), and an older copy
# would read an unknown flag as the title.
DRAFT=""
if [ "${GITLAB_CI:-}" = true ]; then
  while :; do
    # Matched by pattern, not lower-cased with `tr`: no process, and no locale (BSD tr stops on a byte that
    # is not valid UTF-8, which under `set -e` would end the job with no FAIL line).
    case "$TITLE" in
      '['[Dd][Rr][Aa][Ff][Tt]']'* | '('[Dd][Rr][Aa][Ff][Tt]')'*) n=7 ;;
      [Dd][Rr][Aa][Ff][Tt]':'*) n=6 ;;
      *) break ;;
    esac
    DRAFT="${DRAFT}${TITLE:0:n}"
    TITLE="${TITLE:n}"
    TITLE="${TITLE#"${TITLE%%[![:space:]]*}"}"
  done
fi
DRAFT_NOTE=""
if [ -n "$DRAFT" ]; then
  if [ -z "$TITLE" ]; then
    echo "FAIL [pr-title]: the title is only the GitLab draft marker '${DRAFT}' — write the title after it."
    exit 1
  fi
  echo "note [pr-title]: the GitLab draft marker '${DRAFT}' is not part of the title that is checked."
  DRAFT_NOTE=", GitLab draft marker ignored"
fi

TYPES='feat|fix|docs|refactor|test|perf|build|ci|chore|revert'

# Conventional-Commits subject (optional scope + breaking `!`), no trailing period. Used by the code
# profile and by Product tooling PRs (any head branch that is not review/EP-*).
check_code_title() {
  if ! printf '%s' "$TITLE" | grep -qE "^(${TYPES})(\([a-z0-9._-]+\))?!?: .+"; then
    echo "FAIL [pr-title]: '${TITLE}' is not '<type>(<scope>)?!?: <description>' (type one of: ${TYPES//|/, })."
    exit 1
  fi
  if printf '%s' "$TITLE" | grep -qE '\.$'; then
    echo "FAIL [pr-title]: '${TITLE}' must not end with a period."
    exit 1
  fi
  echo "PASS [pr-title]: '${TITLE}' (profile: ${PROFILE}, tooling/code${DRAFT_NOTE})"
  exit 0
}

if [ "$PROFILE" = product ]; then
  # review/EP-* head branch (or unknown head ref) => Shape artifact-review PR: 'review: <artifact> (EP-<slug>)'.
  case "$HEADREF" in
    review/EP-*|"")
      if printf '%s' "$TITLE" | grep -qE '^review: .+ \(EP-[a-z0-9-]+\)$'; then
        echo "PASS [pr-title]: '${TITLE}' (profile: product, artifact-review${DRAFT_NOTE})"
        exit 0
      fi
      echo "FAIL [pr-title]: '${TITLE}' is not a Product review title 'review: <artifact> (EP-<slug>)'."
      exit 1
      ;;
    *)
      # Any other Product PR is a tooling/code change to the Product itself — UNLESS it changes Shape
      # artifacts (epics/**), which must go through a review/EP-* PR. Without this guard a non-review
      # head could carry an artifact change past the Shape review with only a code title.
      if artifact_changed && ! debt_payment_only; then
        if [ -n "$DEBT_WHY" ]; then echo "FAIL [pr-title]: head '${HEADREF}': reconcile-debt.json may change on a plain PR only to pay debt (open entries marked paid, with their evidence), and ${DEBT_WHY} — fix the file, or move the change to a review/<epic>/<artifact> branch."; exit 1; fi
        echo "FAIL [pr-title]: head '${HEADREF}' changes Shape artifacts (epics/** or foundation/**) but is not a review/EP-* branch — move those changes to a review/<epic>/<artifact> branch, like review/EP-<slug>/architecture (review/EP-foundation/foundation for foundation/), and run yad open-pr from it, which pushes the branch and opens the review PR; or drop them from this PR."
        exit 1
      fi
      # tooling only — fall through to the code convention.
      ;;
  esac
fi

check_code_title
