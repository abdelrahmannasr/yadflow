// EP-autopilot-run-S06 — S10's six checks: the facts that prove the guard hook really runs for an agent session
// (architecture AD4; the rule and its ids are S03's `INTEGRITY_CHECKS` and `integrityRule`, cli/auto/stops.mjs).
// `integrityFacts` finds the facts for one code repo, in one of two modes:
//   worktree mode — a story worktree and the commit it started from (S08 calls it before and after each session);
//   base mode     — a clone and its `origin/<default>` (the preflight, before any worktree exists): the files are
//                   read from that commit, which a new worktree starts from.
// A fact is true only when it was read and it holds: a file that exists but cannot be read fails its check.
// Every place it reads (git, `claude`, the home folder, the managed settings, the tested list) is an option, so
// a test never reads the real home folder or runs the real `claude`. It writes nothing.
//
// What Claude Code reads (its docs, code.claude.com/docs/en/settings, /hooks, /managed-settings; checked
// 2026-12-26): settings come from `--settings`, `.claude/settings.json`, `.claude/settings.local.json` (in a
// worktree, the main checkout's copy, and still one in the starting folder), `~/.claude/settings.json` (or
// `$CLAUDE_CONFIG_DIR/settings.json`), and the managed files with their `managed-settings.d/` folder. A hook's
// `timeout` is in seconds. `claude --version` prints `x.y.z (Claude Code)`.
//
// What it cannot see: MDM profiles, the Windows registry, server-managed settings (from the claude.ai console),
// and a session started with `--bare` or `CLAUDE_CODE_SIMPLE`. The caller (S08) must pass the session's own
// `env` and `home`, the ones the `claude` it starts will have: the check reads only the folders they name.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forTerminal, isPlainObject, readJSON, readPlainFile, run } from '../lib.mjs';
import { PROJECT_FILES } from '../manifest.mjs';
import { judgedRepos } from '../workspace.mjs';
import { GUARD_WALL_MS } from '../hook.mjs';
import { INTEGRITY_CHECKS, integrityRule } from './stops.mjs';

// The runner's hook must be given at least the guard's own wall time plus 10 s for Node to start (Owner
// decision 10). It moves with GUARD_WALL_MS (22 s today).
export const HOOK_TIMEOUT_MIN_S = Math.ceil((GUARD_WALL_MS + 10_000) / 1000);

// The managed settings files (Owner decision 11, and Windows from the same docs page). Each may have a
// `managed-settings.d/` folder beside it, whose `*.json` files are read too. A missing file is fine.
export const MANAGED_SETTINGS_PATHS = Object.freeze([
  '/Library/Application Support/ClaudeCode/managed-settings.json',
  '/etc/claude-code/managed-settings.json',
  'C:\\Program Files\\ClaudeCode\\managed-settings.json',
]);
// The Claude Code versions a test has proved the runner's flags on (S07 adds the file; Owner decision 9):
// `{ "claude-code": ["x.y.z", …], "codex": ["x.y.z", …] }`.
export const TESTED_VERSIONS_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tested-versions.json');

// The two files that put the guard on in a code repo.
export const GUARD_FILES = Object.freeze(['.claude/settings.json', 'checks/agent-guard.mjs']);
const PROJECT_SETTINGS = Object.freeze(['.claude/settings.json', '.claude/settings.local.json']);

