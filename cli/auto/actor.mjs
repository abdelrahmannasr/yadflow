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
// `yad-runner` is the runner itself (EP-autopilot-run-S04): its own commits, PRs and merges. It is no model
// session, so its `model`, `effort` and `session` are null; a writer session's are always text.
export const RUNNER = 'yad-runner';
export const ACTOR_ASSISTANTS = Object.freeze(['claude-code', 'codex', RUNNER]);
const SESSION_KEYS = Object.freeze(['model', 'effort', 'session']);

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
  for (const k of ['run', 'assistantVersion']) if (!text(a[k])) return null;
  const runner = a.assistant === RUNNER;
  for (const k of SESSION_KEYS) if (runner ? a[k] !== null : !text(a[k])) return null;
  return Object.fromEntries(ACTOR_KEYS.map((k) => [k, a[k]]));
}

// ---- The PR marker (gate-sync, architecture flow 5) --------------------------------------------------------

export const AUTOPILOT_LABEL = 'autopilot';
const MARKER = /<!--\s*yad-autopilot:([\s\S]*?)-->/g;
// Any start of a yad-autopilot comment — the PR marker above, the review marker (`yad-autopilot-review:`), in any
// case or spacing. Text the runner did not write (a commit, a template) must hold none: `prActor` trusts the
// description of a PR whose author is trusted, so a marker there would be read as the runner's own.
const ANY_MARKER = /<!--\s*yad-autopilot/i;
export const holdsMarker = (s) => typeof s === 'string' && ANY_MARKER.test(s);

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

// The marker comment the runner posts on the PR it opened (EP-autopilot-run-S08 R36): exactly what
// `prActor` reads back, `<!-- yad-autopilot:{"run":…,"actor":{…}} -->`, its run the block's own. null when
// `actor` is not a whole block, so no part of one is ever posted. `<` and `>` are written as JSON escapes: a
// value holding `-->` (which `text` allows) would otherwise end the comment early and show the rest.
export function markerComment(actor) {
  const a = actorBlock(actor);
  if (!a) return null;
  const json = JSON.stringify({ run: a.run, actor: a }).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return `<!-- yad-autopilot:${json} -->`;
}

// A login as compared: trimmed, lower case (GitHub and GitLab logins are case-insensitive); '' when not text.
const login = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

// What a merged PR/MR says about its actor: `{ actor, ignored }` with `actor` null when nothing can be copied,
// and a `warning` when the PR says something that cannot be copied whole (no label and no marker says nothing:
// handled as today). `facts` is `{ labels: [name], author, body, comments: [{ author, body }] }`.
//
// A marker counts only when the PR's author or its merger wrote it: in the description (written by the PR's
// author) or in a comment of theirs. A marker by anyone else is not counted and cannot cancel the counted ones,
// so nobody who can comment can forge an agent's act or hide one; `ignored` says how many were left out.
export function prActor(facts, { mergedBy = null } = {}) {
  const labels = Array.isArray(facts?.labels) ? facts.labels.filter((l) => typeof l === 'string') : [];
  const labelled = labels.some((l) => l.toLowerCase() === AUTOPILOT_LABEL);
  const trusted = new Set([login(facts?.author), login(mergedBy)].filter(Boolean));
  const markers = (b) => (typeof b === 'string' ? [...b.matchAll(MARKER)].map((m) => m[1]) : []);
  const raws = trusted.has(login(facts?.author)) ? markers(facts?.body) : [];
  let ignored = 0;
  for (const c of Array.isArray(facts?.comments) ? facts.comments : []) {
    const found = markers(isPlainObject(c) ? c.body : null);
    if (trusted.has(login(c?.author))) raws.push(...found);
    else ignored += found.length;
  }
  if (!labelled && !raws.length) return { actor: null, ignored };
  if (!raws.length) return { actor: null, ignored, warning: `it has the ${AUTOPILOT_LABEL} label but no yad-autopilot marker by its author or merger` };
  if (!labelled) return { actor: null, ignored, warning: `it has a yad-autopilot marker but not the ${AUTOPILOT_LABEL} label` };
  const read = raws.map(markerActor);
  const bad = read.find((r) => !r.actor);
  if (bad) return { actor: null, ignored, warning: `its yad-autopilot marker is malformed (${bad.why})` };
  const one = JSON.stringify(read[0].actor);
  if (read.some((r) => JSON.stringify(r.actor) !== one)) return { actor: null, ignored, warning: 'it has yad-autopilot markers that say different things' };
  return { actor: read[0].actor, ignored };
}

// GitLab notes are read oldest first, a page of 100 at a time, up to NOTE_PAGES pages: a long thread can only
// lose its newest notes past the cap, never an early marker. gh pages a PR's comments itself.
export const NOTE_PAGES = 20;

// The labels, author, description and comments of PR/MR `n`, for `prActor`. Injectable (gate-sync's
// `autopilot` option); `runner` replaces the gh/glab calls. `{ ok, labels, author, body, comments }` or
// `{ ok: false, reason }`; never throws. `readPr`'s field list is left as it is: other tests fake it word for word.
export function autopilotFacts(platform, n, { cwd, runner = run } = {}) {
  const ready = runner !== run ? !!cliFor(platform) : platformReady(platform);
  if (!ready) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  const parse = (r, what) => {
    if (!r?.ok) return { error: r?.stderr || `${what} failed` };
    try { return { v: JSON.parse(r.stdout) }; } catch { return { error: `unreadable ${what} response` }; }
  };
  const textOr = (v) => (typeof v === 'string' ? v : null);
  if (platform === 'gitlab') {
    const mr = parse(runner('glab', ['api', `projects/:id/merge_requests/${Number(n)}`], { cwd }), 'glab api merge_request');
    if (mr.error) return { ok: false, reason: mr.error };
    const notes = [];
    for (let page = 1; page <= NOTE_PAGES; page++) {
      const got = parse(runner('glab', ['api', `projects/:id/merge_requests/${Number(n)}/notes?sort=asc&order_by=created_at&per_page=100&page=${page}`], { cwd }), 'glab api notes');
      if (got.error) return { ok: false, reason: got.error };
      if (!Array.isArray(got.v)) return { ok: false, reason: 'unreadable glab api notes response' };
      notes.push(...got.v);
      if (got.v.length < 100) break;
    }
    return {
      ok: true,
      labels: Array.isArray(mr.v?.labels) ? mr.v.labels.filter((l) => typeof l === 'string') : [],
      author: textOr(mr.v?.author?.username),
      body: textOr(mr.v?.description),
      comments: notes.filter((x) => isPlainObject(x) && !x.system && typeof x.body === 'string').map((x) => ({ author: textOr(x.author?.username), body: x.body })),
    };
  }
  const pr = parse(runner('gh', ['pr', 'view', String(Number(n)), '--json', 'labels,author,body,comments'], { cwd }), 'gh pr view');
  if (pr.error) return { ok: false, reason: pr.error };
  return {
    ok: true,
    labels: Array.isArray(pr.v?.labels) ? pr.v.labels.map((l) => l?.name).filter((l) => typeof l === 'string') : [],
    author: textOr(pr.v?.author?.login),
    body: textOr(pr.v?.body),
    comments: Array.isArray(pr.v?.comments) ? pr.v.comments.filter((x) => isPlainObject(x) && typeof x.body === 'string').map((x) => ({ author: textOr(x.author?.login), body: x.body })) : [],
  };
}
