// EP-autopilot-run-S07 T09: one writer and one reviewer, started through `startWriter` and `startReviewer` (R16,
// R17; TC-39, TC-40, TC-42, TC-43, TC-45). Loaded by cli/test-auto-session.mjs. The programs started are a fake
// `claude` and a fake `codex`: small Node scripts in the test's own temp folder, found through a temp PATH given in
// the `env` option, never a real one. They write their arguments, environment, working folder and standard input
// to a temp file, then print a saved stream. The waits are shortened through the options. Each test checks that
// every pid it started is gone, and kills any that is not. Nothing here changes process.env, PATH or the cwd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { readPlainFile, rmTree, run, writeFileAtomic } from '../lib.mjs';
import { integrityFacts } from '../auto/integrity.mjs';
import { stopFilePath } from '../auto/lock.mjs';
import { runnerGuard, sessionLimits, sessionSettings, writerArgs } from '../auto/session-args.mjs';
import { allowList } from '../auto/session-allow.mjs';
import { groupAlive } from '../auto/session-proc.mjs';
import { reviewerArgs } from '../auto/session-review.mjs';
import { makeZdotDir } from '../auto/session-env.mjs';
import { VERSION_TIMEOUT_MS, absolutePath, addOnsOf, programPath, sessionPath, shorterOf, startReviewer, startWriter, wallOf } from '../auto/session.mjs';

const unix = { skip: process.platform === 'win32' && 'process groups and POSIX paths', timeout: 20000 };
const GIT_ENV = { PATH: process.env.PATH, HOME: os.tmpdir(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull };
// This machine's PATH without any folder that holds a real `claude` or `codex`, for the sessions' environment: when
// a test's fake is dropped or refused, the lookup must find nothing, never the real tool.
const SAFE_PATH = String(process.env.PATH ?? '').split(path.delimiter)
  .filter((d) => d && path.isAbsolute(d) && !['claude', 'codex'].some((n) => fs.existsSync(path.join(d, n))))
  .join(path.delimiter);
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', env: GIT_ENV });
const MARKER = 'G-session/R-20261227-0000';
const UNIT = 'EP-x-S01/code/implement';
const BUDGET = { costMicroUsd: 250000, timeMin: 5 };
// Short waits for every start: the wall time itself, and the R10 and R11 waits.
const FAST = { intGraceMs: 200, termGraceMs: 200, stopPollMs: 25, stopKillMs: 300, leftoverKillMs: 300 };

// The saved writer streams, in the documented event shapes.
const INIT = { type: 'system', subtype: 'init', session_id: 's-1', model: 'claude-x', claude_code_version: '2.1.358', permissionMode: 'dontAsk', tools: ['Read'], mcp_servers: [], plugins: [] };
const RESULT = { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.123456, num_turns: 3,
  usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 30, cache_read_input_tokens: 40 },
  permission_denials: [{ tool_name: 'Bash', tool_use_id: 'a', tool_input: {} }, { tool_name: 'Bash', tool_use_id: 'b', tool_input: {} }] };
const STREAMS = {
  success: `${JSON.stringify(INIT)}\n${JSON.stringify(RESULT)}\n`,
  broken: `${JSON.stringify(INIT)}\n${JSON.stringify(RESULT)}\n{"type":"assistant","mess`,
};
// The saved reviewer stream.
const VERDICT = JSON.stringify({ verdict: 'pass', sha: '0'.repeat(40), findings: [] });
const CODEX_STREAM = [
  { type: 'thread.started', thread_id: 't-1' }, { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'i-1', type: 'agent_message', text: VERDICT } },
  { type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 5, output_tokens: 50, reasoning_output_tokens: 7 } },
].map((e) => JSON.stringify(e)).join('\n') + '\n';

// The fakes are CommonJS: a file with no extension is read as CommonJS by the older Node versions CI runs (18, 20).
// The fake `claude`. It records what it was given, then acts by FAKE_MODE: print a saved stream and exit 0, or
// (`hang`) ignore SIGINT and SIGTERM and never end, or (`child`) start `sleep 60` and wait, or (`big`) print the
// stream and then one line longer than session-proc.mjs keeps, or (`tools`) also run `/usr/bin/env node -e …` and
// `sh -c 'git --version'` from the worktree, as a real `#!/usr/bin/env node` claude and its Bash tool would. Signals it sees are
// logged. It reads the whole prompt from standard input first, and notes whether onSpawn's marker file was there.
const FAKE_CLAUDE = (node) => `#!${node}
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const dir = process.env.FAKE_DIR;
const fd = fs.openSync(path.join(dir, 'log.jsonl'), 'a');
const log = (o) => fs.writeSync(fd, JSON.stringify({ pid: process.pid, ...o }) + '\\n');
const mode = process.env.FAKE_MODE;
if (mode === 'hang' || mode === 'child') for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => log({ sig: s }));
const chunks = [];
let markerAtFirstByte = null;
process.stdin.on('data', (d) => { if (markerAtFirstByte === null) markerAtFirstByte = fs.existsSync(path.join(dir, 'spawned')); chunks.push(d); });
process.stdin.on('end', async () => {
  const cfg = process.env.GH_CONFIG_DIR;
  let ghEntries = null;
  try { ghEntries = fs.readdirSync(cfg); } catch { /* none */ }
  const helpers = spawnSync('git', ['config', '--get-all', 'credential.helper'], { encoding: 'utf8' });
  const fill = spawnSync('git', ['credential', 'fill'], { input: 'protocol=https\\nhost=example.com\\n\\n', encoding: 'utf8' });
  let tools = null;
  if (mode === 'tools') {
    const n = spawnSync('/usr/bin/env', ['node', '-e', 'process.stdout.write("real-node")'], { encoding: 'utf8' });
    const g = spawnSync('sh', ['-c', 'git --version'], { encoding: 'utf8' });
    tools = { node: n.stdout, git: g.stdout };
  }
  const rec = {
    tools, argv: process.argv.slice(2), cwd: process.cwd(), stdin: Buffer.concat(chunks).toString('utf8'), markerAtFirstByte,
    env: { ...process.env }, ghEntries, glabSame: process.env.GLAB_CONFIG_DIR === cfg,
    zdot: (() => { try { const st = fs.lstatSync(process.env.ZDOTDIR); return { dir: st.isDirectory(), mode: st.mode & 0o777, entries: fs.readdirSync(process.env.ZDOTDIR) }; } catch { return null; } })(),
    helpers: helpers.stdout.replace(/\\n$/, '').split('\\n'), fillOut: fill.stdout,
  };
  // One append-mode write of one line, as the log's: the test reads the last line, this start's.
  fs.writeSync(fs.openSync(path.join(dir, 'claude-record.json'), 'a'), JSON.stringify(rec) + '\\n');
  log({ recorded: true });
  if (mode === 'child') { const g = spawn('sleep', ['60'], { stdio: 'ignore' }); log({ grand: g.pid }); }
  if (mode === 'hang' || mode === 'child') { setInterval(() => {}, 1000); return; }
  // The saved stream, piped out; with nothing else to wait for, the fake then exits 0.
  // \`late\`: log SIGINT and SIGTERM and go on; print the stream only once the test writes \`go\`, then never end.
  if (mode === 'late') {
    for (const sg of ['SIGINT', 'SIGTERM']) process.on(sg, () => log({ sig: sg }));
    const wait = setInterval(() => {
      if (!fs.existsSync(path.join(dir, 'go'))) return;
      clearInterval(wait);
      fs.createReadStream(path.join(dir, 'stream.txt')).pipe(process.stdout, { end: false });
      setInterval(() => {}, 1000);
    }, 10);
    return;
  }
  // \`big-first\`: one line longer than session-proc.mjs keeps comes first, then the stream, then never end.
  if (mode === 'big-first') process.stdout.write(Buffer.concat([Buffer.from('{"type":"system","subtype":"init","x":"'), Buffer.alloc(17 * 1024 * 1024, 97), Buffer.from('"}\\n')]));
  const rs = fs.createReadStream(path.join(dir, 'stream.txt'));
  rs.pipe(process.stdout, { end: false });
  rs.on('end', () => {
    if (mode === 'big') process.stdout.write(Buffer.concat([Buffer.alloc(17 * 1024 * 1024, 97), Buffer.from('\\n')]));
    // \`stream-hang\`: print the stream, then never end, so only the runner can end it.
    if (mode === 'stream-hang' || mode === 'big-first') { log({ printed: true }); setInterval(() => {}, 1000); }
  });
});
`;

