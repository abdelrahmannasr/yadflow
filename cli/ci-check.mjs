// `yad ci check` (E160b) — will yad's checks really hold a merge? Read-only: for the Product and each code repo
// the Product registers, it reads yad's workflow files on disk and the platform's rules on the default
// branch (protection, the checks required before a merge, force pushes, deletion). Every finding is `ok`,
// `gap` (with the fix), `suggest`, or `unknown` (a read that failed: never counted as ok).
//
// The platform's settings are the person's (a human-only act): the agent hands over the exact page and the
// clicks, then runs this again to confirm by reading. yad's own files are the agent's to fix, with the
// command each gap names.
//
// The rules it reads, and how (cli/protection.mjs `readCiSettings`):
//   GitHub — a required check is named after its job. The checks required = those in the branch's active
//            rulesets plus classic branch protection's. Classic protection is readable by admins only, so a
//            job seen in neither is "not known" unless both were read. Who may bypass a ruleset is not read.
//   GitLab — "Pipelines must succeed" covers every job in the pipeline, so yad's jobs must be IN it: the
//            root `.gitlab-ci.yml` must include each of yad's fragments (the `files` row reads that). A
//            skipped pipeline must not count as passed. A group's protected-branch rule is not in the
//            project's list and wins over it, so a project entry saying "no" proves nothing in a group's
//            project; in a person's own namespace there is no group rule, and the entry is the whole answer.
// "Require signed commits" is never suggested on the Product: CI's ledger commits are unsigned (#432), so it
// would stop every gate. On the Product it is a gap when it is on; on a code repo it is a suggestion.
import fs from 'node:fs';
import path from 'node:path';
import { c, log, ok, warn, fail, info, hand, run, exists, readJSON, isPlainObject, forTerminal, asArg } from './lib.mjs';
import { REQUIRED_CHECKS, REPO_WIRING, PRODUCT_WIRING, PROJECT_FILES, PRODUCT_LINK, productConfigPath, isVerifiedLedger } from './manifest.mjs';
import { readCiSettings, protectionLine, configuredGitUrl, api, whyFailed, shown, PLATFORM_NAME } from './protection.mjs';
import { prTarget } from './pr-list.mjs';
import { repoActions, productActions } from './plan.mjs';
import { judgeRepo, runnable } from './workspace.mjs';
import { isSolo } from './gate.mjs';

// yad's CI files: the workflows (or GitLab fragments), the gate scripts they run, and the record that tells a
// code repo's CI where the Product is — not the pull request template beside them, nor the agent guard
// (which only a session runs).
const CI_FILES = new Set([...Object.values(REPO_WIRING), ...Object.values(PRODUCT_WIRING)]
  .flat().map((w) => w.dest).filter((d) => /^(\.github\/workflows\/|\.gitlab\/ci\/|checks\/)/.test(d)));
CI_FILES.add(PRODUCT_LINK);
const isCiItem = (item) => CI_FILES.has(item);
// A list of files, short: the first three, then how many more.
const few = (items) => (items.length > 3 ? `${items.slice(0, 3).join(', ')} and ${items.length - 3} more` : items.join(', '));

// Three answers: true, false, or null (not known). A rule list read in full proves a rule is absent; a full
// page proves nothing past it. Classic protection proven absent ('none') holds nothing.
const inRules = (s, pred) => (s.rules === null ? null : s.rules.some(pred) ? true : s.rulesFull ? null : false);
const inClassic = (s, read) => (s.classic === 'none' ? false : s.classic === null ? null : read(s.classic));
const either = (a, b) => (a === true || b === true ? true : a === false && b === false ? false : null);
const bool = (v) => (typeof v === 'boolean' ? v : null);

// The checks this repo should require on GitHub: the Product's (with its verified-commits workflow when the
// file is there), or a code repo's.
function githubJobs(root, t) {
  if (t.kind === 'code') return [...REQUIRED_CHECKS.github.code];
  const verified = exists(path.join(root, '.github/workflows/yad-verified-commits.yml'));
  return [...REQUIRED_CHECKS.github.product, ...(verified ? REQUIRED_CHECKS.github.productVerified : [])];
}

