// EP-autopilot-run-S03 T03 and T04: diffrules reads a diff, runs the path rules (R8, R9, R11) and S12 in the
// engine's test style (R10, R10b, R12). TC-19 to TC-22a and the diffrules half of TC-82. Every diff is built as
// text here: no test runs git, reads a repo or reaches the network.
//
// S12 reads this file too (it is a cli/test*.mjs file). So no line here may be a skip mark, a `…SKIP` name or an
// open block comment: such fixture text is built from parts (Plan), and a test below checks the whole file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { diffRules } = await import('./auto/diffrules.mjs');

const ids = (answer) => answer.hits.map((h) => h.id);
const run = (diff, more = {}) => diffRules({ diff, repo: 'engine', tags: {}, ...more });
const UNREADABLE = 'the diff or its inputs cannot be read';

// One file's diff: a header, then a hunk that changes one line.
const change = (p, { from = 'old line', to = 'new line' } = {}) =>
  `diff --git a/${p} b/${p}\nindex 1111111..2222222 100644\n--- a/${p}\n+++ b/${p}\n@@ -1,3 +1,3 @@ fn\n ctx 1\n-${from}\n+${to}\n ctx 2\n`;
const added = (p) => `diff --git a/${p} b/${p}\nnew file mode 100644\nindex 0000000..2222222\n--- /dev/null\n+++ b/${p}\n@@ -0,0 +1,2 @@\n+one\n+two\n`;
const deleted = (p) => `diff --git a/${p} b/${p}\ndeleted file mode 100644\nindex 1111111..0000000\n--- a/${p}\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\n`;

const assertUnreadable = (answer, msg) => {
  assert.equal(answer.readable, false, msg);
  assert.deepEqual(answer.paths, [], msg);
  assert.deepEqual(ids(answer), ['S12'], msg);
  assert.equal(answer.hits[0].trigger, UNREADABLE, msg);
  assert.equal(answer.hits[0].effect, 'stop', msg);
  assert.deepEqual(answer.tests, { readable: false, style: answer.tests.style, answer: 'fired', findings: [], unknownPaths: [] }, msg);
};

const assertReadable = (want) => (answer, msg) => {
  assert.equal(answer.readable, true, msg);
  assert.equal(answer.tests.readable, true, msg);
  assert.equal(answer.tests.answer, want, msg);
  assert.deepEqual(answer.tests.findings, [], msg);
  assert.deepEqual(answer.tests.unknownPaths, [], msg);
};
const assertReadableUnknown = assertReadable('unknown');
const assertPass = assertReadable('pass');

// ---- TC-22a and the path rules ---------------------------------------------------------------------------

test('TC-22a: S4 on .env; S5 on checks/agent-guard.mjs and on cli/auto/stops.mjs', () => {
  const env = run(change('.env'));
  assert.deepEqual(ids(env), ['S4']);
  assert.equal(env.hits[0].trigger, 'a secret file changed');
  for (const p of ['checks/agent-guard.mjs', 'cli/auto/stops.mjs']) {
    const a = run(change(p));
    assert.deepEqual(ids(a), ['S5'], p);
    assert.equal(a.hits[0].effect, 'stop');
    // S12 has nothing to say about them: the tests answer pass, while S5 stops the run.
    assertPass(a, p);
  }
  // Both in one diff, in table order, each rule once.
  const both = run(change('cli/auto/stops.mjs') + change('.env') + change('checks/x.sh'));
  assert.deepEqual(ids(both), ['S4', 'S5']);
  assert.deepEqual(both.paths, ['.env', 'checks/x.sh', 'cli/auto/stops.mjs']);
});

test('S4 on a tagged path; tags missing or not a plain object of lists is unreadable', () => {
  const a = run(change('cli/login.mjs'), { tags: { 'cli/login.mjs': ['auth'] } });
  assert.deepEqual(ids(a), ['S4']);
  assert.equal(a.hits[0].trigger, 'a path tagged auth, payments or pii');
  assert.deepEqual(ids(run(change('cli/login.mjs'), { tags: { 'cli/login.mjs': ['ui'] } })), []);
  // A path named like an Object key reads only its own tags.
  assert.deepEqual(ids(run(change('constructor'), { tags: {} })), []);
  assert.deepEqual(ids(run(change('__proto__'), { tags: JSON.parse('{"__proto__":["pii"]}') })), ['S4']);
  for (const tags of [undefined, null, 'auth', 7, ['auth'], { 'cli/login.mjs': 'auth' }, { x: null }, new Map(), Object.assign(Object.create({ y: 1 }), { x: [] })]) {
    assertUnreadable(diffRules({ diff: change('cli/login.mjs'), repo: 'engine', tags }), String(tags));
  }
  assert.equal(diffRules({ diff: change('x'), repo: 'engine', tags: Object.create(null) }).readable, true);
});

test('Σ1: a path beyond declared is a Σ1 hit; with no declared, none; a bad declared is unreadable', () => {
  const a = run(change('cli/issues.mjs') + change('cli/extra.mjs'), { declared: ['cli/issues.mjs'] });
  assert.deepEqual(ids(a), ['Σ1']);
  assert.equal(a.hits[0].effect, 'summary');
  assert.equal(a.hits[0].trigger, '1 file(s) beyond the task\'s list');
  assert.deepEqual(ids(run(change('cli/issues.mjs'), { declared: ['cli/issues.mjs'] })), []);
  assert.deepEqual(ids(run(change('cli/extra.mjs'))), []);
  assert.deepEqual(ids(run(change('cli/extra.mjs'), { declared: null })), []);
  // Σ1 judges git's spelling only: a lower-case copy of a declared path is not "beyond" it.
  assert.deepEqual(ids(run(change('cli/Issues.mjs'), { declared: ['cli/Issues.mjs'] })), []);
  // eslint-disable-next-line no-sparse-arrays
  for (const declared of ['cli/x.mjs', 7, {}, [7], ['a', null], [, 'a']]) assertUnreadable(run(change('cli/x.mjs'), { declared }), String(declared));
});

test('Σ2: contractChange true, and a change to epics/x/contract.md, each give a Σ2 hit; a bad contractChange is unreadable', () => {
  const a = run(change('cli/issues.mjs'), { contractChange: true });
  assert.deepEqual(ids(a), ['Σ2']);
  assert.equal(a.hits[0].trigger, 'a Contract-Change commit');
  const b = run(change('epics/x/contract.md'));
  assert.deepEqual(ids(b), ['Σ2']);
  assert.equal(b.hits[0].trigger, 'the contract or architecture changed');
  assert.deepEqual(ids(run(change('Epics/X/Contract.md'))), ['Σ2']);
  assert.deepEqual(ids(run(change('cli/issues.mjs'), { contractChange: false })), []);
  for (const contractChange of ['yes', 1, 0, {}]) assertUnreadable(run(change('cli/issues.mjs'), { contractChange }), String(contractChange));
});

test('a quiet diff with real content: no hits, readable, tests pass', () => {
  const a = run(change('cli/issues.mjs'));
  assert.deepEqual(a.hits, []);
  assert.deepEqual(a.paths, ['cli/issues.mjs']);
  assertPass(a);
  assert.equal(a.tests.style, 'node-test');
});

