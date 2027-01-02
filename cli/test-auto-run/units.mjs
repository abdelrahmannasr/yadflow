// EP-autopilot-run-S08 T03 (R1–R9; TC-54, and the numbers of TC-107 and TC-107a): the units of a run, pure. This file
// reads, writes and deletes no file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RUN_STEPS, UNIT_EFFORT, laneId, runUnits, heldBy, budgetOf, unitLimits, checkBudgets, newRunId, runIdForm, unitModel } from '../auto/units.mjs';
import { unitBudget, FORMULA_VERSION, NA } from '../auto/model.mjs';
import { sessionLimits } from '../auto/session-args.mjs';
import { CEILING_PERMILLE, unitIdOk } from '../auto/stops.mjs';
import { runIdOk } from '../auto/record.mjs';
import { POLICIES } from '../auto/inputs.mjs';

const SCN = 'autopilot-build/P2-tiered/k2';
const ub = (costMicroUsd, timeMin) => ({ costMicroUsd, timeMin });
const clone = (x) => JSON.parse(JSON.stringify(x));

// The data shape of TC-104's hand-built plan (cli/test-auto-model.mjs, `handPlan`): a one-repo story of 3 planned
// tasks, and a two-repo story of 2 planned tasks in each repo (its lanes are `<story-id>@<repo>`). Added here: a
// second story of EP-one in the same repo (2 planned tasks), and the scenario's timeline, whose order is not the ids'.
function handPlan() {
  const one = 'EP-one-S01', two = 'EP-one-S02', eng = 'EP-two-S02@engine', site = 'EP-two-S02@site';
  const budgets = {
    [`${one}.spec`]: ub(200000, 40), [`${one}.tasks`]: ub(100000, 20),
    [`${one}.T1.checks`]: ub(0, 10), [`${one}.T1.review`]: ub(300000, 23),
    [`${one}.T2.work`]: ub(500001, 175), [`${one}.T2.checks`]: ub(0, 10), [`${one}.T2.review`]: ub(300001, 23),
    [`${one}.T3.work`]: ub(500000, 176), [`${one}.T3.checks`]: ub(0, 11), [`${one}.T3.review`]: ub(299999, 24),
    [`${two}.spec`]: ub(31, 1), [`${two}.tasks`]: ub(32, 2), [`${two}.T1.checks`]: ub(0, 3), [`${two}.T1.review`]: ub(33, 4),
    [`${two}.T2.work`]: ub(34, 5), [`${two}.T2.checks`]: ub(0, 6), [`${two}.T2.review`]: ub(35, 7),
    [`${eng}.spec`]: ub(11, 1), [`${eng}.tasks`]: ub(12, 2), [`${eng}.T1.checks`]: ub(0, 3), [`${eng}.T1.review`]: ub(13, 4),
    [`${eng}.T2.work`]: ub(14, 5), [`${eng}.T2.checks`]: ub(0, 6), [`${eng}.T2.review`]: ub(15, 7),
    [`${site}.spec`]: ub(21, 11), [`${site}.tasks`]: ub(22, 12), [`${site}.T1.checks`]: ub(0, 13), [`${site}.T1.review`]: ub(23, 14),
    [`${site}.T2.work`]: ub(24, 15), [`${site}.T2.checks`]: ub(0, 16), [`${site}.T2.review`]: ub(25, 17),
  };
  const at = (id, start) => ({ id, kind: 'spec', start, finish: start + 1, critical: false });
  const timeline = [at(`${site}.spec`, 0), at(`${one}.spec`, 5), at(`${eng}.spec`, 5), at(`${two}.spec`, 300),
    { id: `${one}.T2.work`, kind: 'work', start: 1, finish: 2, critical: true }];
  return {
    formulaVersion: FORMULA_VERSION,
    breakdown: { epics: [
      { id: 'EP-one', stories: [{ id: one, ref: one, repo: 'engine', tasks: 3 }, { id: two, ref: two, repo: 'engine', tasks: 2 }] },
      { id: 'EP-two', stories: [{ id: eng, ref: eng, repo: 'engine', tasks: 2 }, { id: site, ref: site, repo: 'site', tasks: 2 }] },
    ], route: 'chore', tasksPerStory: 3 },
    scenarios: [{ id: 'classic/classic-today/k1', budgets: NA }, { id: SCN, budgets, timeline }],
  };
}
// inputs.json `goal.epics`: the story ids as the Build ledger writes them, one entry per lane.
const goalEpics = () => ({ value: [
  { id: 'EP-one', refs: ['epic:EP-one'], stories: [{ id: 'EP-one-S01', repo: 'engine', ref: 'a' }, { id: 'EP-one-S02', repo: 'engine', ref: 'a' }] },
  { id: 'EP-two', refs: ['epic:EP-two'], stories: [{ id: 'EP-two-S02', repo: 'engine', ref: 'b' }, { id: 'EP-two-S02', repo: 'site', ref: 'b' }] },
] });
const unitsOf = (lane) => RUN_STEPS.map((s) => `${lane}/${s}`);

