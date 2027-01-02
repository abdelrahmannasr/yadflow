// EP-autopilot-run-S08 T05 (R14): `prepareWriter` builds the settings, the clean environment and the Claude Code
// version before the start, and `startWriter` uses them unchanged. Loaded by cli/test-auto-session.mjs. The program
// started is a fake `claude` (a small Node script in the test's own temp folder, found through a temp PATH in the
// `env` option): `--version` prints a version and records the environment it got; a session records its arguments
// and environment, then prints a saved stream. Nothing here changes process.env, PATH or the cwd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readPlainFile, rmTree, writeFileAtomic } from '../lib.mjs';
import { stopFilePath } from '../auto/lock.mjs';
import { runnerGuard, sessionSettings } from '../auto/session-args.mjs';
import { zdotDirOk, emptyDirOk } from '../auto/session-env.mjs';
import { VERSION_TIMEOUT_MS, prepareWriter, shorterOf, startWriter } from '../auto/session.mjs';

const unix = { skip: process.platform === 'win32' && 'process groups and POSIX paths', timeout: 20000 };
const GIT_ENV = { PATH: process.env.PATH, HOME: os.tmpdir(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull };
// This machine's PATH without any folder that holds a real `claude`: the lookup must never find the real tool.
const SAFE_PATH = String(process.env.PATH ?? '').split(path.delimiter)
  .filter((d) => d && path.isAbsolute(d) && !fs.existsSync(path.join(d, 'claude')))
  .join(path.delimiter);
const MARKER = 'G-prepare/R-20270102-0000';
const UNIT = 'EP-x-S01/code/implement';
const BUDGET = { costMicroUsd: 250000, timeMin: 5 };
const FAST = { intGraceMs: 200, termGraceMs: 200, stopPollMs: 25, stopKillMs: 300, leftoverKillMs: 300 };
const INIT = { type: 'system', subtype: 'init', session_id: 's-1', model: 'claude-x', claude_code_version: '2.1.358', permissionMode: 'dontAsk', tools: ['Read'], mcp_servers: [], plugins: [] };
const RESULT = { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.01, num_turns: 1, usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }, permission_denials: [] };
const STREAM = `${JSON.stringify(INIT)}\n${JSON.stringify(RESULT)}\n`;

// CommonJS, as a file with no extension is read by the older Node versions CI runs.
const FAKE_CLAUDE = (node) => `#!${node}
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.FAKE_DIR;
if (process.argv[2] === '--version') {
  fs.writeSync(fs.openSync(path.join(dir, 'version.jsonl'), 'a'), JSON.stringify({ env: process.env, file: process.argv[1], cwd: process.cwd() }) + '\\n');
  if (process.env.FAKE_VERSION_SLEEP === '1') { setTimeout(() => process.exit(0), 60000); return; }
  process.stdout.write(process.env.FAKE_VERSION_TEXT ?? '2.1.358 (Claude Code)\\n');
  process.exit(process.env.FAKE_VERSION_FAIL === '1' ? 3 : 0);
}
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', () => {
  fs.writeSync(fs.openSync(path.join(dir, 'record.json'), 'w'), JSON.stringify({ argv: process.argv.slice(2), env: process.env, file: process.argv[1], cwd: process.cwd() }));
  process.stdout.write(fs.readFileSync(path.join(dir, 'stream.txt'), 'utf8'));
});
`;

