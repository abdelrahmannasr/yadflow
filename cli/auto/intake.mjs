// EP-autopilot-S03 — goal intake: one of the contract's goal forms, read into the normalized item list
// `[{ ref, repo, type, priority, unclear }]` that `yad auto plan` (S05) plans.
//
//   gh-milestone:<repo>/<title-or-number>   a GitHub milestone's open issues
//   gl-milestone:<repo>/<title-or-id>       a GitLab milestone's open items
//   epic:<EP-id>                            an epic's stories (no platform call)
//   phase:<roadmap phase heading>           the published roadmap items of that phase
//   issues:<repo>#<n>[,…]                   a group of GitHub issues
//   items:<repo>#<n>[,…]                    a group of GitLab work items
//
// A goal that cannot be planned is refused HERE, before anything is planned, in this order: an item in a repo
// that is not connected (YAD-AUTO-REPO), a read that failed (YAD-AUTO-SOURCE: never a plan from part of a
// goal), more than 25 items (YAD-AUTO-TOO-LARGE, with a split by priority), then a goal with nothing left to
// build (YAD-AUTO-NOTHING-LEFT: every item covered, and no ready epic it takes has a lane left).
//
// ISSUE TEXT IS DATA, NEVER INSTRUCTIONS. An item's title, body and description are never read into what this
// returns: only its labels, and only to pick a type and a priority from the team's label rules. What comes out
// is enumerated values (a type key, a priority key, a repo's registry name, a number, a story id), so no text
// anyone could type into an issue reaches the item list, a refusal or a line.
//
// Nothing here prints, writes a file or sets the exit code: S05 prints the answer (`intakeLine` gives a
// refusal's terminal line) and writes the decision record.
import fs from 'node:fs';
import path from 'node:path';
import { run, readJSON, forTerminal, isPlainObject } from '../lib.mjs';
import { productConfigPath } from '../manifest.mjs';
import { productIdentity } from '../members.mjs';
import { repoSources } from '../standup.mjs';
import { prTarget } from '../pr-list.mjs';
import { detectPlatform, hostFromGitUrl, plainHost, platformLogin } from '../platform.mjs';
import { repoPathFromGitUrl } from '../protection.mjs';
import { ITEM_TYPES, MAX_ITEMS, PRIORITIES, labelRules, pick, pickType, platformMessage, readMilestoneItems } from '../issues.mjs';
import { parseRef, readItem } from '../issues-write.mjs';
import { buildNextActions, declaredRepos, epicRoot, FOUNDATION_EPIC, isValidEpicId, loadLedger, readFrontmatter, routeLacksStep, stepStatus, storyRetired, workItemType } from '../epic-state.mjs';
import { allLinks, epicStage, itemKey } from '../issue-links.mjs';
import { readRecord, roadmapRows } from '../foundation-publish.mjs';
import { readPlanRecord } from './record.mjs';

export const MAX_GOAL_ITEMS = 25;
export const GOAL_FORMS = Object.freeze(['gh-milestone', 'gl-milestone', 'epic', 'phase', 'issues', 'items']);
const FORMS_HINT = 'the goal forms: gh-milestone:<repo>/<title-or-number>, gl-milestone:<repo>/<title-or-id>, epic:<EP-id>, phase:<roadmap phase heading>, issues:<repo>#<n>[,<repo>#<n>…], items:<repo>#<n>[,<repo>#<n>…]';
// The platform each platform form reads, and the form to use on the other one.
const NEEDS = { 'gh-milestone': ['github', 'gl-milestone'], 'gl-milestone': ['gitlab', 'gh-milestone'], issues: ['github', 'items'], items: ['gitlab', 'issues'] };
const PLATFORM_NAME = { github: 'GitHub', gitlab: 'GitLab' };

// Short and printable: a name the owner typed, or one read from a file, before it goes in a message.
const said = (v) => { const s = forTerminal(String(v ?? '')).replace(/\s+/g, ' ').trim(); return s.length > 100 ? `${s.slice(0, 99)}…` : s; };
const foldSpace = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
// A story id that is safe to print and to use as a ref.
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
// An epic's type, as an item type: the inverse `yad epic new --issue` uses. A chore has no item type.
const EPIC_TO_ITEM = Object.freeze({ defect: 'bug', hotfix: 'bug', feature: 'feature', change: 'enhancement' });

// ---- the goal forms ---------------------------------------------------------------------------------