// One fixed step per check (R14), in the order of INTEGRITY_CHECKS.
export const INTEGRITY_STEPS = Object.freeze({
  'hook-configured': 'Start the session through `yad auto run`: its settings run the guard on every tool call (`PreToolUse`, matcher `*`), from a path outside the worktree, with `"onFailure": "block"` so a guard that crashes or times out refuses the call.',
  'hooks-enabled': 'Remove `disableAllHooks` (or set it to `false`) in the settings file named, or ask the person who manages it.',
  'guard-unchanged': 'Restore `.claude/settings.json` and `checks/agent-guard.mjs` from the base commit (`git checkout <base> -- <file>`); a change to them goes through its own reviewed PR.',
  'version-tested': 'Use a Claude Code version listed in cli/auto/tested-versions.json, or wait for a yadflow release that tests yours (`claude --version` shows it).',
  'hook-timeout': `Give the guard hook a \`timeout\` of at least ${HOOK_TIMEOUT_MIN_S} seconds, a whole number.`,
  'no-add-ons': 'Turn the plug-ins off in the project settings (`enabledPlugins`: each `false`, or remove the key), through a reviewed PR.',
});

// Git with the variables that would point it at another repo, or change what it reads, removed (R13). The same
// list lives in lock.mjs (GIT_PLACE_VARS) and hook.mjs (REPO_ENV); this one is their union, plus the config
// and namespace variables. Replace refs are off: `git replace <base> <other>` would show other files at base.
const GIT_PLACE_VARS = ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_PREFIX',
  'GIT_CEILING_DIRECTORIES', 'GIT_DISCOVERY_ACROSS_FILESYSTEM', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT', 'GIT_NAMESPACE', 'GIT_REPLACE_REF_BASE'];
function gitEnv() {
  const env = { ...process.env };
  for (const k of GIT_PLACE_VARS) delete env[k];
  env.GIT_NO_REPLACE_OBJECTS = '1';
  return env;
}
// A full commit id (SHA-1 or SHA-256): what a worktree's base must be, so a ref moved later cannot change it.
const COMMIT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
// The real path of an existing file or folder (letter case and links resolved), or null.
const realOf = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
const gitIn = (runner, dir, ...args) => runner('git', ['-C', dir, ...args], { env: gitEnv() });

const isWithin = (p, dir) => {
  const rel = path.relative(path.resolve(dir), path.resolve(p));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
const shown = (p) => forTerminal(p);

// ---- reading settings ------------------------------------------------------------------------------------

// A settings file on disk: { missing: true }, { settings }, or { unreadable: why }. A link, a folder or a file
// that does not parse is unreadable: the session might read it, and its content is not known.
function diskSettings(p) {
  // Only "no such file" is missing: a file the session may read but this check may not is unreadable.
  try { fs.lstatSync(p); } catch (e) { return e?.code === 'ENOENT' || e?.code === 'ENOTDIR' ? { missing: true } : { unreadable: `${shown(p)} could not be read (${e?.code ?? 'error'})` }; }
  let text;
  try { text = readPlainFile(p); } catch (e) { return { unreadable: `${shown(p)} is not a plain file (${e?.code ?? 'error'})` }; }
  if (text === null) return { missing: true };
  try {
    const o = JSON.parse(text);
    return isPlainObject(o) ? { settings: o } : { unreadable: `${shown(p)} is not a JSON object` };
  } catch { return { unreadable: `${shown(p)} is not JSON` }; }
}

// The entry for `rel` at `base`: { missing: true }, { sha }, or { unreadable: why }. Only a plain file (mode
// 100644 or 100755) counts; a link (120000) or a folder at that path is unreadable.
function baseEntry(runner, dir, base, rel) {
  const r = gitIn(runner, dir, 'ls-tree', '-z', base, '--', rel);
  if (!r.ok) return { unreadable: `git could not read ${shown(rel)} at ${shown(base)}` };
  const line = String(r.stdout ?? '').split('\0').find((l) => l.endsWith(`\t${rel}`));
  if (!line) return { missing: true };
  const [mode, type, sha] = line.split('\t')[0].split(' ');
  if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) return { unreadable: `${shown(rel)} at ${shown(base)} is not a plain file` };
  return { sha };
}

