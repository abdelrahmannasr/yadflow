// `yad usage` — the team-member adoption & behavior report.
//
// DERIVED, READ-ONLY, NO NEW SOURCE OF TRUTH. This command reconstructs each contributor's audit
// trail entirely from data ALREADY in git — the approval/comment/ship ledgers + git authorship — and
// renders it as a portable report (HTML by default) to a location the caller chooses. It writes no
// tracked state, hooks no commands, and stores nothing that cannot be rebuilt from the repos. This
// mirrors how `yad-status` and `thread-resolved.md` derive their views (see docs/phase-5-build-plan.md:
// instrumentation is derived and read-only, never a new ledger).
//
// PRIVACY: the report is FACTUAL — names/logins, action kinds, epic IDs, integer counts, dates, and
// explainable hygiene flags. It NEVER emits emails, commit messages, or free-text comment bodies. It is
// a workflow-hygiene / adoption view for an EM, not a judgmental scorecard (see memory:
// no-private-data-in-reports).
//
// PEOPLE COME FROM ACTIVITY, NOT FROM A LIST (E62). Before the roster was removed this report seeded every
// member from it — so someone with no activity showed as `dormant` — and used it to join a person's
// ledger name, git name and login into one row. With no stored list, a person is whoever did something:
// the name a ledger records (the platform login since E62; the roster's name in older records) or the
// git author. One join survives because it is evidence rather than a claim: a GitHub or GitLab noreply
// commit address carries the login, so those commits land on the same row as that login's approvals.
// A person whose git name and login differ may appear on more than one row, and the report says so
// rather than guessing.
//
// An older record (one still carrying the `role` the roster gave it) names the person by their ROSTER
// name, which can be ANOTHER person's login — `al` was bob's roster name and alice's login. Read raw,
// the two landed on one row once alice's records were re-synced under her login. So an older record is
// read through the roster's name → login table (`legacyLogins`), the same one `yad gate sync` uses, and
// only when the roster still holds that name for exactly one login; an `unverified` record already names
// a login.
import fs from 'node:fs';
import path from 'node:path';
import { c, log, ok, note, warn, fail, readJSON, readPlainJSON, NOT_PLAIN_FILE, FILE_TOO_BIG, TOO_BIG_SAID, run, emitJSON, collectWarning } from './lib.mjs';
import { brandForPage } from './brand.mjs';
import { writeOrSave } from './reports-dir.mjs';
import { PROJECT_FILES, epicFiles, productConfigPath } from './manifest.mjs';
import { readShips, shipReview } from './ledger.mjs';
import { epicRoot, ledgerPersonLogin, FOUNDATION_DIR, FOUNDATION_EPIC, FOUNDATION_FILES } from './epic-state.mjs';
import { legacyLogins } from './gate.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Ledger read for the report. A MISSING file is normal (the epic hasn't reached that gate) and yields
// `def` silently; a file that EXISTS but fails to parse is surfaced to stderr and skipped — NOT thrown,
// since one corrupt ledger must not abort the whole derived view, but a silent under-count must never
// masquerade as "no activity" (an active reviewer wrongly left off the report). Mirrors the `readJSONStrict`
// hazard note in lib.mjs, softened to warn-and-continue for this read-only aggregation.
// A link or a folder in its place is never read (E125 b); it is warned about like a broken file.
function readLedger(p, def) {
  try {
    return readPlainJSON(p);
  } catch (e) {
    if (e.code === 'ENOENT') return def;
    // The reason names no absolute path: the ledger is already named by its epic, relative to the Product.
    const why = e.code === NOT_PLAIN_FILE ? 'it is a link or not a plain file, so it was not read' : e.code === FILE_TOO_BIG ? `it ${TOO_BIG_SAID}` : e instanceof SyntaxError ? e.message : (e.code || e.message);
    { const w = `skipped unreadable ledger ${path.basename(path.dirname(path.dirname(p)))}/${path.basename(p)}: ${why}`; collectWarning(w); note(c.yellow(w)); }
    return def;
  }
}

// The five kinds of workflow action we can attribute to an individual from git-tracked data.
export const ACTIONS = ['authored', 'commented', 'approved', 'shipped', 'committed'];

// Artifacts whose authoring commit counts as an "authored" event (a top-level epic artifact, or any
// story file). Ledger files under .sdlc/ are gate machinery, not authoring, and are excluded.
const ARTIFACT_FILES = new Set([
  'epic.md', 'analysis.md', 'architecture.md', 'contract.md', 'ui-design.md', 'DESIGN.md', 'test-cases.md',
]);

