// EP-autopilot: `yad auto`, the hidden Autopilot command family (contract: API). Every action but `stop`
// checks the three-part lock first (cli/auto/lock.mjs) and refuses with YAD-AUTO-LOCKED while any part is off.
// The actions are built story by story; one not built yet says which story builds it.
//
// The YAD-AUTO-* codes live here, not in cli/errors.mjs CODES: that catalog feeds the docs/CLI.md table and
// `yad doctor`, and the track is hidden until it is made public (contract Notes).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { refuse, emitJSON, log, c, ok, info, warn, writeFileAtomic, removeFile, removeDir } from './lib.mjs';
import { lockState, partsOff, stopFilePath, stopState, stoppedLine } from './auto/lock.mjs';
import { calibrate, writeCalibration } from './auto/calibrate.mjs';
import { runPlan, runChoose, runStatus, CHOOSE_USAGE } from './auto/plan.mjs';

export const AUTO_CODES = Object.freeze({
  'YAD-AUTO-LOCKED': 'a yad auto command ran with a part of the Autopilot lock off',
  'YAD-AUTO-STOPPED': 'Autopilot is stopped on this clone (the stop file or the committed kill switch)',
  'YAD-AUTO-TOO-LARGE': 'the goal has more than 25 items',
  'YAD-AUTO-REPO': 'an item of the goal is in a repo that is not connected',
  'YAD-AUTO-SOURCE': 'the platform read of the goal failed',
  'YAD-AUTO-PREFLIGHT': 'a start condition of an Autopilot run is not met',
  'YAD-AUTO-NO-PLAN': 'the goal has no plan yet',
  'YAD-AUTO-NOT-BUILT': 'this yad auto action is not built yet',
  // EP-autopilot-run-S05 (R1): the codes `yad auto choose` refuses with.
  'YAD-AUTO-SCOPE': 'the --scope given does not fit the --track (missing, unknown, or given for classic)',
  'YAD-AUTO-CONFIRM': 'an item of the goal needs --confirm before it can be chosen',
  'YAD-AUTO-DECISION': 'the plan or its inputs cannot be chosen as they are (an old plan, unreadable inputs)',
  // EP-autopilot-run-contract (AD19): `yad auto plan` refuses a goal with nothing left to build (S05 T14 uses it).
  'YAD-AUTO-NOTHING-LEFT': 'every item of the goal is covered, and no ready epic it takes has a lane left to build',
});

export const AUTO_ACTIONS = Object.freeze(['plan', 'choose', 'status', 'calibrate', 'stop']);

// The story of EP-autopilot that builds each action (until it lands, the action says so).
const BUILT_BY = Object.freeze({ plan: 'S05', choose: 'S05', status: 'S05', calibrate: 'S04', stop: 'S07' });

// What turns each lock part on, for the hint.
const PART_HOW = Object.freeze({
  flag: '`"autopilot": true` in .sdlc/product.json',
  env: '`YAD_AUTOPILOT=1` in your shell',
  token: 'the file ~/.config/yadflow/autopilot-owner (you make it)',
});

// The help section, shown only with the lock on (bin/yad.mjs). `c` is the CLI's colour helper.
export const autoHelpText = (c) => `${c.bold('Autopilot')} ${c.dim('(hidden: shown because the lock is on in this Product)')}
  yad auto plan <goal> [--id <goal-id>] [--html] [--accept-override <ref>…]
                                       Plan a goal on both tracks: inputs, plan and report
  yad auto choose <goal-id> --track autopilot|classic [--scope build|full] [--scenario <id>] [--confirm <ref>…]
                                       Record your choice (yours to run, never an agent's)
  yad auto status <goal-id>            The plan, the choice, the lock and any run log
  yad auto calibrate                   Build the calibration from this project's history
  yad auto stop [--reason <text>]      Stop Autopilot on this clone (--clear: yours to run)`;

// A refusal with the contract's fields: the envelope's `error`, `code` and `hint`, plus `message` (the same
// text as `error`) and any extra keys.
function refuseAuto(code, message, hint, extra = {}, json = false) {
  return refuse(message, hint, { code, json, message, ...extra });
}

// EP-autopilot-S07: the YAD-AUTO-STOPPED refusal, for the acts that must not go on while stopped (`choose
// --track autopilot` in S05; the runner's acts later). `state` is stopState(root).
export function refuseStopped(state, json = false) {
  const hint = state.source === 'kill'
    ? 'the committed kill switch is on: `yad unkill` turns it off (the person\'s decision); classic can still be chosen'
    : 'only the person clears it: `yad auto stop --clear` (yours to run, never an agent\'s); classic can still be chosen';
  return refuseAuto('YAD-AUTO-STOPPED', stoppedLine(state).replace(/^! /, ''), hint,
    { stopped: true, source: state.source, reason: state.reason, date: state.date }, json);
}

