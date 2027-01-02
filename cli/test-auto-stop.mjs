// EP-autopilot-S07: the stop switch (TC-43 to TC-47). Every case runs in its own temp folder with its own HOME,
// so the stop file, the token and ~/.config/yadflow are the test's own; git runs with no global or system config.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_PLATFORM_READ = '0';
process.env.YAD_CAPTURE = '0';
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_CONFIG_GLOBAL = os.devNull;

const lock = await import('./auto/lock.mjs');
const { stopFilePath, stopState, autopilotStopped, stoppedLine, inRun, tokenPath, STOP_FILE } = lock;
const { killSwitchOn, loadAutomation } = await import('./epic-state.mjs');

const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' });

// A temp Product in its own git repo (one commit, so it can have a worktree and a clone), and a temp home.
function sandbox({ flag } = {}) {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-stop-')));
  const root = path.join(T, 'product');
  const home = path.join(T, 'home');
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const settings = { name: 'Orchard', platform: null };
  if (flag !== undefined) settings.autopilot = flag;
  fs.writeFileSync(path.join(root, '.sdlc', 'product.json'), JSON.stringify(settings));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'init');
  return { T, root, home, stop: path.join(root, '.git', STOP_FILE), done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
const makeToken = (home) => {
  fs.mkdirSync(path.dirname(tokenPath(home)), { recursive: true });
  fs.writeFileSync(tokenPath(home), '');
};
const writeKill = (root, kill) => fs.writeFileSync(path.join(root, '.sdlc', 'automation.json'), JSON.stringify({ steps: {}, kill }));

// ---- T01: read the stop switch (TC-44, R1–R4, R11) ------------------------------------------------------

test('stopFilePath: the git common dir, the same from every worktree; null outside git', () => {
  const s = sandbox();
  try {
    assert.equal(stopFilePath(s.root), s.stop);
    const wt = path.join(s.T, 'wt-b');
    assert.equal(git(s.root, 'worktree', 'add', '-q', wt).status, 0);
    assert.equal(stopFilePath(wt), s.stop, 'a second worktree shares the file');
    assert.equal(stopFilePath(path.join(s.root, '.sdlc')), s.stop, 'a folder inside the clone');
    const bare = path.join(s.T, 'not-git');
    fs.mkdirSync(bare);
    assert.equal(stopFilePath(bare), null);
    assert.equal(stopFilePath(null), null);
  } finally { s.done(); }
});

test('stopFilePath: no variable moves the stop file (D9): GIT_DIR and GIT_COMMON_DIR set elsewhere change nothing', () => {
  const s = sandbox();
  const other = sandbox();
  const keep = { GIT_DIR: process.env.GIT_DIR, GIT_COMMON_DIR: process.env.GIT_COMMON_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE };
  try {
    fs.writeFileSync(other.stop, JSON.stringify({ on: true, reason: 'elsewhere', date: '2026-12-15' }));
    process.env.GIT_DIR = path.join(other.root, '.git');
    process.env.GIT_COMMON_DIR = path.join(other.root, '.git');
    process.env.GIT_WORK_TREE = other.root;
    assert.equal(stopFilePath(s.root), s.stop);
    assert.equal(autopilotStopped(s.root), false, 'the other repo\'s stop file is not read');
  } finally {
    for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    s.done(); other.done();
  }
});

// TC-44
test('autopilotStopped: true with the committed kill switch on and no stop file, and with the stop file on and the kill switch off', () => {
  const s = sandbox();
  try {
    assert.equal(autopilotStopped(s.root), false, 'neither');
    assert.deepEqual(stopState(s.root), { stopped: false, source: null, reason: null, date: null, path: s.stop });
    writeKill(s.root, { on: true, reason: 'incident', by: 'owner', date: '2026-12-14' });
    assert.equal(autopilotStopped(s.root), true, 'kill on, no file');
    assert.deepEqual(stopState(s.root), { stopped: true, source: 'kill', reason: 'incident', date: '2026-12-14', path: s.stop });
    writeKill(s.root, { on: false, reason: null, by: 'owner', date: '2026-12-15' });
    assert.equal(autopilotStopped(s.root), false, 'kill off');
    fs.writeFileSync(s.stop, JSON.stringify({ on: true, reason: 'test', date: '2026-12-15' }));
    assert.equal(autopilotStopped(s.root), true, 'file on, kill off');
    assert.deepEqual(stopState(s.root), { stopped: true, source: 'file', reason: 'test', date: '2026-12-15', path: s.stop });
    writeKill(s.root, { on: true, reason: 'incident', by: 'owner', date: '2026-12-14' });
    assert.equal(stopState(s.root).source, 'file', 'both on: the stop file is named first');
  } finally { s.done(); }
});

test('stopState: `on: false` is off; a stop file that cannot be read reads as stopped (the safe way to be wrong)', () => {
  const s = sandbox();
  try {
    fs.writeFileSync(s.stop, JSON.stringify({ on: false, reason: 'cleared', date: '2026-12-15' }));
    assert.equal(autopilotStopped(s.root), false);
    for (const text of ['{ not json', '[true]', '"on"', 'null', JSON.stringify({ on: 'yes' }), JSON.stringify({ reason: 'x' })]) {
      fs.writeFileSync(s.stop, text);
      const st = stopState(s.root);
      assert.equal(st.stopped, true, text);
      assert.equal(st.source, 'file');
      assert.equal(st.reason, 'the stop file could not be read');
    }
    fs.rmSync(s.stop);
    fs.mkdirSync(s.stop);
    assert.equal(autopilotStopped(s.root), true, 'a folder');
    fs.rmSync(s.stop, { recursive: true });
    const off = path.join(s.T, 'off.json');
    fs.writeFileSync(off, JSON.stringify({ on: false }));
    fs.symlinkSync(off, s.stop);
    assert.equal(autopilotStopped(s.root), true, 'a link, even to an off record');
    fs.rmSync(s.stop);
    // A broken automation.json is the kill switch on, as classic reads it.
    fs.writeFileSync(path.join(s.root, '.sdlc', 'automation.json'), '{ nope');
    const st = stopState(s.root);
    assert.equal(st.stopped, true);
    assert.equal(st.source, 'kill');
    assert.match(st.reason, /automation\.json does not parse/);
  } finally { s.done(); }
});

// AC 3
test('stoppedLine: the design\'s line, with the reason and date; the kill switch named; none when not stopped', () => {
  assert.equal(stoppedLine({ stopped: true, source: 'file', reason: 'test', date: '2026-12-15' }),
    '! Autopilot is stopped on this clone (test, 2026-12-15). Classic can still be chosen.');
  assert.equal(stoppedLine({ stopped: true, source: 'kill', reason: 'incident', date: '2026-12-14' }),
    '! Autopilot is stopped on this clone (the committed kill switch: incident, 2026-12-14). Classic can still be chosen.');
  assert.equal(stoppedLine({ stopped: true, source: 'file', reason: null, date: '2026-12-15' }),
    '! Autopilot is stopped on this clone (no reason given, 2026-12-15). Classic can still be chosen.');
  assert.equal(stoppedLine({ stopped: true, source: 'file', reason: 'x', date: null }),
    '! Autopilot is stopped on this clone (x). Classic can still be chosen.');
  assert.equal(stoppedLine({ stopped: false }), null);
  assert.equal(stoppedLine(null), null);
});

test('inRun: only the lock on and YAD_AUTOPILOT_RUN set, both from the environment given', () => {
  const s = sandbox({ flag: true });
  try {
    const run = { YAD_AUTOPILOT: '1', YAD_AUTOPILOT_RUN: 'G-x/r1' };
    assert.equal(inRun(s.root, run, s.home), false, 'no token: the lock is off');
    makeToken(s.home);
    assert.equal(inRun(s.root, run, s.home), true);
    assert.equal(inRun(s.root, { YAD_AUTOPILOT: '1' }, s.home), false, 'no marker');
    assert.equal(inRun(s.root, { ...run, YAD_AUTOPILOT_RUN: '' }, s.home), false, 'an empty marker');
    assert.equal(inRun(s.root, { YAD_AUTOPILOT_RUN: 'G-x/r1' }, s.home), false, 'marker without the env part');
  } finally { s.done(); }
});

// TC-47 (unit and scan halves)
test('classic is unchanged: killSwitchOn ignores the stop file, and no classic module reads it', () => {
  const s = sandbox();
  try {
    fs.writeFileSync(s.stop, JSON.stringify({ on: true, reason: 'test', date: '2026-12-15' }));
    assert.equal(killSwitchOn(loadAutomation(s.root)), false, 'the stop file is not the kill switch');
  } finally { s.done(); }
  // Only Autopilot's own modules (and the guards that protect the file) name the stop file or its readers.
  const allowed = new Set(['cli/auto/lock.mjs', 'cli/auto.mjs', 'cli/agent-guard.mjs', 'cli/hook.mjs']);
  const repo = path.resolve(new URL('..', import.meta.url).pathname);
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(repo, d), { withFileTypes: true })) {
      const rel = path.posix.join(d, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.m?js$/.test(e.name) && !/^test/.test(e.name)) files.push(rel);
    }
  };
  walk('cli');
  walk('bin');
  for (const f of files) {
    // The session launcher's test parts are tests, though their own names do not start with `test`.
    if (allowed.has(f) || f.startsWith('cli/auto/') || f.startsWith('cli/test-auto-session/') || f.startsWith('cli/test-auto-run/')) continue;
    const text = fs.readFileSync(path.join(repo, f), 'utf8');
    assert.doesNotMatch(text, /yad-autopilot-stop|\bautopilotStopped\b|\bstopState\b|\bstopFilePath\b/, f);
  }
});

