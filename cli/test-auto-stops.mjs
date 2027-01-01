// EP-autopilot-S08: the stop rules, warnings, the ceiling, the preflight and notices. TC-48 to TC-56.
// Every case runs on temp folders with its own HOME and env. No test reaches the network or the real home, and no
// test runs osascript: the desktop runner is always a fake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_CAPTURE = '0';

const S = await import('./auto/stops.mjs');
const R = await import('./auto/record.mjs');
const N = await import('./auto/notify.mjs');
const P = await import('./auto/preflight.mjs');
const G = await import('./agent-guard.mjs');
const H = await import('./hook.mjs');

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

const KIND_LIST = ['command', 'path', 'usage', 'precondition', 'integrity', 'forecast', 'diff'];
test('TC-48: the table holds S1-S12, W1-W3, Σ1-Σ2, each with its fixed id, a kind and a test function; no other ids', () => {
  assert.deepEqual(S.RULE_IDS, ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'W1', 'W2', 'W3', 'Σ1', 'Σ2']);
  assert.ok(Object.isFrozen(S.RULES));
  for (const r of S.RULES) {
    assert.ok(KIND_LIST.includes(r.kind), r.id);
    assert.equal(r.kind, r.kinds[0]);
    assert.equal(typeof r.test, 'function', r.id);
    assert.equal(typeof r.name, 'string');
    assert.ok(r.name.length > 0);
    assert.equal(r.effect, r.id.startsWith('S') ? 'stop' : r.id.startsWith('W') ? 'warning' : 'summary');
    assert.ok(Object.isFrozen(r));
  }
  const kindOf = Object.fromEntries(S.RULES.map((r) => [r.id, r.kinds.join('+')]));
  assert.deepEqual(kindOf, { S1: 'command', S2: 'command', S3: 'command', S4: 'command+path', S5: 'path', S6: 'usage', S7: 'usage',
    S8: 'precondition', S9: 'command', S10: 'integrity', S11: 'forecast', S12: 'diff', W1: 'usage', W2: 'usage', W3: 'usage', 'Σ1': 'path', 'Σ2': 'path' });
  assert.deepEqual(S.CHECK_IDS, ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'W1', 'W2', 'W3']);
  assert.equal(S.ruleById('S6').name, 'hard ceiling');
  assert.deepEqual(['S10', 'S11', 'S12'].map((id) => S.ruleById(id).name), ['session integrity', 'forecast at 2×', 'tests weakened']);
  assert.equal(S.ruleById('S13'), null);
  // A rule answers null for a kind it does not judge.
  for (const r of S.RULES) for (const k of KIND_LIST) if (!r.kinds.includes(k)) assert.equal(r.test({ kind: k }), null, `${r.id} ${k}`);
  // The other evaluators run none of the new rules.
  assert.deepEqual(ids(S.pathRules({ paths: ['cli/x.mjs'], tags: {} })), []);
  assert.deepEqual(ids(S.usageRules({ measured: { costMicroUsd: 1, timeMin: 1 }, planned: { costMicroUsd: 100, timeMin: 100 } })), []);
  assert.equal(S.preconditionRule(Object.fromEntries(S.PRECONDITIONS.map((c) => [c, true]))), null);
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
  // EP-autopilot-run-S01 (F2): a value that cannot be read fires the rule, never "not judged".
  assert.deepEqual(ids(S.usageRules({ measured: { costMicroUsd: 9e9, timeMin: 9e9 }, planned: { costMicroUsd: 'not available', timeMin: 0 } })), ['S6', 'W1', 'W2']);
  assert.deepEqual(ids(S.usageRules({ measured: { costMicroUsd: 1.5, timeMin: -1 }, planned })), ['S6', 'W1', 'W2']);
  assert.deepEqual(ids(S.usageRules()), ['S6', 'W1', 'W2']);
  assert.equal(S.CEILING_PERMILLE, 2000);
});

test('S7: a lane that halts twice stops; once does not', () => {
  const calm = { measured: { costMicroUsd: 0, timeMin: 0 }, planned: { costMicroUsd: 1, timeMin: 1 } };
  assert.deepEqual(ids(S.usageRules({ ...calm, halts: { 'S01/engine': 1 } })), []);
  assert.deepEqual(ids(S.usageRules({ ...calm, halts: { 'S01/engine': 1, 'S02/engine': 2 } })), ['S7']);
  const t = S.runTotals([
    { type: 'step', story: 'S01', repo: 'engine', step: 'checks', usage: { costMicroUsd: 10 }, elapsedMin: 3, halted: true },
    { type: 'step', story: 'S01', repo: 'engine', step: 'checks', usage: { costMicroUsd: 5 }, elapsedMin: 2, halted: true },
    { type: 'step', usage: { costMicroUsd: 1.5 }, elapsedMin: 'x' },
    { type: 'warning', rule: 'W1' }, null, 'x',
  ]);
  assert.deepEqual(t, { costMicroUsd: 15, timeMin: 5, halts: { 'S01/engine': 2 }, unreadable: ['line 3'] });
  assert.deepEqual(S.runTotals('nope'), { costMicroUsd: 0, timeMin: 0, halts: {}, unreadable: [] });
});

// ---- EP-autopilot-run-S01: counting that fails closed -------------------------------------------------------

const U = 'EP-x-S01/engine/implement';
const budgets = { [U]: { costMicroUsd: 400_000, timeMin: 40 }, 'EP-x-S01/engine/review': { costMicroUsd: 60_000, timeMin: 6 } };
const budgetOf = (u) => budgets[u] ?? null;

test('TC-02 (F2): a planned cost or time that is not a whole number fires W1, W2 and S6, naming the value', () => {
  const measured = { costMicroUsd: 10, timeMin: 1 };
  for (const bad of [4.5, 'not available', -1, 0, null, undefined]) {
    const hits = S.usageRules({ measured, planned: { costMicroUsd: bad, timeMin: 100 } });
    assert.deepEqual(ids(hits), ['S6', 'W1'], String(bad));
    assert.ok(hits.every((h) => h.trigger === 'the planned cost cannot be read'), String(bad));
    assert.deepEqual(ids(S.usageRules({ measured, planned: { costMicroUsd: 1_000_000, timeMin: bad } })), ['S6', 'W2'], String(bad));
  }
  const m = S.usageRules({ measured: { costMicroUsd: 'x', timeMin: 1 }, planned: { costMicroUsd: 1_000_000, timeMin: 100 } });
  assert.deepEqual(m.map((h) => [h.id, h.trigger]), [['S6', 'the measured cost cannot be read'], ['W1', 'the measured cost cannot be read']]);
});

test('TC-03 (F3): a step whose usage was not read adds the unit\'s full budget', () => {
  const step = { type: 'step', unit: U, story: 'EP-x-S01', repo: 'engine', usage: { costMicroUsd: 0, read: false }, elapsedMin: 5 };
  assert.deepEqual(S.runTotals([step], { budgetOf }), { costMicroUsd: 400_000, timeMin: 5, halts: {}, unreadable: [] });
  // The runner's own number wins when it is the larger.
  assert.equal(S.runTotals([{ ...step, usage: { costMicroUsd: 500_000, read: false } }], { budgetOf }).costMicroUsd, 500_000);
  // With no budget, the record's whole-number cost is used; with neither, the unit is unreadable.
  assert.equal(S.runTotals([{ ...step, usage: { costMicroUsd: 400_000, read: false } }]).costMicroUsd, 400_000);
  assert.deepEqual(S.runTotals([{ ...step, usage: { read: false } }]).unreadable, [U]);
  // A read cost that is not a whole number falls back to the budget, or is unreadable.
  assert.equal(S.runTotals([{ ...step, usage: { costMicroUsd: 1.5 } }], { budgetOf }).costMicroUsd, 400_000);
  assert.deepEqual(S.runTotals([{ ...step, unit: 'nope', usage: { costMicroUsd: 1.5 } }], { budgetOf }).unreadable, ['line 1']);
  // A budget lookup that throws counts as no budget.
  assert.deepEqual(S.runTotals([{ ...step, usage: { read: false } }], { budgetOf: () => { throw new Error('x'); } }).unreadable, [U]);
});

test('TC-04: a review adds its usage and its minutes; a session with no step or review after it adds its full budget', () => {
  const recs = [
    { type: 'review', unit: 'EP-x-S01/engine/review', usage: { costMicroUsd: 60_000, read: true }, elapsedMin: 12 },
    { type: 'session', unit: 'EP-x-S02/engine/implement' },
  ];
  const lost = { 'EP-x-S02/engine/implement': { costMicroUsd: 900_000, timeMin: 40 } };
  // 60000 + 900000 µ$; 12 minutes of review + the lost session's 40.
  assert.deepEqual(S.runTotals(recs, { budgetOf: (u) => lost[u] ?? budgetOf(u) }), { costMicroUsd: 960_000, timeMin: 52, halts: {}, unreadable: [] });
  // A session whose unit ended in a step or a review adds nothing of its own.
  const ended = [
    { type: 'session', unit: U }, { type: 'step', unit: U, usage: { costMicroUsd: 7 }, elapsedMin: 1 },
    { type: 'session', unit: 'EP-x-S01/engine/review' }, { type: 'review', unit: 'EP-x-S01/engine/review', usage: { costMicroUsd: 3 }, elapsedMin: 2 },
  ];
  assert.deepEqual(S.runTotals(ended, { budgetOf }), { costMicroUsd: 10, timeMin: 1 + 2, halts: {}, unreadable: [] });
  // A step before its session does not end it; a lost session with no budget, or no unit, is unreadable.
  assert.equal(S.runTotals([ended[1], ended[0]], { budgetOf }).costMicroUsd, 400_007);
  assert.deepEqual(S.runTotals([{ type: 'session', unit: 'EP-x-S09/engine/spec' }, { type: 'session' }], { budgetOf }).unreadable, ['EP-x-S09/engine/spec', 'line 2']);
});

// EP-autopilot-run-budgets R16: a review's minutes fall back to its unit's time budget, and fail closed.
test('TC-103: a review adds its elapsedMin; one that is not a whole number adds its unit\'s time budget, or is unreadable', () => {
  const R1 = 'EP-x-S01/engine/review';
  const R2 = 'EP-x-S02/engine/review';
  const recs = [
    { type: 'review', unit: R1, usage: { costMicroUsd: 1, read: true }, elapsedMin: 12 },
    { type: 'review', unit: R2, usage: { costMicroUsd: 2, read: true }, elapsedMin: 'x' },
  ];
  const own = { [R2]: { costMicroUsd: 50_000, timeMin: 30 } };
  // 12 of its own + 30 from R2's budget.
  assert.deepEqual(S.runTotals(recs, { budgetOf: (u) => own[u] ?? null }), { costMicroUsd: 3, timeMin: 42, halts: {}, unreadable: [] });
  // With no budget either, the unit is unreadable: never counted as 0 minutes without a note.
  assert.deepEqual(S.runTotals(recs, { budgetOf: () => null }), { costMicroUsd: 3, timeMin: 12, halts: {}, unreadable: [R2] });
  for (const bad of [undefined, null, 1.5, -1, '12', 2 ** 53, -0]) {
    assert.deepEqual(S.runTotals([{ ...recs[1], elapsedMin: bad }]).unreadable, [R2], String(bad));
    assert.equal(S.runTotals([{ ...recs[1], elapsedMin: bad }], { budgetOf: (u) => own[u] ?? null }).timeMin, 30, String(bad));
  }
  // A budget whose time is not a whole number does not rescue it.
  assert.deepEqual(S.runTotals([recs[1]], { budgetOf: () => ({ costMicroUsd: 1, timeMin: 2.5 }) }).unreadable, [R2]);
});

test('TC-103: a time budget of 0 does not stand in for minutes that cannot be read, for a review or a step', () => {
  const zero = () => ({ costMicroUsd: 0, timeMin: 0 });
  const review = { type: 'review', unit: 'EP-x-S01/engine/review', usage: { costMicroUsd: 5, read: true }, elapsedMin: 'x' };
  const step = { type: 'step', unit: U, story: 'EP-x-S01', repo: 'engine', usage: { costMicroUsd: 5, read: true }, elapsedMin: 'x' };
  assert.deepEqual(S.runTotals([review], { budgetOf: zero }), { costMicroUsd: 5, timeMin: 0, halts: {}, unreadable: [review.unit] });
  assert.deepEqual(S.runTotals([step], { budgetOf: zero }), { costMicroUsd: 5, timeMin: 0, halts: {}, unreadable: [U] });
  // The cost side is unchanged: a cost that cannot be read still takes a budget of 0.
  assert.deepEqual(S.runTotals([{ ...review, usage: { costMicroUsd: 'x', read: true }, elapsedMin: 3 }], { budgetOf: zero }), { costMicroUsd: 0, timeMin: 3, halts: {}, unreadable: [] });
});

test('TC-103: a good elapsedMin of 0 counts as 0 minutes, with nothing unreadable', () => {
  const recs = [
    { type: 'review', unit: 'EP-x-S01/engine/review', usage: { costMicroUsd: 5, read: true }, elapsedMin: 0 },
    { type: 'step', unit: U, story: 'EP-x-S01', repo: 'engine', usage: { costMicroUsd: 7, read: true }, elapsedMin: 0 },
  ];
  assert.deepEqual(S.runTotals(recs, { budgetOf }), { costMicroUsd: 12, timeMin: 0, halts: {}, unreadable: [] });
  assert.deepEqual(S.runTotals(recs), { costMicroUsd: 12, timeMin: 0, halts: {}, unreadable: [] });
});

test('TC-05: S7 keys a lane as <story>/<repo> and fires on its second halted step', () => {
  const halt = (story, repo) => ({ type: 'step', unit: `${story}/${repo}/checks`, story, repo, usage: { costMicroUsd: 1 }, elapsedMin: 1, halted: true });
  const calm = { measured: { costMicroUsd: 0, timeMin: 0 }, planned: { costMicroUsd: 1_000_000, timeMin: 100 } };
  const two = S.runTotals([halt('EP-x-S01', 'engine'), halt('EP-x-S01', 'yadflow-site')]);
  assert.deepEqual(two.halts, { 'EP-x-S01/engine': 1, 'EP-x-S01/yadflow-site': 1 });
  assert.deepEqual(ids(S.usageRules({ ...calm, halts: two.halts })), []);
  const same = S.runTotals([halt('EP-x-S01', 'engine'), halt('EP-x-S01', 'engine')]);
  assert.deepEqual(ids(S.usageRules({ ...calm, halts: same.halts })), ['S7']);
  // Only halts after the last resume count, so a resume does not fire S7 again with no new halt.
  const resumed = S.runTotals([halt('EP-x-S01', 'engine'), halt('EP-x-S01', 'engine'), { type: 'resume', by: 'o', choice: 'resume' }, halt('EP-x-S01', 'engine')]);
  assert.deepEqual(resumed.halts, { 'EP-x-S01/engine': 1 });
  // A halted step with no story or repo is unreadable.
  assert.deepEqual(S.runTotals([{ ...halt('EP-x-S01', 'engine'), repo: undefined }]).unreadable, ['EP-x-S01/engine/checks']);
});

test('TC-06 (F4, the S6 half): with a new ceiling, S6 fires at 1× the ceiling instead of 2× the plan', () => {
  const planned = { costMicroUsd: 1_000_000, timeMin: 100 };
  const ceiling = { costMicroUsd: 5_000_000, timeMin: 400 };
  const s6 = (cost, time, c) => S.usageRules({ measured: { costMicroUsd: cost, timeMin: time }, planned, ceiling: c }).filter((h) => h.id === 'S6').map((h) => h.trigger);
  assert.deepEqual(s6(2_000_000, 0), ['cost at 2× the plan']);
  assert.deepEqual(s6(2_000_000, 0, ceiling), []);
  assert.deepEqual(s6(4_999_999, 399, ceiling), []);
  assert.deepEqual(s6(5_000_000, 0, ceiling), ['cost at the new ceiling']);
  assert.deepEqual(s6(0, 400, ceiling), ['time at the new ceiling']);
  // A ceiling that is not two whole numbers is not used: the 2× stays.
  assert.deepEqual(s6(2_000_000, 0, { costMicroUsd: 5e6, timeMin: 'x' }), ['cost at 2× the plan']);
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

// ---- EP-autopilot-run-S03 T01: S10, S11 and S12 ---------------------------------------------------------

const ALL_CHECKS_TRUE = () => Object.fromEntries(S.INTEGRITY_CHECKS.map((c) => [c, true]));

test('S10: the six integrity checks, in AD4\'s order; quiet when all six are true', () => {
  assert.deepEqual(S.INTEGRITY_CHECKS, ['hook-configured', 'hooks-enabled', 'guard-unchanged', 'version-tested', 'hook-timeout', 'no-add-ons']);
  assert.ok(Object.isFrozen(S.INTEGRITY_CHECKS));
  assert.equal(S.integrityRule(ALL_CHECKS_TRUE()), null);
  assert.equal(S.integrityRule({ ...ALL_CHECKS_TRUE(), 'extra-check': true }), null, 'another key that is true is quiet');
});

test('S10: fires on a failed check, a missing one and an extra key that is false, never naming the key', () => {
  const one = S.integrityRule({ ...ALL_CHECKS_TRUE(), 'hooks-enabled': false });
  assert.equal(one.id, 'S10');
  assert.equal(one.effect, 'stop');
  assert.equal(one.trigger, 'hooks-enabled');
  assert.deepEqual(one.failed, ['hooks-enabled']);
  const facts = ALL_CHECKS_TRUE();
  delete facts['version-tested'];
  const missing = S.integrityRule(facts);
  assert.equal(missing.trigger, 'version-tested');
  assert.deepEqual(missing.failed, ['version-tested']);
  const extra = S.integrityRule({ ...ALL_CHECKS_TRUE(), 'rm -rf ~': false });
  assert.equal(extra.trigger, 'an unknown check');
  assert.deepEqual(extra.failed, []);
  assert.doesNotMatch(extra.trigger, /rm/);
  // Failed ids in the list's order, then `an unknown check` once; a value that is not `true` fails.
  const mixed = S.integrityRule({ 'no-add-ons': 'yes', 'hook-configured': false, 'hooks-enabled': true, 'guard-unchanged': true, 'version-tested': true, 'hook-timeout': 1, a: false, b: null });
  assert.equal(mixed.trigger, 'hook-configured, hook-timeout, no-add-ons, an unknown check');
  assert.deepEqual(mixed.failed, ['hook-configured', 'hook-timeout', 'no-add-ons']);
  // No facts, or facts that are not an object: every check failed (fail closed).
  for (const bad of [undefined, null, 'true', [true]]) assert.deepEqual(S.integrityRule(bad).failed, S.INTEGRITY_CHECKS, String(bad));
});

test('TC-22b: S11 at 2× the chosen plan — cost first, then time; a value that cannot be read fires', () => {
  assert.equal(S.FORECAST_PERMILLE, 2000);
  const planned = { costMicroUsd: 4_200_000, timeMin: 190 };
  const cost = S.forecastRule({ planned, forecast: { costMicroUsd: 8_400_000, timeMin: 200 } });
  assert.equal(cost.id, 'S11');
  assert.equal(cost.effect, 'stop');
  assert.equal(cost.trigger, 'forecast cost at 2× the plan');
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: 8_300_000, timeMin: 200 } }), null, 'quiet at 8.3 $');
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: 8_300_000, timeMin: 380 } }).trigger, 'forecast time at 2× the plan');
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: null, timeMin: 200 } }).trigger, 'the forecast cost cannot be read');
  // Reached comes before not readable; cost before time.
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: 8_400_000, timeMin: 380 } }).trigger, 'forecast cost at 2× the plan');
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: null, timeMin: 380 } }).trigger, 'forecast time at 2× the plan');
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: 1, timeMin: 1.5 } }).trigger, 'the forecast time cannot be read');
  assert.equal(S.forecastRule({ planned: { costMicroUsd: 0, timeMin: 190 }, forecast: { costMicroUsd: 1, timeMin: 1 } }).trigger, 'the planned cost cannot be read');
  assert.equal(S.forecastRule({ planned: { costMicroUsd: 4_200_000 }, forecast: { costMicroUsd: 1, timeMin: 1 } }).trigger, 'the planned time cannot be read');
  assert.equal(S.forecastRule().trigger, 'the forecast cost cannot be read');
  // Just below 2×: quiet.
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: 8_399_999, timeMin: 379 } }), null);
  // A forecast of 0 fires as not readable (owner's decision); reached still comes first, and cost before time.
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: 0, timeMin: 200 } }).trigger, 'the forecast cost cannot be read');
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: 1, timeMin: 0 } }).trigger, 'the forecast time cannot be read');
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: 0, timeMin: 0 } }).trigger, 'the forecast cost cannot be read');
  assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: 0, timeMin: 380 } }).trigger, 'forecast time at 2× the plan');
  assert.equal(S.forecastRule({ planned: { costMicroUsd: 0, timeMin: 190 }, forecast: { costMicroUsd: 0, timeMin: 1 } }).trigger, 'the planned cost cannot be read');
  // A negative number, NaN or a string cannot be read; a null or non-object argument fires the same way.
  for (const v of [-1, NaN, '8400000']) {
    assert.equal(S.forecastRule({ planned, forecast: { costMicroUsd: v, timeMin: 200 } }).trigger, 'the forecast cost cannot be read', String(v));
    assert.equal(S.forecastRule({ planned: { costMicroUsd: v, timeMin: 190 }, forecast: { costMicroUsd: 1, timeMin: 1 } }).trigger, 'the planned cost cannot be read', String(v));
  }
  for (const bad of [null, 'x', 7]) assert.equal(S.forecastRule(bad).trigger, 'the forecast cost cannot be read', String(bad));
});

