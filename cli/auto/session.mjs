// EP-autopilot-run-S07 T09 (R16, R17; TC-39, TC-40, TC-42, TC-43, TC-45): one writer session, or one reviewer
// session, started the one fixed way. This module only joins the parts built in the other session-*.mjs files:
//   session-args   the guard hook, the session settings, the writer's arguments, the limits (R1–R5);
//   session-allow  what a writer may run without asking (R6);
//   session-env    the clean environment and its empty folder (R7, R7a);
//   session-stream the writer's stream and the step result (R8, R8a);
//   session-proc   the process group, the wall time and the stop (R9–R11c);
//   session-review the reviewer's schema, arguments, scratch folder, stream and version check (R12–R15).
//
// Every refusal answers { ok: false, why } before any program starts. A started session answers once its whole
// process group is gone. Each start makes a new empty folder for `gh` and `glab` (glab writes into it), and every
// way out removes it, with the reviewer's scratch folder.
//
// It writes no record and no file in any repo (R16). The runner (S08) writes the `session` record in `onSpawn`,
// which runs before the prompt is sent, and the `step` record after. `onSpawn` and `onHandle` must be
// synchronous (session-proc.mjs refuses a promise). After a runner signal (SIGINT, SIGTERM, SIGHUP) the group is
// ended as a stop, but the runner itself is not: startGroup only listens, so S08 must exit on its own once
// `done` answers. A runner that exits in the middle of a session skips the `finally` blocks below, so its empty
// folder (and a reviewer's scratch folder) stays in the system temp folder.
//
// The session's PATH (Owner decision 36). A session can write files in its worktree (and a repo or the Product may
// hold files it wrote earlier), so no PATH entry may lead there. The clean environment's PATH is rebuilt
// (`sessionPath`) from the entries that are absolute and not empty (`.`, `bin`, `node_modules/.bin`, `~/x` and
// empty ones are read from whatever folder a program runs in), whose real path can be read, and whose real path is
// not inside a forbidden folder: the worktree, the Product and the repos given for the writer; the Product and the
// repos for the reviewer (so `<repo>/node_modules/.bin`, as direnv's `PATH_add` writes it, a worktree `bin`, and a
// link to either are dropped). A PATH left with no entry refuses the start. That one environment is what the
// program lookup, the version check, startGroup and the returned `env` get. This covers: the program itself,
// every program the session starts by name through that PATH (the `node` of a `#!/usr/bin/env node` script, a
// `git` run by `sh -c`), and the version check. Each program is looked up once, before anything starts, in that
// PATH (`programPath`), and the one absolute file found is what runs; a program whose real path lies inside a
// forbidden folder (an absolute name, or a link) is refused. Not covered: a PATH a program builds for itself (a
// shell profile, `PATH=. …` inside a command), which the guard judges; T10 checks whether Claude Code's Bash tool
// rebuilds PATH from the owner's shell profile. An entry is judged by its real path when the writer is prepared
// (prepareWriter, or startWriter preparing itself) and again right before the start, where the writer refuses if
// the PATH or the program found is judged differently, or the program file changed (device, inode, size, change
// time); the reviewer's entries are judged when it starts.
//
// Known choices: the real path of a link is what runs, not the link; the version checks (`codex --version`, and
// prepareWriter's `claude --version`) are read synchronously, and their SIGKILL at the time limit reaches only the
// direct child, so a hung wrapper script may leave its own child running. A stop that is already set starts
// nothing, and runs no `codex --version` or `claude --version` either.
//
// The shell (Owner decisions 47 and 48; T18). Each start runs zsh (`SHELL`), with `ZDOTDIR` a read-only folder
// of its own (makeZdotDir), never the folder for gh and glab, checked empty before the session starts and removed
// with it. With no zsh that this user may run, nothing starts: a bash in its place would read the owner's
// `~/.bash_profile`.
//
// Test-only options: `wallMs` and `versionTimeoutMs` only shorten (the smaller of the given value and the real
// one), because R5 gives at least one minute; `tmp` is where the folders are made; `zsh` is the shell's path and
// `makeZdot` makes the zsh folder; `loginShell` reads the login shell (the reviewer's);
// `engineRoot`, `node`, `env`, `spawn`, the R10/R11 waits and `testedVersionsPath`.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { forTerminal, isPlainObject, rmTree } from '../lib.mjs';
import { stopFilePath, stopState } from './lock.mjs';
import { unitIdOk } from './stops.mjs';
import { runnerGuard, sessionSettings, sessionLimits, writerArgs } from './session-args.mjs';
import { allowList } from './session-allow.mjs';
import { readClaudeVersion } from './integrity.mjs';
import { cleanEnv, emptyDirOk, makeEmptyDir, makeZdotDir, shellOk, zdotDirOk, ZSH_PATH } from './session-env.mjs';
import { claudeStreamParser, stepResult } from './session-stream.mjs';
import { startGroup } from './session-proc.mjs';
import { codexStreamParser, codexVersionOk, reviewScratch, reviewerArgs, scratchOk } from './session-review.mjs';

const no = (why) => ({ ok: false, why: forTerminal(String(why)) });
const errText = (e) => String(e?.message ?? e);
const minutesOf = (ms) => (Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 60_000) : 0);

