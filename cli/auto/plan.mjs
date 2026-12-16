// EP-autopilot-S05 — `yad auto plan`, `yad auto choose` (contract: API, the command table; architecture flows 1
// and 2, D6, D13). The lock has been checked by the caller (cli/auto.mjs).
//
// plan:   read the goal (S03) → the calibration and the plan limit (S04) → freeze the inputs → plan() (S02) →
//         write goal.json, inputs.json, plan.json and the link page through record.mjs. Every refusal comes before
//         the first write, so a refused goal leaves nothing behind.
// choose: the person's act (human-only): decision.json, with the sha256 of the plan it was made for.
import { refuse, emitJSON, log, c, warn, readJSON, readPlainFile, run, forTerminal } from '../lib.mjs';
import { productConfigPath } from '../manifest.mjs';
import { actorName } from '../platform.mjs';
import { plan as runModel, stableStringify, sha256, NA } from './model.mjs';
import { readGoal, intakeLine } from './intake.mjs';
import { buildInputs, readPlanLimits, checkProposals, unknownAccepts } from './inputs.mjs';
import { goalIdOk, recordDir, pagePath, writePlanRecord, writeDecision, readPlanRecord, readRunLog } from './record.mjs';
import { CHECK_IDS } from './stops.mjs';
import { CALIBRATION_FILE } from './calibrate.mjs';
import { saveReportPage } from './report.mjs';
import { stopState } from './lock.mjs';
import path from 'node:path';

export const TRACKS = Object.freeze(['autopilot', 'classic']);
const PICKS = Object.freeze(['fastest', 'cheapest', 'balanced']);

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
    `To choose a track (you run it): \`yad auto choose ${goalId} --track autopilot|classic\`.`,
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
    return refuse(`yad auto plan: "${forTerminal(id)}" is not a goal id`, 'a goal id is G- and lower-case words joined by -, at most 64 characters (G-engine-nine)', { code: null, json });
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
  const warnings = [];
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
  const by = (t) => result.scenarios.find((s) => s.id === result.tracks[t]?.balanced);
  const stories = result.breakdown.epics.reduce((n, e) => n + e.stories.length, 0);
  log(`${c.green('✓')} planned ${goalId}: ${read.items.length} items → ${result.breakdown.epics.length} epics, ${stories} stories`);
  log(`  Autopilot balanced ${by('autopilot') ? line(by('autopilot')) : NA}`);
  log(`  Classic ${by('classic') ? line(by('classic')) : NA}`);
  if (answer.report) log(`  report: ${answer.report}`);
  log(`  next: yad auto choose ${goalId} --track autopilot|classic (you run it)`);
  log(c.dim(`  record: ${recordDir(goalId)}/ and ${pagePath(goalId)} — commit them`));
  for (const w of warnings) warn(w);
  return answer;
}

// `yad auto choose <goal-id> --track autopilot|classic [--scenario <id>]` — the person's act.
// `stopped`: stopState(root) (S07), or undefined before it is asked. `now` and `runner` are for tests.
export function runChoose(root, goalId, { track, scenario, json = false, env = process.env, runner = run, now = Date.now(), stopped } = {}) {
  const usage = 'usage: yad auto choose <goal-id> --track autopilot|classic [--scenario <id>]';
  if (typeof goalId !== 'string' || !goalId) return refuse('yad auto choose: name the goal id', usage, { code: null, json });
  if (scenario === '' || scenario === true) return refuse('yad auto choose: --scenario needs an id', 'name one the plan names: its fastest, cheapest or balanced scenario (`yad auto status` shows the plan)', { code: null, json });
  if (!TRACKS.includes(track)) return refuse(`yad auto choose: --track must be autopilot or classic${track ? ` (got ${forTerminal(track)})` : ''}`, usage, { code: null, json });
  const rec = goalIdOk(goalId) ? readPlanRecord(root, goalId) : null;
  if (!rec) {
    return refuse(`${forTerminal(goalId)} has no plan yet`, `plan it first: yad auto plan <goal> --id ${goalIdOk(goalId) ? goalId : 'G-<name>'}`,
      { code: 'YAD-AUTO-NO-PLAN', json, message: `${forTerminal(goalId)} has no plan yet`, goalId: forTerminal(goalId) });
  }
  const picks = rec.plan.tracks?.[track] ?? {};
  const named = PICKS.map((k) => picks[k]).filter((x) => typeof x === 'string');
  const chosen = scenario ?? picks.balanced;
  if (!named.includes(chosen)) {
    const list = PICKS.filter((k) => typeof picks[k] === 'string').map((k) => `${k} ${picks[k]}`).join(', ');
    return refuse(`yad auto choose: ${scenario ? `${forTerminal(scenario)} is not a named scenario of the ${track} track` : `the ${track} track names no balanced scenario`}`,
      `choose one the plan names (D13): ${list || 'none'}`, { code: null, json });
  }
  const cfg = readJSON(productConfigPath(root), {}) ?? {};
  const decision = {
    goalId, track, scenario: chosen, planSha: rec.planSha,
    choseBy: actorName(root, cfg.platform, { runner, env }),
    date: new Date(now).toISOString().slice(0, 10),
  };
  const file = writeDecision(root, goalId, decision);
  const answer = { goalId, track, scenario: chosen, planSha: rec.planSha, decision: file, ...(stopped === undefined ? {} : { stopped }) };
  if (json) { emitJSON({ ok: true, ...answer }); return answer; }
  log(`${c.green('✓')} chose ${track} for ${goalId}: ${chosen} (plan ${rec.planSha.slice(0, 12)})`);
  log(c.dim(`  decision: ${file} — commit it with the plan`));
  return answer;
}

// `yad auto status <goal-id>` (read). `lock` is lockState(root) and `stopped` stopState(root).stopped, from the
// caller. `actuals` stays null: no run exists in this epic (the runner, in the next one, writes them). `checks`: the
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
    goalId, planSha: rec.planSha, decision: rec.decision, stopped: !!stopped,
    lock: { flag: !!lock?.flag, env: !!lock?.env, token: !!lock?.token }, actuals: null, checks,
  };
  const warnings = [];
  if (rec.decision && rec.decision.planSha !== rec.planSha) warnings.push(`the recorded choice was for another plan (${String(rec.decision.planSha).slice(0, 12)}): choose again`);
  if (json) { emitJSON({ ok: true, ...answer, warnings }); return answer; }
  log(`${c.bold(goalId)}  plan ${rec.planSha.slice(0, 12)}`);
  log(`  choice: ${rec.decision ? `${rec.decision.track} · ${rec.decision.scenario} (${rec.decision.choseBy ?? 'unknown'}, ${rec.decision.date})` : 'none yet'}`);
  log(`  stopped: ${answer.stopped ? 'yes' : 'no'} · lock: ${['flag', 'env', 'token'].map((k) => `${k} ${answer.lock[k] ? 'on' : 'off'}`).join(', ')}`);
  log(`  actuals: none yet · checks: ${checks.length ? checks.join(', ') : 'none fired'}`);
  for (const w of warnings) warn(w);
  return answer;
}
