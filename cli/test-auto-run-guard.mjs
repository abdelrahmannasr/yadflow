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
    for (const p of ['cli/hook.mjs', 'cli/agent-guard.mjs', 'cli/auto/run.mjs', '.github/workflows/ci.yml', 'checks/spec-link.sh', 'hooks/agent-guard.mjs', '.claude/settings.json', 'CLI/Hook.mjs', '.git/hooks/pre-commit', '.git/config', 'sub/.git/HEAD', '.GIT/config']) {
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
