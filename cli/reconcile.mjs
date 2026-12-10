// `yad check` (report) and `yad check --fix` (reconcile) — and `yad update`
// as a thin alias (--scope=changed). Inspects actual project state against the
// manifest: missing setup, drifted files, stale code-context.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import {
  c, log, ok, info, warn, fail, hand, readJSON, writeJSON, exists, forTerminal, run, samePath, readPlainFile, readPlainText, NOT_PLAIN_FILE, FILE_TOO_BIG,
} from './lib.mjs';

// A committed file, read only as a plain file (#222): a link, a folder or a device reads as empty.
const readFileSafe = (p) => readPlainText(p) ?? '';

import { preflightGuardReadiness } from './productcommit.mjs';
import { VERSION, PROJECT_FILES, MANAGED_LEDGER, BACKUP_SUFFIX , productConfigPath, PRODUCT_LINK } from './manifest.mjs';
import {
  moduleActions, repoActions, productActions, hookActions, agentFileActions, agentGuardActions, orphanAgentGuardActions, allowListActions, orphanAllowListActions, repoOrphanAgentGuardActions,
  legacyModuleActions, removedModuleActions, orphanHookActions, captureHookActions, orphanCaptureHookActions, activityHookActions, orphanActivityHookActions, repoOrphanActivityActions, legacyHookScriptActions, legacyRepoActions, legacyProductActions,
  ideTargetStateFor, recordManagedWrites, gitHookActions, orphanGitHookActions, gitHookState, gitHookAdvice, localSetupNoticeActions, orphanLocalSetupNoticeActions, localSetupNoticeAdvice, renamedNameHits, withoutKeptRenames, PRODUCT_PROFILE_GATES, productProfileGap, productProfileEffect, PRODUCT_PROFILE_FIX, workflowsPassingProduct, productGateBlockers, oldProfileAdvice,
} from './plan.mjs';
import { gitHead, packRepo } from './setup.mjs';
import { judgedRepos, codeContextPathOk, readRegistry, duplicateRepoEntries, duplicateLine, DUPLICATE_HINT } from './workspace.mjs';
import { groupByRoot, commitUpdates, openUpdatePrs, repoLabel, updatePrBlocker, updateTargets, HELD_KINDS, ignoreFileLines, ignoreRules } from './update-commit.mjs';
import { createPr } from './platform.mjs';
import { ciIncludeFindings } from './ci-check.mjs';
import { hasSiblingRepo, workspaceFileState, writeWorkspaceFile, WORKSPACE_FILE } from './find-product.mjs';
import { offerToolbox } from './toolbox.mjs';
import { localSetupActions, localSetupSection } from './local-setup.mjs';

const MARK = { missing: c.red('missing'), new: c.cyan('new'), outdated: c.yellow('outdated'), modified: c.cyan('modified'), stale: c.yellow('stale'), legacy: c.yellow('legacy'), removed: c.yellow('removed'), ok: c.green('ok') };

// The --json answer's list (E1): every managed item, as the report groups it — never the apply step.
// `product` says whose item it is: false for a connected repo's, true for the Product's own (E124 review 1).
// The scope alone cannot say it — a repo may be named `product`, the Product's own scope.
// A repo named `product` shares the Product's scope; in printed text it is shown with its path (E124 review 2).
const repoShown = (repo) => `product (the code repo at ${forTerminal(repo.path)})`;
const shown = (a) => a.shownScope ?? a.scope;
const itemsOf = (actions) => actions.map((a) => ({ scope: a.scope, item: a.item, status: a.status, product: !a.fromRepo }));

