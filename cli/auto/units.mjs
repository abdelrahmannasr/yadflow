// EP-autopilot-run-S08 (R1–R9) — the units of a run: the lanes still to build, their units in run order, the units
// held for the run, each unit's budget, limits and model, and the run id (contract EP-autopilot-run-budgets: API,
// "Unit ids" and "Unit budget"; the `end` record's `held`).
//
// Pure: it reads no file and no environment, and no clock or random source except `newRunId`'s defaults. The caller reads `inputs.json`, `plan.json` and the Build
// ledgers, and passes what they say. Only ids, fixed words and whole numbers go in an answer. The budgets come from
// `unitBudget` (model.mjs) and the limits from `sessionLimits` (session-args.mjs): nothing is computed again here.
import { randomBytes } from 'node:crypto';
import { forTerminal, isPlainObject } from '../lib.mjs';
import { unitBudget } from './model.mjs';
import { sessionLimits } from './session-args.mjs';
import { CEILING_PERMILLE, unitIdOk } from './stops.mjs';
import { runIdOk, storyIdOk } from './record.mjs';
import { POLICIES, PRICES } from './inputs.mjs';

// R2 (Owner decision 2): the units this story makes for a lane, in order. `review` and `merge` come with S10 and S11.
export const RUN_STEPS = Object.freeze(['spec', 'tasks', 'implement', 'checks', 'pr']);
// The step a lane's dependents wait on: its last unit here. The runner never merges, so a later lane waits on it
// for the whole run (R4).
const LAST_STEP = RUN_STEPS[RUN_STEPS.length - 1];
// R9 (Owner decision 15): no `--effort` is passed, and the actor's `effort` says so.
export const UNIT_EFFORT = 'default';
// The reason word of every budget refusal (R6, contract: S8 `usage-unreadable`).
const UNREADABLE = 'usage-unreadable';

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const own = (o, k) => (isPlainObject(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const ownList = (o, k) => { const v = own(o, k); return Array.isArray(v) ? v : []; };
const whole = (v, min) => Number.isSafeInteger(v) && v >= min;
// A value put in a message, made safe for the terminal.
const shown = (v) => forTerminal(String(v));
// `opts` as given, or {} for one that is not a plain object (null included).
const optsOf = (o) => (isPlainObject(o) ? o : {});

// A lane is `<story-id>/<repo>`, a unit `<lane>/<step>`.
export const laneId = (story, repo) => `${story}/${repo}`;
// A lane of `epic`: a story id by the Product's rule, of that epic, and a repo, whose every unit id is one (so a lane
// too long for its longest step's id is refused, never cut).
const laneOk = (story, repo, epic) => storyIdOk(story) && typeof epic === 'string' && story.startsWith(`${epic}-S`) && typeof repo === 'string'
  && RUN_STEPS.every((step) => unitIdOk(`${laneId(story, repo)}/${step}`));

// "Earlier story": by the story's number (`…-S<n>`), then by id, so `-S10` comes after `-S9`. storyIdOk ensures the number.
const storyNo = (id) => Number(/-S(\d+)$/.exec(id)[1]);
const byStory = (a, b) => storyNo(a) - storyNo(b) || cmp(a, b);

// The plan's id for a lane (R3): the `breakdown` story whose id is `<story>` or `<story>@<repo>` and whose repo is
// `<repo>`, as `unitBudget` finds it; null when there is not exactly one.
function planLaneId(plan, story, repo) {
  const found = ownList(own(plan, 'breakdown'), 'epics').flatMap((e) => ownList(e, 'stories'))
    .filter((s) => (own(s, 'id') === story || own(s, 'id') === `${story}@${repo}`) && own(s, 'repo') === repo);
  return found.length === 1 ? own(found[0], 'id') : null;
}

// The start of each `<lane>.spec` activity in the chosen scenario's timeline, by activity id. A start that is not a
// whole number (or "not available") is not read.
function specStarts(plan, scenarioId) {
  const found = ownList(plan, 'scenarios').filter((s) => own(s, 'id') === scenarioId);
  const starts = new Map();
  if (found.length !== 1) return starts;
  for (const a of ownList(found[0], 'timeline')) {
    const id = own(a, 'id'), start = own(a, 'start');
    if (typeof id === 'string' && id.endsWith('.spec') && whole(start, 0) && !starts.has(id)) starts.set(id, start);
  }
  return starts;
}

// `goal.epics` of inputs.json, plain or in its `{ value }` input form → the list, or null.
function epicList(epics) {
  const list = isPlainObject(epics) && Object.hasOwn(epics, 'value') ? epics.value : epics;
  return Array.isArray(list) ? list : null;
}

// R1–R4 — the run's lanes and units.
//   `epics`: inputs.json `goal.epics` (`[{ id, stories: [{ id, repo, ref }] }]`, or its `{ value }` form).
//   `ledger`: what the Build ledgers say of every lane of the goal's epics, `[{ epic, story, repo, started, shipped }]`:
//     `started` when the story's build-state already has that repo, `shipped` when the ledger has a ship for every
//     task of the lane; each a boolean when given (anything else, or shipped and not started, refuses the input). It
//     must list EVERY story lane of each goal epic (from the epic's stories/ files), started or not, in the goal or
//     not: an earlier unshipped lane it leaves out holds nothing, so R4's holding fails open. A lane of `epics` the
//     ledger does not name is neither started nor shipped.
//   `plan`, `scenarioId`: the decision's `plan.json` and chosen scenario, for the order (R3).
// → `{ ok: true, lanes, units, held, runnable, leftOut, warnings, total }`, or `{ ok: false, why }` when `epics` or
// the ledger cannot be read, or names a lane twice or a lane whose unit id is not one (fail closed).
//   `lanes`: the lanes of this run, in run order, each `{ lane, epic, story, repo, planId, start }`. A lane with no
//     readable `.spec` start (`start` null) runs after every lane with one, by lane id. `planId` is null when the plan
//     does not have the lane: then its budget is null, and the budget check stops the run (R41).
//   `units`: every unit of those lanes, in run order, each `{ id, lane, step, after, held }`; `after` the unit ids it
//     waits on (the lane's step before it; for `spec`, the last unit of each earlier lane it depends on).
//   `held`: `[{ unit, because }]`, in unit order, as the `end` record has it; `runnable`: the ids not held;
//   `leftOut`: the lanes that already have a Build state (Owner decision 6), sorted, and `warnings` one line for each; `total`: units.length.
export function runUnits({ epics, ledger = [], plan, scenarioId } = {}) {
  const list = epicList(epics);
  if (!list) return { ok: false, why: 'the goal\'s epics cannot be read' };
  if (!Array.isArray(ledger)) return { ok: false, why: 'the Build ledger facts cannot be read' };
  // Every lane of the goal's epics, by lane id: from the ledger, then the goal's own (the goal's epic wins).
  const known = new Map();
  const flag = (l, k) => (isPlainObject(l) && Object.hasOwn(l, k) ? l[k] : false);
  for (const l of ledger) {
    const story = own(l, 'story'), repo = own(l, 'repo'), epic = own(l, 'epic');
    if (!laneOk(story, repo, epic)) return { ok: false, why: 'a Build ledger lane is not a story of its epic and a repo' };
    const id = laneId(story, repo);
    if (known.has(id)) return { ok: false, why: `the Build ledger names ${id} twice` };
    const started = flag(l, 'started'), shipped = flag(l, 'shipped');
    if (typeof started !== 'boolean' || typeof shipped !== 'boolean') return { ok: false, why: `the Build ledger's started or shipped of ${id} is not true or false` };
    // A ship needs a Build state: a lane shipped and not started cannot be read, and would be built again.
    if (shipped && !started) return { ok: false, why: `the Build ledger says ${id} shipped with no Build state` };
    known.set(id, { lane: id, epic, story, repo, started, shipped, goal: false });
  }
  const goalLanes = new Set();
  for (const e of list) {
    const epic = own(e, 'id');
    if (typeof epic !== 'string' || !epic || !Array.isArray(own(e, 'stories'))) return { ok: false, why: 'an epic of the goal has no id or no stories' };
    for (const s of e.stories) {
      const story = own(s, 'id'), repo = own(s, 'repo');
      if (!laneOk(story, repo, epic)) return { ok: false, why: 'a lane of the goal is not a story of its epic and a repo' };
      const id = laneId(story, repo);
      if (goalLanes.has(id)) return { ok: false, why: `the goal names ${id} twice` };
      goalLanes.add(id);
      const k = known.get(id);
      if (k && k.epic !== epic) return { ok: false, why: `the Build ledger and the goal name different epics for ${id}` };
      known.set(id, { lane: id, epic, story, repo, started: !!k?.started, shipped: !!k?.shipped, goal: true });
    }
  }
  // R1: a lane the goal names is in the run unless it already has a Build state.
  const leftOut = [...known.values()].filter((l) => l.goal && l.started).map((l) => l.lane).sort(cmp);
  const inRun = [...known.values()].filter((l) => l.goal && !l.started);
  // R3: by the start of the plan's `<lane>.spec`, then by lane id; a lane with no start after every one with one.
  const starts = specStarts(plan, scenarioId);
  const lanes = inRun.map(({ lane, epic, story, repo }) => {
    const planId = planLaneId(plan, story, repo);
    const start = planId !== null && starts.has(`${planId}.spec`) ? starts.get(`${planId}.spec`) : null;
    return { lane, epic, story, repo, planId, start };
  }).sort((a, b) => (a.start === null) - (b.start === null) || (a.start ?? 0) - (b.start ?? 0) || cmp(a.lane, b.lane));
  // R4 (Owner decision 13): a lane depends on every earlier story's lane of its epic and repo that is not shipped,
  // in this run or not. The earliest of them is the one named in `because`.
  const dependsOn = (l) => [...known.values()]
    .filter((o) => o.epic === l.epic && o.repo === l.repo && !o.shipped && byStory(o.story, l.story) < 0)
    .sort((a, b) => byStory(a.story, b.story)).map((o) => o.lane);
  const units = [];
  const held = [];
  for (const l of lanes) {
    const deps = dependsOn(l);
    const because = deps.length ? `${deps[0]}/${LAST_STEP}` : null;
    RUN_STEPS.forEach((step, i) => {
      const id = `${l.lane}/${step}`;
      const after = i ? [`${l.lane}/${RUN_STEPS[i - 1]}`] : deps.map((d) => `${d}/${LAST_STEP}`);
      units.push({ id, lane: l.lane, step, after, held: because !== null });
      if (because) held.push({ unit: id, because });
    });
  }
  const warnings = leftOut.map((l) => `${l} already has a Build state, so this run leaves it out`);
  return { ok: true, lanes, units, held, runnable: units.filter((u) => !u.held).map((u) => u.id), leftOut, warnings, total: units.length };
}

// R5 — every unit that depends on `id`, directly or not, in the order of `units`, each `{ unit, because: id }`.
// `units` is `runUnits`' list (each `{ id, after }`). An id nothing waits on gives [].
export function heldBy(units, id) {
  if (!Array.isArray(units) || typeof id !== 'string') return [];
  // Only entries that are objects with a text id; the rest are skipped.
  const list = units.filter((u) => typeof own(u, 'id') === 'string');
  const waiting = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const u of list) {
      if (!waiting.has(u.id) && ownList(u, 'after').some((a) => waiting.has(a))) { waiting.add(u.id); grew = true; }
    }
  }
  return list.filter((u) => u.id !== id && waiting.has(u.id)).map((u) => ({ unit: u.id, because: id }));
}