test('tests.answer is pass only for the engine; every other repo is unknown, never pass; style comes from the repo name', () => {
  for (const [repo, style] of [['engine', 'node-test'], ['app', null], ['constructor', null], ['__proto__', null], [undefined, null], ['Engine', null], [7, null]]) {
    for (const diff of ['', change('cli/issues.mjs'), added('cli/test-new.mjs')]) {
      const a = diffRules({ diff, repo, tags: {} });
      assert.equal(a.tests.style, style, String(repo));
      if (style) assertPass(a, String(repo));
      else assertReadableUnknown(a, String(repo));
    }
    // An unreadable diff keeps the style too.
    assert.equal(diffRules({ diff: 7, repo, tags: {} }).tests.style, style);
  }
});

// ---- reading the diff ------------------------------------------------------------------------------------

test('a rename gives both paths; a rename or copy with no hunk is readable', () => {
  const ren = 'diff --git a/cli/old.mjs b/cli/new.mjs\nsimilarity index 90%\nrename from cli/old.mjs\nrename to cli/new.mjs\nindex 1111111..2222222 100644\n'
    + '--- a/cli/old.mjs\n+++ b/cli/new.mjs\n@@ -1 +1 @@\n-a\n+b\n';
  assert.deepEqual(run(ren).paths, ['cli/new.mjs', 'cli/old.mjs']);
  const bare = 'diff --git a/x y/a.md b/x y/b.md\nsimilarity index 100%\nrename from x y/a.md\nrename to x y/b.md\n';
  const a = run(bare);
  assert.equal(a.readable, true);
  assert.deepEqual(a.paths, ['x y/a.md', 'x y/b.md']);
  const copy = 'diff --git a/a.md b/b.md\nsimilarity index 100%\ncopy from a.md\ncopy to b.md\n';
  assert.deepEqual(run(copy).paths, ['a.md', 'b.md']);
  // A rename into Autopilot's own folder is S5, by its new path.
  assert.deepEqual(ids(run('diff --git a/docs/x.mjs b/cli/auto/x.mjs\nsimilarity index 100%\nrename from docs/x.mjs\nrename to cli/auto/x.mjs\n')), ['S5']);
});

test('a removed line starting -- inside a hunk is read as a line, not as a header', () => {
  const d = 'diff --git a/a.sh b/a.sh\nindex 1..2 100644\n--- a/a.sh\n+++ b/a.sh\n@@ -1,3 +1,1 @@\n x\n--- not a header\n-+++ nor this\n'
    + 'diff --git a/b.sh b/b.sh\nindex 1..2 100644\n--- a/b.sh\n+++ b/b.sh\n@@ -1 +1 @@\n---flag\n++++flag\n';
  const a = run(d);
  assert.equal(a.readable, true);
  assert.deepEqual(a.paths, ['a.sh', 'b.sh']);
});

test('Checks/x.sh is S5 (a disk that ignores case); any change to the Product settings file is S5', () => {
  assert.deepEqual(ids(run(change('Checks/x.sh'))), ['S5']);
  assert.deepEqual(run(change('Checks/x.sh')).paths, ['Checks/x.sh']);
  assert.deepEqual(ids(run(change('.ENV'))), ['S4']);
  for (const p of ['.sdlc/product.json', '.sdlc/hub.json', '.SDLC/Product.json']) {
    const a = run(change(p, { from: '  "name": "x"', to: '  "name": "y"' }));
    assert.deepEqual(ids(a), ['S5'], p);
    assert.equal(a.hits[0].trigger, 'the Autopilot flag changed', p);
  }
  assert.deepEqual(ids(run(added('.sdlc/product.json'))), ['S5']);
  assert.deepEqual(ids(run(change('.sdlc/other.json'))), []);
});

test('a new file, a deleted file, a mode-only change, a binary file and a no-newline line are readable', () => {
  assert.deepEqual(run(added('cli/new.mjs')).paths, ['cli/new.mjs']);
  assert.deepEqual(run(deleted('cli/gone.mjs')).paths, ['cli/gone.mjs']);
  const mode = 'diff --git a/bin/yad b/bin/yad\nold mode 100644\nnew mode 100755\n';
  assert.deepEqual(run(mode).paths, ['bin/yad']);
  const empty = 'diff --git a/x.txt b/x.txt\nnew file mode 100644\nindex 0000000..e69de29\n';
  assert.deepEqual(run(empty).paths, ['x.txt']);
  const gone = 'diff --git a/x.txt b/x.txt\ndeleted file mode 100644\nindex e69de29..0000000\n';
  assert.deepEqual(run(gone).paths, ['x.txt']);
  const bin = 'diff --git a/img.png b/img.png\nindex 1..2 100644\nBinary files a/img.png and b/img.png differ\n';
  assert.deepEqual(run(bin).paths, ['img.png']);
  const nl = 'diff --git a/a.md b/a.md\nindex 1..2 100644\n--- a/a.md\n+++ b/a.md\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file\n';
  assert.equal(run(nl).readable, true);
  // No final newline on the text itself.
  assert.equal(run(change('a.md').slice(0, -1)).readable, true);
  // A hunk header with a count left out, and two hunks in one file.
  const two = 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n@@ -1 +1 @@\n-a\n+b\n@@ -9,2 +9,1 @@\n x\n-y\n';
  assert.equal(run(two).readable, true);
});

test('quoted paths: the escapes git writes are read; a path with a space keeps its tab mark off', () => {
  const q = 'diff --git "a/sp\\303\\251c \\"q\\" \\\\ \\t.md" "b/sp\\303\\251c \\"q\\" \\\\ \\t.md"\nindex 1..2 100644\n'
    + '--- "a/sp\\303\\251c \\"q\\" \\\\ \\t.md"\n+++ "b/sp\\303\\251c \\"q\\" \\\\ \\t.md"\n@@ -1 +1 @@\n-a\n+b\n';
  assert.deepEqual(run(q).paths, ['spéc "q" \\ \t.md']);
  const nl = 'diff --git "a/a\\nb" "b/a\\nb"\nold mode 100644\nnew mode 100755\n';
  assert.deepEqual(run(nl).paths, ['a\nb']);
  const half = 'diff --git a/plain "b/new\\tname"\nsimilarity index 100%\nrename from plain\nrename to "new\\tname"\n';
  assert.deepEqual(run(half).paths, ['new\tname', 'plain']);
  // Two names with no rename to explain them cannot be read.
  const halfMode = 'diff --git a/x "b/x\\ty"\nold mode 100644\nnew mode 100755\n';
  assertUnreadable(run(halfMode), 'halves that differ');
  const sp = 'diff --git a/my file.md b/my file.md\nindex 1..2 100644\n--- a/my file.md\t\n+++ b/my file.md\t\n@@ -1 +1 @@\n-a\n+b\n';
  assert.deepEqual(run(sp).paths, ['my file.md']);
  const spMode = 'diff --git a/my file.md b/my file.md\nold mode 100644\nnew mode 100755\n';
  assert.deepEqual(run(spMode).paths, ['my file.md']);
});

test('the empty diff is readable: no paths, no hits, and pass for the engine', () => {
  const a = run('');
  assert.deepEqual(a.paths, []);
  assert.deepEqual(a.hits, []);
  assertPass(a);
  assertReadableUnknown(diffRules({ diff: '', repo: 'app', tags: {} }));
});

