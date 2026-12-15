// EP-autopilot-S01: the three-part lock on the hidden Autopilot track (contract: API, "The lock").
// Every `yad auto` command but `stop` needs all three parts on:
//   flag  — `"autopilot": true` in the Product settings (.sdlc/product.json, or hub.json where only that exists);
//   env   — `YAD_AUTOPILOT=1` in the person's shell;
//   token — the file ~/.config/yadflow/autopilot-owner, which only the person makes.
// The token's place has NO override (architecture D9): no variable, flag or setting can point the check at a
// folder an agent controls. `home` is a parameter for tests only; the CLI passes os.homedir().
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { productConfigPath } from '../manifest.mjs';
import { readJSON, readPlainFile, run } from '../lib.mjs';
import { killSwitchOn, loadAutomation } from '../epic-state.mjs';

// The token's path under a home folder, as the contract names it.
export const TOKEN_PARTS = Object.freeze(['.config', 'yadflow', 'autopilot-owner']);
export const tokenPath = (home = os.homedir()) => path.join(home, ...TOKEN_PARTS);

// The lock parts in the order every message names them.
export const LOCK_PARTS = Object.freeze(['flag', 'env', 'token']);

// True only for a plain file: a folder, a link (it could point anywhere) or nothing reads as off.
function plainFile(p) {
  try { return fs.lstatSync(p).isFile(); } catch { return false; }
}

// Each part of the lock, and whether all three are on. A settings file that is missing, does not parse or is
// not an object reads as flag off; only the literal `true` turns it on.
export function lockState(root, env = process.env, home = os.homedir()) {
  const settings = root ? readJSON(productConfigPath(root), null) : null;
  const flag = !!settings && typeof settings === 'object' && !Array.isArray(settings) && settings.autopilot === true;
  const envOn = env?.YAD_AUTOPILOT === '1';
  const token = plainFile(tokenPath(home));
  return { flag, env: envOn, token, on: flag && envOn && token };
}

// The parts that are off, in LOCK_PARTS order.
export const partsOff = (state) => LOCK_PARTS.filter((p) => !state[p]);

// True inside an Autopilot run: the lock on and the run marker set, both read from the caller's OWN environment
// (contract: "The run marker"; architecture D3). The guard applies the run-only rules (`yad unkill`) on this.
export const inRun = (root, env = process.env, home = os.homedir()) =>
  typeof env?.YAD_AUTOPILOT_RUN === 'string' && env.YAD_AUTOPILOT_RUN !== '' && lockState(root, env, home).on;

// EP-autopilot-S07: the stop switch (contract: `yad auto stop`, "While stopped"; architecture flow 3, D1, D9).
// The stop file is per project clone: `<git common dir>/yad-autopilot-stop`, the folder that holds
// yad-activity.jsonl, so every worktree of the clone sees it at once and other clones do not. Its place has NO
// override (D9): git is asked with the variables that would point it at another repo removed. Classic code never
// reads it (`killSwitchOn` is unchanged); only Autopilot's own commands call the readers below.
export const STOP_FILE = 'yad-autopilot-stop';
const GIT_PLACE_VARS = ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_CEILING_DIRECTORIES', 'GIT_DISCOVERY_ACROSS_FILESYSTEM'];
function gitEnv() {
  const env = { ...process.env };
  for (const k of GIT_PLACE_VARS) delete env[k];
  return env;
}

// The stop file's absolute path for the clone `root` is in, or null when it is in no git repo.
export function stopFilePath(root) {
  if (!root) return null;
  const r = run('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { env: gitEnv() });
  return r.ok && r.stdout && path.isAbsolute(r.stdout) ? path.join(r.stdout, STOP_FILE) : null;
}

const UNREADABLE = 'the stop file could not be read';
const strOr = (v) => (typeof v === 'string' && v.trim() ? v : null);
// The stop file's record: null when there is none or it says `on: false`; else { reason, date }. Anything there
// that is not a plain file holding a JSON object with a boolean `on` reads as ON: of the two ways to be wrong
// about a safety switch, stopped is the one nobody gets hurt by (the rule `killSwitchOn` follows).
function readStopFile(p) {
  let st;
  try { st = fs.lstatSync(p); } catch { return null; }
  if (!st.isFile()) return { reason: UNREADABLE, date: null };
  let o;
  try { o = JSON.parse(readPlainFile(p, { within: path.dirname(p) })); } catch { return { reason: UNREADABLE, date: null }; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.on !== 'boolean') return { reason: UNREADABLE, date: null };
  return o.on ? { reason: strOr(o.reason), date: strOr(o.date) } : null;
}

// Whether Autopilot is stopped here, and by what: this clone's stop file first, then the committed kill switch
// (.sdlc/automation.json, read as classic reads it). → { stopped, source: 'file'|'kill'|null, reason, date, path }.
// `knownPath`: the stop file's path when the caller already has it from stopFilePath(root), to spare a second git call.
export function stopState(root, knownPath) {
  const p = knownPath === undefined ? stopFilePath(root) : knownPath;
  const file = p ? readStopFile(p) : null;
  if (file) return { stopped: true, source: 'file', reason: file.reason, date: file.date, path: p };
  const automation = root ? loadAutomation(root) : null;
  if (killSwitchOn(automation)) {
    const kill = automation.kill?.on === true ? automation.kill : null;
    return { stopped: true, source: 'kill', reason: strOr(kill?.reason) ?? (automation.error ? `.sdlc/automation.json ${automation.error}` : null), date: strOr(kill?.date), path: p };
  }
  return { stopped: false, source: null, reason: null, date: null, path: p };
}

// The one check every Autopilot act makes before it acts (choose, notices, and the runner's push, PR and merge).
export const autopilotStopped = (root) => stopState(root).stopped;

// The terminal line while stopped (ui-design, the terminal table), or null when not stopped.
export function stoppedLine(state) {
  if (!state?.stopped) return null;
  const why = `${state.source === 'kill' ? 'the committed kill switch: ' : ''}${state.reason ?? 'no reason given'}${state.date ? `, ${state.date}` : ''}`;
  return `! Autopilot is stopped on this clone (${why}). Classic can still be chosen.`;
}
