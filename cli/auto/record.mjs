// EP-autopilot-S05 — the decision record (contract: Data model; architecture D6, D8). The ONLY code that writes
// under a Product's `autopilot/` folder and `docs/autopilot/`: `yad auto plan` (goal.json, inputs.json, plan.json and
// the link page), `yad auto choose` (decision.json) and `yad auto calibrate` (calibration.json). S08 and S09 add
// the run log and the actor blocks here.
//
// Every write is atomic and never follows a linked folder (lib.mjs writeFileAtomic). JSON is written in the stable
// form of S02's model (sorted keys, two spaces, one final newline), so a file's sha256 is the plan's own hash.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPlainObject, readPlainBytes, readPlainFile, refuseLinkedWrite, removeFile, writeFileAtomic } from '../lib.mjs';
import { maskTrigger, unitIdOk } from './stops.mjs';
import { stopFilePath } from './lock.mjs';
import { RUNNER, actorBlock } from './actor.mjs';
import { stableStringify, sha256 } from './model.mjs';

export const RECORD_DIR = 'autopilot';
export const PAGE_DIR = 'docs/autopilot';
export const RECORD_FILES = Object.freeze({ goal: 'goal.json', inputs: 'inputs.json', plan: 'plan.json', decision: 'decision.json', runLog: 'run-log.jsonl' });

// `G-<slug>`: lower-case letters and digits in `-`-separated words, 64 characters at most. A goal id becomes a
// folder name, so nothing else (a dot, a slash, a space) may reach a path.
const GOAL_ID = /^G-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const goalIdOk = (id) => typeof id === 'string' && id.length <= 64 && GOAL_ID.test(id);

// The record folder of a goal, relative to the Product, in `/` form (the answer's `record`).
export const recordDir = (goalId) => `${RECORD_DIR}/${goalId}`;
export const pagePath = (goalId) => `${PAGE_DIR}/${goalId}.md`;

function must(goalId) {
  if (!goalIdOk(goalId)) throw new Error(`record: not a goal id: ${JSON.stringify(goalId)}`);
}
const abs = (root, rel) => path.join(root, ...rel.split('/'));

// Write one text file under autopilot/ or docs/autopilot/ (relative, `/` form). An unchanged file is not
// rewritten. → the relative path.
export function writeAutopilotFile(root, rel, text) {
  const parts = String(rel).split('/');
  const inside = (parts[0] === RECORD_DIR && parts.length >= 2) || (parts[0] === 'docs' && parts[1] === 'autopilot' && parts.length >= 3);
  if (!inside || parts.some((p) => !p || p === '.' || p === '..')) throw new Error(`record: ${rel} is not under ${RECORD_DIR}/ or ${PAGE_DIR}/`);
  const p = abs(root, rel);
  let now = null;
  try { now = readPlainFile(p, { within: root }); } catch { /* not a plain file: replaced below */ }
  if (now !== text) writeFileAtomic(p, text, { within: root });
  return rel;
}

// `yad auto plan`'s four files. `goal` is an object; `inputsText` and `planText` are the stable forms already
// hashed; `page` is the link page's Markdown. → the paths written.
export function writePlanRecord(root, goalId, { goal, inputsText, planText, page }) {
  must(goalId);
  const dir = recordDir(goalId);
  return [
    writeAutopilotFile(root, `${dir}/${RECORD_FILES.goal}`, stableStringify(goal)),
    writeAutopilotFile(root, `${dir}/${RECORD_FILES.inputs}`, inputsText),
    writeAutopilotFile(root, `${dir}/${RECORD_FILES.plan}`, planText),
    writeAutopilotFile(root, pagePath(goalId), page),
  ];
}

// `yad auto choose`'s one file. → its path.
export function writeDecision(root, goalId, decision) {
  must(goalId);
  return writeAutopilotFile(root, `${recordDir(goalId)}/${RECORD_FILES.decision}`, stableStringify(decision));
}

