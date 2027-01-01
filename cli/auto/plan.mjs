// EP-autopilot-S05 — `yad auto plan`, `yad auto choose` (contract: API, the command table; architecture flows 1
// and 2, D6, D13). The lock has been checked by the caller (cli/auto.mjs).
//
// plan:   read the goal (S03) → the calibration and the plan limit (S04) → freeze the inputs → plan() (S02) →
//         write goal.json, inputs.json, plan.json and the link page through record.mjs. Every refusal comes before
//         the first write, so a refused goal leaves nothing behind.
// choose: the person's act (human-only): decision.json, with the sha256 of the plan it was made for.
import { refuse, emitJSON, log, c, warn, readJSON, readPlainFile, readPlainText, run, forTerminal, shQuote } from '../lib.mjs';
import { productConfigPath } from '../manifest.mjs';
import { actorName } from '../platform.mjs';
import { plan as runModel, stableStringify, sha256, NA, FORMULA_VERSION } from './model.mjs';
import { readGoal, intakeLine, itemAuthors } from './intake.mjs';
import { buildInputs, readPlanLimits, checkProposals, unknownAccepts } from './inputs.mjs';
import { goalIdOk, recordDir, pagePath, writePlanRecord, writeDecision, readPlanRecord, readRunLog, RECORD_FILES } from './record.mjs';
import { CHECK_IDS } from './stops.mjs';
import { CALIBRATION_FILE } from './calibrate.mjs';
import { saveReportPage } from './report.mjs';
import { stopState } from './lock.mjs';
import path from 'node:path';

export const TRACKS = Object.freeze(['autopilot', 'classic']);
export const SCOPES = Object.freeze(['build', 'full']);
const PICKS = Object.freeze(['fastest', 'cheapest', 'balanced']);
export const CHOOSE_USAGE = 'yad auto choose <goal-id> --track autopilot|classic [--scope build|full] [--scenario <id>] [--confirm <ref>…]';

// A track of a plan by its key (v2's autopilot-build, autopilot-full and classic), or null. A plan of another
// model version is refused before any track is read (EP-autopilot-run-S05 R7), so only v2's keys are known here.
function trackOf(plan, key) {
  const tracks = plan?.tracks;
  if (!tracks || typeof tracks !== 'object' || !Object.hasOwn(tracks, key)) return null;
  const t = tracks[key];
  return t && typeof t === 'object' ? t : null;
}
// The run track of a choice: autopilot-<scope> for --track autopilot, classic for --track classic.
const runTrackOf = (track, scope) => (track === 'autopilot' ? `autopilot-${scope}` : 'classic');