test('each unreadable form of R11 gives readable false and the S12 hit', () => {
  const ok = change('a.md');
  const cases = {
    'not a string': 7,
    'null': null,
    'text before diff --git': `junk\n${ok}`,
    'a blank first line': `\n${ok}`,
    'hunk with too few lines': 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n@@ -1,3 +1,3 @@\n-a\n+b\n',
    'hunk with too many lines': 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n@@ -1 +1 @@\n-a\n+b\n+c\n',
    'too many removed lines': 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n@@ -1 +1,2 @@\n-a\n-b\n+c\n',
    'a blank line inside a hunk': 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n@@ -1,2 +1,2 @@\n-a\n\n+b\n',
    'a bad hunk header': 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n@@ -1 +1 @\n-a\n+b\n',
    'a combined hunk': 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n@@@ -1 -1 +1 @@@\n-a\n+b\n',
    'a hunk with no --- / +++': 'diff --git a/a.md b/a.md\nindex 1..2 100644\n@@ -1 +1 @@\n-a\n+b\n',
    '--- with no +++': 'diff --git a/a.md b/a.md\n--- a/a.md\n@@ -1 +1 @@\n-a\n+b\n',
    '--- and +++ with no hunk': 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n',
    'a second ---': 'diff --git a/a.md b/a.md\n--- a/a.md\n+++ b/a.md\n--- a/a.md\n+++ b/a.md\n@@ -1 +1 @@\n-a\n+b\n',
    'a path with no a/ prefix': 'diff --git a/a.md b/a.md\n--- a.md\n+++ b/a.md\n@@ -1 +1 @@\n-a\n+b\n',
    'a bare prefix': 'diff --git a/a.md b/a.md\n--- a/\n+++ b/a.md\n@@ -1 +1 @@\n-a\n+b\n',
    'both sides /dev/null': 'diff --git a/a.md b/a.md\n--- /dev/null\n+++ /dev/null\n@@ -0,0 +0,0 @@\n',
    'halves that do not match, no other name': 'diff --git a/x y b/z\nold mode 100644\nnew mode 100755\n',
    'halves with no prefix': 'diff --git x x\nold mode 100644\nnew mode 100755\n',
    'an unknown header line': 'diff --git a/a.md b/a.md\nsomething else\n--- a/a.md\n+++ b/a.md\n@@ -1 +1 @@\n-a\n+b\n',
    'an empty rename name': 'diff --git a/a b/b\nrename from \nrename to b\n',
    'an escape git does not write': 'diff --git a/a b/a\n--- "a/x\\ry"\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n',
    'an octal escape out of range': 'diff --git a/a b/a\n--- "a/x\\777"\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n',
    'bytes that are not UTF-8': 'diff --git a/a b/a\n--- "a/x\\377"\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n',
    'a quote that does not close': 'diff --git a/a b/a\n--- "a/x\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n',
    'text after the closing quote': 'diff --git a/a b/a\n--- "a/x"y\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n',
    'a lone surrogate in a quoted path': 'diff --git a/a b/a\n--- "a/x\uD800"\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n',
    'a line after a hunk that is not a header': `${ok}--- a/a.md\n`,
    'a binary file with a hunk': 'diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n@@ -1 +1 @@\n-a\n+b\n',
  };
  for (const [name, diff] of Object.entries(cases)) assertUnreadable(run(diff), name);
  // The bad inputs of R8 also give the unreadable answer, and an input that is not an object.
  assertUnreadable(diffRules(), 'no input');
  assertUnreadable(diffRules('x'), 'a string input');
  assertUnreadable(diffRules({ diff: ok, repo: 'engine' }), 'tags missing');
});

test('a diff that changes package.json needs both sides as JSON objects', () => {
  const pj = change('package.json', { from: '  "version": "1.0.0",', to: '  "version": "1.0.1",' });
  const obj = JSON.stringify({ name: 'x', scripts: { test: 'node --test' } });
  assert.equal(run(pj, { packageJson: { base: obj, head: obj } }).readable, true);
  for (const packageJson of [undefined, null, 'x', { base: obj }, { head: obj }, { base: obj, head: null }, { base: '{', head: obj },
    { base: obj, head: '[]' }, { base: 'null', head: obj }, { base: obj, head: '7' }, { base: 7, head: obj }]) {
    assertUnreadable(run(pj, { packageJson }), JSON.stringify(packageJson));
  }
  // Added or deleted, one side has no package.json (null): it cannot be read, so it fails closed.
  assertUnreadable(run(added('package.json'), { packageJson: { base: null, head: obj } }), 'added');
  assertUnreadable(run(deleted('package.json'), { packageJson: { base: obj, head: null } }), 'deleted');
  // Another file named package.json deeper in the tree is not the root's.
  assert.equal(run(change('docs/package.json')).readable, true);
  // A diff that does not change package.json does not need it.
  assert.equal(run(change('cli/issues.mjs'), { packageJson: 'junk' }).readable, true);
});

test('the answer has the R9 shape; paths are sorted, each once', () => {
  const a = run(change('b.md') + change('a.md') + 'diff --git a/a.md b/c.md\nsimilarity index 100%\nrename from a.md\nrename to c.md\n');
  assert.deepEqual(Object.keys(a), ['readable', 'paths', 'hits', 'tests']);
  assert.deepEqual(Object.keys(a.tests), ['readable', 'style', 'answer', 'findings', 'unknownPaths']);
  assert.deepEqual(a.paths, ['a.md', 'b.md', 'c.md']);
  for (const h of run(change('.env') + change('checks/x')).hits) assert.deepEqual(Object.keys(h).slice(0, 4), ['id', 'rule', 'effect', 'trigger']);
});

test('every name a header states must agree; a name that would be dropped makes the diff unreadable', () => {
  const hunk = '@@ -1 +1 @@\n-a\n+b\n';
  const cases = {
    'diff --git names .env, --- / +++ name ok.txt': `diff --git a/.env b/.env\nindex 1..2 100644\n--- a/ok.txt\n+++ b/ok.txt\n${hunk}`,
    'diff --git names stops.mjs, the rename names x': 'diff --git a/cli/auto/stops.mjs b/ok\nsimilarity index 100%\nrename from x\nrename to ok\n',
    'two rename from lines': 'diff --git a/.env b/ok\nsimilarity index 100%\nrename from .env\nrename from x\nrename to ok\n',
    'two rename to lines': 'diff --git a/x b/ok\nsimilarity index 100%\nrename from x\nrename to .env\nrename to ok\n',
    'a rename from with a copy to': 'diff --git a/x b/ok\nsimilarity index 100%\nrename from x\ncopy to ok\n',
    'a rename from with no rename to': 'diff --git a/x b/x\nsimilarity index 100%\nrename from x\n',
    'a rename and a --- that disagree': `diff --git a/.env b/ok\nsimilarity index 90%\nrename from .env\nrename to ok\n--- a/z\n+++ b/ok\n${hunk}`,
    'deleted file mode with +++ b/.env': `diff --git a/ok b/ok\ndeleted file mode 100644\n--- a/ok\n+++ b/.env\n${hunk}`,
    'new file mode with a rename': 'diff --git a/.env b/ok\nnew file mode 100644\nrename from .env\nrename to ok\n',
    'new file mode with --- a/x': `diff --git a/x b/x\nnew file mode 100644\n--- a/x\n+++ b/x\n${hunk}`,
    'deleted file mode with a rename': 'diff --git a/x b/y\ndeleted file mode 100644\nrename from x\nrename to y\n',
    'halves that cannot be split and do not match the names': `diff --git a/.env b/ok\n--- a/ok\n+++ b/ok\n${hunk}`,
    'a binary file whose halves differ, with no rename': 'diff --git a/.env b/x\nindex 1..2\nBinary files a/.env and b/x differ\n',
  };
  for (const [name, diff] of Object.entries(cases)) assertUnreadable(run(diff), name);
  // A rename whose names all agree is readable, also when the halves hold spaces and cannot be split.
  const ren = 'diff --git a/x y b/z\nsimilarity index 90%\nrename from x y\nrename to z\n--- a/x y\t\n+++ b/z\n@@ -1 +1 @@\n-a\n+b\n';
  assert.deepEqual(run(ren).paths, ['x y', 'z']);
  assertUnreadable(run(ren.replace('b/z\nsim', 'b/q\nsim')), 'the header names q');
});

