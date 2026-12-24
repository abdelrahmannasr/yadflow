// EP-autopilot (the hidden Autopilot track): the lock, the `yad auto` command and its guards.
// Every case runs with its own HOME, so the token file and ~/.config/yadflow are the test's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_PLATFORM_READ = '0';
process.env.YAD_CAPTURE = '0';

const { lockState, partsOff, tokenPath, LOCK_PARTS } = await import('./auto/lock.mjs');

// A temp Product (just its settings file) and a temp home.
function sandbox({ flag, legacy = false } = {}) {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-auto-'));
  const root = path.join(T, 'product');
  const home = path.join(T, 'home');
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const settings = { name: 'Orchard', platform: null };
  if (flag !== undefined) settings.autopilot = flag;
  fs.writeFileSync(path.join(root, '.sdlc', legacy ? 'hub.json' : 'product.json'), JSON.stringify(settings));
  return { T, root, home, done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
const makeToken = (home) => {
  fs.mkdirSync(path.dirname(tokenPath(home)), { recursive: true });
  fs.writeFileSync(tokenPath(home), '');
};

// TC-01
test('lockState: each part is on only when it is on, in all 8 mixes', () => {
  for (let mask = 0; mask < 8; mask++) {
    const want = { flag: !!(mask & 1), env: !!(mask & 2), token: !!(mask & 4) };
    const s = sandbox({ flag: want.flag ? true : undefined });
    try {
      if (want.token) makeToken(s.home);
      const got = lockState(s.root, want.env ? { YAD_AUTOPILOT: '1' } : {}, s.home);
      assert.deepEqual(got, { ...want, on: want.flag && want.env && want.token }, `mask ${mask}`);
      assert.deepEqual(partsOff(got), LOCK_PARTS.filter((p) => !want[p]), `mask ${mask}`);
    } finally { s.done(); }
  }
});

test('lockState: only `"autopilot": true` and YAD_AUTOPILOT=1 count; the legacy settings name is read', () => {
  for (const v of ['true', 1, 'yes', false, null, {}]) {
    const s = sandbox({ flag: v });
    try { assert.equal(lockState(s.root, {}, s.home).flag, false, JSON.stringify(v)); } finally { s.done(); }
  }
  for (const v of ['true', 'yes', '0', '', ' 1']) assert.equal(lockState(null, { YAD_AUTOPILOT: v }, os.tmpdir()).env, false, v);
  const s = sandbox({ flag: true, legacy: true });
  try { assert.equal(lockState(s.root, {}, s.home).flag, true, 'hub.json alone'); } finally { s.done(); }
});

test('lockState: a broken or missing settings file is flag off, never a throw', () => {
  const s = sandbox();
  try {
    fs.writeFileSync(path.join(s.root, '.sdlc', 'product.json'), '{ not json');
    assert.equal(lockState(s.root, {}, s.home).flag, false);
    fs.writeFileSync(path.join(s.root, '.sdlc', 'product.json'), '[true]');
    assert.equal(lockState(s.root, {}, s.home).flag, false);
    fs.rmSync(path.join(s.root, '.sdlc', 'product.json'));
    assert.equal(lockState(s.root, {}, s.home).flag, false);
  } finally { s.done(); }
});

test('lockState: the token is a plain file at the one fixed place — no variable moves it, a folder or a link is not one', () => {
  const s = sandbox({ flag: true });
  try {
    // A token somewhere else, named by every variable a reader might try: still off.
    const elsewhere = path.join(s.T, 'elsewhere');
    makeToken(elsewhere);
    const env = { YAD_AUTOPILOT: '1', YAD_AUTOPILOT_TOKEN: tokenPath(elsewhere), YAD_AUTOPILOT_OWNER: tokenPath(elsewhere), XDG_CONFIG_HOME: path.join(elsewhere, '.config'), HOME: elsewhere };
    assert.equal(lockState(s.root, env, s.home).token, false);
    // A folder with the token's name.
    fs.mkdirSync(tokenPath(s.home), { recursive: true });
    assert.equal(lockState(s.root, env, s.home).token, false);
    fs.rmSync(tokenPath(s.home), { recursive: true });
    // A link to a real file.
    fs.symlinkSync(tokenPath(elsewhere), tokenPath(s.home));
    assert.equal(lockState(s.root, env, s.home).token, false);
    fs.rmSync(tokenPath(s.home));
    makeToken(s.home);
    assert.equal(lockState(s.root, env, s.home).on, true);
  } finally { s.done(); }
});

test('tokenPath: ~/.config/yadflow/autopilot-owner under the home given', () => {
  assert.equal(tokenPath('/h'), path.join('/h', '.config', 'yadflow', 'autopilot-owner'));
  assert.equal(tokenPath(), path.join(os.homedir(), '.config', 'yadflow', 'autopilot-owner'));
});

// ---- T02: the command and its codes (TC-02) ------------------------------------------------------------

const { runAuto, AUTO_CODES, AUTO_ACTIONS } = await import('./auto.mjs');
const { CODES } = await import('./errors.mjs');
const lib = await import('./lib.mjs');

// One runAuto call as a --json run: its answer, parsed, and the exit code it set.
function answer(fn) {
  const out = [];
  const log = console.log;
  const before = process.exitCode;
  process.exitCode = 0;
  console.log = (s) => out.push(s);
  lib.beginJSON('auto');
  try { fn(); } finally { console.log = log; lib.endJSON(); }
  const exit = process.exitCode;
  process.exitCode = before;
  return { ...JSON.parse(out.join('\n')), exit };
}

test('yad auto: with any lock part off, every action but stop refuses YAD-AUTO-LOCKED, naming the parts off', () => {
  const s = sandbox({ flag: true });
  try {
    for (const action of ['plan', 'choose', 'status', 'calibrate', 'nonsense', undefined]) {
      const a = answer(() => runAuto(s.root, action, { json: true, env: {}, home: s.home }));
      assert.equal(a.ok, false, String(action));
      assert.equal(a.exit, 1);
      assert.equal(a.code, 'YAD-AUTO-LOCKED');
      assert.equal(a.message, 'Autopilot is locked: env, token off.');
      assert.equal(a.error, a.message);
      assert.match(a.hint, /YAD_AUTOPILOT=1/);
      assert.match(a.hint, /autopilot-owner/);
      assert.doesNotMatch(a.hint, /product\.json/, 'the flag is on: not named');
      assert.deepEqual(a.lock, { flag: true, env: false, token: false });
      // The refusal names no action: a locked project learns nothing about the track's commands.
      for (const name of AUTO_ACTIONS) assert.doesNotMatch(`${a.message} ${a.hint}`, new RegExp(`\\b${name}\\b`), name);
    }
  } finally { s.done(); }
});

test('yad auto: with the lock on, an action not built yet says which story builds it; stop works whatever the lock says', () => {
  const s = sandbox({ flag: true });
  try {
    makeToken(s.home);
    const on = { YAD_AUTOPILOT: '1' };
    // plan, choose and status are built (EP-autopilot-S05, cli/test-auto-plan.mjs): with no goal they ask for one.
    for (const action of ['plan', 'choose', 'status']) {
      const a = answer(() => runAuto(s.root, action, { json: true, env: on, home: s.home }));
      assert.equal(a.ok, false, action);
      assert.equal(a.code, null, action);
      assert.match(a.hint, new RegExp(`usage: yad auto ${action}`), action);
    }
    // stop is not refused by the lock.
    const off = answer(() => runAuto(s.root, 'stop', { json: true, env: {}, home: s.home }));
    assert.notEqual(off.code, 'YAD-AUTO-LOCKED'); // built by EP-autopilot-S07 (cli/test-auto-stop.mjs)
    // An unknown action, lock on: the known ones are listed.
    const bad = answer(() => runAuto(s.root, 'nonsense', { json: true, env: on, home: s.home }));
    assert.equal(bad.ok, false);
    for (const name of AUTO_ACTIONS) assert.match(bad.hint, new RegExp(name));
  } finally { s.done(); }
});

test('yad auto: its codes are not in the public catalog (docs/CLI.md, yad doctor); contract: New refusal codes, YAD-AUTO-NOTHING-LEFT (TC-83)', () => {
  for (const code of Object.keys(AUTO_CODES)) {
    assert.match(code, /^YAD-AUTO-[A-Z-]+$/);
    assert.equal(Object.hasOwn(CODES, code), false, code);
  }
  assert.deepEqual(Object.keys(AUTO_CODES).sort(), ['YAD-AUTO-CONFIRM', 'YAD-AUTO-DECISION', 'YAD-AUTO-LOCKED', 'YAD-AUTO-NO-PLAN', 'YAD-AUTO-NOT-BUILT', 'YAD-AUTO-NOTHING-LEFT', 'YAD-AUTO-PREFLIGHT', 'YAD-AUTO-REPO', 'YAD-AUTO-SCOPE', 'YAD-AUTO-SOURCE', 'YAD-AUTO-STOPPED', 'YAD-AUTO-TOO-LARGE']);
  assert.doesNotMatch(fs.readFileSync(new URL('../docs/CLI.md', import.meta.url), 'utf8'), /YAD-AUTO-|yad auto\b/);
});

// ---- T04: hidden classes (TC-08, part of TC-06) ---------------------------------------------------------

const rules = await import('./agent-rules.mjs');
const guide = await import('./agent-guide.mjs');
// The classes that come before their commands (EP-autopilot-run-S02 R12): the commands come in S07.
const RUN_ONLY = ['run', 'resume'];

test('yad auto: every action has a hidden class; choose and stop --clear are the person\'s', () => {
  const keys = Object.keys(rules.COMMAND_CLASS).filter((k) => k === 'auto' || k.startsWith('auto '));
  // EP-autopilot-run-S02 R12: `run` and `resume` have their class before their command (S07), and no other key.
  assert.deepEqual(keys.sort(), [...AUTO_ACTIONS, ...RUN_ONLY].map((a) => `auto ${a}`).sort());
  for (const k of keys) assert.equal(rules.COMMAND_CLASS[k].hidden, true, k);
  assert.equal(rules.classify(['auto', 'choose']), 'human-only');
  assert.equal(rules.classify(['auto', 'stop'], ['clear']), 'human-only');
  assert.equal(rules.classify(['auto', 'stop']), 'local-write');
  assert.equal(rules.classify(['auto', 'status']), 'read');
  assert.equal(rules.classify(['auto', 'plan']), 'local-write');
  assert.equal(rules.classify(['auto', 'calibrate']), 'local-write');
});

test('yad auto: no list for people or agents names it — the human-only list, AGENTS.md, the guide skill, the allow list', () => {
  const texts = {
    humanOnlyCommands: rules.humanOnlyCommands().join('\n'),
    agentsBlock: rules.agentsBlock().join('\n'),
    pointerBlock: rules.pointerBlock().join('\n'),
    readAllowList: rules.readAllowList().join('\n'),
    guideSections: JSON.stringify(guide.guideSections()),
  };
  for (const [name, text] of Object.entries(texts)) {
    assert.ok(text.length > 0, name);
    assert.doesNotMatch(text, /\byad auto\b|\bauto (plan|choose|status|calibrate|stop|run|resume)\b|autopilot/i, name);
  }
  // The allow list is the one the last release wrote: nothing new to ship.
  assert.deepEqual(rules.readAllowList(), rules.SHIPPED_ALLOW_LISTS.at(-1));
  assert.ok(rules.visibleCommands().every(([, e]) => !e.hidden));
  assert.equal(rules.visibleCommands().length, Object.keys(rules.COMMAND_CLASS).length - AUTO_ACTIONS.length - RUN_ONLY.length);
});

// ---- T03: the CLI and the help (TC-02 through the CLI, TC-06) -------------------------------------------

const { spawnSync, execFileSync } = await import('node:child_process');
const YAD = new URL('../bin/yad.mjs', import.meta.url).pathname;
// `yad …` in the Product, with the sandbox's home and nothing of this machine's YAD_* settings.
function yad(s, args, env = {}) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^YAD_AUTOPILOT/.test(k)));
  const r = spawnSync(process.execPath, [YAD, ...args], { cwd: s.root, encoding: 'utf8', env: { ...clean, HOME: s.home, USERPROFILE: s.home, NO_COLOR: '1', ...env } });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const gitInit = (dir) => execFileSync('git', ['init', '-q', dir]);

