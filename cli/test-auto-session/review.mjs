// EP-autopilot-run-S07 T08: the reviewer's command line (TC-45 unit level; R12–R15; Owner decisions 11, 12, 26).
// No real Codex runs: `codexVersionOk` gets a fake runner, and TC-45 starts a fake `codex` (a Node script) by
// its absolute path with its own env and working folder. Nothing here changes process.env, PATH or the working
// folder. Files are written and removed with the safe helpers of cli/lib.mjs, each in its own temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const { readPlainFile, rmTree, writeFileAtomic } = await import('../lib.mjs');
const review = await import('../auto/session-review.mjs');
const { VERDICT_SCHEMA, REVIEW_CATEGORIES, reviewerArgs, reviewScratch, scratchOk, parseCodexStream, codexStreamParser, parseCodexVersion, codexVersionOk } = review;

const TMP = fs.realpathSync(os.tmpdir());
const tempDir = (tag) => fs.realpathSync(fs.mkdtempSync(path.join(TMP, `yad-t08-${tag}-`)));
const drop = (d) => rmTree(d, { within: TMP });
const write = (p, s, opts) => writeFileAtomic(p, typeof s === 'string' ? s : JSON.stringify(s), opts);
const lines = (...events) => `${events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join('\n')}\n`;

// ---- R13: the arguments -----------------------------------------------------------------------------------

test('T08 reviewerArgs is exactly R13\'s array, with no prompt word', () => {
  assert.deepEqual(reviewerArgs({ schemaPath: '/tmp/x/schema.json' }), [
    'exec', '--sandbox', 'read-only', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check',
    '--json', '--output-schema', '/tmp/x/schema.json',
  ]);
  for (const bad of [undefined, '', 'schema.json', './schema.json', 7]) {
    assert.throws(() => reviewerArgs({ schemaPath: bad }), /absolute path/, String(bad));
  }
});

// ---- R12: the verdict schema --------------------------------------------------------------------------------

// Every object schema allows no other property and names every property as required. Answers the faults found.
function strictFaults(node, at = '$') {
  const out = [];
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'object') {
    if (node.additionalProperties !== false) out.push(`${at}: additionalProperties is not false`);
    const keys = Object.keys(node.properties ?? {}).sort();
    if (!keys.length) out.push(`${at}: no properties`);
    if (JSON.stringify([...(node.required ?? [])].sort()) !== JSON.stringify(keys)) out.push(`${at}: required is not every property`);
  }
  for (const [k, v] of Object.entries(node)) if (v && typeof v === 'object') out.push(...strictFaults(v, `${at}.${k}`));
  return out;
}

test('T08 VERDICT_SCHEMA: every object is closed and lists all its properties as required, with the contract\'s words', () => {
  assert.deepEqual(strictFaults(VERDICT_SCHEMA), []);
  // The walker does see a fault: a copy with one required name gone, and one open to more properties.
  const copy = () => JSON.parse(JSON.stringify(VERDICT_SCHEMA));
  const a = copy(); a.properties.findings.items.required = ['file', 'line', 'category'];
  assert.deepEqual(strictFaults(a), ['$.properties.findings.items: required is not every property']);
  const b = copy(); delete b.additionalProperties;
  assert.deepEqual(strictFaults(b), ['$: additionalProperties is not false']);

  assert.deepEqual(Object.keys(VERDICT_SCHEMA.properties), ['verdict', 'sha', 'findings']);
  assert.deepEqual(VERDICT_SCHEMA.properties.verdict, { type: 'string', enum: ['pass', 'changes', 'block'] });
  assert.deepEqual(VERDICT_SCHEMA.properties.sha, { type: 'string' });
  assert.equal(VERDICT_SCHEMA.properties.findings.type, 'array');
  const item = VERDICT_SCHEMA.properties.findings.items;
  assert.deepEqual(Object.keys(item.properties), ['file', 'line', 'category', 'note']);
  assert.deepEqual(item.properties.line, { type: 'integer' });
  const seven = ['acceptance-unmet', 'test-missing', 'test-weakened', 'scope-overrun', 'contract-touch', 'security', 'other'];
  assert.deepEqual(item.properties.category, { type: 'string', enum: seven });
  assert.deepEqual([...REVIEW_CATEGORIES], seven);
  // Frozen all the way down: no caller can change the schema the file is written from.
  assert.throws(() => { VERDICT_SCHEMA.properties.verdict.enum.push('maybe'); }, TypeError);
  assert.throws(() => { item.additionalProperties = true; }, TypeError);
});