const readText = (root, rel) => { try { return readPlainFile(abs(root, rel), { within: root }); } catch { return null; } };
const readObj = (root, rel) => {
  const t = readText(root, rel);
  if (t === null) return null;
  try { const o = JSON.parse(t); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch { return null; }
};

// A goal's record: `{ plan, planText, planSha, inputs, goal, decision }`, or null when its plan.json is missing or
// is not a JSON object. `planSha` is the sha256 of plan.json as it is on disk now.
export function readPlanRecord(root, goalId) {
  if (!goalIdOk(goalId)) return null;
  const dir = recordDir(goalId);
  const planText = readText(root, `${dir}/${RECORD_FILES.plan}`);
  if (planText === null) return null;
  let plan;
  try { plan = JSON.parse(planText); } catch { return null; }
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return null;
  return {
    plan, planText, planSha: sha256(planText),
    inputs: readObj(root, `${dir}/${RECORD_FILES.inputs}`),
    goal: readObj(root, `${dir}/${RECORD_FILES.goal}`),
    decision: readObj(root, `${dir}/${RECORD_FILES.decision}`),
  };
}

// EP-autopilot-run-S01 (R5) — a goal's run log read in full, for every caller that counts: `{ exists, records,
// unreadable }`. `exists` is false only when the file is not found (ENOENT), or for a goal id that is not one (no
// folder can hold it). A log that is there but cannot be read (a folder, a link, a file under a linked folder, one
// too big or not allowed) gives `exists: true`, no records and `unreadable: ['file']`. Otherwise `unreadable` lists
// the 1-based numbers of the lines that are not a JSON object; blank lines are not counted.
export function readRunLogFull(root, goalId) {
  if (!goalIdOk(goalId)) return { exists: false, records: [], unreadable: [] };
  let t;
  try { t = readPlainBytes(abs(root, runLogRel(goalId)), { within: root }).toString('utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return { exists: false, records: [], unreadable: [] };
    return { exists: true, records: [], unreadable: ['file'] };
  }
  const records = [];
  const unreadable = [];
  t.split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    let o;
    try { o = JSON.parse(line); } catch { o = null; }
    if (o && typeof o === 'object' && !Array.isArray(o)) records.push(o); else unreadable.push(i + 1);
  });
  return { exists: true, records, unreadable };
}

// The records of a goal's run log, one object per line, for DISPLAY only: a line that is not a JSON object, or a
// log that cannot be read, is dropped without a word. Nothing that counts (a stop, a total) may use it: use
// readRunLogFull, which names what it could not read.
export const readRunLog = (root, goalId) => readRunLogFull(root, goalId).records;

// EP-autopilot-S08 — the run-log append (contract: Events, `run-log.jsonl`). Every line of a goal's run log is
// written here, by yad only (the guard and the file-edit hook refuse an agent's write of the file). `warning`,
// `stop` and `notice` came first (S08); EP-autopilot-run-S04 adds the runner's own records. A new record is
// checked strictly: exactly the contract's fields, each valid, and nothing dropped (RUN_RECORDS below). `step`,
// `review` and `merge` also carry the actor of the act, tied to the record's run and to its type.
export const RUN_LOG_TYPES = Object.freeze(['warning', 'stop', 'notice', 'start', 'session', 'step', 'pr', 'review', 'merge', 'outcome', 'resume', 'end', 'summary']);
export const NOTICE_CHANNELS = Object.freeze(['terminal', 'log', 'desktop']);
// The longest trigger kept: a command or a path list, cut so a long line does not fill the log.
export const TRIGGER_MAX = 200;
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const runIdOk = (id) => typeof id === 'string' && RUN_ID.test(id);
const wholeOrNa = (v) => (Number.isSafeInteger(v) && v >= 0) || v === 'not available';
// EP-autopilot-run-S03 (R6, R7) — a stop's fixed reason words (contract: Events, the `stop` record), and the owner's
// three choices, written on every stop record whether the caller gave them or not.
export const STOP_REASONS = Object.freeze(['reviewer-unavailable', 'usage-unreadable', 'log-unreadable', 'session-alive', 'head-moved']);
export const STOP_CHOICES = Object.freeze(['resume', 'skip', 'end']);
const given = (v) => v !== undefined && v !== null;

// ---- EP-autopilot-run-S04 — the runner's records (contract: Events, the `run-log.jsonl` record table) ----------

