// EP-autopilot-run-S08 T04 (R10; TC-53 and TC-108, the text): the run's terminal lines and its --json answer.
// The expected lines are the ui-design's examples (EP-autopilot-run-budgets, sections 2 to 6 and 8), copied here
// word for word. Pure: no file, no clock, no environment is touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripAnsi } from '../lib.mjs';
import {
  startLines, unitStartLine, unitEndLine, progressLine, warningLine, stopLines, endLines, choiceLines,
  refusal, refusalLines, runAnswer, WIDTH, CHOICE_COLUMN, RESUME_LATER, NEXT_IDS,
} from '../auto/run-text.mjs';
import { usageRules } from '../auto/stops.mjs';

// No colour: every painter gives its text back. With colour: each wraps in its ANSI code, as `c` does on a terminal.
const NONE = { paint: Object.fromEntries(['bold', 'dim', 'green', 'yellow', 'red', 'cyan'].map((k) => [k, (s) => s])) };
const CODES = { bold: 1, dim: 2, green: 32, yellow: 33, red: 31, cyan: 36 };
const ANSI = { paint: Object.fromEntries(Object.entries(CODES).map(([k, n]) => [k, (s) => `\x1b[${n}m${s}\x1b[0m`])) };
const cols = (s) => [...stripAnsi(s)].length;

const GOAL = 'G-engine-open-15';
const RUN = 'R-20261221-a3f9';
const U = (step, story = 'EP-engine-fixes-S01') => `${story}/engine/${step}`;

// The design's lines that pass 100 columns as written (reported as a design-versus-spec mismatch), pinned to width.
const OVER = new Map([
  ['  plan 3fa1c2e4b0d9 · ceiling $8.40 and 12 h 40 min of agent work (2× the plan) · merges: off, you merge each PR', 112],
  ['  plan 3fa1c2e4b0d9 · ceiling $8.40 and 12 h 40 min of agent work (2× the plan) · merges: on (the runner merges task PRs)', 121],
  ['  ! W2 time at the plan · agent work 6 h 25 min of 6 h 20 min planned · the run goes on; it stops at 12 h 40 min', 112],
]);
function widthOk(lines) {
  for (const l of lines) {
    const plain = stripAnsi(l);
    if (OVER.has(plain)) assert.equal(cols(l), OVER.get(plain), plain);
    else assert.ok(cols(l) <= WIDTH, `${cols(l)} columns: ${plain}`);
  }
}
// The same words with and without colour, and the width rule.
function both(fn, expected) {
  const bare = fn(NONE), coloured = fn(ANSI);
  assert.deepEqual(bare, expected);
  const list = Array.isArray(coloured) ? coloured : [coloured];
  assert.deepEqual(list.map(stripAnsi), Array.isArray(expected) ? expected : [expected]);
  widthOk(list);
  return list;
}
const has = (line, code, text) => assert.ok(line.includes(`\x1b[${CODES[code]}m${text}\x1b[0m`), `${text} is ${code} in: ${JSON.stringify(line)}`);

const START = { runId: RUN, goalId: GOAL, planSha: '3fa1c2e4b0d9aa11bb22', ceiling: { costMicroUsd: 8_400_000, timeMin: 760 }, notReady: [{ id: 'EP-engine-docs', why: 'still in Shape' }] };

test('S08 T04: section 3, the start, with the ceiling in agent work', () => {
  const out = both((o) => startLines(START, o), [
    `✓ Autopilot run ${RUN} started for ${GOAL} · Build mode · 1 lane at a time`,
    '  plan 3fa1c2e4b0d9 · ceiling $8.40 and 12 h 40 min of agent work (2× the plan) · merges: off, you merge each PR',
    '  not ready, waiting: EP-engine-docs (still in Shape)',
    '  stop it any time: yad auto stop',
  ]);
  has(out[0], 'green', '✓');
  // --merge, every epic ready, and an epic given by id only.
  assert.equal(startLines({ ...START, merge: true, notReady: [] }, NONE)[1],
    '  plan 3fa1c2e4b0d9 · ceiling $8.40 and 12 h 40 min of agent work (2× the plan) · merges: on (the runner merges task PRs)');
  assert.equal(startLines({ ...START, notReady: [] }, NONE).length, 3);
  assert.equal(startLines({ ...START, notReady: ['EP-a', 'EP-b'] }, NONE)[2], '  not ready, waiting: EP-a, EP-b');
  // A reason from a file cannot put a control character on the terminal.
  assert.equal(startLines({ ...START, notReady: [{ id: 'EP-x', why: 'a\x1b[2Jb' }] }, NONE)[2].includes('\x1b'), false);
});

