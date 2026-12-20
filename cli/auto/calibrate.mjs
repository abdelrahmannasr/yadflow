// EP-autopilot-S04: calibration v1 from this project's own history (contract: Data model, `autopilot/calibration.json`;
// architecture: `calibrate.mjs`, D2). The method is the research script's (Product research/autopilot/calibrate.mjs).
//
// Sources: the platform's merged PRs of the Product and its connected repos, the ledger's step closings, trust logs
// and build logs, the connected repos' release tags, and, ONLY WHEN `sessions` IS TRUE (the lock is on, D2), the
// token counts in this machine's Claude Code and Codex session logs for the Product's and its repos' folders.
//
// AGGREGATES ONLY. The output holds counts, per mille and nearest-rank p10/p50/p90, keyed by fixed words (the
// lifecycle's step ids, the review artifacts) or the registry's repo names. The platform is asked for numbers,
// dates and branches only (never a title, a body or an author), branches are only matched against fixed patterns,
// and no line of a session log is kept: no name, path, prompt or PR text reaches the file or the answer.
//
// Whole numbers only. A measure with no data is "not available", never a guess.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { readJSON, run } from '../lib.mjs';
import { productConfigPath } from '../manifest.mjs';
import { readRegistry } from '../workspace.mjs';
import { epicIds, epicRoot, STEPS } from '../epic-state.mjs';
import { readTrustRuns, readShips } from '../ledger.mjs';
import { prTarget } from '../pr-list.mjs';
import { api, PAGE, TIMEOUT } from '../protection.mjs';
import { NA } from './limits.mjs';
import { writeAutopilotFile } from './record.mjs';

export const CALIBRATION_VERSION = 1;
export const CALIBRATION_FILE = 'autopilot/calibration.json';
export const SOURCE_NAMES = Object.freeze(['platform-prs', 'ledger-closings', 'trust-logs', 'release-tags', 'claude-code-sessions', 'codex-sessions']);

const STEP_IDS = new Set(STEPS.map((s) => s.id));
const BUILD_STEPS = Object.freeze(['spec', 'tasks', 'implement', 'checks', 'engineer-review']);
const ARTIFACTS = new Set(['analysis', 'architecture', 'change', 'discovery', 'epic', 'foundation', 'stories', 'test-cases', 'ui-design']);
const TASK = /^(feat|fix|chore|docs|refactor|test)\/EP-[a-z0-9-]+-S\d+(-T\d+)?/;
const REVIEW = /^review\/EP-[a-z0-9-]+\/([a-z-]+)$/;
const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MERGED_LIMIT = 1000;
const DAY = 86400000;

// ---- integers ------------------------------------------------------------------------------------------------
const min = (ms) => Math.floor(ms / 60000);
const iso = (s) => (typeof s === 'string' ? Date.parse(s) : NaN);
const int = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
// Nearest-rank percentile of a sorted list.
const rank = (v, p) => v[Math.max(1, Math.ceil((p * v.length) / 100)) - 1];
export function quant(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? { n: v.length, p10: rank(v, 10), p50: rank(v, 50), p90: rank(v, 90) } : NA;
}
const permille = (num, den) => (den ? Math.floor((1000 * num) / den) : NA);
export const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);

// ---- the places of this project ------------------------------------------------------------------------------
const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const variants = (p) => [...new Set([path.resolve(p), real(p)])];
// Claude Code's folder name for a working folder: every character but a letter or digit becomes `-`.
export const folderKey = (p) => p.replace(/[^A-Za-z0-9]/g, '-');