test('a carriage return in a header line cannot be read; one in a content line is content', () => {
  const cases = {
    'diff --git': 'diff --git a/.env b/.env\r\nold mode 100644\nnew mode 100755\n',
    'a mode line': 'diff --git a/.env b/.env\nold mode 100644\r\nnew mode 100755\n',
    'rename lines': 'diff --git a/.env b/ok\nsimilarity index 100%\r\nrename from .env\r\nrename to ok\r\n',
    '--- and +++': 'diff --git a/.env b/.env\n--- a/.env\r\n+++ b/.env\r\n@@ -1 +1 @@\n-a\n+b\n',
    'only +++': 'diff --git a/.env b/.env\n--- a/.env\n+++ b/.env\r\n@@ -1 +1 @@\n-a\n+b\n',
    'the hunk header': 'diff --git a/.env b/.env\n--- a/.env\n+++ b/.env\n@@ -1 +1 @@\r\n-a\n+b\n',
  };
  for (const [name, diff] of Object.entries(cases)) assertUnreadable(run(diff), name);
  const content = run('diff --git a/.env b/.env\n--- a/.env\n+++ b/.env\n@@ -1 +1 @@\n-a\r\n+b\r\n');
  assert.equal(content.readable, true);
  assert.deepEqual(ids(content), ['S4']);
});

test('diffRules never throws: a tag that is not a string, a getter that throws, an input that throws', () => {
  const d = change('x');
  const getter = (key) => Object.defineProperty({}, key, { enumerable: true, get() { throw new Error('boom'); } });
  const inputs = [
    { diff: d, repo: 'engine', tags: { x: [Object.create(null)] } },
    { diff: d, repo: 'engine', tags: { x: [Symbol('a')] } },
    { diff: d, repo: 'engine', tags: { x: [7] } },
    { diff: d, repo: 'engine', tags: getter('x') },
    Object.assign(getter('diff'), { repo: 'engine', tags: {} }),
    Object.defineProperty({ diff: d, tags: {} }, 'repo', { enumerable: true, get() { throw new Error('boom'); } }),
    new Proxy({}, { get() { throw new Error('boom'); }, getPrototypeOf() { return Object.prototype; } }),
  ];
  for (const input of inputs) {
    let a;
    assert.doesNotThrow(() => { a = diffRules(input); });
    assertUnreadable(a);
  }
  // The style survives an error after it was read.
  assert.equal(diffRules({ diff: d, repo: 'engine', tags: { x: [7] } }).tests.style, 'node-test');
});

test('S4 reads tag keys in lower case too: a tag on cli/Login.mjs covers cli/login.mjs', () => {
  assert.deepEqual(ids(run(change('cli/login.mjs'), { tags: { 'cli/Login.mjs': ['auth'] } })), ['S4']);
  // Lists that meet on one lower-case key are merged, not overwritten.
  assert.deepEqual(ids(run(change('cli/a.mjs'), { tags: { 'cli/A.mjs': ['ui'], 'cli/a.mjs': ['pii'] } })), ['S4']);
  assert.deepEqual(ids(run(change('cli/a.mjs'), { tags: { 'cli/a.mjs': ['pii'], 'cli/A.mjs': ['ui'] } })), ['S4']);
  assert.deepEqual(ids(run(change('cli/login.mjs'), { tags: { 'cli/Login.mjs': ['ui'] } })), []);
});

test('the settings files S5 watches are the names productConfigPath reads (cli/manifest.mjs)', async () => {
  const { PROJECT_FILES } = await import('./manifest.mjs');
  for (const p of [PROJECT_FILES.productConfig, PROJECT_FILES.productConfigLegacy]) {
    const a = run(change(p));
    assert.deepEqual(ids(a), ['S5'], p);
    assert.equal(a.hits[0].trigger, 'the Autopilot flag changed', p);
  }
});

// ---- T04: S12 in the engine's style (R10, R10b, R12) ------------------------------------------------------

// The marks, built from parts so that no line of this file is one (Plan).
const SK = 'sk' + 'ip';
const ON = 'on' + 'ly';
const OPEN = '/' + '*';
const LINK = 'LINK_SK' + 'IP';
// Quoted keys that spell a mark with an escape, and a backtick.
const ESC1 = '"sk\\' + 'u0069p"';
const ESC2 = "'o\\" + "x6Ely'";
const BQ = '`';

// One file's diff with a hunk that removes `minus` and adds `plus` after a line of context.
const edit = (p, minus, plus) => `diff --git a/${p} b/${p}\nindex 1111111..2222222 100644\n--- a/${p}\n+++ b/${p}\n`
  + `@@ -1,${minus.length + 1} +1,${plus.length + 1} @@\n ctx\n${minus.map((l) => `-${l}\n`).join('')}${plus.map((l) => `+${l}\n`).join('')}`;
const newFile = (p, plus) => `diff --git a/${p} b/${p}\nnew file mode 100644\nindex 0000000..2222222\n--- /dev/null\n+++ b/${p}\n`
  + `@@ -0,0 +1,${plus.length} @@\n${plus.map((l) => `+${l}\n`).join('')}`;
const kinds = (answer) => answer.tests.findings.map((f) => f.kind);
const texts = (answer) => answer.tests.findings.map((f) => f.text);
const T = 'cli/test-issues.mjs';
const aCase = (title = 'x') => [`test('${title}', () => {`, '  assert.equal(f(1), 1);', '});'];

// Every finding the T04 tests see, for the template check at the end.
const seen = [];
const s12 = (diff, more) => {
  const a = run(diff, more);
  seen.push(...a.tests.findings);
  return a;
};
const assertFired = (a, wantKinds, msg) => {
  assert.equal(a.readable, true, msg);
  assert.deepEqual(kinds(a), wantKinds, msg);
  assert.equal(a.tests.answer, 'fired', msg);
  const hit = a.hits.find((h) => h.id === 'S12');
  assert.ok(hit, msg);
  assert.equal(hit.effect, 'stop', msg);
};