// ---- attribution -------------------------------------------------------------------------------

// The login a noreply commit address carries. It LIVES in cli/riskmap.mjs now, because E67's bash twin
// has to derive the same login and the rule is compared between the two; this export stays (rule 3 —
// add the new name beside the old) and is the one every older reader here still calls.
import { loginFromEmail } from './riskmap.mjs';
import { gateMemberMap, hashEmail } from './members.mjs';
import { judgedRepos } from './workspace.mjs';
export { loginFromEmail };

// ---- epic enumeration --------------------------------------------------------------------------

// The Foundation (E75) is appended when its ledger folder exists: approving or commenting on it is
// contribution like any other gate, and a report that left it out would under-count exactly the
// people who framed the product. The case-insensitive match on `epics/` is this report's own, older
// rule and is kept as it was.
function listEpics(root) {
  const dir = path.join(root, 'epics');
  const ids = fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && /^EP-[a-z0-9-]+$/i.test(e.name) && e.name !== FOUNDATION_EPIC)
      .map((e) => e.name)
    : [];
  if (fs.existsSync(path.join(root, FOUNDATION_DIR, '.sdlc'))) ids.push(FOUNDATION_EPIC);
  return ids.sort();
}

const inWindow = (date, since, until) => !!date && (!since || date >= since) && (!until || date <= until);

// ---- event derivation --------------------------------------------------------------------------

// Ledger-sourced events for one epic: approvals, comments, and ship engineer-reviews, attributed to the
// name the ledger records — as recorded, with nothing to translate it through.
export function ledgerEvents(root, epic, aliases = new Map()) {
  const f = epicFiles(epicRoot(root, epic));
  const events = [];
  const emit = (rec, rawName, action, date, extra = {}) => {
    if (!rawName || !date) return;
    // A record whose login a gate write recorded from the roster (E64, `rosterName`) names that login, just
    // as the name table said before the stamp — so the row stays one known by login. The rule LIVES in
    // cli/epic-state.mjs since E71, because the active-people count has to place a record on exactly the
    // person this report does — two readers that disagreed would split or fold a person between them.
    const login = ledgerPersonLogin(rec, rawName, aliases);
    events.push({ ts: date, actor: login || rawName, login, action, epic, ...extra });
  };
  for (const a of readLedger(f.approvals, []) || []) emit(a, a.approver, 'approved', a.date, { artifact: a.artifact });
  for (const cm of readLedger(f.comments, []) || []) emit(cm, cm.commenter, 'commented', cm.date, { artifact: cm.artifact });
  for (const s of readShips(epicRoot(root, epic))) {
    for (const er of s.engineer_review || []) emit(er, er.approver, 'shipped', s.shippedAt, { story: s.story, task: s.task, repo: s.repo, risk: s.risk });
  }
  return events;
}

// True for `epics/<EP>/<artifact>.md`, `epics/<EP>/stories/<file>.md`, or a Foundation section
// `foundation/<section>.md` (E75).
export function isArtifactPath(rel) {
  const parts = rel.split('/');
  if (parts[0] === FOUNDATION_DIR) return parts.length === 2 && FOUNDATION_FILES.includes(parts[1]);
  if (parts[0] !== 'epics' || parts.length < 3) return false;
  if (parts[2] === 'stories') return parts.length >= 4 && parts[3].endsWith('.md');
  return parts.length === 3 && ARTIFACT_FILES.has(parts[2]);
}

// Parse `git log --name-only` output into a flat list of {an, ae, ad, files[]} commits. Uses \x01 as
// the record marker and \x00 as the field separator so author names containing spaces never confuse it.
function parseGitLog(stdout) {
  const commits = [];
  let cur = null;
  for (const line of stdout.split('\n')) {
    if (line.startsWith('\x01')) {
      const [an, ae, ad] = line.slice(1).split('\x00');
      cur = { an, ae, ad, files: [] };
      commits.push(cur);
    } else if (line.trim() && cur) {
      cur.files.push(line.trim());
    }
  }
  return commits;
}

const GIT_PRETTY = '--pretty=format:\x01%an%x00%ae%x00%ad';