// No session without zsh (Owner decision 48): the reason, or null.
const noZsh = (zsh) => (shellOk(zsh) ? null : `the shell ${forTerminal(String(zsh))} is not a file this user may run, so no session starts (a session runs zsh, so the owner's shell files are not read)`);

// Owner decision 50 (T19; T10 step 5b, codex-cli 0.179.0): Codex ignores `SHELL` and runs the login shell from
// the user database, as a login shell (`/bin/zsh -lc …`). A bash there would read the owner's `~/.bash_profile`,
// which `ZDOTDIR` does not cover. So the reviewer starts only when that shell is zsh: an absolute path to a file
// this user may run whose last part is `zsh`, and whose real path's last part is `zsh` too (a link named `zsh` to
// bash refuses; Homebrew's link to `…/Cellar/zsh/<v>/bin/zsh` passes). A shell that cannot be read refuses too.
// The writer needs no such check: Claude Code's Bash tool takes its shell from `SHELL`, which cleanEnv sets to
// zsh. T10 step 2b (2026-12-29) showed it: with the login shell zsh and `SHELL=/bin/bash` over cleanEnv's
// environment, the Bash tool ran bash (`parent=/bin/bash`). Claude Code's docs say the same (env-vars page, the
// `CLAUDE_CODE_SHELL` row: auto-detection "uses your $SHELL when it points to bash or zsh").
const readLoginShell = () => os.userInfo().shell;
const realName = (p) => { try { return path.basename(fs.realpathSync(p)); } catch { return null; } };
function noZshLogin(loginShell) {
  let sh;
  try { sh = loginShell(); } catch (e) { return `the login shell could not be read (${forTerminal(errText(e))}), so the reviewer was not started (Codex runs the login shell, which must be zsh)`; }
  // shellOk takes only an absolute path.
  if (typeof sh === 'string' && path.basename(sh) === 'zsh' && shellOk(sh) && realName(sh) === 'zsh') return null;
  const what = typeof sh === 'string' && path.basename(sh) === 'zsh' ? 'not a zsh this user can run' : 'not zsh';
  return `the login shell is ${forTerminal(JSON.stringify(sh ?? null))}, ${what}, so the reviewer was not started (Codex runs the login shell, which would read the owner's shell files)`;
}

// A folder this module made, removed with all it holds. Never throws: a folder left behind is not worth a crash
// in the middle of an answer, and it is under the system temp folder.
function removeMade(dir) {
  if (typeof dir !== 'string' || !dir) return;
  try { rmTree(dir, { within: path.dirname(dir) }); } catch { /* left in the temp folder */ }
}

// A limit: the real one, or a test's shorter one (never a longer one). Null for a value that is not a whole ms ≥ 1.
export function shorterOf(real, given) {
  if (given === undefined || given === null) return real;
  if (!Number.isSafeInteger(given) || given < 1) return null;
  return Math.min(given, real);
}
// The wall time: the budget's, or a test's shorter one.
export const wallOf = (limits, wallMs) => shorterOf(limits.wallMs, wallMs);

// How long `codex --version` may take before it counts as no answer.
export const VERSION_TIMEOUT_MS = 30_000;

// The R10 and R11 waits a caller gave, and `spawn` (test-only), and nothing else: an undefined one keeps
// startGroup's own default. `platform` is never passed, so no caller gets past the Windows refusal.
function waitsOf(o) {
  const out = {};
  for (const k of ['intGraceMs', 'termGraceMs', 'stopPollMs', 'stopKillMs', 'leftoverKillMs', 'spawn']) {
    if (o[k] !== undefined) out[k] = o[k];
  }
  return out;
}

// The stop file of the Product's clone: a null one would read as never stopped (R11), so it starts nothing.
function stopOf(productRoot) {
  if (typeof productRoot !== 'string' || !path.isAbsolute(productRoot)) return { why: 'productRoot must be the absolute path of the Product (for the stop file)' };
  const p = stopFilePath(productRoot);
  return p ? { stop: { root: productRoot, path: p } } : { why: `the stop file of ${productRoot} could not be found (it is in no git repo), so the session could not be stopped` };
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// The real path of an executable plain file, or null.
function executable(p) {
  try {
    const real = fs.realpathSync(p);
    if (!fs.statSync(real).isFile()) return null;
    fs.accessSync(real, fs.constants.X_OK);
    return real;
  } catch { return null; }
}
// Owner decision 36: a PATH of its absolute, non-empty entries only, in their order (a missing one stays missing).
export function absolutePath(value) {
  if (typeof value !== 'string') return value;
  return value.split(path.delimiter).filter((d) => d && path.isAbsolute(d)).join(path.delimiter);
}

// The session's PATH: the absolute, non-empty entries of `value` whose real path can be read and is not inside any
// of `forbidden`, in their order. A missing PATH stays missing.
export function sessionPath(value, forbidden = []) {
  if (typeof value !== 'string') return value;
  return absolutePath(value).split(path.delimiter).filter((d) => {
    if (!d) return false;
    let real;
    try { real = fs.realpathSync(d); } catch { return false; }
    return !insideAny(real, forbidden);
  }).join(path.delimiter);
}
const NO_PATH = 'the PATH held no usable absolute entry (every entry was relative, empty, unreadable, or inside the worktree, the Product or a repo)';

// A folder's identity on disk (device and inode), or null.
const idOf = (p) => { try { const st = fs.statSync(p); return st.isDirectory() ? `${st.dev}:${st.ino}` : null; } catch { return null; } };
const realOr = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
// True when the file `real` (a real path) is inside one of `dirs`: by path parts against each folder's real path,
// and by identity on disk for every folder above it (another letter case, a firmlink), as scratchOk compares.
export function insideAny(real, dirs) {
  const roots = dirs.filter((d) => typeof d === 'string' && path.isAbsolute(d)).map(realOr);
  for (const r of roots) {
    const rel = path.relative(r, real);
    if (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)) return true;
  }
  const ids = new Set(roots.map(idOf).filter(Boolean));
  // From `real` itself (a folder: a PATH entry), then each folder above it.
  for (let d = real; ; d = path.dirname(d)) {
    const id = idOf(d);
    if (id && ids.has(id)) return true;
    if (path.dirname(d) === d) return false;
  }
}

