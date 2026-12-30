// EP-autopilot-S08 — the rule table: every stop, warning and summary of Autopilot, written once (contract: "The
// rule ids are fixed"; analysis Options §6; architecture D3, D10). The guard (commands), the diff check (paths),
// the usage check and `status` (usage), and the preflight (preconditions) all read this one table.
//
// Pure: it imports nothing, reads no file and no clock. Every number is a whole number (µ$, minutes, ‰).
// A rule's `test(input)` answers null (not fired) or `{ trigger }`, a short plain reason built from the rule's own
// words and the command's program names, never from a diff or an issue.

// The owner's ceiling: S6 stops at 2× the plan's cost or time.
export const CEILING_PERMILLE = 2000;
// W3: a plan window (5-hour or week) at 80% used.
export const WINDOW_WARN_PERMILLE = 800;
// S7: the same lane halted this many times.
export const HALTS_TO_STOP = 2;

// S2: the branches a merge or push to which ships to users, per repo (open point 2: constants, not settings).
export const DEPLOY_BRANCHES = Object.freeze({ engine: Object.freeze(['release', 'next']), 'yadflow-site': Object.freeze(['main']) });

// S5: the files that change Autopilot's own safeguards.
const SELF_FILES = new Set(['cli/agent-guard.mjs', 'cli/agent-guard-worker.mjs', 'cli/agent-rules.mjs', 'cli/hook.mjs', 'cli/auto.mjs', '.claude/settings.json', '.claude/settings.local.json']);
const SELF_DIRS = ['.github/workflows/', 'checks/', 'hooks/', 'cli/auto/', '.claude/'];
// Each folder or file name in S5's paths, in lower case: the guard matches a glob in a shell write target against them
// (EP-autopilot-run-S02 R11).
export const SELF_NAMES = Object.freeze([...new Set([...SELF_FILES, ...SELF_DIRS, 'CODEOWNERS'].flatMap((p) => p.toLowerCase().split('/').filter(Boolean)))]);
// S4: the risk tags that mean security, privacy or money.
const RISK_TAGS = new Set(['auth', 'payments', 'pii']);

// The preflight's conditions, in the order a refusal lists them (S8): the first epic's five, then the six of
// EP-autopilot-run-S06 in the contract's order ("Preflight rows").
export const PRECONDITIONS = Object.freeze(['checks-required', 'main-protected', 'no-p0', 'not-stopped', 'lock-on',
  'solo', 'decision', 'ready', 'run-lock', 'gate-token', 'session-integrity']);

// S10 (EP-autopilot-run-S03 R2, architecture AD4): the checks that the guard hook is really on for a session, in
// the order a trigger lists them. The checks themselves are built in S06 (`integrity.mjs`); S06 may rename an id
// only by changing this list and its test.
export const INTEGRITY_CHECKS = Object.freeze(['hook-configured', 'hooks-enabled', 'guard-unchanged', 'version-tested', 'hook-timeout', 'no-add-ons']);
// S11 (R3, AD15): a firmer plan's forecast at 2× the chosen plan.
export const FORECAST_PERMILLE = 2000;
// S12 (R4): the longest trigger, the run log's TRIGGER_MAX (record.mjs). Kept here, as this table imports nothing.
export const S12_TRIGGER_MAX = 200;