// R6 — a unit's budget, `unitBudget(plan, scenarioId, unit)` itself. Pass the unit id `<story-id>/<repo>/<step>` with
// the story id as the Build ledger writes it (Reading 1), and an Autopilot scenario (Reading 3).
export const budgetOf = (plan, scenarioId) => (unit) => unitBudget(plan, scenarioId, unit);

const refuse = (why) => ({ ok: false, reason: UNREADABLE, why });

// R6, R7 — what one unit may spend, from its budget (`budgetOf`'s answer) and the ceiling multiple (2×, or the
// owner's new ceiling after S6). → `{ ok: true, kind, limits }` or `{ ok: false, reason: 'usage-unreadable', why }`:
//   `spec`, `tasks`: `kind: 'session'`, `limits` = sessionLimits(the unit's budget).
//   `implement`: `kind: 'session'`, `limits` = sessionLimits(its share), for each session (Owner decision 4).
//   `checks`: `kind: 'checks'`, `limits: { timeMin, timeoutMs }` for each run, ⌊share.timeMin × multiple ÷ 1000⌋
//     minutes. Its cost is 0 and is not read; a share's time below 1 minute is refused.
//   `pr`: `kind: 'none'`, `limits: null` (no session). Its budget must still be read: an unknown lane has none.
export function unitLimits(unit, budget, opts = {}) {
  const multiplePermille = Object.hasOwn(optsOf(opts), 'multiplePermille') ? opts.multiplePermille : CEILING_PERMILLE;
  if (!unitIdOk(unit)) return refuse('the unit id is not one');
  const step = unit.split('/')[2];
  if (!RUN_STEPS.includes(step)) return refuse(`${step} is not a unit step of this run`);
  if (!isPlainObject(budget)) return refuse('the unit has no budget in the plan');
  if (step === 'pr') {
    return own(budget, 'costMicroUsd') === 0 && own(budget, 'timeMin') === 0 ? { ok: true, kind: 'none', limits: null } : refuse('the pr unit\'s budget is not {0, 0}');
  }
  const share = own(budget, 'share');
  if ((step === 'implement' || step === 'checks') && !isPlainObject(share)) return refuse(`the unit's ${step} share cannot be read`);
  if (step === 'checks') {
    const shareMin = own(share, 'timeMin');
    if (!whole(shareMin, 1)) return refuse(`the checks share's time is not a whole number of at least 1 minute (${shown(shareMin)})`);
    if (!whole(multiplePermille, 1000)) return refuse(`the multiple is not a whole number of at least 1000‰ (${shown(multiplePermille)})`);
    const n = (BigInt(shareMin) * BigInt(multiplePermille)) / 1000n;
    const timeMin = n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
    if (timeMin === null || !Number.isSafeInteger(timeMin * 60_000)) return refuse('the checks time limit is too large to count');
    return { ok: true, kind: 'checks', limits: { timeMin, timeoutMs: timeMin * 60_000 } };
  }
  const limits = sessionLimits(step === 'implement' ? share : budget, { multiplePermille });
  return limits.ok ? { ok: true, kind: 'session', limits } : refuse(limits.why);
}

