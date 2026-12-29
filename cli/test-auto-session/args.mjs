// EP-autopilot-run-S07 T03: the guard hook, the session settings, the writer's arguments and the limits (TC-39
// at unit level; R1–R5). Loaded by cli/test-auto-session.mjs. It never changes process.env: git gets its own
// env per call, and integrityFacts gets a fake `claude`, a temp home and a temp tested list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run, writeFileAtomic, removeDir } from '../lib.mjs';
import { integrityFacts, commandWords, HOOK_TIMEOUT_MIN_S } from '../auto/integrity.mjs';
import { CEILING_PERMILLE } from '../auto/stops.mjs';
import { runnerGuard, sessionSettings, writerArgs, sessionLimits, ENGINE_ROOT, TURNS_MIN, TURNS_PER_MIN, DISALLOWED_TOOLS } from '../auto/session-args.mjs';
import { runCallVerdict } from '../hook.mjs';

const unix = { skip: process.platform === 'win32' && 'POSIX paths and a node binary named node' };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const NODE = '/usr/local/bin/node';
const GIT_ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull };
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', env: GIT_ENV });
// The safe helpers, as the engine's own code writes and deletes (#235, #248).
const write = (p, s) => writeFileAtomic(p, s);
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-s07-args-')));
// An engine root with a plain `bin/yad.mjs` under `dir`.
const engineAt = (dir) => { write(path.join(dir, 'bin', 'yad.mjs'), '// guard\n'); return dir; };

// ---- R1: the guard command -----------------------------------------------------------------------------

test('R1: runnerGuard on the real module gives <engine root>/bin/yad.mjs and a command of six words', unix, () => {
  const g = runnerGuard();
  assert.equal(g.ok, true, g.why);
  assert.equal(ENGINE_ROOT, path.resolve(HERE, '..', '..'));
  assert.equal(g.guardPath, path.join(ENGINE_ROOT, 'bin', 'yad.mjs'));
  assert.ok(path.isAbsolute(g.guardPath));
  assert.deepEqual(commandWords(g.command), [process.execPath, g.guardPath, 'hook', 'agent-guard', '--format', 'exit']);
});

test('R1: a path with a space works; the words come back whole', unix, () => {
  const T = tmp();
  try {
    const root = engineAt(path.join(T, 'my engine'));
    const g = runnerGuard({ node: '/opt/my tools/node', engineRoot: root });
    assert.equal(g.ok, true, g.why);
    assert.equal(g.command, `"/opt/my tools/node" "${root}/bin/yad.mjs" hook agent-guard --format exit`);
    assert.deepEqual(commandWords(g.command), ['/opt/my tools/node', path.join(root, 'bin', 'yad.mjs'), 'hook', 'agent-guard', '--format', 'exit']);
  } finally { removeDir(T); }
});

test('R1: a guard path or Node path with a quote, a shell character or a line break is refused', unix, () => {
  const T = tmp();
  try {
    for (const ch of ['"', '$', '`', '\\', '|', '&', ';', '<', '>', '\n', '\r', '\t', '\x1b', '\x7f', '\x85']) {
      const root = engineAt(path.join(T, `e${ch}x`));
      const g = runnerGuard({ node: NODE, engineRoot: root });
      assert.equal(g.ok, false, JSON.stringify(ch));
      assert.match(g.why, /cannot run it as one word/);
      assert.equal(/[\n\r\t\x1b\x7f\x85]/.test(g.why), false, 'the reason is safe to print'); // eslint-disable-line no-control-regex
      const n = runnerGuard({ node: `/opt/b${ch}in/node`, engineRoot: engineAt(path.join(T, 'ok')) });
      assert.equal(n.ok, false, `node ${JSON.stringify(ch)}`);
    }
    // The same folder with a plain name passes, so the refusal is the character's.
    assert.equal(runnerGuard({ node: NODE, engineRoot: engineAt(path.join(T, 'plain')) }).ok, true);
  } finally { removeDir(T); }
});

