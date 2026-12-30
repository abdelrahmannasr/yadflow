// EP-autopilot-S05 — the model's inputs for one goal, frozen into `inputs.json` by `yad auto plan` (contract: Data
// model, `inputs.json`; architecture flow 1, steps 3 and 4).
//
// Every value input is `{ value, status, source }`:
//   measured        a figure of the committed calibration (autopilot/calibration.json), p10/p50/p90 → a/m/b; or
//                   `goal.epics` and `goal.covered`, read from the Product's ledger (EP-autopilot-run-S05 R10);
//   measured-proxy  measured, but from a nearby measure, which the source names (D12);
//   derived         worked out from other inputs or the sizing table, which the source names;
//   provisional     the values the owner approved on 2026-12-12, and three proposals written as provisional;
//   published       the price table and the normal table;
//   not-available   a figure the calibration does not have. Never a guess: the model then says "not available"
//                   in every field it feeds (S02 R6).
// The structure the model reads unwrapped (`goal`'s `source` and `items`, `policies`, `classicPolicy`) stays as it
// is; `goal` also holds `epics` and `covered` in the value form above. No clock value is
// written here: the same goal, calibration and readings give the same inputs, so the same sha256.
import os from 'node:os';
import { NA, breakdown, FORMULA_VERSION } from './model.mjs';
import { readSamples, windowStarts, planLimits } from './limits.mjs';
import { claudeTokensSince, FS_IO } from './calibrate.mjs';
import { ITEM_TYPES, PRIORITIES } from '../issues.mjs';

const CAL = 'autopilot/calibration.json';
const APPROVED = 'owner-approved provisional value, 2026-12-12';
const PROPOSAL = 'the EP-autopilot analysis\'s proposal, written as provisional until it can be measured';
const SPEC_SHARE = 'the EP-autopilot-run-budgets architecture\'s proposal (AD21), written as provisional until it can be measured';
const READ_ON = '2026-12-12';
const LEDGER = 'the Product\'s ledger';

// The provisional values: the 8 the owner approved, and the three proposals (contract: `provisional`).
const prov = (value, note, source = APPROVED) => ({ value, status: 'provisional', source, note });
export const PROVISIONAL = Object.freeze({
  'durations.shapeAuthor': prov({ a: 10, m: 20, b: 60 }, 'agent writes one Shape artifact; session attribution too weak to measure'),
  'durations.agentGateReview': prov({ a: 5, m: 10, b: 30 }, 'independent agent reviews a Shape artifact; no agent review has run yet'),
  'durations.ci': prov({ a: 5, m: 10, b: 20 }, 'CI checks before an agent merge; not in the calibration'),
  'durations.agentPrReview': prov({ a: 10, m: 20, b: 45 }, 'independent agent reviews one task PR; no agent review has run yet'),
  'rates.sonnetReworkFactor': prov(2, 'a cheaper build model has twice the measured rework; no Sonnet build has run yet'),
  'rates.stopPerTask': prov(200, 'chance (‰) that a task hits a critical stop; no Autopilot run has stopped yet'),
  'resources.lanesPerRepo': prov(3, 'at most 3 agents work in one repo at a time (merge-conflict limit)'),
  ceilingPermille: prov(2000, 'hard stop at 2× the plan'),
  'tokens.planShare': prov(300, 'share (‰) of a task\'s tokens spent planning (frontier tier); not measurable from the current logs', PROPOSAL),
  'rates.sameVendorReviewPenaltyPermille': prov(500, 'risk added per merge whose reviewer is the same vendor as the builder; no measure exists', PROPOSAL),
  'rates.specSharePermille': prov(667, 'share (‰) of a lane\'s planning task spent on the spec; no run has measured it', SPEC_SHARE),
});

// The price table: tenths of a US dollar per million tokens (so µ$ = tokens × price ÷ 10).
const pub = (value, source) => ({ value, status: 'published', source, read: READ_ON });
export const PRICES = Object.freeze({
  opus: pub({ vendor: 'anthropic', model: 'claude-opus-5-5', input: 40, cacheWrite: 50, cacheRead: 2, output: 200 }, 'https://platform.claude.com/docs/en/about-claude/pricing'),
  sonnet: pub({ vendor: 'anthropic', model: 'claude-sonnet-5-5', input: 20, cacheWrite: 25, cacheRead: 1, output: 100 }, 'https://platform.claude.com/docs/en/about-claude/pricing'),
  'gpt-6.2-sol': pub({ vendor: 'openai', model: 'gpt-6.2-sol', input: 20, cachedInput: 1, output: 100 }, 'https://developers.openai.com/api/docs/pricing'),
});
export const CLASSIC_POLICY = Object.freeze({ id: 'classic-today', plan: 'opus', build: 'opus', review: 'opus', note: 'review is human; review tokens are not used' });
export const POLICIES = Object.freeze([
  { id: 'P1-frontier', plan: 'opus', build: 'opus', review: 'opus' },
  { id: 'P2-tiered', plan: 'opus', build: 'sonnet', review: 'gpt-6.2-sol' },
  { id: 'P3-lean', plan: 'sonnet', build: 'sonnet', review: 'gpt-6.2-sol' },
]);
const Z_TABLE = { value: { p80: 842, p90: 1282 }, status: 'published', source: 'standard normal table, z × 1000' };
// The Shape steps of each route (as the model's network has them).
const SHAPE_STEPS = Object.freeze({ chore: ['epic', 'stories'], 'analysis-first': ['analysis', 'epic', 'architecture', 'ui-design', 'stories'] });
const SIZING_V1 = 'sizing table v1';

