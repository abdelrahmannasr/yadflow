---
story: EP-autopilot-run-S04
epic: EP-autopilot-run
repo: engine
feature-id: EP-autopilot-run-S04
product-repo: ../../.yad/product
contract-lock: sha256:439c4b5a3c7d9ca2f8c04e76a905db21a029f132aefbc1ee5d2b8f5ca33638d0
speckit: not-used
spec-mode: light
generated: 2026-12-26
---

# Spec link — EP-autopilot-run-S04 (engine)

This spec implements story **EP-autopilot-run-S04** of the epic **EP-autopilot-run** for the **engine** repo.

- Story: `<product-repo>/epics/EP-autopilot-run/stories/EP-autopilot-run-S04.md`
- Contract: `<product-repo>/epics/EP-autopilot-run-contract/contract.md`, locked at the hash above, with no
  contract change (Events: the `run-log.jsonl` record table; Data model: the `actor` block, the run marker and the
  `Autopilot-Run` trailer). The trailer's place and the `commit-message` gate's rule are the parent's rows, kept in
  force: `<product-repo>/epics/EP-autopilot-contract-update/contract.md` ("Markers on commits and PRs").
- Architecture: `<product-repo>/epics/EP-autopilot-run-contract/architecture.md` (AD1, AD2, AD16; the `record.mjs`,
  `actor.mjs`/`gate.mjs`, `commit.mjs` and `build.mjs` rows of "Changed").
- Test cases: `<product-repo>/epics/EP-autopilot-run-ui-update/test-cases.md`, TC-23 to TC-25, TC-25a and TC-25b.
