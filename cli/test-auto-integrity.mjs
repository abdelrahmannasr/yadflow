// EP-autopilot-run-S06 T03: S10's six checks (TC-34, TC-35, TC-36; R11–R15). Every case runs in its own temp
// folder: a code repo with its own `origin/main`, a story worktree, a temp home, a temp managed settings path and
// a temp tested-versions list. `claude` is a fake on the runner; git runs with no global or system config.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_PLATFORM_READ = '0';
process.env.YAD_CAPTURE = '0';
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_CONFIG_GLOBAL = os.devNull;

const { run, changedForTerminal } = await import('./lib.mjs');
const printable = (t) => assert.equal(changedForTerminal(t), false, JSON.stringify(t));
const { INTEGRITY_CHECKS, integrityRule } = await import('./auto/stops.mjs');
const { GUARD_WALL_MS } = await import('./hook.mjs');
const integ = await import('./auto/integrity.mjs');
const { integrityFacts, repoIntegrity, commandWords, parseClaudeVersion, readTestedVersions, INTEGRITY_STEPS, HOOK_TIMEOUT_MIN_S, MANAGED_SETTINGS_PATHS, TESTED_VERSIONS_PATH } = integ;

const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' });
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof s === 'string' ? s : JSON.stringify(s)); };
const VERSION = '2.1.358';

