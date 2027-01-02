// EP-autopilot-S08 — notices, and the acts that fire a rule (contract: Events, "Notices"; architecture flow 3).
// A notice goes to the terminal, to the goal's run log (a `notice` record per channel) and, on macOS only, to a
// desktop notification through `osascript`.
//
// What a notice holds: only ids (the goal, the run, the stop), the rule's id and its name from the table, whole
// numbers, and the command that shows the goal. Never the trigger, code, diff text or issue text: the notice is
// built from those parts alone, so nothing else can reach it.
//
// While Autopilot is stopped (S07's stop file or the committed kill switch), nothing is sent, except the notice of a
// stop record itself.
//
// The desktop runner has NO real default: with none given, no desktop notice is sent. Only the hook, in a run,
// passes the real one (`desktopRunner`), so no test can send a real notification by forgetting to inject it.
import os from 'node:os';
import { forTerminal, run } from '../lib.mjs';
import { autopilotStopped } from './lock.mjs';
import { appendRunLog, goalIdOk, nextStopId, readPlanRecord, readRunLogFull, runIdOk, STOP_REASONS, TRIGGER_MAX, withRunLogLock } from './record.mjs';
import { readSamples } from './limits.mjs';
import { ruleById, runTotals, unitIdOk, usageRules } from './stops.mjs';

export const NOTICE_TITLE = 'yadflow Autopilot';
const NA = 'not available';
const isInt = (v) => Number.isSafeInteger(v) && v >= 0;

// µ$ as dollars with two decimals, in whole-number arithmetic.
export const dollars = (micro) => (isInt(micro) ? `$${Math.floor(micro / 1_000_000)}.${String(Math.floor((micro % 1_000_000) / 10_000)).padStart(2, '0')}` : NA);
const minutes = (m) => (isInt(m) ? `${m} min` : NA);
const share = (p) => (isInt(p) ? `${Math.floor(p / 10)}%` : NA);

// The ref of the end notice (EP-autopilot-run-S08, R44): sent when a run finishes, with no `notice` record.
export const END_REF = 'end';
const count = (n) => (isInt(n) ? String(n) : NA);

// The notice's one line. `ref` is a stop id (`stop-<n>`), a warning's rule id, or END_REF; `rule` a rule id of the
// table. The end notice (ui-design section 9) takes `numbers.done` and `numbers.held`: the `end` record's
// `units.done` and `units.held`, whole-number counts (not the `held` list of {unit, because}).
export function noticeText({ goalId, ref, rule, run: runId, numbers: given } = {}) {
  const numbers = given ?? {};
  const r = ruleById(rule);
  const goal = goalIdOk(goalId) ? goalId : 'the goal';
  const parts = [];
  if (ref === END_REF) {
    parts.push('Autopilot run finished', `goal ${goal}`);
    if (runIdOk(runId)) parts.push(`run ${runId}`);
    parts.push(`${count(numbers.done)} done, ${count(numbers.held)} held`);
    parts.push(goalIdOk(goalId) ? `yad auto status ${goalId}` : 'yad auto status <goal-id>');
    return parts.join(' · ');
  }
  if (/^stop-[1-9][0-9]*$/.test(ref)) parts.push(`Autopilot stopped (${ref}): ${r ? `${r.id} ${r.name}` : 'a rule'}`);
  else parts.push(`Autopilot warning: ${r ? `${r.id} ${r.name}` : 'a rule'}`);
  parts.push(`goal ${goal}`);
  if (runIdOk(runId)) parts.push(`run ${runId}`);
  if (rule === 'W3') parts.push(`window ${share(numbers.measured)} used`);
  else if (rule === 'W2') parts.push(`time ${minutes(numbers.measured)} of ${minutes(numbers.planned)} planned`);
  else if (rule === 'W1') parts.push(`cost ${dollars(numbers.measured)} of ${dollars(numbers.planned)} planned`);
  else parts.push(`cost ${dollars(numbers.costSoFar)}, time ${minutes(numbers.timeSoFar)} so far`);
  parts.push(goalIdOk(goalId) ? `yad auto status ${goalId}` : 'yad auto status <goal-id>');
  return parts.join(' · ');
}

