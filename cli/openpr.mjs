// `yad open-pr` — open a code-repo task PR/MR from the repo's platform template (Build).
// Detects the platform, pushes the current branch, and creates the PR/MR with Summary / Story-task /
// Impact & Risk prefilled. Distinct from `yad gate open`, which opens a Shape artifact-review PR
// on the Product.
import path from 'node:path';
import fs from 'node:fs';
import { c, log, ok, info, warn, hand, fail, run, exists, readJSON, quietly, isPlainObject } from './lib.mjs';
import { productConfigPath, settingsEditHint } from './manifest.mjs';
import {
  detectPlatform, createPr, platformLogin, resolveBaseBranch, prNumberFromUrl, editPrBody, forkBranch, forkBranchWords, branchTaskId,
  hostFromGitUrl, plainHost, repoTarget, repoFlag, labelNameOk,
} from './platform.mjs';
import { repoPathFromGitUrl } from './protection.mjs';
import { AUTOPILOT_LABEL, holdsMarker } from './auto/actor.mjs';
import { taskFromBranch } from './commit.mjs';
import { parseReviewBranch, artifactFromBase, gateCapFor, capLimit, peopleWord, gateRuleSum, gateRuleEnforced, legacyLogins } from './epic-state.mjs';
import { activePeople } from './people.mjs';
import { baseCodeowners, ownersFor, parseCodeowners } from './codeowners.mjs';
import { baseChangeLevel, changedSince, recentAuthorsFor, suggestedAuthorsFor } from './riskmap-command.mjs';
import { personLabel } from './riskmap.mjs';
import { gateOpen } from './gate.mjs';
import { unfoldedPaths, authorStepOf } from './fold.mjs';
import { codeRepoFor } from './workspace.mjs';
import { autoOpenCheck, recordAutoOpen, branchTasks, rangeTasks, groupWarnings } from './build.mjs';
import { productDriftError, epicRoot, parseFrontmatter } from './epic-state.mjs';
import { err } from './errors.mjs';
import { recordActor } from './skip.mjs';
import { previewLine, previewPattern, fillPattern, needs } from './preview.mjs';

// Which SDLC stage is this PR? The Product serves two vehicles; a code repo only one. Mirrors the
// `--head` split the Product pattern gates (pr-title.sh/pr-template.sh) already apply:
//   code-repo    — NOT the Product (a registry repo via --repo, or root is not a Product).
//   product-shape    — the Product itself AND head is a review/EP-* branch (artifact-review PR).
//   product-tooling  — the Product itself AND head is anything else (a tooling/CI change to the Product).
// `meta` (truthy when resolved from the repos registry via --repo) is a connected code repo, so it is
// never the Product regardless of its path. Otherwise "is the Product" = repoRoot resolves to root AND root
// carries .sdlc/hub.json. path.resolve normalises `--dir .` / trailing slashes.
export function detectStage(root, repoRoot, head, meta) {
  if (meta) return 'code-repo';
  const isProduct = path.resolve(repoRoot) === path.resolve(root)
    && exists(productConfigPath(root));
  if (!isProduct) return 'code-repo';
  return /^review\/EP-[a-z0-9-]+\//.test(head || '') ? 'product-shape' : 'product-tooling';
}

// The bundled code-task template — the same file `REPO_WIRING` installs into code repos, resolved
// from the package (mirrors how manifest.mjs reads ../package.json). Used for a product-tooling PR, whose
// `.github/pull_request_template.md` is the ARTIFACT-REVIEW template (wrong shape for the code-task
// Product gate). Falls back to a minimal body that still carries every section the gate requires.
// `fallback` (a test seam) gives the minimal body, the one used when the bundled file cannot be read.
export function codeTaskTemplate(platform, { fallback = false } = {}) {
  const rel = platform === 'gitlab'
    ? '../skills/yad-pr-template/templates/gitlab/merge_request_templates/Default.md'
    : '../skills/yad-pr-template/templates/github/pull_request_template.md';
  try {
    if (fallback) throw new Error('fallback');
    return fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
  } catch {
    return [
      '## Summary', '',
      '## Impact & Risk',
      '- **Domains / repos touched:** <repo>',
      '- **Contract surface touched:** no',
      '- **Risk level:** low',
      `- **Rollback plan:** ${ROLLBACK}`,
      '',
      '## Checklist',
      '- [ ] Lint, build, and tests pass (build/test/lint gate)',
      '',
    ].join('\n');
  }
}

// The rollback plan every task PR/MR gets: one task (or a few of one story) per PR, so its merge is the unit to undo.
export const ROLLBACK = 'revert the commit that merged this pull request';

// The Conventional-Commits types, strongest first: a branch of several commits is titled by the strongest.
const TYPE_RANK = ['feat', 'fix', 'perf', 'refactor', 'docs', 'test', 'build', 'ci', 'chore', 'revert'];
const TYPE_PREFIX = /^([a-z]+)(\([^)]*\))?(!)?:\s*/i;
// A subject without its `type(scope)!:` prefix.
export const subjectText = (s) => String(s || '').replace(TYPE_PREFIX, '');
// One line of title text, with no trailing dot (the pr-title gate refuses one).
const titleText = (s) => String(s || '').split(/\r?\n/)[0].trim().replace(/[.\s]+$/, '');

// The Summary of a branch of several commits (#585): one bullet per subject, oldest first, no type prefix.
export function commitsSummary(subjects) {
  return subjects.map((s) => `- ${subjectText(s) || s}`).join('\n');
}

// The title of a branch of several commits (#585): the strongest type among them (with `!` when any commit is
// breaking), then the story's title, else the text of the first commit of that type — the change itself, not a
// later fix-up such as a lint fix. No scope: the commits may not share one.
// null when no commit has a known type — the caller keeps the last subject, as for one commit.
export function branchTitle(subjects, storyTitle) {
  let best = -1;
  let first = '';
  let breaking = false;
  for (const s of subjects) {
    const m = TYPE_PREFIX.exec(s);
    const at = m ? TYPE_RANK.indexOf(m[1].toLowerCase()) : -1;
    if (at < 0) continue;
    if (best < 0 || at < best) { best = at; first = s; }
    if (m[3]) breaking = true;
  }
  const text = titleText(storyTitle) || titleText(subjectText(first));
  return best < 0 || !text ? null : `${TYPE_RANK[best]}${breaking ? '!' : ''}: ${text}`;
}

