// EP-autopilot-run-S08 T12 (R29, R35): the runner calls `runCommit`, `buildStart`, `buildStep` and `buildTrust`
// in process, with `quiet`. Quiet prints nothing and sets no exit code, but skips no check: a refusal still
// refuses, with its reason in the answer (runCommit) or as the thrown error (the Build records).
//
// The first half pins what the CLI prints and exits with today, through the real `yad` command, so the quiet
// path cannot change it: these tests were written and passing before the quiet code was added.
import '../fixtures/git-quiet.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPlainFile, rmTree, writeFileAtomic } from '../lib.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const YAD = path.join(ROOT, 'bin/yad.mjs');
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  !/^GIT_(AUTHOR|COMMITTER)_/.test(k) && !/^(CI|GITLAB_CI|GITHUB_ACTIONS|SDLC_BASE|SDLC_HUB_CONFIG|SDLC_PRODUCT_CONFIG|YAD_HOOK_DISABLE|NO_COLOR)$/.test(k) && !/^(CI_|GITHUB_)/.test(k)));
ENV.GIT_CONFIG_GLOBAL = '/dev/null';
const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe', env: ENV }).toString().trim();

// The CLI's stdout, stderr and exit status, each on its own, with the temp folder, commit ids and trust-run
// uids made stable.
function yad(cwd, W, ...args) {
  const r = spawnSync(process.execPath, [YAD, ...args], { cwd, env: { ...ENV, PWD: cwd, YAD_NO_REPORT: '1', YAD_NO_UPDATE_NOTIFIER: '1' }, encoding: 'utf8' });
  const norm = (s) => s.split(W).join('<W>').replace(/\b[0-9a-f]{40}\b/g, '<sha>').replace(/\b[0-9a-f]{8}\b/g, '<uid>')
    .replace(/"version": "[^"]+"/, '"version": "<v>"').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '<date>');
  // On Node 18 or 20, bin/yad.mjs warns on stderr that the Node line is end of life (E161). It is not the output
  // pinned here, and it has no switch, so that one line is left out.
  // eslint-disable-next-line no-control-regex
  const eol = (t) => t.split('\n').filter((l) => !/^(\x1b\[[0-9;]*m)?! Node \S+ is end of life\b/.test(l)).join('\n');
  return { status: r.status, stdout: norm(r.stdout), stderr: norm(eol(r.stderr)) };
}

// Through the cli/lib.mjs helpers only: cli/test.mjs scans every .mjs under cli/ not named test* for plain fs
// reads, writes and deletes.
function write(dir, files, mode) {
  for (const [rel, content] of Object.entries(files)) writeFileAtomic(path.join(dir, rel), content, { within: dir, ...(mode ? { mode } : {}) });
}
const rm = (W) => rmTree(W, { within: path.dirname(W) });
function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'alice');
  git(dir, 'config', 'user.email', 'alice@corp.io');
  git(dir, 'config', 'commit.gpgsign', 'false');
}
const readJson = (p) => JSON.parse(readPlainFile(p));
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-quiet-')));

// A code repo with one commit, for `yad commit`.
function codeRepo() {
  const W = tmp();
  const R = path.join(W, 'repo');
  initRepo(R);
  write(R, { 'a.txt': 'a\n' });
  git(R, 'add', '-A');
  git(R, 'commit', '-q', '-m', 'chore: seed');
  return { W, R };
}

