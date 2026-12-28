// `yad hook ledger-guard` — the harness-side half of the ledger rule (#171).
//
// In verified mode the gate ledger is CI-owned: `templates/checks/ledger-guard.sh` rejects any non-bot
// commit that changes `epics/*/.sdlc/{state,approvals,comments,product-prs,hub-prs}.json` or `epics/*/reviews/*.md`.
// That gate is the authority, but it only speaks at CI time — an agent that hand-edits `state.json`
// learns twenty minutes later, from a failed pipeline with nothing connecting cause to effect. This
// hook says the same thing at the moment of the edit, and names the command that owns the transition.
//
// HARNESS-AGNOSTIC CONTRACT — the reason this is a `yad` subcommand and not Claude-Code-shaped code:
//   stdin   a harness tool-call payload as JSON (optional; `--path <p>` works instead)
//   exit 0  allow
//   exit 2  deny — the reason is on stderr, for the agent to read
// Claude Code's `PreToolUse` protocol is exactly that — exit 2 blocks the call and feeds stderr back
// to the model — so `hooks/ledger-guard.mjs` wires it with no adapter logic.
//
// Cursor's `preToolUse` is NOT that. It is a permission hook: it wants a JSON verdict on stdout and
// treats an empty or off-schema answer as a refusal, so the contract above would block every write.
// `--format cursor` below answers in that protocol instead, and `hooks/ledger-guard-cursor.mjs` is
// what Cursor's entry points at. Check which kind a harness is before wiring a new one.
//
// FAIL-OPEN, deliberately. No Product, unreadable config, an unparseable payload, no git — every one of
// those ALLOWS, with a note on stderr. This is a local guardrail, and one that failed closed would
// brick an agent's ability to edit anything the moment a config went sideways. The asymmetry is the
// design: `ledger-guard` in CI fails closed and is what actually protects the ledger.
import { spawnSync } from 'node:child_process';
import { setTimeout, clearTimeout } from 'node:timers';
import { Worker } from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { note, readJSON, run } from './lib.mjs';
import { isVerifiedLedger, mirrorDrift, productConfigPath, HOOK_PROJECT_DIR_ENVS, PROJECT_FILES } from './manifest.mjs';
import { DISCOVERY_EPIC, FOUNDATION_DIR, FOUNDATION_EPIC } from './epic-state.mjs';
import { payloadCommand, isCursorPayload, JUDGE_BUDGET_MS, isAutopilotTokenPath, shellParts } from './agent-guard.mjs';
import { STOP_FILE, stopState } from './auto/lock.mjs';
import { isSecretFile, pathRules, ruleById } from './auto/stops.mjs';
import { goalIdOk, runIdOk } from './auto/record.mjs';
import { findProduct, gitTopOf, hasProduct, readWorkspace, registeredRepoHolding, codeWorktreeOf, linkedRepoWorktreeOf, epicProductWorktree, WORKSPACE_FILE } from './find-product.mjs';
import { linkedGitDir, commonDirOf } from './worktree-record.mjs';

// The CI-owned files, exactly as `templates/checks/ledger-guard.sh` lists them. NOT `contract-lock.json`
// (artifact-side: the architect commits it with the architecture) and NOT `change.json` — both are a
// human's to write, and both are exempt in the gate too.
// Both names of the PR ledger: it was renamed `hub-prs.json` -> `product-prs.json` and the engine
// writes both for one major, so refusing only one would leave the other hand-editable.
const LEDGER_FILES = new Set(['state.json', 'approvals.json', 'comments.json', 'product-prs.json', 'hub-prs.json']);

// `epics/<epic>/.sdlc/<ledger>.json` or `epics/<epic>/reviews/<name>.md` → { epic, rel }; else null.
// Takes a Product-relative POSIX path.
//
// Depth is matched the way the CI gate matches it, not more strictly. Its arms are bash `case`
// globs — `epics/*/.sdlc/state.json` — and a bash glob's `*` spans `/`, so the gate ALSO rejects
// `epics/EP-a/nested/.sdlc/state.json`. Requiring exactly four segments here would have let a path
// through locally that CI blocks, in a guard whose whole claim is that its scope is the gate's.
// The slug is the second segment either way (the gate's `${f#epics/}` / `${_slug%%/*}`).
//
// The Foundation (E75) is the same rule in its own folder: `foundation/.sdlc/<ledger>.json` and
// `foundation/reviews/*.md`, under the fixed id `EP-foundation`. The gate's arms for it are globs of the
// same depth-blind kind, so the same depth-blind match is used here.
//
// The Product index (E19) is the one protected path outside an epic: `.sdlc/index.json`, exactly, and
// nothing else at the Product root (product.json, hub.json, repos.json are a person's to edit). It belongs
// to no epic and is never a seed, so it is returned with `epic: null` and no carve-out applies.
export const INDEX_REL = '.sdlc/index.json';
export function protectedLedgerPath(rel) {
  if (rel === INDEX_REL) return { epic: null, rel, kind: 'index' };
  const ledgers = [...LEDGER_FILES].map((f) => f.replace('.', '\\.')).join('|');
  const classify = (epic) => {
    if (new RegExp(`/\\.sdlc/(?:${ledgers})$`).test(rel)) return { epic, rel, kind: 'state' };
    if (/\/reviews\/.*\.md$/.test(rel)) return { epic, rel, kind: 'review' };
    return null;
  };
  if (rel.startsWith(`${FOUNDATION_DIR}/`)) return classify(FOUNDATION_EPIC);
  if (!rel.startsWith('epics/')) return null;
  const epic = rel.slice('epics/'.length).split('/')[0];
  if (!epic || epic === '.' || epic === '..') return null;
  return classify(epic);
}

// Every path a tool call would write.
//
// The named keys are Claude Code's, and they are checked first because they are documented and exact:
// `file_path` (Edit/Write), `notebook_path` (NotebookEdit), `path`, and a `MultiEdit`-style `edits[]`
// array of `file_path`.
//
// THE SHAPE RULE EXISTS BECAUSE THE SECOND HARNESS DOES NOT DOCUMENT ITS KEYS (E11). Cursor publishes
// the payload envelope — `tool_name`, `tool_input`, `cwd` — but not what `tool_input` is called
// inside for Write, Edit or Delete. Inventing a name from memory would produce the worst outcome this
// hook has: an entry wired, reported healthy by `yad doctor`, reading a key that does not exist,
// finding no path, and allowing every ledger edit. So instead of guessing a vendor's spelling, any
// key whose NAME ends in `path`, `file`, `paths` or `files` (in snake_case or camelCase) is read as
// one — a structural rule, which `target_file`, `filePath` and `file_path` all satisfy without this
// code having to know which harness sent them.
//
// It matches on the KEY, never on the value. A rule that scanned `tool_input`'s values for anything
// shaped like `epics/…/state.json` would refuse an ordinary edit to a document that merely QUOTES a
// ledger path — and a false deny is far worse here than a miss, because the whole design fails open
// on purpose and CI is what fails closed.
//
// An unrecognised payload still yields nothing, which allows — see the fail-open note above.
// A key is path-shaped when one of its WORDS is. Splitting on `_` and on camelCase humps is what
// makes `target_file`, `filePath`, `notebook_path` and `dest_path` all match while `profile` does not
// — `profile` is one word, and that word is not in the set. Matching a bare suffix instead would
// claim it, and a false path is a false DENY, which is the worse error in a guard that fails open by
// design. `filename`/`filepath` are single words, so they are in the set in their own right.
const PATH_WORDS = new Set(['file', 'files', 'filename', 'filenames', 'filepath', 'filepaths', 'path', 'paths', 'dest', 'destination']);

// `uri` and `url` are deliberately NOT path words — a `url` is usually somewhere to fetch, and
// claiming one as a file would be a false path, which is a false DENY. But a `file://` URL is
// unambiguously a local file, and some editors send exactly that. So those keys are read only when
// the VALUE says it is a file, and the scheme is stripped so the rest of the guard sees a path.
// `decodeURIComponent` because a URL escapes the spaces and other characters a real path may hold.
const LOCATOR_WORDS = new Set(['uri', 'url', 'uris', 'urls']);
const FILE_URL = /^file:\/\//i;
const fileUrlToPath = (value) => {
  if (!FILE_URL.test(value)) return null;
  try { return fileURLToPath(value); } catch { return null; }
};
const keyWords = (key) => String(key).split(/[_\-\s]+|(?=[A-Z])/).map((w) => w.toLowerCase()).filter(Boolean);
const isPathKey = (key) => keyWords(key).some((w) => PATH_WORDS.has(w));
const isLocatorKey = (key) => keyWords(key).some((w) => LOCATOR_WORDS.has(w));

// Walk the tool input for path-shaped keys, a bounded distance down. Harnesses nest: an `args` or
// `parameters` wrapper, a `files: [{ path, content }]` batch. A top-level-only scan missed all of it
// and allowed the edit, which is the failure this rule exists to avoid. The depth cap keeps a
// pathological payload from costing anything — this runs inside the agent's tool loop, on every call.
const MAX_PAYLOAD_DEPTH = 4;

function pathsFromInput(input, out, depth = 0) {
  if (!input || typeof input !== 'object' || depth > MAX_PAYLOAD_DEPTH) return;
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'string') {
      if (!value) continue;
      if (isPathKey(key)) out.push(value);
      else if (isLocatorKey(key)) { const p = fileUrlToPath(value); if (p) out.push(p); }
      continue;
    }
    if (Array.isArray(value)) {
      for (const v of value) {
        // A string in a path-shaped list (`paths`, `files`) is a path; an object in ANY list may hold
        // one under a key of its own, which is the `files: [{ path }]` batch shape.
        if (typeof v === 'string') {
          if (!v) continue;
          if (isPathKey(key)) out.push(v);
          else if (isLocatorKey(key)) { const p = fileUrlToPath(v); if (p) out.push(p); }
          continue;
        }
        pathsFromInput(v, out, depth + 1);
      }
      continue;
    }
    pathsFromInput(value, out, depth + 1);
  }
}

export function payloadPaths(payload) {
  const out = [];
  const input = payload?.tool_input;
  if (!input || typeof input !== 'object') return out;
  // One walk. Claude's documented `file_path` / `notebook_path` / `path`, and its `edits[]` array,
  // are all path-shaped keys under the rule above, so naming them separately would only be a second
  // list to forget to update.
  pathsFromInput(input, out);
  return [...new Set(out)];
}

