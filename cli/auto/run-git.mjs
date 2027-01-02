// EP-autopilot-run-S08 (R15–R18; Owner decision 14): the runner's own git. A session can run repo code it edited,
// and that code can write the session worktree's git settings and hooks. Several settings run a program or rewrite
// a URL even under `-c` flags. So the runner keeps git in two places:
//   - the session worktree, where every git command runs in the credential-free environment (`cleanGit`: cleanEnv
//     with `forChecks: true`, no login of any kind), so code a setting starts there has no login to use;
//   - the runner clone (`runnerClone`), a blob-less clone from the repo's URL into a 0700 folder with a random
//     name, whose git settings are only what `git clone` writes (plus the owner's global ones). The runner applies
//     the change (`applyPatch`), commits and pushes (`pushExact`) only there, with the owner's login.
// The change crosses as a patch (`patchOf`, built with a temporary index), and the worktree takes the commit back by
// a fetch from the clone's path and a check of its SHA (`takeCommit`). The git watch (`gitSnapshot`, `gitWatch`)
// hashes the settings and hooks of both places with plain file reads, never git.
//
// Every git call here is `spawnSync` with an argument array (never a shell), the absolute path of git, absolute
// folders, and a time limit (SIGKILL at the limit). A call answers `{ ok, code, stdout, stderr, timedOut, why }`;
// the exported functions answer `{ ok: true, … }` or `{ ok: false, why }` and never throw for a git failure.
//
// What this does NOT stop (see also session-env.mjs, R7c):
//   - a process of the same user can still find the runner clone (a listing of the temp folder, `ps` while a git
//     command that names it runs). Its random name only stops a guess; the git watch sees a change to it;
//   - the time limit kills git itself with SIGKILL, not a hook or helper git started: such a child can outlive it;
//   - `gitWatch` follows the `include.path` and `includeIf.*.path` lines it can parse. A line in a form it does not
//     read is missed, and the file it names is not watched (the config file itself still is);
//   - a `.gitattributes` `diff=` or `merge=` driver is not refused: only `filter=` (R18).
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rmTree } from '../lib.mjs';
import { GIT_PLACE_VARS, cleanEnv } from './session-env.mjs';

// The time limit of one local git command, and of one that reaches a remote (clone, push).
export const GIT_TIMEOUT_MS = 2 * 60_000;
export const NET_TIMEOUT_MS = 10 * 60_000;
// The largest output kept from one git command (a patch is the biggest). Past it the call fails.
export const GIT_MAX_BYTES = 256 * 1024 * 1024;

// The variables removed from every git environment here, on top of GIT_PLACE_VARS: they change which objects git
// shows (`git replace`) or which config it reads.
const MORE_PLACE_VARS = ['GIT_REPLACE_REF_BASE', 'GIT_CONFIG_PARAMETERS'];
// A full commit id (SHA-1 or SHA-256).
const COMMIT_ID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const ZERO_ID = /^0+$/;
// The hardening a worktree command gets where it applies: no hook, no fsmonitor program, no reflog that would keep
// the clone's path. Not the wall (the credential-free environment is), only less for a session's code to see.
const QUIET_WORKTREE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.logAllRefUpdates=false', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false'];

const refuse = (why) => ({ ok: false, why });
const isAbs = (p) => typeof p === 'string' && p !== '' && path.isAbsolute(p) && !p.includes('\0');
const hex = (n) => crypto.randomBytes(n).toString('hex');

