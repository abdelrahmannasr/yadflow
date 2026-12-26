// EP-autopilot-run-S07: the tests of the agent session launcher (cli/auto/session*.mjs).
//
// The tests live in one file per part, in cli/test-auto-session/, so that several tasks can each add their own
// file at the same time. package.json lists every top-level cli/test* file by name (cli/test-node.mjs checks
// it), so this one entry file loads the parts instead: every *.mjs in that folder, sorted, imported into this
// same `node --test` process, so their tests run and count here. A part that fails to load fails the run. A
// missing or empty folder is not a failure: there is nothing to run yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PARTS = path.join(HERE, 'test-auto-session');

// The part files, by name, sorted, so the order is the same on every machine.
export function partFiles(dir, readdir = fs.readdirSync) {
  let names;
  try { names = readdir(dir); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return names.filter((n) => n.endsWith('.mjs')).sort().map((n) => path.join(dir, n));
}

for (const file of partFiles(PARTS)) await import(pathToFileURL(file).href);

// The self-tests below run a temp copy of this file. The copy must not run them again, or each copy would
// start another one.
const CHILD = process.env.YAD_SESSION_ENTRY_CHILD === '1';
const childEnv = Object.fromEntries(Object.entries({ ...process.env, YAD_SESSION_ENTRY_CHILD: '1' }).filter(([k]) => k !== 'NODE_TEST_CONTEXT'));

test('S07 T02: the entry file runs its parts, and a failing part fails the run', { skip: CHILD }, () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-session-entry-'));
  try {
    const entry = path.join(T, 'test-auto-session.mjs');
    fs.copyFileSync(fileURLToPath(import.meta.url), entry);
    const parts = path.join(T, 'test-auto-session');
    const runEntry = () => spawnSync(process.execPath, ['--test', entry], { cwd: T, encoding: 'utf8', env: childEnv });

    // NODE_TEST_CONTEXT is removed, so the child runs as its own test run and reports its own exit code.
    fs.mkdirSync(parts);
    fs.writeFileSync(path.join(parts, 'b-pass.mjs'), "import { test } from 'node:test';\ntest('part b passes', () => {});\n");
    fs.writeFileSync(path.join(parts, 'not-a-part.txt'), 'ignored');
    assert.deepEqual(partFiles(parts).map((f) => path.basename(f)), ['b-pass.mjs']);

    fs.writeFileSync(path.join(parts, 'a-fail.mjs'), "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('part a fails', () => { assert.equal(1, 2); });\n");
    assert.deepEqual(partFiles(parts).map((f) => path.basename(f)), ['a-fail.mjs', 'b-pass.mjs'], 'sorted by name');
    const failed = runEntry();
    assert.notEqual(failed.status, 0, failed.stdout + failed.stderr);
    assert.match(failed.stdout, /part a fails/);
    assert.match(failed.stdout, /part b passes/);
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('S07 T02: a missing part folder is no failure; a part that cannot load is one', { skip: CHILD }, () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-session-entry-'));
  try {
    assert.deepEqual(partFiles(path.join(T, 'nowhere')), []);
    // A folder may list its files in any order; the parts still load sorted by name.
    assert.deepEqual(partFiles('/p', () => ['c.mjs', 'a.mjs', 'b.txt', 'b.mjs']), ['/p/a.mjs', '/p/b.mjs', '/p/c.mjs'].map((f) => path.join(f)));
    assert.throws(() => partFiles('/p', () => { throw Object.assign(new Error('no'), { code: 'EACCES' }); }), /no/);
    const parts = path.join(T, 'test-auto-session');
    fs.mkdirSync(parts);
    assert.deepEqual(partFiles(parts), []);
    fs.writeFileSync(path.join(parts, 'broken.mjs'), 'this is not javascript (\n');
    const entry = path.join(T, 'test-auto-session.mjs');
    fs.copyFileSync(fileURLToPath(import.meta.url), entry);
    const r = spawnSync(process.execPath, ['--test', entry], { cwd: T, encoding: 'utf8', env: childEnv });
    assert.notEqual(r.status, 0, r.stdout + r.stderr);
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});
