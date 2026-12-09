// `yad worktree add|list|remove <epic>` (issue #115): one git worktree per epic, so AI agents working
// different epics at the same time each have their own folder and HEAD, and cannot change each other's
// files. The user's decisions (2026-10-25):
//   - the worktree sits BESIDE the checkout it is made from: `<workspace>/<product>--EP-x/` and
//     `<workspace>/<repo>--EP-x/`, so the `../<repo>` paths in repos.json and the workspace file still work;
//   - it starts DETACHED at origin/<default>; the step skills make their usual branches inside it, so the
//     Product stays trunk-based (E133);
//   - the Product and the code repos both; a code repo's ignored node_modules are linked, not reinstalled;
//   - `remove` refuses while the worktree holds work (changes, untracked files, commits on no remote, a
//     lock, an operation half done, or the person standing in it), with no override: the fix is printed,
//     and plain `git worktree remove --force` stays the person's own choice.
//
// A worktree is yad's when its own git folder holds the record (cli/worktree-record.mjs). The rules are
// the PURE planners below (`worktreePath`, `planAdd`, `planRemove`); the commands read git, call them,
// and act.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ok, info, warn, hand, run, readJSON, writeJSON, isPlainObject, forTerminal, shQuote } from './lib.mjs';
import { err } from './errors.mjs';
import { epicRoot, readFrontmatter, isValidEpicId, FOUNDATION_EPIC } from './epic-state.mjs';
import { PROJECT_FILES, productConfigPath } from './manifest.mjs';
import { resolveDefaultBranch } from './productcommit.mjs';
import { WORKTREE_RECORD, worktreeAt, sameDir, linkedGitDir, commonDirOf, recordStoryFits, STORY_ID_RE } from './worktree-record.mjs';
import { judgedRepos } from './workspace.mjs';

const CODE = 'YAD-STATE-010';
const git = (cwd, ...args) => run('git', args, { cwd });
// Untrimmed: `run` trims, which eats the leading space of a porcelain entry (` M file`).
const gitRawResult = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
  return { ok: r.status === 0, stdout: String(r.stdout || '') };
};
const gitRaw = (cwd, ...args) => gitRawResult(cwd, ...args).stdout;
// Files yad itself writes into a checkout as local working state: named apart when they keep a worktree
// from being removed, so a finished epic does not look dirty for a reason nobody can see.
export const YAD_LOCAL_FILES = ['.specify/feature.json', '.gitmessage'];
const BUSY = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'rebase-merge', 'rebase-apply'];

// PURE: where a checkout's worktree for an epic goes — beside it, named after it; a story's worktree is
// named after the story instead (`<repo>--EP-x-S02`).
export const worktreePath = (main, epic, story = null) => path.join(path.dirname(main), `${path.basename(main)}--${story || epic}`);

// PURE: what `add` does for one target, from the facts the command read.
//   facts: { main, epic, story (or null: the epic's own worktree), repo, hasOrigin, pathTaken, existing
//            ({ path, missing } of this epic's — or this story's — yad worktree, or null), mainIsLinked (the checkout is itself a linked worktree), nested (a code
//            repo kept inside the Product's folder) }
// → { path, skip (already there: a re-run goes on with the rest), refuse: null | { message, hint } }
export function planAdd({ main, epic, story = null, repo, hasOrigin, pathTaken, existing, mainIsLinked, nested = false }) {
  const where = worktreePath(main, epic, story);
  const name = repo ?? 'the Product';
  const no = (message, hint) => ({ path: where, skip: false, refuse: { message, hint } });
  if (mainIsLinked) return no(`${name}'s registered folder is itself a worktree`, 'register the main checkout, then run this again');
  // Its worktree would sit inside the Product's own checkout, and could not find the Product or its repos.
  if (nested) return no(`${name} is kept inside the Product's folder, and a worktree is only made for a repo beside it`, 'keep the repo beside the Product (`../<repo>` in repos.json) to give it worktrees');
  if (existing?.missing) return no(`${story || epic}'s worktree for ${name} is gone (${existing.path}), but git still lists it`, 'run `git worktree prune` in the main checkout, then run this again');
  if (existing) return { path: existing.path, skip: true, refuse: null };
  if (pathTaken) return no(`${where} is already there`, 'move it away (a worktree yad did not record: `git worktree remove` it), then run this again');
  if (!hasOrigin) return no(`${name} has no origin remote, so a worktree's work could not reach the default branch`, 'add the remote (`git remote add origin <url>`), then run this again');
  return { path: where, skip: false, refuse: null };
}