// ---- R13: the scratch folder --------------------------------------------------------------------------------

test('T08 reviewScratch makes a 0700 folder under the temp folder whose schema.json parses to VERDICT_SCHEMA', () => {
  const { dir, schemaPath } = reviewScratch();
  try {
    assert.equal(path.dirname(dir), TMP, 'directly under the real temp folder');
    assert.equal(dir, fs.realpathSync(dir), 'answered by its real path');
    assert.ok(fs.lstatSync(dir).isDirectory());
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.equal(schemaPath, path.join(dir, 'schema.json'));
    assert.deepEqual(fs.readdirSync(dir), ['schema.json'], 'nothing else, no temp file left');
    assert.deepEqual(JSON.parse(readPlainFile(schemaPath)), VERDICT_SCHEMA);
    assert.ok(scratchOk(dir, [path.join(TMP, 'yad-t08-no-such-repo')]), 'the scratch folder is outside every repo');
  } finally { drop(dir); }
  // Two calls give two folders.
  const a = reviewScratch();
  const b = reviewScratch();
  try { assert.notEqual(a.dir, b.dir); } finally { drop(a.dir); drop(b.dir); }
});

test('T08 scratchOk: false inside a repo given or under a folder holding .git; true for the scratch folder', () => {
  const T = tempDir('scratch');
  const { dir } = reviewScratch();
  try {
    const repo = path.join(T, 'repo');
    const product = path.join(T, 'product');
    for (const d of [path.join(repo, 'sub', 'deep'), product, path.join(T, 'repo2'), path.join(T, 'plain', 'a')]) fs.mkdirSync(d, { recursive: true });
    // The scratch folder against real repos: true.
    assert.equal(scratchOk(dir, [repo, product]), true);
    // Inside a repo path given (a folder of it, or the repo itself): false.
    assert.equal(scratchOk(path.join(repo, 'sub', 'deep'), [product, repo]), false);
    assert.equal(scratchOk(repo, [repo]), false);
    // A sibling whose name starts the same is not inside it.
    assert.equal(scratchOk(path.join(T, 'repo2'), [repo]), true);
    // By real paths: a link outside that points into the repo is inside it; a repo given through a link too.
    fs.symlinkSync(path.join(repo, 'sub'), path.join(T, 'into-repo'));
    assert.equal(scratchOk(path.join(T, 'into-repo'), [repo]), false);
    // A folder reached through a linked folder above it is judged where it really is.
    fs.symlinkSync(repo, path.join(T, 'via'));
    assert.equal(scratchOk(path.join(T, 'via', 'sub'), [repo]), false);
    // A folder whose name starts with two dots is still inside the repo.
    fs.mkdirSync(path.join(repo, '..hidden'));
    assert.equal(scratchOk(path.join(repo, '..hidden'), [repo]), false);
    fs.symlinkSync(repo, path.join(T, 'repo-link'));
    assert.equal(scratchOk(path.join(repo, 'sub'), [path.join(T, 'repo-link')]), false);
    // A folder above it that holds `.git`, as a folder or as a worktree's file: false, though no repo given holds it.
    assert.equal(scratchOk(path.join(T, 'plain', 'a'), [repo]), true);
    fs.mkdirSync(path.join(T, 'plain', '.git'));
    assert.equal(scratchOk(path.join(T, 'plain', 'a'), [repo]), false);
    assert.equal(scratchOk(path.join(T, 'plain'), [repo]), false, 'the folder itself holding .git');
    fs.mkdirSync(path.join(T, 'wt', 'x'), { recursive: true });
    write(path.join(T, 'wt', '.git'), 'gitdir: /elsewhere\n');
    assert.equal(scratchOk(path.join(T, 'wt', 'x'), [repo]), false);
    // What cannot be used: false.
    assert.equal(scratchOk(path.join(T, 'gone'), [repo]), false, 'a folder that is not there');
    write(path.join(T, 'file'), 'x');
    assert.equal(scratchOk(path.join(T, 'file'), [repo]), false, 'a file');
    assert.equal(scratchOk(path.relative(process.cwd(), dir), [repo]), false, 'a relative path');
    assert.equal(scratchOk(dir, []), false, 'an empty repo list');
    assert.equal(scratchOk(dir, undefined), false, 'no repo list');
    assert.equal(scratchOk(dir, 'repo'), false, 'a repo list that is not an array');
    assert.equal(scratchOk(dir, [null]), false, 'a repo entry that is not a path');
    assert.equal(scratchOk(dir, ['relative/repo']), false, 'a relative repo entry that is not there');
    // A repo not on disk is compared by its own path.
    assert.equal(scratchOk(dir, [path.join(T, 'not-cloned')]), true);
    assert.equal(scratchOk(path.join(T, 'not-cloned', 'x'), [path.join(T, 'not-cloned')]), false, 'a folder not on disk is false anyway');
    assert.equal(scratchOk(path.join(T, 'repo2'), [T + path.sep]), false, 'inside the parent given with a trailing separator');
  } finally { drop(T); drop(dir); }
});