// GitLab runs a fragment in the merge request pipeline only when the project's CI file includes it: the path
// the project sets (`ci_config_path`), or `.gitlab-ci.yml` at the top of the git repo when that setting is
// empty. Read as text, as it is on disk here, with comments taken off, and only its TOP-LEVEL `include:`
// (a line at column 0): a single value (`include: '<path>'`), or the block under it — each list item that
// is a local path (`- local: '<path>'`, `- '<path>'`), or a `local:` map. The same path anywhere else (a child
// pipeline's `trigger: include:`, `rules: changes:`, a script) is not an include; an `include:` (or an item of
// it) written in [ ] or { } — YAML's flow style — is not read (unknown), and an item that names
// another project, a URL, a template or a component is not this repo's fragment: each reads as missing — a
// gap, never a false ok. An item with its own `rules:` runs only when they match: `gated`, not known. A CI
// file kept in another project or at a URL, or a setting that was not read, cannot be followed: `unreadable`.
const bare = (v) => v.trim().replace(/^(['"])(.*)\1$/, '$2').replace(/^\//, '');
export function topIncludes(text) {
  const lines = text.split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').replace(/\s+$/, ''));
  const at = lines.findIndex((l) => /^include:/.test(l));
  const included = new Set();
  const gated = new Set();
  if (at < 0) return { included, gated };
  // Two top-level `include:` keys: GitLab's YAML reader keeps only the last, a merge accident yad does not
  // untangle — not known.
  if (lines.filter((l) => /^include:/.test(l)).length > 1) return { included, gated, twice: true };
  const inline = lines[at].slice('include:'.length).trim();
  // A single value on the key's own line. A list or map in flow style (`[a, b]`, `{local: a}`) is not read:
  // not known, with no rewrite to get wrong.
  if (inline) {
    if (inline.startsWith('[') || inline.startsWith('{')) return { included, gated, flow: true };
    included.add(bare(inline));
    return { included, gated };
  }
  const block = [];
  // The block: indented lines, or list items at column 0 (YAML allows a list level with its key).
  for (const l of lines.slice(at + 1)) { if (l && !/^\s/.test(l) && !/^-/.test(l)) break; if (l) block.push(l); }
  // Split into items: a line starting `-` at the block's own depth begins one; a block with none is one map.
  const depth = Math.min(...block.map((l) => l.match(/^\s*/)[0].length));
  const items = [];
  for (const l of block) {
    if (l.match(/^\s*/)[0].length === depth && /^\s*-(\s|$)/.test(l)) items.push([l.replace(/^\s*-\s?/, ' '.repeat(depth + 2))]);
    else if (items.length) items[items.length - 1].push(l);
    else items.push([l]);
  }
  // Flow style anywhere in the block (`[a, b]` or `{local: a}` on the next line, or as a list item): not read.
  // An item's value starts on its first line that is not blank (a `-` may stand alone on its own line).
  const first = (item) => item.map((l) => l.trim()).find(Boolean) ?? '';
  if (items.some((item) => /^[[{]/.test(first(item)))) return { included, gated, flow: true };
  for (const item of items) {
    const text = item.join('\n');
    if (/^\s*(project|remote|template|component|file):/m.test(text)) continue;
    const filled = item.filter((l) => l.trim());
    const local = text.match(/^\s*local:\s*(.+)$/m)?.[1] ?? (filled.length === 1 && !/:/.test(filled[0]) ? filled[0] : null);
    if (!local) continue;
    (/^\s*rules:/m.test(text) ? gated : included).add(bare(local));
  }
  return { included, gated };
}
function missingIncludes(dir, fragments, ciPath) {
  // Not read: GitLab may read another file than the one here.
  if (ciPath === undefined) return { unreadable: 'which CI file GitLab reads is not known (the project\'s settings were not read)', missing: fragments };
  const custom = typeof ciPath === 'string' && ciPath.trim() && ciPath.trim() !== '.gitlab-ci.yml' ? ciPath.trim() : null;
  if (custom && (/@|:\/\//.test(custom) || path.isAbsolute(custom) || custom.split(/[\\/]/).includes('..'))) return { unreadable: `GitLab reads the CI file ${custom}, which yad cannot read here`, missing: fragments };
  const top = run('git', ['rev-parse', '--show-toplevel'], { cwd: dir });
  const file = custom || '.gitlab-ci.yml';
  // A folder inside another repo (a monorepo's apps/web): the CI file is the one at that repo's top, and its
  // `local:` includes are paths from there, so each fragment is named from there too (#746). Both sides are
  // resolved through links: git answers with the real path (on macOS /var is /private/var).
  const where = top.ok ? fromTop(top.stdout.trim(), dir) : '';
  const named = where ? fragments.map((f) => `${where}/${f}`) : fragments;
  // How the file is said: with where it is when that is not the folder itself.
  const label = !where ? file : file.includes('/') ? `${file} in the repo that holds ${where}` : `${file} at the top of the repo that holds ${where}`;
  let text;
  try { text = fs.readFileSync(path.join(top.ok ? top.stdout.trim() : dir, file), 'utf8'); } catch { return { noRoot: true, file, label, missing: named, gated: [] }; }
  const { included, gated, twice, flow } = topIncludes(text);
  if (twice) return { unreadable: `${label} has two top-level \`include:\` keys (GitLab reads only the last), which yad does not untangle`, missing: fragments };
  if (flow) return { unreadable: `${label} writes its top-level \`include:\` (or an item of it) in [ ] or { } — YAML's flow style, which yad does not read`, missing: fragments };
  return { noRoot: false, file, label, missing: named.filter((f) => !included.has(f) && !gated.has(f)), gated: named.filter((f) => !included.has(f) && gated.has(f)) };
}
// The folder's path from the checkout's top folder, `/`-separated; '' at the top (or when it cannot be said).
function fromTop(top, dir) {
  // The native call: it also turns a Windows short name (RUNNER~1) into the full one git prints.
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const rel = path.relative(real(top), real(dir));
  // `..` itself or `../…` is outside; a child named `..web` is inside.
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return '';
  return rel.split(path.sep).join('/');
}

// The fragments yad wired that are on disk here (a missing one is the "files missing" finding instead).
const gitlabFragments = (ci) => ci.filter((a) => a.item.startsWith('.gitlab/ci/') && !['missing', 'new'].includes(a.status)).map((a) => a.item);

// Whether the root pipeline includes yad's fragments: null when it does (or there are none), else a finding —
// `gap` (with the lines to add) or `unknown` (with why). `ciPath` is the CI file setting as for
// `missingIncludes`. One test for `yad ci check`, `yad doctor` and `yad check` (#731).
export function includeFinding(dir, fragments, ciPath) {
  if (!fragments.length) return null;
  const inc = missingIncludes(dir, fragments, ciPath);
  if (inc.unreadable) {
    return {
      status: 'unknown', file: null, lines: [],
      message: `${forTerminal(inc.unreadable)}, so whether it includes yad's jobs is not known here`,
      steps: ['Check that the pipeline of a merge request runs yad\'s jobs (their names start with yad-).'],
    };
  }
  // Said with where it is when the folder is inside another repo, whose top holds the file (#746).
  const file = forTerminal(inc.label);
  if (inc.gated.length && !inc.missing.length) {
    return {
      status: 'unknown', file: inc.file, lines: [],
      message: `${file} includes ${few(inc.gated.map(forTerminal))} only under its own \`rules:\`, so whether GitLab runs those jobs depends on a condition yad does not read`,
      steps: ['Include yad\'s files with no `rules:` of their own, or check that the pipeline of every merge request runs yad\'s jobs.'],
    };
  }
  if (!inc.missing.length) return null;
  const lines = inc.missing.map((f) => `- local: '${forTerminal(f)}'`);
  return {
    status: 'gap', file: inc.file, lines, noRoot: !!inc.noRoot,
    message: inc.noRoot
      ? `there is no ${file}, so GitLab runs none of yad's jobs`
      : `${file} does not include ${few(inc.missing.map(forTerminal))}, so GitLab does not run those jobs (as ${forTerminal(inc.file)} is on disk here)`,
    steps: [inc.noRoot
      ? `Create ${file}, through a pull request, with a top-level \`include:\` key and these lines under it, each indented two spaces:`
      : `In ${file}, through a pull request: under its top-level \`include:\` (add the key if there is none), add these lines as list items, at the same indent as any items already there. If \`include:\` is not a list yet, first make it one without changing what it includes: move its value, exactly as written (quotes and braces too), to the first list item — a value on the key's own line goes on the next line after \`- \` (\`include: 'a.yml'\` becomes \`include:\` then \`  - 'a.yml'\`); a map spread over several lines gets \`- \` before its first line, and every other line of it moves two more spaces in.`,
    ...lines,
    'If it is included another way (a nested or remote include), yad cannot see it: check the pipeline of a merge request runs yad\'s jobs.'],
  };
}

// The include test for every GitLab repo here, with no platform call (#731): `yad doctor` and `yad check` run
// offline, so they assume GitLab reads `.gitlab-ci.yml` (`assumed`); `yad ci check` asks GitLab. A repo not
// cloned here, a GitHub repo, or a Product with no CI of yad's is skipped. So is a folder inside another git
// checkout (a monorepo's `apps/web`): its CI file is the outer repo's, which names the fragments by a longer
// path. One CI file is tested once. `planned` also counts the fragments this run is about to write (`yad
// check --fix`, `yad update`), so the person hears about them in that run. Each finding is `gap` or `unknown`.
export function ciIncludeFindings(root, { planned = false } = {}) {
  const out = [];
  const seen = new Set();
  for (const t of ciTargets(root).targets) {
    if (t.target.platform !== 'gitlab') continue;
    let dir = root;
    let actions;
    if (t.kind === 'product') {
      if (!t.wired) continue;
      actions = productActions(root);
    } else {
      if (!(typeof t.entry.path === 'string' && t.entry.path && runnable(judgeRepo(root, t.entry)))) continue;
      dir = path.resolve(root, t.entry.path);
      // A root the plan refuses (a link to a file, or to nothing): not read here, never a crash of doctor or check.
      try { actions = repoActions(root, t.entry); } catch { continue; }
    }
    const top = run('git', ['rev-parse', '--show-toplevel'], { cwd: dir });
    let real = dir;
    try { real = fs.realpathSync(dir); } catch { /* read as given */ }
    if (top.ok && path.resolve(top.stdout.trim()) !== real) continue;
    if (seen.has(real)) continue;
    seen.add(real);
    const ci = actions.filter((a) => isCiItem(a.item));
    const fragments = planned
      ? ci.filter((a) => a.item.startsWith('.gitlab/ci/')).map((a) => a.item)
      : gitlabFragments(ci);
    const f = includeFinding(dir, fragments, '');
    if (f) out.push({ name: t.name, kind: t.kind, assumed: '.gitlab-ci.yml', ...f });
  }
  return out;
}

// yad's CI files, from the same plan `yad check` makes. Nothing is written. The files are read on disk here:
// CI reads them from the branch, so they must be committed too.
function filesRow(add, root, t, s) {
  let actions;
  let dir = root;
  if (t.kind === 'product') {
    // A verified ledger with no platform set: yad wired none of the Product's CI, though a platform is there.
    if (!t.wired && t.wantsVerified && s.protection.platform) {
      add('files', 'gap', `the Product's ledger is set to verified, but .sdlc/product.json names no platform, so yad wired none of its CI files`, {
        actor: 'agent', steps: [`Set "platform": "${s.protection.platform}" in the Product's .sdlc/product.json (through a pull request), then run \`yad check --fix\`.`],
      });
      return;
    }
    if (!t.wired) {
      add('files', 'ok', t.wantsVerified
        ? 'the Product\'s ledger is set to verified, but with no platform set it is kept locally, so yad runs no CI on it'
        : 'the Product keeps its ledger locally, so yad runs no CI on it');
      return;
    }
    actions = productActions(root);
  } else {
    const judged = judgeRepo(root, t.entry);
    if (!runnable(judged)) {
      // A clone yad can make is offered; an entry yad refuses (no path, outside the workspace…) says why.
      if (judged.state === 'refused') add('files', 'unknown', `its workflow files were not read: ${forTerminal(judged.reason)}`);
      else add('files', 'unknown', 'this repo is not cloned here, so its workflow files were not read', { actor: 'agent', commands: [`yad repo clone ${asArg(t.name)}`] });
      return;
    }
    dir = path.resolve(root, t.entry.path);
    // yad wires a repo's CI by the platform its entry names; one told only from the git URL got none.
    const seen = s.protection.platform;
    // No platform named and none in the URL: yad wired only the gate scripts, with no workflow to run them.
    if (!t.target.platform && !seen) {
      add('files', 'unknown', 'no platform is set for this repo, so yad wires only gate scripts here and no workflow runs them (the platform row says more)');
      return;
    }
    if (!t.target.platform && seen) {
      add('files', 'gap', `this repo's entry in .sdlc/repos.json names no platform, so yad wired none of its ${seen === 'gitlab' ? 'GitLab' : 'GitHub'} CI files`, {
        actor: 'agent',
        steps: [`Add "platform": "${seen}" to its entry in the Product's .sdlc/repos.json (through a pull request on the Product), then run \`yad check --fix\`.`],
      });
      return;
    }
    actions = repoActions(root, t.entry);
  }
  const ci = actions.filter((a) => isCiItem(a.item));
  const of = (...states) => ci.filter((a) => states.includes(a.status)).map((a) => forTerminal(a.item));
  const missing = of('missing', 'new');
  const outdated = of('outdated');
  const modified = of('modified');
  const other = ci.filter((a) => !['ok', 'missing', 'new', 'outdated', 'modified'].includes(a.status)).map((a) => forTerminal(a.item));
  const commit = 'Commit and push them through a pull request (or `yad check --fix --open-pr`).';
  if (missing.length) add('files', 'gap', `yad's CI files are missing: ${few(missing)}`, { actor: 'agent', commands: ['yad check --fix'], steps: [commit] });
  if (outdated.length) add('files', 'gap', `yad's CI files are older than this yadflow: ${few(outdated)}`, { actor: 'agent', commands: ['yad update'], steps: [commit] });
  if (modified.length) {
    add('files', 'gap', `yad's CI files were edited by hand: ${few(modified)}`, {
      actor: 'agent',
      steps: ['Ask the person first: `yad update --overwrite-local` puts yad\'s copy back and saves the edit beside it.', 'If yad\'s own file is wrong, report it with `yad report` — do not edit it.'],
    });
  }
  if (other.length) add('files', 'gap', `yad's CI files need attention: ${few(other)}`, { actor: 'agent', commands: ['yad check'] });
  // GitLab: the fragments are on disk; the root pipeline must include them, or no yad job runs.
  let noInclude = false;
  if (t.target.platform === 'gitlab') {
    // The setting counts only as GitLab gave it: absent (not read, or left out of the answer) is not "empty".
    const ciPath = s.project && Object.hasOwn(s.project, 'ci_config_path') ? (s.project.ci_config_path ?? '') : undefined;
    const f = includeFinding(dir, gitlabFragments(ci), ciPath);
    if (f) {
      noInclude = true;
      add('files', f.status, f.message, { actor: 'agent', steps: f.steps });
    }
  }
  if (!missing.length && !outdated.length && !modified.length && !other.length && !noInclude) {
    add('files', 'ok', ci.length ? `yad's ${ci.length} CI files are current on disk here (CI reads them from the branch: commit them)` : 'yad has no CI files for this repo');
  }
}

// Every row a repo would have, for a run that could not read the platform: each is `unknown` with the reason.
function rowIds(t, platform, solo) {
  return [
    'protected',
    ...(t.ciRuns ? ['required-checks'] : []),
    ...(platform === 'gitlab' && t.ciRuns ? ['skipped-pipelines', 'merge-trains'] : []),
    ...(platform !== 'gitlab' && t.ciRuns ? ['merge-queue', 'up-to-date'] : []),
    ...(platform === 'gitlab' && !(t.kind === 'product' && t.ciRuns) ? ['direct-push'] : []),
    'force-push', 'deletion',
    ...(!solo ? ['stale-approvals'] : []),
    ...(platform === 'gitlab' && !solo ? ['author-approval', 'committer-approval'] : []),
    ...(platform === 'gitlab' ? ['discussions'] : []),
    ...(t.kind === 'code' || t.ciRuns ? ['signed-commits'] : []),
  ];
}

// The platform's rows for one repo.
function platformRows(add, root, t, s, { solo }) {
  const p = s.protection;
  if (!p.known) {
    // No platform at all: nothing holds a merge there — never a quiet ok.
    if (p.kind === 'no-platform' && !t.target.platform) {
      add('platform', 'unknown', 'no platform (GitHub or GitLab) is set, and none can be told from the git URL: nothing on a platform holds a merge here', {
        actor: 'agent', steps: [t.kind === 'product' ? 'Ask the person which platform the Product is on, then set "platform" and "git_url" in its .sdlc/product.json through a pull request (or keep the Product local, with no merge to hold).' : 'Set "platform" and "git_url" for this repo in the Product\'s .sdlc/repos.json, through a pull request.'],
      });
      return;
    }
    // The hint is doctor's, which names itself; here the command to run again is this one.
    const hint = protectionLine(p, { name: t.name, solo }).hint?.replaceAll('`yad doctor`', '`yad ci check`');
    const why = forTerminal(p.why || 'the platform could not be read');
    for (const id of rowIds(t, p.platform, solo)) add(id, 'unknown', why, id === 'protected' && hint ? { actor: 'person', steps: [hint] } : null);
    return;
  }
  const branch = forTerminal(p.branch);
  const web = `https://${p.host}/${forTerminal(p.repo)}`;
  const gh = p.platform === 'github';
  const rulesPage = gh ? `${web}/settings/rules` : `${web}/-/settings/repository`;
  const mrPage = `${web}/-/settings/merge_requests`;
  const settings = (url, steps) => ({ actor: 'person', where: 'settings', url, steps: [...steps, 'Then run `yad ci check` again.'] });
  // A verified Product's gate bot pushes the ledger commit straight to the default branch.
  const bot = t.kind === 'product' && t.ciRuns;
  const protectSteps = gh
    ? [`Open ${rulesPage} → New ruleset → New branch ruleset: target the default branch (${branch}), set Enforcement to Active, and turn on the rules the other rows name ("Require a pull request before merging", "Require status checks to pass", "Block force pushes", "Restrict deletions").`,
      ...(bot ? ['Add the owner of the gate-sync token (a GitHub App, or the person whose token SDLC_GATE_TOKEN is) to the ruleset\'s bypass list, or the ledger never advances — see "The gate bot must be able to push" in docs/branch-protection.md.'] : [])]
    : [`Open ${rulesPage} → Protected branches → protect ${branch}: "Allowed to merge" Developers + Maintainers; "Allowed to push and merge" ${bot ? 'the role the gate token (SDLC_GATE_TOKEN) has, and no wider — the gate bot pushes the ledger there' : 'No one'}; "Allowed to force push" off.`];

  // Protected, and the approvals the mode asks for. A protection GitHub's own answers disagree about is not known.
  if (p.protected === false) add('protected', 'gap', `${branch} is not protected: anyone with write access can push to it`, settings(rulesPage, protectSteps));
  else if (p.protected !== true) add('protected', 'unknown', `whether ${branch} is protected is not known: ${forTerminal(p.protectedWhy || 'the platform\'s answers disagree')}`, settings(rulesPage, protectSteps));
  else if (p.approvals === null) add('protected', 'unknown', `${branch} is protected; the approval rules were not read: ${forTerminal(p.approvalsWhy || 'no answer')}`);
  else if (solo && p.approvals > 0) add('protected', 'gap', `${branch} needs ${p.approvals} approval(s) before a merge: in solo mode that blocks your own merge`, settings(gh ? rulesPage : mrPage, ['Set the required approvals to 0 (solo mode).']));
  else if (!solo && p.approvals === 0) {
    add('protected', 'gap', `${branch} is protected, but no approval is needed before a merge`, settings(gh ? rulesPage : mrPage, gh
      ? ['In the branch ruleset, turn on "Require a pull request before merging" with 1 or more approvals.']
      : ['Merge request approvals → an approval rule with 1 or more approvals (GitLab Premium; on Free an approval never blocks a merge).']));
  } else add('protected', 'ok', solo ? `${branch} is protected (solo mode: no approval needed)` : `${branch} is protected; ${p.atLeast ? 'at least ' : ''}${p.approvals} approval(s) needed before a merge`);

  if (gh) githubRows(add, root, t, s, { branch, web, rulesPage, settings, solo, protectSteps });
  else gitlabRows(add, t, s, { branch, rulesPage, mrPage, settings, solo });
  trunkRow(add, t, p, { branch, web, gh });
}

// #599: the update guard checks a direct push to the platform's default branch, and to the branch the YAD_TRUNK
// CI variable names. A repo whose trunk (as the Product declares it) is another branch needs that variable. yad
// cannot read a variable's value (GitLab shows it to a Maintainer only), so this is a warning, said as "if not
// set already", never a gap that could not clear. A repo that runs no yad CI has no guard, and no row: a
// Product that keeps its ledger locally, or a code repo whose entry names no platform (yad wired none of its
// workflows; the files row says so). On the Product the gate sync follows the same variable (#232), and the
// row says so.
function trunkRow(add, t, p, { branch, web, gh }) {
  if (!t.ciRuns || (t.kind === 'code' && !t.target.platform)) return;
  if (typeof p.platformDefault !== 'string' || !p.platformDefault || p.branch === p.platformDefault) return;
  const other = forTerminal(p.platformDefault);
  const where = gh ? 'a repository variable' : 'a project or group CI/CD variable';
  const url = gh ? `${web}/settings/variables/actions` : `${web}/-/settings/ci_cd`;
  // A protected GitLab variable reaches only the pipelines of protected branches: on any other branch the
  // rule never sees it, and the guard never runs there, with nothing to say so.
  const protect = p.protected === true
    ? `${branch} is protected, so "Protect variable" may stay on.`
    : `Untick "Protect variable": ${branch} is ${p.protected === false ? 'not protected' : 'not known to be protected'}, and a protected variable is invisible to the pipelines of an unprotected branch, so the guard would never run there and nothing would say so.`;
  const steps = gh
    ? [`If it is not set already: open ${url} → New repository variable: name YAD_TRUNK, value ${branch}.`]
    : [`If it is not set already: open ${url} → Variables → Add variable: key YAD_TRUNK, value ${branch} (or set it once on the group, for all its projects). ${protect} Set it there, not in yad's fragment: yad rewrites its files on every update.`];
  add('trunk', 'suggest', `the trunk ${branch} is not ${gh ? 'GitHub' : 'GitLab'}'s default branch (${other}): the update guard checks a direct push to ${branch}${t.kind === 'product' ? ', and the gate sync moves a gate on after a review merges into it,' : ''} only when ${where} YAD_TRUNK is set to ${branch}`, {
    actor: 'person', where: 'settings', url, steps,
  });
}

function githubRows(add, root, t, s, { branch, web, rulesPage, settings, solo, protectSteps }) {
  const noClassic = 'classic branch protection is readable by a repo admin only';
  // Classic protection holds admins only when "Do not allow bypassing the above settings" is on.
  const adminsFree = isPlainObject(s.classic) && s.classic.enforce_admins?.enabled === false;
  const why = [s.rules === null ? 'the branch\'s rules were not read' : s.rulesFull ? 'the branch has 100 or more rules and only the first 100 were read' : null, s.classic === null ? noClassic : null].filter(Boolean).join('; ');

  if (t.ciRuns) {
    const jobs = githubJobs(root, t);
    const required = new Set();
    for (const r of s.rules || []) {
      if (r?.type !== 'required_status_checks') continue;
      for (const x of Array.isArray(r.parameters?.required_status_checks) ? r.parameters.required_status_checks : []) if (typeof x?.context === 'string') required.add(x.context);
    }
    if (isPlainObject(s.classic)) {
      const rs = s.classic.required_status_checks;
      for (const x of Array.isArray(rs?.contexts) ? rs.contexts : []) if (typeof x === 'string') required.add(x);
      for (const x of Array.isArray(rs?.checks) ? rs.checks : []) if (typeof x?.context === 'string') required.add(x.context);
    }
    const missing = jobs.filter((j) => !required.has(j));
    const steps = [`In the branch ruleset, turn on "Require status checks to pass" and add: ${missing.join(', ')}.`, 'GitHub offers a check only after it has run once: open one pull request first.',
      ...(t.kind === 'product' ? protectSteps.slice(1) : [])];
    // Who may bypass: a ruleset's bypass list is not read; classic protection says whether admins are held.
    if (!missing.length) add('required-checks', 'ok', `all ${jobs.length} of yad's checks must pass before a merge (who is on a ruleset's bypass list is not read${adminsFree ? '; classic protection lets admins bypass them' : ''})`);
    else if (why) add('required-checks', 'unknown', `not seen as required: ${missing.join(', ')} (${why})`, settings(rulesPage, steps));
    else add('required-checks', 'gap', `not required before a merge: ${missing.join(', ')} — a pull request can merge with these failing`, settings(rulesPage, steps));

    // #433: yad's checks start on pull_request only, and judge the range from the PR's base. A merge queue
    // waits for checks on its own merge_group runs, which never come, and each queue entry also holds the PRs
    // ahead of it. Real support is E166. GraphQL answers for a queue set by a ruleset or by classic protection;
    // a ruleset's merge_queue rule proves one too, when GraphQL could not be read.
    const byRule = inRules(s, (r) => r?.type === 'merge_queue');
    const queue = s.mergeQueue === 'on' || byRule === true ? true : s.mergeQueue === 'off' ? false : null;
    const queueStep = `Turn off "Require merge queue" for ${branch}, in the branch ruleset or in classic branch protection (${web}/settings/branches): yad's checks do not run in a merge queue yet.`;
    if (queue === true) add('merge-queue', 'gap', `the merge queue is on for ${branch}: yad's checks do not run in it, so a queued pull request is dropped from the queue when its checks time out — or, once they run there, is judged together with the pull requests ahead of it`, settings(rulesPage, [queueStep]));
    else if (queue === false) add('merge-queue', 'ok', `no merge queue is on for ${branch}`);
    else add('merge-queue', 'unknown', 'not known whether a merge queue is on (it could not be read through GitHub\'s GraphQL API)', settings(rulesPage, [queueStep]));

    // #433: "Require branches to be up to date" runs the checks again when the base moves, so the gates that read
    // the base's state (the contract lock, the open epics, the risk map) judge the base the PR merges into.
    const strict = either(inRules(s, (r) => r?.type === 'required_status_checks' && r.parameters?.strict_required_status_checks_policy === true),
      inClassic(s, (cl) => (isPlainObject(cl.required_status_checks) ? cl.required_status_checks.strict === true : false)));
    const strictStep = 'In the branch ruleset\'s status checks rule, turn on "Require branches to be up to date before merging".';
    if (strict === true) add('up-to-date', 'ok', 'a pull request must be up to date with the base before it merges, so the checks judge the base it merges into');
    else add('up-to-date', 'suggest', strict === false ? 'a pull request can merge without being up to date: the checks that read the base (the contract lock, open epics, the risk map) may have judged an older base' : `not known whether a pull request must be up to date before it merges (${why})`, settings(rulesPage, [strictStep]));
  }

  const row = (id, ruleType, classicKey, okText, gapText, unknownText, step) => {
    const byRules = inRules(s, (r) => r?.type === ruleType);
    const blocked = either(byRules, inClassic(s, (cl) => (typeof cl[classicKey]?.enabled === 'boolean' ? !cl[classicKey].enabled : null)));
    // Admins pass classic protection's block only when no ruleset blocks it too.
    if (blocked === true) add(id, 'ok', `${okText} (who is on a ruleset's bypass list is not read${adminsFree && byRules !== true ? '; classic protection lets admins bypass it' : ''})`);
    else if (blocked === false) add(id, 'gap', gapText, settings(rulesPage, [step]));
    else add(id, 'unknown', `${unknownText} (${why})`, settings(rulesPage, [step]));
  };
  row('force-push', 'non_fast_forward', 'allow_force_pushes', `force pushes to ${branch} are blocked`, `${branch} allows a force push: history on it can be rewritten`, `not known whether ${branch} allows a force push`, 'In the branch ruleset, turn on "Block force pushes".');
  row('deletion', 'deletion', 'allow_deletions', `${branch} cannot be deleted`, `${branch} can be deleted`, `not known whether ${branch} can be deleted`, 'In the branch ruleset, turn on "Restrict deletions".');

  if (!solo) {
    const stale = either(inRules(s, (r) => r?.type === 'pull_request' && r.parameters?.dismiss_stale_reviews_on_push === true),
      inClassic(s, (cl) => (isPlainObject(cl.required_pull_request_reviews) ? cl.required_pull_request_reviews.dismiss_stale_reviews === true : false)));
    const step = 'In the branch ruleset\'s pull request rule, turn on "Dismiss stale pull request approvals when new commits are pushed".';
    if (stale === true) add('stale-approvals', 'ok', 'an approval is dismissed when new commits are pushed');
    else add('stale-approvals', 'suggest', stale === false ? 'an approval stays after new commits are pushed' : `not known whether an approval is dismissed on a new push (${why})`, settings(rulesPage, [step]));
  }

  signedRow(add, t, either(inRules(s, (r) => r?.type === 'required_signatures'), inClassic(s, (cl) => bool(cl.required_signatures?.enabled))), {
    url: rulesPage, settings, why, on: 'In the branch ruleset, turn on "Require signed commits".',
    off: `In the branch ruleset (${rulesPage}) and in classic branch protection (${web}/settings/branches), turn off "Require signed commits".`,
  });
}

function gitlabRows(add, t, s, { branch, rulesPage, mrPage, settings, solo }) {
  const pr = s.project;
  const p = s.protection;
  const unread = 'the project\'s settings were not read';
  if (t.ciRuns) {
    const v = bool(pr?.only_allow_merge_if_pipeline_succeeds);
    const step = 'Merge checks → turn on "Pipelines must succeed".';
    // Which jobs the pipeline runs is the `files` row's (the root .gitlab-ci.yml must include yad's).
    if (v === true) add('required-checks', 'ok', 'a merge needs a passing pipeline (the files row says whether yad\'s jobs are in it)');
    else if (v === false) add('required-checks', 'gap', '"Pipelines must succeed" is off: a merge request can merge with yad\'s checks failing', settings(mrPage, [step]));
    else add('required-checks', 'unknown', `not known whether "Pipelines must succeed" is on (${unread})`, settings(mrPage, [step]));
    const skipped = bool(pr?.allow_merge_on_skipped_pipeline);
    const skipStep = 'Merge checks → turn off "Skipped pipelines are considered successful".';
    if (skipped === false) add('skipped-pipelines', 'ok', 'a skipped pipeline does not count as passed');
    else if (skipped === true) add('skipped-pipelines', 'gap', 'a skipped pipeline counts as passed, so a merge can skip yad\'s checks', settings(mrPage, [skipStep]));
    else add('skipped-pipelines', 'unknown', `not known whether a skipped pipeline counts as passed (${unread})`, settings(mrPage, [skipStep]));

    // #433: a merge train's pipeline runs on the MRs ahead of it too, while yad's checks judge the range from the
    // target branch, so they would judge those MRs' commits as this one's. Real support is E166. The setting is
    // GitLab Premium. A train needs merged-results pipelines, so either one reported off proves no train; a
    // project that reports neither is GitLab Free, or a login that cannot see them: not known.
    const trains = !pr ? null : bool(pr.merge_trains_enabled) ?? (pr.merge_pipelines_enabled === false ? false : null);
    const trainStep = 'Merge requests → Merge options → turn off "Enable merge trains" (yad\'s checks do not run in a merge train yet).';
    if (trains === true) add('merge-trains', 'gap', 'merge trains are on: yad\'s checks would judge the merge requests ahead in the train as part of this one', settings(mrPage, [trainStep]));
    else if (trains === false) add('merge-trains', 'ok', 'merge trains are off');
    else add('merge-trains', 'unknown', `not known whether merge trains are on (${pr ? 'the project does not report the setting: it needs GitLab Premium, or your login cannot see it' : unread})`, settings(mrPage, [trainStep]));
    // Merged-results pipelines run on a merge commit GitLab makes, which the gates judge like a normal run.
    const merged = pr ? bool(pr.merge_pipelines_enabled) : null;
    if (merged !== null) add('merged-results', 'ok', merged ? 'merged-results pipelines are on: yad\'s checks support them' : 'merged-results pipelines are off (yad\'s checks support them if you turn them on)');
  }

  // The project's protected-branch entries for this branch. In a person's own namespace they are the whole
  // answer; in a group's project a group rule (not in this list) can say otherwise, so "no" proves nothing.
  const ownNamespace = pr?.namespace?.kind === 'user';
  const entries = s.matched;
  // A full page proves nothing past it: a rule on the next page could allow more. Gaps on it still count.
  const listed = entries !== null && !s.matchedFull;
  const groupWhy = ownNamespace ? null : 'a group\'s protected-branch rule, which this project\'s list does not show, can allow it';
  const protectFirst = `Protected branches → protect ${branch}`;

  // Force push: allowed when any matching rule allows it; blocked only when every rule is read and blocks it.
  const fpStep = p.protected === false ? `${protectFirst}, with "Allowed to force push" off.` : `Protected branches → ${branch}: turn off "Allowed to force push".`;
  if (p.protected === false) add('force-push', 'gap', `${branch} is not protected, so a force push is allowed`, settings(rulesPage, [fpStep]));
  else if (!listed) add('force-push', 'unknown', `not known whether a force push is allowed (${entries === null ? 'the protected branches were not read' : 'the project has 100 or more protected branches and only the first 100 were read'})`, settings(rulesPage, [fpStep]));
  else if (entries.length && entries.every((m) => m?.allow_force_push === true)) add('force-push', 'gap', `${branch} allows a force push: history on it can be rewritten`, settings(rulesPage, [fpStep]));
  // Several rules that disagree: yad does not decide which one GitLab applies.
  else if (entries.some((m) => m?.allow_force_push === true)) add('force-push', 'unknown', `not known whether a force push is allowed: the rules that match ${branch} disagree, and yad does not decide which one GitLab applies`, settings(rulesPage, [fpStep]));
  else if (entries.length && entries.every((m) => m?.allow_force_push === false) && ownNamespace) add('force-push', 'ok', `force pushes to ${branch} are blocked`);
  else add('force-push', 'unknown', `not known whether a force push is allowed (${entries.length ? groupWhy : `${branch} is protected by a rule this project's list does not show, such as a group's`})`, settings(rulesPage, [fpStep]));

  // Direct push: a protected branch still lets "Allowed to push and merge" push past every merge check. The
  // most permissive matching rule wins. A verified Product's gate token must push there, so it is not asked.
  if (!(t.kind === 'product' && t.ciRuns)) {
    const pushStep = `${p.protected === false ? `${protectFirst}, with "Allowed to push and merge" No one.` : `Protected branches → ${branch}: set "Allowed to push and merge" to No one.`} (Then \`yad update --push\` cannot push there: use \`yad update --open-pr\`.)`;
    // The most permissive matching rule wins, so one entry on the first page that lets someone push proves it.
    const levels = entries ? entries.flatMap((m) => (Array.isArray(m?.push_access_levels) ? m.push_access_levels : [])) : [];
    const someone = levels.some((l) => (typeof l?.access_level === 'number' && l.access_level > 0) || l?.user_id || l?.group_id || l?.deploy_key_id);
    const noOne = listed && entries.length && entries.every((m) => Array.isArray(m?.push_access_levels) && m.push_access_levels.length && m.push_access_levels.every((l) => l?.access_level === 0 && !l.user_id && !l.group_id && !l.deploy_key_id));
    const status = solo ? 'suggest' : 'gap';
    if (p.protected === false) add('direct-push', status, `${branch} is not protected: anyone with write access can push to it, past every merge check`, settings(rulesPage, [pushStep]));
    else if (someone) add('direct-push', status, `"Allowed to push and merge" on ${branch} lets someone push straight to it, past every merge check`, settings(rulesPage, [pushStep]));
    else if (noOne && ownNamespace) add('direct-push', 'ok', `no one can push straight to ${branch}: every change comes through a merge request`);
    else add('direct-push', 'unknown', `not known who can push straight to ${branch} (${entries === null ? 'the protected branches were not read' : !listed ? 'the project has 100 or more protected branches and only the first 100 were read' : entries.length ? groupWhy : 'it is protected by a rule this project\'s list does not show, such as a group\'s'})`, settings(rulesPage, [pushStep]));
  }

  // GitLab never deletes a project's default branch; a protected branch is deleted only by a Maintainer, by hand.
  if (p.platformDefault && p.branch === p.platformDefault) add('deletion', 'ok', `${branch} is the project's default branch, which GitLab does not let anyone delete`);
  else if (p.protected === true) add('deletion', 'ok', `${branch} is protected: only a Maintainer can delete it, by hand in GitLab`);
  else add('deletion', 'gap', `${branch} is not protected, so it can be deleted`, settings(rulesPage, [`${protectFirst}.`]));

  if (!solo) {
    const reset = bool(s.approvals?.reset_approvals_on_push);
    const step = 'Merge request approvals → turn on "Remove all approvals when commits are added to the source branch".';
    if (reset === true) add('stale-approvals', 'ok', 'approvals are removed when new commits are added');
    else add('stale-approvals', 'suggest', reset === false ? 'approvals stay when new commits are added' : 'not known whether approvals are removed on a new push (the approval settings need GitLab Premium, or could not be read)', settings(mrPage, [step]));
    // #433: an approval counts toward the rule only when it comes from someone other than who wrote the change.
    const premium = 'the approval settings need GitLab Premium, or could not be read';
    const author = bool(s.approvals?.merge_requests_author_approval);
    const authorStep = 'Merge request approvals → Approval settings → turn on "Prevent approval by author" (named "Prevent approval by merge request creator" on some GitLab versions).';
    if (author === false) add('author-approval', 'ok', 'the author of a merge request cannot approve it');
    else add('author-approval', 'suggest', author === true ? 'the author of a merge request can approve it' : `not known whether the author can approve their own merge request (${premium})`, settings(mrPage, [authorStep]));
    const committer = bool(s.approvals?.merge_requests_disable_committers_approval);
    const committerStep = 'Merge request approvals → Approval settings → turn on "Prevent approvals by users who add commits".';
    if (committer === true) add('committer-approval', 'ok', 'someone who added commits to a merge request cannot approve it');
    else add('committer-approval', 'suggest', committer === false ? 'someone who added commits to a merge request can approve it' : `not known whether someone who added commits can approve (${premium})`, settings(mrPage, [committerStep]));
  }
  const disc = bool(pr?.only_allow_merge_if_all_discussions_are_resolved);
  const discStep = 'Merge checks → turn on "All threads must be resolved".';
  if (disc === true) add('discussions', 'ok', 'every thread must be resolved before a merge');
  else add('discussions', 'suggest', disc === false ? 'a merge request can merge with open threads' : `not known whether threads must be resolved (${unread})`, settings(mrPage, [discStep]));

  const signed = s.pushRule === 'none' ? false : s.pushRule === null ? null : bool(s.pushRule.reject_unsigned_commits) ?? false;
  signedRow(add, t, signed, {
    url: rulesPage, settings, why: 'the push rules need GitLab Premium, or could not be read',
    on: 'Push rules → turn on "Reject unsigned commits".', off: 'Push rules → turn off "Reject unsigned commits".',
  });
}

// "Require signed commits": a gap when it is on for the Product (CI's ledger commits are unsigned), a
// suggestion for a code repo. A Product that runs no yad CI writes no bot commits, so it is not asked.
function signedRow(add, t, on, { url, settings, why, on: turnOn, off: turnOff }) {
  if (t.kind === 'product') {
    if (!t.ciRuns) return;
    if (on === true) add('signed-commits', 'gap', '"Require signed commits" is on: yad\'s CI writes the ledger in unsigned commits, so every gate would stop', settings(url, [turnOff]));
    else if (on === false) add('signed-commits', 'ok', '"Require signed commits" is off, as the Product needs (yad\'s CI writes the ledger in unsigned commits)');
    else add('signed-commits', 'unknown', `not known whether "Require signed commits" is on (${why}): it must be off on the Product`, settings(url, [turnOff]));
    return;
  }
  if (on === true) add('signed-commits', 'ok', 'commits must be signed');
  else add('signed-commits', 'suggest', on === false ? 'unsigned commits are accepted' : `not known whether commits must be signed (${why})`, settings(url, [turnOn]));
}

// The repos to check: one by name, or the Product and every registered repo.
export function ciTargets(root, { repo = null } = {}) {
  const productConfig = readJSON(productConfigPath(root), null);
  const config = isPlainObject(productConfig) ? productConfig : {};
  const registry = readJSON(path.join(root, PROJECT_FILES.reposRegistry), { repos: [] });
  const entries = (Array.isArray(registry?.repos) ? registry.repos : []).filter((r) => isPlainObject(r) && typeof r.name === 'string' && r.name);
  const origin = (cwd) => run('git', ['remote', 'get-url', 'origin'], { cwd }).stdout || null;
  const branchOf = (x) => (typeof x.default_branch === 'string' && x.default_branch ? x.default_branch : null);
  const code = (entry) => {
    const onDisk = typeof entry.path === 'string' && entry.path && runnable(judgeRepo(root, entry));
    return {
      name: entry.name, kind: 'code', entry, ciRuns: true,
      target: { platform: entry.platform || null, gitUrl: configuredGitUrl(entry.git_url, () => (onDisk ? origin(path.resolve(root, entry.path)) : null)) || null, branch: branchOf(entry) },
    };
  };
  if (repo !== null) {
    const hit = entries.find((e) => e.name === repo);
    return hit ? { targets: [code(hit)] } : { unknownRepo: repo, names: entries.map((e) => e.name) };
  }
  const wired = isVerifiedLedger(config);
  const product = {
    name: 'Product', kind: 'product', wired, ciRuns: wired,
    // The verified ledger asked for, by its name or its older spellings, whether or not a platform is set.
    wantsVerified: config.ledger === 'verified' || (typeof config.ledger !== 'string' && (config.bridge_enabled === true || config.bridge === true)),
    target: { platform: config.platform || null, gitUrl: configuredGitUrl(config.git_url, () => origin(root)) || null, branch: branchOf(config) },
  };
  return { targets: [product, ...entries.map(code)] };
}

// EP-autopilot-run-S06 R10 — does the Product hold the SDLC_GATE_TOKEN secret, so gate-sync can push to a
// protected main? Read for the Autopilot preflight only: `yad ci check` has no row for it. One GET, by name:
//   GitHub — `repos/<owner>/<repo>/actions/secrets/SDLC_GATE_TOKEN` (the repo's Actions secret). It answers
//            200 with `{ name, created_at, updated_at }`, never the value. GitHub also answers 404 to a login
//            that may not see the repo, so a 404 is "absent, or not visible": the row fails either way.
//   GitLab — `projects/<url-encoded path>/variables/SDLC_GATE_TOKEN` (the project CI/CD variable, where
//            gate-sync keeps it). It needs the Maintainer role (a lower one gets 403), answers 404
//            `Variable Not Found` when absent, and 409 when several variables share the key (one per
//            environment scope). Its 200 answer DOES hold the value: only the key is looked at, and the
//            body is never kept or returned.
// An organisation or group secret is not seen. Answers `{ read: true, present }` for 200 or 404, and
// `{ read: false, why }` for anything else — no platform, not logged in, 403, offline, a body that is not
// the secret's — so an answer that cannot be read never passes.
export const GATE_TOKEN = 'SDLC_GATE_TOKEN';
export function readGateToken(root, { runner = run, env = process.env } = {}) {
  const product = ciTargets(root).targets.find((t) => t.kind === 'product');
  const no = (why) => ({ read: false, why });
  // Where to ask, or why yad cannot: the shared preamble (platform, host, reads off, CLI, login).
  const t = prTarget(product.target, { runner, env });
  if (!t.ok) return no(t.why);
  const { cli, platform: plat, host, repo } = t;
  const github = plat === 'github';
  // A GitHub repo path is `owner/name`, no more and no less, and never `.` or `..`: any other path asks
  // about another URL, and its 404 would read as "absent".
  const parts = repo.split('/');
  if (github && !(parts.length === 2 && parts.every((x) => x && x !== '.' && x !== '..'))) return no(`${shown(repo)} is not an owner/name GitHub repo path`);
  const at = github
    ? `repos/${repo.split('/').map(encodeURIComponent).join('/')}/actions/secrets/${GATE_TOKEN}`
    : `projects/${encodeURIComponent(repo)}/variables/${GATE_TOKEN}`;
  const res = api(runner, cli, host, at);
  const what = `the ${GATE_TOKEN} ${github ? 'secret' : 'variable'}`;
  if (res.ok) {
    // A 200 counts only when it is this secret's answer: a plain object that names it.
    const b = res.body;
    const named = b && typeof b === 'object' && !Array.isArray(b) && (github ? b.name : b.key) === GATE_TOKEN;
    return named ? { read: true, present: true } : no(`${PLATFORM_NAME[plat]} answered ${what} with something yad could not read`);
  }
  if (res.status === 404) return { read: true, present: false };
  if (!github && res.status === 409) return no(`GitLab holds more than one ${GATE_TOKEN} variable (one per environment scope), so yad cannot tell which one gate-sync gets`);
  return no(whyFailed(res, { platform: plat, host, what }));
}

export function ciCheck(root, { repo = null, runner, env } = {}) {
  const picked = ciTargets(root, { repo });
  if (picked.unknownRepo !== undefined) return picked;
  const productConfig = readJSON(productConfigPath(root), null);
  const solo = isSolo(isPlainObject(productConfig) ? productConfig : null);
  const opts = { ...(runner ? { runner } : {}), ...(env ? { env } : {}), authCache: new Map() };
  const repos = picked.targets.map((t) => {
    const findings = [];
    const add = (id, status, message, fix = null) => findings.push({ id, status, message, ...(fix ? { fix } : {}) });
    const settings = readCiSettings(t.target, opts);
    filesRow(add, root, t, settings);
    platformRows(add, root, t, settings, { solo });
    return { name: t.name, kind: t.kind, findings };
  });
  const all = repos.flatMap((r) => r.findings);
  const count = (st) => all.filter((f) => f.status === st).length;
  return { repos, summary: { gaps: count('gap'), suggestions: count('suggest'), unknown: count('unknown'), complete: count('unknown') === 0 } };
}

export function runCiCheck(root, { repo = null, json = false, runner, env } = {}) {
  const r = ciCheck(root, { repo, runner, env });
  if (r.unknownRepo !== undefined) return r;
  if (!json) {
    log(c.bold('\nyad ci check'));
    const mark = { ok, gap: fail, suggest: warn, unknown: info };
    for (const repoResult of r.repos) {
      log(c.bold(`\n${forTerminal(repoResult.name)}`));
      for (const f of repoResult.findings) {
        mark[f.status](`${f.id}: ${f.status === 'unknown' ? 'not known — ' : ''}${f.message}`);
        if (f.fix?.url) log(c.dim(`    ${f.fix.url}`));
        for (const cmd of f.fix?.commands || []) hand(cmd);
        for (const s of f.fix?.steps || []) log(c.dim(`    ${s}`));
      }
    }
    const { gaps, unknown } = r.summary;
    log('');
    if (gaps) log(c.bold(`${gaps} thing(s) to fix. A platform setting is the person's to change; yad's own files take the command shown. Then run \`yad ci check\` again.`));
    else if (unknown) log(c.bold(`${unknown} item(s) not read — not cleared.`));
    else ok('yad\'s checks will hold a merge on every repo checked');
  }
  if (r.summary.gaps) process.exitCode = 1;
  return r;
}