// PURE: why `remove` must not remove one worktree; [] means it may.
//   facts: { path, missing, inside, locked, busy, changes: [paths], unpushed: n }
export function planRemove({ path: where, missing, inside, locked, busy, changes = [], unpushed = 0, readable = true, product = false }) {
  const why = [];
  if (missing) return [{ reason: `${where} is gone, but git still lists it`, fix: 'run `git worktree prune` in the main checkout' }];
  if (inside) why.push({ reason: 'you are inside it', fix: `cd out of ${where} first` });
  if (!readable) why.push({ reason: 'git could not read its status', fix: `check \`git -C ${where} status\`` });
  if (locked) why.push({ reason: `it is locked${locked === true ? '' : ` (${locked})`}`, fix: `git worktree unlock ${where}, once whoever locked it is done` });
  if (busy) why.push({ reason: `a ${busy} is half done in it`, fix: `finish or abort it in ${where}` });
  const own = changes.filter((f) => YAD_LOCAL_FILES.includes(f));
  const others = changes.filter((f) => !YAD_LOCAL_FILES.includes(f));
  if (others.length) {
    why.push({ reason: `${others.length} uncommitted or untracked file(s): ${others.slice(0, 5).join(', ')}${others.length > 5 ? ', …' : ''}`, fix: `commit and push them, or \`git -C ${where} stash -u\`` });
  }
  if (own.length) why.push({ reason: `yad's own working file(s) are there: ${own.join(', ')}`, fix: `they are local state, safe to delete: ${own.map((f) => `rm ${path.join(where, f)}`).join('; ')}` });
  if (unpushed === null) why.push({ reason: 'git could not count its commits that are on no remote', fix: `check \`git -C ${where} log --not --remotes\`` });
  else if (unpushed) why.push({ reason: `${unpushed} commit(s) are on no remote`, fix: product ? `yad's own commits: \`yad checkpoint --push\` there; a step's: push its branch (\`git -C ${where} push origin HEAD:<branch>\`)` : `push them (\`git -C ${where} push origin HEAD:<branch>\`), or \`yad capture\`` });
  return why;
}

// ---- reading ---------------------------------------------------------------------------------------

function productMain(root) {
  const rec = worktreeAt(root);
  return rec && rec.repo === null && fs.existsSync(productConfigPath(rec.main)) ? rec.main : root;
}

// The checkouts an epic's worktrees can be made from: the Product, and every registered code repo.
// Each entry is judged before any git runs (#217, as E125 does for the other commands): the registry is
// shared content, so a folder yad may not run git in — a bare-shaped one, or one reached through a link
// inside a repo's tree — is `refused`, with the reason, and never acted on. A folder inside another
// checkout (a monorepo's `apps/web`) has no `.git` of its own to hold worktrees: it counts as not cloned.
// → [{ repo: null|name, main, defaultBranch, missing, nested, refused (why, or absent) }]
function targetsOf(productRoot) {
  const main = productMain(productRoot);
  const config = readJSON(productConfigPath(main), null) || {};
  const out = [{ repo: null, main, defaultBranch: resolveDefaultBranch((...a) => git(main, ...a), config) }];
  const reg = readJSON(path.join(main, PROJECT_FILES.reposRegistry), { repos: [] });
  for (const r of Array.isArray(reg?.repos) ? reg.repos : []) {
    if (!isPlainObject(r) || typeof r.name !== 'string' || typeof r.path !== 'string') continue;
    const at = path.resolve(main, r.path);
    if (sameDir(at, main)) continue; // the Product's own entry (a monorepo): its worktree is the Product's
    const named = typeof r.default_branch === 'string' && r.default_branch ? r.default_branch : null;
    const judged = judgedRepos(main, { repos: [r] });
    const no = judged.skipped[0];
    if (no) { out.push({ repo: r.name, main: at, defaultBranch: named, missing: false, nested: false, refused: no.why, shownPath: no.j.path }); continue; }
    const hit = judged.ok[0];
    const missing = !hit.present || !!hit.j.inside || !fs.existsSync(path.join(at, '.git'));
    const nested = !missing && within(at, main) && !sameDir(at, main); // on disk, as the disk spells it
    out.push({ repo: r.name, main: at, defaultBranch: named, missing, nested });
  }
  return out;
}

// Every yad worktree of one checkout, read from its git folder (so one whose folder is gone still shows).
export function yadWorktrees(main) {
  const common = path.join(main, '.git');
  const dir = path.join(common, 'worktrees');
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names) {
    const gitDir = path.join(dir, name);
    const rec = readJSON(path.join(gitDir, WORKTREE_RECORD), null);
    if (!isPlainObject(rec) || typeof rec.epic !== 'string' || !isValidEpicId(rec.epic) || !recordStoryFits(rec)) continue;
    let where;
    try { where = path.dirname(path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'gitdir'), 'utf8').trim())); } catch { continue; }
    let locked = false;
    try { locked = fs.readFileSync(path.join(gitDir, 'locked'), 'utf8').trim() || true; } catch { /* not locked */ }
    out.push({ ...rec, gitDir, path: where, missing: !fs.existsSync(path.join(where, '.git')), locked });
  }
  return out;
}

