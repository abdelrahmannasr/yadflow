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
    const got = lim.readLimits({ home, spendMicroUsd: { week: 12000000, fiveHour: 3000000 }, costMicroUsd: 6000000, now: NOW });
    assert.deepEqual(got.samples, { found: true, readings: 6, bad: 0 });
    assert.deepEqual(got.limits.week.value, { capMicroUsd: 30000000, usedPermille: 400, spendMicroUsd: 12000000, readings: 5 });
    assert.equal(got.limits.week.status, 'derived');
    assert.deepEqual(got.limits.fiveHour.value, { capMicroUsd: 12000000, usedPermille: 250, spendMicroUsd: 3000000, readings: 5 });
    for (const w of [got.limits.week.value, got.limits.fiveHour.value]) for (const v of Object.values(w)) assert.ok(Number.isSafeInteger(v), String(v));
    // Labelled as a low-side estimate, in the limits and in the shares.
    assert.equal(got.limits.lowSide, true);
    assert.match(got.limits.note, /low-side/);
    assert.match(got.limits.note, /other devices/);
    assert.match(got.limits.note, /chat/);
    assert.equal(got.shares.lowSide, true);
    // The share, rounded up: 6,000,000 ÷ 30,000,000 = 200‰; ÷ 12,000,000 = 500‰.
    assert.deepEqual(got.shares.claude.value, { fiveHourPermille: 500, weekPermille: 200 });
    assert.equal(got.shares.claude.status, 'derived');
    assert.equal(got.shares.codex.value, lim.NA);
    // Where S_7 and S_5h start.
    assert.deepEqual(lim.windowStarts(lim.readSamples(home).readings), { weekSince: Date.parse(WEEK_RESETS) - 7 * 24 * H, fiveHourSince: Date.parse(FIVE_RESETS) - 5 * H });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('limits: whole numbers on odd inputs — a fractional percent, epoch-second times, a share rounded up', () => {
  const { readings, bad } = lim.parseSamples([
    JSON.stringify({ t: Math.floor(NOW / 1000), weekPct: 33.3, fiveHourPct: 7, weekResetsAt: Math.floor(Date.parse(WEEK_RESETS) / 1000), fiveHourResetsAt: FIVE_RESETS }),
  ].join('\n'));
  assert.equal(bad, 0);
  const l = lim.planLimits({ readings, spendMicroUsd: { week: 1000000, fiveHour: 7 }, now: NOW });
  assert.equal(l.week.value.usedPermille, 333);
  assert.equal(l.week.value.capMicroUsd, Math.floor(1000000 * 1000 / 333));
  assert.equal(l.fiveHour.value.capMicroUsd, 100);
  assert.deepEqual(lim.limitShares(1, l).claude.value, { fiveHourPermille: 10, weekPermille: 1 });
  // No resetsAt: the readings within the window's length of the newest count.
  const bare = lim.parseSamples([
    JSON.stringify({ t: NOW - 6 * H, weekPct: 10, fiveHourPct: 50 }),
    JSON.stringify({ t: NOW - 1 * H, weekPct: 20, fiveHourPct: 10 }),
  ].join('\n')).readings;
  const b = lim.planLimits({ readings: bare, spendMicroUsd: { week: 100, fiveHour: 100 }, now: NOW });
  assert.equal(b.week.value.readings, 2);
  assert.equal(b.fiveHour.value.readings, 1);
  assert.deepEqual(lim.windowStarts(bare), { weekSince: null, fiveHourSince: null });
});

