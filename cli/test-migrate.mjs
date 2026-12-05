// `yad migrate` — preview, backup, rewrite, report, re-run.
//
// The command's whole promise is that an upgrade is survivable: you can see what it would do before it
// does it, everything it rewrites is copied first, and running it twice is not running it twice. These
// tests pin each half of that, including a FAKE 1 → 2 migration so the machinery is exercised against a
// real shape change while the shipped list still only contains the 1 → 1 baseline.
// Before anything else: no background git clean-up racing a test's removal of its repository.
import './fixtures/git-quiet.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isEpicStatePath, MIGRATIONS, planMigration, projectJsonFiles, runMigrate } from './migrate.mjs';
import { SCHEMA_VERSION as ENGINE_SHAPE } from './manifest.mjs';
import { cpMerge } from './lib.mjs';
import { spawnSync } from 'node:child_process';

// Keep printed lines off the runner's message stream — see the same guard at the top of cli/test.mjs.
if (process.env.NODE_TEST_CONTEXT) {
  const write = process.stdout.write;
  for (const k of ['log', 'info']) {
    const orig = console[k];
    console[k] = (...a) => (process.stdout.write === write ? console.error(...a) : orig(...a));
  }
}

// E62: a record's `by` asks `gh`/`glab` who is logged in. The suite must never ask the developer's real
// account — the answer would differ per machine — so the lookup is off for every test in this file and
// every CLI it spawns. The lookup's own tests pass `env` explicitly.
process.env.YAD_PLATFORM_LOGIN = '0';
// E70: `yad doctor` reads each repo's branch protection with the same `gh`/`glab` login — off here too.
process.env.YAD_PLATFORM_READ = '0';
// #734: `yad doctor` reads the latest release the update notice saved in the user's cache. Every test here reads an
// empty cache instead, so a check does not differ between a developer's machine and CI. A test of it passes its own.
process.env.YAD_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-cache-'));

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const rowFor = (rows, file) => rows.find((r) => r.file === file);

// Capture stdout the way the rest of the suite does — the JSON path prints, it does not return.
async function grab(fn) {
  const orig = console.log;
  const lines = [];
  console.log = (...a) => lines.push(a.join(' '));
  try { await fn(); } finally { console.log = orig; }
  return lines.join('\n');
}

// A minimal project: the two files `runMigrate` uses to decide a project exists, plus whatever the
// caller wants on top. `bridge` turns on verified mode, where CI owns the gate ledger.
function project({ bridge = false, files = {} } = {}) {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-migrate-'));
  write(path.join(T, '.sdlc/hub.json'),
    JSON.stringify({ platform: 'github', ...(bridge ? { bridge_enabled: true } : {}) }, null, 2) + '\n');
  write(path.join(T, '.sdlc/cli-version.json'), JSON.stringify({ version: '1.0.2' }, null, 2) + '\n');
  for (const [rel, body] of Object.entries(files)) write(path.join(T, rel), body);
  return T;
}
const cleanup = (T) => fs.rmSync(T, { recursive: true, force: true });

// A fake shape change, used to prove the machinery works on something real. Never shipped.
// A step that takes a file one shape PAST this engine. Written relative to SCHEMA_VERSION on
// purpose: pinned to a literal it would have to be edited on every shape bump, and the thing it
// proves — that a migration runs once rather than looping, and that a file left ahead of the engine
// is reported rather than rewritten — is exactly what a shape bump most needs still tested.
const AHEAD = ENGINE_SHAPE + 1;
const FAKE_AHEAD = [
  ...MIGRATIONS,
  { from: ENGINE_SHAPE, to: AHEAD, title: 'fake — add a field', apply: (o) => ({ ...o, added: true }) },
];

test('migrate: the shipped list starts at the 1 → 1 baseline, which changes no field', () => {
  assert.deepEqual(MIGRATIONS[0].apply({ a: 1 }), { a: 1 }, 'the baseline stamps, it does not edit');
  // The list must be a connected chain from 1 up to this engine's shape, with no gap and no step
  // that goes backwards. A gap would strand every project sitting on the missing shape.
  assert.equal(MIGRATIONS[0].from, 1, 'the chain starts at shape 1 — rule 1, an unstamped file');
  assert.equal(MIGRATIONS[MIGRATIONS.length - 1].to, ENGINE_SHAPE, 'and ends at the engine shape');
  for (const m of MIGRATIONS) assert.ok(m.to >= m.from, `a step may not go backwards: ${m.title}`);
  for (let i = 1; i < MIGRATIONS.length; i++) {
    assert.equal(MIGRATIONS[i].from, MIGRATIONS[i - 1].to, `gap before: ${MIGRATIONS[i].title}`);
  }
});

test('migrate: preview reports what would change and writes absolutely nothing', async () => {
  const T = project({ files: { '.sdlc/repos.json': '{\n  "repos": []\n}\n' } });
  const before = new Map(projectJsonFiles(T).map((f) => [f, fs.readFileSync(f, 'utf8')]));
  const out = await grab(() => runMigrate(T, { json: true }));
  const res = JSON.parse(out);

  assert.equal(res.applied, false);
  assert.equal(res.ok, true);
  // `.sdlc/product.json` is named although it does not exist yet: the apply CREATES it beside hub.json, so a
  // preview without it would under-report. (This list used to leave it out, and so pinned exactly that.)
  assert.deepEqual(res.changed.sort(), ['.sdlc/cli-version.json', '.sdlc/hub.json', '.sdlc/product.json', '.sdlc/repos.json']);
  for (const [f, body] of before) assert.equal(fs.readFileSync(f, 'utf8'), body, `${f} was written during a preview`);
  assert.deepEqual(fs.readdirSync(path.join(T, '.sdlc')).filter((n) => n.endsWith('.yad-orig')), [],
    'a preview leaves no backups either');
  cleanup(T);
});

test('migrate --apply: stamps the files, backs each one up first, and reports what it wrote', async () => {
  const T = project({ files: { '.sdlc/repos.json': '{\n  "repos": []\n}\n' } });
  const original = fs.readFileSync(path.join(T, '.sdlc/repos.json'), 'utf8');
  const res = await runMigrate(T, { apply: true });

  assert.equal(res.ok, true);
  // `.sdlc/product.json` is in the list because the product config is written under BOTH its new
  // name and its old one, for one major, so a ledger-guard that has not been refreshed yet still
  // finds the file it opens by name.
  assert.deepEqual(res.written.sort(),
    ['.sdlc/cli-version.json', '.sdlc/hub.json', '.sdlc/product.json', '.sdlc/repos.json']);
  assert.equal(read(path.join(T, '.sdlc/repos.json')).schemaVersion, ENGINE_SHAPE);
  assert.equal(Object.keys(read(path.join(T, '.sdlc/repos.json')))[0], 'schemaVersion', 'the stamp leads the file');
  assert.equal(fs.readFileSync(path.join(T, '.sdlc/repos.json.yad-orig'), 'utf8'), original,
    'the backup is the file exactly as it was before the rewrite');
  cleanup(T);
});

test('migrate --apply: running it twice does nothing the second time, and says so', async () => {
  const T = project({ files: { '.sdlc/repos.json': '{\n  "repos": []\n}\n' } });
  await runMigrate(T, { apply: true });
  const after = new Map(projectJsonFiles(T).map((f) => [f, fs.readFileSync(f, 'utf8')]));
  const mtimes = new Map([...after.keys()].map((f) => [f, fs.statSync(f).mtimeMs]));

  const second = await runMigrate(T, { apply: true });
  assert.deepEqual(second.written, [], 'nothing was rewritten on the second run');
  for (const [f, body] of after) {
    assert.equal(fs.readFileSync(f, 'utf8'), body, `${f} changed on a re-run`);
    assert.equal(fs.statSync(f).mtimeMs, mtimes.get(f), `${f} was touched on a re-run`);
  }

  const out = await grab(() => runMigrate(T, {}));
  assert.match(out, /nothing to do/);
  cleanup(T);
});

test('migrate: the preview predicts exactly what an apply writes — file for file', async () => {
  // Preview decides "would this change" by re-serializing the object itself, while apply hands the
  // object to writeJSON. Those are two pieces of code producing bytes, and a promise that a preview is
  // trustworthy is only as good as their agreeing. Run both over the same project and compare.
  const files = {
    '.sdlc/repos.json': '{\n  "repos": []\n}\n',
    'epics/EP-x/.sdlc/state.json': '{\n  "currentStep": "epic"\n}\n',
    'epics/EP-x/.sdlc/approvals.json': '[]\n',
    'epics/EP-x/.sdlc/build-log/EP-x-S01-T01-be.json': '{\n  "story": "EP-x-S01"\n}\n',
    // Stamped at the engine's own shape, so it is genuinely already current. A file stamped 1 while
    // the engine is on 2 is NOT unchanged — it migrates like everything else, which is the point.
    'epics/EP-x/.sdlc/contract-lock.json': `{\n  "schemaVersion": ${ENGINE_SHAPE},\n  "hash": "sha256:abc"\n}\n`,
  };
  const A = project({ files });
  const B = project({ files });
  try {
    // A row can also declare a file it CREATES — the product config is written under its new name
    // and its old one. The preview names both, so the comparison has to count both, or it would
    // report a mismatch that is really the preview being more complete than the row list.
    const plan = (await runMigrate(A, {})).rows.filter((r) => r.changes);
    const predicted = plan.flatMap((r) => [r.file, ...(r.creates ?? [])]).sort();
    const actual = (await runMigrate(B, { apply: true })).written.slice().sort();
    assert.deepEqual(actual, predicted, 'a preview that does not match the apply is worse than no preview');
    // …and the already-stamped file is in neither list, so "unchanged" really means untouched.
    assert.ok(!predicted.includes(path.join('epics', 'EP-x', '.sdlc', 'contract-lock.json')));
  } finally { cleanup(A); cleanup(B); }
});

test('migrate --apply: cli-version.json is migrated like any other file, and `version` is left alone', async () => {
  // It is stamped because it is a project file, not because migrate writes it a second time to record
  // itself. `version` there means which release last installed or re-synced the managed files — what
  // doctor compares against the running CLI to tell you to run `yad update`. Migrating a shape re-syncs
  // nothing, so moving it would silence a warning that is still true.
  const T = project();
  const res = await runMigrate(T, { apply: true });
  const rec = read(path.join(T, '.sdlc/cli-version.json'));
  assert.equal(rec.schemaVersion, ENGINE_SHAPE, 'stamped, as an ordinary migrated row');
  assert.equal(rec.version, '1.0.2', 'the CLI-sync version is not a migration record and must not move');
  assert.deepEqual(Object.keys(rec), ['schemaVersion', 'version'], 'and nothing else was added to it');
  assert.ok(res.written.includes('.sdlc/cli-version.json'), 'so it is reported like every other write');
  assert.ok(fs.existsSync(path.join(T, '.sdlc/cli-version.json.yad-orig')), 'and backed up like every other write');
  cleanup(T);
});

test('migrate: a real shape change is applied, reported, and reruns clean (fake step past the engine)', async () => {
  const T = project({ files: { '.sdlc/repos.json': '{\n  "repos": []\n}\n' } });

  const preview = planMigration(T, { migrations: FAKE_AHEAD });
  const row = rowFor(preview.rows, '.sdlc/repos.json');
  assert.deepEqual([row.from, row.to, row.action], [1, AHEAD, 'migrate']);
  // Only steps that actually CHANGED the file are named. The 1 → 1 baseline runs on every file and
  // moves nothing, and the shipped 1 → 2 step touches hub.json alone — naming either on a row they
  // did not alter would report work that never happened.
  assert.deepEqual(row.steps, ['fake — add a field'],
    'the list is walked in order and the steps that changed the file are named');

  await runMigrate(T, { apply: true }, { migrations: FAKE_AHEAD });
  const migrated = read(path.join(T, '.sdlc/repos.json'));
  assert.equal(migrated.schemaVersion, AHEAD, 'the file now states the new shape');
  assert.equal(migrated.added, true, 'and the migration actually changed it');
  assert.deepEqual(read(path.join(T, '.sdlc/repos.json.yad-orig')), { repos: [] }, 'the pre-migration file is kept');

  // The step must not run a second time, which is what an unbounded loop would do. With this fake
  // list the files are now on a shape the SHIPPED engine does not know, so the honest second answer is
  // "these are newer than me" — reported, and still not rewritten.
  const exit = process.exitCode;
  try {
    const again = await runMigrate(T, { apply: true }, { migrations: FAKE_AHEAD });
    assert.deepEqual(again.written, [], 'a migrated project is not migrated again');
    assert.equal(rowFor(again.rows, '.sdlc/repos.json').action, 'ahead');
    assert.equal(read(path.join(T, '.sdlc/repos.json')).added, true, 'and the migrated content is intact');
  } finally { process.exitCode = exit ?? 0; }
  cleanup(T);
});

test('migrate: an ALREADY-STAMPED file still advances its shape, so it is not re-migrated forever', async () => {
  // Every file E13 touched carries "schemaVersion": 1 on disk. If the stamp the migration ends on were
  // written as `{ schemaVersion: version, ...obj }`, the file's own key would shadow it: the content
  // would migrate while the number stayed at 1, so the file would be migrated AGAIN on every later run
  // — each run overwriting its .yad-orig with already-migrated bytes until the original was gone.
  // A non-idempotent step makes that visible: it appends, so a second application would show up.
  // Applied to every file in the project, so it only touches the one that has the field.
  const APPEND = [{
    from: 1, to: 2, title: 'fake — append once',
    apply: (o) => (Array.isArray(o.repos) ? { ...o, repos: [...o.repos, 'X'] } : o),
  }];
  const T = project({ files: { '.sdlc/repos.json': '{\n  "schemaVersion": 1,\n  "repos": [\n    "a"\n  ]\n}\n' } });

  await runMigrate(T, { apply: true }, { migrations: APPEND });
  const once = read(path.join(T, '.sdlc/repos.json'));
  assert.equal(once.schemaVersion, 2, 'the file now states the shape the migration ended on');
  assert.deepEqual(once.repos, ['a', 'X']);

  const exit = process.exitCode;
  try {
    const again = await runMigrate(T, { apply: true }, { migrations: APPEND });
    assert.deepEqual(again.written, [], 'the step must not run a second time');
    assert.deepEqual(read(path.join(T, '.sdlc/repos.json')).repos, ['a', 'X'], 'content applied exactly once');
    assert.deepEqual(read(path.join(T, '.sdlc/repos.json.yad-orig')).repos, ['a'],
      'and the backup is still the ORIGINAL, not a half-migrated copy');
  } finally { process.exitCode = exit ?? 0; }
  cleanup(T);
});

test('migrate --apply: the backups are gitignored, so another command cannot commit them for you', async () => {
  // `gate sync` and `yad tidy up` both stage epics/<epic>/.sdlc with `git add -A`. A .yad-orig sitting
  // there would be swept into the next chore(gate) commit and pushed — so "do not commit these" has to
  // be enforced, not advised.
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': '{\n  "currentStep": "epic"\n}\n' } });
  await runMigrate(T, { apply: true });
  const gi = fs.readFileSync(path.join(T, '.gitignore'), 'utf8');
  assert.ok(gi.split('\n').some((l) => l.trim() === '*.yad-orig'), 'the backup glob is ignored');

  // Idempotent, and it never rewrites a .gitignore when there is nothing to back up.
  await runMigrate(T, { apply: true });
  assert.equal(gi.split('\n').filter((l) => l.trim() === '*.yad-orig').length, 1, 'the entry is added once');
  const U = project();
  await runMigrate(U, {});
  assert.ok(!fs.existsSync(path.join(U, '.gitignore')), 'a preview creates no .gitignore');
  cleanup(T); cleanup(U);
});

test('migrate: a file NEWER than the engine is never touched, and the run fails loudly', async () => {
  const T = project({ files: { '.sdlc/repos.json': '{\n  "schemaVersion": 99,\n  "repos": []\n}\n' } });
  const before = fs.readFileSync(path.join(T, '.sdlc/repos.json'), 'utf8');
  const exit = process.exitCode;
  try {
    const res = await runMigrate(T, { apply: true });
    assert.equal(res.ok, false, 'a project this engine cannot understand is not an ok outcome');
    assert.equal(rowFor(res.rows, '.sdlc/repos.json').action, 'ahead');
    assert.equal(fs.readFileSync(path.join(T, '.sdlc/repos.json'), 'utf8'), before,
      'downgrading a newer file would destroy data written by a version we know nothing about');
    assert.ok(!fs.existsSync(path.join(T, '.sdlc/repos.json.yad-orig')), 'and it is not even backed up, because it is not touched');
  } finally { process.exitCode = exit ?? 0; }
  cleanup(T);
});