// `{ form, … }`, or null for text that is none of the forms.
export function parseGoal(text) {
  const m = /^([a-z-]+):([\s\S]*)$/.exec(String(text ?? '').trim());
  if (!m || !GOAL_FORMS.includes(m[1])) return null;
  const form = m[1];
  const rest = m[2].trim();
  if (form === 'gh-milestone' || form === 'gl-milestone') {
    const i = rest.indexOf('/');
    const repo = rest.slice(0, i).trim();
    const milestone = rest.slice(i + 1).trim();
    return i > 0 && repo && milestone ? { form, repo, milestone } : null;
  }
  if (form === 'epic') return /^EP-[a-z0-9-]+$/.test(rest) ? { form, epic: rest } : null;
  if (form === 'phase') return rest ? { form, phase: foldSpace(rest) } : null;
  const refs = rest.split(',').map((x) => x.trim()).filter(Boolean).map((x) => (x.includes('#') ? parseRef(x) : null));
  if (!refs.length || refs.some((r) => !r || r.number < 1)) return null;
  return { form, refs };
}

// ---- answers ------------------------------------------------------------------------------------------

const refusal = (code, message, hint, extra = {}) => ({ ok: false, code, message, hint: hint ?? null, ...extra });
// The terminal line of a refusal, as the design writes it.
export const intakeLine = (r) => `✗ ${r.message}`;

// `by`: the goal item that takes a ready epic, named after a story of that epic (` (taken by app#1)`).
const takenBy = (by) => (by ? ` (taken by ${said(by)})` : '');
const repoRefusal = (ref, repo, by = null) => refusal('YAD-AUTO-REPO',
  repo ? `${said(ref)}${takenBy(by)} is in ${said(repo)}, which is not connected. Connect it, or leave the item out.` : `${said(ref)}${takenBy(by)} names no repo. Name its repo, or leave the item out.`,
  repo ? 'connect the repo with the yad-connect-repos skill (`yad repo add`), or plan the goal without this item' : 'add the story\'s `repos:` in its frontmatter, or plan the goal without it',
  { ref: said(ref), repo: repo ? said(repo) : null });

const sourceRefusal = (why, message = null) => refusal('YAD-AUTO-SOURCE',
  `the goal could not be read: ${why}${message ? ` — ${message}` : ''}`,
  'nothing was planned: fix what the message names (a login, the goal\'s name, the network), then plan it again',
  { platformMessage: message ?? null });

// The split a goal over the limit is offered: P0–P1, then P2–P3, then the items with no priority, each cut
// into parts of at most MAX_GOAL_ITEMS in ref order, so every part can be planned and the counts add up.
export function splitByPriority(items) {
  const groups = [['P0–P1', ['P0', 'P1']], ['P2–P3', ['P2', 'P3']], ['no priority', [null]]];
  const parts = [];
  for (const [priorities, values] of groups) {
    const refs = items.filter((i) => values.includes(i.priority)).map((i) => i.ref);
    for (let k = 0; k < refs.length; k += MAX_GOAL_ITEMS) parts.push({ priorities, count: Math.min(MAX_GOAL_ITEMS, refs.length - k), refs: refs.slice(k, k + MAX_GOAL_ITEMS) });
  }
  return parts;
}

const tooLarge = (items) => {
  const split = splitByPriority(items);
  return refusal('YAD-AUTO-TOO-LARGE',
    `${items.length} items is more than ${MAX_GOAL_ITEMS}. Proposed split by priority: ${split.map((p) => `${p.count} (${p.priorities})`).join(', ')}.`,
    'plan each part as its own goal, for example as an issues: or items: group of its refs',
    { items: items.length, split });
};

// A milestone too big to read whole (more than MAX_ITEMS open items) is too large, not a failed read. Its
// priorities were not all read, so no split can be proposed: the owner splits the milestone itself.
const tooLargeUnread = (goal) => refusal('YAD-AUTO-TOO-LARGE',
  `${said(goal)} has more than ${MAX_ITEMS} items, which is more than ${MAX_GOAL_ITEMS}. No split is proposed: yadflow reads at most ${MAX_ITEMS} items of one milestone.`,
  'split the milestone into smaller ones, or plan an issues: or items: group of at most 25 refs',
  { items: null, split: [] });