// The words of the spec's checks. Text is the actor block's rule (actor.mjs): 1 to 200 characters, trimmed, with
// no control character, since a record is printed on terminals and committed.
const MAX_TEXT = 200;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const textOk = (v) => typeof v === 'string' && v.length > 0 && v.length <= MAX_TEXT && v.trim() === v && !CONTROL.test(v);
// -0 is refused: it is written as 0, so the record returned would not be the record read back.
const whole = (v) => Number.isSafeInteger(v) && v >= 0 && !Object.is(v, -0);
const count1 = (v) => Number.isSafeInteger(v) && v >= 1;
// An array whose every item passes `ok`, as a fresh copy (a hole is read as undefined, so it fails `ok`; and the
// record never shares the caller's array), or null.
const listOf = (v, ok) => {
  if (!Array.isArray(v)) return null;
  const out = Array.from(v);
  return out.every(ok) ? out : null;
};
const shaOk = (v) => typeof v === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(v);
const epicIdOk = (v) => typeof v === 'string' && /^EP-[a-z0-9-]+$/.test(v);
const repoOk = (v) => textOk(v) && !/[/\s]/.test(v);
const oneOf = (...words) => (v) => words.includes(v);
const bool = (v) => typeof v === 'boolean';
const STOP_ID = /^stop-[1-9][0-9]*$/;
export const VERDICTS = Object.freeze(['pass', 'changes', 'block']);
export const END_NEXT = Object.freeze(['resume', 'checkpoint-push', 'records-pr', 'review-prs', 'release']);
export const STEP_RESULTS = Object.freeze(['ok', 'error', 'timeout', 'max-turns', 'max-budget', 'rate-limited', 'stopped']);
export const MERGE_METHODS = Object.freeze(['merge', 'squash', 'rebase']);
// Owner decision 11: a merge lists every condition, in this order (a shorter list is a merge with one unchecked).
export const MERGE_CONDITIONS = Object.freeze(['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M6b', 'M7', 'M8']);
// The Product's story-id rule (also read by units.mjs).
export const storyIdOk = (v) => typeof v === 'string' && /^EP-[a-z0-9-]+-S0*[1-9][0-9]*$/.test(v);
// The contract's unit steps (as unitIdOk). A step record may name pr, review or merge too: the contract lists all
// seven, and the runner story (S08) decides which ones it writes as a step.
const UNIT_STEP_WORDS = Object.freeze(['spec', 'tasks', 'implement', 'checks', 'pr', 'review', 'merge']);
// Owner decision 13: usage is exactly {costMicroUsd, tokens, read}; tokens is a whole number even when not read.
const usageOk = (v) => exact(v, ['costMicroUsd', 'tokens', 'read'], (x, k) => (k === 'read' ? bool(x) : whole(x)));
// The actor, whole (actor.mjs), in ACTOR_KEYS order; its run and role are checked against the record in `agree`.
// A one-read snapshot first, so a value cannot pass actorBlock's check and then be written as another.
const actorOk = (v) => (isPlainObject(v) ? actorBlock(Object.fromEntries(Object.entries(v))) : null);
// An object with exactly `keys`, each passing `ok`: rebuilt in that order, or null.
// Each value is read once: the value checked is the value written.
const exact = (v, keys, ok) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (Object.keys(v).length !== keys.length) return null;
  const out = {};
  for (const k of keys) {
    if (!Object.hasOwn(v, k)) return null;
    const x = v[k];
    if (!ok(x, k)) return null;
    out[k] = x;
  }
  return out;
};
// One field: [name, check, why], with `opt` when the contract marks it `?`. A check gives true, or the value to
// write (a nested object rebuilt in its order); anything else refuses.
const f = (name, check, why, opt = false) => ({ name, check, why, opt });
const RUN_RECORDS = {
  start: [
    f('scope', oneOf('build', 'full'), 'build or full'),
    f('planSha', (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v), '64 hex characters'),
    f('by', textOk, 'text'),
    f('merge', bool, 'true or false'),
    f('agents', count1, 'a whole number of 1 or more'),
    f('notReady', (v) => listOf(v, epicIdOk), 'an array of epic ids'),
  ],
  session: [
    f('unit', unitIdOk, 'a unit id'),
    f('pgid', count1, 'a whole number of 1 or more'),
    f('assistant', oneOf('claude-code', 'codex'), 'claude-code or codex'),
    f('assistantVersion', textOk, 'text'),
  ],
  step: [
    f('unit', unitIdOk, 'a unit id'),
    f('epic', epicIdOk, 'an epic id'),
    f('story', storyIdOk, 'a story id'),
    f('repo', repoOk, 'a repo name'),
    f('step', oneOf(...UNIT_STEP_WORDS), UNIT_STEP_WORDS.join(', ')),
    f('actor', actorOk, 'a whole actor block'),
    f('result', oneOf(...STEP_RESULTS), STEP_RESULTS.join(', ')),
    f('halted', bool, 'true or false'),
    f('usage', usageOk, 'exactly {costMicroUsd, tokens, read}: whole numbers and a boolean'),
    f('denied', whole, 'a whole number'),
    f('elapsedMin', whole, 'a whole number'),
  ],
  pr: [
    f('unit', unitIdOk, 'a unit id'),
    f('repo', repoOk, 'a repo name'),
    f('pr', count1, 'a whole number of 1 or more'),
    f('branch', textOk, 'text'),
    f('sha', shaOk, 'a SHA'),
  ],
  review: [
    f('unit', unitIdOk, 'a unit id'),
    f('repo', repoOk, 'a repo name'),
    f('pr', count1, 'a whole number of 1 or more'),
    f('sha', shaOk, 'a SHA'),
    f('verdict', oneOf(...VERDICTS), VERDICTS.join(', ')),
    f('findings', whole, 'a whole number'),
    f('actor', actorOk, 'a whole actor block'),
    f('usage', usageOk, 'exactly {costMicroUsd, tokens, read}: whole numbers and a boolean'),
    // EP-autopilot-run-budgets R15: the review's minutes, counted in the run's time (AD24).
    f('elapsedMin', whole, 'a whole number'),
  ],
  merge: [
    f('unit', unitIdOk, 'a unit id'),
    f('repo', repoOk, 'a repo name'),
    f('pr', count1, 'a whole number of 1 or more'),
    f('sha', shaOk, 'a SHA'),
    f('method', oneOf(...MERGE_METHODS), MERGE_METHODS.join(', ')),
    f('conditions', (v) => (Array.isArray(v) && v.length === MERGE_CONDITIONS.length && MERGE_CONDITIONS.every((c, i) => Object.hasOwn(v, i) && v[i] === c) ? [...MERGE_CONDITIONS] : null), MERGE_CONDITIONS.join(', ')),
    f('actor', actorOk, 'a whole actor block'),
  ],
  outcome: [
    f('repo', repoOk, 'a repo name'),
    f('pr', count1, 'a whole number of 1 or more'),
    f('reviewedSha', shaOk, 'a SHA'),
    f('mergedSha', (v) => v === null || shaOk(v), 'a SHA or null'),
    f('verdict', oneOf(...VERDICTS), VERDICTS.join(', ')),
    f('unchanged', bool, 'true or false'),
    f('mergedBy', (v) => v === null || textOk(v), 'text or null'),
  ],
  resume: [
    f('by', textOk, 'text'),
    f('choice', oneOf(...STOP_CHOICES), STOP_CHOICES.join(', ')),
    f('unit', unitIdOk, 'a unit id', true),
    f('ceiling', (v) => exact(v, ['costMicroUsd', 'timeMin'], whole), 'exactly {costMicroUsd, timeMin}, whole numbers', true),
  ],
  end: [
    f('state', oneOf('finished', 'stopped', 'ended'), 'finished, stopped or ended'),
    f('units', (v) => exact(v, ['total', 'done', 'skipped', 'held'], whole), 'exactly {total, done, skipped, held}, whole numbers'),
    // Owner decision 9: `because` is an id (the unit it waits on, or a stop), never free text from a session.
    f('held', (v) => {
      const out = listOf(v, () => true)?.map((h) => exact(h, ['unit', 'because'], (x, k) => (k === 'unit' ? unitIdOk(x) : unitIdOk(x) || (typeof x === 'string' && STOP_ID.test(x)))));
      return out?.every(Boolean) ? out : null;
    }, 'an array of exactly {unit, because}, each a unit id (because: a unit id or a stop id)'),
    f('costSoFar', wholeOrNa, 'a whole number or "not available"'),
    f('timeSoFar', wholeOrNa, 'a whole number or "not available"'),
    f('next', (v) => { const out = listOf(v, (x) => END_NEXT.includes(x)); return out && new Set(out).size === out.length ? out : null; }, `an array of ${END_NEXT.join(', ')}, each once`),
  ],
  summary: [
    f('rule', oneOf('Σ1', 'Σ2'), 'Σ1 or Σ2'),
    f('what', textOk, 'text'),
    f('contractHashBefore', (v) => typeof v === 'string' && /^sha256:[0-9a-f]{64}$/.test(v), 'sha256:<64 hex>', true),
    f('contractHashAfter', (v) => typeof v === 'string' && /^sha256:[0-9a-f]{64}$/.test(v), 'sha256:<64 hex>', true),
  ],
};
// Fields that must agree inside one record (Owner decisions 6, 7 and 8).
// A unit names a story, its own repo and its own type (Owner decision 7).
const unitOf = (r, type) => {
  const [story, repo, step] = r.unit.split('/');
  return !storyIdOk(story) ? 'its unit does not name a story' : repo !== r.repo ? 'its unit\'s repo is not its repo' : step !== type ? `its unit is not a ${type} unit` : null;
};
const WRITERS = ['claude-code', 'codex'];
// R7: the actor's run is the record's run; the type fixes the role, and which assistant may act.
const actorFits = (r, role, assistants) => (r.actor.run !== r.run ? 'its actor\'s run is not its run'
  : r.actor.role !== role ? `its actor's role must be ${role}`
    : !assistants.includes(r.actor.assistant) ? `its actor must be ${assistants.join(' or ')}` : null);
