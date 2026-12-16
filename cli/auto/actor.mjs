// EP-autopilot-S09: honest records (contract: Data model, "The `actor` block", "Markers on commits and PRs";
// architecture flow 5 and the risk "agent records are self-declared in v1").
//
// An agent's act on Autopilot carries an `actor` block in the record it writes: a step closing (`closed`), a
// Build step close, a trust run or a ship. A record without one is a person's act, as it always was. The block
// is checked here, all or nothing: a block with a key missing, an extra key or a value out of range is not a
// block, so no record ever carries part of one.
//
// In v1 the block is the agent's own statement, written under the owner's login (the PR marker comment is
// posted with it). It is an audit trail, not proof, and every view that shows it says so (ACTOR_NOTE).
import { isPlainObject, run } from '../lib.mjs';
import { cliFor, platformReady } from '../platform.mjs';

// The block's keys, in the contract's order: a valid block is always written in this order.
export const ACTOR_KEYS = Object.freeze(['kind', 'track', 'run', 'role', 'assistant', 'assistantVersion', 'model', 'effort', 'session']);
export const ACTOR_ROLES = Object.freeze(['plan', 'build', 'review', 'merge']);
export const ACTOR_ASSISTANTS = Object.freeze(['claude-code', 'codex']);

// What every view says beside an agent's act (story S09, criterion 4).
export const ACTOR_NOTE = "the agent's own statement, made under the owner's login: an audit trail, not proof";

// A free-text value of the block: non-empty, at most 200 characters, and no control character (it is printed
// on other people's terminals, and a record is a file a person can edit).
const MAX_TEXT = 200;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const text = (v) => typeof v === 'string' && v.length > 0 && v.length <= MAX_TEXT && v.trim() === v && !CONTROL.test(v);

// The block in the contract's key order, or null when `a` is not exactly one.
export function actorBlock(a) {
  if (!isPlainObject(a)) return null;
  const keys = Object.keys(a);
  if (keys.length !== ACTOR_KEYS.length || !keys.every((k) => ACTOR_KEYS.includes(k))) return null;
  if (a.kind !== 'agent' || a.track !== 'autopilot') return null;
  if (!ACTOR_ROLES.includes(a.role) || !ACTOR_ASSISTANTS.includes(a.assistant)) return null;
  for (const k of ['run', 'assistantVersion', 'model', 'effort', 'session']) if (!text(a[k])) return null;
  return Object.fromEntries(ACTOR_KEYS.map((k) => [k, a[k]]));
}

// ---- The PR marker (gate-sync, architecture flow 5) --------------------------------------------------------

export const AUTOPILOT_LABEL = 'autopilot';
const MARKER = /<!--\s*yad-autopilot:([\s\S]*?)-->/g;

// One marker's JSON: exactly `run` and `actor`, a whole block, and the block's run is the marker's run.
function markerActor(raw) {
  let v;
  try { v = JSON.parse(raw.trim()); } catch { return { why: 'not JSON' }; }
  if (!isPlainObject(v)) return { why: 'not a JSON object' };
  const keys = Object.keys(v);
  if (keys.length !== 2 || !keys.includes('run') || !keys.includes('actor')) return { why: 'it must hold exactly "run" and "actor"' };
  if (!text(v.run)) return { why: '"run" is not a run id' };
  const actor = actorBlock(v.actor);
  if (!actor) return { why: '"actor" is not a whole actor block' };
  if (actor.run !== v.run) return { why: 'the actor\'s run is not the marker\'s run' };
  return { actor };
}

// What a merged PR/MR says about its actor: `{ actor }` to copy, `{ actor: null }` when it says nothing (no
// label and no marker: handled as today), or `{ actor: null, warning }` when it says something that cannot be
// copied whole. `facts` is `{ labels: [name], comments: [body] }`.
export function prActor(facts) {
  const labels = Array.isArray(facts?.labels) ? facts.labels.filter((l) => typeof l === 'string') : [];
  const labelled = labels.some((l) => l.toLowerCase() === AUTOPILOT_LABEL);
  const bodies = Array.isArray(facts?.comments) ? facts.comments.filter((b) => typeof b === 'string') : [];
  const raws = bodies.flatMap((b) => [...b.matchAll(MARKER)].map((m) => m[1]));
  if (!labelled && !raws.length) return { actor: null };
  if (!raws.length) return { actor: null, warning: `it has the ${AUTOPILOT_LABEL} label but no yad-autopilot marker comment` };
  if (!labelled) return { actor: null, warning: `it has a yad-autopilot marker comment but not the ${AUTOPILOT_LABEL} label` };
  const read = raws.map(markerActor);
  const bad = read.find((r) => !r.actor);
  if (bad) return { actor: null, warning: `its yad-autopilot marker is malformed (${bad.why})` };
  const one = JSON.stringify(read[0].actor);
  if (read.some((r) => JSON.stringify(r.actor) !== one)) return { actor: null, warning: 'it has yad-autopilot markers that say different things' };
  return { actor: read[0].actor };
}

// The labels and comments of PR/MR `n`, for `prActor`. Injectable (gate-sync's `autopilot` option); `runner`
// replaces the gh/glab calls. `{ ok, labels, comments }` or `{ ok: false, reason }`; never throws. `readPr`'s
// field list is left as it is: other tests fake it word for word.
export function autopilotFacts(platform, n, { cwd, runner = run } = {}) {
  const ready = runner !== run ? !!cliFor(platform) : platformReady(platform);
  if (!ready) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  const parse = (r, what) => {
    if (!r?.ok) return { error: r?.stderr || `${what} failed` };
    try { return { v: JSON.parse(r.stdout) }; } catch { return { error: `unreadable ${what} response` }; }
  };
  if (platform === 'gitlab') {
    const mr = parse(runner('glab', ['api', `projects/:id/merge_requests/${Number(n)}`], { cwd }), 'glab api merge_request');
    if (mr.error) return { ok: false, reason: mr.error };
    const notes = parse(runner('glab', ['api', `projects/:id/merge_requests/${Number(n)}/notes?per_page=100`], { cwd }), 'glab api notes');
    if (notes.error) return { ok: false, reason: notes.error };
    return {
      ok: true,
      labels: Array.isArray(mr.v?.labels) ? mr.v.labels.filter((l) => typeof l === 'string') : [],
      comments: Array.isArray(notes.v) ? notes.v.filter((x) => isPlainObject(x) && !x.system && typeof x.body === 'string').map((x) => x.body) : [],
    };
  }
  const pr = parse(runner('gh', ['pr', 'view', String(Number(n)), '--json', 'labels,comments'], { cwd }), 'gh pr view');
  if (pr.error) return { ok: false, reason: pr.error };
  return {
    ok: true,
    labels: Array.isArray(pr.v?.labels) ? pr.v.labels.map((l) => l?.name).filter((l) => typeof l === 'string') : [],
    comments: Array.isArray(pr.v?.comments) ? pr.v.comments.map((x) => x?.body).filter((b) => typeof b === 'string') : [],
  };
}