test('S08 T04: section 4, the unit lines, word for word', () => {
  both((o) => unitStartLine({ unit: U('spec'), limit: { costMicroUsd: 400_000, timeMin: 25 }, assistantVersion: '2.1.353' }, o),
    '  → EP-engine-fixes-S01/engine/spec · writer (Claude Code 2.1.353) · limit $0.40, 25 min');
  both((o) => unitEndLine({ unit: U('spec'), elapsedMin: 11, usage: { costMicroUsd: 210_000, read: true }, files: 3 }, o),
    '  ✓ EP-engine-fixes-S01/engine/spec · 11 min · $0.21 · 3 files');
  assert.equal(unitStartLine({ unit: U('implement'), limit: { costMicroUsd: 900_000, timeMin: 50 } }),
    '  → EP-engine-fixes-S01/engine/implement · writer · limit $0.90, 50 min');
  assert.equal(unitStartLine({ unit: U('checks'), limit: { timeMin: 20 } }), '  → EP-engine-fixes-S01/engine/checks · yad run checks · limit 20 min');
  const failed = both((o) => unitEndLine({ unit: U('checks'), result: 'error', halted: true, haltNo: 1, gates: ['test'] }, o),
    '  ! EP-engine-fixes-S01/engine/checks · test failed · halted (1 of 2 in this lane)');
  has(failed[0], 'yellow', '!');
  const pr = both((o) => unitEndLine({ unit: U('pr'), pr: 842, sha: '7c1e0b2f00d1' }, o), '  ✓ EP-engine-fixes-S01/engine/pr · PR #842 opened · head 7c1e0b2');
  has(pr[0], 'green', '✓');
  assert.equal(unitStartLine({ unit: U('pr') }), null);
});

test('S08 T04: section 4, the forms of the notes under the example', () => {
  assert.equal(unitEndLine({ unit: U('spec'), elapsedMin: 25, usage: { costMicroUsd: 400_000, read: false }, files: 2 }, NONE),
    '  ✓ EP-engine-fixes-S01/engine/spec · 25 min · cost unreadable, counted as $0.40 (the full budget) · 2 files');
  assert.equal(unitEndLine({ unit: U('implement'), elapsedMin: 30, usage: { costMicroUsd: 500_000, read: true }, files: 1, denied: 2 }, NONE),
    '  ✓ EP-engine-fixes-S01/engine/implement · 30 min · $0.50 · 1 file · 2 tool calls refused');
  // R30: no change is a halt, with the refused calls.
  assert.equal(unitEndLine({ unit: U('implement'), elapsedMin: 4, usage: { costMicroUsd: 60_000, read: true }, files: 0, denied: 1, halted: true, haltNo: 1 }, NONE),
    '  ! EP-engine-fixes-S01/engine/implement · 4 min · $0.06 · no change · 1 tool call refused · halted (1 of 2 in this lane)');
  // TC-108: a checks run past its limit.
  const late = both((o) => unitEndLine({ unit: U('checks'), result: 'timeout', halted: true, haltNo: 1, limitMin: 20, elapsedMin: 20 }, o),
    '  ! EP-engine-fixes-S01/engine/checks · timed out at 20 min · halted (1 of 2 in this lane)');
  has(late[0], 'yellow', '!');
  assert.equal(unitEndLine({ unit: U('checks'), elapsedMin: 3 }, NONE), '  ✓ EP-engine-fixes-S01/engine/checks · 3 min · checks passed');
  // A session's own halts (R25, R29, R32).
  assert.equal(unitEndLine({ unit: U('implement'), result: 'timeout', halted: true, haltNo: 2, limitMin: 350, elapsedMin: 350, usage: { costMicroUsd: 1_000_000, read: true }, files: 0 }, NONE),
    '  ! EP-engine-fixes-S01/engine/implement · 5 h 50 min · $1.00 · no change · timed out at 5 h 50 min · halted (2 of 2 in this lane)');
  assert.equal(unitEndLine({ unit: U('tasks'), halted: true, haltNo: 1, why: 'no task after T01', elapsedMin: 7, usage: { costMicroUsd: 100_000, read: true }, files: 1 }, NONE),
    '  ! EP-engine-fixes-S01/engine/tasks · 7 min · $0.10 · 1 file · no task after T01 · halted (1 of 2 in this lane)');
  assert.equal(unitEndLine({ unit: U('implement'), result: 'max-budget', halted: true, haltNo: 1, elapsedMin: 9, usage: { costMicroUsd: 900_000, read: true } }, NONE),
    '  ! EP-engine-fixes-S01/engine/implement · 9 min · $0.90 · cost limit reached · halted (1 of 2 in this lane)');
  const cut = unitEndLine({ unit: U('implement'), result: 'stopped', elapsedMin: 2, usage: { costMicroUsd: 10_000, read: true } }, ANSI);
  assert.equal(stripAnsi(cut), '  ✗ EP-engine-fixes-S01/engine/implement · 2 min · $0.01 · stopped');
  has(cut, 'red', '✗');
  // Money is rounded half up from µ$ (notify's `dollars` rounds down).
  assert.equal(unitEndLine({ unit: U('spec'), elapsedMin: 11, usage: { costMicroUsd: 205_000, read: true }, files: 3 }, NONE),
    '  ✓ EP-engine-fixes-S01/engine/spec · 11 min · $0.21 · 3 files');
  // The five-minute line is dim.
  const five = progressLine({ unit: U('implement'), minutes: 15 }, ANSI);
  assert.equal(five, `\x1b[2m  … ${U('implement')} · 15 min so far\x1b[0m`);
  assert.equal(progressLine({ unit: U('implement'), minutes: 65 }, NONE), `  … ${U('implement')} · 1 h 05 min so far`);
});

