// EP-autopilot-run-S08 (R10) — the terminal text of `yad auto run`, and its `--json` answer.
//
// The words are the Product's ui-design (EP-autopilot-run-budgets, sections 2 to 6 and 8), word for word for its
// examples. Each function gives plain lines; the marks are coloured through `paint`, which is `c` from cli/lib.mjs
// (no colour with NO_COLOR, or when the stream is not a terminal). Tests pass their own `paint`.
//
// Pure: it reads no file, no clock and no environment. Money is `usd` (cents, rounded half up from µ$) and a
// duration is `workTime` (`2 h 05 min`, `11 min`), both from the report page, so the run and the report read the
// same. Every free text that comes from a file (a reason, a trigger, a version, a path, a gate name) goes through
// forTerminal; the ids (goal, run, unit, stop) are checked by the caller's record code before they reach here.
import { c, forTerminal } from '../lib.mjs';
import { acts, usd, workTime } from './view/page.mjs';
import { CEILING_PERMILLE, HALTS_TO_STOP, ruleById } from './stops.mjs';

// The design's width, and the column where a choice's meaning starts (section 6).
export const WIDTH = 100;
export const CHOICE_COLUMN = 56;
// The dim line under the choices until S09 ships `resume` (Owner decision 20).
export const RESUME_LATER = '  (yad auto resume comes with the next Autopilot release)';

const plain = (s) => forTerminal(String(s ?? ''));
const stepOf = (unit) => String(unit ?? '').split('/')[2] ?? '';
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const times = (permille) => `${acts(permille)}×`;
const ASSISTANT_NAME = Object.freeze({ 'claude-code': 'Claude Code', codex: 'Codex' });

// ---- section 3: the start ------------------------------------------------------------------------------------
// `ceiling` is the run's ceiling ({costMicroUsd, timeMin}: the multiple times the scenario's cost and agent work),
// `multiplePermille` the multiple it was worked out with. `notReady`: epic ids, or {id, why}.
export function startLines({ runId, goalId, planSha, ceiling = {}, multiplePermille = CEILING_PERMILLE, merge = false, agents = 1, notReady = [] } = {}, { paint = c } = {}) {
  const lanes = `${count(agents, 'lane', 'lanes')} at a time`;
  const merges = merge ? 'merges: on (the runner merges task PRs)' : 'merges: off, you merge each PR';
  const lines = [
    `${paint.green('✓')} Autopilot run ${runId} started for ${goalId} · Build mode · ${lanes}`,
    `  plan ${String(planSha ?? '').slice(0, 12)} · ceiling ${usd(ceiling.costMicroUsd)} and ${workTime(ceiling.timeMin)} of agent work (${times(multiplePermille)} the plan) · ${merges}`,
  ];
  const waiting = (notReady || []).map((e) => (typeof e === 'string' ? plain(e) : `${plain(e?.id)}${e?.why ? ` (${plain(e.why)})` : ''}`));
  if (waiting.length) lines.push(`  not ready, waiting: ${waiting.join(', ')}`);
  lines.push('  stop it any time: yad auto stop');
  return lines;
}

// ---- section 4: unit progress --------------------------------------------------------------------------------
// The line when a unit starts. `limit`: the session's {costMicroUsd, timeMin}, or the checks run's {timeMin}.
// `assistantVersion`, when given, is shown after the role (the design shows it on the lane's first session).
// `pr` has no start line in the design: null.
// The line has no colour: `→` is yellow only as a hint (DESIGN.md).
export function unitStartLine({ unit, limit = {}, role = 'writer', assistant = 'claude-code', assistantVersion = null } = {}) {
  const step = stepOf(unit);
  if (step === 'pr') return null;
  if (step === 'checks') return `  → ${unit} · yad run checks · limit ${workTime(limit.timeMin)}`;
  const who = assistantVersion ? `${role} (${ASSISTANT_NAME[assistant] ?? plain(assistant)} ${plain(assistantVersion)})` : role;
  return `  → ${unit} · ${who} · limit ${usd(limit.costMicroUsd)}, ${workTime(limit.timeMin)}`;
}

// The words of a halted session's result (the `step` record's `result`).
const RESULT_WORDS = Object.freeze({ error: 'the session failed', 'max-turns': 'turn limit reached', 'max-budget': 'cost limit reached' });

