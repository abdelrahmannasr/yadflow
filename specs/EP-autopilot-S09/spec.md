# Spec — EP-autopilot-S09: honest records (the `actor` block, the Autopilot trailer and PR marker)

## Problem

On Autopilot an agent closes steps, records Build work and merges PRs under the owner's login. Today every
record reads as a person's act, so the owner cannot tell an agent's work from their own. The contract adds
an optional `actor` block to the records, a commit trailer and a PR marker. This story makes the records
take the block, makes gate-sync copy it from a merged Autopilot PR, and makes `yad status` show it apart.

## Requirements

- **R1. One strict actor block.** `cli/auto/actor.mjs` `actorBlock(a)` returns the block in the
  contract's key order (`kind, track, run, role, assistant, assistantVersion, model, effort, session`), or
  `null`. All or nothing: a block is valid only when it is a plain object with exactly those nine keys,
  `kind` is `agent`, `track` is `autopilot`, `role` is one of `plan|build|review|merge`, `assistant` is one
  of `claude-code|codex`, and the other five are non-empty text of at most 200 characters with no control
  character. Anything else is `null`, never a part of a block.
- **R2. The records take it.** An optional `actor`, spread last and only when valid:
  - `closingRecord` (step closings, `closed`): an invalid block is dropped, as `capped` is.
  - The Build step close (`planStep`, and `buildStep` passes it through), the trust run (`trustEntry`,
    and `buildTrust` passes it through) and the ship record (`buildShip`, both paths): an invalid block is
    refused with the existing Build code, so an agent's record is never written as a person's by mistake.
  - No CLI flag sets it in v1 (the contract names none). The runner epic passes it to these functions.
- **R3. Today's bytes.** With no `actor`, every record and ledger file is written byte for byte as before
  S09. The test pins the bytes captured from the code before this story, for each record kind.
- **R4. The trailer.** `Autopilot-Run: <run-id>` after `Task` and `Contract-Change` and before
  `Co-Authored-By` passes the `commit-message` and `spec-link` gates as they are: `commit-message` checks the
  order of `Task`, `Contract-Change` and `Co-Authored-By` only, and `spec-link` reads `Task` by key. No gate
  in `checks/` changes. The tests run both gates in a temp git repo.
- **R5. gate-sync copies the actor.** When a review gate passes on a merged PR/MR (`yad gate ci … --merged`,
  the sweep, or a local `yad gate sync`), and the Product's settings say `"autopilot": true` (the lock's
  committed part, which CI can read), gate-sync reads the PR's labels and comments
  (`autopilotFacts`, injectable as `autopilot`). The `actor` is copied into the step's `closed` record only
  when the PR has the label `autopilot` and its marker comments
  `<!-- yad-autopilot: {"run": "<run-id>", "actor": {…}} -->` are valid: JSON with exactly `run` and
  `actor`, a valid block (R1) whose `run` equals the marker's `run`, and every marker on the PR the same.
  - **Who may write the marker.** A marker counts only from the PR's description (its author wrote it) or a
    comment by the PR's author or its merger. A marker by anyone else is left out with a warning and cannot
    cancel the counted ones. GitHub: `gh pr view --json labels,author,body,comments` (gh reads every comment
    itself). GitLab: the MR, then its notes oldest first (`sort=asc`), 100 a page, at most 20 pages: past
    2,000 notes only the newest are missed, never an early marker.
  - **A missed copy is repaired.** On a later run (the sweep), a step whose `closed` came from this merged
    PR and has no `actor` is asked again; a trusted marker adds the actor. It only ever adds one, and never
    changes an actor already recorded.
  - A read-only run (a local sync on a verified ledger, or the pre-merge run) asks the platform nothing.
  - A malformed marker, the label without a marker, a marker without the label, or a read of the labels
    and comments that fails: a warning, nothing copied, the exit code unchanged, the gate otherwise as today.
  - Neither label nor marker, or the flag off: handled exactly as today, with no output. With the flag off
    the platform is not asked, so a labelled and marked PR on such a Product is recorded as a person's act.