function world(t) {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-s08-prepare-')));
  const w = (p, s, mode) => writeFileAtomic(p, s, { within: T, ...(mode ? { mode } : {}) });
  const wt = path.join(T, 'wt');
  fs.mkdirSync(wt);
  const product = path.join(T, 'product');
  w(path.join(product, 'README.md'), 'product\n');
  assert.equal(spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: product, env: GIT_ENV }).status, 0);
  const engine = path.join(T, 'engine');
  w(path.join(engine, 'bin', 'yad.mjs'), '// the guard\n');
  const bin = path.join(T, 'bin');
  w(path.join(bin, 'claude'), FAKE_CLAUDE(process.execPath), 0o755);
  const fake = path.join(T, 'fake');
  fs.mkdirSync(fake);
  w(path.join(fake, 'stream.txt'), STREAM);
  const tmp = path.join(T, 'tmp');
  fs.mkdirSync(tmp);
  const zsh = path.join(T, 'zsh');
  w(zsh, '#!/bin/sh\nexit 0\n', 0o755);
  const ownerEnv = { PATH: `${bin}${path.delimiter}${SAFE_PATH}`, HOME: T, FAKE_DIR: fake, GH_TOKEN: 'gh-secret', GITHUB_TOKEN: 'github-secret', SSH_AUTH_SOCK: '/tmp/agent.sock', ANTHROPIC_API_KEY: 'kept-key' };
  // The same inputs for both calls, as S08's runner gives them.
  const inputs = { unit: UNIT, worktree: wt, marker: MARKER, budget: BUDGET, prompt: 'Do the task.', productRoot: product, engineRoot: engine, env: ownerEnv, tmp, repoDirs: [], zsh, ...FAST };
  const read = (name) => { const x = readPlainFile(path.join(fake, name), { within: T }); return x === null ? null : x; };
  const versionCalls = () => (read('version.jsonl') ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  t.after(() => rmTree(T, { within: T }));
  return { T, w, wt, product, engine, bin, tmp, fake, zsh, ownerEnv, inputs, read, versionCalls };
}

test('S08 R14: prepareWriter builds the settings, the clean environment, the zsh folder and the version', unix, (t) => {
  const s = world(t);
  const p = prepareWriter(s.inputs);
  assert.equal(p.ok, true, p.why);
  assert.deepEqual(Object.keys(p).sort(), ['cleanup', 'env', 'guardPath', 'ok', 'settings', 'version', 'zdotDir']);
  assert.deepEqual(p.settings, sessionSettings(runnerGuard({ engineRoot: s.engine })));
  assert.equal(p.guardPath, path.join(s.engine, 'bin', 'yad.mjs'));
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'SSH_AUTH_SOCK']) assert.equal(Object.hasOwn(p.env, k), false, k);
  assert.equal(p.env.ANTHROPIC_API_KEY, 'kept-key');
  assert.equal(p.env.YAD_AUTOPILOT_RUN, MARKER);
  assert.equal(p.env.ZDOTDIR, p.zdotDir);
  assert.equal(zdotDirOk(p.zdotDir), true);
  assert.equal(emptyDirOk(p.env.GH_CONFIG_DIR), true);
  assert.notEqual(p.env.GH_CONFIG_DIR, p.zdotDir);
  // Frozen: what S10 reads cannot be changed before the start.
  assert.equal(Object.isFrozen(p), true);
  assert.equal(Object.isFrozen(p.env), true);
  assert.equal(Object.isFrozen(p.settings.hooks.PreToolUse[0].hooks[0]), true);
  // The version is read from the one claude file the session runs, with the session's own environment.
  assert.equal(p.version, '2.1.358 (Claude Code)');
  const calls = s.versionCalls();
  assert.equal(calls.length, 1);
  assert.equal(Object.hasOwn(calls[0].env, 'GH_TOKEN'), false, 'the version check got no login');
  assert.equal(calls[0].env.YAD_AUTOPILOT_RUN, MARKER);
  assert.equal(calls[0].env.ZDOTDIR, p.zdotDir);
  p.cleanup();
  assert.deepEqual(fs.readdirSync(s.tmp), [], 'cleanup removes both folders');
  p.cleanup();
});