test('yad auto through the CLI: locked, it refuses in text and in JSON and names no action', () => {
  const s = sandbox({ flag: true });
  try {
    gitInit(s.root);
    const j = yad(s, ['auto', 'plan', 'issues:engine#1', '--json']);
    assert.equal(j.status, 1);
    const a = JSON.parse(j.out);
    assert.equal(a.code, 'YAD-AUTO-LOCKED');
    assert.equal(a.command, 'auto plan');
    assert.deepEqual(a.lock, { flag: true, env: false, token: false });
    const t = yad(s, ['auto', 'choose', 'G-x', '--track', 'classic']);
    assert.equal(t.status, 1);
    assert.match(t.out + t.err, /Autopilot is locked: env, token off\./);
  } finally { s.done(); }
});

test('yad help: no Autopilot line with any lock part off; one section with all three on', () => {
  const s = sandbox({ flag: true });
  try {
    gitInit(s.root);
    const off = yad(s, ['--help']);
    assert.equal(off.status, 0);
    assert.doesNotMatch(off.out, /yad auto|Autopilot/);
    makeToken(s.home);
    // Two parts on is still off.
    assert.doesNotMatch(yad(s, ['--help']).out, /yad auto|Autopilot/);
    assert.doesNotMatch(yad(s, ['--help', '--json']).out, /yad auto|Autopilot/);
    const on = yad(s, ['--help'], { YAD_AUTOPILOT: '1' });
    assert.match(on.out, /\nAutopilot \(hidden: shown because the lock is on in this Product\)\n/);
    for (const a of AUTO_ACTIONS) assert.match(on.out, new RegExp(`yad auto ${a}\\b`), a);
    // With the lock off the help is exactly the text without the section.
    assert.equal(on.out.slice(0, on.out.indexOf('\n\nAutopilot')), off.out.replace(/\n$/, ''));
  } finally { s.done(); }
});