- **R6. `yad status`.** When any Shape step or Build lane step (`closed`, or an earlier close in `runs`)
  carries an `actor`, `yad status` adds a section `agent acts: <n> — the agent's own statement, made under
  the owner's login: an audit trail, not proof` and one line per act (budget 4), and `--json` adds
  `agentActs: { note, acts }`. Values are printed made safe. With no `actor` anywhere, the lines and the
  `--json` answer are unchanged (no empty key).
  - The actor's values are text the agent wrote and may hold HTML: the terminal view makes them safe, and
    any later HTML view (the report) must escape them.

## Open points for the owner

1. **TC-61's misordered case.** TC-61 says a commit with `Autopilot-Run` before `Task` "is refused by
   `commit-message` for the three it checks". The locked contract says the gate "checks the order of those
   three only" (`Task`, `Contract-Change`, `Co-Authored-By`), so `Autopilot-Run` before `Task` passes that
   gate, as `Ledger-Override` does today. This story follows the contract and changes no gate: the test pins
   that a misorder among the three is still refused with `Autopilot-Run` present, and that `Autopilot-Run`
   alone out of place passes. Checking its place too would be a gate change for every team and a contract
   change.
   **Settled (owner, 2026-12-16):** follow the contract. `Autopilot-Run` is accepted anywhere in the trailer
   block, and TC-61's wording is changed in the coming change epic.
2. **How a Build close gets its actor.** The contract names no flag, so none is added: `actor` is a
   function option of the Build writers, for the runner epic.
3. **gate-sync needs the Product flag.** The actor is copied only when `.sdlc/product.json` says
   `"autopilot": true` (the lock part CI can read; CI has no env or token part). This keeps classic
   Products from any new platform call, and narrows criterion 3 to Autopilot Products.
4. **The marker's checks.** A marker counts only when its `run` equals the actor's `run`, the block has
   exactly the nine keys, and each text value is at most 200 characters with no control character.
5. **Where the code lives.** The block, the marker and the PR reader are in `cli/auto/actor.mjs`, not
   `record.mjs` (the architecture table's row), so S08's run-log work in `record.mjs` is not touched.
6. **Status counts every epic.** `yad status` lists agent acts from finished epics too.
7. **Which closing gets the PR's actor.** The review step's `closed` record (the merge). The author step
   closed by the same merge (`review-passed`) keeps no actor.

<!-- yad:tasks -->
## T01 — the spec

**Files:** `specs/EP-autopilot-S09/spec.md`, `specs/EP-autopilot-S09/link.md`

**Done when:** the spec and its link are committed.

## T02 — the actor block and today's bytes

**Files:** `cli/auto/actor.mjs`, `cli/test-auto-actor.mjs`, `package.json`

**Done when:** R1 and R3 hold (the byte pins pass on the code before R2), and `cli/test-auto-actor.mjs`
runs in `npm test` and the coverage run.

## T03 — the records take the actor

**Files:** `cli/epic-state.mjs`, `cli/build.mjs`, `cli/test-auto-actor.mjs`

**Done when:** R2 holds (TC-58) and the byte pins still pass (TC-57).

## T04 — the trailer passes the gates

**Files:** `cli/test-auto-actor.mjs`

**Done when:** R4 holds in a temp git repo (TC-61).

## T05 — gate-sync copies the actor

**Files:** `cli/gate.mjs`, `cli/auto/actor.mjs`, `cli/test-auto-actor.mjs`

**Done when:** R5 holds (TC-59): valid, none, malformed, label only, flag off.

## T06 — status shows an agent's act

**Files:** `cli/status.mjs`, `cli/test-auto-actor.mjs`

**Done when:** R6 holds (TC-60), and the view with no actor is unchanged.
<!-- /yad:tasks -->
