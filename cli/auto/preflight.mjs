// EP-autopilot-S08 — the preflight: the start conditions of an Autopilot run (architecture: the `preflight.mjs` row;
// the S8 rule of cli/auto/stops.mjs). Built and tested here as a function; its caller is `yad auto run` (S08 of
// EP-autopilot-run). It refuses with YAD-AUTO-PREFLIGHT and lists each failed condition, with the exact settings
// steps that `yad ci check` gives for it, when:
//   checks-required   — a code repo's expected checks are not required before a merge (ciCheck's `required-checks` row);
//   main-protected    — the Product's main branch is not protected (its `protected` and `force-push` rows);
//   no-p0             — an `engine` P0 bug is open, or the engine tracker could not be read;
//   not-stopped       — the stop switch is on (S07's stop file or the committed kill switch);
//   lock-on           — a part of the lock is off;
// and, from EP-autopilot-run-S06, for the goal it is asked about:
//   solo              — the Product is in team mode;
//   decision          — the recorded choice is missing, or no longer matches its plan (decisionState, plan.mjs);
//   ready             — no epic of the goal is ready-for-build with its reviews approved by a person (readyNow, intake.mjs);
//   run-lock          — a run is going in this clone, or this is an Autopilot run's own session (readRunLock, lock.mjs);
//   gate-token        — the Product has no SDLC_GATE_TOKEN secret, or it could not be read (readGateToken, ci-check.mjs);
//   session-integrity — an S10 check fails for a code repo of the goal (repoIntegrity, integrity.mjs).
// Every condition starts failed. A row passes only when its reader answered and the answer passes: a reader that
// throws, answers nothing, or answers something it cannot use leaves its row failed, with a message that says so.
// It writes nothing: no file, no lock, no record.
//
// For its caller (S08): a refusal is the answer, but a caller must still treat a throw from here as a refusal too.
// `decision` and `ready` each read inputs.json on their own, so the file could change between the two reads: when
// S08 takes the run lock it should check `planSha` and `inputsSha` again (decisionState) before the run starts.
import os from 'node:os';
import path from 'node:path';
import { ciCheck, readGateToken } from '../ci-check.mjs';
import { isSolo } from '../gate.mjs';
import { buildIssues } from '../issues.mjs';
import { forTerminal, isPlainObject, readJSON } from '../lib.mjs';
import { productConfigPath } from '../manifest.mjs';
import { INTEGRITY_STEPS, repoIntegrity } from './integrity.mjs';
import { readyNow } from './intake.mjs';
import { lockState, partsOff, readRunLock, stopState } from './lock.mjs';
import { decisionState } from './plan.mjs';
import { goalIdOk } from './record.mjs';
import { PRECONDITIONS, integrityRule, preconditionRule } from './stops.mjs';

export const P0_REPO = 'engine';

// The open P0 bugs of the engine repo, from the issue read: { read, refs, why }. Refs only, never titles.
export function readP0(root, { repo = P0_REPO, runner, env, build = buildIssues } = {}) {
  const r = build(root, { ...(runner ? { runner } : {}), ...(env ? { env } : {}) });
  const seen = r.repos.find((x) => x.label === repo);
  if (!seen || !seen.read) return { read: false, refs: [], why: seen ? seen.why : `${repo} is not a registered repo` };
  // A partial read could miss an open P0: it counts as not read.
  if (seen.partial) return { read: false, refs: [], why: 'not every item was read' };
  const refs = r.items.filter((i) => i.repo === repo && i.state === 'open' && i.priority === 'P0' && i.type === 'bug').map((i) => i.ref).sort();
  return { read: true, refs, why: null };
}

// One failed condition from a `yad ci check` row: its message, url and steps, word for word.
function fromRow(condition, repo, rowId, row) {
  if (!row) {
    return { condition, repo, row: rowId, message: `${repo}: the \`${rowId}\` row of \`yad ci check\` is missing`, steps: ['Run `yad ci check` and fix what it lists.'] };
  }
  return { condition, repo, row: rowId, status: row.status, message: `${repo}: ${row.message}`,
    ...(row.fix?.url ? { url: row.fix.url } : {}), steps: Array.isArray(row.fix?.steps) && row.fix.steps.length ? [...row.fix.steps] : ['Run `yad ci check` and fix what it lists.'] };
}