// ---- reading the calibration ------------------------------------------------------------------------------
const whole = (n) => Number.isSafeInteger(n) && n >= 0;
const at = (obj, keys) => keys.reduce((o, k) => (o && typeof o === 'object' && !Array.isArray(o) ? o[k] : undefined), obj);
const triple = (q) => (q && typeof q === 'object' && whole(q.p10) && whole(q.p50) && whole(q.p90) ? { a: q.p10, m: q.p50, b: q.p90 } : null);
const measured = (value, p, status = 'measured', extra = {}) => ({ value, status, source: `${CAL}#${p}`, ...extra });
const missing = (p, why) => ({ value: NA, status: 'not-available', source: `${CAL}#${p}: ${why}` });
const noCal = (cal) => (cal ? 'not in the calibration' : 'no calibration (run `yad auto calibrate`)');

// One quantile measure, as a/m/b; not available when the calibration lacks it.
function quantile(cal, keys, status, extra) {
  const p = keys.join('.');
  const t = triple(at(cal, keys));
  return t ? measured(t, p, status, extra) : missing(p, noCal(cal));
}

// The goal's repo, whose task figures feed the task inputs: the repo with the most items, ties by name.
export function goalRepo(items) {
  const n = new Map();
  for (const it of items) if (typeof it.repo === 'string') n.set(it.repo, (n.get(it.repo) || 0) + 1);
  return [...n].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))[0]?.[0] ?? null;
}

// The tokens of one merged PR: the newest full month before the calibration was made (the month it was made in
// is not over yet).
function perTaskPr(cal) {
  const list = at(cal, ['tokens', 'monthly']);
  const made = typeof cal?.createdAt === 'string' ? cal.createdAt.slice(0, 7) : null;
  const ok = (m) => m && typeof m.month === 'string' && /^\d{4}-\d{2}$/.test(m.month) && (made === null || m.month < made)
    && whole(m.merged_prs_excluding_dependabot) && m.merged_prs_excluding_dependabot > 0
    && ['input', 'cacheWrite', 'cacheRead', 'output'].every((k) => whole(m.per_merged_pr?.[k]));
  const m = Array.isArray(list) ? list.filter(ok).sort((x, y) => (x.month < y.month ? 1 : -1))[0] : null;
  if (!m) return missing('tokens.monthly', cal ? 'no full month of Claude Code tokens with merged PRs' : noCal(cal));
  const { input, cacheWrite, cacheRead, output } = m.per_merged_pr;
  return measured({ input, cacheWrite, cacheRead, output }, `tokens.monthly[${m.month}].per_merged_pr`, 'measured',
    { note: 'all Claude Code tokens of the month ÷ the merged PRs of the month; used for every merged PR in the plan' });
}

function reviewTokens(cal) {
  const c = at(cal, ['tokens', 'codex_sessions']);
  const v = c && typeof c === 'object' ? { input: c.input?.p50, cachedInput: c.cachedInput?.p50, output: c.output?.p50, reasoning: c.reasoning?.p50 } : null;
  if (!v || !Object.values(v).every(whole)) return missing('tokens.codex_sessions', noCal(cal));
  return { value: v, status: 'measured-proxy', source: `${CAL}#tokens.codex_sessions (p50 of ${whole(c.sessions) ? c.sessions : 'the'} Codex sessions)`, note: 'proxy for one review session' };
}

function rework(cal, step) {
  const p = `build_trust_verdicts.${step}.rework_permille`;
  const v = at(cal, ['build_trust_verdicts', step, 'rework_permille']);
  return whole(v) ? measured(v, p) : missing(p, noCal(cal));
}