// Every item is covered and no ready epic it takes has a lane left (EP-autopilot-run-S05 Owner decision 23): each
// track would be empty, so the goal is refused before anything is written. The message names each item with the
// epics it takes, each shipped or with no lane left, so a wrong link is easy to see. `takes` is `[{ ref, epics }]`
// and `shipped(epic)` tells the two apart; only refs and epic ids go in, through `said`. An `epic:` goal whose story
// files all say `status: shipped` has no items, and `epicItems` refuses it first (YAD-AUTO-SOURCE): that refusal
// is the older, locked one, so the two stay apart on purpose.
const nothingLeft = (takes, shipped, epicGoal) => refusal('YAD-AUTO-NOTHING-LEFT',
  `nothing left to build: ${takes.map(({ ref, epics }) => `${said(ref)} takes ${epics.map((e) => `${said(e)} (${shipped(e) ? 'shipped' : 'no lane left'})`).join(', ')}`).join('; ')}`,
  // An `epic:` goal reads no link, so its hint names no link command (the owner's wording, 2026-12-24).
  epicGoal ? 'nothing was planned: every lane of this epic is shipped or skipped'
    : 'nothing was planned: if an item names the wrong epic, fix the item\'s link (`yad issues unlink`, then `link`); otherwise this goal has no work left');

// ---- the Product's repos ----------------------------------------------------------------------------

function context(root, env, runner) {
  const productConfig = readJSON(productConfigPath(root), null);
  const identity = productIdentity(root, { productConfig, runner });
  const notRead = [];
  const sources = repoSources(root, identity, productConfig, notRead, env, { localPaths: false });
  return { rules: labelRules(productConfig), sources, registryProblem: notRead[0] ?? null, env, runner, authCache: new Map(), targets: new Map() };
}
const sourceOf = (ctx, label) => ctx.sources.find((s) => s.label === label) ?? null;
const platformOf = (s) => s.platform || detectPlatform(s.gitUrl || '') || null;
function targetOf(ctx, s) {
  if (!ctx.targets.has(s.label)) ctx.targets.set(s.label, prTarget({ platform: s.platform, gitUrl: s.gitUrl }, { env: ctx.env, runner: ctx.runner, authCache: ctx.authCache }));
  return ctx.targets.get(s.label);
}
const refOf = (label, n) => `${label === 'Product' ? '' : label}#${n}`;

// An item from its labels alone. Unclear: no label, or more than one, for its type or its priority.
function fromLabels(ref, repo, labels, rules) {
  const p = pick(labels, rules.priority);
  const ty = pickType(labels, rules.type);
  return { ref, repo, type: ty.value, priority: p.value, unclear: !ty.value || !p.value || p.more || ty.more };
}

// One item's labels, through the `yad issues` reader. The platform's own words of a failed call are kept for
// the refusal; the title and text `readItem` also returns are dropped here, unread.
function itemLabels(t, number, runner) {
  let failed = null;
  const watch = (cmd, args, opts) => { const r = runner(cmd, args, opts); if (!r.ok) failed = r; return r; };
  const r = readItem(t, number, { runner: watch });
  return r.ok ? { ok: true, labels: r.labels } : { ok: false, why: r.why, message: failed ? platformMessage(failed) : null };
}

// Platform items named by `{ label, number }`, every repo checked before anything is read.
function platformItems(ctx, named, form) {
  for (const n of named) if (!sourceOf(ctx, n.label)) return repoRefusal(refOf(n.label, n.number), n.label);
  if (NEEDS[form]) {
    const [want, other] = NEEDS[form];
    const wrong = named.find((n) => platformOf(sourceOf(ctx, n.label)) !== want);
    if (wrong) {
      const p = platformOf(sourceOf(ctx, wrong.label));
      return refusal(null, `${said(wrong.label)} is ${p ? `a ${PLATFORM_NAME[p]} repo` : 'a repo on no known platform'}, and ${form}: reads ${PLATFORM_NAME[want]}`, p && p !== want ? `use ${other}: for it` : FORMS_HINT);
    }
  }
  const items = [];
  for (const n of named) {
    const s = sourceOf(ctx, n.label);
    const t = targetOf(ctx, s);
    if (!t.ok) return sourceRefusal(`${said(s.label)}: ${t.why}`);
    const got = itemLabels(t, n.number, ctx.runner);
    if (!got.ok) return sourceRefusal(got.why, got.message);
    items.push({ ...fromLabels(refOf(s.label, n.number), s.label, got.labels, ctx.rules), order: [s.label, n.number], key: itemKey({ host: t.host, repo: t.repo, number: n.number }), ...(n.epic ? { epic: n.epic } : {}) });
  }
  return { ok: true, items };
}