test('S08 R14: startWriter uses the prepared settings, environment and program unchanged, and removes its folders', unix, async (t) => {
  const s = world(t);
  const p = prepareWriter(s.inputs);
  assert.equal(p.ok, true, p.why);
  const settingsBefore = JSON.parse(JSON.stringify(p.settings));
  const envBefore = { ...p.env };
  const r = await startWriter({ ...s.inputs, prepared: p });
  assert.equal(r.ok, true, r.why);
  assert.equal(r.result, 'ok');
  assert.equal(r.settings, p.settings);
  assert.deepEqual(r.settings, settingsBefore);
  assert.equal(r.guardPath, p.guardPath);
  assert.equal(r.env, p.env);
  assert.deepEqual({ ...r.env }, envBefore);
  // What the child got is what S10 read.
  const rec = JSON.parse(s.read('record.json'));
  assert.deepEqual(JSON.parse(rec.argv[rec.argv.indexOf('--settings') + 1]), settingsBefore);
  // macOS adds `__CF_USER_TEXT_ENCODING` to every process it starts, and Node adds `NODE_V8_COVERAGE` when the
  // tests run with coverage; neither holds a secret, and neither is ours.
  const added = new Set(['__CF_USER_TEXT_ENCODING', ...(process.env.NODE_V8_COVERAGE ? ['NODE_V8_COVERAGE'] : [])]);
  const childEnv = Object.fromEntries(Object.entries(rec.env).filter(([k]) => !added.has(k)));
  assert.deepEqual(childEnv, envBefore);
  assert.equal(s.versionCalls().length, 1, 'the start reads no second version');
  assert.deepEqual(fs.readdirSync(s.tmp), [], 'the start removed the prepared folders');
  // One start only.
  const again = await startWriter({ ...s.inputs, prepared: p });
  assert.equal(again.ok, false);
  assert.match(again.why, /starts once/);
});

test('S08 R14: a prepared session that is hand-made, copied, or made for other inputs starts nothing', unix, async (t) => {
  const s = world(t);
  const p = prepareWriter(s.inputs);
  assert.equal(p.ok, true, p.why);
  const forged = [
    ['a copy', { ...p }],
    ['a copy with a login', { ...p, env: { ...p.env, GH_TOKEN: 'gh-secret' } }],
    ['null', null], ['text', 'prepared'], ['an empty object', {}],
  ];
  for (const [name, prepared] of forged) {
    const r = await startWriter({ ...s.inputs, prepared });
    assert.equal(r.ok, false, name);
    assert.match(r.why, /prepared must be what prepareWriter answered/, name);
  }
  const other = path.join(s.T, 'other-wt');
  fs.mkdirSync(other);
  const changed = [
    ['another worktree', { worktree: other }], ['another marker', { marker: 'G-prepare/R-other' }],
    ['another environment', { env: { ...s.ownerEnv } }], ['another Product', { productRoot: s.T }],
    ['other repos', { repoDirs: [s.T] }], ['another program', { claudeBin: path.join(s.T, 'bin', 'claude') }],
    ['another engine root', { engineRoot: s.T }], ['another node', { node: '/usr/local/bin/node' }],
    ['another temp folder', { tmp: s.T }], ['another zsh', { zsh: '/bin/zsh' }], ['another zsh folder maker', { makeZdot: () => s.tmp }],
    // Compared item by item, with no JSON: undefined is not null, and a value JSON cannot write is no throw.
    ['[undefined] for []', { repoDirs: [undefined] }], ['[1n]', { repoDirs: [1n] }],
  ];
  for (const [name, over] of changed) {
    const r = await startWriter({ ...s.inputs, ...over, prepared: p });
    assert.equal(r.ok, false, name);
    assert.match(r.why, /made for other inputs/, name);
  }
  assert.equal(s.read('record.json'), null, 'no session started');
  assert.equal(fs.readdirSync(s.tmp).length, 2, 'a prepared session that was not taken keeps its folders');
  // `versionTimeoutMs` is prepareWriter's alone: giving it to one call and not the other changes nothing.
  const p2 = prepareWriter({ ...s.inputs, versionTimeoutMs: 5000 });
  assert.equal(p2.ok, true, p2.why);
  const r2 = await startWriter({ ...s.inputs, prepared: p2 });
  assert.equal(r2.ok, true, r2.why);
  // Still usable with its own inputs.
  const r = await startWriter({ ...s.inputs, prepared: p });
  assert.equal(r.ok, true, r.why);
  assert.deepEqual(fs.readdirSync(s.tmp), []);
});

