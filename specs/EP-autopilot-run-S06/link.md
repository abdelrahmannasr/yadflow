---
story: EP-autopilot-run-S06
epic: EP-autopilot-run
repo: engine
feature-id: EP-autopilot-run-S06
product-repo: ../../.yad/product
contract-lock: sha256:439c4b5a3c7d9ca2f8c04e76a905db21a029f132aefbc1ee5d2b8f5ca33638d0
speckit: not-used
spec-mode: light
generated: 2026-12-26
---

# Spec link — EP-autopilot-run-S06 (engine)

This spec implements story **EP-autopilot-run-S06** of the epic **EP-autopilot-run** for the **engine** repo.

- Story: `<product-repo>/epics/EP-autopilot-run/stories/EP-autopilot-run-S06.md`
- Contract: `<product-repo>/epics/EP-autopilot-run-contract/contract.md`, locked at the hash above, with no
  contract change (API: "Preflight rows" and the refusal codes; Data model: the clone file
  `yad-autopilot-run.lock` and `decision.json`).
- Architecture: `<product-repo>/epics/EP-autopilot-run-contract/architecture.md` (AD4, AD8, AD13, AD18; the
  `integrity.mjs` module and `tested-versions.json`; the `preflight.mjs`, `lock.mjs` and `stops.mjs` rows of
  "Changed").
- UI design: `<product-repo>/epics/EP-autopilot-run-ui-update/ui-design.md`, section 1 (Preflight refused) and the
  `Run already going`, `Inside a run` and `Old plan or plan changed` rows of section 2.
- Test cases: `<product-repo>/epics/EP-autopilot-run-ui-update/test-cases.md`, TC-34 to TC-38, TC-38a and TC-38b.
