// EP-autopilot-contract-update-S01: one test per contract row the change epic rewrote on 2026-12-16 (the lock line,
// `plan`, `stop` and `stop --clear`, `source`, the milestone number, the tracks, Overrides, the S4 trigger, the
// `plan.json` and `calibration.json` rows), and TC-32 in its new wording. Each title names the row or the test case.
// The expected values come from the contract text, never from the code's own constants.
// Every case runs in its own temp folder with its own HOME and env, and fake platforms: no test reaches the network,
// the real home or this machine's session logs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_PLATFORM_READ = '0';
process.env.YAD_CAPTURE = '0';
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_CONFIG_GLOBAL = os.devNull;

const M = await import('./auto/model.mjs');
const P = await import('./auto/plan.mjs');
const A = await import('./auto/intake.mjs');
const S = await import('./auto/stops.mjs');
const R = await import('./auto/record.mjs');
const cal = await import('./auto/calibrate.mjs');
const lib = await import('./lib.mjs');
const G = await import('./agent-guard.mjs');
const { runAuto } = await import('./auto.mjs');
const { tokenPath, STOP_FILE } = await import('./auto/lock.mjs');

const NA = 'not available';
const tmp = (name = 'yad-contract-') => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const fixture = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/autopilot/${name}`, import.meta.url), 'utf8'));
const keys = (o) => Object.keys(o).sort();
// Every file under a folder, sorted, `/` form.
const tree = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => f.split(path.sep).join('/')).sort() : []);
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' });

// One call as a --json run: its answer, parsed, and the exit code it set.
function answer(fn) {
  const out = [];
  const keep = console.log;
  const before = process.exitCode;
  process.exitCode = 0;
  console.log = (x) => out.push(String(x));
  lib.beginJSON('auto');
  try { fn(); } finally { console.log = keep; lib.endJSON(); }
  const exit = process.exitCode;
  process.exitCode = before;
  return { ...JSON.parse(out.join('\n')), exit };
}

// ---- The plan: `breakdown`, `tracks` and Overrides ------------------------------------------------------------

const NINE = 'issues:engine#730,engine#735,engine#772,engine#778,engine#780,engine#781,engine#784,engine#785,engine#788';
const NOW = Date.parse('2026-12-16T09:00:00Z');

// A temp git Product with the engine repo connected (GitHub), the worked example's calibration, the lock's flag on,
// and its own home.
function product() {
  const T = tmp();
  const root = path.join(T, 'product');
  const home = path.join(T, 'home');
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  fs.mkdirSync(path.join(root, 'autopilot'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  git(T, 'init', '-q', root);
  fs.writeFileSync(path.join(root, '.sdlc', 'product.json'), JSON.stringify({ name: 'Orchard', platform: 'github', git_url: 'git@github.com:acme/product.git', autopilot: true }));
  fs.writeFileSync(path.join(root, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'engine', platform: 'github', git_url: 'git@github.com:acme/engine.git' }] }));
  fs.copyFileSync(new URL('./fixtures/autopilot/calibration.json', import.meta.url), path.join(root, 'autopilot', 'calibration.json'));
  const env = { PATH: process.env.PATH, HOME: home, YAD_PLATFORM_LOGIN: '0' };
  return { T, root, home, env, issues: fixture('engine-nine.json').issues, done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
// The fake platform: only issue reads of acme/engine.
function githubRunner(s) {
  return (cmd, args = [], opts) => {
    if (cmd === 'git') return lib.run(cmd, args, opts);
    if (cmd === 'which' || cmd === 'where' || args[0] === 'auth') return { ok: true, code: 0, stdout: '{}', stderr: '' };
    const m = /^repos\/acme\/engine\/issues\/(\d+)$/.exec(args[3] ?? '');
    const it = m && cmd === 'gh' && args[0] === 'api' ? s.issues[m[1]] : null;
    if (!it) return { ok: false, code: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' };
    return { ok: true, code: 0, stderr: '', stdout: JSON.stringify({ number: Number(m[1]), title: 'x', body: '', state: 'open', html_url: `https://github.com/acme/engine/issues/${m[1]}`, labels: it.labels.map((name) => ({ name })), assignees: [] }) };
  };
}
const planIt = (s, o = {}) => answer(() => P.runPlan(s.root, NINE, { id: 'G-engine-nine', json: true, env: s.env, home: s.home, runner: githubRunner(s), now: NOW, ...o }));
const readRec = (s, f) => JSON.parse(fs.readFileSync(path.join(s.root, 'autopilot', 'G-engine-nine', f), 'utf8'));

// `breakdown`: `{ epics: [{id, stories: [{id, ref, repo, tasks}]}], route, tasksPerStory }`, exactly these keys.
function assertBreakdown(b, where) {
  assert.deepEqual(keys(b), ['epics', 'route', 'tasksPerStory'], where);
  assert.ok(Array.isArray(b.epics) && b.epics.length > 0, where);
  for (const e of b.epics) {
    assert.deepEqual(keys(e), ['id', 'stories'], `${where}: epic ${e.id}`);
    assert.ok(Array.isArray(e.stories) && e.stories.length > 0, `${where}: epic ${e.id}`);
    for (const st of e.stories) assert.deepEqual(keys(st), ['id', 'ref', 'repo', 'tasks'], `${where}: story ${st.id}`);
  }
}

test('contract: plan.json breakdown — exactly { epics: [{id, stories: [{id, ref, repo, tasks}]}], route, tasksPerStory }, at every level', () => {
  assertBreakdown(M.plan(fixture('inputs.json'), { calibrationVersion: 1 }).breakdown, 'the model');
  const s = product();
  try {
    const a = planIt(s);
    assert.equal(a.ok, true, JSON.stringify(a));
    const written = readRec(s, 'plan.json');
    assertBreakdown(written.breakdown, 'plan.json');
    assert.deepEqual(written.breakdown.epics.flatMap((e) => e.stories.map((x) => x.ref)).sort(), NINE.slice('issues:'.length).split(',').sort(), 'every item, once');
    // The plan.json row: these fields and no others.
    assert.deepEqual(keys(written), ['breakdown', 'calibrationVersion', 'formulaVersion', 'inputsSha', 'scenarios', 'tracks']);
  } finally { s.done(); }
});