// The story's own title, when its file in the Product has one: a `title:` in the frontmatter, else a `# ` heading.
// A story file with neither (the usual shape: it opens with `## Story`) gives null. Never throws: the PR is
// opened after the push, and a title is not worth stopping it for.
export function storyTitleFor(productRoot, task) {
  const m = /^ep-([a-z0-9-]+)-s(\d+)-t\d+$/i.exec(String(task || ''));
  if (!productRoot || !m) return null;
  const epic = `EP-${m[1].toLowerCase()}`;
  try {
    const text = fs.readFileSync(path.join(epicRoot(productRoot, epic), 'stories', `${epic}-S${m[2]}.md`), 'utf8');
    const fm = parseFrontmatter(text);
    if (typeof fm.title === 'string' && fm.title.trim()) return fm.title.trim();
    // A `# ` heading outside the frontmatter and outside fenced code (a shell comment is not a title).
    const h = /^#[ \t]+(.+)$/m.exec(text.replace(/^---\r?\n[\s\S]*?\r?\n---/, '').replace(/^(```|~~~)[\s\S]*?^\1/gm, ''));
    return h ? h[1].trim() : null;
  } catch { return null; }
}

export function templateBody(repoRoot, platform, { task, summary, risk, contract, domains, stage, preview }) {
  // product-tooling: the Product's own template is artifact-review — use the bundled code-task template so the
  // body matches the shape the Product `pr-template` gate demands for a non-review head.
  let base;
  if (stage === 'product-tooling') {
    base = codeTaskTemplate(platform);
  } else {
    const tplPath = platform === 'gitlab'
      ? path.join(repoRoot, '.gitlab/merge_request_templates/Default.md')
      : path.join(repoRoot, '.github/pull_request_template.md');
    base = exists(tplPath) ? fs.readFileSync(tplPath, 'utf8') : codeTaskTemplate(platform);
  }
  // The Spec line's placeholder is the STORY dir `specs/EP-<slug>-S0N/` (no `-T0N`), so the task
  // regex below never touches it — derive the story from the task (task minus its `-T0N` suffix).
  // A grouped PR's `task` lists its tasks (one story): the story is the first one's.
  const story = task ? task.split('`')[0].replace(/-T\d+$/i, '') : null;
  // Fill the obvious fields; leave the rest of the committed template intact for the author.
  // Function replacers (not string replacements) so a `$` in interpolated free text — a commit-derived
  // summary or a repo name — is inserted verbatim, never read as a `$1`/`$&` replacement token.
  // The Preview line first, while the template is the only text: the summary, inserted below, is
  // free text from the commit and may hold a `## Testing` of its own.
  let out = (preview != null ? withPreviewLine(base, preview) : base)
    .replace(/EP-<slug>-S0N-T0N/g, () => task || 'EP-<slug>-S0N-T0N')
    .replace(/specs\/EP-<slug>-S0N\//g, () => `specs/${story || 'EP-<slug>-S0N'}/`)
    .replace(/(\*\*Risk level:\*\*)\s*\w+/i, (_m, g1) => `${g1} ${risk}`)
    .replace(/(\*\*Contract surface touched:\*\*)\s*\w+/i, (_m, g1) => `${g1} ${contract ? 'yes' : 'no'}`)
    .replace(/(\*\*Domains \/ repos touched:\*\*).*/i, (_m, g1) => `${g1} ${domains || '<repo>'}`)
    // Only the `<…>` placeholder: a plan the team wrote, and a trailing `<!-- … -->` comment, stay as they are.
    .replace(/(\*\*Rollback plan:\*\*)[ \t]*<(?!!--)[^>\r\n]*>/i, (_m, g1) => `${g1} ${ROLLBACK}`);
  if (summary) {
    // Replace the "## Summary" heading + its optional guidance comment with the real summary.
    // `\r?\n` tolerates a CRLF-checked-out template (Windows core.autocrlf) so the fill never no-ops.
    out = out.replace(/(## Summary\r?\n)(?:<!--[\s\S]*?-->\r?\n)?/, (_m, g1) => `${g1}${summary}\n`);
  }
  return out;
}

// The PR/MR description with its Preview line set (#359), looked for only in the `## Testing` section
// (the Summary, taken from the commit, may hold a line of its own that reads the same): the template's
// `**Preview:**` line there, else a line added at the top of that section (a template committed before
// #359). A template with no `## Testing` is the team's own shape and is left as it is.
export function withPreviewLine(body, preview) {
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const head = /^## Testing[ \t]*\r?\n/m.exec(body);
  if (!head) return body;
  const start = head.index + head[0].length;
  const next = body.slice(start).search(/^## /m);
  const end = next < 0 ? body.length : start + next;
  const section = body.slice(start, end);
  const line = /^([-*][ \t]+)?(\*\*Preview:\*\*)[^\r\n]*/m;
  if (line.test(section)) return body.slice(0, start) + section.replace(line, (_m, b, g) => `${b || ''}${g} ${preview}`) + body.slice(end);
  const lead = /^(?:<!--[\s\S]*?-->[ \t]*\r?\n)?/.exec(section)[0];
  return `${body.slice(0, start)}${lead}- **Preview:** ${preview}${eol}${section.slice(lead.length)}${body.slice(end)}`;
}

// E66 — how many approvers this PR asks for, printed once it is open: the body's own level and contract
// answer (what `--risk` / `--contract-change` put there), and the risk map on the BASE branch — a change
// touching a `high` directory adds the high step. The largest step wins, so the map can raise what the
// body says and never lower it. The same sum `checks/risk-route.sh` prints from the PR body. Printed
// only, never written: the body keeps the author's level (the user's decision, 2026-09-18).
export function routeCount(repoRoot, baseBranch, opts = {}) {
  const map = baseChangeLevel(repoRoot, `origin/${baseBranch}`);
  const high = (map.dirs || []).filter((d) => d.level === 'high').map((d) => `${d.dir}${d.state === 'guessed' ? ' (guessed)' : ''}`);
  let riskStep = 0;
  let risk = 'normal';
  if (opts.risk === 'high' || high.length) { riskStep = 1; risk = 'high'; }
  if (opts.contractChange) { riskStep = 2; risk = 'contract'; }
  const rule = { base: 1, riskStep, needed: 1 + riskStep, risk };
  const lines = [];
  if (map.unknown) lines.push([info, `risk map not counted — ${map.unknown}; the count below is the body's alone`]);
  else if (map.noMap) lines.push([info, `risk map: none — ${map.noMap}`]);
  else if (high.length) lines.push([info, `risk map on ${map.base}: high — ${high.join(', ')}`]);
  // E67 — who can meet the ask a `high` directory makes: someone who has committed there in the last 30
  // days, from the BASE branch's history, this change's own authors left out. Reported, never enforced.
  if (high.length) {
    const hist = recentAuthorsFor(repoRoot, `origin/${baseBranch}`, { entries: map.entries, changed: map.changed });
    if (hist.unknown) lines.push([info, `who has worked there lately: not read — ${hist.unknown}`]);
    else if (hist.authors.length) {
      lines.push([hand, `this change asks for an approval from someone who has committed in ${high.join(', ')} in the last 30 days: ${hist.authors.map(personLabel).join(', ')}`]);
    } else lines.push([info, `nobody else has committed in ${high.join(', ')} in the last 30 days — ask anyone who knows it`]);
  }
  if (high.length && opts.risk !== 'high') lines.push([warn, `the body says Risk level: ${opts.risk || 'low'}, but the risk map on ${map.base} marks ${high.join(', ')} high — the larger counts`]);
  // E72 — the cap, SHOWN and never enforced here. The Build count never holds a merge: the platform's
  // branch protection does (Part 9), and the user decided (2026-09-21) that the Build half stays
  // reported even after E108 turns the Shape cap on. That is also E66's answer: CI runs the base branch's copy of the script
  // that counts (#426), but the workflow calling it comes from the PR — harmless only because nothing blocks on it.
  // `gateRuleEnforced` is called WITHOUT the cap on purpose, so the line keeps saying "advisory".
  const cap = gateCapFor(rule, opts.active);
  const capped = cap?.capped ? `, capped to ${cap.to} for ${cap.active} active ${peopleWord(cap.active)}` : '';
  lines.push([riskStep ? hand : info, `this PR asks for ${gateRuleSum(rule)}${capped}${gateRuleEnforced(rule)}; \`bash checks/risk-route.sh "<pr body>" ${map.base}\` prints the count without the cap`]);
  // E71 — how many people are around to meet that ask. `opts.active` is the Product-wide count the
  // CALLER already read: this function runs in a code repo, which has no Product of its own to read
  // (the E65 finding that keeps `checks/*.sh` out of this entirely), so it is handed the number or
  // nothing. `null` means no source could be read, which is never the same as "few people".
  if (opts.active !== undefined) {
    lines.push([info, opts.active === null
      ? 'active people: not counted — no cap applies; reported only, and an unreadable source is never read as few people'
      : `active people: ${opts.active} — caps the count at ${capLimit(opts.active)}; reported only, a Build merge is held by branch protection, not by this count`]);
  }
  return { rule, map, lines };
}

// E68 — a reviewer SUGGESTION, printed once the PR is open. Two separate hints, never merged: the people
// who have committed in the folders this change touches in the last 30 days (base branch, the change's
// own authors and robots left out), and what CODEOWNERS on the base lists for those files. It holds
// nothing, waives nothing and requests no one — E62 decided PRs request no reviewers, and a name here is
// a hint about who MAY know the code, never a claim about who owns it or who must approve. A git name
// and a CODEOWNERS login are joined only on exact evidence: a commit address that carries that login.
export const SUGGEST_SHOWN = 5;
// The host of a remote URL — `https://host/…`, `ssh://user@host:port/…` or scp-like `user@host:path` —
// lower-cased, or null.
export function remoteHost(url) {
  const u = String(url || '').trim();
  const m = u.match(/^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^/:]+)/i) || u.match(/^(?:[^@/]+@)?([^:/]+):(?!\/\/)/);
  return m ? m[1].toLowerCase() : null;
}
// A noreply login is a github.com or gitlab.com account. It is evidence for a CODEOWNERS `@name` only
// on that same public host: a self-managed GitLab or GitHub Enterprise keeps its own accounts, and
// one spelled the same may be someone else.
export const PUBLIC_HOST = { github: 'github.com', gitlab: 'gitlab.com' };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function suggestReviewers(repoRoot, baseBranch, platform, { remote } = {}) {
  const base = `origin/${baseBranch}`;
  const url = remote ?? run('git', ['remote', 'get-url', 'origin'], { cwd: repoRoot }).stdout;
  const sameHost = remoteHost(url) === PUBLIC_HOST[platform];
  const lines = [];
  const ch = changedSince(repoRoot, base);
  if (ch.unknown) return { lines: [[info, `reviewer suggestion: not read — ${ch.unknown}`]] };
  if (!ch.files.length) return { lines: [[info, `reviewer suggestion: none — this branch changes no file against ${base}`]] };

  const hist = suggestedAuthorsFor(repoRoot, base, { changed: ch.files });
  const where = hist.folders > 1 ? `the ${hist.folders} folders this change touches` : hist.folders === 1 ? 'the folder this change touches' : 'the folders this change touches';
  const cut = hist.skipped ? ` (${plural(hist.skipped, 'more folder')} not asked about — the list stops at ${hist.folders})` : '';
  const logins = new Set();
  if (hist.unknown) lines.push([info, `who has committed in ${where} lately: not read — ${hist.unknown}`]);
  else if (!hist.authors.length) lines.push([info, `nobody else has committed in ${where} in the last 30 days${cut}`]);
  else {
    // Only a login from THIS platform's noreply address is evidence for a CODEOWNERS `@name` here.
    for (const a of hist.authors) if (a.login && a.loginHost === platform && sameHost) logins.add(a.login);
    const shown = hist.authors.slice(0, SUGGEST_SHOWN).map((a) => `${personLabel(a)} — ${plural(a.commits, 'commit')}`);
    const more = hist.authors.length > SUGGEST_SHOWN ? `, and ${hist.authors.length - SUGGEST_SHOWN} more` : '';
    lines.push([hand, `may know this code — committed in ${where} in the last 30 days: ${shown.join(', ')}${more}${cut}`]);
  }

  const co = baseCodeowners(repoRoot, base, platform);
  let listed = false;
  if (co.unknown) lines.push([info, `CODEOWNERS: not read — ${co.unknown}`]);
  else if (co.none) lines.push([info, `CODEOWNERS: none — ${co.none}`]);
  else {
    const parsed = parseCodeowners(co.text, platform);
    const got = ownersFor(parsed, ch.files);
    // A file with no owner: no line matched it, the matching line names nobody, or a GitLab `!` line
    // excludes it — the same answer for a reviewer, so one count.
    const unmatched = got.unmatched ? `; ${got.unmatched} of ${plural(ch.files.length, 'touched file')} ${got.unmatched === 1 ? 'has' : 'have'} no owner there` : '';
    // A line this reader skipped could have been the last match for a file, so an answer built without it
    // may be wrong — and "nobody" most of all, since the skipped line may be the only one that matched.
    const skippedN = parsed.skipped.length ? plural(parsed.skipped.length, 'line') : '';
    if (!got.owners.length) {
      lines.push([info, skippedN
        ? `CODEOWNERS on ${base} (${co.path}) lists nobody this reader could match for the files this change touches; ${skippedN} could not be read, so this may be wrong`
        : `CODEOWNERS on ${base} (${co.path}) lists nobody for the files this change touches`]);
    } else {
      listed = true;
      const tag = { team: ' (a team)', group: ' (a group)', role: ' (a role)' };
      const shown = got.owners.slice(0, SUGGEST_SHOWN).map((o) => {
        // "the 30-day history", not "above": the person may be one of the `and N more` not shown.
        const also = (o.kind === 'user' || o.kind === 'name') && logins.has(o.text.slice(1)) ? ', also in the 30-day history' : '';
        const notes = [tag[o.kind]?.slice(2, -1), o.optional ? 'optional section' : '', also.slice(2)].filter(Boolean);
        return `${o.text}${notes.length ? ` (${notes.join(', ')})` : ''}`;
      });
      const more = got.owners.length > SUGGEST_SHOWN ? `, and ${got.owners.length - SUGGEST_SHOWN} more` : '';
      const gl = platform === 'gitlab' && got.owners.some((o) => o.kind === 'name') ? '; on GitLab an @name can be a person or a group' : '';
      const partial = skippedN ? `; ${skippedN} could not be read, so this list may be wrong` : '';
      lines.push([hand, `CODEOWNERS on ${base} (${co.path}) lists for the touched files: ${shown.join(', ')}${more}${unmatched}${partial} — a hint only: these files go stale, and yad does not check that anyone listed still works here${gl}`]);
    }
    for (const s of parsed.skipped.slice(0, 3)) lines.push([warn, `CODEOWNERS line ${s.line} not read — ${s.why}`]);
    if (parsed.skipped.length > 3) lines.push([warn, `CODEOWNERS: ${plural(parsed.skipped.length - 3, 'more line')} not read`]);
  }
  const both = listed && hist.authors?.length;
  lines.push([info, `a suggestion only — nobody was asked to review, and no name above is an owner or a required approver${both ? '; the same person can appear in both lists under two names (yad joins them only when a commit address carries the exact @login)' : ''}`]);
  return { lines };
}

// The repo a registry entry names, as `{ platform, host, repo }` (platform.mjs `repoTarget`), from its `git_url`;
// null when the entry names none yad may send. The runner names the repo this way on every platform call (R36, R38).
// Only an `https://` or `ssh://` URL on its default port, or the scp form (`[user@]host:path`), is read.
export function registryTarget(meta, platform = meta?.platform || detectPlatform(meta?.git_url || '')) {
  const url = typeof meta?.git_url === 'string' ? meta.git_url.trim() : '';
  if (!url || url.startsWith('-')) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    let u;
    try { u = new URL(url); } catch { return null; }
    if (u.protocol === 'https:') { if (u.port !== '') return null; } else if (u.protocol === 'ssh:') { if (u.port !== '' && u.port !== '22') return null; } else return null;
  } else if (!/^(?:[^@/\s]+@)?[^/:\s]+:(?!\/)\S+$/.test(url)) return null;
  return repoTarget({ platform, host: plainHost(hostFromGitUrl(url)), repo: repoPathFromGitUrl(url) });
}
const sameRepo = (a, b) => !!a && !!b && a.host.toLowerCase() === b.host.toLowerCase() && a.repo.toLowerCase() === b.repo.toLowerCase();
const firstLineOf = (s) => String(s || '').split('\n').find((l) => l.trim()) || 'no answer';
// A folder's git common dir, as a real path, or null.
const commonDir = (cwd) => {
  const r = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd });
  try { return r.ok && r.stdout ? fs.realpathSync(r.stdout) : null; } catch { return null; }
};