// TC-54
test('units: three stories, two in one repo — run order, the dependency within an epic and repo, and holding (TC-54)', () => {
  const got = runUnits({ epics: goalEpics(), plan: handPlan(), scenarioId: SCN });
  assert.equal(got.ok, true);
  // By the start of `<lane>.spec` (site 0; EP-one-S01 and EP-two-S02@engine both 5, then by lane id; EP-one-S02 300).
  assert.deepEqual(got.lanes.map((l) => [l.lane, l.planId, l.start]), [
    ['EP-two-S02/site', 'EP-two-S02@site', 0], ['EP-one-S01/engine', 'EP-one-S01', 5],
    ['EP-two-S02/engine', 'EP-two-S02@engine', 5], ['EP-one-S02/engine', 'EP-one-S02', 300],
  ]);
  // Five units a lane, in step order; review and merge are not units here (Owner decision 2).
  assert.deepEqual(got.units.map((u) => u.id), got.lanes.flatMap((l) => unitsOf(l.lane)));
  assert.equal(got.total, 20);
  assert.ok(got.units.every((u) => unitIdOk(u.id)));
  // EP-one-S02 waits on EP-one-S01 (same epic, same repo, not shipped); EP-two-S02/engine is another epic, so it
  // does not wait on EP-one-S01 though both are in engine.
  assert.deepEqual(got.units.find((u) => u.id === 'EP-one-S02/engine/spec').after, ['EP-one-S01/engine/pr']);
  assert.deepEqual(got.units.find((u) => u.id === 'EP-two-S02/engine/spec').after, []);
  assert.deepEqual(got.units.find((u) => u.id === 'EP-one-S01/engine/implement').after, ['EP-one-S01/engine/tasks']);
  // Held for the whole run, because the earlier lane's pr unit; exactly {unit, because}, both unit ids.
  assert.deepEqual(got.held, unitsOf('EP-one-S02/engine').map((unit) => ({ unit, because: 'EP-one-S01/engine/pr' })));
  assert.ok(got.held.every((h) => Object.keys(h).join() === 'unit,because' && unitIdOk(h.unit) && unitIdOk(h.because)));
  assert.deepEqual(got.runnable, got.units.filter((u) => !u.id.startsWith('EP-one-S02/')).map((u) => u.id));
  assert.deepEqual([got.leftOut, got.warnings], [[], []]);
});

// TC-54 (R5): skipping a unit holds its dependents.
test('units: heldBy gives every unit that depends on a unit, directly or not, in run order (TC-54)', () => {
  const { units } = runUnits({ epics: goalEpics(), plan: handPlan(), scenarioId: SCN });
  const because = (id) => (list) => list.map((unit) => ({ unit, because: id }));
  // Skipping EP-one-S01's tasks holds the rest of its lane and all of EP-one-S02.
  assert.deepEqual(heldBy(units, 'EP-one-S01/engine/tasks'),
    because('EP-one-S01/engine/tasks')(['implement', 'checks', 'pr'].map((s) => `EP-one-S01/engine/${s}`).concat(unitsOf('EP-one-S02/engine'))));
  // A lane of another epic is not touched, and the last unit of the last lane holds nothing.
  assert.deepEqual(heldBy(units, 'EP-two-S02/site/spec'), because('EP-two-S02/site/spec')(unitsOf('EP-two-S02/site').slice(1)));
  assert.deepEqual(heldBy(units, 'EP-one-S02/engine/pr'), []);
  assert.deepEqual(heldBy(units, 'EP-nope-S01/engine/spec'), []);
  assert.deepEqual([heldBy(null, 'x'), heldBy(units, 7)], [[], []]);
  // A loop in the list ends.
  assert.deepEqual(heldBy([{ id: 'a/b/spec', after: ['a/b/pr'] }, { id: 'a/b/pr', after: ['a/b/spec'] }], 'a/b/spec'), [{ unit: 'a/b/pr', because: 'a/b/spec' }]);
});

