// EP-autopilot-S08 — the preflight: the start conditions of an Autopilot run (architecture: the `preflight.mjs` row;
// the S8 rule of cli/auto/stops.mjs). Built and tested here as a function; its caller is `yad auto run`, in the next
// epic. It refuses with YAD-AUTO-PREFLIGHT and lists each failed condition, with the exact settings steps that
// `yad ci check` gives for it, when:
//   checks-required — a code repo's expected checks are not required before a merge (ciCheck's `required-checks` row);
//   main-protected  — the Product's main branch is not protected (its `protected` and `force-push` rows);
//   no-p0           — an `engine` P0 bug is open, or the engine tracker could not be read;
//   not-stopped     — the stop switch is on (S07's stop file or the committed kill switch);
//   lock-on         — a part of the lock is off.
// A row that is `unknown` or missing fails too: a start condition that is not known to hold is not met.
import os from 'node:os';
import { ciCheck } from '../ci-check.mjs';
import { buildIssues } from '../issues.mjs';
import { forTerminal } from '../lib.mjs';
import { lockState, partsOff, stopState } from './lock.mjs';
import { PRECONDITIONS, preconditionRule } from './stops.mjs';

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

// → { ok: true, failed: [] } or { ok: false, code: 'YAD-AUTO-PREFLIGHT', message, hint, failed: [{ condition, … }] }.
// `ci(root)` and `p0(root)` are injectable (tests: no platform call); `env` and `home` are the lock's.
export function preflight(root, { ci = (r) => ciCheck(r), p0 = (r) => readP0(r), env = process.env, home = os.homedir() } = {}) {
  const details = [];
  const facts = Object.fromEntries(PRECONDITIONS.map((c) => [c, true]));
  const fail = (d) => { facts[d.condition] = false; details.push(d); };

  const report = ci(root) ?? {};
  const repos = Array.isArray(report.repos) ? report.repos : [];
  const row = (r, id) => (Array.isArray(r.findings) ? r.findings.find((f) => f.id === id) : null) ?? null;
  // No code repo checked is not "every code repo's checks are required": it fails.
  if (!repos.some((x) => x.kind === 'code')) fail({ condition: 'checks-required', message: 'no code repo was checked by `yad ci check`, so no check is known to be required', steps: ['Connect the code repos (`yad repo list`), then run `yad ci check` and fix what it lists.'] });
  for (const r of repos.filter((x) => x.kind === 'code')) {
    const f = row(r, 'required-checks');
    if (f?.status !== 'ok') fail(fromRow('checks-required', r.name, 'required-checks', f));
  }
  const product = repos.find((x) => x.kind === 'product');
  if (!product) fail({ condition: 'main-protected', repo: 'Product', message: 'the Product was not checked by `yad ci check`', steps: ['Run `yad ci check` in the Product and fix what it lists.'] });
  else for (const id of ['protected', 'force-push']) {
    const f = row(product, id);
    if (f?.status !== 'ok') fail(fromRow('main-protected', product.name, id, f));
  }

  const bugs = p0(root) ?? { read: false, refs: [], why: 'no answer' };
  if (!bugs.read) fail({ condition: 'no-p0', repo: P0_REPO, message: `the ${P0_REPO} issues could not be read (${bugs.why ?? 'no answer'}), so an open P0 bug is not ruled out`, steps: ['Fix the platform read (`yad issues --json` shows why), then run the preflight again.'] });
  else if (bugs.refs.length) fail({ condition: 'no-p0', repo: P0_REPO, refs: [...bugs.refs], message: `${bugs.refs.length} open ${P0_REPO} P0 bug(s): ${bugs.refs.join(', ')}`, steps: ['Fix or close the open P0 bug(s) first, then run the preflight again.'] });

  const stop = stopState(root);
  if (stop.stopped) {
    fail({ condition: 'not-stopped', message: stop.source === 'kill' ? 'the committed kill switch is on' : 'Autopilot is stopped on this clone',
      steps: [stop.source === 'kill' ? '`yad unkill` turns the kill switch off (the person\'s decision).' : 'Only the person clears it: `yad auto stop --clear`.'] });
  }

  const lock = lockState(root, env, home);
  if (!lock.on) fail({ condition: 'lock-on', parts: partsOff(lock), message: `the lock is not fully on: ${partsOff(lock).join(', ')} off`, steps: ['Turn every lock part on (the person\'s acts): `"autopilot": true` in .sdlc/product.json, `YAD_AUTOPILOT=1`, and ~/.config/yadflow/autopilot-owner.'] });

  // The table decides which conditions failed (S8); the details say why and what to do.
  const s8 = preconditionRule(facts);
  if (!s8) return { ok: true, failed: [] };
  const order = (d) => PRECONDITIONS.indexOf(d.condition);
  const failed = details.filter((d) => s8.failed.includes(d.condition)).sort((a, b) => order(a) - order(b));
  return {
    ok: false, code: 'YAD-AUTO-PREFLIGHT', rule: 'S8',
    message: `Autopilot cannot start: ${s8.failed.join(', ')}`,
    hint: 'each failed condition lists its steps; a platform setting is the person\'s to change. Then run it again.',
    failed,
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