// THIS PROJECT'S PLACES: the Product, its repos, every worktree git has registered for them, and the worktrees kept
// beside a repo in `<repo>-wt/`. Each as given and as its real path (a temp folder on macOS is under a link).
export function projectPlaces(bases, runner = run) {
  const out = new Set(bases.flatMap(variants));
  for (const b of bases) {
    const r = runner('git', ['-C', b, 'worktree', 'list', '--porcelain'], {});
    if (!r.ok) continue;
    for (const line of String(r.stdout || '').split('\n')) if (line.startsWith('worktree ')) for (const v of variants(line.slice(9).trim())) out.add(v);
  }
  return [...out].sort();
}
// A Claude Code folder name is this project's when it is a place's key exactly, or a `<place>-wt…` worktree's. Never
// a mere prefix: `product` does not take `product-landing`.
export const folderOurs = (places, name) => places.some((p) => { const r = folderKey(p); return name === r || name === `${r}-wt` || name.startsWith(`${r}-wt-`); });
// A working folder (a log's `cwd`) is this project's when it is a place or inside one, or inside `<place>-wt/`.
// Paths are compared as paths, so `my.app` and `my-app`, whose folder names Claude Code makes the same, stay apart.
export const pathOurs = (places, p) => typeof p === 'string' && !!p && variants(p).some((c) => places.some((b) => c === b || c.startsWith(b + path.sep) || c.startsWith(`${b}-wt${path.sep}`)));

function projectRepos(root) {
  const cfg = readJSON(productConfigPath(root), {}) || {};
  const { registry } = readRegistry(root);
  const repos = (registry.repos || []).filter((r) => r && typeof r.name === 'string' && REPO_NAME.test(r.name)).map((r) => ({
    name: r.name, platform: typeof r.platform === 'string' ? r.platform : null, gitUrl: typeof r.git_url === 'string' ? r.git_url : '',
    dir: typeof r.path === 'string' && r.path ? path.resolve(root, r.path) : null, branch: typeof r.default_branch === 'string' ? r.default_branch : 'main',
  }));
  const product = { name: null, platform: typeof cfg.platform === 'string' ? cfg.platform : null, gitUrl: typeof cfg.git_url === 'string' ? cfg.git_url : '', dir: root };
  return { product, repos };
}

// ---- 1. the platform's merged PRs ------------------------------------------------------------------------------
// One PR as numbers, dates and its branches; `commitDates` null when the platform gave none.
const prRow = (x) => ({ createdAt: x.createdAt, mergedAt: x.mergedAt, branch: x.branch, base: x.base, size: x.size, files: x.files, commitDates: x.commitDates });

// The merged PRs, newest first, 50 a page and the first 100 commits of each: at most 5,000 commit nodes a page, far
// under GitHub's 500,000. Never an author, a title, a body or a message (`gh pr list --json commits` also asked for
// each commit's authors, 1,000,000 nodes a page, and GitHub refused it).
const GH_PAGE = 50;
const GH_MERGED = `query($owner:String!,$name:String!,$cursor:String){repository(owner:$owner,name:$name){
pullRequests(states:MERGED,first:${GH_PAGE},after:$cursor,orderBy:{field:CREATED_AT,direction:DESC}){
nodes{number createdAt mergedAt headRefName baseRefName additions deletions changedFiles commits(first:100){nodes{commit{committedDate}}}}
pageInfo{hasNextPage endCursor}}}}`;

// One call: `{ ok: true, page }` or `{ ok: false, kind }`. An `errors` list is a refusal even beside `data` and
// even when gh exits 0; GitHub's message is never kept.
function ghPage(t, owner, name, cursor, runner) {
  const r = runner('gh', ['api', '--hostname', t.host, 'graphql', '-f', `query=${GH_MERGED}`, '-f', `owner=${owner}`, '-f', `name=${name}`,
    ...(cursor ? ['-f', `cursor=${cursor}`] : [])], { timeout: TIMEOUT * 6 });
  let body = null;
  try { body = JSON.parse(r.stdout); } catch { /* no answer yad can read */ }
  if (Array.isArray(body?.errors) && body.errors.length) return { ok: false, kind: 'refused' };
  if (!r.ok) return { ok: false, kind: /\bGraphQL:/.test(String(r.stderr || '')) ? 'refused' : 'other' };
  const page = body?.data?.repository?.pullRequests;
  if (!page || !Array.isArray(page.nodes) || typeof page.pageInfo?.hasNextPage !== 'boolean') return { ok: false, kind: 'unreadable' };
  return { ok: true, page };
}

