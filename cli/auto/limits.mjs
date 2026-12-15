// EP-autopilot-S04: the plan-limit estimate (contract: Data model, `usage-samples.jsonl`; a scenario's `limitShare`).
//
// Claude Code's status line gives the share of the plan's 5-hour and weekly windows used so far, in percent. The
// person's own status-line script appends each reading to ~/.config/yadflow/usage-samples.jsonl (the
// `autopilot-sampler` local-setup step; yad never edits Claude Code's settings). From the median recent percent p
// and this machine's spend S in the same window (µ$, priced at API rates, given by the caller):
//
//   C = S ÷ (p ÷ 100)            the window's limit, in µ$
//
// Whole numbers only: p is kept in per mille of a percent, so C = floor(S × 1000 ÷ p‰).
//
// LOW SIDE. S holds only this machine's Claude Code use; use on other devices and in chat is in p but not in S, so
// C comes out low and a plan's share of it high. Every answer says so.
//
// Codex reports no plan percentage, so its share is always "not available". Anything missing or malformed is
// "not available", never a guess. The file's place has no override (architecture D9); `home` is for tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const NA = 'not available';
export const SAMPLES_PARTS = Object.freeze(['.config', 'yadflow', 'usage-samples.jsonl']);
export const samplesPath = (home = os.homedir()) => path.join(home, ...SAMPLES_PARTS);

// How many of the newest readings of a window count as "recent".
export const RECENT = 5;
const HOUR = 3600000;
export const WINDOWS = Object.freeze({
  week: { pct: 'weekPct', resets: 'weekResetsAt', length: 7 * 24 * HOUR },
  fiveHour: { pct: 'fiveHourPct', resets: 'fiveHourResetsAt', length: 5 * HOUR },
});

export const LOW_SIDE_NOTE = 'low-side estimate: the limit counts only this machine\'s Claude Code use, not use on other devices or in chat, so the share comes out high';
const CODEX = Object.freeze({ value: NA, status: 'not-available', source: 'Codex reports no plan percentage' });
const SOURCE = 'usage-samples.jsonl (the status-line sampler) and this machine\'s Claude Code spend';

// A time as epoch ms: ISO text, or an epoch number in seconds (below 1e12) or ms. Anything else is null.
export function toMs(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
  if (typeof v === 'string' && v.trim()) {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}
const pct = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;

// The readings in a samples file's text, oldest first (ties keep the file's order), and how many lines were not one.
export function parseSamples(text) {
  const readings = [];
  let bad = 0;
  for (const [i, line] of String(text ?? '').split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let x;
    try { x = JSON.parse(line); } catch { bad++; continue; }
    const t = x && typeof x === 'object' && !Array.isArray(x) ? toMs(x.t) : null;
    if (t === null || !pct(x.weekPct) || !pct(x.fiveHourPct)) { bad++; continue; }
    readings.push({ t, i, weekPct: x.weekPct, fiveHourPct: x.fiveHourPct, weekResetsAt: toMs(x.weekResetsAt), fiveHourResetsAt: toMs(x.fiveHourResetsAt) });
  }
  readings.sort((a, b) => a.t - b.t || a.i - b.i);
  return { readings: readings.map(({ i: _i, ...r }) => r), bad };
}

// The samples file under `home`: `{ found, readings, bad }`. A missing file, a folder or a link is not found.
export function readSamples(home = os.homedir()) {
  const p = samplesPath(home);
  let text;
  try {
    if (!fs.lstatSync(p).isFile()) return { found: false, readings: [], bad: 0 };
    text = fs.readFileSync(p, 'utf8');
  } catch { return { found: false, readings: [], bad: 0 }; }
  return { found: true, ...parseSamples(text) };
}

// Nearest-rank median of whole numbers.
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.ceil(s.length / 2) - 1]; };