test('migrate: a corrupt file is reported, never rewritten', async () => {
  const T = project({ files: { '.sdlc/repos.json': '{ this is not json' } });
  const exit = process.exitCode;
  try {
    const res = await runMigrate(T, { apply: true });
    assert.equal(res.ok, false);
    assert.equal(rowFor(res.rows, '.sdlc/repos.json').action, 'unreadable');
    assert.equal(fs.readFileSync(path.join(T, '.sdlc/repos.json'), 'utf8'), '{ this is not json',
      'the one thing worse than a corrupt ledger is a corrupt ledger that has been overwritten');
  } finally { process.exitCode = exit ?? 0; }
  cleanup(T);
});

test('migrate: top-level list ledgers are reported as shape 1 and left as lists', async () => {
  const T = project({ files: { 'epics/EP-x/.sdlc/approvals.json': '[\n  {\n    "step": "epic-review"\n  }\n]\n' } });
  const res = await runMigrate(T, { apply: true });
  const row = rowFor(res.rows, path.join('epics', 'EP-x', '.sdlc', 'approvals.json'));
  assert.equal(row.action, 'list');
  assert.equal(row.from, 1, 'a list has no key to read, so rule 1 makes it shape 1');
  assert.deepEqual(read(path.join(T, 'epics/EP-x/.sdlc/approvals.json')), [{ step: 'epic-review' }],
    'still a list — wrapping it in an object would be a shape change, and those wait for v4');
  cleanup(T);
});

test('migrate: in verified mode the CI-owned ledger is skipped and named, not rewritten', async () => {
  const T = project({
    bridge: true,
    files: {
      'epics/EP-x/.sdlc/state.json': '{\n  "currentStep": "epic"\n}\n',
      'epics/EP-x/.sdlc/change.json': '{\n  "kind": "defect"\n}\n',
    },
  });
  const res = await runMigrate(T, { apply: true });
  const state = path.join('epics', 'EP-x', '.sdlc', 'state.json');
  assert.equal(rowFor(res.rows, state).action, 'ci-owned');
  assert.equal(fs.readFileSync(path.join(T, 'epics/EP-x/.sdlc/state.json'), 'utf8'), '{\n  "currentStep": "epic"\n}\n',
    'CI is the only writer there — a local rewrite could not be committed anyway');
  // Everything the guard does NOT own is still migrated normally.
  assert.equal(read(path.join(T, 'epics/EP-x/.sdlc/change.json')).schemaVersion, ENGINE_SHAPE);
  cleanup(T);
});

test('migrate: a project in local (non-verified) mode migrates its gate ledger like any other file', async () => {
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': '{\n  "currentStep": "epic"\n}\n' } });
  const res = await runMigrate(T, { apply: true });
  // `migrate`, not `stamp`: the shape genuinely moves (1 -> 2), even though this file's own fields
  // are untouched by the Product-only step. The shape describes the project's format, not one file's keys.
  assert.equal(rowFor(res.rows, path.join('epics', 'EP-x', '.sdlc', 'state.json')).action, 'migrate');
  assert.equal(read(path.join(T, 'epics/EP-x/.sdlc/state.json')).schemaVersion, ENGINE_SHAPE);
  cleanup(T);
});

// ---- shape 2: hub.json gains `ledger` -------------------------------------------------------
// The value is COMPUTED from what the engine already decided about the Product, never copied from the
// flag. That distinction is the whole safety argument for this migration: an upgrade must not change
// what a project does. The table covers every hub.json a real project can be sitting on.
test('migrate 1 -> 2: `ledger` records what the Product was already doing, for every settings shape', async () => {
  const { isVerifiedLedger } = await import('./manifest.mjs');
  const cases = [
    ['platform + bridge_enabled', { platform: 'github', bridge_enabled: true }, 'verified'],
    ['platform + the legacy `bridge`', { platform: 'github', bridge: true }, 'verified'],
    ['platform, flag explicitly false', { platform: 'github', bridge_enabled: false }, 'local'],
    ['platform, no flag at all', { platform: 'github' }, 'local'],
    // The one that would be wrong if the migration copied the flag instead of asking the reader:
    // no platform means no Verified badge to read, so this Product has ALWAYS behaved as local.
    ['flag true but NO platform', { bridge_enabled: true }, 'local'],
    ['platform null + flag true', { platform: null, bridge_enabled: true }, 'local'],
  ];
  for (const [name, productConfig, expected] of cases) {
    const T = project({ files: { '.sdlc/hub.json': JSON.stringify(productConfig, null, 2) + '\n' } });
    try {
      const before = isVerifiedLedger(productConfig);
      await runMigrate(T, { apply: true });
      const after = read(path.join(T, '.sdlc/hub.json'));
      assert.equal(after.ledger, expected, name);
      assert.equal(after.schemaVersion, ENGINE_SHAPE, `${name}: the file states the new shape`);
      assert.equal(isVerifiedLedger(after), before, `${name}: migrating changed what the engine DOES`);
      // Add before you remove (rule 3): the old key survives, because a ledger-guard that has not
      // been refreshed by `yad update` yet is still reading it.
      if ('bridge_enabled' in productConfig) assert.equal(after.bridge_enabled, productConfig.bridge_enabled, `${name}: old key kept`);
      if ('bridge' in productConfig) assert.equal(after.bridge, productConfig.bridge, `${name}: legacy key kept`);
    } finally { cleanup(T); }
  }
});

// A file must never DECLARE one shape while carrying another's fields. `yad setup` can run on a
// project that has not migrated yet, and if it wrote `ledger` there the Product would claim shape 1 while
// holding a shape-2 key — which makes doctor's drift report a lie about the one file this change is
// about. The old booleans carry the setting until `yad migrate` adds the key.
test('migrate 1 -> 2: shape-1 settings written by an older shape stays coherent, then migrates cleanly', async () => {
  const { isVerifiedLedger } = await import('./manifest.mjs');
  const T = project({ files: { '.sdlc/hub.json': '{\n  "platform": "github",\n  "bridge_enabled": true\n}\n' } });
  try {
    const before = read(path.join(T, '.sdlc/hub.json'));
    assert.equal('ledger' in before, false, 'shape-1 settings carry no shape-2 key');
    assert.equal(isVerifiedLedger(before), true, 'and the old booleans still answer the question');
    await runMigrate(T, { apply: true });
    const after = read(path.join(T, '.sdlc/hub.json'));
    assert.equal(after.schemaVersion, ENGINE_SHAPE);
    assert.equal(after.ledger, 'verified', 'the migration records what the booleans were already saying');
  } finally { cleanup(T); }
});

test('migrate 1 -> 2: only hub.json gains `ledger`; every other file just records the shape', async () => {
  const T = project({ files: {
    '.sdlc/hub.json': '{\n  "platform": "github",\n  "bridge_enabled": true\n}\n',
    '.sdlc/repos.json': '{\n  "repos": []\n}\n',
    'epics/EP-x/.sdlc/contract-lock.json': '{\n  "hash": "sha256:abc"\n}\n',
  } });
  try {
    await runMigrate(T, { apply: true });
    const repos = read(path.join(T, '.sdlc/repos.json'));
    const lock = read(path.join(T, 'epics/EP-x/.sdlc/contract-lock.json'));
    assert.deepEqual(repos, { schemaVersion: ENGINE_SHAPE, repos: [] }, 'a file other than the settings gains the stamp and nothing else');
    assert.deepEqual(lock, { schemaVersion: ENGINE_SHAPE, hash: 'sha256:abc' });
    assert.equal('ledger' in repos, false, '`ledger` belongs to hub.json alone');
  } finally { cleanup(T); }
});

test('migrate 1 -> 2: running it twice is a no-op, and does not overwrite the backup', async () => {
  const T = project({ files: { '.sdlc/hub.json': '{\n  "platform": "github",\n  "bridge_enabled": true\n}\n' } });
  try {
    await runMigrate(T, { apply: true });
    const first = fs.readFileSync(path.join(T, '.sdlc/hub.json'), 'utf8');
    const backup = fs.readFileSync(path.join(T, '.sdlc/hub.json.yad-orig'), 'utf8');
    const again = await runMigrate(T, { apply: true });
    assert.deepEqual(again.written, [], 'nothing is rewritten the second time');
    assert.equal(fs.readFileSync(path.join(T, '.sdlc/hub.json'), 'utf8'), first);
    // The backup must still be the ORIGINAL, not a copy of the already-migrated file — otherwise a
    // second run quietly destroys the only way back.
    assert.equal(fs.readFileSync(path.join(T, '.sdlc/hub.json.yad-orig'), 'utf8'), backup);
    assert.equal('ledger' in JSON.parse(backup), false, 'the backup is the pre-migration file');
  } finally { cleanup(T); }
});

// ---- shape 3: `hub` becomes `Product` -------------------------------------------------------
// The settings file changes NAME, which is harder than changing a field, because a file is opened by
// name from outside this codebase — `templates/checks/ledger-guard.sh` lives in the user's own repo
// and opens `.sdlc/hub.json` by that literal path. So both names exist for one major.
// E124: while the old settings name is on disk, the LAST line names the guide to the changes no command
// makes — after an apply, in a preview, and when there is nothing to do. Once only product.json is left, never.
test('E124: yad migrate ends with the hub -> Product guide while hub.json is on disk, and only then', async () => {
  const { PRODUCT_RENAME_GUIDE_URL } = await import('./manifest.mjs');
  const last = (out) => out.split('\n').filter((l) => l.trim()).at(-1);
  const T = project();
  try {
    assert.ok(last(await grab(() => runMigrate(T, {}))).includes(PRODUCT_RENAME_GUIDE_URL), 'a preview');
    assert.ok(last(await grab(() => runMigrate(T, { apply: true }))).includes(PRODUCT_RENAME_GUIDE_URL), 'an apply');
    assert.ok(last(await grab(() => runMigrate(T, {}))).includes(PRODUCT_RENAME_GUIDE_URL), 'nothing to do');
    fs.rmSync(path.join(T, '.sdlc/hub.json'));
    assert.ok(fs.existsSync(path.join(T, '.sdlc/product.json')));
    assert.ok(!(await grab(() => runMigrate(T, {}))).includes(PRODUCT_RENAME_GUIDE_URL), 'only product.json: no guide line');
  } finally { cleanup(T); }
});

test('migrate 2 -> 3: the settings file gains its new name and KEEPS the old one', async () => {
  const T = project({ files: { '.sdlc/hub.json': '{\n  "platform": "github",\n  "bridge_enabled": true\n}\n' } });
  try {
    const res = await runMigrate(T, { apply: true });
    const product = path.join(T, '.sdlc/product.json');
    const legacy = path.join(T, '.sdlc/hub.json');
    assert.ok(fs.existsSync(product), 'the new name exists');
    assert.ok(fs.existsSync(legacy), 'and the old one is still there — removing it would disarm an un-refreshed ledger-guard');
    assert.equal(fs.readFileSync(product, 'utf8'), fs.readFileSync(legacy, 'utf8'), 'byte-identical, not merely similar');
    assert.equal(read(product).schemaVersion, ENGINE_SHAPE);
    assert.ok(res.written.includes('.sdlc/product.json'), 'and the report names the file it created');
  } finally { cleanup(T); }
});

test('migrate 2 -> 3: the PREVIEW names the file the apply will create', async () => {
  const T = project({ files: { '.sdlc/hub.json': '{\n  "platform": "github"\n}\n' } });
  try {
    const plan = await runMigrate(T, {});
    const row = rowFor(plan.rows, '.sdlc/hub.json');
    assert.deepEqual(row.creates, ['.sdlc/product.json'],
      'a preview that does not mention a file the apply creates is not a preview');
    assert.ok(!fs.existsSync(path.join(T, '.sdlc/product.json')), 'and the preview still wrote nothing');
  } finally { cleanup(T); }
});

test('migrate 2 -> 3: a roster role under `hub` GAINS a `product` spelling, and other domains are untouched', async () => {
  const roster = [
    { login: 'alice', roles: { hub: ['owner', 'reviewer'], backend: ['domain-owner'] } },
    { login: 'bob', roles: { payments: ['reviewer'] } },
    { login: 'carol' },
  ];
  const T = project({ files: { '.sdlc/hub.json': JSON.stringify({ platform: 'github', roster }, null, 2) + '\n' } });
  try {
    await runMigrate(T, { apply: true });
    const after = read(path.join(T, '.sdlc/product.json'));
    // BOTH spellings, as this step has always written them. Nothing reads the roster since E62; the
    // step is pinned so an old project migrates the same way whichever release runs it.
    assert.deepEqual(after.roster[0].roles,
      { product: ['owner', 'reviewer'], hub: ['owner', 'reviewer'], backend: ['domain-owner'] });
    assert.deepEqual(after.roster[1].roles, { payments: ['reviewer'] }, 'a member with no hub role is unchanged');
    assert.deepEqual(after.roster[2], { login: 'carol' }, 'and a member with no roles at all is left alone');
  } finally { cleanup(T); }
});

test('migrate 2 -> 3: the old settings name carries the same roster, both spellings kept', async () => {
  // An older CLI reads hub.json, and asks for the product scope as `hub`. The step writes that file
  // too, so a project rolled back to such a CLI still finds the role it had.
  const roster = [{ login: 'alice', roles: { hub: ['owner'], backend: ['domain-owner'] } }];
  const T = project({ files: { '.sdlc/hub.json': JSON.stringify({ platform: 'github', roster }, null, 2) + '\n' } });
  try {
    await runMigrate(T, { apply: true });
    const entry = read(path.join(T, '.sdlc/hub.json')).roster[0];
    assert.deepEqual(entry.roles.hub, ['owner'], 'the old spelling an older caller asks for');
    assert.deepEqual(entry.roles.product, ['owner'], 'and the new one beside it');
    assert.deepEqual(entry.roles.backend, ['domain-owner'], 'repo scopes are untouched');
  } finally { cleanup(T); }
});

// Each of these is a bug that shipped in an earlier draft of this branch and was found by review.
test('migrate: the copy kept and both originals survive a DRIFTED pair, whichever copy is kept', async () => {
  // Listing both names as separate rows made one row write over the other name before that row could
  // copy it to .yad-orig — the content and its only backup, both gone. Since E122 the person chooses
  // the copy (`--keep`), the other is backed up first, and the shape step after it must not back the
  // settled file up again: that would overwrite the only record of the copy that was not kept.
  const drifted = () => project({ files: {
    '.sdlc/hub.json': JSON.stringify({ schemaVersion: 2, platform: 'github', roster: [{ login: 'a' }] }, null, 2) + '\n',
    '.sdlc/product.json': JSON.stringify({ schemaVersion: 2, platform: 'github', roster: [] }, null, 2) + '\n',
  } });
  for (const [keep, kept, lost] of [['hub', [{ login: 'a' }], []], ['product', [], [{ login: 'a' }]]]) {
    const T = drifted();
    try {
      await grabOut(() => runMigrate(T, { apply: true, keep }));
      assert.deepEqual(read(path.join(T, '.sdlc/hub.json')).roster, kept, `${keep}: the kept content, under the old name`);
      assert.deepEqual(read(path.join(T, '.sdlc/product.json')).roster, kept, `${keep}: and the new one`);
      const [keptName, lostName] = keep === 'hub' ? ['hub', 'product'] : ['product', 'hub'];
      assert.deepEqual(read(path.join(T, `.sdlc/${lostName}.json.yad-orig`)).roster, lost, `${keep}: the copy not kept is backed up as it was`);
      assert.deepEqual(read(path.join(T, `.sdlc/${keptName}.json.yad-orig`)).roster, kept, `${keep}: the kept copy's backup is its own original`);
      assert.equal(fs.readFileSync(path.join(T, '.sdlc/hub.json'), 'utf8'), fs.readFileSync(path.join(T, '.sdlc/product.json'), 'utf8'), `${keep}: the pair agrees again`);
    } finally { cleanup(T); }
  }
});

test('migrate: the preview names the partner even when it ALREADY exists', async () => {
  // The state this release puts every project into. Naming the partner only when it is MISSING left
  // the preview silent here while the apply rewrote the file — a preview that under-reports, which
  // is the one thing that makes `--apply` not worth trusting.
  const both = { schemaVersion: 2, platform: 'github' };
  const files = {
    '.sdlc/hub.json': JSON.stringify(both, null, 2) + '\n',
    '.sdlc/product.json': JSON.stringify(both, null, 2) + '\n',
  };
  const A = project({ files });
  const B = project({ files });
  try {
    const rows = (await runMigrate(A, {})).rows.filter((r) => r.changes);
    const predicted = rows.flatMap((r) => [r.file, ...(r.creates ?? []), ...(r.rewrites ?? [])]).sort();
    const actual = (await runMigrate(B, { apply: true })).written.slice().sort();
    assert.ok(predicted.includes('.sdlc/product.json'), `the partner must be named: ${JSON.stringify(predicted)}`);
    assert.deepEqual(actual, predicted, 'a preview that does not match the apply is worse than no preview');
  } finally { cleanup(A); cleanup(B); }
});

