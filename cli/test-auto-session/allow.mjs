// EP-autopilot-run-S07 T04 (R6, R6a; Owner decisions 5, 6, 7, 31): the writer's allow-list and the shared gate list.
// Each rule has a case that passes and one that fails. No test changes process.env: each passes its own env.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { allowList, ALLOW_TOOLS, ALLOW_GIT } from '../auto/session-allow.mjs';
import { CODE_GATES } from '../run-checks.mjs';
import { runCallVerdict } from '../hook.mjs';
import { writeFileAtomic, removeDir } from '../lib.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const YAD = path.join(ROOT, 'bin/yad.mjs');
// The file tools scoped (Owner decision 31); Grep and Glob bare, as they only read.
const SEVEN = ['Read(*)', 'Grep', 'Glob', 'Edit(*)', 'Write(*)', 'MultiEdit(*)', 'NotebookEdit(*)'];
// The tool name Claude Code puts in a hook payload: the rule without its `(*)`.
const toolName = (rule) => rule.replace(/\(\*\)$/, '');
const FOUR = ['Bash(git status *)', 'Bash(git diff *)', 'Bash(git log *)', 'Bash(git show *)'];
// No CI variable, git identity or person's git settings; git's background clean-up off (as fixtures/git-quiet.mjs).
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  !/^GIT_(AUTHOR|COMMITTER)_/.test(k) && !/^(CI|GITLAB_CI|SDLC_BASE|SDLC_HUB_CONFIG|SDLC_PRODUCT_CONFIG|YAD_AUTOPILOT_RUN)$/.test(k) && !/^(CI_|GITHUB_)/.test(k)));
ENV.GIT_CONFIG_GLOBAL = '/dev/null';
ENV.GIT_CONFIG_PARAMETERS = "'maintenance.auto=false' 'receive.autogc=false' 'gc.auto=0'";
const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe', env: ENV }).toString().trim();

// Every write and every removal of this file's temp folders goes through these two.
const put = (file, content) => writeFileAtomic(file, content);
const rmTemp = (...dirs) => { for (const d of dirs) removeDir(d, { within: d }); };
const tmp = (tag) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `yad-allow-${tag}-`)));
// A worktree folder whose checks/ holds these files.
function worktree(scripts) {
  const W = tmp('wt');
  fs.mkdirSync(path.join(W, 'checks'));
  for (const s of scripts) put(path.join(W, 'checks', s), '#!/usr/bin/env bash\n');
  return W;
}
const checkRule = (script) => `Bash(bash checks/${script} *)`;

// ---- R6: the entries and their order ---------------------------------------------------------------------------

test('R6: every code gate installed gives the seven tools, the four git rules, then one rule per gate in CODE_GATES order', () => {
  // Written in reverse, so the order can only come from CODE_GATES.
  const W = worktree(CODE_GATES.map((g) => g.script).reverse());
  try {
    assert.deepEqual(allowList(W), [...SEVEN, ...FOUR, ...CODE_GATES.map((g) => checkRule(g.script))]);
    assert.deepEqual([...ALLOW_TOOLS], SEVEN);
    assert.deepEqual([...ALLOW_GIT], FOUR);
    assert.ok(Object.isFrozen(ALLOW_TOOLS) && Object.isFrozen(ALLOW_GIT));
  } finally { rmTemp(W); }
});

test('R6: a worktree with only build-test-lint.sh gives only that rule; no checks folder gives none', () => {
  const W = worktree(['build-test-lint.sh']);
  const none = tmp('none');
  try {
    assert.deepEqual(allowList(W), [...SEVEN, ...FOUR, 'Bash(bash checks/build-test-lint.sh *)']);
    assert.deepEqual(allowList(none), [...SEVEN, ...FOUR]);
  } finally { rmTemp(W, none); }
});

test('R6: a gate that is a link or a folder is left out; a plain file beside it is kept', () => {
  const W = worktree(['spec-link.sh']);
  try {
    put(path.join(W, 'real.sh'), 'x\n');
    fs.symlinkSync(path.join(W, 'real.sh'), path.join(W, 'checks', 'install-deps.sh'));
    fs.symlinkSync('missing.sh', path.join(W, 'checks', 'epic-open.sh'));
    fs.mkdirSync(path.join(W, 'checks', 'build-test-lint.sh'));
    assert.deepEqual(allowList(W), [...SEVEN, ...FOUR, 'Bash(bash checks/spec-link.sh *)']);
  } finally { rmTemp(W); }
});