// A Product with one epic whose stories review passed and one story on api, and the api repo beside it with a
// Spec Kit folder (so the spec step pins `.specify/feature.json`).
function workspace() {
  const W = tmp();
  write(W, { '.yad-workspace.json': JSON.stringify({ version: 1, product: 'product' }) });
  const P = path.join(W, 'product');
  const dir = path.join(P, 'epics/EP-l');
  const st = (id, type, status) => ({ id, type, artifact: id.startsWith('stories') ? 'stories/' : 'epic.md', status, risk_tags: [] });
  write(P, {
    '.sdlc/product.json': JSON.stringify({ name: 'p' }),
    '.sdlc/repos.json': JSON.stringify({ repos: [{ name: 'api', path: '../api' }] }),
    'epics/EP-l/epic.md': '---\nid: EP-l\ntype: chore\nstatus: approved\n---\n# EP-l\n',
    'epics/EP-l/.sdlc/state.json': JSON.stringify({
      epicId: 'EP-l', profile: 'chore', currentStep: 'ready-for-build',
      steps: [st('epic', 'author', 'done'), st('epic-review', 'review+approve', 'done'), st('stories', 'author', 'done'), st('stories-review', 'review+approve', 'done')],
    }),
    'epics/EP-l/.sdlc/approvals.json': '[]',
    'epics/EP-l/.sdlc/comments.json': '[]',
    'epics/EP-l/stories/EP-l-S01.md': '---\nid: EP-l-S01\nepic: EP-l\nstatus: approved\nrepos: [api]\n---\n# S01\n',
  });
  initRepo(P);
  git(P, 'add', '-A');
  git(P, 'commit', '-q', '-m', 'chore: seed');
  const api = path.join(W, 'api');
  initRepo(api);
  write(api, { 'a.txt': 'a\n', '.specify/feature.json': '{"feature_directory":"specs/other"}\n' });
  git(api, 'add', '-A');
  git(api, 'commit', '-q', '-m', 'chore: seed');
  return { W, P, dir, api, lane: path.join(dir, '.sdlc/build-state/EP-l-S01.json'), feature: path.join(api, '.specify/feature.json') };
}

const NO_TRAILER = '  ! no Task trailer (none given and branch has no -S0N-T0N) — spec-link gate will fail on a code repo\n';

test('S08 T12: yad commit prints and exits as before on its main paths', () => {
  const { W, R } = codeRepo();
  try {
    // Nothing staged.
    assert.deepEqual(yad(R, W, 'commit', '--type', 'feat', '-m', 'x'),
      { status: 1, stdout: '\nyad commit\n  ✗ nothing staged — `git add` your atomic change first\n', stderr: '' });
    // A bad task id.
    write(R, { 'b.txt': 'b\n' });
    git(R, 'add', '-A');
    assert.deepEqual(yad(R, W, 'commit', '--type', 'feat', '-m', 'add b', '--task', 'EP-x-S01'),
      { status: 1, stdout: '\nyad commit\n  ✗ invalid --task "EP-x-S01" (expected EP-<slug>-S<n>-T<NN> with a lowercase slug, e.g. EP-x-S01-T02) — the spec-link CI gate would reject it\n', stderr: '' });
    // A subject ending with a period, with no task: the warning, then the refusal.
    assert.deepEqual(yad(R, W, 'commit', '--type', 'feat', '-m', 'add b.'),
      { status: 1, stdout: `\nyad commit\n${NO_TRAILER}  ✗ subject must not end with a period\n`, stderr: '' });
    // A dry run.
    assert.deepEqual(yad(R, W, 'commit', '--type', 'feat', '-m', 'add b', '--task', 'EP-x-S01-T01', '--dry-run'),
      { status: 0, stdout: '\nyad commit\n\nfeat: add b\n\nTask: EP-x-S01-T01\n\n  • dry run — not committed\n', stderr: '' });
    // It commits.
    const head = git(R, 'rev-parse', 'HEAD');
    assert.deepEqual(yad(R, W, 'commit', '--type', 'feat', '-m', 'add b', '--task', 'EP-x-S01-T01'),
      { status: 0, stdout: '\nyad commit\n  ✓ committed 1 file(s) for EP-x-S01-T01\n', stderr: '' });
    assert.notEqual(git(R, 'rev-parse', 'HEAD'), head);
    // The atomic guard.
    write(R, { 'c1.txt': '1\n', 'c2.txt': '2\n', 'c3.txt': '3\n', 'c4.txt': '4\n' });
    git(R, 'add', '-A');
    assert.deepEqual(yad(R, W, 'commit', '--type', 'feat', '-m', 'four', '--task', 'EP-x-S01-T01'),
      { status: 1, stdout: '\nyad commit\n  ✗ 4 files staged (atomic guard: ≤3). Split the change, or pass --force.\n  • c1.txt\n  • c2.txt\n  • c3.txt\n  • c4.txt\n', stderr: '' });
    // --manual with nothing the ledger hook refuses.
    assert.deepEqual(yad(R, W, 'commit', '--type', 'feat', '-m', 'four', '--manual', '--reason', 'why'),
      { status: 1, stdout: '\nyad commit\n  ✗ --manual: nothing staged here is a file the ledger hook refuses (it guards the CI-owned ledger on a verified Product) — commit without --manual and --reason\n', stderr: '' });
    // A failing pre-commit hook.
    write(R, { '.git/hooks/pre-commit': '#!/bin/sh\necho "hook says no" >&2\nexit 1\n' }, 0o755);
    assert.deepEqual(yad(R, W, 'commit', '--type', 'feat', '-m', 'four', '--task', 'EP-x-S01-T01', '--force'),
      { status: 1, stdout: '\nyad commit\n  ✗ git commit failed — hook says no\n', stderr: '' });
    // The --json answer of a refusal and of a dry run.
    const refused = yad(R, W, 'commit', '--type', 'feat', '-m', 'four', '--task', 'EP-x-S01-T01', '--json');
    assert.equal(refused.status, 1);
    assert.deepEqual(JSON.parse(refused.stdout), { jsonVersion: 2, version: '<v>', command: 'commit', ok: false,
      error: '4 files staged (atomic guard: ≤3). Split the change, or pass --force.', code: null, hint: null, warnings: [] });
    const dry = yad(R, W, 'commit', '--type', 'feat', '-m', 'four', '--task', 'EP-x-S01-T01', '--force', '--dry-run', '--json');
    assert.equal(dry.status, 0);
    assert.deepEqual(JSON.parse(dry.stdout), { jsonVersion: 2, version: '<v>', command: 'commit', ok: true,
      message: 'feat: four\n\nTask: EP-x-S01-T01', task: 'EP-x-S01-T01', files: ['c1.txt', 'c2.txt', 'c3.txt', 'c4.txt'],
      contractChange: false, manual: false, reason: null, committed: false, dryRun: true, warnings: [] });
    rmTree(path.join(R, '.git/hooks/pre-commit'), { within: R });
    const done = yad(R, W, 'commit', '--type', 'feat', '-m', 'four', '--task', 'EP-x-S01-T01', '--force', '--json');
    assert.equal(done.status, 0);
    assert.deepEqual(JSON.parse(done.stdout), { jsonVersion: 2, version: '<v>', command: 'commit', ok: true,
      message: 'feat: four\n\nTask: EP-x-S01-T01', task: 'EP-x-S01-T01', files: ['c1.txt', 'c2.txt', 'c3.txt', 'c4.txt'],
      contractChange: false, manual: false, reason: null, committed: true, dryRun: false, commit: '<sha>', warnings: [] });
  } finally { rm(W); }
});