test('S08 R14: a refused prepare leaves no folder; a version with no answer is null; a stop set runs no version check', unix, (t) => {
  const s = world(t);
  const bad = prepareWriter({ ...s.inputs, marker: 'not a marker' });
  assert.equal(bad.ok, false);
  assert.match(bad.why, /run marker/);
  assert.deepEqual(fs.readdirSync(s.tmp), []);
  for (const v of [{ versionTimeoutMs: 0 }, { versionTimeoutMs: 1.5 }]) {
    const x = prepareWriter({ ...s.inputs, ...v });
    assert.equal(x.ok, false);
    assert.match(x.why, /versionTimeoutMs/);
  }
  // A zsh folder that can be written is refused before `claude --version` runs with it.
  const writable = ({ tmp }) => fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'yad-session-zdot-')));
  const open = prepareWriter({ ...s.inputs, makeZdot: writable });
  assert.equal(open.ok, false);
  assert.match(open.why, /the folder for zsh is missing, not empty, or not read-only/);
  assert.deepEqual(fs.readdirSync(s.tmp), []);
  assert.equal(s.versionCalls().length, 0);

  // The fake prints its version, then exits 3: a failed `claude --version` gives no version.
  const failed = prepareWriter({ ...s.inputs, env: { ...s.ownerEnv, FAKE_VERSION_FAIL: '1' } });
  assert.equal(failed.ok, true, failed.why);
  assert.equal(failed.version, null);
  failed.cleanup();
  assert.equal(s.versionCalls().length, 1);

  writeFileAtomic(stopFilePath(s.product), JSON.stringify({ on: true, reason: 'test' }), { within: path.dirname(stopFilePath(s.product)) });
  const stopped = prepareWriter(s.inputs);
  assert.equal(stopped.ok, false);
  assert.match(stopped.why, /Autopilot is stopped/);
  assert.equal(s.versionCalls().length, 1, 'no claude --version while stopped');
  assert.deepEqual(fs.readdirSync(s.tmp), []);
});

test('S08 R14: startWriter with no prepared session prepares its own and reads no version', unix, async (t) => {
  const s = world(t);
  const r = await startWriter(s.inputs);
  assert.equal(r.ok, true, r.why);
  assert.equal(r.result, 'ok');
  assert.equal(s.versionCalls().length, 0);
  assert.equal(Object.hasOwn(r.env, 'GH_TOKEN'), false);
  assert.deepEqual(fs.readdirSync(s.tmp), []);
});

test('S08 R14 (review): the inputs are read once and kept; a list changed after prepare, or a getter, cannot move the session', unix, async (t) => {
  const s = world(t);
  const repos = [path.join(s.T, 'repo-a')];
  const p = prepareWriter({ ...s.inputs, repoDirs: repos });
  assert.equal(p.ok, true, p.why);
  repos.push(s.bin);
  const moved = await startWriter({ ...s.inputs, repoDirs: repos, prepared: p });
  assert.equal(moved.ok, false);
  assert.match(moved.why, /made for other inputs/);
  // A getter whose first value is another folder is refused.
  const other = path.join(s.T, 'other-wt');
  fs.mkdirSync(other);
  const firstOther = { ...s.inputs, repoDirs: [path.join(s.T, 'repo-a')], prepared: p };
  Object.defineProperty(firstOther, 'worktree', { enumerable: true, get: () => other });
  const r1 = await startWriter(firstOther);
  assert.equal(r1.ok, false);
  assert.match(r1.why, /made for other inputs/);
  // A getter that gives the prepared worktree first and another folder after: it is read once, and the session
  // runs in the prepared worktree.
  let reads = 0;
  const flips = { ...s.inputs, repoDirs: [path.join(s.T, 'repo-a')], prepared: p };
  Object.defineProperty(flips, 'worktree', { enumerable: true, get: () => (reads++ === 0 ? s.wt : other) });
  const r2 = await startWriter(flips);
  assert.equal(r2.ok, true, r2.why);
  assert.equal(reads, 1, 'the worktree was read once');
  assert.equal(JSON.parse(s.read('record.json')).cwd, s.wt);
  assert.deepEqual(fs.readdirSync(s.tmp), []);
});

