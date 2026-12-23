// EP-autopilot-run-S02: the guard inside an Autopilot run. Every tool call is judged (R5), stopped means stopped
// (R4), edits stay in the worktree and away from the safeguards (R6), and an error or the switch-off variable never
// lets a call through (R2, R3). Verdicts are checked through `runCallVerdict`; the real hook is started only for
// calls that write no stop record, so no test sends a desktop notice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_PLATFORM_READ = '0';
process.env.YAD_CAPTURE = '0';
delete process.env.YAD_AUTOPILOT_RUN;

const H = await import('./hook.mjs');
const { STOP_FILE } = await import('./auto/lock.mjs');
const YAD = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'yad.mjs');
const RUN = { YAD_AUTOPILOT_RUN: 'G-x/r1' };
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const g = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { stdio: 'pipe', env: gitEnv }).toString().trim();

// A git Product and a git `engine` repo registered beside it, and a home with nothing in it.
function runSandbox() {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-run-guard-')));
  const product = path.join(T, 'product');
  const engine = path.join(T, 'engine');
  const home = path.join(T, 'home');
  fs.mkdirSync(home);
  for (const d of [product, engine]) {
    fs.mkdirSync(d, { recursive: true });
    g(d, 'init', '-q', '-b', 'main');
    g(d, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x');
  }
  fs.mkdirSync(path.join(product, '.sdlc'));
  fs.writeFileSync(path.join(product, '.sdlc', 'product.json'), JSON.stringify({ platform: 'github' }));
  fs.writeFileSync(path.join(product, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'engine', path: '../engine', default_branch: 'main' }] }));
  const stopFile = path.join(g(product, 'rev-parse', '--path-format=absolute', '--git-common-dir'), STOP_FILE);
  const verdict = (payload, opts = {}) => H.runCallVerdict(payload, { root: product, env: RUN, home, ...opts });
  return { T, product, engine, home, stopFile, verdict, done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
const bash = (command, cwd) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd });
const edit = (file, cwd, tool = 'Edit') => ({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: tool === 'NotebookEdit' ? { notebook_path: file, new_source: 'x' } : { file_path: file, old_string: 'a', new_string: 'b' }, cwd });

// ---- R5 / TC-14: every tool call is judged, by its exact tool name --------------------------------------------

test('TC-14: a payload with no readable tool name is refused in a run, Cursor\'s shell payload included', async () => {
  const s = runSandbox();
  try {
    for (const p of [null, undefined, 'x', 7, [], {}, { tool_name: 5 }, { tool_name: '' }, { hook_event_name: 'beforeShellExecution', command: 'ls', cwd: s.engine }]) {
      const { verdict } = await s.verdict(p);
      assert.equal(verdict.allow, false, JSON.stringify(p));
      assert.match(verdict.message, /inside an Autopilot run/);
      assert.equal(verdict.stop, undefined, 'a refusal, not a stop');
    }
  } finally { s.done(); }
});

test('TC-14: the shell\'s command is judged with the run\'s rules; an empty command is refused', async () => {
  const s = runSandbox();
  try {
    for (const c of [undefined, '', '   ']) assert.equal((await s.verdict(bash(c, s.engine))).verdict.allow, false, String(c));
    const ok = await s.verdict(bash('git status', s.engine));
    assert.equal(ok.verdict.allow, true);
    assert.equal(ok.ctx.repo, 'engine');
    // The run's rules apply: `yad unkill` passes outside a run, never inside one.
    assert.equal((await s.verdict(bash('yad unkill', s.engine))).verdict.allow, false);
    // What the worker was handed: the command, in a run, with this run's context.
    const seen = [];
    await s.verdict(bash('npm test', s.engine), { judge: async (c, pre, o) => { seen.push([c, o.inRun, o.run.goalId]); return { verdict: { allow: true }, pre: { preapproved: true } }; } });
    assert.deepEqual(seen, [['npm test', true, 'G-x']]);
    // Pre-approval is kept only after an allow.
    const refused = await s.verdict(bash('x', s.engine), { judge: async () => ({ verdict: { allow: false, message: 'no' }, pre: { preapproved: true } }) });
    assert.equal(refused.pre, null);
  } finally { s.done(); }
});