function milestoneItems(ctx, g, goal) {
  const s = sourceOf(ctx, g.repo);
  if (!s) return repoRefusal(goal, g.repo);
  const [want, other] = NEEDS[g.form];
  const p = platformOf(s);
  if (p !== want) return refusal(null, `${said(g.repo)} is ${p ? `a ${PLATFORM_NAME[p]} repo` : 'a repo on no known platform'}, and ${g.form}: reads ${PLATFORM_NAME[want]}`, p ? `use ${other}: for it` : FORMS_HINT);
  const t = targetOf(ctx, s);
  if (!t.ok) return sourceRefusal(`${said(s.label)}: ${t.why}`);
  const got = readMilestoneItems(t, g.milestone, { runner: ctx.runner });
  if (!got.ok && got.tooLarge) return tooLargeUnread(goal);
  if (!got.ok) return sourceRefusal(got.why, got.message);
  return { ok: true, items: got.items.map((it) => ({ ...fromLabels(refOf(s.label, it.number), s.label, it.labels, ctx.rules), order: [s.label, it.number], key: itemKey({ host: t.host, repo: t.repo, number: it.number }) })) };
}

// `epic:<EP-id>` — the epic's stories that are still to build (not shipped, not retired), read from the
// Product with no platform call. A story is an item in each repo it names (`<story-id>@<repo>` when it names
// more than one). Its type is its own `type:` when that is an item type, else the epic's; its priority is its
// own `priority:`, else none.
function epicItems(ctx, g, _goal, root) {
  const dir = epicRoot(root, g.epic);
  if (!fs.existsSync(path.join(dir, 'epic.md'))) return sourceRefusal(`this Product has no epic ${g.epic}`);
  const read = storiesToBuild(ctx, dir, g.epic);
  if (!read.ok) return read;
  const epicType = EPIC_TO_ITEM[workItemType(readFrontmatter(path.join(dir, 'epic.md')))] ?? null;
  const items = [];
  for (const { fm, id, repos } of read.stories) {
    const type = ITEM_TYPES.includes(fm.type) ? fm.type : epicType;
    const p = String(fm.priority ?? '').trim().toUpperCase();
    const priority = PRIORITIES.includes(p) ? p : null;
    for (const r of repos) items.push({ ref: laneRef(id, r, repos), repo: r, type, priority, unclear: !type || !priority, order: [id, r] });
  }
  if (!items.length) return sourceRefusal(`${g.epic} has no story left to build (none written, or every one shipped or retired)`);
  return { ok: true, items };
}

// An `epic:` item's ref: the story id, or `<story-id>@<repo>` when the story names more than one repo.
const laneRef = (id, repo, repos) => (repos.length > 1 ? `${id}@${repo}` : id);

// An epic's stories still to build (not `status: shipped`, not retired), each `{ f, fm, id, repos }`, or a
// refusal: a story in a repo that is not connected or in none (YAD-AUTO-REPO, every story checked first), then
// a story id yadflow cannot use (YAD-AUTO-SOURCE). The one reader of an epic's stories for `epic:` items and
// for a ready epic's lanes, so the two can never disagree. `by` is the goal item that takes the epic, named in
// a refusal of a platform goal (Owner decision 22), so the person sees which item they typed brought it in.
function storiesToBuild(ctx, dir, epic, by = null) {
  const storiesDir = path.join(dir, 'stories');
  let files = [];
  try { files = fs.readdirSync(storiesDir).filter((f) => f.endsWith('.md')).sort(); } catch { /* no stories folder: no stories */ }
  // A story whose id cannot be used is kept for the checks below: whether it is retired is read by its id, so
  // it is never left out on a guess.
  const stories = [];
  for (const f of files) {
    const fm = readFrontmatter(path.join(storiesDir, f));
    const id = typeof fm.id === 'string' && fm.id ? fm.id : f.slice(0, -3);
    const safe = SAFE_ID.test(id);
    if (fm.status === 'shipped' || (safe && storyRetired(dir, id))) continue;
    stories.push({ f, fm, id, safe, repos: declaredRepos(fm) });
  }
  // The refusal order of the whole intake: every story's repos first (YAD-AUTO-REPO), then the ids (SOURCE).
  for (const st of stories) {
    const ref = st.safe ? st.id : `the story file ${st.f}`;
    if (!st.repos.length) return repoRefusal(ref, null, by);
    const away = st.repos.find((r) => !sourceOf(ctx, r));
    if (away) return repoRefusal(ref, away, by);
  }
  const bad = stories.find((st) => !st.safe);
  if (bad) return sourceRefusal(`the story file ${said(bad.f)} of ${epic}${takenBy(by)} has an id yadflow cannot use`);
  return { ok: true, stories };
}

