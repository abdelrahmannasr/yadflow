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
import { isPlainObject } from '../lib.mjs';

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