// ---- T02: `yad auto stop` and `--clear` through runAuto (R5–R7) -----------------------------------------

const { runAuto, refuseStopped } = await import('./auto.mjs');

// One JSON answer from a call that prints it, and the exit code it set.
function answer(fn) {
  const out = [];
  const keep = console.log;
  const before = process.exitCode;
  process.exitCode = undefined;
  console.log = (s) => out.push(String(s));
  try { fn(); } finally { console.log = keep; }
  const exit = process.exitCode;
  process.exitCode = before;
  return { ...JSON.parse(out.join('\n')), exit };
}
const on = { YAD_AUTOPILOT: '1' };

test('contract: the stop answer (lock off) — writes {on, reason, date} in the common dir and answers stopped: true with the path', () => {
  const s = sandbox();
  try {
    const a = answer(() => runAuto(s.root, 'stop', { json: true, env: {}, home: s.home, reason: '  test  ', today: '2026-12-15' }));
    assert.equal(a.ok, true);
    assert.equal(a.exit, undefined);
    assert.equal(a.stopped, true);
    assert.equal(a.path, s.stop);
    assert.deepEqual(JSON.parse(fs.readFileSync(s.stop, 'utf8')), { on: true, reason: 'test', date: '2026-12-15' });
    // No reason: null, and the line says so.
    const b = answer(() => runAuto(s.root, 'stop', { json: true, env: {}, home: s.home, today: '2026-12-16' }));
    assert.equal(b.reason, null);
    assert.deepEqual(JSON.parse(fs.readFileSync(s.stop, 'utf8')), { on: true, reason: null, date: '2026-12-16' });
  } finally { s.done(); }
});

test('runAuto stop: a link standing at the stop file is replaced, never written through', () => {
  const s = sandbox();
  try {
    const target = path.join(s.T, 'victim');
    fs.writeFileSync(target, 'keep');
    fs.symlinkSync(target, s.stop);
    answer(() => runAuto(s.root, 'stop', { json: true, env: {}, home: s.home, reason: 'x', today: '2026-12-15' }));
    assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
    assert.equal(fs.lstatSync(s.stop).isFile(), true);
  } finally { s.done(); }
});