// The steps of the new rows (EP-autopilot-run-S06 R5, R7, R9, R10), from UI design sections 1 and 2.
const SOLO_STEP = '`yad mode solo` switches it (the person\'s decision).';
const readyStep = (goalId) => `finish Shape for one epic (its stories and test cases approved), then \`yad auto plan <goal> --id ${goalId}\` and choose again.`;
const TOKEN_STEP = 'create the token and add it as a repository secret (your step); see docs/branch-protection.md';
const LOGIN_STEP = 'then check the login: `gh auth status` (or `glab auth status`)';
// plan.mjs words a bad goal id this way too; it keeps its own copy private.
const GOAL_ID_STEP = 'a goal id is G- and lower-case words joined by -, at most 64 characters (G-engine-nine)';
const RERUN_STEP = 'Fix what the message names, then run the preflight again.';

// Why a reader gave no answer: its error's message, made safe and short.
const whyThrown = (e) => { try { return forTerminal(String(e?.message ?? e)).slice(0, 200); } catch { return 'an error that cannot be shown'; } };
// A text cut to about 80 characters, for a value that goes into a message (a goal id, a reader's reason).
const cut = (s, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
// A list of strings, or [] (an answer's steps, or a repo list).
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);
// `HH:MM` of an ISO time, in UTC.
const hhmm = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toISOString().slice(11, 16) : '??:??'; };