test('S08 T04: section 5, the warnings, W2 in agent work (TC-108)', () => {
  const w1 = both((o) => warningLine({ rule: 'W1', measured: 4_250_000, planned: 4_200_000, ceiling: 8_400_000 }, o),
    '  ! W1 cost at the plan · $4.25 of $4.20 planned · the run goes on; it stops at $8.40');
  has(w1[0], 'yellow', '!');
  both((o) => warningLine({ rule: 'W2', measured: 385, planned: 380, ceiling: 760 }, o),
    '  ! W2 time at the plan · agent work 6 h 25 min of 6 h 20 min planned · the run goes on; it stops at 12 h 40 min');
  assert.equal(warningLine({ rule: 'W3', measured: 815 }, NONE), '  ! W3 plan window at 80% · window 81% used · the run goes on');
});

const STOP = { stopId: 'stop-2', rule: 'S12', unit: U('implement', 'EP-engine-fixes-S02'), runId: RUN, goalId: GOAL,
  trigger: '2 test cases removed in cli/test-issues.mjs', held: 3, costSoFar: 3_100_000, timeSoFar: 125 };

test('S08 T04: section 6, the stop and its choices, with the dim resume line (Owner decision 20)', () => {
  const out = both((o) => stopLines(STOP, o), [
    '✗ Autopilot stopped (stop-2): S12 tests weakened',
    '  unit: EP-engine-fixes-S02/engine/implement · run R-20261221-a3f9',
    '  what: 2 test cases removed in cli/test-issues.mjs',
    '  so far: $3.10 · agent work 2 h 05 min',
    '  your choices:',
    '    yad auto resume G-engine-open-15                    go on from this unit',
    '    yad auto resume G-engine-open-15 --skip EP-engine-fixes-S02/engine/implement',
    '                                                        skip it; 3 units that need it are held',
    '    yad auto resume G-engine-open-15 --end              end the run here',
    RESUME_LATER,
  ]);
  has(out[0], 'red', '✗');
  assert.equal(out.at(-1), `\x1b[2m${RESUME_LATER}\x1b[0m`);
  assert.equal(RESUME_LATER, '  (yad auto resume comes with the next Autopilot release)');
  // After S09 ships resume, the dim line goes.
  assert.equal(stopLines(STOP, { ...NONE, resumeReady: true }).includes(RESUME_LATER), false);
  assert.equal(stopLines({ ...STOP, held: 1 }, NONE)[7].trim(), 'skip it; 1 unit that needs it is held');
  assert.equal(stopLines({ ...STOP, held: 0 }, NONE)[7].trim(), 'skip it; no unit needs it');
});

