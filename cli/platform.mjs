// Platform adapter — the ONLY place that shells out to gh/glab. Read recipes mirror
// skills/yad-product-bridge/references/bridge.md. Everything runs as the local user (gh/glab own auth);
// no tokens are stored. Pure mapping fns (resolveLogin/mapApprovers) are exported for unit tests;
// readPr is injectable so the gate can be tested with a fake.
import { URLSearchParams } from 'node:url';
import { run, has } from './lib.mjs';
import { parseEngagement } from './companion.mjs';

// github | gitlab | null, from a repo/remote.
export function detectPlatform(remoteUrl = '') {
  if (/gitlab/i.test(remoteUrl)) return 'gitlab';
  if (/github/i.test(remoteUrl)) return 'github';
  return null;
}

export function cliFor(platform) {
  if (platform === 'gitlab') return 'glab';
  if (platform === 'github') return 'gh';
  return null;
}

// Bare host from a git remote URL, for hostname-scoped CLI auth checks. Handles both the
// `https://[user@]host[:port]/...` and the scp-like `git@host:group/repo.git` forms. Returns
// null when nothing parses (caller falls back to an unscoped check).
// A host yad may use in a CLI call or print — inside `gh auth login --hostname <host>`, say — or null. The
// host comes from shared files (hub.json, repos.json) or a clone's remote, and `hostFromGitUrl` passes
// `$(curl …|sh)` or an escape through, so a host must be a plain host name or a bracketed IPv6 address.
// ONE test for every caller (E81 reviews 13–14: the second copy was missed once).
export const plainHost = (h) => (typeof h === 'string' && /^(?:\w[\w-]*(?:\.[\w-]+)*|\[[0-9a-f:.]+\])$/i.test(h) ? h : null);