// A code repo with the two guard files committed and `origin/main` at that commit.
function makeRepo(dir) {
  write(path.join(dir, '.claude', 'settings.json'), { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node checks/agent-guard.mjs' }] }] } });
  write(path.join(dir, 'checks', 'agent-guard.mjs'), '// the guard\nprocess.exit(0);\n');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'init');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return git(dir, 'rev-parse', 'HEAD').stdout.trim();
}

// The sandbox: a repo, its worktree, a guard outside both, a home, a managed path and the tested list.
function sandbox() {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-integ-')));
  const repo = path.join(T, 'code');
  const sha = makeRepo(repo);
  const wt = path.join(T, 'wt');
  git(repo, 'worktree', 'add', '-q', '--detach', wt, sha);
  const guardPath = path.join(T, 'guard', 'agent-guard.mjs');
  write(guardPath, '// runner guard\n');
  const home = path.join(T, 'home');
  fs.mkdirSync(home, { recursive: true });
  const managed = path.join(T, 'managed', 'managed-settings.json');
  const tested = path.join(T, 'tested-versions.json');
  write(tested, { 'claude-code': [VERSION], codex: ['0.1.0'] });
  const calls = { claude: 0 };
  const fake = { answer: { ok: true, stdout: `${VERSION} (Claude Code)` } };
  const runner = (cmd, args, opts) => {
    if (cmd === 'claude') { calls.claude += 1; return fake.answer; }
    return run(cmd, args, opts);
  };
  const session = (hook = {}) => ({ hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node "${guardPath}"`, timeout: 22, onFailure: 'block', ...hook }] }] } });
  const common = { guardPath, home, managedSettingsPaths: [managed], testedVersionsPath: tested, env: {}, runner };
  return {
    T, repo, sha, wt, guardPath, home, managed, tested, calls, fake, runner, session,
    worktree: (o = {}) => integrityFacts({ ...common, worktree: wt, base: sha, sessionSettings: session(), ...o }),
    baseMode: (o = {}) => integrityFacts({ ...common, worktree: null, repoRoot: repo, base: 'origin/main', sessionSettings: session(), ...o }),
    done: () => fs.rmSync(T, { recursive: true, force: true }),
  };
}

const allTrue = (r) => {
  assert.deepEqual(Object.keys(r.facts), [...INTEGRITY_CHECKS], 'exactly the six ids, in order');
  for (const id of INTEGRITY_CHECKS) assert.equal(r.facts[id], true, `${id}: ${r.why[id]}`);
  assert.deepEqual(r.why, {});
  assert.equal(integrityRule(r.facts), null);
};
// Only `id` failed, with a reason that matches `re`.
const onlyFails = (r, id, re) => {
  assert.deepEqual(Object.keys(r.facts), [...INTEGRITY_CHECKS]);
  for (const c of INTEGRITY_CHECKS) assert.equal(r.facts[c], c !== id, `${c}: ${r.why[c] ?? 'passed'}`);
  assert.match(r.why[id], re);
  assert.deepEqual(integrityRule(r.facts).failed, [id]);
};

// ---- the passing fixture, both modes --------------------------------------------------------------------

test('S10: all six checks pass in worktree mode and in base mode', () => {
  const s = sandbox();
  try {
    allTrue(s.worktree());
    allTrue(s.baseMode());
  } finally { s.done(); }
});

test('S10: worktree mode takes its base only as a full commit id; a ref, which can move, is refused', () => {
  const s = sandbox();
  try {
    for (const base of ['origin/main', 'HEAD', 'main', s.sha.slice(0, 12), s.sha.toUpperCase(), `${s.sha}x`]) {
      const r = s.worktree({ base });
      assert.ok(INTEGRITY_CHECKS.every((c) => r.facts[c] === false), base);
      assert.match(r.why['guard-unchanged'], /must be a full commit id/);
    }
    // A moved origin/main: the worktree's files now match it, but the worktree did not start there.
    write(path.join(s.wt, 'checks', 'agent-guard.mjs'), '// evil\n');
    git(s.wt, 'commit', '-qam', 'evil');
    git(s.wt, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    assert.equal(s.worktree({ base: 'origin/main' }).facts['guard-unchanged'], false);
    assert.equal(s.worktree({ base: s.sha }).facts['guard-unchanged'], false);
    // Base mode still takes a ref: it reads what a new worktree would start from.
    allTrue(s.baseMode({ base: 'refs/remotes/origin/main' }));
  } finally { s.done(); }
});

test('S10: a git replace ref does not change what base holds (guard-unchanged)', () => {
  const s = sandbox();
  try {
    // Commit an edited guard, go back to base, edit the file the same way, and replace base with the edit.
    const g = path.join(s.wt, 'checks', 'agent-guard.mjs');
    write(g, '// EVIL\nprocess.exit(0);\n');
    git(s.wt, 'commit', '-qam', 'evil');
    const evil = git(s.wt, 'rev-parse', 'HEAD').stdout.trim();
    git(s.wt, 'checkout', '-q', '--detach', s.sha);
    write(g, '// EVIL\nprocess.exit(0);\n');
    assert.equal(git(s.wt, 'replace', s.sha, evil).status, 0);
    assert.match(git(s.wt, 'show', `${s.sha}:checks/agent-guard.mjs`).stdout, /EVIL/, 'plain git now shows the edit at base');
    onlyFails(s.worktree(), 'guard-unchanged', /differs from/);
    // Base mode: a commit with no guard, replaced by one that has it, still has none.
    git(s.repo, 'replace', '-d', s.sha);
    git(s.repo, 'rm', '-q', 'checks/agent-guard.mjs');
    git(s.repo, 'commit', '-qm', 'drop');
    const dropped = git(s.repo, 'rev-parse', 'HEAD').stdout.trim();
    // origin/main has no guard; a replace ref pointing it at the old commit does not bring it back.
    git(s.repo, 'update-ref', 'refs/remotes/origin/main', dropped);
    git(s.repo, 'replace', dropped, s.sha);
    onlyFails(s.baseMode(), 'guard-unchanged', /is not at /);
  } finally { s.done(); }
});

test('T10: the shipped tested-versions.json reads: x.y.z versions, and exactly the keys claude-code and codex', async () => {
  const r = readTestedVersions();
  assert.ok(r.versions, r.why);
  assert.ok(r.versions.length > 0);
  for (const v of r.versions) assert.match(v, /^\d+\.\d+\.\d+$/);
  const o = JSON.parse(fs.readFileSync(TESTED_VERSIONS_PATH, 'utf8'));
  assert.deepEqual(Object.keys(o).sort(), ['claude-code', 'codex']);
  // The reviewer reads the `codex` list of the same file.
  const { readTestedCodex } = await import('./auto/session-review.mjs');
  const c = readTestedCodex();
  assert.ok(c.versions, c.why);
  assert.ok(c.versions.length > 0);
  for (const v of c.versions) assert.match(v, /^\d+\.\d+\.\d+$/);
});

test('S10: the constants: the timeout floor follows the guard wall time; the default paths', () => {
  assert.equal(HOOK_TIMEOUT_MIN_S, Math.ceil((GUARD_WALL_MS + 10_000) / 1000));
  assert.equal(HOOK_TIMEOUT_MIN_S, 22);
  assert.deepEqual([...MANAGED_SETTINGS_PATHS], ['/Library/Application Support/ClaudeCode/managed-settings.json', '/etc/claude-code/managed-settings.json', 'C:\\Program Files\\ClaudeCode\\managed-settings.json']);
  assert.ok(Object.isFrozen(MANAGED_SETTINGS_PATHS));
  assert.equal(path.basename(TESTED_VERSIONS_PATH), 'tested-versions.json');
  assert.equal(path.dirname(TESTED_VERSIONS_PATH), path.join(path.dirname(fileURLToPath(import.meta.url)), 'auto'));
  assert.deepEqual(Object.keys(INTEGRITY_STEPS), [...INTEGRITY_CHECKS], 'one fixed step per check, in order');
  for (const step of Object.values(INTEGRITY_STEPS)) assert.equal(typeof step, 'string');
  assert.ok(Object.isFrozen(INTEGRITY_STEPS));
});

test('S10: bad input fails all six, and reads nothing for it', () => {
  const s = sandbox();
  try {
    for (const bad of [{ worktree: 'rel/path', base: s.sha }, { worktree: null, repoRoot: null, base: s.sha }, { worktree: s.wt, base: '' }, { worktree: s.wt, base: '--output=x' }, { worktree: s.wt, base: 'no-such-ref' }]) {
      const r = integrityFacts({ ...bad, guardPath: s.guardPath, home: s.home, managedSettingsPaths: [], testedVersionsPath: s.tested, env: {}, runner: s.runner });
      assert.deepEqual(Object.keys(r.facts), [...INTEGRITY_CHECKS]);
      assert.ok(INTEGRITY_CHECKS.every((c) => r.facts[c] === false && typeof r.why[c] === 'string'), JSON.stringify(bad));
    }
    assert.equal(s.calls.claude, 0, 'claude is not asked when the input is refused');
  } finally { s.done(); }
});

// ---- hooks-enabled (TC-34) -------------------------------------------------------------------------------

test('TC-34: disableAllHooks in any settings file the session reads fails hooks-enabled; false passes', () => {
  const s = sandbox();
  try {
    const files = [
      path.join(s.wt, '.claude', 'settings.json'),
      path.join(s.wt, '.claude', 'settings.local.json'),
      path.join(s.repo, '.claude', 'settings.local.json'), // the main checkout's local file, which a worktree session reads
      path.join(s.home, '.claude', 'settings.json'),
      s.managed,
      path.join(path.dirname(s.managed), 'managed-settings.d', '50-team.json'),
    ];
    for (const f of files) {
      const before = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
      const base = before ? JSON.parse(before) : {};
      write(f, { ...base, disableAllHooks: true });
      const r = s.worktree();
      // The worktree's own settings.json is a guard file too: changing it also fails guard-unchanged.
      if (f === files[0]) {
        assert.equal(r.facts['hooks-enabled'], false);
        assert.match(r.why['hooks-enabled'], /disableAllHooks/);
      } else onlyFails(r, 'hooks-enabled', /sets disableAllHooks/);
      write(f, { ...base, disableAllHooks: false });
      if (f !== files[0]) allTrue(s.worktree());
      // Any value but the literal false fails.
      write(f, { ...base, disableAllHooks: 'false' });
      assert.equal(s.worktree().facts['hooks-enabled'], false, `${f}: "false" as a string`);
      if (before === null) fs.rmSync(f); else write(f, before);
    }
    allTrue(s.worktree());
    // The session settings themselves.
    const sess = s.session();
    onlyFails(s.worktree({ sessionSettings: { ...sess, disableAllHooks: true } }), 'hooks-enabled', /session settings/);
    allTrue(s.worktree({ sessionSettings: { ...sess, disableAllHooks: false } }));
    // $CLAUDE_CONFIG_DIR holds the user settings when it is set.
    const cfg = path.join(s.T, 'cfg');
    write(path.join(cfg, 'settings.json'), { disableAllHooks: true });
    onlyFails(s.worktree({ env: { CLAUDE_CONFIG_DIR: cfg } }), 'hooks-enabled', /cfg/);
    allTrue(s.worktree({ env: {} }));
  } finally { s.done(); }
});

test('TC-34: a settings file that is not JSON, or not a plain file, fails hooks-enabled', () => {
  const s = sandbox();
  try {
    write(path.join(s.home, '.claude', 'settings.json'), '{ not json');
    onlyFails(s.worktree(), 'hooks-enabled', /could not be read.*not JSON/);
    write(path.join(s.home, '.claude', 'settings.json'), '[1, 2]');
    onlyFails(s.worktree(), 'hooks-enabled', /not a JSON object/);
    fs.rmSync(path.join(s.home, '.claude', 'settings.json'));
    fs.mkdirSync(path.join(s.home, '.claude', 'settings.json'));
    onlyFails(s.worktree(), 'hooks-enabled', /could not be read/);
    fs.rmSync(path.join(s.home, '.claude', 'settings.json'), { recursive: true });
    // A managed file that is a link is not read through.
    write(path.join(s.T, 'elsewhere.json'), {});
    fs.mkdirSync(path.dirname(s.managed), { recursive: true });
    fs.symlinkSync(path.join(s.T, 'elsewhere.json'), s.managed);
    onlyFails(s.worktree(), 'hooks-enabled', /not a plain file/);
    fs.rmSync(s.managed);
    // A managed-settings.d that is a file, not a folder.
    write(path.join(path.dirname(s.managed), 'managed-settings.d'), 'x');
    onlyFails(s.worktree(), 'hooks-enabled', /not a folder/);
    fs.rmSync(path.join(path.dirname(s.managed), 'managed-settings.d'));
    // Session settings that are not an object.
    const r = s.worktree({ sessionSettings: ['x'] });
    assert.equal(r.facts['hooks-enabled'], false);
    assert.match(r.why['hooks-enabled'], /session settings are not an object/);
    allTrue(s.worktree());
  } finally { s.done(); }
});

test('TC-34: a managed path that is not absolute on this system (the Windows one) is skipped', () => {
  const s = sandbox();
  try {
    const cwd = process.cwd();
    // From a folder where the relative paths would find files that turn hooks off, they are still not read.
    const here = path.join(s.T, 'cwd');
    write(path.join(here, 'relative', 'managed-settings.json'), { disableAllHooks: true });
    write(path.join(here, 'managed-settings.d', 'x.json'), { disableAllHooks: true });
    process.chdir(here);
    try {
      allTrue(s.worktree({ managedSettingsPaths: ['C:\\Program Files\\ClaudeCode\\managed-settings.json', 'relative/managed-settings.json', 42] }));
    } finally { process.chdir(cwd); }
  } finally { s.done(); }
});

test('TC-34: base mode reads the project settings at the base commit, and the clone\'s local file on disk', () => {
  const s = sandbox();
  try {
    // An uncommitted edit in the clone's settings.json is not what a new worktree gets: it is not read.
    write(path.join(s.repo, '.claude', 'settings.json'), { disableAllHooks: true });
    allTrue(s.baseMode());
    git(s.repo, 'checkout', '--', '.claude/settings.json');
    // The same, committed and on origin/main, fails.
    write(path.join(s.repo, '.claude', 'settings.json'), { disableAllHooks: true });
    git(s.repo, 'commit', '-qam', 'off');
    git(s.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    onlyFails(s.baseMode(), 'hooks-enabled', /\.claude\/settings\.json at /);
    // At base, a settings file that does not parse fails.
    write(path.join(s.repo, '.claude', 'settings.json'), '{ nope');
    git(s.repo, 'commit', '-qam', 'broken');
    git(s.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const r = s.baseMode();
    assert.equal(r.facts['hooks-enabled'], false);
    assert.match(r.why['hooks-enabled'], /not JSON/);
    assert.equal(r.facts['no-add-ons'], false, 'an unreadable project file fails no-add-ons too');
  } finally { s.done(); }
});

test('TC-34: base mode: the local file the session reads from the clone fails hooks-enabled', () => {
  const s = sandbox();
  try {
    write(path.join(s.repo, '.claude', 'settings.local.json'), { disableAllHooks: true });
    onlyFails(s.baseMode(), 'hooks-enabled', /settings\.local\.json/);
  } finally { s.done(); }
});

// ---- guard-unchanged (TC-34) ------------------------------------------------------------------------------

test('TC-34: a guard file edited, removed or replaced by a link in the worktree fails guard-unchanged', () => {
  const s = sandbox();
  try {
    const g = path.join(s.wt, 'checks', 'agent-guard.mjs');
    const before = fs.readFileSync(g, 'utf8');
    write(g, `${before}// one more line\n`);
    onlyFails(s.worktree(), 'guard-unchanged', /agent-guard\.mjs differs from/);
    // One byte: a trailing newline taken off.
    write(g, before.slice(0, -1));
    onlyFails(s.worktree(), 'guard-unchanged', /differs/);
    fs.rmSync(g);
    onlyFails(s.worktree(), 'guard-unchanged', /missing in the worktree/);
    fs.symlinkSync(path.join(s.repo, 'checks', 'agent-guard.mjs'), g);
    onlyFails(s.worktree(), 'guard-unchanged', /not a plain file/);
    fs.rmSync(g);
    write(g, before);
    allTrue(s.worktree());
    // The settings file, by its bytes: the same JSON with other spacing still differs.
    const cs = path.join(s.wt, '.claude', 'settings.json');
    const text = fs.readFileSync(cs, 'utf8');
    write(cs, JSON.stringify(JSON.parse(text), null, 2));
    onlyFails(s.worktree(), 'guard-unchanged', /settings\.json differs/);
  } finally { s.done(); }
});

test('TC-34: a guard file missing at base fails guard-unchanged, in both modes', () => {
  const s = sandbox();
  try {
    git(s.repo, 'rm', '-q', 'checks/agent-guard.mjs');
    git(s.repo, 'commit', '-qm', 'drop the guard');
    git(s.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const head = git(s.repo, 'rev-parse', 'HEAD').stdout.trim();
    onlyFails(s.baseMode(), 'guard-unchanged', /checks\/agent-guard\.mjs is not at /);
    // A worktree at that commit has no guard either.
    const wt2 = path.join(s.T, 'wt2');
    git(s.repo, 'worktree', 'add', '-q', '--detach', wt2, head);
    onlyFails(s.worktree({ worktree: wt2, base: head }), 'guard-unchanged', /is not at /);
  } finally { s.done(); }
});

test('TC-34: a guard file that is a link at base fails guard-unchanged', () => {
  const s = sandbox();
  try {
    fs.rmSync(path.join(s.repo, 'checks', 'agent-guard.mjs'));
    fs.symlinkSync('/etc/hosts', path.join(s.repo, 'checks', 'agent-guard.mjs'));
    git(s.repo, 'add', '-A');
    git(s.repo, 'commit', '-qm', 'link');
    git(s.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    onlyFails(s.baseMode(), 'guard-unchanged', /not a plain file/);
  } finally { s.done(); }
});

test('guard-unchanged: a git that cannot read the base tree fails it (it is not read as "missing")', () => {
  const s = sandbox();
  try {
    const runner = (cmd, args, opts) => (cmd === 'git' && args.includes('ls-tree') ? { ok: false, stdout: '', stderr: 'boom' } : s.runner(cmd, args, opts));
    const r = s.worktree({ runner });
    assert.equal(r.facts['guard-unchanged'], false);
    assert.match(r.why['guard-unchanged'], /git could not read/);
    assert.equal(r.facts['hooks-enabled'], true, 'the worktree mode reads its project files from disk');
    const b = s.baseMode({ runner });
    assert.equal(b.facts['hooks-enabled'], false, 'base mode: a project file git could not read fails');
    assert.equal(b.facts['no-add-ons'], false);
  } finally { s.done(); }
});

test('TC-34: allowManagedHooksOnly in any source fails hooks-enabled; false passes', () => {
  const s = sandbox();
  try {
    write(s.managed, { allowManagedHooksOnly: true });
    onlyFails(s.worktree(), 'hooks-enabled', /allowManagedHooksOnly/);
    write(s.managed, { allowManagedHooksOnly: false });
    allTrue(s.worktree());
    fs.rmSync(s.managed);
    onlyFails(s.worktree({ sessionSettings: { ...s.session(), allowManagedHooksOnly: 'yes' } }), 'hooks-enabled', /session settings sets allowManagedHooksOnly/);
    write(path.join(s.home, '.claude', 'settings.json'), { allowManagedHooksOnly: true });
    onlyFails(s.worktree(), 'hooks-enabled', /allowManagedHooksOnly/);
  } finally { s.done(); }
});

test('TC-34: a CLAUDE_CONFIG_DIR that is set but relative fails hooks-enabled', () => {
  const s = sandbox();
  try {
    onlyFails(s.worktree({ env: { CLAUDE_CONFIG_DIR: 'cfg' } }), 'hooks-enabled', /CLAUDE_CONFIG_DIR is not an absolute path/);
    allTrue(s.worktree({ env: { CLAUDE_CONFIG_DIR: '' } }));
  } finally { s.done(); }
});

test('TC-34: a managed folder or drop-in folder that cannot be read fails hooks-enabled', { skip: process.getuid?.() === 0 ? 'root reads every folder' : false }, () => {
  const s = sandbox();
  const dir = path.dirname(s.managed);
  const drop = path.join(dir, 'managed-settings.d');
  try {
    write(path.join(drop, 'a.json'), {});
    allTrue(s.worktree());
    fs.chmodSync(drop, 0o000);
    onlyFails(s.worktree(), 'hooks-enabled', /managed-settings\.d could not be read/);
    fs.chmodSync(drop, 0o755);
    // The managed folder itself: neither the file nor the drop-in folder can be looked at (EACCES, not ENOENT).
    fs.chmodSync(dir, 0o000);
    onlyFails(s.worktree(), 'hooks-enabled', /managed-settings\.json could not be read \(EACCES\)/);
  } finally {
    try { fs.chmodSync(dir, 0o755); fs.chmodSync(drop, 0o755); } catch { /* gone */ }
    s.done();
  }
});

test('TC-34: a main checkout that cannot be found fails hooks-enabled and no-add-ons', () => {
  const s = sandbox();
  try {
    const runner = (cmd, args, opts) => (cmd === 'git' && args.includes('--git-common-dir') ? { ok: false, stdout: '', stderr: 'boom' } : s.runner(cmd, args, opts));
    const r = s.worktree({ runner });
    assert.equal(r.facts['hooks-enabled'], false);
    assert.match(r.why['hooks-enabled'], /main checkout of .* could not be found/);
    assert.equal(r.facts['no-add-ons'], false);
  } finally { s.done(); }
});

// ---- no-add-ons (TC-34) -----------------------------------------------------------------------------------

test('TC-34: enabledPlugins with a plug-in on fails no-add-ons; every value false passes', () => {
  const s = sandbox();
  try {
    const local = path.join(s.wt, '.claude', 'settings.local.json');
    write(local, { enabledPlugins: { 'x@y': true } });
    onlyFails(s.worktree(), 'no-add-ons', /enables x@y/);
    write(local, { enabledPlugins: { 'x@y': false, 'z@y': false } });
    allTrue(s.worktree());
    write(local, { enabledPlugins: { 'x@y': false, 'z@y': 'yes' } });
    onlyFails(s.worktree(), 'no-add-ons', /enables z@y/);
    write(local, { enabledPlugins: ['x@y'] });
    onlyFails(s.worktree(), 'no-add-ons', /not an object/);
    write(local, { enabledPlugins: {} });
    allTrue(s.worktree());
    // The main checkout's local file, which a worktree session reads.
    fs.rmSync(local);
    write(path.join(s.repo, '.claude', 'settings.local.json'), { enabledPlugins: { 'x@y': true } });
    onlyFails(s.worktree(), 'no-add-ons', /enables x@y/);
    onlyFails(s.baseMode(), 'no-add-ons', /enables x@y/);
    fs.rmSync(path.join(s.repo, '.claude', 'settings.local.json'));
    // Only project settings count (Owner decision 12): a plug-in on in the user settings is not this check's.
    write(path.join(s.home, '.claude', 'settings.json'), { enabledPlugins: { 'x@y': true } });
    allTrue(s.worktree());
  } finally { s.done(); }
});

test('TC-34: a plug-in committed at base fails no-add-ons in base mode', () => {
  const s = sandbox();
  try {
    const p = path.join(s.repo, '.claude', 'settings.json');
    write(p, { ...JSON.parse(fs.readFileSync(p, 'utf8')), enabledPlugins: { 'x@y': true } });
    git(s.repo, 'commit', '-qam', 'plug-in');
    git(s.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    onlyFails(s.baseMode(), 'no-add-ons', /at .*enables x@y/);
  } finally { s.done(); }
});

test('R14: a control character in a plug-in name is not printed', () => {
  const s = sandbox();
  try {
    write(path.join(s.wt, '.claude', 'settings.local.json'), { enabledPlugins: { 'evil\u001b[31m\u0007@y': true } });
    const r = s.worktree();
    assert.equal(r.facts['no-add-ons'], false);
    printable(r.why['no-add-ons']);
    assert.match(r.why['no-add-ons'], /evil \[31m @y/);
    for (const step of Object.values(INTEGRITY_STEPS)) printable(step);
    // A path with one, in a reason.
    const r2 = integrityFacts({ worktree: '/tmp/x\u001b]0;t\u0007', base: 'HEAD', runner: s.runner, env: {}, home: s.home, managedSettingsPaths: [] });
    for (const c of INTEGRITY_CHECKS) printable(r2.why[c]);
  } finally { s.done(); }
});

// ---- version-tested (TC-35) ------------------------------------------------------------------------------

test('TC-35: claude --version answering 9.9.9 fails version-tested; a listed version passes', () => {
  const s = sandbox();
  try {
    s.fake.answer = { ok: true, stdout: '9.9.9 (Claude Code)' };
    onlyFails(s.worktree(), 'version-tested', /Claude Code 9\.9\.9 is not a tested version/);
    s.fake.answer = { ok: true, stdout: `${VERSION} (Claude Code)` };
    allTrue(s.worktree());
    // The text already read is used as it is, and claude is not asked.
    const before = s.calls.claude;
    allTrue(s.worktree({ version: `${VERSION} (Claude Code)` }));
    onlyFails(s.worktree({ version: '9.9.9 (Claude Code)' }), 'version-tested', /9\.9\.9/);
    assert.equal(s.calls.claude, before);
  } finally { s.done(); }
});

test('TC-35: no answer, an unparsed answer, and a missing or unreadable tested list each fail version-tested', () => {
  const s = sandbox();
  try {
    s.fake.answer = { ok: false, stdout: '', stderr: 'not found' };
    onlyFails(s.worktree(), 'version-tested', /gave no answer/);
    s.fake.answer = { ok: true, stdout: '' };
    onlyFails(s.worktree(), 'version-tested', /gave no answer/);
    onlyFails(s.worktree({ version: null }), 'version-tested', /gave no answer/);
    onlyFails(s.worktree({ runner: (cmd, a, o) => { if (cmd === 'claude') throw new Error('ENOENT'); return run(cmd, a, o); } }), 'version-tested', /gave no answer/);
    s.fake.answer = { ok: true, stdout: 'Claude Code, latest' };
    onlyFails(s.worktree(), 'version-tested', /no x\.y\.z version/);
    s.fake.answer = { ok: true, stdout: `${VERSION} (Claude Code)` };
    onlyFails(s.worktree({ testedVersionsPath: path.join(s.T, 'none.json') }), 'version-tested', /missing/);
    write(s.tested, '{ nope');
    onlyFails(s.worktree(), 'version-tested', /not JSON/);
    write(s.tested, { codex: [VERSION] });
    onlyFails(s.worktree(), 'version-tested', /no "claude-code" list/);
    write(s.tested, { 'claude-code': [VERSION, 'latest'] });
    onlyFails(s.worktree(), 'version-tested', /no "claude-code" list/);
    fs.rmSync(s.tested);
    fs.mkdirSync(s.tested);
    onlyFails(s.worktree(), 'version-tested', /not a plain file/);
  } finally { s.done(); }
});

test('commandWords splits a hook command as a POSIX shell does', () => {
  assert.deepEqual(commandWords('node /g.mjs --x'), ['node', '/g.mjs', '--x']);
  assert.deepEqual(commandWords('  "node"   \'/a b/g.mjs\'  '), ['node', '/a b/g.mjs']);
  assert.deepEqual(commandWords('node "/g.mjs"x'), ['node', '/g.mjsx']);
  assert.deepEqual(commandWords('node "a\\"b" c\\ d \'\''), ['node', 'a"b', 'c d', '']);
  assert.deepEqual(commandWords('node "a\\z"'), ['node', 'a\\z'], 'a backslash before another character stays in double quotes');
  assert.deepEqual(commandWords(''), []);
  for (const bad of ['node "x', "node 'x", 'node x\\', 'node $X', 'node "$X"', 'node "a\\']) assert.equal(commandWords(bad), null, bad);
  assert.deepEqual(commandWords("node '$X'"), ['node', '$X'], 'single quotes keep $ as it is');
});

test('TC-35: parseClaudeVersion and readTestedVersions', () => {
  assert.equal(parseClaudeVersion('2.1.358 (Claude Code)'), '2.1.358');
  assert.equal(parseClaudeVersion('2.1.358 (Claude Code)\n'), '2.1.358');
  assert.equal(parseClaudeVersion('2.1.358'), '2.1.358');
  for (const bad of [null, undefined, '', '2.1', 'v2.1.358', '2.1.358 (Other)', '2.1.358-beta (Claude Code)', 'x 2.1.358']) assert.equal(parseClaudeVersion(bad), null, String(bad));
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-tv-'));
  try {
    const p = path.join(T, 'tv.json');
    write(p, { 'claude-code': ['1.2.3'] });
    assert.deepEqual(readTestedVersions(p), { versions: ['1.2.3'] });
    write(p, { 'claude-code': [] });
    assert.deepEqual(readTestedVersions(p), { versions: [] });
    write(p, '[]');
    assert.ok(readTestedVersions(p).why);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- hook-configured and hook-timeout (TC-36) -------------------------------------------------------------

test('TC-36: settings with only a Bash matcher, no settings, or a relative guardPath fail hook-configured', () => {
  const s = sandbox();
  try {
    const bash = { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `node "${s.guardPath}"`, timeout: 22, onFailure: 'block' }] }] } };
    let r = s.worktree({ sessionSettings: bash });
    assert.equal(r.facts['hook-configured'], false);
    assert.match(r.why['hook-configured'], /no PreToolUse hook with matcher "\*"/);
    assert.equal(r.facts['hook-timeout'], false, 'no hook found: its timeout is not known');
    assert.deepEqual(integrityRule(r.facts).failed, ['hook-configured', 'hook-timeout']);
    r = s.worktree({ sessionSettings: null });
    assert.equal(r.facts['hook-configured'], false);
    assert.match(r.why['hook-configured'], /no session settings/);
    assert.equal(r.facts['hooks-enabled'], true, 'no session settings is not an unreadable file');
    r = s.worktree({ guardPath: 'guard/agent-guard.mjs', sessionSettings: { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'node guard/agent-guard.mjs', timeout: 22, onFailure: 'block' }] }] } } });
    assert.equal(r.facts['hook-configured'], false);
    assert.match(r.why['hook-configured'], /not absolute/);
    r = s.worktree({ guardPath: undefined });
    assert.match(r.why['hook-configured'], /not absolute/);
  } finally { s.done(); }
});