test('S08 R14 (review): once startWriter has taken the object, the caller\'s cleanup leaves the live session\'s folders', unix, async (t) => {
  const s = world(t);
  const p = prepareWriter(s.inputs);
  assert.equal(p.ok, true, p.why);
  let seen = null;
  const r = await startWriter({ ...s.inputs, prepared: p, onSpawn: () => { p.cleanup(); seen = fs.readdirSync(s.tmp).length; } });
  assert.equal(r.ok, true, r.why);
  assert.equal(seen, 2, 'both folders were still there during the session');
  assert.deepEqual(fs.readdirSync(s.tmp), [], 'startWriter removed them after');
});

test('S08 R14 (review): the start checks the folders again; a refusal after the object is taken removes them, one before does not', unix, async (t) => {
  const s = world(t);
  const planted = [
    ['a writable zsh folder with a .zshenv', (p) => { fs.chmodSync(p.zdotDir, 0o700); s.w(path.join(p.zdotDir, '.zshenv'), 'export PLANTED=1\n'); }, /folder for zsh is missing, not empty, or not read-only/],
    ['a file in the gh folder', (p) => { s.w(path.join(p.env.GH_CONFIG_DIR, 'hosts.yml'), 'x\n'); }, /folder for gh and glab is missing or not empty/],
    ['a stop set after prepare', () => writeFileAtomic(stopFilePath(s.product), JSON.stringify({ on: true }), { within: path.dirname(stopFilePath(s.product)) }), /Autopilot is stopped/],
  ];
  for (const [name, plant, why] of planted) {
    const p = prepareWriter(s.inputs);
    assert.equal(p.ok, true, `${name}: ${p.why}`);
    plant(p);
    const r = await startWriter({ ...s.inputs, prepared: p });
    assert.equal(r.ok, false, name);
    assert.match(r.why, why, name);
    assert.equal(s.read('record.json'), null, `${name}: nothing started`);
    assert.deepEqual(fs.readdirSync(s.tmp), [], `${name}: the folders are removed`);
  }
  rmTree(stopFilePath(s.product), { within: path.dirname(stopFilePath(s.product)) });
  const p = prepareWriter(s.inputs);
  const badModel = await startWriter({ ...s.inputs, model: '--dangerously-skip-permissions', prepared: p });
  assert.equal(badModel.ok, false);
  assert.match(badModel.why, /model/);
  assert.deepEqual(fs.readdirSync(s.tmp), [], 'a bad model after the object was taken: removed');
  const q = prepareWriter(s.inputs);
  const badUnit = await startWriter({ ...s.inputs, unit: 'not a unit', prepared: q });
  assert.equal(badUnit.ok, false);
  assert.match(badUnit.why, /not a unit id/);
  assert.equal(fs.readdirSync(s.tmp).length, 2, 'a bad unit before the object was taken: the folders stay');
  q.cleanup();
  assert.deepEqual(fs.readdirSync(s.tmp), []);
});