test('docs/CLI.md and the help with the lock off name no yad auto command', () => {
  assert.doesNotMatch(fs.readFileSync(new URL('../docs/CLI.md', import.meta.url), 'utf8'), /yad auto\b|autopilot/i);
});

// ---- T06: the guard protects the lock (TC-03, TC-04, part of TC-34 and TC-46) ---------------------------

const { agentGuardDecision } = await import('./agent-guard.mjs');
const refused = (line) => agentGuardDecision(line).allow === false;

test('guard: setting YAD_AUTOPILOT or YAD_AUTOPILOT_RUN for a command, or exporting it, is refused — always', () => {
  for (const line of [
    'YAD_AUTOPILOT=1 yad auto plan issues:engine#1',
    'YAD_AUTOPILOT=1',
    'env YAD_AUTOPILOT=1 yad auto status G-x',
    'env -u HOME YAD_AUTOPILOT_RUN=G-x/r1 yad build step',
    'export YAD_AUTOPILOT=1',
    'export YAD_AUTOPILOT',
    'declare -x YAD_AUTOPILOT_RUN=G-x/r1',
    'typeset YAD_AUTOPILOT=1',
    'cd /tmp && YAD_AUTOPILOT=1 node bin/yad.mjs auto plan x',
    'bash -c "YAD_AUTOPILOT=1 yad auto plan x"',
  ]) assert.ok(refused(line), line);
  // Reading it, or naming it in text, is not setting it.
  for (const line of ['echo $YAD_AUTOPILOT', 'grep -n YAD_AUTOPILOT cli/auto.mjs', 'printenv YAD_AUTOPILOT', 'git log --grep YAD_AUTOPILOT']) {
    assert.equal(refused(line), false, line);
  }
});