export function hostFromGitUrl(url = '') {
  if (typeof url !== 'string' || !url.trim()) return null;
  const u = url.trim();
  // scp-like syntax: [user@]host:path — only when there's no scheme and the colon precedes a path.
  const scp = u.match(/^(?:[^@/]+@)?([^/:]+):(?!\/)/);
  if (scp && !/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) return scp[1].toLowerCase() || null;
  try {
    // URL needs a scheme to parse a host; ssh:// and https:// both work here.
    return new URL(u).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

// Is the platform CLI present? (auth is the user's own; we don't probe it here.)
export function platformReady(platform) {
  const cli = cliFor(platform);
  return !!cli && has(cli);
}

// ---- who is running this command ------------------------------------------------------------
// The platform login of whoever runs this command, asked of the platform's own CLI (`gh api user`,
// `glab api user`) rather than looked up in a stored list (E62). A list is a claim that goes stale; the
// CLI's answer is who is actually logged in. It is what a record's `by` names and what a commit subject
// shows as `@login`.
//
// Best effort, and never a gate: null when there is no platform, the CLI is missing or logged out, the
// network is down, the answer does not look like a login, or `YAD_PLATFORM_LOGIN=0` turns the lookup
// off (offline work, and the test suite, which must never ask the developer's real account). Callers
// then fall back to git `user.name` — see `actorName`. On CI the job token usually cannot read `/user`,
// so the fallback is the bot's git name, exactly what it was before.
//
// Asked once per platform and directory per process: a command that writes several records pays for
// one call. The timeout keeps a hung network from holding a command that only wanted a name.
//
// ON GITHUB THE HOST IS PASSED. `gh api` asks github.com unless told otherwise, so someone logged in to
// both github.com and a GitHub Enterprise server would be recorded under the wrong account. `host` is the
// caller's (the Product's `git_url`), else the directory's origin remote. `glab api` already resolves the
// host from the repo.
export const LOGIN_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]*(\[bot\])?$/; // GitLab allows a leading underscore
const loginCache = new Map();
export function platformLogin(cwd, platform, { runner = run, env = process.env, host } = {}) {
  if (env.YAD_PLATFORM_LOGIN === '0') return null;
  const cli = cliFor(platform);
  if (!cli) return null;
  const ghHost = platform === 'github'
    ? (host || hostFromGitUrl(runner('git', ['remote', 'get-url', 'origin'], { cwd }).stdout) || null)
    : null;
  const key = `${platform}\0${cwd}\0${ghHost || host || ''}`;
  if (runner === run && loginCache.has(key)) return loginCache.get(key);
  let login = null;
  if (platform === 'github') {
    const r = runner('gh', ['api', ...(ghHost ? ['--hostname', ghHost] : []), 'user', '--jq', '.login'], { cwd, timeout: 10000 });
    if (r.ok) login = r.stdout.trim();
  } else {
    const r = runner('glab', ['api', ...(host ? ['--hostname', host] : []), 'user'], { cwd, timeout: 10000 });
    if (r.ok) { try { login = String(JSON.parse(r.stdout).username || ''); } catch { /* not JSON — no login */ } }
  }
  if (!login || !LOGIN_RE.test(login)) login = null;
  if (runner === run) loginCache.set(key, login);
  return login;
}

// Who wrote a record: the platform login, else git `user.name`, else null. Attribution is a nicety on
// the audit trail and never blocks the command that writes it.
export function actorName(cwd, platform, opts = {}) {
  return platformLogin(cwd, platform, opts)
    || ((opts.runner || run)('git', ['config', 'user.name'], { cwd }).stdout || '').trim()
    || null;
}

// The roster names `legacyLogins` (cli/gate.mjs) leaves out because two logins share them, each with the
// logins that share it. An older record under such a
// name could be either person, so it is never matched by name — only as `upsertBridge` matches a record
// no name can place (an exact submission time, or an open step's one-to-one).
export function ambiguousLegacyNames(productConfig) {
  const logins = new Map();
  for (const e of Array.isArray(productConfig?.roster) ? productConfig.roster : []) {
    if (!e || typeof e.name !== 'string' || !e.name || typeof e.login !== 'string' || !e.login) continue;
    if (!logins.has(e.name)) logins.set(e.name, new Set());
    logins.get(e.name).add(e.login);
  }
  return new Map([...logins].filter(([, set]) => set.size > 1));
}

// Normalized PR reviews -> approval records (only APPROVED states count). `submittedAt` rides along
// so the gate can tell a fresh re-approval from a stale one (revoke-on-change).
// The platform's own evidence rides along too, for the record only (E64): the review's `commit`, `url` and
// node id (`reviewId`) on GitHub. Each is left off when the read did not give it — never written `null`,
// because a `null` commit means a degraded read below. The gate decides on the login and the fingerprint.
// The record names the PLATFORM LOGIN that approved (E62). There is no stored list to look it up in and
// no role to give it: the platform's record of who approved is the evidence, and the gate counts
// people, not roles. A review with no login cannot be told apart from another one, so it is not counted.
export function mapApprovers(reviews = [], { headOid } = {}) {
  const out = [];
  for (const r of reviews) {
    if (r.state !== 'APPROVED') continue;
    // Revoke-on-change, enforced in code where the platform binds an approval to a commit. The reader
    // sets `commit` to the review's SHA (GitHub), to `null` when that read DEGRADED, or leaves it
    // ABSENT when the platform exposes no per-approval SHA (GitLab):
    //   - `null` (degraded read)  → FAIL CLOSED → drop, independently of headOid: we cannot prove the
    //                               approval is for the merged content, so a transient failure holds
    //                               the gate rather than advancing on unverifiable approvals;
    //   - a known SHA ≠ head      → the approval is stale (artifact moved) → drop;
    //   - absent (GitLab)         → keep: revoke-on-change is the platform's "remove approvals on new
    //                               commits" setting.
    if (r.commit === null) continue;
    if (headOid && r.commit !== undefined && r.commit !== headOid) continue;
    // engagement rides in the APPROVE review body (`<!-- yad:engagement verified -->`); a bare UI
    // click has no marker → 'none'. Gameable by design (it makes review quality visible, not provable).
    const engagement = parseEngagement(r.body);
    if (!r.login) continue;
    out.push({
      name: r.login, submittedAt: r.submittedAt || null, engagement,
      ...(typeof r.commit === 'string' && r.commit ? { commit: r.commit } : {}),
      ...(typeof r.url === 'string' && r.url ? { url: r.url } : {}),
      ...(typeof r.id === 'string' && r.id ? { reviewId: r.id } : {}),
    });
  }
  return out;
}

// ---- read PR state (github) ---------------------------------------------------------------------
function readPrGitHub(n, { cwd, runner = run } = {}) {
  const view = runner('gh', ['pr', 'view', String(n), '--json', 'state,mergedAt,mergedBy,mergeCommit,headRefOid,url'], { cwd });
  if (!view.ok) return { ok: false, reason: view.stderr || 'gh pr view failed' };
  const meta = JSON.parse(view.stdout);
  let reviews = [];
  let reviewsOk = false;
  // Review-thread resolution via GraphQL (REST does not expose isResolved). Paginate so a PR with
  // >100 threads is not mistakenly read as "all resolved".
  let threads = [];
  const nwo = runner('gh', ['repo', 'view', '--json', 'owner,name'], { cwd });
  if (nwo.ok) {
    const { owner, name } = JSON.parse(nwo.stdout);
    // latestReviews collapses a reviewer's superseded reviews to their current one; commit.oid binds
    // each approval to the revision it was made on, so an approval on an older commit than the merged
    // head is dropped as stale (revoke-on-change in code — see mapApprovers). `gh pr view --json
    // latestReviews` does not expose the commit, so read it via GraphQL. Paginate so a PR with >100
    // reviewers never silently omits one; any page failure aborts to the commitless fallback below,
    // which fails closed rather than advancing on a partial read.
    const rq = `query($o:String!,$r:String!,$n:Int!,$c:String){repository(owner:$o,name:$r){pullRequest(number:$n){latestReviews(first:100,after:$c){pageInfo{hasNextPage endCursor} nodes{id url author{login} state submittedAt body commit{oid}}}}}}`;
    let rcursor = null;
    reviewsOk = true;
    for (let guard = 0; guard < 50; guard++) {
      const args = ['api', 'graphql', '-f', `query=${rq}`, '-F', `o=${owner.login}`, '-F', `r=${name}`, '-F', `n=${n}`];
      if (rcursor) args.push('-F', `c=${rcursor}`);
      const rg = runner('gh', args, { cwd });
      if (!rg.ok) { reviewsOk = false; reviews = []; break; }
      const conn = JSON.parse(rg.stdout)?.data?.repository?.pullRequest?.latestReviews;
      for (const x of conn?.nodes || []) {
        reviews.push({ login: x.author?.login, state: x.state, submittedAt: x.submittedAt, body: x.body, commit: x.commit?.oid || null, id: x.id, url: x.url });
      }
      if (!conn?.pageInfo?.hasNextPage) break;
      rcursor = conn.pageInfo.endCursor;
    }
    const q = `query($o:String!,$r:String!,$n:Int!,$c:String){repository(owner:$o,name:$r){pullRequest(number:$n){reviewThreads(first:100,after:$c){pageInfo{hasNextPage endCursor} nodes{isResolved comments(first:1){nodes{author{login} body}}}}}}}`;
    let cursor = null;
    for (let guard = 0; guard < 50; guard++) {
      const args = ['api', 'graphql', '-f', `query=${q}`, '-F', `o=${owner.login}`, '-F', `r=${name}`, '-F', `n=${n}`];
      if (cursor) args.push('-F', `c=${cursor}`);
      const g = runner('gh', args, { cwd });
      if (!g.ok) break;
      const page = JSON.parse(g.stdout)?.data?.repository?.pullRequest?.reviewThreads;
      for (const t of page?.nodes || []) {
        threads.push({
          id: `thread-${threads.length}`,
          resolved: !!t.isResolved,
          login: t.comments?.nodes?.[0]?.author?.login,
          body: t.comments?.nodes?.[0]?.body,
        });
      }
      if (!page?.pageInfo?.hasNextPage) break;
      cursor = page.pageInfo.endCursor;
    }
  }
  // Fallback if the GraphQL reviews read failed (no nwo / API hiccup): take the plain JSON view with
  // commit=null. Approvals then FAIL CLOSED in mapApprovers (a degraded read cannot prove an approval
  // is for the merged content), while CHANGES_REQUESTED is still honored — so a transient failure
  // holds the gate, never advances it.
  if (!reviewsOk) {
    const rev = runner('gh', ['pr', 'view', String(n), '--json', 'latestReviews'], { cwd });
    if (rev.ok) reviews = (JSON.parse(rev.stdout).latestReviews || [])
      .map((x) => ({ login: x.author?.login, state: x.state, submittedAt: x.submittedAt, body: x.body, commit: null }));
  }
  return {
    ok: true,
    state: meta.state,
    merged: meta.state === 'MERGED' || !!meta.mergedAt,
    // What a closing record points at (E18). Null when the platform does not say, never invented.
    mergedAt: meta.mergedAt || null,
    mergedBy: meta.mergedBy?.login || null,
    mergeCommit: meta.mergeCommit?.oid || null,
    headOid: meta.headRefOid,
    // The PR's web page (the Inbox shows it as a card, S04). Null when the platform does not say.
    url: meta.url || null,
    reviews,
    threads,
  };
}

// ---- read PR state (gitlab) ---------------------------------------------------------------------
function readPrGitLab(n, { cwd, runner = run } = {}) {
  const view = runner('glab', ['mr', 'view', String(n), '-F', 'json'], { cwd });
  if (!view.ok) return { ok: false, reason: view.stderr || 'glab mr view failed' };
  const mr = JSON.parse(view.stdout);
  const approvals = runner('glab', ['api', `projects/:id/merge_requests/${mr.iid}/approvals`], { cwd });
  const approvedBy = approvals.ok ? (JSON.parse(approvals.stdout).approved_by || []) : [];
  const disc = runner('glab', ['api', `projects/:id/merge_requests/${mr.iid}/discussions`], { cwd });
  const discussions = disc.ok ? (JSON.parse(disc.stdout) || []) : [];
  // A GitLab approval carries no body, so the companion's engagement marker rides in a NOTE the
  // reviewer posts; attach the latest engagement-bearing note per username to their approval so
  // mapApprovers reads engagement uniformly with GitHub.
  const engagementByUser = new Map();
  for (const d of discussions) {
    for (const nt of d.notes || []) {
      if (/<!--\s*yad:engagement\s+\w+\s*-->/i.test(nt.body || '')) engagementByUser.set(nt.author?.username, nt.body);
    }
  }
  // `approved_at` is the time GitLab records for each approval (E64). An older self-managed instance may not
  // send it; the approval then has no time, as every GitLab approval had before E64 read it. There is no
  // per-approval commit on GitLab — the MR head is not the commit an approval was given on — so none is set.
  const reviews = approvedBy.map((a) => ({
    login: a.user?.username, state: 'APPROVED', body: engagementByUser.get(a.user?.username),
    ...(typeof a.approved_at === 'string' && a.approved_at ? { submittedAt: a.approved_at } : {}),
  }));
  const threads = discussions
    .filter((d) => d.notes?.some((nt) => nt.resolvable))
    .map((d, i) => ({
      id: d.id || `disc-${i}`,
      resolved: !!d.notes.find((nt) => nt.resolvable)?.resolved,
      login: d.notes[0]?.author?.username,
      body: d.notes[0]?.body,
    }));
  return {
    ok: true,
    state: mr.state,
    merged: mr.state === 'merged',
    mergedAt: mr.merged_at || null,
    // `merge_user` since GitLab 14.7; `merged_by` is the deprecated spelling older instances still send.
    mergedBy: mr.merge_user?.username || mr.merged_by?.username || null,
    mergeCommit: mr.merge_commit_sha || mr.squash_commit_sha || null,
    headOid: mr.diff_refs?.head_sha || mr.sha,
    url: mr.web_url || null,
    reviews,
    threads,
  };
}

// Injectable entry point. gate.mjs accepts a `reader` override; default dispatches to gh/glab.
// `opts.runner` replaces the gh/glab calls, so the parsing is unit-testable without either installed
// (mirrors platformDefaultBranch). With a runner there is no CLI to probe, only a platform to name.
export function readPr(platform, n, opts = {}) {
  const ready = opts.runner ? !!cliFor(platform) : platformReady(platform);
  if (!ready) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  return platform === 'gitlab' ? readPrGitLab(n, opts) : readPrGitHub(n, opts);
}

// ---- a skip or unskip request (EP-reported-agent-flow-S04) -----------------------------------------
// `yad gate ci` applies a merged `skip/…` or `unskip/…` PR/MR only when its base is the trunk and its head is the
// branch it was run for, and it reads the reason from the body. One call gives all three. `readPr`'s field list
// is left as it is: tests fake it word for word. `{ ok, base, head, body }` or `{ ok: false, reason }`; never throws.
export function requestFacts(platform, n, { cwd, runner = run } = {}) {
  const ready = runner !== run ? !!cliFor(platform) : platformReady(platform);
  if (!ready) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  const github = platform !== 'gitlab';
  const r = github
    ? runner('gh', ['pr', 'view', String(Number(n)), '--json', 'baseRefName,headRefName,body'], { cwd })
    : runner('glab', ['mr', 'view', String(Number(n)), '-F', 'json'], { cwd });
  if (!r.ok) return { ok: false, reason: r.stderr || (github ? 'gh pr view failed' : 'glab mr view failed') };
  let v;
  try { v = JSON.parse(r.stdout); } catch { return { ok: false, reason: `unreadable ${github ? 'gh pr view' : 'glab mr view'} response` }; }
  const [base, head, body] = github ? [v?.baseRefName, v?.headRefName, v?.body] : [v?.target_branch, v?.source_branch, v?.description];
  if (typeof base !== 'string' || !base || typeof head !== 'string' || !head) return { ok: false, reason: `PR/MR ${Number(n)} names no base or head branch` };
  return { ok: true, base, head, body: typeof body === 'string' ? body : '' };
}

// The merged PR/MR numbers on each branch, so `yad gate ci` applies only the newest request for a step (the
// reconcile replays 7 days of merges, and an old skip must not undo a newer unskip). `{ ok, numbers: { [branch]:
// [n, …] } }`, newest first, or `{ ok: false, reason }` when any branch cannot be read; never throws. With `base`, only
// the PRs/MRs merged into that branch count: one merged into a side branch never outranks a request on the trunk.
export function mergedRequestNumbers(platform, branches = [], { cwd, runner = run, base = null } = {}) {
  const ready = runner !== run ? !!cliFor(platform) : platformReady(platform);
  if (!ready) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  const numbers = {};
  for (const branch of branches) {
    const r = platform === 'gitlab'
      ? runner('glab', ['api', `projects/:id/merge_requests?source_branch=${encodeURIComponent(branch)}${base ? `&target_branch=${encodeURIComponent(base)}` : ''}&state=merged&per_page=100`], { cwd })
      : runner('gh', ['pr', 'list', '--head', branch, ...(base ? ['--base', base] : []), '--state', 'merged', '--limit', '100', '--json', 'number'], { cwd });
    if (!r.ok) return { ok: false, reason: r.stderr || `could not list the merged PRs/MRs on ${branch}` };
    let rows;
    try { rows = JSON.parse(r.stdout); } catch { return { ok: false, reason: `unreadable list of merged PRs/MRs on ${branch}` }; }
    if (!Array.isArray(rows)) return { ok: false, reason: `unreadable list of merged PRs/MRs on ${branch}` };
    numbers[branch] = rows.map((x) => Number(platform === 'gitlab' ? x?.iid : x?.number)).filter((x) => Number.isInteger(x) && x > 0).sort((a, b) => b - a);
  }
  return { ok: true, numbers };
}

// ---- find the PR/MR for a branch ----------------------------------------------------------------
// The review PR/MR opened for `review/EP-<slug>/<artifact>`, by HEAD/source branch. Under the verified ledger
// the ledger records that pointer only at merge (CI is the sole writer), so without this a human has
// no way to name the review a merged PR belongs to — `gate sync` would just report "no open review PR
// recorded" for a PR that is sitting merged on the platform (issue #158).
//
// State is deliberately UNfiltered: the interesting case is a MERGED PR that never advanced. Newest
// first, so a re-opened review resolves to its current PR and not a superseded one. Returns
// { ok, number, url } — never throws; `ok:false` carries the reason.
export function findPrForBranch(platform, branch, { cwd } = {}) {
  if (!branch) return { ok: false, reason: 'no branch given' };
  if (!platformReady(platform)) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  if (platform === 'gitlab') {
    const r = run('glab', ['api', `projects/:id/merge_requests?source_branch=${encodeURIComponent(branch)}&order_by=updated_at&sort=desc&per_page=1`], { cwd });
    if (!r.ok) return { ok: false, reason: r.stderr || 'glab api merge_requests failed' };
    let rows;
    try { rows = JSON.parse(r.stdout); } catch { return { ok: false, reason: 'unreadable glab api response' }; }
    const mr = Array.isArray(rows) ? rows[0] : null;
    if (!mr?.iid) return { ok: false, reason: `no merge request found for source branch ${branch}` };
    return { ok: true, number: Number(mr.iid), url: mr.web_url || null };
  }
  const r = run('gh', ['pr', 'list', '--head', branch, '--state', 'all', '--limit', '1', '--json', 'number,url'], { cwd });
  if (!r.ok) return { ok: false, reason: r.stderr || 'gh pr list failed' };
  let rows;
  try { rows = JSON.parse(r.stdout); } catch { return { ok: false, reason: 'unreadable gh pr list response' }; }
  const pr = Array.isArray(rows) ? rows[0] : null;
  if (!pr?.number) return { ok: false, reason: `no pull request found for head branch ${branch}` };
  return { ok: true, number: Number(pr.number), url: pr.url || null };
}

// The highest PR/MR number the repo has given out, open or not (`yad gate reopen`, #322): numbers only grow,
// so every review opened before the reopen is at or below it. `{ ok: true, number }` (null when the repo has
// none yet), or `{ ok: false, reason }`. Never throws.
export function newestPrNumber(platform, { cwd } = {}) {
  if (!platformReady(platform)) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  if (platform === 'gitlab') {
    const r = run('glab', ['api', 'projects/:id/merge_requests?state=all&order_by=created_at&sort=desc&per_page=1'], { cwd });
    if (!r.ok) return { ok: false, reason: r.stderr || 'glab api merge_requests failed' };
    let rows;
    try { rows = JSON.parse(r.stdout); } catch { return { ok: false, reason: 'unreadable glab api response' }; }
    const n = Array.isArray(rows) ? Number(rows[0]?.iid) : NaN;
    return { ok: true, number: Number.isInteger(n) && n > 0 ? n : null };
  }
  const r = run('gh', ['pr', 'list', '--state', 'all', '--limit', '1', '--json', 'number'], { cwd });
  if (!r.ok) return { ok: false, reason: r.stderr || 'gh pr list failed' };
  let rows;
  try { rows = JSON.parse(r.stdout); } catch { return { ok: false, reason: 'unreadable gh pr list response' }; }
  const n = Array.isArray(rows) ? Number(rows[0]?.number) : NaN;
  return { ok: true, number: Number.isInteger(n) && n > 0 ? n : null };
}

// The head/source branch of a PR/MR, so a caller can confirm a number a human typed actually belongs
// to the review it is about to bind approvals to. Returns { ok, branch }; never throws.
export function prBranch(platform, n, { cwd } = {}) {
  if (!platformReady(platform)) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  if (platform === 'gitlab') {
    const r = run('glab', ['api', `projects/:id/merge_requests/${Number(n)}`], { cwd });
    if (!r.ok) return { ok: false, reason: r.stderr || 'glab api merge_request failed' };
    try {
      const mr = JSON.parse(r.stdout);
      return mr?.source_branch ? { ok: true, branch: mr.source_branch } : { ok: false, reason: `MR !${n} has no source_branch` };
    } catch { return { ok: false, reason: 'unreadable glab api response' }; }
  }
  const r = run('gh', ['pr', 'view', String(n), '--json', 'headRefName'], { cwd });
  if (!r.ok) return { ok: false, reason: r.stderr || 'gh pr view failed' };
  try {
    const pr = JSON.parse(r.stdout);
    return pr?.headRefName ? { ok: true, branch: pr.headRefName } : { ok: false, reason: `PR #${n} has no headRefName` };
  } catch { return { ok: false, reason: 'unreadable gh pr view response' }; }
}

// Is `branch` on ORIGIN? `gate open` opens a PR against the review branch but never creates or pushes
// it — and neither does the platform CLI, since `gh pr create --head <b>` explicitly disables its
// automatic push. So a branch that exists only locally is just as unusable as one that does not exist
// at all, and checking locally would wave it through into the opaque platform error this replaces.
// Returns null when git cannot answer (not a checkout, no origin, network/auth failure) — "unknown"
// must never read as "missing" and block.
export function branchExists(cwd, branch) {
  if (!run('git', ['rev-parse', '--git-dir'], { cwd }).ok) return null;
  // This runs synchronously on the `gate open` path, so "cannot ask" has to be FAST — a blocked probe
  // is a hung command, not the intended null. Three separate ways it could block:
  //   GIT_TERMINAL_PROMPT=0  — git's own credential prompt (https origins)
  //   GIT_SSH_COMMAND        — ssh's passphrase / host-key prompts, which git's flag does NOT cover
  //                            (an unset host key otherwise waits on "Are you sure…?" forever)
  //   timeout                — anything else that stalls: a black-holed host, a wedged helper
  // A caller's own GIT_SSH_COMMAND wins; we only supply the default.
  const remote = run('git', ['ls-remote', '--exit-code', '--heads', 'origin', branch], {
    cwd,
    timeout: 10_000,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -oBatchMode=yes -oStrictHostKeyChecking=accept-new',
    },
  });
  if (remote.ok) return true;
  // exit 2 is ls-remote's own "no matching ref" — the only definite negative. Anything else (no
  // remote configured, auth, offline) is a question we could not ask.
  return remote.code === 2 ? false : null;
}

