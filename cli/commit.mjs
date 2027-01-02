// `yad commit` — commit by the SDLC conventions (CONTRIBUTING.md / config.yaml build).
// Subject is Conventional Commits; trailers are emitted in the fixed order
// Task -> Contract-Change -> Autopilot-Run -> Ledger-Override -> Co-Authored-By (Autopilot-Run is the runner's,
// set in process only, and never with Ledger-Override). The human git author OWNS the commit;
// the AI is only a co-author (flagged with --ai, or `none` for human-only). An atomic-commit guard keeps diffs small.
// An explicit --task id is validated against the spec-link gate contract (<story>-T<NN>) so a
// malformed trailer fails locally rather than after a push.
//
// `--manual --reason` (E49) is the door past the Product's local ledger hook (E48): the commit runs with
// the hook's skip switch, and the reason is recorded as a `Ledger-Override:` trailer so the reviewer —
// and the CI `ledger-guard` check, which quotes it — can see why. It opens this machine's hook and
// nothing more: CI still fails the commit, because anyone can type a trailer.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { c, log, ok, info, warn, fail, run, exists, copyFile, quietly, stripAnsi } from './lib.mjs';
import {
  COMMIT_TYPES, AI_COAUTHORS, ATOMIC_FILE_LIMIT, SPEC_LINK_EXEMPT_TYPES,
  TASK_TRAILER, CONTRACT_CHANGE_TRAILER, AUTOPILOT_RUN_TRAILER, LEDGER_OVERRIDE_TRAILER, COAUTHOR_TRAILER, TASK_ID_RE,
  productConfigPath,
} from './manifest.mjs';
import { OWNING_COMMIT_ENV, stagedLedgerHits } from './hook.mjs';
import { runIdOk } from './auto/record.mjs';

// PURE — unit tested directly. Build the full commit message text.
export function buildCommitMessage({ type, subject, task, contractChange = false, ai = 'none', body = '', override = null, autopilotRun = null }) {
  if (!COMMIT_TYPES.includes(type)) throw new Error(`invalid commit type "${type}" (one of: ${COMMIT_TYPES.join(', ')})`);
  if (!subject || !subject.trim()) throw new Error('commit subject is required');
  if (!(ai in AI_COAUTHORS)) throw new Error(`unknown --ai "${ai}" (one of: ${Object.keys(AI_COAUTHORS).join(', ')})`);
  if (/\.$/.test(subject.trim())) throw new Error('subject must not end with a period');
  // A malformed task id (e.g. a bare story `EP-x-S01` with no -T<NN>) commits fine locally but
  // then fails the spec-link CI gate — forcing a history rewrite + force-push. Reject it here so
  // it never enters a trailer. A branch-derived id (taskFromBranch, which matches without case) is
  // validated the same way, so `feat/EP-Demo-S01-T01` is caught here too, as spec-link would.
  if (task && !TASK_ID_RE.test(task)) {
    throw new Error(`invalid --task "${task}" (expected EP-<slug>-S<n>-T<NN> with a lowercase slug, e.g. EP-x-S01-T02) — the spec-link CI gate would reject it`);
  }

  // A trailer is one line: a newline in the reason would end it early and start a line git reads as
  // body text or as a trailer of its own.
  if (override !== null && (typeof override !== 'string' || !override.trim() || /[\r\n]/.test(override))) {
    throw new Error('--reason must be one non-empty line (it becomes the Ledger-Override trailer)');
  }

  // The runner's run id (EP-autopilot-run-S04, R9): a run id, or no trailer. The runner never commits past the
  // ledger hook, which is a person's door (Owner decision 4), so the two never come together.
  if (autopilotRun !== null && !runIdOk(autopilotRun)) throw new Error('autopilotRun must be a run id (it becomes the Autopilot-Run trailer)');
  if (autopilotRun !== null && override !== null) throw new Error('an Autopilot-Run commit cannot also be a Ledger-Override (--manual is a person\'s act)');

  const trailers = [];
  if (task) trailers.push(`${TASK_TRAILER}: ${task}`);
  if (contractChange) trailers.push(`${CONTRACT_CHANGE_TRAILER}: yes`);
  if (autopilotRun !== null) trailers.push(`${AUTOPILOT_RUN_TRAILER}: ${autopilotRun}`);
  if (override !== null) trailers.push(`${LEDGER_OVERRIDE_TRAILER}: ${override.trim()}`);
  const co = AI_COAUTHORS[ai];
  if (co) trailers.push(`${COAUTHOR_TRAILER}: ${co.name} <${co.email}>`);

  const parts = [`${type}: ${subject.trim()}`];
  if (body?.trim()) parts.push('', body.trim());
  if (trailers.length) parts.push('', trailers.join('\n'));
  return parts.join('\n');
}