test('units: a dependency on a lane that is not in the run — shipped, already started, or not in the goal (R1, R4)', () => {
  // The second run (Owner decision 13): EP-one-S01 shipped and out of the goal, so EP-one-S02 runs.
  const epics = goalEpics();
  epics.value[0].stories.shift();
  const second = runUnits({ epics, plan: handPlan(), scenarioId: SCN,
    ledger: [{ epic: 'EP-one', story: 'EP-one-S01', repo: 'engine', started: true, shipped: true }] });
  assert.deepEqual([second.held, second.leftOut, second.total], [[], [], 15]);
  assert.ok(unitsOf('EP-one-S02/engine').every((u) => second.runnable.includes(u)));
  assert.deepEqual(second.units.find((u) => u.id === 'EP-one-S02/engine/spec').after, []);
  // M15: a goal lane started and shipped is left out, and the later lane still runs.
  const both = runUnits({ epics: goalEpics(), plan: handPlan(), scenarioId: SCN,
    ledger: [{ epic: 'EP-one', story: 'EP-one-S01', repo: 'engine', started: true, shipped: true }] });
  assert.deepEqual([both.leftOut, both.held], [['EP-one-S01/engine'], []]);
  assert.ok(unitsOf('EP-one-S02/engine').every((u) => both.runnable.includes(u)));
  // EP-one-S01 already has a Build state: left out with a warning (Owner decision 6), and EP-one-S02 held on it.
  const started = runUnits({ epics: goalEpics(), plan: handPlan(), scenarioId: SCN,
    ledger: [{ epic: 'EP-one', story: 'EP-one-S01', repo: 'engine', started: true, shipped: false }] });
  assert.deepEqual(started.leftOut, ['EP-one-S01/engine']);
  assert.deepEqual(started.warnings, ['EP-one-S01/engine already has a Build state, so this run leaves it out']);
  assert.ok(!started.lanes.some((l) => l.lane === 'EP-one-S01/engine'));
  assert.equal(started.total, 15);
  assert.deepEqual(started.held, unitsOf('EP-one-S02/engine').map((unit) => ({ unit, because: 'EP-one-S01/engine/pr' })));
  // M17: two lanes left out, given in reverse order: leftOut is sorted.
  const two = runUnits({ epics: goalEpics(), plan: handPlan(), scenarioId: SCN, ledger: [
    { epic: 'EP-two', story: 'EP-two-S02', repo: 'site', started: true, shipped: false },
    { epic: 'EP-one', story: 'EP-one-S02', repo: 'engine', started: true, shipped: false }] });
  assert.deepEqual(two.leftOut, ['EP-one-S02/engine', 'EP-two-S02/site']);
  // An earlier story not in the goal and not started holds the later one.
  const earlier = runUnits({ epics, plan: handPlan(), scenarioId: SCN,
    ledger: [{ epic: 'EP-one', story: 'EP-one-S01', repo: 'engine', started: false, shipped: false }] });
  assert.deepEqual(earlier.held, unitsOf('EP-one-S02/engine').map((unit) => ({ unit, because: 'EP-one-S01/engine/pr' })));
  // M24: two unshipped earlier lanes, given out of story order: both are waited on, the earliest is named.
  const many = runUnits({ epics: [{ id: 'EP-x', stories: [{ id: 'EP-x-S3', repo: 'r' }] }], ledger: [
    { epic: 'EP-x', story: 'EP-x-S2', repo: 'r', started: true, shipped: false },
    { epic: 'EP-x', story: 'EP-x-S1', repo: 'r', started: false, shipped: false }] });
  assert.deepEqual(many.units[0].after, ['EP-x-S1/r/pr', 'EP-x-S2/r/pr']);
  assert.ok(many.held.length === 5 && many.held.every((h) => h.because === 'EP-x-S1/r/pr'));
  // An unshipped earlier story in another repo holds nothing in engine.
  const site = runUnits({ epics, plan: handPlan(), scenarioId: SCN,
    ledger: [{ epic: 'EP-one', story: 'EP-one-S01', repo: 'site', started: true, shipped: false }] });
  assert.deepEqual(site.held, []);
  // M04: "earlier" is by story number: S10 comes after S9 (and after S09).
  const ten = runUnits({ epics: [{ id: 'EP-x', stories: [{ id: 'EP-x-S10', repo: 'r' }, { id: 'EP-x-S9', repo: 'r' }] }] });
  assert.deepEqual(ten.units.find((u) => u.id === 'EP-x-S10/r/spec').after, ['EP-x-S9/r/pr']);
  assert.deepEqual(ten.units.find((u) => u.id === 'EP-x-S9/r/spec').after, []);
  assert.ok(ten.held.every((h) => h.because === 'EP-x-S9/r/pr' && h.unit.startsWith('EP-x-S10/')));
});