function gateWait(cal, route) {
  const steps = SHAPE_STEPS[route];
  const out = {};
  const lacking = [];
  for (const s of steps) { const t = triple(at(cal, ['shape_review_gates', s])); if (t) out[s] = t; else lacking.push(s); }
  if (lacking.length) return missing('shape_review_gates', cal ? `no review-gate figure for ${lacking.join(', ')}` : noCal(cal));
  return measured(out, 'shape_review_gates');
}

function sizing(cal) {
  const per = at(cal, ['reference_class_reported_chore', 'stories_per_epic', 'p90']);
  const tasks = triple(at(cal, ['reference_class_reported_chore', 'tasks_per_story']));
  return {
    storiesPerIssue: { value: 1, status: 'derived', source: `${SIZING_V1}: one story per item (reference class of reported-issue epics)` },
    maxStoriesPerEpic: whole(per) && per >= 1
      ? measured(per, 'reference_class_reported_chore.stories_per_epic.p90')
      : { value: 5, status: 'derived', source: `${SIZING_V1} default: ${noCal(cal)} (reference_class_reported_chore.stories_per_epic)` },
    tasksPerStory: tasks
      ? measured(tasks, 'reference_class_reported_chore.tasks_per_story')
      : { value: { a: 1, m: 1, b: 8 }, status: 'derived', source: `${SIZING_V1} default: ${noCal(cal)} (reference_class_reported_chore.tasks_per_story)` },
  };
}

const capacity = (x, which) => (x && typeof x === 'object' && 'value' in x && 'status' in x
  ? { value: x.value, status: x.status, source: x.source ?? null }
  : { value: NA, status: 'not-available', source: `no plan-limit reading for the ${which}` });

// ---- overrides ------------------------------------------------------------------------------------------------
const OVERRIDE_VALUES = Object.freeze({ type: ITEM_TYPES, priority: PRIORITIES });

// The proposals, checked and sorted (ref, then field). A proposal that names no item of the goal, or a field or
// value the item list cannot hold, is a bug in its proposer.
export function checkProposals(proposals, items) {
  const refs = new Set(items.map((i) => i.ref));
  const out = (proposals || []).map((p) => {
    if (!p || !refs.has(p.ref) || !Object.hasOwn(OVERRIDE_VALUES, p.field) || !OVERRIDE_VALUES[p.field].includes(p.value) || typeof p.reason !== 'string' || !p.reason) {
      throw new Error(`inputs: not an override this goal can take: ${JSON.stringify(p)}`);
    }
    return { ref: p.ref, field: p.field, value: p.value, reason: p.reason };
  });
  return out.sort((x, y) => (x.ref < y.ref ? -1 : x.ref > y.ref ? 1 : x.field < y.field ? -1 : x.field > y.field ? 1 : 0));
}

// The `--accept-override` refs that name no proposal.
export const unknownAccepts = (proposals, accept) => [...new Set(accept || [])].filter((r) => !proposals.some((p) => p.ref === r)).sort();

