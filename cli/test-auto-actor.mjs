// EP-autopilot-S09: honest records — the `actor` block on closings, Build step closes, trust runs and ships;
// the `Autopilot-Run` trailer through the gates; gate-sync copying the actor from a merged Autopilot PR; and
// `yad status` showing an agent's act apart. TC-57 to TC-61.
// Every case runs on a temp folder with fixed inputs and injected platform answers: no test reaches the
// network, the real home or the developer's platform login.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_PLATFORM_READ = '0';
process.env.YAD_CAPTURE = '0';
// The in-process cases (buildShip, gateCi, buildStatus) read a home of their own, never the real one.
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-actor-home0-'));

const A = await import('./auto/actor.mjs');
const { closingRecord, advanceState } = await import('./epic-state.mjs');
const { planStart, planStep, trustEntry, buildShip } = await import('./build.mjs');
const { writeJSON } = await import('./lib.mjs');
const { writeTrustRun } = await import('./ledger.mjs');

const tmp = (name = 'yad-actor-') => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const GIT_ENV = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/.test(k))), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe', env: GIT_ENV }).toString().trim();
const write = (dir, files) => {
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
};
// Run `fn` with the console quiet; the lines it printed are returned with its result.
async function quiet(fn) {
  const lines = [];
  const keep = { log: console.log, error: console.error, warn: console.warn };
  console.log = console.error = console.warn = (...a) => lines.push(a.join(' '));
  try { return { value: await fn(), out: lines.join('\n') }; } finally { Object.assign(console, keep); }
}

// An actor block per the contract.
const ACTOR = Object.freeze({ kind: 'agent', track: 'autopilot', run: 'R-20261216-01', role: 'build', assistant: 'claude-code', assistantVersion: '2.1.0', model: 'claude-opus-5-5', effort: 'high', session: 'sess-0001' });

// ---- T02: the actor block --------------------------------------------------------------------------------

test('actor: a block per the contract is kept, in the contract key order', () => {
  const shuffled = Object.fromEntries(Object.entries(ACTOR).reverse());
  const got = A.actorBlock(shuffled);
  assert.deepEqual(got, ACTOR);
  assert.deepEqual(Object.keys(got), A.ACTOR_KEYS);
  for (const role of A.ACTOR_ROLES) assert.ok(A.actorBlock({ ...ACTOR, role }), role);
  // The runner is no model session (S04): its block is the same with null model, effort and session.
  const asRunner = { model: null, effort: null, session: null };
  for (const assistant of A.ACTOR_ASSISTANTS) assert.ok(A.actorBlock({ ...ACTOR, assistant, ...(assistant === A.RUNNER ? asRunner : {}) }), assistant);
});

test('actor: all or nothing — a missing key, an extra key or a bad value is no block', () => {
  const without = (k) => Object.fromEntries(Object.entries(ACTOR).filter(([key]) => key !== k));
  const bad = [
    null, undefined, 'agent', 7, [], [ACTOR],
    ...A.ACTOR_KEYS.map(without),
    { ...ACTOR, extra: 1 },
    { ...ACTOR, kind: 'person' }, { ...ACTOR, track: 'classic' },
    { ...ACTOR, role: 'deploy' }, { ...ACTOR, assistant: 'copilot' },
    { ...ACTOR, run: '' }, { ...ACTOR, model: 7 }, { ...ACTOR, effort: null }, { ...ACTOR, session: 'a\nb' },
    { ...ACTOR, assistantVersion: '\u001b[31m2' }, { ...ACTOR, run: ' R1' }, { ...ACTOR, model: 'x'.repeat(201) },
  ];
  for (const b of bad) assert.equal(A.actorBlock(b), null, JSON.stringify(b));
  assert.ok(A.actorBlock({ ...ACTOR, model: 'x'.repeat(200) }), '200 characters is the limit');
});

test('actor: the note every view prints is the story\'s words', () => {
  assert.equal(A.ACTOR_NOTE, "the agent's own statement, made under the owner's login: an audit trail, not proof");
});

// ---- The four record kinds, built the way the ledger writes them -------------------------------------------

// A Shape step closed by a merge (advanceState), written as state.json.
function closingFile(dir, extra = {}) {
  const state = { epicId: 'EP-x', currentStep: 'epic-review', steps: [
    { id: 'epic', type: 'author', artifact: 'epic.md', status: 'done' },
    { id: 'epic-review', type: 'review+approve', artifact: 'epic.md', status: 'in_review' },
    { id: 'stories', type: 'author', artifact: 'stories/', status: 'todo' },
  ] };
  const next = advanceState(JSON.parse(JSON.stringify(state)), state.steps[1], { by: 'al', date: '2026-12-16', pr: 9, commit: 'abc1234def', hash: 'sha256:aa', mergedBy: 'bo', ...extra });
  writeJSON(path.join(dir, 'state.json'), next);
  return { text: fs.readFileSync(path.join(dir, 'state.json'), 'utf8'), state: next };
}
// A Build lane step closed by an agent on a dial a person advances (planStep), written as the build state.
function buildCloseFile(dir, extra = {}) {
  let bs = planStart(null, { story: 'EP-x-S01', repo: 'api', declared: ['api'], storiesPassed: true }).buildState;
  bs = planStep(bs, { story: 'EP-x-S01', repo: 'api', step: 'spec', to: 'done', by: 'al', date: '2026-12-16', via: 'agent', ...extra }).buildState;
  writeJSON(path.join(dir, 'bs.json'), bs);
  return { text: fs.readFileSync(path.join(dir, 'bs.json'), 'utf8'), bs };
}
// A trust run (trustEntry), written as its shard.
function trustFile(dir, extra = {}) {
  const lane = planStart(null, { story: 'EP-x-S01', repo: 'api', declared: ['api'], storiesPassed: true }).buildState.repos.api;
  const entry = trustEntry({ story: 'EP-x-S01', repo: 'api', step: 'spec', verdict: 'approved-unchanged', ranBy: 'machine', date: '2026-12-16', lane, uid: 'abcd1234', ...extra });
  fs.mkdirSync(path.join(dir, 'ep/.sdlc'), { recursive: true });
  const w = writeTrustRun(path.join(dir, 'ep'), entry);
  return { text: fs.readFileSync(w.file, 'utf8'), entry };
}
// A ship recorded by hand (buildShip) on a Product with no platform and the repo not checked out here.
async function shipFile(extra = {}, then = null) {
  const P = tmp('yad-actor-ship-');
  const st = (id, type) => ({ id, type, artifact: id.startsWith('stories') ? 'stories/' : 'epic.md', status: 'done', risk_tags: [] });
  write(P, {
    '.sdlc/product.json': JSON.stringify({ name: 'p' }),
    '.sdlc/repos.json': JSON.stringify({ repos: [{ name: 'api' }] }),
    'epics/EP-l/epic.md': '---\nid: EP-l\ntype: chore\nstatus: approved\n---\n# EP-l\n',
    'epics/EP-l/.sdlc/state.json': JSON.stringify({ epicId: 'EP-l', profile: 'chore', currentStep: 'ready-for-build', steps: [st('epic', 'author'), st('epic-review', 'review+approve'), st('stories', 'author'), st('stories-review', 'review+approve')] }),
    'epics/EP-l/.sdlc/approvals.json': '[]',
    'epics/EP-l/.sdlc/comments.json': '[]',
    'epics/EP-l/stories/EP-l-S01.md': '---\nid: EP-l-S01\nepic: EP-l\nstatus: approved\nrepos: [api]\n---\n# S01\n',
  });
  git(P, 'init', '-q', '-b', 'main');
  try {
    const { value } = await quiet(() => buildShip(P, { story: 'EP-l-S01', task: 'T01', repo: 'api', mergeCommit: 'abcdef1234567', approvers: ['bo'], today: '2026-12-16', fetch: false, ...extra }));
    const got = { text: fs.readFileSync(path.join(P, value.file), 'utf8'), ship: value.ship };
    if (then) got.then = await then(P, value.file);
    return got;
  } finally { fs.rmSync(P, { recursive: true, force: true }); }
}

// The bytes each writer gave before S09, captured from the code at origin/main (cb9b768f) with the inputs above.
const BEFORE = {
  closing: '{\n  "epicId": "EP-x",\n  "currentStep": "stories",\n  "steps": [\n    {\n      "id": "epic",\n      "type": "author",\n      "artifact": "epic.md",\n      "status": "done"\n    },\n    {\n      "id": "epic-review",\n      "type": "review+approve",\n      "artifact": "epic.md",\n      "status": "done",\n      "closed": {\n        "by": "al",\n        "date": "2026-12-16",\n        "via": "merge",\n        "pr": 9,\n        "commit": "abc1234def",\n        "hash": "sha256:aa",\n        "mergedBy": "bo"\n      }\n    },\n    {\n      "id": "stories",\n      "type": "author",\n      "artifact": "stories/",\n      "status": "in_progress"\n    }\n  ]\n}\n',
  closingRecord: '{"by":"al","date":"2026-12-16","via":"merge","pr":9}',
  buildClose: '{\n  "story": "EP-x-S01",\n  "repos": {\n    "api": {\n      "currentStep": "tasks",\n      "steps": [\n        {\n          "id": "spec",\n          "automation": "human_approve",\n          "advance": "human",\n          "locked": false,\n          "status": "done",\n          "closed": {\n            "by": "al",\n            "date": "2026-12-16",\n            "via": "agent"\n          }\n        },\n        {\n          "id": "tasks",\n          "automation": "human_approve",\n          "advance": "human",\n          "locked": false,\n          "status": "todo"\n        },\n        {\n          "id": "implement",\n          "automation": "human_approve",\n          "advance": "human",\n          "locked": false,\n          "status": "todo"\n        },\n        {\n          "id": "checks",\n          "automation": "human_approve",\n          "advance": "human",\n          "locked": false,\n          "status": "todo"\n        },\n        {\n          "id": "engineer-review",\n          "automation": "human_approve",\n          "advance": "human",\n          "locked": true,\n          "status": "todo"\n        }\n      ]\n    }\n  }\n}\n',
  trust: '{\n  "schemaVersion": 10,\n  "story": "EP-x-S01",\n  "repo": "api",\n  "step": "spec",\n  "uid": "abcd1234",\n  "automation": "human_approve",\n  "advance": "human",\n  "verdict": "approved-unchanged",\n  "signals": {},\n  "ranBy": "machine",\n  "date": "2026-12-16"\n}\n',
  ship: '{\n  "schemaVersion": 10,\n  "story": "EP-l-S01",\n  "task": "T01",\n  "repo": "api",\n  "branch": null,\n  "pr": "local",\n  "mergeCommit": "abcdef1234567",\n  "gates": [],\n  "ai_review": null,\n  "engineer_review": [\n    {\n      "approver": "bo",\n      "engagement": "none"\n    }\n  ],\n  "companion": {\n    "trailer": false,\n    "cards": false,\n    "chat": false\n  },\n  "risk": null,\n  "shippedAt": "2026-12-16"\n}\n',
};

// ---- TC-57: with no actor, every record is byte for byte as before S09 --------------------------------------