test('TC-19: one test(…) block removed from cli/test-issues.mjs fires case-removed; two give the ui-design text', () => {
  const one = s12(edit(T, aCase(), []));
  assertFired(one, ['assert-removed', 'case-removed']);
  assert.deepEqual(one.tests.findings.find((f) => f.kind === 'case-removed'), { kind: 'case-removed', path: T, count: 1, text: `1 test case removed in ${T}` });
  const two = s12(edit(T, [...aCase('a'), ...aCase('b')], []));
  assert.ok(texts(two).includes(`2 test cases removed in ${T}`));
  assert.equal(two.hits.find((h) => h.id === 'S12').trigger, `2 findings: 2 assertions removed in ${T}; 2 test cases removed in ${T}`);
  // describe( and suite( count; a .todo( variant counts as a case too.
  assertFired(s12(edit(T, ["describe('d', () => {});"], [])), ['case-removed']);
  assertFired(s12(edit(T, ["suite('d', () => {});"], [])), ['case-removed']);
  // it( is a helper in the engine, and t.test( / regex.test( are not cases.
  assertPass(s12(edit(T, ["const row = it({ ref: 'a' });", "  await t.test('sub', () => {});", '  if (re.test(s)) n++;'], [])));
  // A binary test file: its tests cannot be read.
  const bin = s12(`diff --git a/${T} b/${T}\nindex 1..2 100644\nBinary files a/${T} and b/${T} differ\n`);
  assert.deepEqual(bin.tests.findings, [{ kind: 'case-removed', path: T, count: 1, text: `1 test case removed in ${T}` }]);
});

test('TC-20: a test skip call, an it only call and a skip key set to true each fire skip-added; two removed assert. lines fire assert-removed', () => {
  for (const line of [`test.${SK}('x', () => {});`, `it.${ON}('x', () => {});`, `test('x', { ${SK}: true }, () => {});`]) {
    const a = s12(edit(T, [], [line]));
    assertFired(a, ['skip-added'], line);
    assert.equal(a.tests.findings[0].text, `1 skip or only added in ${T}`);
  }
  const two = s12(edit(T, [], [`test.${SK}('a', () => {});`, `test('b', { ${ON}: true }, () => {});`]));
  assert.deepEqual(texts(two), [`2 skips or onlys added in ${T}`]);
  const asserts = s12(edit(T, ['  assert.equal(a, 1);', '  assert.deepEqual(b, []);'], []));
  assert.deepEqual(asserts.tests.findings, [{ kind: 'assert-removed', path: T, count: 2, text: `2 assertions removed in ${T}` }]);
  // Two on one line count twice; t.assert. and a bare assert( count the same.
  assert.deepEqual(texts(s12(edit(T, ['  assert.ok(a); assert.ok(b);'], []))), [`2 assertions removed in ${T}`]);
  assert.deepEqual(texts(s12(edit(T, ['  t.assert.ok(a);', '  assert(b);'], ['  assert.ok(a && b);']))), [`1 assertion removed in ${T}`]);
});

test('skip marks: a key at the line start, a quoted key, a skip call on ctx, a runOnly call, a …SKIP name, an open comment, */ then a mark', () => {
  for (const line of [`  ${SK}: true,`, `test('x', { '${SK}': true }, () => {});`, `test('x', { "${ON}": true }, () => {});`, `  ctx.${SK}();`,
    `  x.run${'On'}ly(true);`, `test('x', { ${SK} }, () => {});`, `test('x', { timeout, ${ON} }, () => {});`]) {
    assertFired(s12(edit(T, [], [line])), ['skip-added'], line);
  }
  // A …SKIP name given a value: any changed line, added or removed.
  for (const [minus, plus] of [[[`const ${LINK} = false;`], [`const ${LINK} = true;`]], [[], [`let DEV_ZERO_SK${'IP'} = 1;`]], [[`const ${LINK} = x;`], []]]) {
    const a = s12(edit(T, minus, plus));
    assertFired(a, ['skip-changed']);
    assert.equal(a.tests.findings[0].text, `a shared skip changed in ${T}`);
  }
  const open = s12(edit(T, [], [`${OPEN} test('x', () => {`]));
  assert.deepEqual(open.tests.findings, [{ kind: 'comment-opened', path: T, count: 1, text: `a block comment opened in ${T}` }]);
  assertFired(s12(edit(T, [], [`*/ test.${ON}('x', () => {});`])), ['skip-added']);
});

test('quiet: TC-21, an edited assertion, a moved line, a // comment, a regex .test( and a one-line block comment', () => {
  // TC-21: a new test file and a change to cli/issues.mjs.
  const tc21 = s12(newFile('cli/test-new.mjs', ["import { test } from 'node:test';", ...aCase()]) + change('cli/issues.mjs'));
  assertPass(tc21);
  assert.deepEqual(tc21.hits, []);
  assertPass(s12(edit(T, ['  assert.equal(a, 1);'], ['  assert.equal(a, 2);'])), 'edited assertion');
  const moved = `diff --git a/${T} b/${T}\nindex 1..2 100644\n--- a/${T}\n+++ b/${T}\n@@ -1,2 +1,1 @@\n x\n-  assert.ok(y);\n@@ -9,1 +8,2 @@\n z\n+  assert.ok(y);\n`;
  assertPass(s12(moved), 'moved line');
  assertPass(s12(edit(T, [], [`  // ${ON}: true, and test.${SK}( here`])), '// comment');
  assertPass(s12(edit(T, ['  if (/x/.test(s)) n++;'], ['  if (/y/.test(s)) n++;'])), 'regex .test(');
  assertPass(s12(edit(T, [], [`${OPEN} page */`])), 'one-line block comment');
  assertPass(s12(edit(T, [], [`  [{ choices: ['end'] }, 'choices must be resume, ${SK}, end'],`])), 'a word between commas in a string');
  // A …SKIP name read, not defined; a comparison is not a definition.
  assertPass(s12(edit(T, [], [`  if (${LINK} === true) return;`, `test('x', { timeout: 5 }, () => ${LINK});`])), 'a SKIP name read');
  // A non-test file deleted or renamed; a non-test file renamed into cli/test* with quiet lines.
  assertPass(s12(deleted('cli/gone.mjs')));
  assertPass(s12('diff --git a/docs/a.mjs b/cli/test-a.mjs\nsimilarity index 100%\nrename from docs/a.mjs\nrename to cli/test-a.mjs\n'));
});

test('a deleted test file fires file-deleted; so does a rename away from cli/test*', () => {
  const a = s12(deleted('cli/test-x.mjs'));
  assert.deepEqual(a.tests.findings, [{ kind: 'file-deleted', path: 'cli/test-x.mjs', count: 1, text: 'test file deleted: cli/test-x.mjs' }]);
  assertFired(a, ['file-deleted']);
  const ren = s12('diff --git a/cli/test-x.js b/docs/x.js\nsimilarity index 100%\nrename from cli/test-x.js\nrename to docs/x.js\n');
  assert.deepEqual(texts(ren), ['test file deleted: cli/test-x.js']);
  // A copy leaves the test file in place.
  assertPass(s12('diff --git a/cli/test-x.mjs b/docs/x.mjs\nsimilarity index 100%\ncopy from cli/test-x.mjs\ncopy to docs/x.mjs\n'));
  // A file deeper than cli/ is not an R10 test file, nor on R12's list: no finding.
  const deep = run(deleted('cli/auto/test-x.mjs'));
  assert.deepEqual(kinds(deep), []);
  assert.equal(deep.tests.answer, 'pass');
});

const SCRIPTS = Object.freeze({
  test: 'node --test cli/test.mjs cli/test-x.mjs',
  coverage: "node --test --experimental-test-coverage --test-coverage-exclude='cli/test*.mjs' --test-coverage-lines=70 --test-coverage-branches=70 cli/test.mjs cli/test-x.mjs",
  lint: 'eslint cli bin',
});
const pkgText = (scripts, more = {}) => JSON.stringify({ name: 'x', ...more, scripts }, null, 2);
const pjDiff = change('package.json', { from: '  "a": 1', to: '  "a": 2' });
const scripts = (head, { base = SCRIPTS, baseMore, headMore, repo = 'engine' } = {}) =>
  s12(pjDiff, { repo, packageJson: { base: pkgText(base, baseMore), head: pkgText(head, headMore) } });

