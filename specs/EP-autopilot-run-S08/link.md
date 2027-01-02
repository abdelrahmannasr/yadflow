---
story: EP-autopilot-run-S08
epic: EP-autopilot-run
repo: engine
feature-id: EP-autopilot-run-S08
product-repo: ../../.yad/product
contract-lock: sha256:4c769cd9ad757fe5ebaf7f1fbc0662499d19a8a35d5d71d68589b3c738743ee3
speckit: not-used
spec-mode: light
generated: 2027-01-02
---

# Spec link — EP-autopilot-run-S08 (engine)

This spec implements story **EP-autopilot-run-S08** of the epic **EP-autopilot-run** for the **engine** repo.

- Story: `<product-repo>/epics/EP-autopilot-run/stories/EP-autopilot-run-S08.md`
- Contract: `<product-repo>/epics/EP-autopilot-run-budgets/contract.md`, locked at the hash above, the current
  one for this thread (the change epic of Owner decisions 3 and 19), with no contract change (API: `run`, its
  answer fields, unit ids, the unit budget and its shares, the preflight rows, the refusal codes; Events: every
  run-log record the runner writes, the counting rules, and what W1, W2 and S6 measure against; Data model: the
  actor block, the run marker and trailer, the clone's run lock file, `plan.json`'s `budgets` and `workTimeMin`).
- Architecture: `<product-repo>/epics/EP-autopilot-run-budgets/architecture.md` (flow 2 and flow 3; AD1, AD2,
  AD8, AD15, AD17, AD18, AD23, AD24; the `run.mjs` and `units.mjs` modules).
- UI design: `<product-repo>/epics/EP-autopilot-run-budgets/ui-design.md`, sections 2, 3, 4, 5, 6, 8 and 9.
- Test cases: `<product-repo>/epics/EP-autopilot-run-budgets/test-cases.md`, TC-46 to TC-54, TC-107, TC-107a and
  TC-108.
