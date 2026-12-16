// EP-autopilot-S05: `yad auto plan`, `choose` and `status`, the decision record, and the first test on the 9
// engine issues. TC-29 to TC-36, TC-45, and the CLI half of TC-18 to TC-20.
// Every case runs on a temp Product with its own HOME and env, and a fake `gh`: no test reaches the network,
// the real home or this machine's session logs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_CAPTURE = '0';

const R = await import('./auto/record.mjs');
const { stableStringify } = await import('./auto/model.mjs');

const hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const tmp = (name = 'yad-plan-') => fs.mkdtempSync(path.join(os.tmpdir(), name));
// Every file under a folder, sorted, `/` form.
const tree = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => f.split(path.sep).join('/')).sort() : []);

// ---- T02: the decision record writer ---------------------------------------------------------------------

test('record: a goal id is G- and lower-case words, at most 64 characters; nothing else reaches a path', () => {
  for (const ok of ['G-engine-nine', 'G-x', 'G-a1-b2', `G-${'a'.repeat(62)}`]) assert.equal(R.goalIdOk(ok), true, ok);
  for (const bad of ['', 'G-', 'g-x', 'G-X', 'G-a--b', 'G-a-', 'G-../x', 'G-a/b', 'G-a.b', 'G-a b', 'x', `G-${'a'.repeat(63)}`, null, 7]) {
    assert.equal(R.goalIdOk(bad), false, String(bad));
  }
  const T = tmp();
  try {
    assert.throws(() => R.writeDecision(T, '../x', {}), /not a goal id/);
    assert.throws(() => R.writePlanRecord(T, 'G-a/b', {}), /not a goal id/);
    assert.throws(() => R.writeAutopilotFile(T, 'epics/x.json', '{}'), /not under autopilot/);
    assert.throws(() => R.writeAutopilotFile(T, 'autopilot/../x.json', '{}'), /not under autopilot/);
    assert.throws(() => R.writeAutopilotFile(T, 'docs/other.md', 'x'), /not under autopilot/);
    assert.deepEqual(tree(T), [], 'nothing written');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('record: plan writes goal, inputs, plan and the link page; choose writes the decision; both read back', () => {
  const T = tmp();
  try {
    const planText = stableStringify({ b: 1, a: { d: 2, c: 3 } });
    const written = R.writePlanRecord(T, 'G-x', { goal: { z: 1, goalId: 'G-x' }, inputsText: '{}\n', planText, page: '# G-x\n' });
    assert.deepEqual(written, ['autopilot/G-x/goal.json', 'autopilot/G-x/inputs.json', 'autopilot/G-x/plan.json', 'docs/autopilot/G-x.md']);
    assert.deepEqual(tree(T), ['autopilot', 'autopilot/G-x', 'autopilot/G-x/goal.json', 'autopilot/G-x/inputs.json', 'autopilot/G-x/plan.json', 'docs', 'docs/autopilot', 'docs/autopilot/G-x.md']);
    assert.equal(fs.readFileSync(path.join(T, 'autopilot/G-x/goal.json'), 'utf8'), '{\n  "goalId": "G-x",\n  "z": 1\n}\n', 'stable form');
    let r = R.readPlanRecord(T, 'G-x');
    assert.equal(r.planText, planText);
    assert.equal(r.planSha, hex(planText));
    assert.deepEqual(r.plan, { a: { c: 3, d: 2 }, b: 1 });
    assert.equal(r.decision, null);
    assert.equal(R.writeDecision(T, 'G-x', { track: 'classic', goalId: 'G-x' }), 'autopilot/G-x/decision.json');
    r = R.readPlanRecord(T, 'G-x');
    assert.deepEqual(r.decision, { goalId: 'G-x', track: 'classic' });
    // An unchanged file is not rewritten.
    const p = path.join(T, 'autopilot/G-x/plan.json');
    const before = fs.statSync(p).mtimeMs;
    fs.utimesSync(p, new Date(1000), new Date(1000));
    R.writePlanRecord(T, 'G-x', { goal: { z: 1, goalId: 'G-x' }, inputsText: '{}\n', planText, page: '# G-x\n' });
    assert.equal(fs.statSync(p).mtimeMs, 1000, `unchanged (was ${before})`);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('record: no plan, a broken plan, or a bad id read as no record; the run log skips lines that are not records', () => {
  const T = tmp();
  try {
    assert.equal(R.readPlanRecord(T, 'G-x'), null);
    assert.equal(R.readPlanRecord(T, '../G-x'), null);
    fs.mkdirSync(path.join(T, 'autopilot/G-x'), { recursive: true });
    fs.writeFileSync(path.join(T, 'autopilot/G-x/plan.json'), '{ not json');
    assert.equal(R.readPlanRecord(T, 'G-x'), null);
    fs.writeFileSync(path.join(T, 'autopilot/G-x/plan.json'), '[1]');
    assert.equal(R.readPlanRecord(T, 'G-x'), null);
    assert.deepEqual(R.readRunLog(T, 'G-x'), []);
    fs.writeFileSync(path.join(T, 'autopilot/G-x/run-log.jsonl'), '{"type":"warning","rule":"W1"}\nnot json\n[1]\n\n{"type":"stop","rule":"S6"}\n');
    assert.deepEqual(R.readRunLog(T, 'G-x').map((x) => x.rule), ['W1', 'S6']);
    assert.deepEqual(R.readRunLog(T, 'bad'), []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('record: a linked folder on the way is refused, so a write never lands where a link points', { skip: process.platform === 'win32' }, () => {
  const T = tmp();
  const elsewhere = tmp('yad-plan-elsewhere-');
  try {
    fs.symlinkSync(elsewhere, path.join(T, 'autopilot'));
    assert.throws(() => R.writeDecision(T, 'G-x', { a: 1 }));
    assert.deepEqual(tree(elsewhere), []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(elsewhere, { recursive: true, force: true }); }
});

// ---- T03: the calibration goes through the same writer ---------------------------------------------------

test('record: yad auto calibrate\'s file is written through record.mjs, in the same stable form', { skip: process.platform === 'win32' }, async () => {
  const { writeCalibration, CALIBRATION_FILE } = await import('./auto/calibrate.mjs');
  const T = tmp();
  const elsewhere = tmp('yad-plan-elsewhere-');
  try {
    const cal = { tokens: { b: 1, a: 2 }, calibrationVersion: 1 };
    assert.equal(writeCalibration(T, cal), CALIBRATION_FILE);
    assert.equal(fs.readFileSync(path.join(T, CALIBRATION_FILE), 'utf8'), stableStringify(cal));
    // A linked autopilot/ folder is refused by the one writer.
    fs.rmSync(path.join(T, 'autopilot'), { recursive: true });
    fs.symlinkSync(elsewhere, path.join(T, 'autopilot'));
    assert.throws(() => writeCalibration(T, cal));
    assert.deepEqual(tree(elsewhere), []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(elsewhere, { recursive: true, force: true }); }
});