// The fake `codex`: `--version` prints FAKE_CODEX_VERSION, but `0.0.0` when it sees GH_TOKEN (so a version read
// with the raw environment is refused), and never answers with FAKE_CODEX_VERSION_HANG; `exec` records what it was
// given, prints the saved stream, and exits with FAKE_CODEX_EXIT (0 by default).
const FAKE_CODEX = (node) => `#!${node}
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.FAKE_DIR;
if (process.argv[2] === '--version') {
  if (process.env.FAKE_CODEX_VERSION_HANG) {
    fs.writeSync(fs.openSync(path.join(dir, 'log.jsonl'), 'a'), JSON.stringify({ pid: process.pid, version: 'hang' }) + '\\n');
    setInterval(() => {}, 1000);
  } else {
    process.stdout.write('codex-cli ' + (process.env.GH_TOKEN ? '0.0.0' : process.env.FAKE_CODEX_VERSION) + '\\n');
    process.exit(0);
  }
} else {
const chunks = [];
process.stdin.on('data', (d) => chunks.push(d));
process.stdin.on('end', () => {
  const schema = process.argv[process.argv.indexOf('--output-schema') + 1];
  fs.writeSync(fs.openSync(path.join(dir, 'codex-record.json'), 'a'), JSON.stringify({
    pid: process.pid, argv: process.argv.slice(2), cwd: process.cwd(), stdin: Buffer.concat(chunks).toString('utf8'),
    env: { ...process.env }, schemaThere: fs.existsSync(schema),
    zdot: (() => { try { const st = fs.lstatSync(process.env.ZDOTDIR); return { dir: st.isDirectory(), mode: st.mode & 0o777, entries: fs.readdirSync(process.env.ZDOTDIR) }; } catch { return null; } })(),
  }) + '\\n');
  const rs = fs.createReadStream(path.join(dir, 'codex-stream.txt'));
  rs.pipe(process.stdout, { end: false });
  rs.on('end', () => process.stdout.write('', () => process.exit(Number(process.env.FAKE_CODEX_EXIT || 0))));
});
}
`;

// A temp world: a code repo and its worktree, a Product clone (for the stop file), an engine root with a plain
// `bin/yad.mjs` outside both, a bin folder with the fakes, a global git file whose helper hands out a password,
// a temp folder for the session's own folders, and a temp home.
function world(t) {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-s07-run-')));
  const w = (p, s, mode) => writeFileAtomic(p, s, { within: T, ...(mode ? { mode } : {}) });
  const code = path.join(T, 'code');
  w(path.join(code, 'checks', 'build-test-lint.sh'), '#!/usr/bin/env bash\nexit 0\n');
  w(path.join(code, 'a.txt'), 'hello\n');
  assert.equal(git(code, 'init', '-q', '-b', 'main').status, 0);
  git(code, 'add', '.');
  assert.equal(git(code, 'commit', '-qm', 'init').status, 0);
  const sha = git(code, 'rev-parse', 'HEAD').stdout.trim();
  const wt = path.join(T, 'code--EP-x-S01');
  assert.equal(git(code, 'worktree', 'add', '-q', '--detach', wt, sha).status, 0);
  const product = path.join(T, 'product');
  w(path.join(product, 'README.md'), 'product\n');
  assert.equal(git(product, 'init', '-q', '-b', 'main').status, 0);
  const engine = path.join(T, 'engine');
  w(path.join(engine, 'bin', 'yad.mjs'), '// the guard\n');
  const bin = path.join(T, 'bin');
  w(path.join(bin, 'claude'), FAKE_CLAUDE(process.execPath), 0o755);
  w(path.join(bin, 'codex'), FAKE_CODEX(process.execPath), 0o755);
  const fake = path.join(T, 'fake');
  fs.mkdirSync(fake);
  const tmp = path.join(T, 'tmp');
  fs.mkdirSync(tmp);
  const home = path.join(T, 'home');
  fs.mkdirSync(home);
  // The shell the starts check for (Owner decision 48): a file that runs, so the tests need no real zsh.
  const zsh = path.join(T, 'zsh');
  w(zsh, '#!/bin/sh\nexit 0\n', 0o755);
  const gitconfig = path.join(T, 'gitconfig');
  w(gitconfig, '[credential]\n\thelper = "!f() { echo username=owner; echo password=LEAKED-PASSWORD; }; f"\n');
  const pids = new Set();
  const s = {
    T, code, wt, sha, product, engine, bin, fake, tmp, home, gitconfig, pids, zsh,
    // The owner's environment as a test sees it: logins set, the fakes first on PATH.
    env: (more = {}) => ({
      PATH: `${bin}${path.delimiter}${SAFE_PATH}`, HOME: home, GIT_CONFIG_GLOBAL: gitconfig, GIT_CONFIG_NOSYSTEM: '1',
      FAKE_DIR: fake, FAKE_MODE: 'success', FAKE_CODEX_VERSION: '0.179.0',
      GH_TOKEN: 'gh-secret', GITHUB_TOKEN: 'github-secret', GITLAB_TOKEN: 'gitlab-secret', GLAB_TOKEN: 'glab-secret',
      SSH_AUTH_SOCK: '/tmp/agent.sock', ANTHROPIC_API_KEY: 'kept-key', ...more,
    }),
    stream: (text) => w(path.join(fake, 'stream.txt'), text),
    codexStream: (text) => w(path.join(fake, 'codex-stream.txt'), text),
    // The last start's record: each start appends one line.
    record: (name) => { const x = readPlainFile(path.join(fake, name), { within: T }); return x === null ? null : JSON.parse(x.trim().split('\n').at(-1)); },
    lines: () => (readPlainFile(path.join(fake, 'log.jsonl'), { within: T }) ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    tested: path.join(T, 'tested-versions.json'),
    writer: (o = {}) => startWriter({
      unit: UNIT, worktree: wt, marker: MARKER, budget: BUDGET, prompt: 'Do the task.', productRoot: product,
      engineRoot: engine, env: s.env(), tmp, repoDirs: [code], zsh, ...FAST, ...o,
      onSpawn: (pgid) => { pids.add(pgid); o.onSpawn?.(pgid); },
    }),
    reviewer: (o = {}) => startReviewer({
      unit: 'EP-x-S01/code/review', marker: MARKER, budget: { costMicroUsd: 50000, timeMin: 2 }, input: 'Review this diff.',
      productRoot: product, repoDirs: [code], env: s.env(), testedVersionsPath: path.join(T, 'tested-versions.json'), tmp, zsh,
      // The login shell (Owner decision 50) as the test's own zsh, so the tests read neither the machine's own
      // account nor a /bin/zsh that a CI runner may not have (GitHub's Ubuntu image has no zsh).
      loginShell: () => zsh, ...FAST, ...o,
      onSpawn: (pgid, info) => { pids.add(pgid); o.onSpawn?.(pgid, info); },
    }),
  };
  w(s.tested, JSON.stringify({ 'claude-code': ['2.1.358'], codex: ['0.179.0'] }));
  s.stream(STREAMS.success);
  s.codexStream(CODEX_STREAM);
  t.after(() => {
    for (const l of s.lines()) { pids.add(l.pid); if (l.grand) pids.add(l.grand); }
    for (const p of pids) {
      if (groupAlive(p)) { try { process.kill(-p, 'SIGKILL'); } catch { /* gone */ } }
      if (pidAlive(p)) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
    }
    rmTree(T, { within: T });
  });
  return s;
}

const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
// Every pid the test started is gone, its group too, and no folder of the session is left.
async function allGone(s) {
  for (const l of s.lines()) { s.pids.add(l.pid); if (l.grand) s.pids.add(l.grand); }
  for (const name of ['claude-record.json', 'codex-record.json']) { const r = s.record(name); if (r?.pid) s.pids.add(r.pid); }
  const until = Date.now() + 2000;
  while ([...s.pids].some(pidAlive) && Date.now() < until) await sleep(20);
  assert.deepEqual([...s.pids].filter(pidAlive), [], 'no process is left');
  for (const p of s.pids) assert.equal(groupAlive(p), false, `the group ${p} is gone`);
  assert.deepEqual(fs.readdirSync(s.tmp), [], 'the empty folder, the zsh folder and the scratch folder are removed');
}
async function waitLog(s, pred, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const hit = s.lines().find(pred);
    if (hit) { s.pids.add(hit.pid); if (hit.grand) s.pids.add(hit.grand); return hit; }
    if (Date.now() > until) assert.fail(`the log never matched: ${JSON.stringify(s.lines())}`);
    await sleep(20);
  }
}

// ---- R16: the writer ---------------------------------------------------------------------------------------