// M27: holding needs more than one pass when a held lane comes first in the run.
test('units: a lane that starts before the lane it waits on is still held, and heldBy finds it (R3, R5)', () => {
  const p = handPlan();
  p.scenarios[1].timeline.find((a) => a.id === 'EP-one-S02.spec').start = 1;
  p.scenarios[1].timeline.find((a) => a.id === 'EP-one-S01.spec').start = 400;
  const got = runUnits({ epics: goalEpics(), plan: p, scenarioId: SCN });
  const ids = got.units.map((u) => u.id);
  assert.ok(ids.indexOf('EP-one-S02/engine/spec') < ids.indexOf('EP-one-S01/engine/spec'));
  assert.deepEqual(heldBy(got.units, 'EP-one-S01/engine/spec').map((h) => h.unit),
    [...unitsOf('EP-one-S02/engine'), ...unitsOf('EP-one-S01/engine').slice(1)]);
  assert.deepEqual(got.held.map((h) => h.unit), unitsOf('EP-one-S02/engine'));
  // Entries that are not objects with an id are skipped.
  assert.deepEqual(heldBy([null, 7, { after: ['a/b/spec'] }, { id: 'a/b/pr', after: ['a/b/spec'] }], 'a/b/spec'), [{ unit: 'a/b/pr', because: 'a/b/spec' }]);
});

test('units: a two-repo story is read by its story id, with one unit id per unit (R6, Reading 1)', () => {
  const got = runUnits({ epics: goalEpics(), plan: handPlan(), scenarioId: SCN });
  const eng = got.units.filter((u) => u.lane === 'EP-two-S02/engine').map((u) => u.id);
  assert.deepEqual(eng, unitsOf('EP-two-S02/engine'));
  assert.ok(!got.units.some((u) => u.id.includes('@')));
  const b = budgetOf(handPlan(), SCN);
  assert.deepEqual(b('EP-two-S02/engine/implement'), { costMicroUsd: 14, timeMin: 5, share: { costMicroUsd: 14, timeMin: 5 } });
  assert.deepEqual(b('EP-two-S02/site/spec'), unitBudget(handPlan(), SCN, 'EP-two-S02/site/spec'));
  // A goal story id with `@` is refused: the runner never uses the plan's lane form.
  assert.equal(runUnits({ epics: [{ id: 'EP-two', stories: [{ id: 'EP-two-S02@site', repo: 'site' }] }] }).ok, false);
});

test('units: the order when the plan lacks a lane or its timeline (R3)', () => {
  const p = handPlan();
  p.scenarios[1].timeline = p.scenarios[1].timeline.filter((a) => a.id !== 'EP-one-S01.spec');
  p.scenarios[1].timeline.push({ id: 'EP-one-S01.spec', start: 'not available' });
  const epics = goalEpics();
  epics.value.push({ id: 'EP-new', stories: [{ id: 'EP-new-S01', repo: 'engine' }] });
  const got = runUnits({ epics, plan: p, scenarioId: SCN });
  assert.deepEqual(got.lanes.map((l) => [l.lane, l.planId, l.start]), [
    ['EP-two-S02/site', 'EP-two-S02@site', 0], ['EP-two-S02/engine', 'EP-two-S02@engine', 5], ['EP-one-S02/engine', 'EP-one-S02', 300],
    ['EP-new-S01/engine', null, null], ['EP-one-S01/engine', 'EP-one-S01', null],
  ]);
  // No scenario, or no plan: lane id order.
  for (const [plan, scn] of [[handPlan(), 'autopilot-build/P1-frontier/k1'], [undefined, SCN]]) {
    assert.deepEqual(runUnits({ epics: goalEpics(), plan, scenarioId: scn }).lanes.map((l) => l.lane),
      ['EP-one-S01/engine', 'EP-one-S02/engine', 'EP-two-S02/engine', 'EP-two-S02/site']);
  }
});