test('S08 T12: yad build start, step and trust print and exit as before on their main paths', () => {
  const { W, P, feature } = workspace();
  try {
    const at = (...a) => yad(P, W, ...a);
    const failed = (msg, hint) => ({ status: 1, stdout: `\nyad failed [YAD-STATE-009]: ${msg}\n  → ${hint}\n  (see the error codes in https://github.com/abdelrahmannasr/yadflow/blob/main/docs/CLI.md#error-codes, or run \`yad doctor\`)\n`, stderr: '' });
    const CHECKPOINT = '  → commit with `yad checkpoint --push`\n';
    assert.deepEqual(at('build', 'start', 'EP-l-S01', '--repo', 'api'),
      { status: 0, stdout: '  ✓ EP-l-S01 / api lane started at spec on <date>\n  → yad next EP-l shows it; commit with `yad checkpoint --push`\n', stderr: '' });
    assert.deepEqual(at('build', 'start', 'EP-l-S01', '--repo', 'api'),
      { status: 0, stdout: '  ✓ EP-l-S01 / api already has a lane — nothing changed\n', stderr: '' });
    assert.deepEqual(at('build', 'start', 'EP-l-S01', '--repo', 'web'),
      failed('EP-l-S01 does not declare web, so it has no lane there', 'its repos: api (names are case-sensitive)'));
    // The spec step pins Spec Kit's folder.
    assert.deepEqual(at('build', 'step', 'EP-l-S01', '--repo', 'api', 'spec', 'in_progress'),
      { status: 0, stdout: `  ✓ EP-l-S01 / api: spec is in_progress\n${CHECKPOINT}  ✓ Spec Kit's feature folder in api is now specs/EP-l-S01\n  → when /speckit.specify runs, give it \`SPECIFY_FEATURE_DIRECTORY=specs/EP-l-S01\` — it makes a numbered folder of its own without it\n`, stderr: '' });
    assert.deepEqual(readJson(feature), { feature_directory: 'specs/EP-l-S01' });
    assert.deepEqual(at('build', 'step', 'EP-l-S01', '--repo', 'api', 'spec', 'done', '--via', 'auto'),
      failed('--via auto needs --run <uid>, the trust run that advanced the step', 'yad build trust EP-l-S01 --repo api spec --verdict … prints it'));
    assert.deepEqual(at('build', 'trust', 'EP-l-S01', '--repo', 'api', 'spec', '--verdict', 'approved-unchanged', '--ran-by', 'machine'),
      { status: 0, stdout: `  ✓ trust run <uid> recorded: EP-l-S01 / api / spec — approved-unchanged\n  • close the step with it: yad build step EP-l-S01 --repo api spec done --run <uid>\n${CHECKPOINT}`, stderr: '' });
    assert.deepEqual(at('build', 'trust', 'EP-l-S01', '--repo', 'api', 'spec'),
      failed('--verdict is required', 'one of: approved-unchanged, approved-with-edits, rejected'));
    assert.deepEqual(at('build', 'step', 'EP-l-S01', '--repo', 'api', 'spec', 'done', '--via', 'agent'),
      { status: 0, stdout: `  ✓ EP-l-S01 / api: spec is done\n  • next: tasks\n${CHECKPOINT}`, stderr: '' });
    assert.deepEqual(at('build', 'step', 'EP-l-S01', '--repo', 'api', 'spec', 'done', '--via', 'agent'),
      { status: 0, stdout: '  ✓ spec is already done in EP-l-S01 / api — nothing changed\n  • to correct how it closed: yad build amend EP-l-S01 --repo api spec --via auto|agent|human --reason "<why>"\n', stderr: '' });
    // Under --json the answer is on stdout, the prose on stderr.
    const j = at('build', 'step', 'EP-l-S01', '--repo', 'api', 'tasks', 'in_progress', '--json');
    assert.equal(j.status, 0);
    assert.equal(j.stderr, `  ✓ EP-l-S01 / api: tasks is in_progress\n${CHECKPOINT}  ✓ Spec Kit's feature folder in api is already specs/EP-l-S01\n`);
    assert.deepEqual(JSON.parse(j.stdout), { jsonVersion: 2, version: '<v>', command: 'build step', ok: true, story: 'EP-l-S01', repo: 'api',
      step: 'tasks', status: 'in_progress', currentStep: 'tasks', changed: true,
      specKit: { file: 'api/.specify/feature.json', featureDirectory: 'specs/EP-l-S01', changed: false }, warnings: [] });
  } finally { rm(W); }
});