function readGitHub(t, runner) {
  const parts = t.repo.split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, kind: 'no-url' };
  const rows = [];
  let cursor = null;
  for (let call = 0; call < MERGED_LIMIT / GH_PAGE && rows.length < MERGED_LIMIT; call++) {
    const r = ghPage(t, parts[0], parts[1], cursor, runner);
    if (!r.ok) return r;
    rows.push(...r.page.nodes);
    if (!r.page.pageInfo.hasNextPage) break;
    cursor = r.page.pageInfo.endCursor;
    if (typeof cursor !== 'string' || !cursor) return { ok: false, kind: 'unreadable' };
  }
  return {
    ok: true,
    prs: rows.slice(0, MERGED_LIMIT).filter((x) => x && typeof x === 'object').map((x) => prRow({
      createdAt: iso(x.createdAt), mergedAt: iso(x.mergedAt), branch: typeof x.headRefName === 'string' ? x.headRefName : '',
      base: typeof x.baseRefName === 'string' ? x.baseRefName : '', size: int(x.additions) + int(x.deletions), files: int(x.changedFiles),
      commitDates: Array.isArray(x.commits?.nodes) ? x.commits.nodes.map((c) => iso(c?.commit?.committedDate)).filter(Number.isFinite) : null,
    })).filter((x) => Number.isFinite(x.createdAt) && Number.isFinite(x.mergedAt)),
  };
}

function readGitLab(t, runner) {
  const at = `projects/${encodeURIComponent(t.repo)}/merge_requests`;
  const prs = [];
  for (let page = 1; page <= MERGED_LIMIT / PAGE; page++) {
    const r = api(runner, 'glab', t.host, `${at}?state=merged&per_page=${PAGE}&page=${page}`);
    if (!r.ok) return { ok: false, kind: r.unreadable ? 'unreadable' : 'other' };
    if (!Array.isArray(r.body)) return { ok: false, kind: 'unreadable' };
    for (const x of r.body) {
      if (!x || typeof x !== 'object') continue;
      const row = prRow({ createdAt: iso(x.created_at), mergedAt: iso(x.merged_at), branch: typeof x.source_branch === 'string' ? x.source_branch : '',
        base: typeof x.target_branch === 'string' ? x.target_branch : '', size: null, files: null, commitDates: null });
      if (Number.isFinite(row.createdAt) && Number.isFinite(row.mergedAt)) prs.push(row);
    }
    if (r.body.length < PAGE) break;
  }
  return { ok: true, prs };
}

// `{ ok, prs }` or `{ ok: false, kind }` (a fixed word: why it was not read).
export function readMergedPrs(repo, { runner = run, env = process.env, authCache = new Map() } = {}) {
  const t = prTarget({ platform: repo.platform, gitUrl: repo.gitUrl }, { runner, env, authCache });
  if (!t.ok) return { ok: false, kind: t.kind };
  return t.platform === 'github' ? readGitHub(t, runner) : readGitLab(t, runner);
}

function taskStats(prs) {
  const work = []; const wait = []; const size = []; const files = [];
  let rework = 0; let known = 0;
  const list = prs.filter((x) => TASK.test(x.branch));
  for (const x of list) {
    wait.push(min(x.mergedAt - x.createdAt));
    if (x.commitDates?.length) {
      const w = min(x.createdAt - Math.min(...x.commitDates));
      if (w >= 0) work.push(w);
      known++;
      if (x.commitDates.some((c) => c > x.createdAt)) rework++;
    }
    if (x.size !== null) size.push(x.size);
    if (x.files !== null) files.push(x.files);
  }
  return {
    prs: list.length, work_before_pr_min: quant(work), pr_open_to_merge_min: quant(wait),
    rework_after_pr_permille: permille(rework, known), rework_sample: known, lines_changed: quant(size), files_changed: quant(files),
  };
}