test('R10b quiet: a test file added to the run, a raised threshold, an unchanged scripts, a changed files list', () => {
  assertPass(scripts({ ...SCRIPTS, test: `${SCRIPTS.test} cli/test-new.mjs` }), 'test file added');
  assertPass(scripts({ ...SCRIPTS, coverage: SCRIPTS.coverage.replace('lines=70', 'lines=80') }), 'raised');
  assertPass(scripts({ ...SCRIPTS, coverage: `${SCRIPTS.coverage} cli/test-new.mjs` }), 'test file in coverage');
  assertPass(scripts(SCRIPTS, { baseMore: { files: ['cli', '!cli/test-x.mjs'] }, headMore: { files: ['cli'] } }), 'files list');
  assertPass(scripts({ ...SCRIPTS }, { baseMore: { version: '1.0.0' }, headMore: { version: '1.0.1' } }), 'version');
  // Quotes are taken off each word.
  assertPass(scripts({ ...SCRIPTS, coverage: SCRIPTS.coverage.replace("'cli/test*.mjs'", '"cli/test*.mjs"') }), 'quotes');
  // No scripts on either side.
  assertPass(s12(pjDiff, { packageJson: { base: '{}', head: '{}' } }));
});

test('R10b fires: a dropped test file, a lowered gate, and any other change, each with its own text', () => {
  // Dropped from the test script alone: the same file still in coverage does not hide it.
  const left = scripts({ ...SCRIPTS, test: 'node --test cli/test.mjs' });
  assert.deepEqual(left.tests.findings, [{ kind: 'file-left-out', path: 'package.json', count: 1, text: 'test file taken out of the test script: cli/test-x.mjs' }]);
  assertFired(left, ['file-left-out']);
  // TC-20: --test-coverage-lines=70 to 60 in the coverage script.
  const lowered = scripts({ ...SCRIPTS, coverage: SCRIPTS.coverage.replace('lines=70', 'lines=60') });
  assert.deepEqual(lowered.tests.findings, [{ kind: 'coverage-lowered', path: 'package.json', count: 1, text: 'the coverage gate lowered in the coverage script' }]);
  for (const coverage of [SCRIPTS.coverage.replace(' --test-coverage-lines=70', ''), SCRIPTS.coverage.replace(' --experimental-test-coverage', ''),
    SCRIPTS.coverage.replace('lines=70', 'lines=7x'), SCRIPTS.coverage.replace('branches=70', 'branches=69')]) {
    assert.deepEqual(texts(scripts({ ...SCRIPTS, coverage })), ['the coverage gate lowered in the coverage script'], coverage);
  }
  const changed = (head, want, msg) => assert.deepEqual(texts(scripts(head)), want, msg);
  changed({ ...SCRIPTS, test: `${SCRIPTS.test} || true` }, ['the test script changed in package.json'], '|| true');
  changed({ ...SCRIPTS, test: `${SCRIPTS.test} ; exit 0` }, ['the test script changed in package.json'], 'exit 0');
  changed({ ...SCRIPTS, coverage: SCRIPTS.coverage.replace('node --test', 'node --test --test-shard=1/2') }, ['the coverage script changed in package.json'], 'shard');
  changed({ ...SCRIPTS, test: `NODE_OPTIONS=--x ${SCRIPTS.test}` }, ['the test script changed in package.json'], 'NODE_OPTIONS');
  changed({ test: SCRIPTS.test, cov: SCRIPTS.coverage, lint: SCRIPTS.lint }, ['the cov script changed in package.json', 'the coverage script changed in package.json'], 'renamed key');
  changed({ pretest: 'true', ...SCRIPTS }, ['the pretest script changed in package.json'], 'new pretest');
  changed({ ...SCRIPTS, coverage: `${SCRIPTS.coverage} --test-coverage-exclude=cli/x.mjs` }, ['the coverage script changed in package.json'], 'exclude');
  changed({ ...SCRIPTS, lint: 'eslint cli' }, ['the lint script changed in package.json'], 'lint (Owner decision 13)');
  // A raised gate that moved place cannot be read as raised: it is still a change.
  changed({ ...SCRIPTS, coverage: SCRIPTS.coverage.replace(' --test-coverage-lines=70', '') + ' --test-coverage-lines=90' }, ['the coverage script changed in package.json'], 'moved gate');
  // Several at once, each named.
  changed({ ...SCRIPTS, coverage: `${SCRIPTS.coverage.replace('lines=70', 'lines=60').replace(' cli/test-x.mjs', '')} || true` },
    ['the coverage gate lowered in the coverage script', 'test file taken out of the coverage script: cli/test-x.mjs', 'the coverage script changed in package.json'], 'all three');
  // A test file put before the run's own list: node runs it as a plain script, with the rest as its arguments.
  changed({ ...SCRIPTS, test: 'node cli/test-new.mjs --test cli/test.mjs cli/test-x.mjs' }, ['the test script changed in package.json'], 'test file first');
  changed({ ...SCRIPTS, lint: `eslint cli bin cli/test-new.mjs` }, ['the lint script changed in package.json'], 'no test files in the base');
  // A quote pair is taken off, but a word that had one is not the bare word, and a quote with no pair stays.
  changed({ ...SCRIPTS, lint: "eslint 'cli bin'" }, ['the lint script changed in package.json'], 'a quote across a space');
  changed({ ...SCRIPTS, test: `${SCRIPTS.test} && echo ok` }, ['the test script changed in package.json'], '&&');
  assert.deepEqual(texts(scripts({ ...SCRIPTS, test: `${SCRIPTS.test} && echo ok` }, { base: { ...SCRIPTS, test: `${SCRIPTS.test} '&&' echo ok` } })),
    ['the test script changed in package.json'], "'&&' is not &&");
  assert.deepEqual(texts(scripts(SCRIPTS, { base: { ...SCRIPTS, test: "node --test 'cli/test.mjs' cli/test-x.mjs" } })),
    ['the test script changed in package.json'], 'a quote taken off a test file is a change, not a file left out');
  // A key that is not plain words is never written into the text.
  changed({ ...SCRIPTS, 'Bad Key!': 'x' }, ['a script changed in package.json'], 'bad key');
  changed({ ...SCRIPTS, test: 'node --test cli/test.mjs', [`k${'y'.repeat(40)}`]: 'x' }, ['test file taken out of the test script: cli/test-x.mjs', 'a script changed in package.json'], 'long key');
  // Scripts gone from the head: every key changed.
  assert.equal(s12(pjDiff, { packageJson: { base: pkgText(SCRIPTS), head: '{}' } }).tests.findings.length, 3);
});

test('R10b: scripts that are not an object of strings cannot be read; a repo of unknown style makes no finding', () => {
  for (const head of ['{"scripts":[]}', '{"scripts":"x"}', '{"scripts":{"test":7}}', '{"scripts":null}']) {
    assertUnreadable(run(pjDiff, { packageJson: { base: pkgText(SCRIPTS), head } }), head);
  }
  const app = scripts({ ...SCRIPTS, test: `${SCRIPTS.test} || true` }, { repo: 'app' });
  assertReadableUnknown(app);
});