test('T08 scratchOk compares folders by their identity on disk, not by path text', (t) => {
  const T = tempDir('identity');
  try {
    const repo = path.join(T, 'repo');
    fs.mkdirSync(path.join(repo, 'sub'), { recursive: true });
    // Another letter case names the same folder on a disk that ignores case (the macOS default).
    const upper = path.join(T, 'Repo');
    if (fs.existsSync(upper)) {
      assert.notEqual(fs.realpathSync(upper), repo, 'the real path keeps the letter case given, so text alone would miss it');
      assert.equal(scratchOk(path.join(repo, 'sub'), [upper]), false, 'inside the repo given as <T>/Repo');
      assert.equal(scratchOk(path.join(upper, 'sub'), [repo]), false, 'given as <T>/Repo/sub');
    } else t.diagnostic('the disk is case-sensitive: the letter-case case is not run');
    // A macOS firmlink: /System/Volumes/Data/<path> is the same folder as <path>.
    const firm = path.join('/System/Volumes/Data', repo);
    if (process.platform === 'darwin' && fs.existsSync(firm)) {
      assert.equal(scratchOk(path.join(repo, 'sub'), [firm]), false, 'inside the repo given through the firmlink');
      assert.equal(scratchOk(path.join(firm, 'sub'), [repo]), false, 'the folder given through the firmlink');
    } else t.diagnostic('no /System/Volumes/Data firmlink here: that case is not run');
    // A folder outside the repo is still fine.
    fs.mkdirSync(path.join(T, 'out'));
    assert.equal(scratchOk(path.join(T, 'out'), [repo, upper]), true);
  } finally { drop(T); }
});

// ---- R14: the stream ----------------------------------------------------------------------------------------

const STARTED = { type: 'thread.started', thread_id: 'th_1' };
const TURN = { type: 'turn.started' };
const msg = (id, text) => ({ type: 'item.completed', item: { id, type: 'agent_message', text } });
const done = (input, output, extra = {}) => ({ type: 'turn.completed', usage: { input_tokens: input, cached_input_tokens: 900, output_tokens: output, reasoning_output_tokens: 77, ...extra } });
const VERDICT_TEXT = JSON.stringify({ verdict: 'pass', sha: 'a'.repeat(40), findings: [] });

// Both forms, the whole text and one line at a time, must give the same answer.
function both(text) {
  const whole = parseCodexStream(text);
  const p = codexStreamParser();
  for (const line of text.split('\n')) p.push(line);
  assert.deepEqual(p.end(), whole, 'the line form agrees with the whole-text form');
  return whole;
}