// The runner path's own inputs (EP-autopilot-run-S08 R36, Owner decision 17), checked before anything runs:
// `{ clone, branch, sha, labels }` — the runner clone's folder, the branch the runner pushed, the exact SHA it
// pushed there, and the labels the PR/MR is opened with (the `autopilot` label among them). The reason they are
// wrong, or null when they are right. `runnerPath: null`, or anything that is not a plain object, is refused.
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
function runnerInputsWrong(rp) {
  if (!isPlainObject(rp)) return 'the runner path takes { clone, branch, sha, labels }';
  if (typeof rp.clone !== 'string' || !path.isAbsolute(rp.clone) || CONTROL.test(rp.clone)) return 'the runner clone must be an absolute folder path';
  if (typeof rp.branch !== 'string' || !rp.branch || rp.branch.startsWith('-') || rp.branch.startsWith('refs/') || CONTROL.test(rp.branch)) return 'the branch is not a branch name';
  if (typeof rp.sha !== 'string' || !SHA.test(rp.sha)) return 'the SHA is not a full commit id';
  const bad = 'the labels must be a list of at most 10 different label names (1 to 50 characters, no comma, no control character, no leading -)';
  if (!Array.isArray(rp.labels) || rp.labels.length > 10) return bad;
  // A plain loop: `every` skips the holes of a sparse list.
  const seen = new Set();
  for (let i = 0; i < rp.labels.length; i++) {
    if (!Object.hasOwn(rp.labels, i) || !labelNameOk(rp.labels[i]) || seen.has(rp.labels[i].toLowerCase())) return bad;
    seen.add(rp.labels[i].toLowerCase());
  }
  if (!seen.has(AUTOPILOT_LABEL)) return `the labels must hold the ${AUTOPILOT_LABEL} label`;
  return null;
}

