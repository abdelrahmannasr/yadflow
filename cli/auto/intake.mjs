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
// goal), more than 25 items (YAD-AUTO-TOO-LARGE, with a split by priority).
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
import { run, readJSON, forTerminal } from '../lib.mjs';
import { productConfigPath } from '../manifest.mjs';
import { productIdentity } from '../members.mjs';
import { repoSources } from '../standup.mjs';
import { prTarget } from '../pr-list.mjs';
import { detectPlatform, hostFromGitUrl, plainHost, platformLogin } from '../platform.mjs';
import { repoPathFromGitUrl } from '../protection.mjs';
import { ITEM_TYPES, MAX_ITEMS, PRIORITIES, labelRules, pick, pickType, platformMessage, readMilestoneItems } from '../issues.mjs';
import { parseRef, readItem } from '../issues-write.mjs';
import { declaredRepos, epicRoot, FOUNDATION_EPIC, readFrontmatter, storyRetired, workItemType } from '../epic-state.mjs';
import { readRecord, roadmapRows } from '../foundation-publish.mjs';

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

const repoRefusal = (ref, repo) => refusal('YAD-AUTO-REPO',
  repo ? `${said(ref)} is in ${said(repo)}, which is not connected. Connect it, or leave the item out.` : `${said(ref)} names no repo. Name its repo, or leave the item out.`,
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
    items.push({ ...fromLabels(refOf(s.label, n.number), s.label, got.labels, ctx.rules), order: [s.label, n.number] });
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
  return { ok: true, items: got.items.map((it) => ({ ...fromLabels(refOf(s.label, it.number), s.label, it.labels, ctx.rules), order: [s.label, it.number] })) };
}

// `epic:<EP-id>` — the epic's stories that are still to build (not shipped, not retired), read from the
// Product with no platform call. A story is an item in each repo it names (`<story-id>@<repo>` when it names
// more than one). Its type is its own `type:` when that is an item type, else the epic's; its priority is its
// own `priority:`, else none.
function epicItems(ctx, g, _goal, root) {
  const dir = epicRoot(root, g.epic);
  if (!fs.existsSync(path.join(dir, 'epic.md'))) return sourceRefusal(`this Product has no epic ${g.epic}`);
  const storiesDir = path.join(dir, 'stories');
  let files = [];
  try { files = fs.readdirSync(storiesDir).filter((f) => f.endsWith('.md')).sort(); } catch { /* no stories folder: no stories */ }
  const epicType = EPIC_TO_ITEM[workItemType(readFrontmatter(path.join(dir, 'epic.md')))] ?? null;
  // The stories still to build. A story whose id cannot be used is kept for the checks below: whether it is
  // retired is read by its id, so it is never left out on a guess.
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
    if (!st.repos.length) return repoRefusal(ref, null);
    const away = st.repos.find((r) => !sourceOf(ctx, r));
    if (away) return repoRefusal(ref, away);
  }
  const bad = stories.find((st) => !st.safe);
  if (bad) return sourceRefusal(`the story file ${said(bad.f)} of ${g.epic} has an id yadflow cannot use`);
  const items = [];
  for (const { fm, id, repos } of stories) {
    const type = ITEM_TYPES.includes(fm.type) ? fm.type : epicType;
    const p = String(fm.priority ?? '').trim().toUpperCase();
    const priority = PRIORITIES.includes(p) ? p : null;
    for (const r of repos) items.push({ ref: repos.length > 1 ? `${id}@${r}` : id, repo: r, type, priority, unclear: !type || !priority, order: [id, r] });
  }
  if (!items.length) return sourceRefusal(`${g.epic} has no story left to build (none written, or every one shipped or retired)`);
  return { ok: true, items };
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
      named.push({ label: s.label, number: e.number });
    }
  }
  if (unpublished.length) return sourceRefusal(`${unpublished.join(', ')} in that phase ${unpublished.length > 1 ? 'have' : 'has'} no published roadmap item yet (\`yad foundation publish\` opens them)`);
  return platformItems(ctx, named, 'phase');
}

// ---- the goal ---------------------------------------------------------------------------------------

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byOrder = (a, b) => cmp(a.order[0], b.order[0]) || (typeof a.order[1] === 'number' && typeof b.order[1] === 'number' ? a.order[1] - b.order[1] : cmp(String(a.order[1]), String(b.order[1])));

// The source readers by form. Each answers `{ ok:true, items }` (with `order` keys) or a refusal.
const READERS = {
  'gh-milestone': (ctx, g, goal) => milestoneItems(ctx, g, goal),
  'gl-milestone': (ctx, g, goal) => milestoneItems(ctx, g, goal),
  epic: epicItems,
  phase: phaseItems,
  issues: (ctx, g) => platformItems(ctx, g.refs, 'issues'),
  items: (ctx, g) => platformItems(ctx, g.refs, 'items'),
};

// `{ ok:true, source, items, unclear }` or a refusal `{ ok:false, code, message, hint, … }`.
// `env` and `runner` are for tests; the CLI passes neither.
export function readGoal(root, goal, { env = process.env, runner = run } = {}) {
  const g = parseGoal(goal);
  if (!g) return refusal(null, `"${said(goal)}" is not a goal yadflow can read`, FORMS_HINT);
  const ctx = context(root, env, runner);
  if (ctx.registryProblem) return sourceRefusal(`the Product's repo list could not be read, so no repo can be checked (${said(ctx.registryProblem)})`);
  const read = READERS[g.form](ctx, g, String(goal).trim(), root);
  if (!read.ok) return read;
  const seen = new Set();
  const items = read.items.sort(byOrder).filter((i) => !seen.has(i.ref) && seen.add(i.ref)).map(({ order: _order, ...i }) => i);
  if (items.length > MAX_GOAL_ITEMS) return tooLarge(items);
  return { ok: true, source: String(goal).trim(), items, unclear: items.filter((i) => i.unclear).map((i) => i.ref) };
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