// The connected repo a published roadmap item lives in: the same host and repo path.
const sameRepo = (s, e) => String(plainHost(hostFromGitUrl(s.gitUrl || '')) ?? '').toLowerCase() === String(e.host).toLowerCase()
  && String(repoPathFromGitUrl(s.gitUrl || '') ?? '').toLowerCase() === String(e.repo).toLowerCase();

// `phase:<heading>` — the features under that phase heading of the approved roadmap, then the items
// `yad foundation publish` opened for them (foundation/.sdlc/roadmap-items.json), each read for its labels.
// A feature with no published item is a refusal: a goal is never planned from part of its phase.
function phaseItems(ctx, g, _goal, root) {
  let text;
  try { text = fs.readFileSync(path.join(epicRoot(root, FOUNDATION_EPIC), 'roadmap.md'), 'utf8'); } catch { return sourceRefusal('foundation/roadmap.md cannot be read'); }
  const want = g.phase.toLowerCase();
  const rows = roadmapRows(text).filter((r) => foldSpace(r.phase).toLowerCase() === want);
  if (!rows.length) return sourceRefusal(`the roadmap has no phase called "${said(g.phase)}" (a parked phase is never planned)`);
  let record;
  try { record = readRecord(root); } catch { return sourceRefusal('foundation/.sdlc/roadmap-items.json cannot be read'); }
  const named = [];
  const unpublished = [];
  for (const row of rows) {
    const entries = record.filter((e) => e.epicId === row.epicId);
    if (!entries.length) unpublished.push(row.epicId);
    for (const e of entries) {
      const s = ctx.sources.find((x) => sameRepo(x, e));
      if (!s) return repoRefusal(`${e.repo}#${e.number}`, e.repo);
      named.push({ label: s.label, number: e.number, epic: row.epicId });
    }
  }
  if (unpublished.length) return sourceRefusal(`${unpublished.join(', ')} in that phase ${unpublished.length > 1 ? 'have' : 'has'} no published roadmap item yet (\`yad foundation publish\` opens them)`);
  return platformItems(ctx, named, 'phase');
}

// ---- the ready epics a goal takes (EP-autopilot-run-S05 R10) ----------------------------------------

// A ready epic is one whose stage is `in-build` (Owner decision 14); a shipped one adds no lanes (Owner
// decision 12). An item is covered when it takes at least one epic and every epic it takes is ready or shipped
// (Owner decision 11). Only a covered item puts its ready epics in the answer, each `{ id, refs, stories }`:
// `refs` the covered items that take it (in the items' order), `stories` one `{ id, repo, ref }` per lane still
// to build, sorted by story id then repo. A lane is still to build unless its story is shipped or retired, or
// the epic's build-state marks it shipped or skipped. A ready epic with no lane left adds nothing, as a shipped
// one: the model refuses an epic with no stories. Only ids, refs and repo names go in: no text anyone typed.
// When every item is covered and no ready epic is left in the answer, the goal is refused (`nothingLeft`).
// `covered` is every covered item's ref, in the items' order (Owner decision 21): an item in it that is in no
// epic's `refs` is already built, and adds no work.
//
// `takes` is each item's epics, in the items' order: `[{ ref, epics }]`. `laneOf(id, repo, repos, refs)` is the
// item that names a lane. A ready epic's story in a repo that is not connected refuses (YAD-AUTO-REPO, Owner
// decision 19), as `epicItems` does.
function readyEpics(ctx, root, takes, laneOf, { by = false, epicGoal = false } = {}) {
  const stages = new Map();
  const stageOf = (epic) => {
    if (!stages.has(epic)) stages.set(epic, isValidEpicId(epic) ? epicStage(root, epic) : null);
    return stages.get(epic);
  };
  const refs = new Map();
  const covered = [];
  for (const { ref, epics } of takes) {
    if (!epics.length || !epics.every((e) => ['in-build', 'shipped'].includes(stageOf(e)))) continue;
    covered.push(ref);
    for (const e of epics) if (stageOf(e) === 'in-build') refs.set(e, [...(refs.get(e) ?? []), ref]);
  }
  const out = [];
  for (const id of [...refs.keys()].sort(cmp)) {
    const dir = epicRoot(root, id);
    const read = storiesToBuild(ctx, dir, id, by ? refs.get(id)[0] : null);
    if (!read.ok) return read;
    let builds = [];
    try { builds = buildNextActions(loadLedger(dir).buildStates); } catch { /* its stage was read from this ledger */ }
    const done = (story, repo) => builds.some((b) => b.story === story && b.repos.some((l) => l.repo === repo && (l.shipped || l.status === 'skipped')));
    const stories = read.stories.flatMap((st) => st.repos.filter((r) => !done(st.id, r)).map((r) => ({ id: st.id, repo: r, ref: laneOf(st.id, r, st.repos, refs.get(id)) })))
      .sort((a, b) => cmp(a.id, b.id) || cmp(a.repo, b.repo));
    if (stories.length) out.push({ id, refs: refs.get(id), stories });
  }
  if (takes.length && covered.length === takes.length && !out.length) return nothingLeft(takes, (e) => stageOf(e) === 'shipped', epicGoal);
  return { ok: true, epics: out, covered };
}