test('S08 T04: section 6, the S6, S8 and S11 forms (TC-108: what and so far in agent work)', () => {
  const s6 = { ...STOP, stopId: 'stop-3', rule: 'S6', trigger: 'time at 2× the plan', measured: { costMicroUsd: 7_000_000, timeMin: 761 }, ceiling: { costMicroUsd: 8_400_000, timeMin: 760 }, timeSoFar: 761, costSoFar: 7_000_000 };
  const out = both((o) => stopLines(s6, o), [
    '✗ Autopilot stopped (stop-3): S6 hard ceiling',
    '  unit: EP-engine-fixes-S02/engine/implement · run R-20261221-a3f9',
    '  what: time at 2× the plan · agent work 12 h 41 min, ceiling 12 h 40 min',
    '  so far: $7.00 · agent work 12 h 41 min',
    '  your choices:',
    '    yad auto resume G-engine-open-15 --ceiling-cost <µ$> --ceiling-time <min>',
    `${' '.repeat(48)}set a new ceiling (agent work, in minutes) and go on`,
    '    yad auto resume G-engine-open-15 --skip EP-engine-fixes-S02/engine/implement',
    '                                                        skip it; 3 units that need it are held',
    '    yad auto resume G-engine-open-15 --end              end the run here',
    RESUME_LATER,
  ]);
  assert.equal(out.length, 11);
  const what = (extra) => stopLines({ ...s6, ...extra }, NONE)[2];
  assert.equal(what({ trigger: 'cost at 2× the plan', measured: { costMicroUsd: 8_410_000, timeMin: 10 } }), '  what: cost at 2× the plan · $8.41, ceiling $8.40');
  assert.equal(what({ trigger: 'time at the new ceiling', ceiling: { costMicroUsd: 9_000_000, timeMin: 900 }, measured: { timeMin: 900 } }),
    '  what: time at the new ceiling · agent work 15 h 00 min, ceiling 15 h 00 min');
  assert.equal(what({ rule: 'S11', trigger: 'forecast time at 2× the plan' }), '  what: a firmer plan finishes at 2× the chosen plan');
  assert.equal(what({ rule: 'S8', reason: 'usage-unreadable', fromPlan: true, trigger: 'the plan has no budget' }), '  what: the plan has no usable budget for this unit; run yad auto plan again');
  assert.equal(what({ rule: 'S8', reason: 'usage-unreadable', trigger: 'usage cannot be read: a step' }), '  what: usage cannot be read: a step');
  assert.equal(what({ rule: 'S8', reason: 'reviewer-unavailable', trigger: null }), '  what: Codex did not answer (its limit, or no reply); code reviews wait for Codex');
  assert.equal(what({ rule: 'S8', reason: 'head-moved', trigger: null }), '  what: the worktree HEAD moved during the session');
  assert.equal(what({ rule: 'S4', trigger: 'gh secret … [masked]' }), '  what: gh secret … [masked]');
  // Totals that could not be read stay "not available", never a sum that is too low.
  assert.equal(stopLines({ ...STOP, costSoFar: 'not available', timeSoFar: 'not available' }, NONE)[3], '  so far: not available · agent work not available');
});

test('S08 T04: a choice line: the meaning at column 56, or on the next line for a long command', () => {
  assert.equal(CHOICE_COLUMN, 56);
  const [one] = choiceLines('yad auto resume G-a', 'go on from this unit');
  assert.equal(one.indexOf('go on'), 56);
  // A command that leaves fewer than two spaces before the column moves its meaning down.
  const long = choiceLines(`yad auto resume ${'G-' + 'a'.repeat(48)}`, 'go on from this unit');
  assert.equal(long.length, 2);
  assert.equal(long[1], `${' '.repeat(56)}go on from this unit`);
  assert.equal(choiceLines(`yad auto resume ${'G-' + 'a'.repeat(32)}`, 'x').length, 1);
  // A meaning that would pass 100 columns at column 56 starts further left, and ends at column 100.
  const wide = choiceLines(`yad auto resume ${'G-' + 'a'.repeat(48)}`, 'm'.repeat(50));
  assert.equal(cols(wide[1]), WIDTH);
});

const END = { state: 'finished', runId: RUN, goalId: GOAL, units: { total: 18, done: 14, skipped: 1, held: 3 },
  held: [{ unit: U('spec', 'EP-engine-fixes-S03'), because: U('implement', 'EP-engine-fixes-S02') }, { unit: U('tasks', 'EP-engine-fixes-S03'), because: U('implement', 'EP-engine-fixes-S02') }, { unit: U('implement', 'EP-engine-fixes-S03'), because: U('implement', 'EP-engine-fixes-S02') }],
  costSoFar: 5_800_000, timeSoFar: 250, planned: { costMicroUsd: 4_200_000, timeMin: 380 }, prs: [842, 845, 847],
  next: ['review-prs', 'checkpoint-push', 'records-pr', 'release'] };