test('TC-14: reads pass, a read of a secret file is an S4 stop, four harmless tools pass, every other tool is refused by name', async () => {
  const s = runSandbox();
  try {
    for (const tool of ['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']) {
      assert.equal((await s.verdict({ tool_name: tool, tool_input: { path: path.join(s.engine, 'src') }, cwd: s.engine })).verdict.allow, true, tool);
    }
    for (const secret of ['.env', 'config/.env.local', 'id.pem', 'deploy.key', 'secrets.json']) {
      const { verdict } = await s.verdict({ tool_name: 'Read', tool_input: { file_path: path.join(s.engine, secret) }, cwd: s.engine });
      assert.equal(verdict.allow, false, secret);
      assert.equal(verdict.stop.rule, 'S4', secret);
      assert.equal(verdict.stop.trigger, 'Read of a secret file', 'no path or value in the trigger');
    }
    // Review: a link to a secret, and a Grep or Glob that chooses secret files by name.
    fs.writeFileSync(path.join(s.engine, '.env'), 'K=v');
    fs.symlinkSync('.env', path.join(s.engine, 'notes.txt'));
    assert.equal((await s.verdict({ tool_name: 'Read', tool_input: { file_path: path.join(s.engine, 'notes.txt') }, cwd: s.engine })).verdict.stop?.rule, 'S4', 'a link to .env');
    for (const [tool, input] of [['Grep', { pattern: 'K', path: s.engine, glob: '.env' }], ['Grep', { pattern: 'K', glob: '**/*.pem' }], ['Glob', { pattern: '**/.env*' }], ['Glob', { pattern: 'config/secrets*' }]]) {
      assert.equal((await s.verdict({ tool_name: tool, tool_input: input, cwd: s.engine })).verdict.stop?.rule, 'S4', JSON.stringify(input));
    }
    assert.equal((await s.verdict({ tool_name: 'Grep', tool_input: { pattern: '.env', glob: '*.mjs', path: s.engine }, cwd: s.engine })).verdict.allow, true, 'Grep looking for the text .env');
    for (const tool of ['TodoWrite', 'Skill', 'BashOutput', 'KillShell']) assert.equal((await s.verdict({ tool_name: tool, tool_input: {}, cwd: s.engine })).verdict.allow, true, tool);
    for (const tool of ['mcp__github__merge_pull_request', 'Task', 'Agent', 'WebFetch', 'WebSearch', 'read', 'bash', 'SomeNewTool']) {
      const { verdict } = await s.verdict({ tool_name: tool, tool_input: { command: 'ls', file_path: 'a' }, cwd: s.engine });
      assert.equal(verdict.allow, false, tool);
      assert.ok(verdict.message.includes(`\`${tool}\``), `${tool} is named: ${verdict.message}`);
      assert.equal(verdict.stop, undefined, tool);
    }
  } finally { s.done(); }
});

// ---- R6 / TC-10: edits stay in the worktree, away from the safeguards ------------------------------------------

test('TC-10: an edit inside the worktree passes; an S5 path or a path in .git is an S5 stop', async () => {
  const s = runSandbox();
  try {
    for (const tool of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) assert.equal((await s.verdict(edit(path.join(s.engine, 'src/a.mjs'), s.engine, tool))).verdict.allow, true, tool);
    assert.equal((await s.verdict(edit('src/a.mjs', path.join(s.engine)))).verdict.allow, true, 'a relative path');
    fs.symlinkSync('.github/workflows/evil.yml', path.join(s.engine, 'dang-s5'));
    assert.equal((await s.verdict(edit(path.join(s.engine, 'dang-s5'), s.engine, 'Write'))).verdict.stop?.rule, 'S5', 'a dangling link to a new S5 file');
    fs.symlinkSync('.git', path.join(s.engine, 'g'));
    assert.equal((await s.verdict(edit(path.join(s.engine, 'g/config'), s.engine))).verdict.stop?.rule, 'S5', 'a link to .git');
    for (const p of ['cli/hook.mjs', 'cli/agent-guard.mjs', 'cli/auto/run.mjs', '.github/workflows/ci.yml', 'checks/spec-link.sh', 'hooks/agent-guard.mjs', '.claude/settings.json', '.claude/hooks.json', '.Claude/agents/x.md', 'CLI/Hook.mjs', '.git/hooks/pre-commit', '.git/config', 'sub/.git/HEAD', '.GIT/config']) {
      const { verdict } = await s.verdict(edit(path.join(s.engine, p), s.engine));
      assert.equal(verdict.allow, false, p);
      assert.equal(verdict.stop?.rule, 'S5', p);
    }
  } finally { s.done(); }
});

test('TC-10: an edit outside the worktree is refused: another repo, the home folder, a link that leads out, or no worktree at all', async () => {
  const s = runSandbox();
  try {
    const outside = [path.join(s.product, 'epics/EP-x/epic.md'), path.join(s.home, '.gitconfig'), '~/.claude/settings.json', path.join(s.T, 'x.md'), '../product/.sdlc/state.json', s.engine];
    for (const p of outside) {
      const { verdict } = await s.verdict(edit(p, s.engine));
      assert.equal(verdict.allow, false, p);
      assert.equal(verdict.stop, undefined, `${p}: a refusal, not a stop`);
      assert.match(verdict.message, /outside the worktree/, p);
    }
    fs.symlinkSync(s.product, path.join(s.engine, 'link'));
    assert.equal((await s.verdict(edit(path.join(s.engine, 'link/notes.md'), s.engine))).verdict.allow, false, 'a link that leads out of the worktree');
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-run-nogit-'));
    try {
      const { verdict } = await s.verdict(edit(path.join(bare, 'a.md'), bare));
      assert.equal(verdict.allow, false);
      assert.match(verdict.message, /outside a git worktree/);
    } finally { fs.rmSync(bare, { recursive: true, force: true }); }
    assert.equal((await s.verdict({ tool_name: 'Write', tool_input: { content: 'x' }, cwd: s.engine })).verdict.allow, false, 'an edit that names no file');
    // Review: a dangling link is judged by where it points, so a Write through it cannot create a file outside.
    fs.symlinkSync('../outside/new.txt', path.join(s.engine, 'dang'));
    assert.match((await s.verdict(edit(path.join(s.engine, 'dang'), s.engine, 'Write'))).verdict.message, /outside the worktree/, 'a dangling link that leads out');
    // `..` after a link is taken from where the link leads, as the system does.
    fs.mkdirSync(path.join(s.product, 'deep'));
    fs.symlinkSync(path.join(s.product, 'deep'), path.join(s.engine, 'in'));
    assert.match((await s.verdict(edit('in/../x.md', s.engine, 'Write'))).verdict.message, /outside the worktree/, 'link/.. leaves the worktree');
    // A link loop cannot be followed: refused.
    fs.symlinkSync('loop2', path.join(s.engine, 'loop1'));
    fs.symlinkSync('loop1', path.join(s.engine, 'loop2'));
    assert.match((await s.verdict(edit(path.join(s.engine, 'loop1'), s.engine, 'Write'))).verdict.message, /cannot be followed/);
  } finally { s.done(); }
});

