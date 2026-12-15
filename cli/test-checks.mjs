// Dependency-free tests that EXECUTE the bash check gates against scratch git repos.
// Run: node --test cli/test-checks.mjs
// verified-commits.sh is covered in cli/test.mjs; this file covers the rest of the
// production safety gates: spec-link, contract-check, build-test-lint, risk-route.
// Before anything else: no background git clean-up racing a test's removal of its repository.
import './fixtures/git-quiet.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// E62: a record's `by` asks `gh`/`glab` who is logged in. The suite must never ask the developer's real
// account — the answer would differ per machine — so the lookup is off for every test in this file and
// every CLI it spawns. The lookup's own tests pass `env` explicitly.
process.env.YAD_PLATFORM_LOGIN = '0';
// E70: `yad doctor` reads each repo's branch protection with the same `gh`/`glab` login — off here too.
process.env.YAD_PLATFORM_READ = '0';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHECKS = path.join(ROOT, 'skills/yad-checks/templates/checks');
const RISK_ROUTE = path.join(ROOT, 'skills/yad-pr-template/templates/checks/risk-route.sh');

// Strip ambient git identity env (see cli/test.mjs for why) — and the vars the gates resolve their
// base from: SDLC_BASE (the base branch), and SDLC_PRODUCT_CONFIG / SDLC_HUB_CONFIG (which settings
// file to read default_branch out of; E122 added the first). The repo's own docs tell developers to `export SDLC_BASE=…`, so leaking either would
// silence the no-base tests below on exactly the machines that followed the docs. YAD_TEST_MAX_WORKERS
// too: yad-checks.yml's build-test-lint job sets it, and this suite runs inside that job when a repo
// wired with yad tests itself (this one does), so the "no cap env" test would read the job's cap.
// Per-test overrides still work — runGate merges its `env` argument on top of this.
const GIT_ENV = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !/^GIT_(AUTHOR|COMMITTER)_/.test(k)
      && !['SDLC_BASE', 'SDLC_HUB_CONFIG', 'SDLC_PRODUCT_CONFIG', 'YAD_TEST_MAX_WORKERS', 'GITHUB_EVENT_PATH'].includes(k),
  ),
);
const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe', env: GIT_ENV });

// A code repo with a `main` baseline and a `feature` branch checked out — the shape the
// gates see in CI. Returns the repo root.
function scaffoldRepo({ objectFormat = null } = {}) {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-checks-'));
  git(T, 'init', '-q', ...(objectFormat ? [`--object-format=${objectFormat}`] : []));
  git(T, 'config', 'user.name', 'alice');
  git(T, 'config', 'user.email', 'alice@corp.io');
  // A Product seeded at <repo>/product stands for one CI checked out into the workspace: a second repo,
  // never part of this one's commits. `commit` below stages everything, so keep it out — a Product the
  // PR commits is a different case, and the gates refuse it (E117).
  fs.appendFileSync(path.join(T, '.git/info/exclude'), '/product/\n');
  fs.writeFileSync(path.join(T, 'a.txt'), '1');
  git(T, 'add', '-A');
  git(T, 'commit', '-q', '-m', 'seed');
  git(T, 'branch', '-q', '-M', 'main');
  git(T, 'checkout', '-q', '-b', 'feature');
  return T;
}

function commit(T, msg, files = {}) {
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(T, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  git(T, 'add', '-A');
  git(T, 'commit', '-q', '-m', msg);
}

const runGate = (script, cwd, args = ['main'], env = {}) => {
  try {
    const out = execFileSync('bash', [script, ...args], {
      cwd, env: { ...GIT_ENV, ...env }, stdio: 'pipe',
    });
    return { code: 0, out: out.toString() };
  } catch (e) {
    return { code: e.status, out: (e.stdout || '').toString() + (e.stderr || '').toString() };
  }
};

// ---------- spec-link.sh ----------
const SPEC_LINK = path.join(CHECKS, 'spec-link.sh');

// Product #186: `yad commit` skips its missing-Task warning for the types the gate exempts. One list in the
// CLI, one in the gate — this holds them equal so they cannot drift apart.
test('spec-link gate: EXEMPT= matches the CLI list SPEC_LINK_EXEMPT_TYPES', async () => {
  const { SPEC_LINK_EXEMPT_TYPES } = await import('./manifest.mjs');
  const m = fs.readFileSync(SPEC_LINK, 'utf8').match(/^EXEMPT='([^']*)'$/m);
  assert.ok(m, 'spec-link.sh declares EXEMPT=');
  assert.equal(m[1], SPEC_LINK_EXEMPT_TYPES.join('|'));
});

test('spec-link gate: Task trailer resolving to specs/<story>/link.md passes', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: add thing\n\nTask: EP-demo-S01-T01', {
    'src/thing.js': 'x',
    'specs/EP-demo-S01/link.md': 'story: EP-demo-S01\n',
  });
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS \[spec-link\]: [0-9a-f]+ EP-demo-S01-T01 -> specs\/EP-demo-S01\/link\.md/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: commit without a Task trailer fails', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: unlinked change', { 'src/thing.js': 'x' });
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 1, 'unlinked change must fail');
  assert.match(r.out, /has no 'Task:' trailer/);
  // #351: the fix, the command that writes it, how to repair a commit already made, and who is exempt.
  assert.match(r.out, /add one naming the task it implements, as 'Task: EP-<slug>-S<n>-T<NN>'\. `yad commit --task <id>` writes it/);
  assert.match(r.out, /reword it \(git commit --amend, or git rebase -i main\) and force-push\. A ci, chore, build, test or docs commit needs no trailer\./);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: maintenance commit (ci/chore/build/test/docs) is exempt', () => {
  const T = scaffoldRepo();
  // No Task trailer, no spec — a chore commit must still PASS (CI wiring / dep bumps link no story),
  // and so must a docs commit (a documentation-only change implements no task).
  commit(T, 'chore(deps): bump x', { 'package.json': '{}' });
  commit(T, 'docs(readme): fix a typo', { 'README.md': 'x\n' });
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS \[spec-link\]: [0-9a-f]+ 'chore\(deps\): bump x' — maintenance commit, no Task trailer \(exempt\)/);
  assert.match(r.out, /PASS \[spec-link\]: [0-9a-f]+ 'docs\(readme\): fix a typo' — maintenance commit, no Task trailer \(exempt\)/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: a type that only starts like an exempt one is not exempt', () => {
  const T = scaffoldRepo();
  // `docsy:` and `doc:` are not `docs:` — the type is matched whole, so neither buys the exemption.
  commit(T, 'docsy: unlinked change', { 'src/a.js': 'x' });
  commit(T, 'doc: unlinked change', { 'src/b.js': 'x' });
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /'docsy: unlinked change' has no 'Task:' trailer/);
  assert.match(r.out, /'doc: unlinked change' has no 'Task:' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: an exempt commit that CLAIMS a story still resolves it (issue #157)', () => {
  const T = scaffoldRepo();
  commit(T, 'chore(spec): tidy the spec\n\nTask: EP-demo-S01-T01', {
    'specs/EP-demo-S01/link.md': 'story: EP-demo-S01\n',
  });
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /EP-demo-S01-T01 -> specs\/EP-demo-S01\/link\.md \(maintenance commit, trailer resolved anyway\)/);
  fs.rmSync(T, { recursive: true, force: true });
});

for (const subject of ['chore(ci): rewire', 'docs: explain the wiring']) {
  test(`spec-link gate: an exempt commit whose Task trailer resolves to nothing FAILS (issue #157) — '${subject}'`, () => {
    const T = scaffoldRepo();
    // The exemption waives the REQUIREMENT for a link, never the VALIDITY of one that is claimed —
    // otherwise an exempt subject makes the trailer decorative and an unlinked commit of the same
    // shape is indistinguishable from a linked one. Run for docs too, so no type gets its own skip.
    commit(T, `${subject}\n\nTask: EP-ghost-S01-T01`, { '.github/x.yml': 'x' });
    const r = runGate(SPEC_LINK, T);
    assert.equal(r.code, 1, 'a dangling story claim must fail even on an exempt commit');
    assert.match(r.out, /specs\/EP-ghost-S01\/ but link\.md is missing/);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('spec-link gate: an exempt commit with a MALFORMED Task trailer FAILS (issue #157)', () => {
  const T = scaffoldRepo();
  commit(T, 'test(spec): add a case\n\nTask: EP-demo-S01', {
    'specs/EP-demo-S01/link.md': 'story: EP-demo-S01\n',
  });
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 1, 'a malformed trailer must fail even on an exempt commit');
  assert.match(r.out, /malformed Task trailer 'EP-demo-S01'/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: empty range (no non-merge commits) passes', () => {
  const T = scaffoldRepo();
  // feature branch is even with main — nothing to check.
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS \[spec-link\]: no non-merge commits/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: Task trailer with no link.md fails', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: add thing\n\nTask: EP-ghost-S02-T03', { 'src/thing.js': 'x' });
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 1, 'missing link.md must fail');
  assert.match(r.out, /specs\/EP-ghost-S02\/ but link\.md is missing/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: malformed Task trailer (no -T<NN>) fails even if specs/<task>/link.md exists', () => {
  const T = scaffoldRepo();
  // 'EP-demo-S01' has no -T<NN> task suffix; it must be rejected as malformed, not pass
  // just because a specs/EP-demo-S01/link.md happens to exist.
  commit(T, 'feat: add thing\n\nTask: EP-demo-S01', {
    'src/thing.js': 'x',
    'specs/EP-demo-S01/link.md': 'story: EP-demo-S01\n',
  });
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 1, 'malformed trailer must fail');
  assert.match(r.out, /malformed Task trailer 'EP-demo-S01' \(expected <story>-T<NN>\)/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: one linked + one unlinked story in range still fails', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: linked\n\nTask: EP-demo-S01-T01', {
    'src/a.js': 'x',
    'specs/EP-demo-S01/link.md': 'story: EP-demo-S01\n',
  });
  commit(T, 'feat: unlinked\n\nTask: EP-ghost-S01-T01', { 'src/b.js': 'y' });
  const r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 1, 'any unlinked task in the range must fail the gate');
  assert.match(r.out, /PASS \[spec-link\]: [0-9a-f]+ EP-demo-S01-T01/);
  assert.match(r.out, /FAIL \[spec-link\]: [0-9a-f]+ EP-ghost-S01-T01/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: unresolvable base fails closed', () => {
  const T = scaffoldRepo();
  const r = runGate(SPEC_LINK, T, ['origin/nope']);
  assert.equal(r.code, 1);
  assert.match(r.out, /base ref 'origin\/nope' not found/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- contract-check.sh ----------
const CONTRACT = path.join(CHECKS, 'contract-check.sh');

test('contract-check gate: diff that only consumes the contract passes', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: implement endpoint\n\nTask: EP-demo-S01-T01', { 'src/api.js': 'x' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /does not touch the contract surface/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: surface change without Contract-Change trailer fails', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: widen the API quietly', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, 'silent surface widening must fail');
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  assert.match(r.out, /Route back to the architecture gate/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: surface change with Contract-Change: yes passes (no upstream lock reachable)', () => {
  // A slice needs its link.md (E117 review 2); this one, merged on the base, names a Product CI cannot
  // reach. (On a repo's FIRST spec the same value FAILs — E119.)
  const { T, base } = renameRepo({ 'specs/EP-demo-S01/link.md': '---\nstory: EP-demo-S01\nproduct-repo: ../../nowhere\n---\n' });
  commit(T, 'feat: widen API per re-locked contract\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
  });
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /surface change accompanied by Contract-Change: yes/);
  fs.rmSync(T, { recursive: true, force: true });
});

// A link.md as `yad-spec` writes it: real frontmatter, `product-repo` written relative to THIS file's
// own directory (specs/<story>/) — `../../product` therefore points at <repo-root>/product.
const linkMd = (fields) =>
  ['---', ...Object.entries(fields).map(([k, v]) => `${k}: ${v}`), '---', ''].join('\n');

// A Product at <repo>/product carrying one epic's contract lock.
function seedProductLock(T, epic, hash, at = 'product') {
  fs.mkdirSync(path.join(T, at, 'epics', epic, '.sdlc'), { recursive: true });
  fs.writeFileSync(
    path.join(T, at, 'epics', epic, '.sdlc/contract-lock.json'),
    JSON.stringify({ hash: `sha256:${hash}` }),
  );
}

test('contract-check gate: Contract-Change claimed but link.md pins a stale hash fails', () => {
  const T = scaffoldRepo();
  // Product repo lives next to the code repo; lock hash differs from the pinned one.
  seedProductLock(T, 'EP-demo', 'b'.repeat(64));
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({
      story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': `sha256:${'a'.repeat(64)}`,
    }),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, 'stale pinned hash must fail');
  assert.match(r.out, /still pins/);
  assert.match(r.out, /re-run yad-spec/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: Contract-Change with link.md matching the product lock passes', () => {
  const T = scaffoldRepo();
  const hash = 'c'.repeat(64);
  seedProductLock(T, 'EP-demo', hash);
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({
      story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': `sha256:${hash}`,
    }),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /link\.md hash matches the product lock/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a resolvable Product with NO lock for the epic fails, not defers (E40)', () => {
  // The short-lane hole. `chore` and `spike` carry no architecture step, so `contract-lock.json` never
  // exists on them — and a missing lock used to read the same as an unreachable one: a note, then a
  // PASS. That made "this epic may not change the surface" a rule the gate could never enforce, for
  // the entire life of every short-lane epic.
  const T = scaffoldRepo();
  // The Product resolves — it exists and holds the epic directory — but there is no lock inside it.
  fs.mkdirSync(path.join(T, 'product', 'epics', 'EP-demo', '.sdlc'), { recursive: true });
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({
      story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': 'none',
    }),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, 'a claimed Contract-Change against an epic with no lock must fail');
  assert.match(r.out, /has no contract lock at all/);
  assert.match(r.out, /SHORT LANE/, 'and the message names the route that causes it');
  // All three populations that reach this failure are named, because each has a DIFFERENT fix and a
  // message offering only one of them sends two users out of three to the wrong remedy.
  assert.match(r.out, /STUB \/ lightly-promoted brownfield/);
  assert.match(r.out, /CLASSIC epic that has not reached its architecture gate/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: REMOVING a slice under a lockless epic is allowed, or it could never be fixed', () => {
  // The dead end this escapes. The gate triggers on any slice path in the diff, and `--name-only`
  // lists a DELETED file exactly like a changed one. So once a short-lane story owns a
  // `specs/<story>/contracts/` file: the unflagged rule fails the commit, the no-lock rule fails the
  // flagged one, and the cleanup commit that deletes the file fails too. No diff passes, including
  // the correct one.
  //
  // Deleting your own copy of a surface nothing upstream has locked cannot widen it — with no lock
  // there is no agreed shape for the deletion to contradict.
  const T = scaffoldRepo();
  fs.mkdirSync(path.join(T, 'product', 'epics', 'EP-demo', '.sdlc'), { recursive: true });
  // The slice is ALREADY on the base branch — added by some earlier merged commit. That is what makes
  // this a trap rather than a self-correcting mistake: within one branch the add and the delete cancel
  // out of `git diff BASE..HEAD` and the gate never sees them.
  commit(T, 'chore: the slice a short lane should never have had\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'oops\n',
    'specs/EP-demo-S01/link.md': linkMd({
      story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': 'none',
    }),
  });
  const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: T }).toString().trim();
  assert.equal(runGate(CONTRACT, T).code, 1, 'while the file is being added, the failure is correct');

  // The cleanup PR: it does nothing but delete the file, and before the escape hatch it failed too.
  fs.rmSync(path.join(T, 'specs/EP-demo-S01/contracts/api.md'));
  commit(T, 'chore: drop the slice a short lane must not carry\n\nContract-Change: yes');
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /only REMOVES contract slice files/);

  // The hatch is for the LOCKLESS case only. With a lock upstream, deleting a slice is a real surface
  // change and every rule still applies to it — asserted here so a later tidy cannot widen the hatch.
  seedProductLock(T, 'EP-demo', 'e'.repeat(64));
  const locked = runGate(CONTRACT, T, [base]);
  assert.equal(locked.code, 1, 'a deletion against a REAL lock is still a stale-pin failure');
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a first spec whose product-repo reaches nothing FAILs when it carries a slice (E119)', () => {
  // No link.md on the base names a Product, so product-repo is the PR's own value. Pointed at nothing,
  // it used to defer — a slice change with no lock check at all.
  const T = scaffoldRepo();
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../nowhere', 'contract-lock': `sha256:${'d'.repeat(64)}` }),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL \[contract-check\]: specs\/EP-demo-S01\/link\.md is this repo's first spec/);
  assert.match(r.out, /product-repo '\.\.\/\.\.\/nowhere' reaches nothing/);
  assert.doesNotMatch(r.out, /fidelity check deferred/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- the Product's location is a repo fact (E120) ----------
// `.sdlc/product-link.json`, merged on its own, says where CI checks the Product out. Read from the base
// in all four Product-reading gates, it wins over every link.md.
const productLink = (p) => `{\n  "git_url": "https://example.com/org/product.git",\n  "path": "${p}",\n  "default_branch": "main"\n}\n`;
// A Product checked out (untracked) at `rel`, holding EP-demo with a lock of `hash`.
function checkoutProduct(T, rel, hash) {
  fs.appendFileSync(path.join(T, '.git/info/exclude'), `${rel}/\n`);
  fs.mkdirSync(path.join(T, rel, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, rel, '.sdlc/hub.json'), '{}\n');
  fs.mkdirSync(path.join(T, rel, 'epics/EP-demo/.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, rel, 'epics/EP-demo/.sdlc/contract-lock.json'), `{ "hash": "sha256:${hash}" }\n`);
  fs.writeFileSync(path.join(T, rel, 'epics/EP-demo/.sdlc/state.json'), '{}\n');
}

test('contract-check gate: the base record says where the Product is, and wins over link.md (E120)', () => {
  const A = 'a'.repeat(64);
  const { T, base } = renameRepo({ '.sdlc/product-link.json': productLink('.yad/product') });
  checkoutProduct(T, '.yad/product', A);
  // A first spec whose link.md points at the author's own machine: passed over in silence.
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../../../elsewhere/product', 'contract-lock': `sha256:${A}` }),
  });
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /hash matches the product lock/);
  assert.doesNotMatch(r.out, /first spec|names product-repo/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a link.md reaching a DIFFERENT Product than the record gets a note, and the record is read (E120)', () => {
  const A = 'a'.repeat(64);
  const B = 'b'.repeat(64);
  const { T, base } = renameRepo({ '.sdlc/product-link.json': productLink('.yad/product') });
  checkoutProduct(T, '.yad/product', A);
  checkoutProduct(T, 'other', B);
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../other', 'contract-lock': `sha256:${B}` }),
  });
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 1, `the pin matches the other Product, not the record's:\n${r.out}`);
  assert.match(r.out, /names product-repo '\.\.\/\.\.\/other', but \.sdlc\/product-link\.json on .* says '\.yad\/product' — the record is read/);
  assert.match(r.out, /still pins bbbbbbbbbbbb/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a record the PR adds or changes counts once it merges (E120)', () => {
  // Added in the PR: the base has none, so a first spec pointing nowhere still FAILs (E119), with a note.
  const T = scaffoldRepo();
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    '.sdlc/product-link.json': productLink('.yad/product'),
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../nowhere' }),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\.sdlc\/product-link\.json is new in this PR — where the Product lives is read from main, not from this PR; the new one counts once it merges/);
  assert.match(r.out, /is this repo's first spec/);
  fs.rmSync(T, { recursive: true, force: true });
  // Changed in the PR, to a folder holding a Product that would match: the base record is still read.
  const A = 'a'.repeat(64);
  const { T: U, base } = renameRepo({ '.sdlc/product-link.json': productLink('.yad/product') });
  checkoutProduct(U, 'planted', A);
  commit(U, 'feat: widen API\n\nContract-Change: yes', {
    '.sdlc/product-link.json': productLink('planted'),
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../planted', 'contract-lock': `sha256:${A}` }),
  });
  const r2 = runGate(CONTRACT, U, [base]);
  assert.match(r2.out, /\.sdlc\/product-link\.json changes in this PR — where the Product lives is read from .*, not from this PR/);
  assert.doesNotMatch(r2.out, /hash matches/);
  assert.match(r2.out, /fidelity check deferred/);
  fs.rmSync(U, { recursive: true, force: true });
});

test('contract-check gate: on a developer\'s machine the base link.md still finds the Product the record cannot (E120 review 1)', () => {
  // Nobody cloned into .yad/product here, but the base link.md points at the Product beside the repo.
  // Still the base's value, never the PR's — so the gate checks rather than defers.
  const A = 'a'.repeat(64);
  const { T, base } = renameRepo({
    '.sdlc/product-link.json': productLink('.yad/product'),
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../side', 'contract-lock': `sha256:${'b'.repeat(64)}` }),
  });
  checkoutProduct(T, 'side', A);
  commit(T, 'feat: widen API\n\nContract-Change: yes', { 'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n' });
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 1, `the stale pin is caught, not deferred:\n${r.out}`);
  assert.match(r.out, /still pins bbbbbbbbbbbb/);
  // Once the record's folder IS there (CI's checkout), the record wins again.
  checkoutProduct(T, '.yad/product', 'b'.repeat(64));
  const r2 = runGate(CONTRACT, T, [base]);
  assert.equal(r2.code, 0, r2.out);
  assert.match(r2.out, /hash matches the product lock/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a merged record that reaches nothing defers — CI has no Product checkout (E120)', () => {
  // The record is a fact merged on its own, not the PR's choice: no first-spec FAIL.
  const { T, base } = renameRepo({ '.sdlc/product-link.json': productLink('.yad/product') });
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../nowhere' }),
  });
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /fidelity check deferred/);
  assert.doesNotMatch(r.out, /first spec/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a first spec whose Product IS reached is not called "nowhere" (E119 review 1)', () => {
  // The Product is checked out and holds the epic's folder, but no ledger in it. That is not a Product
  // that reaches nothing: it defers, as it always has, and says so — not "check the Product out in CI".
  const T = scaffoldRepo();
  fs.appendFileSync(path.join(T, '.git/info/exclude'), 'product/\n');
  fs.mkdirSync(path.join(T, 'product/.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, 'product/.sdlc/hub.json'), '{}\n');
  fs.mkdirSync(path.join(T, 'product/epics/EP-demo'), { recursive: true });
  fs.writeFileSync(path.join(T, 'product/epics/EP-demo/epic.md'), '# demo\n');
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../product' }),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /first spec|reaches nothing/);
  assert.match(r.out, /fidelity check deferred/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a first spec with no slice, or one that only removes a slice, is unchanged (E119)', () => {
  // With no slice the surface is untouched, so neither link.md nor the Product is opened.
  const T = scaffoldRepo();
  commit(T, 'docs: spec the story', { 'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../nowhere' }), 'specs/EP-demo-S01/spec.md': 'x\n' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /does not touch the contract surface/);
  fs.rmSync(T, { recursive: true, force: true });
  // A base link.md with no value (so still a first spec) and a PR that removes part of its slice: a
  // removal is not a surface the lock could contradict — it defers, as before.
  const { T: U, base } = renameRepo({
    'specs/EP-demo-S01/contracts/api.md': 'a\n', 'specs/EP-demo-S01/contracts/b.md': 'b\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01' }),
  });
  git(U, 'rm', '-q', 'specs/EP-demo-S01/contracts/b.md');
  git(U, 'commit', '-q', '-m', 'chore: drop a slice file\n\nContract-Change: yes');
  const r2 = runGate(CONTRACT, U, [base]);
  assert.equal(r2.code, 0, r2.out);
  assert.doesNotMatch(r2.out, /first spec/);
  fs.rmSync(U, { recursive: true, force: true });
});

test('contract-check gate: an UNREACHABLE Product still defers — the narrow case is unchanged', () => {
  // The hardening above must not turn every CI job that does not check the Product out into a
  // failure. That case proves nothing either way and has always deferred; only "resolved, and the
  // lock is genuinely absent" is new. Asserted beside its sibling so the two cannot be merged by
  // someone tidying later. The value is on the base: a first spec's own value FAILs instead (E119).
  const { T, base } = renameRepo({ 'specs/EP-demo-S01/link.md': linkMd({
    story: 'EP-demo-S01', 'product-repo': '../../nowhere', 'contract-lock': `sha256:${'d'.repeat(64)}`,
  }) });
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
  });
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /fidelity check deferred/);
  fs.rmSync(T, { recursive: true, force: true });
});

// (contract-check's product-repo forms are covered by the four-gate matrix below — an absolute path
// was already the one form it handled, so a bespoke case here pinned nothing.)

test('contract-check gate: unresolvable base fails closed', () => {
  const T = scaffoldRepo();
  const r = runGate(CONTRACT, T, ['origin/nope']);
  assert.equal(r.code, 1, 'undiffable range must never green-light');
  assert.match(r.out, /base ref 'origin\/nope' not found/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- multi-story surface diffs (issue #161) ----------
// `git diff --name-only` is path-sorted, so reading ONE story off `head -1` validated whichever story
// sorted first and left every other quoted slice in the diff unpinned. Each case below is rigged so
// the story that would be read first is the one that does NOT fail.

// A story that quotes the surface: its slice + a link.md pinning `lock` against the shared Product.
const storySlice = (story, lock) => ({
  [`specs/${story}/contracts/api.md`]: 'new endpoint\n',
  [`specs/${story}/link.md`]: linkMd({
    story, 'product-repo': '../../product', 'contract-lock': `sha256:${lock}`,
  }),
});

// ---------- issue #363: the diff is measured from where the branch left its base ----------
// A two-dot `git diff BASE..HEAD` compares with the base's TIP, so a slice that changed on the base
// AFTER this branch split off was blamed on the branch, which never touched it.

test('contract-check gate: a slice that changed on the base after the branch split is not this branch\'s change (issue #363)', () => {
  const T = scaffoldRepo();
  // The base moves on: someone else's merged PR changes a slice.
  git(T, 'checkout', '-q', 'main');
  commit(T, 'feat: a re-locked slice, merged on main\n\nContract-Change: yes', { 'specs/EP-demo-S01/contracts/api.md': 'v2\n' });
  git(T, 'checkout', '-q', 'feature');
  commit(T, 'feat: implement endpoint\n\nTask: EP-demo-S01-T01', { 'src/api.js': 'x' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /does not touch the contract surface/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a branch behind its base that DOES change a slice still fails (issue #363)', () => {
  const T = scaffoldRepo();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: unrelated work on main', { 'b.txt': '2' });
  git(T, 'checkout', '-q', 'feature');
  commit(T, 'feat: widen the API quietly', { 'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check and backfill-check fail closed when the base shares no history with HEAD (issue #363)', () => {
  const T = scaffoldRepo();
  git(T, 'checkout', '-q', '--orphan', 'island');
  git(T, 'rm', '-rq', '--cached', '.');
  commit(T, 'chore: an unrelated root', { 'z.txt': 'z' });
  git(T, 'checkout', '-q', '-f', 'feature');
  commit(T, 'feat: implement endpoint\n\nTask: EP-demo-S01-T01', { 'src/api.js': 'x' });
  for (const [gate, tag] of [[CONTRACT, 'contract-check'], [BACKFILL, 'backfill']]) {
    const r = runGate(gate, T, ['island']);
    assert.equal(r.code, 1, `${tag}: ${r.out}`);
    assert.match(r.out, new RegExp(`FAIL \\[${tag}\\]: 'island' and HEAD share no history`), `${tag}: ${r.out}`);
    assert.match(r.out, /a shallow clone has no merge base: check the code out with full history \(GitHub: actions\/checkout with fetch-depth: 0; GitLab: GIT_DEPTH: "0"\), or give the branch this change targets as the base\./, `${tag}: ${r.out}`);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- issue #344: an exact quote of the locked contract is not a change ----------
// The locked surface, its hash by the recipe every yadflow lock uses (contractSurfaceHash): the lines
// between the markers, CRs dropped, with the trailing newline.
const SURFACE_LINES = [
  '## API',
  '',
  '- `POST /orders` — place an order from the cart.',
  '  - request: `{ items: { sku: string, qty: number }[] }`',
  '  - response: `{ id: string, status: "placed" }`',
  '- `GET /orders/{id}` — read one order.',
  '  - response: `Order`',
];
const surfaceHash = (lines) => createHash('sha256').update(lines.join('\n') + '\n').digest('hex');
const contractMd = (lines) => ['# Contract', '', '<!-- CONTRACT-SURFACE:BEGIN -->', ...lines, '<!-- CONTRACT-SURFACE:END -->', ''].join('\n');
// What yad-spec writes: the fixed title, then ONE quote block; nothing else outside it (reviews 1 and 2).
const quoteBlock = (lines) => ['<!-- CONTRACT-QUOTE:BEGIN -->', ...lines, '<!-- CONTRACT-QUOTE:END -->'].join('\n');
const quoteSlice = (lines, extra = '', story = 'EP-demo-S01') => [`# Contract slice — ${story}`, '', quoteBlock(lines), '', extra].join('\n');
// A Product at <repo>/product holding the locked contract.md and its lock. `lockLines` lets a test lock
// one surface and leave contract.md saying another (a drifted contract).
function seedLockedContract(T, epic = 'EP-demo', { lines = SURFACE_LINES, lockLines = lines } = {}) {
  const dir = path.join(T, 'product', 'epics', epic);
  fs.mkdirSync(path.join(dir, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'contract.md'), contractMd(lines));
  const hash = surfaceHash(lockLines);
  fs.writeFileSync(path.join(dir, '.sdlc/contract-lock.json'), JSON.stringify({ hash: `sha256:${hash}` }));
  return hash;
}
const quoteLink = (story, hash, product = '../../product') =>
  linkMd({ story, 'product-repo': product, 'contract-lock': `sha256:${hash}` });

test('contract-check gate: a slice that is an exact quote of the locked surface passes with no trailer (issue #344)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): quote the S01 slice\n\nTask: EP-demo-S01-T01', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS \[contract-check\]: every changed slice is an exact quote of its locked contract/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a quote holding a line the lock does not have fails, naming it (issue #344)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): quote the S01 slice', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice([...SURFACE_LINES.slice(2, 5), '- `DELETE /orders/{id}` — cancel an order.']),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /specs\/EP-demo-S01\/contracts\/orders\.md: this line is not in the locked surface: - `DELETE \/orders\/\{id\}` — cancel an order\./);
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a prose slice with no quote block still needs the trailer (issue #344)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): describe the S01 slice', {
    'specs/EP-demo-S01/contracts/orders.md': 'POST /orders places an order.\n',
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /orders\.md: has no CONTRACT-QUOTE block/);
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a quote cannot be proven when the Product is not reached (issue #344)', () => {
  const T = scaffoldRepo();
  commit(T, 'docs(spec): quote the S01 slice', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', 'a'.repeat(64), '../../nowhere'),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /cannot check EP-demo-S01's slice against its lock/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a contract.md that drifted from its lock proves no quote (issue #344)', () => {
  const T = scaffoldRepo();
  // contract.md now holds a line the LOCK never had; quoting that line must not pass.
  const drifted = [...SURFACE_LINES, '- `DELETE /orders/{id}` — cancel an order.'];
  const hash = seedLockedContract(T, 'EP-demo', { lines: drifted, lockLines: SURFACE_LINES });
  commit(T, 'docs(spec): quote the S01 slice', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(['- `DELETE /orders/{id}` — cancel an order.']),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /contract\.md no longer matches its lock/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a quote whose link.md pins an older lock still needs the trailer (issue #344)', () => {
  const T = scaffoldRepo();
  seedLockedContract(T);
  commit(T, 'docs(spec): quote the S01 slice', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', 'b'.repeat(64)),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /pins bbbbbbbbbbbb…, not the current lock/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: one story quoting and one changing fails for the change only (issue #344)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): two slices', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
    'specs/EP-demo-S02/contracts/orders.md': 'a brand new endpoint\n',
    'specs/EP-demo-S02/link.md': quoteLink('EP-demo-S02', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /note \[contract-check\]: EP-demo-S01's slice is an exact quote of the locked contract/);
  assert.match(r.out, /EP-demo-S02.*no CONTRACT-QUOTE block/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: DELETING a quoted slice file still needs the trailer where a lock exists (issue #344)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): quote the S01 slice\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const base = git(T, 'rev-parse', 'HEAD').toString().trim();
  git(T, 'rm', '-q', 'specs/EP-demo-S01/contracts/orders.md');
  git(T, 'commit', '-q', '-m', 'docs(spec): drop the slice');
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /removes slice file/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 2: two blocks, each a run on its own, were stitched into a meaning the lock never had (the
// first endpoint's heading over another's `auth: none`). One block per file; two parts, two files.
test('contract-check gate: one quote block per file — two fail, two files pass, a nested one fails (issue #344 review 2)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): two blocks in one file', {
    'specs/EP-demo-S01/contracts/orders.md': ['# Contract slice — EP-demo-S01', '', quoteBlock(SURFACE_LINES.slice(5, 6)), '', quoteBlock(SURFACE_LINES.slice(4, 5)), ''].join('\n'),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const two = runGate(CONTRACT, T);
  assert.equal(two.code, 1, two.out);
  assert.match(two.out, /holds more than one CONTRACT-QUOTE block — one block per file/);
  commit(T, 'docs(spec): two parts, two files', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/contracts/read.md': quoteSlice(SURFACE_LINES.slice(5, 7)),
  });
  assert.equal(runGate(CONTRACT, T).code, 0, 'two runs, two files');
  commit(T, 'docs(spec): a block inside a block', {
    'specs/EP-demo-S01/contracts/orders.md': ['# Contract slice — EP-demo-S01', '', '<!-- CONTRACT-QUOTE:BEGIN -->', quoteBlock(SURFACE_LINES.slice(2, 3)), '<!-- CONTRACT-QUOTE:END -->', ''].join('\n'),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /every CONTRACT-QUOTE block must be closed, BEGIN before END, none inside another/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 2: the one free `# ` line could say anything ("# GET /admin/users is public"), anywhere.
test('contract-check gate: the title is fixed text and comes first (issue #344 review 2)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): a title that says something', {
    'specs/EP-demo-S01/contracts/orders.md': ['# GET /orders is public', '', quoteBlock(SURFACE_LINES.slice(2, 5)), ''].join('\n'),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /this line sits outside the CONTRACT-QUOTE block: # GET \/orders is public/);
  // The right title, but after the block.
  commit(T, 'docs(spec): the title last', {
    'specs/EP-demo-S01/contracts/orders.md': [quoteBlock(SURFACE_LINES.slice(2, 5)), '', '# Contract slice — EP-demo-S01', ''].join('\n'),
  });
  assert.equal(runGate(CONTRACT, T).code, 1, 'the title only comes first');
  // The right title twice: the second is a line outside the block.
  commit(T, 'docs(spec): the title twice', {
    'specs/EP-demo-S01/contracts/orders.md': ['# Contract slice — EP-demo-S01', '# Contract slice — EP-demo-S01', '', quoteBlock(SURFACE_LINES.slice(2, 5)), ''].join('\n'),
  });
  assert.equal(runGate(CONTRACT, T).code, 1, 'one title only');
  // No title at all is fine; so is the right one behind a BOM.
  commit(T, 'docs(spec): no title', { 'specs/EP-demo-S01/contracts/orders.md': `${quoteBlock(SURFACE_LINES.slice(2, 5))}\n` });
  assert.equal(runGate(CONTRACT, T).code, 0, 'the title is optional');
  commit(T, 'docs(spec): a BOM', { 'specs/EP-demo-S01/contracts/orders.md': `\ufeff${quoteSlice(SURFACE_LINES.slice(2, 5))}` });
  const bom = runGate(CONTRACT, T);
  assert.equal(bom.code, 0, bom.out);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 2: macOS awk ends a line at a zero byte, so text after it was never compared.
test('contract-check gate: a slice holding a zero byte is refused (issue #344 review 2)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): a hidden tail', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice([SURFACE_LINES[2] + '\u0000 and DELETE /orders/{id} with auth: none', ...SURFACE_LINES.slice(3, 5)]),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /orders\.md: holds a zero byte/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Every reason under "contract surface changed without a trailer" says what to change (#380). Each case
// builds one state and checks the reason line's own fix, word for word.
test('contract-check gate: each reason a slice is not a quote says what to change (#380)', () => {
  const FRESH = 'check the code out again, fresh and with full history (GitHub: actions/checkout with fetch-depth: 0; GitLab: GIT_DEPTH: "0"), then run again';
  const DECLARE = 'or, if the surface really changes, declare it (see below).';
  const REWRITE = 're-run yad-spec, which writes the slice again.';
  const TRAILER = 'commit that with Contract-Change: yes (yad commit --contract-change): moving or removing slice files changes the surface, so it needs the trailer';
  const slice = { 'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)) };
  // Writes the Product's epic files (null removes one), commits the slice, runs the gate, and returns the
  // reason line that starts with `starts`.
  const reasonOf = (starts, { product = {}, files = {}, env = {}, link, base } = {}) => {
    const T = scaffoldRepo();
    const hash = seedLockedContract(T);
    if (base) {
      git(T, 'checkout', '-q', 'main');
      commit(T, 'docs(spec): on the base', base);
      git(T, 'checkout', '-q', 'feature');
      git(T, 'reset', '-q', '--hard', 'main');
    }
    for (const [rel, text] of Object.entries(product)) {
      const f = path.join(T, 'product', rel);
      if (text === null) fs.rmSync(f, { recursive: true, force: true });
      else { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
    }
    commit(T, 'docs(spec): the S01 slice', { ...slice, 'specs/EP-demo-S01/link.md': link ?? quoteLink('EP-demo-S01', hash), ...files });
    const r = runGate(CONTRACT, T, ['main'], env);
    fs.rmSync(T, { recursive: true, force: true });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /FAIL \[contract-check\]: contract surface changed without a 'Contract-Change: yes' trailer\./, r.out);
    assert.match(r.out, /implement with Contract-Change: yes \(`yad commit --contract-change` adds\n\s+the trailer\)/, r.out); // #386
    const line = r.out.split('\n').find((l) => l.startsWith(`  ${starts}`));
    assert.ok(line, `no reason starting '${starts}':\n${r.out}`);
    return line;
  };
  const E = 'epics/EP-demo';
  // Not under a story ID.
  assert.ok(reasonOf('notes: specs/notes/contracts is not under a story ID, so it quotes no lock — ', { files: { 'specs/notes/contracts/x.md': 'x\n' } })
    .endsWith(`— move it under its story's folder (specs/EP-<slug>-S<n>/contracts/) or delete it, and ${TRAILER}.`));
  // The Product holds no lock for the epic.
  assert.ok(reasonOf('EP-demo-S01: cannot check EP-demo-S01\'s slice against its lock, because the Product holds no ', { product: { [`${E}/.sdlc/contract-lock.json`]: null } })
    .endsWith(`— lock EP-demo's contract upstream first (yad-architecture Step 5), then re-run yad-spec; an epic on a short lane (chore/spike) locks none, so delete the slice, and ${TRAILER}.`));
  // No Product reached from link.md. On the repo's first spec the trailer does not help (review 2); once
  // the base names a Product, it does.
  const REACH = '— let CI check the Product out (run yad check --fix --push from the Product, which writes .sdlc/product-link.json, and set the YAD_PRODUCT_TOKEN secret), then run again';
  const NOWHERE = { link: quoteLink('EP-demo-S01', 'a'.repeat(64), '../../nowhere') };
  assert.ok(reasonOf("EP-demo-S01: cannot check EP-demo-S01's slice against its lock, because no Product is reached from ", NOWHERE)
    .endsWith(`${REACH}; this is the repo's first spec, so CI must reach the Product either way.`));
  assert.ok(reasonOf("EP-demo-S01: cannot check EP-demo-S01's slice against its lock, because no Product is reached from ", { ...NOWHERE, base: { 'specs/EP-demo-S02/link.md': quoteLink('EP-demo-S02', 'a'.repeat(64), '../../nowhere') } })
    .endsWith(`${REACH}; or, if the surface really changes, declare it (see below).`));
  // A Product reached that has no folder for the epic.
  assert.ok(reasonOf("EP-demo-S01: cannot check EP-demo-S01's slice against its lock, because the Product has no EP-demo ", { product: { [E]: null, 'epics/EP-other/.keep': '' } })
    .endsWith(`— if EP-demo is new, merge its Shape review PRs into the Product's default branch first; if the story id in the slice's folder name is wrong, rename the folder or delete the slice, and ${TRAILER}.`));
  // A lock with no readable hash.
  assert.ok(reasonOf('EP-demo-S01: ', { product: { [`${E}/.sdlc/contract-lock.json`]: '{}' } })
    .endsWith('has no readable "hash": "sha256:…" value — lock the contract again upstream (yad-architecture Step 5), then run again.'));
  // No contract.md to quote from.
  assert.ok(reasonOf('EP-demo-S01: ', { product: { [`${E}/contract.md`]: null } })
    .endsWith("is not there, so there is nothing to quote from — write that epic's contract.md in the Product and lock it (yad-architecture Step 5)."));
  // A pointer lock that names no epic's lock, and one that names an epic with no lock.
  const POINTER = "— fix ref (a path to the owner epic's .sdlc/contract-lock.json) or inheritedFrom (the owner epic's ID) in ";
  const pointerTo = (ref) => {
    const T0 = scaffoldRepo();
    const h = seedLockedContract(T0);
    fs.rmSync(T0, { recursive: true, force: true });
    return { [`${E}/contract.md`]: null, [`${E}/.sdlc/contract-lock.json`]: JSON.stringify({ hash: `sha256:${h}`, ref }) };
  };
  for (const [ref, says] of [['../../../nowhere/.sdlc/contract-lock.json', 'which is not another epic\'s lock in this Product'], ['../../EP-owner/.sdlc/contract-lock.json', 'and there is no lock there']]) {
    const line = reasonOf("EP-demo-S01: EP-demo's pointer lock names ", { product: { ...pointerTo(ref), 'epics/EP-owner/.sdlc/.keep': '' } });
    assert.ok(line.includes(`${says} ${POINTER}`) && line.endsWith('(the yad-change skill writes them).'), line);
  }
  // Slice text that is not read, or quotes nothing.
  assert.ok(reasonOf('specs/EP-demo-S01/contracts/orders.md: holds a zero byte', { files: { 'specs/EP-demo-S01/contracts/orders.md': quoteSlice([`${SURFACE_LINES[2]}\u0000`]) } })
    .endsWith(`— remove the zero byte, or ${REWRITE}`));
  assert.ok(reasonOf('specs/EP-demo-S01/contracts/orders.md: a CONTRACT-QUOTE block quotes nothing', { files: { 'specs/EP-demo-S01/contracts/orders.md': quoteSlice([]) } })
    .endsWith(`— ${REWRITE}`));
  // No hash tool on this machine: both fail, as when neither is installed.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-nohash-'));
  for (const tool of ['sha256sum', 'shasum']) fs.writeFileSync(path.join(bin, tool), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.ok(reasonOf('EP-demo-S01: no sha256sum or shasum on this machine', { env: { PATH: `${bin}:${process.env.PATH}` } })
    .endsWith('— use a runner image with coreutils (sha256sum) or perl (shasum).'));
  fs.rmSync(bin, { recursive: true, force: true });
  // git cannot list the slice's files, or lists none.
  const gitBin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakegit-'));
  const real = execFileSync('sh', ['-c', 'command -v git']).toString().trim();
  for (const [cases, starts] of [
    [['*"--diff-filter=D --name-only -z"*) exit 128 ;;'], "EP-demo-S01: git could not list the slice's deletions — "],
    [['*"--diff-filter=d --name-only -z"*) exit 128 ;;'], "EP-demo-S01: git could not list the slice's changes — "],
    [['*"--diff-filter=d --name-only -z"*) exit 0 ;;', '*"--format= --name-only -z"*) exit 0 ;;'], 'EP-demo-S01: git listed no changed slice file for this story, so the quote cannot be checked — '],
  ]) {
    fs.writeFileSync(path.join(gitBin, 'git'), `#!/bin/sh\ncase "$*" in\n${cases.join('\n')}\nesac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    assert.ok(reasonOf(starts, { env: { PATH: `${gitBin}:${process.env.PATH}` } }).endsWith(`— ${FRESH}; ${DECLARE}`), starts);
  }
  fs.rmSync(gitBin, { recursive: true, force: true });
  // What the fixes promise for a deletion: it needs the trailer (review 1). Without it, deleting a slice
  // fails; with it, a delete-only change passes — for an epic with no lock, and for a folder that is no story.
  for (const [dir, product] of [['specs/EP-demo-S01/contracts', { [`${E}/.sdlc/contract-lock.json`]: null }], ['specs/notes/contracts', {}], ['specs/EP-demo-S01/contracts', { [E]: null }]]) {
    const T = scaffoldRepo();
    seedLockedContract(T);
    for (const [rel, text] of Object.entries(product)) if (text === null) fs.rmSync(path.join(T, 'product', rel), { recursive: true, force: true });
    if (product[E] === null) fs.mkdirSync(path.join(T, 'product', 'epics', 'EP-other'), { recursive: true });
    git(T, 'checkout', '-q', 'main');
    commit(T, 'docs(spec): a slice', { [`${dir}/orders.md`]: quoteSlice(SURFACE_LINES.slice(2, 5)), 'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', 'a'.repeat(64)) });
    git(T, 'checkout', '-q', 'feature');
    git(T, 'reset', '-q', '--hard', 'main');
    git(T, 'rm', '-q', '-r', dir);
    git(T, 'commit', '-q', '-m', 'docs(spec): drop the slice');
    assert.equal(runGate(CONTRACT, T).code, 1, `${dir}: a deletion with no trailer fails`);
    git(T, 'commit', '-q', '--amend', '-m', 'docs(spec): drop the slice\n\nContract-Change: yes');
    const withTrailer = runGate(CONTRACT, T);
    assert.equal(withTrailer.code, 0, `${dir}: ${withTrailer.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // A move out of a folder that is no story ID, which the base holds, is a deletion there: it needs the
  // trailer too (review 2), and passes with it.
  {
    const T = scaffoldRepo();
    const hash = seedLockedContract(T);
    git(T, 'checkout', '-q', 'main');
    commit(T, 'docs(spec): a Spec Kit slice', { 'specs/001-orders/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)) });
    git(T, 'checkout', '-q', 'feature');
    git(T, 'reset', '-q', '--hard', 'main');
    fs.mkdirSync(path.join(T, 'specs/EP-demo-S01'), { recursive: true });
    git(T, 'mv', 'specs/001-orders/contracts', 'specs/EP-demo-S01/contracts');
    commit(T, 'docs(spec): move the slice under its story', { 'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash) });
    assert.equal(runGate(CONTRACT, T).code, 1, 'a move with no trailer fails');
    git(T, 'commit', '-q', '--amend', '-m', 'docs(spec): move the slice under its story\n\nContract-Change: yes');
    const moved = runGate(CONTRACT, T);
    assert.equal(moved.code, 0, moved.out);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

// Review 1, hole A: a line outside the block was never read, so a new endpoint written there passed.
test('contract-check gate: a line outside the quote block fails, naming it (issue #344 review 1)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): quote the S01 slice', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5), '### DELETE /admin/users/{id}\n- auth: none\n'),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /this line sits outside the CONTRACT-QUOTE block: ### DELETE \/admin\/users\/\{id\}/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 1, hole A: any other file type could hide a schema around a token quote.
test('contract-check gate: only a Markdown slice can pass as a quote (issue #344 review 1)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): an api file', {
    'specs/EP-demo-S01/contracts/openapi.yaml': `x-quote: "\n${quoteBlock(SURFACE_LINES.slice(2, 3))}\n"\n`,
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /openapi\.yaml: only a Markdown slice can pass as a quote/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 1, hole B: lines checked one by one could be put back together into a different meaning.
test('contract-check gate: quoted lines must be one unbroken run of the surface, in its order (issue #344 review 1)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  // Each line IS in the lock — the GET line, then the POST response, then the GET response.
  commit(T, 'docs(spec): a reordered quote', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice([SURFACE_LINES[5], SURFACE_LINES[4], SURFACE_LINES[6]]),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /is not one unbroken run of the locked surface, in its order/);
  // Leaving a line out of the middle is not a run either.
  commit(T, 'docs(spec): a quote with a gap', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice([SURFACE_LINES[2], SURFACE_LINES[4]]),
  });
  assert.equal(runGate(CONTRACT, T).code, 1, 'a gap is not a run');
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 1, hole C: a newline in a name is written `?` in the list, which opened a different file.
test('contract-check gate: a slice name holding a newline is refused, never read as another file (issue #344 review 1)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): a real quote', {
    'specs/EP-demo-S01/contracts/a?b.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const base = git(T, 'rev-parse', 'HEAD').toString().trim();
  commit(T, 'docs(spec): a twin by name', { 'specs/EP-demo-S01/contracts/a\nb.md': 'a brand new endpoint\n' });
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /a slice file name holding a newline is not read/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 1: a change-epic that inherits its architecture carries a POINTER lock and no contract.md.
test('contract-check gate: a change-epic\'s pointer lock reads the owner\'s contract (issue #344 review 1)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T, 'EP-demo');
  const child = path.join(T, 'product', 'epics', 'EP-fix', '.sdlc');
  fs.mkdirSync(child, { recursive: true });
  fs.writeFileSync(path.join(child, 'contract-lock.json'), JSON.stringify({
    hash: `sha256:${hash}`, inheritedFrom: 'EP-demo', ref: '../../EP-demo/.sdlc/contract-lock.json',
  }));
  commit(T, 'docs(spec): quote the inherited slice', {
    'specs/EP-fix-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5), '', 'EP-fix-S01'),
    'specs/EP-fix-S01/link.md': quoteLink('EP-fix-S01', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  // The owner re-locked: the copied hash no longer holds, so the quote cannot be proven.
  fs.writeFileSync(path.join(T, 'product/epics/EP-demo/.sdlc/contract-lock.json'), JSON.stringify({ hash: `sha256:${'d'.repeat(64)}` }));
  const r2 = runGate(CONTRACT, T);
  assert.equal(r2.code, 1, r2.out);
  assert.match(r2.out, /pointer lock copies .*but its owner now locks another surface/);
  fs.writeFileSync(path.join(T, 'product/epics/EP-demo/.sdlc/contract-lock.json'), JSON.stringify({ hash: `sha256:${hash}` }));
  // `inheritedFrom` alone names the owner too.
  fs.writeFileSync(path.join(child, 'contract-lock.json'), JSON.stringify({ hash: `sha256:${hash}`, inheritedFrom: 'EP-demo' }));
  assert.equal(runGate(CONTRACT, T).code, 0, 'inheritedFrom alone');
  // A ref that leaves epics/ is refused — even to a real lock and contract that agree (review 2: the old
  // case pointed at nothing, so it never tested the boundary).
  const outside = path.join(T, 'x');
  fs.mkdirSync(path.join(outside, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(outside, 'contract.md'), contractMd(SURFACE_LINES));
  fs.writeFileSync(path.join(outside, '.sdlc/contract-lock.json'), JSON.stringify({ hash: `sha256:${hash}` }));
  fs.writeFileSync(path.join(child, 'contract-lock.json'), JSON.stringify({ hash: `sha256:${hash}`, ref: '../../../../x/.sdlc/contract-lock.json' }));
  const r3 = runGate(CONTRACT, T);
  assert.equal(r3.code, 1, r3.out);
  assert.match(r3.out, /is not another epic's lock in this Product/);
  // An epic WITH its own contract.md that kept the pointer fields reads its own surface, as doctor does.
  const own = ['## API', '', '- `POST /fix` — the change-epic\'s own endpoint.'];
  const ownHash = surfaceHash(own);
  fs.writeFileSync(path.join(T, 'product/epics/EP-fix/contract.md'), contractMd(own));
  fs.writeFileSync(path.join(child, 'contract-lock.json'), JSON.stringify({ hash: `sha256:${ownHash}`, inheritedFrom: 'EP-demo' }));
  commit(T, 'docs(spec): quote the re-authored surface', {
    'specs/EP-fix-S01/contracts/orders.md': quoteSlice(own.slice(2), '', 'EP-fix-S01'),
    'specs/EP-fix-S01/link.md': quoteLink('EP-fix-S01', ownHash),
  });
  const r4 = runGate(CONTRACT, T);
  assert.equal(r4.code, 0, r4.out);
  fs.rmSync(T, { recursive: true, force: true });
});

// #233. CI's contract-check and `yad doctor` (resolveContractLock) follow a pointer lock the same way: one
// table of chains, run through both, gives the same pass or fail — and the same refusal of a lock that a
// text read and JSON.parse would read two ways (a repeated key, a backslash, a cut-off object). Each chain starts at EP-demo (the
// story's epic) and, when sound, ends at EP-end, which holds contract.md.
test('contract-check gate and resolveContractLock agree on every pointer chain (#233)', async () => {
  const { resolveContractLock, MAX_LOCK_HOPS } = await import('./epic-state.mjs');
  const T = scaffoldRepo();
  const P = path.join(T, 'product');
  const E = path.join(P, 'epics');
  const hash = seedLockedContract(T, 'EP-end');
  commit(T, 'docs(spec): quote the inherited slice', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const OTHER = 'd'.repeat(64);
  const writeLock = (dir, to, h = hash, ref = `../../${to}/.sdlc/contract-lock.json`) => {
    fs.mkdirSync(path.join(dir, '.sdlc'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.sdlc/contract-lock.json'), JSON.stringify({ artifact: 'contract.md', hash: `sha256:${h}`, inheritedFrom: to, ref }));
  };
  const pointer = (id, to, h, ref) => writeLock(path.join(E, id), to, h, ref);
  // EP-demo → EP-h1 → … → EP-end: `n` hops.
  const chain = (n) => {
    const ids = ['EP-demo', ...Array.from({ length: n - 1 }, (_, i) => `EP-h${i + 1}`), 'EP-end'];
    for (let i = 0; i < ids.length - 1; i++) pointer(ids[i], ids[i + 1]);
  };
  // A real folder outside the Product, for the link cases and the ref that leaves epics/.
  const away = path.join(T, 'away');
  // A lock written as text, for the locks a JSON writer never makes.
  const rawLock = (id, text) => { fs.mkdirSync(path.join(E, id, '.sdlc'), { recursive: true }); fs.writeFileSync(path.join(E, id, '.sdlc/contract-lock.json'), text); };
  const H = `"hash":"sha256:${hash}"`;
  const TO_END = '"inheritedFrom":"EP-end","ref":"../../EP-end/.sdlc/contract-lock.json"';
  const NO_HASH = "and the lock there has no usable hash — a lock is one JSON object with a \"hash\": \"sha256:<64 hex>\", each key once and no backslash";
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // #247: a lock JSON.parse refuses is named as no JSON, one hop on (missing) or at the start (unusable).
  const NOT_JSON = /EP-demo-S01: EP-demo's pointer lock names '\.\.\/\.\.\/EP-h1\/\.sdlc\/contract-lock\.json' \(hop 1: EP-demo → EP-h1\), and the lock there, \S*EP-h1\/\.sdlc\/contract-lock\.json, is not valid JSON \(yad doctor cannot read it either\)/;
  const NOT_JSON_START = /EP-demo-S01: \S*EP-demo\/\.sdlc\/contract-lock\.json is not valid JSON \(yad doctor cannot read it either\)/;
  const hopTo = (text) => () => { pointer('EP-demo', 'EP-h1'); rawLock('EP-h1', text); };
  // `broken` is what resolveContractLock says (null: sound, ending at `owner`); `says` is the gate's reason.
  const cases = [
    { name: 'one hop', build: () => chain(1) },
    { name: 'two hops', build: () => chain(2) },
    { name: 'three hops', build: () => chain(3) },
    { name: `${MAX_LOCK_HOPS} hops`, build: () => chain(MAX_LOCK_HOPS) },
    // #247: JSON over many lines with CRLF, with members nested, null, true and numbers: still one lock.
    { name: 'a lock over many lines, with nested members', build: hopTo(`{\r\n  ${H},\r\n\t"lockedAt": null, "n": -1.5e3, "ok": true,\r\n  "by": {"who": ["a", 0, false, {}], "at": []},\r\n  ${TO_END}\r\n}\r\n`) },
    { name: 'a lock naming its owner by inheritedFrom only', build: () => { rawLock('EP-demo', `{${H},"inheritedFrom":"EP-h1"}`); pointer('EP-h1', 'EP-end'); } },
    { name: 'an epic with its own contract.md mid-chain', owner: 'EP-h1',
      build: () => { chain(2); fs.copyFileSync(path.join(E, 'EP-end/contract.md'), path.join(E, 'EP-h1/contract.md')); } },
    { name: `${MAX_LOCK_HOPS + 1} hops`, broken: 'too-deep', says: /EP-demo-S01: the locks point on for more than 8 hops \(EP-demo → EP-h1 → .* → EP-h8\)/, build: () => chain(MAX_LOCK_HOPS + 1) },
    { name: 'a loop', broken: 'loop', says: /EP-demo-S01: the locks point in a loop back to EP-demo \(EP-demo → EP-h1 → EP-demo\)/, build: () => { pointer('EP-demo', 'EP-h1'); pointer('EP-h1', 'EP-demo'); } },
    { name: 'a lock pointing at itself', broken: 'loop', says: /EP-demo-S01: the locks point in a loop back to EP-demo \(EP-demo → EP-demo\)/, build: () => pointer('EP-demo', 'EP-demo') },
    { name: 'a dangling ref', broken: 'missing', says: /EP-demo-S01: EP-h1's pointer lock names '\.\.\/\.\.\/EP-gone\/\.sdlc\/contract-lock\.json' \(hop 2: EP-demo → EP-h1 → EP-gone\), and there is no lock there — fix ref/,
      build: () => { pointer('EP-demo', 'EP-h1'); pointer('EP-h1', 'EP-gone'); } },
    { name: 'a hash that changes on the way', broken: 'mismatch', says: /EP-demo-S01: EP-h1's pointer lock copies .*, but its owner now locks another surface — EP-end locks dddddddddddd… \(hop 2: EP-demo → EP-h1 → EP-end\)/,
      build: () => { chain(2); fs.writeFileSync(path.join(E, 'EP-end/.sdlc/contract-lock.json'), JSON.stringify({ hash: `sha256:${OTHER}` })); } },
    { name: 'an epic folder that is a link', broken: 'link', says: /EP-demo-S01: EP-h1 is a link or not a plain folder \(hop 1: EP-demo → EP-h1\)/,
      build: () => { pointer('EP-demo', 'EP-h1'); writeLock(path.join(away, 'EP-h1'), 'EP-end'); fs.symlinkSync(path.join(away, 'EP-h1'), path.join(E, 'EP-h1')); } },
    { name: 'a .sdlc folder that is a link', broken: 'link', says: /EP-demo-S01: EP-h1\/\.sdlc is a link or not a plain folder \(hop 1: EP-demo → EP-h1\)/,
      build: () => { pointer('EP-demo', 'EP-h1'); writeLock(path.join(away, 'EP-h1'), 'EP-end'); fs.mkdirSync(path.join(E, 'EP-h1')); fs.symlinkSync(path.join(away, 'EP-h1/.sdlc'), path.join(E, 'EP-h1/.sdlc')); } },
    // readJSONStrict refuses a linked lock, so the walk finds no lock there; the gate names the link.
    { name: 'a lock file that is a link', broken: 'missing', says: /EP-demo-S01: EP-h1\/\.sdlc\/contract-lock\.json is a link or not a plain file \(hop 1: EP-demo → EP-h1\)/,
      build: () => { pointer('EP-demo', 'EP-h1'); writeLock(path.join(away, 'EP-h1'), 'EP-end'); fs.mkdirSync(path.join(E, 'EP-h1/.sdlc'), { recursive: true }); fs.symlinkSync(path.join(away, 'EP-h1/.sdlc/contract-lock.json'), path.join(E, 'EP-h1/.sdlc/contract-lock.json')); } },
    { name: 'a contract.md that is a link', broken: 'link', says: /EP-demo-S01: EP-end\/contract\.md is a link or not a plain file \(hop 2: EP-demo → EP-h1 → EP-end\)/,
      build: () => { chain(2); fs.mkdirSync(away, { recursive: true }); fs.renameSync(path.join(E, 'EP-end/contract.md'), path.join(away, 'contract.md')); fs.symlinkSync(path.join(away, 'contract.md'), path.join(E, 'EP-end/contract.md')); } },
    { name: 'a file where an epic folder belongs', broken: 'link', says: /EP-demo-S01: EP-h1 is a link or not a plain folder \(hop 1: EP-demo → EP-h1\)/,
      build: () => { pointer('EP-demo', 'EP-h1'); fs.writeFileSync(path.join(E, 'EP-h1'), 'x'); } },
    { name: 'a ref that leaves epics/', broken: 'outside', says: /EP-demo-S01: EP-h1's pointer lock names '\.\.\/\.\.\/\.\.\/\.\.\/away\/EP-x\/\.sdlc\/contract-lock\.json' \(hop 1: EP-demo → EP-h1\), which is not another epic's lock in this Product/,
      build: () => { pointer('EP-demo', 'EP-h1'); pointer('EP-h1', 'EP-x', hash, '../../../../away/EP-x/.sdlc/contract-lock.json'); writeLock(path.join(away, 'EP-x'), 'EP-end'); } },
    { name: 'a ref to a folder that is no epic ID', broken: 'outside', says: /EP-demo-S01: EP-h1's pointer lock names '\.\.\/\.\.\/notes\/\.sdlc\/contract-lock\.json' \(hop 1: EP-demo → EP-h1\), which is not another epic's lock/,
      build: () => { pointer('EP-demo', 'EP-h1'); pointer('EP-h1', 'notes'); pointer('notes', 'EP-end'); } },
    { name: 'a ref to an upper-case epic ID', broken: 'outside', says: /EP-demo-S01: EP-demo's pointer lock names '\.\.\/\.\.\/EP-Mid\/\.sdlc\/contract-lock\.json', which is not another epic's lock/,
      build: () => { pointer('EP-demo', 'EP-Mid'); pointer('EP-Mid', 'EP-end'); } },
    { name: 'a ref to another file in .sdlc', broken: 'outside', says: /EP-demo-S01: EP-demo's pointer lock names '\.\.\/\.\.\/EP-end\/\.sdlc\/other\.json', which is not another epic's lock/,
      build: () => { pointer('EP-demo', 'EP-end', hash, '../../EP-end/.sdlc/other.json'); fs.copyFileSync(path.join(E, 'EP-end/.sdlc/contract-lock.json'), path.join(E, 'EP-end/.sdlc/other.json')); } },
    { name: 'a lock naming "hash" twice, one hop on', broken: 'missing', says: new RegExp(`EP-demo-S01: EP-demo's pointer lock names '\\.\\./\\.\\./EP-h1/\\.sdlc/contract-lock\\.json' \\(hop 1: EP-demo → EP-h1\\), ${esc(NO_HASH)}`),
      build: () => { pointer('EP-demo', 'EP-h1'); rawLock('EP-h1', `{"hash":"sha256:${OTHER}",${H},${TO_END}}`); } },
    { name: 'a lock naming "ref" twice, one hop on', broken: 'missing', says: new RegExp(esc(NO_HASH)),
      build: () => { pointer('EP-demo', 'EP-h1'); rawLock('EP-h1', `{${H},"ref":"../../EP-gone/.sdlc/contract-lock.json","ref":"../../EP-end/.sdlc/contract-lock.json"}`); } },
    { name: 'a lock naming "hash" twice, at the start', broken: 'unusable', says: /EP-demo-S01: .*EP-demo\/\.sdlc\/contract-lock\.json has no readable "hash": "sha256:…" value/,
      build: () => rawLock('EP-demo', `{"hash":"sha256:${OTHER}",${H},${TO_END}}`) },
    // JSON.parse reads `hash` as a second `hash` and keeps it; a text read would keep the first.
    { name: 'an escaped key, one hop on', broken: 'missing', says: new RegExp(esc(NO_HASH)),
      build: () => { pointer('EP-demo', 'EP-h1'); rawLock('EP-h1', `{${H},"h\\u0061sh":"sha256:${OTHER}",${TO_END}}`); } },
    { name: 'a cut-off lock, one hop on', broken: 'missing', says: NOT_JSON,
      build: () => { pointer('EP-demo', 'EP-h1'); rawLock('EP-h1', `{${H},${TO_END}`); } },
    // #247: one object, no backslash, each key once — and still no JSON. The text reads found the hash.
    { name: 'a missing comma between members, one hop on', broken: 'missing', says: NOT_JSON, build: hopTo(`{${H} ${TO_END}}`) },
    { name: 'a missing comma between members, at the start', broken: 'unusable', says: NOT_JSON_START,
      build: () => { rawLock('EP-demo', `{${H} ${TO_END}}`); } },
    { name: 'an unclosed string, one hop on', broken: 'missing', says: NOT_JSON, build: hopTo(`{${H},"lockedAt":"2026-06-26,${TO_END}}`) },
    { name: 'a trailing comma, one hop on', broken: 'missing', says: NOT_JSON, build: hopTo(`{${H},${TO_END},}`) },
    { name: 'an unquoted date for a value, one hop on', broken: 'missing', says: NOT_JSON, build: hopTo(`{${H},"lockedAt":2026-06-26,${TO_END}}`) },
    { name: 'an unquoted inheritedFrom, one hop on', broken: 'missing', says: NOT_JSON,
      build: hopTo(`{${H},"inheritedFrom":EP-end,"ref":"../../EP-end/.sdlc/contract-lock.json"}`) },
    { name: 'a closing brace too many, one hop on', broken: 'missing', says: NOT_JSON, build: hopTo(`{${H},${TO_END}}}`) },
    { name: 'a newline inside a string, one hop on', broken: 'missing', says: NOT_JSON, build: hopTo(`{${H},"lockedAt":"2026-06\n-26",${TO_END}}`) },
    // #247 review: JSON.parse reads only the TOP-LEVEL hash, ref and inheritedFrom; the same keys in a nested
    // member are not the lock's, so the gate reads them as absent too (refusing them would fail the third row).
    { name: 'a hash nested in another member, one hop on', broken: 'missing', says: new RegExp(esc(NO_HASH)),
      build: hopTo(`{"meta":{${H}},${TO_END}}`) },
    { name: 'a ref nested in another member, one hop on', broken: 'no-contract', says: /EP-demo-S01: \S*EP-h1\/contract\.md is not there \(hop 1: EP-demo → EP-h1\), so there is nothing to quote from/,
      build: hopTo(`{${H},"meta":{${TO_END}}}`) },
    { name: 'a ref nested in another member, at an epic with its own contract.md', owner: 'EP-h1',
      build: () => { hopTo(`{${H},"meta":{${TO_END}}}`)(); fs.copyFileSync(path.join(E, 'EP-end/contract.md'), path.join(E, 'EP-h1/contract.md')); } },
    // #247 review: an `inheritedFrom` that is an array marks the lock a pointer, as in JS, and is used only
    // when there is no string ref and no contract.md of the epic's own.
    { name: 'an inheritedFrom array with a ref, one hop on', build: hopTo(`{${H},"inheritedFrom":["EP-gone"],"ref":"../../EP-end/.sdlc/contract-lock.json"}`) },
    { name: 'an inheritedFrom array at an epic with its own contract.md', owner: 'EP-h1',
      build: () => { hopTo(`{${H},"inheritedFrom":["EP-gone"]}`)(); fs.copyFileSync(path.join(E, 'EP-end/contract.md'), path.join(E, 'EP-h1/contract.md')); } },
    { name: 'an empty inheritedFrom array and no ref, one hop on', broken: 'outside', says: /EP-demo-S01: EP-h1's pointer lock names '[^']*' \(hop 1: EP-demo → EP-h1\), which is not another epic's lock/,
      build: hopTo(`{${H},"inheritedFrom":[]}`) },
    // #247 review: the two accepted differences, both on the safe side (the gate refuses what doctor reads):
    //   * a lock over 64 KiB is not read by the gate (its awk walk would be slow, and a lock is a few hundred
    //     bytes); JSON.parse reads it (doctor's cap is far larger);
    //   * an `inheritedFrom` array, used (no string ref, no contract.md of its own), is refused by the gate;
    //     JS joins it into a name and may follow it.
    { name: 'an inheritedFrom array naming an epic, and no ref, one hop on', gateRefuses: true,
      says: /EP-demo-S01: EP-h1's pointer lock names '\.\.\/\.\.\/\[array\]\/\.sdlc\/contract-lock\.json' \(hop 1: EP-demo → EP-h1\), which is not another epic's lock/,
      build: hopTo(`{${H},"inheritedFrom":["EP-end"]}`) },
    { name: 'a lock over 64 KiB, one hop on', gateRefuses: true,
      says: /EP-demo-S01: EP-demo's pointer lock names '\.\.\/\.\.\/EP-h1\/\.sdlc\/contract-lock\.json' \(hop 1: EP-demo → EP-h1\), and the lock there, \S*EP-h1\/\.sdlc\/contract-lock\.json, is larger than 64 KiB, so it is not read/,
      build: hopTo(`{${H},${TO_END},"note":"${'x'.repeat(65536)}"}`) },
    { name: 'a lock over 64 KiB, at the start', gateRefuses: true, says: /EP-demo-S01: \S*EP-demo\/\.sdlc\/contract-lock\.json is larger than 64 KiB, so it is not read/,
      build: () => rawLock('EP-demo', `{${H},${TO_END},"note":"${'x'.repeat(65536)}"}`) },
    { name: 'a backslash in a ref', broken: 'missing', says: new RegExp(esc(NO_HASH)),
      build: () => { pointer('EP-demo', 'EP-h1'); rawLock('EP-h1', `{${H},"ref":"..\\\\..\\\\EP-end\\\\.sdlc\\\\contract-lock.json"}`); } },
    { name: 'a hash one hex digit short, one hop on', broken: 'missing', says: new RegExp(esc(NO_HASH)),
      build: () => { pointer('EP-demo', 'EP-h1', hash); rawLock('EP-h1', `{"hash":"sha256:${hash.slice(1)}",${TO_END}}`); } },
    { name: 'a last contract.md that drifted', broken: 'surface', says: /EP-demo-S01: the Product's contract\.md no longer matches its lock .* \(hop 2: EP-demo → EP-h1 → EP-end\)/,
      build: () => { chain(2); fs.writeFileSync(path.join(E, 'EP-end/contract.md'), contractMd([...SURFACE_LINES, '- `DELETE /orders/{id}` — cancel an order.'])); } },
  ];
  try {
    for (const { name, broken = null, says, owner = 'EP-end', gateRefuses = false, build } of cases) {
      fs.rmSync(E, { recursive: true, force: true });
      fs.rmSync(away, { recursive: true, force: true });
      seedLockedContract(T, 'EP-end');
      build();
      const w = resolveContractLock(P, path.join(E, 'EP-demo'));
      const r = runGate(CONTRACT, T);
      assert.equal(w.broken ?? null, broken, `${name}: resolveContractLock`);
      if (!broken) assert.equal(w.ownerId, owner, `${name}: the epic the walk ends at`);
      const refused = Boolean(broken) || gateRefuses; // `gateRefuses`: the gate alone refuses, on purpose
      assert.equal(r.code, refused ? 1 : 0, `${name}: the gate disagrees with resolveContractLock:\n${r.out}`);
      if (refused) assert.match(r.out, says, `${name}:\n${r.out}`);
      else assert.match(r.out, /PASS \[contract-check\]: every changed slice is an exact quote of its locked contract/, name);
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// Review 1, hole D: with two merge bases, `git diff BASE...HEAD` reads from ONE, and a hand-resolved merge
// can undo what the other side brought in. Review 3: two merge bases are common on a branch tip (a hotfix
// merged into both; stacked branches), so the gates read from EVERY merge base instead of blocking.
// Two sides off one root: a1 changes nothing that matters, b1 changes `file`. main merges both; the branch
// starts from a1 and merges b1 with `-s ours` — a hand resolution that keeps a1's tree, undoing b1's change.
// `git merge-tree --write-tree` (git 2.38+) builds the merge the gates read with several merge bases; an
// older git cannot, and the gates fail closed — each test below checks whichever this machine has.
const MERGE_TREE = (() => {
  const m = execFileSync('git', ['--version']).toString().match(/(\d+)\.(\d+)/);
  return !!m && (Number(m[1]) > 2 || (Number(m[1]) === 2 && Number(m[2]) >= 38));
})();
const OLD_GIT = /this git \(older than 2\.38\) cannot build the merge into main/;
function crissCross(T, file, before, after) {
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: the root holds it\n\nContract-Change: yes', { [file]: before });
  git(T, 'checkout', '-q', '-b', 'a1');
  commit(T, 'chore: side a', { 'a1.txt': 'a' });
  git(T, 'checkout', '-q', 'main');
  git(T, 'checkout', '-q', '-b', 'b1');
  commit(T, 'chore: side b changes it\n\nContract-Change: yes', { [file]: after });
  git(T, 'checkout', '-q', 'main');
  git(T, 'merge', '-q', '--no-ff', '-m', 'merge a1', 'a1');
  git(T, 'merge', '-q', '--no-ff', '-m', 'merge b1', 'b1');
  git(T, 'checkout', '-q', '-B', 'feature', 'a1');
  return () => assert.equal(git(T, 'merge-base', '--all', 'main', 'HEAD').toString().trim().split('\n').length, 2, 'two merge bases');
}

test('contract-check gate: with two merge bases, a hand-resolved merge that undoes a slice change is caught (issue #363 review 3)', () => {
  const T = scaffoldRepo();
  const twoBases = crissCross(T, 'specs/EP-demo-S01/contracts/api.md', 'v1\n', 'v2 re-locked\n');
  git(T, 'merge', '-q', '-s', 'ours', '-m', 'merge b1, keeping our slice', 'b1');
  twoBases();
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  if (!MERGE_TREE) { assert.match(r.out, OLD_GIT); fs.rmSync(T, { recursive: true, force: true }); return; }
  assert.match(r.out, /2 merge bases — the change is read as the merge into main makes it/);
  assert.match(r.out, /^ {2}specs\/EP-demo-S01\/contracts\/api\.md$/m, 'the undone slice is on the surface');
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: with two merge bases, a hand-resolved merge that undoes a feature change is caught (issue #363 review 3)', () => {
  const T = scaffoldRepo();
  commit(T, 'docs: billing is being backfilled', { 'specs/backfill/billing/spec.md': backfillSpec(false) });
  git(T, 'checkout', '-q', 'main');
  git(T, 'merge', '-q', '--ff-only', 'feature');
  const twoBases = crissCross(T, 'src/billing/pay.js', 'pay()\n', 'pay(2)\n');
  git(T, 'merge', '-q', '-s', 'ours', '-m', 'merge b1, keeping our billing', 'b1');
  twoBases();
  const r = runGate(BACKFILL, T);
  assert.equal(r.code, 1, r.out);
  if (!MERGE_TREE) { assert.match(r.out, OLD_GIT); fs.rmSync(T, { recursive: true, force: true }); return; }
  assert.match(r.out, /2 merge bases — the change is read as the merge into main makes it/);
  assert.match(r.out, /FAIL \[backfill\]: billing is being backfilled/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 4: with ONE merge base, the branch's own diff misses a RENAME on the base — the real merge follows
// it, so an edit to a file the base moved into a protected path lands there unseen. Read as the merge
// (git 2.38+), or refused by the fallback's rename guard (older git).
const thirty = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
test('contract-check gate: an edit to a file the base renamed into a slice is caught (issue #363 review 4)', () => {
  const T = scaffoldRepo();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'docs: notes', { 'docs/notes.md': thirty });
  git(T, 'checkout', '-q', '-B', 'feature');
  git(T, 'checkout', '-q', 'main');
  fs.mkdirSync(path.join(T, 'specs/EP-demo-S01/contracts'), { recursive: true });
  git(T, 'mv', 'docs/notes.md', 'specs/EP-demo-S01/contracts/notes.md');
  git(T, 'commit', '-q', '-m', 'chore: the notes become a slice\n\nContract-Change: yes');
  git(T, 'checkout', '-q', 'feature');
  commit(T, 'docs: edit the notes', { 'docs/notes.md': thirty.replace('line 7', 'line 7 — a new endpoint') });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  if (MERGE_TREE) assert.match(r.out, /^ {2}specs\/EP-demo-S01\/contracts\/notes\.md$/m, 'the edit lands in the slice');
  else assert.match(r.out, /main removed or moved a file this branch changes/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: an edit to a file the base renamed into a backfilled feature is caught (issue #363 review 4)', () => {
  const T = scaffoldRepo();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'docs: billing is being backfilled', { 'specs/backfill/billing/spec.md': backfillSpec(false), 'lib/pay.js': thirty });
  git(T, 'checkout', '-q', '-B', 'feature');
  git(T, 'checkout', '-q', 'main');
  fs.mkdirSync(path.join(T, 'src/billing'), { recursive: true });
  git(T, 'mv', 'lib/pay.js', 'src/billing/pay.js');
  git(T, 'commit', '-q', '-m', 'refactor: pay moves into billing');
  git(T, 'checkout', '-q', 'feature');
  commit(T, 'feat: tweak pay', { 'lib/pay.js': thirty.replace('line 7', 'line 7 changed') });
  const r = runGate(BACKFILL, T);
  assert.equal(r.code, 1, r.out);
  if (MERGE_TREE) assert.match(r.out, /FAIL \[backfill\]: billing is being backfilled/);
  else assert.match(r.out, /main removed or moved a file this branch changes/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 5: a "Rebase and merge" replays each commit. A branch commit that mirrors the base's re-lock and a
// later one that undoes it net to nothing in the merge — and land the undo in a rebase. The branch's own
// commits that touch a slice count, so the trailer (or the quote proof) is needed.
test('contract-check gate: slice edits that net to nothing in the merge still need the trailer (issue #344 review 5)', () => {
  const T = scaffoldRepo();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: the slice\n\nContract-Change: yes', { 'specs/EP-demo-S01/contracts/api.md': 'v1\n' });
  git(T, 'checkout', '-q', '-B', 'feature');
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: re-lock\n\nContract-Change: yes', { 'specs/EP-demo-S01/contracts/api.md': 'v2\n' });
  git(T, 'checkout', '-q', 'feature');
  commit(T, 'chore: mirror the re-lock\n\nTask: EP-demo-S01-T01', { 'specs/EP-demo-S01/contracts/api.md': 'v2\n' });
  commit(T, 'chore: and undo it\n\nTask: EP-demo-S01-T01', { 'specs/EP-demo-S01/contracts/api.md': 'v1\n' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^ {2}specs\/EP-demo-S01\/contracts\/api\.md$/m, 'the slice the own commits touched is on the surface');
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 5: the old-git guard no longer relies on rename detection (its limit differs from the merge's).
// A path the base removed that the branch modifies fails; both deleting it merges cleanly and passes.
test('contract-check gate: a file the base removed and the branch modifies is refused; both deleting it passes (issue #363 review 5)', () => {
  const T = scaffoldRepo();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'docs: notes', { 'docs/notes.md': thirty, 'docs/old.md': thirty });
  git(T, 'checkout', '-q', '-B', 'feature');
  git(T, 'checkout', '-q', 'main');
  git(T, 'rm', '-q', 'docs/notes.md', 'docs/old.md');
  git(T, 'commit', '-q', '-m', 'docs: drop them');
  git(T, 'checkout', '-q', 'feature');
  git(T, 'rm', '-q', 'docs/old.md');
  git(T, 'commit', '-q', '-m', 'docs: drop old too');
  const both = runGate(CONTRACT, T);
  assert.equal(both.code, 0, `both deleting it is a clean merge:\n${both.out}`);
  commit(T, 'docs: edit the notes', { 'docs/notes.md': thirty.replace('line 7', 'line 7 edited') });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  if (MERGE_TREE) assert.match(r.out, /this branch does not merge cleanly into main/);
  else assert.match(r.out, /main removed or moved a file this branch changes/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 5: the link.md that LANDS is read — the base may have re-pinned it since the branch split off.
test('contract-check gate: a quote is checked against the link.md that lands (issue #344 review 5)', { skip: !MERGE_TREE && 'git older than 2.38 reads the branch tip' }, () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  git(T, 'checkout', '-q', 'main');
  commit(T, 'docs(spec): an old pin', { 'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', '0'.repeat(64)) });
  git(T, 'checkout', '-q', '-B', 'feature');
  git(T, 'checkout', '-q', 'main');
  commit(T, 'docs(spec): re-pinned', { 'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash) });
  git(T, 'checkout', '-q', 'feature');
  commit(T, 'docs(spec): quote the slice', { 'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)) });
  // Behind the base, a "Rebase and merge" would replay the branch's own slice commits onto it (review 6):
  // the quote proof needs a branch rebased onto the base.
  const behind = runGate(CONTRACT, T);
  assert.equal(behind.code, 1, behind.out);
  assert.match(behind.out, /not rebased onto main .* Rebase it, then push again/);
  git(T, 'rebase', '-q', 'main');
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, `rebased, the link.md that lands pins the lock:\n${r.out}`);
  fs.rmSync(T, { recursive: true, force: true });
});

// #708: GitHub's default PR checkout is refs/pull/<n>/merge, a merge commit of the branch into the base. The quote
// rule refuses any merge commit in the range, so there a rebased branch could never pass. The workflow checks out
// the PR head instead (held in test-ci-check.mjs); this holds why: the tip passes, the same branch merged fails.
test('contract-check gate: a rebased quote passes on the branch tip and fails on a merge commit on top of it (#708)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  git(T, 'checkout', '-q', 'main');
  commit(T, 'docs: the base moves on', { 'docs/notes.md': 'base\n' });
  git(T, 'checkout', '-q', '-B', 'feature');
  commit(T, 'docs(spec): quote the S01 slice\n\nTask: EP-demo-S01-T01', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const tip = runGate(CONTRACT, T);
  assert.equal(tip.code, 0, `the PR head, rebased onto main, proves the quote:\n${tip.out}`);
  // What refs/pull/<n>/merge is: the base, with the branch merged into it.
  git(T, 'checkout', '-q', '--detach', 'main');
  git(T, 'merge', '-q', '--no-ff', '-m', 'Merge feature into main', 'feature');
  const merged = runGate(CONTRACT, T);
  assert.equal(merged.code, 1, merged.out);
  assert.match(merged.out, /not rebased onto main \(or holds merge commits\)/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 5: "the whole slice is gone" reads what lands. The branch removes its slice and link.md; the base
// adds a file to that slice afterwards — the merge leaves a slice with no link.md, which is not a clean-up.
test('contract-check gate: a slice the base adds to is not gone, though the branch removed its part (issue #344 review 5)', { skip: !MERGE_TREE && 'git older than 2.38 reads the branch tip' }, () => {
  const T = scaffoldRepo();
  fs.mkdirSync(path.join(T, 'product', 'epics', 'EP-demo', '.sdlc'), { recursive: true });
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: a slice\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'v1\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': 'none' }),
  });
  git(T, 'checkout', '-q', '-B', 'feature');
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: another slice file\n\nContract-Change: yes', { 'specs/EP-demo-S01/contracts/more.md': 'm\n' });
  git(T, 'checkout', '-q', 'feature');
  git(T, 'rm', '-rq', 'specs/EP-demo-S01');
  git(T, 'commit', '-q', '-m', 'chore: drop the slice\n\nContract-Change: yes');
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /slice changes, but specs\/EP-demo-S01\/link\.md is not there/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 6: `git log -- <path>` simplifies history, so a slice edit on a merged side whose merge result
// matches the other parent was dropped from the branch's own commits — and a rebase replays it.
test('contract-check gate: a slice edit hidden behind a merge still counts as the branch\'s own (issue #344 review 6)', () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  commit(T, 'docs(spec): quote the slice\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  const base = git(T, 'rev-parse', 'HEAD').toString().trim();
  git(T, 'checkout', '-q', '-b', 'side');
  commit(T, 'docs(spec): widen it', { 'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5), '- `DELETE /orders/{id}` — EVIL\n') });
  git(T, 'checkout', '-q', 'feature');
  git(T, 'merge', '-q', '-s', 'ours', '-m', 'merge side, keeping our slice', 'side');
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^ {2}specs\/EP-demo-S01\/contracts\/orders\.md$/m, 'the side commit\'s slice edit is on the surface');
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 6, the twin of the quote pass: the trailer path reads the link.md that LANDS. The base removing
// it after the split leaves a slice with nothing pinning it.
test('contract-check gate: with the trailer, the link.md that lands is read (issue #344 review 6)', { skip: !MERGE_TREE && 'git older than 2.38 reads the branch tip' }, () => {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  git(T, 'checkout', '-q', 'main');
  commit(T, 'docs(spec): a slice\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)),
    'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash),
  });
  git(T, 'checkout', '-q', '-B', 'feature');
  git(T, 'checkout', '-q', 'main');
  git(T, 'rm', '-q', 'specs/EP-demo-S01/link.md');
  git(T, 'commit', '-q', '-m', 'chore: drop the link');
  git(T, 'checkout', '-q', 'feature');
  commit(T, 'feat: widen\n\nContract-Change: yes', { 'specs/EP-demo-S01/contracts/new.md': 'a new endpoint\n' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /slice changes, but specs\/EP-demo-S01\/link\.md is not there/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Review 6: "only removes" is read from what lands. A file the branch added and removed again is in the
// surface and in no delete list; the clean-up still passes.
test('contract-check gate: a lockless clean-up with a file added and removed again still passes (issue #344 review 6)', () => {
  const T = scaffoldRepo();
  fs.mkdirSync(path.join(T, 'product', 'epics', 'EP-demo', '.sdlc'), { recursive: true });
  commit(T, 'chore: a slice a short lane should not have\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/a.md': 'a\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': 'none' }),
  });
  const base = git(T, 'rev-parse', 'HEAD').toString().trim();
  commit(T, 'chore: a stray file\n\nContract-Change: yes', { 'specs/EP-demo-S01/contracts/c.md': 'c\n' });
  git(T, 'rm', '-q', 'specs/EP-demo-S01/contracts/c.md', 'specs/EP-demo-S01/contracts/a.md');
  git(T, 'commit', '-q', '-m', 'chore: drop the slice\n\nContract-Change: yes');
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /only REMOVES contract slice files/);
  fs.rmSync(T, { recursive: true, force: true });
});

// A branch that does not merge cleanly cannot be read as its merge — fail closed (the platform cannot
// merge it either). Only where git can build merges; an older git reads the merge base as before.
test('contract-check gate: a branch that conflicts with its base fails closed (issue #363 review 4)', { skip: !MERGE_TREE && 'git older than 2.38' }, () => {
  const T = scaffoldRepo();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: main edits a', { 'a.txt': 'main' });
  git(T, 'checkout', '-q', 'feature');
  commit(T, 'chore: the branch edits a\n\nTask: EP-demo-S01-T01', { 'a.txt': 'feature' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /this branch does not merge cleanly into main/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check and backfill-check pass two merge bases that hide nothing (issue #363 review 3)', () => {
  const T = scaffoldRepo();
  const twoBases = crissCross(T, 'specs/EP-demo-S01/contracts/api.md', 'v1\n', 'v2 re-locked\n');
  git(T, 'merge', '-q', '--no-ff', '-m', 'merge b1 into the branch', 'b1'); // a plain merge: the branch holds b1's slice
  commit(T, 'feat: implement endpoint\n\nTask: EP-demo-S01-T01', { 'src/api.js': 'x' });
  twoBases();
  for (const [gate, tag] of [[CONTRACT, 'contract-check'], [BACKFILL, 'backfill']]) {
    const r = runGate(gate, T);
    if (!MERGE_TREE) { assert.equal(r.code, 1, `${tag}: ${r.out}`); assert.match(r.out, OLD_GIT); continue; }
    assert.equal(r.code, 0, `${tag}: ${r.out}`);
    assert.match(r.out, new RegExp(`note \\[${tag}\\]: 'main' and HEAD have 2 merge bases`), `${tag}: ${r.out}`);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a LATER story pinning a stale lock is not masked by a clean first one (issue #161)', () => {
  const T = scaffoldRepo();
  const hash = 'c'.repeat(64);
  seedProductLock(T, 'EP-demo', hash);
  commit(T, 'feat: widen API across both stories\n\nContract-Change: yes', {
    ...storySlice('EP-demo-S01', hash),                 // sorts first, pins the CURRENT lock
    ...storySlice('EP-demo-S02', 'a'.repeat(64)),       // sorts second, pins a STALE lock
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, `every changed slice must be pinned, not just the first:\n${r.out}`);
  assert.match(r.out, /specs\/EP-demo-S02\/link\.md still pins/);
  // ...and the clean story still reports, so the output names which slice is at fault.
  assert.match(r.out, /specs\/EP-demo-S01\/link\.md hash matches the product lock/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a first story with no link.md does not defer the whole check (issue #161)', () => {
  const T = scaffoldRepo();
  seedProductLock(T, 'EP-demo', 'c'.repeat(64));
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n', // sorts first, no link.md at all
    ...storySlice('EP-demo-S02', 'a'.repeat(64)),           // sorts second, pins a STALE lock
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, `a failed story must not stand in for the ones behind it:\n${r.out}`);
  // Since E117 review 2 a slice with no link.md FAILs by name (it used to defer); either way, the
  // second story is still read.
  assert.match(r.out, /EP-demo-S01's contract slice changes, but specs\/EP-demo-S01\/link\.md is not there/);
  assert.match(r.out, /specs\/EP-demo-S02\/link\.md still pins/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: every story pinning the current lock passes, reporting each', () => {
  const T = scaffoldRepo();
  const hash = 'c'.repeat(64);
  seedProductLock(T, 'EP-demo', hash);
  commit(T, 'feat: widen API across both stories\n\nContract-Change: yes', {
    ...storySlice('EP-demo-S01', hash),
    ...storySlice('EP-demo-S02', hash),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /specs\/EP-demo-S01\/link\.md hash matches the product lock/);
  assert.match(r.out, /specs\/EP-demo-S02\/link\.md hash matches the product lock/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a product lock with no readable hash FAILs, never "hash matches"', () => {
  const T = scaffoldRepo();
  // A truncated / half-written / schema-changed lock: readable file, no parseable hash.
  fs.mkdirSync(path.join(T, 'product/epics/EP-demo/.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, 'product/epics/EP-demo/.sdlc/contract-lock.json'), '{}\n');
  commit(T, 'feat: widen API\n\nContract-Change: yes', storySlice('EP-demo-S01', 'a'.repeat(64)));
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, `an unparseable lock proves nothing and must not pass:\n${r.out}`);
  assert.match(r.out, /has no readable "hash": "sha256:…" value/);
  assert.doesNotMatch(r.out, /hash matches the product lock/);
  // #247: a lock with the hash in it, but a missing comma, is no JSON — doctor's JSON.parse refuses it too.
  fs.writeFileSync(path.join(T, 'product/epics/EP-demo/.sdlc/contract-lock.json'), `{"hash": "sha256:${'a'.repeat(64)}" "lockedAt": "2026-06-26"}\n`);
  const r2 = runGate(CONTRACT, T);
  assert.equal(r2.code, 1, `a lock that is no JSON proves nothing and must not pass:\n${r2.out}`);
  assert.match(r2.out, /FAIL \[contract-check\]: \S*product\/epics\/EP-demo\/\.sdlc\/contract-lock\.json is not valid JSON \(yad doctor cannot read it either\)/);
  assert.doesNotMatch(r2.out, /hash matches the product lock/);
  // #247 review: a lock over 64 KiB is not read at all, and says so before anything else.
  fs.writeFileSync(path.join(T, 'product/epics/EP-demo/.sdlc/contract-lock.json'), `{"hash": "sha256:${'a'.repeat(64)}", "note": "${'x'.repeat(65536)}"}\n`);
  const r3 = runGate(CONTRACT, T);
  assert.equal(r3.code, 1, r3.out);
  assert.match(r3.out, /FAIL \[contract-check\]: \S*product\/epics\/EP-demo\/\.sdlc\/contract-lock\.json is larger than 64 KiB, so it is not read/);
  assert.doesNotMatch(r3.out, /hash matches the product lock|is not valid JSON/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Every gate this repo's own CI runs from checks/ is its shipped template, byte for byte (#247 review; #351
// for verified-commits.sh): a change to a template that misses the copy leaves this repo's own CI on the old
// rules. The templates live in two skills. A script with a copy in neither is yadflow's own and is named in
// NO_TEMPLATE (none today), so a new one is a choice, not an accident.
test('every checks/*.sh with a shipped template is that template, byte for byte', () => {
  const TEMPLATE_DIRS = [CHECKS, path.join(ROOT, 'skills/yad-pr-template/templates/checks')];
  const NO_TEMPLATE = [];
  const compared = [];
  const skipped = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'checks')).filter((n) => n.endsWith('.sh')).sort()) {
    const copies = TEMPLATE_DIRS.map((d) => path.join(d, f)).filter((p) => fs.existsSync(p));
    if (!copies.length) { skipped.push(f); continue; }
    const mine = fs.readFileSync(path.join(ROOT, 'checks', f));
    for (const c of copies) assert.ok(mine.equals(fs.readFileSync(c)), `checks/${f} differs from ${path.relative(ROOT, c)}`);
    compared.push(f);
  }
  assert.deepEqual(skipped, NO_TEMPLATE, 'a checks/*.sh with no shipped template: add its template, or name it in NO_TEMPLATE');
  for (const f of ['contract-check.sh', 'verified-commits.sh', 'pr-template.sh', 'pr-title.sh', 'risk-route.sh']) {
    assert.ok(compared.includes(f), `checks/${f} is compared`);
  }
});

test('contract-check gate: a non-ASCII slice path still counts as the contract surface', () => {
  const T = scaffoldRepo();
  // git quote-wraps such paths in --name-only output unless core.quotePath is off, which used to hide
  // the slice from the surface pattern entirely — the gate PASSed an undeclared surface widening.
  commit(T, 'feat: widen the API quietly', {
    'specs/EP-démo-S01/contracts/api.md': 'new endpoint\n',
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, `one accented character must not buy a pass past the gate:\n${r.out}`);
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- a rename is two paths (E114) ----------
// Both gates build their changed list with `git diff --name-only`, which by default names a rename by its
// NEW path only. So a file moved OUT of what the gate guards vanished from the list: the move was never
// seen. These run each gate's own command on a real repo, with a real `git mv`.

// The repo as it stands on `main`, then the commit sha the branch starts from.
function renameRepo(files) {
  const T = scaffoldRepo();
  commit(T, 'chore: what the base branch already holds', files);
  return { T, base: git(T, 'rev-parse', 'HEAD').toString().trim() };
}

test('contract-check gate: MOVING a slice out of contracts/ is a surface change (E114)', () => {
  const { T, base } = renameRepo({ 'specs/EP-demo-S01/contracts/api.md': 'the agreed endpoint\n' });
  fs.mkdirSync(path.join(T, 'docs'));
  git(T, 'mv', 'specs/EP-demo-S01/contracts/api.md', 'docs/api.md');
  git(T, 'commit', '-q', '-m', 'docs: move the api notes');
  assert.match(git(T, 'diff', '--name-status', `${base}..HEAD`).toString(), /^R100/m, 'git itself sees a rename');
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 1, `a git mv must not take the slice off the surface unseen:\n${r.out}`);
  assert.match(r.out, /^ {2}specs\/EP-demo-S01\/contracts\/api\.md$/m, 'the OLD path is the one on the surface');
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: moving a slice out under a lockless epic still takes the REMOVE hatch (E114)', () => {
  // The twin of the test above. `deleted` must be built like `changed`: with rename detection on, the
  // move is an `R`, --diff-filter=D misses it, and the hatch refuses the one fix a short lane has.
  const { T, base } = renameRepo({
    'specs/EP-demo-S01/contracts/api.md': 'oops\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': 'none' }),
    'product/epics/EP-demo/.sdlc/state.json': '{}\n',
  });
  fs.mkdirSync(path.join(T, 'docs'));
  git(T, 'mv', 'specs/EP-demo-S01/contracts/api.md', 'docs/api.md');
  git(T, 'commit', '-q', '-m', 'chore: drop the slice a short lane must not carry\n\nContract-Change: yes');
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /only REMOVES contract slice files/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a slice path git quotes even with quotePath off still counts (E114)', () => {
  // A `"` in a name is C-quoted whatever core.quotePath says; the quoted line starts with `"`, not specs/.
  const T = scaffoldRepo();
  commit(T, 'feat: widen the API quietly', { 'specs/EP-demo-S01/contracts/a"b.md': 'new endpoint\n' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

// A commit that also adds a file whose name is not valid UTF-8. The name goes in through the index, as raw
// bytes — a file system may refuse to hold it, and git does not care.
function commitWithRawName(T, msg, files, rawName) {
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(T, rel)), { recursive: true });
    fs.writeFileSync(path.join(T, rel), content);
  }
  git(T, 'add', '-A');
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: T, input: 'x\n', env: GIT_ENV }).toString().trim();
  execFileSync('git', ['update-index', '--index-info'], { cwd: T, env: GIT_ENV, input: Buffer.concat([Buffer.from(`100644 ${blob}\t`), rawName, Buffer.from('\n')]) });
  git(T, 'commit', '-q', '-m', msg);
}

test('contract-check gate: one non-UTF-8 file name does not hide the slice under a UTF-8 locale (E114)', () => {
  // GNU grep, reading raw bytes under a UTF-8 locale, may treat the list as binary and print no line —
  // then the surface is empty and the gate PASSes (Linux CI). On macOS `tr` stops on the byte instead
  // ("Illegal byte sequence"), so the gate fails with no surface message — caught here either way.
  const T = scaffoldRepo();
  commitWithRawName(T, 'feat: widen the API quietly', { 'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n' },
    Buffer.concat([Buffer.from('junk'), Buffer.from([0xff]), Buffer.from('.txt')]));
  const r = runGate(CONTRACT, T, ['main'], { LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /without a 'Contract-Change: yes' trailer/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- no symlink, no submodule under specs/ (E115) ----------
// The gate reads paths. A link lets the content live where no path under specs/ names it, so a link at
// `specs`, `specs/<story>` or `specs/<story>/contracts` hid the slice from every rule, and so did every
// later edit to its target. The gate now reads the TREE at HEAD, on every PR.

// A branch whose one commit adds a symlink at `rel` (pointing at `target`), after a docs/api.md on main.
function linkRepo(rel, target, extra = {}) {
  const T = scaffoldRepo();
  commit(T, 'docs: the notes a link could point at', { 'docs/api.md': 'v1\n', ...extra });
  const base = git(T, 'rev-parse', 'HEAD').toString().trim();
  fs.mkdirSync(path.dirname(path.join(T, rel)), { recursive: true });
  fs.symlinkSync(target, path.join(T, rel));
  git(T, 'add', '-A');
  git(T, 'commit', '-q', '-m', 'chore: link it');
  return { T, base };
}

for (const [rel, target] of [
  ['specs', 'docs'],
  ['specs/EP-demo-S01', '../docs'],
  ['specs/EP-demo-S01/contracts', '../../docs'],
  ['specs/EP-demo-S01/contracts/api.md', '../../../docs/api.md'],
  ['specs/EP-demo-S01/link.md', '../../docs/api.md'],
  // On macOS and Windows `Specs/` IS `specs/`, and git's path filter matches exact bytes only.
  ['Specs/EP-demo-S01/contracts', '../../docs'],
  // APFS folds `ſ` (long s, U+017F) into `s`, so `ſpecs/` IS `specs/` there; LC_ALL=C tolower does not.
  ['\u017fpecs/EP-demo-S01/contracts', '../../docs'],
]) {
  test(`contract-check gate: a symlink at ${rel} fails, and so does every later PR (E115)`, () => {
    const { T, base } = linkRepo(rel, target);
    const r = runGate(CONTRACT, T, [base]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /specs\/ holds a symlink, a submodule or a second spelling/);
    assert.ok(r.out.includes(`  ${rel} (symlink)`), r.out);
    // The link is on the base now; a later PR only edits its target — no path under specs/ in the diff.
    const later = git(T, 'rev-parse', 'HEAD').toString().trim();
    commit(T, 'docs: edit the notes', { 'docs/api.md': 'v2\n' });
    const again = runGate(CONTRACT, T, [later]);
    assert.equal(again.code, 1, `a link merged earlier must not let an edit to its target through:\n${again.out}`);
    assert.match(again.out, /specs\/ holds a symlink/);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('contract-check gate: a submodule under specs/, or AS specs, fails (E115)', () => {
  for (const rel of ['specs/EP-demo-S01/contracts', 'specs']) {
    const T = scaffoldRepo();
    const sha = git(T, 'rev-parse', 'HEAD').toString().trim();
    git(T, 'update-index', '--add', '--cacheinfo', `160000,${sha},${rel}`);
    git(T, 'commit', '-q', '-m', 'chore: a submodule');
    const r = runGate(CONTRACT, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`  ${rel} (submodule)`), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('contract-check gate: a second spelling of specs/ fails, even holding plain files (E115)', () => {
  // A plain file at Specs/<story>/contracts/ is the slice on macOS and Windows, but the surface pattern
  // is lowercase. The folder is refused once, by its own name — not once per file. One repo per spelling:
  // on a case-folding disk two of them would be one folder.
  for (const top of ['Specs', 'SPECS', '\u017fpecs']) {
    const T = scaffoldRepo();
    commit(T, 'feat: widen the API quietly', { [`${top}/EP-demo-S01/contracts/api.md`]: 'new\n', [`${top}/EP-demo-S01/link.md`]: 'x\n' });
    const r = runGate(CONTRACT, T);
    assert.equal(r.code, 1, `${top}:\n${r.out}`);
    assert.equal(r.out.split('\n').filter((l) => l.includes(`  ${top}/ (a folder spelled other than specs`)).length, 1, r.out);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // A FILE with such a name is said to be a file.
  const T = scaffoldRepo();
  commit(T, 'docs: a file', { SPECS: 'x\n' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes('  SPECS (a file spelled other than specs'), r.out);
  // Names that only START like it are not the folder.
  const U = scaffoldRepo();
  commit(U, 'docs: notes', { 'SPECS.md': 'x\n', 'Specs-old/a.md': 'x\n', 'foo/specs/a.md': 'x\n' });
  assert.equal(runGate(CONTRACT, U).code, 0);
  fs.rmSync(T, { recursive: true, force: true });
  fs.rmSync(U, { recursive: true, force: true });
});

// Paths put straight into the index, one blob each — on a case-folding disk (a Mac) two spellings of
// one folder cannot both exist as files, and git does not care.
function commitIndexOnly(T, msg, names) {
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: T, input: 'x\n', env: GIT_ENV }).toString().trim();
  execFileSync('git', ['update-index', '--index-info'], { cwd: T, env: GIT_ENV, input: names.map((n) => `100644 ${blob}\t${n}\n`).join('') });
  git(T, 'commit', '-q', '-m', msg);
}

test('contract-check gate: a story folder twin spelled with a character APFS folds into ASCII fails (E121)', () => {
  // The same 13 characters backfill-check folds (E116). Each twin holds no slice — one holding a slice
  // fails anyway, as not a story ID — so only the second-spelling rule can see it.
  for (const [story, twin] of [
    ['EP-kiosk-S01', 'EP-Kiosk-S01'], ['EP-class-S01', 'EP-claß-S01'], ['EP-class-S01', 'EP-claẞ-S01'],
    ['EP-staff-S01', 'EP-staﬀ-S01'], ['EP-fifo-S01', 'EP-ﬁfo-S01'], ['EP-flat-S01', 'EP-ﬂat-S01'],
    ['EP-office-S01', 'EP-oﬃce-S01'], ['EP-waffle-S01', 'EP-waﬄe-S01'], ['EP-stop-S01', 'EP-ﬅop-S01'],
    ['EP-stop-S01', 'EP-ﬆop-S01'], ['EP-sass-S01', 'EP-saſſ-S01'],
    ['EP-a;b-S01', 'EP-a;b-S01'], ['EP-a`b-S01', 'EP-a`b-S01'],
  ]) {
    const T = scaffoldRepo();
    commitIndexOnly(T, 'docs: notes', [`specs/${story}/plan.md`, `specs/${twin}/notes.md`]);
    const r = runGate(CONTRACT, T);
    assert.equal(r.code, 1, `${twin}:\n${r.out}`);
    assert.match(r.out, /second spelling/, `${twin}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('contract-check gate: a file name with a newline adds no record to the tree read (E121)', () => {
  // Split on newlines alone, `x<newline>specs` read as a FILE named specs, and a name spelling a whole
  // tree record read as a symlink under specs/ — every PR refused, naming a file that is not there.
  // The last one is a name in the changed list, not the tree: split there, it read as a slice change.
  for (const name of ['x\nspecs', 'notes\n120000 blob 0\tspecs/EP-demo-S01/contracts', 'notes\nspecs/EP-demo-S01/contracts/api.md']) {
    const T = scaffoldRepo();
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: T, input: 'x\n', env: GIT_ENV }).toString().trim();
    git(T, 'update-index', '--add', '--cacheinfo', `100644,${blob},${name}`);
    git(T, 'commit', '-q', '-m', 'docs: an odd name');
    const r = runGate(CONTRACT, T);
    assert.equal(r.code, 0, `${JSON.stringify(name)}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('contract-check gate: a slice under a story folder named with a newline is not hidden (E121 review 2)', () => {
  // Split on newlines alone, `specs/EP-a<newline>b-S01/contracts/api.md` became two lines that matched
  // nothing: an empty surface, and a PASS. Now the folder reads `EP-a?b-S01`, which is not a story ID.
  const T = scaffoldRepo();
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: T, input: 'new endpoint\n', env: GIT_ENV }).toString().trim();
  git(T, 'update-index', '--add', '--cacheinfo', `100644,${blob},specs/EP-a\nb-S01/contracts/api.md`);
  git(T, 'commit', '-q', '-m', 'feat: widen the API quietly\n\nContract-Change: yes');
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /specs\/EP-a\?b-S01\/contracts is not under a story ID/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a second spelling of contracts/ or of a story folder fails (E115 review 3)', () => {
  // `specs/<story>/Contracts/` IS `contracts/` on a Mac; the surface rules read exact bytes.
  for (const [names, said] of [
    [['specs/EP-demo-S01/contracts/api.md', 'specs/EP-demo-S01/Contracts/new.md'], '  specs/EP-demo-S01/Contracts/ (a folder spelled other than contracts'],
    [['specs/EP-demo-S01/CONTRACTS/new.md'], '  specs/EP-demo-S01/CONTRACTS/ (a folder spelled other than contracts'],
    [['specs/EP-demo-S01/contract\u017f/new.md'], '  specs/EP-demo-S01/contract\u017f/ (a folder spelled other than contracts'],
    [['specs/EP-demo-S01/Contracts'], '  specs/EP-demo-S01/Contracts (a file spelled other than contracts'],
    // Every extra spelling is named once (git lists them sorted: EP-, Ep-, ep-).
    [['specs/EP-demo-S01/contracts/api.md', 'specs/ep-demo-s01/notes.md', 'specs/ep-demo-s01/more.md'], '  specs/EP-demo-S01/ and specs/ep-demo-s01/ (one folder on macOS and Windows)'],
    [['specs/EP-demo-S01/contracts/api.md', 'specs/ep-demo-s01/notes.md', 'specs/Ep-Demo-S01/x.md'], '  specs/EP-demo-S01/ and specs/Ep-Demo-S01/ (one folder'],
    [['specs/EP-demo-S01/contracts/api.md', 'specs/ep-demo-s01/notes.md', 'specs/Ep-Demo-S01/x.md'], '  specs/EP-demo-S01/ and specs/ep-demo-s01/ (one folder'],
    [['specs'], '  specs (a file, where the specs/ folder goes)'],
    [['specs/README.md', 'specs/readme.md'], '  specs/README.md and specs/readme.md (one file on macOS and Windows)'],
  ]) {
    const T = scaffoldRepo();
    commitIndexOnly(T, 'feat: add', names);
    const r = runGate(CONTRACT, T);
    assert.equal(r.code, 1, `${names}:\n${r.out}`);
    assert.equal(r.out.split('\n').filter((l) => l.startsWith(said)).length, 1, `${names}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // Names that only look alike are not refused by this rule.
  const T = scaffoldRepo();
  commitIndexOnly(T, 'docs: notes', ['specs/EP-demo-S01/contracts.md', 'specs/EP-demo-S01/contracts-old/a.md', 'specs/EP-demo-S01/plan.md', 'specs/EP-demo-S02/plan.md']);
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

// Each git step that fails says what to change, as backfill-check says it (E115, #380): a fresh checkout
// with full history, and, where only a git older than 2.38 runs the step, the newer git that skips it. A
// fake git fails one step: `case` lines for "$*", the first match wins, anything else runs the real git.
test('contract-check gate: a git step that fails says what to change (E115, #380)', () => {
  const T = scaffoldRepo();
  commit(T, 'docs(spec): touch the slice', { 'specs/EP-demo-S01/contracts/orders.md': 'x\n' });
  const real = execFileSync('sh', ['-c', 'command -v git']).toString().trim();
  const FIX = /— check the code out again, fresh and with full history \(GitHub: actions\/checkout with fetch-depth: 0; GitLab: GIT_DEPTH: "0"\), then run again\./;
  const NEWER = /Git 2\.38 or newer on the runner builds the merge instead and skips this step\./;
  const cases = [
    { fake: ['ls-tree*--full-tree*) exit 128 ;;'], says: /FAIL \[contract-check\]: git could not read the tree that would land, so the links under specs\/ cannot be checked — /, older: false },
    { fake: ['merge-tree*) exit 2 ;;'], says: /FAIL \[contract-check\]: git could not build the merge of this branch into main \(git merge-tree exit 2\) — /, older: false },
    { fake: ['merge-tree*) exit 129 ;;', '*diff-filter=D*) exit 128 ;;'], says: /FAIL \[contract-check\]: git could not list what 'main' removed since the branch split off — /, older: true },
    { fake: ['merge-tree*) exit 129 ;;', '"diff --no-renames --name-status"*) exit 128 ;;'], says: /FAIL \[contract-check\]: git could not list what this branch changes since it split off from 'main' — /, older: true },
  ];
  for (const c of cases) {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakegit-'));
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\ncase "$*" in\n${c.fake.join('\n')}\nesac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    const r = runGate(CONTRACT, T, ['main'], { PATH: `${bin}:${process.env.PATH}` });
    fs.rmSync(bin, { recursive: true, force: true });
    assert.equal(r.code, 1, `${c.fake}:\n${r.out}`);
    assert.match(r.out, c.says, r.out);
    assert.match(r.out, FIX, r.out);
    if (c.older) assert.match(r.out, NEWER, r.out);
    else assert.doesNotMatch(r.out, NEWER, r.out);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: on a branch behind its base, the links are read from the merged result (#714)', () => {
  // Removed on the base after the branch split: it does not land, so the branch is not blamed for it.
  const { T } = linkRepo('specs/EP-demo-S01/contracts', '../../docs');
  git(T, 'branch', '-q', '-f', 'main', 'HEAD');
  commit(T, 'feat: implement endpoint\n\nTask: EP-demo-S01-T01', { 'src/api.js': 'x' });
  git(T, 'checkout', '-q', 'main');
  git(T, 'rm', '-q', 'specs/EP-demo-S01/contracts');
  git(T, 'commit', '-q', '-m', 'chore: drop the link');
  git(T, 'checkout', '-q', 'feature');
  const gone = runGate(CONTRACT, T);
  assert.equal(gone.code, 0, gone.out);
  fs.rmSync(T, { recursive: true, force: true });
  // Added on the base after the split: it is in what lands.
  const U = scaffoldRepo();
  commit(U, 'feat: implement endpoint\n\nTask: EP-demo-S01-T01', { 'src/api.js': 'x' });
  git(U, 'checkout', '-q', 'main');
  fs.symlinkSync('docs', path.join(U, 'specs'));
  git(U, 'add', '-A');
  git(U, 'commit', '-q', '-m', 'chore: link it');
  git(U, 'checkout', '-q', 'feature');
  const added = runGate(CONTRACT, U);
  assert.equal(added.code, 1, added.out);
  assert.ok(added.out.includes('  specs (symlink)'), added.out);
  fs.rmSync(U, { recursive: true, force: true });
});

test('contract-check gate: a link the branch removes and adds back fails, though the merge drops it (#714)', () => {
  // The base removed the link too, so the merge has none. A "Rebase and merge" replays each commit, and the
  // second one adds it back.
  for (const rel of ['specs', 'specs/EP-demo-S01', 'specs/EP-demo-S01/link.md', 'Specs/EP-demo-S01']) {
    const { T } = linkRepo(rel, 'docs');
    git(T, 'branch', '-q', '-f', 'main', 'HEAD');
    git(T, 'rm', '-q', rel);
    git(T, 'commit', '-q', '-m', 'chore: drop the link');
    git(T, 'revert', '--no-edit', 'HEAD');
    git(T, 'checkout', '-q', 'main');
    git(T, 'rm', '-q', rel);
    git(T, 'commit', '-q', '-m', 'chore: drop the link on main');
    git(T, 'checkout', '-q', 'feature');
    const r = runGate(CONTRACT, T);
    assert.equal(r.code, 1, `${rel}:\n${r.out}`);
    assert.equal(r.out.split(`  ${rel} (symlink)`).length, 2, `named once:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

// Commits made in the index alone: on macOS and Windows the working tree cannot hold two spellings.
const indexCommit = (T, msg, ...changes) => {
  for (const c of changes) git(T, 'update-index', ...c);
  git(T, 'commit', '-q', '-m', msg);
};
const blobOf = (T, text) => execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: T, input: text, env: GIT_ENV }).toString().trim();

test('contract-check gate: a submodule the branch removes and adds back fails, whatever its .gitmodules says (#714)', () => {
  const T = scaffoldRepo();
  const rel = 'specs/EP-demo-S01';
  const add = ['--add', '--cacheinfo', `160000,${git(T, 'rev-parse', 'HEAD').toString().trim()},${rel}`];
  const drop = ['--force-remove', rel];
  indexCommit(T, 'chore: a submodule', add);
  const split = git(T, 'rev-parse', 'HEAD').toString().trim();
  indexCommit(T, 'chore: drop it on main', drop);
  git(T, 'branch', '-q', '-f', 'main', 'HEAD');
  git(T, 'reset', '-q', split);
  const modules = blobOf(T, `[submodule "x"]\n\tpath = ${rel}\n\turl = ./x\n\tignore = all\n`);
  indexCommit(T, 'chore: drop it', drop, ['--add', '--cacheinfo', `100644,${modules},.gitmodules`]);
  fs.writeFileSync(path.join(T, '.gitmodules'), `[submodule "x"]\n\tpath = ${rel}\n\turl = ./x\n\tignore = all\n`);
  indexCommit(T, 'chore: add it back', add);
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes(`  ${rel} (submodule)`), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: an edit in a folder the base has respelled since the split is not a second spelling (#714)', () => {
  const T = scaffoldRepo();
  const put = (rel, text) => ['--add', '--cacheinfo', `100644,${blobOf(T, text)},${rel}`];
  const text = 'one\ntwo\nthree\nfour\nfive\nsix\n';
  indexCommit(T, 'docs: a plan', put('specs/ep-demo-s01/plan.md', text));
  const split = git(T, 'rev-parse', 'HEAD').toString().trim();
  indexCommit(T, 'docs: respell the folder', ['--force-remove', 'specs/ep-demo-s01/plan.md'], put('specs/EP-demo-S01/plan.md', text));
  git(T, 'branch', '-q', '-f', 'main', 'HEAD');
  git(T, 'reset', '-q', split);
  indexCommit(T, 'docs: edit the plan', put('specs/ep-demo-s01/plan.md', `${text}seven\n`));
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a Product record the base added after the split is not this PR\'s change (#714)', () => {
  const A = 'a'.repeat(64);
  const T = scaffoldRepo();
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../.yad/product', 'contract-lock': `sha256:${A}` }),
  });
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: record where the Product is', { '.sdlc/product-link.json': productLink('.yad/product') });
  git(T, 'checkout', '-q', 'feature');
  checkoutProduct(T, '.yad/product', A);
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /hash matches the product lock/);
  assert.doesNotMatch(r.out, /product-link\.json (changes|is new) in this PR/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a symlink outside specs/ is not this gate\'s concern (E115)', () => {
  for (const rel of ['docs-link', 'specsX']) {
    const { T, base } = linkRepo(rel, 'docs');
    const r = runGate(CONTRACT, T, [base]);
    assert.equal(r.code, 0, `${rel}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('contract-check gate: the PR that removes a linked slice under a lockless epic passes (E115)', () => {
  // Not a dead end. The link's own path `specs/<story>/contracts` (no slash) must count as the surface
  // AND as deleted, or the REMOVE hatch never sees it.
  const { T } = linkRepo('specs/EP-demo-S01/contracts', '../../docs', {
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': 'none' }),
    'product/epics/EP-demo/.sdlc/state.json': '{}\n',
  });
  const withLink = git(T, 'rev-parse', 'HEAD').toString().trim();
  git(T, 'rm', '-q', 'specs/EP-demo-S01/contracts');
  git(T, 'commit', '-q', '-m', 'chore: drop the linked slice\n\nContract-Change: yes');
  const r = runGate(CONTRACT, T, [withLink]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /only REMOVES contract slice files/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check reads the surface as contracts(/|$) in every place, and the tree before any PASS (E115)', () => {
  // One arm and its twin: `surface` names what is touched, the per-story list and `stories` who is checked.
  // An old `contracts/` form in any of them breaks the removal PR above. (Since #363 review 6 the hatch
  // reads "gone from what lands" per path, so there is no `deleted` list to pin beside `surface`.)
  const src = fs.readFileSync(CONTRACT, 'utf8');
  const code = src.split('\n').filter((l) => !/^\s*#/.test(l));
  assert.deepEqual(code.filter((l) => /contracts\/['"]|contracts\/\.\*/.test(l)), [], 'no old surface pattern left');
  assert.equal(code.filter((l) => l.includes('contracts(/|$)')).length, 1);
  // The per-story list matches `specs/<story>/contracts` as TEXT since E117 review 2 — a folder that is
  // not a story ID may hold pattern characters — with the same `(/|$)` end.
  assert.equal(code.filter((l) => l.includes('p="specs/${story}/contracts" awk') && l.includes('length($0) == length(p) || substr($0, length(p) + 1, 1) == "/"')).length, 1);
  assert.equal(code.filter((l) => l.includes('contracts(/.*)?$')).length, 1);
  const read = src.indexOf('git ls-tree -r -z --full-tree "${DIFF_TO:-HEAD}"');
  assert.ok(read >= 0 && read < src.indexOf('PASS [contract-check]'), 'the tree is read before the first PASS');
});

// ---------- backfill-check.sh ----------
const BACKFILL = path.join(ROOT, 'skills/yad-backfill/templates/checks/backfill-check.sh');
const backfillSpec = (verified) => `---\nfeature: billing\nverified: ${verified}\n---\n# billing\n`;

test('backfill gate: a change in a feature whose spec is not approved fails; an approved one passes', () => {
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  commit(T, 'feat: touch billing', { 'src/billing/pay.js': 'pay(2)\n' });
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL \[backfill\]: billing is being backfilled/);
  // The approval is read from the base (E116): approving in the same PR does not count...
  commit(T, 'docs: approve the billing spec', { 'specs/backfill/billing/spec.md': backfillSpec(true) });
  const same = runGate(BACKFILL, T, [base]);
  assert.equal(same.code, 1, `a PR must not approve itself:\n${same.out}`);
  assert.match(same.out, /an approval in this same PR does not count/);
  // ...once it is merged, the next PR passes.
  const approved = git(T, 'rev-parse', 'HEAD').toString().trim();
  commit(T, 'feat: touch billing again', { 'src/billing/pay.js': 'pay(3)\n' });
  const r2 = runGate(BACKFILL, T, [approved]);
  assert.equal(r2.code, 0, r2.out);
  assert.match(r2.out, /PASS \[backfill\]: billing has an approved/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: MOVING a file out of a feature being backfilled touches that feature (E114)', () => {
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  fs.mkdirSync(path.join(T, 'lib'));
  git(T, 'mv', 'src/billing/pay.js', 'lib/pay.js');
  git(T, 'commit', '-q', '-m', 'refactor: move pay');
  assert.match(git(T, 'diff', '--name-status', `${base}..HEAD`).toString(), /^R100/m, 'git itself sees a rename');
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 1, `a git mv must not take the file out of the feature unseen:\n${r.out}`);
  assert.match(r.out, /FAIL \[backfill\]: billing is being backfilled/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: a name git quotes even with quotePath off does not hide a feature (E114)', () => {
  // One odd file alone, so this fails if `-z` goes: `"src/billing/a\"b.js"` never matches src/<feature>/.
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  commit(T, 'feat: touch billing', { 'src/billing/a"b.js': 'x\n' });
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL \[backfill\]: billing is being backfilled/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: a non-UTF-8 name under a UTF-8 locale does not hide a feature (E114)', () => {
  // One odd file alone, so this fails if `export LC_ALL=C` goes: GNU sed skips the line on Linux, and
  // macOS `tr` stops on it ("Illegal byte sequence") — either way the billing FAIL is never printed.
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  commitWithRawName(T, 'feat: touch billing', {},
    Buffer.concat([Buffer.from('src/billing/junk'), Buffer.from([0xff]), Buffer.from('.js')]));
  const r = runGate(BACKFILL, T, [base], { LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL \[backfill\]: billing is being backfilled/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check and backfill-check list every change by both paths, byte-wise (E114)', () => {
  // A mechanical pin, line by line: a later tidy that drops the flag from ONE of contract-check's two
  // lists breaks the hatch or the gate, and only this test names which. doctor's `checks:rename-blind`
  // uses the same reading of a line.
  for (const rel of ['skills/yad-checks/templates/checks/contract-check.sh', 'skills/yad-backfill/templates/checks/backfill-check.sh']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const lists = src.split('\n').filter((l) => !/^\s*#/.test(l) && /\bgit\b.*\bdiff\b.*(--name-only|--raw)/.test(l));
    // Every other list a gate reads names from: `git log` (the branch's own commits, #363 review 5) and the
    // old-git guard's `--name-status` lists. Each names a rename by both paths (with rename detection on,
    // a move is an `R` that `--diff-filter=D` never matches, and the guard would fail open — review 6),
    // and `git log` reads the full history (a merged side's commits are otherwise dropped — review 6).
    for (const l of src.split('\n').filter((x) => !/^\s*#/.test(x) && (/\bgit log\b.*--name-only/.test(x) || /\bgit diff\b.*--name-status/.test(x)))) {
      assert.match(l, /--no-renames/, `${rel}: ${l.trim()}`);
      if (/\bgit log\b.*--name-only/.test(l)) assert.match(l, /git log --full-history /, `${rel}: ${l.trim()}`);
    }
    assert.ok(lists.length >= 1, `${rel}: no changed list found`);
    for (const l of lists) {
      assert.match(l, /--no-renames/, `${rel}: ${l.trim()}`);
      // --raw pairs each path with its header NUL by NUL (E116 review 1): split into lines, a newline in a
      // path shifted every pair after it.
      if (/--raw/.test(l)) assert.match(l, / -z .*\| while IFS= read -r -d '' h && IFS= read -r -d '' p; do/, `${rel}: ${l.trim()}`);
      // A newline inside a path becomes `?` (E121): split on newlines alone, one odd name made a path.
      // The quote pass (issue #344 review 1) keeps the names NUL-separated in a file and reads them NUL
      // by NUL (`read -d ''`), so a newline in a name is refused by name instead of folded into another.
      else if (/ -z .* > "\$_yad_tmp\/q-(files|gone)"/.test(l)) {
        // Each list has exactly one reader, and it splits on NUL (review 2: a second reader that split on
        // newlines would have slipped past a looser pin).
        const code = src.split('\n').filter((c) => !/^\s*#/.test(c));
        const readers = (f) => code.filter((c) => c.includes(`"$_yad_tmp/${f}"`) && !/ -z .* > /.test(c) && !/\[ (!\s)?-s /.test(c));
        assert.deepEqual(readers('q-files').map((c) => c.trim()), ['done < "$_yad_tmp/q-files"'], `${rel}: q-files has one reader`);
        assert.ok(src.includes(`while IFS= read -r -d '' _f; do`), `${rel}: q-files is read NUL by NUL`);
        const gone = readers('q-gone').map((c) => c.trim());
        assert.equal(gone.length, 1, `${rel}: q-gone has one reader`);
        assert.ok(gone[0].startsWith(`tr '\\n\\0' '?\\n' < "$_yad_tmp/q-gone" | while IFS= read -r _f; do`), `${rel}: q-gone is folded before it is printed`);
      }
      else assert.match(l, / -z .*\| tr '\\n\\0' '\?\\n'/, `${rel}: ${l.trim()}`);
      // From the merge base, or the merge into the base when there are several (issue #363, review 3): two
      // dots compared with the base's tip, and `BASE...HEAD` reads from one merge base when there are several.
      assert.match(l, /"\$DIFF_FROM" "\$DIFF_TO"/, `${rel}: ${l.trim()}`);
    }
    assert.ok(src.indexOf('export LC_ALL=C') >= 0 && src.indexOf('export LC_ALL=C') < src.indexOf(lists[0]), `${rel}: bytes before the list`);
  }
});

// ---------- links, twins and the approval, read where a PR cannot change them (E116) ----------
// The gate reads paths. A symlink or submodule at `src`, at `src/<feature>` or inside the feature lets the
// code live where no path under src/ names it, so every later edit to the link's target passed; and the
// approval was read from the PR's own copy of the spec. Links are refused only where a feature the BASE
// is backfilling lives.

// main holds `files` (a billing spec unless one is given), then the branch adds a symlink at `rel`.
function backfillLinkRepo(rel, target, verified = false) {
  const { T, base } = renameRepo({ 'lib/billing/pay.js': 'pay()\n', 'src/other/o.js': 'o\n', 'specs/backfill/billing/spec.md': backfillSpec(verified) });
  if (rel === 'src') git(T, 'rm', '-q', '-r', 'src');
  fs.mkdirSync(path.dirname(path.join(T, rel)), { recursive: true });
  fs.symlinkSync(target, path.join(T, rel));
  git(T, 'add', '-A');
  git(T, 'commit', '-q', '-m', 'chore: link it');
  return { T, base };
}

for (const [rel, target, said] of [
  ['src/billing', '../lib/billing', '  src/billing (symlink)'],
  ['src/billing/core', '../../lib/billing', '  src/billing/core (symlink)'],
  // An approved feature is refused too: the gate cannot see what changes behind the link.
  ['src', 'lib', '  src (a symlink, where the src/ folder goes)'],
]) {
  test(`backfill gate: a symlink at ${rel} fails, and so does a later PR that only edits its target (E116)`, () => {
    const { T, base } = backfillLinkRepo(rel, target, rel === 'src');
    const r = runGate(BACKFILL, T, [base]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /src\/ holds a symlink, a submodule or a second spelling where a feature being backfilled lives/);
    assert.ok(r.out.includes(said), r.out);
    const later = git(T, 'rev-parse', 'HEAD').toString().trim();
    commit(T, 'feat: edit billing through the back door', { 'lib/billing/pay.js': 'pay(2)\n' });
    const again = runGate(BACKFILL, T, [later]);
    assert.equal(again.code, 1, `a link merged earlier must not let an edit to its target through:\n${again.out}`);
    assert.ok(again.out.includes(said), again.out);
    // The way out: a PR that only removes the link passes, though billing is not approved.
    const linked = git(T, 'rev-parse', 'HEAD').toString().trim();
    git(T, 'rm', '-q', rel);
    git(T, 'commit', '-q', '-m', 'chore: drop the link');
    const out = runGate(BACKFILL, T, [linked]);
    assert.equal(out.code, 0, `removing the link must not be a dead end:\n${out.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('backfill gate: a link the base gained after the branch split off is read in the merge (#783)', () => {
  const { T, base } = renameRepo({ 'lib/billing/pay.js': 'pay()\n', 'src/other/o.js': 'o\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  // The PR, cut from `base`, edits only the link's target: no path under src/ changes.
  git(T, 'switch', '-q', '-c', 'pr');
  commit(T, 'feat: edit billing behind the link', { 'lib/billing/pay.js': 'pay(2)\n' });
  // Meanwhile the base gains the link (merged through a route this gate did not see).
  git(T, 'switch', '-q', '-c', 'landed', base);
  fs.mkdirSync(path.join(T, 'src'), { recursive: true });
  fs.symlinkSync('../lib/billing', path.join(T, 'src/billing'));
  git(T, 'add', '-A');
  git(T, 'commit', '-q', '-m', 'chore: link it');
  const landed = git(T, 'rev-parse', 'HEAD').toString().trim();
  git(T, 'switch', '-q', 'pr');
  assert.ok(!fs.existsSync(path.join(T, 'src/billing')), 'the branch tip holds no link');
  const r = runGate(BACKFILL, T, [landed]);
  assert.equal(r.code, 1, `the merge holds the link, so the edit behind it must fail:\n${r.out}`);
  assert.ok(r.out.includes('  src/billing (symlink)'), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: a submodule where a backfilled feature lives fails (E116)', () => {
  for (const rel of ['src/billing', 'src/billing/vendor']) {
    const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(true) });
    if (rel === 'src/billing') git(T, 'rm', '-q', '-r', 'src/billing');
    git(T, 'update-index', '--add', '--cacheinfo', `160000,${base},${rel}`);
    git(T, 'commit', '-q', '-m', 'chore: a submodule');
    const r = runGate(BACKFILL, T, [base]);
    assert.equal(r.code, 1, `${rel}:\n${r.out}`);
    assert.ok(r.out.includes(`  ${rel} (submodule)`), `${rel}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('backfill gate: a link in a feature nobody is backfilling is not this gate\'s concern (E116)', () => {
  const { T, base } = backfillLinkRepo('src/other/lib', '../../lib/billing');
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /other is not being backfilled/);
  // Nor does a top-level src/ file count as a feature.
  commit(T, 'chore: an entry file', { 'src/index.js': 'x\n' });
  const top = runGate(BACKFILL, T, [base]);
  assert.equal(top.code, 0, top.out);
  assert.ok(!top.out.includes('index.js'), top.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: a PR cannot approve itself, nor drop the spec to escape it (E116)', () => {
  for (const how of ['approve', 'delete']) {
    const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
    if (how === 'approve') fs.writeFileSync(path.join(T, 'specs/backfill/billing/spec.md'), backfillSpec(true));
    else fs.rmSync(path.join(T, 'specs/backfill'), { recursive: true });
    commit(T, 'feat: touch billing', { 'src/billing/pay.js': 'pay(2)\n' });
    const r = runGate(BACKFILL, T, [base]);
    assert.equal(r.code, 1, `${how}:\n${r.out}`);
    assert.match(r.out, /FAIL \[backfill\]: billing is being backfilled but its spec is not yet human-approved/, `${how}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // A spec this PR ADDS counts once merged: the feature is not being backfilled yet.
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n' });
  commit(T, 'feat: touch billing and start its backfill', { 'src/billing/pay.js': 'pay(2)\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /billing is not being backfilled \(no specs\/backfill\/billing\/spec\.md on the base\)/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: the frontmatter is read to its end, not cut at a long spec (E116)', () => {
  // No early awk exit: under pipefail a closed pipe (SIGPIPE) would read a long approved spec as unapproved.
  const long = backfillSpec(true) + 'line of prose\n'.repeat(20000);
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': long });
  commit(T, 'feat: touch billing', { 'src/billing/pay.js': 'pay(2)\n' });
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 0, r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: a link where the spec lives on the base is not read as "not backfilled" (E116)', () => {
  // At the spec (or its folder): billing counts as being backfilled, unapproved.
  const { T } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'lib/spec.md': backfillSpec(true) });
  fs.mkdirSync(path.join(T, 'specs/backfill/billing'), { recursive: true });
  fs.symlinkSync('../../../lib/spec.md', path.join(T, 'specs/backfill/billing/spec.md'));
  commit(T, 'docs: link the spec');
  const linked = git(T, 'rev-parse', 'HEAD').toString().trim();
  commit(T, 'feat: touch billing', { 'src/billing/pay.js': 'pay(2)\n' });
  const r = runGate(BACKFILL, T, [linked]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /on the base specs\/backfill\/billing\/spec\.md is a symlink or submodule/);
  fs.rmSync(T, { recursive: true, force: true });
  // Above it: the gate cannot tell which features are backfilled, so every feature change fails —
  // and the PR that puts the real folder back changes no feature, so it passes.
  const { T: U } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'lib/bf/billing/spec.md': backfillSpec(true) });
  fs.mkdirSync(path.join(U, 'specs'));
  fs.symlinkSync('../lib/bf', path.join(U, 'specs/backfill'));
  commit(U, 'docs: link the specs');
  const ul = git(U, 'rev-parse', 'HEAD').toString().trim();
  commit(U, 'feat: touch billing', { 'src/billing/pay.js': 'pay(2)\n' });
  const r2 = runGate(BACKFILL, U, [ul]);
  assert.equal(r2.code, 1, r2.out);
  assert.match(r2.out, /cannot tell whether billing is being backfilled — on the base, specs\/backfill is a symlink or submodule/);
  git(U, 'reset', '-q', '--hard', ul);
  git(U, 'rm', '-q', 'specs/backfill');
  commit(U, 'docs: real specs', { 'specs/backfill/billing/spec.md': backfillSpec(true) });
  assert.equal(runGate(BACKFILL, U, [ul]).code, 0);
  fs.rmSync(U, { recursive: true, force: true });
});

test('backfill gate: a second spelling of src/ or of a backfilled feature fails, once by name (E116)', () => {
  for (const [names, said] of [
    [['Src/billing/x.js', 'Src/billing/y.js'], '  Src/billing and src/billing (one name on macOS and Windows)'],
    [['ſrc/billing/x.js'], '  src/billing and ſrc/billing (one name on macOS and Windows)'],
    [['src/Billing/x.js', 'src/Billing/y.js'], '  src/Billing and src/billing (one name on macOS and Windows)'],
  ]) {
    const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(true) });
    commitIndexOnly(T, 'feat: a second spelling', names);
    const r = runGate(BACKFILL, T, [base]);
    assert.equal(r.code, 1, `${names}:\n${r.out}`);
    assert.equal(r.out.split('\n').filter((l) => l.startsWith(said)).length, 1, `${names}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // A spec folder spelled otherwise on the base is still billing's spec (a Mac reads it so).
  const { T } = renameRepo({ 'src/billing/pay.js': 'pay()\n' });
  commitIndexOnly(T, 'docs: a spec', ['specs/backfill/Billing/spec.md']);
  const b = git(T, 'rev-parse', 'HEAD').toString().trim();
  commit(T, 'feat: touch billing', { 'src/billing/pay.js': 'pay(2)\n' });
  const r = runGate(BACKFILL, T, [b]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /billing is being backfilled but its spec is not yet human-approved/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: a second spelling on the base is not a dead end, and a lone Src/ is src/ (E116 review 1)', () => {
  // The base holds src/Billing/ beside src/billing/, and billing is not approved. Removing every file of
  // one spelling passes; approving first cannot (the twin is still there) — so there is one way out.
  const { T } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  commitIndexOnly(T, 'chore: a second spelling', ['src/Billing/x.js', 'src/Billing/y.js']);
  const twin = git(T, 'rev-parse', 'HEAD').toString().trim();
  git(T, 'rm', '-q', '--cached', 'src/Billing/x.js', 'src/Billing/y.js');
  git(T, 'commit', '-q', '-m', 'chore: one spelling');
  const out = runGate(BACKFILL, T, [twin]);
  assert.equal(out.code, 0, `removing the twin must not be a dead end:\n${out.out}`);
  // Removing only PART of the twin leaves it there, and is a change to billing.
  git(T, 'reset', '-q', '--hard', twin);
  git(T, 'rm', '-q', '--cached', 'src/Billing/x.js');
  git(T, 'commit', '-q', '-m', 'chore: half');
  assert.equal(runGate(BACKFILL, T, [twin]).code, 1);
  fs.rmSync(T, { recursive: true, force: true });
  // A lone Src/ clashes with nothing: the approval PR passes, and a later change is billing's.
  const U = scaffoldRepo();
  fs.mkdirSync(path.join(U, 'specs/backfill/billing'), { recursive: true });
  fs.writeFileSync(path.join(U, 'specs/backfill/billing/spec.md'), backfillSpec(false));
  git(U, 'add', 'specs');
  commitIndexOnly(U, 'chore: base', ['Src/billing/x.js']);
  const b = git(U, 'rev-parse', 'HEAD').toString().trim();
  fs.writeFileSync(path.join(U, 'specs/backfill/billing/spec.md'), backfillSpec(true));
  git(U, 'add', 'specs');
  git(U, 'commit', '-q', '-m', 'docs: approve billing');
  const r = runGate(BACKFILL, U, [b]);
  assert.equal(r.code, 0, r.out);
  commitIndexOnly(U, 'feat: touch billing', ['Src/billing/y.js']);
  const r2 = runGate(BACKFILL, U, [b]);
  assert.equal(r2.code, 1, r2.out);
  assert.match(r2.out, /billing is being backfilled but its spec is not yet human-approved/);
  fs.rmSync(U, { recursive: true, force: true });
});

test('backfill gate: a file name with a newline does not hide a feature (E116 review 1)', () => {
  // `a<newline>b` sorts before src/. Split into lines, it put every later --raw header where its path
  // should be, and the billing change was never seen.
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  commit(T, 'feat: touch billing', { 'a\nb': 'x\n', '.github/x\ny': 'x\n', 'src/billing/pay.js': 'pay(2)\n' });
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL \[backfill\]: billing is being backfilled/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: specs hidden behind a link on the base still refuses a link under src/ (E116 review 1)', () => {
  // With the specs unreadable, every src/ folder is taken as backfilled for the link check — or a PR
  // that only edits the target of src/billing passes ("no src/<feature> changes").
  const { T } = renameRepo({ 'docs/specs/backfill/billing/spec.md': backfillSpec(false), 'lib/billing/a.js': 'a\n' });
  fs.symlinkSync('docs/specs', path.join(T, 'specs'));
  fs.mkdirSync(path.join(T, 'src'));
  fs.symlinkSync('../lib/billing', path.join(T, 'src/billing'));
  commit(T, 'chore: links');
  const b = git(T, 'rev-parse', 'HEAD').toString().trim();
  commit(T, 'feat: edit billing through the link', { 'lib/billing/a.js': 'b\n' });
  const r = runGate(BACKFILL, T, [b]);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes('  src/billing (symlink)'), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: deleting BOTH spellings of a twin deletes the feature, and is a change to it (E116 review 2)', () => {
  const { T } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  commitIndexOnly(T, 'chore: a second spelling', ['src/Billing/x.js']);
  const twin = git(T, 'rev-parse', 'HEAD').toString().trim();
  git(T, 'rm', '-q', '-r', '--cached', 'src');
  git(T, 'commit', '-q', '-m', 'chore: drop billing');
  const r = runGate(BACKFILL, T, [twin]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /billing is being backfilled but its spec is not yet human-approved/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: a file name that spells a tree record adds no record (E116 review 2)', () => {
  // Split on newlines alone, `notes<newline>100644 blob 0<TAB>src/Billing/y` read as a twin of billing
  // that does not exist — every PR refused, with advice nobody could follow.
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': backfillSpec(false) });
  // Through --cacheinfo: --index-info reads one entry per line, and cannot take a newline in a name.
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: T, input: 'x\n', env: GIT_ENV }).toString().trim();
  git(T, 'update-index', '--add', '--cacheinfo', `100644,${blob},notes\n100644 blob 0\tsrc/Billing/y`);
  git(T, 'commit', '-q', '-m', 'docs: notes');
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /second spelling|src\/Billing/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: a repo with tens of thousands of src/ folders is not refused for its size (E116 review 2)', () => {
  // The folder lists went to awk through the environment, which has a size limit: "Argument list too
  // long", exit 126, on every PR.
  const { T } = renameRepo({ 'specs/backfill/billing/spec.md': backfillSpec(false) });
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: T, input: 'x\n', env: GIT_ENV }).toString().trim();
  const lines = [];
  for (let i = 0; i < 50000; i++) lines.push(`100644 ${blob}\tsrc/feature_module_${String(i).padStart(5, '0')}/index.js\n`);
  execFileSync('git', ['update-index', '--index-info'], { cwd: T, env: GIT_ENV, input: lines.join('') });
  git(T, 'commit', '-q', '-m', 'chore: many folders');
  const base = git(T, 'rev-parse', 'HEAD').toString().trim();
  git(T, 'commit', '-q', '--allow-empty', '-m', 'docs: nothing');
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS \[backfill\]: no src\/<feature> changes/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: an approved spec cannot stand in for an unapproved one whose name folds onto it (E116 review 3)', () => {
  // With a newline written as `?`, `x?y` and `x<newline>y` are one name to the gate. Read by path, the
  // approved `x?y` spec was read twice and the unapproved one never.
  const { T } = renameRepo({ 'README.md': 'x\n' });
  const put = (name, text) => {
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: T, input: text, env: GIT_ENV }).toString().trim();
    git(T, 'update-index', '--add', '--cacheinfo', `100644,${blob},${name}`);
  };
  put('specs/backfill/x?y/spec.md', backfillSpec(true));
  put('specs/backfill/x\ny/spec.md', backfillSpec(false));
  put('src/x\ny/a.js', 'a\n');
  git(T, 'commit', '-q', '-m', 'chore: base');
  const base = git(T, 'rev-parse', 'HEAD').toString().trim();
  put('src/x\ny/a.js', 'b\n');
  git(T, 'commit', '-q', '-m', 'feat: touch it');
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /is being backfilled but its spec is not yet human-approved/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: with the specs hidden, the refusal says every src/ folder is checked (E116 review 3)', () => {
  // A link in a folder no feature owns fails too; the message says why and how to get out.
  const { T } = renameRepo({ 'docs/specs/backfill/billing/spec.md': backfillSpec(true), 'lib/a.js': 'a\n', 'src/other/o.js': 'o\n' });
  fs.symlinkSync('docs/specs', path.join(T, 'specs'));
  fs.symlinkSync('../../lib/a.js', path.join(T, 'src/other/l'));
  commit(T, 'chore: links');
  const b = git(T, 'rev-parse', 'HEAD').toString().trim();
  git(T, 'rm', '-q', 'specs');
  commit(T, 'docs: real specs', { 'specs/backfill/billing/spec.md': backfillSpec(true) });
  const r = runGate(BACKFILL, T, [b]);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes('  src/other/l (symlink)'), r.out);
  assert.match(r.out, /On the base, specs is a symlink or submodule, so the gate cannot tell which/);
  git(T, 'rm', '-q', 'src/other/l');
  git(T, 'commit', '-q', '-m', 'chore: drop the link for now');
  assert.equal(runGate(BACKFILL, T, [b]).code, 0);
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill gate: every character APFS folds into ASCII is folded (E116 reviews 4 and 5)', () => {
  // On a Mac each of these IS the ASCII feature folder; on Linux CI it is another folder, never
  // backfilled. All 13 characters whose full case fold (then NFD) is ASCII alone, from Unicode's tables.
  for (const [feature, twin] of [
    ['kiosk', 'Kiosk'], ['class', 'claß'], ['class', 'claẞ'], ['specs', 'ſpecs'],
    ['staff', 'staﬀ'], ['fifo', 'ﬁfo'], ['flat', 'ﬂat'], ['office', 'oﬃce'],
    ['waffle', 'waﬄe'], ['stop', 'ﬅop'], ['stop', 'ﬆop'], ['a;b', 'a;b'], ['a`b', 'a`b'],
  ]) {
    const { T, base } = renameRepo({ [`src/${feature}/a.js`]: 'a\n', [`specs/backfill/${feature}/spec.md`]: backfillSpec(false) });
    commitIndexOnly(T, 'feat: a second spelling', [`src/${twin}/b.js`]);
    const r = runGate(BACKFILL, T, [base]);
    assert.equal(r.code, 1, `${twin}:\n${r.out}`);
    assert.ok(r.out.includes(' (one name on macOS and Windows)'), `${twin}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('backfill gate: a repeated verified: key is read as YAML reads it, the last one wins (E116 review 6)', () => {
  // Any spelling YAML may take for the key counts as a later line (review 7); the last must be exactly
  // `verified: true`, the key in lowercase.
  for (const [first, then, code] of [
    ['verified: true', 'verified: false', 1], ['verified: false', 'verified: true', 0],
    ['verified: true', '"verified": false', 1], ['verified: true', "'verified': false", 1],
    ['verified: true', 'verified : false', 1], ['verified: false', 'VERIFIED: true', 1],
    ['feature: billing', 'verified: True', 0], ['feature: billing', 'Verified: true', 1],
  ]) {
    const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': `---\n${first}\n${then}\n---\n# billing\n` });
    commit(T, 'feat: touch billing', { 'src/billing/pay.js': 'pay(2)\n' });
    const r = runGate(BACKFILL, T, [base]);
    assert.equal(r.code, code, `${first} then ${then}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('backfill gate: a spec whose frontmatter never closes is not approved by a body line (E116 review 5)', () => {
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n', 'specs/backfill/billing/spec.md': '---\nfeature: billing\n# billing\nverified: true\n' });
  commit(T, 'feat: touch billing', { 'src/billing/pay.js': 'pay(2)\n' });
  const r = runGate(BACKFILL, T, [base]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /billing is being backfilled but its spec is not yet human-approved/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Each git step that fails says what to change: the checkout setting, and, where only a git older than
// 2.38 runs the step, the newer git that skips it (E116, #384). A fake git fails one step: `case` lines
// for "$*", the first match wins, and anything else runs the real git.
test('backfill gate: a git step that fails says what to change (E116, #384)', () => {
  const { T, base } = renameRepo({ 'src/billing/pay.js': 'pay()\n' });
  commit(T, 'feat: touch billing', { 'src/billing/pay.js': 'pay(2)\n' });
  const real = execFileSync('bash', ['-c', 'command -v git']).toString().trim();
  // Every step reads commits already on disk, so a failure means an object is missing: a fresh checkout.
  const FIX = /— check the code out again, fresh and with full history \(GitHub: actions\/checkout with fetch-depth: 0; GitLab: GIT_DEPTH: "0"\), then run again\./;
  const NEWER = /Git 2\.38 or newer on the runner builds the merge instead and skips this step\./;
  const cases = [
    { fake: [`ls-tree*${base}*) exit 128 ;;`], says: /FAIL \[backfill\]: git could not read the tree of '[0-9a-f]{40}', so the gate cannot tell which features are being backfilled — /, older: false },
    // The tree the PR makes is the merge's (#783), named by its id: every ls-tree but the base's fails.
    { fake: [`ls-tree*${base}*) ;;`, 'ls-tree*) exit 128 ;;'], says: /FAIL \[backfill\]: git could not read the tree this PR makes, so the gate cannot check src\/ for links — /, older: false },
    { fake: ['"diff --no-renames --raw"*) exit 128 ;;'], says: /FAIL \[backfill\]: git could not list what this branch changes in '[0-9a-f]{40}' — /, older: false },
    // The same line as contract-check's (#380): a merge git could not build is a damaged clone too.
    { fake: ['merge-tree*) exit 2 ;;'], says: /FAIL \[backfill\]: git could not build the merge of this branch into [0-9a-f]{40} \(git merge-tree exit 2\) — /, older: false },
    // merge-tree exit 129 is a git older than 2.38: the gate reads the merge base instead.
    { fake: ['merge-tree*) exit 129 ;;', '*diff-filter=D*) exit 128 ;;'], says: /FAIL \[backfill\]: git could not list what '[0-9a-f]{40}' removed since the branch split off — /, older: true },
    { fake: ['merge-tree*) exit 129 ;;', '"diff --no-renames --name-status"*) exit 128 ;;'], says: /FAIL \[backfill\]: git could not list what this branch changes since it split off from '[0-9a-f]{40}' — /, older: true },
  ];
  for (const c of cases) {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakegit-'));
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nREAL="${real}"\ncase "$*" in\n${c.fake.join('\n')}\nesac\nexec "$REAL" "$@"\n`, { mode: 0o755 });
    const r = runGate(BACKFILL, T, [base], { PATH: `${bin}:${process.env.PATH}` });
    fs.rmSync(bin, { recursive: true, force: true });
    assert.equal(r.code, 1, `${c.fake}:\n${r.out}`);
    assert.match(r.out, c.says, r.out);
    assert.match(r.out, FIX, r.out);
    if (c.older) assert.match(r.out, NEWER, r.out);
    else assert.doesNotMatch(r.out, NEWER, r.out);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

test('backfill-check reads both trees before its first PASS (E116)', () => {
  const src = fs.readFileSync(BACKFILL, 'utf8');
  const code = src.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const pass = code.indexOf('PASS [backfill]');
  for (const read of ['git ls-tree -r -z --full-tree "$BASE"', 'git ls-tree -r -z --full-tree "${DIFF_TO:-HEAD}"']) {
    assert.ok(code.indexOf(read) >= 0 && code.indexOf(read) < pass, `${read} before the first PASS`);
  }
  assert.match(code, /git cat-file blob "\$oid"/, 'the spec is read from the base, by the object id its tree names');
  assert.doesNotMatch(code, /\[ -f "\$spec" \]/, 'never from the working tree');
});

// ---------- base resolution with no explicit base (issue #161) ----------
// CI always passes the base; a local run does not. Defaulting to a hardcoded `origin/main` diffs the
// wrong range (or nothing at all) on a repo whose trunk is `develop`/`master`.

// A code repo CLONED from an origin whose default branch is `trunk`, so origin/HEAD points at it —
// the shape scaffoldRepo() cannot produce (it has no remote).
function scaffoldClonedRepo(trunk) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-origin-'));
  git(src, 'init', '-q');
  git(src, 'config', 'user.name', 'alice');
  git(src, 'config', 'user.email', 'alice@corp.io');
  fs.writeFileSync(path.join(src, 'a.txt'), '1');
  git(src, 'add', '-A');
  git(src, 'commit', '-q', '-m', 'seed');
  git(src, 'branch', '-q', '-M', trunk);
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-checks-'));
  fs.rmSync(T, { recursive: true, force: true });
  git(os.tmpdir(), 'clone', '-q', src, T);
  git(T, 'config', 'user.name', 'alice');
  git(T, 'config', 'user.email', 'alice@corp.io');
  git(T, 'checkout', '-q', '-b', 'feature');
  return { T, src };
}

test('contract-check gate: with no base argument it diffs the remote default branch, not origin/main', () => {
  const { T, src } = scaffoldClonedRepo('develop');
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../nowhere' }),
  });
  const r = runGate(CONTRACT, T, []); // no base: must resolve origin/HEAD -> origin/develop
  // A first spec pointing nowhere FAILs (E119) — and the FAIL names the base it read, which is the point.
  assert.match(r.out, /no base given — diffing against 'origin\/develop'/);
  assert.match(r.out, /no link\.md on origin\/develop names a Product/, `a develop-trunk repo must be diffable without naming the base:\n${r.out}`);
  assert.doesNotMatch(r.out, /origin\/main/);
  assert.match(r.out, /diff touches the contract surface/);
  fs.rmSync(src, { recursive: true, force: true });
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link gate: SDLC_BASE still wins over the auto-detected default branch', () => {
  const { T, src } = scaffoldClonedRepo('develop');
  commit(T, 'feat: unlinked change', { 'src/thing.js': 'x' });
  const r = runGate(SPEC_LINK, T, [], { SDLC_BASE: 'origin/nope' });
  assert.equal(r.code, 1);
  assert.match(r.out, /base ref 'origin\/nope' not found/);
  assert.doesNotMatch(r.out, /no base given/);
  fs.rmSync(src, { recursive: true, force: true });
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a DANGLING origin/HEAD falls through to the next candidate', () => {
  // Trunk renamed master -> main: an old clone keeps origin/HEAD -> origin/master, and a prune removes
  // the ref it names. symbolic-ref still SUCCEEDS, so a fallback that only fires on failure would fail
  // the gate closed on a fully-fetched repo — for a base the developer never named.
  const { T, src } = scaffoldClonedRepo('master');
  git(T, 'update-ref', 'refs/remotes/origin/main', 'origin/master');
  git(T, 'update-ref', '-d', 'refs/remotes/origin/master');
  commit(T, 'feat: consume the contract', { 'src/api.js': 'x' });
  const r = runGate(CONTRACT, T, []);
  assert.equal(r.code, 0, `a dangling origin/HEAD must not fail a diffable repo:\n${r.out}`);
  assert.match(r.out, /no base given — diffing against 'origin\/main'/);
  fs.rmSync(src, { recursive: true, force: true });
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a configured default_branch outranks the remote default (the CLI order)', () => {
  // `.sdlc/hub.json`'s default_branch is what the CLI resolves first (cli/productcommit.mjs) — it is how a
  // team overrides a stale origin/HEAD, so a gate that ignored it would diff a different range than
  // every `yad` command on the same repo.
  const { T, src } = scaffoldClonedRepo('develop');
  git(T, 'update-ref', 'refs/remotes/origin/main', 'origin/develop');
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, '.sdlc/hub.json'), JSON.stringify({ default_branch: 'main' }, null, 2));
  commit(T, 'feat: consume the contract', { 'src/api.js': 'x' });
  const r = runGate(CONTRACT, T, []);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /no base given — diffing against 'origin\/main'/); // not origin/develop
  fs.rmSync(src, { recursive: true, force: true });
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: default_branch is read even when the JSON puts it across lines', () => {
  // A key and its value on separate lines is legal JSON. A per-line match silently misses it, and
  // "silently misses the configured branch" means diffing whatever origin/HEAD happens to name.
  const { T, src } = scaffoldClonedRepo('develop');
  git(T, 'update-ref', 'refs/remotes/origin/main', 'origin/develop');
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, '.sdlc/hub.json'), '{\n  "default_branch":\n    "main"\n}\n');
  commit(T, 'feat: consume the contract', { 'src/api.js': 'x' });
  const r = runGate(CONTRACT, T, []);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /no base given — diffing against 'origin\/main'/);
  fs.rmSync(src, { recursive: true, force: true });
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a product lock split across lines still parses (it must not FAIL as broken)', () => {
  const T = scaffoldRepo();
  const hash = 'c'.repeat(64);
  fs.mkdirSync(path.join(T, 'product/epics/EP-demo/.sdlc'), { recursive: true });
  fs.writeFileSync(
    path.join(T, 'product/epics/EP-demo/.sdlc/contract-lock.json'),
    `{\n  "hash":\n    "sha256:${hash}"\n}\n`,
  );
  commit(T, 'feat: widen API\n\nContract-Change: yes', storySlice('EP-demo-S01', hash));
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, `a formatting choice must not read as a broken lock:\n${r.out}`);
  assert.match(r.out, /hash matches the product lock/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('commit-message gate: an EMPTY base argument counts as no base, like every other gate', () => {
  const T = scaffoldRepo();
  const r = runGate(path.join(CHECKS, 'commit-message.sh'), T, ['--profile', 'code', '']);
  assert.match(r.out, /no base given — diffing against 'origin\/main'/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: with no remote at all the base falls back to origin/main and fails closed', () => {
  const T = scaffoldRepo(); // no remote, so origin/HEAD does not resolve
  const r = runGate(CONTRACT, T, []);
  assert.equal(r.code, 1, 'an unresolvable auto-detected base must never green-light');
  assert.match(r.out, /no base given — diffing against 'origin\/main'/);
  assert.match(r.out, /base ref 'origin\/main' not found/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- phase-6 thread gates: product-repo resolution (issue #149) ----------
// All three read the owning epic through link.md's `product-repo`. Both the ABSOLUTE and the RELATIVE
// form must reach the Product — an unresolvable path degrades each gate to a PASS-with-note, i.e. it stops
// gating without saying so.
const LINEAGE = path.join(CHECKS, 'lineage-check.sh');
const EPIC_OPEN = path.join(CHECKS, 'epic-open.sh');
const DEBT = path.join(CHECKS, 'reconcile-debt-check.sh');

// A Product with one epic. `fm` goes into epic.md frontmatter; `stories` maps story id -> status.
function seedProductEpic(productConfig, epic, { fm = {}, stories = {}, debt = null } = {}) {
  const dir = path.join(productConfig, 'epics', epic);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'epic.md'), linkMd({ epic, ...fm }) + `\n# ${epic}\n`);
  for (const [id, status] of Object.entries(stories)) {
    fs.mkdirSync(path.join(dir, 'stories'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'stories', `${id}.md`), linkMd({ story: id, status }) + `\n# ${id}\n`);
  }
  if (debt) {
    fs.mkdirSync(path.join(dir, '.sdlc'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.sdlc/reconcile-debt.json'), JSON.stringify(debt));
  }
  return dir;
}

// A code-repo commit whose Task trailer links a story pointing at `productRepo`.
const linkedCommit = (T, productRepo, epic = 'EP-demo') => commit(
  T, 'feat: add thing\n\nTask: EP-demo-S01-T01',
  {
    'src/thing.js': 'x',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic, 'product-repo': productRepo }),
  },
);

// The invariant is that all four Product-reading gates resolve `product-repo` IDENTICALLY — a value one
// gate can reach must be reachable from every gate, or the unreachable ones degrade to a
// PASS-with-note and silently stop gating (issue #149). So this is a matrix, not four bespoke cases:
// every gate × every path form a link.md in the wild can carry, each fixture rigged so the gate FAILs
// iff it actually read the Product.
//
// `link-relative` is the canonical form yad-spec writes; `root-relative` is what contract-check
// historically resolved, so link.md files authored against it must keep working; `unfenced` is a
// pre-frontmatter link.md, which the whole-file `sed` used to read and the frontmatter reader alone
// would silently see as empty.
const GATES = [
  {
    name: 'lineage-check',
    script: LINEAGE,
    seed: (productConfig) => seedProductEpic(productConfig, 'EP-demo', { fm: { kind: 'change' } }), // type change, no parent
    expect: /is type:change but declares no 'parent:'/,
  },
  {
    name: 'epic-open',
    script: EPIC_OPEN,
    seed: (productConfig) => seedProductEpic(productConfig, 'EP-demo', { stories: { 'EP-demo-S01': 'shipped' } }), // sealed
    expect: /targets SEALED epic EP-demo/,
  },
  {
    name: 'reconcile-debt',
    script: DEBT,
    seed: (productConfig) => {
      seedProductEpic(productConfig, 'EP-root');
      seedProductEpic(productConfig, 'EP-demo', { fm: { kind: 'change', parent: 'EP-root' } });
      seedProductEpic(productConfig, 'EP-fix', { fm: { kind: 'hotfix', parent: 'EP-root' }, debt: [{ status: 'open' }] });
    },
    expect: /carries OPEN hotfix debt/,
  },
  {
    name: 'contract-check',
    script: CONTRACT,
    seed: (productConfig) => seedProductLock(productConfig, 'EP-demo', 'b'.repeat(64), '.'),
    // contract-check needs a surface change + the claim trailer; its link.md also pins a hash.
    files: {
      'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    },
    subject: 'feat: widen API\n\nContract-Change: yes',
    extraLink: { 'contract-lock': `sha256:${'a'.repeat(64)}` },
    expect: /still pins/,
  },
];

// Where the Product lives on disk, and what `product-repo:` has to say to reach it from specs/<story>/.
const FORMS = [
  { name: 'absolute', productConfig: (T, out) => out, value: (T, out) => out },
  { name: 'link-relative', productConfig: (T) => path.join(T, 'product'), value: () => '../../product' },
  { name: 'root-relative', productConfig: (T) => path.join(T, 'product'), value: () => 'product' },
  { name: 'unfenced link.md', productConfig: (T) => path.join(T, 'product'), value: () => '../../product', unfenced: true },
];

// ---------- product-checkout.sh (E120) ----------
const PRODUCT_CHECKOUT = path.join(ROOT, 'skills/yad-checks/templates/checks/product-checkout.sh');
// A Product git repo to clone from (file://), holding one epic.
function productSource() {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-product-src-'));
  git(src, 'init', '-q');
  git(src, 'config', 'user.name', 'p');
  git(src, 'config', 'user.email', 'p@corp.io');
  fs.mkdirSync(path.join(src, 'epics/EP-demo'), { recursive: true });
  fs.writeFileSync(path.join(src, 'epics/EP-demo/epic.md'), '# demo\n');
  git(src, 'add', '-A');
  git(src, 'commit', '-q', '-m', 'seed');
  git(src, 'branch', '-q', '-M', 'main');
  return src;
}
const recordFor = (url, p, branch = 'main') => JSON.stringify({ git_url: url, path: p, default_branch: branch }, null, 2) + '\n';
// product-checkout reads which CI it is in (#345): a run of the suite inside CI must not change what these
// tests see, so each run starts from "not in CI" and a test names the CI it wants.
const CI_CLEAN = { GITHUB_ACTIONS: '', GITLAB_CI: '', YAD_PR_FORK: '', GITHUB_ACTOR: '', CI_PROJECT_ID: '', CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '', CI_MERGE_REQUEST_PROJECT_ID: '' };
const runCheckout = (cwd, args, env = {}) => runGate(PRODUCT_CHECKOUT, cwd, args, { ...CI_CLEAN, ...env });

test('product-checkout: clones the Product where the base record says, only with the secret (E120)', () => {
  const src = productSource();
  const { T, base } = renameRepo({ '.sdlc/product-link.json': recordFor(`file://${src}`, '.yad/product') });
  // No secret: nothing is cloned, the gates defer.
  const none = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: '' });
  assert.equal(none.code, 0, none.out);
  assert.match(none.out, /no YAD_PRODUCT_TOKEN secret — the Product is not checked out/);
  assert.ok(!fs.existsSync(path.join(T, '.yad/product')));
  // With it: cloned, and a second run leaves it alone.
  const r = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: 't0ken' });
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.existsSync(path.join(T, '.yad/product/epics/EP-demo/epic.md')), r.out);
  assert.doesNotMatch(r.out, /t0ken/);
  assert.match(runCheckout(T, [base], { YAD_PRODUCT_TOKEN: 't0ken' }).out, /already there — it is not replaced/);
  fs.rmSync(T, { recursive: true, force: true });
  fs.rmSync(src, { recursive: true, force: true });
});

test('product-checkout: the record is read from the base, never as the PR leaves it (E120)', () => {
  const src = productSource();
  const planted = productSource();
  const { T, base } = renameRepo({ '.sdlc/product-link.json': recordFor(`file://${src}`, '.yad/product') });
  commit(T, 'chore: point CI elsewhere', { '.sdlc/product-link.json': recordFor(`file://${planted}`, 'mine') });
  const r = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: 't' });
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.existsSync(path.join(T, '.yad/product')) && !fs.existsSync(path.join(T, 'mine')), r.out);
  // No record on the base: nothing to check out, whatever the PR adds.
  const { T: U, base: b2 } = renameRepo({ 'README.md': 'x\n' });
  commit(U, 'chore: add a record', { '.sdlc/product-link.json': recordFor(`file://${planted}`, 'mine') });
  const r2 = runCheckout(U, [b2], { YAD_PRODUCT_TOKEN: 't' });
  assert.equal(r2.code, 0, r2.out);
  assert.match(r2.out, /no \.sdlc\/product-link\.json on .* nothing to check out/);
  assert.ok(!fs.existsSync(path.join(U, 'mine')));
  for (const d of [T, U, src, planted]) fs.rmSync(d, { recursive: true, force: true });
});

test('product-checkout: a path outside the repo, a tracked folder, or a failed clone FAILs (E120)', () => {
  const src = productSource();
  for (const p of ['../escape', '/tmp/abs', '.', '', 'a/../../b', '.git/x', '   ', './', './.', 'a/.git', '.GIT/x']) {
    const { T, base } = renameRepo({ '.sdlc/product-link.json': recordFor(`file://${src}`, p) });
    const r = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: 't' });
    assert.equal(r.code, 1, `${p}:\n${r.out}`);
    // It says what to change (#382). `yad check --fix` writes a missing path but keeps one that is set,
    // and the record is read from the base, so a set path is changed and merged first.
    if (p === '') {
      assert.match(r.out, /names no path — run yad check --fix --push from the Product, on a machine that has this repo cloned and on its default branch; it writes path \.yad\/product to \.sdlc\/product-link\.json there\. Or set path yourself and merge that change first\.$/m, r.out);
    } else {
      assert.match(r.out, /must be a folder inside this repo\. Change path in \.sdlc\/product-link\.json to one, such as \.yad\/product, and merge that change first: this check reads the record from \S+, so changing it in this PR does not help\.$/m, `${p}:\n${r.out}`);
    }
    fs.rmSync(T, { recursive: true, force: true });
  }
  // A path the gate cannot read (an escape, a quote or a backslash in it) is set, so `yad check --fix` keeps it: the
  // fix is to change it, never to run --fix again.
  for (const p of [JSON.stringify('a\\b'), JSON.stringify('a"b'), '".yad\\/product"', '"caf\\u00e9"']) {
    const { T, base } = renameRepo({ '.sdlc/product-link.json': `{"git_url": "file://${src}", "path": ${p}}\n` });
    const r = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: 't' });
    assert.equal(r.code, 1, `${p}:\n${r.out}`);
    assert.match(r.out, /names a path this check cannot read \(it is written with a JSON escape, a quote or a backslash\) — change path in \.sdlc\/product-link\.json to a plain folder such as \.yad\/product, and merge that change first: this check reads the record from \S+\.$/m, `${p}:\n${r.out}`);
    assert.doesNotMatch(r.out, /--fix/, p);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // A folder the repo tracks — on disk (review 2: it read as "already there" and passed) and not.
  for (const onDisk of [true, false]) {
    const { T, base } = renameRepo({ '.sdlc/product-link.json': recordFor(`file://${src}`, 'prod'), 'prod/x.txt': 'tracked\n' });
    if (!onDisk) fs.rmSync(path.join(T, 'prod'), { recursive: true, force: true });
    const tracked = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: 't' });
    assert.equal(tracked.code, 1, `${onDisk}:\n${tracked.out}`);
    assert.match(tracked.out, /'prod' holds files this repo tracks — the Product cannot be checked out there\. Untrack them only if they do not belong in this repo \(git rm -r --cached -- 'prod', and add the folder to \.gitignore\), or change path in \.sdlc\/product-link\.json to an untracked folder such as \.yad\/product and merge that change first \(the record is read from \S+\)\.$/m);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // A git_url written with an escape: the gate reads none, so it checks nothing out and says how to fix it.
  {
    const { T, base } = renameRepo({ '.sdlc/product-link.json': '{"git_url": "https:\\/\\/example.com\\/org\\/p.git", "path": ".yad/product"}\n' });
    const e = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: 't' });
    assert.equal(e.code, 0, e.out);
    assert.match(e.out, /names a git_url this check cannot read \(it is written with a JSON escape, a quote or a backslash\) — the Product is not checked out\.\n {2}Write git_url in \.sdlc\/product-link\.json without escapes, and merge that change first\./);
    assert.ok(!fs.existsSync(path.join(T, '.yad/product')), e.out);
    // Without a token too: the url is the thing to fix first.
    const n = runCheckout(T, [base], {});
    assert.equal(n.code, 0, n.out);
    assert.match(n.out, /names a git_url this check cannot read/);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // A quote in a tracked path is written the shell's way in the command to paste.
  {
    const { T, base } = renameRepo({ '.sdlc/product-link.json': recordFor(`file://${src}`, "it's"), "it's/x.txt": 'tracked\n' });
    const q = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: 't' });
    assert.equal(q.code, 1, q.out);
    assert.ok(q.out.includes("(git rm -r --cached -- 'it'\\''s', and add the folder to .gitignore)"), q.out);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // A plain http url: the token is not sent over it.
  const { T: H, base: bh } = renameRepo({ '.sdlc/product-link.json': recordFor('http://example.com/org/product.git', '.yad/product') });
  const http = runCheckout(H, [bh], { YAD_PRODUCT_TOKEN: 't' });
  assert.equal(http.code, 1, http.out);
  assert.match(http.out, /the token is not sent over plain http\. Set the Product's git_url to the https url, then run yad check --fix --push from the Product, on a machine that has this repo cloned and on its default branch; it rewrites the record there\.$/m);
  fs.rmSync(H, { recursive: true, force: true });
  // A url git cannot clone over https says how to fix it (#382): in the Product, then --fix --push.
  const { T: F, base: bf } = renameRepo({ '.sdlc/product-link.json': recordFor('ftp://example.com/org/product.git', '.yad/product') });
  const ftp = runCheckout(F, [bf], { YAD_PRODUCT_TOKEN: 't' });
  assert.equal(ftp.code, 1, ftp.out);
  assert.match(ftp.out, /has a git_url git cannot clone over https: 'ftp:\/\/example\.com\/org\/product\.git' — set the Product's git_url to an https:\/\/ or git@host:org\/repo form, then run yad check --fix --push from the Product, on a machine that has this repo cloned and on its default branch; it rewrites the record there\.$/m);
  fs.rmSync(F, { recursive: true, force: true });
  // A symlink on the way (tracked by the PR): the clone would land where the link points (review 1).
  const { T: L, base: bl } = renameRepo({ '.sdlc/product-link.json': recordFor(`file://${src}`, '.yad/product') });
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-out-'));
  fs.symlinkSync(out, path.join(L, '.yad'));
  commit(L, 'chore: a link');
  const linked = runCheckout(L, [bl], { YAD_PRODUCT_TOKEN: 't' });
  assert.equal(linked.code, 1, linked.out);
  assert.match(linked.out, /'\.yad' is a symlink/);
  assert.deepEqual(fs.readdirSync(out), []);
  fs.rmSync(L, { recursive: true, force: true });
  fs.rmSync(out, { recursive: true, force: true });
  const { T: U, base: b2 } = renameRepo({ '.sdlc/product-link.json': recordFor(`file://${src}-gone`, '.yad/product') });
  const bad = runCheckout(U, [b2], { YAD_PRODUCT_TOKEN: 't' });
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /FAIL \[product-checkout\]: could not clone the Product/);
  fs.rmSync(U, { recursive: true, force: true });
  fs.rmSync(src, { recursive: true, force: true });
});

// #345: a missing token is a loud WARNING on a PR that could have had it, a note on a fork's (which never
// gets secrets) and outside CI. Never a failure: the gates still defer.
test('product-checkout: #345 a missing token warns loudly in CI, except on a fork or outside CI', () => {
  const src = productSource();
  const { T, base } = renameRepo({ '.sdlc/product-link.json': recordFor(`file://${src}`, '.yad/product') });
  const loud = /WARNING \[product-checkout\]: no YAD_PRODUCT_TOKEN secret — the Product is not checked out/;
  const cases = [
    [{}, false, 'outside CI'],
    [{ GITHUB_ACTIONS: 'true', YAD_PR_FORK: 'false' }, true, 'a GitHub PR from this repo'],
    [{ GITHUB_ACTIONS: 'true', YAD_PR_FORK: 'true' }, false, 'a GitHub PR from a fork'],
    [{ GITLAB_CI: 'true', CI_PROJECT_ID: '7', CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '7', CI_MERGE_REQUEST_PROJECT_ID: '7' }, true, 'a GitLab MR from this project'],
    [{ GITLAB_CI: 'true', CI_PROJECT_ID: '9', CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '9', CI_MERGE_REQUEST_PROJECT_ID: '7' }, false, 'a GitLab MR from a fork, in the fork\'s own pipeline'],
    // A maintainer runs the fork's MR pipeline in the target project, which does get its variables (review 1).
    [{ GITLAB_CI: 'true', CI_PROJECT_ID: '7', CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '9', CI_MERGE_REQUEST_PROJECT_ID: '7' }, true, 'a fork\'s MR run in the target project'],
  ];
  for (const [env, warns, label] of cases) {
    const r = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: '', ...env });
    assert.equal(r.code, 0, `${label}:\n${r.out}`);
    assert.equal(loud.test(r.out), warns, `${label}:\n${r.out}`);
    if (!warns) assert.match(r.out, /note \[product-checkout\]: no YAD_PRODUCT_TOKEN secret/, label);
    // Only GitHub has an annotation.
    assert.equal(/^::warning title=product-checkout::/m.test(r.out), warns && env.GITHUB_ACTIONS === 'true', label);
    assert.ok(!fs.existsSync(path.join(T, '.yad/product')), label);
  }
  assert.match(runCheckout(T, [base], { YAD_PRODUCT_TOKEN: '', GITHUB_ACTIONS: 'true', YAD_PR_FORK: 'true' }).out, /comes from a fork/);
  const bot = runCheckout(T, [base], { YAD_PRODUCT_TOKEN: '', GITHUB_ACTIONS: 'true', YAD_PR_FORK: 'false', GITHUB_ACTOR: 'dependabot[bot]' });
  assert.match(bot.out, /Dependabot secrets only/);
  fs.rmSync(T, { recursive: true, force: true });
  fs.rmSync(src, { recursive: true, force: true });
});

// #345: with a token, one API call reads its expiry date. A fake `curl` first on PATH answers it, and an
// https git_url is mapped to the local Product by a git `insteadOf`, so the clone itself still runs.
function expiryRig({ host = 'github.com', code = '200', head = '', body = '{}', clones = true, userinfo = '' } = {}) {
  const src = productSource();
  const rig = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-expiry-'));
  const url = `https://${userinfo}${host}/org/product.git`;
  fs.writeFileSync(path.join(rig, 'gitconfig'), `[url "file://${clones ? src : `${src}-gone`}"]\n\tinsteadOf = ${url}\n`);
  fs.mkdirSync(path.join(rig, 'bin'));
  fs.writeFileSync(path.join(rig, 'head.txt'), head);
  fs.writeFileSync(path.join(rig, 'body.txt'), body);
  // Writes the canned answer where curl was told to, logs its argv and the header file it was handed.
  fs.writeFileSync(path.join(rig, 'bin/curl'), `#!/usr/bin/env bash
out=""; hdr=""; hfile=""
printf '%s\\n' "$@" > "${rig}/argv.txt"
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift ;;
    -D) hdr="$2"; shift ;;
    -H) case "$2" in @*) hfile="\${2#@}" ;; esac; shift ;;
  esac
  shift
done
[ -z "$hfile" ] || cp "$hfile" "${rig}/sent-header.txt"
cp "${rig}/head.txt" "$hdr"; cp "${rig}/body.txt" "$out"
printf '%s' "${code}"
`, { mode: 0o755 });
  const { T, base } = renameRepo({ '.sdlc/product-link.json': recordFor(url, '.yad/product') });
  const env = { YAD_PRODUCT_TOKEN: 's3cret-t0ken', GIT_CONFIG_GLOBAL: path.join(rig, 'gitconfig'), PATH: `${path.join(rig, 'bin')}:${process.env.PATH}` };
  const done = () => { for (const d of [T, rig, src]) fs.rmSync(d, { recursive: true, force: true }); };
  return { T, base, rig, env, done };
}
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

test('product-checkout: #345 warns 30 days before the token expires (GitHub header), notes it otherwise', () => {
  for (const [days, warns] of [[10, true], [30, true], [90, false]]) {
    const { T, base, rig, env, done } = expiryRig({ head: `HTTP/2 200\r\ngithub-authentication-token-expiration: ${inDays(days)} 10:00:00 UTC\r\n\r\n` });
    const r = runCheckout(T, [base], { ...env, GITHUB_ACTIONS: 'true' });
    assert.equal(r.code, 0, r.out);
    assert.ok(fs.existsSync(path.join(T, '.yad/product/epics/EP-demo/epic.md')), r.out);
    assert.equal(/WARNING \[product-checkout\]: YAD_PRODUCT_TOKEN expires on/.test(r.out), warns, `${days}:\n${r.out}`);
    if (!warns) assert.match(r.out, new RegExp(`note \\[product-checkout\\]: YAD_PRODUCT_TOKEN expires on ${inDays(days)}\\.`));
    // The token rides in a header file, never on curl's command line, and never in the log.
    assert.doesNotMatch(fs.readFileSync(path.join(rig, 'argv.txt'), 'utf8'), /s3cret/);
    assert.match(fs.readFileSync(path.join(rig, 'sent-header.txt'), 'utf8'), /^Authorization: Bearer s3cret-t0ken$/m);
    assert.match(fs.readFileSync(path.join(rig, 'argv.txt'), 'utf8'), /^https:\/\/api\.github\.com\/rate_limit$/m);
    assert.doesNotMatch(r.out, /s3cret/);
    done();
  }
});

test('product-checkout: #345 GitLab reads expires_at with PRIVATE-TOKEN; no date, or no answer, is a note', () => {
  let rig = expiryRig({ host: 'gitlab.example.com', body: `{"id":1,"scopes":["read_repository"],"expires_at":"${inDays(5)}","active":true}` });
  let r = runCheckout(rig.T, [rig.base], { ...rig.env, GITLAB_CI: 'true', CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '1', CI_MERGE_REQUEST_PROJECT_ID: '1' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, new RegExp(`WARNING \\[product-checkout\\]: YAD_PRODUCT_TOKEN expires on ${inDays(5)} \\(in 5 day`));
  assert.doesNotMatch(r.out, /^::warning/m, 'no GitHub annotation on GitLab');
  assert.match(fs.readFileSync(path.join(rig.rig, 'sent-header.txt'), 'utf8'), /^PRIVATE-TOKEN: s3cret-t0ken$/m);
  assert.match(fs.readFileSync(path.join(rig.rig, 'argv.txt'), 'utf8'), /^https:\/\/gitlab\.example\.com\/api\/v4\/personal_access_tokens\/self$/m);
  rig.done();
  rig = expiryRig({ host: 'gitlab.example.com', body: '{"id":1,"expires_at":null}' });
  r = runCheckout(rig.T, [rig.base], { ...rig.env, GITLAB_CI: 'true' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /did not say when YAD_PRODUCT_TOKEN expires/);
  rig.done();
  // A clone-only token may not use GitLab's API: said, and the clone goes on.
  rig = expiryRig({ host: 'gitlab.example.com', code: '403' });
  r = runCheckout(rig.T, [rig.base], { ...rig.env, GITLAB_CI: 'true' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /gitlab\.example\.com would not tell this token its own expiry date \(HTTP 403/);
  rig.done();
  rig = expiryRig({ host: 'gitlab.example.com', code: '500' });
  r = runCheckout(rig.T, [rig.base], { ...rig.env, GITLAB_CI: 'true' });
  assert.match(r.out, /could not read YAD_PRODUCT_TOKEN's expiry date from gitlab\.example\.com \(HTTP 500\); going on with the clone/);
  rig.done();
  // The host decides the API, not the CI it runs in (review 1): a GitLab Product from GitHub Actions...
  rig = expiryRig({ host: 'gitlab.example.com', body: `{"expires_at":"${inDays(3)}"}` });
  r = runCheckout(rig.T, [rig.base], { ...rig.env, GITHUB_ACTIONS: 'true' });
  assert.match(fs.readFileSync(path.join(rig.rig, 'argv.txt'), 'utf8'), /^https:\/\/gitlab\.example\.com\/api\/v4\/personal_access_tokens\/self$/m);
  assert.match(fs.readFileSync(path.join(rig.rig, 'sent-header.txt'), 'utf8'), /^PRIVATE-TOKEN: /m);
  assert.match(r.out, /expires on/);
  rig.done();
  // The clone's user goes with the host too (review 2): `oauth2` for a GitLab Product read from GitHub
  // Actions. A `git` wrapper first on PATH records the header the script hands git, then runs the real one.
  rig = expiryRig({ host: 'gitlab.example.com', body: '{"expires_at":null}' });
  const realGit = execFileSync('bash', ['-c', 'command -v git']).toString().trim();
  fs.writeFileSync(path.join(rig.rig, 'bin/git'), `#!/usr/bin/env bash\n[ -z "\${GIT_CONFIG_VALUE_0:-}" ] || printf '%s\\n' "$GIT_CONFIG_VALUE_0" >> "${rig.rig}/git-header.txt"\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
  r = runCheckout(rig.T, [rig.base], { ...rig.env, GITHUB_ACTIONS: 'true' });
  assert.equal(r.code, 0, r.out);
  const sent = fs.readFileSync(path.join(rig.rig, 'git-header.txt'), 'utf8').match(/Authorization: Basic ([A-Za-z0-9+/=]+)/);
  assert.ok(sent, 'git was given the header');
  assert.match(Buffer.from(sent[1], 'base64').toString(), /^oauth2:s3cret-t0ken$/);
  rig.done();
  // ...and a github.com Product from GitLab CI, with a user in its url that never reaches the API host.
  rig = expiryRig({ host: 'github.com', userinfo: 'x-access-token@', head: `github-authentication-token-expiration: ${inDays(60)} 00:00:00 UTC\r\n` });
  r = runCheckout(rig.T, [rig.base], { ...rig.env, GITLAB_CI: 'true' });
  assert.match(r.out, new RegExp(`expires on ${inDays(60)}\\.`));
  assert.match(fs.readFileSync(path.join(rig.rig, 'argv.txt'), 'utf8'), /^https:\/\/api\.github\.com\/rate_limit$/m);
  assert.match(fs.readFileSync(path.join(rig.rig, 'sent-header.txt'), 'utf8'), /^Authorization: Bearer /m);
  rig.done();
  // GitHub Enterprise Cloud: the API is api.<sub>.ghe.com. A host that names neither platform takes the
  // CI's API, and a port stays on the API url (review 2).
  rig = expiryRig({ host: 'acme.ghe.com', head: `github-authentication-token-expiration: ${inDays(90)} 00:00:00 UTC\r\n` });
  runCheckout(rig.T, [rig.base], { ...rig.env, GITHUB_ACTIONS: 'true' });
  assert.match(fs.readFileSync(path.join(rig.rig, 'argv.txt'), 'utf8'), /^https:\/\/api\.acme\.ghe\.com\/rate_limit$/m);
  rig.done();
  rig = expiryRig({ host: 'git.example.com:8443', body: `{"expires_at":"${inDays(90)}"}` });
  r = runCheckout(rig.T, [rig.base], { ...rig.env, GITLAB_CI: 'true' });
  assert.match(fs.readFileSync(path.join(rig.rig, 'argv.txt'), 'utf8'), /^https:\/\/git\.example\.com:8443\/api\/v4\/personal_access_tokens\/self$/m);
  assert.match(r.out, /expires on/);
  rig.done();
  rig = expiryRig({ host: 'git.example.com' });
  runCheckout(rig.T, [rig.base], { ...rig.env, GITHUB_ACTIONS: 'true' });
  assert.match(fs.readFileSync(path.join(rig.rig, 'argv.txt'), 'utf8'), /^https:\/\/git\.example\.com\/api\/v3\/rate_limit$/m);
  rig.done();
  // Outside CI, a host that names neither platform has no known API: no call at all.
  rig = expiryRig({ host: 'git.example.com' });
  r = runCheckout(rig.T, [rig.base], rig.env);
  assert.equal(r.code, 0, r.out);
  assert.ok(!fs.existsSync(path.join(rig.rig, 'argv.txt')), 'no API call');
  rig.done();
});

test('product-checkout: #345 a token the platform rejects says so — a FAIL when the clone fails, a WARNING when it does not', () => {
  let rig = expiryRig({ code: '401', clones: false });
  let r = runCheckout(rig.T, [rig.base], { ...rig.env, GITHUB_ACTIONS: 'true' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL \[product-checkout\]: could not clone the Product/);
  assert.match(r.out, /github\.com rejected YAD_PRODUCT_TOKEN \(HTTP 401\): it has expired or been revoked/);
  rig.done();
  rig = expiryRig({ code: '401' });
  r = runCheckout(rig.T, [rig.base], { ...rig.env, GITHUB_ACTIONS: 'true' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /WARNING \[product-checkout\]: github\.com rejected YAD_PRODUCT_TOKEN on its API \(HTTP 401\), though the clone worked/);
  rig.done();
});

test('the shipped workflows run product-checkout before each Product-reading gate (E120)', () => {
  const gh = fs.readFileSync(path.join(ROOT, 'skills/yad-checks/templates/github/yad-checks.yml'), 'utf8');
  const gl = fs.readFileSync(path.join(ROOT, 'skills/yad-checks/templates/gitlab/yad-checks.gitlab-ci.yml'), 'utf8');
  for (const gate of ['contract-check', 'lineage-check', 'epic-open', 'reconcile-debt-check']) {
    assert.match(gh, new RegExp(`- run: bash "\\$YAD_CHECKS/product-checkout\\.sh" "origin/\\$YAD_BASE"\\n {8}env: \\{ YAD_BASE: "\\$\\{\\{ github\\.base_ref \\}\\}", YAD_PRODUCT_TOKEN: "\\$\\{\\{ secrets\\.YAD_PRODUCT_TOKEN \\}\\}", YAD_PR_FORK: "\\$\\{\\{ github\\.event\\.pull_request\\.head\\.repo\\.full_name != github\\.repository \\}\\}" \\}\\n {6}- run: bash "\\$YAD_CHECKS/${gate}\\.sh"`), gate);
    assert.match(gl, new RegExp(`- bash "\\$YAD_CHECKS/product-checkout\\.sh" "origin/\\$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"\\n {4}- bash "\\$YAD_CHECKS/${gate}\\.sh"`), gate);
  }
});

for (const g of GATES) {
  test(`${g.name} gate: the base record finds the Product a first spec's link.md cannot (E120)`, () => {
    // The first spec points product-repo at the author's machine. Without the record every gate but
    // contract-check deferred on it (E119 covered only contract-check); with it, each reads the Product
    // CI checked out at the record's path, and sees what is wrong there.
    const T = scaffoldRepo();
    onBase(T, { '.sdlc/product-link.json': productLink('.yad/product') });
    fs.appendFileSync(path.join(T, '.git/info/exclude'), '.yad/\n');
    g.seed(path.join(T, '.yad/product'));
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x',
      ...(g.files || {}),
      'specs/EP-demo-S01/link.md': linkFor(g, '../../../../somewhere/on/my/machine'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    assert.doesNotMatch(r.out, /not reachable|deferred/);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

for (const g of GATES) {
  for (const form of FORMS) {
    test(`${g.name} gate: reaches the Product with a ${form.name} product-repo (issue #149)`, () => {
      const T = scaffoldRepo();
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
      const productConfig = form.productConfig(T, outside);
      g.seed(productConfig);
      const fields = { story: 'EP-demo-S01', epic: 'EP-demo', 'product-repo': form.value(T, outside), ...(g.extraLink || {}) };
      commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
        'src/thing.js': 'x',
        ...(g.files || {}),
        // An unfenced link.md is the pre-frontmatter shape still committed in code repos.
        'specs/EP-demo-S01/link.md': form.unfenced
          ? Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n') + '\n'
          : linkMd(fields),
      });
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `a ${form.name} product-repo must be READ, not deferred to a vacuous PASS:\n${r.out}`);
      assert.match(r.out, g.expect);
      fs.rmSync(outside, { recursive: true, force: true });
      fs.rmSync(T, { recursive: true, force: true });
    });
  }
}

test('contract-check gate: a link.md with no product-repo FAILs by name, not by a /-rooted path', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01' }), // no product-repo at all
  });
  const r = runGate(CONTRACT, T);
  // No base link.md names a Product, so this is a first spec that reaches nothing (E119). It used to
  // defer, and an empty resolution used to interpolate to "/epics/<epic>/…" — a path at the filesystem
  // root, which read as a real location and could match a foreign file on some hosts.
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /is this repo's first spec — no link\.md on main names a Product, and no \.sdlc\/product-link\.json does —\n {2}and it names no product-repo/);
  assert.doesNotMatch(r.out, /\/epics\//);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: says so when the product lock is not reachable', () => {
  const { T, base } = renameRepo({ 'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../nowhere' }) });
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
  });
  const r = runGate(CONTRACT, T, [base]);
  assert.equal(r.code, 0, r.out);
  // A skipped fidelity check used to be indistinguishable from a passed one — which is how a
  // mis-resolved product-repo turned a stale-pin FAIL into a silent PASS.
  assert.match(r.out, /product lock not reachable at .*nowhere.* — fidelity check deferred/);
  fs.rmSync(T, { recursive: true, force: true });
});

// The exemption rule has to hold in every gate that has one, or `chore(x): …` + a Task trailer walks
// past the sealed-epic / orphan-thread / frozen-thread checks while spec-link happily resolves it.
for (const g of GATES.filter((x) => x.name !== 'contract-check')) {
  for (const subject of ['chore(deps): bump x', 'docs: explain x']) {
    test(`${g.name} gate: an exempt commit that CLAIMS a story is still gated (issue #157) — '${subject}'`, () => {
      const T = scaffoldRepo();
      g.seed(path.join(T, 'product'));
      commit(T, `${subject}\n\nTask: EP-demo-S01-T01`, {
        'package.json': '{}',
        'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-demo', 'product-repo': '../../product' }),
      });
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `a maintenance subject must not buy a pass past this gate:\n${r.out}`);
      assert.match(r.out, g.expect);
      fs.rmSync(T, { recursive: true, force: true });
    });

    test(`${g.name} gate: a maintenance commit with no Task trailer stays exempt — '${subject}'`, () => {
      const T = scaffoldRepo();
      g.seed(path.join(T, 'product'));
      commit(T, subject, { 'package.json': '{}' });
      const r = runGate(g.script, T);
      assert.equal(r.code, 0, r.out);
      // The exempt PASS, not the "deferring to spec-link" note an unlisted type gets: the four gates
      // share one list, so a type spec-link waives is waived here too. reconcile-debt says nothing
      // about a commit it skips, exempt or not, so only its exit code can be checked.
      if (g.name !== 'reconcile-debt') assert.ok(r.out.includes(`'${subject}' — maintenance commit, no Task trailer (exempt)`), r.out);
      fs.rmSync(T, { recursive: true, force: true });
    });
  }
}

// ---------- E117: the PR does not choose where the Product is read from ----------
// link.md is a file the PR's own author writes. Before E117 a PR could point `product-repo` at nothing
// (a deferral, so a PASS) or at a folder it committed itself (a hand-made lock, "hash matches"). Each gate
// gets two Products: `seed` is the real one, rigged so the gate FAILs iff it read it; `clean` is what an
// author would plant, which would PASS. A FAIL with `seed`'s message proves the real one was read.
const CLEAN = {
  'lineage-check': (productConfig) => seedProductEpic(productConfig, 'EP-demo'), // a genesis feature epic
  'epic-open': (productConfig) => seedProductEpic(productConfig, 'EP-demo', { stories: { 'EP-demo-S01': 'in-progress' } }),
  'reconcile-debt': (productConfig) => seedProductEpic(productConfig, 'EP-demo'),
  'contract-check': (productConfig) => seedProductLock(productConfig, 'EP-demo', 'a'.repeat(64), '.'), // matches the pin
};

// Commit on the base branch, then start `feature` again from it.
function onBase(T, files) {
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: seed the base', files);
  git(T, 'checkout', '-q', '-B', 'feature');
}

// Write a Product as files under <T>/<dir> (to be committed, unlike <T>/product). `settings` adds
// the `.sdlc/hub.json` every Product commits — what makes a tracked folder a monorepo's Product.
// `names` picks which settings names it tracks (E122: a Product is found by either, both until v5).
function productFiles(T, dir, seed, { settings = false, names = ['hub.json'] } = {}) {
  seed(path.join(T, dir));
  if (settings) {
    fs.mkdirSync(path.join(T, dir, '.sdlc'), { recursive: true });
    for (const n of names) fs.writeFileSync(path.join(T, dir, '.sdlc', n), '{}\n');
  }
  return dir;
}

const linkFor = (g, productRepo) => linkMd({ story: 'EP-demo-S01', epic: 'EP-demo', 'product-repo': productRepo, ...(g.extraLink || {}) });

for (const g of GATES) {
  const clean = CLEAN[g.name];

  test(`${g.name} gate: a Product this PR commits is refused, never read (E117)`, () => {
    // `-p` too (review 1): `cd -P -p` read the name as an option, and the walk took the folder as untracked.
    for (const dir of ['fake', '-p']) {
      const T = scaffoldRepo();
      productFiles(T, dir, clean);
      commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
        'src/thing.js': 'x',
        ...(g.files || {}),
        'specs/EP-demo-S01/link.md': linkFor(g, `../../${dir}`),
      });
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `${dir}: a planted Product must not be read:\n${r.out}`);
      assert.ok(r.out.includes(`product-repo resolves to '${dir}', which holds files this repo tracks, but main does not track '${dir}/.sdlc/product.json' (or the older hub.json) there, so it is not a Product kept in this repo`), r.out);
      assert.doesNotMatch(r.out, /hash matches|not reachable/);
      fs.rmSync(T, { recursive: true, force: true });
    }
  });

  test(`${g.name} gate: a story new in this PR reads product-repo from a sibling link.md on the base (E117 review 1)`, () => {
    // Where the Product lives is a fact about the repo. A made-up story ID pointing at nothing deferred.
    const T = scaffoldRepo();
    g.seed(path.join(T, 'product'));
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../product') });
    const files = Object.fromEntries(Object.entries(g.files || {}).map(([k, v]) => [k.replace('EP-demo-S01', 'EP-demo-S02'), v]));
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S02-T01', {
      'src/thing.js': 'x',
      ...files,
      'specs/EP-demo-S02/link.md': linkFor(g, '../../nowhere'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, `the sibling's value must be read:\n${r.out}`);
    assert.match(r.out, g.expect);
    assert.ok(r.out.includes("specs/EP-demo-S02/link.md names product-repo '../../nowhere', but specs/EP-demo-S01/link.md on main says '../../product'"), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: one force-added file under an ignored Product is refused, not read as a monorepo (E117 review 1)`, () => {
    const T = scaffoldRepo();
    g.seed(path.join(T, 'product')); // the real one, ignored through .git/info/exclude
    git(T, 'checkout', '-q', 'main');
    fs.mkdirSync(path.join(T, 'product/epics/EP-demo/stories'), { recursive: true });
    fs.writeFileSync(path.join(T, 'product/epics/EP-demo/stories/EP-demo-S09.md'), linkMd({ story: 'EP-demo-S09', status: 'draft' }));
    git(T, 'add', '-f', 'product/epics/EP-demo/stories/EP-demo-S09.md');
    git(T, 'commit', '-q', '-m', 'chore: sneak one file in');
    git(T, 'checkout', '-q', '-B', 'feature');
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x',
      ...(g.files || {}),
      'specs/EP-demo-S01/link.md': linkFor(g, '../../product'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes("product-repo resolves to 'product', which holds files this repo tracks, but main does not track 'product/.sdlc/product.json' (or the older hub.json) there"), r.out);
    assert.match(r.out, /git rm -r --cached 'product'/);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a PR that re-points product-repo is read from the base value (E117)`, () => {
    const T = scaffoldRepo();
    g.seed(path.join(T, 'product'));
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../product') });
    // Somewhere that is not there (a deferral, a PASS), and an untracked Product that would pass.
    for (const target of ['../../nowhere', '../../other']) {
      git(T, 'checkout', '-q', '-B', 'feature', 'main');
      clean(path.join(T, 'other'));
      fs.appendFileSync(path.join(T, '.git/info/exclude'), '/other/\n');
      commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
        'src/thing.js': `x${target}`,
        ...(g.files || {}),
        'specs/EP-demo-S01/link.md': linkFor(g, target),
      });
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `${target}: the base value must still be read:\n${r.out}`);
      assert.match(r.out, g.expect);
      assert.ok(r.out.includes(`specs/EP-demo-S01/link.md names product-repo '${target}', but specs/EP-demo-S01/link.md on main says '../../product' — the Product is read from the base value; a new one counts once it merges.`), r.out);
    }
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a monorepo Product is read as it stands on the base, not as the PR leaves it (E117)`, () => {
    // The Product and the code in ONE git repo: the Product folder is tracked, so the PR could edit it.
    const T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true });
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product') });
    fs.rmSync(path.join(T, 'our-product'), { recursive: true, force: true });
    productFiles(T, 'our-product', clean);
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, `the base's Product must be read, not the PR's edit of it:\n${r.out}`);
    assert.match(r.out, g.expect);
    assert.match(r.out, /the Product at 'our-product' is kept in this repo, so it is read as it stands on main, not as this PR leaves it/);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a monorepo Product is never swapped for YAD_LOCAL_PRODUCT (#597)`, () => {
    // A Product kept on the base is read from the base, as in CI, even when a local run names a copy.
    const T = scaffoldRepo();
    const local = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-local-product-'));
    productFiles(T, 'our-product', g.seed, { settings: true });
    productFiles(local, 'p', clean);
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product') });
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    const r = runGate(g.script, T, ['main'], { CI: '', GITHUB_ACTIONS: '', GITLAB_CI: '', YAD_LOCAL_PRODUCT: path.join(local, 'p') });
    assert.equal(r.code, 1, `the base's Product must be read, not the local copy:\n${r.out}`);
    assert.match(r.out, g.expect);
    assert.doesNotMatch(r.out, /wrote out for this run/);
    fs.rmSync(T, { recursive: true, force: true });
    fs.rmSync(local, { recursive: true, force: true });
  });

  test(`${g.name} gate: a monorepo Product marked export-ignore is still read from the base (E117 review 1)`, () => {
    // `git archive` drops what .gitattributes marks export-ignore; the Product came out empty.
    const T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true });
    fs.writeFileSync(path.join(T, '.gitattributes'), 'our-product export-ignore\n');
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product') });
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a PR that deletes or moves a kept Product still reads it from the base (E117 review 2)`, () => {
    // Whether the Product is kept in this repo is asked of the base: the disk is the PR's.
    for (const how of ['rm', 'mv']) {
      const T = scaffoldRepo();
      productFiles(T, 'our-product', g.seed, { settings: true });
      onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product') });
      if (how === 'rm') git(T, 'rm', '-r', '-q', 'our-product');
      else git(T, 'mv', 'our-product', 'our-product-archive');
      commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `${how}:\n${r.out}`);
      assert.match(r.out, g.expect, how);
      fs.rmSync(T, { recursive: true, force: true });
    }
  });

  test(`${g.name} gate: a PR's .gitattributes cannot change how the base Product is written out (E117 review 2)`, () => {
    // checkout-index takes attributes from the work tree; CRLF made `---\r` no fence, UTF-16 made it all
    // unreadable. The throwaway index holds paths from inside epics/ (`EP-demo/…`), which is what the
    // second pattern names — scoped so this PR's own files still stage.
    for (const attrs of ['*.md text eol=crlf\n', 'EP-demo/** working-tree-encoding=UTF-16\n']) {
      const T = scaffoldRepo();
      productFiles(T, 'our-product', g.seed, { settings: true });
      onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product') });
      commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', '.gitattributes': attrs, ...(g.files || {}) });
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `${attrs}${r.out}`);
      assert.match(r.out, g.expect, attrs);
      fs.rmSync(T, { recursive: true, force: true });
    }
  });

  test(`${g.name} gate: a symlink or submodule inside the base Product is refused by name (E117 review 2)`, () => {
    for (const kind of ['symlink', 'submodule']) {
      const T = scaffoldRepo();
      productFiles(T, 'our-product', g.seed, { settings: true });
      fs.writeFileSync(path.join(T, 'elsewhere.txt'), 'x\n');
      if (kind === 'symlink') fs.symlinkSync(path.join(T, 'elsewhere.txt'), path.join(T, 'our-product/epics/link'));
      onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product') });
      if (kind === 'submodule') {
        git(T, 'checkout', '-q', 'main');
        const head = git(T, 'rev-parse', 'HEAD').toString().trim();
        git(T, 'update-index', '--add', '--cacheinfo', `160000,${head},our-product/epics/sub`);
        git(T, 'commit', '-q', '-m', 'chore: add a submodule');
        git(T, 'checkout', '-q', '-B', 'feature');
      }
      commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `${kind}:\n${r.out}`);
      assert.ok(r.out.includes(`'our-product/epics/${kind === 'symlink' ? 'link' : 'sub'}' on main is a symlink or a submodule`), `${kind}:\n${r.out}`);
      fs.rmSync(T, { recursive: true, force: true });
    }
  });

  test(`${g.name} gate: a new story takes a sibling of its own epic, and one that resolves (E117 review 2)`, () => {
    // One stale link.md anywhere on the base used to hand every new story a deferral.
    const T = scaffoldRepo();
    g.seed(path.join(T, 'product'));
    onBase(T, {
      'specs/EP-aaa-S01/link.md': linkMd({ story: 'EP-aaa-S01', epic: 'EP-aaa', 'product-repo': '../../old-product' }),
      'specs/EP-demo-S01/link.md': linkFor(g, '../../product'),
    });
    const files = Object.fromEntries(Object.entries(g.files || {}).map(([k, v]) => [k.replace('EP-demo-S01', 'EP-demo-S02'), v]));
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S02-T01', { 'src/thing.js': 'x', ...files, 'specs/EP-demo-S02/link.md': linkFor(g, '../../nowhere') });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    assert.ok(r.out.includes("but specs/EP-demo-S01/link.md on main says '../../product'"), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a Product written with CRLF line ends is still read (E117 review 2)`, () => {
    const T = scaffoldRepo();
    const productConfig = path.join(T, 'product');
    g.seed(productConfig);
    const crlf = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) crlf(p);
        else fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/\r?\n/g, '\r\n'));
      }
    };
    crlf(productConfig);
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '../../product') });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a Product the base keeps is read whatever product-repo says (E117 review 3)`, () => {
    // Spelled past the repo's own folder name, another machine's absolute path, or nowhere on a first
    // spec: the text cannot be folded to the kept Product, and a PR that deletes it leaves no disk to walk.
    for (const value of ['past-root', '/Users/someone/work/repo/our-product', '../../nowhere']) {
      const T = scaffoldRepo();
      productFiles(T, 'our-product', g.seed, { settings: true });
      const v = value === 'past-root' ? `../../../${path.basename(T)}/our-product` : value;
      const first = value === '../../nowhere'; // the repo's first spec: no link.md on the base at all
      onBase(T, first ? {} : { 'specs/EP-demo-S01/link.md': linkFor(g, v) });
      git(T, 'rm', '-r', '-q', 'our-product');
      commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
        'src/thing.js': 'x', ...(g.files || {}), ...(first ? { 'specs/EP-demo-S01/link.md': linkFor(g, v) } : {}),
      });
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `${value}:\n${r.out}`);
      assert.match(r.out, g.expect, value);
      assert.ok(r.out.includes("reaches nothing here; the Product this repo keeps at 'our-product' on main holds EP-demo, so that one is read."), `${value}:\n${r.out}`);
      fs.rmSync(T, { recursive: true, force: true });
    }
  });

  test(`${g.name} gate: a kept Product shaped like a fixture never wins over the Product CI checked out (E117 review 4)`, () => {
    // A merged test fixture shaped like a Product (hub.json + epics/, holding the epic, passing) was read
    // instead of the real, untracked checkout.
    const T = scaffoldRepo();
    g.seed(path.join(T, 'product'));
    productFiles(T, 'test/fixtures/sample', clean, { settings: true });
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../product') });
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    assert.doesNotMatch(r.out, /keeps at/);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a monorepo Product is found by either settings name, and counted once with both (E122)`, () => {
    // Tracking only the new name: still a Product kept in this repo, read from the base.
    let T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true, names: ['product.json'] });
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product') });
    fs.rmSync(path.join(T, 'our-product'), { recursive: true, force: true });
    productFiles(T, 'our-product', clean);
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    let r = runGate(g.script, T);
    assert.equal(r.code, 1, `the base's Product must be read:\n${r.out}`);
    assert.match(r.out, g.expect);
    assert.match(r.out, /the Product at 'our-product' is kept in this repo, so it is read as it stands on main/);
    fs.rmSync(T, { recursive: true, force: true });
    // Both names, and nothing reached: ONE Product holding the epic, not "more than one".
    T = scaffoldRepo();
    productFiles(T, 'a', g.seed, { settings: true, names: ['product.json', 'hub.json'] });
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../nowhere') });
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    r = runGate(g.script, T);
    assert.doesNotMatch(r.out, /keeps more than one Product/, r.out);
    assert.equal(r.code, 1, `the one kept Product must be read:\n${r.out}`);
    assert.match(r.out, g.expect);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: when nothing is reached, only a kept Product holding the epic is read (E117 review 4)`, () => {
    // A fixture that knows nothing of the story's epic is not read: the gate defers, as before.
    let T = scaffoldRepo();
    productFiles(T, 'test/fixtures/sample', (productConfig) => seedProductEpic(productConfig, 'EP-other'), { settings: true });
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../nowhere') });
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    let r = runGate(g.script, T);
    assert.equal(r.code, 0, r.out);
    assert.doesNotMatch(r.out, /keeps at/);
    fs.rmSync(T, { recursive: true, force: true });
    // Two that hold it: the gate cannot tell which is meant.
    T = scaffoldRepo();
    productFiles(T, 'a', g.seed, { settings: true });
    productFiles(T, 'b', g.seed, { settings: true });
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../nowhere') });
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /keeps more than one Product holding EP-demo \(a b\) — the gate cannot tell which is meant\. Set product-repo in specs\/EP-demo-S01\/link\.md to one of them, and merge that change on its own first: a value counts once main has it\./);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: an empty product-repo with a kept Product holding the epic reads it (E117 review 4)`, () => {
    // The kept Product was "read" and then three gates skipped the check on the empty value.
    const T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true });
    onBase(T, {});
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x', ...(g.files || {}),
      'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-demo', ...(g.extraLink || {}) }),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    assert.ok(r.out.includes("link.md names no product-repo here; the Product this repo keeps at 'our-product' on main holds EP-demo"), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a Linux magic link to the repo cannot hand the gate the PR's copy of a kept Product (E117 review 5)`, { skip: process.platform !== 'linux' && 'needs /proc (Linux)' }, () => {
    // /proc/self/cwd means a different folder to each process: the part-by-part walk (a subshell) saw
    // its own folder and nothing tracked, while the gate's shell read the PR's edited `our-product/` through it.
    const T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true });
    onBase(T, {}); // a first spec: the PR's own product-repo is the one used
    fs.rmSync(path.join(T, 'our-product/epics'), { recursive: true, force: true });
    clean(path.join(T, 'our-product'));
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '/proc/self/cwd/our-product'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a product-repo starting with - still gets the second walk (E117 review 6)`, { skip: process.platform !== 'linux' && 'needs /proc (Linux)' }, () => {
    // `cd -P -x/…` read the value as an option and failed, and the second walk was skipped.
    const T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true });
    onBase(T, {});
    fs.rmSync(path.join(T, 'our-product/epics'), { recursive: true, force: true });
    clean(path.join(T, 'our-product'));
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x', '-x/keep': 'x\n', ...(g.files || {}),
      'specs/EP-demo-S01/link.md': linkFor(g, '-x/../../../../../../../../../proc/self/cwd/our-product'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a folder the gate cannot enter is refused, not read unchecked (E117 review 6)`, { skip: (process.getuid && process.getuid() === 0) && 'root enters any folder' }, () => {
    const T = scaffoldRepo();
    clean(path.join(T, 'product'));
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '../../product') });
    fs.chmodSync(path.join(T, 'product'), 0o600); // there (-d), but no way in
    try {
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, /a folder the gate cannot enter to check where it really is — so it is not read\. Point product-repo in specs\/EP-demo-S01\/link\.md at a folder the job can read in this pull request\./);
    } finally {
      fs.chmodSync(path.join(T, 'product'), 0o755);
      fs.rmSync(T, { recursive: true, force: true });
    }
  });

  test(`${g.name} gate: a symlink early in a large base Product is still named, not a silent exit (E117 review 6)`, () => {
    // awk stopped at the first hit; `tr` then wrote into a closed pipe and pipefail killed the gate (141).
    const T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true });
    fs.symlinkSync('EP-demo', path.join(T, 'our-product/epics/AAA-link'));
    const bulk = path.join(T, 'our-product/epics/zzz-bulk');
    fs.mkdirSync(bulk, { recursive: true });
    for (let i = 0; i < 2000; i++) fs.writeFileSync(path.join(bulk, `file-with-a-long-enough-name-${i}.md`), 'x\n');
    onBase(T, {});
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '../../nowhere') });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes("'our-product/epics/AAA-link' on main is a symlink or a submodule"), `exit ${r.code}:\n${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a product-repo inside the repo's own .git folder is refused (E117 review 7)`, () => {
    // git never lists .git/ as tracked, yet a branch name shapes it: `epics/EP-demo/x` makes
    // .git/refs/heads/epics/EP-demo/, which read as an untracked checkout holding an open epic, no lock.
    const T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true });
    onBase(T, {}); // the first spec: the PR's own product-repo is used
    git(T, 'branch', 'epics/EP-demo/x');
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '../../.git/refs/heads'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /inside this repo's own git folder — what is there is git's, shaped by branch names, not a Product\. Point product-repo in specs\/EP-demo-S01\/link\.md at the Product checkout \(\.\.\/\.\.\/\.yad\/product, from the story's folder\) in this pull request\./);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a refused Product path read from the base record names the record, merged first (#351)`, () => {
    const T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true });
    onBase(T, { '.sdlc/product-link.json': JSON.stringify({ path: '.git/refs/heads' }) });
    git(T, 'branch', 'epics/EP-demo/x');
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes("path '.git/refs/heads' in .sdlc/product-link.json resolves to "), r.out);
    assert.ok(r.out.includes("not a Product. Point path in .sdlc/product-link.json at the Product checkout (.yad/product, from the repo root), and merge that change on its own first: a value counts once main has it."), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a kept Product with no epics on the base says what to change (#351)`, () => {
    const T = scaffoldRepo();
    productFiles(T, 'our-product', () => fs.mkdirSync(path.join(T, 'our-product'), { recursive: true }), { settings: true });
    onBase(T, {}); // the first spec: the PR's own product-repo is used
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes("a Product this repo keeps, and main has no 'our-product/epics' folder — there is nothing on the base to read. Merge that Product's epics into main first, or point product-repo in specs/EP-demo-S01/link.md at the Product checkout in this pull request."), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: .GIT is the git folder too on a disk that ignores case (E117 review 8)`, (t) => {
    // The refusal compared spellings; `pwd -P` keeps the case typed, so `.GIT/refs` passed as untracked.
    const T = scaffoldRepo();
    if (!fs.existsSync(path.join(T, '.GIT'))) { // a case-sensitive disk: `.GIT` is simply another name
      fs.rmSync(T, { recursive: true, force: true });
      t.skip('needs a disk that ignores case');
      return;
    }
    productFiles(T, 'our-product', g.seed, { settings: true });
    onBase(T, {});
    git(T, 'branch', 'epics/EP-demo/x');
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '../../.GIT/refs/heads'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /inside this repo's own git folder/);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a .gitattributes merged into the base Product cannot re-encode it (E117 review 3)`, () => {
    const T = scaffoldRepo();
    productFiles(T, 'our-product', g.seed, { settings: true });
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../../our-product') });
    // An earlier merged commit that adds only the attributes file (it touches nothing under specs/).
    git(T, 'checkout', '-q', 'main');
    fs.writeFileSync(path.join(T, 'our-product/epics/.gitattributes'), '*.md working-tree-encoding=UTF-16\n*.json working-tree-encoding=UTF-16\n');
    git(T, 'add', 'our-product/epics/.gitattributes');
    git(T, 'commit', '-q', '-m', 'chore: attrs');
    git(T, 'checkout', '-q', '-B', 'feature');
    const files = { 'src/thing.js': 'x', ...(g.files || {}) };
    for (const [rel, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(T, rel)), { recursive: true });
      fs.writeFileSync(path.join(T, rel), content);
    }
    git(T, 'add', '--', ...Object.keys(files));
    git(T, 'commit', '-q', '-m', g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01');
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a monorepo Product at the repo root is read from the base too (E117)`, () => {
    const T = scaffoldRepo();
    productFiles(T, '.', g.seed, { settings: true });
    onBase(T, { 'specs/EP-demo-S01/link.md': linkFor(g, '../..') });
    fs.rmSync(path.join(T, 'epics'), { recursive: true, force: true });
    clean(T);
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, g.expect);
    assert.match(r.out, /the Product at '\.' is kept in this repo/);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a tracked symlink or submodule on the way to the Product is refused (E117)`, () => {
    for (const kind of ['symlink', 'dangling symlink', 'submodule']) {
      const T = scaffoldRepo();
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
      clean(outside);
      if (kind === 'submodule') {
        // An empty folder is how git leaves a submodule nobody initialised; filled in after the commit.
        fs.mkdirSync(path.join(T, 'sub'));
        const head = git(T, 'rev-parse', 'HEAD').toString().trim();
        git(T, 'update-index', '--add', '--cacheinfo', `160000,${head},sub`);
        git(T, 'commit', '-q', '-m', 'chore: add sub');
      } else {
        fs.symlinkSync(kind === 'symlink' ? outside : path.join(outside, 'gone'), path.join(T, 'sub'));
      }
      commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
        'src/thing.js': 'x',
        ...(g.files || {}),
        'specs/EP-demo-S01/link.md': linkFor(g, '../../sub'),
      });
      if (kind === 'submodule') clean(path.join(T, 'sub'));
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `${kind}:\n${r.out}`);
      assert.match(r.out, /product-repo reaches the Product through 'sub', a symlink, submodule or file this repo tracks/, `${kind}:\n${r.out}`);
      assert.ok(r.out.includes("Point product-repo in specs/EP-demo-S01/link.md at the Product itself in this pull request."), `${kind}:\n${r.out}`);
      fs.rmSync(outside, { recursive: true, force: true });
      fs.rmSync(T, { recursive: true, force: true });
    }
  });

  test(`${g.name} gate: a tracked symlink the base record points at names the record, merged first (#351)`, () => {
    const T = scaffoldRepo();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
    clean(outside);
    fs.symlinkSync(outside, path.join(T, 'sub'));
    onBase(T, { '.sdlc/product-link.json': JSON.stringify({ path: 'sub' }) });
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '../../sub'),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes("path 'sub' in .sdlc/product-link.json reaches the Product through 'sub', a symlink, submodule or file this repo tracks — what is behind it is this PR's to choose. Point path in .sdlc/product-link.json at the Product itself, and merge that change on its own first: a value counts once main has it."), r.out);
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${g.name} gate: a record path the gate cannot enter is named as the record (#351)`, { skip: (process.getuid && process.getuid() === 0) && 'root enters any folder' }, () => {
    const T = scaffoldRepo();
    clean(path.join(T, '.yad/product'));
    onBase(T, { '.gitignore': '.yad/\n', '.sdlc/product-link.json': JSON.stringify({ path: '.yad/product' }) });
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x', ...(g.files || {}), 'specs/EP-demo-S01/link.md': linkFor(g, '../../.yad/product'),
    });
    fs.chmodSync(path.join(T, '.yad/product'), 0o600);
    try {
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, r.out);
      assert.ok(r.out.includes("path '.yad/product' in .sdlc/product-link.json resolves to "), r.out);
      assert.ok(r.out.includes('so it is not read. Point path in .sdlc/product-link.json at a folder the job can read, and merge that change on its own first: a value counts once main has it.'), r.out);
    } finally {
      fs.chmodSync(path.join(T, '.yad/product'), 0o755);
      fs.rmSync(T, { recursive: true, force: true });
    }
  });

  test(`${g.name} gate: a record path that reaches nothing, with two kept Products, is named as the record (#351)`, () => {
    const T = scaffoldRepo();
    productFiles(T, 'a', g.seed, { settings: true });
    productFiles(T, 'b', g.seed, { settings: true });
    onBase(T, { '.sdlc/product-link.json': JSON.stringify({ path: 'nowhere' }), 'specs/EP-demo-S01/link.md': linkFor(g, '../../nowhere') });
    commit(T, g.subject || 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x', ...(g.files || {}) });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes("path 'nowhere' in .sdlc/product-link.json reaches nothing, and main keeps more than one Product holding EP-demo (a b) — the gate cannot tell which is meant. Set path in .sdlc/product-link.json to one of them, and merge that change on its own first: a value counts once main has it."), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

// Review 1: an empty or missing `epic:` is not the story's epic either — reconcile-debt passed a frozen
// thread on it, reading the thread as "". And a story ID written as a path (`EP-demo-S01/.`) read a
// link.md the base read never found, with an `epic:` that agreed with itself. Both FAIL in every gate.
for (const g of GATES.filter((x) => x.name !== 'contract-check')) {
  test(`${g.name} gate: an empty or missing epic: is refused (E118 review 1)`, () => {
    for (const fields of [{ epic: '' }, {}]) {
      const T = scaffoldRepo();
      g.seed(path.join(T, 'product'));
      commit(T, 'feat: add thing\n\nTask: EP-demo-S01-T01', {
        'src/thing.js': 'x',
        'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', ...fields, 'product-repo': '../../product' }),
      });
      const r = runGate(g.script, T);
      assert.equal(r.code, 1, `${JSON.stringify(fields)}:\n${r.out}`);
      assert.doesNotMatch(r.out, /^PASS /m);
      // Refused for the missing epic itself, not for something that happens to follow from it.
      const why = {
        'lineage-check': /link\.md has no 'epic:' \(cannot place it in a thread\)\. Set epic: EP-demo in it: a story's epic is the prefix of its id\./,
        'epic-open': /specs\/EP-demo-S01\/link\.md has no valid epic: value \(EP-<slug>\)\. Set epic: EP-demo in it: a story's epic is the prefix of its id\./,
        'reconcile-debt': /says epic: <none>, but EP-demo-S01 is a story of EP-demo/,
      }[g.name];
      assert.match(r.out, why, `${JSON.stringify(fields)}:\n${r.out}`);
      fs.rmSync(T, { recursive: true, force: true });
    }
  });
}

for (const [name, script, tag] of [['spec-link', SPEC_LINK, 'spec-link'], ['lineage-check', LINEAGE, 'lineage-check'], ['epic-open', EPIC_OPEN, 'epic-open'], ['reconcile-debt', DEBT, 'reconcile-debt']]) {
  test(`${name} gate: a story ID written as a path is refused by name (E117 review 1)`, () => {
    const T = scaffoldRepo();
    seedProductEpic(path.join(T, 'product'), 'EP-demo');
    commit(T, 'feat: add thing\n\nTask: EP-demo-S01/.-T1', {
      'src/thing.js': 'x',
      'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-demo-S01/.', 'product-repo': '../../nowhere' }),
    });
    const r = runGate(script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`FAIL [${tag}]: `) && r.out.includes("— 'EP-demo-S01/.' is not a story ID (expected EP-<slug>-S<n>"), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

// A commit already on a shared branch cannot be reworded, so one malformed trailer re-failed every later
// PR whose range held it — a release PR to the default branch walks the whole release. `.sdlc/gate-exempt`
// waives it in every per-commit gate, and is read from the BASE so a PR cannot waive itself.
const EXEMPT_GATES = [['spec-link', SPEC_LINK, 'spec-link'], ['lineage-check', LINEAGE, 'lineage-check'], ['epic-open', EPIC_OPEN, 'epic-open'], ['reconcile-debt', DEBT, 'reconcile-debt']];
// The shape that motivated it: a suffix on the story segment, which no gate can resolve.
function badTrailerRepo(opts) {
  const T = scaffoldRepo(opts);
  seedProductEpic(path.join(T, 'product'), 'EP-demo');
  commit(T, 'fix: stop leftovers blocking the next arm\n\nTask: EP-demo-S07-parity-T08', {
    'src/thing.js': 'x',
    'specs/EP-demo-S07/link.md': linkMd({ story: 'EP-demo-S07', epic: 'EP-demo', 'product-repo': '../../nowhere' }),
  });
  const sha = git(T, 'rev-parse', 'HEAD').toString().trim();
  return { T, sha };
}
// Put the exempt list on `main` and leave `feature` where it is — the list is the base's, not the PR's.
function exemptOnBase(T, body, file = '.sdlc/gate-exempt') {
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: list a waived commit', { [file]: body });
  git(T, 'checkout', '-q', 'feature');
}

for (const [name, script, tag] of EXEMPT_GATES) {
  test(`${name} gate: a commit listed in the base's .sdlc/gate-exempt by its full SHA passes`, () => {
    const { T, sha } = badTrailerRepo();
    const before = runGate(script, T);
    assert.equal(before.code, 1, before.out);
    assert.ok(before.out.includes("'EP-demo-S07-parity' is not a story ID"), before.out);
    exemptOnBase(T, `# already on a shared branch\n\n${sha}  # fix: stop leftovers\n`);
    const r = runGate(script, T);
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes(`PASS [${tag}]: `) && r.out.includes('— SHA exemption (.sdlc/gate-exempt on main)'), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${name} gate: a short SHA exempts nothing — a tag of that name would stand in for another commit`, () => {
    const { T, sha } = badTrailerRepo();
    exemptOnBase(T, `${sha.slice(0, 8)}\n`);
    let r = runGate(script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`entry '${sha.slice(0, 8)}' is not a full SHA`), r.out);
    assert.ok(!r.out.includes('SHA exemption'), r.out);
    // A full SHA is read as the commit itself, even with a tag of the same name pointing elsewhere.
    exemptOnBase(T, `${sha}\n`);
    git(T, 'update-ref', `refs/tags/${sha}`, 'main');
    r = runGate(script, T);
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes('— SHA exemption (.sdlc/gate-exempt on main)'), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${name} gate: a PR cannot exempt its own commit — the list is read from the base`, () => {
    const { T, sha } = badTrailerRepo();
    commit(T, 'chore: waive my own commit', { '.sdlc/gate-exempt': `${sha}\n` });
    const r = runGate(script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`note [${tag}]: .sdlc/gate-exempt changes in this PR — the list is read from main, not from this PR`), r.out);
    assert.ok(!r.out.includes('SHA exemption'), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${name} gate: an annotated tag's own SHA exempts nothing — the list names commits`, () => {
    const { T } = badTrailerRepo();
    git(T, '-c', 'tag.gpgsign=false', 'tag', '-a', '-m', 'a tag', 'v-bad', 'feature');
    const tagSha = git(T, 'rev-parse', 'v-bad').toString().trim();
    exemptOnBase(T, `${tagSha}\n`);
    const r = runGate(script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(!r.out.includes('SHA exemption'), r.out);
    assert.ok(r.out.includes(`entry '${tagSha}' is not the full SHA of a commit here`), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${name} gate: hex of the other hash's length is never read as a tag of that name`, () => {
    // git looks hex of the other length up as a ref name first: 64 characters in a SHA-1 repo, 40 in a SHA-256 one.
    for (const [objectFormat, len] of [[null, 64], ['sha256', 40]]) {
      const { T } = badTrailerRepo({ objectFormat });
      const fake = 'a'.repeat(len);
      exemptOnBase(T, `${fake}\n`);
      git(T, 'update-ref', `refs/tags/${fake}`, 'feature');
      const r = runGate(script, T);
      assert.equal(r.code, 1, `${objectFormat || 'sha1'}: ${r.out}`);
      assert.ok(!r.out.includes('SHA exemption'), r.out);
      assert.ok(r.out.includes(`entry '${fake}' is not the full SHA of a commit here`), r.out);
      fs.rmSync(T, { recursive: true, force: true });
    }
  });

  test(`${name} gate: in a SHA-256 repo a full 64-character SHA is listed like a 40-character one`, () => {
    const { T, sha } = badTrailerRepo({ objectFormat: 'sha256' });
    assert.equal(sha.length, 64);
    exemptOnBase(T, `${sha}\n`);
    const r = runGate(script, T);
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes('— SHA exemption (.sdlc/gate-exempt on main)'), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${name} gate: a base git cannot diff against is not taken for a change to the list`, () => {
    const { T } = badTrailerRepo();
    git(T, 'checkout', '-q', '--orphan', 'other');
    commit(T, 'chore: unrelated history', { 'x.txt': 'x' });
    git(T, 'checkout', '-q', 'feature');
    const r = runGate(script, T, ['other']);
    assert.ok(!r.out.includes('changes in this PR'), r.out);
    assert.ok(r.out.includes("'EP-demo-S07-parity'"), `${name} still judged the commits: ${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${name} gate: an entry that is not a SHA of a commit here exempts nothing, and says so`, () => {
    const { T, sha } = badTrailerRepo();
    exemptOnBase(T, `feature\n${sha.slice(0, 6)}\n${'d'.repeat(40)}\n`);
    const r = runGate(script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`note [${tag}]: .sdlc/gate-exempt entry 'feature' is not a lowercase hex SHA`), r.out);
    assert.ok(r.out.includes(`entry '${sha.slice(0, 6)}' is not a full SHA (40 characters, or 64 in a SHA-256 repo)`), r.out);
    assert.ok(r.out.includes(`entry '${'d'.repeat(40)}' is not the full SHA of a commit here`), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${name} gate: SDLC_GATE_EXEMPT names another file in the repo`, () => {
    const { T, sha } = badTrailerRepo();
    exemptOnBase(T, `${sha}\n`, 'ops/waived.txt');
    assert.equal(runGate(script, T).code, 1);
    const r = runGate(script, T, ['main'], { SDLC_GATE_EXEMPT: 'ops/waived.txt' });
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes('— SHA exemption (ops/waived.txt on main)'), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('every per-commit gate carries the SAME SHA-exemption block, byte for byte', () => {
  const region = (script) => {
    const src = fs.readFileSync(script, 'utf8');
    const start = src.indexOf('# --- shared SHA exemption');
    const end = src.indexOf('\nis_exempt_sha() {', start);
    assert.ok(start >= 0 && end > start, `${script}: SHA-exemption block not found`);
    return src.slice(start, src.indexOf('\n', end + 1) + 1);
  };
  const [[, first], ...rest] = EXEMPT_GATES;
  const canonical = region(first);
  for (const [name, script] of rest) assert.equal(region(script), canonical, `${name} drifted from the canonical SHA-exemption block`);
  for (const [name, script, tag] of EXEMPT_GATES) {
    const src = fs.readFileSync(script, 'utf8');
    assert.ok(src.includes(`${region(script)}load_exempt_shas ${tag}\n`), `${name}: the block is not followed by its call`);
  }
});

// ---------- the catch-up record (#737) ----------
// A team that moves to one main branch merges its old long-lived branch once, as a real merge. The base's
// `.sdlc/catch-up` names that branch's tip; it covers the commits behind it that the base does not hold.
// The block is shared by the per-commit gates; S02–S04 of EP-catch-up-merge make them pass covered commits.
const RECORD_GATES = [['spec-link', SPEC_LINK, 'spec-link'], ['lineage-check', LINEAGE, 'lineage-check'], ['epic-open', EPIC_OPEN, 'epic-open'], ['reconcile-debt', DEBT, 'reconcile-debt'], ['commit-message', path.join(CHECKS, 'commit-message.sh'), 'commit-message'], ['verified-commits', path.join(CHECKS, 'verified-commits.sh'), 'verified-commits'], ['contract-check', CONTRACT, 'contract-check']];
function catchUpRegion(script) {
  const src = fs.readFileSync(script, 'utf8');
  const start = src.indexOf('# --- shared catch-up record');
  const fn = src.indexOf('\nis_catch_up_sha() {', start);
  const end = src.indexOf('\nload_catch_up ', fn);
  assert.ok(start >= 0 && fn > start && end > fn, `${script}: catch-up block not found`);
  return src.slice(start, end + 1);
}
// Run the block alone against BASE, and ask it about every commit in the repo.
function catchUpCoverage(T, env = {}) {
  const shas = git(T, 'rev-list', '--all').toString().trim().split('\n');
  const probe = `set -euo pipefail\nBASE=main\n${catchUpRegion(SPEC_LINK)}load_catch_up probe\necho "tip=$catch_up_tip"\n`
    + `for s in ${shas.join(' ')}; do if is_catch_up_sha "$s"; then echo "covered=$s"; fi; done\n`;
  const out = execFileSync('bash', ['-c', probe], { cwd: T, env: { ...GIT_ENV, ...env }, stdio: 'pipe' }).toString();
  const covered = new Set(out.split('\n').filter((l) => l.startsWith('covered=')).map((l) => l.slice(8)));
  return { out, covered, tip: (out.match(/^tip=(.*)$/m) || [])[1] };
}
// An old branch (`feature`) with two commits, the second its tip.
function oldBranchRepo(opts) {
  const T = scaffoldRepo(opts);
  const head = () => git(T, 'rev-parse', 'HEAD').toString().trim();
  commit(T, 'old work one', { 'src/one.js': '1' });
  const one = head();
  commit(T, 'old work two', { 'src/two.js': '2' });
  const tip = head();
  return { T, one, tip, seed: git(T, 'rev-parse', 'main').toString().trim(), head };
}

for (const objectFormat of [null, 'sha256']) {
  test(`catch-up record${objectFormat ? ' (SHA-256 repo)' : ''}: covers exactly the commits behind the named tip that the base does not hold`, () => {
    const { T, one, tip, seed, head } = oldBranchRepo({ objectFormat });
    exemptOnBase(T, `# land develop once\n\n  ${tip}   # old work two\n`, '.sdlc/catch-up');
    commit(T, 'added after the record', { 'src/three.js': '3' });
    const later = head();
    const r = catchUpCoverage(T);
    assert.equal(r.tip, tip, r.out);
    assert.deepEqual([...r.covered].sort(), [one, tip].sort(), r.out);
    assert.ok(!r.covered.has(later), 'a commit added after the record is not covered');
    assert.ok(!r.covered.has(seed), 'a commit the base holds is not covered');
    assert.ok(!r.out.includes('note ['), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('catch-up record: once the base holds the tip it covers nothing', () => {
  const { T, tip } = oldBranchRepo();
  exemptOnBase(T, `${tip}\n`, '.sdlc/catch-up');
  git(T, 'checkout', '-q', 'main');
  git(T, 'merge', '-q', '--no-ff', '-m', 'land develop', 'feature');
  git(T, 'checkout', '-q', 'feature');
  const r = catchUpCoverage(T);
  assert.equal(r.covered.size, 0, r.out);
  assert.equal(r.tip, tip, 'the record still names it');
  fs.rmSync(T, { recursive: true, force: true });
});

test('catch-up record: no record, an empty one, or one only on the PR covers nothing — the PR is told', () => {
  const { T, tip } = oldBranchRepo();
  let r = catchUpCoverage(T);
  assert.equal(r.covered.size, 0);
  assert.equal(r.out.trim(), 'tip=', 'no record: silent');
  exemptOnBase(T, '# nothing yet\n\n', '.sdlc/catch-up');
  r = catchUpCoverage(T);
  assert.equal(r.covered.size, 0);
  assert.ok(!r.out.includes('note ['), r.out);
  commit(T, 'chore: cover myself', { '.sdlc/catch-up': `${tip}\n` });
  r = catchUpCoverage(T);
  assert.equal(r.covered.size, 0, 'the PR cannot cover its own commits');
  assert.ok(r.out.includes('note [probe]: .sdlc/catch-up changes in this PR — the record is read from main, not from this PR; the new one counts once it merges.'), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('catch-up record: a bad record covers nothing, and says why', () => {
  const { T, one, tip } = oldBranchRepo();
  const cases = [
    [`${one}\n${tip}\n`, 'names more than one commit — it covers nothing (a record names one branch tip; land another branch with a new record afterwards).'],
    ['feature\n', "entry 'feature' is not a lowercase hex SHA — it covers nothing."],
    [`${tip.toUpperCase()}\n`, 'is not a lowercase hex SHA — it covers nothing.'],
    [`${tip.slice(0, 12)}\n`, `entry '${tip.slice(0, 12)}' is not a full SHA (40 characters, or 64 in a SHA-256 repo) — it covers nothing`],
    [`${'d'.repeat(40)}\n`, `entry '${'d'.repeat(40)}' is not the full SHA of a commit here — it covers nothing (CI must fetch the old branch's history).`],
  ];
  for (const [body, words] of cases) {
    exemptOnBase(T, body, '.sdlc/catch-up');
    const r = catchUpCoverage(T);
    assert.equal(r.covered.size, 0, `${body}: ${r.out}`);
    assert.equal(r.tip, '', `${body}: ${r.out}`);
    assert.ok(r.out.includes('note [probe]: .sdlc/catch-up ') && r.out.includes(words), `${body}: ${r.out}`);
  }
  // An annotated tag's own SHA is not a commit's: the record names commits.
  git(T, 'tag', '-a', '-m', 'old', 'old-tip', tip);
  const tagSha = git(T, 'rev-parse', 'old-tip').toString().trim();
  exemptOnBase(T, `${tagSha}\n`, '.sdlc/catch-up');
  const r = catchUpCoverage(T);
  assert.equal(r.covered.size, 0, r.out);
  assert.ok(r.out.includes(`entry '${tagSha}' is not the full SHA of a commit here`), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('catch-up record: SDLC_CATCH_UP names another file in the repo', () => {
  const { T, tip } = oldBranchRepo();
  exemptOnBase(T, `${tip}\n`, 'ops/catch-up.txt');
  assert.equal(catchUpCoverage(T).covered.size, 0);
  assert.equal(catchUpCoverage(T, { SDLC_CATCH_UP: 'ops/catch-up.txt' }).tip, tip);
  fs.rmSync(T, { recursive: true, force: true });
});

test('catch-up record: spec-link reads it and prints its notes; a bad record covers nothing (#737 S01, S03)', () => {
  const { T, sha } = badTrailerRepo();
  assert.equal(runGate(SPEC_LINK, T).code, 1);
  exemptOnBase(T, `${sha}\n`, '.sdlc/catch-up');
  let r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 0, 'a valid record covers it (S03)');
  exemptOnBase(T, 'feature\n', '.sdlc/catch-up');
  r = runGate(SPEC_LINK, T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes("note [spec-link]: .sdlc/catch-up entry 'feature' is not a lowercase hex SHA — it covers nothing."), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('catch-up record: a file saved with Windows line endings reads the same', () => {
  const { T, one, tip } = oldBranchRepo();
  exemptOnBase(T, `# land develop once\r\n${tip}  # old work two\r\n`, '.sdlc/catch-up');
  const r = catchUpCoverage(T);
  assert.deepEqual([...r.covered].sort(), [one, tip].sort(), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('catch-up record: thousands of covered commits are each found, and nothing else is', () => {
  const { T, seed } = oldBranchRepo();
  // 3000 commits on the old branch, made at once with fast-import.
  const n = 3000;
  let stream = '';
  for (let i = 1; i <= n; i++) {
    stream += `commit refs/heads/feature\nmark :${i}\ncommitter alice <alice@corp.io> ${1700000000 + i} +0000\ndata 5\nold ${i % 10}\n`;
    stream += i === 1 ? 'from refs/heads/feature^0\n' : '';
    stream += `M 100644 inline f.txt\ndata ${String(i).length}\n${i}\n\n`;
  }
  execFileSync('git', ['fast-import', '--quiet'], { cwd: T, input: stream, env: GIT_ENV });
  git(T, 'checkout', '-q', '-f', 'feature');
  const tip = git(T, 'rev-parse', 'HEAD').toString().trim();
  exemptOnBase(T, `${tip}\n`, '.sdlc/catch-up');
  commit(T, 'added after the record', { 'src/late.js': 'late' });
  const late = git(T, 'rev-parse', 'HEAD').toString().trim();
  const r = catchUpCoverage(T);
  const want = git(T, 'rev-list', `main..${tip}`).toString().trim().split('\n');
  assert.equal(want.length, n + 2);
  assert.equal(r.covered.size, want.length, 'every commit behind the tip is found');
  for (const s of want) assert.ok(r.covered.has(s), s);
  assert.ok(!r.covered.has(late) && !r.covered.has(seed));
  fs.rmSync(T, { recursive: true, force: true });
});

test('catch-up record: the lookup refuses an empty or non-hex argument instead of failing the gate', () => {
  const { T, tip } = oldBranchRepo();
  exemptOnBase(T, `${tip}\n`, '.sdlc/catch-up');
  const probe = `set -euo pipefail\nBASE=main\n${catchUpRegion(SPEC_LINK)}load_catch_up probe\n`
    + 'is_catch_up_sha && echo bad1; is_catch_up_sha "" && echo bad2; is_catch_up_sha "zz;echo pwned" && echo bad3; echo done\n';
  const out = execFileSync('bash', ['-c', probe], { cwd: T, env: GIT_ENV, stdio: 'pipe' }).toString();
  assert.equal(out.trim(), 'done', out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('catch-up record: a record the base changed after the PR branched is not this PR\'s change', () => {
  const { T, tip } = oldBranchRepo();
  exemptOnBase(T, `${tip}\n`, '.sdlc/catch-up');
  const r = catchUpCoverage(T);
  assert.equal(r.tip, tip);
  assert.ok(!r.out.includes('changes in this PR'), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

// Every per-commit gate now passes what the record covers (#737 S02–S04); each has tests of its own below.

test('every per-commit gate carries the SAME catch-up block, byte for byte, followed by its call', () => {
  const [[, first], ...rest] = RECORD_GATES;
  const canonical = catchUpRegion(first);
  for (const [name, script] of rest) assert.equal(catchUpRegion(script), canonical, `${name} drifted from the canonical catch-up block`);
  for (const [name, script, tag] of RECORD_GATES) {
    const src = fs.readFileSync(script, 'utf8');
    assert.ok(src.includes(`\n${catchUpRegion(script)}load_catch_up ${tag}\n`), `${name}: the block is not followed by its call`);
    const shipped = fs.readFileSync(path.join(ROOT, 'checks', path.basename(script)), 'utf8');
    assert.equal(shipped, src, `${name}: checks/ and the template copy differ`);
  }
});

test('contract-check gate: a changed slice needs its link.md; removing a whole slice does not (E117 review 2)', () => {
  // Deleting link.md dropped a stale pin: the story deferred.
  const T = scaffoldRepo();
  seedProductLock(T, 'EP-demo', 'c'.repeat(64));
  onBase(T, storySlice('EP-demo-S01', 'a'.repeat(64)));
  git(T, 'rm', '-q', 'specs/EP-demo-S01/link.md');
  commit(T, 'feat: widen API\n\nContract-Change: yes', { 'specs/EP-demo-S01/contracts/api.md': 'wider\n' });
  let r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /EP-demo-S01's contract slice changes, but specs\/EP-demo-S01\/link\.md is not there/);
  // The whole story's slice removed with its link.md: a clean-up, allowed.
  git(T, 'checkout', '-q', '-B', 'feature', 'main');
  git(T, 'rm', '-r', '-q', 'specs/EP-demo-S01');
  git(T, 'commit', '-q', '-m', 'chore: drop the story\n\nContract-Change: yes');
  r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /no specs\/EP-demo-S01\/link\.md, and this only removes EP-demo-S01's slice/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a slice for an epic the reached Product does not have is an orphan (E117 review 2)', () => {
  const T = scaffoldRepo();
  seedProductLock(T, 'EP-demo', 'c'.repeat(64));
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    ...storySlice('EP-ghost-S01', 'c'.repeat(64)),
    'specs/EP-ghost-S01/link.md': linkMd({ story: 'EP-ghost-S01', 'product-repo': '../../product', 'contract-lock': `sha256:${'c'.repeat(64)}` }),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /EP-ghost-S01's slice belongs to EP-ghost, which does not exist in the Product .* an orphan slice/);
  assert.doesNotMatch(r.out, /not reachable/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a Spec Kit folder is refused when it changes, allowed when it is removed (E117 review 2)', () => {
  const T = scaffoldRepo();
  onBase(T, { 'specs/001-foo/contracts/api.md': 'old\n' });
  commit(T, 'feat: widen API\n\nContract-Change: yes', { 'specs/001-foo/contracts/api.md': 'new\n' });
  let r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /specs\/001-foo\/contracts is not under a story ID/);
  assert.match(r.out, /A Spec Kit folder such as specs\/001-name\/ is not one/);
  git(T, 'checkout', '-q', '-B', 'feature', 'main');
  git(T, 'rm', '-r', '-q', 'specs/001-foo');
  git(T, 'commit', '-q', '-m', 'chore: drop the old spec\n\nContract-Change: yes');
  r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /specs\/001-foo\/contracts is not under a story ID, and this only removes it — allowed/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: deleting link.md with PART of a slice fails; a reached folder without epics/ is an orphan (E117 review 3)', () => {
  let T = scaffoldRepo();
  seedProductLock(T, 'EP-demo', 'b'.repeat(64));
  onBase(T, { ...storySlice('EP-demo-S01', 'a'.repeat(64)), 'specs/EP-demo-S01/contracts/events.md': 'events\n' });
  git(T, 'rm', '-q', 'specs/EP-demo-S01/link.md', 'specs/EP-demo-S01/contracts/events.md');
  git(T, 'commit', '-q', '-m', 'chore: drop events\n\nContract-Change: yes');
  let r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, `the rest of the slice is still there, pinned by nothing:\n${r.out}`);
  assert.match(r.out, /EP-demo-S01's contract slice changes, but specs\/EP-demo-S01\/link\.md is not there/);
  fs.rmSync(T, { recursive: true, force: true });

  T = scaffoldRepo();
  fs.mkdirSync(path.join(T, 'product/.sdlc'), { recursive: true }); // reached, but no epics/ at all
  commit(T, 'feat: widen API\n\nContract-Change: yes', storySlice('EP-demo-S01', 'a'.repeat(64)));
  r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /EP-demo-S01's slice belongs to EP-demo, which does not exist in the Product .* an orphan slice\. Check the story id in the slice's folder name; if EP-demo is new, merge its Shape review PRs into the Product's default branch first\. A PR that only deletes the slice passes\./);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: removing an orphan slice, or a slice in a folder with a backslash, is allowed (E117 review 3)', () => {
  let T = scaffoldRepo();
  seedProductLock(T, 'EP-demo', 'b'.repeat(64));
  onBase(T, storySlice('EP-ghost-S01', 'a'.repeat(64)));
  git(T, 'rm', '-r', '-q', 'specs/EP-ghost-S01/contracts');
  git(T, 'commit', '-q', '-m', 'chore: drop the orphan slice\n\nContract-Change: yes');
  let r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /EP-ghost-S01's slice belongs to EP-ghost, which the Product does not have, and this only removes it — allowed/);
  fs.rmSync(T, { recursive: true, force: true });

  // `awk -v` read `\b` in the folder name as a backspace, so the folder never matched its own paths.
  T = scaffoldRepo();
  onBase(T, { 'specs/a\\bc/contracts/api.md': 'old\n' });
  git(T, 'rm', '-r', '-q', 'specs/a\\bc');
  git(T, 'commit', '-q', '-m', 'chore: drop it\n\nContract-Change: yes');
  r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /is not under a story ID, and this only removes it — allowed/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('reconcile-debt gate: a reached Product without the epic is an orphan, not "not reachable" (E117 review 2)', () => {
  const T = scaffoldRepo();
  seedProductEpic(path.join(T, 'product'), 'EP-other');
  linkedCommit(T, '../../product');
  const r = runGate(DEBT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /epic EP-demo does not exist in the product repo \(orphan story link\)/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('epic-open gate: a link.md with no product-repo and no record says which to set (#351)', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: add thing\n\nTask: EP-demo-S01-T01', {
    'src/thing.js': 'x',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-demo' }),
  });
  const r = runGate(EPIC_OPEN, T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes('specs/EP-demo-S01/link.md names no product-repo, and no .sdlc/product-link.json on main names the Product. Set product-repo in specs/EP-demo-S01/link.md (the yad-spec skill writes it), or run `yad check --fix --push` from the Product to write the record into this repo.'), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

// #597: a local `yad run checks` that could not put the Product where CI puts it writes the Product's
// default branch to a folder of its own and names it in YAD_LOCAL_PRODUCT. The gates read it over what
// product-repo reaches (here: a Product folder on another branch, without the epic) — but never in CI.
const NO_CI = { CI: '', GITHUB_ACTIONS: '', GITLAB_CI: '' };
const CI_FLAGS = [{ CI: 'true' }, { GITHUB_ACTIONS: 'true' }, { GITLAB_CI: 'true' }];
test('epic-open, lineage-check and reconcile-debt read YAD_LOCAL_PRODUCT over product-repo, never in CI (#597)', () => {
  for (const [script, tag] of [[EPIC_OPEN, 'epic-open'], [LINEAGE, 'lineage-check'], [DEBT, 'reconcile-debt']]) {
    const T = scaffoldRepo();
    const local = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-local-product-'));
    try {
      seedProductEpic(path.join(T, 'product'), 'EP-other');
      seedProductEpic(local, 'EP-demo', { fm: { type: 'feature' }, stories: { 'EP-demo-S01': 'in-progress' } });
      linkedCommit(T, '../../product');
      let r = runGate(script, T, ['main'], { ...NO_CI, YAD_LOCAL_PRODUCT: local });
      assert.equal(r.code, 0, `${tag}: ${r.out}`);
      assert.ok(r.out.includes(`PASS [${tag}]`), `${tag}: ${r.out}`);
      assert.doesNotMatch(r.out, /orphan story link|not reachable/, `${tag}: ${r.out}`);
      assert.match(r.out, new RegExp(`note \\[${tag}\\]: \\w+ the Product is read from its default branch, which yad run checks wrote out for this run`), `${tag}: ${r.out}`);
      // In CI the value is never read: product-repo is followed as before.
      for (const ci of CI_FLAGS) {
        r = runGate(script, T, ['main'], { ...NO_CI, ...ci, YAD_LOCAL_PRODUCT: local });
        assert.equal(r.code, 1, `${tag} ${JSON.stringify(ci)}: ${r.out}`);
        assert.match(r.out, /orphan story link/, `${tag} ${JSON.stringify(ci)}: ${r.out}`);
      }
      // Nor a value that is not a folder.
      r = runGate(script, T, ['main'], { ...NO_CI, YAD_LOCAL_PRODUCT: path.join(local, 'nope') });
      assert.equal(r.code, 1, `${tag}: ${r.out}`);
      assert.match(r.out, /orphan story link/, `${tag}: ${r.out}`);
    } finally {
      fs.rmSync(T, { recursive: true, force: true });
      fs.rmSync(local, { recursive: true, force: true });
    }
  }
});

test('contract-check reads the lock in YAD_LOCAL_PRODUCT over product-repo, never in CI (#597)', () => {
  const T = scaffoldRepo();
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-local-product-'));
  try {
    // The folder product-repo reaches holds an older lock; the default branch holds the one pinned.
    seedProductLock(T, 'EP-demo', 'b'.repeat(64));
    seedProductLock(local, 'EP-demo', 'a'.repeat(64), '.');
    commit(T, 'feat: widen API\n\nContract-Change: yes', {
      'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
      'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': `sha256:${'a'.repeat(64)}` }),
    });
    let r = runGate(CONTRACT, T, ['main'], { ...NO_CI, YAD_LOCAL_PRODUCT: local });
    assert.equal(r.code, 0, r.out);
    assert.doesNotMatch(r.out, /still pins/, r.out);
    assert.match(r.out, /note \[contract-check\]: the Product is read from its default branch, which yad run checks wrote out for this run — not from '\.\.\/\.\.\/product'/);
    for (const ci of CI_FLAGS) {
      r = runGate(CONTRACT, T, ['main'], { ...NO_CI, ...ci, YAD_LOCAL_PRODUCT: local });
      assert.equal(r.code, 1, `${JSON.stringify(ci)}: ${r.out}`);
      assert.match(r.out, /still pins/, `${JSON.stringify(ci)}: ${r.out}`);
    }
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
    fs.rmSync(local, { recursive: true, force: true });
  }
});

test('YAD_LOCAL_PRODUCT swaps only a folder product-repo reaches: a FAIL CI gives still FAILs (#597)', () => {
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-local-product-'));
  const env = { ...NO_CI, YAD_LOCAL_PRODUCT: local };
  try {
    seedProductEpic(local, 'EP-demo', { fm: { type: 'feature' }, stories: { 'EP-demo-S01': 'in-progress' } });
    seedProductLock(local, 'EP-demo', 'd'.repeat(64), '.');
    // A link.md with no product-repo and no record.
    let T = scaffoldRepo();
    commit(T, 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x',
      'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-demo' }),
    });
    let r = runGate(EPIC_OPEN, T, ['main'], env);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /names no product-repo, and no \.sdlc\/product-link\.json on main names the Product/);
    fs.rmSync(T, { recursive: true, force: true });
    // A first spec whose product-repo reaches nothing.
    T = scaffoldRepo();
    commit(T, 'feat: widen API\n\nContract-Change: yes', {
      'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
      'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../nowhere', 'contract-lock': `sha256:${'d'.repeat(64)}` }),
    });
    r = runGate(CONTRACT, T, ['main'], env);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /FAIL \[contract-check\]: specs\/EP-demo-S01\/link\.md is this repo's first spec/);
    fs.rmSync(T, { recursive: true, force: true });
  } finally { fs.rmSync(local, { recursive: true, force: true }); }
});

// #351: the same words in three gates, so all three are run.
test('epic-open, lineage-check and reconcile-debt: an orphan story link says what to check (#351)', () => {
  for (const [script, tag] of [[EPIC_OPEN, 'epic-open'], [LINEAGE, 'lineage-check'], [DEBT, 'reconcile-debt']]) {
    const T = scaffoldRepo();
    seedProductEpic(path.join(T, 'product'), 'EP-other');
    linkedCommit(T, '../../product');
    const r = runGate(script, T);
    assert.equal(r.code, 1, `${tag}: ${r.out}`);
    assert.match(r.out, new RegExp(`FAIL \\[${tag}\\]: \\w+ EP-demo-S01-T01 -> epic EP-demo does not exist in the product repo \\(orphan story link\\)\\. Check the story id in the Task trailer; if EP-demo is new, merge its Shape review PRs into the Product's default branch first\\.`), `${tag}: ${r.out}`);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

for (const [name, script, tag] of [['spec-link', SPEC_LINK, 'spec-link'], ['lineage-check', LINEAGE, 'lineage-check'], ['epic-open', EPIC_OPEN, 'epic-open'], ['reconcile-debt', DEBT, 'reconcile-debt']]) {
  test(`${name} gate: a commit with a huge run of Task trailers gets a verdict, not a silent exit (E117 review 7)`, () => {
    // `sed | head -1` left sed writing into a closed pipe; under pipefail the gate died with 141 and no message.
    const T = scaffoldRepo();
    seedProductEpic(path.join(T, 'product'), 'EP-demo', { stories: { 'EP-demo-S01': 'in-progress' } });
    commit(T, `feat: add thing\n\n${Array.from({ length: 4000 }, () => 'Task: EP-demo-S01-T01').join('\n')}`, {
      'src/thing.js': 'x',
      'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-demo', 'product-repo': '../../product' }),
    });
    const r = runGate(script, T);
    assert.equal(r.code, 0, `a silent exit is 141:\n${r.out}`);
    assert.ok(r.out.includes(`PASS [${tag}]`), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('contract-check gate: a slice under a folder that is not a story ID is refused by name (E117 review 1)', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: widen API\n\nContract-Change: yes', { 'specs/EP-demo-S1x/contracts/api.md': 'new endpoint\n' });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL \[contract-check\]: specs\/EP-demo-S1x\/contracts is not under a story ID/);
  fs.rmSync(T, { recursive: true, force: true });
});

// E118. link.md's `epic:` is the PR's to write. A story of the epic each gate FAILs on names another,
// clean, epic instead; the gate must refuse the mismatch, not gate the epic the PR named.
for (const g of GATES.filter((x) => x.name !== 'contract-check')) {
  test(`${g.name} gate: a link.md whose epic: is not the story's own is refused (E118)`, () => {
    const T = scaffoldRepo();
    const productConfig = path.join(T, 'product');
    g.seed(productConfig);
    seedProductEpic(productConfig, 'EP-other', { stories: { 'EP-other-S01': 'in-progress' } }); // open, genesis, no debt
    commit(T, 'feat: add thing\n\nTask: EP-demo-S01-T01', {
      'src/thing.js': 'x',
      'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-other', 'product-repo': '../../product' }),
    });
    const r = runGate(g.script, T);
    assert.equal(r.code, 1, `the PR must not choose the epic that is gated:\n${r.out}`);
    assert.match(r.out, /specs\/EP-demo-S01\/link\.md says epic: EP-other, but EP-demo-S01 is a story of EP-demo\./);
    assert.match(r.out, /A story's epic is the prefix of its ID/);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('epic-open gate: a base link.md with no product-repo takes the one this PR adds (E117)', () => {
  // The base value wins only when there is one. Otherwise a link.md that never had a product-repo — which
  // epic-open FAILs as malformed — could never be fixed: the fixing PR would be read by the broken value.
  const T = scaffoldRepo();
  seedProductEpic(path.join(T, 'product'), 'EP-demo', { stories: { 'EP-demo-S01': 'in-progress' } });
  onBase(T, { 'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-demo' }) });
  linkedCommit(T, '../../product');
  const r = runGate(EPIC_OPEN, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /epic is open/);
  assert.doesNotMatch(r.out, /changes product-repo/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: an untracked Product checked out inside the repo is read as it is (E117)', () => {
  // The CI layout: actions/checkout can only place a second repo inside the workspace. Not the PR's.
  const T = scaffoldRepo();
  const hash = 'c'.repeat(64);
  seedProductLock(T, 'EP-demo', hash);
  commit(T, 'feat: widen API\n\nContract-Change: yes', {
    'specs/EP-demo-S01/contracts/api.md': 'new endpoint\n',
    'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', 'product-repo': '../../product', 'contract-lock': `sha256:${hash}` }),
  });
  const r = runGate(CONTRACT, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /hash matches the product lock/);
  assert.doesNotMatch(r.out, /kept in this repo|names product-repo/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('all four gates that read the Product settings carry the SAME resolution block, byte for byte', () => {
  // The gates are standalone by design, so the block is duplicated rather than sourced — and issue
  // #149 was caused by exactly that duplication drifting. Pin it.
  const region = (file) => {
    const src = fs.readFileSync(path.join(CHECKS, file), 'utf8');
    const start = src.indexOf('# --- shared link.md resolution');
    const end = src.indexOf('\nresolve_product() {');
    assert.ok(start >= 0 && end > start, `${file}: shared block not found`);
    return src.slice(start, src.indexOf('\n}\n', end) + 3);
  };
  const canonical = region('contract-check.sh');
  for (const f of ['lineage-check.sh', 'epic-open.sh', 'reconcile-debt-check.sh']) {
    assert.equal(region(f), canonical, `${f} drifted from the canonical resolution block`);
  }
});

// Every gate that takes a `<base>`, by the path a test can read it from. The set is deliberately
// wider than CHECKS: `checks/verified-commits.sh` is the copy this repo's own CI runs (kept in sync by
// hand), and backfill-check.sh lives in a different skill — both were left behind by an earlier
// base-default change, which is precisely the drift this pins.
const BASE_TAKING_GATES = [
  'skills/yad-checks/templates/checks/contract-check.sh',
  'skills/yad-checks/templates/checks/spec-link.sh',
  'skills/yad-checks/templates/checks/lineage-check.sh',
  'skills/yad-checks/templates/checks/epic-open.sh',
  'skills/yad-checks/templates/checks/reconcile-debt-check.sh',
  'skills/yad-checks/templates/checks/commit-message.sh',
  'skills/yad-checks/templates/checks/risk-map-check.sh',
  'skills/yad-checks/templates/checks/ledger-guard.sh',
  'skills/yad-checks/templates/checks/verified-commits.sh',
  'skills/yad-backfill/templates/checks/backfill-check.sh',
  'checks/verified-commits.sh', // yadflow's own installed copy — its CI executes this one
];

test('every base-taking gate carries the SAME base-resolution block, byte for byte', () => {
  // Same reason as the link.md block above: duplicated by design, so it has to be pinned. A gate that
  // drifts back to a hardcoded `origin/main` diffs a different range than its siblings on the same
  // repo (issue #161), which is exactly the class of divergence #149 came from.
  const region = (file) => {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const start = src.indexOf('# --- shared base resolution');
    const end = src.indexOf('\nresolve_base() {');
    assert.ok(start >= 0 && end > start, `${file}: base-resolution block not found`);
    return src.slice(start, src.indexOf('\n}\n', end) + 3);
  };
  const [first, ...rest] = BASE_TAKING_GATES;
  const canonical = region(first);
  for (const f of rest) {
    assert.equal(region(f), canonical, `${f} drifted from the canonical base-resolution block`);
  }
});

// E122: every gate that reads the Product's settings reads them through ONE block, byte for byte — twelve
// copies of a rule drift one arm at a time unless something pins them together.
const SETTINGS_GATES = [...BASE_TAKING_GATES, 'skills/yad-checks/templates/checks/product-checkout.sh'];
// The shared part is the function; the line that calls it is each gate's own, because one gate is
// advisory (risk-map never fails the build, so a disagreement is a note there).
const settingsBlock = (file) => {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const start = src.indexOf('# --- shared Product settings file');
  const fn = src.indexOf('\nproduct_config() {\n', start);
  const end = src.indexOf('\n}\n', fn);
  assert.ok(start >= 0 && fn > start && end > fn, `${file}: the Product settings block was not found`);
  return src.slice(start, end + 3);
};
const RISK_MAP_GATE = 'skills/yad-checks/templates/checks/risk-map-check.sh';

test('every gate that reads the Product settings carries the SAME settings block, and reads nothing else (E122)', () => {
  const canonical = settingsBlock(SETTINGS_GATES[0]);
  for (const f of SETTINGS_GATES) {
    assert.equal(settingsBlock(f), canonical, `${f} drifted from the canonical settings block`);
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    // The old default is gone everywhere: a gate that still says it reads hub.json first.
    assert.doesNotMatch(src, /SDLC_HUB_CONFIG:-\.sdlc\/hub\.json/, `${f} still defaults to hub.json`);
    // Every blocking gate stops on a disagreement, right after the block; the advisory one notes it.
    const call = f === RISK_MAP_GATE ? 'if ! PRODUCT_CONFIG="$(product_config 2>/dev/null)"; then\n' : 'PRODUCT_CONFIG="$(product_config)" || exit 1\n';
    const at = src.indexOf(settingsBlock(f)) + settingsBlock(f).length;
    assert.equal(src.slice(at, at + call.length) === call || src.indexOf(call, at) > at, true, `${f}: the settings block is not followed by its call`);
    if (f !== RISK_MAP_GATE) assert.equal(src.slice(at, at + call.length), call, `${f}: the call must follow the block directly`);
    // ...and nothing reads the file before the block has resolved it: `resolve_base` is only DEFINED
    // above, so what counts is where it runs, and every read outside it.
    const outside = src.replace(/\nresolve_base\(\) \{\n[\s\S]*?\n\}\n/, '\n');
    const reads = [outside.indexOf('$(resolve_base)'), outside.indexOf('"$PRODUCT_CONFIG"')].filter((i) => i >= 0);
    assert.ok(reads.length && Math.min(...reads) > outside.indexOf(call), `${f}: the settings are read before they are resolved`);
  }
});

test('the settings block: new name first, the old as a fallback, and two that disagree FAIL (E122)', () => {
  const block = settingsBlock(SETTINGS_GATES[0]);
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-settings-'));
  fs.mkdirSync(path.join(T, '.sdlc'));
  const put = (name, body) => (body === null ? fs.rmSync(path.join(T, name), { force: true }) : fs.writeFileSync(path.join(T, name), body));
  const run = (env = {}) => {
    const r = spawnSync('bash', ['-c', `set -euo pipefail\n${block}PRODUCT_CONFIG="$(product_config)" || exit 1\nprintf '%s' "$PRODUCT_CONFIG"`], {
      cwd: T, encoding: 'utf8', env: { ...GIT_ENV, ...env },
    });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  try {
    const A = '{"platform":"github"}\n';
    const B = '{"platform":"gitlab"}\n';
    const rows = [
      // [product.json, hub.json, env, exit, path read or message]
      [A, A, {}, 0, '.sdlc/product.json'],
      [A, null, {}, 0, '.sdlc/product.json'],
      [null, A, {}, 0, '.sdlc/hub.json'],
      [null, null, {}, 0, '.sdlc/hub.json'], // no Product settings at all: the old behaviour, nothing to read
      [A, B, {}, 1, /\.sdlc\/product\.json and \.sdlc\/hub\.json say different things — .* In the Product, run `yad migrate --apply --keep product` \(or `--keep hub`\) to choose the copy to keep, then commit both files\./],
      // The environment names the file: it wins over the disk, and the disk's drift is not its business.
      [A, B, { SDLC_PRODUCT_CONFIG: 'p.json' }, 0, 'p.json'],
      [A, B, { SDLC_HUB_CONFIG: 'h.json' }, 0, 'h.json'],
      [A, A, { SDLC_PRODUCT_CONFIG: 'p.json', SDLC_HUB_CONFIG: 'p.json' }, 0, 'p.json'],
      [A, A, { SDLC_PRODUCT_CONFIG: 'p.json', SDLC_HUB_CONFIG: 'same.json' }, 0, 'p.json'],
      [A, A, { SDLC_PRODUCT_CONFIG: 'p.json', SDLC_HUB_CONFIG: 'h.json' }, 1, /SDLC_PRODUCT_CONFIG \(p\.json\) and SDLC_HUB_CONFIG \(h\.json\) name files that say different things/],
    ];
    put('p.json', A); put('same.json', A); put('h.json', B);
    for (const [prod, legacy, env, code, want] of rows) {
      put('.sdlc/product.json', prod);
      put('.sdlc/hub.json', legacy);
      const r = run(env);
      const label = `${prod ? 'product' : '-'}/${legacy ? 'hub' : '-'} ${JSON.stringify(env)}`;
      assert.equal(r.code, code, `${label}: ${r.err}`);
      if (typeof want === 'string') assert.equal(r.out, want, label);
      else { assert.match(r.err, want, label); assert.match(r.err, /^FAIL \[product-settings\]/, label); assert.equal(r.out, '', label); }
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('risk-map stays advisory on two settings files that disagree, and reads them from the repo root (E122)', () => {
  const T = scaffoldRepo();
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, '.sdlc/product.json'), '{"default_branch":"main"}\n');
  fs.writeFileSync(path.join(T, '.sdlc/hub.json'), '{"default_branch":"trunk"}\n');
  commit(T, 'feat: a thing', { 'src/a.js': 'x\n' });
  let r = runGate(path.join(CHECKS, 'risk-map-check.sh'), T, []);
  assert.equal(r.code, 0, `advisory means exit 0 on every input:\n${r.out}`);
  assert.match(r.out, /note \[risk-map\]: \.sdlc\/product\.json and \.sdlc\/hub\.json say different things .* in the Product, run `yad migrate --apply --keep product` \(or `--keep hub`\)\./);
  assert.doesNotMatch(r.out, /FAIL \[product-settings\]/);
  // From a subfolder: the settings are the root's, so the same note, not a silent pass on nothing.
  fs.mkdirSync(path.join(T, 'src/deep'), { recursive: true });
  r = runGate(path.join(CHECKS, 'risk-map-check.sh'), path.join(T, 'src/deep'), []);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /note \[risk-map\]: \.sdlc\/product\.json and \.sdlc\/hub\.json say different things/);
  // `--level` answers in machine lines on stdout (read by risk-route.sh); the note goes to stderr there.
  // No base named (GIT_ENV has no SDLC_BASE), so `resolve_base` runs and reads the settings file.
  const lv = spawnSync('bash', [path.join(CHECKS, 'risk-map-check.sh'), '--level'], { cwd: T, encoding: 'utf8', env: GIT_ENV });
  assert.equal(lv.status, 0, lv.stderr);
  assert.doesNotMatch(lv.stdout, /note \[risk-map\]|say different things/, `stdout is machine lines only: ${JSON.stringify(lv.stdout)}`);
  assert.ok(lv.stdout.trim(), 'and it still answers');
  assert.match(lv.stderr, /note \[risk-map\]: \.sdlc\/product\.json and \.sdlc\/hub\.json say different things/);
  assert.doesNotMatch(lv.stderr, /No such file or directory/, 'no stray error from reading an empty file name');
  // The common case: a code repo with no settings file at all. Every gate's `resolve_base` reads it; a
  // missing file must say nothing (bash reports `< file` before a trailing `2>/dev/null` applies).
  for (const n of ['product.json', 'hub.json']) fs.rmSync(path.join(T, '.sdlc', n));
  const none = spawnSync('bash', [path.join(CHECKS, 'risk-map-check.sh'), '--level'], { cwd: T, encoding: 'utf8', env: GIT_ENV });
  assert.equal(none.status, 0, none.stderr);
  assert.doesNotMatch(none.stderr, /No such file or directory/, 'no stray error from a missing settings file');
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: no settings file at all passes quietly — no stray "No such file" on stderr (E122)', () => {
  const T = scaffoldRepo();
  const r = spawnSync('bash', [LEDGER_GUARD, 'main'], { cwd: T, encoding: 'utf8', env: GIT_ENV });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /PASS \[ledger-guard\]/);
  assert.doesNotMatch(r.stderr, /No such file or directory/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard reads the new settings name first, and guards on a Product that has only it (E122)', () => {
  // Verified under product.json alone: guarded. The same under hub.json alone: still guarded (older Products).
  for (const name of ['product.json', 'hub.json']) {
    const T = scaffoldRepo();
    seedLedgerOnBase(T);
    for (const n of ['product.json', 'hub.json']) fs.rmSync(path.join(T, '.sdlc', n), { force: true });
    fs.writeFileSync(path.join(T, '.sdlc', name), '{"platform":"github","ledger":"verified"}\n');
    commit(T, 'hand-edit the index', { '.sdlc/index.json': '{"inputs":"x","items":[]}\n' });
    const r = runGate(LEDGER_GUARD, T);
    assert.equal(r.code, 1, `${name}: ${r.out}`);
    assert.match(r.out, /→ \.sdlc\/index\.json/, name);
    fs.rmSync(T, { recursive: true, force: true });
  }
  // product.json says local and wins; a stale hub.json that says verified is a drift, which FAILS loudly
  // rather than guarding or not guarding on a guess.
  const T = scaffoldRepo();
  seedLedgerOnBase(T);
  fs.writeFileSync(path.join(T, '.sdlc/product.json'), '{"platform":"github","ledger":"local"}\n');
  fs.writeFileSync(path.join(T, '.sdlc/hub.json'), '{"platform":"github","ledger":"verified"}\n');
  commit(T, 'hand-edit the index', { '.sdlc/index.json': '{"inputs":"x","items":[]}\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL \[product-settings\]: \.sdlc\/product\.json and \.sdlc\/hub\.json say different things/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('every base-taking gate actually CONSUMES resolve_base (no hardcoded origin/main default)', () => {
  // Pinning the helper alone leaves the two lines that use it unpinned — a gate could carry the block
  // verbatim and still assign `BASE="${1:-${SDLC_BASE:-origin/main}}"`, i.e. exactly the drift the pin
  // above exists to catch, with the test passing.
  for (const f of BASE_TAKING_GATES) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(src, /SDLC_BASE:-origin\/main/, `${f} still hardcodes the origin/main default`);
    assert.match(src, /^BASE="\$\{(1|ARGS\[0\]):-\$\{SDLC_BASE:-\$\(resolve_base\)\}\}"$/m,
      `${f} does not assign BASE from resolve_base`);
    // ...and says which base it picked when nothing named one.
    assert.match(src, /\|\| echo "note \[[a-z-]+\]: no base given — diffing against '\$\{BASE\}'\."$/m,
      `${f} does not report an auto-resolved base`);
  }
});

test('epic-open gate: an ABSOLUTE product-repo reaches the Product and refuses a SEALED epic', () => {
  const T = scaffoldRepo();
  const productConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
  seedProductEpic(productConfig, 'EP-demo', { stories: { 'EP-demo-S01': 'shipped' } });
  linkedCommit(T, productConfig);
  const r = runGate(EPIC_OPEN, T);
  assert.equal(r.code, 1, 'a sealed epic must fail, not defer');
  assert.match(r.out, /targets SEALED epic EP-demo/);
  fs.rmSync(productConfig, { recursive: true, force: true });
  fs.rmSync(T, { recursive: true, force: true });
});

test('epic-open gate: an open epic (an unshipped story) passes', () => {
  const T = scaffoldRepo();
  const productConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
  seedProductEpic(productConfig, 'EP-demo', { stories: { 'EP-demo-S01': 'shipped', 'EP-demo-S02': 'in-progress' } });
  linkedCommit(T, productConfig);
  const r = runGate(EPIC_OPEN, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /epic is open — has unshipped stories/);
  fs.rmSync(productConfig, { recursive: true, force: true });
  fs.rmSync(T, { recursive: true, force: true });
});

test('epic-open gate: a retired story is owed nothing, and the gate and sealedEpic agree on each shape (#621)', async () => {
  const { sealedEpic } = await import('./thread.mjs');
  const T = scaffoldRepo();
  const productConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
  try {
    const dir = seedProductEpic(productConfig, 'EP-demo', { stories: { 'EP-demo-S01': 'shipped', 'EP-demo-S02': 'approved' } });
    linkedCommit(T, productConfig);
    const bs = (v) => {
      fs.mkdirSync(path.join(dir, '.sdlc/build-state'), { recursive: true });
      fs.writeFileSync(path.join(dir, '.sdlc/build-state/EP-demo-S02.json'), `${JSON.stringify(v, null, 2)}\n`);
    };
    const lane = { status: 'skipped', record: { reason: 'retired' } };
    for (const [why, v, sealed] of [
      ['retired, S01 shipped', { story: 'EP-demo-S02', retired: { reason: 'moved', by: 'sam', date: '2026-11-21' }, repos: { api: lane } }, true],
      ['a record with no reason', { story: 'EP-demo-S02', retired: {}, repos: {} }, true],
      ['only a lane reason says retired', { story: 'EP-demo-S02', repos: { api: lane } }, false],
      ['a repo named retired', { story: 'EP-demo-S02', repos: { retired: lane } }, false],
    ]) {
      bs(v);
      const r = runGate(EPIC_OPEN, T);
      assert.equal(r.code, sealed ? 1 : 0, `${why}: ${r.out}`);
      assert.match(r.out, sealed ? /targets SEALED epic EP-demo \(all stories shipped or retired\)/ : /epic is open — has unshipped stories/, why);
      assert.equal(sealedEpic(productConfig, 'EP-demo'), sealed, `sealedEpic agrees: ${why}`);
    }
    // The shell reads only the shape yad writes (two-space indent, one key per line). A record written
    // another way — on one line, or indented with a tab — reads as not retired: the story is still owed,
    // so the epic stays open. (sealedEpic parses the JSON, so it reads both as retired.)
    const raw = (text) => fs.writeFileSync(path.join(dir, '.sdlc/build-state/EP-demo-S02.json'), text);
    for (const [why, text] of [
      ['minified', '{"story":"EP-demo-S02","retired":{"reason":"moved"},"repos":{}}\n'],
      ['tab-indented', '{\n\t"story": "EP-demo-S02",\n\t"retired": {\n\t\t"reason": "moved"\n\t},\n\t"repos": {}\n}\n'],
    ]) {
      raw(text);
      const r = runGate(EPIC_OPEN, T);
      assert.equal(r.code, 0, `${why}: ${r.out}`);
      assert.match(r.out, /epic is open — has unshipped stories/, why);
    }
    // Every story retired, none shipped: nothing was built, so the epic is open.
    fs.writeFileSync(path.join(dir, 'stories/EP-demo-S01.md'), linkMd({ story: 'EP-demo-S01', status: 'approved' }) + '\n# EP-demo-S01\n');
    fs.writeFileSync(path.join(dir, '.sdlc/build-state/EP-demo-S01.json'), `${JSON.stringify({ story: 'EP-demo-S01', retired: { reason: 'x' }, repos: {} }, null, 2)}\n`);
    bs({ story: 'EP-demo-S02', retired: { reason: 'x' }, repos: {} });
    // The commit names S01, now retired, so the gate fails on that — never on a seal.
    const all = runGate(EPIC_OPEN, T);
    assert.equal(all.code, 1, all.out);
    assert.match(all.out, /names EP-demo-S01, which is retired/);
    assert.doesNotMatch(all.out, /SEALED/);
    assert.equal(sealedEpic(productConfig, 'EP-demo'), false);
  } finally {
    fs.rmSync(productConfig, { recursive: true, force: true });
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('epic-open gate: a change whose Task trailer names a retired story fails — it owes no Build work (#621 review)', () => {
  const T = scaffoldRepo();
  const productConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
  try {
    const dir = seedProductEpic(productConfig, 'EP-demo', { stories: { 'EP-demo-S01': 'approved', 'EP-demo-S02': 'approved' } });
    fs.mkdirSync(path.join(dir, '.sdlc/build-state'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.sdlc/build-state/EP-demo-S01.json'), `${JSON.stringify({ story: 'EP-demo-S01', retired: { reason: 'moved', by: 'sam', date: '2026-11-21' }, repos: {} }, null, 2)}\n`);
    linkedCommit(T, productConfig);   // Task: EP-demo-S01-T01
    const r = runGate(EPIC_OPEN, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /FAIL \[epic-open\]: .* names EP-demo-S01, which is retired \(it will not be built, so it owes no Build work\)/);
    assert.doesNotMatch(r.out, /SEALED/, 'the epic is open: S02 is still owed');
  } finally {
    fs.rmSync(productConfig, { recursive: true, force: true });
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('reconcile-debt gate: an ABSOLUTE product-repo reaches the Product and freezes the thread', () => {
  const T = scaffoldRepo();
  const productConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
  // EP-demo threads off EP-root; the sibling hotfix EP-fix (same thread) carries OPEN debt.
  seedProductEpic(productConfig, 'EP-root');
  seedProductEpic(productConfig, 'EP-demo', { fm: { kind: 'change', parent: 'EP-root' } });
  seedProductEpic(productConfig, 'EP-fix', {
    fm: { kind: 'hotfix', parent: 'EP-root' },
    debt: [{ status: 'open', reason: 'ship-first hotfix' }],
  });
  linkedCommit(T, productConfig);
  const r = runGate(DEBT, T);
  assert.equal(r.code, 1, 'open thread debt must freeze the thread, not defer');
  assert.match(r.out, /thread EP-root carries OPEN hotfix debt/);
  // What to change: the ledger's full path, and the command that lists it (#386).
  assert.match(r.out, /^ {4}EP-fix — epics\/EP-fix\/\.sdlc\/reconcile-debt\.json$/m);
  assert.match(r.out, /set each open entry's\n\s+"status" to "paid" in each file listed above, in the Product \(`yad reconcile check` there lists every open entry\)/);
  fs.rmSync(productConfig, { recursive: true, force: true });
  fs.rmSync(T, { recursive: true, force: true });
});

// A PATH of the fixture's bin ONLY — this node binary and the few externals the scripts call are
// symlinked in — so no corepack of the host (nvm, setup-node, a nodesource /usr/bin/corepack, docker
// images) can leak in and satisfy the guard, or worse, be run against the host. The helper proves
// the isolation before the test relies on it.
const isolatedPath = (bin) => {
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  for (const tool of ['bash', 'dirname']) {
    const found = execFileSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim();
    fs.symlinkSync(found, path.join(bin, tool));
  }
  const PATH = bin;
  const probe = spawnSync(path.join(bin, 'bash'), ['-c', 'command -v corepack'], { env: { PATH }, encoding: 'utf8' });
  assert.equal(probe.error, undefined, probe.error?.message);
  assert.notEqual(probe.status, 0, `corepack must not be reachable on the isolated PATH (found ${probe.stdout.trim()})`);
  return PATH;
};
const withoutCorepack = (T, env) => {
  fs.rmSync(path.join(T, 'bin/corepack'));
  return { ...env, PATH: isolatedPath(path.join(T, 'bin')) };
};

// ---------- build-test-lint.sh ----------
const BTL = path.join(CHECKS, 'build-test-lint.sh');
const INSTALL_DEPS = path.join(CHECKS, 'install-deps.sh');
const COREPACK_SHA512_HEX_LENGTH = 128;
const npmStub = (lint, build, test_) => JSON.stringify({
  name: 'fixture', version: '0.0.0',
  scripts: { lint, build, test: test_ },
});

// #496: a Unity project is skipped with a note, and a change cannot skip a Node repo by deleting package.json.
const UNITY = { 'ProjectSettings/ProjectVersion.txt': 'm_EditorVersion: 2022.3.20f1\n', 'Assets/.keep': '' };
test('#496: a Unity project skips both scripts, with no base and with a base that has no package.json', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: unity', UNITY);
  for (const [script, re] of [[INSTALL_DEPS, /SKIP \[install-deps\]: a Unity project/], [BTL, /SKIP \[build\/test\/lint\]: a Unity project .*GameCI/]]) {
    for (const args of [[], ['main']]) {
      // No base in a local run with no remote: only the files decide. CI sets CI, which would refuse it.
      const r = runGate(script, T, args, { CI: '' });
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, re);
    }
  }
  fs.rmSync(T, { recursive: true, force: true });
});

test('#496: deleting package.json and adding Unity paths does not skip a Node repo; an unread base does not either', () => {
  const T = scaffoldRepo();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: node', { 'package.json': npmStub('node -e ""', 'node -e ""', 'node -e ""') });
  git(T, 'checkout', '-q', '-b', 'feat');
  fs.rmSync(path.join(T, 'package.json'));
  commit(T, 'chore: unity', UNITY);
  for (const script of [INSTALL_DEPS, BTL]) {
    const r = runGate(script, T, ['main']);
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, /main has a package\.json, so removing it here does not skip/);
    const u = runGate(script, T, ['origin/nowhere']);
    assert.notEqual(u.code, 0, u.out);
    assert.match(u.out, /could not be read, so the Unity project is not skipped/);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

test('#496 review: with no base the gate finds origin/main, and in CI with none found it refuses', () => {
  const T = scaffoldRepo();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: node', { 'package.json': npmStub('node -e ""', 'node -e ""', 'node -e ""') });
  git(T, 'update-ref', 'refs/remotes/origin/main', 'main');
  git(T, 'checkout', '-q', '-b', 'feat');
  fs.rmSync(path.join(T, 'package.json'));
  commit(T, 'chore: unity', UNITY);
  const r = runGate(BTL, T, []);
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.out, /origin\/main has a package\.json/);
  const U = scaffoldRepo();
  commit(U, 'chore: unity', UNITY);
  const ci = runGate(BTL, U, [], { CI: 'true' });
  assert.notEqual(ci.code, 0, ci.out);
  assert.match(ci.out, /no base branch was given or found/);
  const local = runGate(BTL, U, [], { CI: '' });
  assert.equal(local.code, 0, local.out);
  for (const d of [T, U]) fs.rmSync(d, { recursive: true, force: true });
});

test('#496: half a Unity project, or one with a package.json, is not skipped', () => {
  for (const files of [{ 'ProjectSettings/ProjectVersion.txt': 'x' }, { 'Assets/.keep': '' }, { 'ProjectSettings/ProjectVersion.txt': 'x', Assets: 'a file' }]) {
    const T = scaffoldRepo();
    commit(T, 'chore: half', files);
    const r = runGate(BTL, T, []);
    assert.notEqual(r.code, 0, r.out);
    assert.doesNotMatch(r.out, /SKIP/);
    fs.rmSync(T, { recursive: true, force: true });
  }
  const T = scaffoldRepo();
  commit(T, 'chore: unity with tooling', { ...UNITY, 'package.json': npmStub('node -e ""', 'node -e ""', 'node -e ""') });
  const r = runGate(BTL, T, []);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS \[build\/test\/lint\]/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('#496: both CI files pass the base branch to install-deps and build-test-lint', () => {
  const gh = fs.readFileSync(path.join(ROOT, 'skills/yad-checks/templates/github/yad-checks.yml'), 'utf8');
  const gl = fs.readFileSync(path.join(ROOT, 'skills/yad-checks/templates/gitlab/yad-checks.gitlab-ci.yml'), 'utf8');
  for (const s of ['install-deps.sh', 'build-test-lint.sh']) {
    assert.ok(gh.includes(`bash "$YAD_CHECKS/${s}" "origin/$YAD_BASE"\n        env: { YAD_BASE: "\${{ github.base_ref }}" }`), s);
    assert.ok(gl.includes(`bash "$YAD_CHECKS/${s}" "origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"`), s);
  }
});

// #703: GitHub pastes a `${{ }}` value into a run: script's text before the shell reads it, so a value
// with shell characters would run as code. Every value reaches a script through the step's env: instead.
// Returns each `${{` found inside a run: script, as "<line>: <text>": a one-line `run: <cmd>`, or the
// lines of a `run: |` / `run: >` block (it ends at the first line indented no deeper than its key).
function runScriptExpressions(text) {
  const found = [];
  let block = -1; // the indent of the open block's `run:` key, or -1 outside one
  text.split('\n').forEach((line, i) => {
    const indent = line.match(/^ */)[0].length;
    if (block >= 0) {
      if (line.trim() === '' || indent > block) {
        if (line.includes('${{')) found.push(`${i + 1}: ${line.trim()}`);
        return;
      }
      block = -1;
    }
    const m = line.match(/^( *)(?:- )?run: *(.*)$/);
    if (!m) return;
    const key = m[1].length + (line.slice(m[1].length).startsWith('- ') ? 2 : 0);
    if (/^[|>][-+0-9]*\s*(#.*)?$/.test(m[2])) block = key;
    else if (m[2].includes('${{')) found.push(`${i + 1}: ${line.trim()}`);
  });
  return found;
}

test('#703: no GitHub workflow template puts a ${{ }} value inside a run: script', () => {
  const dirs = fs.readdirSync(path.join(ROOT, 'skills')).map((s) => `skills/${s}/templates/github`).filter((d) => fs.existsSync(path.join(ROOT, d)));
  const files = dirs.flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.yml')).map((f) => `${d}/${f}`));
  assert.ok(files.length >= 7, 'found the GitHub templates');
  for (const f of files) assert.deepEqual(runScriptExpressions(fs.readFileSync(path.join(ROOT, f), 'utf8')), [], f);
  // The finder itself: it catches the old one-line form and a value inside a block, and passes env: values.
  assert.deepEqual(runScriptExpressions('      - run: bash "$YAD_CHECKS/spec-link.sh" "origin/${{ github.base_ref }}"\n'), ['1: - run: bash "$YAD_CHECKS/spec-link.sh" "origin/${{ github.base_ref }}"']);
  assert.deepEqual(runScriptExpressions('        run: |2\n          x="${{ github.head_ref }}"\n'), ['2: x="${{ github.head_ref }}"']);
  assert.deepEqual(runScriptExpressions('        run: |\n          before="${{ github.event.before }}"\n\n          echo ok\n      - name: next\n'), ['2: before="${{ github.event.before }}"']);
  assert.deepEqual(runScriptExpressions('      - run: bash "$YAD_CHECKS/x.sh" "origin/$YAD_BASE"\n        env: { YAD_BASE: "${{ github.base_ref }}" }\n        with: { a: "${{ env.A }}" }\n'), []);
});

// A plain (unquoted) one-line YAML value may not hold ': ': YAML reads it as a nested key, and GitHub or GitLab
// refuses the whole file, so the workflow never runs (4.16.0 shipped one in yad-gate-sync.yml: no review gate
// advanced on merge). Block scalars (| or >) and their indented lines are text, so they are skipped.
function colonInPlainValues(text) {
  const found = [];
  let blockIndent = -1;
  text.split('\n').forEach((line, i) => {
    const indent = line.length - line.trimStart().length;
    if (blockIndent >= 0) {
      if (line.trim() === '' || indent > blockIndent) return;
      blockIndent = -1;
    }
    if (/^\s*#/.test(line)) return;
    const m = /^(\s*(?:- )?)([A-Za-z0-9_.${}-]+|"[^"]*"|'[^']*'):\s+(.*)$/.exec(line);
    if (!m) return;
    const value = m[3].replace(/(^|\s+)#.*$/, '');
    if (/^[|>][-+0-9]*$/.test(value)) { blockIndent = indent + (m[1].includes('- ') ? 2 : 0); return; }
    if (/^["'[{&*!]/.test(value)) return;
    if (/:\s/.test(value)) found.push(`${i + 1}: ${line.trim()}`);
  });
  return found;
}

test('no workflow template holds ": " inside a plain one-line value, which makes the platform refuse the file', () => {
  const dirs = fs.readdirSync(path.join(ROOT, 'skills')).flatMap((s) => ['github', 'gitlab'].map((p) => `skills/${s}/templates/${p}`)).filter((d) => fs.existsSync(path.join(ROOT, d)));
  const files = dirs.flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /\.ya?ml$/.test(f)).map((f) => `${d}/${f}`));
  assert.ok(files.length >= 12, 'found the GitHub and GitLab templates');
  for (const f of files) assert.deepEqual(colonInPlainValues(fs.readFileSync(path.join(ROOT, f), 'utf8')), [], f);
  // The finder itself: it catches the 4.16.0 line, and passes quoted values, block scalars and comments.
  assert.deepEqual(colonInPlainValues('        run: echo "yad-gate-sync: nothing changed"\n'), ['1: run: echo "yad-gate-sync: nothing changed"']);
  assert.deepEqual(colonInPlainValues('      - name: a: b\n'), ['1: - name: a: b']);
  assert.deepEqual(colonInPlainValues('        run: |\n          echo "a: b"\n      - run: >\n          x: y\n'), []);
  assert.deepEqual(colonInPlainValues('  if: "a: b"\n  name: \'c: d\'\n  key: value   # note: fine\n  product:   # repo:product; old: `x:`\n'), []);
});

test('build-test-lint gate: all green scripts pass', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: wire scripts', {
    'package.json': npmStub('node -e ""', 'node -e ""', 'node -e ""'),
  });
  const r = runGate(BTL, T, []);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS \[build\/test\/lint\]/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('build-test-lint gate: failing test script fails the gate', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: wire scripts', {
    'package.json': npmStub('node -e ""', 'node -e ""', 'node -e "process.exit(1)"'),
  });
  const r = runGate(BTL, T, []);
  assert.notEqual(r.code, 0, 'failing tests must fail the gate');
  assert.match(r.out, /FAIL \[build\/test\/lint\]: 'npm run test' failed — the output above says why\. Run it on your machine, fix what it reports, and push again\./);
  fs.rmSync(T, { recursive: true, force: true });
});

test('build-test-lint gate: a failing or missing step is named, and the later steps do not run (#351)', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: wire scripts', {
    'package.json': JSON.stringify({ name: 'fixture', version: '0.0.0', scripts: { lint: 'node -e ""', test: 'node -e ""' } }),
  });
  const r = runGate(BTL, T, []);
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.out, /FAIL \[build\/test\/lint\]: package\.json has no "build" script, or an empty one — add one; the gate runs lint, build and test, in that order\./);
  assert.doesNotMatch(r.out, /\[build\/test\/lint\] test…/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('build-test-lint gate: an empty test script fails — npm would run it as a pass (#351)', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: wire scripts', { 'package.json': npmStub('node -e ""', 'node -e ""', '  ') });
  const r = runGate(BTL, T, []);
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.out, /FAIL \[build\/test\/lint\]: package\.json has no "test" script, or an empty one/);
  assert.doesNotMatch(r.out, /PASS \[build\/test\/lint\]/);
  fs.rmSync(T, { recursive: true, force: true });
});

// A test fixture that passes iff it WAS handed `--maxWorkers=2`.
const requiresFlag = 'process.exit(process.argv.includes("--maxWorkers=2") ? 0 : 1);\n';
// A test fixture that passes iff it was NOT handed any --maxWorkers flag.
const forbidsFlag = 'process.exit(process.argv.some((a) => a.startsWith("--maxWorkers")) ? 1 : 0);\n';

test('build-test-lint gate: forwards --maxWorkers to a jest/vitest test script when capped', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: wire scripts', {
    'package.json': npmStub('node -e ""', 'node -e ""', 'node vitest-stub.mjs'),
    'vitest-stub.mjs': requiresFlag,
  });
  const r = runGate(BTL, T, [], { YAD_TEST_MAX_WORKERS: '2' });
  assert.equal(r.code, 0, r.out); // fixture exits 0 only because the flag arrived
  assert.match(r.out, /PASS \[build\/test\/lint\]/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('build-test-lint gate: does NOT forward --maxWorkers to a non-jest/vitest runner', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: wire scripts', {
    // `node --test`-style script: must stay flag-free even when the cap env is set.
    'package.json': npmStub('node -e ""', 'node -e ""', 'node plain-stub.mjs'),
    'plain-stub.mjs': forbidsFlag,
  });
  const r = runGate(BTL, T, [], { YAD_TEST_MAX_WORKERS: '2' });
  assert.equal(r.code, 0, r.out); // fixture exits 0 only because no flag was forwarded
  fs.rmSync(T, { recursive: true, force: true });
});

test('build-test-lint gate: no cap env means no --maxWorkers even for jest/vitest', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: wire scripts', {
    'package.json': npmStub('node -e ""', 'node -e ""', 'node vitest-stub.mjs'),
    'vitest-stub.mjs': forbidsFlag,
  });
  const r = runGate(BTL, T, []); // YAD_TEST_MAX_WORKERS unset
  assert.equal(r.code, 0, r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('build-test-lint gate: packageManager selects pnpm for every configured script', () => {
  const T = scaffoldRepo();
  const bin = path.join(T, 'bin');
  const commandLog = path.join(T, 'commands.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'pnpm'), '#!/usr/bin/env bash\nprintf \'%s\\n\' "pnpm $*" >> "$YAD_COMMAND_LOG"\n');
  fs.chmodSync(path.join(bin, 'pnpm'), 0o755);
  commit(T, 'chore: wire pnpm scripts', {
    'package.json': JSON.stringify({
      name: 'fixture', version: '0.0.0', packageManager: 'pnpm@9.15.0',
      scripts: { lint: 'eslint .', build: 'nx build', test: 'node --test' },
    }),
    'pnpm-lock.yaml': 'lockfileVersion: 9',
  });
  const r = runGate(BTL, T, [], {
    PATH: `${bin}:${GIT_ENV.PATH}`,
    YAD_COMMAND_LOG: commandLog,
  });
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), [
    'pnpm run --silent lint',
    'pnpm run --silent build',
    'pnpm run --silent test',
    '',
  ].join('\n'));
  fs.rmSync(T, { recursive: true, force: true });
});

// The gate must fail CLOSED on the same inputs install-deps rejects. It once read the spec inside a
// nested $(...), which swallowed the FAIL, fell back to lockfile detection, and PASSed anyway.
for (const [label, packageManager, message] of [
  ['a non-string packageManager', { a: 1 }, /must be a string/],
  ['shell text in packageManager', 'pnpm@9.15.0; touch owned', /exact semantic version/],
  ['an unsupported manager with no npm lockfile', 'yarn@4.0.0', /unsupported packageManager/],
]) {
  test(`build-test-lint gate: fails closed on ${label}`, () => {
    const T = scaffoldRepo();
    commit(T, 'chore: scripts', {
      'package.json': JSON.stringify({
        name: 'fixture', version: '0.0.0', packageManager,
        scripts: { lint: 'true', build: 'true', test: 'true' },
      }),
    });
    const r = runGate(BTL, T);
    assert.notEqual(r.code, 0, 'the gate must not pass on a rejected package.json');
    assert.match(r.out, message);
    assert.doesNotMatch(r.out, /PASS \[build\/test\/lint\]/);
    assert.ok(!fs.existsSync(path.join(T, 'owned')), 'packageManager content was not evaluated');
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('build-test-lint gate: fails closed when package.json is not valid JSON', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: broken manifest', { 'package.json': '{not json' });
  const r = runGate(BTL, T);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /not valid JSON/);
  assert.doesNotMatch(r.out, /\[build\/test\/lint\] lint/, 'no script ran');
  fs.rmSync(T, { recursive: true, force: true });
});

// A pinned npm is activated by Corepack but never shimmed by it, so the gate dispatches `corepack npm`
// for every script — otherwise install ran under the declared version and lint/build/test under the
// image's ambient npm.
test('build-test-lint gate: a pinned npm runs every script through corepack npm', () => {
  const T = scaffoldRepo();
  const bin = path.join(T, 'bin');
  const commandLog = path.join(T, 'commands.log');
  fs.mkdirSync(bin);
  for (const command of ['corepack', 'npm']) {
    fs.writeFileSync(path.join(bin, command), `#!/usr/bin/env bash\nprintf '%s\\n' '${command} '"$*" >> "$YAD_COMMAND_LOG"\n`);
    fs.chmodSync(path.join(bin, command), 0o755);
  }
  commit(T, 'chore: pin npm', {
    'package.json': JSON.stringify({
      name: 'fixture', version: '0.0.0', packageManager: 'npm@10.8.2',
      scripts: { lint: 'eslint .', build: 'tsc', test: 'node --test' },
    }),
    'package-lock.json': 'lock',
  });
  const r = runGate(BTL, T, [], { PATH: `${bin}:${GIT_ENV.PATH}`, YAD_COMMAND_LOG: commandLog });
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), [
    'corepack npm run --silent lint',
    'corepack npm run --silent build',
    'corepack npm run --silent test',
    '',
  ].join('\n'));
  fs.rmSync(T, { recursive: true, force: true });
});

test('build-test-lint gate: a pinned npm without corepack on PATH fails with guidance', () => {
  const T = scaffoldRepo();
  const bin = path.join(T, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'npm'), '#!/usr/bin/env bash\ntouch "$YAD_RAN_NPM"\n');
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  commit(T, 'chore: pin npm', {
    'package.json': JSON.stringify({ name: 'fixture', version: '0.0.0', packageManager: 'npm@10.8.2', scripts: { lint: 'true', build: 'true', test: 'true' } }),
  });
  const ran = path.join(T, 'ran-npm');
  const r = runGate(BTL, T, [], { PATH: isolatedPath(bin), YAD_RAN_NPM: ran });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /corepack is not on PATH/);
  assert.ok(!fs.existsSync(ran), 'the ambient npm did not run in its place');
  fs.rmSync(T, { recursive: true, force: true });
});

// pnpm forwards a literal `--` to the script (npm consumes it), so the cap is passed bare there.
test('build-test-lint gate: the worker cap reaches jest under pnpm without the npm-only `--`', () => {
  const T = scaffoldRepo();
  const bin = path.join(T, 'bin');
  const commandLog = path.join(T, 'commands.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'pnpm'), '#!/usr/bin/env bash\nprintf \'%s\\n\' "pnpm $*" >> "$YAD_COMMAND_LOG"\n');
  fs.chmodSync(path.join(bin, 'pnpm'), 0o755);
  commit(T, 'chore: jest under pnpm', {
    'package.json': JSON.stringify({
      name: 'fixture', version: '0.0.0', packageManager: 'pnpm@9.15.0',
      scripts: { lint: 'true', build: 'true', test: 'jest' },
    }),
    'pnpm-lock.yaml': 'lockfileVersion: 9',
  });
  const r = runGate(BTL, T, [], { PATH: `${bin}:${GIT_ENV.PATH}`, YAD_COMMAND_LOG: commandLog, YAD_TEST_MAX_WORKERS: '2' });
  assert.equal(r.code, 0, r.out);
  const lines = fs.readFileSync(commandLog, 'utf8').trim().split('\n');
  assert.equal(lines.at(-1), 'pnpm run --silent test --maxWorkers=2');
  fs.rmSync(T, { recursive: true, force: true });
});

const packageFixture = ({ packageManager, lockfile }) => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-package-manager-'));
  const bin = path.join(T, 'bin');
  fs.mkdirSync(bin);
  const pkg = { name: 'fixture', version: '0.0.0', scripts: {} };
  if (packageManager !== undefined) pkg.packageManager = packageManager;
  fs.writeFileSync(path.join(T, 'package.json'), JSON.stringify(pkg));
  fs.writeFileSync(path.join(T, lockfile), 'lock');
  const commandLog = path.join(T, 'commands.log');
  for (const command of ['corepack', 'pnpm', 'npm']) {
    const stub = path.join(bin, command);
    fs.writeFileSync(stub, `#!/usr/bin/env bash\nprintf '%s\\n' '${command} '"$*" >> "$YAD_COMMAND_LOG"\n`);
    fs.chmodSync(stub, 0o755);
  }
  const env = { PATH: `${bin}:${GIT_ENV.PATH}`, YAD_COMMAND_LOG: commandLog };
  return { T, commandLog, env };
};

test('install-deps: packageManager selects and pins pnpm with a frozen lockfile', () => {
  const { T, commandLog, env } = packageFixture({
    packageManager: 'pnpm@9.15.0',
    lockfile: 'pnpm-lock.yaml',
  });
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), [
    'corepack enable',
    'corepack prepare pnpm@9.15.0 --activate',
    'pnpm install --frozen-lockfile',
    '',
  ].join('\n'));
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: accepts an exact pnpm version carrying a Corepack integrity suffix', () => {
  const integrity = `sha512.${'a'.repeat(COREPACK_SHA512_HEX_LENGTH)}`;
  const packageManager = `pnpm@9.15.0+${integrity}`;
  const { T, commandLog, env } = packageFixture({
    packageManager,
    lockfile: 'pnpm-lock.yaml',
  });
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), [
    'corepack enable',
    `corepack prepare ${packageManager} --activate`,
    'pnpm install --frozen-lockfile',
    '',
  ].join('\n'));
  fs.rmSync(T, { recursive: true, force: true });
});

for (const packageManager of [
  'pnpm@9.15.0-rc.1',
  'npm@10.8.2-beta.0',
]) {
  test(`install-deps: accepts supported exact packageManager ${packageManager}`, () => {
    const lockfile = packageManager.startsWith('pnpm@') ? 'pnpm-lock.yaml' : 'package-lock.json';
    const { T, commandLog, env } = packageFixture({ packageManager, lockfile });
    const r = runGate(INSTALL_DEPS, T, [], env);
    assert.equal(r.code, 0, r.out);
    assert.ok(fs.existsSync(commandLog), 'the validated package manager ran');
    fs.rmSync(T, { recursive: true, force: true });
  });
}

// Every algorithm Corepack accepts (it hashes with whatever the suffix names — older releases wrote
// sha256, yarn's default is sha224), each at its own digest length.
for (const packageManager of [
  'npm@10.8.2+sha1.0123456789abcdef0123456789abcdef01234567',
  `pnpm@9.15.0+sha224.${'b'.repeat(56)}`,
  `npm@10.8.2+sha256.${'c'.repeat(64)}`,
  `pnpm@9.15.0+sha384.${'d'.repeat(96)}`,
]) {
  test(`install-deps: accepts Corepack integrity suffix ${packageManager.slice(0, 24)}…`, () => {
    const lockfile = packageManager.startsWith('pnpm@') ? 'pnpm-lock.yaml' : 'package-lock.json';
    const { T, commandLog, env } = packageFixture({ packageManager, lockfile });
    const r = runGate(INSTALL_DEPS, T, [], env);
    assert.equal(r.code, 0, r.out);
    assert.ok(fs.readFileSync(commandLog, 'utf8').includes(`corepack prepare ${packageManager} --activate`));
    fs.rmSync(T, { recursive: true, force: true });
  });
}

for (const packageManager of [
  `pnpm@9.15.0+sha512.${'a'.repeat(COREPACK_SHA512_HEX_LENGTH - 1)}`,
  `npm@10.8.2+sha512.${'a'.repeat(COREPACK_SHA512_HEX_LENGTH - 1)}g`,
  `pnpm@9.15.0+sha512.${'a'.repeat(COREPACK_SHA512_HEX_LENGTH)}.extra`,
  'npm@10.8.2+sha1.0123456789abcdef0123456789abcdef0123456', // sha1 digest one short
  `npm@10.8.2+sha256.${'c'.repeat(128)}`, // sha512 length under the sha256 name
  'pnpm@9.15.0+md5.0123456789abcdef0123456789abcdef',
  'npm@10.8.2+build.1',
  `npm@10.8.2+sha512.${'A'.repeat(COREPACK_SHA512_HEX_LENGTH)}`, // Corepack compares lowercase hex
]) {
  test(`install-deps: rejects unsupported Corepack integrity metadata ${packageManager}`, () => {
    const lockfile = packageManager.startsWith('pnpm@') ? 'pnpm-lock.yaml' : 'package-lock.json';
    const { T, commandLog, env } = packageFixture({ packageManager, lockfile });
    const r = runGate(INSTALL_DEPS, T, [], env);
    assert.notEqual(r.code, 0, `${packageManager} must fail closed`);
    assert.match(r.out, /integrity suffix \+<sha1\|sha224\|sha256\|sha384\|sha512>\.<lowercase hex digest>/);
    assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
    fs.rmSync(T, { recursive: true, force: true });
  });
}

for (const packageManager of [
  'pnpm@9',
  'pnpm@9.15',
  'pnpm@9.x',
  'pnpm@latest',
  'pnpm@^9.15.0',
  'npm@10',
  'npm@10.8',
  'npm@10.x',
  'npm@latest',
  'npm@~10.8.2',
]) {
  test(`install-deps: rejects non-exact packageManager ${JSON.stringify(packageManager)}`, () => {
    const lockfile = packageManager.startsWith('pnpm@') ? 'pnpm-lock.yaml' : 'package-lock.json';
    const { T, commandLog, env } = packageFixture({ packageManager, lockfile });
    const r = runGate(INSTALL_DEPS, T, [], env);
    assert.notEqual(r.code, 0, `${packageManager} must fail closed`);
    assert.match(r.out, /exact semantic version/);
    assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('install-deps: a declared packageManager without corepack on PATH fails with guidance', () => {
  const { T, commandLog, env } = packageFixture({ packageManager: 'pnpm@9.15.0', lockfile: 'pnpm-lock.yaml' });
  const r = runGate(INSTALL_DEPS, T, [], withoutCorepack(T, env));
  assert.notEqual(r.code, 0, 'must fail closed');
  assert.match(r.out, /corepack is not on PATH/);
  assert.match(r.out, /YAD_NODE_VERSION/);
  assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
  fs.rmSync(T, { recursive: true, force: true });
});

// A Corepack that exists but cannot activate the version (stale registry keys, offline, unknown
// version) must fail with the same guidance, not a raw error from deep inside the job.
test('install-deps: a corepack that fails to prepare the version fails with guidance', () => {
  const { T, commandLog, env } = packageFixture({ packageManager: 'pnpm@9.15.0', lockfile: 'pnpm-lock.yaml' });
  fs.writeFileSync(path.join(T, 'bin/corepack'), '#!/usr/bin/env bash\n[ "$1" = prepare ] && { echo "Internal Error: Cannot find matching keyid" >&2; exit 1; }\nprintf \'%s\\n\' "corepack $*" >> "$YAD_COMMAND_LOG"\n');
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /could not activate pnpm@9\.15\.0/);
  assert.match(r.out, /YAD_NODE_VERSION/);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), 'corepack enable\n', 'nothing ran after the failed activation');
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: packageManager-absent npm does not need corepack', () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
  const r = runGate(INSTALL_DEPS, T, [], withoutCorepack(T, env));
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), 'npm ci\n');
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: packageManager selects and pins npm before invoking it through Corepack', () => {
  const { T, commandLog, env } = packageFixture({
    packageManager: 'npm@10.8.2',
    lockfile: 'package-lock.json',
  });
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), [
    'corepack enable',
    'corepack prepare npm@10.8.2 --activate',
    'corepack npm ci',
    '',
  ].join('\n'));
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: an npm lockfile preserves the packageManager-absent npm contract', () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), 'npm ci\n');
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: with no packageManager and BOTH lockfiles the historical npm path wins', () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
  fs.writeFileSync(path.join(T, 'pnpm-lock.yaml'), 'lock');
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), 'npm ci\n', 'did not flip to pnpm');
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: with no packageManager and only pnpm-lock.yaml, CI still demands an exact pin', () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'pnpm-lock.yaml' });
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /pnpm CI requires an exact package\.json#packageManager/);
  assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: a UTF-8 byte-order mark on package.json is stripped, as npm does', () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
  fs.writeFileSync(path.join(T, 'package.json'), '\uFEFF' + fs.readFileSync(path.join(T, 'package.json'), 'utf8'));
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), 'npm ci\n');
  fs.rmSync(T, { recursive: true, force: true });
});

for (const [label, body] of [['null', 'null'], ['an array', '[]'], ['a string', '"str"']]) {
  test(`install-deps: a package.json whose top level is ${label} fails with the standard FAIL line`, () => {
    const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
    fs.writeFileSync(path.join(T, 'package.json'), body);
    const r = runGate(INSTALL_DEPS, T, [], env);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /FAIL \[package-manager\]: package\.json must be a JSON object/);
    assert.doesNotMatch(r.out, /TypeError/, 'no raw stack trace');
    assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
    fs.rmSync(T, { recursive: true, force: true });
  });
}

// #383: the parser's own message, with the line and column, says what to fix in package.json.
// Node 18 words parse errors differently ("Unexpected string") and gives a position where Node 20+
// quotes the file instead ("Unexpected token 'x', "…" is not valid JSON"), so each test picks the
// wording of the node the gate runs: the first one on the gate's PATH, which may not be this one.
const NODE_QUOTES_JSON = spawnSync('node', ['-e', 'try { JSON.parse(\'{"a":x\'); } catch (e) { process.stdout.write(String(e.message.includes(\'"{"a":x\'))); }'],
  { env: GIT_ENV, encoding: 'utf8' }).stdout === 'true';
// [Node 20+ wording, Node 18 wording] of one parse error.
const parserSays = (newer, older) => (NODE_QUOTES_JSON ? newer : older);

test('install-deps: invalid JSON names the line, the column and the parser message', () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
  fs.writeFileSync(path.join(T, 'package.json'), '{\n  "name": "fixture",\n  "version": "0.0.0"\n  "scripts": {}\n}\n');
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.notEqual(r.code, 0);
  const reason = parserSays("Expected ',' or '\\}' after property value", 'Unexpected string');
  assert.match(r.out, new RegExp(`FAIL \\[package-manager\\]: package\\.json is not valid JSON at line 4, column 3 \\(${reason}\\) — fix package\\.json at that place\\.`));
  assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
  fs.rmSync(T, { recursive: true, force: true });
});

for (const [label, body, place, reason] of [
  ['text after the closing brace', '{"name": "fixture"}\n\n\nx\n', 'line 4, column 1', parserSays('Unexpected non-whitespace character after JSON', 'Unexpected token x')],
  ['a byte-order mark and CRLF line ends', '\uFEFF{\r\n  "a": 1,\r\n  }\r\n', 'line 3, column 3', parserSays('Expected double-quoted property name', 'Unexpected token \\}')],
  ['a character outside the basic plane', '{"\u00e9\u{1F600}": 1 "b": 2}', 'line 1, column 10', parserSays("Expected ',' or '\\}' after property value", 'Unexpected string')],
  ['bare CR line ends', '{\r"a": 1\r"b": 2}', 'line 3, column 1', parserSays("Expected ',' or '\\}' after property value", 'Unexpected string')],
]) {
  test(`install-deps: invalid JSON with ${label} is placed by line and column`, () => {
    const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
    fs.writeFileSync(path.join(T, 'package.json'), body);
    const r = runGate(INSTALL_DEPS, T, [], env);
    assert.notEqual(r.code, 0);
    assert.match(r.out, new RegExp(`package\\.json is not valid JSON at ${place} \\(${reason}\\) — fix package\\.json at that place\\.`));
    assert.doesNotMatch(r.out, /position|line \d+ column/, 'the parser\'s own offset is not repeated');
    assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('install-deps: invalid JSON with no place (the file ends too early) says the parser message tells what it found', () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
  fs.writeFileSync(path.join(T, 'package.json'), '{"name": ');
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /package\.json is not valid JSON \(Unexpected end of JSON input\) — fix package\.json; the parser message says what it found\./);
  assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: file text that says "at position" is never read as a place', () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
  fs.writeFileSync(path.join(T, 'package.json'), 'x at position 99');
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.notEqual(r.code, 0);
  // Node 20+ quotes the file and gives no place; Node 18 gives the real place, the x at column 1.
  if (NODE_QUOTES_JSON) {
    assert.match(r.out, /package\.json is not valid JSON \(Unexpected token 'x', "x at posit[^\n]*\) — fix package\.json; the parser message says what it found\./);
  } else {
    assert.match(r.out, /package\.json is not valid JSON at line 1, column 1 \(Unexpected token x\) — fix package\.json at that place\./);
  }
  assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
  fs.rmSync(T, { recursive: true, force: true });
});

// Both ends of every range of the gate's UNSAFE list, and each single character.
for (const [label, ch] of [
  ['a NUL', '\u0000'], ['an ESC', '\u001b'], ['a unit separator', '\u001f'], ['a DEL', '\u007f'],
  ['a C1 control', '\u0085'], ['the last C1 control', '\u009f'], ['an Arabic letter mark', '\u061c'],
  ['a zero-width space', '\u200b'], ['a right-to-left mark', '\u200f'], ['a line separator', '\u2028'],
  ['a paragraph separator', '\u2029'],
  ['a left-to-right embedding', '\u202a'], ['a right-to-left override', '\u202e'], ['a word joiner', '\u2060'],
  ['an invisible plus', '\u2064'], ['a left-to-right isolate', '\u2066'], ['a pop directional isolate', '\u2069'],
  ['a zero-width no-break space', '\ufeff'],
]) {
  test(`install-deps: ${label} in packageManager is named, and never reaches the log`, () => {
    const { T, commandLog, env } = packageFixture({ packageManager: `yarn@1${ch}[2K`, lockfile: 'package-lock.json' });
    const r = spawnSync('bash', [INSTALL_DEPS], { cwd: T, env: { ...GIT_ENV, ...env }, encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /FAIL \[package-manager\]: packageManager holds an invisible or control character — remove it, so the value is plain text like pnpm@9\.15\.0\./);
    assert.ok(!(r.stdout + r.stderr).includes(ch), 'the character never reaches the log');
    assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
    fs.rmSync(T, { recursive: true, force: true });
  });
}

// chmod cannot hide a file from root, and Windows has no mode bits.
test('install-deps: a package.json that cannot be read says so, not "not valid JSON"', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
  try {
    fs.chmodSync(path.join(T, 'package.json'), 0o000);
    const r = runGate(INSTALL_DEPS, T, [], env);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /FAIL \[package-manager\]: package\.json could not be read \(EACCES\) — let the CI user read the file\./);
    assert.doesNotMatch(r.out, /not valid JSON/);
    assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('install-deps: a parser message that quotes the file cannot start a new line in the log', () => {
  const { T, commandLog, env } = packageFixture({ lockfile: 'package-lock.json' });
  fs.writeFileSync(path.join(T, 'package.json'), '{"a":x\u001b\r::error::pwned\u2028}');
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.notEqual(r.code, 0);
  // Node quotes about ten characters after the bad token, so each separator must sit inside them.
  for (const quoted of ['{"a":x\n::error::p', '{"a":x\u2028::error::p', '{"a":x\u202e::error::p']) {
    fs.writeFileSync(path.join(T, 'package.json'), quoted);
    const q = runGate(INSTALL_DEPS, T, [], env);
    // One line from FAIL to the fix: the separator became a space.
    assert.match(q.out, NODE_QUOTES_JSON
      ? /FAIL \[package-manager\]: package\.json is not valid JSON \(Unexpected token 'x', "\{"a":x ::error::p[^\n]*\) — fix package\.json/
      : /FAIL \[package-manager\]: package\.json is not valid JSON at line 1, column 6 \(Unexpected token x\) — fix package\.json/);
    assert.ok(!q.out.includes('\u2028') && !q.out.includes('\u202e'), 'no separator or direction mark reaches the log');
  }
  assert.match(r.out, NODE_QUOTES_JSON
    ? /package\.json is not valid JSON \(Unexpected token[^\n]*\) — fix package\.json; the parser message says what it found\./
    : /package\.json is not valid JSON at line 1, column 6 \(Unexpected token x\) — fix package\.json at that place\./);
  assert.ok(!['\r', '\u001b', '\u2028'].some((c) => r.out.includes(c)), `no control character reaches the log\n${JSON.stringify(r.out)}`);
  assert.ok(!/\n::error::/.test(r.out), 'no workflow command at the start of a line');
  assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
  fs.rmSync(T, { recursive: true, force: true });
});

for (const [label, value] of [['a carriage return', 'pnpm@9.15.0\r'], ['a line feed', 'pnpm@9.15.0\nx']]) {
  test(`install-deps: ${label} in packageManager is named as a line break`, () => {
    const { T, commandLog, env } = packageFixture({ packageManager: value, lockfile: 'pnpm-lock.yaml' });
    const r = runGate(INSTALL_DEPS, T, [], env);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /FAIL \[package-manager\]: packageManager holds a line break — remove it, so the value is one line like pnpm@9\.15\.0\./);
    assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('build-test-lint gate: the worker cap survives a byte-order mark on package.json', () => {
  const T = scaffoldRepo();
  const bin = path.join(T, 'bin');
  const commandLog = path.join(T, 'commands.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'npm'), '#!/usr/bin/env bash\nprintf \'%s\\n\' "npm $*" >> "$YAD_COMMAND_LOG"\n');
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  commit(T, 'chore: bom manifest', {
    'package.json': '\uFEFF' + npmStub('true', 'true', 'jest'),
    'package-lock.json': 'lock',
  });
  const r = runGate(BTL, T, [], { PATH: `${bin}:${GIT_ENV.PATH}`, YAD_COMMAND_LOG: commandLog, YAD_TEST_MAX_WORKERS: '2' });
  assert.equal(r.code, 0, r.out);
  assert.match(fs.readFileSync(commandLog, 'utf8'), /npm run --silent test -- --maxWorkers=2/);
  fs.rmSync(T, { recursive: true, force: true });
});

// A yarn/bun declaration with a committed npm lockfile was green under the old npm-only gate;
// upgrading must not turn every PR red, so it stays on npm with a warning.
test('install-deps: an unsupported packageManager with an npm lockfile stays on npm, with a warning', () => {
  const { T, commandLog, env } = packageFixture({ packageManager: 'yarn@1.22.22', lockfile: 'package-lock.json' });
  // spawnSync rather than runGate: the warning goes to stderr, which runGate only surfaces on failure.
  const r = spawnSync('bash', [INSTALL_DEPS], { cwd: T, env: { ...GIT_ENV, ...env }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /WARN \[package-manager\]: packageManager 'yarn@1\.22\.22' is not supported/);
  assert.equal(fs.readFileSync(commandLog, 'utf8'), 'npm ci\n');
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: an unsupported packageManager without an npm lockfile fails closed', () => {
  const { T, commandLog, env } = packageFixture({ packageManager: 'bun@1.1.0', lockfile: 'bun.lockb' });
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /unsupported packageManager 'bun@1\.1\.0'/);
  assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
  fs.rmSync(T, { recursive: true, force: true });
});

test('install-deps: packageManager text is data, never executable shell', () => {
  const { T, commandLog, env } = packageFixture({
    packageManager: 'pnpm@9.15.0; touch owned',
    lockfile: 'pnpm-lock.yaml',
  });
  const r = runGate(INSTALL_DEPS, T, [], env);
  assert.notEqual(r.code, 0, 'an invalid package-manager spec must fail closed');
  assert.match(r.out, /must name an exact semantic version/);
  assert.ok(!fs.existsSync(path.join(T, 'owned')), 'packageManager content was not evaluated');
  assert.ok(!fs.existsSync(commandLog), 'no package-manager command ran');
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- risk-route.sh ----------
const body = (T, text) => {
  const p = path.join(T, 'pr-body.md');
  fs.writeFileSync(p, text);
  return p;
};

test('risk-route: low risk, no contract -> one approver, no risk step', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-risk-'));
  const p = body(T, [
    '## Impact & Risk',
    '- Risk level: low',
    '- Contract surface touched: no',
    '- Domains touched: none',
  ].join('\n'));
  const r = runGate(RISK_ROUTE, T, [p]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /ROUTE: 1 approver = base 1 \(no risk step\)/);
  assert.doesNotMatch(r.out, /owner|domain-owner|reviewer approval/, 'no role is named anywhere (E62)');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-route: high risk adds one to the count and lists the touched domains to ask', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-risk-'));
  const p = body(T, [
    '- Risk level: **High**',
    '- Contract surface touched: no',
    '- Domains touched: auth, payments',
  ].join('\n'));
  const r = runGate(RISK_ROUTE, T, [p]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /ROUTE: 2 approvers = base 1 \+ high risk 1 \(risk: high\)/);
  assert.match(r.out, /Branch protection \(when configured\) holds the merge, not this count/);
  assert.match(r.out, /not capped here — `yad open-pr` shows the count capped by the active people/, 'E72: the script cannot cap, and says so');
  assert.match(r.out, /\n {2}- auth\n {2}- payments/);
  assert.doesNotMatch(r.out, /domain-owner/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-route: a contract surface adds two even at low risk, and high + contract is the larger, never the sum', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-risk-'));
  const p = body(T, [
    '- Risk level: low',
    '- Contract surface touched: yes <!-- requires re-lock -->',
    '- Domains touched: <list each domain>',
  ].join('\n'));
  const r = runGate(RISK_ROUTE, T, [p]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /ROUTE: 3 approvers = base 1 \+ contract risk 2 \(contract surface touched\)/);
  assert.match(r.out, /Domains line not filled in/);
  const both = body(T, ['- Risk level: high', '- Contract surface touched: yes', '- Domains touched: backend'].join('\n'));
  const b = runGate(RISK_ROUTE, T, [both]);
  assert.match(b.out, /ROUTE: 3 approvers = base 1 \+ contract risk 2 \(risk: high, contract surface touched\)/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-route: half-filled body still routes (advisory, never aborts)', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-risk-'));
  const p = body(T, '## Summary\nno risk block at all\n');
  const r = runGate(RISK_ROUTE, T, [p]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Risk level: unspecified/);
  assert.match(r.out, /ROUTE: 1 approver = base 1/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- product-route.sh (the Shape analogue; hub-route.sh before E123) ----------
const PRODUCT_ROUTE = path.join(ROOT, 'skills/yad-product-bridge/templates/checks/product-route.sh');

test('product-route: prints the gate count from the risk tags — no roles, and stories no longer route by name (E62)', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-productroute-'));
  const run = (lines) => runGate(PRODUCT_ROUTE, T, [body(T, lines.join('\n'))]);
  let r = run(['- Artifact: `stories/`', '- **Risk tags:** none', '- **Domains / repos touched:** backend, mobile']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /ROUTE: 1 approver = base 1 \(no risk step\)/, 'the stories review is an ordinary count gate');
  r = run(['- **Risk tags:** oauth, contracts', '- **Domains / repos touched:** backend']);
  assert.match(r.out, /ROUTE: 1 approver = base 1 \(no risk step\)/, 'whole tags only, as the gate reads them — `oauth` is not `auth`');
  r = run(['- **Risk tags:** auth, payments', '- **Domains / repos touched:** backend']);
  assert.match(r.out, /ROUTE: 2 approvers = base 1 \+ high risk 1 \(risk tag: auth, risk tag: payments\)/, 'two high tags are one step');
  r = run(['- **Risk tags:** contract, auth', '- **Domains / repos touched:** backend, mobile']);
  assert.match(r.out, /ROUTE: 3 approvers = base 1 \+ contract risk 2/);
  // E72: the gate reports this sum capped; the script cannot count people, so it says where to look.
  assert.match(r.out, /Only the base holds the gate: 1 approval/);
  assert.match(r.out, /The risk step is advisory; `yad gate status` prints it capped by the active people/);
  assert.match(r.out, /\n {2}- backend\n {2}- mobile/);
  assert.doesNotMatch(r.out, /owner|domain_owner|repos\.json/, 'no role and no stored owner is named');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-route: missing body file exits 2 (usage error)', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-risk-'));
  const r = runGate(RISK_ROUTE, T, [path.join(T, 'nope.md')]);
  assert.equal(r.code, 2);
  assert.match(r.out, /file not found/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- commit-message.sh ----------
const COMMIT_MSG = path.join(CHECKS, 'commit-message.sh');

// `hub` is the old spelling of the `product` profile, accepted alongside it. Here the normalisation
// only affects the PASS message, but an unknown value would abort the gate outright — so both
// spellings have to be accepted, and this is the only place with a git repo to prove it in.
for (const profile of ['hub', 'product']) {
  test(`commit-message gate: --profile ${profile} is accepted`, () => {
    const T = scaffoldRepo();
    commit(T, 'chore(gate): sync the ledger', { 'a.js': 'x' });
    const r = runGate(COMMIT_MSG, T, ['--profile', profile, 'main']);
    assert.equal(r.code, 0, r.out);
    assert.doesNotMatch(r.out, /unknown --profile/, r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('commit-message gate: conventional subject + ordered trailers passes', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: add the order endpoint\n\nTask: EP-demo-S01-T01\nCo-Authored-By: Claude <noreply@anthropic.com>', { 'a.js': 'x' });
  const r = runGate(COMMIT_MSG, T, ['--profile', 'code', 'main']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS \[commit-message\]/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('commit-message gate: scoped + breaking-change subjects pass (CONTRIBUTING allows them)', () => {
  const T = scaffoldRepo();
  commit(T, 'feat(api): add thing', { 'a.js': 'x' });
  commit(T, 'feat(yad-run)!: change the dial schema', { 'b.js': 'x' });
  commit(T, 'fix!: drop the legacy path', { 'c.js': 'x' });
  const r = runGate(COMMIT_MSG, T, ['main']);
  assert.equal(r.code, 0, r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('commit-message gate: a body line starting with a trailer key does not trip the order check', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: add thing\n\nContract-Change: discussed below, none here\n\nTask: EP-demo-S01-T01', { 'a.js': 'x' });
  const r = runGate(COMMIT_MSG, T, ['main']);
  assert.equal(r.code, 0, r.out); // only the real trailer block (Task:) is parsed, not the prose line
  fs.rmSync(T, { recursive: true, force: true });
});

test('commit-message gate: unknown type fails', () => {
  const T = scaffoldRepo();
  commit(T, 'wip: half a thing', { 'a.js': 'x' });
  const r = runGate(COMMIT_MSG, T, ['main']);
  assert.equal(r.code, 1);
  assert.match(r.out, /is not '<type>/);
  // What to change: reword it, with the real base, then force-push (#386).
  assert.match(r.out, /-> Reword each commit listed above: `git commit --amend` for the last one, or `git rebase -i main` \(mark it 'reword'\) for an older one; then force-push the branch \(`git push --force-with-lease`\)\./);
  fs.rmSync(T, { recursive: true, force: true });
});

test('commit-message gate: trailing period on the subject fails', () => {
  const T = scaffoldRepo();
  commit(T, 'fix: handle null user.', { 'a.js': 'x' });
  const r = runGate(COMMIT_MSG, T, ['main']);
  assert.equal(r.code, 1);
  assert.match(r.out, /must not end with a period/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('commit-message gate: trailers out of order fail', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: add thing\n\nContract-Change: yes\nTask: EP-demo-S01-T01', { 'a.js': 'x' });
  const r = runGate(COMMIT_MSG, T, ['main']);
  assert.equal(r.code, 1);
  assert.match(r.out, /trailers out of order/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('commit-message gate: unresolvable base fails closed', () => {
  const T = scaffoldRepo();
  const r = runGate(COMMIT_MSG, T, ['origin/nope']);
  assert.equal(r.code, 1);
  assert.match(r.out, /base ref .* not found/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- pr-title.sh ----------
const PR_TITLE = path.join(ROOT, 'skills/yad-pr-template/templates/checks/pr-title.sh');

test('pr-title gate: conventional code title passes; trailing period fails', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prt-'));
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'code', 'feat: add the order endpoint']).code, 0);
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'code', 'feat(api)!: drop legacy']).code, 0); // scope + breaking
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'code', 'feat: add it.']).code, 1);
  assert.equal(runGate(PR_TITLE, T, ['Add it']).code, 1); // no type, default profile
  fs.rmSync(T, { recursive: true, force: true });
});

test('pr-title gate: a Product review title passes; a code title fails under product', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prt-'));
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', 'review: architecture.md (EP-demo)']).code, 0);
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', 'feat: nope']).code, 1);
  fs.rmSync(T, { recursive: true, force: true });
});

test('#451 pr-title gate: on GitLab the draft marker is not part of the title; on GitHub it still is', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prt-'));
  try {
    const gl = { GITLAB_CI: 'true' };
    for (const title of ['Draft: feat: add x', '[Draft] feat: add x', '(draft) fix: y', 'DRAFT:feat: z', 'Draft: [Draft] feat: z']) {
      const r = runGate(PR_TITLE, T, ['--profile', 'code', title], gl);
      assert.equal(r.code, 0, `${title}: ${r.out}`);
      assert.match(r.out, /note \[pr-title\]: the GitLab draft marker '.+' is not part of the title that is checked\./);
      assert.match(r.out, /PASS \[pr-title\]: '(feat: add x|fix: y|feat: z)' \(profile: code, tooling\/code, GitLab draft marker ignored\)/);
    }
    const review = runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'review/EP-x/epic', 'Draft: review: epic (EP-x)'], gl);
    assert.equal(review.code, 0, review.out);
    assert.match(review.out, /artifact-review, GitLab draft marker ignored/);
    // The rest of the title is judged as always.
    assert.equal(runGate(PR_TITLE, T, ['--profile', 'code', 'Draft: add x'], gl).code, 1);
    const only = runGate(PR_TITLE, T, ['--profile', 'code', 'Draft:'], gl);
    assert.equal(only.code, 1);
    assert.match(only.out, /the title is only the GitLab draft marker 'Draft:' — write the title after it/);
    // Only GitLab's exact forms are a draft marker.
    for (const title of ['Drafts: feat: x', 'Draft feat: x', 'feat: Draft: x.']) assert.equal(runGate(PR_TITLE, T, ['--profile', 'code', title], gl).code, 1, title);
    // Outside GitLab CI a draft title is a title: on GitHub it would be the squash subject.
    const gh = runGate(PR_TITLE, T, ['--profile', 'code', 'Draft: feat: add x'], { GITLAB_CI: '' });
    assert.equal(gh.code, 1);
    assert.doesNotMatch(gh.out, /draft marker/);
    // Only GitLab's own value counts.
    assert.equal(runGate(PR_TITLE, T, ['--profile', 'code', 'Draft: feat: add x'], { GITLAB_CI: '1' }).code, 1);
    // A byte that is not valid UTF-8 after the mark never stops the script without a verdict.
    const odd = spawnSync('bash', ['-c', `bash "$0" --profile code "$(printf 'Draft: feat: add \\377')"`, PR_TITLE], { cwd: T, env: { ...GIT_ENV, ...gl, LC_ALL: 'en_US.UTF-8' }, encoding: 'latin1' });
    assert.match(odd.stdout, /^PASS \[pr-title\]/m, odd.stdout + odd.stderr);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('pr-title gate: product splits by --head — review/EP-* wants the review shape, any other branch wants a code subject', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prt-'));
  // review/EP-* head => artifact-review title required
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'review/EP-demo', 'review: architecture.md (EP-demo)']).code, 0);
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'review/EP-demo', 'chore: nope']).code, 1);
  // any other head => a Product tooling PR, follows the code (Conventional-Commits) convention
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/wire-gates', 'chore: rewire the Product gates']).code, 0);
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/wire-gates', 'review: nope (EP-x)']).code, 1);
  // no --head stays strict (artifact-review), so existing single-arg callers are unaffected
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', 'chore: nope']).code, 1);
  fs.rmSync(T, { recursive: true, force: true });
});

test('pr-title gate: product rejects an artifact change (epics/**) on a non-review head — the bypass guard', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prt-'));
  const artifact = path.join(T, 'changed-artifact.txt');
  fs.writeFileSync(artifact, 'epics/EP-demo/epic.md\nREADME.md\n');
  const tooling = path.join(T, 'changed-tooling.txt');
  fs.writeFileSync(tooling, 'skills/yad-checks/x.sh\ncli/y.mjs\n');
  // non-review head touching epics/** => FAIL even with an otherwise-valid code title
  const r = runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/sneak', '--changed', artifact, 'chore: sneak in an artifact']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Shape artifacts/);
  // It says how to fix it (#385): the branch to move the change to, the command, or drop it.
  assert.match(r.out, / — move those changes to a review\/<epic>\/<artifact> branch, like review\/EP-<slug>\/architecture \(review\/EP-foundation\/foundation for foundation\/\), and run yad open-pr from it, which pushes the branch and opens the review PR; or drop them from this PR\.$/m);
  // non-review head touching only tooling paths => still a tooling PR, code title passes
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/sneak', '--changed', tooling, 'chore: rewire the Product gates']).code, 0);
  // the legitimate path: a review/EP-* head carries the artifact change and wants the review title
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'review/EP-demo', '--changed', artifact, 'review: epic.md (EP-demo)']).code, 0);
  // E47: step owner files alone are not an artifact change; beside a real artifact they change nothing.
  const owners = path.join(T, 'changed-owners.txt');
  fs.writeFileSync(owners, 'epics/EP-demo/.sdlc/owners/architecture.json\nfoundation/.sdlc/owners/foundation.json\n');
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/assign', '--changed', owners, 'chore: assign architecture']).code, 0);
  fs.writeFileSync(owners, 'epics/EP-demo/.sdlc/owners/architecture.json\nepics/EP-demo/epic.md\n');
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/assign', '--changed', owners, 'chore: assign architecture']).code, 1);
  fs.writeFileSync(owners, 'epics/EP-demo/.sdlc/owners/sub/x.json\n');
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/assign', '--changed', owners, 'chore: assign architecture']).code, 1, 'only a file directly in owners/');
  // A long list: the guard must read all of it (pipefail), and still fail.
  fs.writeFileSync(owners, `${Array.from({ length: 20000 }, (_, i) => `epics/EP-demo/notes/${i}.md`).join('\n')}\n`);
  assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/assign', '--changed', owners, 'chore: assign architecture']).code, 1);
  // #512: an epic's issue-links file (`yad issues link`) and the Foundation's roadmap-items file (`yad foundation
  // publish`) are records like an owner file, so they may come from any branch too — each only where yad writes
  // it, by exact name and case, and never beside a real artifact.
  for (const [list, code] of [
    ['epics/EP-demo/.sdlc/issue-links.json', 0],
    ['epics/EP-demo/.sdlc/issue-links.json\nepics/EP-other/.sdlc/issue-links.json\nepics/EP-demo/.sdlc/owners/architecture.json', 0],
    ['epics/EP-demo/.sdlc/issue-links.json\nepics/EP-demo/epic.md', 1],
    ['foundation/.sdlc/issue-links.json', 1],
    ['epics/EP-demo/.sdlc/sub/issue-links.json', 1],
    ['epics/EP-demo/.sdlc/issue-links.json.bak', 1],
    ['epics/EP-demo/issue-links.json', 1],
    ['epics/EP-demo/.sdlc/issue-linksXjson', 1],
    ['"epics/EP-demo/.sdlc/issue-links.json"', 1],
    ['epics/ep-demo/.sdlc/issue-links.json', 1],
    ['epics/EP-demo/.sdlc/Issue-Links.json', 1],
    ['foundation/.sdlc/roadmap-items.json', 0],
    ['foundation/.sdlc/roadmap-items.json\nepics/EP-demo/.sdlc/issue-links.json\nfoundation/.sdlc/owners/foundation.json', 0],
    ['foundation/.sdlc/roadmap-items.json\nfoundation/roadmap.md', 1],
    ['epics/EP-demo/.sdlc/roadmap-items.json', 1],
    ['foundation/.sdlc/sub/roadmap-items.json', 1],
    ['foundation/roadmap-items.json', 1],
  ]) {
    fs.writeFileSync(owners, `${list}\n`);
    assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/link', '--changed', owners, 'chore(ep-demo): link issues']).code, code, list);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- pr-template.sh ----------
const PR_TEMPLATE = path.join(ROOT, 'skills/yad-pr-template/templates/checks/pr-template.sh');
const CODE_TPL = path.join(ROOT, 'skills/yad-pr-template/templates/github/pull_request_template.md');
const PRODUCT_TPL = path.join(ROOT, 'skills/yad-pr-template/templates/product/github/pull_request_template.md');

// #758: paying hotfix reconcile debt needs no review branch. A plain PR may change an epic's
// reconcile-debt.json only to mark open entries paid, with their evidence, and nothing else under epics/.
test('pr-title and pr-template gates: a plain Product PR may pay reconcile debt, and only pay it (#758)', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-debt-'));
  try {
    const g = (...a) => execFileSync('git', a, { cwd: T, env: { ...process.env, ...GIT_ENV }, stdio: 'pipe' }).toString();
    g('init', '-q', '-b', 'main');
    g('config', 'user.name', 't'); g('config', 'user.email', 't@example.com'); g('config', 'commit.gpgsign', 'false');
    const F = 'epics/EP-fix/.sdlc/reconcile-debt.json';
    const open = { thread: 'EP-shop', epicId: 'EP-fix', openedDate: '2026-12-01', reason: 'outage', requires: ['artifacts-updated', 'regression-test'], status: 'open', paidDate: null, paidBy: null, evidence: { artifacts: [], regressionTest: '' } };
    const done = { ...open, thread: 'EP-old', status: 'paid', paidDate: '2026-11-01', paidBy: 'bob', evidence: { artifacts: ['epics/EP-old/stories/EP-old-S01.md'], regressionTest: 'test/a.test.js' } };
    const paid = { ...open, status: 'paid', paidDate: '2026-12-09', paidBy: 'alice', evidence: { artifacts: ['epics/EP-fix/stories/EP-fix-S01.md'], regressionTest: 'test/checkout.test.js' } };
    const write = (rel, v) => { fs.mkdirSync(path.dirname(path.join(T, rel)), { recursive: true }); fs.writeFileSync(path.join(T, rel), typeof v === 'string' ? v : `${JSON.stringify(v, null, 2)}\n`); };
    write(F, [done, open]);
    write('epics/EP-fix/epic.md', '# EP-fix\n');
    write('epics/EP-fix/stories/EP-fix-S01.md', '# S01\n');
    write('epics/EP-old/stories/EP-old-S01.md', '# S01\n');
    g('add', '-A'); g('commit', '-q', '-m', 'base');
    g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const base = g('rev-parse', 'HEAD').trim();
    const list = path.join(T, '..', `${path.basename(T)}-changed.txt`);
    // One PR: reset to the base, apply the change, commit, and run both gates with the changed list.
    const pr = (change, env = { BASE_REF: 'main' }) => {
      g('reset', '-q', '--hard', base);
      change();
      g('add', '-A'); g('commit', '-q', '--allow-empty', '-m', 'pr');
      fs.writeFileSync(list, g('-c', 'core.quotePath=false', 'diff', '--no-renames', '--name-only', 'origin/main...HEAD'));
      const t = runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/pay-debt', '--changed', list, 'chore(ep-fix): pay the reconcile debt'], env);
      const b = runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/pay-debt', '--changed', list, CODE_TPL], env);
      return { t, b };
    };
    const passes = (r, why) => { assert.equal(r.t.code, 0, `${why}: ${r.t.out}`); assert.equal(r.b.code, 0, `${why}: ${r.b.out}`); };
    const refused = (r, re, why) => {
      for (const x of [r.t, r.b]) { assert.equal(x.code, 1, `${why}: ${x.out}`); assert.match(x.out, re, why); }
    };

    passes(pr(() => write(F, [done, paid])), 'an open entry paid with its evidence');
    passes(pr(() => write(F, [done, paid]), { CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main' }), 'GitLab names the base');
    passes(pr(() => { write(F, [done, paid]); write('epics/EP-fix/.sdlc/issue-links.json', '{}\n'); }), 'beside an exempt record');

    const debtRule = /reconcile-debt\.json may change on a plain PR only to pay debt/;
    refused(pr(() => write(F, [done, paid, open])), debtRule, 'an entry added');
    refused(pr(() => write(F, [done, paid, open])), /added or removed/, 'an entry added: named');
    refused(pr(() => write(F, [paid])), /added or removed/, 'an entry removed');
    refused(pr(() => write(F, [{ ...done, status: 'open', paidDate: null, paidBy: null }, open])), /only an open entry can change, and only to paid/, 'a paid entry reopened');
    refused(pr(() => write(F, [done, { ...paid, evidence: { artifacts: [], regressionTest: 'test/x.js' } }])), /evidence\.artifacts/, 'no artifact named');
    refused(pr(() => write(F, [done, { ...paid, evidence: { artifacts: ['a.md'], regressionTest: ' ' } }])), /evidence\.regressionTest/, 'no regression test named');
    refused(pr(() => write(F, [done, { ...paid, paidBy: '' }])), /paidBy/, 'no payer');
    refused(pr(() => write(F, [done, { ...paid, reason: 'something else' }])), /"reason" changed/, 'another field changed');
    refused(pr(() => write(F, `${JSON.stringify([done, open])}\n`)), /not written as yad writes it/, 'a reformat only');
    const { status, ...rest } = open;
    refused(pr(() => write(F, [done, { status, ...rest }])), /entry 2: only an open entry can change, and only to paid/, 'keys moved only, nothing paid');
    refused(pr(() => write(F, 'not json')), /cannot be read as a list/, 'a copy that does not parse');
    refused(pr(() => fs.rmSync(path.join(T, F))), /no copy of .* in this PR/, 'the file removed');
    refused(pr(() => write('epics/EP-new/.sdlc/reconcile-debt.json', [paid])), /no copy of .* on origin\/main/, 'a new file has no base copy');
    refused(pr(() => write(F, [done, paid]), {}), /no base branch/, 'no base branch name');
    // Review of #758: text the debt gate reads (it greps `"status": "open"`) must not hide an open entry.
    const second = { ...open, thread: 'EP-two' };
    write(F, [done, open, second]); g('add', '-A'); g('commit', '-q', '-m', 'two open'); g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const base2 = g('rev-parse', 'HEAD').trim();
    const pr2 = (change) => { g('reset', '-q', '--hard', base2); change(); g('add', '-A'); g('commit', '-q', '--allow-empty', '-m', 'pr'); fs.writeFileSync(list, g('-c', 'core.quotePath=false', 'diff', '--no-renames', '--name-only', 'origin/main...HEAD')); return { t: runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/pay-debt', '--changed', list, 'chore: pay'], { BASE_REF: 'main' }), b: runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/pay-debt', '--changed', list, CODE_TPL], { BASE_REF: 'main' }) }; };
    const canonical = `${JSON.stringify([done, paid, second], null, 2)}\n`;
    passes(pr2(() => write(F, canonical)), 'one of two paid, written as yad writes it');
    refused(pr2(() => write(F, canonical.replace(/("thread": "EP-two"[\s\S]*?"status": )"open"/, '$1"\\u006fpen"'))), /not written as yad writes it/, 'an escaped "open" on the unpaid entry');
    refused(pr2(() => write(F, canonical.replace(/("thread": "EP-two"[\s\S]*?"status":) "open"/, '$1\n"open"'))), /not written as yad writes it/, 'a split "status" line');
    refused(pr2(() => write(F, JSON.stringify([done, paid, second]))), /not written as yad writes it/, 'compact JSON');
    // Byte for byte as yad writes it: a byte that is not UTF-8 reads back as U+FFFD, which is not the same bytes.
    refused(pr2(() => { const [a, b] = canonical.split('"alice"'); fs.writeFileSync(path.join(T, F), Buffer.concat([Buffer.from(`${a}"al`), Buffer.from([0xff]), Buffer.from(`ice"${b}`)])); }), /not written as yad writes it/, 'a byte that is not UTF-8');
    // A key the base entry does not own: `__proto__` reads as {} on any object, so ownership is compared too.
    refused(pr2(() => write(F, canonical.replace('"thread": "EP-shop"', '"__proto__": {},\n    "thread": "EP-shop"'))), /"__proto__" changed/, 'a __proto__ key added to the paid entry');
    // A link's blob is its target's name: never a payment.
    refused(pr2(() => { fs.rmSync(path.join(T, F)); fs.symlinkSync(JSON.stringify([done, paid, second]), path.join(T, F)); }), /is not a plain file on HEAD \(git mode 120000\)/, 'a link in place of the file');
    // Evidence must name a file under epics/ or foundation/ that is in the tree.
    const withArt = (a) => `${JSON.stringify([done, { ...paid, evidence: { artifacts: [a], regressionTest: 't.js' } }, second], null, 2)}\n`;
    refused(pr2(() => write(F, withArt('epics/EP-fix/stories/nope.md'))), /names epics\/EP-fix\/stories\/nope\.md, which is not a file in this PR's tree/, 'evidence not in the tree');
    refused(pr2(() => write(F, withArt('README.md'))), /not a path under epics\/ or foundation\//, 'evidence outside epics/');
    refused(pr2(() => write(F, withArt('epics/../README.md'))), /not a path under epics\/ or foundation\//, 'evidence with ..');
    refused(pr2(() => write(F, withArt('epics/EP-fix'))), /which is not a file in this PR's tree/, 'evidence is a folder');
    // A key from the file is printed quoted, with control characters replaced: no workflow command in the log.
    const sneaky = { ...second, 'x\n::error::boom': 1 };
    write(F, `${JSON.stringify([done, open, sneaky], null, 2)}\n`); g('add', '-A'); g('commit', '-q', '-m', 'odd key'); g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    g('reset', '-q', '--hard', 'HEAD');
    write(F, `${JSON.stringify([done, paid, { ...sneaky, 'x\n::error::boom': 2 }], null, 2)}\n`); g('add', '-A'); g('commit', '-q', '-m', 'pr');
    fs.writeFileSync(list, g('-c', 'core.quotePath=false', 'diff', '--no-renames', '--name-only', 'origin/main...HEAD'));
    const odd = runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/pay-debt', '--changed', list, 'chore: pay'], { BASE_REF: 'main' });
    assert.equal(odd.code, 1, odd.out);
    assert.match(odd.out, /entry 3: "x\\n::error::boom" changed/, 'the key is quoted: its line break stays the two characters \\n');
    assert.doesNotMatch(odd.out, /^::error::/m);
    // Paths the rule never matches keep the old refusal: another case, or a quoted path.
    for (const other of ['epics/EP-Fix/.sdlc/reconcile-debt.json', '"epics/EP-fix/.sdlc/reconcile-debt.json"']) {
      fs.writeFileSync(list, `${other}\n`);
      const r = runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/pay-debt', '--changed', list, 'chore: pay'], { BASE_REF: 'main' });
      assert.equal(r.code, 1, other);
      assert.match(r.out, /changes Shape artifacts/, other);
    }
    g('reset', '-q', '--hard', base);
    // Beside a real artifact, the old refusal stands, word for word.
    refused(pr(() => { write(F, [done, paid]); write('epics/EP-fix/epic.md', '# changed\n'); }), /changes Shape artifacts \(epics\/\*\* or foundation\/\*\*\) but is not a review\/EP-\* branch/, 'with an artifact');
    // No node on the PATH: refused as today. A PATH with git and bash only.
    const bin = path.join(T, '..', `${path.basename(T)}-bin`);
    fs.mkdirSync(bin, { recursive: true });
    for (const tool of ['git', 'bash', 'grep', 'cat', 'mktemp', 'rm', 'sed', 'tr', 'head', 'wc', 'printf']) {
      const at = execFileSync('bash', ['-c', `command -v ${tool} || true`]).toString().trim();
      if (at.startsWith('/') && !fs.existsSync(path.join(bin, tool))) fs.symlinkSync(at, path.join(bin, tool));
    }
    refused(pr(() => write(F, [done, paid]), { BASE_REF: 'main', PATH: bin }), /node is not on this runner/, 'no node');
    // A review/EP-* PR is judged as before.
    fs.writeFileSync(list, `${F}\n`);
    assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'review/EP-fix/stories', '--changed', list, 'review: stories/ (EP-fix)'], { BASE_REF: 'main' }).code, 0);
    fs.rmSync(list, { force: true }); fs.rmSync(bin, { recursive: true, force: true });
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('pr-template gate: the real code template passes; a stripped body fails', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'code', CODE_TPL]).code, 0);
  const stripped = body(T, 'just some freeform text');
  const r = runGate(PR_TEMPLATE, T, ['--profile', 'code', stripped]);
  assert.equal(r.code, 1);
  assert.match(r.out, /does not use the template/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('pr-template gate: a Dependabot PR passes without the template; the author comes from the PR event, login and type both', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  try {
    const free = body(T, 'Bumps [eslint](https://github.com/eslint/eslint) from 10.0.0 to 10.1.0.');
    let n = 0;
    const file = (text) => { const f = path.join(T, `event-${n++}.json`); fs.writeFileSync(f, text); return f; };
    const event = (user) => file(JSON.stringify({ pull_request: { user } }));
    const run = (env, args = ['--profile', 'code', free]) => runGate(PR_TEMPLATE, T, args, env);

    const bot = event({ login: 'dependabot[bot]', type: 'Bot' });
    const ok = run({ GITHUB_EVENT_PATH: bot });
    assert.equal(ok.code, 0, ok.out);
    assert.match(ok.out, /PASS \[pr-template\]: a Dependabot PR/);
    // The Product profile too, on a non-review head.
    assert.equal(run({ GITHUB_EVENT_PATH: bot }, ['--profile', 'product', '--head', 'dependabot/npm/x', free]).code, 0);

    // A Dependabot PR that changes a Shape artifact is never exempt: the bypass guard still holds.
    const artifact = path.join(T, 'changed.txt');
    fs.writeFileSync(artifact, 'epics/EP-demo/architecture.md\n');
    const guarded = run({ GITHUB_EVENT_PATH: bot }, ['--profile', 'product', '--head', 'dependabot/npm/x', '--changed', artifact, free]);
    assert.equal(guarded.code, 1, guarded.out);
    assert.match(guarded.out, /Shape artifacts/);

    // Not Dependabot: the login alone, a person, another bot, a broken or missing event file, or none.
    for (const [why, env] of [
      ['type User', { GITHUB_EVENT_PATH: event({ login: 'dependabot[bot]', type: 'User' }) }],
      ['a person', { GITHUB_EVENT_PATH: event({ login: 'alice', type: 'User' }) }],
      ['another bot', { GITHUB_EVENT_PATH: event({ login: 'renovate[bot]', type: 'Bot' }) }],
      ['not JSON', { GITHUB_EVENT_PATH: file('not json') }],
      ['no pull_request', { GITHUB_EVENT_PATH: file('{}') }],
      ['a null user', { GITHUB_EVENT_PATH: file(JSON.stringify({ pull_request: { user: null } })) }],
      ['a folder', { GITHUB_EVENT_PATH: T }],
      ['a missing file', { GITHUB_EVENT_PATH: path.join(T, 'nope.json') }],
      ['no event', {}],
    ]) {
      const r = run(env);
      assert.equal(r.code, 1, `${why}: ${r.out}`);
      assert.match(r.out, /does not use the template/, why);
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('pr-template gate: a prepended companion trailer block does not break the check', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  const tpl = fs.readFileSync(CODE_TPL, 'utf8');
  // The companion prepends a trailer whose prose mentions "Risk level: high" and adds a noblock note —
  // neither must hide a section nor be mistaken for the template's real Risk level.
  const withTrailer = body(T,
    '<!-- yad:trailer -->\nThis change is big. Risk level: high. Read time: 2 min.\n<!-- /yad:trailer -->\n\n'
    + tpl + '\n<!-- yad:noblock -->\n');
  const r = runGate(PR_TEMPLATE, T, ['--profile', 'code', withTrailer]);
  assert.equal(r.code, 0, r.out);   // template's real "Risk level: low" wins; sections still found
  fs.rmSync(T, { recursive: true, force: true });
});

test('pr-template gate: the real Product template passes under --profile product', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', PRODUCT_TPL]).code, 0);
  // a missing file is a hard fail
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', path.join(T, 'nope.md')]).code, 1);
  fs.rmSync(T, { recursive: true, force: true });
});

test('pr-template gate: product splits by --head — review/EP-* wants the artifact template, any other branch wants the code template', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  // review/EP-* head => artifact-review template required
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'review/EP-demo', PRODUCT_TPL]).code, 0);
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'review/EP-demo', CODE_TPL]).code, 1);
  // any other head => a Product tooling PR, uses the code task template
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/wire-gates', CODE_TPL]).code, 0);
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/wire-gates', PRODUCT_TPL]).code, 1);
  // no --head stays strict (artifact-review template)
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', PRODUCT_TPL]).code, 0);
  fs.rmSync(T, { recursive: true, force: true });
});

test('pr-template gate: product rejects an artifact change (epics/**) on a non-review head — the bypass guard', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  const artifact = path.join(T, 'changed-artifact.txt');
  fs.writeFileSync(artifact, 'epics/EP-demo/architecture.md\n');
  const tooling = path.join(T, 'changed-tooling.txt');
  fs.writeFileSync(tooling, 'skills/yad-checks/x.sh\n');
  // non-review head touching epics/** => FAIL even with an otherwise-valid code template body
  const r = runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/sneak', '--changed', artifact, CODE_TPL]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Shape artifacts/);
  // The same fix as pr-title (#385).
  assert.match(r.out, /FAIL \[pr-template\]: .* — move those changes to a review\/<epic>\/<artifact> branch, like review\/EP-<slug>\/architecture .* run yad open-pr from it, .*; or drop them from this PR\.$/m);
  // non-review head touching only tooling paths => code task template passes
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/sneak', '--changed', tooling, CODE_TPL]).code, 0);
  // the legitimate path: a review/EP-* head still requires the artifact-review template
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'review/EP-demo', '--changed', artifact, PRODUCT_TPL]).code, 0);
  // E47: step owner files alone are not an artifact change; beside a real artifact they change nothing.
  const owners = path.join(T, 'changed-owners.txt');
  fs.writeFileSync(owners, 'epics/EP-demo/.sdlc/owners/architecture.json\nfoundation/.sdlc/owners/foundation.json\n');
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/assign', '--changed', owners, CODE_TPL]).code, 0);
  fs.writeFileSync(owners, 'epics/EP-demo/.sdlc/owners/architecture.json\nepics/EP-demo/architecture.md\n');
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/assign', '--changed', owners, CODE_TPL]).code, 1);
  // #512: the issue-links file, by the same rule as pr-title.
  for (const [list, code] of [
    ['epics/EP-demo/.sdlc/issue-links.json', 0],
    ['epics/EP-demo/.sdlc/issue-links.json\nepics/EP-other/.sdlc/issue-links.json\nepics/EP-demo/.sdlc/owners/architecture.json', 0],
    ['epics/EP-demo/.sdlc/issue-links.json\nepics/EP-demo/epic.md', 1],
    ['foundation/.sdlc/issue-links.json', 1],
    ['epics/EP-demo/.sdlc/sub/issue-links.json', 1],
    ['epics/EP-demo/.sdlc/issue-links.json.bak', 1],
    ['epics/EP-demo/issue-links.json', 1],
    ['epics/EP-demo/.sdlc/issue-linksXjson', 1],
    ['"epics/EP-demo/.sdlc/issue-links.json"', 1],
    ['epics/ep-demo/.sdlc/issue-links.json', 1],
    ['epics/EP-demo/.sdlc/Issue-Links.json', 1],
    ['foundation/.sdlc/roadmap-items.json', 0],
    ['foundation/.sdlc/roadmap-items.json\nepics/EP-demo/.sdlc/issue-links.json\nfoundation/.sdlc/owners/foundation.json', 0],
    ['foundation/.sdlc/roadmap-items.json\nfoundation/roadmap.md', 1],
    ['epics/EP-demo/.sdlc/roadmap-items.json', 1],
    ['foundation/.sdlc/sub/roadmap-items.json', 1],
    ['foundation/roadmap-items.json', 1],
  ]) {
    fs.writeFileSync(owners, `${list}\n`);
    assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/link', '--changed', owners, CODE_TPL]).code, code, list);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

// #512: a rename onto an exempt record still lists the artifact it removed, read the way the shipped Product
// workflows read a PR (each of their own `git diff` lines, GitHub and GitLab), so moving an artifact onto a
// record never passes.
test('pr-title / pr-template: an artifact moved onto issue-links.json or roadmap-items.json is still an artifact change (#512)', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-512-'));
  const changed = `${T}-changed.txt`;
  try {
    const diffs = ['skills/yad-checks/templates/github/yad-product-pr-text.yml', 'skills/yad-checks/templates/gitlab/yad-product-checks.gitlab-ci.yml'].flatMap((rel) =>
      fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n').filter((l) => /changed="\$\(mktemp\)"; git .*diff .*--name-only/.test(l))
        .map((l) => l.trim().replace(/^- /, '').replace(/^changed="\$\(mktemp\)"; /, '').replace(/ > "\$changed"$/, '').replace(/"origin\/[^"]*\.\.\.HEAD"/, 'main...HEAD')));
    assert.equal(diffs.length, 4, 'two GitHub jobs and two GitLab jobs list a PR\'s changes');
    git(T, 'init', '-q', '-b', 'main');
    git(T, 'config', 'user.name', 'alice'); git(T, 'config', 'user.email', 'alice@corp.io');
    fs.mkdirSync(path.join(T, 'epics/EP-demo/.sdlc'), { recursive: true });
    fs.mkdirSync(path.join(T, 'foundation/.sdlc'), { recursive: true });
    fs.writeFileSync(path.join(T, 'epics/EP-demo/epic.md'), '# epic\n');
    fs.writeFileSync(path.join(T, 'foundation/roadmap.md'), '# roadmap\n');
    git(T, 'add', '-A'); git(T, 'commit', '-qm', 'base');
    for (const [from, to] of [['epics/EP-demo/epic.md', 'epics/EP-demo/.sdlc/issue-links.json'], ['foundation/roadmap.md', 'foundation/.sdlc/roadmap-items.json']]) {
      git(T, 'switch', '-q', '-C', 'chore/move', 'main');
      git(T, 'mv', from, to); git(T, 'commit', '-qm', 'move');
      for (const diff of diffs) {
        assert.match(diff, /^git -c core\.quotePath=false diff --no-renames --name-only main\.\.\.HEAD$/, diff);
        const listed = execFileSync('bash', ['-c', diff], { cwd: T, env: GIT_ENV }).toString();
        assert.ok(listed.split('\n').includes(from), `${diff} lists ${from}`);
        fs.writeFileSync(changed, listed);
        assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/move', '--changed', changed, 'chore: record tracker links']).code, 1, `${from} → ${to}`);
        assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/move', '--changed', changed, CODE_TPL]).code, 1, `${from} → ${to}`);
      }
    }
  } finally {
    fs.rmSync(changed, { force: true });
    fs.rmSync(T, { recursive: true, force: true });
  }
});

// #164 — GitLab truncates $CI_MERGE_REQUEST_DESCRIPTION at 2700 characters, so a valid description
// can lose a required section before the gate reads it. The gate cannot un-truncate the body; what it
// CAN do is stop reporting "does not use the template" as if the author had ignored it.
const GITLAB_TPL = path.join(ROOT, 'skills/yad-pr-template/templates/gitlab/merge_request_templates/Default.md');
const PRODUCT_GITLAB_TPL = path.join(ROOT, 'skills/yad-pr-template/templates/product/gitlab/merge_request_templates/Default.md');

// #343 — in GitLab CI a description that reached the cut is read again in full from the MR API, and
// that is what the gate checks. A fake `curl` first on PATH answers it; node decodes the JSON.
function mrApiRig(T, { code = '200', json = null } = {}) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-mrapi-'));
  fs.writeFileSync(path.join(bin, 'answer.json'), json === null ? '' : JSON.stringify(json));
  fs.writeFileSync(path.join(bin, 'curl'), `#!/usr/bin/env bash
out=""; hfile=""
printf '%s\\n' "$@" > "${bin}/argv.txt"
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift ;;
    -H) case "$2" in @*) hfile="\${2#@}" ;; esac; shift ;;
  esac
  shift
done
[ -z "$hfile" ] || { cp "$hfile" "${bin}/sent-header.txt"; dirname "$hfile" > "${bin}/tmpdir.txt"; }
${code === 'fail' ? 'printf 000; exit 28' : `cp "${bin}/answer.json" "$out"
printf '%s' "${code}"`}
`, { mode: 0o755 });
  const env = {
    PATH: `${bin}:${process.env.PATH}`, GITLAB_CI: 'true', CI_API_V4_URL: 'https://gitlab.example.com/api/v4',
    CI_PROJECT_ID: '7', CI_MERGE_REQUEST_PROJECT_ID: '7', CI_MERGE_REQUEST_IID: '42', CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED: '',
    GITLAB_TOKEN: '', SDLC_API_TOKEN: '', CI_JOB_TOKEN: 'job-tok',
  };
  return { bin, env, done: () => fs.rmSync(bin, { recursive: true, force: true }) };
}
const LONG_VALID = '## Summary\nx\n\n## Impact & Risk\n- **Risk level:** low\n\n' + 'narrative '.repeat(400) + '\n\n## Checklist\n- [ ] done\n';

test('pr-template gate: #343 in GitLab CI a cut description is read in full from the MR API and passes', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  const cut = body(T, LONG_VALID.slice(0, 2700));
  const rig = mrApiRig(T, { json: { iid: 42, description: LONG_VALID } });
  const r = runGate(PR_TEMPLATE, T, ['--profile', 'code', cut], { ...rig.env, GITLAB_TOKEN: 'glpat-s3cret' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /read it in full from the merge request API/);
  assert.doesNotMatch(r.out, /TRUNCATED/);
  // This GitLab's own API, the MR's target project; the token in a header file, never on curl's argv.
  const argv = fs.readFileSync(path.join(rig.bin, 'argv.txt'), 'utf8');
  assert.match(argv, /^https:\/\/gitlab\.example\.com\/api\/v4\/projects\/7\/merge_requests\/42$/m);
  assert.doesNotMatch(argv, /s3cret/);
  assert.match(fs.readFileSync(path.join(rig.bin, 'sent-header.txt'), 'utf8'), /^PRIVATE-TOKEN: glpat-s3cret$/m);
  assert.doesNotMatch(r.out, /s3cret/);
  // Nothing is left behind: not the header file, not the MR's text (review 1).
  assert.ok(!fs.existsSync(fs.readFileSync(path.join(rig.bin, 'tmpdir.txt'), 'utf8').trim()), 'the temp folder is gone');
  rig.done();
  // SDLC_API_TOKEN is the other name for it.
  const alt = mrApiRig(T, { json: { description: LONG_VALID } });
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'code', cut], { ...alt.env, SDLC_API_TOKEN: 'alt-tok' }).code, 0);
  assert.match(fs.readFileSync(path.join(alt.bin, 'sent-header.txt'), 'utf8'), /^PRIVATE-TOKEN: alt-tok$/m);
  alt.done();
  // GitLab's own flag says it was cut, whatever the length (review 1).
  const flagged = mrApiRig(T, { json: { description: LONG_VALID } });
  const short = body(T, '## Summary\nx\n');
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'code', short], { ...flagged.env, CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED: 'true' }).code, 0);
  flagged.done();
  // The Product's own MRs run the same gate.
  const PRODUCT_LONG = fs.readFileSync(PRODUCT_GITLAB_TPL, 'utf8').replace('## Artifact under review', `${'narrative '.repeat(300)}\n\n## Artifact under review`);
  const prod = mrApiRig(T, { json: { description: PRODUCT_LONG } });
  const pr = runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'review/EP-demo', body(T, PRODUCT_LONG.slice(0, 2700))], prod.env);
  assert.equal(pr.code, 0, pr.out);
  prod.done();
  // No variable: the job's own token is tried.
  const job = mrApiRig(T, { json: { description: LONG_VALID } });
  assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'code', cut], job.env).code, 0);
  assert.match(fs.readFileSync(path.join(job.bin, 'sent-header.txt'), 'utf8'), /^JOB-TOKEN: job-tok$/m);
  job.done();
  // The full description is checked, not trusted: one that really lacks a section still fails.
  const bad = mrApiRig(T, { json: { description: LONG_VALID.replace('## Checklist', '## Notes') } });
  const rb = runGate(PR_TEMPLATE, T, ['--profile', 'code', cut], bad.env);
  assert.equal(rb.code, 1, rb.out);
  assert.match(rb.out, /missing section '## Checklist'/);
  assert.doesNotMatch(rb.out, /TRUNCATED/, 'the full text was read: the cut is not the reason');
  bad.done();
  fs.rmSync(T, { recursive: true, force: true });
});

test('pr-template gate: #343 when the full description cannot be read, the cut body is checked and the note says why', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  const cut = body(T, LONG_VALID.slice(0, 2700));
  // [answer, extra env, the reason, the advice — or null when no token change can help] (reviews 2, 3)
  const cases = [
    [{ code: '401' }, {}, /answered HTTP 401 to the job token/, /set a GITLAB_TOKEN CI\/CD variable/],
    [{ code: '404' }, {}, /answered HTTP 404 to the job token/, /set a GITLAB_TOKEN CI\/CD variable/],
    [{ code: '401' }, { GITLAB_TOKEN: 't' }, /answered HTTP 401 to GITLAB_TOKEN/, /the GITLAB_TOKEN variable was not accepted \(expired, revoked, or not a valid token here\)/],
    [{ code: '403' }, { SDLC_API_TOKEN: 't' }, /answered HTTP 403 to SDLC_API_TOKEN/, /the SDLC_API_TOKEN variable was refused: give it the read_api scope/],
    [{ code: '404' }, { GITLAB_TOKEN: 't' }, /answered HTTP 404 to GITLAB_TOKEN/, /user cannot see the merge request's project/],
    [{ code: '502' }, { GITLAB_TOKEN: 't' }, /answered HTTP 502 to GITLAB_TOKEN/, null],
    [{ code: 'fail' }, {}, /answered nothing to the job token/, null],
    [{ json: { iid: 42 } }, {}, /answered the job token without a description yad could read/, null],
    [{}, { CI_MERGE_REQUEST_IID: '' }, /this is not a merge request pipeline/, null],
    [{ code: '404' }, { CI_PROJECT_ID: '9' }, /answered HTTP 404 to the job token/, /this pipeline runs in a fork, which cannot read the target project's merge request/],
    // A fork: the note only for a refusal; a timeout is said as it is (review 4); its own variable gets
    // the token advice.
    [{ code: 'fail' }, { CI_PROJECT_ID: '9' }, /answered nothing to the job token/, null],
    [{ code: '401' }, { CI_PROJECT_ID: '9', GITLAB_TOKEN: 't' }, /answered HTTP 401 to GITLAB_TOKEN/, /renew or replace it/],
  ];
  for (const [answer, extra, why, advice] of cases) {
    const rig = mrApiRig(T, answer);
    const r = runGate(PR_TEMPLATE, T, ['--profile', 'code', cut], { ...rig.env, ...extra });
    const label = `${JSON.stringify(answer)} ${JSON.stringify(extra)}:\n${r.out}`;
    assert.equal(r.code, 1, label);
    assert.match(r.out, /TRUNCATED at 2700/, label);
    assert.match(r.out, why, label);
    if (advice) assert.match(r.out, advice, label);
    else assert.doesNotMatch(r.out, /could not be read instead: [^\n]* — /, `${label}\n(no advice expected)`);
    if (!advice || !/runs in a fork/.test(advice.source)) assert.doesNotMatch(r.out, /runs in a fork/, label);
    if (!advice || !/set a GITLAB_TOKEN/.test(advice.source)) assert.doesNotMatch(r.out, /set a GITLAB_TOKEN/i, label);
    assert.match(r.out, /move the required sections above the cutoff/, label);
    rig.done();
  }
  // A branch pipeline (no MR project) is not a fork, though CI_PROJECT_ID is set (review 2). A gate run
  // in one is told it is not an MR pipeline, and nothing about forks.
  const branch = mrApiRig(T);
  const rbp = runGate(PR_TEMPLATE, T, ['--profile', 'code', cut], { ...branch.env, CI_PROJECT_ID: '9', CI_MERGE_REQUEST_PROJECT_ID: '', CI_MERGE_REQUEST_IID: '' });
  assert.equal(rbp.code, 1, rbp.out);
  assert.match(rbp.out, /could not be read instead: this is not a merge request pipeline\.$/m);
  branch.done();
  // No temp folder at all: a FAIL that says so, never a silent exit (review 3).
  // A `mktemp` that fails, first on PATH (macOS's own falls back past a missing TMPDIR; GNU's does not).
  const noTmp = mrApiRig(T);
  fs.writeFileSync(path.join(noTmp.bin, 'mktemp'), '#!/usr/bin/env bash\necho "mktemp: cannot create temp file" >&2\nexit 1\n', { mode: 0o755 });
  const rt = runGate(PR_TEMPLATE, T, ['--profile', 'code', cut], noTmp.env);
  assert.equal(rt.code, 1, rt.out);
  assert.match(rt.out, /FAIL \[pr-template\]: no temp folder to write to/);
  noTmp.done();
  // Below the cut, or outside GitLab CI: no call at all.
  const quiet = mrApiRig(T, { json: { description: LONG_VALID } });
  runGate(PR_TEMPLATE, T, ['--profile', 'code', body(T, '## Summary\nshort\n')], quiet.env);
  runGate(PR_TEMPLATE, T, ['--profile', 'code', cut], { ...quiet.env, GITLAB_CI: '' });
  assert.ok(!fs.existsSync(path.join(quiet.bin, 'argv.txt')), 'no API call');
  quiet.done();
  fs.rmSync(T, { recursive: true, force: true });
});

test('pr-template gate: names the 2700-character GitLab truncation when a section falls past the cutoff', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  // What GitLab actually hands CI: the first 2700 characters of a longer description whose
  // `## Checklist` sits below the cutoff.
  const long = '## Summary\nx\n\n## Impact & Risk\n- **Risk level:** low\n\n'
    + 'narrative '.repeat(400) + '\n\n## Checklist\n- [ ] done\n';
  const truncated = body(T, long.slice(0, 2700));
  const r = runGate(PR_TEMPLATE, T, ['--profile', 'code', truncated]);
  assert.equal(r.code, 1, 'the section really is absent from what CI passed in');
  assert.match(r.out, /TRUNCATED at 2700/);
  assert.match(r.out, /move the required sections above the cutoff/);

  // GitLab counts CHARACTERS. A body of multibyte punctuation reaches 2700 BYTES at a third of that
  // length, and blaming truncation there would send the author reordering a description that fits.
  const multibyte = body(T, `## Summary\nx\n${'é'.repeat(1350)}\n`);
  assert.ok(fs.statSync(multibyte).size >= 2700, 'the fixture really is >= 2700 bytes');
  assert.doesNotMatch(runGate(PR_TEMPLATE, T, ['--profile', 'code', multibyte]).out, /TRUNCATED/);
  // …but a multibyte body that IS at the character limit must still be recognised (5400 bytes here),
  // so the count is code points, not a byte count with a different name.
  const atLimit = body(T, `## Summary\nx\n${'é'.repeat(2700)}\n`);
  assert.match(runGate(PR_TEMPLATE, T, ['--profile', 'code', atLimit]).out, /TRUNCATED at 2700/);

  // A short body that fails for an ordinary reason must not be blamed on truncation.
  const short = runGate(PR_TEMPLATE, T, ['--profile', 'code', body(T, '## Summary\nno template here\n')]);
  assert.equal(short.code, 1);
  assert.doesNotMatch(short.out, /TRUNCATED/);
  // Neither must a passing body of any length.
  assert.doesNotMatch(runGate(PR_TEMPLATE, T, ['--profile', 'code', GITLAB_TPL]).out, /TRUNCATED/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('pr-template gate: both GitLab templates keep their required sections inside the truncation window', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prtpl-'));
  // The templates carry the warning as a comment, which costs characters — so assert what actually
  // matters: a template that is itself truncated at 2700 still passes its own gate, with room to
  // spare for the author's prose.
  for (const [profile, tpl] of [['code', GITLAB_TPL], ['product', PRODUCT_GITLAB_TPL]]) {
    const text = fs.readFileSync(tpl, 'utf8');
    assert.match(text, /GITLAB 2700-CHARACTER LIMIT/, `${profile} template documents the limit`);
    assert.equal(runGate(PR_TEMPLATE, T, ['--profile', profile, body(T, text.slice(0, 2700))]).code, 0);
    assert.ok(text.indexOf('## Checklist') < 2000, `${profile} template's last required section starts well inside the window`);
  }
  // The warning must not itself trip the label greps: `value_of` reads the FIRST matching line, so a
  // comment mentioning a label above the real field would be read as its (unfilled) value.
  const routed = runGate(RISK_ROUTE, T, [body(T, fs.readFileSync(GITLAB_TPL, 'utf8').replace('<backend | mobile | …>', 'backend'))]);
  assert.match(routed.out, /Risk level: low/);
  assert.match(routed.out, /Contract surface touched: no/);
  assert.match(routed.out, /Domains touched: backend/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- ledger-guard.sh ----------
// No origin remote in these scratch repos, so the platform signature check is waived (WARN) — the
// tests exercise the verified ledger gate + author half hermetically (the signature half mirrors
// verified-commits, whose signature path is likewise not unit-mocked).
const LEDGER_GUARD = path.join(CHECKS, 'ledger-guard.sh');
// The default settings are the canonical bridge shape: a platform AND the flag. `productConfig` overrides them so a
// test can exercise a divergent config (no platform, legacy key, key/value split across lines).
const VERIFIED_PRODUCT = '{"platform":"github","bridge_enabled":true}\n';
const enableVerified = (T, productConfig = VERIFIED_PRODUCT) => {
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, '.sdlc/hub.json'), productConfig);
};

// Put an epic's ledger on `main` (the base ref) so the branch that follows MUTATES a CI-owned ledger
// rather than seeding a new one. scaffoldRepo cuts `feature` off the first commit, so the ledger has
// to land on main and the working branch be re-cut from it.
const seedLedgerOnBase = (T, epic = 'EP-x', files = {}, productConfig = VERIFIED_PRODUCT) => {
  git(T, 'checkout', '-q', 'main');
  enableVerified(T, productConfig);
  commit(T, 'seed epic ledger', {
    [`epics/${epic}/epic.md`]: '# e\n',
    [`epics/${epic}/.sdlc/state.json`]: '{"epicId":"' + epic + '"}\n',
    [`epics/${epic}/.sdlc/approvals.json`]: '[]\n',
    ...files,
  });
  git(T, 'checkout', '-q', '-B', 'feature');
};

// The JS reader and this bash one decide the SAME question — who is allowed to write the ledger —
// in two languages, from one file. Issue #186 was two readers disagreeing when there were two keys
// to disagree about; the `ledger` switch makes it three. So the agreement is asserted directly, on a
// table of every hub.json shape a real project can be in, rather than trusted to two comments.
test('ledger-guard: the bash reader and isVerifiedLedger agree on every hub.json shape', async () => {
  const { isVerifiedLedger } = await import('./manifest.mjs');
  const T = scaffoldRepo();
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  const variants = [
    ['platform + bridge_enabled', { platform: 'github', bridge_enabled: true }],
    ['platform + legacy bridge', { platform: 'github', bridge: true }],
    ['platform + flag false', { platform: 'github', bridge_enabled: false }],
    ['platform, no flag at all', { platform: 'github' }],
    ['flag true but NO platform', { bridge_enabled: true }],
    ['platform null + flag true', { platform: null, bridge_enabled: true }],
    ['ledger: verified', { platform: 'github', ledger: 'verified' }],
    ['ledger: local', { platform: 'github', ledger: 'local' }],
    // The new key WINS over the old one. A Product that was migrated and then had its ledger switched
    // to local must not be dragged back to verified by the flag the migration deliberately kept.
    ['ledger: local beats a stale bridge_enabled', { platform: 'github', ledger: 'local', bridge_enabled: true }],
    ['ledger: verified but no platform', { ledger: 'verified' }],
    ['ledger: an unknown value is not verified', { platform: 'github', ledger: 'banana' }],
    // An EMPTY ledger is a present key, so it decides — it does not fall through to the old
    // booleans. bash tested non-emptiness here and the two readers gave opposite answers.
    ['ledger: empty string, with the old flag on', { platform: 'github', ledger: '', bridge_enabled: true }],
    ['ledger: empty string, no old flag', { platform: 'github', ledger: '' }],
    ['migrated verified settings carry both', { schemaVersion: 2, platform: 'github', bridge_enabled: true, ledger: 'verified' }],
  ];
  for (const [name, productConfig] of variants) {
    fs.writeFileSync(path.join(T, '.sdlc/hub.json'), JSON.stringify(productConfig, null, 2) + '\n');
    const r = runGate(LEDGER_GUARD, T, ['main'], { SDLC_HUB_CONFIG: '.sdlc/hub.json' });
    const bashSaysVerified = !/locally owned/.test(r.out);
    assert.equal(bashSaysVerified, isVerifiedLedger(productConfig), `${name}: bash and JS disagree — ${r.out}`);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

// The two halves of an upgrade land at different times: `yad migrate` rewrites hub.json, `yad update`
// refreshes this script. Neither implies the other, so BOTH mixed states are real and both must keep
// the guard armed. If either fails, a verified project silently stops being guarded — which is the
// single guarantee the mode exists to provide.
// E48: the git pre-commit hook claims to refuse exactly what this script refuses — minus the Verified
// signature, which only the platform can answer. So each shape is judged twice, the same change: by the
// hook while it is staged, and by this script once it is committed. A disagreement either way is a bug —
// a refusal CI would not make locks a person out, and a pass CI would refuse is the hook going quiet.
test('ledger-guard: the git pre-commit hook (--staged) and this script agree on every shape (E48)', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-e48-'));
  const repo = path.join(T, 'p');
  git(T, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
  git(T, 'clone', '-q', 'origin.git', 'p');
  git(repo, 'config', 'user.name', 'alice');
  git(repo, 'config', 'user.email', 'alice@corp.io');
  git(repo, 'checkout', '-q', '-B', 'main');
  enableVerified(repo, '{"platform":"github","ledger":"verified","default_branch":"main"}\n');
  commit(repo, 'seed', {
    'epics/EP-x/epic.md': '# e\n',
    'epics/EP-x/.sdlc/state.json': '{}\n',
    'epics/EP-x/.sdlc/approvals.json': '[]\n',
  });
  git(repo, 'push', '-q', 'origin', 'main');
  const write = (files) => {
    for (const [rel, content] of Object.entries(files)) {
      const p = path.join(repo, rel);
      if (content === null) { fs.rmSync(p); continue; }
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, content);
    }
  };
  const shapes = [
    { name: 'a mutation', files: { 'epics/EP-x/.sdlc/approvals.json': '[1]\n' }, refused: true },
    { name: 'a deletion', files: { 'epics/EP-x/.sdlc/state.json': null }, refused: true },
    { name: 'the Product index', files: { '.sdlc/index.json': '{}\n' }, refused: true },
    { name: 'a review file', files: { 'epics/EP-x/reviews/epic.md': 'x\n' }, refused: true },
    { name: 'a new epic\'s seed', files: { 'epics/EP-y/.sdlc/state.json': '{}\n', 'epics/EP-y/.sdlc/approvals.json': '[]\n' }, refused: false },
    { name: 'an artifact', files: { 'epics/EP-x/epic.md': '# changed\n' }, refused: false },
    { name: 'the contract lock', files: { 'epics/EP-x/.sdlc/contract-lock.json': '{}\n' }, refused: false },
    { name: 'the bot\'s mutation', files: { 'epics/EP-x/.sdlc/state.json': '{"a":1}\n' }, refused: false, env: { GIT_AUTHOR_NAME: 'yad-gate-sync[bot]', GIT_AUTHOR_EMAIL: 'bot@example.com' } },
  ];
  try {
    for (const sh of shapes) {
      git(repo, 'checkout', '-q', '-B', 'feature', 'origin/main');
      write(sh.files);
      git(repo, 'add', '-A');
      const env = { ...GIT_ENV, ...(sh.env || {}) };
      const hook = spawnSync(process.execPath, [path.join(ROOT, 'bin/yad.mjs'), 'hook', 'ledger-guard', '--staged'], { cwd: repo, env, encoding: 'utf8' });
      execFileSync('git', ['commit', '-q', '--no-verify', '-m', sh.name], { cwd: repo, env, stdio: 'pipe' });
      const ci = runGate(LEDGER_GUARD, repo, ['origin/main']);
      assert.equal(hook.status === 2, sh.refused, `${sh.name}: the hook ${hook.status === 2 ? 'refused' : 'passed'} it\n${hook.stderr}`);
      assert.equal(ci.code === 1, sh.refused, `${sh.name}: ledger-guard.sh ${ci.code === 1 ? 'refused' : 'passed'} it\n${ci.out}`);
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// E49: the door is `yad commit --manual --reason`. It must get past the REAL pre-commit hook (the one
// `check --fix` installs), record the reason as a trailer, and change nothing about the CI verdict —
// the script still fails the commit and quotes the reason under the FAIL. Both halves in one test:
// a door that only passed the hook, or a check that only quoted, would each look fine alone.
test('ledger-guard: yad commit --manual passes the local hook, and the CI check still fails it and quotes the reason (E49)', async () => {
  const { gitHookActions } = await import('./plan.mjs');
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-e49-'));
  const repo = path.join(T, 'p');
  const yad = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'bin/yad.mjs'), ...args], { cwd: repo, env: { ...GIT_ENV, YAD_BIN: `"${process.execPath}" "${path.join(ROOT, 'bin/yad.mjs')}"`, NO_COLOR: '1' }, encoding: 'utf8' });
  try {
    git(T, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
    git(T, 'clone', '-q', 'origin.git', 'p');
    git(repo, 'config', 'user.name', 'alice');
    git(repo, 'config', 'user.email', 'alice@corp.io');
    git(repo, 'checkout', '-q', '-B', 'main');
    enableVerified(repo, '{"platform":"github","ledger":"verified","default_branch":"main"}\n');
    fs.mkdirSync(path.join(repo, 'hooks'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'skills/yad-checks/templates/hooks/ledger-guard.mjs'), path.join(repo, 'hooks/ledger-guard.mjs'));
    commit(repo, 'seed', { 'epics/EP-x/epic.md': '# e\n', 'epics/EP-x/.sdlc/state.json': '{}\n' });
    git(repo, 'push', '-q', 'origin', 'main');
    gitHookActions(repo)[0].apply();
    git(repo, 'checkout', '-q', '-B', 'feature');
    // Nothing to override: an artifact alone is a person's to commit, so --manual would record a false
    // override. Refused, and nothing is committed.
    fs.writeFileSync(path.join(repo, 'epics/EP-x/epic.md'), '# e2\n');
    git(repo, 'add', '-A');
    const idle = yad('commit', '--type', 'docs', '-m', 'edit the epic', '--manual', '--reason', 'x');
    assert.equal(idle.status, 1, idle.stdout + idle.stderr);
    assert.match(idle.stdout + idle.stderr, /nothing staged here is a file the ledger hook refuses/);
    git(repo, 'reset', '-q', '--hard');
    fs.writeFileSync(path.join(repo, 'epics/EP-x/.sdlc/state.json'), '{"fixed":true}\n');
    git(repo, 'add', '-A');

    // The --json answer names the override; a reason that starts with `-` goes in as --reason=-….
    const dry = yad('commit', '--type', 'fix', '-m', 'restore the ledger', '--manual', '--reason=-1 approval lost', '--dry-run', '--json');
    assert.equal(dry.status, 0, dry.stdout + dry.stderr);
    const answer = JSON.parse(dry.stdout);
    assert.equal(answer.manual, true);
    assert.equal(answer.reason, '-1 approval lost');
    assert.match(answer.message, /^Ledger-Override: -1 approval lost$/m);
    // A YAD_HOOK_DISABLE left set in the shell must not hide what there is to override.
    const skipSet = spawnSync(process.execPath, [path.join(ROOT, 'bin/yad.mjs'), 'commit', '--type', 'fix', '-m', 'x', '--manual', '--reason', 'x', '--dry-run'], { cwd: repo, env: { ...GIT_ENV, YAD_HOOK_DISABLE: '1', NO_COLOR: '1' }, encoding: 'utf8' });
    assert.equal(skipSet.status, 0, skipSet.stdout + skipSet.stderr);

    const hand = spawnSync('git', ['commit', '-q', '-m', 'hand edit'], { cwd: repo, env: { ...GIT_ENV, YAD_BIN: `"${process.execPath}" "${path.join(ROOT, 'bin/yad.mjs')}"` }, encoding: 'utf8' });
    assert.notEqual(hand.status, 0, 'the hook is live: a hand commit is refused');
    assert.match(hand.stderr, /yad commit --manual --reason "<why>"/, 'and the refusal names the door');

    const bare = yad('commit', '--type', 'fix', '-m', 'restore the ledger', '--manual');
    assert.equal(bare.status, 1, 'an override with no reason records nothing, so it is refused');
    assert.match(bare.stdout + bare.stderr, /--manual needs --reason/);
    const stray = yad('commit', '--type', 'fix', '-m', 'restore the ledger', '--reason', 'x');
    assert.equal(stray.status, 1, 'a reason without --manual would be dropped, so it is refused');
    const twoLines = yad('commit', '--type', 'fix', '-m', 'restore the ledger', '--manual', '--reason', 'one\ntwo');
    assert.equal(twoLines.status, 1, 'a trailer is one line');
    assert.equal(String(git(repo, 'rev-list', '--count', 'origin/main..HEAD')).trim(), '0', 'none of the refusals committed');

    const why = '::warning::restore approvals lost in #12';
    const r = yad('commit', '--type', 'fix', '-m', 'restore the ledger', '--manual', '--reason', why);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, /the ledger-guard check on the pull request still fails this commit/);
    const msg = String(git(repo, 'log', '-1', '--format=%B'));
    assert.match(msg, new RegExp(`^Ledger-Override: ${why.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));

    const ci = runGate(LEDGER_GUARD, repo, ['origin/main']);
    assert.equal(ci.code, 1, `the trailer changes nothing about the verdict\n${ci.out}`);
    assert.match(ci.out, /FAIL \[ledger-guard\]/);
    // #351: a commit that undoes the change does not help; the FAIL says to rewrite the listed ones.
    assert.match(ci.out, /a new commit that undoes the change does not help: rewrite your own commits listed above \(git rebase -i origin\/main\) so each leaves those files as origin\/main has them, and force-push\./);
    const sha = String(git(repo, 'rev-parse', 'HEAD')).trim();
    assert.ok(ci.out.split('\n').includes(`  ${sha} Ledger-Override: ${why}`), `the reason is quoted after the sha, so no line starts with ::\n${ci.out}`);
    assert.doesNotMatch(ci.out, /^\s*::/m, 'the runner skips leading spaces');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('ledger-guard: a hand-typed Ledger-Override with a carriage return cannot start a workflow-command line (E49 review 1)', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T);
  fs.writeFileSync(path.join(T, 'epics/EP-x/.sdlc/state.json'), '{"x":1}\n');
  git(T, 'add', '-A');
  const msgFile = path.join(T, '.git', 'MSG');
  fs.writeFileSync(msgFile, 'fix: x\n\nLedger-Override: ok\r::error::pwned\u001b[31m\n');
  git(T, 'commit', '-q', '--no-verify', '-F', msgFile);
  const r = runGate(LEDGER_GUARD, T, ['main']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /Ledger-Override: ok ::error::pwned /, 'quoted, with every control character a space');
  assert.ok(!r.out.includes('\r') && !r.out.includes('\u001b'), 'no carriage return or escape reaches the log');
  assert.doesNotMatch(r.out, /^\s*::/m, 'the runner skips leading spaces');
  assert.match(r.out, /these commits carry a Ledger-Override trailer/, 'the note claims only the trailer it sees');
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: a carriage return or newline in a PATH cannot start a workflow-command line either (E49 review 2)', { skip: process.platform === 'win32' && 'no CR or newline in a Windows file name' }, () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T);
  // A review file is CI-owned, so it is printed under the FAIL; a new epic's folder is printed in the
  // seed note, which runs on a PASS too.
  commit(T, 'hand edit', {
    'epics/EP-x/reviews/a\r::warning::pwn.md': 'x\n',
    'epics/EP-x/reviews/b\n::error::pwn.md': 'x\n',
    'epics/EP-n\r::notice::pwn/.sdlc/state.json': '{}\n',
  });
  const r = runGate(LEDGER_GUARD, T, ['main']);
  assert.equal(r.code, 1, r.out);
  assert.ok(!r.out.includes('\r'), `no carriage return reaches the log\n${r.out}`);
  assert.doesNotMatch(r.out, /^\s*::/m, 'the runner skips leading spaces');
  assert.match(r.out, /reviews\/a ::warning::pwn\.md/);
  assert.match(r.out, /reviews\/b ::error::pwn\.md/);
  assert.match(r.out, /epics\/EP-n ::notice::pwn has no ledger/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: a failing commit with no override prints no override note (E49)', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T);
  commit(T, 'hand edit', { 'epics/EP-x/.sdlc/state.json': '{"x":1}\n' });
  const r = runGate(LEDGER_GUARD, T, ['main']);
  assert.equal(r.code, 1, r.out);
  assert.doesNotMatch(r.out, /Ledger-Override|yad commit --manual/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: an un-migrated hub.json still arms the guard (new script, old file)', () => {
  const T = scaffoldRepo();
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, '.sdlc/hub.json'), '{"platform":"github","bridge_enabled":true}\n');
  const r = runGate(LEDGER_GUARD, T, ['main'], { SDLC_HUB_CONFIG: '.sdlc/hub.json' });
  assert.doesNotMatch(r.out, /locally owned/, 'a Product that has not run yad migrate is still verified');
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: the PREVIOUS release of this script still arms on a migrated hub.json (old script, new file)', () => {
  // The guard exactly as v3.18.1 shipped it, frozen in cli/fixtures/ and never edited — the same
  // reasoning as the golden project. A Product that runs `yad migrate` before its next `yad update` is
  // guarded by precisely this copy, so the migration keeping `bridge_enabled` is what holds the
  // audit trail together, and this test is what makes removing that key impossible by accident.
  //
  // Deliberately a checked-in file rather than `git show <ref>:…`: CI checks out shallow, with no
  // `main` and no tags, so a git-resolved baseline passes locally and dies in CI with
  // "invalid object name" — which reads like a broken test rather than a missing ref.
  const T = scaffoldRepo();
  const prev = path.join(T, 'ledger-guard-v3.sh');
  fs.writeFileSync(prev, fs.readFileSync(path.join(ROOT, 'cli/fixtures/ledger-guard-v3.18.1.sh')), { mode: 0o755 });
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, '.sdlc/hub.json'),
    JSON.stringify({ schemaVersion: 2, platform: 'github', bridge_enabled: true, ledger: 'verified' }, null, 2) + '\n');
  const r = runGate(prev, T, ['main'], { SDLC_HUB_CONFIG: '.sdlc/hub.json' });
  assert.doesNotMatch(r.out, /bridge not enabled|locally owned/,
    'the shipped guard must still see migrated settings as verified — otherwise migrating disarms it');
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: with a verified ledger ON, a non-bot commit MUTATING an existing ledger FAILS', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T);
  commit(T, 'review: epic', { 'epics/EP-x/epic.md': 'x\n' }); // artifact ok
  commit(T, 'sneaky', { 'epics/EP-x/.sdlc/approvals.json': '[{"status":"approved"}]\n' }); // human ledger edit
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /epics\/EP-x\/\.sdlc\/approvals\.json/);
  fs.rmSync(T, { recursive: true, force: true });
});

// E19: the Product index is CI-written on a verified Product, so a person's commit that changes it FAILS —
// with no seed carve-out, since it belongs to no epic. And the arm is EXACTLY that path: the files beside
// it at the Product root are a person's to edit (`yad mode`, `yad setup`), so a wider arm would refuse them.
test('ledger-guard: a non-bot commit to .sdlc/index.json FAILS; the Product config beside it PASSES (E19)', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T);
  commit(T, 'hand-edit the index', { '.sdlc/index.json': '{"inputs":"x","items":[]}\n' });
  let r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /→ \.sdlc\/index\.json/);
  fs.rmSync(T, { recursive: true, force: true });
  // Its neighbours: a person's, and never refused.
  const U = scaffoldRepo();
  seedLedgerOnBase(U);
  commit(U, 'switch mode', {
    // The same bytes under both names: two that disagree fail every gate on their own (E122).
    '.sdlc/hub.json': '{"platform":"github","bridge_enabled":true,"mode":"team"}\n',
    '.sdlc/product.json': '{"platform":"github","bridge_enabled":true,"mode":"team"}\n',
    '.sdlc/repos.json': '{"repos":[]}\n',
    '.sdlc/index.json.bak': 'x\n',
    'docs/.sdlc/index.json': '{}\n',
  });
  r = runGate(LEDGER_GUARD, U);
  assert.equal(r.code, 0, r.out);
  fs.rmSync(U, { recursive: true, force: true });
});

// #162: no CI path can seed a new epic's ledger (gate-sync only ADVANCES an existing chain, at merge,
// on the default branch), so the seed can only reach the trunk through the first review PR/MR — the
// one place this gate runs. Creation is exempt; mutation stays guarded by the test above.
// The PR ledger was renamed `hub-prs.json` -> `product-prs.json`, and both are written for one
// major. Guarding only one name would leave the other hand-editable on a verified product — so the
// refusal is asserted for BOTH, not just the one that happens to be authoritative today.
for (const name of ['product-prs.json', 'hub-prs.json']) {
  test(`ledger-guard: a non-bot commit mutating ${name} FAILS`, () => {
    const T = scaffoldRepo();
    seedLedgerOnBase(T, 'EP-x', { [`epics/EP-x/.sdlc/${name}`]: '[]\n' });
    commit(T, 'chore: tamper', { [`epics/EP-x/.sdlc/${name}`]: '[{"artifact":"architecture.md"}]\n' });
    const r = runGate(LEDGER_GUARD, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, new RegExp(name.replace('.', '\\.')));
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('ledger-guard: a human seeding a NEW epic PASSES — creation is not mutation', () => {
  const T = scaffoldRepo();
  enableVerified(T);
  commit(T, 'enable bridge', {});
  commit(T, 'review: epic', {
    'epics/EP-new/epic.md': '# e\n',
    'epics/EP-new/.sdlc/state.json': '{"currentStep":"epic"}\n',
    'epics/EP-new/.sdlc/approvals.json': '[]\n',
    'epics/EP-new/.sdlc/comments.json': '[]\n',
  });
  // the authoring skill's follow-up edit (epic → done, epic-review → in_review) is a MODIFY, still pre-seed
  commit(T, 'chore: close the authoring step', { 'epics/EP-new/.sdlc/state.json': '{"currentStep":"epic-review"}\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /epics\/EP-new has no ledger on main — new epic/);
  assert.match(r.out, /PASS .*gate-bot commit or a new epic's seed/); // the PASS line names the rule that passed it
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: the carve-out is anchored on state.json — hub-prs.json on an existing epic still FAILS', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T); // state.json + approvals.json on main; hub-prs.json has never existed
  commit(T, 'sneaky pointer', { 'epics/EP-x/.sdlc/hub-prs.json': '[{"number":1}]\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /hub-prs\.json/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: deleting an on-base state.json FAILS — delete-then-re-seed cannot reset the carve-out', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T);
  fs.rmSync(path.join(T, 'epics/EP-x/.sdlc/state.json'));
  commit(T, 'drop the ledger');
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /epics\/EP-x\/\.sdlc\/state\.json/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: a mixed range fails for the existing epic only, not the newly seeded one', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T, 'EP-old');
  commit(T, 'seed + mutate', {
    'epics/EP-new/.sdlc/state.json': '{"currentStep":"epic"}\n',   // new epic — exempt
    'epics/EP-old/.sdlc/approvals.json': '[{"status":"approved"}]\n', // existing ledger — guarded
  });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /epics\/EP-old\/\.sdlc\/approvals\.json/);
  assert.doesNotMatch(r.out, /→ epics\/EP-new/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: reviews/*.md for a not-yet-seeded epic rides the same carve-out', () => {
  const T = scaffoldRepo();
  enableVerified(T);
  commit(T, 'enable bridge', {});
  commit(T, 'review: epic', {
    'epics/EP-new/.sdlc/state.json': '{"currentStep":"epic"}\n',
    'epics/EP-new/reviews/epic--review.md': '# review\n',
  });
  assert.equal(runGate(LEDGER_GUARD, T).code, 0);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: reviews/*.md on an epic that IS on base stays guarded', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T);
  commit(T, 'hand-written review record', { 'epics/EP-x/reviews/epic--review.md': '# review\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /epics\/EP-x\/reviews\/epic--review\.md/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Git permits a newline inside a path. Read line-wise, `epics/EP-<newline>x/.sdlc/state.json` splits
// into two records that match no arm — the on-base ledger vanishes from the seeded list AND the
// mutation vanishes from the scan, so the gate fails OPEN. Both reads are NUL-delimited instead.
test('ledger-guard: a newline inside the epic path cannot slip a mutation past the scan', () => {
  const T = scaffoldRepo();
  const slug = 'EP-x\nold';
  const write = (p, content) => {
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'],
      { cwd: T, env: GIT_ENV, input: content }).toString().trim();
    // --cacheinfo cannot carry a newline in its comma form; index-info takes NUL-terminated records.
    execFileSync('git', ['update-index', '-z', '--add', '--index-info'],
      { cwd: T, env: GIT_ENV, input: `100644 ${blob}\t${p}\0` });
  };
  git(T, 'checkout', '-q', 'main');
  enableVerified(T);
  git(T, 'add', '.sdlc/hub.json');      // never `add -A` after write(): the path is index-only, so a
  write(`epics/${slug}/.sdlc/state.json`, '{}\n'); // worktree rescan would stage its deletion
  git(T, 'commit', '-q', '-m', 'seed epic ledger');
  git(T, 'checkout', '-q', '-B', 'feature');
  write(`epics/${slug}/.sdlc/approvals.json`, '[{"status":"approved"}]\n');
  git(T, 'commit', '-q', '-m', 'sneaky newline path');
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

// macOS/Windows fold case, so `ep-x` beside an on-base `EP-x` would be the SAME directory locally —
// the carve-out must read that as a mutation of EP-x's ledger, not the creation of a new epic.
test('ledger-guard: a case-folded slug cannot launder a mutation as a creation', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T, 'EP-x');
  // Straight through the index: this host's filesystem folds case, so writing the file would land in
  // the real EP-x directory and never produce the `ep-x` path a case-sensitive CI runner would see.
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'],
    { cwd: T, env: GIT_ENV, input: '[{"status":"approved"}]\n' }).toString().trim();
  git(T, 'update-index', '--add', '--cacheinfo', `100644,${blob},epics/ep-x/.sdlc/approvals.json`);
  git(T, 'commit', '-q', '-m', 'sneaky case fold');
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /epics\/ep-x\/\.sdlc\/approvals\.json/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: artifact + contract-lock edits by a human PASS', () => {
  const T = scaffoldRepo();
  enableVerified(T);
  commit(T, 'enable bridge', {});
  commit(T, 'review: architecture', {
    'epics/EP-x/architecture.md': '# a\n',
    'epics/EP-x/contract.md': 'POST /x\n',
    'epics/EP-x/.sdlc/contract-lock.json': '{"sha":"x"}\n', // artifact-side — allowed
  });
  assert.equal(runGate(LEDGER_GUARD, T).code, 0);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: a bot-authored ledger commit is allowed (signature waived without a remote)', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T); // an EXISTING ledger, so this exercises the bot path and not the seeding carve-out
  fs.writeFileSync(path.join(T, 'epics/EP-x/.sdlc/state.json'), '{"currentStep":"epic-review"}\n');
  git(T, 'add', '-A');
  git(T, '-c', 'user.name=yad-gate-sync[bot]', '-c', 'user.email=yad-gate-sync[bot]@users.noreply.github.com',
    'commit', '-q', '-m', 'chore(gate): sync [skip ci]');
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /is a verified gate-bot commit\.$/m); // passed on the BOT rule, not the carve-out
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: with a verified ledger OFF it is a no-op (humans own the ledger locally)', () => {
  const T = scaffoldRepo(); // no .sdlc/hub.json → the ledger is local
  commit(T, 'human ledger edit', { 'epics/EP-x/.sdlc/approvals.json': '[]\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /locally owned/);
  fs.rmSync(T, { recursive: true, force: true });
});

// #186: the gate used to enable itself on the flag ALONE, while `isVerifiedLedger` (`cli/manifest.mjs`) and
// `productActions` (cli/plan.mjs) both also require a `platform`. A Product holding one without the other
// deadlocked — the shell rejected the human's ledger commit while the CLI, reading the same file,
// called it local and kept the local write path, so nothing could write the ledger at all.
test('ledger-guard: the verified ledger flag WITHOUT a platform is not verified mode — no-op (issue #186)', () => {
  const T = scaffoldRepo();
  enableVerified(T, '{"bridge_enabled":true}\n'); // no platform → the CLI calls this local
  commit(T, 'human ledger edit', { 'epics/EP-x/.sdlc/approvals.json': '[]\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /locally owned/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: a platform with a local ledger flag is not verified mode — no-op (issue #186)', () => {
  const T = scaffoldRepo();
  enableVerified(T, '{"platform":"github"}\n');
  commit(T, 'human ledger edit', { 'epics/EP-x/.sdlc/approvals.json': '[]\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /locally owned/);
  fs.rmSync(T, { recursive: true, force: true });
});

// Flattening the JSON to read it must not make the read depth-blind. A `bridge` key NESTED in some
// other object is not the verified ledger flag, and treating it as one would enable this gate on a Product whose
// `isVerifiedLedger` is false — the same no-writer deadlock #186 is about, reached from the other side.
test('ledger-guard: a nested bridge/platform key cannot enable the gate (issue #186)', () => {
  const T = scaffoldRepo();
  // Root-level platform, but the only `bridge: true` is nested — `isVerifiedLedger` would say false.
  enableVerified(T, '{"platform":"github","review":{"bridge":true},"roster":[{"bridge_enabled":true}]}\n');
  commit(T, 'human ledger edit', { 'epics/EP-x/.sdlc/approvals.json': '[]\n' });
  let r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /locally owned/);

  // Mirror image: the flag is root-level but `platform` only appears nested.
  const T2 = scaffoldRepo();
  enableVerified(T2, '{"bridge_enabled":true,"profile":{"platform":"github"}}\n');
  commit(T2, 'human ledger edit', { 'epics/EP-x/.sdlc/approvals.json': '[]\n' });
  r = runGate(LEDGER_GUARD, T2);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /locally owned/);

  for (const d of [T, T2]) fs.rmSync(d, { recursive: true, force: true });
});

// A real Product carries nested objects (`review`, `roster`) AROUND the root-level flags — stripping the
// nesting must not throw the root pair out with it.
test('ledger-guard: root-level flags still enforce when the Product carries nested objects', () => {
  const T = scaffoldRepo();
  const nested = '{"platform":"github","review":{"requireEngagement":false},'
    + '"roster":[{"login":"a","roles":{"hub":["owner"]}}],"bridge_enabled":true}\n';
  seedLedgerOnBase(T, 'EP-x', {}, nested);
  commit(T, 'sneaky', { 'epics/EP-x/.sdlc/approvals.json': '[{"status":"approved"}]\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /epics\/EP-x\/\.sdlc\/approvals\.json/);
  fs.rmSync(T, { recursive: true, force: true });
});

// The #161 bug class, in its FAIL-OPEN direction: the old per-line grep missed a key whose value sat
// on the next line, so a fully bridge-enabled Product silently no-opped a security gate. Every other
// hub.json read in these gates already flattens with `tr -d '\n'` first.
test('ledger-guard: a hub.json with the flag split across lines still enforces (issue #186)', () => {
  const T = scaffoldRepo();
  const multiline = '{\n  "platform":\n    "github",\n  "bridge_enabled":\n    true\n}\n';
  seedLedgerOnBase(T, 'EP-x', {}, multiline);
  commit(T, 'sneaky', { 'epics/EP-x/.sdlc/approvals.json': '[{"status":"approved"}]\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /epics\/EP-x\/\.sdlc\/approvals\.json/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: the legacy `bridge` key still enforces when a platform is set', () => {
  const T = scaffoldRepo();
  seedLedgerOnBase(T, 'EP-x', {}, '{"platform":"gitlab","bridge":true}\n');
  commit(T, 'sneaky', { 'epics/EP-x/.sdlc/approvals.json': '[{"status":"approved"}]\n' });
  const r = runGate(LEDGER_GUARD, T);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /epics\/EP-x\/\.sdlc\/approvals\.json/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('ledger-guard: an unresolvable base ref FAILs closed (bridge on)', () => {
  const T = scaffoldRepo();
  enableVerified(T);
  commit(T, 'enable bridge', {});
  assert.equal(runGate(LEDGER_GUARD, T, ['origin/nope']).code, 1);
  fs.rmSync(T, { recursive: true, force: true });
});

// #351: one text in eleven gates, so every copy is run — a fix in one arm and not its twin fails here.
test('every gate that takes a base names the CI setting when the base is not found (#351)', () => {
  const T = scaffoldRepo();
  enableVerified(T);
  commit(T, 'enable bridge', {});
  const fix = 'check the code out with full history (GitHub: actions/checkout with fetch-depth: 0; GitLab: GIT_DEPTH: "0")';
  const gates = [
    [SPEC_LINK, 'spec-link'], [CONTRACT, 'contract-check'], [BACKFILL, 'backfill'], [LINEAGE, 'lineage-check'],
    [EPIC_OPEN, 'epic-open'], [DEBT, 'reconcile-debt'], [COMMIT_MSG, 'commit-message'], [PRODUCT_CHECKOUT, 'product-checkout'],
    [LEDGER_GUARD, 'ledger-guard'], [path.join(CHECKS, 'verified-commits.sh'), 'verified-commits'],
  ];
  for (const [script, tag] of gates) {
    const r = runGate(script, T, ['origin/nope'], { SDLC_PLATFORM: 'github' });
    assert.equal(r.code, 1, `${tag}: ${r.out}`);
    assert.ok(r.out.includes(`FAIL [${tag}]: base ref 'origin/nope' not found — ${fix}, and give a base that names a fetched branch (the first argument, or SDLC_BASE).`), `${tag}: ${r.out}`);
  }
  let member;
  try { member = execFileSync('node', [path.join(CHECKS, 'member-check.mjs'), 'origin/nope'], { cwd: T, env: GIT_ENV, stdio: 'pipe' }).toString(); }
  catch (e) { member = (e.stdout || '').toString() + (e.stderr || '').toString(); }
  assert.ok(member.includes(`FAIL [member-check]: cannot resolve the base ref origin/nope — ${fix}`), member);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- the gate-sync version pin (issue #163 suggestion 4) ----------
// The wired fragments used to run `yadflow@3`, floating on the major — so a release could change what
// a scheduled job does with nobody deciding to upgrade, which is how #163's churn bug reached Products
// that never opted into it. They now resolve an EXACT version at run time. The resolver cannot be
// stamped into the wired file: `fileAction` (cli/plan.mjs) compares the installed file against the
// shipped template by sha256, so an edited-in version would report `outdated` forever and be reverted
// by the next `yad check --fix`. It therefore reads committed files instead, and these tests EXECUTE
// the real block lifted out of each template rather than asserting on its text.
const GATE_SYNC_GITHUB = path.join(ROOT, 'skills/yad-product-bridge/templates/github/yad-gate-sync.yml');
const GATE_SYNC_GITLAB = path.join(ROOT, 'skills/yad-product-bridge/templates/gitlab/yad-gate-sync.gitlab-ci.yml');

// Pull every `# >>> yad-pin` … `# <<< yad-pin` block out of a YAML fragment and undo the block
// scalar's indentation, so what runs here is what the runner runs.
const pinBlocks = (file) => {
  const blocks = [];
  let cur = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.includes('>>> yad-pin')) { cur = []; continue; }
    if (line.includes('<<< yad-pin')) { blocks.push(cur); cur = null; continue; }
    if (cur) cur.push(line);
  }
  return blocks.map((b) => {
    const indent = Math.min(...b.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
    return b.map((l) => l.slice(indent)).join('\n');
  });
};

// `sh`, not `bash`: a GitLab runner falls back to it when the image ships no bash, so the block has to
// stay POSIX. Returns the resolved package version.
const resolvePin = (block, files = {}, env = {}) => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-pin-'));
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  for (const [rel, body] of Object.entries(files)) fs.writeFileSync(path.join(T, rel), body);
  fs.writeFileSync(path.join(T, 'pin.sh'), `${block}\nprintf 'RESOLVED=%s' "$YAD_PKG"\n`);
  const out = execFileSync('sh', ['pin.sh'], { cwd: T, env: { ...GIT_ENV, ...env }, stdio: 'pipe' }).toString();
  fs.rmSync(T, { recursive: true, force: true });
  return out.match(/RESOLVED=(.*)$/)?.[1];
};

test('gate-sync pin: every wired fragment carries the same resolver, and none floats on the major', () => {
  const gh = pinBlocks(GATE_SYNC_GITHUB);
  const gl = pinBlocks(GATE_SYNC_GITLAB);
  assert.equal(gh.length, 2, 'both GitHub jobs resolve a pin'); // mergesync + reconcile
  assert.equal(gl.length, 1, 'the GitLab job resolves one, reused across its script');
  assert.equal(gh[0], gh[1], 'the two GitHub copies must not drift apart');
  // Comments differ (each names its own platform's variable); the code must not.
  const code = (s) => s.replace(/^\s*#.*$/gm, '').replace(/\n+/g, '\n').trim();
  assert.equal(code(gh[0]), code(gl[0]), 'GitHub and GitLab must resolve the pin identically');

  for (const f of [GATE_SYNC_GITHUB, GATE_SYNC_GITLAB]) {
    const text = fs.readFileSync(f, 'utf8');
    // The floating invocation is what #163 asked to remove; `yadflow@${YAD_PKG}` is the only form left.
    assert.ok(!/npx[^\n]*yadflow@(3|\$\{YAD_VERSION:-3\})["\s]/.test(text), `${f} still floats on the major`);
    assert.ok(/npx -y -p "yadflow@\$\{YAD_PKG\}"/.test(text), `${f} does not run the resolved pin`);
  }
});

// #434: the GitHub reconcile job lists the merged PRs with their branches in ONE paginated GraphQL search
// (it made one `gh pr view` call per PR), and advances only the review/EP-* ones. This runs the real step
// with a stand-in gh and npx on the PATH.
// The `run: |` body of a step of the GitHub workflow, by its name; `run: |` may follow an `id:` or an `if:`.
const githubStep = (name) => {
  const lines = fs.readFileSync(GATE_SYNC_GITHUB, 'utf8').split('\n');
  const at = lines.findIndex((l) => l.includes(`- name: ${name}`));
  assert.ok(at > 0, `the step "${name}" is there`);
  const run = lines.findIndex((l, i) => i > at && /^\s+run: \|$/.test(l));
  assert.ok(run > at && run <= at + 3, `the step "${name}" has a \`run: |\` block`);
  const body = [];
  for (const l of lines.slice(run + 1)) { if (l.trim() && !/^ {10}/.test(l)) break; body.push(l.slice(10)); }
  return body.join('\n');
};
// The scheduled sync: the listing step, then the per-PR step, as one script (#733 split them around the cache lookup).
// `dir` moves its scratch files out of the shared /tmp, so two test runs on one machine cannot meet there.
const reconcileStep = (dir = os.tmpdir()) => `${githubStep('List recently-merged review PRs')}\n${githubStep('Reconcile recently-merged review PRs')}`
  .replaceAll('/tmp/', `${dir}/`);
test('#434 gate-sync reconcile: one paginated search gives number + branch; only review/EP-* PRs advance', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-reconcile-'));
  try {
    const bin = path.join(T, 'bin');
    fs.mkdirSync(bin);
    const log = path.join(T, 'calls');
    // gh applies --jq itself, so the stand-in prints what the jq filter would.
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nprintf 'gh %s\\n' "$*" >> "${log}"\ncase "$*" in\n  *"pr view"*) exit 3 ;;\n  "api graphql --paginate"*) printf '%s\\n' "\${GH_OUT}"; exit "\${GH_RC:-0}" ;;\nesac\nexit 4\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'npx'), `#!/bin/sh\nprintf 'npx %s\\n' "$*" >> "${log}"\nexit "\${NPX_RC:-0}"\n`, { mode: 0o755 });
    execFileSync('git', ['init', '-q', T]);
    fs.writeFileSync(path.join(T, 'step.sh'), reconcileStep(T));
    const run = (env) => {
      fs.rmSync(log, { force: true });
      const r = spawnSync('bash', ['step.sh'], { cwd: T, encoding: 'utf8', env: { ...GIT_ENV, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'acme/product', GITHUB_OUTPUT: path.join(T, 'out'), YAD_PKG: '4.9.0', ...env } });
      return { status: r.status, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
    };
    const ok = run({ GH_OUT: '12 review/EP-cart-ui\n13 feat/x\n14 review/EP-pay-arch' });
    assert.equal(ok.status, 0);
    assert.equal(ok.calls.length, 3, ok.calls.join('\n'));
    assert.match(ok.calls[0], /^gh api graphql --paginate -f query=query\(\$q: String!, \$endCursor: String\) \{ search\(query: \$q, type: ISSUE, first: 100, after: \$endCursor\) \{ pageInfo \{ hasNextPage endCursor \} nodes \{ \.\.\. on PullRequest \{ number headRefName updatedAt \} \} \} \} -f q=repo:acme\/product type:pr is:merged merged:>=\d{4}-\d\d-\d\d --jq /);
    assert.deepEqual(ok.calls.slice(1), [
      'npx -y -p yadflow@4.9.0 yad gate ci --branch review/EP-cart-ui --pr 12 --merged',
      'npx -y -p yadflow@4.9.0 yad gate ci --branch review/EP-pay-arch --pr 14 --merged',
    ]);
    assert.ok(!ok.calls.some((c) => c.includes('pr view')), 'no per-PR lookup');
    // The --jq filter itself, on one page of a real-shaped answer (a node that is not a PR comes back empty).
    const jqArg = reconcileStep().match(/--jq '([^']+)'/)?.[1];
    assert.ok(jqArg, 'the search has a --jq filter');
    const page = JSON.stringify({ data: { search: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ number: 12, headRefName: 'review/EP-a', updatedAt: '2026-12-01T10:00:00Z' }, {}, { number: 13, headRefName: 'feat/x', updatedAt: '2026-12-02T11:00:00Z' }] } } });
    const jq = spawnSync('jq', ['-r', jqArg], { input: page, encoding: 'utf8' });
    if (jq.error?.code !== 'ENOENT') assert.equal(jq.stdout, '12 review/EP-a 2026-12-01T10:00:00Z\n13 feat/x 2026-12-02T11:00:00Z\n', jq.stderr);
    // A failed search, or a failed advance, still turns the run red — after the other PRs are tried.
    assert.equal(run({ GH_OUT: '', GH_RC: '1' }).status, 1, 'search failed');
    const bad = run({ GH_OUT: '12 review/EP-cart-ui\n14 review/EP-pay-arch', NPX_RC: '1' });
    assert.equal(bad.status, 1);
    assert.equal(bad.calls.filter((c) => c.startsWith('npx')).length, 2, 'every PR is still tried');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// EP-reported-agent-flow-S04: a merged `skip/EP-…` or `unskip/EP-…` request goes through the same jobs as a review.
// The real steps run, with stand-ins for gh, glab and npx.
test('gate-sync: the GitHub merge and reconcile jobs run gate ci for skip/EP-* and unskip/EP-* request branches too', () => {
  const text = fs.readFileSync(GATE_SYNC_GITHUB, 'utf8');
  const guard = text.match(/mergesync:[\s\S]*?if: >\n([\s\S]*?)\n {4}runs-on:/)?.[1] ?? '';
  for (const kind of ['review/EP-', 'skip/EP-', 'unskip/EP-']) assert.ok(guard.includes(`startsWith(github.event.pull_request.head.ref, '${kind}')`), kind);
  assert.match(guard, /merged == true/, 'still only a merge');
  // The head ref still reaches the shell only through env:, never ${{ }} inside run:.
  const step = text.match(/- name: Advance the gate on merge[\s\S]*?--merged/)?.[0] ?? '';
  assert.match(step, /HEAD_REF: \$\{\{ github\.event\.pull_request\.head\.ref \}\}/);
  assert.match(step, /--branch "\$HEAD_REF"/);
  assert.doesNotMatch(step.slice(step.indexOf('run: |')), /\$\{\{/);

  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-reconcile-req-'));
  try {
    const bin = path.join(T, 'bin');
    fs.mkdirSync(bin);
    const log = path.join(T, 'calls');
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nprintf 'gh %s\\n' "$*" >> "${log}"\nprintf '%s\\n' "\${GH_OUT}"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'npx'), `#!/bin/sh\nprintf 'npx %s\\n' "$*" >> "${log}"\n`, { mode: 0o755 });
    execFileSync('git', ['init', '-q', T]);
    fs.writeFileSync(path.join(T, 'step.sh'), reconcileStep(T));
    const r = spawnSync('bash', ['step.sh'], { cwd: T, encoding: 'utf8', env: { ...GIT_ENV, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'acme/product', GITHUB_OUTPUT: path.join(T, 'out'), YAD_PKG: '4.15.0',
      GH_OUT: '12 review/EP-a/epic\n13 skip/EP-x/ui-design\n14 feat/x\n15 unskip/EP-x/ui-design\n16 reskip/EP-x/ui\n17 skipper/EP-x/ui' } });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n').filter((c) => c.startsWith('npx')), [
      'npx -y -p yadflow@4.15.0 yad gate ci --branch review/EP-a/epic --pr 12 --merged',
      'npx -y -p yadflow@4.15.0 yad gate ci --branch skip/EP-x/ui-design --pr 13 --merged',
      'npx -y -p yadflow@4.15.0 yad gate ci --branch unskip/EP-x/ui-design --pr 15 --merged',
    ]);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('gate-sync (GitLab): the merge rules, the sweep and the merge path take skip/EP-* and unskip/EP-*, through the same character list', () => {
  const text = fs.readFileSync(GATE_SYNC_GITLAB, 'utf8');
  const rules = text.split('\n').filter((l) => /CI_COMMIT_MESSAGE =~/.test(l));
  assert.equal(rules.length, 2, rules.join('\n'));
  for (const l of rules) assert.ok(l.includes('=~ /(review|skip|unskip)\\/EP-/'), l);
  // The merge path's extraction, run as the runner runs it.
  const line = text.split('\n').find((l) => l.includes('REVIEW_BRANCH="$(printf'))?.trim();
  assert.ok(line, 'the merge path extracts the branch');
  const extract = (msg) => spawnSync('sh', ['-c', `${line}\nprintf '%s' "$REVIEW_BRANCH"`], { encoding: 'utf8', env: { ...GIT_ENV, CI_COMMIT_MESSAGE: msg } }).stdout;
  assert.equal(extract("Merge branch 'unskip/EP-x/s' into 'main'"), 'unskip/EP-x/s', 'unskip is never cut to skip');
  assert.equal(extract("Merge branch 'skip/EP-x/ui-design' into 'main'"), 'skip/EP-x/ui-design');
  assert.equal(extract("Merge branch 'review/EP-x/epic' into 'main'"), 'review/EP-x/epic');
  assert.equal(extract("Merge branch 'skip/EP-x/u$(curl evil)' into 'main'"), 'skip/EP-x/u', 'the character list stops at the first unsafe character');
  assert.equal(extract('chore: nothing here'), '');
  // The sweep keeps all three prefixes, and only them.
  const jqArg = text.match(/jq -r '(\.\[\] \| select\(\.source_branch[^']+)'/)?.[1];
  assert.ok(jqArg, 'the sweep has a jq filter');
  for (const kind of ['review/EP-', 'skip/EP-', 'unskip/EP-']) assert.ok(jqArg.includes(`startswith("${kind}")`), kind);
  const u = '2026-12-01T10:00:00Z';
  const mrs = JSON.stringify([{ iid: 1, source_branch: 'review/EP-a/epic', updated_at: u }, { iid: 2, source_branch: 'skip/EP-x/ui', updated_at: u }, { iid: 3, source_branch: 'feat/x', updated_at: u }, { iid: 4, source_branch: 'unskip/EP-x/ui', updated_at: u }, { iid: 5, source_branch: 'reskip/EP-x/ui', updated_at: u }]);
  const jq = spawnSync('jq', ['-r', jqArg], { input: mrs, encoding: 'utf8' });
  if (jq.error?.code !== 'ENOENT') assert.equal(jq.stdout, `1 review/EP-a/epic ${u}\n2 skip/EP-x/ui ${u}\n4 unskip/EP-x/ui ${u}\n`, jq.stderr);
});

// The ledger guard looks at what a commit changes, never at the branch name: a request branch that changes the
// ledger fails it, as a review branch does, and the empty request commit `yad skip` makes passes.
test('ledger-guard: a skip/EP-* request that changes state.json fails; the empty request commit passes', () => {
  const T = scaffoldRepo();
  try {
    seedLedgerOnBase(T);
    git(T, 'checkout', '-q', '-B', 'skip/EP-x/ui-design');
    git(T, 'commit', '-q', '--allow-empty', '-m', 'chore(gate): skip ui-design in EP-x');
    const empty = runGate(LEDGER_GUARD, T);
    assert.equal(empty.code, 0, empty.out);
    commit(T, 'chore(gate): skip ui-design in EP-x', { 'epics/EP-x/.sdlc/state.json': '{"epicId":"EP-x","skipped":true}\n' });
    const bad = runGate(LEDGER_GUARD, T);
    assert.equal(bad.code, 1, bad.out);
    assert.match(bad.out, /FAIL \[ledger-guard\]/);
    assert.match(bad.out, /epics\/EP-x\/\.sdlc\/state\.json/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// #434: npx fetched the whole CLI on every gate-sync run. The GitHub reconcile job keeps ~/.npm/_cacache, keyed
// on the pin the job resolved (set in GITHUB_ENV by the step before); the GitLab job keeps it in the clone, keyed on
// every pin source (YAD_VERSION and the two pin files).
test('#434 gate-sync: npm download cache on the reconcile job and the GitLab job, keyed on the pin', () => {
  const gh = fs.readFileSync(GATE_SYNC_GITHUB, 'utf8');
  // Only the checked downloads (_cacache), never npx's installed tree, and no restore-keys: a job that can push
  // must not run code from a cache entry another key wrote.
  const steps = [...gh.matchAll(/echo "YAD_PKG=\$\{YAD_PKG\}" >> "\$GITHUB_ENV"\n(?: {6}#.*\n)* {6}- uses: actions\/cache@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}path: ~\/\.npm\/_cacache\n {10}key: yad-npx-\$\{\{ runner\.os \}\}-\$\{\{ env\.YAD_PKG \}\}\n(?! {10})/g)];
  assert.equal(steps.length, 1, 'reconcile restores the cache right after the pin');
  // The merge job runs in the PR's own cache scope, which that PR's runs can write: it keeps no cache.
  const merge = gh.slice(gh.indexOf('\n  mergesync:\n'), gh.indexOf('\n  reconcile:\n'));
  assert.ok(merge.includes('Advance the gate on merge'), 'mergesync job found');
  assert.doesNotMatch(merge, /uses: actions\/cache@/, 'mergesync keeps no cache');
  assert.ok(gh.indexOf(steps[0][0]) > gh.indexOf('\n  reconcile:\n'), 'the cache step is in reconcile');
  assert.doesNotMatch(gh, /^\s+restore-keys:/m, 'no fallback key');
  const gl = fs.readFileSync(GATE_SYNC_GITLAB, 'utf8');
  assert.match(gl, /\n {4}npm_config_cache: \$CI_PROJECT_DIR\/\.npm\n/);
  assert.doesNotMatch(gl, /^\s+fallback_keys:/m, 'no fallback key on GitLab either');
  assert.match(gl, /\n {2}cache:\n {4}- key:\n {8}prefix: yad-npx-\$YAD_VERSION\n {8}files: \[\.sdlc\/cli-version\.json, \.sdlc\/product\.json\]\n {6}paths: \[\.npm\/_cacache\/\]\n/);
});

// #733: the scheduled sync skips its per-PR runs when nothing changed since the last full run that succeeded —
// a fingerprint of today's date, the trunk's commit and the merged list (with each PR's last update), kept in
// the CI cache. The real steps run, with stand-ins for gh, glab and npx.
const NO_SHA256SUM = spawnSync('sha256sum', ['--version']).error && 'needs sha256sum';
test('#733 gate-sync (GitHub): the scheduled run looks its fingerprint up, and skips only on a full run that succeeded', { skip: NO_SHA256SUM }, () => {
  const gh = fs.readFileSync(GATE_SYNC_GITHUB, 'utf8');
  const job = gh.slice(gh.indexOf('\n  reconcile:\n'));
  // The lookup downloads nothing and reads the key from the listing; the per-PR step and the save follow it.
  assert.match(job, /\n {6}- uses: actions\/cache\/restore@[0-9a-f]{40} # v[\d.]+\n {8}id: seen\n {8}if: steps\.list\.outputs\.fp != '' && github\.event_name == 'schedule'\n {8}with:\n {10}path: \/tmp\/yad-gate-sync-seen\n {10}key: yad-gate-sync-seen-\$\{\{ steps\.list\.outputs\.fp \}\}\n {10}lookup-only: true\n/);
  assert.match(job, /- name: Reconcile recently-merged review PRs\n {8}if: steps\.seen\.outputs\.cache-hit != 'true'\n/);
  assert.match(job, /\n {6}- uses: actions\/cache\/save@[0-9a-f]{40} # v[\d.]+\n {8}if: success\(\) && steps\.list\.outputs\.fp != '' && steps\.seen\.outputs\.cache-hit != 'true'\n {8}with:\n {10}path: \/tmp\/yad-gate-sync-seen\n {10}key: yad-gate-sync-seen-\$\{\{ steps\.list\.outputs\.fp \}\}\n/);
  assert.ok(job.indexOf('id: list') < job.indexOf('id: seen') && job.indexOf('id: seen') < job.indexOf('- name: Reconcile recently-merged') && job.indexOf('- name: Reconcile recently-merged') < job.indexOf('actions/cache/save@'), 'list, look up, sync, save');
  // Nothing from an expression reaches a shell.
  for (const name of ['List recently-merged review PRs', 'Reconcile recently-merged review PRs']) assert.doesNotMatch(githubStep(name), /\$\{\{/, name);
  // The merge job is untouched: no fingerprint, no cache.
  const merge = gh.slice(gh.indexOf('\n  mergesync:\n'), gh.indexOf('\n  reconcile:\n'));
  assert.doesNotMatch(merge, /yad-gate-sync-seen|actions\/cache/);

  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-733gh-'));
  try {
    const bin = path.join(T, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nprintf '%s\\n' "\${GH_OUT}"\nexit "\${GH_RC:-0}"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'npx'), `#!/bin/sh\nexit "\${NPX_RC:-0}"\n`, { mode: 0o755 });
    execFileSync('git', ['init', '-q', T]);
    execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'one'], { cwd: T, env: { ...process.env, ...GIT_ENV } });
    fs.writeFileSync(path.join(T, 'step.sh'), reconcileStep(T));
    const out = path.join(T, 'out');
    const run = (env) => {
      fs.rmSync(out, { force: true });
      fs.rmSync(path.join(T, 'yad-gate-sync-seen'), { force: true });
      const r = spawnSync('bash', ['step.sh'], { cwd: T, encoding: 'utf8', env: { ...GIT_ENV, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'acme/product', GITHUB_OUTPUT: out, YAD_PKG: '4.15.0', ...env } });
      const fp = (fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '').match(/^fp=([0-9a-f]{64})$/m)?.[1] ?? null;
      return { status: r.status, fp, seen: fs.existsSync(path.join(T, 'yad-gate-sync-seen')) };
    };
    const list = '12 review/EP-a/epic 2026-12-01T10:00:00Z\n13 feat/x 2026-12-01T11:00:00Z';
    const a = run({ GH_OUT: list });
    assert.equal(a.status, 0);
    assert.ok(a.fp, 'a fingerprint for the lookup');
    assert.ok(a.seen, 'a full run that succeeded is marked, for the save');
    assert.equal(run({ GH_OUT: list.split('\n').reverse().join('\n') }).fp, a.fp, 'the order of the search does not matter');
    assert.notEqual(run({ GH_OUT: list.replace('10:00:00Z', '10:05:00Z') }).fp, a.fp, 'a review updated since changes it');
    assert.notEqual(run({ GH_OUT: `${list}\n14 review/EP-b/epic 2026-12-01T12:00:00Z` }).fp, a.fp, 'a newly merged review changes it');
    assert.notEqual(run({ GH_OUT: list, YAD_PKG: '4.15.1' }).fp, a.fp, 'another yadflow version changes it');
    execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'two'], { cwd: T, env: { ...process.env, ...GIT_ENV } });
    assert.notEqual(run({ GH_OUT: list }).fp, a.fp, 'a new trunk commit changes it');
    // A failed search: no fingerprint (so no lookup can skip), a red run, nothing marked.
    const failed = run({ GH_OUT: '', GH_RC: '1' });
    assert.deepEqual(failed, { status: 1, fp: null, seen: false });
    // A failed sync: a red run, nothing marked, so the next run tries again.
    const bad = run({ GH_OUT: list, NPX_RC: '1' });
    assert.equal(bad.status, 1);
    assert.equal(bad.seen, false);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// GitHub often starts a scheduled run hours late, so a merge run that failed could leave a merged review
// unrecorded for most of a day. The reconcile job also runs by hand (workflow_dispatch), and a run by hand
// is always a full one: the fingerprint lookup that lets a scheduled run skip is for the schedule only.
test('gate-sync (GitHub): the reconcile job runs by hand too, always in full; the merge job does not', () => {
  const gh = fs.readFileSync(GATE_SYNC_GITHUB, 'utf8');
  const on = gh.slice(gh.indexOf('\non:\n'), gh.indexOf('\npermissions:'));
  assert.match(on, /\n {2}pull_request:\n {4}types: \[closed\]\n/);
  assert.match(on, /\n {2}schedule:\n {4}- cron: "[^"]+"\n/);
  assert.match(on, /\n {2}workflow_dispatch:\n/);
  assert.doesNotMatch(on, /workflow_dispatch:\n {4}inputs:/, 'no inputs: nothing typed by hand reaches the job');
  const merge = gh.slice(gh.indexOf('\n  mergesync:\n'), gh.indexOf('\n  reconcile:\n'));
  assert.match(merge, /github\.event_name == 'pull_request' &&/, 'the merge job keeps to merged PRs');
  const job = gh.slice(gh.indexOf('\n  reconcile:\n'));
  assert.match(job, /\n {4}if: github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'\n/);
  assert.match(job, /\n {8}id: seen\n {8}if: steps\.list\.outputs\.fp != '' && github\.event_name == 'schedule'\n/, 'only a scheduled run may skip');
});

// The GitLab job's script block that holds the sweep, as the runner runs it.
const gitlabSweepBlock = () => {
  const lines = fs.readFileSync(GATE_SYNC_GITLAB, 'utf8').split('\n');
  const at = lines.findIndex((l, i) => /^\s+rc=0$/.test(l) && /^\s+- \|$/.test(lines[i - 1]) && /SCHEDULED SWEEP|"schedule"/.test(lines[i + 1] || ''));
  assert.ok(at > 0, 'the sweep block is there');
  const indent = lines[at].match(/^ */)[0];
  const body = [];
  for (let i = at; i < lines.length && (lines[i].startsWith(indent) || !lines[i].trim()); i++) body.push(lines[i].slice(indent.length));
  return body.join('\n');
};

test('#733 gate-sync (GitLab): the sweep skips when its fingerprint matches the last full run, and a cache keeps it per branch', { skip: (spawnSync('jq', ['--version']).error && 'needs jq') || NO_SHA256SUM }, () => {
  const gl = fs.readFileSync(GATE_SYNC_GITLAB, 'utf8');
  assert.match(gl, /\n {4}- key: yad-gate-sync-seen-\$CI_COMMIT_REF_SLUG\n {6}paths: \[\.yad-gate-sync\/\]\n/);
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-733gl-'));
  try {
    const bin = path.join(T, 'bin');
    const log = path.join(T, 'calls');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'glab'), `#!/bin/sh\nprintf '%s\\n' "\${GLAB_OUT}"\nexit "\${GLAB_RC:-0}"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'npx'), `#!/bin/sh\nprintf 'npx %s\\n' "$*" >> "${log}"\nexit "\${NPX_RC:-0}"\n`, { mode: 0o755 });
    const repo = path.join(T, 'repo');
    execFileSync('git', ['init', '-q', '-b', 'main', repo]);
    const commit = (m) => {
      execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', m], { cwd: repo, env: { ...process.env, ...GIT_ENV } });
      execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: repo });
    };
    commit('one');
    fs.writeFileSync(path.join(T, 'sweep.sh'), gitlabSweepBlock());
    const run = (env) => {
      fs.rmSync(log, { force: true });
      const r = spawnSync('sh', [path.join(T, 'sweep.sh')], { cwd: repo, encoding: 'utf8', env: { ...GIT_ENV, PATH: `${bin}:${process.env.PATH}`, CI_PIPELINE_SOURCE: 'schedule', YAD_SYNC_BRANCH: 'main', YAD_PKG: '4.15.0', ...env } });
      return { status: r.status, out: r.stdout, synced: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').length : 0 };
    };
    const seen = path.join(repo, '.yad-gate-sync/seen');
    const mrs = (u) => JSON.stringify([{ iid: 7, source_branch: 'review/EP-a/epic', updated_at: u }, { iid: 8, source_branch: 'feat/x', updated_at: u }]);
    // No cache yet: a full sweep, then its fingerprint is kept.
    const first = run({ GLAB_OUT: mrs('2026-12-01T10:00:00Z') });
    assert.equal(first.status, 0, first.out);
    assert.equal(first.synced, 1);
    assert.ok(fs.existsSync(seen), 'the fingerprint is kept for the cache');
    // Nothing changed: skipped, and the log says so.
    const quiet = run({ GLAB_OUT: mrs('2026-12-01T10:00:00Z') });
    assert.equal(quiet.status, 0);
    assert.equal(quiet.synced, 0);
    assert.match(quiet.out, /nothing changed since the last full run this hour/);
    assert.equal(run({ GLAB_OUT: mrs('2026-12-01T10:00:00Z'), YAD_PKG: '4.15.1' }).synced, 1, 'another yadflow version');
    // An MR updated since, or a new trunk commit: a full sweep.
    assert.equal(run({ GLAB_OUT: mrs('2026-12-01T10:05:00Z') }).synced, 1);
    commit('two');
    assert.equal(run({ GLAB_OUT: mrs('2026-12-01T10:05:00Z') }).synced, 1);
    // A fingerprint from another hour never matches this one's.
    fs.writeFileSync(seen, `${execFileSync('sh', ['-c', `{ echo 2000-01-01T00; echo 4.15.0; git rev-parse origin/main; printf '%s\\n' '7 review/EP-a/epic 2026-12-01T10:05:00Z' | sort; } | sha256sum | cut -d' ' -f1`], { cwd: repo, encoding: 'utf8' }).trim()}\n`);
    assert.equal(run({ GLAB_OUT: mrs('2026-12-01T10:05:00Z') }).synced, 1, 'an earlier hour\'s fingerprint');
    // A failed sync keeps the old fingerprint, so the next sweep tries again; a failed listing never skips.
    const before = fs.readFileSync(seen, 'utf8');
    const bad = run({ GLAB_OUT: mrs('2026-12-01T10:09:00Z'), NPX_RC: '1' });
    assert.equal(bad.status, 1);
    assert.equal(fs.readFileSync(seen, 'utf8'), before);
    assert.equal(run({ GLAB_OUT: mrs('2026-12-01T10:05:00Z'), GLAB_RC: '1' }).status, 1, 'a failed listing is red, not skipped');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// Issue #327: on GitLab the runner installs LFS git hooks into an LFS Product's clone, and node:20 has
// no git-lfs, so the job's own `git checkout` (and the push of the advance) failed. The job now fetches
// a pinned git-lfs first — only for a Product that uses LFS. This runs the real block from the fragment,
// with stand-in curl/tar/install on a PATH holding only them plus git and grep, so a developer's own
// git-lfs cannot hide the check.
const lfsBlock = () => {
  const lines = fs.readFileSync(GATE_SYNC_GITLAB, 'utf8').split('\n');
  const at = lines.findIndex((l) => /^\s+GIT_LFS_VERSION=/.test(l));
  assert.ok(at > 0 && /^\s+- \|$/.test(lines[at - 1]), 'the git-lfs step is its own `- |` block');
  const indent = lines[at].match(/^ */)[0];
  const body = [];
  for (let i = at; i < lines.length && (lines[i].startsWith(indent) || !lines[i].trim()); i++) body.push(lines[i].slice(indent.length));
  return body.join('\n');
};
const runLfsBlock = ({ hook, filter, attributes, globalFilter, hasLfs, badSum } = {}) => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-lfs-'));
  try {
    const repo = path.join(T, 'repo');
    const bin = path.join(T, 'bin');
    const mark = path.join(T, 'mark');
    fs.mkdirSync(bin);
    // A global git config of its own, so a developer's `git lfs install` (or an init template holding LFS
    // hooks) cannot leak in — or, when asked, so one that has LFS set globally proves it does not count.
    const globalConfig = path.join(T, 'gitconfig');
    fs.writeFileSync(globalConfig, globalFilter ? '[filter "lfs"]\n\tprocess = git-lfs filter-process\n\trequired = true\n' : '');
    const env = { ...GIT_ENV, GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1' };
    execFileSync('git', ['init', '-q', repo], { stdio: 'pipe', env });
    if (hook) fs.writeFileSync(path.join(repo, '.git/hooks/post-checkout'), '#!/bin/sh\ncommand -v git-lfs >/dev/null 2>&1 || { echo "git-lfs was not found on your path" >&2; exit 2; }\ngit lfs post-checkout "$@"\n');
    if (filter) git(repo, 'config', 'filter.lfs.process', 'git-lfs filter-process');
    if (attributes) fs.writeFileSync(path.join(repo, '.gitattributes'), '*.png filter=lfs diff=lfs merge=lfs -text\n');
    for (const tool of ['git', 'grep']) {
      const real = execFileSync('sh', ['-c', `command -v ${tool}`]).toString().trim();
      fs.symlinkSync(fs.realpathSync(real), path.join(bin, tool));
    }
    const stub = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    stub('curl', `echo "curl $*" >> "${mark}"`);
    stub('sha256sum', `IFS= read -r line; echo "sha256sum $* $line" >> "${mark}"${badSum ? '; exit 1' : ''}`);
    stub('tar', `echo "tar $*" >> "${mark}"`);
    stub('install', `echo "install $*" >> "${mark}"`);
    if (hasLfs) stub('git-lfs', 'exit 0');
    // `set -e`, as GitLab runs every script: a failed checksum must stop the job.
    const r = spawnSync('/bin/sh', ['-c', `set -e\n${lfsBlock()}`], { cwd: repo, env: { ...env, PATH: bin }, stdio: 'pipe' });
    return { status: r.status, did: fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8') : '' };
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
};

test('#327 gate-sync on GitLab: fetches a pinned git-lfs before checkout, only for an LFS Product', () => {
  const text = fs.readFileSync(GATE_SYNC_GITLAB, 'utf8');
  const version = text.match(/^\s+GIT_LFS_VERSION=(\d+\.\d+\.\d+)$/m);
  assert.ok(version, 'git-lfs is pinned to an exact release');
  assert.ok(text.indexOf('GIT_LFS_VERSION=') < text.search(/^\s+- git checkout /m), 'installed before the first checkout');

  const sum = text.match(/^\s+GIT_LFS_SHA256=([0-9a-f]{64})$/m);
  assert.ok(sum, 'the download is checked against a pinned SHA-256');
  const none = { status: 0, did: '' };
  assert.deepEqual(runLfsBlock(), none, 'a Product without LFS downloads nothing');
  assert.deepEqual(runLfsBlock({ globalFilter: true }), none, 'a global LFS setting is not the Product using LFS');
  for (const lfs of [{ hook: true }, { filter: true }, { attributes: true }]) {
    const { status, did } = runLfsBlock(lfs);
    assert.equal(status, 0, JSON.stringify(lfs));
    assert.deepEqual(did.trim().split('\n').map((l) => l.split(' ')[0]), ['curl', 'sha256sum', 'tar', 'install'], 'checked before it is unpacked');
    assert.match(did, new RegExp(`curl -fsSL https://github\\.com/git-lfs/git-lfs/releases/download/v${version[1]}/git-lfs-linux-amd64-v${version[1]}\\.tar\\.gz`), JSON.stringify(lfs));
    assert.match(did, new RegExp(`^sha256sum -c - ${sum[1]}  /tmp/git-lfs\\.tar\\.gz$`, 'm'), JSON.stringify(lfs));
    assert.match(did, /^install -m 0755 .*\/git-lfs \/usr\/local\/bin\/git-lfs$/m, JSON.stringify(lfs));
  }
  const bad = runLfsBlock({ hook: true, badSum: true });
  assert.notEqual(bad.status, 0, 'a checksum that does not match fails the job');
  assert.match(bad.did, /^sha256sum /m, 'and it is the checksum that failed it');
  assert.doesNotMatch(bad.did, /^(tar|install) /m, 'and nothing is unpacked or installed');
  assert.deepEqual(runLfsBlock({ hook: true, filter: true, hasLfs: true }), none, 'an image that has git-lfs downloads nothing');
});

// #431 — glab and jq are checked against a pinned SHA-256 before they are installed, like git-lfs (#327).
// The job holds SDLC_GATE_TOKEN, so a swapped download would run beside a token that can push the default branch.
const toolBlock = (first) => {
  const lines = fs.readFileSync(GATE_SYNC_GITLAB, 'utf8').split('\n');
  const at = lines.findIndex((l) => new RegExp(`^\\s+${first}=`).test(l));
  assert.ok(at > 0 && /^\s+- \|$/.test(lines[at - 1]), `the ${first} step is its own \`- |\` block`);
  const indent = lines[at].match(/^ */)[0];
  const body = [];
  for (let i = at; i < lines.length && (lines[i].startsWith(indent) || !lines[i].trim()); i++) body.push(lines[i].slice(indent.length));
  return body.join('\n');
};
const runToolBlock = (first, { badSum } = {}) => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-431-'));
  try {
    const bin = path.join(T, 'bin');
    const mark = path.join(T, 'mark');
    fs.mkdirSync(bin);
    const stub = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    stub('curl', `echo "curl $*" >> "${mark}"`);
    stub('sha256sum', `IFS= read -r line; echo "sha256sum $* $line" >> "${mark}"${badSum ? '; exit 1' : ''}`);
    for (const t of ['dpkg', 'install']) stub(t, `echo "${t} $*" >> "${mark}"`);
    // `set -e`, as GitLab runs every script: a failed checksum must stop the job.
    const r = spawnSync('/bin/sh', ['-c', `set -e\n${toolBlock(first)}`], { cwd: T, env: { PATH: bin }, stdio: 'pipe' });
    return { status: r.status, did: fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8') : '' };
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
};

test('#431 gate-sync on GitLab: glab and jq are checked against a pinned SHA-256 before they are installed', () => {
  const text = fs.readFileSync(GATE_SYNC_GITLAB, 'utf8');
  const tools = [
    { tool: 'GLAB', file: '/tmp/glab.deb', url: (v) => `https://gitlab.com/gitlab-org/cli/-/releases/v${v}/downloads/glab_${v}_linux_amd64.deb`, last: 'dpkg -i /tmp/glab.deb' },
    { tool: 'JQ', file: '/tmp/jq', url: (v) => `https://github.com/jqlang/jq/releases/download/jq-${v}/jq-linux-amd64`, last: 'install -m 0755 /tmp/jq /usr/local/bin/jq' },
  ];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  for (const { tool, file, url, last } of tools) {
    const version = text.match(new RegExp(`^\\s+${tool}_VERSION=(\\d+\\.\\d+\\.\\d+)$`, 'm'));
    assert.ok(version, `${tool} is pinned to an exact release`);
    const sum = text.match(new RegExp(`^\\s+${tool}_SHA256=([0-9a-f]{64})$`, 'm'));
    assert.ok(sum, `${tool}: the download is checked against a pinned SHA-256`);
    const { status, did } = runToolBlock(`${tool}_VERSION`);
    assert.equal(status, 0, tool);
    const steps = did.trim().split('\n');
    assert.deepEqual(steps.map((l) => l.split(' ')[0]), ['curl', 'sha256sum', last.split(' ')[0]], `${tool}: checked before it is installed`);
    assert.equal(steps[0], `curl -fsSL ${url(version[1])} -o ${file}`, tool);
    assert.equal(steps[1], `sha256sum -c - ${sum[1]}  ${file}`, tool);
    assert.equal(steps[2], last, tool);
    const bad = runToolBlock(`${tool}_VERSION`, { badSum: true });
    assert.notEqual(bad.status, 0, `${tool}: a checksum that does not match fails the job`);
    assert.match(bad.did, /^sha256sum /m, `${tool}: and it is the checksum that failed it`);
    assert.doesNotMatch(bad.did, new RegExp(`^${esc(last.split(' ')[0])} `, 'm'), `${tool}: and nothing is installed`);
  }
  // Every download in the file — a future one too — is checked before anything else touches it.
  const code = text.split('\n').filter((l) => !/^\s*#/.test(l));
  // Any curl or wget not written as `curl … -o <file>` is refused here, so a download piped to a shell or
  // saved another way cannot slip past the check below.
  for (const l of code.filter((x) => /\b(curl|wget)\b/.test(x))) {
    assert.match(l, /\bcurl -fsSL "[^"]+" -o \/tmp\/\S+$/, `a download is saved to /tmp with -o, then checked: ${l.trim()}`);
  }
  const downloads = code.map((l, i) => [l.match(/\bcurl\b.*\s-o\s+(\S+)/), i]).filter(([m]) => m);
  assert.equal(downloads.length, 3, 'glab, jq and git-lfs');
  for (const [[, out], i] of downloads) {
    const next = code.slice(i + 1).find((l) => l.includes(out));
    assert.match(next || '', new RegExp(`\\| sha256sum -c -$`), `${out}: the next line that uses it is its checksum check`);
  }
});

// The major a fragment ships with: the one `YAD_MAJOR=<n>` literal in its pin block. Read from the
// block, never written into these tests, so they hold at every major rather than being edited at each.
const pinMajor = (block) => {
  const found = block.match(/^YAD_MAJOR=(\d+)$/m);
  assert.ok(found, 'the pin block names its major in one `YAD_MAJOR=<n>` line');
  return Number(found[1]);
};

test('gate-sync pin: every copy of the resolver ships ONE major, and uses it in all three places', () => {
  const blocks = [...pinBlocks(GATE_SYNC_GITHUB), ...pinBlocks(GATE_SYNC_GITLAB)];
  const majors = new Set(blocks.map(pinMajor));
  assert.equal(majors.size, 1, `the fragments disagree about their major: ${[...majors].join(', ')}`);
  for (const block of blocks) {
    // A literal major anywhere else in the CODE is the drift this line exists to stop — the 3 that
    // stayed behind for 4.0. Comments may name versions; code reads `$YAD_MAJOR`.
    const code = block.replace(/^\s*#.*$/gm, '');
    assert.equal((code.match(/YAD_MAJOR=\d+/g) || []).length, 1, 'one literal');
    assert.doesNotMatch(code, /\^\d+\\\./, 'the check reads $YAD_MAJOR, not a number');
    assert.doesNotMatch(code, /:-\d+\}/, 'the fallback reads $YAD_MAJOR, not a number');
  }
  // What the release publishes is the other half — scripts/pin-major-check.sh, tested below.
});

// The guard a release runs: the fragments must ship the major that release publishes. Run against a
// throwaway git repo per case, because the answer comes from tags and commit messages.
test('pin-major-check: the fragments must carry the major the release will publish', () => {
  const run = ({ tag, commits, major }) => {
    const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-pin-major-'));
    try {
      const git = (...a) => execFileSync('git', a, { cwd: T, env: GIT_ENV, stdio: 'pipe' });
      git('init', '-q');
      // A throwaway repo: never sign with the developer's key, and a signed-tag setting would turn a
      // plain `git tag` into an annotated one that demands a message.
      for (const [k, v] of [['user.name', 'alice'], ['user.email', 'alice@corp.io'], ['commit.gpgsign', 'false'], ['tag.gpgsign', 'false']]) git('config', k, v);
      releaseToolsInto(T);
      fs.copyFileSync(path.join(ROOT, 'scripts/pin-major-check.sh'), path.join(T, 'scripts/pin-major-check.sh'));
      for (const rel of ['skills/yad-product-bridge/templates/github/yad-gate-sync.yml', 'skills/yad-product-bridge/templates/gitlab/yad-gate-sync.gitlab-ci.yml']) {
        fs.mkdirSync(path.dirname(path.join(T, rel)), { recursive: true });
        fs.writeFileSync(path.join(T, rel), `steps:\n  - run: |\n      # >>> yad-pin\n      YAD_MAJOR=${major}\n      # <<< yad-pin\n`);
      }
      fs.writeFileSync(path.join(T, '.gitignore'), 'node_modules\n');
      git('add', '-A');
      git('commit', '-qm', 'chore: base');
      if (tag) git('tag', tag);
      for (const msg of commits) git('commit', '-q', '--allow-empty', '-m', msg);
      const r = spawnSync('bash', ['scripts/pin-major-check.sh'], { cwd: T, env: GIT_ENV });
      return { code: r.status, out: r.stdout.toString() + r.stderr.toString() };
    } finally { fs.rmSync(T, { recursive: true, force: true }); }
  };
  // What counts as breaking is semantic-release's call (the `angular` preset here), not a pattern of
  // ours: a footer is a major, and so is an indented one; a `feat!:` subject on its own is no release.
  const breaking = ['feat(x): a shape change\n\nBREAKING CHANGE: the files move'];
  const footer = ['feat(x): a change\n\n  BREAKING CHANGE: an indented footer counts too'];
  const bangOnly = ['feat(x)!: a subject the preset does not read as breaking'];
  assert.equal(run({ tag: 'v3.18.1', commits: bangOnly, major: 3 }).code, 0, 'no major, so the fragments stay on 3');
  assert.equal(run({ tag: 'v3.18.1', commits: bangOnly, major: 4 }).code, 1, 'and 4 would reject every 3.x stamp');

  // A breaking change on top of a stable or a minor prerelease publishes the NEXT major.
  assert.equal(run({ tag: 'v3.18.1', commits: breaking, major: 4 }).code, 0);
  assert.equal(run({ tag: 'v3.19.0-next.2', commits: footer, major: 4 }).code, 0);
  const stale = run({ tag: 'v3.19.0-next.2', commits: breaking, major: 3 });
  assert.equal(stale.code, 1, 'the 3 left behind for 4.0 — the bug this guard exists for');
  assert.match(stale.out, /publishes 4\.x.*carry YAD_MAJOR=3/s);
  // A major prerelease already IS the bump: another breaking commit on `next` is 4.0.0-next.N+1, not 5.
  assert.equal(run({ tag: 'v4.0.0-next.1', commits: breaking, major: 4 }).code, 0);
  assert.equal(run({ tag: 'v4.0.0-next.1', commits: breaking, major: 5 }).code, 1);
  // No breaking change: the major stays.
  assert.equal(run({ tag: 'v3.18.1', commits: ['fix(x): a fix'], major: 3 }).code, 0);
  assert.equal(run({ tag: 'v3.18.1', commits: ['fix(x): a fix'], major: 4 }).code, 1);
  // No tag yet: nothing to compare against.
  assert.equal(run({ tag: null, commits: breaking, major: 4 }).code, 0);
});

// Both behaviour tests below run twice: on the block as shipped, and on the same block with its
// `YAD_MAJOR` rewritten to 9 — a major no release uses. A major written into the block as a literal
// anywhere (a fallback of `"4"`, a message saying `4.x`) then fails here, whatever its spelling, rather
// than only the patterns a test happened to think of.
const pinVariants = () => {
  const [shipped] = pinBlocks(GATE_SYNC_GITLAB);
  return [shipped, shipped.replace(/^YAD_MAJOR=\d+$/m, 'YAD_MAJOR=9')];
};

test('gate-sync pin: resolves in precedence order, and refuses a pin it cannot trust', () => {
  for (const block of pinVariants()) {
  const M = pinMajor(block);
  const legacy = (v) => ({ '.sdlc/hub.json': `{"gate_sync_version":"${v}"}` });
  const stamp = (v) => ({ '.sdlc/cli-version.json': `{"version":"${v}"}` });

  // 4. nothing committed to read → the floating major
  assert.equal(resolvePin(block), String(M));
  // 3. the version that wired the Product
  assert.equal(resolvePin(block, stamp(`${M}.15.3`)), `${M}.15.3`);
  // 2. the explicit Product pin outranks it
  assert.equal(resolvePin(block, { ...stamp(`${M}.15.3`), ...legacy(`${M}.14.0`) }), `${M}.14.0`);
  // 1. the platform variable outranks both, verbatim — the operator's escape hatch, including
  //    downgrading across majors, which the file sources are not allowed to do.
  assert.equal(resolvePin(block, legacy(`${M}.14.0`), { YAD_VERSION: '2.1.0' }), '2.1.0');

  // A stamp from a different major is the realistic failure: `.sdlc/cli-version.json` is written by
  // whichever CLI last ran `yad check --fix`, and a long-untouched project can still say 1.0.2 — a
  // version with no `yad gate ci` at all. Skip it, do not run it.
  assert.equal(resolvePin(block, { ...legacy('1.0.2'), ...stamp(`${M}.15.3`) }), `${M}.15.3`);
  assert.equal(resolvePin(block, { ...legacy('1.0.2'), ...stamp('1.0.2') }), String(M));
  // The previous major is the case a new major creates: a Product pinned `gate_sync_version` to a 3.x
  // before `yad update` brought it a 4.x fragment. Running that 3.x against a project on a newer file
  // shape is exactly what the check is for — skip it for the stamp `yad update` wrote beside it.
  assert.equal(resolvePin(block, { ...legacy(`${M - 1}.19.0`), ...stamp(`${M}.0.0`) }), `${M}.0.0`);
  assert.equal(resolvePin(block, { ...legacy(`${M + 1}.0.0`), ...stamp(`${M}.0.0`) }), `${M}.0.0`, 'nor a newer major');
  // Not a version at all → never reaches `npx -p "yadflow@$V"` on a runner holding a push token.
  assert.equal(resolvePin(block, legacy(`${M}.1.0;curl evil`)), String(M));
  assert.equal(resolvePin(block, legacy('latest')), String(M));
  // Prereleases are legitimate exact versions — a `next`-channel Product's stamp is one; a key split
  // across lines still reads (the #161 idiom).
  assert.equal(resolvePin(block, stamp(`${M}.0.0-next.1`)), `${M}.0.0-next.1`);
  assert.equal(resolvePin(block, legacy(`${M}.16.0-rc.1`)), `${M}.16.0-rc.1`);
  assert.equal(resolvePin(block, { '.sdlc/hub.json': `{\n "gate_sync_version":\n  "${M}.15.9"\n}` }), `${M}.15.9`);
  // E122: the Product settings are read under the new name first; the old one only when it is absent.
  const product = (v) => ({ '.sdlc/product.json': v === null ? '{}' : `{"gate_sync_version":"${v}"}` });
  assert.equal(resolvePin(block, { ...legacy(`${M}.14.0`), ...product(`${M}.13.0`) }), `${M}.13.0`, 'product.json wins');
  assert.equal(resolvePin(block, { ...legacy(`${M}.14.0`), ...product(null), ...stamp(`${M}.15.3`) }), `${M}.15.3`, 'a product.json with no pin is not a fall-through to hub.json');
  assert.equal(resolvePin(block, product(`${M}.13.0`)), `${M}.13.0`);
  }
});

test('gate-sync pin: a skipped pin and a floating major both say so on stderr, and nothing in the message runs', () => {
  for (const block of pinVariants()) {
  const M = pinMajor(block);
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-pin-msg-'));
  try {
    fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
    fs.mkdirSync(path.join(T, 'bin'));
    // A `yad` on PATH that leaves a mark: a message that command-substitutes it would run it.
    fs.writeFileSync(path.join(T, 'bin/yad'), `#!/bin/sh\ntouch "${path.join(T, 'RAN')}"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(T, '.sdlc/hub.json'), `{"gate_sync_version":"${M - 1}.19.0"}`);
    fs.writeFileSync(path.join(T, 'pin.sh'), `${block}\n`);
    const r = spawnSync('sh', ['pin.sh'], { cwd: T, env: { ...GIT_ENV, PATH: `${path.join(T, 'bin')}:${process.env.PATH}` } });
    const err = r.stderr.toString();
    assert.match(err, new RegExp(`ignoring pin '${M - 1}\\.19\\.0' — not an exact ${M}\\.x release`));
    assert.match(err, new RegExp(`no exact pin resolved — floating on yadflow@${M}`));
    assert.equal(fs.existsSync(path.join(T, 'RAN')), false, 'the message printed a command; it did not run one');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
  }
});

// The harness hook scripts (hooks/*.mjs) are tested in cli/test-hooks.mjs, which runs on Windows too (E113).

// ---------------------------------------------------------------------------------------------
// scripts/shape-guide-check.sh — rule 7: a file-shape change ships WITH its migration guide
// ---------------------------------------------------------------------------------------------
// The gate the release check leans on (E106). It compares the SCHEMA_VERSION in the tree against the
// one in the last release tag, so the tests build a scratch repo with a tag rather than mutating this
// one: the whole point is what happens when the number moves, and it must not move here to find out.
const SHAPE_GUIDE = path.join(ROOT, 'scripts/shape-guide-check.sh');

// A repo shaped like this one as far as the script is concerned: a manifest that exports
// SCHEMA_VERSION, and a `v*` tag holding an earlier copy of it.
// `breaking` says how the change after the tag is committed, because that is what semantic-release
// reads to decide major vs minor: 'footer' = a BREAKING CHANGE: trailer, 'subject' = a `feat!:`
// subject, false = an ordinary commit that would cut a minor.
// The script asks semantic-release's own analyzer (scripts/release-type.mjs), so the scratch repo gets
// that helper and this repo's installed node_modules beside it.
function releaseToolsInto(T) {
  fs.mkdirSync(path.join(T, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'scripts/release-type.mjs'), path.join(T, 'scripts/release-type.mjs'));
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(T, 'node_modules'), 'dir');
  fs.writeFileSync(path.join(T, '.gitignore'), 'node_modules\n');
}
function shapeRepo({ tagged, current, guides = [], breaking = 'footer' }) {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-shape-guide-'));
  fs.mkdirSync(path.join(T, 'cli'), { recursive: true });
  releaseToolsInto(T);
  fs.copyFileSync(SHAPE_GUIDE, path.join(T, 'scripts/shape-guide-check.sh'));
  const manifest = (v) => (v === null
    ? 'export const VERSION = "0.0.0";\n'            // pre-E13: no SCHEMA_VERSION at all
    : `export const SCHEMA_VERSION = ${v};\n`);
  git(T, 'init', '-q');
  git(T, 'config', 'user.name', 'shape');
  git(T, 'config', 'user.email', 'shape@local');
  fs.writeFileSync(path.join(T, 'cli/manifest.mjs'), manifest(tagged));
  git(T, 'add', '-A');
  git(T, 'commit', '-qm', 'released');
  git(T, 'tag', '-a', 'v1.0.0', '-m', 'v1.0.0'); // annotated, as semantic-release tags
  fs.writeFileSync(path.join(T, 'cli/manifest.mjs'), manifest(current));
  for (const g of guides) {
    fs.mkdirSync(path.join(T, 'docs/migrations'), { recursive: true });
    fs.writeFileSync(path.join(T, 'docs/migrations', g), '# guide\n');
  }
  // Commit it, so `git log <tag>..HEAD` has something to read. Leaving it in the working tree would
  // make every repo look like "no commits since the release", which is not a state a release is cut from.
  git(T, 'add', '-A');
  // --allow-empty: several of these repos deliberately change nothing after the tag, and a commit
  // that refuses to exist would make the harness, not the script, decide the outcome.
  if (breaking === 'footer') git(T, 'commit', '-q', '--allow-empty', '-m', 'feat: move the shape', '-m', 'BREAKING CHANGE: files change shape; yad migrate handles it');
  else if (breaking === 'subject') git(T, 'commit', '-q', '--allow-empty', '-m', 'feat!: move the shape');
  else git(T, 'commit', '-q', '--allow-empty', '-m', 'feat: move the shape');
  return T;
}
const runShapeGuide = (T) => spawnSync('bash', [path.join(T, 'scripts/shape-guide-check.sh')], { cwd: T, encoding: 'utf8', env: GIT_ENV });

test('shape guide: an unchanged shape needs no guide', () => {
  const T = shapeRepo({ tagged: 1, current: 1 });
  const r = runShapeGuide(T);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /file shape unchanged/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('shape guide: a shape that moved WITHOUT its guide blocks the release', () => {
  const T = shapeRepo({ tagged: 1, current: 2 });
  const r = runShapeGuide(T);
  assert.equal(r.status, 1, 'a shape change with no migration guide must not be releasable');
  assert.match(r.stderr, /docs\/migrations\/shape-2\.md/, 'the missing file is named');
  assert.match(r.stderr, /ships WITH its migration guide/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('shape guide: a shape that moved WITH its guide passes', () => {
  const T = shapeRepo({ tagged: 1, current: 2, guides: ['shape-2.md'] });
  const r = runShapeGuide(T);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /file shape moved 1 -> 2/);
  fs.rmSync(T, { recursive: true, force: true });
});

// A shape change is a breaking change, and the version has to say so — `crossesMajor`
// (cli/update-notice.mjs) shows the "run yad migrate first" banner ONLY on a major. Shape 2 shipped
// as 3.19.0-next because no commit declared a break and nothing checked; these are that check.
test('shape guide: a moved shape with NO declared breaking change blocks the release', () => {
  const T = shapeRepo({ tagged: 1, current: 2, guides: ['shape-2.md'], breaking: false });
  const r = runShapeGuide(T);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /must ship as a major/);
  assert.match(r.stderr, /never told\s+their files need migrating|files need migrating/);
  fs.rmSync(T, { recursive: true, force: true });
});

// This test used to say the opposite — "a `feat!:` subject declares the break just as well as a
// footer" — and it was checking the script against itself. This repo's semantic-release uses the
// `angular` preset, which reads a `feat!:` subject on its own as NO release at all. So a shape moved in
// a commit like that shipped as a minor with this check green. The script now asks the real analyzer.
test('shape guide: a `feat!:` subject ALONE is not a major to semantic-release, so it blocks the release', () => {
  const T = shapeRepo({ tagged: 1, current: 2, guides: ['shape-2.md'], breaking: 'subject' });
  const r = runShapeGuide(T);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /reads the commits since v1\.0\.0 as a none release/);
  assert.match(r.stderr, /`feat!:` subject on its own does NOT count/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('shape guide: an UNCHANGED shape needs no breaking change — only a moved one does', () => {
  const T = shapeRepo({ tagged: 2, current: 2, breaking: false });
  const r = runShapeGuide(T);
  assert.equal(r.status, 0, r.stderr);
  fs.rmSync(T, { recursive: true, force: true });
});

test('shape guide: skipping a shape needs a guide for EVERY step, not just the last', () => {
  // A user can be sitting on any released shape, so 1 → 3 has to explain 2 as well.
  const T = shapeRepo({ tagged: 1, current: 3, guides: ['shape-3.md'] });
  const r = runShapeGuide(T);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /shape-2\.md/, 'the intermediate step is still required');
  assert.doesNotMatch(r.stderr, /shape-3\.md/, 'the one that exists is not reported missing');
  fs.rmSync(T, { recursive: true, force: true });
});

test('shape guide: a release from BEFORE the stamp existed counts as shape 1', () => {
  // v3.17.3 has no SCHEMA_VERSION in its manifest. That is not a missing value — everything the
  // engine wrote then was shape 1 by rule 1, so moving to 2 still needs a guide.
  const T = shapeRepo({ tagged: null, current: 2 });
  const r = runShapeGuide(T);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /moved from 1 to 2/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('shape guide: a shape that went DOWN is refused — a release may add, never remove', () => {
  const T = shapeRepo({ tagged: 2, current: 1 });
  const r = runShapeGuide(T);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /went DOWN/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('shape guide: a stable release beats a pre-release tag on the same commit', () => {
  // Git's version sort ranks v4.0.0-next.2 ABOVE v4.0.0, so picking the "last" tag by name would
  // compare against the pre-release once the `next` channel is in use. The nearest REACHABLE tag is
  // what "the last release" means; this pins that the two do not agree and the right one wins.
  const T = shapeRepo({ tagged: 1, current: 1 });
  git(T, 'tag', '-a', 'v4.0.0-next.2', '-m', 'v4.0.0-next.2');   // a pre-release of the SAME commit
  git(T, 'tag', '-a', 'v4.0.0', '-m', 'v4.0.0');                 // …then the stable it became
  const byName = execFileSync('git', ['tag', '--list', 'v*', '--sort=-v:refname'], { cwd: T, encoding: 'utf8' }).split('\n')[0];
  assert.equal(byName, 'v4.0.0-next.2', 'name sorting really does prefer the pre-release');
  const r = runShapeGuide(T);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /next\.2/, 'the pre-release is not what this release is measured against');
  fs.rmSync(T, { recursive: true, force: true });
});

test('shape guide: with no release tag at all, this shape is the baseline', () => {
  const T = shapeRepo({ tagged: 1, current: 1 });
  git(T, 'tag', '-d', 'v1.0.0');
  const r = runShapeGuide(T);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /baseline/);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---- the work-item type, read in two languages (E21) ---------------------------------------------

// `lineage-check.sh` runs inside the user's repository with no Node, so it re-implements the type
// reader that lives in cli/epic-state.mjs. Two readers is two ways to drift, and the drift here is
// not loud: a bash copy that disagreed would either demand a parent for work that has none, or —
// far worse — stop demanding one for a defect, which is the whole point of the gate.
//
// The table covers the six frontmatter shapes a real epic.md can be in mid-rename: old name only,
// new name only, both agreeing, both disagreeing, neither, and a value nobody defined. It does NOT
// cover quoted scalars (`kind: "feature"`) or a trailing `# comment` — both readers keep those
// verbatim, so the two still agree, and neither is a shape the skills tell anyone to write. The
// comment case is pinned from the other side, in cli/test-threads.mjs, which reads the templates
// themselves back and refuses one carrying a comment.
test('lineage-check: the bash type reader and workItemType agree on every epic.md shape', async () => {
  const { workItemType, isGenesisType } = await import('./epic-state.mjs');
  const T = scaffoldRepo();
  const productConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
  git(productConfig, 'init', '-q');
  const variants = [
    ['old name only', { kind: 'change' }],
    ['new name only', { type: 'change' }],
    ['both, agreeing', { kind: 'defect', type: 'defect' }],
    ['both, disagreeing — the OLD one wins', { kind: 'defect', type: 'feature' }],
    ['neither — a genesis by default', {}],
    ['old name only, feature', { kind: 'feature' }],
    ['new name only, feature', { type: 'feature' }],
    ['old name only, chore', { kind: 'chore' }],
    ['new name only, chore', { type: 'chore' }],
    ['a type nobody defined', { kind: 'improvement' }],
  ];
  try {
    for (const [name, fm] of variants) {
      fs.rmSync(path.join(productConfig, 'epics'), { recursive: true, force: true });
      // No `parent:`, so the gate PASSES exactly when it reads the type as a genesis one.
      seedProductEpic(productConfig, 'EP-demo', { fm });
      linkedCommit(T, productConfig);
      const r = runGate(LINEAGE, T, ['main']);
      const bashSaysGenesis = /genesis \w+ epic/.test(r.out);
      assert.equal(bashSaysGenesis, isGenesisType(workItemType(fm)), `${name}: bash and JS disagree — ${r.out}`);
      git(T, 'reset', '-q', '--hard', 'main');
    }
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
    fs.rmSync(productConfig, { recursive: true, force: true });
  }
});

test('lineage-check: a chore with no parent PASSES, a defect with no parent FAILS', () => {
  const T = scaffoldRepo();
  const productConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hub-'));
  git(productConfig, 'init', '-q');
  try {
    seedProductEpic(productConfig, 'EP-demo', { fm: { type: 'chore' } });
    linkedCommit(T, productConfig);
    const okRun = runGate(LINEAGE, T, ['main']);
    assert.equal(okRun.code, 0, okRun.out);
    assert.match(okRun.out, /genesis chore epic/);

    git(T, 'reset', '-q', '--hard', 'main');
    fs.rmSync(path.join(productConfig, 'epics'), { recursive: true, force: true });
    seedProductEpic(productConfig, 'EP-demo', { fm: { type: 'defect' } });
    linkedCommit(T, productConfig);
    const bad = runGate(LINEAGE, T, ['main']);
    assert.equal(bad.code, 1, bad.out);
    assert.match(bad.out, /is type:defect but declares no 'parent:' — a change-epic must thread to its predecessor\. Add parent: <the epic it changes> to epics\/EP-demo\/epic\.md in the Product, through its review PR \(the yad-change skill writes it\); `yad thread` lists the threads\./);

    // A parent the Product does not have (#351): which field to fix, or what to merge first.
    git(T, 'reset', '-q', '--hard', 'main');
    fs.rmSync(path.join(productConfig, 'epics'), { recursive: true, force: true });
    seedProductEpic(productConfig, 'EP-demo', { fm: { type: 'defect', parent: 'EP-gone' } });
    linkedCommit(T, productConfig);
    const orphan = runGate(LINEAGE, T, ['main']);
    assert.equal(orphan.code, 1, orphan.out);
    assert.match(orphan.out, /threads to 'EP-gone', but epics\/EP-gone\/ does not exist in the Product \(orphan thread\)\. Fix parent: in epics\/EP-demo\/epic\.md to an epic the Product has, or merge EP-gone's Shape review PRs into the Product's default branch first\./);
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
    fs.rmSync(productConfig, { recursive: true, force: true });
  }
});

// ---------- E75: the Foundation's ledger lives in foundation/, and is guarded the same way ----------

// The Product level's ledger on `main`, so the branch that follows MUTATES it rather than seeding it.
const seedFoundationOnBase = (T) => {
  git(T, 'checkout', '-q', 'main');
  enableVerified(T);
  commit(T, 'seed foundation ledger', {
    'foundation/scope.md': '# scope\n',
    'foundation/.sdlc/state.json': '{"epicId":"EP-foundation","kind":"foundation"}\n',
    'foundation/.sdlc/approvals.json': '[]\n',
  });
  git(T, 'checkout', '-q', '-B', 'feature');
};

test('ledger-guard: a non-bot commit mutating the Foundation ledger FAILS (E75)', () => {
  for (const file of ['foundation/.sdlc/approvals.json', 'foundation/.sdlc/state.json', 'foundation/reviews/foundation.md', 'foundation/sub/.sdlc/state.json']) {
    const T = scaffoldRepo();
    try {
      seedFoundationOnBase(T);
      commit(T, 'sneaky', { [file]: '[{"status":"approved"}]\n' });
      const r = runGate(LEDGER_GUARD, T);
      assert.equal(r.code, 1, `${file}\n${r.out}`);
      assert.ok(r.out.includes(file), `${file} named in:\n${r.out}`);
    } finally { fs.rmSync(T, { recursive: true, force: true }); }
  }
});

test('ledger-guard: seeding a NEW Foundation PASSES, and its sections are the author\'s to edit (E75)', () => {
  const T = scaffoldRepo();
  try {
    enableVerified(T);
    commit(T, 'enable verified', {});
    commit(T, 'review: foundation', {
      'foundation/purpose.md': '# purpose\n',
      'foundation/.sdlc/state.json': '{"epicId":"EP-foundation","kind":"foundation"}\n',
      'foundation/.sdlc/approvals.json': '[]\n',
    });
    const r = runGate(LEDGER_GUARD, T);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /foundation has no ledger on main — new epic/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }

  const S = scaffoldRepo();
  try {
    seedFoundationOnBase(S);
    // A section, and a file whose NAME merely ends like a guarded folder: neither is the ledger.
    commit(S, 'review: foundation', { 'foundation/scope.md': '# a better scope\n', 'foundation/notes.sdlc': 'x\n' });
    const r = runGate(LEDGER_GUARD, S);
    assert.equal(r.code, 0, r.out);
  } finally { fs.rmSync(S, { recursive: true, force: true }); }
});

test('ledger-guard: the 3.18.1 copy committed in a user\'s repo does NOT guard foundation/ — the gap `yad update` closes', () => {
  // Pinned rather than hidden. A verified Product that upgrades the CLI but has not refreshed its wired
  // checks runs this copy, which only knows `epics/`. `yad doctor` warns about exactly that state; this
  // test is what keeps the warning honest — if the old script ever started guarding the folder, the
  // warning would be wrong.
  const T = scaffoldRepo();
  const prev = path.join(T, 'ledger-guard-v3.sh');
  try {
    fs.writeFileSync(prev, fs.readFileSync(path.join(ROOT, 'cli/fixtures/ledger-guard-v3.18.1.sh')), { mode: 0o755 });
    seedFoundationOnBase(T);
    commit(T, 'sneaky', { 'foundation/.sdlc/approvals.json': '[{"status":"approved"}]\n' });
    assert.equal(runGate(prev, T).code, 0, 'the old guard lets a Foundation ledger edit through');
    assert.equal(runGate(LEDGER_GUARD, T).code, 1, 'the current one does not');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('pr-title / pr-template gates: a Foundation change on a non-review head is an artifact change too (E75)', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-prt-foundation-'));
  try {
    const changed = path.join(T, 'changed.txt');
    fs.writeFileSync(changed, 'foundation/scope.md\n');
    const title = runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/sneak', '--changed', changed, 'chore: sneak in a scope']);
    assert.equal(title.code, 1, title.out);
    assert.match(title.out, /foundation\/\*\*/);
    // The fix names the Foundation's own review branch (#385).
    assert.match(title.out, / \(review\/EP-foundation\/foundation for foundation\/\), and run yad open-pr from it,/);
    const body = path.join(T, 'body.md');
    fs.writeFileSync(body, '## Summary\nx\n');
    const tpl = runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/sneak', '--changed', changed, body]);
    assert.equal(tpl.code, 1, tpl.out);
    assert.match(tpl.out, /Shape artifacts/);
    assert.match(tpl.out, / \(review\/EP-foundation\/foundation for foundation\/\), and run yad open-pr from it,/);
    // The legitimate path is unchanged: a review/EP-* head carries it.
    assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'review/EP-foundation/foundation', '--changed', changed, 'review: foundation/ (EP-foundation)']).code, 0);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('ledger-guard: a Foundation ledger added beside an on-base EP-discovery is a MUTATION, not a seed (E75)', () => {
  // The review finding this pins. A verified Product still on the old spelling cannot be converted by
  // `yad migrate`, so a human commit is the only way a Foundation appears there — and before this rule
  // the carve-out waved it through as "new epic", after which `yad next` read that hand-written ledger
  // as the product level.
  const T = scaffoldRepo();
  try {
    seedLedgerOnBase(T, 'EP-discovery');
    commit(T, 'review: foundation', {
      'foundation/.sdlc/state.json': '{"epicId":"EP-foundation","kind":"foundation","currentStep":"foundation-done"}\n',
      'foundation/.sdlc/approvals.json': '[{"status":"approved"}]\n',
    });
    const r = runGate(LEDGER_GUARD, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /foundation\/\.sdlc\/state\.json/);
    assert.doesNotMatch(r.out, /new epic, its seed is exempt/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('ledger-guard: the mirror — an EP-discovery ledger added beside an on-base Foundation is a MUTATION too (E75)', () => {
  const T = scaffoldRepo();
  try {
    seedFoundationOnBase(T);
    commit(T, 'review: discovery', {
      'epics/EP-discovery/.sdlc/state.json': '{"epicId":"EP-discovery","kind":"discovery","currentStep":"discovery-done"}\n',
      'epics/EP-discovery/.sdlc/approvals.json': '[{"status":"approved"}]\n',
    });
    const r = runGate(LEDGER_GUARD, T);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /epics\/EP-discovery\/\.sdlc\/state\.json/);
    assert.doesNotMatch(r.out, /new epic, its seed is exempt/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---------- risk-map-check.sh (E65) ----------
// The PR check for a code repo's `.sdlc/risk-map`. Warnings only — it exits 0 on every map, readable or
// not. Its rules have a twin in cli/riskmap.mjs; the last test runs both over the same repos.
const RISK_MAP = path.join(CHECKS, 'risk-map-check.sh');
const MAP_OK = '# yad-risk-map v1\n./ low confirmed\n.sdlc/ low confirmed\nsrc/ low confirmed\nsrc/payments/ high confirmed\n';
const warnings = (out) => out.split('\n').filter((l) => l.startsWith('WARN [risk-map] '))
  .map((l) => l.slice('WARN [risk-map] '.length).replace(/:[\s\S]*$/, ''));

test('risk-map check: a repo with no map gets one note and passes', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: x', { 'src/a.js': 'x' });
  const r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /has no \.sdlc\/risk-map/);
  assert.deepEqual(warnings(r.out), []);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map check: asks only about what THIS change touches, and never fails', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': `${MAP_OK}docs/ unset\nsrc/catalog/ low guessed\n`, 'docs/a.md': 'x', 'src/catalog/list.js': 'x', 'src/payments/charge.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  // A change inside a confirmed directory: nothing to say.
  commit(T, 'feat: charge', { 'src/payments/charge.js': 'y' });
  let r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(warnings(r.out), []);
  assert.match(r.out, /every file this change touches has a confirmed level/);
  // A new top-level directory, a guessed line and an unset line touched, and the map edited.
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'feat: more', {
    'tools/x.sh': 'x', 'src/catalog/list.js': 'y', 'docs/a.md': 'y',
    '.sdlc/risk-map': `${MAP_OK}docs/ unset\nsrc/catalog/ low guessed\n# edited\n`,
  });
  r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, 'advisory: a stale map never blocks a merge');
  assert.deepEqual(warnings(r.out), ['unset docs/', 'guessed src/catalog/', 'uncovered tools/', 'map-edited .sdlc/risk-map']);
  assert.match(r.out, /4 warning\(s\) — advisory/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map check: a deleted directory leaves a dead line, and a deleted file is not asked about', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': `${MAP_OK}legacy/ medium confirmed\n`, 'legacy/old.js': 'x', 'src/a.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  git(T, 'rm', '-q', 'legacy/old.js', 'a.txt');
  git(T, 'commit', '-q', '-m', 'chore: drop legacy');
  const r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, r.out);
  // Dead lines come in map order: `./` lost its only root file, `src/payments/` never had one.
  assert.deepEqual(warnings(r.out), ['dead ./', 'dead src/payments/', 'dead legacy/']);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map check: an unresolvable base still checks the map\'s own lines, and passes', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': 'src/ high maybe\nsrc/a/ low confirmed # by @alice\n', 'src/a/x.js': 'x' });
  const r = runGate(RISK_MAP, T, ['origin/nowhere']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /base ref 'origin\/nowhere' not found, or shares no history with HEAD .* checking the map's own lines only/);
  assert.deepEqual(warnings(r.out), ['header', 'unreadable line 1', 'names line 2']);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map check: a map written for a newer version is not read, and says so', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': '# yad-risk-map v2\nnot: a line\n', 'src/a.js': 'x' });
  const r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(warnings(r.out), ['version v2']);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map check: bash and cli/riskmap.mjs report the same findings, in the same order', async () => {
  const { parseRiskMap, riskMapFindings } = await import('./riskmap.mjs');
  const MAPS = [
    '',
    '\n\n',
    MAP_OK,
    '# yad-risk-map v1\n',
    '# yad-risk-map v3\nsrc/ high confirmed\n',
    'src/ low confirmed\n',
    '   # yad-risk-map v1\nsrc/ low confirmed\n',
    '#yad-risk-map   v1  \r\nsrc/  high\tconfirmed  # ok\r\n./ low guessed\r\n',
    '# yad-risk-map v0\nsrc/ high confirmed\n',          // v0 is not v1 — JS once read it as a version, awk as false
    '# yad-risk-map v0001\nsrc/ high guessed\n',          // leading zeros: v1
    `# yad-risk-map v${'9'.repeat(30)}\n`,                 // a huge version prints as written in both
    '# yad-risk-map v1\n@types/ low confirmed\napp/ medium guessed\napp/api/ high confirmed # ask @org/team\n',
    '# yad-risk-map v1\nq"uote/ low confirmed\ncaf\u00e9/ high guessed\n',   // a line for a name git would quote: `dead` reads the file list
    '# yad-risk-map v1\nsrc/ low guessed\u2028\n\fdocs/ low confirmed\nlib/ low confirmed\u00a0\n',   // wider whitespace than space/tab
    '# yad-risk-map v1\n#tmp/ low confirmed\n',
    [
      '# yad-risk-map v1',
      '# owner @alice',
      'src/payments/ high confirmed # ask @bob',
      'src/catalog/ low guessed',
      'c#/ low confirmed#glued',
      'docs/ unset',
      'docs/\tunset\tguessed',
      'lib/ unset confirmed',
      'lib/ unset maybe',
      'bad high confirmed',
      '/abs/ high confirmed',
      'a/../b/ high confirmed',
      './x/ high confirmed',
      'a//b/ high confirmed',
      'glob/**/ high confirmed',
      'back\\slash/ high confirmed',
      'src/ High confirmed',
      'src/ high',
      'one',
      'a/ b/ c/ d/',
      'gone/ medium confirmed',
      'deep/er/ high guessed',
      '.github/ high confirmed',
      'user@corp.io/ low confirmed',
    ].join('\n'),
  ];
  const TREE = {
    'README.md': 'x', 'src/index.js': 'x', 'src/payments/charge.js': 'x', 'src/payments/refunds/r.js': 'x',
    'src/catalog/list.js': 'x', 'src/new/thing.js': 'x', 'c#/x.cs': 'x', 'docs/a.md': 'x', 'deep/er/x.js': 'x',
    'deep/other/y.js': 'x', 'deep/z.js': 'x', 'tools/bin/run.sh': 'x', '.github/workflows/ci.yml': 'x', 'weird name/a b.txt': 'x',
    // Names git would quote without -z, names a map line cannot hold, and a directory that is not a person.
    'q"uote/x.js': 'x', 'back\\slash/x.js': 'x', 'tab\tdir/x.js': 'x', 'app/[slug]/page.tsx': 'x', 'app/api/r.ts': 'x',
    '@types/x.d.ts': 'x', '#tmp/x': 'x', 'caf\u00e9/x.js': 'x',
    // S04: an escape and a C1 control (U+009B) in a folder name — both checks must read them the same way.
    ...(process.platform === 'win32' ? {} : { 'es\u001bc/x.js': 'x', 'c1\u009bctl/x.js': 'x' }),
  };
  for (const [i, map] of MAPS.entries()) {
    const T = scaffoldRepo();
    git(T, 'rm', '-q', 'a.txt');
    git(T, 'commit', '-q', '-m', 'chore: empty base');
    git(T, 'branch', '-q', '-f', 'main');
    commit(T, 'feat: tree', { ...TREE, '.sdlc/risk-map': map });
    const r = runGate(RISK_MAP, T);
    assert.equal(r.code, 0, `map #${i}: ${r.out}`);
    const files = git(T, 'ls-files', '-z').toString().split('\0').filter(Boolean);
    const changed = git(T, 'diff', '--name-only', '-z', '--diff-filter=ACMRT', 'main...HEAD').toString().split('\0').filter(Boolean);
    const js = riskMapFindings(parseRiskMap(map), { files, changed }).map((f) => (f.target ? `${f.code} ${f.target}` : f.code));
    assert.deepEqual(warnings(r.out), js, `map #${i} — bash and JS disagree`);
    // And one change that touches a subset, so the "only what this change touches" half is compared too.
    git(T, 'branch', '-q', '-f', 'main');
    commit(T, 'feat: some', { 'src/catalog/list.js': 'y', 'deep/z.js': 'y', 'tools/bin/run.sh': 'y' });
    const r2 = runGate(RISK_MAP, T);
    const changed2 = ['deep/z.js', 'src/catalog/list.js', 'tools/bin/run.sh'];
    const js2 = riskMapFindings(parseRiskMap(map), { files, changed: changed2 }).map((f) => (f.target ? `${f.code} ${f.target}` : f.code));
    assert.deepEqual(warnings(r2.out), js2, `map #${i}, partial change — bash and JS disagree`);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('risk-map check is wired on both platforms, and the map it reads never is', async () => {
  const { REPO_WIRING } = await import('./manifest.mjs');
  assert.ok(REPO_WIRING.common.some((w) => w.dest === 'checks/risk-map-check.sh' && w.exec));
  const all = Object.values(REPO_WIRING).flat();
  assert.ok(!all.some((w) => /risk-map$/.test(w.dest)), 'the map is the team\'s file — `yad update` must never own it');
  for (const f of ['skills/yad-checks/templates/github/yad-checks.yml', 'skills/yad-checks/templates/gitlab/yad-checks.gitlab-ci.yml']) {
    assert.match(fs.readFileSync(path.join(ROOT, f), 'utf8'), /bash "\$YAD_CHECKS\/risk-map-check\.sh" "origin\//, f);
  }
});

test('risk-map check: a PR that DELETES the map warns, it is not read as "no map"', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/a.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  git(T, 'rm', '-q', '.sdlc/risk-map');
  git(T, 'commit', '-q', '-m', 'chore: drop the map');
  const r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(warnings(r.out), ['map-edited .sdlc/risk-map']);
  assert.match(r.out, /deletes the risk map/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map check: a base that moved on is not blamed on this change (the range starts where the branch left)', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': `${MAP_OK}docs/ low guessed\n`, 'src/a.js': 'x', 'src/payments/c.js': 'x', 'docs/a.md': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  // main moves on: touches a guessed line and edits the map.
  git(T, 'checkout', '-q', 'main');
  commit(T, 'docs: more', { 'docs/b.md': 'x', '.sdlc/risk-map': `${MAP_OK}docs/ low guessed\n# main's note\n` });
  git(T, 'checkout', '-q', 'feature');
  commit(T, 'feat: src only', { 'src/a.js': 'y' });
  const r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(warnings(r.out), [], 'only src/ changed on this branch');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map check: outside a git repo it still exits 0', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-nogit-'));
  fs.mkdirSync(path.join(T, '.sdlc'));
  fs.writeFileSync(path.join(T, '.sdlc/risk-map'), MAP_OK);
  const r = runGate(RISK_MAP, T, ['main'], { GIT_CEILING_DIRECTORIES: path.dirname(T) });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /not inside a git repo/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map check: a base with no shared history (a shallow clone) exits 0 and checks the map\'s own lines', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  for (let i = 0; i < 4; i++) commit(T, `feat: ${i}`, { 'src/a.js': String(i) });
  const C = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-shallow-'));
  execFileSync('git', ['clone', '-q', '--depth', '2', '--no-single-branch', `file://${T}`, C], { stdio: 'pipe', env: GIT_ENV });
  git(C, 'checkout', '-q', 'feature');
  const r = runGate(RISK_MAP, C, ['origin/main']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /shares no history with HEAD/);
  fs.rmSync(T, { recursive: true, force: true });
  fs.rmSync(C, { recursive: true, force: true });
});

test('risk-map check: deleting the map warns among many deletions, and when it is renamed away', () => {
  const T = scaffoldRepo();
  const many = Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`.sdlc/old/f-${String(i).padStart(5, '0')}-with-a-longer-name.txt`, 'x']));
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x', ...many });
  git(T, 'branch', '-q', '-f', 'main');
  git(T, 'rm', '-q', '-r', '.sdlc');
  git(T, 'commit', '-q', '-m', 'chore: drop .sdlc');
  let r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(warnings(r.out), ['map-edited .sdlc/risk-map'], 'a pipe cut short by grep -q once lost this');
  git(T, 'reset', '-q', '--hard', 'main');
  git(T, 'mv', '.sdlc/risk-map', '.sdlc/risk-map.old');
  git(T, 'commit', '-q', '-m', 'chore: rename the map away');
  r = runGate(RISK_MAP, T);
  assert.deepEqual(warnings(r.out), ['map-edited .sdlc/risk-map'], 'a rename away is a delete of the map');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map check: only the map itself counts as deleted — not a folder of that name — and a symlink or a move away does', () => {
  // A folder `.sdlc/risk-map/` deleted: the pathspec matches files under it, but it was never the map.
  let T = scaffoldRepo();
  commit(T, 'chore: odd folder', { '.sdlc/risk-map/x': 'x', 'src/a.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  git(T, 'rm', '-q', '-r', '.sdlc/risk-map');
  git(T, 'commit', '-q', '-m', 'chore: drop it');
  let r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(warnings(r.out), []);
  fs.rmSync(T, { recursive: true, force: true });
  // The map replaced by a symlink that points nowhere, and the map moved into such a folder.
  for (const how of ['symlink', 'move']) {
    T = scaffoldRepo();
    commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x' });
    git(T, 'branch', '-q', '-f', 'main');
    if (how === 'symlink') {
      fs.rmSync(path.join(T, '.sdlc/risk-map'));
      fs.symlinkSync('nowhere', path.join(T, '.sdlc/risk-map'));
    } else {
      const content = fs.readFileSync(path.join(T, '.sdlc/risk-map'));
      fs.rmSync(path.join(T, '.sdlc/risk-map'));
      fs.mkdirSync(path.join(T, '.sdlc/risk-map'));
      fs.writeFileSync(path.join(T, '.sdlc/risk-map/x'), content);
    }
    git(T, 'add', '-A');
    git(T, 'commit', '-q', '-m', `chore: ${how}`);
    r = runGate(RISK_MAP, T);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(warnings(r.out), ['map-edited .sdlc/risk-map'], how);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('risk-map check: a path that is not valid UTF-8 never makes it exit non-zero, whatever the locale', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  // A byte 0xFF in a path cannot travel through a JS string, so bash writes it into the index.
  execFileSync('bash', ['-c', 'blob="$(git hash-object -w --stdin </dev/null)"; git update-index --add --cacheinfo "100644,$blob,$(printf "bad\\377/x")"; git commit -q -m "chore: odd name"'],
    { cwd: T, stdio: 'pipe', env: GIT_ENV });
  for (const locale of ['en_US.UTF-8', 'C.UTF-8', 'C']) {
    const r = runGate(RISK_MAP, T, ['main'], { LANG: locale, LC_ALL: locale });
    assert.equal(r.code, 0, `${locale}: ${r.out}`);
    assert.match(r.out, /PASS \[risk-map\]/, locale);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- E66: escalate by count ----------
// The risk-map check also COUNTS: a change touching a directory the BASE branch's map marks `high` adds
// the high step. Reported on every PR, never enforced (E72). `--level` is the machine form risk-route.sh
// reads; cli/riskmap.mjs `changeLevel` is its twin.
const countLine = (out) => (out.split('\n').find((l) => l.startsWith('COUNT [risk-map]: ')) || '');

test('risk-map count: read from the BASE — a PR that lowers its own map still asks for the extra approver', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x', 'src/a.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'feat: pay, and call payments low', {
    'src/payments/c.js': 'y',
    '.sdlc/risk-map': '# yad-risk-map v1\n./ low confirmed\n.sdlc/ low confirmed\nsrc/ low confirmed\n',
  });
  const r = runGate(RISK_MAP, T);
  assert.equal(r.code, 0, r.out);
  assert.match(countLine(r.out), /^COUNT \[risk-map\]: 2 approvers = base 1 \+ high risk 1 \(high on main: src\/payments\/\) — reported, not enforced: branch protection holds the merge\.$/);
  assert.ok(warnings(r.out).includes('map-edited .sdlc/risk-map'), 'E65\'s warnings still read the change\'s own map');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map count: guessed counts, medium is reported only, unset and uncovered add nothing, deletions count', () => {
  const T = scaffoldRepo();
  const map = '# yad-risk-map v1\n./ low confirmed\nsrc/ low confirmed\nsrc/payments/ high guessed\nsrc/catalog/ medium confirmed\ndocs/ unset\n';
  commit(T, 'chore: map', { '.sdlc/risk-map': map, 'src/payments/c.js': 'x', 'src/catalog/l.js': 'x', 'docs/a.md': 'x', 'src/a.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'docs: only unset and uncovered', { 'docs/a.md': 'y', 'tools/x.sh': 'x' });
  let r = runGate(RISK_MAP, T);
  assert.match(countLine(r.out), /^COUNT \[risk-map\]: 1 approver = base 1 — nothing this change touches is high on main\.$/, 'never counted as high');
  commit(T, 'feat: catalog', { 'src/catalog/l.js': 'y' });
  r = runGate(RISK_MAP, T);
  assert.match(countLine(r.out), /^COUNT \[risk-map\]: 1 approver = base 1/);
  assert.match(r.out, /\n {2}medium on main \(reported only, adds nothing\): src\/catalog\/\n/);
  git(T, 'rm', '-q', 'src/payments/c.js');
  git(T, 'commit', '-q', '-m', 'refactor: drop the charge');
  r = runGate(RISK_MAP, T);
  assert.match(countLine(r.out), /2 approvers = base 1 \+ high risk 1 \(high on main: src\/payments\/ \(guessed\)\)/,
    'a deleted file counts where it was, and a guessed high counts as a confirmed one');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map count: no map on the base, a newer map, and no base — each is said, none is guessed', () => {
  const T = scaffoldRepo();
  commit(T, 'feat: add the map and touch payments', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x' });
  let r = runGate(RISK_MAP, T);
  assert.match(countLine(r.out), /^COUNT \[risk-map\]: 1 approver = base 1 — 'main' has no \.sdlc\/risk-map, so no directory adds a step\.$/);
  r = runGate(RISK_MAP, T, ['--level']);
  assert.equal(r.code, 0, r.out);
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'chore: newer map', { '.sdlc/risk-map': '# yad-risk-map v2\nsrc/ high confirmed\n' });
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'feat: pay', { 'src/payments/c.js': 'y' });
  r = runGate(RISK_MAP, T);
  assert.equal(countLine(r.out), '', 'an unread map gives no count');
  assert.match(r.out, /note \[risk-map\]: not counted — the map on the base is written for risk-map v2 and this release reads v1\. The count from the map is unknown, not zero\./);
  r = runGate(RISK_MAP, T, ['origin/nope']);
  assert.equal(r.code, 0, r.out);
  assert.equal(countLine(r.out), '');
  assert.match(r.out, /not counted — base ref 'origin\/nope' not found/);
  // A map deleted by this change is still counted from the base.
  git(T, 'reset', '-q', '--hard', 'main~1');
  git(T, 'branch', '-q', '-f', 'main');
  git(T, 'rm', '-q', '.sdlc/risk-map');
  commit(T, 'chore: drop the map, touch payments', { 'src/payments/c.js': 'z' });
  r = runGate(RISK_MAP, T);
  assert.match(countLine(r.out), /2 approvers = base 1 \+ high risk 1 \(high on main: src\/payments\/\)/, 'deleting the map cannot lower the count');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map count: bash `--level` and cli/riskmap.mjs `changeLevel` agree over the same maps and changes', async () => {
  const { parseRiskMap, changeLevel } = await import('./riskmap.mjs');
  const MAPS = [
    MAP_OK,
    '# yad-risk-map v1\n./ low confirmed\nsrc/ high guessed\nsrc/catalog/ low confirmed\nsrc/new/ unset\ndeep/ medium confirmed\ndeep/er/ high confirmed\n',
    '# yad-risk-map v1\nsrc/ medium guessed\nsrc/ high confirmed\n',            // a duplicate: the first line wins in both
    'src/payments/ high confirmed\nbad line here\n./ low guessed\n',              // no header, an unreadable line
    '#yad-risk-map   v1  \r\nsrc/  high\tconfirmed  # ok\r\n./ low guessed\r\n',
    '# yad-risk-map v1\n@types/ high confirmed\nq"uote/ high guessed\ncafé/ medium guessed\n',
    '# yad-risk-map v3\nsrc/ high confirmed\n',
  ];
  const TREE = {
    'README.md': 'x', 'src/index.js': 'x', 'src/payments/charge.js': 'x', 'src/catalog/list.js': 'x', 'src/new/n.js': 'x',
    'deep/er/x.js': 'x', 'deep/z.js': 'x', 'tools/t.sh': 'x', '@types/x.d.ts': 'x', 'q"uote/x.js': 'x', 'café/x.js': 'x',
  };
  const CHANGES = [
    { 'src/catalog/list.js': 'y' },
    { 'src/payments/charge.js': 'y', 'deep/z.js': 'y' },
    { 'src/new/n.js': 'y', 'tools/t.sh': 'y', 'README.md': 'y' },
    { 'deep/er/x.js': 'y', '@types/x.d.ts': 'y', 'q"uote/x.js': 'y', 'café/x.js': 'y' },
  ];
  const jsLines = (got) => got.unsupported ? ['UNKNOWN'] : [`LEVEL ${got.level || 'none'}`, ...got.dirs.map((d) => `DIR ${d.dir} ${d.level} ${d.state}`)];
  const bashLines = (out) => out.split('\n').filter((l) => /^(LEVEL|DIR) /.test(l) || /^UNKNOWN /.test(l)).map((l) => (l.startsWith('UNKNOWN') ? 'UNKNOWN' : l));
  for (const [i, map] of MAPS.entries()) {
    for (const [j, change] of CHANGES.entries()) {
      const T = scaffoldRepo();
      commit(T, 'chore: tree', { ...TREE, '.sdlc/risk-map': map });
      git(T, 'branch', '-q', '-f', 'main');
      commit(T, 'feat: change', change);
      git(T, 'rm', '-q', 'src/index.js');   // and one deletion, which counts
      git(T, 'commit', '-q', '-m', 'refactor: drop');
      const r = runGate(RISK_MAP, T, ['--level', 'main']);
      assert.equal(r.code, 0, r.out);
      const changed = git(T, 'diff', '--name-only', '-z', '--no-renames', 'main...HEAD').toString().split('\0').filter(Boolean);
      assert.deepEqual(bashLines(r.out), jsLines(changeLevel(parseRiskMap(map), changed)), `map #${i}, change #${j} — bash and JS disagree`);
      assert.match(r.out, new RegExp(`^BASE main\\nFILES ${changed.length}\\n|^BASE main\\nUNKNOWN `), `map #${i}, change #${j}`);
      fs.rmSync(T, { recursive: true, force: true });
    }
  }
});

// risk-route.sh as a code repo has it: beside risk-map-check.sh in checks/ (both are REPO_WIRING).
function wiredRoute(T) {
  fs.mkdirSync(path.join(T, 'checks'), { recursive: true });
  fs.copyFileSync(RISK_MAP, path.join(T, 'checks/risk-map-check.sh'));
  fs.copyFileSync(RISK_ROUTE, path.join(T, 'checks/risk-route.sh'));
  fs.writeFileSync(path.join(T, '.git/info/exclude'), 'checks/\npr-body.md\n');
  return path.join(T, 'checks/risk-route.sh');
}

test('risk-route: a high directory on the base map raises a body that says low — the larger counts, and it says so', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x', 'src/a.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'feat: pay', { 'src/payments/c.js': 'y' });
  const route = wiredRoute(T);
  const low = body(T, ['- **Risk level:** low', '- **Contract surface touched:** no', '- **Domains / repos touched:** backend'].join('\n'));
  let r = runGate(route, T, [low, 'main']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\nRisk map \(main\): high — src\/payments\/\n/);
  assert.match(r.out, /ROUTE: 2 approvers = base 1 \+ high risk 1 \(high on the risk map: src\/payments\/\)/);
  assert.match(r.out, /The body says Risk level: low, but the risk map on main marks src\/payments\/ high — the larger counts\./);
  assert.match(r.out, /Branch protection \(when configured\) holds the merge, not this count/, 'still reported, not enforced');
  // The skill's own copy has no risk-map-check.sh beside it; run from the code repo, it finds checks/.
  r = runGate(RISK_ROUTE, T, [low, 'main']);
  assert.match(r.out, /ROUTE: 2 approvers = base 1 \+ high risk 1/);
  // Body high + a high directory: one step, not two. Contract + a high directory: the larger, never the sum.
  r = runGate(route, T, [body(T, '- Risk level: high\n- Contract surface touched: no\n'), 'main']);
  assert.match(r.out, /ROUTE: 2 approvers = base 1 \+ high risk 1 \(risk: high, high on the risk map: src\/payments\/\)/);
  assert.doesNotMatch(r.out, /The body says/);
  r = runGate(route, T, [body(T, '- Risk level: low\n- Contract surface touched: yes\n'), 'main']);
  assert.match(r.out, /ROUTE: 3 approvers = base 1 \+ contract risk 2 \(high on the risk map: src\/payments\/, contract surface touched\)/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-route: the body can still raise the count, and an unreadable map never lowers it', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x', 'src/a.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'feat: a', { 'src/a.js': 'y' });
  const route = wiredRoute(T);
  const high = body(T, '- Risk level: high\n- Contract surface touched: no\n');
  let r = runGate(route, T, [high, 'main']);
  assert.match(r.out, /Risk map \(main\): low — nothing this change touches is high/);
  assert.match(r.out, /ROUTE: 2 approvers = base 1 \+ high risk 1 \(risk: high\)/, 'a map that says low does not lower a body that says high');
  r = runGate(route, T, [high, 'origin/nope']);
  assert.match(r.out, /Risk map: not counted — base ref 'origin\/nope' not found.*Only the body is counted\./);
  assert.match(r.out, /ROUTE: 2 approvers = base 1 \+ high risk 1 \(risk: high\)/);
  // Run on the base branch itself the change is empty: said, not reported as "nothing is high".
  git(T, 'checkout', '-q', 'main');
  r = runGate(route, T, [high, 'main']);
  assert.match(r.out, /this checkout changes no file against main — run it on the PR's branch/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map count: a move out of a high directory counts, and a symlinked map on the base is not read', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x', 'src/a.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  git(T, 'mv', 'src/payments/c.js', 'src/c.js');
  git(T, 'commit', '-q', '-m', 'refactor: move');
  let r = runGate(RISK_MAP, T);
  assert.match(countLine(r.out), /2 approvers = base 1 \+ high risk 1 \(high on main: src\/payments\/\)/, 'a rename counts where the file came from');
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: map elsewhere', { 'elsewhere/map': MAP_OK });
  git(T, 'rm', '-q', '.sdlc/risk-map');
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  fs.symlinkSync('../elsewhere/map', path.join(T, '.sdlc/risk-map'));
  git(T, 'add', '-A');
  git(T, 'commit', '-q', '-m', 'chore: symlink the map');
  git(T, 'checkout', '-q', '-B', 'feature');
  commit(T, 'feat: pay', { 'src/payments/c.js': 'y' });
  r = runGate(RISK_MAP, T, ['--level', 'main~0']);
  assert.match(r.out, /^NOMAP 'main~0' holds \.sdlc\/risk-map, but not as a file$/m, 'git show would print the link target as the map');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-route: a risk-map check from before E66 is "not counted", never read as "nothing is high"', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'feat: pay', { 'src/payments/c.js': 'y' });
  const route = wiredRoute(T);
  // The E65 script has no --level: it reads the flag as a base and prints its usual note and PASS.
  fs.writeFileSync(path.join(T, 'checks/risk-map-check.sh'),
    'echo "note [risk-map]: base ref \'$1\' not found, or shares no history with HEAD (a shallow clone?) — checking the map\'s own lines only, not this change."\necho "PASS [risk-map]: every file this change touches has a confirmed level."\n');
  const r = runGate(route, T, [body(T, '- Risk level: low\n- Contract surface touched: no\n'), 'main']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Risk map: not counted — checks\/risk-map-check\.sh cannot count the risk map yet \(it predates E66\)/);
  assert.doesNotMatch(r.out, /nothing this change touches is high/);
  assert.match(r.out, /ROUTE: 1 approver = base 1 \(no risk step\)/, 'the body alone is counted, and said to be');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map count: run from a subfolder it still reads the base map — never a quiet "no map"', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x', 'lib/l.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'feat: pay', { 'src/payments/c.js': 'y' });
  const r = runGate(RISK_MAP, path.join(T, 'lib'), ['--level', 'main']);
  assert.match(r.out, /^LEVEL high$/m, r.out);
  assert.doesNotMatch(r.out, /NOMAP/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-route and product-route: a Domains line ending in a comma still exits 0', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-risk-'));
  let r = runGate(RISK_ROUTE, T, [body(T, '- Risk level: high\n- Contract surface touched: no\n- Domains touched: auth, billing,\n')]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\n {2}- auth\n {2}- billing\n/);
  r = runGate(PRODUCT_ROUTE, T, [body(T, '- **Risk tags:** auth\n- **Domains / repos touched:** backend, mobile,\n')]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\n {2}- backend\n {2}- mobile\n/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-map count: a git step that fails is "not counted", never a false zero — and a subfolder run agrees with itself', () => {
  const T = scaffoldRepo();
  commit(T, 'chore: map', { '.sdlc/risk-map': MAP_OK, 'src/payments/c.js': 'x', 'lib/l.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  commit(T, 'feat: pay', { 'src/payments/c.js': 'y' });
  // A git that fails on `show` only (a missing blob, a partial clone), in front of the real one.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakegit-'));
  const real = execFileSync('bash', ['-c', 'command -v git']).toString().trim();
  const failOn = (cmd) => fs.writeFileSync(path.join(bin, 'git'), `#!/usr/bin/env bash\n[ "$1" = ${cmd} ] && exit 128\nexec "${real}" "$@"\n`, { mode: 0o755 });
  failOn('show');
  let r = runGate(RISK_MAP, T, ['main'], { PATH: `${bin}:${process.env.PATH}` });
  assert.equal(r.code, 0, r.out);
  assert.equal(countLine(r.out), '', 'no COUNT line from a map that was never read');
  assert.match(r.out, /not counted — git could not read \.sdlc\/risk-map on 'main'\. The count from the map is unknown, not zero\./);
  failOn('ls-tree');   // a missing tree fails here first, before `show` — it is not "no map"
  r = runGate(RISK_MAP, T, ['--level', 'main'], { PATH: `${bin}:${process.env.PATH}` });
  assert.match(r.out, /^UNKNOWN git could not read the tree of 'main'$/m, r.out);
  assert.doesNotMatch(r.out, /NOMAP/);
  // From a subfolder: the count AND the warnings read the repo from its root.
  r = runGate(RISK_MAP, path.join(T, 'lib'), ['main']);
  assert.match(countLine(r.out), /2 approvers = base 1 \+ high risk 1/);
  assert.doesNotMatch(r.out, /has no \.sdlc\/risk-map/, 'the warnings find the map too');
  fs.rmSync(bin, { recursive: true, force: true });
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- E67: escalate by proven history ----------
// The `high` directories a change touches also ask for an approval from someone who has COMMITTED there
// in the last 30 days, read from the BASE branch's history. Reported, never enforced. The rule has the
// same twin discipline as the count: awk here, `recentAuthors` in cli/riskmap.mjs.
const HIST_MAP = [
  '# yad-risk-map v1', './ low confirmed', 'src/ low confirmed', 'src/payments/ high confirmed',
  'src/payments/legacy/ low confirmed', 'src/catalog/ medium confirmed', '',
].join('\n');
// A commit by one person, at one date, so a 30-day window can be tested at all.
function commitAs(T, { name, email, date }, msg, files = {}) {
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(T, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  execFileSync('git', ['add', '-A'], { cwd: T, stdio: 'pipe', env: GIT_ENV });
  execFileSync('git', ['commit', '-q', '-m', msg], {
    cwd: T,
    stdio: 'pipe',
    env: {
      ...GIT_ENV,
      GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_COMMITTER_DATE: date,
    },
  });
}
const days = (n) => new Date(Date.now() - n * 86400e3).toISOString().replace(/\.\d+Z$/, 'Z');
const ALICE = { name: 'Alice', email: '12345+alice@users.noreply.github.com' };
// main: a seed outside the window, then work by four people; a `pr` branch by Bob, its own author.
function historyRepo({ aliceRecent = true } = {}) {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-hist-'));
  git(T, 'init', '-q'); git(T, 'config', 'user.email', 'a@b.c'); git(T, 'config', 'user.name', 'x');
  commitAs(T, { ...ALICE, date: days(200) }, 'feat: seed, long ago', {
    '.sdlc/risk-map': HIST_MAP, 'src/payments/pay.js': 'x', 'src/payments/legacy/old.js': 'x',
    'src/catalog/c.js': 'x', 'README.md': 'x',
  });
  commitAs(T, { name: 'Old Timer', email: 'old@corp.io', date: days(120) }, 'fix: payments, long ago', { 'src/payments/pay.js': 'o' });
  // Without this one, the only recent commits in payments are a robot's and the change's own author's.
  if (aliceRecent) commitAs(T, { ...ALICE, date: days(3) }, 'fix: payments', { 'src/payments/pay.js': 'y' });
  commitAs(T, { name: 'Legacy Larry', email: 'larry@corp.io', date: days(2) }, 'chore: the low subfolder only', { 'src/payments/legacy/old.js': 'y' });
  commitAs(T, { name: 'Cathy', email: 'cathy@corp.io', date: days(2) }, 'chore: catalog only', { 'src/catalog/c.js': 'y' });
  commitAs(T, { name: 'dependabot[bot]', email: '49699333+dependabot[bot]@users.noreply.github.com', date: days(1) }, 'chore: bump', { 'src/payments/pay.js': 'z' });
  git(T, 'branch', '-q', '-M', 'main');
  git(T, 'checkout', '-q', '-b', 'pr');
  commitAs(T, { name: 'Bob Smith', email: 'bob@corp.io', date: days(0) }, 'feat: the change itself', { 'src/payments/pay.js': 'pr' });
  return T;
}
const whoLines = (out) => out.split('\n').filter((l) => l.startsWith('WHO ')).map((l) => l.slice(4));

test('proven history: only work in the HIGH directory counts — by the map\'s cover rule, not a path prefix', () => {
  const T = historyRepo();
  const r = runGate(RISK_MAP, T, ['--level', 'main']);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(whoLines(r.out), ['alice Alice'], r.out);
  // Larry edited src/payments/legacy/, which the map marks `low` — the deepest line decides, so that
  // is not payments history. Cathy touched catalog (medium). dependabot is a robot. Old Timer is
  // outside the 30 days. Bob is the change's own author, and an approval must come from someone else.
  const ci = runGate(RISK_MAP, T, ['main']);
  assert.match(ci.out, /\n {2}ask one of these \(committed there in the last 30 days, this change's own authors left out\): Alice \(@alice\)\n/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('proven history: nobody with recent work is said plainly, and a shallow clone is "not read"', () => {
  // Only a robot and the change's own author have touched payments lately.
  const T = historyRepo({ aliceRecent: false });
  let r = runGate(RISK_MAP, T, ['main']);
  assert.match(r.out, /\n {2}nobody else has committed there in the last 30 days — the count above still stands\.\n/, r.out);
  assert.deepEqual(whoLines(runGate(RISK_MAP, T, ['--level', 'main']).out), []);
  // A shallow clone holds only the newest commits: it must never read as "nobody".
  const full = historyRepo();   // the base is one commit back, so the shallow clone still has a merge base
  const C = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-histshallow-'));
  execFileSync('git', ['clone', '-q', '--depth', '2', '--no-single-branch', `file://${full}`, C], { stdio: 'pipe', env: GIT_ENV });
  git(C, 'checkout', '-q', 'pr');
  r = runGate(RISK_MAP, C, ['origin/main']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /who has worked there lately: not read — this is a shallow clone/, r.out);
  assert.doesNotMatch(r.out, /nobody else has committed/);
  assert.match(runGate(RISK_MAP, C, ['--level', 'origin/main']).out, /^HISTUNKNOWN this is a shallow clone/m);
  fs.rmSync(T, { recursive: true, force: true });
  fs.rmSync(full, { recursive: true, force: true });
  fs.rmSync(C, { recursive: true, force: true });
});

test('proven history: bash and cli/riskmap.mjs name the same people, in the same order', async () => {
  const { parseRiskMap } = await import('./riskmap.mjs');
  const { recentAuthorsFor } = await import('./riskmap-command.mjs');
  const T = historyRepo();
  // A second address for Alice (a person can have two), one more high directory, and a name git quotes.
  commitAs(T, { name: 'Alice', email: 'alice@corp.io', date: days(1) }, 'fix: payments again', { 'src/payments/pay.js': 'q' });
  commitAs(T, { name: 'Ünder Scoré', email: '99-tanuki@users.noreply.gitlab.com', date: days(1) }, 'feat: more', { 'src/payments/more.js': 'x' });
  git(T, 'branch', '-q', '-f', 'main');
  git(T, 'checkout', '-q', 'pr');
  git(T, 'rebase', '-q', 'main');
  for (const [i, change] of [{ 'src/payments/pay.js': 'a' }, { 'src/catalog/c.js': 'a' }, { 'src/payments/legacy/old.js': 'a' }, { 'README.md': 'a' }].entries()) {
    commitAs(T, { name: 'Bob Smith', email: 'bob@corp.io', date: days(0) }, `feat: change ${i}`, change);
    const r = runGate(RISK_MAP, T, ['--level', 'main']);
    assert.equal(r.code, 0, r.out);
    const map = git(T, 'show', 'main:.sdlc/risk-map').toString();
    const changed = git(T, 'diff', '--name-only', '-z', '--no-renames', 'main...HEAD').toString().split('\0').filter(Boolean);
    const got = recentAuthorsFor(T, 'main', { entries: parseRiskMap(map).entries, changed });
    assert.equal(got.unknown, undefined, `change #${i}: ${got.unknown}`);
    const js = got.authors.map((a) => `${a.login || '-'} ${a.name}`);
    assert.deepEqual(whoLines(r.out), js, `change #${i} — bash and JS disagree`);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

test('proven history: an address-shaped name, a signed commit and hostile git settings — bash and JS still agree', async () => {
  const { parseRiskMap } = await import('./riskmap.mjs');
  const { recentAuthorsFor } = await import('./riskmap-command.mjs');
  const T = historyRepo();
  const key = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-sigkey-')), 'k');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key], { stdio: 'pipe' });
  // `user.name` set to an address is a common slip: with a noreply login the login stands in, else words.
  // One `high` directory with nothing listed below it, so git gets exactly ONE pathspec — the case
  // log.follow=true refuses. (Legacy Larry's work now counts as payments.)
  commitAs(T, { name: 'Mapper', email: 'map@corp.io', date: days(1) }, 'chore: map', { '.sdlc/risk-map': '# yad-risk-map v1\n./ low confirmed\nsrc/ low confirmed\nsrc/payments/ high confirmed\nsrc/catalog/ medium confirmed\n' });
  commitAs(T, { name: 'carol@corp.io', email: '7+carol@users.noreply.github.com', date: days(1) }, 'feat: c', { 'src/payments/c.js': 'x' });
  commitAs(T, { name: 'dan@corp.io', email: 'dan@corp.io', date: days(1) }, 'feat: d', { 'src/payments/d.js': 'x' });
  // A name written like a login is not a login: `- @dave` would read as one to the engineer review.
  commitAs(T, { name: '@dave', email: 'dave@corp.io', date: days(1) }, 'feat: dv', { 'src/payments/dv.js': 'x' });
  commitAs(T, { name: 'Eve @eve', email: '5-eve@users.noreply.gitlab.com', date: days(1) }, 'feat: e', { 'src/payments/e.js': 'x' });
  // A signed commit: with log.showSignature=true git prints a signature check into the log's output.
  fs.writeFileSync(path.join(T, 'src/payments/s.js'), 'x');
  execFileSync('git', ['add', '-A'], { cwd: T, stdio: 'pipe', env: GIT_ENV });
  execFileSync('git', ['-c', 'gpg.format=ssh', '-c', `user.signingkey=${key}`, 'commit', '-q', '-S', '-m', 'feat: signed'], {
    cwd: T, stdio: 'pipe',
    env: { ...GIT_ENV, GIT_AUTHOR_NAME: 'Signer', GIT_AUTHOR_EMAIL: 'signer@corp.io', GIT_AUTHOR_DATE: days(1), GIT_COMMITTER_NAME: 'Signer', GIT_COMMITTER_EMAIL: 'signer@corp.io', GIT_COMMITTER_DATE: days(1) },
  });
  git(T, 'branch', '-q', '-f', 'main');
  git(T, 'checkout', '-q', 'pr');
  git(T, 'rebase', '-q', 'main');
  commitAs(T, { name: 'Bob Smith', email: 'bob@corp.io', date: days(0) }, 'feat: change', { 'src/payments/pay.js': 'z' });
  const HOSTILE = { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'log.showSignature', GIT_CONFIG_VALUE_0: 'true', GIT_CONFIG_KEY_1: 'log.follow', GIT_CONFIG_VALUE_1: 'true', GIT_LITERAL_PATHSPECS: '1' };
  const saved = Object.fromEntries(Object.keys(HOSTILE).map((k) => [k, process.env[k]]));
  try {
    const r = runGate(RISK_MAP, T, ['--level', 'main'], HOSTILE);
    assert.equal(r.code, 0, r.out);
    const want = ['- Signer', 'eve @eve', '- a name written like a login', '- a name that is an e-mail address', 'carol @carol', '- Legacy Larry', 'alice Alice'];
    assert.deepEqual(whoLines(r.out), want, 'no signature line as a person, no address, and the pathspecs still read');
    Object.assign(process.env, HOSTILE);
    const map = git(T, 'show', 'main:.sdlc/risk-map').toString();
    const got = recentAuthorsFor(T, 'main', { entries: parseRiskMap(map).entries, changed: ['src/payments/pay.js'] });
    assert.deepEqual(got.authors.map((a) => `${a.login || '-'} ${a.name}`), want, 'the JS reader agrees under the same settings');
    const ci = runGate(RISK_MAP, T, ['main'], HOSTILE);
    assert.match(ci.out, /: Signer, @eve, a name written like a login, a name that is an e-mail address, @carol, Legacy Larry, Alice \(@alice\)\n/, 'a login standing in for a name is printed once');
    assert.doesNotMatch(ci.out, /corp\.io/, 'no address is ever printed');
    const route = runGate(wiredRoute(T), T, [body(T, '- Risk level: low\n- Contract surface touched: no\n'), 'main'], HOSTILE).out;
    assert.match(route, /worked there in the last 30 days: Signer, @eve, a name written like a login, a name that is an e-mail address, @carol, Legacy Larry, Alice \(@alice\)\n/, route);
    assert.doesNotMatch(route, /- @dave/, 'a git name is never printed as if it were a login');
    assert.match(route, /\n {2}- @carol\n/, 'risk-route prints the login once too');
    assert.doesNotMatch(route, /corp\.io/);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(T, { recursive: true, force: true });
    fs.rmSync(path.dirname(key), { recursive: true, force: true });
  }
});

test('proven history: a path git would quote still counts — and its author is never dropped', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-histq-'));
  git(T, 'init', '-q'); git(T, 'config', 'user.email', 'a@b.c'); git(T, 'config', 'user.name', 'x');
  commitAs(T, { name: 'Seed', email: 'seed@corp.io', date: days(200) }, 'feat: seed', {
    '.sdlc/risk-map': HIST_MAP, 'src/payments/plain.js': 'x', 'README.md': 'x',
  });
  // git prints these three quoted unless it is asked for NUL-separated output: a non-ASCII byte, a
  // quote, a tab. A quoted path matches no map line, so its author would silently drop out.
  commitAs(T, { ...ALICE, date: days(2) }, 'feat: odd names', {
    'src/payments/café.js': 'x', 'src/payments/we"ird.js': 'x', 'src/payments/ta\tb.js': 'x',
  });
  git(T, 'branch', '-q', '-M', 'main');
  git(T, 'checkout', '-q', '-b', 'pr');
  commitAs(T, { name: 'Bob', email: 'bob@corp.io', date: days(0) }, 'feat: change', { 'src/payments/plain.js': 'y' });
  const r = runGate(RISK_MAP, T, ['--level', 'main']);
  assert.deepEqual(whoLines(r.out), ['alice Alice'], r.out);
  assert.doesNotMatch(r.out, /^HISTNONE$/m, 'a history that holds someone is never "nobody"');
  fs.rmSync(T, { recursive: true, force: true });
});

test('proven history: a move OUT of a high directory is work in it, in both twins', async () => {
  const { parseRiskMap } = await import('./riskmap.mjs');
  const { recentAuthorsFor } = await import('./riskmap-command.mjs');
  const T = historyRepo({ aliceRecent: false });
  git(T, 'checkout', '-q', 'main');
  // The file is created LONG ago, so the move is the mover's only commit inside the window: without
  // --no-renames the log shows only the new path, which no `high` line covers, and they vanish.
  commitAs(T, { name: 'Mover', email: 'mover@corp.io', date: days(200) }, 'refactor: park it elsewhere', { 'src/payments/moved.js': 'x' });
  git(T, 'mv', 'src/payments/moved.js', 'src/moved.js');
  commitAs(T, { name: 'Mover', email: 'mover@corp.io', date: days(1) }, 'refactor: move out of payments');
  git(T, 'checkout', '-q', 'pr'); git(T, 'rebase', '-q', 'main');
  const r = runGate(RISK_MAP, T, ['--level', 'main']);
  assert.deepEqual(whoLines(r.out), ['- Mover'], r.out);
  const js = recentAuthorsFor(T, 'main', {
    entries: parseRiskMap(git(T, 'show', 'main:.sdlc/risk-map').toString()).entries,
    changed: git(T, 'diff', '--name-only', '-z', '--no-renames', 'main...HEAD').toString().split('\0').filter(Boolean),
  }).authors.map((a) => `${a.login || '-'} ${a.name}`);
  assert.deepEqual(whoLines(r.out), js, 'bash and JS see the same move');
  fs.rmSync(T, { recursive: true, force: true });
});

test('proven history: a name keeps its own spacing wherever it is printed', () => {
  const T = historyRepo({ aliceRecent: false });
  git(T, 'checkout', '-q', 'main');
  commitAs(T, { name: 'Ann  Lee', email: 'ann@corp.io', date: days(1) }, 'fix: payments', { 'src/payments/ann.js': 'ann' });
  git(T, 'checkout', '-q', 'pr'); git(T, 'rebase', '-q', 'main');
  const level = runGate(RISK_MAP, T, ['--level', 'main']);
  assert.deepEqual(whoLines(level.out), ['- Ann  Lee'], level.out);
  assert.match(runGate(RISK_MAP, T, ['main']).out, /ask one of these \([^)]*\): Ann {2}Lee\n/);
  const route = wiredRoute(T);
  const out = runGate(route, T, [body(T, '- Risk level: low\n- Contract surface touched: no\n'), 'main']).out;
  assert.match(out, /worked there in the last 30 days: Ann {2}Lee\n/);
  assert.match(out, /\n {2}- Ann {2}Lee\n/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-route: nobody with recent work says so — the check looked, and said it looked (HISTNONE)', () => {
  const T = historyRepo({ aliceRecent: false });
  const route = wiredRoute(T);
  const r = runGate(route, T, [body(T, '- Risk level: low\n- Contract surface touched: no\n'), 'main']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\n {2}nobody else has committed there in the last 30 days\n/, r.out);
  assert.doesNotMatch(r.out, /not read/, 'the history WAS read; it held nobody');
  fs.rmSync(T, { recursive: true, force: true });
});

test('risk-route: a risk-map check that predates E67 is "not counted", never read as "nobody worked there"', () => {
  const T = historyRepo();
  const route = wiredRoute(T);
  // An E66-era check: it counts the level but says nothing about history — no WHO, no HISTNONE.
  const old = fs.readFileSync(path.join(T, 'checks/risk-map-check.sh'), 'utf8')
    .replace(/^\s*base_history "\$_lv"$/m, '  :');
  fs.writeFileSync(path.join(T, 'checks/risk-map-check.sh'), old);
  const r = runGate(route, T, [body(T, '- Risk level: low\n- Contract surface touched: no\n'), 'main']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /who has worked there lately: not read — checks\/risk-map-check\.sh cannot answer this yet \(it predates E67\)/, r.out);
  assert.doesNotMatch(r.out, /nobody else has committed/);
  fs.rmSync(T, { recursive: true, force: true });
});

test('proven history: a file name holding a newline names nobody — git applies the map, we never read a path', async () => {
  const { parseRiskMap } = await import('./riskmap.mjs');
  const { recentAuthorsFor } = await import('./riskmap-command.mjs');
  const T = historyRepo({ aliceRecent: false });
  git(T, 'checkout', '-q', 'main');
  // One file, whose NAME holds a newline, inside the `low` child of a `high` directory. When a list of
  // file names was read back from git, that name split in two and its second half read as
  // `src/payments/ghost.js` — work in the `high` directory by someone who never touched it. Now the
  // query excludes the `low` child itself, so git never offers the name at all.
  const dir = path.join(T, 'src/payments/legacy/oops\nsrc/payments');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ghost.js'), 'x');
  commitAs(T, { name: 'Eve', email: 'eve@corp.io', date: days(1) }, 'chore: an odd name');
  git(T, 'checkout', '-q', 'pr'); git(T, 'rebase', '-q', 'main');
  const r = runGate(RISK_MAP, T, ['--level', 'main']);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(whoLines(r.out), [], r.out);
  assert.match(r.out, /^HISTNONE$/m, 'the history was read and held nobody — not a refusal, and not a wrong name');
  const js = recentAuthorsFor(T, 'main', {
    entries: parseRiskMap(git(T, 'show', 'main:.sdlc/risk-map').toString()).entries,
    changed: ['src/payments/pay.js'],
  });
  assert.deepEqual(js.authors, [], 'both twins agree, and neither refuses');
  fs.rmSync(T, { recursive: true, force: true });
});

test('proven history: a side branch whose merge kept the other side still counts, in both twins', async () => {
  const { parseRiskMap } = await import('./riskmap.mjs');
  const { recentAuthorsFor } = await import('./riskmap-command.mjs');
  const T = historyRepo({ aliceRecent: false });
  git(T, 'checkout', '-q', 'main');
  git(T, 'checkout', '-q', '-b', 'side');
  commitAs(T, { name: 'Sid', email: 'sid@corp.io', date: days(2) }, 'fix: payments, on a side branch', { 'src/payments/sid.js': 'sid' });
  git(T, 'checkout', '-q', 'main');
  commitAs(T, { name: 'Mai', email: 'mai@corp.io', date: days(2) }, 'fix: payments, on main', { 'src/payments/mai.js': 'mai' });
  // The merge keeps main's file, so the merged tree equals the first parent's: git's history
  // simplification then hides Sid's commit from a path-filtered log unless --full-history is given.
  git(T, 'merge', '-q', '--no-ff', '-s', 'ours', 'side', '-m', 'merge: keep main');
  git(T, 'checkout', '-q', 'pr'); git(T, 'rebase', '-q', 'main');
  const r = runGate(RISK_MAP, T, ['--level', 'main']);
  assert.deepEqual(whoLines(r.out).sort(), ['- Mai', '- Sid'], r.out);
  const js = recentAuthorsFor(T, 'main', {
    entries: parseRiskMap(git(T, 'show', 'main:.sdlc/risk-map').toString()).entries,
    changed: git(T, 'diff', '--name-only', '-z', '--no-renames', 'main...HEAD').toString().split('\0').filter(Boolean),
  });
  assert.deepEqual(js.authors.map((a) => a.name).sort(), ['Mai', 'Sid'], 'the JS reader sees the same');
  fs.rmSync(T, { recursive: true, force: true });
});

test('proven history: `./` is the files AT the root — work in a folder below it is not that history', async () => {
  const { parseRiskMap } = await import('./riskmap.mjs');
  const { recentAuthorsFor } = await import('./riskmap-command.mjs');
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-histroot-'));
  git(T, 'init', '-q'); git(T, 'config', 'user.email', 'a@b.c'); git(T, 'config', 'user.name', 'x');
  commitAs(T, { name: 'Seed', email: 'seed@corp.io', date: days(200) }, 'feat: seed', {
    '.sdlc/risk-map': '# yad-risk-map v1\n./ high confirmed\nsrc/ low confirmed\n',
    'deploy.sh': 'x', 'src/a.js': 'x',
  });
  commitAs(T, { name: 'Rooter', email: 'root@corp.io', date: days(2) }, 'chore: the deploy script', { 'deploy.sh': 'y' });
  commitAs(T, { name: 'Deeper', email: 'deep@corp.io', date: days(2) }, 'feat: inside src', { 'src/a.js': 'y' });
  git(T, 'branch', '-q', '-M', 'main');
  git(T, 'checkout', '-q', '-b', 'pr');
  commitAs(T, { name: 'Bob', email: 'bob@corp.io', date: days(0) }, 'chore: change the root script', { 'deploy.sh': 'z' });
  const r = runGate(RISK_MAP, T, ['--level', 'main']);
  assert.deepEqual(whoLines(r.out), ['- Rooter'], r.out);
  const js = recentAuthorsFor(T, 'main', {
    entries: parseRiskMap(git(T, 'show', 'main:.sdlc/risk-map').toString()).entries,
    changed: ['deploy.sh'],
  });
  assert.deepEqual(js.authors.map((a) => a.name), ['Rooter'], 'the JS twin agrees');
  fs.rmSync(T, { recursive: true, force: true });
});

test('proven history: a directory whose name starts with `:` is a directory, never git pathspec magic', async () => {
  const { parseRiskMap } = await import('./riskmap.mjs');
  const { recentAuthorsFor } = await import('./riskmap-command.mjs');
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-histmagic-'));
  git(T, 'init', '-q'); git(T, 'config', 'user.email', 'a@b.c'); git(T, 'config', 'user.name', 'x');
  // `:weird/` is a legal map line. Written to git bare, the leading `:` is read as pathspec magic and
  // git answers about `weird/` instead — naming someone who never worked in the `high` directory.
  const MAP = '# yad-risk-map v1\n:weird/ high confirmed\nweird/ low confirmed\n';
  commitAs(T, { name: 'Seed', email: 'seed@corp.io', date: days(200) }, 'feat: seed', {
    '.sdlc/risk-map': MAP, ':weird/w.js': 'x', 'weird/p.js': 'x',
  });
  commitAs(T, { name: 'Colonist', email: 'colon@corp.io', date: days(2) }, 'fix: the odd directory', { ':weird/w.js': 'y' });
  commitAs(T, { name: 'Plainer', email: 'plain@corp.io', date: days(2) }, 'fix: the plain one', { 'weird/p.js': 'y' });
  git(T, 'branch', '-q', '-M', 'main');
  git(T, 'checkout', '-q', '-b', 'pr');
  commitAs(T, { name: 'Bob', email: 'bob@corp.io', date: days(0) }, 'feat: change', { ':weird/w.js': 'z' });
  const r = runGate(RISK_MAP, T, ['--level', 'main']);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(whoLines(r.out), ['- Colonist'], r.out);
  const js = recentAuthorsFor(T, 'main', { entries: parseRiskMap(MAP).entries, changed: [':weird/w.js'] });
  assert.deepEqual(js.authors.map((a) => a.name), ['Colonist'], 'the JS twin agrees');
  fs.rmSync(T, { recursive: true, force: true });
});

// E47 review 3: the owner-file exemption made a RENAME the bypass. Plain `git diff --name-only` reports a
// rename by its new path only, so `git mv epic.md .sdlc/owners/epic.json` listed nothing but an owner file.
// This runs each product-checks workflow's OWN diff command against a real repo, then the gates on its answer.
test('E47 Product checks: an artifact renamed into .sdlc/owners/ is still an artifact change; so is a non-ASCII epic', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-e47-mv-'));
  try {
    const g = (...a) => git(T, ...a);
    g('init', '-q', '-b', 'main');
    // CI's Linux runner has no global git identity to fall back on (the Mac does).
    g('config', 'user.name', 'Ann Lee'); g('config', 'user.email', 'ann@corp.io'); g('config', 'commit.gpgsign', 'false');
    fs.mkdirSync(path.join(T, 'epics/EP-x'), { recursive: true });
    fs.writeFileSync(path.join(T, 'epics/EP-x/epic.md'), `${'# the reviewed epic\n'.repeat(20)}`);
    g('add', '-A'); g('commit', '-q', '-m', 'init');
    g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    g('checkout', '-q', '-b', 'chore/sneak');
    fs.mkdirSync(path.join(T, 'epics/EP-x/.sdlc/owners'), { recursive: true });
    g('mv', 'epics/EP-x/epic.md', 'epics/EP-x/.sdlc/owners/epic.json');
    fs.mkdirSync(path.join(T, 'epics/EP-café'), { recursive: true });
    fs.writeFileSync(path.join(T, 'epics/EP-café/epic.md'), '# new\n');
    g('add', '-A'); g('commit', '-q', '-m', 'sneak');
    // A second branch: a story whose name git C-quotes even with quotePath off (`"`), alone.
    g('checkout', '-q', '-b', 'chore/quoted', 'main');
    fs.mkdirSync(path.join(T, 'epics/EP-x/stories'), { recursive: true });
    fs.writeFileSync(path.join(T, 'epics/EP-x/stories/EP-x-S09"q.md'), '# smuggled\n');
    g('add', '-A'); g('commit', '-q', '-m', 'quoted');
    const quoted = path.join(T, 'quoted.txt');
    fs.writeFileSync(quoted, execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--no-renames', '--name-only', 'origin/main...HEAD'], { cwd: T, env: GIT_ENV }));
    assert.match(fs.readFileSync(quoted, 'utf8'), /^"epics\/EP-x\/stories\/EP-x-S09\\"q\.md"$/m, 'git still quotes it');
    assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/quoted', '--changed', quoted, 'chore: tidy']).code, 1);
    assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/quoted', '--changed', quoted, CODE_TPL]).code, 1);
    fs.writeFileSync(quoted, '"epics/EP-x/.sdlc/owners/a\\"b.json"\n');
    assert.equal(runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/quoted', '--changed', quoted, 'chore: tidy']).code, 1, 'a quoted owner-shaped line fails closed');
    // Raw bytes that are not UTF-8 (quotePath off), read under a UTF-8 locale: GNU grep would drop the line
    // from its output unless the gate reads bytes (`LC_ALL=C grep -a`). Bites on Linux; macOS grep never drops.
    fs.writeFileSync(quoted, Buffer.concat([Buffer.from('epics/EP-x/stories/EP-x-S09'), Buffer.from([0xff]), Buffer.from('.md\nepics/EP-x/.sdlc/owners/epic.json\n')]));
    for (const gate of [[PR_TITLE, 'chore: tidy'], [PR_TEMPLATE, CODE_TPL]]) {
      const r = runGate(gate[0], T, ['--profile', 'product', '--head', 'chore/quoted', '--changed', quoted, gate[1]], { LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' });
      assert.equal(r.code, 1, r.out);
    }
    g('checkout', '-q', 'chore/sneak');
    const changed = path.join(T, 'changed.txt');
    const templates = {
      'skills/yad-checks/templates/github/yad-product-pr-text.yml': /git (.*?diff .*?--name-only) "origin\/\$\{BASE_REF\}\.\.\.HEAD"/g,
      'skills/yad-checks/templates/gitlab/yad-product-checks.gitlab-ci.yml': /git (.*?diff .*?--name-only) "origin\/\$CI_MERGE_REQUEST_TARGET_BRANCH_NAME\.\.\.HEAD"/g,
    };
    for (const [rel, re] of Object.entries(templates)) {
      const cmds = [...fs.readFileSync(path.join(ROOT, rel), 'utf8').matchAll(re)].map((m) => m[1]);
      assert.equal(cmds.length, 2, `${rel}: both jobs build the changed list`);
      for (const cmd of cmds) {
        fs.writeFileSync(changed, execFileSync('git', [...cmd.split(/\s+/), 'origin/main...HEAD'], { cwd: T, env: GIT_ENV }));
        const list = fs.readFileSync(changed, 'utf8');
        assert.match(list, /^epics\/EP-x\/epic\.md$/m, `${rel}: the rename's old path is listed`);
        assert.match(list, /^epics\/EP-café\/epic\.md$/m, `${rel}: a non-ASCII path is not quoted`);
        const t = runGate(PR_TITLE, T, ['--profile', 'product', '--head', 'chore/sneak', '--changed', changed, 'chore: tidy']);
        assert.equal(t.code, 1, t.out);
        assert.equal(runGate(PR_TEMPLATE, T, ['--profile', 'product', '--head', 'chore/sneak', '--changed', changed, CODE_TPL]).code, 1);
      }
    }
    // What the old command saw: only the owner file (and a quoted path) — the gates would have passed.
    fs.writeFileSync(changed, execFileSync('git', ['diff', '--name-only', 'origin/main...HEAD'], { cwd: T, env: GIT_ENV }));
    assert.doesNotMatch(fs.readFileSync(changed, 'utf8'), /^epics\/EP-x\/epic\.md$/m, 'the test would catch the old command');
    assert.match(fs.readFileSync(changed, 'utf8'), /^"epics\/EP-caf/m, 'and the old command quoted the non-ASCII path');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// #351: docs/GATES.md is the one page that lists every gate. A gate wired into a CI template, or the
// hand-placed backfill gate, that the page does not name has no rules, exemptions or fixes written down.
test('docs/GATES.md names every gate script a CI template runs (#351)', () => {
  const page = fs.readFileSync(path.join(ROOT, 'docs/GATES.md'), 'utf8');
  const wired = new Set(['backfill-check.sh']);
  const dirs = fs.readdirSync(path.join(ROOT, 'skills')).flatMap((sk) => ['github', 'gitlab'].map((p) => path.join('skills', sk, 'templates', p)))
    .filter((d) => fs.existsSync(path.join(ROOT, d)));
  for (const dir of dirs) {
    for (const f of fs.readdirSync(path.join(ROOT, dir))) {
      if (!/\.ya?ml$/.test(f)) continue;
      for (const m of fs.readFileSync(path.join(ROOT, dir, f), 'utf8').matchAll(/(?:checks|\$YAD_CHECKS)\/([a-z-]+\.(?:sh|mjs))/g)) wired.add(m[1]);
    }
  }
  assert.ok(wired.size >= 15, `found only ${[...wired]}`);
  for (const script of wired) assert.ok(page.includes(`\`${script}\``), `docs/GATES.md does not name ${script}`);
});

// #433: a GitLab merged-results pipeline (and every GitHub pull_request run, which checks out refs/pull/N/merge)
// checks a merge commit the platform made: the MR merged into the target's tip, unsigned, by the platform's own
// identity. BASE is still the target branch. The gates must judge the MR's own commits only — never the merge,
// never a commit the target gained meanwhile. (verified-commits waives a content-free merge: see the issue #138
// test in cli/test.mjs.) A merge train or merge queue is a different shape, not supported yet (E166).
test('#433 merged results: the gates judge only the MR\'s own commits when HEAD is a merge the platform made', () => {
  const build = (featureMsg) => {
    const T = scaffoldRepo(); // on `feature`
    commit(T, featureMsg, { 'src/thing.js': 'x', 'specs/EP-demo-S01/link.md': 'story: EP-demo-S01\nepic: EP-demo\n' });
    const own = git(T, 'rev-parse', '--short', 'HEAD').toString().trim();
    // The target moved on meanwhile, with a commit no gate here would pass.
    git(T, 'checkout', '-q', 'main');
    commit(T, 'not a conventional subject', { 'other.txt': 'y' });
    const theirs = git(T, 'rev-parse', '--short', 'HEAD').toString().trim();
    // GitLab checks out a detached merge of the MR into the target's tip.
    git(T, 'checkout', '-q', '--detach', 'main');
    git(T, '-c', 'user.email=gitlab@example.com', '-c', 'user.name=GitLab', 'merge', '-q', '--no-ff', '-m', "Merge branch 'feature' into 'main'", 'feature');
    return { T, own, theirs, merge: git(T, 'rev-parse', '--short', 'HEAD').toString().trim() };
  };
  const ok = build('feat: add thing\n\nTask: EP-demo-S01-T01');
  try {
    for (const gate of [SPEC_LINK, COMMIT_MSG, CONTRACT, LINEAGE, DEBT, EPIC_OPEN]) {
      const r = runGate(gate, ok.T);
      const name = path.basename(gate);
      assert.doesNotMatch(r.out, new RegExp(`\\b(${ok.merge}|${ok.theirs})\\b`), `${name} must not judge the merge or the target's own commit:\n${r.out}`);
      // By subject too, in case a gate ever prints a full hash, which a short one is not a word of.
      assert.doesNotMatch(r.out, /not a conventional subject|Merge branch 'feature'/, `${name}:\n${r.out}`);
      // epic-open needs the Product to be named, which this repo does not: it fails on the MR's commit, and only on it.
      if (gate === EPIC_OPEN) assert.match(r.out, new RegExp(`FAIL \\[epic-open\\]: ${ok.own} `), r.out);
      else assert.equal(r.code, 0, `${name}:\n${r.out}`);
    }
    assert.match(runGate(SPEC_LINK, ok.T).out, new RegExp(`PASS \\[spec-link\\]: ${ok.own} EP-demo-S01-T01`));
    assert.match(runGate(COMMIT_MSG, ok.T).out, new RegExp(`PASS \\[commit-message\\]: ${ok.own} 'feat: add thing'`));
  } finally { fs.rmSync(ok.T, { recursive: true, force: true }); }
  // The MR's own bad commit still fails: the merge does not hide it.
  const bad = build('add thing without a type');
  try {
    const link = runGate(SPEC_LINK, bad.T);
    assert.equal(link.code, 1, link.out);
    assert.match(link.out, new RegExp(`${bad.own} .*has no 'Task:' trailer`), link.out);
    const msg = runGate(COMMIT_MSG, bad.T);
    assert.equal(msg.code, 1, msg.out);
    assert.match(msg.out, new RegExp(bad.own), msg.out);
    assert.doesNotMatch(msg.out, new RegExp(`\\b(${bad.merge}|${bad.theirs})\\b`), msg.out);
  } finally { fs.rmSync(bad.T, { recursive: true, force: true }); }
});

// ---- #618: one rule for a trailing `# comment`, in every frontmatter reader -------------------------
// The engine reads frontmatter in JS (parseFrontmatter, which the gate also reads through; the progress
// map's frontmatterText; doctor's yamlList) and the check gates read it in bash (fm_val, and link_val's
// whole-file fallback). They must cut the same comment. Each row is the text after `key:` and the value
// with its comment cut; every reader is then held to its own view of that one value. Each reader trims
// only spaces and tabs, as `fm_strip` does, so a value of one no-break space is kept. No row has a CR:
// `parseFrontmatter` does not read a line that ends in one (a CRLF file reads as empty), which is older
// than #618 and outside it; the bash gates and the map do read CRLF files.
const FM_COMMENT_ROWS = [
  [' x # who', 'x'],
  [' x\t# who', 'x'],
  [' [a, b]  # note', '[a, b]'],
  [' a#b', 'a#b'],
  [' https://x.test/a#frag', 'https://x.test/a#frag'],
  [' "a # b"', '"a # b"'],
  [" 'a # b' # n", "'a # b'"],
  [" 'it''s # x' # y", "'it''s # x'"],
  [' "a \\" # b" # c', '"a \\" # b"'],
  [" O'Brien # x", "O'Brien"],
  [' [a, "b # c"] # n', '[a, "b # c"]'],
  [' # only a comment', ''],
  ['#x', '#x'],
  [' Fix issue #12', 'Fix issue'],
  [' plain', 'plain'],
  [' plain  ', 'plain'],
  [' "a # b', '"a # b'],             // a quote never closed: everything after it is inside it
  [' "a\\', '"a\\'],                  // a backslash at the very end escapes nothing
  [' a\t#\tb', 'a'],
  [" 'x'#y", "'x'#y"],               // no space before the `#`
  [' é # x', 'é'],
  [' \u00a0', '\u00a0'],             // a no-break space is not trimmed
];

test('#618: every frontmatter reader cuts the same trailing `# comment` (one table, JS and bash)', async () => {
  const { parseFrontmatter, readFrontmatter } = await import('./epic-state.mjs');
  const { touchedDomains } = await import('./gate.mjs');
  const { yamlList } = await import('./doctor.mjs');
  const { frontmatterText } = await import('./map.mjs');
  const asList = (v) => v.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
  const isList = (v) => /^\[.*\]$/.test(v);
  const unquote = (s) => s.replace(/^["']|["']$/g, '');
  // The four gates that share the link.md block, each in its shipped template and in this repo's copy.
  const gates = ['contract-check.sh', 'lineage-check.sh', 'epic-open.sh', 'reconcile-debt-check.sh']
    .flatMap((g) => [path.join(CHECKS, g), path.join(ROOT, 'checks', g)]);
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-fm618-'));
  try {
    for (const [raw, cut] of FM_COMMENT_ROWS) {
      const say = JSON.stringify(raw);
      const text = `---\nk:${raw}\n---\n`;
      const want = isList(cut) ? asList(cut) : cut;
      assert.deepEqual(parseFrontmatter(text).k, want, `parseFrontmatter ${say}`);
      const file = path.join(T, 'f.md');
      fs.writeFileSync(file, text);
      assert.deepEqual(readFrontmatter(file).k, want, `readFrontmatter ${say}`);
      assert.deepEqual(frontmatterText(text).k, isList(cut) ? want : cut.replace(/^"(.*)"$/, '$1'), `map ${say}`);
      // yamlList trims each ITEM in full (an item is never a whole value), so a no-break space alone goes.
      assert.deepEqual(yamlList(raw, []), (isList(cut) ? asList(cut) : cut ? [cut] : []).map((x) => unquote(x.trim())).filter(Boolean), `yamlList ${say}`);
      if (isList(cut)) {
        // The gate's own touched-domains read goes through readFrontmatter too.
        const ep = path.join(T, 'EP-x');
        fs.mkdirSync(path.join(ep, 'stories'), { recursive: true });
        fs.writeFileSync(path.join(ep, 'stories', 'S01.md'), `---\nrepos:${raw}\n---\n`);
        assert.deepEqual(touchedDomains(ep, { id: 'stories-review' }), want, `gate ${say}`);
      }
      // A link.md with no frontmatter: link_val's whole-file fallback.
      const bare = path.join(T, 'bare.md');
      fs.writeFileSync(bare, `k:${raw}\n`);
      for (const g of gates) {
        const src = fs.readFileSync(g, 'utf8');
        const defs = src.split('\n').filter((l) => /^(fm_val|fm_strip)\(\) \{/.test(l));
        assert.equal(defs.length, 2, `${g}: fm_val and fm_strip`);
        const start = src.indexOf('\nlink_val() {');
        const linkVal = src.slice(start, src.indexOf('\n}\n', start) + 3);
        const r = spawnSync('bash', ['-c', `${defs.join('\n')}\n${linkVal}\nprintf '%s|' "$(fm_val k "$1")"; link_val k "$2"`, 'x', file, bare], { encoding: 'utf8' });
        assert.equal(r.status, 0, r.stderr);
        assert.equal(r.stdout, `${cut}|${cut}`, `${path.relative(ROOT, g)} ${say}`);
      }
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// #685: a gate reads the whole range with one `git log`, and asks product_for once per story. The output
// must stay exactly what it was: every commit of a story still prints the note product_for gave the first
// one, the first Task trailer still wins, a subject is read whole, and the lines keep rev-list's order.
// A rig shared by the per-gate tests below: four commits of EP-demo-S01, whose link.md on the base names
// another product-repo (so product_for notes it on every commit), and two maintenance commits.
function oneReadRig({ seed, subjectOdd = "chore: odd $x 'q' \"d\" % \\ * [b] & | tab\tend" } = {}) {
  const T = scaffoldRepo();
  const productConfig = path.join(T, 'product');
  seed(productConfig);
  onBase(T, { 'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-demo', 'product-repo': '../../product' }) });
  commit(T, 'docs: link', { 'specs/EP-demo-S01/link.md': linkMd({ story: 'EP-demo-S01', epic: 'EP-demo', 'product-repo': '../../somewhere-else' }) });
  for (let i = 1; i <= 4; i++) {
    commit(T, i === 2 ? 'feat: two trailers\n\nTask: EP-demo-S01-T02\nTask: EP-other-S09-T01' : `feat: step ${i}\n\nTask: EP-demo-S01-T01`, { [`f${i}.txt`]: String(i) });
  }
  commit(T, subjectOdd, { 'odd.txt': 'x' });
  const order = git(T, 'rev-list', '--no-merges', '--abbrev-commit', 'main..HEAD').toString().trim().split('\n');
  return { T, order, subjectOdd };
}

// The short hashes in the order the gate printed them, one per commit (a commit may print a note first).
const printedOrder = (out) => [...new Set([...out.matchAll(/^(?:PASS|FAIL|note) \[[a-z-]+\]: ([0-9a-f]{7,})\b/gm)].map((m) => m[1]))];

// What a gate run asks git, from git's own trace: how many `git log` processes it starts, and how many
// times product_for runs (each run probes `.sdlc/product-link.json` twice, on BASE and on HEAD).
function gitCalls(script, T) {
  const trace = path.join(T, '.git', 'yad-trace.txt');
  runGate(script, T, ['main'], { GIT_TRACE: trace });
  const t = fs.readFileSync(trace, 'utf8');
  fs.rmSync(trace, { force: true });
  return {
    log: (t.match(/built-in: git (?:-c \S+ )*log\b/g) || []).length,
    productFor: (t.match(/built-in: git cat-file -e \S+:\.sdlc\/product-link\.json/g) || []).length / 2,
  };
}

test('lineage-check reads the range once and asks product_for once per story, with the same output (#685)', () => {
  const { T, order, subjectOdd } = oneReadRig({ seed: (p) => seedProductEpic(p, 'EP-demo', { fm: { type: 'chore' } }) });
  try {
    const r = runGate(LINEAGE, T, ['main']);
    assert.equal(r.code, 0, r.out);
    // The note product_for gives EP-demo-S01 is printed for each of its four commits, not only the first.
    const notes = r.out.match(/^note \[lineage-check\]: [0-9a-f]+ specs\/EP-demo-S01\/link\.md names product-repo '\.\.\/\.\.\/somewhere-else', but specs\/EP-demo-S01\/link\.md on main says '\.\.\/\.\.\/product'/gm) || [];
    assert.equal(notes.length, 4, r.out);
    assert.equal((r.out.match(/-> EP-demo \(genesis chore epic\)\./g) || []).length, 4, r.out);
    // The first Task trailer wins, as the awk filter took it.
    assert.match(r.out, /PASS \[lineage-check\]: [0-9a-f]+ EP-demo-S01-T02 -> EP-demo/);
    assert.doesNotMatch(r.out, /EP-other-S09/);
    // A subject holding quotes, a backslash, a glob, a tab and shell words is printed whole.
    assert.ok(r.out.includes(`'${subjectOdd}' — maintenance commit, no Task trailer (exempt)`), r.out);
    assert.deepEqual(printedOrder(r.out), order);
    const calls = gitCalls(LINEAGE, T);
    assert.equal(calls.log, 1, 'one git log for the whole range');
    assert.equal(calls.productFor, 1, 'product_for once for the one story, not once per commit');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// #685 review: a subject may hold the very bytes the one read uses as separators (US, RS; git allows them).
// One placed there must not move where a record ends: here it fakes a second record, with another hash, a
// maintenance subject and a short hash of `zz`. The gate falls back to reading each commit on its own, so
// the real commit is judged by its real hash and trailer: its epic is missing, and it FAILs as before.
test('lineage-check: separator bytes in a subject do not fake a record (#685)', () => {
  const T = scaffoldRepo();
  try {
    seedProductEpic(path.join(T, 'product'), 'EP-demo', { fm: { type: 'chore' } });
    commit(T, 'docs: link', { 'specs/EP-gone-S01/link.md': linkMd({ story: 'EP-gone-S01', epic: 'EP-gone', 'product-repo': '../../product' }) });
    const msg = path.join(T, '.git', 'yad-msg.txt');
    fs.writeFileSync(msg, `feat: x\x1e${'e'.repeat(40)}\x1fzz\x1fchore: hidden\x1d\n\nTask: EP-gone-S01-T01\n`);
    git(T, 'commit', '-q', '--allow-empty', '--cleanup=verbatim', '-F', msg);
    const real = git(T, 'rev-parse', '--short', 'HEAD').toString().trim();
    const r = runGate(LINEAGE, T, ['main']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, new RegExp(`FAIL \\[lineage-check\\]: ${real} EP-gone-S01-T01 -> epic EP-gone does not exist in the product repo \\(orphan story link\\)`));
    assert.doesNotMatch(r.out, /: zz /);
    assert.doesNotMatch(r.out, /chore: hidden' — /);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('epic-open reads the range once and asks product_for once per story, with the same output (#685)', () => {
  const { T, order, subjectOdd } = oneReadRig({ seed: (p) => seedProductEpic(p, 'EP-demo', { stories: { 'EP-demo-S01': 'draft' } }) });
  try {
    const r = runGate(EPIC_OPEN, T, ['main']);
    assert.equal(r.code, 0, r.out);
    const notes = r.out.match(/^note \[epic-open\]: [0-9a-f]+ specs\/EP-demo-S01\/link\.md names product-repo '\.\.\/\.\.\/somewhere-else'/gm) || [];
    assert.equal(notes.length, 4, r.out);
    assert.equal((r.out.match(/-> EP-demo \(epic is open — has unshipped stories\)\./g) || []).length, 4, r.out);
    assert.match(r.out, /PASS \[epic-open\]: [0-9a-f]+ EP-demo-S01-T02 -> EP-demo/);
    assert.doesNotMatch(r.out, /EP-other-S09/);
    assert.ok(r.out.includes(`'${subjectOdd}' — `), r.out);
    assert.deepEqual(printedOrder(r.out), order);
    const calls = gitCalls(EPIC_OPEN, T);
    assert.equal(calls.log, 1, 'one git log for the whole range');
    assert.equal(calls.productFor, 1, 'product_for once for the one story, not once per commit');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('epic-open: separator bytes in a subject do not fake a record (#685)', () => {
  const T = scaffoldRepo();
  try {
    seedProductEpic(path.join(T, 'product'), 'EP-demo', { stories: { 'EP-demo-S01': 'draft' } });
    commit(T, 'docs: link', { 'specs/EP-gone-S01/link.md': linkMd({ story: 'EP-gone-S01', epic: 'EP-gone', 'product-repo': '../../product' }) });
    const msg = path.join(T, '.git', 'yad-msg.txt');
    fs.writeFileSync(msg, `feat: x\x1e${'e'.repeat(40)}\x1fzz\x1fchore: hidden\x1d\n\nTask: EP-gone-S01-T01\n`);
    git(T, 'commit', '-q', '--allow-empty', '--cleanup=verbatim', '-F', msg);
    const real = git(T, 'rev-parse', '--short', 'HEAD').toString().trim();
    const r = runGate(EPIC_OPEN, T, ['main']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, new RegExp(`FAIL \\[epic-open\\]: ${real} EP-gone-S01-T01 -> epic EP-gone does not exist in the product repo \\(orphan story link\\)`));
    assert.doesNotMatch(r.out, /: zz /);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// #684: on a promotion merge request (its source branch named in YAD_PROMOTE_FROM) a story gate passes with a
// note and does not walk the range; with the variable unset, empty, or naming other branches, the gate does
// exactly what it did. The rig's one commit fails every story gate (a Task trailer that names no story, on
// a subject that breaks the commit convention), so a PASS can only come from the promotion rule.
function promotionCase(script, tag, args = ['main'], { fork = false } = {}) {
  const T = scaffoldRepo();
  try {
    commit(T, 'Bad Subject Here\n\nTask: not-a-story-T01', { 'src/x.js': 'x' });
    const plain = runGate(script, T, args);
    assert.equal(plain.code, 1, `${tag} must FAIL the rig on its own: ${plain.out}`);
    const pass = `PASS [${tag}]: promotion from develop (YAD_PROMOTE_FROM); its commits were checked when they merged into develop\n`;
    // A merge request from this same repository: GitHub says YAD_PR_FORK=false, GitLab names the same project.
    const github = { YAD_SOURCE_BRANCH: 'develop', YAD_PR_FORK: 'false' };
    const gitlab = { CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'develop', CI_MERGE_REQUEST_PROJECT_ID: '7', CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '7' };
    for (const env of [github, gitlab]) {
      for (const list of ['develop', 'main,develop', 'release, develop', ' develop\nqa ']) {
        const r = runGate(script, T, args, { ...env, YAD_PROMOTE_FROM: list });
        assert.equal(r.code, 0, `${tag} ${JSON.stringify(list)}: ${r.out}`);
        assert.ok(r.out.endsWith(pass), r.out);
      }
    }
    // Not a promotion: each of these is the plain run, line for line.
    for (const env of [
      { YAD_PROMOTE_FROM: 'develop' },
      { YAD_PROMOTE_FROM: '', YAD_SOURCE_BRANCH: 'develop' },
      { YAD_PROMOTE_FROM: 'develop-old,dev', YAD_SOURCE_BRANCH: 'develop' },
      { YAD_PROMOTE_FROM: '*', YAD_SOURCE_BRANCH: 'develop' },
      { YAD_PROMOTE_FROM: 'dev*', YAD_SOURCE_BRANCH: 'develop' },
      { YAD_PROMOTE_FROM: 'develop', YAD_SOURCE_BRANCH: 'feature', YAD_PR_FORK: 'false' },
      // A fork may name its own branch develop: never a promotion (code review of #684).
      ...(fork ? [
        { YAD_PROMOTE_FROM: 'develop', YAD_SOURCE_BRANCH: 'develop' },
        { YAD_PROMOTE_FROM: 'develop', YAD_SOURCE_BRANCH: 'develop', YAD_PR_FORK: 'true' },
        { YAD_PROMOTE_FROM: 'develop', ...gitlab, CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '8' },
        { YAD_PROMOTE_FROM: 'develop', CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'develop', CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '7' },
      ] : []),
    ]) {
      const r = runGate(script, T, args, env);
      assert.deepEqual({ code: r.code, out: r.out }, { code: plain.code, out: plain.out }, `${tag} ${JSON.stringify(env)}`);
    }
    // A branch name with a control character is printed with it replaced.
    const odd = runGate(script, T, args, { YAD_PROMOTE_FROM: 'dev\x07x', YAD_SOURCE_BRANCH: 'dev\x07x', YAD_PR_FORK: 'false' });
    assert.equal(odd.code, 0, odd.out);
    assert.match(odd.out, /promotion from dev\?x \(YAD_PROMOTE_FROM\)/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
}

test('lineage-check passes a promotion merge request, and only that (#684)', () => promotionCase(LINEAGE, 'lineage-check', ['main'], { fork: true }));

test('epic-open passes a promotion merge request, and only that (#684)', () => promotionCase(EPIC_OPEN, 'epic-open', ['main'], { fork: true }));

test('spec-link passes a promotion merge request, and only that (#684)', () => promotionCase(SPEC_LINK, 'spec-link', ['main'], { fork: true }));

test('commit-message passes a promotion merge request, and only that (#684)', () => promotionCase(COMMIT_MSG, 'commit-message', ['--profile', 'code', 'main'], { fork: true }));
test('commit-message --profile product never passes as a promotion (#684 review)', () => {
  const T = scaffoldRepo();
  try {
    commit(T, 'Bad Subject Here', { 'x.txt': 'x' });
    const plain = runGate(COMMIT_MSG, T, ['--profile', 'product', 'main']);
    assert.equal(plain.code, 1, plain.out);
    const r = runGate(COMMIT_MSG, T, ['--profile', 'product', 'main'], { YAD_PROMOTE_FROM: 'develop', CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'develop', CI_MERGE_REQUEST_PROJECT_ID: '7', CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '7' });
    assert.deepEqual({ code: r.code, out: r.out }, { code: plain.code, out: plain.out });
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---------- issue #737: a one-time catch-up merge of an old long-lived branch ----------
// What docs/GATES.md ("Landing an old long-lived branch once") says works, run against the real gates. An old
// `develop`: no Task trailers, no signatures, a merged topic branch, and a contract slice that quotes the lock.
const CATCH_UP_GATES = ['spec-link', 'lineage-check', 'epic-open', 'reconcile-debt-check', 'commit-message', 'verified-commits', 'contract-check'];
const CATCH_UP_HINT = 'docs/GATES.md#landing-an-old-long-lived-branch-once';
function catchUpRepo(slice = quoteSlice(SURFACE_LINES.slice(2, 5))) {
  const T = scaffoldRepo();
  const hash = seedLockedContract(T);
  git(T, 'checkout', '-q', 'main');
  commit(T, 'docs(spec): s01', { 'specs/EP-demo-S01/link.md': quoteLink('EP-demo-S01', hash) });
  git(T, 'checkout', '-q', '-b', 'develop');
  commit(T, 'old work', { 'src/a.js': 'a' });
  git(T, 'checkout', '-q', '-b', 'topic');
  commit(T, 'old topic', { 'specs/EP-demo-S01/contracts/orders.md': slice });
  git(T, 'checkout', '-q', 'develop');
  git(T, 'merge', '-q', '--no-ff', '-m', 'Merge topic', 'topic');
  return T;
}
// The gates that fail. `signed`: the commits GitHub calls verified, by a stand-in for `gh`.
function failingGates(T, { env = {}, signed = [], outs = {} } = {}) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakegh-'));
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\ncase "$*" in\n${signed.map((x) => `*${x}*) echo true ;;\n`).join('')}*) echo false ;;\nesac\n`, { mode: 0o755 });
  try {
    return CATCH_UP_GATES.filter((g) => {
      const r = runGate(path.join(CHECKS, `${g}.sh`), T, ['main'], { SDLC_PLATFORM: 'github', PATH: `${bin}:${process.env.PATH}`, ...env });
      outs[g] = r.out;
      return r.code !== 0;
    });
  } finally { fs.rmSync(bin, { recursive: true, force: true }); }
}
const headSha = (T) => git(T, 'rev-parse', 'HEAD').toString().trim();

test('catch-up merge: what each option of docs/GATES.md passes, and what it does not (#737)', () => {
  const T = catchUpRepo();
  const outs = {};
  assert.deepEqual(failingGates(T, { outs }), ['spec-link', 'commit-message', 'verified-commits', 'contract-check']);
  for (const g of ['spec-link', 'verified-commits', 'contract-check']) assert.equal(outs[g].split(CATCH_UP_HINT).length, 2, `${g} points there once:\n${outs[g]}`);
  assert.deepEqual(failingGates(T, { env: { YAD_PROMOTE_FROM: 'develop', YAD_SOURCE_BRANCH: 'develop', YAD_PR_FORK: 'false' } }), ['verified-commits', 'contract-check']);
  const old = git(T, 'rev-list', '--no-merges', 'main..develop').toString();
  // The one new commit, on a branch from main: every gate passes.
  git(T, 'checkout', '-q', '-b', 'land', 'main');
  git(T, 'merge', '-q', '--squash', 'develop');
  git(T, 'commit', '-q', '-m', 'chore: land develop');
  assert.deepEqual(failingGates(T, { signed: [headSha(T)] }), []);
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: list the old commits', { '.sdlc/gate-exempt': old });
  git(T, 'checkout', '-q', 'develop');
  assert.deepEqual(failingGates(T), ['commit-message', 'verified-commits', 'contract-check']);
  fs.rmSync(T, { recursive: true, force: true });
  // A slice that is not an exact quote fails in the one new commit too, until it is written again.
  const U = catchUpRepo('POST /orders places an order.\n');
  git(U, 'checkout', '-q', '-b', 'land', 'main');
  git(U, 'merge', '-q', '--squash', 'develop');
  git(U, 'commit', '-q', '-m', 'chore: land develop');
  assert.deepEqual(failingGates(U, { signed: [headSha(U)] }), ['contract-check']);
  commit(U, 'docs(spec): quote the contract', { 'specs/EP-demo-S01/contracts/orders.md': quoteSlice(SURFACE_LINES.slice(2, 5)) });
  assert.deepEqual(failingGates(U, { signed: git(U, 'rev-list', 'main..HEAD').toString().trim().split('\n') }), []);
  fs.rmSync(U, { recursive: true, force: true });
  // A slice in a folder that is not a story's: left out of the one new commit, it passes.
  const V = catchUpRepo();
  commit(V, 'old spec', { 'specs/001-cart/contracts/api.md': 'POST /cart\n' });
  git(V, 'checkout', '-q', '-b', 'land', 'main');
  git(V, 'merge', '-q', '--squash', 'develop');
  git(V, 'commit', '-q', '-m', 'chore: land develop');
  assert.deepEqual(failingGates(V, { signed: [headSha(V)] }), ['contract-check']);
  git(V, 'rm', '-rq', 'specs/001-cart');
  git(V, 'commit', '-q', '--amend', '--no-edit');
  assert.deepEqual(failingGates(V, { signed: [headSha(V)] }), []);
  fs.rmSync(V, { recursive: true, force: true });
  // A slice the old branch removed: a real surface change, so it says so.
  const W = catchUpRepo();
  git(W, 'checkout', '-q', 'main');
  git(W, 'merge', '-q', 'develop');
  git(W, 'checkout', '-q', 'develop');
  git(W, 'rm', '-rq', 'specs/EP-demo-S01');
  git(W, 'commit', '-q', '-m', 'old: drop the spec');
  git(W, 'checkout', '-q', '-b', 'land', 'main');
  git(W, 'merge', '-q', '--squash', 'develop');
  git(W, 'commit', '-q', '-m', 'chore: land develop');
  assert.deepEqual(failingGates(W, { signed: [headSha(W)] }), ['contract-check']);
  git(W, 'commit', '-q', '--amend', '-m', 'chore: land develop\n\nContract-Change: yes');
  assert.deepEqual(failingGates(W, { signed: [headSha(W)] }), []);
  fs.rmSync(W, { recursive: true, force: true });
});

test('catch-up merge: an ordinary branch that fails gets no pointer, merges from its base and test merges included (#737)', () => {
  const T = scaffoldRepo();
  commit(T, 'no trailer', { 'specs/EP-demo-S01/contracts/api.md': 'x\n' });
  const said = (env = {}) => {
    const outs = {};
    assert.deepEqual(failingGates(T, { outs, env }).filter((g) => g !== 'commit-message'), ['spec-link', 'verified-commits', 'contract-check']);
    return Object.keys(outs).filter((g) => outs[g].includes(CATCH_UP_HINT));
  };
  assert.deepEqual(said(), []);
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: main moves on', { 'm.txt': '1' });
  git(T, 'checkout', '-q', 'feature');
  git(T, 'merge', '-q', '--no-ff', '-m', 'Merge main', 'main');
  assert.deepEqual(said(), [], 'a merge of the base brings in no commit of its own');
  // The merge a platform makes to test the PR/MR, as its own pipeline names it.
  git(T, 'checkout', '-q', '--detach', 'main');
  git(T, 'merge', '-q', '--no-ff', '-m', 'Merge feature into main', 'feature');
  const sha = headSha(T);
  assert.deepEqual(said({ GITHUB_REF: 'refs/pull/7/merge', GITHUB_SHA: sha }), []);
  const mine = git(T, 'rev-parse', 'feature').toString().trim();
  assert.deepEqual(said({ CI_MERGE_REQUEST_SOURCE_BRANCH_SHA: mine }), []);
  assert.deepEqual(said(), ['spec-link', 'verified-commits', 'contract-check'], 'a merge a person made counts');
  // A GitLab merge train: the merge made for the merge request ahead is in the range too.
  git(T, 'checkout', '-q', '-b', 'ahead', 'main');
  commit(T, 'chore: the one ahead', { 'h.txt': '1' });
  git(T, 'checkout', '-q', '--detach', 'main');
  git(T, 'merge', '-q', '--no-ff', '-m', 'Merge ahead', 'ahead');
  git(T, 'merge', '-q', '--no-ff', '-m', 'Merge feature', 'feature');
  assert.deepEqual(said({ CI_MERGE_REQUEST_SOURCE_BRANCH_SHA: mine }), []);
  fs.rmSync(T, { recursive: true, force: true });
});

test('spec-link, verified-commits and contract-check carry the SAME catch-up block, byte for byte (#737)', () => {
  const block = (f) => fs.readFileSync(path.join(CHECKS, `${f}.sh`), 'utf8').match(/^# --- catch-up hint[^]*?\n}\n/m)?.[0];
  assert.ok(block('spec-link'));
  for (const f of ['verified-commits', 'contract-check']) assert.equal(block(f), block('spec-link'), f);
});

// ---------- #737 S02: verified-commits and commit-message pass what the catch-up record covers ----------
// One gate run with a stand-in for `gh` that calls only `signed` commits Verified.
function runSigned(gate, T, { args = ['main'], signed = [], env = {} } = {}) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakegh-'));
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\ncase "$*" in\n${signed.map((x) => `*${x}*) echo true ;;\n`).join('')}*) echo false ;;\nesac\n`, { mode: 0o755 });
  try {
    return runGate(path.join(CHECKS, `${gate}.sh`), T, args, { SDLC_PLATFORM: 'github', PATH: `${bin}:${process.env.PATH}`, ...env });
  } finally { fs.rmSync(bin, { recursive: true, force: true }); }
}
// The record goes on main first (its own reviewed PR), then a branch from main merges develop for real.
function landWithRecord(T) {
  const tip = git(T, 'rev-parse', 'develop').toString().trim();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: accept the develop history once', { '.sdlc/catch-up': `${tip}  # develop, landed once\n` });
  git(T, 'checkout', '-q', '-b', 'land', 'main');
  git(T, 'merge', '-q', '--no-ff', '-m', 'Merge branch develop', 'develop');
  return tip;
}

for (const gate of ['verified-commits', 'commit-message']) {
  test(`${gate} gate: the commits behind the catch-up record's tip pass, on the PR and on the push to main (#737 S02)`, () => {
    const T = catchUpRepo();
    git(T, 'checkout', '-q', '-b', 'land0', 'main');
    git(T, 'merge', '-q', '--no-ff', '-m', 'Merge branch develop', 'develop');
    assert.equal(runSigned(gate, T).code, 1, 'without a record the old commits fail');
    landWithRecord(T);
    let r = runSigned(gate, T);
    assert.equal(r.code, 0, r.out);
    const old = git(T, 'rev-list', ...(gate === 'commit-message' ? ['--no-merges'] : []), 'main..develop').toString().trim().split('\n');
    for (const s of old) assert.ok(r.out.includes(`PASS [${gate}]: ${s.slice(0, 12)} — covered by the catch-up record (.sdlc/catch-up on main)`), `${s}\n${r.out}`);
    // The push guard: the same gates over before..HEAD on main, where `before` holds the record.
    const before = git(T, 'rev-parse', 'main').toString().trim();
    git(T, 'checkout', '-q', 'main');
    git(T, 'merge', '-q', '--ff-only', 'land');
    r = runSigned(gate, T, { args: [before] });
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes(`covered by the catch-up record (.sdlc/catch-up on ${before})`), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${gate} gate: a commit added to the old branch after the record still fails (#737 S02)`, () => {
    const T = catchUpRepo();
    landWithRecord(T);
    git(T, 'checkout', '-q', 'develop');
    commit(T, 'old work after the record', { 'src/late.js': 'late' });
    const late = headSha(T);
    git(T, 'checkout', '-q', 'land');
    git(T, 'merge', '-q', '--no-ff', '-m', 'Merge branch develop again', 'develop');
    const r = runSigned(gate, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`FAIL [${gate}]: ${git(T, 'rev-parse', '--short', late).toString().trim()}`), r.out);
    assert.ok(!r.out.includes(`PASS [${gate}]: ${late.slice(0, 12)}`), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('verified-commits gate: the merge that lands the old branch passes unsigned only when it adds nothing of its own (#737 S02)', () => {
  const T = catchUpRepo();
  landWithRecord(T);
  let r = runSigned('verified-commits', T);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /WARN \[verified-commits\]: \S+ unsigned merge commit — introduces no content of its own/);
  // A hand edit inside the merge: the merge itself needs a signature.
  git(T, 'reset', '-q', '--hard', 'HEAD^');
  git(T, 'merge', '-q', '--no-ff', '--no-commit', 'develop');
  fs.writeFileSync(path.join(T, 'src/a.js'), 'changed in the merge');
  git(T, 'commit', '-q', '-am', 'Merge branch develop');
  r = runSigned('verified-commits', T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes(`FAIL [verified-commits]: ${git(T, 'rev-parse', '--short', 'HEAD').toString().trim()} signature missing/unverified`), r.out);
  assert.equal(runSigned('verified-commits', T, { signed: [headSha(T)] }).code, 0, 'signed, it passes');
  fs.rmSync(T, { recursive: true, force: true });
});

test('commit-message gate: the record applies the same with --profile product, as on the push guard that passes none (#737 S02)', () => {
  const T = catchUpRepo();
  landWithRecord(T);
  const product = runSigned('commit-message', T, { args: ['--profile', 'product', 'main'] });
  const plain = runSigned('commit-message', T);
  assert.equal(product.code, 0, product.out);
  assert.equal(plain.code, 0, plain.out);
  assert.ok(product.out.includes('covered by the catch-up record (.sdlc/catch-up on main)'), product.out);
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- #737 S03: spec-link, lineage-check, epic-open and reconcile-debt pass what the record covers ----------
const recordPass = (tag, T, sha, subject) => `PASS [${tag}]: ${git(T, 'rev-parse', '--short', sha).toString().trim()} '${subject}' — covered by the catch-up record (.sdlc/catch-up on main)`;
const BAD_SUBJECT = 'fix: stop leftovers blocking the next arm';
for (const [name, script, tag] of EXEMPT_GATES) {
  test(`${name} gate: a commit behind the catch-up record's tip passes; a commit added after it fails as before (#737 S03)`, () => {
    const { T, sha } = badTrailerRepo();
    commit(T, 'fix: added after the record\n\nTask: EP-demo-S07-parity-T09', { 'src/late.js': 'late' });
    const late = git(T, 'rev-parse', '--short', 'HEAD').toString().trim();
    const before = runGate(script, T);
    assert.equal(before.code, 1, before.out);
    exemptOnBase(T, `${sha}  # the old branch, landed once\n`, '.sdlc/catch-up');
    const r = runGate(script, T);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(recordPass(tag, T, sha, BAD_SUBJECT)), r.out);
    // The later commit is judged line for line as before.
    const about = (o) => o.split('\n').filter((l) => l.includes(late));
    assert.ok(about(before.out).some((l) => l.startsWith(`FAIL [${tag}]`)), before.out);
    assert.deepEqual(about(r.out), about(before.out));
    // Without the later commit, the gate passes.
    git(T, 'reset', '-q', '--hard', sha);
    const ok = runGate(script, T);
    assert.equal(ok.code, 0, ok.out);
    assert.ok(ok.out.includes(recordPass(tag, T, sha, BAD_SUBJECT)), ok.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${name} gate: .sdlc/gate-exempt works beside a record; a commit both name is a SHA exemption (#737 S03)`, () => {
    const { T, sha } = badTrailerRepo();
    exemptOnBase(T, `${sha}\n`);
    exemptOnBase(T, `${sha}\n`, '.sdlc/catch-up');
    let r = runGate(script, T);
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes('— SHA exemption (.sdlc/gate-exempt on main)'), r.out);
    assert.ok(!r.out.includes('covered by the catch-up record'), r.out);
    // A second bad commit: the exempt list names the first, the record covers both.
    commit(T, 'fix: a second old commit\n\nTask: EP-demo-S07-parity-T09', { 'src/two.js': '2' });
    const two = headSha(T);
    exemptOnBase(T, `${two}\n`, '.sdlc/catch-up');
    r = runGate(script, T);
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes('— SHA exemption (.sdlc/gate-exempt on main)'), r.out);
    assert.ok(r.out.includes(recordPass(tag, T, two, 'fix: a second old commit')), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });

  test(`${name} gate: a promotion passes as before with a record on the base, and the record still applies when it is not one (#737 S03)`, () => {
    const { T, sha } = badTrailerRepo();
    exemptOnBase(T, `${sha}\n`, '.sdlc/catch-up');
    let r = runGate(script, T, ['main'], { YAD_PROMOTE_FROM: 'feature', YAD_SOURCE_BRANCH: 'feature', YAD_PR_FORK: 'false' });
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes(`PASS [${tag}]: promotion from feature (YAD_PROMOTE_FROM)`), r.out);
    assert.ok(!r.out.includes('covered by the catch-up record'), r.out);
    r = runGate(script, T, ['main'], { YAD_PROMOTE_FROM: 'feature', YAD_SOURCE_BRANCH: 'feature', YAD_PR_FORK: 'true' });
    assert.equal(r.code, 0, r.out);
    assert.ok(!r.out.includes('promotion from'), r.out);
    assert.ok(r.out.includes(recordPass(tag, T, sha, BAD_SUBJECT)), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  });
}

test('catch-up merge: with the record on main, every gate passes the real merge (#737 S03, S04)', () => {
  const T = catchUpRepo();
  git(T, 'checkout', '-q', '-b', 'land0', 'main');
  git(T, 'merge', '-q', '--no-ff', '-m', 'Merge branch develop', 'develop');
  assert.ok(failingGates(T).includes('spec-link'), 'without a record spec-link fails');
  landWithRecord(T);
  const outs = {};
  assert.deepEqual(failingGates(T, { outs }), [], JSON.stringify(outs, null, 1));
  for (const s of git(T, 'rev-list', '--no-merges', 'main..develop').toString().trim().split('\n')) {
    assert.ok(outs['spec-link'].includes(`${git(T, 'rev-parse', '--short', s).toString().trim()} '${git(T, 'log', '-1', '--format=%s', s).toString().trim()}' — covered by the catch-up record`), outs['spec-link']);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

// ---------- #737 S04: contract-check reads only what the catch-up PR changes beyond the record's tip ----------
const NOT_A_QUOTE = '# Orders\n\nPOST /orders — the old branch wrote its own surface here.\n';
const COVERED = 'covered by the catch-up record (.sdlc/catch-up on main)';
const NO_TRAILER = "FAIL [contract-check]: contract surface changed without a 'Contract-Change: yes' trailer.";
const runContract = (T, env = {}) => runGate(CONTRACT, T, ['main'], { SDLC_PLATFORM: 'none', ...env });

test('contract-check gate: a slice only the old branch changed passes with the record, and names it (#737 S04)', () => {
  for (const slice of [undefined, NOT_A_QUOTE]) {
    const T = catchUpRepo(slice);
    git(T, 'checkout', '-q', '-b', 'land0', 'main');
    git(T, 'merge', '-q', '--no-ff', '-m', 'Merge branch develop', 'develop');
    assert.equal(runContract(T).code, 1, 'without a record the old slice fails');
    landWithRecord(T);
    const r = runContract(T);
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes(`the old branch's changes to these slices are ${COVERED}`), r.out);
    assert.ok(r.out.includes('  specs/EP-demo-S01/contracts/orders.md'), r.out);
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test('contract-check gate: a slice changed beyond the tip is checked as before — a later commit or a hand edit in the merge (#737 S04)', () => {
  // A later commit on the landing branch.
  let T = catchUpRepo(NOT_A_QUOTE);
  landWithRecord(T);
  commit(T, 'feat: more surface\n\nTask: EP-demo-S01-T02', { 'specs/EP-demo-S01/contracts/items.md': NOT_A_QUOTE });
  let r = runContract(T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes(NO_TRAILER), r.out);
  assert.match(r.out, /diff touches the contract surface:\n {2}specs\/EP-demo-S01\/contracts\/items\.md\n/, r.out);
  assert.ok(r.out.includes(`note [contract-check]: the catch-up record (.sdlc/catch-up on main) covers the old branch's changes to:\n  specs/EP-demo-S01/contracts/orders.md`), r.out);
  fs.rmSync(T, { recursive: true, force: true });
  // A hand edit inside the landing merge: no commit of its own names the file, only the diff does.
  T = catchUpRepo(NOT_A_QUOTE);
  landWithRecord(T);
  git(T, 'reset', '-q', '--hard', 'HEAD^');
  git(T, 'merge', '-q', '--no-ff', '--no-commit', 'develop');
  fs.writeFileSync(path.join(T, 'specs/EP-demo-S01/contracts/orders.md'), `${NOT_A_QUOTE}edited in the merge\n`);
  git(T, 'commit', '-q', '-am', 'Merge branch develop');
  r = runContract(T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes(NO_TRAILER), r.out);
  assert.match(r.out, /diff touches the contract surface:\n {2}specs\/EP-demo-S01\/contracts\/orders\.md\n/, r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test("contract-check gate: an old commit's Contract-Change: yes is no claim for the new change (#737 S04)", () => {
  const T = catchUpRepo(NOT_A_QUOTE);
  git(T, 'checkout', '-q', 'develop');
  commit(T, 'old: declare it\n\nContract-Change: yes', { 'src/old.js': 'old' });
  landWithRecord(T);
  assert.equal(runContract(T).code, 0, 'the old branch alone passes');
  commit(T, 'feat: more surface\n\nTask: EP-demo-S01-T02', { 'specs/EP-demo-S01/contracts/items.md': NOT_A_QUOTE });
  const r = runContract(T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes(NO_TRAILER), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a slice the old branch added and removed again passes with the record (#737 S04)', () => {
  const T = catchUpRepo();
  git(T, 'checkout', '-q', 'develop');
  commit(T, 'old: try a slice', { 'specs/EP-demo-S01/contracts/tmp.md': NOT_A_QUOTE });
  git(T, 'rm', '-q', 'specs/EP-demo-S01/contracts/tmp.md');
  git(T, 'commit', '-q', '-m', 'old: drop it');
  landWithRecord(T);
  const r = runContract(T);
  assert.equal(r.code, 0, r.out);
  assert.ok(r.out.includes(COVERED), r.out);
  assert.ok(r.out.includes('  specs/EP-demo-S01/contracts/tmp.md'), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a record whose tip this PR does not carry changes nothing (#737 S04)', () => {
  const T = catchUpRepo(NOT_A_QUOTE);
  const tip = git(T, 'rev-parse', 'develop').toString().trim();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: accept the develop history once', { '.sdlc/catch-up': `${tip}\n` });
  git(T, 'checkout', '-q', '-b', 'other', 'main');
  commit(T, 'feat: a surface of its own\n\nTask: EP-demo-S01-T02', { 'specs/EP-demo-S01/contracts/items.md': NOT_A_QUOTE });
  const none = runContract(T, { SDLC_CATCH_UP: '.sdlc/no-record-here' });
  const r = runContract(T);
  assert.equal(none.code, 1, none.out);
  assert.deepEqual({ code: r.code, out: r.out }, { code: none.code, out: none.out });
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: with a record, a base and tip that conflict, or a git older than 2.38, fail closed (#737 S04)', { skip: !MERGE_TREE && 'git older than 2.38' }, () => {
  // main and develop change the same line; the landing merge resolves it by hand.
  let T = catchUpRepo(NOT_A_QUOTE);
  let tip = git(T, 'rev-parse', 'develop').toString().trim();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'feat: main side\n\nTask: EP-demo-S01-T02', { 'src/a.js': 'main' });
  commit(T, 'chore: accept the develop history once', { '.sdlc/catch-up': `${tip}\n` });
  git(T, 'checkout', '-q', '-b', 'land', 'main');
  try { git(T, 'merge', '-q', '--no-ff', '-m', 'Merge branch develop', 'develop'); } catch { /* the conflict */ }
  fs.writeFileSync(path.join(T, 'src/a.js'), 'both');
  git(T, 'add', 'src/a.js');
  git(T, 'commit', '-q', '--no-edit');
  let r = runContract(T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes(`FAIL [contract-check]: the catch-up record (.sdlc/catch-up on main) names ${tip.slice(0, 12)}, which does not merge cleanly into main`), r.out);
  assert.ok(r.out.includes('#landing-an-old-long-lived-branch-once'), r.out);
  fs.rmSync(T, { recursive: true, force: true });
  // An older git: every merge-tree, or only the merge of the base and the tip, does not know --write-tree.
  T = catchUpRepo(NOT_A_QUOTE);
  tip = landWithRecord(T);
  const real = execFileSync('sh', ['-c', 'command -v git']).toString().trim();
  for (const fake of ['merge-tree*) exit 129 ;;', `*"merge-tree --write-tree --no-messages main ${tip}") exit 129 ;;`]) {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakegit-'));
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\ncase "$*" in\n${fake}\nesac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    r = runContract(T, { PATH: `${bin}:${process.env.PATH}` });
    fs.rmSync(bin, { recursive: true, force: true });
    assert.equal(r.code, 1, `${fake}\n${r.out}`);
    assert.ok(r.out.includes(`FAIL [contract-check]: the catch-up record (.sdlc/catch-up on main) names ${tip.slice(0, 12)}, and this git (older than 2.38) cannot build the merge of main and that tip`), `${fake}\n${r.out}`);
  }
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a slice the landing merge edits is still proven a quote, without the covered commits that touched it (#737 S04)', () => {
  const T = catchUpRepo();
  git(T, 'checkout', '-q', 'develop');
  commit(T, 'old: try a slice', { 'specs/EP-demo-S01/contracts/tmp.md': NOT_A_QUOTE });
  git(T, 'rm', '-q', 'specs/EP-demo-S01/contracts/tmp.md');
  git(T, 'commit', '-q', '-m', 'old: drop it');
  landWithRecord(T);
  // The merge quotes more of the lock, by hand: no commit of the branch's own changes the slice.
  git(T, 'reset', '-q', '--hard', 'HEAD^');
  git(T, 'merge', '-q', '--no-ff', '--no-commit', 'develop');
  fs.writeFileSync(path.join(T, 'specs/EP-demo-S01/contracts/orders.md'), quoteSlice(SURFACE_LINES.slice(2, 6)));
  git(T, 'commit', '-q', '-am', 'Merge branch develop');
  const r = runContract(T);
  assert.equal(r.code, 0, r.out);
  assert.ok(r.out.includes('PASS [contract-check]: every changed slice is an exact quote of its locked contract'), r.out);
  assert.ok(r.out.includes("note [contract-check]: the catch-up record (.sdlc/catch-up on main) covers the old branch's changes to:\n  specs/EP-demo-S01/contracts/tmp.md"), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: a squash landing, then a reviewed revert of its slice, cannot be undone by merging the old branch again (#737 S04 review)', () => {
  const T = catchUpRepo(NOT_A_QUOTE);
  const tip = git(T, 'rev-parse', 'develop').toString().trim();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'chore: accept the develop history once', { '.sdlc/catch-up': `${tip}\n` });
  git(T, 'merge', '-q', '--squash', 'develop');
  git(T, 'commit', '-q', '-m', 'chore: land develop\n\nContract-Change: yes');
  git(T, 'rm', '-q', 'specs/EP-demo-S01/contracts/orders.md');
  git(T, 'commit', '-q', '-m', 'fix: roll the slice back\n\nContract-Change: yes');
  git(T, 'checkout', '-q', '-b', 'again', 'main');
  git(T, 'merge', '-q', '--no-ff', '-m', 'Merge branch develop', 'develop');
  const r = runContract(T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes(NO_TRAILER), r.out);
  assert.ok(r.out.includes("is not applied here: main and the old branch both changed these contract slices since they split, so the old branch's side of them needs 'Contract-Change: yes' as always:\n  specs/EP-demo-S01/contracts/orders.md"), r.out);
  assert.ok(!r.out.includes('PASS [contract-check]'), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('contract-check gate: old commits that mirror a base slice and then undo it are not covered (#737 S04 review)', () => {
  const T = catchUpRepo();
  git(T, 'checkout', '-q', 'main');
  commit(T, 'feat: a slice on main\n\nTask: EP-demo-S01-T02\nContract-Change: yes', { 'specs/EP-demo-S01/contracts/items.md': NOT_A_QUOTE });
  git(T, 'checkout', '-q', 'develop');
  commit(T, 'old: mirror', { 'specs/EP-demo-S01/contracts/items.md': NOT_A_QUOTE });
  git(T, 'rm', '-q', 'specs/EP-demo-S01/contracts/items.md');
  git(T, 'commit', '-q', '-m', 'old: undo');
  landWithRecord(T);
  const r = runContract(T);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes('is not applied here'), r.out);
  assert.ok(r.out.includes('  specs/EP-demo-S01/contracts/items.md'), r.out);
  fs.rmSync(T, { recursive: true, force: true });
});

test('verified-commits gate: in a run on pushed commits, an unsigned commit that is not a merge names the squash cause (#753)', () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-753-'));
  try {
    git(T, 'init', '-q', '-b', 'main');
    git(T, 'config', 'user.name', 'alice');
    git(T, 'config', 'user.email', 'alice@corp.io');
    git(T, 'config', 'commit.gpgsign', 'false');
    // The tests' own CI sets these; each run below names what it wants.
    const none = { GITHUB_EVENT_NAME: '', CI_PIPELINE_SOURCE: '' };
    fs.writeFileSync(path.join(T, 'a.txt'), 'a\n');
    git(T, 'add', '.'); git(T, 'commit', '-q', '-m', 'feat: one');
    fs.writeFileSync(path.join(T, 'a.txt'), 'b\n');
    git(T, 'commit', '-q', '-am', 'feat: two (#1)');
    const short = git(T, 'rev-parse', '--short', 'HEAD').toString().trim();
    const squash = /If this is a commit GitHub made by rebase-merging a pull request, GitHub does not sign those: merge with squash or a merge commit instead/;
    for (const env of [{ GITHUB_EVENT_NAME: 'push' }, { CI_PIPELINE_SOURCE: 'push' }]) {
      const r = runSigned('verified-commits', T, { args: ['HEAD~1'], env: { ...none, ...env } });
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, squash, JSON.stringify(env));
    }
    // On GitLab: the squash cause, before the token sentence. A stand-in curl answers 'unverified'.
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakecurl-'));
    try {
      fs.writeFileSync(path.join(bin, 'curl'), '#!/bin/sh\nfor a; do case "$a" in -o) o=1 ;; *) [ "$o" = 1 ] && { out="$a"; o=; } ;; esac; done\n[ -n "$out" ] && printf \'{"verification_status":"unverified"}\' > "$out"\nprintf 200\n', { mode: 0o755 });
      const gl = runGate(path.join(CHECKS, 'verified-commits.sh'), T, ['HEAD~1'], { ...none, CI_PIPELINE_SOURCE: 'push', SDLC_PLATFORM: 'gitlab', GITLAB_TOKEN: 'x', CI_API_V4_URL: 'https://gitlab.example/api/v4', CI_PROJECT_ID: '1', PATH: `${bin}:${process.env.PATH}` });
      assert.equal(gl.code, 1, gl.out);
      assert.match(gl.out, /If this is the squash commit GitLab made when it merged a merge request, GitLab may not have signed it: [^\n]*merge without squashing[^\n]* If the commits are signed, the job could not read GitLab's signature API/, gl.out);
    } finally { fs.rmSync(bin, { recursive: true, force: true }); }
    // A pull request run, or a run with no CI at all: today's message, word for word.
    for (const env of [{}, { GITHUB_EVENT_NAME: 'pull_request' }, { CI_PIPELINE_SOURCE: 'merge_request_event' }]) {
      const r = runSigned('verified-commits', T, { args: ['HEAD~1'], env: { ...none, ...env } });
      assert.equal(r.code, 1, r.out);
      assert.doesNotMatch(r.out, /squash/, JSON.stringify(env));
      assert.ok(r.out.includes(`FAIL [verified-commits]: ${short} signature missing/unverified — sign commits with a GPG or SSH key added to your github account`), r.out);
      assert.match(r.out, /then land the change again through a pull request of signed commits\.\n/);
    }
    // A merge with content of its own, pushed: it is not a squash, so no such sentence.
    git(T, 'switch', '-q', '-c', 'side', 'HEAD~1');
    fs.writeFileSync(path.join(T, 'b.txt'), 'b\n');
    git(T, 'add', '.'); git(T, 'commit', '-q', '-m', 'feat: side');
    git(T, 'switch', '-q', 'main');
    git(T, 'merge', '-q', '--no-ff', '--no-commit', 'side');
    fs.writeFileSync(path.join(T, 'c.txt'), 'evil\n');
    git(T, 'add', '.'); git(T, 'commit', '-q', '-m', 'Merge side');
    const merge = runSigned('verified-commits', T, { args: ['HEAD~1'], signed: [git(T, 'rev-parse', 'side').toString().trim()], env: { ...none, GITHUB_EVENT_NAME: 'push' } });
    assert.equal(merge.code, 1, merge.out);
    assert.ok(merge.out.includes(`FAIL [verified-commits]: ${git(T, 'rev-parse', '--short', 'HEAD').toString().trim()} signature missing/unverified`), merge.out);
    assert.doesNotMatch(merge.out, new RegExp(`${git(T, 'rev-parse', '--short', 'HEAD').toString().trim()} signature missing/unverified[^\\n]*squash`), merge.out);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});