function stateOf(w, { ignored: wantIgnored = false } = {}) {
  if (w.missing) return { branch: null, changes: [], ignored: [], unpushed: 0, readable: true };
  const head = git(w.path, 'rev-parse', '--abbrev-ref', 'HEAD');
  // As capture reads it: no rename pairs to unpick, and no index refresh in a tree an agent may be using.
  const status = gitRawResult(w.path, 'status', '--porcelain=v1', '-z', '--untracked-files=all', ...(wantIgnored ? ['--ignored'] : []), '--no-renames');
  const links = new Set(Array.isArray(w.links) ? w.links : []);
  const changes = [];
  const ignored = [];
  for (const e of status.stdout.split('\0')) {
    if (e.length < 4) continue;
    const file = e.slice(3);
    const bare = file.replace(/\/$/, '');
    if (links.has(bare) && isLinkTo(path.join(w.path, bare))) continue; // yad's own link (node_modules, the hooks folder)
    (e.startsWith('!!') ? ignored : changes).push(file);
  }
  const count = git(w.path, 'rev-list', '--count', 'HEAD', '--not', '--remotes');
  const unpushed = count.ok && /^\d+$/.test(count.stdout) ? Number(count.stdout) : null; // unknown is not 0
  const busy = BUSY.find((f) => fs.existsSync(path.join(w.gitDir, f))) || null;
  return { branch: head.ok && head.stdout !== 'HEAD' ? head.stdout : null, changes, ignored, unpushed, busy, readable: status.ok };
}
const isLinkTo = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
// Is `dir` the folder `top`, or inside it — compared on disk, as the disk spells it (find-product's rule).
function within(dir, top) {
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
  const fold = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const [d, t] = [real(dir), real(top)];
  return !!d && !!t && (fold(d) === fold(t) || fold(d).startsWith(fold(t) + path.sep));
}

// The node_modules folders of the main checkout that git ignores, at the repo root and beside each tracked
// package.json — linked into the worktree where it has none. Relative paths, POSIX form.
export function nodeModulesLinks(main) {
  const listed = gitRaw(main, 'ls-files', '-z', '--', 'package.json', '*/package.json');
  const dirs = new Set(['.']);
  for (const f of listed.split('\0')) if (f) dirs.add(path.posix.dirname(f));
  const out = [];
  for (const d of [...dirs].sort()) {
    const rel = d === '.' ? 'node_modules' : `${d}/node_modules`;
    const src = path.join(main, rel);
    let st;
    try { st = fs.statSync(src); } catch { continue; }
    if (!st.isDirectory()) continue;
    if (!git(main, 'check-ignore', '-q', '--', rel).ok) continue; // tracked or not ignored: not ours to link
    out.push(rel);
  }
  return out;
}

// The repo's `core.hooksPath` as git reads it in `dir`, or '' when unset.
const hooksPathOf = (dir) => git(dir, 'config', '--get', 'core.hooksPath').stdout || '';
// A hooksPath git resolves against each worktree's own root: not absolute, not `~/…`, not `%(prefix)/…` (#619).
const relativeHooks = (v) => !!v && !path.isAbsolute(v) && !/^[\\/]/.test(v) && !/^~/.test(v) && !/^%\(prefix\)/.test(v);

// The git hooks folder to link into a worktree (#619), or null. husky v9 points `core.hooksPath` at
// `.husky/_`, a folder its npm `prepare` makes and fills with a `.gitignore` of `*`; a linked node_modules
// never runs `prepare`, so the worktree would have no hooks and every one would silently do nothing. Linked
// only when it is relative, stays inside the repo (no `..`, never under `.git`), is a real folder in the
// main checkout reached through no link, git tracks nothing in it and would add nothing from it, and git
// ignores the folder as a whole (husky's `*`): an empty or partly ignored folder is the person's, and the
// shared exclude line for the link would hide the hooks they write there next.
// → the relative path, POSIX form, or null.
export function hooksLink(main) {
  const v = hooksPathOf(main);
  if (!relativeHooks(v)) return null;
  const rel = path.posix.normalize(v.replace(/\\/g, '/')).replace(/\/+$/, '');
  if (!rel || rel === '.' || rel === '..' || rel.startsWith('../') || rel.split('/')[0] === '.git') return null;
  const src = path.join(main, rel);
  try {
    if (!fs.lstatSync(src).isDirectory()) return null; // a link, or a file
    if (fs.realpathSync.native(src) !== path.join(fs.realpathSync.native(main), rel)) return null; // through a link
  } catch { return null; }
  if (gitRaw(main, 'ls-files', '-z', '--', rel)) return null; // tracked: the checkout has it
  const others = gitRawResult(main, 'ls-files', '-z', '--others', '--exclude-standard', '--', rel);
  if (!others.ok || others.stdout) return null; // git would add a file from it
  if (!git(main, 'check-ignore', '-q', '--', `${rel}/.yad-probe`).ok) return null; // a new file there would not be ignored
  return rel;
}