export async function reconcile(root, { fix = false, scope = 'all', force = false, push = false, openPr = false, allowBranch = false, overwriteLocal = false, toolbox: toolboxAt = null, creator = createPr, invite = false, previewOf = null } = {}) {
  log(c.bold(`\nSDLC reconcile  ${c.dim('v' + VERSION)}`));
  log(c.dim(`target: ${root}\n`));

  // --- missing one-time setup (needs the interactive wizard) ---
  const gaps = [];
  if (!exists(path.join(root, PROJECT_FILES.version))) gaps.push('module not installed (.sdlc/cli-version.json absent)');
  if (!exists(productConfigPath(root))) gaps.push('Product not configured (.sdlc/product.json absent)');
  const registry = readJSON(path.join(root, PROJECT_FILES.reposRegistry), { repos: [] });
  if (!exists(path.join(root, PROJECT_FILES.reposRegistry))) gaps.push('no repos registered (.sdlc/repos.json absent)');
  // Judged once, before anything reads, runs git in or writes into a repo (E125): an entry yad runs no git in
  // (a folder the Product shaped as a bare repo, a link inside a repo's tree, a repo not cloned here) is
  // skipped with its reason said. Every loop below reads `repos`, never the registry's own list.
  const judged = judgedRepos(root, registry);
  for (const x of judged.skipped) warn(`${x.j.name} (${x.j.path}): ${x.why} — skipped`);
  const repos = judged.ok.map((x) => x.repo);

  // Resolve untrusted persisted IDE targets once, before any filesystem action is constructed.
  // The returned list contains canonical allowlisted roots only.
  const ideState = ideTargetStateFor(root);
  const ideTargets = ideState.targets;
  const stampPath = path.join(root, PROJECT_FILES.version);
  const writeCanonicalStamp = () => {
    const current = readJSON(stampPath, {});
    const record = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
    writeJSON(stampPath, { ...record, version: VERSION, ideTargets });
  };

  // --- deterministic file actions (module + Product CI + every registered repo),
  //     plus pre-2.0 sdlc-* -> yad-* migrations ('legacy': old name installed; rename in place)
  //     and purge of skills removed in a later release ('removed': delete the lingering install) ---
  const actions = [
    ...moduleActions(root, ideTargets), ...legacyModuleActions(root, ideTargets), ...removedModuleActions(root, ideTargets),
    // E123: a renamed CI file the team edited is kept, and its new name is not installed beside it.
    ...withoutKeptRenames([...productActions(root), ...legacyProductActions(root)]), ...hookActions(root, ideTargets),
    // E158: the rules block in AGENTS.md (and CLAUDE.md importing it), which every agent reads first.
    ...agentFileActions(root, ideTargets),
    // E185: the local setup script for each team member's machine — yad's steps rewritten, the team's kept.
    ...localSetupActions(root),
    // E158: the agent guard, before every shell command the agent runs.
    ...agentGuardActions(root, ideTargets), ...orphanAgentGuardActions(root, ideTargets),
    // E158 (#353): the read-only yad commands, pre-approved for Claude Code.
    ...allowListActions(root, ideTargets), ...orphanAllowListActions(root, ideTargets),
    ...orphanHookActions(root, ideTargets),
    // E48: this clone's git pre-commit hook — the person's half of the ledger guard.
    ...gitHookActions(root), ...orphanGitHookActions(root),
    // E185 part 4: the notice after a pull — its script, and this clone's post-merge and post-rewrite hooks.
    ...localSetupNoticeActions(root), ...orphanLocalSetupNoticeActions(root),
    // E43: the post-edit capture hook, in both ledger modes.
    ...captureHookActions(root, ideTargets), ...orphanCaptureHookActions(root, ideTargets),
    // E178: the live activity record, only while the config says `"activity": true`.
    ...activityHookActions(root, ideTargets), ...orphanActivityHookActions(root, ideTargets),
    // E113: the old shell-script hooks. LAST, so the entries above that named them are rewritten first.
    ...legacyHookScriptActions(root, ideTargets),
  ];
  if (ideState.needsRepair) {
    actions.push({
      scope: 'product',
      item: `${PROJECT_FILES.version} ideTargets`,
      status: 'outdated',
      root,
      paths: [PROJECT_FILES.version],
      // The canonical stamp is written once, after every filesystem action succeeds below.
      apply: () => undefined,
    });
  }
  for (const repo of repos) {
    const repoRoot = path.resolve(root, repo.path);
    // E158b: a target that left takes yad's guard and allow-list entries out of the repo's own settings too.
    // E178: and the activity record's, when the Product turned `activity` off.
    const orphans = samePath(repoRoot, path.resolve(root)) ? [] : [
      ...repoOrphanAgentGuardActions(repoRoot, ideTargets, { scope: repo.name }),
      ...repoOrphanActivityActions(root, repoRoot, ideTargets, { scope: repo.name }),
    ];
    const own = withoutKeptRenames([...repoActions(root, repo), ...legacyRepoActions(root, repo)]).concat(orphans);
    // Set on the action itself: later steps compare actions by identity. `true`, not the name, which may be empty.
    for (const a of own) { a.fromRepo = true; if (repo.name === 'product') a.shownScope = repoShown(repo); }
    actions.push(...own);
  }

  // --- stale code-context (HEAD moved since last pack) ---
  const staleRepos = [];
  for (const repo of repos) {
    const head = gitHead(path.resolve(root, repo.path));
    if (head && repo.syncedHead && head !== repo.syncedHead) {
      staleRepos.push(repo);
      // packRepo writes the repomix cache under the Product root (root/repo.contextPack, e.g.
      // .sdlc/code-context/<name>/pack.md), so the touched path belongs to the Product — and is commonly
      // gitignored, in which case the push stage's check-ignore drops it. codeMap is AI-generated
      // later, not here, so only the pack is claimed.
      actions.push({
        scope: repo.name,
        fromRepo: true, // about the repo, though its file is under the Product
        ...(repo.name === 'product' ? { shownScope: repoShown(repo) } : {}),
        item: 'code-context',
        status: 'stale',
        root,
        // Only a pack path under .sdlc/code-context/ is staged: `packRepo` writes nowhere else (E125).
        paths: codeContextPathOk(root, repo.contextPack) ? [repo.contextPack] : [],
        apply: () => packRepo(root, repo),
      });
    }
  }

  // --- report, grouped by scope ---
  const byScope = new Map();
  for (const a of actions) {
    if (!byScope.has(shown(a))) byScope.set(shown(a), []);
    byScope.get(shown(a)).push(a);
  }
  const counts = { missing: 0, new: 0, outdated: 0, modified: 0, stale: 0, legacy: 0, removed: 0, ok: 0 };
  for (const [scopeName, items] of byScope) {
    const notOk = items.filter((i) => i.status !== 'ok');
    items.forEach((i) => counts[i.status]++);
    if (notOk.length === 0) { ok(`${forTerminal(scopeName)} ${c.dim('— up to date')}`); continue; }
    log(`  ${c.bold(forTerminal(scopeName))}`);
    for (const i of notOk) log(`    ${MARK[i.status]}  ${i.item}`);
  }
  for (const g of gaps) warn(g);
  // E123: the team's own files that name one of our renamed CI names — each with its file and line, the same
  // list `yad doctor` shows. yad never edits them; the include line it rewrites is said as what it is.
  // After this run: a gate it replaces handles `product`; one it keeps (edited) may not (E124 review 3).
  // No `drift` here on purpose: under drift the dispatcher refuses `yad check`/`update` before this runs.
  const profileFirst = oldProfileAdvice(productGateBlockers(root, { fix, overwriteLocal }));
  for (const h of renamedNameHits(root)) {
    if (h.rewrittenBy === 'update' || (h.rewrittenBy === 'overwrite-local' && overwriteLocal)) {
      info(`${h.file}:${h.line} includes the old fragment — ${fix ? 'rewritten' : `rewritten by ${h.rewrittenBy === 'update' ? '`yad check --fix`/`yad update`' : '`yad update --overwrite-local`'}`} to name ${h.new}`);
    } else if (h.rewrittenBy === 'overwrite-local') {
      info(`${h.file}:${h.line} includes the edited old fragment — \`yad update --overwrite-local\` rewrites it when it replaces that fragment; leave it until then`);
    } else if (h.profile && profileFirst) {
      warn(`${h.file}:${h.line} passes \`${h.old}\`, renamed \`${h.new}\` in 4.0 — change it by hand, ${profileFirst}`);
    } else warn(`${h.file}:${h.line} names \`${h.old}\`, renamed \`${h.new}\` in 4.0 — yad does not edit this file; change it by hand`);
  }
  // A hook yad may not write (someone else's, or a hooks folder a tool manages) has no action; say so.
  const gitHookNote = gitHookAdvice(gitHookState(root));
  if (gitHookNote) warn(gitHookNote);
  // Two entries for one clone (#755): planned and written twice. A warning only.
  const dups = duplicateRepoEntries(root, readRegistry(root).registry.repos);
  for (const d of dups) warn(duplicateLine(d));
  if (dups.length) hand(DUPLICATE_HINT);
  // GitLab runs yad's jobs only when the root CI file includes them (#731): the files above can all be current
  // while no job runs. Offline, as `yad doctor` reads it; `yad ci check` asks GitLab which file it reads.
  for (const f of ciIncludeFindings(root, { planned: fix })) {
    const where = f.kind === 'product' ? 'the Product' : f.name;
    if (f.status === 'gap') {
      warn(`${forTerminal(where)}: ${f.message}`);
      for (const l of f.lines) hand(`${f.noRoot ? 'create' : 'under the top-level `include:` (add the key if there is none) of'} ${forTerminal(f.file)}${f.noRoot ? ' with' : ', add'}: ${l}`);
      hand(`\`yad ci check\` gives the full steps (yad assumed GitLab reads ${f.assumed})`);
    } else info(`${forTerminal(where)}: ${f.message} — yad assumed GitLab reads ${f.assumed}; \`yad ci check\` reads more`);
  }
  // The pull notice is a convenience, not a guard: its one line for a hook yad left alone only on --fix/update.
  const noticeNote = fix ? localSetupNoticeAdvice(root) : null;
  if (noticeNote) info(noticeNote);
  const shownInvalid = ideState.invalid.map((v) => {
    try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
  });
  if (ideState.hasStamp && !ideState.recordIsObject) {
    warn(`${PROJECT_FILES.version}: version stamp is unreadable or not a JSON object; using safe targets: ${ideTargets.join(', ')}`);
  } else if (ideState.hasStamp && !ideState.hasField) {
    warn(`${PROJECT_FILES.version}: ideTargets is missing; using safe targets: ${ideTargets.join(', ')}`);
  } else if (ideState.hasStamp && !ideState.shapeValid) {
    warn(`${PROJECT_FILES.version}: ideTargets is not an array; ignored persisted value: ${shownInvalid.join(', ')}; using safe targets: ${ideTargets.join(', ')}`);
  } else if (ideState.hasStamp && ideState.usedFallback && !ideState.invalid.length) {
    warn(`${PROJECT_FILES.version}: ideTargets is empty; using safe targets: ${ideTargets.join(', ')}`);
  }
  if (ideState.invalid.length && ideState.shapeValid) {
    warn(`${PROJECT_FILES.version}: ignored unsupported persisted IDE target(s): ${shownInvalid.join(', ')}`);
  }
  if (ideState.repaired.length) {
    warn(`${PROJECT_FILES.version}: persisted .cluade target will be repaired to .claude`);
  }
  for (const unsafe of ideState.unsafeDetected) {
    warn(`${PROJECT_FILES.version}: ignored unsafe detected IDE path '${unsafe.target}'; ${unsafe.message}; using safe targets: ${ideTargets.join(', ')}`);
  }
  if (exists(path.join(root, '.cluade'))) {
    warn('existing .cluade path was left untouched; review its contents and remove it manually');
  }

  // A managed file the team edited is NEVER rewritten by a plain update — that silent clobber is what
  // #164 reported. It is reported on every run (honest drift) until either the edit is dropped or
  // `--overwrite-local` replaces it, which still saves the previous content beside it.
  // An action that writes nothing (`writesNothing`: a settings file that does not parse, rules-block markers yad
  // cannot trust) has said why at plan time, and `--overwrite-local` cannot fix it either: it is left out here
  // and from what --fix applies, so no run says it was fixed.
  const modified = actions.filter((a) => a.status === 'modified' && !a.writesNothing);
  // A file yad may not write (#222: a folder or a device in its place, a file under a linked folder of the
  // Product) is named on every run, and writes nothing, so the other files are still fixed.
  for (const a of actions.filter((x) => x.writesNothing && x.refused)) warn(forTerminal(`${shown(a)}/${a.item} ${a.refused}`));
  for (const m of modified) {
    // The product-link record has no template: it is `modified` only when it is not a JSON object (E120).
    warn(m.item === PRODUCT_LINK
      ? `${forTerminal(shown(m))}/${m.item} is not a JSON object — left alone (--overwrite-local saves it and writes a new one)`
      : `${forTerminal(shown(m))}/${m.item} is locally modified — it matches neither the shipped template nor the copy yad wrote`);
  }
  // A gate-sync fragment is kept like any other edited file — but it also decides which yadflow CI runs.
  // It trusts a committed version only from its own major (`YAD_MAJOR`), and the version stamp is
  // re-written below whatever happens to the fragment. So an edited fragment left on an older major
  // rejects the stamp this update writes, and CI silently floats on that older engine against a project
  // on a newer file shape. The generic "locally modified" line does not say that; this does.
  const pinMajorOf = (text) => {
    if (text === null) return null;
    // `YAD_MAJOR=<n>` from this release on; before it, the major was written into the check itself.
    const found = text.match(/^\s*YAD_MAJOR=(\d+)\s*$/m) || text.match(/grep -Eq ['"]\^(\d+)\\\./);
    return found ? Number(found[1]) : null;
  };
  // Both copies read only as plain files (#222): yad's own shipped fragment is one, and the team's may not be.
  for (const m of modified.filter((a) => a.managed && !a.rename && /yad-gate-sync\.ya?ml$/.test(a.item))) {
    const kept = pinMajorOf(readPlainText(m.managed.dest));
    const ships = pinMajorOf(readPlainText(m.managed.src));
    if (kept === null || ships === null || kept === ships) continue;
    warn(`${forTerminal(shown(m))}/${m.item} trusts only yadflow ${kept}.x pins, but this release's fragment trusts ${ships}.x — kept as it is, CI will skip the new version stamp and run yadflow@${kept}`);
    hand(`re-apply your edit on top of the new fragment, or replace it with \`yad update --overwrite-local\` (your copy is saved beside it as ${path.basename(m.managed.dest)}${BACKUP_SUFFIX})`);
  }
  // A renamed file the team edited (E123): kept under its old name, so say that the rename is half done and
  // how to finish it. True whatever else this run does: the old file goes on running (GitHub) or being the
  // one the root .gitlab-ci.yml includes (GitLab) until --overwrite-local replaces it.
  // An edited Product gate that does not handle the profile the Product's checks workflow passes (E123): kept,
  // and then it fails every Product PR, or passes what it should stop. Said only when a workflow passing
  // `product` is on disk or this run installs one — the same test `yad doctor` makes (review 2).
  const productRel = (p) => path.relative(root, p).split(path.sep).join('/');
  const installsProduct = actions.filter((a) => a.managed && a.managed.root === root
    && /(^|\/)yad-product-(checks|pr-text)\.yml$/.test(productRel(a.managed.dest))
    && a.status !== 'ok' && a.status !== 'modified' && (scope === 'all' || a.status !== 'missing'))
    .map((a) => productRel(a.managed.dest));
  const passing = [...new Set([...workflowsPassingProduct(root), ...installsProduct])];
  for (const m of overwriteLocal || !passing.length ? [] : modified.filter((a) => a.managed && a.managed.root === root && !a.rename
    && PRODUCT_PROFILE_GATES.includes(productRel(a.managed.dest)))) {
    const gap = productProfileGap(m.managed.dest);
    if (!gap) continue;
    warn(`${forTerminal(m.scope)}/${productProfileEffect(gap, m.item, `${passing.join(' and ')} ${passing.length > 1 ? 'pass' : 'passes'}`)} — it was edited, so it is kept`);
    hand(`${PRODUCT_PROFILE_FIX} (your copy is saved as ${path.basename(m.managed.dest)}${BACKUP_SUFFIX})`);
  }
  for (const m of overwriteLocal ? [] : modified.filter((a) => a.rename)) {
    const { from, to } = m.rename;
    warn(`${forTerminal(shown(m))}/${from} was renamed ${to} in this release, but it was edited, so it is kept — ${from.startsWith('.gitlab/') ? 'the root .gitlab-ci.yml goes on including it' : 'it goes on running'} under its old name`);
    hand(`\`yad update --overwrite-local\` replaces it with ${to} (your copy is saved as ${path.basename(from)}${BACKUP_SUFFIX}); then copy your edits into ${to}`);
  }
  if (modified.length && !overwriteLocal) {
    hand(`keep the edits (reported as \`modified\` on every check), or replace them with \`yad update --overwrite-local\` — each previous version is saved beside the file as <file>${BACKUP_SUFFIX}`);
  }

  let fixable = actions.filter((a) =>
    a.status !== 'ok'
    && !a.writesNothing
    && (a.status !== 'modified' || overwriteLocal)
    && (scope === 'all' ? true : a.status !== 'missing'),
  );
  log('');
  log(c.dim(`summary: ${counts.missing} missing, ${counts.new} new, ${counts.outdated} outdated, ${counts.modified} modified, ${counts.stale} stale, ${counts.legacy} legacy, ${counts.removed} removed, ${counts.ok} ok`));

  // E80: the workspace file beside the Product, for one whose repos live beside it. Per machine, outside
  // the Product repo — so never staged by --push. Reported here; written by --fix below.
  const wsNeeded = exists(productConfigPath(root)) && hasSiblingRepo(root);
  let workspaceFile = wsNeeded ? workspaceFileState(root) : null;
  if (!fix) {
    if (workspaceFile === 'missing') info(`no ${WORKSPACE_FILE} beside the Product — \`yad check --fix\` writes it, so yad finds the Product from its code repos`);
    if (push || openPr) warn(`${push ? '--push' : '--open-pr'} has no effect without --fix (there is nothing applied to commit).`);
    // `previewOf: 'update'` is `yad update --dry-run`: name the command that applies what it previewed.
    if (fixable.length || gaps.length) hand(previewOf === 'update'
      ? 'run `yad update` to apply it (or `yad setup` for missing one-time setup).'
      : 'run `yad check --fix` to reconcile (or `yad setup` for missing one-time setup).');
    // After the --fix hint, never above it: --fix installs no tool, and must not read as if it did.
    const toolbox = toolboxSection(root, toolboxAt);
    const localSetup = localSetupSection(root);
    return { fix: false, counts, gaps, items: itemsOf(actions), applied: 0, modified: modified.length, commits: [], workspaceFile, toolbox, localSetup };
  }

  // Each repo's default branch and platform, for --push and --open-pr.
  const productSettings = readJSON(productConfigPath(root), {});
  const defByRoot = new Map([[root, productSettings?.default_branch]]);
  const platformByRoot = new Map([[root, productSettings?.platform]]);
  for (const repo of repos) {
    const repoRoot = path.resolve(root, repo.path);
    // A monorepo entry (`path: "."`) is the Product itself: its settings are the Product's.
    if (repoRoot === root) continue;
    defByRoot.set(repoRoot, repo.default_branch);
    platformByRoot.set(repoRoot, repo.platform);
  }

  // --open-pr is all or nothing (E157 update reviews 2 and 3). The Product and every connected repo cloned
  // here (`updateTargets`, the one list the guide reads too) are checked BEFORE anything is written: each must
  // be on its default branch, not detached, with an origin and no local commits origin lacks. One that is not
  // stops the whole run with nothing written, so no repo is left half updated, no one's feature work rides an
  // update PR/MR, and no one is moved off their branch: the person fixes it and runs it again. A repo whose
  // update is already on review (`open`) is left alone (`held`): nothing is written there until it merges.
  let held = new Set();
  let heldRows = [];
  let reached = null;
  if (openPr) {
    const targets = updateTargets(root);
    reached = new Set(targets.map((t) => t.root));
    const checks = targets.map((t) => [t.root, updatePrBlocker(t.root, { defaultBranch: t.defaultBranch ?? defByRoot.get(t.root), productRoot: root, file: t.file })]);
    const stop = checks.filter(([, b]) => b && !HELD_KINDS.includes(b.kind));
    // Every row says why, in `reason` (a word) and `hint` (what to do): the agent relays it to the person.
    const row = (r, b) => ({ label: b.label, product: r === root, branch: b.branch ?? null, committed: false, pushed: false, opened: false, pr: null, skipped: true, error: !HELD_KINDS.includes(b.kind), reason: b.kind, hint: b.message });
    if (stop.length) {
      log('');
      for (const [, b] of stop) fail(forTerminal(`${b.label}: ${b.message}`));
      fail(`--open-pr: ${stop.length} repo(s) cannot take the update as a PR/MR now — nothing was written; fix the above, then run it again`);
      process.exitCode = 1;
      const toolbox = toolboxSection(root, toolboxAt);
      const localSetup = localSetupSection(root);
      return { fix: true, counts, gaps, items: itemsOf(actions), applied: 0, modified: modified.length, commits: stop.map(([r, b]) => row(r, b)), workspaceFile, toolbox, localSetup };
    }
    held = new Set(checks.filter(([, b]) => b).map(([r]) => r));
    heldRows = checks.filter(([, b]) => b).map(([r, b]) => row(r, b));
    for (const [, b] of checks) if (b) info(forTerminal(`${b.label}: ${b.message}`));
    if (held.size === checks.length) {
      info('every repo\'s update is already merged or on review — nothing written');
      const toolbox = toolboxSection(root, toolboxAt);
      const localSetup = localSetupSection(root);
      return { fix: true, counts, gaps, items: itemsOf(actions), applied: 0, modified: modified.length, commits: checks.map(([r, b]) => row(r, b)), workspaceFile, toolbox, localSetup };
    }
    fixable = fixable.filter((a) => (!a.root || reached.has(a.root)) && !held.has(a.root) && (!a.managed?.root || reached.has(a.managed.root)) && !held.has(a.managed?.root));
  }
  // Under --open-pr, only a repo it checked and did not hold is written (a registered repo not cloned here is
  // `yad repo clone`'s business).
  const reaches = (r) => !r || ((!reached || reached.has(r)) && !held.has(r));
  const live = (a) => reaches(a.root) && reaches(a.managed?.root);

  // A file the team co-owns (the agent settings that run yad's hooks) is never staged by `--push`. Under
  // --open-pr it rides the PR/MR when it is yad's alone: exactly what is committed (or nothing) with yad's
  // entries merged in — so a file this run creates rides too, and so does one a failed push left behind.
  // Otherwise the person has their own edits in it, which never ride an update: said in a row of its own.
  // Read BEFORE anything is applied. Several adapters can share one file, so it is one entry per file
  // (E157 update review 11).
  const shared = new Map();
  // Read only as a plain file (E125 b). A link or a folder is null, like no file: its action writes nothing
  // and has said why, so it is never staged and never given a row here. A file too big to read (#215) is null
  // the same way: its action writes nothing either.
  const sharedText = (f) => { try { return readPlainFile(f); } catch (e) { if (e?.code === NOT_PLAIN_FILE || e?.code === FILE_TOO_BIG) return null; throw e; } };
  if (openPr) {
    for (const a of actions) {
      // Only a file this run writes, or one already right: a rules block `yad update` leaves out (an unwired
      // repo's AGENTS.md is `missing`) or one it cannot write (`writesNothing`) is never staged or reported
      // (E158 review 4).
      if (!a.shared || !a.root || !live(a) || (a.status !== 'ok' && !fixable.includes(a))) continue;
      const file = path.join(a.root, a.shared);
      if (!shared.has(file)) {
        // A text file is read as committed, not trimmed (`run` trims): its trailing lines are part of the text
        // yad's block is merged into (E158 review 1).
        let head;
        if (a.kind === 'text') {
          const r = spawnSync('git', ['show', `HEAD:./${a.shared}`], { cwd: a.root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
          head = r.status === 0 ? r.stdout : null;
        } else {
          const r = run('git', ['show', `HEAD:./${a.shared}`], { cwd: a.root, maxBuffer: 64 * 1024 * 1024 });
          head = r.ok ? r.stdout : null;
        }
        shared.set(file, { a, merges: [], disk: sharedText(file), head });
      }
      shared.get(file).merges.push(a.mergeShared);
    }
  }
  // --- apply --- (collect the applied actions so --push can stage each repo's exact allowlist) ---
  log('');
  let applied = 0;
  const appliedActions = [];
  // Under --open-pr a skill folder keeps a person's own files and is staged by the template's files only, so
  // nothing of theirs is deleted from disk or rides the PR/MR (E157 update review 7).
  const keepOwn = (a) => {
    if (!openPr || typeof a.applyKeepingOwn !== 'function') { a.apply(); return a; }
    const kept = a.applyKeepingOwn();
    if (kept.length) info(`kept ${kept.length} file(s) the template does not have in ${forTerminal(shown(a))}/${a.item} — delete any that an older yadflow shipped`);
    return { ...a, paths: a.ownPaths() };
  };
  for (const a of fixable) {
    appliedActions.push(keepOwn(a));
    applied++;
    // A backup means the replaced content was not provably ours (a pre-ledger install, or an edit
    // --overwrite-local was told to discard). Never report that as an ordinary template adoption.
    info(`${a.status} → fixed: ${forTerminal(shown(a))}/${a.item}${a.replacesLink ? ' (it was a link: yad\'s file replaces it, the link was not followed)' : ''}${a.backup ? ` ${c.yellow(`(previous content saved to ${path.basename(a.backup)})`)}` : ''}`);
  }
  if (force) {
    // --force re-copies what is already correct; it deliberately does NOT reach a `modified` file —
    // only --overwrite-local discards a local edit, and only after backing it up.
    for (const a of actions.filter((a) => a.status === 'ok' && live(a))) appliedActions.push(keepOwn(a));
  }
  // A file that is right on disk but not committed as it stands, which --push must still commit: the
  // product-link record (E120) — the gates read it from the default branch, not from anyone's disk.
  if (push || openPr) for (const a of actions) if (a.pendingCommit && live(a) && !appliedActions.includes(a)) appliedActions.push(a);
  // --open-pr also stages every managed file already right on disk: `stageAllowlist` keeps only what differs
  // from the commit, so an update a failed commit or push left in the working tree is carried by the next run.
  // A folder is staged by its template's own files only, never the folder: a person's own file beside them
  // (notes in a skill folder) must not ride an update PR/MR.
  if (openPr) {
    for (const a of actions) {
      if (a.status !== 'ok' || !a.root || !Array.isArray(a.paths) || !live(a) || appliedActions.includes(a)) continue;
      appliedActions.push(typeof a.ownPaths === 'function' ? { ...a, paths: a.ownPaths() } : a);
    }
  }
  const sharedRows = [];
  const lf = (t) => t.replace(/\r\n/g, '\n');
  // A byte-order mark (some Windows editors add one) is read past, as the files' own readers do.
  const parse = (t) => { try { const v = JSON.parse(t.charCodeAt(0) === 0xfeff ? t.slice(1) : t); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };
  // A settings file is JSON, merged as objects; a rules file (AGENTS.md, CLAUDE.md, E158) is text, with yad's
  // block put into it. Each kind: how to read it, merge yad's part in, and compare.
  const KINDS = {
    // `eq` compares a file's text with what is committed: JSON trimmed (`run` trims git's output), text with its
    // line endings evened out, since git may store LF where the disk holds CRLF (`core.autocrlf`).
    json: { read: (t) => parse(t), empty: {}, merge: (o, m) => { if (!o) return undefined; const r = m(o); return r.unreadable ? undefined : r.settings; }, same: (a, b) => JSON.stringify(a) === JSON.stringify(b), eq: (a, b) => a.trim() === b.trim(), what: 'its entries (hooks, the read-only allow list)', reason: 'settings-uncommitted' },
    text: { read: (t) => t, empty: null, merge: (t, m) => { const r = m(t); return r.refused ? undefined : r.text; }, same: (a, b) => lf(a) === lf(b), eq: (a, b) => lf(a) === lf(b), what: 'its yadflow rules block', reason: 'agents-uncommitted' },
  };
  for (const [file, e] of shared) {
    const k = KINDS[e.a.kind ?? 'json'];
    const now = sharedText(file);
    if (now === null || (e.head !== null && k.eq(now, e.head))) continue;
    const base = e.head === null ? k.empty : k.read(e.head);
    // What yad alone would make of it: each adapter's part merged into what is committed.
    // `undefined` when yad's part cannot be merged (a file that does not parse, markers it cannot trust).
    const ours = e.merges.reduce((o, merge) => (o === undefined ? undefined : k.merge(o, merge)), base);
    // yad's parts are all committed already: nothing of yad's is left out, and the person's own edits in the
    // file are theirs to keep or share — no row (E157 update review 12).
    if (ours !== undefined && base !== null && k.same(ours, base)) continue;
    // A file with no committed copy that an ignore rule hides can never ride a PR/MR (git refuses to add it,
    // #555). A rule whose line is in its ignore file's committed copy is the team's choice: the file stays on each machine,
    // where each person's `yad update` or `yad check --fix` writes it — said once, no row. Any other rule (a
    // global ignore, `.git/info/exclude`, or a `.gitignore` line not committed) is only this machine's: the row
    // stays, naming the rule and the way out — also when the file is yad's alone, which staging would
    // otherwise drop without a word.
    const what = e.a.what ?? k.what;
    const tracked = e.head !== null || run('git', ['ls-files', '--error-unmatch', '--', e.a.shared], { cwd: e.a.root }).ok;
    const rule = tracked ? null : ignoreRules(e.a.root, [e.a.shared]).get(e.a.shared);
    const at = rule ? `${rule.source}${rule.line ? `:${rule.line}` : ''}` : '';
    // The team's rule is one its committed ignore file holds: the same line in `HEAD:<source>`, wherever it
    // sits there, so an unrelated edit to that file not yet committed changes nothing (review 2). Read as
    // committed, never trimmed as a whole (`run` trims).
    const committedLines = () => {
      const r = spawnSync('git', ['show', `HEAD:./${rule.source}`], { cwd: e.a.root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
      return r.status === 0 ? ignoreFileLines(r.stdout) : [];
    };
    const teams = rule && !rule.outside && committedLines().includes(rule.pattern);
    if (teams) {
      info(`${forTerminal(repoLabel(root, e.a.root))}: ${e.a.shared} is ignored by ${at}, so it stays on each machine; the update leaves it out of the PR/MR`);
      continue;
    }
    if (rule) {
      const hint = `an ignore rule only this machine has (${at}, \`${rule.pattern}\`${rule.outside ? '' : ', not committed'}) hides ${e.a.shared}, so the update left ${what} out of the PR/MR: remove or narrow that rule, or commit it with \`git add -f ${e.a.shared}\`, through review on a branch of your own`;
      info(`${forTerminal(repoLabel(root, e.a.root))}: ${hint}`);
      sharedRows.push({ label: repoLabel(root, e.a.root), product: e.a.root === root, branch: null, committed: false, pushed: false, opened: false, pr: null, skipped: true, error: false, reason: k.reason, hint });
      continue;
    }
    const was = e.disk === null ? null : k.read(e.disk);
    const yadsAlone = e.disk === null ? e.head === null
      : e.head !== null && k.eq(e.disk, e.head) ? true
        : !!(ours !== undefined && was !== null && k.same(was, ours));
    if (yadsAlone) { appliedActions.push({ ...e.a, paths: [e.a.shared] }); continue; }
    const hint = `${e.a.shared} has changes that are not committed, so the update left ${what} out of the PR/MR: commit ${e.a.shared} as it now stands, through review on a branch of your own`;
    info(`${forTerminal(repoLabel(root, e.a.root))}: ${hint}`);
    sharedRows.push({ label: repoLabel(root, e.a.root), product: e.a.root === root, branch: null, committed: false, pushed: false, opened: false, pr: null, skipped: true, error: false, reason: k.reason, hint });
  }
  // Refresh the version stamp and persist only the canonical targets used to build actions. This also
  // completes legacy/corrupt target migration even when no skill content itself needed an update.
  if (!held.has(root)) {
    writeCanonicalStamp();
    appliedActions.push({ scope: 'product', item: PROJECT_FILES.version, status: 'stamp', root, paths: [PROJECT_FILES.version] });
  }
  // Record what we wrote (and what was already correct) so the NEXT update can tell a stale managed
  // file from an edited one. Seeding the already-correct files is what migrates a pre-ledger install.
  // A file left as `modified` records nothing — it differs from the template by definition.
  const ledgerRoots = recordManagedWrites(actions.filter(live));
  // A connected repo whose every managed file is the team's own (`modified`) records nothing above, so its
  // ledger would name an older yadflow for good — and read as behind on every `yad guide`. Its version is
  // brought up all the same: this release did look at it.
  for (const repo of repos) {
    const repoRoot = path.resolve(root, repo.path);
    const ledgerFile = path.join(repoRoot, MANAGED_LEDGER);
    if (repoRoot === root || ledgerRoots.includes(repoRoot) || !reaches(repoRoot) || !exists(ledgerFile)) continue;
    const ledger = readJSON(ledgerFile, null);
    if (ledger && typeof ledger === 'object' && !Array.isArray(ledger) && ledger.version !== VERSION) {
      writeJSON(ledgerFile, { ...ledger, version: VERSION });
      ledgerRoots.push(repoRoot);
    } else if (ledger && (push || openPr)) {
      // Already restamped on disk by a run whose commit or push failed: still staged, so the next run carries
      // it (staging keeps only what differs from the commit).
      ledgerRoots.push(repoRoot);
    }
  }
  for (const ledgerRoot of ledgerRoots) {
    appliedActions.push({
      scope: repoLabel(root, ledgerRoot), item: MANAGED_LEDGER, status: 'stamp',
      root: ledgerRoot, paths: [MANAGED_LEDGER],
    });
  }
  if (workspaceFile === 'missing') {
    workspaceFile = writeWorkspaceFile(root) === 'written' ? 'written' : workspaceFileState(root);
    // Said with its full path: it is the one file this command writes OUTSIDE the Product.
    if (workspaceFile === 'written') warn(`wrote ${path.join(path.dirname(path.resolve(root)), WORKSPACE_FILE)} (this machine only) — run from inside a repo this Product registers, yad finds the Product; delete the file to stop that`);
  }
  applied ? ok(`reconciled ${applied} item(s)`) : info('nothing to fix');
  if (modified.length && !overwriteLocal) {
    warn(`${modified.length} locally modified file(s) left untouched — this update did not reach them`);
  }
  if (gaps.length) hand('one-time setup still missing — run `yad setup`.');

  // --- publish: commit each repo's applied changes and push directly to its default branch ---
  // Each repo's `{ label, committed, pushed }`, for the --json answer (E1): a push that failed after a
  // commit landed is said per repo.
  let commits = [];
  if (push || openPr) {
    // Both commit: an unsigned commit fails the verified-commits check, on the default branch or on the PR/MR.
    preflightGuardReadiness(root, openPr ? 'the PR/MR\'s verified-commits check requires a platform-Verified signature; an unsigned update commit fails it' : undefined);
    // --open-pr: each repo's changes on their own branch, with a PR/MR a person merges.
    // Every repo has a row: the held ones (with their reason and hint) first, then what was opened.
    if (openPr) commits = heldRows.concat(openUpdatePrs(root, groupByRoot(appliedActions), { defaultBranchFor: (r) => defByRoot.get(r), platformFor: (r) => platformByRoot.get(r), creator, checked: true }), sharedRows);
    else commits = commitUpdates(root, groupByRoot(appliedActions), {
      push: true, allowBranch,
      defaultBranchFor: (r) => defByRoot.get(r),
      // GitLab's yad-update-guard is an includable fragment: unlike a GitHub workflow it does nothing
      // until the root .gitlab-ci.yml `include:`s it (added by the yad-checks skill wire step, not by
      // reconcile). Flag a gitlab repo whose root pipeline lacks the include so the direct-to-default
      // push isn't left silently unguarded.
      guardInactiveGitlab: (r) => {
        if (platformByRoot.get(r) !== 'gitlab') return false;
        const ci = path.join(r, '.gitlab-ci.yml');
        return !exists(ci) || !readFileSafe(ci).includes('yad-update-guard.yml');
      },
    });
  }
  const toolbox = toolboxSection(root, toolboxAt);
  // `invite`: `yad update` asks for the line inviting the team's own steps; `check --fix` does not (E185 part 3).
  const localSetup = localSetupSection(root, { invite });
  return { fix: true, counts, gaps, items: itemsOf(actions), applied, modified: modified.length, commits, workspaceFile, toolbox, localSetup };
}

// E85: `yad check` and `yad update` end with the toolbox check — the tools this Product uses that are not
// here. Report only: it never adds to what `--fix` applies, never changes the exit code, and installs
// nothing. Both verbs, because both run here and a release can add a core tool. `at` comes from the
// command line: `from`, the top of the repo the person ran yad in, where tools are looked for (as
// `yad toolbox check` does — a code repo's own skills count); `product`, the Product whose choices are
// read, which is not `root` under `--dir <a code repo>`.
function toolboxSection(root, at) {
  log('');
  log(c.bold('Toolbox'));
  return offerToolbox(at?.from || root, at?.product || root);
}