test('R1: shell-looking characters that are plain inside double quotes (\' ! * ~ {}) still split into the right words', unix, () => {
  const T = tmp();
  try {
    for (const name of ["it's", 'a!b', 'st*r', '~home', '{x,y}', "m'i!x*~{}"]) {
      const root = engineAt(path.join(T, name));
      const node = `/opt/${name}/node`;
      const g = runnerGuard({ node, engineRoot: root });
      assert.equal(g.ok, true, `${name}: ${g.why}`);
      assert.deepEqual(commandWords(g.command), [node, path.join(root, 'bin', 'yad.mjs'), 'hook', 'agent-guard', '--format', 'exit'], name);
      // sessionSettings and writerArgs take it as well.
      assert.ok(writerArgs({ settings: sessionSettings(g), allowList: ['Read'], limits: sessionLimits({ costMicroUsd: 1, timeMin: 1 }) }).length);
    }
  } finally { removeDir(T); }
});

test('R1: a guard that is a link, a folder or missing is refused; a plain file passes', unix, () => {
  const T = tmp();
  try {
    const real = engineAt(path.join(T, 'real'));
    assert.equal(runnerGuard({ node: NODE, engineRoot: real }).ok, true);
    const linked = path.join(T, 'linked');
    fs.mkdirSync(path.join(linked, 'bin'), { recursive: true });
    fs.symlinkSync(path.join(real, 'bin', 'yad.mjs'), path.join(linked, 'bin', 'yad.mjs'));
    assert.match(runnerGuard({ node: NODE, engineRoot: linked }).why, /not a plain file/);
    const folder = path.join(T, 'folder');
    fs.mkdirSync(path.join(folder, 'bin', 'yad.mjs'), { recursive: true });
    assert.match(runnerGuard({ node: NODE, engineRoot: folder }).why, /not a plain file/);
    assert.match(runnerGuard({ node: NODE, engineRoot: path.join(T, 'none') }).why, /is missing/);
  } finally { removeDir(T); }
});

test('R1: Node must be an absolute path named node; the engine root must be absolute', unix, () => {
  const T = tmp();
  try {
    const root = engineAt(path.join(T, 'e'));
    for (const node of ['node', 'bin/node', '/usr/bin/nodejs', '/usr/bin/node.exe', '', null]) {
      assert.match(runnerGuard({ node, engineRoot: root }).why, /absolute path named node/, String(node));
    }
    assert.match(runnerGuard({ node: NODE, engineRoot: 'relative/engine' }).why, /engine root is not an absolute/);
  } finally { removeDir(T); }
});

// ---- R2, R3: the settings ------------------------------------------------------------------------------

test('R2, R3: sessionSettings holds exactly the R3 keys, and the timeout is HOOK_TIMEOUT_MIN_S', () => {
  const command = `"${NODE}" "/e/bin/yad.mjs" hook agent-guard --format exit`;
  const s = sessionSettings({ command });
  assert.deepEqual(s, { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: HOOK_TIMEOUT_MIN_S, onFailure: 'block' }] }] } });
  assert.deepEqual(Object.keys(s), ['hooks']);
  assert.deepEqual(Object.keys(s.hooks), ['PreToolUse']);
  assert.deepEqual(Object.keys(s.hooks.PreToolUse[0]), ['matcher', 'hooks']);
  assert.deepEqual(Object.keys(s.hooks.PreToolUse[0].hooks[0]), ['type', 'command', 'timeout', 'onFailure']);
  // It takes runnerGuard's whole answer too (T10's script passes it as it is).
  assert.deepEqual(sessionSettings({ ok: true, guardPath: '/e/bin/yad.mjs', command }), s);
  for (const bad of [undefined, {}, { command: '' }, { command: 7 }]) assert.throws(() => sessionSettings(bad), TypeError);
});