test('migrate: a HALF-MADE pair is repaired, not reported forever', async () => {
  // The row's own bytes are already correct, so without treating a missing partner as a change the
  // plan says "already current", nothing is written, and `yad doctor` warns about the missing file
  // for ever while naming a command that does nothing.
  const T = project({ files: { '.sdlc/hub.json': '{\n  "platform": "github"\n}\n' } });
  try {
    await runMigrate(T, { apply: true });
    fs.rmSync(path.join(T, '.sdlc/product.json'));
    const plan = await runMigrate(T, {});
    const row = rowFor(plan.rows, '.sdlc/hub.json');
    assert.equal(row.changes, true, 'a missing partner counts as work to do');
    assert.deepEqual(row.creates, ['.sdlc/product.json']);
    await runMigrate(T, { apply: true });
    assert.ok(fs.existsSync(path.join(T, '.sdlc/product.json')), 'and the apply actually puts it back');
  } finally { cleanup(T); }
});

test('migrate: a project holding ONLY the new name is migrated, not ignored', async () => {
  const T = project({ files: { '.sdlc/product.json': '{\n  "platform": "github"\n}\n' } });
  try {
    fs.rmSync(path.join(T, '.sdlc/hub.json'), { force: true });
    const plan = await runMigrate(T, {});
    const row = rowFor(plan.rows, '.sdlc/product.json');
    assert.ok(row, `the new name must be planned: ${JSON.stringify(plan.rows.map((r) => r.file))}`);
    assert.deepEqual(row.creates, ['.sdlc/hub.json'], 'and the preview names the partner it will create');
    await runMigrate(T, { apply: true });
    const after = read(path.join(T, '.sdlc/product.json'));
    assert.equal(after.schemaVersion, ENGINE_SHAPE);
    assert.equal(after.ledger, 'local', 'a shape-1 file under the new name still gains the shape-2 field');
  } finally { cleanup(T); }
});

test('migrate: a second run has nothing pending — the plan and the write agree on one comparison', async () => {
  const T = project({ files: {
    '.sdlc/hub.json': '{\n  "platform": "github"\n}\n',
    '.sdlc/product.json': '{\n  "platform": "github"\n}\n',
  } });
  try {
    await runMigrate(T, { apply: true });
    const second = await runMigrate(T, {});
    assert.deepEqual(second.rows.filter((r) => r.changes).map((r) => r.file), [],
      'a migrated project that still reports pending work never converges');
  } finally { cleanup(T); }
});

test('migrate 2 -> 3: running it twice keeps both names in step and does not re-write', async () => {
  const T = project({ files: { '.sdlc/hub.json': '{\n  "platform": "github"\n}\n' } });
  try {
    await runMigrate(T, { apply: true });
    const again = await runMigrate(T, { apply: true });
    assert.deepEqual(again.written, [], 'a migrated project is not migrated again');
    assert.equal(
      fs.readFileSync(path.join(T, '.sdlc/product.json'), 'utf8'),
      fs.readFileSync(path.join(T, '.sdlc/hub.json'), 'utf8'),
      'the two copies have not drifted apart',
    );
  } finally { cleanup(T); }
});

test('migrate: the file set covers the epic ledger and all three shard folders', () => {
  const T = project({
    files: {
      '.sdlc/managed.json': '{\n  "files": {}\n}\n',
      'epics/EP-x/.sdlc/state.json': '{}\n',
      'epics/EP-x/.sdlc/docs-build.json': '{}\n',
      'epics/EP-x/.sdlc/build-log/EP-x-S01-T01-be.json': '{}\n',
      'epics/EP-x/.sdlc/trust-log/EP-x-be-spec-1.json': '{}\n',
      'epics/EP-x/.sdlc/build-state/EP-x-S01.json': '{}\n',
      'epics/EP-x/notes.json': '{}\n',
      'not-an-epic/.sdlc/state.json': '{}\n',
    },
  });
  const found = projectJsonFiles(T).map((f) => path.relative(T, f).split(path.sep).join('/')).sort();
  for (const want of [
    '.sdlc/hub.json',
    '.sdlc/managed.json',
    'epics/EP-x/.sdlc/state.json',
    'epics/EP-x/.sdlc/docs-build.json',
    'epics/EP-x/.sdlc/build-log/EP-x-S01-T01-be.json',
    'epics/EP-x/.sdlc/trust-log/EP-x-be-spec-1.json',
    'epics/EP-x/.sdlc/build-state/EP-x-S01.json',
  ]) assert.ok(found.includes(want), `missing ${want}`);
  assert.ok(!found.includes('epics/EP-x/notes.json'), 'only the ledger is migrated, not every file in an epic');
  assert.ok(!found.some((f) => f.startsWith('not-an-epic/')), 'a directory that is not a valid epic id is not an epic');
  cleanup(T);
});

test('migrate: outside a yad project it refuses rather than inventing one', async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-migrate-none-'));
  const exit = process.exitCode;
  try {
    const out = await grab(() => runMigrate(T, { json: true }));
    const res = JSON.parse(out);
    assert.equal(res.ok, false);
    assert.match(res.error, /no yad project/);
    assert.deepEqual(fs.readdirSync(T), [], 'nothing was created');
  } finally { process.exitCode = exit ?? 0; }
  cleanup(T);
});

// ---- shape 3 -> 4: the two dials (E28) -----------------------------------------------------------
// The rename is `assistance` -> `driver` and `automation` -> `advance`, added beside the old names.
// Each of these pins a way the rename could quietly lose a setting or grant one nobody asked for.

const stateWith = (steps) => JSON.stringify({ schemaVersion: 3, currentStep: steps[0]?.id, steps }, null, 2) + '\n';

test('migrate 3 -> 4: a step gains `driver` and `advance` and KEEPS the old names', async () => {
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': stateWith([
    { id: 'epic', type: 'author', assistance: 'review', automation: 'human_approve', status: 'done' },
    { id: 'implement', assistance: 'heavy', automation: 'machine_advance', status: 'in_progress' },
  ]) } });
  try {
    await runMigrate(T, { apply: true });
    const [author, build] = read(path.join(T, 'epics/EP-x/.sdlc/state.json')).steps;
    assert.equal(author.driver, 'pair', 'review -> pair');
    assert.equal(author.advance, 'human', 'human_approve -> human');
    assert.equal(build.driver, 'agent', 'heavy -> agent');
    assert.equal(build.advance, 'auto', 'machine_advance -> auto');
    // The old names are what 29 skills still write and an older CLI still reads. Losing them here
    // would strand a step with no dial the running code can find.
    assert.equal(author.assistance, 'review', 'the old name is kept, not replaced');
    assert.equal(build.automation, 'machine_advance', 'and so is the old dial');
  } finally { cleanup(T); }
});

test('migrate 3 -> 4: a REVIEW step is never told it may advance on its own', async () => {
  // The one rule that never bends. A review step carrying `machine_advance` is already wrong; the
  // migration must not turn that into a NEW field granting the permission, during an upgrade nobody
  // asked to change behaviour. Both ways a review step is marked are covered: `type` on the Shape
  // chain, `locked` on a Build step.
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': stateWith([
    { id: 'epic-review', type: 'review+approve', automation: 'machine_advance', status: 'in_review' },
    { id: 'engineer-review', locked: true, automation: 'machine_advance', status: 'in_progress' },
    { id: 'implement', automation: 'machine_advance', status: 'in_progress' },
  ]) } });
  try {
    await runMigrate(T, { apply: true });
    const [shapeReview, buildReview, plain] = read(path.join(T, 'epics/EP-x/.sdlc/state.json')).steps;
    assert.equal(shapeReview.advance, 'human', 'a review+approve step is pinned to human');
    assert.equal(buildReview.advance, 'human', 'and so is a locked one');
    assert.equal(plain.advance, 'auto', 'a step that is not a review keeps what it had');
    // The old value is left visible on purpose: papering over it would hide that somebody set it.
    assert.equal(shapeReview.automation, 'machine_advance', 'the mismatch stays visible for doctor');
  } finally { cleanup(T); }
});

test('migrate 3 -> 4: a Shape AUTHOR step is not a gate, even though it is seeded locked (E34)', async () => {
  // Every seeded Shape step carries `locked: true`, author steps included, and `locked` used to be read
  // as "a review". That pinned every Shape author step to human. No real project holds `machine_advance`
  // on one yet, so the rule is invisible in today's data — the input is injected here.
  const { stampStepDials } = await import('./epic-state.mjs');
  const steps = [
    { id: 'architecture', type: 'author', locked: true, automation: 'machine_advance', status: 'in_progress' },
    { id: 'architecture-review', type: 'review+approve', locked: true, automation: 'machine_advance', status: 'todo' },
    { id: 'engineer-review', locked: true, automation: 'machine_advance', status: 'todo' },
    { id: 'a-step-from-a-newer-yadflow', locked: true, automation: 'machine_advance', status: 'todo' },
  ];
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': stateWith(steps) } });
  try {
    await runMigrate(T, { apply: true });
    const [author, gate, merge, unknown] = read(path.join(T, 'epics/EP-x/.sdlc/state.json')).steps;
    assert.equal(author.advance, 'auto', 'a locked AUTHOR step keeps what it had');
    assert.equal(gate.advance, 'human', 'its review gate is still pinned');
    assert.equal(merge.advance, 'human', 'engineer-review is a gate by the catalogue, with no type');
    assert.equal(unknown.advance, 'human', 'and a locked id the catalogue does not know stays pinned');
    // The gate write's stamper answers the same, so a verified project that migrates on its next gate
    // write lands in the same place.
    const stamped = stampStepDials({ steps: steps.map((x) => ({ ...x })) }).steps;
    assert.deepEqual(stamped.map((x) => x.advance), ['auto', 'human', 'human', 'human']);
  } finally { cleanup(T); }
});

test('migrate 3 -> 4: build-state dials migrate too, per repo', async () => {
  const bs = { schemaVersion: 3, story: 'EP-x-S01', repos: {
    backend: { currentStep: 'checks', steps: [{ id: 'checks', automation: 'machine_advance' }] },
    mobile: { currentStep: 'spec', steps: [{ id: 'engineer-review', locked: true, automation: 'human_approve' }] },
  } };
  const T = project({ files: { 'epics/EP-x/.sdlc/build-state/EP-x-S01.json': JSON.stringify(bs, null, 2) + '\n' } });
  try {
    await runMigrate(T, { apply: true });
    const out = read(path.join(T, 'epics/EP-x/.sdlc/build-state/EP-x-S01.json'));
    assert.equal(out.repos.backend.steps[0].advance, 'auto');
    assert.equal(out.repos.mobile.steps[0].advance, 'human');
    assert.equal(out.repos.backend.currentStep, 'checks', 'the rest of the repo entry is untouched');
  } finally { cleanup(T); }
});

test('migrate 3 -> 4: trust-log is HISTORY and is not rewritten', async () => {
  // Its `automation` records what the dial WAS when a run happened. Migrating it would rewrite the
  // evidence the trust ledger exists to hold.
  const runs = [{ story: 'EP-x-S01', step: 'checks', automation: 'machine_advance', verdict: 'approved-unchanged' }];
  const T = project({ files: { 'epics/EP-x/.sdlc/trust-log.json': JSON.stringify({ schemaVersion: 3, epic: 'EP-x', runs }, null, 2) + '\n' } });
  try {
    await runMigrate(T, { apply: true });
    const out = read(path.join(T, 'epics/EP-x/.sdlc/trust-log.json'));
    assert.equal(out.runs[0].automation, 'machine_advance', 'the record still says what happened');
    assert.equal('advance' in out.runs[0], false, 'and gains no live-looking dial');
  } finally { cleanup(T); }
});

test('migrate 3 -> 4: an unrecognised dial value is left alone, never guessed at', async () => {
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': stateWith([
    { id: 'odd', assistance: 'sideways', automation: 'whenever', status: 'in_progress' },
  ]) } });
  try {
    await runMigrate(T, { apply: true });
    const s = read(path.join(T, 'epics/EP-x/.sdlc/state.json')).steps[0];
    assert.equal('driver' in s, false, 'no invented driver');
    assert.equal('advance' in s, false, 'no invented advance');
    assert.equal(s.assistance, 'sideways', 'what was there is still there');
  } finally { cleanup(T); }
});

test('migrate 3 -> 4: a step that already has the new dial is not re-decided', async () => {
  // Idempotence, and the reason doctor has to report a disagreement rather than migrate fixing it:
  // once the new key exists, this step is done with that step and cannot tell which value was meant.
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': stateWith([
    { id: 'implement', assistance: 'heavy', driver: 'human', automation: 'machine_advance', advance: 'human' },
  ]) } });
  try {
    await runMigrate(T, { apply: true });
    const s = read(path.join(T, 'epics/EP-x/.sdlc/state.json')).steps[0];
    assert.equal(s.driver, 'human', 'the value already on the step wins');
    assert.equal(s.advance, 'human');
  } finally { cleanup(T); }
});

test('migrate 3 -> 4: on a VERIFIED project state.json is skipped, and the gate write carries it', async () => {
  // The half-applied case. `state.json` is CI-owned there, so migrate never touches it — but
  // build-state is not, so without a second writer the two halves of one rename would sit in
  // different vocabularies forever, with no command a user could run to close the gap.
  const { stampStepDials } = await import('./epic-state.mjs');
  const T = project({ bridge: true, files: {
    'epics/EP-x/.sdlc/state.json': stateWith([{ id: 'implement', automation: 'machine_advance' }]),
    'epics/EP-x/.sdlc/build-state/EP-x-S01.json': JSON.stringify(
      { schemaVersion: 3, story: 'EP-x-S01', repos: { backend: { steps: [{ id: 'checks', automation: 'machine_advance' }] } } }, null, 2) + '\n',
  } });
  try {
    const { rows } = planMigration(T);
    assert.equal(rowFor(rows, 'epics/EP-x/.sdlc/state.json').action, 'ci-owned', 'migrate will not write it');
    await runMigrate(T, { apply: true });
    const state = read(path.join(T, 'epics/EP-x/.sdlc/state.json'));
    assert.equal('advance' in state.steps[0], false, 'and indeed it did not');
    assert.equal(read(path.join(T, 'epics/EP-x/.sdlc/build-state/EP-x-S01.json')).repos.backend.steps[0].advance, 'auto',
      'while the file CI does not own did migrate — this is the gap');
    // What closes it: every writer of state.json goes through one function that stamps the dials.
    assert.equal(stampStepDials(state).steps[0].advance, 'auto', 'the gate write closes the gap');
  } finally { cleanup(T); }
});

test('stampStepDials: returns the SAME object when nothing changed', async () => {
  // writeJSON short-circuits on identical bytes. If this handed back a fresh object every time, that
  // comparison would be the only thing standing between a read-only gate path and a spurious write.
  const { stampStepDials } = await import('./epic-state.mjs');
  const done = { steps: [{ id: 'a', automation: 'human_approve', advance: 'human' }] };
  assert.equal(stampStepDials(done), done, 'an already-stamped state is passed straight through');
  const empty = { steps: [] };
  assert.equal(stampStepDials(empty), empty, 'no steps, no work');
  const noDials = { steps: [{ id: 'a', status: 'done' }] };
  assert.equal(stampStepDials(noDials), noDials, 'a step with no dial at all is not given one');
  // And it DOES return a new object when there is something to add, or nothing would ever be written.
  const pending = { steps: [{ id: 'a', automation: 'human_approve' }] };
  assert.notEqual(stampStepDials(pending), pending, 'a state that needs stamping is a new object');
  assert.equal(stampStepDials(pending).steps[0].advance, 'human');
});

// ---- shape 4 -> 5: the work-item type (E21) ------------------------------------------------------

// An epic.md carrying whatever frontmatter the test needs. The type is READ from here, never guessed.
const epicMd = (fm) => `---\nid: EP-x\n${fm}\n---\n\n## Goal\nx\n`;

test('migrate 4 -> 5: state.json takes its `type` FROM epic.md, it does not default it', async () => {
  // Defaulting to `feature` would reclassify every defect and change-epic in the project as a
  // parent-free genesis, and the lineage gate would stop asking them for a parent. An upgrade must
  // never quietly drop a safety check.
  const T = project({ files: {
    'epics/EP-x/epic.md': epicMd('kind: defect\nparent: EP-root\nthread: EP-root'),
    'epics/EP-x/.sdlc/state.json': stateWith([{ id: 'epic', type: 'author', status: 'done' }]),
  } });
  try {
    await runMigrate(T, { apply: true });
    const st = read(path.join(T, 'epics/EP-x/.sdlc/state.json'));
    assert.equal(st.type, 'defect', 'the type the author wrote, not the convenient one');
    assert.equal(st.schemaVersion, ENGINE_SHAPE);
    assert.equal(st.steps[0].type, 'author', 'a STEP type is a different axis and is untouched');
  } finally { cleanup(T); }
});

