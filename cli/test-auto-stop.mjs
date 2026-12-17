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
    if (allowed.has(f) || f.startsWith('cli/auto/')) continue;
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