// A ref the --confirm hint can print bare: a repo label, `#` and a number, or an epic: goal's story ref. Every other
// ref is quoted for the shell (a Product ref `#12` would start a comment; a tampered inputs.json could hold anything).
const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._-]*(#[1-9][0-9]*|(@[A-Za-z0-9][A-Za-z0-9._-]*)?)$/;
export const shellRef = (ref) => (SAFE_REF.test(ref) ? ref : shQuote(ref));
// The step for a goal id that is not one (`yad auto plan --id`, and the run's `decision` row).
const GOAL_ID_STEP = 'a goal id is G- and lower-case words joined by -, at most 64 characters (G-engine-nine)';

// ---- formatting (the report page's rules, in whole numbers) -------------------------------------------------
const group = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export function span(min) {
  if (!Number.isSafeInteger(min)) return NA;
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}
export function usd(micro) {
  if (!Number.isSafeInteger(micro)) return NA;
  const cents = Math.floor((micro + 5000) / 10000);
  return `$${group(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
}
// Per mille as a count with at most one decimal (4,600‰ → 4.6; 23,000‰ → 23).
export function acts(permille) {
  if (!Number.isSafeInteger(permille)) return NA;
  const tenths = Math.floor((permille + 50) / 100);
  return `${group(Math.floor(tenths / 10))}${tenths % 10 ? `.${tenths % 10}` : ''}`;
}
const line = (s) => `${span(s.timeMin)} · ${usd(s.costMicroUsd?.total)} · ${acts(s.ownerActionsPermille)} of your actions`;

// ---- the goal id ------------------------------------------------------------------------------------------
// `--id`, else `G-`, a slug of the goal, and ALWAYS the first 8 hex digits of the goal's sha256. The slug keeps only
// a-z and 0-9, so two goals that differ only in what it drops (`phase:المرحلة الأولى` and `phase:المرحلة الثانية`,
// `v1.0` and `v1-0`) would otherwise share an id; the hash keeps them apart. At most 64 characters.
export function goalIdFor(source) {
  const slug = String(source).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'goal';
  return `${`G-${slug}`.slice(0, 55).replace(/-+$/, '')}-${sha256(String(source)).slice(0, 8)}`;
}

// The link page (D6): the goal, the plan's sha256 and the command that opens the report again. No date, so
// planning the same goal again gives the same page.
function linkPage({ goalId, source, items, unclear, planSha, inputsSha }) {
  const shown = forTerminal(source).replace(/`/g, "'");
  const quoted = `'${String(source).replace(/'/g, "'\\''")}'`;
  return [
    `# Autopilot plan — ${goalId}`,
    '',
    `- Goal: \`${shown}\``,
    `- Items: ${items}${unclear.length ? ` (unclear: ${unclear.join(', ')})` : ''}`,
    `- Plan sha256: \`${planSha}\``,
    `- Inputs sha256: \`${inputsSha}\``,
    `- Record: \`${recordDir(goalId)}/\` (goal.json, inputs.json, plan.json; decision.json once chosen)`,
    '',
    'The report is kept outside the repo, on the machine that made it. To open it again:',
    '',
    '```',
    `yad auto plan ${quoted} --id ${goalId} --html`,
    '```',
    '',
    `To choose (you run it): \`yad auto choose ${goalId} --track autopilot --scope build|full\`, or \`--track classic\`.`,
    '',
  ].join('\n');
}

function readCalibration(root) {
  let text = null;
  try { text = readPlainFile(path.join(root, ...CALIBRATION_FILE.split('/')), { within: root }); } catch { /* not a plain file */ }
  if (text === null) return { calibration: null, why: `no ${CALIBRATION_FILE} yet (run \`yad auto calibrate\`, then commit it), so every calibrated input is "not available"` };
  try {
    const o = JSON.parse(text);
    if (o && typeof o === 'object' && !Array.isArray(o)) return { calibration: o, why: null };
  } catch { /* below */ }
  return { calibration: null, why: `${CALIBRATION_FILE} could not be read as JSON, so every calibrated input is "not available"` };
}

// A refusal of intake: its fields in JSON, its design line in the terminal.
function refuseIntake(r, json) {
  const { code, message, hint } = r;
  const fields = { ...r };
  for (const k of ['ok', 'code', 'message', 'hint']) delete fields[k];
  if (json) return refuse(message, hint, { code, json, message, ...fields });
  process.exitCode = 1;
  log(c.red(intakeLine(r)));
  if (hint) log(c.yellow(`  → ${hint}`));
  return undefined;
}