const agree = {
  // A step's unit is its own story, repo and step. The runner runs the checks step itself (AD1): only there may
  // its actor be yad-runner.
  step: (r) => (r.unit !== `${r.story}/${r.repo}/${r.step}` ? 'its unit is not its story/repo/step'
    : r.story.replace(/-S[0-9]+$/, '') !== r.epic ? 'its story is not of its epic'
    : actorFits(r, 'build', r.step === 'checks' ? [...WRITERS, RUNNER] : WRITERS)),
  session: (r) => (storyIdOk(r.unit.split('/')[0]) ? null : 'its unit does not name a story'),
  pr: (r) => unitOf(r, 'pr'),
  review: (r) => unitOf(r, 'review') ?? actorFits(r, 'review', WRITERS),
  merge: (r) => unitOf(r, 'merge') ?? actorFits(r, 'merge', [RUNNER]),
  resume: (r) => ((r.choice === 'skip') !== ('unit' in r) ? 'it has a unit exactly when the choice is skip'
    : 'ceiling' in r && r.choice !== 'resume' ? 'it has a ceiling only when the choice is resume' : null),
};

// A runner record, strictly: `type`, `run`, then the table's fields in order. → the record, or why it is refused.
function runRecord(rec) {
  const fields = RUN_RECORDS[rec.type];
  const a = `a ${rec.type} record`;
  const known = new Set(['type', 'run', ...fields.map((x) => x.name)]);
  const extra = Object.keys(rec).find((k) => !known.has(k));
  if (extra !== undefined) return `${a} has no field ${JSON.stringify(extra)}`;
  if (!Object.hasOwn(rec, 'run') || !runIdOk(rec.run)) return `${a} needs a run id in run`;
  const out = { type: rec.type, run: rec.run };
  for (const { name, check, why, opt } of fields) {
    // Own fields only, each read once: an inherited field is not the record's, and a value is checked as written.
    if (!Object.hasOwn(rec, name)) {
      if (opt) continue;
      return `${a} needs ${name} (${why})`;
    }
    const v = rec[name];
    const got = check(v);
    if (got !== true && !(got && typeof got === 'object')) return `${a}'s ${name} must be ${why}`;
    out[name] = got === true ? v : got;
  }
  const why = agree[rec.type]?.(out);
  return why ? `${a}: ${why}` : out;
}