// `yad open-pr`. With `opts.runnerPath` it is the runner's own path (EP-autopilot-run-S08 R36, Owner decision
// 17): the runner already pushed the exact SHA, and starting `yad auto run` is the owner's approval, so this path
// pushes nothing, reads no dial, prints nothing, leaves `process.exitCode` alone, opens the PR/MR with
// `runnerPath.labels` and names the repo from the registry. It answers on every path: `{ ok: true, url, pr, … }`
// or `{ ok: false, code, reason, hint }`. It is reached only in process: no flag of `yad open-pr` sets it.
// Without it, every line, push and exit is the same as before.
export async function runOpenPr(root, opts = {}) {
  if (opts.runnerPath === undefined) return openPr(root, opts, null);
  const wrong = runnerInputsWrong(opts.runnerPath);
  if (wrong) return { ok: false, code: 'YAD-STATE-009', reason: wrong, hint: null };
  const rp = { clone: opts.runnerPath.clone, branch: opts.runnerPath.branch, sha: opts.runnerPath.sha, labels: [...opts.runnerPath.labels] };
  try {
    return await quietly(() => openPr(root, opts, rp));
  } catch (e) {
    return { ok: false, code: e?.code || null, reason: e?.message || String(e), hint: e?.hint || null };
  }
}