// The one absolute file a program name runs, looked up in the ABSOLUTE entries of `env.PATH` only (a relative
// entry is read from the child's working folder, which the session can write). An absolute name is taken as
// it is; a name with a `/` that is not absolute is refused. The file found (by its real path) must not lie inside
// any of `forbidden` (the worktree, the Product, the repos): the session can write there. → { bin } or { why }.
export function programPath(name, env, forbidden = []) {
  if (typeof name !== 'string' || !name) return { why: 'no program was named' };
  const checked = (bin) => (insideAny(bin, forbidden)
    ? { why: `${name} is ${bin}, inside the worktree, the Product or a repo, where the session can write, so it is not run` }
    : { bin });
  if (path.isAbsolute(name)) {
    const bin = executable(name);
    return bin ? checked(bin) : { why: `${name} is not an executable file` };
  }
  if (name.includes('/') || name.includes(path.sep)) return { why: `${name} is a relative path, which would be read from the session's working folder` };
  const dirs = String(env?.PATH ?? '').split(path.delimiter).filter((d) => d && path.isAbsolute(d));
  for (const d of dirs) {
    const bin = executable(path.join(d, name));
    // The first one found is the one a shell would run: one inside a forbidden folder is refused, not skipped.
    if (bin) return checked(bin);
  }
  return { why: `no executable ${name} was found in the absolute entries of PATH` };
}

