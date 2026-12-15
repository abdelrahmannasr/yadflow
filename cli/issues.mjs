// E169 — the team's backlog, read from GitHub issues and GitLab issues/tasks/incidents ("tracker items": in
// yadflow "work item" already names an epic's type). Read live from the Product repo and every registered
// code repo, as `yad standup` reads pull requests, and E70's rule holds: an empty list is an answer only
// when the platform answered it. A repo that cannot be read is "not read", never "no items".
//
// THIS COMMAND PRINTS TITLES, unlike standup and `yad usage`: a backlog with no titles is no use. So:
//   - a title or label is written by anyone who can open an item. It is cleaned once when read (`forTerminal`)
//     and escaped for each output; the HTML page's script only moves rows, it never builds markup;
//   - a GitLab confidential item keeps its number and facts, and its title is never read into the model.
// Status is worked out from facts (open or closed, and later the linked epic). A `status:` label is never read.
import fs from 'node:fs';
import { run, readJSON, forTerminal, c, log, fail, hand, info, note, warn } from './lib.mjs';
import { brandForPage } from './brand.mjs';
import { productConfigPath } from './manifest.mjs';
import { platformLogin } from './platform.mjs';
import { readMembers, productIdentity } from './members.mjs';
import { prTarget } from './pr-list.mjs';
import { repoSources, whoseAccount } from './standup.mjs';
import { api, httpStatus, shown, whyFailed, PAGE, TIMEOUT } from './protection.mjs';
import { esc } from './usage.mjs';
import { redactTokens } from './secret-text.mjs';
import { writeOrSave } from './reports-dir.mjs';
import { allLinks, combinedStage, epicStage, itemKey } from './issue-links.mjs';

export const MAX_ITEMS = 1000;
const MAX_PAGES = Math.ceil(MAX_ITEMS / PAGE);
const DAY = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DEFAULT_CLOSED_DAYS = 30;
export const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
export const ITEM_TYPES = ['bug', 'feature', 'enhancement', 'security', 'tech-debt', 'suggestion'];
export const STATUSES = ['todo', 'in progress', 'done'];
const SORTS = ['priority', 'type', 'status', 'due', 'updated'];
const DATE_FIELDS = ['created', 'updated', 'due'];
const LABEL_COLOR = { priority: 'b60205', type: '1d76db', status: '0e8a16' };

// ---- labels --------------------------------------------------------------------------------------

// The accepted labels of each value: the first is what `yad issues labels` creates. `issues.priority` and
// `issues.type` in the Product settings replace a value's list, one value at a time.
export function labelRules(productConfig, notes = []) {
  const rules = {
    priority: Object.fromEntries(PRIORITIES.map((p) => [p, [`priority: ${p}`, p]])),
    type: { bug: ['bug', 'type: bug'], feature: ['feature', 'type: feature'], enhancement: ['enhancement', 'type: enhancement'], security: ['security', 'type: security'], 'tech-debt': ['tech-debt', 'type: tech-debt'], suggestion: ['suggestion', 'type: suggestion'] },
    status: Object.fromEntries(STATUSES.map((s) => [s, [`status: ${s}`]])),
  };
  const set = productConfig?.issues;
  if (set === undefined || set === null) return rules;
  if (typeof set !== 'object' || Array.isArray(set)) { notes.push('the "issues" settings in .sdlc/product.json are not an object — the default labels are used'); return rules; }
  for (const kind of ['priority', 'type']) {
    if (set[kind] === undefined) continue;
    for (const [value, list] of Object.entries(set[kind] ?? {})) {
      const good = Object.hasOwn(rules[kind], value) && Array.isArray(list) && list.length > 0 && list.every((l) => typeof l === 'string' && l.trim());
      if (good) rules[kind][value] = list.map((l) => l.trim());
      else notes.push(`the "issues.${forTerminal(kind)}.${forTerminal(value)}" setting in .sdlc/product.json is not a list of labels for a known value — ignored`);
    }
  }
  return rules;
}

// The first value (in the fixed order: most urgent first) with a label on the item, and whether two differ.
export function pick(labels, table) {
  const have = new Set(labels.map((l) => l.toLowerCase()));
  const found = Object.keys(table).filter((v) => table[v].some((l) => have.has(l.toLowerCase())));
  return { value: found[0] ?? null, more: found.length > 1 };
}

// An item's type. A finding's label sits beside an ordinary one (`bug` and `security` is common), and the ordinary one
// decides: only two ordinary labels, or two finding labels with no ordinary one, are "more than one".
const FINDING_TYPES = new Set(['security', 'tech-debt', 'suggestion']);
export function pickType(labels, table) {
  const part = (keep) => Object.fromEntries(Object.entries(table).filter(([k]) => keep(FINDING_TYPES.has(k))));
  const ordinary = pick(labels, part((f) => !f));
  return ordinary.value ? ordinary : pick(labels, part((f) => f));
}

// #514 — what a label is to yad: one of its own (a priority, type or status spelling, or an item's `epic:` link) or
// any other. `owner` names which, so a write can say which flag sets it.
export function labelOwner(name, rules) {
  const l = labelKey(name);
  if (/^epic:/.test(l)) return 'epic';
  for (const kind of ['priority', 'type', 'status']) if (Object.values(rules[kind]).some((names) => names.some((n) => labelKey(n) === l))) return kind;
  return null;
}
// THE one way #514 compares two label names: as an item's labels are read (`clean`: control and invisible
// characters out, each run of spaces one space, trimmed), in any case. Every comparison of a name a person
// typed, an item carries, a repo has or a rule lists goes through it — two spellings of one rule let a
// double-spaced `priority:  P1` past the refusal of yad's own labels (review 2).
export const labelKey = (name) => clean(name).toLowerCase();
// An item's labels that are none of yad's own, in the order the platform gave them.
export const otherLabels = (labels, rules) => labels.filter((l) => labelOwner(l, rules) === null);

// ---- reading ---------------------------------------------------------------------------------------

const str = (v) => (typeof v === 'string' && v ? v : null);
const clean = (v) => forTerminal(String(v ?? '')).replace(/\s+/g, ' ').trim();
const day = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString().slice(0, 10) : null);
const httpUrl = (v) => { try { const u = new URL(v); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; } catch { return null; } };