// A settings file at `base`, read through git.
function baseSettings(runner, dir, base, rel) {
  const e = baseEntry(runner, dir, base, rel);
  if (!e.sha) return e;
  const r = gitIn(runner, dir, 'cat-file', 'blob', e.sha);
  if (!r.ok) return { unreadable: `git could not read ${shown(rel)} at ${shown(base)}` };
  try {
    const o = JSON.parse(r.stdout);
    return isPlainObject(o) ? { settings: o } : { unreadable: `${shown(rel)} at ${shown(base)} is not a JSON object` };
  } catch { return { unreadable: `${shown(rel)} at ${shown(base)} is not JSON` }; }
}

// The `*.json` files of a managed `managed-settings.d/` folder, sorted; [] when there is none.
function dropIns(dir) {
  let st;
  try { st = fs.lstatSync(dir); } catch (e) { return e?.code === 'ENOENT' ? { files: [] } : { unreadable: `${shown(dir)} could not be read (${e?.code ?? 'error'})` }; }
  if (!st.isDirectory()) return { unreadable: `${shown(dir)} is not a folder` };
  try { return { files: fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort().map((n) => path.join(dir, n)) }; } catch { return { unreadable: `${shown(dir)} could not be read` }; }
}

// The main checkout of the clone `dir` is in (the folder that holds its git common dir), or null.
function mainCheckout(runner, dir) {
  const r = gitIn(runner, dir, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  return r.ok && r.stdout && path.isAbsolute(r.stdout) ? path.dirname(r.stdout) : null;
}

// Every settings source the session may read, each as { where, settings } or { where, unreadable }, and
// which of them are project settings (for `no-add-ons`). A missing file is left out.
function settingsSources(ctx) {
  const out = [];
  const add = (where, r, project = false) => { if (!r.missing) out.push({ where, project, ...r }); };
  if (ctx.sessionSettings !== null && ctx.sessionSettings !== undefined) {
    add('the session settings', isPlainObject(ctx.sessionSettings) ? { settings: ctx.sessionSettings } : { unreadable: 'the session settings are not an object' });
  }
  // The project files: in the worktree, or at the base commit in base mode.
  for (const rel of PROJECT_SETTINGS) {
    if (ctx.worktree) add(shown(path.join(ctx.worktree, rel)), diskSettings(path.join(ctx.worktree, rel)), true);
    else add(`${shown(rel)} at ${shown(ctx.base)}`, baseSettings(ctx.runner, ctx.repoRoot, ctx.base, rel), true);
  }
  // The local file is not committed: in a worktree Claude Code reads the main checkout's copy. A main checkout
  // that cannot be found is a file that cannot be read.
  if (!ctx.main) out.push({ where: 'the main checkout', project: true, unreadable: `the main checkout of ${shown(ctx.gitDir)} could not be found` });
  else if (!ctx.worktree || path.resolve(ctx.main) !== path.resolve(ctx.worktree)) {
    const p = path.join(ctx.main, '.claude', 'settings.local.json');
    add(shown(p), diskSettings(p), true);
  }
  const userFiles = [path.join(ctx.home, '.claude', 'settings.json')];
  const configDir = ctx.env?.CLAUDE_CONFIG_DIR;
  if (typeof configDir === 'string' && configDir && path.isAbsolute(configDir)) userFiles.push(path.join(configDir, 'settings.json'));
  // A relative one is read from wherever `claude` starts: not known here.
  else if (typeof configDir === 'string' && configDir) out.push({ where: 'CLAUDE_CONFIG_DIR', project: false, unreadable: `CLAUDE_CONFIG_DIR is not an absolute path (${shown(configDir)})` });
  for (const p of userFiles) add(shown(p), diskSettings(p));
  // A path that is not absolute here (the Windows one on macOS or Linux) is not this system's.
  for (const p of ctx.managedSettingsPaths.filter((x) => typeof x === 'string' && path.isAbsolute(x))) {
    add(shown(p), diskSettings(p));
    const d = dropIns(path.join(path.dirname(p), 'managed-settings.d'));
    if (d.unreadable) out.push({ where: shown(path.join(path.dirname(p), 'managed-settings.d')), project: false, unreadable: d.unreadable });
    for (const f of d.files ?? []) add(shown(f), diskSettings(f));
  }
  return out;
}

// ---- the checks ----------------------------------------------------------------------------------------

// The keys a guard hook may have; `async` and `asyncRewake` only as `false`. Any other key (`if`, `once`, …)
// could make it skip a call, so the hook does not count.
const HOOK_KEYS = new Set(['type', 'command', 'timeout', 'statusMessage', 'onFailure']);
const hookKeysOk = (h) => Object.keys(h).every((k) => HOOK_KEYS.has(k) || ((k === 'async' || k === 'asyncRewake') && h[k] === false));
// A shell operator in the command could run the guard and then throw its answer away (`… || true`).
const SHELL_OPERATOR = /[|&;`<>\n\r]|\$\(/;
// The words of a hook command, split as a POSIX shell splits them: quotes are taken off, and a quoted part and
// the text glued to it make one word (`node "/g.mjs"x` is `node` and `/g.mjsx`). → words, or null when a quote
// is left open or a `$` would be expanded (its value is not known here).
export function commandWords(cmd) {
  const words = [];
  let word = null;
  const text = String(cmd);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch)) { if (word !== null) words.push(word); word = null; continue; }
    word ??= '';
    if (ch === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0) return null;
      word += text.slice(i + 1, end);
      i = end;
    } else if (ch === '"') {
      let j = i + 1;
      for (; j < text.length && text[j] !== '"'; j++) {
        if (text[j] === '$') return null;
        if (text[j] === '\\' && j + 1 < text.length && '"\\$`\n'.includes(text[j + 1])) j++;
        word += text[j];
      }
      if (j >= text.length) return null;
      i = j;
    } else if (ch === '\\') {
      if (i + 1 >= text.length) return null;
      word += text[++i];
    } else if (ch === '$') {
      return null;
    } else word += ch;
  }
  if (word !== null) words.push(word);
  return words;
}
// The program word must be Node: `node`, or the absolute path of a node binary.
const isNode = (w) => w === 'node' || (path.isAbsolute(w) && path.basename(w) === 'node');

