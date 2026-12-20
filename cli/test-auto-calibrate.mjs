// EP-autopilot-S04: the calibration, the plan limit and the sampler step (TC-23 to TC-28).
// Every case runs with its own temp HOME and fixtures; no case reads this machine's real logs, status line or
// platform login.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_PLATFORM_READ = '0';
process.env.YAD_CAPTURE = '0';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yad-auto-cal-'));
const put = (p, text) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

// ---- T01: the plan limit (TC-26, TC-27) -------------------------------------------------------------------

const lim = await import('./auto/limits.mjs');
const H = 3600000;
const NOW = Date.parse('2026-12-15T12:00:00Z');
const WEEK_RESETS = '2026-12-18T00:00:00Z';
const FIVE_RESETS = '2026-12-15T14:00:00Z';
const reading = (minutesAgo, weekPct, fiveHourPct, more = {}) => JSON.stringify({
  t: new Date(NOW - minutesAgo * 60000).toISOString(), weekPct, fiveHourPct, weekResetsAt: WEEK_RESETS, fiveHourResetsAt: FIVE_RESETS, ...more,
});

test('limits: TC-26 — the median p_7 = 40% and S_7 = 12,000,000 µ$ give C_week = 30,000,000 µ$; the 5-hour window the same way', () => {
  const home = tmp();
  try {
    // Five recent readings: medians 40% (week) and 25% (5 hours); an older window's readings are not recent.
    put(lim.samplesPath(home), [
      reading(60 * 24 * 9, 90, 90, { weekResetsAt: '2026-12-11T00:00:00Z', fiveHourResetsAt: '2026-12-06T00:00:00Z' }),
      reading(50, 38, 20), reading(40, 39, 22), reading(30, 40, 25), reading(20, 41, 27), reading(10, 42, 30),
    ].join('\n') + '\n');
    const got = lim.readLimits({ home, spendMicroUsd: { week: 12000000, fiveHour: 3000000 }, now: NOW });
    assert.deepEqual(got.samples, { found: true, readings: 6, bad: 0 });
    const l = got.limits;
    assert.equal(l.weeklyCapacityMicroUsd.value, 30000000);
    assert.equal(l.weeklyCapacityMicroUsd.status, 'derived');
    assert.match(l.weeklyCapacityMicroUsd.source, /low-side/);
    assert.equal(l.fiveHourCapacityMicroUsd.value, 12000000);
    assert.deepEqual(l.details, { week: { usedPermille: 400, spendMicroUsd: 12000000, readings: 5 }, fiveHour: { usedPermille: 250, spendMicroUsd: 3000000, readings: 5 } });
    for (const v of [l.weeklyCapacityMicroUsd.value, l.fiveHourCapacityMicroUsd.value, ...Object.values(l.details.week), ...Object.values(l.details.fiveHour)]) assert.ok(Number.isSafeInteger(v), String(v));
    // Labelled as a low-side estimate.
    assert.equal(l.lowSide, true);
    assert.match(l.note, /low-side/);
    assert.match(l.note, /other devices/);
    assert.match(l.note, /chat/);
    assert.equal(l.codex.value, lim.NA);
    // Where S_7 and S_5h start.
    assert.deepEqual(lim.windowStarts(lim.readSamples(home).readings), { weekSince: Date.parse(WEEK_RESETS) - 7 * 24 * H, fiveHourSince: Date.parse(FIVE_RESETS) - 5 * H });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('limits: the capacities pass the model\'s own checks (S02 reads them as inputs: not-available test, then cap > 0)', () => {
  // S02's model.mjs: an input is not available when it is NA, or its status is not-available, or its value is
  // missing; else its value is read, and the limit share needs `weekCap > 0 && fiveCap > 0`.
  const isNotAvailable = (f) => f == null || f === lim.NA || (typeof f === 'object' && 'status' in f && (f.status === 'not-available' || f.value == null || f.value === lim.NA));
  const raw = (f) => (f && typeof f === 'object' && 'value' in f ? f.value : f);
  const rs = lim.parseSamples(reading(5, 40, 25)).readings;
  const l = lim.planLimits({ readings: rs, spendMicroUsd: { week: 12000000, fiveHour: 3000000 }, now: NOW });
  const resources = { weeklyCapacityMicroUsd: l.weeklyCapacityMicroUsd, fiveHourCapacityMicroUsd: l.fiveHourCapacityMicroUsd };
  for (const k of Object.keys(resources)) {
    assert.equal(isNotAvailable(resources[k]), false, k);
    assert.ok(Number.isSafeInteger(raw(resources[k])) && raw(resources[k]) > 0, k);
    assert.deepEqual(Object.keys(resources[k]).sort(), ['source', 'status', 'value']);
  }
  const none = lim.planLimits({ readings: [], spendMicroUsd: { week: 1, fiveHour: 1 }, now: NOW });
  assert.equal(isNotAvailable(none.weeklyCapacityMicroUsd), true);
  assert.equal(isNotAvailable(none.fiveHourCapacityMicroUsd), true);
  assert.equal(Object.hasOwn(lim, 'limitShares'), false, 'the model owns the share');
});

test('limits: whole numbers on odd inputs — a fractional percent, epoch-second times; no resetsAt', () => {
  const { readings, bad } = lim.parseSamples([
    JSON.stringify({ t: Math.floor(NOW / 1000), weekPct: 33.3, fiveHourPct: 7, weekResetsAt: Math.floor(Date.parse(WEEK_RESETS) / 1000), fiveHourResetsAt: FIVE_RESETS }),
  ].join('\n'));
  assert.equal(bad, 0);
  const l = lim.planLimits({ readings, spendMicroUsd: { week: 1000000, fiveHour: 7 }, now: NOW });
  assert.equal(l.details.week.usedPermille, 333);
  assert.equal(l.weeklyCapacityMicroUsd.value, Math.floor(1000000 * 1000 / 333));
  assert.equal(l.fiveHourCapacityMicroUsd.value, 100);
  // No resetsAt: the readings within the window's length of the newest count.
  const bare = lim.parseSamples([
    JSON.stringify({ t: NOW - 6 * H, weekPct: 10, fiveHourPct: 50 }),
    JSON.stringify({ t: NOW - 1 * H, weekPct: 20, fiveHourPct: 10 }),
  ].join('\n')).readings;
  const b = lim.planLimits({ readings: bare, spendMicroUsd: { week: 100, fiveHour: 100 }, now: NOW });
  assert.equal(b.details.week.readings, 2);
  assert.equal(b.details.fiveHour.readings, 1);
  assert.deepEqual(lim.windowStarts(bare), { weekSince: null, fiveHourSince: null });
});

test('limits: each window is judged on its own — one over 100% is held to 100, a bad one does not drop the other', () => {
  const { readings, bad } = lim.parseSamples([
    reading(10, 140, 25),
    reading(5, 'x', 30),
    reading(4, 40, -1),
  ].join('\n'));
  assert.equal(bad, 0);
  assert.deepEqual(readings.map((r) => [r.weekPct, r.fiveHourPct]), [[100, 25], [null, 30], [40, null]]);
  const l = lim.planLimits({ readings, spendMicroUsd: { week: 1000, fiveHour: 1000 }, now: NOW });
  assert.equal(l.details.week.readings, 2);
  assert.equal(l.details.week.usedPermille, 400);
  assert.equal(l.details.fiveHour.readings, 2);
  assert.equal(l.details.fiveHour.usedPermille, 250);
  // Over 100% alone: the window reads 100% (1000‰), so C = S.
  const over = lim.planLimits({ readings: lim.parseSamples(reading(1, 150, 120)).readings, spendMicroUsd: { week: 5000, fiveHour: 700 }, now: NOW });
  assert.equal(over.weeklyCapacityMicroUsd.value, 5000);
  assert.equal(over.fiveHourCapacityMicroUsd.value, 700);
});

test('limits: TC-27 — no file, an empty file, only malformed lines: "not available"; Codex is always "not available"', () => {
  const home = tmp();
  try {
    const cases = {
      'no file': null,
      'an empty file': '',
      'only malformed lines': ['{ not json', '[]', 'null', '{"t":"2026-12-15T11:00:00Z"}', '{"t":"nope","weekPct":4,"fiveHourPct":4}',
        '{"t":"2026-12-15T11:00:00Z","weekPct":-3,"fiveHourPct":"4"}', '{"t":"2026-12-15T11:00:00Z","weekPct":"40","fiveHourPct":null}'].join('\n'),
    };
    for (const [name, text] of Object.entries(cases)) {
      fs.rmSync(lim.samplesPath(home), { force: true });
      if (text !== null) put(lim.samplesPath(home), text);
      const got = lim.readLimits({ home, spendMicroUsd: { week: 12000000, fiveHour: 3000000 }, now: NOW });
      assert.equal(got.samples.found, text !== null, name);
      for (const k of ['weeklyCapacityMicroUsd', 'fiveHourCapacityMicroUsd']) {
        assert.equal(got.limits[k].value, lim.NA, `${name} ${k}`);
        assert.equal(got.limits[k].status, 'not-available', `${name} ${k}`);
      }
      assert.deepEqual(got.limits.details, { week: null, fiveHour: null }, name);
      assert.equal(got.limits.codex.value, lim.NA, name);
      assert.equal(got.limits.lowSide, true, name);
    }
    assert.equal(lim.parseSamples(cases['only malformed lines']).bad, 7);
    // Readings present: Codex is still "not available".
    put(lim.samplesPath(home), reading(5, 40, 25));
    const got = lim.readLimits({ home, spendMicroUsd: { week: 12000000, fiveHour: 3000000 }, now: NOW });
    assert.equal(got.limits.weeklyCapacityMicroUsd.status, 'derived');
    assert.equal(got.limits.codex.value, lim.NA);
    assert.equal(got.limits.codex.status, 'not-available');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('limits: an expired window, a 0% reading, a missing spend, a folder in the file\'s place: "not available"; readLimits uses the clock by default', () => {
  const rs = lim.parseSamples(reading(5, 40, 25)).readings;
  // The 5-hour window reset before now; the week has not.
  const later = Date.parse(FIVE_RESETS) + 1;
  const l = lim.planLimits({ readings: rs, spendMicroUsd: { week: 100, fiveHour: 100 }, now: later });
  assert.equal(l.fiveHourCapacityMicroUsd.value, lim.NA);
  assert.notEqual(l.weeklyCapacityMicroUsd.value, lim.NA);
  // No resetsAt and the newest reading older than the window.
  const old = lim.parseSamples(JSON.stringify({ t: NOW - 6 * H, weekPct: 5, fiveHourPct: 5 })).readings;
  assert.equal(lim.planLimits({ readings: old, spendMicroUsd: { week: 1, fiveHour: 1 }, now: NOW }).fiveHourCapacityMicroUsd.value, lim.NA);
  const zero = lim.parseSamples(reading(5, 0, 0)).readings;
  assert.equal(lim.planLimits({ readings: zero, spendMicroUsd: { week: 100, fiveHour: 100 }, now: NOW }).weeklyCapacityMicroUsd.value, lim.NA);
  // A spend so small the capacity would round to 0.
  assert.equal(lim.planLimits({ readings: rs, spendMicroUsd: { week: 0, fiveHour: 0 }, now: NOW }).weeklyCapacityMicroUsd.value, lim.NA);
  for (const spend of [undefined, null, 1.5, -1, '100']) {
    assert.equal(lim.planLimits({ readings: rs, spendMicroUsd: { week: spend, fiveHour: spend }, now: NOW }).weeklyCapacityMicroUsd.value, lim.NA, String(spend));
  }
  assert.equal(lim.planLimits().weeklyCapacityMicroUsd.value, lim.NA);
  // Without `now`, the clock decides: these windows ended in 2020, so they never count.
  const ended = lim.parseSamples(JSON.stringify({ t: '2020-01-01T00:00:00Z', weekPct: 40, fiveHourPct: 25, weekResetsAt: '2020-01-05T00:00:00Z', fiveHourResetsAt: '2020-01-01T03:00:00Z' })).readings;
  const byClock = lim.planLimits({ readings: ended, spendMicroUsd: { week: 100, fiveHour: 100 } });
  assert.equal(byClock.weeklyCapacityMicroUsd.value, lim.NA);
  assert.equal(byClock.fiveHourCapacityMicroUsd.value, lim.NA);
  const home = tmp();
  try {
    put(lim.samplesPath(home), `${JSON.stringify({ t: '2020-01-01T00:00:00Z', weekPct: 40, fiveHourPct: 25, weekResetsAt: '2020-01-05T00:00:00Z', fiveHourResetsAt: '2020-01-01T03:00:00Z' })}\n`);
    assert.equal(lim.readLimits({ home, spendMicroUsd: { week: 100, fiveHour: 100 } }).limits.weeklyCapacityMicroUsd.value, lim.NA);
    fs.rmSync(lim.samplesPath(home));
    fs.mkdirSync(lim.samplesPath(home), { recursive: true });
    assert.deepEqual(lim.readSamples(home), { found: false, readings: [], bad: 0 });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
  assert.equal(lim.toMs(''), null);
  assert.equal(lim.toMs(-5), null);
  assert.equal(lim.toMs({}), null);
});

test('limits: only the end of a big samples file is read (a cut first line is not counted as bad)', () => {
  const home = tmp();
  try {
    // About 2 MB of old readings, then the five newest.
    const filler = JSON.stringify({ t: '2026-01-01T00:00:00Z', weekPct: 99, fiveHourPct: 99, weekResetsAt: '2026-01-05T00:00:00Z', fiveHourResetsAt: '2026-01-01T03:00:00Z', pad: 'x'.repeat(100) });
    const lines = Array.from({ length: 2000000 / filler.length }, () => filler);
    lines.push(reading(50, 38, 20), reading(40, 39, 22), reading(30, 40, 25), reading(20, 41, 27), reading(10, 42, 30));
    put(lim.samplesPath(home), `${lines.join('\n')}\n`);
    assert.ok(fs.statSync(lim.samplesPath(home)).size > 1900000);
    const t0 = process.hrtime.bigint();
    const s = lim.readSamples(home);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(s.readings.length * filler.length < lim.TAIL_BYTES + 1000, `read ${s.readings.length} readings`);
    assert.ok(s.readings.length < lines.length);
    assert.equal(s.bad, 0);
    assert.ok(ms < 1000, `${ms} ms`);
    const l = lim.planLimits({ readings: s.readings, spendMicroUsd: { week: 12000000, fiveHour: 3000000 }, now: NOW });
    assert.equal(l.weeklyCapacityMicroUsd.value, 30000000);
    // A small file is read whole.
    put(lim.samplesPath(home), `${reading(5, 40, 25)}\n`);
    assert.equal(lim.readSamples(home).readings.length, 1);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

// ---- T02: the calibration (TC-24, TC-25, and the measures of TC-23) ------------------------------------------

const cal = await import('./auto/calibrate.mjs');
const { default: ZLIB } = await import('node:zlib');

// The text no output may hold (TC-24): a person's name, a file path, a prompt and a fake secret.
const LEAKS = Object.freeze({
  name: 'Jane Q Doe',
  login: 'janeqdoe-login',
  path: '/Users/janeqdoe/private/notes.txt',
  prompt: 'PLEASE-REFACTOR-THE-BILLING-MODULE-NOW',
  secret: 'sk-ant-FAKE0123456789SECRETVALUE',
  title: 'Fix the invoice rounding for Jane Q Doe',
  branch: 'jane-private-branch',
});
const day = (d, hm = '10:00') => `2026-11-${d}T${hm}:00Z`;
// A merged GitHub PR as a node of the GraphQL `pullRequests` answer, with the text fields the read must never keep
// (a real answer holds only what the query asks for; the fake holds more, so a read that kept them would show).
const ghPr = (n, branch, created, merged, { adds = 0, dels = 0, files = 0, commits = [], base = 'main' } = {}) => ({
  number: n, headRefName: branch, baseRefName: base, createdAt: created, mergedAt: merged, additions: adds, deletions: dels, changedFiles: files,
  title: LEAKS.title, body: `${LEAKS.prompt} ${LEAKS.secret} ${LEAKS.path}`, author: { login: LEAKS.login, name: LEAKS.name },
  commits: { nodes: commits.map((d) => ({ commit: { committedDate: d, authoredDate: d, messageHeadline: LEAKS.prompt,
    authors: { nodes: [{ name: LEAKS.name, email: 'jane@example.com', user: { login: LEAKS.login } }] } } })) },
});
// The `gh api graphql` call's `-f key=value` fields.
const ghFields = (args) => Object.fromEntries(args.flatMap((a, i) => (args[i - 1] === '-f' ? [[a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]] : [])));
// GitHub's answer to one page: 50 PRs from the cursor on (`c<index>`), and the cursor of the next page; an unknown
// cursor fails as a bad request would.
const ghAnswer = (rows, cursor) => {
  const from = cursor === undefined ? 0 : /^c\d+$/.test(cursor) ? Number(cursor.slice(1)) : -1;
  if (from < 0 || from > rows.length) return { ok: false, stdout: '', stderr: 'HTTP 400: bad cursor' };
  const next = from + 50;
  return { ok: true, stdout: JSON.stringify({ data: { repository: { pullRequests: { nodes: rows.slice(from, next),
    pageInfo: { hasNextPage: next < rows.length, endCursor: next < rows.length ? `c${next}` : null } } } } }), stderr: '' };
};
// The real refusal of 2026-12-20, as gh gives it for `gh pr list --json …,commits`.
const REFUSED = 'By the time this query traverses to the authors connection, it is requesting up to 1,000,000 possible nodes which exceeds the maximum limit of 500,000.';
const ENGINE_PRS = [
  ghPr(1, 'feat/EP-x-S01-T01-lock', day(20), day(20, '11:00'), { adds: 10, dels: 5, files: 2, commits: [day(20, '09:30')] }),
  ghPr(2, 'fix/EP-x-S01-T02-more', day(20), day(20, '12:00'), { adds: 100, files: 4, commits: [day(20, '09:00'), day(20, '10:30')] }),
  ghPr(3, 'feat/EP-x-S02-T01', day(20), day(20, '10:10'), { adds: 1, dels: 1, files: 1, commits: [day(20, '08:00')] }),
  ghPr(4, 'dependabot/npm/left-pad-2', day(21), day(21, '14:00'), { adds: 3, files: 1 }),
  ghPr(5, LEAKS.branch, day(21), day(21, '15:00'), { adds: 7, files: 1 }),
];
const PRODUCT_PRS = [
  ghPr(10, 'review/EP-x/epic', day(20, '09:00'), day(20, '09:05'), { commits: [day(20, '08:50')] }),
  ghPr(11, 'review/EP-x/stories', day(20, '09:00'), day(20, '09:20'), { commits: [day(20, '08:00'), day(20, '09:10')] }),
  ghPr(12, `review/EP-x/${LEAKS.branch}`, day(20, '09:00'), day(20, '09:30')),
];

// A Product with one connected repo, a ledger, and a home with session logs.
function project() {
  const T = tmp();
  const root = path.join(T, 'product');
  const engine = path.join(T, 'engine');
  const home = path.join(T, 'home');
  put(path.join(root, '.sdlc', 'product.json'), JSON.stringify({ name: 'Orchard', platform: 'github', git_url: 'https://github.com/acme/orchard-product.git' }));
  put(path.join(root, '.sdlc', 'repos.json'), JSON.stringify({ repos: [
    { name: 'engine', path: '../engine', git_url: 'https://github.com/acme/orchard-engine.git', platform: 'github', default_branch: 'main' },
    { name: '../bad name', path: '../nowhere', git_url: 'https://github.com/acme/nope.git', platform: 'github' },
  ] }));
  fs.mkdirSync(path.join(engine, '.git'), { recursive: true });
  // The ledger: one chore epic with closings, stories, ships and trust runs.
  const ep = path.join(root, 'epics', 'EP-x');
  put(path.join(ep, '.sdlc', 'state.json'), JSON.stringify({ epicId: 'EP-x', createdAt: '2026-11-01', type: 'chore', steps: [
    { id: 'epic', status: 'done', closed: { by: LEAKS.login, date: '2026-11-01', note: LEAKS.prompt } },
    { id: 'epic-review', status: 'done', closed: { by: LEAKS.name, date: '2026-11-03', mergedBy: LEAKS.login } },
    { id: 'stories', status: 'done', closed: { by: LEAKS.login, date: '2026-11-03' } },
    { id: LEAKS.branch, status: 'done', closed: { by: LEAKS.login, date: '2026-11-04' } },
    { id: 'stories-review', status: 'todo' },
  ] }));
  put(path.join(ep, 'stories', 'EP-x-S01.md'), `# ${LEAKS.title}\n`);
  put(path.join(ep, 'stories', 'EP-x-S02.md'), `# ${LEAKS.prompt}\n`);
  const ship = (story, task) => put(path.join(ep, '.sdlc', 'build-log', `${story}-${task}-engine.json`), JSON.stringify({ story, task, repo: 'engine', author: LEAKS.login, branch: LEAKS.branch }));
  ship('EP-x-S01', 'T01'); ship('EP-x-S01', 'T02'); ship('EP-x-S02', 'T01');
  const trust = (uid, step, verdict) => put(path.join(ep, '.sdlc', 'trust-log', `EP-x-S01-engine-${step}-${uid}.json`), JSON.stringify({ story: 'EP-x-S01', repo: 'engine', step, uid, verdict, note: LEAKS.prompt }));
  trust('a1', 'implement', 'approved-unchanged'); trust('a2', 'implement', 'approved-unchanged'); trust('a3', 'implement', 'rejected');
  trust('a4', 'checks', 'approved-with-edits'); trust('a5', LEAKS.branch, 'rejected');
  // Claude Code: this project's folder (and a worktree of the engine), and another project's that must not count.
  const claude = (folder, file, rows) => put(path.join(home, '.claude', 'projects', folder, file), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const said = { type: 'user', cwd: root, message: { role: 'user', content: `${LEAKS.prompt} ${LEAKS.secret} ${LEAKS.path}` } };
  const msg = (id, t, u, model = 'claude-opus-5-5', cwd = root) => ({ type: 'assistant', timestamp: t, cwd, gitBranch: LEAKS.branch, message: { id, model, content: [{ type: 'text', text: LEAKS.secret }], usage: u } });
  const u = { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 50 };
  claude(cal.folderKey(fs.realpathSync(root)), 's1.jsonl', [said, msg('m1', day(20), u), msg('m1', day(20), u), msg('m2', day(20, '11:00'), u)]);
  claude(`${cal.folderKey(fs.realpathSync(engine))}-wt-S04`, 's2.jsonl', [msg('m3', day(21), { ...u, output_tokens: 200 }, 'claude-fable', path.join(`${engine}-wt`, 'S04'))]);
  claude('-Users-someone-else-project', 's3.jsonl', [msg('m9', day(20), { ...u, output_tokens: 999999 })]);
  // Codex: one session in the project, one elsewhere.
  const codex = (rel, cwd, total) => put(path.join(home, '.codex', rel), [
    { type: 'session_meta', payload: { cwd, instructions: LEAKS.prompt } },
    { type: 'response_item', payload: { type: 'message', content: [{ text: `${LEAKS.secret} ${LEAKS.name}` }] } },
    { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1, reasoning_output_tokens: 0 } } } },
    { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: total } } },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n');
  codex('sessions/2026/11/20/rollout-a.jsonl', root, { input_tokens: 1000, cached_input_tokens: 800, output_tokens: 50, reasoning_output_tokens: 20 });
  codex('archived_sessions/rollout-b.jsonl', path.join(T, 'elsewhere'), { input_tokens: 5, cached_input_tokens: 5, output_tokens: 5, reasoning_output_tokens: 5 });
  return { T, root, engine, home, done: () => fs.rmSync(T, { recursive: true, force: true }) };
}

// A platform and git that answer from the fixtures: `gh` logged in, the two repos' merged PRs, two release tags.
function fakeRunner(calls = []) {
  return (cmd, args) => {
    calls.push([cmd, ...args]);
    if (cmd === 'which' || cmd === 'where') return { ok: true, stdout: `/bin/${args[0]}`, stderr: '' };
    if (cmd === 'gh' && args[0] === 'auth') return { ok: true, stdout: '', stderr: '' };
    if (cmd === 'gh' && args.includes('graphql')) {
      const f = ghFields(args);
      const repo = args[args.indexOf('--hostname') + 1] === 'github.com' ? `${f.owner}/${f.name}` : null;
      const rows = repo === 'acme/orchard-engine' ? ENGINE_PRS : repo === 'acme/orchard-product' ? PRODUCT_PRS : null;
      return rows ? ghAnswer(rows, f.cursor) : { ok: false, stdout: '', stderr: `HTTP 404 for ${LEAKS.path}` };
    }
    if (cmd === 'git' && args.includes('for-each-ref')) return { ok: true, stdout: `${day(20, '13:00')}\n${day(21, '13:00')}\n`, stderr: '' };
    return { ok: false, stdout: '', stderr: 'unexpected' };
  };
}
const NOW_CAL = Date.parse('2026-12-15T09:00:00Z');

test('calibrate: every measure from the fixtures — PR times, review gates, deploy wait, ledger closings, trust verdicts, tokens', () => {
  const p = project();
  try {
    const calls = [];
    const r = cal.calibrate(p.root, { sessions: true, home: p.home, env: {}, runner: fakeRunner(calls), now: NOW_CAL });
    const c = r.calibration;
    assert.equal(c.calibrationVersion, 1);
    assert.equal(c.createdAt, '2026-12-15T09:00:00.000Z');
    assert.deepEqual(c.build_task_prs.engine, {
      prs: 3, work_before_pr_min: { n: 3, p10: 30, p50: 60, p90: 120 }, pr_open_to_merge_min: { n: 3, p10: 10, p50: 60, p90: 120 },
      rework_after_pr_permille: 333, rework_sample: 3, lines_changed: { n: 3, p10: 2, p50: 15, p90: 100 }, files_changed: { n: 3, p10: 1, p50: 2, p90: 4 },
    });
    assert.deepEqual(c.shape_review_gates, {
      epic: { n: 1, p10: 5, p50: 5, p90: 5, rework_after_pr_permille: 0, rework_sample: 1 },
      stories: { n: 1, p10: 20, p50: 20, p90: 20, rework_after_pr_permille: 1000, rework_sample: 1 },
    });
    // Merges to main at 11:00, 12:00 and 10:10 → the 13:00 tag; the next day's merges have no later tag.
    assert.deepEqual(c.deploy, { merge_to_release_min: { n: 3, p10: 60, p50: 120, p90: 170 }, release_interval_min: { n: 1, p10: 1440, p50: 1440, p90: 1440 }, releases: 2 });
    assert.deepEqual(c.ledger_closings, { epic: { n: 1, p10: 0, p50: 0, p90: 0 }, 'epic-review': { n: 1, p10: 2, p50: 2, p90: 2 }, stories: { n: 1, p10: 0, p50: 0, p90: 0 } });
    assert.deepEqual(c.build_trust_verdicts, {
      checks: { edited: 1, rejected: 0, rework_permille: 1000, runs: 1, unchanged: 0 },
      implement: { edited: 0, rejected: 1, rework_permille: 333, runs: 3, unchanged: 2 },
    });
    assert.deepEqual(c.reference_class_reported_chore, { epics: 1, stories_per_epic: { n: 1, p10: 2, p50: 2, p90: 2 }, tasks_per_story: { n: 2, p10: 1, p50: 1, p90: 2 } });
    // November: 2 + 3 + 1 merged PRs (the dependabot one left out); this project's three messages, once each.
    assert.deepEqual(c.tokens.monthly, [{ month: '2026-11', merged_prs_excluding_dependabot: 7, sessions: 2,
      per_merged_pr: { cacheRead: Math.floor(3000 / 7), cacheWrite: Math.floor(300 / 7), input: Math.floor(30 / 7), output: Math.floor(300 / 7) } }]);
    assert.equal(c.tokens.claude_sessions.sessions, 2);
    // The token fields carry the model's names (S02): Claude {input, cacheWrite, cacheRead, output}; Codex
    // {input, cachedInput, output, reasoning}.
    assert.deepEqual(Object.keys(c.tokens.claude_sessions).sort(), ['cacheRead', 'cacheWrite', 'input', 'output', 'sessions']);
    assert.deepEqual(c.tokens.claude_sessions.output, { n: 2, p10: 100, p50: 100, p90: 200 });
    assert.deepEqual(c.tokens.claude_sessions.cacheRead, { n: 2, p10: 1000, p50: 1000, p90: 2000 });
    assert.deepEqual(c.tokens.codex_sessions, { sessions: 1, input: { n: 1, p10: 1000, p50: 1000, p90: 1000 }, cachedInput: { n: 1, p10: 800, p50: 800, p90: 800 },
      output: { n: 1, p10: 50, p50: 50, p90: 50 }, reasoning: { n: 1, p10: 20, p50: 20, p90: 20 } });
    assert.deepEqual(r.sources, [
      { name: 'platform-prs', read: true, n: 8 }, { name: 'ledger-closings', read: true, n: 4 }, { name: 'trust-logs', read: true, n: 4 },
      { name: 'release-tags', read: true, n: 2 }, { name: 'claude-code-sessions', read: true, n: 2 }, { name: 'codex-sessions', read: true, n: 1 },
    ]);
    assert.deepEqual(r.sources.map((s) => s.name), cal.SOURCE_NAMES);
    assert.equal(r.sessionLogs, 'read');
    assert.equal(c.sessionLogs, 'read');
    assert.deepEqual(r.warnings, []);
    // The platform was asked for numbers, dates and branches only, one page for each repo.
    const asked = calls.filter((x) => x[0] === 'gh' && x.includes('graphql'));
    assert.equal(asked.length, 2);
    for (const a of asked) assert.doesNotMatch(ghFields(a.slice(1)).query, /\b(authors?|title|body|message\w*)\b/);
    // The same inputs give the same file.
    assert.deepEqual(cal.calibrate(p.root, { sessions: true, home: p.home, env: {}, runner: fakeRunner(), now: NOW_CAL }).calibration, c);
    // Every quantile leaf is `{n, p10, p50, p90}` of whole numbers or "not available".
    const walk = (v) => {
      if (typeof v === 'number') assert.ok(Number.isSafeInteger(v), String(v));
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(c);
  } finally { p.done(); }
});

test('calibrate: TC-24 — names, a path, a prompt and a fake secret in the PR data, the ledger and the session logs reach neither the file nor the answer', () => {
  const p = project();
  try {
    const r = cal.calibrate(p.root, { sessions: true, home: p.home, env: {}, runner: fakeRunner(), now: NOW_CAL });
    const file = cal.writeCalibration(p.root, r.calibration);
    assert.equal(file, 'autopilot/calibration.json');
    const text = fs.readFileSync(path.join(p.root, 'autopilot', 'calibration.json'), 'utf8');
    const all = `${text}\n${JSON.stringify(r)}`;
    for (const [what, s] of Object.entries(LEAKS)) assert.equal(all.includes(s), false, `${what} leaked`);
    for (const s of ['janeqdoe', 'jane@example.com', 'Jane', p.T, p.home, 'acme', 'orchard', '/Users/', '.claude', '.codex', 'sk-']) assert.equal(all.includes(s), false, `${s} leaked`);
    // A failing read names the repo and a fixed word, never the platform's own error text.
    const bad = cal.calibrate(p.root, { sessions: false, home: p.home, env: {}, runner: (cmd, args) => (cmd === 'gh' && args.includes('graphql') ? { ok: false, stdout: '', stderr: `HTTP 500 ${LEAKS.path}` } : fakeRunner()(cmd, args)), now: NOW_CAL });
    assert.ok(bad.warnings.some((w) => /^platform-prs: the PRs of engine not read \(other\)$/.test(w)), bad.warnings.join('\n'));
    assert.equal(JSON.stringify(bad).includes(LEAKS.path), false);
  } finally { p.done(); }
});

// ---- EP-autopilot-live-fixes-S01: the GitHub read is a paged GraphQL query under GitHub's node limit ---------------

// A runner whose `gh api graphql` answers come from `answer(fields, args)`; everything else from the fixtures.
const ghRunner = (answer, calls = []) => (cmd, args) => {
  if (cmd === 'gh' && args.includes('graphql')) { calls.push(args); return answer(ghFields(args), args); }
  return fakeRunner()(cmd, args);
};
const ENGINE = { platform: 'github', gitUrl: 'https://github.com/acme/orchard-engine.git' };
const taskPr = (i, opts = {}) => ghPr(i, `feat/EP-x-S01-T0${(i % 9) + 1}`, day(20), day(20, '11:00'), { adds: 1, files: 1, commits: [day(20, '09:00')], ...opts });

test('calibrate: the GraphQL query asks for no author and no text, 50 PRs and 100 commits a page, on the repo\'s host', () => {
  const calls = [];
  const r = cal.readMergedPrs(ENGINE, { runner: ghRunner((f) => ghAnswer(ENGINE_PRS, f.cursor), calls), env: {} });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  const [args] = calls;
  assert.deepEqual(args.slice(0, 4), ['api', '--hostname', 'github.com', 'graphql']);
  const f = ghFields(args);
  assert.deepEqual(Object.keys(f).sort(), ['name', 'owner', 'query'], 'the first page sends no cursor');
  assert.deepEqual([f.owner, f.name], ['acme', 'orchard-engine']);
  assert.doesNotMatch(f.query, /\bauthors?\b/);
  assert.doesNotMatch(f.query, /\b(title|body|bodyText|message\w*|login|email)\b/);
  assert.deepEqual(f.query.match(/\b(first|last):\s*\d+/g), ['first:50', 'first:100']);
  for (const k of ['number', 'createdAt', 'mergedAt', 'headRefName', 'baseRefName', 'additions', 'deletions', 'changedFiles', 'committedDate',
    'hasNextPage', 'endCursor']) assert.match(f.query, new RegExp(`\\b${k}\\b`), k);
  assert.match(f.query, /states:\s*MERGED/);
});

test('calibrate: every page is read, in order, up to 1,000 PRs; the PRs come out as before', () => {
  const rows = Array.from({ length: 60 }, (_, i) => taskPr(i + 1, { adds: i, dels: 1, files: 2 }));
  const calls = [];
  const r = cal.readMergedPrs(ENGINE, { runner: ghRunner((f) => ghAnswer(rows, f.cursor), calls), env: {} });
  assert.equal(r.ok, true);
  assert.deepEqual(calls.map((a) => ghFields(a).cursor), [undefined, 'c50']);
  assert.equal(r.prs.length, 60);
  assert.deepEqual(r.prs[59], { createdAt: Date.parse(day(20)), mergedAt: Date.parse(day(20, '11:00')), branch: 'feat/EP-x-S01-T07', base: 'main',
    size: 60, files: 2, commitDates: [Date.parse(day(20, '09:00'))] });
  // The cap: 1,060 merged PRs are 20 pages of 50, and the read stops at 1,000.
  const many = Array.from({ length: 1060 }, (_, i) => taskPr(i + 1));
  const capped = [];
  const c = cal.readMergedPrs(ENGINE, { runner: ghRunner((f) => ghAnswer(many, f.cursor), capped), env: {} });
  assert.equal(c.prs.length, 1000);
  assert.equal(capped.length, 20);
  // A next page with no cursor is an answer yad cannot read, never a short list.
  const noCursor = () => ({ ok: true, stdout: JSON.stringify({ data: { repository: { pullRequests: { nodes: rows.slice(0, 50), pageInfo: { hasNextPage: true, endCursor: null } } } } }), stderr: '' });
  assert.deepEqual(cal.readMergedPrs(ENGINE, { runner: ghRunner(noCursor), env: {} }), { ok: false, kind: 'unreadable' });
});

test('calibrate: a PR with more than 100 commits keeps the 100 dates it read and still counts', () => {
  const p = project();
  try {
    // GitHub gives the oldest 100 of 150 commits, all from before the PR opened (the newer 50 are not read).
    const dates = Array.from({ length: 100 }, (_, i) => `2026-11-19T${String(i % 24).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00Z`);
    const big = [ghPr(7, 'feat/EP-x-S03-T01-big', day(20), day(20, '11:00'), { adds: 5000, files: 80, commits: dates })];
    const runner = ghRunner((f) => ghAnswer(f.name === 'orchard-engine' ? big : PRODUCT_PRS, f.cursor));
    assert.equal(cal.readMergedPrs(ENGINE, { runner, env: {} }).prs[0].commitDates.length, 100);
    const e = cal.calibrate(p.root, { sessions: false, home: p.home, env: {}, runner, now: NOW_CAL }).calibration.build_task_prs.engine;
    assert.equal(e.prs, 1);
    // The earliest read commit is 2026-11-19 00:00, 34 hours before the PR opened; none read came after it.
    assert.deepEqual(e.work_before_pr_min, { n: 1, p10: 2040, p50: 2040, p90: 2040 });
    assert.equal(e.rework_after_pr_permille, 0);
    assert.equal(e.rework_sample, 1);
  } finally { p.done(); }
});

test('calibrate: a refused query (GitHub\'s node limit, 2026-12-20) is "not read (refused)", never guessed and never quoted', () => {
  const errors = JSON.stringify({ errors: [{ type: 'MAX_NODE_LIMIT_EXCEEDED', message: `${REFUSED} ${LEAKS.path}` }] });
  const refusals = {
    'gh exits 1 and prints the errors': () => ({ ok: false, stdout: errors, stderr: `GraphQL: ${REFUSED} ${LEAKS.path}` }),
    'gh exits 1 with the message only': () => ({ ok: false, stdout: '', stderr: `GraphQL: ${REFUSED} ${LEAKS.path}` }),
    'errors beside partial data, exit 0': (f) => ({ ok: true, stdout: JSON.stringify({ ...JSON.parse(ghAnswer(ENGINE_PRS, f.cursor).stdout), ...JSON.parse(errors) }), stderr: '' }),
  };
  const p = project();
  try {
    for (const [how, answer] of Object.entries(refusals)) {
      assert.deepEqual(cal.readMergedPrs(ENGINE, { runner: ghRunner(answer), env: {} }), { ok: false, kind: 'refused' }, how);
      const r = cal.calibrate(p.root, { sessions: false, home: p.home, env: {}, runner: ghRunner(answer), now: NOW_CAL });
      assert.ok(r.warnings.includes('platform-prs: the PRs of engine not read (refused)'), `${how}\n${r.warnings.join('\n')}`);
      assert.ok(r.warnings.includes('platform-prs: the Product\'s PRs not read (refused)'), how);
      assert.deepEqual(r.sources[0], { name: 'platform-prs', read: false, n: 0 }, how);
      for (const k of ['build_task_prs', 'shape_review_gates']) assert.equal(r.calibration[k], lim.NA, `${how}: ${k}`);
      assert.equal(r.calibration.deploy.merge_to_release_min, lim.NA, how);
      const all = JSON.stringify(r);
      for (const s of ['500,000', 'MAX_NODE', LEAKS.path]) assert.equal(all.includes(s), false, `${how}: ${s} leaked`);
    }
    // A failure on a later page fails the whole read: no partial list is kept.
    const rows = Array.from({ length: 60 }, (_, i) => taskPr(i + 1));
    const late = (f) => (f.cursor ? refusals['gh exits 1 and prints the errors']() : ghAnswer(rows, f.cursor));
    assert.deepEqual(cal.readMergedPrs(ENGINE, { runner: ghRunner(late), env: {} }), { ok: false, kind: 'refused' });
    // A command that failed with no GraphQL answer is still `other`.
    assert.deepEqual(cal.readMergedPrs(ENGINE, { runner: ghRunner(() => ({ ok: false, stdout: '', stderr: 'HTTP 502' })), env: {} }), { ok: false, kind: 'other' });
  } finally { p.done(); }
});

test('calibrate: TC-25 — with the lock off (sessions: false) no session log is opened; with it on they are', () => {
  const p = project();
  try {
    const opened = [];
    const spy = {
      readDir: (d) => { opened.push(d); return cal.FS_IO.readDir(d); },
      readFile: (f) => { opened.push(f); return cal.FS_IO.readFile(f); },
    };
    const off = cal.calibrate(p.root, { sessions: false, home: p.home, env: {}, runner: fakeRunner(), now: NOW_CAL, io: spy });
    assert.deepEqual(opened, []);
    assert.equal(off.sessionLogs, 'none-found');
    assert.equal(off.calibration.tokens.monthly, cal.quant([]));
    assert.equal(off.calibration.tokens.codex_sessions, lim.NA);
    assert.deepEqual(off.sources.slice(4), [{ name: 'claude-code-sessions', read: false, n: 0 }, { name: 'codex-sessions', read: false, n: 0 }]);
    // The real fs is never touched for logs either: unreadable files with the lock off change nothing.
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      const f = path.join(p.home, '.codex', 'sessions', '2026', '11', '20', 'rollout-a.jsonl');
      fs.chmodSync(f, 0o000);
      try { assert.equal(cal.calibrate(p.root, { sessions: false, home: p.home, env: {}, runner: fakeRunner(), now: NOW_CAL }).sessionLogs, 'none-found'); } finally { fs.chmodSync(f, 0o644); }
    }
    const on = cal.calibrate(p.root, { sessions: true, home: p.home, env: {}, runner: fakeRunner(), now: NOW_CAL, io: spy });
    assert.ok(opened.some((x) => x.includes(`${path.sep}.claude${path.sep}`)));
    assert.ok(opened.some((x) => x.includes(`${path.sep}.codex${path.sep}`)));
    assert.equal(on.sessionLogs, 'read');
  } finally { p.done(); }
});

test('calibrate: nothing to read — reads off, no repos, no ledger, no logs: every measure "not available", sessionLogs none-found', () => {
  const T = tmp();
  try {
    const root = path.join(T, 'product');
    put(path.join(root, '.sdlc', 'product.json'), JSON.stringify({ name: 'Empty' }));
    const r = cal.calibrate(root, { sessions: true, home: path.join(T, 'home'), env: { YAD_PLATFORM_READ: '0' }, now: NOW_CAL });
    const c = r.calibration;
    for (const k of ['build_task_prs', 'shape_review_gates', 'deploy']) assert.equal(c[k], lim.NA, k);
    assert.deepEqual(c.tokens, { monthly: lim.NA, claude_sessions: lim.NA, codex_sessions: lim.NA });
    assert.deepEqual(c.reference_class_reported_chore, { epics: 0, stories_per_epic: lim.NA, tasks_per_story: lim.NA });
    assert.equal(r.sessionLogs, 'none-found');
    assert.ok(r.sources.every((s) => s.read === false && s.n === 0), JSON.stringify(r.sources));
    assert.ok(r.warnings.some((w) => /Product's PRs not read \(no-platform\)/.test(w)));
    // Platform reads turned off.
    const p = project();
    try {
      const off = cal.calibrate(p.root, { sessions: false, home: p.home, env: { YAD_PLATFORM_READ: '0' }, runner: fakeRunner(), now: NOW_CAL });
      assert.equal(off.sources[0].read, false);
      assert.ok(off.warnings.includes('platform-prs: the PRs of engine not read (off)'));
      assert.equal(off.calibration.build_task_prs, lim.NA);
    } finally { p.done(); }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('calibrate: GitLab merge requests, pages and unreadable answers; a compressed Codex archive', () => {
  const page = (n, start) => Array.from({ length: n }, (_, i) => ({ iid: start + i, title: LEAKS.title, author: { username: LEAKS.login }, source_branch: `feat/EP-g-S01-T0${(i % 9) + 1}`,
    target_branch: 'main', created_at: day(20), merged_at: day(20, '10:30') }));
  const T = tmp();
  try {
    const root = path.join(T, 'product');
    put(path.join(root, '.sdlc', 'product.json'), JSON.stringify({ name: 'G', platform: 'gitlab', git_url: 'https://gitlab.com/acme/g-product.git' }));
    put(path.join(root, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'svc', path: '../svc', git_url: 'https://gitlab.com/acme/svc.git', platform: 'gitlab' }] }));
    const runner = (cmd, args) => {
      if (cmd === 'which' || cmd === 'where') return { ok: true, stdout: '', stderr: '' };
      if (cmd === 'glab' && args[0] === 'auth') return { ok: true, stdout: '', stderr: '' };
      const at = args[3] || '';
      if (at.includes('g-product')) return { ok: true, stdout: '{"not":"a list"}', stderr: '' };
      if (at.endsWith('&page=1')) return { ok: true, stdout: JSON.stringify(page(100, 1)), stderr: '' };
      if (at.endsWith('&page=2')) return { ok: true, stdout: JSON.stringify([...page(2, 101), null, { merged_at: 'never' }]), stderr: '' };
      return { ok: false, stdout: '', stderr: '' };
    };
    const r = cal.calibrate(root, { sessions: false, home: path.join(T, 'home'), env: {}, runner, now: NOW_CAL });
    assert.equal(r.calibration.build_task_prs.svc.prs, 102);
    assert.deepEqual(r.calibration.build_task_prs.svc.pr_open_to_merge_min, { n: 102, p10: 30, p50: 30, p90: 30 });
    assert.equal(r.calibration.build_task_prs.svc.lines_changed, lim.NA);
    assert.equal(r.calibration.build_task_prs.svc.rework_after_pr_permille, lim.NA);
    assert.ok(r.warnings.includes('platform-prs: the Product\'s PRs not read (unreadable)'), r.warnings.join('\n'));
    // A .zst archive: read where Node can decompress it, else skipped and said.
    const home = path.join(T, 'home');
    const body = [{ type: 'session_meta', payload: { cwd: root } }, { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 7, cached_input_tokens: 1, output_tokens: 2, reasoning_output_tokens: 0 } } } }]
      .map((x) => JSON.stringify(x)).join('\n');
    const zlib = ZLIB;
    const zst = typeof zlib.zstdCompressSync === 'function' ? zlib.zstdCompressSync(Buffer.from(body)) : Buffer.from('not zstd');
    put(path.join(home, '.codex', 'archived_sessions', 'rollout-z.jsonl.zst'), zst);
    put(path.join(home, '.codex', 'archived_sessions', 'rollout-broken.jsonl.zst'), 'not zstd at all');
    const z = cal.calibrate(root, { sessions: true, home, env: {}, runner, now: NOW_CAL });
    assert.ok(z.warnings.some((w) => /^codex-sessions: \d compressed Codex archive\(s\) could not be read without a dependency/.test(w)), z.warnings.join('\n'));
    if (typeof zlib.zstdDecompressSync === 'function') assert.equal(z.calibration.tokens.codex_sessions.input.p50, 7);
    else assert.equal(z.calibration.tokens.codex_sessions, lim.NA);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('claudeTokensSince: this machine\'s Claude Code tokens per model since a time, across its projects', () => {
  const p = project();
  try {
    // Since 09:00 on the 20th: every project's messages, each once (m1 is in the log twice).
    assert.deepEqual(cal.claudeTokensSince(p.home, Date.parse(day(20, '09:00'))), {
      'claude-fable': { cacheRead: 1000, cacheWrite: 100, input: 10, output: 200 },
      'claude-opus-5-5': { cacheRead: 3000, cacheWrite: 300, input: 30, output: 50 + 50 + 999999 },
    });
    // Since 10:30: m2 and m3 only.
    assert.deepEqual(cal.claudeTokensSince(p.home, Date.parse(day(20, '10:30')))['claude-opus-5-5'], { cacheRead: 1000, cacheWrite: 100, input: 10, output: 50 });
    assert.deepEqual(cal.claudeTokensSince(p.home, NaN), {});
    assert.deepEqual(cal.claudeTokensSince(path.join(p.T, 'nobody'), 0), {});
  } finally { p.done(); }
});

// ---- T03: `yad auto calibrate` through the CLI (TC-23) ----------------------------------------------------------

const { spawnSync, execFileSync } = await import('node:child_process');
const YAD = new URL('../bin/yad.mjs', import.meta.url).pathname;
const { tokenPath } = await import('./auto/lock.mjs');
const { runAuto } = await import('./auto.mjs');

// PATH holds only node, git, `which` (yad asks it where gh is) and a fake `gh` that answers the GraphQL read from the fixtures.
function fakeBin(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(dir, 'node'));
  for (const tool of ['git', 'which']) fs.symlinkSync(execFileSync('which', [tool], { encoding: 'utf8' }).trim(), path.join(dir, tool));
  put(path.join(dir, 'engine-prs.json'), ghAnswer(ENGINE_PRS).stdout);
  put(path.join(dir, 'product-prs.json'), ghAnswer(PRODUCT_PRS).stdout);
  put(path.join(dir, 'gh'), `#!/bin/sh
case "$1" in
  auth) exit 0 ;;
  api) for a in "$@"; do case "$a" in
        name=orchard-engine) /bin/cat '${path.join(dir, 'engine-prs.json')}'; exit 0 ;;
        name=orchard-product) /bin/cat '${path.join(dir, 'product-prs.json')}'; exit 0 ;;
      esac; done; exit 1 ;;
esac
exit 1
`);
  fs.chmodSync(path.join(dir, 'gh'), 0o755);
  return dir;
}
function yadIn(p, args, env = {}) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^YAD_AUTOPILOT|^YAD_PLATFORM_READ$/.test(k)));
  const r = spawnSync(process.execPath, [YAD, ...args], { cwd: p.root, encoding: 'utf8', env: { ...clean, HOME: p.home, USERPROFILE: p.home, NO_COLOR: '1', ...env } });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const lockOn = (p) => {
  const f = path.join(p.root, '.sdlc', 'product.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), autopilot: true }));
  put(tokenPath(p.home), '');
};

test('yad auto calibrate: TC-23 — lock on, fixture PRs, ledger, tags and session logs: calibration.json and the answer', { skip: process.platform === 'win32' && 'the fake gh is a shell script' }, () => {
  const p = project();
  try {
    lockOn(p);
    execFileSync('git', ['init', '-q', p.root]);
    // The engine: a real repo with two release tags at known times.
    fs.rmSync(p.engine, { recursive: true, force: true });
    execFileSync('git', ['init', '-q', '-b', 'main', p.engine]);
    const at = (d) => ({ ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: d, GIT_COMMITTER_DATE: d, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
    for (const [tag, d] of [['v1.0.0', day(20, '13:00')], ['v1.1.0', day(21, '13:00')]]) {
      execFileSync('git', ['-C', p.engine, 'commit', '-q', '--allow-empty', '--no-gpg-sign', '-m', tag], { env: at(d) });
      execFileSync('git', ['-C', p.engine, 'tag', tag], { env: at(d) });
    }
    const bin = fakeBin(path.join(p.T, 'bin'));
    const r = yadIn(p, ['auto', 'calibrate', '--json'], { YAD_AUTOPILOT: '1', PATH: bin });
    assert.equal(r.status, 0, r.err + r.out);
    const a = JSON.parse(r.out);
    assert.equal(a.ok, true);
    assert.equal(a.command, 'auto calibrate');
    assert.equal(a.calibrationVersion, 1);
    assert.equal(a.path, 'autopilot/calibration.json');
    assert.equal(a.sessionLogs, 'read');
    assert.deepEqual(a.sources.map((s) => s.name), cal.SOURCE_NAMES);
    for (const s of a.sources) { assert.equal(s.read, true, s.name); assert.ok(Number.isSafeInteger(s.n) && s.n > 0, s.name); assert.deepEqual(Object.keys(s).sort(), ['n', 'name', 'read']); }
    const file = JSON.parse(fs.readFileSync(path.join(p.root, 'autopilot', 'calibration.json'), 'utf8'));
    assert.equal(file.calibrationVersion, 1);
    assert.ok(Number.isFinite(Date.parse(file.createdAt)));
    assert.deepEqual(file.build_task_prs.engine.pr_open_to_merge_min, { n: 3, p10: 10, p50: 60, p90: 120 });
    assert.deepEqual(file.deploy.merge_to_release_min, { n: 3, p10: 60, p50: 120, p90: 170 });
    assert.equal(file.deploy.releases, 2);
    assert.deepEqual(file.sources, a.sources);
    // Aggregates only, in the file and the answer (TC-24 through the CLI).
    for (const [what, s] of Object.entries(LEAKS)) assert.equal(`${r.out}${JSON.stringify(file)}`.includes(s), false, what);
    // In text too.
    const t = yadIn(p, ['auto', 'calibrate'], { YAD_AUTOPILOT: '1', PATH: bin });
    assert.equal(t.status, 0, t.err);
    assert.match(t.out, /calibration v1 written to autopilot\/calibration\.json/);
    assert.match(t.out, /session logs: read/);
  } finally { p.done(); }
});

test('yad auto calibrate: with a lock part off it refuses YAD-AUTO-LOCKED and writes nothing', () => {
  const p = project();
  try {
    lockOn(p);
    const r = yadIn(p, ['auto', 'calibrate', '--json'], {});
    const a = JSON.parse(r.out);
    assert.equal(a.code, 'YAD-AUTO-LOCKED');
    assert.deepEqual(a.lock, { flag: true, env: false, token: true });
    assert.equal(fs.existsSync(path.join(p.root, 'autopilot')), false);
    // In process: the warnings of a source not read are in the answer.
    const out = [];
    const orig = console.log;
    console.log = (s) => out.push(s);
    try { runAuto(p.root, 'calibrate', { json: true, env: { YAD_AUTOPILOT: '1', YAD_PLATFORM_READ: '0' }, home: p.home }); } finally { console.log = orig; }
    const got = JSON.parse(out.join('\n'));
    assert.equal(got.ok, true);
    assert.ok(got.warnings.includes('platform-prs: the PRs of engine not read (off)'), got.warnings.join('\n'));
    assert.equal(got.sources[0].read, false);
  } finally { p.done(); }
});

// ---- T04: the sampler step (TC-28) ---------------------------------------------------------------------------

const steps = await import('./local-setup-steps.mjs');

test('local setup: TC-28 — autopilot-sampler appears only with the lock on, as a person step with the one status-line line; nothing edits Claude Code\'s settings', () => {
  const p = project();
  try {
    const git = (...a) => execFileSync('git', ['-C', p.root, ...a], { env: { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }, encoding: 'utf8' });
    execFileSync('git', ['init', '-q', p.root]);
    const doc = { schemaVersion: 10, localSetupVersion: 1, catalogueVersion: 2, yadflow: [], team: [] };
    put(path.join(p.root, '.sdlc', 'local-setup.json'), `${JSON.stringify(doc, null, 2)}\n`);
    put(path.join(p.root, 'LOCAL-SETUP.md'), '# Local setup\n');
    git('add', '-A'); git('commit', '-q', '--no-gpg-sign', '-m', 'start');
    const settings = path.join(p.home, '.claude', 'settings.json');
    put(settings, '{"statusLine":{"type":"command","command":"~/bin/my-status.sh"}}\n');
    const before = fs.readFileSync(settings, 'utf8');
    const list = (env) => JSON.parse(yadIn(p, ['local-setup', 'list', '--json'], env).out);

    // Lock off (each part off in turn): no step, and no word of Autopilot.
    put(tokenPath(p.home), '');
    for (const env of [{}, { YAD_AUTOPILOT: '1' }]) {
      const a = list(env);
      assert.equal(a.ok, true);
      assert.deepEqual(a.steps, []);
      assert.doesNotMatch(JSON.stringify(a), /autopilot|sampler/i);
    }
    // Lock on.
    lockOn(p);
    const a = list({ YAD_AUTOPILOT: '1' });
    assert.equal(a.steps.length, 1);
    const s = a.steps[0];
    assert.equal(s.id, 'autopilot-sampler');
    assert.equal(s.person, true);
    assert.equal(s.when, 'optional');
    assert.equal(s.source, 'yadflow');
    assert.equal(s.vetted, true);
    assert.equal(s.known, true);
    assert.equal(s.state, 'pending');
    assert.deepEqual(s.commands, [steps.SAMPLER_LINE]);
    // The one line appends the contract's five fields to the samples file, and touches nothing else.
    for (const f of ['t:', 'fiveHourPct:', 'weekPct:', 'fiveHourResetsAt:', 'weekResetsAt:', 'rate_limits.five_hour.used_percentage', 'rate_limits.seven_day.used_percentage', '>> "$HOME/.config/yadflow/usage-samples.jsonl"']) assert.ok(s.commands[0].includes(f), f);
    assert.equal(s.commands[0].split('\n').length, 1);
    assert.doesNotMatch(s.commands[0], /settings\.json|\.claude/);
    assert.match(s.impact, /never change Claude Code's settings/);
    // `done` refuses until the file holds a reading; then it records it.
    const no = JSON.parse(yadIn(p, ['local-setup', 'done', 'autopilot-sampler', '--json'], { YAD_AUTOPILOT: '1' }).out);
    assert.equal(no.ok, false);
    assert.match(no.error, /no samples file yet/);
    put(path.join(p.home, '.config', 'yadflow', 'usage-samples.jsonl'), `${JSON.stringify({ t: '2026-12-15T10:00:00Z', fiveHourPct: 22, weekPct: 38, fiveHourResetsAt: 1765800000, weekResetsAt: 1766000000 })}\n`);
    const yes = JSON.parse(yadIn(p, ['local-setup', 'done', 'autopilot-sampler', '--json'], { YAD_AUTOPILOT: '1' }).out);
    assert.equal(yes.ok, true, JSON.stringify(yes));
    assert.equal(list({ YAD_AUTOPILOT: '1' }).steps[0].state, 'ok');
    // The committed file, LOCAL-SETUP.md and Claude Code's settings are as they were.
    assert.equal(git('status', '--porcelain', '--', '.sdlc/local-setup.json', 'LOCAL-SETUP.md'), '');
    assert.equal(fs.readFileSync(settings, 'utf8'), before);
    // The step is never one the committed file is written with.
    assert.equal(steps.yadflowSteps(p.root).some((x) => x.id === 'autopilot-sampler'), false);
  } finally { p.done(); }
});

test('local setup: autopilotSteps is empty with any lock part off, and the usage-samples check reads the file', () => {
  const p = project();
  try {
    assert.deepEqual(steps.autopilotSteps(p.root, { env: { YAD_AUTOPILOT: '1' }, home: p.home }), []);
    lockOn(p);
    assert.deepEqual(steps.autopilotSteps(p.root, { env: {}, home: p.home }), []);
    assert.equal(steps.autopilotSteps(p.root, { env: { YAD_AUTOPILOT: '1' }, home: p.home })[0].id, 'autopilot-sampler');
    // The check reads the samples file in the person's home (HOME is the test's own here, and put back).
    const was = process.env.HOME;
    process.env.HOME = p.home;
    try {
      if (os.homedir() === p.home) {
        assert.deepEqual(steps.runBuiltinCheck({ builtin: 'usage-samples' }, p.root), { ok: false, why: 'no samples file yet' });
        put(path.join(p.home, '.config', 'yadflow', 'usage-samples.jsonl'), '{ broken\n');
        assert.deepEqual(steps.runBuiltinCheck({ builtin: 'usage-samples' }, p.root), { ok: false, why: 'the samples file holds no reading yet' });
        put(path.join(p.home, '.config', 'yadflow', 'usage-samples.jsonl'), reading(1, 1, 1));
        assert.deepEqual(steps.runBuiltinCheck({ builtin: 'usage-samples' }, p.root), { ok: true, why: 'the sampler has 1 reading(s)' });
      }
    } finally { process.env.HOME = was; }
  } finally { p.done(); }
});

test('calibrate: folder matching — exact places, `<place>-wt` worktrees and registered worktrees; never a name prefix, never two paths one folder name joins', () => {
  const p = project();
  try {
    const u = { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 };
    const claudeAt = (folder, file, id, cwd) => put(path.join(p.home, '.claude', 'projects', folder, file), `${JSON.stringify({ type: 'assistant', timestamp: day(20), cwd, message: { id, usage: u } })}\n`);
    const codexAt = (file, cwd) => put(path.join(p.home, '.codex', 'sessions', '2026', '11', '21', file), [
      { type: 'session_meta', payload: { cwd } }, { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 3, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 } } } },
    ].map((x) => JSON.stringify(x)).join('\n'));
    const rootReal = fs.realpathSync(p.root);
    // Not ours: a sibling whose name starts with the Product's (`product-landing`).
    const landing = path.join(path.dirname(rootReal), 'product-landing');
    claudeAt(cal.folderKey(landing), 'x1.jsonl', 'not-1', landing);
    codexAt('x1.jsonl', landing);
    // The real join: `<T>/a.b` and `<T>/a-b` share a folder name. Register `a-b` as the engine's worktree; `a.b` is not ours.
    const ab = path.join(p.T, 'a-b');
    const adotb = path.join(p.T, 'a.b');
    fs.mkdirSync(ab, { recursive: true });
    assert.equal(cal.folderKey(fs.realpathSync(ab)), cal.folderKey(path.join(fs.realpathSync(p.T), 'a.b')));
    put(path.join(p.home, '.claude', 'projects', cal.folderKey(fs.realpathSync(ab)), 'w1.jsonl'), [
      { type: 'assistant', timestamp: day(20), cwd: ab, message: { id: 'ours-ab', usage: { ...u, output_tokens: 7 } } },
      { type: 'assistant', timestamp: day(20), cwd: adotb, message: { id: 'not-adotb', usage: { ...u, output_tokens: 1000 } } },
    ].map((x) => JSON.stringify(x)).join('\n'));
    codexAt('w1.jsonl', ab);
    codexAt('w2.jsonl', adotb);
    // Ours: a sub folder of the Product, and the engine's `-wt` worktree.
    codexAt('w3.jsonl', path.join(p.root, 'sub'));
    codexAt('w4.jsonl', path.join(`${p.engine}-wt`, 'S09'));
    const runner = (cmd, args) => (cmd === 'git' && args.includes('worktree') && args[1] === p.engine
      ? { ok: true, stdout: `worktree ${p.engine}\nHEAD 0\nbranch refs/heads/main\n\nworktree ${ab}\nHEAD 0\n`, stderr: '' } : fakeRunner()(cmd, args));
    const places = cal.projectPlaces([p.root, p.engine], runner);
    assert.ok(places.includes(fs.realpathSync(ab)));
    assert.equal(cal.folderOurs(places, cal.folderKey(landing)), false);
    assert.equal(cal.folderOurs(places, cal.folderKey(rootReal)), true);
    assert.equal(cal.folderOurs(places, `${cal.folderKey(rootReal)}-wt-S04`), true);
    assert.equal(cal.folderOurs(places, `${cal.folderKey(rootReal)}-old`), false);
    assert.equal(cal.pathOurs(places, landing), false);
    assert.equal(cal.pathOurs(places, adotb), false);
    assert.equal(cal.pathOurs(places, path.join(ab, 'x')), true);
    assert.equal(cal.pathOurs(places, null), false);
    const r = cal.calibrate(p.root, { sessions: true, home: p.home, env: {}, runner, now: NOW_CAL });
    // Claude: the fixture's two sessions plus `a-b`'s (7 out), never `a.b`'s or the landing's.
    assert.equal(r.calibration.tokens.claude_sessions.sessions, 3);
    assert.deepEqual(r.calibration.tokens.claude_sessions.output, { n: 3, p10: 7, p50: 100, p90: 200 });
    // Codex: the fixture's one, `a-b`, the sub folder and the -wt worktree; not `a.b` or the landing.
    assert.equal(r.calibration.tokens.codex_sessions.sessions, 4);
  } finally { p.done(); }
});

test('local setup: with the lock on, autopilot-sampler shows even when the Product has no committed local-setup file; lock off, that answer is as before', () => {
  const p = project();
  try {
    execFileSync('git', ['init', '-q', p.root]);
    put(tokenPath(p.home), '');
    // Lock off (no flag): the same answer as a Product with no file always gave.
    const off = yadIn(p, ['local-setup', 'list', '--json'], { YAD_AUTOPILOT: '1' });
    const a = JSON.parse(off.out);
    assert.equal(a.exists, false);
    assert.deepEqual(a.steps, []);
    assert.match(a.hint, /yad update/);
    assert.doesNotMatch(off.out, /autopilot|sampler/i);
    const offText = yadIn(p, ['local-setup', 'list'], { YAD_AUTOPILOT: '1' });
    assert.match(`${offText.out}${offText.err}`, /has no \.sdlc\/local-setup\.json yet/);
    // Lock on.
    lockOn(p);
    const on = JSON.parse(yadIn(p, ['local-setup', 'list', '--json'], { YAD_AUTOPILOT: '1' }).out);
    assert.equal(on.ok, true);
    assert.equal(on.exists, false);
    assert.deepEqual(on.steps.map((s) => [s.id, s.person, s.state]), [['autopilot-sampler', true, 'pending']]);
    const text = yadIn(p, ['local-setup', 'list'], { YAD_AUTOPILOT: '1' });
    assert.match(text.out, /Add the Autopilot usage sampler/);
    assert.doesNotMatch(`${text.out}${text.err}`, /not committed yet/);
    assert.equal(fs.existsSync(path.join(p.root, '.sdlc', 'local-setup.json')), false);
  } finally { p.done(); }
});