test('R6: a checks folder that is a link gives no gate rule; a real one does', () => {
  const real = worktree(CODE_GATES.map((g) => g.script));
  const W = tmp('linked');
  try {
    fs.symlinkSync(path.join(real, 'checks'), path.join(W, 'checks'));
    assert.deepEqual(allowList(W), [...SEVEN, ...FOUR]);
    assert.equal(allowList(real).length, SEVEN.length + FOUR.length + CODE_GATES.length);
  } finally { rmTemp(W, real); }
});

test('R6: only the scripts of CODE_GATES are listed, not every file in checks/', () => {
  // Files the engine installs that are not code gates that run a script, and files of the session's own.
  const W = worktree(['spec-link.sh', 'verified-commits.sh', 'member-check.mjs', 'product-checkout.sh', 'risk-route.sh', 'push.sh', 'x.sh']);
  try {
    assert.deepEqual(allowList(W), [...SEVEN, ...FOUR, 'Bash(bash checks/spec-link.sh *)']);
  } finally { rmTemp(W); }
});

test('R6: the worktree must be an absolute path', () => {
  for (const bad of [undefined, null, '', 'repo', './repo', 7]) assert.throws(() => allowList(bad), TypeError, String(bad));
  const W = worktree([]);
  try { assert.doesNotThrow(() => allowList(W)); } finally { rmTemp(W); }
});

// ---- R6: no git form that can write, no shell escape ----------------------------------------------------------