// git-sourced "authored" events: who committed which epic artifact, when. Degrades to [] when the Product
// is not a git repo (e.g. a test fixture dir), so the command never depends on git being present.
function gitAuthoredEvents(root, pairs = new Map()) {
  const r = run('git', ['-C', root, 'log', '--no-merges', '--date=short', GIT_PRETTY, '--name-only', '--', 'epics', FOUNDATION_DIR]);
  if (!r.ok || !r.stdout) return [];
  const events = [];
  for (const cm of parseGitLog(r.stdout)) {
    const login = loginFromEmail(cm.ae) || pairs.get(hashEmail(cm.ae)) || null;
    for (const rel of cm.files) {
      if (!isArtifactPath(rel)) continue;
      events.push({
        ts: cm.ad, actor: login || cm.an, login,
        action: 'authored', epic: rel.startsWith(`${FOUNDATION_DIR}/`) ? FOUNDATION_EPIC : rel.split('/')[1],
        artifact: rel.split('/').pop().replace(/\.md$/, ''),
      });
    }
  }
  return events;
}

// Optional (`--repos`): code commits in each connected code repo, attributed to the git author (or the
// login a noreply address carries). Judged first (E125): git runs only in a checkout yad may run git in,
// and only at a path relative to the Product, as the registry records it — an absolute path is skipped.
function repoCommitEvents(root, pairs = new Map()) {
  const reg = readJSON(path.join(root, PROJECT_FILES.reposRegistry), { repos: [] });
  const judged = judgedRepos(root, reg);
  for (const x of judged.skipped) warn(`${x.j.name} (${x.j.path}): ${x.why} — its commits are not counted`);
  const events = [];
  for (const { repo, j, target } of judged.ok) {
    if (path.isAbsolute(repo.path)) { warn(`${j.name} (${j.path}): an absolute path — its commits are not counted (record a path relative to the Product)`); continue; }
    const r = run('git', ['-C', target, 'log', '--no-merges', '--date=short', GIT_PRETTY]);
    if (!r.ok || !r.stdout) continue;
    for (const cm of parseGitLog(r.stdout)) {
      const login = loginFromEmail(cm.ae) || pairs.get(hashEmail(cm.ae)) || null;
      events.push({ ts: cm.ad, actor: login || cm.an, login, action: 'committed', repo: repo.name });
    }
  }
  return events;
}

// The full, window-filtered event stream. Deterministic: sorted by (date, action, epic/repo, actor).
export function deriveEvents(root, { since, until, repos = false } = {}) {
  // E131: a member file joins a commit's email to the person's login, so one person is one row. A report,
  // so GitLab's pairings count here too (the gate count reads GitHub's only).
  let pairs = new Map();
  try { pairs = gateMemberMap(root, { anyPlatform: true }); } catch { /* no members — rows stay as git names them */ }
  const events = [...gitAuthoredEvents(root, pairs)];
  let aliases = new Map();
  try { aliases = legacyLogins(readJSON(productConfigPath(root), null)); } catch { /* no Product — nothing to translate */ }
  for (const epic of listEpics(root)) events.push(...ledgerEvents(root, epic, aliases));
  if (repos) events.push(...repoCommitEvents(root, pairs));
  return events
    .filter((e) => inWindow(e.ts, since, until))
    .sort((a, b) =>
      a.ts.localeCompare(b.ts) || a.action.localeCompare(b.action) ||
      String(a.epic || a.repo || '').localeCompare(String(b.epic || b.repo || '')) || a.actor.localeCompare(b.actor));
}

// ---- analysis ----------------------------------------------------------------------------------

const zeroCounts = () => Object.fromEntries(ACTIONS.map((a) => [a, 0]));

// Per-member rollup + explainable hygiene flags + team totals. `window` echoes the requested range.
// Everyone here did something in range: there is no stored list to seed an inactive person from (E62).
export function analyze(events, window = { since: null, until: null }) {
  const members = new Map();
  const seed = (key, name, login) => {
    if (!members.has(key)) {
      members.set(key, { key, name, login: login || null, counts: zeroCounts(), total: 0, firstActive: null, lastActive: null, epics: new Set(), timeline: [] });
    }
    const m = members.get(key);
    if (login && !m.login) m.login = login;
    return m;
  };
  for (const e of events) {
    // Keyed case-insensitively: GitHub and GitLab logins are, so `OctoCat` on an approval and `octocat`
    // in a noreply address are one person.
    const m = seed(String(e.login || e.actor).toLowerCase(), e.actor, e.login);
    m.counts[e.action] = (m.counts[e.action] || 0) + 1;
    m.total += 1;
    if (e.epic) m.epics.add(e.epic);
    if (!m.firstActive || e.ts < m.firstActive) m.firstActive = e.ts;
    if (!m.lastActive || e.ts > m.lastActive) m.lastActive = e.ts;
    m.timeline.push({ ts: e.ts, action: e.action, epic: e.epic || null, repo: e.repo || null, artifact: e.artifact || null });
  }
  const list = [...members.values()].map((m) => ({
    name: m.name, login: m.login,
    counts: m.counts, total: m.total, firstActive: m.firstActive, lastActive: m.lastActive,
    epics: [...m.epics].sort(), flags: memberFlags(m), timeline: m.timeline,
  }));
  list.sort((a, b) => a.name.localeCompare(b.name));
  const totals = zeroCounts();
  for (const m of list) for (const a of ACTIONS) totals[a] += m.counts[a];
  return { window, generatedFrom: 'derived', members: list, totals };
}

