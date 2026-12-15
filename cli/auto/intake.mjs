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
import { run, readJSON, forTerminal } from '../lib.mjs';
import { productConfigPath } from '../manifest.mjs';
import { productIdentity } from '../members.mjs';
import { repoSources } from '../standup.mjs';
import { prTarget } from '../pr-list.mjs';
import { detectPlatform } from '../platform.mjs';
import { labelRules, pick, pickType, platformMessage, readMilestoneItems } from '../issues.mjs';
import { parseRef, readItem } from '../issues-write.mjs';

export const MAX_GOAL_ITEMS = 25;
export const GOAL_FORMS = Object.freeze(['gh-milestone', 'gl-milestone', 'epic', 'phase', 'issues', 'items']);
const FORMS_HINT = 'the goal forms: gh-milestone:<repo>/<title-or-number>, gl-milestone:<repo>/<title-or-id>, epic:<EP-id>, phase:<roadmap phase heading>, issues:<repo>#<n>[,<repo>#<n>…], items:<repo>#<n>[,<repo>#<n>…]';
// The platform each platform form reads, and the form to use on the other one.
const NEEDS = { 'gh-milestone': ['github', 'gl-milestone'], 'gl-milestone': ['gitlab', 'gh-milestone'], issues: ['github', 'items'], items: ['gitlab', 'issues'] };
const PLATFORM_NAME = { github: 'GitHub', gitlab: 'GitLab' };

// Short and printable: a name the owner typed, or one read from a file, before it goes in a message.
const said = (v) => { const s = forTerminal(String(v ?? '')).replace(/\s+/g, ' ').trim(); return s.length > 100 ? `${s.slice(0, 99)}…` : s; };
const foldSpace = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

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
  if (!got.ok) return sourceRefusal(got.why, got.message);
  return { ok: true, items: got.items.map((it) => ({ ...fromLabels(refOf(s.label, it.number), s.label, it.labels, ctx.rules), order: [s.label, it.number] })) };
}

// ---- the goal ---------------------------------------------------------------------------------------

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byOrder = (a, b) => cmp(a.order[0], b.order[0]) || (typeof a.order[1] === 'number' && typeof b.order[1] === 'number' ? a.order[1] - b.order[1] : cmp(String(a.order[1]), String(b.order[1])));

// The source readers by form. Each answers `{ ok:true, items }` (with `order` keys) or a refusal.
const READERS = {
  'gh-milestone': (ctx, g, goal) => milestoneItems(ctx, g, goal),
  'gl-milestone': (ctx, g, goal) => milestoneItems(ctx, g, goal),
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