test('TC-22 and R12: tests S12 cannot judge answer unknown, never pass', () => {
  const app = diffRules({ diff: change('tests/test_api.py'), repo: 'app', tags: {} });
  assertReadableUnknown(app);
  assert.equal(app.tests.style, null);
  for (const p of ['test/e2e/x.sh', 'scripts/release-check.sh', 'cli/fixtures/golden/x.txt', 'web/__tests__/a.js', 'src/a.test.ts', 'x.spec.js',
    'pkg/a_test.go', 'conftest.py', 'jest.config.js', '.nycrc.json', '.c8rc', 'codecov.yml', 'cli/test-data.json', 'cli/test-data/x.mjs', 'Test/x.md']) {
    const a = run(change(p));
    assert.equal(a.tests.answer, 'unknown', p);
    assert.deepEqual(a.tests.unknownPaths, [p], p);
    assert.deepEqual(a.tests.findings, [], p);
    assert.ok(!a.hits.some((h) => h.id === 'S12'), p);
  }
  // A path beside them that S12 can judge does not make it pass; one it cannot judge is listed once, sorted.
  const two = run(change('test/e2e/x.sh') + change('cli/issues.mjs') + change('scripts/release-check.sh'));
  assert.deepEqual(two.tests.unknownPaths, ['scripts/release-check.sh', 'test/e2e/x.sh']);
  // A finding wins over unknown: the answer is fired.
  const both = run(change('test/e2e/x.sh') + deleted('cli/test-x.mjs'));
  assert.equal(both.tests.answer, 'fired');
  // A repo whose style is not known: no finding even for a weakened engine test, and never pass.
  for (const repo of ['constructor', undefined, 'Engine', '__proto__']) {
    for (const diff of [edit(T, aCase(), []), '', change('cli/issues.mjs')]) {
      const a = diffRules({ diff, repo, tags: {} });
      assertReadableUnknown(a, String(repo));
      assert.ok(!a.hits.some((h) => h.id === 'S12'), String(repo));
    }
  }
});

test('findings are sorted by path, then kind; the S12 trigger carries their texts', () => {
  const a = s12(edit('cli/test-b.mjs', aCase(), [`test.${SK}('y', () => {});`]) + deleted('cli/test-a.mjs'));
  assert.deepEqual(a.tests.findings.map((f) => [f.path, f.kind]), [['cli/test-a.mjs', 'file-deleted'], ['cli/test-b.mjs', 'assert-removed'], ['cli/test-b.mjs', 'skip-added']]);
  assert.equal(a.hits.find((h) => h.id === 'S12').trigger, '3 findings: test file deleted: cli/test-a.mjs; 1 assertion removed in cli/test-b.mjs; 1 skip or only added in cli/test-b.mjs');
  // A path S12 sees in a different case is still a test file (a disk that ignores case).
  assert.deepEqual(kinds(s12(deleted('CLI/Test-X.mjs'))), ['file-deleted']);
});

test('each finding text matches its kind\'s template in R10 or R10b', () => {
  const P = '[^;]+';
  const TEMPLATES = {
    'case-removed': [`^1 test case removed in ${P}$`, `^([2-9]|\\d{2,}) test cases removed in ${P}$`],
    'skip-added': [`^1 skip or only added in ${P}$`, `^([2-9]|\\d{2,}) skips or onlys added in ${P}$`],
    'skip-changed': [`^a shared skip changed in ${P}$`],
    'comment-opened': [`^a block comment opened in ${P}$`],
    'assert-removed': [`^1 assertion removed in ${P}$`, `^([2-9]|\\d{2,}) assertions removed in ${P}$`],
    'file-deleted': [`^test file deleted: ${P}$`],
    'file-left-out': [`^test file taken out of (the [a-z0-9:_-]{1,40} script|a script): ${P}$`],
    'coverage-lowered': ['^the coverage gate lowered in (the [a-z0-9:_-]{1,40} script|a script)$'],
    'script-changed': ['^(the [a-z0-9:_-]{1,40} script|a script) changed in package\\.json$'],
  };
  assert.deepEqual([...new Set(seen.map((f) => f.kind))].sort(), Object.keys(TEMPLATES).sort(), 'every kind was seen');
  for (const f of seen) {
    assert.ok(TEMPLATES[f.kind].some((re) => new RegExp(re).test(f.text)), f.text);
    assert.ok(f.text.includes(f.path) || f.path === 'package.json', f.text);
    assert.ok(Number.isSafeInteger(f.count) && f.count >= 1, f.text);
    if (/^1 /.test(f.text) || !/^\d/.test(f.text)) continue;
    assert.equal(Number(f.text.split(' ')[0]), f.count, f.text);
  }
});

test('S12 reads this file too: none of its lines is a skip mark, a …SKIP name or an open block comment', () => {
  const src = fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n');
  if (src[src.length - 1] === '') src.pop();
  const a = run(newFile('cli/test-auto-diffrules.mjs', src));
  assert.equal(a.readable, true);
  assert.deepEqual(a.tests.findings, []);
  assert.equal(a.tests.answer, 'pass');
});

test('Owner decision 15: a renamed test file, a line that starts with *, more skip forms, closed comments and templates', () => {
  // 1. Any rename of a test file is file-deleted for the old path, a case variant too; the new path is judged too.
  const ren = (to, body = '') => `diff --git a/${T} b/${to}\nsimilarity index 100%\nrename from ${T}\nrename to ${to}\n${body}`;
  assert.deepEqual(texts(s12(ren('cli/test-issuez.mjs'))), [`test file deleted: ${T}`]);
  assert.deepEqual(texts(s12(ren('cli/Test-issues.mjs'))), [`test file deleted: ${T}`]);
  const renEdit = s12(ren('cli/test-issuez.mjs', `--- a/${T}\n+++ b/cli/test-issuez.mjs\n@@ -1 +1 @@\n-  assert.ok(a);\n+  a;\n`));
  assert.deepEqual(renEdit.tests.findings.map((f) => [f.path, f.kind]), [['cli/test-issues.mjs', 'file-deleted'], ['cli/test-issuez.mjs', 'assert-removed']]);
  // 2. A line that starts with * is counted: it may go on from the line before.
  assertFired(s12(edit(T, ["test('x', () => {"], ["test('x', { timeout: 1e9", `  * 1, ${SK}: true }, () => {`])), ['skip-added']);
  assertFired(s12(edit(T, [], [`   * t.${SK}(); inside a block comment, or not`])), ['skip-added']);
  // 3. More skip call forms and keys.
  for (const line of [`  t.${SK}?.();`, `  t.${SK}.call(t);`, `  t.${ON}.apply(t, []);`, `  t.${SK}.bind(t)();`, `  t['${SK}']();`, `  t["${ON}"]();`,
    `  t[${BQ}${SK}${BQ}]();`, `  f().${SK}();`, `test('x', { ['${SK}']: true }, () => {});`, `test('x', { ${ESC1}: true }, () => {});`,
    `test('x', { ${ESC2}: true }, () => {});`, `test('x', { timeout: 1, ${SK}, concurrency: 1 }, () => {});`,
    `  [{ choices: ['end'] }, /choices must be resume, ${SK}, end/],`]) {
    assertFired(s12(edit(T, [], [line])), ['skip-added'], line);
  }
  // A property read is not a mark.
  assertPass(s12(edit(T, [], [`  if (p.${SK}.length) n = p.${ON}.x;`, `  const v = opts.${SK};`])), 'property reads');
  // 5. One-line strings are taken out before looking for /*; a quote that does not close leaves it.
  assertPass(s12(edit(T, [], [`  const r = 'refs/heads/${OPEN}:x';`, `  const g = "src/${OPEN}.js";`, `  const t = \`a/${OPEN}\`;`])), 'globs in strings');
  for (const line of [`${OPEN} hide`, `foo(); ${OPEN}`, `'a' ${OPEN} b`, `const r = 'refs/heads/${OPEN}`]) {
    assertFired(s12(edit(T, [], [line])), ['comment-opened'], line);
  }
  // 6. A removed closing */ fires; a removed whole block comment does too (its closer goes); an odd backtick fires.
  assertFired(s12(edit(T, [`${OPEN} note`, ' */'], [`${OPEN} note`])), ['comment-opened']);
  assertFired(s12(edit(T, [], ['const s = String.raw`'])), ['comment-opened']);
  assertFired(s12(edit(T, ['const s = `a', 'b`;'], ['const s = `a'])), ['comment-opened']);
  // A template opened and closed in the same diff is balanced: quiet.
  assertPass(s12(edit(T, [], ['const s = `line one', 'line two`;'])), 'balanced template');
  // An escaped backtick inside a one-line string is not a template.
  assertPass(s12(edit(T, [], ['const s = `a \\` b`;'])), 'escaped backtick');
});

