// EP-autopilot-S01: the three-part lock on the hidden Autopilot track (contract: API, "The lock").
// Every `yad auto` command but `stop` needs all three parts on:
//   flag  — `"autopilot": true` in the Product settings (.sdlc/product.json, or hub.json where only that exists);
//   env   — `YAD_AUTOPILOT=1` in the person's shell;
//   token — the file ~/.config/yadflow/autopilot-owner, which only the person makes.
// The token's place has NO override (architecture D9): no variable, flag or setting can point the check at a
// folder an agent controls. `home` is a parameter for tests only; the CLI passes os.homedir().
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { productConfigPath } from '../manifest.mjs';
import { isPlainObject, readJSON, readPlainFile, run } from '../lib.mjs';
import { killSwitchOn, loadAutomation } from '../epic-state.mjs';
// record.mjs imports this module too (a cycle). Never call goalIdOk/runIdOk at module top level: they are TDZ
// bindings when record.mjs is the entry.
import { goalIdOk, runIdOk } from './record.mjs';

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

// EP-autopilot-run-S06 (R8; AD8, the contract's clone file): the run lock. One file per clone,
// `<git common dir>/yad-autopilot-run.lock`, beside the stop file, says "a run is going in this clone". It holds
// exactly {pid, runId, goalId, startedAt}. Its place has no override: it comes only from git, as the stop file's
// does. A lock whose process is gone is still held: only `yad auto resume` (S09) clears it.
export const RUN_LOCK_FILE = 'yad-autopilot-run.lock';
const RUN_LOCK_KEYS = Object.freeze(['pid', 'runId', 'goalId', 'startedAt']);

// The run lock's absolute path for the clone `root` is in, or null when it is in no git repo.
export function runLockPath(root) {
  const stop = stopFilePath(root);
  return stop ? path.join(path.dirname(stop), RUN_LOCK_FILE) : null;
}

// A pid as the system can hold it: a whole number from 1 to the largest 32-bit signed number.
const PID_MAX = 2147483647;
const pidOk = (pid) => Number.isInteger(pid) && pid >= 1 && pid <= PID_MAX;
// An ISO time as toISOString writes it (seconds, optional milliseconds, UTC), and a real date.
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const isoOk = (t) => typeof t === 'string' && ISO_TIME.test(t) && Number.isFinite(Date.parse(t));
// The lock's record when it is exactly the four keys, each valid; else null.
function lockRecord(o) {
  if (!isPlainObject(o)) return null;
  const keys = Object.keys(o);
  if (keys.length !== RUN_LOCK_KEYS.length || !RUN_LOCK_KEYS.every((k) => Object.hasOwn(o, k))) return null;
  if (!pidOk(o.pid) || !runIdOk(o.runId) || !goalIdOk(o.goalId) || !isoOk(o.startedAt)) return null;
  return o;
}
// Whether the process exists on this machine. Signal 0 only asks; only ESRCH means it is gone. Any other answer
// (EPERM: it is someone else's) counts as alive.
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code !== 'ESRCH'; }
}

// One lock file read: 'none' when there is no file, the record when it is good, else 'bad'.
function readLockAt(p) {
  let st;
  try { st = fs.lstatSync(p); } catch (e) { return e?.code === 'ENOENT' ? 'none' : 'bad'; }
  if (!st.isFile()) return 'bad';
  try { return lockRecord(JSON.parse(readPlainFile(p, { within: path.dirname(p) }))) ?? 'bad'; } catch { return 'bad'; }
}

// The run lock, read fail-safe. → { held, path, pid, runId, goalId, startedAt, alive, unreadable }.
// No file is not held. Anything there that is not a plain file holding a good record (a folder, a link, bad JSON,
// a wrong shape) is held and unreadable, as is a clone git cannot name: of the two ways to be wrong, "a run may be
// going" is the one that starts no second run.
export function readRunLock(root) {
  const p = runLockPath(root);
  const none = { held: false, path: p, pid: null, runId: null, goalId: null, startedAt: null, alive: null, unreadable: false };
  const rec = p ? readLockAt(p) : 'bad';
  if (rec === 'none') return none;
  if (rec === 'bad') return { ...none, held: true, unreadable: true };
  return { held: true, path: p, pid: rec.pid, runId: rec.runId, goalId: rec.goalId, startedAt: rec.startedAt, alive: pidAlive(rec.pid), unreadable: false };
}