// The absolute path of the first `git` on `env.PATH` that this user may run, or null. Only absolute PATH folders
// are read: a relative one would depend on the working folder.
export function gitPath(env = process.env) {
  for (const dir of String(env?.PATH ?? '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;
    const p = path.join(dir, process.platform === 'win32' ? 'git.exe' : 'git');
    try { if (fs.statSync(p).isFile()) { fs.accessSync(p, fs.constants.X_OK); return p; } } catch { /* next folder */ }
  }
  return null;
}

// One git command: `git -C <dir> <args>`, with `env` as the whole environment. `input` is written to its
// standard input (a Buffer or text). The output is kept as bytes: a patch is not always text.
function runGit(git, dir, args, { env, timeoutMs = GIT_TIMEOUT_MS, input } = {}) {
  if (!isAbs(git)) return { ok: false, code: null, stdout: Buffer.alloc(0), stderr: '', timedOut: false, why: 'git was not found on PATH (an absolute path is needed)' };
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) return { ok: false, code: null, stdout: Buffer.alloc(0), stderr: '', timedOut: false, why: 'timeoutMs must be a whole number of 1 or more' };
  const r = spawnSync(git, ['-C', dir, ...args], {
    env, input, timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: GIT_MAX_BYTES, windowsHide: true,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  });
  const stdout = r.stdout ?? Buffer.alloc(0);
  const stderr = String(r.stderr ?? '').trim();
  const timedOut = r.error?.code === 'ETIMEDOUT';
  const ok = !r.error && r.status === 0;
  const why = ok ? null
    : timedOut ? `git took longer than its time limit (${timeoutMs} ms)`
    : r.error ? `git could not run: ${r.error.message}`
    : `git exited ${r.status}${stderr ? `: ${stderr.split('\n').slice(-3).join(' ')}` : ''}`;
  return { ok, code: r.status, stdout, stderr, timedOut, why };
}
const text = (r) => r.stdout.toString('utf8');

// The owner's environment for git with the login, in the runner clone: the owner's own variables, minus those
// that point git at another repo or at other objects, and no terminal prompt (a run has no one to answer it).
export function ownerGitEnv(base = process.env) {
  const env = Object.create(null);
  for (const k of Object.keys(base ?? {})) if (typeof base[k] === 'string') env[k] = base[k];
  for (const k of [...GIT_PLACE_VARS, ...MORE_PLACE_VARS]) delete env[k];
  env.GIT_NO_REPLACE_OBJECTS = '1';
  env.GIT_TERMINAL_PROMPT = '0';
  return env;
}

// The credential-free environment for git in a session worktree (R15): cleanEnv with `forChecks: true` (no GitHub,
// GitLab, Claude, Codex or cloud login, git's helpers cleared), the place variables removed, replace refs off, and
// only the `file` transport allowed (GIT_ALLOW_PROTOCOL wins over any `protocol.*` setting a session wrote, so a
// rewritten URL cannot start `ext::` or reach the network). `zdotDir` is required (S07's hand-over, R11).
// Throws on a bad marker, `emptyDir` or `zdotDir`.
export function cleanGitEnv(base, { marker, emptyDir, zdotDir } = {}) {
  if (!isAbs(zdotDir)) throw new Error('zdotDir must be the absolute path of a folder of its own (makeZdotDir)');
  const env = cleanEnv(base, { marker, emptyDir, zdotDir, forChecks: true });
  for (const k of [...GIT_PLACE_VARS, ...MORE_PLACE_VARS]) delete env[k];
  env.GIT_NO_REPLACE_OBJECTS = '1';
  env.GIT_ALLOW_PROTOCOL = 'file';
  return env;
}

// R15: one git command in the session worktree, credential-free. `args` is the argument array after
// `git -C <worktree>`. `indexFile` (an absolute path) sets GIT_INDEX_FILE, for patchOf. `env` is the owner's
// environment the clean one is made from; `git` the absolute path of git (found on `env.PATH` when not given).
export function cleanGit(worktree, args, { marker, emptyDir, zdotDir, env = process.env, git, timeoutMs = GIT_TIMEOUT_MS, input, indexFile } = {}) {
  if (!isAbs(worktree)) return refuse('the worktree must be an absolute path');
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string' || a.includes('\0'))) return refuse('the git arguments must be an array of text');
  if (indexFile !== undefined && !isAbs(indexFile)) return refuse('indexFile must be an absolute path');
  let childEnv;
  try { childEnv = cleanGitEnv(env, { marker, emptyDir, zdotDir }); } catch (e) { return refuse(e.message); }
  if (indexFile !== undefined) childEnv.GIT_INDEX_FILE = indexFile;
  return runGit(git ?? gitPath(env), worktree, args, { env: childEnv, timeoutMs, input });
}

// The URL forms the runner clones from and pushes to: https, ssh (`ssh://` or `user@host:path`) and `file://` (a
// local bare repo, as the end-to-end tests use). Never a plain local path (git would hard-link or `--reference` it),
// an option, a `<transport>::` address, or text with a control character.
export function repoUrlOk(url) {
  if (typeof url !== 'string' || url === '' || url.length > 2048 || /[\0-\x20\x7f]/.test(url) || url.startsWith('-')) return false;
  if (/^(?:https|ssh|file):\/\/[^/]*\/./.test(url)) return !url.includes('::');
  return /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[^/-]/.test(url) && !url.includes('::');
}