test('R3: sessionSettings refuses a command with a shell operator, or whose words are not Node, the guard and its four words', () => {
  const ok = `"${NODE}" "/e/bin/yad.mjs" hook agent-guard --format exit`;
  assert.doesNotThrow(() => sessionSettings({ command: ok }));
  for (const command of [
    'node /x; true', `${ok}; true`, `${ok} || true`, `${ok} | cat`, `${ok} & `, `${ok} > /dev/null`, `${ok}\ntrue`, `"${NODE}" "$(pwd)/g" hook agent-guard --format exit`,
    `"${NODE}" "/e/bin/yad.mjs" hook agent-guard`, `"${NODE}" "/e/bin/yad.mjs" hook agent-guard --format exit extra`,
    'node "/e/bin/yad.mjs" hook agent-guard --format exit', `"/usr/bin/bash" "/e/bin/yad.mjs" hook agent-guard --format exit`,
    `"${NODE}" "e/bin/yad.mjs" hook agent-guard --format exit`, `"${NODE}" "/e/bin/yad.mjs hook agent-guard --format exit`,
    `"${NODE}" "/e/bin/yad.mjs" hook agent-guard --format exit\x85`,
    // The right words, but a shell operator inside a quoted word: S10 refuses it, so this does too.
    `"${NODE}" "/e/b;n/yad.mjs" hook agent-guard --format exit`, '"/opt/a&b/node" "/e/bin/yad.mjs" hook agent-guard --format exit', `"${NODE}" "/e/b<n/yad.mjs" hook agent-guard --format exit`,
    // Six words, but not the guard's own four after the path.
    `"${NODE}" "/e/bin/yad.mjs" hook ledger-guard --format exit`, `"${NODE}" "/e/bin/yad.mjs" hook agent-guard --format json`,
  ]) assert.throws(() => sessionSettings({ command }), TypeError, JSON.stringify(command));
});

