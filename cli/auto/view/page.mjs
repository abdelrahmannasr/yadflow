// EP-autopilot-S06 — the Autopilot plan report: the page's script (the design: the Product's
// epics/EP-autopilot/ui-design.md and design/src/page.js, the prototype it is ported from).
//
// The page reads the data block `autopilot-data` (the recorded goal, inputs, plan, stop state and choice), runs the
// SAME plan() as the CLI when an input is edited, and draws the eleven regions. It makes no network call, reads no
// clock and draws through the DOM and the CSSOM only (no `style=""`, which the page's CSP blocks).
//
// How it is inlined (cli/auto/report.mjs): the page's one module script is model.mjs as it is, then the line
// `const __yadModel = Object.freeze({ plan, stableStringify, NA, isNotAvailable, FORMULA_VERSION });`, then this file inside a function,
// with its one import line made `const Model = __yadModel;` and its `export ` words dropped. In Node (the tests) it is
// imported as it is: the pure helpers are exported, and `start(doc, win)` draws into the document it is given.
import * as Model from '../model.mjs';

export const NA = Model.NA;
export const isNA = (x) => !Number.isSafeInteger(x);

// ---- formatting: whole numbers only, "not available" where the plan says so --------------------------------------
const group = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const int = (n) => (isNA(n) ? NA : `${n < 0 ? '-' : ''}${group(Math.abs(n))}`);
export function span(min) {
  if (isNA(min)) return NA;
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}
export const mins = (min) => (isNA(min) ? NA : `${int(min)} min`);
// Agent work time (the minutes the agents work, added up): hours and minutes, never days, the minutes in two digits
// once there are hours (45 → 45 min, 760 → 12 h 40 min, 7565 → 126 h 05 min). The finish time keeps `span`.
export function workTime(min) {
  if (isNA(min) || min < 0) return NA;
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${group(h)} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}
// Whether a plan was worked out by this page's formula (a plan of an older formula has no work time to show).
export const isCurrentFormula = (plan) => plan?.formulaVersion === Model.FORMULA_VERSION;
export function usd(micro) {
  if (isNA(micro)) return NA;
  const cents = Math.floor((micro + 5000) / 10000);
  return `$${group(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
}
// Per mille as a count with at most one decimal (4,600‰ → 4.6), as the CLI writes it.
export function acts(permille) {
  if (isNA(permille)) return NA;
  const tenths = Math.floor((permille + 50) / 100);
  return `${group(Math.floor(tenths / 10))}${tenths % 10 ? `.${tenths % 10}` : ''}`;
}
// Per mille as a whole percent, rounded half up (110‰ → 11%).
export const pct = (permille) => (isNA(permille) ? NA : `${Math.floor((permille + 5) / 10)}%`);
const raw = (f) => (f && typeof f === 'object' && !Array.isArray(f) && 'value' in f ? f.value : f);

// ---- the plan, in the contract's shape -----------------------------------------------------------------------
export const PICKS = Object.freeze(['fastest', 'balanced', 'cheapest']);
export const PICK_NAME = Object.freeze({ fastest: 'Fastest', cheapest: 'Cheapest', balanced: 'Balanced' });
export const byIdOf = (plan, id) => (plan?.scenarios || []).find((s) => s.id === id) || null;
// The tracks the page draws (EP-autopilot-run-S05 R16): Build Autopilot, the run track, and classic. A plan has a
// third track, autopilot-full, which this page does not draw: no dot, no card, no row.
export const RUN_TRACK = 'autopilot-build';
export const DRAWN_TRACKS = Object.freeze([RUN_TRACK, 'classic']);
// A track of the plan by its key, or null. Only the key itself is read.
export function trackOf(plan, key) {
  const tracks = plan?.tracks;
  return tracks && typeof tracks === 'object' && Object.hasOwn(tracks, key) ? tracks[key] : null;
}
// The scenarios the page draws: those of the run track and of classic.
export const drawnOf = (plan) => (plan?.scenarios || []).filter((s) => DRAWN_TRACKS.includes(s.track));
// The words beside a Build scenario computed from guessed stories (R11, R16), or null.
export const estimateWords = (sc) => (sc?.track === RUN_TRACK && sc.estimate === true ? 'estimate: uses guessed stories' : null);
// What a decision names: "autopilot · build · <scenario>", or "classic · <scenario>" (R16).
export const choiceWords = (d) => [d.track, d.scope, d.scenario].filter(Boolean).join(' · ');
// The named scenarios of a track: { fastest, cheapest, balanced } → scenario, for those the plan names.
export function picksOf(plan, track) {
  const t = trackOf(plan, track) || {};
  const out = {};
  for (const k of PICKS) { const s = typeof t[k] === 'string' ? byIdOf(plan, t[k]) : null; if (s) out[k] = s; }
  return out;
}
// The names one scenario carries: [{ track, pick }].
export function namesOf(plan, id) {
  const out = [];
  for (const track of DRAWN_TRACKS) for (const k of PICKS) if (trackOf(plan, track)?.[k] === id) out.push({ track, pick: k });
  return out;
}
export const isNamed = (plan, id) => namesOf(plan, id).length > 0;
// The default selection: Autopilot's balanced scenario, else its first option, else the first scenario.
export function defaultSelection(plan) {
  const run = RUN_TRACK;
  const b = picksOf(plan, run).balanced;
  if (b) return b.id;
  const shown = drawnOf(plan);
  const first = shown.find((s) => s.track === run) || shown[0];
  return first ? first.id : null;
}

// Your actions split by kind, from a named scenario's timeline: approvals, PR reviews and the deploy are counted;
// the expected stops are what is left of the plan's owner actions (per mille). → null when the plan cannot say.
export function handOf(sc) {
  if (!sc || !Array.isArray(sc.timeline) || isNA(sc.ownerActionsPermille)) return null;
  const k = (kind) => sc.timeline.filter((a) => a.kind === kind).length;
  const gates = k('human-gate'), reviews = k('human-review'), deploy = k('owner-deploy');
  return { gates, reviews, deploy, stops: sc.ownerActionsPermille - 1000 * (gates + reviews + deploy), total: sc.ownerActionsPermille };
}
// The deploy wait's share of a named scenario's time, in per mille. → null when not known.
export function deployShare(sc) {
  const d = Array.isArray(sc?.timeline) ? sc.timeline.find((x) => x.kind === 'owner-deploy') : null;
  if (!d || isNA(d.start) || isNA(d.finish) || isNA(sc.timeMin) || sc.timeMin <= 0) return null;
  return Math.floor((1000 * (d.finish - d.start)) / sc.timeMin);
}
// Is a scenario's reviewer the builder's own vendor? From the inputs' policies and prices. → true, false or null.
export function sameVendor(inputs, sc) {
  if (!sc || sc.track !== RUN_TRACK) return false;
  const pol = (inputs?.policies || []).find((p) => p.id === sc.policy);
  const vendor = (m) => { const v = raw(inputs?.prices?.[m]); return v && typeof v === 'object' ? v.vendor ?? null : null; };
  if (!pol || vendor(pol.review) === null || vendor(pol.build) === null) return null;
  return vendor(pol.review) === vendor(pol.build);
}
export const policyOf = (inputs, sc) => (sc?.track === 'classic' ? inputs?.classicPolicy : (inputs?.policies || []).find((p) => p.id === sc?.policy)) || null;
// The plan-limit share: "11% · 72%" (week · 5 h), or "not available".
export const limitText = (sc) => (sc && sc.limitShare && typeof sc.limitShare === 'object' && !isNA(sc.limitShare.weekPermille) && !isNA(sc.limitShare.fiveHourPermille)
  ? `${pct(sc.limitShare.weekPermille)} · ${pct(sc.limitShare.fiveHourPermille)}` : NA);

// The headline and lede, generated from the plan (ui-design.md, report-hand).
export function handWords(a, c) {
  const ha = a && !isNA(a.ownerActionsPermille) ? a.ownerActionsPermille : null;
  const hc = c && !isNA(c.ownerActionsPermille) ? c.ownerActionsPermille : null;
  let time = '';
  if (a && c && !isNA(a.timeMin) && !isNA(c.timeMin) && c.timeMin > 0) {
    const diff = a.timeMin - c.timeMin;
    time = Math.abs(diff) * 100 < 5 * c.timeMin ? 'The time stays about the same.' : `It is ${Math.floor((Math.abs(diff) * 100 + Math.floor(c.timeMin / 2)) / c.timeMin)}% ${diff < 0 ? 'faster' : 'slower'}.`;
  }
  let headline;
  if (ha === null || hc === null) headline = 'Your actions on each track are not available.';
  else if (hc > ha) headline = `Autopilot saves ${acts(hc - ha)} of your ${acts(hc)} actions.`;
  else headline = 'Autopilot does not save you actions here.';
  const share = deployShare(a);
  const same = time === 'The time stays about the same.';
  const lede = [
    a && c ? `${same ? 'Both tracks take about the same time' : 'The tracks differ in time'} (${span(a.timeMin)} against ${span(c.timeMin)})${share !== null && share >= 500 ? ', because your deploy wait fills most of it' : ''}.` : '',
    a && !isNA(a.unreviewedMerges) ? `In exchange for your time, agents merge ${a.unreviewedMerges} pull request${a.unreviewedMerges === 1 ? '' : 's'} that no person reviews.` : '',
  ].filter(Boolean).join(' ');
  return { headline: time ? `${headline} ${time}` : headline, lede };
}

// The difference of two numbers in words, for the mirror table.
export function diffWords(x, y, unit) {
  if (isNA(x) || isNA(y)) return { text: NA, note: null };
  if (x === y) return { text: 'same', note: null };
  if (y === 0) return { text: x < y ? 'lower' : 'higher', note: null };
  const p = Math.floor((Math.abs(x - y) * 100 + Math.floor(Math.abs(y) / 2)) / Math.abs(y));
  const better = x < y;
  const word = unit === 'time' ? (better ? 'faster' : 'slower') : unit === 'cost' ? (better ? 'cheaper' : 'more') : (better ? 'lower' : 'higher');
  return { text: `${p}% ${word}`, note: unit === 'time' && p <= 2 ? 'no real difference' : null };
}

// Pack a timeline into rows: your activities ("You", then "You, also" rows when they overlap) and the agents' rows,
// each by start time, then id, into the first row free at that start (finding 3: the plan assigns no agents).
export const OWNER_KINDS = Object.freeze(['human-gate', 'human-review', 'owner-stop', 'owner-deploy']);
export function packRows(timeline) {
  const actsList = (timeline || []).filter((a) => !isNA(a.start) && !isNA(a.finish) && a.finish > a.start);
  const order = (x, y) => x.start - y.start || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  const pack = (list) => {
    const ends = [], of = new Map();
    for (const a of list.slice().sort(order)) {
      let i = ends.findIndex((end) => end <= a.start);
      if (i < 0) { ends.push(0); i = ends.length - 1; }
      ends[i] = a.finish; of.set(a.id, i);
    }
    return { rows: ends.length, of };
  };
  const you = pack(actsList.filter((a) => OWNER_KINDS.includes(a.kind)));
  const agents = pack(actsList.filter((a) => !OWNER_KINDS.includes(a.kind)));
  return { acts: actsList, you: you.of, agents: agents.of, nYou: Math.max(1, you.rows), nAgents: agents.rows };
}

// ---- the inputs --------------------------------------------------------------------------------------------------
export const CHIP = Object.freeze({
  measured: 'measured', 'measured-proxy': 'measured, by proxy', derived: 'derived', published: 'published',
  provisional: 'provisional', proposal: 'proposal', 'not-available': 'not available', changed: 'changed here',
});
export const isInputNA = (f) => Model.isNotAvailable(f);
// Every input with a status, in the inputs' own order: [path, field]. The `goal` is left out: its `epics` and
// `covered` (EP-autopilot-run-S05 R10) are measured lists from the Product's ledger, not figures the page shows or
// edits.
export function inputEntries(inputs, key = null) {
  const out = [];
  const walk = (o, p) => {
    if (o && typeof o === 'object' && !Array.isArray(o) && 'status' in o) { out.push([p, o]); return; }
    if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, x] of Object.entries(o)) if (p || k !== 'goal') walk(x, p ? `${p}.${k}` : k);
  };
  if (key) walk(inputs?.[key], key); else walk(inputs, '');
  return out;
}
export const fieldAt = (inputs, p) => p.split('.').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), inputs);
// A value as the page shows it; "not available" stays words.
export function valueText(field) {
  if (isInputNA(field)) return NA;
  const v = raw(field);
  if (isNA(v) && typeof v === 'number') return String(v);
  if (typeof v === 'number') return int(v);
  if (v && typeof v === 'object') return Object.entries(v).filter(([k]) => k !== 'vendor' && k !== 'model').map(([k, y]) => `${k} ${y && typeof y === 'object' ? Object.entries(y).map(([a, b]) => `${a} ${int(b)}`).join(' ') : int(y)}`).join(' · ');
  return String(v);
}
// Can a person edit this value in the page? Whole numbers, or objects of them (a / m / b, the token counts).
export function editable(field) {
  if (isInputNA(field)) return false;
  const v = raw(field);
  const nums = (o) => Object.values(o).every((y) => Number.isSafeInteger(y) || (y && typeof y === 'object' && !Array.isArray(y) && nums(y)));
  return Number.isSafeInteger(v) || (!!v && typeof v === 'object' && !Array.isArray(v) && nums(v));
}
// The ranges an edit must keep: the model's own limits (failure and stop chances are capped at 900‰).
export function rangeOf(p) {
  if (p === 'resources.kMax') return [1, 12];
  if (p === 'resources.lanesPerRepo') return [1, 6];
  if (p.startsWith('rates.rework') || p === 'rates.stopPerTask') return [0, 900];
  if (p === 'ceilingPermille') return [1000, 5000];
  if (p === 'rates.sonnetReworkFactor') return [1, 10];
  if (p === 'rates.specSharePermille') return [1, 999];
  if (p.startsWith('durations')) return [0, 100_000];
  return [0, 1_000_000_000_000];
}
export const unitOf = (p) => (p.startsWith('durations') ? 'minutes' : p.startsWith('rates.rework') || p === 'rates.stopPerTask' || p.endsWith('Permille') ? 'per mille (‰)' : p.startsWith('tokens') ? 'tokens' : 'units');
// Is `text` a value this input can take? → null, or why not (in the input's unit).
export function invalidWhy(inputs, p, keys, text) {
  const t = String(text).trim().replace(/,/g, '');
  const unit = unitOf(p);
  if (!/^\d+$/.test(t) || !Number.isSafeInteger(Number(t))) return `"${String(text).trim()}" is not a whole number of ${unit}.`;
  const n = Number(t);
  const [lo, hi] = rangeOf(p);
  if (n < lo || n > hi) return `${int(n)} is outside ${int(lo)}–${int(hi)} ${unit}.`;
  const last = keys[keys.length - 1];
  if (['a', 'm', 'b'].includes(last)) {
    let tri = raw(fieldAt(inputs, p));
    for (const k of keys.slice(0, -1)) tri = tri?.[k];
    const next = { ...tri, [last]: n };
    if (!(next.a <= next.m && next.m <= next.b)) return `a ≤ m ≤ b must hold (a ${next.a}, m ${next.m}, b ${next.b}).`;
  }
  return null;
}
// Set one value (a copy of the inputs is changed in place by the caller's state).
export function setValue(inputs, p, keys, n) {
  const f = fieldAt(inputs, p);
  if (!keys.length) { f.value = n; return; }
  let x = f.value;
  for (const k of keys.slice(0, -1)) x = x[k];
  x[keys[keys.length - 1]] = n;
}

// ---- how far to trust these numbers: the page's own words (EP-autopilot-live-fixes, ui-design.md report-accuracy) ---
// The plain name of each input of formulaVersion 1. An input this table does not know shows its machine name only.
export const PLAIN_NAMES = Object.freeze({
  ceilingPermille: 'Hard stop when a run passes',
  'durations.agentGateReview': 'An agent reviews a Shape step',
  'durations.agentPrReview': 'An agent reviews one task PR',
  'durations.ci': 'Checks on one task (CI)',
  'durations.classicGateWait': 'Wait for your approval of a Shape step',
  'durations.classicPrWait': 'Wait for your review of a task PR',
  'durations.deployWait': 'Time from merge to your deploy',
  'durations.ownerStopResponse': 'Time you take to answer a stop',
  'durations.shapeAuthor': 'An agent writes a Shape step',
  'durations.taskWork': 'Time an agent works on one task',
  'prices.opus': 'Price of Claude Opus',
  'prices.sonnet': 'Price of Claude Sonnet',
  'prices.gpt-6.2-sol': 'Price of GPT-6.2 Sol',
  'rates.rework.implement': 'Rework after an agent\'s code',
  'rates.rework.tasks': 'Rework after an agent\'s task list',
  'rates.sameVendorReviewPenaltyPermille': 'Risk when reviewer and builder share a vendor',
  'rates.sonnetReworkFactor': 'Rework with the cheaper model',
  'rates.specSharePermille': 'Share of the planning task spent on the spec',
  'rates.stopPerTask': 'Chance a task hits a stop',
  'resources.fiveHourCapacityMicroUsd': 'Plan spend in one 5-hour window',
  'resources.kMax': 'Most agents at once',
  'resources.lanesPerRepo': 'Agents at once in one repo',
  'resources.weeklyCapacityMicroUsd': 'Plan spend in one week',
  'sizing.maxStoriesPerEpic': 'Most stories in one epic',
  'sizing.storiesPerIssue': 'Stories for one issue',
  'sizing.tasksPerStory': 'Tasks in one story',
  'tokens.perTaskPr': 'Tokens for one task PR',
  'tokens.planShare': 'Share of tokens spent planning',
  'tokens.review': 'Tokens for one agent review',
  zTable: 'Table for the p80 and p90 times',
});
export const plainName = (p) => (Object.hasOwn(PLAIN_NAMES, p) ? PLAIN_NAMES[p] : null);
// Where each input comes from, as the source bar counts it: [id, the statuses, the legend's words, the label's words].
export const ACC_SOURCES = Object.freeze([
  ['measured', ['measured', 'measured-proxy'], 'measured in this project', 'measured'],
  ['published', ['published'], 'published prices', 'published prices'],
  ['derived', ['derived'], 'worked out from others', 'worked out'],
  ['estimate', ['provisional', 'proposal'], 'your estimates', 'your estimates'],
  ['missing', ['not-available'], 'missing', 'missing'],
]);
const sourceOf = (status) => (ACC_SOURCES.find(([, st]) => st.includes(status)) || ACC_SOURCES[4])[0];
// The counts per source: { measured, published, derived, estimate, missing, total }.
export function sourceCounts(inputs) {
  const c = Object.fromEntries(ACC_SOURCES.map(([id]) => [id, 0]));
  const all = inputEntries(inputs);
  for (const [, f] of all) c[isInputNA(f) ? 'missing' : sourceOf(f.status)] += 1;
  c.total = all.length;
  return c;
}
export const sourceLabel = (c) => `${c.total} input${c.total === 1 ? '' : 's'}: ${ACC_SOURCES.map(([id, , , words]) => `${c[id]} ${words}`).join(', ')}`;
// The groups of missing inputs, by what would fill them: [id, title, the source words that put an input here, last line].
// The merged-PRs line names `yad auto calibrate`: the page renders that command as code.
export const MISSING_GROUPS = Object.freeze([
  ['prs', 'Needs the merged PRs', ['build_task_prs', 'shape_review_gates', 'deploy.merge_to_release_min', 'tokens.monthly'], ['Filled when ', ['yad auto calibrate'], ' reads this project\'s merged PRs. Plan again after it.']],
  ['codex', 'Needs Codex sessions', ['tokens.codex_sessions'], ['Filled when this machine has Codex session logs for the project.']],
  ['claude', 'Needs Claude Code sessions', ['tokens.claude_sessions'], ['Filled when this machine has Claude Code session logs for the project.']],
  ['window', 'Needs spend in a plan window', ['no spend for the window'], ['Filled when the session logs show spend inside one 5-hour window or one week.']],
]);
export function missingGroup(source) {
  const s = String(source || '');
  const g = MISSING_GROUPS.find(([, , words]) => words.some((w) => s.includes(w)));
  return g ? g[0] : 'other';
}
// The date the owner approved the estimates on: the one date their sources name, or null (none, or two dates).
export function approvedDate(entries) {
  const dates = new Set(entries.map(([, f]) => /\b(\d{4}-\d{2}-\d{2})\b/.exec(String(f.source || ''))?.[1]).filter(Boolean));
  return dates.size === 1 ? [...dates][0] : null;
}
// Per mille as a per cent with one decimal at most (42 → 4.2%), and as a multiple (2000 → 2×).
export const pct1 = (permille) => `${group(Math.floor(permille / 10))}${permille % 10 ? `.${permille % 10}` : ''}%`;
const PCT_PATHS = ['rates.specSharePermille', 'rates.stopPerTask', 'tokens.planShare'];
const isTri = (v) => v && typeof v === 'object' && ['a', 'm', 'b'].every((k) => Number.isSafeInteger(v[k]));
// A value as the trust section shows it: { main: [lines], small: [lines], na }.
export function accValue(p, field) {
  if (isInputNA(field)) return { main: [NA], small: [], na: true };
  const v = raw(field);
  const out = (main, small = []) => ({ main, small, na: false });
  if (p.startsWith('prices.') || p === 'zTable') return out(['published']);
  if (p.startsWith('durations.')) {
    if (isTri(v)) return out([`${int(v.m)} min`], [`${int(v.a)} to ${int(v.b)}`]);
    if (v && typeof v === 'object' && Object.values(v).every(isTri)) {
      const parts = Object.entries(v);
      return out(parts.map(([k, t]) => `${k} ${int(t.m)} min`), parts.map(([k, t]) => `${k} ${int(t.a)} to ${int(t.b)}`));
    }
  }
  if (Number.isSafeInteger(v)) {
    if (p === 'ceilingPermille') return out([`${acts(v)}× plan`]);
    if (p === 'rates.sameVendorReviewPenaltyPermille') return out([`+${int(v)}`], ['risk points per merge']);
    if (p === 'rates.sonnetReworkFactor') return out([`${int(v)}×`]);
    if (p.startsWith('rates.rework.') || PCT_PATHS.includes(p)) return out([pct1(v)]);
    if (p.endsWith('MicroUsd')) return out([usd(v)]);
    return out([int(v)]);
  }
  if (isTri(v)) return out([int(v.m)], [`${int(v.a)} to ${int(v.b)}`]);
  if (v && typeof v === 'object' && Object.values(v).every(Number.isSafeInteger)) return out(Object.entries(v).map(([k, n]) => `${k} ${int(n)}`));
  return out([valueText(field)]);
}
// What the verdict's bold line names: per track (Autopilot, then classic), "time" then "cost" when some
// scenario of the track has it "not available"; no track named when both list the same.
export function missingLine(plan) {
  const sc = drawnOf(plan), run = RUN_TRACK;
  const listOf = (x) => [x.some((s) => isNA(s.timeMin)) && 'time', x.some((s) => isNA(s.costMicroUsd?.total)) && 'cost'].filter(Boolean);
  const a = listOf(sc.filter((s) => s.track === run)), c = listOf(sc.filter((s) => s.track === 'classic'));
  let what;
  if (a.join() === c.join()) what = a.join(' and ');
  else {
    const parts = [a.length && `Autopilot's ${a.join(' and ')}`, c.length && `classic's ${c.join(' and ')}`].filter(Boolean);
    what = parts.join(parts.some((x) => x.includes(' and ')) ? ', and ' : ' and ');
  }
  if (!what) what = listOf(sc).join(' and ');
  return what ? `${what[0].toUpperCase()}${what.slice(1)} cannot be shown yet.` : null;
}
// The verdict: the first state that holds, with its badge, bold line and sentence.
export function verdictOf(plan, counts) {
  const sc = drawnOf(plan);
  const naTime = sc.some((s) => isNA(s.timeMin));
  const naCost = sc.some((s) => isNA(s.costMicroUsd?.total));
  const n = counts.missing;
  const have = `${n} input${n === 1 ? ' has' : 's have'} no data.`;
  if (naTime || naCost) {
    const a = picksOf(plan, RUN_TRACK).balanced, c = picksOf(plan, 'classic').balanced;
    const yours = a && c && !isNA(a.ownerActionsPermille) && !isNA(c.ownerActionsPermille) ? ` Your actions (${acts(a.ownerActionsPermille)} against ${acts(c.ownerActionsPermille)}) do not need them.` : '';
    const line = missingLine(plan);
    if (!naTime) return { state: 'no-cost', badge: 'No cost yet', line,
      text: `Every time is shown. The cost is worked out from inputs that have no data, so it reads "not available" instead of a guess. What fills them is under Missing.${yours}` };
    const measures = naCost ? 'time and cost are worked out from them, so they read' : 'time is worked out from them, so it reads';
    return { state: 'not-ready', badge: 'Not ready', line,
      text: `${have} The plan's ${measures} "not available" instead of a guess.${yours}` };
  }
  if (n) return { state: 'partly', badge: 'Partly', line: 'Some numbers rest on missing data.', text: `${have} The figures that need them read "not available".` };
  const e = counts.estimate;
  if (e) return { state: 'estimates', badge: 'Estimates', line: 'The plan rests partly on your estimates.', text: `${e} value${e === 1 ? ' is' : 's are'} your estimate${e === 1 ? '' : 's'}. Each real run replaces one with a measure.` };
  return { state: 'measured', badge: 'Measured', line: 'Every input is measured or published.', text: 'Overruns are still likely: see below.' };
}

