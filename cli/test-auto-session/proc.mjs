// EP-autopilot-run-S07 T07: the process group, the wall time and the stop (R9–R11c; TC-42, TC-43). Every program
// started here is a small Node script written in the test's own temp folder, never a real `claude`. The waits are
// shortened through the options. Each test checks that every pid it started is gone at the end, and kills any
// that is not, so no stray process is left behind. Nothing here changes process.env, PATH or the working folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  startGroup, groupAlive, INT_GRACE_MS, TERM_GRACE_MS, STOP_POLL_MS, STOP_KILL_MS, LEFTOVER_KILL_MS,
} from '../auto/session-proc.mjs';
import { stopFilePath } from '../auto/lock.mjs';
import { readPlainFile, rmTree, writeFileAtomic } from '../lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROC = path.join(HERE, '..', 'auto', 'session-proc.mjs');
// A test that hangs fails, and its after-hook still kills what it started.
const it = (name, fn) => test(name, { timeout: 15000 }, fn);
const GIT_ENV = { PATH: process.env.PATH, HOME: os.tmpdir(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull };

// The fake program. Its one argument is JSON: what to log to, which signals to ignore (each one it sees is
// logged), a grandchild to start (another copy of itself, or `sleep 60`), whether to read standard input, what to
// print (`bigOut` bytes of 'a', then `then`), and when to exit. `termExitAfterMs`: on SIGTERM it exits that
// much later. With no `exit` it never ends on its own.
const FAKE = `
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const cfg = JSON.parse(process.argv[2]);
// One append-mode descriptor: each line is one write, so lines from the program and its grandchild never mix.
const fd = fs.openSync(cfg.log, 'a');
const log = (o) => fs.writeSync(fd, JSON.stringify({ who: cfg.who, pid: process.pid, ...o }) + '\\n');
for (const s of cfg.ignore ?? []) process.on(s, () => log({ sig: s }));
if (cfg.termExitAfterMs !== undefined) process.on('SIGTERM', () => { log({ sig: 'SIGTERM' }); setTimeout(() => process.exit(143), cfg.termExitAfterMs); });
const opts = { stdio: cfg.grandStdio ?? 'ignore', detached: !!cfg.grandDetached };
if (cfg.grand) { const g = spawn(process.execPath, [process.argv[1], JSON.stringify(cfg.grand)], opts); log({ grand: g.pid }); }
if (cfg.sleep) { const g = spawn('sleep', ['60'], opts); log({ grand: g.pid }); }
if (cfg.readInput) {
  let first = true;
  process.stdin.on('data', (d) => { if (first) { first = false; log({ first: d[0], t: Date.now(), marker: fs.existsSync(cfg.marker) }); } });
  process.stdin.on('end', () => { log({ eof: true }); if (cfg.exitOnEof) process.exit(0); });
}
// Exit only once both outputs are flushed: a pipe write can be async, and process.exit would cut it.
const flushed = (s, text) => new Promise((r) => (text ? s.write(text, r) : r()));
await Promise.all([flushed(process.stdout, cfg.out), flushed(process.stderr, cfg.err)]);
if (cfg.bigOut) { await flushed(process.stdout, Buffer.alloc(cfg.bigOut, 97)); await flushed(process.stdout, cfg.then); }
log({ ready: true });
if (cfg.exit !== undefined) setTimeout(() => process.exit(cfg.exit), cfg.exitAfterMs ?? 0);
else setInterval(() => {}, 1000);
`;

// A temp folder that is its own git clone (for the stop file), with the fake in it. `track` pids to check later.
function sandbox(t) {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-proc-')));
  assert.equal(spawnSync('git', ['init', '-q', T], { env: GIT_ENV }).status, 0);
  writeFileAtomic(path.join(T, 'fake.mjs'), FAKE, { within: T });
  const pids = new Set();
  const s = {
    T, pids,
    log: path.join(T, 'log.jsonl'),
    fake: path.join(T, 'fake.mjs'),
    stop: { root: T, path: stopFilePath(T) },
    args: (cfg) => [path.join(T, 'fake.mjs'), JSON.stringify({ log: path.join(T, 'log.jsonl'), who: 'child', ...cfg })],
    lines: () => (readPlainFile(s.log, { within: T }) ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
  };
  t.after(async () => {
    // A failed test may not have read the log yet: read it again, then kill each pid and each group it leads.
    for (const l of s.lines()) { pids.add(l.pid); if (l.grand) pids.add(l.grand); }
    // Only what is still alive: a pid that is gone may already be someone else's.
    for (const p of pids) {
      if (groupAlive(p)) { try { process.kill(-p, 'SIGKILL'); } catch { /* gone */ } }
      if (pidAlive(p)) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
    }
    rmTree(T, { within: T });
  });
  return s;
}

// Wait until the log holds a line that matches, and note every pid it names.
async function waitLog(s, pred, ms = 3000) {
  const until = Date.now() + ms;
  for (;;) {
    const lines = s.lines();
    for (const l of lines) { s.pids.add(l.pid); if (l.grand) s.pids.add(l.grand); }
    const hit = lines.find(pred);
    if (hit) return hit;
    if (Date.now() > until) assert.fail(`the log never matched: ${JSON.stringify(lines)}`);
    await sleep(20);
  }
}
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
// Every pid the test started is gone (a killed grandchild is reaped by the system a moment later).
async function allGone(s, pgid) {
  for (const l of s.lines()) { s.pids.add(l.pid); if (l.grand) s.pids.add(l.grand); }
  const until = Date.now() + 2000;
  while ([...s.pids].some(pidAlive) && Date.now() < until) await sleep(20);
  assert.deepEqual([...s.pids].filter(pidAlive), [], 'no process is left');
  if (pgid) assert.equal(groupAlive(pgid), false, 'the group is gone');
}
const start = (s, cfg, opts = {}) => {
  const h = startGroup(process.execPath, s.args(cfg), { cwd: s.T, env: { PATH: process.env.PATH }, limits: { wallMs: 60000 }, stop: s.stop, ...opts });
  if (h.pgid) s.pids.add(h.pgid);
  return h;
};
// A spawn that records each write to the program's standard input, in `events`, next to the test's own events.
const spySpawn = (events) => (...a) => {
  const c = spawn(...a);
  for (const m of ['write', 'end']) {
    const f = c.stdin[m].bind(c.stdin);
    c.stdin[m] = (...x) => { events.push([m, x[0] === undefined ? null : String(x[0])]); return f(...x); };
  }
  return c;
};

it('the waits are the spec\'s', () => {
  assert.deepEqual([INT_GRACE_MS, TERM_GRACE_MS, STOP_POLL_MS, STOP_KILL_MS, LEFTOVER_KILL_MS], [10000, 5000, 250, 1000, 1000]);
});

it('a normal exit: every output line, the stderr tail, the exit code; not stopped, not timed out', async (t) => {
  const s = sandbox(t);
  const got = [];
  const h = start(s, { out: 'one\ntwo\nlast-no-newline', err: 'oops\n', exit: 3 }, { onLine: (l) => got.push(l), input: 'hi' });
  assert.equal(h.ok, true);
  assert.ok(Number.isInteger(h.pgid) && h.pgid >= 2);
  const d = await h.done;
  assert.deepEqual(got, ['one', 'two', 'last-no-newline']);
  assert.equal(d.exitCode, 3);
  assert.equal(d.signal, null);
  assert.equal(d.stopped, false);
  assert.equal(d.stopBy, null);
  assert.equal(d.timedOut, false);
  assert.equal(d.lineOverflow, false);
  assert.equal(d.stderrTail, 'oops\n');
  assert.equal(d.startError, null);
  assert.ok(Number.isInteger(d.elapsedMs) && d.elapsedMs >= 0);
  await allGone(s, h.pgid);
});

it('the stderr tail keeps only the last 64 KiB', async (t) => {
  const s = sandbox(t);
  const h = start(s, { err: `${'a'.repeat(70 * 1024)}END`, exit: 0 });
  const d = await h.done;
  assert.equal(d.stderrTail.length, 64 * 1024);
  assert.ok(d.stderrTail.endsWith('aEND'));
  await allGone(s, h.pgid);
});

it('the stderr tail starts on a whole UTF-8 character', async (t) => {
  const s = sandbox(t);
  // 1 + 2 × 40000 + 3 bytes: the last 64 KiB start on the second byte of an é.
  const h = start(s, { err: `a${'é'.repeat(40000)}END`, exit: 0 });
  const d = await h.done;
  assert.ok(!d.stderrTail.includes('\uFFFD'), 'no broken character');
  assert.ok(d.stderrTail.endsWith('éEND') && d.stderrTail.startsWith('é'));
  assert.equal(Buffer.byteLength(d.stderrTail), 64 * 1024 - 1);
  await allGone(s, h.pgid);
});

it('a line over 16 MiB is dropped up to its line break, and done says lineOverflow', async (t) => {
  const s = sandbox(t);
  const got = [];
  const h = start(s, { out: 'before\n', bigOut: 20 * 1024 * 1024, then: 'tail\nnext', exit: 0 }, { onLine: (l) => got.push(l.length > 20 ? `long:${l.length}` : l) });
  const d = await h.done;
  assert.deepEqual(got, ['before', 'next']);
  assert.equal(d.lineOverflow, true);
  // And a 20 MiB line with no line break at all.
  const got2 = [];
  const h2 = start(s, { bigOut: 20 * 1024 * 1024, exit: 0 }, { onLine: (l) => got2.push(l.length) });
  const d2 = await h2.done;
  assert.deepEqual(got2, []);
  assert.equal(d2.lineOverflow, true);
  assert.equal(d2.exitCode, 0);
  await allGone(s, h2.pgid);
});

it('onSpawn gets the group id before the program reads its input; then the input comes and stdin closes', async (t) => {
  const s = sandbox(t);
  const marker = path.join(s.T, 'spawned');
  let seen = null;
  let spawnedAt = 0;
  const events = [];
  const h = start(s, { readInput: true, marker, exitOnEof: true }, {
    input: 'Zprompt', spawn: spySpawn(events),
    // It holds the start for 400 ms: input written before onSpawn would reach the program in that time.
    onSpawn: (pgid) => {
      seen = pgid;
      const until = Date.now() + 400;
      while (Date.now() < until) { /* hold */ }
      spawnedAt = Date.now();
      writeFileAtomic(marker, String(pgid), { within: s.T });
      events.push(['onSpawn', String(pgid)]);
    },
  });
  assert.deepEqual(events, [['onSpawn', String(h.pgid)], ['end', 'Zprompt']], 'the input is written once, after onSpawn');
  assert.equal(seen, h.pgid, 'onSpawn ran during the start, with the group id');
  const first = await waitLog(s, (l) => l.first !== undefined);
  assert.equal(first.first, 'Z'.charCodeAt(0));
  assert.equal(first.marker, true, 'onSpawn had run when the first byte arrived');
  assert.ok(first.t >= spawnedAt);
  assert.equal(first.pid, h.pgid, 'the program leads its own group');
  await waitLog(s, (l) => l.eof);
  const d = await h.done;
  assert.equal(d.exitCode, 0);
  await allGone(s, h.pgid);
});

it('onSpawn throws: the group is killed, nothing is written to it, and done answers startError', async (t) => {
  const s = sandbox(t);
  const marker = path.join(s.T, 'never');
  let handled = false;
  const events = [];
  const h = start(s, { readInput: true, marker, sleep: true }, {
    input: 'secret', spawn: spySpawn(events), onSpawn: () => { throw new Error('no record'); }, onHandle: () => { handled = true; },
  });
  assert.equal(h.ok, true);
  assert.deepEqual(events, [], 'nothing was written to its standard input');
  const d = await h.done;
  assert.match(d.startError, /onSpawn: no record/);
  assert.equal(d.signal, 'SIGKILL');
  assert.equal(handled, false, 'onHandle comes after onSpawn');
  assert.equal(s.lines().some((l) => l.first !== undefined || l.eof), false, 'no input reached it');
  await allGone(s, h.pgid);
});

it('onSpawn or onHandle must be synchronous: a returned promise, or a throw in onHandle, kills the group with no input', async (t) => {
  const s = sandbox(t);
  const cases = [
    [{ onSpawn: async () => {} }, /^onSpawn: onSpawn must be synchronous/],
    [{ onHandle: () => Promise.reject(new Error('later')) }, /^onHandle: onHandle must be synchronous/],
    [{ onHandle: () => { throw new Error('no handle'); } }, /^onHandle: no handle/],
  ];
  for (const [opts, why] of cases) {
    const events = [];
    const h = start(s, { readInput: true, sleep: true }, { input: 'secret', spawn: spySpawn(events), ...opts });
    assert.deepEqual(events, [], 'no input');
    const d = await h.done;
    assert.match(d.startError, why);
    assert.equal(d.signal, 'SIGKILL');
    await allGone(s, h.pgid);
  }
});

it('a program that cannot be started answers startError, and no onSpawn', async (t) => {
  const s = sandbox(t);
  let called = false;
  const h = startGroup(path.join(s.T, 'no-such-program'), [], { cwd: s.T, env: { PATH: process.env.PATH }, limits: { wallMs: 1000 }, stop: s.stop, onSpawn: () => { called = true; } });
  assert.equal(h.ok, true);
  assert.equal(h.pgid, null);
  const d = await h.done;
  assert.match(d.startError, /ENOENT/);
  assert.equal(called, false);
});

it('TC-42: at the wall time SIGINT, then SIGTERM, then SIGKILL reach the whole group; timedOut', async (t) => {
  const s = sandbox(t);
  const ignore = ['SIGINT', 'SIGTERM'];
  const h = start(s, { ignore, grand: { log: s.log, who: 'grand', ignore } }, { limits: { wallMs: 300 }, intGraceMs: 200, termGraceMs: 200 });
  await waitLog(s, (l) => l.who === 'grand' && l.ready);
  const d = await h.done;
  assert.equal(d.timedOut, true);
  assert.equal(d.stopped, false);
  assert.equal(d.stopBy, null);
  assert.equal(d.signal, 'SIGKILL');
  assert.ok(d.elapsedMs >= 700, `SIGKILL comes after both waits (${d.elapsedMs} ms)`);
  for (const who of ['child', 'grand']) assert.deepEqual(s.lines().filter((l) => l.who === who && l.sig).map((l) => l.sig), ignore, `${who} saw SIGINT then SIGTERM`);
  await allGone(s, h.pgid);
});

it('TC-42: a program that ignores only SIGINT ends at the SIGTERM', async (t) => {
  const s = sandbox(t);
  const h = start(s, { ignore: ['SIGINT'], sleep: true }, { limits: { wallMs: 300 }, intGraceMs: 200, termGraceMs: 5000 });
  await waitLog(s, (l) => l.ready);
  const d = await h.done;
  assert.equal(d.timedOut, true);
  assert.equal(d.signal, 'SIGTERM');
  assert.ok(d.elapsedMs < 2000, 'not left to the SIGKILL');
  assert.deepEqual(s.lines().filter((l) => l.sig).map((l) => l.sig), ['SIGINT']);
  await allGone(s, h.pgid);
});

it('TC-43: the stop file written mid-run ends the program and its `sleep 60` child within 2 s; stopped', async (t) => {
  const s = sandbox(t);
  const h = start(s, { sleep: true });
  const { grand } = await waitLog(s, (l) => l.grand);
  await waitLog(s, (l) => l.ready);
  assert.ok(pidAlive(grand));
  const at = Date.now();
  writeFileAtomic(s.stop.path, JSON.stringify({ on: true }), { within: s.T });
  const d = await h.done;
  assert.ok(Date.now() - at < 2000, `ended in ${Date.now() - at} ms`);
  assert.equal(d.stopped, true);
  assert.equal(d.stopBy, 'file');
  assert.equal(d.timedOut, false);
  assert.equal(d.signal, 'SIGTERM');
  await allGone(s, h.pgid);
});

it('TC-43: a stop file that is not JSON stops it too', async (t) => {
  const s = sandbox(t);
  const h = start(s, { sleep: true }, { stopPollMs: 50 });
  await waitLog(s, (l) => l.ready);
  writeFileAtomic(s.stop.path, 'not json', { within: s.T });
  const d = await h.done;
  assert.equal(d.stopped, true);
  assert.equal(d.stopBy, 'file');
  await allGone(s, h.pgid);
});

it('TC-43: the committed kill switch stops it (stopState reads both)', async (t) => {
  const s = sandbox(t);
  const h = start(s, { sleep: true }, { stopPollMs: 50 });
  await waitLog(s, (l) => l.ready);
  writeFileAtomic(path.join(s.T, '.sdlc', 'automation.json'), JSON.stringify({ steps: {}, kill: { on: true, reason: 'test' } }), { within: s.T });
  const d = await h.done;
  assert.equal(d.stopped, true);
  assert.equal(d.stopBy, 'kill-switch');
  await allGone(s, h.pgid);
});

it('TC-43: end(\'stop\') does the same; a program that ignores SIGTERM gets SIGKILL after STOP_KILL_MS', async (t) => {
  const s = sandbox(t);
  let got = null;
  const h = start(s, { ignore: ['SIGTERM'], sleep: true }, { stopKillMs: 200, onHandle: (x) => { got = x; } });
  assert.equal(got, h, 'onHandle gets the handle');
  await waitLog(s, (l) => l.ready);
  const at = Date.now();
  got.end('stop');
  const d = await h.done;
  assert.equal(d.stopped, true);
  assert.equal(d.stopBy, 'end');
  assert.equal(d.signal, 'SIGKILL');
  assert.ok(Date.now() - at >= 200);
  assert.deepEqual(s.lines().filter((l) => l.sig).map((l) => l.sig), ['SIGTERM']);
  await allGone(s, h.pgid);
});

it('a stop keeps its SIGKILL time when the first process exits during it (no new leftover wait)', async (t) => {
  const s = sandbox(t);
  // The program exits 400 ms after its SIGTERM; its grandchild ignores SIGTERM.
  const h = start(s, { termExitAfterMs: 400, grand: { log: s.log, who: 'grand', ignore: ['SIGTERM'] } }, { stopKillMs: 600, leftoverKillMs: 600 });
  await waitLog(s, (l) => l.who === 'grand' && l.ready);
  const at = Date.now();
  h.end('stop');
  const d = await h.done;
  const ms = Date.now() - at;
  assert.equal(d.exitCode, 143);
  assert.ok(ms >= 550 && ms < 950, `done ${ms} ms after the stop: the stop's SIGKILL at 600, not 400 + 600`);
  await allGone(s, h.pgid);
});

it('R11a: a child left in the group after the first process exits is ended, even one holding stdout open', async (t) => {
  for (const grandStdio of ['ignore', 'inherit']) {
    const s = sandbox(t);
    const h = start(s, { sleep: true, grandStdio, exit: 0, exitAfterMs: 100 });
    const { grand } = await waitLog(s, (l) => l.grand);
    const d = await h.done;
    assert.equal(d.exitCode, 0, grandStdio);
    assert.equal(d.stopped, false);
    assert.equal(pidAlive(grand), false, `${grandStdio}: the sleep is gone when done answers`);
    await allGone(s, h.pgid);
  }
});

it('R11a: a leftover that ignores SIGTERM gets SIGKILL', async (t) => {
  const s = sandbox(t);
  const h = start(s, { grand: { log: s.log, who: 'grand', ignore: ['SIGTERM'] }, exit: 0, exitAfterMs: 300 }, { leftoverKillMs: 200 });
  const { pid: grand } = await waitLog(s, (l) => l.who === 'grand' && l.ready);
  await h.done;
  assert.equal(pidAlive(grand), false);
  assert.deepEqual(s.lines().filter((l) => l.sig).map((l) => l.sig), ['SIGTERM']);
  await allGone(s, h.pgid);
});

it('groupAlive: true for a live group, false after the end, and false for 0, 1, -5 and non-numbers', async (t) => {
  const s = sandbox(t);
  const h = start(s, { sleep: true });
  await waitLog(s, (l) => l.ready);
  assert.equal(groupAlive(h.pgid), true);
  h.end('stop');
  await h.done;
  assert.equal(groupAlive(h.pgid), false);
  for (const bad of [0, 1, -5, 1.5, '42', null, undefined, NaN]) assert.equal(groupAlive(bad), false, String(bad));
  await allGone(s, h.pgid);
});

it('refused, starting nothing: Windows, a null or wrong stop path, a bad wall time or wait', async (t) => {
  const s = sandbox(t);
  const marker = path.join(s.T, 'started');
  const args = [s.fake, JSON.stringify({ log: marker, who: 'x' })];
  const base = { cwd: s.T, env: { PATH: process.env.PATH }, limits: { wallMs: 1000 }, stop: s.stop };
  const cases = [
    [{ platform: 'win32' }, /Windows/],
    [{ stop: { root: s.T, path: null } }, /stop\.path/],
    [{ stop: { root: s.T } }, /stop\.path/],
    [{ stop: null }, /stop\.path/],
    [{ stop: { root: s.T, path: path.join(os.tmpdir(), 'yad-autopilot-stop') } }, /not the stop file/],
    [{ stop: { root: os.tmpdir(), path: s.stop.path } }, /not the stop file/],
    [{ limits: { wallMs: 0 } }, /wallMs/],
    [{ limits: {} }, /wallMs/],
    [{ limits: null }, /wallMs/],
    [{ intGraceMs: -1 }, /intGraceMs/],
    [{ stopPollMs: 0 }, /stopPollMs/],
  ];
  let spawned = 0;
  for (const [opts, why] of cases) {
    const r = startGroup(process.execPath, args, { ...base, ...opts, onSpawn: () => { spawned++; } });
    assert.equal(r.ok, false, JSON.stringify(opts));
    assert.match(r.why, why);
    assert.equal(r.pgid, undefined);
  }
  assert.equal(startGroup('', [], base).ok, false);
  assert.equal(startGroup(process.execPath, 'x', base).ok, false);
  await sleep(200);
  assert.equal(spawned, 0);
  assert.equal(fs.existsSync(marker), false, 'no program ran');
});

// R11c: a runner in its own process, so its signals and its exit are real. It starts the fake (with a `sleep 60`
// child), prints the group id once the fake is ready, and prints done's answer at the end.
const RUNNER = `
import fs from 'node:fs';
const [proc, root, stopPath, fake, cfg, mode, more] = process.argv.slice(2);
const { startGroup } = await import(proc);
const count = () => ['SIGINT', 'SIGTERM', 'SIGHUP', 'exit'].reduce((n, e) => n + process.listenerCount(e), 0);
const base = count();
let handled = false;
// 'self:<ms>': the runner sends itself SIGTERM that long after the start.
if (mode.startsWith('self:')) setTimeout(() => process.kill(process.pid, 'SIGTERM'), Number(mode.slice(5)));
const h = startGroup(process.execPath, [fake, cfg], { cwd: root, env: { PATH: process.env.PATH }, limits: { wallMs: 60000 }, stop: { root, path: stopPath }, stopPollMs: 50, onHandle: () => { handled = true; }, ...JSON.parse(more) });
const during = count() - base;
const log = JSON.parse(cfg).log;
while (!(fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes('"ready"'))) await new Promise((r) => setTimeout(r, 20));
console.log(JSON.stringify({ pgid: h.pgid, handled, during }));
if (mode === 'exit') process.exit(7);
const d = await h.done;
console.log(JSON.stringify({ done: d, listeners: count() - base }));
`;
async function runRunner(t, mode, sig, cfg = { sleep: true }, more = {}) {
  const s = sandbox(t);
  const runner = path.join(s.T, 'runner.mjs');
  writeFileAtomic(runner, RUNNER, { within: s.T });
  const r = spawn(process.execPath, [runner, pathToFileURL(PROC).href, s.T, s.stop.path, s.fake, s.args(typeof cfg === 'function' ? cfg(s) : cfg)[1], mode, JSON.stringify(more)], { stdio: ['ignore', 'pipe', 'pipe'] });
  s.pids.add(r.pid);
  let out = '';
  r.stdout.on('data', (d) => { out += d; });
  const exited = new Promise((res) => r.on('close', (code, signal) => res({ code, signal })));
  const until = Date.now() + 5000;
  while (!out.includes('\n') && Date.now() < until) await sleep(20);
  const first = JSON.parse(out.split('\n')[0]);
  s.pids.add(first.pgid);
  const { grand } = await waitLog(s, (l) => l.grand);
  if (sig) { assert.equal(groupAlive(first.pgid), true); r.kill(sig); }
  const end = await exited;
  return { s, first, grand, end, last: out.trim().split('\n').length > 1 ? JSON.parse(out.trim().split('\n').at(-1)) : null };
}

for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  it(`R11c: ${sig} to the runner ends its group as a stop does, and the listeners are removed`, async (t) => {
    const { s, first, grand, end, last } = await runRunner(t, 'wait', sig);
    assert.equal(first.handled, true, 'onHandle got the handle');
    assert.equal(end.code, 0, 'the runner ends on its own once done answered');
    assert.equal(last.done.stopped, true);
    assert.equal(last.done.stopBy, `signal:${sig}`);
    assert.equal(first.during, 4, 'three signals and exit were listened to');
    assert.equal(last.listeners, 0, 'and all four removed');
    assert.equal(pidAlive(grand), false);
    await allGone(s, first.pgid);
  });
}

it('R11c: the runner\'s exit kills its group', async (t) => {
  const { s, first, grand, end } = await runRunner(t, 'exit', null);
  assert.equal(end.code, 7);
  await allGone(s, first.pgid);
  assert.equal(pidAlive(grand), false);
});

it('R11c: a runner signal while leftovers are being ended still stops, and brings their SIGKILL forward', async (t) => {
  // The program exits at 200 ms and leaves a grandchild that ignores SIGTERM; the leftover wait is 4 s. The runner
  // gets SIGTERM at 600 ms, during that wait.
  const cfg = (s) => ({ grand: { log: s.log, who: 'grand', ignore: ['SIGTERM'] }, exit: 0, exitAfterMs: 200 });
  const { s, first, grand, end, last } = await runRunner(t, 'self:600', null, cfg, { leftoverKillMs: 4000 });
  assert.equal(end.code, 0);
  assert.equal(last.done.exitCode, 0);
  assert.equal(last.done.stopped, true);
  assert.equal(last.done.stopBy, 'signal:SIGTERM');
  assert.ok(last.done.elapsedMs < 2000, `done at ${last.done.elapsedMs} ms, not at the 4 s leftover wait`);
  assert.equal(last.listeners, 0);
  assert.equal(pidAlive(grand), false);
  await allGone(s, first.pgid);
});
