// EP-autopilot-S02: the pure planning model (cli/auto/model.mjs). TC-09 to TC-16.
// The model reads no file and no environment; the fixtures are the Product's worked example, copied.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const MODEL = new URL('./auto/model.mjs', import.meta.url);
const M = await import(MODEL);
const { plan, stableStringify, breakdown, sha256, inputsSha, isNotAvailable, NA, FORMULA_VERSION, TRACKS } = M;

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

// TC-11
test('hand check: one issue, one task, classic, one agent takes 3,790 minutes, all on one chain', () => {
  const inp = inputs();
  inp.goal.items = inp.goal.items.slice(0, 1);
  inp.sizing.tasksPerStory.value = { a: 1, m: 1, b: 1 };
  const p = plan(inp, { calibrationVersion: 1 });
  const s = byId(p, 'classic/classic-today/k1');
  assert.equal(s.timeMin, 3790);
  assert.equal(p.tracks.classic.fastest, 'classic/classic-today/k1');
  // 25 + 6 + 25 + 4 + 177 + 146 + 3407, every activity critical
  assert.deepEqual(s.timeline.map((a) => a.finish - a.start).sort((x, y) => x - y), [4, 6, 25, 25, 146, 177, 3407]);
  assert.ok(s.timeline.every((a) => a.critical === true));
  assert.equal(Math.max(...s.timeline.map((a) => a.finish)), 3790);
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
      (s) => [s.timeMin, s.timeP90Min, s.hardStopAt.timeMin], (s) => [s.costMicroUsd.total]],
    ['rates.stopPerTask', (i) => { i.rates.stopPerTask.status = 'not-available'; },
      (s) => (isAuto(s) ? [s.timeMin, s.ownerActionsPermille] : []), (s) => (s.track === 'classic' ? [s.timeMin, s.ownerActionsPermille] : [s.costMicroUsd.total])],
    ['rates.sameVendorReviewPenaltyPermille', (i) => { delete i.rates.sameVendorReviewPenaltyPermille; },
      (s) => (s.policy === 'P1-frontier' ? [s.riskScore] : []), (s) => (s.policy === 'P1-frontier' ? [s.timeMin] : [s.riskScore])],
    ['zTable', (i) => { i.zTable.status = 'not-available'; }, (s) => [s.timeP90Min], (s) => [s.timeMin]],
    ['ceilingPermille', (i) => { i.ceilingPermille.value = NA; }, (s) => [s.hardStopAt.timeMin, s.hardStopAt.costMicroUsd], (s) => [s.timeMin]],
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
      const first = b.timeline.filter((a) => /^E\d+-S\d+\.T1\.work$/.test(a.id));
      assert.ok(first.some((a) => a.start === 0), `${n}: a story's first task starts at once, with no predecessor`);
      assert.ok(b.timeMin < f.timeMin, `${n}: building only is faster than Shape and build`);
      assert.equal(b.unreviewedMerges, f.unreviewedMerges - (f.timeline.filter((a) => a.kind === 'agent-gate').length), `${n}: only the Shape gates' merges are gone`);
    }
  }
});