function gateStats(prs) {
  const by = {};
  for (const x of prs) {
    const m = REVIEW.exec(x.branch);
    if (!m || !ARTIFACTS.has(m[1])) continue;
    const g = (by[m[1]] ||= { wait: [], rework: 0, known: 0 });
    g.wait.push(min(x.mergedAt - x.createdAt));
    if (x.commitDates?.length) { g.known++; if (x.commitDates.some((c) => c > x.createdAt)) g.rework++; }
  }
  const out = {};
  for (const [art, g] of Object.entries(by)) {
    const q = quant(g.wait);
    out[art] = q === NA ? NA : { ...q, rework_after_pr_permille: permille(g.rework, g.known), rework_sample: g.known };
  }
  return out;
}

// ---- 2. release tags -----------------------------------------------------------------------------------------
function tagTimes(dir, runner) {
  if (!dir || !fs.existsSync(path.join(dir, '.git'))) return null;
  const r = runner('git', ['-C', dir, 'for-each-ref', '--format=%(creatordate:iso-strict)', 'refs/tags/v*'], {});
  if (!r.ok) return null;
  return (r.stdout || '').split('\n').map((s) => iso(s.trim())).filter(Number.isFinite).sort((a, b) => a - b);
}

function deployStats(repos, prsByRepo, runner) {
  const waits = []; const gaps = [];
  let releases = 0; let read = 0;
  for (const repo of repos) {
    const tags = tagTimes(repo.dir, runner);
    if (!tags) continue;
    read++;
    releases += tags.length;
    for (let i = 1; i < tags.length; i++) gaps.push(min(tags[i] - tags[i - 1]));
    for (const x of prsByRepo.get(repo.name) || []) {
      if (x.base !== repo.branch) continue;
      const next = tags.find((g) => g >= x.mergedAt);
      if (next !== undefined) waits.push(min(next - x.mergedAt));
    }
  }
  return { read: read > 0, n: releases, measure: { merge_to_release_min: quant(waits), release_interval_min: quant(gaps), releases } };
}

// ---- 3. the ledger -----------------------------------------------------------------------------------------
const dayOf = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(`${s.slice(0, 10)}T00:00:00Z`) : NaN);

function ledgerStats(root, warn) {
  const closings = {}; const verdicts = {}; const storiesPerEpic = []; const tasksPerStory = [];
  let nClosings = 0; let nRuns = 0; let epics = 0; let trustRead = 0;
  for (const id of epicIds(root)) {
    const dir = epicRoot(root, id);
    const state = readJSON(path.join(dir, '.sdlc', 'state.json'), null);
    if (!state || typeof state !== 'object' || !Array.isArray(state.steps)) continue;
    epics++;
    let prev = dayOf(state.createdAt);
    for (const s of state.steps) {
      const at = dayOf(s?.closed?.date);
      if (!Number.isFinite(at)) continue;
      nClosings++;
      if (STEP_IDS.has(s.id) && Number.isFinite(prev) && at >= prev) (closings[s.id] ||= []).push(Math.floor((at - prev) / DAY));
      prev = at;
    }
    let runs = []; let ships = [];
    try { runs = readTrustRuns(dir); trustRead++; } catch { warn('trust-logs', 'an epic\'s trust log could not be read'); }
    try { ships = readShips(dir); } catch { warn('ledger-closings', 'an epic\'s build log could not be read'); }
    for (const r of runs) {
      if (!r || !BUILD_STEPS.includes(r.step)) continue;
      nRuns++;
      const v = (verdicts[r.step] ||= { runs: 0, unchanged: 0, edited: 0, rejected: 0 });
      v.runs++;
      if (r.verdict === 'approved-unchanged') v.unchanged++;
      else if (r.verdict === 'approved-with-edits') v.edited++;
      else if (r.verdict === 'rejected') v.rejected++;
    }
    if (state.type === 'chore') {
      const sd = path.join(dir, 'stories');
      let n = 0;
      try { n = fs.readdirSync(sd).filter((f) => f.endsWith('.md')).length; } catch { /* no stories yet */ }
      storiesPerEpic.push(n);
      const per = new Map();
      for (const s of ships) if (s && typeof s.story === 'string') (per.get(s.story) ?? per.set(s.story, new Set()).get(s.story)).add(s.task);
      for (const set of per.values()) tasksPerStory.push(set.size);
    }
  }
  for (const v of Object.values(verdicts)) v.rework_permille = permille(v.edited + v.rejected, v.runs);
  const closingsOut = {};
  for (const [k, v] of Object.entries(closings)) closingsOut[k] = quant(v);
  return {
    closings: { read: epics > 0, n: nClosings }, trust: { read: trustRead > 0, n: nRuns },
    ledger_closings: closingsOut, build_trust_verdicts: verdicts,
    reference_class_reported_chore: { epics: storiesPerEpic.length, stories_per_epic: quant(storiesPerEpic), tasks_per_story: quant(tasksPerStory) },
  };
}

