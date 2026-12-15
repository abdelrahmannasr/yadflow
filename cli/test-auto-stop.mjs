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