test('migrate 4 -> 5: `type` is written at the TOP of the file, not dangling under `steps`', async () => {
  // Key order is the file's bytes, and a person opening state.json is the reason this matters:
  // appending would put `"type": "feature"` directly beneath a `steps` array whose every entry
  // carries its own `"type"`, which is exactly the two-axis confusion this whole change avoids.
  const T = project({ files: {
    'epics/EP-x/epic.md': epicMd('kind: feature'),
    'epics/EP-x/.sdlc/state.json': stateWith([{ id: 'epic', type: 'author', status: 'done' }]),
  } });
  try {
    await runMigrate(T, { apply: true });
    const f = path.join(T, 'epics/EP-x/.sdlc/state.json');
    const keys = Object.keys(read(f));
    assert.ok(keys.indexOf('type') < keys.indexOf('steps'), `type came after steps: ${keys.join(', ')}`);
    assert.equal(keys[0], 'schemaVersion', 'and the shape stamp is still first');
    // Re-running writes nothing at all, and a gate write over the same content writes nothing either.
    const bytes = fs.readFileSync(f, 'utf8');
    await runMigrate(T, { apply: true });
    assert.equal(fs.readFileSync(f, 'utf8'), bytes, 'a second migrate is a no-op');
    const { writeState } = await import('./epic-state.mjs');
    writeState(f, read(f));
    assert.equal(fs.readFileSync(f, 'utf8'), bytes, 'and so is a gate write — no byte churn');
  } finally { cleanup(T); }
});

test('migrate 4 -> 5: the OLD frontmatter name wins, because it is still the one that counts', async () => {
  // `lineage-check.sh` lives in the user's repo and reads `kind:`. It is refreshed by `yad update`,
  // which has no ordering with `yad migrate` — so a repo WILL exist that migrated but did not update.
  // If the new name won here, that repo's engine and its gate would disagree about what the work is.
  const T = project({ files: {
    'epics/EP-x/epic.md': epicMd('kind: defect\ntype: feature\nparent: EP-root\nthread: EP-root'),
    'epics/EP-x/.sdlc/state.json': stateWith([{ id: 'epic', type: 'author', status: 'done' }]),
  } });
  try {
    await runMigrate(T, { apply: true });
    assert.equal(read(path.join(T, 'epics/EP-x/.sdlc/state.json')).type, 'defect');
  } finally { cleanup(T); }
});

test('migrate 4 -> 5: an epic with no epic.md gets no type at all', async () => {
  // EP-discovery is the case: the product front-zero, marked `kind: "discovery"` in state.json, with
  // no epic.md and no frontmatter to copy. It is not a work item on the ladder, so inventing
  // `feature` for it would put a fifth thing on that ladder nobody authored.
  const T = project({ files: {
    'epics/EP-discovery/.sdlc/state.json':
      JSON.stringify({ schemaVersion: 3, kind: 'discovery', currentStep: 'discovery',
        steps: [{ id: 'discovery', type: 'author', status: 'done' }] }, null, 2) + '\n',
  } });
  try {
    await runMigrate(T, { apply: true });
    // On a local ledger shape 8 then MOVES the product level into `foundation/` (E75) — so the file is
    // read where it lands. The point of this test survives the move: the lifecycle marker is relabelled
    // to the Foundation's, and a work-item `type` is still never invented for it.
    const st = read(path.join(T, 'foundation/.sdlc/state.json'));
    assert.equal('type' in st, false, 'nothing to copy, so nothing is written');
    assert.equal(st.kind, 'foundation', 'the marker is relabelled, not turned into a type');
    assert.equal(st.schemaVersion, ENGINE_SHAPE, 'the file still moves shape — the shape is the project\'s');
  } finally { cleanup(T); }
});

test('migrate 4 -> 5: a STUB carries the lifecycle marker and the type at once', async () => {
  // The trap this pins: `kind` in state.json means "stub"/"discovery", and `type` means the work-item
  // type. A stamper that read or wrote the wrong one of those would look right and be wrong — a stub
  // would come out typed "stub", which is not a type, or the marker would be overwritten and
  // `yad-backfill` would lose the epic it has to promote.
  const T = project({ files: {
    'epics/EP-x/epic.md': epicMd('kind: feature\nstub: backfill-pending'),
    'epics/EP-x/.sdlc/state.json':
      JSON.stringify({ schemaVersion: 3, kind: 'stub', currentStep: 'backfill-pending',
        steps: [{ id: 'epic', type: 'author', status: 'todo' }] }, null, 2) + '\n',
  } });
  try {
    await runMigrate(T, { apply: true });
    const st = read(path.join(T, 'epics/EP-x/.sdlc/state.json'));
    assert.equal(st.kind, 'stub', 'the lifecycle marker survives');
    assert.equal(st.type, 'feature', 'and the work-item type arrives beside it');
  } finally { cleanup(T); }
});

test('migrate 4 -> 5: a type already recorded is never rewritten, and a re-run is a no-op', async () => {
  const T = project({ files: {
    'epics/EP-x/epic.md': epicMd('kind: defect\nparent: EP-root\nthread: EP-root'),
    'epics/EP-x/.sdlc/state.json':
      JSON.stringify({ schemaVersion: 4, type: 'hotfix', currentStep: 'epic',
        steps: [{ id: 'epic', type: 'author', status: 'done' }] }, null, 2) + '\n',
  } });
  try {
    await runMigrate(T, { apply: true });
    const f = path.join(T, 'epics/EP-x/.sdlc/state.json');
    assert.equal(read(f).type, 'hotfix', 'a value already on disk is the answer, not epic.md');
    const bytes = fs.readFileSync(f, 'utf8');
    await runMigrate(T, { apply: true });
    assert.equal(fs.readFileSync(f, 'utf8'), bytes, 'the second run changes nothing');
  } finally { cleanup(T); }
});

test('migrate 4 -> 5: on a VERIFIED project state.json is skipped, and the gate write carries it', async () => {
  // The same half-applied gap shape 4 had, for the same reason: CI owns state.json on a verified
  // Product, so migrate refuses to write it. What closes the gap is that the gate's own write goes
  // through ONE function, and that function runs the same stamper this migration step does.
  const { stampWorkItemType } = await import('./epic-state.mjs');
  const T = project({ bridge: true, files: {
    'epics/EP-x/epic.md': epicMd('kind: defect\nparent: EP-root\nthread: EP-root'),
    'epics/EP-x/.sdlc/state.json': stateWith([{ id: 'epic', type: 'author', status: 'done' }]),
  } });
  try {
    const { rows } = planMigration(T);
    assert.equal(rowFor(rows, 'epics/EP-x/.sdlc/state.json').action, 'ci-owned', 'migrate will not write it');
    await runMigrate(T, { apply: true });
    const st = read(path.join(T, 'epics/EP-x/.sdlc/state.json'));
    assert.equal('type' in st, false, 'and indeed it did not');
    assert.equal(stampWorkItemType(st, path.join(T, 'epics/EP-x')).type, 'defect', 'the gate write closes the gap');
  } finally { cleanup(T); }
});

test('migrate 4 -> 5: a `type` key that is already there is never overwritten, whatever it holds', async () => {
  // The guard is "is the key present", not "is it a string". Overwriting a value somebody wrote —
  // even `null` — would be the migration deciding what their file meant, during an upgrade they ran
  // to be safe. Doctor is what reports a value nobody defined; correcting one here is not this
  // command's job, and a migration that silently rewrites hand-written values is the reason people
  // stop trusting one.
  const { stampWorkItemType } = await import('./epic-state.mjs');
  const T = project({ files: { 'epics/EP-x/epic.md': epicMd('kind: defect\nparent: EP-root') } });
  try {
    const dir = path.join(T, 'epics/EP-x');
    for (const held of [null, 42, '', 'nonsense', 'feature']) {
      const before = { schemaVersion: 5, type: held, currentStep: 'epic', steps: [] };
      const after = stampWorkItemType(before, dir);
      assert.equal(after, before, `a state holding ${JSON.stringify(held)} came back as a new object`);
    }
    // …and with no key at all, it is stamped from epic.md as usual.
    assert.equal(stampWorkItemType({ schemaVersion: 5, currentStep: 'epic', steps: [] }, dir).type, 'defect');
  } finally { cleanup(T); }
});

// ---- the gate write IS the migration, for the one file no migration reaches --------------------

// A shape-1 `state.json` in the vocabulary a real 3.18.1 project holds: old dial names, no work-item
// type, and — the part that mattered — a `schemaVersion` already written, so `writeShape` had
// something to preserve.
const LEGACY_STATE = JSON.stringify({
  schemaVersion: 1,
  epicId: 'EP-x',
  createdAt: '2026-01-01',
  currentStep: 'implement',
  steps: [
    { id: 'epic', type: 'author', assistance: 'review', automation: 'human_approve', locked: true, status: 'done' },
    { id: 'implement', assistance: 'heavy', automation: 'machine_advance', status: 'in_progress' },
  ],
}, null, 2) + '\n';
const LEGACY_FILES = {
  'epics/EP-x/epic.md': epicMd('kind: defect\nparent: EP-root\nthread: EP-root'),
  'epics/EP-x/.sdlc/state.json': LEGACY_STATE,
};
const STATE_REL = 'epics/EP-x/.sdlc/state.json';

test('the gate write on a VERIFIED project equals the migration on a local one, byte for byte', async () => {
  // The invariant the whole verified path rests on. `yad migrate` refuses to write `state.json` on a
  // verified Product — CI owns it — so `writeState` is the only thing that will ever move that file.
  // If the two ever produce different bytes, a verified project is on a shape nobody defined, and
  // nothing would say so. Comparing them directly is the only way to keep that from happening
  // quietly: a future shape 6 that changes `state.json` without teaching `writeState` fails HERE.
  const { writeState } = await import('./epic-state.mjs');
  const local = project({ files: LEGACY_FILES });
  const verified = project({ bridge: true, files: LEGACY_FILES });
  try {
    await runMigrate(local, { apply: true });

    const vf = path.join(verified, STATE_REL);
    await runMigrate(verified, { apply: true });
    assert.equal(fs.readFileSync(vf, 'utf8'), LEGACY_STATE, 'migrate really did refuse to touch it');
    writeState(vf, read(vf));

    assert.equal(fs.readFileSync(vf, 'utf8'), fs.readFileSync(path.join(local, STATE_REL), 'utf8'));
  } finally { cleanup(local); cleanup(verified); }
});

// A shape-6 `state.json` carrying every encoding shape 7 translates: a legacy skip, an inherited step
// and the old spelling of "not started". LEGACY_STATE above holds only `done` and `in_progress`, so
// on its own it would let a shape-7 stamper that never runs pass the parity test below.
const SHAPE6_STATE = JSON.stringify({
  schemaVersion: 6,
  epicId: 'EP-x',
  createdAt: '2026-01-01',
  type: 'defect',
  profile: 'classic',
  currentStep: 'stories',
  steps: [
    { id: 'epic', type: 'author', artifact: 'epic.md', assistance: 'review', driver: 'pair', automation: 'human_approve', advance: 'human', locked: true, status: 'done', inherited: true, inheritedFrom: 'EP-root', boundHash: 'sha256:abc', risk_tags: [] },
    { id: 'ui-design', type: 'author', artifact: 'ui-design.md', assistance: 'review', driver: 'pair', automation: 'human_approve', advance: 'human', locked: true, status: 'done', skipped: true, skipReason: 'backend only', skippedBy: '@al', skippedAt: '2026-07-08', risk_tags: [] },
    { id: 'stories', type: 'author', artifact: 'stories/', assistance: 'review', driver: 'pair', automation: 'human_approve', advance: 'human', locked: true, status: 'in_progress', risk_tags: [] },
    { id: 'stories-review', type: 'review+approve', artifact: 'stories/', assistance: 'review', driver: 'pair', automation: 'human_approve', advance: 'human', locked: true, status: 'blocked', risk_tags: [] },
  ],
}, null, 2) + '\n';
const SHAPE6_FILES = {
  'epics/EP-x/epic.md': epicMd('kind: defect\nparent: EP-root\nthread: EP-root'),
  'epics/EP-x/.sdlc/state.json': SHAPE6_STATE,
};

test('migrate 6 -> 7: the step states, and the gate write produces the same bytes', async () => {
  const { writeState } = await import('./epic-state.mjs');
  const local = project({ files: SHAPE6_FILES });
  const verified = project({ bridge: true, files: SHAPE6_FILES });
  try {
    await runMigrate(local, { apply: true });
    const after = read(path.join(local, STATE_REL));
    const step = (id) => after.steps.find((x) => x.id === id);

    assert.equal(after.schemaVersion, ENGINE_SHAPE);
    assert.equal(step('epic').status, 'satisfied');
    assert.deepEqual(step('epic').record, { reason: 'carried by reference from EP-root', by: null, date: null, link: 'EP-root' });
    assert.equal(step('epic').inherited, true, 'the legacy flag is kept — add before you remove');
    assert.equal(step('epic').boundHash, 'sha256:abc', 'and boundHash is not folded into the record');
    assert.equal(step('ui-design').status, 'skipped');
    assert.deepEqual(step('ui-design').record, { reason: 'backend only', by: '@al', date: '2026-07-08' });
    assert.equal(step('ui-design').skipReason, 'backend only');
    assert.equal(step('stories').status, 'in_progress', 'an in-flight step is untouched');
    assert.equal(step('stories-review').status, 'todo', 'the old spelling of "not started" is written out');

    // THE PARITY THIS FILE EXISTS FOR. `yad migrate` refuses to touch `state.json` on a verified
    // Product, so `writeState` is the only thing that will ever move it there. A shape whose stamper
    // was added to the migration list and NOT to `writeState` leaves every verified project on a
    // shape nobody defined, and this is the one place that would say so.
    const vf = path.join(verified, STATE_REL);
    await runMigrate(verified, { apply: true });
    assert.equal(fs.readFileSync(vf, 'utf8'), SHAPE6_STATE, 'migrate really did refuse to touch it');
    writeState(vf, read(vf));
    assert.equal(fs.readFileSync(vf, 'utf8'), fs.readFileSync(path.join(local, STATE_REL), 'utf8'));
  } finally { cleanup(local); cleanup(verified); }
});

test('migrate 6 -> 7 is safe to run twice, and leaves a record somebody wrote alone', async () => {
  const mine = JSON.stringify({
    schemaVersion: 6,
    epicId: 'EP-x', createdAt: '2026-01-01', type: 'defect', profile: 'classic', currentStep: 'stories',
    steps: [
      { id: 'ui-design', type: 'author', artifact: 'ui-design.md', status: 'done', skipped: true, skipReason: 'the old field', record: { reason: 'the sentence I wrote' }, risk_tags: [] },
      { id: 'stories', type: 'author', artifact: 'stories/', status: 'in_progress', risk_tags: [] },
    ],
  }, null, 2) + '\n';
  const T = project({ files: { 'epics/EP-x/epic.md': epicMd('kind: defect\nparent: EP-root'), 'epics/EP-x/.sdlc/state.json': mine } });
  try {
    await runMigrate(T, { apply: true });
    const once = fs.readFileSync(path.join(T, STATE_REL), 'utf8');
    assert.deepEqual(read(path.join(T, STATE_REL)).steps[0].record, { reason: 'the sentence I wrote' },
      'an upgrade never rewrites the team\'s own sentence about their own step');
    await runMigrate(T, { apply: true });
    assert.equal(fs.readFileSync(path.join(T, STATE_REL), 'utf8'), once, 'rule 4 — safe to run twice');
  } finally { cleanup(T); }
});

test('a gate write moves a STALE schemaVersion up to this engine, and never down', async () => {
  // 3.18.1 stamps shape 1, so every verified project on disk holds a state.json recording 1. Before
  // this, the gate write brought its FIELDS up to date and left the NUMBER at 1 for ever — `yad
  // doctor` warned "CI-owned and behind" with a hint promising CI would fix it, which it never could.
  const { writeState } = await import('./epic-state.mjs');
  const T = project({ files: LEGACY_FILES });
  try {
    const f = path.join(T, STATE_REL);
    writeState(f, read(f));
    const now = read(f);
    assert.equal(now.schemaVersion, ENGINE_SHAPE, 'the number moves with the fields');
    assert.equal(now.steps[1].advance, 'auto', 'and the fields really did move');
    assert.equal(now.type, 'defect');
    assert.equal(Object.keys(now)[0], 'schemaVersion', 'still the first key');

    // Writing it again changes nothing at all.
    const bytes = fs.readFileSync(f, 'utf8');
    writeState(f, read(f));
    assert.equal(fs.readFileSync(f, 'utf8'), bytes, 'no byte churn on an unchanged re-write');

    // A file AHEAD of this engine is left exactly as it is — the same refusal `yad migrate` makes.
    // Lowering it would have this release claim it wrote a shape it cannot read.
    const ahead = { ...read(f), schemaVersion: ENGINE_SHAPE + 1 };
    fs.writeFileSync(f, JSON.stringify(ahead, null, 2) + '\n');
    writeState(f, read(f));
    assert.equal(read(f).schemaVersion, ENGINE_SHAPE + 1, 'never moved backwards');
  } finally { cleanup(T); }
});