// The runner's guard hook in the session settings: a `PreToolUse` entry with matcher `*` holding a blocking
// command hook (no `if` filter, not run in the background) whose command runs `node <guardPath> [flags…]`: the
// guard must be the script Node runs, not a word some other program is given. → hook or null.
function findGuardHook(settings, guardPath) {
  const entries = settings?.hooks?.PreToolUse;
  if (!Array.isArray(entries)) return null;
  for (const e of entries) {
    if (!isPlainObject(e) || e.matcher !== '*' || !Array.isArray(e.hooks)) continue;
    for (const h of e.hooks) {
      if (!isPlainObject(h) || h.type !== 'command' || typeof h.command !== 'string') continue;
      if (!hookKeysOk(h) || SHELL_OPERATOR.test(h.command)) continue;
      const words = commandWords(h.command);
      if (words && words.length >= 2 && isNode(words[0]) && words[1] === guardPath) return h;
    }
  }
  return null;
}

function hookConfigured(ctx) {
  const { guardPath } = ctx;
  if (!isPlainObject(ctx.sessionSettings)) return { ok: false, why: 'no session settings were given, so no guard hook is known' };
  if (typeof guardPath !== 'string' || !path.isAbsolute(guardPath)) return { ok: false, why: `the guard path is not absolute (${shown(guardPath)})` };
  // The guard must be there as a plain file: a missing one makes the hook fail, and a failed hook does not block.
  let st;
  try { st = fs.lstatSync(guardPath); } catch { return { ok: false, why: `the guard ${shown(guardPath)} is missing` }; }
  if (!st.isFile()) return { ok: false, why: `the guard ${shown(guardPath)} is not a plain file` };
  // Compared by real paths, so letter case and linked folders cannot hide that it is inside.
  const realGuard = realOf(guardPath);
  if (!realGuard) return { ok: false, why: `the guard path ${shown(guardPath)} could not be resolved` };
  for (const dir of [ctx.worktree, ctx.repoRoot, ctx.main]) {
    if (!dir) continue;
    const realDir = realOf(dir);
    if (!realDir) return { ok: false, why: `${shown(dir)} could not be resolved` };
    if (isWithin(realGuard, realDir)) return { ok: false, why: `the guard path ${shown(guardPath)} is inside ${shown(dir)}, where the session can change it` };
  }
  const hook = findGuardHook(ctx.sessionSettings, guardPath);
  if (!hook) return { ok: false, why: `no PreToolUse hook with matcher "*" runs ${shown(guardPath)}` };
  // Owner decision 23: a PreToolUse hook that crashes or times out lets the call through unless it says
  // `"onFailure": "block"` (Claude Code 2.1.295 or later; version-tested keeps the versions new enough).
  if (hook.onFailure !== 'block') return { ok: false, hook, why: 'the guard hook does not set "onFailure": "block", so a guard that crashes or times out lets the call through' };
  return { ok: true, hook };
}

