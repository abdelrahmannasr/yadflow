// EP-autopilot-S04: the plan-limit estimate (contract: Data model, `usage-samples.jsonl`; a scenario's `limitShare`).
//
// Claude Code's status line gives the share of the plan's 5-hour and weekly windows used so far, in percent. The
// person's own status-line script appends each reading to ~/.config/yadflow/usage-samples.jsonl (the
// `autopilot-sampler` local-setup step; yad never edits Claude Code's settings). From the median recent percent p
// and this machine's spend S in the same window (µ$, priced at API rates, given by the caller):
//
//   C = S ÷ (p ÷ 100)            the window's limit (its capacity), in µ$
//
// Whole numbers only: p is kept in tenths of a percent, which is per mille (40% = 400‰), so C = floor(S × 1000 ÷ p‰).
//
// LOW SIDE. S holds only this machine's Claude Code use; use on other devices and in chat is in p but not in S, so
// C comes out low and a plan's share of it high. Every answer says so.
//
// The capacities go to the model (S02) as `weeklyCapacityMicroUsd` and `fiveHourCapacityMicroUsd`, each an input
// `{value, status, source}`; the model works out the plan's share. Codex reports no plan percentage, so its share is
// always "not available". Anything missing or malformed is "not available", never a guess. The file's place has no
// override (architecture D9); `home` is for tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const NA = 'not available';
export const SAMPLES_PARTS = Object.freeze(['.config', 'yadflow', 'usage-samples.jsonl']);
export const samplesPath = (home = os.homedir()) => path.join(home, ...SAMPLES_PARTS);

// How many of the newest readings of a window count as "recent".
export const RECENT = 5;
// Only the end of the samples file is read: the status line appends to it all day, and `yad guide` and `yad doctor`
// read it on every run (the sampler's local-setup check).
export const TAIL_BYTES = 64 * 1024;
const HOUR = 3600000;
export const WINDOWS = Object.freeze({
  week: { pct: 'weekPct', resets: 'weekResetsAt', length: 7 * 24 * HOUR, input: 'weeklyCapacityMicroUsd' },
  fiveHour: { pct: 'fiveHourPct', resets: 'fiveHourResetsAt', length: 5 * HOUR, input: 'fiveHourCapacityMicroUsd' },
});

export const LOW_SIDE_NOTE = 'low-side estimate: the limit counts only this machine\'s Claude Code use, not use on other devices or in chat, so the share comes out high';
const CODEX = Object.freeze({ value: NA, status: 'not-available', source: 'Codex reports no plan percentage' });
const SOURCE = 'usage-samples.jsonl (the status-line sampler) and this machine\'s Claude Code spend; a low-side estimate';

// A time as epoch ms: ISO text, or an epoch number in seconds (below 1e12) or ms. Anything else is null.
export function toMs(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
  if (typeof v === 'string' && v.trim()) {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}
// One window's percent: a number from 0, held to 100 (a window can run past its limit); anything else is null.
const pct = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, 100) : null);

// The readings in a samples file's text, oldest first (ties keep the file's order), and how many lines were not one.
// Each window is judged on its own: a line whose week percent is bad still gives its 5-hour reading.
export function parseSamples(text) {
  const readings = [];
  let bad = 0;
  for (const [i, line] of String(text ?? '').split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let x;
    try { x = JSON.parse(line); } catch { bad++; continue; }
    const t = x && typeof x === 'object' && !Array.isArray(x) ? toMs(x.t) : null;
    const weekPct = t === null ? null : pct(x.weekPct);
    const fiveHourPct = t === null ? null : pct(x.fiveHourPct);
    if (weekPct === null && fiveHourPct === null) { bad++; continue; }
    readings.push({ t, i, weekPct, fiveHourPct, weekResetsAt: toMs(x.weekResetsAt), fiveHourResetsAt: toMs(x.fiveHourResetsAt) });
  }
  readings.sort((a, b) => a.t - b.t || a.i - b.i);
  return { readings: readings.map(({ i: _i, ...r }) => r), bad };
}