// ---- default branch -----------------------------------------------------------------------------
// The REMOTE's own default branch, asked of the platform. This is the branch the platform (and the
// tooling that keys off it — CodeRabbit's auto-review eligibility, branch protection, "compare"
// defaults) considers the trunk, so it is the only authoritative answer to "what should a PR target?".
// `runner` is injectable so the read is unit-testable without shelling out (mirrors searchIssues).
// Returns { ok, branch, reason }; never throws — an absent/unauthenticated CLI is just `ok:false`.
// It is a READ of the remote's own config, so it costs one API round-trip; callers that only need a
// base branch get it folded into resolveBaseBranch below rather than calling this twice.
export function platformDefaultBranch(platform, { cwd, runner = run } = {}) {
  // No `platformReady` probe: an absent CLI already surfaces as a failed spawn, and skipping the probe
  // keeps the read a pure function of `runner` (so a test never depends on gh/glab being installed).
  if (!cliFor(platform)) return { ok: false, reason: 'no platform (github/gitlab) to ask' };
  // This is a live network round-trip on a SYNCHRONOUS command path, so it carries the same ceiling
  // branchExists documents for its own remote probe: "cannot ask" has to be fast, or a black-holed
  // host / wedged credential helper turns `yad open-pr` into a hang. A timeout surfaces as ok:false,
  // which the caller already treats as "the platform could not tell me".
  const opts = { cwd, timeout: 10_000 };
  if (platform === 'gitlab') {
    // `:id` is glab's own placeholder for the project the cwd resolves to (same form as readPrGitLab).
    const r = runner('glab', ['api', 'projects/:id'], opts);
    if (!r.ok) return { ok: false, reason: r.stderr || 'glab api projects/:id failed' };
    try {
      const branch = JSON.parse(r.stdout)?.default_branch;
      return branch ? { ok: true, branch } : { ok: false, reason: 'project has no default_branch' };
    } catch { return { ok: false, reason: 'unreadable glab api response' }; }
  }
  const r = runner('gh', ['repo', 'view', '--json', 'defaultBranchRef', '-q', '.defaultBranchRef.name'], opts);
  if (!r.ok) return { ok: false, reason: r.stderr || 'gh repo view failed' };
  return r.stdout ? { ok: true, branch: r.stdout } : { ok: false, reason: 'gh returned no defaultBranchRef' };
}

