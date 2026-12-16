// EP-autopilot-S08: the stop rules, warnings, the ceiling, the preflight and notices. TC-48 to TC-56.
// Every case runs on temp folders with its own HOME and env. No test reaches the network or the real home, and no
// test runs osascript: the desktop runner is always a fake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_CAPTURE = '0';

const S = await import('./auto/stops.mjs');
const R = await import('./auto/record.mjs');

const tmp = (name = 'yad-stops-') => fs.mkdtempSync(path.join(os.tmpdir(), name));
const NOW = Date.UTC(2026, 11, 16, 9, 0, 0);

const ids = (list) => list.map((x) => x.id);
// A command view as the guard builds it, for the table's own tests (the guard's tests go through the real parser).
const view = (line, { forcePush = false } = {}) => {
  const words = line.split(/\s+/).filter(Boolean);
  const git = words[0] === 'git' ? words.slice(1).filter((w, i, a) => !(w === '-C' || a[i - 1] === '-C')) : null;
  const yad = words[0] === 'yad' ? words.slice(1) : null;
  return { words, git, yad, forcePush };
};

// ---- T02: the rule table ---------------------------------------------------------------------------------

test('TC-48: the table holds S1-S9, W1-W3, Σ1-Σ2, each with its fixed id, a kind and a test function; no other ids', () => {
  assert.deepEqual(S.RULE_IDS, ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'W1', 'W2', 'W3', 'Σ1', 'Σ2']);
  assert.ok(Object.isFrozen(S.RULES));
  for (const r of S.RULES) {
    assert.ok(['command', 'path', 'usage', 'precondition'].includes(r.kind), r.id);
    assert.equal(r.kind, r.kinds[0]);
    assert.equal(typeof r.test, 'function', r.id);
    assert.equal(typeof r.name, 'string');
    assert.ok(r.name.length > 0);
    assert.equal(r.effect, r.id.startsWith('S') ? 'stop' : r.id.startsWith('W') ? 'warning' : 'summary');
    assert.ok(Object.isFrozen(r));
  }
  const kindOf = Object.fromEntries(S.RULES.map((r) => [r.id, r.kinds.join('+')]));
  assert.deepEqual(kindOf, { S1: 'command', S2: 'command', S3: 'command', S4: 'command+path', S5: 'path', S6: 'usage', S7: 'usage',
    S8: 'precondition', S9: 'command', W1: 'usage', W2: 'usage', W3: 'usage', 'Σ1': 'path', 'Σ2': 'path' });
  assert.deepEqual(S.CHECK_IDS, ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'W1', 'W2', 'W3']);
  assert.equal(S.ruleById('S6').name, 'hard ceiling');
  assert.equal(S.ruleById('S10'), null);
  // A rule answers null for a kind it does not judge.
  for (const r of S.RULES) for (const k of ['command', 'path', 'usage', 'precondition']) if (!r.kinds.includes(k)) assert.equal(r.test({ kind: k }), null, `${r.id} ${k}`);
});