// R41 — the budget check of every runnable unit before the first is run: the first that fails, as
// `{ ok: false, unit, reason, why }`, or `{ ok: true }`. A `budget` that throws counts as no budget.
export function checkBudgets(unitIds, budget, opts = {}) {
  if (!Array.isArray(unitIds)) return { ok: false, unit: null, reason: UNREADABLE, why: 'the units cannot be read' };
  for (const unit of unitIds) {
    let b;
    try { b = typeof budget === 'function' ? budget(unit) : null; } catch { b = null; }
    const got = unitLimits(unit, b, optsOf(opts));
    if (!got.ok) return { ok: false, unit, reason: got.reason, why: got.why };
  }
  return { ok: true };
}

// R8 — a new run id `R-<YYYYMMDD>-<4 hex>`: the UTC date of `now` and 4 lowercase hex digits from `randomHex`.
export function newRunId(now = new Date(), randomHex = () => randomBytes(2).toString('hex')) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new TypeError('newRunId needs a valid date');
  const year = now.getUTCFullYear();
  if (year < 1 || year > 9999) throw new TypeError('newRunId needs a date with a four-digit year');
  const hex = randomHex();
  if (typeof hex !== 'string' || !/^[0-9a-f]{4}$/.test(hex)) throw new TypeError('newRunId needs 4 lowercase hex digits from its random source');
  const p = (n, w) => String(n).padStart(w, '0');
  return `R-${p(year, 4)}${p(now.getUTCMonth() + 1, 2)}${p(now.getUTCDate(), 2)}-${hex}`;
}

