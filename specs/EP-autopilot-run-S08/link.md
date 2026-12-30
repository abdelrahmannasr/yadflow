---
story: EP-autopilot-run-S08
epic: EP-autopilot-run
repo: engine
feature-id: EP-autopilot-run-S08
product-repo: ../../.yad/product
contract-lock: sha256:439c4b5a3c7d9ca2f8c04e76a905db21a029f132aefbc1ee5d2b8f5ca33638d0
speckit: not-used
spec-mode: light
generated: 2026-12-30
---

# Spec link — EP-autopilot-run-S08 (engine)

This spec implements story **EP-autopilot-run-S08** of the epic **EP-autopilot-run** for the **engine** repo.

- Story: `<product-repo>/epics/EP-autopilot-run/stories/EP-autopilot-run-S08.md`
- Contract: `<product-repo>/epics/EP-autopilot-run-contract/contract.md`, locked at the hash above, with no
  contract change (API: `run`, its answer fields, unit ids, the unit budget, the preflight rows, the refusal codes;
  Events: every run-log record the runner writes, and the counting rules; Data model: the actor block, the run
  marker and trailer, the clone's run lock file). The unit budget and the run's ceiling (spec, Owner decisions 3 and 19) wait for a change epic
  that re-locks this contract; this file then names the new hash.
- Architecture: `<product-repo>/epics/EP-autopilot-run-contract/architecture.md` (flow 2 and flow 3; AD1, AD2,
  AD8, AD15, AD17, AD18; the `run.mjs` and `units.mjs` modules).
- UI design: `<product-repo>/epics/EP-autopilot-run-ui-update/ui-design.md`, sections 2, 3, 4, 5, 6, 8 and 9.
- Test cases: `<product-repo>/epics/EP-autopilot-run-ui-update/test-cases.md`, TC-46 to TC-54.