// Factual, per-member flags — each is a plain derivation, never a score. The two that needed a stored
// list went with the roster (E62): `dormant` (listed, no activity) and `reviewer-not-reviewing` (holds a
// reviewer role, never reviews).
function memberFlags(m) {
  const flags = [];
  const reviews = m.counts.commented + m.counts.approved;
  // Only on a row whose person is known by LOGIN. A row built from a bare git name cannot see that
  // person's approvals, which are recorded under their login, so "never reviews" would be a false claim.
  if (m.login && m.total > 0 && m.counts.authored > 0 && reviews === 0) flags.push('no-review-participation'); // authors but never reviews
  return flags;
}

// Team-level hygiene, keyed by epic/story — a ship with no recorded engineer review is a process gap,
// not attributable to one person, so it lives here rather than in a member's flag list.
//
// A `retroactive: true` ship is EXCLUDED: it is a `yad checkpoint --retro-ship` reconciliation of a
// story that shipped before the ledger existed, so it never had a tracked PR to review — counting it
// as a missing review reports a gap the team could not have filled. It also scales with repo count
// (one backfill shard per repo since #166), which would swamp the real gaps with reconciliation noise.
export function shipHygiene(root, { since, until } = {}) {
  const items = [];
  for (const epic of listEpics(root)) {
    for (const s of readShips(epicRoot(root, epic))) {
      if (!inWindow(s.shippedAt, since, until)) continue;
      if (s.retroactive) continue;
      // The same rule as `yad status` (#732): no approver with a name is no review.
      if (shipReview(s)?.review === 'none') {
        items.push({ epic, story: s.story || null, task: s.task || null, repo: s.repo || null, shippedAt: s.shippedAt || null });
      }
    }
  }
  return items.sort((a, b) => String(a.epic).localeCompare(String(b.epic)) || String(a.story).localeCompare(String(b.story)));
}

// How each Build step was closed (#735), counted from the build-state files: `human` (a person's work),
// `agent` (an agent's work, advanced by a person), `auto` (advanced on its own), and `unknown` for a close
// written before `via` existed. This is how the report shows AI help without a line in every commit — the
// `Co-Authored-By` line stays off by default. A per-task step keeps its earlier closes in `runs`, so those
// count too, as `yad standup` reads them. `yad build amend` rewrites `closed.via` in place (the old value
// goes into `closed.amended`), so a corrected close counts as its corrected value. A close is the person's
// its `by` names, keyed case-insensitively like the rest of the report; a close with no `by` counts in the
// total only.
export const BUILD_VIAS = ['human', 'agent', 'auto', 'unknown'];
// The words the page and the Markdown use for each value, and the line that explains them.
const BUILD_VIA_WORDS = { human: 'by a person', agent: 'by an agent, advanced by a person', auto: 'advanced on its own', unknown: 'not recorded' };
const BUILD_VIA_NOTE = 'How each Build step was closed, from the build-state records (with the earlier per-task closes). This is where AI help shows: the Co-Authored-By commit line is off by default.';
const zeroVias = () => ({ ...Object.fromEntries(BUILD_VIAS.map((v) => [v, 0])), total: 0 });

