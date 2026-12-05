// Builds the deterministic action list (module install + per-repo wiring) for a
// target project. Each action carries a current status and an apply() closure, so
// setup (apply all), update (apply changed), and check (report; fix non-ok) share it.
import fs from 'node:fs';
import path from 'node:path';
import { err } from './errors.mjs';
import {
  asset, exists, listFiles, copyDir, copyFile, dirMatches, sameContent, readJSON, readJSONStrict, writeJSON, contentSha, warn, info, isPlainObject, run, samePath,
  readPlainFile, readPlainJSON, readPlainText, readPlainBytes, writeFileAtomic, removeFile, removeDir, backupPlain, forTerminal, refuseLinkedWrite, shQuote, LINKED_FOLDER_FIX, NOT_PLAIN_FILE, FILE_TOO_BIG, TOO_BIG_SAID, notPlainSaid,
} from './lib.mjs';
import {
  VERSION, SKILLS, IDE_TARGETS, IDE_OPENCODE_DIR, IDE_OPENCODE_TARGET, IDE_RECOVERY_TARGET, MODULE_CONFIG, wiringFor, PRODUCT_WIRING, PROJECT_FILES, isVerifiedLedger,
  HOOK_WIRING, HOOK_ADAPTERS, CLAUDE_HOOK_ADAPTER, CAPTURE_WIRING, CAPTURE_ADAPTERS, AGENT_GUARD_WIRING, AGENT_GUARD_ADAPTERS, REPO_AGENT_GUARD_DEST, agentGuardAdapters,
  ACTIVITY_WIRING, ACTIVITY_ADAPTERS, REPO_ACTIVITY_DEST, activityAdapters,
  legacySkillPairs, REMOVED_SKILLS, LEGACY_REPO_FILES, LEGACY_PRODUCT_FILES, LEGACY_HOOK_SCRIPTS, MANAGED_LEDGER, BACKUP_SUFFIX,
  productConfigPath, PRODUCT_LINK, PRODUCT_LINK_DEFAULT_PATH,
} from './manifest.mjs';
import { applyMarkedBlock } from './marked-block.mjs';
import { AGENTS_MARKERS, agentsBlock, pointerBlock, claudeBlock, readAllowList, RETIRED_ALLOW_ENTRIES, SHIPPED_ALLOW_LISTS } from './agent-rules.mjs';

// A git pathspec (forward slashes, relative to a repo root) for `dest` under `root`. Actions carry
// these so `yad update --push` can stage an EXPLICIT allowlist of exactly what it wrote per repo —
// never `git add -A` (see cli/update-commit.mjs). A directory pathspec stages every added/changed/
// removed file underneath it, so a dirAction needs only its top-level dest.
const rel = (root, dest) => path.relative(root, dest).split(path.sep).join('/');

// status: 'ok' | 'missing' | 'outdated'. `root` is the repo the write lands in (the Product for module
// installs, a connected repo for its wiring); `paths` is the pathspec(s) touched, for the push stage.
// An `exec` file whose execute bit is gone is OUTDATED, not ok — its bytes are right and it cannot
// run. `chmod` lives inside `apply()`, which an `ok` action never reaches, so a content-only status
// meant `yad check --fix` had nothing to do and the mode was never restored. For a gate script that
// is a failed pipeline; for `hooks/ledger-guard*.sh` it is worse, because the harness entry pointing
// at it carries fail-open semantics, so every ledger edit is quietly PERMITTED while `yad check` and
// `yad doctor` both report the guard healthy. Reachable without anyone doing anything odd: a zip or
// tarball download, `cp` without `-p`, a restrictive umask, `core.fileMode=false`.
//
// WINDOWS HAS NO EXECUTE BIT ON DISK (E113): Node reports every file there without one, so the test
// below would call every gate script outdated for ever, and `--fix` could never clear it. The gates run
// on the team's CI as `bash checks/<gate>.sh`, which needs no bit, so on Windows a file present counts.
const isExecutable = (dest) => {
  try { return process.platform === 'win32' || !!(fs.statSync(dest).mode & 0o111); } catch { return false; }
};
// What stands at a file yad writes (#222), read only as a plain file: 'plain', 'missing' (nothing there), 'link'
// (a link at the file's own name, dangling or not), or 'refused' with the words that say why yad writes nothing:
// a folder or a device there, a file larger than yad reads, or a file under a linked folder of the Product or of
// `within` (the folder the file belongs to: a code repo's, so its own linked `.claude/` is refused too).
function destState(dest, within) {
  try { readPlainBytes(dest, { within }); return { state: 'plain' }; } catch (e) {
    if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return { state: 'missing' };
    if (e?.code === NOT_PLAIN_FILE && e.folder) return { state: 'refused', refused: `is under ${e.folder}, a linked folder, so yad did not write it — ${LINKED_FOLDER_FIX}, then re-run \`yad check --fix\`` };
    if (e?.code === NOT_PLAIN_FILE && e.kind === 'link') return { state: 'link' };
    if (e?.code === NOT_PLAIN_FILE) return { state: 'refused', refused: `is ${e.kind === 'dir' ? 'a folder' : 'a device, a pipe or a socket'}, not a file, so yad did not write it — remove it (\`git rm -r\` when it is committed), then re-run \`yad check --fix\`` };
    if (e?.code === FILE_TOO_BIG) return { state: 'refused', refused: `${TOO_BIG_SAID}, nor replaced it (there would be no copy of it) — replace it with a file of the right size or delete it, then re-run \`yad check --fix\`` };
    throw e;
  }
}
// The words of a refused row when any of `paths` is under a linked folder of the Product or of `within`, else
// null (#235): a rename removes the old copy first, so it is checked at plan time, before anything is removed.
function linkedOnTheWay(paths, within, verb = 'write') {
  for (const p of paths) {
    try { refuseLinkedWrite(p, within); } catch (e) {
      if (e?.folder) return `is under ${e.folder}, a linked folder, so yad did not ${verb} it — ${LINKED_FOLDER_FIX}, then re-run \`yad check --fix\``;
      throw e;
    }
  }
  return null;
}
// A removal (#248): when `file` is under a linked folder, the row deletes nothing and says why, as a refused
// rename does, so `yad check --fix` and `yad update` go on with the other files. `removeFile` / `removeDir`
// refuse it again at apply, should a folder become a link in between.
function removalRow(row, file, within) {
  const refused = linkedOnTheWay([file], within, 'delete');
  return refused ? { scope: row.scope, item: row.item, status: 'modified', root: row.root, paths: [], writesNothing: true, refused, apply: () => {} } : row;
}
// A file yad installs from its template. What stands at `dest` decides (#222), never read through:
//   nothing there      'missing'
//   a link             'missing', with `replacesLink`: `copyFile` puts the real file in the link's place (a rename
//                      replaces the link itself, never writes through it), and setup and `yad check --fix` say so
//   a folder, a device, a file too big, or one under a linked folder of the Product
//                      'modified' with `writesNothing` and `refused` (the words setup and check print): nothing is
//                      written, so the other files of the same run are still written
//   a plain file       'ok' or 'outdated', as its bytes and execute bit say
const fileAction = (scope, item, src, dest, { root, exec = false } = {}) => {
  const at = destState(dest, root);
  const base = { scope, item, root, paths: root ? [rel(root, dest)] : [] };
  if (at.state === 'refused') return { ...base, status: 'modified', writesNothing: true, refused: at.refused, apply: () => {} };
  return {
    ...base,
    status: at.state !== 'plain' ? 'missing'
      : sameContent(src, dest) && (!exec || isExecutable(dest)) ? 'ok'
        : 'outdated',
    ...(at.state === 'link' ? { replacesLink: true } : {}),
    apply: () => copyFile(src, dest, { exec, within: root }),
  };
};
const dirAction = (scope, item, src, dest, { root } = {}) => ({
  scope,
  item,
  status: !exists(dest) ? 'missing' : dirMatches(src, dest) ? 'ok' : 'outdated',
  root,
  paths: root ? [rel(root, dest)] : [],
  // The template's own files, one path each — for staging a folder that is already right on disk without
  // sweeping in a person's own files beside them (`yad update --open-pr` restages; E157 update review 6).
  ownPaths: () => (root ? listFiles(src).map((f) => rel(root, path.join(dest, f))) : []),
  apply: () => copyDir(src, dest, { within: root }),
  // Writes the template but keeps every file the template does not have (a person's notes, or a file an older
  // yadflow shipped) — for `yad update --open-pr`, which an agent runs without asking (E157 update review 7).
  // The kept files are moved aside and back, so their bytes, modes and links are untouched. Returns them,
  // relative to `root`.
  applyKeepingOwn: () => {
    const shipped = listFiles(src);
    const theirs = new Set(shipped);
    // A path where the template now has a folder, or under a name the template now has as a file, is an older
    // template's shape (a file swapped for a folder): it goes, as `yad update` always did, or it could never
    // come back.
    const clash = (f) => shipped.some((t) => t.startsWith(`${f}${path.sep}`) || f.startsWith(`${t}${path.sep}`));
    const own = exists(dest) ? listFiles(dest).filter((f) => !theirs.has(f) && !clash(f)) : [];
    if (!own.length) { copyDir(src, dest, { within: root }); return []; }
    const aside = `${dest}.yad-keep-${process.pid}`;
    // Refused before the first move (#235): a rename under a linked folder (the skill's own folder included) would
    // move files where the link points.
    for (const f of own) { refuseLinkedWrite(path.join(dest, f), root); refuseLinkedWrite(path.join(aside, f), root); }
    const moved = [];
    const stuck = [];
    try {
      for (const f of own) { fs.mkdirSync(path.dirname(path.join(aside, f)), { recursive: true }); fs.renameSync(path.join(dest, f), path.join(aside, f)); moved.push(f); }
      copyDir(src, dest, { within: root });
    } finally {
      // Back even when the copy failed. One that cannot go back stays in the side folder, which is named, never
      // removed.
      for (const f of moved) {
        try { fs.mkdirSync(path.dirname(path.join(dest, f)), { recursive: true }); fs.renameSync(path.join(aside, f), path.join(dest, f)); } catch { stuck.push(f); }
      }
      if (stuck.length) warn(`${stuck.length} of your own file(s) could not go back into ${dest}; they are in ${aside}`);
      else removeDir(aside, { within: root });
    }
    // Only the files back in place: one left in the side folder is said by the warning above.
    return own.filter((f) => !stuck.includes(f)).map((f) => (root ? rel(root, path.join(dest, f)) : f));
  },
});

// ---- managed-file provenance (#164) --------------------------------------------------------
// Read one repo root's ledger of "files yad wrote, and the sha it wrote". Strict, like every other
// ledger read: only an ABSENT ledger means "no record" ({}). One that exists but does not parse — or
// parses into something that is not a `files` map — must throw. Defaulting either to {} would
// silently downgrade every locally-modified file to an unrecorded one and re-open, one backup short,
// the silent clobber this record exists to prevent.
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export function readManagedLedger(root) {
  const file = path.join(root, MANAGED_LEDGER);
  // Checked against the repo's own folders (#235): a linked `.sdlc` stops the plan here, before anything is written.
  const rec = readJSONStrict(file, null, { within: root });
  if (rec === null && !exists(file)) return {};
  if (!isMap(rec) || !isMap(rec.files)) {
    // Parses, but is not a record — YAD-STATE-002 (wrong shape), not -001 (does not parse).
    throw err('YAD-STATE-002', `unreadable provenance record in ${file}: expected an object with a "files" map`,
      'restore it from git — or delete it to start over, which costs the record (the next update then backs up every managed file it replaces)');
  }
  return rec.files;
}

// Where the pre-overwrite copy of `dest` goes.
export const backupPathFor = (dest) => `${dest}${BACKUP_SUFFIX}`;

// A wired file (gate script, CI fragment, PR/MR template) — a fileAction plus provenance:
//   'ok'        bytes are the shipped template
//   'missing'   not installed
//   'outdated'  differs, and the recorded sha proves WE wrote what is there (a stale copy) — or the
//               file predates the ledger (no record at all), in which case nothing is proven and
//               apply() saves a .yad-orig copy before replacing it
//   'modified'  differs, and the recorded sha says someone edited our copy — never overwritten by a
//               plain update; `--overwrite-local` replaces it (after a .yad-orig backup)
// apply() backs up whenever provenance is not proven, so no unproven content is ever discarded.
const wiredFileAction = (scope, item, src, dest, { root, exec = false, ledger = {} } = {}) => {
  const base = fileAction(scope, item, src, dest, { root, exec });
  const managed = { src, dest, root };
  if (base.status !== 'outdated') return { ...base, managed };
  const recorded = ledger[rel(root, dest)];
  // Compares CONTENT. A file that is outdated only because its execute bit was lost still has the
  // sha we recorded, so it reads as ours and is re-applied with no backup — which is right: nothing
  // of the team's is being discarded, the mode is simply restored.
  const ours = !!recorded && recorded === contentSha(dest);
  const backup = ours ? null : backupPathFor(dest);
  return {
    ...base,
    // No record at all is a pre-ledger install, not evidence of an edit: keep the routine upgrade
    // working (still 'outdated'), but never discard content we cannot prove we wrote — hence backup.
    status: ours || !recorded ? 'outdated' : 'modified',
    managed,
    backup,
    apply: () => {
      // The copy reads only a plain file and never writes through a link at `<dest>.yad-orig` (#222).
      if (backup) backupPlain(dest, backup);
      copyFile(src, dest, { exec, within: root });
    },
  };
};

// Persist the provenance of every managed file whose on-disk bytes ARE the shipped template — the
// ones just applied AND the ones already correct. Seeding the already-correct ones is what migrates
// an install made before this ledger existed: from then on, an edit to any of them is detectable.
// A file we skipped as `modified` is deliberately NOT recorded — it is the team's copy, not ours.
// Keys are sorted so two repos' updates produce mergeable, byte-stable ledgers.
// Returns the roots written, so the caller can stage them alongside what they describe.
export function recordManagedWrites(actions = []) {
  const byRoot = new Map();
  for (const a of actions) {
    const m = a?.managed;
    if (!m || !m.root) continue;
    if (!sameContent(m.src, m.dest)) continue;
    if (!byRoot.has(m.root)) byRoot.set(m.root, {});
    byRoot.get(m.root)[rel(m.root, m.dest)] = contentSha(m.dest);
  }
  const roots = [];
  for (const [root, written] of byRoot) {
    const files = { ...readManagedLedger(root), ...written };
    const sorted = Object.fromEntries(Object.keys(files).sort().map((k) => [k, files[k]]));
    writeJSON(path.join(root, MANAGED_LEDGER), { version: VERSION, files: sorted }, { within: root });
    roots.push(root);
  }
  return roots;
}

// Persisted state gets one deliberately narrow compatibility repair. Explicit setup/planner input
// does not: a caller typo is an error, while the known v3.11.1 `.cluade` stamp is safely migrated.
const PERSISTED_IDE_ALIASES = new Map([['.cluade', '.claude']]);
const IDE_TARGET_ERROR_CODE = 'YAD_IDE_TARGET';
const sameTargets = (a, b) => Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);
const displayTarget = (value) => {
  if (value === undefined) return 'undefined';
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
};
const ideTargetError = (message) => Object.assign(new Error(message), { code: IDE_TARGET_ERROR_CODE });
const isDirectory = (full) => { try { return fs.statSync(full).isDirectory(); } catch { return false; } };
const lstatIfPresent = (full) => {
  try {
    return fs.lstatSync(full);
  } catch (e) {
    // Every code here means "there is nothing I can read at this path", which is what the callers ask.
    //   ENOENT   nothing there.
    //   ENOTDIR  an ancestor is a file, so the child cannot exist — the caller that cares about the
    //            broken ancestor reports it properly.
    //   EACCES / EPERM  a directory we are not allowed to look inside. Newly reachable: `.cursor/` is
    //            an install target now, so a repo holding one at mode 000 would otherwise abort
    //            `yad check` and `yad setup` outright, on a directory yad has no business reading.
    //   ELOOP / ENAMETOOLONG  a symlink cycle or an unusable path; not a target either way.
    // Not installing into something we cannot stat is the safe answer in all of them.
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ELOOP', 'ENAMETOOLONG'].includes(e?.code)) return null;
    throw e;
  }
};
// The directory yad installs INTO for a target — `.opencode`'s flat commands folder, everyone else's
// `skills/`. One definition, because `ideContainers` (safety) and `hasInstallContainer` (detection)
// asking the same question two different ways is how they drift: the second spelling of this already
// had `'.opencode'` as a literal where the first had the constant.
const installContainer = (ide) => (ide === IDE_OPENCODE_TARGET ? IDE_OPENCODE_DIR : path.join(ide, 'skills'));
const ideContainers = (ide) => [ide, installContainer(ide)];

// The ROOT itself, before any target under it, on BOTH paths into the planner — detection and an
// explicit target list. Widening `lstatIfPresent` to swallow ENOTDIR made a non-directory root
// silently yield "nothing here", and the planner then built a full install plan against a path that
// is a regular file. It used to abort by accident, on the raw ENOTDIR; aborting on purpose, with a
// sentence naming the problem, is what it should have been doing.
// A link AT the root is followed (#745): a repo's path may be a link, in the workspace folder, to its clone, and
// `judgeRepo` acts in it on purpose. A link that leads nowhere, to a file, or round in a loop is refused —
// never read as "nothing here", which would plan folders to be made through it. Links under the root are the
// writers' to refuse, as before.
function assertRootIsDirectory(root) {
  let stat = lstatIfPresent(root);
  if (stat?.isSymbolicLink()) {
    try { stat = fs.statSync(root); } catch { stat = null; }
    if (!stat) throw ideTargetError(`not a directory: ${root} — a project root must be a directory (it is a link that leads nowhere, or round in a loop)`);
  }
  if (stat && !stat.isDirectory()) {
    throw ideTargetError(`not a directory: ${root} — a project root must be a directory`);
  }
}

function assertSafeIdeContainers(root, ide) {
  for (const relPath of ideContainers(ide)) {
    const stat = lstatIfPresent(path.join(root, relPath));
    if (!stat) continue;
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      const kind = stat.isSymbolicLink() ? 'a symbolic link' : 'not a directory';
      throw ideTargetError(`unsafe IDE target '${ide}': ${relPath} is ${kind}`);
    }
  }
}

