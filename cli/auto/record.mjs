// EP-autopilot-S05 — the decision record (contract: Data model; architecture D6, D8). The ONLY code that writes
// under a Product's `autopilot/` folder and `docs/autopilot/`: `yad auto plan` (goal.json, inputs.json, plan.json and
// the link page), `yad auto choose` (decision.json) and `yad auto calibrate` (calibration.json). S08 and S09 add
// the run log and the actor blocks here.
//
// Every write is atomic and never follows a linked folder (lib.mjs writeFileAtomic). JSON is written in the stable
// form of S02's model (sorted keys, two spaces, one final newline), so a file's sha256 is the plan's own hash.
import path from 'node:path';
import { readPlainFile, writeFileAtomic } from '../lib.mjs';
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

// The records of a goal's run log, one object per line; a line that is not a JSON object is skipped.
export function readRunLog(root, goalId) {
  if (!goalIdOk(goalId)) return [];
  const t = readText(root, `${recordDir(goalId)}/${RECORD_FILES.runLog}`);
  if (t === null) return [];
  const out = [];
  for (const line of t.split('\n')) {
    if (!line.trim()) continue;
    try { const o = JSON.parse(line); if (o && typeof o === 'object' && !Array.isArray(o)) out.push(o); } catch { /* not a record */ }
  }
  return out;
}