const ghFields = 'number title url state createdAt updatedAt closedAt milestone{dueOn} assignees(first:20){nodes{login}} labels(first:100){nodes{name}}';
const GH_ITEMS = `query($owner:String!,$name:String!,$cursor:String,$states:[IssueState!],$since:DateTime){repository(owner:$owner,name:$name){hasIssuesEnabled issues(first:${PAGE},after:$cursor,filterBy:{states:$states,since:$since},orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{${ghFields}}}}}`;

// One state of one GitHub repo, page by page. `{ ok:true, nodes, partial, why?, off? }` or `{ ok:false, why }`.
function readGitHub(t, runner, state, since) {
  const [owner, name, ...rest] = t.repo.split('/');
  if (!name || rest.length) return { ok: false, kind: 'no-url', why: `${shown(t.repo)} is not an owner/name GitHub repo path` };
  const what = `the issues of ${shown(t.repo)}`;
  const nodes = [];
  let cursor = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const args = ['api', '--hostname', t.host, 'graphql', '-f', `query=${GH_ITEMS}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-f', `states=${state}`];
    if (since) args.push('-f', `since=${since}`);
    if (cursor) args.push('-f', `cursor=${cursor}`);
    const r = runner('gh', args, { timeout: TIMEOUT });
    let why = null;
    let repo = null;
    if (!r.ok) {
      why = httpStatus(r) == null && /\bGraphQL:/.test(`${r.stderr || ''}${r.stdout || ''}`)
        ? `GitHub answered the issue query for ${shown(t.repo)} with an error (the repo may not exist, or your login may not see it)`
        : whyFailed({ ok: false, status: httpStatus(r) }, { platform: 'github', host: t.host, what, plural: true });
    } else {
      try { repo = JSON.parse(r.stdout)?.data?.repository; } catch { /* judged just below */ }
      if (!repo || (repo.hasIssuesEnabled !== false && !Array.isArray(repo.issues?.nodes))) why = whyFailed({ unreadable: true }, { platform: 'github', host: t.host, what, plural: true });
    }
    if (why) return page === 0 ? { ok: false, kind: 'other', why } : { ok: true, nodes, partial: true, why };
    if (repo.hasIssuesEnabled === false) return { ok: true, nodes: [], partial: false, off: true };
    nodes.push(...repo.issues.nodes);
    if (!repo.issues.pageInfo?.hasNextPage) return { ok: true, nodes, partial: false };
    cursor = repo.issues.pageInfo.endCursor;
    if (!cursor) return { ok: true, nodes, partial: true };
  }
  return { ok: true, nodes, partial: true };
}

function readGitLab(t, runner, state, since) {
  const what = `the issues of ${shown(t.repo)}`;
  const at = `projects/${encodeURIComponent(t.repo)}/issues?state=${state}&order_by=updated_at&sort=desc&per_page=${PAGE}${since ? `&updated_after=${encodeURIComponent(since)}` : ''}`;
  const nodes = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = api(runner, 'glab', t.host, `${at}&page=${page}`);
    const list = res.ok && Array.isArray(res.body) ? res.body : null;
    if (!list) {
      const why = whyFailed(res.ok ? { unreadable: true } : res, { platform: 'gitlab', host: t.host, what, plural: true });
      return page === 1 ? { ok: false, kind: 'other', why } : { ok: true, nodes, partial: true, why };
    }
    nodes.push(...list);
    if (list.length < PAGE) return { ok: true, nodes, partial: false };
  }
  return { ok: true, nodes, partial: true };
}

// The platform's answer in one shape. Nothing but these fields leaves this function.
function ghItem(n) {
  return { number: n.number, title: clean(n.title), url: httpUrl(n.url), state: n.state === 'CLOSED' ? 'closed' : 'open', kind: 'issue',
    labels: (n.labels?.nodes || []).map((l) => clean(l?.name)).filter(Boolean),
    logins: (n.assignees?.nodes || []).map((a) => str(a?.login)).filter(Boolean),
    created: day(n.createdAt), updated: day(n.updatedAt), closed: day(n.closedAt), due: day(n.milestone?.dueOn), confidential: false };
}
function glItem(n) {
  const confidential = n.confidential === true;
  return { number: n.iid, title: confidential ? '(confidential: open it on GitLab to read the title)' : clean(n.title), url: httpUrl(n.web_url), state: n.state === 'closed' ? 'closed' : 'open',
    kind: ['issue', 'task', 'incident', 'test_case'].includes(n.issue_type) ? n.issue_type : 'issue',
    labels: confidential ? [] : (Array.isArray(n.labels) ? n.labels.map(clean).filter(Boolean) : []),
    logins: (Array.isArray(n.assignees) ? n.assignees : []).map((a) => str(a?.username)).filter(Boolean),
    created: day(n.created_at), updated: day(n.updated_at), closed: day(n.closed_at), due: day(n.due_date), confidential };
}

// The items of one repo: open ones, and those closed since `closedSinceMs`.
//   `{ ok:true, items, partial, why?, off? }` or `{ ok:false, kind, why }`.
export function listTrackerItems(target, { closedSinceMs, runner = run, env = process.env, authCache = new Map() } = {}) {
  const t = target?.cli ? target : prTarget(target, { runner, env, authCache });
  if (!t.ok) return t;
  const gh = t.platform === 'github';
  const read = gh ? readGitHub : readGitLab;
  // Whole UTC days: what is asked, what is kept and what the report's heading says are the same day.
  const since = `${new Date(closedSinceMs).toISOString().slice(0, 10)}T00:00:00.000Z`;
  const open = read(t, runner, gh ? 'OPEN' : 'opened', null);
  if (!open.ok) return { ...t, ...open };
  if (open.off) return { ...t, ok: true, items: [], partial: false, off: true };
  const closed = read(t, runner, gh ? 'CLOSED' : 'closed', since);
  const toItem = gh ? ghItem : glItem;
  const nodes = [...open.nodes, ...(closed.ok ? closed.nodes : [])].filter((n) => n && Number.isInteger(n.number ?? n.iid));
  const items = nodes.map(toItem).filter((i) => i.state === 'open' || (i.closed && Date.parse(i.closed) >= Date.parse(since.slice(0, 10))));
  const why = open.why || (closed.ok ? closed.why : `the closed items were not read: ${closed.why}`) || null;
  return { ...t, ok: true, items, partial: !!(open.partial || closed.partial || !closed.ok), ...(why ? { why } : {}) };
}

// ---- one milestone, all or nothing (EP-autopilot-S03) ----------------------------------------------
// The open items of one milestone, for a goal that names it (`yad auto plan gh-milestone:…|gl-milestone:…`).
// Unlike the backlog read above, a page that fails is never a partial list: a plan made from part of a
// milestone looks complete and is not. So any failed page, any answer yad cannot read, a milestone that is
// not there, or more than MAX_ITEMS is `{ ok:false, why, message }` (`message`: the platform's own words,
// or null). Only the number, the state and the label names are asked for (GitHub) or kept (GitLab): an
// item's title and text are never read into what this returns.
// `milestone`: a number (GitHub's milestone number, GitLab's iid: the number in its web address) or a title.

// The platform's own words for a failed call: what the CLI said on stderr, else the `message` or `error` of
// the JSON body it printed. Raw stdout is never used: it can be anything the server sent. One line, control
// characters out, tokens redacted, short; null when there are no such words.
export function platformMessage(r) {
  let text = `${r?.stderr || ''}`.trim();
  if (!text) {
    try {
      const body = JSON.parse(r?.stdout || '');
      text = typeof body?.message === 'string' ? body.message : typeof body?.error === 'string' ? body.error : '';
    } catch { /* not a JSON body: no words */ }
  }
  const line = forTerminal(redactTokens(text)).replace(/\s+/g, ' ').trim();
  return line ? line.slice(0, 200) : null;
}

function milestoneCall(t, runner, args, what) {
  const r = runner(t.cli, ['api', '--hostname', t.host, ...args], { timeout: TIMEOUT });
  const opts = { platform: t.platform, host: t.host, what, plural: true };
  if (!r.ok) return { ok: false, why: whyFailed({ ok: false, status: httpStatus(r) }, opts), message: platformMessage(r) };
  try { return { ok: true, body: JSON.parse(r.stdout) }; } catch { return { ok: false, why: whyFailed({ unreadable: true }, opts), message: null }; }
}

const GH_MILESTONE_FIND = `query($owner:String!,$name:String!,$q:String!,$cursor:String){repository(owner:$owner,name:$name){milestones(first:${PAGE},after:$cursor,query:$q){pageInfo{hasNextPage endCursor} nodes{number title}}}}`;
const GH_MILESTONE_ITEMS = `query($owner:String!,$name:String!,$number:Int!,$cursor:String){repository(owner:$owner,name:$name){milestone(number:$number){issues(first:${PAGE},after:$cursor,states:[OPEN]){pageInfo{hasNextPage endCursor} nodes{number labels(first:100){nodes{name}}}}}}}`;
const unreadable = (t, what) => ({ ok: false, why: whyFailed({ unreadable: true }, { platform: t.platform, host: t.host, what }), message: null });
// Too many to read is not a failed read: the goal is too large, and the caller says so.
const tooMany = (what) => ({ ok: false, tooLarge: true, why: `${what} has more than ${MAX_ITEMS} open items`, message: null });

function ghMilestoneItems(t, milestone, runner) {
  const [owner, name, ...rest] = t.repo.split('/');
  if (!name || rest.length) return { ok: false, why: `${shown(t.repo)} is not an owner/name GitHub repo path`, message: null };
  const what = `the milestone ${shown(milestone)} of ${shown(t.repo)}`;
  const base = ['graphql', '-f', `owner=${owner}`, '-f', `name=${name}`];
  let number = /^\d{1,10}$/.test(milestone) ? Number(milestone) : null;
  if (number === null) {
    // The search matches parts of titles, so the exact one may be on a later page: read on until it is found.
    let after = null;
    for (let page = 0; page < MAX_PAGES && number === null; page++) {
      const args = [...base, '-f', `query=${GH_MILESTONE_FIND}`, '-f', `q=${milestone}`];
      if (after) args.push('-f', `cursor=${after}`);
      const res = milestoneCall(t, runner, args, what);
      if (!res.ok) return res;
      const found = res.body?.data?.repository?.milestones;
      if (!Array.isArray(found?.nodes)) return unreadable(t, what);
      number = found.nodes.find((m) => m?.title === milestone && Number.isInteger(m.number))?.number ?? null;
      if (number !== null || !found.pageInfo?.hasNextPage) break;
      after = found.pageInfo.endCursor;
      if (!after) return unreadable(t, what);
    }
    if (number === null) return { ok: false, why: `${shown(t.repo)} has no milestone called ${shown(milestone)}`, message: null };
  }
  const items = [];
  let cursor = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const args = [...base, '-f', `query=${GH_MILESTONE_ITEMS}`, '-F', `number=${number}`];
    if (cursor) args.push('-f', `cursor=${cursor}`);
    const res = milestoneCall(t, runner, args, what);
    if (!res.ok) return res;
    const repo = res.body?.data?.repository;
    if (repo && repo.milestone === null) return { ok: false, why: `${shown(t.repo)} has no milestone number ${number}`, message: null };
    const issues = repo?.milestone?.issues;
    if (!Array.isArray(issues?.nodes)) return unreadable(t, what);
    for (const n of issues.nodes) if (Number.isInteger(n?.number)) items.push({ number: n.number, labels: (n.labels?.nodes || []).map((l) => clean(l?.name)).filter(Boolean) });
    if (!issues.pageInfo?.hasNextPage) return { ok: true, items };
    cursor = issues.pageInfo.endCursor;
    if (!cursor) return unreadable(t, what);
  }
  return tooMany(what);
}

function glMilestoneItems(t, milestone, runner) {
  const project = `projects/${encodeURIComponent(t.repo)}`;
  const what = `the milestone ${shown(milestone)} of ${shown(t.repo)}`;
  const byIid = /^\d{1,10}$/.test(milestone);
  const found = milestoneCall(t, runner, [`${project}/milestones?${byIid ? `iids[]=${milestone}` : `title=${encodeURIComponent(milestone)}`}`], what);
  if (!found.ok) return found;
  if (!Array.isArray(found.body)) return unreadable(t, what);
  const m = found.body.find((x) => Number.isInteger(x?.id) && (byIid ? x.iid === Number(milestone) : x.title === milestone));
  if (!m) return { ok: false, why: `${shown(t.repo)} has no milestone ${byIid ? 'number ' : 'called '}${shown(milestone)}`, message: null };
  // Only open items are asked for, so closed ones neither count toward the read limit nor hide behind it.
  const at = `${project}/issues?milestone=${encodeURIComponent(m.title)}&state=opened&per_page=${PAGE}`;
  const items = [];
  // One page past the limit is asked for: only an empty one proves that a full last page was the end.
  for (let page = 1; page <= MAX_PAGES + 1; page++) {
    const res = milestoneCall(t, runner, [`${at}&page=${page}`], what);
    if (!res.ok) return res;
    if (!Array.isArray(res.body)) return unreadable(t, what);
    if (page > MAX_PAGES) return res.body.length ? tooMany(what) : { ok: true, items };
    for (const n of res.body) {
      if (!Number.isInteger(n?.iid) || n.state !== 'opened') continue;
      // A confidential item's labels drive nothing, as everywhere else in yad.
      items.push({ number: n.iid, labels: n.confidential === true || !Array.isArray(n.labels) ? [] : n.labels.map(clean).filter(Boolean) });
    }
    if (res.body.length < PAGE) return { ok: true, items };
  }
  return tooMany(what);
}

export function readMilestoneItems(t, milestone, { runner = run } = {}) {
  const title = String(milestone ?? '').trim();
  if (!title) return { ok: false, why: 'no milestone was named', message: null };
  return t.platform === 'github' ? ghMilestoneItems(t, title, runner) : glMilestoneItems(t, title, runner);
}

// ---- the model -------------------------------------------------------------------------------------

// Status from facts. `epicStage` is the linked epic's stage, or null with no linked epic.
export function itemStatus(state, epicStage = null) {
  if (state === 'closed') return { status: 'done', flags: epicStage && epicStage !== 'shipped' ? ['closed, epic still running'] : [] };
  if (epicStage === 'shipped') return { status: 'done', flags: ['epic shipped, item still open'] };
  return { status: epicStage ? 'in progress' : 'todo', flags: [] };
}

const rank = (list, v) => { const i = list.indexOf(v); return i < 0 ? list.length : i; };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const late = (v) => v || '9999-99-99';
const tie = (a, b) => cmp(rank(PRIORITIES, a.priority), rank(PRIORITIES, b.priority)) || cmp(late(a.due), late(b.due)) || cmp(b.updated || '', a.updated || '') || cmp(a.ref, b.ref);
export const SORTERS = {
  priority: tie,
  type: (a, b) => cmp(rank(ITEM_TYPES, a.type), rank(ITEM_TYPES, b.type)) || tie(a, b),
  status: (a, b) => cmp(rank(STATUSES, a.status), rank(STATUSES, b.status)) || tie(a, b),
  due: (a, b) => cmp(late(a.due), late(b.due)) || tie(a, b),
  updated: (a, b) => cmp(b.updated || '', a.updated || '') || tie(a, b),
};

// One account, across platforms: the same login on two hosts can be two people.
export const accountId = (a) => `${a.platform}/${String(a.host).toLowerCase()}/${String(a.login).toLowerCase()}`;

// The Product repo's items are `#12`, every other repo's `<label>#12`.
export function buildIssues(root, { now = Date.now(), closedSinceMs = now - DEFAULT_CLOSED_DAYS * DAY, env = process.env, runner, authCache = new Map() } = {}) {
  const r = runner ? { runner } : {};
  const notes = [];
  const productConfig = readJSON(productConfigPath(root), null);
  const rules = labelRules(productConfig, notes);
  const identity = productIdentity(root, { productConfig, ...r });
  const got = readMembers(root, { identity });
  const notRead = [];
  // With no local paths judged, the one thing written here is an unreadable registry: code repos went unread.
  const sources = repoSources(root, identity, productConfig, notRead, env, { localPaths: false });
  const registryUnread = notRead.length > 0;
  const seen = new Set();
  const links = allLinks(root);
  if (links.unreadable.length) notes.push(`the item links of ${links.unreadable.join(', ')} could not be read, so items linked there show as unlinked`);
  const stages = new Map();
  const stageOf = (e) => { if (!stages.has(e)) stages.set(e, epicStage(root, e)); return stages.get(e); };
  const items = [];
  const repos = [];
  for (const s of sources) {
    const target = prTarget({ platform: s.platform, gitUrl: s.gitUrl }, { env, authCache, ...r });
    const key = target.host && target.repo ? `${target.host}/${target.repo}`.toLowerCase() : null;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const res = target.ok ? listTrackerItems(target, { closedSinceMs, env, ...r }) : target;
    repos.push({ label: s.label, platform: target.platform ?? null, host: target.host ?? null, repo: target.repo ?? null, read: !!res.ok, why: res.ok ? null : res.why, partial: !!res.partial, issuesOff: !!res.off });
    if (!res.ok) { notRead.push(`${s.label}: not read — ${res.why}`); continue; }
    if (res.off) notes.push(`${s.label}: issues are turned off for this repo`);
    if (res.partial) notes.push(`${s.label}: not every item was read${res.why ? ` — ${res.why}` : ` (the limit is ${MAX_ITEMS} of each state)`}, so the list is incomplete`);
    for (const it of res.items) {
      const p = pick(it.labels, rules.priority);
      const ty = pickType(it.labels, rules.type);
      // Several epics can share an item. A linked epic whose ledger cannot be read still counts as started.
      const linked = links.byItem.get(itemKey({ host: target.host, repo: target.repo, number: it.number })) || [];
      const st = itemStatus(it.state, linked.length ? (combinedStage(linked.map(stageOf)) ?? 'in-shape') : null);
      const flags = [...st.flags];
      const epicRows = linked.map((id) => ({ id, stage: stageOf(id) }));
      if (epicRows.some((e) => e.stage === null)) flags.push('linked epic could not be read, so this status is a guess');
      if (p.more) flags.push('more than one priority label');
      if (ty.more) flags.push('more than one type label');
      const assignees = it.logins.map((login) => {
        const m = whoseAccount(got.members, { platform: target.platform, host: target.host, login }, got.disputed);
        return { login: clean(login), member: m.member ? m.member.primary.login : null, memberKey: m.member ? accountId(m.member.primary) : null, ambiguous: !!m.ambiguous };
      });
      items.push({ ref: `${s.label === 'Product' ? '' : s.label}#${it.number}`, repo: s.label, platform: target.platform, host: target.host, number: it.number, title: it.title, url: it.url,
        state: it.state, kind: it.kind, priority: p.value, type: ty.value, labels: it.labels, assignees, created: it.created, updated: it.updated, closed: it.closed, due: it.due,
        confidential: it.confidential, status: st.status, epic: epicRows[0] ?? null, epics: epicRows, flags });
    }
  }
  items.sort(SORTERS.priority);
  return { items, repos, notRead, notes, closedSince: new Date(closedSinceMs).toISOString().slice(0, 10), untrustedFields: ['title', 'labels'], registryUnread, memberErrors: got.errors?.length ?? 0 };
}

const list = (v) => String(v).split(',').map((x) => x.trim()).filter(Boolean);
const lower = (v) => String(v).toLowerCase();

// Narrow and sort. `mine` (from `--me`) is a map `platform\0host` → this person's login.
// `label` (#514): each value is a comma list, and an item must carry one name of EVERY value — so
// `--label a --label b` asks for both and `--label a,b` for either. Whole names, any case.
export function applyFilters(items, { priority, type, status, assignee, repo, label = [], since, until, date = 'created', sort = 'priority', mine = null } = {}) {
  const inList = (want, v, none) => !want || list(want).map(lower).includes(lower(v ?? none));
  const labelSets = (Array.isArray(label) ? label : [label]).filter((v) => v != null).map((v) => list(v).map(labelKey));
  const hasLabels = (i) => { const have = new Set(i.labels.map(labelKey)); return labelSets.every((any) => any.some((n) => have.has(n))); };
  const out = items.filter((i) => inList(priority, i.priority, 'none') && inList(type, i.type, 'none') && inList(status, i.status, '') && inList(repo, i.repo, '') && hasLabels(i)
    && (!assignee || (lower(assignee) === 'none' ? i.assignees.length === 0 : i.assignees.some((a) => [a.login, a.member].filter(Boolean).map(lower).includes(lower(assignee)))))
    && (!mine || i.assignees.some((a) => mine.get(`${i.platform}\0${i.host}`)?.toLowerCase() === a.login.toLowerCase()))
    && (!since || (i[date] && i[date] >= since)) && (!until || (i[date] && i[date] <= until)));
  return out.sort(SORTERS[sort]);
}

export function summarize(items) {
  const by = (key, values) => Object.fromEntries([...values, 'none'].map((v) => [v, items.filter((i) => (i[key] ?? 'none') === v).length]));
  return { total: items.length, status: Object.fromEntries(STATUSES.map((s) => [s, items.filter((i) => i.status === s).length])), priority: by('priority', PRIORITIES), type: by('type', ITEM_TYPES),
    unassigned: items.filter((i) => !i.assignees.length).length };
}

// ---- output ----------------------------------------------------------------------------------------

const FOOTER = 'Item titles are included. Check this report before sharing it outside the team. A repo listed under "Not read" may hold more items.';
const who = (i) => (i.assignees.length ? i.assignees.map((a) => a.member || a.login).join(', ') : 'unassigned');
const counts = (s) => `${s.total} item${s.total === 1 ? '' : 's'}: ${STATUSES.map((v) => `${s.status[v]} ${v}`).join(', ')}; ${s.priority.none} with no priority, ${s.type.none} with no type, ${s.unassigned} unassigned`;
const gaps = (m) => [...m.notRead, ...m.notes];

// An item's other labels as text, or '' (#514). Label names are the platform's text: `clean` made them safe to print.
const othersOf = (i, rules) => otherLabels(i.labels, rules);

function renderText(m, rules = labelRules(null)) {
  info(c.bold(counts(m.summary)));
  for (const i of m.items) {
    const others = othersOf(i, rules);
    log(`  ${i.ref.padEnd(14)} ${(i.priority ?? '--').padEnd(3)} ${(i.type ?? '-').padEnd(12)} ${i.status.padEnd(12)} ${who(i).padEnd(16)} ${i.title}${others.length ? c.dim(`  {${others.join(', ')}}`) : ''}${i.flags.length ? c.yellow(`  [${i.flags.join('; ')}]`) : ''}`);
  }
  if (!m.items.length) log(m.notRead.length ? '  nothing found in the repos that answered' : '  no items');
  for (const g of gaps(m)) note(c.yellow(g));
}

// A title in Markdown: every character that could start a link, an image, code or a tag is escaped, and so
// are the triggers of GitHub's automatic links (`https:`, `www.`, an address's `@`).
export const mdEscape = (s) => String(s ?? '').replace(/\r?\n/g, ' ').replace(/([\\`*_{}[\]()<>#|!~&:@])/g, '\\$1').replace(/(?<![a-z0-9])www\./gi, (w) => `${w.slice(0, 3)}\\.`);

export function renderMarkdown(m, rules = labelRules(null)) {
  const L = ['# Issues and work items', '', `- ${counts(m.summary)}`, `- Closed items since ${m.closedSince}`, '', '| Item | Priority | Type | Status | Assignee | Due | Title | Labels | Notes |', '|---|---|---|---|---|---|---|---|---|'];
  for (const i of m.items) {
    L.push(`| ${i.url ? `[${mdEscape(i.ref)}](${i.url.replace(/[()|]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)})` : mdEscape(i.ref)} | ${i.priority ?? 'none'} | ${i.type ?? 'none'} | ${i.status} | ${mdEscape(who(i))} | ${i.due ?? ''} | ${mdEscape(i.title)} | ${mdEscape(othersOf(i, rules).join(', '))} | ${mdEscape(i.flags.join('; '))} |`);
  }
  if (gaps(m).length) L.push('', '## Not read, or incomplete', '', ...gaps(m).map((g) => `- ${mdEscape(g)}`));
  L.push('', `_${FOOTER}_`, '');
  return L.join('\n');
}

const options = (values) => values.map((v) => `<option value="${esc(lower(v))}">${esc(v)}</option>`).join('');

// One self-contained file. The table is written here, escaped, and reads with scripting off. The script only
// hides and re-orders those rows using their data attributes; it never builds markup from an item's text.
// The page with the Product's brand (E184) added after its own CSS, so the brand's colours and fonts win.
export function renderHtml(m, rules = labelRules(null), { brandCss = '' } = {}) {
  const html = renderHtmlPage(m, rules);
  return brandCss ? html.replace('</style>', () => `\n${brandCss}\n</style>`) : html;
}
function renderHtmlPage(m, rules = labelRules(null)) {
  const people = [...new Set(m.items.flatMap((i) => i.assignees.map((a) => a.member || a.login)))].sort();
  // #514: every other label seen, once each (the first spelling met), for the Label filter.
  const labelNames = [...new Map(m.items.flatMap((i) => othersOf(i, rules)).map((l) => [lower(l), l]).reverse()).values()].sort((a, b) => lower(a).localeCompare(lower(b)));
  const repos = [...new Set(m.items.map((i) => i.repo))].sort();
  const cell = (label, inner, cls = '') => `<td data-label="${label}"${cls ? ` class="${cls}"` : ''}>${inner}</td>`;
  const row = (i) => {
    const members = i.assignees.map((a) => lower(a.member || a.login)).join('\n');
    const others = othersOf(i, rules);
    const num = i.url ? `<a href="${esc(i.url)}" rel="noopener noreferrer">${esc(i.ref)}</a>` : esc(i.ref);
    return `<tr data-priority="${rank(PRIORITIES, i.priority)}" data-p="${esc(lower(i.priority ?? 'none'))}" data-type="${rank(ITEM_TYPES, i.type)}" data-t="${esc(lower(i.type ?? 'none'))}" data-status="${rank(STATUSES, i.status)}" data-s="${esc(i.status)}" data-repo="${esc(lower(i.repo))}" data-members="${esc(members)}" data-l="${esc(others.map(lower).join('\n'))}" data-created="${esc(i.created ?? '')}" data-updated="${esc(i.updated ?? '')}" data-due="${esc(i.due ?? '')}" data-ref="${esc(i.ref)}">`
      + cell('Item', num, 'ref') + cell('Priority', i.priority ? `<span class="pri pri-${esc(lower(i.priority))}">${esc(i.priority)}</span>` : '<span class="dim">none</span>')
      + cell('Type', i.type ? esc(i.type) : '<span class="dim">none</span>') + cell('Status', `<span class="st st-${rank(STATUSES, i.status)}">${esc(i.status)}</span>`)
      + cell('Title', `${esc(i.title)}${i.flags.map((f) => `<span class="flag">${esc(f)}</span>`).join('')}`, 'title') + cell('Assignee', i.assignees.length ? esc(who(i)) : '<span class="dim">unassigned</span>')
      + cell('Labels', others.length ? others.map((l) => `<span class="lbl">${esc(l)}</span>`).join(' ') : '<span class="dim">none</span>')
      + cell('Epic', i.epic ? esc(i.epic.id) : '<span class="dim">none</span>') + cell('Created', esc(i.created ?? ''), 'date') + cell('Updated', esc(i.updated ?? ''), 'date') + cell('Due', esc(i.due ?? ''), 'date') + '</tr>';
  };
  const th = (key, label) => `<th scope="col"${key ? ` aria-sort="none"` : ''}>${key ? `<button type="button" data-sort="${key}">${label}</button>` : label}</th>`;
  const select = (id, label, opts) => `<label>${label}<select id="${id}"><option value="">All</option>${opts}</select></label>`;
  const missing = gaps(m);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:">
<title>Issues and work items</title><style>
:root{--bg:#fff;--fg:#1d2026;--dim:#5d6470;--card:#f6f7f9;--line:#e1e4ea;--link:#0b57d0;--warn:#8a4b00;--p0:#b3261e;--p1:#b3541e}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--fg:#e6e8ee;--dim:#9aa0ad;--card:#181b22;--line:#2b303a;--link:#8ab4f8;--warn:#f0b35a;--p0:#f28b82;--p1:#f6ae74}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:1240px;margin:0 auto;padding:28px 16px}h1{font-size:22px;margin:0 0 4px}.sub{color:var(--dim);margin:0 0 16px}a{color:var(--link)}.dim{color:var(--dim)}
.gaps{border:1px solid var(--line);border-left:4px solid var(--warn);border-radius:6px;padding:10px 14px;margin:0 0 16px}.gaps h2{font-size:14px;margin:0 0 4px}.gaps ul{margin:0;padding-left:18px}
.filters{display:flex;flex-wrap:wrap;gap:10px;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px;margin:0 0 12px}
.filters label{display:flex;flex-direction:column;font-size:12px;color:var(--dim);gap:2px}select,input,#reset{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:5px;padding:4px 6px;min-height:32px}#reset{align-self:flex-end;cursor:pointer}
#count{margin:0 0 8px;color:var(--dim)}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:12px;color:var(--dim);white-space:nowrap}th button{all:unset;cursor:pointer}th button:focus-visible{outline:2px solid var(--link)}
[aria-sort=ascending] button::after{content:" ▲"}[aria-sort=descending] button::after{content:" ▼"}td.ref,td.date{white-space:nowrap}td.title{min-width:260px;overflow-wrap:anywhere}
.pri{font-weight:600}.pri-p0{color:var(--p0)}.pri-p1{color:var(--p1)}.st{white-space:nowrap}.st-0{color:var(--dim)}.flag{display:block;color:var(--warn);font-size:12px}.lbl{display:inline-block;border:1px solid var(--line);border-radius:10px;padding:0 6px;font-size:12px;white-space:nowrap}
footer{color:var(--dim);font-size:12px;margin-top:20px;border-top:1px solid var(--line);padding-top:10px}
@media (max-width:720px){thead{position:absolute;left:-9999px}tr{display:block;border:1px solid var(--line);border-radius:8px;margin:0 0 10px;padding:6px 10px}td{display:flex;gap:10px;border:0;padding:3px 0}td::before{content:attr(data-label);color:var(--dim);flex:0 0 72px;font-size:12px}td:empty{display:none}td.title{min-width:0;display:block}td.title::before{display:block}}
</style></head><body><div class="wrap"><h1>Issues and work items</h1>
<p class="sub">${esc(counts(m.summary))}. Closed items since ${esc(m.closedSince)}.</p>
${missing.length ? `<section class="gaps"><h2>Not read, or incomplete</h2><ul>${missing.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></section>` : ''}
<form class="filters" id="filters">${select('f-member', 'Member', `<option value="\n">Unassigned</option>${options(people)}`)}${select('f-t', 'Type', `${options(ITEM_TYPES)}<option value="none">None</option>`)}${select('f-p', 'Priority', `${options(PRIORITIES)}<option value="none">None</option>`)}${select('f-s', 'Status', options(STATUSES))}${select('f-repo', 'Repo', options(repos))}${select('f-l', 'Label', options(labelNames))}
<label>Date<select id="f-date">${DATE_FIELDS.map((d) => `<option value="${d}">${d[0].toUpperCase()}${d.slice(1)}</option>`).join('')}</select></label><label>From<input type="date" id="f-from"></label><label>To<input type="date" id="f-to"></label><button type="reset" id="reset">Clear</button></form>
<p id="count" role="status"></p><table><thead><tr>${th('ref', 'Item')}${th('priority', 'Priority')}${th('type', 'Type')}${th('status', 'Status')}${th('', 'Title')}${th('', 'Assignee')}${th('', 'Labels')}${th('', 'Epic')}${th('created', 'Created')}${th('updated', 'Updated')}${th('due', 'Due')}</tr></thead>
<tbody id="rows">${m.items.map(row).join('\n')}</tbody></table>${m.items.length ? '' : `<p class="dim">${m.notRead.length ? 'Nothing found in the repos that answered.' : 'No items.'}</p>`}
<footer>${esc(FOOTER)}</footer></div>
<script>${PAGE_SCRIPT}</script></body></html>\n`;
}

// Fixed text: no value from an item is ever part of this script.
const PAGE_SCRIPT = `(function(){var body=document.getElementById('rows'),rows=[].slice.call(body.rows),all=rows.length,$=function(i){return document.getElementById(i)},count=$('count');
function apply(){var m=$('f-member').value,t=$('f-t').value,p=$('f-p').value,s=$('f-s').value,r=$('f-repo').value,l=$('f-l').value,d=$('f-date').value,a=$('f-from').value,b=$('f-to').value,n=0;rows.forEach(function(x){var v=x.dataset[d],on=(!t||x.dataset.t===t)&&(!p||x.dataset.p===p)&&(!s||x.dataset.s===s)&&(!r||x.dataset.repo===r)&&(!l||x.dataset.l.split('\\n').indexOf(l)>=0)&&(!m||(m==='\\n'?x.dataset.members==='':x.dataset.members.split('\\n').indexOf(m)>=0))&&(!a||(v&&v>=a))&&(!b||(v&&v<=b));x.hidden=!on;if(on)n++});count.textContent='Showing '+n+' of '+all}
var form=$('filters');form.addEventListener('input',apply);form.addEventListener('change',apply);form.addEventListener('reset',function(){setTimeout(apply,0)});form.addEventListener('submit',function(e){e.preventDefault()});
var num={priority:1,type:1,status:1};document.querySelectorAll('[data-sort]').forEach(function(btn){btn.addEventListener('click',function(){var k=btn.dataset.sort,th=btn.parentNode,up=th.getAttribute('aria-sort')!=='ascending';document.querySelectorAll('th[aria-sort]').forEach(function(h){h.setAttribute('aria-sort','none')});th.setAttribute('aria-sort',up?'ascending':'descending');rows.sort(function(x,y){var a=x.dataset[k],b=y.dataset[k];if(!a!==!b)return a?-1:1;var c=num[k]?a-b:a.localeCompare(b,undefined,{numeric:true});return up?c:-c});rows.forEach(function(x){body.appendChild(x)})})});apply()})();`;

// ---- the commands ----------------------------------------------------------------------------------

const LIST_ONLY = new Set(['--priority', '--type', '--status', '--label', '--assignee', '--me', '--repo', '--since', '--until', '--date', '--sort', '--closed-since', '--format', '--out', '--json', '--dir']);
// The Markdown link of an item's URL, with the characters that would end it encoded.
export const mdUrl = (u) => u.replace(/[()|]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

const LABEL_FLAGS = new Set(['--dry-run', '--json', '--dir']);
const WORD_FLAGS = new Set(['--json', '--dir']);
export const foreignFlags = (argv, action) => argv.filter((a) => a.startsWith('-') && !(action === 'labels' || action === 'sync' ? LABEL_FLAGS : action === 'list' ? LIST_ONLY : WORD_FLAGS).has(a.split('=')[0]));

function checkValues(flag, value, allowed) {
  if (!value) return null;
  const bad = list(value).filter((v) => !allowed.map(lower).includes(lower(v)));
  return bad.length ? `unknown ${flag} ${forTerminal(bad.join(', '))} (use ${allowed.join(', ')})` : null;
}

const oneValue = (flag, value, allowed) => (value && !allowed.map(lower).includes(lower(value)) ? `unknown ${flag} ${forTerminal(String(value))} (use one of ${allowed.join(', ')})` : null);
const realDate = (v) => DATE_RE.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

function closedSince(value, now) {
  if (value === null || value === undefined) return { ms: now - DEFAULT_CLOSED_DAYS * DAY };
  const d = String(value).match(/^(\d{1,4})d$/);
  if (d) return { ms: now - Number(d[1]) * DAY };
  if (realDate(value)) return { ms: Date.parse(value) };
  return { error: `--closed-since must be YYYY-MM-DD or <N>d (got ${forTerminal(String(value))})` };
}

// `yad issues [list]`. Returns the model (E1 makes it the `--json` answer), or undefined after refusing.
export async function runIssuesList(root, { priority = null, type = null, status = null, label = [], assignee = null, me = false, repo = null, since = null, until = null, date = null, sort = null, closedSince: closed = null, format = null, out = null, json = false, now = Date.now(), env = process.env, runner, loginOf = platformLogin } = {}) {
  const refuse = (msg, hint) => { fail(msg); if (hint) hand(hint); process.exitCode = 1; };
  if (!fs.existsSync(productConfigPath(root))) return refuse('not a Product (no .sdlc/product.json here)', 'run it from the Product, or pass --dir');
  if (!format && out) format = /\.html?$/i.test(out) ? 'html' : 'md';
  if (format && !['md', 'html'].includes(format)) return refuse(`unknown --format ${forTerminal(String(format))}`, 'use --format md or --format html (or --json for the data)');
  if (assignee && me) return refuse('pass --assignee <login> or --me, not both');
  const labels = (Array.isArray(label) ? label : [label]).filter((v) => v != null);
  if (labels.some((v) => !list(v).length)) return refuse('--label needs a label name', 'pass --label <name>; repeat it to ask for more than one, or give a comma list for any of them');
  for (const bad of [checkValues('--priority', priority, [...PRIORITIES, 'none']), checkValues('--type', type, [...ITEM_TYPES, 'none']), checkValues('--status', status, STATUSES), oneValue('--sort', sort, SORTS), oneValue('--date', date, DATE_FIELDS)]) if (bad) return refuse(bad);
  for (const [flag, v] of [['--since', since], ['--until', until]]) if (v && !realDate(v)) return refuse(`${flag} must be a real date, YYYY-MM-DD (got ${forTerminal(String(v))})`);
  const window = closedSince(closed, now);
  if (window.error) return refuse(window.error);
  const whole = buildIssues(root, { now, closedSinceMs: window.ms, env, ...(runner ? { runner } : {}) });
  let mine = null;
  if (me) {
    mine = new Map();
    for (const r of whole.repos) {
      if (!r.read) continue;
      const key = `${r.platform}\0${r.host}`;
      if (!mine.has(key)) { const l = loginOf(root, r.platform, { env, host: r.host, ...(runner ? { runner } : {}) }); if (l) mine.set(key, l); }
    }
    if (!mine.size && whole.repos.some((r) => r.read)) return refuse('yad cannot tell who you are on these platforms', 'pass --assignee <login>, or log in (gh auth login / glab auth login)');
    for (const r of whole.repos) if (r.read && !mine.has(`${r.platform}\0${r.host}`)) whole.notes.push(`${r.label}: yad cannot tell who you are on ${shown(r.host)}, so its items are left out of --me`);
  }
  // With no readable registry the list of names is incomplete, so a name it lacks proves nothing.
  if (repo && !whole.registryUnread) {
    const known = whole.repos.map((r) => r.label);
    const bad = list(repo).filter((v) => !known.map(lower).includes(lower(v)));
    if (bad.length) return refuse(`no repo named ${forTerminal(bad.join(', '))}`, `use one of: ${known.join(', ')}`);
  }
  const items = applyFilters(whole.items, { priority, type, status, label: labels, assignee, repo, since, until, date: date ? lower(date) : 'created', sort: sort ? lower(sort) : 'priority', mine });
  const model = { ...whole, items, summary: summarize(items), unfiltered: whole.items.length };
  const rules = labelRules(readJSON(productConfigPath(root), null));
  if (format) {
    // E180: with no --out, saved in the local reports folder, named by the repos it covers and its count.
    const scope = repo ? list(repo).join(' ') : 'all repos';
    const saved = writeOrSave(root, { out, kind: 'issues', scope, state: `${items.length} items`, ext: format, content: format === 'md' ? renderMarkdown(model, rules) : renderHtml(model, rules, { brandCss: brandForPage(root, 'issues').css }), command: 'issues list', env });
    if (saved.problem) return refuse(saved.problem);
    for (const w of saved.warnings) warn(w);
    const dest = saved.file;
    if (json) note(`wrote ${format.toUpperCase()} report → ${dest}`); else info(`wrote ${format.toUpperCase()} report → ${c.bold(dest)}`);
    for (const g of gaps(model)) if (!json) note(c.yellow(g));
    return { ...model, out: dest };
  }
  if (!json) renderText(model, rules);
  return { ...model, out: null };
}

// Every label name on one repo, lower-cased, or `{ ok:false, why }`.
export function readLabels(t, runner) {
  const gh = t.platform === 'github';
  const at = gh ? `repos/${t.repo}/labels?per_page=${PAGE}` : `projects/${encodeURIComponent(t.repo)}/labels?per_page=${PAGE}`;
  const names = new Set();
  // #514: `keys` and `real` are by `labelKey`; `names` stays lower-cased only, as its other callers read it.
  const keys = new Set();
  const real = new Map(); // labelKey → the repo's own spelling, so a label is added and removed as the repo spells it
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = api(runner, t.cli, t.host, `${at}&page=${page}`);
    if (!res.ok || !Array.isArray(res.body)) return { ok: false, why: whyFailed(res.ok ? { unreadable: true } : res, { platform: t.platform, host: t.host, what: `the labels of ${shown(t.repo)}`, plural: true }) };
    for (const l of res.body) if (typeof l?.name === 'string') { names.add(l.name.toLowerCase()); const k = labelKey(l.name); keys.add(k); if (!real.has(k)) real.set(k, l.name); }
    if (res.body.length < PAGE) return { ok: true, names, keys, real };
  }
  return { ok: false, why: `${shown(t.repo)} has more labels than yad reads` };
}

export function createLabel(t, name, color, runner) {
  const gh = t.platform === 'github';
  const at = gh ? `repos/${t.repo}/labels` : `projects/${encodeURIComponent(t.repo)}/labels`;
  return runner(t.cli, ['api', '--hostname', t.host, '-X', 'POST', at, '-f', `name=${name}`, '-f', `color=${gh ? color : `#${color}`}`], { timeout: TIMEOUT });
}

// `yad issues labels`: add the predefined labels each repo lacks. A label counts as there if ANY accepted
// spelling is (a repo with `P1` is not given `priority: P1`).
export async function runIssuesLabels(root, { dryRun = false, json = false, env = process.env, runner = run } = {}) {
  if (!fs.existsSync(productConfigPath(root))) { fail('not a Product (no .sdlc/product.json here)'); hand('run it from the Product, or pass --dir'); process.exitCode = 1; return undefined; }
  const notes = [];
  const productConfig = readJSON(productConfigPath(root), null);
  const rules = labelRules(productConfig, notes);
  const identity = productIdentity(root, { productConfig, runner });
  const notRead = [];
  const sources = repoSources(root, identity, productConfig, notRead, env, { localPaths: false });
  const authCache = new Map();
  const seen = new Set();
  const repos = [];
  for (const s of sources) {
    const t = prTarget({ platform: s.platform, gitUrl: s.gitUrl }, { env, authCache, runner });
    const key = t.host && t.repo ? `${t.host}/${t.repo}`.toLowerCase() : null;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    if (!t.ok) { repos.push({ label: s.label, read: false, why: t.why, created: [], failed: [], missing: [] }); continue; }
    const have = readLabels(t, runner);
    if (!have.ok) { repos.push({ label: s.label, read: false, why: have.why, created: [], failed: [], missing: [] }); continue; }
    const missing = Object.entries(rules).flatMap(([kind, table]) => Object.values(table).filter((names) => !names.some((n) => have.names.has(n.toLowerCase()))).map((names) => ({ name: names[0], color: LABEL_COLOR[kind] })));
    const created = [];
    const failed = [];
    if (!dryRun) for (const l of missing) (createLabel(t, l.name, l.color, runner).ok ? created : failed).push(l.name);
    repos.push({ label: s.label, read: true, why: null, created, failed, missing: missing.map((l) => l.name) });
  }
  if (!json) {
    for (const r of repos) {
      if (!r.read) note(c.yellow(`${r.label}: not read — ${r.why}`));
      else if (!r.missing.length) info(`${r.label}: every label is there`);
      else if (dryRun) info(`${r.label}: would create ${r.missing.join(', ')}`);
      else { if (r.created.length) info(`${r.label}: created ${r.created.join(', ')}`); if (r.failed.length) note(c.yellow(`${r.label}: could not create ${r.failed.join(', ')} (your login may not be allowed to)`)); }
    }
    for (const n of [...notRead, ...notes]) note(c.yellow(n));
  }
  if (notRead.length || repos.some((r) => !r.read || r.failed.length)) process.exitCode = 1;
  return { dryRun, repos, notRead, notes };
}