test('limits: TC-27 — no file, an empty file, only malformed lines: "not available"; Codex is always "not available"', () => {
  const home = tmp();
  try {
    const cases = {
      'no file': null,
      'an empty file': '',
      'only malformed lines': ['{ not json', '[]', 'null', '{"t":"2026-12-15T11:00:00Z"}', '{"t":"nope","weekPct":4,"fiveHourPct":4}',
        '{"t":"2026-12-15T11:00:00Z","weekPct":140,"fiveHourPct":4}', '{"t":"2026-12-15T11:00:00Z","weekPct":"40","fiveHourPct":4}'].join('\n'),
    };
    for (const [name, text] of Object.entries(cases)) {
      fs.rmSync(lim.samplesPath(home), { force: true });
      if (text !== null) put(lim.samplesPath(home), text);
      const got = lim.readLimits({ home, spendMicroUsd: { week: 12000000, fiveHour: 3000000 }, costMicroUsd: 1000, now: NOW });
      assert.equal(got.samples.found, text !== null, name);
      assert.equal(got.limits.week.value, lim.NA, name);
      assert.equal(got.limits.week.status, 'not-available', name);
      assert.equal(got.limits.fiveHour.value, lim.NA, name);
      assert.equal(got.shares.claude.value, lim.NA, name);
      assert.equal(got.shares.codex.value, lim.NA, name);
      assert.equal(got.limits.codex.value, lim.NA, name);
      assert.equal(got.shares.lowSide, true, name);
    }
    assert.equal(lim.parseSamples(cases['only malformed lines']).bad, 7);
    // Readings present: Codex is still "not available".
    put(lim.samplesPath(home), reading(5, 40, 25));
    const got = lim.readLimits({ home, spendMicroUsd: { week: 12000000, fiveHour: 3000000 }, costMicroUsd: 1000, now: NOW });
    assert.notEqual(got.shares.claude.value, lim.NA);
    assert.equal(got.shares.codex.value, lim.NA);
    assert.equal(got.shares.codex.status, 'not-available');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('limits: an expired window, a 0% reading, a missing spend or cost, a folder in the file\'s place: "not available"', () => {
  const rs = lim.parseSamples(reading(5, 40, 25)).readings;
  // The 5-hour window reset before now; the week has not.
  const later = Date.parse(FIVE_RESETS) + 1;
  const l = lim.planLimits({ readings: rs, spendMicroUsd: { week: 100, fiveHour: 100 }, now: later });
  assert.equal(l.fiveHour.value, lim.NA);
  assert.notEqual(l.week.value, lim.NA);
  assert.equal(lim.limitShares(10, l).claude.value, lim.NA);
  // No resetsAt and the newest reading older than the window.
  const old = lim.parseSamples(JSON.stringify({ t: NOW - 6 * H, weekPct: 5, fiveHourPct: 5 })).readings;
  assert.equal(lim.planLimits({ readings: old, spendMicroUsd: { week: 1, fiveHour: 1 }, now: NOW }).fiveHour.value, lim.NA);
  const zero = lim.parseSamples(reading(5, 0, 0)).readings;
  assert.equal(lim.planLimits({ readings: zero, spendMicroUsd: { week: 100, fiveHour: 100 }, now: NOW }).week.value, lim.NA);
  for (const spend of [undefined, null, 1.5, -1, '100']) {
    assert.equal(lim.planLimits({ readings: rs, spendMicroUsd: { week: spend, fiveHour: spend }, now: NOW }).week.value, lim.NA, String(spend));
  }
  const ok = lim.planLimits({ readings: rs, spendMicroUsd: { week: 100, fiveHour: 100 }, now: NOW });
  for (const cost of [null, 1.5, -2]) assert.equal(lim.limitShares(cost, ok).claude.value, lim.NA, String(cost));
  assert.equal(lim.limitShares(10, null).claude.value, lim.NA);
  assert.equal(lim.planLimits().week.value, lim.NA);
  const home = tmp();
  try {
    fs.mkdirSync(lim.samplesPath(home), { recursive: true });
    assert.deepEqual(lim.readSamples(home), { found: false, readings: [], bad: 0 });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
  assert.equal(lim.toMs(''), null);
  assert.equal(lim.toMs(-5), null);
  assert.equal(lim.toMs({}), null);
});