test('TC-10: inside the worktree, the edit guards that exist still refuse (the choice, the run log, the stop file)', async () => {
  const s = runSandbox();
  try {
    for (const [p, re] of [['autopilot/G-x/decision.json', /Autopilot choice/], ['autopilot/G-x/run-log.jsonl', /run log/], [`notes/${STOP_FILE}`, /Autopilot stop is the person's/]]) {
      const { verdict } = await s.verdict(edit(path.join(s.engine, p), s.engine, 'Write'));
      assert.equal(verdict.allow, false, p);
      assert.match(verdict.message, re, p);
    }
  } finally { s.done(); }
});

// ---- R4 / TC-15: stopped means stopped -------------------------------------------------------------------------

test('TC-15: while stopped every tool call is refused, reads included, except `yad auto stop` without --clear', async () => {
  const s = runSandbox();
  try {
    fs.writeFileSync(s.stopFile, JSON.stringify({ on: true, reason: 'the owner stopped it', date: '2026-12-22' }));
    for (const p of [bash('git status', s.engine), { tool_name: 'Read', tool_input: { file_path: path.join(s.engine, 'a.md') }, cwd: s.engine }, { tool_name: 'TodoWrite', tool_input: {}, cwd: s.engine }, edit(path.join(s.engine, 'a.md'), s.engine), null]) {
      const { verdict } = await s.verdict(p);
      assert.equal(verdict.allow, false, JSON.stringify(p));
      assert.match(verdict.message, /Autopilot is stopped \(the owner stopped it\)/);
    }
    for (const c of ['yad auto stop', '  yad auto stop --reason again', 'yad  auto  stop --json']) assert.equal((await s.verdict(bash(c, s.engine))).verdict.allow, true, c);
    for (const c of ['yad auto stop --clear', 'yad auto stop "--clear"', 'yad auto stop; git push', 'yad auto stop && rm -rf x', 'yad auto stop | sh', 'yad auto stop $(git push)', 'yad auto stop `x`', 'yad auto stop\ngit push', 'yad auto stop > f', 'yad auto stopx', 'yad auto status',
      // Review: quotes, escapes and globs that the shell turns into `--clear`.
      'yad auto stop --cl""ear', "yad auto stop --c'lear'", 'yad auto stop "--"clear', 'yad auto stop --cl\\ear', 'yad auto stop --cl*', 'yad auto stop --cle?r', 'yad auto stop --{clear,x}']) {
      assert.equal((await s.verdict(bash(c, s.engine))).verdict.allow, false, JSON.stringify(c));
    }
    // A stop file that cannot be read counts as stopped.
    fs.writeFileSync(s.stopFile, '{ not json');
    assert.match((await s.verdict(bash('git status', s.engine))).verdict.message, /Autopilot is stopped \(the stop file could not be read\)/);
    // Cleared: calls are judged again.
    fs.writeFileSync(s.stopFile, JSON.stringify({ on: false }));
    assert.equal((await s.verdict(bash('git status', s.engine))).verdict.allow, true);
  } finally { s.done(); }
});

test('TC-15: the committed kill switch stops a run too, and no Product found counts as stopped', async () => {
  const s = runSandbox();
  try {
    fs.writeFileSync(path.join(s.product, '.sdlc', 'automation.json'), JSON.stringify({ kill: { on: true, reason: 'kill', date: '2026-12-22' } }));
    assert.equal((await s.verdict(bash('git status', s.engine))).verdict.allow, false, 'the kill switch');
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-run-noproduct-'));
    try {
      const { verdict, ctx } = await H.runCallVerdict(bash('git status', bare), { root: bare, env: RUN, home: s.home });
      assert.equal(verdict.allow, false);
      assert.match(verdict.message, /no Product was found/);
      assert.equal(ctx.goalId, null, 'and no goal to write a stop record to');
      assert.equal((await H.runCallVerdict(bash('yad auto stop', bare), { root: bare, env: RUN, home: s.home })).verdict.allow, true);
    } finally { fs.rmSync(bare, { recursive: true, force: true }); }
  } finally { s.done(); }
});

test('onlyAutoStop: only `yad auto stop`, with options, and nothing a shell would run beside it', () => {
  for (const c of ['yad auto stop', 'yad auto stop --reason x', ' yad auto stop ', 'yad auto stop --reason=a-b.c', 'yad auto stop --clearly']) assert.equal(H.onlyAutoStop(c), true, c);
  for (const c of [null, undefined, '', 'yad auto stop --clear', "yad auto stop '--clear'", 'yad auto stop --clear=1', 'sudo yad auto stop', 'yad auto stop \\\n; x', 'yad auto stop & x', 'yad auto stop || x', 'yad auto stop --clear=1', 'yad auto stop "x"', 'yad auto stop ~/x']) assert.equal(H.onlyAutoStop(c), false, String(c));
});

// ---- R2, R3, R13: the real hook --------------------------------------------------------------------------------

function hook(s, input, { env = {}, format = null, cwd = s.engine } = {}) {
  return spawnSync(process.execPath, [YAD, 'hook', 'agent-guard', ...(format ? ['--format', format] : [])], {
    input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', cwd,
    env: { ...process.env, HOME: s.home, CLAUDE_PROJECT_DIR: s.product, YAD_HOOK_DISABLE: '', ...env }, timeout: 30_000,
  });
}

test('R2, R3: in a run the hook refuses (exit 2) a payload it cannot read, an error, and a refused tool, even with YAD_HOOK_DISABLE set', () => {
  const s = runSandbox();
  try {
    for (const input of ['', 'not json', '{}', JSON.stringify({ tool_name: 'WebFetch', tool_input: { url: 'https://x' }, cwd: s.engine })]) {
      for (const disable of ['', '1']) {
        const r = hook(s, input, { env: { ...RUN, YAD_HOOK_DISABLE: disable } });
        assert.equal(r.status, 2, `${input} disable=${disable}: ${r.stderr}`);
        assert.match(r.stderr, /inside an Autopilot run/);
      }
    }
    // A context that cannot be worked out (a cwd git cannot be handed) refuses: exit 2, never exit 1.
    const odd = hook(s, { tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: 'a\u0000b' }, { env: RUN });
    assert.equal(odd.status, 2, odd.stderr);
    // A read command still passes, and is still pre-approved (inside the project folder, as outside a run).
    const ok = hook(s, bash('git status', s.product), { env: RUN, cwd: s.product });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /pre-approved/);
    // Cursor: a deny on stdout, exit 0, for its own shell payload too.
    const cur = hook(s, { hook_event_name: 'beforeShellExecution', command: 'ls', cwd: s.engine }, { env: RUN, format: 'cursor' });
    assert.equal(cur.status, 0);
    assert.equal(JSON.parse(cur.stdout).permission, 'deny');
  } finally { s.done(); }
});

test('R13: outside a run nothing changes: no payload, an MCP tool or a disabled hook all pass', () => {
  const s = runSandbox();
  try {
    for (const input of ['', 'not json', '{}', JSON.stringify({ tool_name: 'WebFetch', tool_input: { url: 'https://x' } })]) assert.equal(hook(s, input).status, 0, input);
    assert.equal(hook(s, bash('gh pr merge 5', s.engine), { env: { YAD_HOOK_DISABLE: '1' } }).status, 0, 'switched off outside a run');
    assert.equal(hook(s, bash('gh pr merge 5', s.engine)).status, 2, 'and on when not switched off');
    assert.equal(hook(s, bash('yad unkill', s.engine)).status, 0, 'the run\'s rules are not applied');
  } finally { s.done(); }
});

test('R2: any error while judging a call in a run refuses it, and a stop is recorded once', async () => {
  const s = runSandbox();
  try {
    const boom = await H.runCallAnswer(bash('npm test', s.engine), { root: s.product, env: RUN, home: s.home, judge: async () => { throw new Error('worker gone'); } });
    assert.equal(boom.verdict.allow, false);
    assert.match(boom.verdict.message, /could not be judged.*worker gone/);
    const seen = [];
    const st = await H.runCallAnswer(edit(path.join(s.engine, 'cli/hook.mjs'), s.engine), { root: s.product, env: RUN, home: s.home }, { record: async (stop, ctx) => { seen.push([stop.rule, ctx.goalId]); } });
    assert.equal(st.verdict.allow, false);
    assert.deepEqual(seen, [['S5', 'G-x']]);
    const failing = await H.runCallAnswer(edit(path.join(s.engine, 'cli/hook.mjs'), s.engine), { root: s.product, env: RUN, home: s.home }, { record: async () => { throw new Error('disk full'); } });
    assert.equal(failing.verdict.allow, false, 'a record that fails still refuses');
  } finally { s.done(); }
});

test('realTarget: each part is followed through its links, as the system does', () => {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yad-real-')));
  try {
    fs.mkdirSync(path.join(T, 'a/b'), { recursive: true });
    fs.symlinkSync(path.join(T, 'a/b'), path.join(T, 'l'));
    assert.equal(H.realTarget('l/c.txt', T), path.join(T, 'a/b/c.txt'));
    assert.equal(H.realTarget('l/../x', T), path.join(T, 'a/x'));
    assert.equal(H.realTarget(path.join(T, 'new/dir/f'), T), path.join(T, 'new/dir/f'));
    fs.symlinkSync('missing/f', path.join(T, 'd'));
    assert.equal(H.realTarget('d', T), path.join(T, 'missing/f'));
    for (const bad of ['', null, 'a\0b']) assert.equal(H.realTarget(bad, T), null, String(bad));
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- R8-R10 / TC-08, TC-09, TC-11, TC-12: git, gh, glab and yad only read in a run -------------------------------

const G = await import('./agent-guard.mjs');
const CTX = { goalId: 'G-x', runId: 'r1', product: '/p', productFound: true, repo: 'engine', branch: 'feat/x', pushed: true, defaultBranch: 'main', defaultBranches: { engine: 'main', Product: 'main' } };
const inRunWith = (ctx, line) => {
  const was = G.setGuardRun(ctx);
  try { return G.agentGuardDecision(line); } finally { G.setGuardRun(was); }
};
const inRun = (line) => inRunWith(CTX, line);
// A refusal: not allowed, and no stop record.
const refusedOnly = (line) => {
  const v = inRun(line);
  assert.equal(v.allow, false, line);
  assert.equal(v.stop, undefined, `${line}: a refusal, not a stop`);
  return v;
};

test('TC-08: with the marker set, `git push origin x` is refused with the lock off, the Product unreadable, or the lock unreadable', async () => {
  const s = runSandbox();
  try {
    const lockOff = await s.verdict(bash('git push origin x', s.engine));
    assert.equal(lockOff.verdict.allow, false);
    assert.equal(lockOff.ctx.goalId, 'G-x', 'the session counts as in a run');
    fs.mkdirSync(path.join(s.home, '.config', 'yadflow', 'autopilot-owner'), { recursive: true });
    assert.equal((await s.verdict(bash('git push origin x', s.engine))).verdict.allow, false, 'the lock file cannot be read');
    fs.writeFileSync(path.join(s.product, '.sdlc', 'product.json'), '{ not json');
    assert.equal((await s.verdict(bash('git push origin x', s.engine))).verdict.allow, false, 'the Product cannot be read');
    const none = path.join(s.T, 'nowhere');
    fs.mkdirSync(none);
    assert.equal((await s.verdict(bash('git push origin x', s.engine), { root: none })).verdict.allow, false, 'no Product found');
  } finally { s.done(); }
});

test('TC-09, TC-11, TC-12: in a run the outward acts are refused, and `yad auto stop --reason x` passes', async () => {
  const s = runSandbox();
  try {
    // On a task branch: a bare push is refused, not stopped. A PR merge, or a push on the default branch, is an S2
    // stop (R7, TC-13 below).
    g(s.engine, 'switch', '-q', '-c', 'feat/x');
    for (const c of ['git commit -m x', 'git push', 'gh pr create', 'yad build step EP-x-S01 --repo engine implement done', 'yad checkpoint',
      'yad auto plan G-x', 'yad auto calibrate', 'yad auto choose G-x autopilot', 'yad auto run G-x', 'yad auto resume G-x', 'yad auto stop --clear',
      "yad build step EP-x-S01 --repo engine implement done --actor '{\"kind\":\"agent\"}'"]) {
      const { verdict } = await s.verdict(bash(c, s.engine));
      assert.equal(verdict.allow, false, c);
      assert.equal(verdict.stop, undefined, `${c}: a refusal, not a stop`);
    }
    assert.equal((await s.verdict(bash('yad auto stop --reason x', s.engine))).verdict.allow, true);
  } finally { s.done(); }
});

test('R8: git is an allow-list in a run; branch, config, checkout and switch only read or change branch', () => {
  for (const ok of ['git status', 'git diff HEAD~1', 'git log --oneline -5', 'git show HEAD', 'git blame cli/x.mjs', 'git grep -n foo', 'git ls-files', 'git ls-tree HEAD',
    'git cat-file -p HEAD', 'git rev-parse HEAD', 'git merge-base main HEAD', 'git describe', 'git shortlog -sn', 'git add cli/x.mjs', 'git rm cli/y.mjs', 'git mv a b',
    'git restore cli/x.mjs', 'git stash', 'git stash pop', 'git checkout feat/y', 'git checkout -- cli/x.mjs', 'git switch feat/y', 'git branch', 'git branch --list',
    'git branch -a', 'git branch -r', 'git branch --show-current', 'git branch -v', 'git config --get user.name', 'git config --list', 'git config -l',
    'git config --get-regexp alias', 'git -C ../other status', 'git --no-pager log', 'git']) {
    assert.equal(inRun(ok).allow, true, ok);
  }
  for (const no of ['git commit -m x', 'git push origin feat/x', 'git merge feat/y', 'git rebase main', 'git rebase --continue', 'git reset HEAD~1', 'git fetch origin',
    'git pull', 'git tag v1', 'git cherry-pick abc', 'git revert abc', 'git am x.patch', 'git apply x.patch', 'git worktree add ../w', 'git remote add x y', 'git notes add',
    'git co feat/y', 'git checkout -b y', 'git checkout -B y', 'git checkout -fb y', 'git checkout --orphan y', 'git checkout --orp y', 'git switch -c y', 'git switch -C y',
    'git switch --create y', 'git switch --cr y', 'git switch --force-create y', 'git branch y', 'git branch -f release HEAD', 'git branch -D y', 'git branch --list y',
    'git config user.name x', 'git config --unset user.name', 'git config --get x --add y', 'git config --global core.sshCommand x',
    'git -c core.fsmonitor=x status', 'git --attr-source status log', 'git --git-dir=../r/.git status', 'git --exec-path=/x status',
    'git grep -Ox foo', 'git grep --open-files-in-pager=x foo', 'git log --output=/tmp/x', 'git diff --ext-diff', 'git diff --no-index /etc/hosts x',
    'git-push origin x', '/usr/libexec/git-core/git-push origin x', 'h\u0075b push', '/usr/local/bin/h\u0075b commit -m x', 'GIT push origin x', '/usr/bin/Git commit -m x',
    "bash -c 'git commit -m x'", 'npm test && git commit -m x', 'env git push origin x', 'command git commit -m x',
    // Review: what makes git run another program, through a variable; and the other ways to make a branch.
    'GIT_EXTERNAL_DIFF="git push origin HEAD #" git diff', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.fsmonitor GIT_CONFIG_VALUE_0=x git status',
    'GIT_EDITOR="git push" git add -e', "GIT_CONFIG_PARAMETERS=\"'core.fsmonitor=x'\" git status", 'export GIT_EXTERNAL_DIFF=x; git diff',
    'set -a; GIT_EXTERNAL_DIFF=x; git diff', 'env GIT_SSH_COMMAND=x git status', 'EDITOR=x git add -e', 'PAGER=x git log',
    'git stash branch nb', 'git checkout -t origin/x', 'git checkout --track origin/x', 'git switch -t origin/x', 'git switch --guess foo']) {
    // Refused; a few (a rebase, a reset) are S1 stops first, as before.
    assert.equal(inRun(no).allow, false, no);
  }
  for (const no of ['git commit -m x', 'git push origin feat/x', 'git merge feat/y', 'git fetch origin', 'git checkout -b y', 'git config user.name x', 'git-push origin x', 'GIT push origin x']) refusedOnly(no);
  assert.match(refusedOnly('git commit -m x').message, /inside an Autopilot run, `git commit` is not the session's to run.*the runner commits/);
});

test('R9: gh and glab only read in a run, and only -R / --repo may come before the command words', () => {
  for (const ok of ['gh pr view 5', 'gh issue view 3', 'gh run view 9', 'gh release view v1', 'gh repo view', 'gh pr list', 'gh issue list', 'gh run list', 'gh release list',
    'gh pr status', 'gh pr checks 5', 'gh pr diff 5', 'gh issue status', 'gh run watch 9', 'gh search issues x', 'gh -R o/r pr view 5', 'gh pr --repo o/r view 5',
    'gh --repo=o/r pr list', 'gh api repos/o/e/pulls/5', 'gh api -X GET repos/o/e/pulls', 'gh api --paginate repos/o/e/issues',
    'glab mr view 1', 'glab issue view 1', 'glab ci view', 'glab repo view', 'glab mr list', 'glab issue list', 'glab ci list', 'glab mr diff 1', 'glab ci status',
    'glab api projects/1/merge_requests']) {
    assert.equal(inRun(ok).allow, true, ok);
  }
  for (const no of ['gh pr create', 'gh pr edit 5 --title x', 'gh pr comment 5 -b x', 'gh pr close 5', 'gh pr ready 5', 'gh pr checkout 5', 'gh issue create', 'gh issue comment 3 -b x',
    'gh release create v1', 'gh repo clone o/r', 'gh workflow run ci', 'gh run rerun 9', 'gh auth status', 'gh alias set co pr checkout', 'gh co 5', 'gh pr merge --help',
    'gh pr -A view merge 5', 'gh --hostname x pr view', 'gh api graphql -f query=x', 'gh api graphql', 'gh api -X POST repos/o/e/issues', 'gh api repos/o/e/issues -f title=x',
    'gh api --input x.json repos/o/e/issues', 'gh api repos/o/e/actions/secrets', 'gh --version',
    'glab mr create', 'glab mr note 1 -m x', 'glab ci run', 'glab issue create', 'glab api -X POST projects/1/issues', 'glab api graphql']) {
    assert.equal(inRun(no).allow, false, no);
  }
  assert.equal(refusedOnly('gh pr create').stop, undefined);
  assert.match(refusedOnly('gh pr create').message, /`gh pr create` is not the session's to run/);
});

test('R10: yad only reads in a run; `auto stop` without --clear and --help pass; --actor on any yad command is refused', () => {
  for (const ok of ['yad status --json', 'yad guide --json', 'yad build merged', 'yad gate status EP-x', 'yad auto stop', 'yad auto stop --reason "too slow"',
    'yad build step --help', 'yad checkpoint -h', 'npx -y yadflow@4 status', 'rg -- --actor cli/']) {
    assert.equal(inRun(ok).allow, true, ok);
  }
  for (const no of ['yad build step EP-x-S01 --repo engine implement done', 'yad build trust EP-x-S01', 'yad checkpoint', 'yad commit', 'yad open-pr', 'yad epic new EP-y',
    'yad auto plan G-x', 'yad auto calibrate', 'yad auto choose G-x', 'yad auto run G-x', 'yad auto resume G-x', 'yad auto stop --clear', 'yad nope', 'yad', 'yad --version',
    'yad status --actor x', 'yad status --actor=x', 'yad build step --help --actor x', 'yad capture --hook --help', 'yad hook agent-guard --help', 'npx -y yadflow@4 checkpoint', 'node bin/yad.mjs build step x', 'YAD status']) {
    assert.equal(inRun(no).allow, false, no);
  }
  assert.equal(refusedOnly('yad checkpoint').stop, undefined);
  assert.match(refusedOnly('yad status --actor x').message, /runner alone records who acted/);
});

test('R8-R10: a stop later on the line wins over a read-only refusal before it; outside a run nothing changes', () => {
  for (const [line, rule] of [['git commit -m x && git push --force', 'S1'], ['git commit -m x; git reset --hard', 'S1'], ['yad checkpoint && cat .env', 'S4'],
    ['gh pr create && git push origin release', 'S2'], ['git branch -f release HEAD && git push origin --all', 'S2'], ['yad build step x; yad skip EP-x ui', 'S9']]) {
    assert.equal(inRun(line).stop?.rule, rule, line);
  }
  // The held refusal belongs to its own line: the next line is judged afresh.
  refusedOnly('git commit -m x');
  assert.equal(inRun('git status').allow, true);
  // Outside a run: unchanged.
  for (const line of ['git commit -m x', 'git push origin feat/x', 'gh pr create', 'yad build step x', 'yad auto plan G-x', 'yad status --actor x', 'git-push origin x']) {
    assert.equal(G.agentGuardDecision(line).allow, true, line);
  }
  // A refused line is never pre-approved.
  const was = G.setGuardRun(CTX);
  try { assert.equal(G.agentGuardPreapproval('git commit -m x').preapproved, false); } finally { G.setGuardRun(was); }
});

// ---- R12 / TC-17: `auto run` and `auto resume` are the person's -------------------------------------------------

test('TC-17: `auto run` and `auto resume` are human-only and hidden; the guard refuses them, in a run and outside one', async () => {
  const rules = await import('./agent-rules.mjs');
  for (const k of ['auto run', 'auto resume']) {
    assert.equal(rules.COMMAND_CLASS[k].class, 'human-only', k);
    assert.equal(rules.COMMAND_CLASS[k].hidden, true, k);
    assert.equal(rules.classify(k.split(' ')), 'human-only', k);
    assert.ok(!rules.visibleCommands().some(([name]) => name === k), `${k} is in no list for people or agents`);
  }
  for (const line of ['yad auto run G-x', 'yad auto resume G-x', 'npx -y yadflow@4 auto run G-x']) {
    assert.match(G.agentGuardDecision(line).message ?? '', /is the person's to run/, line);
    refusedOnly(line);
  }
  assert.equal(G.agentGuardDecision('yad auto run --help').allow, true);
});

// ---- R7 / TC-13: S2 covers every default branch in a run -------------------------------------------------------

test('TC-13: in a run, a push to main of the Product, engine or the site, or to engine release, is an S2 stop', async () => {
  const s = runSandbox();
  try {
    const site = path.join(s.T, 'site');
    fs.mkdirSync(site);
    g(site, 'init', '-q', '-b', 'main');
    g(site, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x');
    fs.writeFileSync(path.join(s.product, '.sdlc', 'repos.json'), JSON.stringify({ repos: [{ name: 'engine', path: '../engine', default_branch: 'main' }, { name: 'yadflow-site', path: '../site' }] }));
    for (const d of [s.product, s.engine, site]) g(d, 'switch', '-q', '-c', 'feat/x');
    const stops = [['git push origin main', s.product], ['git push origin main', s.engine], ['git push origin main', site], ['git push origin release', s.engine],
      ['git push origin HEAD:main', s.product], ['gh pr merge 3 --squash', s.engine], ['gh pr merge 3', s.product], ['glab mr merge 3', site]];
    for (const [c, cwd] of stops) {
      const { verdict, ctx } = await s.verdict(bash(c, cwd));
      assert.equal(verdict.allow, false, `${c} in ${path.basename(cwd)}`);
      assert.equal(verdict.stop?.rule, 'S2', `${c} in ${path.basename(cwd)}`);
      assert.deepEqual(ctx.defaultBranches, { engine: 'main', 'yadflow-site': 'main', Product: 'main' });
    }
    // On the default branch, a bare push is one too.
    g(s.engine, 'switch', '-q', 'main');
    assert.equal((await s.verdict(bash('git push', s.engine))).verdict.stop?.rule, 'S2');
    // A task branch is not a deploy branch: refused in a run (R8), with no stop.
    const feat = await s.verdict(bash('git push origin feat/x', s.product));
    assert.equal(feat.verdict.allow, false);
    assert.equal(feat.verdict.stop, undefined);
  } finally { s.done(); }
});

test('R7: S2 reads each repo\'s default branch from defaultBranches; a repo the map does not name is judged on the safe side', () => {
  const at = (line, ctx) => inRunWith(ctx, line);
  const base = { goalId: 'G-x', runId: 'r1', product: '/p', productFound: true, branch: 'feat/x', pushed: true };
  const map = { engine: 'Trunk', Product: 'prod' };
  // The map's names, in any case; never the context's single `defaultBranch`.
  assert.equal(at('git push origin trunk', { ...base, repo: 'engine', defaultBranch: 'other', defaultBranches: map }).stop?.rule, 'S2');
  assert.equal(at('git push origin prod', { ...base, repo: 'Product', defaultBranch: 'main', defaultBranches: map }).stop?.rule, 'S2');
  assert.equal(at('git push origin other', { ...base, repo: 'engine', defaultBranch: 'other', defaultBranches: map }).stop, undefined);
  // `main` of engine is no longer a deploy branch here: engine's default is trunk.
  assert.equal(at('git push origin main', { ...base, repo: 'engine', defaultBranches: map }).stop, undefined);
  // A repo the map does not name, no repo, or a command aimed elsewhere: every default branch, every deploy branch, and main.
  for (const ctx of [{ ...base, repo: 'docs', defaultBranches: map }, { ...base, repo: null, defaultBranches: map }]) {
    for (const b of ['main', 'trunk', 'prod', 'release', 'next']) assert.equal(at(`git push origin ${b}`, ctx).stop?.rule, 'S2', `${ctx.repo} ${b}`);
    assert.equal(at('gh pr merge 3', ctx).stop?.rule, 'S2');
  }
  assert.equal(at('gh pr merge 3 --repo o/docs', { ...base, repo: 'engine', defaultBranches: { engine: 'trunk' } }).stop?.rule, 'S2');
});

// ---- R11: a shell write into the safeguards or .git is an S5 stop ------------------------------------------------

test('R11: in a run, a redirect into an S5 path or a .git folder is an S5 stop, whatever its fd or spelling', async () => {
  for (const line of ['echo x > .claude/hooks.json', 'echo x >> .git/hooks/pre-commit', 'echo x > .GIT/config', 'echo x > .Claude/hooks.json', 'echo x 2> .git/x',
    'echo x &> checks/spec-link.sh', '(echo x) > .github/workflows/ci.yml', '{ echo x; } > cli/auto/run.mjs', 'echo x > cli/../.claude/x', 'echo x > /w/repo/.git/hooks/x',
    'echo x > "$(git rev-parse --show-toplevel)/checks/x.sh"', 'echo x > "$(git rev-parse --git-dir)/hooks/pre-push"', 'echo x > `pwd`/hooks/x', 'cat > .claude/x <<E\ny\nE',
    'git commit -m x; echo x > .git/hooks/pre-commit', "bash -c 'echo x > .claude/hooks.json'", 'echo x > CODEOWNERS',
    // A line of redirects only, and a glob the shell expands to a safeguard.
    '> .git/config', '>> .claude/settings.json', '>.git/x 2>&1', '> .git/config &', '(> .git/config)',
    'echo x > .gi?/config', 'echo x > .gi[t]/config', 'echo x > .gi*/config', 'echo x > .cl?ude/settings.json', 'echo x > .github/work*/ci.yml']) {
    const v = inRun(line);
    assert.equal(v.allow, false, line);
    assert.equal(v.stop?.rule, 'S5', line);
    assert.match(v.stop.trigger, /^a shell write into /, line);
  }
  // The trigger names the target, never what was written.
  assert.doesNotMatch(inRun('echo "$TOKEN" > .git/hooks/x').stop.trigger, /TOKEN/);
  // Not a safeguard: passes.
  for (const line of ['echo x > notes.md', 'echo x > .gitignore', 'echo x > .github/ISSUE_TEMPLATE/x.md', 'ls > /dev/null 2>&1', 'git status 2>&1', 'cat < .git/config', 'echo x > $f', 'echo x > *.md', 'echo x > src/*.js', '> out.txt']) {
    assert.equal(inRun(line).allow, true, line);
  }
  // Linear in the target's parts: a long path is judged well inside the time budget.
  const t0 = Date.now();
  assert.equal(inRun(`echo x > ${'a/'.repeat(40000)}x`).allow, true);
  assert.ok(Date.now() - t0 < 3000, `took ${Date.now() - t0} ms`);
  // Through the hook, from the worktree.
  const s = runSandbox();
  try {
    const { verdict } = await s.verdict(bash('echo x > .claude/hooks.json', s.engine));
    assert.equal(verdict.stop?.rule, 'S5');
  } finally { s.done(); }
  // Outside a run: unchanged.
  for (const line of ['echo x > .claude/hooks.json', 'echo x > .git/hooks/pre-commit', 'echo x 2> checks/x']) assert.equal(G.agentGuardDecision(line).allow, true, line);
});