// ---- 4. session logs (only with the lock on) ---------------------------------------------------------------------
// `io` is injectable (a read spy proves the logs are not opened with the lock off, TC-25).
export const FS_IO = Object.freeze({
  readDir: (p) => fs.readdirSync(p, { withFileTypes: true }),
  readFile: (p) => fs.readFileSync(p),
});

// Every file under `dir` (to `depth` folders down) whose name passes `want`, sorted.
function files(io, dir, want, depth = 4) {
  let entries;
  try { entries = io.readDir(dir); } catch { return []; }
  const out = [];
  for (const e of [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory?.() && depth > 0) out.push(...files(io, p, want, depth - 1));
    else if (e.isFile?.() && want(e.name)) out.push(p);
  }
  return out;
}
const lines = (buf) => String(buf ?? '').split('\n');
const parse = (line) => { try { const x = JSON.parse(line); return x && typeof x === 'object' ? x : null; } catch { return null; } };

// Claude Code: `{ files, months: {YYYY-MM: totals}, sessions: [totals] }` for this project's folders.
// `places` null: every project's (the plan limit is the account's). Otherwise the folder must be one of this
// project's, and a line that names its `cwd` must be in one of its places (a folder name can stand for two paths).
function claudeLogs(io, home, places, sinceMs = null, perModel = false) {
  const base = path.join(home, '.claude', 'projects');
  let dirs;
  try { dirs = io.readDir(base).filter((e) => e.isDirectory?.()).map((e) => e.name).sort(); } catch { return { files: 0, months: {}, sessions: [], models: {} }; }
  const seen = new Set(); const months = {}; const sessions = new Map(); const models = {};
  let n = 0;
  for (const d of dirs) {
    if (places && !folderOurs(places, d)) continue;
    for (const f of files(io, path.join(base, d), (name) => name.endsWith('.jsonl'))) {
      let text;
      try { text = io.readFile(f); } catch { continue; }
      n++;
      for (const line of lines(text)) {
        if (!line.includes('"assistant"')) continue;
        const x = parse(line);
        if (x?.type !== 'assistant' || !x.message || typeof x.message !== 'object') continue;
        if (places && typeof x.cwd === 'string' && !pathOurs(places, x.cwd)) continue;
        const id = x.message.id;
        if (typeof id !== 'string' || seen.has(id)) continue;
        seen.add(id);
        const t = iso(x.timestamp);
        if (sinceMs !== null && !(t >= sinceMs)) continue;
        const u = x.message.usage && typeof x.message.usage === 'object' ? x.message.usage : {};
        const add = (o) => {
          o.input += int(u.input_tokens); o.cacheWrite += int(u.cache_creation_input_tokens);
          o.cacheRead += int(u.cache_read_input_tokens); o.output += int(u.output_tokens);
        };
        const zero = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0 });
        if (perModel) {
          const m = typeof x.message.model === 'string' && MODEL.test(x.message.model) ? x.message.model : 'other';
          add(models[m] ||= zero());
          continue;
        }
        if (Number.isFinite(t)) add(months[new Date(t).toISOString().slice(0, 7)] ||= { ...zero(), sessions: new Set() });
        if (Number.isFinite(t)) months[new Date(t).toISOString().slice(0, 7)].sessions.add(f);
        add(sessions.get(f) ?? sessions.set(f, zero()).get(f));
      }
    }
  }
  return { files: n, months, sessions: [...sessions.values()], models };
}