// EP-autopilot-S07: `yad auto stop [--reason <text>]` writes this clone's stop file; `--clear` (the person's)
// removes it. The answer's `stopped` is the state after the act: still true after a clear while the committed
// kill switch is on.
function runStop(root, { reason = null, clear = false, today, json }) {
  const p = stopFilePath(root);
  if (!p) return refuse('yad auto stop: this folder is not in a git clone, so there is no place for the stop file', 'run it from the Product\'s clone (the stop file lives in its git common dir)', { code: null, json });
  if (clear) {
    let dir = false;
    try { dir = fs.lstatSync(p).isDirectory(); } catch { /* nothing there: nothing to remove */ }
    if (dir) removeDir(p, { within: path.dirname(p) });
    else removeFile(p, { within: path.dirname(p) });
  }
  else {
    const why = typeof reason === 'string' && reason.trim() ? reason.trim() : null;
    writeFileAtomic(p, `${JSON.stringify({ on: true, reason: why, date: today ?? new Date().toISOString().slice(0, 10) })}\n`, { within: path.dirname(p) });
  }
  const state = stopState(root, p);
  if (json) return emitJSON({ ok: true, stopped: state.stopped, path: p, source: state.source, reason: state.reason, date: state.date });
  log(state.stopped ? c.yellow(stoppedLine(state)) : c.green('Autopilot is no longer stopped on this clone.'));
  log(c.dim(`  stop file: ${p}${clear ? ' (removed)' : ''}`));
}

// `yad auto <action> …`. `arg` is the word after the action (the goal, or the goal id). `env`, `home`, `today`,
// `now`, `runner` and `propose` are injectable for tests; the CLI passes none of them.
export function runAuto(root, action, { json = false, env = process.env, home = os.homedir(), reason = null, clear = false, today,
  arg, extra = [], id, html = false, accept = [], track, scope, confirm = [], scenario, now, runner, propose } = {}) {
  const lock = lockState(root, env, home);
  // With the lock off nothing names the actions: an unknown action and a known one get the same refusal,
  // except a plain `stop`, which must work whatever the lock says (contract). `stop --clear` needs the lock (TC-02).
  if (!(action === 'stop' && !clear) && !lock.on) {
    const off = partsOff(lock);
    return refuseAuto('YAD-AUTO-LOCKED', `Autopilot is locked: ${off.join(', ')} off.`,
      `turn on ${off.map((p) => PART_HOW[p]).join('; ')} — the person's acts, never an agent's`,
      { lock: { flag: lock.flag, env: lock.env, token: lock.token } }, json);
  }
  if (!AUTO_ACTIONS.includes(action)) {
    return refuse(`yad auto: unknown action ${action ? `'${action}'` : '(none)'}`, `the actions: ${AUTO_ACTIONS.join(', ')}`, { code: null, json });
  }
  // A goal of several words that was not quoted (`phase:Phase one`) would be planned as its first word only.
  if (['plan', 'choose', 'status'].includes(action) && extra.length) {
    const what = action === 'plan' ? 'goal' : 'goal id';
    return refuse(`yad auto ${action}: one ${what} only — got more words after ${JSON.stringify(String(arg))}: ${extra.map((x) => JSON.stringify(String(x))).join(' ')}`,
      action === 'plan' ? `quote a goal that has spaces: yad auto plan '${[arg, ...extra].join(' ').replace(/'/g, "'\\''")}'` : (action === 'choose' ? `usage: ${CHOOSE_USAGE}` : `usage: yad auto ${action} <goal-id>`),
      { code: null, json });
  }
  if (action === 'stop') return runStop(root, { reason, clear, today, json });
  // While stopped (S07): choosing Autopilot is refused; plan, status, calibrate and choosing classic still answer,
  // with `stopped: true` (contract: "While stopped"), and say the stopped line in the terminal.
  const stop = stopState(root);
  const said = (r) => { if (stop.stopped && !json && process.exitCode !== 1) log(c.yellow(stoppedLine(stop))); return r; };
  if (action === 'calibrate') return said(runCalibrate(root, { json, env, home, stopped: stop.stopped }));
  const t = { ...(now === undefined ? {} : { now }), ...(runner ? { runner } : {}) };
  if (action === 'plan') return said(runPlan(root, arg, { id, html, accept, json, env, home, stopped: stop.stopped, ...t, ...(propose ? { propose } : {}) }));
  if (action === 'choose') {
    if (track === 'autopilot' && stop.stopped) return refuseStopped(stop, json);
    return said(runChoose(root, arg, { track, scope, confirm, scenario, json, env, stopped: stop.stopped, ...t }));
  }
  if (action === 'status') return said(runStatus(root, arg, { lock, stopped: stop.stopped, json }));
  const story = BUILT_BY[action];
  return refuseAuto('YAD-AUTO-NOT-BUILT', `yad auto ${action} is not built yet (EP-autopilot-${story})`, null, {}, json);
}

// `yad auto calibrate` (EP-autopilot-S04): the lock is on here, so the session logs are read too (D2).
function runCalibrate(root, { json, env, home, stopped = false }) {
  const r = calibrate(root, { sessions: true, env, home });
  const file = writeCalibration(root, r.calibration);
  const answer = { calibrationVersion: r.calibration.calibrationVersion, sources: r.sources, sessionLogs: r.sessionLogs, path: file, stopped };
  if (json) return emitJSON({ ok: true, ...answer, warnings: r.warnings });
  ok(`calibration v${answer.calibrationVersion} written to ${file} (aggregates only)`);
  for (const s of r.sources) info(`${s.name}: ${s.read ? `read, ${s.n}` : 'not read'}`);
  info(`session logs: ${r.sessionLogs}`);
  for (const w of r.warnings) warn(w);
  return answer;
}