// ---- the trace: formula, inputs, sources ----------------------------------------------------------------------
export const TRACE_KINDS = Object.freeze(['time', 'p90', 'cost', 'acts', 'merges', 'risk', 'stopAt', 'limit']);
export function traceFor(kind, sc, { inputs, plan, edited = new Set() } = {}) {
  if (!sc || !TRACE_KINDS.includes(kind)) return null;
  const auto = sc.track === RUN_TRACK;
  const names = namesOf(plan, sc.id).filter((n) => n.track === sc.track);
  const name = names.length ? (auto ? `${PICK_NAME[names[0].pick]} Autopilot` : 'Classic') : sc.id;
  const pol = policyOf(inputs, sc) || {};
  const IN = (p) => {
    const f = fieldAt(inputs, p);
    return { path: p, status: edited.has(p) ? 'changed' : (f && typeof f === 'object' && 'status' in f ? f.status : 'derived'), value: f === undefined ? NA : valueText(f), source: (f && f.source) || 'this plan', note: f?.note ?? null };
  };
  const z90 = raw(fieldAt(inputs, 'zTable'))?.p90;
  const cost = sc.costMicroUsd || {};
  const out = { title: '', what: '', eq: '', inputs: [] };
  if (kind === 'time') {
    out.title = `Expected time · ${name}`;
    out.what = isNA(sc.timeMin) ? 'Not available: an input this time needs is not available.' : `${mins(sc.timeMin)} (${span(sc.timeMin)}): when the last activity ends, with ${sc.agents} agent${sc.agents === 1 ? '' : 's'}.`;
    out.eq = `F4  T = makespan( serial schedule, k = ${sc.agents}, lanes per repo = ${valueText(fieldAt(inputs, 'resources.lanesPerRepo'))} )\n    = ${mins(sc.timeMin)}\nF2  the critical path is the floor no number of agents can beat\nF1  each activity d = (a + 4m + b) / 6 × expected attempts`;
    out.inputs = ['durations.taskWork', auto ? 'durations.agentPrReview' : 'durations.classicPrWait', auto ? 'durations.agentGateReview' : 'durations.classicGateWait', 'durations.deployWait', 'resources.lanesPerRepo', 'rates.rework.implement'].map(IN);
  } else if (kind === 'p90') {
    out.title = `Time with a 90% chance · ${name}`;
    const spread = isNA(sc.timeP90Min) || isNA(sc.timeMin) ? NA : sc.timeP90Min - sc.timeMin;
    out.what = isNA(sc.timeP90Min) ? 'Not available: an input this time needs is not available.' : `${mins(sc.timeP90Min)}: nine goals in ten finish by then, if the inputs are right.`;
    out.eq = `p90 = T + ⌊ z90 × 6σ / 6000 ⌋\n    = ${int(sc.timeMin)} + ⌊ ${isNA(z90) ? NA : z90} × 6σ / 6000 ⌋\n    = ${int(sc.timeMin)} + ${int(spread)}\n    = ${mins(sc.timeP90Min)}\n6σ is the spread of the critical chain: √Σ (b − a)² × E².`;
    out.inputs = ['zTable', 'durations.deployWait', 'durations.taskWork'].map(IN);
  } else if (kind === 'cost') {
    out.title = `Cost at API list price · ${name}`;
    out.what = isNA(cost.total) ? 'Not available: the tokens or a price this cost needs are not available.' : `${usd(cost.total)} if every token were bought at the published price. On a subscription you pay the plan, not this; it shows the size of the work.`;
    out.eq = `cost = Σ activities ( tokens × price )\n     = Claude ${usd(cost.claude)} + OpenAI ${usd(cost.openai)}\n     = ${usd(cost.total)}\nmodels: plan ${pol.plan ?? NA} · build ${pol.build ?? NA} · review ${auto ? pol.review ?? NA : 'a person'}`;
    out.inputs = [...new Set(['tokens.perTaskPr', 'tokens.planShare', ...(auto ? ['tokens.review'] : []), `prices.${pol.plan}`, `prices.${pol.build}`, ...(auto ? [`prices.${pol.review}`] : [])])].map(IN);
  } else if (kind === 'acts') {
    const h = handOf(sc);
    out.title = `Your actions · ${name}`;
    out.what = isNA(sc.ownerActionsPermille) ? 'Not available.' : `${acts(sc.ownerActionsPermille)} times you are needed: approvals, PR reviews, critical stops and the deploy.`;
    out.eq = h
      ? `acts = approvals + PR reviews + expected stops + deploy\n     = ${h.gates} + ${h.reviews} + ${acts(h.stops)} + ${h.deploy}\n     = ${acts(h.total)}${auto ? `\nexpected stops = tasks × stop chance (${valueText(fieldAt(inputs, 'rates.stopPerTask'))}‰ each)` : ''}`
      : `acts = ${acts(sc.ownerActionsPermille)} (approvals + PR reviews + expected stops + deploy)`;
    out.inputs = (auto ? ['rates.stopPerTask', 'durations.ownerStopResponse'] : ['durations.classicGateWait', 'durations.classicPrWait']).map(IN);
  } else if (kind === 'merges') {
    const same = sameVendor(inputs, sc);
    out.title = `Merges no person reviews · ${name}`;
    out.what = auto ? `${int(sc.unreviewedMerges)} pull requests are reviewed and merged by agents.${same ? ' The reviewer is the same vendor as the builder.' : ''}` : 'Every merge is reviewed by you.';
    out.eq = auto ? `merges = Shape review PRs + task PRs\n       = ${int(sc.unreviewedMerges)}\nreviewer: ${pol.review ?? NA} · builder: ${pol.build ?? NA}${same ? ' (same vendor)' : same === null ? ' (vendor not available)' : ''}` : 'merges without human review = 0';
    out.inputs = auto ? [`prices.${pol.review}`, `prices.${pol.build}`].filter((x, i, a) => a.indexOf(x) === i).map(IN) : [];
  } else if (kind === 'risk') {
    const pen = raw(fieldAt(inputs, 'rates.sameVendorReviewPenaltyPermille'));
    const same = sameVendor(inputs, sc);
    const penalty = same && !isNA(pen) && !isNA(sc.unreviewedMerges) ? sc.unreviewedMerges * pen : 0;
    out.title = `Risk score · ${name}`;
    out.what = 'Lower is better. Extra attempts the work is expected to need, plus a penalty for each merge a same-vendor reviewer approves.';
    out.eq = isNA(sc.riskScore) ? 'risk = extra attempts + same-vendor merges × penalty\n     = not available'
      : `risk = extra attempts + same-vendor merges × penalty\n     = ${int(sc.riskScore - penalty)}‰ + ${same ? int(sc.unreviewedMerges) : 0} × ${isNA(pen) ? NA : `${int(pen)}‰`}\n     = ${int(sc.riskScore)}‰`;
    out.inputs = ['rates.rework.implement', 'rates.rework.tasks', 'rates.sameVendorReviewPenaltyPermille'].map(IN);
  } else if (kind === 'stopAt') {
    const ceil = raw(fieldAt(inputs, 'ceilingPermille'));
    const hs = sc.hardStopAt || {};
    out.title = `Hard stop · ${name}`;
    const times = isNA(ceil) ? NA : `${int(ceil)}‰`;
    out.what = 'A run adds up the minutes its agents work; it does not watch the clock. A run that passes the plan warns you; one that reaches this line stops.';
    const time = isNA(sc.workTimeMin) ? '  time = not available'
      : `  time = ${int(sc.workTimeMin)} min of agent work × ${times} = ${isNA(hs.timeMin) ? NA : `${workTime(hs.timeMin)} of agent work`}`;
    out.eq = `hard stop = the plan × ceiling\n${time}\n  cost = ${usd(cost.total)} × ${times} = ${usd(hs.costMicroUsd)}`;
    out.inputs = ['ceilingPermille'].map(IN);
  } else {
    const L = sc.limitShare && typeof sc.limitShare === 'object' ? sc.limitShare : null;
    const week = fieldAt(inputs, 'resources.weeklyCapacityMicroUsd'), five = fieldAt(inputs, 'resources.fiveHourCapacityMicroUsd');
    out.title = `Share of your plan limit · ${name}`;
    out.what = L ? 'A low-side estimate: use on other devices and in chat is not in this machine\'s logs, so the limit comes out low and the share high.' : 'Not available: no plan-limit readings on this machine.';
    out.eq = L
      ? `share = Claude cost ÷ capacity\n  week ${usd(cost.claude)} ÷ ${usd(raw(week))} = ${pct(L.weekPermille)}\n  5 h  peak 5-hour spend ÷ ${usd(raw(five))} = ${pct(L.fiveHourPermille)}${L.fiveHourPermille > 1000 ? '  (over 100%: the run needs more than one 5-hour window)' : ''}\nCodex gives no percentage: its share stays "not available".`
      : 'capacity C = S ÷ (p ÷ 100): the spend S of a window and the share p of it used, from the status-line sampler\nCodex gives no percentage: its share stays "not available".';
    out.inputs = ['resources.weeklyCapacityMicroUsd', 'resources.fiveHourCapacityMicroUsd'].map(IN);
  }
  return out;
}