// Codex: the last `total_token_usage` of each session whose `session_meta` cwd is this project's.
function codexLogs(io, home, places, warn) {
  const want = (name) => name.endsWith('.jsonl') || name.endsWith('.jsonl.zst');
  const all = [...files(io, path.join(home, '.codex', 'sessions'), want), ...files(io, path.join(home, '.codex', 'archived_sessions'), want, 0)];
  const totals = { input: [], cachedInput: [], output: [], reasoning: [] };
  let skipped = 0; let opened = 0;
  for (const f of all) {
    let buf;
    try { buf = io.readFile(f); } catch { continue; }
    if (f.endsWith('.zst')) {
      if (typeof zlib.zstdDecompressSync !== 'function') { skipped++; continue; }
      try { buf = zlib.zstdDecompressSync(buf); } catch { skipped++; continue; }
    }
    opened++;
    let cwd = ''; let last = null;
    for (const line of lines(buf)) {
      if (!line) continue;
      const x = parse(line);
      if (!x) continue;
      if (x.type === 'session_meta' && typeof x.payload?.cwd === 'string') cwd = x.payload.cwd;
      const info = x.payload?.type === 'token_count' ? x.payload.info : null;
      if (info?.total_token_usage && typeof info.total_token_usage === 'object') last = info.total_token_usage;
    }
    if (!last || !pathOurs(places, cwd)) continue;
    totals.input.push(int(last.input_tokens)); totals.cachedInput.push(int(last.cached_input_tokens));
    totals.output.push(int(last.output_tokens)); totals.reasoning.push(int(last.reasoning_output_tokens));
  }
  if (skipped) warn('codex-sessions', `${skipped} compressed Codex archive(s) could not be read without a dependency, so they were skipped`);
  return { opened, totals };
}

// This machine's Claude Code tokens since a time, per model, across all its projects (the plan limit is the
// account's, not one project's): for S_7 and S_5h (limits.mjs), which the caller prices.
export function claudeTokensSince(home = os.homedir(), sinceMs, { io = FS_IO } = {}) {
  if (!Number.isFinite(sinceMs)) return {};
  return sortKeys(claudeLogs(io, home, null, sinceMs, true).models);
}