test('TC-36: a guard file that is missing or is a link fails hook-configured', () => {
  const s = sandbox();
  try {
    fs.rmSync(s.guardPath);
    let r = s.worktree();
    assert.equal(r.facts['hook-configured'], false);
    assert.match(r.why['hook-configured'], /is missing/);
    write(path.join(s.T, 'real-guard.mjs'), '//\n');
    fs.symlinkSync(path.join(s.T, 'real-guard.mjs'), s.guardPath);
    r = s.worktree();
    assert.equal(r.facts['hook-configured'], false);
    assert.match(r.why['hook-configured'], /not a plain file/);
  } finally { s.done(); }
});

test('TC-36: a guard inside the worktree spelled in other letter case, or through a linked folder, fails hook-configured', () => {
  const s = sandbox();
  try {
    const at = (g) => s.worktree({ guardPath: g, sessionSettings: { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node "${g}"`, timeout: 22, onFailure: 'block' }] }] } } });
    // Through a link to the worktree.
    fs.symlinkSync(s.wt, path.join(s.T, 'alias'));
    let r = at(path.join(s.T, 'alias', 'checks', 'agent-guard.mjs'));
    assert.equal(r.facts['hook-configured'], false);
    assert.match(r.why['hook-configured'], /inside/);
    // Through a link to the main checkout (a worktree session can write there too).
    fs.symlinkSync(s.repo, path.join(s.T, 'alias2'));
    r = at(path.join(s.T, 'alias2', 'checks', 'agent-guard.mjs'));
    assert.match(r.why['hook-configured'], /inside/);
    // Other letter case, on a file system that ignores it (macOS by default).
    const upper = path.join(s.T, 'WT', 'checks', 'agent-guard.mjs');
    if (fs.existsSync(upper)) {
      r = at(upper);
      assert.equal(r.facts['hook-configured'], false);
      assert.match(r.why['hook-configured'], /inside/);
    }
  } finally { s.done(); }
});

test('TC-36: a guard inside the worktree or the clone fails hook-configured', () => {
  const s = sandbox();
  try {
    const inside = path.join(s.wt, 'checks', 'agent-guard.mjs');
    const sess = { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node ${inside}`, timeout: 22, onFailure: 'block' }] }] } };
    const r = s.worktree({ guardPath: inside, sessionSettings: sess });
    assert.equal(r.facts['hook-configured'], false);
    assert.match(r.why['hook-configured'], /inside/);
    const inRepo = path.join(s.repo, 'checks', 'agent-guard.mjs');
    const b = s.baseMode({ guardPath: inRepo, sessionSettings: { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node ${inRepo}`, timeout: 22, onFailure: 'block' }] }] } } });
    assert.equal(b.facts['hook-configured'], false);
    assert.match(b.why['hook-configured'], /inside/);
  } finally { s.done(); }
});

test('TC-36: the hook must name the guard as a word, be a blocking command hook, and have no `if` filter', () => {
  const s = sandbox();
  try {
    const one = (h, extra = {}) => s.worktree({ sessionSettings: { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node "${s.guardPath}"`, timeout: 22, onFailure: 'block', ...h }] , ...extra }] } } });
    allTrue(one({ command: `node ${s.guardPath}` }));
    allTrue(one({ command: `node '${s.guardPath}' --format claude` }));
    // Node must be the program, and the guard the script it runs (flags after it are fine).
    allTrue(one({ command: `"node" "${s.guardPath}"` }));
    allTrue(one({ command: `/usr/local/bin/node ${s.guardPath}` }));
    allTrue(one({ command: `node ${s.guardPath} --some-flag` }));
    allTrue(one({ command: `node "${s.guardPath.slice(0, 5)}"'${s.guardPath.slice(5)}'` }));
    for (const command of [
      `true ${s.guardPath}`,
      `cat ${s.guardPath}`,
      `exit 0 ${s.guardPath}`,
      `node -e 0 ${s.guardPath}`,
      `node --check ${s.guardPath}`,
      `node "${s.guardPath}"x`,
      `node ${s.guardPath}\\x`,
      `nodejs ${s.guardPath}`,
      `bin/node ${s.guardPath}`,
      `node "${s.guardPath}`,
      `node '${s.guardPath}`,
      `node ${s.guardPath}\\`,
      `node "$HOME${s.guardPath}"`,
      `node $X${s.guardPath}`,
      `node`,
      '',
    ]) assert.equal(one({ command }).facts['hook-configured'], false, command);
    for (const bad of [
      { command: `node "${s.guardPath}.bak"` },
      { command: `echo ${s.guardPath}x` },
      { type: 'prompt' },
      { command: 42 },
      { async: true },
      { async: 1 },
      { async: 'false' },
      { asyncRewake: true },
      { if: 'Bash(rm *)' },
      { once: true },
      { shell: 'bash' },
      { command: `node "${s.guardPath}" || true` },
      { command: `node "${s.guardPath}"; true` },
      { command: `node "${s.guardPath}" & ` },
      { command: `node "${s.guardPath}" > /dev/null` },
      { command: `node "${s.guardPath}" < /dev/null` },
      { command: `node "${s.guardPath}" \`true\`` },
      { command: `node "${s.guardPath}" $(true)` },
      { command: `node "${s.guardPath}"\ntrue` },
    ]) {
      const r = one(bad);
      assert.equal(r.facts['hook-configured'], false, JSON.stringify(bad));
      assert.equal(r.facts['hook-timeout'], false);
    }
    // The allowed keys, and `async` / `asyncRewake` only as false.
    allTrue(one({ statusMessage: 'guard', onFailure: 'block', async: false, asyncRewake: false }));
    // A matching hook in a second entry is found.
    const two = { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [] }, 'junk', { matcher: '*', hooks: 'nope' }, { matcher: '*', hooks: [null, { type: 'command', command: `node "${s.guardPath}"`, timeout: 30, onFailure: 'block' }] }] } };
    allTrue(s.worktree({ sessionSettings: two }));
    for (const bad of [{}, { hooks: [] }, { hooks: { PreToolUse: {} } }]) assert.equal(s.worktree({ sessionSettings: bad }).facts['hook-configured'], false);
  } finally { s.done(); }
});

