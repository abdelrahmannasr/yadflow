// EP-autopilot-run-S03 T03: diffrules reads a diff and runs the path rules (R8, R9, R11). TC-22a and the
// diffrules half of TC-82. Every diff is built as text here: no test runs git, reads a repo or reaches the network.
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

const assertReadableUnknown = (answer, msg) => {
  assert.equal(answer.readable, true, msg);
  assert.equal(answer.tests.readable, true, msg);
  assert.equal(answer.tests.answer, 'unknown', msg);
  assert.deepEqual(answer.tests.findings, [], msg);
  assert.deepEqual(answer.tests.unknownPaths, [], msg);
};

// ---- TC-22a and the path rules ---------------------------------------------------------------------------

test('TC-22a: S4 on .env; S5 on checks/agent-guard.mjs and on cli/auto/stops.mjs', () => {
  const env = run(change('.env'));
  assert.deepEqual(ids(env), ['S4']);
  assert.equal(env.hits[0].trigger, 'a secret file changed');
  for (const p of ['checks/agent-guard.mjs', 'cli/auto/stops.mjs']) {
    const a = run(change(p));
    assert.deepEqual(ids(a), ['S5'], p);
    assert.equal(a.hits[0].effect, 'stop');
    assertReadableUnknown(a, p);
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

test('a quiet diff with real content: no hits, readable, tests unknown', () => {
  const a = run(change('cli/issues.mjs'));
  assert.deepEqual(a.hits, []);
  assert.deepEqual(a.paths, ['cli/issues.mjs']);
  assertReadableUnknown(a);
  assert.equal(a.tests.style, 'node-test');
});

test('tests.answer is unknown for every style in T03, never pass; style comes from the repo name', () => {
  for (const [repo, style] of [['engine', 'node-test'], ['app', null], ['constructor', null], ['__proto__', null], [undefined, null], ['Engine', null], [7, null]]) {
    for (const diff of ['', change('cli/issues.mjs'), added('cli/test-new.mjs')]) {
      const a = diffRules({ diff, repo, tags: {} });
      assert.equal(a.tests.style, style, String(repo));
      assertReadableUnknown(a, String(repo));
      assert.notEqual(a.tests.answer, 'pass');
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

test('the empty diff is readable: no paths, no hits', () => {
  const a = run('');
  assert.deepEqual(a.paths, []);
  assert.deepEqual(a.hits, []);
  assertReadableUnknown(a);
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
