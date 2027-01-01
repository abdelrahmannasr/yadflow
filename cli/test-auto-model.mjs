// EP-autopilot-S02: the pure planning model (cli/auto/model.mjs). TC-09 to TC-16.
// The model reads no file and no environment; the fixtures are the Product's worked example, copied.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const MODEL = new URL('./auto/model.mjs', import.meta.url);
const M = await import(MODEL);
const { plan, stableStringify, breakdown, sha256, inputsSha, isNotAvailable, NA, FORMULA_VERSION, TRACKS, activitiesOf, attempts } = M;

const fixture = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/autopilot/${name}`, import.meta.url), 'utf8'));
const inputs = () => fixture('inputs.json');
const hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const byId = (p, id) => p.scenarios.find((s) => s.id === id);
const named = (p, track) => ['fastest', 'cheapest', 'balanced'].map((n) => byId(p, p.tracks[track][n]));
const isAuto = (s) => s.track !== 'classic'; // both Autopilot tracks, autopilot-build and autopilot-full
const item = (n, type = 'bug', priority = null, repo = 'engine') => ({ ref: `${repo}#${n}`, repo, type, priority });

// Walks every value; calls fn(value, path) on each leaf.
function walk(x, fn, at = '') {
  if (Array.isArray(x)) x.forEach((v, i) => walk(v, fn, `${at}[${i}]`));
  else if (x && typeof x === 'object') for (const k of Object.keys(x)) walk(x[k], fn, `${at}.${k}`);
  else fn(x, at);
}

// TC-11, with TC-97: a sizing of one task plans 2 (R4), and task 1 is the planning task, `.spec` then `.tasks` (R2).
test('hand check: one issue, two tasks, classic, one agent takes 4,108 minutes, all on one chain (TC-11, TC-97)', () => {
  const inp = inputs();
  inp.goal.items = inp.goal.items.slice(0, 1);
  inp.sizing.tasksPerStory.value = { a: 1, m: 1, b: 1 };
  const p = plan(inp, { calibrationVersion: 1 });
  const s = byId(p, 'classic/classic-today/k1');
  assert.equal(s.timeMin, 4108);
  assert.equal(p.tracks.classic.fastest, 'classic/classic-today/k1');
  // Shape: epic 25 + its gate 6 + stories 25 + its gate 4 = 60.
  // Task 1: taskWork 15 + 4 × 50 + 805 = 1020; E = attempts(16 + 25) = ⌊1,000,000 ÷ 959⌋ = 1042‰;
  //   d = ⌊1020 × 1042 ÷ 6000⌋ = 177, split at 667‰: .spec ⌊177 × 667 ÷ 1000⌋ = 118, .tasks 177 − 118 = 59.
  // Task 2: E = attempts(16) = ⌊1,000,000 ÷ 984⌋ = 1016‰; d = ⌊1020 × 1016 ÷ 6000⌋ = 172.
  // Each PR wait 16 + 4 × 74 + 569 = 881 → ⌊881 ÷ 6⌋ = 146; the deploy 3407.
  // 60 + 118 + 59 + 146 + 172 + 146 + 3407 = 4108 (was 3790 with one task of 177), every activity critical.
  const len = Object.fromEntries(s.timeline.map((a) => [a.id, a.finish - a.start]));
  assert.deepEqual(len, { 'E1.epic': 25, 'E1.epic-review': 6, 'E1.stories': 25, 'E1.stories-review': 4,
    'E1-S1.spec': 118, 'E1-S1.tasks': 59, 'E1-S1.T1.review': 146, 'E1-S1.T2.work': 172, 'E1-S1.T2.review': 146, 'Z.deploy': 3407 });
  assert.ok(s.timeline.every((a) => a.critical === true));
  assert.equal(Math.max(...s.timeline.map((a) => a.finish)), 4108);
});

// TC-97
test('at least 2 tasks: a sizing of 1 task plans 2, and every lane has .spec, .tasks and .T2.work (TC-97)', () => {
  const inp = inputs();
  inp.sizing.tasksPerStory.value = { a: 1, m: 1, b: 1 }; // ⌊(1 + 4 + 1) ÷ 6⌋ = 1, raised to 2
  const p = plan(inp, { calibrationVersion: 1 });
  assert.equal(p.breakdown.tasksPerStory, 2);
  const lanes = p.breakdown.epics.flatMap((e) => e.stories);
  assert.equal(lanes.length, 9);
  assert.ok(lanes.every((st) => st.tasks === 2), 'every story plans 2 tasks');
  for (const track of TRACKS) {
    for (const s of named(p, track)) {
      const ids = new Set(s.timeline.map((a) => a.id));
      for (const st of lanes) {
        for (const id of [`${st.id}.spec`, `${st.id}.tasks`, `${st.id}.T2.work`]) assert.ok(ids.has(id), `${s.id}: ${id}`);
        assert.ok(!ids.has(`${st.id}.T1.work`) && !ids.has(`${st.id}.T3.work`), `${s.id}: ${st.id} has no T1.work and no T3`);
      }
    }
  }
  // A sizing of 3 still plans 3; with no sizing, the table's (1 + 4 + 8) ÷ 6 = 2.
  assert.equal(breakdown({ goal: { items: [item(1)] }, sizing: { tasksPerStory: { value: { a: 3, m: 3, b: 3 }, status: 'measured' } } }).tasksPerStory, 3);
  assert.equal(breakdown({ goal: { items: [item(1)] } }).tasksPerStory, 2);
});