// The record as it is written, or a reason it is refused (a string).
function runLogRecord(rec) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return 'not an object';
  if (!RUN_LOG_TYPES.includes(rec.type)) return `type ${JSON.stringify(rec.type)} is not a run-log type (${RUN_LOG_TYPES.join(', ')})`;
  if (RUN_RECORDS[rec.type]) return runRecord(rec);
  if (rec.type === 'warning') {
    if (!/^W[1-3]$/.test(rec.rule)) return 'a warning needs rule W1-W3';
    if (!wholeOrNa(rec.measured) || !wholeOrNa(rec.planned)) return 'a warning needs whole-number measured and planned';
    return { type: 'warning', rule: rec.rule, measured: rec.measured, planned: rec.planned };
  }
  if (rec.type === 'stop') {
    if (!/^stop-[1-9][0-9]*$/.test(rec.id)) return 'a stop needs an id stop-<n>';
    if (!/^S(?:[1-9]|1[0-2])$/.test(rec.rule)) return 'a stop needs rule S1-S12';
    if (typeof rec.trigger !== 'string' && !(Array.isArray(rec.trigger) && rec.trigger.every((p) => typeof p === 'string'))) return 'a stop needs a trigger (the command or the paths)';
    if (!wholeOrNa(rec.costSoFar) || !wholeOrNa(rec.timeSoFar)) return 'a stop needs whole-number costSoFar and timeSoFar';
    if (rec.run !== undefined && rec.run !== null && !runIdOk(rec.run)) return 'a stop\'s run is not a run id';
    if (rec.step !== undefined && rec.step !== null && typeof rec.step !== 'string') return 'a stop\'s step is not text';
    if (given(rec.unit) && !unitIdOk(rec.unit)) return 'a stop\'s unit is not a unit id';
    if (given(rec.reason) && !STOP_REASONS.includes(rec.reason)) return `a stop's reason is not one of ${STOP_REASONS.join(', ')}`;
    if (given(rec.choices) && !(Array.isArray(rec.choices) && rec.choices.length === STOP_CHOICES.length && STOP_CHOICES.every((c, i) => rec.choices[i] === c))) return 'a stop\'s choices must be resume, skip, end';
    // The owner's decision (2026-12-16): an S4 trigger holds only program names, never an argument, value or path.
    const trigger = rec.rule === 'S4'
      ? (typeof rec.trigger === 'string' ? maskTrigger(rec.trigger) : `${rec.trigger.length} path(s) … [masked]`).slice(0, TRIGGER_MAX)
      : typeof rec.trigger === 'string' ? rec.trigger.slice(0, TRIGGER_MAX) : rec.trigger.slice(0, 50).map((p) => p.slice(0, TRIGGER_MAX));
    return { type: 'stop', id: rec.id, rule: rec.rule, ...(rec.run ? { run: rec.run } : {}), ...(given(rec.unit) ? { unit: rec.unit } : {}),
      ...(rec.step ? { step: rec.step.slice(0, 64) } : {}), ...(given(rec.reason) ? { reason: rec.reason } : {}),
      trigger, costSoFar: rec.costSoFar, timeSoFar: rec.timeSoFar, choices: [...STOP_CHOICES] };
  }
  if (!NOTICE_CHANNELS.includes(rec.channel)) return `a notice needs a channel (${NOTICE_CHANNELS.join(', ')})`;
  if (typeof rec.ref !== 'string' || !/^(?:stop-[1-9][0-9]*|W[1-3])$/.test(rec.ref)) return 'a notice needs a ref (a stop id or a warning rule)';
  return { type: 'notice', channel: rec.channel, ref: rec.ref };
}