test('S08 R14 (review): the one file found runs; a PATH or program judged differently at the start refuses', unix, async (t) => {
  const s = world(t);
  // claude reached through a link: the version and the session run the file it led to, by its real path.
  const real = path.join(s.T, 'real', 'claude-real');
  s.w(real, FAKE_CLAUDE(process.execPath), 0o755);
  const linkDir = path.join(s.T, 'linked');
  fs.mkdirSync(linkDir);
  fs.symlinkSync(real, path.join(linkDir, 'claude'));
  const early = path.join(s.T, 'early');
  fs.mkdirSync(early);
  const env = { ...s.ownerEnv, PATH: `${early}${path.delimiter}${linkDir}${path.delimiter}${SAFE_PATH}` };
  const p = prepareWriter({ ...s.inputs, env });
  assert.equal(p.ok, true, p.why);
  assert.equal(s.versionCalls()[0].file, real, 'the version came from the real file, not the link');
  assert.equal(s.versionCalls()[0].cwd, p.env.GH_CONFIG_DIR, 'in the empty folder');
  const r = await startWriter({ ...s.inputs, env, prepared: p });
  assert.equal(r.ok, true, r.why);
  assert.equal(JSON.parse(s.read('record.json')).file, real, 'the session ran the real file');

  // The link re-pointed after prepare: refused, nothing started.
  const cases = [
    ['the link re-pointed', () => { const other = path.join(s.T, 'real', 'other'); s.w(other, FAKE_CLAUDE(process.execPath), 0o755); rmTree(path.join(linkDir, 'claude'), { within: s.T }); fs.symlinkSync(other, path.join(linkDir, 'claude')); }, /not the file found at prepare/],
    ['a claude put earlier on PATH', () => s.w(path.join(early, 'claude'), FAKE_CLAUDE(process.execPath), 0o755), /not the file found at prepare|judged differently/],
    ['the file itself rewritten', () => s.w(real, `${FAKE_CLAUDE(process.execPath)}\n// changed\n`, 0o755), /changed since prepare/],
    ['a PATH folder gone', () => rmTree(early, { within: s.T }), /PATH judged at prepare is judged differently/],
  ];
  for (const [name, change, why] of cases) {
    // Back to the first state: the link to the real file, an empty early folder.
    rmTree(path.join(linkDir, 'claude'), { within: s.T });
    fs.symlinkSync(real, path.join(linkDir, 'claude'));
    rmTree(early, { within: s.T });
    fs.mkdirSync(early);
    rmTree(path.join(s.fake, 'record.json'), { within: s.T });
    const q = prepareWriter({ ...s.inputs, env });
    assert.equal(q.ok, true, `${name}: ${q.why}`);
    change();
    const x = await startWriter({ ...s.inputs, env, prepared: q });
    assert.equal(x.ok, false, name);
    assert.match(x.why, why, name);
    assert.equal(s.read('record.json'), null, `${name}: nothing started`);
    assert.deepEqual(fs.readdirSync(s.tmp), [], `${name}: no folder left`);
  }
});

test('S08 R14 (review): a version read that hangs is cut at versionTimeoutMs; the text is made safe and short', unix, (t) => {
  const s = world(t);
  const at = Date.now();
  const p = prepareWriter({ ...s.inputs, versionTimeoutMs: 500, env: { ...s.ownerEnv, FAKE_VERSION_SLEEP: '1' } });
  assert.equal(p.ok, true, p.why);
  assert.equal(p.version, null);
  assert.ok(Date.now() - at < 10_000, `answered in ${Date.now() - at} ms`);
  p.cleanup();
  // versionTimeoutMs only shortens: a longer one is cut to the real limit (shorterOf), and the read still works.
  assert.equal(shorterOf(VERSION_TIMEOUT_MS, VERSION_TIMEOUT_MS * 10), VERSION_TIMEOUT_MS);
  const long = prepareWriter({ ...s.inputs, versionTimeoutMs: VERSION_TIMEOUT_MS * 10 });
  assert.equal(long.ok, true, long.why);
  assert.equal(long.version, '2.1.358 (Claude Code)');
  long.cleanup();
  const odd = prepareWriter({ ...s.inputs, env: { ...s.ownerEnv, FAKE_VERSION_TEXT: `2.1.358 \u001b[31mred\u001b[0m ${'x'.repeat(1000)}` } });
  assert.equal(odd.ok, true, odd.why);
  assert.equal(odd.version.includes('\u001b'), false, 'no escape character');
  assert.ok(odd.version.length <= 200, String(odd.version.length));
  odd.cleanup();
});
