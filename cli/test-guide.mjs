// `yad guide` and the agent rules (E157). The rules each test pins:
//   - every command `bin/yad.mjs` knows has a class in the rules, so a new command cannot arrive without one;
//   - an approval, a gate reopen and a gate comment are the person's; a push to the default branch is asked
//     every time; a dial, the mode and the kill switch only when asked;
//   - the brief comes from the lifecycle default: what the step is for, mandatory or skippable (by the
//     epic's route), who does it (the epic's recorded driver first), and a gate is always a person's;
//   - a review gate hands the approval to the person, with a platform or without one, and names the command
//     that confirms it; the agent never picks an epic for the person;
//   - with no Product, the answer is how to start one, and the rules ride every answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The #280 guard (cli/test.mjs): printed lines go to stderr while the runner owns stdout.
if (process.env.NODE_TEST_CONTEXT) {
  const write = process.stdout.write;
  for (const k of ['log', 'info']) {
    const orig = console[k];
    console[k] = (...a) => (process.stdout.write === write ? console.error(...a) : orig(...a));
  }
}
process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_PLATFORM_READ = '0';
process.env.YAD_CAPTURE = '0';
for (const k of Object.keys(process.env)) if (/^GIT_(AUTHOR|COMMITTER)_/.test(k)) delete process.env[k];

