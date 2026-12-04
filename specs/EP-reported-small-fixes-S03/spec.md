# Spec — EP-reported-small-fixes-S03: the command printed after a failed update PR/MR works

Story: `EP-reported-small-fixes-S03` (epic `EP-reported-small-fixes`), engine repo. Issue: engine #729.
This epic is on the chore route, so it defines no contract surface; this story touches none.

## Problem

When `yad update --open-pr` pushed its branch but could not open the PR/MR, it prints a command to open one by hand.
For GitLab that is `glab mr create … --fill --yes`, which fails too. For GitHub, `--fill` gives a description that the
`pr-template` check refuses. It then says to log in and run the update again. That never helps: the update branch now
exists, so every later run reads the update as already on review and opens nothing.

## Requirements

- **R1.** The printed command gives a title and a description, for both platforms, and never uses `--fill`.
- **R2.** The title is the automatic one. The description has the sections the `pr-template` check asks for, without the
  file list, which can be very long.
- **R3.** The command is one line. In a POSIX shell it passes the exact title and description, and works from a folder
  whose name holds a space or a single quote.
- **R4.** The hint says to log in first if that was the cause, then run the command. It does not say to run the update
  again.

## Clarifications

### Session 2026-12-04
- Q: Light spec? → A: yes

## Plan

`byHand` in `cli/update-commit.mjs` builds its arguments with `buildPrArgs`, as the automatic path does, and quotes each
one. The description's line breaks go through `printf '%b'`, so the command stays on one line. `buildUpdatePrBody` leaves
out the file list when it is given none (`items: null`). The test runs the printed command with a stand-in for `glab` and
`gh`.

## Tasks

<!-- yad:tasks -->
## T01 — print a command that opens the update PR/MR
**Files:**
- `cli/update-commit.mjs`
- `cli/test-guide.mjs`

**Done when:** R1–R4 hold, and the test fails on today's command.
<!-- /yad:tasks -->
