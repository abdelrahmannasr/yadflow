# Spec — EP-landing-site-S10: point the engine's links at yadflow.com

Story: `EP-landing-site-S10` (epic `EP-landing-site`), engine repo. The other half of the story (the
old-address redirects) is in the `yadflow-site` repo.

## Problem

The docs move from the engine's GitHub Pages site (`abdelrahmannasr.github.io/yadflow/`) to
yadflow.com. The engine's `package.json` `homepage` and its README still point to the old places.

## Requirements

Each value is quoted from the locked contract, section "Links (engine → yadflow.com, changed at launch)".

- R1. `package.json` `homepage` is `https://yadflow.com/`.
- R2. The README link to the guided tutorial is `https://yadflow.com/tutorial/`.
- R3. The README link to the terminology and workflow report is `https://yadflow.com/docs/`.
- R4. Nothing else changes. The GitHub repo "homepage" setting is the owner's step, not code.

## Out of scope

- Other old links in the engine (`TEAM-GUIDE.md`, `docs/YADFLOW-EXPLAINED.md`). The contract does not
  list them; after launch the old-address redirects send them to the same pages.
- `.github/workflows/yad-docs.yml` and the Pages custom domain (owner's steps).

## Clarifications

### Session 2026-11-29
- Q: Light spec — one `spec.md` holding the spec, the plan and the tasks? → A: yes. Two values in two
  files, no code path, no high-risk area (the engine keeps no risk map).
- Q: When does this merge? → A: not before launch (S10b, the DNS switch), because yadflow.com is not
  live yet. The PR stays a draft until then.

## Plan

Edit the `homepage` value in `package.json` and the two link targets in `README.md`. Check by reading
both files (TC-S10-04) and by the engine's own test and lint commands.

## Tasks

<!-- yad:tasks -->
## T01 — Point the homepage and the README links at yadflow.com
**Files:**
- package.json
- README.md
<!-- /yad:tasks -->
