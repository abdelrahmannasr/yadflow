# Spec — EP-reported-debt-payment-S01: a plain PR can pay hotfix reconcile debt (#758)

## Problem

The Product's `pr-title` and `pr-template` gates (`artifact_changed`) count every path under `epics/` as a Shape
artifact, except three records. A PR that changes one must come from a `review/EP-*` branch. Marking a hotfix's
reconcile debt `paid` changes `epics/<epic>/.sdlc/reconcile-debt.json`, and a review branch would advance a Shape
step on merge, which an epic in Build no longer has. So the debt can be paid only by a direct push.

## Requirements

- **R1.** `debt_payment_only`, the same in both gates: true when every artifact path of the PR is an
  `epics/EP-<slug>/.sdlc/reconcile-debt.json`, and each only pays debt, compared with `origin/<base>`.
- **R2.** "Only pays debt": the same entries in the same order; a changed entry goes from `open` to `paid`, with
  `paidDate`, `paidBy`, at least one `evidence.artifacts` path and a non-empty `evidence.regressionTest`; no other
  field changes; at least one entry is paid.
- **R3.** `<base>` is `BASE_REF`, else `CI_MERGE_REQUEST_TARGET_BRANCH_NAME` (environment, not a flag: #426).
  No base name, no base copy, no copy in the PR, no `node`, or a file that is not a JSON list → not a payment.
- **R4.** A refused payment names the reason. A PR with any other artifact change keeps the old refusal, word for
  word. `review/EP-*` PRs are judged as before.
- **R5.** The copies in `checks/` and `skills/yad-pr-template/templates/checks/` stay byte-identical.
- **R6.** `docs/GATES.md`, `yad-reconcile` and `yad-change` say how to pay debt on a plain PR.

## Tests (`cli/test-checks.mjs`)

A git repo with `origin/main`: a valid payment passes both gates (GitHub and GitLab base names, and beside an
exempt record). Refused, with the reason: an entry added or removed, a paid entry reopened, no artifact path, no
regression test, no payer, another field changed, nothing paid, a file that does not parse, the file removed, a
new file, no base name, no `node`. With another artifact, the old message. A review PR as before. Fails today:
the valid payment is refused.

<!-- yad:tasks -->
- [ ] T01: let a plain Product PR change reconcile-debt.json only to pay debt (`pr-title.sh`, `pr-template.sh` and their `checks/` copies, `cli/test-checks.mjs`, `docs/GATES.md`, the yad-reconcile and yad-change skills)
<!-- /yad:tasks -->
