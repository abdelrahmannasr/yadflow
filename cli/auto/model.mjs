// The Autopilot planning model (formulaVersion autopilot-model/3), for three tracks: classic, autopilot-build
// and autopilot-full. autopilot-full is model v1's autopilot network, with the /3 changes below; autopilot-build is the same
// network with no Shape activities (EP-autopilot-run-S05 R9, R10). The ready epics the goal takes
// (`goal.epics`) bring their real stories, with no Shape, on every track; autopilot-build then holds only them.
// /3 adds to /2: the planning task split into spec and tasks by rates.specSharePermille (its time and cost), at
// least 2 tasks a story, the checks activity, each scenario's work time and the hard stop set from it
// (EP-autopilot-run-budgets-S01).
//
// Pure: it imports nothing, does no input or output, reads no clock, no locale and no random source,
// and uses whole numbers only (minutes, tokens, per mille, micro-dollars), with every division rounded
// down. Every tie is broken by a stable string id. The report page inlines this same file, so the CLI and
// the page always give the same plan, to the byte.
//
// Ported from the worked example in the Product (research/autopilot/worked-example/model.mjs); that copy
// is the reference, not a dependency. The method is in the epic's analysis ("The operations research
// model"): F1 three-point mean, F2 the critical path, F3 expected attempts, F4 a serial schedule with
// k agents and per-repo lanes, F5 every k from 1 to kMax, F8 risk measures, F9 the Pareto set and the
// fastest, cheapest and balanced scenarios.

export const FORMULA_VERSION = 'autopilot-model/3';
// The tracks, in the order they are computed. Scenario ids are <track>/<policy>/k<agents>.
export const TRACKS = Object.freeze(['autopilot-build', 'autopilot-full', 'classic']);
const isAutopilot = (track) => track !== 'classic';
export const NA = 'not available';

// Sizing table v1: the defaults when the inputs carry no calibrated sizing.
export const SIZING_V1 = Object.freeze({ maxStoriesPerEpic: 5, tasksPerStory: Object.freeze({ a: 1, m: 1, b: 8 }) });
const CHORE_TYPES = ['bug', 'enhancement', 'tech-debt'];
const STEPS = { chore: ['epic', 'stories'], 'analysis-first': ['analysis', 'epic', 'architecture', 'ui-design', 'stories'] };

const fdiv = (a, b) => Math.floor(a / b);
const cmpStr = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
const byId = (x, y) => cmpStr(x.id, y.id);
const sortStr = (list) => list.slice().sort(cmpStr);
function isqrt(n) { // the floor of the square root of a non-negative whole number, by integer Newton steps
  if (n < 2) return n;
  let x = n, y = fdiv(x + 1, 2);
  while (y < x) { x = y; y = fdiv(x + fdiv(n, x), 2); }
  return x;
}

// An input is not available when it is missing, its status says so, or its value is the "not available" word.
export function isNotAvailable(field) {
  if (field === undefined || field === null || field === NA) return true;
  if (typeof field === 'object' && !Array.isArray(field) && 'status' in field) {
    if (field.status === 'not-available' || field.status === NA) return true;
    return field.value === undefined || field.value === null || field.value === NA;
  }
  return false;
}
const raw = (field) => (field && typeof field === 'object' && 'value' in field ? field.value : field);

// Reads an input for one evaluation. When it is not available, the output fields it feeds (`feeds`) are
// marked in `na` and `fallback` is used inside the arithmetic only; those fields then read "not available".
function reader(na) {
  return (field, feeds, fallback) => {
    if (isNotAvailable(field)) { for (const f of feeds) na.add(f); return fallback; }
    return raw(field);
  };
}

// F3: expected attempts, in per mille, for a failure chance p in per mille (capped at 900).
export const attempts = (p) => fdiv(1_000_000, 1000 - Math.min(p, 900));

// F1 + F3: expected duration (minutes) and 36 × the variance, scaled by the expected attempts.
// Exact only while (b − a)² × E² stays below 2^53 (about 9 × 10^15): with E at most 10,000‰ (the 900‰ cap),
// that holds for a spread b − a under about 9,400 minutes per activity (the worked example's widest is 11,450
// for the deploy, at E = 1,000‰, which stays far below the limit).
function expectDur(t, E) {
  const six = t.a + 4 * t.m + t.b;
  return { d: fdiv(six * E, 6000), v36: fdiv((t.b - t.a) * (t.b - t.a) * E * E, 1_000_000) };
}
const wholeAtLeast1 = (n) => Number.isSafeInteger(n) && n >= 1;
const sum3 = (x, y) => ({ a: x.a + y.a, m: x.m + y.m, b: x.b + y.b });
const ZERO3 = Object.freeze({ a: 0, m: 0, b: 0 });