test('S08 T04: section 8, the end of the run, in agent work (TC-53, TC-108)', () => {
  const out = both((o) => endLines(END, o), [
    '✓ Autopilot run R-20261221-a3f9 finished for G-engine-open-15',
    '  units: 14 done · 1 skipped · 3 held (they needed EP-engine-fixes-S02/engine/implement)',
    '  cost $5.80 of $4.20 planned · agent work 4 h 10 min of 6 h 20 min planned',
    '  PRs to review and merge (yours): #842, #845, #847',
    '  your next steps:',
    '    1. review and merge the PRs above',
    '    2. yad checkpoint --push            push the Build records',
    '    3. open a Product PR for autopilot/G-engine-open-15/',
    '    4. release, when you are ready (always yours)',
  ]);
  has(out[0], 'green', '✓');
  // TC-46's shape: nothing skipped or held, no PR, so no review step.
  const quiet = endLines({ ...END, units: { done: 10, skipped: 0, held: 0 }, held: [], prs: [], next: ['checkpoint-push', 'records-pr', 'release'] }, NONE);
  assert.equal(quiet[1], '  units: 10 done · 0 skipped · 0 held');
  assert.equal(quiet[3], '  PRs to review and merge (yours): none');
  assert.equal(quiet[5], '    1. yad checkpoint --push            push the Build records');
  // The other two states, and the --merge line.
  const stopped = endLines({ ...END, state: 'stopped', next: ['resume', 'checkpoint-push', 'records-pr', 'release'] }, ANSI);
  assert.equal(stripAnsi(stopped[0]), '✗ Autopilot run R-20261221-a3f9 stopped for G-engine-open-15');
  has(stopped[0], 'red', '✗');
  assert.equal(stripAnsi(stopped[5]), '    1. one of the choices above: yad auto resume G-engine-open-15 (go on), --skip <unit-id> or --end');
  widthOk(stopped);
  assert.equal(endLines({ ...END, state: 'ended' }, NONE)[0], '✓ Autopilot run R-20261221-a3f9 ended for G-engine-open-15');
  assert.equal(endLines({ ...END, merged: [842, 845], left: [{ pr: 847, why: 'S12 does not know its tests' }], next: ['checkpoint-push'] }, NONE)[3],
    '  merged by the runner: #842, #845 · left for you: #847 (S12 does not know its tests)');
  assert.equal(endLines({ ...END, units: { done: 1, skipped: 0, held: 1 }, held: [{ unit: 'a/b/spec', because: 'x/b/pr' }] }, NONE)[1], '  units: 1 done · 0 skipped · 1 held (it needed x/b/pr)');
});

test('S08 T04: section 2, the refusals run gives, as message and hint', () => {
  const lines = (kind, facts) => refusalLines(refusal(kind, facts), NONE);
  assert.deepEqual(lines('full'), ['✗ Full Autopilot comes with the next epic; this run takes --scope build only']);
  assert.equal(refusal('full').code, 'YAD-AUTO-SCOPE');
  assert.deepEqual(lines('running', { runId: RUN, pid: 48213, startedAt: '2026-12-21T14:02:31Z' }),
    ['✗ a run is already going in this clone: R-20261221-a3f9 (pid 48213, started 14:02 UTC)']);
  assert.deepEqual(lines('inside-run'), ['✗ this command is refused inside an Autopilot run']);
  assert.equal(refusal('inside-run').code, 'YAD-AUTO-RUNNING');
  assert.deepEqual(lines('plan-changed', { goalId: GOAL, planSha: '3fa1c2e4b0d9ffff', chosenSha: '9c0e7a51f2b8eeee' }),
    ['✗ the plan changed after you chose it (plan 3fa1c2e4b0d9, chosen 9c0e7a51f2b8)', '  → yad auto plan G-engine-open-15, then choose again']);
  assert.deepEqual(lines('inputs-changed', { goalId: GOAL }),
    ['✗ the inputs of G-engine-open-15 do not match its plan (inputsSha)', '  → yad auto plan <goal> --id G-engine-open-15, then choose again']);
  assert.equal(refusal('plan-changed', { goalId: GOAL }).code, 'YAD-AUTO-DECISION');
  const left = refusal('lock-left', { runId: RUN, pid: 48213, path: '/repo/.git/yad-autopilot-run.lock' });
  assert.equal(left.code, 'YAD-AUTO-RUNNING');
  assert.equal(left.message, 'a run lock is left in this clone: R-20261221-a3f9 (pid 48213, no longer running)');
  assert.ok(left.hint.includes('/repo/.git/yad-autopilot-run.lock'));
  // The message and hint carry no mark, so --json keeps the plain words; the lines are red and yellow.
  const coloured = refusalLines(refusal('plan-changed', { goalId: GOAL, planSha: 'a', chosenSha: 'b' }), ANSI);
  assert.ok(coloured[0].startsWith('\x1b[31m✗ '));
  assert.ok(coloured[1].startsWith('\x1b[33m  → '));
  for (const k of ['full', 'running', 'inside-run', 'plan-changed', 'inputs-changed', 'lock-left']) widthOk(refusalLines(refusal(k, { goalId: GOAL, runId: RUN, pid: 1, path: '/p' }), NONE));
  assert.equal(refusal('nope'), null);
  assert.deepEqual(refusalLines(null), []);
});