test('TC-48: the table is pure — it imports nothing and reads no clock or randomness', () => {
  const src = fs.readFileSync(new URL('./auto/stops.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /^\s*import\s/m);
  assert.doesNotMatch(src, /Date\.now|new Date|Math\.random|process\./);
});

test('command rules (unit): each fires on its trigger and names it; a plain command fires nothing', () => {
  const ctx = { repo: 'engine', branch: 'feat/x', pushed: true, defaultBranch: 'main' };
  const site = { repo: 'yadflow-site', branch: 'feat/y', pushed: true, defaultBranch: 'main' };
  const cases = [
    ['git push --force origin x', ctx, 'S1', { forcePush: true }],
    ['git push --delete origin x', ctx, 'S1'],
    ['git push origin :old', ctx, 'S1'],
    ['git filter-branch --all', ctx, 'S1'],
    ['git filter-repo --path x', ctx, 'S1'],
    ['git reset --hard HEAD~1', ctx, 'S1'],
    ['git rebase main', ctx, 'S1'],
    ['git rebase main', { ...ctx, pushed: undefined }, 'S1'],
    ['gh api -X DELETE repos/o/r/git/refs/heads/x', ctx, 'S1'],
    ['git push origin release', ctx, 'S2'],
    ['git push origin HEAD:next', ctx, 'S2'],
    ['git push origin refs/heads/release', ctx, 'S2'],
    ['git push', { ...ctx, branch: 'release' }, 'S2'],
    ['git merge feat/x', { ...ctx, branch: 'next' }, 'S2'],
    ['gh pr create --base release --title t', ctx, 'S2'],
    ['gh pr merge 12 --squash', site, 'S2'],
    ['glab mr merge 3', site, 'S2'],
    ['wrangler d1 migrations apply DB --remote', ctx, 'S3'],
    ['npx wrangler d1 execute DB --remote --command x', ctx, 'S3'],
    ['pnpm dlx wrangler d1 execute DB --remote', ctx, 'S3'],
    ['cat .env', ctx, 'S4'],
    ['cp .env.local /tmp/x', ctx, 'S4'],
    ['cat deploy/server.pem', ctx, 'S4'],
    ['cat id.key', ctx, 'S4'],
    ['cat config/secrets.yml', ctx, 'S4'],
    ['gh auth login', ctx, 'S4'],
    ['glab auth status', ctx, 'S4'],
    ['npm login', ctx, 'S4'],
    ['gh secret set TOKEN', ctx, 'S4'],
    ['glab variable set X', ctx, 'S4'],
    ['gh api repos/o/r/branches/main/protection', ctx, 'S4'],
    ['gh api repos/o/r/rulesets', ctx, 'S4'],
    ['yad skip EP-x ui', ctx, 'S9'],
    ['yad epic new fix-it --type hotfix --parent EP-x', ctx, 'S9'],
    ['yad epic new fix-it --type=hotfix', ctx, 'S9'],
  ];
  for (const [line, c, want, opts] of cases) {
    const got = S.commandStops(view(line, opts), c);
    assert.deepEqual(ids(got), [want], line);
    assert.equal(typeof got[0].trigger, 'string');
    assert.equal(got[0].effect, 'stop');
  }
  const quiet = [
    ['git push origin feat/x', ctx],
    ['git push origin main', ctx], // engine main is not a deploy branch
    ['gh pr merge 12 --squash', ctx], // an engine PR merges into main
    ['git rebase main', { ...ctx, pushed: false }],
    ['git rebase --continue', ctx],
    ['git reset --soft HEAD~1', ctx],
    ['git merge feat/x', ctx],
    ['gh pr create --body release --title t', ctx],
    ['gh api repos/o/r/pulls', ctx],
    ['gh api repos/o/r/git/refs/heads/x', ctx],
    ['wrangler d1 migrations apply DB --local', ctx],
    ['cat README.md', ctx],
    ['npm test', ctx],
    ['yad status', ctx],
    ['yad epic new x --type change', ctx],
    ['git push origin release', { repo: 'other', branch: 'x' }],
    ['ls', {}],
  ];
  for (const [line, c] of quiet) assert.deepEqual(S.commandStops(view(line), c), [], line);
  assert.deepEqual(S.commandStops(undefined, undefined), []);
});

test('TC-50: the path rules — S5 for the self-change paths, S4 for a tagged path, nothing for a plain change', () => {
  for (const p of ['.github/workflows/x.yml', 'checks/x.sh', 'cli/agent-guard.mjs', 'cli/agent-rules.mjs', 'cli/auto/stops.mjs',
    'hooks/pre-commit', '.claude/settings.json', 'CODEOWNERS', '.github/CODEOWNERS', 'cli/auto.mjs', 'cli/agent-guard-worker.mjs']) {
    assert.deepEqual(ids(S.pathRules({ paths: [p] })), ['S5'], p);
  }
  assert.deepEqual(ids(S.pathRules({ paths: ['src/login.mjs'], tags: { 'src/login.mjs': ['auth'] } })), ['S4']);
  assert.deepEqual(ids(S.pathRules({ paths: ['src/pay.mjs'], tags: { 'src/pay.mjs': ['Payments'] } })), ['S4']);
  assert.deepEqual(ids(S.pathRules({ paths: ['src/p.mjs'], tags: { 'src/p.mjs': ['pii'] } })), ['S4']);
  assert.deepEqual(ids(S.pathRules({ paths: ['.env.production'] })), ['S4']);
  assert.deepEqual(ids(S.pathRules({ paths: ['cli/foo.mjs'] })), []);
  assert.deepEqual(ids(S.pathRules({ paths: ['cli/foo.mjs'], tags: { 'cli/foo.mjs': ['ui'] } })), []);
  assert.deepEqual(ids(S.pathRules({ paths: ['cli/foo.mjs', 'checks/x.sh'], tags: { 'cli/foo.mjs': ['auth'] } })), ['S4', 'S5']);
  assert.deepEqual(S.pathRules(), []);
});

test('TC-56: Σ1 and Σ2 are in the table as summaries (path kind); they fire on their triggers', () => {
  assert.equal(S.ruleById('Σ1').effect, 'summary');
  assert.equal(S.ruleById('Σ2').effect, 'summary');
  assert.deepEqual(ids(S.pathRules({ paths: ['cli/a.mjs', 'cli/b.mjs'], declared: ['cli/a.mjs'] })), ['Σ1']);
  assert.deepEqual(ids(S.pathRules({ paths: ['cli/a.mjs'], declared: ['cli/a.mjs'] })), []);
  assert.deepEqual(ids(S.pathRules({ paths: ['epics/EP-x/contract.md'] })), ['Σ2']);
  assert.deepEqual(ids(S.pathRules({ paths: ['epics/EP-x/architecture.md'] })), ['Σ2']);
  assert.deepEqual(ids(S.pathRules({ paths: ['cli/a.mjs'], contractChange: true })), ['Σ2']);
});

test('TC-51: the usage rules — W1 at 1× cost, W2 at 1× time, W3 at 80%, S6 at 2×; nothing below each line', () => {
  const planned = { costMicroUsd: 1_000_000, timeMin: 100 };
  const at = (cost, time, win = {}) => ids(S.usageRules({ measured: { costMicroUsd: cost, timeMin: time, ...win }, planned }));
  assert.deepEqual(at(900_000, 0), []);
  assert.deepEqual(at(999_999, 99), []);
  assert.deepEqual(at(1_000_000, 0), ['W1']);
  assert.deepEqual(at(0, 100), ['W2']);
  assert.deepEqual(at(1_900_000, 0), ['W1']);
  assert.deepEqual(at(1_999_999, 199), ['W1', 'W2']);
  assert.deepEqual(at(2_000_000, 0), ['S6', 'W1']);
  assert.deepEqual(at(0, 200), ['S6', 'W2']);
  assert.deepEqual(at(0, 0, { fiveHourPermille: 790 }), []);
  assert.deepEqual(at(0, 0, { fiveHourPermille: 799, weekPermille: 799 }), []);
  assert.deepEqual(at(0, 0, { fiveHourPermille: 800 }), ['W3']);
  assert.deepEqual(at(0, 0, { weekPermille: 800 }), ['W3']);
  // A plan whose numbers are not available judges nothing on them.
  assert.deepEqual(ids(S.usageRules({ measured: { costMicroUsd: 9e9, timeMin: 9e9 }, planned: { costMicroUsd: 'not available', timeMin: 0 } })), []);
  assert.deepEqual(ids(S.usageRules({ measured: { costMicroUsd: 1.5, timeMin: -1 }, planned })), []);
  assert.deepEqual(S.usageRules(), []);
  assert.equal(S.CEILING_PERMILLE, 2000);
});

test('S7: a lane that halts twice stops; once does not', () => {
  assert.deepEqual(ids(S.usageRules({ halts: { 'S01/implement': 1 } })), []);
  assert.deepEqual(ids(S.usageRules({ halts: { 'S01/implement': 1, 'S02/checks': 2 } })), ['S7']);
  const t = S.runTotals([
    { type: 'step', story: 'S01', step: 'checks', usage: { costMicroUsd: 10 }, elapsedMin: 3, halted: true },
    { type: 'step', story: 'S01', step: 'checks', usage: { costMicroUsd: 5 }, elapsedMin: 2, halted: true },
    { type: 'step', usage: { costMicroUsd: 1.5 }, elapsedMin: 'x' },
    { type: 'warning', rule: 'W1' }, null, 'x',
  ]);
  assert.deepEqual(t, { costMicroUsd: 15, timeMin: 5, halts: { 'S01/checks': 2 } });
  assert.deepEqual(S.runTotals('nope'), { costMicroUsd: 0, timeMin: 0, halts: {} });
});

test('S8: the precondition rule fires on each failed condition, in the table\'s order', () => {
  const all = Object.fromEntries(S.PRECONDITIONS.map((c) => [c, true]));
  assert.equal(S.preconditionRule(all), null);
  for (const c of S.PRECONDITIONS) {
    const r = S.preconditionRule({ ...all, [c]: false });
    assert.equal(r.id, 'S8');
    assert.deepEqual(r.failed, [c]);
  }
  assert.deepEqual(S.preconditionRule({}).failed, S.PRECONDITIONS);
});

test('isSecretFile: the secret file names, and not their look-alikes', () => {
  for (const p of ['.env', 'a/.env.local', '.ENV', 'k.pem', 'x/y.key', 'secrets.json', 'secrets']) assert.equal(S.isSecretFile(p), true, p);
  for (const p of ['env.md', 'a/b.mjs', 'keys.md', 'my-secrets.md', 'docs/']) assert.equal(S.isSecretFile(p), false, p);
});


// ---- T03: the run-log append -----------------------------------------------------------------------------

test('appendRunLog: warning, stop and notice records, each with t and goalId, one JSON line each', () => {
  const T = tmp();
  try {
    const w = R.appendRunLog(T, 'G-x', { type: 'warning', rule: 'W1', measured: 1_000_000, planned: 1_000_000 }, { now: NOW });
    assert.deepEqual(w, { t: '2026-12-16T09:00:00.000Z', goalId: 'G-x', type: 'warning', rule: 'W1', measured: 1_000_000, planned: 1_000_000 });
    const s = R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-1', rule: 'S1', run: 'r1', step: 'implement', trigger: 'x'.repeat(500), costSoFar: 5, timeSoFar: 2, extra: 'dropped' }, { now: NOW });
    assert.equal(s.trigger.length, R.TRIGGER_MAX);
    assert.equal(s.extra, undefined);
    R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-2', rule: 'S5', trigger: ['checks/x.sh'], costSoFar: 'not available', timeSoFar: 0 }, { now: NOW });
    R.appendRunLog(T, 'G-x', { type: 'notice', channel: 'log', ref: 'stop-1' }, { now: NOW });
    const text = fs.readFileSync(path.join(T, 'autopilot', 'G-x', 'run-log.jsonl'), 'utf8');
    assert.equal(text.split('\n').length, 5);
    assert.ok(text.endsWith('\n'));
    const recs = R.readRunLog(T, 'G-x');
    assert.deepEqual(recs.map((r) => r.type), ['warning', 'stop', 'stop', 'notice']);
    assert.equal(R.nextStopId(recs), 'stop-3');
    assert.equal(R.nextStopId([]), 'stop-1');
    assert.equal(R.nextStopId([{ type: 'stop', id: 'stop-9' }, { type: 'stop', id: 'bad' }, null]), 'stop-10');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-56: no summary record is written in this epic; a bad record or goal id is refused and nothing is written', () => {
  const T = tmp();
  try {
    const bad = [
      { type: 'summary', rule: 'Σ1', what: 'x' },
      { type: 'step', step: 'implement' },
      { type: 'warning', rule: 'W4', measured: 1, planned: 1 },
      { type: 'warning', rule: 'W1', measured: 1.5, planned: 1 },
      { type: 'stop', id: 'x', rule: 'S1', trigger: 'x', costSoFar: 0, timeSoFar: 0 },
      { type: 'stop', id: 'stop-1', rule: 'W1', trigger: 'x', costSoFar: 0, timeSoFar: 0 },
      { type: 'stop', id: 'stop-1', rule: 'S1', costSoFar: 0, timeSoFar: 0 },
      { type: 'stop', id: 'stop-1', rule: 'S1', trigger: 'x', costSoFar: -1, timeSoFar: 0 },
      { type: 'stop', id: 'stop-1', rule: 'S1', trigger: 'x', costSoFar: 0, timeSoFar: 0, run: '../x' },
      { type: 'stop', id: 'stop-1', rule: 'S1', trigger: 'x', costSoFar: 0, timeSoFar: 0, step: 7 },
      { type: 'notice', channel: 'slack', ref: 'stop-1' },
      { type: 'notice', channel: 'log', ref: 'some issue title' },
      null, [],
    ];
    for (const b of bad) assert.throws(() => R.appendRunLog(T, 'G-x', b, { now: NOW }), /record: run-log/, JSON.stringify(b));
    assert.throws(() => R.appendRunLog(T, '../x', { type: 'notice', channel: 'log', ref: 'W1' }), /not a goal id/);
    assert.equal(fs.existsSync(path.join(T, 'autopilot')), false);
    assert.equal(R.runIdOk('r-1.a_b'), true);
    assert.equal(R.runIdOk('a/b'), false);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});