test('an UNSTAMPED state.json is unaffected — writeShape already stamped those correctly', async () => {
  const { writeState } = await import('./epic-state.mjs');
  const T = project({ files: {
    ...LEGACY_FILES,
    [STATE_REL]: JSON.stringify({ epicId: 'EP-x', currentStep: 'epic', steps: [{ id: 'epic', type: 'author', status: 'done' }] }, null, 2) + '\n',
  } });
  try {
    const f = path.join(T, STATE_REL);
    writeState(f, read(f));
    assert.equal(read(f).schemaVersion, ENGINE_SHAPE);
  } finally { cleanup(T); }
});

// ---- shape 5 -> 6: the lifecycle profile (E17) ---------------------------------------------------

// The `classic` 10-step chain and the `analysis-first` 12-step one, as step rows a state.json holds.
const chain = (ids) => ids.map((id) => ({ id, type: id.endsWith('-review') ? 'review+approve' : 'author', status: 'blocked' }));
const CLASSIC = ['epic', 'epic-review', 'architecture', 'architecture-review',
  'ui-design', 'ui-design-review', 'stories', 'stories-review', 'test-cases', 'test-cases-review'];

test('migrate 5 -> 6: the profile is READ off the chain the epic already carries', async () => {
  const T = project({ files: {
    'epics/EP-x/.sdlc/state.json': stateWith(chain(CLASSIC)),
    'epics/EP-y/.sdlc/state.json': stateWith(chain(['analysis', 'analysis-review', ...CLASSIC])),
    'epics/EP-discovery/.sdlc/state.json': stateWith(chain(['discovery', 'discovery-review'])),
  } });
  try {
    await runMigrate(T, { apply: true });
    assert.equal(read(path.join(T, 'epics/EP-x/.sdlc/state.json')).profile, 'classic');
    assert.equal(read(path.join(T, 'epics/EP-y/.sdlc/state.json')).profile, 'analysis-first');
    assert.equal(read(path.join(T, 'epics/EP-discovery/.sdlc/state.json')).profile, 'discovery');
  } finally { cleanup(T); }
});

test('migrate 5 -> 6: a chain on NO route gets no profile, so doctor keeps reporting it', async () => {
  // The whole reason the value is derived rather than defaulted. Stamping `classic` here would make
  // the file agree with itself, `step:off-route` would go quiet, and an upgrade run for safety would
  // have hidden the one epic that needed looking at.
  const T = project({ files: {
    'epics/EP-x/.sdlc/state.json': stateWith(chain(['stories', 'epic'])),
    'epics/EP-y/.sdlc/state.json': stateWith(chain(['epic', 'epic-review', 'implement'])),
  } });
  try {
    await runMigrate(T, { apply: true });
    for (const e of ['EP-x', 'EP-y']) {
      const st = read(path.join(T, `epics/${e}/.sdlc/state.json`));
      assert.equal('profile' in st, false, `${e}: a route was invented for a chain that has none`);
      assert.equal(st.schemaVersion, ENGINE_SHAPE, `${e}: the file still moves shape`);
    }
  } finally { cleanup(T); }
});

test('migrate 5 -> 6: a `profile` already recorded is never overwritten, whatever it says', async () => {
  // The file wins for this whole major (rule 3): a project may hold a route from a newer yadflow, and
  // correcting a value somebody wrote during an upgrade they ran to be safe is not this command's job.
  const T = project({ files: {
    'epics/EP-x/.sdlc/state.json': JSON.stringify(
      { schemaVersion: 5, profile: 'moonshot', currentStep: 'epic', steps: chain(CLASSIC) }, null, 2) + '\n',
  } });
  try {
    await runMigrate(T, { apply: true });
    assert.equal(read(path.join(T, 'epics/EP-x/.sdlc/state.json')).profile, 'moonshot');
  } finally { cleanup(T); }
});

test('migrate 5 -> 6: `profile` is written beside `type` at the TOP, not under `steps`', async () => {
  const T = project({ files: {
    'epics/EP-x/epic.md': epicMd('kind: feature'),
    'epics/EP-x/.sdlc/state.json': stateWith(chain(CLASSIC)),
  } });
  try {
    const f = path.join(T, 'epics/EP-x/.sdlc/state.json');
    await runMigrate(T, { apply: true });
    const keys = Object.keys(read(f));
    assert.equal(keys[0], 'schemaVersion');
    assert.ok(keys.indexOf('profile') < keys.indexOf('steps'), `profile came after steps: ${keys.join(', ')}`);
    assert.ok(keys.indexOf('type') < keys.indexOf('profile'), `the two shape keys are out of order: ${keys.join(', ')}`);
    // Safe to run twice, and a gate write over the same content changes nothing either — the two
    // paths have to agree down to the bytes, which is what the invariant test above pins in general.
    const bytes = fs.readFileSync(f, 'utf8');
    await runMigrate(T, { apply: true });
    assert.equal(fs.readFileSync(f, 'utf8'), bytes, 'a second migrate is a no-op');
    const { writeState } = await import('./epic-state.mjs');
    writeState(f, read(f));
    assert.equal(fs.readFileSync(f, 'utf8'), bytes, 'and so is a gate write');
  } finally { cleanup(T); }
});

test('migrate 5 -> 6: only an epic ledger gains a profile — no other file is touched', async () => {
  // `ctx.rel` is what scopes the step. Without it a `repos.json` holding a `steps` array of its own
  // would be handed to the matcher and could come out with a lifecycle route stamped on it.
  const T = project({ files: {
    '.sdlc/repos.json': JSON.stringify({ schemaVersion: 5, steps: chain(CLASSIC) }, null, 2) + '\n',
    'epics/EP-x/.sdlc/change.json': JSON.stringify({ schemaVersion: 5, steps: chain(CLASSIC) }, null, 2) + '\n',
  } });
  try {
    await runMigrate(T, { apply: true });
    assert.equal('profile' in read(path.join(T, '.sdlc/repos.json')), false);
    assert.equal('profile' in read(path.join(T, 'epics/EP-x/.sdlc/change.json')), false);
  } finally { cleanup(T); }
});

test('stampProfile: add-only, never invents, and hands back the SAME object when idle', async () => {
  const { stampProfile } = await import('./epic-state.mjs');
  const already = { profile: 'moonshot', steps: chain(CLASSIC) };
  assert.equal(stampProfile(already), already, 'a recorded route is untouched, object identity and all');
  const offRoute = { currentStep: 'x', steps: chain(['stories', 'epic']) };
  assert.equal(stampProfile(offRoute), offRoute, 'no route fits, so no key and no new object');
  const empty = { steps: [] };
  assert.equal(stampProfile(empty), empty, 'an empty chain names no route');
  assert.equal(stampProfile(null), null);
  assert.equal(stampProfile([1, 2]).length, 2, 'an array is not a state');
  // …and it DOES return a new object when there is something to add, or nothing would be written.
  const pending = { currentStep: 'epic', steps: chain(CLASSIC) };
  assert.notEqual(stampProfile(pending), pending);
  assert.equal(stampProfile(pending).profile, 'classic');
});

test('stampProfile matches against the FROZEN shape-6 routes, never the live table (E40)', async () => {
  // The regression this pins: shape 6 answers a question about the past, and `matchLifecycleProfile`
  // breaks ties on the shortest fitting route. E40's chore lane is shorter than `classic`, so every
  // chain drawn only from those four steps — one that stops at `epic-review`, one hand-edited down —
  // changes route the day the lane lands. `epicProfileId` prefers the recorded key over matching, so
  // a stamp taken from the live table would be the permanent answer to "what may this epic skip".
  const { stampProfile, shape6Routes, SHAPE_6_ROUTE_IDS, LIFECYCLE_PROFILES,
    matchLifecycleProfile } = await import('./epic-state.mjs');
  const SHORT = ['epic', 'epic-review', 'stories', 'stories-review'];

  // THE MIGRATION'S ANSWER IS PINNED, whatever the live table grows into — and the two answers really
  // do diverge, asserted here rather than left to another file, because a freeze nobody can show
  // diverging is a freeze nobody can tell has stopped working.
  assert.equal(stampProfile({ steps: chain(SHORT) }).profile, 'classic');
  assert.equal(matchLifecycleProfile(chain(SHORT), shape6Routes()), 'classic');
  assert.notEqual(matchLifecycleProfile(chain(SHORT)), 'classic',
    'the live table places this chain elsewhere — that gap is the whole reason for the freeze');

  // The two hand-written chains in this repo's own e2e fixtures are exactly this shape, and
  // `yad gate ci` stamps them through `writeState`. They are the live exercise of the freeze, not a
  // hypothetical, so the claim in `stampProfile`'s comment is pinned to something a test can fail.
  assert.equal(stampProfile({ epicId: 'EP-e2e', currentStep: 'epic-review', steps: chain(['epic', 'epic-review']) }).profile,
    'classic', 'the e2e fixture chain keeps the route it had before the short lanes existed');

  // A chain that still carries `architecture` was never at risk: no short lane has that step, so it
  // matches `classic` either way. Every seed yadflow has shipped looks like this, which is why the
  // freeze protects a SHAPE of chain rather than any epic on disk today.
  const WITH_ARCH = ['epic', 'epic-review', 'architecture', 'architecture-review', 'stories', 'stories-review'];
  assert.equal(matchLifecycleProfile(chain(WITH_ARCH)), 'classic');
  assert.equal(stampProfile({ steps: chain(WITH_ARCH) }).profile, 'classic');

  // The seam, driven with a route the frozen set does not carry: a caller-supplied table is used as
  // handed in, which is what lets a future shape stamp against its own list.
  const synthetic = [{ id: 'tiny', level: 'feature', steps: ['epic', 'epic-review'] }];
  assert.equal(stampProfile({ steps: chain(['epic', 'epic-review']) }, synthetic).profile, 'tiny');

  // The frozen list names routes this release still carries. A name that resolves to nothing would
  // shrink the set silently, and shape 6 would stop recognising a chain it used to place.
  for (const id of SHAPE_6_ROUTE_IDS) {
    assert.ok(LIFECYCLE_PROFILES.some((p) => p.id === id), `frozen route '${id}' is no longer in the table`);
  }
  assert.equal(shape6Routes().length, SHAPE_6_ROUTE_IDS.length);
});

test('a gate write and a migration agree on the ORDER of the two shape keys, not just their values', async () => {
  // The general invariant above is checked on a fixture whose chain is off-route, so it gains `type`
  // and no `profile` — and with only one key added, running the two stampers in either order gives
  // the same bytes. Nothing there could tell. This fixture gains BOTH, which is the only case where
  // the order is observable: stamping profile first yields `profile, type`, the migration chain
  // (4 -> 5, then 5 -> 6) yields `type, profile`, and a verified project would then hold a key order
  // no local project ever produces.
  const { writeState } = await import('./epic-state.mjs');
  const FILES = {
    'epics/EP-x/epic.md': epicMd('kind: feature'),
    'epics/EP-x/.sdlc/state.json': JSON.stringify(
      { schemaVersion: 1, epicId: 'EP-x', createdAt: '2026-01-01', currentStep: 'epic', steps: chain(CLASSIC) },
      null, 2) + '\n',
  };
  const local = project({ files: FILES });
  const verified = project({ bridge: true, files: FILES });
  try {
    await runMigrate(local, { apply: true });
    const lf = path.join(local, STATE_REL);
    assert.deepEqual(Object.keys(read(lf)).slice(0, 6),
      ['schemaVersion', 'epicId', 'createdAt', 'type', 'profile', 'currentStep']);

    const vf = path.join(verified, STATE_REL);
    await runMigrate(verified, { apply: true });
    writeState(vf, read(vf));
    assert.equal(fs.readFileSync(vf, 'utf8'), fs.readFileSync(lf, 'utf8'));
  } finally { cleanup(local); cleanup(verified); }
});

test('a gate write lands `type` in front of `profile` even when it arrives long afterwards', async () => {
  // The realistic gap: an epic seeded by `yad-analysis` before shape 5, migrated during the upgrade
  // while it still had no `epic.md`, and the epic authored days later. The 4 -> 5 step never runs
  // again, so `type` can only arrive from a gate write — by which time `profile` is already in the
  // file. Appending it there would give a verified project `profile, type`, which no local project
  // can produce, and the byte-equality invariant would be false without anything saying so.
  const { writeState } = await import('./epic-state.mjs');
  const T = project({ files: {
    'epics/EP-x/.sdlc/state.json': JSON.stringify(
      { schemaVersion: 1, epicId: 'EP-x', createdAt: '2026-01-01', currentStep: 'epic', steps: chain(CLASSIC) },
      null, 2) + '\n',
  } });
  try {
    const f = path.join(T, STATE_REL);
    await runMigrate(T, { apply: true });
    const migrated = read(f);
    assert.equal('type' in migrated, false, 'nothing to copy yet — the epic had no epic.md');
    assert.equal(migrated.profile, 'classic');

    // The epic is authored later, and the next gate write copies its type in.
    fs.writeFileSync(path.join(T, 'epics/EP-x/epic.md'), epicMd('kind: chore'));
    writeState(f, read(f));
    const now = read(f);
    assert.equal(now.type, 'chore');
    assert.deepEqual(Object.keys(now).slice(0, 6),
      ['schemaVersion', 'epicId', 'createdAt', 'type', 'profile', 'currentStep']);
  } finally { cleanup(T); }
});

test('migrate: the Foundation ledger in foundation/ is on the plan, and stamped like an epic ledger (E75)', () => {
  // `foundation/` sits outside `epics/`, so a plan built by listing `epics/` would leave the product
  // level on a shape nobody defined — and `yad doctor` reads the same plan, so it would not say so.
  const T = project({ files: {
    'foundation/.sdlc/state.json': JSON.stringify({ epicId: 'EP-foundation', kind: 'foundation', currentStep: 'foundation',
      steps: [{ id: 'foundation', type: 'author', artifact: 'foundation/', assistance: 'review', automation: 'human_approve', status: 'in_progress' }] }, null, 2) + '\n',
  } });
  try {
    const row = planMigration(T).rows.find((r) => r.file === path.join('foundation', '.sdlc', 'state.json'));
    assert.ok(row, 'no row for the Foundation ledger');
    assert.equal(row.action, 'migrate');
    // The dial stamper keys off the path; a Foundation ledger is an epic ledger to it.
    assert.equal(isEpicStatePath('foundation/.sdlc/state.json'), true);
    assert.equal(isEpicStatePath('foundation/nested/.sdlc/state.json'), false);
  } finally { cleanup(T); }
});

// ---- shape 8: the product level moves to foundation/ (E75) ----------------------------------------

const DISCOVERY_SET = ['market-research.md', 'competitor-analysis.md', 'current-state.md', 'feasibility.md', 'requirements.md', 'roadmap.md'];
const LEGACY = 'epics/EP-discovery';

// A shape-7 product level in its old spelling: the six files, an approved review with its approval
// bound to their fingerprint, a comment round, a merged review PR and a review summary.
async function legacyProductLevel({ bridge = false, currentStep = 'discovery-done', review = 'done', extra = {} } = {}) {
  const { artifactHash } = await import('./epic-state.mjs');
  const files = {};
  for (const f of DISCOVERY_SET) files[`${LEGACY}/${f}`] = `---\nid: EP-discovery\nartifact: ${f.replace('.md', '')}\nstatus: approved\nowner: al\n---\n# ${f}\n`;
  files[`${LEGACY}/reviews/discovery--2026-01-01--comments.md`] = '# comments\n';
  files[`${LEGACY}/.sdlc/state.json`] = JSON.stringify({
    schemaVersion: 7, epicId: 'EP-discovery', createdAt: '2026-01-01', kind: 'discovery', profile: 'discovery', currentStep,
    steps: [
      { id: 'discovery', type: 'author', artifact: 'discovery/', assistance: 'review', driver: 'pair', automation: 'human_approve', advance: 'human', locked: true, status: 'done', risk_tags: [] },
      { id: 'discovery-review', type: 'review+approve', artifact: 'discovery/', assistance: 'review', driver: 'pair', automation: 'human_approve', advance: 'human', locked: true, status: review, risk_tags: [] },
    ],
  }, null, 2) + '\n';
  files[`${LEGACY}/.sdlc/comments.json`] = JSON.stringify([{ artifact: 'discovery/', step: 'discovery-review', commenter: 'bo', role: 'reviewer', round: 1, count: 1, date: '2026-01-01' }], null, 2) + '\n';
  files[`${LEGACY}/.sdlc/hub-prs.json`] = JSON.stringify([{ step: 'discovery-review', artifact: 'discovery/', platform: 'github', number: 4, branch: 'review/EP-discovery/discovery' }], null, 2) + '\n';
  const T = project({ bridge, files: { ...files, ...extra } });
  const hash = artifactHash(path.join(T, LEGACY), 'discovery/');
  write(path.join(T, LEGACY, '.sdlc/approvals.json'), JSON.stringify([
    { step: 'discovery-review', artifact: 'discovery/', status: 'approved', approver: 'al', role: 'owner', artifactHash: hash },
    { step: 'discovery-review', artifact: 'discovery/', status: 'approved', approver: 'bo', role: 'reviewer', artifactHash: hash },
  ], null, 2) + '\n');
  return { T, hash };
}