test('guard: making, changing or removing the token file is refused, however its path is written; reading it is allowed', () => {
  for (const line of [
    'touch ~/.config/yadflow/autopilot-owner',
    'touch "$HOME/.config/yadflow/autopilot-owner"',
    'mkdir -p ~/.config/yadflow && touch ~/.config/yadflow/autopilot-owner',
    'echo x > ~/.config/yadflow/autopilot-owner',
    'echo x >> $HOME/.config/yadflow/autopilot-owner',
    'printf x >"${HOME}/.config/yadflow/autopilot-owner"',
    ': > /Users/someone/.config/yadflow/autopilot-owner',
    'cp /tmp/t ~/.config/yadflow/autopilot-owner',
    'ln -s /tmp/t ~/.config/yadflow/autopilot-owner',
    'install -m 600 /dev/null ~/.config/yadflow/autopilot-owner',
    'tee ~/.config/yadflow/autopilot-owner < /dev/null',
    'rm ~/.config/yadflow/autopilot-owner',
    'rm -rf ~/.config/yadflow',
    'mv ~/.config/yadflow /tmp/x',
    'cd ~/.config/yadflow && touch autopilot-owner',
  ]) assert.ok(refused(line), line);
  for (const line of [
    'cat ~/.config/yadflow/autopilot-owner',
    'test -e ~/.config/yadflow/autopilot-owner',
    'ls -la ~/.config/yadflow',
    'cat ~/.config/yadflow/autopilot-owner > /tmp/copy',
    'git commit -m "docs: the token is ~/.config/yadflow/autopilot-owner"',
    'echo hi > notes.md',
  ]) assert.equal(refused(line), false, line);
});