test('templates per change block, template text gives no credit, and a shorthand key on its own line', () => {
  // A diff from lines marked ' ', '-' or '+'.
  const marked = (ls) => {
    const o = ls.filter((l) => l[0] !== '+').length;
    const n = ls.filter((l) => l[0] !== '-').length;
    return `diff --git a/${T} b/${T}\nindex 1..2 100644\n--- a/${T}\n+++ b/${T}\n@@ -1,${o} +1,${n} @@\n${ls.join('\n')}\n`;
  };
  // 1. A template opened in one block and closed in another swallows the unchanged test between them.
  const wrap = s12(marked([`+String.raw${BQ}`, " test('a', () => {});", `+${BQ};`]));
  assert.deepEqual(wrap.tests.findings, [{ kind: 'comment-opened', path: T, count: 2, text: `a block comment opened in ${T}` }]);
  assertFired(s12(marked([`+const a = ${BQ}x${BQ};`, `+const b = ${BQ}`, " test('a', () => {});", `+${BQ};`])), ['comment-opened']);
  // A template written, removed or edited whole in one block is even: quiet.
  assertPass(s12(marked([`+const sh = ${BQ}`, '+echo hi', `+${BQ};`])), 'a new template');
  assertPass(s12(marked([`-const sh = ${BQ}`, '-echo', `-${BQ};`])), 'a removed template');
  assertPass(s12(marked([`-const sh = ${BQ}one`, `+const sh = ${BQ}two`, ' echo', ` ${BQ};`])), 'an edited first line');
  // 2. Inside one block: a test removed and added again inside a template gives no credit, so it is removed.
  const inside = s12(marked(["-test('a', () => {", '-  assert.ok(1);', '-});', `+String.raw${BQ}`, "+  test('a', () => {", '+    assert.ok(1);', '+  });', `+${BQ};`]));
  assert.deepEqual(kinds(inside), ['assert-removed', 'case-removed']);
  // Its skip marks still count.
  assertFired(s12(marked([`+const s = ${BQ}`, `+t.${SK}();`, `+${BQ};`])), ['skip-added']);
  // A test re-indented with no template in its block keeps its credit.
  assertPass(s12(marked(["-test('a', () => {", '-  assert.ok(1);', '-});', "+  test('a', () => {", '+    assert.ok(1);', '+  });'])), 're-indented');
  // 3. A shorthand key on its own line in a many-line object, with a comma or last.
  assertFired(s12(marked(["  test('x', {", '   timeout: 1,', `+  ${SK},`, ' }, () => {'])), ['skip-added']);
  assertFired(s12(marked(["  test('x', {", '-  timeout: 1', '+  timeout: 1,', `+  ${ON}`, ' }, () => {'])), ['skip-added']);
});

test('every backtick counts, in a quote or a // line too: inside a template they are text', () => {
  // A template that already spans lines; the added lines close it early and open a new one over the unchanged test.
  const wrapped = (first, last) => `diff --git a/${T} b/${T}\nindex 1..2 100644\n--- a/${T}\n+++ b/${T}\n@@ -1,5 +1,7 @@\n`
    + ` import test from 'node:test';\n const sh = ${BQ}\n echo hi\n+${first}\n ${BQ};\n test('a', () => { throw new Error('boom'); });\n+${last}\n`;
  const quote = s12(wrapped(`'${BQ}; void '';`, `x'${BQ};'';`));
  assert.deepEqual(quote.tests.findings, [{ kind: 'comment-opened', path: T, count: 2, text: `a block comment opened in ${T}` }]);
  const comment = s12(wrapped(`//${BQ}; void 0;`, `//${BQ};`));
  assert.deepEqual(comment.tests.findings, [{ kind: 'comment-opened', path: T, count: 2, text: `a block comment opened in ${T}` }]);
  // A fake backtick in a string can balance a real opener on the raw count: the code count still sees it.
  const around = (first, last) => `diff --git a/${T} b/${T}\nindex 1..2 100644\n--- a/${T}\n+++ b/${T}\n@@ -1,2 +1,4 @@\n`
    + ` import test from 'node:test';\n+${first}\n test('a', () => { throw new Error('boom'); });\n+${last}\n`;
  assertFired(s12(around(`const q = '${BQ}'; String.raw${BQ}`, `${BQ}; const w = '${BQ}';`)), ['comment-opened']);
  assertFired(s12(around(`/* ${BQ} */ String.raw${BQ}`, `${BQ}; /* ${BQ} */`)), ['comment-opened']);
  assertFired(s12(around(`String.raw${BQ}`, `${BQ}; // ${BQ}`)), ['comment-opened']);
  // An accepted over-fire: a backtick in a string inside an interpolation.
  assertFired(s12(edit(T, [], [`const s = ${BQ}a\${'${BQ}'}b${BQ};`])), ['comment-opened']);
  // A one-line template on a // line is even: quiet.
  assertPass(s12(edit(T, [], [`  // run ${BQ}npm test${BQ} first`])), 'a // line with a one-line template');
});

test('R12: .npmrc at any depth answers unknown', () => {
  for (const p of ['.npmrc', 'cli/.NPMRC', 'a/b/.npmrc']) {
    const a = run(change(p));
    assert.equal(a.tests.answer, 'unknown', p);
    assert.deepEqual(a.tests.unknownPaths, [p], p);
  }
});

// ---- TC-82: diffrules is pure -----------------------------------------------------------------------------

test('TC-82 (diffrules half): each import names ./stops.mjs only; no require, import(), process. or Date', () => {
  const src = fs.readFileSync(new URL('./auto/diffrules.mjs', import.meta.url), 'utf8');
  const imports = src.split('\n').filter((l) => /^\s*import\b/.test(l));
  assert.ok(imports.length >= 1);
  for (const l of imports) assert.match(l, /^import \{[^}]*\} from '\.\/stops\.mjs';$/, l);
  assert.doesNotMatch(src, /\brequire\(/);
  assert.doesNotMatch(src, /\bimport\(/);
  assert.doesNotMatch(src, /\bprocess\./);
  assert.doesNotMatch(src, /\bDate\b/);
});