// Will git find the hooks in the new worktree? A relative hooksPath whose folder is not there: no hook runs,
// and nothing says so. → null (they run, or yad cannot tell), or { hooksPath, fix }.
function deadHooks(p) {
  const v = hooksPathOf(p.path);
  if (!relativeHooks(v)) return null;
  try { if (fs.statSync(path.resolve(p.path, v)).isDirectory()) return null; } catch { /* missing */ }
  const src = path.resolve(p.main, v);
  let inMain = false;
  let empty = false;
  try { inMain = fs.statSync(src).isDirectory(); empty = inMain && !fs.readdirSync(src).length; } catch { /* missing there too */ }
  const shown = forTerminal(v);
  const q = (s) => forTerminal(shQuote(s));
  if (!inMain) return { hooksPath: v, fix: `it is missing in the main checkout too, so no hook runs there either: run the tool that set it up (for husky, \`npm install\` in ${forTerminal(p.main)}), then remove and add this worktree again` };
  if (/^(\.\/)?\.husky([\\/]|$)/.test(v)) return { hooksPath: v, fix: `run \`cd ${q(p.path)} && npx husky\` (husky remakes ${shown} from the linked node_modules)` };
  const share = `\`git -C ${q(p.main)} config core.hooksPath ${q(src)}\``;
  if (empty) return { hooksPath: v, fix: `it is empty in the main checkout too, so no hook runs there either; to share the hooks you put there with every worktree: ${share}` };
  return { hooksPath: v, fix: `point git at the main checkout's folder, which every worktree shares: ${share}` };
}

function epicRepos(main, epic) {
  const fm = readFrontmatter(path.join(epicRoot(main, epic), 'epic.md'));
  return Array.isArray(fm.repos) ? fm.repos : [];
}

// Is this a story worktree's match? A story's worktree matches only that story; an epic's (no story) only
// an epic's — so neither ever reuses or removes the other.
const sameStory = (w, story) => (w.story ?? null) === (story ?? null);
const noStory = (story) => story === undefined || story === null;

// A story's checks (EP-reported-agent-flow-S01): a story id of this epic and not with --all; for `add`,
// its file must be on the Product too. → the repos its `repos:` names. `forRemove` neither needs the file
// nor reads it (→ []), so a retired story's worktree can still be removed.
function storyRepos(productMain, epic, story, all, forRemove = false) {
  if (story === true || story === '') throw err(CODE, '--story needs a story id', 'a story id looks like EP-checkout-S01');
  if (typeof story !== 'string' || !STORY_ID_RE.test(story)) throw err(CODE, `${forTerminal(String(story))} is not a story id`, 'a story id looks like EP-checkout-S01');
  const of = story.replace(/-S\d+$/, '');
  if (of !== epic) throw err(CODE, `${story} is a story of ${of}, not of ${epic}`, `pass its own epic: \`yad worktree … ${of} --story ${story}\``);
  if (all) throw err(CODE, '--story and --all name different targets — pass one', '--story makes a worktree in each code repo the story names; --all is the epic\'s');
  if (forRemove) return [];
  const file = path.join(epicRoot(productMain, epic), 'stories', `${story}.md`);
  if (!fs.existsSync(file)) throw err(CODE, `no story ${story} in ${epic} on the Product`, `its file would be epics/${epic}/stories/${story}.md; \`yad status ${epic}\` lists the epic's stories`);
  const fm = readFrontmatter(file);
  return Array.isArray(fm.repos) ? fm.repos : [];
}