function assertSafeOpenCodeWriteDestinations(root, skills) {
  for (const skill of new Set(skills)) {
    const relPath = path.join(IDE_OPENCODE_DIR, `${skill}.md`);
    const stat = lstatIfPresent(path.join(root, relPath));
    if (!stat) continue;
    let kind = null;
    if (stat.isSymbolicLink()) kind = 'a symbolic link';
    else if (!stat.isFile()) kind = 'not a regular file';
    else if (stat.nlink > 1) kind = 'linked to multiple paths';
    if (kind) throw ideTargetError(`unsafe IDE target '.opencode': ${relPath} is ${kind}`);
  }
}

// Pure target inspection. Valid entries are trimmed and deduplicated in input order; unsupported
// entries are returned to the caller for reporting rather than ever becoming filesystem paths.
export function normalizeIdeTargets(input, { repairAliases = false } = {}) {
  const shapeValid = Array.isArray(input);
  const invalid = shapeValid ? [] : [input];
  const repaired = [];
  const targets = [];
  const seen = new Set();
  for (const raw of shapeValid ? input : []) {
    if (typeof raw !== 'string') { invalid.push(raw); continue; }
    const trimmed = raw.trim();
    const target = repairAliases ? (PERSISTED_IDE_ALIASES.get(trimmed) || trimmed) : trimmed;
    if (!IDE_TARGETS.includes(target)) { invalid.push(raw); continue; }
    if (target !== trimmed) repaired.push({ from: trimmed, to: target });
    if (!seen.has(target)) { seen.add(target); targets.push(target); }
  }
  return { targets, invalid, repaired, shapeValid };
}

// Strict boundary for every explicit action-builder/setup input. Returning only canonical values
// makes path construction below safe by construction.
export function canonicalIdeTargets(input) {
  const state = normalizeIdeTargets(input);
  if (!state.shapeValid) {
    throw ideTargetError(`IDE targets must be a non-empty array (supported: ${IDE_TARGETS.join(', ')})`);
  }
  if (state.invalid.length) {
    throw ideTargetError(`unsupported IDE target(s): ${state.invalid.map(displayTarget).join(', ')} (supported: ${IDE_TARGETS.join(', ')})`);
  }
  if (!state.targets.length) {
    throw ideTargetError(`at least one IDE target is required (supported: ${IDE_TARGETS.join(', ')})`);
  }
  return state.targets;
}

// A canonical relative name is necessary but not sufficient: an existing IDE root (or its install
// container) could be a file or symlink that redirects writes/removals outside the project. Validate
// every target before constructing ANY actions, so a bad later target cannot cause a partial install.
export function safeIdeTargetsFor(root, input) {
  const targets = canonicalIdeTargets(input);
  assertRootIsDirectory(root);
  for (const ide of targets) assertSafeIdeContainers(root, ide);
  return targets;
}

// Is a wired hook script present? Shared by the planner and `yad doctor`, so the two cannot disagree about
// whether the guard is installed. Since E113 every hook is a Node script the entry runs as `node <file>`,
// so an execute bit is no longer part of "ready" — and Windows could never show one.
export const hookScriptReady = (root, relPath) => !!lstatIfPresent(path.join(root, relPath))?.isFile();

// Which of these targets are safe to write through, without throwing on the ones that are not.
// `safeIdeTargetsFor` throws on the first bad target, which is right for an installer and wrong for a
// report: `yad doctor` has to NAME the unusable one rather than die on it.
export function safeIdeTargetStateFor(root, input) {
  const targets = [];
  const unsafe = [];
  assertRootIsDirectory(root);
  for (const ide of canonicalIdeTargets(input)) {
    try {
      assertSafeIdeContainers(root, ide);
      targets.push(ide);
    } catch (e) {
      if (e?.code !== IDE_TARGET_ERROR_CODE) throw e;
      unsafe.push({ target: ide, message: e.message });
    }
  }
  return { targets, unsafe };
}

// Fallback discovery must not promote a supported-looking file/symlink into an install target.
// Keep unsafe entries for diagnostics, while returning only real IDE directories with safe install
// containers. Unexpected filesystem errors remain fatal instead of being mistaken for bad input.
//
// THE DIRECTORY IS NOT ENOUGH — the INSTALL CONTAINER has to be there (E11). `.cursor/` is an ordinary
// sight in a repo that uses Cursor for rules alone, and `.claude/` in one that only ever set
// permissions. Detecting on the bare directory meant that adding `.cursor` to the supported list
// silently enrolled every such project: no `ideTargets` in the stamp, so this fallback runs, `.cursor`
// is "detected", and the next `yad check --fix` writes 39 skill folders into `.cursor/skills/`, adds
// `.cursor/hooks.json`, and stamps the target permanently — for a team that never asked. Requiring
// `<ide>/skills/` (or `.opencode/commands/`) means detection finds only a directory yad already
// installs into, which is the question this function was always trying to answer.
//
// A `.claude/` holding only `settings.json` is therefore no longer DETECTED — and still ends up as
// `.claude`, because that is `IDE_RECOVERY_TARGET`, the fallback when detection finds nothing. The
// outcome is unchanged only while those two happen to be the same directory; if the recovery target
// ever moves, this stops being a coincidence and starts being a behaviour change. The test named
// "a project with a broken stamp recovers to .claude alone" is what would catch it.
const hasInstallContainer = (root, ide) => !!lstatIfPresent(path.join(root, installContainer(ide)));

// The OTHER evidence that a directory is an install of ours: its harness settings file names a hook
// command we wrote. Without this, requiring a skills container was an upgrade REGRESSION rather than
// a tightening — a project that keeps its skills in `.agents/` and has an armed `.claude/settings.json`
// (which a previous `yad check --fix` put there) lost `.claude` from detection, and `needsRepair`
// then wrote the loss into the stamp. The live entry would still fire on every edit while nothing
// updated it, normalised its legacy spelling, or reported it. Reading the FILE, not just its
// existence, is what keeps this from re-admitting a `.claude/` that only ever held permissions.
// Either of our hooks counts: the guard's, or — on a local-ledger Product, where it is the only one — the
// capture entry (E43). Missing the capture entry here would drop `.claude` from detection and let the next
// `--fix` unwire it as a removed target, the regression described above.
const hasOurHookEntry = (root, ide) => [HOOK_ADAPTERS[ide], CAPTURE_ADAPTERS[ide]].some((adapter) => {
  if (!adapter) return false;
  const full = path.join(root, adapter.settings);
  if (!lstatIfPresent(full)) return false;
  try {
    const parsed = readPlainJSON(full);
    const entries = parsed?.hooks?.[adapter.event];
    if (!Array.isArray(entries)) return false;
    return entries.some((entry) => entryIsOurs(adapter, entry));
  } catch { return false; }
});

export function detectedIdeTargetStateFor(root) {
  assertRootIsDirectory(root);
  const targets = [];
  const unsafe = [];
  for (const ide of IDE_TARGETS) {
    if (!lstatIfPresent(path.join(root, ide))) continue;
    try {
      // Safety FIRST, and the container second. An `.agents` that is a file or a symlink is a finding
      // this function must report, not something to quietly skip because no `skills/` could be found
      // underneath it — the diagnostic is the whole reason `unsafe` exists.
      assertSafeIdeContainers(root, ide);
      if (!hasInstallContainer(root, ide) && !hasOurHookEntry(root, ide)) continue;
      targets.push(ide);
    } catch (e) {
      if (e?.code !== IDE_TARGET_ERROR_CODE) throw e;
      unsafe.push({ target: ide, message: e.message });
    }
  }
  return { targets, unsafe };
}

// Which IDE targets this project wants. Persisted values are recovery-oriented: repair the one known
// alias, filter everything else, then fall back to supported IDE dirs already present (or, with none,
// `IDE_RECOVERY_TARGET`). That last fallback is deliberately the MINIMUM and not `DEFAULT_IDE_TARGETS`
// — a recovery restores a project to a working state, it does not enrol it in a newer default and
// write skill folders nobody asked for. A fresh `yad setup` is where the default applies.
// The full state lets reconcile report drift without mutating during a read-only check.
export function ideTargetStateFor(root) {
  const stampPath = path.join(root, PROJECT_FILES.version);
  const hasStamp = exists(stampPath);
  const rec = readJSON(stampPath);
  const recordIsObject = !!rec && typeof rec === 'object' && !Array.isArray(rec);
  const hasField = recordIsObject && Object.hasOwn(rec, 'ideTargets');
  const raw = hasField ? rec.ideTargets : undefined;
  const normalized = normalizeIdeTargets(raw, { repairAliases: true });
  let targets = normalized.targets;
  let usedFallback = false;
  let unsafeDetected = [];
  if (!targets.length) {
    const detected = detectedIdeTargetStateFor(root);
    targets = detected.targets.length ? detected.targets : [IDE_RECOVERY_TARGET];
    unsafeDetected = detected.unsafe;
    usedFallback = true;
  }
  return {
    ...normalized,
    targets,
    hasStamp,
    recordIsObject,
    hasField,
    usedFallback,
    unsafeDetected,
    needsRepair: hasStamp && !sameTargets(raw, targets),
  };
}

export function ideTargetsFor(root) {
  return ideTargetStateFor(root).targets;
}

// A brand-new first-party skill is `missing` on every existing install. Relabel that to status `'new'`
// so it rides `yad update` (--scope=changed) — like 'legacy'/'removed', the `changed` filter only
// excludes literal 'missing', so 'new' survives. Used for the module — the skills and the config they
// read — and for the hook wiring (see `hookActions`): repo/Product wiring stays 'missing' (excluded from
// update), so `update` never does one-time setup. The config rides too because E3 moved it. Every
// existing install is missing `.sdlc/config.yaml`, and an update that brought the skills pointing at it
// without the file would leave them reading nothing.
const asNew = (a) => (a.status === 'missing' ? { ...a, status: 'new' } : a);

// Module = skills installed into each IDE target + the module config in `.sdlc/`.
export function moduleActions(root, ideTargets = ideTargetsFor(root)) {
  const targets = safeIdeTargetsFor(root, ideTargets);
  if (targets.includes('.opencode')) assertSafeOpenCodeWriteDestinations(root, SKILLS);
  const actions = [];
  for (const ide of targets) {
    if (ide === '.opencode') {
      for (const s of SKILLS) {
        actions.push(asNew(fileAction(
          ide, s,
          asset('skills', s, 'SKILL.md'),
          path.join(root, IDE_OPENCODE_DIR, `${s}.md`),
          { root },
        )));
      }
    } else {
      for (const s of SKILLS) {
        actions.push(asNew(dirAction(
          ide, s,
          asset('skills', s),
          path.join(root, ide, 'skills', s),
          { root },
        )));
      }
    }
  }
  // A wired file, like the Product wiring, because the team may edit it — a language, a code repos root.
  // An edited copy reads `modified` and is kept; only `--overwrite-local` replaces it, after a backup. A
  // plain fileAction would copy the shipped file over that edit on every update, with no backup.
  actions.push(asNew(wiredFileAction(
    '.sdlc', 'config.yaml',
    asset('skills', 'sdlc', 'config.yaml'),
    path.join(root, MODULE_CONFIG),
    { root, ledger: readManagedLedger(root) },
  )));
  return actions;
}

// Migration of an install carrying an old skill name (the 2.0 sdlc-* -> yad-* rename, and E123's
// yad-hub-bridge -> yad-product-bridge; see LEGACY_SKILLS). Status is 'legacy' — unlike
// 'missing' it is applied by `yad update` (--scope=changed) too, because the skill IS
// installed, just under its old name. apply() removes the old copy AND installs the renamed
// one, so a single update completes the rename even when the new copy would otherwise be
// skipped as missing-scope.
export function legacyModuleActions(root, ideTargets = ideTargetsFor(root)) {
  const targets = safeIdeTargetsFor(root, ideTargets);
  if (targets.includes('.opencode')) {
    const writes = legacySkillPairs()
      .filter(([, old]) => exists(path.join(root, IDE_OPENCODE_DIR, `${old}.md`)))
      .map(([skill]) => skill);
    assertSafeOpenCodeWriteDestinations(root, writes);
  }
  const actions = [];
  for (const ide of targets) {
    for (const [skill, old] of legacySkillPairs()) {
      if (ide === '.opencode') {
        const oldDest = path.join(root, IDE_OPENCODE_DIR, `${old}.md`);
        const newDest = path.join(root, IDE_OPENCODE_DIR, `${skill}.md`);
        if (!exists(oldDest)) continue;
        const refusedMd = linkedOnTheWay([oldDest, newDest], root);
        if (refusedMd) { actions.push({ scope: ide, item: `${old}.md → ${skill}.md`, status: 'modified', root, paths: [], writesNothing: true, refused: refusedMd, apply: () => {} }); continue; }
        actions.push({
          scope: ide,
          item: `${old}.md → ${skill}.md`,
          status: 'legacy',
          root,
          paths: [rel(root, oldDest), rel(root, newDest)],
          rename: { from: rel(root, oldDest), to: rel(root, newDest) },
          apply: () => {
            removeFile(oldDest, { within: root });
            copyFile(asset('skills', skill, 'SKILL.md'), newDest, { within: root });
          },
        });
      } else {
        const oldDest = path.join(root, ide, 'skills', old);
        const newDest = path.join(root, ide, 'skills', skill);
        if (!exists(oldDest)) continue;
        const refusedDir = linkedOnTheWay([oldDest, newDest], root);
        if (refusedDir) { actions.push({ scope: ide, item: `${old} → ${skill}`, status: 'modified', root, paths: [], writesNothing: true, refused: refusedDir, apply: () => {} }); continue; }
        actions.push({
          scope: ide,
          item: `${old} → ${skill}`,
          status: 'legacy',
          root,
          paths: [rel(root, oldDest), rel(root, newDest)],
          rename: { from: rel(root, oldDest), to: rel(root, newDest) },
          apply: () => {
            removeDir(oldDest, { within: root });
            copyDir(asset('skills', skill), newDest, { within: root });
          },
        });
      }
    }
  }
  return actions;
}

// Purge of skills removed in a later release (REMOVED_SKILLS). Status is 'removed' — like 'legacy'
// it is applied by `yad update` (--scope=changed) too, because the skill IS installed and a
// breaking removal must actually delete it. An action is emitted ONLY when a copy is present, so a
// clean tree yields nothing and the purge is idempotent. apply() just deletes the install (no
// replacement — that is what makes this a removal, not a rename).
export function removedModuleActions(root, ideTargets = ideTargetsFor(root)) {
  const targets = safeIdeTargetsFor(root, ideTargets);
  const actions = [];
  for (const ide of targets) {
    for (const skill of REMOVED_SKILLS) {
      if (ide === '.opencode') {
        const dest = path.join(root, IDE_OPENCODE_DIR, `${skill}.md`);
        if (!exists(dest)) continue;
        actions.push(removalRow({
          scope: ide,
          item: `${skill}.md (removed)`,
          status: 'removed',
          root,
          paths: [rel(root, dest)],
          apply: () => removeFile(dest, { within: root }),
        }, dest, root));
      } else {
        const dest = path.join(root, ide, 'skills', skill);
        if (!exists(dest)) continue;
        actions.push(removalRow({
          scope: ide,
          item: `${skill} (removed)`,
          status: 'removed',
          root,
          paths: [rel(root, dest)],
          apply: () => removeDir(dest, { within: root }),
        }, dest, root));
      }
    }
  }
  return actions;
}

// True only for a file WE installed: its first line starts with the ownership marker its rename entry
// names (`# sdlc-managed` for the pre-2.0 files, `# yad-managed: yad-checks` for E123's). A same-named
// user-authored file is never ours.
// A link or a device there is not ours: it is read as no file (#222).
function ownedByOldInstall(p, marker) {
  return readPlainText(p)?.startsWith(marker) ?? false;
}

// old-dest -> new-dest migrations for wired CI files: remove the marker-owned old file and
// install its renamed replacement from the current wiring. GitLab fragments are referenced by
// path from the root `.gitlab-ci.yml` (`include: - local: ...`, written by the wire step), so
// the migration must also rewrite that include — otherwise the pipeline hard-fails on a
// `local file does not exist` the moment the old fragment is removed.
//
// The marker says who installed the file, not that nobody changed it since, so the provenance record
// decides what happens to its content — the three states every managed file has (`wiredFileAction`):
//   recorded, and the bytes are what yad wrote   → removed ('legacy')
//   no record (installed before the record)      → removed, after a <file>.yad-orig copy ('legacy')
//   recorded, and the bytes differ (edited)      → 'modified': left, with the rename not done; only
//                                                  `--overwrite-local` removes it, after the same copy.
//                                                  Meanwhile the new name is not installed beside it
//                                                  (`withoutKeptRenames`), or both would run
// The copy is inert where it lands: GitHub runs only `.yml`/`.yaml` files, and nothing includes it.
// When the old file goes, its line leaves the record, so the record lists only files that are there.
function legacyFileActions(scope, baseRoot, fileMap, wiring) {
  const actions = [];
  let ledger = null;
  for (const [oldDest, { to: newDest, marker }] of Object.entries(fileMap || {})) {
    const oldPath = path.join(baseRoot, oldDest);
    if (!ownedByOldInstall(oldPath, marker)) continue;
    const w = wiring.find((x) => x.dest === newDest);
    if (!w) continue; // never delete a working file without a replacement to install
    const refused = linkedOnTheWay([oldPath, path.join(baseRoot, newDest)], baseRoot);
    if (refused) { actions.push({ scope, item: `${oldDest} → ${newDest}`, status: 'modified', root: baseRoot, paths: [], writesNothing: true, refused, apply: () => {} }); continue; }
    ledger ??= readManagedLedger(baseRoot);
    const recorded = ledger[oldDest];
    const ours = !!recorded && recorded === contentSha(oldPath);
    const backup = ours ? null : backupPathFor(oldPath);
    // Only claim the root .gitlab-ci.yml when apply() will actually rewrite it (it references the old
    // fragment) — else a --push would sweep the user's unrelated edits to that shared-ownership file
    // into the chore(yad-update) commit. The old (deletion) + new (add) paths are always ours.
    // A root .gitlab-ci.yml that is a link is read as none (#222), so it is neither claimed nor rewritten.
    const rewritesRootCi = readPlainText(path.join(baseRoot, '.gitlab-ci.yml'))?.includes(oldDest) ?? false;
    actions.push({
      scope,
      item: `${oldDest} → ${newDest}`,
      status: ours || !recorded ? 'legacy' : 'modified',
      root: baseRoot,
      paths: [oldDest, newDest, ...(rewritesRootCi ? ['.gitlab-ci.yml'] : []), ...(recorded ? [MANAGED_LEDGER] : [])],
      backup,
      rename: { from: oldDest, to: newDest },
      // The new file it installs, so `recordManagedWrites` records it when it is the template. Without this a
      // rename done by `--overwrite-local` (the new name's own action is left out then, `withoutKeptRenames`)
      // left the new file unrecorded, and the next update replaced the edits a person copied into it (review 2).
      managed: { src: asset(w.src), dest: path.join(baseRoot, newDest), root: baseRoot },
      apply: () => {
        if (backup) backupPlain(oldPath, backup);
        removeFile(oldPath, { within: baseRoot });
        // Only into an empty path. A file already at the new name is the new name's own wired-file action's
        // to judge — with its provenance and its backup — and may hold the team's edits (review 1).
        if (!exists(path.join(baseRoot, newDest))) copyFile(asset(w.src), path.join(baseRoot, newDest), { exec: !!w.exec, within: baseRoot });
        // No root .gitlab-ci.yml (a GitHub repo, or fragment-only GitLab), or one that is a link (#222): nothing
        // to rewrite. The rewrite goes through a new file and a rename, so it never writes through a link.
        const rootCi = path.join(baseRoot, '.gitlab-ci.yml');
        const txt = readPlainText(rootCi);
        if (txt?.includes(oldDest)) writeFileAtomic(rootCi, txt.split(oldDest).join(newDest), { within: baseRoot });
        const current = readManagedLedger(baseRoot);
        if (Object.hasOwn(current, oldDest)) {
          delete current[oldDest];
          writeJSON(path.join(baseRoot, MANAGED_LEDGER), { version: VERSION, files: current }, { within: baseRoot });
        }
      },
    });
  }
  return actions;
}

