// EP-autopilot-run-S07 (R9–R11c; TC-42, TC-43; Owner decisions 15, 16, 17, 23, 27): one agent session in its own
// process group. `startGroup` starts the program with `detached: true`, so the program and every process it starts
// share one group, and one signal to `-pgid` reaches them all. It ends the group in three ways:
//   the wall time — SIGINT (Claude Code ends its turn), SIGTERM `INT_GRACE_MS` later, SIGKILL `TERM_GRACE_MS` later;
//   the stop      — the stop file or the committed kill switch (`stopState`, read every `STOP_POLL_MS`), `end()`,
//                   or a signal to the runner: SIGTERM at once, SIGKILL `STOP_KILL_MS` later;
//   the end       — when the first process exits, what it left in the group gets SIGTERM, then SIGKILL
//                   `LEFTOVER_KILL_MS` later (as `runGate` does, cli/run-checks.mjs). A SIGKILL already due from
//                   the wall time or a stop keeps its time; a stop that comes now sends the SIGKILL at once.
// `done` resolves only once the group is gone (or has had its SIGKILL), so nothing is left running.
//
// What a group cannot reach: a process that leaves the group (`setsid`, or a program started `detached`) is not
// signalled. Whether a Bash command that Claude Code runs stays in Claude Code's group is not known yet (spec,
// "Facts this spec could not check"): T10 proves it with the real `claude`. On SIGTERM Claude Code ends the tree
// of a running Bash command itself (its docs), which is why a stop sends SIGTERM before SIGKILL (Owner decision 16).
//
// No process groups on Windows: `startGroup` refuses there and starts nothing (Owner decision 23). Every wait is
// an option, so a test can shorten it. It writes no file.
import { spawn as nodeSpawn } from 'node:child_process';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { setTimeout, clearTimeout, setInterval, clearInterval } from 'node:timers';
import { stopFilePath, stopState, STOP_FILE } from './lock.mjs';

export const INT_GRACE_MS = 10000;
export const TERM_GRACE_MS = 5000;
export const STOP_POLL_MS = 250;
export const STOP_KILL_MS = 1000;
export const LEFTOVER_KILL_MS = 1000;
// The end of standard error kept for the answer.
export const STDERR_TAIL_BYTES = 64 * 1024;
// The longest output line kept. A longer one is dropped, and `done` says so (`lineOverflow`).
export const MAX_LINE_BYTES = 16 * 1024 * 1024;
// How often the end checks whether the group is gone, and how long it waits after a SIGKILL.
const GONE_POLL_MS = 20;
const GONE_WAIT_MS = 1000;
// How long the end waits for the last output once the group is gone.
const OUTPUT_WAIT_MS = 100;
// The runner's own signals that end a running group (R11c).
const RUNNER_SIGNALS = Object.freeze(['SIGINT', 'SIGTERM', 'SIGHUP']);

// Whether the process group `pgid` still has a process. Signal 0 only asks; only ESRCH means it is gone (EPERM: a
// process that is someone else's still counts). A pgid that is not a whole number ≥ 2 is never alive: 0 and 1
// are not session groups, and -1 would ask about every process (R11b).
export function groupAlive(pgid) {
  if (!Number.isInteger(pgid) || pgid < 2) return false;
  try { process.kill(-pgid, 0); return true; } catch (e) { return e?.code !== 'ESRCH'; }
}