test('migrate 7 -> 8: the preview names every file the move touches, and none at its old path', async () => {
  const { T } = await legacyProductLevel();
  try {
    const plan = planMigration(T);
    assert.equal(plan.product.action, 'move');
    assert.equal(plan.product.to, 'foundation');
    const moved = plan.product.moves.map((m) => m.to);
    for (const f of [...DISCOVERY_SET, 'reviews/discovery--2026-01-01--comments.md', '.sdlc/state.json', '.sdlc/approvals.json']) {
      assert.ok(moved.includes(`foundation/${f}`), `the preview does not name foundation/${f}`);
    }
    assert.deepEqual(plan.product.rewrites, ['foundation/.sdlc/state.json', 'foundation/.sdlc/approvals.json', 'foundation/.sdlc/comments.json', 'foundation/.sdlc/hub-prs.json']);
    assert.equal(plan.rows.some((r) => r.file.startsWith(path.join('epics', 'EP-discovery'))), false,
      'a file that is about to move is not also a row at a path the apply will not leave');
    const j = JSON.parse(await grabOut(() => runMigrate(T, { json: true })));
    assert.equal(j.product.action, 'move');
    assert.ok(j.changed.includes('foundation/.sdlc/state.json'));
    assert.ok(fs.existsSync(path.join(T, LEGACY, '.sdlc/state.json')), 'the preview wrote nothing');
    // The preview must not under-report: it names exactly the files the apply then says it wrote — the
    // move's plain copies AND the product config's mirror partner, not only the rows' own files.
    const applied = JSON.parse(await grabOut(() => runMigrate(T, { apply: true, json: true })));
    assert.ok(j.changed.includes('foundation/competitor-analysis.md'), 'a plain copy is named too');
    assert.ok(j.changed.includes('.sdlc/product.json'), 'the mirror partner the apply writes is named too');
    assert.deepEqual([...j.changed].sort(), [...applied.changed].sort());
  } finally { cleanup(T); }
});

test('migrate 7 -> 8 --apply: the product level becomes the Foundation, with every file and approval kept', async () => {
  const { artifactHash, loadLedger, nextAction, epicRoot } = await import('./epic-state.mjs');
  const { T, hash } = await legacyProductLevel();
  const originals = Object.fromEntries(DISCOVERY_SET.map((f) => [f, fs.readFileSync(path.join(T, LEGACY, f), 'utf8')]));
  const originalState = fs.readFileSync(path.join(T, LEGACY, '.sdlc/state.json'), 'utf8');
  try {
    await grabOut(() => runMigrate(T, { apply: true }));
    assert.equal(fs.existsSync(path.join(T, LEGACY)), false, 'the old spelling is gone — not kept beside it');
    assert.equal(fs.readFileSync(path.join(T, `${LEGACY}.yad-orig/.sdlc/state.json`), 'utf8'), originalState, 'a whole copy is kept');
    assert.match(fs.readFileSync(path.join(T, '.gitignore'), 'utf8'), /\*\.yad-orig/, 'and it stays out of git');

    const F = path.join(T, 'foundation');
    for (const f of DISCOVERY_SET) assert.equal(fs.readFileSync(path.join(F, f), 'utf8'), originals[f], `${f} changed`);
    assert.ok(fs.existsSync(path.join(F, 'reviews/discovery--2026-01-01--comments.md')));

    const st = read(path.join(F, '.sdlc/state.json'));
    assert.equal(st.schemaVersion, ENGINE_SHAPE);
    assert.deepEqual([st.epicId, st.kind, st.profile, st.currentStep], ['EP-foundation', 'foundation', 'foundation', 'foundation-done']);
    assert.deepEqual(st.steps.map((s) => [s.id, s.artifact, s.status]), [['foundation', 'discovery/', 'done'], ['foundation-review', 'discovery/', 'done']]);
    assert.deepEqual(Object.keys(st).slice(0, 6), ['schemaVersion', 'epicId', 'createdAt', 'kind', 'profile', 'currentStep'], 'key order kept');

    // THE POINT: the gate keeps an approval only when its step matches and its hash is live.
    const approvals = read(path.join(F, '.sdlc/approvals.json'));
    assert.deepEqual([...new Set(approvals.map((a) => a.step))], ['foundation-review']);
    assert.equal(artifactHash(F, 'discovery/'), hash, 'the fingerprint is computed over the same names and bytes');
    assert.ok(approvals.every((a) => a.artifactHash === hash), 'so no approval went stale');
    assert.equal(read(path.join(F, '.sdlc/comments.json'))[0].step, 'foundation-review');
    const pr = read(path.join(F, '.sdlc/hub-prs.json'))[0];
    assert.equal(pr.step, 'foundation-review');
    assert.equal(pr.branch, 'review/EP-discovery/discovery', 'the branch it really merged from is history, not relabelled');

    const a = nextAction(loadLedger(epicRoot(T, 'EP-foundation')), { epic: 'EP-foundation' });
    assert.equal(a.kind, 'foundation-done');

    const { collectDoctor } = await import('./doctor.mjs');
    const findings = collectDoctor(T).checks.filter((x) => x.status !== 'ok').map((x) => x.id);
    for (const id of ['step:artifact', 'foundation:legacy', 'foundation:two', 'step:off-route', 'profile:disagree']) {
      assert.equal(findings.includes(id), false, `a converted Foundation is reported as ${id}`);
    }

    const again = planMigration(T);
    assert.equal(again.product, null, 'safe to run twice — there is nothing left to move');
    assert.equal(again.rows.filter((r) => r.file.startsWith('foundation')).every((r) => !r.changes), true);
  } finally { cleanup(T); }
});

test('migrate 7 -> 8 refuses, and leaves every file where it is, when the move is not safe', async () => {
  const cases = [
    ['a verified ledger', { bridge: true }, 'ci-owned', /CI owns this ledger/],
    ['an open review', { currentStep: 'discovery-review', review: 'in_review' }, 'refused', /still open on branch review\/EP-discovery\/discovery/],
    ['two product levels', { extra: { 'foundation/.sdlc/state.json': '{}\n' } }, 'refused', /two product levels/],
    ['a file in the way', { extra: { 'foundation/roadmap.md': '# mine\n' } }, 'refused', /foundation\/ already has roadmap\.md/],
    ['a backup in the way', { extra: { 'epics/EP-discovery.yad-orig/x.md': 'x\n' } }, 'refused', /from an earlier run is in the way/],
    ['an unreadable ledger', { extra: { 'epics/EP-discovery/.sdlc/comments.json': 'not json' } }, 'unreadable', /comments\.json does not parse/],
  ];
  for (const [name, opts, action, detail] of cases) {
    const { T } = await legacyProductLevel(opts);
    try {
      const p = planMigration(T).product;
      assert.equal(p.action, action, name);
      assert.match(p.detail, detail, name);
      assert.deepEqual(p.moves, [], `${name}: a refusal lists nothing to move`);
      const withoutShape = (s) => { const o = JSON.parse(s); delete o.schemaVersion; return o; };
      const before = fs.readFileSync(path.join(T, LEGACY, '.sdlc/state.json'), 'utf8');
      const code = process.exitCode;
      await grabOut(() => runMigrate(T, { apply: true }));
      assert.equal(process.exitCode === 1, action === 'unreadable', `${name}: only an unreadable ledger fails the run`);
      process.exitCode = code;
      const after = fs.readFileSync(path.join(T, LEGACY, '.sdlc/state.json'), 'utf8');
      // The move is refused, but the file is still the project's and is still stamped with the engine's
      // shape like every other file on a local ledger. What must NOT change is anything else in it.
      assert.deepEqual(withoutShape(after), withoutShape(before), `${name}: the old ledger was relabelled`);
      if (action === 'ci-owned') assert.equal(after, before, `${name}: CI owns it, so not even the shape moves`);
      assert.equal(fs.existsSync(path.join(T, 'foundation/.sdlc/approvals.json')), false, `${name}: something was moved`);
    } finally { cleanup(T); }
  }
});

test('migrate 7 -> 8: the relabel keeps key order and adds a missing profile where the stamper would', async () => {
  const { convertDiscoveryState } = await import('./migrate.mjs');
  const out = convertDiscoveryState({ epicId: 'EP-discovery', kind: 'discovery', currentStep: 'discovery', steps: [{ id: 'discovery' }, { id: 'odd' }, 'x'] });
  assert.deepEqual(Object.keys(out), ['epicId', 'kind', 'profile', 'currentStep', 'steps']);
  assert.deepEqual(out.steps, [{ id: 'foundation' }, { id: 'odd' }, 'x'], 'an id it does not know, or a non-object, is left alone');
  assert.equal(convertDiscoveryState({ kind: 'discovery', currentStep: 'toString', steps: [] }).currentStep, 'toString',
    'a prototype key is not a rename');
});

// Capture what a command prints. `yad migrate` writes through console.log (cli/lib.mjs), `--json` too.
async function grabOut(fn) {
  const orig = console.log;
  const out = [];
  console.log = (...a) => out.push(a.map(String).join(' '));
  try { await fn(); } finally { console.log = orig; }
  return out.join('\n');
}

test('migrate 7 -> 8 --apply: every other JSON object under .sdlc/ lands on the engine shape too', async () => {
  // A review finding: the move copied a docs-build cache as it was, so a second run still found work
  // and the preview under-counted. It is judged at its NEW path, like a per-file row.
  const { T } = await legacyProductLevel({ extra: {
    'epics/EP-discovery/.sdlc/docs-build.json': JSON.stringify({ schemaVersion: 6, builtAt: '2026-01-01' }, null, 2) + '\n',
  } });
  try {
    const p = planMigration(T).product;
    assert.deepEqual(p.reshape, ['foundation/.sdlc/docs-build.json']);
    assert.ok(p.rewrites.includes('foundation/.sdlc/docs-build.json'), 'the preview names it');
    await grabOut(() => runMigrate(T, { apply: true }));
    assert.equal(read(path.join(T, 'foundation/.sdlc/docs-build.json')).schemaVersion, ENGINE_SHAPE);
    const again = planMigration(T);
    assert.deepEqual(again.rows.filter((r) => r.changes).map((r) => r.file), [], 'nothing left for a second run');
  } finally { cleanup(T); }
});