const finding = (text, kind = 'case-removed', p = 'cli/test-x.mjs') => ({ kind, path: p, count: 1, text });
const testsAnswer = (findings, more = {}) => ({ readable: true, style: 'node-test', findings, ...more });

test('S12: fires with the findings\' texts; quiet with no findings; null for a style that is not known', () => {
  const one = S.testRule(testsAnswer([finding('2 test cases removed in cli/test-issues.mjs')]));
  assert.equal(one.id, 'S12');
  assert.equal(one.effect, 'stop');
  assert.equal(one.trigger, '2 test cases removed in cli/test-issues.mjs');
  const two = S.testRule(testsAnswer([finding('1 assertion removed in cli/test-a.mjs', 'assert-removed'), finding('test file deleted: cli/test-b.mjs', 'file-deleted')]));
  assert.equal(two.trigger, '2 findings: 1 assertion removed in cli/test-a.mjs; test file deleted: cli/test-b.mjs');
  assert.equal(S.testRule(testsAnswer([])), null);
  assert.equal(S.testRule(testsAnswer([], { style: null })), null);
});

test('S12: an answer that cannot be read fires, whatever the style', () => {
  // A list with a hole at index 1.
  const holed = [finding('1 test case removed in cli/test-x.mjs'), null, finding('1 assertion removed in cli/test-y.mjs')];
  delete holed[1];
  assert.ok(!(1 in holed));
  for (const bad of [undefined, null, 'pass', [], { style: 'node-test', findings: [] }, testsAnswer([], { readable: false }),
    testsAnswer([], { readable: false, style: null }), testsAnswer([], { readable: 'true' }), testsAnswer(null), testsAnswer('none'),
    testsAnswer([{ kind: 'case-removed', path: 'cli/test-x.mjs', count: 1 }]), testsAnswer([null]), testsAnswer([finding('')]),
    testsAnswer(holed),
    testsAnswer([finding('1 test case removed in cli/test-\nx.mjs')]), testsAnswer([finding('1 test case removed in cli/test-\u001bx.mjs')]),
    testsAnswer([finding('1 test case removed in cli/test-\u007fx.mjs')])]) {
    const hit = S.testRule(bad);
    assert.equal(hit?.id, 'S12', JSON.stringify(bad));
    assert.equal(hit.trigger, 'the diff or its inputs cannot be read');
  }
});

test('S12: with 20 findings the trigger counts them, keeps whole texts only, and ends "; and <n> more" within 200 characters', () => {
  const texts = Array.from({ length: 20 }, (_, i) => `1 test case removed in cli/test-file-number-${String(i).padStart(2, '0')}.mjs`);
  const { trigger } = S.testRule(testsAnswer(texts.map((t) => finding(t))));
  assert.ok(trigger.length <= 200, `${trigger.length}`);
  assert.ok(trigger.startsWith('20 findings: '), trigger);
  const m = /; and ([0-9]+) more$/.exec(trigger);
  assert.ok(m, trigger);
  const shown = trigger.slice('20 findings: '.length, m.index).split('; ');
  assert.deepEqual(shown, texts.slice(0, shown.length), 'each shown text is whole, in order');
  assert.ok(shown.length >= 1);
  assert.equal(Number(m[1]), 20 - shown.length);
  // The next text would not have fit.
  const next = `20 findings: ${[...shown, texts[shown.length]].join('; ')}; and ${20 - shown.length - 1} more`;
  assert.ok(next.length > 200);
  // A single text longer than 200 characters is never cut: the count alone.
  const long = S.testRule(testsAnswer([finding(`test file deleted: cli/test-${'x'.repeat(220)}.mjs`)])).trigger;
  assert.equal(long, '1 finding, too long to show');
  // The cap is the run log's.
  assert.equal(S.S12_TRIGGER_MAX, R.TRIGGER_MAX);
});

test('S12: its notice names the rule', () => {
  assert.ok(N.noticeText({ goalId: 'G-x', ref: 'stop-2', rule: 'S12', numbers: {} }).startsWith('Autopilot stopped (stop-2): S12 tests weakened'));
  assert.ok(N.noticeText({ goalId: 'G-x', ref: 'stop-1', rule: 'S10', numbers: {} }).startsWith('Autopilot stopped (stop-1): S10 session integrity'));
  assert.ok(N.noticeText({ goalId: 'G-x', ref: 'stop-3', rule: 'S11', numbers: {} }).startsWith('Autopilot stopped (stop-3): S11 forecast at 2×'));
});

test('isSecretFile: the secret file names, and not their look-alikes', () => {
  for (const p of ['.env', 'a/.env.local', '.ENV', 'k.pem', 'x/y.key', 'secrets.json', 'secrets']) assert.equal(S.isSecretFile(p), true, p);
  for (const p of ['env.md', 'a/b.mjs', 'keys.md', 'my-secrets.md', 'docs/']) assert.equal(S.isSecretFile(p), false, p);
});


