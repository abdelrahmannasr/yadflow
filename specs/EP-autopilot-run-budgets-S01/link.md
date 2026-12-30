---
story: EP-autopilot-run-budgets-S01
epic: EP-autopilot-run-budgets
repo: engine
feature-id: EP-autopilot-run-budgets-S01
product-repo: ../../.yad/product
contract-lock: sha256:4c769cd9ad757fe5ebaf7f1fbc0662499d19a8a35d5d71d68589b3c738743ee3
speckit: not-used
spec-mode: light
generated: 2026-12-30
---

# Spec link — EP-autopilot-run-budgets-S01 (engine)

This spec implements story **EP-autopilot-run-budgets-S01** of the change epic **EP-autopilot-run-budgets** for the
**engine** repo.

- Story: `<product-repo>/epics/EP-autopilot-run-budgets/stories/EP-autopilot-run-budgets-S01.md`
- Contract: `<product-repo>/epics/EP-autopilot-run-budgets/contract.md`, locked at the hash above, with no contract
  change. The story builds to these rows: API ("Unit budget", the `decision` preflight row, `choose`); Events (the
  `review` record, "Counting"); Data model (`plan.json`, "The timeline", `inputs.json`).
- Architecture: `<product-repo>/epics/EP-autopilot-run-budgets/architecture.md`, decisions AD21 to AD26 and the
  risk rows for `specSharePermille`, the `checks` run time and the task count.
- UI design: `<product-repo>/epics/EP-autopilot-run-budgets/ui-design.md`, section 0d (the report). Sections 3 to 10
  are the run's own lines, which EP-autopilot-run-S08 and S09 print.
- Test cases: `<product-repo>/epics/EP-autopilot-run-budgets/test-cases.md`, TC-95 to TC-106, and the copied cases
  marked "(this change)" that this story owns: TC-02, TC-04, TC-23, TC-30 and TC-32. TC-61 and TC-75 are also marked
  "(this change)", but they belong to S10 and S11 (see the spec's "Not in this story").