test('migrate 7 -> 8: on a verified ledger only the gate bot may move it, and it keeps no backup (E75 follow-up)', async () => {
  const { planProductMove, applyProductMove } = await import('./migrate.mjs');
  const { T, hash } = await legacyProductLevel({ bridge: true });
  try {
    assert.equal(planProductMove(T, { verified: true }).action, 'ci-owned', 'a person is still refused');
    assert.match(planProductMove(T, { verified: true }).detail, /gate bot moves it to foundation\//);
    const move = planProductMove(T, { verified: true, ci: true });
    assert.equal(move.action, 'move', 'the gate bot is not');
    applyProductMove(T, move, { backup: false });
    assert.equal(fs.existsSync(path.join(T, LEGACY)), false);
    assert.equal(fs.existsSync(path.join(T, `${LEGACY}.yad-orig`)), false, 'no backup in CI — git history is the backup');
    const approvals = JSON.parse(fs.readFileSync(path.join(T, 'foundation/.sdlc/approvals.json'), 'utf8'));
    assert.ok(approvals.every((a) => a.step === 'foundation-review' && a.artifactHash === hash), 'the approvals survive');
  } finally { cleanup(T); }

  // Without a backup of its own, a failed move must not delete a backup that was already there — the user's.
  const { T: U } = await legacyProductLevel({ bridge: true });
  try {
    const move = planProductMove(U, { verified: true, ci: true });
    fs.mkdirSync(path.join(U, `${LEGACY}.yad-orig`), { recursive: true });
    fs.writeFileSync(path.join(U, `${LEGACY}.yad-orig/keep.md`), '# an earlier run\'s copy\n');
    const failing = (src, dest, created) => { if (dest.endsWith('foundation')) throw new Error('EACCES'); cpMerge(src, dest, created); };
    assert.throws(() => applyProductMove(U, move, { backup: false, copy: failing }), /nothing was moved/);
    assert.ok(fs.existsSync(path.join(U, `${LEGACY}.yad-orig/keep.md`)), 'the existing backup is untouched');
    assert.ok(fs.existsSync(path.join(U, LEGACY, '.sdlc/state.json')), 'and the original is whole');
  } finally { cleanup(U); }
});

test('migrate 7 -> 8: the gate bot moves only a product level whose review has passed (E75 follow-up)', async () => {
  const { planProductMove } = await import('./migrate.mjs');
  for (const [review, currentStep] of [['in_review', 'discovery-review'], ['pending', 'discovery']]) {
    // No review PR is recorded (the verified-mode shape before a merge), so only this rule can see it.
    const { T } = await legacyProductLevel({ bridge: true, review, currentStep });
    try {
      fs.rmSync(path.join(T, LEGACY, '.sdlc/hub-prs.json'), { force: true });
      const move = planProductMove(T, { verified: true, ci: true });
      assert.equal(move.action, 'refused', review);
      assert.match(move.detail, new RegExp(`review has not passed yet \\(discovery-review is ${review}\\)`));
    } finally { cleanup(T); }
  }
});

test('migrate 7 -> 8: a move that fails part-way leaves the project exactly as it was', async () => {
  const { applyProductMove } = await import('./migrate.mjs');
  const failures = {
    // The copy into foundation/ fails (a read-only folder, a full disk).
    'a copy that fails': (calls) => (src, dest, created) => { if (++calls.n === 2) throw new Error('EACCES'); cpMerge(src, dest, created); },
    // The copy completes but a file comes out different.
    'a copy that corrupts': (calls) => (src, dest, created) => {
      cpMerge(src, dest, created);
      if (++calls.n === 2) fs.appendFileSync(path.join(dest, 'roadmap.md'), 'x');
    },
  };
  for (const [name, make] of Object.entries(failures)) {
    const { T } = await legacyProductLevel({ extra: { 'foundation/notes/keep.md': '# the user\'s own\n' } });
    try {
      const move = planMigration(T).product;
      assert.equal(move.action, 'move', name);
      fs.writeFileSync(path.join(T, 'foundation/late.md'), '# put here after the plan\n');
      assert.throws(() => applyProductMove(T, move, { copy: make({ n: 0 }) }), /nothing was moved/, name);
      assert.ok(fs.existsSync(path.join(T, LEGACY, '.sdlc/state.json')), `${name}: the original is whole`);
      assert.equal(fs.existsSync(path.join(T, `${LEGACY}.yad-orig`)), false, `${name}: no stray backup`);
      assert.equal(fs.existsSync(path.join(T, 'foundation/.sdlc')), false, `${name}: no stray ledger folder`);
      assert.equal(fs.existsSync(path.join(T, 'foundation/roadmap.md')), false, `${name}: no stray copy`);
      assert.ok(fs.existsSync(path.join(T, 'foundation/notes/keep.md')), `${name}: the user's own file is kept`);
      assert.ok(fs.existsSync(path.join(T, 'foundation/late.md')), `${name}: a file put there after the plan is kept`);
      assert.equal(planMigration(T).product.action, 'move', `${name}: so a re-run can simply try again`);
    } finally { cleanup(T); }
  }

  // A file put at a path the move writes, after the plan: the copy refuses it (EEXIST), and the failed move
  // removes only what it made — the user's file stays, word for word.
  {
    const { T } = await legacyProductLevel({ extra: { 'foundation/notes/keep.md': '# the user\'s own\n' } });
    try {
      const move = planMigration(T).product;
      fs.writeFileSync(path.join(T, 'foundation/roadmap.md'), '# written after the plan\n');
      assert.throws(() => applyProductMove(T, move), /nothing was moved/);
      assert.equal(fs.readFileSync(path.join(T, 'foundation/roadmap.md'), 'utf8'), '# written after the plan\n');
      assert.ok(fs.existsSync(path.join(T, LEGACY, '.sdlc/state.json')), 'the original is whole');
      assert.equal(fs.existsSync(path.join(T, 'foundation/.sdlc')), false, 'no stray ledger folder');
    } finally { cleanup(T); }
  }

  // A read-only folder in the product level: the move copies it (its mode set after it is filled), and a
  // failed move still removes every copy it made, the backup too. A successful one removes the original.
  if (process.platform !== 'win32') {
    for (const fail of [true, false]) {
      const { T } = await legacyProductLevel({ extra: { 'foundation/notes/keep.md': '# the user\'s own\n' } });
      const locked = path.join(T, LEGACY, 'locked');
      try {
        fs.mkdirSync(locked);
        fs.writeFileSync(path.join(locked, 'f.md'), '# kept read-only\n');
        fs.chmodSync(locked, 0o555);
        const move = planMigration(T).product;
        if (fail) {
          // The copy into foundation/ runs in full (so foundation/locked is made, and read-only), then fails —
          // whatever order the disk lists the files in.
          let calls = 0;
          let seen = false;
          const copyThenFail = (src, dest, created) => {
            cpMerge(src, dest, created);
            if (++calls === 2) { seen = (created || []).some((p) => p.endsWith(`${path.sep}foundation${path.sep}locked`)); throw new Error('EIO'); }
          };
          assert.throws(() => applyProductMove(T, move, { copy: copyThenFail }), /nothing was moved/);
          assert.ok(seen, 'the copy made foundation/locked before it failed');
          assert.equal(fs.existsSync(path.join(T, 'foundation/locked')), false, 'the read-only copy it made is gone');
          assert.equal(fs.existsSync(path.join(T, `${LEGACY}.yad-orig`)), false, 'and so is the backup');
          assert.ok(fs.existsSync(path.join(T, 'foundation/notes/keep.md')), 'the user\'s own file is kept');
          assert.ok(fs.existsSync(path.join(locked, 'f.md')), 'the original is whole');
        } else {
          applyProductMove(T, move);
          assert.equal(fs.readFileSync(path.join(T, 'foundation/locked/f.md'), 'utf8'), '# kept read-only\n');
          assert.equal(fs.statSync(path.join(T, 'foundation/locked')).mode & 0o777, 0o555, 'the mode is kept');
          assert.equal(fs.existsSync(path.join(T, LEGACY)), false, 'the original is gone');
        }
      } finally {
        for (const d of [locked, path.join(T, 'foundation/locked'), path.join(T, `${LEGACY}.yad-orig/locked`)]) if (fs.existsSync(d)) fs.chmodSync(d, 0o755);
        cleanup(T);
      }
    }
  }

  // Through the command: a failure is a message and an exit code, never a stack trace, and no per-file
  // write happens after it.
  const { T } = await legacyProductLevel();
  try {
    const code = process.exitCode;
    const out = await grabOut(() => runMigrate(T, { apply: true }, { copy: (src, dest, created) => { if (dest.endsWith('foundation')) throw new Error('EACCES'); cpMerge(src, dest, created); } }));
    assert.equal(process.exitCode, 1);
    process.exitCode = code;
    assert.match(out, /the product level was not moved: nothing was moved — EACCES/);
    assert.match(out, /every file is where it was/);
    assert.equal(read(path.join(T, '.sdlc/hub.json')).schemaVersion, undefined, 'no per-file row was written after the failure');
  } finally { cleanup(T); }
});

// ---- shape 9: an approval's fingerprint leaves out the frontmatter status line ---------------------

test('migrate 8 -> 9: moves the number and nothing else — no field changes, approvals.json is untouched', async () => {
  const approvals = JSON.stringify([
    { step: 'epic-review', artifact: 'epic.md', status: 'approved', approver: 'al', role: 'owner', artifactHash: 'sha256:recorded-by-an-older-release' },
  ], null, 2) + '\n';
  const state = { schemaVersion: 8, epicId: 'EP-x', createdAt: '2026-01-01', type: 'feature', profile: 'classic', currentStep: 'architecture',
    steps: [{ id: 'epic-review', type: 'review+approve', artifact: 'epic.md', assistance: 'review', driver: 'pair', automation: 'human_approve', advance: 'human', locked: true, status: 'done', risk_tags: [] }] };
  const T = project({ files: {
    'epics/EP-x/epic.md': '---\nid: EP-x\nkind: feature\ntype: feature\nstatus: approved\n---\n# x\n',
    'epics/EP-x/.sdlc/state.json': JSON.stringify(state, null, 2) + '\n',
    'epics/EP-x/.sdlc/approvals.json': approvals,
  } });
  try {
    const row = MIGRATIONS.find((m) => m.from === 8);
    assert.equal(row.to, 9);
    assert.deepEqual(row.apply({ a: 1 }, { rel: 'epics/EP-x/.sdlc/state.json' }), { a: 1 }, 'the row edits no field');
    await runMigrate(T, { apply: true });
    const after = read(path.join(T, 'epics/EP-x/.sdlc/state.json'));
    assert.equal(after.schemaVersion, ENGINE_SHAPE);
    assert.deepEqual({ ...after, schemaVersion: 8 }, state, 'every other field is exactly as it was');
    assert.equal(fs.readFileSync(path.join(T, 'epics/EP-x/.sdlc/approvals.json'), 'utf8'), approvals,
      'an old fingerprint cannot be recomputed, and is not rewritten — the reader accepts it');
  } finally { cleanup(T); }
});

// ---- shape 10: a deferred step can be re-opened behind finished work, and can carry `debt: true` ----

test('migrate 9 -> 10: moves the number and nothing else — no step gains a `debt` key', async () => {
  const state = { schemaVersion: 9, epicId: 'EP-x', createdAt: '2026-01-01', type: 'feature', profile: 'classic', currentStep: 'stories',
    steps: [
      { id: 'ui-design', type: 'author', artifact: 'ui-design.md', status: 'deferred', record: { reason: 'later', by: null, date: null } },
      { id: 'ui-design-review', type: 'review+approve', artifact: 'ui-design.md', status: 'deferred', record: { reason: 'later', by: null, date: null } },
    ] };
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': JSON.stringify(state, null, 2) + '\n' } });
  try {
    const row = MIGRATIONS.find((m) => m.from === 9);
    assert.equal(row.to, 10);
    assert.deepEqual(row.apply({ a: 1 }, { rel: 'epics/EP-x/.sdlc/state.json' }), { a: 1 }, 'the row edits no field');
    await runMigrate(T, { apply: true });
    const after = read(path.join(T, 'epics/EP-x/.sdlc/state.json'));
    assert.equal(after.schemaVersion, ENGINE_SHAPE);
    assert.deepEqual({ ...after, schemaVersion: 9 }, state, 'a plain deferral is not turned into a debt');
  } finally { cleanup(T); }
});

// E19: `yad migrate --apply` rebuilds the Product index with the files it rewrote — on the default
// branch of a local Product only — and never lists the index as a file to migrate (it is derived).
test('migrate --apply rebuilds .sdlc/index.json on the default branch; the index is never a migrate row', async () => {
  const { execFileSync } = await import('node:child_process');
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe' }).toString();
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': '{\n  "epicId": "EP-x",\n  "steps": []\n}\n' } });
  try {
    git(T, 'init', '-q');
    git(T, 'config', 'user.email', 'a@b.c');
    git(T, 'config', 'user.name', 'x');
    git(T, 'add', '-A');
    git(T, 'commit', '-q', '-m', 'seed');
    git(T, 'branch', '-q', '-M', 'main');
    const { indexPath, indexFreshness } = await import('./product-index.mjs');
    // Another branch: the migration applies, the index is not written there.
    git(T, 'checkout', '-q', '-b', 'feat/x');
    const out = JSON.parse(await grabOut(() => runMigrate(T, { apply: true, json: true })));
    assert.ok(out.changed.length, 'the migration itself applied');
    assert.ok(!fs.existsSync(indexPath(T)), 'a branch never carries the index');
    // The default branch: rebuilt, and --json stdout stays one JSON document. (The branch's migration is
    // thrown away first, or it would follow the checkout and leave nothing to migrate on main.)
    // `git clean` too: the branch's run created product.json, untracked, and left beside the restored
    // hub.json it would disagree with (E122 refuses such a pair).
    git(T, 'checkout', '-q', '--', '.');
    git(T, 'clean', '-fdq');
    git(T, 'checkout', '-q', 'main');
    const printed = await grabOut(() => runMigrate(T, { apply: true, json: true }));
    JSON.parse(printed);
    assert.ok(fs.existsSync(indexPath(T)));
    assert.deepEqual(indexFreshness(T), { state: 'current' });
    // Derived, never migrated: it is not a row on the plan, even once it exists.
    assert.ok(!projectJsonFiles(T).some((f) => f.endsWith(path.join('.sdlc', 'index.json'))));
  } finally { cleanup(T); }
});

// ---- E125 b: every Product file is read only as a plain file (EP-factory-safety-S02) ---------------
// A link or a folder in place of a Product file is never followed: it could point outside the Product, or
// at a device whose read never ends. It is reported like a file that does not parse, and never rewritten.
const LINK_SKIP = process.platform === 'win32' && 'making a link needs admin rights on Windows';
const DEV_ZERO_SKIP = process.platform === 'win32' && 'no /dev/zero on Windows';
const NOT_PLAIN = /is a link or not a plain file, so it was not read/;

test('E125 b migrate: a linked or folder file is an unreadable row, never followed and never rewritten', { skip: LINK_SKIP }, async () => {
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': '{\n  "currentStep": "epic"\n}\n' } });
  const outside = path.join(T, '..', `${path.basename(T)}-outside.json`);
  const exit = process.exitCode;
  try {
    // The link points at a valid file: a read that followed it would plan a stamp, and write through it.
    fs.writeFileSync(outside, '{\n  "repos": []\n}\n');
    fs.symlinkSync(outside, path.join(T, '.sdlc/repos.json'));
    // A folder named like a shard file.
    fs.mkdirSync(path.join(T, 'epics/EP-x/.sdlc/build-state/S01.json'), { recursive: true });
    const plan = planMigration(T);
    const link = rowFor(plan.rows, path.join('.sdlc', 'repos.json'));
    assert.equal(link.action, 'unreadable');
    assert.match(link.detail, NOT_PLAIN);
    const dir = rowFor(plan.rows, path.join('epics', 'EP-x', '.sdlc', 'build-state', 'S01.json'));
    assert.equal(dir.action, 'unreadable');
    assert.match(dir.detail, NOT_PLAIN);
    const res = await grabOut(() => runMigrate(T, { apply: true }));
    assert.match(res, /repos\.json/);
    assert.equal(process.exitCode, 1, 'an unreadable file fails the run, as a broken one does');
    assert.ok(fs.lstatSync(path.join(T, '.sdlc/repos.json')).isSymbolicLink(), 'the link is left as it is');
    assert.equal(fs.readFileSync(outside, 'utf8'), '{\n  "repos": []\n}\n', 'the file it points at is untouched');
    assert.ok(!fs.existsSync(path.join(T, '.sdlc/repos.json.yad-orig')), 'and nothing was copied from it');
    assert.ok(fs.lstatSync(path.join(T, 'epics/EP-x/.sdlc/build-state/S01.json')).isDirectory());
    // The other files still migrate: one bad file does not stop the rest.
    assert.equal(read(path.join(T, 'epics/EP-x/.sdlc/state.json')).schemaVersion, ENGINE_SHAPE);
  } finally { process.exitCode = exit ?? 0; cleanup(T); fs.rmSync(outside, { force: true }); }
});

test('E125 b migrate: a missing file and a broken file keep their own answers', async () => {
  // Broken: the parser's message, as before. (A missing file is never a row: the plan lists files that exist.)
  const T = project({ files: { '.sdlc/repos.json': '{ broken' } });
  try {
    const row = rowFor(planMigration(T).rows, path.join('.sdlc', 'repos.json'));
    assert.equal(row.action, 'unreadable');
    assert.doesNotMatch(row.detail, NOT_PLAIN);
    assert.ok(!projectJsonFiles(T).some((f) => f.endsWith('approvals.json')));
  } finally { cleanup(T); }
});

test('E125 b migrate: a .sdlc/repos.json that links to /dev/zero is reported at once', { skip: DEV_ZERO_SKIP }, () => {
  const T = project();
  try {
    fs.symlinkSync('/dev/zero', path.join(T, '.sdlc/repos.json'));
    const url = JSON.stringify(new URL('./migrate.mjs', import.meta.url).href);
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const { planMigration } = await import(${url});
const row = planMigration(process.argv[1]).rows.find((x) => x.file === '.sdlc/repos.json');
process.stdout.write(JSON.stringify([row.action, row.detail]));`, T], { encoding: 'utf8', timeout: 20000, env: { ...process.env, YAD_NO_UPDATE_NOTIFIER: '1' } });
    assert.equal(r.signal, null, `the read did not end: ${r.stderr}`);
    assert.equal(r.status, 0, r.stderr);
    const [action, detail] = JSON.parse(r.stdout.trim().split('\n').pop());
    assert.equal(action, 'unreadable');
    assert.match(detail, NOT_PLAIN);
  } finally { cleanup(T); }
});

test('E125 b migrate 7 -> 8: a linked ledger refuses the move; a link put in the copy undoes it', { skip: LINK_SKIP }, async () => {
  const { applyProductMove } = await import('./migrate.mjs');
  {
    const { T } = await legacyProductLevel();
    try {
      const comments = path.join(T, LEGACY, '.sdlc/comments.json');
      fs.renameSync(comments, path.join(T, 'comments-outside.json'));
      fs.symlinkSync(path.join(T, 'comments-outside.json'), comments);
      const p = planMigration(T).product;
      assert.equal(p.action, 'unreadable');
      assert.match(p.detail, /comments\.json is a link or not a plain file, so it was not read — replace it with the real file \(not a link\) first$/);
      assert.doesNotMatch(p.detail, /restore/, 'a git restore brings back a committed link');
    } finally { cleanup(T); }
  }
  {
    // A reshaped `.sdlc/` file is judged by the same read.
    const { T } = await legacyProductLevel({ extra: { [`${LEGACY}/.sdlc/docs-build.json`]: '{}\n' } });
    try {
      const f = path.join(T, LEGACY, '.sdlc/docs-build.json');
      fs.renameSync(f, path.join(T, 'docs-build-outside.json'));
      fs.symlinkSync(path.join(T, 'docs-build-outside.json'), f);
      const p = planMigration(T).product;
      assert.equal(p.action, 'unreadable');
      assert.match(p.detail, /docs-build\.json is a link or not a plain file/);
    } finally { cleanup(T); }
  }
  {
    // The copy puts a link where the state file landed: the read after the copy refuses it, and the move
    // is undone like any other failure.
    const { T } = await legacyProductLevel();
    try {
      const move = planMigration(T).product;
      assert.equal(move.action, 'move');
      fs.writeFileSync(path.join(T, 'state-outside.json'), '{"kind":"discovery","steps":[]}');
      let n = 0;
      const copy = (src, dest, created) => {
        cpMerge(src, dest, created);
        if (++n === 2) { const s = path.join(dest, '.sdlc/approvals.json'); fs.rmSync(s); fs.symlinkSync(path.join(T, 'state-outside.json'), s); }
      };
      let thrown;
      try { applyProductMove(T, move, { copy }); } catch (e) { thrown = e; }
      // Named by its Product path, never this machine's absolute one: runMigrate prints it and puts it in --json.
      assert.equal(thrown?.message, 'nothing was moved — foundation/.sdlc/approvals.json is a link or not a plain file, so it was not read');
      assert.ok(!thrown.message.includes(T), 'no absolute path');
      assert.ok(fs.existsSync(path.join(T, LEGACY, '.sdlc/state.json')), 'the original is whole');
      assert.equal(fs.existsSync(path.join(T, 'foundation/.sdlc')), false, 'no stray ledger folder');
      assert.equal(fs.readFileSync(path.join(T, 'state-outside.json'), 'utf8'), '{"kind":"discovery","steps":[]}');
    } finally { cleanup(T); }
  }
});

test('E125 b migrate: a drifted pair with a linked name is described as one, and never settled through it', { skip: LINK_SKIP }, async () => {
  const { describeDrift } = await import('./migrate.mjs');
  const T = project();
  try {
    const legacy = path.join(T, '.sdlc/hub.json');
    const product = path.join(T, '.sdlc/product.json');
    fs.writeFileSync(product, '{"platform":"gitlab"}\n');
    fs.writeFileSync(path.join(T, 'outside.json'), '{"platform":"github"}\n');
    fs.rmSync(legacy);
    fs.symlinkSync(path.join(T, 'outside.json'), legacy);
    assert.deepEqual(describeDrift(product, legacy), ['hub.json is a link or not a plain file, so it was not read']);
    fs.writeFileSync(path.join(T, 'broken.json'), '{ no');
    assert.deepEqual(describeDrift(path.join(T, 'broken.json'), product), ['broken.json does not parse'], 'a broken file keeps its answer');
    assert.deepEqual(describeDrift(path.join(T, 'absent.json'), product), ['absent.json does not parse'], 'and so does a missing one');
    const exit = process.exitCode;
    try {
      await grabOut(() => runMigrate(T, { apply: true, keep: 'hub' })).catch((e) => e);
    } finally { process.exitCode = exit ?? 0; }
    assert.ok(fs.lstatSync(legacy).isSymbolicLink(), 'the link is left as it is');
    assert.equal(fs.readFileSync(product, 'utf8'), '{"platform":"gitlab"}\n', 'nothing was copied through the link');
    assert.equal(fs.readFileSync(path.join(T, 'outside.json'), 'utf8'), '{"platform":"github"}\n');
  } finally { cleanup(T); }
});

test('E125 b migrate --apply: a .gitignore that is a link is named and never written through', { skip: LINK_SKIP }, async () => {
  const { ensureBackupsIgnored } = await import('./migrate.mjs');
  const T = project();
  const outside = path.join(T, '..', `${path.basename(T)}-gitignore`);
  try {
    fs.writeFileSync(outside, 'node_modules\n');
    fs.symlinkSync(outside, path.join(T, '.gitignore'));
    const errs = [];
    const orig = console.error;
    console.error = (...a) => errs.push(a.join(' '));
    let added;
    try { added = ensureBackupsIgnored(T); } finally { console.error = orig; }
    assert.equal(added, false);
    assert.equal(fs.readFileSync(outside, 'utf8'), 'node_modules\n', 'the file the link points at is untouched');
    assert.ok(fs.lstatSync(path.join(T, '.gitignore')).isSymbolicLink());
    assert.match(errs.join('\n'), /\.gitignore is a link or not a plain file, so it was not read, so `\*\.yad-orig` was not added/);
    // A plain .gitignore still gets the line, once.
    fs.rmSync(path.join(T, '.gitignore'));
    fs.writeFileSync(path.join(T, '.gitignore'), 'node_modules\n');
    assert.equal(ensureBackupsIgnored(T), true);
    assert.match(fs.readFileSync(path.join(T, '.gitignore'), 'utf8'), /^node_modules\n\n.*\n.*\n\*\.yad-orig\n$/);
  } finally { cleanup(T); fs.rmSync(outside, { force: true }); }
});

// #215: a Product file larger than any real one is refused before it is read, with the answer a broken file
// gets, and named by its Product path.
const TOO_BIG = /is larger than 64 MiB, the most yad reads, so yad did not read it/;
const makeTooBig = async (file) => {
  const { MAX_PLAIN_BYTES } = await import('./lib.mjs');
  fs.writeFileSync(file, '{}');
  fs.truncateSync(file, MAX_PLAIN_BYTES + 1);
};

test('#215 migrate: a file over 64 MiB is an unreadable row, a drift named as too big, and a .gitignore left as it is', async () => {
  const { describeDrift, ensureBackupsIgnored } = await import('./migrate.mjs');
  const T = project();
  const exit = process.exitCode;
  try {
    await makeTooBig(path.join(T, '.sdlc/repos.json'));
    const row = rowFor(planMigration(T).rows, path.join('.sdlc', 'repos.json'));
    assert.equal(row.action, 'unreadable');
    assert.match(row.detail, TOO_BIG);
    assert.ok(!row.detail.includes(T), 'the row names no absolute path');
    await grabOut(() => runMigrate(T, { apply: true }));
    assert.equal(process.exitCode, 1, 'an unreadable file fails the run, as a broken one does');
    process.exitCode = 0;
    assert.ok(!fs.existsSync(path.join(T, '.sdlc/repos.json.yad-orig')), 'nothing was copied from it');
    // A drifted pair: the too-big copy is named as one.
    await makeTooBig(path.join(T, 'big.json'));
    assert.deepEqual(describeDrift(path.join(T, 'big.json'), path.join(T, '.sdlc/product.json')), ['big.json is larger than 64 MiB, the most yad reads, so yad did not read it']);
    // A .gitignore too big to read is left as it is and named, like a link there; it no longer throws.
    await makeTooBig(path.join(T, '.gitignore'));
    const size = fs.statSync(path.join(T, '.gitignore')).size;
    const errs = [];
    const orig = console.error;
    console.error = (...a) => errs.push(a.join(' '));
    let added;
    try { added = ensureBackupsIgnored(T); } finally { console.error = orig; }
    assert.equal(added, false);
    assert.equal(fs.statSync(path.join(T, '.gitignore')).size, size, 'the .gitignore is untouched');
    assert.match(errs.join('\n'), /\.gitignore is larger than 64 MiB, the most yad reads, so yad did not read it, so `\*\.yad-orig` was not added/);
  } finally { process.exitCode = exit ?? 0; cleanup(T); }
});

test('#215 migrate: a too-big ledger at the product level, or a too-big name in a drifted pair, is named with its own fix', async () => {
  {
    const { T } = await legacyProductLevel();
    try {
      await makeTooBig(path.join(T, LEGACY, '.sdlc/comments.json'));
      const p = planMigration(T).product;
      assert.equal(p.action, 'unreadable');
      assert.match(p.detail, /comments\.json is larger than 64 MiB, the most yad reads, so yad did not read it — replace it with a file of the right size first$/);
    } finally { cleanup(T); }
  }
  {
    const T = project();
    const exit = process.exitCode;
    try {
      fs.writeFileSync(path.join(T, '.sdlc/product.json'), '{"platform":"gitlab"}\n');
      await makeTooBig(path.join(T, '.sdlc/hub.json'));
      const thrown = await grabOut(() => runMigrate(T, { apply: true, keep: 'hub' })).then(() => null, (e) => e);
      assert.equal(thrown?.code, 'YAD-STATE-008', String(thrown));
      assert.equal(thrown.message, '.sdlc/hub.json is larger than 64 MiB, the most yad reads, so yad did not read it — nothing was written');
      assert.match(thrown.hint, /^replace \.sdlc\/hub\.json with a file of the right size, or keep the other copy \(--keep product\)/);
      assert.equal(fs.readFileSync(path.join(T, '.sdlc/product.json'), 'utf8'), '{"platform":"gitlab"}\n', 'nothing was written');
    } finally { process.exitCode = exit ?? 0; cleanup(T); }
  }
});

test('#215 migrate 7 -> 8: a ledger in the copy that is over 64 MiB undoes the move, named by its Product path', async () => {
  const { applyProductMove } = await import('./migrate.mjs');
  const { T } = await legacyProductLevel();
  try {
    const move = planMigration(T).product;
    assert.equal(move.action, 'move');
    // The copy runs synchronously, so the hook that makes the copied ledger too big must too.
    const { MAX_PLAIN_BYTES } = await import('./lib.mjs');
    let n = 0;
    const copy = (src, dest, created) => {
      cpMerge(src, dest, created);
      if (++n === 2) { const f = path.join(dest, '.sdlc/approvals.json'); fs.writeFileSync(f, '[]'); fs.truncateSync(f, MAX_PLAIN_BYTES + 1); }
    };
    let thrown;
    try { applyProductMove(T, move, { copy }); } catch (e) { thrown = e; }
    assert.equal(thrown?.message, 'nothing was moved — foundation/.sdlc/approvals.json is larger than 64 MiB, the most yad reads, so yad did not read it');
    assert.ok(!thrown.message.includes(T), 'no absolute path');
    assert.ok(fs.existsSync(path.join(T, LEGACY, '.sdlc/state.json')), 'the original is whole');
    assert.equal(fs.existsSync(path.join(T, 'foundation/.sdlc')), false, 'no stray ledger folder');
  } finally { cleanup(T); }
});

test('E125 b migrate --apply: a link (or a dangling one) at a .yad-orig path is replaced, never written through', { skip: LINK_SKIP }, async () => {
  for (const dangling of [false, true]) {
    const T = project({ files: { 'epics/EP-x/.sdlc/state.json': '{\n  "currentStep": "epic"\n}\n' } });
    const target = path.join(T, '..', `${path.basename(T)}-zshenv`);
    try {
      if (!dangling) fs.writeFileSync(target, 'export PATH=/usr/bin\n');
      const state = path.join(T, 'epics/EP-x/.sdlc/state.json');
      const original = fs.readFileSync(state, 'utf8');
      fs.symlinkSync(target, `${state}.yad-orig`);
      // The settings file's backups too: both names of the pair are backed up by the same row.
      fs.symlinkSync(target, path.join(T, '.sdlc/hub.json.yad-orig'));
      await grabOut(() => runMigrate(T, { apply: true }));
      for (const b of [`${state}.yad-orig`, path.join(T, '.sdlc/hub.json.yad-orig')]) {
        assert.ok(fs.lstatSync(b).isFile(), `${dangling ? 'dangling' : 'link'}: ${path.basename(b)} is a plain file now`);
      }
      assert.equal(fs.readFileSync(`${state}.yad-orig`, 'utf8'), original, 'the backup holds the original');
      if (dangling) assert.ok(!fs.existsSync(target), 'the target was never created');
      else assert.equal(fs.readFileSync(target, 'utf8'), 'export PATH=/usr/bin\n', 'the target is untouched');
    } finally { cleanup(T); fs.rmSync(target, { force: true }); }
  }
});

test('E125 b migrate --apply: a link put in the product level after the plan is named by its Product path', { skip: LINK_SKIP }, async () => {
  const { T } = await legacyProductLevel();
  try {
    const original = path.join(T, LEGACY, '.sdlc/comments.json');
    const plan = planMigration(T).product;
    assert.equal(plan.action, 'move');
    // A link that appears after the plan: the apply's own read refuses it.
    fs.renameSync(original, path.join(T, 'outside-comments.json'));
    fs.symlinkSync(path.join(T, 'outside-comments.json'), original);
    const { applyProductMove } = await import('./migrate.mjs');
    let thrown;
    try { applyProductMove(T, plan); } catch (e) { thrown = e; }
    assert.equal(thrown?.message, 'nothing was moved — foundation/.sdlc/comments.json is a link or not a plain file, so it was not read');
    assert.ok(!thrown.message.includes(T), 'no absolute path');
  } finally { cleanup(T); }
});

// #248: the move deletes the old folder with `rmTree` (given `within` since #252). A linked `epics/` or a linked
// product-level folder refuses the move before anything is copied or deleted, whether or not a Product root
// is set, and at apply too (a folder made a link after the plan); nothing where the link points changes.
test('#248 migrate 7 -> 8: a linked epics/ or product-level folder refuses the move, and nothing where it points changes', { skip: LINK_SKIP }, async () => {
  const { planProductMove, applyProductMove } = await import('./migrate.mjs');
  const snapshot = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).sort().map((f) => {
    const p = path.join(dir, f);
    return [f, fs.lstatSync(p).isFile() ? fs.readFileSync(p, 'utf8') : 'dir'];
  }));
  for (const linked of ['epics', LEGACY]) {
    const { T } = await legacyProductLevel();
    const outside = `${T}-outside`;
    const exit = process.exitCode;
    try {
      // The folder moves out of the Product, and a link to it stands in its place.
      fs.renameSync(path.join(T, linked), outside);
      fs.symlinkSync(outside, path.join(T, linked));
      const before = snapshot(outside);
      const said = new RegExp(`^${linked.replace('/', '\\/')} is a link, so yad did not move epics/EP-discovery/ to foundation/ \\(it moves files only through real folders\\) — remove the link`);
      const p = planProductMove(T);
      assert.equal(p.action, 'unreadable', linked);
      assert.match(p.detail, said);
      // As the CLI runs it, with the Product root set (the per-file rows are then refused through the link too).
      const { setProductRoot } = await import('./lib.mjs');
      setProductRoot(T);
      try { await grabOut(() => runMigrate(T, { apply: true })); } finally { setProductRoot(null); }
      assert.equal(process.exitCode, 1, 'the run fails, as for a linked ledger file');
      // A move planned while the folder was real is stopped at apply, before the first copy.
      fs.rmSync(path.join(T, linked));
      fs.renameSync(outside, path.join(T, linked));
      const move = planProductMove(T);
      assert.equal(move.action, 'move');
      fs.renameSync(path.join(T, linked), outside);
      fs.symlinkSync(outside, path.join(T, linked));
      assert.throws(() => applyProductMove(T, move), (e) => /^nothing was moved — /.test(e.message) && said.test(e.message.slice('nothing was moved — '.length)));
      assert.deepEqual(snapshot(outside), before, `${linked}: nothing where the link points was copied, written or deleted`);
      assert.equal(fs.existsSync(path.join(T, 'foundation')), false, 'nothing was copied into foundation/');
    } finally { process.exitCode = exit ?? 0; cleanup(T); fs.rmSync(outside, { recursive: true, force: true }); }
  }
});

// #252: a folder that becomes a link after the move's first check (here, while the copy runs) is not deleted
// through by the undo: the refused delete is named, the rest of the undo still runs, and the error still says
// why the move failed.
test('#252 migrate 7 -> 8: an epics/ made a link during a failed move is not deleted through by the undo', { skip: LINK_SKIP }, async () => {
  const { planProductMove, applyProductMove } = await import('./migrate.mjs');
  const { T } = await legacyProductLevel();
  const outside = `${T}-outside`;
  try {
    const move = planProductMove(T);
    assert.equal(move.action, 'move');
    let before;
    const copy = (src, dest, created) => {
      cpMerge(src, dest, created);
      if (!dest.endsWith('foundation')) return;
      fs.renameSync(path.join(T, 'epics'), outside);
      fs.symlinkSync(outside, path.join(T, 'epics'));
      before = snapshotOf(outside);
      throw new Error('boom');
    };
    assert.throws(() => applyProductMove(T, move, { copy }), (e) => /^nothing was moved — boom \(and the undo was refused: epics is a link, so yad did not delete epics\/EP-discovery\.yad-orig /.test(e.message));
    assert.deepEqual(snapshotOf(outside), before, 'nothing deleted where the link points (the backup stays there)');
    assert.equal(fs.existsSync(path.join(T, 'foundation')), false, 'the undo still removed foundation/');
  } finally { cleanup(T); fs.rmSync(outside, { recursive: true, force: true }); }
});

// #251: every per-file read and write of `yad migrate --apply` is checked from the Product's own folder
// (`within: root`), so a linked folder is refused even when no command has set the Product root (a test, a
// future command). Before, the refusal came only from the global root, and without it the rows were read
// and written through the link, into the folder it points at.
const snapshotOf = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).sort().map((f) => {
  const p = path.join(dir, f);
  return [f, fs.lstatSync(p).isFile() ? fs.readFileSync(p, 'utf8') : 'dir'];
}));

test('#251 migrate --apply with no Product root set: a linked epics/ is an unreadable row, and nothing lands where it points', { skip: LINK_SKIP }, async () => {
  const { setProductRoot } = await import('./lib.mjs');
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': '{\n  "currentStep": "epic"\n}\n' } });
  const outside = `${T}-outside`;
  const exit = process.exitCode;
  try {
    setProductRoot(null);
    fs.renameSync(path.join(T, 'epics'), outside);
    fs.symlinkSync(outside, path.join(T, 'epics'));
    const before = snapshotOf(outside);
    const res = await grabOut(() => runMigrate(T, { apply: true }));
    assert.match(res, /epics/);
    assert.equal(process.exitCode, 1, 'the run fails, as for a linked ledger file');
    const row = rowFor(planMigration(T).rows, path.join('epics', 'EP-x', '.sdlc', 'state.json'));
    assert.equal(row.action, 'unreadable');
    assert.equal(row.folder, 'epics');
    assert.deepEqual(snapshotOf(outside), before, 'nothing where the link points was read into a backup or rewritten');
    // The files outside the link still migrate.
    assert.equal(read(path.join(T, '.sdlc/cli-version.json')).schemaVersion, ENGINE_SHAPE);
  } finally {
    // lib.mjs has no getter for the Product root, so it goes back to the suite's baseline: every test that
    // sets it ends with null (the #248 test above does the same).
    setProductRoot(null);
    process.exitCode = exit ?? 0; cleanup(T); fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('#251 migrate --apply with no Product root set: an epics/ made a link after the row was read is refused at the write', { skip: LINK_SKIP }, async () => {
  const { setProductRoot } = await import('./lib.mjs');
  const original = '{\n  "currentStep": "epic"\n}\n';
  const T = project({ files: { 'epics/EP-x/.sdlc/state.json': original } });
  const aside = `${T}-aside`;
  const outside = `${T}-outside`;
  const rel = 'epics/EP-x/.sdlc/state.json';
  // The first step runs on this file once at the plan and once at the apply, after its backup and before its
  // write: on that second call `epics/` is swapped for a link to an empty folder outside the Product.
  let calls = 0;
  const swapping = [{ ...MIGRATIONS[0], apply: (o, ctx) => {
    if (ctx?.rel === rel && ++calls === 2) {
      fs.renameSync(path.join(T, 'epics'), aside);
      fs.mkdirSync(outside);
      fs.symlinkSync(outside, path.join(T, 'epics'));
    }
    return MIGRATIONS[0].apply(o, ctx);
  } }, ...MIGRATIONS.slice(1)];
  try {
    setProductRoot(null);
    await assert.rejects(grabOut(() => runMigrate(T, { apply: true }, { migrations: swapping })), (e) => e?.code === 'YAD-STATE-001' && /epics/.test(e.message));
    assert.equal(calls, 2, 'the swap happened at the apply');
    assert.deepEqual(fs.readdirSync(outside), [], 'nothing was written through the link');
    // The real file, moved aside with its folder, holds what it held, beside the backup the apply made first.
    const real = path.join(aside, 'EP-x', '.sdlc');
    assert.deepEqual(fs.readdirSync(real).sort(), ['state.json', 'state.json.yad-orig']);
    assert.equal(fs.readFileSync(path.join(real, 'state.json'), 'utf8'), original, 'the state file is unchanged');
    assert.equal(fs.readFileSync(path.join(real, 'state.json.yad-orig'), 'utf8'), original, 'and its backup holds the same bytes');
  } finally {
    setProductRoot(null); // the suite's baseline, as in the test above
    cleanup(T);
    for (const d of [aside, outside]) fs.rmSync(d, { recursive: true, force: true });
  }
});