test('T08 parseCodexStream: a saved stream gives read, the input+output token sum and the last agent message', () => {
  const r = both(lines(STARTED, TURN, msg('i1', 'thinking out loud'),
    { type: 'item.completed', item: { id: 'i2', type: 'command_execution', command: 'ls', aggregated_output: 'x' } },
    msg('i3', VERDICT_TEXT), { type: 'item.completed', item: { id: 'i4', type: 'reasoning', text: 'not the answer' } }, done(1200, 345)));
  assert.deepEqual(r, { read: true, kind: 'ok', tokens: 1545, finalText: VERDICT_TEXT });
  assert.deepEqual(JSON.parse(r.finalText), { verdict: 'pass', sha: 'a'.repeat(40), findings: [] });
  // Two turns add up; cached and reasoning tokens are not counted.
  assert.equal(both(lines(STARTED, TURN, done(10, 5), TURN, msg('i1', 'x'), done(20, 7))).tokens, 42);
  // Empty lines and a stream with no final newline are fine.
  assert.deepEqual(both(`\n${JSON.stringify(STARTED)}\n\n${JSON.stringify(TURN)}\n${JSON.stringify(done(1, 2))}`), { read: true, kind: 'ok', tokens: 3, finalText: null });
  // The answer of the last closed turn wins over an earlier one.
  assert.equal(both(lines(STARTED, TURN, msg('i1', 'first'), done(1, 1), TURN, msg('i2', VERDICT_TEXT), done(1, 1))).finalText, VERDICT_TEXT);
  // An answer from an earlier closed turn stays the answer when a later closed turn has none.
  assert.equal(both(lines(STARTED, TURN, msg('i1', VERDICT_TEXT), done(1, 1), TURN, done(1, 1))).finalText, VERDICT_TEXT);
});

test('T08 parseCodexStream: a failed turn or an error event is kind error; a broken line is read false', () => {
  assert.equal(both(lines(STARTED, TURN, { type: 'turn.failed', error: { message: 'boom' } })).kind, 'error');
  const failedThenDone = both(lines(STARTED, TURN, { type: 'turn.failed', error: { message: 'boom' } }, done(1, 1)));
  assert.equal(failedThenDone.kind, 'error', 'a turn.failed counts even when a turn completed');
  assert.equal(both(lines(STARTED, TURN, { type: 'error', message: 'rate limit' }, msg('i1', VERDICT_TEXT), done(1, 1))).kind, 'error', 'an error event in a whole stream');
  assert.equal(both(lines(STARTED, TURN, msg('i1', VERDICT_TEXT), done(1, 1))).kind, 'ok', 'the same stream with no error event');
  // A broken last line: read false and no verdict; the tokens read so far are kept.
  const broken = both(`${lines(STARTED, TURN, msg('i1', VERDICT_TEXT), done(100, 20))}{"type":"turn.compl`);
  assert.deepEqual(broken, { read: false, kind: 'error', tokens: 120, finalText: null });
  // A broken line in the middle, too.
  assert.deepEqual(both(lines(STARTED, TURN, '{oops', msg('i1', VERDICT_TEXT), done(1, 1))), { read: false, kind: 'error', tokens: 2, finalText: null });
  // The answer must close: a stream cut at a line boundary inside a second turn gives no verdict.
  assert.deepEqual(both(lines(STARTED, TURN, done(5, 5), TURN, msg('i1', VERDICT_TEXT))), { read: true, kind: 'error', tokens: 10, finalText: null });
  // A message after the only turn.completed is not closed by it.
  assert.deepEqual(both(lines(done(5, 5), msg('i1', VERDICT_TEXT))), { read: true, kind: 'error', tokens: 10, finalText: null });
  // Started and completed turns must match, and the last event must be turn.completed.
  assert.equal(both(lines(STARTED, msg('i1', VERDICT_TEXT), done(1, 1))).kind, 'error', 'a completed turn that never started');
  assert.equal(both(lines(STARTED, TURN, TURN, msg('i1', VERDICT_TEXT), done(1, 1))).kind, 'error', 'two started, one completed');
  assert.equal(both(lines(STARTED, TURN, msg('i1', VERDICT_TEXT), done(1, 1), { type: 'item.completed', item: { id: 'x', type: 'reasoning', text: 'after' } })).kind, 'error', 'an event after the last turn.completed');
  assert.equal(both(lines(STARTED, TURN, msg('i1', VERDICT_TEXT), done(1, 1))).kind, 'ok', 'the same stream, whole, is ok');
  // A line that is JSON but not one object.
  for (const bad of ['[1,2]', '"text"', '42', 'null']) assert.equal(both(lines(STARTED, bad, done(1, 1))).read, false, bad);
  // No turn.completed: nothing to read, and an error.
  assert.deepEqual(both(lines(STARTED, TURN, msg('i1', 'x'))), { read: false, kind: 'error', tokens: 0, finalText: null });
  assert.deepEqual(both(''), { read: false, kind: 'error', tokens: 0, finalText: null });
  // A token count that is not a whole number >= 0 (a safe integer).
  for (const usage of [{ input_tokens: -1 }, { output_tokens: '5' }, { input_tokens: null }, { output_tokens: Number.NaN }, { input_tokens: 1.5 }, { output_tokens: 2 ** 53 }, { input_tokens: Infinity }]) {
    const r = both(lines(STARTED, TURN, msg('i1', VERDICT_TEXT), done(1, 1, usage)));
    assert.deepEqual([r.read, r.kind, r.finalText], [false, 'error', null], String(Object.values(usage)[0]));
  }
  assert.equal(both(lines(STARTED, TURN, { type: 'turn.completed' })).read, false, 'no usage at all');
  assert.equal(both(lines(STARTED, TURN, done(1, 1))).read, true, 'the same stream with good usage reads');
  assert.equal(both(lines(STARTED, TURN, done(0, 2 ** 53 - 1))).read, true, 'the largest safe count reads');
  // It never throws, whatever it is given.
  for (const odd of [undefined, null, 7, {}, ['x']]) assert.deepEqual(parseCodexStream(odd), { read: false, kind: 'error', tokens: 0, finalText: null });
  const p = codexStreamParser();
  p.push(null);
  p.push(JSON.stringify(done(1, 1)));
  assert.equal(p.end().read, false, 'a pushed line that is not text is read false');
});