test('schema: scenarios and timelines have the contract fields and forms', () => {
  const p = plan(inputs(), { calibrationVersion: 1 });
  assert.equal(p.formulaVersion, FORMULA_VERSION);
  assert.equal(p.formulaVersion, 'autopilot-model/2');
  assert.deepEqual(Object.keys(p.tracks).sort(), ['autopilot-build', 'autopilot-full', 'classic']);
  assert.equal(p.calibrationVersion, 1);
  assert.match(p.inputsSha, /^[0-9a-f]{64}$/);
  assert.deepEqual(p.scenarios.map((s) => s.id), p.scenarios.map((s) => s.id).slice().sort());
  const fields = ['agents', 'costMicroUsd', 'hardStopAt', 'id', 'limitShare', 'ownerActionsPermille', 'policy', 'riskScore', 'timeMin', 'timeP90Min', 'track', 'unreviewedMerges'];
  const kinds = ['author', 'work', 'agent-gate', 'agent-review', 'human-gate', 'human-review', 'owner-stop', 'owner-deploy'];
  for (const s of p.scenarios) {
    assert.match(s.id, /^(autopilot-build|autopilot-full|classic)\/[^/]+\/k\d+$/);
    assert.equal(s.id, `${s.track}/${s.policy}/k${s.agents}`);
    // R11: every autopilot-build scenario is an estimate (no real story is read yet); no other scenario carries the mark
    const want = s.track === 'autopilot-build' ? [...fields, 'estimate'].sort() : fields;
    assert.deepEqual(Object.keys(s).filter((k) => k !== 'timeline').sort(), want, s.id);
    if (s.track === 'autopilot-build') assert.equal(s.estimate, true, s.id);
    assert.deepEqual(Object.keys(s.costMicroUsd).sort(), ['claude', 'openai', 'total']);
    assert.equal(s.costMicroUsd.total, s.costMicroUsd.claude + s.costMicroUsd.openai);
    assert.deepEqual(Object.keys(s.hardStopAt).sort(), ['costMicroUsd', 'timeMin']);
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
        assert.match(a.id, /^(E\d+-S\d+\.T\d+\.(work|review|stop)|E\d+\.[a-z-]+|Z\.deploy)$/, a.id);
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
test('golden: the worked example gives its plan.json, field by field', () => {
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
        { policy: s.policy, agents: s.agents, timeMin: s.timeMin, timeP90Min: s.timeP90Min, costMicroUsd: s.costMicroUsd,
          ownerActionsPermille: s.ownerActionsPermille, unreviewedMerges: s.unreviewedMerges, riskScore: s.riskScore },
        { policy: o.policy, agents: o.agents, timeMin: o.timeMin, timeP90Min: o.timeP90Min, costMicroUsd: o.costMicroUsd,
          ownerActionsPermille: o.risk.expectedOwnerActionsPermille, unreviewedMerges: o.risk.mergesWithoutHumanReview, riskScore: o.risk.score },
        o.id);
    }
    assert.deepEqual(p.tracks[track].pareto, T.pareto.map(idOf), `${track} pareto`);
    for (const n of ['fastest', 'cheapest', 'balanced']) {
      const r = T.scenarios[n];
      assert.equal(p.tracks[track][n], idOf(r.id), `${track} ${n}`);
      const s = byId(p, idOf(r.id));
      assert.deepEqual(s.timeline, r.timeline, `${track} ${n} timeline`);
      assert.deepEqual(s.hardStopAt, r.hardStopAt, `${track} ${n} hardStopAt`);
      assert.equal(s.limitShare, r.shareOfWeeklyLimitPermille, `${track} ${n} limitShare`);
    }
  }
  assert.deepEqual(p.breakdown.epics.map((e) => ({ id: e.id, stories: e.stories.map(({ repo, ...rest }) => (assert.equal(repo, 'engine'), rest)) })), ref.breakdown.epics);
  assert.equal(p.breakdown.route, ref.breakdown.route);
  assert.equal(p.breakdown.tasksPerStory, ref.breakdown.tasksPerStory);
  assert.equal(ref.formulaVersion, 'autopilot-model/1', 'the worked example is model v1');
  // the headline numbers of the analysis
  assert.deepEqual(['fastest', 'balanced', 'cheapest'].map((n) => byId(p, p.tracks['autopilot-full'][n]).timeMin), [4611, 4629, 4644]);
  assert.equal(byId(p, p.tracks.classic.fastest).timeMin, 4660);
});

// The fixture inputs.json is the worked example's frozen input: it keeps formulaVersion autopilot-model/1 while the
// golden plan.json says /2. The model does not read that field.
test('golden: the plan, in stable form, is the engine fixture plan.json to the byte', () => {
  const file = fs.readFileSync(new URL('./fixtures/autopilot/plan.json', import.meta.url), 'utf8');
  const out = stableStringify(plan(inputs(), { calibrationVersion: 1 }));
  assert.equal(hex(out), hex(file));
  assert.equal(out, file);
});

// TC-10
test('determinism: one sha256 under other TZ, LANG and working folders', async () => {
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
      `process.stdout.write(createHash('sha256').update(stableStringify(plan(inp, { calibrationVersion: 1 }))).digest('hex'));`,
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
    assert.deepEqual(shas, mixes.map(() => want));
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