// The branch a PR/MR should target, resolved rather than assumed (issue #168: open-pr hardcoded
// 'main', so every task PR on a `staging`-trunk repo was mis-based — and CodeRabbit, which decides
// auto-review eligibility at PR-OPEN time from the base, silently skipped every one of them).
//
// Order — most explicit first, and configuration outranks the remote: the same
// configuration-outranks-the-remote order `yad repo sync` (repo.mjs) and the contract-check gate use,
// though only this chain has a platform rung — they stop at the local `origin/HEAD`:
//   1 flag        — an explicit --base; the human said so
//   2 registry    — the repo's `default_branch` in .sdlc/repos.json
//   3 product     — the Product settings' `default_branch`, for a PR against the Product itself
//   4 platform    — what the remote says (see platformDefaultBranch)
//   5 origin-head — local `refs/remotes/origin/HEAD`, the same read repo.mjs/productcommit.mjs use.
//                   Deliberately NOT `ls-remote`: see branchExists above for why a network probe on
//                   this path is a hang hazard.
//   6 fallback    — 'main'
//
// `probe` decides WHEN the platform is asked, and exists because the two callers want different things:
//   true  (default) — ask up front, so `platformDefault` rides along even when an earlier rung won.
//                     `yad open-pr` needs that to warn about a base that is not the remote's trunk,
//                     and it is about to shell out to gh/glab anyway.
//   false           — ask only if the config rungs all miss. A caller that just wants a base (the
//                     review companion) would otherwise pay a live round-trip — up to the full 10s
//                     timeout on a slow/unreachable host — for a `platformDefault` it discards.
// Either way the probe runs AT MOST once. Returns { base, source, platformDefault }; with `probe:false`
// and an early rung winning, `platformDefault` is null because it was never asked, not because the
// platform had no answer.
export function resolveBaseBranch(platform, {
  cwd, explicit = null, meta = null, productConfig = null, runner = run, probe = true,
} = {}) {
  let platformDefault = null;
  let asked = false;
  const askPlatform = () => {
    if (asked) return platformDefault;
    asked = true;
    const remote = platformDefaultBranch(platform, { cwd, runner });
    platformDefault = remote.ok ? remote.branch : null;
    return platformDefault;
  };
  if (probe) askPlatform();
  const originHead = () => {
    const r = runner('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd });
    return r.ok && r.stdout ? r.stdout.replace(/^origin\//, '') : null;
  };
  const chain = [
    ['flag', explicit],
    ['registry', meta?.default_branch],
    ['product', productConfig?.default_branch],
    ['platform', askPlatform],
    ['origin-head', originHead],
  ];
  for (const [source, value] of chain) {
    const branch = typeof value === 'function' ? value() : value;
    if (branch) return { base: branch, source, platformDefault };
  }
  return { base: 'main', source: 'fallback', platformDefault };
}

// The branch a task branch was really cut from, when it is not the base (#450). A branch cut from an
// integration branch (`develop`) and opened with no --base gets the platform default (`main`), and then
// `origin/main..HEAD` holds commits `develop` has that `main` lacks: other tasks' commits, read as this PR's
// tasks, its Spec path, its size. So, for each remote branch: the commits of `origin/<base>..<fork point>`
// (the fork point = merge-base of that branch and HEAD) are in the PR's range and came from that branch; the
// ones whose `Task:` line names ANOTHER task are the ones that matter. A commit with no `Task:` line, or with
// this task's own id, is not counted (a teammate's copy cut from this branch, when it was cut from the base,
// holds only those, and is never named).
// Git cannot always tell the integration branch from a teammate's copy of this branch, or from a release
// branch cut from develop earlier (reviews 2 and 3): every branch with any such commit is returned, newest
// fork point first (fewest commits from it to HEAD), ties by name, and the person picks — never one guess.
// Returns { branch, foreign, others }, { skipped: n } past FORK_REF_CAP remote branches, or null — none, or
// git could not tell. Left out up front: origin/HEAD, the base, the task branch's own pushed copy,
// task-shaped names (a branch cut FROM this one), and every branch that already holds HEAD.
export const FORK_REF_CAP = 200;
const TASK_SHAPED = /-S\d+-T\d+(?:-|$)/i;
const TASK_ID = /^EP-[a-z0-9-]+-S\d+-T\d+$/i;
// The task a branch carries, wherever its id sits in the name (`feat/team/EP-x-S01-T02-word`).
export function branchTaskId(branch = '') {
  const m = String(branch).match(/(?:^|[/_-])(EP-[a-z0-9-]+?-S\d+-T\d+)(?=-|$)/i);
  return m ? m[1] : null;
}
export function forkBranch(cwd, { base, head, runner = run } = {}) {
  const g = (args) => runner('git', args, { cwd });
  const baseRef = `origin/${base}`;
  if (!g(['rev-parse', '--verify', '--quiet', `${baseRef}^{commit}`]).ok) return null;
  // The full name, never `refname:short`: a short name can come out as `remotes/origin/x` when ambiguous.
  const refs = g(['for-each-ref', '--format=%(refname)', '--no-contains', 'HEAD', 'refs/remotes/origin/']);
  if (!refs.ok) return null;
  const skip = new Set(['origin/HEAD', baseRef, `origin/${head}`]);
  const cands = refs.stdout.split('\n').map((r) => r.replace(/^refs\/remotes\//, ''))
    .filter((r) => r.startsWith('origin/') && !skip.has(r) && !TASK_SHAPED.test(r)).sort();
  if (cands.length > FORK_REF_CAP) return { skipped: cands.length };
  const own = (branchTaskId(head) || '').toLowerCase();
  const found = [];
  for (const cand of cands) {
    const mb = g(['merge-base', cand, 'HEAD']);
    if (!mb.ok || !mb.stdout) continue;
    const log = g(['log', '--no-merges', '--format=%(trailers:key=Task,valueonly,separator=%x1e)%x00', `${baseRef}..${mb.stdout}`]);
    if (!log.ok) return null;
    const foreign = log.stdout.split('\0').map((x) => x.split('\x1e')[0].trim())
      .filter((t) => TASK_ID.test(t) && t.toLowerCase() !== own).length;
    if (!foreign) continue;
    const toHead = g(['rev-list', '--count', `${mb.stdout}..HEAD`]);
    if (!toHead.ok) return null;
    found.push({ branch: cand.slice('origin/'.length), foreign, n: Number(toHead.stdout) });
  }
  if (!found.length) return null;
  found.sort((x, y) => x.n - y.n || x.branch.localeCompare(y.branch));
  return { branch: found[0].branch, foreign: found[0].foreign, others: found.slice(1).map((f) => f.branch) };
}

// The words both commands print for a forkBranch answer (#450): one sentence, and the two ways out.
// `yad open-pr --base` takes a branch name; `yad run checks --base` takes a ref, so it asks for origin/<name>.
export function forkBranchWords(fork, base, { ref = '', verb = 'open the PR/MR against' } = {}) {
  const n = fork.foreign === 1 ? '1 commit' : `${fork.foreign} commits`;
  const others = fork.others || [];
  if (!others.length) {
    return `this branch holds ${n} of other tasks from origin/${fork.branch} that origin/${base} does not have, so it was likely cut from origin/${fork.branch} — pass --base ${ref}${fork.branch}, or --base ${ref}${base} to ${verb} ${base} anyway`;
  }
  // Each name in the form this command's --base takes, so one can be copied as it is (review 4).
  const all = [fork.branch, ...others].slice(0, 5).map((b) => `${ref}${b}`);
  const more = others.length + 1 > 5 ? ` (and ${others.length + 1 - 5} more)` : '';
  return `this branch holds commits of other tasks that origin/${base} does not have (${n} from origin/${fork.branch}), so it was cut from another branch — pass the one it was cut from as --base: ${all.join(', ')}${more}; or --base ${ref}${base} to ${verb} ${base} anyway`;
}

// ---- create a PR/MR -----------------------------------------------------------------------------
// `assignees` = the committer/PR-opener on GitLab (empty when `glab` cannot say who is logged in);
// GitHub callers pass none and get `@me`, so the PR is owned by whoever pushed it;
// `reviewers` = logins to request. No caller passes any since E62 removed the roster that chose them;
// the parameter stays for E68, which suggests reviewers from history. On GitHub an empty assignee list
// falls back to `@me` so the opener still self-assigns when the platform login is unknown.
// Pure argv builder for the create command — exported so the reviewer/assignee/label wiring is
// unit-testable without shelling out. gh always self-assigns (@me) when no assignee resolved.
// `repo` (EP-autopilot-run-S08 R36) names the repo the PR/MR is opened on (`--repo`), as `repoFlag` gives it;
// without it the CLI reads the repo from the checkout, as it always did, and the argv is the same as before.
export function buildPrArgs(platform, { title, body, base, head, reviewers = [], labels = [], assignees = [], repo = null } = {}) {
  if (platform === 'gitlab') {
    const args = ['mr', 'create', '--title', title, '--description', body, '--target-branch', base, '--source-branch', head, '--yes'];
    // A Free/Core GitLab MR carries a SINGLE reviewer field (multiple reviewers is a Premium feature),
    // so only the first reviewer goes in the field; createPr @-mentions the rest in a note (BUG-2).
    if (reviewers.length) args.push('--reviewer', reviewers[0]);
    if (assignees.length) args.push('--assignee', assignees.join(','));
    if (labels.length) args.push('--label', labels.join(','));
    if (repo) args.push('--repo', repo);
    return args;
  }
  const args = ['pr', 'create', '--title', title, '--body', body, '--base', base, '--head', head];
  if (reviewers.length) args.push('--reviewer', reviewers.join(','));
  args.push('--assignee', assignees.length ? assignees.join(',') : '@me');
  if (labels.length) args.push('--label', labels.join(','));
  if (repo) args.push('--repo', repo);
  return args;
}

// ---- the repo a call names, and its labels (EP-autopilot-run-S08 R36, R38) ----------------------------------
// The runner names the repo from the registry on every platform call, never the checkout's remote. `t` is
// `{ platform, host, repo }`: `host` a plain host name, `repo` its path there (`owner/name` on GitHub, exactly two
// parts; `group/sub/project` on GitLab). Both come from a shared file, so each is checked before it is used.
const REPO_PART = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
export const repoPathOk = (p, platform = 'gitlab') => typeof p === 'string' && p.length <= 255
  && (platform === 'github' ? p.split('/').length === 2 : p.split('/').length >= 2)
  && p.split('/').every((x) => REPO_PART.test(x) && !/\.\.|\.git$/i.test(x));
// `t` checked whole: the same object back, or null.
export function repoTarget(t) {
  if (!t || !cliFor(t.platform) || !plainHost(t.host) || !repoPathOk(t.repo, t.platform)) return null;
  return { platform: t.platform, host: t.host, repo: t.repo };
}
// What `--repo` takes: `HOST/OWNER/REPO` for gh; a URL for glab, which cannot tell a host from a group.
export function repoFlag(t) {
  const ok = repoTarget(t);
  if (!ok) return null;
  return ok.platform === 'github' ? `${ok.host}/${ok.repo}` : `https://${ok.host}/${ok.repo}`;
}

// A label name yad sends: 1 to 50 characters (GitHub's limit), no control or format character (a bidi or
// zero-width mark), no comma (`--label a,b` and GitLab's `labels=` split on it), no leading `-` or space, no
// trailing space, and not `.` or `..` (each is a path step in the label's API address).
// eslint-disable-next-line no-control-regex
const LABEL_BAD = /[\u0000-\u001f\u007f-\u009f\u2028\u2029,\p{Cf}]/u;
export const labelNameOk = (n) => typeof n === 'string' && n.length >= 1 && n.length <= 50 && n.trim() === n && !n.startsWith('-')
  && n !== '.' && n !== '..' && !LABEL_BAD.test(n);
const LABEL_COLOR = /^[0-9a-f]{6}$/i;
// The HTTP status of a failed `gh api` / `glab api` call, read the way protection.mjs `httpStatus` reads it (that
// module imports this one, so the four forms are kept here too), or null.
const statusOf = (r) => {
  const text = `${r?.stderr || ''}\n${r?.stdout || ''}`;
  const m = text.match(/\(HTTP (\d{3})\)/) || text.match(/\bglab: (\d{3})\b/) || text.match(/"message":\s*"(\d{3})\b/)
    || text.match(/"status":\s*"(\d{3})"/);
  return m ? Number(m[1]) : null;
};
const labelAt = (t, name) => (t.platform === 'github'
  ? `repos/${t.repo}/labels/${encodeURIComponent(name)}`
  : `projects/${encodeURIComponent(t.repo)}/labels/${encodeURIComponent(name)}`);
const firstLine = (s, or) => String(s || '').split('\n').find((l) => l.trim()) || or;

// Whether label `name` exists on repo `t`: `{ ok: true, exists }`, or `{ ok: false, reason }` when it cannot be
// read. Only "this label is not there" is missing; any other failure is unread, never missing. On GitHub that
// is a 404 (it cannot tell a missing label from a repo the login cannot see, so a later create says both); on
// GitLab it is a 404 whose body says `Label Not Found` (a `Project Not Found` 404 is unread), as protection.mjs
// reads a branch's 404. Never throws.
export function labelState(t, name, { runner = run } = {}) {
  const at = repoTarget(t);
  if (!at) return { ok: false, reason: 'the repo is not named by a platform, a plain host and a repo path' };
  if (!labelNameOk(name)) return { ok: false, reason: 'the label name is not one yad sends' };
  let r;
  try { r = runner(cliFor(at.platform), ['api', '--hostname', at.host, labelAt(at, name)], { timeout: 30000 }); } catch (e) { return { ok: false, reason: `the label could not be read (${e?.message || e})` }; }
  if (r?.ok) {
    let v;
    try { v = JSON.parse(r.stdout); } catch { return { ok: false, reason: 'the label answer could not be read' }; }
    // GitHub matches a name in any case; the answer must still be that label.
    const same = typeof v?.name === 'string' && v.name.toLowerCase() === name.toLowerCase();
    return same ? { ok: true, exists: true } : { ok: false, reason: 'the label answer names another label' };
  }
  if (statusOf(r) === 404 && (at.platform === 'github' || /"message"\s*:\s*"404 Label Not Found"/.test(`${r?.stdout || ''}`))) return { ok: true, exists: false };
  return { ok: false, reason: firstLine(r?.stderr, 'the label could not be read') };
}

// Make label `name` on repo `t`: `{ ok: true }` (with `existed: true` when the platform says it is already
// there), or `{ ok: false, reason }`. `color` is six hex digits; `description` is plain text. `-f` sends every
// value as text. Never throws.
export function createLabel(t, name, { color = '5319e7', description = '', runner = run } = {}) {
  const at = repoTarget(t);
  if (!at) return { ok: false, reason: 'the repo is not named by a platform, a plain host and a repo path' };
  if (!labelNameOk(name)) return { ok: false, reason: 'the label name is not one yad sends' };
  if (!LABEL_COLOR.test(String(color))) return { ok: false, reason: 'the label colour is not six hex digits' };
  if (typeof description !== 'string' || description.length > 100 || LABEL_BAD.test(description.replace(/,/g, ''))) return { ok: false, reason: 'the label description is not plain text of at most 100 characters' };
  const where = at.platform === 'github' ? `repos/${at.repo}/labels` : `projects/${encodeURIComponent(at.repo)}/labels`;
  const fields = [`name=${name}`, `color=${at.platform === 'github' ? color : `#${color}`}`, ...(description ? [`description=${description}`] : [])];
  let r;
  try { r = runner(cliFor(at.platform), ['api', '--hostname', at.host, '-X', 'POST', where, ...fields.flatMap((f) => ['-f', f])], { timeout: 30000 }); } catch (e) { return { ok: false, reason: `the label could not be made (${e?.message || e})` }; }
  if (r?.ok) {
    // The answer must be the label asked for.
    let v;
    try { v = JSON.parse(r.stdout); } catch { return { ok: false, reason: 'the platform\'s answer to the new label could not be read' }; }
    return typeof v?.name === 'string' && v.name.toLowerCase() === name.toLowerCase() ? { ok: true } : { ok: false, reason: 'the platform answered with another label' };
  }
  // Made by someone else meanwhile: GitHub answers 422 `already_exists`, GitLab 409.
  const status = statusOf(r);
  if (status === 409 || (status === 422 && /already_exists/.test(`${r?.stdout || ''}${r?.stderr || ''}`))) return { ok: true, existed: true };
  if (status === 404) return { ok: false, reason: 'the label or the repo could not be found (HTTP 404 — the login may not see the repo)' };
  return { ok: false, reason: firstLine(r?.stderr, 'the label could not be made') };
}

// Number/IID from a PR/MR URL (…/pull/123, …/pulls/123, …/-/merge_requests/45). Anchored to the
// PR/MR path segment so a numeric group/org/repo earlier in the URL is never mistaken for it; falls
// back to a trailing number for non-standard URLs. null when unparsable.
export function prNumberFromUrl(url = '') {
  const s = String(url);
  const m = s.match(/\/(?:pull|pulls|merge_requests)\/(\d+)/);
  if (m) return m[1];
  const tail = s.match(/\/(\d+)(?:[/?#]|$)/);
  return tail ? tail[1] : null;
}

// Create a PR/MR and route the required reviewers, resiliently, on both platforms:
//   GitHub — create WITHOUT reviewers, then add each via `gh pr edit --add-reviewer`. A bad/
//            non-collaborator login then WARNS (dropped) instead of aborting the whole create (BUG-4).
//   GitLab — assign the first reviewer to the MR field; @-mention the remaining required reviewers in
//            an MR note so they are still notified/routed despite the single-reviewer-field cap (BUG-2).
// Returns { ok, url, reviewers (assigned), mentioned, dropped }.
// ---- post back to the platform (companion write helpers) ----------------------------------------
// The reviewer/companion writes to the PLATFORM (PR/MR body + comments + approval), never the ledger —
// so the ledger-guard check is never tripped. Each returns { ok, ... } and never throws.

// Current PR/MR description (for idempotent trailer-block upsert). null when unreadable.
export function getPrBody(platform, n, { cwd } = {}) {
  if (!platformReady(platform)) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  if (platform === 'github') {
    const r = run('gh', ['pr', 'view', String(n), '--json', 'body', '-q', '.body'], { cwd });
    return { ok: r.ok, body: r.ok ? r.stdout : '', reason: r.stderr };
  }
  const r = run('glab', ['mr', 'view', String(n), '-F', 'json'], { cwd });
  if (!r.ok) return { ok: false, body: '', reason: r.stderr };
  try { return { ok: true, body: JSON.parse(r.stdout).description || '' }; } catch { return { ok: false, body: '', reason: 'unparseable mr json' }; }
}

// `repo` (optional, as `repoFlag` gives it) names the repo with `--repo`; `runner` replaces the CLI call (tests).
const repoArgs = (repo) => (repo ? ['--repo', repo] : []);

// Replace the PR/MR description (used to upsert the trailer block).
export function editPrBody(platform, n, body, { cwd, repo = null, runner = run } = {}) {
  if (!(runner !== run ? cliFor(platform) : platformReady(platform))) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  const r = platform === 'github'
    ? runner('gh', ['pr', 'edit', String(n), '--body', body, ...repoArgs(repo)], { cwd })
    : runner('glab', ['mr', 'update', String(n), '--description', body, ...repoArgs(repo)], { cwd });
  return { ok: r.ok, reason: r.stderr };
}

// Post a top-level comment/note (companion card deck, chat log, nudge — pass a noBlock()-tagged body).
export function postComment(platform, n, body, { cwd, repo = null, runner = run } = {}) {
  if (!(runner !== run ? cliFor(platform) : platformReady(platform))) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  const r = platform === 'github'
    ? runner('gh', ['pr', 'comment', String(n), '--body', body, ...repoArgs(repo)], { cwd })
    : runner('glab', ['mr', 'note', String(n), '-m', body, ...repoArgs(repo)], { cwd });
  return { ok: r.ok, reason: r.stderr };
}

// Submit an APPROVE carrying the engagement marker. On GitLab an approval has no body, so the marker
// is posted as a note (readPrGitLab attaches it to the approval); on GitHub it rides in the review body.
export function submitApproval(platform, n, body = '', { cwd } = {}) {
  if (!platformReady(platform)) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  if (platform === 'github') {
    const r = run('gh', ['pr', 'review', String(n), '--approve', '--body', body], { cwd });
    return { ok: r.ok, reason: r.stderr };
  }
  const a = run('glab', ['mr', 'approve', String(n)], { cwd });
  if (!a.ok) return { ok: false, reason: a.stderr };
  if (body) {
    // The engagement marker rides in this note (GitLab approvals carry no body). If it fails to post,
    // the approval landed but the engagement signal is lost — report failure so the caller can retry.
    const note = run('glab', ['mr', 'note', String(n), '-m', body], { cwd });
    if (!note.ok) return { ok: false, reason: `approved, but failed to post the engagement note: ${note.stderr || 'unknown'}` };
  }
  return { ok: true };
}

export function createPr(platform, opts = {}) {
  if (!platformReady(platform)) return { ok: false, reason: `${cliFor(platform) || 'platform CLI'} not available` };
  const reviewers = opts.reviewers || [];
  if (platform === 'github') {
    const r = run('gh', buildPrArgs('github', { ...opts, reviewers: [] }), { cwd: opts.cwd });
    if (!r.ok) return { ok: false, reason: r.stderr };
    const url = urlFromStdout(r.stdout);
    const number = prNumberFromUrl(url);
    const added = []; const dropped = [];
    if (number) {
      for (const rv of reviewers) {
        (run('gh', ['pr', 'edit', number, '--add-reviewer', rv], { cwd: opts.cwd }).ok ? added : dropped).push(rv);
      }
    }
    return { ok: true, url, reviewers: added, mentioned: [], dropped };
  }
  // gitlab
  const r = run('glab', buildPrArgs('gitlab', opts), { cwd: opts.cwd });
  if (!r.ok) return { ok: false, reason: r.stderr };
  const url = urlFromStdout(r.stdout);
  const iid = prNumberFromUrl(url);
  const rest = reviewers.slice(1);
  // Only report a reviewer as `mentioned` if the @-mention note actually posted; otherwise they were
  // neither assigned (single-field cap) nor notified — surface them as `dropped` so the caller warns.
  let mentioned = []; let dropped = [];
  if (rest.length && iid) {
    const ats = rest.map((m) => `@${m}`).join(' ');
    const note = run('glab', ['mr', 'note', iid, '-m', `Review requested: ${ats} — please review and approve/comment on this MR (this drives the gate).`], { cwd: opts.cwd });
    if (note.ok) mentioned = rest; else dropped = rest;
  } else if (rest.length) {
    dropped = rest; // could not parse the IID to post the note
  }
  return { ok: true, url, reviewers: reviewers.slice(0, 1), mentioned, dropped };
}

// ---- issues (for `yad report`) ------------------------------------------------------------------
// Filing a bug against the upstream yadflow repo. Same local-user auth as everything else: the call
// inherits the user's own gh/glab session, no tokens handled. `repo` is an `owner/name` slug; the
// upstream lives on GitHub, so the github path is the primary one (glab kept for symmetry).
// `runner` is injectable so cli/report.mjs — and its tests — never shell out.

// Is the platform CLI present AND authenticated? A best-effort probe (mirrors doctor's auth check).
// Used to decide direct-file vs the URL fallback; a false here is not an error, just "use the URL".
export function platformAuthed(platform, { runner = run } = {}) {
  const cli = cliFor(platform);
  if (!cli || !has(cli)) return false;
  return runner(cli, ['auth', 'status']).ok;
}

// Open issues whose title/body match `query`. Returns { ok, matches: [{number, title, url}] }.
// A failed/absent CLI returns ok:false so the caller can skip dedup rather than block filing.
export function searchIssues(platform, repo, query, { runner = run, limit = 5 } = {}) {
  if (platform === 'gitlab') {
    const r = runner('glab', ['issue', 'list', '--repo', repo, '--search', query, '-P', String(limit), '-F', 'json']);
    if (!r.ok) return { ok: false, matches: [] };
    try {
      const rows = JSON.parse(r.stdout || '[]');
      return { ok: true, matches: rows.map((i) => ({ number: i.iid, title: i.title, url: i.web_url })) };
    } catch { return { ok: false, matches: [] }; }
  }
  const r = runner('gh', ['issue', 'list', '--repo', repo, '--search', query, '--state', 'open', '--limit', String(limit), '--json', 'number,title,url']);
  if (!r.ok) return { ok: false, matches: [] };
  try {
    return { ok: true, matches: JSON.parse(r.stdout || '[]') };
  } catch { return { ok: false, matches: [] }; }
}

// The issue URL from a create command's stdout: the last line that looks like one (tolerates any
// trailing notice the CLI may print after it), falling back to the last non-empty line.
const urlFromStdout = (stdout = '') => {
  const lines = stdout.split('\n').map((l) => l.trim()).filter(Boolean);
  return [...lines].reverse().find((l) => /^https?:\/\//.test(l)) || lines.pop() || '';
};

// Create an issue. Returns { ok, url } or { ok:false, reason }. Mirrors createPr's shape.
export function createIssue(platform, repo, { title, body, labels = [] } = {}, { runner = run } = {}) {
  if (platform === 'gitlab') {
    const args = ['issue', 'create', '--repo', repo, '--title', title, '--description', body];
    for (const l of labels) args.push('--label', l);
    const r = runner('glab', args);
    if (!r.ok) return { ok: false, reason: r.stderr };
    return { ok: true, url: urlFromStdout(r.stdout) };
  }
  const args = ['issue', 'create', '--repo', repo, '--title', title, '--body', body];
  for (const l of labels) args.push('--label', l);
  const r = runner('gh', args);
  if (!r.ok) return { ok: false, reason: r.stderr };
  return { ok: true, url: urlFromStdout(r.stdout) };
}

// The prefilled `issues/new` URL — the always-works fallback when the CLI is missing/unauthenticated.
// GitHub honours ?title=&body= (and &labels=); GitLab uses issue[title]/issue[description].
export function issueUrl(platform, repo, { title = '', body = '', labels = [] } = {}) {
  if (platform === 'gitlab') {
    const q = new URLSearchParams({ 'issue[title]': title, 'issue[description]': body });
    if (labels.length) q.set('issue[label_names][]', labels.join(','));
    return `https://gitlab.com/${repo}/-/issues/new?${q.toString()}`;
  }
  const q = new URLSearchParams({ title, body });
  if (labels.length) q.set('labels', labels.join(','));
  return `https://github.com/${repo}/issues/new?${q.toString()}`;
}

// ---- writes to a tracker item (E170) -----------------------------------------------------------------
// `t` is a `prTarget`: { platform, cli, host, repo }. Each returns the runner's result. `-f` sends the value as
// plain text, so a body starting with `@` is never read as a file name.
const itemAt = (t, number) => (t.platform === 'github' ? `repos/${t.repo}/issues/${number}` : `projects/${encodeURIComponent(t.repo)}/issues/${number}`);
const itemWrite = (t, method, at, fields, runner) => runner(t.cli, ['api', '--hostname', t.host, '-X', method, at, ...fields.flatMap((f) => ['-f', f])], { timeout: 30000 });

export function addItemLabels(t, number, labels, { runner = run } = {}) {
  if (t.platform === 'github') return itemWrite(t, 'POST', `${itemAt(t, number)}/labels`, labels.map((l) => `labels[]=${l}`), runner);
  if (labels.some((l) => l.includes(','))) return { ok: false, stderr: 'a GitLab label name with a comma cannot be sent' };
  return itemWrite(t, 'PUT', itemAt(t, number), [`add_labels=${labels.join(',')}`], runner);
}

export function removeItemLabels(t, number, labels, { runner = run } = {}) {
  if (t.platform === 'github') {
    let last = { ok: true };
    for (const l of labels) { const r = itemWrite(t, 'DELETE', `${itemAt(t, number)}/labels/${encodeURIComponent(l)}`, [], runner); if (!r.ok) last = r; }
    return last;
  }
  if (labels.some((l) => l.includes(','))) return { ok: false, stderr: 'a GitLab label name with a comma cannot be sent' };
  return itemWrite(t, 'PUT', itemAt(t, number), [`remove_labels=${labels.join(',')}`], runner);
}

export function commentOnItem(t, number, body, { runner = run } = {}) {
  return itemWrite(t, 'POST', `${itemAt(t, number)}/${t.platform === 'github' ? 'comments' : 'notes'}`, [`body=${body}`], runner);
}

export function closeItem(t, number, { runner = run } = {}) {
  return itemWrite(t, t.platform === 'github' ? 'PATCH' : 'PUT', itemAt(t, number), [t.platform === 'github' ? 'state=closed' : 'state_event=close'], runner);
}

// ---- filing findings (E172) --------------------------------------------------------------------------
// A number goes with `-F` so it is sent as a number. `confidential` exists on GitLab only.
export function createFinding(t, { title, body, labels, milestone = null, confidential = false }, { runner = run } = {}) {
  if (t.platform === 'github') {
    const fields = ['-f', `title=${title}`, '-f', `body=${body}`, ...labels.flatMap((l) => ['-f', `labels[]=${l}`]), ...(milestone !== null ? ['-F', `milestone=${milestone}`] : [])];
    return runner('gh', ['api', '--hostname', t.host, '-X', 'POST', `repos/${t.repo}/issues`, ...fields], { timeout: 30000 });
  }
  const fields = ['-f', `title=${title}`, '-f', `description=${body}`, '-f', `labels=${labels.join(',')}`, ...(milestone !== null ? ['-F', `milestone_id=${milestone}`] : []), ...(confidential ? ['-F', 'confidential=true'] : [])];
  return runner('glab', ['api', '--hostname', t.host, '-X', 'POST', `projects/${encodeURIComponent(t.repo)}/issues`, ...fields], { timeout: 30000 });
}

export function createMilestone(t, title, { runner = run } = {}) {
  const at = t.platform === 'github' ? `repos/${t.repo}/milestones` : `projects/${encodeURIComponent(t.repo)}/milestones`;
  return runner(t.cli, ['api', '--hostname', t.host, '-X', 'POST', at, '-f', `title=${title}`], { timeout: 30000 });
}

// A draft a person publishes or discards. GitHub needs an affected package; `other` fits an application.
export function createDraftAdvisory(t, { summary, description, severity, cwe }, { runner = run } = {}) {
  return runner('gh', ['api', '--hostname', t.host, '-X', 'POST', `repos/${t.repo}/security-advisories`, '-f', `summary=${summary}`, '-f', `description=${description}`, '-f', `severity=${severity}`, '-f', `cwe_ids[]=${cwe}`, '-f', 'vulnerabilities[][package][ecosystem]=other'], { timeout: 30000 });
}

// ---- acting on an item when a person asks (E173) -------------------------------------------------------
// Each returns the runner's result. A GitLab list field cannot be sent through `glab api` (it refuses a
// bracketed field name), so GitLab takes one assignee by id.
export function newItem(t, { title, body, labels, assignee = null, confidential = false, milestone = null }, { runner = run } = {}) {
  if (t.platform === 'github') {
    const fields = ['-f', `title=${title}`, '-f', `body=${body}`, ...labels.flatMap((l) => ['-f', `labels[]=${l}`]), ...(assignee ? ['-f', `assignees[]=${assignee}`] : []), ...(milestone !== null ? ['-F', `milestone=${milestone}`] : [])];
    return runner('gh', ['api', '--hostname', t.host, '-X', 'POST', `repos/${t.repo}/issues`, ...fields], { timeout: 30000 });
  }
  const fields = ['-f', `title=${title}`, '-f', `description=${body}`, '-f', `labels=${labels.join(',')}`, ...(assignee ? ['-F', `assignee_id=${assignee}`] : []), ...(confidential ? ['-F', 'confidential=true'] : []), ...(milestone !== null ? ['-F', `milestone_id=${milestone}`] : [])];
  return runner('glab', ['api', '--hostname', t.host, '-X', 'POST', `projects/${encodeURIComponent(t.repo)}/issues`, ...fields], { timeout: 30000 });
}

// `fields` is a map of plain-text fields. GitHub's body is `body`, GitLab's `description`.
export function editItem(t, number, fields, { runner = run } = {}) {
  const gh = t.platform === 'github';
  return itemWrite(t, gh ? 'PATCH' : 'PUT', itemAt(t, number), Object.entries(fields).map(([k, v]) => `${k === 'body' && !gh ? 'description' : k}=${v}`), runner);
}

export function reopenItem(t, number, { runner = run } = {}) {
  return itemWrite(t, t.platform === 'github' ? 'PATCH' : 'PUT', itemAt(t, number), [t.platform === 'github' ? 'state=open' : 'state_event=reopen'], runner);
}

// GitHub: PATCH with one login replaces every assignee; clearing removes the current ones by name.
// GitLab: one user id, or 0 to clear.
export function setAssignee(t, number, who, { current = [], runner = run } = {}) {
  if (t.platform === 'github') {
    if (who !== null) return itemWrite(t, 'PATCH', itemAt(t, number), [`assignees[]=${who}`], runner);
    if (!current.length) return { ok: true, code: 0, stdout: '{}', stderr: '' };
    return itemWrite(t, 'DELETE', `${itemAt(t, number)}/assignees`, current.map((l) => `assignees[]=${l}`), runner);
  }
  return runner('glab', ['api', '--hostname', t.host, '-X', 'PUT', itemAt(t, number), '-F', `assignee_id=${who ?? 0}`], { timeout: 30000 });
}

// GitLab only: make an item confidential before it is marked as a vulnerability.
export function makeConfidential(t, number, { runner = run } = {}) {
  return runner('glab', ['api', '--hostname', t.host, '-X', 'PUT', itemAt(t, number), '-F', 'confidential=true'], { timeout: 30000 });
}