// ---- 1. Items → epics, stories and tasks (sizing table v1) ----
const priorityRank = (p) => { const n = /^P(\d+)$/.exec(String(p ?? '')); return n ? Number(n[1]) : 1_000_000; };
const refNumber = (ref) => { const n = /#(\d+)$/.exec(String(ref)); return n ? Number(n[1]) : 1_000_000_000; };

// `goal.epics` (the ready epics, each `{ id, refs, stories: [{ id, repo, ref }] }`) and `goal.covered` (the refs
// of the covered items), in the input form; a missing one reads as none. A malformed one throws.
const isStr = (x) => typeof x === 'string';
const listOf = (field) => (isNotAvailable(field) ? [] : raw(field));
function readyEpicsOf(g) {
  const list = listOf(g.epics);
  if (!Array.isArray(list)) throw new Error('model: goal.epics must be a list');
  for (const e of list) {
    if (!e || typeof e !== 'object' || !isStr(e.id)) throw new Error('model: goal.epics: each epic needs an id that is a string');
    if (!Array.isArray(e.refs) || !e.refs.every(isStr)) throw new Error(`model: goal.epics: the refs of ${e.id} must be a list of strings`);
    if (!Array.isArray(e.stories) || !e.stories.length) throw new Error(`model: goal.epics: ${e.id} has no stories`);
    for (const s of e.stories) {
      if (!s || typeof s !== 'object' || !isStr(s.id) || !isStr(s.repo) || !isStr(s.ref)) {
        throw new Error(`model: goal.epics: each story of ${e.id} needs an id, a repo and a ref that are strings`);
      }
    }
  }
  // A ready epic's id is never a guessed epic's (E<n>), and no two ready epics share one: either would give two
  // activities the same id, which the scheduling maps (keyed by id) cannot hold.
  const ids = new Set();
  for (const e of list) {
    if (/^E\d+$/.test(e.id)) throw new Error(`model: goal.epics: ${e.id} is the form of a guessed epic's id`);
    if (ids.has(e.id)) throw new Error(`model: goal.epics: the epic ${e.id} is listed twice`);
    const guessedStory = e.stories.find((s) => /^E\d+-S\d+$/.test(s.id));
    if (guessedStory) throw new Error(`model: goal.epics: ${guessedStory.id} is the form of a guessed story's id`);
    ids.add(e.id);
  }
  return list.slice().sort(byId);
}
function coveredOf(g, items) {
  const list = listOf(g.covered);
  if (!Array.isArray(list)) throw new Error('model: goal.covered must be a list');
  const refs = new Set(items.map((it) => it.ref));
  for (const ref of list) {
    if (!isStr(ref)) throw new Error('model: goal.covered: each ref must be a string');
    if (!refs.has(ref)) throw new Error(`model: goal.covered: ${ref} is not one of the goal's items`);
  }
  return new Set(list);
}

// The breakdown, and the ids of its ready epics (the epics that are not guessed, so have no Shape activities).
// The ready epics come first, sorted by id, each story `{ id, ref, repo, tasks }`: `id` the story id, or
// `<story-id>@<repo>` when the epic has more than one lane of that story. Then the guessed epics E1… of the
// items that are not covered (not in `goal.covered`), grouped as before. `route` is read from those items only.
function shapeOf(inputs) {
  const g = inputs.goal || {};
  const all = g.items || [];
  const ready = readyEpicsOf(g);
  const covered = coveredOf(g, all);
  const items = all.filter((it) => !covered.has(it.ref)).sort((x, y) =>
    priorityRank(x.priority) - priorityRank(y.priority) || refNumber(x.ref) - refNumber(y.ref) || cmpStr(String(x.ref), String(y.ref)));
  const sizing = inputs.sizing || {};
  const per = isNotAvailable(sizing.maxStoriesPerEpic) ? SIZING_V1.maxStoriesPerEpic : raw(sizing.maxStoriesPerEpic);
  if (!wholeAtLeast1(per)) throw new Error('model: sizing.maxStoriesPerEpic must be a whole number of at least 1');
  const t = isNotAvailable(sizing.tasksPerStory) ? SIZING_V1.tasksPerStory : raw(sizing.tasksPerStory);
  const tasks = Math.max(2, fdiv(t.a + 4 * t.m + t.b, 6)); // at least 2: task 1 is the lane's planning task (R4)
  const epics = ready.map((e) => {
    const lanes = e.stories.slice().sort((x, y) => cmpStr(x.id, y.id) || cmpStr(x.repo, y.repo));
    const many = (id) => lanes.filter((s) => s.id === id).length > 1;
    return { id: e.id, stories: lanes.map((s) => ({ id: many(s.id) ? `${s.id}@${s.repo}` : s.id, ref: s.ref, repo: s.repo, tasks })) };
  });
  const seen = new Set();
  for (const s of epics.flatMap((e) => e.stories)) {
    if (seen.has(s.id)) throw new Error(`model: goal.epics: the lane ${s.id} is listed twice`);
    seen.add(s.id);
  }
  const guessed = [];
  items.forEach((it, i) => {
    const e = fdiv(i, per);
    (guessed[e] ||= { id: `E${e + 1}`, stories: [] })
      .stories.push({ id: `E${e + 1}-S${(i % per) + 1}`, ref: it.ref, repo: it.repo || g.repo, tasks });
  });
  // An item with no type is planned as an enhancement (intake flags it unclear); any other type leaves the chore route.
  const route = items.every((it) => CHORE_TYPES.includes(it.type || 'enhancement')) ? 'chore' : 'analysis-first';
  return { wbs: { epics: [...epics, ...guessed], route, tasksPerStory: tasks }, ready: new Set(ready.map((e) => e.id)) };
}

export const breakdown = (inputs) => shapeOf(inputs).wbs;

// ---- 2. The activity network for one track and one tier policy ----
// `ready`: the ids of the ready epics. Their stories have no Shape activities on any track (their Shape is done),
// and when there is one, autopilot-build holds only them: it does not take the items that are not covered.
function network(inputs, wbs, ready, track, pol, read) {
  const D = inputs.durations || {}, R = inputs.rates || {}, T = inputs.tokens || {};
  const rework = R.rework || {};
  const acts = [];
  const add = (a) => { acts.push(a); return a.id; };
  const auto = isAutopilot(track);
  const build = track === 'autopilot-build'; // the Build-only track starts at the stories: no Shape activities
  const epics = build && ready.size ? wbs.epics.filter((e) => ready.has(e.id)) : wbs.epics;
  const reworkOf = (step, tier) => {
    const base = read(rework[step], ['time', 'claude', 'openai', 'risk'], 0);
    return tier === 'sonnet' ? base * read(R.sonnetReworkFactor, ['time', 'claude', 'openai', 'risk'], 1) : base;
  };
  const gateWait = (kind) => {
    const all = D.classicGateWait;
    if (isNotAvailable(all)) return read(all, ['time'], ZERO3);
    return read(raw(all)[kind], ['time'], ZERO3);
  };
  // R1: the share (per mille) of a lane's planning task spent on the spec. Not available: every time and cost of the
  // scenario reads "not available"; 500 is used inside the arithmetic only, so the guard below still passes.
  const specShare = read(R.specSharePermille, ['time', 'claude', 'openai'], 500);
  if (!Number.isSafeInteger(specShare) || specShare < 1 || specShare > 999) {
    throw new Error('model: rates.specSharePermille must be a whole number from 1 to 999');
  }
  const lastShape = {};
  for (const e of build ? [] : epics.filter((x) => !ready.has(x.id))) {
    let prev = null;
    for (const kind of STEPS[wbs.route]) {
      prev = add({ id: `${e.id}.${kind}`, kind: 'author', repo: 'product', agent: true, pred: prev ? [prev] : [],
        ...expectDur(read(D.shapeAuthor, ['time'], ZERO3), 1000), cost: { plan: T.perTaskPr } });
      const gate = auto ? sum3(read(D.agentGateReview, ['time'], ZERO3), read(D.ci, ['time'], ZERO3)) : gateWait(kind);
      prev = add({ id: `${e.id}.${kind}-review`, kind: auto ? 'agent-gate' : 'human-gate', repo: null, agent: auto,
        pred: [prev], ...expectDur(gate, 1000), cost: auto ? { review: T.review } : null, merge: true });
    }
    lastShape[e.id] = prev;
  }
  const lastOfStory = [];
  for (const e of epics) for (const s of e.stories) {
    let prev = lastShape[e.id] ?? null; // with no Shape before it, a story's first task has no predecessor
    for (let k = 1; k <= s.tasks; k++) {
      const tid = `${s.id}.T${k}`;
      const E = attempts(reworkOf('implement', pol.build) + (k === 1 ? reworkOf('tasks', pol.plan) : 0));
      const work = expectDur(read(D.taskWork, ['time'], ZERO3), E);
      if (k === 1) {
        // R2: task 1 is the lane's planning task, as two activities: `.spec`, then `.tasks` (which alone carries the
        // attempts). `.spec` takes the share of the duration and variance, at least 1 minute once the task has 2;
        // `.tasks` the rest, so the two add up to the task. `costing` splits the cost the same way (R3).
        const d = Math.max(fdiv(work.d * specShare, 1000), work.d >= 2 ? 1 : 0), v36 = fdiv(work.v36 * specShare, 1000);
        const cost = (part) => ({ task: { volume: T.perTaskPr, E }, split: { part, share: specShare } });
        prev = add({ id: `${s.id}.spec`, kind: 'spec', repo: s.repo, agent: true, pred: prev ? [prev] : [], d, v36, cost: cost('spec') });
        prev = add({ id: `${s.id}.tasks`, kind: 'tasks', repo: s.repo, agent: true, pred: [prev],
          d: work.d - d, v36: work.v36 - v36, E, cost: cost('tasks') });
      } else {
        prev = add({ id: `${tid}.work`, kind: 'work', repo: s.repo, agent: true, pred: prev ? [prev] : [],
          ...work, E, cost: { task: { volume: T.perTaskPr, E } } });
      }
      const rev = auto ? sum3(read(D.agentPrReview, ['time'], ZERO3), read(D.ci, ['time'], ZERO3)) : read(D.classicPrWait, ['time'], ZERO3);
      let review = expectDur(rev, 1000);
      if (auto) {
        // R5: the task's CI time is its own activity, `.checks`, after the work and before the review. It is cut out
        // of the review, which keeps the rest of its duration and variance, so the two add up to the review before.
        const checks = expectDur(read(D.ci, ['time'], ZERO3), 1000);
        prev = add({ id: `${tid}.checks`, kind: 'checks', repo: null, agent: true, pred: [prev], ...checks, cost: null });
        review = { d: review.d - checks.d, v36: review.v36 - checks.v36 };
      }
      prev = add({ id: `${tid}.review`, kind: auto ? 'agent-review' : 'human-review', repo: null, agent: auto,
        pred: [prev], ...review, cost: auto ? { review: T.review } : null, merge: true });
      if (auto) {
        const resp = read(D.ownerStopResponse, ['time'], ZERO3), p = read(R.stopPerTask, ['time', 'owner'], 0);
        const exp = { a: fdiv(resp.a * p, 1000), m: fdiv(resp.m * p, 1000), b: fdiv(resp.b * p, 1000) };
        prev = add({ id: `${tid}.stop`, kind: 'owner-stop', repo: null, agent: false, pred: [prev], ...expectDur(exp, 1000), stopPermille: p });
      }
    }
    lastOfStory.push(prev);
  }
  add({ id: 'Z.deploy', kind: 'owner-deploy', repo: null, agent: false, pred: sortStr(lastOfStory),
    ...expectDur(read(D.deployWait, ['time'], ZERO3), 1000) });
  return acts.sort(byId);
}

// ---- 3. The cost of one activity, in micro-dollars at API list price (tenths of $/MTok × tokens ÷ 10) ----
function costing(inputs, pol, read) {
  const P = inputs.prices || {};
  const price = (model) => read(P[model], ['claude', 'openai'], null); // an unknown price: its pool is unknown too
  const pool = (p) => (p && p.vendor === 'openai' ? 'openai' : 'claude');
  const claudeTokens = (vol, p) => (p ? fdiv((vol.input || 0) * p.input + (vol.cacheWrite || 0) * p.cacheWrite
    + (vol.cacheRead || 0) * p.cacheRead + (vol.output || 0) * p.output, 10) : 0);
  const reviewTokens = (vol, p) => {
    if (!p || !Number.isSafeInteger(vol.input)) return 0; // an unknown volume: its pool already reads "not available"
    const fresh = vol.input - vol.cachedInput, out = vol.output + vol.reasoning;
    if (p.vendor === 'openai') return fdiv(fresh * p.input + vol.cachedInput * p.cachedInput + out * p.output, 10);
    return fdiv(fresh * p.input + vol.cachedInput * p.cacheRead + out * p.output, 10); // same vendor: cached input read as cache reads
  };
  const T = inputs.tokens || {};
  return (a) => {
    const out = { claude: 0, openai: 0 };
    if (!a.cost) return out;
    const put = (model, amount) => { out[pool(price(model))] += amount; };
    const volume = (field, model) => read(field, [pool(price(model))], {});
    if (a.cost.plan) put(pol.plan, claudeTokens(volume(a.cost.plan, pol.plan), price(pol.plan)));
    if (a.cost.task) {
      const E = a.cost.task.E;
      const share = read(T.planShare, [pool(price(pol.plan)), pool(price(pol.build))], 0);
      const part = (vol, s) => Object.fromEntries(Object.keys(vol).sort().map((k) => [k, fdiv(fdiv(vol[k] * s, 1000) * E, 1000)]));
      put(pol.plan, claudeTokens(part(volume(a.cost.task.volume, pol.plan), share), price(pol.plan)));
      put(pol.build, claudeTokens(part(volume(a.cost.task.volume, pol.build), 1000 - share), price(pol.build)));
    }
    if (a.cost.review) put(pol.review, reviewTokens(volume(a.cost.review, pol.review), price(pol.review)));
    if (a.cost.split) { // R3: the planning task's cost, worked out whole, then split per pool: `.spec` its share, `.tasks` the rest
      for (const p of ['claude', 'openai']) {
        const spec = fdiv(out[p] * a.cost.split.share, 1000);
        out[p] = a.cost.split.part === 'spec' ? spec : out[p] - spec;
      }
    }
    return out;
  };
}

// R3a, for tests only: the activities of one track and one policy, sorted by id, as the plan works them out (the
// `.spec` and `.tasks` split included). `plan()` does not call it and the page is not given it. `E` is null when the
// activity has no attempts; a time or a pool the plan cannot know reads "not available".
export function activitiesOf(inputs, track, policyId) {
  if (!TRACKS.includes(track)) throw new Error(`model: no track ${track}`);
  const list = isAutopilot(track) ? (inputs.policies || []) : [inputs.classicPolicy];
  const pol = list.find((x) => x && x.id === policyId);
  if (!pol) throw new Error(`model: no policy ${policyId} on the ${track} track`);
  const { wbs, ready } = shapeOf(inputs);
  const na = new Set();
  const read = reader(na);
  const acts = network(inputs, wbs, ready, track, pol, read);
  const costOf = costing(inputs, pol, read);
  const costs = acts.map(costOf); // every read first, so `na` is whole before any value is read from it
  const time = (x) => (na.has('time') ? NA : x);
  return acts.map((a, i) => {
    const c = costs[i];
    return { id: a.id, kind: a.kind, repo: a.repo, agent: a.agent, d: time(a.d), v36: time(a.v36), E: a.E ?? null,
      cost: { claude: na.has('claude') ? NA : c.claude, openai: na.has('openai') ? NA : c.openai }, merge: a.merge === true };
  });
}

// ---- 4. The critical path (F2) ----
function cpm(acts) {
  const by = Object.fromEntries(acts.map((a) => [a.id, a]));
  const order = []; const seen = new Set();
  const visit = (a) => { if (seen.has(a.id)) return; seen.add(a.id); sortStr(a.pred).forEach((p) => visit(by[p])); order.push(a); };
  acts.forEach(visit);
  const es = {}, ef = {};
  for (const a of order) { es[a.id] = Math.max(0, ...a.pred.map((p) => ef[p])); ef[a.id] = es[a.id] + a.d; }
  const S = Math.max(...order.map((a) => ef[a.id]));
  const succ = {}; for (const a of order) for (const p of a.pred) (succ[p] ||= []).push(a.id);
  const lf = {}, ls = {};
  for (const a of order.slice().reverse()) { lf[a.id] = Math.min(S, ...(succ[a.id] || []).map((s) => ls[s])); ls[a.id] = lf[a.id] - a.d; }
  const critical = new Set(order.filter((a) => ls[a.id] === es[a.id]).map((a) => a.id));
  // the variance along one critical chain: follow zero-slack predecessors back from the end, ties by id
  let v36 = 0;
  let cur = sortStr(order.filter((a) => ef[a.id] === S && ls[a.id] === es[a.id]).map((a) => a.id))[0];
  while (cur) { v36 += by[cur].v36; const at = es[cur]; cur = sortStr(by[cur].pred.filter((p) => ef[p] === at && ls[p] === es[p]))[0]; }
  return { S, lf, critical, v36 };
}

// ---- 5. A serial schedule with k agents and at most `lanes` agents per repo (F4) ----
function schedule(acts, k, lanes, lf) {
  const by = Object.fromEntries(acts.map((a) => [a.id, a]));
  const done = {}; const busy = []; // the agent activities placed so far: {s, f, repo}
  const fits = (s, d, repo) => { // checked at every moment the window [s, s + d) changes
    const f = s + d;
    const points = [s, ...busy.map((b) => b.s).filter((t) => t > s && t < f)];
    return points.every((p) => {
      let n = 0, r = 0;
      for (const b of busy) if (b.s <= p && p < b.f) { n++; if (repo && b.repo === repo) r++; } // a review (repo null) takes an agent, not a lane
      return n < k && r < lanes;
    });
  };
  // A task's `.checks` is ranked by its review's latest finish, so the two stay together: CI and the review were one
  // block before AD22 split them, and a waiting `.checks` must not jump ahead of every ready review.
  // The tie-break uses the review's id too, so no other activity can sort between the two.
  const pairOf = (id) => (by[id].kind === 'checks' ? id.replace(/\.checks$/, '.review') : id);
  const rank = (id) => lf[pairOf(id)];
  const left = new Set(acts.map((a) => a.id));
  while (left.size) {
    const eligible = [...left].filter((id) => by[id].pred.every((p) => p in done))
      .sort((x, y) => rank(x) - rank(y) || cmpStr(pairOf(x), pairOf(y)) || cmpStr(x, y));
    const a = by[eligible[0]];
    const ready = Math.max(0, ...a.pred.map((p) => done[p].f));
    let s = ready;
    if (a.agent && a.d > 0) {
      const cands = [ready, ...busy.map((b) => b.f).filter((t) => t > ready)].sort((x, y) => x - y);
      s = cands.find((t) => fits(t, a.d, a.repo));
      busy.push({ s, f: s + a.d, repo: a.repo });
    }
    done[a.id] = { s, f: s + a.d };
    left.delete(a.id);
  }
  return { makespan: Math.max(...Object.values(done).map((x) => x.f)), times: done };
}

// The largest Claude spend booked (at each activity's start) in any 300-minute window.
function peakFiveHour(acts, times, costOf) {
  const starts = acts.map((a) => ({ s: times[a.id].s, c: costOf(a).claude })).sort((x, y) => x.s - y.s);
  let best = 0;
  for (const w of starts) best = Math.max(best, starts.filter((x) => x.s >= w.s && x.s < w.s + 300).reduce((n, x) => n + x.c, 0));
  return best;
}

// ---- 6. Every (track, policy, k); the Pareto set; the three named scenarios ----
export function plan(inputs, calibration = null) {
  const { wbs, ready } = shapeOf(inputs);
  const R = inputs.resources || {};
  if (isNotAvailable(R.lanesPerRepo)) throw new Error('model: resources.lanesPerRepo is required');
  const lanes = raw(R.lanesPerRepo);
  if (!wholeAtLeast1(lanes)) throw new Error('model: resources.lanesPerRepo must be a whole number of at least 1');
  const repos = new Set(['product', ...wbs.epics.flatMap((e) => e.stories.map((s) => s.repo))]);
  const kMax = isNotAvailable(R.kMax) ? lanes * repos.size : raw(R.kMax);
  if (!wholeAtLeast1(kMax)) throw new Error('model: resources.kMax must be a whole number of at least 1');
  // The Autopilot policies run on both Autopilot tracks.
  const family = { classic: [inputs.classicPolicy].filter(Boolean), autopilot: (inputs.policies || []).filter(Boolean) };
  for (const f of ['autopilot', 'classic']) {
    if (!family[f].length) throw new Error(`model: the ${f} track needs at least one policy`);
  }
  const scenarios = [];
  const tracks = {};
  for (const track of TRACKS) {
    const options = [];
    for (const pol of family[isAutopilot(track) ? 'autopilot' : 'classic']) {
      const na = new Set();
      const read = reader(na);
      const acts = network(inputs, wbs, ready, track, pol, read);
      const c = cpm(acts);
      const costOf = costing(inputs, pol, read);
      const cost = acts.reduce((s, a) => { const x = costOf(a); return { claude: s.claude + x.claude, openai: s.openai + x.openai }; }, { claude: 0, openai: 0 });
      const extraAttempts = acts.filter((a) => a.E).reduce((s, a) => s + a.E - 1000, 0);
      const merges = acts.filter((a) => a.merge).length;
      const P = inputs.prices || {};
      const vendor = (m) => (isNotAvailable(P[m]) ? null : raw(P[m]).vendor);
      let sameVendor = false;
      if (isAutopilot(track)) {
        if (vendor(pol.review) === null || vendor(pol.build) === null) na.add('risk');
        sameVendor = vendor(pol.review) !== null && vendor(pol.review) === vendor(pol.build);
      }
      const penalty = sameVendor ? read((inputs.rates || {}).sameVendorReviewPenaltyPermille, ['risk'], 0) : 0;
      const stops = acts.filter((a) => a.stopPermille).reduce((s, a) => s + a.stopPermille, 0);
      // owner actions (per mille): every human gate and human PR review, the expected stops, and the deploy
      const ownerActs = 1000 * acts.filter((a) => a.kind === 'human-gate' || a.kind === 'human-review' || a.kind === 'owner-deploy').length + stops;
      const z = read(inputs.zTable, ['p90'], { p90: 0 });
      const ceil = read(inputs.ceilingPermille, ['ceiling'], 0);
      const weekCap = read(R.weeklyCapacityMicroUsd, ['limit'], 0);
      const fiveCap = read(R.fiveHourCapacityMicroUsd, ['limit'], 0);
      const sigma6 = isqrt(c.v36); // 6σ of the critical chain
      const hasTime = !na.has('time');
      const pools = { claude: !na.has('claude'), openai: !na.has('openai') };
      const total = pools.claude && pools.openai ? cost.claude + cost.openai : NA;
      // R7: the work time is the sum of the agent activities' durations, so it is the same for every k.
      const workTimeMin = hasTime ? acts.filter((a) => AGENT_KINDS.includes(a.kind)).reduce((n, a) => n + a.d, 0) : NA;
      for (let k = 1; k <= kMax; k++) {
        const sch = schedule(acts, k, lanes, c.lf);
        const timeMin = hasTime ? sch.makespan : NA;
        const limitOk = !na.has('limit') && pools.claude && hasTime && weekCap > 0 && fiveCap > 0;
        options.push({
          id: `${track}/${pol.id}/k${k}`, track, policy: pol.id, agents: k,
          // R11: the Build track is an estimate when it is computed from guessed stories, that is, when no epic is ready.
          ...(track === 'autopilot-build' && !ready.size ? { estimate: true } : {}),
          timeMin,
          workTimeMin,
          timeP90Min: hasTime && !na.has('p90') ? sch.makespan + fdiv(z.p90 * sigma6, 6000) : NA,
          costMicroUsd: { claude: pools.claude ? cost.claude : NA, openai: pools.openai ? cost.openai : NA, total },
          limitShare: limitOk
            ? { fiveHourPermille: fdiv(1000 * peakFiveHour(acts, sch.times, costOf), fiveCap), weekPermille: fdiv(1000 * cost.claude, weekCap) }
            : NA,
          ownerActionsPermille: na.has('owner') ? NA : ownerActs,
          unreviewedMerges: isAutopilot(track) ? merges : 0,
          riskScore: na.has('risk') ? NA : extraAttempts + (sameVendor ? merges * penalty : 0),
          hardStopAt: {
            // R8: the hard stop's time is the work time × the ceiling; `timeMin` stays the finish time.
            timeMin: workTimeMin !== NA && !na.has('ceiling') ? fdiv(workTimeMin * ceil, 1000) : NA,
            costMicroUsd: total !== NA && !na.has('ceiling') ? fdiv(total * ceil, 1000) : NA,
          },
          _times: sch.times, _crit: c.critical, _acts: acts, _hasTime: hasTime, _costOf: costOf,
        });
      }
    }
    const named = rank(options);
    for (const o of options.slice().sort(byId)) {
      const { _times, _crit, _acts, _hasTime, _costOf, ...s } = o;
      if (Object.values(named.picks).includes(o.id)) {
        s.timeline = _acts.map((a) => (_hasTime
          ? { id: a.id, kind: a.kind, start: _times[a.id].s, finish: _times[a.id].f, critical: _crit.has(a.id) }
          : { id: a.id, kind: a.kind, start: NA, finish: NA, critical: NA }));
        s.budgets = budgetsOf(s, _acts, _times, _costOf);
      }
      scenarios.push(s);
    }
    tracks[track] = { ...named.picks, pareto: named.pareto };
  }
  let calibrationVersion = calibration && calibration.calibrationVersion !== undefined ? calibration.calibrationVersion : inputs.calibrationVersion;
  if (calibrationVersion === undefined || calibrationVersion === null) calibrationVersion = NA;
  return {
    formulaVersion: FORMULA_VERSION,
    calibrationVersion,
    inputsSha: inputsSha(inputs),
    breakdown: wbs,
    scenarios: scenarios.sort(byId),
    tracks,
  };
}

// R12: a named scenario's per-activity budgets, one per agent activity, sorted by id (the activities already are).
// "not available" when its time or total cost is not known. The guard checks the sums against the scenario's total
// cost and its work time (finish − start over the agents' timeline kinds, and the scenario's `workTimeMin`); on valid
// inputs it cannot fire.
const AGENT_KINDS = ['author', 'spec', 'tasks', 'work', 'checks', 'agent-gate', 'agent-review'];
function budgetsOf(s, acts, times, costOf) {
  if (!Number.isSafeInteger(s.timeMin) || !Number.isSafeInteger(s.costMicroUsd.total)) return NA;
  const budgets = {};
  let cost = 0, time = 0;
  for (const a of acts.filter((x) => x.agent)) {
    const c = costOf(a);
    budgets[a.id] = { costMicroUsd: c.claude + c.openai, timeMin: a.d };
    cost += budgets[a.id].costMicroUsd;
    time += a.d;
  }
  const work = acts.filter((a) => AGENT_KINDS.includes(a.kind)).reduce((n, a) => n + times[a.id].f - times[a.id].s, 0);
  if (cost !== s.costMicroUsd.total || time !== work || work !== s.workTimeMin) {
    throw new Error(`model: the budgets of ${s.id} do not sum to its cost and work time`);
  }
  return budgets;
}

// R10 (EP-autopilot-run-budgets-S01): the budget of one unit `<story-id>/<repo>/<step>` of a named scenario, read from
// the plan alone: `{ costMicroUsd, timeMin, share }`, or null when it cannot be read. The checks run in this order: the
// unit, the lane (so `pr` and `merge` of an unknown lane are null), its planned task count n ≥ 2, the scenario and its
// `budgets` (not readable: null for every step, fail closed). `pr` and `merge` have no activity: {0, 0, null}. The
// other steps sum their activities' entries; `share` is the implement sum ÷ (n − 1) or the checks sum ÷ n, each field
// rounded down, else null. Every value is an own property, and every entry a plain object whose own `costMicroUsd` and
// `timeMin` are whole numbers ≥ 0; anything else is null, never a guess. plan() does not call it. A classic scenario has
// no `.checks` or agent `.review` entries, so its checks and review units are null: pass an Autopilot scenario.
// The contract's unit steps, as `unitIdOk` (stops.mjs) and the step record (record.mjs) list them.
const UNIT_STEPS = Object.freeze(['spec', 'tasks', 'implement', 'checks', 'pr', 'review', 'merge']);
const UNIT_FORM = /^[^/\s]+\/[^/\s]+\/[a-z]+$/;
// Plain as `isPlainObject` (lib.mjs) reads it: an object, not an array. A null-prototype object is one.
const isPlainObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => (isPlainObj(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const ownList = (o, k) => { const v = own(o, k); return Array.isArray(v) ? v : []; };
const wholeAtLeast0 = (v) => Number.isSafeInteger(v) && v >= 0;
export function unitBudget(plan, scenarioId, unit) {
  if (typeof unit !== 'string' || unit.length > 200 || !UNIT_FORM.test(unit)) return null;
  const [storyId, repo, step] = unit.split('/');
  if (!UNIT_STEPS.includes(step)) return null;
  const lanes = ownList(own(plan, 'breakdown'), 'epics').flatMap((e) => ownList(e, 'stories'))
    .filter((s) => (own(s, 'id') === storyId || own(s, 'id') === `${storyId}@${repo}`) && own(s, 'repo') === repo);
  if (lanes.length !== 1) return null;
  const lane = own(lanes[0], 'id'), n = own(lanes[0], 'tasks');
  if (!Number.isSafeInteger(n) || n < 2) return null;
  if (typeof scenarioId !== 'string') return null;
  const found = ownList(plan, 'scenarios').filter((s) => own(s, 'id') === scenarioId);
  const budgets = found.length === 1 ? own(found[0], 'budgets') : undefined;
  if (!isPlainObj(budgets)) return null;
  if (step === 'pr' || step === 'merge') return { costMicroUsd: 0, timeMin: 0, share: null };
  let costMicroUsd = 0, timeMin = 0;
  const addUp = (id) => {
    const entry = own(budgets, id), c = own(entry, 'costMicroUsd'), t = own(entry, 'timeMin');
    if (!wholeAtLeast0(c) || !wholeAtLeast0(t)) return false;
    costMicroUsd += c;
    timeMin += t;
    return true;
  };
  // One id at a time, stopping at the first that cannot be read, so a huge `n` ends at its first missing entry.
  // An explicit choice, never a lookup in an object literal, whose missing keys would fall through to Object.prototype.
  if (step === 'spec' || step === 'tasks') {
    if (!addUp(`${lane}.${step}`)) return null;
  } else {
    const suffix = step === 'implement' ? 'work' : step; // checks, review
    for (let k = step === 'implement' ? 2 : 1; k <= n; k++) if (!addUp(`${lane}.T${k}.${suffix}`)) return null;
  }
  if (!wholeAtLeast0(costMicroUsd) || !wholeAtLeast0(timeMin)) return null; // a sum past the safe whole numbers
  const by = step === 'implement' ? n - 1 : step === 'checks' ? n : 0;
  return { costMicroUsd, timeMin, share: by ? { costMicroUsd: fdiv(costMicroUsd, by), timeMin: fdiv(timeMin, by) } : null };
}

// F9. The objectives are time, total cost and risk. The ranked set is the options known on every objective
// that any option of the track knows, so a "not available" value never wins over a known one. When no option
// knows them all, only the objectives every option knows are ranked, over all options.
const OBJECTIVES = [(o) => o.timeMin, (o) => o.costMicroUsd.total, (o) => o.riskScore];
function rank(options) {
  const known = (o, f) => typeof f(o) === 'number';
  let keys = OBJECTIVES.filter((f) => options.some((o) => known(o, f)));
  let pool = options.filter((o) => keys.every((f) => known(o, f)));
  if (!pool.length) { keys = OBJECTIVES.filter((f) => options.every((o) => known(o, f))); pool = options; }
  const obj = (o) => keys.map((f) => f(o));
  const dom = (x, y) => { const a = obj(x), b = obj(y); return a.every((u, i) => u <= b[i]) && a.some((u, i) => u < b[i]); };
  const same = (x, y) => obj(x).every((u, i) => u === obj(y)[i]);
  // keep the options no other option beats; among exact ties, keep the fewest agents
  const pareto = pool.filter((o) => !pool.some((p) => p !== o && (dom(p, o) || (same(p, o) && p.agents < o.agents)))).sort(byId);
  if (!pareto.length) return { picks: {}, pareto: [] };
  const ideal = keys.map((_, i) => Math.min(...pareto.map((o) => obj(o)[i])));
  const nadir = keys.map((_, i) => Math.max(...pareto.map((o) => obj(o)[i])));
  const norm = (o) => obj(o).map((u, i) => (nadir[i] === ideal[i] ? 0 : fdiv(1000 * (u - ideal[i]), nadir[i] - ideal[i])));
  const by = (f) => (keys.includes(f) ? (x, y) => f(x) - f(y) : () => 0);
  const [time, cost] = [by(OBJECTIVES[0]), by(OBJECTIVES[1])];
  const pick = (cmp) => pareto.slice().sort((x, y) => cmp(x, y) || byId(x, y))[0].id;
  const worst = (o) => Math.max(0, ...norm(o));
  const sum = (o) => norm(o).reduce((s, u) => s + u, 0);
  return {
    pareto: pareto.map((o) => o.id),
    picks: {
      fastest: pick((x, y) => time(x, y) || cost(x, y) || x.agents - y.agents),
      cheapest: pick((x, y) => cost(x, y) || time(x, y) || x.agents - y.agents),
      balanced: pick((x, y) => worst(x) - worst(y) || sum(x) - sum(y)),
    },
  };
}

// Stable JSON: keys sorted at every level, two-space indent, one final newline. The form that is written
// and hashed.
export function stableStringify(x) {
  const sort = (v) => (Array.isArray(v) ? v.map(sort)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
  return JSON.stringify(sort(x), null, 2) + '\n';
}

// The sha256 (hex) of the stable form of the inputs: the bytes `yad auto plan` writes as inputs.json.
export const inputsSha = (inputs) => sha256(stableStringify(inputs));

// SHA-256 of a string's UTF-8 bytes, as 64 hex digits. Written out here so the model needs no import and runs
// the same in Node and in the page.
const K256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
function utf8(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
      const lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo < 0xe000) { c = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00); i++; }
    }
    if (c >= 0xd800 && c < 0xe000) c = 0xfffd; // a lone surrogate, as UTF-8 encoders write it
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
export function sha256(str) {
  const bytes = utf8(str);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = fdiv(bitLen, 0x100000000), lo = bitLen >>> 0;
  bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return h.map((x) => x.toString(16).padStart(8, '0')).join('');
}