// The objectives a track knows: those any of its scenarios has a number for.
const OBJ = [(o) => o.timeMin, (o) => o.costMicroUsd.total, (o) => o.riskScore];
const beats = (fs_, p, o) => fs_.every((f) => f(p) <= f(o)) && fs_.some((f) => f(p) < f(o));
const tie = (fs_, p, o) => fs_.every((f) => f(p) === f(o));

// The track keys (the re-locked "Scenario ids and tracks" row, EP-autopilot-run-S05 T09): exactly these three.
const TRACK_KEYS = ['autopilot-build', 'autopilot-full', 'classic'];
function trackKeys(p, where) {
  const k = keys(p.tracks);
  assert.deepEqual(k, TRACK_KEYS, `${where}: the tracks are ${TRACK_KEYS.join(', ')}, not ${k.join(', ')}`);
  return k;
}
// The Autopilot tracks of a plan: autopilot-build and autopilot-full.
const autopilotTracks = (p) => trackKeys(p, 'the plan').filter((t) => t !== 'classic');
// A scenario id is <track>/<policy>/k<agents>: its track is the scenario's, and its k the scenario's agents.
function assertScenarioIds(p, where) {
  assert.ok(p.scenarios.length > 0, `${where}: the plan has scenarios`);
  for (const x of p.scenarios) {
    const m = /^(classic|autopilot-build|autopilot-full)\/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)\/k([1-9][0-9]*)$/.exec(x.id);
    assert.ok(m, `${where}: ${x.id} is <track>/<policy>/k<agents>`);
    assert.deepEqual([m[1], Number(m[3])], [x.track, x.agents], `${where}: ${x.id}`);
  }
  for (const track of TRACK_KEYS) assert.ok(p.scenarios.some((x) => x.track === track), `${where}: ${track} has scenarios`);
}

// The tracks row, checked from the scenarios alone.
function assertTracks(p, where) {
  for (const track of trackKeys(p, where)) {
    const t = p.tracks[track];
    const at = `${where} ${track}`;
    assert.deepEqual(keys(t), ['balanced', 'cheapest', 'fastest', 'pareto'], at);
    assert.deepEqual(t.pareto, t.pareto.slice().sort(), `${at}: pareto is sorted by id`);
    const all = p.scenarios.filter((x) => x.track === track);
    const fs_ = OBJ.filter((f) => all.some((x) => typeof f(x) === 'number'));
    const known = all.filter((x) => fs_.every((f) => typeof f(x) === 'number'));
    const want = known.filter((o) => !known.some((q) => q !== o && (beats(fs_, q, o) || (tie(fs_, q, o) && q.agents < o.agents)))).map((x) => x.id).sort();
    assert.deepEqual(t.pareto, want, `${at}: the scenarios no other beats, fewest agents among exact ties`);
    for (const n of ['fastest', 'cheapest', 'balanced']) assert.ok(t.pareto.includes(t[n]), `${at}: ${n} is taken from pareto`);
  }
}

test('contract: the tracks — plan.json and the plan answer hold the Autopilot tracks and tracks.classic, each exactly {fastest, cheapest, balanced, pareto}', () => {
  assertTracks(M.plan(fixture('inputs.json'), { calibrationVersion: 1 }), 'the model');
  const s = product();
  try {
    const a = planIt(s);
    assert.equal(a.ok, true, JSON.stringify(a));
    assert.ok(Object.hasOwn(a, 'tracks'), 'the plan answer carries tracks');
    const written = readRec(s, 'plan.json');
    assertTracks(written, 'plan.json');
    assertScenarioIds(written, 'plan.json');
    assert.deepEqual(a.tracks, written.tracks, 'the answer\'s tracks are the plan\'s');
    assertTracks({ scenarios: a.scenarios, tracks: a.tracks }, 'the answer');
  } finally { s.done(); }
});