// ---- R15: the Codex version ---------------------------------------------------------------------------------

test('T08 codexVersionOk: only a codex-cli version in the tested codex list is ok', () => {
  const T = tempDir('versions');
  try {
    const list = path.join(T, 'tested-versions.json');
    write(list, { 'claude-code': ['2.1.358'], codex: ['0.179.0'] });
    const calls = [];
    const says = (stdout, ok = true) => (cmd, args, opts) => { calls.push([cmd, args, opts]); return { ok, code: ok ? 0 : 1, stdout, stderr: '' }; };
    assert.deepEqual(codexVersionOk({ runner: says('codex-cli 0.179.0'), testedVersionsPath: list }), { ok: true, version: '0.179.0' });
    assert.deepEqual(calls, [['codex', ['--version'], {}]]);
    // The program and the environment the reviewer will start with reach the runner.
    const env = { PATH: '/fake/bin', CODEX_HOME: '/fake/home' };
    assert.equal(codexVersionOk({ bin: '/fake/bin/codex', env, runner: says('codex-cli 0.179.0'), testedVersionsPath: list }).ok, true);
    assert.deepEqual(calls[1], ['/fake/bin/codex', ['--version'], { env }]);
    assert.equal(calls[1][2].env, env, 'the same env object');
    assert.deepEqual(codexVersionOk({ runner: says('codex-cli 0.179.0\nmore text'), testedVersionsPath: list }), { ok: true, version: '0.179.0' });
    // An untested version is refused, and the version read is still given.
    const other = codexVersionOk({ runner: says('codex-cli 0.180.0'), testedVersionsPath: list });
    assert.equal(other.ok, false);
    assert.equal(other.version, '0.180.0');
    assert.match(other.why, /0\.180\.0 is not a tested version/);
    // No answer: a failed run, an empty answer, a runner that throws.
    for (const runner of [says('', true), says('codex-cli 0.179.0', false), () => { throw new Error('ENOENT'); }, () => null]) {
      const r = codexVersionOk({ runner, testedVersionsPath: list });
      assert.deepEqual([r.ok, r.version], [false, null]);
    }
    // Not a codex-cli x.y.z answer.
    for (const text of ['0.179.0', 'codex-cli 0.179.0-beta', 'codex-cli v0.179.0', 'codex 0.179.0', 'codex-cli 0.179']) {
      assert.equal(codexVersionOk({ runner: says(text), testedVersionsPath: list }).ok, false, text);
    }
    assert.equal(parseCodexVersion('  codex-cli 0.179.0  \n'), '0.179.0');
    assert.equal(parseCodexVersion(undefined), null);
    // A list with no codex key, or a bad one; a missing file; a file that is not JSON; a link.
    const bad = path.join(T, 'bad.json');
    for (const body of [{ 'claude-code': ['0.179.0'] }, { codex: '0.179.0' }, { codex: ['0.179.0', 'latest'] }, { codex: [0.179] }, ['0.179.0'], 'not json']) {
      write(bad, body);
      const r = codexVersionOk({ runner: says('codex-cli 0.179.0'), testedVersionsPath: bad });
      assert.equal(r.ok, false, JSON.stringify(body));
      assert.equal(r.version, '0.179.0');
      assert.match(r.why, /^the tested versions could not be read: /);
    }
    assert.equal(codexVersionOk({ runner: says('codex-cli 0.179.0'), testedVersionsPath: path.join(T, 'missing.json') }).ok, false);
    fs.symlinkSync(list, path.join(T, 'link.json'));
    assert.equal(codexVersionOk({ runner: says('codex-cli 0.179.0'), testedVersionsPath: path.join(T, 'link.json') }).ok, false, 'a link is not read');
    // A list that holds another codex version refuses this one, and says why.
    const another = path.join(T, 'another.json');
    write(another, { 'claude-code': ['2.1.358'], codex: ['0.178.0'] });
    const refused = codexVersionOk({ runner: says('codex-cli 0.179.0'), testedVersionsPath: another });
    assert.deepEqual([refused.ok, refused.version], [false, '0.179.0']);
    assert.equal(refused.why, 'Codex 0.179.0 is not a tested version');
  } finally { drop(T); }
});