export function buildCloses(root, { since, until } = {}) {
  const totals = zeroVias();
  const people = new Map();
  for (const epic of listEpics(root)) {
    const dir = epicFiles(epicRoot(root, epic)).buildStateDir;
    let files;
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort(); } catch { continue; } // no Build yet
    for (const f of files) {
      const bs = readLedger(path.join(dir, f), null);
      if (!bs || typeof bs !== 'object' || Array.isArray(bs) || !bs.repos || typeof bs.repos !== 'object') continue;
      for (const lane of Object.values(bs.repos)) {
        for (const s of Array.isArray(lane?.steps) ? lane.steps : []) {
          for (const cl of [...(Array.isArray(s?.runs) ? s.runs : []), s?.closed]) {
            if (!cl || typeof cl !== 'object' || typeof cl.date !== 'string' || !inWindow(cl.date, since, until)) continue;
            const via = ['human', 'agent', 'auto'].includes(cl.via) ? cl.via : 'unknown';
            totals[via] += 1;
            totals.total += 1;
            const who = typeof cl.by === 'string' ? cl.by.trim() : '';
            if (!who) continue;
            const key = who.toLowerCase();
            if (!people.has(key)) people.set(key, { name: who, ...zeroVias() });
            const p = people.get(key);
            p[via] += 1;
            p.total += 1;
          }
        }
      }
    }
  }
  const members = [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { totals, members };
}

// Ships approved by their own PR/MR author (#732), beside the ships with no review above: `items` lists
// each, with the approvers and how many of them were someone else; `authorUnknown` counts the reviewed
// ships whose author was never recorded (before #732, or by hand), which cannot be checked. The window
// applies; a retroactive ship is left out, as above.
export function selfApprovals(root, { since, until } = {}) {
  const items = [];
  let authorUnknown = 0;
  for (const epic of listEpics(root)) {
    for (const s of readShips(epicRoot(root, epic))) {
      if (!inWindow(s.shippedAt, since, until)) continue;
      const r = shipReview(s);
      if (r?.review === 'unknown-author') authorUnknown += 1;
      if (r?.review !== 'self') continue;
      items.push({ epic, story: s.story || null, task: s.task || null, repo: s.repo || null, shippedAt: s.shippedAt || null, author: s.author, approvers: r.approvers, others: r.others });
    }
  }
  items.sort((a, b) => String(a.epic).localeCompare(String(b.epic)) || String(a.story).localeCompare(String(b.story)) || String(a.task).localeCompare(String(b.task)));
  return { items, authorUnknown };
}

// ---- rendering ---------------------------------------------------------------------------------

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const rangeLabel = (w) => (!w.since && !w.until ? 'all time' : `${w.since || '…'} → ${w.until || '…'}`);

// The words for a self-approved ship, and for the reviewed ships whose author is not known.
const selfWords = (h) => (h.others ? `also approved by ${h.others} other ${h.others === 1 ? 'person' : 'people'}` : 'no one else approved');
const unknownWords = (n) => `${n} reviewed ship${n === 1 ? '' : 's'} with no recorded author (recorded before authors were, or by hand) could not be checked.`;