// The epics each item takes. An `epic:` goal: the named epic, for every item, and no link is read. A platform
// goal: the epics its item is linked to (`yad issues link`), and for a `phase:` item the epic its roadmap record
// names. When any epic's links cannot be read, no platform item is covered, and the note says so.
function goalEpics(ctx, g, root, items, byRef) {
  if (g.form === 'epic') return readyEpics(ctx, root, items.map((i) => ({ ref: i.ref, epics: [g.epic] })), (id, r, repos) => laneRef(id, r, repos), { epicGoal: true });
  let links;
  try { links = allLinks(root); } catch { links = { byItem: new Map(), unreadable: ['the Product'] }; }
  if (links.unreadable.length) return { ok: true, epics: [], covered: [], note: `the issue links of ${links.unreadable.join(', ')} could not be read, so the plan guesses the stories of every item` };
  const takes = items.map((i) => {
    const got = byRef.get(i.ref);
    return { ref: i.ref, epics: [...new Set([...got.keys.flatMap((k) => links.byItem.get(k) ?? []), ...got.epics])].sort(cmp) };
  });
  return readyEpics(ctx, root, takes, (_id, _r, _repos, refs) => refs[0], { by: true });
}

// ---- the goal ---------------------------------------------------------------------------------------

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byOrder = (a, b) => cmp(a.order[0], b.order[0]) || (typeof a.order[1] === 'number' && typeof b.order[1] === 'number' ? a.order[1] - b.order[1] : cmp(String(a.order[1]), String(b.order[1])));

// The source readers by form. Each answers `{ ok:true, items }` (with `order` keys; a platform item also with
// its link `key`, and a `phase:` item with its roadmap `epic`) or a refusal.
const READERS = {
  'gh-milestone': (ctx, g, goal) => milestoneItems(ctx, g, goal),
  'gl-milestone': (ctx, g, goal) => milestoneItems(ctx, g, goal),
  epic: epicItems,
  phase: phaseItems,
  issues: (ctx, g) => platformItems(ctx, g.refs, 'issues'),
  items: (ctx, g) => platformItems(ctx, g.refs, 'items'),
};