// Take the run lock for one run. The full record is written to a temp file in the same folder first, then linked
// into place: a link never replaces what is there (a file, a folder or a link gives EEXIST, as O_EXCL would), and
// the lock file can only ever exist with its whole text. → { ok: true, path } or { ok: false, held: <readRunLock> }.
export function takeRunLock(root, { runId, goalId, pid = process.pid, now = Date.now() } = {}) {
  if (!runIdOk(runId)) throw new Error(`run lock: not a run id: ${JSON.stringify(runId)}`);
  if (!goalIdOk(goalId)) throw new Error(`run lock: not a goal id: ${JSON.stringify(goalId)}`);
  if (!pidOk(pid)) throw new Error(`run lock: not a pid: ${JSON.stringify(pid)}`);
  const p = runLockPath(root);
  if (!p) return { ok: false, held: readRunLock(root) };
  const text = `${JSON.stringify({ pid, runId, goalId, startedAt: new Date(now).toISOString() })}\n`;
  const tmp = `${p}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    const fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o644);
    try { fs.writeFileSync(fd, text); } finally { fs.closeSync(fd); }
    try { fs.linkSync(tmp, p); } catch (e) {
      if (e?.code === 'EEXIST') return { ok: false, held: readRunLock(root) };
      throw new Error(`run lock: cannot link the lock into place (${e?.code}): the file system at ${path.dirname(p)} may not support hard links`, { cause: e });
    }
    return { ok: true, path: p };
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* never made, or gone already */ }
  }
}

// Release the run lock of one run. The file is removed only when it holds that runId; otherwise nothing changes,
// and the answer says why. → { released: true, path } or { released: false, path, why }.
// So a newer run's lock is never removed, the file is first moved aside under a unique name and checked there:
// ours is removed; anything else is put back. A plain file is linked back, so it never replaces a lock that took the
// place meanwhile (theirs is kept, and the moved copy dropped). A folder or a link is renamed back while the place
// is free (on macOS a hard link would follow the link, not copy it). Once the place is free, release never throws.
const present = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
export function releaseRunLock(root, runId) {
  const lockNow = readRunLock(root);
  const p = lockNow.path;
  const no = (why) => ({ released: false, path: p, why });
  const GONE = 'no run lock is held';
  const UNREAD = 'the run lock could not be read';
  const other = (id) => `the run lock is held by another run (${id})`;
  if (!lockNow.held) return no(GONE);
  if (lockNow.unreadable) return no(UNREAD);
  if (lockNow.runId !== runId) return no(other(lockNow.runId));
  const aside = `${p}.release-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  try { fs.renameSync(p, aside); } catch (e) {
    if (e?.code === 'ENOENT') return no(GONE);
    throw e;
  }
  const moved = readLockAt(aside);
  const drop = () => { try { fs.unlinkSync(aside); } catch { /* gone already, or left aside */ } };
  if (moved !== 'none' && moved !== 'bad' && moved.runId === runId) {
    drop();
    return { released: true, path: p };
  }
  const what = moved === 'bad' ? UNREAD : moved === 'none' ? GONE : other(moved.runId);
  let st;
  try { st = fs.lstatSync(aside); } catch { return no(what); }
  if (st.isFile()) {
    let linked = false;
    try { fs.linkSync(aside, p); linked = true; } catch (e) {
      if (e?.code === 'EEXIST') {
        drop();
        return no(`${what}; a newer run lock took its place, so the moved copy was dropped and the newer lock kept`);
      }
    }
    if (linked) { drop(); return no(what); }
  }
  if (!present(p)) {
    try { fs.renameSync(aside, p); return no(what); } catch { /* not put back */ }
  }
  return no(`the run lock was moved aside and could not be put back: ${aside}`);
}