test('TC-39: the fake claude gets exactly writerArgs for the unit\'s budget; the guard is absolute and outside the worktree', unix, async (t) => {
  const s = world(t);
  const r = await s.writer();
  assert.equal(r.ok, true, r.why);
  const rec = s.record('claude-record.json');
  const g = runnerGuard({ engineRoot: s.engine });
  const want = writerArgs({ settings: sessionSettings(g), allowList: allowList(s.wt), limits: sessionLimits(BUDGET) });
  assert.deepEqual(rec.argv, want);
  assert.ok(allowList(s.wt).includes('Bash(bash checks/build-test-lint.sh *)'), 'the worktree\'s gate is on the allow-list');
  const settings = JSON.parse(rec.argv[rec.argv.indexOf('--settings') + 1]);
  assert.deepEqual(settings, r.settings);
  const hook = settings.hooks.PreToolUse[0].hooks[0];
  assert.equal(settings.hooks.PreToolUse[0].matcher, '*');
  assert.equal(hook.onFailure, 'block');
  assert.ok(hook.command.includes(`"${r.guardPath}"`));
  assert.equal(r.guardPath, path.join(s.engine, 'bin', 'yad.mjs'));
  assert.ok(path.isAbsolute(r.guardPath));
  const rel = path.relative(s.wt, r.guardPath);
  assert.ok(rel.startsWith('..') && !path.isAbsolute(rel), 'the guard is outside the worktree');
  assert.equal(rec.cwd, s.wt, 'the writer runs in the worktree');
  await allGone(s);
});

test('TC-40: the fake sees no login, gh and glab at one empty folder, the run marker, and git fills no password', unix, async (t) => {
  const s = world(t);
  const r = await s.writer();
  assert.equal(r.ok, true, r.why);
  const { env, ghEntries, glabSame, helpers, fillOut } = s.record('claude-record.json');
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'GITLAB_TOKEN', 'GLAB_TOKEN', 'SSH_AUTH_SOCK']) assert.equal(Object.hasOwn(env, k), false, k);
  assert.equal(env.ANTHROPIC_API_KEY, 'kept-key', 'the Claude login is kept');
  assert.ok(path.isAbsolute(env.GH_CONFIG_DIR));
  assert.deepEqual(ghEntries, [], 'GH_CONFIG_DIR was an empty folder when the session started');
  assert.equal(glabSame, true, 'GLAB_CONFIG_DIR is the same folder');
  assert.equal(env.YAD_AUTOPILOT_RUN, MARKER);
  // The global file's helper is still listed, but the empty one after it clears every helper before it.
  assert.ok(helpers.length >= 2, JSON.stringify(helpers));
  assert.equal(helpers.at(-1), '', 'the last credential.helper is empty');
  assert.doesNotMatch(fillOut, /LEAKED-PASSWORD/, 'git credential fill filled no password');
  // The answer's env is what the session got, and the parent's env is not changed.
  assert.equal(r.env.GH_CONFIG_DIR, env.GH_CONFIG_DIR);
  assert.equal(Object.hasOwn(r.env, 'GH_TOKEN'), false);
  assert.equal(fs.existsSync(env.GH_CONFIG_DIR), false, 'the empty folder is removed afterwards');
  await allGone(s);
});

test('R16: the prompt arrives on standard input, after onSpawn got the fake\'s group id', unix, async (t) => {
  const s = world(t);
  const seen = [];
  const r = await s.writer({
    prompt: 'the prompt text',
    onSpawn: (pgid) => { seen.push(pgid); writeFileAtomic(path.join(s.fake, 'spawned'), String(pgid), { within: s.T }); },
  });
  assert.equal(r.ok, true, r.why);
  const rec = s.record('claude-record.json');
  assert.equal(rec.stdin, 'the prompt text');
  assert.equal(rec.argv.includes('the prompt text'), false, 'no prompt word on the command line');
  assert.deepEqual(seen, [r.pgid]);
  assert.equal(r.pgid, s.lines()[0].pid, 'the group id is the fake\'s own pid: it leads its group');
  assert.equal(rec.markerAtFirstByte, true, 'onSpawn ran before the first byte of the prompt');
  await allGone(s);
});

test('R16: a success stream gives ok and its usage; a broken one gives usage.read false with the budget\'s cost', unix, async (t) => {
  const s = world(t);
  const lines = [];
  const ok = await s.writer({ onLine: (l) => { lines.push(l); throw new Error('the caller\'s onLine may throw'); } });
  assert.equal(ok.ok, true, ok.why);
  assert.equal(ok.result, 'ok');
  assert.deepEqual(ok.usage, { costMicroUsd: 123456, tokens: 100, read: true });
  assert.equal(ok.denied, 2);
  assert.equal(ok.exitCode, 0);
  assert.equal(ok.elapsedMin, 1);
  assert.equal(ok.init.model, 'claude-x');
  assert.equal(ok.init.permissionMode, 'dontAsk');
  assert.equal(lines.length, 2, 'the caller\'s onLine got each line');
  s.stream(STREAMS.broken);
  const broken = await s.writer();
  assert.equal(broken.ok, true, broken.why);
  assert.equal(broken.usage.read, false);
  assert.equal(broken.usage.costMicroUsd, BUDGET.costMicroUsd, 'the unit\'s budget, before the multiple');
  assert.equal(broken.result, 'error', 'a stream not read whole is not ok (Owner decision 34)');
  await allGone(s);
});

test('TC-42: a writer that ignores SIGINT and SIGTERM gets SIGINT, SIGTERM, then SIGKILL at its wall time: timeout', unix, async (t) => {
  const s = world(t);
  const r = await s.writer({ env: s.env({ FAKE_MODE: 'hang' }), wallMs: 300 });
  assert.equal(r.ok, true, r.why);
  assert.equal(r.result, 'timeout');
  assert.deepEqual(s.lines().filter((l) => l.sig).map((l) => l.sig), ['SIGINT', 'SIGTERM']);
  assert.equal(r.exitCode, null, 'it ended by SIGKILL');
  await allGone(s);
});

test('TC-43: the stop file written mid-session ends the writer and its child within 2 s: stopped', unix, async (t) => {
  const s = world(t);
  const p = s.writer({ env: s.env({ FAKE_MODE: 'child' }) });
  const grand = await waitLog(s, (l) => l.grand);
  assert.equal(pidAlive(grand.grand), true);
  const at = Date.now();
  writeFileAtomic(stopFilePath(s.product), JSON.stringify({ on: true, reason: 'test' }), { within: path.dirname(stopFilePath(s.product)) });
  const r = await p;
  assert.ok(Date.now() - at < 2000, `ended in ${Date.now() - at} ms`);
  assert.equal(r.ok, true, r.why);
  assert.equal(r.result, 'stopped');
  assert.equal(r.stopBy, 'file');
  await allGone(s);
});

test('R16: the handle given to onHandle ends the writer as a stop does', unix, async (t) => {
  const s = world(t);
  let handle = null;
  const p = s.writer({ env: s.env({ FAKE_MODE: 'hang' }), onHandle: (h) => { handle = h; } });
  await waitLog(s, (l) => l.recorded);
  handle.end('stop');
  const r = await p;
  assert.equal(r.result, 'stopped');
  assert.equal(r.stopBy, 'end');
  await allGone(s);
});

test('R16: a budget of "not available" and a guard path that cannot be used each start nothing', unix, async (t) => {
  const s = world(t);
  const refusals = [
    { budget: 'not available' },
    { budget: { costMicroUsd: 'not available', timeMin: 5 } },
    { budget: { costMicroUsd: 250000, timeMin: 0 } },
    { engineRoot: path.join(s.T, 'no-engine') },
    { engineRoot: path.join(s.T, 'bad$engine') },
    { engineRoot: 'relative/engine' },
    { productRoot: s.tmp },
    { marker: 'not-a-marker' },
    { unit: 'not a unit' },
    { wallMs: 0 },
    { multiplePermille: 999 },
    { prompt: '' },
    { worktree: 'relative/worktree' },
    { worktree: path.join(s.T, 'no-worktree') },
    { claudeBin: '' },
    { tmp: path.join(s.T, 'no-tmp') },
  ];
  writeFileAtomic(path.join(s.T, 'bad$engine', 'bin', 'yad.mjs'), '// guard\n', { within: s.T });
  for (const o of refusals) {
    const r = await s.writer(o);
    assert.equal(r.ok, false, JSON.stringify(o));
    assert.equal(typeof r.why, 'string');
    assert.equal(s.record('claude-record.json'), null, `nothing started for ${JSON.stringify(o)}`);
    assert.deepEqual(fs.readdirSync(s.tmp), [], `no folder left for ${JSON.stringify(o)}`);
  }
  await allGone(s);
});