// A branch name the runner makes: letters, digits and `. _ - /`, no empty part, no `..`, no part starting with
// `.` or `-`, no `.lock` ending. Stricter than git's own rule.
export function branchOk(b) {
  if (typeof b !== 'string' || b === '' || b.length > 200 || !/^[A-Za-z0-9._/-]+$/.test(b) || b.includes('..') || b.endsWith('.lock')) return false;
  return b.split('/').every((part) => part !== '' && !part.startsWith('.') && !part.startsWith('-'));
}

// R15: the runner clone. A blob-less clone (`--filter=blob:none`, never `--reference`) of `url` into a new folder
// under `tmp` with a random name (16 random hex digits, then mkdtemp's own), mode 0700. Nothing is added to its
// config: no `-c` on the clone and no `git config` after it. Runs with the owner's login (`env`, the owner's own
// environment). Answers `{ ok: true, dir }` (the real path) or `{ ok: false, why }`, with the folder removed.
export function runnerClone(url, { tmp = os.tmpdir(), env = process.env, git, timeoutMs = NET_TIMEOUT_MS } = {}) {
  if (!repoUrlOk(url)) return refuse('the repo URL must be an https, ssh or file:// URL');
  if (!isAbs(tmp)) return refuse('tmp must be an absolute path');
  let dir;
  try {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, `yad-rc-${hex(8)}-`)));
    fs.chmodSync(dir, 0o700);
  } catch (e) { return refuse(`the runner clone's folder could not be made: ${e.message}`); }
  const r = runGit(git ?? gitPath(env), dir, ['clone', '--quiet', '--filter=blob:none', '--', url, dir], { env: ownerGitEnv(env), timeoutMs });
  if (!r.ok) { removeRunnerClone(dir); return refuse(`the runner clone could not be made: ${r.why}`); }
  return { ok: true, dir };
}

// Removes a runner clone (R15: when the lane's PR is open, when the run stops or ends, and on a signal).
export function removeRunnerClone(dir) {
  if (!isAbs(dir)) return;
  try { rmTree(dir, { within: path.dirname(dir) }); } catch { /* S09 cleans what is left */ }
}

// R16: the session's change as a binary patch against `base` (a full commit id), built in the session worktree
// with a temporary index: `git read-tree <base>` into a new index (never a copy of the worktree's, whose
// assume-unchanged and skip-worktree bits a session could set), `git add -A`, then `git diff --cached --binary`
// with `--no-ext-diff --no-textconv`, fixed prefixes, no renames, git's own path order (`-O/dev/null`) and the short
// submodule form, so no setting the session wrote changes the patch's shape. Credential-free; the worktree's own index is not touched. `opts` are
// cleanGit's, plus `tmp` for the index's folder. Answers `{ ok: true, patch }` (a Buffer, empty for no change).
export function patchOf(worktree, base, opts = {}) {
  if (typeof base !== 'string' || !COMMIT_ID.test(base)) return refuse('base must be a full commit id');
  const tmp = opts.tmp ?? os.tmpdir();
  if (!isAbs(tmp)) return refuse('tmp must be an absolute path');
  let dir;
  try {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'yad-patch-')));
    fs.chmodSync(dir, 0o700);
  } catch (e) { return refuse(`the temporary index's folder could not be made: ${e.message}`); }
  try {
    const o = { ...opts, indexFile: path.join(dir, 'index') };
    const seed = cleanGit(worktree, [...QUIET_WORKTREE, 'read-tree', base], o);
    if (!seed.ok) return refuse(`the temporary index could not be made: ${seed.why}`);
    const add = cleanGit(worktree, [...QUIET_WORKTREE, 'add', '-A'], o);
    if (!add.ok) return refuse(`the change could not be staged in the temporary index: ${add.why}`);
    const diff = cleanGit(worktree, [...QUIET_WORKTREE, 'diff', '--cached', '--binary', '--full-index', '--no-ext-diff', '--no-textconv',
      '--no-color', '--no-renames', '--no-relative', '--src-prefix=a/', '--dst-prefix=b/', '--submodule=short', '--ignore-submodules=none', '-O/dev/null', base, '--'], o);
    if (!diff.ok) return refuse(`the patch could not be made: ${diff.why}`);
    return { ok: true, patch: diff.stdout };
  } finally {
    try { rmTree(dir, { within: tmp }); } catch { /* left in the temp folder */ }
  }
}

