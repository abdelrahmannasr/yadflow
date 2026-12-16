---
story: EP-autopilot-S08
epic: EP-autopilot
repo: engine
feature-id: EP-autopilot-S08
product-repo: ../../.yad/product
contract-lock: sha256:a419739d3ff54a77db2c36c71a7e7c25a47e58c9c1a5055d63369e47ef8a3c84
speckit: not-used
spec-mode: light
generated: 2026-12-16
---

# Spec link — EP-autopilot-S08 (engine)

This spec implements story **EP-autopilot-S08** of epic **EP-autopilot** for the **engine** repo.

- Story: `<product-repo>/epics/EP-autopilot/stories/EP-autopilot-S08.md`
- Contract: `<product-repo>/epics/EP-autopilot/contract.md`, locked at the hash above ("The rule ids are fixed";
  Events: the `run-log.jsonl` `warning`, `stop` and `notice` records and the notice rule; "The run marker";
  `YAD-AUTO-PREFLIGHT`; `status` `checks`).
- Architecture: `<product-repo>/epics/EP-autopilot/architecture.md` (the `stops.mjs`, `preflight.mjs`,
  `record.mjs`, `notify.mjs`, `agent-guard` and `hook` rows; flow 3; D3, D10).
- Analysis: `<product-repo>/epics/EP-autopilot/analysis.md`, Options §6 (each rule's trigger and detection).
- Test cases: `<product-repo>/epics/EP-autopilot/test-cases.md`, TC-48 to TC-56.