// E123: the team's own files that name something the hub -> Product rename moved. yad owns none of them
// and never edits them — except the one GitLab include line `legacyFileActions` rewrites — so each hit is
// named, with its file and line, by `yad doctor` and `yad check`/`update`, and left for a person.
// Old -> new, the exact literals the old templates carried (`yad-hub-checks.yml`, and the one job in
// `yad-verified-commits.yml`). `yad-hub-checks` covers the file name (`.github/workflows/…`, `.gitlab/ci/…`,
// the include path, the badge URL that names the file) and the GitHub workflow `name:` (a `workflow_run:`
// trigger, the older badge URL). Nothing broader: a bare `yad-hub-` prefix would claim a team's own
// `yad-hub-deploy` job.
export const RENAMED_CI_NAMES = Object.freeze([
  ['yad-hub-checks', 'yad-product-checks'],
  ['yad-hub-commit-message', 'yad-product-commit-message'],
  ['yad-hub-pr-title', 'yad-product-pr-title'],
  ['yad-hub-pr-template', 'yad-product-pr-template'],
  ['yad-hub-ledger-guard', 'yad-product-ledger-guard'],
  ['yad-hub-verified-commits', 'yad-product-verified-commits'],
  ['.yad_hub_mr_only', '.yad_product_mr_only'],
]);
// The profile value a team's own CI file may pass (E124 review 1). The gates still accept `--profile hub` until
// v5, but a gate edited after 4.0 without the line that would turn `hub` into `product` lets `--profile hub`
// skip the Product's rules (the cell `productProfileGap` does not judge) — so the CI line is named instead.
// Its own pattern: `=` or any run of spaces, the value bare or quoted, and nothing after it that could be part
// of a longer word (`--profile hubble`, `--profile hub.x`). Only the literal is seen: a value passed through a
// variable (`--profile "$P"`) is not. Only in CI files — a README that quotes the command is prose.
const OLD_PROFILE_RE = /(?<![\w-])--profile(?:=|[ \t]+)(["']?)hub\1(?![\w.-])/g;
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Bounded on both sides by anything that cannot be part of a name, so `yad-hub-checks-extra` is not a hit.
const RENAMED_CI_RE = new RegExp(`(?<![\\w.-])(${RENAMED_CI_NAMES.map(([o]) => escapeRe(o)).join('|')})(?![\\w-])`, 'g');
// Where a person's own reference to our CI lives. The CI folders are read only for files yad did not install:
// every file yad writes there starts `# yad-managed` (`# yad-managed:`, `# yad-managed-include:`,
// `# yad-managed —`), so the FIRST line decides, never a mention further down.
const CODEOWNERS_DIRS = ['', '.github', '.gitlab', 'docs'];
function renamedNameFiles(root) {
  const listYml = (dir) => {
    try {
      return fs.readdirSync(path.join(root, dir), { withFileTypes: true })
        .filter((e) => e.isFile() && /\.ya?ml$/.test(e.name)).map((e) => `${dir}/${e.name}`).sort();
    } catch { return []; }
  };
  const notOurs = (rel) => {
    const text = readPlainText(path.join(root, rel));
    return text !== null && !text.split('\n', 1)[0].startsWith('# yad-managed');
  };
  return [
    '.gitlab-ci.yml',
    ...[...listYml('.gitlab/ci'), ...listYml('.github/workflows')].filter(notOurs),
    'README.md',
    ...CODEOWNERS_DIRS.map((d) => (d ? `${d}/CODEOWNERS` : 'CODEOWNERS')),
  ];
}
// Every hit: { file, line, old, new, rewrittenBy }. `rewrittenBy` marks a match inside the old fragment's path
// on a line of the root .gitlab-ci.yml, which yad rewrites itself when it replaces that fragment: 'update'
// for a fragment `yad update` replaces, 'overwrite-local' for an edited one it keeps until that flag; null
// for every other hit, which is the team's to change.
export function renamedNameHits(root) {
  const fragments = new Map();
  try {
    for (const a of legacyProductActions(root)) {
      if (a.paths.includes('.gitlab-ci.yml') || a.status === 'modified') fragments.set(a.rename.from, a.status === 'modified' ? 'overwrite-local' : 'update');
    }
  } catch { /* an unreadable provenance record: nothing is promised, so every hit reads as the team's to change */ }
  const hits = [];
  for (const file of renamedNameFiles(root)) {
    // A link, a folder or a device is not read (#222).
    const text = readPlainText(path.join(root, file));
    if (text === null) continue;
    const ci = /\.ya?ml$/.test(file);
    text.split(/\r?\n/).forEach((line, i) => {
      if (ci) {
        for (const m of line.matchAll(OLD_PROFILE_RE)) {
          hits.push({ file, line: i + 1, old: m[0], new: m[0].replace(/hub(["']?)$/, 'product$1'), rewrittenBy: null, profile: true });
        }
      }
      for (const m of line.matchAll(RENAMED_CI_RE)) {
        const next = RENAMED_CI_NAMES.find(([o]) => o === m[1])[1];
        // Per match, not per line: only the fragment path itself is rewritten, not a job named beside it.
        let rewrittenBy = null;
        if (file === '.gitlab-ci.yml') {
          for (const [f, by] of fragments) {
            for (let at = line.indexOf(f); at !== -1 && !rewrittenBy; at = line.indexOf(f, at + 1)) {
              if (m.index >= at && m.index < at + f.length) rewrittenBy = by;
            }
          }
        }
        hits.push({ file, line: i + 1, old: m[1], new: next, rewrittenBy });
      }
    });
  }
  return hits;
}

// The Product's pattern gates, whose workflow passes `--profile product` since E123. A copy the team edited
// is kept by `yad update` — and one from before 4.0 accepts only `code|hub`, so it fails every Product PR
// with "unknown --profile 'product'" (review 1). 'rejects' when the gate's own `case "$PROFILE" in …)` list lacks
// `product`; 'unmapped' when it has it, but the gate branches on `= hub` with no line turning `product`
// into `hub` — then `product` passes the list and silently skips every Product rule (review 2); null otherwise,
// and for a copy with no such list, which is not judged. The shipped copies branch on `= product` since
// E124 (and turn `hub` into `product`), so they read null here; the `= hub` shape is an older copy's.
//
// Every case, as gate shape × the value a workflow passes (E124):
//   gate                                           passes product     passes hub
//   branches on `= hub`, maps product -> hub       ok                 ok
//   branches on `= hub`, no mapping                'unmapped'         ok
//   list without `product` (before 4.0)            'rejects'          ok
//   branches on `= product`, maps hub -> product   ok (shipped)       ok (shipped)
//   branches on `= product`, no mapping            ok                 skips the Product rules — see below
// The last cell is not judged here, from the gate: it is closed from the workflow side instead. A team's own CI
// line that passes `--profile hub` literally is a `renamed-ref:` hit (OLD_PROFILE_RE), and yad's own old
// workflow is a `renamed:` one. A value passed through a variable is not seen.
export const PRODUCT_PROFILE_GATES = Object.freeze(['checks/commit-message.sh', 'checks/pr-title.sh', 'checks/pr-template.sh']);
export function productProfileGap(file) {
  const text = readPlainText(file);
  if (text === null) return null;
  const list = text.match(/^\s*case\s+"\$PROFILE"\s+in\s+([^)]*)\)/m);
  if (!list) return null;
  if (!list[1].split('|').map((x) => x.trim()).includes('product')) return 'rejects';
  // Any spelling of the mapping on one line — `[ "$PROFILE" = product ] && PROFILE=hub`, `[[ $PROFILE == product ]]
  // && …`, a `product) PROFILE=hub ;;` arm — and any spelling of the branch: quoted or not, `=` or `==`.
  // A comment is prose, not code: the shipped copies explain the mapping in one.
  const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const mapped = /product[^\n]*\bPROFILE=["']?hub\b/.test(code);
  // The line that maps the old name (the shipped shape since E124: turn `hub` into `product`) compares with `= hub` too, but it is
  // the mapping, not a branch — so it is not what the branch test below looks for.
  const branches = code.split('\n').filter((l) => !/\bPROFILE=["']?product\b/.test(l)).join('\n');
  return /\$\{?PROFILE\}?"?\s*==?\s*["']?hub\b/.test(branches) && !mapped ? 'unmapped' : null;
}
// What each gap does to a Product PR, and the one fix for both — shared by `yad doctor` and `yad update`.
export const productProfileEffect = (gap, gate, passing) => (gap === 'rejects'
  ? `${gate} does not accept \`--profile product\`, which ${passing} — every Product PR fails that check`
  : `${gate} accepts \`--profile product\` but never turns it into \`hub\`, which ${passing} — so it skips the Product's rules and passes what it should stop`);
export const PRODUCT_PROFILE_FIX = 'add `product` to its `case "$PROFILE" in` list and `[ "$PROFILE" = product ] && PROFILE=hub` after it — or replace it with the shipped copy, which branches on `product` itself: `yad update --overwrite-local`';

// The Product's checks workflows, under the new name and the old (E123): an edited old one is kept, and runs.
export const PRODUCT_CHECK_WORKFLOWS = Object.freeze([
  '.github/workflows/yad-product-checks.yml', '.gitlab/ci/yad-product-checks.yml',
  // pr-title + pr-template moved here on GitHub (#425), with their `--no-renames` diff lines.
  '.github/workflows/yad-product-pr-text.yml',
  '.github/workflows/yad-hub-checks.yml', '.gitlab/ci/yad-hub-checks.yml',
]);
// Those of them on disk that pass `--profile product` to the gates.
// yad's own workflows, and the team's own CI files (E124 review 2): a team that follows `renamed-ref:` and changes
// its `--profile hub` to `product` must then hear from `profile:` if an edited gate still rejects it.
export const workflowsPassingProduct = (root) => [...new Set([...PRODUCT_CHECK_WORKFLOWS,
  ...renamedNameFiles(root).filter((rel) => /\.ya?ml$/.test(rel))])].filter((rel) => {
  const text = readPlainText(path.join(root, rel));
  return text !== null && /--profile(?:=|[ \t]+)(["']?)product\1(?![\w.-])/.test(text);
});
// The Product gates that would mishandle `--profile product` (E124 reviews 2–4): refuse it ('rejects'), or take it
// and skip the Product's rules ('unmapped'). Each gate's state decides what to do first, and is read from the
// provenance record through `productActions` — never guessed from the file:
//   state          what it is                                            before a run      on update   --overwrite-local
//   'outdated'     yad's own copy, older than this release               run yad update    replaced    replaced
//   'unrecorded'   no record (a pre-3.16 install): update backs it up    run yad update    replaced    replaced
//   'kept'         edited since yad wrote it: update keeps it            fix it            fix it      replaced
//   'unreadable'   the settings do not read (or are not an object), or   restore the file, then run yad update
//                  the provenance record does not: yad cannot tell (with
//                  an unreadable record, update itself refuses until then)
//   'drift'        a file under two names says different things (E122):  yad migrate --apply, then doctor
//                  every command but doctor/migrate/report refuses until
//                  one copy is kept — so nothing else can be the first step
//   'unmanaged'    yad has no action for it (Product not verified)       fix it by hand    same        same
// 'unreadable' and 'unmanaged' are read from the file on disk; 'drift' reads no provenance record.
// On a run that fixes, a gate that run replaces is left out: after it, the gate is the shipped copy.
// `drift`: `productDriftPairs(root)` (cli/epic-state.mjs; plan.mjs lists no epics) — the pairs every command refuses
// on. Only `yad doctor` passes it: `yad check`/`update` never run under drift, the dispatcher refuses them first.
export function productGateBlockers(root, { fix = false, overwriteLocal = false, drift = [] } = {}) {
  let actions = [];
  let unreadable = null; // the file that does not read, for 'unreadable' (review 5)
  const settings = productConfigPath(root);
  try {
    // Not an object is as unreadable as not parsing: `yad doctor` fails both (review 6).
    if (exists(settings) && !isPlainObject(readJSONStrict(settings, null))) throw new Error('not an object');
  } catch { unreadable = path.relative(root, settings).split(path.sep).join('/'); }
  const drifted = !unreadable && drift.length ? drift : null;
  if (!unreadable && !drifted) {
    try { actions = productActions(root); } catch { unreadable = MANAGED_LEDGER; }
  }
  const byGate = new Map(actions.filter((a) => a.managed)
    .map((a) => [path.relative(root, a.managed.dest).split(path.sep).join('/'), a]));
  const out = [];
  for (const gate of PRODUCT_PROFILE_GATES) {
    const gap = productProfileGap(path.join(root, gate));
    if (!gap) continue;
    const a = byGate.get(gate);
    let state;
    if (unreadable) state = 'unreadable';
    else if (drifted) state = 'drift';
    else if (!a) state = 'unmanaged';
    else if (a.status === 'modified') state = fix && overwriteLocal ? null : 'kept';
    else state = fix ? null : (a.backup ? 'unrecorded' : 'outdated');
    if (state) out.push({ gate, gap, state, ...(unreadable ? { file: unreadable } : {}), ...(drifted ? { pairs: drifted } : {}) });
  }
  return out;
}
const gapWords = (b) => `${b.gate} (it ${b.gap === 'rejects' ? 'refuses `--profile product`, so every Product PR would fail it' : 'takes `--profile product` but then skips the Product\'s rules'})`;
// The drifted pairs, said once: which files say different things (E122).
const driftWords = (pairs) => `${pairs.map((p) => `${p.canonical} and ${p.legacy}`).join('; ')} say different things`;
const saved = (b) => `${b.gate}${BACKUP_SUFFIX}`;
// What to do about ONE gate — `yad doctor`'s `profile:<gate>` hint.
export function gateProfileFix(b) {
  if (b.state === 'outdated') return 'run `yad update`: it replaces this copy, which yad wrote, with the shipped one';
  if (b.state === 'unrecorded') return `run \`yad update\`: it replaces it with the shipped one and saves yours as ${saved(b)}`;
  if (b.state === 'kept') return `it was changed by hand, so \`yad update\` keeps it: ${PRODUCT_PROFILE_FIX} (your copy is saved as ${saved(b)})`;
  if (b.state === 'drift') return `${driftWords(b.pairs)}, so \`yad update\` refuses until one copy is kept: run \`yad migrate\` to see the difference, then \`yad migrate --apply\` to keep one, then \`yad doctor\` again — it says what this check needs`;
  if (b.state === 'unreadable') return `restore ${b.file} from git — it does not read, so yad cannot tell whether this copy is its own${b.file === MANAGED_LEDGER ? ' (and `yad update` refuses until then)' : ''} — then run \`yad update\` and \`yad doctor\` again`;
  return `fix it by hand — yad does not manage the checks on this Product, so no \`yad update\` replaces it: ${PRODUCT_PROFILE_FIX.split(' — ')[0]}`;
}
// What to do before a team changes its `--profile hub` to `product`, or '' when nothing stands in the way —
// one sentence for `yad doctor` and `yad check`/`update` alike, naming EVERY gate in the way, each group with
// its own step (review 4: naming only the edited one let a stale one fail every PR).
export function oldProfileAdvice(blockers) {
  if (!blockers.length) return '';
  const parts = [];
  const split = blockers.filter((b) => b.state === 'drift');
  if (split.length) {
    const names = split.map((b) => b.gate);
    const listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} need` : `${names[0]} needs`;
    parts.push(`run \`yad migrate\` to see the difference, then \`yad migrate --apply\` to keep one copy — ${driftWords(split[0].pairs)}, so every yad command but \`yad doctor\`, \`yad migrate\` and \`yad report\` refuses until then — and \`yad doctor\` again: it says what ${listed}`);
  }
  const lost = blockers.filter((b) => b.state === 'unreadable');
  if (lost.length) {
    parts.push(`restore ${lost[0].file} from git (it does not read, so yad cannot tell ${lost.length > 1 ? `which of ${lost.map(gapWords).join('; and ')} are` : `whether ${gapWords(lost[0])} is`} its own), then run \`yad update\` and \`yad doctor\` again`);
  }
  const replace = blockers.filter((b) => b.state === 'outdated' || b.state === 'unrecorded');
  if (replace.length) {
    const backed = replace.filter((b) => b.state === 'unrecorded');
    parts.push(`run \`yad update\`, which replaces ${replace.map(gapWords).join('; and ')}${backed.length ? ` (saving your ${backed.length > 1 ? 'copies' : 'copy'} as ${backed.map(saved).join(', ')})` : ''}`);
  }
  const kept = blockers.filter((b) => b.state === 'kept');
  if (kept.length) {
    parts.push(`fix ${kept.map(gapWords).join('; and ')} — ${kept.length > 1 ? 'they were' : 'it was'} edited, so \`yad update\` keeps ${kept.length > 1 ? 'them; for each one' : 'it'}: ${PRODUCT_PROFILE_FIX}`);
  }
  const own = blockers.filter((b) => b.state === 'unmanaged');
  if (own.length) {
    parts.push(`fix ${own.map(gapWords).join('; and ')} by hand — yad does not manage the checks on this Product`);
  }
  // `; then`, never `; and` — the gate lists inside a part already use `; and` (review 5).
  return `but first ${parts.join('; then ')}`;
}

// The new name of a renamed CI file is not installed while an edited old one is kept (`modified`): both
// would run on GitHub — every gate twice, the stock one undoing whatever the team's edit loosened — and on
// GitLab the new one would sit there included by nothing. `--overwrite-local` installs it with the rename.
export function withoutKeptRenames(actions) {
  const kept = new Set(actions.filter((a) => a.rename && a.status === 'modified').map((a) => path.join(a.root, a.rename.to)));
  if (!kept.size) return actions;
  return actions.filter((a) => a.rename || !(a.managed && !exists(a.managed.dest) && kept.has(a.managed.dest)));
}

export function legacyRepoActions(root, repo) {
  return legacyFileActions(repo.name, path.resolve(root, repo.path), LEGACY_REPO_FILES[repo.platform], wiringFor(repo.platform));
}

export function legacyProductActions(root) {
  const productConfig = readJSON(productConfigPath(root));
  if (!isVerifiedLedger(productConfig)) return [];
  const wiring = [...PRODUCT_WIRING.common, ...(PRODUCT_WIRING[productConfig.platform] || [])];
  return legacyFileActions('product', root, LEGACY_PRODUCT_FILES[productConfig.platform], wiring);
}

// Per-repo wiring (gate scripts, CI, PR template).
export function repoActions(root, repo) {
  const repoRoot = path.resolve(root, repo.path);
  const ledger = readManagedLedger(repoRoot);
  const actions = wiringFor(repo.platform).map((w) =>
    wiredFileAction(repo.name, w.dest, asset(w.src), path.join(repoRoot, w.dest), { root: repoRoot, exec: !!w.exec, ledger }),
  );
  // A repo that already carries ANY of its wiring is a wired repo, and a template a later release
  // ADDED to the wiring is `new` there, not `missing` — the same relabel a new first-party skill
  // gets, for the same reason: `yad update` (--scope=changed) excludes only the literal 'missing'.
  // Without it an upgrade rewrites the files that CALL the new template (`outdated`) while skipping
  // the template itself, and every PR fails the gate with "file not found" until someone runs
  // `yad check --fix`. The ledger tells the two absences apart: a file yad RECORDED writing and
  // someone since removed stays `missing` (the team's deletion is respected, as before), while one
  // yad never wrote is the new template. A repo with none of its wiring stays `missing` throughout:
  // update never does one-time setup.
  //
  // "Wired" means yad wired it: the ledger has records, or (an install from before the ledger) a
  // gate script under checks/ is present. A team-owned file that merely occupies a wired path — a
  // hand-written PR template reads as `outdated` — is not evidence, or update would perform the
  // whole one-time setup on a repo that never asked for it.
  const wired = Object.keys(ledger).length > 0
    || actions.some((a) => a.status !== 'missing' && a.item.startsWith('checks/'));
  const link = productLinkAction(root, repo, repoRoot);
  if (link) actions.push(link);
  // E158: the short rules block, in a repo cloned here that is not the Product itself (a monorepo entry has
  // the Product's full block in the same file). Not relabelled here: like the wiring, it is `new` for `yad
  // update` only on a wired repo (below), so update never does a repo's one-time setup.
  if (!samePath(repoRoot, path.resolve(root)) && isDirectory(repoRoot)) {
    actions.push(...agentFileActions(repoRoot, ideTargetsFor(root), { scope: repo.name, lines: pointerBlock(), relabel: false }));
    // E158b: the agent guard and the read-only allow list, so a session opened in the code repo has them too.
    actions.push(...repoAgentGuardActions(repoRoot, ideTargetsFor(root), { scope: repo.name, ledger }));
    // E178: the live activity record, while the Product says `"activity": true`.
    actions.push(...repoActivityActions(root, repoRoot, ideTargetsFor(root), { scope: repo.name, ledger }));
  }
  if (!wired) return actions;
  // The record is not a template: an absent one on a wired repo is always `new` (nothing to respect).
  const neverWritten = (a) => !a.managed || !ledger[rel(a.managed.root, a.managed.dest)];
  return actions.map((a) => (a.status === 'missing' && neverWritten(a) ? { ...a, status: 'new' } : a));
}

// The git repo a folder belongs to (its top level), or '' when it is not in one.
const gitTop = (dir) => {
  const r = run('git', ['rev-parse', '--show-toplevel'], { cwd: dir });
  return r.ok ? path.resolve(r.stdout.trim()) : '';
};

// The Product's git_url as a code repo may carry it: no user name or password (review 1). `setup` takes
// it from `git remote get-url origin`, which can hold a token; the record is committed to every code
// repo, some of which may be seen by more people than the Product.
export function publicGitUrl(u) {
  if (typeof u !== 'string' || !u) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) return u; // scp-style ssh (git@host:org/repo) holds no password
  try {
    const x = new URL(u);
    // An ssh user (`git@`) is the login name, not a secret, and the checkout reads the url by it.
    if (!/^(git\+)?ssh:$/i.test(x.protocol)) x.username = '';
    x.password = '';
    // A token can ride in the query or the fragment too (`?access_token=…`); a clone url needs neither.
    x.search = '';
    x.hash = '';
    return x.toString();
  } catch { return null; }
}

// E120. `.sdlc/product-link.json` in a connected code repo: where its Product lives. Generated, not
// copied from a template, so it is not in the managed ledger. `git_url` and `default_branch` come from
// the Product's own settings every time; `path` (where CI checks the Product out) is the team's to
// change and is kept. Any other key in the file is kept too. A code repo that IS the Product's git repo
// (a monorepo) gets none: the gates already read a Product kept in the repo from the base.
export function productLinkAction(root, repo, repoRoot) {
  if (!exists(repoRoot)) return null;
  const top = gitTop(repoRoot);
  if (!top || top === gitTop(root)) return null;
  const dest = path.join(repoRoot, PRODUCT_LINK);
  const productConfig = readJSON(productConfigPath(root), {}) || {};
  const base = {
    scope: repo.name,
    item: PRODUCT_LINK,
    root: repoRoot,
    paths: [PRODUCT_LINK],
  };
  // A record under a linked folder of the repo (its `.sdlc`) is a refused row at plan time (#235), as a wired
  // file's is: planned as a write, its apply would throw midway through the run.
  const at = destState(dest, repoRoot);
  if (at.state === 'refused') return { ...base, status: 'modified', writesNothing: true, refused: at.refused, apply: () => {} };
  let current;
  try { current = readJSONStrict(dest, null, { within: repoRoot }); } catch { current = undefined; }
  const want = {
    git_url: publicGitUrl(productConfig.git_url),
    path: isPlainObject(current) && typeof current.path === 'string' && current.path ? current.path : PRODUCT_LINK_DEFAULT_PATH,
    // Unknown stays null (review 1): a guessed `main` failed every clone of a Product whose trunk is
    // `master`; with none, checks/product-checkout.sh clones the remote's own default branch.
    default_branch: typeof productConfig.default_branch === 'string' && productConfig.default_branch ? productConfig.default_branch : null,
  };
  // A record that does not parse, or is not an object, is someone's: reported and never overwritten by
  // a plain update; `--overwrite-local` saves it beside itself first, like any managed file.
  if (current === undefined || (current !== null && !isPlainObject(current))) {
    const backup = backupPathFor(dest);
    return {
      ...base, status: 'modified', backup,
      // Only a plain file is saved (#222): a link, a folder or a device is never read or copied through, and
      // `writeJSON` replaces it.
      apply: () => {
        try { backupPlain(dest, backup); } catch (e) { if (e?.code !== NOT_PLAIN_FILE && e?.code !== FILE_TOO_BIG && e?.code !== 'ENOENT') throw e; }
        writeJSON(dest, want, { within: repoRoot });
      },
    };
  }
  const same = current && ['git_url', 'path', 'default_branch'].every((k) => current[k] === want[k]);
  // Right on disk is `ok` — like every wired file `yad setup` leaves for the team to commit, so a fresh
  // setup reports no drift. But the gates read the record from the default branch, so `--push` must
  // commit one that is not committed AS IT IS on disk (reviews 1–2: a record setup or a plain --fix had
  // written, or rewritten, was never committed by a later --push): `pendingCommit` makes reconcile
  // stage it with the rest. `git diff HEAD` also sees a staged-only change. One the repo's .gitignore
  // covers cannot be committed by --push at all — `yad doctor` says what to do instead.
  const git = (...a) => run('git', a, { cwd: repoRoot }).ok;
  const committed = () => git('ls-files', '--error-unmatch', '--', PRODUCT_LINK) && git('diff', '--quiet', 'HEAD', '--', PRODUCT_LINK);
  const ignored = () => git('check-ignore', '-q', '--', PRODUCT_LINK);
  const status = current === null ? 'missing' : !same ? 'outdated' : 'ok';
  return {
    ...base,
    status,
    pendingCommit: status === 'ok' && !committed() && !ignored(),
    apply: () => writeJSON(dest, { ...(current || {}), ...want }, { within: repoRoot }),
  };
}

// Product wiring (gate-sync + verified-commits CI on the Product itself). Only when the Product has a
// platform and the verified ledger is explicitly enabled — a local Product stays local, with no error.
export function productActions(root) {
  const productConfig = readJSON(productConfigPath(root));
  // `ledger` is the canonical switch and `bridge_enabled` its older spelling (the documented Product settings schema); older setup versions
  // wrote `bridge` — `isVerifiedLedger` accepts an explicit true in either spelling, and is the one
  // predicate the CLI, the wiring, and the ledger hook all read (#186). Wire nothing otherwise.
  if (!isVerifiedLedger(productConfig)) return [];
  const ledger = readManagedLedger(root);
  return [...PRODUCT_WIRING.common, ...(PRODUCT_WIRING[productConfig.platform] || [])].map((w) =>
    wiredFileAction('product', w.dest, asset(w.src), path.join(root, w.dest), { root, exec: !!w.exec, ledger }),
  );
}

// ---- harness hooks (#171, two harnesses since E11) ---------------------------------------------
//
// Every function here takes an ADAPTER — the per-harness record in `HOOK_ADAPTERS` that says which
// file, which event key, which tool-name matcher, which command, and which of the two entry shapes.
// It defaults to Claude Code's, so the callers and tests written when there was only one harness read
// exactly as they did. What changed is that "the hook" is no longer a single spelling compiled in.
// The desired hook entry, in the shape THIS harness reads it. `nested: true` is Claude Code's, where
// one matcher entry carries a list of commands; `false` is Cursor's flat entry. `failClosed: false`
// is written once, on a new entry, to state the stance the script already takes — only an explicit
// deny blocks. It is never enforced afterwards: a team that turns it on has made a choice.
// An `observe` hook (E43's capture) only watches, so it states no `failClosed`; a null matcher is an
// event that takes none.
export const hookEntry = (adapter = CLAUDE_HOOK_ADAPTER) => (adapter.nested
  ? { ...(adapter.matcher ? { matcher: adapter.matcher } : {}), hooks: [{ type: 'command', command: adapter.command }] }
  : { ...(adapter.matcher ? { matcher: adapter.matcher } : {}), command: adapter.command, ...(adapter.observe ? {} : { failClosed: false }) });

// Ours is a hook command EXACTLY equal to one we have written — the current spelling or a
// documented past one, FOR THIS HARNESS. Never "the entry at index N", never "the entry with our
// matcher", and deliberately never a substring test: `includes('hooks/ledger-guard.sh')` would also
// claim a team's own wrapper at `.claude/hooks/ledger-guard.sh` and silently rewrite it to ours, on
// the `outdated` path that takes no backup. Matching exactly means the worst case is a second entry
// (the guard runs twice — harmless) instead of someone else's hook disappearing.
//
// Per-harness and not one shared set: the two commands name different variables, and a `.cursor`
// entry spelled with `$CLAUDE_PROJECT_DIR` is someone else's, not an old one of ours to normalise.
const isOurCommand = (adapter, command) => typeof command === 'string'
  && (command === adapter.command || adapter.legacyCommands.includes(command));
const entryIsOurs = (adapter, entry) => (adapter.nested
  ? Array.isArray(entry?.hooks) && entry.hooks.some((h) => isOurCommand(adapter, h?.command))
  : isOurCommand(adapter, entry?.command));

// Additive merge of our pre-edit entry into a parsed settings object. Returns `{ settings, changed }`;
// `settings` is a new object, so a caller can compare without mutating.
// A matcher the team NARROWED is left alone (only the command is normalised) — the same respect for
// a local edit that `modified` gives a managed file. Widening it back would silently undo their choice.
export function mergeHookSettings(input, adapter = CLAUDE_HOOK_ADAPTER) {
  // A SHAPE WE DO NOT RECOGNISE IS REFUSED, not overwritten. `hooks` that is not an object, or an
  // event whose value is not a list, means the team's file says something this merge cannot read —
  // and rebuilding it from our own entry would delete whatever was there. That runs on the `outdated`
  // path, which takes no backup, in a file yadflow has never written before and does not own.
  //
  // `unreadable` is returned rather than thrown so the caller can report it exactly as it reports a
  // file that will not parse: warn, status `modified`, write nothing, and let a human look at it.
  // (An input that is not an object at all is a different case — there is nothing to lose, so it is
  // synthesized as before.)
  if (isPlainObject(input)) {
    if (Object.hasOwn(input, 'hooks') && !isPlainObject(input.hooks)) {
      return { settings: input, changed: false, unreadable: 'hooks is not an object' };
    }
    const existing = isPlainObject(input.hooks) ? input.hooks[adapter.event] : undefined;
    if (existing !== undefined && !Array.isArray(existing)) {
      return { settings: input, changed: false, unreadable: `hooks.${adapter.event} is not a list` };
    }
  }
  const settings = { ...(isPlainObject(input) ? input : {}) };
  let changed = false;
  // Keys the FILE requires beside `hooks` (Cursor's `version`), added only when absent — see the
  // `preamble` note in the manifest. A file we create gets them; a file the team wrote keeps theirs.
  for (const [key, value] of Object.entries(adapter.preamble || {})) {
    if (Object.hasOwn(settings, key)) continue;
    settings[key] = value;
    changed = true;
  }
  const hooks = { ...(isPlainObject(settings.hooks) ? settings.hooks : {}) };
  const entries = Array.isArray(hooks[adapter.event]) ? hooks[adapter.event].map((e) => ({ ...e })) : [];
  let found = false;
  for (const entry of entries) {
    if (adapter.nested) {
      if (!Array.isArray(entry.hooks)) continue;
      entry.hooks = entry.hooks.map((h) => {
        if (!isOurCommand(adapter, h?.command)) return h;
        found = true;
        if (h.command === adapter.command && h.type === 'command') return h;
        changed = true;
        return { ...h, type: 'command', command: adapter.command };
      });
    } else {
      if (!isOurCommand(adapter, entry.command)) continue;
      found = true;
      if (entry.command === adapter.command) continue;
      entry.command = adapter.command;
      changed = true;
    }
  }
  if (!found) { entries.push(hookEntry(adapter)); changed = true; }
  hooks[adapter.event] = entries;
  settings.hooks = hooks;
  return { settings, changed };
}

// The inverse of the merge: take OUR entry out and leave everything else exactly as it was. Returns
// `{ settings, changed }`, and `changed: false` when there was nothing of ours to remove.
//
// An entry is removed whole only when it carried nothing but our command. Claude Code's shape lets a
// single matcher entry hold several commands, so a team that added theirs beside ours keeps their
// entry, minus our line. The same refusal as the merge applies to a shape we cannot read: it is not
// ours to rewrite.
export function unmergeHookSettings(input, adapter = CLAUDE_HOOK_ADAPTER) {
  if (!isPlainObject(input) || !isPlainObject(input.hooks)) return { settings: input, changed: false };
  const entries = input.hooks[adapter.event];
  if (!Array.isArray(entries)) return { settings: input, changed: false };
  let changed = false;
  const kept = [];
  for (const entry of entries) {
    if (!entryIsOurs(adapter, entry)) { kept.push(entry); continue; }
    changed = true;
    if (!adapter.nested) continue;                       // flat entry: ours entirely, drop it
    const others = entry.hooks.filter((h) => !isOurCommand(adapter, h?.command));
    if (others.length) kept.push({ ...entry, hooks: others });
  }
  if (!changed) return { settings: input, changed: false };
  const hooks = { ...input.hooks };
  // Leave no empty array behind where the team had no such key before us.
  if (kept.length) hooks[adapter.event] = kept; else delete hooks[adapter.event];
  const settings = { ...input };
  if (Object.keys(hooks).length) settings.hooks = hooks; else delete settings.hooks;
  return { settings, changed: true };
}

// A hand-wired command that names OUR guard but would not work — returned as a sentence, or null.
//
// The discipline everywhere else is that a command we did not write is the team's, and we leave it
// alone. This is the one exception, and it is narrow on purpose: it fires only on a command that
// references our own script names, only for a harness whose hook answers with a JSON verdict, and it
// only REPORTS. The reason it earns the exception is that the mistake is catastrophic and silent —
// wiring `ledger-guard.sh` straight into Cursor, or adding `--format cursor` in a spelling the
// command string never splits, makes the guard answer with empty stdout, which Cursor reads as
// "deny", which blocks EVERY file write in the project with nothing saying why.
//
// `check-gates.md` documents hand-wiring for other harnesses, so this is a path people are invited
// down; it should have a handrail.
export function miswiredGuardCommand(entry, adapter) {
  if (!adapter?.requiresJsonVerdict) return null;
  const command = adapter.nested
    ? (Array.isArray(entry?.hooks) ? entry.hooks.map((h) => h?.command).find((cmdStr) => typeof cmdStr === 'string' && /ledger-guard/.test(cmdStr)) : undefined)
    : entry?.command;
  if (typeof command !== 'string' || !/ledger-guard/.test(command)) return null;
  if (command === adapter.command) return null;
  if (adapter.legacyCommands.includes(command)) return null;
  // Names the shared script rather than the adapter's wrapper.
  if (!/ledger-guard-cursor/.test(command) && !/--format[= ]cursor/.test(command)) {
    return `${command} answers with an exit code, not the JSON verdict this harness needs — it will block every file write`;
  }
  // Names the right protocol but through a spelling we do not own, so we cannot vouch for it.
  return `${command} is not the command yad wires (${adapter.command}) — check it answers with a JSON verdict, or it will block every file write`;
}

// Does the installed entry still select at least one file-editing tool? The merge deliberately
// leaves a narrowed `matcher` alone — it is the team's — but a matcher narrowed to nothing (blanked,
// or pointed at `Bash`) means the guard is installed and never fires, which must not read as healthy.
// The matcher is a regex the harness tests tool names against, so test it as one; an invalid regex
// cannot fire either. The tool names tested are the ADAPTER's: Cursor's `Delete` is a file write and
// Claude's `MultiEdit` is a tool Cursor does not have, so one shared list would be wrong for both.
export function hookMatcherFires(settings, adapter = CLAUDE_HOOK_ADAPTER) {
  const entries = settings?.hooks?.[adapter.event];
  if (!Array.isArray(entries)) return false;
  // An event that takes no matcher (Cursor's `afterFileEdit`) fires whenever our entry is there.
  if (!adapter.matcher) return entries.some((e) => entryIsOurs(adapter, e));
  const tools = adapter.matcher.split('|');
  for (const entry of entries) {
    if (!entryIsOurs(adapter, entry)) continue;
    // Both harnesses document an empty matcher as matching every tool; Cursor documents `*` the same
    // way. `*` is NOT a valid regex on its own (`new RegExp('*')` throws "Nothing to repeat"), so
    // testing it as one would drop into the catch below and report a correctly configured project as
    // an installed-but-dead guard — a warning the team can only clear by breaking their own config.
    if (!entry.matcher || entry.matcher === '*') return true;
    let re;
    try { re = new RegExp(entry.matcher); } catch { continue; }
    if (tools.some((t) => re.test(t))) return true;
  }
  return false;
}

// One harness's settings file as an action. Not a `wiredFileAction`: there is no template to compare
// bytes against — the file belongs to the team and we own exactly one entry inside it. So it is also
// deliberately NOT recorded in `.sdlc/managed.json` (recordManagedWrites only records a dest that
// byte-matches its src); the marker above is its provenance instead.
const unparsedSaid = new Set();
// What is said of a settings file that is a link or not a plain file (E125 b), after its name.
const SETTINGS_NOT_PLAIN = 'is a link or not a plain file, so it was not read';
// `where` names a connected code repo in the warnings (E158b); the Product's own files need no name.
function hookSettingsAction(root, adapter, merge = (obj) => mergeHookSettings(obj, adapter), where = null) {
  const ide = adapter.target;
  const relDest = adapter.settings;
  const named = where ? `${where}/${relDest}` : relDest;
  const dest = path.join(root, relDest);
  // A plain file only (E125 b): the file is committed in the Product, so a link there could point outside
  // it, or at a device whose read never ends. A link or a folder is never read and never written — not even
  // one whose target is missing, which a "missing" answer would replace with a new file.
  let raw = null;
  let notPlain = false;
  // A file too big to read (#215) is the team's file all the same: refused below like one that does not
  // parse, and never treated as missing, which would write a new file over it.
  let tooBig = false;
  try { raw = readPlainFile(dest, { within: root }); } catch (e) {
    if (e?.code === FILE_TOO_BIG) tooBig = true;
    else if (e?.code === NOT_PLAIN_FILE) notPlain = notPlainSaid(e, SETTINGS_NOT_PLAIN);
    else throw e;
  }
  let parsed = null;
  let unreadable = tooBig;
  if (raw !== null) {
    try { parsed = JSON.parse(raw); } catch { unreadable = true; }
    if (!unreadable && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))) unreadable = true;
  }
  // Scope is the IDE target, item the file under it, so the report reads `.claude/settings.json`
  // once — the same scope the skills for that target are grouped under.
  //
  // `paths` is EMPTY, unlike every other action's: it is the pathspec `yad update --push` stages, and
  // every other entry in that allowlist is a file yad wrote in full. This one the team co-owns, so
  // staging it wholesale would sweep their unrelated working-tree edits into a `chore(yad-update)`
  // commit pushed straight to the default branch, bypassing review. The entry is theirs to commit.
  // `shared` names the file for `yad update --open-pr`, which stages it only when the change is yad's alone
  // (reconcile; E157 update review 11): without it a merged update ships a hook script nothing runs.
  // `mergeShared` adds yad's entry to a settings object, so reconcile can tell a file that is yad's alone.
  const base = { scope: ide, item: path.basename(relDest), root, paths: [], shared: relDest, mergeShared: merge };
  // A settings file we cannot READ is never rewritten — not even by `--overwrite-local`.
  //
  // For a managed file, `--overwrite-local` restores the shipped template, which is coherent. Here
  // there is no template: only the parse failed, and everything the file holds — permissions, env,
  // other hooks — is the team's. Synthesizing a replacement from an empty object would discard all of
  // it, and `--overwrite-local` is a generic recovery command someone runs for an unrelated drifted
  // gate script. So this reports `modified` forever and writes nothing; the human fixes the JSON.
  //
  // Warned at PLAN time, not from apply(): reconcile only reaches a `modified` action's apply() with
  // `--overwrite-local`, so a plain `yad check --fix` would print nothing but the generic drift
  // hand — "replace them with `yad update --overwrite-local`" — advice that can never clear this,
  // since this action deliberately writes nothing. The specific reason has to surface either way.
  if (notPlain) {
    if (!unparsedSaid.has(`${dest}\0not-plain`)) {
      unparsedSaid.add(`${dest}\0not-plain`);
      warn(`${named} ${notPlain} — yad's entries in it (hooks, the read-only allow list) cannot be written; replace it with the real file (not a link), then re-run \`yad check --fix\``);
    }
    return { ...base, status: 'modified', writesNothing: true, apply: () => {} };
  }
  if (unreadable) {
    // Said once per file, not once per action: up to four share `.claude/settings.json` (E158 review 1).
    if (!unparsedSaid.has(`${dest}\0${raw}`)) {
      unparsedSaid.add(`${dest}\0${raw}`);
      warn(tooBig ? `${named} ${TOO_BIG_SAID} — yad's entries in it (hooks, the read-only allow list) cannot be written; replace it with a file of the right size, then re-run \`yad check --fix\``
        : `${named} does not parse — yad's entries in it (hooks, the read-only allow list) cannot be written; fix the JSON, then re-run \`yad check --fix\``);
    }
    return { ...base, status: 'modified', writesNothing: true, apply: () => {} };
  }
  const { changed, unreadable: unmergeable } = merge(parsed);
  // Same treatment as a file that does not parse, and for the same reason: everything in it is the
  // team's, there is no shipped template to restore, and `--overwrite-local` must not invent one.
  if (unmergeable) {
    warn(`${named}: ${unmergeable} — the ${adapter.label || 'ledger guard'} cannot be wired without discarding what is there; fix it by hand, then re-run \`yad check --fix\``);
    return { ...base, status: 'modified', writesNothing: true, apply: () => {} };
  }
  return {
    ...base,
    status: raw === null ? 'missing' : changed ? 'outdated' : 'ok',
    // Re-read at apply() time rather than closing over the merge computed above: setup and reconcile
    // build every action before applying any, so the file may have been written since.
    //
    // A no-op when the entry is already there. `yad setup` re-applies with force:true, which reaches
    // an `ok` action — and an unconditional write would reformat a team's hand-formatted (but valid)
    // settings.json to writeJSON's style on every re-run. Nothing is lost, but the diff noise lands
    // in a committed file we only own one entry of.
    //
    // The re-read is STRICT. `readJSON`'s swallow-and-default would turn a file that became
    // unparseable between plan and apply into `{}` and write the team's whole config away — with no
    // backup, since that is the branch above. Re-check instead, and refuse the same way.
    apply: () => {
      if (!changed && raw !== null) return;
      // The same plain read: a link or a folder put there since the plan is left untouched.
      let text;
      try { text = readPlainFile(dest, { within: root }); } catch (e) {
        if (e?.code === NOT_PLAIN_FILE) { warn(`${named} ${notPlainSaid(e, SETTINGS_NOT_PLAIN)} — left untouched; replace it with the real file (not a link), then re-run \`yad check --fix\``); return; }
        if (e?.code === FILE_TOO_BIG) { warn(`${named} ${TOO_BIG_SAID} — left untouched; replace it with a file of the right size, then re-run \`yad check --fix\``); return; }
        text = '';  // unreadable — refused below, as a file that does not parse
      }
      if (text !== null) {
        let current;
        try { current = JSON.parse(text); } catch { /* unreadable — refused below */ }
        if (!current || typeof current !== 'object' || Array.isArray(current)) {
          warn(`${named} does not parse — left untouched; fix the JSON, then re-run \`yad check --fix\``);
          return;
        }
        const merged = merge(current);
        if (merged.unreadable) {
          warn(`${named}: ${merged.unreadable} — left untouched; fix it by hand, then re-run \`yad check --fix\``);
          return;
        }
        writeJSON(dest, merged.settings, { within: root });
        return;
      }
      // No `mkdirSync` first: it would make folders through a linked one; `writeJSON` makes them after its check.
      writeJSON(dest, merge({}).settings, { within: root });
    },
  };
}

// A block yad owns inside a file the team owns (E158): AGENTS.md and CLAUDE.md. Like the agent settings file
// above, the file is the team's, so `paths` is EMPTY (`yad update --push` never stages it) and `shared` names it
// for `yad update --open-pr`, which stages it only when the change is yad's block alone (reconcile). It is
// text, not JSON: `mergeShared` puts the block into a file's text.
function blockState(dest, opts, within) {
  let raw = null;
  let why = null;
  try {
    const st = lstatIfPresent(dest);
    // A plain read (#222): a link put in the file's place after the `lstat` is refused, not followed.
    if (st) raw = st.isFile() ? readPlainFile(dest, { within }) : undefined;
  } catch (e) { raw = undefined; why = e; }
  // Not a plain file yad can read (a folder, a symbolic link that could point anywhere, no permission), or one
  // under a linked folder, which is named (#235).
  if (raw === undefined) return { raw, state: 'unreadable', refused: `it ${notPlainSaid(why, 'is not a file yad can read')}` };
  const now = applyMarkedBlock(raw, opts);
  if (now.refused) return { raw, state: 'refused', refused: now.refused };
  // A file with no block is `missing` too: the BLOCK is missing. So `yad update` adds it only where it adds
  // other missing files (the Product, a wired repo), never to the team's own AGENTS.md in a repo yad never set up.
  return { raw, state: now.status === 'ok' ? 'ok' : now.status === 'new' ? 'missing' : 'outdated', refused: null, exists: raw !== null };
}

// `markers` is AGENTS_MARKERS unless named: the local setup script's view (LOCAL-SETUP.md, E185) has its own.
export function markedBlockAction(root, relDest, lines, { scope = 'product', markers = AGENTS_MARKERS, what = 'the yadflow rules block' } = {}) {
  const dest = path.join(root, relDest);
  const opts = { ...markers, lines };
  // `what` names the block in the row `yad update --open-pr` gives a file it leaves out ("its yadflow rules block").
  const base = { scope, item: relDest, root, paths: [], shared: relDest, kind: 'text', what: what.replace(/^the /, 'its '), mergeShared: (text) => applyMarkedBlock(text, opts) };
  const { state, refused } = blockState(dest, opts, root);
  // Never written, said once at plan time. Markers yad cannot trust are never guessed around: the team's
  // text is left as it is (as a broken config.yaml region is, cli/lifecycle.mjs).
  if (refused) {
    warn(`${scope}/${relDest}: ${refused} — ${what} was left out; ${state === 'refused' ? 'fix the markers (or delete both to have the block added again)' : 'make it a plain file'}, then re-run \`yad check --fix\``);
    return { ...base, status: 'modified', writesNothing: true, apply: () => {} };
  }
  return {
    ...base,
    status: state,
    // Re-read at apply() time: the file may have been written since the plan was built.
    apply: () => {
      const now = blockState(dest, opts, root);
      if (now.refused) { warn(`${scope}/${relDest}: ${now.refused} — left untouched`); return; }
      if (now.state === 'ok') return;
      const next = applyMarkedBlock(now.raw, opts);
      // Through a new file and a rename (#222): a link put at `dest` since the check is replaced, never written
      // through. The file keeps its mode.
      const st = lstatIfPresent(dest);
      writeFileAtomic(dest, next.text, { within: root, ...(st?.isFile() ? { mode: st.mode & 0o777 } : {}) });
    },
  };
}

// The always-read instruction files (E158): AGENTS.md with yad's rules block, which Codex, Cursor, Copilot and
// Gemini read, and, for a project that installs for Claude Code, CLAUDE.md importing it. `lines` is the
// Product's full block by default; a connected code repo gets the short pointer block (`repoActions`).
// Relabelled `new`, so `yad update` brings them to an install that predates them.
export function agentFileActions(root, ideTargets = ideTargetsFor(root), { scope = 'product', lines = agentsBlock(), relabel = true } = {}) {
  const actions = [markedBlockAction(root, 'AGENTS.md', lines, { scope })];
  // Only the target's name is read here: nothing is written under it.
  if (canonicalIdeTargets(ideTargets).includes('.claude')) actions.push(markedBlockAction(root, 'CLAUDE.md', claudeBlock(), { scope }));
  return relabel ? actions.map(asNew) : actions;
}

// The same files, for `yad doctor`: each one's state, with nothing printed. `state` is ok | outdated | missing (no
// block; `exists` says whether the file is there) | refused (markers yad cannot trust) | unreadable (not a plain
// file).
export function agentFilesState(root, ideTargets = ideTargetsFor(root), lines = agentsBlock()) {
  const files = [['AGENTS.md', lines]];
  if (canonicalIdeTargets(ideTargets).includes('.claude')) files.push(['CLAUDE.md', claudeBlock()]);
  return files.map(([file, l]) => {
    const { state, refused, exists = true } = blockState(path.join(root, file), { ...AGENTS_MARKERS, lines: l }, root);
    return { file, state, refused, exists };
  });
}

// Harness-hook wiring on the Product: the guard script plus, per IDE target that defines a hook protocol,
// the entry that invokes it. Verified-only exactly like `productActions` — with a local ledger it is
// locally owned, the hand-edit the authoring skills describe is CORRECT, and a guard would be wrong.
export function hookActions(root, ideTargets = ideTargetsFor(root)) {
  const productConfig = readJSON(productConfigPath(root));
  if (!isVerifiedLedger(productConfig)) return [];
  const ledger = readManagedLedger(root);
  const actions = HOOK_WIRING.map((w) =>
    wiredFileAction('product', w.dest, asset(w.src), path.join(root, w.dest), { root, exec: !!w.exec, ledger }),
  );
  for (const ide of safeIdeTargetsFor(root, ideTargets)) {
    const adapter = HOOK_ADAPTERS[ide];
    if (!adapter) continue;
    // A harness whose protocol the shared script cannot speak brings its own wrapper, and it is
    // installed ONLY for a project that selected that target — an unused adapter script in a
    // `.claude`-only tree is a file nobody can explain. It is pushed BEFORE the settings entry that
    // points at it, so the two land in the order `asNew` already guarantees they land together.
    for (const w of adapter.wiring) {
      actions.push(wiredFileAction('product', w.dest, asset(w.src), path.join(root, w.dest), { root, exec: !!w.exec, ledger }));
    }
    actions.push(hookSettingsAction(root, adapter));
  }
  // The two halves must land TOGETHER, so `missing` is relabelled `new` — the same relabel a new
  // first-party skill gets, and for the same reason: `yad update` (--scope=changed) excludes only
  // the literal 'missing'. Without it, an upgrade on a Product that already has a settings.json applies
  // the entry (`outdated`) while skipping the script (`missing`), leaving every file edit firing a
  // PreToolUse command that does not exist — a hook error per edit, and no guarding at all.
  return actions.map(asNew);
}

// A target that has LEFT `ideTargets`, but whose wiring is still on disk and still running.
//
// Dropping `.cursor` used to leave `hooks/ledger-guard-cursor.sh` behind AND `.cursor/hooks.json`
// still invoking it on every write. That is not merely untidy: the entry keeps firing while nothing
// checks it for drift any more (every check here is keyed on the current targets), so the next
// release that changes the wrapper's protocol leaves that project running the old one, silently. The
// entry goes first and the script follows, and only a script no REMAINING target still needs is
// removed.
//
// Verified-only, like `hookActions`, and for the same reason: with a local ledger none of this was
// installed in the first place.
export function orphanHookActions(root, ideTargets = ideTargetsFor(root)) {
  const productConfig = readJSON(productConfigPath(root));
  if (!isVerifiedLedger(productConfig)) return [];
  const kept = new Set(safeIdeTargetsFor(root, ideTargets));
  const stillNeeded = new Set(
    [...kept].flatMap((ide) => (HOOK_ADAPTERS[ide]?.wiring || []).map((w) => w.dest)),
  );
  const actions = [];
  for (const adapter of Object.values(HOOK_ADAPTERS)) {
    if (kept.has(adapter.target)) continue;
    const settingsPath = path.join(root, adapter.settings);
    if (exists(settingsPath)) {
      // Read STRICTLY. A file that will not parse is the team's to fix, and rewriting it from a
      // default would throw their whole harness config away — the same refusal the merge makes.
      //
      // Only OUR entry comes out. A `version` the merge added stays, because nothing on disk records
      // whether we wrote it or the team did, and a key that might be theirs is not ours to delete —
      // so a hooks.json we emptied is left as `{"version": 1}` rather than removed.
      let parsed;
      try { parsed = readPlainJSON(settingsPath, { within: root }); } catch { /* refused below */ }
      if (isPlainObject(parsed) && unmergeHookSettings(parsed, adapter).changed) {
        actions.push({
          scope: adapter.target,
          item: `${path.basename(adapter.settings)} (removed)`,
          status: 'removed',
          root,
          // Co-owned, exactly like the merge side: never staged into a `yad update --push` commit.
          paths: [],
          apply: () => {
            let current;
            try { current = readPlainJSON(settingsPath, { within: root }); } catch { return; }
            if (!isPlainObject(current)) return;
            const { settings, changed } = unmergeHookSettings(current, adapter);
            if (changed) writeJSON(settingsPath, settings, { within: root });
          },
        });
      }
    }
    for (const w of adapter.wiring) {
      if (stillNeeded.has(w.dest)) continue;
      const dest = path.join(root, w.dest);
      if (!exists(dest)) continue;
      actions.push(removalRow({
        scope: 'product',
        item: `${w.dest} (removed)`,
        status: 'removed',
        root,
        paths: [w.dest],
        apply: () => removeFile(dest, { within: root }),
      }, dest, root));
    }
  }
  return actions;
}

// ---- the git pre-commit hook (E48) ----------------------------------------------------------------
//
// The person's half of the ledger guard. `hooks/ledger-guard.mjs` refuses an AGENT's edit; this refuses a
// PERSON's `git commit` of the same files, by running that same script with `--staged`. Verified-only,
// like `hookActions`: with a local ledger the person owns the ledger and there is nothing to refuse.
//
// PER CLONE, NOT COMMITTED. Git never commits `.git/hooks`, so every clone needs its own copy, and
// `yad check --fix` (or setup, or update) installs it. That is why nothing here touches the provenance
// record: that file is committed, and recording this hook in it would tell every teammate's `yad check`
// the hook is there when their clone has none. Ours is recognised by its marker line instead, and
// `paths` is empty so `yad update --push` never stages it.
//
// NEVER SOMEONE ELSE'S HOOK. A `pre-commit` without our marker is the team's (or husky's, or
// pre-commit's), and `core.hooksPath` means a tool manages hooks from a folder that is usually committed.
// Either way nothing is written: `gitHookState` says so, with the one line to add by hand, and doctor
// and `yad check` print it.
export const GIT_HOOK_MARKER = '# yadflow ledger-guard (E48)';
// The last two comment lines of the script, today's first. The earlier ones are kept so a copy yad wrote
// before is still known as yad's own (`orphanGitHookActions` removes only yad's bytes).
const PRE_COMMIT_NOTES = [
  ['# node, or no guard script, it allows. A person can skip it once with YAD_HOOK_DISABLE=1 (never an AI',
    '# agent). Git runs it from the top of the repo. yad rewrites this file; to stop it, delete the file.'],
  // Up to E158.
  ['# node, or no guard script, it allows. Skip it once with YAD_HOOK_DISABLE=1. Git runs it from the top',
    '# of the repo. yad rewrites this file; to stop it, delete the file.'],
];
export const gitPreCommitScript = (prefix = '') => preCommitScript(prefix, PRE_COMMIT_NOTES[0]);
// Every text yad has written for this hook, today's first.
export const gitPreCommitScripts = (prefix = '') => PRE_COMMIT_NOTES.map((notes) => preCommitScript(prefix, notes));
function preCommitScript(prefix, notes) {
  return [
    '#!/bin/sh',
    `${GIT_HOOK_MARKER} — installed in this clone by \`yad check --fix\`.`,
    '# Refuses a commit that changes a file only CI may change on a verified Product (the gate ledger and',
    '# the Product index), the same files the `ledger-guard` check in CI refuses. It fails open: with no',
    ...notes,
    `guard=${shQuote(`${prefix}hooks/ledger-guard.mjs`)}`,
    'command -v node >/dev/null 2>&1 || exit 0',
    '[ -f "$guard" ] || exit 0',
    'node "$guard" --staged || [ $? -ne 2 ] || exit 1',
    'exit 0',
    '',
  ].join('\n');
}
// The line a person adds to a hook yad will not touch, run from the top of the repo.
// It fails open as the script does: only the guard's refusal (2) stops the commit, and its own status is
// 0 otherwise, so it is safe as the last line of a hook. Every command that can fail sits on the left of
// `||`, so it is safe under `sh -e` too (husky runs hooks that way): no guard file, no node, or a crash
// never stops the commit.
export const gitHookLine = (prefix = '') => {
  const guard = shQuote(`${prefix}hooks/ledger-guard.mjs`);
  return `[ ! -f ${guard} ] || node ${guard} --staged || [ $? -ne 2 ] || exit 1`;
};

// A git hook yad writes into this clone, described once: the pre-commit ledger guard (E48) and the pull notices
// (E185) take every rule below the same way. `spec`:
//   name      the hook's file name in git's hooks folder ('pre-commit')
//   marker    the line that makes a copy yad's own
//   scripts   (prefix) → every text yad has written for it, today's first
//   line      (prefix) → the one line a person adds to a hook yad will not touch
//   applies   (root) → whether this Product wants the hook at all
//   item      the action's name in `yad check`
//   advice    (st) → the sentence for a hook yad may not write
// Where the hook is, and whose it is. `{ applies: false }` when there is nothing to install (the spec says no,
// or no git). Otherwise `{ applies: true, file, expected, prefix, state }` with `state` one of: 'missing' | 'ok'
// | 'outdated' (ours, different bytes) | 'foreign' (a hook that is not ours) | 'hooks-path' (core.hooksPath is
// set). The last two carry `line`, the one to add by hand. A hook that is a link (some tools install theirs so),
// a folder, a device or a file too big, or one in a linked hooks folder, is not read (#222): it is 'linked', with
// `kind` ('link', 'dir', 'other', 'big', or 'unreadable' for one yad may not open) and `folder` (the linked folder, or null), and `line`. yad writes no
// hook through it and never replaces it; the advice asks the person to make sure the file git runs has the line.
function hookStateFor(spec, root) {
  if (!spec.applies(root)) return { applies: false };
  const where = run('git', ['-C', root, 'rev-parse', '--git-path', `hooks/${spec.name}`, '--show-prefix']);
  if (!where.ok) return { applies: false };
  const [hookRel, prefix = ''] = where.stdout.split('\n');
  const file = path.resolve(root, hookRel);
  const [expected] = spec.scripts(prefix);
  const line = spec.line(prefix);
  const hooksPath = run('git', ['-C', root, 'config', '--get', 'core.hooksPath']);
  // A core.hooksPath that names the default folder anyway (some tools set it so) is not a tool's folder.
  // `--path-format` needs git 2.31; an older git fails the call, and the setting is then treated as a tool's.
  const common = run('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
  // The folder is compared through its PARENT, which always exists: `.git/hooks` itself may not (a clone
  // made with an empty template), and a path that does not exist cannot be resolved to compare.
  // When the folder does exist, it is compared whole: a setting typed `.git/Hooks` on a disk that ignores
  // case is the same folder, and the OS gives both sides one spelling.
  const hooksDir = path.dirname(file);
  const isDefault = common.ok && (samePath(hooksDir, path.join(common.stdout, 'hooks'))
    || (path.basename(hooksDir) === 'hooks' && samePath(path.dirname(hooksDir), common.stdout)));
  if (hooksPath.ok && hooksPath.stdout && !isDefault) {
    // husky points core.hooksPath at `.husky/_`, a folder it generates; the hook a person edits is the one
    // beside it, `.husky/<name>`. Name that one, or the advice sends them to a file husky rewrites.
    const dir = hooksPath.stdout.replace(/[\\/]+$/, '');
    const edit = /(^|[\\/])_$/.test(dir) ? `${dir.replace(/[\\/]?_$/, '') || '.'}/${spec.name}` : `${dir}/${spec.name}`;
    // The hook the person edits there may already hold yad's line (reviews 3, 4). Read where git itself resolved
    // it (`file`: `~`, relative and absolute settings alike), husky's beside its `_` folder. husky's runner calls
    // its hook with sh, so its execute bit is husky's business; in any other folder git runs it, and skips one it
    // cannot run (everywhere but Windows).
    if (spec.wired) {
      const husky = /(^|[\\/])_$/.test(dir);
      const read = husky ? path.join(path.dirname(path.dirname(file)), spec.name) : file;
      const edited = readPlainText(read);
      let canRun = true;
      if (!husky && process.platform !== 'win32') { try { canRun = (fs.statSync(read).mode & 0o111) !== 0; } catch { canRun = false; } }
      if (edited !== null && canRun && spec.wired(edited, prefix)) return { applies: true, file, expected, prefix, line, hooksPath: hooksPath.stdout, editFile: edit, state: 'hand-wired' };
    }
    return { applies: true, file, expected, prefix, line, hooksPath: hooksPath.stdout, editFile: edit, state: 'hooks-path' };
  }
  let text;
  try { text = readPlainFile(file); } catch (e) {
    // One it may not open (no permission) too: the hook is replaced through a rename now, so a hook yad cannot
    // read would be replaced unseen.
    const kind = e?.code === FILE_TOO_BIG ? 'big' : e?.code === NOT_PLAIN_FILE ? e.kind : 'unreadable';
    return { applies: true, file, expected, prefix, line, state: 'linked', kind, folder: e?.folder ?? null };
  }
  if (text === null) return { applies: true, file, expected, prefix, state: 'missing' };
  // A hook of the team's own that already runs ours by the line yad gave (`spec.wired`), and that git can run (its
  // execute bit, everywhere but Windows): nothing to say (reviews 2, 3).
  if (!text.includes(spec.marker)) {
    let canRun = true;
    if (process.platform !== 'win32') { try { canRun = (fs.statSync(file).mode & 0o111) !== 0; } catch { canRun = false; } }
    return { applies: true, file, expected, prefix, line, state: canRun && spec.wired?.(text, prefix) ? 'hand-wired' : 'foreign' };
  }
  // Git silently skips a hook that is not executable (everywhere but Windows), so right bytes without the
  // bit are not an installed hook.
  let runnable = true;
  if (process.platform !== 'win32') { try { runnable = (fs.statSync(file).mode & 0o111) !== 0; } catch { runnable = false; } }
  if (text === expected && runnable) return { applies: true, file, expected, prefix, state: 'ok' };
  // `earlier`: a text an earlier yad wrote, so nothing in it is anyone's edit.
  const why = text === expected ? 'not-executable' : spec.scripts(prefix).includes(text) ? 'earlier' : 'changed';
  return { applies: true, file, expected, prefix, state: 'outdated', why };
}

// Why yad did not read a 'linked' hook, and what the person makes sure of (#222), for doctor and the advice.
// `where` names the hook. Both are for a terminal: the folder's name comes from the Product.
export function linkedHookSaid(st, where = st.file) {
  const folder = st.folder ? forTerminal(st.folder) : null;
  if (folder) return { why: `${where} sits in the linked folder ${folder}, so yad did not read it`, fix: `make sure the hook git runs there runs this line: ${st.line}` };
  if (st.kind === 'link') return { why: `${where} is a link, so yad did not read it`, fix: `make sure the file it points to runs this line: ${st.line}` };
  if (st.kind === 'unreadable') return { why: `${where} cannot be read (no permission), so yad left it alone`, fix: `make sure it runs this line: ${st.line}` };
  return { why: `${where} is not a plain file (${st.kind === 'big' ? 'it is larger than yad reads' : st.kind === 'dir' ? 'it is a folder' : 'it is a device or a pipe'}), so yad did not read it`, fix: `replace it with a hook that runs this line: ${st.line}` };
}

// The install action. 'foreign', 'linked' and 'hooks-path' build no action — there is nothing yad may write —
// and are reported by the spec's advice instead.
function hookActionsFor(spec, root) {
  const st = hookStateFor(spec, root);
  if (!st.applies || st.state === 'foreign' || st.state === 'linked' || st.state === 'hooks-path' || st.state === 'hand-wired') return [];
  const status = st.state === 'missing' ? 'new' : st.state;
  // An outdated copy may carry a person's edit below our marker, so it is saved beside itself first —
  // the same rule `wiredFileAction` keeps for content it cannot prove it wrote. Not when only the execute
  // bit is missing, nor when it is a text an earlier yad wrote: nothing of anyone's is being replaced then.
  const backup = st.state === 'outdated' && st.why === 'changed' ? backupPathFor(st.file) : null;
  return [{
    scope: 'product',
    item: spec.item,
    status,
    root,
    paths: [],
    backup,
    // The hook is looked at again first (#222): one that changed since the plan (a link put in its place, a
    // person's edit) is left alone. The new hook goes through a new file and a rename, with its mode set on that
    // new file, so a link at the hook's name is replaced, never written or chmod-ed through.
    apply: () => {
      const now = hookStateFor(spec, root);
      if (now.state !== st.state || now.file !== st.file || now.why !== st.why) {
        warn(`${spec.item} changed since yad looked at it (${now.state ?? 'gone'}), so yad left it alone — run \`yad check --fix\` again`);
        return;
      }
      if (backup) backupPlain(st.file, backup);
      writeFileAtomic(st.file, st.expected, { mode: 0o755 });
    },
  }];
}

// A hook the Product no longer wants (the spec says no): removed only when its bytes are exactly what yad
// writes — an edited copy is left for its owner. Only on a Product: elsewhere nothing of yad's was written.
function orphanHookActionsFor(spec, root) {
  if (!exists(productConfigPath(root)) || spec.applies(root)) return [];
  const where = run('git', ['-C', root, 'rev-parse', '--git-path', `hooks/${spec.name}`, '--show-prefix']);
  if (!where.ok) return [];
  const [hookRel, prefix = ''] = where.stdout.split('\n');
  const file = path.resolve(root, hookRel);
  // A link is never ours to remove (#222).
  const text = readPlainText(file);
  if (text === null || !spec.scripts(prefix).includes(text)) return [];
  return [removalRow({ scope: 'product', item: `${spec.item} (removed)`, status: 'removed', root, paths: [], apply: () => removeFile(file, { within: root }) }, file, root)];
}

const PRE_COMMIT_HOOK = Object.freeze({
  name: 'pre-commit',
  marker: GIT_HOOK_MARKER,
  scripts: (prefix) => gitPreCommitScripts(prefix),
  line: (prefix) => gitHookLine(prefix),
  applies: (root) => isVerifiedLedger(readJSON(productConfigPath(root))),
  item: 'pre-commit git hook (this clone)',
  // A tool that owns the hook (the pre-commit framework, husky v4) may rewrite it on reinstall, which drops
  // an added line, so the advice says to check after one.
  advice: (st) => (st?.state === 'hooks-path' ? `git's core.hooksPath is set (${st.hooksPath}), so yad did not install its pre-commit ledger guard; add this line to ${st.editFile}: ${st.line}`
    : st?.state === 'foreign' ? `${st.file} is not yad's, so yad left it alone; add this line to it to refuse a hand commit to the CI-owned ledger (and again if a tool rewrites the hook): ${st.line}`
      : st?.state === 'linked' ? `${linkedHookSaid(st).why}; to refuse a hand commit to the CI-owned ledger, ${linkedHookSaid(st).fix}` : null),
});

// The pre-commit hook (E48), as it always was.
export const gitHookState = (root) => hookStateFor(PRE_COMMIT_HOOK, root);
export const gitHookActions = (root) => hookActionsFor(PRE_COMMIT_HOOK, root);
// A local ledger: the hook yad installed while the Product was verified has nothing to guard.
export const orphanGitHookActions = (root) => orphanHookActionsFor(PRE_COMMIT_HOOK, root);
// The sentence for a clone where yad may not write the hook, or null.
export const gitHookAdvice = (st) => PRE_COMMIT_HOOK.advice(st);

// ---- the local setup notice after a pull (E185 part 4) -----------------------------------------------
//
// git's post-merge hook (after `git pull`, `git merge`) and post-rewrite hook (after `git pull --rebase`; an
// `--amend` is left alone) say in one line which local setup steps the pull brought for this machine. They only
// print and never fail the pull. Per clone like the pre-commit hook: each machine's `yad check --fix` (or setup,
// update, join) installs them; every ledger mode; `"localSetupNotice": false` turns them off, and yad's exact
// copies are then removed.
//
// The script they run is yad's own, copied from its package into this clone's git folder
// (`<git-common-dir>/yad/local-setup-notice.mjs`), never a file of the Product's: a pull never changes git's
// folder, so a pull can never make a teammate's machine run code the pull brought (review 1).
export const NOTICE_HOOK_MARKER = '# yadflow local-setup notice (E185)';
const NOTICE_ASSET = 'skills/yad-checks/templates/hooks/local-setup-notice.mjs';
const noticeWanted = (root) => {
  if (!exists(productConfigPath(root))) return false;
  const cfg = readJSON(productConfigPath(root), null);
  return !(cfg && cfg.localSetupNotice === false);
};
// Where this clone keeps its copy, or null outside git.
function noticeCopyPath(root) {
  const r = run('git', ['-C', root, 'rev-parse', '--git-common-dir']);
  return r.ok && r.stdout ? path.join(path.resolve(root, r.stdout), 'yad', 'local-setup-notice.mjs') : null;
}
// The hook finds the copy through git at run time, and tells it where the Product is within the repo.
// When git cannot say where its folder is, nothing runs: never a fixed path (review 2).
const NOTICE_FIND = 'd="$(git rev-parse --git-common-dir 2>/dev/null)" && [ -n "$d" ] || exit 0; notice="$d/yad/local-setup-notice.mjs"';
// `|| d=`: a failing git never stops a team's hook that runs under `set -e` (review 3).
const NOTICE_FIND_LINE = 'd="$(git rev-parse --git-common-dir 2>/dev/null)" || d=; notice="$d/yad/local-setup-notice.mjs"';
const noticeHookScript = (name, prefix = '') => [
  '#!/bin/sh',
  `${NOTICE_HOOK_MARKER} — installed in this clone by \`yad check --fix\`.`,
  '# After a pull, says in one line which local setup steps it brought for this machine. It only prints and',
  '# never fails the pull. Skip it once with YAD_HOOK_DISABLE=1. yad rewrites this file; to stop it for the',
  '# whole team, set "localSetupNotice": false in .sdlc/product.json.',
  ...(name === 'post-rewrite' ? ['[ "$1" = rebase ] || exit 0'] : []),
  NOTICE_FIND,
  'command -v node >/dev/null 2>&1 || exit 0',
  '[ -f "$notice" ] || exit 0',
  `node "$notice" ${shQuote(prefix || '.')} || true`,
  'exit 0',
  '',
].join('\n');
// The one line a person adds to a hook yad will not touch. post-rewrite's keeps the rebase-only rule.
const noticeLine = (name, prefix = '') => {
  const body = `{ ${NOTICE_FIND_LINE}; [ -z "$d" ] || [ ! -f "$notice" ] || node "$notice" ${shQuote(prefix || '.')} || true; }`;
  return name === 'post-rewrite' ? `[ "$1" != rebase ] || ${body}` : body;
};
const NOTICE_HOOKS = Object.freeze(['post-merge', 'post-rewrite'].map((name) => Object.freeze({
  name,
  marker: NOTICE_HOOK_MARKER,
  scripts: (prefix) => [noticeHookScript(name, prefix)],
  line: (prefix) => noticeLine(name, prefix),
  applies: noticeWanted,
  // Wired by hand: a line that is not a comment and runs our copy for this Product's folder — and, for
  // post-rewrite, only on a rebase (review 3: a mention of the path alone is not enough).
  // A file with any carriage return is read as not wired: a CR after `}` breaks yad's line under sh, and one after
  // the `#!` line stops git running the file (reviews 4, 5). husky's sh would tolerate a CR on the `#!` or a comment
  // line alone — there yad only repeats its advice, the safe side (review 6).
  wired: (text, prefix) => !text.includes('\r') && text.split('\n').some((l) => !/^\s*#/.test(l) && l.includes('/yad/local-setup-notice.mjs')
    && l.includes(`node "$notice" ${shQuote(prefix || '.')}`) && (name !== 'post-rewrite' || l.includes('[ "$1" != rebase ]'))),
  item: `${name} git hook (this clone)`,
  advice: () => null,
})));

// The copy's state: { file, state: 'ok' | 'missing' | 'outdated' } | null outside git. A copy that is a link,
// a folder or a device is not read (#222): it is 'outdated', and the write replaces it with a rename, never
// through it. So is a copy larger than yad reads, and one yad may not open (no permission): yad's own file,
// written again whole. In a linked folder of the Product there is nothing yad may write: null, as outside git.
export function noticeCopyState(root) {
  const file = noticeCopyPath(root);
  if (!file) return null;
  let text;
  try { text = readPlainFile(file); } catch (e) {
    if (e?.folder) return null;
    text = undefined;
  }
  // yad's own script, shipped in its package: not a Product file.
  const want = fs.readFileSync(asset(NOTICE_ASSET), 'utf8');
  return { file, want, state: text === null ? 'missing' : text === want ? 'ok' : 'outdated' };
}

// This clone's copy of the script, then both hooks. None of it is committed (`paths` is empty).
export function localSetupNoticeActions(root) {
  if (!noticeWanted(root)) return [];
  const copy = noticeCopyState(root);
  const out = [];
  if (copy && copy.state !== 'ok') {
    out.push({ scope: 'product', item: 'local setup notice script (this clone, in git\'s folder)', status: copy.state === 'missing' ? 'new' : 'outdated', root, paths: [],
      apply: () => writeFileAtomic(copy.file, copy.want) });
  }
  return [...out, ...NOTICE_HOOKS.flatMap((spec) => hookActionsFor(spec, root))];
}
// Turned off: yad's exact hook copies come out, and the script's copy with them.
export function orphanLocalSetupNoticeActions(root) {
  const out = NOTICE_HOOKS.flatMap((spec) => orphanHookActionsFor(spec, root));
  if (exists(productConfigPath(root)) && !noticeWanted(root)) {
    const copy = noticeCopyState(root);
    // yad's own file in git's folder, which nobody edits: removed whatever its version (review 2).
    if (copy && copy.state !== 'missing') out.push({ scope: 'product', item: 'local setup notice script (this clone) (removed)', status: 'removed', root, paths: [], apply: () => fs.rmSync(copy.file, { force: true }) });
  }
  return out;
}
// Each hook's state, for doctor: [{ name, ...hook state }].
export const localSetupNoticeStates = (root) => NOTICE_HOOKS.map((spec) => ({ name: spec.name, ...hookStateFor(spec, root) }));
// ONE sentence for the hooks yad may not write here (a team's own, or core.hooksPath), or null. A convenience,
// not a guard: said by check --fix, update, setup and doctor, never on a plain `yad check` (review 1).
export function localSetupNoticeAdvice(root) {
  const blocked = localSetupNoticeStates(root).filter((st) => st.applies && (st.state === 'foreign' || st.state === 'hooks-path' || st.state === 'linked'));
  if (!blocked.length) return null;
  // A linked hook (#222) is not read, so the person makes sure the file git runs has the line.
  const linked = blocked.filter((st) => st.state === 'linked');
  const plain = blocked.filter((st) => st.state !== 'linked');
  const said = [];
  if (plain.length) {
    const where = plain.map((st) => (st.state === 'hooks-path' ? st.editFile : st.file));
    const lines = plain.map((st) => `${st.name}: ${st.line}`).join('  ·  ');
    said.push(`yad left ${plain.map((st) => st.name).join(' and ')} alone (${plain[0].state === 'hooks-path' ? `core.hooksPath is ${plain[0].hooksPath}` : 'not yad\'s'}); for the local setup notice after a pull, add to ${where.join(' and ')} — ${lines}`);
  }
  for (const st of linked) said.push(`${linkedHookSaid(st).why}; for the local setup notice after a pull, ${linkedHookSaid(st).fix}`);
  return said.join('; ');
}

// ---- background capture wiring (E43) -----------------------------------------------------------
//
// The post-edit capture hook: `hooks/yad-capture.mjs`, plus one entry per IDE target that has a post-edit
// protocol. Unlike `hookActions` it is wired in BOTH ledger modes — never losing a draft matters whoever
// owns the ledger — on any Product (a `.sdlc/hub.json` or `product.json`) whose config does not say
// `"capture": false`. Only the CONFIG turns the wiring off: `YAD_CAPTURE=0` is one shell's choice, and
// letting it unwire a committed file would make `yad check` flip-flop between two people's shells.
function captureWanted(root) {
  const cfgPath = productConfigPath(root);
  if (!exists(cfgPath)) return false;
  const cfg = readJSON(cfgPath, null);
  return !(cfg && cfg.capture === false);
}

export function captureHookActions(root, ideTargets = ideTargetsFor(root)) {
  if (!captureWanted(root)) return [];
  const ledger = readManagedLedger(root);
  const actions = CAPTURE_WIRING.map((w) =>
    wiredFileAction('product', w.dest, asset(w.src), path.join(root, w.dest), { root, exec: !!w.exec, ledger }),
  );
  for (const ide of safeIdeTargetsFor(root, ideTargets)) {
    const adapter = CAPTURE_ADAPTERS[ide];
    if (!adapter) continue;
    actions.push(hookSettingsAction(root, adapter));
  }
  // The script and its entries land together, for the reason `hookActions` gives.
  return actions.map(asNew);
}

// Capture wiring that should no longer run: an entry for a target that left `ideTargets`, or every entry
// and the script once the config says `"capture": false`. Only OUR entry comes out, as `orphanHookActions`
// does it; the script goes only when capture is off (a remaining target still invokes it otherwise).
export function orphanCaptureHookActions(root, ideTargets = ideTargetsFor(root)) {
  if (!exists(productConfigPath(root))) return [];
  const on = captureWanted(root);
  const kept = on ? new Set(safeIdeTargetsFor(root, ideTargets)) : new Set();
  const actions = [];
  for (const adapter of Object.values(CAPTURE_ADAPTERS)) {
    if (kept.has(adapter.target)) continue;
    const settingsPath = path.join(root, adapter.settings);
    if (!exists(settingsPath)) continue;
    let parsed;
    try { parsed = readPlainJSON(settingsPath, { within: root }); } catch { continue; }
    if (!isPlainObject(parsed) || !unmergeHookSettings(parsed, adapter).changed) continue;
    actions.push({
      scope: adapter.target,
      item: `${path.basename(adapter.settings)} (capture entry removed)`,
      status: 'removed',
      root,
      paths: [],
      apply: () => {
        let current;
        try { current = readPlainJSON(settingsPath, { within: root }); } catch { return; }
        if (!isPlainObject(current)) return;
        const { settings, changed } = unmergeHookSettings(current, adapter);
        if (changed) writeJSON(settingsPath, settings, { within: root });
      },
    });
  }
  if (!on) {
    for (const w of CAPTURE_WIRING) {
      const dest = path.join(root, w.dest);
      if (!exists(dest)) continue;
      actions.push(removalRow({ scope: 'product', item: `${w.dest} (removed)`, status: 'removed', root, paths: [w.dest], apply: () => removeFile(dest, { within: root }) }, dest, root));
    }
  }
  return actions;
}

// ---- the live activity record (E178) -------------------------------------------------------------
//
// OFF by default: wired only while the Product config says `"activity": true` (`yad brain view --live` draws
// it). The opposite polarity of capture's switch, read the same way: only the committed CONFIG decides, so two
// people's `yad check` never disagree.
export function activityWanted(root) {
  const cfgPath = productConfigPath(root);
  if (!exists(cfgPath)) return false;
  const cfg = readJSON(cfgPath, null);
  return !!(cfg && cfg.activity === true);
}

// Is any folder on the way to `rel` under `root` a link (or not a folder)? Then nothing is written or removed
// there: it would land wherever the link points (E178 review 1).
function linkOnTheWay(root, rel) {
  let cur = root;
  const parts = rel.split('/');
  for (const part of parts.slice(0, -1)) {
    cur = path.join(cur, part);
    const st = lstatIfPresent(cur);
    if (st && (st.isSymbolicLink() || !st.isDirectory())) return true;
  }
  const last = lstatIfPresent(path.join(root, rel));
  return !!last && last.isSymbolicLink();
}
const keptSaid = new Set();
function sayKept(where, rel) {
  if (keptSaid.has(`${where}\0${rel}`)) return;
  keptSaid.add(`${where}\0${rel}`);
  info(`${where}: ${rel} is not yad's copy (edited, or from before yad recorded it), so it is left in place; nothing runs it now — delete it if it is not yours`);
}
const linkSaid = new Set();
function sayLinked(where, rel) {
  if (linkSaid.has(`${where}\0${rel}`)) return;
  linkSaid.add(`${where}\0${rel}`);
  warn(`${where}: a folder on the way to ${rel} is a link (or not a folder) — the live activity record is not wired there; make it a plain folder, then re-run \`yad check --fix\``);
}

// The script and one entry per adapter whose target this Product uses. Landed together, as capture's are.
export function activityHookActions(root, ideTargets = ideTargetsFor(root)) {
  if (!activityWanted(root)) return [];
  if (linkOnTheWay(root, ACTIVITY_WIRING[0].dest)) { sayLinked('the Product', ACTIVITY_WIRING[0].dest); return []; }
  const ledger = readManagedLedger(root);
  const actions = ACTIVITY_WIRING.map((w) =>
    wiredFileAction('product', w.dest, asset(w.src), path.join(root, w.dest), { root, exec: !!w.exec, ledger }),
  );
  const targets = new Set(safeIdeTargetsFor(root, ideTargets));
  for (const adapter of ACTIVITY_ADAPTERS) if (targets.has(adapter.target)) actions.push({ ...hookSettingsAction(root, adapter), item: `${path.basename(adapter.settings)} (activity: ${adapter.event})` });
  return actions.map(asNew);
}

// Our entries for a target that left, or every entry and the script once `activity` is off.
export function orphanActivityHookActions(root, ideTargets = ideTargetsFor(root)) {
  if (!exists(productConfigPath(root))) return [];
  const on = activityWanted(root);
  const kept = on ? new Set(safeIdeTargetsFor(root, ideTargets)) : new Set();
  return activityOrphans(root, kept, ACTIVITY_ADAPTERS, ACTIVITY_WIRING[0].dest, { removeScript: !on, scope: null });
}

// The entries to unmerge (every adapter whose target is not kept), and the script when asked.
function activityOrphans(root, kept, adapters, dest, { removeScript, scope }) {
  const actions = [];
  for (const adapter of adapters) {
    if (kept.has(adapter.target)) continue;
    const settingsPath = path.join(root, adapter.settings);
    if (!exists(settingsPath)) continue;
    let parsed;
    try { parsed = readPlainJSON(settingsPath, { within: root }); } catch { continue; }
    if (!isPlainObject(parsed) || !unmergeHookSettings(parsed, adapter).changed) continue;
    actions.push({
      scope: scope || adapter.target,
      item: `${path.basename(adapter.settings)} (activity entry removed: ${adapter.event})`,
      status: 'removed',
      root,
      paths: [],
      apply: () => {
        let current;
        try { current = readPlainJSON(settingsPath, { within: root }); } catch { return; }
        if (!isPlainObject(current)) return;
        const { settings, changed } = unmergeHookSettings(current, adapter);
        if (changed) writeJSON(settingsPath, settings, { within: root });
      },
    });
  }
  // ONLY A COPY YAD PROVABLY WROTE, reached with no link on the way (E178 review 1, the E113 rule): its sha is
  // the one `.sdlc/managed.json` recorded, or it is byte for byte the script this release ships. A team's own
  // edited copy is theirs — their hook may run it — and a `checks/` or `hooks/` that is a link would take the
  // removal to wherever it points.
  if (removeScript && !linkOnTheWay(root, dest)) {
    const file = path.join(root, dest);
    const st = lstatIfPresent(file);
    const sha = st && st.isFile() ? contentSha(file) : null;
    const ours = sha && (readManagedLedger(root)[dest] === sha || sha === contentSha(asset(ACTIVITY_WIRING[0].src)));
    if (ours) actions.push(removalRow({ scope: scope || 'product', item: `${dest} (removed)`, status: 'removed', root, paths: scope ? [] : [dest], apply: () => removeFile(file, { within: root }) }, file, root));
    else if (sha) sayKept(scope || 'the Product', dest);
  }
  return actions;
}

// In a connected code repo cloned here: the script in `checks/` and the entries in the repo's own settings
// files, for the Product's targets, as the agent guard's are (`repoAgentGuardActions`).
export function repoActivityActions(productRoot, repoRoot, ideTargets, { scope, ledger = readManagedLedger(repoRoot) }) {
  if (!activityWanted(productRoot)) return [];
  if (linkOnTheWay(repoRoot, REPO_ACTIVITY_DEST)) { sayLinked(scope, REPO_ACTIVITY_DEST); return []; }
  const targets = new Set(repoTargets(repoRoot, ideTargets, scope));
  const settings = activityAdapters(REPO_ACTIVITY_DEST).filter((a) => targets.has(a.target))
    .map((a) => ({ ...hookSettingsAction(repoRoot, a, undefined, scope), scope, item: `${a.settings} (activity: ${a.event})` }));
  if (!settings.length) return [];
  return [wiredFileAction(scope, REPO_ACTIVITY_DEST, asset(ACTIVITY_WIRING[0].src), path.join(repoRoot, REPO_ACTIVITY_DEST), { root: repoRoot, ledger }), ...settings];
}

// The same, taken out of a code repo: a target that left, or everything once `activity` is off. A tool folder
// that is a link or not a folder is never written through.
export function repoOrphanActivityActions(productRoot, repoRoot, ideTargets, { scope }) {
  if (!isDirectory(repoRoot)) return [];
  const on = activityWanted(productRoot);
  const kept = on ? new Set(repoTargets(repoRoot, ideTargets, null)) : new Set();
  const linked = (ide) => { const st = lstatIfPresent(path.join(repoRoot, ide)); return !!st && (st.isSymbolicLink() || !st.isDirectory()); };
  const adapters = activityAdapters(REPO_ACTIVITY_DEST).filter((a) => !linked(a.target));
  return activityOrphans(repoRoot, kept, adapters, REPO_ACTIVITY_DEST, { removeScript: !on, scope });
}

// The read-only yad commands, pre-approved for Claude Code (E158, issue #353): `readAllowList` added to
// `permissions.allow` in `.claude/settings.json`. Additive: the team's own entries are kept, and an entry of
// ours already there is not added twice. A shape it cannot read is refused, as the hook merge refuses one.
export function mergeAllowList(input) {
  if (isPlainObject(input)) {
    if (Object.hasOwn(input, 'permissions') && !isPlainObject(input.permissions)) return { settings: input, changed: false, unreadable: 'permissions is not an object' };
    if (isPlainObject(input.permissions) && Object.hasOwn(input.permissions, 'allow') && !Array.isArray(input.permissions.allow)) {
      return { settings: input, changed: false, unreadable: 'permissions.allow is not a list' };
    }
  }
  const settings = { ...(isPlainObject(input) ? input : {}) };
  const permissions = { ...(isPlainObject(settings.permissions) ? settings.permissions : {}) };
  const allow = Array.isArray(permissions.allow) ? [...permissions.allow] : [];
  const missing = readAllowList().filter((e) => !allow.includes(e));
  if (!missing.length) return { settings, changed: false };
  permissions.allow = [...allow, ...missing];
  settings.permissions = permissions;
  return { settings, changed: true };
}

// The settings action that writes it, for a configured Product that installs for Claude Code.
export const ALLOW_LIST_ADAPTER = Object.freeze({ target: '.claude', settings: '.claude/settings.json', label: 'read-only yad allow list' });
export function allowListActions(root, ideTargets = ideTargetsFor(root)) {
  if (!exists(productConfigPath(root)) || !safeIdeTargetsFor(root, ideTargets).includes('.claude')) return [];
  return [asNew(allowListAction(root))];
}
// `allowList` marks it for setup, which shows the list before it is first written.
const allowListAction = (at) => ({ ...hookSettingsAction(at, ALLOW_LIST_ADAPTER, mergeAllowList), item: `${path.basename(ALLOW_LIST_ADAPTER.settings)} (read-only yad commands)`, allowList: true });

// yad's allow-list entries that should no longer be there: all of them once `.claude` has left the IDE targets,
// and, while it is a target, those a later yadflow stopped pre-approving (`RETIRED_ALLOW_ENTRIES`). Only these
// exact strings come out; every other entry is the team's and stays. A file that does not parse is left alone.
//
// A team may type one of yad's strings by hand (`Bash(yad status:*)`), so with `.claude` gone the list comes out
// only when ALL the entries of a list yad wrote are there (today's, or one an older release wrote and no
// `check --fix` brought up to date, `SHIPPED_ALLOW_LISTS`): that is yad's list, not a hand-picked line.
export function orphanAllowListActions(root, ideTargets = ideTargetsFor(root)) {
  if (!exists(productConfigPath(root))) return [];
  return allowListOrphans(root, safeIdeTargetsFor(root, ideTargets).includes('.claude'));
}
// `kept`: `.claude` is still a target. `scope`: the line's scope in the report (a code repo's name, E158b).
function allowListOrphans(root, kept, scope = ALLOW_LIST_ADAPTER.target) {
  const file = path.join(root, ALLOW_LIST_ADAPTER.settings);
  if (!exists(file)) return [];
  let wholeList = false;
  if (!kept) {
    try {
      const allow = readPlainJSON(file)?.permissions?.allow;
      wholeList = Array.isArray(allow) && [readAllowList(), ...SHIPPED_ALLOW_LISTS].some((list) => list.every((e) => allow.includes(e)));
    } catch { return []; }
  }
  const gone = new Set(wholeList ? [...readAllowList(), ...SHIPPED_ALLOW_LISTS.flat(), ...RETIRED_ALLOW_ENTRIES] : RETIRED_ALLOW_ENTRIES);
  if (!gone.size) return [];
  const without = (obj) => {
    if (!isPlainObject(obj) || !isPlainObject(obj.permissions) || !Array.isArray(obj.permissions.allow)) return null;
    const allow = obj.permissions.allow.filter((e) => !gone.has(e));
    return allow.length === obj.permissions.allow.length ? null : { ...obj, permissions: { ...obj.permissions, allow } };
  };
  let parsed;
  try { parsed = readPlainJSON(file, { within: root }); } catch { return []; }
  if (!without(parsed)) return [];
  return [{
    scope,
    item: `${path.basename(file)} (read-only yad commands removed)`,
    status: 'removed',
    root,
    paths: [],
    apply: () => {
      let current;
      try { current = readPlainJSON(file, { within: root }); } catch { return; }
      const next = without(current);
      if (next) writeJSON(file, next, { within: root });
    },
  }];
}

// The agent guard (E158): the script, and per IDE target with a hook protocol the entry that runs it before
// every shell command the agent sends. On every configured Product, in both ledger modes (see the manifest).
// The script and its entries land together, for the reason `hookActions` gives.
export function agentGuardActions(root, ideTargets = ideTargetsFor(root)) {
  if (!exists(productConfigPath(root))) return [];
  const ledger = readManagedLedger(root);
  const actions = AGENT_GUARD_WIRING.map((w) =>
    wiredFileAction('product', w.dest, asset(w.src), path.join(root, w.dest), { root, exec: !!w.exec, ledger }),
  );
  for (const ide of safeIdeTargetsFor(root, ideTargets)) {
    const adapter = AGENT_GUARD_ADAPTERS[ide];
    if (adapter) actions.push(hookSettingsAction(root, adapter));
  }
  return actions.map(asNew);
}

// An agent-guard entry for a target that left `ideTargets`: only OUR entry comes out, as
// `orphanCaptureHookActions` does it. The script stays while the Product is configured (a remaining target
// may still run it; with none, it is one file nothing runs, and `yad check` names nothing wrong with it).
export function orphanAgentGuardActions(root, ideTargets = ideTargetsFor(root)) {
  if (!exists(productConfigPath(root))) return [];
  return agentGuardOrphans(root, new Set(safeIdeTargetsFor(root, ideTargets)), AGENT_GUARD_ADAPTERS);
}
function agentGuardOrphans(root, kept, adapters, scope = null) {
  const actions = [];
  for (const adapter of Object.values(adapters)) {
    if (kept.has(adapter.target)) continue;
    const settingsPath = path.join(root, adapter.settings);
    if (!exists(settingsPath)) continue;
    let parsed;
    try { parsed = readPlainJSON(settingsPath, { within: root }); } catch { continue; }
    if (!isPlainObject(parsed) || !unmergeHookSettings(parsed, adapter).changed) continue;
    actions.push({
      scope: scope || adapter.target,
      item: `${path.basename(adapter.settings)} (agent guard entry removed)`,
      status: 'removed',
      root,
      paths: [],
      apply: () => {
        let current;
        try { current = readPlainJSON(settingsPath, { within: root }); } catch { return; }
        if (!isPlainObject(current)) return;
        const { settings, changed } = unmergeHookSettings(current, adapter);
        if (changed) writeJSON(settingsPath, settings, { within: root });
      },
    });
  }
  return actions;
}

// E158b: the agent guard and the read-only allow list in a connected code repo, so a session opened there has
// them too. The script goes in `checks/` (REPO_AGENT_GUARD_DEST); the entries go in the repo's own settings
// files, which stay the team's: `paths` is empty, so `--push` never stages them, and `--open-pr` stages one only
// when the change is yad's alone (reconcile). The tools are the Product's IDE targets, as CLAUDE.md's are. A
// target folder in the repo that is a link or a file is named and skipped, never written through. Not
// relabelled here: `repoActions` makes them `new` for `yad update` only on a wired repo.
export function repoAgentGuardActions(repoRoot, ideTargets, { scope, ledger = readManagedLedger(repoRoot) }) {
  const targets = repoTargets(repoRoot, ideTargets, scope);
  const adapters = agentGuardAdapters(REPO_AGENT_GUARD_DEST);
  const settings = targets.filter((ide) => adapters[ide]).map((ide) => ({ ...hookSettingsAction(repoRoot, adapters[ide], undefined, scope), scope, item: `${adapters[ide].settings} (agent guard)` }));
  if (targets.includes('.claude')) settings.push({ ...hookSettingsAction(repoRoot, ALLOW_LIST_ADAPTER, mergeAllowList, scope), scope, item: `${ALLOW_LIST_ADAPTER.settings} (read-only yad commands)`, allowList: true });
  if (!settings.length) return [];
  const script = AGENT_GUARD_WIRING[0];
  return [wiredFileAction(scope, REPO_AGENT_GUARD_DEST, asset(script.src), path.join(repoRoot, REPO_AGENT_GUARD_DEST), { root: repoRoot, ledger }), ...settings];
}

// The same entries for a target that left, in a connected code repo: only yad's come out. The script stays.
// A tool folder that is a link or not a folder is never written through — a target or not: removing an entry
// would change the file the link points at (the Product's own, when it points there).
export function repoOrphanAgentGuardActions(repoRoot, ideTargets, { scope }) {
  if (!isDirectory(repoRoot)) return [];
  const kept = new Set(repoTargets(repoRoot, ideTargets, null));
  const linked = (ide) => { const st = lstatIfPresent(path.join(repoRoot, ide)); return !!st && (st.isSymbolicLink() || !st.isDirectory()); };
  const adapters = Object.fromEntries(Object.entries(agentGuardAdapters(REPO_AGENT_GUARD_DEST)).filter(([ide]) => !linked(ide)));
  return [
    ...agentGuardOrphans(repoRoot, kept, adapters, scope),
    ...(linked('.claude') ? [] : allowListOrphans(repoRoot, kept.has('.claude'), scope)),
  ];
}

// The Product's IDE targets that are safe to write through in a code repo. An unsafe one is named once (when
// `scope` is given) and left out.
const unsafeRepoSaid = new Set();
function repoTargets(repoRoot, ideTargets, scope) {
  const { targets, unsafe } = safeIdeTargetStateFor(repoRoot, ideTargets);
  for (const u of unsafe) {
    if (!scope || unsafeRepoSaid.has(`${repoRoot}\0${u.target}`)) continue;
    unsafeRepoSaid.add(`${repoRoot}\0${u.target}`);
    warn(`${scope}: ${u.message} — the agent guard and the read-only allow list are not written there`);
  }
  return targets;
}

// ---- the shell-script hooks, retired (E113) -----------------------------------------------------------
//
// Every hook was a bash script until E113; each is now a Node script, and the adapters list the old
// commands as `legacyCommands`, so the same `yad check --fix` that rewrites an entry also installs the new
// file. This removes the old one — status `removed`, so `yad update` applies it too.
//
// ONLY A COPY YAD PROVABLY WROTE. The provenance record (`.sdlc/managed.json`) must hold the script's sha,
// and the file on disk must still match it. An edited copy, or one from before the record existed, is left
// alone: the header of each script invited a team to wire it into another harness by hand, and deleting a
// file their own hook runs would switch that hook off without a word.
//
// And never while anything still RUNS it — in two places, both read at PLAN time so `yad check` shows only
// what `--fix` will really do (an action that plans a removal and then keeps the file would be pending on
// every run, for ever):
//   - the settings files AS COMMITTED (HEAD). The rewritten entry is the team's to commit (a settings file is
//     never staged by `--push`), so until it is, everyone who pulls runs the old command — deleting the
//     script under it would leave them all a hook that does not exist. The removal waits for a later run,
//     after the new entry is committed.
//   - the settings files ON DISK AS THIS RUN WILL LEAVE THEM: each adapter's own entry merged or unmerged
//     exactly as this run's actions do it (review 2 — excusing our old commands wherever they appeared
//     also excused copies no action touches, under another event or in `settings.local.json`, and those
//     were planned, kept, and pending for ever).
// Both harness settings files are read, plus Claude Code's personal `settings.local.json`, and a command
// is matched with either kind of slash (`hooks\yad-capture.sh` on Windows).
const HOOK_SETTINGS_FILES = [...new Set([...Object.values(HOOK_ADAPTERS), ...Object.values(CAPTURE_ADAPTERS)].map((a) => a.settings)), '.claude/settings.local.json'];
function commandsIn(value, out = []) {
  if (Array.isArray(value)) { for (const v of value) commandsIn(v, out); return out; }
  if (!isPlainObject(value)) return out;
  for (const [k, v] of Object.entries(value)) {
    if (k === 'command' && typeof v === 'string') out.push(v);
    else if (k === 'args' && Array.isArray(v)) out.push(...v.filter((a) => typeof a === 'string'));
    else commandsIn(v, out);
  }
  return out;
}
const namesScript = (text, scriptRel) => text.replace(/\\/g, '/').includes(scriptRel);
// Which settings files name the script, read from `raw(file)` (null = absent). A file that will not parse
// names it when its text does: nothing can be proved about it, so it keeps the script.
function namedIn(raw, scriptRel) {
  const where = [];
  for (const file of HOOK_SETTINGS_FILES) {
    const text = raw(file);
    if (text === null) continue;
    if (text === NOT_READ) { where.push(file); continue; }
    let parsed;
    try { parsed = JSON.parse(text); } catch { if (namesScript(text, scriptRel)) where.push(file); continue; }
    if (commandsIn(parsed).some((cmd) => namesScript(cmd, scriptRel))) where.push(file);
  }
  return where;
}
// A link or a folder in place of a settings file is never read (E125 b), nor a file too big to read (#215): it
// is NOT_READ, which `namedIn` counts as naming the script — nothing can be proved about it, so the script is
// kept, as for a file that does not parse.
const NOT_READ = Symbol('not a plain file');
const onDisk = (root) => (file) => {
  try { return readPlainFile(path.join(root, file)); } catch (e) { return e?.code === NOT_PLAIN_FILE || e?.code === FILE_TOO_BIG ? NOT_READ : null; }
};
// `HEAD:./<file>` is read relative to the Product (the `./`), so a Product in a subfolder of its repository
// reads its own files. Not a repository, no commit yet, or a file never committed: nothing is committed.
// The old scripts that belonged to the ledger guard, which only a verified Product has.
const GUARD_SCRIPTS = new Set(['hooks/ledger-guard.sh', 'hooks/ledger-guard-cursor.sh']);

// What to do with an entry that still runs an old script: repoint it at the Node script yad now writes —
// except a guard script on a Product whose ledger is not verified (or cannot be read), where no guard is
// installed to point at, so the entry is removed. One sentence for the plan's note AND apply's warning, so
// the two cannot give different advice (review 5).
//
// It never promises what `yad check --fix` will do: both callers are reached only for entries that run has
// NOT taken out (another event, `settings.local.json`, a file changed since the plan), so the reader acts.
export function entryAdvice(root, scriptRel) {
  const productConfig = readJSON(productConfigPath(root), null);
  // Capture off: no Node capture script is installed, so there is nothing to point at (review 8).
  if (!GUARD_SCRIPTS.has(scriptRel) && !captureWanted(root)) {
    return 'remove each entry that runs it — capture is off here (`"capture": false` in the Product config), so no capture hook should run';
  }
  if (!GUARD_SCRIPTS.has(scriptRel) || isVerifiedLedger(productConfig)) {
    return 'point each entry that runs it at the `node hooks/….mjs` command yad now writes, or remove it if that harness should no longer run the hook';
  }
  return productConfig === null
    ? 'the Product config does not read, so yad cannot tell whether a ledger guard belongs here — fix the config, or remove each entry that runs it'
    : 'remove each entry that runs it — this Product has no ledger guard (its ledger is not verified), so `yad check --fix` leaves those entries alone';
}

// Read once per file per plan, however many old scripts ask (review 3).
const committed = (root) => {
  const seen = new Map();
  return (file) => {
    if (!seen.has(file)) {
      const r = run('git', ['-C', root, 'show', `HEAD:./${file}`]);
      seen.set(file, r.ok ? r.stdout : null);
    }
    return seen.get(file);
  };
};
// The settings files on disk as this run's hook actions will leave them. The same choices the actions make:
// the guard's entry merged for a verified Product's current targets and unmerged for its dropped ones
// (`hookActions` / `orphanHookActions`), nothing done to it with a local ledger; capture's merged for the
// current targets while capture is wanted and unmerged otherwise (`captureHookActions` /
// `orphanCaptureHookActions`). A file the merge cannot read is left as it is, as the action leaves it.
function afterThisRun(root, ideTargets) {
  const targets = new Set(safeIdeTargetsFor(root, ideTargets));
  const verified = isVerifiedLedger(readJSON(productConfigPath(root)));
  const capture = captureWanted(root);
  const plans = [
    ...(verified ? Object.values(HOOK_ADAPTERS) : []).map((a) => [a, targets.has(a.target)]),
    ...Object.values(CAPTURE_ADAPTERS).map((a) => [a, capture && targets.has(a.target)]),
  ];
  const read = onDisk(root);
  return (file) => {
    const text = read(file);
    if (text === null || text === NOT_READ) return text;
    let settings;
    try { settings = JSON.parse(text); } catch { return text; }
    if (!isPlainObject(settings)) return text;
    for (const [adapter, wired] of plans) {
      if (adapter.settings !== file) continue;
      const r = wired ? mergeHookSettings(settings, adapter) : unmergeHookSettings(settings, adapter);
      if (!r.unreadable) settings = r.settings;
    }
    return JSON.stringify(settings);
  };
}
export function legacyHookScriptActions(root, ideTargets = ideTargetsFor(root)) {
  if (!exists(productConfigPath(root))) return [];
  const ledger = readManagedLedger(root);
  const actions = [];
  const head = committed(root);
  const ours = new Set([...Object.values(HOOK_ADAPTERS), ...Object.values(CAPTURE_ADAPTERS)].flatMap((a) => a.legacyCommands));
  for (const scriptRel of LEGACY_HOOK_SCRIPTS) {
    const file = path.join(root, scriptRel);
    if (!lstatIfPresent(file)?.isFile()) continue;
    const recorded = ledger[scriptRel];
    if (!recorded || recorded !== contentSha(file)) continue;
    const after = afterThisRun(root, ideTargets);
    const onDiskAfter = namedIn(after, scriptRel);
    if (onDiskAfter.length) {
      // Kept because something still runs it. A command of the team's own is their choice and is left in
      // silence; one of OURS that no action reaches — another event, `settings.local.json` — is stuck, and
      // is named with the way out (review 3).
      const stuck = onDiskAfter.filter((f) => {
        try { return commandsIn(JSON.parse(after(f))).some((cmd) => ours.has(cmd) && namesScript(cmd, scriptRel)); } catch { return false; }
      });
      if (stuck.length) {
        info(`${scriptRel} stays — ${stuck.join(' and ')} still ${stuck.length > 1 ? 'run' : 'runs'} it through an old yad hook command. To clear it: ${entryAdvice(root, scriptRel)}; then \`yad check --fix\` removes the script`);
      }
      continue;
    }
    const inHead = namedIn(head, scriptRel);
    if (inHead.length) {
      // The one wait a person ends: committing the rewritten settings. Said, so the second run is not a mystery.
      info(`${scriptRel} stays until ${inHead.join(' and ')} ${inHead.length > 1 ? 'are' : 'is'} committed as ${inHead.length > 1 ? 'they now stand' : 'it now stands'} — then \`yad check --fix\` removes it`);
      continue;
    }
    actions.push(removalRow({
      scope: 'product',
      item: `${scriptRel} (removed)`,
      status: 'removed',
      root,
      paths: [scriptRel, MANAGED_LEDGER],
      apply: () => {
        // Checked once more, on disk and with nothing excused: the rewrites above have run by now, so any
        // command still naming the script is one this run did not take out.
        const where = namedIn(onDisk(root), scriptRel);
        if (where.length) {
          // Reached when a plan's assumption did not hold at apply — e.g. `yad setup`, which does not unwire a
          // dropped target the way `yad check --fix` does (review 3).
          warn(`${scriptRel} kept — ${where.join(', ')} still ${where.length > 1 ? 'run' : 'runs'} it. To clear it: ${entryAdvice(root, scriptRel)}`);
          return;
        }
        removeFile(file, { within: root });
        // Drop its line from the provenance record, so the record lists only files that are there.
        const current = readManagedLedger(root);
        if (Object.hasOwn(current, scriptRel)) {
          delete current[scriptRel];
          writeJSON(path.join(root, MANAGED_LEDGER), { version: VERSION, files: current }, { within: root });
        }
      },
    }, file, root));
  }
  return actions;
}