// `yad auto plan <goal> [--id <goal-id>] [--html] [--accept-override <ref>…]`.
// `propose(items)` → the planner's overrides (open point 1: none in the CLI). `runner`, `env`, `home`, `now`
// and `io` are for tests.
export function runPlan(root, goal, { id, html = false, accept = [], json = false, env = process.env, home, runner = run, now = Date.now(), propose = () => [], io, stopped } = {}) {
  if (typeof goal !== 'string' || !goal.trim()) {
    return refuse('yad auto plan: name the goal', 'usage: yad auto plan <goal> [--id <goal-id>] [--html] [--accept-override <ref>…]', { code: null, json });
  }
  if (id !== undefined && id !== null && !goalIdOk(id)) {
    return refuse(`yad auto plan: "${forTerminal(id)}" is not a goal id`, GOAL_ID_STEP, { code: null, json });
  }
  const read = readGoal(root, goal, { env, runner });
  if (!read.ok) return refuseIntake(read, json);
  const goalId = id ?? goalIdFor(read.source);
  // A goal id names one goal: planning another goal under it would overwrite that goal's record, and leave its
  // choice pointing at a plan it was never made for.
  const held = readPlanRecord(root, goalId)?.goal?.source;
  if (typeof held === 'string' && held !== read.source) {
    return refuse(`yad auto plan: ${goalId} is the record of another goal (${forTerminal(held)})`,
      `plan this goal under its own id: --id G-<name>${id ? '' : ' (or remove the old record if it is no longer wanted)'}`, { code: null, json });
  }
  const proposals = checkProposals(propose(read.items), read.items);
  const unknown = unknownAccepts(proposals, accept);
  if (unknown.length) {
    return refuse(`yad auto plan: no proposed override for ${unknown.join(', ')}`,
      proposals.length ? `the proposed overrides: ${[...new Set(proposals.map((p) => p.ref))].join(', ')}` : 'this goal has no proposed override', { code: null, json });
  }
  // The goal's own warning first: its issue links could not be read, so Build guesses every item's stories (T12).
  const warnings = typeof read.note === 'string' && read.note ? [forTerminal(read.note)] : [];
  const { calibration, why } = readCalibration(root);
  if (why) warnings.push(why);
  const limits = readPlanLimits({ ...(home ? { home } : {}), now, ...(io ? { io } : {}) });
  const inputs = buildInputs({ goal: read, calibration, limits, proposals, accept });
  const inputsText = stableStringify(inputs);
  const result = runModel(inputs);
  const planText = stableStringify(result);
  const inputsSha = sha256(inputsText);
  const planSha = sha256(planText);
  const before = readPlanRecord(root, goalId);
  if (before?.decision && before.decision.planSha !== planSha) warnings.push(`the choice recorded for ${goalId} was for another plan (${String(before.decision.planSha).slice(0, 12)}): choose again for this one`);
  const goalRecord = { goalId, source: read.source, refs: read.items.map(({ ref, repo, type, priority, unclear }) => ({ ref, repo, type, priority, unclear })), readAt: new Date(now).toISOString() };
  writePlanRecord(root, goalId, { goal: goalRecord, inputsText, planText, page: linkPage({ goalId, source: read.source, items: read.items.length, unclear: read.unclear, planSha, inputsSha }) });
  // EP-autopilot-S06: the offline report, from the record just written, saved in the local reports folder. A save
  // that fails is a warning: the record is written all the same.
  let report = null;
  if (html) {
    const saved = saveReportPage(root, { goalId, source: read.source, items: read.items.length, inputs: JSON.parse(inputsText), plan: JSON.parse(planText), planSha, inputsSha, decision: before?.decision ?? null },
      { stop: stopState(root), env, at: new Date(now) });
    if (saved.problem) warnings.push(`the HTML report was not saved: ${saved.problem}`);
    else { report = saved.file; warnings.push(...saved.warnings); }
  }
  const answer = {
    goalId, source: read.source, items: read.items.length, unclear: read.unclear,
    overrides: inputs.overrides, inputsSha, planSha,
    formulaVersion: result.formulaVersion, calibrationVersion: result.calibrationVersion,
    scenarios: result.scenarios, tracks: result.tracks, report, record: recordDir(goalId),
    ...(stopped === undefined ? {} : { stopped }),
  };
  if (json) { emitJSON({ ok: true, ...answer, warnings }); return answer; }
  const by = (t) => result.scenarios.find((s) => s.id === trackOf(result, t)?.balanced);
  const stories = result.breakdown.epics.reduce((n, e) => n + e.stories.length, 0);
  log(`${c.green('✓')} planned ${goalId}: ${read.items.length} items → ${result.breakdown.epics.length} epics, ${stories} stories`);
  // The three tracks (R14), each by its balanced scenario. Build from guessed stories says so (R11, TC-31).
  const build = by('autopilot-build');
  log(`  Build Autopilot balanced ${build ? line(build) : NA}${build?.estimate === true ? ' · estimate: uses guessed stories' : ''}`);
  log(`  Full Autopilot balanced ${by('autopilot-full') ? line(by('autopilot-full')) : NA}`);
  log(`  Classic ${by('classic') ? line(by('classic')) : NA}`);
  if (answer.report) log(`  report: ${answer.report}`);
  log(`  next: yad auto choose ${goalId} --track autopilot --scope build|full, or --track classic (you run it)`);
  log(c.dim(`  record: ${recordDir(goalId)}/ and ${pagePath(goalId)} — commit them`));
  for (const w of warnings) warn(w);
  return answer;
}