// The line when a unit ends.
// - every step: `unit`, `halted`, `haltNo` (this lane's halts so far, this one included).
// - sessions (spec, tasks, implement): `result`, `elapsedMin`, `usage` {costMicroUsd, read} (when read is false,
//   costMicroUsd is the unit's full budget, as the step record holds it), `files` (0 is "no change"), `denied`,
//   `limitMin` (for a timeout), `why` (a halt's own words: `scope overrun: <paths>`, `no task after T01`).
// - checks: `result` (`timeout` with `limitMin`), `gates` (the names that failed), `elapsedMin`.
// - pr: `pr` (the number), `sha` (the head).
// Marks: ✓ done, ! halted (the run goes on), ✗ the session was stopped (the stop block follows).
export function unitEndLine(end = {}, { paint = c } = {}) {
  const { unit, result = 'ok', halted = false, haltNo = null, elapsedMin, usage = {}, files = null, denied = 0, limitMin = null, why = null, gates = [], pr, sha } = end;
  const step = stepOf(unit);
  const halt = `halted${Number.isSafeInteger(haltNo) ? ` (${haltNo} of ${HALTS_TO_STOP} in this lane)` : ''}`;
  const timedOut = `timed out${Number.isSafeInteger(limitMin) ? ` at ${workTime(limitMin)}` : ''}`;
  const line = (mark, parts) => `  ${mark} ${unit} · ${parts.join(' · ')}`;
  if (step === 'pr') return line(paint.green('✓'), [`PR #${pr} opened`, `head ${plain(sha).slice(0, 7)}`]);
  if (step === 'checks') {
    if (result === 'timeout') return line(paint.yellow('!'), [timedOut, halt]);
    if (halted) return line(paint.yellow('!'), [`${(gates || []).map(plain).join(', ') || 'a check'} failed`, halt]);
    return line(paint.green('✓'), [workTime(elapsedMin), 'checks passed']);
  }
  const parts = [workTime(elapsedMin), usage.read === false ? `cost unreadable, counted as ${usd(usage.costMicroUsd)} (the full budget)` : usd(usage.costMicroUsd)];
  if (Number.isSafeInteger(files)) parts.push(files === 0 ? 'no change' : count(files, 'file', 'files'));
  if (Number.isSafeInteger(denied) && denied > 0) parts.push(`${count(denied, 'tool call', 'tool calls')} refused`);
  const stopped = result === 'stopped' || result === 'rate-limited';
  if (halted) {
    const said = why ? plain(why) : result === 'timeout' ? timedOut : RESULT_WORDS[result] ?? null;
    if (said) parts.push(said);
    parts.push(halt);
  } else if (stopped) parts.push(result === 'stopped' ? 'stopped' : 'usage limit reached');
  return line(halted ? paint.yellow('!') : stopped ? paint.red('✗') : paint.green('✓'), parts);
}

// The dim line every five minutes of a long step.
export function progressLine({ unit, minutes } = {}, { paint = c } = {}) {
  return paint.dim(`  … ${unit} · ${workTime(minutes)} so far`);
}

// ---- section 5: a warning ------------------------------------------------------------------------------------
// W1: `measured`, `planned` and `ceiling` in µ$. W2: in agent minutes. W3: `measured` is the window's ‰ used.
export function warningLine({ rule, measured, planned, ceiling } = {}, { paint = c } = {}) {
  const r = ruleById(rule);
  const head = `  ${paint.yellow('!')} ${r ? `${r.id} ${r.name}` : 'a warning'}`;
  const goesOn = (at) => `the run goes on${at === null ? '' : `; it stops at ${at}`}`;
  const given = (v) => v !== undefined && v !== null;
  if (rule === 'W1') return `${head} · ${usd(measured)} of ${usd(planned)} planned · ${goesOn(given(ceiling) ? usd(ceiling) : null)}`;
  if (rule === 'W2') return `${head} · agent work ${workTime(measured)} of ${workTime(planned)} planned · ${goesOn(given(ceiling) ? workTime(ceiling) : null)}`;
  if (rule === 'W3') return `${head} · window ${Number.isSafeInteger(measured) ? `${Math.floor(measured / 10)}%` : 'not available'} used · ${goesOn(null)}`;
  return `${head} · ${goesOn(null)}`;
}

// ---- section 6: a stop ---------------------------------------------------------------------------------------
// The `what:` words the design fixes, and this story's for the reasons it does not name.
const REASON_WHAT = Object.freeze({
  'usage-unreadable': 'the plan has no usable budget for this unit; run yad auto plan again',
  'reviewer-unavailable': 'Codex did not answer (its limit, or no reply); code reviews wait for Codex',
  'log-unreadable': 'a line of the run log could not be read',
  'head-moved': 'the worktree HEAD moved during the session',
  'session-alive': 'an earlier session is still running',
});