const wholeMs = (v) => Number.isInteger(v) && v >= 0;
const now = () => Number(process.hrtime.bigint() / 1000000n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errText = (e) => String(e?.message ?? e);
// The tail of standard error, cut so it starts on a whole UTF-8 character (a continuation byte is 10xxxxxx).
function utf8Tail(buf) {
  let i = 0;
  while (i < buf.length && i < 4 && (buf[i] & 0xc0) === 0x80) i++;
  return buf.subarray(i).toString('utf8');
}

// Why the options cannot start a session, or null when they can.
function refusal(cmd, args, { platform, limits, stop, waits }) {
  if (platform === 'win32') return 'an agent session needs process groups, which Windows does not have';
  if (typeof cmd !== 'string' || !cmd) return 'no program to start';
  if (!Array.isArray(args) || !args.every((a) => typeof a === 'string')) return 'the arguments must be a list of text';
  if (!Number.isInteger(limits?.wallMs) || limits.wallMs < 1) return 'limits.wallMs must be a whole number of ms ≥ 1';
  for (const [k, v] of Object.entries(waits)) if (!wholeMs(v)) return `${k} must be a whole number of ms ≥ 0`;
  if (!(waits.stopPollMs >= 1)) return 'stopPollMs must be ≥ 1';
  // A null path reads as "not stopped" in stopState, so a session with one could never be stopped (R11).
  const p = stop?.path;
  if (typeof p !== 'string' || !path.isAbsolute(p) || path.basename(p) !== STOP_FILE) return 'stop.path must be the stop file\'s absolute path';
  if (p !== stopFilePath(stop.root)) return 'stop.path is not the stop file of stop.root';
  return null;
}

// Start `cmd args` in its own process group (R9). → { ok: true, pgid, done, end(reason) } or { ok: false, why }.
// `onSpawn(pgid)` runs before `input` is written (the runner writes its `session` record there; Owner decision
// 15); then `onHandle(handle)`, so the runner can end the session. Both must be synchronous: a returned promise
// is refused like a throw (the group is killed, no input is written, `done` has `startError`), since the input
// must not wait on work that has not finished. `onLine(line)` gets each line of standard output.
// `done` → { exitCode, signal, stopped, stopBy, timedOut, elapsedMs, stderrTail, lineOverflow, startError }.
// `stopBy`: 'file', 'kill-switch', 'end', 'signal:SIGINT' | 'signal:SIGTERM' | 'signal:SIGHUP' (the runner was
// asked to stop) or 'exit' (the runner exited); null when not stopped. `spawn` is for tests.
export function startGroup(cmd, args, {
  cwd, env, input, onSpawn, onLine, onHandle, limits, stop,
  platform = process.platform, spawn = nodeSpawn,
  intGraceMs = INT_GRACE_MS, termGraceMs = TERM_GRACE_MS, stopPollMs = STOP_POLL_MS, stopKillMs = STOP_KILL_MS,
  leftoverKillMs = LEFTOVER_KILL_MS,
} = {}) {
  const why = refusal(cmd, args, { platform, limits, stop, waits: { intGraceMs, termGraceMs, stopPollMs, stopKillMs, leftoverKillMs } });
  if (why) return { ok: false, why };

  let child = null;
  let pgid = null;
  let startError = null;
  let stopped = false;
  let stopBy = null;
  let timedOut = false;
  let exited = false;
  // When the next SIGKILL is due (monotonic ms), or Infinity. The end after exit keeps it (no restart).
  let killAt = Infinity;
  const timers = new Set();
  const later = (ms, fn) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
  const signal = (sig) => { if (pgid) { try { process.kill(-pgid, sig); } catch { /* the group is gone */ } } };
  const killBy = (ms) => {
    const at = now() + ms;
    if (at >= killAt) return;
    killAt = at;
    later(ms, () => signal('SIGKILL'));
  };

  // The stop: SIGTERM to the group now, SIGKILL later. The first reason is kept. After the first process exited,
  // the leftovers already had their SIGTERM: the SIGKILL comes at once.
  let stopping = false;
  const stopFor = (by) => {
    if (!stopBy) stopBy = by;
    stopped = true;
    if (exited) { killAt = Math.min(killAt, now()); return; }
    if (stopping) return;
    stopping = true;
    signal('SIGTERM');
    killBy(stopKillMs);
  };
  const end = () => stopFor('end');

  // The runner's own signals end the group; the runner's exit kills it (R11c). Attached before the start, so
  // no signal can come between the start and the listener.
  const onRunnerSignal = (sig) => stopFor(`signal:${sig}`);
  const onRunnerExit = () => { if (!stopBy) stopBy = 'exit'; signal('SIGKILL'); };
  const detach = () => {
    for (const s of RUNNER_SIGNALS) process.removeListener(s, onRunnerSignal);
    process.removeListener('exit', onRunnerExit);
  };
  for (const s of RUNNER_SIGNALS) process.on(s, onRunnerSignal);
  process.on('exit', onRunnerExit);

  const started = now();
  try { child = spawn(cmd, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true }); } catch (e) {
    detach();
    return { ok: false, why: `could not start ${cmd}: ${errText(e)}` };
  }
  pgid = Number.isInteger(child.pid) ? child.pid : null;

  // Standard output, line by line. Only the new chunk is searched for a line break; a line past MAX_LINE_BYTES
  // is dropped up to its line break. Nothing here may throw: it runs in the stream's data handler.
  const decoder = new StringDecoder('utf8');
  let parts = [];
  let partBytes = 0;
  let skipping = false;
  let lineOverflow = false;
  const give = (line) => { if (onLine) { try { onLine(line); } catch { /* the caller's own fault: the session goes on */ } } };
  const hold = (text) => {
    if (skipping || !text) return;
    partBytes += Buffer.byteLength(text);
    if (partBytes > MAX_LINE_BYTES) { lineOverflow = true; skipping = true; parts = []; partBytes = 0; return; }
    parts.push(text);
  };
  const lineEnd = () => {
    if (!skipping) give(parts.join(''));
    parts = []; partBytes = 0; skipping = false;
  };
  const take = (text) => {
    try {
      let from = 0;
      let cut;
      while ((cut = text.indexOf('\n', from)) >= 0) { hold(text.slice(from, cut)); lineEnd(); from = cut + 1; }
      hold(text.slice(from));
    } catch { lineOverflow = true; parts = []; partBytes = 0; skipping = true; }
  };
  let stderr = Buffer.alloc(0);
  let stderrCut = false;
  let closed = false;
  let onClose = Promise.resolve();
  if (pgid) {
    child.stdout.on('data', (d) => take(decoder.write(d)));
    child.stderr.on('data', (d) => {
      stderr = Buffer.concat([stderr, d]);
      if (stderr.length > STDERR_TAIL_BYTES) { stderr = stderr.subarray(stderr.length - STDERR_TAIL_BYTES); stderrCut = true; }
    });
    // A program that exits before it reads its input breaks the pipe: that is its exit, not an error here.
    child.stdin.on('error', () => {});
    onClose = new Promise((r) => child.on('close', () => { closed = true; r(); }));
  }

  let poll = null;
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  let finishing = false;
  // After the first process exits: end what it left in the group, wait until the group is gone, then answer.
  const finish = async (exitCode, sig) => {
    if (finishing) return;
    finishing = true;
    exited = true;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    if (poll) clearInterval(poll);
    if (pgid) {
      signal('SIGTERM');
      killAt = Math.min(killAt, now() + leftoverKillMs);
      while (groupAlive(pgid) && now() < killAt) await sleep(GONE_POLL_MS);
      if (groupAlive(pgid)) {
        signal('SIGKILL');
        const gone = now() + GONE_WAIT_MS;
        while (groupAlive(pgid) && now() < gone) await sleep(GONE_POLL_MS);
      }
      if (!closed) await Promise.race([onClose, sleep(OUTPUT_WAIT_MS)]);
      child.stdout.destroy();
      child.stderr.destroy();
      take(decoder.end());
      if (parts.length || skipping) lineEnd();
    }
    detach();
    resolveDone({
      exitCode: Number.isInteger(exitCode) ? exitCode : null, signal: sig ?? null, stopped, stopBy, timedOut,
      elapsedMs: now() - started, stderrTail: stderrCut ? utf8Tail(stderr) : stderr.toString('utf8'), lineOverflow, startError,
    });
  };
  child.on('exit', (code, sig) => finish(code, sig));
  child.on('error', (e) => {
    startError = startError ?? errText(e);
    // No process started (ENOENT): there is no exit to wait for.
    if (!pgid) finish(null, null);
  });

  const handle = { ok: true, pgid, done, end };
  if (!pgid) { child.stdin?.destroy(); return handle; }

  // onSpawn and onHandle before the input, each synchronous: if either throws or returns a promise, the group is
  // killed and gets no input.
  const sync = (name, fn, arg) => {
    if (!fn) return;
    const r = fn(arg);
    if (r && typeof r.then === 'function') {
      r.then(null, () => {});
      throw new Error(`${name} must be synchronous; it returned a promise`);
    }
  };
  let step = 'onSpawn';
  try {
    sync('onSpawn', onSpawn, pgid);
    step = 'onHandle';
    sync('onHandle', onHandle, handle);
  } catch (e) {
    startError = `${step}: ${errText(e)}`;
    stopping = true;
    child.stdin.destroy();
    signal('SIGKILL');
    return handle;
  }
  child.stdin.end(input ?? '');

  // The wall time (R10).
  later(limits.wallMs, () => {
    timedOut = true;
    signal('SIGINT');
    killBy(intGraceMs + termGraceMs);
    later(intGraceMs, () => signal('SIGTERM'));
  });
  // The stop watch (R11; Owner decision 27): a stop state that cannot be read counts as stopped (stopState).
  poll = setInterval(() => {
    let s;
    try { s = stopState(stop.root, stop.path); } catch { s = { stopped: true, source: 'file' }; }
    if (s.stopped) stopFor(s.source === 'kill' ? 'kill-switch' : 'file');
  }, stopPollMs);
  return handle;
}