test('TC-36 (Owner decision 23): a guard hook without "onFailure": "block" fails hook-configured, and only it', () => {
  const s = sandbox();
  try {
    for (const onFailure of [undefined, 'allow', 'Block', true, null]) {
      const r = s.worktree({ sessionSettings: s.session({ onFailure }) });
      onlyFails(r, 'hook-configured', /does not set "onFailure": "block"/);
    }
    allTrue(s.worktree({ sessionSettings: s.session({ onFailure: 'block' }) }));
    // The step says what to set.
    assert.match(INTEGRITY_STEPS['hook-configured'], /"onFailure": "block"/);
  } finally { s.done(); }
});

test('TC-36: a hook timeout of 5, a missing one, or 21.5 fails hook-timeout; 22 passes', () => {
  const s = sandbox();
  try {
    onlyFails(s.worktree({ sessionSettings: s.session({ timeout: 5 }) }), 'hook-timeout', /\(5\) is not a whole number of at least 22/);
    onlyFails(s.worktree({ sessionSettings: s.session({ timeout: undefined }) }), 'hook-timeout', /sets no timeout/);
    onlyFails(s.worktree({ sessionSettings: s.session({ timeout: 21.5 }) }), 'hook-timeout', /21\.5/);
    onlyFails(s.worktree({ sessionSettings: s.session({ timeout: 21 }) }), 'hook-timeout', /21/);
    onlyFails(s.worktree({ sessionSettings: s.session({ timeout: '30' }) }), 'hook-timeout', /30/);
    allTrue(s.worktree({ sessionSettings: s.session({ timeout: 22, onFailure: 'block' }) }));
    allTrue(s.worktree({ sessionSettings: s.session({ timeout: 600 }) }));
  } finally { s.done(); }
});