// ---- the inputs -----------------------------------------------------------------------------------------------
// `goal`: S03's answer (`source`, `items`, and EP-autopilot-run-S05's `epics` and `covered`; a missing one reads as
// none). `calibration`: the committed calibration, or null. `limits`: S04's
// `planLimits` answer, or null. `proposals`: the planner's overrides; `accept`: the refs the owner accepted.
export function buildInputs({ goal, calibration = null, limits = null, proposals = [], accept = [] }) {
  const cal = calibration && typeof calibration === 'object' ? calibration : null;
  const given = goal.items.map(({ ref, repo, type, priority }) => ({ ref, repo, type: type ?? null, priority: priority ?? null }));
  const checked = checkProposals(proposals, given);
  const taken = new Set(accept || []);
  const overrides = checked.map((p) => ({ ...p, accepted: taken.has(p.ref) }));
  const items = given.map((it) => {
    const mine = overrides.filter((o) => o.accepted && o.ref === it.ref);
    return mine.reduce((x, o) => ({ ...x, [o.field]: o.value }), it);
  });
  const repo = goalRepo(items);
  const route = breakdown({ goal: { items } }).route;
  // The ready epics and the covered items (EP-autopilot-run-S05 R10): only ids, refs and repo names go in.
  const epics = (goal.epics ?? []).map(({ id, refs, stories }) => ({ id, refs: [...refs], stories: stories.map(({ id: sid, repo: r, ref }) => ({ id: sid, repo: r, ref })) }));
  const covered = [...(goal.covered ?? [])];
  // Intake names the Product repo `Product` (its source label); it is the one `product` here, so it counts once.
  const repoName = (r) => (r === 'Product' ? 'product' : r);
  const repos = new Set(['product', ...items.map((i) => i.repo), ...epics.flatMap((e) => e.stories.map((s) => s.repo))].filter(Boolean).map(repoName));
  const lanes = PROVISIONAL['resources.lanesPerRepo'];
  const task = (measure, status, extra) => (repo
    ? quantile(cal, ['build_task_prs', repo, measure], status, extra)
    : missing(`build_task_prs.<repo>.${measure}`, 'the goal names no repo'));
  return {
    formulaVersion: FORMULA_VERSION,
    calibrationVersion: cal && cal.calibrationVersion !== undefined ? cal.calibrationVersion : NA,
    goal: {
      source: goal.source,
      items,
      epics: { value: epics, status: 'measured', source: LEDGER },
      covered: { value: covered, status: 'measured', source: LEDGER },
    },
    overrides,
    sizing: sizing(cal),
    durations: {
      shapeAuthor: PROVISIONAL['durations.shapeAuthor'],
      classicGateWait: gateWait(cal, route),
      agentGateReview: PROVISIONAL['durations.agentGateReview'],
      ci: PROVISIONAL['durations.ci'],
      taskWork: task('work_before_pr_min'),
      classicPrWait: task('pr_open_to_merge_min'),
      agentPrReview: PROVISIONAL['durations.agentPrReview'],
      ownerStopResponse: task('pr_open_to_merge_min', 'measured-proxy', { note: 'proxy: how long the owner takes to act on a PR' }),
      deployWait: quantile(cal, ['deploy', 'merge_to_release_min']),
    },
    rates: {
      rework: { tasks: rework(cal, 'tasks'), implement: rework(cal, 'implement') },
      sonnetReworkFactor: PROVISIONAL['rates.sonnetReworkFactor'],
      stopPerTask: PROVISIONAL['rates.stopPerTask'],
      sameVendorReviewPenaltyPermille: PROVISIONAL['rates.sameVendorReviewPenaltyPermille'],
      specSharePermille: PROVISIONAL['rates.specSharePermille'],
    },
    tokens: { perTaskPr: perTaskPr(cal), planShare: PROVISIONAL['tokens.planShare'], review: reviewTokens(cal) },
    prices: PRICES,
    classicPolicy: CLASSIC_POLICY,
    policies: POLICIES,
    resources: {
      lanesPerRepo: lanes,
      kMax: { value: lanes.value * repos.size, status: 'derived', source: `lanesPerRepo × ${repos.size} repos touched (${[...repos].sort().join(', ')})` },
      weeklyCapacityMicroUsd: capacity(limits?.weeklyCapacityMicroUsd, 'week'),
      fiveHourCapacityMicroUsd: capacity(limits?.fiveHourCapacityMicroUsd, '5-hour window'),
    },
    ceilingPermille: PROVISIONAL.ceilingPermille,
    zTable: Z_TABLE,
  };
}

// ---- the spend of the plan-limit windows ---------------------------------------------------------------------
// The µ$ of this machine's Claude Code tokens per model, at the price table's list prices: ⌊Σ tokens × price ÷ 10⌋.
// A model id matches a price when it is the price's model, or that model with a suffix (`…-20261101`). Tokens of a
// model with no price → null: the spend is then not known, and the window's capacity reads "not available".
export function spendMicroUsd(tokensByModel, prices = PRICES) {
  const table = Object.values(prices).map((p) => p?.value).filter((v) => v && v.vendor === 'anthropic' && typeof v.model === 'string');
  let tenths = 0;
  for (const [model, t] of Object.entries(tokensByModel || {})) {
    // A model with no tokens adds nothing, priced or not.
    if (!['input', 'cacheWrite', 'cacheRead', 'output'].some((k) => (t?.[k] || 0) > 0)) continue;
    const p = table.find((v) => model === v.model || model.startsWith(`${v.model}-`));
    if (!p) return null;
    tenths += (t.input || 0) * p.input + (t.cacheWrite || 0) * p.cacheWrite + (t.cacheRead || 0) * p.cacheRead + (t.output || 0) * p.output;
  }
  return Number.isSafeInteger(tenths) ? Math.floor(tenths / 10) : null;
}

// The plan limits for `yad auto plan`: the sampler's readings (S04), each window's start from them, this machine's
// Claude Code tokens since then, priced. With no reading, no session log is opened.
export function readPlanLimits({ home = os.homedir(), prices = PRICES, now = Date.now(), io = FS_IO } = {}) {
  const samples = readSamples(home);
  const starts = windowStarts(samples.readings);
  const spend = (since) => {
    if (since === null) return undefined;
    const s = spendMicroUsd(claudeTokensSince(home, since, { io }), prices);
    return s === null ? undefined : s;
  };
  return planLimits({ readings: samples.readings, spendMicroUsd: { week: spend(starts.weekSince), fiveHour: spend(starts.fiveHourSince) }, now });
}