// lib.mjs's `run` shape, for `codex --version`, with a time limit: a version check that hangs must not hold the
// runner for good. SIGKILL at the limit; a time-out is no answer.
const versionRunner = (timeout) => (cmd, args, opts = {}) => {
  // A copy: Node adds NODE_V8_COVERAGE to the env object it is given when coverage is on, and the caller's object
  // becomes the prepared session's env.
  const r = spawnSync(cmd, args, { env: { ...opts.env }, ...(opts.cwd ? { cwd: opts.cwd } : {}), timeout, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  return { ok: !r.error && r.status === 0, code: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() };
};

// A stop already set starts nothing: read once, right before the start (startGroup then polls it).
function stoppedNow(stop) {
  let st;
  try { st = stopState(stop.root, stop.path); } catch { return 'the stop state could not be read'; }
  return st.stopped ? `Autopilot is stopped${st.reason ? ` (${st.reason})` : ''}, so no session was started` : null;
}

// T14 (Owner decision 39): the add-ons a writer loaded, from its stream's `system/init` events. Allowed: a plug-in
// built into Claude Code (an object whose `path` is `builtin`, whose `source` ends `@builtin`, and whose `name` is
// text) and the built-in `claude-artifacts` tool server, whatever its `status` (Owner decision 25: it may load, and
// the guard refuses its tools). Anything else, and a `plugins` or `mcp_servers` that is not a list, is an add-on.
// Every init event is judged, a later one too. On an add-on the init line still goes to the stream parser (so the
// answer keeps the version, model and session id), the group is ended at once as end() ends it (`stopBy:
// 'add-on'`), and no later line is read or handed on. Fail closed: before the first init event only `system` events
// may come; any other event (a tool use, a result) or a line that is not a JSON object ends the session too (an init
// line too long to keep is dropped by startGroup, so the event after it is refused this way), and a session that
// ends with no init event at all is an `error`.
//
// What T14 can claim, and what it cannot. Claude Code starts its tool servers (init reports their `status`) and runs
// its SessionStart hooks before it prints `init`, and the prompt is already on standard input. So T14 is a wall
// against an add-on being USED: once one is listed, no model turn, tool call or result is read or acted on, and the
// whole group is ended. It cannot claim that an outside plug-in's SessionStart hook never ran, that its tool server
// never started or reached the network, or that a process that left the group (`setsid`) is gone. T13's dropped
// variables and S06's `no-add-ons` check are the walls that stop the loading; T14 finds it and limits what follows.
// For later, not done here: the built-in names could be pinned per tested Claude Code version in
// `tested-versions.json` (T10's file), so a new built-in shows as a refusal until it is reviewed.
//
// The reviewer has no such check: `codex exec --json` prints no event that lists plug-ins or tool servers
// (`thread.started` holds only its id), and `--ignore-user-config` keeps the owner's own tool servers out.
export const BUILTIN_SERVERS = Object.freeze(['claude-artifacts']);
const shownName = (v) => forTerminal(String(typeof v === 'string' ? v : JSON.stringify(v) ?? String(v)).slice(0, 120));
export function addOnsOf(init) {
  const plugins = [];
  const mcpServers = [];
  const refused = [];
  const pl = isPlainObject(init) ? init.plugins : undefined;
  const ms = isPlainObject(init) ? init.mcp_servers : undefined;
  if (!Array.isArray(pl)) refused.push('the plug-in list is not a list');
  else {
    for (const e of pl) {
      const builtin = isPlainObject(e) && e.path === 'builtin' && typeof e.source === 'string' && e.source.endsWith('@builtin') && typeof e.name === 'string';
      if (builtin) plugins.push({ name: shownName(e.name), source: shownName(e.source) });
      else refused.push(`the plug-in ${shownName(isPlainObject(e) ? e.name ?? e : e)}${isPlainObject(e) && typeof e.path === 'string' ? ` (${shownName(e.path)})` : ''}`);
    }
  }
  if (!Array.isArray(ms)) refused.push('the tool server list is not a list');
  else {
    for (const e of ms) {
      if (isPlainObject(e) && BUILTIN_SERVERS.includes(e.name)) mcpServers.push(e.name);
      else refused.push(`the tool server ${shownName(isPlainObject(e) ? e.name ?? e : e)}`);
    }
  }
  return { plugins, mcpServers, refused };
}

// R14 (S08) — preparing a writer before its start. `prepareWriter(opts)` takes startWriter's own inputs and builds
// what the session will get: the hook settings and the guard's path, the clean environment (with its checked
// PATH), the folder `ZDOTDIR` names (and the one for gh and glab), and the Claude Code version text
// (`readClaudeVersion`, asked of the one `claude` file the session will run, with the session's own environment
// and a time limit, as the reviewer asks Codex; null when it gave no answer). So S10's first check reads exactly
// what the session gets.
//   → { ok: true, settings, guardPath, env, version, zdotDir, cleanup } or { ok: false, why } (nothing is left).
// `settings` and `env` are frozen. `cleanup()` removes the two folders; it may be called more than once.
// A prepared session is for ONE start: startWriter({ ...opts, prepared }) uses its settings, environment, folders
// and program unchanged, and calls `cleanup` when the session is over, or when it refuses after taking it. It takes
// only an object prepareWriter made (a hand-made one could carry a login the clean environment dropped), only once,
// and only with the same preparing inputs (the worktree, the Product, the repos in order, the marker, the program,
// the same `env` object, and the test-only ones; `versionTimeoutMs` is prepareWriter's alone): a session for
// another worktree would get a PATH checked against the wrong folders.
// After any `ok: false` from startWriter, and when it never starts the session (S10 said no), the caller calls
// `cleanup()` (safe twice; it does nothing once startWriter has taken the object, as the folders are then the live
// session's and startWriter removes them).
const PREPARED = new WeakMap();
const PREP_KEYS = ['worktree', 'productRoot', 'marker', 'claudeBin', 'engineRoot', 'node', 'env', 'tmp', 'zsh', 'makeZdot'];
// The caller's options, read ONCE into a plain copy (a getter or a Proxy is read here only), with the defaults
// filled in and `repoDirs` copied too, so a value cannot change between the check and its use.
function copyOpts(opts) {
  const o = {};
  if (isPlainObject(opts)) for (const k of Object.keys(opts)) o[k] = opts[k];
  const { claudeBin = 'claude', env = process.env, tmp = os.tmpdir(), repoDirs = [], zsh = ZSH_PATH, makeZdot = makeZdotDir } = o;
  return { ...o, claudeBin, env, tmp, zsh, makeZdot, repoDirs: Array.isArray(repoDirs) ? Array.from(repoDirs) : repoDirs };
}
const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const sameInputs = (a, b) => PREP_KEYS.every((k) => Object.is(a[k], b[k])) && sameList(a.repoDirs, b.repoDirs);
function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const k of Object.keys(v)) deepFreeze(v[k]); }
  return v;
}
// The identity of a file on disk, to see at the start that the program judged at prepare is still the same file.
const fileId = (p) => { try { const st = fs.statSync(p); return `${st.dev}:${st.ino}:${st.size}:${st.mtimeMs}`; } catch { return null; } };
// The longest version text kept: `claude --version` prints one short line.
const VERSION_TEXT_MAX = 200;