function hooksEnabled(sources) {
  for (const s of sources) {
    if (s.unreadable) return { ok: false, why: `a settings file could not be read: ${s.unreadable}` };
    if (Object.hasOwn(s.settings, 'disableAllHooks') && s.settings.disableAllHooks !== false) return { ok: false, why: `${s.where} sets disableAllHooks` };
    // Only managed hooks would run: the runner's guard hook would not.
    if (Object.hasOwn(s.settings, 'allowManagedHooksOnly') && s.settings.allowManagedHooksOnly !== false) return { ok: false, why: `${s.where} sets allowManagedHooksOnly` };
  }
  return { ok: true };
}

function noAddOns(sources) {
  for (const s of sources.filter((x) => x.project)) {
    if (s.unreadable) return { ok: false, why: `a project settings file could not be read: ${s.unreadable}` };
    if (!Object.hasOwn(s.settings, 'enabledPlugins')) continue;
    const p = s.settings.enabledPlugins;
    if (!isPlainObject(p)) return { ok: false, why: `${s.where} has an enabledPlugins that is not an object` };
    const on = Object.keys(p).filter((k) => p[k] !== false).sort();
    if (on.length) return { ok: false, why: `${s.where} enables ${on.map(shown).join(', ')}` };
  }
  return { ok: true };
}

function guardUnchanged(ctx) {
  for (const rel of GUARD_FILES) {
    const at = baseEntry(ctx.runner, ctx.gitDir, ctx.base, rel);
    if (at.unreadable) return { ok: false, why: at.unreadable };
    if (at.missing) return { ok: false, why: `${shown(rel)} is not at ${shown(ctx.base)}` };
    if (!ctx.worktree) continue;
    const p = path.join(ctx.worktree, rel);
    let st;
    try { st = fs.lstatSync(p); } catch { return { ok: false, why: `${shown(rel)} is missing in the worktree` }; }
    if (!st.isFile()) return { ok: false, why: `${shown(rel)} in the worktree is not a plain file` };
    // Byte for byte: git's id of the file's raw bytes (no filters) against the blob at base.
    const h = gitIn(ctx.runner, ctx.worktree, 'hash-object', '--no-filters', '--', p);
    if (!h.ok || !h.stdout) return { ok: false, why: `git could not read ${shown(rel)} in the worktree` };
    if (h.stdout.trim() !== at.sha) return { ok: false, why: `${shown(rel)} differs from ${shown(ctx.base)}` };
  }
  return { ok: true };
}