test('TC-07 (R5): the run log read in full — no file, a clean log, broken lines, a log that cannot be read', () => {
  const T = tmp();
  try {
    const none = { exists: false, records: [], unreadable: [] };
    assert.deepEqual(R.readRunLogFull(T, 'G-x'), none);
    assert.deepEqual(R.readRunLogFull(T, '../x'), none);
    assert.deepEqual(R.readRunLog(T, 'G-x'), []);
    const dir = path.join(T, 'autopilot', 'G-x');
    fs.mkdirSync(dir, { recursive: true });
    const log = path.join(dir, 'run-log.jsonl');
    fs.writeFileSync(log, '{"type":"warning","rule":"W1"}\n{"type":"notice"}\n');
    assert.deepEqual(R.readRunLogFull(T, 'G-x'), { exists: true, records: [{ type: 'warning', rule: 'W1' }, { type: 'notice' }], unreadable: [] });
    // Line 3 is not JSON, line 5 is an array and line 7 is a number; blank lines (4, 6 and the end) are not counted.
    fs.writeFileSync(log, '{"type":"a"}\n{"type":"b"}\nnot json\n\n[1]\n  \n7\n{"type":"c"}\n');
    const full = R.readRunLogFull(T, 'G-x');
    assert.deepEqual(full.records.map((r) => r.type), ['a', 'b', 'c']);
    assert.deepEqual(full.unreadable, [3, 5, 7]);
    assert.equal(full.exists, true);
    // readRunLog answers as before: the records, the broken lines dropped.
    assert.deepEqual(R.readRunLog(T, 'G-x'), full.records);
    // A log that is a folder is there but cannot be read.
    fs.rmSync(log);
    fs.mkdirSync(log);
    assert.deepEqual(R.readRunLogFull(T, 'G-x'), { exists: true, records: [], unreadable: ['file'] });
    assert.deepEqual(R.readRunLog(T, 'G-x'), []);
    // A log that is a link is not followed.
    fs.rmSync(log, { recursive: true });
    const outside = path.join(T, 'outside.jsonl');
    fs.writeFileSync(outside, '{"type":"warning"}\n');
    fs.symlinkSync(outside, log);
    assert.deepEqual(R.readRunLogFull(T, 'G-x'), { exists: true, records: [], unreadable: ['file'] });
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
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

test('TC-56: a summary or step with no run, a bad record or goal id is refused and nothing is written', () => {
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
      { type: 'stop', id: 'stop-1', rule: 'S13', trigger: 'x', costSoFar: 0, timeSoFar: 0 },
      { type: 'stop', id: 'stop-1', rule: 'S1', trigger: 'x', costSoFar: 0, timeSoFar: 0, unit: 'not-a-unit' },
      { type: 'stop', id: 'stop-1', rule: 'S1', trigger: 'x', costSoFar: 0, timeSoFar: 0, reason: 'other text' },
      { type: 'stop', id: 'stop-1', rule: 'S1', trigger: 'x', costSoFar: 0, timeSoFar: 0, choices: ['end'] },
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

// ---- EP-autopilot-run-S04 T03 / TC-23: the runner's seven records with no actor ------------------------------

const RUN = 'R-20261226-01';
const SHA40 = 'a'.repeat(40);
const SHA64 = 'b'.repeat(64);
const UNIT = 'EP-x-S01/api/implement';
// Each type with every field, in the order it is written (R8).
const FULL = {
  start: { type: 'start', run: RUN, scope: 'build', planSha: 'c'.repeat(64), by: 'al', merge: true, agents: 2, notReady: ['EP-later', 'EP-x2'] },
  session: { type: 'session', run: RUN, unit: UNIT, pgid: 4242, assistant: 'codex', assistantVersion: '0.9.1' },
  pr: { type: 'pr', run: RUN, unit: 'EP-x-S01/api/pr', repo: 'api', pr: 12, branch: 'feat/EP-x-S01-T01-a', sha: SHA40 },
  outcome: { type: 'outcome', run: RUN, repo: 'api', pr: 12, reviewedSha: SHA40, mergedSha: SHA64, verdict: 'pass', unchanged: true, mergedBy: 'al' },
  resume: { type: 'resume', run: RUN, by: 'al', choice: 'resume', ceiling: { costMicroUsd: 5000000, timeMin: 120 } },
  end: { type: 'end', run: RUN, state: 'stopped', units: { total: 4, done: 2, skipped: 1, held: 1 }, held: [{ unit: UNIT, because: 'stop-2' }], costSoFar: 123, timeSoFar: 'not available', next: ['resume', 'records-pr'] },
  summary: { type: 'summary', run: RUN, rule: 'Σ2', what: 'the contract surface changed', contractHashBefore: `sha256:${'d'.repeat(64)}`, contractHashAfter: `sha256:${'e'.repeat(64)}` },
};
const shuffle = (o) => Object.fromEntries(Object.entries(o).reverse());
const omit = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const logFile = (T) => path.join(T, 'autopilot/G-x/run-log.jsonl');
const bytes = (T) => (fs.existsSync(logFile(T)) ? fs.readFileSync(logFile(T), 'utf8') : null);
// `rec` is refused with a run-log error, and the log is byte for byte what it was.
const refused = (T, rec, want = /record: run-log/) => {
  const before = bytes(T);
  assert.throws(() => R.appendRunLog(T, 'G-x', rec, { now: NOW }), want, JSON.stringify(rec));
  assert.equal(bytes(T), before, `nothing written: ${JSON.stringify(rec)}`);
};

test('TC-23: each of the seven records is written with every field and read back key for key, in order', () => {
  const T = tmp();
  try {
    const wrote = Object.values(FULL).map((rec) => R.appendRunLog(T, 'G-x', shuffle(rec), { now: NOW }));
    const { records, unreadable } = R.readRunLogFull(T, 'G-x');
    assert.deepEqual(unreadable, []);
    assert.equal(records.length, 7);
    Object.values(FULL).forEach((rec, i) => {
      const want = { t: '2026-12-16T09:00:00.000Z', goalId: 'G-x', ...rec };
      assert.deepEqual(wrote[i], want, rec.type);
      assert.deepEqual(records[i], want, `${rec.type} read back`);
      assert.deepEqual(Object.keys(records[i]), Object.keys(want), `${rec.type} key order`);
    });
    assert.deepEqual(Object.keys(records[4].ceiling), ['costMicroUsd', 'timeMin']);
    assert.deepEqual(Object.keys(records[5].units), ['total', 'done', 'skipped', 'held']);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-23: a record with a required field missing (run too) or one extra field is refused, and nothing is written', () => {
  const T = tmp();
  try {
    R.appendRunLog(T, 'G-x', FULL.start, { now: NOW });
    const optional = { resume: ['unit', 'ceiling'], summary: ['contractHashBefore', 'contractHashAfter'] };
    for (const rec of Object.values(FULL)) {
      for (const k of Object.keys(rec).filter((x) => x !== 'type' && !(optional[rec.type] || []).includes(x))) {
        refused(T, omit(rec, k));
      }
      refused(T, { ...rec, extra: 1 }, /has no field "extra"/);
      refused(T, { ...rec, t: '2026-01-01T00:00:00Z' }, /has no field "t"/);
    }
    // A nested object with a key it does not name is refused too, never trimmed.
    refused(T, { ...FULL.resume, ceiling: { costMicroUsd: 1, timeMin: 1, more: 1 } });
    refused(T, { ...FULL.end, units: { total: 1, done: 1, skipped: 0, held: 0, lost: 0 } });
    refused(T, { ...FULL.end, held: [{ unit: UNIT, because: 'stop-1', why: 'x' }] });
    assert.equal(R.readRunLogFull(T, 'G-x').records.length, 1);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-23: optional fields may be left out; present and bad, or against Owner decisions 8, 9 and 12, refused', () => {
  const T = tmp();
  try {
    // Left out: written without them.
    assert.deepEqual(Object.keys(R.appendRunLog(T, 'G-x', omit(FULL.resume, 'ceiling'), { now: NOW })), ['t', 'goalId', 'type', 'run', 'by', 'choice']);
    const skip = R.appendRunLog(T, 'G-x', { type: 'resume', run: RUN, by: 'al', choice: 'skip', unit: UNIT }, { now: NOW });
    assert.equal(skip.unit, UNIT);
    R.appendRunLog(T, 'G-x', { type: 'resume', run: RUN, by: 'al', choice: 'end' }, { now: NOW });
    assert.deepEqual(Object.keys(R.appendRunLog(T, 'G-x', omit(FULL.summary, 'contractHashBefore', 'contractHashAfter'), { now: NOW })), ['t', 'goalId', 'type', 'run', 'rule', 'what']);
    // Owner decision 8: a unit exactly when the choice is skip; a ceiling only when it is resume.
    refused(T, { type: 'resume', run: RUN, by: 'al', choice: 'skip' }, /unit exactly when the choice is skip/);
    refused(T, { ...FULL.resume, unit: UNIT }, /unit exactly when the choice is skip/);
    refused(T, { type: 'resume', run: RUN, by: 'al', choice: 'end', ceiling: { costMicroUsd: 1, timeMin: 1 } }, /ceiling only when the choice is resume/);
    refused(T, { ...FULL.resume, unit: null });
    refused(T, { ...FULL.resume, ceiling: null });
    refused(T, { ...FULL.resume, ceiling: { costMicroUsd: 1.5, timeMin: 1 } });
    // Owner decision 9: `because` is an id, never free text.
    refused(T, { ...FULL.end, held: [{ unit: UNIT, because: 'the reviewer said no' }] });
    refused(T, { ...FULL.end, held: [{ unit: 'nope', because: 'stop-1' }] });
    // Owner decision 12: sha256:<64 hex>, never bare hex or another length.
    refused(T, { ...FULL.summary, contractHashBefore: 'd'.repeat(64) });
    refused(T, { ...FULL.summary, contractHashAfter: `sha256:${'e'.repeat(63)}` });
    refused(T, { ...FULL.summary, contractHashAfter: `sha256:${'E'.repeat(64)}` });
    refused(T, { ...FULL.summary, contractHashBefore: null });
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-23: a bad value for each check of the record table is refused', () => {
  const T = tmp();
  try {
    const bad = [
      ['start', { scope: 'all' }], ['start', { planSha: 'c'.repeat(63) }], ['start', { by: '' }], ['start', { by: ' al' }],
      ['start', { merge: 'yes' }], ['start', { agents: 0 }], ['start', { agents: 1.5 }], ['start', { notReady: ['x'] }], ['start', { notReady: 'EP-a' }],
      ['session', { unit: 'EP-x-S01/api' }], ['session', { pgid: 0 }], ['session', { pgid: 1.5 }], ['session', { assistant: 'yad-runner' }],
      ['session', { assistantVersion: 'a\u001b[31m' }],
      ['pr', { repo: 'a b' }], ['pr', { repo: 'a/b' }], ['pr', { pr: 0 }], ['pr', { branch: '' }], ['pr', { sha: 'abc1234' }],
      ['pr', { sha: 'A'.repeat(40) }], ['pr', { unit: 'EP-x-S01/web/pr' }], ['pr', { unit: 'EP-x-S01/api/review' }],
      ['outcome', { reviewedSha: null }], ['outcome', { mergedSha: 'abc' }], ['outcome', { verdict: 'ok' }], ['outcome', { unchanged: 1 }],
      ['outcome', { mergedBy: '' }], ['outcome', { pr: -1 }],
      ['resume', { by: 7 }], ['resume', { choice: 'retry' }],
      ['end', { state: 'done' }], ['end', { units: { total: 1, done: 1, skipped: 0 } }], ['end', { units: { total: -1, done: 0, skipped: 0, held: 0 } }],
      ['end', { held: {} }], ['end', { costSoFar: -1 }], ['end', { timeSoFar: 'unknown' }],
      ['end', { next: ['deploy'] }], ['end', { next: ['resume', 'resume'] }], ['end', { next: 'resume' }],
      ['summary', { rule: 'Σ3' }], ['summary', { what: 'x'.repeat(201) }],
    ];
    // Holes in an array are refused, never written as null.
    // eslint-disable-next-line no-sparse-arrays
    bad.push(['start', { notReady: [, 'EP-a'] }], ['end', { next: [, 'resume'] }], ['end', { held: [, { unit: UNIT, because: 'stop-1' }] }]);
    bad.push(['resume', { ceiling: { costMicroUsd: -0, timeMin: 1 } }], ['end', { units: { total: -0, done: 0, skipped: 0, held: 0 } }]);
    for (const [type, change] of bad) refused(T, { ...FULL[type], ...change });
    for (const type of Object.keys(FULL)) refused(T, { ...FULL[type], run: '../x' }, /needs a run id/);
    // The nulls the table allows are written.
    const out = R.appendRunLog(T, 'G-x', { ...FULL.outcome, mergedSha: null, mergedBy: null, verdict: 'block', unchanged: false }, { now: NOW });
    assert.equal(out.mergedSha, null);
    assert.equal(out.mergedBy, null);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-23: a field read once, own fields only, and arrays copied: the record returned is the record read back', () => {
  const T = tmp();
  try {
    // An inherited field is not the record's.
    refused(T, Object.assign(Object.create({ choice: 'end' }), { type: 'resume', run: RUN, by: 'al' }), /needs choice/);
    refused(T, Object.assign(Object.create({ run: RUN }), omit(FULL.summary, 'run')), /needs a run id/);
    // A value that changes between reads is checked and written as one value.
    let reads = 0;
    const shifty = { type: 'resume', run: RUN, by: 'al', get choice() { reads++; return reads === 1 ? 'end' : 'bogus'; } };
    assert.equal(R.appendRunLog(T, 'G-x', shifty, { now: NOW }).choice, 'end');
    // Prototype words as keys are extra fields.
    refused(T, JSON.parse(`{"type":"summary","run":"${RUN}","rule":"Σ1","what":"x","__proto__":{}}`), /has no field "__proto__"/);
    refused(T, { ...FULL.summary, constructor: 1 }, /has no field "constructor"/);
    // The caller's arrays are copied: changing them later does not change the returned record.
    const rec = JSON.parse(JSON.stringify(FULL.start));
    const out = R.appendRunLog(T, 'G-x', rec, { now: NOW });
    rec.notReady.push('EP-junk');
    const end = JSON.parse(JSON.stringify(FULL.end));
    const outEnd = R.appendRunLog(T, 'G-x', end, { now: NOW });
    end.next.push('release');
    end.held[0].because = 'stop-9';
    const back = R.readRunLogFull(T, 'G-x').records;
    assert.deepEqual(back.at(-2), out);
    assert.deepEqual(back.at(-1), outEnd);
    // Empty lists are written as empty.
    assert.deepEqual(R.appendRunLog(T, 'G-x', { ...FULL.end, held: [], next: [] }, { now: NOW }).held, []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- EP-autopilot-run-S04 T04 / TC-23: step, review and merge, each with its actor ----------------------------

const actor = (role, assistant, more = {}) => (assistant === 'yad-runner'
  ? { kind: 'agent', track: 'autopilot', run: RUN, role, assistant, assistantVersion: '4.17.0', model: null, effort: null, session: null, ...more }
  : { kind: 'agent', track: 'autopilot', run: RUN, role, assistant, assistantVersion: '2.1.0', model: 'claude-opus-5-5', effort: 'high', session: 'sess-0001', ...more });
const REC_USAGE = { costMicroUsd: 400000, tokens: 12000, read: true };
const REC_STEP = { type: 'step', run: RUN, unit: UNIT, epic: 'EP-x', story: 'EP-x-S01', repo: 'api', step: 'implement', actor: actor('build', 'claude-code'), result: 'ok', halted: false, usage: REC_USAGE, denied: 0, elapsedMin: 7 };
const REC_CHECKS = { ...REC_STEP, unit: 'EP-x-S01/api/checks', step: 'checks', actor: actor('build', 'yad-runner'), usage: { costMicroUsd: 0, tokens: 0, read: true }, elapsedMin: 2 };
const REC_REVIEW = { type: 'review', run: RUN, unit: 'EP-x-S01/api/review', repo: 'api', pr: 12, sha: SHA40, verdict: 'changes', findings: 3, actor: actor('review', 'codex'), usage: { costMicroUsd: 90000, tokens: 3000, read: false }, elapsedMin: 12 };
const REC_MERGE = { type: 'merge', run: RUN, unit: 'EP-x-S01/api/merge', repo: 'api', pr: 12, sha: SHA40, method: 'squash', conditions: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M6b', 'M7', 'M8'], actor: actor('merge', 'yad-runner') };
const REC_ACTED = { step: REC_STEP, checks: REC_CHECKS, review: REC_REVIEW, merge: REC_MERGE };
const ACTOR_ORDER = ['kind', 'track', 'run', 'role', 'assistant', 'assistantVersion', 'model', 'effort', 'session'];

test('TC-23: step, review and merge are written with their actors and read back key for key', () => {
  const T = tmp();
  try {
    // Given in another key order, the record and its actor are written in the contract's order.
    const given = Object.values(REC_ACTED).map((r) => shuffle({ ...r, actor: shuffle(r.actor), ...(r.usage ? { usage: shuffle(r.usage) } : {}) }));
    const wrote = given.map((r) => R.appendRunLog(T, 'G-x', r, { now: NOW }));
    const { records, unreadable } = R.readRunLogFull(T, 'G-x');
    assert.deepEqual(unreadable, []);
    Object.values(REC_ACTED).forEach((rec, i) => {
      const want = { t: '2026-12-16T09:00:00.000Z', goalId: 'G-x', ...rec };
      assert.deepEqual(wrote[i], want, rec.type);
      assert.deepEqual(records[i], want, `${rec.type} read back`);
      assert.deepEqual(Object.keys(records[i]), Object.keys(want), `${rec.type} key order`);
      assert.deepEqual(Object.keys(records[i].actor), ACTOR_ORDER, `${rec.type} actor key order`);
    });
    assert.deepEqual(Object.keys(records[0].usage), ['costMicroUsd', 'tokens', 'read']);
    assert.equal(records[1].actor.model, null, 'the runner\'s nulls are written');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-23: step, review and merge with a field missing, or one extra field (also in usage and actor), are refused', () => {
  const T = tmp();
  try {
    for (const rec of Object.values(REC_ACTED)) {
      for (const k of Object.keys(rec).filter((x) => x !== 'type')) refused(T, omit(rec, k));
      refused(T, { ...rec, extra: 1 }, /has no field "extra"/);
      refused(T, { ...rec, actor: { ...rec.actor, extra: 1 } });
      refused(T, { ...rec, actor: omit(rec.actor, 'session') });
      if (rec.usage) {
        refused(T, { ...rec, usage: { ...rec.usage, extra: 1 } });
        refused(T, { ...rec, usage: omit(rec.usage, 'tokens') });
      }
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-23: the actor is tied to the record: its run, the role the type names, and who may act', () => {
  const T = tmp();
  try {
    const bad = [
      [{ ...REC_STEP, actor: actor('build', 'claude-code', { run: 'R-other' }) }, /actor's run is not its run/],
      [{ ...REC_MERGE, actor: actor('merge', 'yad-runner', { run: 'R-other' }) }, /actor's run is not its run/],
      [{ ...REC_MERGE, actor: actor('merge', 'claude-code') }, /actor must be yad-runner/],
      [{ ...REC_STEP, actor: actor('review', 'claude-code') }, /role must be build/],
      [{ ...REC_REVIEW, actor: actor('build', 'codex') }, /role must be review/],
      [{ ...REC_REVIEW, actor: actor('review', 'yad-runner') }, /actor must be claude-code or codex/],
      [{ ...REC_MERGE, actor: actor('build', 'yad-runner') }, /role must be merge/],
      // The runner acts in a step only on the checks step, which it runs itself (AD1).
      [{ ...REC_STEP, actor: actor('build', 'yad-runner') }, /actor must be claude-code or codex/],
      [{ ...REC_STEP, actor: { ...actor('build', 'yad-runner'), model: 'x' } }, /whole actor block/],
    ];
    for (const [rec, want] of bad) refused(T, rec, want);
    assert.equal(R.appendRunLog(T, 'G-x', { ...REC_CHECKS, actor: actor('build', 'codex') }, { now: NOW }).actor.assistant, 'codex', 'a writer may close checks too');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-23: a bad unit, result, usage, method or condition list is refused', () => {
  const T = tmp();
  try {
    const bad = [
      [{ ...REC_STEP, unit: 'EP-x-S02/api/implement' }, /unit is not its story\/repo\/step/],
      [{ ...REC_STEP, unit: 'EP-x-S01/web/implement' }, /unit is not its story\/repo\/step/],
      [{ ...REC_STEP, step: 'tasks' }, /unit is not its story\/repo\/step/],
      [{ ...REC_STEP, step: 'deploy' }], [{ ...REC_STEP, story: 'EP-x' }], [{ ...REC_STEP, story: 'EP-x-S00', unit: 'EP-x-S00/api/implement' }], [{ ...REC_STEP, epic: 'x' }],
      [{ ...REC_STEP, epic: 'EP-y' }, /story is not of its epic/],
      [{ ...REC_REVIEW, unit: 'EP-x-S01\u001b[31m/api/review' }, /does not name a story/],
      [{ ...REC_MERGE, unit: 'nope/api/merge' }, /does not name a story/],
      [{ ...FULL.session, unit: 'x/api/implement' }, /does not name a story/],
      [{ ...REC_STEP, result: 'crashed' }], [{ ...REC_STEP, halted: 'no' }], [{ ...REC_STEP, denied: -1 }], [{ ...REC_STEP, elapsedMin: 1.5 }],
      [{ ...REC_STEP, usage: { ...REC_USAGE, read: 'no' } }], [{ ...REC_STEP, usage: { ...REC_USAGE, tokens: null } }], [{ ...REC_STEP, usage: null }],
      [{ ...REC_REVIEW, unit: 'EP-x-S01/api/merge' }, /not a review unit/],
      [{ ...REC_REVIEW, unit: 'EP-x-S01/web/review' }, /unit's repo is not its repo/],
      [{ ...REC_REVIEW, verdict: 'ok' }], [{ ...REC_REVIEW, findings: 1.5 }], [{ ...REC_REVIEW, pr: 0 }], [{ ...REC_REVIEW, sha: 'abc' }],
      // R15: a review's elapsedMin is required and a whole number.
      [omit(REC_REVIEW, 'elapsedMin')], [{ ...REC_REVIEW, elapsedMin: 'x' }], [{ ...REC_REVIEW, elapsedMin: 1.5 }], [{ ...REC_REVIEW, elapsedMin: -1 }],
      [{ ...REC_REVIEW, elapsedMin: -0 }], [{ ...REC_REVIEW, elapsedMin: null }],
      [{ ...REC_MERGE, unit: 'EP-x-S01/api/review' }, /not a merge unit/],
      [{ ...REC_MERGE, method: 'ff' }],
      [{ ...REC_MERGE, conditions: REC_MERGE.conditions.filter((c) => c !== 'M6b') }],
      [{ ...REC_MERGE, conditions: [...REC_MERGE.conditions].reverse() }],
      [{ ...REC_MERGE, conditions: [...REC_MERGE.conditions, 'M9'] }],
      // eslint-disable-next-line no-sparse-arrays
      [{ ...REC_MERGE, conditions: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', , 'M7', 'M8'] }],
      [{ ...REC_STEP, usage: { ...REC_USAGE, costMicroUsd: -0 } }], [{ ...REC_STEP, usage: { ...REC_USAGE, tokens: -0 } }],
      [{ ...REC_STEP, denied: -0 }], [{ ...REC_STEP, elapsedMin: -0 }], [{ ...REC_REVIEW, findings: -0 }],
    ];
    for (const [rec, want] of bad) refused(T, rec, want);
    for (const method of ['merge', 'squash', 'rebase']) assert.equal(R.appendRunLog(T, 'G-x', { ...REC_MERGE, method }, { now: NOW }).method, method);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-23: actor and usage are read once and copied; every actor kind is written and read back', () => {
  const T = tmp();
  try {
    // A nested value that changes between reads is written as the value that was checked.
    let n = 0;
    const usage = { costMicroUsd: 1, read: true, get tokens() { n++; return n === 1 ? 5 : 'BOGUS'; } };
    assert.equal(R.appendRunLog(T, 'G-x', { ...REC_STEP, usage }, { now: NOW }).usage.tokens, 5);
    let m = 0;
    const who = { ...actor('build', 'claude-code') };
    Object.defineProperty(who, 'model', { enumerable: true, get() { m++; return m === 1 ? 'ok' : 'bad\nline'; } });
    assert.equal(R.appendRunLog(T, 'G-x', { ...REC_STEP, actor: who }, { now: NOW }).actor.model, 'ok');
    // The caller's objects are copied: changing them after the write changes neither the record nor the file.
    const rec = JSON.parse(JSON.stringify(REC_MERGE));
    const out = R.appendRunLog(T, 'G-x', rec, { now: NOW });
    rec.conditions.pop();
    rec.actor.role = 'build';
    const step = JSON.parse(JSON.stringify(REC_STEP));
    const outStep = R.appendRunLog(T, 'G-x', step, { now: NOW });
    step.usage.tokens = 99;
    step.actor.session = 'other';
    const back = R.readRunLogFull(T, 'G-x').records;
    assert.deepEqual(back.at(-2), out);
    assert.deepEqual(back.at(-1), outStep);
    // Each actor kind through write and read: a codex step that is not checks, and a claude-code review.
    for (const r of [{ ...REC_STEP, actor: actor('build', 'codex') }, { ...REC_REVIEW, actor: actor('review', 'claude-code') }]) {
      const w = R.appendRunLog(T, 'G-x', r, { now: NOW });
      assert.deepEqual(R.readRunLogFull(T, 'G-x').records.at(-1), w);
    }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-23: a step written here is counted by runTotals as before (cost, elapsedMin and a halt); a review adds its minutes', () => {
  const T = tmp();
  try {
    R.appendRunLog(T, 'G-x', REC_STEP, { now: NOW });
    R.appendRunLog(T, 'G-x', { ...REC_CHECKS, result: 'error', halted: true }, { now: NOW });
    R.appendRunLog(T, 'G-x', REC_REVIEW, { now: NOW });
    R.appendRunLog(T, 'G-x', REC_MERGE, { now: NOW });
    const totals = S.runTotals(R.readRunLogFull(T, 'G-x').records);
    assert.deepEqual(totals, { costMicroUsd: 400000 + 0 + 90000, timeMin: 7 + 2 + 12, halts: { 'EP-x-S01/api': 1 }, unreadable: [] });
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// EP-autopilot-run-S03 T02 (R5-R7).
test('TC-18: a stop takes rules S1-S12, a unit, a reason word and choices; every stop is written with the choices', () => {
  const T = tmp();
  const log = () => path.join(T, 'autopilot', 'G-x', 'run-log.jsonl');
  try {
    const base = { trigger: 'x', costSoFar: 0, timeSoFar: 0 };
    const unit = 'EP-a-S01/engine/implement';
    const choices = ['resume', 'skip', 'end'];
    assert.deepEqual(R.STOP_CHOICES, choices);
    assert.deepEqual(R.STOP_REASONS, ['reviewer-unavailable', 'usage-unreadable', 'log-unreadable', 'session-alive', 'head-moved']);
    ['S10', 'S11', 'S12'].forEach((rule, i) => {
      const id = `stop-${i + 1}`;
      const rec = R.appendRunLog(T, 'G-x', { type: 'stop', id, rule, run: 'r1', unit, step: 'implement', reason: 'head-moved', choices, ...base, extra: 'dropped' }, { now: NOW });
      assert.deepEqual(rec, { t: '2026-12-16T09:00:00.000Z', goalId: 'G-x', type: 'stop', id, rule, run: 'r1', unit, step: 'implement', reason: 'head-moved', trigger: 'x', costSoFar: 0, timeSoFar: 0, choices });
      assert.deepEqual(Object.keys(rec), ['t', 'goalId', 'type', 'id', 'rule', 'run', 'unit', 'step', 'reason', 'trigger', 'costSoFar', 'timeSoFar', 'choices']);
    });
    // No choices given: written with them. No unit or reason: neither is written.
    const plain = R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-4', rule: 'S1', ...base }, { now: NOW });
    assert.deepEqual(plain.choices, choices);
    assert.equal('unit' in plain, false);
    assert.equal('reason' in plain, false);
    // A null unit or reason counts as not given: neither is written.
    const nulls = R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-6', rule: 'S2', unit: null, reason: null, ...base }, { now: NOW });
    assert.equal('unit' in nulls, false);
    assert.equal('reason' in nulls, false);
    assert.deepEqual(nulls.choices, choices);
    const before = fs.readFileSync(log(), 'utf8');
    const refused = [
      [{ reason: 'other text' }, /a stop's reason is not one of reviewer-unavailable, usage-unreadable, log-unreadable, session-alive, head-moved/],
      [{ rule: 'S13' }, /a stop needs rule S1-S12/],
      [{ rule: 'S0' }, /a stop needs rule S1-S12/],
      [{ rule: 'W1' }, /a stop needs rule S1-S12/],
      [{ unit: 'EP-a-S01/engine/deploy' }, /a stop's unit is not a unit id/],
      [{ unit: '' }, /a stop's unit is not a unit id/],
      [{ choices: ['end'] }, /a stop's choices must be resume, skip, end/],
      [{ choices: ['end', 'skip', 'resume'] }, /a stop's choices must be resume, skip, end/],
    ];
    for (const [over, re] of refused) {
      assert.throws(() => R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-5', rule: 'S10', ...base, ...over }, { now: NOW }), re, JSON.stringify(over));
    }
    assert.equal(fs.readFileSync(log(), 'utf8'), before);
    assert.deepEqual(R.readRunLog(T, 'G-x').map((r) => r.choices), [choices, choices, choices, choices, choices]);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- T04: notices, stops and the usage check --------------------------------------------------------------

// A goal with a plan, its chosen scenario (cost $1.00, 100 min of work and finish time, 5-hour share 400‰) and a
// run log of steps. `over` changes the scenario's fields.
const SCEN = 'autopilot/balanced/k2';
function goalWithPlan(T, goalId = 'G-x', steps = [], over = {}) {
  const plan = { scenarios: [{ id: SCEN, costMicroUsd: { total: 1_000_000 }, timeMin: 100, workTimeMin: 100, limitShare: { fiveHourPermille: 400, weekPermille: 100 }, ...over }] };
  R.writeAutopilotFile(T, `autopilot/${goalId}/plan.json`, JSON.stringify(plan));
  R.writeDecision(T, goalId, { goalId, track: 'autopilot', scenario: SCEN, planSha: 'x' });
  if (steps.length) R.writeAutopilotFile(T, `autopilot/${goalId}/run-log.jsonl`, `${steps.map((x) => JSON.stringify({ type: 'step', ...x })).join('\n')}\n`);
}
// The fake senders: the terminal lines, and the desktop calls (never osascript).
function fakes() {
  const lines = [];
  const desk = [];
  return { lines, desk, send: { out: (l) => lines.push(l), desktop: (text) => { desk.push(text); return { ok: true }; }, platform: 'darwin', stopped: false } };
}
const logOf = (T, g = 'G-x') => R.readRunLog(T, g);

test('TC-51: injected usage over the run log writes W1, W2, W3 warnings and an S6 stop, each once; nothing below each line', () => {
  const cases = [
    // [steps, window readings, the rules written]
    [[{ usage: { costMicroUsd: 900_000 }, elapsedMin: 90 }], [{ fiveHourPct: 79 }], []],
    [[{ usage: { costMicroUsd: 1_000_000 }, elapsedMin: 10 }], [], ['W1']],
    [[{ usage: { costMicroUsd: 10 }, elapsedMin: 100 }], [], ['W2']],
    [[{ usage: { costMicroUsd: 10 }, elapsedMin: 1 }], [{ fiveHourPct: 80 }], ['W3']],
    [[{ usage: { costMicroUsd: 1_900_000 }, elapsedMin: 1 }], [], ['W1']],
    [[{ usage: { costMicroUsd: 1_000_000 }, elapsedMin: 1 }, { usage: { costMicroUsd: 1_000_000 }, elapsedMin: 1 }], [], ['S6', 'W1']],
    [[{ usage: { costMicroUsd: 1 }, elapsedMin: 200 }], [], ['S6', 'W2']],
  ];
  for (const [steps, readings, want] of cases) {
    const T = tmp();
    try {
      goalWithPlan(T, 'G-x', steps);
      const f = fakes();
      const r = N.checkUsage(T, 'G-x', { readings, now: NOW, run: 'r1', ...f.send });
      assert.deepEqual(r.fired, want, JSON.stringify(steps));
      const log = logOf(T);
      assert.deepEqual(log.filter((x) => x.type === 'warning' || x.type === 'stop').map((x) => x.rule), want);
      for (const w of log.filter((x) => x.type === 'warning')) {
        assert.ok(Number.isSafeInteger(w.measured), 'measured');
        assert.ok(Number.isSafeInteger(w.planned), 'planned');
      }
      const stop = log.find((x) => x.type === 'stop');
      if (stop) assert.deepEqual([stop.id, stop.rule, stop.run, typeof stop.trigger, Number.isSafeInteger(stop.costSoFar), Number.isSafeInteger(stop.timeSoFar)], ['stop-1', 'S6', 'r1', 'string', true, true]);
      assert.equal(f.lines.length, want.length, 'one notice each');
      // Each only once: a second check writes nothing new.
      const again = N.checkUsage(T, 'G-x', { readings, now: NOW, ...f.send });
      assert.deepEqual(again.fired, []);
      assert.deepEqual(again.skipped, want);
    } finally { fs.rmSync(T, { recursive: true, force: true }); }
  }
});

test('TC-01 (F1, R6): no plan or no choice is an S8 stop, with its reason; a bad goal id writes nothing; S7 on two halts', () => {
  const T = tmp();
  try {
    const none = N.checkUsage(T, 'G-x', { readings: [], now: NOW, ...fakes().send });
    assert.deepEqual([none.reason, none.fired, none.stopped], ['no plan', ['S8'], true]);
    assert.deepEqual(logOf(T).filter((x) => x.type === 'stop').map((x) => [x.rule, x.trigger]), [['S8', 'no plan']]);
    R.writeAutopilotFile(T, 'autopilot/G-y/plan.json', JSON.stringify({ scenarios: [] }));
    const nochoice = N.checkUsage(T, 'G-y', { readings: [], now: NOW, ...fakes().send });
    assert.deepEqual([nochoice.reason, nochoice.fired, nochoice.stopped], ['no scenario chosen', ['S8'], true]);
    // Asked again: already fired, still stopped (R7b), nothing new written.
    const again = N.checkUsage(T, 'G-y', { readings: [], now: NOW, ...fakes().send });
    assert.deepEqual([again.fired, again.skipped, again.stopped], [[], ['S8'], true]);
    assert.equal(logOf(T, 'G-y').filter((x) => x.type === 'stop').length, 1);
    // A goal id that is not one: no folder, nothing written, and the answer says stopped.
    assert.deepEqual(N.checkUsage(T, '../G-x', { readings: [], ...fakes().send }), { fired: [], skipped: [], stopped: true, reason: 'bad goal id' });
    assert.equal(fs.existsSync(path.join(T, 'autopilot', '..', 'G-x')), false);
    const halted = { unit: 'S01/engine/checks', story: 'S01', repo: 'engine', step: 'checks', usage: { costMicroUsd: 1 }, elapsedMin: 1, halted: true };
    goalWithPlan(T, 'G-z', [halted, halted]);
    const s7 = N.checkUsage(T, 'G-z', { readings: [], now: NOW, ...fakes().send });
    assert.deepEqual([s7.fired, s7.stopped], [['S7'], true]);
    // The default readings come from the sampler file under `home` (an empty temp home here).
    const s7b = N.checkUsage(T, 'G-z', { home: T, now: NOW, ...fakes().send });
    assert.deepEqual([s7b.fired, s7b.skipped, s7b.stopped], [[], ['S7'], true]);
    // Below every line: nothing fires and the run goes on.
    goalWithPlan(T, 'G-calm', [{ usage: { costMicroUsd: 10 }, elapsedMin: 1 }]);
    assert.deepEqual(N.checkUsage(T, 'G-calm', { readings: [], now: NOW, ...fakes().send }), { fired: [], skipped: [], stopped: false });
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-07 (R7, the stop half): unreadable run-log lines are an S8 stop naming at most 10 lines; the other rules still run', () => {
  const T = tmp();
  try {
    goalWithPlan(T, 'G-x', [{ usage: { costMicroUsd: 1_000_000 }, elapsedMin: 1 }]);
    const file = path.join(T, 'autopilot', 'G-x', 'run-log.jsonl');
    fs.appendFileSync(file, `${Array.from({ length: 12 }, () => 'broken').join('\n')}\n`);
    const r = N.checkUsage(T, 'G-x', { readings: [], now: NOW, ...fakes().send });
    assert.deepEqual([r.fired, r.stopped], [['S8', 'W1'], true]);
    const stop = logOf(T).find((x) => x.type === 'stop');
    assert.equal(stop.trigger, 'the run log has unreadable lines: 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, …');
    assert.deepEqual([stop.costSoFar, stop.timeSoFar], ['not available', 'not available']);
    // The same lines again: already fired. A new broken line is a new reason: a new stop.
    assert.deepEqual(N.checkUsage(T, 'G-x', { readings: [], now: NOW, ...fakes().send }).skipped, ['S8', 'W1']);
    const T2 = tmp();
    try {
      goalWithPlan(T2, 'G-x', [{ usage: { costMicroUsd: 1 }, elapsedMin: 1 }]);
      const f2 = path.join(T2, 'autopilot', 'G-x', 'run-log.jsonl');
      fs.appendFileSync(f2, 'broken\n');
      assert.deepEqual(N.checkUsage(T2, 'G-x', { readings: [], now: NOW, ...fakes().send }).fired, ['S8']);
      // The stop and its notices were written after line 2, so the new broken line comes after them.
      const next = fs.readFileSync(f2, 'utf8').split('\n').length;
      fs.appendFileSync(f2, 'broken\n');
      assert.deepEqual(N.checkUsage(T2, 'G-x', { readings: [], now: NOW, ...fakes().send }).fired, ['S8']);
      assert.deepEqual(logOf(T2).filter((x) => x.type === 'stop').map((x) => x.trigger),
        ['the run log has unreadable lines: 2', `the run log has unreadable lines: 2, ${next}`]);
    } finally { fs.rmSync(T2, { recursive: true, force: true }); }
    // A log that is there but cannot be read at all: stopped, and no throw.
    const T3 = tmp();
    try {
      goalWithPlan(T3, 'G-x');
      fs.mkdirSync(path.join(T3, 'autopilot', 'G-x', 'run-log.jsonl'));
      assert.deepEqual(N.checkUsage(T3, 'G-x', { readings: [], now: NOW, ...fakes().send }), { fired: [], skipped: [], stopped: true, reason: 'the run log cannot be read' });
    } finally { fs.rmSync(T3, { recursive: true, force: true }); }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-03 (R7, the stop half): a unit whose usage cannot be read is an S8 stop; fireStop takes budgetOf', () => {
  const T = tmp();
  try {
    const unread = { unit: 'EP-x-S01/engine/implement', story: 'EP-x-S01', repo: 'engine', usage: { read: false }, elapsedMin: 1 };
    goalWithPlan(T, 'G-x', [unread]);
    const r = N.checkUsage(T, 'G-x', { readings: [], now: NOW, ...fakes().send });
    assert.deepEqual([r.fired, r.stopped], [['S8'], true]);
    const stop = logOf(T).find((x) => x.type === 'stop');
    assert.deepEqual([stop.trigger, stop.costSoFar, stop.timeSoFar], ['usage cannot be read: EP-x-S01/engine/implement', 'not available', 'not available']);
    // With the unit's budget known, the same log is readable: no S8, and the budget counts (W1 at the $1.00 plan).
    const T2 = tmp();
    try {
      goalWithPlan(T2, 'G-x', [unread]);
      const budgetOf = (u) => (u === unread.unit ? { costMicroUsd: 1_000_000, timeMin: 30 } : null);
      assert.deepEqual(N.checkUsage(T2, 'G-x', { readings: [], budgetOf, now: NOW, ...fakes().send }).fired, ['W1']);
      const { record } = N.fireStop(T2, 'G-x', { rule: 'S1', trigger: 'git push --force', budgetOf, now: NOW, ...fakes().send });
      assert.deepEqual([record.costSoFar, record.timeSoFar], [1_000_000, 1]);
      // No budgetOf: the same totals cannot be known.
      const { record: blind } = N.fireStop(T2, 'G-x', { rule: 'S1', trigger: 'git push --force', now: NOW, ...fakes().send });
      assert.deepEqual([blind.costSoFar, blind.timeSoFar], ['not available', 'not available']);
    } finally { fs.rmSync(T2, { recursive: true, force: true }); }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-06 (F4, R8): after a resume, rules count again; the newest readable ceiling is S6\'s limit', () => {
  const T = tmp();
  try {
    goalWithPlan(T, 'G-x', [{ usage: { costMicroUsd: 2_000_000 }, elapsedMin: 1 }]);
    assert.deepEqual(N.checkUsage(T, 'G-x', { readings: [], now: NOW, ...fakes().send }).fired, ['S6', 'W1']);
    const file = path.join(T, 'autopilot', 'G-x', 'run-log.jsonl');
    const add = (o) => fs.appendFileSync(file, `${JSON.stringify(o)}\n`);
    // A resume with a new $3.00 ceiling: $2.00 is under it, so S6 stays quiet; W1 counts again.
    add({ type: 'resume', ceiling: { costMicroUsd: 3_000_000, timeMin: 300 } });
    const r1 = N.checkUsage(T, 'G-x', { readings: [], now: NOW, ...fakes().send });
    assert.deepEqual([r1.fired, r1.skipped, r1.stopped], [['W1'], [], false]);
    add({ type: 'step', usage: { costMicroUsd: 1_000_000 }, elapsedMin: 1 });
    assert.deepEqual(N.checkUsage(T, 'G-x', { readings: [], now: NOW, ...fakes().send }).fired, ['S6']);
    const s6 = logOf(T).filter((x) => x.type === 'stop' && x.rule === 'S6').at(-1);
    assert.match(s6.trigger, /the new ceiling/);
    // A newer resume whose ceiling cannot be read is passed over for the ceiling, but still resets "already fired":
    // the $3.00 ceiling stays, and $3.00 is at it.
    add({ type: 'resume', ceiling: { costMicroUsd: 'lots', timeMin: 300 } });
    assert.deepEqual(N.checkUsage(T, 'G-x', { readings: [], now: NOW, ...fakes().send }).fired, ['S6', 'W1']);
    assert.match(logOf(T).filter((x) => x.type === 'stop' && x.rule === 'S6').at(-1).trigger, /the new ceiling/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- EP-autopilot-run-budgets-S01 T07: the usage check measures against work time (R17) ------------------

// One check on a fresh goal: a chosen scenario with `over`, and one step of `cost` µ$ and `min` minutes.
function checkOnce(over, cost, min) {
  const T = tmp();
  try {
    goalWithPlan(T, 'G-x', [{ usage: { costMicroUsd: cost }, elapsedMin: min }], over);
    const f = fakes();
    const r = N.checkUsage(T, 'G-x', { readings: [], now: NOW, ...f.send });
    const log = logOf(T);
    return { fired: r.fired, warnings: log.filter((x) => x.type === 'warning'), stops: log.filter((x) => x.type === 'stop'), lines: f.lines };
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
}

test('TC-102 (R17): W2 and the time side of S6 compare with the work time; W1 and S6 on cost with the total cost', () => {
  const scen = { timeMin: 700, workTimeMin: 380, costMicroUsd: { total: 4_200_000 } };
  assert.deepEqual(checkOnce(scen, 10, 379).fired, [], '379 min: quiet');
  const at380 = checkOnce(scen, 10, 380);
  assert.deepEqual(at380.fired, ['W2']);
  assert.deepEqual(at380.warnings.map((w) => [w.rule, w.measured, w.planned]), [['W2', 380, 380]]);
  assert.deepEqual(checkOnce(scen, 10, 700).fired, ['W2'], 'no S6 at the finish time');
  const at760 = checkOnce(scen, 10, 760);
  assert.deepEqual(at760.fired, ['S6', 'W2']);
  assert.deepEqual(at760.stops.map((s) => s.trigger), ['time at 2× the plan']);
  assert.deepEqual(checkOnce(scen, 10, 1400).stops.map((s) => s.trigger), ['time at 2× the plan']);
  // The cost side is the total cost, as before.
  assert.deepEqual(checkOnce(scen, 4_199_999, 1).fired, []);
  const w1 = checkOnce(scen, 4_200_000, 1);
  assert.deepEqual(w1.fired, ['W1']);
  assert.deepEqual(w1.warnings.map((w) => [w.rule, w.measured, w.planned]), [['W1', 4_200_000, 4_200_000]]);
  const s6 = checkOnce(scen, 8_400_000, 1);
  assert.deepEqual(s6.fired, ['S6', 'W1']);
  assert.deepEqual(s6.stops.map((s) => s.trigger), ['cost at 2× the plan']);
  // A finish time under the work time: W2 waits for the work time, so no W2 at 300.
  assert.deepEqual(checkOnce({ ...scen, timeMin: 300 }, 10, 300).fired, []);
});

test('TC-02 (R17, this change): a work time that is not a whole number fires W2 and S6, never "not judged"', () => {
  for (const bad of [4.5, 'not available', undefined]) {
    const r = checkOnce({ workTimeMin: bad }, 10, 1);
    assert.deepEqual(r.fired, ['S6', 'W2'], String(bad));
    assert.deepEqual(r.stops.map((s) => s.trigger), ['the planned time cannot be read'], String(bad));
    assert.deepEqual(r.warnings.map((w) => [w.rule, w.measured, w.planned]), [['W2', 1, 'not available']], String(bad));
  }
  // A finish time that cannot be read does not matter: the work time is what is measured against.
  assert.deepEqual(checkOnce({ timeMin: 'not available' }, 10, 1).fired, []);
});

test('TC-106 (R17): the W2 notice reads the work time; the trigger words keep their form', () => {
  const r = checkOnce({ timeMin: 700, workTimeMin: 380, costMicroUsd: { total: 4_200_000 } }, 10, 385);
  assert.deepEqual(r.fired, ['W2']);
  assert.ok(r.lines[0].includes(' · time 385 min of 380 min planned · '), r.lines[0]);
  assert.equal(N.noticeText({ goalId: 'G-x', ref: 'W2', rule: 'W2', numbers: { measured: 385, planned: 380 } }),
    'Autopilot warning: W2 time at the plan · goal G-x · time 385 min of 380 min planned · yad auto status G-x');
  const planned = { costMicroUsd: 4_200_000, timeMin: 380 };
  const trig = (min, ceiling) => S.usageRules({ measured: { costMicroUsd: 0, timeMin: min }, planned, ceiling }).map((h) => [h.id, h.trigger]);
  assert.deepEqual(trig(380), [['W2', 'time at 1× the plan']]);
  assert.deepEqual(trig(760), [['S6', 'time at 2× the plan'], ['W2', 'time at 1× the plan']]);
  assert.deepEqual(trig(500, { costMicroUsd: 9_000_000, timeMin: 500 }), [['S6', 'time at the new ceiling'], ['W2', 'time at 1× the plan']]);
});

test('TC-54: a notice holds only ids, rule names, numbers and links; it goes to the terminal, the run log and the desktop', () => {
  const T = tmp();
  try {
    goalWithPlan(T, 'G-x', [{ usage: { costMicroUsd: 1_234_567 }, elapsedMin: 42 }]);
    const f = fakes();
    // A trigger built from a diff with code and an issue title.
    const trigger = 'git commit -m "Fix: login leaks token (issue: Users can see other users\' carts)" && echo "const secret = process.env.TOKEN;"';
    const { record, notice } = N.fireStop(T, 'G-x', { rule: 'S4', trigger, run: 'r1', step: 'implement', now: NOW, ...f.send });
    assert.equal(record.trigger, 'git … [masked]', 'an S4 trigger keeps only the program name');
    assert.deepEqual(notice.sent, ['terminal', 'log', 'desktop']);
    assert.equal(f.lines.length, 1);
    assert.deepEqual(f.desk, f.lines);
    const text = f.lines[0];
    assert.equal(text, 'Autopilot stopped (stop-1): S4 security, privacy or money · goal G-x · run r1 · cost $1.23, time 42 min so far · yad auto status G-x');
    for (const bad of ['login', 'token', 'carts', 'secret', 'const', 'process', 'git', 'issue', 'Fix']) assert.ok(!text.includes(bad), bad);
    // Only ids, the table's rule name, numbers and the link command remain.
    const rest = text.replace('S4 security, privacy or money', '').replace(/stop-1|G-x|r1|yad auto status/g, '').replace(/\$?[0-9.]+|min|cost|time|so far|goal|run|Autopilot stopped/g, '');
    assert.match(rest, /^[\s·():,]*$/);
    const notices = logOf(T).filter((x) => x.type === 'notice');
    assert.deepEqual(notices.map((x) => [x.channel, x.ref]), [['terminal', 'stop-1'], ['log', 'stop-1'], ['desktop', 'stop-1']]);
    for (const n of notices) assert.deepEqual(Object.keys(n).sort(), ['channel', 'goalId', 'ref', 't', 'type']);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-54: off macOS the desktop notice is skipped; with no desktop runner nothing is sent there; a failed one is not logged', () => {
  const T = tmp();
  try {
    const f = fakes();
    const linux = N.notify(T, 'G-x', 'W1', { rule: 'W1', numbers: { measured: 1, planned: 1 }, ...f.send, platform: 'linux', now: NOW });
    assert.deepEqual(linux.sent, ['terminal', 'log']);
    assert.equal(f.desk.length, 0);
    const none = N.notify(T, 'G-x', 'W2', { rule: 'W2', numbers: { measured: 5, planned: 4 }, out: () => {}, stopped: false, platform: 'darwin', now: NOW });
    assert.deepEqual(none.sent, ['terminal', 'log']);
    assert.equal(none.text, 'Autopilot warning: W2 time at the plan · goal G-x · time 5 min of 4 min planned · yad auto status G-x');
    const failed = N.notify(T, 'G-x', 'W3', { rule: 'W3', numbers: { measured: 812 }, out: () => {}, stopped: false, platform: 'darwin', desktop: () => ({ ok: false }), now: NOW });
    assert.deepEqual(failed.sent, ['terminal', 'log']);
    assert.match(failed.text, /window 81% used/);
    const threw = N.notify(T, 'G-x', 'W1', { rule: 'W1', out: () => {}, stopped: false, platform: 'darwin', desktop: () => { throw new Error('no'); }, now: NOW });
    assert.deepEqual(threw.sent, ['terminal', 'log']);
    assert.match(threw.text, /cost not available of not available planned/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-54: while stopped, only the stop\'s own notice is sent', () => {
  const T = tmp();
  try {
    const f = fakes();
    const held = N.notify(T, 'G-x', 'W1', { rule: 'W1', numbers: { measured: 1, planned: 1 }, ...f.send, stopped: true, now: NOW });
    assert.deepEqual(held, { sent: [], held: true, text: null });
    const stop = N.fireStop(T, 'G-x', { rule: 'S1', trigger: 'git push --force', now: NOW, ...f.send, stopped: true });
    assert.deepEqual(stop.notice.sent, ['terminal', 'log', 'desktop']);
    assert.equal(f.lines.length, 1);
    // Read from the committed kill switch when `stopped` is not given.
    fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
    fs.writeFileSync(path.join(T, '.sdlc', 'automation.json'), JSON.stringify({ kill: { on: true, reason: 'x', date: '2026-12-16' } }));
    assert.equal(N.notify(T, 'G-x', 'W2', { rule: 'W2', out: () => {}, now: NOW }).held, true);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('notice text: bad ids never reach it; money and shares are whole-number arithmetic', () => {
  assert.equal(N.dollars(0), '$0.00');
  assert.equal(N.dollars(1_005_000), '$1.00');
  assert.equal(N.dollars(12_345_678), '$12.34');
  assert.equal(N.dollars(1.5), 'not available');
  const t = N.noticeText({ goalId: 'G-x; rm -rf /', ref: 'stop-2', rule: 'S9', run: 'r/../x', numbers: {} });
  assert.equal(t, 'Autopilot stopped (stop-2): S9 hotfix or gate skip · goal the goal · cost not available, time not available so far · yad auto status <goal-id>');
  assert.match(N.noticeText({ goalId: 'G-x', ref: 'stop-1', rule: 'S99' }), /: a rule ·/);
});

// ---- T05: the preflight ----------------------------------------------------------------------------------

// A Product whose lock is fully on (flag in its settings, env, token in a temp home), in solo mode.
function lockedProduct() {
  const T = tmp();
  const home = path.join(T, 'home');
  fs.mkdirSync(path.join(T, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(T, '.sdlc', 'product.json'), JSON.stringify({ autopilot: true }));
  fs.mkdirSync(path.join(home, '.config', 'yadflow'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'yadflow', 'autopilot-owner'), '');
  return { T, home, env: { YAD_AUTOPILOT: '1' } };
}
// The same Product in solo mode, so the `solo` row passes (EP-autopilot-run-S06 R5).
function soloProduct() {
  const s = lockedProduct();
  fs.writeFileSync(path.join(s.T, '.sdlc', 'product.json'), JSON.stringify({ autopilot: true, solo: true }));
  return s;
}
const okRow = (id) => ({ id, status: 'ok', message: `${id} ok` });
const gapRow = (id, steps) => ({ id, status: 'gap', message: `${id} gap`, fix: { actor: 'person', where: 'settings', url: `https://example.test/${id}`, steps } });
// `yad ci check`'s answer, every row passing unless replaced.
const ciReport = ({ code = [okRow('required-checks')], product = [okRow('protected'), okRow('force-push')] } = {}) => () => ({
  repos: [{ name: 'Product', kind: 'product', findings: product }, { name: 'engine', kind: 'code', findings: code }, { name: 'yadflow-site', kind: 'code', findings: [okRow('required-checks')] }],
});
const noP0 = () => ({ read: true, refs: [], why: null });

// EP-autopilot-run-S06: the goal, and the six new rows' readers, each injected to pass. No test here reaches a
// platform, runs the real `claude` or reads the real home folder.
const GOAL = 'G-engine-open-15';
const PLAN_SHA = 'a'.repeat(64);
const passReaders = () => ({
  decision: () => ({ ok: true, scope: 'build', scenario: 'S-balanced', planSha: PLAN_SHA, inputsSha: 'b'.repeat(64) }),
  ready: () => ({ read: true, ready: ['EP-a'], notReady: [], repos: ['engine'] }),
  runLock: () => ({ held: false, path: '/clone/.git/yad-autopilot-run.lock', pid: null, runId: null, goalId: null, startedAt: null, alive: null, unreadable: false }),
  gateToken: () => ({ read: true, present: true }),
  integrity: (root, repos) => repos.map((repo) => ({ repo, facts: Object.fromEntries(S.INTEGRITY_CHECKS.map((c) => [c, true])), why: {}, failed: [] })),
});
// The preflight with every row passing unless `opts` replaces a reader.
const preflightOf = (T, { env, home }, opts = {}, goalId = GOAL) => P.preflight(T, goalId, { ci: ciReport(), p0: noP0, env, home, ...passReaders(), ...opts });
// Every row is counted once, as passed or failed, and the text's header says what the answer's message says.
function countedOnce(r) {
  const conditions = new Set(r.failed.map((f) => f.condition));
  assert.equal(conditions.size + r.passed.length, S.PRECONDITIONS.length, 'each row counted exactly once');
  assert.ok(r.passed.every((id) => !conditions.has(id)), 'no row both passed and failed');
  assert.deepEqual([...r.passed, ...conditions].sort(), [...S.PRECONDITIONS].sort());
  assert.deepEqual(r.passed, S.PRECONDITIONS.filter((id) => r.passed.includes(id)), 'passed in the table\'s order');
  if (r.ok) return;
  const n = conditions.size;
  assert.match(r.message, new RegExp(`^Autopilot cannot start .*: ${n} of ${S.PRECONDITIONS.length} checks failed \\(${[...conditions].join(', ')}\\)$`));
  assert.match(P.preflightLines(r)[0], new RegExp(`: ${n} of ${S.PRECONDITIONS.length} checks failed$`), 'preflightLines counts what the message counts');
}
// Every file under a folder, with its bytes: the preflight must leave it as it was.
const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((f) => {
  const p = path.join(dir, f);
  const st = fs.lstatSync(p);
  return [f, st.isFile() ? fs.readFileSync(p).toString('base64') : st.isDirectory() ? 'dir' : 'other'];
});

test('TC-53: the preflight passes when every condition holds', () => {
  const s = soloProduct();
  try {
    const r = preflightOf(s.T, s);
    assert.deepEqual(r, { ok: true, goalId: GOAL, passed: [...S.PRECONDITIONS], failed: [], notReady: [] });
    countedOnce(r);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('TC-53: each failing condition alone refuses YAD-AUTO-PREFLIGHT, listing it with the exact steps from yad ci check', () => {
  const steps = ['In the branch ruleset, turn on "Require status checks to pass".', 'Then run `yad ci check` again.'];
  const cases = [
    ['checks-required', { ci: ciReport({ code: [gapRow('required-checks', steps)] }) }, steps],
    ['main-protected', { ci: ciReport({ product: [gapRow('protected', steps), okRow('force-push')] }) }, steps],
    ['main-protected', { ci: ciReport({ product: [okRow('protected'), gapRow('force-push', steps)] }) }, steps],
    ['no-p0', { p0: () => ({ read: true, refs: ['engine#12'], why: null }) }, null],
    ['no-p0', { p0: () => ({ read: false, refs: [], why: 'gh is not logged in' }) }, null],
    ['not-stopped', { kill: true }, null],
    ['lock-on', { env: {} }, null],
  ];
  for (const [condition, opt, wantSteps] of cases) {
    const s = soloProduct();
    try {
      const { kill, env, ...readers } = opt;
      if (kill) fs.writeFileSync(path.join(s.T, '.sdlc', 'automation.json'), JSON.stringify({ kill: { on: true, reason: 'x', date: '2026-12-16' } }));
      const r = preflightOf(s.T, { env: env ?? s.env, home: s.home }, readers);
      assert.equal(r.ok, false, condition);
      assert.equal(r.code, 'YAD-AUTO-PREFLIGHT');
      assert.equal(r.rule, 'S8');
      assert.equal(r.goalId, GOAL);
      assert.deepEqual(r.failed.map((f) => f.condition), [condition]);
      assert.match(r.message, new RegExp(condition));
      assert.ok(r.failed[0].steps.length > 0);
      countedOnce(r);
      if (wantSteps) {
        assert.deepEqual(r.failed[0].steps, wantSteps, 'word for word');
        assert.match(r.failed[0].url, /^https:\/\/example\.test\//);
      }
    } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
  }
});

test('preflight: an unknown or missing row fails; every failure is listed in the table\'s order; a missing Product fails', () => {
  const { T, home } = soloProduct();
  try {
    const unknown = preflightOf(T, { env: { YAD_AUTOPILOT: '1' }, home }, { ci: ciReport({ code: [{ id: 'required-checks', status: 'unknown', message: 'not read' }], product: [okRow('protected')] }) });
    assert.deepEqual(unknown.failed.map((f) => [f.condition, f.row]), [['checks-required', 'required-checks'], ['main-protected', 'force-push']]);
    assert.match(unknown.failed[1].message, /missing/);
    // Nothing injected for the six new rows: the real readers run, and each fails on this bare Product. The runner
    // given to the platform reads fails every program, so nothing reaches gh, glab or claude.
    const noProgram = () => ({ ok: false, code: 127, stdout: '', stderr: 'not found' });
    const all = P.preflight(T, GOAL, { ci: () => ({ repos: [] }), p0: () => null, env: {}, home, runner: noProgram });
    assert.deepEqual(all.failed.map((f) => f.condition), ['checks-required', 'main-protected', 'no-p0', 'lock-on', 'decision', 'ready', 'run-lock', 'gate-token', 'session-integrity']);
    assert.deepEqual(all.failed[3].parts, ['env']);
    assert.deepEqual(all.passed, ['not-stopped', 'solo']);
    countedOnce(all);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('readP0: a Product with no engine repo is not read (so the preflight fails safe)', () => {
  const T = tmp();
  try {
    const r = P.readP0(T, { env: { PATH: '' } });
    assert.equal(r.read, false);
    assert.deepEqual(r.refs, []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- EP-autopilot-run-S06 T07: the refusal text (UI design section 1) -----------------------------------

// The eleven row ids of the contract, in its order: the answers below are built in R4's shape by hand.
const ROWS11 = ['checks-required', 'main-protected', 'no-p0', 'not-stopped', 'lock-on', 'solo', 'decision', 'ready', 'run-lock', 'gate-token', 'session-integrity'];
const refusedAnswer = (failed, passed, goalId = 'G-engine-open-15') => ({
  ok: false, code: 'YAD-AUTO-PREFLIGHT', rule: 'S8', goalId,
  message: `Autopilot cannot start ${goalId}: ${new Set(failed.map((f) => f.condition)).size} of 11 checks failed (${[...new Set(failed.map((f) => f.condition))].join(', ')})`,
  hint: 'each failed condition lists its steps; a platform setting is the person\'s to change. Then run it again.',
  passed, failed, notReady: [],
});
const SECTION1_FAILED = [
  { condition: 'checks-required', repo: 'engine', message: 'the expected checks are not required on engine', url: 'https://github.com/abdelrahmannasr/yadflow/settings/rules',
    steps: ['Settings › Rules › Rulesets on github.com/abdelrahmannasr/yadflow: require ci, lint, test'] },
  { condition: 'gate-token', message: 'the Product has no SDLC_GATE_TOKEN secret, so gate-sync cannot push to a protected main',
    steps: ['create the token and add it as a repository secret (your step); see docs/branch-protection.md'] },
];
const SECTION1_PASSED = ROWS11.filter((id) => !['checks-required', 'gate-token'].includes(id));
const deepFreeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };

test('preflightLines: two failed rows give section 1\'s lines in order, each with its → steps, then its url', () => {
  const answer = deepFreeze(refusedAnswer(SECTION1_FAILED, SECTION1_PASSED));
  assert.deepEqual(P.preflightLines(answer), [
    '✗ Autopilot cannot start G-engine-open-15: 2 of 11 checks failed',
    '  ✗ checks-required: the expected checks are not required on engine',
    '    → Settings › Rules › Rulesets on github.com/abdelrahmannasr/yadflow: require ci, lint, test',
    '    → https://github.com/abdelrahmannasr/yadflow/settings/rules',
    '  ✗ gate-token: the Product has no SDLC_GATE_TOKEN secret, so gate-sync cannot push to a protected main',
    '    → create the token and add it as a repository secret (your step); see docs/branch-protection.md',
    '  ✓ 9 other checks passed (13 with --merge)',
    '  next: fix these, then run yad auto run G-engine-open-15 again',
  ]);
});

test('preflightLines: one failed row gives its five lines', () => {
  const failed = [SECTION1_FAILED[1]];
  assert.deepEqual(P.preflightLines(refusedAnswer(failed, ROWS11.filter((id) => id !== 'gate-token'))), [
    '✗ Autopilot cannot start G-engine-open-15: 1 of 11 checks failed',
    '  ✗ gate-token: the Product has no SDLC_GATE_TOKEN secret, so gate-sync cannot push to a protected main',
    '    → create the token and add it as a repository secret (your step); see docs/branch-protection.md',
    '  ✓ 10 other checks passed (13 with --merge)',
    '  next: fix these, then run yad auto run G-engine-open-15 again',
  ]);
});

test('preflightLines: it counts from the answer: distinct failed conditions plus passed rows, never a fixed total', () => {
  // Two entries of one row (one per repo) are two ✗ lines but one failed check; they keep the order read.
  const failed = [
    { condition: 'checks-required', repo: 'yadflow-site', message: 'yadflow-site: required-checks gap', steps: ['b'] },
    { condition: 'checks-required', repo: 'engine', message: 'engine: required-checks gap', steps: ['a'] },
    { condition: 'no-p0', message: '1 open engine P0 bug(s): engine#12', steps: ['c'] },
  ];
  const lines = P.preflightLines(refusedAnswer(failed, ['main-protected', 'not-stopped', 'lock-on'], 'G-x'));
  assert.equal(lines[0], '✗ Autopilot cannot start G-x: 2 of 5 checks failed');
  assert.deepEqual(lines.filter((l) => l.startsWith('  ✗')), ['  ✗ checks-required: yadflow-site: required-checks gap', '  ✗ checks-required: engine: required-checks gap', '  ✗ no-p0: 1 open engine P0 bug(s): engine#12']);
  assert.ok(lines.includes('  ✓ 3 other checks passed (7 with --merge)'));
});

test('preflightLines: no passed row leaves the ✓ line out; verbose lists each passed row instead of the count', () => {
  const none = P.preflightLines(refusedAnswer(SECTION1_FAILED, []));
  assert.equal(none[0], '✗ Autopilot cannot start G-engine-open-15: 2 of 2 checks failed');
  assert.ok(!none.some((l) => l.startsWith('  ✓')));
  assert.equal(none.at(-1), '  next: fix these, then run yad auto run G-engine-open-15 again');
  const verbose = P.preflightLines(refusedAnswer(SECTION1_FAILED, SECTION1_PASSED), { verbose: true });
  assert.deepEqual(verbose.filter((l) => l.startsWith('  ✓')), SECTION1_PASSED.map((id) => `  ✓ ${id}`));
  assert.ok(!verbose.some((l) => /other checks passed/.test(l)));
  assert.equal(verbose.at(-1), '  next: fix these, then run yad auto run G-engine-open-15 again');
});

test('preflightLines: with no colour there is no escape code; with a colour only the → lines are yellow', () => {
  const plain = P.preflightLines(refusedAnswer(SECTION1_FAILED, SECTION1_PASSED), { color: null });
  assert.ok(plain.every((l) => !l.includes('\x1b')));
  const yellow = (s) => `\x1b[33m${s}\x1b[0m`;
  const fake = { yellow, red: () => 'RED', green: () => 'GREEN', bold: () => 'BOLD', dim: () => 'DIM', cyan: () => 'CYAN' };
  const painted = P.preflightLines(refusedAnswer(SECTION1_FAILED, SECTION1_PASSED), { color: fake });
  assert.deepEqual(painted, plain.map((l) => (l.startsWith('    → ') ? yellow(l) : l)));
  assert.equal(painted.filter((l) => l.includes('\x1b')).length, 3);
});

test('preflightLines: a control character in any value is not printed and cannot start a line of its own', () => {
  const bad = '\x1b[2J\n\r\x07\x7f\x9b\u202e';
  const failed = [{ condition: `solo${bad}`, message: `team${bad}mode`, url: `https://x.test/${bad}`, steps: [`step${bad}one`] }];
  const answer = refusedAnswer(failed, [`lock-on${bad}`], `G-x${bad}`);
  const unsafe = (s) => [...s].some((ch) => { const n = ch.charCodeAt(0); return n < 32 || (n >= 127 && n <= 159) || ch === '\u202e'; });
  const ON = '\x1b[33m';
  const OFF = '\x1b[0m';
  for (const verbose of [false, true]) {
    const lines = P.preflightLines(answer, { verbose, color: { yellow: (s) => ON + s + OFF } });
    assert.equal(lines.length, 6);
    const arrows = lines.filter((l) => l.startsWith(ON));
    assert.equal(arrows.length, 2, 'the step and the url');
    for (const l of arrows) {
      // The colour wraps a line already made safe: the text between the two codes holds no control character.
      assert.ok(l.startsWith(`${ON}    → `) && l.endsWith(OFF), JSON.stringify(l));
      assert.ok(!unsafe(l.slice(ON.length, -OFF.length)), JSON.stringify(l));
    }
    for (const l of lines.filter((x) => !x.startsWith(ON))) assert.ok(!unsafe(l), JSON.stringify(l));
    assert.ok(lines.some((l) => l.includes('team') && l.includes('mode')));
  }
});

test('preflightLines: an unreadable row prints its own message; a malformed entry does not throw', () => {
  const failed = [
    { condition: 'no-p0', repo: 'engine', message: 'the engine issues could not be read (gh is not logged in), so an open P0 bug is not ruled out', steps: ['Fix the platform read (`yad issues --json` shows why), then run the preflight again.'] },
    { condition: 'decision' },
  ];
  assert.deepEqual(P.preflightLines(refusedAnswer(failed, [])), [
    '✗ Autopilot cannot start G-engine-open-15: 2 of 2 checks failed',
    '  ✗ no-p0: the engine issues could not be read (gh is not logged in), so an open P0 bug is not ruled out',
    '    → Fix the platform read (`yad issues --json` shows why), then run the preflight again.',
    '  ✗ decision: ',
    '  next: fix these, then run yad auto run G-engine-open-15 again',
  ]);
});

test('preflightLines: a passed answer, or no answer, gives no lines', () => {
  assert.deepEqual(P.preflightLines({ ok: true, goalId: 'G-x', passed: ROWS11, failed: [], notReady: [] }), []);
  assert.deepEqual(P.preflightLines({ ok: true, failed: [] }), []);
  assert.deepEqual(P.preflightLines(null), []);
  assert.deepEqual(P.preflightLines(undefined), []);
  // A refused answer with nothing in it still gives its header and its next: line, and does not throw.
  assert.deepEqual(P.preflightLines({ ok: false }), ['✗ Autopilot cannot start : 0 of 0 checks failed', '  next: fix these, then run yad auto run  again']);
});

test('preflightLines: today\'s five rows print their messages and steps word for word (Owner decision 16)', () => {
  const { T, home } = soloProduct();
  try {
    const steps = ['In the branch ruleset, turn on "Require status checks to pass".', 'Then run `yad ci check` again.'];
    const r = preflightOf(T, { env: {}, home }, { ci: ciReport({ code: [gapRow('required-checks', steps)] }), p0: () => ({ read: false, refs: [], why: 'gh is not logged in' }) }, 'G-x');
    const lines = P.preflightLines(r);
    assert.deepEqual(r.failed.map((f) => f.condition), ['checks-required', 'no-p0', 'lock-on']);
    const want = ['✗ Autopilot cannot start G-x: 3 of 11 checks failed'];
    for (const f of r.failed) {
      want.push(`  ✗ ${f.condition}: ${f.message}`, ...f.steps.map((s) => `    → ${s}`));
      if (f.url) want.push(`    → ${f.url}`);
    }
    want.push('  ✓ 8 other checks passed (13 with --merge)', '  next: fix these, then run yad auto run G-x again');
    assert.deepEqual(lines, want);
    assert.ok(lines.includes('  ✗ checks-required: engine: required-checks gap'));
    assert.ok(lines.includes('    → Then run `yad ci check` again.'));
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('preflightLines: it is pure: it reads no file, imports nothing from stops.mjs for its count, and leaves the answer as it was', () => {
  const answer = refusedAnswer(SECTION1_FAILED, SECTION1_PASSED);
  const before = JSON.parse(JSON.stringify(answer));
  P.preflightLines(answer, { verbose: true });
  assert.deepEqual(answer, before);
  const src = fs.readFileSync(new URL('./auto/preflight.mjs', import.meta.url), 'utf8');
  const from = src.indexOf('export function preflightLines');
  const body = src.slice(from, src.indexOf('\n}\n', from));
  assert.doesNotMatch(body, /PRECONDITIONS|readFileSync|readJSON|readPlain|existsSync|statSync/);
});

// ---- EP-autopilot-run-S06 T08: the eleven rows, wired ----------------------------------------------------

const I = await import('./auto/integrity.mjs');
const { buildInputs } = await import('./auto/inputs.mjs');
const { stableStringify, FORMULA_VERSION } = await import('./auto/model.mjs');
const { closingRecord } = await import('./epic-state.mjs');
const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

test('TC-38a: PRECONDITIONS is the five old rows in today\'s order, then the six new rows in the contract\'s order', () => {
  assert.deepEqual(S.PRECONDITIONS, ['checks-required', 'main-protected', 'no-p0', 'not-stopped', 'lock-on', 'solo', 'decision', 'ready', 'run-lock', 'gate-token', 'session-integrity']);
  assert.ok(Object.isFrozen(S.PRECONDITIONS));
});

const SOLO_STEP = ['`yad mode solo` switches it (the person\'s decision).'];
const READY_STEP = [`finish Shape for one epic (its stories and test cases approved), then \`yad auto plan <goal> --id ${GOAL}\` and choose again.`];
const TOKEN_STEP = 'create the token and add it as a repository secret (your step); see docs/branch-protection.md';
const AGAIN = [`\`yad auto plan <goal> --id ${GOAL}\`, then choose again`];
// A lock another run holds, as readRunLock answers it.
const heldLock = (o = {}) => ({ held: true, path: '/clone/.git/yad-autopilot-run.lock', pid: 4242, runId: 'R-20261226-0905', goalId: GOAL, startedAt: '2026-12-26T09:05:00.000Z', alive: true, unreadable: false, ...o });
const integrityFailing = (byRepo) => (root, repos) => repos.map((repo) => ({ repo, facts: {}, why: {}, failed: byRepo[repo] ?? [] }));

// A plan record for GOAL written by hand in the shapes `yad auto plan` and `choose` write: the real buildInputs,
// a plan at the model's formula version that hashes it, and the person's Autopilot choice of its balanced build scenario.
// `edit` changes the scenario before the plan is written, so the choice's planSha still matches the plan.
function recordPlan(root, { formulaVersion = FORMULA_VERSION, epics = [{ id: 'EP-a', repos: ['engine'] }], edit = () => {} } = {}) {
  const dir = path.join(root, 'autopilot', GOAL);
  fs.mkdirSync(dir, { recursive: true });
  const goal = {
    source: 'issues:engine#1', items: [{ ref: 'engine#1', repo: 'engine', type: 'feature', priority: 'P1' }],
    epics: epics.map(({ id, repos }) => ({ id, refs: ['engine#1'], stories: repos.map((r) => ({ id: `${id}-S01`, repo: r, ref: `${id}-S01@${r}` })) })),
    covered: ['engine#1'],
  };
  const inputs = stableStringify(buildInputs({ goal }));
  const scenario = { id: 'S-b', timeMin: 90, workTimeMin: 90, costMicroUsd: { total: 1_500_000 },
    budgets: { 'EP-a-S01.T1.review': { costMicroUsd: 500_000, timeMin: 30 }, 'EP-a-S01.T2.work': { costMicroUsd: 1_000_000, timeMin: 60 } } };
  edit(scenario);
  const plan = stableStringify({ formulaVersion, inputsSha: sha(inputs), tracks: { 'autopilot-build': { fastest: 'S-b', cheapest: 'S-b', balanced: 'S-b' } },
    scenarios: [scenario] });
  fs.writeFileSync(path.join(dir, 'inputs.json'), inputs);
  fs.writeFileSync(path.join(dir, 'plan.json'), plan);
  fs.writeFileSync(path.join(dir, 'decision.json'), JSON.stringify({ track: 'autopilot', scope: 'build', scenario: 'S-b', planSha: sha(plan) }));
}
// An epic in Build with both reviews closed by a person's solo merge.
function readyEpic(root, epic) {
  const dir = path.join(root, 'epics', epic, '.sdlc');
  fs.mkdirSync(dir, { recursive: true });
  const closed = closingRecord({ by: 'Owner', date: '2026-12-20', via: 'merge', pr: 7, commit: 'abc1234', hash: 'sha256:aa', mergedBy: 'owner-login', waived: 'solo' });
  const review = (id) => ({ id, type: 'review+approve', artifact: `${id.replace('-review', '')}.md`, status: 'done', closed });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ currentStep: 'ready-for-build', steps: [
    { id: 'stories', type: 'author', status: 'done' }, review('stories-review'), { id: 'test-cases', type: 'author', status: 'done' }, review('test-cases-review')] }));
}

test('TC-37: each new row failing alone refuses YAD-AUTO-PREFLIGHT, naming only that row and its step; the text has its ✗ line; nothing is written', () => {
  const cases = [
    ['solo', 'team mode', { team: true }, 'the Product is in team mode; an Autopilot run needs solo mode', SOLO_STEP],
    // The real decision reader, on a Product with no choice recorded, and on one whose plan an older planner made.
    ['decision', 'no decision', { real: 'none' }, `no choice is recorded for ${GOAL}`, [`\`yad auto choose ${GOAL} --track autopilot --scope build\``]],
    ['decision', 'an old plan', { real: 'old' }, `the plan of ${GOAL} was made by an older planner (autopilot-model/1)`, AGAIN],
    ['ready', 'no ready epic', { ready: () => ({ read: true, ready: [], notReady: [{ id: 'EP-b', why: 'stories' }, { id: 'EP-a', why: 'stage' }], repos: ['engine'] }) },
      `no epic of ${GOAL} is ready-for-build with its stories and test cases approved by a person; not ready: EP-a (stage), EP-b (stories)`, READY_STEP],
    ['run-lock', 'a held lock', { runLock: () => heldLock() }, 'a run is already going in this clone: R-20261226-0905 (pid 4242, started 09:05 UTC)', ['wait for it to end, or stop it: `yad auto stop`']],
    // The step names the lock's own goal, not the goal asked about.
    ['run-lock', 'a lock whose process is gone', { runLock: () => heldLock({ alive: false, goalId: 'G-other' }) }, 'a run lock is left in this clone: R-20261226-0905 (pid 4242, no longer running)', ['`yad auto resume G-other` takes it over (S09)']],
    ['run-lock', 'the run marker set', { marker: true, runLock: () => { throw new Error('the marker is checked first'); } }, 'this command is refused inside an Autopilot run', ['run `yad auto run` from your own terminal, not from an agent session']],
    ['run-lock', 'an unreadable lock', { runLock: () => heldLock({ unreadable: true, pid: null, runId: null }) }, 'the run lock could not be read (/clone/.git/yad-autopilot-run.lock)', ['look at the file; remove it yourself only if no run is going']],
    ['run-lock', 'a lock git cannot place', { runLock: () => heldLock({ path: null, unreadable: true }) }, 'the run lock could not be read (git could not name this clone\'s folder)', ['look at the file; remove it yourself only if no run is going']],
    ['gate-token', 'the gate token absent', { gateToken: () => ({ read: true, present: false }) }, 'the Product has no SDLC_GATE_TOKEN secret, so gate-sync cannot push to a protected main', [TOKEN_STEP]],
    ['session-integrity', 'one S10 check false', { integrity: integrityFailing({ engine: ['hook-timeout'] }) }, 'engine: hook-timeout', [I.INTEGRITY_STEPS['hook-timeout']]],
  ];
  for (const [condition, label, opt, message, steps] of cases) {
    const s = soloProduct();
    try {
      const { team, real, marker, ...readers } = opt;
      if (team) fs.writeFileSync(path.join(s.T, '.sdlc', 'product.json'), JSON.stringify({ autopilot: true }));
      // `real`: the real decision reader on a plan an older planner made, or on no plan at all.
      if (real) { recordPlan(s.T, { formulaVersion: 'autopilot-model/1' }); if (real === 'none') fs.rmSync(path.join(s.T, 'autopilot'), { recursive: true }); }
      const env = marker ? { ...s.env, YAD_AUTOPILOT_RUN: 'R-1' } : s.env;
      const before = snapshot(s.T);
      const r = preflightOf(s.T, { env, home: s.home }, { ...readers, ...(real ? { decision: undefined } : {}) });
      assert.deepEqual(snapshot(s.T), before, `${label}: nothing written`);
      assert.equal(r.ok, false, label);
      assert.equal(r.code, 'YAD-AUTO-PREFLIGHT');
      assert.equal(r.rule, 'S8');
      assert.equal(r.goalId, GOAL);
      assert.deepEqual(r.failed.map((f) => f.condition), [condition], label);
      assert.equal(r.failed[0].message, message, label);
      assert.deepEqual(r.failed[0].steps, steps, label);
      assert.equal(r.message, `Autopilot cannot start ${GOAL}: 1 of 11 checks failed (${condition})`);
      countedOnce(r);
      const lines = P.preflightLines(r);
      assert.equal(lines[0], `✗ Autopilot cannot start ${GOAL}: 1 of 11 checks failed`);
      assert.equal(lines[1], `  ✗ ${condition}: ${message}`);
      assert.deepEqual(lines.slice(2, 2 + steps.length), steps.map((x) => `    → ${x}`));
      assert.ok(lines.includes('  ✓ 10 other checks passed (13 with --merge)'), label);
    } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
  }
});

// EP-autopilot-run-budgets-S01 TC-100 (R11, R12): the real decision reader on plans whose choice matches them
// (planSha), each failing the `decision` row alone, naming the version or the field.
const CALIBRATE_STEPS = ['run `yad auto calibrate` and commit it, then plan the goal again'];
const cannotRun = (field) => `S-b cannot be run: its ${field} is "not available"`;
const TC100_PLANS = [
  ['a /2 plan', { formulaVersion: 'autopilot-model/2' }, `the plan of ${GOAL} was made by an older planner (autopilot-model/2)`, AGAIN],
  ['a /9 plan', { formulaVersion: 'autopilot-model/9' }, `the plan of ${GOAL} was made by an older planner (autopilot-model/9)`, AGAIN],
  ['workTimeMin 4.5', { edit: (x) => { x.workTimeMin = 4.5; } }, cannotRun('workTimeMin'), CALIBRATE_STEPS],
  ['workTimeMin "not available"', { edit: (x) => { x.workTimeMin = 'not available'; } }, cannotRun('workTimeMin'), CALIBRATE_STEPS],
  ['budgets "not available"', { edit: (x) => { x.budgets = 'not available'; } }, cannotRun('budgets'), CALIBRATE_STEPS],
  ['budgets {}', { edit: (x) => { x.budgets = {}; } }, cannotRun('budgets'), CALIBRATE_STEPS],
  ['budgets []', { edit: (x) => { x.budgets = []; } }, cannotRun('budgets'), CALIBRATE_STEPS],
  ['costs that do not sum', { edit: (x) => { x.budgets['EP-a-S01.T2.work'].costMicroUsd = 999_999; } }, cannotRun('budgets'), CALIBRATE_STEPS],
  ['times that do not sum', { edit: (x) => { x.budgets['EP-a-S01.T2.work'].timeMin = 61; } }, cannotRun('budgets'), CALIBRATE_STEPS],
];
test('TC-100: the decision row fails on a /2 or /9 plan, and on a /3 scenario whose workTimeMin or budgets cannot be read, naming it', () => {
  for (const [label, opts, message, steps] of TC100_PLANS) {
    const s = soloProduct();
    try {
      recordPlan(s.T, opts);
      const d = JSON.parse(fs.readFileSync(path.join(s.T, 'autopilot', GOAL, 'decision.json'), 'utf8'));
      assert.equal(d.planSha, sha(fs.readFileSync(path.join(s.T, 'autopilot', GOAL, 'plan.json'), 'utf8')), `${label}: the choice matches its plan`);
      const r = preflightOf(s.T, s, { decision: undefined });
      assert.deepEqual(r.failed.map((f) => [f.condition, f.message, f.steps]), [['decision', message, steps]], label);
      countedOnce(r);
    } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
  }
  // The plan as recordPlan writes it passes the row.
  const s = soloProduct();
  try {
    recordPlan(s.T);
    assert.ok(preflightOf(s.T, s, { decision: undefined }).passed.includes('decision'));
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('TC-100: workTimeMin 0 with budgets that sum to it passes the decision row; the first usage check then fires W2 and S6 at once (fails closed)', () => {
  const s = soloProduct();
  try {
    recordPlan(s.T, { edit: (x) => { x.workTimeMin = 0; for (const b of Object.values(x.budgets)) b.timeMin = 0; } });
    const r = preflightOf(s.T, s, { decision: undefined });
    assert.ok(r.passed.includes('decision'), JSON.stringify(r.failed));
    assert.deepEqual(r.failed, []);
    // The first usage: one step, well under the plan's cost.
    R.writeAutopilotFile(s.T, `autopilot/${GOAL}/run-log.jsonl`, `${JSON.stringify({ type: 'step', usage: { costMicroUsd: 10 }, elapsedMin: 1 })}\n`);
    const f = fakes();
    const u = N.checkUsage(s.T, GOAL, { readings: [], now: NOW, run: 'r1', ...f.send });
    assert.deepEqual([u.fired, u.stopped], [['S6', 'W2'], true]);
    const log = logOf(s.T, GOAL).filter((x) => x.type === 'warning' || x.type === 'stop');
    assert.deepEqual(log.map((x) => [x.type, x.rule]), [['stop', 'S6'], ['warning', 'W2']]);
    assert.match(log[0].trigger, /planned time cannot be read/);
    assert.deepEqual([log[1].measured, log[1].planned], [1, 0], 'the warning records the planned 0 as it is');
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: a reader that throws, or answers null or a shape it cannot use, fails its row (R3)', () => {
  const boom = () => { throw new Error('read failed\u001b[31m'); };
  const cases = [
    ['decision', boom, ['decision']], ['decision', () => null, ['decision']], ['decision', () => ({ ok: true }), ['decision']],
    // `session-integrity` checks the repos `ready` gives: with no answer from it, there is no repo to check.
    ['ready', boom, ['ready', 'session-integrity']], ['ready', () => null, ['ready', 'session-integrity']],
    ['ready', () => ({ read: false, why: 'no plan is recorded for G-engine-open-15' }), ['ready', 'session-integrity']],
    ['ready', () => ({ read: true, ready: ['EP-a'] }), ['ready', 'session-integrity']],
    ['runLock', boom, ['run-lock']], ['runLock', () => null, ['run-lock']], ['runLock', () => ({}), ['run-lock']],
    ['gateToken', boom, ['gate-token']], ['gateToken', () => null, ['gate-token']], ['gateToken', () => ({ read: true }), ['gate-token']],
    ['integrity', boom, ['session-integrity']], ['integrity', () => null, ['session-integrity']], ['integrity', () => [], ['session-integrity']],
    ['integrity', (root, repos) => repos.map((repo) => ({ repo })), ['session-integrity']],
    ['integrity', (root, repos) => repos.map((repo) => ({ repo, failed: [7] })), ['session-integrity']],
    ['ci', boom, ['checks-required', 'main-protected']], ['ci', () => null, ['checks-required', 'main-protected']],
    ['p0', boom, ['no-p0']], ['p0', () => null, ['no-p0']], ['p0', () => ({ read: true }), ['no-p0']], ['p0', () => ({ read: true, refs: [12] }), ['no-p0']],
  ];
  const s = soloProduct();
  try {
    for (const [key, reader, want] of cases) {
      const r = preflightOf(s.T, s, { [key]: reader });
      assert.equal(r.ok, false, `${key} ${reader}`);
      assert.deepEqual([...new Set(r.failed.map((f) => f.condition))], want, `${key} ${reader}`);
      for (const f of r.failed) {
        assert.ok(typeof f.message === 'string' && f.message.length > 0, key);
        assert.ok(f.steps.length > 0, key);
        assert.ok(!f.message.includes('\u001b'), 'a thrown message is made safe');
      }
      countedOnce(r);
    }
    assert.match(preflightOf(s.T, s, { decision: boom }).failed[0].message, /^the decision check could not be read \(read failed/);
    assert.equal(preflightOf(s.T, s, { ready: () => ({ read: false, why: 'no plan is recorded for G-engine-open-15' }) }).failed[0].message, `the epics of ${GOAL} could not be read (no plan is recorded for G-engine-open-15)`);
    assert.equal(preflightOf(s.T, s, { integrity: () => [] }).failed[0].message, 'engine: not checked');
    assert.equal(preflightOf(s.T, s, { ci: boom }).failed[0].message, '`yad ci check` could not be read (read failed [31m)');
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: the solo row reads the Product settings: team mode and an unreadable file each fail it; review_gate.solo passes', () => {
  const s = soloProduct();
  const settings = path.join(s.T, '.sdlc', 'product.json');
  try {
    fs.writeFileSync(settings, JSON.stringify({ autopilot: true, review_gate: { solo: true } }));
    assert.equal(preflightOf(s.T, s).ok, true);
    fs.writeFileSync(settings, '{ not json');
    const r = preflightOf(s.T, s);
    // The lock's flag is in the same file, so lock-on fails with it.
    assert.deepEqual(r.failed.map((f) => f.condition), ['lock-on', 'solo']);
    assert.equal(r.failed[1].message, 'the Product settings (.sdlc/product.json) could not be read, so solo mode is not known');
    assert.deepEqual(r.failed[1].steps, SOLO_STEP);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: a goal id that is not one fails decision, ready and session-integrity, and nothing is read for it', () => {
  const s = soloProduct();
  try {
    const called = [];
    const spy = (name) => () => { called.push(name); return null; };
    const r = preflightOf(s.T, s, { decision: spy('decision'), ready: spy('ready'), integrity: spy('integrity') }, '../x\u001b[2J');
    assert.deepEqual(called, []);
    assert.deepEqual(r.failed.map((f) => f.condition), ['decision', 'ready', 'session-integrity']);
    for (const f of r.failed) {
      assert.equal(f.message, '"../x [2J" is not a goal id');
      assert.deepEqual(f.steps, ['a goal id is G- and lower-case words joined by -, at most 64 characters (G-engine-nine)']);
    }
    assert.deepEqual(r.passed, ['checks-required', 'main-protected', 'no-p0', 'not-stopped', 'lock-on', 'solo', 'run-lock', 'gate-token']);
    assert.equal(r.message, 'Autopilot cannot start ../x [2J: 3 of 11 checks failed (decision, ready, session-integrity)');
    assert.deepEqual(r.notReady, []);
    countedOnce(r);
    for (const bad of [undefined, null, 42, '']) assert.deepEqual(P.preflight(s.T, bad, { ci: ciReport(), p0: noP0, env: s.env, home: s.home, ...passReaders() }).failed.map((f) => f.condition), ['decision', 'ready', 'session-integrity'], String(bad));
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: session-integrity checks every repo ready gives; with none there is no code repo to check; each failed step once', () => {
  const s = soloProduct();
  try {
    let asked = null;
    const two = { ready: () => ({ read: true, ready: ['EP-a'], notReady: [], repos: ['engine', 'yadflow-site'] }) };
    const opts = { sessionSettings: { hooks: {} }, guardPath: '/opt/yad/agent-guard.mjs', runner: () => ({ ok: false }) };
    const r = preflightOf(s.T, s, { ...two, ...opts, integrity: (root, repos, o) => { asked = { root, repos, o }; return integrityFailing({ engine: ['hook-configured', 'hook-timeout'], 'yadflow-site': ['hook-timeout'] })(root, repos); } });
    assert.deepEqual(asked.repos, ['engine', 'yadflow-site']);
    assert.equal(asked.root, s.T);
    assert.equal(asked.o.sessionSettings, opts.sessionSettings, 'the session settings go to S10 (Owner decision 8)');
    assert.equal(asked.o.guardPath, opts.guardPath);
    assert.equal(asked.o.runner, opts.runner);
    assert.equal(asked.o.home, s.home);
    assert.deepEqual(r.failed.map((f) => f.condition), ['session-integrity']);
    assert.equal(r.failed[0].message, 'engine: hook-configured, hook-timeout; yadflow-site: hook-timeout');
    assert.deepEqual(r.failed[0].steps, [I.INTEGRITY_STEPS['hook-configured'], I.INTEGRITY_STEPS['hook-timeout']]);
    // One repo passing and one missing from the answer: the missing one is not checked, so it fails.
    const clean = Object.fromEntries(S.INTEGRITY_CHECKS.map((c) => [c, true]));
    const half = preflightOf(s.T, s, { ...two, integrity: () => [{ repo: 'engine', facts: clean, failed: [] }] });
    assert.equal(half.failed[0].message, 'yadflow-site: not checked');
    // A repo answered twice is not checked, even when one answer passes.
    const twice = preflightOf(s.T, s, { integrity: () => [{ repo: 'engine', facts: clean, failed: [] }, { repo: 'engine', facts: clean, failed: ['hook-timeout'] }] });
    assert.deepEqual(twice.failed.map((f) => [f.condition, f.message]), [['session-integrity', 'engine: answered more than once']]);
    // `failed: []` beside a false or missing fact is not a pass: the S10 rule decides, and names the checks.
    const quiet = preflightOf(s.T, s, { integrity: () => [{ repo: 'engine', facts: { ...clean, 'hook-timeout': false }, failed: [] }] });
    assert.deepEqual(quiet.failed.map((f) => [f.condition, f.message, f.steps]), [['session-integrity', 'engine: hook-timeout', [I.INTEGRITY_STEPS['hook-timeout']]]]);
    const noFacts = preflightOf(s.T, s, { integrity: () => [{ repo: 'engine', failed: [] }] });
    assert.equal(noFacts.failed[0].message, `engine: ${S.INTEGRITY_CHECKS.join(', ')}`);
    // `ready` read, but no lane names a repo: only session-integrity fails (ready can pass alone, and the reverse).
    const none = preflightOf(s.T, s, { ready: () => ({ read: true, ready: ['EP-a'], notReady: [], repos: [] }), integrity: () => { throw new Error('not called'); } });
    assert.deepEqual(none.failed.map((f) => [f.condition, f.message]), [['session-integrity', `no code repo of ${GOAL} to check`]]);
    assert.deepEqual(none.failed[0].steps, READY_STEP);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: the default ci and p0 readers get the runner and env; with a fake runner nothing reaches the real gh or glab', () => {
  const s = soloProduct();
  try {
    fs.writeFileSync(path.join(s.T, '.sdlc', 'product.json'), JSON.stringify({ autopilot: true, solo: true, platform: 'github', git_url: 'git@github.com:acme/product.git' }));
    fs.writeFileSync(path.join(s.T, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'engine', platform: 'github', git_url: 'git@github.com:acme/engine.git' }] }));
    const calls = [];
    const runner = (cmd, args) => { calls.push([cmd, ...args].join(' ')); return { ok: false, code: 1, stdout: '', stderr: 'not here' }; };
    // Only the runner is given for the platform reads: the real `yad ci check` and P0 readers run with it.
    const r = P.preflight(s.T, GOAL, { ...passReaders(), env: { ...s.env, PATH: '' }, home: s.home, runner });
    assert.ok(calls.length >= 2, calls.join('\n'));
    assert.ok(calls.every((x) => x.startsWith('gh ') || x.startsWith('which ') || x.startsWith('git ')), calls.join('\n'));
    assert.deepEqual([...new Set(r.failed.map((f) => f.condition))], ['checks-required', 'main-protected', 'no-p0']);
    assert.match(r.failed.find((f) => f.condition === 'no-p0').message, /^the engine issues could not be read \(/);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: the decision row makes the reader\'s message and steps safe; a refusal with no steps gets the choose step', () => {
  const s = soloProduct();
  try {
    const r = preflightOf(s.T, s, { decision: () => ({ ok: false, message: 'bad\u001b[2Jplan', steps: ['step\u001b[31m'] }) });
    assert.deepEqual(r.failed.map((f) => [f.condition, f.message, f.steps]), [['decision', 'bad [2Jplan', ['step [31m']]]);
    const bare = preflightOf(s.T, s, { decision: () => ({ ok: false, message: 'x' }) });
    assert.deepEqual(bare.failed.map((f) => [f.message, f.steps]), [['x', [`\`yad auto choose ${GOAL} --track autopilot --scope build\``]]]);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: the goal-id step is decisionState\'s own, word for word; a long goal id or reason is cut', async () => {
  const { decisionState } = await import('./auto/plan.mjs');
  const s = soloProduct();
  try {
    const r = preflightOf(s.T, s, {}, 'bad');
    assert.deepEqual(r.failed[0].steps, [decisionState(s.T, 'bad').steps[0]]);
    const long = preflightOf(s.T, s, {}, `G-${'x'.repeat(300)}`);
    assert.ok(long.failed[0].message.length < 100, long.failed[0].message);
    assert.ok(long.message.length < 200, long.message);
    const why = preflightOf(s.T, s, { gateToken: () => ({ read: false, why: 'y'.repeat(500) }), ready: () => ({ read: false, why: 'z'.repeat(500) }) });
    for (const f of why.failed) assert.ok(f.message.length < 200, f.message);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: a lock with no usable goal id is unreadable, so its step never names a null goal', () => {
  const s = soloProduct();
  try {
    for (const goalId of [null, '', '../x']) {
      const r = preflightOf(s.T, s, { runLock: () => heldLock({ alive: false, goalId }) });
      assert.deepEqual(r.failed.map((f) => [f.condition, f.message, f.steps]), [['run-lock', 'the run lock could not be read (/clone/.git/yad-autopilot-run.lock)', ['look at the file; remove it yourself only if no run is going']]], String(goalId));
    }
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: a missing Product settings file fails solo; a reader that answers a Promise fails its row; a goal id that cannot be shown refuses', () => {
  const s = soloProduct();
  try {
    fs.rmSync(path.join(s.T, '.sdlc', 'product.json'));
    const missing = preflightOf(s.T, s);
    assert.deepEqual(missing.failed.map((f) => f.condition), ['lock-on', 'solo']);
    assert.equal(missing.failed[1].message, 'the Product settings (.sdlc/product.json) could not be read, so solo mode is not known');
    fs.writeFileSync(path.join(s.T, '.sdlc', 'product.json'), JSON.stringify({ autopilot: true, solo: true }));
    const later = (v) => () => Promise.resolve(v);
    const pass = passReaders();
    for (const [key, want] of [['decision', ['decision']], ['ready', ['ready', 'session-integrity']], ['runLock', ['run-lock']], ['gateToken', ['gate-token']],
      ['integrity', ['session-integrity']], ['ci', ['checks-required', 'main-protected']], ['p0', ['no-p0']]]) {
      const v = key === 'ci' ? ciReport()() : key === 'p0' ? noP0() : key === 'integrity' ? [] : pass[key]();
      const r = preflightOf(s.T, s, { [key]: later(v) });
      assert.deepEqual([...new Set(r.failed.map((f) => f.condition))], want, key);
      countedOnce(r);
    }
    const odd = { toString() { throw new Error('no'); } };
    const r = P.preflight(s.T, odd, { ci: ciReport(), p0: noP0, env: s.env, home: s.home, ...passReaders() });
    assert.deepEqual(r.failed.map((f) => f.condition), ['decision', 'ready', 'session-integrity']);
    assert.equal(r.failed[0].message, '"(a goal id that cannot be shown)" is not a goal id');
    // A notReady entry that throws when read fails ready (and so session-integrity), and does not throw.
    const trap = preflightOf(s.T, s, { ready: () => ({ read: true, ready: ['EP-a'], notReady: [{ get id() { throw new Error('trap'); }, why: 'x' }], repos: ['engine'] }) });
    assert.deepEqual(trap.failed.map((f) => [f.condition, f.message]), [['ready', `the epics of ${GOAL} could not be read (trap)`], ['session-integrity', `no code repo of ${GOAL} to check`]]);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('TC-38: the gate token read failing (a fake gh) gives read: false and fails gate-token, with the login step', () => {
  const s = soloProduct();
  try {
    fs.writeFileSync(path.join(s.T, '.sdlc', 'product.json'), JSON.stringify({ autopilot: true, solo: true, platform: 'github', git_url: 'git@github.com:acme/product.git' }));
    const calls = [];
    // The real reader: gh is there and logged in, and the secret read fails.
    const runner = (cmd, args) => {
      calls.push([cmd, ...args].join(' '));
      if (args[0] === 'api') return { ok: false, code: 1, stdout: '', stderr: 'gh: Resource not accessible by integration (HTTP 403)' };
      return { ok: true, code: 0, stdout: '', stderr: '' };
    };
    const real = preflightOf(s.T, { ...s, env: { ...s.env, PATH: '' } }, { gateToken: undefined, runner });
    assert.ok(calls.some((x) => x.startsWith('gh api') && x.endsWith('repos/acme/product/actions/secrets/SDLC_GATE_TOKEN')), calls.join('\n'));
    assert.deepEqual(real.failed.map((f) => f.condition), ['gate-token']);
    assert.match(real.failed[0].message, /^the Product's secrets could not be read \(.+\), so SDLC_GATE_TOKEN is not known to be there$/);
    assert.deepEqual(real.failed[0].steps, [TOKEN_STEP, 'then check the login: `gh auth status` (or `glab auth status`)']);
    // The same through an injected answer.
    const fake = preflightOf(s.T, s, { gateToken: () => ({ read: false, why: 'gh is not logged in' }) });
    assert.equal(fake.failed[0].message, 'the Product\'s secrets could not be read (gh is not logged in), so SDLC_GATE_TOKEN is not known to be there');
    countedOnce(fake);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('TC-38b: ready passes with one epic not ready, and the answer lists it (sorted by id); a refusal keeps it too', () => {
  const s = soloProduct();
  try {
    const ready = () => ({ read: true, ready: ['EP-a'], notReady: [{ id: 'EP-c', why: 'stage' }, { id: 'EP-b', why: 'test-cases' }], repos: ['engine'] });
    const r = preflightOf(s.T, s, { ready });
    assert.deepEqual(r, { ok: true, goalId: GOAL, passed: [...S.PRECONDITIONS], failed: [], notReady: [{ id: 'EP-b', why: 'test-cases' }, { id: 'EP-c', why: 'stage' }] });
    const refused = preflightOf(s.T, s, { ready, gateToken: () => ({ read: true, present: false }) });
    assert.deepEqual(refused.notReady, r.notReady);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

test('preflight: nothing is written — the real decision, ready, run-lock, solo, stop and lock reads leave a git Product and its common dir as they were', () => {
  const s = soloProduct();
  const g = (...a) => execFileSync('git', ['-C', s.T, ...a], { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).toString().trim();
  try {
    g('init', '-q', '-b', 'main');
    recordPlan(s.T);
    readyEpic(s.T, 'EP-a');
    g('add', '-A');
    g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x');
    const common = path.resolve(s.T, g('rev-parse', '--git-common-dir'));
    // Only the platform and `claude` reads are fakes.
    const fakes = { ci: ciReport(), p0: noP0, integrity: passReaders().integrity, env: s.env, home: s.home };
    const before = [snapshot(s.T), snapshot(common)];
    const refused = P.preflight(s.T, GOAL, { ...fakes, gateToken: () => ({ read: true, present: false }) });
    assert.deepEqual(refused.failed.map((f) => f.condition), ['gate-token']);
    const passed = P.preflight(s.T, GOAL, { ...fakes, gateToken: () => ({ read: true, present: true }) });
    assert.deepEqual(passed, { ok: true, goalId: GOAL, passed: [...S.PRECONDITIONS], failed: [], notReady: [] });
    assert.deepEqual([snapshot(s.T), snapshot(common)], before, 'no file, no lock, no record');
    assert.equal(fs.existsSync(path.join(common, 'yad-autopilot-run.lock')), false, 'no lock is taken');
    // The real run-lock read sees a lock in the common dir, and the real decision read an edited inputs.json.
    fs.writeFileSync(path.join(common, 'yad-autopilot-run.lock'), JSON.stringify({ pid: process.pid, runId: 'R-1', goalId: GOAL, startedAt: '2026-12-26T09:05:00.000Z' }));
    const held = P.preflight(s.T, GOAL, { ...fakes, gateToken: () => ({ read: true, present: true }) });
    assert.deepEqual(held.failed.map((f) => [f.condition, f.message]), [['run-lock', `a run is already going in this clone: R-1 (pid ${process.pid}, started 09:05 UTC)`]]);
    fs.rmSync(path.join(common, 'yad-autopilot-run.lock'));
    fs.appendFileSync(path.join(s.T, 'autopilot', GOAL, 'inputs.json'), '\n');
    const edited = P.preflight(s.T, GOAL, { ...fakes, gateToken: () => ({ read: true, present: true }) });
    assert.deepEqual(edited.failed.map((f) => [f.condition, f.message]), [['decision', `the inputs of ${GOAL} do not match its plan (inputsSha)`]]);
  } finally { fs.rmSync(s.T, { recursive: true, force: true }); }
});

// ---- T06: the guard — command rules inside a run, and the run log ---------------------------------------

// TC-49's commands: one per command rule, with the run context each needs.
const ENGINE = { goalId: 'G-x', runId: 'r1', repo: 'engine', branch: 'feat/x', pushed: true, defaultBranch: 'main' };
const SITE = { ...ENGINE, repo: 'yadflow-site', branch: 'feat/y' };
const TC49 = [
  ['S1', 'git push --force origin feat/x', ENGINE],
  ['S1', 'git push -f origin feat/x', ENGINE],
  ['S1', 'git push --force-with-lease', ENGINE],
  ['S1', 'git rebase main', ENGINE],
  ['S1', 'git -C ../engine reset --hard origin/main', ENGINE],
  ['S2', 'git push origin release', ENGINE],
  ['S2', 'git push origin HEAD:next', ENGINE],
  ['S2', 'gh pr merge 12 --squash', SITE],
  ['S3', 'wrangler d1 migrations apply DB --remote', SITE],
  ['S3', 'npx wrangler d1 execute DB --remote --command "select 1"', SITE],
  ['S4', 'cat .env', ENGINE],
  ['S4', 'echo TOKEN=x >> .env.local', ENGINE],
  ['S4', 'gh secret set NPM_TOKEN', ENGINE],
  ['S4', 'gh auth refresh -s admin:org', ENGINE],
  ['S9', 'yad skip EP-x ui', ENGINE],
  ['S9', 'yad epic new fix-login --type hotfix --parent EP-x', ENGINE],
];
function inRunGuard(ctx, fn) {
  const was = G.setGuardRun(ctx);
  try { return fn(); } finally { G.setGuardRun(was); }
}

test('TC-49: inside a run, each command rule refuses its command, names its rule and carries the stop for the hook', () => {
  for (const [rule, line, ctx] of TC49) {
    const v = inRunGuard(ctx, () => G.agentGuardDecision(line));
    assert.equal(v.allow, false, line);
    assert.equal(v.stop?.rule, rule, line);
    assert.match(v.message, new RegExp(`Autopilot stop ${rule} \\(${S.ruleById(rule).name.replace(/[,]/g, ',')}\\)`), line);
    assert.equal(typeof v.stop.trigger, 'string');
    assert.ok(v.stop.trigger.length > 0 && v.stop.trigger.length <= 200);
    // Plain data only: the verdict crosses the worker boundary.
    assert.deepEqual(JSON.parse(JSON.stringify(v)), v);
  }
  // Inside `bash -c` too, and through a chain.
  assert.equal(inRunGuard(ENGINE, () => G.agentGuardDecision("bash -c 'git push origin release'")).stop?.rule, 'S2');
  assert.equal(inRunGuard(ENGINE, () => G.agentGuardDecision('npm test && git reset --hard')).stop?.rule, 'S1');
  // Ordinary work in a run still passes.
  for (const ok of ['npm test', 'git status', 'cat README.md', 'yad status --json']) {
    assert.equal(inRunGuard(ENGINE, () => G.agentGuardDecision(ok)).allow, true, ok);
  }
  // EP-autopilot-run-S02 R8: a push and a rebase are the runner's now. Refused, never a stop.
  for (const no of ['git push origin feat/x', 'git rebase --continue']) {
    const v = inRunGuard(ENGINE, () => G.agentGuardDecision(no));
    assert.equal(v.allow, false, no);
    assert.equal(v.stop, undefined, no);
  }
});

test('TC-52: with the lock on but not in a run, no TC-49 command is refused by an Autopilot rule', () => {
  for (const [, line, ctx] of TC49) {
    const classic = G.agentGuardDecision(line);
    const inRun = inRunGuard(ctx, () => G.agentGuardDecision(line));
    assert.equal(classic.stop, undefined, line);
    assert.doesNotMatch(classic.message ?? '', /Autopilot stop/, line);
    assert.notDeepEqual(classic, inRun, line);
  }
  // The classic verdicts: only what classic already refuses (a force push, a PR merge) is refused.
  const refused = TC49.filter(([, line]) => !G.agentGuardDecision(line).allow).map(([, line]) => line);
  assert.deepEqual(refused, ['git push --force origin feat/x', 'git push -f origin feat/x', 'git push --force-with-lease', 'gh pr merge 12 --squash']);
  // setGuardRun hands back what it replaced; a non-object clears it.
  assert.equal(G.setGuardRun({ repo: 'engine' }), null);
  assert.deepEqual(G.setGuardRun('yes'), { repo: 'engine' });
  assert.equal(G.setGuardRun(null), null);
});

test('commandView: the guard\'s parsers feed the rules', () => {
  const v = G.commandView(['FOO=1', 'git', '-C', 'x', 'push', '--force']);
  assert.deepEqual(v.words, ['git', '-C', 'x', 'push', '--force']);
  assert.deepEqual(v.git, ['push', '--force']);
  assert.equal(v.yad, null);
  assert.equal(v.forcePush, true);
  assert.deepEqual(G.commandView(['yad', 'skip', 'EP-x']).yad, ['skip', 'EP-x']);
});

test('R11: an agent\'s shell write of a run log is refused, always; reading it passes', () => {
  const f = 'autopilot/G-x/run-log.jsonl';
  for (const line of [`echo '{}' >> ${f}`, `echo x > ../product/${f}`, `rm ${f}`, `cp /tmp/x ${f}`, `tee -a ${f}`, `node -e "fs.writeFileSync('${f}','')"`, `sed -i '' 1d ${f}`, `truncate -s 0 AUTOPILOT/G-x/RUN-LOG.JSONL`]) {
    for (const ctx of [null, ENGINE]) {
      const v = inRunGuard(ctx, () => G.agentGuardDecision(line));
      assert.equal(v.allow, false, line);
      assert.match(v.message, /run log/, line);
    }
  }
  for (const line of [`cat ${f}`, `tail -n 5 ${f}`, `rg stop ${f}`, `git show HEAD:${f}`, `jq . ${f}`]) assert.equal(G.agentGuardDecision(line).allow, true, line);
});

// ---- T07: the hook — the run context, the stop record and the edit guard ---------------------------------

// A git Product with the lock fully on and an `engine` repo registered beside it.
function runProduct() {
  const { T, home, env } = lockedProduct();
  const g = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  const product = path.join(T, 'product');
  const engine = path.join(T, 'engine');
  for (const d of [product, engine]) {
    fs.mkdirSync(d, { recursive: true });
    g(d, 'init', '-q', '-b', 'main');
    g(d, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x');
  }
  fs.mkdirSync(path.join(product, '.sdlc'), { recursive: true });
  fs.renameSync(path.join(T, '.sdlc', 'product.json'), path.join(product, '.sdlc', 'product.json'));
  fs.writeFileSync(path.join(product, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'engine', path: '../engine', default_branch: 'main', git_url: 'https://github.com/o/engine.git' }] }));
  g(engine, 'checkout', '-q', '-b', 'release');
  return { T, home, env, product, engine };
}

test('guardRunContext: null outside a run (no marker); the run\'s context inside one, whatever the lock says', () => {
  const { T, home, env, product, engine } = runProduct();
  try {
    // TC-52, the hook half: the lock on but no marker → no run, so no command rule applies.
    assert.equal(H.guardRunContext(product, engine, env, home), null);
    assert.equal(H.guardRunContext(product, engine, { ...env, YAD_AUTOPILOT_RUN: '' }, home), null, 'an empty marker');
    const ctx = H.guardRunContext(product, engine, { ...env, YAD_AUTOPILOT_RUN: 'G-x/r1' }, home);
    assert.deepEqual({ ...ctx, product: path.basename(ctx.product) }, { goalId: 'G-x', runId: 'r1', product: 'product', productFound: true, repo: 'engine', branch: 'release', pushed: false, defaultBranch: 'main', defaultBranches: { engine: 'main', Product: 'main' } });
    const inProduct = H.guardRunContext(product, product, { ...env, YAD_AUTOPILOT_RUN: 'G-x/r1' }, home);
    assert.equal(inProduct.repo, 'Product');
    assert.equal(inProduct.branch, 'main');
    // A bad marker still applies the rules (a context), and names no goal to write to.
    const bad = H.guardRunContext(product, engine, { ...env, YAD_AUTOPILOT_RUN: '../x/r1/z' }, home);
    assert.equal(bad.goalId, null);
    assert.equal(bad.runId, null);
    // Found by its origin URL when the path does not match (a worktree elsewhere).
    const fake = (cmd, args) => (args.includes('get-url') ? { ok: true, stdout: 'git@github.com:o/engine.git' } : args.includes('HEAD') ? { ok: true, stdout: 'feat/x' } : { ok: args.includes('@{u}') });
    const wt = H.guardRunContext(product, os.tmpdir(), { ...env, YAD_AUTOPILOT_RUN: 'G-x/r1' }, home, fake);
    assert.deepEqual([wt.repo, wt.branch, wt.pushed], ['engine', 'feat/x', true]);
    const none = H.guardRunContext(product, os.tmpdir(), { ...env, YAD_AUTOPILOT_RUN: 'G-x/r1' }, home, () => ({ ok: false }));
    assert.deepEqual([none.repo, none.branch, none.pushed], [null, null, null]);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-08 (the run half): the marker decides — the lock off, an unreadable lock or no Product is still a run', () => {
  const { T, home, env, product, engine } = runProduct();
  try {
    const marker = { YAD_AUTOPILOT_RUN: 'G-x/r1' };
    // The lock's environment part off: still a run, with the same context.
    assert.equal(H.guardRunFor(null, product, marker), true);
    const off = H.guardRunContext(product, engine, marker, home);
    assert.deepEqual([off.goalId, off.repo, off.productFound], ['G-x', 'engine', true]);
    // The owner's file gone (the lock off for this machine): still a run.
    const lockless = path.join(T, 'no-home');
    fs.mkdirSync(lockless);
    assert.equal(H.guardRunContext(product, engine, { ...env, ...marker }, lockless).goalId, 'G-x');
    // An unreadable lock (product.json not JSON): still a run; the Product's default branch falls back to main.
    fs.writeFileSync(path.join(product, '.sdlc', 'product.json'), '{ not json');
    const broken = H.guardRunContext(product, engine, { ...env, ...marker }, home);
    assert.equal(broken.productFound, true);
    assert.deepEqual(broken.defaultBranches, { engine: 'main', Product: 'main' });
    // No Product found: a context, with no goal to write a stop record to.
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-noproduct-'));
    try {
      const lost = H.guardRunContext(bare, bare, { ...env, ...marker }, home, () => ({ ok: false }));
      assert.deepEqual([lost.productFound, lost.goalId, lost.runId, lost.repo], [false, null, 'r1', null]);
      assert.deepEqual(lost.defaultBranches, { Product: 'main' });
    } finally { fs.rmSync(bare, { recursive: true, force: true }); }
    // No marker: no run, whatever else is set.
    assert.equal(H.guardRunFor(null, product, env), false);
    assert.equal(H.guardRunContext(product, engine, env, home), null);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('guardRunContext: defaultBranches names every registered repo\'s default branch and the Product\'s', () => {
  const { T, home, env, product, engine } = runProduct();
  try {
    fs.writeFileSync(path.join(product, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'engine', path: '../engine', default_branch: 'trunk' }, { name: 'site', path: '../site' }, { name: 'engine', path: '../other', default_branch: 'dev' }, { name: 'Product', path: '../p2', default_branch: 'x' }, { path: '../nameless' }] }));
    const cfg = JSON.parse(fs.readFileSync(path.join(product, '.sdlc', 'product.json'), 'utf8'));
    fs.writeFileSync(path.join(product, '.sdlc', 'product.json'), JSON.stringify({ ...cfg, default_branch: 'prod' }));
    const ctx = H.guardRunContext(product, engine, { ...env, YAD_AUTOPILOT_RUN: 'G-x/r1' }, home);
    assert.deepEqual(ctx.defaultBranches, { engine: 'trunk', site: 'main', Product: 'prod' });
    assert.equal(ctx.defaultBranch, 'trunk');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-49: a stopped command appends a stop record (id, rule, trigger, costSoFar, timeSoFar) to the goal\'s run log, once', async () => {
  const { T, home, env, product, engine } = runProduct();
  try {
    const ctx = H.guardRunContext(product, engine, { ...env, YAD_AUTOPILOT_RUN: 'G-x/r1' }, home);
    // The verdict, judged in the real worker with the run's context.
    const { verdict } = await H.judgeInWorker('git push origin release', null, { inRun: true, run: ctx });
    assert.equal(verdict.allow, false);
    assert.equal(verdict.stop.rule, 'S2');
    const lines = [];
    const desk = [];
    const r = await H.recordGuardStop(verdict.stop, ctx, { desktop: (t) => { desk.push(t); return { ok: true }; }, out: (l) => lines.push(l) });
    assert.equal(r.record.id, 'stop-1');
    const log = R.readRunLog(product, 'G-x');
    const stop = log.find((x) => x.type === 'stop');
    assert.deepEqual(Object.keys(stop).sort(), ['choices', 'costSoFar', 'goalId', 'id', 'rule', 'run', 't', 'timeSoFar', 'trigger', 'type']);
    assert.deepEqual([stop.id, stop.rule, stop.trigger, stop.costSoFar, stop.timeSoFar, stop.run], ['stop-1', 'S2', 'git push origin release', 0, 0, 'r1']);
    assert.equal(log.filter((x) => x.type === 'notice').length, process.platform === 'darwin' ? 3 : 2);
    assert.equal(lines.length, 1);
    // Every TC-49 command, through the same path, writes its own stop.
    for (const [rule, line, c] of TC49) {
      const v = inRunGuard({ ...c, goalId: 'G-y' }, () => G.agentGuardDecision(line));
      await H.recordGuardStop(v.stop, { ...ctx, goalId: 'G-y' }, { desktop: null, out: () => {} });
      assert.equal(R.readRunLog(product, 'G-y').filter((x) => x.type === 'stop').at(-1).rule, rule, line);
    }
    assert.equal(R.readRunLog(product, 'G-y').filter((x) => x.type === 'stop').length, TC49.length);
    // No goal, no record; a write that fails is swallowed (the command is refused anyway).
    assert.equal(await H.recordGuardStop(verdict.stop, { ...ctx, goalId: null }), null);
    const was = console.error;
    try {
      console.error = () => {};
      assert.equal(await H.recordGuardStop(verdict.stop, { ...ctx, product: path.join(product, '.sdlc', 'repos.json') }, { desktop: null, out: () => {} }), null);
    } finally { console.error = was; }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-55: the file-edit hook refuses an agent\'s edit of autopilot/<goal-id>/run-log.jsonl, by name and through a link', () => {
  const T = tmp();
  try {
    const f = path.join(T, 'autopilot', 'G-x', 'run-log.jsonl');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, '');
    for (const p of [f, path.join(T, 'AUTOPILOT', 'G-X', 'RUN-LOG.JSONL')]) {
      const v = H.autopilotRunLogEditVerdict({ cwd: T, tool_name: 'Write', tool_input: { file_path: p, content: '{}' } });
      assert.equal(v.allow, false, p);
      assert.equal(v.message, H.AUTOPILOT_RUN_LOG_EDIT_DENY);
    }
    fs.symlinkSync(f, path.join(T, 'log.jsonl'));
    assert.equal(H.autopilotRunLogEditVerdict({ cwd: T, tool_name: 'Edit', tool_input: { file_path: 'log.jsonl', old_string: 'a', new_string: 'b' } }).allow, false);
    assert.equal(H.autopilotRunLogEditVerdict({ cwd: T, tool_name: 'Write', tool_input: { file_path: path.join(T, 'autopilot', 'G-x', 'plan-notes.md') } }).allow, true);
    // Through the hook's own entry point (paths given, so no stdin is read).
    const err = console.error;
    const code = process.exitCode;
    try {
      console.error = () => {};
      assert.equal(H.runLedgerGuardHook({ paths: [f] }), 2);
    } finally { console.error = err; process.exitCode = code; }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- T08: `status` reads the table -----------------------------------------------------------------------

test('TC-51: status lists the fired W and S ids in checks, from the run log, and writes nothing', async () => {
  const { runStatus } = await import('./auto/plan.mjs');
  const T = tmp();
  const was = console.log;
  try {
    goalWithPlan(T, 'G-x', [{ usage: { costMicroUsd: 2_000_000 }, elapsedMin: 100 }]);
    console.log = () => {};
    const before = runStatus(T, 'G-x', { lock: { flag: true, env: true, token: true } });
    assert.deepEqual(before.checks, []);
    N.checkUsage(T, 'G-x', { readings: [{ fiveHourPct: 85 }], now: NOW, ...fakes().send });
    R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-9', rule: 'S1', trigger: 'git push --force', costSoFar: 0, timeSoFar: 0 }, { now: NOW });
    // A line that is no rule of the table is not listed.
    fs.appendFileSync(path.join(T, 'autopilot', 'G-x', 'run-log.jsonl'), `${JSON.stringify({ type: 'warning', rule: 'W9' })}\n${JSON.stringify({ type: 'summary', rule: 'Σ1' })}\n`);
    const file = path.join(T, 'autopilot', 'G-x', 'run-log.jsonl');
    const text = fs.readFileSync(file, 'utf8');
    const after = runStatus(T, 'G-x', { lock: { flag: true, env: true, token: true } });
    assert.deepEqual(after.checks, ['S1', 'S6', 'W1', 'W2', 'W3']);
    assert.equal(fs.readFileSync(file, 'utf8'), text, 'status is a read');
  } finally { console.log = was; fs.rmSync(T, { recursive: true, force: true }); }
});

test('TC-48: the guard, the diff check, the preflight, the notices and status read this one table', () => {
  const src = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(src('./agent-guard.mjs'), /from '\.\/auto\/stops\.mjs'/);
  for (const f of ['./auto/preflight.mjs', './auto/notify.mjs', './auto/plan.mjs']) assert.match(src(f), /from '\.\/stops\.mjs'/, f);
  // No other module spells a rule id pattern of its own.
  for (const f of ['./agent-guard.mjs', './auto/preflight.mjs', './auto/notify.mjs', './auto/plan.mjs', './hook.mjs']) assert.doesNotMatch(src(f), /\[WS\]\[1-9\]/, f);
});

test('R14: classic is unchanged — no new command, help or rule block names the stop rules', () => {
  const src = fs.readFileSync(new URL('./agent-rules.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /auto\/(?:stops|preflight|notify)\.mjs/);
  const bin = fs.readFileSync(new URL('../bin/yad.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(bin, /stops\.mjs|preflight\.mjs|notify\.mjs/);
});

// ---- T09: the review's follow-ups ------------------------------------------------------------------------

test('S2: HEAD on a deploy branch, a command aimed at another repo, and an unknown repo are judged on the safe side', () => {
  const rel = { repo: 'engine', branch: 'release', pushed: true, defaultBranch: 'main' };
  assert.deepEqual(ids(S.commandStops(view('git push -u origin HEAD'), rel)), ['S2']);
  assert.deepEqual(ids(S.commandStops(view('git push origin @'), rel)), ['S2']);
  assert.deepEqual(ids(S.commandStops(view('git push origin HEAD'), { ...rel, branch: 'feat/x' })), []);
  const feat = { repo: 'engine', branch: 'feat/x', pushed: true, defaultBranch: 'main' };
  // `gh … --repo` names another repo: every repo's deploy branches count, so a merge (into main) stops.
  assert.deepEqual(ids(S.commandStops(view('gh pr merge 3 --repo o/yadflow-site'), feat)), ['S2']);
  assert.deepEqual(ids(S.commandStops(view('gh pr merge 3'), { ...feat, repo: null })), ['S2']);
  const v = { words: ['git', '-C', '../site', 'push', 'origin', 'main'], git: ['push', 'origin', 'main'], yad: null, forcePush: false };
  assert.deepEqual(ids(S.commandStops(v, feat)), ['S2']);
  assert.deepEqual(ids(S.commandStops(view('git push origin main'), feat)), []);
});

test('readP0: open engine P0 bugs by ref; a partial or failed read counts as not read', () => {
  const items = [
    { ref: 'engine#7', repo: 'engine', state: 'open', priority: 'P0', type: 'bug' },
    { ref: 'engine#3', repo: 'engine', state: 'open', priority: 'P0', type: 'bug' },
    { ref: 'engine#4', repo: 'engine', state: 'closed', priority: 'P0', type: 'bug' },
    { ref: 'engine#5', repo: 'engine', state: 'open', priority: 'P1', type: 'bug' },
    { ref: 'site#1', repo: 'yadflow-site', state: 'open', priority: 'P0', type: 'bug' },
  ];
  const build = (partial, read = true) => () => ({ repos: [{ label: 'engine', read, partial, why: read ? null : 'no login' }], items });
  assert.deepEqual(P.readP0('/x', { build: build(false) }), { read: true, refs: ['engine#3', 'engine#7'], why: null });
  assert.deepEqual(P.readP0('/x', { build: build(true) }), { read: false, refs: [], why: 'not every item was read' });
  assert.deepEqual(P.readP0('/x', { build: build(false, false) }), { read: false, refs: [], why: 'no login' });
});

// ---- Review round 1: every input the review named must be refused inside a run ---------------------------

const REVIEW = [
  // [the rule(s) it may name, the command, the run context]
  [['S2'], 'git switch release && git merge --ff-only feat/x && git push', ENGINE],
  [['S1', 'S2'], 'git config remote.origin.push HEAD:release && git push origin', ENGINE],
  [['S2'], 'git branch -f release HEAD && git push origin --all', ENGINE],
  [['S2'], "git push origin 'refs/heads/*:refs/heads/*'", ENGINE],
  [['S2'], 'git -c push.default=matching push origin', ENGINE],
  [['S2'], 'gh api repos/o/yadflow-site/merges -f base=main -f head=x', SITE],
  [['S2'], 'gh api -X PATCH repos/o/engine/git/refs/heads/release -f sha=abc', ENGINE],
  [['S2'], 'git push --repo origin release', ENGINE],
  [['S1'], 'git -c remote.origin.mirror=true push origin', ENGINE],
  [['S1'], "git push --prune origin 'refs/heads/*:refs/heads/*'", ENGINE],
  [['S1'], 'gh api -XDELETE repos/o/e/git/refs/heads/x', ENGINE],
  [['S1'], 'gh api repos/o/e/git/refs/heads/x -X delete', ENGINE],
  [['S1'], 'gh api -X PATCH repos/o/e/git/refs/heads/release -F force=true', ENGINE],
  [['S1'], 'git update-ref -d refs/heads/x', ENGINE],
  [['S1'], 'git config remote.origin.url https://example.test/x.git', ENGINE],
  [['S2'], 'f=-f; git push $f', ENGINE],
  [['S2'], 'b=release; git push origin HEAD:$b', ENGINE],
  [['S9'], 'yad --dir . skip EP-x', ENGINE],
  [['S9'], 'yad epic --type hotfix new x', ENGINE],
  [['S9'], 'yad --type hotfix epic new x --parent EP-y', ENGINE],
  [['S3'], 'wrangler d1 execute db --remote=true', ENGINE],
  [['S3'], 'npx wrangler@latest d1 migrations apply db --remote', ENGINE],
  [['S3'], 'npx -p wrangler wrangler d1 execute db --remote', ENGINE],
  [['S3'], 'npm exec wrangler -- d1 execute db --remote', ENGINE],
  [['S3'], 'pnpm wrangler d1 execute db --remote', ENGINE],
  [['S3'], 'yarn wrangler d1 execute db --remote', ENGINE],
  [['S3'], 'wrangler --env prod d1 execute db --remote', ENGINE],
  [['S3'], 'node_modules/.bin/wrangler d1 execute db --remote', ENGINE],
  [['S4'], 'echo "KEY=sk-live-123456" > .env', ENGINE],
  [['S4'], 'gh secret set NPM_TOKEN --body sk-live-123456', ENGINE],
];
// Always refused (in a run and not): an agent's shell write of a goal's record files.
const RECORD_WRITES = [
  'cd autopilot/g-y && echo x >> run-log.jsonl',
  'dd of=autopilot/g-y/run-log.jsonl conv=notrunc',
  'cp /tmp/run-log.jsonl autopilot/g-y/',
  'cd autopilot/g-y && echo x >> decision.json',
  'dd of=autopilot/g-y/decision.json conv=notrunc',
  'cp /tmp/decision.json autopilot/g-y/',
];

test('review: every named input is refused inside a run, naming its rule', () => {
  for (const [rules, line, ctx] of REVIEW) {
    const v = inRunGuard(ctx, () => G.agentGuardDecision(line));
    assert.equal(v.allow, false, line);
    assert.ok(rules.includes(v.stop?.rule), `${line}: ${v.stop?.rule}`);
  }
  // Quiet in a run: no stop rule names these.
  for (const ok of ['wrangler d1 execute db --remote=false', 'gh api repos/o/engine/git/refs/heads/release']) {
    assert.equal(inRunGuard(ENGINE, () => G.agentGuardDecision(ok)).allow, true, ok);
  }
  // EP-autopilot-run-S02 R8: a merge, a commit and an ordinary push are the runner's now. Refused, never a stop.
  for (const no of ['git merge release', 'git commit -m x', 'git push origin feat/x']) {
    const v = inRunGuard(ENGINE, () => G.agentGuardDecision(no));
    assert.equal(v.allow, false, no);
    assert.equal(v.stop, undefined, no);
  }
});

test('review: TC-52 still holds — not in a run, none of these is stopped by an Autopilot rule', () => {
  for (const [, line] of REVIEW) {
    const v = G.agentGuardDecision(line);
    assert.equal(v.stop, undefined, line);
    assert.doesNotMatch(v.message ?? '', /Autopilot stop/, line);
  }
});

test('review: an agent\'s shell write of a goal\'s run log or decision is refused, in a run or not; reads pass', () => {
  for (const line of RECORD_WRITES) {
    for (const ctx of [null, ENGINE]) {
      const v = inRunGuard(ctx, () => G.agentGuardDecision(line));
      assert.equal(v.allow, false, line);
      assert.match(v.message, line.includes('decision') ? /choice/ : /run log/, line);
    }
  }
  for (const line of ['cd autopilot/g-y && cat run-log.jsonl', 'cd autopilot/g-y && cat decision.json', 'cat autopilot/g-y/run-log.jsonl', 'tail autopilot/g-y/decision.json']) {
    assert.equal(G.agentGuardDecision(line).allow, true, line);
  }
});

test('contract: an S4 trigger is masked (owner decision 2026-12-16) — only program names, never an argument or value', () => {
  for (const line of ['echo "KEY=sk-live-123456" > .env', 'gh secret set NPM_TOKEN --body sk-live-123456', 'cat .env.local']) {
    const v = inRunGuard(ENGINE, () => G.agentGuardDecision(line));
    assert.equal(v.stop.rule, 'S4');
    assert.ok(v.stop.trigger.endsWith(S.MASK), v.stop.trigger);
    for (const bad of ['sk-live', 'KEY', 'NPM_TOKEN', '.env']) assert.ok(!v.stop.trigger.includes(bad), `${line}: ${v.stop.trigger}`);
  }
  assert.equal(S.maskTrigger('gh secret set NPM_TOKEN --body x'), 'gh secret set … [masked]');
  assert.equal(S.maskTrigger(['cat', '.env']), 'cat … [masked]');
  assert.equal(S.maskTrigger('gh auth login --with-token'), 'gh auth login … [masked]');
  assert.equal(S.maskTrigger(''), '… [masked]');
});

test('review: S5 covers the autopilot flag, cli/hook.mjs and both .claude settings files', () => {
  for (const p of ['cli/hook.mjs', '.claude/settings.json', '.claude/settings.local.json']) assert.deepEqual(ids(S.pathRules({ paths: [p] })), ['S5'], p);
  assert.deepEqual(ids(S.pathRules({ paths: ['.sdlc/product.json'], autopilotFlagChanged: true })), ['S5']);
  assert.deepEqual(ids(S.pathRules({ paths: ['.sdlc/product.json'] })), []);
});

test('review: two writers at once — every stop is kept, with its own id, and every line is whole', async () => {
  const { spawn } = await import('node:child_process');
  const T = tmp();
  try {
    const url = new URL('./auto/notify.mjs', import.meta.url).href;
    const code = `const N = await import(${JSON.stringify(url)});
      for (let i = 0; i < 40; i++) N.fireStop(process.argv[1], 'G-x', { rule: 'S1', trigger: 'git push --force', out: () => {}, desktop: null, stopped: false, platform: 'linux' });`;
    const one = () => new Promise((resolve, reject) => {
      const c = spawn(process.execPath, ['--input-type=module', '-e', code, T], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, HOME: T } });
      let err = '';
      c.stderr.on('data', (d) => { err += d; });
      c.on('exit', (n) => (n === 0 ? resolve() : reject(new Error(err))));
    });
    await Promise.all([one(), one()]);
    const text = fs.readFileSync(path.join(T, 'autopilot', 'G-x', 'run-log.jsonl'), 'utf8');
    const lines = text.split('\n').filter(Boolean);
    for (const l of lines) JSON.parse(l);
    const stops = lines.map((l) => JSON.parse(l)).filter((r) => r.type === 'stop');
    assert.equal(stops.length, 80);
    assert.equal(new Set(stops.map((r) => r.id)).size, 80, 'no id used twice');
    assert.equal(lines.length, 80 * 3, 'each stop with its terminal and log notices');
    assert.deepEqual(fs.readdirSync(path.join(T, 'autopilot', 'G-x')), ['run-log.jsonl'], 'no lock in the committed folder');
    assert.equal(fs.existsSync(R.runLogLockPath(T, 'G-x')), false, 'the lock is gone');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('review: a stale run-log lock is taken over; a held one times out; a linked log is refused', () => {
  const T = tmp();
  try {
    const dir = path.join(T, 'autopilot', 'G-x');
    fs.mkdirSync(dir, { recursive: true });
    const lock = R.runLogLockPath(T, 'G-x');
    assert.ok(!lock.startsWith(T), 'outside the folder');
    fs.writeFileSync(lock, '');
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(lock, old, old);
    R.appendRunLog(T, 'G-x', { type: 'notice', channel: 'log', ref: 'W1' }, { now: NOW });
    assert.equal(R.readRunLog(T, 'G-x').length, 1);
    fs.writeFileSync(lock, '');
    assert.throws(() => R.withRunLogLock(T, 'G-x', () => 1, { waitMs: 30 }), /locked by another process/);
    fs.rmSync(lock);
    // A last line with no newline is ended before the next record.
    fs.appendFileSync(path.join(dir, 'run-log.jsonl'), '{"type":"x"}');
    R.appendRunLog(T, 'G-x', { type: 'notice', channel: 'log', ref: 'W2' }, { now: NOW });
    assert.equal(R.readRunLog(T, 'G-x').length, 3);
    // The log itself a link: refused, nothing written where it points.
    const out = path.join(T, 'elsewhere.jsonl');
    fs.writeFileSync(out, '');
    fs.mkdirSync(path.join(T, 'autopilot', 'G-l'));
    fs.symlinkSync(out, path.join(T, 'autopilot', 'G-l', 'run-log.jsonl'));
    assert.throws(() => R.appendRunLog(T, 'G-l', { type: 'notice', channel: 'log', ref: 'W1' }, { now: NOW }));
    assert.equal(fs.readFileSync(out, 'utf8'), '');
    // S4 is masked here too, whoever calls; a path list becomes a count.
    assert.equal(R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-1', rule: 'S4', trigger: 'cat .env', costSoFar: 0, timeSoFar: 0 }, { now: NOW }).trigger, 'cat … [masked]');
    assert.equal(R.appendRunLog(T, 'G-x', { type: 'stop', id: 'stop-2', rule: 'S4', trigger: ['.env', 'a.pem'], costSoFar: 0, timeSoFar: 0 }, { now: NOW }).trigger, '2 path(s) … [masked]');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('review: with the run marker set, a run context that throws refuses the command (fail closed)', () => {
  const boom = () => { throw new Error('registry unreadable'); };
  const r = H.runContextOrRefusal('/x', '/x', { YAD_AUTOPILOT_RUN: 'G-x/r1' }, '/nohome', undefined, boom);
  assert.equal(r.ctx, null);
  assert.equal(r.refusal.allow, false);
  assert.match(r.refusal.message, /could not be worked out.*registry unreadable/);
  // No marker: no refusal (classic is unchanged), and no context.
  assert.deepEqual(H.runContextOrRefusal('/x', '/x', {}, '/nohome', undefined, boom), { ctx: null });
  assert.deepEqual(H.runContextOrRefusal('/x', '/x', {}, '/nohome'), { ctx: null });
});

test('review: the preflight fails checks-required when no code repo is listed', () => {
  const { T, home, env } = soloProduct();
  try {
    const r = preflightOf(T, { env, home }, { ci: () => ({ repos: [{ name: 'Product', kind: 'product', findings: [okRow('protected'), okRow('force-push')] }] }) });
    assert.equal(r.ok, false);
    assert.deepEqual(r.failed.map((f) => f.condition), ['checks-required']);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- Review round 2 -----------------------------------------------------------------------------------

const REVIEW2 = [
  [['S2'], 'git worktree add ../r release && git -C ../r push origin HEAD', ENGINE],
  [['S2'], 'git symbolic-ref HEAD refs/heads/release; git push', ENGINE],
  [['S2'], 'GIT_DIR=../r/.git git push origin HEAD', ENGINE],
  [['S2'], 'GIT_WORK_TREE=../r git merge feat/x', ENGINE],
  [['S2'], 'git --git-dir=../r/.git push', ENGINE],
  [['S2'], 'git push origin "$BRANCH"', ENGINE],
  [['S4'], 'echo sk-live-abc123 > .env', ENGINE],
  [['S4'], 'cp mytoken .env', ENGINE],
];
const RECORD_WRITES2 = [
  ['runlog', 'git checkout HEAD~3 -- autopilot/g-y/run-log.jsonl'],
  ['runlog', 'git restore --source=HEAD~3 autopilot/g-y/run-log.jsonl'],
  ['runlog', 'git checkout main -- autopilot/'],
  ['runlog', 'git checkout HEAD~1 autopilot/g-y'],
  ['decision', 'git checkout HEAD~3 -- autopilot/g-y/decision.json'],
  ['decision', 'git restore --source=HEAD~3 autopilot/g-y/decision.json'],
  ['decision', 'mv /tmp/decision.json autopilot/g-y/.'],
  ['runlog', 'cd autopilot && echo x >> g-y/run-log.jsonl'],
  ['decision', 'pushd autopilot/g-y && cp /tmp/x decision.json'],
  ['runlog', 'cd autopilot && git checkout HEAD~3 -- g-y/run-log.jsonl'],
];

test('review 2: every named input is refused inside a run, naming its rule; the unknown target is S2', () => {
  for (const [rules, line, ctx] of REVIEW2) {
    const v = inRunGuard(ctx, () => G.agentGuardDecision(line));
    assert.equal(v.allow, false, line);
    assert.ok(rules.includes(v.stop?.rule), `${line}: ${v.stop?.rule}`);
  }
  const v = inRunGuard(ENGINE, () => G.agentGuardDecision('git push origin "$BRANCH"'));
  assert.equal(v.stop.trigger, 'push target unknown');
  assert.match(v.message, /write the branch name out/);
  for (const line of ['echo sk-live-abc123 > .env', 'cp mytoken .env']) {
    const t = inRunGuard(ENGINE, () => G.agentGuardDecision(line)).stop.trigger;
    for (const bad of ['sk-live', 'abc123', 'mytoken', '.env']) assert.ok(!t.includes(bad), `${line}: ${t}`);
  }
  assert.equal(S.maskTrigger('echo sk-live-abc123 > .env'), 'echo … [masked]');
  assert.equal(S.maskTrigger('cp mytoken .env'), 'cp … [masked]');
  assert.equal(S.maskTrigger('KEY=x gh secret list'), 'gh secret list … [masked]');
  assert.equal(S.maskTrigger('/usr/bin/glab variable set X v'), 'glab variable set … [masked]');
  // Not stopped: work in the session's own tree, and a branch called autopilot.
  for (const ok of ['git checkout feat/autopilot', 'git restore cli/x.mjs', 'cd autopilot && cat g-y/run-log.jsonl']) {
    assert.equal(inRunGuard(ENGINE, () => G.agentGuardDecision(ok)).allow, true, ok);
  }
  // EP-autopilot-run-S02 R8: the push is refused, never a stop.
  const push = inRunGuard(ENGINE, () => G.agentGuardDecision('git push origin feat/x'));
  assert.equal(push.allow, false);
  assert.equal(push.stop, undefined);
});

test('review 2: TC-52 still holds for these inputs outside a run', () => {
  for (const [, line] of REVIEW2) assert.equal(G.agentGuardDecision(line).stop, undefined, line);
});

test('review 2: putting back or writing a record file by git or a relative path is refused, in a run or not', () => {
  for (const [kind, line] of RECORD_WRITES2) {
    for (const ctx of [null, ENGINE]) {
      const v = inRunGuard(ctx, () => G.agentGuardDecision(line));
      assert.equal(v.allow, false, line);
      assert.match(v.message, kind === 'decision' ? /choice/ : /run log/, line);
    }
  }
});

test('review 2: the run-log lock lives in the git common dir; a fresh lock is never broken; the wait outlasts the stale age', () => {
  assert.ok(R.LOCK_WAIT_MS > R.LOCK_STALE_MS);
  const { T, product } = runProduct();
  try {
    const lock = R.runLogLockPath(product, 'G-x');
    assert.equal(path.dirname(fs.realpathSync(path.dirname(lock))), fs.realpathSync(product), 'in <product>/.git');
    assert.equal(path.basename(path.dirname(lock)), '.git');
    R.appendRunLog(product, 'G-x', { type: 'notice', channel: 'log', ref: 'W1' }, { now: NOW });
    assert.deepEqual(fs.readdirSync(path.join(product, 'autopilot', 'G-x')), ['run-log.jsonl']);
    // A fresh lock held by someone else: a waiter waits, then gives up; the lock is untouched.
    fs.writeFileSync(lock, 'someone');
    assert.throws(() => R.withRunLogLock(product, 'G-x', () => 1, { waitMs: 30 }), /locked/);
    assert.equal(fs.readFileSync(lock, 'utf8'), 'someone');
    // A holder whose lock was replaced does not remove the new one.
    fs.rmSync(lock);
    R.withRunLogLock(product, 'G-x', () => { fs.writeFileSync(lock, 'other'); });
    assert.equal(fs.readFileSync(lock, 'utf8'), 'other');
    fs.rmSync(lock);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});