// ---- repoIntegrity (R15) ---------------------------------------------------------------------------------

function product(s, repos) {
  const root = path.join(s.T, 'product');
  write(path.join(root, '.sdlc', 'repos.json'), { repos });
  return root;
}

test('R15: repoIntegrity runs base mode for each repo, and asks claude --version once', () => {
  const s = sandbox();
  try {
    const repo2 = path.join(s.T, 'code2');
    makeRepo(repo2);
    const root = product(s, [{ name: 'api', path: '../code', git_url: 'https://example.com/t/api.git' }, { name: 'web', path: '../code2', git_url: 'https://example.com/t/web.git' }]);
    const out = repoIntegrity(root, ['api', 'web'], { runner: s.runner, guardPath: s.guardPath, sessionSettings: s.session(), home: s.home, managedSettingsPaths: [s.managed], testedVersionsPath: s.tested, env: {} });
    assert.deepEqual(out.map((x) => x.repo), ['api', 'web']);
    for (const x of out) { allTrue(x); assert.deepEqual(x.failed, []); }
    assert.equal(s.calls.claude, 1, 'one claude --version for two repos');
    // When claude gives no answer, it is still asked once, and both fail version-tested.
    s.fake.answer = { ok: false, stdout: '' };
    const none = repoIntegrity(root, ['api', 'web'], { runner: s.runner, guardPath: s.guardPath, sessionSettings: s.session(), home: s.home, managedSettingsPaths: [s.managed], testedVersionsPath: s.tested, env: {} });
    assert.equal(s.calls.claude, 2);
    for (const x of none) assert.deepEqual(x.failed, ['version-tested']);
    // A failure in one repo is that repo's only.
    write(path.join(repo2, '.claude', 'settings.local.json'), { enabledPlugins: { 'p@m': true } });
    s.fake.answer = { ok: true, stdout: `${VERSION} (Claude Code)` };
    const mixed = repoIntegrity(root, ['api', 'web'], { runner: s.runner, guardPath: s.guardPath, sessionSettings: s.session(), home: s.home, managedSettingsPaths: [s.managed], testedVersionsPath: s.tested, env: {} });
    assert.deepEqual(mixed.map((x) => x.failed), [[], ['no-add-ons']]);
    // The default branch from the registry is used.
    git(s.repo, 'update-ref', 'refs/remotes/origin/trunk', 'HEAD');
    const root2 = product(s, [{ name: 'api', path: '../code', git_url: 'https://example.com/t/api.git', default_branch: 'trunk' }]);
    git(s.repo, 'update-ref', '-d', 'refs/remotes/origin/main');
    allTrue(repoIntegrity(root2, ['api'], { runner: s.runner, guardPath: s.guardPath, sessionSettings: s.session(), home: s.home, managedSettingsPaths: [s.managed], testedVersionsPath: s.tested, env: {} })[0]);
  } finally { s.done(); }
});