test('units: goal epics and ledger facts that cannot be read are refused, never guessed (R1)', () => {
  const bad = [
    { epics: null }, { epics: { value: 'x' } }, { epics: [{ id: '', stories: [] }] }, { epics: [{ id: 'EP-a' }] },
    { epics: [{ id: 'EP-a', stories: [{ id: 'EP-a-S01' }] }] }, { epics: [{ id: 'EP-a', stories: [{ id: 'EP a', repo: 'r' }] }] },
    { epics: [{ id: 'EP-a', stories: [{ id: 'EP-a-S01', repo: 'r/x' }] }] },
    { epics: [{ id: 'EP-a', stories: [{ id: 'EP-a-S01', repo: 'r' }] }, { id: 'EP-a', stories: [{ id: 'EP-a-S01', repo: 'r' }] }] },
    // A story of another epic, or not by the Product's story-id rule.
    { epics: [{ id: 'EP-b', stories: [{ id: 'EP-a-S01', repo: 'r' }] }] }, { epics: [{ id: 'EP-a', stories: [{ id: 'EP-a-S0', repo: 'r' }] }] },
    { epics: [{ id: 'EP-a', stories: [{ id: 'EP-a-extra', repo: 'r' }] }] }, { epics: [{ id: 'EP-A', stories: [{ id: 'EP-A-S1', repo: 'r' }] }] },
    { epics: [], ledger: 'x' }, { epics: [], ledger: [{ story: 'EP-a-S01', repo: 'r' }] }, { epics: [], ledger: [null] },
    { epics: [], ledger: [{ epic: 'EP-b', story: 'EP-a-S01', repo: 'r' }] },
    { epics: [], ledger: [{ epic: 'EP-a', story: 'EP-a-S01', repo: 'r' }, { epic: 'EP-a', story: 'EP-a-S01', repo: 'r' }] },
    // started or shipped given and not a boolean; shipped with no Build state.
    { epics: [], ledger: [{ epic: 'EP-a', story: 'EP-a-S01', repo: 'r', started: 'yes' }] },
    { epics: [], ledger: [{ epic: 'EP-a', story: 'EP-a-S01', repo: 'r', started: true, shipped: 1 }] },
    { epics: [], ledger: [{ epic: 'EP-a', story: 'EP-a-S01', repo: 'r', started: null }] },
    { epics: [], ledger: [{ epic: 'EP-a', story: 'EP-a-S01', repo: 'r', started: false, shipped: true }] },
    { epics: [], ledger: [{ epic: 'EP-a', story: 'EP-a-S01', repo: 'r', shipped: true }] },
    // The ledger and the goal name different epics for one lane.
    { epics: [{ id: 'EP-a-b', stories: [{ id: 'EP-a-b-S01', repo: 'r' }] }], ledger: [{ epic: 'EP-a', story: 'EP-a-b-S01', repo: 'r' }] },
  ];
  for (const b of bad) {
    const got = runUnits(b);
    assert.equal(got.ok, false, JSON.stringify(b));
    assert.equal(typeof got.why, 'string');
  }
  assert.equal(runUnits().ok, false);
  assert.deepEqual(runUnits({ epics: [] }), { ok: true, lanes: [], units: [], held: [], runnable: [], leftOut: [], warnings: [], total: 0 });
  assert.equal(laneId('EP-a-S01', 'engine'), 'EP-a-S01/engine');
  // A ledger row with no started or shipped is neither.
  assert.equal(runUnits({ epics: [], ledger: [{ epic: 'EP-a', story: 'EP-a-S01', repo: 'r' }] }).ok, true);
  // The longest unit id (…/implement) must pass unitIdOk: a lane of 190 characters runs, one of 191 is refused.
  const lane = (n) => ({ epics: [{ id: `EP-${'a'.repeat(n)}`, stories: [{ id: `EP-${'a'.repeat(n)}-S01`, repo: 'r' }] }] });
  const ok = runUnits(lane(181));
  assert.equal(ok.lanes[0].lane.length, 190);
  assert.ok(ok.units.every((u) => unitIdOk(u.id)));
  assert.equal(runUnits(lane(182)).ok, false);
});