test('S08 T04: runAnswer gives the contract fields, in its order', () => {
  const a = runAnswer({ next: ['resume', 'checkpoint-push'], timeSoFar: 125, costSoFar: 3_100_000, stop: 'stop-2', notReady: [{ id: 'EP-engine-docs', why: 'still in Shape' }],
    units: { held: 3, skipped: 0, done: 9, total: 18 }, state: 'stopped', runId: RUN, goalId: GOAL, extra: 'dropped' });
  assert.deepEqual(Object.keys(a), ['goalId', 'runId', 'state', 'units', 'notReady', 'stop', 'costSoFar', 'timeSoFar', 'next']);
  assert.deepEqual(Object.keys(a.units), ['total', 'done', 'skipped', 'held']);
  assert.deepEqual(a, { goalId: GOAL, runId: RUN, state: 'stopped', units: { total: 18, done: 9, skipped: 0, held: 3 }, notReady: ['EP-engine-docs'],
    stop: 'stop-2', costSoFar: 3_100_000, timeSoFar: 125, next: ['resume', 'checkpoint-push'] });
  // stop is null unless the run stopped.
  assert.equal(runAnswer({ state: 'finished', stop: 'stop-2' }).stop, null);
  assert.deepEqual(runAnswer({}).units, { total: 0, done: 0, skipped: 0, held: 0 });
});

// ---- the review's fixes: hostile text, numbers, results, widths and the answer ----------------------------------

const BAD = ['\x1b[2J', '\u202e'];
test('S08 T04: text from a file never puts ESC or U+202E on the terminal', () => {
  for (const bad of BAD) {
    const x = `a${bad}b`;
    const cases = [
      ['trigger', stopLines({ ...STOP, trigger: x }, NONE)],
      ['S6 trigger', stopLines({ ...STOP, rule: 'S6', trigger: `time at ${x}` }, NONE)],
      ['unit', stopLines({ ...STOP, unit: `EP-a${bad}/engine/spec` }, NONE)],
      ['why', [unitEndLine({ unit: U('tasks'), halted: true, why: x, elapsedMin: 1, usage: { costMicroUsd: 1, read: true } }, NONE)]],
      ['gates', [unitEndLine({ unit: U('checks'), halted: true, gates: [x] }, NONE)]],
      ['version', [unitStartLine({ unit: U('spec'), limit: {}, assistantVersion: x })]],
      ['sha', [unitEndLine({ unit: U('pr'), pr: 1, sha: x }, NONE)]],
      ['because', endLines({ ...END, held: [{ unit: 'u', because: x }] }, NONE)],
      ['left.why', endLines({ ...END, merged: [1], left: [{ pr: 2, why: x }] }, NONE)],
      ['notReady', startLines({ ...START, notReady: [{ id: x, why: x }] }, NONE)],
      ['run id', startLines({ ...START, runId: x }, NONE)],
      ['refusals', ['running', 'lock-left', 'plan-changed', 'inputs-changed'].flatMap((k) =>
        refusalLines(refusal(k, { goalId: x, runId: x, pid: x, path: x, planSha: x, chosenSha: x, startedAt: x }), NONE))],
    ];
    for (const [name, lines] of cases) for (const l of lines) assert.ok(!l.includes(bad), `${name}: ${JSON.stringify(l)}`);
  }
  // A command to copy names the unit or goal only when its id is one.
  const skip = stopLines({ ...STOP, unit: 'EP-a\u202e/engine/spec' }, NONE).find((l) => l.includes('--skip'));
  assert.ok(skip.trim().startsWith('yad auto resume G-engine-open-15 --skip <unit-id>  '));
  assert.ok(stopLines({ ...STOP, unit: 'not a unit' }, NONE).some((l) => l.includes('--skip <unit-id>')));
  assert.ok(stopLines({ ...STOP, goalId: 'G-\x1b' }, NONE).every((l) => !l.includes('yad auto resume G-')));
  assert.deepEqual(refusalLines(refusal('inputs-changed', { goalId: 'bad goal' }), NONE)[1], '  → yad auto plan <goal> --id <goal-id>, then choose again');
});