// The agreement test's sandbox: a repo, its worktree, and an engine root outside both, as test-auto-integrity.mjs
// builds them. integrityFacts gets a fake `claude`, a temp home, a temp managed path and a temp tested list.
function sandbox() {
  const T = tmp();
  const repo = path.join(T, 'code');
  write(path.join(repo, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node checks/agent-guard.mjs' }] }] } }));
  write(path.join(repo, 'checks', 'agent-guard.mjs'), '// the guard\nprocess.exit(0);\n');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'init');
  const sha = git(repo, 'rev-parse', 'HEAD').stdout.trim();
  const wt = path.join(T, 'wt');
  git(repo, 'worktree', 'add', '-q', '--detach', wt, sha);
  const home = path.join(T, 'home');
  fs.mkdirSync(home);
  const tested = path.join(T, 'tested-versions.json');
  write(tested, JSON.stringify({ 'claude-code': ['2.1.358'], codex: ['0.179.0'] }));
  const runner = (cmd, args, opts) => (cmd === 'claude' ? { ok: true, stdout: '2.1.358 (Claude Code)' } : run(cmd, args, { ...opts, env: { ...opts?.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull } }));
  const facts = (g) => integrityFacts({
    worktree: wt, base: sha, sessionSettings: sessionSettings(g), guardPath: g.guardPath, home,
    managedSettingsPaths: [path.join(T, 'managed', 'managed-settings.json')], testedVersionsPath: tested, env: {}, runner,
  });
  return { T, repo, wt, facts, done: () => removeDir(T) };
}

test('R3: the agreement test — settings built here pass S10\'s hook-configured and hook-timeout', unix, () => {
  const s = sandbox();
  try {
    const g = runnerGuard({ engineRoot: engineAt(path.join(s.T, 'engine')) });
    assert.equal(g.ok, true, g.why);
    assert.deepEqual(commandWords(g.command), [process.execPath, g.guardPath, 'hook', 'agent-guard', '--format', 'exit']);
    const r = s.facts(g);
    assert.equal(r.facts['hook-configured'], true, r.why['hook-configured']);
    assert.equal(r.facts['hook-timeout'], true, r.why['hook-timeout']);
    // The others hold in this sandbox too, so nothing else in it is wrong.
    for (const [id, ok] of Object.entries(r.facts)) assert.equal(ok, true, `${id}: ${r.why[id]}`);
  } finally { s.done(); }
});

test('R3: the agreement test — an engine path with a space still passes hook-configured and hook-timeout', unix, () => {
  const s = sandbox();
  try {
    const g = runnerGuard({ engineRoot: engineAt(path.join(s.T, 'my engine')) });
    assert.equal(g.ok, true, g.why);
    assert.match(g.guardPath, / /);
    const r = s.facts(g);
    assert.equal(r.facts['hook-configured'], true, r.why['hook-configured']);
    assert.equal(r.facts['hook-timeout'], true, r.why['hook-timeout']);
  } finally { s.done(); }
});

test('R3: the agreement test — the same settings with the guard inside the worktree or the clone fail hook-configured', unix, () => {
  const s = sandbox();
  try {
    for (const dir of [s.wt, s.repo]) {
      const g = runnerGuard({ engineRoot: engineAt(dir) });
      assert.equal(g.ok, true, g.why);
      const r = s.facts(g);
      assert.equal(r.facts['hook-configured'], false);
      assert.match(r.why['hook-configured'], /inside/);
    }
  } finally { s.done(); }
});

test('R2: a timeout under HOOK_TIMEOUT_MIN_S, or a hook with another key, fails S10 (the floor is S10\'s own)', unix, () => {
  const s = sandbox();
  try {
    const g = runnerGuard({ engineRoot: engineAt(path.join(s.T, 'engine')) });
    const base = sessionSettings(g);
    const hook = base.hooks.PreToolUse[0].hooks[0];
    const with_ = (h) => integrityFacts({
      worktree: s.wt, base: git(s.repo, 'rev-parse', 'HEAD').stdout.trim(), guardPath: g.guardPath, home: path.join(s.T, 'home'), env: {},
      managedSettingsPaths: [], version: '2.1.358 (Claude Code)', testedVersionsPath: path.join(s.T, 'tested-versions.json'),
      runner: (cmd, args, opts) => run(cmd, args, { ...opts, env: { ...opts?.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull } }),
      sessionSettings: { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ ...hook, ...h }] }] } },
    }).facts;
    assert.equal(with_({ timeout: HOOK_TIMEOUT_MIN_S - 1 })['hook-timeout'], false);
    assert.equal(with_({ timeout: HOOK_TIMEOUT_MIN_S })['hook-timeout'], true);
    assert.equal(with_({ once: true })['hook-configured'], false);
    assert.equal(with_({ onFailure: 'allow' })['hook-configured'], false);
  } finally { s.done(); }
});

// ---- R4: the writer's arguments ------------------------------------------------------------------------

const SETTINGS = sessionSettings({ command: `"${NODE}" "/e/bin/yad.mjs" hook agent-guard --format exit` });
const ALLOW = ['Read', 'Edit', 'Bash(git status *)', 'Bash(bash checks/build-test-lint.sh *)'];
const LIMITS = { ok: true, costMicroUsd: 1200000, usd: '1.200000', wallMs: 1200000, turns: 60 };
const AD3 = (extra = []) => [
  '-p', '--output-format', 'stream-json', '--verbose', '--setting-sources', 'project', '--strict-mcp-config',
  '--permission-mode', 'dontAsk', '--allowedTools', 'Read,Edit,Bash(git status *),Bash(bash checks/build-test-lint.sh *)',
  '--disallowedTools', DISALLOWED_TOOLS.join(','), '--max-turns', '60', '--max-budget-usd', '1.200000', ...extra, '--settings', JSON.stringify(SETTINGS),
];