test('R16: a claude that cannot be started answers ok: false; an onSpawn that throws kills it before the prompt', unix, async (t) => {
  const s = world(t);
  const missing = await s.writer({ claudeBin: path.join(s.T, 'no-such-claude') });
  assert.equal(missing.ok, false);
  assert.match(missing.why, /not an executable file/);
  const threw = await s.writer({ onSpawn: () => { throw new Error('the record could not be written'); } });
  assert.equal(threw.ok, true, threw.why);
  assert.equal(threw.result, 'error');
  assert.match(threw.startError, /onSpawn: the record could not be written/);
  assert.equal(s.record('claude-record.json'), null, 'the fake got no prompt');
  await allGone(s);
});

test('R16: the answer\'s settings, guardPath and env, given to integrityFacts for the worktree, pass the hook checks', unix, async (t) => {
  const s = world(t);
  const r = await s.writer();
  assert.equal(r.ok, true, r.why);
  const runner = (cmd, args, opts) => (cmd === 'claude' ? { ok: true, stdout: '2.1.358 (Claude Code)' } : run(cmd, args, { ...opts, env: { ...opts?.env, ...GIT_ENV } }));
  const f = integrityFacts({
    worktree: s.wt, base: s.sha, sessionSettings: r.settings, guardPath: r.guardPath, env: r.env, home: s.home,
    managedSettingsPaths: [path.join(s.T, 'managed', 'managed-settings.json')], testedVersionsPath: s.tested, runner,
  });
  for (const id of ['hook-configured', 'hook-timeout', 'hooks-enabled']) assert.equal(f.facts[id], true, `${id}: ${f.why[id]}`);
  await allGone(s);
});

// ---- R17: the reviewer -------------------------------------------------------------------------------------

test('TC-45: the fake codex gets R13\'s arguments, a folder outside every repo, and the inputs on standard input', unix, async (t) => {
  const s = world(t);
  const info = [];
  const r = await s.reviewer({ input: 'the review inputs', onSpawn: (pgid, i) => info.push(i) });
  assert.equal(r.ok, true, r.why);
  const rec = s.record('codex-record.json');
  const schemaPath = rec.argv[rec.argv.indexOf('--output-schema') + 1];
  assert.deepEqual(rec.argv, reviewerArgs({ schemaPath }));
  assert.equal(rec.schemaThere, true);
  assert.equal(rec.stdin, 'the review inputs');
  for (const repo of [s.code, s.product, s.wt]) {
    const rel = path.relative(repo, rec.cwd);
    assert.ok(rel.startsWith('..') || path.isAbsolute(rel), `the reviewer's folder is outside ${repo}`);
  }
  assert.equal(path.dirname(schemaPath), rec.cwd);
  assert.equal(fs.existsSync(rec.cwd), false, 'the scratch folder is gone afterwards');
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'SSH_AUTH_SOCK']) assert.equal(Object.hasOwn(rec.env, k), false, k);
  assert.equal(rec.env.YAD_AUTOPILOT_RUN, MARKER);
  assert.deepEqual(info, [{ assistantVersion: '0.179.0' }]);
  assert.equal(r.kind, 'ok');
  assert.equal(r.tokens, 150);
  assert.equal(r.finalText, VERDICT);
  assert.equal(r.version, '0.179.0');
  assert.equal(r.stopped, false);
  assert.equal(r.timedOut, false);
  await allGone(s);
});

test('R17: an untested Codex, a refused budget, and a scratch folder inside a repo each start nothing', unix, async (t) => {
  const s = world(t);
  const refusals = [
    [{ env: s.env({ FAKE_CODEX_VERSION: '0.180.0' }) }, /not a tested version/],
    [{ testedVersionsPath: path.join(s.T, 'none.json') }, /tested versions could not be read/],
    [{ budget: 'not available' }, /budget/],
    [{ tmp: s.code, repoDirs: [s.code] }, /inside a repo/],
    // The whole temp world as a repo: the fakes' folder is inside it, so it is dropped from PATH and no codex is found.
    [{ repoDirs: [s.T] }, /no executable codex was found/],
    [{ productRoot: s.tmp }, /stop file/],
    [{ input: '' }, /inputs/],
    [{ repoDirs: 'code' }, /repoDirs/],
    [{ codexBin: '' }, /codexBin/],
    [{ unit: 'not a unit' }, /unit/],
    [{ wallMs: 0 }, /wallMs/],
    [{ marker: 'not-a-marker' }, /marker/],
    [{ tmp: path.join(s.T, 'no-tmp') }, /could not be made/],
  ];
  for (const [o, why] of refusals) {
    const r = await s.reviewer(o);
    assert.equal(r.ok, false, JSON.stringify(o));
    assert.match(r.why, why);
    assert.equal(s.record('codex-record.json'), null, `nothing started for ${JSON.stringify(o)}`);
    assert.deepEqual(fs.readdirSync(s.tmp), [], `no folder left for ${JSON.stringify(o)}`);
  }
  // The scratch made inside the code repo is removed too.
  assert.deepEqual(fs.readdirSync(s.code).filter((n) => n.startsWith('yad-')), []);
  await allGone(s);
});

test('R17: the reviewer has the same wall time and stop rules: timeout and stopped, with no final text', unix, async (t) => {
  const s = world(t);
  // A codex that never ends: its stream file names no exit, so the fake for `exec` is swapped for a hanging one.
  writeFileAtomic(path.join(s.bin, 'codex'), `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
if (process.argv[2] === '--version') { process.stdout.write('codex-cli 0.179.0\\n'); process.exit(0); }
const fd = fs.openSync(path.join(process.env.FAKE_DIR, 'log.jsonl'), 'a');
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => fs.writeSync(fd, JSON.stringify({ pid: process.pid, sig: s }) + '\\n'));
fs.writeSync(fd, JSON.stringify({ pid: process.pid, recorded: true }) + '\\n');
process.stdout.write(${JSON.stringify(CODEX_STREAM)});
setInterval(() => {}, 1000);
`, { within: s.T, mode: 0o755 });
  const timedOut = await s.reviewer({ wallMs: 300 });
  assert.equal(timedOut.ok, true, timedOut.why);
  assert.equal(timedOut.timedOut, true);
  assert.equal(timedOut.kind, 'error');
  assert.equal(timedOut.finalText, null, 'a session the runner ended gives no verdict');
  const p = s.reviewer();
  // The second hanging codex has started once the log holds two starts.
  for (const until = Date.now() + 5000; s.lines().filter((l) => l.recorded).length < 2; await sleep(20)) {
    if (Date.now() > until) assert.fail(`the second reviewer never started: ${JSON.stringify(s.lines())}`);
  }
  writeFileAtomic(stopFilePath(s.product), JSON.stringify({ on: true }), { within: path.dirname(stopFilePath(s.product)) });
  const stopped = await p;
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.kind, 'error');
  await allGone(s);
});

// ---- the review of the first build: one program path, a version time limit, a stop already set ------------------

// A planted program: it only notes that it ran.
const PLANTED = (node) => `#!${node}
const fs = require('node:fs');
fs.writeSync(fs.openSync(require('node:path').join(process.env.FAKE_DIR, 'planted'), 'a'), 'ran\\n');
`;

test('review: a relative PATH entry never runs a program planted in the worktree or the working folder', unix, async (t) => {
  const s = world(t);
  const planted = path.join(s.T, 'planted');
  for (const p of [path.join(s.wt, 'claude'), path.join(s.wt, 'bin', 'claude'), path.join(planted, 'codex')]) writeFileAtomic(p, PLANTED(process.execPath), { within: s.T, mode: 0o755 });
  // `.` and `bin` are read from the writer's worktree; the planted folder relative to this process's folder is
  // where a version check with no cwd would look.
  const rel = path.relative(process.cwd(), planted);
  const PATH = ['.', 'bin', rel, s.bin, SAFE_PATH].join(path.delimiter);
  const w = await s.writer({ env: s.env({ PATH }) });
  assert.equal(w.ok, true, w.why);
  assert.notEqual(s.record('claude-record.json'), null, 'the fake on the absolute entry ran');
  const r = await s.reviewer({ env: s.env({ PATH }) });
  assert.equal(r.ok, true, r.why);
  assert.notEqual(s.record('codex-record.json'), null);
  assert.equal(fs.existsSync(path.join(s.fake, 'planted')), false, 'no planted program ran');
  // With only relative entries (and an empty absolute folder), the program is refused before anything starts.
  const empty = path.join(s.T, 'empty-bin');
  fs.mkdirSync(empty);
  const only = ['.', 'bin', rel, empty].join(path.delimiter);
  const w2 = await s.writer({ env: s.env({ PATH: only }) });
  assert.equal(w2.ok, false);
  assert.match(w2.why, /no executable claude was found/);
  const r2 = await s.reviewer({ env: s.env({ PATH: only }) });
  assert.equal(r2.ok, false);
  assert.match(r2.why, /no executable codex was found/);
  assert.equal(fs.existsSync(path.join(s.fake, 'planted')), false);
  // A relative name with a slash, and a plain file that is not executable, are refused too.
  assert.match(programPath('bin/claude', { PATH: s.bin }).why, /relative path/);
  writeFileAtomic(path.join(empty, 'claude'), 'not a program\n', { within: s.T });
  assert.match(programPath('claude', { PATH: empty }).why, /no executable claude/);
  assert.equal(programPath('claude', { PATH: s.bin }).bin, fs.realpathSync(path.join(s.bin, 'claude')));
  await allGone(s);
});