// → the targets. With a story: the registered code repos its `repos:` names (or the one --repo names),
//   never the Product; `forRemove` keeps every code repo, also one the story no longer names, and works
//   when the story file is gone (it reads no `repos:`).
function pickTargets(productRoot, epic, { repo = null, all = false, story = null, forRemove = false }) {
  if (!isValidEpicId(epic)) throw err(CODE, `${forTerminal(epic)} is not an epic id`, 'an epic id looks like EP-checkout');
  const targets = targetsOf(productRoot);
  const product = targets[0];
  // An epic not seeded yet (#748): the analysis-first route seeds it in its own worktree, so `add` makes the
  // Product's worktree for it (the array says `unseeded`). A story or a code repo needs the epic's files, which
  // are not there yet. `remove` finds worktrees by their records, so it takes back such a worktree too.
  if (!fs.existsSync(path.join(epicRoot(product.main, epic), '.sdlc', 'state.json')) && !forRemove) {
    // The Foundation is seeded by discovery, never by `yad epic new`: it is not an epic to start here.
    if (epic === FOUNDATION_EPIC) throw err(CODE, `${epic} is not seeded on the Product yet`, 'the Foundation is started by the discovery step (the yad-discovery skill), not in a worktree');
    // Read from the main checkout's files, which can be behind origin: a merged seed is not seen until a pull.
    const first = `seed it first (\`yad epic new\`, or the analysis step), in the Product's worktree for it (\`yad worktree add ${epic}\`); if it is already seeded and merged, pull the main checkout (${forTerminal(product.main)}) first`;
    if (!noStory(story)) throw err(CODE, `${epic} is not seeded on the Product yet, so it has no stories`, first);
    if (repo && repo !== true) {
      if (!targets.some((x) => x.repo === repo)) throw err(CODE, `${forTerminal(repo)} is not a registered repo`, '`yad repo list` shows them');
      throw err(CODE, `${epic} is not seeded on the Product yet, so it names no code repo`, first);
    }
    return Object.assign([product], { unseeded: true });
  }
  if (!noStory(story)) {
    const wanted = storyRepos(product.main, epic, story, all, forRemove);
    const code = targets.filter((t) => t.repo);
    if (repo && repo !== true) {
      const t = code.find((x) => x.repo === repo);
      if (!t) throw err(CODE, `${forTerminal(repo)} is not a registered repo`, '`yad repo list` shows them');
      if (!forRemove && !wanted.includes(repo)) throw err(CODE, `${forTerminal(repo)} is not one of ${story}'s repos (${wanted.map(forTerminal).join(', ') || 'none'})`, `add it to the story's \`repos:\`, or pass one it names`);
      return [t];
    }
    if (forRemove) return code;
    const picked = code.filter((t) => wanted.includes(t.repo));
    if (!picked.length) throw err(CODE, `${story} names no registered code repo (repos: ${wanted.map(forTerminal).join(', ') || 'none'})`, 'register the repo with `yad repo add`, or fix the story\'s `repos:`');
    return picked;
  }
  if (repo && repo !== true) {
    const t = targets.find((x) => x.repo === repo);
    if (!t) throw err(CODE, `${forTerminal(repo)} is not a registered repo`, '`yad repo list` shows them');
    return [t];
  }
  if (!all) return [product];
  const wanted = epicRepos(product.main, epic);
  return [product, ...targets.filter((t) => t.repo && wanted.includes(t.repo))];
}

// ---- the commands ----------------------------------------------------------------------------------

// A registered folder yad runs no git in, said the same way by every command (#217).
const refusedLine = (t) => `${forTerminal(t.repo)} (${t.shownPath}): ${t.refused} — yad runs no git there`;
const REFUSED_HINT = 'fix its path in .sdlc/repos.json, or move the folder aside and clone it with `yad repo clone`';
const refusedRow = (t) => ({ repo: t.repo, path: t.shownPath, why: t.refused });