// The end of a plain file (at most TAIL_BYTES), cut at a line start when the file is longer. null when it is not
// a plain file.
function readTail(p) {
  if (!fs.lstatSync(p).isFile()) return null;
  const fd = fs.openSync(p, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    let got = 0;
    while (got < buf.length) {
      const n = fs.readSync(fd, buf, got, buf.length - got, start + got);
      if (!n) break;
      got += n;
    }
    const text = buf.subarray(0, got).toString('utf8');
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
  } finally { fs.closeSync(fd); }
}

// The samples file under `home`: `{ found, readings, bad }`. A missing file, a folder or a link is not found.
export function readSamples(home = os.homedir()) {
  let text;
  try { text = readTail(samplesPath(home)); } catch { text = null; }
  if (text === null) return { found: false, readings: [], bad: 0 };
  return { found: true, ...parseSamples(text) };
}

// Nearest-rank median of whole numbers.
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.ceil(s.length / 2) - 1]; };

// The recent readings of one window: those of the newest window (the newest reading's resetsAt, or within the
// window's length of the newest reading when it has none), the last RECENT of them. None when that window is over.
function recent(all, w, now) {
  const readings = all.filter((r) => r[w.pct] !== null);
  if (!readings.length) return [];
  const last = readings[readings.length - 1];
  const resets = last[w.resets];
  if (resets !== null && resets <= now) return [];
  if (resets === null && now - last.t >= w.length) return [];
  const same = readings.filter((r) => (resets !== null ? r[w.resets] === resets : last.t - r.t < w.length));
  return same.slice(-RECENT);
}

// One window: the capacity input `{ value, status, source }` and its details (null when not available).
function windowLimit(readings, w, spend, now) {
  const no = (why) => ({ input: { value: NA, status: 'not-available', source: why }, detail: null });
  if (!Number.isSafeInteger(spend) || spend < 0) return no('no spend for the window');
  const rs = recent(readings, w, now);
  if (!rs.length) return no('no sampler readings for the window');
  const usedPermille = median(rs.map((r) => Math.round(r[w.pct] * 10)));
  if (usedPermille <= 0) return no('the window shows 0% used, so its limit cannot be computed');
  const capMicroUsd = Math.floor((spend * 1000) / usedPermille);
  if (capMicroUsd <= 0) return no('no spend in the window yet, so its limit cannot be computed');
  return { input: { value: capMicroUsd, status: 'derived', source: SOURCE }, detail: { usedPermille, spendMicroUsd: spend, readings: rs.length } };
}

// The plan limits: `{ weeklyCapacityMicroUsd, fiveHourCapacityMicroUsd, details: {week, fiveHour}, codex, lowSide,
// note }`. The two capacities are model inputs (S02 reads them under these names). `spendMicroUsd`:
// `{ week, fiveHour }`, S_7 and S_5h. `now` (epoch ms, default the clock) marks a window that is already over.
export function planLimits({ readings = [], spendMicroUsd = {}, now = Date.now() } = {}) {
  const at = Number.isFinite(now) ? now : Date.now();
  const week = windowLimit(readings, WINDOWS.week, spendMicroUsd?.week, at);
  const five = windowLimit(readings, WINDOWS.fiveHour, spendMicroUsd?.fiveHour, at);
  return {
    [WINDOWS.week.input]: week.input,
    [WINDOWS.fiveHour.input]: five.input,
    details: { week: week.detail, fiveHour: five.detail },
    codex: CODEX,
    lowSide: true,
    note: LOW_SIDE_NOTE,
  };
}

// Where S_7 and S_5h start (epoch ms), from the newest reading's reset times: `{ weekSince, fiveHourSince }`.
export function windowStarts(readings = []) {
  const at = (w) => {
    const last = readings.filter((r) => r[w.pct] !== null).at(-1);
    return last && last[w.resets] !== null ? last[w.resets] - w.length : null;
  };
  return { weekSince: at(WINDOWS.week), fiveHourSince: at(WINDOWS.fiveHour) };
}

// Everything at once, for `yad auto plan` (S05): the readings from the file and the limits.
export function readLimits({ home = os.homedir(), spendMicroUsd = {}, now = Date.now() } = {}) {
  const samples = readSamples(home);
  const limits = planLimits({ readings: samples.readings, spendMicroUsd, now });
  return { samples: { found: samples.found, readings: samples.readings.length, bad: samples.bad }, limits };
}
