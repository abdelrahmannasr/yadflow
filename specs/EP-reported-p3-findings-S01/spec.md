# Spec — EP-reported-p3-findings-S01: a worktree for an epic that is not seeded yet (#748)

## Problem

`pickTargets` in `cli/worktree.mjs` refuses any epic whose `.sdlc/state.json` is not on the Product's main
checkout ("no epic … on the Product", `YAD-STATE-010`). On the analysis-first route the epic is seeded by the
analysis step, so it cannot be started in its own worktree: the worktree has to be made by hand with git.
`add` and `remove` share `pickTargets`, so relaxing only `add` would make a worktree `remove` then refuses.

## Requirements

- **R1.** `add` for a valid epic id with no state file makes the Product's worktree only, the same way as for a
  seeded epic. It says the epic is not seeded on the Product yet, to seed it in that worktree, and that the code
  repos' worktrees come once the epic names them. `--json` adds `seeded: false`.
- **R2.** `--all` for such an epic makes the Product's worktree only (no `repos:` is known yet), with the same words.
- **R3.** `--story`, or `--repo` naming a code repo, for such an epic is refused with `YAD-STATE-010`: the epic is
  not seeded yet, so seed it first. Nothing is made.
- **R4.** `remove` (and `list`) work for such an epic: `remove` finds its worktrees by their records, and says
  "no yad worktree for …" when there is none, as for a seeded epic.
- **R5.** An id that is not a valid epic id is refused as today. A seeded epic behaves as today.

## Tests (`cli/test-worktree.mjs`)

The refusal test changes: `add EP-nope` now makes the Product's worktree, says it is not seeded, and answers
`seeded: false`; `list` shows it; `remove EP-nope` removes it. `--all` makes the Product's only. `--story` and
`--repo api` are refused, making nothing. An invalid id is still refused.

<!-- yad:tasks -->
- [ ] T01: let `worktree add` and `remove` take an epic not seeded yet, Product only (`cli/worktree.mjs`, `cli/test-worktree.mjs`, `docs/CLI.md`)
<!-- /yad:tasks -->