function prepare(inputs, { readVersion }) {
  const { worktree, marker, productRoot, claudeBin, engineRoot, node, env, tmp, repoDirs, zsh, makeZdot, versionTimeoutMs } = inputs;
  if (!Array.isArray(repoDirs)) return no('repoDirs must be a list of the registered repos\' folders');
  if (typeof worktree !== 'string' || !path.isAbsolute(worktree) || !isDir(worktree)) return no('the worktree must be the absolute path of a folder');
  if (typeof claudeBin !== 'string' || !claudeBin) return no('claudeBin must name a program');
  const versionMs = shorterOf(VERSION_TIMEOUT_MS, versionTimeoutMs);
  if (versionMs === null) return no('versionTimeoutMs must be a whole number of ms ≥ 1');
  // R1–R3: the runner's own guard, by its absolute path.
  const guard = runnerGuard({ ...(node === undefined ? {} : { node }), ...(engineRoot === undefined ? {} : { engineRoot }) });
  if (!guard.ok) return no(guard.why);
  let settings;
  try { settings = sessionSettings(guard); } catch (e) { return no(errText(e)); }
  const s = stopOf(productRoot);
  if (!s.stop) return no(s.why);

  const shellWhy = noZsh(zsh);
  if (shellWhy) return no(shellWhy);

  let emptyDir = null;
  let zdotDir = null;
  const removeBoth = () => { removeMade(zdotDir); removeMade(emptyDir); };
  let kept = false;
  try {
    try { emptyDir = makeEmptyDir({ tmp }); } catch (e) { return no(`the empty folder could not be made: ${errText(e)}`); }
    try { zdotDir = makeZdot({ tmp }); } catch (e) { return no(`the folder for zsh could not be made: ${errText(e)}`); }
    let childEnv;
    try { childEnv = cleanEnv(env, { marker, emptyDir, zdotDir, shell: zsh }); } catch (e) { return no(errText(e)); }
    // Owner decision 36: usable absolute entries only, in the one environment used from here on.
    const forbidden = [worktree, productRoot, ...repoDirs];
    const cleanPath = childEnv.PATH;
    if (cleanPath !== undefined) {
      childEnv.PATH = sessionPath(cleanPath, forbidden);
      if (!childEnv.PATH) return no(NO_PATH);
    }
    // Checked before `claude --version` runs with them, and again right before the start.
    const folderWhy = foldersWhy(emptyDir, zdotDir, 'session');
    if (folderWhy) return no(folderWhy);
    const prog = programPath(claudeBin, childEnv, forbidden);
    if (!prog.bin) return no(prog.why);
    const binId = fileId(prog.bin);
    if (!binId) return no(`${claudeBin} (${prog.bin}) could not be read`);
    let version = null;
    if (readVersion) {
      // A stop already set runs no `claude --version` either.
      const stopped = stoppedNow(s.stop);
      if (stopped) return no(stopped);
      // The one file found, with the session's environment, in the empty folder, with a time limit.
      const runVersion = versionRunner(versionMs);
      const text = readClaudeVersion((cmd, args) => runVersion(prog.bin, args, { env: childEnv, cwd: emptyDir }));
      version = typeof text === 'string' ? forTerminal(text).slice(0, VERSION_TEXT_MAX) : null;
    }
    const meta = { bin: prog.bin, binId, cleanPath, emptyDir, inputs, used: false, cleanup: removeBoth };
    // The caller's cleanup does nothing once startWriter has taken the object: the folders are the live
    // session's then, and startWriter removes them when it is over.
    const cleanup = () => { if (!meta.used) removeBoth(); };
    const prepared = Object.freeze({
      ok: true, settings: deepFreeze(settings), guardPath: guard.guardPath, env: Object.freeze(childEnv), version, zdotDir, cleanup,
    });
    PREPARED.set(prepared, meta);
    kept = true;
    return prepared;
  } finally {
    if (!kept) removeBoth();
  }
}

// Why the two folders cannot be used (null when they can): the one for gh and glab must be a real, empty folder,
// and the one for zsh that too, and read-only.
function foldersWhy(emptyDir, zdotDir, who) {
  if (!emptyDirOk(emptyDir)) return `the folder for gh and glab is missing or not empty, so the ${who} was not started`;
  if (!zdotDirOk(zdotDir)) return `the folder for zsh is missing, not empty, or not read-only, so the ${who} was not started`;
  return null;
}

// At the start, the PATH and the program judged at prepare must still be judged the same, and the program must
// still be the same file (device, inode, size, change time). Null, or why not.
function programWhy(meta, env) {
  const { worktree, productRoot, repoDirs, claudeBin } = meta.inputs;
  const forbidden = [worktree, productRoot, ...repoDirs];
  if (meta.cleanPath !== undefined && sessionPath(meta.cleanPath, forbidden) !== env.PATH) return 'the PATH judged at prepare is judged differently now, so the session was not started';
  const prog = programPath(claudeBin, env, forbidden);
  if (prog.bin !== meta.bin) return `${claudeBin} is not the file found at prepare (${prog.bin ?? prog.why}), so the session was not started`;
  if (fileId(prog.bin) !== meta.binId) return `${claudeBin} (${prog.bin}) changed since prepare, so the session was not started`;
  return null;
}

export function prepareWriter(opts = {}) {
  return prepare(copyOpts(opts), { readVersion: true });
}

