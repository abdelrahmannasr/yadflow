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
import { prepareWriter, startWriter } from '../auto/session.mjs';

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
  fs.writeSync(fs.openSync(path.join(dir, 'version.jsonl'), 'a'), JSON.stringify({ env: process.env }) + '\\n');
  if (process.env.FAKE_VERSION_FAIL === '1') process.exit(3);
  process.stdout.write('2.1.358 (Claude Code)\\n');
  process.exit(0);
}
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', () => {
  fs.writeSync(fs.openSync(path.join(dir, 'record.json'), 'w'), JSON.stringify({ argv: process.argv.slice(2), env: process.env }));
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
  return { T, wt, product, engine, tmp, fake, ownerEnv, inputs, read, versionCalls };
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
  // macOS adds `__CF_USER_TEXT_ENCODING` to every process it starts; it holds no secret and is not ours.
  const childEnv = Object.fromEntries(Object.entries(rec.env).filter(([k]) => k !== '__CF_USER_TEXT_ENCODING'));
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
  assert.match(open.why, /the folder for zsh is not empty and read-only/);
  assert.deepEqual(fs.readdirSync(s.tmp), []);
  assert.equal(s.versionCalls().length, 0);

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