// The recent readings of one window: those of the newest window (the newest reading's resetsAt, or within the
// window's length of the newest reading when it has none), the last RECENT of them. None when that window is over.
function recent(readings, w, now) {
  if (!readings.length) return [];
  const last = readings[readings.length - 1];
  const resets = last[w.resets];
  if (resets !== null && Number.isFinite(now) && resets <= now) return [];
  if (resets === null && Number.isFinite(now) && now - last.t >= w.length) return [];
  const same = readings.filter((r) => (resets !== null ? r[w.resets] === resets : last.t - r.t < w.length));
  return same.slice(-RECENT);
}

// One window: `{ value, status, source }`.
function windowLimit(readings, w, spend, now) {
  const no = (why) => ({ value: NA, status: 'not-available', source: why });
  if (!Number.isSafeInteger(spend) || spend < 0) return no('no spend for the window');
  const rs = recent(readings, w, now);
  if (!rs.length) return no('no sampler readings for the window');
  const usedPermille = median(rs.map((r) => Math.round(r[w.pct] * 10)));
  if (usedPermille <= 0) return no('the window shows 0% used, so its limit cannot be computed');
  const capMicroUsd = Math.floor((spend * 1000) / usedPermille);
  return { value: { capMicroUsd, usedPermille, spendMicroUsd: spend, readings: rs.length }, status: 'derived', source: SOURCE };
}

// The plan limits: `{ week, fiveHour, codex, lowSide, note }`. `spendMicroUsd`: `{ week, fiveHour }`, S_7 and S_5h.
// `now` (epoch ms) marks a window that is already over; without it no window counts as over.
export function planLimits({ readings = [], spendMicroUsd = {}, now = null } = {}) {
  return {
    week: windowLimit(readings, WINDOWS.week, spendMicroUsd?.week, now),
    fiveHour: windowLimit(readings, WINDOWS.fiveHour, spendMicroUsd?.fiveHour, now),
    codex: CODEX,
    lowSide: true,
    note: LOW_SIDE_NOTE,
  };
}

// A plan's share of the limits, in per mille, rounded up (the safe side): `{ claude, codex, lowSide, note }`.
// `claude.value` is `{ fiveHourPermille, weekPermille }` when both windows are known, else "not available".
export function limitShares(costMicroUsd, limits) {
  const w = limits?.week?.value;
  const f = limits?.fiveHour?.value;
  const known = Number.isSafeInteger(costMicroUsd) && costMicroUsd >= 0 && w && typeof w === 'object' && f && typeof f === 'object' && w.capMicroUsd > 0 && f.capMicroUsd > 0;
  const share = (cap) => Math.ceil((costMicroUsd * 1000) / cap);
  const claude = known
    ? { value: { fiveHourPermille: share(f.capMicroUsd), weekPermille: share(w.capMicroUsd) }, status: 'derived', source: `the plan's cost ÷ the plan limits (${SOURCE})` }
    : { value: NA, status: 'not-available', source: !Number.isSafeInteger(costMicroUsd) ? 'no plan cost' : 'a plan limit is not available' };
  return { claude, codex: CODEX, lowSide: true, note: LOW_SIDE_NOTE };
}

// Where S_7 and S_5h start (epoch ms), from the newest reading's reset times: `{ weekSince, fiveHourSince }`.
export function windowStarts(readings = []) {
  const last = readings[readings.length - 1];
  const at = (w) => (last && last[w.resets] !== null ? last[w.resets] - w.length : null);
  return { weekSince: at(WINDOWS.week), fiveHourSince: at(WINDOWS.fiveHour) };
}

// Everything at once, for `yad auto plan` (S05): the readings from the file, the limits and the shares.
export function readLimits({ home = os.homedir(), spendMicroUsd = {}, costMicroUsd = null, now = null } = {}) {
  const samples = readSamples(home);
  const limits = planLimits({ readings: samples.readings, spendMicroUsd, now });
  return { samples: { found: samples.found, readings: samples.readings.length, bad: samples.bad }, limits, shares: limitShares(costMicroUsd, limits) };
}