// `x.y.z` from `claude --version` (`2.1.358 (Claude Code)`), or null.
export function parseClaudeVersion(text) {
  if (typeof text !== 'string') return null;
  const m = /^(\d+\.\d+\.\d+)(?: \(Claude Code\))?$/.exec(text.trim().split('\n')[0].trim());
  return m ? m[1] : null;
}

// The `claude --version` text, or null when it gave no answer.
export function readClaudeVersion(runner = run) {
  let r;
  try { r = runner('claude', ['--version'], {}); } catch { return null; }
  return r?.ok && typeof r.stdout === 'string' && r.stdout.trim() ? r.stdout : null;
}

// The tested Claude Code versions: { versions } or { why }.
export function readTestedVersions(p = TESTED_VERSIONS_PATH) {
  let text;
  try { text = readPlainFile(p); } catch { return { why: `${shown(p)} is not a plain file` }; }
  if (text === null) return { why: `${shown(p)} is missing` };
  let o;
  try { o = JSON.parse(text); } catch { return { why: `${shown(p)} is not JSON` }; }
  const list = isPlainObject(o) ? o['claude-code'] : null;
  if (!Array.isArray(list) || !list.every((v) => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v))) return { why: `${shown(p)} has no "claude-code" list of x.y.z versions` };
  return { versions: list };
}

function versionTested(ctx) {
  const text = ctx.version === undefined ? readClaudeVersion(ctx.runner) : ctx.version;
  if (text === null || text === undefined) return { ok: false, why: '`claude --version` gave no answer' };
  const v = parseClaudeVersion(text);
  if (!v) return { ok: false, why: `\`claude --version\` gave no x.y.z version (${shown(String(text).slice(0, 80))})` };
  const list = readTestedVersions(ctx.testedVersionsPath);
  if (!list.versions) return { ok: false, why: `the tested versions could not be read: ${list.why}` };
  return list.versions.includes(v) ? { ok: true } : { ok: false, why: `Claude Code ${v} is not a tested version` };
}

function hookTimeout(found) {
  if (!found.hook) return { ok: false, why: 'no guard hook was found, so its timeout is not known' };
  const t = found.hook.timeout;
  if (t === undefined) return { ok: false, why: 'the guard hook sets no timeout' };
  if (!Number.isInteger(t) || t < HOOK_TIMEOUT_MIN_S) return { ok: false, why: `the guard hook's timeout (${shown(String(t))}) is not a whole number of at least ${HOOK_TIMEOUT_MIN_S} seconds` };
  return { ok: true };
}

// All six false, with one reason.
const allFalse = (why) => ({
  facts: Object.fromEntries(INTEGRITY_CHECKS.map((c) => [c, false])),
  why: Object.fromEntries(INTEGRITY_CHECKS.map((c) => [c, forTerminal(why)])),
});