async function openPr(root, opts, rp) {
  log(c.bold('\nyad open-pr'));
  // A refusal: said and exit 1, as always; on the runner path, thrown for `runOpenPr` to answer with.
  const refuse = (message, hint = null) => {
    if (rp) throw err('YAD-STATE-009', message, hint);
    fail(message);
    process.exitCode = 1;
  };
  if (rp && opts.via != null) throw err('YAD-STATE-009', 'the runner path takes no --via', 'leave via out: the runner path is its own');
  const via = rp ? 'runner' : opts.via == null ? 'human' : opts.via;
  if (!rp && !['auto', 'human'].includes(via)) throw err('YAD-STATE-009', `--via must be auto or human (got '${via}')`, '--via auto opens it on the standing approval (`yad dial open-pr`)');
  if (rp && !opts.repo) throw err('YAD-STATE-009', 'the runner path needs the repo\'s registry name', 'pass repo: <name in .sdlc/repos.json>');
  // The code repo, judged first (E125): a registered entry yad runs no git in is refused, never swapped for
  // the folder this runs in.
  // The runner path takes only a repo the registry holds (strict): never the folder this runs in.
  const rr = codeRepoFor(root, opts, { strict: !!rp });
  if (rr.error) { refuse(rr.error); return; }
  const { meta } = rr;
  // The runner path works in the runner clone, never in the registered checkout (R18).
  const repoRoot = rp ? rp.clone : rr.repoRoot;
  if (!exists(path.join(repoRoot, '.git'))) { refuse(`not a git repo: ${repoRoot}`); return; }
  // `opts.git` (the runner path only, a test seam) replaces the git calls that ask about the remote.
  const gitRemote = (rp && opts.git) || run;

  const remote = gitRemote('git', ['remote', 'get-url', 'origin'], { cwd: repoRoot }).stdout;
  // The runner path reads the platform from the registry alone, never from the clone's remote.
  const regPlatform = rp ? meta.platform || detectPlatform(meta.git_url || '') : null;
  if (rp && opts.platform && opts.platform !== regPlatform) throw err('YAD-STATE-009', `--platform ${opts.platform} is not the registry's platform for ${opts.repo} (${regPlatform || 'none'})`);
  const platform = rp ? regPlatform : opts.platform || meta?.platform || detectPlatform(remote);
  if (!platform) { refuse('could not detect platform (github/gitlab) — pass --platform'); return; }
  // The repo every platform call names on the runner path: the registry's, never the clone's remote.
  const target = rp ? registryTarget(meta, platform) : null;
  const repoArg = rp ? repoFlag(target) : null;
  if (rp && !repoArg) throw err('YAD-STATE-009', `the registry entry of ${opts.repo} has no git_url that names a repo on a plain host (https or ssh on its default port, or host:path)`, 'set its git_url in .sdlc/repos.json');

  const branch = rp ? rp.branch : run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoRoot }).stdout;
  if (rp) {
    // The clone is its own: not the registered checkout, nor a worktree of it (they share hooks and settings).
    const mine = commonDir(repoRoot);
    if (!mine || mine === commonDir(rr.repoRoot)) throw err('YAD-STATE-009', 'the runner clone is the registered checkout (or shares its git folder)', 'open it from the runner clone, which no session touches');
    // Its origin is the registry's repo.
    const origin = repoTarget({ platform, host: plainHost(hostFromGitUrl(remote)), repo: repoPathFromGitUrl(remote) });
    if (!sameRepo(origin, target)) throw err('YAD-STATE-009', `the runner clone's origin is not ${target.host}/${target.repo}, the repo the registry names`);
    // `refs/heads/<branch>`: a name such as `@{-1}` is refused, not read as another branch.
    if (!run('git', ['check-ref-format', `refs/heads/${branch}`], { cwd: repoRoot }).ok) throw err('YAD-STATE-009', 'the branch is not a branch name');
    // Every commit read below is read from HEAD: it must be the SHA the runner pushed.
    const head = run('git', ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { cwd: repoRoot }).stdout;
    if (head !== rp.sha) throw err('YAD-STATE-009', `the runner clone is at ${head || 'no commit'}, not at the pushed SHA ${rp.sha}`, 'check out the pushed SHA in the runner clone first');
  }
  const stage = detectStage(root, repoRoot, branch, meta);
  // Before the Product review hand-off below, which pushes: --via auto never pushes what it refuses.
  if ((via === 'auto' || rp) && stage !== 'code-repo') throw err('YAD-STATE-009', `only a task PR/MR in a code repo is opened with ${rp ? 'the runner path' : '--via auto'}`, 'a Product review or tooling PR is opened by a person');

  // product-shape: this is a Shape artifact-review PR (review/EP-*/<artifact> head on the Product). The
  // artifact-review title, body, and ledger bookkeeping all live in `yad gate open` — delegate to it
  // rather than emit the code-task shape (which the Product gate would reject). Push first (gateOpen does
  // not push), then hand off; any --title/--message is dropped (gateOpen sets `review: …`).
  if (stage === 'product-shape') {
    const parsed = parseReviewBranch(branch);
    if (!parsed) { fail(`could not parse review branch '${branch}' (expected review/EP-<slug>/<artifact>)`); process.exitCode = 1; return; }
    // E44: the review carries what was FOLDED. A step file changed since then is not on this branch.
    const unfolded = unfoldedPaths(repoRoot, parsed.epic, parsed.base);
    if (unfolded.length) {
      warn(`not folded, so not in this review: ${unfolded.join(', ')}`);
      hand(`fold them first: yad fold ${parsed.epic} ${authorStepOf(parsed.base)}${/^stories-S\d+$/i.test(parsed.base) ? ' (it folds every changed story)' : ''}`);
    }
    info(`pushing ${branch} …`);
    const fpush = run('git', ['push', '-u', 'origin', branch], { cwd: repoRoot });
    if (!fpush.ok) { fail(`git push failed — ${fpush.stderr.split('\n')[0] || 'unknown'}`); process.exitCode = 1; return; }
    // Pass the branch we just pushed as the head so gateOpen opens the PR against it (its own
    // recompute would collapse a per-story base). gateOpen signals failure by returning no url —
    // mirror open-pr's own error contract so `ship` sees the non-zero exit and never reports success.
    // (On a platform-less Product gateOpen marks the step in_review locally and returns no url; open-pr's
    // job is to open a PR, so "no PR opened" is a non-zero outcome here, unlike `yad gate open`.)
    // With --json, the review also carries gateOpen's `inbox` (one `review` message, its key naming this branch's
    // base), looked for from `cwd`, as for `yad gate open --json` (EP-inbox-open-pr-keys contract, `open-pr` row).
    // On this path `cwd` (the checkout's top) is the Product itself, as gateOpen's own fallback; it is passed so
    // the two commands stay wired alike.
    const res = await gateOpen(root, { epic: parsed.epic, artifact: artifactFromBase(parsed.base), head: branch, json: !!opts.json, cwd: opts.cwd ?? null });
    if (!res?.url) process.exitCode = 1;
    return res;
  }

  // `--via auto` (#356): opened on the project's standing approval, without asking. Everything it needs is
  // checked HERE, before the push, so a refusal leaves no pushed branch behind.
  // The runner path checks the same branch and tasks, and reads no dial.
  let auto = null;
  if (via === 'auto' || rp) {
    const productRoot = opts.product || (exists(productConfigPath(root)) ? root : null);
    if (!productRoot) throw err('YAD-STATE-009', 'no Product found, so the open-pr dial and the lane cannot be read', 'run it from a repo inside the workspace, or pass --product <folder>');
    if (!meta?.name) throw err('YAD-STATE-009', `${repoRoot} is not a repo the Product registers, so it has no lane`, 'register it with `yad repo add`, or ask a person to open the PR/MR');
    const drift = productDriftError(productRoot);
    if (drift) throw drift;
    // The task the branch carries: of every reading of its name, the ones that are stories of this Product
    // (`branchTasks`). Exactly one: the branch is what is pushed, so a branch carrying two tasks, or none, is
    // refused, and a --task only confirms the one it carries — it never names a task the branch does not.
    const carried = branchTasks(productRoot, branch);
    if (carried.length > 1) throw err('YAD-STATE-009', `${branch} carries more than one task: ${carried.map((x) => `${x.story}-${x.task}`).join(', ')}`, 'open it from a branch that carries one task; a person opens this one');
    const m = opts.task ? String(opts.task).toLowerCase().match(/^ep-([a-z0-9-]+)-s(\d+)-t(\d+)$/) : null;
    if (opts.task && !m) throw err('YAD-STATE-009', `--task must be a task id such as EP-<slug>-S01-T01 (got '${opts.task}')`, '--task EP-<slug>-S<n>-T<n>');
    if (!carried.length) throw err('YAD-STATE-009', `${branch} carries no task of this Product (expected …EP-<slug>-S<n>-T<n>…, a story that exists)`, 'open it from the task\'s branch; a person opens any other PR/MR');
    const pick = carried[0];
    if (m && `EP-${m[1]}-S${m[2]}-T${m[3]}` !== `${pick.story}-${pick.task}`) {
      throw err('YAD-STATE-009', `--task ${opts.task} is not the task ${branch} carries (${pick.story}-${pick.task})`, 'drop --task, or switch to that task\'s branch');
    }
    const { story, task: taskId } = pick;
    // Checked once the base is known, still before the push: a grouped PR's tasks are read from its commits.
    auto = { productRoot, story, task: taskId, repo: meta.name };
  }

  // The Product's default_branch, which only applies when the PR targets the Product ITSELF
  // (a product-tooling branch) — for a connected code repo the Product's trunk belongs to a different repo and
  // must never leak in. Resolved AFTER the product-shape hand-off above, which delegates its own base to
  // `yad gate open`: resolving before it would spend a platform round-trip and print a base that the
  // delegated path then ignores.
  const productConfig = readJSON(productConfigPath(root), {});

  // Resolve the base rather than assume it (#168). Hardcoding 'main' mis-based every PR on a repo
  // whose trunk is something else — and CodeRabbit decides auto-review eligibility from the base at
  // PR-OPEN time, so those PRs silently got no AI first pass at all.
  // The runner path asks no platform for the base: that call would name no repo (R36). So its base is a --base
  // or the registry's default_branch, and the remote's own default is not asked for the warning below.
  if (rp && !opts.base && !meta?.default_branch) throw err('YAD-STATE-009', `the registry entry of ${opts.repo} has no default_branch, so the base is not known without asking the platform`, 'set its default_branch in .sdlc/repos.json');
  const { base: baseBranch, source: baseSource, platformDefault } = resolveBaseBranch(platform, {
    cwd: repoRoot, explicit: opts.base, meta, productConfig: stage === 'code-repo' ? null : productConfig, runner: opts.runner, ...(rp ? { probe: false } : {}),
  });
  if (branch === baseBranch) { refuse(`on ${baseBranch} — switch to your task branch first`); return; }
  info(`base ${baseBranch} ${c.dim(`(from ${baseSource})`)}`);
  // A base that is not the remote's default is legitimate (stacked PRs, release branches) but it costs
  // the AI first pass, invisibly and irreversibly — so it is never silent. The REMEDY depends on where
  // the base came from: telling someone to override a `default_branch` they deliberately configured
  // would mean contradicting their own committed config on every PR, forever.
  if (platformDefault && platformDefault !== baseBranch) {
    warn(`base '${baseBranch}' is not the repo default '${platformDefault}' — CodeRabbit skips auto-review on a non-default base unless .coderabbit.yaml lists it under reviews.base_branches, and retargeting later does NOT undo the skip`);
    if (baseSource === 'registry' || baseSource === 'product') {
      hand(`the configured default_branch (${baseSource === 'product' ? settingsEditHint(root) : '.sdlc/repos.json'}) disagrees with the platform — reconcile them, or allow '${baseBranch}' in .coderabbit.yaml`);
    } else {
      hand(`open against '${platformDefault}' (or pass --base ${platformDefault}) unless you meant to stack this PR`);
    }
  }

  // The tasks this PR carries (#350): the `Task:` lines of its commits, as spec-link reads them. More than one
  // makes it a grouped PR — several small tasks of one story — which its body lists, and whose size is warned
  // about over the Product's `group_limit`.
  const baseRef = `origin/${baseBranch}`;
  // Fetched first: a stale origin/<base> would count tasks merged since then as this PR's.
  const fetched = run('git', ['fetch', '--quiet', 'origin', `+refs/heads/${baseBranch}:refs/remotes/${baseRef}`], { cwd: repoRoot }).ok;
  if (!fetched && auto) throw err('YAD-STATE-009', `could not fetch ${baseBranch} from origin, so the tasks ${branch} carries are not known`, 'check the network and your login, then run this again');
  if (!fetched) warn(`could not fetch ${baseBranch} from origin — the tasks this PR carries are read against the last fetched ${baseRef}, and the title and Summary come from the last commit only`);
  const haveBase = run('git', ['rev-parse', '--verify', '--quiet', `${baseRef}^{commit}`], { cwd: repoRoot }).ok;
  // A base nobody chose (the platform's default, origin/HEAD, or 'main') may not be where this branch was
  // cut from (#450): then the range below holds another branch's commits. Stop before anything is pushed.
  // A --base, or a default_branch someone set in repos.json or the Product settings, is trusted as it is.
  if (haveBase && !['flag', 'registry', 'product'].includes(baseSource)) {
    const fork = forkBranch(repoRoot, { base: baseBranch, head: branch });
    if (fork?.skipped) info(`origin has ${fork.skipped} branches, so yad did not check which one ${branch} was cut from — pass --base if it is not ${baseBranch}`);
    else if (fork) {
      const why = forkBranchWords(fork, baseBranch);
      if (auto) throw err('YAD-STATE-009', why, 'a person picks the base and opens it with --base <branch>');
      fail(why);
      if (meta?.name) hand(`if tasks in ${meta.name} always go to one branch, set its default_branch in .sdlc/repos.json`);
      process.exitCode = 1;
      return;
    }
  }
  const commitIds = haveBase ? rangeTasks(repoRoot, `${baseRef}..HEAD`) : null;
  let groupIds = null;
  if (auto) {
    // Every task the PR carries must be the branch's story, and each one's checks must have passed.
    if (!commitIds) throw err('YAD-STATE-009', `could not read the commits of ${branch} against ${baseRef}, so the tasks it carries are not known`, `fetch it (git fetch origin ${baseBranch}), then run this again`);
    const own = `${auto.story}-${auto.task}`;
    const ids = [...new Set([own, ...commitIds])];
    const strangers = ids.filter((t) => t.replace(/-T\d+$/, '') !== auto.story);
    if (strangers.length) throw err('YAD-STATE-009', `${branch} carries tasks of another story: ${strangers.join(', ')}`, 'a grouped PR/MR holds small tasks of ONE story; a person opens this one');
    const tasks = ids.map((t) => t.slice(auto.story.length + 1));
    // The dial and the lane's checks are read on --via auto only: the runner path is opened on the start of
    // the run, and the runner closed the checks itself.
    Object.assign(auto, { tasks, ...(rp ? {} : autoOpenCheck(auto.productRoot, { story: auto.story, tasks, repo: auto.repo })) });
    if (ids.length > 1) groupIds = ids;
    if (!rp) info(`opened on the standing approval: the checks of ${ids.join(', ')} passed, and the open-pr dial is auto`);
  } else if (commitIds && commitIds.length > 1) {
    // The branch's own task first, so the body's Spec path is its story, not the newest commit's (#450).
    const own = (branchTaskId(branch) || '').toLowerCase();
    const at = commitIds.findIndex((t) => t.toLowerCase() === own);
    groupIds = at > 0 ? [commitIds[at], ...commitIds.filter((_t, i) => i !== at)] : commitIds;
  }
  // What the runner path would have warned about, in its answer (it prints nothing).
  const notes = [];
  if (groupIds) {
    info(`a grouped PR/MR: ${groupIds.join(', ')}`);
    const settings = readJSON(productConfigPath(opts.product || root), {}) || {};
    for (const line of groupWarnings(repoRoot, baseRef, groupIds, settings)) { if (rp) notes.push(line); else warn(line); }
  }

  // Push the branch (sets upstream) using the user's own auth. Abort on failure — creating a PR for a
  // branch that is not on the remote just fails with a more confusing error. Never on the runner path: the
  // runner pushed the exact SHA itself (R18).
  if (!rp) {
    info(`pushing ${branch} …`);
    const push = run('git', ['push', '-u', 'origin', branch], { cwd: repoRoot });
    if (!push.ok) { fail(`git push failed — ${push.stderr.split('\n')[0] || 'unknown'}`); process.exitCode = 1; return; }
  }

  // Under --via auto, the task it was checked for, written the canonical way; a grouped PR's body lists
  // every task it carries.
  const task = auto ? `${auto.story}-${auto.task}` : opts.task || taskFromBranch(branch);
  const bodyTask = groupIds ? groupIds.join('`, `') : task;
  // The branch's own commits, oldest first (#585): read against the base, so only when the base is known
  // and fresh — a stale base would hold commits merged since, and a teammate's could name this PR.
  const subjects = haveBase && fetched
    ? run('git', ['log', '--reverse', '--no-merges', '--format=%s', `${baseRef}..HEAD`], { cwd: repoRoot }).stdout.split('\n').filter(Boolean)
    : [];
  const many = subjects.length > 1;
  // One commit of its own: that commit, even under a merge of the base (never "Merge branch …"). Else the tip.
  const tip = subjects.length === 1 ? ['--no-merges', `${baseRef}..HEAD`] : [];
  const subject = run('git', ['log', '-1', '--format=%s', ...tip], { cwd: repoRoot }).stdout;
  // One commit: its subject. Several: the strongest type and the story's title (else that type's first subject). --title wins.
  const title = opts.title
    || (many && branchTitle(subjects, storyTitleFor(auto?.productRoot || opts.product || root, task)))
    || subject || `task ${task || branch}`;
  // Summary of one commit = its subject (Conventional-Commits "type:" prefix stripped) + body paragraphs,
  // dropping the Task / Contract-Change / Co-Authored-By trailer lines. `run().stdout` is trimmed
  // but keeps internal newlines, so a multi-line body survives. Several commits: one bullet per subject,
  // and no body — the last commit's body would read as the whole branch's.
  const bodyText = many ? '' : run('git', ['log', '-1', '--format=%b', ...tip], { cwd: repoRoot }).stdout
    .split('\n')
    .filter((l) => !/^(Task|Contract-Change|Co-Authored-By):/i.test(l.trim()))
    .join('\n')
    .trim();
  const summary = (many ? commitsSummary(subjects) : [subjectText(subject), bodyText].filter(Boolean).join('\n\n')) || undefined;
  // The Preview line (#359), on a code task only: the repo's pattern filled now, or a note. A pattern
  // that needs the PR number is filled once the PR exists (below).
  const pp = stage === 'code-repo' ? previewPattern(meta) : {};
  const preview = stage === 'code-repo' ? previewLine(meta, { branch }) : undefined;
  if (pp.problems) {
    const line = `this repo's preview_url pattern cannot be used: it ${pp.problems.join('; ')} — set it again with \`yad repo preview <repo> <pattern>\``;
    if (rp) notes.push(line); else warn(line);
  }
  const bodyOpts = { task: bodyTask, summary, risk: opts.risk || 'low', contract: !!opts.contractChange, domains: meta?.name, stage };
  const body = templateBody(repoRoot, platform, { ...bodyOpts, preview });
  // The title and body come from commits and the clone's template, which a session may have written. `prActor`
  // trusts the description of a PR by a trusted author, so a yad-autopilot marker there would be read as the
  // runner's own (a forged actor, or one that hides the real marker): the runner path opens no such PR.
  if (rp && (holdsMarker(title) || holdsMarker(body))) throw err('YAD-STATE-009', 'the PR/MR title or body holds a yad-autopilot marker (from a commit or the PR template), which only the runner may post', 'take the <!-- yad-autopilot… --> comment out of the commit or the template');
  // The branch on the remote is the SHA the runner pushed, checked last before the PR/MR exists.
  if (rp) {
    const ls = gitRemote('git', ['ls-remote', 'origin', `refs/heads/${branch}`], { cwd: repoRoot });
    const at = ls.ok ? ls.stdout.split('\n').filter(Boolean).map((l) => l.split('\t')) : null;
    if (!at || at.length !== 1 || at[0][1] !== `refs/heads/${branch}` || at[0][0] !== rp.sha) {
      throw err('YAD-STATE-009', ls.ok ? `${branch} on origin is not at the pushed SHA ${rp.sha}` : `could not read ${branch} on origin — ${firstLineOf(ls.stderr)}`, 'push the SHA to the branch, then open it');
    }
  }

  // Assignee = the committer: `@me` on GitHub (buildPrArgs sends it when no assignee is named, and `gh`
  // resolves it on the repo's own host), the login `glab` reports on GitLab. No reviewers are requested (E62): the roster that named them is gone. The team requests them
  // on the PR; E68 prints a suggestion from history and CODEOWNERS below, and requests no one.
  // On the runner path the login is asked of the registry's host, never of whatever the clone's remote says
  // (through `opts.runner` when one is given, as the base read is).
  const committer = platform === 'gitlab' ? platformLogin(repoRoot, platform, rp ? { host: target.host, ...(opts.runner ? { runner: opts.runner } : {}) } : {}) : null;
  const assignees = committer ? [committer] : [];

  // `creator` is injectable (mirrors gateOpen's) so a test can assert the base that reaches the
  // platform CLI without shelling out to gh/glab.
  const creator = opts.creator || createPr;
  // The runner path adds its labels and names the repo; the object is otherwise the one it always was.
  const r = creator(platform, { title, body, base: baseBranch, head: branch, assignees, cwd: repoRoot, ...(rp ? { labels: rp.labels, repo: repoArg } : {}) });
  if (!r.ok) { refuse(`could not open PR/MR — ${r.reason || 'unknown'}`); return; }
  ok(`opened ${r.url}`);
  // On the runner path the PR/MR is open from here on: nothing after this may lose its address.
  if (rp) {
    const pr = Number(prNumberFromUrl(r.url)) || null;
    try {
      if (!pr) notes.push(`the PR/MR is open, but its number could not be read from ${r.url}`);
      const filled = previewEdit();
      if (holdsMarker(filled)) notes.push('the Preview line was not filled: the filled body would hold a yad-autopilot marker');
      else if (filled != null) previewSend(filled);
    } catch (e) {
      notes.push(`the PR/MR is open, but what follows it failed: ${e?.message || e}`);
    }
    // `tasks` is every task the PR carries, as full ids; `taskIds` the same as `T01`, for recordAutoOpen.
    const tasks = groupIds || [task];
    return {
      ok: true, url: r.url, pr, platform, stage, base: baseBranch, baseSource, branch, sha: rp.sha,
      title, repo: meta.name, story: auto.story, task, tasks, taskIds: tasks.map((t) => t.slice(auto.story.length + 1)), labels: rp.labels, via, notes,
    };
  }
  previewSend(previewEdit());
  // A {pr} pattern can only be filled now the PR has a number: the description is edited once. The PR
  // is open whatever happens here — a failed edit is said, never a failure. `previewEdit` gives the body to
  // send (null for none); `previewSend` sends it.
  function previewEdit() {
    const pat = pp.pattern || null;
    if (!pat || !needs(pat, 'pr')) return null;
    const n = Number(prNumberFromUrl(r.url)) || null;
    const url = n ? fillPattern(pat, { pr: n, branch, repo: meta?.name }) : null;
    // The same body, built again with the address: only the Preview line can differ.
    const filled = url ? templateBody(repoRoot, platform, { ...bodyOpts, preview: `<${url}>` }) : null;
    if (url && filled === body) { info(`this repo's PR/MR template has no ## Testing section, so the preview address was not written: ${url}`); return null; }
    if (url) return filled;
    const line = 'the PR/MR is open, but its number could not be read from the URL, so the Preview line was left unfilled (`yad review context --pr <n>` gives the address)';
    if (rp) notes.push(line); else warn(line);
    return null;
  }
  function previewSend(filled) {
    if (filled == null) return;
    const n = Number(prNumberFromUrl(r.url)) || null;
    const url = fillPattern(pp.pattern, { pr: n, branch, repo: meta?.name });
    const edit = (opts.editBody || editPrBody)(platform, n, filled, { cwd: repoRoot, ...(rp ? { repo: repoArg } : {}) });
    if (edit?.ok) { ok(`preview ${url}`); return; }
    const line = `the PR/MR is open, but its Preview line could not be filled (${String(edit?.reason || 'unknown').split('\n')[0]}) — the preview should be at ${url}`;
    if (rp) notes.push(line); else warn(line);
  }
  if (auto) {
    // The PR is open whatever happens next: a record that cannot be written is said, never a failure.
    try {
      recordAutoOpen(auto.file, { story: auto.story, repo: auto.repo, tasks: auto.tasks, runs: auto.runs, pr: Number(prNumberFromUrl(r.url)) || null, url: r.url, run: auto.run, by: recordActor(auto.productRoot), date: opts.today || new Date().toISOString().slice(0, 10) });
      hand('recorded on the lane; commit it from the Product with `yad checkpoint --push`');
    } catch (e) {
      warn(`the PR/MR is open, but it could not be recorded on the lane: ${e.message}`);
    }
  }
  hand('no reviewers were requested — ask them on the PR itself');
  // The Product-wide active count (E71), read ONCE here and handed down: `routeCount` works inside a
  // code repo and must not go looking for a Product itself.
  //
  // ONLY WHEN `root` REALLY IS A PRODUCT. `root` is the working directory, and running this command
  // from inside the code repo is a supported path — `detectStage` returns `code-repo` for exactly that
  // case. Counting from there would have walked the CODE REPO's history and reported its committers as
  // the whole team: no `epics/` (so no ledger and no `unknown`), no `.sdlc/repos.json` (which is a
  // readable "no connected repos"), and one git log that works — a confident, smaller, wrong number,
  // feeding the number E72 caps with. `null` is the honest answer there: we are not standing in a
  // Product, so we did not count.
  const active = (() => {
    // Only the `code-repo` stage prints it (`routeCount`, below). On a `product-tooling` PR this would
    // otherwise walk the Product and every connected repo's history and throw the answer away.
    if (stage !== 'code-repo') return null;
    if (!exists(productConfigPath(root))) return null;
    // `readJSON`, not `readJSONStrict`, and that is not the degradation cli/people.mjs warns about:
    // losing the roster's name -> login table only stops OLDER records being joined to a login, so a
    // person lands on two rows instead of one. That over-counts, the safe direction here. The count
    // itself still refuses on every source it cannot read.
    try { return activePeople(root, { aliases: legacyLogins(readJSON(productConfigPath(root), null)) }).capacity.active; } catch { return null; }
  })();
  const count = stage === 'code-repo' ? routeCount(repoRoot, baseBranch, { ...opts, active }) : null;
  if (count) for (const [say, line] of count.lines) say(line);
  else if (opts.risk === 'high' || opts.contractChange) hand('high risk / contract surface — run `bash checks/risk-route.sh "<pr body>"` to see how many approvers it asks for');
  if (stage === 'code-repo') for (const [say, line] of suggestReviewers(repoRoot, baseBranch, platform, { remote }).lines) say(line);
  // The --json answer (E1). The count and the reviewer suggestion are said in prose, and a warning among
  // them reaches `warnings`; nothing here is a request — no reviewer is ever asked for (E62).
  return { url: r.url, platform, stage, base: baseBranch, baseSource, branch, title, task: task || null, tasks: groupIds || null, via };
}