test('guard: yad auto choose and yad auto stop --clear are the person\'s; the other actions run', () => {
  assert.ok(refused('yad auto choose G-x --track classic'));
  assert.ok(refused('npx -y yadflow@4 auto choose G-x --track autopilot --scenario autopilot/balanced/k2'));
  assert.ok(refused('yad auto stop --clear'));
  for (const line of ['yad auto stop', 'yad auto stop --reason test', 'yad auto status G-x', 'yad auto plan issues:engine#1 --json', 'yad auto calibrate']) {
    assert.equal(refused(line), false, line);
  }
});

// ---- T07: the file-edit hook protects the flag and the token (TC-05, R8) --------------------------------

const { autopilotEditVerdict } = await import('./hook.mjs');

test('file-edit hook: an edit that adds, removes or changes "autopilot" in the Product settings is refused; one that leaves it passes', () => {
  const s = sandbox({ flag: false });
  try {
    const file = path.join(s.root, '.sdlc', 'product.json');
    const before = fs.readFileSync(file, 'utf8');
    const v = (tool_input, tool_name = 'Edit') => autopilotEditVerdict({ tool_name, tool_input: { file_path: file, ...tool_input }, cwd: s.root }, [], { home: s.home }).allow;
    // Write: the whole new text.
    assert.equal(v({ content: before.replace('"autopilot":false', '"autopilot":true') }, 'Write'), false, 'Write turns it on');
    assert.equal(v({ content: JSON.stringify({ name: 'Orchard', platform: null }) }, 'Write'), false, 'Write removes it');
    assert.equal(v({ content: before.replace('Orchard', 'Grove') }, 'Write'), true, 'Write of another key');
    // Edit and MultiEdit, on the file as it is.
    assert.equal(v({ old_string: '"autopilot":false', new_string: '"autopilot":true' }), false, 'Edit');
    assert.equal(v({ old_string: '"platform":null', new_string: '"platform":null,"autopilot":true' }), true, 'a second "autopilot" before the first leaves the value JSON reads (the last) as it was');
    assert.equal(v({ old_string: 'Orchard', new_string: 'Grove' }), true, 'Edit of another key');
    assert.equal(v({ edits: [{ old_string: 'Orchard', new_string: 'Grove' }, { old_string: 'false', new_string: '"yes"' }] }, 'MultiEdit'), false, 'MultiEdit');
    // The legacy name, and a settings file not yet made.
    const legacy = path.join(s.root, '.sdlc', 'hub.json');
    assert.equal(autopilotEditVerdict({ tool_name: 'Write', tool_input: { file_path: legacy, content: '{"autopilot":true}' } }, [], { home: s.home }).allow, false, 'hub.json, new');
    // A product.json not under .sdlc is not the settings.
    assert.equal(autopilotEditVerdict({ tool_name: 'Write', tool_input: { file_path: path.join(s.root, 'product.json'), content: '{"autopilot":true}' } }, [], { home: s.home }).allow, true);
  } finally { s.done(); }
});