export async function runWorktreeAdd(productRoot, { epic, story = null, repo = null, all = false, dryRun = false, today = null } = {}) {
  const targets = pickTargets(productRoot, epic, { repo, all, story });
  const unseeded = targets.unseeded === true;
  // Said before anything is made, so a mistyped epic id is plain to see (the refusal used to be its only guard).
  if (unseeded) info(`${epic} is not seeded on the Product yet (read in ${forTerminal(targets[0].main)}): only the Product's worktree is made — seed it in that worktree (\`yad epic new\`, or the analysis step); its code repos' worktrees come once the epic names them (\`yad worktree add ${epic} --all\` then). If it is already seeded and merged, pull that checkout and run this again`);
  story = noStory(story) ? null : story;
  const plans = [];
  // Every target is checked — and fetched — before any worktree is made, so a refusal makes nothing.
  for (const t of targets) {
    const name = t.repo ?? 'the Product';
    if (t.refused) throw err(CODE, refusedLine(t), REFUSED_HINT);
    if (t.missing) throw err(CODE, `${forTerminal(t.repo)} is not cloned here (${forTerminal(t.main)})`, `\`yad repo clone ${forTerminal(t.repo)}\` fetches it`);
    const mine = yadWorktrees(t.main).find((w) => w.epic === epic && sameStory(w, story) && (w.repo ?? null) === t.repo);
    const where = worktreePath(t.main, epic, story);
    const plan = planAdd({
      main: t.main, epic, story, repo: t.repo, nested: !!t.nested, mainIsLinked: !!linkedGitDir(t.main),
      hasOrigin: git(t.main, 'remote', 'get-url', 'origin').ok, pathTaken: fs.existsSync(where),
      existing: mine ? { path: mine.path, missing: mine.missing } : null,
    });
    if (plan.refuse) throw err(CODE, plan.refuse.message, plan.refuse.hint);
    const branch = t.defaultBranch || resolveDefaultBranch((...a) => git(t.main, ...a), {});
    const hooks = t.repo && !plan.skip ? hooksLink(t.main) : null;
    const links = t.repo && !plan.skip ? [...nodeModulesLinks(t.main), ...(hooks ? [hooks] : [])] : [];
    plans.push({ ...t, name, path: plan.path, skip: plan.skip, branch, links, hooks });
  }
  if (dryRun) {
    for (const p of plans) info(p.skip ? `${p.name}: ${p.path} is already there` : `would add ${p.path} for ${p.name}, detached at origin/${p.branch}${p.links.length ? `, linking ${p.links.join(', ')}` : ''}`);
    return { epic, story, dryRun: true, ...(unseeded ? { seeded: false } : {}), worktrees: plans.map((p) => ({ repo: p.repo, path: p.path, base: p.branch, links: p.links, added: false, existing: p.skip })) };
  }
  for (const p of plans.filter((x) => !x.skip)) {
    if (!git(p.main, 'fetch', '--quiet', 'origin', `+refs/heads/${p.branch}:refs/remotes/origin/${p.branch}`).ok) {
      throw err(CODE, `could not fetch ${p.branch} for ${p.name}`, `check the network and your login, and that ${p.branch} is its default branch — nothing was made`);
    }
  }
  const by = git(plans[0].main, 'config', 'user.name').stdout || null;
  const done = [];
  const made = [];
  try {
    for (const p of plans) {
      if (p.skip) {
        info(`${p.name}: ${p.path} is already there`);
        done.push({ repo: p.repo, path: p.path, base: p.branch, links: [], added: false, existing: true });
        continue;
      }
      const added = git(p.main, 'worktree', 'add', '--detach', p.path, `origin/${p.branch}`);
      // git keeps a worktree whose post-checkout hook failed, and still fails: that one is taken back too.
      if (!added.ok && sameDir(commonDirOf(linkedGitDir(p.path) || ''), path.join(p.main, '.git'))) made.push(p);
      if (!added.ok) throw err(CODE, `git could not add ${p.path}: ${added.stderr || added.stdout}`, 'fix what git says, then run this again — the worktrees this run made were taken back');
      made.push(p);
      const linked = linkFromMain(p);
      // An epic's record is written exactly as before (no `story` key); a story's names its epic and the story.
      writeJSON(path.join(linkedGitDir(p.path), WORKTREE_RECORD), { epic, ...(story ? { story } : {}), repo: p.repo, base: p.branch, created: today, by, links: linked });
      done.push({ repo: p.repo, path: p.path, base: p.branch, links: linked, added: true, existing: false });
    }
  } catch (e) {
    // Take back what this run made, so a re-run starts clean: each is fresh, holding only checked-out files.
    // Only the links yad made (`p.linked`, filled as each is made): a planned path can hold a symlink git
    // tracks at origin/<default>. Every planned path's exclude pair, though — only yad's marked pairs go.
    for (const p of made.reverse()) {
      for (const rel of p.linked || []) {
        const at = path.join(p.path, rel);
        try { if (isLinkTo(at)) fs.unlinkSync(at); } catch (u) { warn(`could not unlink ${at}: ${u.message}`); }
      }
      if (git(p.main, 'worktree', 'remove', p.path).ok) dropExcludeLines(p.main, p.links);
      else warn(`could not take back ${p.path} — remove it with \`git worktree remove ${p.path}\``);
    }
    throw e;
  }
  for (const p of made) {
    ok(`${p.name}: ${p.path} (detached at origin/${p.branch})`);
    const modules = p.linked.filter((rel) => rel !== p.hooks);
    if (modules.length) warn(`${p.name}: ${modules.join(', ')} ${modules.length > 1 ? 'are links' : 'is a link'} to the main checkout's — do not \`npm install\` in the worktree, or delete the link first`);
    if (p.hooks && p.linked.includes(p.hooks)) info(`${p.name}: ${forTerminal(p.hooks)} (git's core.hooksPath) is a link to the main checkout's hooks folder`);
    const dead = p.repo ? deadHooks(p) : null;
    if (dead) warn(`${p.name}: its git hooks will not run in the worktree — git's core.hooksPath (${forTerminal(dead.hooksPath)}) is not there; ${dead.fix}`);
    else if (p.repo && (fs.existsSync(path.join(p.main, '.husky')) || hooksPathOf(p.main))) {
      info(`${p.name}: its git hooks run in the worktree too — a hook that rewrites files adds them to your commits`);
    }
  }
  if (made.length) hand(`open each agent's session IN its worktree folder (the capture hook watches the folder the session started in), then make the step's usual branch there`);
  return { epic, story, dryRun: false, ...(unseeded ? { seeded: false } : {}), worktrees: done };
}