test('R4: writerArgs gives exactly AD3\'s array, all text, with no prompt word', () => {
  const a = writerArgs({ settings: SETTINGS, allowList: ALLOW, limits: LIMITS });
  assert.deepEqual(a, AD3());
  assert.ok(a.every((x) => typeof x === 'string'));
  // --settings is one JSON string that parses back to the settings.
  assert.equal(a.at(-2), '--settings');
  assert.deepEqual(JSON.parse(a.at(-1)), SETTINGS);
  // It works on sessionLimits' answer as it is.
  assert.deepEqual(writerArgs({ settings: SETTINGS, allowList: ALLOW, limits: sessionLimits({ costMicroUsd: 600000, timeMin: 10 }) }), AD3());
});

test('R4: model and effort are added after --max-budget-usd only when given', () => {
  const w = (o) => writerArgs({ settings: SETTINGS, allowList: ALLOW, limits: LIMITS, ...o });
  assert.deepEqual(w({ model: 'claude-opus-5-5' }), AD3(['--model', 'claude-opus-5-5']));
  assert.deepEqual(w({ effort: 'high' }), AD3(['--effort', 'high']));
  assert.deepEqual(w({ model: 'claude-opus-5-5', effort: 'high' }), AD3(['--model', 'claude-opus-5-5', '--effort', 'high']));
  assert.deepEqual(w({ model: null, effort: undefined }), AD3());
  for (const bad of [{ model: '' }, { model: '--bare' }, { effort: 'hi\ngh' }, { effort: 3 }]) assert.throws(() => w(bad), TypeError, JSON.stringify(bad));
});

test('TC-39: the array never holds a refused flag, whatever it is given', () => {
  const refused = ['--bare', '--plugin-dir', '--plugin-url', '--mcp-config', '--dangerously-skip-permissions', '--add-dir', '--resume', '--continue'];
  for (const o of [{}, { model: 'm' }, { effort: 'e' }, { model: 'm', effort: 'e' }]) {
    const a = writerArgs({ settings: SETTINGS, allowList: ALLOW, limits: LIMITS, ...o });
    for (const f of refused) assert.equal(a.includes(f), false, f);
    // Only the flags AD3 names (and the two optional ones) are words that start with a dash.
    const flags = a.filter((x) => x.startsWith('-'));
    assert.deepEqual(flags.filter((x) => !['--model', '--effort'].includes(x)), ['-p', '--output-format', '--verbose', '--setting-sources', '--strict-mcp-config', '--permission-mode', '--allowedTools', '--disallowedTools', '--max-turns', '--max-budget-usd', '--settings']);
  }
});

test('R4: bad settings, allow-list or limits throw', () => {
  const w = (o) => () => writerArgs({ settings: SETTINGS, allowList: ALLOW, limits: LIMITS, ...o });
  assert.doesNotThrow(w({}));
  for (const bad of [
    { settings: null }, { settings: '{}' }, { allowList: [] }, { allowList: 'Read' }, { allowList: ['Read,Bash(*)'] },
    { allowList: ['--bare'] }, { limits: null }, { limits: { ...LIMITS, turns: 0 } }, { limits: { ...LIMITS, turns: 1.5 } },
    { limits: { ...LIMITS, usd: 1.2 } }, { limits: { ...LIMITS, usd: '1.2' } },
  ]) assert.throws(w(bad), TypeError, JSON.stringify(bad));
});