// → { ok: true, goalId, passed, failed: [], notReady } or { ok: false, code: 'YAD-AUTO-PREFLIGHT', rule: 'S8', goalId,
// message, hint, passed, failed: [{ condition, … }], notReady }. Every reader is injectable, so a test makes no
// platform call and runs no real `claude`: `ci(root)` and `p0(root)` (the platform reads), `decision(root, goalId)`,
// `ready(root, goalId)`, `runLock(root)`, `gateToken(root, { runner, env })` and `integrity(root, repos, opts)`.
// `env` and `home` are the lock's (and S10's); `sessionSettings` and `guardPath` go to S10 (Owner decision 8);
// `runner` goes to the readers that run a program (`gh`, `glab`, `git`, `claude`).
export function preflight(root, goalId, {
  ci = (r, o) => ciCheck(r, o), p0 = (r, o) => readP0(r, o), env = process.env, home = os.homedir(),
  decision = decisionState, ready = readyNow, runLock = readRunLock, gateToken = readGateToken, integrity = repoIntegrity,
  sessionSettings, guardPath, runner,
} = {}) {
  const details = [];
  // A condition is failed until its row proves it (R3).
  const facts = Object.fromEntries(PRECONDITIONS.map((c) => [c, false]));
  const fail = (d) => { details.push(d); };
  // One row: `fn` pushes its failures and answers true only when the row passed. A throw fails the row with its
  // reason; a row that did not pass always has at least one entry.
  const check = (condition, fn) => {
    const before = details.length;
    let passed = false;
    try { passed = fn() === true; } catch (e) {
      fail({ condition, message: `the ${condition} check could not be read (${whyThrown(e)})`, steps: [RERUN_STEP] });
    }
    if (passed && details.length === before) facts[condition] = true;
    else if (details.length === before) fail({ condition, message: `the ${condition} check gave no answer`, steps: [RERUN_STEP] });
  };
  const goalOk = goalIdOk(goalId);
  let goal;
  try { goal = cut(forTerminal(String(goalId))); } catch { goal = '(a goal id that cannot be shown)'; }

  // `yad ci check` feeds two rows. A read that throws fails both, naming why.
  let report = null;
  let ciWhy = null;
  try { report = ci(root, { runner, env }) ?? {}; } catch (e) { ciWhy = whyThrown(e); }
  const repos = Array.isArray(report?.repos) ? report.repos : [];
  const row = (r, id) => (Array.isArray(r.findings) ? r.findings.find((f) => f.id === id) : null) ?? null;
  const ciUnread = (condition) => fail({ condition, message: `\`yad ci check\` could not be read (${ciWhy})`, steps: ['Run `yad ci check` and fix what it lists.'] });
  check('checks-required', () => {
    if (ciWhy) return ciUnread('checks-required');
    let ok = true;
    // No code repo checked is not "every code repo's checks are required": it fails.
    if (!repos.some((x) => x.kind === 'code')) { ok = false; fail({ condition: 'checks-required', message: 'no code repo was checked by `yad ci check`, so no check is known to be required', steps: ['Connect the code repos (`yad repo list`), then run `yad ci check` and fix what it lists.'] }); }
    for (const r of repos.filter((x) => x.kind === 'code')) {
      const f = row(r, 'required-checks');
      if (f?.status !== 'ok') { ok = false; fail(fromRow('checks-required', r.name, 'required-checks', f)); }
    }
    return ok;
  });
  check('main-protected', () => {
    if (ciWhy) return ciUnread('main-protected');
    const product = repos.find((x) => x.kind === 'product');
    if (!product) return fail({ condition: 'main-protected', repo: 'Product', message: 'the Product was not checked by `yad ci check`', steps: ['Run `yad ci check` in the Product and fix what it lists.'] });
    let ok = true;
    for (const id of ['protected', 'force-push']) {
      const f = row(product, id);
      if (f?.status !== 'ok') { ok = false; fail(fromRow('main-protected', product.name, id, f)); }
    }
    return ok;
  });

  check('no-p0', () => {
    let bugs;
    try { bugs = p0(root, { runner, env }) ?? { read: false, refs: [], why: 'no answer' }; } catch (e) { bugs = { read: false, refs: [], why: whyThrown(e) }; }
    if (bugs.read !== true) return fail({ condition: 'no-p0', repo: P0_REPO, message: `the ${P0_REPO} issues could not be read (${bugs.why ?? 'no answer'}), so an open P0 bug is not ruled out`, steps: ['Fix the platform read (`yad issues --json` shows why), then run the preflight again.'] });
    if (bugs.refs.length) return fail({ condition: 'no-p0', repo: P0_REPO, refs: [...bugs.refs], message: `${bugs.refs.length} open ${P0_REPO} P0 bug(s): ${bugs.refs.join(', ')}`, steps: ['Fix or close the open P0 bug(s) first, then run the preflight again.'] });
    return Array.isArray(bugs.refs);
  });

  check('not-stopped', () => {
    const stop = stopState(root);
    if (stop.stopped) {
      return fail({ condition: 'not-stopped', message: stop.source === 'kill' ? 'the committed kill switch is on' : 'Autopilot is stopped on this clone',
        steps: [stop.source === 'kill' ? '`yad unkill` turns the kill switch off (the person\'s decision).' : 'Only the person clears it: `yad auto stop --clear`.'] });
    }
    return stop.stopped === false;
  });

  check('lock-on', () => {
    const lock = lockState(root, env, home);
    if (!lock.on) return fail({ condition: 'lock-on', parts: partsOff(lock), message: `the lock is not fully on: ${partsOff(lock).join(', ')} off`, steps: ['Turn every lock part on (the person\'s acts): `"autopilot": true` in .sdlc/product.json, `YAD_AUTOPILOT=1`, and ~/.config/yadflow/autopilot-owner.'] });
    return lock.on === true;
  });

  // R5: the Product settings, read once; a file that is missing or cannot be read is not solo mode.
  check('solo', () => {
    const settings = root ? readJSON(productConfigPath(root), null) : null;
    if (!isPlainObject(settings)) {
      const where = root ? forTerminal(path.relative(root, productConfigPath(root)).split(path.sep).join('/')) : 'no Product folder';
      return fail({ condition: 'solo', message: `the Product settings (${where}) could not be read, so solo mode is not known`, steps: [SOLO_STEP] });
    }
    if (!isSolo(settings)) return fail({ condition: 'solo', message: 'the Product is in team mode; an Autopilot run needs solo mode', steps: [SOLO_STEP] });
    return true;
  });

  // A goal id that is not one fails the three rows that read the goal, and nothing is read for it (R2).
  const badGoal = (condition) => fail({ condition, message: `"${goal}" is not a goal id`, steps: [GOAL_ID_STEP] });

  // R6: the recorded choice, checked again now.
  check('decision', () => {
    if (!goalOk) return badGoal('decision');
    const d = decision(root, goalId);
    if (d?.ok === true && typeof d.scope === 'string' && typeof d.scenario === 'string' && typeof d.planSha === 'string') return true;
    if (d?.ok === false && typeof d.message === 'string' && d.message) {
      const steps = strings(d.steps).map((x) => forTerminal(x));
      return fail({ condition: 'decision', message: forTerminal(d.message), steps: steps.length ? steps : [`\`yad auto choose ${goal} --track autopilot --scope build\``] });
    }
    return fail({ condition: 'decision', message: `the choice for ${goal} could not be read`, steps: [`\`yad auto choose ${goal} --track autopilot --scope build\``] });
  });

  // R7: the goal's epics, checked again now. Its `repos` are the ones S10 checks (R16).
  let epics = null;
  let epicsWhy = 'no answer';
  if (goalOk) {
    try {
      const r = ready(root, goalId);
      if (r?.read === true && Array.isArray(r.ready) && Array.isArray(r.notReady) && Array.isArray(r.repos)) epics = r;
      else if (r?.read === false && typeof r.why === 'string') epicsWhy = cut(forTerminal(r.why));
    } catch (e) { epicsWhy = whyThrown(e); }
  }
  let notReady = [];
  try {
    if (epics) {
      notReady = epics.notReady.filter((x) => isPlainObject(x) && typeof x.id === 'string' && typeof x.why === 'string').map((x) => ({ id: x.id, why: x.why }))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
  } catch (e) { epics = null; epicsWhy = whyThrown(e); notReady = []; }
  check('ready', () => {
    if (!goalOk) return badGoal('ready');
    if (!epics) return fail({ condition: 'ready', message: `the epics of ${goal} could not be read (${epicsWhy})`, steps: [readyStep(goal)] });
    if (strings(epics.ready).length) return true;
    const list = notReady.map((x) => `${forTerminal(x.id)} (${forTerminal(x.why)})`).join(', ');
    return fail({ condition: 'ready', ...(notReady.length ? { notReady: notReady.map((x) => ({ ...x })) } : {}),
      message: `no epic of ${goal} is ready-for-build with its stories and test cases approved by a person${list ? `; not ready: ${list}` : ''}`, steps: [readyStep(goal)] });
  });

  // R9: the run marker first, then the lock file.
  check('run-lock', () => {
    const marker = env?.YAD_AUTOPILOT_RUN;
    if (marker !== undefined && marker !== null && marker !== '') {
      return fail({ condition: 'run-lock', message: 'this command is refused inside an Autopilot run', steps: ['run `yad auto run` from your own terminal, not from an agent session'] });
    }
    const lock = runLock(root);
    if (lock?.held === false) return true;
    const where = lock?.path ? forTerminal(lock.path) : 'git could not name this clone\'s folder';
    const good = lock?.held === true && lock.unreadable !== true && typeof lock.runId === 'string' && Number.isInteger(lock.pid) && goalIdOk(lock.goalId);
    if (!good) return fail({ condition: 'run-lock', message: `the run lock could not be read (${where})`, steps: ['look at the file; remove it yourself only if no run is going'] });
    const runId = forTerminal(lock.runId);
    if (lock.alive === false) {
      return fail({ condition: 'run-lock', message: `a run lock is left in this clone: ${runId} (pid ${lock.pid}, no longer running)`,
        steps: [`\`yad auto resume ${lock.goalId}\` takes it over (S09)`] });
    }
    return fail({ condition: 'run-lock', message: `a run is already going in this clone: ${runId} (pid ${lock.pid}, started ${hhmm(lock.startedAt)} UTC)`, steps: ['wait for it to end, or stop it: `yad auto stop`'] });
  });

  // R10: the secret is read by name, with a GET only; its value is never kept.
  check('gate-token', () => {
    const t = gateToken(root, { runner, env });
    if (t?.read === true && t.present === true) return true;
    if (t?.read === true && t.present === false) return fail({ condition: 'gate-token', message: 'the Product has no SDLC_GATE_TOKEN secret, so gate-sync cannot push to a protected main', steps: [TOKEN_STEP] });
    const why = typeof t?.why === 'string' && t.why ? cut(forTerminal(t.why)) : 'no answer';
    return fail({ condition: 'gate-token', message: `the Product's secrets could not be read (${why}), so SDLC_GATE_TOKEN is not known to be there`, steps: [TOKEN_STEP, LOGIN_STEP] });
  });

  // R16: S10 in base mode for each code repo of the goal; each must answer once, with no failed check, and its
  // facts must pass the S10 rule too (a `failed: []` beside a false fact is not a pass).
  check('session-integrity', () => {
    if (!goalOk) return badGoal('session-integrity');
    const names = epics ? [...new Set(strings(epics.repos))] : [];
    if (!names.length) return fail({ condition: 'session-integrity', message: `no code repo of ${goal} to check`, steps: [readyStep(goal)] });
    const got = integrity(root, names, { runner, env, home, sessionSettings, guardPath });
    const answers = Array.isArray(got) ? got : [];
    const bad = [];
    for (const repo of names) {
      const all = answers.filter((x) => isPlainObject(x) && x.repo === repo);
      if (all.length > 1) { bad.push({ repo, failed: [], message: `${forTerminal(repo)}: answered more than once` }); continue; }
      const a = all[0];
      const listed = a && Array.isArray(a.failed) && a.failed.every((x) => typeof x === 'string' && x) ? a.failed : null;
      if (!listed) { bad.push({ repo, failed: [], message: `${forTerminal(repo)}: not checked` }); continue; }
      const failed = listed.length ? listed : (integrityRule(isPlainObject(a.facts) ? a.facts : {})?.failed ?? []);
      if (failed.length) bad.push({ repo, failed, message: `${forTerminal(repo)}: ${failed.map(forTerminal).join(', ')}` });
    }
    if (!bad.length) return true;
    const ids = [...new Set(bad.flatMap((b) => b.failed))];
    const steps = ids.filter((id) => Object.hasOwn(INTEGRITY_STEPS, id)).map((id) => INTEGRITY_STEPS[id]);
    return fail({ condition: 'session-integrity', repos: bad.map((b) => ({ repo: b.repo, failed: [...b.failed] })),
      message: bad.map((b) => b.message).join('; '), steps: steps.length ? steps : [RERUN_STEP] });
  });

  // The table decides which conditions failed (S8); the details say why and what to do.
  const passed = PRECONDITIONS.filter((c) => facts[c] === true);
  const s8 = preconditionRule(facts);
  if (!s8) return { ok: true, goalId, passed, failed: [], notReady };
  // A failed condition always has an entry that says so.
  for (const c of s8.failed) if (!details.some((d) => d.condition === c)) fail({ condition: c, message: `the ${c} check did not pass`, steps: [RERUN_STEP] });
  const order = (d) => PRECONDITIONS.indexOf(d.condition);
  const failed = details.filter((d) => s8.failed.includes(d.condition)).sort((a, b) => order(a) - order(b));
  return {
    ok: false, code: 'YAD-AUTO-PREFLIGHT', rule: 'S8', goalId,
    message: `Autopilot cannot start ${goal}: ${s8.failed.length} of ${PRECONDITIONS.length} checks failed (${s8.failed.join(', ')})`,
    hint: 'each failed condition lists its steps; a platform setting is the person\'s to change. Then run it again.',
    passed, failed, notReady,
  };
}

// S11 adds two rows that run only with --merge; the `✓` line names the total they make (UI design section 1).
const MERGE_ROWS = 2;

// The refusal text of a preflight answer (UI design section 1): an array of lines, [] for a passed answer. Pure: it
// reads no file and counts only from the answer, so it stays right as the row list grows. `color` is lib's `c`, or
// null for plain text; only the `→` lines are painted (yellow). Each line is made safe for the terminal before it is
// painted, so a value read from a file cannot print a control character or start a line of its own.
export function preflightLines(answer, { verbose = false, color = null } = {}) {
  if (!answer || answer.ok !== false) return [];
  const failed = Array.isArray(answer.failed) ? answer.failed : [];
  const passed = Array.isArray(answer.passed) ? answer.passed : [];
  const n = new Set(failed.map((d) => d?.condition)).size;
  const total = n + passed.length;
  const goal = answer.goalId;
  const line = (s) => forTerminal(s);
  const hint = (s) => (color ? color.yellow(line(s)) : line(s));
  const lines = [line(`✗ Autopilot cannot start ${goal ?? ''}: ${n} of ${total} checks failed`)];
  for (const d of failed) {
    lines.push(line(`  ✗ ${d?.condition ?? ''}: ${d?.message ?? ''}`));
    for (const step of Array.isArray(d?.steps) ? d.steps : []) lines.push(hint(`    → ${step}`));
    if (d?.url) lines.push(hint(`    → ${d.url}`));
  }
  if (verbose) for (const id of passed) lines.push(line(`  ✓ ${id}`));
  else if (passed.length) lines.push(line(`  ✓ ${passed.length} other checks passed (${total + MERGE_ROWS} with --merge)`));
  lines.push(line(`  next: fix these, then run yad auto run ${goal ?? ''} again`));
  return lines;
}