// The lock around a run log's read-then-append (nextStopId, then the stop): a file made with O_EXCL, OUTSIDE the
// committed folder, so it can never be committed: in the clone's git common dir (where S07's stop file lives), or,
// for a folder in no git repo, the system's temp folder under a name from the folder's path. A lock older than
// LOCK_STALE_MS is taken as left by a process that died; a waiter waits longer than that (LOCK_WAIT_MS), so a live
// holder is never broken by a waiter that gave up early. A stale lock is renamed away first and checked again, so
// two waiters cannot both remove a fresh lock; the holder removes only its own lock (its token inside).
export const LOCK_STALE_MS = 10_000;
export const LOCK_WAIT_MS = 15_000;
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const runLogRel = (goalId) => `${recordDir(goalId)}/${RECORD_FILES.runLog}`;
export function runLogLockPath(root, goalId) {
  must(goalId);
  const stop = stopFilePath(root);
  if (stop) return path.join(path.dirname(stop), `yad-autopilot-runlog-${goalId}.lock`);
  let real = root;
  try { real = fs.realpathSync(root); } catch { /* as given */ }
  return path.join(os.tmpdir(), `yad-autopilot-runlog-${sha256(real).slice(0, 16)}-${goalId}.lock`);
}
let lockSeq = 0;
const readLock = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
export function withRunLogLock(root, goalId, fn, { waitMs = LOCK_WAIT_MS, staleMs = LOCK_STALE_MS, lockPath } = {}) {
  must(goalId);
  const dir = abs(root, recordDir(goalId));
  refuseLinkedWrite(path.join(dir, RECORD_FILES.runLog), root);
  fs.mkdirSync(dir, { recursive: true });
  refuseLinkedWrite(path.join(dir, RECORD_FILES.runLog), root);
  const lock = lockPath ?? runLogLockPath(root, goalId);
  const within = path.dirname(lock);
  const token = `${process.pid}-${Date.now()}-${++lockSeq}`;
  const until = Date.now() + waitMs;
  for (;;) {
    let fd;
    try { fd = fs.openSync(lock, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o644); } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      let age;
      try { age = Date.now() - fs.lstatSync(lock).mtimeMs; } catch { continue; }
      if (age > staleMs) {
        const aside = `${lock}.stale-${token}`;
        try { fs.renameSync(lock, aside); } catch { continue; /* another waiter moved it first */ }
        let asideAge = 0;
        try { asideAge = Date.now() - fs.lstatSync(aside).mtimeMs; } catch { /* gone */ }
        // What was moved is fresh (a new holder took the lock in between): put it back if the place is free.
        if (asideAge <= staleMs) { try { fs.linkSync(aside, lock); } catch { /* the place is taken */ } }
        try { removeFile(aside, { within }); } catch { /* gone already */ }
        continue;
      }
      if (Date.now() > until) throw new Error(`record: the run log of ${goalId} is locked by another process (${lock})`, { cause: e });
      sleep(5);
      continue;
    }
    try { fs.writeSync(fd, token); } finally { fs.closeSync(fd); }
    break;
  }
  try { return fn(); } finally {
    if (readLock(lock) === token) { try { removeFile(lock, { within }); } catch { /* gone already */ } }
  }
}