// The Product a path belongs to: the nearest ancestor holding `.sdlc/product.json` or `.sdlc/hub.json`.
//
// Resolved from the PATH, never from the session. The documented layout puts code repos BESIDE the
// Product (`project/{product,backend,mobile}` — see `insideWorkspace` in setup.mjs), so a session opened
// at the workspace has no `hub.json` under its root, and a session-rooted lookup would find nothing
// and silently allow a mutation inside `project/product/epics/…` — the multi-repo, parallel-agent
// setup this hook was reported from.
export function productRootFor(abs) {
  let dir = path.dirname(path.resolve(abs));
  for (;;) {
    if (fs.existsSync(productConfigPath(dir))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// Where a RELATIVE path in the payload is anchored. Only used to make such a path absolute, so the
// Product walk-up above has somewhere to start.
//
// Every harness's project-root variable is tried, in the order the adapters declare them, before
// anything is guessed (E11).
//
// A correction worth keeping, because the obvious reasoning is wrong: Cursor's docs say it also
// exports `CLAUDE_PROJECT_DIR`, as a deliberate compatibility alias for `CURSOR_PROJECT_DIR`. So
// "reading only Claude Code's variable" did NOT leave Cursor falling through — both names are set
// there and point at the same directory, which is also why first-wins ordering is safe rather than
// merely untested. The real gap this order closes is a harness that sets neither, and the case below
// it: no variable at all, where the git toplevel used to win over the process cwd.
//
// `env` is a parameter precisely so a test can pin each branch without setting real environment
// variables.
export function baseDirFor(env = process.env, runner = run, payloadCwd = null) {
  for (const name of HOOK_PROJECT_DIR_ENVS) {
    if (env[name]) return env[name];
  }
  // The harness's own working directory for this tool call, when the payload carries one. It is the
  // directory a relative path in that same payload is relative TO, so it beats any guess.
  if (typeof payloadCwd === 'string' && payloadCwd) return payloadCwd;
  // `process.cwd()` BEFORE the git toplevel, which is the opposite of the old order and fixes a real
  // miss: the documented layout puts the Product in a subdirectory of its repo, so the toplevel is the
  // repo, `productRootFor` walks up from there, finds no `hub.json`, and ALLOWS a ledger edit it must
  // refuse. Anchoring too deep still tends to resolve into the Product and deny; anchoring too
  // shallow misses entirely, so the shallower guess goes last.
  if (process.cwd()) return process.cwd();
  const top = runner('git', ['rev-parse', '--show-toplevel']);
  return top.ok && top.stdout ? top.stdout : process.cwd();
}

// Case-folded, exactly as the CI gate folds (`tr '[:upper:]' '[:lower:]'`).
const fold = (s) => s.toLowerCase();

// The base ref, resolved in the CI gate's own order: `origin/<default_branch>`, then the remote's
// published default, then `origin/main`. Returns null when none resolves.
//
// ORIGIN refs only — never a bare local branch. A local trunk is whatever the developer last pulled,
// and `git fetch` never fast-forwards it, so probing `main` would report an epic whose review PR has
// already merged as absent from the base and wave a real mutation straight through. That is the
// stale-clone case, and it is the common one, not an edge.
export function resolveHookBase(productRoot, productConfig, runner = run) {
  const cfg = productConfig?.default_branch || '';
  const head = runner('git', ['-C', productRoot, 'symbolic-ref', '--short', '--quiet', 'refs/remotes/origin/HEAD']);
  for (const base of [cfg ? `origin/${cfg}` : '', head.ok ? head.stdout : '', 'origin/main']) {
    if (!base || base === 'origin/') continue;
    if (runner('git', ['-C', productRoot, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`]).ok) return base;
  }
  return null;
}

// Every epic whose ledger is already on the base ref, case-folded. The #162 carve-out, mirrored from
// the gate's `is_seeding`: no CI path can CREATE a ledger (`gate ci` only advances an existing chain,
// at merge, on the default branch), so a brand-new epic's seed is legitimately a human's write and
// rides the first review PR/MR. Mutating a ledger that is already on the base is what only the bot
// may do.
//
// Read with `ls-tree` from the Product, never with a `<rev>:<path>` probe: a rev:path spec is always
// resolved from the repository TOP LEVEL and `-C` does not re-anchor it, so a Product sitting in a
// subdirectory of its repo (a monorepo, or a workspace that is itself a repo) would miss on every
// probe and the guard would allow everything, silently. `ls-tree` run with `-C productRoot` takes a
// cwd-relative pathspec and prints cwd-relative paths, so both halves stay Product-relative.
//
// Slugs are FOLDED because the gate folds them: on a case-insensitive filesystem `epics/ep-x/…` and
// `epics/EP-X/…` are the same file, so a byte-exact compare lets a mutation be laundered as a
// creation — the vector the gate's own header names.
//
// null means the base could not be read at all — "unknown", which ALLOWS. The working tree cannot
// stand in for the base ref: a seed writes `state.json` first, so using that as proof would deny
// every remaining file of the same seed.
export function seededSlugs(productRoot, productConfig, runner = run) {
  const base = resolveHookBase(productRoot, productConfig, runner);
  if (!base) return null;
  const tree = runner('git', [
    '-C', productRoot, '-c', 'core.quotePath=false', 'ls-tree', '-r', '--name-only', '-z', base, '--', 'epics', FOUNDATION_DIR,
  ]);
  if (!tree.ok) return null;
  const slugs = new Set();
  for (const p of tree.stdout.split('\0')) {
    const m = /^epics\/([^/]+)\/\.sdlc\/state\.json$/.exec(p);
    if (m) slugs.add(fold(m[1]));
    if (p === `${FOUNDATION_DIR}/.sdlc/state.json`) slugs.add(fold(FOUNDATION_EPIC));   // E75
  }
  // One product level: with the old spelling on base, a Foundation ledger replaces a CI-owned one
  // rather than creating something new — the same rule the CI gate applies.
  if (slugs.has(fold(DISCOVERY_EPIC))) slugs.add(fold(FOUNDATION_EPIC));
  else if (slugs.has(fold(FOUNDATION_EPIC))) slugs.add(fold(DISCOVERY_EPIC));   // the mirror
  return slugs;
}


// The door, as the AGENT is told it (E49). Committing past the guard is a person's decision, so the
// agent is told the command exists and that it is not the agent's to run. The commit refusal names the
// same command to the person (`commitDenyMessage`) — change the two together.
const PERSON_DOOR = [
  'If a person decides this change must land anyway, they commit it with',
  '`yad commit --manual --reason "<why>"` — their call, not the agent\'s. The check on the pull request',
  'still fails it.',
  '',
];

// The settings a guard decision reads. Non-strict on purpose: a hub.json that does not parse is a real
// problem, but refusing every edit in the repo is not this hook's way of reporting it (`yad doctor`
// says so properly).
//
// E122: when `product.json` and `hub.json` say different things, every other command refuses; the hook
// cannot — it runs inside the agent's tool loop — so it GUARDS: the Product is verified when EITHER copy
// says so. A drift must never disarm the guard; the worst it can do is refuse an edit a local Product
// would have allowed, and the message then says why and what ends it.
export function guardConfig(productRoot) {
  const product = path.join(productRoot, PROJECT_FILES.productConfig);
  const legacy = path.join(productRoot, PROJECT_FILES.productConfigLegacy);
  if (!mirrorDrift(product, legacy)) return { productConfig: readJSON(productConfigPath(productRoot), null), drift: false };
  const both = [readJSON(product, null), readJSON(legacy, null)];
  return { productConfig: both.find(isVerifiedLedger) ?? both[0], drift: true };
}

const driftLine = (productRoot) =>
  `note: ${path.join(productRoot, PROJECT_FILES.productConfig)} and ${PROJECT_FILES.productConfigLegacy} say different things, and one of them is verified, so this edit is guarded — run \`yad migrate --apply --keep product\` (or \`--keep hub\`) to choose the copy to keep`;

// What the agent is told when the edit is refused. Names the command that owns each transition —
// the whole point of #171 was that the ledger write had no command behind it.
export function denyMessage({ epic, rel, productRoot }) {
  return [
    `[yad] Blocked: ${rel} is CI-owned gate state.`,
    '',
    'This Product runs in verified mode, where CI is the sole writer of the gate ledger. The `ledger-guard`',
    'check on the review PR/MR rejects any non-bot commit that changes it, so this edit would fail that',
    'check and have to be reverted.',
    '',
    'Use the command that owns the transition instead:',
    `  author step done → review opened   yad gate open ${epic} <artifact>`,
    '  the full advance at merge          CI runs `yad gate ci --merged` — nothing to do locally',
    `  a genuinely broken ledger          yad gate repair ${epic} --push`,
    '                                     (it pushes to the default branch: an AI agent asks the person first)',
    `  an approved step to change         yad gate reopen ${epic} <step> --reason "<why>" --push`,
    '                                     (the person\'s: an AI agent hands it to them, `!` in front in Claude Code)',
    '',
    'Commit the ARTIFACT only (the .md you authored) and hand off to `yad-review-gate`; the ledger',
    'follows on merge.',
    '',
    ...PERSON_DOOR,
    `product: ${productRoot}   ·   a person can skip this hook for one command: YAD_HOOK_DISABLE=1`,
  ].join('\n');
}

// The index is derived — the hint is to read it, or rebuild it the one way that can be committed.
export function indexDenyMessage({ rel, productRoot }) {
  return [
    `[yad] Blocked: ${rel} is the Product index — derived from every work item's files, and CI-owned here.`,
    '',
    'This Product runs in verified mode. CI rebuilds the index in the same commit that records a merged',
    'review, and the `ledger-guard` check rejects any other commit that changes it.',
    '',
    'To read it as the files say it is now:   yad index --json',
    'To see whether the committed one is behind:   yad doctor',
    '',
    ...PERSON_DOOR,
    `product: ${productRoot}   ·   a person can skip this hook for one command: YAD_HOOK_DISABLE=1`,
  ].join('\n');
}

// A Windows path some harnesses send in URL form: `/c:/Users/…`. Cursor has been reported sending exactly
// that, and `path.resolve` reads it as `C:\c:\Users\…` — a path under no Product, so a ledger edit would
// be allowed. The leading slash before a drive letter is dropped on Windows; everywhere else a path is
// left as it came (E113).
export const windowsPath = (p, platform = process.platform) => (platform === 'win32' && /^\/[A-Za-z]:[\\/]/.test(p) ? p.slice(1) : p);

// The decision, with git injectable so the tests can drive every branch. Returns
// `{ allow: true }` or `{ allow: false, message, epic, rel }`.
//
// `all` keeps going after the first refused path and returns every one of them in `hits` (E48). An
// agent's tool call writes one file, so the first is the answer; a commit carries many, and a message
// naming only the first would send the person round the refuse-unstage-retry loop once per file.
// The message is then the caller's to build — `{ allow: false, hits }` with no `message`.
export function ledgerGuardDecision(paths, { env = process.env, runner = run, payloadCwd = null, all = false } = {}) {
  if (env.YAD_HOOK_DISABLE) return { allow: true, skipped: 'YAD_HOOK_DISABLE' };
  if (!paths.length) return { allow: true };
  const base = baseDirFor(env, runner, payloadCwd);
  // One `ls-tree` per Product, not one per candidate path: a MultiEdit carries many paths and this runs
  // inside the agent's tool loop.
  const seededByProduct = new Map();
  const hits = [];
  for (const candidate of paths) {
    const abs = path.resolve(base, windowsPath(candidate));
    const productRoot = productRootFor(abs);
    if (!productRoot) continue;
    const { productConfig, drift } = guardConfig(productRoot);
    if (!isVerifiedLedger(productConfig)) continue;
    const rel = path.relative(productRoot, abs).split(path.sep).join('/');
    const hit = protectedLedgerPath(rel);
    if (!hit) continue;
    if (hit.kind !== 'index') {
      if (!seededByProduct.has(productRoot)) seededByProduct.set(productRoot, seededSlugs(productRoot, productConfig, runner));
      const seeded = seededByProduct.get(productRoot);
      if (seeded === null) continue;                      // base unreadable — unknown allows
      if (!seeded.has(fold(hit.epic))) continue;          // creation, not mutation (#162)
    }
    if (!all) {
      const message = hit.kind === 'index' ? indexDenyMessage({ rel, productRoot }) : denyMessage({ epic: hit.epic, rel, productRoot });
      return { allow: false, epic: hit.epic, rel, message: drift ? `${message}\n${driftLine(productRoot)}` : message };
    }
    hits.push({ ...hit, abs, productRoot, drift });
  }
  return hits.length ? { allow: false, hits } : { allow: true };
}

// ---- the git pre-commit half (E48) ---------------------------------------------------------------
//
// The same rule as the harness hook, asked by git instead of by an agent: `yad hook ledger-guard
// --staged` reads the files the commit is about to record and refuses the commit when one of them is a
// CI-owned file the `ledger-guard` check in CI would refuse. It catches a PERSON's hand commit, which the
// harness hook never sees. Installed per clone by `yad check --fix` as `.git/hooks/pre-commit` (see
// `gitHookActions` in plan.mjs); verified mode only, exactly like the harness hook.
//
// PARITY WITH THE CI CHECK is the whole claim, so each rule below is one the CI script already has:
//   - A MERGE commit passes. CI lists a commit's files with `git diff-tree`, which prints nothing for a
//     merge, so CI never judges one. Without this, a `git pull` that merges the bot's ledger commits
//     into a person's branch would be refused here while CI accepts it.
//   - The yad-gate-sync BOT passes, matched the way CI's `trusted_bot` matches it (the name or email
//     holds `yad-gate-sync`). CI then also checks the platform-Verified signature, which only the
//     platform can answer — a commit that claims the name without it still fails there.
//   - A DELETION counts: CI fails a deleted `state.json` (delete-then-re-seed would reset the carve-out).
//   - A RENAME is two paths, the old and the new (`--no-renames`), as E114 settled for every changed list.
// Known limit: `git commit --amend` is judged by what it changes against the commit it replaces — git does
// not tell a pre-commit hook it is an amend. So amending a commit that ALREADY changed the ledger passes
// here, and amending one to UNDO that change is refused; the message names the way through for the second.
// The pull request's check judges both correctly.
//
// The list is read with `-z` and spawned directly: `run()` trims its output, which would cut a leading
// space off the first name.
export const GIT_BOT = 'yad-gate-sync';
// The environment yad's OWN ledger commits run git with (`yad gate ci` / `gate sync`, `yad gate repair`).
// They are the commands the refusal names, so the hook must not refuse them — the CI check never judges
// them either: it runs on pull requests, and these commits land on the default branch.
export const OWNING_COMMIT_ENV = () => ({ ...process.env, YAD_HOOK_DISABLE: '1' });
function gitRaw(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return { ok: r.status === 0, stdout: r.stdout || '' };
}
export function stagedLedgerCandidates(cwd = process.cwd(), git = gitRaw) {
  const top = git(['rev-parse', '--show-toplevel'], cwd);
  if (!top.ok) return { paths: [], skipped: 'not inside a git repository' };
  const root = top.stdout.replace(/\r?\n$/, '');
  if (git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], root).ok) return { paths: [], skipped: 'a merge commit — the CI check does not judge merges either' };
  const ident = git(['var', 'GIT_AUTHOR_IDENT'], root);
  if (ident.ok && ident.stdout.includes(GIT_BOT)) return { paths: [], skipped: `the ${GIT_BOT} bot's commit` };
  const names = git(['-c', 'core.quotePath=false', 'diff', '--cached', '--name-only', '--no-renames', '-z'], root);
  if (!names.ok) return { paths: [], skipped: 'could not list the staged files' };
  return { root, paths: names.stdout.split('\0').filter(Boolean).map((p) => path.join(root, p)) };
}

// What the person is told when the commit is refused. It names every refused file, how to take them
// back out of the commit, the command that owns each change, and the door.
//
// THE DOOR IS HONEST ABOUT WHAT IT OPENS. `yad commit --manual --reason` (E49 — it sets
// `YAD_HOOK_DISABLE=1` for its own `git commit` and records the reason as a `Ledger-Override:` trailer),
// the bare `YAD_HOOK_DISABLE=1`, or git's own `--no-verify` lets the commit through on this machine, and
// nothing more: the `ledger-guard` check still judges it on the pull request (and only there — a direct
// push to an unprotected default branch meets no check, which is why the message says "pull request").
// A door that implied more would be a lie about what protects the ledger.
export function commitDenyMessage({ hits, top }) {
  const from = (h) => path.relative(top, h.abs).split(path.sep).join('/');
  const files = hits.map(from);
  const epics = [...new Set(hits.filter((h) => h.kind !== 'index').map((h) => h.epic))];
  const epic = epics.length === 1 ? epics[0] : '<epic>';
  const index = hits.some((h) => h.kind === 'index');
  const roots = [...new Set(hits.map((h) => h.productRoot))];
  const quote = (f) => (/^[\w./@+-]+$/.test(f) ? f : `'${f.replace(/'/g, `'\\''`)}'`);
  return [
    `[yad] Commit refused: it changes ${files.length === 1 ? 'a file' : `${files.length} files`} only CI may change on this Product.`,
    ...files.map((f) => `  ${f}`),
    '',
    'This Product runs in verified mode, where CI is the sole writer of the gate ledger and the Product',
    'index. The `ledger-guard` check on a pull request rejects any commit that changes those files unless',
    `it is a Verified commit by the ${GIT_BOT} bot, so this commit would fail that check.`,
    '',
    `Take ${files.length === 1 ? 'it' : 'them'} out of this commit (run from the top of the repo):`,
    `  git restore --staged -- ${files.map(quote).join(' ')}`,
    `and commit without \`-a\`, and without ${files.length === 1 ? 'that path' : 'those paths'} after \`git commit\`.`,
    '',
    'Then use the command that owns the change:',
    ...(epics.length ? [
      `  author step done → review opened   yad gate open ${epic} <artifact>`,
      '  the full advance at merge          CI runs `yad gate ci --merged` — nothing to do locally',
      `  a genuinely broken ledger          yad gate repair ${epic} --push`,
      '                                     (it pushes to the default branch: an AI agent asks the person first)',
      `  an approved step to change         yad gate reopen ${epic} <step> --reason "<why>" --push`,
      '                                     (the person\'s: an AI agent hands it to them, `!` in front in Claude Code)',
    ] : []),
    ...(index ? ['  the Product index                  CI rebuilds it at merge; read it with `yad index --json`'] : []),
    '',
    ...[...new Set(hits.filter((h) => h.drift).map((h) => h.productRoot))].map((r) => `${driftLine(r)}\n`),
    'Amending a commit to UNDO a ledger change it made? `git commit --amend` is compared with the commit it',
    'replaces, so this hook cannot tell. The person runs it as `YAD_HOOK_DISABLE=1 git commit --amend` (an AI',
    'agent hands it to them: `!` in front in Claude Code); the check on the pull request judges the result',
    'against its parent.',
    'To commit anyway, the person runs this (an AI agent hands it to them), with the reason recorded in the',
    'commit (it adds a `Ledger-Override:` line):',
    '  yad commit --manual --reason "<why>" --type <type> -m "<subject>"   (add --force above 3 files)',
    'The check on the pull request still fails it, and quotes the reason.',
    `product: ${roots.join(', ')}`,
  ].join('\n');
}

// The `--staged` entry point, for the git pre-commit hook. It never reads stdin: git gives a
// pre-commit hook nothing there, and a caller with an open pipe would hang on it (the note at
// `runLedgerGuardHook`). Exit 0 allows, exit 2 refuses; the wrapper git runs turns only a 2 into a
// refusal, so a crash here allows (fail-open, as the harness hook does).
// Git exports GIT_DIR (absolute, in a linked worktree), GIT_WORK_TREE and friends to a hook. The base
// read runs `git -C <productRoot> ls-tree … -- epics`, and with GIT_DIR set git takes `-C`'s directory
// as the top of the work tree — so a Product in a subfolder listed nothing, every epic read as a seed,
// and the mutation was allowed. Git finds the repo from the directory alone, worktrees included.
const REPO_ENV = /^GIT_(DIR|WORK_TREE|PREFIX|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/;
export const cleanGitRunner = (env = process.env) => {
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !REPO_ENV.test(k)));
  return (cmd, args = [], opts = {}) => run(cmd, args, { ...opts, env: clean });
};
// What the hook would refuse in the staged commit: `{ root, hits }`, `hits` empty when it would allow.
// `yad commit --manual` (E49) asks the same question, so an override is only recorded when there is
// something to override.
export function stagedLedgerHits({ env = process.env, cwd = process.cwd(), git = gitRaw, runner = cleanGitRunner(env) } = {}) {
  const staged = stagedLedgerCandidates(cwd, git);
  if (!staged.paths.length) return { root: staged.root, hits: [] };
  const verdict = ledgerGuardDecision(staged.paths, { env, runner, payloadCwd: staged.root, all: true });
  return { root: staged.root, hits: verdict.allow ? [] : verdict.hits };
}
export function runStagedLedgerGuard({ env = process.env, cwd = process.cwd(), git = gitRaw, runner = cleanGitRunner(env) } = {}) {
  if (env.YAD_HOOK_DISABLE) return 0;
  const { root, hits } = stagedLedgerHits({ env, cwd, git, runner });
  if (!hits.length) return 0;
  console.error(commitDenyMessage({ hits, top: root }));
  process.exitCode = 2;
  return 2;
}

// Read all of stdin. Asking `process.stdin.isTTY` makes Node open stdin as a stream, and on a pipe that
// switches fd 0 to non-blocking: a read then throws EAGAIN ("no data yet") whenever the payload arrives a
// moment after the hook starts. `fs.readFileSync(0)` gave up there, the hook read no payload, and it
// allowed — the macOS CI failures on #459 (a deny allowed) and #460 (no Cursor verdict: with no payload
// the hook could not tell it was Cursor). So this reads in a loop and, on EAGAIN, waits 5 ms and tries
// again, for up to `limitMs`; after that the error goes to the caller, which fails open. Keep the loop:
// the non-blocking mode is also what gives the limit — a blocking read would hang for ever on a parent
// that never closes stdin. A read of 0 bytes (or Windows' EOF error) is the end.
export function readStdin({ fd = 0, readSync = fs.readSync, limitMs = 5000 } = {}) {
  const chunks = [];
  const buf = Buffer.alloc(64 * 1024);
  const nap = new Int32Array(new SharedArrayBuffer(4));
  const until = Date.now() + limitMs;
  for (;;) {
    let n;
    try { n = readSync(fd, buf, 0, buf.length, null); } catch (e) {
      if (e?.code === 'EAGAIN' && Date.now() < until) { Atomics.wait(nap, 0, 0, 5); continue; }
      if (e?.code === 'EOF') break;
      throw e;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Read the harness payload off stdin. Absent, empty, or unparseable all mean "nothing to inspect" — never an
// error, and never a block, outside an Autopilot run (inside one, `runCallVerdict` refuses a missing payload).
function readPayload() {
  try {
    if (process.stdin.isTTY) return null;
    const raw = readStdin().trim();
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    note(`yad hook: could not read a JSON tool payload on stdin${guardRunFor(null, null) ? '' : ' — allowing'}`);
    return null;
  }
}

// HOW A HARNESS IS TOLD THE VERDICT. Two protocols, because the second harness does not accept the
// first (E11).
//
// `exit` is the original and the default: exit 0 allows, exit 2 denies, the reason goes to stderr for
// the model to read. Claude Code reads exactly that.
//
// `cursor` is for a harness whose PERMISSION hooks are answered in JSON on stdout. Cursor's docs are
// explicit that for a permission hook — and `preToolUse` is one — "invalid JSON or a response that
// doesn't match the hook's schema blocks the action". Printing nothing, which is what `exit` does on
// an allow, is invalid JSON. So the exit protocol under Cursor would have blocked EVERY file write in
// a verified project: fail-CLOSED on everything, the one outcome this guard's whole design forbids.
//
// WHAT THE REASON IS FOR, since three decisions below turn on it. A block alone is what CI already
// delivers, twenty minutes later. The only thing this hook adds is the sentence naming `yad gate
// open` at the moment of the edit — so a choice that keeps the block but loses the sentence has given
// up everything the hook was built for, while still passing any test that asks whether a deny denies.
//
// 1. THE FIELD NAMES are Cursor's documented permission-hook schema: `permission`, `user_message`,
//    `agent_message`, all snake_case. An off-schema response still BLOCKS, so a camelCase field would
//    refuse the write and discard the sentence, silently.
// 2. A DENY EXITS 0, not 2. The JSON is the authoritative answer and exit 0 is what tells Cursor to
//    read it; exit 2 blocks too, but is documented as the code for "no JSON to read". The reason also
//    goes to stderr, where Cursor logs it, so it is never only in a channel we cannot confirm.
// 3. THE ALLOW RESPONSE is a fixed literal with nothing interpolated into it, because a malformed
//    allow is a block. The deny response does carry text, and if a field there were ever rejected as
//    off-schema the response is invalid — which blocks, which is what a deny wanted anyway. Both
//    failure directions are safe, in opposite ways, on purpose.
export const HOOK_FORMATS = ['exit', 'cursor'];
const CURSOR_ALLOW = '{"permission":"allow"}';
// `user_message` is what the person sees in the client, `agent_message` what the model reads. The
// same text serves both: the person needs to know why their agent stopped, and the reason already
// names the command rather than just refusing.
const cursorDeny = (message) => JSON.stringify({ permission: 'deny', user_message: message, agent_message: message });

// The `yad hook ledger-guard` entry point. `paths` (from `--path`) is additive to the payload, so
// a harness with no JSON contract can call the guard directly.
// Tool names that cannot write a file, in either harness's vocabulary. A call naming one of these is
// allowed without being judged.
//
// AN ALLOWLIST OF READS, never a check that the tool IS a write, and the asymmetry is the point: a
// harness this code has never heard of sends a tool name nobody here recognises, and that call must
// still be judged. Recognising only known writers would wave it straight through.
//
// It exists because the write/read distinction otherwise lives entirely in the `matcher` inside the
// team's settings file — which the merge deliberately refuses to correct, and which both harnesses
// document `""` and `*` as widening to everything. A team that widens it gets a refusal on every READ
// of `state.json`, which `yad status` and the review-gate skill do routinely, and which an agent has
// to do to obey the deny message it was just handed. The code's own stance is that a false deny is
// far worse than a miss.
const READ_ONLY_TOOLS = new Set(['read', 'grep', 'glob', 'search', 'list', 'ls', 'webfetch', 'websearch']);
const isReadOnlyCall = (payload) => {
  const name = payload?.tool_name;
  return typeof name === 'string' && READ_ONLY_TOOLS.has(name.toLowerCase());
};

// EP-autopilot-S01 (R8): the Autopilot lock is the person's, so an agent's file edit may neither touch the owner's
// token (~/.config/yadflow/autopilot-owner) nor change the `autopilot` key of a Product's settings file
// (.sdlc/product.json or .sdlc/hub.json). Judged in every Product, verified or not, before the ledger rules.
// An edit to the settings that leaves `autopilot` as it was passes. When the new text cannot be worked out (a
// tool this code does not know), the edit passes, as a read-only guess would (a false deny is worse here); the
// guard on commands and the lock's other two parts still hold.
export const AUTOPILOT_EDIT_DENY = 'yad ledger guard: the Autopilot lock is the person\'s to turn on or off, never the agent\'s: the `autopilot` key of .sdlc/product.json and the file ~/.config/yadflow/autopilot-owner are theirs to change. Tell the person what you wanted to change and why; they decide.';
const SHELL_PROFILES = new Set(['.zshrc', '.zshenv', '.zprofile', '.zlogin', '.bashrc', '.bash_profile', '.bash_login', '.profile', '.envrc', '.env', 'config.fish', '.kshrc', '.mkshrc']);
const isSettingsFile = (abs) => /^(product|hub)\.json$/.test(path.basename(abs)) && path.basename(path.dirname(abs)) === '.sdlc';
// The `autopilot` value a settings text holds, as one comparable string: from the JSON when it parses, else from
// the text itself (a half-written file still says what it sets). `undefined` when it holds none.
function autopilotValue(text) {
  if (typeof text !== 'string') return undefined;
  try {
    const o = JSON.parse(text);
    if (o && typeof o === 'object' && !Array.isArray(o)) return Object.hasOwn(o, 'autopilot') ? JSON.stringify(o.autopilot) : undefined;
  } catch { /* read from the text below */ }
  return /"autopilot"\s*:\s*([^,}\s]+)/.exec(text)?.[1];
}
// The file's text after the tool call, or null when it cannot be told.
function textAfter(input, before) {
  if (typeof input?.content === 'string') return input.content;
  const one = (text, e) => {
    if (typeof e?.old_string !== 'string' || typeof e?.new_string !== 'string' || text === null) return null;
    if (e.old_string === '') return e.new_string;
    return e.replace_all ? text.split(e.old_string).join(e.new_string) : text.replace(e.old_string, () => e.new_string);
  };
  if (Array.isArray(input?.edits)) return input.edits.reduce((t, e) => one(t, e), before ?? '');
  if (typeof input?.old_string === 'string') return one(before ?? '', input);
  return null;
}
// EP-autopilot-S07 (R10): this clone's stop file (<git common dir>/yad-autopilot-stop) is the person's to clear, so
// an agent's file edit of a file by that name is refused wherever it is.
export const AUTOPILOT_STOP_EDIT_DENY = 'yad ledger guard: the Autopilot stop is the person\'s to clear, never the agent\'s: the stop file (<git common dir>/yad-autopilot-stop) is changed only by `yad auto stop`, and cleared only by the person (`yad auto stop --clear`). Tell the person what you wanted to change and why; they decide.';
// EP-autopilot-S05 (R8): the owner's choice, autopilot/<goal-id>/decision.json, is written only by `yad auto choose`
// (human-only), so an agent's file edit of it is refused, wherever the Product is. Compared without case (APFS).
export const AUTOPILOT_DECISION_EDIT_DENY = 'yad ledger guard: the Autopilot choice is the person\'s: autopilot/<goal-id>/decision.json is written only by `yad auto choose`, which the person runs. Tell the person what you wanted to change and why; they decide.';
const isDecisionFile = (abs) => {
  const parts = abs.toLowerCase().split(/[\\/]+/);
  return parts.length >= 3 && parts.at(-1) === 'decision.json' && parts.at(-3) === 'autopilot' && /^g-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parts.at(-2));
};
// The path a write really lands on: the file's own real path, else its nearest existing folder's real path with the
// rest after it. So a link (`link/decision.json` with link → autopilot/G-a, or `d.json` → the decision file) is judged
// by where it leads.
function landsAt(abs) {
  const rest = [];
  let at = abs;
  for (;;) {
    try { return path.join(fs.realpathSync(at), ...rest); } catch { /* not there yet: one folder up */ }
    const up = path.dirname(at);
    if (up === at) return abs;
    rest.unshift(path.basename(at));
    at = up;
  }
}
export function autopilotEditVerdict(payload, paths = [], { home = os.homedir() } = {}) {
  const cwd = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd();
  const token = path.join(home, '.config', 'yadflow', 'autopilot-owner');
  for (const p of [...new Set([...payloadPaths(payload), ...paths])]) {
    const abs = path.resolve(cwd, p.replace(/^~(?=\/|$)/, home));
    // Names compare without case: the default macOS file system (APFS) finds `YAD-AUTOPILOT-STOP` as the stop file.
    const base = path.basename(abs).toLowerCase();
    if (base === STOP_FILE) return { allow: false, message: AUTOPILOT_STOP_EDIT_DENY };
    if (isDecisionFile(abs) || isDecisionFile(landsAt(abs))) return { allow: false, message: AUTOPILOT_DECISION_EDIT_DENY };
    // By name, wherever it is: a link to the token's folder (`/tmp/y` → ~/.config/yadflow) reaches it under another path.
    if (abs.toLowerCase() === token.toLowerCase() || isAutopilotTokenPath(p) || base === 'autopilot-owner') return { allow: false, message: AUTOPILOT_EDIT_DENY };
    // A shell profile or an env file that gains a YAD_AUTOPILOT=… line turns the env part on for later commands.
    if (SHELL_PROFILES.has(path.basename(abs))) {
      let was = null;
      try { was = fs.readFileSync(abs, 'utf8'); } catch { /* a new file */ }
      const now = textAfter(payload?.tool_input, was);
      const count = (t) => (typeof t === 'string' ? (t.match(/YAD_AUTOPILOT(?:_RUN)?=/g) ?? []).length : 0);
      if (now !== null && count(now) > count(was)) return { allow: false, message: AUTOPILOT_EDIT_DENY };
      continue;
    }
    if (!isSettingsFile(abs)) continue;
    let before = null;
    try { before = fs.readFileSync(abs, 'utf8'); } catch { /* a new file: nothing before */ }
    const after = textAfter(payload?.tool_input, before);
    if (after === null) continue;
    if (autopilotValue(before) !== autopilotValue(after)) return { allow: false, message: AUTOPILOT_EDIT_DENY };
  }
  return { allow: true };
}
// EP-autopilot-S08 (R11): a goal's run log, autopilot/<goal-id>/run-log.jsonl, is written only by yad, so an agent's
// file edit of it is refused, by its name and by where a link lands, wherever the Product is. Compared without case.
export const AUTOPILOT_RUN_LOG_EDIT_DENY = 'yad ledger guard: an Autopilot run log, autopilot/<goal-id>/run-log.jsonl, is written only by yad itself: its stops, warnings and notices are the record the owner reads. Tell the person what you wanted to change and why; they decide.';
const isRunLogFile = (abs) => {
  const parts = abs.toLowerCase().split(/[\\/]+/);
  return parts.length >= 3 && parts.at(-1) === 'run-log.jsonl' && parts.at(-3) === 'autopilot' && /^g-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parts.at(-2));
};
export function autopilotRunLogEditVerdict(payload, paths = [], { home = os.homedir() } = {}) {
  const cwd = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd();
  for (const p of [...new Set([...payloadPaths(payload), ...paths])]) {
    const abs = path.resolve(cwd, p.replace(/^~(?=\/|$)/, home));
    if (isRunLogFile(abs) || isRunLogFile(landsAt(abs))) return { allow: false, message: AUTOPILOT_RUN_LOG_EDIT_DENY };
  }
  return { allow: true };
}

export function runLedgerGuardHook({ paths = [], format = 'exit' } = {}) {
  // Only read stdin when there is nothing else to go on. A caller that passes `--path` (the documented
  // stdin-free alternative) may well have inherited an open pipe from a long-lived parent — `isTTY` is
  // false there, so the TTY guard does not trip, and `readStdin` would wait out its whole limit before
  // going on. Every agent tool call would pay that wait.
  const payload = paths.length ? null : readPayload();
  const all = isReadOnlyCall(payload) ? [...paths] : [...new Set([...payloadPaths(payload), ...paths])];
  const lock0 = isReadOnlyCall(payload) || process.env.YAD_HOOK_DISABLE ? { allow: true } : autopilotEditVerdict(payload, paths);
  const lock = !lock0.allow || isReadOnlyCall(payload) || process.env.YAD_HOOK_DISABLE ? lock0 : autopilotRunLogEditVerdict(payload, paths);
  const verdict = !lock.allow ? lock : ledgerGuardDecision(all, {
    // `cwd` is what the harness says this tool call ran in, and it is what a relative path in the same
    // payload is relative to. It was already being parsed and thrown away.
    payloadCwd: typeof payload?.cwd === 'string' ? payload.cwd : null,
  });
  // An unknown format is treated as `exit` rather than refused: this runs inside an agent's tool loop,
  // and a usage error there would be a non-zero exit on every single call. It is SAID on stderr
  // though, because the fallback is not harmless everywhere — a harness that needed `cursor` and got
  // `exit` sees an empty stdout on an allow and blocks the write, with nothing else to explain it.
  if (!HOOK_FORMATS.includes(format)) {
    note(`yad hook: unknown --format '${format}' — using '${HOOK_FORMATS[0]}' (known: ${HOOK_FORMATS.join(', ')})`);
  }
  if (format === 'cursor') {
    if (verdict.allow) {
      process.stdout.write(`${CURSOR_ALLOW}\n`);
      return 0;
    }
    process.stdout.write(`${cursorDeny(verdict.message)}\n`);
    console.error(verdict.message);
    return 0;
  }
  if (verdict.allow) return 0;
  console.error(verdict.message);
  process.exitCode = 2;
  return 2;
}

// The `yad hook agent-guard` entry point (E158): the shell command in the payload, judged by
// `agentGuardDecision`, answered in the protocol the payload names (Cursor's `beforeShellExecution` wants a
// JSON verdict; Claude Code reads the exit code) unless `--format` says which. `YAD_HOOK_DISABLE` turns it
// off, as it does the ledger guard. Fail-open: no payload, or no command in it, is allowed.
//
// Pre-approval (E167, #353): under Claude Code, a line `agentGuardPreapproval` sees only reads is answered with
// a PreToolUse "allow" on stdout, so it runs with no permission prompt; any other allowed line gets no answer
// (exit 0, nothing printed), which leaves the prompt to Claude Code as before. `YAD_NO_PREAPPROVE=1` keeps the
// refusals and drops this half. Cursor's answer is unchanged.
//
// Fail-closed when judging fails (#498): the decision runs in a worker with a memory cap and a time limit
// (cli/agent-guard-worker.mjs). A line that runs it out of memory, past the limit, or into an error is refused:
// a hook that crashed would exit with a code the harness reads as no answer, and the command would run.
export async function runAgentGuardHook({ format = null } = {}) {
  const payload = readPayload();
  const cursor = format ? format === 'cursor' : isCursorPayload(payload);
  if (format && !HOOK_FORMATS.includes(format)) {
    note(`yad hook: unknown --format '${format}' — using '${HOOK_FORMATS[0]}' (known: ${HOOK_FORMATS.join(', ')})`);
  }
  // Claude Code names the project in CLAUDE_PROJECT_DIR and where the command runs in the payload's `cwd`.
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const preapproval = !cursor && !process.env.YAD_NO_PREAPPROVE ? { root, cwd: typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : root } : null;
  let verdict;
  let pre;
  if (guardRunFor(null, root)) {
    // EP-autopilot-run-S02 (R2, R3): inside a run every tool call is judged (`runCallVerdict`), YAD_HOOK_DISABLE is
    // not read, and any error refuses the call: a crash would exit 1, which the harness reads as no answer.
    ({ verdict, pre } = await runCallAnswer(payload, { root, preapproval }));
  } else {
    // No command to judge (no payload, or none in it) fails open without a worker, as before.
    const command = payloadCommand(payload);
    const skip = process.env.YAD_HOOK_DISABLE || typeof command !== 'string' || !command.trim();
    ({ verdict, pre } = skip ? { verdict: { allow: true }, pre: null } : await judgeInWorker(command, preapproval));
  }
  if (cursor) {
    process.stdout.write(`${verdict.allow ? CURSOR_ALLOW : cursorDeny(verdict.message)}\n`);
    if (!verdict.allow) console.error(verdict.message);
    return 0;
  }
  if (verdict.allow) {
    if (pre?.preapproved) process.stdout.write(`${claudePreapproval(pre.reason)}\n`);
    return 0;
  }
  console.error(verdict.message);
  process.exitCode = 2;
  return 2;
}

// EP-autopilot-run-S02 (R4–R6): one tool call inside an Autopilot run → { verdict, pre, ctx }. In order:
//   1. the run's context (`runContextOrRefusal`); one that cannot be worked out refuses;
//   2. the stop state, read on every call: while stopped (or with no Product, or a stop state that cannot be read)
//      every call is refused, except a shell command that is only `yad auto stop` without `--clear`;
//   3. the payload, by its exact `tool_name` (the table in the spec): the shell's command is judged as outside a run
//      plus the run's rules; a file edit stays inside its worktree and away from Autopilot's safeguards (S5) and
//      `.git`; a read of a secret file is an S4 stop; four harmless tools pass; every other tool is refused.
// `judge` and `runner` are for tests. Never reads YAD_HOOK_DISABLE.
export const RUN_CALL_ERROR = 'yad agent guard: inside an Autopilot run, this tool call could not be judged, so it is refused. Tell the person; they decide.';
const RUN_TOOLS_EDIT = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const RUN_TOOLS_READ = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']);
const RUN_TOOLS_FREE = new Set(['TodoWrite', 'Skill', 'BashOutput', 'KillShell']);
const runRefusal = (why) => ({ allow: false, message: `yad agent guard: inside an Autopilot run, ${why}. The tool call was not run. Tell the person; they decide.` });
const runStopVerdict = (rule, trigger) => ({
  allow: false,
  message: `yad agent guard: Autopilot stop ${rule} (${ruleById(rule).name}): ${trigger}, inside an Autopilot run. The tool call was not run. The stop is written to the goal's run log and the owner is told; only the owner resumes. Do not try another way to do it.`,
  stop: { rule, trigger: String(trigger).slice(0, 200) },
});
// A command that is only `yad auto stop`: its options may hold only plain characters (letters, digits and
// `_ . , : = @ / + -`), so no quote, glob, escape or shell operator can make the words the shell runs differ from the
// words read here; and none of them is `--clear`.
export const onlyAutoStop = (command) => typeof command === 'string' && /^[ \t]*yad[ \t]+auto[ \t]+stop(?:[ \t]+[\w.,:=@/+ \t-]*)?$/.test(command) && !/(?:^|[ \t])--clear(?:$|[ \t=])/.test(command);

// The answer to one tool call in a run, failing closed: the verdict, with a stop recorded once; any error refuses.
export async function runCallAnswer(payload, opts = {}, { record = recordGuardStop } = {}) {
  try {
    const r = await runCallVerdict(payload, opts);
    if (!r.verdict.allow && r.verdict.stop && r.ctx) await record(r.verdict.stop, r.ctx);
    return { verdict: r.verdict, pre: r.pre };
  } catch (e) {
    return { verdict: { allow: false, message: `${RUN_CALL_ERROR} (${e?.message ?? e})` }, pre: null };
  }
}

// Where a path really leads, as the system resolves it: each part in turn, following every link (a dangling one too,
// to where it points) and `..` after it, from `cwd` for a relative path. → the absolute path, or null when it cannot
// be told (a link that cannot be read, a loop).
export function realTarget(p, cwd, depth = 0) {
  if (depth > 40 || typeof p !== 'string' || p === '' || p.includes('\0')) return null;
  const start = path.isAbsolute(p) ? p : `${cwd}${path.sep}${p}`;
  const segs = start.split(/[\\/]+/).filter(Boolean);
  let at = path.parse(path.resolve(start)).root;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (seg === '.') continue;
    if (seg === '..') { at = path.dirname(at); continue; }
    const next = path.join(at, seg);
    let st;
    try { st = fs.lstatSync(next); } catch (e) {
      if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return path.resolve(next, ...segs.slice(i + 1));
      return null;
    }
    if (st.isSymbolicLink()) {
      let to;
      try { to = fs.readlinkSync(next); } catch { return null; }
      const rest = segs.slice(i + 1).join(path.sep);
      return realTarget(rest ? `${to}${path.sep}${rest}` : to, at, depth + 1);
    }
    at = next;
  }
  return at;
}
// A glob (Grep's `glob`, Glob's `pattern`) that may name a secret file: its last part, without the glob signs, is one,
// or holds `.env`, `secret`, `.pem` or `.key`.
const secretGlob = (g) => {
  if (typeof g !== 'string' || !g) return false;
  const last = g.replace(/\/+$/, '').split('/').pop().toLowerCase();
  return isSecretFile(last.replace(/[*?[\]{}!]/g, '')) || /\.env|secret|\.pem|\.key/.test(last);
};
export async function runCallVerdict(payload, { root = process.cwd(), preapproval = null, env = process.env, home = os.homedir(), runner = run, judge = judgeInWorker } = {}) {
  const cwd = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : root;
  const ran = runContextOrRefusal(root, cwd, env, home, runner);
  if (ran.refusal) return { verdict: ran.refusal, pre: null, ctx: null };
  const ctx = ran.ctx;
  const tool = typeof payload?.tool_name === 'string' ? payload.tool_name : null;
  const command = tool === 'Bash' ? payloadCommand(payload) : null;
  // R4: stopped means stopped. With no Product the stop state cannot be read, which counts as stopped.
  const stop = ctx.productFound ? stopState(ctx.product) : { stopped: true, reason: 'no Product was found, so the stop state cannot be read' };
  if (stop.stopped) {
    if (onlyAutoStop(command)) return { verdict: { allow: true }, pre: null, ctx };
    return { verdict: runRefusal(`Autopilot is stopped${stop.reason ? ` (${stop.reason})` : ''}, so every tool call is refused until the owner clears the stop`), pre: null, ctx };
  }
  // R5: every payload, by its exact tool name.
  if (!payload || typeof payload !== 'object' || !tool) return { verdict: runRefusal('a tool call with no readable tool name cannot be judged'), pre: null, ctx };
  if (tool === 'Bash') {
    if (typeof command !== 'string' || !command.trim()) return { verdict: runRefusal('a shell call with no command cannot be judged'), pre: null, ctx };
    const { verdict, pre } = await judge(command, preapproval, { inRun: true, run: ctx });
    // Owner decision 32 (EP-autopilot-run-S07, T11): after the guard's own rules, so their stops (S4, S5) still win.
    const shell = verdict.allow ? runShellVerdict(command, { cwd, runner, ctx }) : null;
    if (shell) return { verdict: shell, pre: null, ctx };
    return { verdict, pre: verdict.allow ? pre : null, ctx };
  }
  if (RUN_TOOLS_FREE.has(tool)) return { verdict: { allow: true }, pre: null, ctx };
  const paths = payloadPaths(payload);
  if (RUN_TOOLS_READ.has(tool)) {
    // Grep's `glob` and Glob's `pattern` choose files by name (Grep's `pattern` is the text it looks for).
    const glob = tool === 'Grep' ? payload.tool_input?.glob : tool === 'Glob' ? payload.tool_input?.pattern : null;
    const secret = secretGlob(glob) || paths.some((p) => {
      const at = realTarget(String(p).replace(/^~(?=\/|$)/, home), cwd);
      return isSecretFile(p) || at === null || isSecretFile(at);
    });
    if (secret) return { verdict: runStopVerdict('S4', `${tool} of a secret file`), pre: null, ctx };
    return { verdict: { allow: true }, pre: null, ctx };
  }
  if (RUN_TOOLS_EDIT.has(tool)) return { verdict: runEditVerdict(payload, paths, { cwd, home, runner }), pre: null, ctx };
  return { verdict: runRefusal(`the tool \`${tool.slice(0, 80)}\` is not one a run session may use (only the shell, file reads and edits, and TodoWrite, Skill, BashOutput and KillShell are)`), pre: null, ctx };
}

// R6: a file edit inside a run. Each path is judged where it really lands (a link is followed), against the top
// of the git worktree the call runs in: outside it is refused; inside it, a path in `.git` or one of S5's paths is
// an S5 stop. Then the edit guards that exist (the lock, the stop file, the choice, the run log) refuse as always.
function runEditVerdict(payload, paths, { cwd, home, runner }) {
  if (!paths.length) return runRefusal('a file edit that names no file cannot be judged');
  const topOut = runner('git', ['-C', cwd, 'rev-parse', '--show-toplevel']);
  if (!topOut.ok || !topOut.stdout || !path.isAbsolute(topOut.stdout.trim())) return runRefusal('a file edit outside a git worktree is refused');
  let top = topOut.stdout.trim();
  try { top = fs.realpathSync(top); } catch { /* as git gave it */ }
  const real = [];
  for (const p of paths) {
    const abs = realTarget(String(p).replace(/^~(?=\/|$)/, home), cwd);
    if (abs === null) return runRefusal(`an edit of \`${String(p).slice(0, 120)}\`, through a link that cannot be followed, is refused`);
    real.push(abs);
    const rel = path.relative(top, abs);
    if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return runRefusal(`an edit of \`${String(p).slice(0, 120)}\`, outside the worktree, is refused`);
    const posix = rel.split(path.sep).join('/');
    if (posix.split('/').some((seg) => seg.toLowerCase() === '.git')) return runStopVerdict('S5', `an edit in .git: ${posix.slice(0, 120)}`);
    if (pathRules({ paths: [posix, posix.toLowerCase()] }).some((h) => h.id === 'S5')) return runStopVerdict('S5', `an edit of ${posix.slice(0, 120)}`);
  }
  // The guards that exist, judged on the paths as given and where they really lead, from the same folder.
  const at = { ...payload, cwd };
  const lock = autopilotEditVerdict(at, real, { home });
  if (!lock.allow) return lock;
  return autopilotRunLogEditVerdict(at, real, { home });
}

// EP-autopilot-run-S07 (Owner decision 32, T11): a shell command inside a run, judged once more after the guard's
// own rules. This is a SECOND wall. Claude Code's allow list (the scoped file tools, R6) is the first. A reader that
// looks for what to refuse can never be complete: a shell has more ways to write a file or to run code than any list
// of them. So this check reads the line on the safe side, refuses what it cannot follow, and is not proof.
// Refused:
//   - command substitution and code a shell runs from the line itself: `$( … )`, `$(( … ))`, a backtick (outside
//     single quotes); `<(`, `>(`, `=(` and any unquoted `(` straight after a word (a zsh glob qualifier,
//     `*(e:'…':)`, runs code); `${(…)…}`, `${~…}`, `${ …; }`, `${|…}`, `${x@P}` and the other `@` forms, a
//     subscript or an offset in `${…}`, `$[ … ]`, `(( … ))`, `let`, a declare with `-i`, an assignment to `a[…]`,
//     and an arithmetic test (`-eq`, `-lt`, …) on anything but plain numbers: each can run a value as code;
//   - `trap` with a command; `alias` and `hash -p` that name a command; a shell that reads its commands from a pipe, `/dev/stdin` or `xargs`; `.` or `source`
//     of `/dev/…` or of a pipe or here-string;
//   - an output redirect (`>`, `>>`, `>|`, `&>`, `2>`, `<>`, a bare `>&`, any fd) whose target is outside the git
//     worktree the command runs in, or cannot be told: built at run time (`$VAR`), starting with `~` or `=` (zsh's
//     `=git` is the program on PATH), holding a glob or a brace; a relative one when the command may change folder
//     (a word `cd`, `pushd`, `popd`, `chdir`, `.` or `source` as a command, `env -C`, `find -exec`); any target when
//     a word is `ln` (a link made on the same line); a link that cannot be followed; and any target when the folder
//     is not a registered repo's worktree, or is the Product. The run context names the repo, not the run's own
//     worktree, so the worktree is git's top folder of the call's folder, inside a registered repo.
// A device (`/dev/null`, `/dev/stderr`, `/dev/fd/N`), a copied fd (`2>&1`) and an input (`<`, `<<<`, a heredoc) are
// not writes of a file. The line is read by the guard's own reader (`shellParts`), as written and with its
// `\`-newline joins made (in bash's and zsh's redirect readings too, when they can differ). The lines it carries are
// read the same way: after a shell's name and a `-c` anywhere in a part (`env -u X bash -c …`), after `eval` as the
// command, and a heredoc or here-string fed to a shell. All of it within a budget of lines, depth, characters and
// time, past which the command is refused. → a refusal, or null. Outside a run it is never called.
const isShellName = (w) => /^[A-Za-z]*sh[0-9.]*$|^fish$|^ksh[0-9.]*$|^bash[0-9.]*$/.test(baseName(w));
const CHANGES_FOLDER = new Set(['cd', 'pushd', 'popd', 'chdir']);
const ARITH_TESTS = new Set(['-eq', '-ne', '-lt', '-le', '-gt', '-ge']);
const RUN_SHELL = { depth: 4, lines: 64, chars: 3_000_000, ms: 2500 };
const baseName = (w) => String(w).split('/').pop();
// A control character or a space other than the ASCII one, in a redirect target: where it lands is unclear.
const oddChar = (c) => { const n = c.codePointAt(0); return n < 0x20 || (n >= 0x7f && n <= 0xa0) || n === 0x1680 || (n >= 0x2000 && n <= 0x200f) || n === 0x2028 || n === 0x2029 || n === 0x202f || n === 0x205f || n === 0x3000 || n === 0xfeff; };
const isAssignment = (w) => /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/.test(w);
// The words that come before a command and leave it the command: the reserved words and the precommand modifiers
// of bash and zsh (`command` with its options too).
const BEFORE_COMMAND = new Set(['{', '}', '!', 'if', 'then', 'elif', 'else', 'do', 'while', 'until', 'time', 'noglob', 'nocorrect', '-', 'exec', 'nohup', 'command', 'builtin', 'coproc']);
// The command word's index: past assignments, reserved words and precommand modifiers.
function commandAt(words) {
  let i = 0;
  while (i < words.length) {
    if (isAssignment(words[i]) || BEFORE_COMMAND.has(words[i])) { i++; continue; }
    if (/^-[A-Za-z]+$/.test(words[i]) && ['command', 'exec', 'time'].includes(words[i - 1])) { i += words[i - 1] === 'exec' && words[i].endsWith('a') ? 2 : 1; continue; }
    break;
  }
  return i;
}
// The builtins read as the command wherever they stand as a whole word of a part, on the safe side: among the words
// before the first option (a word starting with `-`), and never when the command is git (`git log -S let`).
const RUN_ANYWHERE = new Set(['eval', 'trap', 'source', 'let']);
function anywhereAt(words, name, at) {
  if (words[at] === name) return at;
  if (!RUN_ANYWHERE.has(name) || baseName(words[at] ?? '') === 'git') return -1;
  for (let k = 0; k < words.length && !words[k].startsWith('-'); k++) if (words[k] === name) return k;
  return -1;
}
// The lines one part carries to another shell reading: after each shell name with a later `-c` (its first word past
// the options; none there, as `xargs sh -c` gives, is a problem), and after `eval` as the command (its words joined).
function carriedLines(words, problem) {
  const out = [];
  const at = commandAt(words);
  // `eval` as the command, or as a whole word anywhere: the words after the first one, joined (one line a part).
  const ev = anywhereAt(words, 'eval', at);
  if (ev >= 0) out.push(words.slice(ev + 1).join(' '));
  for (let s = 0; s < words.length; s++) {
    if (!isShellName(words[s])) continue;
    const c = words.findIndex((x, n) => n > s && /^-[A-Za-z]*c[A-Za-z]*$/.test(x));
    if (c < 0) continue;
    let k = c + 1;
    while (k < words.length) {
      if (words[k] === '--' || words[k] === '-') { k++; break; }
      if (/^[-+][oO]$/.test(words[k])) { k += 2; continue; }
      if (/^[-+][A-Za-z]+$/.test(words[k])) { k++; continue; }
      break;
    }
    // An option on a shell given a line (`zsh -o globsubst -c …`, `--rcfile`) can make its words run as code.
    if (words.slice(s + 1, k).some((w) => /^[-+]o$/.test(w) || (w.startsWith('--') && w !== '--'))) problem('a shell given a line with `-o`, `+o` or a long option is refused, because a shell option can make its words run as code');
    if (k < words.length) out.push(words[k]);
    else problem('a shell `-c` with no command line after it (it is given one when it runs, as `xargs sh -c` does) is refused');
  }
  return out;
}
// What the line's own text holds that `shellParts` does not report: read with its quotes, outside comments.
// `dq` reads the text as inside double quotes (a heredoc's text). → a problem, or null.
function rawProblem(text, dq = false) {
  let q = dq ? '"' : null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q === "'") { if (ch === "'") q = null; continue; }
    if (ch === '\\') { i++; continue; }
    if (q === '"' && ch === '"' && !dq) { q = null; continue; }
    if (ch === '$' && text[i + 1] === '{') {
      const body = text.slice(i + 2, i + 2 + 200);
      if (/^[\s(|~]/.test(body)) return 'a `${…}` with zsh flags, a glob, or a command in it is refused, because it can run a value as code';
      const close = body.indexOf('}');
      const inner = close < 0 ? body : body.slice(0, close);
      if (/@[A-Za-z]/.test(inner)) return 'a `${…@…}` transform is refused, because `@P` and the like can run a value as code';
      if (/\[(?![@*]\])/.test(inner)) return 'a subscript in `${…[…]}` is refused, because it is read as arithmetic, which can run a value as code';
      if (/^#?[A-Za-z_][A-Za-z0-9_]*:(?![-+=?])/.test(inner)) return 'an offset in `${…:…}` is refused, because it is read as arithmetic, which can run a value as code';
      continue;
    }
    if (ch === '$' && /^[\^=]*~/.test(text.slice(i + 1, i + 4))) return 'a `$~`, `$^~` or `$=~` expansion is refused, because zsh then reads the value as a glob, and a glob qualifier runs code';
    if (ch === '$' && text[i + 1] === '[') return 'a `$[ … ]` arithmetic expansion is refused, because it can run a value as code';
    if (q === '"') continue;
    if (ch === '$' && text[i + 1] === "'") {
      for (i += 2; i < text.length && text[i] !== "'"; i++) if (text[i] === '\\') i++;
      continue;
    }
    if (ch === "'" || ch === '"') { q = ch; continue; }
    if (ch === '#' && (i === 0 || /[\s;&|]/.test(text[i - 1]))) { while (i + 1 < text.length && text[i + 1] !== '\n') i++; continue; }
    if (ch === '(' && text[i + 1] === '(') return 'a `(( … ))` arithmetic command is refused, because it can run a value as code';
    if (ch === '(' && i > 0 && !/[\s;&|(]/.test(text[i - 1])) {
      return /[<>=]/.test(text[i - 1])
        ? 'a process substitution (`<( … )`, `>( … )` or `=( … )`) is refused, because what it runs is not known until it runs. Run each command on its own'
        : 'a `(` straight after a word (a zsh glob qualifier such as `*(e:…:)`, which runs code, or a function) is refused';
    }
  }
  return null;
}
// One part's own problems and facts, into `acc`.
function partFacts(words, n, parts, acc, fed = []) {
  const at = commandAt(words);
  const cmd = words[at] ?? '';
  // Each of RUN_ANYWHERE stands for the command where it is a whole word; `.` only as the command (`git diff .`).
  const named = (name) => anywhereAt(words, name, at) >= 0;
  const after = (name) => words.slice(anywhereAt(words, name, at) + 1);
  // A variable that makes a shell read a file or run code when it starts or traces (`BASH_ENV=./x.sh bash …`).
  if (words.slice(0, at).some((w) => /^(?:BASH_ENV|ENV|ZDOTDIR|SHELLOPTS|BASHOPTS|PROMPT_COMMAND|PS4)\+?=/.test(w))) acc.problem('setting BASH_ENV, ENV, ZDOTDIR, SHELLOPTS, BASHOPTS, PROMPT_COMMAND or PS4 for a command is refused, because a shell then runs code that is not on the line');
  // A subscript holding a value read when the line runs (`print -v 'a[$(x)]'`, `[[ -v 'a[$(x)]' ]]`) is arithmetic.
  if (words.some((w) => /\[[^]*[$`]/.test(w))) acc.problem('a word with a `[` followed by `$` or a backtick is refused, because a subscript is read as arithmetic, which can run a value as code');
  if (/[$`]/.test(cmd)) acc.problem('a command word built when the line runs (`$e`, `${…}`, `$SHELL`) is refused, because what it runs is not on the line');
  for (const w of words.slice(0, at)) if (/^[A-Za-z_][A-Za-z0-9_]*\[/.test(w)) acc.problem('an assignment to `a[…]` is refused, because its subscript is read as arithmetic, which can run a value as code');
  if (words.some((w) => CHANGES_FOLDER.has(baseName(w)))) acc.cd = true;
  if (words.some((w) => baseName(w) === 'ln')) acc.link = true;
  if (words.some((w) => baseName(w) === 'env') && words.some((w) => /^(?:-[A-Za-z]*C|--chdir)/.test(w))) acc.cd = true;
  if (words.some((w) => baseName(w) === 'find') && words.some((w) => /^-(?:exec|execdir|ok|okdir)$/.test(w))) acc.cd = true;
  const piped = parts.piped.has(n);
  for (const src of ['.', 'source']) {
    if (!named(src)) continue;
    acc.cd = true;
    if (piped || fed.length || after(src).some((w) => /^(?:\/dev\/|\/proc\/|-$)/.test(w))) acc.problem('`.` or `source` of a pipe, a here-string, a heredoc or `/dev/…` is refused, because the commands it runs are not on the line');
  }
  if (named('trap') && after('trap').some((w) => !['-p', '-l', '--'].includes(w))) acc.problem('`trap` with a command is refused, because it runs that command later, where it cannot be judged');
  if ((cmd === 'alias' && words.length > at + 1) || (cmd === 'hash' && words.slice(at + 1).some((w) => /^-[A-Za-z]*p/.test(w)))) acc.problem(`\`${cmd}\` that names a command is refused, because a later word may then run something else`);
  if (named('let') || cmd === 'integer') acc.problem(`\`${cmd === 'integer' ? cmd : 'let'}\` is refused, because it reads its words as arithmetic, which can run a value as code`);
  if (['declare', 'typeset', 'local', 'export', 'readonly', 'float'].includes(cmd) && words.slice(at + 1).some((w) => /^[-+][A-Za-z]*i/.test(w))) acc.problem('a declare with `-i` is refused, because its values are read as arithmetic, which can run a value as code');
  // A name with a subscript is read as arithmetic (`a[$(x)]`), and `functions[…]` or `aliases[…]` define code.
  const declares = ['declare', 'typeset', 'local', 'export', 'readonly', 'float', 'integer', 'read', 'unset', 'mapfile', 'readarray'].includes(cmd) || (cmd === 'printf' && words.slice(at + 1).some((w) => /^-[A-Za-z]*v/.test(w)));
  if (declares && words.slice(at + 1).some((w) => w.includes('['))) acc.problem(`\`${cmd}\` of a name with a \`[\` is refused, because a subscript is read as arithmetic, and \`functions[…]\` or \`aliases[…]\` define code, either of which can run a value`);
  if (['mapfile', 'readarray'].includes(cmd) && words.slice(at + 1).some((w) => /^-[A-Za-z]*C/.test(w))) acc.problem(`\`${cmd} -C\` is refused, because it runs a command for the lines it reads`);
  // Shell options that make later words run as code (zsh's globsubst and promptsubst, an emulation that sets them).
  if (['setopt', 'unsetopt', 'emulate'].includes(cmd) || (cmd === 'set' && words.slice(at + 1).some((w) => /^[-+]o/.test(w)))) acc.problem(`\`${cmd}\` is refused inside a run, because a shell option (such as globsubst or promptsubst) can make later words run as code`);
  if (['[[', 'test', '['].includes(cmd)) {
    words.forEach((w, k) => {
      if (ARITH_TESTS.has(w) && ![words[k - 1], words[k + 1]].every((x) => /^-?[0-9]+$/.test(x ?? ''))) acc.problem(`an arithmetic test (\`${w}\`) on anything but plain numbers is refused, because it can run a value as code`);
    });
  }
  const shells = words.filter(isShellName);
  if (shells.length) {
    const hasC = words.some((x, k) => k > words.indexOf(shells[0]) && /^-[A-Za-z]*c[A-Za-z]*$/.test(x));
    if (words.some((w) => ['xargs', 'parallel'].includes(baseName(w)))) acc.problem('a shell run by `xargs` is refused, because the commands it runs are not on the line');
    else if (piped && !hasC) acc.problem('a shell that reads its commands from a pipe is refused, because the commands it runs are not on the line');
    if (words.some((w) => /^\/dev\/(?:stdin|fd\/0)$|^\/proc\//.test(w))) acc.problem('a shell that reads its commands from `/dev/stdin` is refused, because the commands it runs are not on the line');
    // A shell reads the heredoc or here-string it is fed as commands.
    for (const f of fed) acc.carried.add(f.text);
  }
  for (const c of carriedLines(words, acc.problem)) acc.carried.add(c);
}
// Every reading of `line`, and of each line it carries, into `acc`.
function runShellReadings(line, acc, depth) {
  if (acc.seen.has(line)) return;
  acc.chars += line.length;
  if (depth > RUN_SHELL.depth || acc.seen.size >= RUN_SHELL.lines || acc.chars > RUN_SHELL.chars || Date.now() > acc.deadline) { acc.tooMuch = true; return; }
  acc.seen.add(line);
  const carried = acc.carried = new Set();
  const joined = line.replace(/\\\r?\n/g, '');
  for (const text of joined === line ? [line] : [line, joined]) {
    // bash's and zsh's redirect readings differ from main's only at `>&`, `<&`, `!` or `|` after a `>`.
    const redirs = /[<>]&|>>?[!|]|&>>?[!|]/.test(text) ? ['', 'bash', 'zsh'] : [''];
    for (const redir of redirs) {
      const parts = shellParts(text, { redir });
      if (parts.tooComplex) acc.tooComplex = true;
      if (parts.subs.length) acc.subs = true;
      for (const t of parts.redirectWrites) acc.targets.add(t);
      if (redir === '') {
        // The text the reader did not read as commands (a heredoc's) is read on its own, as inside double quotes.
        // One pass: the bodies come in the order of the text, so each is looked for after the one before.
        const kept = [];
        let from = 0;
        for (const b of parts.bodies) {
          const p = rawProblem(b.text, true);
          if (p) acc.problem(p);
          const k = b.text ? text.indexOf(b.text, from) : -1;
          if (k >= 0) { kept.push(text.slice(from, k)); from = k + b.text.length; }
          if (Date.now() > acc.deadline) { acc.tooMuch = true; return; }
        }
        kept.push(text.slice(from));
        const p = rawProblem(kept.join(''));
        if (p) acc.problem(p);
      }
      // The text each part is fed (heredocs, here-strings), grouped by part once.
      const fedTo = new Map();
      for (const f of [...parts.bodies, ...parts.herestrings]) if (f.text) { if (!fedTo.has(f.part)) fedTo.set(f.part, []); fedTo.get(f.part).push(f); }
      for (let n = 0; n < parts.length; n++) {
        partFacts(parts[n], n, parts, acc, fedTo.get(n));
        if (Date.now() > acc.deadline) { acc.tooMuch = true; return; }
      }
    }
  }
  for (const c of carried) {
    runShellReadings(c, acc, depth + 1);
    if (acc.tooMuch) return;
  }
}
function runShellVerdict(command, { cwd, runner, ctx }) {
  const problems = [];
  const r = { seen: new Set(), targets: new Set(), carried: new Set(), subs: false, cd: false, link: false, tooComplex: false, tooMuch: false, chars: 0, deadline: Date.now() + RUN_SHELL.ms, problem: (p) => problems.push(p) };
  try { runShellReadings(command, r, 0); } catch (e) {
    return runRefusal(`a shell command that cannot be read for its redirects and command substitution is refused (${e?.message ?? e})`);
  }
  if (r.tooMuch) return runRefusal('a shell command this long, or that carries this many shell lines, or nests them this deep, cannot be read for its redirects in time, so it is refused. Run each command on its own');
  if (r.tooComplex) return runRefusal('a shell command too complex to read for its redirects and command substitution is refused');
  if (r.subs) return runRefusal('a shell command with command substitution (`$( … )` or a backtick, outside single quotes) is refused, because what it runs is not known until it runs. Run each command on its own, with plain words');
  if (problems.length) return runRefusal(`a shell command is refused: ${problems[0]}`);
  if (!r.targets.size) return null;
  let top = null;
  const topOut = runner('git', ['-C', cwd, 'rev-parse', '--show-toplevel']);
  if (topOut.ok && topOut.stdout && path.isAbsolute(topOut.stdout.trim())) {
    top = topOut.stdout.trim();
    try { top = fs.realpathSync(top); } catch { /* as git gave it */ }
  }
  let product = ctx?.product ?? null;
  try { if (product) product = fs.realpathSync(product); } catch { /* as found */ }
  for (const t of r.targets) {
    const shown = `\`${String(t).slice(0, 120)}\``;
    if (!top) return runRefusal(`a shell redirect to ${shown} is refused: the command does not run in a git worktree, so where the file lands cannot be checked`);
    if (typeof ctx?.repo !== 'string' || ctx.repo === 'Product' || top === product) return runRefusal(`a shell redirect to ${shown} is refused: the command runs in the Product or in a folder that is not a registered repo's worktree`);
    if (/[$`]/.test(t)) return runRefusal(`a shell redirect to ${shown} is refused: the target is built when the command runs, so where it lands cannot be checked`);
    if (t.startsWith('~')) return runRefusal(`a shell redirect to ${shown} is refused: \`~\` is a home folder, outside the worktree`);
    if ([...t].some(oddChar)) return runRefusal(`a shell redirect to ${shown} is refused: a control character or an unusual space in the target makes where it lands unknown`);
    if (t.startsWith('=')) return runRefusal(`a shell redirect to ${shown} is refused: to zsh, \`=name\` is the program of that name on PATH`);
    if (/[*?[\]{}]/.test(t)) return runRefusal(`a shell redirect to ${shown} is refused: a glob or a brace in the target makes where it lands unknown`);
    if (r.link) return runRefusal(`a shell redirect to ${shown} is refused: the command may make a link (\`ln\`), so where the file lands cannot be checked`);
    if (r.cd && !path.isAbsolute(t)) return runRefusal(`a shell redirect to ${shown} is refused: the command may change folder (\`cd\`, \`env -C\`, \`find -exec\`, \`.\` or \`source\`), so where a relative target lands cannot be checked`);
    const abs = realTarget(t, cwd);
    if (abs === null) return runRefusal(`a shell redirect to ${shown}, through a link that cannot be followed, is refused`);
    const rel = path.relative(top, abs);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return runRefusal(`a shell redirect to ${shown} is refused: it writes outside the worktree. Write only to files inside the worktree, or to /dev/null`);
  }
  return null;
}

// EP-autopilot-S07 (R9, architecture D3), EP-autopilot-run-S02 (R1): whether this hook judges a command inside an
// Autopilot run — YAD_AUTOPILOT_RUN set in the hook's OWN environment (what the runner gave the agent's session).
// The marker alone decides: the lock is not read here, so a lock turned off (or unreadable) mid-run does not let a
// run session act as if it were outside one. Never read from the command line, so `env -u YAD_AUTOPILOT_RUN …`
// changes nothing; decided on the environment, never on the text (`yad un""kill` is `yad unkill`). The command and
// the folder are kept in the signature for callers.
export function guardRunFor(_command, _root, env = process.env) {
  return typeof env?.YAD_AUTOPILOT_RUN === 'string' && env.YAD_AUTOPILOT_RUN !== '';
}

// EP-autopilot-S08 (R12): the context the command rules need inside a run, or null outside one (the marker set in
// the hook's OWN environment, R1 above). `productFound` says whether a Product was found from the project folder;
// with none, `goalId` is null, so no stop record is ever written into the worktree. From the marker `<goal-id>/<run-id>`:
// the goal and run ids, each checked (a bad marker still applies the rules, and writes no record). The repo is the
// registered repo the command runs in (by its path, then by its `origin` URL), or `Product`. First (Owner decision
// 37, EP-autopilot-run-S07 T12): a story worktree sits beside its repo (`<repo>--<story>`), so neither match finds
// it; the repo the workspace file leads `findProduct` to for the run's own root is used, but only when the call
// runs in that root (both by real path) and the registry read here holds that repo's name. Its branch, whether the
// branch is pushed (an upstream, or a remote-tracking branch of the same name; null when git cannot tell) and its
// default branch, from git and the registry; and `defaultBranches`, every registered repo's default branch and the
// Product's (`main` when one is not set, or when its file cannot be read), for S2. Local git reads only: no network.
const normUrl = (u) => String(u ?? '').trim().toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '').replace(/^(?:https?:\/\/|ssh:\/\/)?(?:[^@/]+@)?/, '').replace(/:(?!\d)/, '/');
// Owner decision 38 (EP-autopilot-run-S07, T12): inside a run, the Product. The session can write
// `.sdlc/product.json` (or `hub.json`) into its own worktree, and `findProduct` stops at the first folder holding
// one, so the worktree would be the Product and its own stop file and kill switch would be read: the owner's stop
// ignored. A Product found inside the run root's own git tree (its top folder, by real path, or the root itself)
// is kept only when nothing says otherwise: it is ignored when a Product above claims that tree as a registered
// repo or its worktree (that Product is used), when the tree is a linked worktree whose main checkout is not a
// Product, or when the tree is not in git at all. Then, with no Product above that claims it, none is found and
// every call is refused as stopped. Left open: a main checkout with a Product file and nothing above is what a
// real Product looks like. → findProduct's answer, the one above, or null.
const realOf = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
const inDir = (p, dir) => p === dir || p.startsWith(`${dir}${path.sep}`);
export function runProduct(root) {
  let fp;
  try { fp = findProduct(root); } catch { return null; }
  if (!fp?.root) return fp;
  const rootAt = realOf(root);
  const productAt = realOf(fp.root);
  if (!rootAt || !productAt) return null;
  const top = gitTopOf(rootAt);
  const topAt = top ? realOf(top) : null;
  const tree = topAt ?? rootAt;
  if (!inDir(productAt, tree)) return fp;
  if (!topAt) return null;
  const above = productClaiming(tree);
  if (above) return above;
  const gitDir = linkedGitDir(topAt);
  if (gitDir) {
    const common = commonDirOf(gitDir);
    if (!common || path.basename(common) !== '.git' || !hasProduct(path.dirname(common))) return null;
  }
  return fp;
}
// The Product above `tree` that claims it (a registered repo, or a worktree of one), found as `findProduct` finds
// it from `tree` (the same walk, from the folder above): a Product folder, or a usable workspace file. Else null.
function productClaiming(tree) {
  const shared = new Set([os.homedir(), os.tmpdir()].map(realOf).filter(Boolean));
  for (let d = path.dirname(tree); ; d = path.dirname(d)) {
    if (hasProduct(d)) {
      const repo = registeredRepoHolding(d, tree) ?? (codeWorktreeOf(d, tree) || linkedRepoWorktreeOf(d, tree))?.meta ?? null;
      return repo ? { root: d, via: 'above', repo } : null;
    }
    if (fs.existsSync(path.join(d, WORKSPACE_FILE))) {
      const at = realOf(d);
      if (!at || gitTopOf(d) || shared.has(at) || path.dirname(at) === at) return null;
      const ws = readWorkspace(d);
      if (ws.problem) return null;
      const repo = registeredRepoHolding(ws.product, tree);
      if (repo) return { root: ws.product, via: 'workspace', workspace: d, repo };
      const wt = codeWorktreeOf(ws.product, tree);
      if (wt) return { root: epicProductWorktree(ws.product, wt.epic) ?? ws.product, via: 'workspace', workspace: d, repo: wt.meta };
      const plain = linkedRepoWorktreeOf(ws.product, tree);
      return plain ? { root: ws.product, via: 'workspace', workspace: d, repo: plain.meta } : null;
    }
    if (path.dirname(d) === d) return null;
  }
}
// The registry entry for the run's own worktree, from `findProduct(root)` through the workspace file; else null.
// Fails closed: no workspace file (or one `findProduct` would not read: a link, unreadable), a name the registry
// does not hold, or a call outside the root gives null, and the matches by path and `origin` URL decide. git's top
// folder for the call must be in the root too: a nested `.git` file can name a git folder whose `core.worktree` is
// outside it, and the redirect check judges targets against that top. All by real path, as the disk spells it.
function runRootEntry(fp, entries, root, here, runner) {
  if (fp?.via !== 'workspace' || typeof fp.repo?.name !== 'string' || !fp.repo.name || fp.repo.name === 'Product') return null;
  const entry = entries.find((e) => e.name === fp.repo.name) ?? null;
  if (!entry) return null;
  let top;
  let at;
  try { top = fs.realpathSync.native(root); at = fs.realpathSync.native(here); } catch { return null; }
  const inRoot = (p) => p === top || p.startsWith(`${top}${path.sep}`);
  if (!inRoot(at)) return null;
  const shown = runner('git', ['-C', here, 'rev-parse', '--show-toplevel']);
  if (!shown.ok || !shown.stdout || !path.isAbsolute(shown.stdout.trim())) return null;
  let gitTop;
  try { gitTop = fs.realpathSync.native(shown.stdout.trim()); } catch { return null; }
  return inRoot(gitTop) ? entry : null;
}
export function guardRunContext(root, cwd = root, env = process.env, _home = os.homedir(), runner = run) {
  if (!guardRunFor(null, root, env)) return null;
  let fp = null;
  try { fp = runProduct(root); } catch { /* no Product */ }
  const found = fp?.root ?? null;
  const productFound = typeof found === 'string' && found !== '';
  const product = productFound ? found : root;
  const [g, r, ...more] = String(env.YAD_AUTOPILOT_RUN).split('/');
  const goalId = productFound && !more.length && goalIdOk(g) ? g : null;
  const runId = !more.length && runIdOk(r) ? r : null;
  const here = path.resolve(cwd || root);
  const within = (dir) => here === dir || here.startsWith(`${dir}${path.sep}`);
  const reg = readJSON(path.join(product, PROJECT_FILES.reposRegistry), null);
  const entries = (Array.isArray(reg?.repos) ? reg.repos : []).filter((e) => e && typeof e.name === 'string' && e.name);
  let entry = runRootEntry(fp, entries, root, here, runner);
  if (!entry) entry = entries.find((e) => typeof e.path === 'string' && e.path && within(path.resolve(product, e.path))) ?? null;
  const git = (...args) => runner('git', ['-C', here, ...args]);
  if (!entry) {
    const origin = git('remote', 'get-url', 'origin');
    if (origin.ok && origin.stdout) entry = entries.find((e) => typeof e.git_url === 'string' && normUrl(e.git_url) === normUrl(origin.stdout)) ?? null;
  }
  const repo = entry ? entry.name : productFound && within(path.resolve(product)) ? 'Product' : null;
  const head = git('rev-parse', '--abbrev-ref', 'HEAD');
  const branch = head.ok && head.stdout && head.stdout !== 'HEAD' ? head.stdout : null;
  let pushed = null;
  if (branch) {
    if (git('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}').ok || git('rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`).ok) pushed = true;
    else if (git('rev-parse', '--git-dir').ok) pushed = false;
  }
  const branchOf = (e) => (typeof e?.default_branch === 'string' && e.default_branch ? e.default_branch : 'main');
  const defaultBranch = branchOf(entry);
  const defaultBranches = {};
  for (const e of entries) if (e.name !== 'Product' && !Object.hasOwn(defaultBranches, e.name)) defaultBranches[e.name] = branchOf(e);
  defaultBranches.Product = productFound ? branchOf(readJSON(productConfigPath(product), null)) : 'main';
  return { goalId, runId, product, productFound, repo, branch, pushed, defaultBranch, defaultBranches };
}

// EP-autopilot-S08 (review): the run context, failing closed. With the marker set, a context that cannot be worked
// out (any error) refuses the command: a run whose rules cannot be applied must not go on. With no marker, nothing
// is read and nothing changes. → { ctx } or { ctx: null, refusal }.
export const RUN_CONTEXT_REFUSAL = 'yad agent guard: inside an Autopilot run, the run\'s context could not be worked out, so its stop rules cannot be applied and the command is refused. Tell the person; they decide.';
export function runContextOrRefusal(root, cwd, env = process.env, home = os.homedir(), runner = run, make = guardRunContext) {
  try { return { ctx: make(root, cwd, env, home, runner) }; } catch (e) {
    if (typeof env?.YAD_AUTOPILOT_RUN === 'string' && env.YAD_AUTOPILOT_RUN !== '') return { ctx: null, refusal: { allow: false, message: `${RUN_CONTEXT_REFUSAL} (${e?.message ?? e})` } };
    return { ctx: null };
  }
}

// EP-autopilot-S08 (R12): a command the guard stopped inside a run → one `stop` record in the goal's run log, and
// its notice (terminal, run log, desktop). Never throws: the command is refused whatever happens here. `desktop` is
// the real osascript runner unless a test passes another.
export async function recordGuardStop(stop, ctx, { desktop, out } = {}) {
  if (!stop || !ctx?.goalId) return null;
  try {
    const N = await import('./auto/notify.mjs');
    return N.fireStop(ctx.product, ctx.goalId, { rule: stop.rule, trigger: stop.trigger, run: ctx.runId, desktop: desktop === undefined ? N.desktopRunner : desktop, ...(out ? { out } : {}) });
  } catch (e) {
    note(`yad agent guard: the Autopilot stop could not be recorded (${e?.message ?? e}); the command was refused anyway`);
    return null;
  }
}

// The worker's limits: well above what the longest ordinary line takes (about 400 MB, under a second), and a
// wall clock past two of the guard's own 5 s budgets (pre-approval judges the line again), with slack. Past it
// with a verdict given, the verdict stands, not pre-approved; with none, the line is refused.
export const GUARD_HEAP_MB = 1024;
export const GUARD_WALL_MS = 2 * JUDGE_BUDGET_MS + 2000;
const NOT_JUDGED = (why) => ({ allow: false, message: `yad agent guard: this command could not be judged (${why}). Run it as separate commands, shorter, or ask the person to run it.` });
// The verdict (and pre-approval) for `command`, judged in a worker; a refusal when the worker does not answer.
export function judgeInWorker(command, preapproval, { heapMb = GUARD_HEAP_MB, wallMs = GUARD_WALL_MS, inRun: inside = false, run: runCtx = null } = {}) {
  return new Promise((resolve) => {
    let done = false;
    let worker = null;
    let timer = null;
    // The verdict, once the worker has given it: after it, only pre-approval can be lost (it is then not given).
    let verdict = null;
    const lost = (why) => (verdict ? { verdict, pre: null } : { verdict: NOT_JUDGED(why), pre: null });
    const finish = (answer) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (worker) worker.terminate().catch(() => {});
      resolve(answer);
    };
    try {
      worker = new Worker(new URL('./agent-guard-worker.mjs', import.meta.url), { workerData: { command, preapproval, inRun: inside === true, run: runCtx && typeof runCtx === 'object' ? runCtx : null }, resourceLimits: { maxOldGenerationSizeMb: heapMb } });
    } catch (e) {
      finish({ verdict: NOT_JUDGED(e?.message ?? String(e)), pre: null });
      return;
    }
    timer = setTimeout(() => finish(lost(`no answer in ${wallMs / 1000} s`)), wallMs);
    worker.on('message', (m) => {
      if (!verdict) {
        if (!m || typeof m.verdict?.allow !== 'boolean') { finish({ verdict: NOT_JUDGED('no verdict'), pre: null }); return; }
        verdict = m.verdict;
        if (!verdict.allow || !preapproval) finish({ verdict, pre: null });
        return;
      }
      finish({ verdict, pre: m?.pre ?? null });
    });
    worker.once('error', (e) => finish(lost(e?.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'it ran out of memory' : (e?.message ?? String(e)))));
    worker.once('exit', (code) => finish(lost(`the judge stopped (${code})`)));
  });
}

// Claude Code's PreToolUse answer that skips the permission prompt. A team's own `deny` or `ask` rule still wins.
export const claudePreapproval = (reason) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow',
  permissionDecisionReason: `yad agent guard: a read-only command (${reason}), pre-approved (E167; YAD_NO_PREAPPROVE=1 turns this off)` } });