test('contract: the tracks — exactly autopilot-build, autopilot-full and classic; v1\'s key set, a half set and a mixed set fail', () => {
  const p = M.plan(fixture('inputs.json'), { calibrationVersion: 1 });
  assertTracks(p, 'the model');
  assertScenarioIds(p, 'the model');
  assert.deepEqual(autopilotTracks(p), ['autopilot-build', 'autopilot-full']);
  const { classic } = p.tracks;
  const full = p.tracks['autopilot-full'];
  const build = p.tracks['autopilot-build'];
  for (const [name, tracks] of [['v1', { autopilot: full, classic }], ['half', { 'autopilot-build': build, classic }], ['mixed', { autopilot: full, 'autopilot-build': build, 'autopilot-full': full, classic }]]) {
    assert.throws(() => assertTracks({ scenarios: p.scenarios, tracks }, name), /the tracks are autopilot-build, autopilot-full, classic/, name);
  }
  // An id in another form fails: v1's track, no k, or a k that is not the agents.
  const one = p.scenarios.find((x) => x.id === 'classic/classic-today/k3');
  assert.equal(one.agents, 3);
  for (const id of ['autopilot/P2-tiered/k6', 'classic/classic-today', 'classic/classic-today/k4', 'classic/classic-today/k0']) {
    assert.throws(() => assertScenarioIds({ scenarios: [...p.scenarios.filter((x) => x !== one), { ...one, id }] }, id), new RegExp(id.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')), id);
  }
});

test('contract: the tracks — a scenario with an objective "not available" is not in pareto', () => {
  const inp = fixture('inputs.json');
  inp.rates.sonnetReworkFactor.status = 'not-available'; // the Sonnet tiers' time, cost and risk become unknown
  const p = M.plan(inp, { calibrationVersion: 1 });
  const auto = p.scenarios.filter((x) => autopilotTracks(p).includes(x.track));
  const unknown = auto.filter((x) => OBJ.some((f) => f(x) === NA));
  assert.ok(unknown.length > 0, 'the case has scenarios with an unknown objective');
  assert.ok(auto.some((x) => OBJ.every((f) => typeof f(x) === 'number')), 'and known ones');
  for (const x of unknown) assert.equal(p.tracks[x.track].pareto.includes(x.id), false, x.id);
  assertTracks(p, 'not available');
});

test('contract: the tracks — of two scenarios tied on every known objective, only the one with fewer agents is kept', () => {
  // One item of one task: more agents change nothing, so k1…k6 of a policy tie exactly.
  const inp = fixture('inputs.json');
  inp.goal.items = inp.goal.items.slice(0, 1);
  inp.sizing.tasksPerStory.value = { a: 1, m: 1, b: 1 };
  const p = M.plan(inp, { calibrationVersion: 1 });
  const k1 = p.scenarios.find((x) => x.id === 'classic/classic-today/k1');
  const k2 = p.scenarios.find((x) => x.id === 'classic/classic-today/k2');
  assert.ok(tie(OBJ, k1, k2), 'the case is an exact tie');
  assert.deepEqual(p.tracks.classic.pareto, ['classic/classic-today/k1']);
  for (const track of trackKeys(p, 'ties')) {
    for (const id of p.tracks[track].pareto) assert.match(id, /\/k1$/, `${track}: ${id}`);
  }
  assertTracks(p, 'ties');
});

// TC-32 is EP-autopilot-S05 acceptance criterion 4 in its new wording (D19). The proposal half is in
// cli/test-auto-plan.mjs ("TC-32: … a proposed override …").
test('TC-32 (EP-autopilot-S05 criterion 4): no proposer answers overrides: []; --accept-override with no proposal is refused with no code, writing nothing', () => {
  const s = product();
  try {
    const before = tree(s.root);
    const refused = planIt(s, { accept: ['engine#788'] });
    assert.equal(refused.ok, false);
    assert.equal(refused.exit, 1);
    assert.equal(refused.code ?? null, null, 'no code');
    assert.match(refused.error ?? refused.message, /engine#788/);
    assert.deepEqual(tree(s.root), before, 'nothing written');
    const a = planIt(s);
    assert.equal(a.ok, true, JSON.stringify(a));
    assert.deepEqual(a.overrides, []);
    assert.deepEqual(readRec(s, 'inputs.json').overrides, []);
  } finally { s.done(); }
});

// ---- The milestone number (D15) ---------------------------------------------------------------------------------

test('contract: milestone number — gl-milestone:<repo>/<n> reads the milestone whose iid is n, never the one whose global id is n; other text is a title', () => {
  const T = tmp();
  try {
    const root = path.join(T, 'product');
    fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
    fs.writeFileSync(path.join(root, '.sdlc', 'product.json'), JSON.stringify({ name: 'Orchard', platform: 'gitlab', git_url: 'git@gitlab.com:acme/product.git' }));
    fs.writeFileSync(path.join(root, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'svc', platform: 'gitlab', git_url: 'git@gitlab.com:acme/svc.git' }] }));
    // Milestone A's global id is 7; milestone B's iid is 7. Each holds other items, so a wrong read gives a wrong list.
    const milestones = [{ id: 7, iid: 2, title: 'decoy', issues: [1, 2] }, { id: 901, iid: 7, title: 'v7', issues: [3] }];
    const issues = { 1: ['bug', 'P1'], 2: ['bug', 'P1'], 3: ['feature', 'P2'] };
    const calls = [];
    // A fake GitLab that answers by global id and by iid, as the real one does; `loose` ignores the iids[] filter.
    const runner = (loose) => (cmd, args = []) => {
      calls.push([cmd, ...args]);
      if (cmd === 'which' || cmd === 'where' || args[0] === 'auth') return { ok: true, code: 0, stdout: '{}', stderr: '' };
      const at = cmd === 'glab' && args[0] === 'api' ? args[3] ?? '' : '';
      const body = (x) => ({ ok: true, code: 0, stdout: JSON.stringify(x), stderr: '' });
      const pick = ({ id, iid, title }) => ({ id, iid, title });
      let k = /^projects\/acme%2Fsvc\/milestones\/(\d+)$/.exec(at);
      if (k) { const m = milestones.find((x) => x.id === Number(k[1])); return m ? body(pick(m)) : { ok: false, code: 1, stdout: '', stderr: '404' }; }
      k = /^projects\/acme%2Fsvc\/milestones\?(iids\[\]|title)=(.*)$/.exec(at);
      if (k) {
        const want = decodeURIComponent(k[2]);
        return body(milestones.filter((x) => loose || (k[1] === 'title' ? x.title === want : x.iid === Number(want))).map(pick));
      }
      k = /^projects\/acme%2Fsvc\/issues\?milestone=([^&]*)&state=opened&per_page=\d+&page=(\d+)$/.exec(at);
      if (k) {
        const m = milestones.find((x) => x.title === decodeURIComponent(k[1]));
        return body(!m || k[2] !== '1' ? [] : m.issues.map((n) => ({ iid: n, state: 'opened', labels: issues[n], title: '', description: '' })));
      }
      return { ok: false, code: 1, stdout: '', stderr: `unexpected ${at}` };
    };
    const env = { PATH: process.env.PATH, HOME: T };
    for (const loose of [false, true]) {
      const r = A.readGoal(root, 'gl-milestone:svc/7', { env, runner: runner(loose) });
      assert.equal(r.ok, true, `${loose}: ${r.message}`);
      assert.deepEqual(r.items.map((i) => i.ref), ['svc#3'], loose ? 'the iid, even when the platform answers more' : 'the iid');
    }
    // Text that is not a number is a title.
    calls.length = 0;
    const byTitle = A.readGoal(root, 'gl-milestone:svc/decoy', { env, runner: runner(false) });
    assert.equal(byTitle.ok, true, byTitle.message);
    assert.deepEqual(byTitle.items.map((i) => i.ref), ['svc#1', 'svc#2']);
    assert.ok(calls.some((c) => /milestones\?title=decoy$/.test(c[4] ?? '')), 'asked by title');
    assert.equal(A.readGoal(root, 'gl-milestone:svc/v7', { env, runner: runner(false) }).items.map((i) => i.ref).join(), 'svc#3', 'v7 is a title');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- The lock, `stop` and `stop --clear` (D16, D17) -------------------------------------------------------------

// A temp Product in its own git repo, a temp home, and the stop file's place.
function sandbox({ flag = true } = {}) {
  const T = tmp('yad-contract-stop-');
  const root = path.join(T, 'product');
  const home = path.join(T, 'home');
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(root, '.sdlc', 'product.json'), JSON.stringify({ name: 'Orchard', platform: null, autopilot: flag }));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'init');
  return { T, root, home, stop: path.join(root, '.git', STOP_FILE), done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
const makeToken = (home) => { fs.mkdirSync(path.dirname(tokenPath(home)), { recursive: true }); fs.writeFileSync(tokenPath(home), ''); };
const writeKill = (root, kill) => fs.writeFileSync(path.join(root, '.sdlc', 'automation.json'), JSON.stringify({ steps: {}, kill }));
const ON = { YAD_AUTOPILOT: '1' };
const stopIt = (s, o) => answer(() => runAuto(s.root, 'stop', { json: true, home: s.home, ...o }));
const STOP_ANSWER = ['date', 'path', 'reason', 'source', 'stopped'];

test('contract: the lock — with any part off, yad auto stop still works and yad auto stop --clear is refused YAD-AUTO-LOCKED', () => {
  const parts = {
    flag: { flag: false, env: ON, token: true },
    env: { flag: true, env: {}, token: true },
    token: { flag: true, env: ON, token: false },
  };
  for (const [off, p] of Object.entries(parts)) {
    const s = sandbox({ flag: p.flag });
    try {
      if (p.token) makeToken(s.home);
      const a = stopIt(s, { env: p.env, reason: 'test', today: '2026-12-16' });
      assert.equal(a.ok, true, `${off} off: stop works`);
      assert.equal(a.stopped, true, off);
      assert.equal(fs.existsSync(s.stop), true, `${off} off: the stop file is written`);
      const c = stopIt(s, { env: p.env, clear: true });
      assert.equal(c.ok, false, `${off} off: clear refused`);
      assert.equal(c.code, 'YAD-AUTO-LOCKED', off);
      assert.equal(c.lock[off], false, `${off} off: named`);
      assert.equal(fs.existsSync(s.stop), true, `${off} off: nothing cleared`);
    } finally { s.done(); }
  }
});

test('contract: clear under the kill switch — the stop file is removed and the answer is stopped: true, source: "kill", with its reason and date', () => {
  const s = sandbox();
  try {
    makeToken(s.home);
    fs.writeFileSync(s.stop, JSON.stringify({ on: true, reason: 'mine', date: '2026-12-15' }));
    writeKill(s.root, { on: true, reason: 'incident', by: 'owner', date: '2026-12-14' });
    const k = stopIt(s, { env: ON, clear: true });
    assert.equal(k.ok, true, JSON.stringify(k));
    assert.equal(fs.existsSync(s.stop), false, 'the stop file is removed');
    for (const f of STOP_ANSWER) assert.ok(Object.hasOwn(k, f), f);
    assert.deepEqual([k.stopped, k.path, k.source, k.reason, k.date], [true, s.stop, 'kill', 'incident', '2026-12-14']);
    // With the kill switch off: stopped false and source null.
    fs.writeFileSync(s.stop, JSON.stringify({ on: true, reason: 'mine', date: '2026-12-15' }));
    writeKill(s.root, { on: false, reason: null, by: 'owner', date: '2026-12-16' });
    const c = stopIt(s, { env: ON, clear: true });
    assert.equal(c.ok, true);
    for (const f of STOP_ANSWER) assert.ok(Object.hasOwn(c, f), f);
    assert.equal(c.stopped, false);
    assert.equal(c.source, null);
    assert.equal(c.path, s.stop);
    assert.equal(fs.existsSync(s.stop), false);
  } finally { s.done(); }
});

test('contract: the stop answer — stopped: true, path, source: "file", reason and date; the new stop file is named first, even with the kill switch on', () => {
  const s = sandbox();
  try {
    const a = stopIt(s, { env: {}, reason: 'test', today: '2026-12-16' });
    assert.equal(a.ok, true);
    for (const f of STOP_ANSWER) assert.ok(Object.hasOwn(a, f), f);
    assert.deepEqual([a.stopped, a.path, a.source, a.reason, a.date], [true, s.stop, 'file', 'test', '2026-12-16']);
    writeKill(s.root, { on: true, reason: 'incident', by: 'owner', date: '2026-12-14' });
    const b = stopIt(s, { env: {}, reason: 'again', today: '2026-12-17' });
    assert.deepEqual([b.stopped, b.path, b.source, b.reason, b.date], [true, s.stop, 'file', 'again', '2026-12-17']);
  } finally { s.done(); }
});

// ---- An S4 trigger is masked (D18) ------------------------------------------------------------------------------

// The contract's fixed list, typed here from the contract text.
const SUBCOMMANDS = ['secret', 'auth', 'variable', 'api', 'login', 'logout', 'refresh', 'status', 'token', 'set', 'list', 'delete', 'remove', 'adduser'];
const MASKED = '… [masked]';

test('contract: an S4 trigger is masked — the program by the last part of its path, at most 2 words from the fixed list, then … [masked]', () => {
  assert.equal(S.maskTrigger('/usr/bin/gh auth status --show-token'), `gh auth status ${MASKED}`, 'the last part of the path');
  for (const w of SUBCOMMANDS) assert.equal(S.maskTrigger(`tool ${w} SECRET-VALUE`), `tool ${w} ${MASKED}`, `${w} is kept`);
  assert.equal(S.maskTrigger('gh secret set token NPM_TOKEN'), `gh secret set ${MASKED}`, 'no more than 2 words follow the program');
  assert.equal(S.maskTrigger('gh pr secret set'), `gh ${MASKED}`, 'a word not on the list ends the words kept');
  assert.equal(S.maskTrigger('gh secret pr set'), `gh secret ${MASKED}`, 'kept words are in a row');
  // The program left out (not a plain word): still at most 2 words.
  for (const line of ['/tmp/9gh secret set token', './Bad$x auth api token']) {
    const t = S.maskTrigger(line);
    assert.ok(t.endsWith(MASKED), t);
    const words = t.slice(0, -MASKED.length).trim().split(/\s+/).filter(Boolean);
    assert.ok(words.every((w) => SUBCOMMANDS.includes(w)), `${line}: no program kept: ${t}`);
    assert.ok(words.length <= 2, `${line}: at most two words: ${t}`);
  }
  for (const line of ['', 'gh', 'cat .env', 'echo KEY=sk-live-1 > .env']) assert.ok(S.maskTrigger(line).endsWith(MASKED), line);
});

test('contract: an S4 trigger is masked — a list of paths becomes <n> path(s) … [masked]; no argument, value or path reaches the run log', () => {
  const T = tmp();
  try {
    const paths = R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-1', rule: 'S4', trigger: ['.env', 'config/secrets.yml', 'src/pay.js'], costSoFar: 0, timeSoFar: 0 }, { now: NOW });
    assert.equal(paths.trigger, `3 path(s) ${MASKED}`);
    const one = R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-2', rule: 'S4', trigger: ['.env.local'], costSoFar: 0, timeSoFar: 0 }, { now: NOW });
    assert.equal(one.trigger, `1 path(s) ${MASKED}`);
    const secrets = ['sk-live-123456', 'NPM_TOKEN', 'KEY', '.env', '/Users/me', 'admin:org', 'hunter2'];
    const lines = ['gh secret set NPM_TOKEN --body sk-live-123456', 'echo KEY=sk-live-123456 > .env', '/usr/local/bin/glab auth login --token hunter2',
      'gh auth refresh -s admin:org', 'cat /Users/me/.env', 'TOKEN=hunter2 gh api user'];
    let n = 3;
    for (const line of lines) {
      const rec = R.appendRunLog(T, 'G-x', { type: 'stop', id: `stop-${n++}`, rule: 'S4', trigger: line, costSoFar: 0, timeSoFar: 0 }, { now: NOW });
      assert.ok(rec.trigger.endsWith(MASKED), rec.trigger);
      for (const bad of secrets) assert.equal(rec.trigger.includes(bad), false, `${line}: ${rec.trigger}`);
    }
    const text = fs.readFileSync(path.join(T, 'autopilot', 'G-x', 'run-log.jsonl'), 'utf8');
    for (const bad of [...secrets, 'secrets.yml', 'pay.js']) assert.equal(text.includes(bad), false, bad);
    // Through the guard, inside a run: the stop it carries is masked too (the lines S4 fires on).
    const was = G.setGuardRun({ goalId: 'G-x', runId: 'r1', repo: 'engine', branch: 'feat/x', pushed: true, defaultBranch: 'main' });
    try {
      for (const line of lines.filter((l) => !l.startsWith('TOKEN='))) {
        const v = G.agentGuardDecision(line);
        assert.equal(v.stop?.rule, 'S4', line);
        assert.ok(v.stop.trigger.endsWith(MASKED), v.stop.trigger);
        for (const bad of secrets) assert.equal(v.stop.trigger.includes(bad), false, `${line}: ${v.stop.trigger}`);
      }
    } finally { G.setGuardRun(was); }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- calibration.json (D21) -------------------------------------------------------------------------------------

// Text that is not a fixed word: a step id and a branch no yad step has, and a person's login.
const ODD = Object.freeze({ step: 'jane-private-step', branch: 'jane-private-branch', login: 'janeqdoe-login', path: '/Users/janeqdoe/notes.txt' });
const day = (d, hm = '10:00') => `2026-11-${d}T${hm}:00Z`;
const put = (p, text) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

// A Product with one connected repo (and one whose name the registry refuses), a ledger and the session logs of a home.
function calibrationProject() {
  const T = tmp('yad-contract-cal-');
  const root = path.join(T, 'product');
  const engine = path.join(T, 'engine');
  const home = path.join(T, 'home');
  put(path.join(root, '.sdlc', 'product.json'), JSON.stringify({ name: 'Orchard', platform: 'github', git_url: 'https://github.com/acme/orchard-product.git' }));
  put(path.join(root, '.sdlc', 'repos.json'), JSON.stringify({ repos: [
    { name: 'engine', path: '../engine', git_url: 'https://github.com/acme/orchard-engine.git', platform: 'github', default_branch: 'main' },
    { name: '../bad name', path: '../nowhere', git_url: 'https://github.com/acme/nope.git', platform: 'github' },
  ] }));
  fs.mkdirSync(path.join(engine, '.git'), { recursive: true });
  const ep = path.join(root, 'epics', 'EP-x');
  put(path.join(ep, '.sdlc', 'state.json'), JSON.stringify({ epicId: 'EP-x', createdAt: '2026-11-01', type: 'chore', steps: [
    { id: 'epic', status: 'done', closed: { by: ODD.login, date: '2026-11-01' } },
    { id: 'epic-review', status: 'done', closed: { by: ODD.login, date: '2026-11-03' } },
    { id: ODD.step, status: 'done', closed: { by: ODD.login, date: '2026-11-04' } },
  ] }));
  put(path.join(ep, 'stories', 'EP-x-S01.md'), '# one\n');
  put(path.join(ep, '.sdlc', 'build-log', 'EP-x-S01-T01-engine.json'), JSON.stringify({ story: 'EP-x-S01', task: 'T01', repo: 'engine', author: ODD.login, branch: ODD.branch }));
  const trust = (uid, step, verdict) => put(path.join(ep, '.sdlc', 'trust-log', `EP-x-S01-engine-${step}-${uid}.json`), JSON.stringify({ story: 'EP-x-S01', repo: 'engine', step, uid, verdict }));
  trust('a1', 'implement', 'approved-unchanged'); trust('a2', 'implement', 'rejected'); trust('a3', ODD.step, 'rejected');
  const u = { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 50 };
  put(path.join(home, '.claude', 'projects', cal.folderKey(fs.realpathSync(root)), 's1.jsonl'),
    `${JSON.stringify({ type: 'assistant', timestamp: day(20), cwd: root, gitBranch: ODD.branch, message: { id: 'm1', model: 'claude-opus-5-5', content: [], usage: u } })}\n`);
  return { T, root, home, done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
const pr = (n, branch, created, merged, commits = []) => ({ number: n, headRefName: branch, baseRefName: 'main', createdAt: created, mergedAt: merged, additions: 3, deletions: 1, changedFiles: 1,
  title: ODD.path, body: '', author: { login: ODD.login }, commits: { nodes: commits.map((d) => ({ commit: { committedDate: d, authoredDate: d } })) } });
// GitHub's one-page answer to the merged-PR GraphQL query.
const page = (nodes) => JSON.stringify({ data: { repository: { pullRequests: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } } });
function calibrationRunner() {
  return (cmd, args) => {
    if (cmd === 'which' || cmd === 'where') return { ok: true, stdout: `/bin/${args[0]}`, stderr: '' };
    if (cmd === 'gh' && args[0] === 'auth') return { ok: true, stdout: '', stderr: '' };
    if (cmd === 'gh' && args.includes('graphql')) {
      const repo = args.includes('owner=acme') ? args.find((a) => a.startsWith('name=')) : null;
      if (repo === 'name=orchard-engine') return { ok: true, stderr: '', stdout: page([pr(1, 'feat/EP-x-S01-T01-a', day(20), day(20, '11:00'), [day(20, '09:30')]), pr(2, ODD.branch, day(21), day(21, '12:00'))]) };
      if (repo === 'name=orchard-product') return { ok: true, stderr: '', stdout: page([pr(10, 'review/EP-x/epic', day(20, '09:00'), day(20, '09:05')), pr(11, `review/EP-x/${ODD.branch}`, day(20, '09:00'), day(20, '09:30'))]) };
      return { ok: false, stdout: '', stderr: 'HTTP 404' };
    }
    if (cmd === 'git' && args.includes('for-each-ref')) return { ok: true, stdout: `${day(20, '13:00')}\n${day(21, '13:00')}\n`, stderr: '' };
    return { ok: false, stdout: '', stderr: 'unexpected' };
  };
}

// The contract's per-measure value forms, checked on every value under a measure.
const QUANTILES = ['n', 'p10', 'p50', 'p90'];
function assertMeasure(v, at, siblings) {
  if (v === NA) return;
  if (typeof v === 'number') {
    assert.ok(Number.isSafeInteger(v) && v >= 0, `${at}: a whole count`);
    const k = at.split('.').pop();
    if (k.endsWith('_permille')) assert.ok(siblings.some((s) => s.endsWith('_sample') || s === 'runs'), `${at}: a per-mille share beside its sample size`);
    return;
  }
  assert.ok(v && typeof v === 'object' && !Array.isArray(v), `${at}: an object`);
  if (Object.hasOwn(v, 'p50')) { assert.deepEqual(keys(v).filter((k) => !QUANTILES.includes(k) && !/_permille$|_sample$/.test(k)), [], `${at}: {n, p10, p50, p90}`); }
  for (const [k, x] of Object.entries(v)) if (!QUANTILES.includes(k) || typeof x !== 'number') assertMeasure(x, `${at}.${k}`, Object.keys(v));
}

test('contract: calibration.json holds only calibrationVersion, createdAt, the per-measure values, sources, sessionLogs and tokens.monthly[].month; every key a fixed word or a registry repo name', () => {
  const p = calibrationProject();
  try {
    const r = cal.calibrate(p.root, { sessions: true, home: p.home, env: {}, runner: calibrationRunner(), now: Date.parse('2026-12-15T09:00:00Z') });
    const c = JSON.parse(M.stableStringify(r.calibration)); // the file's own form
    assert.ok(c.build_task_prs?.engine, 'the case has per-repo values');
    assert.ok(Number.isSafeInteger(c.calibrationVersion));
    assert.equal(c.createdAt, '2026-12-15T09:00:00.000Z');
    assert.ok(['read', 'none-found'].includes(c.sessionLogs));
    assert.ok(Array.isArray(c.sources) && c.sources.length > 0);
    for (const src of c.sources) {
      assert.deepEqual(keys(src), ['n', 'name', 'read']);
      assert.match(src.name, /^[a-z][a-z-]*$/);
      assert.equal(typeof src.read, 'boolean');
      assert.ok(Number.isSafeInteger(src.n));
    }
    assert.ok(Array.isArray(c.tokens.monthly));
    for (const m of c.tokens.monthly) assert.match(m.month, /^\d{4}-\d{2}$/);
    // Every other value is a per-measure value; tokens.monthly's month is its only text.
    const top = ['calibrationVersion', 'createdAt', 'sessionLogs', 'sources'];
    for (const [k, v] of Object.entries(c)) {
      if (top.includes(k)) continue;
      if (k === 'tokens') {
        for (const [tk, tv] of Object.entries(v)) {
          if (tk === 'monthly') for (const [i, m] of tv.entries()) { const { month, ...rest } = m; assert.match(month, /^\d{4}-\d{2}$/); assertMeasure(rest, `tokens.monthly[${i}]`, []); }
          else assertMeasure(tv, `tokens.${tk}`, Object.keys(v));
        }
        continue;
      }
      assertMeasure(v, k, Object.keys(c));
    }
    // Keys: fixed words or the registry's repo names; no step id, branch, login, path or text from the data.
    const registry = ['engine'];
    const seen = [];
    const walk = (v) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { seen.push(k); walk(x); }
    };
    walk(c);
    for (const k of seen) assert.ok(registry.includes(k) || /^[a-z][A-Za-z0-9]*(?:[_-][a-z0-9]+)*$/.test(k), `a fixed word: ${k}`);
    const text = JSON.stringify(c);
    for (const [what, s] of Object.entries(ODD)) assert.equal(text.includes(s), false, `${what} is not in the file`);
    assert.equal(text.includes('bad name'), false, 'a name the registry refuses is no key');
  } finally { p.done(); }
});

// ---- EP-autopilot-run-contract-S01 T02: the inputs.json rows re-locked on 2026-12-24 -----------------------
// `goal.epics`, `goal.covered` and the `@<repo>` story id (AD20). Each test goes through the real path: a temp
// Product with ready epics (a ledger at ready-for-build), story files, build-state lanes and issue links, then
// `readGoal` and `P.runPlan`, then the inputs.json the plan wrote.

// The input statuses the contract names (`inputs.json`: every model input as `{value, status, source}`).
const INPUT_STATUSES = ['measured', 'measured-proxy', 'derived', 'provisional', 'proposal', 'published', 'not-available'];

// The contract's input form: exactly {value, status, source}, a status it names and a source in words.
function assertInputForm(v, where) {
  assert.deepEqual(keys(v), ['source', 'status', 'value'], where);
  assert.ok(INPUT_STATUSES.includes(v.status), `${where}: status ${v.status}`);
  assert.equal(typeof v.source, 'string', where);
  assert.ok(v.source.length > 0, where);
}

// The contract product, with a second GitHub repo `site` connected.
function twoRepoProduct() {
  const s = product();
  fs.writeFileSync(path.join(s.root, '.sdlc', 'repos.json'), JSON.stringify({ repos: [
    { name: 'engine', platform: 'github', git_url: 'git@github.com:acme/engine.git' },
    { name: 'site', platform: 'github', git_url: 'git@github.com:acme/site.git' },
  ] }));
  return s;
}
// An epic with its stories (each `{repos, status}`), its ledger at ready-for-build (or still in Shape).
function epicAt(root, epic, stories, { ready = true } = {}) {
  const dir = path.join(root, 'epics', epic);
  fs.mkdirSync(path.join(dir, 'stories'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'epic.md'), `---\nid: ${epic}\ntype: feature\n---\n\n# ${epic}\n`);
  stories.forEach((st, i) => {
    const id = `${epic}-S0${i + 1}`;
    fs.writeFileSync(path.join(dir, 'stories', `${id}.md`), `---\nid: ${id}\nepic: ${epic}\nstatus: ${st.status ?? 'approved'}\nrepos: [${st.repos.join(', ')}]\npriority: P1\n---\n\n## Story\n`);
  });
  const state = ready
    ? { steps: [{ id: 'stories', type: 'author', status: 'done' }], currentStep: 'ready-for-build' }
    : { steps: [{ id: 'epic', type: 'author', status: 'in_progress' }], currentStep: 'epic' };
  fs.writeFileSync(path.join(dir, '.sdlc', 'state.json'), JSON.stringify(state));
  return dir;
}
// A story's build-state: each repo `shipped` or `open`.
function laneState(dir, story, repos) {
  fs.mkdirSync(path.join(dir, '.sdlc', 'build-state'), { recursive: true });
  const lane = (v) => (v === 'skipped' ? { status: 'skipped' } : { currentStep: 'spec', steps: [{ id: 'spec', status: v === 'shipped' ? 'done' : 'in_progress' }] });
  fs.writeFileSync(path.join(dir, '.sdlc', 'build-state', `${story}.json`), JSON.stringify({ story, repos: Object.fromEntries(Object.entries(repos).map(([r, v]) => [r, lane(v)])) }));
}
// The acme/engine issues linked to an epic (`yad issues link`).
function linkIssues(root, epic, numbers) {
  fs.mkdirSync(path.join(root, 'epics', epic, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(root, 'epics', epic, '.sdlc', 'issue-links.json'), JSON.stringify({ items: numbers.map((number) => ({ platform: 'github', host: 'github.com', repo: 'acme/engine', number, url: `https://github.com/acme/engine/issues/${number}` })) }));
}
const planGoal = (s, goal, id) => answer(() => P.runPlan(s.root, goal, { id, json: true, env: s.env, home: s.home, runner: githubRunner(s), now: NOW }));
const readInputs = (s, id) => JSON.parse(fs.readFileSync(path.join(s.root, 'autopilot', id, 'inputs.json'), 'utf8'));

// TC-84's Product: engine#730 and engine#772 take the ready epic EP-b; engine#735 takes the ready epic EP-a;
// engine#772 also takes EP-s, which is shipped; engine#780 is linked to nothing, so it is not covered. EP-a's
// EP-a-S02 lane in engine is marked shipped. EP-b's links and a story's repos are written out of order.
// engine#784 takes EP-z, a ready epic whose every lane is skipped: still in Build, so covered, with no lane left. engine#785
// takes EP-a and EP-q, which is still in Shape: not every epic it takes is ready, so it is not covered.
function tc84Product() {
  const s = twoRepoProduct();
  epicAt(s.root, 'EP-b', [{ repos: ['engine'] }, { repos: ['site', 'engine'] }]);
  const a = epicAt(s.root, 'EP-a', [{ repos: ['engine'] }, { repos: ['site', 'engine'] }]);
  laneState(a, 'EP-a-S02', { engine: 'shipped', site: 'open' });
  const shipped = epicAt(s.root, 'EP-s', [{ repos: ['engine'] }]);
  laneState(shipped, 'EP-s-S01', { engine: 'shipped' });
  linkIssues(s.root, 'EP-b', [772, 730]);
  linkIssues(s.root, 'EP-s', [772]);
  const z = epicAt(s.root, 'EP-z', [{ repos: ['engine'] }]);
  laneState(z, 'EP-z-S01', { engine: 'skipped' });
  linkIssues(s.root, 'EP-z', [784]);
  epicAt(s.root, 'EP-q', [{ repos: ['engine'] }], { ready: false });
  linkIssues(s.root, 'EP-a', [735, 785]);
  linkIssues(s.root, 'EP-q', [785]);
  return s;
}
const TC84_GOAL = 'issues:engine#730,engine#735,engine#772,engine#780,engine#784,engine#785';

test('contract: inputs.json goal.epics — {value, status, source}; only the ready epics with a lane left, sorted by id, each exactly {id, refs, stories}, stories {id, repo, ref} by id then repo; a shipped lane is left out (TC-84)', () => {
  const s = tc84Product();
  try {
    const a = planGoal(s, TC84_GOAL, 'G-tc-eighty-four');
    assert.equal(a.ok, true, JSON.stringify(a));
    const inputs = readInputs(s, 'G-tc-eighty-four');
    // The goal's item order, as the plan recorded it.
    assert.deepEqual(inputs.goal.items.map((i) => i.ref), ['engine#730', 'engine#735', 'engine#772', 'engine#780', 'engine#784', 'engine#785']);
    assertInputForm(inputs.goal.epics, 'goal.epics');
    assert.deepEqual(inputs.goal.epics.value, [
      { id: 'EP-a', refs: ['engine#735'], stories: [
        { id: 'EP-a-S01', repo: 'engine', ref: 'engine#735' },
        { id: 'EP-a-S02', repo: 'site', ref: 'engine#735' },
      ] },
      { id: 'EP-b', refs: ['engine#730', 'engine#772'], stories: [
        { id: 'EP-b-S01', repo: 'engine', ref: 'engine#730' },
        { id: 'EP-b-S02', repo: 'engine', ref: 'engine#730' },
        { id: 'EP-b-S02', repo: 'site', ref: 'engine#730' },
      ] },
    ]);
    for (const e of inputs.goal.epics.value) {
      assert.deepEqual(keys(e), ['id', 'refs', 'stories'], e.id);
      for (const st of e.stories) assert.deepEqual(keys(st), ['id', 'ref', 'repo'], `${e.id} ${st.id}`);
    }
    // The shipped epic, and the lane marked shipped, are not in it.
    assert.equal(JSON.stringify(inputs.goal.epics.value).includes('EP-s'), false);
    // A ready epic whose every lane is skipped has no lane left to build, so it is not in it either.
    assert.equal(JSON.stringify(inputs.goal.epics.value).includes('EP-z'), false);
    assert.equal(inputs.goal.epics.value[0].stories.some((st) => st.id === 'EP-a-S02' && st.repo === 'engine'), false);
  } finally { s.done(); }
});

test('contract: inputs.json goal.covered — {value, status, source}; the covered items\' refs in the goal\'s item order, and [] when none is covered (TC-85)', () => {
  const s = tc84Product();
  try {
    assert.equal(planGoal(s, TC84_GOAL, 'G-tc-eighty-five').ok, true);
    const covered = readInputs(s, 'G-tc-eighty-five').goal.covered;
    assertInputForm(covered, 'goal.covered');
    // engine#772 is covered (EP-b is ready, EP-s shipped); engine#784 too (EP-z is ready, with nothing left);
    // engine#780 takes no epic; engine#785 takes EP-q, still in Shape, so not every epic it takes is ready.
    assert.deepEqual(covered.value, ['engine#730', 'engine#735', 'engine#772', 'engine#784']);
    // A goal where no item is covered: one item linked to nothing, one linked to an epic still in Shape.
    epicAt(s.root, 'EP-n', [{ repos: ['engine'] }], { ready: false });
    linkIssues(s.root, 'EP-n', [781]);
    assert.equal(planGoal(s, 'issues:engine#780,engine#781', 'G-tc-none-covered').ok, true);
    const none = readInputs(s, 'G-tc-none-covered').goal;
    assertInputForm(none.covered, 'goal.covered');
    assert.deepEqual(none.covered.value, []);
    assertInputForm(none.epics, 'goal.epics');
    assert.deepEqual(none.epics.value, []);
  } finally { s.done(); }
});

test('contract: inputs.json goal.epics and the @<repo> story id — in an epic: goal a story naming two repos is <story-id>@<repo> per repo, one naming one repo its plain id: on the items, goal.epics and the breakdown (TC-86)', () => {
  const s = twoRepoProduct();
  try {
    epicAt(s.root, 'EP-pay', [{ repos: ['site', 'engine'] }, { repos: ['engine'] }]);
    // readGoal: the items.
    const r = A.readGoal(s.root, 'epic:EP-pay', { env: s.env, runner: githubRunner(s) });
    assert.equal(r.ok, true, r.message);
    assert.deepEqual(r.items.map((i) => [i.ref, i.repo]), [['EP-pay-S01@engine', 'engine'], ['EP-pay-S01@site', 'site'], ['EP-pay-S02', 'engine']]);
    // The plan: inputs.json's items and goal.epics, and plan.json's breakdown.
    const a = planGoal(s, 'epic:EP-pay', 'G-tc-eighty-six');
    assert.equal(a.ok, true, JSON.stringify(a));
    const inputs = readInputs(s, 'G-tc-eighty-six');
    assert.deepEqual(inputs.goal.items.map((i) => i.ref), ['EP-pay-S01@engine', 'EP-pay-S01@site', 'EP-pay-S02']);
    assert.deepEqual(inputs.goal.epics.value, [{
      id: 'EP-pay',
      refs: ['EP-pay-S01@engine', 'EP-pay-S01@site', 'EP-pay-S02'],
      stories: [
        { id: 'EP-pay-S01', repo: 'engine', ref: 'EP-pay-S01@engine' },
        { id: 'EP-pay-S01', repo: 'site', ref: 'EP-pay-S01@site' },
        { id: 'EP-pay-S02', repo: 'engine', ref: 'EP-pay-S02' },
      ],
    }]);
    const b = JSON.parse(fs.readFileSync(path.join(s.root, 'autopilot', 'G-tc-eighty-six', 'plan.json'), 'utf8')).breakdown;
    // A story id takes @<repo> while it has more than one lane left to build (Owner decision 26), so the
    // breakdown names each lane by its own id, the same as its ref.
    assert.deepEqual(b.epics, [{
      id: 'EP-pay',
      stories: [
        { id: 'EP-pay-S01@engine', ref: 'EP-pay-S01@engine', repo: 'engine', tasks: 2 },
        { id: 'EP-pay-S01@site', ref: 'EP-pay-S01@site', repo: 'site', tasks: 2 },
        { id: 'EP-pay-S02', ref: 'EP-pay-S02', repo: 'engine', tasks: 2 },
      ],
    }]);
  } finally { s.done(); }
});