// ---- the whole calibration ---------------------------------------------------------------------------------------
// `{ calibration, sources, sessionLogs, warnings }`. `sessions`: read the session logs (true only with the lock on).
export function calibrate(root, { sessions = false, home = os.homedir(), env = process.env, runner = run, now = Date.now(), io = FS_IO } = {}) {
  const warnings = [];
  const warn = (source, why) => { const w = `${source}: ${why}`; if (!warnings.includes(w)) warnings.push(w); };
  const { product, repos } = projectRepos(root);
  const authCache = new Map();

  // The platform.
  const prsByRepo = new Map();
  let platformRead = 0; let platformN = 0;
  const readOne = (repo, label) => {
    const r = readMergedPrs(repo, { runner, env, authCache });
    if (!r.ok) { warn('platform-prs', `${label} not read (${r.kind})`); return null; }
    platformRead++; platformN += r.prs.length;
    return r.prs;
  };
  const productPrs = readOne(product, 'the Product\'s PRs');
  for (const repo of repos) { const p = readOne(repo, `the PRs of ${repo.name}`); if (p) prsByRepo.set(repo.name, p); }
  const buildTaskPrs = {};
  for (const [name, prs] of prsByRepo) buildTaskPrs[name] = taskStats(prs);

  const deploy = deployStats(repos, prsByRepo, runner);
  const ledger = ledgerStats(root, warn);

  // Session logs: never opened unless asked.
  let claude = null; let codex = null;
  if (sessions) {
    const places = projectPlaces([root, ...repos.map((r) => r.dir).filter(Boolean)], runner);
    claude = claudeLogs(io, home, places);
    codex = codexLogs(io, home, places, warn);
  }
  const merged = [...(productPrs || []), ...[...prsByRepo.values()].flat()].filter((x) => !x.branch.startsWith('dependabot/'));
  const monthly = claude ? Object.keys(claude.months).sort().map((month) => {
    const m = claude.months[month];
    const n = merged.filter((x) => new Date(x.mergedAt).toISOString().slice(0, 7) === month).length;
    const per = (v) => (n ? Math.floor(v / n) : NA);
    return { month, merged_prs_excluding_dependabot: n, sessions: m.sessions.size,
      per_merged_pr: { input: per(m.input), cacheWrite: per(m.cacheWrite), cacheRead: per(m.cacheRead), output: per(m.output) } };
  }) : [];
  const col = (k) => quant((claude?.sessions || []).map((s) => s[k]));
  const tokens = {
    monthly: monthly.length ? monthly : NA,
    claude_sessions: claude?.sessions.length
      ? { sessions: claude.sessions.length, input: col('input'), cacheWrite: col('cacheWrite'), cacheRead: col('cacheRead'), output: col('output') } : NA,
    codex_sessions: codex?.totals.input.length
      ? { sessions: codex.totals.input.length, input: quant(codex.totals.input), cachedInput: quant(codex.totals.cachedInput),
        output: quant(codex.totals.output), reasoning: quant(codex.totals.reasoning) } : NA,
  };

  const sources = [
    { name: 'platform-prs', read: platformRead > 0, n: platformN },
    { name: 'ledger-closings', read: ledger.closings.read, n: ledger.closings.n },
    { name: 'trust-logs', read: ledger.trust.read, n: ledger.trust.n },
    { name: 'release-tags', read: deploy.read, n: deploy.n },
    { name: 'claude-code-sessions', read: !!claude && claude.files > 0, n: claude?.sessions.length ?? 0 },
    { name: 'codex-sessions', read: !!codex && codex.opened > 0, n: codex?.totals.input.length ?? 0 },
  ];
  const sessionLogs = sessions && ((claude?.files ?? 0) + (codex?.opened ?? 0)) > 0 ? 'read' : 'none-found';
  const calibration = sortKeys({
    calibrationVersion: CALIBRATION_VERSION,
    createdAt: new Date(now).toISOString(),
    sources,
    sessionLogs,
    build_task_prs: Object.keys(buildTaskPrs).length ? buildTaskPrs : NA,
    shape_review_gates: productPrs ? gateStats(productPrs) : NA,
    deploy: deploy.read ? deploy.measure : NA,
    ledger_closings: ledger.ledger_closings,
    build_trust_verdicts: ledger.build_trust_verdicts,
    reference_class_reported_chore: ledger.reference_class_reported_chore,
    tokens,
  });
  return { calibration, sources, sessionLogs, warnings };
}

// Write the calibration into the Product (sorted keys, atomic), through the decision record's one writer
// (record.mjs, EP-autopilot-S05): the path written, relative to the Product.
export function writeCalibration(root, calibration) {
  return writeAutopilotFile(root, CALIBRATION_FILE, `${JSON.stringify(sortKeys(calibration), null, 2)}\n`);
}