// The real desktop runner: osascript with the text as an argument (never inside the script), so no quoting can
// break out of it. Passed only by the hook. It is ended after DESKTOP_TIMEOUT_MS, which reads as not sent.
export const DESKTOP_TIMEOUT_MS = 10_000;
export const desktopRunner = (text) => run('osascript', ['-e', 'on run argv', '-e', `display notification (item 1 of argv) with title "${NOTICE_TITLE}"`, '-e', 'end run', text], { timeout: DESKTOP_TIMEOUT_MS });

// The last step before a notice's text reaches the terminal or the desktop: the terminal-safe filter.
export const sendableText = (text) => forTerminal(text);

// Send one notice. → { sent: [channels], held, text }.
// The end notice (ref END_REF) goes to the terminal and the desktop only: the `end` record is its log line, so no
// `notice` record is written for it (R44). Like a warning, it is held while Autopilot is stopped.
// The text passes through forTerminal before it reaches the terminal or the desktop.
// `stopped`: true/false, or undefined to read it (autopilotStopped). `desktop(text)`: the desktop runner, none by
// default. `out(line)`: the terminal, stderr by default. `platform`: process.platform by default.
// A terminal that cannot be written (EPIPE) is not recorded as sent; the log and the desktop still are.
export function notify(root, goalId, ref, { rule, run: runId, numbers, stopped, desktop = null, out, platform = process.platform, now = Date.now() } = {}) {
  const isStop = /^stop-[1-9][0-9]*$/.test(String(ref));
  const isEnd = ref === END_REF;
  const halted = stopped === undefined ? autopilotStopped(root) : stopped === true;
  if (halted && !isStop) return { sent: [], held: true, text: null };
  const text = sendableText(noticeText({ goalId, ref, rule, run: runId, numbers: numbers ?? {} }));
  const sent = [];
  const record = (channel) => { if (!isEnd) appendRunLog(root, goalId, { type: 'notice', channel, ref }, { now }); sent.push(channel); };
  let wrote = true;
  try { (out ?? ((line) => process.stderr.write(`${line}\n`)))(text); } catch { wrote = false; }
  if (wrote) record('terminal');
  if (!isEnd) record('log');
  if (platform === 'darwin' && typeof desktop === 'function') {
    let r;
    try { r = desktop(text); } catch { r = null; }
    if (r && r.ok !== false) record('desktop');
  }
  return { sent, held: false, text };
}

// A stop fires: its record goes to the run log, with the run's totals so far, and its notice is sent.
// `budgetOf(unit)` (EP-autopilot-run-S01, R7) is passed to runTotals. When the log or the totals hold anything that
// cannot be read, the totals are written as "not available", never as a sum that is too low. → { record, notice }.
// `unit` (a unit id) and `reason` (a word of STOP_REASONS) are written when given (EP-autopilot-run-S08, R43). One
// that is not valid is left out rather than passed on: the record check would refuse it, and the stop would be lost.
export function fireStop(root, goalId, { rule, trigger, run: runId, step, unit, reason, budgetOf, now = Date.now(), ...send } = {}) {
  // The id and the append under one lock, so two stops at once never share an id or lose a line.
  const record = withRunLogLock(root, goalId, () => {
    const log = readRunLogFull(root, goalId);
    const totals = runTotals(log.records, { budgetOf });
    const known = log.unreadable.length === 0 && totals.unreadable.length === 0;
    return appendRunLog(root, goalId, {
      type: 'stop', id: nextStopId(log.records), rule, trigger,
      ...(runIdOk(runId) ? { run: runId } : {}), ...(typeof step === 'string' && step ? { step } : {}),
      ...(unitIdOk(unit) ? { unit } : {}), ...(STOP_REASONS.includes(reason) ? { reason } : {}),
      costSoFar: known ? totals.costMicroUsd : NA, timeSoFar: known ? totals.timeMin : NA,
    }, { now, locked: true });
  });
  const notice = notify(root, goalId, record.id, { ...send, rule, run: runId, now, numbers: { costSoFar: record.costSoFar, timeSoFar: record.timeSoFar } });
  return { record, notice };
}