// S10's facts for one code repo (R11, R12) → { facts, why }. `facts` holds exactly the six ids; `why` a short
// reason for each false one. Worktree mode: `worktree` and `base` (a commit). Base mode: `repoRoot` and `base`,
// with `worktree` null.
export function integrityFacts(input = {}) {
  const {
    worktree = null, repoRoot = null, base, sessionSettings = null, guardPath, version,
    testedVersionsPath = TESTED_VERSIONS_PATH, home = os.homedir(), managedSettingsPaths = MANAGED_SETTINGS_PATHS,
    env = process.env, runner = run,
  } = input ?? {};
  const gitDir = worktree ?? repoRoot;
  if (typeof gitDir !== 'string' || !path.isAbsolute(gitDir)) return allFalse('no worktree or repo folder (an absolute path) was given');
  if (typeof base !== 'string' || !base || base.startsWith('-')) return allFalse('no base commit was given');
  // Worktree mode: the commit the worktree started from, by its id; a ref could have moved since.
  if (worktree !== null && !COMMIT_ID.test(base)) return allFalse(`the base of a worktree must be a full commit id, not ${base}`);
  const sha = gitIn(runner, gitDir, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`);
  if (!sha.ok || !sha.stdout) return allFalse(`${base} is not a commit in ${gitDir}`);
  const ctx = {
    worktree, repoRoot, base: sha.stdout.trim(), gitDir, sessionSettings, guardPath, version, testedVersionsPath,
    home, env, runner, managedSettingsPaths: Array.isArray(managedSettingsPaths) ? managedSettingsPaths : [],
    main: repoRoot ?? mainCheckout(runner, gitDir),
  };
  const sources = settingsSources(ctx);
  const found = hookConfigured(ctx);
  const results = {
    'hook-configured': found,
    'hooks-enabled': hooksEnabled(sources),
    'guard-unchanged': guardUnchanged(ctx),
    'version-tested': versionTested(ctx),
    'hook-timeout': hookTimeout(found),
    'no-add-ons': noAddOns(sources),
  };
  const facts = {};
  const why = {};
  for (const id of INTEGRITY_CHECKS) {
    facts[id] = results[id].ok === true;
    if (!facts[id]) why[id] = forTerminal(results[id].why);
  }
  return { facts, why };
}

// The default branch git has for a clone: the registry's name, else origin/HEAD, else `main`.
function defaultBranchOf(runner, dir, named) {
  if (named) return named;
  const head = gitIn(runner, dir, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD');
  return head.ok && head.stdout.startsWith('origin/') ? head.stdout.slice(7) : 'main';
}

// S10 in base mode for each named code repo of the Product at `root` (R15) → [{ repo, facts, why, failed }].
// The clone is the repo's `path` in .sdlc/repos.json; its base is `origin/<default branch>` as git has it now
// (no fetch). `claude --version` is asked once for all repos. `opts` are integrityFacts's other keys.
export function repoIntegrity(root, repos = [], opts = {}) {
  const runner = opts.runner ?? run;
  const version = opts.version === undefined ? readClaudeVersion(runner) : opts.version;
  const reg = root ? readJSON(path.join(root, PROJECT_FILES.reposRegistry), null) : null;
  const entries = Array.isArray(reg?.repos) ? reg.repos : [];
  const answer = (repo, r) => ({ repo, facts: r.facts, why: r.why, failed: integrityRule(r.facts)?.failed ?? [] });
  return (Array.isArray(repos) ? repos : []).map((repo) => {
    const name = forTerminal(repo);
    const entry = entries.find((e) => isPlainObject(e) && e.name === repo && typeof e.path === 'string');
    if (!entry) return answer(repo, allFalse(`${name} is not a registered repo in .sdlc/repos.json`));
    // The registry is shared content: its path is judged before any git runs there.
    const judged = judgedRepos(root, { repos: [entry] });
    const no = judged.skipped[0];
    if (no) return answer(repo, allFalse(`${name}: yad runs no git in ${forTerminal(no.j?.path ?? entry.path)} (${no.why})`));
    const hit = judged.ok[0];
    const dir = hit?.target ?? path.resolve(root, entry.path);
    if (!hit?.present || hit.j?.inside || !fs.existsSync(path.join(dir, '.git'))) return answer(repo, allFalse(`${name} is not cloned at ${forTerminal(entry.path)}`));
    const named = typeof entry.default_branch === 'string' && entry.default_branch ? entry.default_branch : null;
    const branch = defaultBranchOf(runner, dir, named);
    if (branch.startsWith('-') || !gitIn(runner, dir, 'check-ref-format', '--branch', branch).ok) return answer(repo, allFalse(`${name} has a default branch git cannot use (${branch})`));
    const ref = `refs/remotes/origin/${branch}`;
    if (!gitIn(runner, dir, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`).ok) return answer(repo, allFalse(`${name} has no origin/${branch} (fetch it first)`));
    return answer(repo, integrityFacts({ ...opts, runner, version, worktree: null, repoRoot: dir, base: ref }));
  });
}
