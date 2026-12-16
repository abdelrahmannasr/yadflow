// EP-autopilot-S05: `yad auto plan`, `choose` and `status`, the decision record, and the first test on the 9
// engine issues. TC-29 to TC-36, TC-45, and the CLI half of TC-18 to TC-20.
// Every case runs on a temp Product with its own HOME and env, and a fake `gh`: no test reaches the network,
// the real home or this machine's session logs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_CAPTURE = '0';

const R = await import('./auto/record.mjs');
const { stableStringify } = await import('./auto/model.mjs');

const hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const tmp = (name = 'yad-plan-') => fs.mkdtempSync(path.join(os.tmpdir(), name));
// Every file under a folder, sorted, `/` form.
const tree = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => f.split(path.sep).join('/')).sort() : []);

// ---- T02: the decision record writer ---------------------------------------------------------------------

test('record: a goal id is G- and lower-case words, at most 64 characters; nothing else reaches a path', () => {
  for (const ok of ['G-engine-nine', 'G-x', 'G-a1-b2', `G-${'a'.repeat(62)}`]) assert.equal(R.goalIdOk(ok), true, ok);
  for (const bad of ['', 'G-', 'g-x', 'G-X', 'G-a--b', 'G-a-', 'G-../x', 'G-a/b', 'G-a.b', 'G-a b', 'x', `G-${'a'.repeat(63)}`, null, 7]) {
    assert.equal(R.goalIdOk(bad), false, String(bad));
  }
  const T = tmp();
  try {
    assert.throws(() => R.writeDecision(T, '../x', {}), /not a goal id/);
    assert.throws(() => R.writePlanRecord(T, 'G-a/b', {}), /not a goal id/);
    assert.throws(() => R.writeAutopilotFile(T, 'epics/x.json', '{}'), /not under autopilot/);
    assert.throws(() => R.writeAutopilotFile(T, 'autopilot/../x.json', '{}'), /not under autopilot/);
    assert.throws(() => R.writeAutopilotFile(T, 'docs/other.md', 'x'), /not under autopilot/);
    assert.deepEqual(tree(T), [], 'nothing written');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('record: plan writes goal, inputs, plan and the link page; choose writes the decision; both read back', () => {
  const T = tmp();
  try {
    const planText = stableStringify({ b: 1, a: { d: 2, c: 3 } });
    const written = R.writePlanRecord(T, 'G-x', { goal: { z: 1, goalId: 'G-x' }, inputsText: '{}\n', planText, page: '# G-x\n' });
    assert.deepEqual(written, ['autopilot/G-x/goal.json', 'autopilot/G-x/inputs.json', 'autopilot/G-x/plan.json', 'docs/autopilot/G-x.md']);
    assert.deepEqual(tree(T), ['autopilot', 'autopilot/G-x', 'autopilot/G-x/goal.json', 'autopilot/G-x/inputs.json', 'autopilot/G-x/plan.json', 'docs', 'docs/autopilot', 'docs/autopilot/G-x.md']);
    assert.equal(fs.readFileSync(path.join(T, 'autopilot/G-x/goal.json'), 'utf8'), '{\n  "goalId": "G-x",\n  "z": 1\n}\n', 'stable form');
    let r = R.readPlanRecord(T, 'G-x');
    assert.equal(r.planText, planText);
    assert.equal(r.planSha, hex(planText));
    assert.deepEqual(r.plan, { a: { c: 3, d: 2 }, b: 1 });
    assert.equal(r.decision, null);
    assert.equal(R.writeDecision(T, 'G-x', { track: 'classic', goalId: 'G-x' }), 'autopilot/G-x/decision.json');
    r = R.readPlanRecord(T, 'G-x');
    assert.deepEqual(r.decision, { goalId: 'G-x', track: 'classic' });
    // An unchanged file is not rewritten.
    const p = path.join(T, 'autopilot/G-x/plan.json');
    const before = fs.statSync(p).mtimeMs;
    fs.utimesSync(p, new Date(1000), new Date(1000));
    R.writePlanRecord(T, 'G-x', { goal: { z: 1, goalId: 'G-x' }, inputsText: '{}\n', planText, page: '# G-x\n' });
    assert.equal(fs.statSync(p).mtimeMs, 1000, `unchanged (was ${before})`);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('record: no plan, a broken plan, or a bad id read as no record; the run log skips lines that are not records', () => {
  const T = tmp();
  try {
    assert.equal(R.readPlanRecord(T, 'G-x'), null);
    assert.equal(R.readPlanRecord(T, '../G-x'), null);
    fs.mkdirSync(path.join(T, 'autopilot/G-x'), { recursive: true });
    fs.writeFileSync(path.join(T, 'autopilot/G-x/plan.json'), '{ not json');
    assert.equal(R.readPlanRecord(T, 'G-x'), null);
    fs.writeFileSync(path.join(T, 'autopilot/G-x/plan.json'), '[1]');
    assert.equal(R.readPlanRecord(T, 'G-x'), null);
    assert.deepEqual(R.readRunLog(T, 'G-x'), []);
    fs.writeFileSync(path.join(T, 'autopilot/G-x/run-log.jsonl'), '{"type":"warning","rule":"W1"}\nnot json\n[1]\n\n{"type":"stop","rule":"S6"}\n');
    assert.deepEqual(R.readRunLog(T, 'G-x').map((x) => x.rule), ['W1', 'S6']);
    assert.deepEqual(R.readRunLog(T, 'bad'), []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('record: a linked folder on the way is refused, so a write never lands where a link points', { skip: process.platform === 'win32' }, () => {
  const T = tmp();
  const elsewhere = tmp('yad-plan-elsewhere-');
  try {
    fs.symlinkSync(elsewhere, path.join(T, 'autopilot'));
    assert.throws(() => R.writeDecision(T, 'G-x', { a: 1 }));
    assert.deepEqual(tree(elsewhere), []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(elsewhere, { recursive: true, force: true }); }
});

// ---- T03: the calibration goes through the same writer ---------------------------------------------------

test('record: yad auto calibrate\'s file is written through record.mjs, in the same stable form', { skip: process.platform === 'win32' }, async () => {
  const { writeCalibration, CALIBRATION_FILE } = await import('./auto/calibrate.mjs');
  const T = tmp();
  const elsewhere = tmp('yad-plan-elsewhere-');
  try {
    const cal = { tokens: { b: 1, a: 2 }, calibrationVersion: 1 };
    assert.equal(writeCalibration(T, cal), CALIBRATION_FILE);
    assert.equal(fs.readFileSync(path.join(T, CALIBRATION_FILE), 'utf8'), stableStringify(cal));
    // A linked autopilot/ folder is refused by the one writer.
    fs.rmSync(path.join(T, 'autopilot'), { recursive: true });
    fs.symlinkSync(elsewhere, path.join(T, 'autopilot'));
    assert.throws(() => writeCalibration(T, cal));
    assert.deepEqual(tree(elsewhere), []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(elsewhere, { recursive: true, force: true }); }
});

// ---- T05: the inputs, the spend and the overrides (TC-31, TC-32's mechanism) ---------------------------------

const I = await import('./auto/inputs.mjs');
const M = await import('./auto/model.mjs');
const fixture = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/autopilot/${name}`, import.meta.url), 'utf8'));
// The 9 engine issues as intake gives them (S03's item shape), from the frozen fixture.
function nineItems() {
  const f = fixture('engine-nine.json');
  return Object.keys(f.issues).sort((a, b) => a - b).map((n) => {
    const [type = null, priority = null] = [f.issues[n].labels.find((l) => !/^P\d$/.test(l)) ?? null, f.issues[n].labels.find((l) => /^P\d$/.test(l)) ?? null];
    return { ref: `engine#${n}`, repo: 'engine', type, priority, unclear: priority === null };
  });
}
const NINE = 'issues:engine#730,engine#735,engine#772,engine#778,engine#780,engine#781,engine#784,engine#785,engine#788';
const noInputsSha = (p) => { const o = JSON.parse(typeof p === 'string' ? p : stableStringify(p)); delete o.inputsSha; return o; };
// The value inputs: every group the model reads through {value, status, source}.
const VALUE_GROUPS = ['sizing', 'durations', 'rates', 'tokens', 'prices', 'resources'];
function valueInputs(inputs) {
  const out = [];
  const visit = (x, at) => {
    if (x && typeof x === 'object' && 'status' in x) out.push([at, x]);
    else if (x && typeof x === 'object') for (const k of Object.keys(x)) visit(x[k], `${at}.${k}`);
    else out.push([at, x]);
  };
  for (const g of VALUE_GROUPS) visit(inputs[g], g);
  out.push(['ceilingPermille', inputs.ceilingPermille], ['zTable', inputs.zTable]);
  return out;
}
const STATUSES = ['measured', 'measured-proxy', 'derived', 'provisional', 'proposal', 'published', 'not-available'];

test('inputs: the worked example\'s calibration and the 9 issues give the worked example\'s plan, field by field', () => {
  const inputs = I.buildInputs({ goal: { source: NINE, items: nineItems() }, calibration: fixture('calibration.json') });
  assert.deepEqual(noInputsSha(M.plan(inputs)), noInputsSha(fs.readFileSync(new URL('./fixtures/autopilot/plan.json', import.meta.url), 'utf8')));
  // Every value equals the worked example's own input.
  const worked = fixture('inputs.json');
  const v = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
  for (const [at, x] of valueInputs(worked)) {
    if (at === 'sizing.route') continue; // the model works the route out; it is not an input
    const mine = at.startsWith('prices.') ? inputs.prices[at.slice(7)] : at.split('.').reduce((o, k) => o?.[k], inputs);
    assert.deepEqual(v(mine), v(x), at);
  }
});

// TC-31
test('inputs: every value input is {value, status, source}; the 8 approved values, 300‰ and 500‰ are provisional', () => {
  const inputs = I.buildInputs({ goal: { source: NINE, items: nineItems() }, calibration: fixture('calibration.json'),
    limits: { weeklyCapacityMicroUsd: { value: 30000000, status: 'derived', source: 'sampler' }, fiveHourCapacityMicroUsd: { value: 'not available', status: 'not-available', source: 'no readings' } } });
  for (const [at, x] of valueInputs(inputs)) {
    assert.ok(x && typeof x === 'object' && Object.hasOwn(x, 'value') && Object.hasOwn(x, 'status') && Object.hasOwn(x, 'source'), at);
    assert.ok(STATUSES.includes(x.status), `${at}: ${x.status}`);
    assert.equal(typeof x.source, 'string', at);
    assert.ok(x.source.length > 0, at);
  }
  const prov = valueInputs(inputs).filter(([, x]) => x.status === 'provisional').map(([at]) => at).sort();
  assert.deepEqual(prov, ['ceilingPermille', 'durations.agentGateReview', 'durations.agentPrReview', 'durations.ci', 'durations.shapeAuthor',
    'rates.sameVendorReviewPenaltyPermille', 'rates.sonnetReworkFactor', 'rates.stopPerTask', 'resources.lanesPerRepo', 'tokens.planShare']);
  assert.equal(inputs.tokens.planShare.value, 300);
  assert.equal(inputs.rates.sameVendorReviewPenaltyPermille.value, 500);
  for (const at of ['tokens.planShare', 'rates.sameVendorReviewPenaltyPermille']) assert.match(at.split('.').reduce((o, k) => o[k], inputs).source, /proposal/, at);
  // The limit shares carry S04's status; the proxies say what they stand in for.
  assert.deepEqual(inputs.resources.weeklyCapacityMicroUsd, { value: 30000000, status: 'derived', source: 'sampler' });
  assert.equal(inputs.resources.fiveHourCapacityMicroUsd.status, 'not-available');
  assert.equal(inputs.durations.ownerStopResponse.status, 'measured-proxy');
  assert.equal(inputs.tokens.review.status, 'measured-proxy');
  assert.match(inputs.tokens.perTaskPr.source, /tokens\.monthly\[2026-11\]/, 'the newest full month, not the month it was made in');
  assert.equal(inputs.resources.kMax.status, 'derived');
  assert.equal(inputs.resources.kMax.value, 6);
  // No clock: the same arguments give the same bytes.
  assert.equal(stableStringify(I.buildInputs({ goal: { source: NINE, items: nineItems() }, calibration: fixture('calibration.json') })),
    stableStringify(I.buildInputs({ goal: { source: NINE, items: nineItems() }, calibration: fixture('calibration.json') })));
});

test('inputs: with no calibration, every calibrated input is "not available" with its reason, never a guess', () => {
  const inputs = I.buildInputs({ goal: { source: NINE, items: nineItems() }, calibration: null });
  for (const at of ['durations.taskWork', 'durations.classicPrWait', 'durations.ownerStopResponse', 'durations.deployWait', 'durations.classicGateWait',
    'rates.rework.tasks', 'rates.rework.implement', 'tokens.perTaskPr', 'tokens.review']) {
    const x = at.split('.').reduce((o, k) => o[k], inputs);
    assert.deepEqual([x.value, x.status], ['not available', 'not-available'], at);
    assert.match(x.source, /no calibration/, at);
  }
  assert.equal(inputs.calibrationVersion, 'not available');
  assert.equal(inputs.sizing.maxStoriesPerEpic.status, 'derived', 'the sizing table, which the model uses anyway');
  assert.equal(inputs.resources.weeklyCapacityMicroUsd.status, 'not-available');
  const p = M.plan(inputs);
  assert.ok(p.scenarios.every((s) => s.timeMin === 'not available' && s.costMicroUsd.total === 'not available'));
  // A repo with no PR figures, and a route whose gate figure is missing.
  const svc = I.buildInputs({ goal: { source: 'x', items: [{ ref: 'svc#1', repo: 'svc', type: 'feature', priority: 'P1' }] }, calibration: fixture('calibration.json') });
  assert.equal(svc.durations.taskWork.status, 'not-available');
  assert.match(svc.durations.taskWork.source, /build_task_prs\.svc\.work_before_pr_min/);
  assert.equal(svc.durations.classicGateWait.status, 'measured', 'every analysis-first gate is in the fixture');
  const cal = fixture('calibration.json');
  delete cal.shape_review_gates.architecture;
  const gap = I.buildInputs({ goal: { source: 'x', items: [{ ref: 'engine#1', repo: 'engine', type: 'feature', priority: 'P1' }] }, calibration: cal });
  assert.match(gap.durations.classicGateWait.source, /no review-gate figure for architecture/);
  // A calibration with no full month of tokens.
  const young = fixture('calibration.json');
  young.tokens.monthly = young.tokens.monthly.filter((m) => m.month === '2026-12');
  assert.equal(I.buildInputs({ goal: { source: 'x', items: nineItems() }, calibration: young }).tokens.perTaskPr.status, 'not-available');
});

test('inputs: the goal\'s repo is the one with the most items, ties by name; kMax counts the Product and each repo', () => {
  assert.equal(I.goalRepo([{ repo: 'b' }, { repo: 'a' }, { repo: 'b' }]), 'b');
  assert.equal(I.goalRepo([{ repo: 'b' }, { repo: 'a' }]), 'a');
  assert.equal(I.goalRepo([]), null);
  const two = I.buildInputs({ goal: { source: 'x', items: [{ ref: 'site#1', repo: 'site', type: 'bug' }, { ref: 'engine#1', repo: 'engine', type: 'bug' }] }, calibration: fixture('calibration.json') });
  assert.equal(two.resources.kMax.value, 9);
  assert.match(two.durations.taskWork.source, /build_task_prs\.engine\./);
});

// TC-32 (the mechanism; the CLI half is below)
test('inputs: a proposed override is recorded with accepted, and applied only when its ref is accepted', () => {
  const proposals = [{ ref: 'engine#788', field: 'type', value: 'feature', reason: 'looks like a contract change' }];
  const goal = { source: NINE, items: nineItems() };
  const off = I.buildInputs({ goal, calibration: fixture('calibration.json'), proposals });
  assert.deepEqual(off.overrides, [{ ...proposals[0], accepted: false }]);
  assert.equal(off.goal.items.find((i) => i.ref === 'engine#788').type, 'enhancement');
  assert.equal(M.plan(off).breakdown.route, 'chore');
  const on = I.buildInputs({ goal, calibration: fixture('calibration.json'), proposals, accept: ['engine#788'] });
  assert.deepEqual(on.overrides, [{ ...proposals[0], accepted: true }]);
  assert.equal(on.goal.items.find((i) => i.ref === 'engine#788').type, 'feature');
  assert.equal(M.plan(on).breakdown.route, 'analysis-first', 'the override changes the plan');
  assert.notEqual(M.inputsSha(on), M.inputsSha(off));
  assert.deepEqual(I.unknownAccepts(I.checkProposals(proposals, goal.items), ['engine#788', 'engine#1', 'engine#1']), ['engine#1']);
  for (const bad of [{ ...proposals[0], ref: 'engine#1' }, { ...proposals[0], field: 'repo' }, { ...proposals[0], value: 'P9' }, { ...proposals[0], reason: '' }, null]) {
    assert.throws(() => I.buildInputs({ goal, proposals: [bad] }), /not an override/);
  }
  assert.deepEqual(I.buildInputs({ goal, proposals: [] }).overrides, []);
});

// R3: pricing the spend
test('spend: tokens per model priced from the price table, in whole µ$; an unpriced model makes the spend unknown', () => {
  assert.equal(I.spendMicroUsd({}), 0);
  // Opus: input 40, cacheWrite 50, cacheRead 2, output 200 (tenths of $/MTok) → µ$ = Σ tokens × price ÷ 10.
  assert.equal(I.spendMicroUsd({ 'claude-opus-5-5': { input: 1000, cacheWrite: 10, cacheRead: 1000000, output: 3 } }), Math.floor((40000 + 500 + 2000000 + 600) / 10));
  assert.equal(I.spendMicroUsd({ 'claude-opus-5-5-20261101': { input: 1, cacheWrite: 0, cacheRead: 0, output: 0 }, 'claude-sonnet-5-5': { input: 1, cacheWrite: 0, cacheRead: 0, output: 0 } }), 6, 'a dated id matches; floored once');
  assert.equal(I.spendMicroUsd({ other: { input: 1 } }), null);
  assert.equal(I.spendMicroUsd({ 'claude-opus-5-5x': { input: 1 } }), null, 'a different model is not a suffix');
  assert.equal(I.spendMicroUsd({ 'gpt-6.2-sol': { input: 1 } }), null, 'Codex tokens are never in the Claude spend');
});

test('plan limits: from the sampler readings and this home\'s Claude Code logs, priced; no reading opens no log', () => {
  const home = tmp('yad-plan-home-');
  try {
    const opened = [];
    const io = { readDir: (p, o) => { opened.push(p); return fs.readdirSync(p, o ?? { withFileTypes: true }); }, readFile: (p) => { opened.push(p); return fs.readFileSync(p); } };
    let lim = I.readPlanLimits({ home, now: Date.parse('2026-12-12T12:00:00Z'), io });
    assert.equal(lim.weeklyCapacityMicroUsd.status, 'not-available');
    assert.equal(lim.fiveHourCapacityMicroUsd.status, 'not-available');
    assert.deepEqual(opened, [], 'no reading: no session log is opened');
    // Readings: 40% of the week and 20% of the 5 hours used; resets ahead.
    const t = Date.parse('2026-12-12T11:00:00Z') / 1000;
    const weekResets = Date.parse('2026-12-14T00:00:00Z') / 1000;
    const fiveResets = Date.parse('2026-12-12T14:00:00Z') / 1000;
    fs.mkdirSync(path.join(home, '.config', 'yadflow'), { recursive: true });
    fs.writeFileSync(path.join(home, '.config', 'yadflow', 'usage-samples.jsonl'), `${JSON.stringify({ t, weekPct: 40, fiveHourPct: 20, weekResetsAt: weekResets, fiveHourResetsAt: fiveResets })}\n`);
    // One assistant turn inside both windows: 1,000,000 opus input tokens = 4,000,000 µ$.
    const dir = path.join(home, '.claude', 'projects', 'p');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 's.jsonl'), `${JSON.stringify({ type: 'assistant', timestamp: '2026-12-12T10:30:00Z', message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 1000000 } } })}\n`);
    lim = I.readPlanLimits({ home, now: Date.parse('2026-12-12T12:00:00Z'), io });
    assert.deepEqual([lim.weeklyCapacityMicroUsd.value, lim.weeklyCapacityMicroUsd.status], [10000000, 'derived'], '4,000,000 ÷ 40%');
    assert.deepEqual([lim.fiveHourCapacityMicroUsd.value, lim.fiveHourCapacityMicroUsd.status], [20000000, 'derived'], '4,000,000 ÷ 20%');
    // A model with no price: the spend is unknown, so the capacity is not available.
    fs.appendFileSync(path.join(dir, 's.jsonl'), `${JSON.stringify({ type: 'assistant', timestamp: '2026-12-12T10:40:00Z', message: { id: 'm2', model: 'claude-mystery-1', usage: { input_tokens: 5 } } })}\n`);
    lim = I.readPlanLimits({ home, now: Date.parse('2026-12-12T12:00:00Z'), io });
    assert.equal(lim.weeklyCapacityMicroUsd.status, 'not-available');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