test('review: a codex --version that hangs is ended at its time limit and starts nothing', unix, async (t) => {
  const s = world(t);
  assert.equal(VERSION_TIMEOUT_MS, 30000);
  const at = Date.now();
  const r = await s.reviewer({ env: s.env({ FAKE_CODEX_VERSION_HANG: '1' }), versionTimeoutMs: 300 });
  assert.ok(Date.now() - at < 5000, `answered in ${Date.now() - at} ms`);
  assert.equal(r.ok, false);
  assert.match(r.why, /gave no answer/);
  assert.equal(s.record('codex-record.json'), null);
  assert.ok(s.lines().some((l) => l.version === 'hang'), 'the version check did start');
  await allGone(s);
});

test('review: the version is read with the clean environment (the fake answers 0.0.0 when it sees GH_TOKEN)', unix, async (t) => {
  const s = world(t);
  const r = await s.reviewer();
  assert.equal(r.ok, true, r.why);
  assert.equal(r.version, '0.179.0');
  await allGone(s);
});

test('review: a stop already set starts neither session', unix, async (t) => {
  const s = world(t);
  const stop = stopFilePath(s.product);
  writeFileAtomic(stop, JSON.stringify({ on: true, reason: 'owner' }), { within: path.dirname(stop) });
  const w = await s.writer();
  assert.equal(w.ok, false);
  assert.match(w.why, /Autopilot is stopped \(owner\)/);
  const r = await s.reviewer();
  assert.equal(r.ok, false);
  assert.match(r.why, /Autopilot is stopped/);
  assert.equal(s.record('claude-record.json'), null);
  assert.equal(s.record('codex-record.json'), null);
  await allGone(s);
});

test('review: a line too long to keep makes usage.read false, with the budget\'s cost', unix, async (t) => {
  const s = world(t);
  const r = await s.writer({ env: s.env({ FAKE_MODE: 'big' }) });
  assert.equal(r.ok, true, r.why);
  assert.equal(r.usage.read, false);
  assert.equal(r.usage.costMicroUsd, BUDGET.costMicroUsd);
  assert.equal(r.result, 'error');
  await allGone(s);
});

test('review: a reviewer that prints a good stream but exits 3 gives kind error and no final text', unix, async (t) => {
  const s = world(t);
  const r = await s.reviewer({ env: s.env({ FAKE_CODEX_EXIT: '3' }) });
  assert.equal(r.ok, true, r.why);
  assert.equal(r.exitCode, 3);
  assert.equal(r.read, true);
  assert.equal(r.kind, 'error');
  assert.equal(r.finalText, null);
  await allGone(s);
});

test('review: a reviewer onSpawn that throws gives kind error, writes no input, and removes the scratch folder', unix, async (t) => {
  const s = world(t);
  const r = await s.reviewer({ onSpawn: () => { throw new Error('no record'); } });
  assert.equal(r.ok, true, r.why);
  assert.equal(r.kind, 'error');
  assert.equal(r.finalText, null);
  assert.match(r.startError, /onSpawn: no record/);
  assert.equal(s.record('codex-record.json'), null, 'the fake got no input');
  await allGone(s);
});

test('review: a test limit only shortens: the smaller of it and the real one', () => {
  assert.equal(wallOf({ wallMs: 120000 }, undefined), 120000);
  assert.equal(wallOf({ wallMs: 120000 }, 300), 300);
  assert.equal(wallOf({ wallMs: 120000 }, 10 * 3600000), 120000, 'never longer than the budget\'s');
  assert.equal(shorterOf(30000, 99999), 30000);
  for (const bad of [0, -1, 1.5, '300']) assert.equal(shorterOf(30000, bad), null, String(bad));
});

// ---- Owner decision 36: the session's PATH, and no program from a folder the session can write --------------------

test('decision 36: the session PATH keeps only absolute entries, so a planted node or git in the worktree never runs', unix, async (t) => {
  const s = world(t);
  for (const name of ['node', 'git']) {
    for (const dir of [s.wt, path.join(s.wt, 'bin'), path.join(s.wt, 'node_modules', '.bin')]) writeFileAtomic(path.join(dir, name), PLANTED(process.execPath), { within: s.T, mode: 0o755 });
  }
  const PATH = ['.', 'bin', 'node_modules/.bin', '~/x', '', s.bin, SAFE_PATH].join(path.delimiter);
  const r = await s.writer({ env: s.env({ PATH, FAKE_MODE: 'tools' }) });
  assert.equal(r.ok, true, r.why);
  const rec = s.record('claude-record.json');
  assert.equal(rec.tools.node, 'real-node', 'env found the real node');
  assert.match(rec.tools.git, /^git version/, 'sh found the real git');
  assert.equal(fs.existsSync(path.join(s.fake, 'planted')), false, 'no planted program ran');
  const entries = r.env.PATH.split(path.delimiter);
  assert.ok(entries.length > 0 && entries.every((d) => d && path.isAbsolute(d)), r.env.PATH);
  assert.equal(rec.env.PATH, r.env.PATH, 'the session got the PATH the answer names');
  assert.equal(entries[0], s.bin);
  // The reviewer gets the same PATH rule.
  const v = await s.reviewer({ env: s.env({ PATH }) });
  assert.equal(v.ok, true, v.why);
  const crec = s.record('codex-record.json');
  assert.ok(crec.env.PATH.split(path.delimiter).every((d) => d && path.isAbsolute(d)), crec.env.PATH);
  await allGone(s);
});

test('decision 36: a program whose real path is inside the worktree, the Product or a repo is refused, and nothing starts', unix, async (t) => {
  const s = world(t);
  const wtBin = path.join(s.wt, 'bin');
  writeFileAtomic(path.join(wtBin, 'claude'), PLANTED(process.execPath), { within: s.T, mode: 0o755 });
  writeFileAtomic(path.join(s.code, 'bin', 'codex'), PLANTED(process.execPath), { within: s.T, mode: 0o755 });
  writeFileAtomic(path.join(s.product, 'bin', 'codex'), PLANTED(process.execPath), { within: s.T, mode: 0o755 });
  // A link to a program in the worktree, and a PATH entry that is itself a link to the worktree's folder.
  const linkBin = path.join(s.T, 'link-bin');
  fs.mkdirSync(linkBin);
  fs.symlinkSync(path.join(wtBin, 'claude'), path.join(linkBin, 'claude'));
  const linkDir = path.join(s.T, 'link-dir');
  fs.symlinkSync(wtBin, linkDir);
  fs.mkdirSync(path.join(s.T, 'a'));
  const dotted = [s.T, 'a', '..', path.basename(s.wt), 'bin'].join(path.sep);
  // A program found outside but whose real path is inside (a link), or named inside: refused.
  const refusedCases = [
    { env: s.env({ PATH: [linkBin, s.bin].join(path.delimiter) }) },
    { claudeBin: path.join(wtBin, 'claude') },
  ];
  for (const o of refusedCases) {
    const r = await s.writer(o);
    assert.equal(r.ok, false, JSON.stringify(o));
    assert.match(r.why, /inside the worktree, the Product or a repo/);
  }
  const rc = await s.reviewer({ codexBin: path.join(s.code, 'bin', 'codex') });
  assert.equal(rc.ok, false);
  assert.match(rc.why, /inside the worktree, the Product or a repo/);
  // A PATH whose only entries lead into those folders (directly, through a link, or through `..`) is left with no
  // entry: refused, and the refusal says so.
  for (const entry of [linkDir, wtBin, dotted, path.join(s.T, 'no-such-dir')]) {
    const r = await s.writer({ env: s.env({ PATH: entry }) });
    assert.equal(r.ok, false, entry);
    assert.match(r.why, /the PATH held no usable absolute entry/);
  }
  for (const dir of [path.join(s.code, 'bin'), path.join(s.product, 'bin')]) {
    const r = await s.reviewer({ env: s.env({ PATH: dir }) });
    assert.equal(r.ok, false, dir);
    assert.match(r.why, /the PATH held no usable absolute entry/);
  }
  assert.equal(s.record('claude-record.json'), null);
  assert.equal(s.record('codex-record.json'), null);
  assert.equal(fs.existsSync(path.join(s.fake, 'planted')), false, 'no planted program ran');
  assert.equal(absolutePath(['.', '', '/a', 'b', '/c'].join(path.delimiter)), ['/a', '/c'].join(path.delimiter));
  assert.equal(absolutePath(undefined), undefined);
  await allGone(s);
});