// What the Choose region shows. → { recorded: decision | null, other: bool, refused: bool, scenario, note }
export function chooseState({ plan, planSha, stop, decision, selected }) {
  const sel = byIdOf(plan, selected);
  const run = RUN_TRACK;
  const balanced = picksOf(plan, run).balanced;
  const named = sel && sel.track === run && isNamed(plan, sel.id);
  const scenario = named ? sel.id : balanced ? balanced.id : null;
  const recorded = decision && decision.planSha === planSha ? decision : null;
  return {
    recorded, other: !!decision && !recorded, refused: !!stop?.stopped, scenario,
    note: sel && sel.track === run && !named ? `${sel.id} is not a named scenario, so the Autopilot command uses balanced. Pick fastest, balanced or cheapest to choose another.` : null,
  };
}

// ---- the page --------------------------------------------------------------------------------------------------
const SVGNS = 'http://www.w3.org/2000/svg';
const ICON = {
  stop: ['M7 2.5h6L17.5 7v6L13 17.5H7L2.5 13V7z', 'M7.5 7.5v5M12.5 7.5v5'],
  whatif: ['M3 14.5V17h2.5L15 7.5 12.5 5z', 'M11 6.5 13.5 9'],
  check: ['M4 10.5 8 14.5 16 5.5'],
  info: ['M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z', 'M10 9v5M10 6.2v.1'],
};
const KIND = {
  author: 'agent writes a Shape artifact', 'agent-gate': 'agent reviews the Shape artifact, CI, merge', 'human-gate': 'you approve the Shape artifact',
  spec: 'agent writes the spec', tasks: 'agent writes the task list', work: 'agent does the task', checks: 'checks run on the task', 'agent-review': 'agent reviews the task PR, merge', 'human-review': 'you review the task PR',
  'owner-stop': 'expected critical stop (your answer)', 'owner-deploy': 'you deploy',
};
// The inputs panel's groups: [title, id, the inputs' top-level keys]. Every input with a status is in one.
const GROUPS = [['Sizing', 'sizing', ['sizing']], ['Durations (minutes, a / m / b)', 'durations', ['durations']], ['Rates (‰)', 'rates', ['rates']],
  ['Resources', 'resources', ['resources']], ['Tokens per PR', 'tokens', ['tokens']], ['Limits and tables', 'limits', ['ceilingPermille', 'zTable']],
  ['Prices (published, tenths of a dollar per million tokens)', 'prices', ['prices']]];