test('R6: no entry lets git write or opens a shell: every Bash rule is one of the read-only git four or a plain gate script', () => {
  const W = worktree(CODE_GATES.map((g) => g.script));
  try {
    const list = allowList(W);
    const bash = list.filter((e) => e.startsWith('Bash'));
    assert.equal(bash.length, FOUR.length + CODE_GATES.length);
    for (const e of bash) {
      assert.match(e, /^Bash\((?:git (?:status|diff|log|show)|bash checks\/[a-z0-9][a-z0-9-]*\.sh) \*\)$/, e);
      // The command part holds no shell sign, glob before the last word, or path step.
      const cmd = e.slice('Bash('.length, -' *)'.length);
      assert.doesNotMatch(cmd, /[;&|`$<>(){}\\'"\n*?[\]~]|\.\./, e);
    }
    const writers = ['push', 'commit', 'reset', 'checkout', 'switch', 'restore', 'rebase', 'merge', 'cherry-pick', 'revert', 'tag', 'branch', 'add', 'rm', 'mv', 'clean', 'stash', 'apply', 'am', 'fetch', 'pull', 'clone', 'config', 'remote', 'worktree', 'update-ref', 'gc', 'notes', 'replace', 'submodule', 'init', '-c', '-C'];
    for (const w of writers) assert.ok(!bash.some((e) => e.startsWith(`Bash(git ${w}`)), `git ${w}`);
    // No catch-all and no other program.
    for (const wide of ['Bash', 'Bash(*)', 'Bash(git *)', 'Bash(bash *)', 'Bash(sh *)', 'Bash(node *)', 'Bash(npm *)', 'Bash(yad *)', 'Bash(gh *)']) assert.ok(!list.includes(wide), wide);
    // Every other entry is one of the seven tools.
    assert.deepEqual(list.filter((e) => !e.startsWith('Bash')), SEVEN);
  } finally { rmTemp(W); }
});

test('Owner decision 31: no file tool is on the list bare; each is scoped as `<Tool>(*)`', () => {
  const W = worktree(CODE_GATES.map((g) => g.script));
  try {
    const list = allowList(W);
    for (const bare of ['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit']) {
      assert.ok(!list.includes(bare), `bare ${bare}`);
      assert.equal(list.filter((e) => e === `${bare}(*)`).length, 1, `${bare}(*) once`);
    }
    // Only the two read-only search tools are bare; every other entry has a scope in brackets.
    assert.deepEqual(list.filter((e) => !/\(.+\)$/.test(e)), ['Grep', 'Glob']);
  } finally { rmTemp(W); }
});

test('R6: a gate script name with a shell sign, a space, a glob or a path step never becomes a rule, even when the file exists', () => {
  const W = worktree([]);
  try {
    const bad = ['a;b.sh', 'x y.sh', '$(id).sh', '`id`.sh', '*.sh', 'a|b.sh', 'a&b.sh', 'x.sh) Bash(git push', "a'b.sh", 'a"b.sh', 'A.sh', '-x.sh', 'x.sh\n', 'x.bash', '.sh'];
    for (const s of bad) put(path.join(W, 'checks', s), 'x\n');
    put(path.join(W, 'evil.sh'), 'x\n');
    put(path.join(W, 'checks', 'ok-gate.sh'), 'x\n');
    const gates = [...bad, '../evil.sh', null, 7, 'ok-gate.sh', 'ok-gate.sh'].map((script) => ({ name: 'g', script }));
    // The plain one is kept, once; every other is left out.
    assert.deepEqual(allowList(W, { gates }), [...SEVEN, ...FOUR, 'Bash(bash checks/ok-gate.sh *)']);
  } finally { rmTemp(W); }
});

// ---- R6a: the gate list is shared -----------------------------------------------------------------------------

test('R6a: CODE_GATES is frozen, holds only { name, script }, and leaves out verified-commits', () => {
  assert.ok(Object.isFrozen(CODE_GATES));
  assert.throws(() => { CODE_GATES.push({ name: 'x', script: 'x.sh' }); }, TypeError);
  for (const g of CODE_GATES) {
    assert.ok(Object.isFrozen(g), g.name);
    assert.deepEqual(Object.keys(g), ['name', 'script'], g.name);
    assert.throws(() => { g.script = 'push.sh'; }, TypeError, g.name);
  }
  assert.ok(!CODE_GATES.some((g) => g.name === 'verified-commits'));
  // The order `yad run checks` has always run them in (runChecks reads this list, so a swap here would move it).
  assert.deepEqual(CODE_GATES.map((g) => `${g.name}=${g.script}`), [
    'spec-link=spec-link.sh', 'commit-message=commit-message.sh', 'pr-title=pr-title.sh', 'pr-template=pr-template.sh',
    'risk-map=risk-map-check.sh', 'install-deps=install-deps.sh', 'build/test/lint=build-test-lint.sh',
    'contract-check=contract-check.sh', 'lineage-check=lineage-check.sh', 'epic-open=epic-open.sh',
    'reconcile-debt=reconcile-debt-check.sh', 'backfill=backfill-check.sh',
  ]);
  assert.equal(new Set(CODE_GATES.map((g) => g.script)).size, CODE_GATES.length, 'no script twice');
});

// A code repo with every gate installed (backfill too) and a Product, as test-run-checks.mjs builds them.
function codeWorkspace() {
  const W = tmp('ws');
  const fm = (fields) => ['---', ...Object.entries(fields).map(([k, v]) => `${k}: ${v}`), '---', ''].join('\n');
  const write = (dir, files) => { for (const [rel, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); put(path.join(dir, rel), s); } };
  const commitAll = (dir, msg, files = {}) => { write(dir, files); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', msg); };
  const init = (dir) => { fs.mkdirSync(dir, { recursive: true }); git(dir, 'init', '-q', '-b', 'main'); git(dir, 'config', 'user.name', 'alice'); git(dir, 'config', 'user.email', 'alice@corp.io'); git(dir, 'config', 'commit.gpgsign', 'false'); };
  const origin = (dir, bare) => { git(path.dirname(bare), 'init', '-q', '--bare', '-b', 'main', path.basename(bare)); git(dir, 'remote', 'add', 'origin', bare); git(dir, 'push', '-q', '-u', 'origin', 'main'); git(dir, 'remote', 'set-head', 'origin', 'main'); };
  fs.mkdirSync(path.join(W, 'remotes'));
  put(path.join(W, '.yad-workspace.json'), JSON.stringify({ version: 1, product: 'product' }));
  const product = path.join(W, 'product');
  init(product);
  commitAll(product, 'chore: seed the Product', {
    '.sdlc/product.json': JSON.stringify({ platform: 'github', default_branch: 'main' }),
    '.sdlc/repos.json': JSON.stringify({ repos: [{ name: 'backend', path: '../backend' }] }),
    'epics/EP-demo/epic.md': `${fm({ epic: 'EP-demo', type: 'feature' })}\n# EP-demo\n`,
    'epics/EP-demo/stories/EP-demo-S01.md': `${fm({ story: 'EP-demo-S01', status: 'in-progress' })}\n# S01\n`,
  });
  origin(product, path.join(W, 'remotes/product.git'));
  const backend = path.join(W, 'backend');
  init(backend);
  fs.mkdirSync(path.join(backend, 'checks'));
  for (const sk of ['yad-checks', 'yad-pr-template', 'yad-backfill']) {
    const from = path.join(ROOT, 'skills', sk, 'templates', 'checks');
    for (const f of fs.readdirSync(from)) put(path.join(backend, 'checks', f), fs.readFileSync(path.join(from, f)));
  }
  commitAll(backend, 'chore: wire the gates', {
    '.gitignore': '.yad/\n',
    '.sdlc/product-link.json': JSON.stringify({ git_url: path.join(W, 'remotes/product.git'), path: '.yad/product', default_branch: 'main' }),
    'specs/EP-demo-S01/link.md': fm({ story: 'EP-demo-S01', epic: 'EP-demo', 'product-repo': '../../.yad/product' }),
  });
  origin(backend, path.join(W, 'remotes/backend.git'));
  git(backend, 'checkout', '-q', '-b', 'feature');
  commitAll(backend, 'feat: add thing\n\nTask: EP-demo-S01-T01', { 'src/thing.js': 'x\n' });
  return { W, backend };
}

test('R6a: the CODE_GATES names are the --json gates of a code repo run, in order, without verified-commits', () => {
  const { W, backend } = codeWorkspace();
  try {
    const r = spawnSync(process.execPath, [YAD, 'run', 'checks', '--no-build', '--json'], { cwd: backend, env: { ...ENV, PWD: backend, YAD_NO_REPORT: '1', YAD_NO_UPDATE_CHECK: '1' }, encoding: 'utf8' });
    const json = JSON.parse(r.stdout);
    const names = json.gates.map((g) => g.name);
    // verified-commits is in the run (it fails on the unsigned test commits), and only it is left out.
    assert.ok(names.includes('verified-commits'), names.join(','));
    // And it still runs where it always has: just before backfill.
    assert.equal(names.indexOf('verified-commits'), names.indexOf('backfill') - 1, names.join(','));
    assert.deepEqual(names.filter((n) => n !== 'verified-commits'), CODE_GATES.map((g) => g.name));
    // Every script of the list is what the run found installed: none was skipped as missing.
    for (const g of json.gates) assert.doesNotMatch(g.reason ?? '', /is not installed here/, g.name);
    // The allow-list of that worktree has a rule for each.
    assert.deepEqual(allowList(backend).slice(SEVEN.length + FOUR.length), CODE_GATES.map((g) => checkRule(g.script)));
  } finally { rmTemp(W); }
});

// Each gate script replaced by a fake that writes one line to `log`: its own name, CI as it saw it, then its words.
function fakeGates(backend, log) {
  const body = `#!/usr/bin/env bash\n{ printf '%s\\t%s' "$(basename "$0")" "\${CI:-}"; for a in "$@"; do printf '\\t%s' "$a"; done; printf '\\n'; } >> '${log}'\n`;
  for (const g of CODE_GATES) put(path.join(backend, 'checks', g.script), body);
}
const readLog = (log) => {
  let text = '';
  try { text = fs.readFileSync(log, 'utf8'); } catch { /* no gate ran */ }
  return Object.fromEntries(text.split('\n').filter(Boolean).map((l) => { const [script, ci, ...args] = l.split('\t'); return [script, { ci, args }]; }));
};

test('R6a: runChecks hands each CODE_GATES script the words it always has; pr-template waits for its text', () => {
  const { W, backend } = codeWorkspace();
  try {
    const log = path.join(W, 'argv.log');
    fakeGates(backend, log);
    const bodyFile = path.join(W, 'body.md');
    put(bodyFile, '## Summary\nx\n');
    const env = { ...ENV, PWD: backend, YAD_NO_REPORT: '1', YAD_NO_UPDATE_CHECK: '1' };
    spawnSync(process.execPath, [YAD, 'run', 'checks', '--title', 'feat: a thing', '--body', bodyFile, '--json'], { cwd: backend, env, encoding: 'utf8' });
    const seen = readLog(log);
    const base = 'origin/main';
    const want = {
      'spec-link.sh': [base],
      'commit-message.sh': ['--profile', 'code', base],
      'pr-title.sh': ['--profile', 'code', 'feat: a thing'],
      'pr-template.sh': ['--profile', 'code', bodyFile],
      'risk-map-check.sh': [base],
      'install-deps.sh': [base],
      'build-test-lint.sh': [base],
      'contract-check.sh': [base],
      'lineage-check.sh': [base],
      'epic-open.sh': [base],
      'reconcile-debt-check.sh': [base],
      'backfill-check.sh': [base],
    };
    assert.deepEqual(Object.keys(seen).sort(), CODE_GATES.map((g) => g.script).sort(), 'every gate ran once');
    for (const [script, args] of Object.entries(want)) assert.deepEqual(seen[script].args, args, script);
    // Only the two build gates get CI=true, as the CI build job sets it.
    for (const g of CODE_GATES) assert.equal(seen[g.script].ci, ['install-deps.sh', 'build-test-lint.sh'].includes(g.script) ? 'true' : '', g.script);

    // With no --title the one commit's subject is the title; with no --body pr-template is skipped, not run with
    // an empty word; --no-build skips the two build gates.
    rmTemp(log);
    spawnSync(process.execPath, [YAD, 'run', 'checks', '--no-build', '--json'], { cwd: backend, env, encoding: 'utf8' });
    const again = readLog(log);
    assert.deepEqual(again['pr-title.sh'].args, ['--profile', 'code', 'feat: add thing']);
    for (const s of ['pr-template.sh', 'install-deps.sh', 'build-test-lint.sh']) assert.equal(again[s], undefined, s);
    assert.deepEqual(again['commit-message.sh'].args, ['--profile', 'code', base]);
  } finally { rmTemp(W); }
});

// ---- R6: the guard judges every entry, and allows each rule's command -----------------------------------------

// A git Product and a git `engine` repo registered beside it, and an empty home (as test-auto-run-guard.mjs does).
function runSandbox() {
  const T = tmp('guard');
  const product = path.join(T, 'product');
  const engine = path.join(T, 'engine');
  const home = path.join(T, 'home');
  fs.mkdirSync(home);
  for (const d of [product, engine]) {
    fs.mkdirSync(d, { recursive: true });
    git(d, 'init', '-q', '-b', 'main');
    git(d, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x');
  }
  fs.mkdirSync(path.join(product, '.sdlc'));
  put(path.join(product, '.sdlc', 'product.json'), JSON.stringify({ platform: 'github' }));
  put(path.join(product, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'engine', path: '../engine', default_branch: 'main' }] }));
  const verdict = async (payload) => (await runCallVerdict(payload, { root: product, env: { ...ENV, YAD_AUTOPILOT_RUN: 'G-x/r1' }, home })).verdict;
  return { engine, verdict, done: () => rmTemp(T) };
}
const UNKNOWN = /is not one a run session may use/;
const toolPayload = (tool, dir) => {
  const file = path.join(dir, 'src', 'a.mjs');
  const input = {
    Read: { file_path: file }, Grep: { pattern: 'x', path: dir }, Glob: { pattern: '**/*.mjs', path: dir },
    Edit: { file_path: file, old_string: 'a', new_string: 'b' }, Write: { file_path: file, content: 'b' },
    MultiEdit: { file_path: file, edits: [{ old_string: 'a', new_string: 'b' }] }, NotebookEdit: { notebook_path: path.join(dir, 'n.ipynb'), new_source: 'x' },
  }[tool] ?? { file_path: file };
  return { hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: dir };
};
const bashPayload = (command, cwd) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd });

test('R6: each of the seven tools is one the guard judges in a run; a tool it does not know is refused by name', async () => {
  const s = runSandbox();
  try {
    const names = ALLOW_TOOLS.map(toolName);
    assert.deepEqual(names, ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
    for (const tool of names) {
      const v = await s.verdict(toolPayload(tool, s.engine));
      assert.doesNotMatch(v.message ?? '', UNKNOWN, tool);
      assert.equal(v.allow, true, `${tool}: ${v.message}`);
    }
    // The control: a tool not on the guard's lists is refused as unknown, so the check above can fail.
    for (const tool of ['WebFetch', 'Task', 'read']) assert.match((await s.verdict(toolPayload(tool, s.engine))).message ?? '', UNKNOWN, tool);
  } finally { s.done(); }
});

test('R6: the guard allows one command per Bash rule, and refuses git that writes, a compound with a push, and the Owner decision 7 forms', async () => {
  const s = runSandbox();
  try {
    const allowed = ['git status', 'git diff', 'git log -1', 'git show HEAD', ...CODE_GATES.map((g) => `bash checks/${g.script} origin/main`)];
    for (const c of allowed) {
      const v = await s.verdict(bashPayload(c, s.engine));
      assert.equal(v.allow, true, `${c}: ${v.message}`);
    }
    const refused = ['git push origin main', 'git commit -m x', 'git status && git push origin main', 'git diff --output=/tmp/x', 'git log --output=/tmp/x', 'git diff --ext-diff'];
    for (const c of refused) assert.equal((await s.verdict(bashPayload(c, s.engine))).allow, false, c);
  } finally { s.done(); }
});