test('R4: writerArgs starts no session without the guard: only the exact settings sessionSettings builds pass', () => {
  const w = (settings) => () => writerArgs({ settings, allowList: ALLOW, limits: LIMITS });
  const hook = SETTINGS.hooks.PreToolUse[0].hooks[0];
  const withHook = (h) => ({ hooks: { PreToolUse: [{ matcher: '*', hooks: [{ ...hook, ...h }] }] } });
  assert.doesNotThrow(w(SETTINGS));
  assert.doesNotThrow(w(withHook({ timeout: HOOK_TIMEOUT_MIN_S + 8 })), 'a longer timeout is fine');
  for (const bad of [
    {}, { disableAllHooks: true, ...SETTINGS }, { ...SETTINGS, allowManagedHooksOnly: true }, { hooks: {} },
    { hooks: { ...SETTINGS.hooks, PostToolUse: [] } }, { hooks: { PreToolUse: [] } },
    { hooks: { PreToolUse: [...SETTINGS.hooks.PreToolUse, ...SETTINGS.hooks.PreToolUse] } },
    { hooks: { PreToolUse: [{ ...SETTINGS.hooks.PreToolUse[0], matcher: 'Bash' }] } },
    { hooks: { PreToolUse: [{ ...SETTINGS.hooks.PreToolUse[0], extra: 1 }] } },
    { hooks: { PreToolUse: [{ matcher: '*', hooks: [hook, hook] }] } },
    withHook({ onFailure: 'allow' }), withHook({ onFailure: undefined }), withHook({ timeout: HOOK_TIMEOUT_MIN_S - 1 }), withHook({ timeout: 22.5 }),
    withHook({ type: 'http' }), withHook({ once: true }), withHook({ command: 'node /x; true' }),
  ]) assert.throws(w(bad), TypeError, JSON.stringify(bad));
});

test('R4: writerArgs takes only sessionLimits\' yes, with a money limit above zero', () => {
  const w = (limits) => () => writerArgs({ settings: SETTINGS, allowList: ALLOW, limits });
  assert.doesNotThrow(w(LIMITS));
  assert.doesNotThrow(w({ ...LIMITS, usd: '0.000001' }));
  // Every other field is good, so each throw is the one rule's.
  for (const bad of [{ ...LIMITS, ok: false, why: 'x' }, { ...LIMITS, ok: undefined }, { ...LIMITS, ok: 'true' }, { ...LIMITS, usd: '0.000000' }, { ...LIMITS, usd: '00.000000' }]) {
    assert.throws(w(bad), TypeError, JSON.stringify(bad));
  }
});

test('R4: an allow-list entry that is blank or has unbalanced brackets is refused', () => {
  const w = (allowList) => () => writerArgs({ settings: SETTINGS, allowList, limits: LIMITS });
  assert.doesNotThrow(w(['Read', 'Bash(git status *)', 'Bash(bash checks/x.sh *)']));
  for (const bad of [[''], ['   '], ['Read', ' '], ['Bash(git status *'], ['Bash git status *)'], ['Bash)(git status *'], ['Bash((git status *)']]) {
    assert.throws(w(bad), TypeError, JSON.stringify(bad));
  }
});

// ---- T16: the tools the writer is never offered (Owner decision 43) -------------------------------------------

// The guard's table inside a run, as cli/hook.mjs holds it (RUN_TOOLS_EDIT, RUN_TOOLS_READ, RUN_TOOLS_FREE and the
// shell). A copy: those sets are not exported. The test below asks the real guard, so the copy cannot drift unseen.
const GUARD_TABLE = ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'TodoWrite', 'Skill', 'BashOutput', 'KillShell'];
// Every tool Claude Code 2.1.358 listed in a session (T10's rerun, 2026-12-29).
const T10_TOOLS = ['Task', 'Bash', 'CronCreate', 'CronDelete', 'CronList', 'Edit', 'EnterWorktree', 'ExitWorktree', 'Glob', 'Grep', 'ListAgents', 'McpTaskCheck', 'Monitor', 'NotebookEdit', 'PushNotification', 'Read', 'RemoteTrigger', 'ReportFindings', 'SavePlugin', 'ScheduleWakeup', 'SendMessage', 'Skill', 'TaskStop', 'ToolSearch', 'WebSearch', 'Workflow', 'Write'];
const NOT_OFFERED = /is not one a run session may use/;