// A single self-contained HTML file — inline CSS + inline SVG bars, no build step, no external assets —
// so the caller can drop it anywhere and open it in a browser.
// The page with the Product's brand (E184) added after its own CSS, so the brand's colours and fonts win.
export function renderHtml(model, today = '', { brandCss = '' } = {}) {
  const html = renderHtmlPage(model, today);
  return brandCss ? html.replace('</style>', () => `\n${brandCss}\n</style>`) : html;
}
function renderHtmlPage(model, today = '') {
  const flagChip = (f) => `<span class="flag flag-${esc(f)}">${esc(f)}</span>`;
  const bar = (m) => {
    const max = Math.max(1, ...model.members.map((x) => x.total));
    const w = Math.round((m.total / max) * 100);
    return `<div class="bar"><span style="width:${w}%"></span></div>`;
  };
  const memberCard = (m) => `
    <section class="member${m.total === 0 ? ' idle' : ''}">
      <header>
        <h3>${esc(m.name)} ${m.login && m.login !== m.name ? `<span class="login">@${esc(m.login)}</span>` : ''}</h3>
        <div class="flags">${m.flags.map(flagChip).join(' ')}</div>
      </header>
      ${bar(m)}
      <table class="counts"><tr>${ACTIONS.map((a) => `<th>${a}</th>`).join('')}<th>total</th></tr>
        <tr>${ACTIONS.map((a) => `<td>${m.counts[a]}</td>`).join('')}<td><b>${m.total}</b></td></tr></table>
      <p class="meta">${m.total ? `active ${esc(m.firstActive)} → ${esc(m.lastActive)} · epics: ${m.epics.length ? esc(m.epics.join(', ')) : '—'}` : 'no activity in range'}</p>
      ${m.timeline.length ? `<details><summary>timeline (${m.timeline.length})</summary><ul class="timeline">${m.timeline
        .map((t) => `<li><time>${esc(t.ts)}</time> <b>${esc(t.action)}</b> ${esc(t.epic || t.repo || '')}${t.artifact ? ` · ${esc(t.artifact)}` : ''}</li>`)
        .join('')}</ul></details>` : ''}
    </section>`;
  const hygiene = model.hygiene?.length
    ? `<section class="hygiene"><h2>Workflow hygiene</h2><p>Ships with no recorded engineer review (process gaps, not attributed to one person):</p><ul>${model.hygiene
        .map((h) => `<li><b>${esc(h.epic)}</b> ${esc(h.story || '')}${h.task ? `/${esc(h.task)}` : ''} ${h.repo ? `(${esc(h.repo)})` : ''} — shipped ${esc(h.shippedAt || '?')}</li>`)
        .join('')}</ul></section>`
    : '<section class="hygiene"><h2>Workflow hygiene</h2><p>No ship-without-review gaps in range. ✓</p></section>';
  const sa = model.selfApproved || { items: [], authorUnknown: 0 };
  const selfApproved = `<section class="hygiene"><h2>Self-approved ships</h2>${sa.items.length
    ? `<p>Ships approved by their own author:</p><ul>${sa.items.map((h) => `<li><b>${esc(h.epic)}</b> ${esc(h.story || '')}${h.task ? `/${esc(h.task)}` : ''} ${h.repo ? `(${esc(h.repo)})` : ''} — by ${esc(h.author)}, ${esc(selfWords(h))}, shipped ${esc(h.shippedAt || '?')}</li>`).join('')}</ul>`
    : '<p>No self-approved ships in range. ✓</p>'}${sa.authorUnknown ? `<p>${esc(unknownWords(sa.authorUnknown))}</p>` : ''}</section>`;
  const bsm = model.buildSteps || { totals: zeroVias(), members: [] };
  const viaRow = (label, r) => `<tr><td>${label}</td>${BUILD_VIAS.map((v) => `<td>${r[v]}</td>`).join('')}<td><b>${r.total}</b></td></tr>`;
  const buildSteps = `<section class="hygiene"><h2>Build steps closed</h2><p>${esc(BUILD_VIA_NOTE)}</p>
<table class="counts"><tr><th></th>${BUILD_VIAS.map((v) => `<th>${esc(BUILD_VIA_WORDS[v])}</th>`).join('')}<th>total</th></tr>
${bsm.members.map((p) => viaRow(esc(p.name), p)).join('')}${viaRow('<b>all</b>', bsm.totals)}</table></section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>yadflow — team usage report</title><style>
:root{--bg:#0f1115;--fg:#e6e8ee;--dim:#9aa0ad;--card:#181b22;--line:#262a33;--accent:#5b9dff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:920px;margin:0 auto;padding:32px 20px}
h1{font-size:22px;margin:0 0 4px}.sub{color:var(--dim);margin:0 0 24px}
.totals{display:flex;gap:16px;flex-wrap:wrap;margin:0 0 24px;padding:14px;background:var(--card);border:1px solid var(--line);border-radius:10px}
.totals div{font-size:13px;color:var(--dim)}.totals b{display:block;font-size:20px;color:var(--fg)}
.member{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:0 0 14px}
.member.idle{opacity:.6}.member header{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
h3{margin:0;font-size:15px}.login{color:var(--dim);font-weight:400;font-size:13px}
.bar{height:6px;background:var(--line);border-radius:4px;margin:10px 0;overflow:hidden}.bar span{display:block;height:100%;background:var(--accent)}
table.counts{border-collapse:collapse;font-size:12px;margin:6px 0}table.counts th{color:var(--dim);text-align:left;font-weight:500;padding:2px 14px 2px 0}table.counts td{padding:2px 14px 2px 0}
.meta{color:var(--dim);font-size:12px;margin:6px 0 0}
.flags{display:flex;gap:6px;flex-wrap:wrap}.flag{font-size:11px;border-radius:6px;padding:1px 8px;background:#3a2a12;color:#ffcf7a;border:1px solid #5a3f14}
details{margin-top:10px}summary{cursor:pointer;color:var(--dim);font-size:12px}
ul.timeline{list-style:none;padding:8px 0 0;margin:0;font-size:12px}ul.timeline li{padding:2px 0;border-top:1px solid var(--line)}
time{color:var(--dim);font-variant-numeric:tabular-nums;margin-right:6px}
.hygiene{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:24px 0 0}.hygiene h2{font-size:15px;margin:0 0 8px}.hygiene ul{margin:6px 0 0;padding-left:18px}
footer{color:var(--dim);font-size:12px;margin-top:28px;border-top:1px solid var(--line);padding-top:12px}
</style></head><body><div class="wrap">
<h1>Team usage &amp; behavior report</h1>
<p class="sub">Range: ${esc(rangeLabel(model.window))} · ${model.members.length} member(s)${today ? ` · generated ${esc(today)}` : ''}</p>
<div class="totals">${ACTIONS.map((a) => `<div>${a}<b>${model.totals[a]}</b></div>`).join('')}</div>
${model.members.map(memberCard).join('')}
${buildSteps}
${hygiene}
${selfApproved}
<footer>Derived, read-only view — reconstructed from git history and the SDLC ledgers. Regenerate any time with <code>yad usage</code>. No emails, commit messages, or comment bodies are included. People are listed as the ledgers and git name them: someone whose git name differs from their platform login may appear twice.</footer>
</div></body></html>\n`;
}