// R16 — one writer session (`claude -p`) for one unit, in its worktree. `repoDirs` (optional) are the registered
// repos' folders: like the worktree and the Product, no program inside them is run. `prepared` (R14, optional) is
// prepareWriter's answer for these same inputs; without it the writer prepares itself, and reads no version.
// → { ok: false, why } before anything starts, or once done:
//   { ok: true, pgid, result, usage: { costMicroUsd, tokens, read }, denied, elapsedMin, init, exitCode, stderrTail,
//     settings, guardPath, env, stopBy, startError, addOns: { plugins, mcpServers }, addOnWhy }.
// `addOnWhy` is null, or why the session was ended for its add-ons (T14); then `result` is `error` and `stopBy`
// is `'add-on'`, unless the owner's stop or the wall time came first: then `stopped` with that `stopBy`, or
// `timeout` with none (the group is still ended at once for the add-on).
// A program that could not be started at all (no `claude` on PATH) answers { ok: false, why } after the fact:
// no group was made and `onSpawn` was never called. An `onSpawn` that throws answers ok: true, `result: 'error'`
// and its `startError`: the group existed, and was killed before it got the prompt.
export async function startWriter(opts = {}) {
  // Read once: every value below comes from this copy.
  const o = copyOpts(opts);
  const { unit, budget, multiplePermille, prompt, onSpawn, onLine, onHandle, model, effort, claudeBin, wallMs, prepared: given } = o;
  if (!Array.isArray(o.repoDirs)) return no('repoDirs must be a list of the registered repos\' folders');
  if (!unitIdOk(unit)) return no(`the unit is not a unit id (${unit})`);
  if (typeof o.worktree !== 'string' || !path.isAbsolute(o.worktree) || !isDir(o.worktree)) return no('the worktree must be the absolute path of a folder');
  if (typeof prompt !== 'string' || !prompt.trim()) return no('the prompt must be text');
  if (typeof claudeBin !== 'string' || !claudeBin) return no('claudeBin must name a program');
  // R5: a budget of "not available", 0 or not whole starts no session (Owner decision 14).
  const limits = sessionLimits(budget, multiplePermille === undefined ? {} : { multiplePermille });
  if (!limits.ok) return no(limits.why);
  const wall = wallOf(limits, wallMs);
  if (wall === null) return no('wallMs must be a whole number of ms ≥ 1');

  let prep;
  if (given !== undefined) {
    const meta = (given !== null && typeof given === 'object') ? PREPARED.get(given) : undefined;
    if (!meta) return no('prepared must be what prepareWriter answered, so the session was not started');
    if (meta.used) return no('a prepared session starts once, so the session was not started');
    if (!sameInputs(meta.inputs, o)) return no('prepared was made for other inputs (the worktree, the Product, the repos, the marker, the program or the environment), so the session was not started');
    meta.used = true;
    prep = given;
  } else {
    prep = prepare(o, { readVersion: false });
    if (!prep.ok) return prep;
  }
  const meta = PREPARED.get(prep);
  meta.used = true;
  // The folders, the program and the places are the prepared ones.
  const { bin, emptyDir } = meta;
  const { worktree, productRoot } = meta.inputs;
  const { settings, zdotDir, env: childEnv } = prep;
  try {
    let args;
    try {
      // Only after runnerGuard and sessionLimits said yes: writerArgs throws on anything else.
      args = writerArgs({ settings, allowList: allowList(worktree), limits, model, effort });
    } catch (e) { return no(errText(e)); }
    const s = stopOf(productRoot);
    if (!s.stop) return no(s.why);
    const folderWhy = foldersWhy(emptyDir, zdotDir, 'session');
    if (folderWhy) return no(folderWhy);
    const progWhy = programWhy(meta, childEnv);
    if (progWhy) return no(progWhy);
    const stopped = stoppedNow(s.stop);
    if (stopped) return no(stopped);

    const parser = claudeStreamParser();
    // T14: the init event is judged before its line goes anywhere; a refusal ends the group and drops every
    // later line.
    let addOns = null;
    let addOnWhy = null;
    let endedForAddOn = false;
    let h = null;
    // Taken before startGroup, so a wall time startGroup has reached is always seen as reached here.
    const t0 = process.hrtime.bigint();
    const wallPassed = () => Number((process.hrtime.bigint() - t0) / 1000000n) >= wall;
    // 'file' or 'kill-switch' (the names startGroup gives them), or null.
    const ownerStop = () => {
      try { const st = stopState(s.stop.root, s.stop.path); return st.stopped ? (st.source === 'kill' ? 'kill-switch' : 'file') : null; } catch { return null; }
    };
    // What had already begun to end the session when the add-on was seen: only the answer reads it.
    let firstWas = null;
    // The add-on always ends the group at once (end(): SIGTERM now, SIGKILL soon; the earliest kill stands), even
    // when the owner's stop or the wall time came first: a stop file removed before startGroup reads it, or a wall
    // timer that fires late, must not keep a session with an outside add-on running.
    const refuse = (why) => {
      addOnWhy = why;
      const stop = ownerStop();
      firstWas = stop ? { stop } : wallPassed() ? { wall: true } : null;
      endedForAddOn = true;
      try { h?.end?.(); } catch { /* ending already */ }
    };
    // A later init's allowed entries are listed too, once by name.
    const listAllowed = (a) => {
      if (!addOns) { addOns = { plugins: a.plugins, mcpServers: a.mcpServers }; return; }
      for (const pl of a.plugins) if (!addOns.plugins.some((x) => x.name === pl.name)) addOns.plugins.push(pl);
      for (const m of a.mcpServers) if (!addOns.mcpServers.includes(m)) addOns.mcpServers.push(m);
    };
    const watch = (line) => {
      if (!line.trim()) return;
      let ev;
      try { ev = JSON.parse(line); } catch { ev = null; }
      if (!isPlainObject(ev)) {
        // After the first init, a broken line is the parser's to count (read: false).
        if (!addOns) refuse('a line before the init event was not a JSON object, so the add-ons could not be read');
        return;
      }
      if (ev.type === 'system' && ev.subtype === 'init') {
        const a = addOnsOf(ev);
        listAllowed(a);
        if (a.refused.length) {
          // The init values are kept; nothing after this line is.
          parser.push(line);
          refuse(`the session loaded add-ons that are not built in: ${a.refused.join('; ')}`);
        }
        return;
      }
      if (!addOns && ev.type !== 'system') refuse(`an event of type ${shownName(ev.type)} came before the init event, so the add-ons could not be read first`);
    };
    h = startGroup(bin, args, {
      // A copy: the prepared env is frozen, and Node's spawn adds NODE_V8_COVERAGE to the object it is
      // given when coverage is on. The answer still gives the prepared object itself.
      cwd: worktree, env: { ...childEnv }, input: prompt, onSpawn, onHandle,
      // The parser first: a caller's onLine that throws must not cost it the line.
      onLine: (line) => {
        if (addOnWhy) return;
        watch(line);
        if (addOnWhy) return;
        parser.push(line);
        if (onLine) { try { onLine(line); } catch { /* the caller's own */ } }
      },
      limits: { wallMs: wall }, stop: s.stop, ...waitsOf(o),
    });
    if (!h.ok) return no(h.why);
    const d = await h.done;
    if (!h.pgid) return no(`${claudeBin} could not be started: ${d.startError ?? 'no process'}`);

    const p = parser.end();
    // A session that ended for its own reasons with no init event never said what it loaded (fail closed).
    if (!addOnWhy && !addOns && !d.stopped && !d.timedOut && !d.startError) addOnWhy = 'the session ended with no init event, so its add-ons could not be read';
    // A line too long to keep never reached the parser: the stream was not read whole. Nor was a stream cut at
    // an add-on refusal.
    const read = p.read === true && !d.lineOverflow && !addOnWhy;
    const parsed = { ...p, read };
    // Ended for its add-ons with nothing before it: an error, not the stop end() would read as. When the owner's
    // stop or the wall time came first (seen at the refusal, or in startGroup's own answer), that result stands:
    // stopped with its `stopBy`, or a time-out with no `stopBy` (end() still ended it, as 'end'). `addOnWhy` still
    // records the add-on. A session that ended by itself with an add-on is an error.
    const addOnFirst = endedForAddOn && firstWas === null && d.stopBy === 'end';
    let result;
    let stopBy = d.stopBy;
    if (addOnFirst) { result = 'error'; stopBy = 'add-on'; }
    else if (firstWas?.stop) { result = 'stopped'; stopBy = firstWas.stop; }
    else if (firstWas?.wall) { result = 'timeout'; stopBy = null; }
    else if (addOnWhy && !d.stopped && !d.timedOut) result = 'error';
    else result = stepResult({ stopped: d.stopped, timedOut: d.timedOut, exitCode: d.exitCode, parsed });
    return {
      ok: true,
      pgid: h.pgid,
      result,
      // Not read: the unit's own budget, before the multiple (the contract's `step` row; Owner decision 30).
      // `tokens` is then the best number read (0 when none).
      usage: { costMicroUsd: read ? p.costMicroUsd : budget.costMicroUsd, tokens: p.tokens, read },
      denied: p.denied,
      elapsedMin: minutesOf(d.elapsedMs),
      init: p.init,
      exitCode: d.exitCode,
      stderrTail: d.stderrTail,
      settings,
      guardPath: prep.guardPath,
      env: childEnv,
      stopBy,
      startError: d.startError,
      addOns: addOns ?? { plugins: [], mcpServers: [] },
      addOnWhy,
    };
  } finally {
    meta.cleanup();
  }
}