// Link each planned folder (node_modules, and the hooks folder: `p.hooks`) into the new worktree. A
// `node_modules/` ignore line matches folders only, a `.gitignore` inside the hooks folder is not read
// through a link, and git sees a link as a file — so a link it would not ignore is excluded in the repo's
// own `info/exclude` (local, never committed), or taken back: it must never be staged by a `git add -A`.
// `p.linked` holds each link the moment it is made, so a rollback takes back exactly yad's own. Never throws.
function linkFromMain(p) {
  const linked = (p.linked = []);
  for (const rel of p.links) {
    const dst = path.join(p.path, rel);
    if (fs.existsSync(dst) || isLinkTo(dst)) continue;
    // Made only in a real folder of the worktree: a tracked link on the way would put it somewhere else.
    if (rel === p.hooks) {
      let real = false;
      try { real = fs.lstatSync(path.dirname(dst)).isDirectory() && fs.realpathSync.native(path.dirname(dst)) === path.join(fs.realpathSync.native(p.path), path.posix.dirname(rel)); } catch { /* missing */ }
      if (!real) { warn(`${p.name}: ${forTerminal(rel)} was not linked — its parent folder is missing or is not a plain folder of the worktree`); continue; }
    }
    try { fs.symlinkSync(path.join(p.main, rel), dst, process.platform === 'win32' ? 'junction' : 'dir'); } catch (e) { warn(`could not link ${rel}: ${e.message}`); continue; }
    linked.push(rel);
    if (!git(p.path, 'check-ignore', '-q', '--', rel).ok) {
      const file = excludeFile(p.path);
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const had = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        if (!had.split(/\r?\n/).includes(`/${rel}`)) fs.appendFileSync(file, `${had && !had.endsWith('\n') ? '\n' : ''}${rel === p.hooks ? HOOKS_MARK : EXCLUDE_MARK}\n/${rel}\n`);
      } catch { /* checked below */ }
      if (!git(p.path, 'check-ignore', '-q', '--', rel).ok) {
        try { fs.unlinkSync(dst); } catch (e) { warn(`${p.name}: could not take back the link ${dst}: ${e.message} — delete it before any \`git add -A\``); continue; }
        linked.pop();
        warn(`${p.name}: ${forTerminal(rel)} was not linked — git would not ignore the link, so a \`git add -A\` would commit it`);
      }
    }
  }
  return linked;
}

// `info/exclude` is a common-dir file: the main checkout and every worktree of the repo share it.
const EXCLUDE_MARK = '# yad worktree (#115): the node_modules link';
const HOOKS_MARK = '# yad worktree (#619): the git hooks link';
const MARKS = new Set([EXCLUDE_MARK, HOOKS_MARK]);
const excludeFile = (dir) => path.resolve(dir, git(dir, 'rev-parse', '--git-path', 'info/exclude').stdout || '.git/info/exclude');
// After a worktree is gone: drop yad's own pair (the mark, then `/<rel>`) for each link no other yad
// worktree of the repo still has — another epic's link must stay unstageable. Only a pair under yad's mark
// goes; a line the person wrote stays.
export function dropExcludeLines(main, rels) {
  const kept = new Set(yadWorktrees(main).flatMap((w) => (Array.isArray(w.links) ? w.links : [])));
  const gone = new Set(rels.filter((rel) => !kept.has(rel)).map((rel) => `/${rel}`));
  if (!gone.size) return;
  const file = excludeFile(main);
  let lines;
  try { lines = fs.readFileSync(file, 'utf8').split('\n'); } catch { return; }
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (MARKS.has(lines[i].replace(/\r$/, '')) && gone.has((lines[i + 1] ?? '').replace(/\r$/, ''))) { i++; continue; }
    out.push(lines[i]);
  }
  if (out.length === lines.length) return;
  try { fs.writeFileSync(file, out.join('\n')); } catch (e) { warn(`could not tidy ${file}: ${e.message} — yad's lines there are harmless`); }
}