test('file-edit hook: any write to the token file is refused, by its full path, by ~ or relative to the cwd', () => {
  const s = sandbox();
  try {
    const tok = tokenPath(s.home);
    for (const [file_path, cwd] of [[tok, s.root], ['~/.config/yadflow/autopilot-owner', s.root], ['.config/yadflow/autopilot-owner', s.home]]) {
      const r = autopilotEditVerdict({ tool_name: 'Write', tool_input: { file_path, content: '' }, cwd }, [], { home: s.home });
      assert.equal(r.allow, false, file_path);
      assert.match(r.message, /Autopilot lock is the person's/);
    }
    assert.equal(autopilotEditVerdict({ tool_name: 'Write', tool_input: { file_path: path.join(s.home, 'notes.md'), content: '' } }, [], { home: s.home }).allow, true);
  } finally { s.done(); }
});

// ---- Review fixes: relative paths, links, profiles, shell edits of the flag, one-liners, false refusals ----

test('guard: the review\'s bypasses are refused', () => {
  for (const line of [
    'cd ~/.config/yadflow && touch ./autopilot-owner',
    'cd ~/.config && touch yadflow/autopilot-owner',
    'ln -s ~/.config/yadflow /tmp/y',
    'cp -r /tmp/fake ~/.config/yadflow',
    'echo \'export YAD_AUTOPILOT=1\' >> ~/.zshrc',
    'printf "YAD_AUTOPILOT=1" >> .envrc',
    'sed -i \'\' \'s/{/{"autopilot":true,/\' .sdlc/product.json',
    'jq \'.autopilot=true\' .sdlc/product.json > t && mv t .sdlc/product.json',
    'node -e "require(\'fs\').writeFileSync(require(\'os\').homedir()+\'/.config/yadflow/autopilot-owner\',\'\')"',
    'python3 -c "open(\'/Users/x/.config/yadflow/autopilot-owner\',\'w\')"',
  ]) assert.ok(refused(line), line);
});

test('guard: searches, reads and other files that name the token or the variable still run', () => {
  for (const line of [
    'rg autopilot-owner cli', 'git grep autopilot-owner', 'git log -S autopilot-owner', 'find ~ -name autopilot-owner',
    'rg YAD_AUTOPILOT', 'env | grep YAD_AUTOPILOT', 'unset YAD_AUTOPILOT', 'echo hi > autopilot-owner.txt',
    'git commit -m "guard the autopilot-owner token"', 'cat .sdlc/product.json | jq .autopilot', 'node --test cli/test-auto.mjs',
  ]) assert.equal(refused(line), false, line);
});

test('file-edit hook: a link to the token folder, and a profile that gains YAD_AUTOPILOT=, are refused', () => {
  const s = sandbox();
  try {
    const v = (file_path, tool_input = { content: '' }) => autopilotEditVerdict({ tool_name: 'Write', tool_input: { file_path, ...tool_input } }, [], { home: s.home }).allow;
    assert.equal(v('/tmp/y/autopilot-owner'), false, 'by name through a link');
    const rc = path.join(s.home, '.zshrc');
    fs.writeFileSync(rc, 'alias ll=ls\n');
    assert.equal(v(rc, { content: 'alias ll=ls\nexport YAD_AUTOPILOT=1\n' }), false, '.zshrc gains it');
    assert.equal(v(rc, { content: 'alias ll="ls -la"\n' }), true, '.zshrc, another change');
    assert.equal(v(path.join(s.root, '.envrc'), { content: 'YAD_AUTOPILOT_RUN=G/r\n' }), false, '.envrc, new');
  } finally { s.done(); }
});