// A refusal whose terminal line starts with ✗ (the ui-design lines); its JSON `error` and `message` carry no ✗.
function refuseLine(code, message, hint, extra, json) {
  if (json) return refuse(message, hint, { code, json, message, ...extra });
  process.exitCode = 1;
  log(c.red(`✗ ${message}`));
  if (hint) log(c.yellow(`  → ${hint}`));
  return undefined;
}

// The goal's items as `plan` froze them in inputs.json (`goal.source`, `goal.items`), or null when they cannot be
// read: no inputs.json, or no list of items that each have a ref (Owner decision 24). An empty list is not usable.
function goalOfInputs(inputs) {
  const g = inputs?.goal;
  if (!g || typeof g !== 'object' || !Array.isArray(g.items) || !g.items.length) return null;
  if (!g.items.every((i) => i && typeof i === 'object' && typeof i.ref === 'string' && i.ref)) return null;
  return { source: g.source, items: g.items };
}

// A goal's inputs.json, read once: `{ inputs, sha }`, where `inputs` is the parsed object (null when the file cannot
// be read as a plain file, or is not a JSON object) and `sha` the sha256 of the same text (null when unread).
// `choose` takes the goal's items (step 3a) and the hash it checks (step 4) from this one read, so the items that
// issue trust reads (steps 7 and 8) are the bytes that matched the plan's inputsSha: a file swapped between two
// reads cannot pass.
function readInputsOnce(root, goalId) {
  const text = readPlainText(path.join(root, ...recordDir(goalId).split('/'), RECORD_FILES.inputs), { within: root });
  if (typeof text !== 'string') return { inputs: null, sha: null };
  let inputs = null;
  try { const o = JSON.parse(text); inputs = o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch { /* not JSON: unreadable */ }
  return { inputs, sha: sha256(text) };
}

// EP-autopilot-run-S06 (R6) — the checks `yad auto choose` and the run's `decision` row share, so the two can never
// disagree. Each answers facts, not text: each caller words its own refusal.
// planFault: the plan was made by another model version, or its inputsSha is not `inputsSha`, the sha256 of
// inputs.json as it is on disk (null when unread). → null, `{ fault: 'version', version }` or `{ fault: 'inputs' }`.
function planFault(plan, inputsSha) {
  if (plan.formulaVersion !== FORMULA_VERSION) return { fault: 'version', version: plan.formulaVersion };
  if (typeof plan.inputsSha !== 'string' || inputsSha !== plan.inputsSha) return { fault: 'inputs' };
  return null;
}
// scenarioFault: `chosen` is one the run track names; its time, cost and work time are whole numbers; and its
// budgets can be read. → null, `{ fault: 'not-named', picks }` or `{ fault: 'numbers', missing }` (the field names,
// in the order shown). EP-autopilot-run-budgets-S01 (R12): on both tracks (Reading 10).
function scenarioFault(plan, runTrack, chosen) {
  const picks = trackOf(plan, runTrack) ?? {};
  const named = PICKS.map((k) => picks[k]).filter((x) => typeof x === 'string');
  if (!named.includes(chosen)) return { fault: 'not-named', picks };
  const s = (Array.isArray(plan.scenarios) ? plan.scenarios : []).find((x) => x?.id === chosen);
  const missing = [['timeMin', s?.timeMin], ['costMicroUsd.total', s?.costMicroUsd?.total], ['workTimeMin', s?.workTimeMin]]
    .filter(([, v]) => !whole(v)).map(([k]) => k);
  if (!budgetsOk(s?.budgets, s?.costMicroUsd?.total, s?.workTimeMin)) missing.push('budgets');
  return missing.length ? { fault: 'numbers', missing } : null;
}
const whole = (v) => Number.isSafeInteger(v) && v >= 0;
const plainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
// R12: a plain, non-empty object whose every own entry is a plain object with own whole-number `costMicroUsd` and
// `timeMin` (other keys of an entry are not read), the costs summing to `cost` and the times to `workTime`. A sum is
// checked only against a target that is a whole number: a target that is not is named on its own, so one field
// "not available" is named alone.
function budgetsOk(budgets, cost, workTime) {
  if (!plainObject(budgets)) return false;
  const entries = Object.values(budgets);
  if (!entries.length) return false;
  let c = 0, t = 0;
  for (const e of entries) {
    if (!plainObject(e) || !Object.hasOwn(e, 'costMicroUsd') || !Object.hasOwn(e, 'timeMin') || !whole(e.costMicroUsd) || !whole(e.timeMin)) return false;
    c += e.costMicroUsd;
    t += e.timeMin;
  }
  return whole(c) && whole(t) && (!whole(cost) || c === cost) && (!whole(workTime) || t === workTime);
}
// "a is", "a and b are", "a, b and c are" (R12 can name four fields).
const notAvailable = (missing) => `${missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}` : missing[0]} ${missing.length > 1 ? 'are' : 'is'} "not available"`;
const CALIBRATE_STEP = 'run `yad auto calibrate` and commit it, then plan the goal again';

// EP-autopilot-run-S06 (R6, Owner decision 19) — a recorded choice, checked again before a run: `{ ok: true, scope,
// scenario, planSha, inputsSha }` or `{ ok: false, message, steps }`. The checks run in R6's order; the first failure is the
// answer. A goal id that is not one reads nothing. Every value from a file goes through forTerminal.
// The ok answer carries `inputsSha`, the sha256 of the inputs.json bytes read here, so the preflight can carry it.
export function decisionState(root, goalId) {
  if (!goalIdOk(goalId)) {
    return { ok: false, message: `"${forTerminal(String(goalId))}" is not a goal id`, steps: [GOAL_ID_STEP] };
  }
  const no = (message, ...steps) => ({ ok: false, message, steps });
  const choose = `\`yad auto choose ${goalId} --track autopilot --scope build\``;
  const again = `\`yad auto plan <goal> --id ${goalId}\`, then choose again`;
  // 1. A plan record and a decision.json that is a JSON object.
  const rec = readPlanRecord(root, goalId);
  const d = rec?.decision;
  if (!d) return no(`no choice is recorded for ${goalId}`, choose);
  // 2. The track.
  if (d.track !== 'autopilot') return no(`${goalId} was chosen for ${typeof d.track === 'string' && d.track ? forTerminal(d.track) : 'no track'}, not Autopilot`, choose);
  // 3. The mode (AD13): an older choice has none. `full` passes here; the run refuses it (S08).
  if (!SCOPES.includes(d.scope)) return no(`the choice for ${goalId} has no mode (an older choice)`, again);
  // 4 and 5. The model version and inputsSha, as choose checks them.
  const inputsSha = readInputsOnce(root, goalId).sha;
  const plan = planFault(rec.plan, inputsSha);
  if (plan?.fault === 'version') {
    return no(`the plan of ${goalId} was made by an older planner (${typeof plan.version === 'string' ? forTerminal(plan.version) : 'no formula version'})`, again);
  }
  if (plan?.fault === 'inputs') return no(`the inputs of ${goalId} do not match its plan (inputsSha)`, again);
  // 6. The plan the choice was made for.
  if (d.planSha !== rec.planSha) {
    const chosen = typeof d.planSha === 'string' && d.planSha ? forTerminal(d.planSha.slice(0, 12)) : 'none';
    return no(`the plan changed after you chose it (plan ${rec.planSha.slice(0, 12)}, chosen ${chosen})`, again);
  }
  // 7. The scenario, named on its track, with whole numbers. A choice with no scenario is never read as balanced.
  const runTrack = runTrackOf('autopilot', d.scope);
  const again7 = `\`yad auto choose ${goalId} --track autopilot --scope ${d.scope}\``;
  if (typeof d.scenario !== 'string' || !d.scenario) return no(`the choice for ${goalId} names no scenario`, again7);
  const shown = forTerminal(d.scenario);
  const s = scenarioFault(rec.plan, runTrack, d.scenario);
  if (s?.fault === 'not-named') return no(`${shown} cannot be run: it is not a named scenario of the ${runTrack} track`, again7);
  if (s?.fault === 'numbers') return no(`${shown} cannot be run: its ${notAvailable(s.missing)}`, CALIBRATE_STEP);
  return { ok: true, scope: d.scope, scenario: d.scenario, planSha: rec.planSha, inputsSha };
}

// `yad auto choose <goal-id> --track autopilot|classic [--scope build|full] [--scenario <id>] [--confirm <ref>…]` —
// the person's act. The checks run in R6's order, and every refusal comes before the write.
// `scope`: undefined when --scope was not given (an empty value is given). `confirm`: the --confirm refs.
// `stopped`: stopState(root) (S07), or undefined before it is asked. `now` and `runner` are for tests.
export function runChoose(root, goalId, { track, scope, confirm = [], scenario, json = false, env = process.env, runner = run, now = Date.now(), stopped } = {}) {
  const usage = `usage: ${CHOOSE_USAGE}`;
  // 1. The goal id, --scenario with no value, and --track.
  if (typeof goalId !== 'string' || !goalId) return refuse('yad auto choose: name the goal id', usage, { code: null, json });
  if (scenario === '' || scenario === true) return refuse('yad auto choose: --scenario needs an id', 'name one the plan names: its fastest, cheapest or balanced scenario (`yad auto status` shows the plan)', { code: null, json });
  if (!TRACKS.includes(track)) return refuse(`yad auto choose: --track must be autopilot or classic${track ? ` (got ${forTerminal(track)})` : ''}`, usage, { code: null, json });
  // 2. The mode (R1): named for autopilot, never guessed; classic has none.
  const modes = '--scope build (you shape, agents build) or --scope full (agents do both)';
  if (track === 'classic' && scope !== undefined) return refuseLine('YAD-AUTO-SCOPE', '--scope is for --track autopilot; classic has no mode', usage, { scope: typeof scope === 'string' ? forTerminal(scope) : null }, json);
  if (track === 'autopilot' && scope === undefined) return refuseLine('YAD-AUTO-SCOPE', `say which mode: ${modes}`, null, { scope: null }, json);
  if (track === 'autopilot' && !SCOPES.includes(scope)) {
    const got = typeof scope === 'string' && scope ? forTerminal(scope) : null;
    return refuseLine('YAD-AUTO-SCOPE', `--scope must be build or full (${got === null ? 'got an empty value' : `got ${got}`})`, modes, { scope: got }, json);
  }
  // 3. No plan.
  const rec = goalIdOk(goalId) ? readPlanRecord(root, goalId) : null;
  if (!rec) {
    return refuse(`${forTerminal(goalId)} has no plan yet`, `plan it first: yad auto plan <goal> --id ${goalIdOk(goalId) ? goalId : 'G-<name>'}`,
      { code: 'YAD-AUTO-NO-PLAN', json, message: `${forTerminal(goalId)} has no plan yet`, goalId: forTerminal(goalId) });
  }
  // 3a. The goal's items, read from inputs.json, for both tracks (Owner decision 24).
  const read = readInputsOnce(root, goalId);
  const goal = goalOfInputs(read.inputs);
  const again = `yad auto plan <goal> --id ${goalId}, then choose again`;
  if (!goal) return refuseLine('YAD-AUTO-DECISION', `the inputs of ${goalId} could not be read`, again, { goalId }, json);
  // 4. An old plan (R7): made by another model version, or an inputs.json whose sha256 (of the file as it is on
  // disk, as planSha is) is not the plan's inputsSha. Nothing is migrated.
  // The check is shared with decisionState (planFault).
  const old = planFault(rec.plan, read.sha);
  if (old?.fault === 'version') {
    const version = old.version;
    const shown = typeof version === 'string' ? forTerminal(version) : 'no formula version';
    return refuseLine('YAD-AUTO-DECISION', `the plan of ${goalId} was made by an older planner (${shown})`, again, { goalId, formulaVersion: typeof version === 'string' ? shown : null }, json);
  }
  if (old?.fault === 'inputs') {
    return refuseLine('YAD-AUTO-DECISION', `the inputs of ${goalId} do not match its plan (inputsSha)`, again, { goalId }, json);
  }
  // 5. The scenario, named on the run track; 6. whole numbers (R8), on both tracks. Shared with decisionState
  // (scenarioFault).
  const runTrack = runTrackOf(track, scope);
  const chosen = scenario ?? (trackOf(rec.plan, runTrack) ?? {}).balanced;
  const fault = scenarioFault(rec.plan, runTrack, chosen);
  if (fault?.fault === 'not-named') {
    const { picks } = fault;
    const list = PICKS.filter((k) => typeof picks[k] === 'string').map((k) => `${k} ${picks[k]}`).join(', ');
    return refuse(`yad auto choose: ${scenario ? `${forTerminal(scenario)} is not a named scenario of the ${runTrack} track` : `the ${runTrack} track names no balanced scenario`}`,
      `choose one the plan names (D13): ${list || 'none'}`, { code: null, json });
  }
  if (fault?.fault === 'numbers') {
    const { missing } = fault;
    return refuseLine('YAD-AUTO-NO-PLAN', `${forTerminal(chosen)} cannot be chosen: its ${notAvailable(missing)}`,
      CALIBRATE_STEP, { goalId, scenario: forTerminal(chosen), fields: missing }, json);
  }
  // 7. Each --confirm names an item of the goal. From here on only the items' own refs are used.
  const given = (Array.isArray(confirm) ? confirm : confirm == null ? [] : [confirm]).map((x) => (typeof x === 'string' ? x : String(x)));
  const refs = goal.items.map((i) => i.ref);
  const strays = [...new Set(given.filter((x) => !refs.includes(x)))];
  if (strays.length) {
    // An empty --confirm= is named as such, as an empty --scope= is.
    const named = strays.map((x) => (x === '' ? '(an empty value)' : forTerminal(x))).join(', ');
    const message = `yad auto choose: --confirm ${named} ${strays.length > 1 ? 'are not items' : 'is not an item'} of ${goalId}`;
    return refuse(message, `the goal's items: ${refs.map(forTerminal).join(', ')}`, { code: null, json, message, notInGoal: strays.map(forTerminal) });
  }
  const confirmedSet = new Set(given);
  const confirmed = refs.filter((r, k) => confirmedSet.has(r) && refs.indexOf(r) === k);
  // 8. Issue trust (R4), for autopilot only. A confirmed item is not read; rows match the items by position.
  if (track === 'autopilot') {
    const rows = itemAuthors(root, goal, { env, runner, skip: confirmed });
    const unconfirmed = refs.filter((r, k) => !confirmedSet.has(r) && rows[k]?.mine !== true);
    if (unconfirmed.length) {
      const n = unconfirmed.length;
      return refuseLine('YAD-AUTO-CONFIRM', `${n} ${n === 1 ? 'item was' : 'items were'} not written by you: ${unconfirmed.map(forTerminal).join(', ')}`,
        `read them, then add ${unconfirmed.map((r) => `--confirm ${forTerminal(shellRef(r))}`).join(' ')}`, { goalId, unconfirmed }, json);
    }
  }
  // 9. The decision.
  const cfg = readJSON(productConfigPath(root), {}) ?? {};
  const decision = {
    goalId, track, ...(track === 'autopilot' ? { scope } : {}), scenario: chosen, planSha: rec.planSha, confirmed,
    choseBy: actorName(root, cfg.platform, { runner, env }),
    date: new Date(now).toISOString().slice(0, 10),
  };
  const file = writeDecision(root, goalId, decision);
  const answer = { goalId, track, scope: track === 'autopilot' ? scope : null, scenario: chosen, planSha: rec.planSha, confirmed, decision: file, ...(stopped === undefined ? {} : { stopped }) };
  if (json) { emitJSON({ ok: true, ...answer }); return answer; }
  log(`${c.green('✓')} chose ${track === 'autopilot' ? `autopilot · ${scope}` : track} for ${goalId}: ${chosen} (plan ${rec.planSha.slice(0, 12)})`);
  log(c.dim(`  decision: ${file} — commit it with the plan`));
  return answer;
}

// `yad auto status <goal-id>` (read). `lock` is lockState(root) and `stopped` stopState(root).stopped, from the
// caller. `actuals` and `run` stay null: no run exists yet (S09 fills `run`). `scope` is the decision's, or null. `checks`: the
// W/S rule ids of the run log's warning and stop records, sorted, each once.
export function runStatus(root, goalId, { lock, stopped = false, json = false } = {}) {
  if (typeof goalId !== 'string' || !goalId) return refuse('yad auto status: name the goal id', 'usage: yad auto status <goal-id>', { code: null, json });
  const rec = goalIdOk(goalId) ? readPlanRecord(root, goalId) : null;
  if (!rec) {
    return refuse(`${forTerminal(goalId)} has no plan yet`, `plan it first: yad auto plan <goal> --id ${goalIdOk(goalId) ? goalId : 'G-<name>'}`,
      { code: 'YAD-AUTO-NO-PLAN', json, message: `${forTerminal(goalId)} has no plan yet`, goalId: forTerminal(goalId) });
  }
  // The W and S ids come from the rule table (S08), the one place they are written.
  const checks = [...new Set(readRunLog(root, goalId).filter((r) => (r.type === 'warning' || r.type === 'stop') && CHECK_IDS.includes(r.rule)).map((r) => r.rule))].sort();
  const answer = {
    goalId, planSha: rec.planSha, decision: rec.decision, scope: SCOPES.includes(rec.decision?.scope) ? rec.decision.scope : null, stopped: !!stopped,
    lock: { flag: !!lock?.flag, env: !!lock?.env, token: !!lock?.token }, actuals: null, checks, run: null,
  };
  const warnings = [];
  if (rec.decision && rec.decision.planSha !== rec.planSha) warnings.push(`the recorded choice was for another plan (${String(rec.decision.planSha).slice(0, 12)}): choose again`);
  if (json) { emitJSON({ ok: true, ...answer, warnings }); return answer; }
  log(`${c.bold(goalId)}  plan ${rec.planSha.slice(0, 12)}`);
  const d = rec.decision;
  log(`  choice: ${d ? `${forTerminal(String(d.track))}${answer.scope ? ` · ${answer.scope}` : ''} · ${forTerminal(String(d.scenario))} (${forTerminal(String(d.choseBy ?? 'unknown'))}, ${forTerminal(String(d.date))})` : 'none yet'}`);
  log(`  stopped: ${answer.stopped ? 'yes' : 'no'} · lock: ${['flag', 'env', 'token'].map((k) => `${k} ${answer.lock[k] ? 'on' : 'off'}`).join(', ')}`);
  log(`  actuals: none yet · checks: ${checks.length ? checks.join(', ') : 'none fired'}`);
  for (const w of warnings) warn(w);
  return answer;
}