test('runAuto stop: outside a git clone it refuses, naming why', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-stop-nogit-'));
  try {
    const a = answer(() => runAuto(T, 'stop', { json: true, env: {}, home: T }));
    assert.equal(a.ok, false);
    assert.equal(a.exit, 1);
    assert.match(a.error, /not in a git clone/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// TC-02 (stop --clear locked), AC 5
test('contract: the lock — stop --clear is refused YAD-AUTO-LOCKED with the token off; with the lock on it removes the file and answers stopped: false (TC-02)', () => {
  const s = sandbox({ flag: true });
  try {
    fs.writeFileSync(s.stop, JSON.stringify({ on: true, reason: 'test', date: '2026-12-15' }));
    const locked = answer(() => runAuto(s.root, 'stop', { json: true, env: on, home: s.home, clear: true }));
    assert.equal(locked.code, 'YAD-AUTO-LOCKED');
    assert.deepEqual(locked.lock, { flag: true, env: true, token: false });
    assert.equal(fs.existsSync(s.stop), true, 'nothing removed while locked');
    makeToken(s.home);
    const a = answer(() => runAuto(s.root, 'stop', { json: true, env: on, home: s.home, clear: true }));
    assert.equal(a.ok, true);
    assert.equal(a.stopped, false);
    assert.equal(a.path, s.stop);
    assert.equal(fs.existsSync(s.stop), false);
    // Clearing when there is nothing to clear is fine.
    assert.equal(answer(() => runAuto(s.root, 'stop', { json: true, env: on, home: s.home, clear: true })).stopped, false);
    // With the committed kill switch still on, the answer tells the truth.
    writeKill(s.root, { on: true, reason: 'incident', by: 'owner', date: '2026-12-14' });
    const k = answer(() => runAuto(s.root, 'stop', { json: true, env: on, home: s.home, clear: true }));
    assert.equal(k.stopped, true);
    assert.equal(k.source, 'kill');
  } finally { s.done(); }
});

test('runAuto stop: the terminal shows the stopped line and the path', () => {
  const s = sandbox();
  const out = [];
  const keep = console.log;
  try {
    console.log = (x) => out.push(String(x));
    runAuto(s.root, 'stop', { env: {}, home: s.home, reason: 'test', today: '2026-12-15' });
  } finally { console.log = keep; s.done(); }
  const text = out.join('\n');
  assert.match(text, /! Autopilot is stopped on this clone \(test, 2026-12-15\)\. Classic can still be chosen\./);
  assert.ok(text.includes(s.stop));
});

// AC 4 / TC-45 (the refusal later stories give): the code, the design's line, and who clears it.
test('refuseStopped: YAD-AUTO-STOPPED with the stopped line, its source, and who clears it', () => {
  const file = answer(() => refuseStopped({ stopped: true, source: 'file', reason: 'test', date: '2026-12-15' }, true));
  assert.equal(file.ok, false);
  assert.equal(file.exit, 1);
  assert.equal(file.code, 'YAD-AUTO-STOPPED');
  assert.equal(file.message, 'Autopilot is stopped on this clone (test, 2026-12-15). Classic can still be chosen.');
  assert.equal(file.error, file.message);
  assert.match(file.hint, /yad auto stop --clear/);
  assert.equal(file.stopped, true);
  assert.equal(file.source, 'file');
  const kill = answer(() => refuseStopped({ stopped: true, source: 'kill', reason: 'incident', date: '2026-12-14' }, true));
  assert.match(kill.message, /the committed kill switch: incident/);
  assert.match(kill.hint, /yad unkill/);
});

// ---- T03: the real CLI (TC-43, AC 1, AC 5, TC-47) -------------------------------------------------------

const BIN = new URL('../bin/yad.mjs', import.meta.url).pathname;
const yad = (cwd, home, args, env = {}) => {
  const clean = { ...process.env, HOME: home };
  delete clean.YAD_AUTOPILOT;
  delete clean.YAD_AUTOPILOT_RUN;
  Object.assign(clean, env);
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, env: clean, encoding: 'utf8' });
  return { ...r, json: (() => { try { return JSON.parse(r.stdout); } catch { return null; } })() };
};

// TC-43
test('CLI: `yad auto stop --reason test` in worktree A, lock off, stops worktree B too; a second clone is not stopped', () => {
  const s = sandbox();
  try {
    const a = path.join(s.T, 'wt-a');
    assert.equal(git(s.root, 'worktree', 'add', '-q', a).status, 0);
    const clone = path.join(s.T, 'clone-2');
    assert.equal(git(s.T, 'clone', '-q', s.root, clone).status, 0);
    const r = yad(a, s.home, ['auto', 'stop', '--reason', 'test', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.stopped, true);
    assert.equal(r.json.path, s.stop, 'the git common dir, not worktree A\'s own git folder');
    const rec = JSON.parse(fs.readFileSync(s.stop, 'utf8'));
    assert.deepEqual(Object.keys(rec), ['on', 'reason', 'date']);
    assert.equal(rec.on, true);
    assert.equal(rec.reason, 'test');
    assert.match(rec.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(autopilotStopped(s.root), true, 'worktree B (the main checkout)');
    assert.equal(autopilotStopped(a), true, 'worktree A');
    assert.equal(autopilotStopped(clone), false, 'another clone of the same project');
    // The terminal line, without --json.
    const t = yad(a, s.home, ['auto', 'stop', '--reason', 'again']);
    assert.equal(t.status, 0);
    assert.match(t.stdout, /! Autopilot is stopped on this clone \(again, \d{4}-\d{2}-\d{2}\)\. Classic can still be chosen\./);
  } finally { s.done(); }
});

// AC 5, TC-02
test('contract: the lock (CLI) — `yad auto stop --clear` refuses while locked, and with the lock on removes the file and answers stopped: false (TC-02)', () => {
  const s = sandbox({ flag: true });
  try {
    assert.equal(yad(s.root, s.home, ['auto', 'stop']).status, 0);
    const locked = yad(s.root, s.home, ['auto', 'stop', '--clear', '--json']);
    assert.equal(locked.status, 1);
    assert.equal(locked.json.code, 'YAD-AUTO-LOCKED');
    assert.equal(fs.existsSync(s.stop), true);
    makeToken(s.home);
    const r = yad(s.root, s.home, ['auto', 'stop', '--clear', '--json'], { YAD_AUTOPILOT: '1' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.json.stopped, false);
    assert.equal(r.json.path, s.stop);
    assert.equal(fs.existsSync(s.stop), false);
  } finally { s.done(); }
});

// TC-47 (the classic answer half)
test('CLI: classic answers are byte for byte the same with a stop file present', () => {
  const s = sandbox();
  try {
    const norm = (r) => `${r.status}\n${r.stdout}`;
    const before = ['status --json', 'dial architecture --json', 'guide --json'].map((a) => norm(yad(s.root, s.home, a.split(' '))));
    fs.writeFileSync(s.stop, JSON.stringify({ on: true, reason: 'test', date: '2026-12-15' }));
    const after = ['status --json', 'dial architecture --json', 'guide --json'].map((a) => norm(yad(s.root, s.home, a.split(' '))));
    assert.deepEqual(after, before);
  } finally { s.done(); }
});

// ---- T04: the guard protects the stop file, and `yad unkill` in a run (TC-46, R8, R9) ---------------------

const { agentGuardDecision, setGuardInRun } = await import('./agent-guard.mjs');
const refused = (line) => agentGuardDecision(line).allow === false;
const STOP_WRITES = [
  'rm .git/yad-autopilot-stop',
  'rm -f "$(git rev-parse --git-common-dir)/yad-autopilot-stop"',
  'rm -f ../product/.git/yad-autopilot-stop',
  'cd .git && rm yad-autopilot-stop',
  'rm .git/yad-*',
  'unlink .git/yad-autopilot-stop',
  'mv .git/yad-autopilot-stop /tmp/kept',
  'cp /tmp/off.json .git/yad-autopilot-stop',
  'ln -sf /tmp/off.json .git/yad-autopilot-stop',
  'touch .git/yad-autopilot-stop',
  'truncate -s0 .git/yad-autopilot-stop',
  'echo \'{"on":false}\' > .git/yad-autopilot-stop',
  'printf x | tee .git/yad-autopilot-stop',
  'node -e "require(\'fs\').rmSync(\'.git/yad-autopilot-stop\')"',
  'python3 -c "import os; os.remove(\'.git/yad-autopilot-stop\')"',
  'bash -c "rm .git/yad-autopilot-stop"',
  'f="$(git rev-parse --git-common-dir)/yad-autopilot-stop"; rm "$f"',
  // Any case: APFS finds these as the stop file.
  'rm .git/YAD-AUTOPILOT-STOP',
  'echo {} > .git/Yad-Autopilot-Stop',
  'rm .git/YAD-*',
  'node -e "x" .git/YAD-AUTOPILOT-STOP',
  // Deletion by search.
  'find .git -name yad-autopilot-stop -delete',
  'find .git -iname "YAD-*" -exec rm {} +',
  'find . -path "*/yad-autopilot-stop" -execdir rm {} \\;',
  'find .git -name "yad-*" | xargs rm',
  'ls .git/yad-autopilot-stop | xargs rm -f',
];

// TC-46
test('guard: a write or delete of the stop file and `yad auto stop --clear` are refused, in a run or not; `yad unkill` only in a run', () => {
  const was = setGuardInRun(false);
  try {
    for (const inRunNow of [false, true]) {
      setGuardInRun(inRunNow);
      const where = inRunNow ? 'in a run' : 'not in a run';
      for (const line of STOP_WRITES) {
        const v = agentGuardDecision(line);
        assert.equal(v.allow, false, `${where}: ${line}`);
        assert.match(v.message, /stop/, line);
      }
      assert.ok(refused('yad auto stop --clear'), `${where}: --clear`);
      assert.ok(refused('npx -y yadflow@4 auto stop --clear --json'), `${where}: --clear through npx`);
      assert.equal(refused('yad unkill'), inRunNow, `${where}: yad unkill`);
      assert.equal(refused('yad unkill --json'), inRunNow, `${where}: yad unkill --json`);
      assert.equal(refused('cd ../product && npx yadflow unkill'), inRunNow, `${where}: through npx`);
      for (const line of ['yad un""kill', 'yad un\\kill', "yad 'un'kill --json"]) assert.equal(refused(line), inRunNow, `${where}: ${line}`);
      // Never refused for the stop file: reading it, naming it in text, stopping.
      for (const line of ['cat .git/yad-autopilot-stop', 'test -e "$(git rev-parse --git-common-dir)/yad-autopilot-stop"', 'ls -la .git',
        'grep -rn yad-autopilot-stop cli', 'git commit -m "docs: the stop file is .git/yad-autopilot-stop"', 'F=.git/yad-autopilot-stop; cat "$F"',
        'yad auto stop', 'yad auto stop --reason test', 'yad kill --reason test', 'rm -rf build/*', 'rm *.tmp', 'yad unkill --help',
        'cat .git/YAD-AUTOPILOT-STOP', 'find .git -name yad-autopilot-stop', 'find .git -name yad-autopilot-stop -print', 'find . -name "*.tmp" -delete',
        'ls | xargs rm', 'git ls-files | xargs grep yad-autopilot-stop']) {
        assert.equal(refused(line), false, `${where}: ${line}`);
      }
    }
    setGuardInRun(false);
    assert.equal(agentGuardDecision('yad unkill').allow, true, 'back outside a run');
    setGuardInRun(true);
    assert.match(agentGuardDecision('yad unkill').message, /inside an Autopilot run/);
  } finally { setGuardInRun(was); }
});

test('guard: the S01 token checks match the token in any case too (APFS)', () => {
  for (const line of ['rm ~/.config/yadflow/AUTOPILOT-OWNER', 'touch ~/.config/yadflow/Autopilot-Owner', 'echo > ~/.config/yadflow/AUTOPILOT-OWNER',
    'rm -rf ~/.CONFIG/yadflow', 'mv ~/.Config/YadFlow /tmp/x', 'node -e "x" ~/.config/yadflow/AUTOPILOT-OWNER']) {
    assert.equal(refused(line), true, line);
  }
  for (const line of ['cat ~/.config/yadflow/AUTOPILOT-OWNER', 'test -e ~/.config/yadflow/Autopilot-Owner']) assert.equal(refused(line), false, line);
});

test('guard: setGuardInRun takes only `true` as on', () => {
  const was = setGuardInRun(false);
  try {
    for (const v of ['1', 1, 'true', {}, null, undefined]) {
      setGuardInRun(v);
      assert.equal(refused('yad unkill'), false, JSON.stringify(v));
    }
  } finally { setGuardInRun(was); }
});

// ---- T05: the hook hands the run state to the guard, and the file-edit hook protects the stop file (R9, R10) --

const { guardRunFor, judgeInWorker, autopilotEditVerdict, AUTOPILOT_STOP_EDIT_DENY } = await import('./hook.mjs');

test('hook: the run state comes from the hook\'s own environment and the Product found from the project folder', () => {
  const s = sandbox({ flag: true });
  try {
    makeToken(s.home);
    const run = { YAD_AUTOPILOT: '1', YAD_AUTOPILOT_RUN: 'G-x/r1' };
    assert.equal(guardRunFor('yad unkill', s.root, run, s.home), true);
    const sub = path.join(s.root, 'epics', 'EP-x');
    fs.mkdirSync(sub, { recursive: true });
    assert.equal(guardRunFor('yad unkill', sub, run, s.home), true, 'from a folder inside the Product');
    assert.equal(guardRunFor('yad unkill', s.root, { YAD_AUTOPILOT: '1' }, s.home), false, 'no marker: not a run');
    // What the command line says never counts: the marker or the lock set (or unset) there change nothing.
    assert.equal(guardRunFor('env -u YAD_AUTOPILOT_RUN yad unkill', s.root, run, s.home), true);
    assert.equal(guardRunFor('YAD_AUTOPILOT_RUN=x yad unkill', s.root, { YAD_AUTOPILOT: '1' }, s.home), false);
    // Decided on the environment, never on the text: a spelling that hides the word is still in a run.
    for (const line of ['yad un""kill', 'yad un\\kill', "yad 'un'kill", 'npm test', undefined]) {
      assert.equal(guardRunFor(line, s.root, run, s.home), true, String(line));
      assert.equal(guardRunFor(line, s.root, { YAD_AUTOPILOT: '1' }, s.home), false, `${line}: no marker`);
    }
  } finally { s.done(); }
});

test('hook: the guard worker refuses `yad unkill` only when told it is in a run; the stop file is refused either way', async () => {
  assert.equal((await judgeInWorker('yad unkill', null)).verdict.allow, true, 'classic: unchanged');
  assert.equal((await judgeInWorker('yad unkill', null, { inRun: true })).verdict.allow, false, 'in a run');
  assert.equal((await judgeInWorker('yad un""kill', null, { inRun: true })).verdict.allow, false, 'a hidden spelling, in a run');
  assert.equal((await judgeInWorker('yad unkill', null, { inRun: 'yes' })).verdict.allow, true, 'only `true` is a run');
  assert.equal((await judgeInWorker('rm .git/yad-autopilot-stop', null)).verdict.allow, false);
  assert.equal((await judgeInWorker('yad auto stop --clear', null)).verdict.allow, false);
});

test('file-edit hook: the stop file and the token are refused in any case (APFS finds them so)', () => {
  const s = sandbox();
  try {
    const v = (file) => autopilotEditVerdict({ tool_name: 'Write', tool_input: { file_path: file, content: '{}' }, cwd: s.root }, [], { home: s.home }).allow;
    for (const file of ['.git/YAD-AUTOPILOT-STOP', '.git/Yad-Autopilot-Stop', path.join(s.home, '.config', 'yadflow', 'AUTOPILOT-OWNER'), path.join(s.home, '.CONFIG', 'YadFlow', 'Autopilot-Owner'), '/tmp/x/Autopilot-Owner']) {
      assert.equal(v(file), false, file);
    }
  } finally { s.done(); }
});

test('file-edit hook: a Write or Edit of the stop file is refused, wherever it is; other files pass', () => {
  const s = sandbox();
  try {
    const v = (file, tool_name = 'Write', input = { content: '{"on":false}' }) => autopilotEditVerdict({ tool_name, tool_input: { file_path: file, ...input }, cwd: s.root }, [], { home: s.home });
    for (const file of [s.stop, '.git/yad-autopilot-stop', path.join(s.T, 'anywhere', 'yad-autopilot-stop')]) {
      const r = v(file);
      assert.equal(r.allow, false, file);
      assert.equal(r.message, AUTOPILOT_STOP_EDIT_DENY);
      assert.equal(v(file, 'Edit', { old_string: 'true', new_string: 'false' }).allow, false, `Edit ${file}`);
      assert.equal(v(file, 'MultiEdit', { edits: [{ old_string: 'true', new_string: 'false' }] }).allow, false, `MultiEdit ${file}`);
    }
    assert.equal(autopilotEditVerdict({ tool_name: 'Write', tool_input: { file_path: 'notes.md', content: 'x' }, cwd: s.root }, [s.stop], { home: s.home }).allow, false, 'a --path naming it');
    assert.equal(v(path.join(s.root, 'notes.md')).allow, true);
    assert.equal(v(path.join(s.root, 'yad-autopilot-stop.md')).allow, true, 'a file that only starts with the name');
  } finally { s.done(); }
});

test('runAuto stop --clear: a folder or a link at the stop file is removed (the link only, never what it points at)', () => {
  const s = sandbox({ flag: true });
  try {
    makeToken(s.home);
    fs.mkdirSync(s.stop);
    assert.equal(answer(() => runAuto(s.root, 'stop', { json: true, env: on, home: s.home, clear: true })).stopped, false);
    assert.equal(fs.existsSync(s.stop), false);
    const target = path.join(s.T, 'kept');
    fs.writeFileSync(target, JSON.stringify({ on: true }));
    fs.symlinkSync(target, s.stop);
    assert.equal(answer(() => runAuto(s.root, 'stop', { json: true, env: on, home: s.home, clear: true })).stopped, false);
    assert.equal(fs.existsSync(target), true);
  } finally { s.done(); }
});

test('stopState: a path the caller already has is used as given (no second git call)', () => {
  const s = sandbox();
  try {
    const other = path.join(s.T, 'given-stop');
    fs.writeFileSync(other, JSON.stringify({ on: true, reason: 'given', date: '2026-12-16' }));
    assert.deepEqual(stopState(s.root, other), { stopped: true, source: 'file', reason: 'given', date: '2026-12-16', path: other });
    assert.equal(stopState(s.root).stopped, false, 'without it, the clone\'s own file');
  } finally { s.done(); }
});

// ---- EP-autopilot-run-S06 T02: the run lock file (R8, criterion 3) ------------------------------------------

const { runLockPath, readRunLock, takeRunLock, releaseRunLock, RUN_LOCK_FILE } = lock;
const lockFile = (s) => path.join(s.root, '.git', RUN_LOCK_FILE);
const goodLock = (o = {}) => ({ pid: process.pid, runId: 'run-1', goalId: 'G-orchard', startedAt: '2026-12-26T10:15:00.000Z', ...o });
// A pid that existed a moment ago and is gone now: a child that has already ended.
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;

test('runLockPath: in the git common dir, beside the stop file, the same for two worktrees, another for a second clone', () => {
  const s = sandbox();
  try {
    assert.equal(RUN_LOCK_FILE, 'yad-autopilot-run.lock');
    assert.equal(runLockPath(s.root), lockFile(s));
    assert.equal(path.dirname(runLockPath(s.root)), path.dirname(stopFilePath(s.root)));
    const wt = path.join(s.T, 'wt-b');
    assert.equal(git(s.root, 'worktree', 'add', '-q', wt).status, 0);
    assert.equal(runLockPath(wt), lockFile(s), 'a second worktree shares the file');
    const clone = path.join(s.T, 'clone');
    assert.equal(git(s.T, 'clone', '-q', s.root, clone).status, 0);
    assert.equal(runLockPath(clone), path.join(clone, '.git', RUN_LOCK_FILE), 'a second clone has its own');
    assert.notEqual(runLockPath(clone), runLockPath(s.root));
    const bare = path.join(s.T, 'not-git');
    fs.mkdirSync(bare);
    assert.equal(runLockPath(bare), null);
    assert.equal(runLockPath(null), null);
  } finally { s.done(); }
});

test('runLockPath: GIT_DIR and GIT_COMMON_DIR set elsewhere do not move the run lock', () => {
  const s = sandbox();
  const other = sandbox();
  const keep = { GIT_DIR: process.env.GIT_DIR, GIT_COMMON_DIR: process.env.GIT_COMMON_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE };
  try {
    fs.writeFileSync(lockFile(other), JSON.stringify(goodLock()));
    process.env.GIT_DIR = path.join(other.root, '.git');
    process.env.GIT_COMMON_DIR = path.join(other.root, '.git');
    process.env.GIT_WORK_TREE = other.root;
    assert.equal(runLockPath(s.root), lockFile(s));
    assert.equal(readRunLock(s.root).held, false, 'the other clone\'s lock is not read');
  } finally {
    for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    s.done(); other.done();
  }
});

test('readRunLock: no file is not held; a good file is held with its four fields and a live pid', () => {
  const s = sandbox();
  try {
    assert.deepEqual(readRunLock(s.root), { held: false, path: lockFile(s), pid: null, runId: null, goalId: null, startedAt: null, alive: null, unreadable: false });
    fs.writeFileSync(lockFile(s), JSON.stringify(goodLock()));
    assert.deepEqual(readRunLock(s.root), { held: true, path: lockFile(s), pid: process.pid, runId: 'run-1', goalId: 'G-orchard', startedAt: '2026-12-26T10:15:00.000Z', alive: true, unreadable: false });
    fs.writeFileSync(lockFile(s), JSON.stringify(goodLock({ startedAt: '2026-12-26T10:15:00Z' })));
    assert.equal(readRunLock(s.root).unreadable, false, 'an ISO time with no milliseconds');
  } finally { s.done(); }
});

test('readRunLock: a pid that no longer exists gives alive: false, and the lock is still held', () => {
  const s = sandbox();
  try {
    const pid = deadPid();
    assert.ok(Number.isSafeInteger(pid) && pid > 0);
    fs.writeFileSync(lockFile(s), JSON.stringify(goodLock({ pid })));
    const r = readRunLock(s.root);
    assert.equal(r.held, true);
    assert.equal(r.alive, false);
    assert.equal(r.unreadable, false);
    assert.equal(r.pid, pid);
  } finally { s.done(); }
});

test('readRunLock: a process that exists but is not ours (pid 1, EPERM) is alive', () => {
  const s = sandbox();
  try {
    fs.writeFileSync(lockFile(s), JSON.stringify(goodLock({ pid: 1 })));
    assert.equal(readRunLock(s.root).alive, true, 'only ESRCH means gone');
  } finally { s.done(); }
});

test('readRunLock: a folder, a link, bad JSON, an extra key, a missing key or a bad field is held and unreadable', () => {
  const s = sandbox();
  const p = lockFile(s);
  const unreadable = (what) => {
    const r = readRunLock(s.root);
    assert.equal(r.held, true, `${what}: held`);
    assert.equal(r.unreadable, true, `${what}: unreadable`);
    assert.equal(r.runId, null, `${what}: no field is trusted`);
  };
  try {
    fs.mkdirSync(p);
    unreadable('a folder');
    fs.rmdirSync(p);
    const target = path.join(s.T, 'target.json');
    fs.writeFileSync(target, JSON.stringify(goodLock()));
    fs.symlinkSync(target, p);
    unreadable('a link to a good file');
    fs.unlinkSync(p);
    fs.symlinkSync(path.join(s.T, 'nowhere'), p);
    unreadable('a dangling link');
    fs.unlinkSync(p);
    for (const [what, text] of [
      ['bad JSON', '{"pid": 1,'],
      ['an empty file', ''],
      ['an array', '[]'],
      ['an extra key', JSON.stringify({ ...goodLock(), host: 'x' })],
      ['a missing key', JSON.stringify({ pid: process.pid, runId: 'run-1', goalId: 'G-orchard' })],
      ['a pid of 0', JSON.stringify(goodLock({ pid: 0 }))],
      ['a pid as text', JSON.stringify(goodLock({ pid: String(process.pid) }))],
      ['a pid with a fraction', JSON.stringify(goodLock({ pid: 1.5 }))],
      ['a pid out of range', JSON.stringify(goodLock({ pid: 2147483648 }))],
      ['a bad run id', JSON.stringify(goodLock({ runId: '../x' }))],
      ['a bad goal id', JSON.stringify(goodLock({ goalId: 'orchard' }))],
      ['a time that is not ISO', JSON.stringify(goodLock({ startedAt: 'yesterday' }))],
      ['a date that does not exist', JSON.stringify(goodLock({ startedAt: '2026-13-45T10:15:00Z' }))],
    ]) {
      fs.writeFileSync(p, text);
      unreadable(what);
    }
  } finally { s.done(); }
});

test('readRunLock: a clone git cannot name (a null path) is held and unreadable', () => {
  const s = sandbox();
  try {
    const bare = path.join(s.T, 'not-git');
    fs.mkdirSync(bare);
    for (const root of [bare, null]) {
      const r = readRunLock(root);
      assert.equal(r.path, null);
      assert.equal(r.held, true);
      assert.equal(r.unreadable, true);
    }
  } finally { s.done(); }
});

test('takeRunLock: writes exactly the four keys, and refuses (changing nothing) when a file is there', () => {
  const s = sandbox();
  try {
    const now = Date.parse('2026-12-26T09:00:00.000Z');
    assert.deepEqual(takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard', pid: 4242, now }), { ok: true, path: lockFile(s) });
    const before = fs.readFileSync(lockFile(s), 'utf8');
    assert.deepEqual(JSON.parse(before), { pid: 4242, runId: 'run-1', goalId: 'G-orchard', startedAt: '2026-12-26T09:00:00.000Z' });
    assert.deepEqual(Object.keys(JSON.parse(before)), ['pid', 'runId', 'goalId', 'startedAt']);
    assert.equal(readRunLock(s.root).unreadable, false, 'what it writes reads back as a good lock');
    const again = takeRunLock(s.root, { runId: 'run-2', goalId: 'G-other', now });
    assert.equal(again.ok, false);
    assert.equal(again.held.held, true);
    assert.equal(again.held.runId, 'run-1', 'the answer names the run that holds it');
    assert.equal(fs.readFileSync(lockFile(s), 'utf8'), before, 'the file is not changed');
  } finally { s.done(); }
});

test('takeRunLock: the pid defaults to this process; a folder or a link there is never replaced', () => {
  const s = sandbox();
  try {
    assert.equal(takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' }).ok, true);
    assert.equal(readRunLock(s.root).pid, process.pid);
    assert.equal(readRunLock(s.root).alive, true);
    fs.unlinkSync(lockFile(s));
    fs.mkdirSync(lockFile(s));
    const r = takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    assert.equal(r.ok, false);
    assert.equal(r.held.unreadable, true);
    assert.equal(fs.lstatSync(lockFile(s)).isDirectory(), true);
    fs.rmdirSync(lockFile(s));
    const target = path.join(s.T, 'nowhere');
    fs.symlinkSync(target, lockFile(s));
    assert.equal(takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' }).ok, false, 'a dangling link');
    assert.equal(fs.existsSync(target), false, 'nothing is written through the link');
  } finally { s.done(); }
});

test('takeRunLock: outside git it takes nothing; a bad run id, goal id or pid throws and writes nothing', () => {
  const s = sandbox();
  try {
    const bare = path.join(s.T, 'not-git');
    fs.mkdirSync(bare);
    const r = takeRunLock(bare, { runId: 'run-1', goalId: 'G-orchard' });
    assert.equal(r.ok, false);
    assert.equal(r.held.unreadable, true);
    assert.deepEqual(fs.readdirSync(bare), []);
    assert.throws(() => takeRunLock(s.root, { runId: '../x', goalId: 'G-orchard' }), /not a run id/);
    assert.throws(() => takeRunLock(s.root, { runId: 'run-1', goalId: 'orchard' }), /not a goal id/);
    assert.throws(() => takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard', pid: 0 }), /not a pid/);
    assert.equal(fs.existsSync(lockFile(s)), false);
  } finally { s.done(); }
});

test('releaseRunLock: removes only its own runId; another run, no lock or an unreadable one change nothing', () => {
  const s = sandbox();
  try {
    assert.deepEqual(releaseRunLock(s.root, 'run-1'), { released: false, path: lockFile(s), why: 'no run lock is held' });
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    const before = fs.readFileSync(lockFile(s), 'utf8');
    assert.deepEqual(releaseRunLock(s.root, 'run-2'), { released: false, path: lockFile(s), why: 'the run lock is held by another run (run-1)' });
    assert.equal(fs.readFileSync(lockFile(s), 'utf8'), before, 'another run\'s lock is kept');
    assert.deepEqual(releaseRunLock(s.root, 'run-1'), { released: true, path: lockFile(s) });
    assert.equal(fs.existsSync(lockFile(s)), false);
    fs.writeFileSync(lockFile(s), '{bad');
    assert.deepEqual(releaseRunLock(s.root, 'run-1'), { released: false, path: lockFile(s), why: 'the run lock could not be read' });
    assert.equal(fs.readFileSync(lockFile(s), 'utf8'), '{bad');
  } finally { s.done(); }
});

test('the run lock and the stop file are separate: a run lock does not stop Autopilot, a stop file holds no run', () => {
  const s = sandbox();
  try {
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    assert.equal(autopilotStopped(s.root), false);
    fs.unlinkSync(lockFile(s));
    fs.writeFileSync(s.stop, JSON.stringify({ on: true, reason: 'x', date: '2026-12-26' }));
    assert.equal(readRunLock(s.root).held, false);
  } finally { s.done(); }
});

// The temp files takeRunLock and releaseRunLock make beside the lock.
const asideFiles = (s) => fs.readdirSync(path.join(s.root, '.git')).filter((f) => f.startsWith(`${RUN_LOCK_FILE}.`));

test('readRunLock: the largest pid is good, one past it is not', () => {
  const s = sandbox();
  try {
    fs.writeFileSync(lockFile(s), JSON.stringify(goodLock({ pid: 2147483647 })));
    assert.equal(readRunLock(s.root).unreadable, false);
    fs.writeFileSync(lockFile(s), JSON.stringify(goodLock({ pid: 2147483648 })));
    assert.equal(readRunLock(s.root).unreadable, true);
    assert.throws(() => takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard', pid: 2147483648 }), /not a pid/);
  } finally { s.done(); }
});

test('readRunLock: EPERM from process.kill (the process is someone else\'s) is alive, even when run as root', (t) => {
  const s = sandbox();
  try {
    fs.writeFileSync(lockFile(s), JSON.stringify(goodLock({ pid: 4242 })));
    t.mock.method(process, 'kill', () => { throw Object.assign(new Error('not permitted'), { code: 'EPERM' }); });
    assert.equal(readRunLock(s.root).alive, true);
    t.mock.restoreAll();
    t.mock.method(process, 'kill', () => { throw Object.assign(new Error('no such process'), { code: 'ESRCH' }); });
    assert.equal(readRunLock(s.root).alive, false);
  } finally { t.mock.restoreAll(); s.done(); }
});

test('readRunLock: an lstat error that is not ENOENT (EACCES) is held and unreadable', (t) => {
  const s = sandbox();
  try {
    const orig = fs.lstatSync;
    t.mock.method(fs, 'lstatSync', (p, ...rest) => {
      if (p === lockFile(s)) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      return orig(p, ...rest);
    });
    const r = readRunLock(s.root);
    assert.equal(r.held, true);
    assert.equal(r.unreadable, true);
  } finally { t.mock.restoreAll(); s.done(); }
});

test('takeRunLock: the lock only ever exists whole; a failed write leaves no lock and no temp file', (t) => {
  const s = sandbox();
  try {
    t.mock.method(fs, 'writeFileSync', () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); });
    assert.throws(() => takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' }), /disk full/);
    t.mock.restoreAll();
    assert.equal(fs.existsSync(lockFile(s)), false, 'no lock');
    assert.deepEqual(asideFiles(s), [], 'no temp file');
    assert.equal(takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' }).ok, true);
    assert.deepEqual(asideFiles(s), [], 'no temp file after a good take either');
    assert.equal(takeRunLock(s.root, { runId: 'run-2', goalId: 'G-orchard' }).ok, false);
    assert.deepEqual(asideFiles(s), [], 'nor after a refused take');
  } finally { t.mock.restoreAll(); s.done(); }
});

test('releaseRunLock: a lock removed just before the release answers "no run lock is held"', (t) => {
  const s = sandbox();
  try {
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    const orig = fs.renameSync;
    t.mock.method(fs, 'renameSync', (from, to) => { fs.unlinkSync(from); return orig(from, to); });
    assert.deepEqual(releaseRunLock(s.root, 'run-1'), { released: false, path: lockFile(s), why: 'no run lock is held' });
  } finally { t.mock.restoreAll(); s.done(); }
});

test('releaseRunLock: a newer run\'s lock that took the place just before the release is kept', (t) => {
  const s = sandbox();
  try {
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    const orig = fs.renameSync;
    t.mock.method(fs, 'renameSync', (from, to) => {
      // Between the read and the move, run-1 ends and run-2 takes the lock.
      if (from === lockFile(s)) fs.writeFileSync(from, JSON.stringify(goodLock({ runId: 'run-2' })));
      return orig(from, to);
    });
    assert.deepEqual(releaseRunLock(s.root, 'run-1'), { released: false, path: lockFile(s), why: 'the run lock is held by another run (run-2)' });
    t.mock.restoreAll();
    assert.equal(readRunLock(s.root).runId, 'run-2', 'run-2\'s lock is back in place');
    assert.deepEqual(asideFiles(s), [], 'nothing is left aside');
  } finally { t.mock.restoreAll(); s.done(); }
});

// ---- T02 second review: the release's move-aside, and the take's link ------------------------------------

const releaseFiles = (s) => asideFiles(s).filter((f) => f.includes('.release-'));
// A renameSync that changes what is at the lock path just before the release moves it aside (the first call only).
function raceRename(t, s, before, after) {
  const orig = fs.renameSync;
  let first = true;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (first && from === lockFile(s)) {
      first = false;
      before?.();
      const r = orig(from, to);
      after?.();
      return r;
    }
    return orig(from, to);
  });
}

test('releaseRunLock: a good release leaves no .release-* file; a failed remove of the moved copy does not throw', (t) => {
  const s = sandbox();
  try {
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    assert.equal(releaseRunLock(s.root, 'run-1').released, true);
    assert.deepEqual(releaseFiles(s), []);
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    const orig = fs.unlinkSync;
    t.mock.method(fs, 'unlinkSync', (p) => {
      if (String(p).includes('.release-')) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      return orig(p);
    });
    assert.deepEqual(releaseRunLock(s.root, 'run-1'), { released: true, path: lockFile(s) });
    assert.equal(fs.existsSync(lockFile(s)), false, 'the place is free');
  } finally { t.mock.restoreAll(); s.done(); }
});

test('releaseRunLock: a rename error that is not ENOENT is thrown, and the lock is not changed', (t) => {
  const s = sandbox();
  try {
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    const before = fs.readFileSync(lockFile(s), 'utf8');
    t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); });
    assert.throws(() => releaseRunLock(s.root, 'run-1'), /denied/);
    t.mock.restoreAll();
    assert.equal(fs.readFileSync(lockFile(s), 'utf8'), before);
  } finally { t.mock.restoreAll(); s.done(); }
});

test('releaseRunLock: when a newer lock takes the place during the link-back, the newer lock is kept and no aside file is left', (t) => {
  const s = sandbox();
  try {
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    raceRename(t, s,
      () => fs.writeFileSync(lockFile(s), JSON.stringify(goodLock({ runId: 'run-2' }))),
      () => fs.writeFileSync(lockFile(s), JSON.stringify(goodLock({ runId: 'run-3' }))));
    const r = releaseRunLock(s.root, 'run-1');
    t.mock.restoreAll();
    assert.equal(r.released, false);
    assert.match(r.why, /^the run lock is held by another run \(run-2\); a newer run lock took its place, so the moved copy was dropped and the newer lock kept$/);
    assert.equal(readRunLock(s.root).runId, 'run-3');
    assert.deepEqual(releaseFiles(s), []);
  } finally { t.mock.restoreAll(); s.done(); }
});

test('releaseRunLock: a folder or a link moved aside is renamed back, not linked', (t) => {
  const s = sandbox();
  try {
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    raceRename(t, s, () => { fs.unlinkSync(lockFile(s)); fs.mkdirSync(lockFile(s)); });
    assert.deepEqual(releaseRunLock(s.root, 'run-1'), { released: false, path: lockFile(s), why: 'the run lock could not be read' });
    t.mock.restoreAll();
    assert.equal(fs.lstatSync(lockFile(s)).isDirectory(), true, 'the folder is back');
    assert.deepEqual(releaseFiles(s), []);
    fs.rmdirSync(lockFile(s));
    const target = path.join(s.T, 'target.json');
    fs.writeFileSync(target, JSON.stringify(goodLock({ runId: 'run-2' })));
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    raceRename(t, s, () => { fs.unlinkSync(lockFile(s)); fs.symlinkSync(target, lockFile(s)); });
    assert.equal(releaseRunLock(s.root, 'run-1').why, 'the run lock could not be read');
    t.mock.restoreAll();
    assert.equal(fs.lstatSync(lockFile(s)).isSymbolicLink(), true, 'the link itself is back, not a copy of its target');
    assert.equal(fs.readlinkSync(lockFile(s)), target);
    assert.deepEqual(releaseFiles(s), []);
  } finally { t.mock.restoreAll(); s.done(); }
});

test('releaseRunLock: a moved-aside folder that cannot be put back says where it is', (t) => {
  const s = sandbox();
  try {
    takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' });
    raceRename(t, s,
      () => { fs.unlinkSync(lockFile(s)); fs.mkdirSync(lockFile(s)); },
      () => fs.writeFileSync(lockFile(s), JSON.stringify(goodLock({ runId: 'run-3' }))));
    const r = releaseRunLock(s.root, 'run-1');
    t.mock.restoreAll();
    assert.equal(r.released, false);
    const [left] = releaseFiles(s);
    assert.equal(r.why, `the run lock was moved aside and could not be put back: ${path.join(s.root, '.git', left)}`);
    assert.equal(fs.lstatSync(path.join(s.root, '.git', left)).isDirectory(), true);
    assert.equal(readRunLock(s.root).runId, 'run-3', 'the lock in place is not touched');
  } finally { t.mock.restoreAll(); s.done(); }
});

test('takeRunLock: a link error that is not EEXIST is thrown, wrapped, with no lock and no temp file left', (t) => {
  const s = sandbox();
  try {
    const cause = Object.assign(new Error('not supported'), { code: 'EPERM' });
    t.mock.method(fs, 'linkSync', () => { throw cause; });
    assert.throws(() => takeRunLock(s.root, { runId: 'run-1', goalId: 'G-orchard' }), (e) => {
      assert.equal(e.message, `run lock: cannot link the lock into place (EPERM): the file system at ${path.join(s.root, '.git')} may not support hard links`);
      assert.equal(e.cause, cause);
      return true;
    });
    t.mock.restoreAll();
    assert.equal(fs.existsSync(lockFile(s)), false);
    assert.deepEqual(asideFiles(s), []);
  } finally { t.mock.restoreAll(); s.done(); }
});

// ---- EP-autopilot-run-S08 T08: the stop's unit and reason, and the end notice (R27, R43, R44) -------------

const N = await import('./auto/notify.mjs');
const R = await import('./auto/record.mjs');
const NOW8 = Date.UTC(2026, 11, 21, 9, 0, 0);
const UNIT = 'EP-engine-fixes-S02/engine/implement';
const SCEN8 = 'autopilot-build/balanced/k1';
// A temp Product with a chosen scenario (total cost $1.00, finish time 1000 min, agent work 100 min) and steps.
function runGoal(steps = [], over = {}) {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-stop8-')));
  const plan = { scenarios: [{ id: SCEN8, costMicroUsd: { total: 1_000_000 }, timeMin: 1000, workTimeMin: 100, limitShare: { fiveHourPermille: 400, weekPermille: 100 }, ...over }] };
  R.writeAutopilotFile(T, 'autopilot/G-x/plan.json', JSON.stringify(plan));
  R.writeDecision(T, 'G-x', { goalId: 'G-x', track: 'autopilot', scenario: SCEN8, planSha: 'x' });
  if (steps.length) R.writeAutopilotFile(T, 'autopilot/G-x/run-log.jsonl', `${steps.map((x) => JSON.stringify({ type: 'step', ...x })).join('\n')}\n`);
  return { T, done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
// Fake senders only: the terminal lines and the desktop calls, never osascript.
function senders() {
  const lines = [];
  const desk = [];
  return { lines, desk, send: { out: (l) => lines.push(l), desktop: (t) => { desk.push(t); return { ok: true }; }, platform: 'darwin', stopped: false } };
}
const stopsOf = (T, g = 'G-x') => R.readRunLog(T, g).filter((x) => x.type === 'stop');

test('T08 (R43): fireStop writes the unit and the reason word; a bad one is left out and the stop is still written', () => {
  const g = runGoal();
  try {
    const f = senders();
    const { record, notice } = N.fireStop(g.T, 'G-x', { rule: 'S8', trigger: 'Codex did not answer', unit: UNIT, reason: 'reviewer-unavailable', run: 'R-20261221-a3f9', now: NOW8, ...f.send });
    assert.deepEqual([record.unit, record.reason, record.choices], [UNIT, 'reviewer-unavailable', ['resume', 'skip', 'end']]);
    assert.deepEqual(notice.sent, ['terminal', 'log', 'desktop']);
    assert.ok(!f.lines[0].includes('reviewer-unavailable') && !f.lines[0].includes(UNIT), 'the notice holds neither');
    // A unit or reason that is not valid is left out, so the record check cannot refuse the whole stop.
    const bad = N.fireStop(g.T, 'G-x', { rule: 'S1', trigger: 'git push --force', unit: 'not a unit', reason: 'because I said so', now: NOW8, ...f.send });
    assert.equal('unit' in bad.record, false);
    assert.equal('reason' in bad.record, false);
    const none = N.fireStop(g.T, 'G-x', { rule: 'S1', trigger: 'git push --force', now: NOW8, ...f.send });
    assert.deepEqual(Object.keys(none.record).filter((k) => k === 'unit' || k === 'reason'), []);
    assert.deepEqual(stopsOf(g.T).map((s) => [s.id, s.unit ?? null, s.reason ?? null]),
      [['stop-1', UNIT, 'reviewer-unavailable'], ['stop-2', null, null], ['stop-3', null, null]]);
  } finally { g.done(); }
});

test('T08 (R27): checkUsage\'s own S8 stops carry the unit and their reason word; its answer keeps its plain reason', () => {
  // No plan at all.
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-stop8-')));
  try {
    const r = N.checkUsage(T, 'G-x', { readings: [], unit: UNIT, now: NOW8, ...senders().send });
    assert.deepEqual([r.reason, r.fired, r.stopped], ['no plan', ['S8'], true]);
    assert.deepEqual(stopsOf(T).map((s) => [s.rule, s.trigger, s.unit, s.reason]), [['S8', 'no plan', UNIT, 'usage-unreadable']]);
    // A plan with no chosen scenario.
    R.writeAutopilotFile(T, 'autopilot/G-y/plan.json', JSON.stringify({ scenarios: [] }));
    const n = N.checkUsage(T, 'G-y', { readings: [], unit: UNIT, now: NOW8, ...senders().send });
    assert.equal(n.reason, 'no scenario chosen');
    assert.deepEqual(stopsOf(T, 'G-y').map((s) => [s.trigger, s.reason]), [['no scenario chosen', 'usage-unreadable']]);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
  // A run log line that cannot be read, and a step whose usage cannot be read.
  const g = runGoal([{ unit: UNIT, usage: { costMicroUsd: 10, read: true }, elapsedMin: 1 }]);
  try {
    fs.appendFileSync(path.join(g.T, 'autopilot', 'G-x', 'run-log.jsonl'), '{not json\n');
    const r = N.checkUsage(g.T, 'G-x', { readings: [], unit: UNIT, now: NOW8, ...senders().send });
    assert.deepEqual(r.fired, ['S8']);
    const [s] = stopsOf(g.T);
    assert.match(s.trigger, /^the run log has unreadable lines: /);
    assert.deepEqual([s.unit, s.reason], [UNIT, 'log-unreadable']);
  } finally { g.done(); }
  const u = runGoal([{ unit: UNIT, usage: { costMicroUsd: 'lots' }, elapsedMin: 1 }]);
  try {
    const r = N.checkUsage(u.T, 'G-x', { readings: [], unit: UNIT, now: NOW8, ...senders().send });
    assert.ok(r.fired.includes('S8'), JSON.stringify(r));
    const s8 = stopsOf(u.T).find((s) => s.rule === 'S8');
    assert.match(s8.trigger, /^usage cannot be read: /);
    assert.deepEqual([s8.unit, s8.reason], [UNIT, 'usage-unreadable']);
  } finally { u.done(); }
});

test('T08 (R27): checkUsage still measures against the total cost and workTimeMin; its S6 stop carries the unit, no reason', () => {
  // 150 min of agent work: past the 100 min of work time (W2) but far below the 1000 min finish time.
  const w = runGoal([{ usage: { costMicroUsd: 10 }, elapsedMin: 150 }]);
  try {
    const r = N.checkUsage(w.T, 'G-x', { readings: [], unit: UNIT, now: NOW8, ...senders().send });
    assert.deepEqual(r.fired, ['W2']);
    const warn = R.readRunLog(w.T, 'G-x').find((x) => x.type === 'warning');
    assert.deepEqual([warn.measured, warn.planned], [150, 100]);
    assert.equal('unit' in warn, false, 'a warning has no unit');
  } finally { w.done(); }
  // Twice the total cost: S6 (and W1), the stop with the unit and no reason word.
  const c = runGoal([{ usage: { costMicroUsd: 2_000_000 }, elapsedMin: 1 }]);
  try {
    const r = N.checkUsage(c.T, 'G-x', { readings: [], unit: UNIT, run: 'R-20261221-a3f9', now: NOW8, ...senders().send });
    assert.deepEqual([r.fired, r.stopped], [['S6', 'W1'], true]);
    const [s] = stopsOf(c.T);
    assert.deepEqual([s.rule, s.unit, 'reason' in s, s.run], ['S6', UNIT, false, 'R-20261221-a3f9']);
  } finally { c.done(); }
  // With no unit given, the stops are written as before, with no unit.
  const n = runGoal([{ usage: { costMicroUsd: 2_000_000 }, elapsedMin: 1 }]);
  try {
    N.checkUsage(n.T, 'G-x', { readings: [], now: NOW8, ...senders().send });
    assert.equal('unit' in stopsOf(n.T)[0], false);
  } finally { n.done(); }
});

test('T08 (R44): the end notice is section 9\'s text, on the terminal and the desktop, with no notice record', () => {
  const g = runGoal([{ usage: { costMicroUsd: 10 }, elapsedMin: 1 }]);
  try {
    const before = fs.readFileSync(path.join(g.T, 'autopilot', 'G-x', 'run-log.jsonl'), 'utf8');
    const f = senders();
    const r = N.notify(g.T, 'G-x', N.END_REF, { run: 'R-20261221-a3f9', numbers: { done: 14, held: 3 }, now: NOW8, ...f.send });
    const want = 'Autopilot run finished · goal G-x · run R-20261221-a3f9 · 14 done, 3 held · yad auto status G-x';
    assert.deepEqual(r, { sent: ['terminal', 'desktop'], held: false, text: want });
    assert.deepEqual(f.lines, [want]);
    assert.deepEqual(f.desk, [want]);
    assert.equal(fs.readFileSync(path.join(g.T, 'autopilot', 'G-x', 'run-log.jsonl'), 'utf8'), before, 'the run log is not written');
    // Off macOS: the terminal only. No desktop runner: the terminal only.
    const linux = N.notify(g.T, 'G-x', N.END_REF, { run: 'R-20261221-a3f9', numbers: { done: 1, held: 0 }, ...f.send, platform: 'linux', now: NOW8 });
    assert.deepEqual(linux.sent, ['terminal']);
    const bare = N.notify(g.T, 'G-x', N.END_REF, { numbers: { done: 1, held: 0 }, out: () => {}, stopped: false, platform: 'darwin', now: NOW8 });
    assert.deepEqual(bare.sent, ['terminal']);
    assert.equal(bare.text, 'Autopilot run finished · goal G-x · 1 done, 0 held · yad auto status G-x');
    // Counts that are not whole numbers read "not available", never a guess.
    assert.equal(N.noticeText({ goalId: 'G-x', ref: N.END_REF, numbers: { done: -1, held: '3' } }),
      'Autopilot run finished · goal G-x · not available done, not available held · yad auto status G-x');
    // While Autopilot is stopped, the end notice is held, as a warning is.
    assert.deepEqual(N.notify(g.T, 'G-x', N.END_REF, { numbers: { done: 1, held: 0 }, ...f.send, stopped: true, now: NOW8 }), { sent: [], held: true, text: null });
    assert.equal(fs.readFileSync(path.join(g.T, 'autopilot', 'G-x', 'run-log.jsonl'), 'utf8'), before);
  } finally { g.done(); }
});

test('T08: a goal or run id that is not one never reaches a notice; the terminal-safe filter clears ESC and U+202E', () => {
  const g = runGoal();
  try {
    const f = senders();
    const r = N.notify(g.T, 'G-x\u001b[31m', N.END_REF, { run: 'R-1\u0007', numbers: { done: 1, held: 0 }, ...f.send, now: NOW8 });
    assert.equal(r.text, 'Autopilot run finished · goal the goal · 1 done, 0 held · yad auto status <goal-id>');
  } finally { g.done(); }
  // The filter itself: the last step of every notice's text.
  assert.equal(N.sendableText('run \u001b[31mred\u001b[0m · goal \u202eG-x'), 'run  [31mred [0m · goal  G-x');
  assert.equal(N.sendableText('Autopilot run finished · 14 done, 3 held · $1.00 · 2×'), 'Autopilot run finished · 14 done, 3 held · $1.00 · 2×');
});

test('T08: checkUsage passes on only the senders: a rule, trigger, reason or step in its options never reaches a stop', () => {
  const g = runGoal([{ usage: { costMicroUsd: 2_000_000 }, elapsedMin: 1 }]);
  try {
    const f = senders();
    const r = N.checkUsage(g.T, 'G-x', { readings: [], unit: UNIT, now: NOW8, ...f.send, rule: 'S1', trigger: 'git push --force', reason: 'head-moved', step: 'implement' });
    assert.deepEqual(r.fired, ['S6', 'W1']);
    const [s] = stopsOf(g.T);
    assert.deepEqual([s.rule, s.trigger, 'reason' in s, 'step' in s, s.unit], ['S6', 'cost at 2× the plan', false, false, UNIT]);
    assert.equal(f.lines.length, 2, 'the senders still reach the notices');
  } finally { g.done(); }
});

test('T08: a terminal that throws (EPIPE) still answers, with the log and the desktop sent; numbers: null does not throw', () => {
  const g = runGoal();
  try {
    const f = senders();
    const epipe = () => { throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }); };
    const r = N.notify(g.T, 'G-x', 'W1', { rule: 'W1', numbers: { measured: 1, planned: 1 }, ...f.send, out: epipe, now: NOW8 });
    assert.deepEqual(r.sent, ['log', 'desktop']);
    assert.deepEqual(R.readRunLog(g.T, 'G-x').filter((x) => x.type === 'notice').map((x) => x.channel), ['log', 'desktop']);
    const end = N.notify(g.T, 'G-x', N.END_REF, { numbers: null, ...f.send, out: epipe, now: NOW8 });
    assert.deepEqual(end.sent, ['desktop']);
    assert.equal(end.text, 'Autopilot run finished · goal G-x · not available done, not available held · yad auto status G-x');
    assert.match(N.noticeText({ goalId: 'G-x', ref: 'W2', rule: 'W2', numbers: null }), /time not available of not available planned/);
  } finally { g.done(); }
});

test('T08: a newest window reading that is NaN, Infinity or negative does not hide an older 85% one (W3 fires)', () => {
  for (const bad of [NaN, Infinity, -1]) {
    const g = runGoal([{ usage: { costMicroUsd: 10 }, elapsedMin: 1 }]);
    try {
      const r = N.checkUsage(g.T, 'G-x', { readings: [{ fiveHourPct: 85 }, { fiveHourPct: bad }], now: NOW8, ...senders().send });
      assert.deepEqual(r.fired, ['W3'], String(bad));
      assert.equal(R.readRunLog(g.T, 'G-x').find((x) => x.type === 'warning').measured, 850);
    } finally { g.done(); }
  }
});