// A choice: the command, then its meaning at CHOICE_COLUMN; a command too long for that puts the meaning on the
// next line, at the same column (section 6). A meaning that would then pass WIDTH starts further left, so the
// line ends at WIDTH (the S6 choice: the design writes it as one line of 128 columns).
export function choiceLines(command, meaning) {
  const lead = `    ${command}`;
  const len = [...meaning].length;
  if ([...lead].length + 2 <= CHOICE_COLUMN) return [`${lead}${' '.repeat(CHOICE_COLUMN - [...lead].length)}${meaning}`];
  return [lead, `${' '.repeat(Math.max(4, Math.min(CHOICE_COLUMN, WIDTH - len)))}${meaning}`];
}

function stopWhat({ rule, reason, trigger, fromPlan = false, measured = {}, ceiling = {} }) {
  if (rule === 'S6') {
    const m = /^(cost|time) at (.+)$/.exec(String(trigger ?? ''));
    if (m && m[1] === 'cost') return `${m[0]} · ${usd(measured.costMicroUsd)}, ceiling ${usd(ceiling.costMicroUsd)}`;
    if (m) return `${m[0]} · agent work ${workTime(measured.timeMin)}, ceiling ${workTime(ceiling.timeMin)}`;
  }
  if (rule === 'S11') return 'a firmer plan finishes at 2× the chosen plan';
  // The design's usage-unreadable words are for a budget the plan does not give (R6: the caller says `fromPlan`);
  // a usage read that failed (R27) keeps its own trigger.
  if (rule === 'S8' && ((reason === 'usage-unreadable' && fromPlan) || reason === 'reviewer-unavailable')) return REASON_WHAT[reason];
  if (trigger) return plain(trigger);
  return REASON_WHAT[reason] ?? ruleById(rule)?.name ?? 'a stop rule fired';
}

// `stopId` (`stop-<n>`), `rule`, `unit`, `runId`, `goalId`, `reason` and `trigger` (the stop record's), `held` (how
// many units a `--skip` of this unit holds), `costSoFar` (µ$) and `timeSoFar` (agent minutes). For S6, `measured`
// and `ceiling` ({costMicroUsd, timeMin}). `fromPlan`: an S8 `usage-unreadable` stop for a budget the plan lacks (R6). `resumeReady`: false until S09 ships `resume` (the dim line).
export function stopLines(stop = {}, { paint = c, resumeReady = false } = {}) {
  const { stopId, rule, unit, runId, goalId, held, costSoFar, timeSoFar } = stop;
  const r = ruleById(rule);
  const resume = `yad auto resume ${goalId}`;
  const first = rule === 'S6'
    ? choiceLines(`${resume} --ceiling-cost <µ$> --ceiling-time <min>`, 'set a new ceiling (agent work, in minutes) and go on')
    : choiceLines(resume, 'go on from this unit');
  const skipped = !Number.isSafeInteger(held) ? 'skip it'
    : held === 0 ? 'skip it; no unit needs it'
      : `skip it; ${count(held, 'unit that needs it is', 'units that need it are')} held`;
  const lines = [
    `${paint.red('✗')} Autopilot stopped (${stopId}): ${r ? `${r.id} ${r.name}` : 'a rule'}`,
    `  ${unit ? `unit: ${unit} · ` : ''}run ${runId}`,
    `  what: ${stopWhat(stop)}`,
    `  so far: ${usd(costSoFar)} · agent work ${workTime(timeSoFar)}`,
    '  your choices:',
    ...first,
    ...choiceLines(`${resume} --skip ${unit || '<unit-id>'}`, skipped),
    ...choiceLines(`${resume} --end`, 'end the run here'),
  ];
  if (!resumeReady) lines.push(paint.dim(RESUME_LATER));
  return lines;
}

// ---- section 8: the end of a run -----------------------------------------------------------------------------
const STATE_MARK = Object.freeze({ finished: 'green', ended: 'green', stopped: 'red' });

// The numbered next steps, one per `next` id of the contract, in the order given.
function nextStep(id, goalId) {
  if (id === 'resume') return `one of the choices above: yad auto resume ${goalId} (go on), --skip <unit-id> or --end`;
  if (id === 'review-prs') return 'review and merge the PRs above';
  if (id === 'checkpoint-push') return `${'yad checkpoint --push'.padEnd(33)}push the Build records`;
  if (id === 'records-pr') return `open a Product PR for autopilot/${goalId}/`;
  if (id === 'release') return 'release, when you are ready (always yours)';
  return null;
}