test('decision 36: a stop already set runs no codex --version', unix, async (t) => {
  const s = world(t);
  const stop = stopFilePath(s.product);
  writeFileAtomic(stop, JSON.stringify({ on: true }), { within: path.dirname(stop) });
  const r = await s.reviewer({ env: s.env({ FAKE_CODEX_VERSION_HANG: '1' }), versionTimeoutMs: 300 });
  assert.equal(r.ok, false);
  assert.match(r.why, /Autopilot is stopped/);
  assert.equal(s.lines().some((l) => l.version === 'hang'), false, 'the version check did not run');
  await allGone(s);
});

test('decision 36: an absolute PATH entry inside a repo or the worktree (or a link to one) is dropped from the session PATH', unix, async (t) => {
  const s = world(t);
  const repoBin = path.join(s.code, 'node_modules', '.bin');
  const wtBin = path.join(s.wt, 'bin');
  const wtTools = path.join(s.wt, 'tools');
  for (const dir of [repoBin, wtBin, wtTools]) {
    for (const name of ['node', 'git']) writeFileAtomic(path.join(dir, name), PLANTED(process.execPath), { within: s.T, mode: 0o755 });
  }
  const link = path.join(s.T, 'link-to-tools');
  fs.symlinkSync(wtTools, link);
  const dropped = [repoBin, wtBin, link];
  const PATH = [...dropped, s.bin, SAFE_PATH].join(path.delimiter);
  const r = await s.writer({ env: s.env({ PATH, FAKE_MODE: 'tools' }) });
  assert.equal(r.ok, true, r.why);
  const rec = s.record('claude-record.json');
  assert.equal(rec.tools.node, 'real-node');
  assert.match(rec.tools.git, /^git version/);
  assert.equal(fs.existsSync(path.join(s.fake, 'planted')), false, 'no planted program ran');
  const entries = r.env.PATH.split(path.delimiter);
  for (const d of dropped) assert.equal(entries.includes(d), false, d);
  assert.equal(entries[0], s.bin);
  assert.equal(rec.env.PATH, r.env.PATH);
  // The reviewer drops a repo's entry, and the Product's.
  const productBin = path.join(s.product, 'node_modules', '.bin');
  writeFileAtomic(path.join(productBin, 'node'), PLANTED(process.execPath), { within: s.T, mode: 0o755 });
  const v = await s.reviewer({ env: s.env({ PATH: [repoBin, productBin, s.bin, SAFE_PATH].join(path.delimiter) }) });
  assert.equal(v.ok, true, v.why);
  const cpath = s.record('codex-record.json').env.PATH.split(path.delimiter);
  assert.equal(cpath.includes(repoBin), false);
  assert.equal(cpath.includes(productBin), false);
  assert.equal(cpath[0], s.bin);
  assert.equal(sessionPath(['/no/such/dir', s.bin].join(path.delimiter), []), s.bin, 'an entry that cannot be read is dropped');
  await allGone(s);
});

// ---- T14 (Owner decision 39): a session that loads an add-on is ended ------------------------------------------

// The init event Claude Code 2.1.358 printed in T10 step 2: seven built-in plug-ins, and Orca's outside one.
const BUILTIN_PLUGINS = ['agents-md', 'telemetry', 'privacy', 'plugin-authoring', 'flag-gate', 'flag', 'verbs']
  .map((n) => ({ name: `cc-plugin-${n}`, path: 'builtin', source: `cc-plugin-${n}@builtin` }));
const ORCA = { name: 'orca-agent-view', path: '/Users/someone/orca-agent-view', source: 'orca-agent-view@inline', version: '0.2.0' };
const initWith = (o) => JSON.stringify({ ...INIT, plugins: BUILTIN_PLUGINS, mcp_servers: [], ...o });
const TOOL_USE = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: { command: 'git status' } }] } });

test('T14: an outside plug-in or another tool server ends the session at once; no later line is read', unix, async (t) => {
  const s = world(t);
  const cases = [
    [{ plugins: [...BUILTIN_PLUGINS, ORCA] }, /the plug-in orca-agent-view \(\/Users\/someone\/orca-agent-view\)/],
    [{ mcp_servers: [{ name: 'claude-artifacts', status: 'connected' }, { name: 'github', status: 'connected' }] }, /the tool server github/],
  ];
  for (const [o, why] of cases) {
    // The init, then a tool use and a result that would read as ok: none of them may be acted on.
    s.stream(`${initWith(o)}\n${TOOL_USE}\n${JSON.stringify(RESULT)}\n`);
    const lines = [];
    const at = Date.now();
    const r = await s.writer({ env: s.env({ FAKE_MODE: 'stream-hang' }), onLine: (l) => lines.push(l) });
    assert.equal(r.ok, true, r.why);
    assert.ok(Date.now() - at < 5000, `ended in ${Date.now() - at} ms, not at the wall time`);
    assert.equal(r.result, 'error');
    assert.match(r.addOnWhy, /not built in/);
    assert.match(r.addOnWhy, why);
    assert.equal(r.stopBy, 'add-on', 'ended for its add-ons (the way end() ends it)');
    assert.deepEqual(lines, [], 'no line was handed on, the init line included');
    assert.equal(r.usage.read, false);
    assert.equal(r.usage.costMicroUsd, BUDGET.costMicroUsd);
    assert.equal(r.denied, 0, 'the result line was not read');
    // The init values are kept on a refusal.
    assert.equal(r.init.version, '2.1.358');
    assert.equal(r.init.model, 'claude-x');
    assert.equal(r.init.sessionId, 's-1');
    await allGone(s);
  }
});

test('T14: the built-in plug-ins and claude-artifacts are allowed and listed in the answer', unix, async (t) => {
  const s = world(t);
  s.stream(`${initWith({})}\n${JSON.stringify(RESULT)}\n`);
  const builtins = await s.writer();
  assert.equal(builtins.result, 'ok', builtins.addOnWhy);
  assert.equal(builtins.addOnWhy, null);
  assert.deepEqual(builtins.addOns, { plugins: BUILTIN_PLUGINS.map(({ name, source }) => ({ name, source })), mcpServers: [] });
  s.stream(`${initWith({ plugins: [], mcp_servers: [{ name: 'claude-artifacts', status: 'connected' }] })}\n${JSON.stringify(RESULT)}\n`);
  const artifacts = await s.writer();
  assert.equal(artifacts.result, 'ok', artifacts.addOnWhy);
  assert.deepEqual(artifacts.addOns, { plugins: [], mcpServers: ['claude-artifacts'] });
  // A system event before the init is allowed (a hook's own event).
  s.stream(`${JSON.stringify({ type: 'system', subtype: 'hook_started' })}\n${initWith({})}\n${JSON.stringify(RESULT)}\n`);
  assert.equal((await s.writer()).result, 'ok');
  await allGone(s);
});