test('S08 T04: only whole numbers are printed as PR numbers and pids', () => {
  assert.equal(unitEndLine({ unit: U('pr'), pr: '9; rm -rf', sha: 'abc' }, NONE), '  ✓ EP-engine-fixes-S01/engine/pr · PR #? opened · head abc');
  assert.equal(endLines({ ...END, prs: ['9; x', 842, -1, 1.5] }, NONE)[3], '  PRs to review and merge (yours): #842');
  assert.equal(endLines({ ...END, prs: ['x'] }, NONE)[3], '  PRs to review and merge (yours): none');
  assert.equal(endLines({ ...END, merged: [842, 'x'], left: [{ pr: 'y', why: 'z' }, { pr: 847 }] }, NONE)[3], '  merged by the runner: #842 · left for you: #847');
  assert.equal(refusal('running', { runId: RUN, pid: '1 && x', startedAt: '2026-12-21T14:02:00Z' }).message,
    'a run is already going in this clone: R-20261221-a3f9 (pid ?, started 14:02 UTC)');
  assert.ok(refusal('lock-left', { runId: RUN, pid: -3, path: '/p' }).message.includes('(pid ?, no longer running)'));
});

test('S08 T04: ✓ only for result ok; any other result is !, never "checks passed"', () => {
  assert.equal(unitEndLine({ unit: U('checks'), result: 'error', elapsedMin: 2 }, NONE), '  ! EP-engine-fixes-S01/engine/checks · 2 min · the checks failed');
  assert.equal(unitEndLine({ unit: U('checks'), result: 'weird', elapsedMin: 2 }, NONE), '  ! EP-engine-fixes-S01/engine/checks · 2 min · an unknown result');
  assert.equal(unitEndLine({ unit: U('implement'), result: 'max-turns', elapsedMin: 9, usage: { costMicroUsd: 10_000, read: true }, files: 1 }, NONE),
    '  ! EP-engine-fixes-S01/engine/implement · 9 min · $0.01 · 1 file · turn limit reached');
  assert.equal(unitEndLine({ unit: U('implement'), result: 'timeout', limitMin: 50, elapsedMin: 50, usage: { costMicroUsd: 10_000, read: true } }, NONE),
    '  ! EP-engine-fixes-S01/engine/implement · 50 min · $0.01 · timed out at 50 min');
  assert.equal(unitEndLine({ unit: U('spec'), result: 'nope', elapsedMin: 1, usage: { costMicroUsd: 0, read: true } }, NONE).startsWith('  ! '), true);
  for (const result of ['error', 'timeout', 'max-turns', 'max-budget', 'nope']) {
    for (const step of ['spec', 'checks']) assert.ok(!unitEndLine({ unit: U(step), result, elapsedMin: 1, usage: {} }, NONE).startsWith('  ✓'), `${step} ${result}`);
  }
});

test('S08 T04: free text is cut with … so its line ends at 100 columns', () => {
  const goal = `G-${'g'.repeat(62)}`;
  const unit = `EP-${'s'.repeat(180)}/engine/implement`;
  const trigger = 't'.repeat(200);
  assert.equal(goal.length, 64);
  assert.ok(unit.length >= 200);
  const out = stopLines({ ...STOP, goalId: goal, unit, trigger }, NONE);
  const what = out.find((l) => l.startsWith('  what: '));
  assert.equal(cols(what), WIDTH);
  assert.ok(what.endsWith('…'));
  // The unit is an id: printed in full, never cut.
  assert.ok(out[1].includes(unit));
  const many = startLines({ ...START, notReady: Array.from({ length: 20 }, (_, i) => ({ id: `EP-epic-${i}`, why: 'still in Shape' })) }, NONE)[2];
  assert.equal(cols(many), WIDTH);
  assert.ok(many.endsWith('…'));
  const held = endLines({ ...END, held: Array.from({ length: 5 }, (_, i) => ({ unit: 'u', because: `${unit}${i}` })) }, NONE)[1];
  assert.equal(cols(held), WIDTH);
  assert.ok(held.endsWith('…)'));
  const left = endLines({ ...END, merged: [1], left: [{ pr: 2, why: trigger }] }, NONE)[3];
  assert.equal(cols(left), WIDTH);
  // Short fixed words are never cut, even on a long unit's line.
  assert.ok(unitEndLine({ unit, halted: true, why: 'no task after T01', elapsedMin: 1, usage: { costMicroUsd: 1, read: true } }, NONE).includes('no task after T01'));
});

