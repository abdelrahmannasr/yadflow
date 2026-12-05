# Spec — EP-reported-doctor-trunk-S02: doctor warns when the Product is far behind the latest release

Story: `EP-reported-doctor-trunk-S02` (epic `EP-reported-doctor-trunk`), engine repo. Issue: engine #734.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

`yad doctor` compares the Product's recorded yadflow version with the `yad` on this machine (`cli-version`). Nothing
compares either with the latest release, so a Product can fall many releases behind without a word.

## Requirements

- **R1.** `yad doctor` compares the Product's version (`.sdlc/cli-version.json`) with the latest release the update
  notice saved on this machine.
- **R2.** It warns (`version-behind`) when the Product is a whole major behind, or 5 or more minor versions behind in
  the same major, and names both versions.
- **R3.** The hint says to run `yad update --open-pr`, and first to install the latest `yad` when this machine's is
  behind too. A major gap adds: read the release notes.
- **R4.** Silent for a smaller gap, a current or newer Product, no saved release, or a saved value or stamp that is
  not a plain release.
- **R5.** No network call.
- **R6.** `docs/CLI.md` describes the check and the two limits.

## Clarifications

### Session 2026-12-05
- Q: Light spec? → A: yes

## Plan

`versionBehindCheck` in `cli/doctor.mjs`, after `cli-version`, with `cacheFile`, `readCache`, `parseVersion`,
`normalizeVersion` and `isNewer` from `cli/update-notice.mjs`.

## Tasks

<!-- yad:tasks -->
## T01 — warn when the Product is far behind the latest release
**Files:**
- `cli/doctor.mjs`
- `cli/test.mjs`
- `cli/test-migrate.mjs` (an empty update cache for its doctor runs)
- `docs/CLI.md`

**Done when:** R1–R6 hold.
<!-- /yad:tasks -->
