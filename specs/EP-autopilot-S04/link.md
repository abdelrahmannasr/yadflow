---
story: EP-autopilot-S04
epic: EP-autopilot
repo: engine
feature-id: EP-autopilot-S04
product-repo: ../../.yad/product
contract-lock: sha256:a419739d3ff54a77db2c36c71a7e7c25a47e58c9c1a5055d63369e47ef8a3c84
speckit: not-used
spec-mode: light
generated: 2026-12-15
---

# Spec link — EP-autopilot-S04 (engine)

This spec implements story **EP-autopilot-S04** of epic **EP-autopilot** for the **engine** repo.

- Story: `<product-repo>/epics/EP-autopilot/stories/EP-autopilot-S04.md`
- Contract: `<product-repo>/epics/EP-autopilot/contract.md`, locked at the hash above (API: the
  `yad auto calibrate` answer fields; Data model: `autopilot/calibration.json`, the machine file
  `~/.config/yadflow/usage-samples.jsonl`; the scenario's `limitShare`).
- Architecture: `<product-repo>/epics/EP-autopilot/architecture.md` (D2, D7, D9; the `calibrate.mjs`,
  `limits.mjs` and `cli/local-setup-steps.mjs` rows; flow 4, "Calibrate").
- Method: `<product-repo>/research/autopilot/calibrate.mjs` and `calibration.v1.json` (analysis §4).
- Test cases: `<product-repo>/epics/EP-autopilot/test-cases.md`, TC-23 to TC-28.