const clone = (x) => JSON.parse(JSON.stringify(x));

// Draw the report into `doc`. `win` gives the timers, the blob link and the size of the screen. → a small handle
// the tests read (the state, and the functions the controls call).
export function start(doc, win) {
  const DATA = JSON.parse(doc.getElementById('autopilot-data').textContent);
  const $ = (id) => doc.getElementById(id);
  const el = (tag, attrs = {}, ...kids) => {
    const n = doc.createElement(tag);
    for (const [k, x] of Object.entries(attrs)) {
      if (x === null || x === undefined || x === false) continue;
      if (k === 'class') n.className = x; else if (k === 'text') n.textContent = x; else if (k.startsWith('on')) n.addEventListener(k.slice(2), x); else n.setAttribute(k, x === true ? '' : String(x));
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(typeof c === 'object' ? c : String(c));
    return n;
  };
  const s = (tag, attrs = {}, ...kids) => {
    const n = doc.createElementNS(SVGNS, tag);
    for (const [k, x] of Object.entries(attrs)) {
      if (x === null || x === undefined || x === false) continue;
      if (k === 'text') n.textContent = x; else if (k.startsWith('on')) n.addEventListener(k.slice(2), x); else n.setAttribute(k, String(x));
    }
    for (const c of kids.flat()) if (c) n.append(c);
    return n;
  };
  const icon = (d) => s('svg', { viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, ...d.map((p) => s('path', { d: p })));
  // A number, or "not available" as words in its own style (never 0).
  const num = (text) => (text === NA ? el('span', { class: 'na', text: NA }) : text);
  const chip = (status) => el('span', { class: `chip ${String(status).replace(/ /g, '-')}`, text: CHIP[status] || status });

  const state = {
    inputs: clone(DATA.inputs), plan: DATA.plan, edited: new Set(), invalid: new Map(), axis: 'time', inputsOpen: true, closedGroups: new Set(), knownOpen: null, selected: null,
  };
  state.selected = defaultSelection(state.plan);
  const sel = () => byIdOf(state.plan, state.selected);
  const autoShown = () => { const x = sel(); return x && x.track === RUN_TRACK && isNamed(state.plan, x.id) ? x : picksOf(state.plan, RUN_TRACK).balanced || null; };
  const autoAny = () => { const x = sel(); return x && x.track === RUN_TRACK ? x : picksOf(state.plan, RUN_TRACK).balanced || null; };
  const classic = () => picksOf(state.plan, 'classic').balanced || null;

  // ---- the trace drawer ----
  let lastTrigger = null;
  function openTrace(kind, id, trigger) {
    const t = traceFor(kind, byIdOf(state.plan, id), { inputs: state.inputs, plan: state.plan, edited: state.edited });
    if (!t) return;
    lastTrigger = trigger || null;
    $('trace-h').textContent = t.title;
    $('trace-body').replaceChildren(...[
      el('p', { class: 'what', text: t.what }),
      el('div', { class: 'eq', text: t.eq }),
      t.inputs.length ? el('h3', { text: 'Inputs it used' }) : null,
      t.inputs.length ? el('ul', {}, t.inputs.map((x) => el('li', {},
        el('div', { class: 'k' }, el('code', { text: x.path }), chip(x.status)),
        el('span', { class: 'mono' }, num(x.value)),
        el('span', { class: 'src', text: x.source + (x.note ? ` · ${x.note}` : '') })))) : null,
    ].filter(Boolean));
    $('report-trace').hidden = false;
    $('trace-close').focus();
  }
  const closeTrace = () => { $('report-trace').hidden = true; if (lastTrigger && lastTrigger.isConnected !== false) lastTrigger.focus(); };
  $('trace-close').addEventListener('click', closeTrace);
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('report-trace').hidden) closeTrace(); });
  const traceBtn = (label, kind, id) => (label === NA ? num(NA)
    : el('button', { type: 'button', class: 'traced', 'data-trace': kind, 'aria-label': `${label}: show how it was worked out`, onclick: (e) => openTrace(kind, id, e.currentTarget) }, label));

  // ---- the tooltip (built from nodes, never from HTML text) ----
  function tip(e, lines) {
    const t = $('tip');
    t.replaceChildren(...lines.flatMap((x, i) => [i ? el('br') : null, i === 0 ? el('b', { text: x }) : x]).filter(Boolean));
    t.hidden = false;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min((win.innerWidth || 1024) - 290, r.left + r.width / 2 + 10);
    t.style.setProperty('left', `${Math.max(8, x)}px`);
    t.style.setProperty('top', `${Math.max(8, r.top - (t.offsetHeight || 0) - 8)}px`);
  }
  const hideTip = () => { $('tip').hidden = true; };

  // ---- masthead ----
  function drawHead() {
    const b = state.plan.breakdown || { epics: [] };
    const items = DATA.inputs?.goal?.items || [];
    const repos = [...new Set(items.map((i) => i.repo).filter(Boolean))].sort();
    const stories = (b.epics || []).reduce((n, e) => n + (e.stories || []).length, 0);
    $('goal-name').textContent = DATA.goalId;
    $('goal-meta').textContent = `${items.length} items · ${DATA.source} · repo ${repos.join(', ') || NA} · route ${b.route ?? NA} · ${(b.epics || []).length} epics, ${stories} stories`;
    const edited = state.edited.size > 0;
    $('stamp').replaceChildren(
      el('dt', { text: 'goal' }), el('dd', { text: DATA.goalId }),
      el('dt', { text: 'plan' }), el('dd', { class: edited ? 'edited' : null, text: edited ? 'what-if (not recorded)' : `sha256 ${String(DATA.planSha).slice(0, 12)}…` }),
      el('dt', { text: 'formula' }), el('dd', { text: String(state.plan.formulaVersion) }),
      el('dt', { text: 'calibration' }), el('dd', { text: DATA.plan.calibrationVersion === NA ? NA : `v${DATA.plan.calibrationVersion}` }),
    );
  }

  // ---- banners ----
  function drawBanners() {
    const out = [];
    const st = DATA.stop;
    if (st?.stopped) {
      out.push(el('div', { class: 'banner stop', role: 'status' }, icon(ICON.stop), el('div', {},
        el('strong', { text: 'Autopilot is stopped on this clone.' }),
        el('p', { text: `${st.source === 'kill' ? 'yad kill is on' : st.reason || 'no reason given'}${st.source === 'kill' && st.reason ? ` (${st.reason})` : ''} · since ${st.date || 'a date not recorded'}. You can still read this plan and choose classic. Choosing Autopilot is refused until the stop is cleared.` }))));
    }
    const d = DATA.decision;
    if (d) {
      const same = d.planSha === DATA.planSha;
      out.push(el('div', { class: 'banner chosen', role: 'status' }, icon(ICON.check), el('div', {},
        el('strong', { text: `Chosen: ${choiceWords(d)}.` }),
        el('p', { text: `Recorded by ${d.choseBy || 'a person not recorded'} on ${d.date || 'a date not recorded'}, for plan sha256 ${String(d.planSha).slice(0, 12)}…${same ? '' : ' That is another plan: choose again for this one.'}` }))));
    }
    if (state.edited.size) {
      out.push(el('div', { class: 'banner whatif', role: 'status' }, icon(ICON.whatif), el('div', {},
        el('strong', { text: `What-if: ${state.edited.size} input${state.edited.size === 1 ? '' : 's'} changed in this page.` }),
        el('p', {}, 'These numbers are not the recorded plan. To plan with them, ',
          el('button', { type: 'button', class: 'btn quiet', id: 'export-banner', onclick: exportInputs }, 'Export inputs.json'), ' and run yad auto plan again.'))));
    }
    $('report-states').replaceChildren(...out);
  }

  // ---- your hand ----
  function drawHand() {
    const a = autoShown(), c = classic();
    const words = handWords(a, c);
    $('hand-h').textContent = words.headline;
    $('hand-lede').textContent = words.lede;
    const ha = handOf(a), hc = handOf(c);
    const pips = (h) => {
      const out = [];
      if (h) {
        for (let i = 0; i < h.gates; i++) out.push(el('span', { class: 'pip gate', title: 'Shape approval' }));
        for (let i = 0; i < h.reviews; i++) out.push(el('span', { class: 'pip review', title: 'PR review' }));
        const whole = Math.max(0, Math.floor(h.stops / 1000)), part = Math.max(0, h.stops % 1000);
        for (let i = 0; i < whole; i++) out.push(el('span', { class: 'pip stop', title: 'Expected critical stop' }));
        if (part) { const p = el('span', { class: 'pip stop part', title: `Expected critical stop (${Math.floor(part / 10)}% of one)` }); p.style.setProperty('--part', `${Math.floor(part / 10)}%`); out.push(p); }
        for (let i = 0; i < h.deploy; i++) out.push(el('span', { class: 'pip deploy', title: 'Your deploy' }));
      }
      return el('div', { class: 'track', 'aria-hidden': 'true' }, out);
    };
    const pickName = (x) => { const n = x ? namesOf(state.plan, x.id).find((y) => y.track === x.track) : null; return n ? PICK_NAME[n.pick].toLowerCase() : x ? x.id : NA; };
    const row = (name, sub, h, sc) => el('div', { class: 'hrow' },
      el('div', { class: 'hrow-head' }, el('span', { class: 'who' }, name, el('small', { text: [sub, estimateWords(sc)].filter(Boolean).join(' · ') })),
        el('span', { class: 'total' }, sc ? traceBtn(acts(sc.ownerActionsPermille), 'acts', sc.id) : num(NA))),
      pips(h));
    const chart = $('hand-chart');
    chart.setAttribute('aria-label', `Your actions: classic ${acts(c?.ownerActionsPermille)}, Autopilot ${acts(a?.ownerActionsPermille)}.`);
    chart.replaceChildren(
      row('Classic', 'today', hc, c),
      row('Autopilot', pickName(a), ha, a),
      el('div', { class: 'hand-keys', 'aria-hidden': 'true' },
        el('span', {}, el('i', { class: 'k-gate' }), 'Shape approval'), el('span', {}, el('i', { class: 'k-review' }), 'PR review'),
        el('span', {}, el('i', { class: 'k-stop' }), 'expected critical stop'), el('span', {}, el('i', { class: 'k-deploy' }), 'your deploy')),
    );
    const tbar = (name, sc) => {
      const d = deployShare(sc), w = el('span', { class: 'tw' }), z = el('span', { class: 'tz' });
      w.style.setProperty('flex-grow', String(d === null ? 1 : 1000 - d)); z.style.setProperty('flex-grow', String(d === null ? 0 : d));
      return el('div', { class: 'tbar' }, el('span', { class: 'tname', text: name }), el('span', { class: 'tline', 'aria-hidden': 'true' }, w, z), el('span', { class: 'tval' }, num(span(sc?.timeMin))));
    };
    $('hand-time').replaceChildren(tbar('Classic', c), tbar('Autopilot', a),
      el('p', { class: 'tkey' }, el('i', { class: 'k-work' }), 'agent work', el('i', { class: 'k-wait' }), 'waiting for your deploy'));
    const same = sameVendor(state.inputs, a);
    const lim = limitText(a);
    const share = deployShare(a);
    $('hand-facts').replaceChildren(
      el('div', {}, el('dt', { text: 'Cost' }), el('dd', {}, a ? traceBtn(usd(a.costMicroUsd?.total), 'cost', a.id) : num(NA), el('small', { text: `classic ${usd(c?.costMicroUsd?.total)}` }))),
      el('div', {}, el('dt', { text: 'Merges no person reviews' }), el('dd', {}, a ? traceBtn(int(a.unreviewedMerges), 'merges', a.id) : num(NA),
        el('small', { text: same === null ? 'the reviewer\'s vendor is not available' : same ? 'reviewer is the builder\'s own vendor' : 'reviewed by another vendor' }))),
      el('div', {}, el('dt', { text: 'Your deploy wait' }), el('dd', {}, num(share === null ? NA : pct(share)), el('small', { text: 'of the Autopilot time' }))),
      el('div', {}, el('dt', { text: 'Your Claude plan limit' }), el('dd', {}, a ? (lim === NA ? traceBtn('n/a', 'limit', a.id) : traceBtn(lim, 'limit', a.id)) : num(NA),
        el('small', { text: lim === NA ? 'no sampler readings yet. Codex: not available' : 'week · 5 h, low-side estimate. Codex: not available' }))),
    );
  }

  // ---- the trade-off chart ----
  const niceMax = (x) => { if (!(x > 0)) return 1; const p = 10 ** Math.floor(Math.log10(x)); const m = x / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; };
  function drawTrade() {
    const pareto = new Set(DRAWN_TRACKS.flatMap((t) => trackOf(state.plan, t)?.pareto || []));
    const X = (o) => (state.axis === 'time' ? o.timeMin : o.ownerActionsPermille);
    const Y = (o) => o.costMicroUsd?.total;
    const shown = drawnOf(state.plan);
    const all = shown.filter((o) => !isNA(X(o)) && !isNA(Y(o)));
    const missing = shown.length - all.length;
    if (!all.length) {
      $('trade').replaceChildren(el('p', { class: 'hint', text: `Not available: no option has a known ${state.axis === 'time' ? 'time' : 'number of your actions'} and cost, so there is nothing to draw. The inputs panel shows which values are not available.` }));
      $('explore-hint').textContent = ''; $('trade-legend').replaceChildren(); return;
    }
    const W = Math.max(320, Math.min(760, $('trade').clientWidth || 760)), H = W < 520 ? 280 : 340, L = 62, R = 24, T = 18, Bm = 46;
    const xmax = niceMax(Math.max(...all.map(X))), ymax = niceMax(Math.max(...all.map(Y)) / 1e6);
    const sx = (x) => L + (x / xmax) * (W - L - R), sy = (y) => H - Bm - (y / 1e6 / ymax) * (H - T - Bm);
    const risks = all.map((o) => o.riskScore).filter((r) => !isNA(r));
    const rmin = Math.min(...risks), rmax = Math.max(...risks);
    const rr = (o) => 5 + (isNA(o.riskScore) || rmax === rmin ? 0 : ((o.riskScore - rmin) / (rmax - rmin)) * 9);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': `Every option: cost against ${state.axis === 'time' ? 'time' : 'your actions'}` });
    const grid = s('g', { class: 'grid' }), axis = s('g', { class: 'axis' });
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      grid.append(s('line', { x1: L, x2: W - R, y1: sy(ymax * f * 1e6), y2: sy(ymax * f * 1e6) }));
      axis.append(s('text', { x: L - 8, y: sy(ymax * f * 1e6) + 4, 'text-anchor': 'end', text: `$${Math.round(ymax * f)}` }));
      axis.append(s('text', { x: sx(xmax * f), y: H - Bm + 18, 'text-anchor': 'middle', text: state.axis === 'time' ? `${Math.round((xmax * f) / 144) / 10} d` : `${Math.round(xmax * f / 100) / 10}` }));
    }
    axis.append(s('line', { x1: L, x2: W - R, y1: H - Bm, y2: H - Bm }), s('line', { x1: L, x2: L, y1: T, y2: H - Bm }));
    svg.append(grid, axis,
      s('text', { class: 'ax-label', x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle', text: state.axis === 'time' ? 'Expected time, days (axis starts at zero)' : 'Your actions (expected)' }),
      s('text', { class: 'ax-label', x: 14, y: (T + H - Bm) / 2, 'text-anchor': 'middle', transform: `rotate(-90 14 ${(T + H - Bm) / 2})`, text: 'Cost at API list price' }));
    const order = (a, b) => (a.id === state.selected) - (b.id === state.selected) || (isNA(b.riskScore) ? 0 : b.riskScore) - (isNA(a.riskScore) ? 0 : a.riskScore) || (a.id < b.id ? -1 : 1);
    for (const o of all.slice().sort(order)) {
      const on = o.id === state.selected;
      const names = namesOf(state.plan, o.id).map((n) => (n.track === 'classic' ? 'classic' : n.pick));
      const label = [...new Set(names)].join(', ');
      svg.append(s('circle', {
        class: `dot ${o.track === 'classic' ? 'classic' : 'auto'}${pareto.has(o.id) ? ' pareto' : ''}${on ? ' sel' : ''}`,
        cx: sx(X(o)), cy: sy(Y(o)), r: rr(o), tabindex: '0', role: 'button', 'data-id': o.id, 'aria-pressed': String(on),
        'aria-label': `${o.id}${label ? ` (${label})` : ''}: ${mins(o.timeMin)}, ${usd(Y(o))}, ${acts(o.ownerActionsPermille)} of your actions, risk ${int(o.riskScore)}${pareto.has(o.id) ? ', on the best-trade-off line' : ''}`,
        onclick: () => select(o.id), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(o.id); } },
        onmouseenter: (e) => tip(e, [o.id, `${mins(o.timeMin)} · ${usd(Y(o))}`, `${acts(o.ownerActionsPermille)} actions · risk ${int(o.riskScore)}`]),
        onmouseleave: hideTip, onfocus: (e) => tip(e, [o.id, `${mins(o.timeMin)} · ${usd(Y(o))}`, `${acts(o.ownerActionsPermille)} actions · risk ${int(o.riskScore)}`]), onblur: hideTip,
      }));
    }
    const named = [...new Set(DRAWN_TRACKS.flatMap((t) => PICKS.map((k) => trackOf(state.plan, t)?.[k]).filter(Boolean)))].sort();
    for (const id of named) {
      const o = all.find((x) => x.id === id);
      if (!o) continue;
      const text = [...new Set(namesOf(state.plan, id).map((n) => (n.track === 'classic' ? 'classic' : n.pick)))].join(' · ');
      const lx = sx(X(o)), ly = o.track === 'classic' ? sy(Y(o)) + rr(o) + 14 : sy(Y(o)) - rr(o) - 6;
      svg.append(s('text', { class: 'dot-label', x: lx, y: ly, 'text-anchor': lx > W - 120 ? 'end' : 'middle', text }));
    }
    $('trade').replaceChildren(svg);
    const times = named.map((id) => byIdOf(state.plan, id)?.timeMin).filter((t) => !isNA(t));
    const gap = times.length ? Math.max(...times) - Math.min(...times) : null;
    $('explore-hint').textContent = (state.axis === 'time'
      ? `More agents help only up to a point${gap === null ? '' : `: the named scenarios all land within ${span(gap)} of each other`}, because no agent can shorten your deploy wait. Cost and your actions are where they differ. Click a dot to show it below.`
      : 'Your actions separate the tracks: classic needs you at every gate and PR; Autopilot only at stops and the deploy. Click a dot to show it below.')
      + (missing ? ` ${missing} option${missing === 1 ? ' is' : 's are'} not drawn: ${missing === 1 ? 'its' : 'their'} numbers are not available.` : '');
    const legendDot = (cls) => s('svg', { viewBox: '0 0 14 14', 'aria-hidden': 'true' }, s('circle', { class: `dot ${cls}`, cx: 7, cy: 7, r: 5 }));
    $('trade-legend').replaceChildren(
      el('li', {}, legendDot('auto pareto'), 'Autopilot, best trade-off'), el('li', {}, legendDot('auto'), 'Autopilot, other option'),
      el('li', {}, legendDot('classic pareto'), 'Classic'), el('li', {}, 'Larger dot = higher risk'));
  }
  for (const b of doc.querySelectorAll('.seg button')) {
    b.addEventListener('click', () => {
      state.axis = b.getAttribute('data-axis');
      for (const x of doc.querySelectorAll('.seg button')) x.setAttribute('aria-checked', String(x === b));
      drawTrade();
    });
  }

  // ---- the scenario cards ----
  function drawCards() {
    const ap = picksOf(state.plan, RUN_TRACK);
    const list = [...PICKS.filter((k) => ap[k]).map((k) => ({ t: 'autopilot', k, sc: ap[k] })), ...(classic() ? [{ t: 'classic', k: 'balanced', sc: classic() }] : [])];
    $('scenarios').replaceChildren(...list.map(({ t, k, sc }) => {
      const on = sc.id === state.selected;
      return el('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: `sc ${t}`, 'data-id': sc.id, onclick: () => select(sc.id) },
        el('div', { class: 'sc-head' }, el('span', { class: 'sc-name', text: t === 'classic' ? 'Classic' : PICK_NAME[k] }), el('span', { class: 'sc-track' }, el('b'), t === 'classic' ? 'one option' : 'Autopilot')),
        el('dl', {},
          el('dt', { text: 'time' }), el('dd', {}, num(span(sc.timeMin))),
          el('dt', { text: 'p90' }), el('dd', {}, num(span(sc.timeP90Min))),
          el('dt', { text: 'cost' }), el('dd', {}, num(usd(sc.costMicroUsd?.total))),
          el('dt', { text: 'your actions' }), el('dd', {}, num(acts(sc.ownerActionsPermille))),
          el('dt', { text: 'unreviewed merges' }), el('dd', {}, num(int(sc.unreviewedMerges))),
          el('dt', { text: 'limit, week · 5 h' }), el('dd', { text: limitText(sc) === NA ? 'n/a' : limitText(sc) })),
        el('span', { class: 'policy', text: `${sc.agents} agents · ${sc.policy}` }));
    }));
  }

  // ---- Autopilot against classic ----
  function drawMirror() {
    const a = autoAny(), c = classic();
    if (!a || !c) { $('mirror').replaceChildren(el('tbody', {}, el('tr', {}, el('td', { text: 'Not available: the plan names no scenario on one of the tracks.' })))); return; }
    const d = (x, y, unit) => { const w = diffWords(x, y, unit); return el('span', {}, num(w.text), w.note ? el('small', { text: w.note }) : null); };
    const row = (label, va, vc, diff) => el('tr', {}, el('th', { scope: 'row', text: label }),
      el('td', { class: 'v', 'data-col': 'Autopilot' }, va), el('td', { class: 'v', 'data-col': 'Classic' }, vc), el('td', { class: 'd' }, diff));
    const ha = a.ownerActionsPermille, hc = c.ownerActionsPermille;
    const hs = a.hardStopAt || {};
    // The hard stop: agent work (minutes added up, not the clock) and cost. A plan of an older formula has none to show.
    const current = isCurrentFormula(state.plan);
    const stopCell = !current ? el('span', { class: 'na', text: 'not available: plan again' })
      : isNA(hs.timeMin) && isNA(hs.costMicroUsd) ? num(NA)
        : [traceBtn(`${isNA(a.workTimeMin) || isNA(hs.timeMin) ? NA : `${workTime(hs.timeMin)} of agent work`} · ${usd(hs.costMicroUsd)}`, 'stopAt', a.id), el('small', { text: 'agent minutes added up, not the clock' })];
    $('mirror').replaceChildren(
      el('thead', {}, el('tr', {}, el('th', { text: '' }), el('th', { text: `Autopilot · ${a.id.split('/').slice(1).join(' ')}` }), el('th', { text: 'Classic' }), el('th', { text: 'Difference' }))),
      el('tbody', {},
        row('Expected time', traceBtn(span(a.timeMin), 'time', a.id), traceBtn(span(c.timeMin), 'time', c.id), d(a.timeMin, c.timeMin, 'time')),
        row('90% chance by', traceBtn(span(a.timeP90Min), 'p90', a.id), traceBtn(span(c.timeP90Min), 'p90', c.id), d(a.timeP90Min, c.timeP90Min, 'time')),
        row('Cost at API price', traceBtn(usd(a.costMicroUsd?.total), 'cost', a.id), traceBtn(usd(c.costMicroUsd?.total), 'cost', c.id), d(a.costMicroUsd?.total, c.costMicroUsd?.total, 'cost')),
        row('Your actions', traceBtn(acts(ha), 'acts', a.id), traceBtn(acts(hc), 'acts', c.id),
          el('span', {}, isNA(ha) || isNA(hc) ? num(NA) : hc > ha ? `saves ${acts(hc - ha)} of your actions` : hc === ha ? 'same' : `${acts(ha - hc)} more of your actions`)),
        row('Merges no person reviews', traceBtn(int(a.unreviewedMerges), 'merges', a.id), traceBtn(int(c.unreviewedMerges), 'merges', c.id),
          el('span', {}, isNA(a.unreviewedMerges) ? num(NA) : `${a.unreviewedMerges - (isNA(c.unreviewedMerges) ? 0 : c.unreviewedMerges)} more`, el('small', { text: 'each checked by CI and an agent reviewer' }))),
        row('Risk score', traceBtn(int(a.riskScore), 'risk', a.id), traceBtn(int(c.riskScore), 'risk', c.id), d(a.riskScore, c.riskScore, 'risk')),
        row('Hard stop at', stopCell, el('span', { text: 'no run, no stop' }),
          el('span', { text: current && !isNA(a.workTimeMin) ? `warns at ${workTime(a.workTimeMin)} of agent work (1× the plan), stops at this line` : 'warns at 1× the plan, stops at this line' })),
      ),
    );
  }

  // ---- the timeline ----
  const swatch = (cls) => s('svg', { viewBox: '0 0 14 14', 'aria-hidden': 'true' }, s('rect', { class: cls, x: 0, y: 3, width: 14, height: 8 }));
  function drawTimeline() {
    const sc = sel();
    const host = $('gantt');
    const clear = (text) => { host.replaceChildren(el('p', { class: 'hint', text })); $('tl-hint').textContent = ''; $('tl-table').replaceChildren(); $('gantt-legend').replaceChildren(); };
    if (!sc) return clear('Not available: the plan has no scenario to show.');
    if (!Array.isArray(sc.timeline)) return clear(`The plan keeps a timeline only for the named scenarios. ${sc.id} is not one: pick a card, or a labelled dot.`);
    const P = packRows(sc.timeline);
    if (!P.acts.length || isNA(sc.timeMin) || sc.timeMin <= 0) return clear(`Not available: the times of ${sc.id} are not available, so its timeline cannot be drawn.`);
    const rows = P.nYou + P.nAgents;
    const W = 980, L = 96, R = 20, T = 28, RH = 30, Bm = 30;
    const H = T + rows * RH + Bm;
    const end = sc.timeMin;
    const sx = (m) => L + (m / end) * (W - L - R);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': `Timeline of ${sc.id}: ${P.acts.length} activities over ${span(end)}` });
    for (let d = 0; d <= end; d += 1440) svg.append(s('g', { class: 'tick' }, s('line', { x1: sx(d), x2: sx(d), y1: T - 6, y2: H - Bm }), s('text', { x: sx(d), y: H - 10, 'text-anchor': 'middle', text: `day ${d / 1440}` })));
    for (let i = 0; i < rows; i++) {
      const y = T + i * RH, you = i < P.nYou;
      svg.append(s('rect', { class: `lane-bg${you ? ' owner' : ''}`, x: L, y, width: W - L - R, height: RH }));
      svg.append(s('text', { class: `lane-label${you ? ' owner' : ''}`, x: L - 10, y: y + RH / 2 + 4, 'text-anchor': 'end', text: i === 0 ? 'You' : you ? 'You, also' : `Agent ${i - P.nYou + 1}` }));
    }
    const owner = (a) => OWNER_KINDS.includes(a.kind);
    for (const a of P.acts) {
      const r = owner(a) ? P.you.get(a.id) : P.nYou + P.agents.get(a.id);
      const y = T + r * RH + 6, h = RH - 12;
      const cls = a.kind === 'owner-deploy' ? 'deploy' : owner(a) ? 'owner' : 'agent';
      const w = Math.max(2, sx(a.finish) - sx(a.start));
      const lines = [a.id, KIND[a.kind] || a.kind, `${span(a.start)} → ${span(a.finish)} (${mins(a.finish - a.start)})`, ...(a.critical === true ? ['on the critical path'] : [])];
      svg.append(s('rect', { class: `bar ${cls}${a.critical === true ? ' crit' : ''}`, 'data-id': a.id, x: sx(a.start), y, width: w, height: h, onmouseenter: (e) => tip(e, lines), onmouseleave: hideTip }));
      if (a.critical === true) svg.append(s('line', { class: 'crit-rule', 'data-id': a.id, x1: sx(a.start), x2: sx(a.start) + w, y1: y + h + 3, y2: y + h + 3 }));
    }
    const dep = sc.timeline.find((a) => a.kind === 'owner-deploy');
    const share = deployShare(sc);
    if (dep && share !== null) svg.append(s('text', { class: 'callout', x: sx(dep.start) + 8, y: T - 10, text: `Your deploy wait: ${pct(share)} of the timeline` }));
    host.replaceChildren(svg);
    const crit = P.acts.filter((a) => a.critical === true).length;
    const n = namesOf(state.plan, sc.id).find((x) => x.track === sc.track);
    $('tl-hint').textContent = `${sc.track === 'classic' ? 'Classic' : `Autopilot, ${n ? PICK_NAME[n.pick].toLowerCase() : sc.id}`}: ${sc.agents} agents, ${P.acts.length} activities, ${crit === P.acts.length ? 'all on the critical path (every story\'s chain is equally long)' : `${crit} on the critical path`}.${P.nYou > 1 ? ` Up to ${P.nYou} of your waits overlap.` : ''} Hover a bar for its times.`;
    $('gantt-legend').replaceChildren(
      el('li', {}, swatch('bar agent crit'), 'Agent work, critical'), el('li', {}, swatch('bar agent'), 'Agent work, has slack'),
      el('li', {}, swatch('bar owner crit'), 'Your gate, review or stop'), el('li', {}, swatch('bar deploy crit'), 'Your deploy'),
      el('li', {}, s('svg', { viewBox: '0 0 14 14', 'aria-hidden': 'true' }, s('line', { class: 'crit-rule', x1: 0, x2: 14, y1: 12, y2: 12 })), 'Underline = critical path'));
    const order = (x, y) => x.start - y.start || (x.id < y.id ? -1 : 1);
    $('tl-table').replaceChildren(el('table', {}, el('thead', {}, el('tr', {}, ...['Activity', 'Kind', 'Row', 'Start', 'Finish', 'Critical'].map((h) => el('th', { text: h })))),
      el('tbody', {}, ...P.acts.slice().sort(order).map((a) => el('tr', {},
        el('td', { class: 'mono', text: a.id }), el('td', { text: KIND[a.kind] || a.kind }), el('td', { text: owner(a) ? (P.you.get(a.id) ? 'You, also' : 'You') : `Agent ${P.agents.get(a.id) + 1}` }),
        el('td', { class: 'n', text: int(a.start) }), el('td', { class: 'n', text: int(a.finish) }), el('td', { text: a.critical === true ? 'yes' : '' }))))));
  }

  // ---- choose a track ----
  function drawChoose() {
    const st = chooseState({ plan: state.plan, planSha: DATA.planSha, stop: DATA.stop, decision: DATA.decision, selected: state.selected });
    const body = $('choose-body');
    if (st.recorded) {
      const d = st.recorded;
      body.replaceChildren(el('div', { class: 'recorded' }, el('strong', { text: `Recorded: ${choiceWords(d)}` }),
        el('p', { class: 'hint', text: `by ${d.choseBy || 'a person not recorded'} on ${d.date || 'a date not recorded'}. To change it, plan again: a new plan needs a new choice.` })));
      return;
    }
    const cmd = (title, text, line, refused) => el('div', { class: `cmd${refused ? ' refused' : ''}` },
      el('div', { class: 'row' }, el('h3', { text: title }), el('button', { type: 'button', class: 'btn quiet copy', disabled: refused || null, 'aria-disabled': refused ? 'true' : null, onclick: (e) => copy(line, e.currentTarget) }, 'Copy')),
      el('p', {}, ...(refused ? ['Refused while Autopilot is stopped (', el('span', { class: 'code', text: 'YAD-AUTO-STOPPED' }), '). Clear the stop first.'] : [text])),
      el('pre', { text: line }));
    const sc = byIdOf(state.plan, st.scenario);
    body.replaceChildren(...[
      el('div', { class: 'choose-grid' },
        st.scenario ? cmd('Autopilot', `Agents run the goal with the scenario shown above. You are needed about ${acts(sc?.ownerActionsPermille)} times.`,
          `yad auto choose ${DATA.goalId} --track autopilot --scope build --scenario ${st.scenario}`, st.refused) : el('p', { class: 'hint', text: 'The plan names no Autopilot scenario to choose.' }),
        cmd('Classic', 'You run the goal as today. The plan and your choice are recorded; normal yadflow work goes on.', `yad auto choose ${DATA.goalId} --track classic`, false)),
      st.note ? el('p', { class: 'choose-note', text: st.note }) : null,
      el('p', { class: 'choose-note', text: 'This page cannot choose for you. Only you can run yad auto choose: the guard refuses it from an agent. Run it in your terminal.' }),
    ].filter(Boolean));
  }
  function copy(text, btn) {
    const done = () => { const t = btn.textContent; btn.textContent = 'Copied'; win.setTimeout(() => { btn.textContent = t; }, 1400); };
    const clip = win.navigator?.clipboard;
    if (clip?.writeText) clip.writeText(text).then(done, () => fallbackCopy(text, done)); else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    const ta = el('textarea', { readonly: true, 'aria-hidden': 'true', class: 'visually-hidden' });
    ta.value = text;
    doc.body.append(ta);
    try { ta.select(); if (doc.execCommand('copy')) done(); } catch { /* the command stays on screen to copy by hand */ }
    ta.remove();
  }

  // ---- how far to trust these numbers ----
  // One input as a row: its plain name, its machine name below, its value on the right (and a word under it).
  function accRow(p, f, under = []) {
    const name = plainName(p);
    const v = accValue(p, f);
    const small = [...v.small, ...under].filter(Boolean);
    return el('li', { 'data-path': p },
      el('span', { class: 'acc-what' }, name ? [name, el('span', { class: 'acc-key', text: p })] : el('span', { class: 'acc-key only', text: p })),
      el('span', { class: `acc-val${v.na ? ' na' : ''}` }, v.main.flatMap((x, i) => [i ? el('br') : null, x]).filter(Boolean),
        small.length ? el('small', { text: small.join(' · ') }) : null));
  }
  const accRows = (list, under) => el('ul', { class: 'acc-rows' }, list.map(([p, f]) => accRow(p, f, under ? under(f) : [])));
  const fillNote = (parts) => el('p', { class: 'acc-fill' }, parts.map((x) => (Array.isArray(x) ? el('code', { text: x[0] }) : x)));
  function drawAccuracy() {
    const all = inputEntries(state.inputs);
    const counts = sourceCounts(state.inputs);
    const missing = all.filter(([, f]) => isInputNA(f));
    const est = all.filter(([, f]) => !isInputNA(f) && (f.status === 'provisional' || f.status === 'proposal'));
    const known = all.filter(([, f]) => !isInputNA(f) && !(f.status === 'provisional' || f.status === 'proposal'));
    const v = verdictOf(state.plan, counts);
    const bar = el('div', { class: 'acc-bar', role: 'img', 'aria-label': sourceLabel(counts) });
    for (const [id] of ACC_SOURCES) {
      if (!counts[id]) continue;
      const seg = el('i', { class: `acc-s-${id}` });
      seg.style.setProperty('--n', String(counts[id]));
      bar.append(seg);
    }
    const legend = el('ul', { class: 'acc-legend' }, ACC_SOURCES.map(([id, , words]) => el('li', {}, el('i', { class: `acc-s-${id}`, 'aria-hidden': 'true' }), el('b', { text: String(counts[id]) }), words)));
    const cards = [];
    if (missing.length) {
      const groups = [...MISSING_GROUPS.map(([id, title, , line]) => [id, title, line]), ['other', 'Other', null]].map(([id, title, line]) => {
        const rows = missing.filter(([, f]) => missingGroup(f.source) === id);
        if (!rows.length) return null;
        const lines = line ? [fillNote(line)] : [...new Set(rows.map(([, f]) => String(f.source || 'no source recorded')))].map((x) => fillNote([x]));
        return el('div', { class: 'acc-group', 'data-group': id }, el('h4', { text: `${title} · ${rows.length}` }), accRows(rows), ...lines);
      }).filter(Boolean);
      cards.push(el('div', { class: 'acc-card acc-missing' }, el('h3', {}, 'Missing ', el('span', { class: 'acc-n', text: String(missing.length) })),
        el('p', { text: 'No data yet. Each one is left out, never guessed and never 0.' }), ...groups));
    }
    if (est.length) {
      const date = approvedDate(est);
      cards.push(el('div', { class: 'acc-card acc-estimates' }, el('h3', {}, 'Your estimates ', el('span', { class: 'acc-n', text: String(est.length) })),
        el('p', { text: `You approved these${date ? ` on ${date}` : ''}. Each real run replaces them with a measure.` }),
        accRows(est, (f) => (f.status === 'proposal' ? ['not approved'] : []))));
    }
    const WORD = { measured: 'measured', 'measured-proxy': 'measured by proxy', derived: 'worked out' };
    const fold = el('details', { class: 'acc-known', open: (state.knownOpen ?? !cards.length) || null },
      el('summary', { text: `Show the ${known.length} input${known.length === 1 ? '' : 's'} that ${known.length === 1 ? 'is' : 'are'} measured, published or worked out` }),
      accRows(known, (f) => [WORD[f.status] || null]));
    fold.addEventListener('toggle', () => { state.knownOpen = fold.open; });
    $('accuracy').replaceChildren(el('div', { class: 'acc' },
      el('p', { class: 'lede acc-lede', text: `The plan is worked out from ${counts.total} input${counts.total === 1 ? '' : 's'}. Here is where each one comes from, and what is still missing.` }),
      el('div', { class: `acc-verdict ${v.state}`, role: 'status' }, el('div', { class: 'acc-badge', text: v.badge }),
        el('div', {}, el('strong', { text: v.line }), el('span', { text: v.text }))),
      bar, legend,
      cards.length ? el('div', { class: `acc-cols${cards.length === 1 ? ' one' : ''}` }, cards) : null,
      known.length ? fold : null,
      el('div', { class: 'acc-overrun' }, el('div', { class: 'acc-big', text: '+30–40%' }),
        el('div', {}, el('p', {}, el('strong', { text: 'Expect overruns.' }), ' Plans like this one usually run 30–40% over. The p90 time covers normal spread in the inputs, not an input that is wrong.'),
          el('p', { text: 'What agents record in a run is their own statement, made under your login: an audit trail, not proof.' })))));
  }

  // ---- the inputs panel ----
  function setInputsOpen(open) {
    state.inputsOpen = open;
    const aside = $('report-inputs'), btn = $('inputs-toggle');
    aside.parentNode.classList.toggle('inputs-closed', !open);
    aside.classList.toggle('closed', !open);
    $('inputs-body').hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    btn.querySelector('.inputs-toggle-label').textContent = open ? 'Hide inputs' : 'Show inputs';
    drawTrade();
  }
  $('inputs-toggle').addEventListener('click', () => setInputsOpen(!state.inputsOpen));
  const boxLabel = (p, keys) => (keys.length ? `${p} ${keys.join(' ')}` : p);
  function drawInputs() {
    const out = [];
    for (const [title, key, keys] of GROUPS) {
      const entries = keys.flatMap((k) => inputEntries(state.inputs, k));
      if (!entries.length) continue;
      const changed = entries.filter(([p]) => state.edited.has(p)).length;
      const bad = entries.some(([p]) => state.invalid.has(p));
      const det = el('details', { class: 'grp', 'data-group': key, open: bad || !state.closedGroups.has(key) || null },
        el('summary', {}, el('span', { class: 'grp-title', text: title }), el('span', { class: 'grp-meta', text: changed ? `${changed} changed` : `${entries.length} value${entries.length === 1 ? '' : 's'}` })),
        el('div', { class: 'grp-body' }, entries.map(([p, f]) => inputRow(p, f))));
      det.addEventListener('toggle', () => { if (det.open) state.closedGroups.delete(key); else state.closedGroups.add(key); });
      out.push(det);
    }
    $('inputs-list').replaceChildren(...out);
    $('inputs-count').textContent = state.edited.size ? `${state.edited.size} changed` : '';
    $('reset').disabled = state.edited.size === 0;
    const bad = [...state.invalid.keys()].filter((k) => k.includes('|')).length;
    const model = state.invalid.get('_model');
    $('inputs-state').replaceChildren(...(bad || model ? [el('div', { class: 'banner whatif' }, icon(ICON.info), el('div', {},
      el('strong', { text: model ? 'The plan could not run with these values' : `${bad} value${bad === 1 ? '' : 's'} not used` }),
      el('p', { text: model || 'Each says why. The plan on screen is the last one that ran; it changes again when every value is fixed.' })))] : []));
  }
  function inputRow(p, f) {
    const changed = state.edited.has(p);
    const row = el('div', { class: `inp${editable(f) ? '' : ' ro'}`, 'data-path': p },
      el('div', { class: 'inp-top' }, el('span', { class: 'inp-name', text: p.split('.').slice(1).join(' · ') || p }), chip(changed ? 'changed' : f.status)));
    if (!editable(f)) row.append(el('span', { class: 'ro-val' }, num(valueText(f))));
    else if (typeof f.value === 'number') row.append(el('div', { class: 'inp-fields' }, numBox(p, [], f.value)));
    else {
      const flat = [];
      const walk = (o, keys) => { for (const [k, x] of Object.entries(o)) { if (typeof x === 'number') flat.push([[...keys, k], x]); else walk(x, [...keys, k]); } };
      walk(f.value, []);
      row.append(el('div', { class: 'inp-fields' }, flat.map(([keys, x]) => el('label', {}, keys.join(' '), numBox(p, keys, x)))));
    }
    const err = state.invalid.get(p);
    if (err) row.append(el('span', { class: 'err', role: 'alert', text: err }));
    row.append(el('span', { class: 'src', text: f.source || '' }));
    return row;
  }
  function numBox(p, keys, val) {
    let orig = raw(fieldAt(DATA.inputs, p));
    for (const k of keys) orig = orig?.[k];
    const ik = `${p}|${keys.join('.')}`;
    const box = el('input', { type: 'text', inputmode: 'numeric', value: String(val), 'aria-label': boxLabel(p, keys), class: orig !== val ? 'changed' : null, 'aria-invalid': state.invalid.has(ik) ? 'true' : null });
    box.addEventListener('change', () => edit(p, keys, box.value));
    return box;
  }
  const focusBox = (label) => { for (const b of doc.querySelectorAll('.inp input')) if (b.getAttribute('aria-label') === label) { b.focus(); return; } };
  function edit(p, keys, text) {
    const ik = `${p}|${keys.join('.')}`;
    const why = invalidWhy(state.inputs, p, keys, text);
    if (why) { state.invalid.set(ik, why); state.invalid.set(p, why); drawInputs(); focusBox(boxLabel(p, keys)); return; }
    state.invalid.delete(ik); state.invalid.delete(p);
    setValue(state.inputs, p, keys, Number(String(text).trim().replace(/,/g, '')));
    if (JSON.stringify(fieldAt(state.inputs, p).value) === JSON.stringify(fieldAt(DATA.inputs, p).value)) state.edited.delete(p); else state.edited.add(p);
    rerun();
    focusBox(boxLabel(p, keys));
  }
  // Run the same plan() again on the edited inputs; the recorded plan when nothing is edited. A model refusal keeps
  // the last plan on screen and says why.
  function rerun() {
    state.invalid.delete('_model');
    try { state.plan = state.edited.size ? Model.plan(state.inputs) : DATA.plan; } catch (e) { state.invalid.set('_model', `The plan could not run with these values: ${e.message}`); }
    if (!byIdOf(state.plan, state.selected)) state.selected = defaultSelection(state.plan);
    drawAll();
  }
  $('reset').addEventListener('click', () => { state.inputs = clone(DATA.inputs); state.edited.clear(); state.invalid.clear(); rerun(); });
  function exportInputs() {
    const text = Model.stableStringify(state.inputs);
    const a = el('a', { href: win.URL.createObjectURL(new win.Blob([text], { type: 'application/json' })), download: `inputs-${DATA.goalId}${state.edited.size ? '-whatif' : ''}.json` });
    doc.body.append(a); a.click(); a.remove();
    return text;
  }
  $('export').addEventListener('click', exportInputs);

  // ---- footer ----
  function drawFoot() {
    $('foot').replaceChildren(
      el('span', { text: `yad auto plan · ${state.plan.formulaVersion}` }),
      el('span', { text: `inputs sha256 ${String(DATA.inputsSha).slice(0, 12)}…` }),
      el('span', { text: 'This page makes no network calls. It runs the same plan() as the CLI.' }),
      el('span', { text: 'Reopen: yad reports list, then yad reports open <n>' }));
  }

  // ---- the section bar marks the section in view ----
  const barLinks = [...$('topbar-links').children];
  const markLink = (link) => { for (const x of barLinks) { const on = x === link; x.classList.toggle('on', on); if (on) x.setAttribute('aria-current', 'location'); else x.removeAttribute('aria-current'); } };
  let pinned = null, pinTimer = 0;
  for (const x of barLinks) x.addEventListener('click', () => { pinned = x; markLink(x); win.clearTimeout(pinTimer); pinTimer = win.setTimeout(() => { pinned = null; }, 1200); });
  const atBottom = () => (win.innerHeight || 0) + (win.scrollY || 0) >= (doc.documentElement.scrollHeight || 0) - 4;
  win.addEventListener('scroll', () => { if (!pinned && atBottom()) markLink(barLinks[barLinks.length - 1]); }, { passive: true });
  if (barLinks.length && win.IntersectionObserver) {
    const io = new win.IntersectionObserver((es) => {
      if (pinned || atBottom()) return;
      for (const e of es) if (e.isIntersecting) markLink(barLinks.find((x) => x.getAttribute('href') === `#${e.target.id}`));
    }, { rootMargin: '-35% 0px -60% 0px' });
    for (const x of barLinks) { const sec = $(x.getAttribute('href').slice(1)); if (sec) io.observe(sec); }
  }
  let rt = 0;
  win.addEventListener('resize', () => { win.clearTimeout(rt); rt = win.setTimeout(drawTrade, 120); });

  // ---- select and draw ----
  function select(id) {
    const active = doc.activeElement;
    const fromDot = active?.getAttribute?.('role') === 'button' && active?.getAttribute?.('data-id');
    const fromCard = active?.getAttribute?.('role') === 'radio';
    state.selected = id; hideTip(); drawHand(); drawTrade(); drawCards(); drawMirror(); drawTimeline(); drawChoose();
    // The redraw replaces the control the person used: give focus back to its new copy.
    if (fromDot) for (const c of doc.querySelectorAll('circle')) if (c.getAttribute('data-id') === id) c.focus();
    if (fromCard) for (const c of doc.querySelectorAll('.sc')) if (c.getAttribute('aria-checked') === 'true') c.focus();
  }
  function drawAll() { drawHead(); drawBanners(); drawHand(); drawTrade(); drawCards(); drawMirror(); drawTimeline(); drawChoose(); drawAccuracy(); drawInputs(); drawFoot(); }
  drawAll();
  return { state, select, edit, openTrace, closeTrace, exportInputs, setInputsOpen, data: DATA };
}

// In the page: draw at once (the script is the last thing in the body). In Node nothing runs.
const pageDoc = globalThis.document;
if (pageDoc && pageDoc.getElementById && pageDoc.getElementById('autopilot-data')) start(pageDoc, globalThis.window);