export async function runWorktreeList(productRoot, { epic = null } = {}) {
  const rows = [];
  const skipped = [];
  for (const t of targetsOf(productRoot)) {
    if (t.refused) { skipped.push(refusedRow(t)); continue; }
    if (t.missing) continue;
    for (const w of yadWorktrees(t.main)) {
      if (epic && w.epic !== epic) continue;
      const s = stateOf(w);
      rows.push({ epic: w.epic, story: w.story ?? null, repo: w.repo ?? null, path: w.path, branch: s.branch, changes: s.changes.length, unpushed: s.unpushed, locked: w.locked !== false, missing: w.missing });
    }
  }
  if (!rows.length) info(epic ? `no yad worktrees for ${epic}` : 'no yad worktrees');
  for (const r of rows) {
    const bits = [r.branch ? `on ${r.branch}` : 'detached'];
    if (r.missing) bits.push('folder gone');
    if (r.changes) bits.push(`${r.changes} changed`);
    if (r.unpushed) bits.push(`${r.unpushed} unpushed`);
    if (r.locked) bits.push('locked');
    info(`${r.epic}  ${r.story ? `${r.story}  ` : ''}${r.repo ?? 'Product'}  ${r.path}  (${bits.join(', ')})`);
  }
  for (const s of skipped) warn(`${forTerminal(s.repo)} (${s.path}): ${s.why} — yad runs no git there, so its worktrees are not listed`);
  return { worktrees: rows, ...(skipped.length ? { skipped } : {}) };
}

export async function runWorktreeRemove(productRoot, { epic, story = null, repo = null, all = false, cwd = process.cwd() } = {}) {
  // --all: every checkout's worktree for the epic, also one of a repo the epic no longer names. A story:
  // that story's worktree in every code repo (or the one --repo names); without one, never a story's.
  const picked = pickTargets(productRoot, epic, { repo, all, story, forRemove: true });
  story = noStory(story) ? null : story;
  const targets = all ? targetsOf(productRoot) : picked;
  const named = repo && repo !== true ? picked[0] : null;
  if (named?.refused) throw err(CODE, refusedLine(named), REFUSED_HINT);
  const found = [];
  const skipped = [];
  for (const t of targets) {
    if (t.refused) { skipped.push(refusedRow(t)); continue; }
    if (t.missing) continue;
    const w = yadWorktrees(t.main).find((x) => x.epic === epic && sameStory(x, story) && (x.repo ?? null) === t.repo);
    if (w) found.push({ t, w });
  }
  for (const s of skipped) warn(`${forTerminal(s.repo)} (${s.path}): ${s.why} — yad runs no git there, so it was left alone`);
  if (!found.length) throw err(CODE, `no yad worktree for ${story || epic}${repo && repo !== true ? ` in ${repo}` : ''}`, '`yad worktree list` shows them');
  // Every one is checked before any is removed: with --all, one refusal removes nothing.
  const refused = [];
  for (const f of found) {
    const s = stateOf(f.w, { ignored: true });
    const inside = !f.w.missing && within(cwd, f.w.path);
    const why = planRemove({ path: f.w.path, missing: f.w.missing, inside, locked: f.w.locked, busy: s.busy, changes: s.changes, unpushed: s.unpushed, readable: s.readable, product: f.t.repo === null });
    if (why.length) refused.push({ repo: f.t.repo, path: f.w.path, why });
    f.ignored = s.ignored;
  }
  if (refused.length) {
    for (const r of refused) for (const y of r.why) warn(`${r.repo ?? 'Product'}: ${r.path} — ${y.reason}; ${y.fix}`);
    throw err(CODE, `${story || epic}'s worktree${found.length > 1 ? 's were' : ' was'} not removed: ${refused.length} still hold${refused.length === 1 ? 's' : ''} work`, 'fix what is listed above, then run this again — nothing was removed');
  }
  const removed = [];
  for (const f of found) {
    // Files git ignores (an .env, build output) go with the folder, as `git worktree remove` does: said first.
    if (f.ignored?.length) warn(`${f.t.repo ?? 'Product'}: removed with it, as git ignores them: ${f.ignored.slice(0, 8).join(', ')}${f.ignored.length > 8 ? ', …' : ''}`);
    const links = (Array.isArray(f.w.links) ? f.w.links : []).filter((rel) => isLinkTo(path.join(f.w.path, rel)));
    for (const rel of links) fs.unlinkSync(path.join(f.w.path, rel)); // the link only — never what it points at
    const r = git(f.t.main, 'worktree', 'remove', f.w.path);
    if (!r.ok) {
      for (const rel of links) { try { fs.symlinkSync(path.join(f.t.main, rel), path.join(f.w.path, rel), process.platform === 'win32' ? 'junction' : 'dir'); } catch { /* said below */ } }
      throw err(CODE, `git could not remove ${f.w.path}: ${r.stderr || r.stdout}`, `fix what git says, then run this again${removed.length ? ` (already removed: ${removed.map((x) => x.path).join(', ')})` : ''}`);
    }
    dropExcludeLines(f.t.main, Array.isArray(f.w.links) ? f.w.links : []); // also a link the person deleted
    ok(`removed ${f.w.path}`);
    removed.push({ repo: f.t.repo, path: f.w.path, story });
  }
  return { epic, story, removed, ...(skipped.length ? { skipped } : {}) };
}