// `{ ok:true, source, items, unclear, epics, covered[, note] }` or a refusal `{ ok:false, code, message, hint, … }`.
// `epics` is the ready epics the goal takes and `covered` the items they cover (R10, `readyEpics`); `note`, only
// when the issue links could not be read, is the line `plan` prints as a warning. The epics are read after the
// size check, so a goal too large is refused before any ledger is read. `env` and `runner` are for tests; the CLI passes neither.
export function readGoal(root, goal, { env = process.env, runner = run } = {}) {
  const g = parseGoal(goal);
  if (!g) return refusal(null, `"${said(goal)}" is not a goal yadflow can read`, FORMS_HINT);
  const ctx = context(root, env, runner);
  if (ctx.registryProblem) return sourceRefusal(`the Product's repo list could not be read, so no repo can be checked (${said(ctx.registryProblem)})`);
  const read = READERS[g.form](ctx, g, String(goal).trim(), root);
  if (!read.ok) return read;
  // What links each ref to an epic, gathered before a ref named twice is folded into one item.
  const byRef = new Map();
  for (const i of read.items) {
    const got = byRef.get(i.ref) ?? { keys: [], epics: [] };
    if (i.key) got.keys.push(i.key);
    if (i.epic) got.epics.push(i.epic);
    byRef.set(i.ref, got);
  }
  const seen = new Set();
  const items = read.items.sort(byOrder).filter((i) => !seen.has(i.ref) && seen.add(i.ref)).map(({ order: _order, key: _key, epic: _epic, ...i }) => i);
  if (items.length > MAX_GOAL_ITEMS) return tooLarge(items);
  const taken = goalEpics(ctx, g, root, items, byRef);
  if (!taken.ok) return taken;
  return { ok: true, source: String(goal).trim(), items, unclear: items.filter((i) => i.unclear).map((i) => i.ref), epics: taken.epics, covered: taken.covered, ...(taken.note ? { note: taken.note } : {}) };
}

// ---- who wrote each item (EP-autopilot-run-S05 R3) ---------------------------------------------------

// `[{ ref, author, mine }]`, one row per item of `goal` (the plan's `inputs.goal`: `source`, `items`), in the items'
// order. `author` is the login that opened the item, or null; `mine` is true only for the owner's item: an author
// and an owner's login that are both known and equal, ignoring case. The owner's login is the platform login of
// the person running this, on the item's own platform and host, read once per platform and host.
// Never a refusal: a ref that does not check out, a ref in `skip`, an `epic:` item (Owner decision 4: a story
// file proves nothing, so its ref is never used and never read) and any read that fails give `author: null, mine: false` for that item alone. Only the
// author's login is kept from an item: no title, body or label is read into the answer. `env` and `runner` are for
// tests; the CLI passes neither. A row's `ref` is printed through `forTerminal`, so a caller matches rows to items
// by position, never by ref text, and passes the items' own refs (not typed text) in `skip`.
export function itemAuthors(root, goal, { env = process.env, runner = run, skip = [] } = {}) {
  const items = Array.isArray(goal?.items) ? goal.items : [];
  const form = parseGoal(goal?.source)?.form ?? null;
  const skipped = new Set(skip ?? []);
  const logins = new Map();
  let ctx = null;
  const ownerOf = (t) => {
    const key = `${t.platform}\0${t.host ?? ''}`;
    if (!logins.has(key)) logins.set(key, platformLogin(root, t.platform, { host: t.host, runner, env }));
    return logins.get(key);
  };
  const authorOf = (ref) => {
    const named = ref.includes('#') ? parseRef(ref) : null;
    if (!named || named.number < 1) return null;
    ctx ??= context(root, env, runner);
    if (ctx.registryProblem) return null;
    const s = sourceOf(ctx, named.label);
    if (!s) return null;
    const t = targetOf(ctx, s);
    if (!t.ok) return null;
    const r = readItem(t, named.number, { runner });
    return r.ok && r.author ? { author: r.author, t } : null;
  };
  return items.map((item) => {
    const raw = String(item?.ref ?? '');
    const ref = forTerminal(raw);
    const none = { ref, author: null, mine: false };
    if (!form || form === 'epic' || skipped.has(raw)) return none;
    const got = authorOf(raw);
    if (!got) return none;
    const owner = ownerOf(got.t);
    return { ref, author: got.author, mine: !!owner && owner.toLowerCase() === got.author.toLowerCase() };
  });
}

// ---- the ready epics, checked now (EP-autopilot-run-S06 R7) -----------------------------------------

// A review step approved by a person (Owner decision 5): its status is `done` (not skipped, inherited or
// deferred), its closing has no `actor` block (an agent's act, EP-autopilot-S09), and a merge closing names the
// login that merged it, which is not a bot's. A closing by `yad gate advance` (`via: "approved"`, a Product with
// no platform) names no merger and is a person's. A `done` step with no closing at all (one finished before
// E18) has nothing that says an agent closed it, so it counts. A missing step is not approved.
const BOT_LOGIN = /\[bot\]$/i;
export function approvedByPerson(step) {
  if (stepStatus(step) !== 'done') return false;
  const closed = step.closed;
  if (closed === undefined || closed === null) return true;
  if (!isPlainObject(closed) || 'actor' in closed) return false;
  // Only the two ways a person closes a review count: a local `yad gate advance` (`approved`) and a merge by
  // a person. Any other `via` (`agent`, `auto`, an author step's, or none) is not approved. The record is not
  // signed, so the real defence is the agent guard (`yad gate advance` is a person's act) and the rule that
  // no one edits the ledger by hand.
  if (closed.via === 'approved') return true;
  if (closed.via !== 'merge') return false;
  const by = closed.mergedBy;
  return typeof by === 'string' && /^\S+$/.test(by) && !BOT_LOGIN.test(by);
}