// Append one record to `autopilot/<goal-id>/run-log.jsonl`, with `t` (UTC, from `now`) and `goalId` first: one
// write to a file opened with O_APPEND (and O_NOFOLLOW, after the no-linked-folder check), so two writers never lose
// a line. Inside the run-log lock unless `locked` says the caller holds it. → the record as written.
export function appendRunLog(root, goalId, record, { now = Date.now(), locked = false } = {}) {
  must(goalId);
  const rec = runLogRecord(record);
  if (typeof rec === 'string') throw new Error(`record: run-log: ${rec}`);
  const line = { t: new Date(now).toISOString(), goalId, ...rec };
  const write = () => {
    const p = abs(root, runLogRel(goalId));
    refuseLinkedWrite(p, root);
    const fd = fs.openSync(p, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW, 0o644);
    try {
      if (!fs.fstatSync(fd).isFile()) throw new Error(`record: ${runLogRel(goalId)} is not a plain file`);
      // A last line with no newline (a hand edit) is ended first, in the same write.
      const size = fs.fstatSync(fd).size;
      let lead = '';
      if (size > 0) {
        const b = Buffer.alloc(1);
        const r = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
        try { fs.readSync(r, b, 0, 1, size - 1); } finally { fs.closeSync(r); }
        if (b[0] !== 0x0a) lead = '\n';
      }
      fs.writeSync(fd, `${lead}${JSON.stringify(line)}\n`);
    } finally { fs.closeSync(fd); }
  };
  if (locked) write();
  else withRunLogLock(root, goalId, write);
  return line;
}

// The id the next stop of a goal takes: `stop-<n>`, one more than the highest already in its run log.
export function nextStopId(records = []) {
  let n = 0;
  for (const r of records) {
    const m = r?.type === 'stop' && typeof r.id === 'string' ? /^stop-([1-9][0-9]*)$/.exec(r.id) : null;
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `stop-${n + 1}`;
}