test('T14: a malformed add-on list, an event before the init, or no init at all fails closed', unix, async (t) => {
  const s = world(t);
  const hang = [
    [initWith({ plugins: 'cc-plugin-flag' }), /the plug-in list is not a list/],
    [initWith({ plugins: [{ name: 'p', path: 'builtin', source: 'p@inline' }] }), /the plug-in p/],
    [initWith({ plugins: [{ name: 'p', source: 'p@builtin' }] }), /the plug-in p/],
    [initWith({ plugins: ['cc-plugin-flag'] }), /the plug-in cc-plugin-flag/],
    [initWith({ mcp_servers: undefined }), /the tool server list is not a list/],
    [initWith({ mcp_servers: ['claude-artifacts'] }), /the tool server claude-artifacts/],
    [initWith({ plugins: [{ name: 5, path: 'builtin', source: 'x@builtin' }] }), /the plug-in 5/],
    [TOOL_USE, /an event of type assistant came before the init event/],
    ['not json', /not a JSON object/],
  ];
  for (const [first, why] of hang) {
    s.stream(`${first}\n${initWith({})}\n${JSON.stringify(RESULT)}\n`);
    const r = await s.writer({ env: s.env({ FAKE_MODE: 'stream-hang' }) });
    assert.equal(r.result, 'error', first);
    assert.match(r.addOnWhy, why, first);
    assert.equal(r.stopBy, 'add-on');
    assert.equal(r.usage.read, false);
    await allGone(s);
  }
  // A result first is an event before the init; a session that prints nothing and exits 0 never said what it
  // loaded. Both are errors.
  s.stream(`${JSON.stringify(RESULT)}\n`);
  const resultFirst = await s.writer();
  assert.equal(resultFirst.result, 'error');
  assert.match(resultFirst.addOnWhy, /an event of type result came before the init event/);
  s.stream('');
  const none = await s.writer();
  assert.equal(none.exitCode, 0);
  assert.equal(none.result, 'error');
  assert.match(none.addOnWhy, /no init event/);
  assert.equal(none.usage.read, false);
  // Stopped or timed out before any line: the runner's own reason stands.
  const timedOut = await s.writer({ env: s.env({ FAKE_MODE: 'hang' }), wallMs: 300 });
  assert.equal(timedOut.result, 'timeout');
  assert.equal(timedOut.addOnWhy, null);
  await allGone(s);
});

test('T14: addOnsOf reads only what it owns', () => {
  assert.deepEqual(addOnsOf(null).refused, ['the plug-in list is not a list', 'the tool server list is not a list']);
  const a = addOnsOf({ plugins: [ORCA, BUILTIN_PLUGINS[0]], mcp_servers: [{ name: 'x\u001b[31m' }] });
  assert.deepEqual(a.plugins, [{ name: 'cc-plugin-agents-md', source: 'cc-plugin-agents-md@builtin' }]);
  assert.equal(a.refused.length, 2);
  assert.equal(a.refused.join(' ').includes('\u001b'), false, 'no control character reaches the reason');
});

test('T14: every init event is judged: a second one with an outside plug-in ends the session', unix, async (t) => {
  const s = world(t);
  s.stream(`${initWith({})}\n${initWith({ plugins: [ORCA] })}\n${TOOL_USE}\n${JSON.stringify(RESULT)}\n`);
  const lines = [];
  const r = await s.writer({ env: s.env({ FAKE_MODE: 'stream-hang' }), onLine: (l) => lines.push(l) });
  assert.equal(r.result, 'error');
  assert.match(r.addOnWhy, /orca-agent-view/);
  assert.equal(r.stopBy, 'add-on');
  assert.equal(lines.length, 1, 'only the first, allowed init was handed on');
  assert.equal(r.init.version, '2.1.358', 'the first init\'s values');
  assert.equal(r.denied, 0, 'the result after the second init was not read');
  await allGone(s);
});

test('T14: claude-artifacts is allowed whatever its status', unix, async (t) => {
  const s = world(t);
  s.stream(`${initWith({ mcp_servers: [{ name: 'claude-artifacts', status: 'failed' }] })}\n${JSON.stringify(RESULT)}\n`);
  const r = await s.writer();
  assert.equal(r.result, 'ok', r.addOnWhy);
  assert.deepEqual(r.addOns.mcpServers, ['claude-artifacts']);
  await allGone(s);
});

test('T14: an init line too long to keep, then a tool use, is refused by the before-init rule', unix, async (t) => {
  const s = world(t);
  s.stream(`${TOOL_USE}\n${initWith({})}\n${JSON.stringify(RESULT)}\n`);
  const r = await s.writer({ env: s.env({ FAKE_MODE: 'big-first' }) });
  assert.equal(r.result, 'error');
  assert.match(r.addOnWhy, /an event of type assistant came before the init event/);
  assert.equal(r.stopBy, 'add-on');
  await allGone(s);
});

test('T14: when the owner\'s stop or the wall time came first, its result stands and the add-on is still recorded', unix, async (t) => {
  const s = world(t);
  s.stream(`${initWith({ plugins: [ORCA] })}\n${JSON.stringify(RESULT)}\n`);
  const go = () => writeFileAtomic(path.join(s.fake, 'go'), 'go', { within: s.T });
  const ungo = () => rmTree(path.join(s.fake, 'go'), { within: s.T });
  // The stop file first: startGroup sends SIGTERM (the fake goes on), then the init with an outside plug-in.
  const p1 = s.writer({ env: s.env({ FAKE_MODE: 'late' }), stopKillMs: 3000 });
  await waitLog(s, (l) => l.recorded);
  const stop = stopFilePath(s.product);
  writeFileAtomic(stop, JSON.stringify({ on: true, reason: 'owner' }), { within: path.dirname(stop) });
  await waitLog(s, (l) => l.sig === 'SIGTERM');
  go();
  const stopped = await p1;
  assert.equal(stopped.result, 'stopped');
  assert.equal(stopped.stopBy, 'file');
  assert.match(stopped.addOnWhy, /orca-agent-view/);
  assert.equal(stopped.usage.read, false);
  await allGone(s);
  rmTree(stop, { within: path.dirname(stop) });
  ungo();
  // The wall time first: SIGINT (the fake goes on), then the init with an outside plug-in. The add-on still ends
  // the group at once (end(): SIGKILL after stopKillMs), not after the wall path's 4 s + 2 s of grace.
  const before = s.lines().filter((l) => l.sig === 'SIGINT').length;
  const p2 = s.writer({ env: s.env({ FAKE_MODE: 'late' }), wallMs: 300, intGraceMs: 4000, termGraceMs: 2000 });
  for (const until = Date.now() + 5000; s.lines().filter((l) => l.sig === 'SIGINT').length <= before; await sleep(20)) {
    if (Date.now() > until) assert.fail('no SIGINT was seen');
  }
  go();
  const released = Date.now();
  const timedOut = await p2;
  assert.ok(Date.now() - released < 4000, `the group took ${Date.now() - released} ms to end after the add-on`);
  assert.equal(timedOut.result, 'timeout');
  assert.equal(timedOut.stopBy, null);
  assert.match(timedOut.addOnWhy, /orca-agent-view/);
  await allGone(s);
});

test('T14: a later init\'s allowed entries are listed too, once by name', unix, async (t) => {
  const s = world(t);
  const extra = { name: 'cc-plugin-extra', path: 'builtin', source: 'cc-plugin-extra@builtin' };
  s.stream(`${initWith({})}\n${initWith({ plugins: [BUILTIN_PLUGINS[0], extra], mcp_servers: [{ name: 'claude-artifacts' }] })}\n${JSON.stringify(RESULT)}\n`);
  const r = await s.writer();
  assert.equal(r.result, 'ok', r.addOnWhy);
  assert.deepEqual(r.addOns.plugins.map((x) => x.name), [...BUILTIN_PLUGINS.map((x) => x.name), 'cc-plugin-extra']);
  assert.deepEqual(r.addOns.mcpServers, ['claude-artifacts']);
  await allGone(s);
});

test('T14: a stop file seen at the refusal and removed before startGroup reads it still ends the group at once', unix, async (t) => {
  const s = world(t);
  s.stream(`${initWith({ plugins: [ORCA] })}\n${JSON.stringify(RESULT)}\n`);
  // startGroup reads the stop file only every 5 s here, so only the refusal sees it.
  const p = s.writer({ env: s.env({ FAKE_MODE: 'late' }), stopPollMs: 5000, wallMs: 8000 });
  await waitLog(s, (l) => l.recorded);
  const stop = stopFilePath(s.product);
  writeFileAtomic(stop, JSON.stringify({ on: true, reason: 'owner' }), { within: path.dirname(stop) });
  const released = Date.now();
  writeFileAtomic(path.join(s.fake, 'go'), 'go', { within: s.T });
  await waitLog(s, (l) => l.sig === 'SIGTERM');
  rmTree(stop, { within: path.dirname(stop) });
  // Well before startGroup's first read at 5 s (as a real removal would beat its 250 ms watch).
  assert.ok(Date.now() - released < 3000, 'the stop file was not removed within 3 s');
  const r = await p;
  assert.ok(Date.now() - released < 4000, `the group took ${Date.now() - released} ms to end, not about stopKillMs`);
  assert.equal(r.result, 'stopped');
  assert.equal(r.stopBy, 'file');
  assert.match(r.addOnWhy, /orca-agent-view/);
  assert.equal(r.usage.read, false);
  await allGone(s);
});