test('TC-57: with no actor, a closing, a Build step close, a trust run and a ship are byte for byte as before', async () => {
  const T = tmp();
  try {
    assert.equal(closingFile(T).text, BEFORE.closing, 'step closing (state.json)');
    assert.equal(JSON.stringify(closingRecord({ by: 'al', date: '2026-12-16', via: 'merge', pr: 9 })), BEFORE.closingRecord, 'closingRecord');
    assert.equal(buildCloseFile(T).text, BEFORE.buildClose, 'Build step close (build state)');
    assert.equal(trustFile(T).text, BEFORE.trust, 'trust run shard');
    assert.equal((await shipFile()).text, BEFORE.ship, 'ship shard');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- T03 / TC-58: each record carries the actor exactly; the rest of the record is unchanged -----------------

// The record with its `actor` taken out, as the bytes the writer gives.
const withoutActor = (text, at) => {
  const obj = JSON.parse(text);
  const holder = at(obj);
  assert.deepEqual(holder.actor, ACTOR, 'the actor exactly');
  delete holder.actor;
  return `${JSON.stringify(obj, null, 2)}\n`;
};

test('TC-58: closingRecord, the Build step close, trustEntry and the ship carry the actor; the rest is unchanged', async () => {
  const T = tmp();
  try {
    // The step closing: the actor is the closing's last key, and nothing else of state.json moves.
    const closing = closingFile(T, { actor: ACTOR });
    assert.equal(withoutActor(closing.text, (o) => o.steps[1].closed), BEFORE.closing);
    assert.equal(Object.keys(closing.state.steps[1].closed).at(-1), 'actor');
    assert.equal(closing.state.steps[0].closed, undefined, 'the author step closed by the merge keeps no actor');
    assert.deepEqual(closingRecord({ by: 'al', date: '2026-12-16', via: 'merge', pr: 9, actor: ACTOR }), { ...JSON.parse(BEFORE.closingRecord), actor: ACTOR });
    // The Build step close.
    const close = buildCloseFile(T, { actor: ACTOR });
    assert.equal(withoutActor(close.text, (o) => o.repos.api.steps[0].closed), BEFORE.buildClose);
    // The trust run.
    const trust = trustFile(T, { actor: ACTOR, uid: 'abcd1234' });
    assert.equal(withoutActor(trust.text, (o) => o), BEFORE.trust);
    // The ship.
    const ship = await shipFile({ actor: ACTOR });
    assert.equal(withoutActor(ship.text, (o) => o), BEFORE.ship);
    assert.deepEqual(ship.ship.actor, ACTOR);
    // A follow-up added to the ship carries its own actor; one without keeps the entry as before.
    const follow = await shipFile({}, async (P, file) => {
      const add = (mergeCommit, more) => quiet(() => buildShip(P, { story: 'EP-l-S01', task: 'T01', repo: 'api', mergeCommit, approvers: ['bo'], followUp: true, today: '2026-12-16', fetch: false, ...more }));
      await add('abcdef7654321', {});
      await add('fedcba1234567', { actor: ACTOR });
      return JSON.parse(fs.readFileSync(path.join(P, file), 'utf8')).followUps;
    });
    assert.deepEqual(follow.then, [
      { pr: 'local', branch: null, mergeCommit: 'abcdef7654321', date: '2026-12-16' },
      { pr: 'local', branch: null, mergeCommit: 'fedcba1234567', date: '2026-12-16', actor: ACTOR },
    ]);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-58: an actor that is not a whole block is dropped from a closing and refused by the Build writers', async () => {
  const half = { kind: 'agent', track: 'autopilot', run: 'R1' };
  assert.deepEqual(closingRecord({ via: 'merge', actor: half }), { by: null, date: null, via: 'merge' }, 'never part of a block');
  assert.deepEqual(closingRecord({ via: 'merge', actor: null }), { by: null, date: null, via: 'merge' });
  const T = tmp();
  try {
    assert.throws(() => buildCloseFile(T, { actor: half }), /actor block is not one the contract names/);
    assert.throws(() => trustFile(T, { actor: { ...ACTOR, role: 'deploy' } }), /actor block is not one the contract names/);
    await assert.rejects(() => shipFile({ actor: 'agent' }), /actor block is not one the contract names/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-58: the actor is written in the contract key order, whatever order it was given in', () => {
  const T = tmp();
  try {
    const shuffled = Object.fromEntries(Object.entries(ACTOR).reverse());
    const { bs } = buildCloseFile(T, { actor: shuffled });
    assert.deepEqual(Object.keys(bs.repos.api.steps[0].closed.actor), A.ACTOR_KEYS);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- T04 / TC-61: the Autopilot-Run trailer through the commit-message and spec-link gates -------------------

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GATE_ENV = Object.fromEntries(Object.entries(GIT_ENV).filter(([k]) => !['SDLC_BASE', 'SDLC_HUB_CONFIG', 'SDLC_PRODUCT_CONFIG', 'GITHUB_EVENT_PATH', 'YAD_SOURCE_BRANCH', 'YAD_PROMOTE_FROM'].includes(k) && !k.startsWith('CI_')));
const runGate = (script, cwd) => {
  try {
    return { code: 0, out: execFileSync('bash', [script, 'main'], { cwd, env: GATE_ENV, stdio: 'pipe' }).toString() };
  } catch (e) { return { code: e.status, out: `${e.stdout || ''}${e.stderr || ''}` }; }
};
// A code repo with a `main` baseline and a feature branch holding one commit with `message`.
function trailerRepo(message) {
  const T = tmp('yad-actor-gate-');
  git(T, 'init', '-q', '-b', 'main');
  git(T, 'config', 'user.name', 'alice');
  git(T, 'config', 'user.email', 'alice@corp.io');
  git(T, 'config', 'commit.gpgsign', 'false');
  write(T, { 'a.txt': '1' });
  git(T, 'add', '-A');
  git(T, 'commit', '-q', '-m', 'seed');
  git(T, 'checkout', '-q', '-b', 'feature');
  write(T, { 'src/thing.js': 'x', 'specs/EP-demo-S01/link.md': 'story: EP-demo-S01\n' });
  git(T, 'add', '-A');
  git(T, 'commit', '-q', '-m', message);
  return T;
}
// Both copies of each gate: the engine's own and the template every team gets.
const GATES = (name) => [path.join(ROOT, 'checks', name), path.join(ROOT, 'skills/yad-checks/templates/checks', name)];

test('TC-61: Task, Contract-Change, Autopilot-Run, Co-Authored-By in order pass commit-message and spec-link', () => {
  const T = trailerRepo('feat: add thing\n\nBody.\n\nTask: EP-demo-S01-T01\nContract-Change: yes\nAutopilot-Run: R-20261216-01\nCo-Authored-By: Bot <bot@example.com>');
  try {
    for (const gate of GATES('commit-message.sh')) {
      const r = runGate(gate, T);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /PASS \[commit-message\]/);
    }
    for (const gate of GATES('spec-link.sh')) {
      const r = runGate(gate, T);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /PASS \[spec-link\]: [0-9a-f]+ EP-demo-S01-T01 -> specs\/EP-demo-S01\/link\.md/);
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-61: commit-message checks the order of Task, Contract-Change and Co-Authored-By only; spec-link reads Task by key', () => {
  // Autopilot-Run first: the gate does not check its place (contract: "checks the order of those three only").
  const first = trailerRepo('feat: add thing\n\nAutopilot-Run: R-20261216-01\nTask: EP-demo-S01-T01\nCo-Authored-By: Bot <bot@example.com>');
  // A misorder among the three it checks is still refused with Autopilot-Run present.
  const misordered = trailerRepo('feat: add thing\n\nAutopilot-Run: R-20261216-01\nCo-Authored-By: Bot <bot@example.com>\nTask: EP-demo-S01-T01');
  try {
    for (const gate of GATES('commit-message.sh')) {
      assert.equal(runGate(gate, first).code, 0, 'its place is not checked');
      const r = runGate(gate, misordered);
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, /trailers out of order — expected Task -> Contract-Change -> Co-Authored-By/);
    }
    for (const gate of GATES('spec-link.sh')) {
      for (const T of [first, misordered]) {
        const r = runGate(gate, T);
        assert.equal(r.code, 0, r.out);
        assert.match(r.out, /EP-demo-S01-T01 -> specs\/EP-demo-S01\/link\.md/, 'Task is read by key, wherever it is');
      }
    }
  } finally {
    fs.rmSync(first, { recursive: true, force: true });
    fs.rmSync(misordered, { recursive: true, force: true });
  }
});

// ---- T05 / TC-59: gate-sync copies the actor from a merged Autopilot PR ---------------------------------------

const { gateCi } = await import('./gate.mjs');
const { artifactHash } = await import('./epic-state.mjs');

// A solo Product on GitHub with one epic whose epic review is open on `review/EP-ap/epic`, and the CI checkout
// on the default branch. `autopilot` is the settings' flag (the lock's committed part).
function ciProduct({ autopilot = true } = {}) {
  const T = tmp('yad-actor-ci-');
  const origin = path.join(T, 'origin.git');
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '--bare', '-b', 'main');
  const author = path.join(T, 'author');
  git(T, 'clone', '-q', origin, author);
  git(author, 'config', 'user.email', 'a@b.c');
  git(author, 'config', 'user.name', 'al');
  git(author, 'config', 'commit.gpgsign', 'false');
  write(author, {
    '.sdlc/product.json': JSON.stringify({ platform: 'github', default_branch: 'main', solo: true, roster: [{ login: 'al', name: 'alice', role: 'owner' }], ...(autopilot ? { autopilot: true } : {}) }),
    '.sdlc/repos.json': JSON.stringify({ repos: [] }),
    'epics/EP-ap/epic.md': '---\nid: EP-ap\nowner: alice\nstatus: draft\n---\n# EP-ap\n',
    'epics/EP-ap/.sdlc/state.json': JSON.stringify({ epicId: 'EP-ap', currentStep: 'epic-review', steps: [
      { id: 'epic', type: 'author', artifact: 'epic.md', status: 'done', risk_tags: [] },
      { id: 'epic-review', type: 'review+approve', artifact: 'epic.md', status: 'in_review', risk_tags: [] },
      { id: 'stories', type: 'author', artifact: 'stories/', status: 'blocked', risk_tags: [] },
    ] }),
    'epics/EP-ap/.sdlc/approvals.json': '[]',
    'epics/EP-ap/.sdlc/comments.json': '[]',
  });
  git(author, 'add', '-A');
  git(author, 'commit', '-q', '-m', 'seed');
  git(author, 'push', '-q', 'origin', 'main');
  const ci = path.join(T, 'ci');
  git(T, 'clone', '-q', origin, ci);
  git(ci, 'config', 'user.email', 'yad-gate-sync@noreply');
  git(ci, 'config', 'user.name', 'yad-gate-sync');
  git(ci, 'config', 'commit.gpgsign', 'false');
  return { T, ci };
}
const merged = () => ({ ok: true, state: 'MERGED', merged: true, headOid: 'abc', reviews: [], threads: [], mergedAt: '2026-12-16T09:00:00Z', mergedBy: 'al', mergeCommit: 'f00dfeed' });
const marker = (body) => `Agent review.\n\n<!-- yad-autopilot: ${JSON.stringify(body)} -->\n`;
const VALID = { run: ACTOR.run, actor: ACTOR };
// The PR's own facts: its author is the owner `al` (v1: the agent works under the owner's login), who merged it.
const by = (author, body) => ({ author, body });
const own = (...bodies) => bodies.map((b) => by('al', b));
const facts = (labels, comments, extra = {}) => ({ ok: true, labels, author: 'al', body: '', comments, ...extra });
// Run `yad gate ci --branch review/EP-ap/epic --pr 7 --merged` with the platform faked.
async function ciMerge(ci, autopilot) {
  const asked = [];
  const { out } = await quiet(() => gateCi(ci, {
    branch: 'review/EP-ap/epic', pr: 7, merged: true, push: false, today: '2026-12-16',
    reader: merged, branchOf: () => ({ ok: false, reason: 'not asked in tests' }),
    contentAt: ({ epicDir, artifact }) => ({ ok: true, hash: artifactHash(epicDir, artifact) }),
    autopilot: (...a) => { asked.push(a); return autopilot(...a); },
  }));
  const state = JSON.parse(fs.readFileSync(path.join(ci, 'epics/EP-ap/.sdlc/state.json'), 'utf8'));
  return { out, asked, closed: state.steps.find((s) => s.id === 'epic-review').closed, author: state.steps.find((s) => s.id === 'epic').closed };
}

test('TC-59: a merged PR with the autopilot label and a valid marker gives the step\'s closed record the actor', async () => {
  const { T, ci } = ciProduct();
  const before = process.exitCode;
  try {
    const r = await ciMerge(ci, () => ({ ok: true, labels: ['risk:low', 'autopilot'], comments: [by('bo', 'LGTM'), ...own(marker(VALID))] }));
    assert.equal(r.asked.length, 1);
    assert.deepEqual(r.asked[0].slice(0, 2), ['github', 7]);
    assert.equal(r.closed.via, 'merge');
    assert.deepEqual(r.closed.actor, ACTOR);
    assert.equal(Object.keys(r.closed).at(-1), 'actor');
    assert.equal(r.author?.actor, undefined, 'the author step closed by the merge keeps no actor');
    assert.doesNotMatch(r.out, /no actor copied/);
    assert.equal(process.exitCode, before);
  } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-59: a PR with no label and no marker is handled exactly as today', async () => {
  const flagOn = ciProduct();
  const flagOff = ciProduct({ autopilot: false });
  const before = process.exitCode;
  try {
    const none = await ciMerge(flagOn.ci, () => facts([], [by('bo', 'LGTM')]));
    const classic = await ciMerge(flagOff.ci, () => { throw new Error('the platform is not asked with Autopilot off'); });
    assert.equal(classic.asked.length, 0, 'with the flag off the platform is not asked');
    assert.equal(none.closed.actor, undefined);
    assert.deepEqual(none.closed, classic.closed, 'the same closing as a classic Product');
    assert.equal(none.out, classic.out, 'the same output');
    assert.equal(fs.readFileSync(path.join(flagOn.ci, 'epics/EP-ap/.sdlc/state.json'), 'utf8'), fs.readFileSync(path.join(flagOff.ci, 'epics/EP-ap/.sdlc/state.json'), 'utf8'));
    assert.equal(process.exitCode, before);
  } finally {
    process.exitCode = before;
    fs.rmSync(flagOn.T, { recursive: true, force: true });
    fs.rmSync(flagOff.T, { recursive: true, force: true });
  }
});

test('TC-59: a malformed marker is ignored with a warning, never copied in part', async () => {
  const cases = [
    ['not JSON', own('<!-- yad-autopilot: {"run": "R1", -->')],
    ['a JSON object', own('<!-- yad-autopilot: ["R1"] -->')],
    ['exactly "run" and "actor"', own(marker({ ...VALID, extra: true }))],
    ['a run id', own(marker({ run: '', actor: ACTOR }))],
    ['a whole actor block', own(marker({ run: ACTOR.run, actor: { kind: 'agent', track: 'autopilot', run: ACTOR.run } }))],
    ['the marker\'s run', own(marker({ run: 'R-other', actor: ACTOR }))],
    ['say different things', own(marker(VALID), marker({ run: ACTOR.run, actor: { ...ACTOR, model: 'gpt-6' } }))],
  ];
  const before = process.exitCode;
  for (const [why, comments] of cases) {
    const { T, ci } = ciProduct();
    try {
      const r = await ciMerge(ci, () => facts(['autopilot'], comments));
      assert.equal(r.closed.via, 'merge', why);
      assert.equal(r.closed.actor, undefined, why);
      assert.match(r.out, new RegExp(`epic-review: PR #7 — .*${why.replace(/[()"]/g, '.')}.*; recorded as a person's act, no actor copied`), why);
      assert.equal(process.exitCode, before, why);
    } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
  }
});

test('TC-59: the label without a marker, a marker without the label, or a failed read: a warning, nothing copied', async () => {
  const cases = [
    [() => facts(['autopilot'], []), /the autopilot label but no yad-autopilot marker by its author or merger/],
    [() => facts([], own(marker(VALID))), /a yad-autopilot marker but not the autopilot label/],
    [() => ({ ok: false, reason: 'gh: not logged in' }), /its labels and comments could not be read \(gh: not logged in\)/],
    [() => { throw new Error('boom'); }, /could not be read \(boom\)/],
  ];
  const before = process.exitCode;
  for (const [answer, says] of cases) {
    const { T, ci } = ciProduct();
    try {
      const r = await ciMerge(ci, answer);
      assert.equal(r.closed.via, 'merge');
      assert.equal(r.closed.actor, undefined);
      assert.match(r.out, says);
      assert.equal(process.exitCode, before);
    } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
  }
});

test('TC-59: autopilotFacts reads labels and comments from gh and glab, and never throws', () => {
  const calls = [];
  const runner = (answers) => (cmd, args) => { calls.push([cmd, ...args]); return answers.shift(); };
  const gh = A.autopilotFacts('github', 7, { runner: runner([{ ok: true, stdout: JSON.stringify({ labels: [{ name: 'autopilot' }, {}], author: { login: 'al' }, body: 'desc', comments: [{ author: { login: 'bo' }, body: 'x' }, { body: 7 }, { body: 'y' }] }) }]) });
  assert.deepEqual(gh, { ok: true, labels: ['autopilot'], author: 'al', body: 'desc', comments: [{ author: 'bo', body: 'x' }, { author: null, body: 'y' }] });
  assert.deepEqual(calls.at(-1), ['gh', 'pr', 'view', '7', '--json', 'labels,author,body,comments']);
  const gl = A.autopilotFacts('gitlab', 3, { runner: runner([{ ok: true, stdout: JSON.stringify({ labels: ['autopilot', 5], author: { username: 'al' }, description: 'd' }) }, { ok: true, stdout: JSON.stringify([{ body: 'a', author: { username: 'bo' } }, { body: 'sys', system: true }, null]) }]) });
  assert.deepEqual(gl, { ok: true, labels: ['autopilot'], author: 'al', body: 'd', comments: [{ author: 'bo', body: 'a' }] });
  assert.deepEqual(calls.slice(-2).map((c) => c[2]), ['projects/:id/merge_requests/3', 'projects/:id/merge_requests/3/notes?sort=asc&order_by=created_at&per_page=100&page=1']);
  // A long thread is read oldest first, page by page, up to the cap.
  const page = (k) => ({ ok: true, stdout: JSON.stringify(Array.from({ length: 100 }, (_, i) => ({ body: `n${k}-${i}`, author: { username: 'al' } }))) });
  const many = A.autopilotFacts('gitlab', 4, { runner: runner([{ ok: true, stdout: '{}' }, page(1), page(2), { ok: true, stdout: JSON.stringify([{ body: 'last', author: { username: 'al' } }]) }]) });
  assert.equal(many.comments.length, 201);
  assert.equal(many.comments[0].body, 'n1-0', 'the oldest note first');
  assert.match(calls.at(-1)[2], /page=3$/);
  const capped = A.autopilotFacts('gitlab', 5, { runner: runner([{ ok: true, stdout: '{}' }, ...Array.from({ length: A.NOTE_PAGES + 5 }, (_, k) => page(k))]) });
  assert.equal(capped.comments.length, A.NOTE_PAGES * 100, 'never more pages than the cap');
  assert.deepEqual(A.autopilotFacts('gitlab', 3, { runner: runner([{ ok: true, stdout: '{}' }, { ok: true, stdout: '{}' }]) }), { ok: false, reason: 'unreadable glab api notes response' });
  assert.deepEqual(A.autopilotFacts('github', 7, { runner: runner([{ ok: false, stderr: 'denied' }]) }), { ok: false, reason: 'denied' });
  assert.deepEqual(A.autopilotFacts('github', 7, { runner: runner([{ ok: true, stdout: '{' }]) }), { ok: false, reason: 'unreadable gh pr view response' });
  assert.deepEqual(A.autopilotFacts('gitlab', 3, { runner: runner([{ ok: true, stdout: '{}' }, { ok: false }]) }), { ok: false, reason: 'glab api notes failed' });
  assert.deepEqual(A.autopilotFacts('gitlab', 3, { runner: runner([{ ok: false, stderr: 'no' }]) }), { ok: false, reason: 'no' });
  assert.equal(A.autopilotFacts('bitbucket', 1, { runner: runner([]) }).ok, false);
});

test('TC-59: prActor reads the label case-insensitively and takes one marker said twice', () => {
  assert.deepEqual(A.prActor({ labels: ['AutoPilot'], author: 'AL', comments: own(marker(VALID), `again ${marker(VALID)}`) }), { actor: ACTOR, ignored: 0 });
  assert.deepEqual(A.prActor({ labels: ['autopilot'], author: 'al', body: marker(VALID), comments: [] }), { actor: ACTOR, ignored: 0 }, 'in the description');
  assert.deepEqual(A.prActor({ labels: ['autopilot'], author: 'al', comments: [by('cy', marker(VALID))] }, { mergedBy: 'cy' }), { actor: ACTOR, ignored: 0 }, 'by the merger');
  assert.deepEqual(A.prActor({}), { actor: null, ignored: 0 });
  assert.deepEqual(A.prActor(null), { actor: null, ignored: 0 });
});

test('TC-59: a marker by anyone but the PR\'s author or merger is left out, and cannot hide the real one', async () => {
  const forged = A.prActor({ labels: ['autopilot'], author: 'al', body: '', comments: [by('mallory', marker(VALID))] }, { mergedBy: 'al' });
  assert.equal(forged.actor, null, 'a forged marker is not copied');
  assert.equal(forged.ignored, 1);
  const real = A.prActor({ labels: ['autopilot'], author: 'al', body: '', comments: [...own(marker(VALID)), by('mallory', marker({ run: ACTOR.run, actor: { ...ACTOR, model: 'other' } })), by('mallory', '<!-- yad-autopilot: nope -->')] }, { mergedBy: 'al' });
  assert.deepEqual(real, { actor: ACTOR, ignored: 2 }, 'a conflicting or broken marker by another login does not suppress the real one');
  const none = A.prActor({ labels: ['autopilot'], author: null, body: marker(VALID), comments: [by(null, marker(VALID))] });
  assert.equal(none.actor, null, 'with no author known, nothing is trusted');
  // Through gate ci: the forged one leaves a person's act and says so; the real one is copied beside a forgery.
  const before = process.exitCode;
  for (const [comments, want] of [[[by('mallory', marker(VALID))], undefined], [[...own(marker(VALID)), by('mallory', marker({ run: ACTOR.run, actor: { ...ACTOR, model: 'x' } }))], ACTOR]]) {
    const { T, ci } = ciProduct();
    try {
      const r = await ciMerge(ci, () => facts(['autopilot'], comments));
      assert.deepEqual(r.closed.actor, want);
      assert.match(r.out, /1 yad-autopilot marker\(s\) by someone other than its author or merger left out/);
      assert.equal(process.exitCode, before);
    } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
  }
});

test('TC-59: a merge whose marker could not be read is given its actor by a later sweep, and an actor is never changed', async () => {
  const { T, ci } = ciProduct();
  const before = process.exitCode;
  try {
    const first = await ciMerge(ci, () => ({ ok: false, reason: 'rate limited' }));
    assert.equal(first.closed.actor, undefined);
    const again = await ciMerge(ci, () => facts(['autopilot'], own(marker(VALID))));
    assert.deepEqual(again.closed, { ...first.closed, actor: ACTOR }, 'only the actor is added');
    assert.match(again.out, /its closing is now recorded as the agent's act/);
    const third = await ciMerge(ci, () => facts(['autopilot'], own(marker({ run: ACTOR.run, actor: { ...ACTOR, model: 'changed' } }))));
    assert.equal(third.asked.length, 0, 'a closing with an actor is not asked again');
    assert.deepEqual(third.closed.actor, ACTOR, 'never changed');
    assert.equal(process.exitCode, before);
  } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-59: a read-only local sync on a verified ledger asks the platform nothing', async () => {
  const { gateSync } = await import('./gate.mjs');
  const { T, ci } = ciProduct();
  try {
    const file = path.join(ci, '.sdlc/product.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ledger: 'verified' }));
    const asked = [];
    const { out, value } = await quiet(() => gateSync(ci, { epic: 'EP-ap', artifact: 'epic.md', today: '2026-12-16', local: true, number: 7,
      reader: merged, finder: () => ({ ok: true, number: 7, url: null }), branchOf: () => ({ ok: false, reason: 'not asked in tests' }),
      contentAt: ({ epicDir, artifact }) => ({ ok: true, hash: artifactHash(epicDir, artifact) }),
      autopilot: (...a) => { asked.push(a); return facts(['autopilot'], own(marker(VALID))); } }));
    assert.equal(asked.length, 0);
    assert.equal(value.gates[0]?.passed, true, `the merged review was read and passes: ${out}`);
    assert.match(out, /advisory view — CI owns the ledger, nothing written locally/);
    const state = JSON.parse(fs.readFileSync(path.join(ci, 'epics/EP-ap/.sdlc/state.json'), 'utf8'));
    assert.equal(state.steps[1].status, 'in_review', 'nothing written');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- T06 / TC-60: yad status shows an agent's act apart from a person's ---------------------------------------

const YAD = path.join(ROOT, 'bin/yad.mjs');
// A solo Product with one epic in Build: its Shape steps closed by a person, and the spec step of S01's api
// lane closed. With `actors`, the stories review and the spec step carry an agent's actor.
function statusProduct({ actors = false } = {}) {
  const P = tmp('yad-actor-status-');
  const agent = (role) => (actors ? { actor: { ...ACTOR, role } } : {});
  write(P, {
    '.sdlc/product.json': JSON.stringify({ name: 'p', solo: true }),
    '.sdlc/repos.json': JSON.stringify({ repos: [{ name: 'api' }] }),
    'epics/EP-ap/epic.md': '---\nid: EP-ap\nstatus: approved\n---\n# EP-ap\n',
    'epics/EP-ap/stories/EP-ap-S01.md': '---\nid: EP-ap-S01\nepic: EP-ap\nstatus: in-build\nrepos: [api]\n---\n# S01\n',
    'epics/EP-ap/.sdlc/state.json': JSON.stringify({ epicId: 'EP-ap', currentStep: 'ready-for-build', steps: [
      { id: 'epic', type: 'author', artifact: 'epic.md', status: 'done', closed: { by: 'al', date: '2026-12-14', via: 'review-passed' } },
      { id: 'epic-review', type: 'review+approve', artifact: 'epic.md', status: 'done', closed: { by: 'al', date: '2026-12-14', via: 'merge', pr: 3 } },
      { id: 'stories', type: 'author', artifact: 'stories/', status: 'done', closed: { by: 'al', date: '2026-12-15', via: 'review-passed' } },
      { id: 'stories-review', type: 'review+approve', artifact: 'stories/', status: 'done', closed: { by: 'al', date: '2026-12-15', via: 'merge', pr: 4, ...agent('merge') } },
    ] }),
    'epics/EP-ap/.sdlc/approvals.json': '[]',
    'epics/EP-ap/.sdlc/comments.json': '[]',
    'epics/EP-ap/.sdlc/build-state/EP-ap-S01.json': JSON.stringify({ story: 'EP-ap-S01', repos: { api: { currentStep: 'tasks', steps: [
      { id: 'spec', automation: 'human_approve', advance: 'human', locked: false, status: 'done', closed: { by: 'al', date: '2026-12-16', via: 'agent', ...agent('build') } },
      { id: 'tasks', automation: 'human_approve', advance: 'human', locked: false, status: 'todo' },
      { id: 'implement', automation: 'human_approve', advance: 'human', locked: false, status: 'todo' },
      { id: 'checks', automation: 'human_approve', advance: 'human', locked: false, status: 'todo' },
      { id: 'engineer-review', automation: 'human_approve', advance: 'human', locked: true, status: 'todo' },
    ] } } }),
  });
  return P;
}
const HOME = tmp('yad-actor-home-');
after(() => fs.rmSync(HOME, { recursive: true, force: true }));
const yad = (cwd, ...args) => {
  const env = { ...GIT_ENV, HOME, PWD: cwd, YAD_NO_REPORT: '1', YAD_NO_UPDATE_CHECK: '1', YAD_NO_UPDATE_NOTIFIER: '1', YAD_PLATFORM_LOGIN: '0', YAD_CAPTURE: '0' };
  delete env.YAD_AUTOPILOT;
  delete env.YAD_AUTOPILOT_RUN;
  const r = execFileSync(process.execPath, [YAD, ...args], { cwd, env, stdio: 'pipe' });
  return r.toString();
};
// What `yad status --no-fetch` printed for the Product with no actor before S09 (origin/main, cb9b768f).
const STATUS_BEFORE = '\n  here: not inside a git repo\n  epics: 1 open\n    EP-ap ready-for-build — next: 1 lane(s) in build — next: yad-spec @ S01/api\n  open PRs/MRs: not asked (--no-fetch)\n  owed: nothing\n  • detail: yad next <epic> · yad standup · yad doctor\n';

test('TC-60: with no actor anywhere, yad status and its --json answer are as before', () => {
  const P = statusProduct();
  try {
    assert.equal(yad(P, 'status', '--no-fetch'), STATUS_BEFORE);
    const j = JSON.parse(yad(P, 'status', '--no-fetch', '--json'));
    assert.deepEqual(Object.keys(j), ['jsonVersion', 'version', 'command', 'ok', 'setUp', 'solo', 'here', 'epics', 'finished', 'prs', 'owed', 'warnings']);
    assert.equal('agentActs' in j, false, 'no empty key');
  } finally { fs.rmSync(P, { recursive: true, force: true }); }
});

test('TC-60: an agent\'s closing is shown apart from a person\'s, with the v1 note', () => {
  const P = statusProduct({ actors: true });
  try {
    const out = yad(P, 'status', '--no-fetch');
    const lines = out.split('\n');
    const at = lines.findIndex((l) => l.startsWith('  agent acts: 2 — '));
    assert.ok(at > 0, out);
    assert.equal(lines[at], `  agent acts: 2 — ${A.ACTOR_NOTE}`);
    assert.equal(lines[at + 1], '    EP-ap stories-review — closed on 2026-12-15 via merge by an agent: claude-code 2.1.0, claude-opus-5-5 (high), role merge, run R-20261216-01');
    assert.equal(lines[at + 2], '    EP-ap EP-ap-S01 in api: spec — closed on 2026-12-16 via agent by an agent: claude-code 2.1.0, claude-opus-5-5 (high), role build, run R-20261216-01');
    // The person's closings are not listed as an agent's, and every other line is the one it was.
    assert.doesNotMatch(out, /epic-review — closed/);
    assert.equal(lines.filter((l, i) => i < at || i > at + 2).join('\n'), STATUS_BEFORE);
    const j = JSON.parse(yad(P, 'status', '--no-fetch', '--json'));
    assert.equal(j.agentActs.note, A.ACTOR_NOTE);
    assert.deepEqual(j.agentActs.acts, [
      { epic: 'EP-ap', step: 'stories-review', via: 'merge', date: '2026-12-15', actor: { ...ACTOR, role: 'merge' } },
      { epic: 'EP-ap', story: 'EP-ap-S01', repo: 'api', step: 'spec', via: 'agent', date: '2026-12-16', actor: { ...ACTOR, role: 'build' } },
    ]);
  } finally { fs.rmSync(P, { recursive: true, force: true }); }
});

test('TC-60: earlier closes in runs count, a part of a block does not, and the list keeps to its budget', async () => {
  const { buildStatus, briefLines } = await import('./status.mjs');
  const P = statusProduct({ actors: true });
  try {
    const file = path.join(P, 'epics/EP-ap/.sdlc/build-state/EP-ap-S01.json');
    const bs = JSON.parse(fs.readFileSync(file, 'utf8'));
    const spec = bs.repos.api.steps[0];
    spec.runs = [1, 2, 3, 4].map((n) => ({ by: 'al', date: '2026-12-16', via: 'agent', run: `r${n}`, task: `T0${n}`, actor: { ...ACTOR, run: `R${n}` } }));
    spec.runs.push({ by: 'al', date: '2026-12-16', via: 'agent', task: 'T05', actor: { kind: 'agent' } });
    spec.closed.actor.session = 'x\u001b[31m';
    fs.writeFileSync(file, JSON.stringify(bs));
    const m = buildStatus(P, { cwd: P, fetch: false });
    assert.equal(m.agentActs.acts.length, 5, 'four runs and the stories review: the half block and the bad session are not acts');
    assert.equal(m.agentActs.acts[1].task, 'T01');
    const lines = briefLines(m);
    assert.ok(lines.includes('  EP-ap EP-ap-S01 in api: spec (T01) — closed on 2026-12-16 via agent by an agent: claude-code 2.1.0, claude-opus-5-5 (high), role build, run R1'));
    assert.ok(lines.includes('  … +1 more — yad status --json'), lines.join('\n'));
  } finally { fs.rmSync(P, { recursive: true, force: true }); }
});

// ---- EP-autopilot-run-S04 T02: the runner's own actor, `yad-runner` ---------------------------------------

// The runner is no model session: its `model`, `effort` and `session` are null (TC-24).
const RUNNER = Object.freeze({ kind: 'agent', track: 'autopilot', run: 'R-20261226-01', role: 'merge', assistant: 'yad-runner', assistantVersion: '4.17.0', model: null, effort: null, session: null });

test('TC-24: a yad-runner block with null model, effort and session is kept, in the contract key order', () => {
  assert.deepEqual(A.ACTOR_ASSISTANTS, ['claude-code', 'codex', 'yad-runner']);
  const got = A.actorBlock(Object.fromEntries(Object.entries(RUNNER).reverse()));
  assert.deepEqual(got, RUNNER);
  assert.deepEqual(Object.keys(got), A.ACTOR_KEYS);
  for (const role of A.ACTOR_ROLES) assert.ok(A.actorBlock({ ...RUNNER, role }), `any role: ${role}`);
});

test('TC-24: a yad-runner block with a session value, a key missing or a bad run is no block; a writer still needs its model', () => {
  const without = (k) => Object.fromEntries(Object.entries(RUNNER).filter(([key]) => key !== k));
  const bad = [
    { ...RUNNER, model: 'x' }, { ...RUNNER, effort: '' }, { ...RUNNER, session: 'sess-0001' },
    { ...RUNNER, model: undefined }, { ...RUNNER, effort: 0 },
    ...A.ACTOR_KEYS.map(without), { ...RUNNER, extra: null },
    { ...RUNNER, assistant: 'other' }, { ...RUNNER, run: null }, { ...RUNNER, assistantVersion: null },
    { ...RUNNER, assistantVersion: '' }, { ...RUNNER, kind: 'person' },
    { ...RUNNER, assistant: 'claude-code' }, { ...RUNNER, assistant: 'codex' },
    { ...ACTOR, model: null }, { ...ACTOR, assistant: 'codex', session: null },
  ];
  for (const b of bad) assert.equal(A.actorBlock(b), null, JSON.stringify(b));
});

test('TC-25a: a merged autopilot PR with a yad-runner marker gives the step\'s closed record that block', async () => {
  const { T, ci } = ciProduct();
  const before = process.exitCode;
  try {
    const r = await ciMerge(ci, () => facts(['autopilot'], own(marker({ run: RUNNER.run, actor: RUNNER }))));
    assert.equal(r.closed.via, 'merge');
    assert.deepEqual(r.closed.actor, RUNNER);
    assert.deepEqual(Object.keys(r.closed.actor), A.ACTOR_KEYS);
    assert.doesNotMatch(r.out, /no actor copied/);
    const bad = ciProduct();
    try {
      const b = await ciMerge(bad.ci, () => facts(['autopilot'], own(marker({ run: RUNNER.run, actor: { ...RUNNER, model: 'x' } }))));
      assert.equal(b.closed.actor, undefined, 'a runner block with a model is not copied');
      assert.match(b.out, /no actor copied/);
    } finally { fs.rmSync(bad.T, { recursive: true, force: true }); }
    assert.equal(process.exitCode, before);
  } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-25a: a later sweep gives an unread merge its yad-runner block', async () => {
  const { T, ci } = ciProduct();
  const before = process.exitCode;
  try {
    const first = await ciMerge(ci, () => ({ ok: false, reason: 'rate limited' }));
    assert.equal(first.closed.actor, undefined);
    const again = await ciMerge(ci, () => facts(['autopilot'], own(marker({ run: RUNNER.run, actor: RUNNER }))));
    assert.deepEqual(again.closed, { ...first.closed, actor: RUNNER }, 'only the actor is added');
    assert.equal(process.exitCode, before);
  } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
});

test('R11: closingRecord and the three build writers write a yad-runner block whole, with its nulls', async () => {
  const T = tmp();
  try {
    const pick = (text, at) => at(JSON.parse(text)).actor;
    const build = { ...RUNNER, role: 'build' };
    assert.deepEqual(closingRecord({ by: 'al', date: '2026-12-26', via: 'merge', pr: 9, actor: RUNNER }).actor, RUNNER);
    assert.deepEqual(pick(closingFile(T, { actor: RUNNER }).text, (o) => o.steps[1].closed), RUNNER);
    assert.deepEqual(pick(buildCloseFile(T, { actor: build }).text, (o) => o.repos.api.steps[0].closed), build);
    assert.deepEqual(pick(trustFile(T, { actor: build }).text, (o) => o), build);
    const ship = await shipFile({ actor: RUNNER });
    assert.deepEqual(pick(ship.text, (o) => o), RUNNER);
    assert.match(ship.text, /"model": null,\n {4}"effort": null,\n {4}"session": null\n/, 'the nulls are written, not dropped');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('R11: a yad-runner block with a model is dropped by closingRecord and refused by the three build writers', async () => {
  const withModel = { ...RUNNER, model: 'claude-opus-5-5' };
  assert.equal('actor' in closingRecord({ via: 'merge', actor: withModel }), false);
  const T = tmp();
  try {
    assert.throws(() => buildCloseFile(T, { actor: withModel }), /actor block is not one the contract names/);
    assert.throws(() => trustFile(T, { actor: withModel }), /actor block is not one the contract names/);
    await assert.rejects(() => shipFile({ actor: withModel }), /actor block is not one the contract names/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('R3: yad status shows a yad-runner act, from a Shape step or a Build lane, with no empty model part', () => {
  const P = statusProduct({ actors: true });
  try {
    const file = path.join(P, 'epics/EP-ap/.sdlc/state.json');
    const st = JSON.parse(fs.readFileSync(file, 'utf8'));
    st.steps[3].closed.actor = RUNNER;
    fs.writeFileSync(file, JSON.stringify(st));
    // The Build lane's closing is read the same way: a runner block there prints with no model part too.
    const lane = path.join(P, 'epics/EP-ap/.sdlc/build-state/EP-ap-S01.json');
    const bs = JSON.parse(fs.readFileSync(lane, 'utf8'));
    bs.repos.api.steps[0].closed.actor = { ...RUNNER, role: 'build' };
    fs.writeFileSync(lane, JSON.stringify(bs));
    const lines = yad(P, 'status', '--no-fetch').split('\n');
    const at = lines.findIndex((l) => l.startsWith('  agent acts: 2 — '));
    assert.ok(at > 0, lines.join('\n'));
    assert.equal(lines[at + 1], '    EP-ap stories-review — closed on 2026-12-15 via merge by an agent: yad-runner 4.17.0, role merge, run R-20261226-01');
    assert.equal(lines[at + 2], '    EP-ap EP-ap-S01 in api: spec — closed on 2026-12-16 via agent by an agent: yad-runner 4.17.0, role build, run R-20261226-01');
    const j = JSON.parse(yad(P, 'status', '--no-fetch', '--json'));
    assert.deepEqual(j.agentActs.acts.map((x) => x.actor), [RUNNER, { ...RUNNER, role: 'build' }]);
  } finally { fs.rmSync(P, { recursive: true, force: true }); }
});

// ---- EP-autopilot-run-S04 T05 / TC-25: the runner's commits carry Autopilot-Run --------------------------

const { buildCommitMessage, runCommit } = await import('./commit.mjs');
// A code repo on a task branch, with `main` as the baseline and the story's link staged for the next commit.
function commitRepo() {
  const T = tmp('yad-actor-commit-');
  git(T, 'init', '-q', '-b', 'main');
  git(T, 'config', 'user.name', 'alice');
  git(T, 'config', 'user.email', 'alice@corp.io');
  git(T, 'config', 'commit.gpgsign', 'false');
  write(T, { 'a.txt': '1' });
  git(T, 'add', '-A');
  git(T, 'commit', '-q', '-m', 'seed');
  git(T, 'checkout', '-q', '-b', 'feat/EP-demo-S01-T01-thing');
  write(T, { 'src/thing.js': 'x', 'specs/EP-demo-S01/link.md': 'story: EP-demo-S01\n' });
  git(T, 'add', 'src/thing.js', 'specs/EP-demo-S01/link.md');
  return T;
}
const runCommitIn = (T, opts) => quiet(() => runCommit(T, { type: 'feat', message: 'add thing', ...opts })).then((x) => x.value);

test('TC-25: runCommit with an autopilotRun commits Task, Contract-Change, Autopilot-Run, Co-Authored-By; both gates pass', async () => {
  const T = commitRepo();
  const before = process.exitCode;
  // A run id from runIdOk's own rule, apart from the actor's (a run id is what the runner mints).
  const runId = 'R-20261226-07';
  try {
    const answer = await runCommitIn(T, { task: 'EP-demo-S01-T01', contractChange: true, autopilotRun: runId, ai: 'claude' });
    assert.equal(answer.committed, true);
    assert.equal(answer.autopilotRun, runId);
    const body = git(T, 'log', '-1', '--format=%B');
    const trailers = body.split('\n\n').pop().split('\n');
    assert.deepEqual(trailers, ['Task: EP-demo-S01-T01', 'Contract-Change: yes', `Autopilot-Run: ${runId}`, 'Co-Authored-By: Claude <noreply@anthropic.com>']);
    assert.equal(answer.message, body.trimEnd());
    for (const gate of GATES('commit-message.sh')) {
      const r = runGate(gate, T);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /PASS \[commit-message\]/);
    }
    for (const gate of GATES('spec-link.sh')) {
      const r = runGate(gate, T);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /PASS \[spec-link\]: [0-9a-f]+ EP-demo-S01-T01 -> specs\/EP-demo-S01\/link\.md/);
    }
    assert.equal(process.exitCode, before);
  } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-25: a runCommit answer without autopilotRun has no autopilotRun key, and its message has no trailer for it', async () => {
  const T = commitRepo();
  const before = process.exitCode;
  try {
    const dry = await runCommitIn(T, { task: 'EP-demo-S01-T01', dryRun: true });
    assert.equal('autopilotRun' in dry, false);
    const answer = await runCommitIn(T, { task: 'EP-demo-S01-T01' });
    assert.equal(answer.committed, true);
    assert.equal('autopilotRun' in answer, false);
    assert.doesNotMatch(git(T, 'log', '-1', '--format=%B'), /Autopilot-Run/);
  } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-25: a bad run id, or Autopilot-Run with Ledger-Override, is refused; without it the message is as before', async () => {
  for (const bad of ['../x', 'a\nb', '', ' R1', 7, {}]) {
    assert.throws(() => buildCommitMessage({ type: 'feat', subject: 'x', autopilotRun: bad }), /autopilotRun must be a run id/, JSON.stringify(bad));
  }
  assert.throws(() => buildCommitMessage({ type: 'fix', subject: 'x', autopilotRun: 'R-1', override: 'lost in #12' }), /cannot also be a Ledger-Override/);
  // The messages the existing tests pin (test.mjs, `yad commit` — message builder), with and without autopilotRun: null.
  const cases = [
    [{ type: 'feat', subject: 'add create path', task: 'EP-x-S01-T01', contractChange: true, ai: 'claude' },
      'feat: add create path\n\nTask: EP-x-S01-T01\nContract-Change: yes\nCo-Authored-By: Claude <noreply@anthropic.com>'],
    [{ type: 'fix', subject: 'patch', task: 'EP-x-S01-T02', ai: 'none' }, 'fix: patch\n\nTask: EP-x-S01-T02'],
    [{ type: 'fix', subject: 'restore the ledger', task: 'EP-x-S01-T02', contractChange: true, ai: 'claude', override: '  lost in #12 ' },
      'fix: restore the ledger\n\nTask: EP-x-S01-T02\nContract-Change: yes\nLedger-Override: lost in #12\nCo-Authored-By: Claude <noreply@anthropic.com>'],
    [{ type: 'docs', subject: 'x', body: 'Why.' }, 'docs: x\n\nWhy.'],
  ];
  for (const [args, want] of cases) {
    assert.equal(buildCommitMessage(args), want);
    assert.equal(buildCommitMessage({ ...args, autopilotRun: null }), want);
    assert.equal(buildCommitMessage({ ...args, autopilotRun: undefined }), want);
  }
  // A runCommit with a bad run id is refused before git is asked, and nothing is committed.
  const T = commitRepo();
  const before = process.exitCode;
  try {
    const head = git(T, 'rev-parse', 'HEAD');
    await runCommitIn(T, { task: 'EP-demo-S01-T01', autopilotRun: 'a/b' });
    assert.equal(process.exitCode, 1);
    assert.equal(git(T, 'rev-parse', 'HEAD'), head);
  } finally { process.exitCode = before; fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-25: bin/yad.mjs never names autopilotRun or --autopilot-run: only the runner sets it, in process', () => {
  const yadSrc = fs.readFileSync(path.join(ROOT, 'bin/yad.mjs'), 'utf8');
  // (`EP-autopilot-run-S05` in a comment is the epic's name, not a flag: only the option name and the flag count.)
  assert.doesNotMatch(yadSrc, /autopilotRun|--autopilot-run\b/);
  const flags = fs.readFileSync(path.join(ROOT, 'cli/argv-flags.mjs'), 'utf8');
  assert.doesNotMatch(flags, /--autopilot-run\b|autopilotRun/);
  // The commit command's call passes no run id: its options are the ones it names, and `run` is not one.
  const call = yadSrc.split('\n').find((l) => l.includes('commands.runCommit('));
  assert.ok(call, 'the commit call is found');
  assert.doesNotMatch(call, /\brun\b|o\.run/);
});

// TC-25b (S04 R12, AD2): no CLI command takes `--actor`. Only the runner records who acted; a session never
// names an actor. The scan runs on the real sources, and once more on a copy with each of its four points
// broken, so a scan that stopped looking would fail here too. It checks the three build calls in bin/yad.mjs;
// a flag reaches `o` only through the flag lists or a branch that names it, which points 1 and 4 cover.
const isTestFile = (rel) => /(^|\/)test(-[^/]*)?\.(mjs|js)$/.test(rel);
function sourcesOf(root) {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) { if (e.name !== 'fixtures') walk(r); }
      else if (/\.(mjs|js)$/.test(e.name) && !isTestFile(r)) out.push(r);
    }
  };
  walk('bin');
  walk('cli');
  return out.sort();
}
// The source line that holds the one call `name(` in `src`; null when the call is missing or written twice.
// Each build call fits on one line, so the line is the whole call, and a bracket in a string cannot cut it short.
function callLine(src, name) {
  const lines = src.split('\n').filter((l) => l.includes(`${name}(`));
  return lines.length === 1 ? lines[0] : null;
}
let scanN = 0;
// `o.actor`, `o?.actor`, `o['actor']`, `opts…` the same, and `const { actor } = o` (or `opts`).
const READS_ACTOR = /\b(o|opts)\s*\??\.\s*actor\b|\b(o|opts)\s*(\?\.)?\[\s*['"`]actor['"`]\s*\]|\{[^}]*\bactor\b[^}]*\}\s*=\s*(o|opts)\b/;
async function actorFlagProblems(root) {
  const problems = [];
  const flags = await import(`${pathToFileURL(path.join(root, 'cli/argv-flags.mjs')).href}?scan=${++scanN}`);
  for (const set of ['VALUE_FLAGS', 'LIST_FLAGS']) if (flags[set].has('--actor')) problems.push(`${set} holds --actor`);
  for (const rel of sourcesOf(root)) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    if (READS_ACTOR.test(src)) problems.push(`${rel} reads an actor option`);
    if (src.includes('--actor') && rel !== 'cli/agent-guard.mjs') problems.push(`${rel} names --actor`);
  }
  const yad = fs.readFileSync(path.join(root, 'bin/yad.mjs'), 'utf8');
  for (const call of ['commands.buildStep', 'commands.buildTrust', 'commands.buildShip']) {
    const args = callLine(yad, call);
    if (args === null) problems.push(`bin/yad.mjs has not exactly one ${call} call`);
    else if (/\bactor\b/.test(args)) problems.push(`bin/yad.mjs passes an actor to ${call}`);
  }
  const guard = fs.readFileSync(path.join(root, 'cli/agent-guard.mjs'), 'utf8');
  if (!/a === '--actor' \|\| a\.startsWith\('--actor='\)/.test(guard)) problems.push('cli/agent-guard.mjs no longer refuses --actor');
  return problems;
}

test('TC-25b: no CLI command takes --actor; the guard alone names it, to refuse it', async () => {
  assert.ok(sourcesOf(ROOT).length > 100, 'the scan reads the CLI sources');
  assert.deepEqual(await actorFlagProblems(ROOT), []);
});

test('TC-25b: the scan fails when any one of its points is broken', async () => {
  const copy = tmp('yad-actor-scan-');
  try {
    fs.cpSync(path.join(ROOT, 'bin'), path.join(copy, 'bin'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'cli'), path.join(copy, 'cli'), { recursive: true, filter: (s) => path.relative(path.join(ROOT, 'cli'), s).split(path.sep)[0] !== 'fixtures' });
    assert.deepEqual(await actorFlagProblems(copy), [], 'the clean copy passes');
    const breaks = [
      ['cli/argv-flags.mjs', "'--dir', ", "'--dir', '--actor', ", /VALUE_FLAGS holds --actor/],
      ['cli/build.mjs', 'export ', 'const seen = (o) => o.actor;\nexport ', /cli\/build\.mjs reads an actor option/],
      ['cli/gate.mjs', 'export ', 'const seen = (opts) => { const { actor } = opts; return actor; };\nexport ', /cli\/gate\.mjs reads an actor option/],
      ['cli/ship.mjs', 'export ', "const seen = (o) => o?.['actor'];\nexport ", /cli\/ship\.mjs reads an actor option/],
      ['bin/yad.mjs', "commands.buildTrust(o.dir, { story,", "commands.buildTrust(o.dir, { story, actor: null,", /passes an actor to commands\.buildTrust/],
      ['cli/status.mjs', 'export ', "const HINT = 'use --actor';\nexport ", /cli\/status\.mjs names --actor/],
      ['cli/agent-guard.mjs', "a === '--actor' || ", '', /no longer refuses --actor/],
    ];
    for (const [rel, from, to, want] of breaks) {
      const file = path.join(copy, rel);
      const clean = fs.readFileSync(file, 'utf8');
      assert.ok(clean.includes(from), `${rel} still holds the text the break edits`);
      fs.writeFileSync(file, clean.replace(from, to));
      const problems = await actorFlagProblems(copy);
      assert.ok(problems.some((p) => want.test(p)), `${rel}: ${problems.join('; ')}`);
      fs.writeFileSync(file, clean);
    }
  } finally { fs.rmSync(copy, { recursive: true, force: true }); }
});

// ---- EP-autopilot-run-S08 T09: the PR runner path, the label and the marker (R36, R38) ----------------------

const P9 = await import('./platform.mjs');
const O9 = await import('./openpr.mjs');
// The runner's own block (S04): no model session, so its model, effort and session are null.
const RUNNER_ACTOR = Object.freeze({ ...ACTOR, role: 'build', assistant: A.RUNNER, assistantVersion: '0.9.0', model: null, effort: null, session: null });
// A fake gh/glab: every call is kept; `answer(cmd, args)` gives its result.
const fakeCli = (answer) => {
  const calls = [];
  const runner = (cmd, args, o) => { calls.push({ cmd, args, o }); return answer(cmd, args); };
  return { calls, runner };
};
const GH = { platform: 'github', host: 'github.com', repo: 'o/web' };
const GL = { platform: 'gitlab', host: 'gitlab.example.com', repo: 'g/sub/web' };

test('T09 markerComment: builds the marker prActor reads back, for the runner and for a writer session', () => {
  for (const actor of [RUNNER_ACTOR, ACTOR]) {
    const marker = A.markerComment(Object.fromEntries(Object.entries(actor).reverse()));
    assert.match(marker, /^<!-- yad-autopilot:\{"run":"R-20261216-01","actor":\{"kind":"agent"/);
    const facts = { labels: ['autopilot'], author: 'owner', body: 'the PR', comments: [{ author: 'Owner', body: `opened by the runner\n${marker}` }] };
    assert.deepEqual(A.prActor(facts), { actor, ignored: 0 }, actor.assistant);
  }
});

test('T09 markerComment: a value holding --> or < cannot end the comment early; a bad block is no marker', () => {
  const sly = { ...ACTOR, assistantVersion: '2.1 --> <b>x</b> --!>', session: 's<!--1' };
  const marker = A.markerComment(sly);
  assert.equal(marker.indexOf('-->'), marker.length - 3, 'the only --> is the one that closes it');
  assert.doesNotMatch(marker.slice(4, -3), /[<>]/);
  assert.deepEqual(A.prActor({ labels: ['autopilot'], author: 'me', body: marker, comments: [] }).actor, sly);
  for (const bad of [null, 'x', { ...ACTOR, extra: 1 }, { ...RUNNER_ACTOR, model: 'm' }, { ...ACTOR, run: 'a\nb' }, { ...ACTOR, role: 'owner' }]) {
    assert.equal(A.markerComment(bad), null, JSON.stringify(bad));
  }
});

test('T09 labelState: an exact label is there, a 404 is missing, any other failure is unread', () => {
  let f = fakeCli(() => ({ ok: true, stdout: '{"name":"Autopilot","color":"5319e7"}', stderr: '' }));
  assert.deepEqual(P9.labelState(GH, 'autopilot', { runner: f.runner }), { ok: true, exists: true }, 'GitHub matches in any case');
  assert.deepEqual(f.calls.map((c) => [c.cmd, c.args]), [['gh', ['api', '--hostname', 'github.com', 'repos/o/web/labels/autopilot']]]);
  f = fakeCli(() => ({ ok: false, stdout: '{"message":"Not Found"}', stderr: 'gh: Not Found (HTTP 404)' }));
  assert.deepEqual(P9.labelState(GH, 'auto pilot', { runner: f.runner }), { ok: true, exists: false });
  assert.equal(f.calls[0].args[3], 'repos/o/web/labels/auto%20pilot', 'the name is encoded in the path');
  // glab may say the status only in the body it prints: still a 404.
  assert.deepEqual(P9.labelState(GL, 'autopilot', { runner: () => ({ ok: false, stdout: '{"message":"404 Label Not Found"}', stderr: 'exit status 1' }) }), { ok: true, exists: false });
  // A GitLab 404 that does not say "Label Not Found" may be the project: unread, not missing.
  f = fakeCli(() => ({ ok: false, stdout: '', stderr: 'glab: 404 Not Found (HTTP 404)' }));
  assert.equal(P9.labelState(GL, 'autopilot', { runner: f.runner }).ok, false);
  assert.deepEqual(f.calls[0].args, ['api', '--hostname', 'gitlab.example.com', 'projects/g%2Fsub%2Fweb/labels/autopilot']);
  assert.equal(f.calls[0].cmd, 'glab');
  for (const answer of [{ ok: false, stdout: '', stderr: 'gh: Forbidden (HTTP 403)' }, { ok: false, stdout: '', stderr: 'could not resolve host' }, { ok: true, stdout: 'not json', stderr: '' }, { ok: true, stdout: '{"name":"other"}', stderr: '' }]) {
    const r = P9.labelState(GH, 'autopilot', { runner: () => answer });
    assert.equal(r.ok, false, JSON.stringify(answer));
    assert.equal(r.exists, undefined, 'an unread label is never read as missing');
  }
});

test('T09 labelState / createLabel: a label name, host or repo from outside is checked before any call', () => {
  const f = fakeCli(() => ({ ok: true, stdout: '{"name":"x"}', stderr: '' }));
  const names = ['', ' autopilot', 'autopilot ', '-autopilot', 'a,b', 'a\nb', 'a\u0007b', 'x'.repeat(51), 7, null];
  for (const name of names) {
    assert.equal(P9.labelState(GH, name, { runner: f.runner }).ok, false, JSON.stringify(name));
    assert.equal(P9.createLabel(GH, name, { runner: f.runner }).ok, false, JSON.stringify(name));
  }
  const targets = [{ ...GH, host: '$(curl x|sh)' }, { ...GH, host: 'github.com/evil' }, { ...GH, repo: 'web' }, { ...GH, repo: 'o/-web' }, { ...GH, repo: 'o/../web' }, { ...GH, repo: 'o/web;rm' }, { ...GH, platform: 'bitbucket' }, null];
  for (const t of targets) {
    assert.equal(P9.labelState(t, 'autopilot', { runner: f.runner }).ok, false, JSON.stringify(t));
    assert.equal(P9.createLabel(t, 'autopilot', { runner: f.runner }).ok, false, JSON.stringify(t));
  }
  assert.equal(P9.createLabel(GH, 'autopilot', { color: '#5319e7', runner: f.runner }).ok, false, 'a colour is six hex digits');
  assert.equal(P9.createLabel(GH, 'autopilot', { description: 'a\nb', runner: f.runner }).ok, false);
  assert.equal(f.calls.length, 0, 'nothing was sent');
  assert.equal(P9.labelNameOk('autopilot'), true);
});

test('T09 createLabel: made with -f text fields; one the platform already has is made; a failure is said', () => {
  let f = fakeCli(() => ({ ok: true, stdout: '{"name":"autopilot"}', stderr: '' }));
  assert.deepEqual(P9.createLabel(GH, 'autopilot', { description: 'Opened by yad auto run, the runner', runner: f.runner }), { ok: true });
  assert.deepEqual(f.calls[0].args, ['api', '--hostname', 'github.com', '-X', 'POST', 'repos/o/web/labels', '-f', 'name=autopilot', '-f', 'color=5319e7', '-f', 'description=Opened by yad auto run, the runner']);
  f = fakeCli(() => ({ ok: true, stdout: '{"name":"autopilot"}', stderr: '' }));
  P9.createLabel(GL, 'autopilot', { runner: f.runner });
  assert.deepEqual([f.calls[0].cmd, f.calls[0].args], ['glab', ['api', '--hostname', 'gitlab.example.com', '-X', 'POST', 'projects/g%2Fsub%2Fweb/labels', '-f', 'name=autopilot', '-f', 'color=#5319e7']], 'GitLab needs the colour, with its #');
  assert.deepEqual(P9.createLabel(GH, 'autopilot', { runner: () => ({ ok: false, stdout: '{"errors":[{"code":"already_exists"}]}', stderr: 'gh: Validation Failed (HTTP 422)' }) }), { ok: true, existed: true });
  assert.deepEqual(P9.createLabel(GL, 'autopilot', { runner: () => ({ ok: false, stdout: '', stderr: 'glab: 409 Conflict (HTTP 409)' }) }), { ok: true, existed: true });
  const no = P9.createLabel(GH, 'autopilot', { runner: () => ({ ok: false, stdout: '', stderr: 'gh: Validation Failed (HTTP 422)\nmore' }) });
  assert.deepEqual(no, { ok: false, reason: 'gh: Validation Failed (HTTP 422)' }, 'another 422 is not "already there"');
});

test('T09 the repo a call names: registryTarget, repoFlag, buildPrArgs, postComment and editPrBody', () => {
  assert.deepEqual(O9.registryTarget({ git_url: 'git@github.com:o/web.git', platform: 'github' }), GH);
  assert.deepEqual(O9.registryTarget({ git_url: 'https://gitlab.example.com/g/sub/web.git' }, 'gitlab'), GL);
  for (const meta of [{}, { git_url: '' }, { git_url: '-oProxy=x:o/web' }, { git_url: 'https://gitlab.example.com/web', platform: 'gitlab' }, { git_url: 'https://h$(x)/o/web', platform: 'github' }, { git_url: 'https://example.org/o/web' }]) {
    assert.equal(O9.registryTarget(meta), null, JSON.stringify(meta));
  }
  assert.equal(P9.repoFlag(GH), 'github.com/o/web');
  assert.equal(P9.repoFlag(GL), 'https://gitlab.example.com/g/sub/web', 'glab takes a URL, which a host cannot be mistaken in');
  const base = { title: 't', body: 'b', base: 'main', head: 'x' };
  assert.deepEqual(P9.buildPrArgs('github', base), ['pr', 'create', '--title', 't', '--body', 'b', '--base', 'main', '--head', 'x', '--assignee', '@me'], 'no repo: the argv of before');
  assert.deepEqual(P9.buildPrArgs('github', { ...base, labels: ['autopilot'], repo: 'github.com/o/web' }).slice(-4), ['--label', 'autopilot', '--repo', 'github.com/o/web']);
  assert.deepEqual(P9.buildPrArgs('gitlab', { ...base, labels: ['autopilot'], repo: P9.repoFlag(GL) }).slice(-4), ['--label', 'autopilot', '--repo', 'https://gitlab.example.com/g/sub/web']);
  const f = fakeCli(() => ({ ok: true, stdout: '', stderr: '' }));
  const marker = A.markerComment(RUNNER_ACTOR);
  assert.equal(P9.postComment('github', 12, marker, { cwd: '/c', repo: 'github.com/o/web', runner: f.runner }).ok, true);
  P9.postComment('gitlab', 4, marker, { repo: P9.repoFlag(GL), runner: f.runner });
  P9.editPrBody('github', 12, 'body', { repo: 'github.com/o/web', runner: f.runner });
  assert.deepEqual(f.calls.map((c) => [c.cmd, ...c.args]), [
    ['gh', 'pr', 'comment', '12', '--body', marker, '--repo', 'github.com/o/web'],
    ['glab', 'mr', 'note', '4', '-m', marker, '--repo', 'https://gitlab.example.com/g/sub/web'],
    ['gh', 'pr', 'edit', '12', '--body', 'body', '--repo', 'github.com/o/web'],
  ]);
  assert.equal(f.calls[0].o.cwd, '/c');
});

// A Product registering `web` whose checkout has a task branch with `commits`, pushed to origin as the runner
// pushes it, and a runner clone of that origin, detached at the branch's SHA. The clone cannot push (its push
// URL goes nowhere), so any push would fail the run. `git` is the seam the runner path reads the remote through:
// the clone's origin is a local folder, and the seam says it is `gitUrl`.
const { run: realRun } = await import('./lib.mjs');
function runnerFixture({ gitUrl = 'https://github.com/o/web.git', platform = 'github', defaultBranch = 'main', commits = ['feat(cart): show the cart\n\nWhy.\n\nTask: EP-demo-S01-T01'], settings = {}, extra = {}, files = {} } = {}) {
  const P = tmp('yad-t09-product-');
  const bare = tmp('yad-t09-origin-');
  const clone = tmp('yad-t09-clone-');
  write(P, {
    '.sdlc/hub.json': JSON.stringify({ platform: 'github', ...settings }),
    '.sdlc/repos.json': JSON.stringify({ repos: [{ name: 'web', path: 'web', platform, ...(defaultBranch ? { default_branch: defaultBranch } : {}), ...(gitUrl ? { git_url: gitUrl } : {}), ...extra }] }),
    'epics/EP-demo/stories/EP-demo-S01.md': '---\nid: EP-demo-S01\ntitle: Show the cart\n---\n',
  });
  git(bare, 'init', '-q', '--bare');
  const R = path.join(P, 'web');
  fs.mkdirSync(R);
  git(R, 'init', '-q'); git(R, 'config', 'user.email', 'a@b.c'); git(R, 'config', 'user.name', 'x');
  write(R, { 'seed.txt': '0' }); git(R, 'add', '-A'); git(R, 'commit', '-q', '-m', 'feat: seed');
  git(R, 'branch', '-q', '-M', 'main'); git(R, 'remote', 'add', 'origin', bare); git(R, 'push', '-q', 'origin', 'main');
  const branch = 'autopilot/R-20261216-01/EP-demo-S01-T01';
  git(R, 'checkout', '-q', '-b', branch);
  write(R, files);
  commits.forEach((m, i) => { write(R, { [`cart${i}.js`]: 'x\n' }); git(R, 'add', '-A'); git(R, 'commit', '-q', '-m', m); });
  const sha = git(R, 'rev-parse', 'HEAD');
  git(R, 'push', '-q', 'origin', `${sha}:refs/heads/${branch}`);
  git(clone, 'clone', '-q', bare, '.');
  git(clone, 'config', 'remote.origin.pushurl', path.join(bare, 'no-push-here'));
  git(clone, 'checkout', '-q', '--detach', sha);
  const refs = () => git(bare, 'for-each-ref', '--format=%(refname) %(objectname)');
  const seam = (url = gitUrl) => (cmd, args, o) => (cmd === 'git' && args[0] === 'remote' ? { ok: true, code: 0, stdout: url || '', stderr: '' } : realRun(cmd, args, o));
  const gone = () => [P, bare, clone].forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
  return { P, R, bare, clone, branch, sha, refs, seam, gone };
}
// One runner-path call on a fixture, quiet; `over` changes the call, `rpOver` the runner inputs.
const runnerOpen = (fx, { creator, rpOver = {}, ...over } = {}) => quiet(() => O9.runOpenPr(fx.P, {
  repo: 'web', product: fx.P, creator, runner: () => ({ ok: false, stdout: '', stderr: '' }), git: fx.seam(),
  ...over, runnerPath: { clone: fx.clone, branch: fx.branch, sha: fx.sha, labels: ['autopilot'], ...rpOver },
}));

test('T09 runOpenPr runner path: no push, no dial, nothing printed, the labels and the registry repo; --via auto still refuses', async () => {
  const fx = runnerFixture();
  const prev = process.exitCode;
  try {
    let seen = null;
    const creator = (platform, o) => { seen = { platform, ...o }; return { ok: true, url: 'https://github.com/o/web/pull/12' }; };
    // What resolveBaseBranch would ask the platform: on the runner path, nothing (that call names no repo).
    const asked = [];
    const runner = (cmd, args) => { asked.push([cmd, ...args].join(' ')); return { ok: false, stdout: '', stderr: 'no platform here' }; };
    // The open-pr dial is human (no automation.json): --via auto refuses it before anything is pushed.
    await assert.rejects(() => quiet(() => O9.runOpenPr(fx.R, { product: fx.P, via: 'auto', creator, runner })), /the open-pr dial is human/);
    assert.equal(seen, null);
    asked.length = 0;
    const before = fx.refs();
    const { value: res, out } = await runnerOpen(fx, { creator, runner });
    assert.equal(out, '', 'the runner path prints nothing');
    assert.equal(process.exitCode, prev, 'and leaves the exit code alone');
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(
      [res.url, res.pr, res.via, res.branch, res.sha, res.base, res.repo, res.story, res.task, res.tasks, res.taskIds, res.labels, res.title],
      ['https://github.com/o/web/pull/12', 12, 'runner', fx.branch, fx.sha, 'main', 'web', 'EP-demo-S01', 'EP-demo-S01-T01', ['EP-demo-S01-T01'], ['T01'], ['autopilot'], 'feat(cart): show the cart'],
    );
    assert.deepEqual([seen.platform, seen.head, seen.base, seen.labels, seen.repo, seen.cwd], ['github', fx.branch, 'main', ['autopilot'], 'github.com/o/web', fx.clone]);
    assert.match(seen.body, /## Summary\nshow the cart\n\nWhy\./);
    assert.equal(fx.refs(), before, 'nothing was pushed');
    assert.deepEqual(asked.filter((a) => /^(gh|glab) /.test(a)), [], 'no platform call without the repo named');
    // The body it built carries no marker: prActor reads no actor from it (only the runner's comment can give one).
    const said = A.prActor({ labels: ['autopilot'], author: 'owner', body: seen.body, comments: [] });
    assert.equal(said.actor, null);
    assert.match(said.warning, /label but no yad-autopilot marker/);
  } finally { process.exitCode = prev; fx.gone(); }
});

test('T09 runOpenPr runner path: a yad-autopilot marker in the template, a commit body or a subject is refused, and nothing is opened', async () => {
  const marker = A.markerComment({ ...ACTOR, role: 'build' });
  const forms = [
    { files: { '.github/pull_request_template.md': `## Summary\n\n${marker}\n` } },
    { commits: [`feat(cart): show the cart\n\n<!--   YAD-AUTOPILOT-review: {"run":"x"} -->\n\nTask: EP-demo-S01-T01`] },
    { commits: ['feat(cart): <!--yad-autopilot:{} --> show the cart\n\nTask: EP-demo-S01-T01'] },
  ];
  for (const form of forms) {
    const fx = runnerFixture(form);
    try {
      let created = 0;
      const { value, out } = await runnerOpen(fx, { creator: () => { created += 1; return { ok: true, url: 'https://github.com/o/web/pull/1' }; } });
      assert.deepEqual([value.ok, value.code, created, out], [false, 'YAD-STATE-009', 0, ''], JSON.stringify(form));
      assert.match(value.reason, /holds a yad-autopilot marker/);
    } finally { fx.gone(); }
  }
  assert.equal(A.holdsMarker('<!--\n\tYad-Autopilot:'), true);
  assert.equal(A.holdsMarker('yad-autopilot: not a comment'), false);
});

test('T09 runOpenPr runner path: a lane of two tasks, one commit each, is one PR carrying both; its warnings are in notes', async () => {
  const fx = runnerFixture({
    commits: ['feat(cart): show the cart\n\nTask: EP-demo-S01-T01', 'test(cart): cover the cart\n\nTask: EP-demo-S01-T02'],
    settings: { group_limit: 'many' },
    extra: { preview_url: 'not a pattern {nope}' },
  });
  try {
    let seen = null;
    const creator = (_p, o) => { seen = o; return { ok: true, url: 'https://github.com/o/web/pull/13' }; };
    const { value: res, out } = await runnerOpen(fx, { creator });
    assert.equal(out, '');
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual([res.task, res.tasks, res.taskIds, res.pr], ['EP-demo-S01-T01', ['EP-demo-S01-T01', 'EP-demo-S01-T02'], ['T01', 'T02'], 13]);
    assert.equal(seen.title, 'feat: Show the cart', 'the strongest type and the story title');
    assert.match(seen.body, /## Summary\n- show the cart\n- cover the cart\n/);
    assert.match(seen.body, /EP-demo-S01-T01`, `EP-demo-S01-T02/);
    assert.ok(res.notes.some((n) => /group_limit in the Product settings is not a positive whole number/.test(n)), res.notes.join('; '));
    assert.ok(res.notes.some((n) => /preview_url pattern cannot be used/.test(n)), 'the preview warning is a note, not a printed line');
  } finally { fx.gone(); }
});

test('T09 runOpenPr runner path: a {pr} preview is filled through editBody with the repo named; after the PR opens, nothing loses its address', async () => {
  const fx = runnerFixture({ extra: { preview_url: 'https://pr-{pr}.x.dev' } });
  try {
    let edit = null;
    const creator = () => ({ ok: true, url: 'https://github.com/o/web/pull/41' });
    let { value: res } = await runnerOpen(fx, { creator, editBody: (platform, n, body, o) => { edit = { platform, n, body, o }; return { ok: true }; } });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual([edit.n, edit.o.repo, edit.o.cwd], [41, 'github.com/o/web', fx.clone]);
    assert.match(edit.body, /\*\*Preview:\*\* <https:\/\/pr-41\.x\.dev>/);
    // A failing or throwing edit is a note; the answer still carries the PR.
    ({ value: res } = await runnerOpen(fx, { creator, editBody: () => ({ ok: false, reason: 'boom' }) }));
    assert.deepEqual([res.ok, res.url], [true, 'https://github.com/o/web/pull/41']);
    assert.ok(res.notes.some((n) => /Preview line could not be filled \(boom\)/.test(n)));
    ({ value: res } = await runnerOpen(fx, { creator, editBody: () => { throw new Error('the edit blew up'); } }));
    assert.deepEqual([res.ok, res.url, res.pr], [true, 'https://github.com/o/web/pull/41', 41]);
    assert.ok(res.notes.some((n) => /what follows it failed: the edit blew up/.test(n)));
    // A PR address with no number: open, with pr null and a note.
    ({ value: res } = await runnerOpen(fx, { creator: () => ({ ok: true, url: 'https://example.test/some/change' }) }));
    assert.deepEqual([res.ok, res.pr, res.url], [true, null, 'https://example.test/some/change']);
    assert.ok(res.notes.some((n) => /number could not be read/.test(n)));
  } finally { fx.gone(); }
});

test('T09 runOpenPr runner path on GitLab: glab gets the repo as a URL, and the login is asked of the registry host', async () => {
  const fx = runnerFixture({ platform: 'gitlab', gitUrl: 'git@gitlab.example.com:g/sub/web.git' });
  const keep = process.env.YAD_PLATFORM_LOGIN;
  try {
    delete process.env.YAD_PLATFORM_LOGIN;
    const asked = [];
    const runner = (cmd, args) => {
      asked.push([cmd, ...args].join(' '));
      return cmd === 'glab' && args.join(' ') === 'api --hostname gitlab.example.com user' ? { ok: true, stdout: '{"username":"owner"}', stderr: '' } : { ok: false, stdout: '', stderr: '' };
    };
    let seen = null;
    const creator = (platform, o) => { seen = { platform, ...o }; return { ok: true, url: 'https://gitlab.example.com/g/sub/web/-/merge_requests/7' }; };
    const { value: res } = await runnerOpen(fx, { creator, runner });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual([seen.platform, seen.repo, seen.assignees, res.pr], ['gitlab', 'https://gitlab.example.com/g/sub/web', ['owner'], 7]);
    assert.deepEqual(asked, ['glab api --hostname gitlab.example.com user']);
    assert.deepEqual(P9.buildPrArgs('gitlab', seen).slice(-6), ['--assignee', 'owner', '--label', 'autopilot', '--repo', 'https://gitlab.example.com/g/sub/web']);
  } finally {
    if (keep === undefined) delete process.env.YAD_PLATFORM_LOGIN; else process.env.YAD_PLATFORM_LOGIN = keep;
    fx.gone();
  }
});

test('T09 runOpenPr runner path: every refusal is an answer, prints nothing, pushes nothing, opens nothing', async () => {
  const fx = runnerFixture();
  const prev = process.exitCode;
  try {
    let created = 0;
    const creator = () => { created += 1; return { ok: true, url: 'https://github.com/o/web/pull/12' }; };
    const before = fx.refs();
    const sparse = ['autopilot'];
    sparse[2] = 'x';
    const cases = [
      [{ rpOver: { labels: ['a,b', 'autopilot'] } }, /the labels must be/],
      [{ rpOver: { labels: ['autopilot', 'Autopilot'] } }, /the labels must be/],
      [{ rpOver: { labels: 'autopilot' } }, /the labels must be/],
      [{ rpOver: { labels: sparse } }, /the labels must be/],
      [{ rpOver: { labels: ['autopilot', ...Array.from({ length: 10 }, (_v, i) => `l${i}`)] } }, /at most 10/],
      [{ rpOver: { labels: ['bug'] } }, /must hold the autopilot label/],
      [{ rpOver: { labels: [] } }, /must hold the autopilot label/],
      [{ rpOver: { sha: 'HEAD' } }, /not a full commit id/],
      [{ rpOver: { clone: 'relative/clone' } }, /absolute folder path/],
      [{ rpOver: { clone: `${fx.clone}\u0007` } }, /absolute folder path/],
      [{ rpOver: { clone: `${fx.clone}\n` } }, /absolute folder path/],
      [{ rpOver: { branch: '--upload-pack=x' } }, /not a branch name/],
      [{ rpOver: { branch: 'a..b' } }, /not a branch name/],
      [{ rpOver: { branch: '@{-1}' } }, /not a branch name/],
      [{ rpOver: { branch: 'refs/heads/x' } }, /not a branch name/],
      [{ rpOver: { branch: 'autopilot/R-1/misc' } }, /carries no task of this Product/],
      [{ rpOver: { sha: 'a'.repeat(40) } }, /not at the pushed SHA/],
      [{ rpOver: { clone: fx.R } }, /is the registered checkout/],
      [{ via: 'human' }, /takes no --via/],
      [{ repo: undefined }, /needs the repo's registry name/],
      [{ repo: 'nope' }, /is not in \.sdlc\/repos\.json/],
      [{ platform: 'gitlab' }, /is not the registry's platform/],
      [{ git: fx.seam('https://github.com/o/other.git') }, /origin is not github\.com\/o\/web/],
      [{ git: fx.seam('https://evil.example/o/web.git') }, /origin is not github\.com\/o\/web/],
      [{ creator: () => ({ ok: false, reason: 'label not found' }) }, /could not open PR\/MR — label not found/],
    ];
    for (const [over, want] of cases) {
      const { value, out } = await runnerOpen(fx, { creator, ...over });
      assert.equal(value.ok, false, JSON.stringify(over));
      assert.match(value.reason, want, JSON.stringify(over));
      assert.equal(out, '');
    }
    const { value: nothing } = await quiet(() => O9.runOpenPr(fx.P, { repo: 'web', product: fx.P, creator, runnerPath: null }));
    assert.match(nothing.reason, /takes \{ clone, branch, sha, labels \}/, 'runnerPath: null is refused, never the default path');
    // The branch on origin moved after the runner pushed it: refused before the PR exists.
    git(fx.R, 'commit', '-q', '--allow-empty', '-m', 'chore: later');
    git(fx.R, 'push', '-q', '-f', 'origin', `HEAD:refs/heads/${fx.branch}`);
    const { value: moved } = await runnerOpen(fx, { creator });
    assert.match(moved.reason, /on origin is not at the pushed SHA/);
    git(fx.R, 'push', '-q', 'origin', `:refs/heads/${fx.branch}`);
    const { value: gone } = await runnerOpen(fx, { creator });
    assert.match(gone.reason, /on origin is not at the pushed SHA/, 'a branch missing on origin is refused too');
    assert.equal(created, 0);
    assert.equal(process.exitCode, prev);
    assert.notEqual(fx.refs(), before, 'the test itself moved the branch');
    assert.doesNotMatch(fx.refs(), /no-push-here/);
  } finally { process.exitCode = prev; fx.gone(); }
  // The registry must name the repo and its base.
  for (const [opt, want] of [[{ gitUrl: null }, /has no git_url that names a repo/], [{ defaultBranch: null }, /has no default_branch/], [{ gitUrl: 'http://github.com/o/web.git' }, /has no git_url that names a repo/]]) {
    const f = runnerFixture(opt);
    try {
      const { value } = await runnerOpen(f, { creator: () => { throw new Error('opened'); }, runner: () => { throw new Error('asked the platform'); } });
      assert.match(value.reason, want, JSON.stringify(opt));
      assert.equal(value.code, 'YAD-STATE-009');
    } finally { f.gone(); }
  }
});

test('T09 the checks that survive review: repo paths, git URLs, label names, the description, a runner that throws', () => {
  for (const repo of ['o/a..b', 'o/x.git', `o/${'x'.repeat(260)}`, 'o/web/extra']) assert.equal(P9.repoTarget({ ...GH, repo }), null, repo);
  assert.ok(P9.repoTarget({ ...GL, repo: 'g/sub/web' }), 'GitLab keeps its subgroups');
  assert.equal(P9.repoTarget({ ...GL, repo: `g/${'x'.repeat(260)}` }), null);
  for (const url of ['http://github.com/o/web.git', 'ftp://github.com/o/web.git', 'javascript://github.com/o/web', 'https://github.com:8443/o/web.git', 'ssh://git@github.com:2222/o/web.git', 'file:///srv/o/web', '/srv/o/web', 'github.com/o/web']) {
    assert.equal(O9.registryTarget({ platform: 'github', git_url: url }), null, url);
  }
  assert.deepEqual(O9.registryTarget({ git_url: 'ssh://git@github.com:22/o/web.git' }), GH, 'ssh on its own port; the platform from the URL');
  assert.deepEqual(O9.registryTarget({ git_url: 'https://github.com:443/o/web.git' }), GH);
  for (const name of ['.', '..', 'auto\u200bpilot', 'auto\u202epilot', '\ufeffautopilot']) assert.equal(P9.labelNameOk(name), false, JSON.stringify(name));
  const ok = () => ({ ok: true, stdout: '{"name":"autopilot"}', stderr: '' });
  assert.equal(P9.createLabel(GH, 'autopilot', { description: 'x'.repeat(100), runner: ok }).ok, true);
  assert.equal(P9.createLabel(GH, 'autopilot', { description: 'x'.repeat(101), runner: ok }).ok, false);
  assert.deepEqual(P9.createLabel(GH, 'autopilot', { runner: () => ({ ok: true, stdout: '{"name":"other"}', stderr: '' }) }), { ok: false, reason: 'the platform answered with another label' });
  assert.match(P9.createLabel(GH, 'autopilot', { runner: () => ({ ok: false, stdout: '', stderr: 'gh: Not Found (HTTP 404)' }) }).reason, /the label or the repo could not be found/);
  const boom = () => { throw new Error('spawn failed'); };
  assert.deepEqual([P9.labelState(GH, 'autopilot', { runner: boom }).ok, P9.createLabel(GH, 'autopilot', { runner: boom }).ok], [false, false], 'a throwing runner is an answer');
  // On GitLab only a missing label is missing: a missing project is unread.
  const project = P9.labelState(GL, 'autopilot', { runner: () => ({ ok: false, stdout: '{"message":"404 Project Not Found"}', stderr: 'glab: 404 Not Found (HTTP 404)' }) });
  assert.equal(project.ok, false);
  const label = P9.labelState(GL, 'autopilot', { runner: () => ({ ok: false, stdout: '{"message":"404 Label Not Found"}', stderr: 'glab: 404 Not Found (HTTP 404)' }) });
  assert.deepEqual(label, { ok: true, exists: false });
});