// R8 — is this a run id of the `R-<YYYYMMDD>-<4 hex>` form, with a real calendar date?
export function runIdForm(id) {
  if (!runIdOk(id)) return false;
  const m = /^R-(\d{4})(\d{2})(\d{2})-[0-9a-f]{4}$/.exec(id);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1 || mo < 1 || mo > 12 || d < 1) return false;
  const day = new Date(Date.UTC(2000, mo - 1, d));
  day.setUTCFullYear(y);
  return day.getUTCMonth() === mo - 1 && day.getUTCDate() === d;
}

// R9 — a unit's model: the tier its scenario's policy names (`plan` for `spec` and `tasks`, `build` for
// `implement`), passed as `--model`, with `effort: 'default'` (no `--effort`). The policy is the scenario id's middle
// part (`<track>/<policy>/k<agents>`), found in `policies`: the plan's `inputs.json` `policies` when the caller has it,
// else POLICIES (inputs.mjs). → `{ model, effort }`, or null for a step with no session, a policy not in the list,
// or a tier that is not an Anthropic model in PRICES (a writer session is Claude Code).
const TIER_OF = Object.freeze({ spec: 'plan', tasks: 'plan', implement: 'build' });
export function unitModel(scenarioId, step, policies = POLICIES) {
  if (typeof scenarioId !== 'string' || typeof step !== 'string' || !Object.hasOwn(TIER_OF, step)) return null;
  const parts = scenarioId.split('/');
  if (parts.length !== 3) return null;
  const policy = (Array.isArray(policies) ? policies : []).find((p) => isPlainObject(p) && p.id === parts[1]);
  const model = own(policy, TIER_OF[step]);
  const price = typeof model === 'string' && Object.hasOwn(PRICES, model) ? PRICES[model] : null;
  return own(own(price, 'value'), 'vendor') === 'anthropic' ? { model, effort: UNIT_EFFORT } : null;
}