test('T16: DISALLOWED_TOOLS is whole tool names, each once, none on the guard\'s table; every tool T10 saw is on one of the two', () => {
  assert.ok(Object.isFrozen(DISALLOWED_TOOLS));
  assert.equal(new Set(DISALLOWED_TOOLS).size, DISALLOWED_TOOLS.length, 'no name twice');
  // A whole name: no comma (one value joined by commas), no bracket or `*` (a rule or a pattern), no space.
  for (const n of DISALLOWED_TOOLS) assert.match(n, /^[A-Za-z]+$/, n);
  for (const n of GUARD_TABLE) assert.equal(DISALLOWED_TOOLS.includes(n), false, `${n} is a tool the guard allows`);
  for (const n of T10_TOOLS) assert.ok(GUARD_TABLE.includes(n) || DISALLOWED_TOOLS.includes(n), `${n} is on neither list`);
  // The ones Owner decision 43 names, and the one a rule cannot remove.
  for (const n of ['Agent', 'Task', 'SendMessage', 'ListAgents', 'WebFetch', 'WebSearch', 'Workflow', 'CronCreate',
    'ArtifactComments', 'ArtifactData', 'ArtifactCheck', 'TeamCreate', 'TeamDelete', 'SendUserMessage', 'advisor']) assert.ok(DISALLOWED_TOOLS.includes(n), n);
  assert.equal(DISALLOWED_TOOLS.includes('EndConversation'), false);
  const a = writerArgs({ settings: SETTINGS, allowList: ALLOW, limits: LIMITS });
  assert.equal(a.filter((x) => x === '--disallowedTools').length, 1);
  assert.deepEqual(a[a.indexOf('--disallowedTools') + 1].split(','), [...DISALLOWED_TOOLS]);
});

// The guard's own git calls in this test (the run's context) read the real HOME's git config, read only: the
// `home` given to runCallVerdict is not the HOME its git runs with.
test('T16: the real guard refuses each DISALLOWED_TOOLS name in a run, and none of the tools on its table as "not one a run may use"', unix, async () => {
  const T = tmp();
  try {
    const product = path.join(T, 'product');
    const engine = path.join(T, 'engine');
    const home = path.join(T, 'home');
    write(path.join(home, '.keep'), '');
    write(path.join(product, '.sdlc', 'product.json'), JSON.stringify({ platform: 'github' }));
    write(path.join(product, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'engine', path: '../engine', default_branch: 'main' }] }));
    write(path.join(engine, 'a.txt'), 'a\n');
    for (const d of [product, engine]) {
      assert.equal(git(d, 'init', '-q', '-b', 'main').status, 0);
      assert.equal(git(d, 'commit', '-q', '--allow-empty', '-m', 'x').status, 0);
    }
    const env = { YAD_AUTOPILOT_RUN: 'G-x/r1' };
    const file = path.join(engine, 'a.txt');
    const ask = async (tool, input = {}) => (await runCallVerdict({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: engine }, {
      root: product, env, home, judge: async () => ({ verdict: { allow: true }, pre: null }),
    })).verdict;
    // The run's context works: a read in the worktree passes.
    assert.equal((await ask('Read', { file_path: file })).allow, true);
    for (const n of DISALLOWED_TOOLS) {
      const v = await ask(n, { file_path: file, command: 'ls', prompt: 'x' });
      assert.equal(v.allow, false, n);
      assert.match(v.message, NOT_OFFERED, n);
    }
    for (const n of GUARD_TABLE) {
      const v = await ask(n, { file_path: file, notebook_path: file, command: 'ls', old_string: 'a', new_string: 'b', content: 'b', pattern: 'a', todos: [] });
      assert.doesNotMatch(v.message ?? '', NOT_OFFERED, n);
    }
  } finally { removeDir(T); }
});