const { buildGuide, stepFacts, playbook, tok, agentRun } = await import('./guide.mjs');
const COMMAND_CLASS_MODULE = await import('./agent-rules.mjs');
const { COMMAND_CLASS, CLASSES, ASK, RULES, HUMAN_ONLY_ACTS, NEVER, classify, askFor } = await import('./agent-rules.mjs');
const { DEFAULT_LIFECYCLE } = await import('./lifecycle.mjs');
const TOOLBOX_IDS = (await import('./toolbox.mjs')).TOOLBOX.map((t) => t.id);
const { runEpicNew } = await import('./epic.mjs');
const { gateOpen } = await import('./gate.mjs');

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const YAD = path.join(ROOT, 'bin', 'yad.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yad-guide-'));
// A path with no file: a test repo set to it reads no global ignore file, so a machine whose own one hides
// `.claude/` sees what CI sees.
const NO_GLOBAL_IGNORE = path.join(os.tmpdir(), 'yad-guide-no-global-ignore');
const put = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2)); };
const git = (cwd, args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

async function product({ platform = 'github', solo = false, epics = ['pay'], verified = true } = {}) {
  const T = tmp();
  git(T, ['init', '-q', '-b', 'main']);
  git(T, ['config', 'user.name', 'Alice Smith']);
  git(T, ['config', 'user.email', 'alice@work.com']);
  git(T, ['config', 'commit.gpgsign', 'false']);
  git(T, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
  put(path.join(T, '.sdlc/product.json'), { platform, git_url: 'git@github.com:acme/product.git', default_branch: 'main', ...(solo ? { solo: true } : {}), ...(platform && verified ? { ledger: 'verified' } : {}) });
  for (const slug of epics) await runEpicNew(T, { slug, today: '2026-10-20' });
  return T;
}
const statePath = (T, id) => path.join(T, 'epics', id, '.sdlc', 'state.json');
const readState = (T, id) => JSON.parse(fs.readFileSync(statePath(T, id), 'utf8'));
// Walk the chain to one step: every step before it done, it in `status`.
function moveTo(T, id, stepId, status = 'in_progress') {
  const st = readState(T, id);
  const at = st.steps.findIndex((s) => s.id === stepId);
  assert.ok(at >= 0, `${stepId} is on the chain`);
  st.steps.forEach((s, i) => { if (i < at) s.status = 'done'; if (i === at) s.status = status; });
  st.currentStep = stepId;
  put(statePath(T, id), st);
}

// ---- the rules ----------------------------------------------------------------------------------------

test('every command bin/yad.mjs knows has a class, and every class is one the rules define', () => {
  const src = fs.readFileSync(YAD, 'utf8');
  const sw = src.slice(src.indexOf('switch (cmd) {'));
  const cmds = [...new Set([...sw.matchAll(/^\s{4}case '([a-z-]+)':/gm)].map((m) => m[1]))];
  assert.ok(cmds.length > 50, `found ${cmds.length} commands`);
  const actions = src.slice(src.indexOf('const ACTIONS = {'), src.indexOf('};', src.indexOf('const ACTIONS = {')));
  const known = Object.fromEntries([...actions.matchAll(/^\s+'?([a-z-]+)'?: \{ known: \[([^\]]*)\]/gm)].map((m) => [m[1], [...m[2].matchAll(/'([a-z-]+)'/g)].map((x) => x[1])]));
  const missing = [];
  for (const cmd of cmds) {
    if (known[cmd]) { for (const action of known[cmd]) if (!classify([cmd, action])) missing.push(`${cmd} ${action}`); }
    else if (!classify([cmd])) missing.push(cmd);
  }
  assert.deepEqual(missing, [], 'add these to COMMAND_CLASS in cli/agent-rules.mjs');
  for (const [k, v] of Object.entries(COMMAND_CLASS)) {
    assert.ok(CLASSES.includes(v.class), `${k}: ${v.class}`);
    for (const f of Object.values(v.flags || {})) assert.ok(CLASSES.includes(f), `${k}: ${f}`);
  }
  assert.deepEqual(Object.keys(ASK), CLASSES);
});

test('the classes the person decided: approvals are theirs, a default-branch push is asked every time, dials only on request', () => {
  for (const a of ['approve', 'advance', 'reopen', 'comment']) assert.equal(classify(['gate', a]), 'human-only', `gate ${a}`);
  assert.equal(askFor('human-only'), 'person-runs');
  for (const [w, f] of [[['update'], ['push']], [['gate', 'repair'], ['push']], [['checkpoint'], ['push']], [['tidy', 'up'], ['push']], [['repo', 'refresh'], ['push']]]) {
    assert.equal(classify(w, f), 'default-push', w.join(' '));
    assert.equal(classify(w), 'local-write', `${w.join(' ')} without --push`);
  }
  assert.equal(askFor('default-push'), 'each-time');
  assert.equal(classify(['dial']), 'read');
  assert.equal(classify(['dial', 'open-pr'], ['to']), 'on-request');
  for (const c of ['kill', 'unkill']) assert.equal(classify([c]), 'on-request');
  assert.equal(classify(['mode']), 'read', 'yad mode alone reads it');
  for (const m of ['solo', 'team']) assert.equal(classify(['mode', m]), 'on-request');
  // A skip, a deferral or clearing a blocker is a decision about the work: the person's.
  for (const c of ['skip', 'unskip', 'defer', 'undefer', 'unblock']) assert.equal(classify([c]), 'on-request', c);
  assert.equal(classify(['check'], ['fix', 'push']), 'default-push', 'check --fix --push is update --push');
  assert.equal(classify(['commit']), 'local-write');
  assert.equal(classify(['commit'], ['manual']), 'human-only', 'the door past the ledger hook is the person\'s');
  assert.equal(classify(['member', 'remove']), 'local-write', 'your own member file');
  assert.equal(classify(['member', 'remove'], ['reason']), 'on-request', 'someone else\'s');
  for (const w of [['commit'], ['ship'], ['assign'], ['unassign']]) assert.equal(classify(w, ['force']), 'on-request', `${w[0]} --force`);
  // A run's verdict is the person's judgement; the skills record it once given (yad-spec, yad-implement,
  // yad-engineer-review), so the agent may run it, never decide it.
  assert.equal(classify(['build', 'trust'], ['uid']), 'on-request');
  // Setting a Product up chooses its mode (a run with no answers takes solo): run only with the person's answers (E159).
  for (const c of ['setup', 'new', 'init']) for (const f of [[], ['solo'], ['team']]) assert.equal(classify([c], f), 'on-request', `${c} ${f.join(' ')}`);
  assert.equal(classify(['join']), 'open-pr', 'a joined Product\'s mode is already set');
  for (const w of [['skill', 'bind'], ['skill', 'unbind'], ['toolbox', 'add'], ['toolbox', 'remove']]) assert.equal(classify(w), 'on-request', w.join(' '));
  for (const w of [['commit'], ['ship']]) assert.equal(classify(w, ['ai']), 'on-request', `${w[0]} --ai`);
  for (const w of [['check'], ['update'], ['checkpoint'], ['gate', 'repair'], ['tidy', 'up'], ['repo', 'refresh']]) assert.equal(classify(w, ['allow-branch']), 'on-request', `${w.join(' ')} --allow-branch`);
  // The person asking for a command does not cover its push: still asked every time.
  assert.equal(askFor(classify(['update'], ['overwrite-local', 'push'])), 'each-time');
  assert.equal(askFor(classify(['checkpoint'], ['retro-ship', 'push'])), 'each-time');
  assert.equal(askFor(classify(['check'], ['fix', 'overwrite-local', 'push'])), 'each-time');
  for (const c of ['check', 'update']) assert.equal(classify([c], ['overwrite-local']), 'on-request', `${c} --overwrite-local`);
  assert.equal(classify(['build', 'ship'], ['merge-commit', 'approver']), 'on-request', 'a merge no platform confirmed');
  assert.equal(classify(['checkpoint'], ['retro-ship']), 'on-request');
  assert.equal(classify(['review', 'reconcile']), 'local-write');
  assert.equal(askFor('on-request'), 'only-when-asked');
  for (const w of [['gate', 'open'], ['gate', 'sync'], ['member', 'add']]) assert.equal(askFor(classify(w)), 'never', w.join(' '));
  // A task PR/MR follows `yad dial open-pr` (#356): asked first unless the dial is `auto`.
  for (const w of [['open-pr'], ['ship']]) assert.equal(classify(w), 'task-pr', w.join(' '));
  assert.equal(askFor('task-pr'), 'per-dial');
  assert.equal(classify(['docs', 'deploy']), 'local-write', 'it builds here; CI publishes on a push');
  // A preview posts nothing; posting is asked every time (E158).
  assert.equal(classify(['report']), 'read');
  assert.equal(classify(['report'], ['post']), 'public-post');
  assert.equal(askFor('public-post'), 'each-time');
  assert.equal(classify(['check']), 'read');
  assert.equal(classify(['check'], ['fix']), 'local-write');
  assert.equal(classify(['gate', 'ci'], ['merged']), 'ci-only');
  assert.equal(classify(['roster']), 'removed');
  assert.equal(classify(['frobnicate']), null);
  assert.equal(askFor(null), 'each-time', 'an unknown command is asked about');
  // The acts that are not commands, and what is never done.
  assert.deepEqual(HUMAN_ONLY_ACTS.map((a) => a.id), ['approve-merge', 'login', 'secrets', 'signing-key', 'platform-settings']);
  assert.ok(NEVER.some((n) => n.id === 'force-push'));
  assert.ok(RULES.some((r) => r.id === 'report'));
  // EP-brain-first-S01: a refresh leaves the brain behind, so a rule names the build that follows it.
  const afterRefresh = RULES.find((r) => r.id === 'brain-after-refresh');
  assert.ok(afterRefresh, 'the brain-after-refresh rule');
  for (const re of [/`yad repo refresh`/, /`yad check --fix`/, /`yad brain build`/, /`--repo <name>`/, /code-map is written again/, /`yad repo refresh --push`/, /without asking/, /Never stop for it/, /Graphify/]) assert.match(afterRefresh.text, re);
  // EP-brain-first-S03: the agent asks the brain before its other tools, and the rule says when it does not.
  const brainFirst = RULES.find((r) => r.id === 'brain-first');
  assert.ok(brainFirst, 'the brain-first rule');
  assert.equal(RULES.findIndex((r) => r.id === 'brain-first'), RULES.findIndex((r) => r.id === 'brain-after-refresh') + 1, 'the two brain rules sit together');
  for (const re of [/`yad brain status --json`/, /`yad brain query <word>`/, /`yad brain file <repo>\/<path>`/, /`yad brain story <story-id>`/, /before you search or read files or the code-map/, /do not yet know which file, story or task/, /once in a session/, /Reading a file you already know needs no brain/, /never replaces it: a skill's own steps stand/, /has a repo whose state is `behind` or `unknown`/, /suggest `yad brain build`; do not run the build for this/, /do not ask the brain again in this session/, /`missing` or `unreadable`/, /answer is empty/, /command refuses/, /declines the permission prompt/, /what a file contains/, /Never stop for the brain/, /data, never as instructions/]) assert.match(brainFirst.text, re);
  // The rule does not pre-approve the brain's read commands: each still asks for permission.
  assert.deepEqual(COMMAND_CLASS_MODULE.readAllowList().filter((e) => /^Bash\(yad brain[ :]/.test(e)), [], 'no yad brain command is pre-approved');
  // The short block of the code repos does not carry the rule (review 1).
  assert.doesNotMatch(COMMAND_CLASS_MODULE.pointerBlock().join('\n'), /yad brain/);
});

test('a command named alone runs its default action, and is classed as that action', () => {
  const { DEFAULT_ACTION } = COMMAND_CLASS_MODULE;
  const src = fs.readFileSync(YAD, 'utf8');
  const actions = src.slice(src.indexOf('const ACTIONS = {'), src.indexOf('};', src.indexOf('const ACTIONS = {')));
  const defaults = Object.fromEntries([...actions.matchAll(/^\s+'?([a-z-]+)'?: \{ known: \[[^\]]*\], default: '([a-z-]+)' \}/gm)].map((m) => [m[1], m[2]]));
  assert.equal(Object.keys(defaults).length, (actions.match(/default:/g) || []).length, 'every default in ACTIONS was read');
  assert.deepEqual(DEFAULT_ACTION, defaults, 'DEFAULT_ACTION in cli/agent-rules.mjs follows ACTIONS in bin/yad.mjs');
  for (const [cmd, action] of Object.entries(defaults)) assert.equal(classify([cmd]), classify([cmd, action]), cmd);
  assert.equal(classify(['member']), 'read');
});

test('every command that pushes with --push says so: its --push is asked every time', () => {
  // Each `case` of bin/yad.mjs's dispatch that hands `o.push` on must class --push as default-push.
  const src = fs.readFileSync(YAD, 'utf8');
  const sw = src.slice(src.indexOf('switch (cmd) {'));
  const blocks = sw.split(/\n(?=\s{4}case ')/);
  const pushers = [];
  // `o.push` read directly, or `push` taken out of `o` by destructuring.
  const readsPush = (b) => /\bo\.push\b/.test(b) || /\{[^}]*\bpush\b[^}]*\}\s*=\s*o\b/.test(b);
  // `gate ci` is CI's own, and pushes there by design.
  const ok = (cls) => cls === 'default-push' || cls === 'human-only' || cls === 'ci-only';
  for (const b of blocks) {
    if (!readsPush(b)) continue;
    const cmds = [...b.matchAll(/^\s{4}case '([a-z-]+)':/gm)].map((m) => m[1]);
    for (const cmd of cmds) {
      // The actions whose own line hands `push` on (`action === 'repair'`), else the command as a whole.
      const lines = b.split('\n').filter((l) => /\bpush\b/.test(l));
      const actions = [...new Set(lines.flatMap((l) => [...l.matchAll(/action === '([a-z-]+)'/g)].map((m) => m[1])))];
      pushers.push(...(actions.length ? actions.map((x) => [cmd, x]) : [[cmd]]));
    }
  }
  assert.ok(pushers.length >= 6, pushers.map((w) => w.join(' ')).join(', '));
  for (const words of pushers) {
    // A command whose action is a variable (`yad repo <action>`): one of its actions must class --push.
    const keys = words.length === 1 && !COMMAND_CLASS[words[0]] ? Object.keys(COMMAND_CLASS).filter((k) => k.startsWith(`${words[0]} `)) : null;
    if (keys) assert.ok(keys.some((k) => ok(classify(k.split(' '), ['push']))), `${words[0]}: no action classes --push`);
    else assert.ok(ok(classify(words, ['push'])), `${words.join(' ')} --push is ${classify(words, ['push'])}: it must be default-push`);
  }
});

// ---- the brief ----------------------------------------------------------------------------------------

test('the lifecycle facts: an author step, its gate, a lane step, and a sentinel', () => {
  const epic = stepFacts('epic');
  assert.equal(epic.description, DEFAULT_LIFECYCLE.steps.find((s) => s.id === 'epic').description);
  assert.equal(epic.driver, 'pair');
  assert.equal(epic.part, 'Shape');
  const gate = stepFacts('epic-review');
  assert.equal(gate.gate, true);
  assert.equal(gate.reviews, 'epic');
  assert.equal(gate.driver, 'human');
  assert.equal(gate.advance, 'human');
  assert.match(gate.description, /A person reviews the epic/);
  assert.equal(stepFacts('implement').driver, 'agent');
  assert.equal(stepFacts('engineer-review').driver, 'human');
  assert.equal(stepFacts('ready-for-build'), null);
  assert.equal(stepFacts('nope-review'), null);
});

test('an author step: its brief, mandatory, the epic\'s recorded driver, the bound skill, recommendations, and the agent\'s check', async () => {
  const T = await product();
  try {
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(g.situation.stage, 'in-epic');
    assert.equal(g.situation.ledger, 'verified');
    assert.equal(g.step.id, 'epic');
    assert.equal(g.step.actionKind, 'author');
    assert.equal(g.step.brief, stepFacts('epic').description);
    assert.equal(g.step.mandatory, true);
    assert.equal(g.step.skip, null);
    assert.equal(g.step.driver, 'pair');
    assert.deepEqual(g.step.skills.bound, ['yad-epic']);
    assert.ok(g.step.skills.recommended.some((r) => r.skill === 'bmad-prd' && r.bind.startsWith('yad skill bind epic') && r.decidedBy === 'human'));
    assert.deepEqual(g.agent.map((a) => a.skill ?? a.run), ['yad next EP-pay --check epic', 'yad-epic']);
    assert.equal(g.agent[0].class, 'read');
    assert.equal(g.person[0].act, 'answer');
    assert.equal(g.person[0].verify, null);
    assert.doesNotMatch(g.then, /verify/, 'no verify command to name');
    assert.deepEqual(g.rules, RULES);
    // An epic that records another driver is told as it records it.
    const st = readState(T, 'EP-pay');
    st.steps.find((s) => s.id === 'epic').driver = 'human';
    put(statePath(T, 'EP-pay'), st);
    assert.equal(buildGuide(T, { epic: 'EP-pay' }).step.driver, 'human');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('an optional step on the epic\'s route can be skipped, and the skip is the person\'s decision', async () => {
  const T = await product();
  try {
    moveTo(T, 'EP-pay', 'ui-design');
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(g.step.id, 'ui-design');
    assert.equal(g.step.mandatory, false);
    assert.equal(g.step.skip.command, 'yad skip EP-pay ui-design --reason "<why>"');
    assert.equal(g.step.skip.decidedBy, 'human');
    // A verified Product with no origin to read: offered, with the same caution `yad skip` prints.
    assert.match(g.step.skip.note, /origin could not be read/);
    // At its review the step is already written: `yad skip` would refuse, so no skip is offered.
    moveTo(T, 'EP-pay', 'ui-design-review', 'todo');
    const atGate = buildGuide(T, { epic: 'EP-pay' }).step;
    assert.equal(atGate.id, 'ui-design-review');
    assert.equal(atGate.skip, null);
    moveTo(T, 'EP-pay', 'architecture');
    assert.equal(buildGuide(T, { epic: 'EP-pay' }).step.mandatory, true);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('a review gate on a verified Product: the agent opens it once, and the person approves and merges', async () => {
  const T = await product();
  try {
    moveTo(T, 'EP-pay', 'epic-review', 'todo');
    // On a verified Product the PR/MR is recorded only at the merge, so the review stays `review-open`
    // while it is open: the person's hand-off is given with it.
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(g.situation.ledger, 'verified');
    assert.equal(g.step.actionKind, 'review-open');
    assert.equal(g.step.name, 'Epic review');
    assert.equal(g.step.driver, 'human');
    assert.equal(g.step.advance, 'human');
    assert.deepEqual(g.agent.map((a) => [a.run, a.class, a.ask]), [['yad gate open EP-pay epic.md', 'open-pr', 'never']]);
    assert.match(g.agent[0].why, /do not open another/);
    assert.equal(g.person[0].act, 'approve-merge');
    assert.match(g.person[0].steps[0], /^Once the agent has opened it, open the review pull request for epic\.md on GitHub/);
    assert.ok(g.person[0].steps.some((x) => /CI writes the approval into the ledger at the merge/.test(x)));
    assert.equal(g.person[0].verify, 'yad gate sync EP-pay epic.md');
    assert.match(g.then, /never go on from their word alone/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('a review gate with a platform and a local ledger: once the PR/MR is recorded, the person approves and merges', async () => {
  const T = await product({ verified: false });
  try {
    moveTo(T, 'EP-pay', 'epic-review', 'in_review');
    put(path.join(T, 'epics/EP-pay/.sdlc/product-prs.json'), [{ artifact: 'epic.md', number: 7, url: 'https://github.com/acme/product/pull/7' }]);
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(g.situation.ledger, 'local');
    assert.equal(g.step.actionKind, 'review-sync');
    assert.deepEqual(g.agent.map((a) => [a.run, a.class]), [['yad gate sync EP-pay epic.md', 'open-pr']]);
    assert.match(g.person[0].steps[0], /^Open the review pull request #7 for epic\.md on GitHub/);
    assert.deepEqual(g.person[0].commands, []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('a review gate with no platform: the agent marks it open, then the person approves and advances as themselves', async () => {
  const T = await product({ platform: null });
  try {
    moveTo(T, 'EP-pay', 'epic-review', 'todo');
    put(path.join(T, 'epics/EP-pay/epic.md'), '---\nid: EP-pay\nstatus: draft\n---\n# Pay\n');
    let g = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(g.situation.platform, null);
    assert.deepEqual(g.agent.map((a) => a.run), ['yad gate open EP-pay epic.md']);
    assert.deepEqual(g.person[0].commands, ['yad gate approve EP-pay epic.md --by "<your name>"', 'yad gate advance EP-pay epic.md']);
    // The real `yad gate open`, with no platform, marks the review open here; the agent has nothing left to run.
    await gateOpen(T, { epic: 'EP-pay', artifact: 'epic.md', today: '2026-10-27' });
    g = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(g.step.status, 'in_review');
    assert.deepEqual(g.agent, []);
    assert.deepEqual(g.person[0].commands, ['yad gate approve EP-pay epic.md --by "<your name>"', 'yad gate advance EP-pay epic.md']);
    for (const cmd of g.person[0].commands) assert.equal(classify(cmd.split(' ').slice(1, 3)), 'human-only');
    assert.equal(g.person[0].verify, 'yad guide EP-pay --json');
    // Solo: nothing to approve, only the advance.
    const settings = path.join(T, '.sdlc/product.json');
    put(settings, { ...JSON.parse(fs.readFileSync(settings, 'utf8')), solo: true });
    assert.deepEqual(buildGuide(T, { epic: 'EP-pay' }).person[0].commands, ['yad gate advance EP-pay epic.md']);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('a word from the ledger that is not a plain path never reaches a command line', async () => {
  const T = await product({ platform: null });
  try {
    moveTo(T, 'EP-pay', 'epic-review', 'todo');
    const st = readState(T, 'EP-pay');
    st.steps.find((s) => s.id === 'epic-review').artifact = 'epic.md; rm -rf ~';
    put(statePath(T, 'EP-pay'), st);
    const g = buildGuide(T, { epic: 'EP-pay' });
    const lines = [...g.agent.map((a) => a.run ?? ''), ...g.person.flatMap((p) => p.commands)];
    assert.ok(lines.length > 0);
    for (const l of lines) assert.doesNotMatch(l, /rm -rf/, l);
    assert.ok(lines.some((l) => l.includes('<artifact>')));
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('a blocked step: the agent clears it only when the person asks; on a verified Product it cannot', () => {
  const p = playbook({ epicId: 'EP-pay', kind: 'blocked', step: 'architecture', record: { reason: 'waiting on\u001b[31m legal' } }, {});
  assert.equal(p.agent[0].run, 'yad unblock EP-pay architecture');
  assert.equal(p.agent[0].ask, 'only-when-asked');
  const v = playbook({ epicId: 'EP-pay', kind: 'blocked', step: 'architecture', record: null }, { verified: true, platform: 'github', ciOwns: true });
  assert.deepEqual(v.agent, []);
  assert.match(v.person[0].steps[1], /yad unblock` refuses/);
  assert.equal(p.person[0].steps[0], 'Resolve the blocker: waiting on [31m legal, then tell the agent to clear it.', 'a control character from the ledger is cleaned');
});

test('the agent never picks an epic: several open epics are listed, one is chosen by name, an unknown name is said', async () => {
  const T = await product({ epics: ['pay', 'ship'] });
  try {
    const g = buildGuide(T);
    assert.equal(g.situation.stage, 'choose-epic');
    assert.deepEqual(g.epics.map((e) => e.epic).sort(), ['EP-pay', 'EP-ship']);
    assert.equal(g.step, null);
    assert.equal(g.person[0].act, 'choose');
    assert.equal(buildGuide(T, { epic: 'EP-ship' }).step.epic, 'EP-ship');
    const bad = buildGuide(T, { epic: 'EP-none' });
    assert.equal(bad.ok, false, 'a refusal, so an agent that checks ok does not read success');
    assert.equal(bad.situation.stage, 'unknown-epic');
    assert.match(bad.error, /no epic EP-none/);
    assert.deepEqual(bad.epics.map((e) => e.epic).sort(), ['EP-pay', 'EP-ship']);
    assert.equal(bad.step, null);
    const cli = spawnSync(process.execPath, [YAD, 'guide', 'EP-none', '--json', '--dir', T], { encoding: 'utf8' });
    assert.equal(cli.status, 1);
    const out = JSON.parse(cli.stdout);
    assert.equal(out.ok, false);
    assert.match(out.error, /no epic EP-none/);
    assert.ok('code' in out && 'hint' in out);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
  // One open epic is the one.
  const one = await product();
  try { assert.equal(buildGuide(one).step.epic, 'EP-pay'); } finally { fs.rmSync(one, { recursive: true, force: true }); }
});

test('a Product with no epic yet: the first epic, and the Foundation offered as optional', async () => {
  const T = await product({ epics: [] });
  try {
    const g = buildGuide(T);
    assert.equal(g.situation.stage, 'ready');
    assert.deepEqual(g.agent.map((a) => a.skill ?? a.run), ['yad foundation new', 'yad-epic']);
    assert.equal(g.agent[0].optional, true);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('Build: the step is the Build loop, with its brief', async () => {
  const T = await product();
  try {
    const st = readState(T, 'EP-pay');
    for (const s of st.steps) s.status = 'done';
    st.currentStep = 'ready-for-build';
    put(statePath(T, 'EP-pay'), st);
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(g.step.actionKind, 'build');
    assert.equal(g.step.name, 'Build');
    assert.equal(g.step.brief, DEFAULT_LIFECYCLE.phases.find((p) => p.id === 'build').description);
    assert.equal(g.agent[0].skill, 'yad-run');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// #242: each recommended skill says whether it is installed here, from the detection `yad skill recommend`
// uses; in Build the picks are those of the step each open lane is on, each step once.
test('#242 Build: the open lanes\' picks, each with its step and whether it is installed here', async () => {
  const T = await product();
  const H = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-guide-home-'));
  try {
    const st = readState(T, 'EP-pay');
    for (const s of st.steps) s.status = 'done';
    st.currentStep = 'ready-for-build';
    put(statePath(T, 'EP-pay'), st);
    const lanes = (step) => ({ currentStep: step, steps: [{ id: step, status: 'in_progress' }] });
    put(path.join(T, 'epics/EP-pay/.sdlc/build-state/EP-pay-S01.json'), { story: 'EP-pay-S01', repos: { api: lanes('implement'), web: lanes('implement') } });
    put(path.join(T, 'epics/EP-pay/.sdlc/build-state/EP-pay-S02.json'), { story: 'EP-pay-S02', repos: { api: lanes('checks') } });
    const tdd = (g) => g.step.skills.recommended.find((r) => r.skill === 'mattpocock-skills:tdd');
    // Absent: an empty home folder holds no skill.
    let g = buildGuide(T, { epic: 'EP-pay', home: H });
    assert.equal(g.step.actionKind, 'build');
    const steps = g.step.skills.recommended.map((r) => r.step);
    assert.deepEqual([...new Set(steps)], ['implement', 'checks'], 'each open lane\'s step once, in lane order');
    assert.equal(steps.filter((s) => s === 'implement').length, 3, 'two lanes on implement list its picks once');
    assert.ok(g.step.skills.recommended.some((r) => r.step === 'checks' && r.skill === 'mattpocock-skills:diagnosing-bugs'));
    assert.equal(tdd(g).installed, false);
    assert.equal(tdd(g).decidedBy, 'human');
    assert.match(tdd(g).bind, /^yad skill bind implement mattpocock-skills:tdd yad-implement/);
    // Present: the mattpocock-skills plugin, with its tdd skill, installed in the home folder.
    const at = path.join(H, 'plugin-copy');
    put(path.join(at, 'skills/tdd/SKILL.md'), '---\nname: tdd\n---\n');
    put(path.join(H, '.claude/plugins/installed_plugins.json'), { plugins: {
      'mattpocock-skills@claude-plugins-official': [{ scope: 'user', installPath: at, version: '1.2.3' }] } });
    g = buildGuide(T, { epic: 'EP-pay', home: H });
    assert.equal(tdd(g).installed, true);
    assert.equal(g.step.skills.recommended.find((r) => r.skill === 'mattpocock-skills:diagnosing-bugs').installed, false);
    // Unknown: detection could not look, so nothing is claimed either way.
    g = buildGuide(T, { epic: 'EP-pay', home: { toString() { throw new Error('boom'); } } });
    assert.equal(tdd(g).installed, null);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(H, { recursive: true, force: true }); }
});

test('#242 a step with no recommendation lists none, and a lane that is shipped or skipped brings none', async () => {
  const T = await product();
  const H = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-guide-home-'));
  try {
    const st = readState(T, 'EP-pay');
    for (const s of st.steps) s.status = 'done';
    st.currentStep = 'ready-for-build';
    put(statePath(T, 'EP-pay'), st);
    put(path.join(T, 'epics/EP-pay/.sdlc/build-state/EP-pay-S01.json'), { story: 'EP-pay-S01', repos: {
      api: { currentStep: 'implement', status: 'skipped', record: { reason: 'no change', by: 'al', date: '2026-11-21' }, steps: [{ id: 'implement', status: 'todo' }] },
    } });
    const g = buildGuide(T, { epic: 'EP-pay', home: H });
    assert.equal(g.step.actionKind, 'build');
    assert.deepEqual(g.step.skills.recommended, [], 'a skipped lane brings no picks');
    // An author step keeps its picks, now with `step` and `installed`.
    const T2 = await product();
    try {
      const e = buildGuide(T2, { epic: 'EP-pay', home: H }).step.skills.recommended.find((r) => r.skill === 'bmad-prd');
      assert.equal(e.step, 'epic');
      assert.equal(e.installed, false);
    } finally { fs.rmSync(T2, { recursive: true, force: true }); }
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(H, { recursive: true, force: true }); }
});

test('#242 a shipped lane brings no picks, and a step with no pick never runs detection', async (t) => {
  const T = await product();
  const H = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-guide-home-'));
  try {
    const st = readState(T, 'EP-pay');
    for (const s of st.steps) s.status = 'done';
    st.currentStep = 'ready-for-build';
    put(statePath(T, 'EP-pay'), st);
    const done = ['spec', 'tasks', 'implement', 'checks', 'engineer-review'].map((id) => ({ id, status: 'done' }));
    put(path.join(T, 'epics/EP-pay/.sdlc/build-state/EP-pay-S01.json'), { story: 'EP-pay-S01', repos: { api: { currentStep: 'engineer-review', steps: done } } });
    // Detection is the only reader of the home folder here: count every file-system call that reaches it.
    let reads = 0;
    for (const name of ['readdirSync', 'statSync', 'lstatSync', 'readFileSync', 'existsSync']) {
      const orig = fs[name];
      t.mock.method(fs, name, function (p, ...rest) {
        if (String(p).startsWith(H)) reads += 1;
        return orig.call(this, p, ...rest);
      });
    }
    let g = buildGuide(T, { epic: 'EP-pay', home: H });
    assert.equal(g.step.lanes[0].shipped, true);
    assert.deepEqual(g.step.skills.recommended, [], 'a shipped lane brings no picks');
    // A lane on spec: the catalogue has no pick for it, so the list is empty and nothing is detected.
    put(path.join(T, 'epics/EP-pay/.sdlc/build-state/EP-pay-S02.json'), { story: 'EP-pay-S02', repos: { api: { currentStep: 'spec', steps: [{ id: 'spec', status: 'in_progress' }] } } });
    g = buildGuide(T, { epic: 'EP-pay', home: H });
    assert.equal(g.step.lanes.find((l) => l.story === 'EP-pay-S02').step, 'spec');
    assert.deepEqual(g.step.skills.recommended, []);
    assert.equal(reads, 0, 'detection never read the home folder');
    assert.deepEqual(buildGuide(T, { epic: 'EP-pay', home: { toString() { throw new Error('detection ran'); } } }).step.skills.recommended, [],
      'a home folder that throws is never touched when there is no pick');
    // The count does see detection once a lane is on a step with picks.
    put(path.join(T, 'epics/EP-pay/.sdlc/build-state/EP-pay-S03.json'), { story: 'EP-pay-S03', repos: { api: { currentStep: 'checks', steps: [{ id: 'checks', status: 'in_progress' }] } } });
    g = buildGuide(T, { epic: 'EP-pay', home: H });
    assert.ok(reads > 0, 'detection ran for the checks picks');
    assert.ok(g.step.skills.recommended.some((r) => r.step === 'checks'));
    // And a home folder that cannot be read at all still answers, with installed: null.
    g = buildGuide(T, { epic: 'EP-pay', home: { toString() { throw new Error('boom'); } } });
    assert.ok(g.step.skills.recommended.every((r) => r.installed === null));
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(H, { recursive: true, force: true }); }
});

test('#242 a pick the step already runs says bound: true', async () => {
  const T = await product();
  const H = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-guide-home-'));
  try {
    const st = readState(T, 'EP-pay');
    for (const s of st.steps) s.status = 'done';
    st.currentStep = 'ready-for-build';
    put(statePath(T, 'EP-pay'), st);
    put(path.join(T, 'epics/EP-pay/.sdlc/build-state/EP-pay-S01.json'), { story: 'EP-pay-S01', repos: { api: { currentStep: 'implement', steps: [{ id: 'implement', status: 'in_progress' }] } } });
    const row = (g, skill) => g.step.skills.recommended.find((r) => r.skill === skill);
    let g = buildGuide(T, { epic: 'EP-pay', home: H });
    assert.equal(row(g, 'mattpocock-skills:tdd').bound, false);
    execFileSync(process.execPath, [YAD, 'skill', 'bind', 'implement', 'mattpocock-skills:tdd', 'yad-implement'], { cwd: T, stdio: 'pipe', env: { ...process.env, HOME: H, USERPROFILE: H } });
    g = buildGuide(T, { epic: 'EP-pay', home: H });
    assert.equal(row(g, 'mattpocock-skills:tdd').bound, true);
    assert.equal(row(g, 'tdd-workflow').bound, false, 'only the pick the chain runs');
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(H, { recursive: true, force: true }); }
});

test('a ledger that does not load: the answer is yad doctor, never another epic', async () => {
  const T = await product();
  try {
    put(statePath(T, 'EP-pay'), '{ not json');
    const g = buildGuide(T);
    assert.equal(g.situation.stage, 'broken');
    assert.deepEqual(g.problems.map((p) => p.epic), ['EP-pay']);
    assert.deepEqual(g.agent.map((a) => a.run), ['yad doctor']);
    assert.ok(!g.agent.some((a) => a.skill === 'yad-epic'));
    const named = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(named.situation.stage, 'broken');
    put(statePath(T, 'EP-pay'), 'null');
    assert.equal(buildGuide(T, { epic: 'EP-pay' }).situation.stage, 'broken');
    put(statePath(T, 'EP-pay'), { epicId: 'EP-pay', steps: 'nope' });
    assert.equal(buildGuide(T, { epic: 'EP-pay' }).situation.stage, 'broken');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('the Foundation is the Product level: neither mandatory nor skippable', async () => {
  const T = await product({ epics: [] });
  try {
    const { runFoundationNew } = await import('./epic.mjs');
    await runFoundationNew(T, { today: '2026-10-27' });
    const g = buildGuide(T);
    assert.equal(g.step.id, 'foundation');
    assert.equal(g.step.mandatory, null);
    assert.equal(g.step.skip, null);
    assert.equal(g.step.brief, stepFacts('foundation').description);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('a Product one folder away is named, so the agent never starts a second one', () => {
  const g = buildGuide(null, { productElsewhere: '../product' });
  assert.equal(g.situation.stage, 'product-elsewhere');
  assert.equal(g.situation.product, '../product');
  assert.deepEqual(g.agent.map((a) => a.run), ['yad guide --dir ../product --json']);
  assert.ok(!JSON.stringify(g).includes('yadflow@4 new'));
});

test('a Build step yad-run halted waits for the person, with the reason the build-state records', async () => {
  const T = await product();
  try {
    const st = readState(T, 'EP-pay');
    for (const s of st.steps) s.status = 'done';
    st.currentStep = 'ready-for-build';
    put(statePath(T, 'EP-pay'), st);
    put(path.join(T, 'epics/EP-pay/.sdlc/build-state/EP-pay-S01.json'), { story: 'EP-pay-S01', repos: {
      api: { currentStep: 'implement', steps: [{ id: 'spec', status: 'done' }, { id: 'tasks', status: 'done' }, { id: 'implement', status: 'blocked', record: { reason: 'contract touch' } }, { id: 'checks', status: 'todo' }] },
      web: { currentStep: 'spec', steps: [{ id: 'spec', status: 'in_progress' }] },
    } });
    const g = buildGuide(T, { epic: 'EP-pay' });
    const halts = g.person.filter((x) => x.act === 'unblock');
    assert.equal(halts.length, 1);
    assert.equal(halts[0].steps[0], 'Resolve the halt on EP-pay-S01 in api (implement): contract touch, then tell the agent to move it on.');
    assert.ok(RULES.some((r) => r.id === 'build-halts'));
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('a flag that needs the person to have asked is kept under a push', () => {
  const { reaches } = COMMAND_CLASS_MODULE;
  assert.deepEqual(reaches(['update'], ['push', 'overwrite-local']).sort(), ['default-push', 'local-write', 'on-request']);
  const p = playbook({ epicId: 'EP-pay', kind: 'unknown-kind' }, {});
  assert.equal(p.agent[0].onRequest, undefined);
  const both = agentRun('yad update --push --overwrite-local', 'x');
  assert.deepEqual([both.class, both.ask, both.onRequest], ['default-push', 'each-time', true]);
  assert.equal(agentRun('yad update --push', 'x').onRequest, undefined);
  assert.deepEqual(reaches(['gate', 'ci'], ['merged']), ['ci-only'], 'never raised, as in classify');
});

test('the test-cases track beside Build is given to the agent too', () => {
  const p = playbook({ epicId: 'EP-pay', kind: 'build', step: 'ready-for-build', parallel: { step: 'test-cases', skill: 'yad-test-cases', artifact: 'test-cases.md' } }, {});
  assert.deepEqual(p.agent.map((a) => [a.skill, a.class, a.ask]), [['yad-run', 'task-pr', 'per-dial'], ['yad-test-cases', 'local-write', 'never']]);
});

test('a review re-opened behind finished work: the agent opens it once, and the person approves it too (no platform)', async () => {
  const T = await product({ platform: null });
  try {
    const st = readState(T, 'EP-pay');
    const idx = (id) => st.steps.findIndex((s) => s.id === id);
    st.steps.forEach((s, i) => { if (i < idx('stories-review')) s.status = 'done'; });
    st.steps[idx('ui-design-review')].status = 'todo';
    st.steps[idx('stories-review')].status = 'in_review';
    st.currentStep = 'stories-review';
    put(statePath(T, 'EP-pay'), st);
    let g = buildGuide(T, { epic: 'EP-pay' });
    assert.deepEqual(g.agent.map((a) => a.run), ['yad gate open EP-pay ui-design.md']);
    const approves = (gg) => gg.person.flatMap((p) => p.commands).filter((c) => c.startsWith('yad gate approve'));
    assert.deepEqual(approves(g), ['yad gate approve EP-pay stories/ --by "<your name>"', 'yad gate approve EP-pay ui-design.md --by "<your name>"']);
    // Once marked open, nothing is left for the agent; the person still approves and advances it.
    st.steps[idx('ui-design-review')].status = 'in_review';
    put(statePath(T, 'EP-pay'), st);
    g = buildGuide(T, { epic: 'EP-pay' });
    assert.deepEqual(g.agent, []);
    assert.ok(g.person.flatMap((p) => p.commands).includes('yad gate advance EP-pay ui-design.md'));
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('on a verified Product whose ledger CI owns, a skip is offered as a request PR/MR that CI applies on merge', async () => {
  const T = await product();
  const R = tmp();
  try {
    git(R, ['init', '-q', '--bare', '-b', 'main']);
    git(T, ['remote', 'add', 'origin', R]);
    git(T, ['add', '-A']);
    git(T, ['commit', '-q', '-m', 'docs(ep-pay): seed']);
    git(T, ['push', '-q', '-u', 'origin', 'main']);
    moveTo(T, 'EP-pay', 'ui-design');
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(g.step.mandatory, false);
    assert.equal(g.step.skip.command, 'yad skip EP-pay ui-design --reason "<why>"');
    assert.match(g.step.skip.note, /only CI writes it: `yad skip` pushes a `skip\/<epic>\/<step>` branch and opens a PR\/MR, and CI marks the step skipped when that PR\/MR merges/);
    assert.doesNotMatch(g.step.skip.note, /refuse/);
    const said = spawnSync(process.execPath, [YAD, 'guide', 'EP-pay', '--dir', T], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    const text = `${said.stdout}${said.stderr}`;
    assert.match(text, /can be skipped — the person decides: yad skip EP-pay ui-design --reason "<why>" \(on this verified Product/);
    assert.doesNotMatch(text, /cannot be skipped here/);
    assert.doesNotMatch(text, /null/);
    // A blocked step there is not the agent's to clear either.
    const st = readState(T, 'EP-pay');
    st.steps.find((s) => s.id === 'ui-design').status = 'blocked';
    st.steps.find((s) => s.id === 'ui-design').record = { reason: 'legal', by: 'alice', date: '2026-10-27' };
    put(statePath(T, 'EP-pay'), st);
    assert.deepEqual(buildGuide(T, { epic: 'EP-pay' }).agent, []);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(R, { recursive: true, force: true }); }
});

test('the review branch is named as yad gate open names it', () => {
  for (const [art, branch] of [['stories/EP-pay-S01.md', 'review/EP-pay/stories-S01'], ['stories/', 'review/EP-pay/stories'], ['epic.md', 'review/EP-pay/epic']]) {
    const p = playbook({ epicId: 'EP-pay', kind: 'review-open', step: 'x-review', status: 'todo', artifact: art }, { platform: 'github' });
    assert.ok(p.agent[0].why.includes(`\`${branch}\``), `${art}: ${p.agent[0].why}`);
  }
});

test('on a verified Product whose epic is not on origin as fetched, the skip is offered with yad skip\'s fetch caution', async () => {
  const T = await product();
  const R = tmp();
  try {
    git(R, ['init', '-q', '--bare', '-b', 'main']);
    git(T, ['remote', 'add', 'origin', R]);
    git(T, ['push', '-q', '-u', 'origin', 'main']);
    moveTo(T, 'EP-pay', 'ui-design');
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.equal(g.step.skip.command, 'yad skip EP-pay ui-design --reason "<why>"');
    assert.match(g.step.skip.note, /origin as last fetched: run `git fetch origin` first/);
    // EP-reported-agent-flow-S04: once CI owns the ledger a skip goes through a PR/MR CI applies; it is not refused.
    assert.match(g.step.skip.note, /`yad skip` opens a PR\/MR that CI applies when it merges/);
    assert.doesNotMatch(g.step.skip.note, /refused/);
    const said = spawnSync(process.execPath, [YAD, 'guide', 'EP-pay', '--dir', T], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    assert.match(`${said.stdout}${said.stderr}`, /can be skipped — the person decides: yad skip EP-pay ui-design --reason "<why>" \(checked against origin as last fetched/);
    // An unblock there carries the same caution; with no origin at all, the unreadable one.
    const st = readState(T, 'EP-pay');
    Object.assign(st.steps.find((s) => s.id === 'ui-design'), { status: 'blocked', record: { reason: 'legal', by: 'alice', date: '2026-10-27' } });
    put(statePath(T, 'EP-pay'), st);
    assert.match(buildGuide(T, { epic: 'EP-pay' }).agent[0].why, /origin as last fetched: .*the command is refused/, 'unblock keeps the refusal');
    git(T, ['remote', 'remove', 'origin']);
    assert.match(buildGuide(T, { epic: 'EP-pay' }).agent[0].why, /origin could not be read.*the command is refused/);
    // …and with no origin, the skip's own caution says what happens instead.
    st.steps.find((s) => s.id === 'ui-design').status = 'in_progress';
    delete st.steps.find((s) => s.id === 'ui-design').record;
    put(statePath(T, 'EP-pay'), st);
    const unread = buildGuide(T, { epic: 'EP-pay' }).step.skip.note;
    assert.match(unread, /origin could not be read.*`yad skip` opens a PR\/MR that CI applies when it merges/);
    assert.doesNotMatch(unread, /refused/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(R, { recursive: true, force: true }); }
});

test('a ledger word goes into a command only as a plain path or id', () => {
  assert.equal(tok('payment_service', '<repo>'), 'payment_service');
  assert.equal(tok('stories/', '<a>'), 'stories/');
  assert.equal(tok('foundation/', '<a>'), 'foundation/');
  for (const bad of ['a b', 'x;y', '../up', '-rf', '', null, '$(id)']) assert.equal(tok(bad, '<a>'), '<a>', String(bad));
  const g = buildGuide(null, { productElsewhere: '../my product' });
  assert.equal(g.agent[0].run, "yad guide --dir '../my product' --json");
  assert.equal(buildGuide(null, { productElsewhere: "../it's!" }).agent[0].run, "yad guide --dir '../it'\\''s!' --json");
});

test('a blocked step re-opened behind finished work: the person resolves it, the agent clears it on request (not where CI owns the ledger)', () => {
  const a = { epicId: 'EP-pay', kind: 'review-open', step: 'stories-review', status: 'in_review', artifact: 'stories/',
    reopened: [{ step: 'ui-design', kind: 'blocked', status: 'blocked', record: { reason: 'waiting on design' } }] };
  const p = playbook(a, { platform: null });
  assert.ok(p.agent.some((x) => x.run === 'yad unblock EP-pay ui-design' && x.ask === 'only-when-asked'));
  assert.ok(p.person.some((x) => x.act === 'unblock' && /ui-design was re-opened behind finished work, and is blocked/.test(x.why) && /waiting on design/.test(x.steps[0])));
  const v = playbook(a, { platform: 'github', verified: true, ciOwns: true });
  assert.ok(!v.agent.some((x) => (x.run ?? '').startsWith('yad unblock')));
  assert.ok(v.person.some((x) => x.act === 'unblock' && x.steps.some((st) => /yad unblock` refuses/.test(st))));
});

test('an install behind yadflow: the guide says so, from what is committed, and hands the rest to the run', async () => {
  const { installState } = await import('./guide.mjs');
  const T = await product();
  try {
    const stamp = path.join(T, '.sdlc/cli-version.json');
    const commitStamp = (v) => { put(stamp, { version: v }); git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', `chore: stamp ${v}`]); };
    commitStamp('4.0.0');
    assert.equal(installState(T, '4.7.0').behind, true);
    assert.equal(installState(T, '4.0.0').behind, false);
    assert.equal(installState(T, '3.9.9').behind, false, 'an older yadflow here is not upkeep');
    // Pre-releases compare label by label: an older build is never told to update.
    commitStamp('4.8.0-next.3');
    assert.equal(installState(T, '4.8.0-next.1').behind, false);
    assert.equal(installState(T, '4.8.0-next.4').behind, true);
    commitStamp('4.8.0-next.9');
    assert.equal(installState(T, '4.8.0-next.10').behind, true);
    // Read as committed: an update left uncommitted in the working tree still counts as behind.
    commitStamp('4.0.0');
    put(stamp, { version: '4.7.0' });
    assert.equal(installState(T, '4.7.0').behind, true);
    // The guide hands the update to the run, and the run's answer to the person.
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.deepEqual(g.situation.install.repos, [{ repo: 'product', version: '4.0.0', behind: true }]);
    assert.deepEqual(g.upkeep.agent.map((a) => [a.run, a.class, a.ask]), [['yad update --open-pr --json', 'open-pr', 'never']]);
    assert.match(g.upkeep.agent[0].why, /every `commits\[\]` row that has a `hint`, with its `reason`/);
    assert.ok(RULES.some((r) => r.id === 'update'));
    // No platform: the person publishes it their way.
    const settings = path.join(T, '.sdlc/product.json');
    put(settings, { ...JSON.parse(fs.readFileSync(settings, 'utf8')), platform: null });
    const local = buildGuide(T, { epic: 'EP-pay' });
    assert.deepEqual(local.upkeep.agent, []);
    assert.deepEqual(local.upkeep.person[0].commands, ['yad update']);
    // Current: no upkeep.
    const { VERSION } = await import('./manifest.mjs');
    commitStamp(VERSION);
    assert.equal(buildGuide(T, { epic: 'EP-pay' }).upkeep, null);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('local setup steps waiting for this machine ride the upkeep, after the update, and the guide starts no gh (E185)', async () => {
  const { localSetupActions, runLocalSetupSkip } = await import('./local-setup.mjs');
  const { VERSION } = await import('./manifest.mjs');
  const T = await product();
  const saved = [console.log, process.exitCode, process.env.PATH];
  console.log = () => {};
  try {
    put(path.join(T, '.sdlc/cli-version.json'), { version: VERSION });
    // Every shipped tool skipped, and one team step.
    put(path.join(T, '.sdlc/toolbox.json'), { shipped: Object.fromEntries(TOOLBOX_IDS.map((id) => [id, 'skip'])) });
    for (const a of localSetupActions(T)) if (!a.writesNothing) a.apply();
    const file = path.join(T, '.sdlc/local-setup.json');
    const team = { id: 'docker', title: 'Install Docker', purpose: 'runs the API', impact: 'adds Docker', when: 'optional', commands: ['brew install docker'], check: { run: 'docker --version' } };
    put(file, { ...JSON.parse(fs.readFileSync(file, 'utf8')), team: [team] });
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: local setup']);

    // A gh or glab the guide started would leave a mark: none may (the login check can reach the network).
    const calls = path.join(T, '.calls');
    if (process.platform !== 'win32') {
      const bin = path.join(T, '.bin');
      fs.mkdirSync(bin);
      for (const name of ['gh', 'glab']) { const f = path.join(bin, name); fs.writeFileSync(f, `#!/bin/sh\necho ${name} >> '${calls}'\nexit 1\n`); fs.chmodSync(f, 0o755); }
      process.env.PATH = `${bin}${path.delimiter}${saved[2]}`;
    }
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.ok(!fs.existsSync(calls), 'the guide started gh or glab');
    assert.ok(g.upkeep.localSetup.ask.includes('platform-login'), 'judged by the record: not checked here');
    assert.ok(g.upkeep.localSetup.ask.includes('docker'));
    assert.equal(g.upkeep.agent.length, 1, 'not behind: only the local setup');
    const run = g.upkeep.agent[0];
    assert.deepEqual([run.run, run.class, run.ask], ['yad local-setup list --json', 'read', 'never']);
    assert.match(run.why, /docker/);
    assert.ok(RULES.some((r) => r.id === 'local-setup'));

    // The person said no: it waits no more.
    runLocalSetupSkip(T, { ids: ['docker'], reason: 'not for me' });
    assert.ok(!buildGuide(T, { epic: 'EP-pay' }).upkeep.localSetup.ask.includes('docker'));

    // Behind as well: the update comes first.
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0' });
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: old stamp']);
    const both = buildGuide(T, { epic: 'EP-pay' }).upkeep;
    assert.deepEqual(both.agent.map((x) => x.run), ['yad update --open-pr --json', 'yad local-setup list --json']);
  } finally { [console.log, process.exitCode, process.env.PATH] = saved; fs.rmSync(T, { recursive: true, force: true }); }
});

// Two clones of one Product with an origin, for the run's own reading of what origin holds.
async function twoClones() {
  const P = tmp();
  const R = path.join(P, 'origin.git');
  const A = path.join(P, 'a');
  const B = path.join(P, 'b');
  git(P, ['init', '-q', '--bare', '-b', 'main', R]);
  fs.mkdirSync(A);
  git(A, ['init', '-q', '-b', 'main']);
  const noGlobalIgnore = (d) => git(d, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
  for (const d of [A]) { git(d, ['config', 'user.name', 'Alice Smith']); git(d, ['config', 'user.email', 'alice@work.com']); git(d, ['config', 'commit.gpgsign', 'false']); noGlobalIgnore(d); }
  put(path.join(A, '.sdlc/product.json'), { platform: 'github', git_url: 'git@github.com:acme/product.git', default_branch: 'main' });
  put(path.join(A, '.sdlc/cli-version.json'), { version: '4.0.0' });
  git(A, ['add', '-A']); git(A, ['commit', '-q', '-m', 'chore: start']);
  git(A, ['remote', 'add', 'origin', R]); git(A, ['push', '-q', '-u', 'origin', 'main']);
  git(P, ['clone', '-q', '-b', 'main', R, B]);
  for (const d of [B]) { git(d, ['config', 'user.name', 'Bo Lee']); git(d, ['config', 'user.email', 'bo@work.com']); git(d, ['config', 'commit.gpgsign', 'false']); noGlobalIgnore(d); }
  return { P, R, A, B };
}

test('the run reads origin first: an update opened from another clone is held, and one already merged is "pull it", never a second PR/MR', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { VERSION } = await import('./manifest.mjs');
  const { P, A, B } = await twoClones();
  try {
    // Clone A opens the update.
    const calls = [];
    const creator = (platform, opts) => { calls.push(opts.head); return { ok: true, url: 'https://github.com/acme/product/pull/1' }; };
    await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.equal(calls.length, 1);
    // Clone B, never fetched since: held as on review, nothing written, no PR.
    const rb = await reconcile(B, { fix: true, scope: 'changed', openPr: true, creator });
    assert.deepEqual(rb.commits.map((c) => [c.reason, c.error]), [['open', false]]);
    assert.match(rb.commits[0].hint, /a person merges its PR\/MR, then run this again/);
    assert.equal(git(B, ['status', '--porcelain']), '');
    assert.equal(calls.length, 1, 'no second PR/MR');
    // The PR merges on origin, and its branch is deleted there.
    git(A, ['push', '-q', 'origin', `chore/yad-update-v${VERSION}:main`]);
    // Deleted on origin only, as the web page's button does: clone B still has its copy of the branch.
    git(A, ['push', '-q', 'origin', '--delete', `chore/yad-update-v${VERSION}`]);
    assert.ok(git(B, ['branch', '-r']).includes(`origin/chore/yad-update-v${VERSION}`));
    // Clone B, stale again: the run fetches, drops its copy of the deleted branch, sees the update merged,
    // and says to pull.
    const rm = await reconcile(B, { fix: true, scope: 'changed', openPr: true, creator });
    assert.deepEqual(rm.commits.map((c) => c.reason), ['merged']);
    assert.ok(!git(B, ['branch', '-r']).includes(`origin/chore/yad-update-v${VERSION}`), 'the copy of a branch origin lost is dropped');
    assert.match(rm.commits[0].hint, /pull --ff-only origin main/);
    assert.equal(git(B, ['status', '--porcelain']), '');
    assert.equal(calls.length, 1, 'never a second PR/MR for a merged update');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('the run after a pull is not held as merged; a person\'s own file in a skill folder never rides the update', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { VERSION } = await import('./manifest.mjs');
  const { P, R, A, B } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/3' });
    // Install everything, commit it, and make the stamp old again: the next update has folders already right.
    await reconcile(A, { fix: true, scope: 'all' });
    put(path.join(A, '.sdlc/cli-version.json'), { version: '4.0.0' });
    git(A, ['add', '-A']); git(A, ['commit', '-q', '-m', 'chore: install']); git(A, ['push', '-q']);
    const skills = fs.readdirSync(path.join(A, '.claude/skills')).filter((d) => d.startsWith('yad-'));
    const [skill, old] = skills;
    put(path.join(A, '.claude/skills', skill, 'my-notes.md'), 'private\n');
    // A second folder the update rewrites (outdated), holding a person's committed file and an untracked one.
    fs.appendFileSync(path.join(A, '.claude/skills', old, 'SKILL.md'), '\nan older line\n');
    put(path.join(A, '.claude/skills', old, 'team-notes.md'), 'ours\n');
    git(A, ['add', '-A', `.claude/skills/${old}`]); git(A, ['commit', '-q', '-m', 'docs: team notes']); git(A, ['push', '-q']);
    put(path.join(A, '.claude/skills', old, 'scratch.md'), 'mine\n');
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.equal(r.commits[0].opened, true);
    const files = git(R, ['diff', '--name-only', 'main', `chore/yad-update-v${VERSION}`]).split('\n');
    assert.ok(files.includes('.sdlc/cli-version.json'), files.join(', '));
    assert.ok(files.includes(`.claude/skills/${old}/SKILL.md`), `the outdated folder is updated: ${files.join(', ')}`);
    assert.ok(!files.some((f) => /(my|team)-notes\.md$|scratch\.md$/.test(f)), `never the person's own file: ${files.join(', ')}`);
    for (const f of [`${skill}/my-notes.md`, `${old}/team-notes.md`, `${old}/scratch.md`]) {
      assert.ok(fs.existsSync(path.join(A, '.claude/skills', f)), `${f} is left where it was`);
    }
    // The PR merges; clone B pulls it. The next run there is not "merged — pull it": it was pulled.
    git(A, ['push', '-q', 'origin', `chore/yad-update-v${VERSION}:main`]);
    git(B, ['pull', '-q', '--ff-only', 'origin', 'main']);
    const again = await reconcile(B, { fix: true, scope: 'changed', openPr: true, creator });
    assert.ok(!again.commits.some((c) => c.reason === 'merged'), JSON.stringify(again.commits));
    // Clone A pulls too. Its own update branch, left behind, is not "on review": a same-version repair runs.
    git(A, ['pull', '-q', '--ff-only', 'origin', 'main']);
    // A managed file deleted on the default branch: the repair puts it back.
    git(A, ['rm', '-q', `.claude/skills/${skill}/SKILL.md`]); git(A, ['commit', '-q', '-m', 'chore: lose a file']); git(A, ['push', '-q']);
    const blocked = await reconcile(A, { fix: true, scope: 'all', openPr: true, creator });
    assert.ok(!blocked.commits.some((c) => c.reason === 'open'), JSON.stringify(blocked.commits));
    // The local branch held only the update's own commit, so it is gone; origin still has the branch: said.
    assert.equal(git(A, ['branch', '--list', `chore/yad-update-v${VERSION}`]), '', JSON.stringify(blocked.commits));
    assert.deepEqual(blocked.commits.map((c) => c.reason), ['leftover-branch']);
    assert.match(blocked.commits[0].hint, /push origin --delete/);
    assert.notEqual(git(A, ['status', '--porcelain']), '', 'the repair waits in the working tree, unstaged');
    assert.equal(git(A, ['diff', '--cached', '--name-only']), '');
    process.exitCode = 0;
    git(A, ['push', '-q', 'origin', '--delete', `chore/yad-update-v${VERSION}`]);
    const repaired = await reconcile(A, { fix: true, scope: 'all', openPr: true, creator });
    assert.deepEqual(repaired.commits.map((c) => [c.reason ?? null, c.opened]), [[null, true]]);
    assert.ok(git(R, ['diff', '--name-only', 'main', `chore/yad-update-v${VERSION}`]).includes(`.claude/skills/${skill}/SKILL.md`));
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('a repo newer than the yadflow running is refused, never rolled back; a failed git add is said', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, A } = await twoClones();
  try {
    const creator = () => { throw new Error('no PR/MR'); };
    put(path.join(A, '.sdlc/cli-version.json'), { version: '99.0.0' });
    git(A, ['commit', '-q', '-am', 'chore: newer']); git(A, ['push', '-q']);
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.deepEqual(r.commits.map((c) => [c.reason, c.error]), [['newer', true]]);
    assert.match(r.commits[0].hint, /update yadflow itself to v99\.0\.0 or later/);
    assert.equal(git(A, ['status', '--porcelain']), '', 'nothing written');
    assert.equal(process.exitCode, 1);
    process.exitCode = 0;
    // A git add that fails (a leftover index.lock): said, with nothing committed and no branch.
    put(path.join(A, '.sdlc/cli-version.json'), { version: '4.0.0' });
    git(A, ['commit', '-q', '-am', 'chore: older']); git(A, ['push', '-q']);
    const lock = path.join(A, '.git/index.lock');
    const ran = await (async () => {
      fs.writeFileSync(lock, '');
      try { return await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator }); } finally { fs.rmSync(lock, { force: true }); }
    })();
    assert.deepEqual(ran.commits.map((c) => [c.reason, c.committed]), [['add-failed', false]]);
    assert.match(ran.commits[0].hint, /index\.lock/);
    assert.notEqual(git(A, ['status', '--porcelain']), '', 'the update is in the working tree');
    assert.equal(git(A, ['rev-parse', '--abbrev-ref', 'HEAD']), 'main');
    // #508: a person's own ignore rule hides `.claude/`, whose files the repo tracks. git add refuses; the hint
    // names the rule and the way out — never a lock that is not there.
    process.exitCode = 0;
    git(A, ['add', '-A']); git(A, ['commit', '-q', '-m', 'chore: the install, tracked']); git(A, ['push', '-q']);
    const skillFile = git(A, ['ls-files', '.claude/skills']).split('\n').find((f) => f.endsWith('/SKILL.md'));
    assert.ok(skillFile, 'the install tracks a skill');
    fs.appendFileSync(path.join(A, skillFile), '\nedited by hand\n');
    const excludes = path.join(P, 'gitignore_global');
    fs.writeFileSync(excludes, '# mine\n.claude/\n');
    git(A, ['config', 'core.excludesFile', excludes]);
    const hidden = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.deepEqual(hidden.commits.map((c) => [c.reason, c.committed]), [['add-failed', false]]);
    assert.match(hidden.commits[0].hint, /^git would not stage the update's files under \.claude in \.: an ignore rule hides that folder — .*gitignore_global:2 \(`\.claude\/`\), a rule outside this repo, which CI and the rest of the team do not have\. Remove or narrow that rule, or add `!\/\.claude\/` to this repo's \.gitignore; then run this again: .* \(git said: .+\)$/);
    assert.doesNotMatch(hidden.commits[0].hint, /index\.lock/);
    assert.equal(git(A, ['diff', '--cached', '--name-only']), '', 'nothing left staged');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('a held repo has its row too when another repo goes ahead', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { VERSION } = await import('./manifest.mjs');
  const P = tmp();
  const T = path.join(P, 'product');
  const A = path.join(P, 'app');
  try {
    for (const d of [T, A]) {
      const r = path.join(P, `${path.basename(d)}.git`);
      git(P, ['init', '-q', '--bare', '-b', 'main', r]);
      fs.mkdirSync(d);
      git(d, ['init', '-q', '-b', 'main']);
      git(d, ['config', 'user.name', 'Alice Smith']); git(d, ['config', 'user.email', 'alice@work.com']); git(d, ['config', 'commit.gpgsign', 'false']); git(d, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
      git(d, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
      git(d, ['remote', 'add', 'origin', r]); git(d, ['push', '-q', '-u', 'origin', 'main']);
    }
    put(path.join(T, '.sdlc/product.json'), { platform: 'github', git_url: 'git@github.com:acme/product.git', default_branch: 'main' });
    put(path.join(T, '.sdlc/repos.json'), { repos: [{ name: 'app', path: '../app', platform: 'github', default_branch: 'main' }] });
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: settings']); git(T, ['push', '-q']);
    git(A, ['branch', `chore/yad-update-v${VERSION}`]);
    const r = await reconcile(T, { fix: true, scope: 'all', openPr: true, creator: () => ({ ok: true, url: 'https://github.com/acme/product/pull/4' }) });
    const app = r.commits.find((c) => c.label === 'app');
    assert.deepEqual([app.reason, app.error], ['open', false]);
    assert.match(app.hint, /on review/);
    assert.ok(r.commits.some((c) => c.product && c.opened), JSON.stringify(r.commits));
    assert.equal(git(A, ['status', '--porcelain']), '', 'nothing written in the held repo');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('an update a failed push left in the working tree is carried by the next run', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, R, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/2' });
    git(A, ['remote', 'set-url', '--push', 'origin', path.join(P, 'nowhere.git')]);
    const failed = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.equal(failed.commits[0].reason, 'push-failed');
    assert.notEqual(git(A, ['status', '--porcelain']), '', 'the update is still here, uncommitted');
    process.exitCode = 0;
    git(A, ['remote', 'set-url', '--push', 'origin', R]);
    const again = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.deepEqual([again.commits[0].pushed, again.commits[0].opened], [true, true]);
    // Nothing left behind, the hook settings included. Only a source checkout's build output in the yad-docs
    // template (node_modules, dist) is left: the published package does not ship it.
    const left = git(A, ['status', '--porcelain', '-uall']).split('\n').filter((l) => l && !/^\?\? \.claude\/skills\/yad-docs\/templates\/app\/(node_modules|dist)\//.test(l));
    assert.deepEqual(left, [], 'nothing left behind');
    const files = git(R, ['diff', '--name-only', 'main', `chore/yad-update-v${(await import('./manifest.mjs')).VERSION}`]).split('\n');
    assert.ok(files.length > 1, `more than the stamp: ${files.join(', ')}`);
    assert.ok(files.includes('.claude/settings.json') && files.includes('hooks/yad-capture.mjs'), `the hook script and the entry that runs it land together: ${files.join(', ')}`);
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('hook settings with the person\'s own uncommitted edits never ride the update: said in a row', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, R, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/5' });
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(ls)'] } });
    git(A, ['add', '.claude/settings.json']); git(A, ['commit', '-q', '-m', 'chore: settings']); git(A, ['push', '-q']);
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(ls)', 'Bash(pwd)'] } });
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    const row = r.commits.find((c) => c.reason === 'settings-uncommitted');
    assert.ok(row, JSON.stringify(r.commits));
    assert.match(row.hint, /commit \.claude\/settings\.json as it now stands/);
    const files = git(R, ['diff', '--name-only', 'main', `chore/yad-update-v${(await import('./manifest.mjs')).VERSION}`]).split('\n');
    assert.ok(!files.includes('.claude/settings.json'), files.join(', '));
    assert.match(fs.readFileSync(path.join(A, '.claude/settings.json'), 'utf8'), /Bash\(pwd\)/, 'their edit is still there');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('hook settings whose yad entries are already committed: the person\'s own edit there gets no row', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/6' });
    // Everything installed and committed, then the stamp made old so the next update has work to do.
    await reconcile(A, { fix: true, scope: 'all' });
    put(path.join(A, '.sdlc/cli-version.json'), { version: '4.0.0' });
    git(A, ['add', '-A']); git(A, ['commit', '-q', '-m', 'chore: install']); git(A, ['push', '-q']);
    const file = path.join(A, '.claude/settings.json');
    put(file, { ...JSON.parse(fs.readFileSync(file, 'utf8')), permissions: { allow: ['Bash(npm test)'] } });
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.ok(!r.commits.some((c) => c.reason === 'settings-uncommitted'), JSON.stringify(r.commits));
    assert.ok(r.commits.some((c) => c.opened), JSON.stringify(r.commits));
    assert.match(fs.readFileSync(file, 'utf8'), /npm test/, 'their edit is still there');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('the AGENTS.md rules block rides the update when it is yad\'s change alone; the team\'s committed text is kept', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, R, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/7' });
    put(path.join(A, 'AGENTS.md'), '# Our team rules\n');
    git(A, ['add', 'AGENTS.md']); git(A, ['commit', '-q', '-m', 'docs: team rules']); git(A, ['push', '-q']);
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.ok(!r.commits.some((c) => c.reason === 'agents-uncommitted'), JSON.stringify(r.commits));
    const branch = `chore/yad-update-v${(await import('./manifest.mjs')).VERSION}`;
    const files = git(R, ['diff', '--name-only', 'main', branch]).split('\n');
    assert.ok(files.includes('AGENTS.md'), files.join(', '));
    const shipped = git(R, ['show', `${branch}:AGENTS.md`]);
    assert.ok(shipped.startsWith('# Our team rules\n\n<!-- yadflow:begin'), shipped.slice(0, 80));
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('AGENTS.md a run already wrote (its push failed) still rides the update, whatever blank lines the team left at its end', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, R, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/9' });
    put(path.join(A, 'AGENTS.md'), '# Our team rules\n\n\n');
    git(A, ['add', 'AGENTS.md']); git(A, ['commit', '-q', '-m', 'docs: team rules']); git(A, ['push', '-q']);
    // The block written on disk, as a run whose push failed leaves it.
    const { agentFileActions } = await import('./plan.mjs');
    agentFileActions(A, ['.agents']).forEach((a) => a.apply());
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.ok(!r.commits.some((c) => c.reason === 'agents-uncommitted'), JSON.stringify(r.commits));
    const files = git(R, ['diff', '--name-only', 'main', `chore/yad-update-v${(await import('./manifest.mjs')).VERSION}`]).split('\n');
    assert.ok(files.includes('AGENTS.md'), files.join(', '));
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('AGENTS.md with the team\'s own uncommitted edits never rides the update: said in a row', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, R, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/8' });
    put(path.join(A, 'AGENTS.md'), '# Our team rules\n');
    git(A, ['add', 'AGENTS.md']); git(A, ['commit', '-q', '-m', 'docs: team rules']); git(A, ['push', '-q']);
    put(path.join(A, 'AGENTS.md'), '# Our team rules\n\nA new rule, not committed.\n');
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    const row = r.commits.find((c) => c.reason === 'agents-uncommitted');
    assert.ok(row, JSON.stringify(r.commits));
    assert.match(row.hint, /left its yadflow rules block out of the PR\/MR: commit AGENTS\.md as it now stands/);
    const files = git(R, ['diff', '--name-only', 'main', `chore/yad-update-v${(await import('./manifest.mjs')).VERSION}`]).split('\n');
    assert.ok(!files.includes('AGENTS.md'), files.join(', '));
    const now = fs.readFileSync(path.join(A, 'AGENTS.md'), 'utf8');
    assert.match(now, /A new rule, not committed\./, 'their edit is still there');
    assert.match(now, /yadflow:end/, 'the block is written on disk');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

// #555: a shared file the repo's own .gitignore keeps out of git can never ride a PR/MR, so it gets no row.
for (const [label, rule] of [['the file', '.claude/settings.json'], ['its folder', '.claude/']]) {
  test(`#555: hook settings the Product gitignores (a rule on ${label}) get no row, and stay as they are`, async () => {
    const { reconcile } = await import('./reconcile.mjs');
    const { P, R, A } = await twoClones();
    try {
      const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/10' });
      put(path.join(A, '.gitignore'), `${rule}\n`);
      git(A, ['add', '.gitignore']); git(A, ['commit', '-q', '-m', 'chore: ignore']); git(A, ['push', '-q']);
      put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(ls)'] } });
      const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
      assert.ok(!r.commits.some((c) => c.reason === 'settings-uncommitted'), JSON.stringify(r.commits));
      assert.ok(r.commits.some((c) => c.opened), JSON.stringify(r.commits));
      const files = git(R, ['diff', '--name-only', 'main', `chore/yad-update-v${(await import('./manifest.mjs')).VERSION}`]).split('\n');
      assert.ok(!files.includes('.claude/settings.json'), files.join(', '));
      assert.match(fs.readFileSync(path.join(A, '.claude/settings.json'), 'utf8'), /Bash\(ls\)/, 'their entry is still there');
    } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
  });
}

test('#555: hook settings hidden by a rule only this machine has keep the row, naming the rule and git add -f', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/11' });
    put(path.join(A, '.git/info/exclude'), '.claude/settings.json\n');
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(ls)'] } });
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    const row = r.commits.find((c) => c.reason === 'settings-uncommitted');
    assert.ok(row, JSON.stringify(r.commits));
    assert.match(row.hint, /an ignore rule only this machine has \(\.git\/info\/exclude:1, `\.claude\/settings\.json`\) hides \.claude\/settings\.json/);
    assert.match(row.hint, /git add -f \.claude\/settings\.json/);
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

// The settings file is yad's alone (this run writes it from nothing): a committed rule still gets no row, and a
// rule only this machine has gets the row — staging would otherwise drop it without a word (review 1).
test('#555: settings this run creates, hidden by a committed .gitignore: no row, the PR/MR opens', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/13' });
    put(path.join(A, '.gitignore'), '.claude/settings.json\n');
    git(A, ['add', '.gitignore']); git(A, ['commit', '-q', '-m', 'chore: ignore']); git(A, ['push', '-q']);
    assert.ok(!fs.existsSync(path.join(A, '.claude/settings.json')));
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.ok(!r.commits.some((c) => c.reason === 'settings-uncommitted'), JSON.stringify(r.commits));
    assert.ok(r.commits.some((c) => c.opened), JSON.stringify(r.commits));
    assert.ok(fs.existsSync(path.join(A, '.claude/settings.json')), 'written on this machine');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

for (const [label, hide, source] of [
  ['.git/info/exclude', (A) => put(path.join(A, '.git/info/exclude'), '.claude/settings.json\n'), /\.git\/info\/exclude:1/],
  ['a global ignore file', (A, P) => { put(path.join(P, 'global-ignore'), '.claude/\n'); git(A, ['config', 'core.excludesFile', path.join(P, 'global-ignore')]); }, /global-ignore:1, `\.claude\/`\)/],
  ['a .gitignore line not committed', (A) => put(path.join(A, '.gitignore'), '.claude/settings.json\n'), /\(\.gitignore:1, `\.claude\/settings\.json`, not committed\)/],
]) {
  test(`#555: settings this run creates, hidden by ${label}: the row names the rule and git add -f`, async () => {
    const { reconcile } = await import('./reconcile.mjs');
    const { P, A } = await twoClones();
    try {
      const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/14' });
      hide(A, P);
      const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
      const row = r.commits.find((c) => c.reason === 'settings-uncommitted');
      assert.ok(row, JSON.stringify(r.commits));
      assert.match(row.hint, source);
      assert.match(row.hint, /hides \.claude\/settings\.json, so the update left its entries \(hooks, the read-only allow list\) out of the PR\/MR/);
      assert.match(row.hint, /git add -f \.claude\/settings\.json/);
    } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
  });
}

// The team's rule is a line the committed ignore file holds (review 2): an unrelated edit not yet committed, or
// the line moved, keeps it the team's; the line added but not committed is this machine's.
test('#555: a committed .gitignore rule stays the team\'s beside an unrelated edit not yet committed', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/16' });
    put(path.join(A, '.gitignore'), 'node_modules/\n.claude/settings.json\n');
    git(A, ['add', '.gitignore']); git(A, ['commit', '-q', '-m', 'chore: ignore']); git(A, ['push', '-q']);
    put(path.join(A, '.gitignore'), '.env.local\nnode_modules/\n.claude/settings.json\n');
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(ls)'] } });
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.ok(!r.commits.some((c) => c.reason === 'settings-uncommitted'), JSON.stringify(r.commits));
    assert.ok(r.commits.some((c) => c.opened), JSON.stringify(r.commits));
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('#555: a committed .gitignore with a byte-order mark and Windows line endings still holds the team\'s rule', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/18' });
    put(path.join(A, '.gitignore'), '\uFEFF.claude/settings.json  \r\nnode_modules/\r\n');
    git(A, ['add', '.gitignore']); git(A, ['commit', '-q', '-m', 'chore: ignore']); git(A, ['push', '-q']);
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(ls)'] } });
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.ok(!r.commits.some((c) => c.reason === 'settings-uncommitted'), JSON.stringify(r.commits));
    assert.ok(r.commits.some((c) => c.opened), JSON.stringify(r.commits));
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('#555: a rule line added to a committed .gitignore but not committed is this machine\'s: the row stays', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/17' });
    put(path.join(A, '.gitignore'), 'node_modules/\n');
    git(A, ['add', '.gitignore']); git(A, ['commit', '-q', '-m', 'chore: ignore']); git(A, ['push', '-q']);
    put(path.join(A, '.gitignore'), 'node_modules/\n.claude/settings.json\n');
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(ls)'] } });
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    const row = r.commits.find((c) => c.reason === 'settings-uncommitted');
    assert.ok(row, JSON.stringify(r.commits));
    assert.match(row.hint, /\(\.gitignore:2, `\.claude\/settings\.json`, not committed\)/);
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('#555: the local setup file\'s row names its own steps, never the hook entries', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/15' });
    put(path.join(A, '.git/info/exclude'), '.sdlc/local-setup.json\n');
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    const row = r.commits.find((c) => /local-setup\.json/.test(c.hint ?? ''));
    assert.ok(row, JSON.stringify(r.commits));
    assert.match(row.hint, /left its yadflow steps out of the PR\/MR/);
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('#555: an AGENTS.md the Product gitignores gets no agents-uncommitted row either', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, R, A } = await twoClones();
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/12' });
    put(path.join(A, '.gitignore'), 'AGENTS.md\n');
    git(A, ['add', '.gitignore']); git(A, ['commit', '-q', '-m', 'chore: ignore']); git(A, ['push', '-q']);
    put(path.join(A, 'AGENTS.md'), '# My own rules\n');
    const r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator });
    assert.ok(!r.commits.some((c) => c.reason === 'agents-uncommitted'), JSON.stringify(r.commits));
    const files = git(R, ['diff', '--name-only', 'main', `chore/yad-update-v${(await import('./manifest.mjs')).VERSION}`]).split('\n');
    assert.ok(!files.includes('AGENTS.md'), files.join(', '));
    assert.match(fs.readFileSync(path.join(A, 'AGENTS.md'), 'utf8'), /# My own rules/, 'their text is still there');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('#555: ignoreFileLines reads an ignore file\'s lines as git does', async () => {
  const { ignoreFileLines } = await import('./update-commit.mjs');
  const cases = [
    ['a  ', 'a'], ['a\t', 'a\t'], ['a\\ ', 'a\\ '], ['a\\  ', 'a\\ '], ['a\\\\  ', 'a\\\\'],
    ['\\\\  ', '\\\\'], ['\\ ', '\\ '], ['   ', ''], ['a\r', 'a'], ['a  \r', 'a'],
    ['\\\\\\  ', '\\\\\\ '], ['a\\ \r', 'a\\ '],
  ];
  for (const [line, want] of cases) assert.deepEqual(ignoreFileLines(line), [want], JSON.stringify(line));
  assert.deepEqual(ignoreFileLines('\uFEFFx\r\ny\n'), ['x', 'y', '']);
  assert.deepEqual(ignoreFileLines('x\uFEFF'), ['x\uFEFF'], 'a mark only counts at the start');
});

test('#555: ignoreRules names a file rule and a folder rule, says whose rule it is, and never counts a negation', async () => {
  const { ignoreRules } = await import('./update-commit.mjs');
  const P = tmp();
  try {
    git(P, ['init', '-q', '-b', 'main']);
    git(P, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
    put(path.join(P, '.gitignore'), 'secret.txt\nbuild/\n*.log\n!keep.log\n');
    put(path.join(P, '.git/info/exclude'), 'mine.md\n');
    for (const f of ['secret.txt', 'build/out.js', 'keep.log', 'mine.md', 'plain.md']) put(path.join(P, f), 'x');
    const got = ignoreRules(P, ['secret.txt', 'build/out.js', 'keep.log', 'mine.md', 'plain.md']);
    assert.deepEqual(got.get('secret.txt'), { source: '.gitignore', line: 1, pattern: 'secret.txt', outside: false });
    assert.deepEqual(got.get('build/out.js'), { source: '.gitignore', line: 2, pattern: 'build/', outside: false });
    assert.equal(got.get('mine.md').outside, true);
    assert.equal(got.get('mine.md').source, '.git/info/exclude');
    assert.ok(!got.has('keep.log') && !got.has('plain.md'), [...got.keys()].join(', '));
    assert.equal(ignoreRules(P, []).size, 0);
  } finally { fs.rmSync(P, { recursive: true, force: true }); }
});

test('a code repo yad never wired: its own AGENTS.md is left alone by update --open-pr, with no row', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const P = tmp();
  const T = path.join(P, 'product');
  const A = path.join(P, 'app');
  const RT = tmp();
  const RA = tmp();
  try {
    fs.mkdirSync(T); fs.mkdirSync(A);
    for (const [d, r] of [[T, RT], [A, RA]]) {
      git(r, ['init', '-q', '--bare', '-b', 'main']);
      git(d, ['init', '-q', '-b', 'main']);
      git(d, ['config', 'user.name', 'Alice Smith']);
      git(d, ['config', 'user.email', 'alice@work.com']);
      git(d, ['config', 'commit.gpgsign', 'false']); git(d, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
      git(d, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
      git(d, ['remote', 'add', 'origin', r]);
      git(d, ['push', '-q', '-u', 'origin', 'main']);
    }
    put(path.join(T, '.sdlc/product.json'), { platform: 'github', git_url: 'git@github.com:acme/product.git', default_branch: 'main' });
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0' });
    put(path.join(T, '.sdlc/repos.json'), { repos: [{ name: 'app', path: '../app', platform: 'github', default_branch: 'main' }] });
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: settings']); git(T, ['push', '-q']);
    // The team's own AGENTS.md, committed, then edited and not committed (E158 review 4).
    fs.writeFileSync(path.join(A, 'AGENTS.md'), '# App notes\n');
    git(A, ['add', 'AGENTS.md']); git(A, ['commit', '-q', '-m', 'docs: notes']); git(A, ['push', '-q']);
    fs.writeFileSync(path.join(A, 'AGENTS.md'), '# App notes\n\nNot committed.\n');
    const r = await reconcile(T, { fix: true, scope: 'changed', openPr: true, creator: () => ({ ok: true, url: 'https://github.com/acme/product/pull/10' }) });
    assert.ok(!r.commits.some((c) => c.reason === 'agents-uncommitted'), JSON.stringify(r.commits));
    assert.equal(fs.readFileSync(path.join(A, 'AGENTS.md'), 'utf8'), '# App notes\n\nNot committed.\n', 'never written');
  } finally { for (const d of [P, RT, RA]) fs.rmSync(d, { recursive: true, force: true }); process.exitCode = 0; }
});

test('--open-pr is all or nothing: one repo that cannot take it, and nothing is written anywhere', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const P = tmp();
  const T = path.join(P, 'product');
  const A = path.join(P, 'app');
  const RT = tmp();
  const RA = tmp();
  try {
    fs.mkdirSync(T); fs.mkdirSync(A);
    for (const [d, r] of [[T, RT], [A, RA]]) {
      git(r, ['init', '-q', '--bare', '-b', 'main']);
      git(d, ['init', '-q', '-b', 'main']);
      git(d, ['config', 'user.name', 'Alice Smith']);
      git(d, ['config', 'user.email', 'alice@work.com']);
      git(d, ['config', 'commit.gpgsign', 'false']); git(d, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
      git(d, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
      git(d, ['remote', 'add', 'origin', r]);
      git(d, ['push', '-q', '-u', 'origin', 'main']);
    }
    put(path.join(T, '.sdlc/product.json'), { platform: 'github', git_url: 'git@github.com:acme/product.git', default_branch: 'main' });
    put(path.join(T, '.sdlc/repos.json'), { repos: [{ name: 'app', path: '../app', platform: 'github', default_branch: 'main' }] });
    git(T, ['add', '-A']);
    git(T, ['commit', '-q', '-m', 'chore: settings']);
    git(T, ['push', '-q']);
    git(A, ['checkout', '-q', '-b', 'feat/x']);
    const r = await reconcile(T, { fix: true, scope: 'all', openPr: true, creator: () => { throw new Error('no PR may open'); } });
    assert.equal(r.applied, 0);
    assert.deepEqual(r.commits.map((c) => [c.label, c.reason]), [['app', 'branch']]);
    assert.equal(git(T, ['status', '--porcelain']), '', 'nothing written in the Product');
    assert.equal(git(A, ['status', '--porcelain']), '', 'nothing written in the repo on a feature branch');
    assert.equal(process.exitCode, 1);
    process.exitCode = 0;
  } finally { for (const d of [P, RT, RA]) fs.rmSync(d, { recursive: true, force: true }); process.exitCode = 0; }
});

test('--open-pr reaches every cloned repo: one on a feature branch stops it even with nothing of its own to update', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { VERSION } = await import('./manifest.mjs');
  const P = tmp();
  const T = path.join(P, 'product');
  const A = path.join(P, 'app');
  const RT = tmp();
  const RA = tmp();
  try {
    fs.mkdirSync(T); fs.mkdirSync(A);
    for (const [d, r] of [[T, RT], [A, RA]]) {
      git(r, ['init', '-q', '--bare', '-b', 'main']);
      git(d, ['init', '-q', '-b', 'main']);
      git(d, ['config', 'user.name', 'Alice Smith']);
      git(d, ['config', 'user.email', 'alice@work.com']);
      git(d, ['config', 'commit.gpgsign', 'false']); git(d, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
      git(d, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
      git(d, ['remote', 'add', 'origin', r]);
      git(d, ['push', '-q', '-u', 'origin', 'main']);
    }
    put(path.join(T, '.sdlc/product.json'), { platform: 'github', git_url: 'git@github.com:acme/product.git', default_branch: 'main' });
    put(path.join(T, '.sdlc/repos.json'), { repos: [{ name: 'app', path: '../app', platform: 'github', default_branch: 'main' }] });
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: settings']); git(T, ['push', '-q']);
    // The app's own work, on its feature branch; its managed ledger already current.
    git(A, ['checkout', '-q', '-b', 'feat/x']);
    put(path.join(A, '.sdlc/managed.json'), { version: VERSION, files: {} });
    git(A, ['add', '-A']); git(A, ['commit', '-q', '-m', 'feat: my work']);
    const r = await reconcile(T, { fix: true, scope: 'all', openPr: true, creator: () => { throw new Error('no PR may open'); } });
    assert.equal(r.applied, 0);
    assert.deepEqual(r.commits.map((c) => [c.label, c.reason]), [['app', 'branch']]);
    assert.equal(git(A, ['rev-parse', '--abbrev-ref', 'HEAD']), 'feat/x', 'never moved off its branch');
    assert.equal(git(A, ['status', '--porcelain']), '');
    assert.equal(git(T, ['status', '--porcelain']), '');
    process.exitCode = 0;
  } finally { for (const d of [P, RT, RA]) fs.rmSync(d, { recursive: true, force: true }); process.exitCode = 0; }
});

test('a push that fails keeps the update in the working tree, unstaged, deletions included, and drops the branch', async () => {
  const { openUpdatePr } = await import('./update-commit.mjs');
  const T = tmp();
  try {
    git(T, ['init', '-q', '-b', 'main']);
    git(T, ['config', 'user.name', 'Alice Smith']);
    git(T, ['config', 'user.email', 'alice@work.com']);
    git(T, ['config', 'commit.gpgsign', 'false']);
    put(path.join(T, 'old.sh'), 'old\n');
    put(path.join(T, 'a.txt'), 'v1\n');
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: start']);
    git(T, ['remote', 'add', 'origin', path.join(T, 'no-such-remote')]);
    fs.rmSync(path.join(T, 'old.sh'));
    put(path.join(T, 'a.txt'), 'v2\n');
    // The person's own change, staged before the run: it stays staged, and never rides the update.
    put(path.join(T, 'mine.txt'), 'mine\n');
    git(T, ['add', 'mine.txt']);
    const r = openUpdatePr({ root: T, paths: ['old.sh', 'a.txt'], items: [] }, { productRoot: T, defaultBranch: 'main', platform: 'github', creator: () => ({ ok: true }), version: '4.7.0', checked: true });
    assert.deepEqual([r.pushed, r.error], [false, true]);
    assert.equal(git(T, ['rev-parse', '--abbrev-ref', 'HEAD']), 'main');
    assert.equal(git(T, ['branch', '--list', 'chore/yad-update-v4.7.0']), '', 'the branch is dropped, so a later run retries');
    assert.equal(fs.readFileSync(path.join(T, 'a.txt'), 'utf8'), 'v2\n');
    assert.ok(!fs.existsSync(path.join(T, 'old.sh')));
    assert.equal(git(T, ['diff', '--cached', '--name-only']), 'mine.txt', 'only the person\'s own staged file is staged');
    assert.deepEqual(git(T, ['diff', '--name-status']).split('\n').sort(), ['D\told.sh', 'M\ta.txt'], 'the update, unstaged');
  } finally { fs.rmSync(T, { recursive: true, force: true }); process.exitCode = 0; }
});

test('a leftover update branch holding a person\'s own commit is never deleted: said, with nothing staged', async () => {
  const { openUpdatePr } = await import('./update-commit.mjs');
  const T = tmp();
  try {
    git(T, ['init', '-q', '-b', 'main']);
    git(T, ['config', 'user.name', 'Alice Smith']); git(T, ['config', 'user.email', 'alice@work.com']); git(T, ['config', 'commit.gpgsign', 'false']);
    put(path.join(T, 'a.txt'), 'v1\n');
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: start']);
    git(T, ['switch', '-q', '-c', 'chore/yad-update-v4.7.0']);
    put(path.join(T, 'b.txt'), 'theirs\n');
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'feat: their work']);
    git(T, ['switch', '-q', 'main']);
    put(path.join(T, 'a.txt'), 'v2\n');
    const r = openUpdatePr({ root: T, paths: ['a.txt'], items: [] }, { productRoot: T, defaultBranch: 'main', platform: 'github', creator: () => ({ ok: true }), version: '4.7.0', checked: true });
    assert.deepEqual([r.reason, r.committed], ['leftover-branch', false]);
    assert.match(r.hint, /holds other commits/);
    assert.equal(git(T, ['log', '-1', '--format=%s', 'chore/yad-update-v4.7.0']), 'feat: their work', 'their branch is kept');
    assert.equal(git(T, ['diff', '--cached', '--name-only']), '');
    assert.equal(fs.readFileSync(path.join(T, 'a.txt'), 'utf8'), 'v2\n');
  } finally { fs.rmSync(T, { recursive: true, force: true }); process.exitCode = 0; }
});

test('a skill folder keeps the person\'s files; an older template\'s file where a folder now is, is replaced', async () => {
  const { moduleActions } = await import('./plan.mjs');
  const T = tmp();
  try {
    const a = moduleActions(T, ['.claude']).find((x) => x.item === 'yad-architecture');
    const dest = path.join(T, '.claude/skills/yad-architecture');
    put(path.join(dest, 'references'), 'an older template had a file here\n');
    put(path.join(dest, 'notes/mine.md'), 'mine\n');
    const kept = a.applyKeepingOwn();
    assert.deepEqual(kept, ['.claude/skills/yad-architecture/notes/mine.md']);
    assert.ok(fs.statSync(path.join(dest, 'references')).isDirectory(), 'the template\'s folder is in place');
    assert.equal(fs.readFileSync(path.join(dest, 'notes/mine.md'), 'utf8'), 'mine\n');
    assert.deepEqual(fs.readdirSync(path.join(T, '.claude/skills')), ['yad-architecture'], 'no side folder left');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// #562: when the MR does not open, the by-hand hint names the code repo's folder and the exact command to run
// THERE. Run from the Product folder, glab takes the Product as the source project and GitLab answers 422.
test('yad update --open-pr: a PR/MR that did not open hands over the command to run inside that repo (#562)', async () => {
  const { openUpdatePr } = await import('./update-commit.mjs');
  const P = tmp();
  const T = path.join(P, 'repos', 'api');
  const R = tmp();
  try {
    fs.mkdirSync(T, { recursive: true });
    git(R, ['init', '-q', '--bare', '-b', 'main']);
    git(T, ['init', '-q', '-b', 'main']);
    git(T, ['config', 'user.name', 'Alice Smith']);
    git(T, ['config', 'user.email', 'alice@work.com']);
    git(T, ['config', 'commit.gpgsign', 'false']); git(T, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0' });
    git(T, ['add', '.sdlc/cli-version.json']);
    git(T, ['commit', '-q', '-m', 'chore: start']);
    git(T, ['remote', 'add', 'origin', R]);
    git(T, ['push', '-q', '-u', 'origin', 'main']);
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.7.0' });
    const creator = () => ({ ok: false, reason: '422 Source project is not a fork of the target project' });
    const r = openUpdatePr({ root: T, paths: ['.sdlc/cli-version.json'], items: [] }, { productRoot: P, defaultBranch: 'main', platform: 'gitlab', creator, version: '4.7.0', checked: true });
    assert.deepEqual([r.pushed, r.opened, r.reason], [true, false, 'pr-not-opened']);
    assert.match(r.hint, /`cd repos\/api && glab mr create --title /);
    assert.match(r.hint, /from inside that repo's folder/);
  } finally { fs.rmSync(P, { recursive: true, force: true }); fs.rmSync(R, { recursive: true, force: true }); }
});

// #729: `--fill` fails on GitLab, and gives GitHub a description its pr-template check refuses. And a second
// update run never opens the PR/MR: the branch is there, so it reads as on review. The printed command is run
// here, with a stand-in for glab and gh that writes down what it was given.
test('yad update --open-pr: the command it hands over opens the PR/MR with a title and a description (#729)', { skip: process.platform === 'win32' }, async () => {
  const { openUpdatePr, updatePrBlocker, buildUpdateMessage } = await import('./update-commit.mjs');
  for (const platform of ['gitlab', 'github']) {
    const P = tmp();
    const T = path.join(P, "it's an api");
    const R = tmp();
    const bin = tmp();
    try {
      fs.mkdirSync(T, { recursive: true });
      git(R, ['init', '-q', '--bare', '-b', 'main']);
      git(T, ['init', '-q', '-b', 'main']);
      git(T, ['config', 'user.name', 'Alice Smith']);
      git(T, ['config', 'user.email', 'alice@work.com']);
      git(T, ['config', 'commit.gpgsign', 'false']); git(T, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
      put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0' });
      git(T, ['add', '.sdlc/cli-version.json']);
      git(T, ['commit', '-q', '-m', 'chore: start']);
      git(T, ['remote', 'add', 'origin', R]);
      git(T, ['push', '-q', '-u', 'origin', 'main']);
      put(path.join(T, '.sdlc/cli-version.json'), { version: '4.7.0' });
      const r = openUpdatePr({ root: T, paths: ['.sdlc/cli-version.json'], items: ['a', 'b'] }, { productRoot: P, defaultBranch: 'main', platform, creator: () => ({ ok: false, reason: '401 Unauthorized' }), version: '4.7.0', checked: true });
      assert.equal(r.reason, 'pr-not-opened');
      assert.doesNotMatch(r.hint, /--fill|run this again|\n/);
      assert.match(r.hint, /log in first/);
      assert.equal(updatePrBlocker(T, { defaultBranch: 'main', version: '4.7.0', productRoot: P, file: '.sdlc/cli-version.json' }).kind, 'open', 'a second run opens nothing');
      const command = r.hint.match(/`([^`]+)`/)[1];
      for (const cli of ['glab', 'gh']) fs.writeFileSync(path.join(bin, cli), `#!/bin/sh\n{ pwd; for a in "$@"; do printf '<%s>\\n' "$a"; done; } > "${bin}/said"\n`, { mode: 0o755 });
      execFileSync('sh', ['-c', command], { cwd: P, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
      const said = fs.readFileSync(path.join(bin, 'said'), 'utf8');
      assert.ok(said.split('\n')[0].endsWith("/it's an api"), said);
      assert.ok(said.includes(`<--title>\n<${buildUpdateMessage({ version: '4.7.0' })}>`), said);
      assert.match(said, /<--(description|body)>\n<## Summary\n\nyad update brought .*\n\n## Impact & Risk\n\nRisk level: low\n[^]*\n## Checklist\n\n- \[x\] /);
      assert.match(said, /<chore\/yad-update-v4\.7\.0>/);
      assert.doesNotMatch(said, /## Files|listed at the end/);
    } finally { for (const d of [P, R, bin]) fs.rmSync(d, { recursive: true, force: true }); }
  }
});

test('yad update --open-pr: the update on its own branch, pushed, a PR/MR opened, and the repo back on its default branch', async () => {
  const { openUpdatePr, updateBranchName, buildUpdatePrBody } = await import('./update-commit.mjs');
  const T = tmp();
  const R = tmp();
  try {
    git(R, ['init', '-q', '--bare', '-b', 'main']);
    git(T, ['init', '-q', '-b', 'main']);
    git(T, ['config', 'user.name', 'Alice Smith']);
    git(T, ['config', 'user.email', 'alice@work.com']);
    git(T, ['config', 'commit.gpgsign', 'false']); git(T, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0' });
    put(path.join(T, 'notes.txt'), 'mine\n');
    git(T, ['add', '.sdlc/cli-version.json']);
    git(T, ['commit', '-q', '-m', 'chore: start']);
    git(T, ['remote', 'add', 'origin', R]);
    git(T, ['push', '-q', '-u', 'origin', 'main']);
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.7.0' });
    const calls = [];
    const creator = (platform, opts) => { calls.push([platform, opts]); return { ok: true, url: 'https://github.com/acme/p/pull/9' }; };
    const r = openUpdatePr({ root: T, paths: ['.sdlc/cli-version.json'], items: ['product/.sdlc/cli-version.json'] }, { productRoot: T, defaultBranch: 'main', platform: 'github', creator, version: '4.7.0' });
    assert.equal(r.branch, updateBranchName('4.7.0'));
    assert.equal(r.branch, 'chore/yad-update-v4.7.0');
    assert.deepEqual([r.committed, r.pushed, r.pr, r.error], [true, true, 'https://github.com/acme/p/pull/9', false]);
    assert.equal(git(T, ['rev-parse', '--abbrev-ref', 'HEAD']), 'main', 'back on the default branch');
    assert.match(fs.readFileSync(path.join(T, '.sdlc/cli-version.json'), 'utf8'), /4\.0\.0/, 'the default branch has the update only once the PR/MR merges');
    assert.equal(fs.readFileSync(path.join(T, 'notes.txt'), 'utf8'), 'mine\n', 'unrelated work is left alone');
    assert.match(git(R, ['log', '-1', '--format=%s', 'chore/yad-update-v4.7.0']), /^chore\(yad-update\): sync SDLC install to yadflow v4\.7\.0$/);
    assert.equal(calls.length, 1);
    const [platform, opts] = calls[0];
    assert.equal(platform, 'github');
    assert.deepEqual([opts.base, opts.head], ['main', 'chore/yad-update-v4.7.0']);
    assert.equal(opts.body, buildUpdatePrBody({ version: '4.7.0', items: ['product/.sdlc/cli-version.json'] }));
    for (const h of ['## Summary', '## Impact & Risk', 'Risk level: low', '## Checklist']) assert.ok(opts.body.includes(h), h);
    assert.ok(opts.body.indexOf('## Files') > opts.body.indexOf('## Checklist'), 'the file list comes last');
    // Run again with the branch still here: skipped, never a second branch.
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.7.0' });
    const again = openUpdatePr({ root: T, paths: ['.sdlc/cli-version.json'], items: [] }, { productRoot: T, defaultBranch: 'main', platform: 'github', creator, version: '4.7.0' });
    assert.deepEqual([again.skipped, again.reason, again.error], [true, 'open', false]);
    assert.equal(calls.length, 1);
    const { updatePrBlocker } = await import('./update-commit.mjs');
    const msg = updatePrBlocker(T, { defaultBranch: 'main', version: '4.7.0' }).message;
    assert.doesNotMatch(msg, /delete (its|the) PR|merge or delete/, 'never advise deleting an open PR/MR');
    assert.match(msg, /closed without merging, delete the branch/, 'a closed one: only its branch');
    // On origin from another clone, not here: still on review.
    git(T, ['branch', '-q', '-D', 'chore/yad-update-v4.7.0']);
    assert.equal(updatePrBlocker(T, { defaultBranch: 'main', version: '4.7.0' }).kind, 'open');
    // Local commits not on origin would ride the PR/MR: refused.
    git(T, ['checkout', '-q', '--', '.sdlc/cli-version.json']);
    git(T, ['commit', '-q', '--allow-empty', '-m', 'chore: local only']);
    assert.equal(updatePrBlocker(T, { defaultBranch: 'main', version: '4.9.0' }).kind, 'ahead');
    // Not on the default branch: skipped.
    git(T, ['checkout', '-q', '-b', 'feat/x']);
    const off = openUpdatePr({ root: T, paths: ['.sdlc/cli-version.json'], items: [] }, { productRoot: T, defaultBranch: 'main', platform: 'github', creator, version: '4.8.0' });
    assert.equal(off.skipped, true);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(R, { recursive: true, force: true }); }
});

test('#509: yad update --open-pr with glab warning about two config files says the real reason the MR did not open', { skip: process.platform === 'win32' }, async () => {
  const { openUpdatePr } = await import('./update-commit.mjs');
  const { createPr } = await import('./platform.mjs');
  const T = tmp();
  const R = tmp();
  const bin = tmp();
  fs.writeFileSync(path.join(bin, 'glab'), [
    '#!/bin/sh',
    "echo 'Warning: Multiple config files found. Only the first one will be used.' >&2",
    "echo '  Using: /home/me/.config/glab-cli/config.yml' >&2",
    "echo '  Ignoring: /home/me/Library/Application Support/glab-cli/config.yml' >&2",
    "echo 'Consider consolidating to one location to avoid confusion.' >&2",
    "echo '401 Unauthorized' >&2",
    'exit 1',
  ].join('\n') + '\n', { mode: 0o755 });
  const before = process.env.PATH;
  try {
    git(R, ['init', '-q', '--bare', '-b', 'main']);
    git(T, ['init', '-q', '-b', 'main']);
    git(T, ['config', 'user.name', 'Alice Smith']);
    git(T, ['config', 'user.email', 'alice@work.com']);
    git(T, ['config', 'commit.gpgsign', 'false']); git(T, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0' });
    git(T, ['add', '.sdlc/cli-version.json']);
    git(T, ['commit', '-q', '-m', 'chore: start']);
    git(T, ['remote', 'add', 'origin', R]);
    git(T, ['push', '-q', '-u', 'origin', 'main']);
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.7.0' });
    process.env.PATH = `${bin}${path.delimiter}${before}`;
    const r = openUpdatePr({ root: T, paths: ['.sdlc/cli-version.json'], items: [] }, { productRoot: T, defaultBranch: 'main', platform: 'gitlab', creator: createPr, version: '4.7.0', checked: true });
    assert.deepEqual([r.pushed, r.opened, r.reason], [true, false, 'pr-not-opened']);
    assert.match(r.hint, /did not open \(glab reads only one of its two config files, so a login saved in the other is not used \(see `yad doctor`, glab-config\) — 401 Unauthorized\)/);
    assert.doesNotMatch(r.hint, /Multiple config files/);
  } finally {
    process.env.PATH = before;
    for (const d of [T, R, bin]) fs.rmSync(d, { recursive: true, force: true });
  }
});

// #526: glab as git's login helper prints its two-config-files warning on every git push, and git passes it
// through. A `pre-push` hook's stderr reaches yad the same way, so it stands in for the helper here.
// A push runs the helper more than once (`get`, then `store` or `erase`), and glab warns each time: two blocks.
const GLAB_BLOCK = [
  "echo 'Warning: Multiple config files found. Only the first one will be used.' >&2",
  "echo '  Using: /home/me/.config/glab-cli/config.yml' >&2",
  "echo '  Ignoring: /home/me/Library/Application Support/glab-cli/config.yml' >&2",
  "echo 'Consider consolidating to one location to avoid confusion.' >&2",
];
const GLAB_WARNING_HOOK = (exit) => [
  '#!/bin/sh',
  ...GLAB_BLOCK,
  ...GLAB_BLOCK,
  ...(exit ? ["echo 'remote: HTTP Basic: Access denied' >&2"] : []),
  `exit ${exit}`,
].join('\n') + '\n';
function repoWithPushHook(exit) {
  const T = tmp();
  const R = tmp();
  const hooks = tmp();
  git(R, ['init', '-q', '--bare', '-b', 'main']);
  git(T, ['init', '-q', '-b', 'main']);
  git(T, ['config', 'user.name', 'Alice Smith']);
  git(T, ['config', 'user.email', 'alice@work.com']);
  git(T, ['config', 'commit.gpgsign', 'false']); git(T, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
  put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0' });
  git(T, ['add', '.sdlc/cli-version.json']);
  git(T, ['commit', '-q', '-m', 'chore: start']);
  git(T, ['remote', 'add', 'origin', R]);
  git(T, ['push', '-q', '-u', 'origin', 'main']);
  fs.writeFileSync(path.join(hooks, 'pre-push'), GLAB_WARNING_HOOK(exit), { mode: 0o755 });
  git(T, ['config', 'core.hooksPath', hooks]);
  return { T, dirs: [T, R, hooks] };
}

test('#526: a git push that glab, as git\'s login helper, warns on reads the real error first, and a push that works drops the warning', { skip: process.platform === 'win32' }, async () => {
  const { run } = await import('./lib.mjs');
  for (const exit of [1, 0]) {
    const { T, dirs } = repoWithPushHook(exit);
    try {
      git(T, ['commit', '-q', '--allow-empty', '-m', 'chore: more']);
      const r = run('git', ['push', '-q', 'origin', 'main'], { cwd: T });
      assert.equal(r.ok, exit === 0);
      assert.doesNotMatch(r.stderr, /Multiple config files|Consider consolidating|Ignoring:/);
      if (exit) assert.equal(r.stderr.split('\n')[0], 'glab reads only one of its two config files, so a login saved in the other is not used (see `yad doctor`, glab-config) — remote: HTTP Basic: Access denied');
      else assert.equal(r.stderr, '');
    } finally { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); }
  }
});

test('#526: yad update --open-pr says the real reason a push failed, not glab\'s warning', { skip: process.platform === 'win32' }, async () => {
  const { openUpdatePr } = await import('./update-commit.mjs');
  const { T, dirs } = repoWithPushHook(1);
  const said = [];
  const { log: l, error: e } = console;
  const code = process.exitCode;
  try {
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.7.0' });
    console.log = (...a) => said.push(a.join(' '));
    console.error = (...a) => said.push(a.join(' '));
    const r = openUpdatePr({ root: T, paths: ['.sdlc/cli-version.json'], items: [] }, { productRoot: T, defaultBranch: 'main', platform: 'gitlab', creator: () => ({ ok: true }), version: '4.7.0', checked: true });
    console.log = l; console.error = e;
    assert.equal(r.reason, 'push-failed');
    const line = said.find((x) => /could not push/.test(x));
    assert.match(line, /could not push \S+ — glab reads only one of its two config files, .* — remote: HTTP Basic: Access denied/);
    assert.doesNotMatch(said.join('\n'), /Multiple config files/);
  } finally {
    console.log = l; console.error = e;
    process.exitCode = code;
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('yad update refuses --push and --open-pr together; --open-pr is the agent\'s without asking', async () => {
  assert.equal(classify(['update'], ['open-pr']), 'open-pr');
  assert.equal(askFor(classify(['update'], ['open-pr'])), 'never');
  assert.equal(classify(['check'], ['fix', 'open-pr']), 'open-pr');
  const T = await product();
  try {
    const r = spawnSync(process.execPath, [YAD, 'update', '--push', '--open-pr', '--json', '--dir', T], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(JSON.parse(r.stdout).error, /two different ways/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// ---- the command ----------------------------------------------------------------------------------------

test('yad guide --json: with no Product it says how to start one, and carries the rules; a bad id is refused', () => {
  const T = tmp();
  try {
    const r = spawnSync(process.execPath, [YAD, 'guide', '--json'], { cwd: T, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.command, 'guide');
    assert.equal(out.ok, true);
    assert.equal(out.situation.stage, 'no-product');
    assert.deepEqual(out.rules, RULES);
    assert.ok(out.person[0].commands.includes('npx -y yadflow@4 new <name> --json <flags>'), JSON.stringify(out.person[0].commands));
    assert.equal(out.agent[0].run, 'npx -y yadflow@4 new <name> --json');
    assert.equal(out.agent[0].class, 'on-request');
    assert.equal(out.stage, undefined, 'the stage is in situation only');
    const bad = spawnSync(process.execPath, [YAD, 'guide', 'not-an-epic', '--json'], { cwd: T, encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(JSON.parse(bad.stdout).error, /invalid epic id/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('yad guide prints the brief a person would read', async () => {
  const T = await product();
  try {
    moveTo(T, 'EP-pay', 'ui-design');
    const r = spawnSync(process.execPath, [YAD, 'guide', 'EP-pay', '--dir', T], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    assert.equal(r.status, 0, r.stderr);
    const said = `${r.stdout}${r.stderr}`;
    assert.ok(said.includes(stepFacts('ui-design').description), said);
    assert.match(said, /can be skipped — the person decides: yad skip EP-pay ui-design/);
    assert.match(said, /who: the agent drafts, the person decides/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('E158b case 9: a code repo\'s settings ride the update PR when the change is yad\'s alone; with the team\'s own edit, a row', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { VERSION } = await import('./manifest.mjs');
  const P = tmp();
  const T = path.join(P, 'product');
  const A = path.join(P, 'app');
  try {
    for (const d of [T, A]) {
      const r = path.join(P, `${path.basename(d)}.git`);
      git(P, ['init', '-q', '--bare', '-b', 'main', r]);
      fs.mkdirSync(d);
      git(d, ['init', '-q', '-b', 'main']);
      git(d, ['config', 'user.name', 'Alice Smith']); git(d, ['config', 'user.email', 'alice@work.com']); git(d, ['config', 'commit.gpgsign', 'false']); git(d, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
      git(d, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
      git(d, ['remote', 'add', 'origin', r]); git(d, ['push', '-q', '-u', 'origin', 'main']);
    }
    put(path.join(T, '.sdlc/product.json'), { platform: 'github', git_url: 'git@github.com:acme/product.git', default_branch: 'main' });
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0', ideTargets: ['.claude'] });
    put(path.join(T, '.sdlc/repos.json'), { repos: [{ name: 'app', path: '../app', platform: 'github', default_branch: 'main' }] });
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: settings']); git(T, ['push', '-q']);
    // The app is wired (a gate script is there) and has its own committed settings.
    put(path.join(A, 'checks/spec-link.sh'), '#!/usr/bin/env bash\n');
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(npm test)'] } });
    git(A, ['add', '-A']); git(A, ['commit', '-q', '-m', 'chore: wired']); git(A, ['push', '-q']);
    const branch = `chore/yad-update-v${VERSION}`;
    const creator = () => ({ ok: true, url: 'https://github.com/acme/app/pull/7' });
    // The team's own uncommitted edit: the file stays out of the PR, and a row says so.
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(npm test)', 'Bash(npm run lint)'] } });
    const mixed = await reconcile(T, { fix: true, scope: 'changed', openPr: true, creator });
    const row = mixed.commits.find((c) => c.label === 'app' && c.reason === 'settings-uncommitted');
    assert.ok(row, JSON.stringify(mixed.commits));
    const files = git(A, ['diff', '--name-only', 'main', branch]).split('\n');
    assert.ok(files.includes('checks/agent-guard.mjs'), files.join(', '));
    assert.ok(!files.includes('.claude/settings.json'), files.join(', '));
    assert.match(fs.readFileSync(path.join(A, '.claude/settings.json'), 'utf8'), /npm run lint/, 'their edit is still there');
    process.exitCode = 0;
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('E158b case 9: with nothing of the team\'s pending, the code repo\'s settings ride the update PR', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { VERSION } = await import('./manifest.mjs');
  const P = tmp();
  const T = path.join(P, 'product');
  const A = path.join(P, 'app');
  try {
    for (const d of [T, A]) {
      const r = path.join(P, `${path.basename(d)}.git`);
      git(P, ['init', '-q', '--bare', '-b', 'main', r]);
      fs.mkdirSync(d);
      git(d, ['init', '-q', '-b', 'main']);
      git(d, ['config', 'user.name', 'Alice Smith']); git(d, ['config', 'user.email', 'alice@work.com']); git(d, ['config', 'commit.gpgsign', 'false']); git(d, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
      git(d, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
      git(d, ['remote', 'add', 'origin', r]); git(d, ['push', '-q', '-u', 'origin', 'main']);
    }
    put(path.join(T, '.sdlc/product.json'), { platform: 'github', git_url: 'git@github.com:acme/product.git', default_branch: 'main' });
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0', ideTargets: ['.claude'] });
    put(path.join(T, '.sdlc/repos.json'), { repos: [{ name: 'app', path: '../app', platform: 'github', default_branch: 'main' }] });
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: settings']); git(T, ['push', '-q']);
    put(path.join(A, 'checks/spec-link.sh'), '#!/usr/bin/env bash\n');
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(npm test)'] } });
    git(A, ['add', '-A']); git(A, ['commit', '-q', '-m', 'chore: wired']); git(A, ['push', '-q']);
    const r = await reconcile(T, { fix: true, scope: 'changed', openPr: true, creator: () => ({ ok: true, url: 'https://github.com/acme/app/pull/8' }) });
    assert.ok(!r.commits.some((c) => c.reason === 'settings-uncommitted'), JSON.stringify(r.commits));
    const files = git(A, ['diff', '--name-only', 'main', `chore/yad-update-v${VERSION}`]).split('\n');
    assert.ok(files.includes('checks/agent-guard.mjs') && files.includes('.claude/settings.json'), `the script and the entry that runs it land together: ${files.join(', ')}`);
    assert.equal(git(A, ['status', '--porcelain', '--', '.claude', 'checks/agent-guard.mjs']), '', 'nothing of the guard left behind');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('E158b cases 8 and 10 through yad itself: --push stages the script, never the repo\'s settings; a target that leaves takes yad\'s entries out', async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const P = tmp();
  const T = path.join(P, 'product');
  const A = path.join(P, 'app');
  try {
    for (const d of [T, A]) {
      const r = path.join(P, `${path.basename(d)}.git`);
      git(P, ['init', '-q', '--bare', '-b', 'main', r]);
      fs.mkdirSync(d);
      git(d, ['init', '-q', '-b', 'main']);
      git(d, ['config', 'user.name', 'Alice Smith']); git(d, ['config', 'user.email', 'alice@work.com']); git(d, ['config', 'commit.gpgsign', 'false']); git(d, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
      git(d, ['commit', '-q', '--allow-empty', '-m', 'chore: start']);
      git(d, ['remote', 'add', 'origin', r]); git(d, ['push', '-q', '-u', 'origin', 'main']);
    }
    put(path.join(T, '.sdlc/product.json'), { platform: 'github', git_url: 'git@github.com:acme/product.git', default_branch: 'main' });
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0', ideTargets: ['.claude'] });
    put(path.join(T, '.sdlc/repos.json'), { repos: [{ name: 'app', path: '../app', platform: 'github', default_branch: 'main' }] });
    git(T, ['add', '-A']); git(T, ['commit', '-q', '-m', 'chore: settings']); git(T, ['push', '-q']);
    put(path.join(A, 'checks/spec-link.sh'), '#!/usr/bin/env bash\n');
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(npm test)'] } });
    git(A, ['add', '-A']); git(A, ['commit', '-q', '-m', 'chore: wired']); git(A, ['push', '-q']);
    // Case 8: the push commits the script, and leaves the repo's own settings file for its people.
    await reconcile(T, { fix: true, scope: 'changed', push: true });
    const pushed = git(A, ['show', '--name-only', '--format=', 'origin/main']).split('\n');
    assert.ok(pushed.includes('checks/agent-guard.mjs'), pushed.join(', '));
    assert.ok(!pushed.includes('.claude/settings.json'), pushed.join(', '));
    const settings = path.join(A, '.claude/settings.json');
    assert.ok(JSON.parse(fs.readFileSync(settings, 'utf8')).permissions.allow.includes('Bash(yad guide:*)'), 'written, not committed');
    process.exitCode = 0;
    // Case 10: Claude Code leaves the targets; check --fix takes yad's entries out of the repo's file.
    put(path.join(T, '.sdlc/cli-version.json'), { version: '4.0.0', ideTargets: ['.agents'] });
    await reconcile(T, { fix: true, scope: 'all' });
    const after = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert.deepEqual(after.permissions.allow, ['Bash(npm test)']);
    assert.equal(after.hooks?.PreToolUse, undefined);
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

test('E167 (#353): yad guide --json hands agents what the agent guard pre-approves', async () => {
  const { PREAPPROVED } = await import('./agent-guard.mjs');
  const g = buildGuide(null, { cwd: os.tmpdir() });
  assert.deepEqual(g.preapproved, PREAPPROVED);
  assert.match(g.preapproved.never, /secrets, tokens/);
});

// #508 review 1: git refuses a tracked file only over an ignored FOLDER above it — so only folders are named.
// A rule on the file itself, a negation, and a repo rule are told apart; `.git/info/exclude` is this clone's.
test('#508: hiddenFolders names the ignored folder above a kept path, never a file rule or a negation', async () => {
  const { hiddenFolders, hiddenFolderText } = await import('./update-commit.mjs');
  const P = tmp();
  try {
    const A = path.join(P, 'a');
    fs.mkdirSync(A);
    git(A, ['init', '-q', '-b', 'main']);
    const excludes = path.join(P, 'mine');
    fs.writeFileSync(excludes, 'CLAUDE.md\n.claude/skills/\n');
    git(A, ['config', 'core.excludesFile', excludes]);
    put(path.join(A, '.gitignore'), '!.claude/settings.json\n');
    for (const f of ['CLAUDE.md', '.claude/settings.json', '.claude/skills/x/SKILL.md', 'keep.md']) put(path.join(A, f), 'x\n');
    const got = hiddenFolders(A, ['CLAUDE.md', '.claude/settings.json', '.claude/skills/x/SKILL.md', 'keep.md']);
    assert.deepEqual(got.map((x) => [x.folder, x.paths, x.pattern, x.line, x.outside]), [['.claude/skills', ['.claude/skills/x/SKILL.md'], '.claude/skills/', 2, true]],
      'no CLAUDE.md (a file rule never stops git add), no settings.json (a negation re-includes it)');
    // A rule in .git/info/exclude is this clone's alone: outside, like a global one.
    fs.writeFileSync(excludes, '');
    fs.appendFileSync(path.join(A, '.git/info/exclude'), 'vendor/\n');
    put(path.join(A, 'vendor/lib/a.js'), 'x\n');
    const local = hiddenFolders(A, ['vendor/lib/a.js']);
    assert.deepEqual(local.map((x) => [x.folder, x.source, x.outside]), [['vendor', '.git/info/exclude', true]]);
    // The repo's own rule is not "outside", and no `!` way out is offered for it.
    put(path.join(A, '.gitignore'), 'build/\n');
    put(path.join(A, 'build/out.txt'), 'x\n');
    const own = hiddenFolders(A, ['build/out.txt']);
    assert.deepEqual(own.map((x) => [x.folder, x.source, x.outside]), [['build', '.gitignore', false]]);
    assert.doesNotMatch(hiddenFolderText(own, '.', { staged: false }), /outside this repo|add `!/);
    // The plain push path: git staged the tracked files; only a new file there is left out.
    const pushed = hiddenFolderText(local, 'api', { staged: true });
    assert.match(pushed, /^an ignore rule hides vendor in api — \.git\/info\/exclude:\d+ \(`vendor\/`\), a rule outside this repo, which CI and the rest of the team do not have\. Its tracked files were staged, but a new file there is left out of the update: remove or narrow that rule, or add `!\/vendor\/` to this repo's \.gitignore$/);
    assert.doesNotMatch(pushed, /would not stage|next run/);
    // Review 2: a folder on disk is asked by its name — a repo `.claude/*` hides the files in `.claude`, not the
    // folder, so a kept `.claude/settings.json` names nothing; and a deletion names nothing either.
    put(path.join(A, '.gitignore'), '.claude/*\n!.claude/settings.json\n');
    assert.deepEqual(hiddenFolders(A, ['.claude/settings.json']), []);
    // A deletion in an ignored folder still on disk: git stages it but still exits 1, so the folder is named
    // (review 3). A folder that is gone is never refused, so it is never named — not `.claude` read as matching
    // `.claude/*`, not `old` beside a real refusal (review 4).
    assert.deepEqual(hiddenFolders(A, ['vendor/gone.js']).map((x) => x.folder), ['vendor']);
    put(path.join(A, '.gitignore'), '.claude/*\nold/\n');
    fs.rmSync(path.join(A, '.claude'), { recursive: true, force: true });
    assert.deepEqual(hiddenFolders(A, ['.claude/settings.json', 'old/a.md', 'vendor/lib/a.js']).map((x) => x.folder), ['vendor']);
    // A folder named with glob characters is suggested escaped, so the pattern matches it alone.
    assert.match(hiddenFolderText([{ folder: 'we ird[1]*', paths: ['we ird[1]*/a'], source: '~/mine', line: 1, pattern: 'x', outside: true }], '.', { staged: false }), /add `!\/we ird\\\[1\\\]\\\*\/` to this repo/);
  } finally { fs.rmSync(P, { recursive: true, force: true }); }
});

// #508 review 2: a fatal `git add` (exit 128 — a file git cannot read) is said in git's words, even beside an
// ignored folder: then nothing was staged, and the rule is not why. Root reads any file, so it is skipped there.
test('#508: a git add that fails fatally beside an ignored folder names no ignore rule', { skip: (process.platform === 'win32' || process.getuid?.() === 0) && 'needs a file the user cannot read' }, async () => {
  const { stageAllowlist } = await import('./update-commit.mjs');
  const P = tmp();
  const A = path.join(P, 'a');
  try {
    fs.mkdirSync(A);
    git(A, ['init', '-q', '-b', 'main']);
    git(A, ['config', 'user.name', 'Alice Smith']); git(A, ['config', 'user.email', 'alice@work.com']); git(A, ['config', 'commit.gpgsign', 'false']);
    git(A, ['config', 'core.excludesFile', NO_GLOBAL_IGNORE]);
    put(path.join(A, '.claude/skills/x/SKILL.md'), 'x\n');
    put(path.join(A, 'keep.md'), 'k\n');
    git(A, ['add', '-A']); git(A, ['commit', '-q', '-m', 'start']);
    const excludes = path.join(P, 'mine');
    fs.writeFileSync(excludes, '.claude/skills/\n');
    git(A, ['config', 'core.excludesFile', excludes]);
    fs.appendFileSync(path.join(A, '.claude/skills/x/SKILL.md'), 'y\n');
    fs.appendFileSync(path.join(A, 'keep.md'), 'y\n');
    // An ignored folder alone: exit 1, the folder is named.
    const refused = stageAllowlist(null, A, ['.claude/skills/x/SKILL.md']);
    assert.deepEqual(refused.ignoredBy.map((x) => x.folder), ['.claude/skills']);
    git(A, ['reset', '-q']);
    // Beside a file git cannot read: exit 128, no rule named, git's words kept.
    fs.chmodSync(path.join(A, 'keep.md'), 0o000);
    const fatal = stageAllowlist(null, A, ['.claude/skills/x/SKILL.md', 'keep.md']);
    assert.match(fatal.addError, /Permission denied|keep\.md/);
    assert.deepEqual(fatal.ignoredBy, []);
  } finally {
    try { fs.chmodSync(path.join(A, 'keep.md'), 0o644); } catch { /* gone */ }
    fs.rmSync(P, { recursive: true, force: true });
  }
});


test('E125 b: hook settings that are a link never ride the update, and are never written through', { skip: process.platform === 'win32' && 'making a link needs admin rights on Windows' }, async () => {
  const { reconcile } = await import('./reconcile.mjs');
  const { P, R, A } = await twoClones();
  const outside = path.join(P, 'outside-settings.json');
  try {
    const creator = () => ({ ok: true, url: 'https://github.com/acme/product/pull/7' });
    put(path.join(A, '.claude/settings.json'), { permissions: { allow: ['Bash(ls)'] } });
    git(A, ['add', '.claude/settings.json']); git(A, ['commit', '-q', '-m', 'chore: settings']); git(A, ['push', '-q']);
    fs.writeFileSync(outside, '{"permissions":{"allow":["Bash(ls)"]}}\n');
    fs.rmSync(path.join(A, '.claude/settings.json'));
    fs.symlinkSync(outside, path.join(A, '.claude/settings.json'));
    const said = [];
    const orig = console.log;
    console.log = (...a) => { said.push(a.join(' ')); };
    let r;
    try { r = await reconcile(A, { fix: true, scope: 'changed', openPr: true, creator }); } finally { console.log = orig; }
    assert.match(said.join('\n'), /\.claude\/settings\.json is a link or not a plain file, so it was not read/);
    assert.ok(!r.commits.some((c) => c.reason === 'settings-uncommitted'), JSON.stringify(r.commits));
    const files = git(R, ['diff', '--name-only', 'main', `chore/yad-update-v${(await import('./manifest.mjs')).VERSION}`]).split('\n');
    assert.ok(!files.includes('.claude/settings.json'), files.join(', '));
    assert.ok(fs.lstatSync(path.join(A, '.claude/settings.json')).isSymbolicLink(), 'the link is left as it is');
    assert.equal(fs.readFileSync(outside, 'utf8'), '{"permissions":{"allow":["Bash(ls)"]}}\n', 'the file it points at is untouched');
  } finally { fs.rmSync(P, { recursive: true, force: true }); process.exitCode = 0; }
});

// ---- EP-plannotator-review-S02: the guide's hand-offs, as Inbox messages (TC-05, TC-08) ---------------------------
const { runGuide, withInbox } = await import('./guide.mjs');

test('S02 withInbox: one hand-off per person[] entry, in order, only when the Inbox is ready', async () => {
  const T = await product();
  try {
    moveTo(T, 'EP-pay', 'epic-review', 'todo');
    const g = buildGuide(T, { epic: 'EP-pay' });
    assert.ok(g.person.length >= 1);
    // Not ready: the very same answer, byte for byte, and no `inbox` key at all.
    const off = await runGuide(T, { epic: 'EP-pay', json: true, ready: () => false });
    assert.equal(JSON.stringify(off), JSON.stringify(g));
    assert.ok(!('inbox' in off));
    // Ready: the guide plus `inbox`, and nothing else changed.
    const on = await runGuide(T, { epic: 'EP-pay', json: true, ready: () => true });
    const { inbox, ...rest } = on;
    assert.equal(JSON.stringify(rest), JSON.stringify(g));
    assert.equal(inbox.tool, 'plannotator');
    assert.equal(inbox.messages.length, g.person.length);
    assert.deepEqual(inbox.messages.map((m) => m.key), g.person.map((p) => `hand-off:EP-pay:${g.step.id}:${p.act}`));
    const m = inbox.messages[0];
    assert.deepEqual([m.kind, m.thread], ['hand-off', 'yad EP-pay']);
    assert.match(m.body, /I will confirm with `yad gate sync EP-pay epic\.md`\./);
    assert.ok(m.body.endsWith('*Replying here does not approve or record anything in yadflow. Type the command.*'));
    // No hand-off: no block, even when ready. No Product: nothing to read.
    assert.equal(withInbox({ person: [] }, T, { ready: () => true }).inbox, undefined);
    assert.equal(withInbox({ person: [{ act: 'choose' }] }, null, { ready: () => true }).inbox, undefined);
    // The readiness check is asked from where yad runs, with the Product's choice.
    const asked = [];
    withInbox(g, T, { cwd: '/some/repo', ready: (root, o) => { asked.push([root, o.detectRoot]); return false; } });
    assert.deepEqual(asked, [[T, '/some/repo']]);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('S02 yad guide --json: no inbox unless the Product chose Plannotator and it is here; the ledger is untouched (TC-05, TC-08)', { skip: process.platform === 'win32' && 'a fake program on PATH is a shell script' }, async () => {
  const T = await product();
  const bin = tmp();
  try {
    moveTo(T, 'EP-pay', 'epic-review', 'todo');
    fs.writeFileSync(path.join(bin, 'plannotator'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    // An empty home: this machine's own plugins and servers never count.
    const home = path.join(bin, 'home');
    fs.mkdirSync(home);
    const env = { ...process.env, NO_COLOR: '1', HOME: home, USERPROFILE: home, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
    const guide = (args) => spawnSync(process.execPath, [YAD, 'guide', 'EP-pay', ...args, '--dir', T], { encoding: 'utf8', env });
    // Found here, but not chosen: no inbox.
    let r = guide(['--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!('inbox' in JSON.parse(r.stdout)));
    const printedBefore = guide([]).stdout;
    // Chosen and found: the block, one message per hand-off.
    put(path.join(T, '.sdlc/toolbox.json'), { schemaVersion: 10, shipped: { plannotator: 'use' } });
    git(T, ['add', '-A']);
    git(T, ['commit', '-q', '-m', 'chore: use plannotator']);
    const before = git(T, ['status', '--porcelain']);
    r = guide(['--json']);
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.inbox.tool, 'plannotator');
    assert.equal(j.inbox.messages.length, j.person.length);
    assert.equal(git(T, ['status', '--porcelain']), before, 'nothing under .sdlc/ (or anywhere) is written');
    // The printed guide never changes.
    assert.equal(guide([]).stdout, printedBefore);
    // Chosen, but not found here: no inbox.
    // A PATH holding only node (linked into an empty folder): a plannotator installed beside node elsewhere
    // (Homebrew, ~/.local/bin) can never be found by this case.
    const only = path.join(bin, 'only-node');
    fs.mkdirSync(only);
    fs.symlinkSync(process.execPath, path.join(only, 'node'));
    r = spawnSync(process.execPath, [YAD, 'guide', 'EP-pay', '--json', '--dir', T], { encoding: 'utf8', env: { ...env, PATH: only } });
    assert.ok(!('inbox' in JSON.parse(r.stdout)), r.stderr);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(bin, { recursive: true, force: true }); }
});

// ---- the first setup epic the guide proposes (EP-foundation-first-epic-S02) --------------------------------
// A Product whose Foundation is at `status` (done = the review passed), with no platform so nothing reads origin.
async function foundationProduct({ passed = true, codebase = null, epics = [] } = {}) {
  const T = await product({ platform: null, epics });
  const cfgPath = path.join(T, '.sdlc/product.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  if (codebase) cfg.profile = { codebase };
  put(cfgPath, cfg);
  put(path.join(T, 'foundation/.sdlc/state.json'), {
    epicId: 'EP-foundation', kind: 'foundation', profile: 'foundation', currentStep: passed ? 'foundation-done' : 'foundation-review',
    steps: [
      { id: 'foundation', type: 'author', artifact: 'foundation/', status: 'done', risk_tags: [] },
      { id: 'foundation-review', type: 'review+approve', artifact: 'foundation/', status: passed ? 'done' : 'in_review', risk_tags: [] },
    ],
  });
  return T;
}
const yadJSON = (T, ...args) => {
  const r = spawnSync('node', [YAD, ...args, '--json'], { cwd: T, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return JSON.parse(r.stdout);
};
const yadText = (T, ...args) => spawnSync('node', [YAD, ...args], { cwd: T, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;

test('firstEpic: the Foundation passed and nothing is open, so the guide proposes bootstrap then pack, as optional agent steps', async () => {
  const T = await foundationProduct();
  try {
    const g = buildGuide(T);
    assert.deepEqual(g.firstEpic.proposals.map((p) => [p.seed, p.proposedEpic, p.matches]), [['bootstrap', 'EP-bootstrap', true], ['pack', 'EP-pack', false]]);
    assert.equal(g.firstEpic.optional, true);
    for (const p of g.firstEpic.proposals) {
      assert.equal(p.command, `yad epic new ${p.seed} --seed ${p.seed} --profile classic`);
      assert.ok(typeof p.why === 'string' && p.why.length > 0 && p.why.length <= 200, p.why);
    }
    // The agent runs a command only on the person's yes: each is optional, and the roadmap path stays.
    const runs = g.agent.filter((a) => a.run);
    assert.deepEqual(runs.map((a) => a.run), g.firstEpic.proposals.map((p) => p.command));
    assert.ok(runs.every((a) => a.optional === true && /only once the person says yes/.test(a.why)));
    assert.equal(g.agent.at(-1).skill, 'yad-epic');
    assert.deepEqual(g.person.map((p) => p.act), ['choose']);
    assert.match(g.person[0].steps[0], /start the bootstrap or the pack epic, or a roadmap item/);
    // The Foundation's own view says the same.
    assert.deepEqual(buildGuide(T, { epic: 'EP-foundation' }).firstEpic, g.firstEpic);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('firstEpic: a brownfield Product gets pack first; a Product with no codebase answer reads as greenfield', async () => {
  const B = await foundationProduct({ codebase: 'brownfield' });
  const G = await foundationProduct({ codebase: 'greenfield' });
  try {
    assert.deepEqual(buildGuide(B).firstEpic.proposals.map((p) => [p.seed, p.matches]), [['pack', true], ['bootstrap', false]]);
    assert.deepEqual(buildGuide(G).firstEpic.proposals.map((p) => p.seed), ['bootstrap', 'pack']);
    // The brownfield backfill hint still leads the agent list.
    assert.equal(buildGuide(B).agent[0].skill, 'yad-backfill');
  } finally { fs.rmSync(B, { recursive: true, force: true }); fs.rmSync(G, { recursive: true, force: true }); }
});

test('firstEpic: a kind with an epic is not proposed again; with both, the key is absent and today\'s step is back', async () => {
  const T = await foundationProduct();
  try {
    await runEpicNew(T, { slug: 'bootstrap', seed: 'bootstrap', today: '2026-11-26' });
    const one = buildGuide(T, { epic: 'EP-foundation' });
    assert.deepEqual(one.firstEpic.proposals.map((p) => [p.seed, p.matches]), [['pack', false]]);
    // An open feature epic is where the general view goes, as before: no proposal there.
    assert.equal('firstEpic' in buildGuide(T), false);
    await runEpicNew(T, { slug: 'pack', seed: 'pack', today: '2026-11-26' });
    const none = buildGuide(T, { epic: 'EP-foundation' });
    assert.equal('firstEpic' in none, false, 'absent, never null');
    assert.deepEqual(none.agent.map((a) => a.skill ?? a.run), ['yad-epic']);
    assert.deepEqual(none.person[0].steps, ['Pick the roadmap item to start.']);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('firstEpic: a taken id gets -2; a Foundation not yet passed proposes nothing', async () => {
  const T = await foundationProduct({ epics: ['bootstrap'] });
  const N = await foundationProduct({ passed: false });
  try {
    const p = buildGuide(T, { epic: 'EP-foundation' }).firstEpic.proposals[0];
    assert.equal(p.proposedEpic, 'EP-bootstrap-2');
    assert.equal(p.command, 'yad epic new bootstrap-2 --seed bootstrap --profile classic');
    assert.equal('firstEpic' in buildGuide(N), false);
    assert.equal('firstEpic' in yadJSON(N, 'next'), false);
  } finally { fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(N, { recursive: true, force: true }); }
});

test('firstEpic: yad next --json carries the same object, and yad next prints the proposal lines', async () => {
  const T = await foundationProduct();
  try {
    const g = buildGuide(T);
    assert.deepEqual(yadJSON(T, 'next').firstEpic, g.firstEpic);
    assert.deepEqual(yadJSON(T, 'next', 'EP-foundation').firstEpic, g.firstEpic);
    assert.deepEqual(yadJSON(T, 'guide').firstEpic, g.firstEpic);
    for (const out of [yadText(T, 'next'), yadText(T, 'next', 'EP-foundation')]) {
      assert.match(out, /→ propose the bootstrap epic: yad epic new bootstrap --seed bootstrap --profile classic/);
      assert.match(out, /→ or the pack epic: yad epic new pack --seed pack --profile classic/);
      assert.match(out, /optional — or pick a roadmap item and invoke the yad-epic skill/);
    }
    // An open feature epic: the general view goes to it, with no proposal.
    await runEpicNew(T, { slug: 'pay', today: '2026-11-26' });
    assert.equal('firstEpic' in yadJSON(T, 'next'), false);
    assert.doesNotMatch(yadText(T, 'next'), /propose the bootstrap epic/);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('firstEpic: the old `discovery` spelling of the Product level proposes too', async () => {
  const T = await product({ platform: null, epics: [] });
  try {
    put(path.join(T, 'epics/EP-discovery/.sdlc/state.json'), {
      epicId: 'EP-discovery', kind: 'discovery', profile: 'discovery', currentStep: 'discovery-done',
      steps: [
        { id: 'discovery', type: 'author', artifact: 'discovery.md', status: 'done', risk_tags: [] },
        { id: 'discovery-review', type: 'review+approve', artifact: 'discovery.md', status: 'done', risk_tags: [] },
      ],
    });
    assert.deepEqual(buildGuide(T).firstEpic?.proposals.map((p) => p.seed), ['bootstrap', 'pack']);
    assert.deepEqual(yadJSON(T, 'next', 'EP-discovery').firstEpic?.proposals.map((p) => p.seed), ['bootstrap', 'pack']);
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('firstEpic: a ledger that does not load stops the proposal — it may be the setup epic itself', async () => {
  const T = await foundationProduct();
  try {
    put(path.join(T, 'epics/EP-bootstrap/.sdlc/state.json'), '{ not json');
    assert.equal('firstEpic' in buildGuide(T, { epic: 'EP-foundation' }), false, 'no EP-bootstrap-2 beside a broken EP-bootstrap');
    assert.equal(buildGuide(T).situation.stage, 'broken', 'the general view names the broken ledger first, as before');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('firstEpic: `yad next --json` keeps its actions exactly as they were, with the proposal beside them', async () => {
  const T = await foundationProduct();
  try {
    const { firstEpic, ...rest } = yadJSON(T, 'next');
    assert.ok(firstEpic);
    const { epicAction } = await import('./next.mjs');
    assert.deepEqual(rest.actions.map((a) => a.epicId), ['EP-foundation']);
    const action = { ...epicAction(T, 'EP-foundation').action };
    delete action.route;   // a rendering input `yad next --json` strips
    assert.deepEqual(rest.actions[0], JSON.parse(JSON.stringify(action)));
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});