// M05, M06, M07, M09: the plan's lane id and the timeline are read exactly, never guessed.
test('units: the plan lane id needs one match of story and repo; the timeline needs one scenario, its first .spec kept (R3)', () => {
  const lanes = (p) => runUnits({ epics: goalEpics(), plan: p, scenarioId: SCN }).lanes;
  const planIdOf = (p, lane) => lanes(p).find((l) => l.lane === lane).planId;
  // A plain plan id whose repo differs: no lane.
  const other = handPlan();
  other.breakdown.epics[0].stories[0].repo = 'site';
  assert.equal(planIdOf(other, 'EP-one-S01/engine'), null);
  // Both EP-one-S01 and EP-one-S01@engine for one repo: not one match, no lane.
  const twice = handPlan();
  twice.breakdown.epics[0].stories.push({ id: 'EP-one-S01@engine', ref: 'x', repo: 'engine', tasks: 2 });
  assert.equal(planIdOf(twice, 'EP-one-S01/engine'), null);
  // Two scenarios with the chosen id: no starts at all.
  const dup = handPlan();
  dup.scenarios.push(clone(dup.scenarios[1]));
  assert.ok(lanes(dup).every((l) => l.start === null));
  // One .spec id twice: the first start is kept.
  const first = handPlan();
  first.scenarios[1].timeline.push({ id: 'EP-one-S02.spec', start: 0 });
  assert.equal(lanes(first).find((l) => l.lane === 'EP-one-S02/engine').start, 300);
});

// TC-107: the crafted plan of TC-104 at 2×.
test('units: TC-104\'s plan at 2× gives TC-107\'s limits — spec {$0.40, 80 min}, each implement {$1.00, 350 min}, each checks run 20 min (TC-107)', () => {
  const b = budgetOf(handPlan(), SCN);
  const at = (step) => unitLimits(`EP-one-S01/engine/${step}`, b(`EP-one-S01/engine/${step}`));
  const spec = at('spec');
  assert.equal(spec.kind, 'session');
  assert.deepEqual([spec.limits.usd, spec.limits.wallMs, spec.limits.costMicroUsd], ['0.400000', 4_800_000, 400_000]);
  assert.deepEqual(spec.limits, sessionLimits(ub(200000, 40)));
  const impl = at('implement');
  assert.deepEqual([impl.kind, impl.limits.usd, impl.limits.wallMs], ['session', '1.000000', 21_000_000]);
  assert.deepEqual(at('checks'), { ok: true, kind: 'checks', limits: { timeMin: 20, timeoutMs: 1_200_000 } });
  assert.deepEqual(at('tasks').limits.usd, '0.200000');
  assert.deepEqual(at('pr'), { ok: true, kind: 'none', limits: null });
  // The default multiple is CEILING_PERMILLE; the owner's new ceiling replaces it.
  assert.equal(CEILING_PERMILLE, 2000);
  const x3 = unitLimits('EP-one-S01/engine/checks', b('EP-one-S01/engine/checks'), { multiplePermille: 3000 });
  assert.equal(x3.limits.timeMin, 30);
  // Rounded down: a 10-minute share at 1.55× is 15 minutes, not 16.
  assert.equal(unitLimits('EP-one-S01/engine/checks', b('EP-one-S01/engine/checks'), { multiplePermille: 1550 }).limits.timeMin, 15);
  assert.equal(unitLimits('EP-one-S01/engine/implement', b('EP-one-S01/engine/implement'), { multiplePermille: 3000 }).limits.usd, '1.500000');
  assert.deepEqual(checkBudgets(runUnits({ epics: goalEpics(), plan: handPlan(), scenarioId: SCN }).runnable, b), { ok: true });
});