// Markdown cell and line text: a `|` or a newline in a name or repo can't corrupt a table or a list.
export const mdCell = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
export const mdText = (s) => String(s ?? '').replace(/\r?\n/g, ' ');

// A compact Markdown variant for quick reads / pasting into a PR. Dynamic values are sanitized so a
// name/repo containing `|` or a newline can't corrupt the table or list structure.
export function renderMarkdown(model, today = '') {
  const L = [`# Team usage & behavior report`, ``, `- Range: **${rangeLabel(model.window)}**${today ? ` · generated ${today}` : ''}`, `- Members: ${model.members.length}`, `- Totals: ${ACTIONS.map((a) => `${a} ${model.totals[a]}`).join(' · ')}`, ``, `| member | ${ACTIONS.join(' | ')} | total | flags |`, `|---|${ACTIONS.map(() => '--:').join('|')}|--:|---|`];
  for (const m of model.members) {
    L.push(`| ${mdCell(`${m.name}${m.login && m.login !== m.name ? ` (@${m.login})` : ''}`)} | ${ACTIONS.map((a) => m.counts[a]).join(' | ')} | ${m.total} | ${mdCell(m.flags.join(', ') || '—')} |`);
  }
  const bsm = model.buildSteps || { totals: zeroVias(), members: [] };
  L.push('', '## Build steps closed', BUILD_VIA_NOTE, '', `| member | ${BUILD_VIAS.map((v) => BUILD_VIA_WORDS[v]).join(' | ')} | total |`, `|---|${BUILD_VIAS.map(() => '--:').join('|')}|--:|`);
  const mdRow = (label, r) => `| ${label} | ${BUILD_VIAS.map((v) => r[v]).join(' | ')} | ${r.total} |`;
  for (const p of bsm.members) L.push(mdRow(mdCell(p.name), p));
  L.push(mdRow('**all**', bsm.totals));
  L.push('', '## Workflow hygiene');
  if (model.hygiene?.length) {
    L.push('Ships with no recorded engineer review:');
    for (const h of model.hygiene) L.push(`- **${mdText(h.epic)}** ${mdText(h.story || '')}${h.task ? `/${mdText(h.task)}` : ''} ${h.repo ? `(${mdText(h.repo)})` : ''} — shipped ${mdText(h.shippedAt || '?')}`);
  } else {
    L.push('No ship-without-review gaps in range. ✓');
  }
  const sa = model.selfApproved || { items: [], authorUnknown: 0 };
  L.push('', '## Self-approved ships');
  if (sa.items.length) {
    L.push('Ships approved by their own author:');
    for (const h of sa.items) L.push(`- **${mdText(h.epic)}** ${mdText(h.story || '')}${h.task ? `/${mdText(h.task)}` : ''} ${h.repo ? `(${mdText(h.repo)})` : ''} — by ${mdText(h.author)}, ${selfWords(h)}, shipped ${mdText(h.shippedAt || '?')}`);
  } else L.push('No self-approved ships in range. ✓');
  if (sa.authorUnknown) L.push('', unknownWords(sa.authorUnknown));
  L.push('', '_Derived, read-only — reconstructed from git + the SDLC ledgers; no emails/comment bodies. People are listed as the ledgers and git name them, so one person may appear twice._', '');
  return L.join('\n');
}