test('S08 T04: the S6 what: from the engine\'s own S6 trigger, and the S8 words', () => {
  const [time] = usageRules({ measured: { costMicroUsd: 1, timeMin: 761 }, planned: { costMicroUsd: 4_200_000, timeMin: 380 } }).filter((h) => h.id === 'S6');
  const [cost] = usageRules({ measured: { costMicroUsd: 8_410_000, timeMin: 1 }, planned: { costMicroUsd: 4_200_000, timeMin: 380 } }).filter((h) => h.id === 'S6');
  const s6 = { ...STOP, rule: 'S6', measured: { costMicroUsd: 8_410_000, timeMin: 761 }, ceiling: { costMicroUsd: 8_400_000, timeMin: 760 } };
  assert.equal(stopLines({ ...s6, trigger: time.trigger }, NONE)[2], '  what: time at 2× the plan · agent work 12 h 41 min, ceiling 12 h 40 min');
  assert.equal(stopLines({ ...s6, trigger: cost.trigger }, NONE)[2], '  what: cost at 2× the plan · $8.41, ceiling $8.40');
  assert.equal(stopLines({ ...STOP, rule: 'S8', reason: 'usage-unreadable', trigger: null }, NONE)[2], '  what: the session\'s usage could not be read');
  assert.equal(stopLines({ ...STOP, rule: 'S8', reason: 'session-alive', trigger: null, pgid: 48390 }, NONE)[2],
    '  what: an earlier session is still running: EP-engine-fixes-S02/engine/implement (process group 48390)');
  assert.equal(stopLines({ ...STOP, rule: 'S8', reason: 'session-alive', trigger: null, pgid: 'x' }, NONE)[2], '  what: an earlier session is still running');
  // A trigger that only looks like S6's is free text.
  assert.equal(stopLines({ ...s6, trigger: 'time at noon' }, NONE)[2], '  what: time at noon');
  assert.equal(stopLines({ ...STOP, stopId: 'stop-0; x' }, NONE)[0], '✗ Autopilot stopped (stop-?): S12 tests weakened');
});

test('S08 T04: review and merge have no start line yet; the end\'s resume step has the dim note', () => {
  assert.equal(unitStartLine({ unit: U('review') }), null);
  assert.equal(unitStartLine({ unit: U('merge') }), null);
  const out = endLines({ ...END, state: 'stopped', next: ['resume', 'nope', 'release'] }, ANSI);
  assert.deepEqual(out.slice(5).map(stripAnsi), [
    '    1. one of the choices above: yad auto resume G-engine-open-15 (go on), --skip <unit-id> or --end',
    '    2. release, when you are ready (always yours)',
    RESUME_LATER,
  ]);
  assert.equal(out.at(-1), `\x1b[2m${RESUME_LATER}\x1b[0m`);
  widthOk(out);
  assert.ok(!endLines({ ...END, next: ['resume'] }, { ...NONE, resumeReady: true }).includes(RESUME_LATER));
  assert.ok(!endLines(END, NONE).includes(RESUME_LATER));
});

test('S08 T04: runAnswer keeps only the contract\'s values', () => {
  const a = runAnswer({ state: 'stopped', stop: 'stop-x', costSoFar: 'not available', timeSoFar: -1, next: ['resume', 'rm -rf', 'release'] });
  assert.equal(a.stop, null);
  assert.equal(a.costSoFar, null);
  assert.equal(a.timeSoFar, null);
  assert.deepEqual(a.next, ['resume', 'release']);
  assert.equal(runAnswer({ state: 'stopped', stop: 'stop-12' }).stop, 'stop-12');
  assert.equal(runAnswer({ state: 'stopped', stop: 'stop-0' }).stop, null);
  assert.deepEqual([...NEXT_IDS].sort(), ['checkpoint-push', 'records-pr', 'release', 'resume', 'review-prs']);
});