// ---- TC-45: a fake codex sees R13's arguments, a folder outside every repo, and the inputs on stdin ----------

// The fake prints a saved stream on stdout and, on stderr, one JSON line with what it saw.
const FAKE_CODEX = `import fs from 'node:fs';
const input = fs.readFileSync(0, 'utf8');
process.stderr.write(JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), input }) + '\\n');
const out = [{ type: 'thread.started', thread_id: 't' }, { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'i0', type: 'agent_message', text: ${JSON.stringify(VERDICT_TEXT)} } },
  { type: 'turn.completed', usage: { input_tokens: 50, cached_input_tokens: 10, output_tokens: 8 } }];
for (const e of out) process.stdout.write(JSON.stringify(e) + '\\n');
`;

test('T08 TC-45: the fake codex gets R13\'s arguments, a working folder outside every repo, and the inputs on stdin', () => {
  const T = tempDir('tc45');
  const scratch = reviewScratch();
  try {
    const repo = path.join(T, 'repo');
    const product = path.join(T, 'product');
    for (const d of [path.join(repo, '.git'), path.join(product, '.git')]) fs.mkdirSync(d, { recursive: true });
    const fake = path.join(T, 'bin', 'codex.mjs');
    write(fake, FAKE_CODEX, { mode: 0o755 });
    const inputs = 'Review this change. sha: 0000000. Diff: -hello +hello world';
    const args = reviewerArgs(scratch);
    const r = spawnSync(process.execPath, [fake, ...args], { cwd: scratch.dir, input: inputs, encoding: 'utf8', env: { PATH: path.dirname(process.execPath) } });
    assert.equal(r.status, 0, r.stderr);
    const seen = JSON.parse(r.stderr.trim());
    assert.deepEqual(seen.args, ['exec', '--sandbox', 'read-only', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check',
      '--json', '--output-schema', scratch.schemaPath]);
    assert.equal(seen.input, inputs, 'the inputs came on standard input, not as an argument');
    assert.ok(!seen.args.includes(inputs));
    assert.equal(fs.realpathSync(seen.cwd), scratch.dir);
    assert.equal(scratchOk(seen.cwd, [repo, product]), true, 'its working folder is outside every repo');
    assert.equal(scratchOk(path.join(repo, 'sub'), [repo, product]), false);
    assert.deepEqual(JSON.parse(readPlainFile(seen.args.at(-1))), VERDICT_SCHEMA, 'the schema file it was given is the verdict schema');
    const parsed = parseCodexStream(r.stdout);
    assert.deepEqual(parsed, { read: true, kind: 'ok', tokens: 58, finalText: VERDICT_TEXT });
  } finally { drop(T); drop(scratch.dir); }
});