// TC-12
test('purity: the model imports nothing and calls no clock, randomness, locale, process or float maths', () => {
  const src = fs.readFileSync(MODEL, 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1'); // comments out
  assert.doesNotMatch(code, /^\s*import\b|\bimport\s*\(|\brequire\s*\(/m, 'no import');
  for (const bad of [/\bDate\b/, /Math\.random/, /\bperformance\b/, /\bprocess\b/, /\bIntl\b/, /Math\.(exp|log|pow)\b/, /\blocaleCompare\b/, /\*\*/, /\bglobalThis\b/, /<\/script/i]) {
    assert.doesNotMatch(code, bad, String(bad));
  }
});

test('purity: every number in the plan is a whole number, and nothing is null', () => {
  walk(plan(inputs(), { calibrationVersion: 1 }), (v, at) => {
    assert.notEqual(v, null, at);
    if (typeof v === 'number') assert.ok(Number.isSafeInteger(v), `${at} = ${v}`);
  });
});

test('purity: plan() does not change its inputs', () => {
  const inp = inputs();
  const before = stableStringify(inp);
  plan(inp, { calibrationVersion: 1 });
  assert.equal(stableStringify(inp), before);
});

// TC-13
test('ties: options equal on every objective go to the smaller id, in any input order', () => {
  const inp = inputs();
  inp.goal.items = inp.goal.items.slice(0, 3);
  const twin = { ...inp.policies[1], id: 'P0-twin' }; // the same tiers as P2-tiered, so the same numbers
  const a = JSON.parse(JSON.stringify(inp)); a.policies = [inp.policies[1], twin, inp.policies[0], inp.policies[2]];
  const b = JSON.parse(JSON.stringify(inp)); b.policies = [inp.policies[2], inp.policies[0], twin, inp.policies[1]];
  b.goal.items = inp.goal.items.slice().reverse();
  const pa = plan(a), pb = plan(b);
  assert.deepEqual(pa.tracks, pb.tracks);
  assert.deepEqual(pa.scenarios, pb.scenarios);
  for (const track of ['autopilot-build', 'autopilot-full']) {
    const t = byId(pa, `${track}/P0-twin/k6`), u = byId(pa, `${track}/P2-tiered/k6`);
    assert.deepEqual({ ...t, id: 0, policy: 0, timeline: 0 }, { ...u, id: 0, policy: 0, timeline: 0 });
    assert.ok(!Object.values(pa.tracks[track]).includes(`${track}/P2-tiered/k6`), `${track}: the twin with the larger id never wins`);
  }
});

test('ties: items sort by priority, then number, then ref; P0 first and none last', () => {
  const w = breakdown({ goal: { repo: 'engine', items: [item(9, 'bug'), item(3, 'bug', 'P1'), item(3, 'bug', null, 'docs'), item(2, 'bug', 'P0'), item(5, 'bug', 'P1')] } });
  assert.deepEqual(w.epics.flatMap((e) => e.stories.map((s) => s.ref)), ['engine#2', 'engine#3', 'engine#5', 'docs#3', 'engine#9']);
});

// TC-14
test('sizing table v1: 12 items → 3 epics of at most 5 stories, 2 tasks each; all bugs take the chore route', () => {
  const inp = { goal: { repo: 'engine', items: Array.from({ length: 12 }, (_, i) => item(100 + i)) }, sizing: {} };
  const w = breakdown(inp);
  assert.deepEqual(w.epics.map((e) => e.stories.length), [5, 5, 2]);
  assert.deepEqual(w.epics.map((e) => e.id), ['E1', 'E2', 'E3']);
  assert.ok(w.epics.every((e) => e.stories.every((s) => s.tasks === 2 && s.repo === 'engine')));
  assert.equal(w.tasksPerStory, 2);
  assert.equal(w.route, 'chore');
  assert.equal(w.epics[2].stories[1].id, 'E3-S2');
});

test('sizing table v1: bugs, enhancements, tech debt and untyped items stay chore; a feature takes analysis-first', () => {
  const mixed = [item(1, 'bug'), item(2, 'enhancement'), item(3, 'tech-debt'), item(4, undefined)];
  assert.equal(breakdown({ goal: { items: mixed } }).route, 'chore');
  assert.equal(breakdown({ goal: { items: [...mixed, item(5, 'feature')] } }).route, 'analysis-first');
  const inp = inputs();
  inp.goal.items = [item(1, 'feature')];
  inp.durations.classicGateWait.value = { analysis: { a: 1, m: 2, b: 3 }, epic: { a: 1, m: 2, b: 3 }, architecture: { a: 1, m: 2, b: 3 },
    'ui-design': { a: 1, m: 2, b: 3 }, stories: { a: 1, m: 2, b: 3 } };
  const p = plan(inp);
  const shape = named(p, 'classic')[0].timeline.filter((a) => a.id.startsWith('E1.')).map((a) => a.id);
  assert.deepEqual(shape, ['E1.analysis', 'E1.analysis-review', 'E1.architecture', 'E1.architecture-review', 'E1.epic', 'E1.epic-review',
    'E1.stories', 'E1.stories-review', 'E1.ui-design', 'E1.ui-design-review']);
  assert.equal(typeof named(p, 'classic')[0].timeMin, 'number');
  delete inp.durations.classicGateWait.value.architecture; // no measured wait for that gate
  assert.equal(named(plan(inp), 'classic')[0].timeMin, NA);
});

test('sizing: calibrated sizing values are used; not available falls back to the table', () => {
  const inp = { goal: { items: Array.from({ length: 7 }, (_, i) => item(i + 1)) },
    sizing: { maxStoriesPerEpic: { value: 3, status: 'measured' }, tasksPerStory: { value: { a: 3, m: 3, b: 3 }, status: 'measured' } } };
  assert.deepEqual(breakdown(inp).epics.map((e) => e.stories.length), [3, 3, 1]);
  assert.equal(breakdown(inp).tasksPerStory, 3);
  inp.sizing = { maxStoriesPerEpic: { value: NA, status: 'not-available' }, tasksPerStory: { status: 'not-available' } };
  assert.deepEqual(breakdown(inp).epics.map((e) => e.stories.length), [5, 2]);
  assert.equal(breakdown(inp).tasksPerStory, 2);
});

// TC-15
test('not available: an unknown review token count makes the Codex pool and what it feeds read "not available"', () => {
  const inp = inputs();
  inp.tokens.review = { value: NA, status: 'not-available', source: 'no Codex sessions' };
  const p = plan(inp);
  for (const s of p.scenarios.filter(isAuto)) {
    const p2 = s.policy !== 'P1-frontier'; // P1 reviews with Opus, so its unknown review tokens are the Claude pool's
    assert.equal(p2 ? s.costMicroUsd.openai : s.costMicroUsd.claude, NA, s.id);
    assert.equal(typeof (p2 ? s.costMicroUsd.claude : s.costMicroUsd.openai), 'number', s.id);
    assert.equal(s.costMicroUsd.total, NA, s.id);
    assert.equal(s.hardStopAt.costMicroUsd, NA, s.id);
    assert.equal(typeof s.timeMin, 'number', s.id);
  }
  for (const s of p.scenarios.filter((x) => x.track === 'classic')) assert.equal(typeof s.costMicroUsd.total, 'number', 'classic reads no review tokens');
  for (const t of ['autopilot-build', 'autopilot-full']) assert.ok(p.tracks[t].fastest && p.tracks[t].cheapest && p.tracks[t].balanced, `${t}: still three picks`);
});

test('not available: each input group feeds only its own fields, as "not available", never a number', () => {
  const cases = [
    ['durations.taskWork', (i) => { i.durations.taskWork = { value: NA, status: NA }; },
      (s) => [s.timeMin, s.timeP90Min, s.workTimeMin, s.hardStopAt.timeMin], (s) => [s.costMicroUsd.total]],
    ['rates.stopPerTask', (i) => { i.rates.stopPerTask.status = 'not-available'; },
      (s) => (isAuto(s) ? [s.timeMin, s.workTimeMin, s.hardStopAt.timeMin, s.ownerActionsPermille] : []),
      (s) => (s.track === 'classic' ? [s.timeMin, s.workTimeMin, s.ownerActionsPermille] : [s.costMicroUsd.total])],
    // The owner's answer time is not agent work, but an unknown time makes the work time unknown too (R7), so the
    // hard stop fails closed. Classic has no critical stops, so it keeps its numbers.
    ['durations.ownerStopResponse', (i) => { i.durations.ownerStopResponse.status = 'not-available'; },
      (s) => (isAuto(s) ? [s.timeMin, s.timeP90Min, s.workTimeMin, s.hardStopAt.timeMin] : []),
      (s) => (s.track === 'classic' ? [s.timeMin, s.workTimeMin, s.hardStopAt.timeMin] : [s.costMicroUsd.total])],
    ['rates.sameVendorReviewPenaltyPermille', (i) => { delete i.rates.sameVendorReviewPenaltyPermille; },
      (s) => (s.policy === 'P1-frontier' ? [s.riskScore] : []), (s) => (s.policy === 'P1-frontier' ? [s.timeMin] : [s.riskScore])],
    ['zTable', (i) => { i.zTable.status = 'not-available'; }, (s) => [s.timeP90Min], (s) => [s.timeMin]],
    ['ceilingPermille', (i) => { i.ceilingPermille.value = NA; }, (s) => [s.hardStopAt.timeMin, s.hardStopAt.costMicroUsd], (s) => [s.timeMin, s.workTimeMin]],
    ['prices.sonnet', (i) => { i.prices.sonnet.status = 'not-available'; },
      (s) => (s.policy === 'P1-frontier' || s.track === 'classic' ? [] : [s.costMicroUsd.claude, s.costMicroUsd.total]), (s) => [s.timeMin]],
    ['rates.rework.implement', (i) => { i.rates.rework.implement.status = 'not-available'; },
      (s) => [s.timeMin, s.costMicroUsd.claude, s.riskScore], (s) => [s.unreviewedMerges]],
  ];
  for (const [name, change, gone, kept] of cases) {
    const inp = inputs();
    change(inp);
    const p = plan(inp);
    for (const s of p.scenarios) {
      for (const v of gone(s)) assert.equal(v, NA, `${name}: ${s.id}`);
      for (const v of kept(s)) assert.equal(typeof v, 'number', `${name}: ${s.id} keeps its number`);
    }
    for (const t of TRACKS) assert.equal(Object.keys(p.tracks[t]).sort().join(), 'balanced,cheapest,fastest,pareto', name);
    walk(p, (v, at) => assert.ok(v !== null && !Number.isNaN(v), `${name}: ${at}`));
  }
});

test('not available: a pick never names a scenario with an unknown value while a known one exists', () => {
  const inp = inputs();
  inp.rates.sonnetReworkFactor.status = 'not-available'; // P2 and P3 build with Sonnet: their time, cost and risk are unknown
  const p = plan(inp);
  const all = inputs();
  all.durations.taskWork.status = 'not-available';
  const q = plan(all);
  for (const track of ['autopilot-build', 'autopilot-full']) {
    const ap = p.scenarios.filter((s) => s.track === track);
    assert.ok(ap.some((s) => s.policy === 'P2-tiered' && s.timeMin === NA && s.costMicroUsd.total === NA && s.riskScore === NA), track);
    for (const n of ['fastest', 'cheapest', 'balanced']) {
      const s = byId(p, p.tracks[track][n]);
      assert.equal(s.policy, 'P1-frontier', `${track} ${n}`);
      assert.ok([s.timeMin, s.costMicroUsd.total, s.riskScore].every((x) => typeof x === 'number'), `${track} ${n}`);
    }
    assert.ok(p.tracks[track].pareto.every((id) => id.startsWith(`${track}/P1-frontier/`)), track);
    assert.equal(p.tracks[track].fastest, `${track}/P1-frontier/k6`, `${track}: time is still ranked`);
    // every option unknown on time: only cost and risk are ranked, over all options
    assert.equal(byId(q, q.tracks[track].cheapest).policy, 'P3-lean', track);
    assert.equal(byId(q, q.tracks[track].fastest).agents, 1, `${track}: with no time known, fewest agents first`);
  }
});

test('not available: a timeline with unknown times keeps its ids and kinds but no numbers', () => {
  const inp = inputs();
  inp.durations.deployWait.status = 'not-available';
  for (const s of named(plan(inp), 'classic')) {
    assert.ok(s.timeline.length > 0);
    assert.ok(s.timeline.every((a) => a.start === NA && a.finish === NA && a.critical === NA && a.kind && a.id));
  }
});

test('limitShare: "not available" without both capacities; per mille of each with them', () => {
  const p0 = plan(inputs());
  assert.ok(p0.scenarios.every((s) => s.limitShare === NA), 'the worked example has no capacity');
  const inp = inputs();
  inp.resources.weeklyCapacityMicroUsd = { value: 1_000_000_000, status: 'derived', source: 'sampler' };
  assert.ok(plan(inp).scenarios.every((s) => s.limitShare === NA), 'one capacity alone is not enough');
  inp.resources.fiveHourCapacityMicroUsd = { value: 100_000_000, status: 'derived', source: 'sampler' };
  const p = plan(inp);
  const s = byId(p, 'classic/classic-today/k1');
  assert.equal(s.limitShare.weekPermille, Math.floor(1000 * s.costMicroUsd.claude / 1_000_000_000));
  assert.ok(Number.isSafeInteger(s.limitShare.fiveHourPermille) && s.limitShare.fiveHourPermille > 0);
  const k3 = byId(p, 'classic/classic-today/k3');
  assert.ok(k3.limitShare.fiveHourPermille >= s.limitShare.fiveHourPermille, 'more agents at once spend more in a window');
});

test('isNotAvailable: missing, the word, or the status (both spellings)', () => {
  for (const f of [undefined, null, NA, { status: 'not-available', value: 3 }, { status: NA }, { status: 'measured', value: NA }, { status: 'measured' }]) {
    assert.equal(isNotAvailable(f), true, JSON.stringify(f));
  }
  for (const f of [0, 5, { a: 1 }, { status: 'measured', value: 0 }, { status: 'measured-proxy', value: { a: 1 } }]) assert.equal(isNotAvailable(f), false, JSON.stringify(f));
});

test('structure: lanesPerRepo is required; kMax falls back to lanes × repos touched', () => {
  const inp = inputs();
  inp.resources.lanesPerRepo.status = 'not-available';
  assert.throws(() => plan(inp), /lanesPerRepo is required/);
  const j = inputs();
  j.goal.items = j.goal.items.slice(0, 2);
  delete j.resources.kMax;
  assert.equal(plan(j).scenarios.filter((s) => s.track === 'classic').length, 6, '3 lanes × (product, engine)');
});

// R9, R11: three tracks; autopilot-build is autopilot-full with no Shape activities, and carries the estimate mark.
test('tracks: autopilot-build has no Shape activities, its stories start at once, and every scenario is an estimate', () => {
  for (const feature of [false, true]) { // the chore route and the analysis-first route
    const inp = inputs();
    if (feature) inp.goal.items[0].type = 'feature';
    const p = plan(inp, { calibrationVersion: 1 });
    const build = p.scenarios.filter((s) => s.track === 'autopilot-build');
    const full = p.scenarios.filter((s) => s.track === 'autopilot-full');
    assert.equal(build.length, full.length, 'the same policies and agent counts on both Autopilot tracks');
    assert.ok(build.every((s) => s.estimate === true), 'every autopilot-build scenario is an estimate');
    assert.ok(p.scenarios.every((s) => s.track === 'autopilot-build' || !('estimate' in s)), 'no other track carries the mark');
    for (const n of ['fastest', 'cheapest', 'balanced']) {
      const b = byId(p, p.tracks['autopilot-build'][n]), f = byId(p, p.tracks['autopilot-full'][n]);
      assert.ok(b.timeline.every((a) => !/^E\d+\.[a-z-]+$/.test(a.id) && !['author', 'agent-gate'].includes(a.kind)), `${n}: no Shape activity`);
      const stories = (s) => s.timeline.filter((a) => !/^E\d+\.[a-z-]+$/.test(a.id)).map((a) => a.id);
      assert.deepEqual(stories(b), stories(f), `${n}: the same task activities as autopilot-full`);
      assert.ok(f.timeline.some((a) => a.kind === 'author'), `${n}: autopilot-full keeps the Shape activities`);
      const first = b.timeline.filter((a) => /^E\d+-S\d+\.spec$/.test(a.id)); // a lane's first activity is its spec
      assert.ok(first.some((a) => a.start === 0), `${n}: a story's first task starts at once, with no predecessor`);
      assert.ok(b.timeMin < f.timeMin, `${n}: building only is faster than Shape and build`);
      assert.equal(b.unreviewedMerges, f.unreviewedMerges - (f.timeline.filter((a) => a.kind === 'agent-gate').length), `${n}: only the Shape gates' merges are gone`);
    }
  }
});

test('schema: scenarios and timelines have the contract fields and forms', () => {
  const p = plan(inputs(), { calibrationVersion: 1 });
  assert.equal(p.formulaVersion, FORMULA_VERSION);
  assert.equal(p.formulaVersion, 'autopilot-model/3');
  assert.deepEqual(Object.keys(p.tracks).sort(), ['autopilot-build', 'autopilot-full', 'classic']);
  assert.equal(p.calibrationVersion, 1);
  assert.match(p.inputsSha, /^[0-9a-f]{64}$/);
  assert.deepEqual(p.scenarios.map((s) => s.id), p.scenarios.map((s) => s.id).slice().sort());
  const fields = ['agents', 'costMicroUsd', 'hardStopAt', 'id', 'limitShare', 'ownerActionsPermille', 'policy', 'riskScore', 'timeMin', 'timeP90Min', 'track', 'unreviewedMerges', 'workTimeMin'];
  const kinds = ['author', 'spec', 'tasks', 'work', 'checks', 'agent-gate', 'agent-review', 'human-gate', 'human-review', 'owner-stop', 'owner-deploy'];
  for (const s of p.scenarios) {
    assert.match(s.id, /^(autopilot-build|autopilot-full|classic)\/[^/]+\/k\d+$/);
    assert.equal(s.id, `${s.track}/${s.policy}/k${s.agents}`);
    // R11: the worked example has no ready epic, so every autopilot-build scenario is an estimate; no other scenario carries the mark
    const isNamed = ['fastest', 'cheapest', 'balanced'].some((n) => p.tracks[s.track][n] === s.id);
    const want = [...fields, ...(s.track === 'autopilot-build' ? ['estimate'] : []), ...(isNamed ? ['budgets'] : [])].sort();
    assert.deepEqual(Object.keys(s).filter((k) => k !== 'timeline').sort(), want, s.id);
    if (s.track === 'autopilot-build') assert.equal(s.estimate, true, s.id);
    assert.deepEqual(Object.keys(s.costMicroUsd).sort(), ['claude', 'openai', 'total']);
    assert.equal(s.costMicroUsd.total, s.costMicroUsd.claude + s.costMicroUsd.openai);
    assert.deepEqual(Object.keys(s.hardStopAt).sort(), ['costMicroUsd', 'timeMin']);
    assert.ok(Number.isSafeInteger(s.workTimeMin) && s.workTimeMin > 0, `${s.id}: workTimeMin is a whole number of minutes`);
    assert.ok(s.limitShare === NA || Object.keys(s.limitShare).sort().join() === 'fiveHourPermille,weekPermille');
  }
  for (const track of TRACKS) {
    const t = p.tracks[track];
    const ids = new Set(Object.values(t).filter((x) => typeof x === 'string'));
    for (const n of ['fastest', 'cheapest', 'balanced']) {
      const s = byId(p, t[n]);
      assert.equal(s.track, track, `${track} ${n}`);
      assert.ok(t.pareto.includes(s.id), `${n} is on the Pareto set`);
      assert.ok(Array.isArray(s.timeline) && s.timeline.length > 0);
      assert.deepEqual(s.timeline.map((a) => a.id), s.timeline.map((a) => a.id).slice().sort(), 'sorted by id');
      for (const a of s.timeline) {
        assert.deepEqual(Object.keys(a).sort(), ['critical', 'finish', 'id', 'kind', 'start']);
        assert.ok(kinds.includes(a.kind), a.kind);
        assert.ok(a.finish >= a.start && a.start >= 0, a.id);
        assert.equal(typeof a.critical, 'boolean');
        assert.match(a.id, /^(E\d+-S\d+\.(spec|tasks)|E\d+-S\d+\.T\d+\.(work|checks|review|stop)|E\d+\.[a-z-]+|Z\.deploy)$/, a.id);
        assert.doesNotMatch(a.id, /\.T1\.work$/, 'task 1 is the planning task, .spec and .tasks');
      }
    }
    for (const s of p.scenarios.filter((x) => x.track === track && !ids.has(x.id))) assert.equal(s.timeline, undefined, `${s.id} carries no timeline`);
  }
});

test('calibrationVersion: the calibration argument wins, then the inputs, then "not available"', () => {
  const inp = inputs();
  assert.equal(plan(inp, { calibrationVersion: 4 }).calibrationVersion, 4);
  assert.equal(plan(inp).calibrationVersion, 1);
  delete inp.calibrationVersion;
  assert.equal(plan(inp, null).calibrationVersion, NA);
});

test('stableStringify: sorted keys at every level, two-space indent, one final newline', () => {
  assert.equal(stableStringify({ b: [{ z: 1, a: 2 }], a: 'x' }), '{\n  "a": "x",\n  "b": [\n    {\n      "a": 2,\n      "z": 1\n    }\n  ]\n}\n');
  const p = plan(inputs());
  assert.equal(stableStringify(p), stableStringify(JSON.parse(stableStringify(p))));
});

test('sha256: the pure hash equals node:crypto, for ASCII, multi-byte text and block edges', () => {
  const samples = ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), '× ‰ µ$ — “quoted” 😀', '\ud800 lone'];
  for (const s of samples) assert.equal(sha256(s), hex(s), JSON.stringify(s).slice(0, 30));
  const inp = inputs();
  assert.equal(inputsSha(inp), hex(stableStringify(inp)));
  assert.equal(plan(inp).inputsSha, hex(stableStringify(inp)));
});

// TC-09: the worked example, field by field (the research names mapped to the contract's), and the
// engine's own plan.json by sha256.
// The worked example is model v1: its autopilot track is v2's autopilot-full (ids autopilot/… → autopilot-full/…).
// EP-autopilot-run-budgets-S01 Reading 9: the planning task (`.spec` then `.tasks`) moves the finish time and p90 of
// 11 of the 24 options, and so the timelines and `hardStopAt`; those are pinned by the byte test below only. This
// test keeps what the split keeps: each option's cost, owner actions, merges and risk; the Pareto sets; the picks;
// the limit shares; the breakdown; and the headlines (the classic fastest now 4,688 minutes, was 4,660).
test('golden: the worked example gives its plan.json, field by field, but for the finish times', () => {
  const ref = fixture('worked-plan.json');
  const p = plan(inputs(), { calibrationVersion: 1 });
  const v2 = { autopilot: 'autopilot-full', classic: 'classic' };
  const idOf = (id) => id.replace(/^autopilot\//, 'autopilot-full/');
  for (const [refTrack, track] of Object.entries(v2)) {
    const T = ref.tracks[refTrack];
    assert.deepEqual(p.scenarios.filter((s) => s.track === track).map((s) => s.id), T.options.map((o) => idOf(o.id)), track);
    for (const o of T.options) {
      const s = byId(p, idOf(o.id));
      assert.deepEqual(
        { policy: s.policy, agents: s.agents, costMicroUsd: s.costMicroUsd,
          ownerActionsPermille: s.ownerActionsPermille, unreviewedMerges: s.unreviewedMerges, riskScore: s.riskScore },
        { policy: o.policy, agents: o.agents, costMicroUsd: o.costMicroUsd,
          ownerActionsPermille: o.risk.expectedOwnerActionsPermille, unreviewedMerges: o.risk.mergesWithoutHumanReview, riskScore: o.risk.score },
        o.id);
    }
    assert.deepEqual(p.tracks[track].pareto, T.pareto.map(idOf), `${track} pareto`);
    for (const n of ['fastest', 'cheapest', 'balanced']) {
      const r = T.scenarios[n];
      assert.equal(p.tracks[track][n], idOf(r.id), `${track} ${n}`);
      const s = byId(p, idOf(r.id));
      assert.equal(s.limitShare, r.shareOfWeeklyLimitPermille, `${track} ${n} limitShare`);
    }
  }
  assert.deepEqual(p.breakdown.epics.map((e) => ({ id: e.id, stories: e.stories.map(({ repo, ...rest }) => (assert.equal(repo, 'engine'), rest)) })), ref.breakdown.epics);
  assert.equal(p.breakdown.route, ref.breakdown.route);
  assert.equal(p.breakdown.tasksPerStory, ref.breakdown.tasksPerStory);
  assert.equal(ref.formulaVersion, 'autopilot-model/1', 'the worked example is model v1');
  // the headline numbers of the analysis
  assert.deepEqual(['fastest', 'balanced', 'cheapest'].map((n) => byId(p, p.tracks['autopilot-full'][n]).timeMin), [4611, 4629, 4644]);
  // The classic fastest (classic/classic-today/k3) finishes 28 minutes later than v1's 4,660: with task 1 cut in two,
  // the 3 agents fit the lanes' work differently. Its cost, owner actions and work time are v1's.
  assert.equal(byId(p, p.tracks.classic.fastest).timeMin, 4688);
});

// The fixture inputs.json is the worked example's frozen input: it keeps formulaVersion autopilot-model/1 while the
// golden plan.json says the model's FORMULA_VERSION. The model does not read that field.
test('golden: the plan, in stable form, is the engine fixture plan.json to the byte', () => {
  const file = fs.readFileSync(new URL('./fixtures/autopilot/plan.json', import.meta.url), 'utf8');
  const out = stableStringify(plan(inputs(), { calibrationVersion: 1 }));
  assert.equal(hex(out), hex(file));
  assert.equal(out, file);
});

// The two-ready-epic goal (R10, R11, R12, R13: EP-autopilot-run-S05 T10, T11), shared by TC-30 to TC-33.
const LEDGER = "the Product's ledger";
// The worked example, with the ready epics and the covered items given as inputs.json holds them.
function withReady(epics, covered) {
  const inp = inputs();
  inp.goal.epics = { value: epics, status: 'measured', source: LEDGER };
  inp.goal.covered = { value: covered, status: 'measured', source: LEDGER };
  return inp;
}
const NINE = ['engine#730', 'engine#735', 'engine#772', 'engine#778', 'engine#780', 'engine#781', 'engine#784', 'engine#785', 'engine#788'];
// Two ready epics that take every item of the worked example.
const TWO_READY = [
  { id: 'EP-beta', refs: ['engine#781', 'engine#784', 'engine#785', 'engine#788'],
    stories: [{ id: 'EP-beta-S01', repo: 'engine', ref: 'engine#781' }] },
  { id: 'EP-alpha', refs: ['engine#730', 'engine#735', 'engine#772', 'engine#778', 'engine#780'],
    stories: [{ id: 'EP-alpha-S02', repo: 'engine', ref: 'engine#730' }, { id: 'EP-alpha-S01', repo: 'engine', ref: 'engine#730' }] },
];

// TC-10
test('determinism: one sha256 under other TZ, LANG and working folders, for the worked example and two ready epics (TC-10, TC-33)', async () => {
  const { execFileSync } = await import('node:child_process');
  const os = await import('node:os');
  const path = await import('node:path');
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-auto-model-'));
  try {
    const script = [
      `import fs from 'node:fs'; import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';`,
      `const { plan, stableStringify } = await import(${JSON.stringify(MODEL.href)});`,
      `const inp = JSON.parse(fs.readFileSync(${JSON.stringify(fileURLToPath(new URL('./fixtures/autopilot/inputs.json', import.meta.url)))}, 'utf8'));`,
      `const two = structuredClone(inp);`,
      `two.goal.epics = { value: ${JSON.stringify(TWO_READY)}, status: 'measured', source: ${JSON.stringify(LEDGER)} };`,
      `two.goal.covered = { value: ${JSON.stringify(NINE)}, status: 'measured', source: ${JSON.stringify(LEDGER)} };`,
      `const sha = (x) => createHash('sha256').update(stableStringify(plan(x, { calibrationVersion: 1 }))).digest('hex');`,
      `process.stdout.write(sha(inp) + ' ' + sha(two));`,
    ].join('\n');
    // the NFR mixes (TZ UTC and Asia/Tokyo, LANG C and ar_EG.UTF-8, two folders), plus two more
    const mixes = [
      { TZ: 'UTC', LANG: 'C', cwd: T },
      { TZ: 'Asia/Tokyo', LANG: 'ar_EG.UTF-8', cwd: path.join(T, 'deeper folder') },
      { TZ: 'UTC', LANG: 'ar_EG.UTF-8', cwd: T },
      { TZ: 'Asia/Tokyo', LANG: 'C', cwd: path.join(T, 'deeper folder') },
      { TZ: 'America/Los_Angeles', LANG: 'ja_JP.UTF-8', cwd: os.tmpdir() },
      { TZ: 'Pacific/Kiritimati', LANG: 'tr_TR.UTF-8', cwd: '/' },
    ];
    fs.mkdirSync(path.join(T, 'deeper folder'));
    const shas = mixes.map(({ cwd, ...env }) => execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: T, LC_ALL: env.LANG, ...env },
    }));
    const want = hex(fs.readFileSync(new URL('./fixtures/autopilot/plan.json', import.meta.url), 'utf8'));
    // TC-33: the two-ready-epic goal hashes the same way, and is not the worked example hashed twice
    const two = hex(stableStringify(plan(withReady(TWO_READY, NINE), { calibrationVersion: 1 })));
    assert.notEqual(two, want);
    assert.deepEqual(shas, mixes.map(() => `${want} ${two}`));
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// Review guards: inputs that would break the arithmetic are refused, never planned as null or NaN.
test('guard: maxStoriesPerEpic must be a whole number of at least 1', () => {
  for (const bad of [0, 2.5, -1]) {
    const inp = inputs();
    inp.sizing.maxStoriesPerEpic.value = bad;
    assert.throws(() => breakdown(inp), /maxStoriesPerEpic must be a whole number of at least 1/, String(bad));
    assert.throws(() => plan(inp), /maxStoriesPerEpic/, String(bad));
  }
});

test('guard: lanesPerRepo must be at least 1, and kMax a whole number of at least 1', () => {
  for (const bad of [0, 1.5]) {
    const inp = inputs();
    inp.resources.lanesPerRepo.value = bad;
    assert.throws(() => plan(inp), /lanesPerRepo must be a whole number of at least 1/, String(bad));
  }
  for (const bad of [0, 2.5]) {
    const inp = inputs();
    inp.resources.kMax.value = bad;
    assert.throws(() => plan(inp), /kMax must be a whole number of at least 1/, String(bad));
  }
});

test('guard: each track needs at least one policy', () => {
  const inp = inputs();
  inp.policies = [];
  assert.throws(() => plan(inp), /the autopilot track needs at least one policy/);
  const j = inputs();
  delete j.classicPolicy;
  assert.throws(() => plan(j), /the classic track needs at least one policy/);
});

test('guard: unknown review tokens add nothing to a pool, so no NaN reaches the plan', () => {
  const inp = inputs();
  inp.tokens.review = { status: 'not-available' };
  const p = plan(inp);
  walk(p, (v, at) => assert.ok(v !== null && !Number.isNaN(v), at));
  for (const s of p.scenarios.filter((x) => x.policy === 'P2-tiered')) assert.equal(typeof s.costMicroUsd.claude, 'number', s.id);
});

// ---- R10, R11: the ready epics' real stories (EP-autopilot-run-S05 T10) ----
const SHAPE = /^E\d+\.[a-z-]+$/;
const sansSha = (p) => ({ ...p, inputsSha: 0 });
const storiesOf = (p) => p.breakdown.epics.flatMap((e) => e.stories.map((s) => s.id));

// TC-30
test('ready epics: with two ready epics, autopilot-build has no Shape, holds only their lanes, is not an estimate, and names the stories (TC-30)', () => {
  const p = plan(withReady(TWO_READY, NINE), { calibrationVersion: 1 });
  assert.deepEqual(p.breakdown, {
    epics: [
      { id: 'EP-alpha', stories: [
        { id: 'EP-alpha-S01', ref: 'engine#730', repo: 'engine', tasks: 2 },
        { id: 'EP-alpha-S02', ref: 'engine#730', repo: 'engine', tasks: 2 },
      ] },
      { id: 'EP-beta', stories: [{ id: 'EP-beta-S01', ref: 'engine#781', repo: 'engine', tasks: 2 }] },
    ],
    route: 'chore',
    tasksPerStory: 2,
  });
  assert.ok(p.scenarios.every((s) => !('estimate' in s)), 'no scenario carries the estimate mark');
  // task 1 of each lane is its planning task, `.spec` then `.tasks` (sorted after the `.T<k>` ids); on the Autopilot
  // tracks every task has its `.checks` (T09, R5)
  const lane = (id) => [`${id}.T1.checks`, `${id}.T1.review`, `${id}.T1.stop`, `${id}.T2.checks`, `${id}.T2.review`, `${id}.T2.stop`,
    `${id}.T2.work`, `${id}.spec`, `${id}.tasks`];
  const want = [...lane('EP-alpha-S01'), ...lane('EP-alpha-S02'), ...lane('EP-beta-S01'), 'Z.deploy'];
  for (const n of ['fastest', 'cheapest', 'balanced']) {
    const b = byId(p, p.tracks['autopilot-build'][n]);
    assert.deepEqual(b.timeline.map((a) => a.id), want, `${n}: only the ready lanes, named by their stories`);
    assert.ok(b.timeline.every((a) => !['author', 'agent-gate'].includes(a.kind)), `${n}: no Shape activity`);
    for (const id of ['EP-alpha-S01.spec', 'EP-alpha-S02.spec', 'EP-beta-S01.spec']) {
      assert.equal(b.timeline.find((a) => a.id === id).kind, 'spec', id);
    }
    assert.ok(b.timeline.some((a) => a.id.endsWith('.spec') && a.start === 0), `${n}: a story with no Shape before it starts at once`);
    // A ready epic's Shape is done: no track draws it (Owner decision 15). Classic has no owner stops.
    assert.deepEqual(byId(p, p.tracks['autopilot-full'][n]).timeline.map((a) => a.id), want, `autopilot-full ${n}: the same stories, with no Shape`);
    assert.deepEqual(byId(p, p.tracks.classic[n]).timeline.map((a) => a.id), want.filter((id) => !id.endsWith('.stop') && !id.endsWith('.checks')), `classic ${n}: the same stories, with no Shape`);
  }
  assert.equal(byId(p, 'autopilot-build/P1-frontier/k1').unreviewedMerges, 6, 'one merge per task: 3 stories × 2 tasks');
  walk(p, (v, at) => { assert.notEqual(v, null, at); if (typeof v === 'number') assert.ok(Number.isSafeInteger(v), at); });
});

// TC-31, the model half
test('ready epics: the same goal with no ready epic is guessed, and every autopilot-build scenario is an estimate (TC-31)', () => {
  for (const inp of [withReady([], []), inputs()]) {
    const p = plan(inp, { calibrationVersion: 1 });
    assert.deepEqual(storiesOf(p), ['E1-S1', 'E1-S2', 'E1-S3', 'E1-S4', 'E1-S5', 'E2-S1', 'E2-S2', 'E2-S3', 'E2-S4']);
    const build = p.scenarios.filter((s) => s.track === 'autopilot-build');
    assert.equal(build.length, 18, '3 policies × 6 agent counts');
    assert.ok(build.every((s) => s.estimate === true));
    assert.ok(p.scenarios.every((s) => s.track === 'autopilot-build' || !('estimate' in s)));
    assert.deepEqual(['fastest', 'balanced', 'cheapest'].map((n) => byId(p, p.tracks['autopilot-full'][n]).timeMin), [4611, 4629, 4644]);
  }
  // an empty goal.epics and goal.covered plan exactly as missing ones, but for the inputs' sha
  assert.deepEqual(sansSha(plan(withReady([], []), { calibrationVersion: 1 })), sansSha(plan(inputs(), { calibrationVersion: 1 })));
});

test('ready epics: a mixed goal; Build holds only the ready lanes, classic and autopilot-full plan every item', () => {
  // EP-alpha takes #730 and #735; #772 is covered by a shipped epic; the other six items are not covered.
  const epics = [{ id: 'EP-alpha', refs: ['engine#730', 'engine#735'], stories: [{ id: 'EP-alpha-S01', repo: 'engine', ref: 'engine#730' }] }];
  const p = plan(withReady(epics, ['engine#730', 'engine#735', 'engine#772']), { calibrationVersion: 1 });
  assert.deepEqual(p.breakdown.epics.map((e) => [e.id, e.stories.map((s) => [s.id, s.ref])]), [
    ['EP-alpha', [['EP-alpha-S01', 'engine#730']]],
    ['E1', [['E1-S1', 'engine#780'], ['E1-S2', 'engine#781'], ['E1-S3', 'engine#784'], ['E1-S4', 'engine#778'], ['E1-S5', 'engine#785']]],
    ['E2', [['E2-S1', 'engine#788']]],
  ]);
  assert.ok(p.scenarios.every((s) => !('estimate' in s)), 'an epic is ready: Build is not an estimate');
  for (const n of ['fastest', 'cheapest', 'balanced']) {
    const b = byId(p, p.tracks['autopilot-build'][n]);
    assert.deepEqual(b.timeline.map((a) => a.id), ['EP-alpha-S01.T1.checks', 'EP-alpha-S01.T1.review', 'EP-alpha-S01.T1.stop',
      'EP-alpha-S01.T2.checks', 'EP-alpha-S01.T2.review', 'EP-alpha-S01.T2.stop', 'EP-alpha-S01.T2.work', 'EP-alpha-S01.spec', 'EP-alpha-S01.tasks', 'Z.deploy'],
    `${n}: Build leaves out the items that are not covered`);
    for (const t of ['autopilot-full', 'classic']) {
      const s = byId(p, p.tracks[t][n]);
      const ids = s.timeline.map((a) => a.id);
      assert.deepEqual(ids.filter((id) => SHAPE.test(id)), ['E1.epic', 'E1.epic-review', 'E1.stories', 'E1.stories-review',
        'E2.epic', 'E2.epic-review', 'E2.stories', 'E2.stories-review'], `${t} ${n}: Shape only for the guessed epics`);
      for (const st of ['EP-alpha-S01', 'E1-S1', 'E1-S2', 'E1-S3', 'E1-S4', 'E1-S5', 'E2-S1']) {
        assert.ok(ids.includes(`${st}.spec`) && ids.includes(`${st}.tasks`) && ids.includes(`${st}.T2.work`), `${t} ${n}: ${st}`);
      }
    }
  }
});

test('ready epics: route is read from the items that are not covered', () => {
  const inp = withReady([{ id: 'EP-alpha', refs: ['engine#730'], stories: [{ id: 'EP-alpha-S01', repo: 'engine', ref: 'engine#730' }] }], ['engine#730']);
  inp.goal.items[0].type = 'feature'; // engine#730, covered
  assert.equal(breakdown(inp).route, 'chore');
  inp.goal.items[1].type = 'feature'; // engine#735, not covered
  assert.equal(breakdown(inp).route, 'analysis-first');
});

test('ready epics: a story that names two repos is <story-id>@<repo> per lane; a story with one lane keeps its id', () => {
  const inp = withReady([{ id: 'EP-pay', refs: ['EP-pay-S01@engine', 'EP-pay-S01@site', 'EP-pay-S02'], stories: [
    { id: 'EP-pay-S02', repo: 'engine', ref: 'EP-pay-S02' },
    { id: 'EP-pay-S01', repo: 'site', ref: 'EP-pay-S01@site' },
    { id: 'EP-pay-S01', repo: 'engine', ref: 'EP-pay-S01@engine' },
  ] }], []);
  inp.goal.items = [{ ref: 'EP-pay-S01@engine', repo: 'engine', type: 'feature', priority: null },
    { ref: 'EP-pay-S01@site', repo: 'site', type: 'feature', priority: null }, { ref: 'EP-pay-S02', repo: 'engine', type: 'feature', priority: null }];
  inp.goal.covered.value = ['EP-pay-S01@engine', 'EP-pay-S01@site', 'EP-pay-S02'];
  const p = plan(inp, { calibrationVersion: 1 });
  assert.deepEqual(p.breakdown.epics, [{ id: 'EP-pay', stories: [
    { id: 'EP-pay-S01@engine', ref: 'EP-pay-S01@engine', repo: 'engine', tasks: 2 },
    { id: 'EP-pay-S01@site', ref: 'EP-pay-S01@site', repo: 'site', tasks: 2 },
    { id: 'EP-pay-S02', ref: 'EP-pay-S02', repo: 'engine', tasks: 2 },
  ] }]);
  const b = byId(p, p.tracks['autopilot-build'].balanced);
  for (const id of ['EP-pay-S01@engine.spec', 'EP-pay-S01@engine.T2.stop', 'EP-pay-S01@site.tasks', 'EP-pay-S01@site.T2.review', 'EP-pay-S02.spec']) {
    assert.ok(b.timeline.some((a) => a.id === id), id);
  }
  // The model reads the lanes, not the story file: with its engine lane built, the story has one lane left and keeps
  // its plain id, while its ref stays the item's.
  inp.goal.epics.value[0].stories = inp.goal.epics.value[0].stories.filter((s) => !(s.id === 'EP-pay-S01' && s.repo === 'engine'));
  assert.deepEqual(breakdown(inp).epics[0].stories.map((s) => [s.id, s.ref, s.repo]),
    [['EP-pay-S01', 'EP-pay-S01@site', 'site'], ['EP-pay-S02', 'EP-pay-S02', 'engine']]);
});

test('ready epics: an item in goal.covered and in no epic\'s refs adds no work', () => {
  // engine#772 is covered (its epic is shipped) but no ready epic takes it: the plan is the plan without it.
  const epics = [{ id: 'EP-alpha', refs: ['engine#730'], stories: [{ id: 'EP-alpha-S01', repo: 'engine', ref: 'engine#730' }] }];
  const withIt = withReady(epics, ['engine#730', 'engine#772']);
  const without = withReady(epics, ['engine#730']);
  without.goal.items = without.goal.items.filter((i) => i.ref !== 'engine#772');
  const a = sansSha(plan(withIt, { calibrationVersion: 1 }));
  assert.deepEqual(a, sansSha(plan(without, { calibrationVersion: 1 })));
  assert.ok(!a.breakdown.epics.some((e) => e.stories.some((s) => s.ref === 'engine#772')), 'engine#772 is in no story');
  // "Not covered" is "not in goal.covered": an item in no epic's refs and not covered is still guessed.
  const guessed = plan(withReady(epics, ['engine#730']), { calibrationVersion: 1 });
  assert.ok(guessed.breakdown.epics.some((e) => e.id.startsWith('E') && e.stories.some((s) => s.ref === 'engine#772')));
});

test('ready epics: a covered goal with a "not available" goal.epics reads as no ready epic', () => {
  const inp = inputs();
  inp.goal.epics = { value: NA, status: 'not-available', source: LEDGER };
  inp.goal.covered = { status: 'not-available', source: LEDGER };
  const p = plan(inp, { calibrationVersion: 1 });
  assert.equal(storiesOf(p).length, 9);
  assert.ok(p.scenarios.filter((s) => s.track === 'autopilot-build').every((s) => s.estimate === true));
});

test('guard: a malformed goal.epics throws', () => {
  const story = { id: 'EP-alpha-S01', repo: 'engine', ref: 'engine#730' };
  const cases = [
    [{ value: 'EP-alpha', status: 'measured' }, /goal\.epics must be a list/],
    [{ value: { id: 'EP-alpha' }, status: 'measured' }, /goal\.epics must be a list/],
    [{ value: [{ id: 'EP-alpha', refs: ['engine#730'], stories: [] }], status: 'measured' }, /EP-alpha has no stories/],
    [{ value: [{ id: 'EP-alpha', refs: ['engine#730'] }], status: 'measured' }, /EP-alpha has no stories/],
    [{ value: [{ id: 7, refs: [], stories: [story] }], status: 'measured' }, /each epic needs an id that is a string/],
    [{ value: [null], status: 'measured' }, /each epic needs an id that is a string/],
    [{ value: [{ id: 'EP-alpha', refs: 'engine#730', stories: [story] }], status: 'measured' }, /refs of EP-alpha must be a list of strings/],
    [{ value: [{ id: 'EP-alpha', refs: [730], stories: [story] }], status: 'measured' }, /refs of EP-alpha must be a list of strings/],
    [{ value: [{ id: 'EP-alpha', refs: [], stories: [{ ...story, repo: 3 }] }], status: 'measured' }, /each story of EP-alpha needs an id, a repo and a ref that are strings/],
    [{ value: [{ id: 'EP-alpha', refs: [], stories: [{ id: 'EP-alpha-S01', repo: 'engine' }] }], status: 'measured' }, /each story of EP-alpha needs/],
    [{ value: [{ id: 'EP-alpha', refs: [], stories: [story, { ...story }] }], status: 'measured' }, /the lane EP-alpha-S01@engine is listed twice/],
    // Ids that would clash with each other or with a guessed epic (E<n>) or story (E<n>-S<n>).
    [{ value: [{ id: 'EP-alpha', refs: [], stories: [story] }, { id: 'EP-alpha', refs: [], stories: [{ ...story, id: 'EP-alpha-S02' }] }], status: 'measured' }, /the epic EP-alpha is listed twice/],
    [{ value: [{ id: 'E1', refs: [], stories: [{ ...story, id: 'E1-S9' }] }], status: 'measured' }, /E1 is the form of a guessed epic's id/],
    [{ value: [{ id: 'EP-alpha', refs: [], stories: [{ ...story, id: 'E1-S1' }] }], status: 'measured' }, /E1-S1 is the form of a guessed story's id/],
  ];
  for (const [field, err] of cases) {
    const inp = inputs();
    inp.goal.epics = field;
    assert.throws(() => breakdown(inp), err, JSON.stringify(field));
    assert.throws(() => plan(inp), err, JSON.stringify(field));
  }
});

test('guard: a malformed goal.covered throws', () => {
  const cases = [
    [{ value: 'engine#730', status: 'measured' }, /goal\.covered must be a list/],
    [{ value: [730], status: 'measured' }, /goal\.covered: each ref must be a string/],
    [{ value: ['engine#1'], status: 'measured' }, /goal\.covered: engine#1 is not one of the goal's items/],
  ];
  for (const [field, err] of cases) {
    const inp = inputs();
    inp.goal.covered = field;
    assert.throws(() => breakdown(inp), err, JSON.stringify(field));
    assert.throws(() => plan(inp), err, JSON.stringify(field));
  }
});

// ---- R12: per-activity budgets (EP-autopilot-run-S05 T11) ----
const AGENT_KINDS = ['author', 'spec', 'tasks', 'work', 'checks', 'agent-gate', 'agent-review'];
const workTime = (s) => s.timeline.filter((a) => AGENT_KINDS.includes(a.kind)).reduce((n, a) => n + a.finish - a.start, 0);
const codeUnitSorted = (ids) => ids.every((id, i) => i === 0 || ids[i - 1] < id);

// TC-32
test('budgets: each named scenario has whole-number budgets, sorted by id, summing to its cost and work time (TC-32)', () => {
  // [track, pick, scenario, timeMin, cost, entries, work time]: typed literals, pinned from a reviewed run (one story of Build balanced, two ready epics: 180 + 175 + 2 × 33 = 421 min, each 33 now checks 10 + review 23, 11,243,444 µ$, × 3 stories)
  // EP-autopilot-run-budgets-S01 T08: task 1's `.work` entry is now two, `.spec` and `.tasks`, so each lane has one
  // entry more (worked example 9 lanes: 36 → 45, 44 → 53, 22 → 31; two ready epics 3 lanes: 12 → 15, 6 → 9). The cost
  // and the work time do not move. Only the classic fastest's finish moves, 4660 → 4688 (the worked-example test above).
  // T09: on the Autopilot tracks every task gains a `.checks` entry, 2 per lane (worked example 9 lanes: 45 → 63,
  // 53 → 71; two ready epics 3 lanes: 15 → 21). Its minutes come out of the review, so the work time does not move.
  // T10: the work time column is now also the scenario's own `workTimeMin` (R7), so it is read both ways below.
  const goals = [
    ['worked example', inputs(), [
      ['autopilot-build', 'fastest', 'autopilot-build/P1-frontier/k6', 4515, 156430305, 63, 3735],
      ['autopilot-build', 'balanced', 'autopilot-build/P2-tiered/k6', 4533, 101190996, 63, 3789],
      ['autopilot-build', 'cheapest', 'autopilot-build/P3-lean/k6', 4548, 80433360, 63, 3834],
      ['autopilot-full', 'fastest', 'autopilot-full/P1-frontier/k6', 4611, 190299289, 71, 3927],
      ['autopilot-full', 'balanced', 'autopilot-full/P2-tiered/k6', 4629, 133529900, 71, 3981],
      ['autopilot-full', 'cheapest', 'autopilot-full/P3-lean/k6', 4644, 97367852, 71, 4026],
      ['classic', 'fastest', 'classic/classic-today/k3', 4688, 173468409, 31, 3241],
    ]],
    ['two ready epics', withReady(TWO_READY, NINE), [
      ['autopilot-build', 'fastest', 'autopilot-build/P1-frontier/k3', 3878, 52143435, 21, 1245],
      ['autopilot-build', 'balanced', 'autopilot-build/P2-tiered/k3', 3884, 33730332, 21, 1263],
      ['autopilot-build', 'cheapest', 'autopilot-build/P3-lean/k3', 3889, 26811120, 21, 1278],
      ['autopilot-full', 'fastest', 'autopilot-full/P1-frontier/k3', 3878, 52143435, 21, 1245],
      ['classic', 'fastest', 'classic/classic-today/k3', 4048, 47553195, 9, 1047],
    ]],
  ];
  for (const [goal, inp, rows] of goals) {
    const p = plan(inp, { calibrationVersion: 1 });
    for (const [track, pick, id, timeMin, cost, entries, work] of rows) {
      const at = `${goal} ${track} ${pick}`;
      assert.equal(p.tracks[track][pick], id, at);
      const s = byId(p, id);
      assert.deepEqual([s.timeMin, s.costMicroUsd.total, Object.keys(s.budgets).length, workTime(s), s.workTimeMin], [timeMin, cost, entries, work, work], at);
    }
    for (const track of TRACKS) {
      for (const s of named(p, track)) {
        const at = `${goal} ${s.id}`;
        const ids = Object.keys(s.budgets);
        assert.ok(codeUnitSorted(ids), `${at}: sorted by id`);
        assert.deepEqual(ids, s.timeline.filter((a) => AGENT_KINDS.includes(a.kind)).map((a) => a.id), `${at}: one per agent activity`);
        for (const b of Object.values(s.budgets)) {
          assert.deepEqual(Object.keys(b).sort(), ['costMicroUsd', 'timeMin'], at);
          assert.ok(Number.isSafeInteger(b.costMicroUsd) && b.costMicroUsd >= 0 && Number.isSafeInteger(b.timeMin) && b.timeMin >= 0, at);
        }
        const all = Object.values(s.budgets);
        assert.equal(all.reduce((n, b) => n + b.costMicroUsd, 0), s.costMicroUsd.total, `${at}: the costs sum to the cost`);
        assert.equal(all.reduce((n, b) => n + b.timeMin, 0), workTime(s), `${at}: the times sum to the work time`);
        assert.equal(all.reduce((n, b) => n + b.timeMin, 0), s.workTimeMin, `${at}: the times sum to workTimeMin`);
      }
      for (const s of p.scenarios.filter((x) => x.track === track && !x.timeline)) assert.equal(s.budgets, undefined, `${goal} ${s.id}: not named, no budgets`);
    }
  }
  // one entry, typed: a ready epic's first task, on Build balanced. It was one `.T1.work` of 5,306,791 µ$ and 180 min;
  // split at 667‰: `.spec` ⌊180 × 667 ÷ 1000⌋ = 120 min and ⌊5,306,791 × 667 ÷ 1000⌋ = 3,539,629 µ$ (P2 plans and
  // builds on Claude, so it is all one pool), `.tasks` the rest, 60 min and 1,767,162 µ$.
  const b = byId(plan(withReady(TWO_READY, NINE), { calibrationVersion: 1 }), 'autopilot-build/P2-tiered/k3').budgets;
  assert.equal(b['EP-alpha-S01.T1.work'], undefined, 'task 1 is the planning task');
  assert.deepEqual(b['EP-alpha-S01.spec'], { costMicroUsd: 3539629, timeMin: 120 });
  assert.deepEqual(b['EP-alpha-S01.tasks'], { costMicroUsd: 1767162, timeMin: 60 });
  // T09: the review's 33 minutes (CI 10 and the review 23) are two entries: `.checks` 10 min at no cost, the review 23.
  assert.deepEqual(b['EP-alpha-S01.T1.checks'], { costMicroUsd: 0, timeMin: 10 });
  assert.deepEqual(b['EP-alpha-S01.T1.review'], { costMicroUsd: 382520, timeMin: 23 });
  assert.equal(b['EP-alpha-S01.T1.stop'], undefined, 'the owner\'s stop is not an agent activity');
});

// TC-92
test('budgets: a named scenario whose cost or time is not available has budgets "not available" (TC-92)', () => {
  const noReview = inputs();
  noReview.tokens.review = { value: NA, status: 'not-available', source: 'no Codex sessions' };
  const p = plan(noReview);
  for (const track of ['autopilot-build', 'autopilot-full']) {
    for (const s of named(p, track)) {
      assert.equal(s.costMicroUsd.total, NA, s.id);
      assert.equal(s.budgets, NA, `${s.id}: cost not available`);
    }
  }
  for (const s of named(p, 'classic')) {
    assert.equal(typeof s.costMicroUsd.total, 'number', s.id);
    assert.equal(Object.values(s.budgets).reduce((n, b) => n + b.costMicroUsd, 0), s.costMicroUsd.total, `${s.id}: whole-number budgets`);
  }
  const noDeploy = inputs();
  noDeploy.durations.deployWait.status = 'not-available';
  for (const track of TRACKS) {
    for (const s of named(plan(noDeploy), track)) {
      assert.equal(s.timeMin, NA, s.id);
      assert.equal(s.budgets, NA, `${s.id}: time not available`);
    }
  }
});

// ---- EP-autopilot-run-budgets-S01 T08: the planning task (R1 to R4, R3a, R6) ----
const V2_SHA = '1492562c6b73d83daef00694ce724cc27aecc84e33f694391f7a10060eb415bb';
const lanesOf = (p) => p.breakdown.epics.flatMap((e) => e.stories);
const sumOf = (budgets, prefix, key) => Object.entries(budgets).filter(([id]) => id.startsWith(prefix)).reduce((n, [, b]) => n + b[key], 0);
const budgetTime = (s) => Object.values(s.budgets).reduce((n, b) => n + b.timeMin, 0); // R14a: a /2 plan's work time
// The named scenario of one track and policy (each of the worked example's 7 has one).
const namedOf = (p, track, policy) => named(p, track).find((s) => s.policy === policy);

// TC-95
test('planning task: .spec then .tasks in place of T1.work, and cost, risk and work time equal the frozen /2 golden (TC-95)', () => {
  // The frozen /2 golden first, so a rebuild cannot change it.
  const v2Text = fs.readFileSync(new URL('./fixtures/autopilot/plan-v2.json', import.meta.url), 'utf8');
  assert.equal(hex(v2Text), V2_SHA, 'plan-v2.json is the frozen /2 golden');
  const v2 = JSON.parse(v2Text);
  assert.equal(v2.formulaVersion, 'autopilot-model/2');
  const p = plan(inputs(), { calibrationVersion: 1 });
  // The ids and kinds, on every named scenario.
  for (const track of TRACKS) {
    for (const s of named(p, track)) {
      const at = Object.fromEntries(s.timeline.map((a) => [a.id, a]));
      for (const { id } of lanesOf(p)) {
        const spec = at[`${id}.spec`], tasks = at[`${id}.tasks`], review = at[`${id}.T1.review`];
        assert.equal(spec?.kind, 'spec', `${s.id}: ${id}.spec`);
        assert.equal(tasks?.kind, 'tasks', `${s.id}: ${id}.tasks`);
        assert.equal(at[`${id}.T1.work`], undefined, `${s.id}: no ${id}.T1.work`);
        assert.ok(review, `${s.id}: ${id}.T1.review stays`);
        assert.equal(Boolean(at[`${id}.T1.stop`]), isAuto(s), `${s.id}: ${id}.T1.stop on the Autopilot tracks only`);
        assert.ok(spec.finish <= tasks.start && tasks.finish <= review.start, `${s.id}: ${id}: spec, then tasks, then the review`);
      }
    }
  }
  // Every scenario's cost (each pool) and risk, against /2.
  assert.deepEqual(p.scenarios.map((s) => s.id), v2.scenarios.map((s) => s.id));
  // T10: /2 has no `workTimeMin`; its work time is its named scenario's budget minutes (R14a), the same for every k
  // of one track and policy. Every /3 scenario's `workTimeMin` must equal it.
  assert.ok(v2.scenarios.every((o) => !('workTimeMin' in o)), 'the frozen /2 golden has no workTimeMin');
  for (const s of p.scenarios) {
    const o = v2.scenarios.find((x) => x.id === s.id);
    assert.equal(s.workTimeMin, budgetTime(namedOf(v2, s.track, s.policy)), `${s.id}: workTimeMin is the /2 work time`);
    assert.deepEqual(s.costMicroUsd, o.costMicroUsd, `${s.id}: cost`);
    assert.equal(s.riskScore, o.riskScore, `${s.id}: risk (the attempts are counted once, on .tasks)`);
    assert.equal(s.ownerActionsPermille, o.ownerActionsPermille, `${s.id}: owner actions`);
    assert.equal(s.unreviewedMerges, o.unreviewedMerges, `${s.id}: unreviewed merges`);
    // the variance split adds up along the critical chain: the p90 margin is the /2 one
    assert.equal(s.timeP90Min - s.timeMin, o.timeP90Min - o.timeMin, `${s.id}: the p90 margin`);
  }
  // No pick and no Pareto set moves.
  assert.deepEqual(p.tracks, v2.tracks, 'the picks and the Pareto sets equal /2');
  // Each track and policy's work time, and each lane's cost and work time, on the named scenarios.
  let groups = 0;
  for (const track of TRACKS) {
    for (const policy of [...new Set(p.scenarios.filter((s) => s.track === track).map((s) => s.policy))]) {
      const now = namedOf(p, track, policy), then = namedOf(v2, track, policy);
      assert.ok(now && then, `${track}/${policy} has a named scenario`);
      groups++;
      assert.equal(budgetTime(now), budgetTime(then), `${track}/${policy}: work time`);
      assert.equal(now.workTimeMin, budgetTime(then), `${track}/${policy}: workTimeMin`);
      for (const { id } of lanesOf(p)) {
        for (const key of ['costMicroUsd', 'timeMin']) {
          assert.equal(sumOf(now.budgets, `${id}.`, key), sumOf(then.budgets, `${id}.`, key), `${now.id}: ${id} ${key}`);
        }
      }
    }
  }
  assert.equal(groups, 7, '3 + 3 + 1 tracks and policies');
});

// TC-96: the expected numbers are worked out here from the inputs, the /2 way (one task 1 of `d`, `v36`, `E`).
const expectDur = (t, E) => { const six = t.a + 4 * t.m + t.b; return { d: Math.floor(six * E / 6000), v36: Math.floor((t.b - t.a) * (t.b - t.a) * E * E / 1_000_000) }; };
function task1Of(inp, pol) {
  const r = inp.rates, f = (tier) => (tier === 'sonnet' ? r.sonnetReworkFactor.value : 1);
  const E = attempts(r.rework.implement.value * f(pol.build) + r.rework.tasks.value * f(pol.plan));
  return { E, ...expectDur(inp.durations.taskWork.value, E) };
}
const policiesOf = (inp, track) => (track === 'classic' ? [inp.classicPolicy] : inp.policies);

test('planning task: through activitiesOf, .spec takes the share at 1‰ and 999‰, .tasks the rest and the attempts (TC-96)', () => {
  const v2 = JSON.parse(fs.readFileSync(new URL('./fixtures/autopilot/plan-v2.json', import.meta.url), 'utf8'));
  for (const share of [1, 999]) {
    const inp = inputs();
    inp.rates.specSharePermille.value = share;
    for (const track of TRACKS) {
      for (const pol of policiesOf(inp, track)) {
        const acts = activitiesOf(inp, track, pol.id);
        assert.deepEqual(acts.map((a) => a.id), acts.map((a) => a.id).slice().sort(), 'sorted by id');
        const by = Object.fromEntries(acts.map((a) => [a.id, a]));
        const t1 = task1Of(inp, pol);
        assert.ok(t1.d >= 2, 'the worked example\'s task 1 is longer than 1 minute');
        const old = namedOf(v2, track, pol.id).budgets; // the /2 task 1's cost, both pools together
        for (const lane of breakdown(inp).epics.flatMap((e) => e.stories)) {
          const at = `${share}‰ ${track}/${pol.id} ${lane.id}`;
          const spec = by[`${lane.id}.spec`], tasks = by[`${lane.id}.tasks`];
          assert.equal(by[`${lane.id}.T1.work`], undefined, at);
          // the minutes: ⌊d × share ÷ 1000⌋, at least 1 (at 1‰ it is ⌊177 × 1 ÷ 1000⌋ = 0, raised to 1)
          const d = Math.max(Math.floor(t1.d * share / 1000), 1);
          assert.deepEqual([spec.d, tasks.d], [d, t1.d - d], `${at}: d`);
          assert.ok(spec.d >= 1 && tasks.d >= 1, at);
          // the variance, with no floor
          const v = Math.floor(t1.v36 * share / 1000);
          assert.deepEqual([spec.v36, tasks.v36], [v, t1.v36 - v], `${at}: v36`);
          // only .tasks has the attempts
          assert.equal(spec.E, null, `${at}: .spec has no attempts`);
          assert.equal(tasks.E, t1.E, `${at}: .tasks has task 1's attempts`);
          for (const a of [spec, tasks]) {
            assert.equal(a.agent, true, at);
            assert.equal(a.repo, lane.repo, at);
            assert.equal(a.merge, false, at);
          }
          // the cost: each pool split ⌊c × share ÷ 1000⌋ / the rest, and the two together the /2 task 1's
          for (const pool of ['claude', 'openai']) {
            const c = spec.cost[pool] + tasks.cost[pool];
            assert.equal(spec.cost[pool], Math.floor(c * share / 1000), `${at}: ${pool}`);
          }
          assert.equal(spec.cost.claude + spec.cost.openai + tasks.cost.claude + tasks.cost.openai,
            old[`${lane.id}.T1.work`].costMicroUsd, `${at}: the /2 task 1's cost`);
        }
      }
    }
  }
  // Reading 2: a 1-minute task 1 gives .spec 0 and .tasks 1 (the 1-minute floor applies from 2 minutes).
  const one = inputs();
  one.durations.taskWork.value = { a: 1, m: 1, b: 1 }; // ⌊6 × 1042 ÷ 6000⌋ = 1
  const acts = activitiesOf(one, 'classic', 'classic-today');
  assert.equal(task1Of(one, one.classicPolicy).d, 1);
  for (const lane of breakdown(one).epics.flatMap((e) => e.stories)) {
    assert.deepEqual(acts.filter((a) => a.id.startsWith(`${lane.id}.`) && ['spec', 'tasks'].includes(a.kind)).map((a) => [a.kind, a.d]),
      [['spec', 0], ['tasks', 1]], lane.id);
  }
  // A track or a policy the inputs do not hold is refused.
  assert.throws(() => activitiesOf(inputs(), 'classic', 'P1-frontier'), /no policy P1-frontier on the classic track/);
  assert.throws(() => activitiesOf(inputs(), 'autopilot', 'P1-frontier'), /no track autopilot/);
});

// TC-96, the edges: the 1-minute floor at exactly 2 minutes, the variance with no floor, both cost pools, and a
// share that is not available. The first lane of the worked example stands for every lane.
const firstPair = (inp, track, pol) => {
  const lane = breakdown(inp).epics[0].stories[0].id;
  const by = Object.fromEntries(activitiesOf(inp, track, pol).map((a) => [a.id, a]));
  return [by[`${lane}.spec`], by[`${lane}.tasks`]];
};
test('planning task: the floor at 2 minutes, no floor on the variance, each cost pool split, and "not available" (TC-96)', () => {
  // ⌊6 × 2 × 1042 ÷ 6000⌋ = 2 minutes at share 1‰: ⌊2 × 1 ÷ 1000⌋ = 0, raised to 1, so .spec 1 and .tasks 1.
  const two = inputs();
  two.durations.taskWork.value = { a: 2, m: 2, b: 2 };
  two.rates.specSharePermille.value = 1;
  assert.deepEqual(firstPair(two, 'classic', 'classic-today').map((a) => a.d), [1, 1]);
  // {1, 2, 9}: d 3, v36 69; at 1‰ the minutes get the floor (1) and the variance does not (0).
  const v = inputs();
  v.durations.taskWork.value = { a: 1, m: 2, b: 9 };
  v.rates.specSharePermille.value = 1;
  assert.deepEqual(firstPair(v, 'classic', 'classic-today').map((a) => [a.d, a.v36]), [[1, 0], [2, 69]]);
  // An OpenAI build model, so task 1 has cost in both pools. The /2 task 1 is claude 2,407,693 µ$ and openai
  // 6,193,077 µ$; at 667‰ .spec gets ⌊2,407,693 × 667 ÷ 1000⌋ = 1,605,931 and ⌊6,193,077 × 667 ÷ 1000⌋ = 4,130,782.
  const oa = inputs();
  oa.prices['gpt-build'] = { value: { vendor: 'openai', input: 17, cacheWrite: 23, cacheRead: 3, output: 91, cachedInput: 1 }, status: 'published' };
  oa.policies.push({ id: 'A-oa-build', plan: 'opus', build: 'gpt-build', review: 'opus' });
  assert.deepEqual(firstPair(oa, 'autopilot-full', 'A-oa-build').map((a) => a.cost),
    [{ claude: 1605931, openai: 4130782 }, { claude: 801762, openai: 2062295 }]);
  // A share that is missing reads "not available" in the test view too.
  const na = inputs();
  delete na.rates.specSharePermille;
  const [spec] = firstPair(na, 'classic', 'classic-today');
  assert.deepEqual([spec.d, spec.v36, spec.cost], ['not available', 'not available', { claude: 'not available', openai: 'not available' }]);
});

// R3a
test('planning task: activitiesOf is for tests only: not on the page, and plan() does not call it', async () => {
  const { MODEL_LINE } = await import('./auto/report.mjs');
  assert.doesNotMatch(MODEL_LINE, /activitiesOf/, 'the page is not given it');
  const src = fs.readFileSync(MODEL, 'utf8');
  const body = src.slice(src.indexOf('export function plan('), src.indexOf('\n}\n', src.indexOf('export function plan(')));
  assert.ok(body.length > 0);
  assert.doesNotMatch(body, /activitiesOf/, 'plan() does not call it'); // and the golden byte test shows the plan is unchanged
  // It agrees with the plan: the budgets of a named scenario are its agent activities' cost and minutes.
  const p = plan(inputs(), { calibrationVersion: 1 });
  const s = byId(p, p.tracks['autopilot-build'].balanced);
  const acts = activitiesOf(inputs(), s.track, s.policy).filter((a) => a.agent);
  assert.deepEqual(Object.fromEntries(acts.map((a) => [a.id, { costMicroUsd: a.cost.claude + a.cost.openai, timeMin: a.d }])), s.budgets);
});

// TC-101, the model half
test('the share input: the fixture holds 667, provisional; 0 and 1000 throw; missing or not available makes time and cost "not available" (TC-101)', () => {
  const f = inputs().rates.specSharePermille;
  assert.equal(f.value, 667);
  assert.equal(f.status, 'provisional');
  for (const bad of [0, 1000, 2.5, -1, '667']) {
    const inp = inputs();
    inp.rates.specSharePermille.value = bad;
    assert.throws(() => plan(inp), /^Error: model: rates\.specSharePermille must be a whole number from 1 to 999$/, String(bad));
    assert.throws(() => activitiesOf(inp, 'classic', 'classic-today'), /specSharePermille must be a whole number from 1 to 999/, String(bad));
  }
  for (const v of [1, 999]) {
    const inp = inputs();
    inp.rates.specSharePermille.value = v;
    assert.doesNotThrow(() => plan(inp), String(v));
  }
  const cases = [
    ['missing', (i) => { delete i.rates.specSharePermille; }],
    ['the status', (i) => { i.rates.specSharePermille.status = 'not-available'; }],
    ['the word', (i) => { i.rates.specSharePermille.value = NA; }],
  ];
  for (const [name, change] of cases) {
    const inp = inputs();
    change(inp);
    const p = plan(inp, { calibrationVersion: 1 });
    for (const s of p.scenarios) {
      const at = `${name}: ${s.id}`;
      for (const v of [s.timeMin, s.timeP90Min, s.workTimeMin, s.hardStopAt.timeMin, s.hardStopAt.costMicroUsd,
        s.costMicroUsd.claude, s.costMicroUsd.openai, s.costMicroUsd.total]) assert.equal(v, NA, at);
      assert.equal(typeof s.riskScore, 'number', `${at}: risk does not read the share`);
      if (s.timeline) assert.equal(s.budgets, NA, `${at}: budgets`);
    }
    for (const t of TRACKS) assert.equal(Object.keys(p.tracks[t]).sort().join(), 'balanced,cheapest,fastest,pareto', `${name}: ${t}`);
    walk(p, (v, at) => assert.ok(v !== null && !Number.isNaN(v), `${name}: ${at}`));
  }
});

// ---- EP-autopilot-run-budgets-S01 T09: the checks activity (R5, R6 for `checks`) ----
// The /2 review's d and v36 are worked out here from the inputs: expectDur(agentPrReview + ci, 1000).
const sum3 = (x, y) => ({ a: x.a + y.a, m: x.m + y.m, b: x.b + y.b });
const workOf = (lane, k) => (k === 1 ? `${lane}.tasks` : `${lane}.T${k}.work`); // task 1's work is its `.tasks`

// TC-98, through activitiesOf: the checks' fields, and the review keeps the rest
test('checks: on the Autopilot tracks every task has .checks, the CI time, cut out of its review; classic has none (TC-98)', () => {
  const v2 = JSON.parse(fs.readFileSync(new URL('./fixtures/autopilot/plan-v2.json', import.meta.url), 'utf8'));
  const three = inputs();
  three.sizing.tasksPerStory.value = { a: 3, m: 3, b: 3 }; // 3 tasks, so a task after T2 is checked too
  // A CI whose mean is not its middle value ({7, 13, 40}: d ⌊99 ÷ 6⌋ = 16), and a CI of no time (d 0: the review
  // keeps all of it), so a model that takes `m`, or a 1-minute floor, cannot pass.
  const skew = inputs();
  skew.durations.ci.value = { a: 7, m: 13, b: 40 };
  const none = inputs();
  none.durations.ci.value = { a: 0, m: 0, b: 0 };
  for (const [name, inp] of [['worked example', inputs()], ['3 tasks', three], ['ci {7, 13, 40}', skew], ['ci {0, 0, 0}', none]]) {
    const D = inp.durations;
    const ci = expectDur(D.ci.value, 1000); // { a: 5, m: 10, b: 20 }: d ⌊65 ÷ 6⌋ = 10, v36 15² = 225
    const old = expectDur(sum3(D.agentPrReview.value, D.ci.value), 1000); // {15, 30, 65}: d ⌊200 ÷ 6⌋ = 33, v36 50² = 2500
    if (name === 'worked example') assert.deepEqual([ci, old], [{ d: 10, v36: 225 }, { d: 33, v36: 2500 }]);
    if (name === 'ci {7, 13, 40}') assert.deepEqual(ci, { d: 16, v36: 1089 });
    if (name === 'ci {0, 0, 0}') assert.deepEqual(ci, { d: 0, v36: 0 });
    const tasks = breakdown(inp).tasksPerStory;
    for (const track of TRACKS) {
      for (const pol of policiesOf(inp, track)) {
        const acts = activitiesOf(inp, track, pol.id);
        const by = Object.fromEntries(acts.map((a) => [a.id, a]));
        if (track === 'classic') {
          assert.deepEqual(acts.filter((a) => a.kind === 'checks' || a.id.endsWith('.checks')), [], `${name} classic: no checks`);
          continue;
        }
        const then = name === 'worked example' ? namedOf(v2, track, pol.id).budgets : null;
        let n = 0;
        for (const lane of breakdown(inp).epics.flatMap((e) => e.stories)) {
          for (let k = 1; k <= tasks; k++) {
            const at = `${name} ${track}/${pol.id} ${lane.id}.T${k}`;
            const checks = by[`${lane.id}.T${k}.checks`], review = by[`${lane.id}.T${k}.review`];
            assert.ok(checks && review, at);
            n++;
            assert.deepEqual(
              { kind: checks.kind, repo: checks.repo, agent: checks.agent, d: checks.d, v36: checks.v36, E: checks.E, cost: checks.cost, merge: checks.merge },
              { kind: 'checks', repo: null, agent: true, d: ci.d, v36: ci.v36, E: null, cost: { claude: 0, openai: 0 }, merge: false }, at);
            // the review keeps the rest of the /2 review, and its merge
            assert.deepEqual([review.d + checks.d, review.v36 + checks.v36], [old.d, old.v36], `${at}: checks + review = the /2 review`);
            assert.equal(review.kind, 'agent-review', at);
            assert.equal(review.merge, true, `${at}: the review merges`);
            if (then) assert.equal(checks.d + review.d, then[`${lane.id}.T${k}.review`].timeMin, `${at}: the /2 golden's review minutes`);
          }
        }
        assert.equal(acts.filter((a) => a.kind === 'checks').length, n, `${name} ${track}/${pol.id}: one checks per task, no other`);
      }
    }
  }
});

// TC-98, through the timeline: the order, on every named scenario
test('checks: on every named Autopilot scenario each task\'s .checks runs after its work and before its review (TC-98)', () => {
  const p = plan(inputs(), { calibrationVersion: 1 });
  const ciD = expectDur(inputs().durations.ci.value, 1000).d; // 10
  for (const track of TRACKS) {
    for (const s of named(p, track)) {
      const at = Object.fromEntries(s.timeline.map((a) => [a.id, a]));
      if (!isAuto(s)) {
        assert.ok(s.timeline.every((a) => a.kind !== 'checks'), `${s.id}: classic has no checks`);
        assert.ok(!Object.keys(s.budgets).some((id) => id.endsWith('.checks')), `${s.id}: and no checks budget`);
        continue;
      }
      for (const { id, tasks } of lanesOf(p)) {
        for (let k = 1; k <= tasks; k++) {
          const work = at[workOf(id, k)], checks = at[`${id}.T${k}.checks`], review = at[`${id}.T${k}.review`];
          assert.equal(checks?.kind, 'checks', `${s.id}: ${id}.T${k}.checks`);
          assert.ok(work.finish <= checks.start && checks.finish <= review.start, `${s.id}: ${id}.T${k}: work, then checks, then the review`);
          assert.equal(checks.finish - checks.start, ciD, `${s.id}: ${id}.T${k}: CI takes ${ciD} minutes`);
          assert.deepEqual(s.budgets[`${id}.T${k}.checks`], { costMicroUsd: 0, timeMin: ciD }, `${s.id}: ${id}.T${k}: the checks budget`);
        }
      }
    }
  }
});

// TC-98: the p90 moves only where the finish time moves. The T08 plan (the golden before this task) is pinned here
// by its finish times, k1 to k6 per track and policy; its p90 margin (timeP90Min − timeMin) was /2's on every
// scenario (TC-95 held on it), so its p90 is its finish time plus /2's margin.
test('checks: timeP90Min moves only where timeMin moves, against the T08 plan (TC-98)', () => {
  const T08 = {
    'autopilot-build/P1-frontier': [7170, 5312, 4680, 4562, 4548, 4515],
    'autopilot-build/P2-tiered': [7224, 5338, 4698, 4578, 4566, 4533],
    'autopilot-build/P3-lean': [7269, 5361, 4713, 4589, 4581, 4548],
    'autopilot-full/P1-frontier': [7362, 5408, 4776, 4658, 4644, 4611],
    'autopilot-full/P2-tiered': [7416, 5434, 4794, 4674, 4662, 4629],
    'autopilot-full/P3-lean': [7461, 5457, 4809, 4685, 4677, 4644],
    'classic/classic-today': [6794, 5240, 4688, 4688, 4688, 4688],
  };
  const v2 = JSON.parse(fs.readFileSync(new URL('./fixtures/autopilot/plan-v2.json', import.meta.url), 'utf8'));
  const p = plan(inputs(), { calibrationVersion: 1 });
  assert.equal(p.scenarios.length, 42);
  const moved = [];
  for (const s of p.scenarios) {
    const o = v2.scenarios.find((x) => x.id === s.id);
    const margin = o.timeP90Min - o.timeMin;
    const tm = T08[`${s.track}/${s.policy}`][s.agents - 1], p90 = tm + margin;
    assert.equal(s.timeP90Min - s.timeMin, margin, `${s.id}: the p90 margin is unchanged`);
    assert.equal(s.timeP90Min === p90, s.timeMin === tm, `${s.id}: the p90 moves only where the finish time moves`);
    assert.equal(s.timeP90Min - p90, s.timeMin - tm, `${s.id}: and by as much`);
    if (s.timeMin !== tm) moved.push(`${s.id} ${tm}→${s.timeMin}`);
  }
  // A task's review is now two activities, `.checks` then the review. The scheduler ranks a `.checks` by its review's
  // latest finish, so the pair stays together and no schedule of the worked example moves: every finish time is T08's.
  assert.deepEqual(moved, []);
});

// The pair stays together with 1 agent too. With 2 issues of 2 tasks each, ranking `.checks` by its own latest finish
// made every k1 Autopilot schedule 5 minutes later than T08 (for example autopilot-build/P1-frontier/k1 4270, not
// 4265): a waiting `.checks` went ahead of a ready review. Ranked by its review's latest finish, each is T08's value.
test('checks: a .checks is ranked by its review, so with 1 agent the finish time is T08\'s (TC-98)', () => {
  const inp = inputs();
  inp.goal.items = inp.goal.items.slice(0, 2);
  inp.sizing.tasksPerStory.value = { a: 2, m: 2, b: 2 };
  const at = Object.fromEntries(plan(inp, { calibrationVersion: 1 }).scenarios.filter((s) => s.agents === 1 && isAuto(s)).map((s) => [s.id, s.timeMin]));
  assert.deepEqual(at, {
    'autopilot-build/P1-frontier/k1': 4265, 'autopilot-build/P2-tiered/k1': 4277, 'autopilot-build/P3-lean/k1': 4287,
    'autopilot-full/P1-frontier/k1': 4361, 'autopilot-full/P2-tiered/k1': 4373, 'autopilot-full/P3-lean/k1': 4383,
  });
});

// The pair stays together on a tie too: ties go to the review's id, so a story whose id begins with another story's
// task id cannot get in between (story `A.T1.checks` makes `A.T1.checks.spec`, which sorts between story A's
// `A.T1.checks` and `A.T1.review`). With the activity's own
// id as the tie-break, each k2 Autopilot schedule here was 10 minutes later than T08 (4275, not 4265).
test('checks: a story id that sorts between a .checks and its review does not split the pair (TC-98)', () => {
  const refs = inputs().goal.items.map((x) => x.ref);
  const inp = withReady([{ id: 'EP-q', refs, stories: ['A', 'A.T1', 'A.T1.checks', 'A.T1.review'].map((id, j) => ({ id, repo: 'engine', ref: refs[j] })) }], refs);
  inp.sizing.tasksPerStory.value = { a: 2, m: 2, b: 2 };
  const at = Object.fromEntries(plan(inp, { calibrationVersion: 1 }).scenarios.filter((s) => s.agents === 2 && isAuto(s)).map((s) => [s.id, s.timeMin]));
  assert.deepEqual(at, {
    'autopilot-build/P1-frontier/k2': 4265, 'autopilot-build/P2-tiered/k2': 4277, 'autopilot-build/P3-lean/k2': 4287,
    'autopilot-full/P1-frontier/k2': 4265, 'autopilot-full/P2-tiered/k2': 4277, 'autopilot-full/P3-lean/k2': 4287,
  });
});

// ---- EP-autopilot-run-budgets-S01 T10: work time and the hard stop (R7, R8) ----
const AGENT_KIND_SET = new Set(AGENT_KINDS);
const agentMinutes = (inp, track, policy) => activitiesOf(inp, track, policy).filter((a) => AGENT_KIND_SET.has(a.kind)).reduce((n, a) => n + a.d, 0);

// TC-99
test('work time: workTimeMin is the agent kinds\' minutes, the same for every k; the hard stop is it × the ceiling (TC-99)', () => {
  const inp = inputs();
  const p = plan(inp, { calibrationVersion: 1 });
  assert.equal(inp.ceilingPermille.value, 2000);
  let groups = 0;
  for (const track of TRACKS) {
    for (const pol of policiesOf(inp, track)) {
      const all = p.scenarios.filter((s) => s.track === track && s.policy === pol.id);
      const work = agentMinutes(inp, track, pol.id);
      assert.ok(all.length > 1, `${track}/${pol.id}: more than one k`);
      groups++;
      for (const s of all) {
        assert.equal(s.workTimeMin, work, `${s.id}: the sum of its agent activities' minutes, whatever k`);
        assert.equal(s.hardStopAt.timeMin, Math.floor(s.workTimeMin * 2000 / 1000), `${s.id}: hard stop = work time × 2000‰`);
        assert.equal(s.hardStopAt.costMicroUsd, Math.floor(s.costMicroUsd.total * 2000 / 1000), `${s.id}: the cost stop is unchanged`);
        assert.ok(s.timeMin > s.workTimeMin, `${s.id}: on the worked example timeMin stays above the work time, since its deploy wait alone is 3407 min (not a rule: many agents and a short deploy can finish below it)`);
      }
      // On the named scenario the budgets sum to it (and budgetsOf's own sum check did not throw building the plan).
      const n = namedOf(p, track, pol.id);
      assert.equal(budgetTime(n), n.workTimeMin, `${n.id}: the budgets' minutes sum to workTimeMin`);
    }
  }
  assert.equal(groups, 7);
  // The worked example, pinned. Was finish × 2 (classic k3 4688 → 9376; autopilot-full P1 k6 4611 → 9222).
  assert.deepEqual([byId(p, 'classic/classic-today/k3').workTimeMin, byId(p, 'classic/classic-today/k3').hardStopAt.timeMin], [3241, 6482]);
  assert.deepEqual([byId(p, 'autopilot-full/P1-frontier/k6').workTimeMin, byId(p, 'autopilot-full/P1-frontier/k6').hardStopAt.timeMin], [3927, 7854]);
});

// TC-99, by hand: the one-issue, two-task input of TC-11, on classic and on Full Autopilot.
test('work time: one issue, two tasks, worked out by hand on classic and on Full Autopilot (TC-99)', () => {
  const inp = inputs();
  inp.goal.items = inp.goal.items.slice(0, 1);
  inp.sizing.tasksPerStory.value = { a: 1, m: 1, b: 1 };
  const p = plan(inp, { calibrationVersion: 1 });
  // Classic (no `checks`, the gates and the PR waits are human): the agent kinds are the epic 25 and stories 25
  // (author, ⌊(10 + 4 × 20 + 60) ÷ 6⌋), `.spec` 118, `.tasks` 59 and `.T2.work` 172 (as TC-11 works them out).
  // 25 + 25 + 118 + 59 + 172 = 399; the hard stop ⌊399 × 2000 ÷ 1000⌋ = 798, not the finish 4108 × 2 = 8216.
  const c = byId(p, 'classic/classic-today/k1');
  assert.deepEqual([c.timeMin, c.workTimeMin, c.hardStopAt.timeMin], [4108, 399, 798]);
  // Full Autopilot, P2 (build on Sonnet, plan on Opus): each agent gate ⌊(5 + 5 + 4 × (10 + 10) + 30 + 20) ÷ 6⌋ = 23;
  // task 1: E = attempts(16 × 2 + 25) = ⌊1,000,000 ÷ 943⌋ = 1060‰, d = ⌊1020 × 1060 ÷ 6000⌋ = 180, so `.spec`
  // ⌊180 × 667 ÷ 1000⌋ = 120 and `.tasks` 60; task 2: E = attempts(32) = ⌊1,000,000 ÷ 968⌋ = 1033‰,
  // d = ⌊1020 × 1033 ÷ 6000⌋ = 175; each task's `.checks` ⌊(5 + 4 × 10 + 20) ÷ 6⌋ = 10 and its review
  // ⌊(15 + 4 × 30 + 65) ÷ 6⌋ − 10 = 23. The owner's stops (28 each) and the deploy (3407) are not agent kinds.
  // 25 + 23 + 25 + 23 + 120 + 60 + 10 + 23 + 175 + 10 + 23 = 517; the hard stop 1034.
  const a = byId(p, 'autopilot-full/P2-tiered/k1');
  assert.deepEqual([a.timeMin, a.workTimeMin, a.hardStopAt.timeMin], [3980, 517, 1034]);
  const len = Object.fromEntries(a.timeline.map((x) => [x.id, x.finish - x.start]));
  assert.deepEqual(Object.fromEntries(Object.entries(len).filter(([id]) => AGENT_KIND_SET.has(a.timeline.find((x) => x.id === id).kind))),
    { 'E1.epic': 25, 'E1.epic-review': 23, 'E1.stories': 25, 'E1.stories-review': 23, 'E1-S1.spec': 120, 'E1-S1.tasks': 60,
      'E1-S1.T1.checks': 10, 'E1-S1.T1.review': 23, 'E1-S1.T2.work': 175, 'E1-S1.T2.checks': 10, 'E1-S1.T2.review': 23 });
});

// TC-99, not available: a duration not known gives no work time and no hard-stop time; the ceiling only the latter.
test('work time: a duration or the share not available gives workTimeMin and hardStopAt.timeMin "not available" (TC-99)', () => {
  // The CI time is read on the Autopilot tracks only (classic has no `checks` and its PR wait is measured whole), so
  // classic keeps its work time then; the task work and the share (R1, fail closed) are read on every track.
  const cases = [
    ['durations.ci', (i) => { i.durations.ci.status = 'not-available'; }, isAuto],
    ['durations.taskWork', (i) => { i.durations.taskWork.value = NA; }, () => true],
    ['rates.specSharePermille', (i) => { i.rates.specSharePermille.status = 'not-available'; }, () => true],
    // not an agent duration, but the scenario's time is not known, so neither is its work time (R7)
    ['durations.deployWait', (i) => { i.durations.deployWait.status = 'not-available'; }, () => true],
  ];
  for (const [name, change, reads] of cases) {
    const inp = inputs();
    change(inp);
    for (const s of plan(inp, { calibrationVersion: 1 }).scenarios) {
      if (!reads(s)) { assert.equal(s.workTimeMin, 3241, `${name}: ${s.id} does not read it`); continue; }
      assert.equal(s.workTimeMin, NA, `${name}: ${s.id}`);
      assert.equal(s.hardStopAt.timeMin, NA, `${name}: ${s.id}`);
    }
  }
  const inp = inputs();
  inp.ceilingPermille.status = 'not-available';
  const want = plan(inputs(), { calibrationVersion: 1 });
  for (const s of plan(inp, { calibrationVersion: 1 }).scenarios) {
    assert.equal(s.workTimeMin, byId(want, s.id).workTimeMin, `ceiling: ${s.id} keeps its work time`);
    assert.equal(s.hardStopAt.timeMin, NA, `ceiling: ${s.id}`);
  }
});

// TC-99, R8 read through another ceiling: 1500‰ is not a plain doubling, and it rounds down.
test('work time: the hard stop reads the ceiling and rounds down: 3241 at 1500‰ is 4861 (TC-99)', () => {
  const inp = inputs();
  inp.ceilingPermille.value = 1500;
  const p = plan(inp, { calibrationVersion: 1 });
  // ⌊3241 × 1500 ÷ 1000⌋ = ⌊4861.5⌋ = 4861
  assert.deepEqual([byId(p, 'classic/classic-today/k3').workTimeMin, byId(p, 'classic/classic-today/k3').hardStopAt.timeMin], [3241, 4861]);
  for (const s of p.scenarios) assert.equal(s.hardStopAt.timeMin, Math.floor(s.workTimeMin * 1500 / 1000), s.id);
});