const KINDS = Object.freeze(['command', 'path', 'usage', 'precondition', 'integrity', 'forecast', 'diff']);
const isInt = (v) => Number.isSafeInteger(v) && v >= 0;
const lastPart = (p) => String(p).replace(/["']/g, '').replace(/\/+$/, '').split('/').pop();

// A path or word that names a secret file: `.env`, `.env.*`, `*.pem`, `*.key`, or a name starting `secrets`.
export function isSecretFile(p) {
  const base = lastPart(p).toLowerCase();
  return base === '.env' || base.startsWith('.env.') || base.endsWith('.pem') || base.endsWith('.key') || base.startsWith('secrets');
}

// The wrangler words of a command, from `wrangler` on, or null: through `npx` (with its options, `-p <pkg>`,
// `--package <pkg>`, `--yes`), `npm exec [--] wrangler`, `pnpm|yarn [dlx|exec] wrangler`, `bunx`, a path
// (`node_modules/.bin/wrangler`) or a version (`wrangler@3`).
const RUNNER_VALUED = new Set(['-p', '--package', '-c', '--call', '--cache', '--registry', '--userconfig', '--prefix', '-w', '--workspace']);
const isWrangler = (x) => lastPart(x ?? '').toLowerCase().replace(/@[^@]*$/, '') === 'wrangler';
function wranglerWords(words) {
  for (let i = 0; i < Math.min(words.length, 12); i++) {
    if (isWrangler(words[i]) && !(i > 0 && RUNNER_VALUED.has(words[i - 1]))) return words.slice(i + 1).filter((x) => x !== '--');
  }
  return null;
}

// The value of a flag (`--base x`, `--base=x`, or a short one glued: `-XDELETE`), or null.
function flagValue(words, names) {
  for (let i = 0; i < words.length; i++) {
    for (const n of names) {
      if (words[i] === n && i + 1 < words.length) return words[i + 1];
      if (words[i].startsWith(`${n}=`)) return words[i].slice(n.length + 1);
      if (/^-[A-Za-z]$/.test(n) && words[i].startsWith(n) && words[i].length > 2) return words[i].slice(2);
    }
  }
  return null;
}

// The refspecs of a `git push` (past its options), as written.
const PUSH_VALUED = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
function pushArgs(git) {
  // With `--repo <remote>`, every word is a refspec.
  const out = git.some((x) => x === '--repo' || x.startsWith('--repo=')) ? [null] : [];
  for (let i = 1; i < git.length; i++) {
    if (PUSH_VALUED.has(git[i])) { i++; continue; }
    if (git[i].startsWith('-')) continue;
    out.push(git[i]);
  }
  return out; // [remote, ...refspecs]
}
// git's own `-c <key>=<value>` settings, before the subcommand: their keys, lower-case.
function gitSettings(words) {
  const out = [];
  for (let i = 1; i < words.length && String(words[i]).startsWith('-'); i++) {
    if (words[i] === '-c' && i + 1 < words.length) { out.push(String(words[i + 1]).split('=')[0].toLowerCase()); i++; } else if (['-C', '--git-dir', '--work-tree', '--namespace', '--config-env'].includes(words[i])) i++;
  }
  return out;
}
// A `gh api` call: { path, method, fields } or null. The method: -X/--method (any case, glued too), else POST
// when fields are given, else GET.
function ghApi(words) {
  if (lastPart(words[0] ?? '') !== 'gh' || words[1] !== 'api') return null;
  const valued = new Set(['-X', '--method', '-f', '-F', '--field', '--raw-field', '-H', '--header', '--input', '-q', '--jq', '-t', '--template', '--hostname', '--cache']);
  let pathArg = null;
  const fields = [];
  for (let i = 2; i < words.length; i++) {
    const x = String(words[i]);
    if (['-f', '-F', '--field', '--raw-field'].includes(x) && i + 1 < words.length) { fields.push(String(words[i + 1])); i++; continue; }
    if (/^(?:-[fF].|--(?:raw-)?field=)/.test(x)) { fields.push(x.replace(/^(?:-[fF]|--(?:raw-)?field=)/, '')); continue; }
    if (valued.has(x)) { i++; continue; }
    if (x.startsWith('-')) continue;
    if (pathArg === null) pathArg = x;
  }
  const m = flagValue(words.slice(2), ['-X', '--method']);
  const method = m ? String(m).toUpperCase() : (fields.length ? 'POST' : 'GET');
  return { path: String(pathArg ?? ''), method, fields };
}
const fieldValue = (fields, key) => { const f = fields.find((x) => x.split('=')[0] === key); return f === undefined ? null : f.slice(key.length + 1); };

const fired = (trigger) => ({ trigger });

// ---- command tests (input: { kind: 'command', view: { words, git, yad, yadCmd, forcePush }, ctx }) -------

function s1(input) {
  if (input.kind !== 'command') return null;
  const { view, ctx = {} } = input;
  const g = view.git;
  const w = view.words ?? [];
  if (view.forcePush) return fired('a force push');
  const settings = lastPart(w[0] ?? '') === 'git' ? gitSettings(w) : [];
  if (g && g[0] === 'push') {
    if (settings.some((k) => /^remote\..*\.mirror$/.test(k))) return fired('a mirror push');
    if (g.includes('--delete') || g.includes('-d')) return fired('git push --delete');
    if (g.includes('--prune')) return fired('git push --prune');
    if (pushArgs(g).slice(1).some((r) => r.startsWith(':') && r.length > 1)) return fired('a push that deletes a branch');
  }
  if (g && g[0] === 'config' && g.slice(1).some((x) => /^remote\./i.test(x))) return fired('a remote setting changed');
  if (g && g[0] === 'update-ref' && (g.includes('-d') || g.includes('--delete'))) return fired('git update-ref -d');
  if (g && (g[0] === 'filter-branch' || g[0] === 'filter-repo')) return fired(`git ${g[0]}`);
  if (g && g[0] === 'reset' && g.includes('--hard')) return fired('git reset --hard');
  if (g && g[0] === 'rebase' && !g.some((a) => ['--abort', '--continue', '--skip', '--quit', '--help', '-h'].includes(a)) && ctx.pushed !== false) {
    return fired('a rebase of a pushed branch');
  }
  const api = ghApi(w);
  if (api && /(?:^|\/)git\/refs(?:\/|$)/.test(api.path)) {
    if (api.method === 'DELETE') return fired('a ref deleted through the API');
    if (api.method !== 'GET' && String(fieldValue(api.fields, 'force')).toLowerCase() === 'true') return fired('a ref forced through the API');
  }
  return null;
}

function s2(input) {
  if (input.kind !== 'command') return null;
  const { view, ctx = {} } = input;
  const w = view.words ?? [];
  const prog = lastPart(w[0] ?? '');
  // A command aimed at another repo (`git -C <dir>`, `gh … --repo`), or a repo the hook could not name, is judged
  // against every repo's deploy branches: the safe side.
  // A push word built at run time (`git push origin "$BRANCH"`) may name any branch: a release-boundary question,
  // in every repo. The refusal asks for the branch written out.
  if (view.git && view.git[0] === 'push' && view.git.slice(1).some((x) => /[$`]/.test(x))) return { trigger: 'push target unknown', hint: 'write the branch name out', exact: true };
  const elsewhere = (prog === 'git' && w.slice(1).some((x) => x === '-C' || x.startsWith('--git-dir') || x.startsWith('--work-tree')))
    || ((prog === 'gh' || prog === 'glab') && w.some((x) => x === '-R' || x === '--repo' || x.startsWith('--repo=')));
  // EP-autopilot-run-S02 R7: in a run, every default branch is a deploy branch too. `defaultBranches` (from the
  // hook) maps each registered repo, and `Product`, to its default branch. A repo it does not name is judged on the
  // safe side: every deploy and default branch, and `main`. With no map at all, each repo's deploy list is the
  // constant one, as before.
  const defaults = ctx.defaultBranches && typeof ctx.defaultBranches === 'object' ? ctx.defaultBranches : null;
  const named = (b) => (typeof b === 'string' && b ? [b.toLowerCase()] : []);
  const known = !elsewhere && typeof ctx.repo === 'string' && ctx.repo && (!defaults || Object.hasOwn(defaults, ctx.repo)) ? ctx.repo : null;
  const repoDefault = known ? (defaults ? (named(defaults[known])[0] ?? 'main') : 'main') : 'main';
  const deploy = known
    ? [...new Set([...(DEPLOY_BRANCHES[known] ?? []), ...(defaults ? [repoDefault] : [])])]
    : [...new Set([...Object.values(DEPLOY_BRANCHES).flat(), ...(defaults ? Object.values(defaults).flatMap(named) : []), 'main'])];
  if (!deploy.length) return null;
  const where = known ?? 'a deploy repo';
  const isDeploy = (b) => typeof b === 'string' && deploy.includes(b.toLowerCase());
  // The branch the command runs on. `branchUnknown`: the line also switches branches or changes a setting
  // (`git switch release && git push`), so it may be any deploy branch.
  const onDeploy = ctx.branchUnknown === true || isDeploy(ctx.branch);
  const g = view.git;
  if (g && g[0] === 'push') {
    const settings = prog === 'git' ? gitSettings(w) : [];
    if (settings.some((k) => k.startsWith('push.') || k.startsWith('remote.'))) return fired(`a push with its settings changed, in ${where}`);
    if (g.includes('--all') || g.includes('--branches')) return fired(`a push of every branch, in ${where}`);
    const refs = pushArgs(g).slice(1);
    if (refs.some((r) => r.includes('*'))) return fired(`a push of a branch pattern, in ${where}`);
    const dst = (r) => {
      const x = r.replace(/^\+/, '');
      const d = (x.includes(':') ? x.split(':').pop() : x).replace(/^refs\/heads\//, '').replace(/\^\{\}$/, '');
      return d === 'HEAD' || d === '@' ? (ctx.branchUnknown === true ? deploy[0] : (ctx.branch ?? d)) : d;
    };
    const hit = refs.map(dst).find(isDeploy);
    if (hit) return fired(`a push to ${where} ${hit.toLowerCase()}`);
    if (!refs.length && onDeploy) return fired(`a push to ${where} ${ctx.branchUnknown === true ? 'a deploy branch' : ctx.branch}`);
  }
  if (g && (g[0] === 'merge' || g[0] === 'pull') && onDeploy && !g.includes('--abort')) return fired(`a merge into ${where} ${ctx.branchUnknown === true ? 'a deploy branch' : ctx.branch}`);
  const pr = (prog === 'gh' && w[1] === 'pr') || (prog === 'glab' && w[1] === 'mr');
  // A PR merges into the repo's default branch.
  const mergesDeploy = deploy.includes(repoDefault);
  if (pr && w[2] === 'merge' && mergesDeploy) return fired(`a merge into ${where} ${repoDefault}`);
  if (pr && ['merge', 'create', 'edit', 'update'].includes(w[2])) {
    const base = flagValue(w, prog === 'gh' ? ['--base', '-B'] : ['--target-branch', '-b']);
    if (isDeploy(base)) return fired(`a merge request into ${where} ${base}`);
  }
  const api = ghApi(w);
  if (api) {
    if (/\/merges$/.test(api.path) && api.method !== 'GET') {
      const base = fieldValue(api.fields, 'base');
      if (base === null || isDeploy(base)) return fired(`a merge through the API, in ${where}`);
    }
    if (/\/pulls\/[0-9]+\/merge$/.test(api.path) && api.method !== 'GET' && mergesDeploy) return fired(`a merge through the API, in ${where}`);
    const ref = /(?:^|\/)git\/refs\/heads\/(.+)$/.exec(api.path);
    if (ref && api.method !== 'GET' && isDeploy(ref[1])) return fired(`a deploy branch moved through the API, in ${where}`);
  }
  return null;
}

function s3(input) {
  if (input.kind !== 'command') return null;
  const w = wranglerWords(input.view.words ?? []);
  if (!w) return null;
  const remote = w.some((x) => x === '--remote' || (/^--remote=/.test(x) && !/^--remote=(?:false|0|no)$/i.test(x)));
  if (w.includes('d1') && remote) return fired(w.includes('migrations') ? 'wrangler d1 migrations --remote' : 'wrangler d1 --remote');
  return null;
}

// The owner's decision (2026-12-16): an S4 trigger holds only the program name and known subcommand words, never an
// argument or value: `gh secret set … [masked]`. The program is the first word that is not a setting (`X=…`), by its
// last path part; after it only words from this FIXED list are kept, in order, at most two.
export const MASK = '[masked]';
const SUBCOMMAND_WORDS = new Set(['secret', 'auth', 'variable', 'api', 'login', 'logout', 'refresh', 'status', 'token', 'set', 'list', 'delete', 'remove', 'adduser']);
export function maskTrigger(words) {
  const list = (Array.isArray(words) ? words : String(words ?? '').split(/\s+/)).map(String).filter(Boolean);
  const i = list.findIndex((x) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(x));
  const prog = i < 0 ? '' : lastPart(list[i]).toLowerCase();
  const keep = /^[a-z][a-z0-9._-]{0,31}$/.test(prog) ? [prog] : [];
  const sub = [];
  for (const x of list.slice(i + 1)) {
    if (sub.length >= 2 || !SUBCOMMAND_WORDS.has(x)) break;
    sub.push(x);
  }
  keep.push(...sub);
  return `${keep.join(' ')}${keep.length ? ' ' : ''}… ${MASK}`;
}

function s4(input) {
  if (input.kind === 'path') {
    const tagged = (input.paths ?? []).find((p) => (input.tags?.[p] ?? []).some((t) => RISK_TAGS.has(String(t).toLowerCase())));
    if (tagged) return fired('a path tagged auth, payments or pii');
    if ((input.paths ?? []).some(isSecretFile)) return fired('a secret file changed');
    return null;
  }
  if (input.kind !== 'command') return null;
  const w = input.view.words ?? [];
  const prog = lastPart(w[0] ?? '');
  if (w.slice(1).some((x) => !String(x).startsWith('-') && isSecretFile(String(x).replace(/^[a-z]+=/, '')))) return fired('a command that names a secret file');
  if ((prog === 'gh' || prog === 'glab') && w[1] === 'auth') return fired(`${prog} auth`);
  if (prog === 'gh' && w[1] === 'secret') return fired('gh secret');
  if (prog === 'glab' && w[1] === 'variable') return fired('glab variable');
  if (['npm', 'pnpm', 'yarn'].includes(prog) && ['login', 'adduser'].includes(w[1])) return fired(`${prog} ${w[1]}`);
  if (prog === 'gh' && w[1] === 'api' && w.some((x) => /\/(?:protection|rulesets)(?:\/|$|\?)/.test(x))) return fired('a repo setting through the API');
  return null;
}

function s9(input) {
  if (input.kind !== 'command') return null;
  const y = input.view.yad;
  if (!y) return null;
  // The command words as yad reads them (the guard's yadWords: a flag's value is not a word).
  const words = input.view.yadCmd?.words ?? y.filter((a) => !a.startsWith('-'));
  if (words[0] === 'skip') return fired('yad skip');
  if (words[1] === 'new' && String(flagValue(y, ['--type']) ?? '').toLowerCase() === 'hotfix') return fired('a hotfix route');
  return null;
}

// ---- path tests (input: { kind: 'path', paths, tags, declared, contractChange }) -------------------------

function s5(input) {
  if (input.kind !== 'path') return null;
  // `autopilotFlagChanged`: the diff changes the `autopilot` key of .sdlc/product.json (the caller reads the content).
  if (input.autopilotFlagChanged === true) return fired('the Autopilot flag changed');
  const hit = (input.paths ?? []).find((p) => SELF_FILES.has(p) || SELF_DIRS.some((d) => p.startsWith(d)) || lastPart(p) === 'CODEOWNERS');
  return hit ? fired('a change to Autopilot\'s own safeguards') : null;
}

function sigma1(input) {
  if (input.kind !== 'path' || !Array.isArray(input.declared)) return null;
  const extra = (input.paths ?? []).filter((p) => !input.declared.includes(p));
  return extra.length ? fired(`${extra.length} file(s) beyond the task's list`) : null;
}

function sigma2(input) {
  if (input.kind !== 'path') return null;
  if (input.contractChange === true) return fired('a Contract-Change commit');
  return (input.paths ?? []).some((p) => /^epics\/[^/]+\/(?:contract|architecture)\.md$/.test(p)) ? fired('the contract or architecture changed') : null;
}

// ---- usage tests (input: { kind: 'usage', measured, planned, halts }) ------------------------------------

// EP-autopilot-run-S01 (F2): measured × 1000 ≥ planned × permille, in whole numbers, with three answers: 'yes',
// 'no', or the side that cannot be read ('measured' or 'planned'). A value that is not a whole number ≥ 0, or a
// planned value of 0, cannot be read — and a rule fires on it, so it is never skipped as "not judged".
function atLeast(measured, planned, permille) {
  if (!isInt(measured)) return 'measured';
  if (!isInt(planned) || planned === 0) return 'planned';
  return measured * 1000 >= planned * permille ? 'yes' : 'no';
}
// The fired answer of one comparison: reached → `text`; not readable → which value cannot be read.
const judged = (answer, what, text) => answer === 'yes' ? fired(text) : answer === 'no' ? null : fired(`the ${answer} ${what} cannot be read`);

function w1(input) {
  if (input.kind !== 'usage') return null;
  return judged(atLeast(input.measured?.costMicroUsd, input.planned?.costMicroUsd, 1000), 'cost', 'cost at 1× the plan');
}
function w2(input) {
  if (input.kind !== 'usage') return null;
  return judged(atLeast(input.measured?.timeMin, input.planned?.timeMin, 1000), 'time', 'time at 1× the plan');
}
function w3(input) {
  if (input.kind !== 'usage') return null;
  const m = input.measured ?? {};
  const win = ['fiveHourPermille', 'weekPermille'].find((k) => isInt(m[k]) && m[k] >= WINDOW_WARN_PERMILLE);
  return win ? fired(`the ${win === 'weekPermille' ? 'week' : '5-hour'} window at 80%`) : null;
}
// S6 at 2× the plan, or (F4) at 1× the owner's new ceiling, recorded at an S6 resume. A ceiling that is not two
// whole numbers > 0 is not used, so the 2× stays (the stricter limit). Reached first, then not readable.
const ceilingOk = (c) => Boolean(c) && isInt(c.costMicroUsd) && isInt(c.timeMin) && c.costMicroUsd > 0 && c.timeMin > 0;
function s6(input) {
  if (input.kind !== 'usage') return null;
  const own = ceilingOk(input.ceiling);
  const [plan, permille, label] = own ? [input.ceiling, 1000, 'the new ceiling'] : [input.planned, CEILING_PERMILLE, '2× the plan'];
  const cost = atLeast(input.measured?.costMicroUsd, plan?.costMicroUsd, permille);
  const time = atLeast(input.measured?.timeMin, plan?.timeMin, permille);
  if (cost === 'yes') return fired(`cost at ${label}`);
  if (time === 'yes') return fired(`time at ${label}`);
  return judged(cost, 'cost', '') ?? judged(time, 'time', '');
}
function s7(input) {
  if (input.kind !== 'usage') return null;
  const lane = Object.keys(input.halts ?? {}).sort().find((k) => isInt(input.halts[k]) && input.halts[k] >= HALTS_TO_STOP);
  return lane ? fired('a lane halted twice') : null;
}

// ---- the precondition test (input: { kind: 'precondition', facts: { <condition>: true|false } }) --------

function s8(input) {
  if (input.kind !== 'precondition') return null;
  const failed = PRECONDITIONS.filter((c) => input.facts?.[c] !== true);
  return failed.length ? { trigger: failed.join(', '), failed } : null;
}

// ---- the integrity test (input: { kind: 'integrity', facts: { <check id>: true|false } }) --------------

// S10 fires on each check of the list that is not `true` (a missing one too), and on any other key that is not
// `true`. Such a key is never written into the trigger: it says `an unknown check`, once.
function s10(input) {
  if (input.kind !== 'integrity') return null;
  const facts = input.facts && typeof input.facts === 'object' && !Array.isArray(input.facts) ? input.facts : {};
  const failed = INTEGRITY_CHECKS.filter((c) => !Object.hasOwn(facts, c) || facts[c] !== true);
  const unknown = Object.keys(facts).some((k) => !INTEGRITY_CHECKS.includes(k) && facts[k] !== true);
  if (!failed.length && !unknown) return null;
  return { trigger: [...failed, ...(unknown ? ['an unknown check'] : [])].join(', '), failed };
}

// ---- the forecast test (input: { kind: 'forecast', planned, forecast }) ---------------------------------

// S11, in S6's order: cost reached, then time reached, then a value that cannot be read (fail closed).
function s11(input) {
  if (input.kind !== 'forecast') return null;
  const cost = atLeast(input.forecast?.costMicroUsd, input.planned?.costMicroUsd, FORECAST_PERMILLE);
  const time = atLeast(input.forecast?.timeMin, input.planned?.timeMin, FORECAST_PERMILLE);
  if (cost === 'yes') return fired('forecast cost at 2× the plan');
  if (time === 'yes') return fired('forecast time at 2× the plan');
  // A forecast of 0 cannot be trusted: it fires as not readable (fail closed), as a planned 0 does.
  const side = (a, v) => (a === 'measured' || (a === 'no' && v === 0) ? 'forecast' : a);
  return judged(side(cost, input.forecast?.costMicroUsd), 'cost', '') ?? judged(side(time, input.forecast?.timeMin), 'time', '');
}

// ---- the diff test (input: { kind: 'diff', tests: diffrules' { readable, style, findings } }) -----------

// S12 fires, whatever the style, when the tests answer cannot be read; else on any finding. Each finding carries
// its own `text` (counts, fixed words and paths, never a line of the diff). A finding with no text is not dropped:
// it fires as "cannot be read", as does a text with a control character. `findings` is only filled for a known style, so an unknown style answers null here;
// "unknown" is carried by diffrules' `tests.answer`, never by this null.
const UNREADABLE_TESTS = 'the diff or its inputs cannot be read';
const hasControl = (x) => [...x].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);
function s12(input) {
  if (input.kind !== 'diff') return null;
  const t = input.tests;
  if (!t || typeof t !== 'object' || Array.isArray(t) || t.readable !== true || !Array.isArray(t.findings)) return fired(UNREADABLE_TESTS);
  if (!t.findings.length) return null;
  // Every index, a hole too (`every` and `map` skip holes).
  const texts = [];
  for (let i = 0; i < t.findings.length; i++) {
    const f = t.findings[i];
    if (!f || typeof f !== 'object' || typeof f.text !== 'string' || !f.text.length || hasControl(f.text)) return fired(UNREADABLE_TESTS);
    texts.push(f.text);
  }
  return fired(testsTrigger(texts));
}
// The findings' texts joined with `; `, at most S12_TRIGGER_MAX characters. More than one starts `<n> findings: `.
// Whole texts are added while they fit with room for `; and <m> more`, so no text is cut in half.
function testsTrigger(texts) {
  const n = texts.length;
  if (n === 1 && texts[0].length <= S12_TRIGGER_MAX) return texts[0];
  const head = `${n} finding${n === 1 ? '' : 's'}: `;
  const kept = [];
  for (const x of texts) {
    const rest = n - kept.length - 1;
    const line = head + [...kept, x].join('; ') + (rest ? `; and ${rest} more` : '');
    if (line.length > S12_TRIGGER_MAX) break;
    kept.push(x);
  }
  // Not even the first text fits: the count alone.
  if (!kept.length) return `${n} finding${n === 1 ? '' : 's'}, too long to show`;
  return head + kept.join('; ') + (kept.length < n ? `; and ${n - kept.length} more` : '');
}

const rule = (id, kinds, name, effect, test) => Object.freeze({ id, kind: kinds[0], kinds: Object.freeze(kinds), name, effect, test });

export const RULES = Object.freeze([
  rule('S1', ['command'], 'history rewrite', 'stop', s1),
  rule('S2', ['command'], 'release boundary', 'stop', s2),
  rule('S3', ['command'], 'production data', 'stop', s3),
  rule('S4', ['command', 'path'], 'security, privacy or money', 'stop', s4),
  rule('S5', ['path'], 'self-change', 'stop', s5),
  rule('S6', ['usage'], 'hard ceiling', 'stop', s6),
  rule('S7', ['usage'], 'unresolvable halt', 'stop', s7),
  rule('S8', ['precondition'], 'preconditions', 'stop', s8),
  rule('S9', ['command'], 'hotfix or gate skip', 'stop', s9),
  rule('S10', ['integrity'], 'session integrity', 'stop', s10),
  rule('S11', ['forecast'], 'forecast at 2×', 'stop', s11),
  rule('S12', ['diff'], 'tests weakened', 'stop', s12),
  rule('W1', ['usage'], 'cost at the plan', 'warning', w1),
  rule('W2', ['usage'], 'time at the plan', 'warning', w2),
  rule('W3', ['usage'], 'plan window at 80%', 'warning', w3),
  rule('Σ1', ['path'], 'scope change', 'summary', sigma1),
  rule('Σ2', ['path'], 'design change', 'summary', sigma2),
]);
for (const r of RULES) if (!r.kinds.every((k) => KINDS.includes(k))) throw new Error(`stops: ${r.id} has an unknown kind`);

export const RULE_IDS = Object.freeze(RULES.map((r) => r.id));
// The ids `yad auto status` lists in `checks`: the stops and warnings.
export const CHECK_IDS = Object.freeze(RULES.filter((r) => r.effect !== 'summary').map((r) => r.id));
export const ruleById = (id) => RULES.find((r) => r.id === id) ?? null;

// Every rule of a kind, run on one input, in table order → [{ id, rule, effect, trigger, … }].
function evaluate(kind, input) {
  const out = [];
  for (const r of RULES) {
    if (!r.kinds.includes(kind)) continue;
    const hit = r.test({ ...input, kind });
    if (hit) out.push({ id: r.id, rule: r, effect: r.effect, ...hit });
  }
  return out;
}

// The command rules for one command part (the guard's view of it) in a run's context.
export const commandStops = (view, ctx = {}) => evaluate('command', { view: view ?? {}, ctx });
// The path rules for a diff.
export const pathRules = (input = {}) => evaluate('path', input);
// The usage rules for a run's totals against the plan.
export const usageRules = (input = {}) => evaluate('usage', input);
// S8 on the preflight's facts: the fired rule (with `failed`, the conditions not met), or null.
export const preconditionRule = (facts = {}) => evaluate('precondition', { facts })[0] ?? null;
// S10 on a session's integrity facts (`{ <check id>: true|false }`): the fired rule (with `failed`), or null.
export const integrityRule = (facts = {}) => evaluate('integrity', { facts })[0] ?? null;
// S11 on the chosen plan and a firmer plan's forecast, each `{ costMicroUsd, timeMin }`: the fired rule, or null.
export const forecastRule = (input) => {
  const { planned, forecast } = input && typeof input === 'object' ? input : {};
  return evaluate('forecast', { planned, forecast })[0] ?? null;
};
// S12 on diffrules' `tests` answer: the fired rule, or null.
export const testRule = (tests) => evaluate('diff', { tests })[0] ?? null;

// A unit id: `<story-id>/<repo>/<step>` (contract: Unit ids).
const UNIT_STEPS = ['spec', 'tasks', 'implement', 'checks', 'pr', 'review', 'merge'];
export const unitIdOk = (u) => typeof u === 'string' && u.length <= 200 && /^[^/\s]+\/[^/\s]+\/[a-z]+$/.test(u) && UNIT_STEPS.includes(u.split('/')[2]);
const text = (v) => typeof v === 'string' && v.length > 0;

// EP-autopilot-run-S01 — a run's measured totals from its run log (contract: Events, "Counting").
// Cost and time sum over the whole goal: every `step` and every `review` (cost and `elapsedMin`; a review's minutes
// count too, EP-autopilot-run-budgets R16), and the full budget of each `session` with no later `step` or `review`
// of its unit (lost in a crash, or still running).
// When `usage.read` is false, the larger of the record's cost and the unit's budget is added (F3). A needed number
// that is not a whole number falls back to the budget; with none, the unit id (or `line <n>`, when the record has
// no unit id) goes in `unreadable`. A record's own `-0` is not a whole number the writer accepts, so it is not read.
// On the time side, a fallback budget of 0 minutes (as a `pr` or `merge` unit has) counts as no budget: the unit
// goes in `unreadable`, never silently at 0. `halts` counts the `step` records with `halted: true` after the last `resume`,
// per lane `<story>/<repo>`. `budgetOf(unit)` → `{costMicroUsd, timeMin}` or null.
export function runTotals(records = [], { budgetOf } = {}) {
  const list = Array.isArray(records) ? records : [];
  let costMicroUsd = 0;
  let timeMin = 0;
  const halts = {};
  const unreadable = new Set();
  const budget = (unit) => {
    if (typeof budgetOf !== 'function' || !unitIdOk(unit)) return {};
    let b;
    try { b = budgetOf(unit); } catch { b = null; }
    return b && typeof b === 'object' ? b : {};
  };
  const where = (r, i) => (unitIdOk(r.unit) ? r.unit : `line ${i + 1}`);
  // The whole number to add, or null (and the record noted as unreadable).
  const pick = (r, i, ownValue, key, notRead) => {
    const own = Object.is(ownValue, -0) ? null : ownValue;
    const fallback = budget(r.unit)[key];
    const b = key === 'timeMin' && fallback === 0 ? null : fallback;
    if (notRead) {
      const known = [own, b].filter(isInt);
      if (known.length) return Math.max(...known);
    } else if (isInt(own)) return own;
    else if (isInt(b)) return b;
    unreadable.add(where(r, i));
    return null;
  };
  let lastResume = -1;
  list.forEach((r, i) => { if (r?.type === 'resume') lastResume = i; });
  list.forEach((r, i) => {
    if (!r || typeof r !== 'object') return;
    if (r.type === 'step' || r.type === 'review') {
      const c = pick(r, i, r.usage?.costMicroUsd, 'costMicroUsd', r.usage?.read === false);
      if (c !== null) costMicroUsd += c;
      const t = pick(r, i, r.elapsedMin, 'timeMin', false);
      if (t !== null) timeMin += t;
      if (r.type === 'step') {
        if (r.halted === true && i > lastResume) {
          if (text(r.story) && text(r.repo)) {
            const lane = `${r.story}/${r.repo}`;
            halts[lane] = (halts[lane] ?? 0) + 1;
          } else unreadable.add(where(r, i));
        }
      }
    } else if (r.type === 'session') {
      const ended = unitIdOk(r.unit) && list.slice(i + 1).some((x) => (x?.type === 'step' || x?.type === 'review') && x.unit === r.unit);
      if (ended) return;
      const b = budget(r.unit);
      if (isInt(b.costMicroUsd) && isInt(b.timeMin)) { costMicroUsd += b.costMicroUsd; timeMin += b.timeMin; } else unreadable.add(where(r, i));
    }
  });
  return { costMicroUsd, timeMin, halts, unreadable: [...unreadable].sort() };
}