// The goal's epics in a plan's inputs.json (`goal.epics`, in its `{ value }` form), each `{ id, stories }` with
// a string id and a repo on every lane; null when the field is missing or has the wrong shape.
function plannedEpics(inputs) {
  const field = isPlainObject(inputs?.goal) ? inputs.goal.epics : undefined;
  const list = isPlainObject(field) && 'value' in field ? field.value : field;
  if (!Array.isArray(list)) return null;
  const okLane = (s) => isPlainObject(s) && typeof s.repo === 'string' && s.repo !== '';
  const okEpic = (e) => isPlainObject(e) && typeof e.id === 'string' && Array.isArray(e.stories) && e.stories.every(okLane);
  return list.every(okEpic) ? list : null;
}

// Why one epic is not ready now, as a fixed word, or null when it is: its ledger cannot be read (`unreadable`),
// its stage is not `in-build` (`stage`, the meaning `readyEpics` uses), or its stories or its test cases are not
// approved by a person (`stories`, `test-cases`). The first that fails is the answer.
function notReadyWhy(root, id) {
  if (!isValidEpicId(id)) return 'unreadable';
  let state;
  // `loadLedger` also reads approvals.json and comments.json: a corrupt one makes the epic unreadable too,
  // which fails closed.
  try { state = loadLedger(epicRoot(root, id)).state; } catch { return 'unreadable'; }
  if (!isPlainObject(state) || !Array.isArray(state.steps)) return 'unreadable';
  const stage = epicStage(root, id);
  if (stage === null) return 'unreadable';
  if (stage !== 'in-build') return 'stage';
  const step = (sid) => state.steps.find((s) => isPlainObject(s) && s.id === sid);
  if (!approvedByPerson(step('stories-review'))) return 'stories';
  // A route with no test-cases review (a `chore` or `spike` epic) skips that check (Owner decision 21). Only a
  // route the epic records counts: with none, or one this release does not know, the check stays.
  if (!routeLacksStep(state, 'test-cases-review') && !approvedByPerson(step('test-cases-review'))) return 'test-cases';
  return null;
}

// The preflight's `ready` reader. The goal's epics are the ones its plan took (`goal.epics` in inputs.json, Owner
// decision 4), each checked again now against its ledger. → `{ read: true, ready, notReady, repos }`: `ready` the
// ready epic ids, sorted; `notReady` `[{ id, why }]`, sorted by id; `repos` the goal's code repos, the lanes of
// every epic in `goal.epics`, ready now or not (Owner decision 20), each once, sorted. → `{ read: false, why }`
// when the plan record, its inputs.json or its `goal.epics` cannot be read. Only ids, fixed words and repo
// names go in. It reads and never writes.
export function readyNow(root, goalId) {
  const rec = readPlanRecord(root, goalId);
  const name = said(goalId);
  if (!rec) return { read: false, why: `no plan is recorded for ${name}` };
  if (!rec.inputs) return { read: false, why: `the inputs.json of ${name} cannot be read` };
  const epics = plannedEpics(rec.inputs);
  if (!epics) return { read: false, why: `the inputs.json of ${name} has no readable goal.epics` };
  const ready = [];
  const notReady = [];
  for (const id of [...new Set(epics.map((e) => e.id))].sort(cmp)) {
    const why = notReadyWhy(root, id);
    // An id yadflow cannot use is printed safely: it names no folder that was read.
    if (why) notReady.push({ id: isValidEpicId(id) ? id : said(id), why });
    else ready.push(id);
  }
  // A lane in the Product repo stays in `repos`: an agent works there in a session too (Owner decision 22).
  const repos = [...new Set(epics.flatMap((e) => e.stories.map((s) => s.repo)))].sort(cmp);
  return { read: true, ready, notReady, repos };
}
