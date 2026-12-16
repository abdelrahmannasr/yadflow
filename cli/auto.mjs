// EP-autopilot: `yad auto`, the hidden Autopilot command family (contract: API). Every action but `stop`
// checks the three-part lock first (cli/auto/lock.mjs) and refuses with YAD-AUTO-LOCKED while any part is off.
// The actions are built story by story; one not built yet says which story builds it.
//
// The YAD-AUTO-* codes live here, not in cli/errors.mjs CODES: that catalog feeds the docs/CLI.md table and
// `yad doctor`, and the track is hidden until it is made public (contract Notes).
import os from 'node:os';
import { refuse, emitJSON, ok, info, warn } from './lib.mjs';
import { lockState, partsOff } from './auto/lock.mjs';
import { calibrate, writeCalibration } from './auto/calibrate.mjs';

export const AUTO_CODES = Object.freeze({
  'YAD-AUTO-LOCKED': 'a yad auto command ran with a part of the Autopilot lock off',
  'YAD-AUTO-STOPPED': 'Autopilot is stopped on this clone (the stop file or the committed kill switch)',
  'YAD-AUTO-TOO-LARGE': 'the goal has more than 25 items',
  'YAD-AUTO-REPO': 'an item of the goal is in a repo that is not connected',
  'YAD-AUTO-SOURCE': 'the platform read of the goal failed',
  'YAD-AUTO-PREFLIGHT': 'a start condition of an Autopilot run is not met',
  'YAD-AUTO-NO-PLAN': 'the goal has no plan yet',
  'YAD-AUTO-NOT-BUILT': 'this yad auto action is not built yet',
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
  yad auto choose <goal-id> --track autopilot|classic [--scenario <id>]
                                       Record your choice (yours to run, never an agent's)
  yad auto status <goal-id>            The plan, the choice, the lock and any run log
  yad auto calibrate                   Build the calibration from this project's history
  yad auto stop [--reason <text>]      Stop Autopilot on this clone (--clear: yours to run)`;

// A refusal with the contract's fields: the envelope's `error`, `code` and `hint`, plus `message` (the same
// text as `error`) and any extra keys.
function refuseAuto(code, message, hint, extra = {}, json = false) {
  return refuse(message, hint, { code, json, message, ...extra });
}

// `yad auto <action> …`. `env` and `home` are injectable for tests; the CLI passes neither.
export function runAuto(root, action, { json = false, env = process.env, home = os.homedir() } = {}) {
  const lock = lockState(root, env, home);
  // With the lock off nothing names the actions: an unknown action and a known one get the same refusal,
  // except `stop`, which must work whatever the lock says (contract).
  if (action !== 'stop' && !lock.on) {
    const off = partsOff(lock);
    return refuseAuto('YAD-AUTO-LOCKED', `Autopilot is locked: ${off.join(', ')} off.`,
      `turn on ${off.map((p) => PART_HOW[p]).join('; ')} — the person's acts, never an agent's`,
      { lock: { flag: lock.flag, env: lock.env, token: lock.token } }, json);
  }
  if (!AUTO_ACTIONS.includes(action)) {
    return refuse(`yad auto: unknown action ${action ? `'${action}'` : '(none)'}`, `the actions: ${AUTO_ACTIONS.join(', ')}`, { code: null, json });
  }
  if (action === 'calibrate') return runCalibrate(root, { json, env, home });
  const story = BUILT_BY[action];
  return refuseAuto('YAD-AUTO-NOT-BUILT', `yad auto ${action} is not built yet (EP-autopilot-${story})`, null, {}, json);
}

// `yad auto calibrate` (EP-autopilot-S04): the lock is on here, so the session logs are read too (D2).
function runCalibrate(root, { json, env, home }) {
  const r = calibrate(root, { sessions: true, env, home });
  const file = writeCalibration(root, r.calibration);
  const answer = { calibrationVersion: r.calibration.calibrationVersion, sources: r.sources, sessionLogs: r.sessionLogs, path: file };
  if (json) return emitJSON({ ok: true, ...answer, warnings: r.warnings });
  ok(`calibration v${answer.calibrationVersion} written to ${file} (aggregates only)`);
  for (const s of r.sources) info(`${s.name}: ${s.read ? `read, ${s.n}` : 'not read'}`);
  info(`session logs: ${r.sessionLogs}`);
  for (const w of r.warnings) warn(w);
  return answer;
}