// R17 — one reviewer session (`codex exec`), in a scratch folder outside every repo, with the inputs on standard
// input. `repoDirs` are every registered repo's folder; the Product is added to them. Its wall time is from the
// review unit's budget (R5): Codex has no money or turn flag, but R5 still needs a usable cost to say yes.
// → { ok: false, why } before anything starts, or once done:
//   { ok: true, pgid, kind, tokens, finalText, elapsedMin, stopped, timedOut, read, version, exitCode, stderrTail,
//     stopBy, startError }.
// `kind` is `ok` only for a stream read whole (session-review.mjs) from a session that exited 0 by itself: a
// stop, a time-out or a failed exit makes it `error`, and `finalText` null. `onSpawn(pgid, { assistantVersion })`
// gets the version read, for the `session` record.
export async function startReviewer(opts = {}) {
  const {
    unit, marker, budget, multiplePermille, input, productRoot, repoDirs = [], onSpawn, onLine, onHandle,
    codexBin = 'codex', env = process.env, testedVersionsPath, wallMs, versionTimeoutMs, tmp = os.tmpdir(), zsh = ZSH_PATH, makeZdot = makeZdotDir,
    loginShell = readLoginShell,
  } = isPlainObject(opts) ? opts : {};
  if (unit !== undefined && !unitIdOk(unit)) return no(`the unit is not a unit id (${unit})`);
  if (typeof input !== 'string' || !input.trim()) return no('the reviewer\'s inputs must be text');
  if (typeof codexBin !== 'string' || !codexBin) return no('codexBin must name a program');
  if (!Array.isArray(repoDirs)) return no('repoDirs must be a list of the registered repos\' folders');
  const limits = sessionLimits(budget, multiplePermille === undefined ? {} : { multiplePermille });
  if (!limits.ok) return no(limits.why);
  const wall = wallOf(limits, wallMs);
  if (wall === null) return no('wallMs must be a whole number of ms ≥ 1');
  const versionMs = shorterOf(VERSION_TIMEOUT_MS, versionTimeoutMs);
  if (versionMs === null) return no('versionTimeoutMs must be a whole number of ms ≥ 1');
  const s = stopOf(productRoot);
  if (!s.stop) return no(s.why);

  const shellWhy = noZsh(zsh);
  if (shellWhy) return no(shellWhy);
  const loginWhy = typeof loginShell === 'function' ? noZshLogin(loginShell) : 'loginShell must be a function';
  if (loginWhy) return no(loginWhy);

  let emptyDir = null;
  let zdotDir = null;
  let scratch = null;
  try {
    try { emptyDir = makeEmptyDir({ tmp }); } catch (e) { return no(`the empty folder could not be made: ${errText(e)}`); }
    try { zdotDir = makeZdot({ tmp }); } catch (e) { return no(`the folder for zsh could not be made: ${errText(e)}`); }
    let childEnv;
    try { childEnv = cleanEnv(env, { marker, emptyDir, zdotDir, shell: zsh }); } catch (e) { return no(errText(e)); }
    const forbidden = [productRoot, ...repoDirs];
    if (childEnv.PATH !== undefined) {
      childEnv.PATH = sessionPath(childEnv.PATH, forbidden);
      if (!childEnv.PATH) return no(NO_PATH);
    }
    // A stop already set runs no `codex --version` either.
    const stoppedFirst = stoppedNow(s.stop);
    if (stoppedFirst) return no(stoppedFirst);
    const prog = programPath(codexBin, childEnv, forbidden);
    if (!prog.bin) return no(prog.why);
    // R15: the same file and environment the reviewer starts with, so the version read is the one that runs.
    // Checked before `codex --version` runs with them, and again right before the start.
    const earlyWhy = foldersWhy(emptyDir, zdotDir, 'reviewer');
    if (earlyWhy) return no(earlyWhy);
    const v = codexVersionOk({ bin: prog.bin, env: childEnv, runner: versionRunner(versionMs), ...(testedVersionsPath ? { testedVersionsPath } : {}) });
    if (!v.ok) return no(v.why ?? 'the Codex version is not a tested one');
    try { scratch = reviewScratch({ tmp }); } catch (e) { return no(`the scratch folder could not be made: ${errText(e)}`); }
    if (!scratchOk(scratch.dir, [productRoot, ...repoDirs])) return no(`the scratch folder ${scratch.dir} is inside a repo, so the reviewer was not started`);
    const folderWhy = foldersWhy(emptyDir, zdotDir, 'reviewer');
    if (folderWhy) return no(folderWhy);
    let args;
    try { args = reviewerArgs(scratch); } catch (e) { return no(errText(e)); }
    const stopped = stoppedNow(s.stop);
    if (stopped) return no(stopped);

    const parser = codexStreamParser();
    const h = startGroup(prog.bin, args, {
      cwd: scratch.dir, env: childEnv, input, onHandle,
      // Synchronous, as startGroup needs: its answer (a promise too) goes back to startGroup unchanged.
      onSpawn: onSpawn ? (pgid) => onSpawn(pgid, { assistantVersion: v.version }) : undefined,
      onLine: (line) => { parser.push(line); if (onLine) { try { onLine(line); } catch { /* the caller's own */ } } },
      limits: { wallMs: wall }, stop: s.stop, ...waitsOf(opts),
    });
    if (!h.ok) return no(h.why);
    const d = await h.done;
    if (!h.pgid) return no(`${codexBin} could not be started: ${d.startError ?? 'no process'}`);

    const p = parser.end();
    const read = p.read === true && !d.lineOverflow;
    const whole = read && p.kind === 'ok' && !d.stopped && !d.timedOut && !d.startError && d.exitCode === 0;
    return {
      ok: true,
      pgid: h.pgid,
      kind: whole ? 'ok' : 'error',
      tokens: p.tokens,
      finalText: whole ? p.finalText : null,
      elapsedMin: minutesOf(d.elapsedMs),
      stopped: d.stopped,
      timedOut: d.timedOut,
      read,
      version: v.version,
      exitCode: d.exitCode,
      stderrTail: d.stderrTail,
      stopBy: d.stopBy,
      startError: d.startError,
    };
  } finally {
    removeMade(scratch?.dir);
    removeMade(zdotDir);
    removeMade(emptyDir);
  }
}