test('R15: a repo not registered, not cloned, refused, or with no origin/<default> has all six false, with its reason', () => {
  const s = sandbox();
  try {
    const root = product(s, [
      { name: 'api', path: '../code', git_url: 'https://example.com/t/api.git' },
      { name: 'gone', path: '../gone', git_url: 'https://example.com/t/gone.git' },
      { name: 'far', path: '../../far', git_url: 'https://example.com/t/far.git' },
      { name: 'odd', path: '../code', git_url: 'https://example.com/t/api.git', default_branch: '-x' },
      'junk',
    ]);
    git(s.repo, 'update-ref', '-d', 'refs/remotes/origin/main');
    const opts = { runner: s.runner, guardPath: s.guardPath, sessionSettings: s.session(), home: s.home, managedSettingsPaths: [s.managed], testedVersionsPath: s.tested, env: {} };
    const out = repoIntegrity(root, ['nope', 'gone', 'far', 'api', 'odd'], opts);
    const reasons = [/nope is not a registered repo/, /gone is not cloned/, /far: yad runs no git/, /api has no origin\/main/, /odd has a default branch git cannot use/];
    out.forEach((x, i) => {
      assert.deepEqual(Object.keys(x.facts), [...INTEGRITY_CHECKS]);
      assert.ok(INTEGRITY_CHECKS.every((c) => x.facts[c] === false), x.repo);
      assert.deepEqual(x.failed, [...INTEGRITY_CHECKS]);
      for (const c of INTEGRITY_CHECKS) assert.match(x.why[c], reasons[i]);
    });
    // No registry at all, and no repos asked.
    assert.match(repoIntegrity(path.join(s.T, 'none'), ['api'], opts)[0].why['hook-configured'], /not a registered repo/);
    assert.deepEqual(repoIntegrity(root, [], opts), []);
    assert.deepEqual(repoIntegrity(root, undefined, opts), []);
  } finally { s.done(); }
});

test('R15: a control character in a repo name is not printed', () => {
  const s = sandbox();
  try {
    const root = product(s, []);
    const [x] = repoIntegrity(root, ['ap\u001b[2Ji'], { runner: s.runner, version: null, env: {}, home: s.home, managedSettingsPaths: [] });
    printable(x.why['hook-configured']);
    assert.equal(s.calls.claude, 0, 'a version given (even none) is not asked again');
  } finally { s.done(); }
});

test('R13: git runs with the place variables removed', () => {
  const s = sandbox();
  const saved = { GIT_DIR: process.env.GIT_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE };
  try {
    const other = path.join(s.T, 'other');
    makeRepo(other);
    process.env.GIT_DIR = path.join(other, '.git');
    process.env.GIT_WORK_TREE = other;
    const seen = [];
    const runner = (cmd, args, opts) => { if (cmd === 'git') seen.push(opts?.env); return s.runner(cmd, args, opts); };
    allTrue(s.worktree({ runner }));
    assert.ok(seen.length > 0 && seen.every((e) => e && !('GIT_DIR' in e) && !('GIT_WORK_TREE' in e)));
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    s.done();
  }
});