// The chosen scenario of a goal's plan, or null.
function chosenScenario(rec) {
  const want = rec?.decision?.scenario;
  const list = Array.isArray(rec?.plan?.scenarios) ? rec.plan.scenarios : [];
  return typeof want === 'string' ? list.find((s) => s && s.id === want) ?? null : null;
}

// The newest sampler reading of each window, in ‰. A reading that is not a finite number >= 0 is passed over, so
// it cannot hide an older one.
function windowsNow(readings = []) {
  const ok = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const last = (k) => { for (let i = readings.length - 1; i >= 0; i--) if (ok(readings[i]?.[k])) return Math.round(readings[i][k] * 10); return null; };
  return { fiveHourPermille: last('fiveHourPct'), weekPermille: last('weekPct') };
}

// A list in a trigger: the first LIST_MAX entries, then `…`, so the trigger stays under the record's cut.
const LIST_MAX = 10;
const listed = (xs) => (xs.length > LIST_MAX ? `${xs.slice(0, LIST_MAX).join(', ')}, …` : xs.join(', '));
// The records after the last `resume` (all of them when there is none): what "already fired" counts (R8).
function sinceResume(records) {
  let k = -1;
  records.forEach((r, i) => { if (r?.type === 'resume') k = i; });
  return records.slice(k + 1);
}
// The newest `resume` record's ceiling with a whole-number cost and time, or null (R8). One that cannot be read
// is passed over, so the 2× of the plan stays: the stricter limit.
function resumeCeiling(records) {
  for (let i = records.length - 1; i >= 0; i--) {
    const c = records[i]?.type === 'resume' ? records[i].ceiling : null;
    if (c && isInt(c.costMicroUsd) && isInt(c.timeMin)) return { costMicroUsd: c.costMicroUsd, timeMin: c.timeMin };
  }
  return null;
}