// `state` (finished | stopped | ended), `runId`, `goalId`, `units` {done, skipped, held}, `held` ([{unit, because}],
// the end record's), `costSoFar`, `timeSoFar`, `planned` ({costMicroUsd, timeMin}: 1× the plan), `prs` (numbers),
// `next` (the contract's ids). With `--merge`: `merged` (numbers) and `left` ([{pr, why}]).
export function endLines(end = {}, { paint = c } = {}) {
  const { state = 'finished', runId, goalId, units = {}, held = [], costSoFar, timeSoFar, planned = {}, prs = [], merged = null, left = [], next = [] } = end;
  const num = (n) => (Number.isSafeInteger(n) ? n : 0);
  const because = [...new Set((held || []).map((h) => plain(h?.because)).filter(Boolean))];
  const heldN = num(units.held);
  const needed = heldN > 0 && because.length ? ` (${heldN === 1 ? 'it' : 'they'} needed ${because.join(', ')})` : '';
  const prList = (list) => (list.length ? list.map((p) => `#${p}`).join(', ') : 'none');
  const prLine = Array.isArray(merged)
    ? `  merged by the runner: ${prList(merged)} · left for you: ${left.length ? left.map((l) => `#${l.pr}${l.why ? ` (${plain(l.why)})` : ''}`).join(', ') : 'none'}`
    : `  PRs to review and merge (yours): ${prList(prs)}`;
  const steps = next.map((id) => nextStep(id, goalId)).filter(Boolean).map((s, i) => `    ${i + 1}. ${s}`);
  return [
    `${paint[STATE_MARK[state] ?? 'green'](state === 'stopped' ? '✗' : '✓')} Autopilot run ${runId} ${state} for ${goalId}`,
    `  units: ${num(units.done)} done · ${num(units.skipped)} skipped · ${heldN} held${needed}`,
    `  cost ${usd(costSoFar)} of ${usd(planned.costMicroUsd)} planned · agent work ${workTime(timeSoFar)} of ${workTime(planned.timeMin)} planned`,
    prLine,
    '  your next steps:',
    ...steps,
  ];
}

// ---- section 2: the refusals `run` gives ---------------------------------------------------------------------
// → { code, message, hint }: plain words with no mark, for the caller's refuse (--json) or refusalLines.
const hhmm = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toISOString().slice(11, 16) : '??:??'; };
export function refusal(kind, facts = {}) {
  const g = facts.goalId;
  switch (kind) {
    case 'full': return { code: 'YAD-AUTO-SCOPE', message: 'Full Autopilot comes with the next epic; this run takes --scope build only', hint: null };
    case 'inside-run': return { code: 'YAD-AUTO-RUNNING', message: 'this command is refused inside an Autopilot run', hint: null };
    case 'running': return { code: 'YAD-AUTO-RUNNING', message: `a run is already going in this clone: ${plain(facts.runId)} (pid ${facts.pid}, started ${hhmm(facts.startedAt)} UTC)`, hint: null };
    // R46: until S09, a lock whose process is gone is the owner's to remove.
    case 'lock-left': return { code: 'YAD-AUTO-RUNNING', message: `a run lock is left in this clone: ${plain(facts.runId)} (pid ${facts.pid}, no longer running)`,
      hint: `once no session of that run is alive, remove ${plain(facts.path)} yourself` };
    case 'plan-changed': return { code: 'YAD-AUTO-DECISION', message: `the plan changed after you chose it (plan ${plain(facts.planSha).slice(0, 12)}, chosen ${plain(facts.chosenSha).slice(0, 12) || 'none'})`,
      hint: `yad auto plan ${g}, then choose again` };
    case 'inputs-changed': return { code: 'YAD-AUTO-DECISION', message: `the inputs of ${g} do not match its plan (inputsSha)`, hint: `yad auto plan <goal> --id ${g}, then choose again` };
    default: return null;
  }
}
export function refusalLines(r, { paint = c } = {}) {
  if (!r) return [];
  return [paint.red(`✗ ${r.message}`), ...(r.hint ? [paint.yellow(`  → ${r.hint}`)] : [])];
}

// ---- the --json answer ---------------------------------------------------------------------------------------
// The contract's `run` fields, in its order. `notReady` is the epic ids; `stop` is null unless the run stopped.
export function runAnswer(state = {}) {
  const u = state.units ?? {};
  const whole = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
  return {
    goalId: state.goalId ?? null,
    runId: state.runId ?? null,
    state: state.state ?? null,
    units: { total: whole(u.total), done: whole(u.done), skipped: whole(u.skipped), held: whole(u.held) },
    notReady: (state.notReady ?? []).map((e) => (typeof e === 'string' ? e : e?.id)).filter((id) => typeof id === 'string'),
    stop: state.state === 'stopped' ? state.stop ?? null : null,
    costSoFar: state.costSoFar ?? null,
    timeSoFar: state.timeSoFar ?? null,
    next: [...(state.next ?? [])],
  };
}