// One entry of `git diff --raw -z --no-renames`: `{ status, path, oldMode, newMode, oldSha, newSha }`.
export function parseRaw(buf) {
  const parts = buf.toString('utf8').split('\0');
  const out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const m = /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])\d*$/.exec(parts[i]);
    if (!m) break;
    out.push({ status: m[5], path: parts[i + 1], oldMode: m[1], newMode: m[2], oldSha: m[3], newSha: m[4] });
  }
  return out;
}

// The `filter=` lines of a `.gitattributes` text: each line that is not a comment and names `filter=`, trimmed.
const filterLines = (t) => new Set(String(t).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && /(?:^|\s)filter=/.test(l)));
// A path part as a case-insensitive disk (macOS, Windows) sees it: lower case, and without the code points HFS+
// ignores in a name (git's own list, `is_hfs_dotgit`), so `.GitAttributes` or `.git\u200cmodules` is caught too.
const folded = (part) => part.replace(/[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, '').toLowerCase();
const baseName = (p) => folded(p.split('/').pop());
const hasGitPart = (p) => p.split('/').some((part) => folded(part) === '.git');

// R18: what in the applied list is refused, or null. `.gitmodules`, a submodule entry (mode 160000 on either side)
// and a `.gitattributes` with a new or changed `filter=` line are refused unless `declared` names that path: a
// filter runs the owner's own filter program on session-written input. A path with a `.git` part is refused
// always (git apply refuses it first; this is the second wall).
function refusedIn(files, declared, blobText) {
  const ok = (p) => declared.includes(p);
  for (const f of files) {
    if (hasGitPart(f.path)) return `the patch writes inside .git (${f.path})`;
    if (baseName(f.path) === '.gitmodules' && !ok(f.path)) return `the patch changes ${f.path}, which the task does not declare`;
    if ((f.oldMode === '160000' || f.newMode === '160000') && !ok(f.path)) return `the patch changes a submodule entry (${f.path}), which the task does not declare`;
    if (baseName(f.path) === '.gitattributes' && f.status !== 'D' && !ok(f.path)) {
      const now = blobText(f.newSha);
      if (now === null) return `the new ${f.path} could not be read`;
      const before = ZERO_ID.test(f.oldSha) ? '' : blobText(f.oldSha);
      if (before === null) return `the old ${f.path} could not be read`;
      const old = filterLines(before);
      if ([...filterLines(now)].some((l) => !old.has(l))) return `the patch adds a filter= line to ${f.path}, which the task does not declare`;
    }
  }
  return null;
}

// R16 and R18: applies `patch` in the runner clone with `git apply --index --binary` (which refuses a path in
// `.git`, or one beyond a link), reads the list the clone then holds (`git diff --cached --raw -z --no-renames`),
// and checks it: the refusals above, then `check(files)` (the caller's S4 and S5 path rules: it answers a reason
// or null). A hit undoes the apply (`git reset --hard HEAD`, `git clean -fd`) and nothing is committed. Runs with
// the owner's environment (the clone is the runner's own; call gitWatch first). Answers `{ ok: true, files }`,
// `{ ok: false, refused, files, undone }` for a hit, or `{ ok: false, why }` for a patch git would not apply.
export function applyPatch(clone, patch, { declared = [], check, env = process.env, git, timeoutMs = GIT_TIMEOUT_MS } = {}) {
  if (!isAbs(clone)) return refuse('the runner clone must be an absolute path');
  if (!(Buffer.isBuffer(patch) || typeof patch === 'string') || patch.length === 0) return refuse('there is no patch to apply');
  if (!Array.isArray(declared) || declared.some((p) => typeof p !== 'string')) return refuse('declared must be a list of paths');
  const gitBin = git ?? gitPath(env);
  // No lazy fetch while the blobs are read: a blob-less clone would otherwise fetch a missing one with the login.
  const o = { env: { ...ownerGitEnv(env), GIT_NO_LAZY_FETCH: '1' }, timeoutMs };
  const applied = runGit(gitBin, clone, ['apply', '--index', '--binary', '--whitespace=nowarn', '-'], { ...o, input: patch });
  if (!applied.ok) return refuse(`the patch could not be applied in the runner clone: ${applied.why}`);
  const undo = () => {
    const a = runGit(gitBin, clone, ['reset', '--hard', '--quiet', 'HEAD'], o);
    const b = runGit(gitBin, clone, ['clean', '-fdq'], o);
    const s = runGit(gitBin, clone, ['status', '--porcelain', '--untracked-files=all'], o);
    return a.ok && b.ok && s.ok && s.stdout.length === 0;
  };
  const listed = runGit(gitBin, clone, ['diff', '--cached', '--raw', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', 'HEAD', '--'], o);
  if (!listed.ok) return { ok: false, refused: `the applied list could not be read: ${listed.why}`, files: [], undone: undo() };
  const files = parseRaw(listed.stdout);
  const blobText = (sha) => { const r = runGit(gitBin, clone, ['cat-file', 'blob', sha], o); return r.ok ? text(r) : null; };
  let hit = refusedIn(files, declared, blobText);
  if (!hit && typeof check === 'function') {
    try { hit = check(files.map((f) => ({ ...f }))) || null; } catch (e) { hit = `the path rules failed: ${e.message}`; }
  }
  if (hit) return { ok: false, refused: String(hit), files, undone: undo() };
  return { ok: true, files };
}

// R16: the session worktree takes the commit the runner made. Credential-free, with no hook, no fsmonitor and no
// reflog: `git fetch <clone> +refs/heads/<branch>:<a temporary ref>` (no FETCH_HEAD written, only the `file`
// transport), a check that the fetched commit is `sha`, then `git reset --hard <sha>` and a check of HEAD. The
// temporary ref is removed whatever happens. `opts` are cleanGit's. Answers `{ ok: true, sha }` or `{ ok: false, why }`.
export function takeCommit(worktree, clone, branch, sha, opts = {}) {
  if (!isAbs(clone)) return refuse('the runner clone must be an absolute path');
  if (!branchOk(branch)) return refuse('the branch name is not one the runner makes');
  if (typeof sha !== 'string' || !COMMIT_ID.test(sha)) return refuse('sha must be a full commit id');
  const ref = `refs/yad-take/${hex(8)}`;
  try {
    const fetched = cleanGit(worktree, [...QUIET_WORKTREE, 'fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules',
      '--', clone, `+refs/heads/${branch}:${ref}`], opts);
    if (!fetched.ok) return refuse(`the worktree could not fetch the commit from the runner clone: ${fetched.why}`);
    const got = cleanGit(worktree, [...QUIET_WORKTREE, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`], opts);
    const head = got.ok ? text(got).trim() : '';
    if (head !== sha) return refuse(`the fetched commit is ${head || 'unknown'}, not the one the runner made (${sha})`);
    const reset = cleanGit(worktree, [...QUIET_WORKTREE, 'reset', '--hard', '--quiet', sha], opts);
    if (!reset.ok) return refuse(`the worktree could not move to the commit: ${reset.why}`);
    const now = cleanGit(worktree, [...QUIET_WORKTREE, 'rev-parse', '--verify', 'HEAD'], opts);
    if (!now.ok || text(now).trim() !== sha) return refuse('the worktree\'s HEAD is not the commit after the reset');
    return { ok: true, sha };
  } finally {
    cleanGit(worktree, [...QUIET_WORKTREE, 'update-ref', '-d', ref], opts);
  }
}

// R18: pushes exactly `sha` from the runner clone to `url` as `refs/heads/<branch>`, nothing else: no tags
// (`--no-follow-tags`), no submodules. With the owner's own environment, so the owner's normal credential helper
// (from their global config; the clone's own config names none) gives the login. The commit must be in the clone.
// Answers `{ ok: true }` or `{ ok: false, why }`.
export function pushExact(clone, url, sha, branch, { env = process.env, git, timeoutMs = NET_TIMEOUT_MS } = {}) {
  if (!isAbs(clone)) return refuse('the runner clone must be an absolute path');
  if (!repoUrlOk(url)) return refuse('the repo URL must be an https, ssh or file:// URL');
  if (!branchOk(branch)) return refuse('the branch name is not one the runner makes');
  if (typeof sha !== 'string' || !COMMIT_ID.test(sha)) return refuse('sha must be a full commit id');
  const gitBin = git ?? gitPath(env);
  const genv = ownerGitEnv(env);
  const has = runGit(gitBin, clone, ['cat-file', '-e', `${sha}^{commit}`], { env: { ...genv, GIT_NO_LAZY_FETCH: '1' }, timeoutMs: Math.min(timeoutMs, GIT_TIMEOUT_MS) });
  if (!has.ok) return refuse(`the commit ${sha} is not in the runner clone`);
  const r = runGit(gitBin, clone, ['push', '--quiet', '--porcelain', '--no-follow-tags', '--recurse-submodules=no', '--', url, `${sha}:refs/heads/${branch}`], { env: genv, timeoutMs });
  return r.ok ? { ok: true } : refuse(`the push failed: ${r.why}`);
}

// ---- the git watch (R17) --------------------------------------------------------------------------------------

// The places of a checkout, read from files only: `{ workTree, gitDir, commonDir }`. For a linked worktree, `.git`
// is a file `gitdir: <path>` and the git folder holds `commondir`; for a main checkout or a clone, `.git` is the
// folder itself. Throws when `.git` is neither.
export function gitPlaces(dir) {
  if (!isAbs(dir)) throw new Error('the checkout must be an absolute path');
  const dotGit = path.join(dir, '.git');
  const st = fs.lstatSync(dotGit);
  if (st.isDirectory()) return { workTree: dir, gitDir: dotGit, commonDir: dotGit };
  if (!st.isFile()) throw new Error(`${dotGit} is neither a folder nor a file`);
  const m = /^gitdir:\s*(.+?)\s*$/m.exec(readSmall(dotGit));
  if (!m) throw new Error(`${dotGit} names no gitdir`);
  const gitDir = path.resolve(dir, m[1]);
  let commonDir = gitDir;
  const cd = path.join(gitDir, 'commondir');
  if (isPlainFileAt(cd)) commonDir = path.resolve(gitDir, readSmall(cd).trim());
  return { workTree: dir, gitDir, commonDir };
}

function isPlainFileAt(p) { try { return fs.lstatSync(p).isFile(); } catch { return false; } }

// Reads a regular file without following a link and without waiting on a pipe: O_NOFOLLOW and O_NONBLOCK, then
// fstat. Answers the bytes, or throws.
function readFileBytes(p) {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
  const fd = fs.openSync(p, flags);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error(`${p} is not a file`);
    const chunks = [];
    const buf = Buffer.alloc(64 * 1024);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) chunks.push(Buffer.from(buf.subarray(0, n)));
    return Buffer.concat(chunks);
  } finally { fs.closeSync(fd); }
}
const readSmall = (p) => readFileBytes(p).toString('utf8');

// One path's fact, for the snapshot: `missing`, `dir:<mode>`, `file:<mode>:<sha256>`, `link:<target>`, `other`,
// or `unreadable:<code>`. A link is never followed.
function factOf(p) {
  let st;
  try { st = fs.lstatSync(p); } catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? 'missing' : `unreadable:${e.code ?? 'error'}`; }
  const mode = (st.mode & 0o7777).toString(8);
  if (st.isSymbolicLink()) { try { return `link:${fs.readlinkSync(p)}`; } catch (e) { return `unreadable:${e.code ?? 'error'}`; } }
  if (st.isDirectory()) return `dir:${mode}`;
  if (!st.isFile()) return 'other';
  try { return `file:${mode}:${crypto.createHash('sha256').update(readFileBytes(p)).digest('hex')}`; } catch (e) { return `unreadable:${e.code ?? 'error'}`; }
}

// The most entries one watched folder may hold before the rest is summed up as one fact.
const TREE_LIMIT = 20_000;
function addTree(files, root) {
  let count = 0;
  const walk = (p) => {
    const f = factOf(p);
    files[p] = f;
    if (!f.startsWith('dir:')) return;
    let names;
    try { names = fs.readdirSync(p).sort(); } catch (e) { files[p] = `unreadable:${e.code ?? 'error'}`; return; }
    for (const n of names) {
      if (++count > TREE_LIMIT) { files[`${root}/…`] = 'too-many'; return; }
      walk(path.join(p, n));
    }
  };
  walk(root);
}

// A git config value as git reads it: quotes removed, `\\ \" \n \t \b` escapes, a `#` or `;` outside quotes
// starts a comment. Answers the text.
function configValue(raw) {
  let out = '';
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '\\' && i + 1 < raw.length) { const n = raw[++i]; out += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'b' ? '\b' : n; continue; }
    if (c === '"') { quoted = !quoted; continue; }
    if (!quoted && (c === '#' || c === ';')) break;
    out += c;
  }
  return out.trim();
}

// The files a config text includes: every `path` key under an `[include]` or `[includeIf "…"]` section (or the
// old `[includeIf.…]` form), resolved as git does: `~/` under `home`, a relative path from the file's folder.
export function includesOf(configText, file, home = os.homedir()) {
  const out = [];
  let section = '';
  const lines = String(configText).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    while (/\\$/.test(line) && i + 1 < lines.length) line = line.slice(0, -1) + lines[++i];
    let rest = line;
    const h = /^\s*\[\s*([A-Za-z0-9.-]+)(?:\s+"(?:[^"\\]|\\.)*")?\s*\]/.exec(line);
    if (h) { section = h[1].toLowerCase(); rest = line.slice(h[0].length); }
    const k = /^\s*([A-Za-z][A-Za-z0-9-]*)\s*=(.*)$/.exec(rest);
    if (!k || k[1].toLowerCase() !== 'path' || !/^include(?:if)?(?:\.|$)/.test(section)) continue;
    const v = configValue(k[2]);
    if (!v) continue;
    out.push(v.startsWith('~/') ? path.join(home, v.slice(2)) : path.resolve(path.dirname(file), v));
  }
  return out;
}

// R17: the git watch's snapshot of one checkout, from plain file reads (no git): the `.git` entry, the git folder's
// `commondir`, the common dir's `config`, the `config.worktree` of the git folder (and of the common dir), every
// file an include line of them names (and of those, to git's own depth of 10), `hooks/` and `info/attributes` in
// the common dir, and the tracked hook folders `.husky/` and `.githooks/`. `places` (gitPlaces) may be given, so a
// later snapshot reads the same files whatever a session wrote into `.git`. Answers `{ places, home, files }`, with
// `files` mapping each absolute path to its fact; a JSON value, to keep outside the repo.
export function gitSnapshot(dir, { places, home = os.homedir() } = {}) {
  const p = places ?? gitPlaces(dir);
  const files = Object.create(null);
  const add = (f) => { if (!(f in files)) files[f] = factOf(f); };
  add(path.join(p.workTree, '.git'));
  add(path.join(p.gitDir, 'commondir'));
  const configs = [path.join(p.commonDir, 'config'), path.join(p.gitDir, 'config.worktree'), path.join(p.commonDir, 'config.worktree')];
  const seen = new Set();
  const follow = (f, depth) => {
    if (seen.has(f)) return;
    seen.add(f);
    add(f);
    if (depth >= 10 || !files[f].startsWith('file:')) return;
    let t;
    try { t = readSmall(f); } catch { return; }
    for (const inc of includesOf(t, f, home)) follow(inc, depth + 1);
  };
  for (const c of configs) follow(c, 0);
  addTree(files, path.join(p.commonDir, 'hooks'));
  add(path.join(p.commonDir, 'info', 'attributes'));
  addTree(files, path.join(p.workTree, '.husky'));
  addTree(files, path.join(p.workTree, '.githooks'));
  const sorted = {};
  for (const k of Object.keys(files).sort()) sorted[k] = files[k];
  return { places: { ...p }, home, files: sorted };
}

// R17: compares a checkout with an earlier snapshot, reading the same places again. Answers `{ changed, snapshot }`:
// `changed` the sorted paths whose fact differs, or that only one of the two has (an include line added or
// removed); `snapshot` the new one.
export function gitWatch(before) {
  if (!before?.places || !before.files) throw new Error('gitWatch needs a snapshot from gitSnapshot');
  const snapshot = gitSnapshot(before.places.workTree, { places: before.places, home: before.home });
  const keys = new Set([...Object.keys(before.files), ...Object.keys(snapshot.files)]);
  const changed = [...keys].filter((k) => before.files[k] !== snapshot.files[k]).sort();
  return { changed, snapshot };
}