// The usage check after a step (the runner calls it in the next epic): the run's totals from the run log, the plan
// from the chosen scenario, and the newest sampler reading. EP-autopilot-run-S01: it fails closed.
// - No plan, or no chosen scenario, is an S8 stop (R6). A goal id that is not one writes nothing (it has no log).
// - A run log line, or a unit's usage, that cannot be read is an S8 stop (R7); the other rules still run on what
//   could be read.
// - "Already fired" counts the warnings and stops after the last `resume` (R8); an S8 counts only with the same
//   trigger, so a new reason still stops. The newest readable `resume` ceiling is S6's limit (R2).
// → { fired: [ids written], skipped: [ids already fired], stopped, reason? }. `stopped` is true when a stop fired
// now or already had (R7b). `readings`: the sampler readings (default: this machine's file under `home`).
// `budgetOf(unit)`: each unit's budget, for runTotals. `unit`: the unit whose step was just recorded; every stop this
// writes carries it (EP-autopilot-run-S08, R27), and its own S8 stops their reason word: `log-unreadable` for
// unreadable run log lines, `usage-unreadable` for no plan, no chosen scenario or usage that cannot be read. The
// answer's `reason` stays the plain text it was.
export function checkUsage(root, goalId, { readings, home = os.homedir(), run: runId, unit, budgetOf, now = Date.now(), stopped, desktop, out, platform } = {}) {
  // Only the notice's own senders are passed on: a caller's rule, trigger, reason or step never reaches a stop.
  const send = Object.fromEntries(Object.entries({ stopped, desktop, out, platform }).filter(([, v]) => v !== undefined));
  if (!goalIdOk(goalId)) return { fired: [], skipped: [], stopped: true, reason: 'bad goal id' };
  const log = readRunLogFull(root, goalId);
  const records = log.records;
  const recent = sinceResume(records);
  const fired = [];
  const skipped = [];
  const answer = (extra = {}) => ({ fired, skipped, stopped: [...fired, ...skipped].some((id) => ruleById(id)?.effect === 'stop'), ...extra });
  const s8 = (trigger, reason) => {
    const kept = trigger.slice(0, TRIGGER_MAX);
    if (recent.some((r) => r?.type === 'stop' && r.rule === 'S8' && r.trigger === kept)) { skipped.push('S8'); return; }
    fireStop(root, goalId, { ...send, rule: 'S8', trigger, reason, run: runId, unit, budgetOf, now });
    fired.push('S8');
  };
  // There is a log, but it cannot be read: nothing can be counted. No stop is written either: with no records to
  // read, an S8 already written cannot be seen, so each call would write it again. The answer alone says stopped.
  if (log.unreadable.includes('file')) return { fired, skipped, stopped: true, reason: 'the run log cannot be read' };
  if (log.unreadable.length) s8(`the run log has unreadable lines: ${listed(log.unreadable)}`, 'log-unreadable');
  const rec = readPlanRecord(root, goalId);
  const scenario = chosenScenario(rec);
  if (!scenario) {
    const reason = rec ? 'no scenario chosen' : 'no plan';
    s8(reason, 'usage-unreadable');
    return answer({ reason });
  }
  const totals = runTotals(records, { budgetOf });
  if (totals.unreadable.length) s8(`usage cannot be read: ${listed(totals.unreadable)}`, 'usage-unreadable');
  const win = windowsNow(readings ?? readSamples(home).readings);
  // EP-autopilot-run-budgets (R17, AD24): the time side measures the agent's minutes against the work time, not the
  // finish time (`timeMin`, which holds the waits). A work time that is not a whole number cannot be read, so W2
  // fires on it, and so does S6 until a `resume` record sets the owner's ceiling: from then S6 measures against that
  // ceiling only. The cost side is the total cost, as before. S11 (forecastRule) still compares finish times.
  const planned = { costMicroUsd: scenario.costMicroUsd?.total, timeMin: scenario.workTimeMin };
  const hits = usageRules({ measured: { costMicroUsd: totals.costMicroUsd, timeMin: totals.timeMin, ...win }, planned, halts: totals.halts, ceiling: resumeCeiling(records) });
  for (const h of hits) {
    const type = h.effect === 'stop' ? 'stop' : 'warning';
    if (recent.some((r) => r?.type === type && r.rule === h.id)) { skipped.push(h.id); continue; }
    if (type === 'stop') {
      fireStop(root, goalId, { ...send, rule: h.id, trigger: h.trigger, run: runId, unit, budgetOf, now });
    } else {
      const winKey = (win.fiveHourPermille ?? -1) >= (win.weekPermille ?? -1) ? 'fiveHourPermille' : 'weekPermille';
      const plannedShare = scenario.limitShare?.[winKey];
      const [measured, plan] = h.id === 'W1' ? [totals.costMicroUsd, planned.costMicroUsd] : h.id === 'W2' ? [totals.timeMin, planned.timeMin]
        : [win[winKey], isInt(plannedShare) ? plannedShare : NA];
      appendRunLog(root, goalId, { type: 'warning', rule: h.id, measured: isInt(measured) ? measured : NA, planned: isInt(plan) ? plan : NA }, { now });
      notify(root, goalId, h.id, { ...send, rule: h.id, run: runId, now, numbers: { measured, planned: plan } });
    }
    fired.push(h.id);
  }
  return answer();
}