// In process, as the runner calls them: every line any of them writes, and the exit code, around `fn`. A raw
// write is still passed on, so the test runner's own stream is never cut.
async function silent(fn) {
  const lines = [];
  const was = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  const writes = { out: process.stdout.write, err: process.stderr.write };
  const code = process.exitCode;
  process.exitCode = undefined;
  for (const k of Object.keys(was)) console[k] = (...a) => lines.push(a.join(' '));
  process.stdout.write = (s, ...r) => { lines.push(String(s)); return writes.out.call(process.stdout, s, ...r); };
  process.stderr.write = (s, ...r) => { lines.push(String(s)); return writes.err.call(process.stderr, s, ...r); };
  const out = { lines };
  try { out.result = await fn(); } catch (error) { out.error = error; } finally {
    out.exitCode = process.exitCode;
    Object.assign(console, was);
    process.stdout.write = writes.out;
    process.stderr.write = writes.err;
    process.exitCode = code;
  }
  return out;
}

test('S08 T12: runCommit quiet prints nothing, sets no exit code, and answers {committed, commit, reason} on every path', async () => {
  const { runCommit } = await import('../commit.mjs');
  const { W, R } = codeRepo();
  const quiet = (o) => silent(() => runCommit(R, { type: 'feat', message: 'add b', task: 'EP-x-S01-T01', quiet: true, ...o }));
  const head = () => git(R, 'rev-parse', 'HEAD');
  try {
    const refused = async (o, reason, where = R) => {
      const before = head();
      const r = where === R ? await quiet(o) : await silent(() => runCommit(where, { type: 'feat', message: 'x', quiet: true, ...o }));
      assert.equal(r.error, undefined, r.error?.stack);
      assert.deepEqual(r.lines, [], 'nothing printed');
      assert.equal(r.exitCode, undefined, 'no exit code');
      assert.equal(r.result.committed, false);
      assert.equal(r.result.commit, null);
      assert.match(r.result.reason, reason);
      assert.equal(head(), before, 'nothing committed');
      return r.result;
    };
    // Not a repo, nothing staged, and the flag pairs.
    const plain = path.join(W, 'plain');
    fs.mkdirSync(plain);
    assert.deepEqual(await refused({}, /^not a git repo$/, plain), { committed: false, commit: null, reason: 'not a git repo' });
    assert.deepEqual(await refused({}, /nothing staged/), { committed: false, commit: null, reason: 'nothing staged — `git add` your atomic change first' });
    write(R, { 'b.txt': 'b\n' });
    git(R, 'add', '-A');
    await refused({ reason: 'why' }, /--reason is only for --manual/);
    // --manual is a person's act: quiet refuses it before anything else.
    await refused({ manual: true, reason: 'why' }, /--manual is a person's act/);
    // The message checks still run.
    await refused({ task: 'EP-x-S01' }, /invalid --task "EP-x-S01"/);
    await refused({ message: 'add b.' }, /subject must not end with a period/);
    await refused({ type: 'nope' }, /invalid commit type "nope"/);
    await refused({ autopilotRun: 'not a run id' }, /autopilotRun must be a run id/);
    // The reason is the runner record's text: its first line, no control characters, at most 200 characters.
    const long = await refused({ type: 'x'.repeat(300) }, /^invalid commit type "x+…$/);
    assert.equal(long.reason.length, 200);
    assert.equal((await refused({ type: 'bad\nsecond line' }, /^invalid commit type "bad$/)).reason, 'invalid commit type "bad');
    assert.equal((await refused({ type: 'a\u001b[31mb\u0007c' }, /invalid commit type/)).reason.slice(0, 26), 'invalid commit type "ab c"');
    // The runner always names its task: quiet refuses a commit that would fail spec-link, but not an exempt type.
    await refused({ task: undefined }, /^no Task trailer .* a quiet commit of this type names its task$/);
    await refused({ task: undefined, type: 'chore', dryRun: true }, /^dry run — not committed$/);
    // A dry run commits nothing, and says so.
    const dry = await refused({ dryRun: true }, /^dry run — not committed$/);
    assert.equal(dry.dryRun, true);
    assert.equal(dry.message, 'feat: add b\n\nTask: EP-x-S01-T01');
    // It commits: the commit id, and no reason.
    const did = await quiet({});
    assert.deepEqual(did.lines, []);
    assert.equal(did.exitCode, undefined);
    assert.equal(did.result.committed, true);
    assert.equal(did.result.commit, head());
    assert.equal(did.result.reason, null);
    assert.deepEqual(did.result.files, ['b.txt']);
    // The atomic guard still holds; `force` passes it, as on the CLI.
    write(R, { 'c1.txt': '1\n', 'c2.txt': '2\n', 'c3.txt': '3\n', 'c4.txt': '4\n' });
    git(R, 'add', '-A');
    assert.deepEqual(await refused({}, /^4 files staged \(atomic guard: ≤3\)\. Split the change, or pass --force\.$/),
      { committed: false, commit: null, reason: '4 files staged (atomic guard: ≤3). Split the change, or pass --force.' });
    // A hook that refuses the commit still refuses it, and its words are the reason (nothing of it is printed).
    write(R, { '.git/hooks/pre-commit': '#!/bin/sh\necho "hook says no" >&2\nexit 1\n' }, 0o755);
    const hooked = await refused({ force: true }, /^git commit failed — hook says no$/);
    assert.equal(hooked.dryRun, false);
    rmTree(path.join(R, '.git/hooks/pre-commit'), { within: R });
    const run = '20270102T000000Z-abcd';
    const forced = await quiet({ force: true, autopilotRun: run, body: 'the runner' });
    assert.equal(forced.result.committed, true, forced.result.reason);
    assert.deepEqual(forced.lines, []);
    assert.equal(forced.result.commit, head());
    assert.equal(git(R, 'log', '-1', '--format=%B'), `feat: add b\n\nthe runner\n\nTask: EP-x-S01-T01\nAutopilot-Run: ${run}\n`.trim());
  } finally { rm(W); }
});

test('S08 T12: runCommit without quiet answers and sets the exit code as before', async () => {
  const { runCommit } = await import('../commit.mjs');
  const { W, R } = codeRepo();
  try {
    const r = await silent(() => runCommit(R, { type: 'feat', message: 'x' }));
    assert.equal(r.result, undefined, 'a refusal answers nothing');
    assert.equal(r.exitCode, 1);
    assert.ok(r.lines.some((l) => /nothing staged/.test(l)));
    // Only `quiet: true` is quiet: any other value is the CLI's path.
    for (const quiet of [1, 'yes', {}]) {
      const loose = await silent(() => runCommit(R, { type: 'feat', message: 'x', quiet }));
      assert.equal(loose.result, undefined, String(quiet));
      assert.equal(loose.exitCode, 1);
      assert.ok(loose.lines.some((l) => /nothing staged/.test(l)));
    }
    // A failed `git commit` (a hook refuses it) answers what would have been committed, with exit code 1.
    write(R, { 'b.txt': 'b\n', '.git/hooks/pre-commit': '#!/bin/sh\necho "hook says no" >&2\nexit 1\n' }, 0o755);
    git(R, 'add', 'b.txt');
    const head = git(R, 'rev-parse', 'HEAD');
    const hooked = await silent(() => runCommit(R, { type: 'feat', message: 'add b', task: 'EP-x-S01-T01' }));
    assert.equal(hooked.error, undefined);
    assert.equal(hooked.exitCode, 1);
    assert.deepEqual(hooked.result, { message: 'feat: add b\n\nTask: EP-x-S01-T01', task: 'EP-x-S01-T01', files: ['b.txt'],
      contractChange: false, manual: false, reason: null, committed: false, dryRun: false });
    assert.ok(hooked.lines.some((l) => /git commit failed — hook says no/.test(l)));
    assert.equal(git(R, 'rev-parse', 'HEAD'), head);
  } finally { rm(W); }
});

test('S08 T12: buildStart, buildStep and buildTrust quiet print nothing and set no exit code; a refusal still throws', async () => {
  const { buildStart, buildStep, buildTrust } = await import('../build.mjs');
  const { W, P, lane, feature } = workspace();
  try {
    const quiet = async (fn, o) => {
      const r = await silent(() => fn(P, { story: 'EP-l-S01', repo: 'api', today: '2027-01-02', quiet: true, ...o }));
      assert.deepEqual(r.lines, [], 'nothing printed');
      assert.equal(r.exitCode, undefined, 'no exit code');
      return r;
    };
    const same = async (fn, o, why) => {
      const before = readPlainFile(lane);
      const r = await quiet(fn, o);
      assert.ok(r.error, 'it refuses');
      assert.match(r.error.message, why);
      assert.equal(readPlainFile(lane), before, 'nothing written');
    };
    await same(buildStart, { repo: 'web' }, /does not declare web/);
    await same(buildStep, { step: 'spec', to: 'in_progress' }, /no Build lane|not started|no lane/i);
    const started = await quiet(buildStart, {});
    assert.equal(started.result.changed, true);
    assert.equal((await quiet(buildStart, {})).result.changed, false);
    // pin: false leaves Spec Kit's folder alone, and answers no specKit.
    const moved = await quiet(buildStep, { step: 'spec', to: 'in_progress', via: 'agent', pin: false });
    assert.equal(moved.result.changed, true);
    assert.ok(!('specKit' in moved.result));
    assert.deepEqual(readJson(feature), { feature_directory: 'specs/other' });
    // The guards hold: --via auto needs a run, and the run must be one of this step.
    await same(buildStep, { step: 'spec', to: 'done', via: 'auto' }, /--via auto needs --run/);
    await same(buildStep, { step: 'spec', to: 'done', via: 'auto', run: 'deadbeef' }, /no trust run deadbeef/);
    const trustDir = path.join(path.dirname(path.dirname(lane)), 'trust-log');
    const trustLog = () => (fs.existsSync(trustDir) ? fs.readdirSync(trustDir).sort().map((n) => [n, readPlainFile(path.join(trustDir, n))]) : []);
    await same(buildTrust, { step: 'spec' }, /--verdict is required/);
    assert.deepEqual(trustLog(), [], 'a refusal writes no trust run');
    const trust = await quiet(buildTrust, { step: 'spec', verdict: 'approved-unchanged', ranBy: 'machine' });
    assert.match(trust.result.uid, /^[0-9a-f]{8}$/);
    // The run is written, as the machine's.
    const written = trustLog();
    assert.equal(written.length, 1);
    assert.ok(written[0][0].includes(trust.result.uid), written[0][0]);
    const runRec = JSON.parse(written[0][1]);
    assert.deepEqual([runRec.uid, runRec.ranBy, runRec.verdict, runRec.step, runRec.story, runRec.repo], [trust.result.uid, 'machine', 'approved-unchanged', 'spec', 'EP-l-S01', 'api']);
    // A quiet refusal after it changes nothing there.
    await same(buildTrust, { step: 'spec', verdict: 'nope', ranBy: 'machine' }, /verdict/);
    await same(buildTrust, { step: 'spec' }, /--verdict is required/);
    assert.deepEqual(trustLog(), written);
    // The dial is not auto here, so an auto close is refused, quiet or not.
    await same(buildStep, { step: 'spec', to: 'done', via: 'auto', run: trust.result.uid }, /not advancing on its own/);
    const done = await quiet(buildStep, { step: 'spec', to: 'done', via: 'agent', run: trust.result.uid, pin: false });
    assert.equal(done.error, undefined, done.error?.message);
    assert.equal(done.result.status, 'done');
    const rec = readJson(lane).repos.api.steps.find((x) => x.id === 'spec');
    assert.equal(rec.closed.run, trust.result.uid);
    assert.equal(rec.closed.via, 'agent');
    assert.equal((await quiet(buildStep, { step: 'spec', to: 'done', via: 'agent', run: trust.result.uid })).result.changed, false);
    // Quiet alone still pins (pin is its own choice), silently.
    const tasks = await quiet(buildStep, { step: 'tasks', to: 'in_progress', via: 'agent' });
    assert.deepEqual(tasks.result.specKit, { file: 'api/.specify/feature.json', featureDirectory: 'specs/EP-l-S01', changed: true });
  } finally { rm(W); }
});

test('S08 T12: buildStep without quiet prints as before, and pin: false still skips the pin', async () => {
  const { buildStart, buildStep } = await import('../build.mjs');
  const { W, P, feature } = workspace();
  try {
    const o = { story: 'EP-l-S01', repo: 'api', today: '2027-01-02' };
    await silent(() => buildStart(P, o));
    const loud = await silent(() => buildStep(P, { ...o, step: 'spec', to: 'in_progress', pin: false }));
    assert.equal(loud.error, undefined);
    assert.deepEqual(loud.lines, ['  ✓ EP-l-S01 / api: spec is in_progress', '  → commit with `yad checkpoint --push`']);
    assert.deepEqual(readJson(feature), { feature_directory: 'specs/other' });
    const refused = await silent(() => buildStep(P, { ...o, step: 'spec', to: 'done', via: 'auto' }));
    assert.match(refused.error.message, /--via auto needs --run/);
    assert.deepEqual(refused.lines, []);
    assert.equal(refused.exitCode, undefined, 'a refusal is a throw, as before: the CLI sets the exit code');
  } finally { rm(W); }
});

// R36: the runner's goal is the approval, so `dial: false` skips the open-pr dial, and only the dial.
test('S08 T12: autoOpenCheck with dial: false skips only the open-pr dial; the kill switch and every other check hold', async () => {
  const { buildStart, autoOpenCheck } = await import('../build.mjs');
  const { W, P, dir, lane } = workspace();
  try {
    await buildStart(P, { story: 'EP-l-S01', repo: 'api', today: '2027-01-02', quiet: true });
    const uid = 'a1b2c3d4';
    const bs = readJson(lane);
    const setLane = (extra = {}) => write(P, { [path.relative(P, lane)]: JSON.stringify({ ...bs, repos: { ...bs.repos, api: { ...bs.repos.api,
      steps: [...bs.repos.api.steps.filter((x) => x.id !== 'checks'), { id: 'checks', status: 'done', closed: { run: uid, task: 'T01', via: 'agent' } }], ...extra } } }) });
    const trustRun = (signals) => write(dir, { [`.sdlc/trust-log/EP-l-S01-api-checks-${uid}.json`]: JSON.stringify({ uid, story: 'EP-l-S01', repo: 'api', step: 'checks', task: 'T01', verdict: 'approved-unchanged', ranBy: 'machine', signals }) });
    const automation = (text) => write(P, { '.sdlc/automation.json': text });
    setLane();
    trustRun({ checks: 'pass' });
    const ask = (o) => () => autoOpenCheck(P, { story: 'EP-l-S01', task: 'T01', repo: 'api', ...o });
    const refusal = (fn) => { try { fn(); } catch (e) { return [e.message, e.hint]; } assert.fail('it did not refuse'); };
    const HUMAN = ['the open-pr dial is human, so a person approves opening this PR/MR', 'ask the person to approve it, then run `yad open-pr` without --via auto; `yad dial open-pr --to auto` is the standing approval'];
    const KILLED = ['the open-pr dial is auto, but the kill switch (or an unreadable .sdlc/automation.json) holds it at human', '`yad unkill` once the reason is gone, or ask a person to open it'];

    // (d) With no dial option (or anything but false), today's refusals, word for word.
    assert.deepEqual(refusal(ask({})), HUMAN);
    for (const dial of [0, 'false', null, true]) assert.deepEqual(refusal(ask({ dial })), HUMAN, String(dial));
    // (a) The dial is human, and dial: false passes when the rest pass.
    assert.deepEqual(ask({ dial: false })(), { file: lane, run: uid, runs: { T01: uid } });

    // (b) Every other check stands.
    assert.throws(ask({ dial: false, repo: 'web' }), /EP-l-S01 does not declare web/);
    assert.throws(ask({ dial: false, task: 'T02' }), /checks has not closed for T02/);
    trustRun({});
    assert.throws(ask({ dial: false }), /did not record checks=pass/);
    trustRun({ checks: 'fail' });
    assert.throws(ask({ dial: false }), /did not record checks=pass/);
    trustRun({ checks: 'pass' });
    const lanePassed = readPlainFile(lane);
    write(P, { [path.relative(P, lane)]: JSON.stringify({ ...bs, repos: { ...bs.repos, api: { ...bs.repos.api, steps: bs.repos.api.steps.filter((x) => x.id !== 'checks') } } }) });
    assert.throws(ask({ dial: false }), /checks is not closed/);
    setLane({ opened: [{ task: 'T01', pr: 5, via: 'auto', run: uid }] });
    assert.throws(ask({ dial: false }), /EP-l-S01-T01's PR\/MR was already opened by the dial: #5/);
    write(P, { [path.relative(P, lane)]: lanePassed });
    write(dir, { '.sdlc/build-log/EP-l-S01-T01-api.json': JSON.stringify({ story: 'EP-l-S01', task: 'T01', repo: 'api', pr: 5 }) });
    assert.throws(ask({ dial: false }), /EP-l-S01-T01 has already shipped in api/);
    rmTree(path.join(dir, '.sdlc/build-log'), { within: dir });
    assert.equal(ask({ dial: false })().run, uid);

    // (c) The kill switch still refuses, and so does an automation.json that cannot be read.
    automation(JSON.stringify({ kill: { on: true, reason: 'x', by: 'alice', date: '2027-01-02' }, steps: {} }));
    assert.deepEqual(refusal(ask({ dial: false })), ['the kill switch is on, so it holds opening this PR/MR at human', '`yad unkill` once the reason is gone, or ask a person to open it']);
    assert.deepEqual(refusal(ask({})), HUMAN, 'without dial: false, today\'s refusal');
    automation(JSON.stringify({ kill: { on: true, reason: 'x', by: 'alice', date: '2027-01-02' }, steps: {}, actions: { 'open-pr': 'auto' } }));
    assert.deepEqual(refusal(ask({})), KILLED);
    automation('{ not json');
    assert.deepEqual(refusal(ask({ dial: false })), ['.sdlc/automation.json does not parse, so it is read as the kill switch on, which holds opening this PR/MR at human', '`yad unkill` once the reason is gone, or ask a person to open it']);
    assert.deepEqual(refusal(ask({})), HUMAN);
    // The switch off again, with the dial auto: both paths pass.
    automation(JSON.stringify({ steps: {}, actions: { 'open-pr': 'auto' } }));
    assert.equal(ask({})().run, uid);
    assert.equal(ask({ dial: false })().run, uid);
  } finally { rm(W); }
});