// TC-107a: each refusal stops the run before the unit's session (S8, usage-unreadable); the stop itself is T14's.
test('units: a tasks time of 0, a lane not in the plan, an implement share sessionLimits refuses, and a checks share under 1 minute are refused (TC-107a)', () => {
  const unread = (got, why) => {
    assert.equal(got.ok, false);
    assert.equal(got.reason, 'usage-unreadable');
    if (why) assert.match(got.why, why);
  };
  // A `tasks` budget of 0 minutes.
  const p = handPlan();
  p.scenarios[1].budgets['EP-one-S01.tasks'] = ub(100000, 0);
  unread(unitLimits('EP-one-S01/engine/tasks', budgetOf(p, SCN)('EP-one-S01/engine/tasks')), /time budget/);
  const units = runUnits({ epics: goalEpics(), plan: p, scenarioId: SCN }).runnable;
  assert.deepEqual(checkBudgets(units, budgetOf(p, SCN)), { ok: false, unit: 'EP-one-S01/engine/tasks', reason: 'usage-unreadable',
    why: sessionLimits(ub(100000, 0)).why });
  // A spec cost below 1 µ$.
  const q = handPlan();
  q.scenarios[1].budgets['EP-one-S01.spec'] = ub(0, 40);
  unread(unitLimits('EP-one-S01/engine/spec', budgetOf(q, SCN)('EP-one-S01/engine/spec')), /cost budget/);
  // A lane not in the plan: every step, pr too, has no budget; the start check names its first unit.
  const epics = goalEpics();
  epics.value.push({ id: 'EP-new', stories: [{ id: 'EP-new-S01', repo: 'engine' }] });
  const b = budgetOf(handPlan(), SCN);
  for (const step of RUN_STEPS) unread(unitLimits(`EP-new-S01/engine/${step}`, b(`EP-new-S01/engine/${step}`)), /no budget/);
  assert.deepEqual(checkBudgets(runUnits({ epics, plan: handPlan(), scenarioId: SCN }).runnable, b).unit, 'EP-new-S01/engine/spec');
  // An implement share that sessionLimits refuses (a cost of 0), and one that is null.
  unread(unitLimits('EP-one-S01/engine/implement', { costMicroUsd: 0, timeMin: 10, share: ub(0, 5) }), /cost budget/);
  unread(unitLimits('EP-one-S01/engine/implement', { costMicroUsd: 10, timeMin: 10, share: null }), /share/);
  // A checks share under 1 minute, or null; its cost of 0 is not a refusal.
  unread(unitLimits('EP-one-S01/engine/checks', { costMicroUsd: 0, timeMin: 0, share: ub(0, 0) }), /1 minute/);
  unread(unitLimits('EP-one-S01/engine/checks', { costMicroUsd: 0, timeMin: 3, share: null }), /share/);
  assert.equal(unitLimits('EP-one-S01/engine/checks', { costMicroUsd: 0, timeMin: 1, share: ub(0, 1) }).ok, true);
  // The multiple must be whole and at least 1000‰; a checks limit too large to count is refused.
  unread(unitLimits('EP-one-S01/engine/checks', b('EP-one-S01/engine/checks'), { multiplePermille: 999 }), /multiple/);
  unread(unitLimits('EP-one-S01/engine/spec', b('EP-one-S01/engine/spec'), { multiplePermille: 1.5 }), /multiple/);
  unread(unitLimits('EP-one-S01/engine/checks', { share: ub(0, Number.MAX_SAFE_INTEGER) }), /too large/);
  // Not a unit of this run, or not a unit id.
  unread(unitLimits('EP-one-S01/engine/review', b('EP-one-S01/engine/review')), /not a unit step/);
  unread(unitLimits('EP-one-S01/engine', {}), /not one/);
  // A budget reader that throws, or is not a function, counts as no budget.
  assert.equal(checkBudgets(['EP-one-S01/engine/pr'], () => { throw new Error('x'); }).ok, false);
  assert.equal(checkBudgets(['EP-one-S01/engine/pr'], null).ok, false);
  assert.deepEqual(checkBudgets([], b), { ok: true });
  for (const bad of [undefined, null, 'EP-one-S01/engine/pr', {}]) {
    assert.deepEqual(checkBudgets(bad, b), { ok: false, unit: null, reason: 'usage-unreadable', why: 'the units cannot be read' });
  }
  // M41: the multiple reaches every unit's check.
  const ids = runUnits({ epics: goalEpics(), plan: handPlan(), scenarioId: SCN }).runnable;
  assert.equal(checkBudgets(ids, b, { multiplePermille: 999 }).ok, false);
  assert.deepEqual(checkBudgets(ids, b, { multiplePermille: 3000 }), { ok: true });
  // A null opts is the default multiple.
  assert.deepEqual([checkBudgets(ids, b, null), unitLimits('EP-one-S01/engine/checks', b('EP-one-S01/engine/checks'), null).limits.timeMin], [{ ok: true }, 20]);
  // M36: a share of 1e14 minutes is too large to count.
  unread(unitLimits('EP-one-S01/engine/checks', { share: ub(0, 1e14) }), /too large/);
  // pr's budget must be exactly {0, 0}; an inherited share is not read.
  unread(unitLimits('EP-one-S01/engine/pr', { costMicroUsd: 1, timeMin: 0 }), /pr/);
  unread(unitLimits('EP-one-S01/engine/pr', { costMicroUsd: 0 }), /pr/);
  unread(unitLimits('EP-one-S01/engine/implement', Object.create({ share: ub(10, 10) })), /share/);
});