// feat/EP-checkout-S01-T01-create-order -> EP-checkout-S01-T01
export function taskFromBranch(branch = '') {
  const m = branch.match(/(.+-S\d+-T\d+)(?:-|$)/i);
  return m ? m[1].replace(/^[a-z]+\//i, '') : null;
}

// `quiet` (EP-autopilot-run-S08, R29) is the runner's, in process: nothing is printed, no exit code is set, and
// every check still runs. Every path then answers `{committed, commit, reason}`: `reason` is why nothing was
// committed (the line a person would have read), or null when it committed. Without `quiet`, the answers and
// the output are as before. Only `quiet: true` itself is quiet.
// The mute is the whole process's (lib.mjs counts it), for as long as the call runs and one microtask after: a
// caller awaits each quiet call before anything else prints, and never runs one inside Promise.all beside other
// code that logs, or that code's lines are lost too.
export async function runCommit(root, opts = {}) {
  if (opts.quiet !== true) return commitOnce(root, opts, false);
  return quietly(() => commitOnce(root, opts, true));
}

// The quiet reason as the runner's record takes it (`textOk`, cli/auto/record.mjs): one line, no control
// characters, at most 200 characters. A git error can run to many lines.
const MAX_REASON = 200;
function briefReason(why) {
  // eslint-disable-next-line no-control-regex
  const line = stripAnsi(why).split(/\r?\n|\r|\u2028|\u2029/)[0].replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim();
  const cut = line.length > MAX_REASON ? `${line.slice(0, MAX_REASON - 1).trimEnd()}…` : line;
  return cut || 'not committed';
}

async function commitOnce(root, opts, quiet) {
  // A refusal: the line and the exit code, or (quiet) the reason in the answer.
  const refuse = (why, extra = {}) => {
    fail(why);
    if (quiet) return { ...extra, committed: false, commit: null, reason: briefReason(why) };
    process.exitCode = 1;
    return Object.keys(extra).length ? extra : undefined;
  };
  log(c.bold('\nyad commit'));
  // `reason` is the answer's own key in quiet, and --manual is a person's act: the runner never takes it.
  if (quiet && opts.manual) return refuse('quiet is the runner\'s path, and --manual is a person\'s act — commit without quiet');
  // The repo's top, like every other yad command that commits — except the ledger door: a Product can be a
  // subfolder of its repo, and the hook's refusal sends the person to `--manual` from there. Only there,
  // because `--manual` also needs a staged file that hook refuses, so it cannot commit into a parent repo
  // by accident; and `yad ship` (whose open-pr step needs the top) refuses `--manual`.
  const inRepo = exists(path.join(root, '.git')) || (opts.manual && run('git', ['rev-parse', '--show-toplevel'], { cwd: root }).ok);
  if (!inRepo) return refuse('not a git repo');
  // --manual and --reason come as a pair: an override with no reason records nothing, and a reason with
  // no --manual would be silently dropped.
  if (opts.manual && opts.reason === undefined) return refuse('--manual needs --reason "<why>" — the reason is recorded in the commit as a Ledger-Override trailer');
  if (!opts.manual && opts.reason !== undefined) return refuse('--reason is only for --manual (the ledger override)');

  // NUL-separated and spawned directly (run() trims, and git quotes an unusual name without -z — `Café.cs.meta`
  // would read as "Assets/Caf\303\251.cs.meta" and miss its partner below).
  const listed = spawnSync('git', ['diff', '--cached', '--name-only', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (listed.error || listed.status !== 0) return refuse(`git could not list the staged files (${listed.error ? listed.error.message : (listed.stderr || '').trim() || `exit ${listed.status}`}) — check git is installed and this is a git repo`);
  const staged = listed.stdout.split('\0').filter(Boolean);
  if (!staged.length) return refuse('nothing staged — `git add` your atomic change first');

  // An override is recorded only when there is something to override: a staged file the Product's
  // ledger hook refuses. In a code repo, on a local ledger, or for a new epic's seed, nothing is.
  // Asked without the skip switch: a YAD_HOOK_DISABLE left set in the shell would hide every hit.
  const hookEnv = { ...process.env };
  delete hookEnv.YAD_HOOK_DISABLE;
  if (opts.manual && !stagedLedgerHits({ cwd: root, env: hookEnv }).hits.length) {
    return refuse('--manual: nothing staged here is a file the ledger hook refuses (it guards the CI-owned ledger on a verified Product) — commit without --manual and --reason');
  }

  // In a Unity repo (#321), Unity writes a `.meta` beside each file and folder it imports (it holds the ID): a
  // staged `X.meta` whose `X` is staged too, or is a folder holding a staged file, goes with it and is not
  // counted. Only there, and only with its partner: a lone `.meta` still counts. Staged paths are from the
  // repo's top, so the Unity check is made there too (root is a subfolder only under --manual).
  const top = run('git', ['rev-parse', '--show-toplevel'], { cwd: root }).stdout || root;
  const unity = exists(path.join(top, 'ProjectSettings', 'ProjectVersion.txt')) && exists(path.join(top, 'Assets'));
  const companion = (f) => unity && f.endsWith('.meta') && (staged.includes(f.slice(0, -5)) || staged.some((g) => g.startsWith(`${f.slice(0, -5)}/`)));
  const counted = staged.filter((f) => !companion(f));
  if (counted.length > ATOMIC_FILE_LIMIT && !opts.force) {
    const metas = staged.length - counted.length;
    const why = `${counted.length} files staged (atomic guard: ≤${ATOMIC_FILE_LIMIT}${metas ? `; ${metas} Unity .meta file${metas === 1 ? '' : 's'} beside them not counted` : ''}). Split the change, or pass --force.`;
    fail(why);
    for (const f of staged) info(f);
    if (quiet) return { committed: false, commit: null, reason: briefReason(why) };
    process.exitCode = 1;
    return;
  }

  const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root }).stdout;
  const task = opts.task || taskFromBranch(branch);
  // A maintenance commit (ci/chore/build/test/docs) needs no trailer: the gate exempts it, so a warning
  // would name a failure that cannot happen (Product #186).
  if (!task && !SPEC_LINK_EXEMPT_TYPES.includes(opts.type)) {
    // spec-link is a code-repo gate (REPO_WIRING.common), not a Product gate — so a missing Task trailer
    // is expected on a Product PR (Shape artifact review or Product tooling) and only matters on a repo.
    const onProduct = exists(productConfigPath(root));
    warn(onProduct
      ? 'no Task trailer (none given and branch has no -S0N-T0N) — fine for a Product PR; required on code-repo tasks (spec-link gate)'
      : 'no Task trailer (none given and branch has no -S0N-T0N) — spec-link gate will fail on a code repo');
  }
  // The runner always names its task: a quiet commit with none would fail spec-link, so it is refused.
  if (quiet && !task && !SPEC_LINK_EXEMPT_TYPES.includes(opts.type)) return refuse('no Task trailer (none given and branch has no -S0N-T0N) — a quiet commit of this type names its task');

  let message;
  try {
    message = buildCommitMessage({
      type: opts.type, subject: opts.message, task,
      contractChange: !!opts.contractChange, ai: opts.ai || 'none',
      override: opts.manual ? String(opts.reason) : null,
      body: typeof opts.body === 'string' ? opts.body : '',
      // Set only by the runner, in process: `yad commit` has no flag for it (Owner decision 5).
      autopilotRun: opts.autopilotRun ?? null,
    });
  } catch (e) { return refuse(e.message); }

  // The --json answer (E1): what was (or would be) committed. Its `reason` is the --manual reason; in a quiet
  // answer that never commits it is the refusal's instead (quiet refuses --manual, so the two never meet).
  const answer = { message, task: task || null, files: staged, contractChange: !!opts.contractChange, manual: !!opts.manual, reason: opts.manual ? String(opts.reason).trim() : null,
    ...(opts.autopilotRun != null ? { autopilotRun: opts.autopilotRun } : {}) };
  if (opts.dryRun) {
    log('\n' + c.dim(message) + '\n');
    info('dry run — not committed');
    return { ...answer, committed: false, dryRun: true, ...(quiet ? { commit: null, reason: 'dry run — not committed' } : {}) };
  }

  // Only yad's own hook is skipped — any other pre-commit hook (husky, lint-staged) still runs.
  const r = run('git', ['commit', '-m', message], { cwd: root, ...(opts.manual ? { env: OWNING_COMMIT_ENV() } : {}) });
  if (!r.ok) return refuse(`git commit failed — ${r.stderr.split('\n')[0] || r.code}`, { ...answer, committed: false, dryRun: false });
  ok(`committed ${staged.length} file(s)${task ? ` for ${task}` : ''}`);
  if (opts.contractChange) warn('Contract-Change: yes — this routes back to the architecture gate');
  if (opts.manual) warn('Ledger-Override recorded — the ledger-guard check on the pull request still fails this commit; the reason is there for the reviewer');
  const sha = run('git', ['rev-parse', 'HEAD'], { cwd: root });
  // `reason` is already in `answer`: null, since quiet refuses --manual.
  return { ...answer, committed: true, dryRun: false, commit: sha.ok ? sha.stdout : null };
}

// installed by yad-implement, but offer it here too for convenience.
export function ensureGitMessage(repoRoot, templateSrc) {
  const dest = path.join(repoRoot, '.gitmessage');
  if (exists(dest)) return false;
  if (!templateSrc || !exists(templateSrc)) return false;
  // A new file and a rename (#235), in the repo's own folder: a link put there is replaced, never written through.
  copyFile(templateSrc, dest, { within: repoRoot });
  run('git', ['config', 'commit.template', '.gitmessage'], { cwd: repoRoot });
  return true;
}