test('T16: an allow-list entry naming a tool on DISALLOWED_TOOLS is refused (a deny rule would remove it without a word)', () => {
  const w = (allowList) => () => writerArgs({ settings: SETTINGS, allowList, limits: LIMITS });
  for (const bad of [['Read', 'WebFetch'], ['Agent'], ['WebFetch(domain:example.com)'], ['Read', 'SendMessage(*)'], ['WebFetch (domain:example.com)'], ['Read', ' Agent']]) assert.throws(w(bad), /DISALLOWED_TOOLS/, JSON.stringify(bad));
  assert.doesNotThrow(w(['Read', 'Edit(*)', 'Bash(git status *)', 'Grep', 'Glob']));
  // A name that only starts like one on the list is not on it.
  assert.doesNotThrow(w(['Read', 'WebFetcher']));
});

// ---- R5: the limits ------------------------------------------------------------------------------------

test('R5: 600,000 µ$ and 10 min at 2000‰ give $1.200000, 20 min and 60 turns', () => {
  assert.equal(CEILING_PERMILLE, 2000);
  assert.deepEqual(sessionLimits({ costMicroUsd: 600000, timeMin: 10 }), { ok: true, costMicroUsd: 1200000, usd: '1.200000', wallMs: 1200000, turns: 60 });
  assert.deepEqual(sessionLimits({ costMicroUsd: 600000, timeMin: 10 }, { multiplePermille: 2000 }), sessionLimits({ costMicroUsd: 600000, timeMin: 10 }));
});

test('R5: a small budget gives TURNS_MIN turns; the rounding is up, in whole numbers', () => {
  assert.equal(TURNS_MIN, 10);
  assert.equal(TURNS_PER_MIN, 3);
  // 1 min × 2 = 2 min → 6 turns, raised to 10.
  assert.deepEqual(sessionLimits({ costMicroUsd: 1, timeMin: 1 }), { ok: true, costMicroUsd: 2, usd: '0.000002', wallMs: 120000, turns: 10 });
  // 4 min × 1.5 = 6 min → 18 turns; 333 µ$ × 1.5 = 499.5 → 500.
  assert.deepEqual(sessionLimits({ costMicroUsd: 333, timeMin: 4 }, { multiplePermille: 1500 }), { ok: true, costMicroUsd: 500, usd: '0.000500', wallMs: 360000, turns: 18 });
  // 3 min × 1.001 = 3.003 → 4 min.
  assert.equal(sessionLimits({ costMicroUsd: 1000000, timeMin: 3 }, { multiplePermille: 1001 }).wallMs, 240000);
  assert.equal(sessionLimits({ costMicroUsd: 1234567, timeMin: 1 }, { multiplePermille: 1000 }).usd, '1.234567');
  assert.equal(sessionLimits({ costMicroUsd: 625000, timeMin: 1 }).usd, '1.250000');
});

test('R5: "not available", 0, 1.5, no budget and a multiple under 1000 each give ok: false', () => {
  const good = { costMicroUsd: 600000, timeMin: 10 };
  for (const [budget, opts] of [
    ['not available', {}], [null, {}], [undefined, {}],
    [{ costMicroUsd: 'not available', timeMin: 10 }, {}], [{ costMicroUsd: 600000, timeMin: 'not available' }, {}],
    [{ costMicroUsd: 0, timeMin: 10 }, {}], [{ costMicroUsd: 600000, timeMin: 0 }, {}],
    [{ costMicroUsd: 1.5, timeMin: 10 }, {}], [{ costMicroUsd: 600000, timeMin: 1.5 }, {}], [{ costMicroUsd: -1, timeMin: 10 }, {}],
    [{ costMicroUsd: '600000', timeMin: 10 }, {}],
    [good, { multiplePermille: 999 }], [good, { multiplePermille: 1500.5 }], [good, { multiplePermille: '2000' }],
    [{ costMicroUsd: Number.MAX_SAFE_INTEGER, timeMin: 10 }, {}],
  ]) {
    const r = sessionLimits(budget, opts);
    assert.equal(r.ok, false, JSON.stringify([budget, opts]));
    assert.equal(typeof r.why, 'string');
  }
  assert.equal(sessionLimits(good, { multiplePermille: 1000 }).ok, true);
});