// ---- CLI entry ---------------------------------------------------------------------------------

export function buildModel(root, { since, until, repos = false, member } = {}) {
  const events = deriveEvents(root, { since, until, repos });
  const model = analyze(events, { since: since || null, until: until || null });
  model.hygiene = shipHygiene(root, { since, until });
  model.selfApproved = selfApprovals(root, { since, until });
  model.buildSteps = buildCloses(root, { since, until });
  if (member) {
    model.members = model.members.filter((m) => m.name === member || m.login === member);
    const totals = zeroCounts();                                     // totals track the shown members, not the whole team
    for (const m of model.members) for (const a of ACTIONS) totals[a] += m.counts[a];
    model.totals = totals;
    // The Build-step counts follow the same filter: the rows of the people kept above (a close names the
    // login, which the report keys case-insensitively) or the exact name given, and totals of those rows only.
    const kept = new Set(model.members.flatMap((m) => [m.login, m.name]).filter(Boolean).map((k) => String(k).toLowerCase()));
    const rows = model.buildSteps.members.filter((p) => p.name === member || kept.has(p.name.toLowerCase()));
    const bt = zeroVias();
    for (const p of rows) for (const k of Object.keys(bt)) bt[k] += p[k];
    model.buildSteps = { totals: bt, members: rows };
  }
  return model;
}

// Ensure a report's parent directory exists, then write it (mirrors copyFile/writeJSON in lib.mjs,
// which always mkdir the dirname first) so `--out sub/dir/report.html` never throws a raw ENOENT.
export function writeReport(dest, content) {
  fs.mkdirSync(path.dirname(path.resolve(dest)), { recursive: true });
  fs.writeFileSync(dest, content);
}

export function runUsage(root, { out, since, until, all, member, format, repos = false, json = false, today = '' } = {}) {
  if (all) { since = undefined; until = undefined; }
  // Dates compare lexically as strings, so an unpadded value (2026-6-1) silently mis-windows — warn.
  for (const [flag, val] of [['--since', since], ['--until', until]]) {
    if (val && !DATE_RE.test(val)) { const w = `${flag} ${val} is not YYYY-MM-DD — dates compare lexically, so a non-padded value may filter incorrectly`; collectWarning(w); note(c.yellow(w)); }
  }
  // `--json` is the command's answer in E1's envelope; `--format json` is a REPORT format — the bare model,
  // written to --out or printed — and stays that. With both, the report is written and the answer says where.
  // With --json and no --format, a report written to --out is the JSON model, as it was before E1.
  let fmt = json && format === undefined ? 'json' : (format ?? 'html');
  if (!['html', 'json', 'md'].includes(fmt)) { const w = `unknown --format ${fmt} (html|json|md) — using html`; collectWarning(w); note(c.yellow(w)); fmt = 'html'; }
  const model = buildModel(root, { since, until, repos, member });

  if (json) {
    if (out) { writeReport(out, fmt === 'json' ? `${JSON.stringify(model, null, 2)}\n` : fmt === 'md' ? renderMarkdown(model, today) : renderHtml(model, today, { brandCss: brandForPage(root, 'usage').css })); note(`wrote ${fmt.toUpperCase()} report → ${out}`); }
    emitJSON({ ...model, out: out || null });
    return model;
  }
  if (fmt === 'json') {
    const s = JSON.stringify(model, null, 2);
    if (out) { writeReport(out, s + '\n'); note(`wrote JSON → ${out}`); } else { log(s); } // stdout stays pure JSON
    return model;
  }
  const content = fmt === 'md' ? renderMarkdown(model, today) : renderHtml(model, today, { brandCss: brandForPage(root, 'usage').css });
  // E180: with no --out, the report is saved in the local reports folder beside the Product, named by
  // what it shows — never in the folder yad ran from, where it was easy to commit by mistake.
  const saved = writeOrSave(root, { out, kind: 'usage', scope: member || 'team', state: rangeLabel(model.window), ext: fmt === 'md' ? 'md' : 'html', content, command: 'usage' });
  if (saved.problem) { fail(saved.problem); process.exitCode = 1; return model; }
  for (const w of saved.warnings) warn(w);
  ok(`wrote ${fmt.toUpperCase()} report → ${c.bold(saved.file)} (${model.members.length} member(s), range: ${rangeLabel(model.window)})`);
  return model;
}