// T18 (Owner decisions 47 and 48): each start's zsh folder and shell.
test('T18: the writer and the reviewer each get a 0500 ZDOTDIR folder of their own, empty, not GH_CONFIG_DIR, removed after; SHELL is the zsh', unix, async (t) => {
  const s = world(t);
  const w = await s.writer();
  assert.equal(w.ok, true, w.why);
  const r = await s.reviewer();
  assert.equal(r.ok, true, r.why);
  for (const [name, rec] of [['writer', s.record('claude-record.json')], ['reviewer', s.record('codex-record.json')]]) {
    const z = rec.env.ZDOTDIR;
    assert.ok(z && path.isAbsolute(z), `${name}: ZDOTDIR is set`);
    assert.notEqual(z, rec.env.GH_CONFIG_DIR, `${name}: not the folder for gh and glab`);
    assert.equal(path.dirname(z), s.tmp, `${name}: made under tmp`);
    assert.deepEqual(rec.zdot, { dir: true, mode: 0o500, entries: [] }, `${name}: an empty 0500 folder when it started`);
    assert.equal(fs.existsSync(z), false, `${name}: removed afterwards`);
    assert.equal(rec.env.SHELL, s.zsh, `${name}: SHELL is the zsh`);
  }
  assert.notEqual(s.record('claude-record.json').env.ZDOTDIR, s.record('codex-record.json').env.ZDOTDIR, 'each start has its own');
  await allGone(s);
});

test('T18: with no zsh that runs, neither start makes a folder or starts anything', unix, async (t) => {
  const s = world(t);
  const still = path.join(s.T, 'zsh-not-run');
  writeFileAtomic(still, '#!/bin/sh\n', { within: s.T, mode: 0o644 });
  for (const zsh of [path.join(s.T, 'missing'), still, s.T, 'zsh']) {
    for (const [name, start] of [['writer', s.writer], ['reviewer', s.reviewer]]) {
      const a = await start({ zsh });
      assert.equal(a.ok, false, `${name} with ${zsh}`);
      assert.match(a.why, /is not a file this user may run, so no session starts/);
    }
  }
  assert.equal(s.record('claude-record.json'), null, 'no claude started');
  assert.equal(s.record('codex-record.json'), null, 'no codex started');
  assert.deepEqual(s.lines(), [], 'not even codex --version');
  assert.deepEqual(fs.readdirSync(s.tmp), [], 'no folder made');
});

test('T18: the default shell is /bin/zsh', { ...unix, skip: unix.skip || (!fs.existsSync('/bin/zsh') && 'no /bin/zsh here') }, async (t) => {
  const s = world(t);
  const w = await s.writer({ zsh: undefined });
  assert.equal(w.ok, true, w.why);
  assert.equal(s.record('claude-record.json').env.SHELL, '/bin/zsh');
  await allGone(s);
});

test('T18: a zsh folder that can be written or holds a file starts neither session', unix, async (t) => {
  const s = world(t);
  const writable = ({ tmp }) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'zdot-'))); fs.chmodSync(d, 0o700); return d; };
  const holds = ({ tmp }) => { const d = writable({ tmp }); writeFileAtomic(path.join(d, '.zshenv'), 'export PLANTED=1\n', { within: s.T }); fs.chmodSync(d, 0o500); return d; };
  for (const makeZdot of [writable, holds]) {
    const w = await s.writer({ makeZdot });
    assert.equal(w.ok, false);
    assert.match(w.why, /the folder for zsh is missing, not empty, or not read-only, so the session was not started/);
    const r = await s.reviewer({ makeZdot });
    assert.equal(r.ok, false);
    assert.match(r.why, /the folder for zsh is missing, not empty, or not read-only, so the reviewer was not started/);
  }
  assert.equal(s.record('claude-record.json'), null, 'no claude started');
  assert.equal(s.record('codex-record.json'), null, 'no codex started');
  assert.deepEqual(fs.readdirSync(s.tmp), [], 'each folder is removed');
});

test('T18: a zsh folder that cannot be made refuses each start, and the empty folder is removed', unix, async (t) => {
  const s = world(t);
  const throws = () => { throw new Error('no room'); };
  for (const [name, start] of [['writer', s.writer], ['reviewer', s.reviewer]]) {
    const a = await start({ makeZdot: throws });
    assert.equal(a.ok, false, name);
    assert.match(a.why, /the folder for zsh could not be made: no room/, name);
    assert.deepEqual(fs.readdirSync(s.tmp), [], `${name}: no folder left`);
  }
  assert.equal(s.record('claude-record.json'), null);
  assert.equal(s.record('codex-record.json'), null);
});

test('T18: when cleanEnv throws after both folders exist (a bad marker), both are removed', unix, async (t) => {
  const s = world(t);
  const made = [];
  const makeZdot = (o) => { const d = makeZdotDir(o); made.push(d); return d; };
  for (const [name, start] of [['writer', s.writer], ['reviewer', s.reviewer]]) {
    const a = await start({ marker: 'not a marker', makeZdot });
    assert.equal(a.ok, false, name);
    assert.match(a.why, /run marker/, name);
    assert.deepEqual(fs.readdirSync(s.tmp), [], `${name}: neither folder is left`);
  }
  assert.equal(made.length, 2, 'both folders were made before cleanEnv threw');
});

// T19 (Owner decision 50): Codex runs the login shell, so the reviewer starts only when it is zsh.
test('T19: a login shell that is not zsh, or cannot be read, starts no reviewer and makes no folder', unix, async (t) => {
  const s = world(t);
  const bad = [
    ['bash', () => '/bin/bash'], ['null', () => null], ['undefined', () => undefined], ['a throw', () => { throw new Error('no such user'); }],
    ['relative', () => 'zsh'], ['odd name', () => '/bin/zsh5'], ['empty', () => ''], ['not text', () => 7],
    ['a folder named zsh', () => { const d = path.join(s.T, 'dir', 'zsh'); fs.mkdirSync(d, { recursive: true }); return d; }],
    ['a missing zsh', () => path.join(s.T, 'none', 'zsh')],
    ['a zsh that cannot run', () => { const f = path.join(s.T, 'norun', 'zsh'); writeFileAtomic(f, '#!/bin/sh\n', { within: s.T, mode: 0o644 }); return f; }],
    ['a link named zsh to another shell', () => {
      const bash = path.join(s.T, 'other', 'bash');
      writeFileAtomic(bash, '#!/bin/sh\nexit 0\n', { within: s.T, mode: 0o755 });
      const link = path.join(s.T, 'linked', 'zsh');
      fs.mkdirSync(path.dirname(link), { recursive: true });
      fs.symlinkSync(bash, link);
      return link;
    }],
  ];
  for (const [name, loginShell] of bad) {
    const r = await s.reviewer({ loginShell });
    assert.equal(r.ok, false, name);
    assert.match(r.why, /so the reviewer was not started \(Codex runs the login shell/, name);
    assert.deepEqual(fs.readdirSync(s.tmp), [], `${name}: no folder made`);
  }
  const notFn = await s.reviewer({ loginShell: '/bin/zsh' });
  assert.equal(notFn.ok, false);
  assert.match(notFn.why, /loginShell must be a function/);
  assert.equal(s.record('codex-record.json'), null, 'no codex started');
  assert.deepEqual(s.lines(), [], 'not even codex --version');
  // The writer does not read it: Claude Code's Bash tool runs SHELL.
  const w = await s.writer({ loginShell: () => '/bin/bash' });
  assert.equal(w.ok, true, w.why);
  await allGone(s);
});

test('T19: a zsh login shell starts the reviewer, wherever zsh lives', unix, async (t) => {
  const s = world(t);
  // The test's own zsh (a file that runs, named zsh), a link named zsh to it (as Homebrew's is), and the
  // system's where there is one.
  const linkToZsh = path.join(s.T, 'brew', 'bin', 'zsh');
  fs.mkdirSync(path.dirname(linkToZsh), { recursive: true });
  fs.symlinkSync(s.zsh, linkToZsh);
  for (const sh of [s.zsh, linkToZsh, ...['/bin/zsh', '/usr/bin/zsh', '/opt/homebrew/bin/zsh'].filter((p) => fs.existsSync(p))]) {
    const r = await s.reviewer({ loginShell: () => sh });
    assert.equal(r.ok, true, `${sh}: ${r.why}`);
  }
  await allGone(s);
});

const ownLogin = (() => { try { return os.userInfo().shell; } catch { return null; } })();
test('T19: the default reads this account\'s own login shell', { ...unix, skip: unix.skip || (path.basename(String(ownLogin ?? '')) !== 'zsh' && 'this account\'s login shell is not zsh') }, async (t) => {
  const s = world(t);
  const r = await s.reviewer({ loginShell: undefined });
  assert.equal(r.ok, true, r.why);
  await allGone(s);
});