test('units: the run id is R-<UTC date>-<4 hex>, and runIdForm checks that form (R8)', () => {
  // 23:30 on 31 Dec at UTC−5 is already 1 Jan in UTC.
  const id = newRunId(new Date('2026-12-31T23:30:00-05:00'), () => '0a9f');
  assert.equal(id, 'R-20270101-0a9f');
  assert.ok(runIdOk(id) && runIdForm(id));
  const fresh = newRunId(new Date('2027-01-02T00:00:00Z'));
  assert.match(fresh, /^R-20270102-[0-9a-f]{4}$/);
  assert.ok(runIdForm(fresh));
  assert.notEqual(newRunId(undefined, () => 'ffff'), undefined);
  for (const bad of [() => 'ABCD', () => 'abc', () => 'abcde', () => 12, () => 1234, () => 'g000']) assert.throws(() => newRunId(new Date(), bad), TypeError);
  for (const bad of [new Date('x'), '2027-01-02', 0, new Date(Date.UTC(10000, 0, 1))]) assert.throws(() => newRunId(bad, () => 'abcd'), TypeError);
  for (const bad of ['R-20270230-abcd', 'R-20271301-abcd', 'R-20270100-abcd', 'R-00000101-abcd', 'R-20270102-ABCD', 'R-2027012-abcd',
    'R-20270102-abcd ', 'r-20270102-abcd', 'run-1', '', null, 7]) assert.equal(runIdForm(bad), false, String(bad));
  assert.ok(runIdForm('R-20280229-0000'));
  assert.equal(runIdForm(['R-20270102-abcd']), false);
  // M46: year 0 throws.
  const zero = new Date(Date.UTC(2000, 0, 1));
  zero.setUTCFullYear(0);
  assert.throws(() => newRunId(zero, () => 'abcd'), TypeError);
  // M43: the UTC getters only — a date whose local getters throw still gives its UTC date.
  class UtcOnly extends Date {}
  for (const k of ['getFullYear', 'getMonth', 'getDate', 'getDay', 'getHours']) UtcOnly.prototype[k] = () => { throw new Error(`local ${k}`); };
  assert.equal(newRunId(new UtcOnly('2027-03-04T05:06:07Z'), () => 'beef'), 'R-20270304-beef');
  assert.equal(runIdForm('R-20270229-0000'), false);
});

test('units: a unit\'s model is its policy\'s plan or build tier, with effort "default" (R9)', () => {
  for (const pol of POLICIES) {
    const scn = `autopilot-build/${pol.id}/k2`;
    assert.deepEqual(unitModel(scn, 'spec'), { model: pol.plan, effort: UNIT_EFFORT });
    assert.deepEqual(unitModel(scn, 'tasks'), { model: pol.plan, effort: 'default' });
    assert.deepEqual(unitModel(scn, 'implement'), { model: pol.build, effort: 'default' });
    for (const step of ['checks', 'pr', 'review', 'merge', 'toString', '__proto__']) assert.equal(unitModel(scn, step), null, step);
  }
  // P2: opus plans, sonnet builds.
  assert.deepEqual([unitModel(SCN, 'spec').model, unitModel(SCN, 'implement').model], ['opus', 'sonnet']);
  // The plan's own inputs.json policies, when the caller passes them.
  const mine = [{ id: 'P2-tiered', plan: 'sonnet', build: 'opus', review: 'x' }];
  assert.deepEqual(unitModel(SCN, 'implement', mine), { model: 'opus', effort: 'default' });
  for (const bad of [null, 'x', [null], [{ id: 'P2-tiered', plan: '' }]]) assert.equal(unitModel(SCN, 'spec', bad), null);
  // A tier that is not an Anthropic model in PRICES (a writer session is Claude Code), or not priced at all.
  assert.equal(unitModel(SCN, 'spec', [{ id: 'P2-tiered', plan: 'gpt-6.2-sol' }]), null);
  assert.equal(unitModel(SCN, 'spec', [{ id: 'P2-tiered', plan: 'toString' }]), null);
  for (const scn of ['classic/classic-today/k1', 'autopilot-build/P9/k1', 'P2-tiered', 'a/P2-tiered/k1/x', null]) assert.equal(unitModel(scn, 'spec'), null, String(scn));
});
